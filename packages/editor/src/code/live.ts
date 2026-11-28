/**
 * A LIGAÇÃO VIVA entre o projeto aberto, a prévia e o servidor local (dono: L10 — PLANO_F6 L10 (a), (b), (f);
 * F6_DESENHO §D7.5):
 *
 * - **carregador da prévia** (`createPreviewLoader`): o `GameOptions.scripts` da prévia do editor. Lê os scripts do
 *   DOCUMENTO (o que está na tela, inclusive o não gravado), empacota pela rota do servidor (`bundle` — empacotador
 *   seguro da CLI) e importa o JS pelo endereço com o hash (`import()` de um módulo novo a cada versão). Sem a
 *   confiança do navegador = recusa (o runtime mostra o cartão; nenhum `import()`). As exportações do minigame vêm
 *   EMBRULHADAS: um erro no `tick`/`onEnter` sai no Console com o arquivo:linha (as linhas do JS da via `strip` são as
 *   do arquivo).
 * - **recarga** (`reloadPreviewScripts`): o Salvar do Editor de Scripts e a edição de FORA chamam; empacota de novo e,
 *   se deu certo, a prévia aberta troca o registro e reentra o slide (`Game.reloadScripts`, L02); com erro, a prévia
 *   continua com a versão anterior e o Console/Problemas mostram o erro.
 * - **vigia** (`ensureScriptsWatch`): espera longa na rota (`watch`) por mudanças em `scripts/` feitas fora do editor
 *   (VS Code): a cópia LIMPA do documento recebe o texto do disco (desfazível) e a prévia recarrega; uma cópia com
 *   alterações não salvas — no documento OU num rascunho da janela (`drafts.ts`) — fica, com o aviso (o Salvar
 *   pergunta, pela concorrência otimista de sempre: o hash do disco da sessão NÃO é atualizado).
 * - **rascunhos** (`flushScriptDrafts`): o texto digitado no Editor de Scripts entra no documento (e a prévia aberta
 *   recarrega) — o `flushPending` do editor, o Fechar, o Alt+F11 que esconde a janela, o Salvar e o F5 chamam.
 * - **scripts que faltam** (`requestAuthorScripts`): quem LISTA o que os scripts oferecem (o "Executar macro:" da L06,
 *   pelo `exports.ts`) numa sessão em que o Editor de Scripts ainda não abriu pede a leitura em segundo plano (ler e
 *   escanear não executa nada: não depende da confiança).
 *
 * O store do projeto aberto chega pelo `onSessionStart` (uma janela do editor = um store).
 */
import type { ModuleDecl } from '@vnbobo/format';
import type { GameModule, ScriptExports, ScriptLoader } from '@vnbobo/runtime';
import type { EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { devLocation } from '../io/dev-source.ts';
import { listScripts, loadScripts } from '../io/doc-files.ts';
import { sha256Hex } from '../io/hash.ts';
import { onSessionStart, sessionOf } from '../io/session.ts';
import { pushConsole } from '../preview/console.ts';
import { authorScriptFiles, bundleScripts, scriptModuleRefs, watchScripts } from './client.ts';
import { reloadScriptFromDisk } from './doc-commands.ts';
import { commitScriptDrafts, dropScriptDraft, scriptDraft } from './drafts.ts';
import { setMissingScriptsHandler } from './exports.ts';
import { isAuthorScript } from './paths.ts';
import type { BundleResult } from './protocol.ts';
import { isProjectTrusted, projectHasScripts } from './trust.ts';

// ---------------------------------------------------------------------------------------------------------------
// o store aberto
// ---------------------------------------------------------------------------------------------------------------

let live: EditorStore | null = null;
const storeListeners = new Set<() => void>();

/** Liga o store (o `onSessionStart` faz sozinho; testes chamam direto). */
export function bindLiveStore(store: EditorStore | null): void {
  if (live === store) return;
  live = store;
  stopWatch();
  for (const fn of [...storeListeners]) fn();
}

/** O store do projeto aberto nesta janela (`null` antes de abrir). */
export function liveStore(): EditorStore | null {
  return live;
}

onSessionStart((store) => {
  live = store;
  stopWatch();
  for (const fn of [...storeListeners]) fn();
});

// ---------------------------------------------------------------------------------------------------------------
// carregar os scripts do autor
// ---------------------------------------------------------------------------------------------------------------

/** Lê para o documento todos os scripts do AUTOR (sem os tipos gerados) que ainda não estão lá. */
export async function ensureAuthorScripts(store: EditorStore): Promise<string[]> {
  const all = (await listScripts(store)).filter(isAuthorScript);
  const missing = all.filter((p) => !(p in (store.getState().doc?.files ?? {})));
  if (missing.length) await loadScripts(store, missing);
  return all;
}

/** O que já foi pedido por store (época + arquivos que faltavam): um pedido por situação, nunca em laço. */
const askedFor = new WeakMap<EditorStore, string>();

/**
 * Lê em SEGUNDO PLANO os scripts de módulo que faltam no documento (a lista de "Executar macro:" numa sessão nova —
 * critério (m)). Idempotente: o mesmo conjunto que faltava não é pedido de novo na mesma época.
 */
export function requestAuthorScripts(store: EditorStore): void {
  const st = store.getState();
  const doc = st.doc;
  if (!doc) return;
  const missing = scriptModuleRefs(doc)
    .map((m) => m.entry)
    .filter((e) => !(e in doc.files))
    .sort();
  if (!missing.length) return;
  const key = `${st.epoch}|${missing.join(',')}`;
  if (askedFor.get(store) === key) return;
  askedFor.set(store, key);
  // fora do render de quem perguntou (a leitura muda o store)
  setTimeout(() => void ensureAuthorScripts(store).catch(() => undefined), 0);
}

setMissingScriptsHandler((doc) => {
  const s = live;
  const cur = s?.getState().doc;
  if (s && cur && (cur.files === doc.files || cur.project === doc.project)) requestAuthorScripts(s);
});

// ---------------------------------------------------------------------------------------------------------------
// rascunhos do Editor de Scripts
// ---------------------------------------------------------------------------------------------------------------

/** A recarga da prévia que o último descarregar começou (o Salvar espera por ela antes da conferência completa). */
const reloadingOf = new WeakMap<EditorStore, Promise<unknown>>();

/**
 * Os rascunhos da janela entram no documento (`drafts.ts`); com a prévia aberta, a recarga começa JÁ (não espera o
 * disco). Devolve os arquivos que mudaram.
 */
export function flushScriptDrafts(store: EditorStore): string[] {
  const written = commitScriptDrafts(store);
  if (written.length)
    reloadingOf.set(
      store,
      reloadPreviewScripts(store).catch(() => null),
    );
  return written;
}

/** A recarga em andamento do último `flushScriptDrafts` (ou já resolvida). */
export function previewReloading(store: EditorStore): Promise<unknown> {
  return reloadingOf.get(store) ?? Promise.resolve();
}

// ---------------------------------------------------------------------------------------------------------------
// empacotar para a prévia
// ---------------------------------------------------------------------------------------------------------------

/** Impressão digital dos scripts mandados (FNV-1a de caminhos + textos). */
export function scriptsFingerprint(files: Readonly<Record<string, string>>): string {
  let h = 0x811c9dc5;
  for (const p of Object.keys(files).sort()) {
    const s = `${p}\u0000${files[p]}\u0001`;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Os empacotados prontos por módulo (a impressão digital dos scripts de quando foram feitos). */
const prepared = new Map<string, { fp: string; url: string; exactLines: boolean }>();

/**
 * Os módulos que o empacotador RECUSOU (erro de sintaxe/empacotamento), com a impressão digital dos scripts e a entrada
 * de quando foi: os MESMOS scripts dão o mesmo erro — o carregador da prévia lança de novo sem pedir à rota. W16
 * (fechamento; achado do verificador da tarefa C): desde a W16 o runtime esquece a falha de carga a cada ENTRADA de
 * slide (`forgetScriptFailures`: o 2º slide seguido com o mesmo minigame tenta de novo — a internet pode ter voltado);
 * na prévia isso refazia o POST de empacotamento a cada entrada num script com erro. Um script mudado (outra impressão
 * digital) pede de novo; falha da ROTA (servidor fora, rede) não entra aqui (tenta de novo na próxima entrada).
 */
const refused = new Map<string, { fp: string; entry: string; error: string }>();

/** Empacota `ids` (padrão: todos os módulos de script) com os scripts do documento. */
export async function bundleForPreview(
  doc: Pick<EditorDoc, 'project' | 'files'>,
  ids?: readonly string[],
): Promise<Record<string, BundleResult>> {
  const files = authorScriptFiles(doc);
  const modules = scriptModuleRefs(doc);
  const fp = scriptsFingerprint(files);
  const reply = await bundleScripts({ trusted: true, files, modules, ...(ids ? { ids } : {}) });
  const entries = new Map(modules.map((m) => [m.id, m.entry]));
  for (const [id, r] of Object.entries(reply.results)) {
    if (r.ok) {
      prepared.set(id, { fp, url: r.url, exactLines: r.exactLines });
      refused.delete(id);
    } else refused.set(id, { fp, entry: entries.get(id) ?? '', error: r.error });
  }
  return reply.results as Record<string, BundleResult>;
}

/** Testes: esquece os empacotados (e as recusas). */
export function forgetPrepared(): void {
  prepared.clear();
  refused.clear();
}

/** `import()` do JS da rota (troca nos testes). */
let importer: (url: string) => Promise<ScriptExports> = (url) =>
  import(/* @vite-ignore */ url) as Promise<ScriptExports>;

export function setScriptImporter(fn: ((url: string) => Promise<ScriptExports>) | null): void {
  importer = fn ?? ((url) => import(/* @vite-ignore */ url) as Promise<ScriptExports>);
}

/** Posição (linha:coluna) de um erro num script servido pela rota (`…/scripts/<id>.js:L:C` na pilha). */
export function stackPosition(e: unknown): { line: number; column: number } | null {
  const stack = e instanceof Error && typeof e.stack === 'string' ? e.stack : '';
  const m = /\/__vnbobo\/scripts\/js\/[0-9a-f]+\/scripts\/[^\s():]+\.js:(\d+):(\d+)/.exec(stack);
  return m ? { line: Number(m[1]), column: Number(m[2]) } : null;
}

/** Último erro de cada script (para o Console pôr o arquivo:linha no registro do runtime, que não tem a linha). */
const lastErrorAt = new Map<string, { line: number; column: number; at: number }>();

/** A linha do erro mais recente de um script (≤ 2 s), consumida. */
export function takeErrorPosition(entry: string): { line: number; column: number } | null {
  const hit = lastErrorAt.get(entry);
  lastErrorAt.delete(entry);
  return hit && Date.now() - hit.at < 2000 ? { line: hit.line, column: hit.column } : null;
}

function noteError(entry: string, e: unknown, exact: boolean): void {
  const pos = exact ? stackPosition(e) : null;
  if (pos) lastErrorAt.set(entry, { ...pos, at: Date.now() });
}

type Fn = (...args: never[]) => unknown;

/** Embrulha uma função do script: erro anotado (arquivo:linha) e relançado (o runtime registra e decide). */
function guarded<F extends Fn>(f: F, entry: string, exact: boolean): F {
  const g = function (this: unknown, ...args: Parameters<F>): ReturnType<F> {
    try {
      const r = f.apply(this, args) as ReturnType<F>;
      if (r && typeof (r as { then?: unknown }).then === 'function')
        (r as unknown as Promise<unknown>).catch((e: unknown) => noteError(entry, e, exact));
      return r;
    } catch (e) {
      noteError(entry, e, exact);
      throw e;
    }
  };
  return Object.assign(g, f) as unknown as F;
}

function wrapController(c: unknown, entry: string, exact: boolean): unknown {
  if (!c || typeof c !== 'object') return c;
  const o = c as Record<string, unknown>;
  const out: Record<string, unknown> = { ...o };
  for (const k of ['tick', 'exit', 'devWin'])
    if (typeof o[k] === 'function') out[k] = guarded((o[k] as Fn).bind(c) as Fn, entry, exact);
  return out;
}

/**
 * As exportações do script com o minigame embrulhado (fábrica ou `GameModule`) — o resto (funções de "Executar
 * macro") passa igual: o runtime já registra o erro delas com a linha.
 */
export function wrapScriptExports(exports: ScriptExports, entry: string, exact: boolean): ScriptExports {
  const d = exports['default'];
  if (typeof d === 'function') {
    const factory = d as (ctx: unknown) => unknown;
    const wrapped = guarded(
      ((ctx: unknown) => wrapController(factory(ctx), entry, exact)) as unknown as Fn,
      entry,
      exact,
    );
    const flag = (d as { mountBeforeTransition?: unknown }).mountBeforeTransition;
    if (flag !== undefined) (wrapped as { mountBeforeTransition?: unknown }).mountBeforeTransition = flag;
    return { ...exports, default: wrapped };
  }
  if (d && typeof d === 'object') {
    const m = d as Record<string, unknown>;
    const out: Record<string, unknown> = { ...m };
    for (const k of ['onEnter', 'onTick', 'onExit', 'devWin'])
      if (typeof m[k] === 'function') out[k] = guarded((m[k] as Fn).bind(d) as Fn, entry, exact);
    return { ...exports, default: out as unknown as GameModule };
  }
  return exports;
}

export interface PreviewLoaderOptions {
  /** O documento de AGORA (o store; nos testes, um fixo). */
  doc(): Pick<EditorDoc, 'project' | 'files'> | null;
  /** O projeto tem a confiança do navegador agora? */
  trusted(): boolean;
  /** Lê os scripts que faltam no documento (o store). */
  ensure?(): Promise<unknown>;
}

/** O `GameOptions.scripts` da prévia do editor. */
export function createPreviewLoader(o: PreviewLoaderOptions): ScriptLoader {
  return async (decl: ModuleDecl) => {
    if (!o.trusted())
      throw new Error('projeto sem a sua confiança: os scripts dele não rodam (Desenvolvedor › Editor de Scripts)');
    await o.ensure?.();
    const doc = o.doc();
    if (!doc) throw new Error('nenhum projeto aberto');
    const fp = scriptsFingerprint(authorScriptFiles(doc));
    let hit = prepared.get(decl.id);
    if (!hit || hit.fp !== fp) {
      // os mesmos scripts que o empacotador já recusou: o mesmo erro, sem outro POST (W16, fechamento)
      const no = refused.get(decl.id);
      if (no && no.fp === fp && no.entry === decl.entry) throw new Error(no.error);
      const r = (await bundleForPreview(doc, [decl.id]))[decl.id];
      if (!r) throw new Error(`o módulo ${decl.id} não é um script do projeto`);
      if (!r.ok) throw new Error(r.error);
      hit = prepared.get(decl.id)!;
    }
    const exports = await importer(hit.url);
    return wrapScriptExports(exports, decl.entry, hit.exactLines);
  };
}

// ---------------------------------------------------------------------------------------------------------------
// recarga
// ---------------------------------------------------------------------------------------------------------------

type Reloader = (ids: readonly string[]) => Promise<void> | void;
const reloaders = new Set<Reloader>();

/** A prévia aberta se inscreve (devolve o cancelamento). */
export function onPreviewReload(fn: Reloader): () => void {
  reloaders.add(fn);
  return () => void reloaders.delete(fn);
}

/** Há prévia esperando recarga? */
export function previewListening(): boolean {
  return reloaders.size > 0;
}

export interface ReloadReport {
  readonly ok: readonly string[];
  readonly failed: readonly { id: string; error: string }[];
  readonly ms: number;
}

/**
 * Empacota de novo os módulos de script e, para os que deram certo, avisa a prévia aberta (troca o registro e reentra
 * o slide). Os que falharam ficam com a versão anterior (o erro vai para o Console). Sem prévia ou sem confiança =
 * nada.
 */
export async function reloadPreviewScripts(store: EditorStore): Promise<ReloadReport | null> {
  if (!reloaders.size || !isProjectTrusted(store)) return null;
  const t0 = performance.now();
  await ensureAuthorScripts(store);
  const doc = store.getState().doc;
  if (!doc) return null;
  const ids = scriptModuleRefs(doc).map((m) => m.id);
  if (!ids.length) return null;
  let results: Record<string, BundleResult>;
  try {
    results = await bundleForPreview(doc, ids);
  } catch (e) {
    pushConsole({ level: 'error', text: `Recarga dos scripts: ${(e as Error).message}` });
    return { ok: [], failed: ids.map((id) => ({ id, error: (e as Error).message })), ms: performance.now() - t0 };
  }
  const ok: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of ids) {
    const r = results[id];
    if (r?.ok) ok.push(id);
    else failed.push({ id, error: r && !r.ok ? r.error : 'não empacotou' });
  }
  for (const f of failed) {
    const entry = doc.project.modules?.find((m) => m.id === f.id)?.entry ?? f.id;
    pushConsole({
      level: 'error',
      text: `${f.error} — a prévia continua com a versão anterior`,
      source: { script: entry },
    });
  }
  if (ok.length) for (const fn of [...reloaders]) await fn(ok);
  const ms = performance.now() - t0;
  if (ok.length)
    pushConsole({ level: 'info', text: `Scripts recarregados (${ok.join(', ')}) em ${Math.round(ms)} ms` });
  return { ok, failed, ms };
}

// ---------------------------------------------------------------------------------------------------------------
// vigia: edições feitas fora do editor
// ---------------------------------------------------------------------------------------------------------------

let watchAbort: AbortController | null = null;
let watchKey: string | null = null;
const externalListeners = new Set<(paths: readonly string[]) => void>();

/** O Editor de Scripts escuta (para mostrar o texto novo / o aviso). */
export function onExternalScriptChange(fn: (paths: readonly string[]) => void): () => void {
  externalListeners.add(fn);
  return () => void externalListeners.delete(fn);
}

function stopWatch(): void {
  watchAbort?.abort();
  watchAbort = null;
  watchKey = null;
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    const t = setTimeout(done, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      done();
    });
  });

/**
 * O último texto do DISCO que o vigia pôs no documento, por arquivo (store → caminho → texto): a cópia do documento
 * igual a ele continua "limpa em relação ao disco" — a 2ª edição de fora seguida também entra (o documento ficou
 * diferente do gravado, mas igual ao disco).
 */
const fromDisk = new WeakMap<EditorStore, Map<string, string>>();

/** Uma mudança vista pelo vigia: a cópia limpa do documento recebe o texto do disco. Devolve os que entraram. */
export async function applyExternalChanges(store: EditorStore, paths: readonly string[]): Promise<string[]> {
  const session = sessionOf(store);
  const source = session.source;
  const applied: string[] = [];
  if (!source?.fs) return applied;
  for (const path of paths) {
    const st = store.getState();
    const doc = st.doc;
    if (!doc || !(path in doc.files)) continue; // não lido: quem precisar lê do disco (já com o texto novo)
    const bytes = await source.fs.read(path).catch(() => null);
    if (!bytes) continue;
    const text = new TextDecoder().decode(bytes).replace(/\r\n?/g, '\n');
    const now = store.getState();
    const mine = now.doc?.files[path];
    if (mine === undefined || mine === text) continue; // o próprio Salvar (ou nada mudou)
    const known = fromDisk.get(store) ?? new Map<string, string>();
    fromDisk.set(store, known);
    // um RASCUNHO na janela (texto digitado que ainda não entrou no documento) também é alteração não salva
    const draft = scriptDraft(store, path);
    const draftDirty = draft !== undefined && draft !== mine && draft !== text;
    const clean = !draftDirty && (now.savedDoc?.files[path] === mine || known.get(path) === mine);
    if (!clean) {
      now.notify(
        'warning',
        `${path} mudou fora do editor, e aqui ele tem alterações não salvas: ao salvar, o VNbobo pergunta qual versão vale.`,
      );
      continue;
    }
    // o rascunho igual ao texto velho (ou ao novo) não é alteração: o texto do disco vale
    if (draft !== undefined) dropScriptDraft(store, path);
    session.hashes.set(path, await sha256Hex(bytes));
    if (store.getState().dispatch(reloadScriptFromDisk, { path, text })) {
      known.set(path, store.getState().doc?.files[path] ?? text);
      applied.push(path);
    }
  }
  return applied;
}

/** Liga o vigia de `scripts/` do projeto aberto (só fonte do servidor local; idempotente por projeto). */
export function ensureScriptsWatch(store: EditorStore): void {
  const loc = devLocation(sessionOf(store).source);
  const doc = store.getState().doc;
  if (!loc || !doc || !projectHasScripts(doc)) return;
  const key = `${loc.root}/${loc.id}|${store.getState().epoch}`;
  if (watchKey === key && watchAbort && !watchAbort.signal.aborted) return;
  stopWatch();
  const ctl = new AbortController();
  watchAbort = ctl;
  watchKey = key;
  const epoch = store.getState().epoch;
  void (async () => {
    let since = -1;
    let fails = 0;
    while (!ctl.signal.aborted && store.getState().epoch === epoch) {
      let r;
      try {
        r = await watchScripts(loc.root, loc.id, since, ctl.signal);
      } catch {
        if (ctl.signal.aborted) return;
        await sleep(Math.min(10_000, 1000 * ++fails), ctl.signal);
        continue;
      }
      if (!r) {
        await sleep(5000, ctl.signal);
        continue;
      }
      fails = 0;
      if (since >= 0 && r.changed.length && !ctl.signal.aborted) {
        const applied = await applyExternalChanges(store, r.changed);
        for (const fn of [...externalListeners]) fn(r.changed);
        if (r.changed.some((p) => isAuthorScript(p))) {
          if (applied.length || r.changed.some((p) => !(p in (store.getState().doc?.files ?? {}))))
            await reloadPreviewScripts(store);
        }
      }
      since = r.seq;
    }
  })();
}

/** Testes: para o vigia. */
export function stopScriptsWatch(): void {
  stopWatch();
}
