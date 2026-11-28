/**
 * Abrir um projeto (docs/EDITOR.md §8.2): `project.json` primeiro (a interface já mostra a
 * estrutura e o primeiro slide), depois as seções em segundo plano — a do slide pedido antes,
 * depois a do início, depois o resto na ordem. Cada arquivo é validado (`validateSectionFile`);
 * ao fim, `checkProjectIntegrity` sobre tudo. Erros viram mensagens; nada derruba o editor.
 *
 * CANCELAMENTO (época): `store.open` devolve a época desta abertura; tudo o que chega depois
 * (seções, progresso, mensagens, integridade) só entra se a época ainda for a atual e o
 * `signal` não foi abortado. Abrir outro projeto no meio (ou reabrir o mesmo, ou a "cópia" com
 * os mesmos IDs) nunca mistura seções de aberturas diferentes.
 *
 * PERSISTÊNCIA (E02), quando a fonte tem `fs`:
 * - antes de tudo, "Salvar alterações?" do projeto que está aberto (`confirmSwitch`);
 * - uma gravação interrompida é concluída ou desfeita PELO DISCO (`recoverPendingSave`) antes de ler;
 * - o SHA-256 de cada arquivo lido fica na sessão (concorrência otimista ao gravar);
 * - `editor.json` e `patches/editor.json` (estado "em migração" — §8.4);
 * - HIDRATAÇÃO TOLERANTE: seção que não bate com o `project.json` abre assim mesmo (o `project.json`
 *   manda na ordem; slides só do arquivo vão para "Recuperados"; IDs sem slide saem da lista, com
 *   aviso) por um comando com desfazer; seção ilegível ganha "Tentar de novo" (`retrySection`);
 * - trava entre abas (2ª aba = somente leitura) e o DIÁRIO: havendo um que bate com o disco, a
 *   pergunta "Recuperar alterações não salvas?" (`view.ext.io.recovery`); o autosave começa depois.
 */
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type PatchFile,
  type SectionFile,
  type SlideId,
} from '@vnbobo/format';
import { scriptDrafts, subscribeScriptDrafts } from '../code/drafts.ts';
import { createDoc, findSection, placeOf, sectionFiles, sectionKey, type SectionKey } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { recoverPendingSave } from './commit.ts';
import { bytesText } from './fs.ts';
import { sha256Hex } from './hash.ts';
import { migrateDerivedOrigins } from './derivations.ts';
import { defaultJournalStore } from './idb.ts';
import {
  journalKeyOf,
  journalMismatches,
  startAutosave,
  type Autosave,
  type JournalEntry,
  type JournalStore,
} from './journal.ts';
import { folderColorBakeAvailable } from '../image-tools/bake-folder.ts';
import { isDirectorySource } from './directory-source.ts';
import { acquireTabLock, type LockEnv, type TabLock } from './lock.ts';
import { EDITOR_META_FILE, EDITOR_PATCH_FILE, parseEditorMeta, parsePatchFile } from './migration.ts';
import { pendingOfSession } from './pending-assets.ts';
import { addRecent, recentOf } from './recents.ts';
import { reconcileSection, repairSection } from './repair.ts';
import { startSaveWarmer } from './save-warm.ts';
import { beginSession, confirmSwitch, consumeSkipConfirm, sessionOf, type ProjectSession } from './session.ts';
import type { ProjectSource } from './source.ts';
import { isSwitchable } from './switchable.ts';
import { patchIoView } from './view.ts';

export interface OpenOptions {
  /** Slide a mostrar primeiro (`?slide=`); a seção dele é lida antes das outras. */
  focusSlide?: SlideId;
  /** Ou o início deste capítulo (`?chapter=ep3`), quando não há `focusSlide`. */
  focusChapter?: string;
  /** Leituras simultâneas (padrão 3). */
  concurrency?: number;
  /** Validar cada seção (padrão true). */
  validate?: boolean;
  /** Abortar = parar de ler e não mexer mais no store (o App aborta a abertura anterior). */
  signal?: AbortSignal;
  /**
   * Chamado com o `project.json` válido, logo ANTES de o documento novo entrar no store (o App
   * troca a fonte de imagens aqui — falha antes disso deixa o projeto anterior intacto).
   */
  beforeOpen?: () => void;
  /** Perguntar "Salvar alterações?" do projeto aberto antes de trocar (padrão true). */
  confirm?: boolean;
  /** Diário (padrão: IndexedDB do navegador; `null` = sem diário). */
  journal?: JournalStore | null;
  /** Trava entre abas (padrão: Web Locks + BroadcastChannel; `false` = sem trava). */
  lock?: LockEnv | false;
  /** Autosave: opções (testes) — `false` = não ligar. */
  autosave?: Parameters<typeof startAutosave>[3] | false;
}

export interface OpenReport {
  ok: boolean;
  /** Outra abertura (ou `close`) passou na frente, ou o `signal` abortou, ou "Cancelar" na pergunta. */
  cancelled: boolean;
  errors: string[];
  /** Problemas de `checkProjectIntegrity` (erros + avisos). */
  integrity: { errors: number; warnings: number };
  ms: { project: number; sections: number; integrity: number };
  /** Gravação interrompida encontrada no disco (`completed`/`rolledBack`). */
  recoveredSave?: 'completed' | 'rolledBack';
  /** Seções que não batiam com o `project.json` e foram reconciliadas. */
  repaired?: SectionKey[];
  /** Seções que não puderam ser lidas (ganham "Tentar de novo"). */
  failed?: SectionKey[];
  /** Somente leitura (outra aba, exemplo embutido). */
  readOnly?: boolean;
  /** Há diário para oferecer ("Recuperar…?"). */
  recovery?: 'offered' | 'mismatch';
  /**
   * F7 (W15, G13): imagens derivadas cuja origem-contorno das ferramentas de imagem ganhou `derivedFrom` ao abrir
   * (`migrateDerivedOrigins`; a origem-contorno fica — nada se perde).
   */
  derivations?: number;
}

function firstIssues(issues: readonly { path: string; message: string }[], n = 3): string {
  return issues
    .slice(0, n)
    .map((i) => `${i.path}: ${i.message}`)
    .join('; ');
}

/** Lê um JSON da fonte; com `fs`, guarda o SHA-256 dos bytes na sessão. */
async function readDoc(source: ProjectSource, path: string, hashes: Map<string, string> | null): Promise<unknown> {
  if (!source.fs || !hashes) return source.readJson(path);
  const data = await source.fs.read(path);
  if (!data) throw new Error(`Arquivo não encontrado: ${path}`);
  hashes.set(path, await sha256Hex(data));
  return JSON.parse(bytesText(data)) as unknown;
}

/** Lê um JSON opcional (ausente = `null`; ilegível = `null` com aviso). */
async function readOptional(source: ProjectSource, path: string, hashes: Map<string, string>): Promise<unknown> {
  if (!source.fs) return null;
  try {
    const data = await source.fs.read(path);
    if (!data) return null;
    hashes.set(path, await sha256Hex(data));
    return JSON.parse(bytesText(data)) as unknown;
  } catch {
    return null;
  }
}

/** Diário da sessão (o mesmo banco do `PendingAssets`). */
const JOURNAL_EXT = 'journal';
/** Autosave ligado na sessão. */
const AUTOSAVE_EXT = 'autosave';
export function journalOfSession(session: ProjectSession): JournalStore | null {
  return (session.ext.get(JOURNAL_EXT) as JournalStore | null | undefined) ?? null;
}

/** Ambiente da trava entre abas da sessão (ausente ou `false` = sem trava: testes). */
const LOCK_EXT = 'lockEnv';
/** Travas que a sessão segura (o Salvar como solta as do original). */
const LOCKS_EXT = 'locks';

function heldLocks(session: ProjectSession): TabLock[] {
  let held = session.ext.get(LOCKS_EXT) as TabLock[] | undefined;
  if (!held) {
    held = [];
    session.ext.set(LOCKS_EXT, held);
  }
  return held;
}

/**
 * Pega a trava `novelo:<key>` para a sessão (docs/EDITOR.md §8.3 item 4): sem dono → esta aba
 * edita; com dono → SOMENTE LEITURA. A abertura pega a da chave de antes da 1ª gravação (ou a do
 * `uid`); quando o `uid` nasce (1ª gravação, ou Arquivo › Concluir migração antes dela), a sessão
 * pega TAMBÉM a dele (`relockSession`) — senão uma aba aberta depois (que já lê o `editor.json`) não
 * veria a primeira. Projeto em memória (ou fonte que não grava) não é compartilhado entre abas.
 */
function lockSession(store: EditorStore, session: ProjectSession, key: string): Promise<void> {
  const env = session.ext.get(LOCK_EXT) as LockEnv | false | undefined;
  const source = session.source;
  if (!env || !source?.fs || source.kind === 'memory') return Promise.resolve();
  const epoch = session.epoch;
  return acquireTabLock(key, {
    ...env,
    onMessage: (m) => {
      if (store.getState().epoch === epoch)
        patchIoView(store, { otherTab: m.type === 'released' ? 'released' : 'readonly-opened' });
    },
  })
    .then((lock) => {
      if (store.getState().epoch !== epoch || sessionOf(store) !== session) return lock.release();
      session.cleanups.push(() => lock.release());
      heldLocks(session).push(lock);
      if (lock.readOnly) {
        session.readOnly = true;
        session.readOnlyReason =
          'Este projeto já está aberto em outra aba ou janela: esta abriu SOMENTE LEITURA (use Salvar como… para gravar uma cópia).';
        patchIoView(store, { readOnly: session.readOnlyReason });
      }
    })
    .catch(() => undefined);
}

/**
 * A chave do projeto mudou (o `uid` nasceu): a sessão segura também a trava nova. A sessão é a de
 * quem GRAVOU (não `sessionOf(store)`): outro projeto pode ter aberto no meio — `lockSession` então
 * solta a trava na hora (a época mudou) em vez de entregá-la à sessão nova.
 */
export function relockSession(store: EditorStore, session: ProjectSession, key: string): Promise<void> {
  return lockSession(store, session, key);
}

/**
 * A sessão passou a editar OUTRO projeto no lugar (Salvar como): solta as travas do original (outra
 * aba pode abri-lo para editar — avisa quem estava só lendo) e pega a da cópia com o ambiente e os
 * avisos da sessão.
 */
export async function moveSessionLock(store: EditorStore, key: string): Promise<void> {
  const session = sessionOf(store);
  for (const lock of heldLocks(session).splice(0)) lock.release();
  session.readOnly = false;
  session.readOnlyReason = null;
  await lockSession(store, session, key);
}

/** O autosave ligado na sessão (`null` = ainda não: a pergunta "Recuperar…?" está aberta). */
export function autosaveOfSession(session: ProjectSession): Autosave | null {
  return (session.ext.get(AUTOSAVE_EXT) as Autosave | undefined) ?? null;
}

/** Diário oferecido na abertura (o comando de recuperar usa). */
export const OFFER_EXT = 'recoveryOffer';
export function recoveryOfferOf(session: ProjectSession): JournalEntry | null {
  return (session.ext.get(OFFER_EXT) as JournalEntry | undefined) ?? null;
}

export async function openProjectInto(
  store: EditorStore,
  source: ProjectSource,
  opts: OpenOptions = {},
): Promise<OpenReport> {
  const t0 = performance.now();
  const errors: string[] = [];
  let cancelled = false;
  const report = (ok: boolean, t1 = t0, t2 = t0, t3 = t0): OpenReport => ({
    ok: ok && !cancelled,
    cancelled,
    errors,
    integrity: { errors: 0, warnings: 0 },
    ms: { project: t1 - t0, sections: t2 - t1, integrity: t3 - t2 },
  });
  const cancel = (t1 = t0, t2 = t0): OpenReport => {
    cancelled = true;
    return report(false, t1, t2, t2);
  };
  // "Salvar alterações?" do projeto que está aberto (antes de mexer em qualquer coisa; quem já
  // perguntou — `openInEditor` antes de entregar a fonte ao App — marca `skipNextConfirm`)
  const preconfirmed = consumeSkipConfirm(store);
  if (opts.confirm !== false && !preconfirmed && !(await confirmSwitch(store, 'abrir outro projeto'))) return cancel();
  if (opts.signal?.aborted) return cancel();
  // a época desta abertura (a mais nova sempre vence, mesmo que a anterior termine depois)
  const epoch = store.getState().beginOpen();
  const alive = (): boolean => !opts.signal?.aborted && store.getState().epoch === epoch;

  const hashes = new Map<string, string>();
  let recoveredSave: OpenReport['recoveredSave'];
  let manifestChecked = false;
  if (source.fs) {
    try {
      const rec = await recoverPendingSave(source.fs);
      manifestChecked = true;
      if (rec.status !== 'none') recoveredSave = rec.status;
      if (rec.status === 'completed' && alive())
        store.getState().notify('info', 'Uma gravação interrompida foi concluída antes de abrir o projeto.');
      for (const p of rec.problems) if (alive()) store.getState().notify('warning', p);
    } catch (e) {
      if (!alive()) return cancel();
      store.getState().notify('warning', `Não foi possível conferir gravações interrompidas: ${(e as Error).message}`);
    }
  }
  if (!alive()) return cancel();

  let json: unknown;
  try {
    json = await readDoc(source, 'project.json', hashes);
  } catch (e) {
    if (!alive()) return cancel();
    errors.push(`Não foi possível abrir o projeto: ${(e as Error).message}`);
    store.getState().notify('error', errors[0] as string);
    return report(false);
  }
  if (!alive()) return cancel();
  // F6 (L01): o editor lê tudo o que a engine joga (`ENGINE_ACCEPT` — PLANO_F6 §1.1)
  const pr = validateProject(json, ENGINE_ACCEPT);
  if (!pr.ok) {
    errors.push(`project.json inválido: ${firstIssues(pr.errors)}`);
    store.getState().notify('error', errors[0] as string);
    return report(false);
  }
  const project = pr.value;
  // F7 (W15, G13): a origem-contorno das imagens derivadas passa ao campo do formato (`derivedFrom`) — no documento
  // aberto (vai para o disco na próxima gravação do project.json); a origem-contorno fica
  const derivations = migrateDerivedOrigins(project).migrated.length;
  const meta = parseEditorMeta(await readOptional(source, EDITOR_META_FILE, hashes));
  const patches: PatchFile | null = parsePatchFile(await readOptional(source, EDITOR_PATCH_FILE, hashes));
  // pasta do computador: indexa os assets antes (as URLs de imagem precisam sair na hora)
  const real = isSwitchable(source) ? source.reading : source;
  if (isDirectorySource(real)) {
    try {
      await real.prepare(project);
    } catch (e) {
      if (alive())
        store.getState().notify('warning', `Não foi possível ler as imagens da pasta: ${(e as Error).message}`);
    }
  }
  if (!alive()) return cancel();
  opts.beforeOpen?.();
  if (!alive() || store.getState().open(createDoc(project), source.label, epoch) !== epoch) {
    return cancel();
  }
  const session = beginSession(store, source, epoch);
  session.manifestChecked = manifestChecked;
  for (const [k, v] of hashes) session.hashes.set(k, v);
  session.meta = meta;
  session.patches = patches;
  session.projectId = project.id;
  const journal = opts.journal === undefined ? defaultJournalStore() : opts.journal;
  session.ext.set(JOURNAL_EXT, journal);
  const pending = pendingOfSession(session);
  if (journal)
    pending.journal = {
      store: journal,
      key: () => journalKeyOf(session, store.getState().doc?.project.id ?? project.id),
    };
  patchIoView(store, {
    readOnly: session.readOnly ? session.readOnlyReason : null,
    recovery: null,
    failed: [],
    otherTab: null,
    migrating: meta ? meta.state === 'migrating' : project.import !== undefined,
  });

  const focus = opts.focusSlide ?? project.chapters.find((c) => c.id === opts.focusChapter)?.start;
  if (focus && placeOf(project, focus)) {
    store.getState().select({ slide: focus, slides: [focus], objects: [] });
  }
  const t1 = performance.now();

  // trava entre abas (em paralelo com a leitura das seções; projeto em memória ou fonte que não
  // grava fica sem trava — o ambiente fica para o Salvar como travar a cópia)
  session.ext.set(LOCK_EXT, opts.lock === false ? false : (opts.lock ?? {}));
  const lockDone = lockSession(store, session, journalKeyOf(session, project.id));

  // ordem de leitura: seção do slide pedido, a do início, depois o resto
  const order: SectionKey[] = [];
  const push = (k: SectionKey | null): void => {
    if (k && !order.includes(k)) order.push(k);
  };
  const keyOfSlide = (id: SlideId | undefined | null): SectionKey | null => {
    const p = id ? placeOf(project, id) : null;
    return p ? sectionKey(p.chapter, p.section) : null;
  };
  push(keyOfSlide(store.getState().selection.slide));
  push(keyOfSlide(project.start));
  for (const c of project.chapters) for (const s of c.sections) push(sectionKey(c.id, s.id));

  let done = 0;
  const failed: SectionKey[] = [];
  const repaired: SectionKey[] = [];
  store.getState().setLoading({ done, total: order.length, errors: [] }, epoch);
  const validate = opts.validate ?? true;
  const fail = (key: SectionKey, error: string): void => {
    store.getState().notify('error', error);
    errors.push(error);
    failed.push(key);
  };
  // F8.02: HIDRATAÇÃO EM LOTES. Cada `hydrate` é uma notificação do store (a janela inteira redesenha); uma por seção
  // custava caro com mais de cem seções (cada redesenho custa mais com mais slides carregados: o tempo crescia com o
  // quadrado do nº de seções). Agora: a 1ª seção da ordem (a do slide mostrado) entra sozinha, logo; as outras são
  // lidas em paralelo e entram em lotes que CRESCEM com o que já entrou (`hydrateDue`: poucos redesenhos, mesmo com a
  // leitura lenta), e o progresso junto. A hidratação continua FORA da história de desfazer.
  let batch: SectionFile[] = [];
  let hydrated = 0;
  let lastFlush = performance.now();
  const flush = (): boolean => {
    lastFlush = performance.now();
    const files = batch;
    batch = [];
    hydrated += files.length;
    if (!alive()) return false;
    if (files.length && !store.getState().hydrate(files, epoch)) {
      if (!alive()) return false;
      // o lote foi recusado (o `hydrate` já avisou): uma a uma, para saber QUAL seção não entra
      for (const file of files) {
        if (store.getState().hydrate([file], epoch)) continue;
        if (!alive()) return false;
        const sec = findSection(project, file.chapter, file.section);
        fail(
          sectionKey(file.chapter, file.section),
          `${sec?.file ?? file.section}: não foi possível carregar a seção.`,
        );
      }
    }
    done += files.length;
    store.getState().setLoading({ done, total: order.length, errors: [...errors] }, epoch);
    return true;
  };
  const settle = (key: SectionKey, r: SectionRead): boolean => {
    if (r === 'cancelled') return false;
    if (r === 'skip') done++;
    else if ('file' in r) batch.push(r.file);
    else if ('plan' in r) {
      // não bate com o project.json: abre assim mesmo, por um comando (o projeto fica sujo)
      if (!alive()) return false;
      store.getState().dispatch(repairSection, { chapter: r.chapter, section: r.section, plan: r.plan });
      repaired.push(key);
      done++;
    } else {
      fail(key, r.error);
      done++;
    }
    return true;
  };
  const queue = [...order];
  const head = queue.shift();
  if (head !== undefined && settle(head, await readSection(store, source, session, head, { validate, alive }))) flush();
  const worker = async (): Promise<void> => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      if (!alive()) return;
      if (!settle(key, await readSection(store, source, session, key, { validate, alive }))) return;
      if (hydrateDue(batch.length, hydrated, performance.now() - lastFlush) && !flush()) return;
    }
  };
  if (alive())
    await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? READ_CONCURRENCY) }, () => worker()));
  flush();
  const t2 = performance.now();
  if (!alive()) return cancel(t1, t2);
  store.getState().setLoading(null, epoch);
  if (failed.length) patchIoView(store, { failed });

  const doc = store.getState().doc;
  let integrity = { errors: 0, warnings: 0 };
  if (doc && !errors.length) {
    const issues = checkProjectIntegrity(doc.project, sectionFiles(doc));
    integrity = {
      errors: issues.filter((i) => i.severity === 'error').length,
      warnings: issues.filter((i) => i.severity === 'warning').length,
    };
    if (integrity.errors) {
      store
        .getState()
        .notify('warning', `${integrity.errors} problema(s) de integridade no projeto: ${firstIssues(issues, 2)}`);
    }
  }
  const t3 = performance.now();
  await lockDone;
  if (!alive()) return cancel(t1, t2);
  // (F7, M1: com canvas fora da tela as cores da pasta saem EXATAS — o aviso só sem ele)
  if (
    doc &&
    isDirectorySource(real) &&
    !folderColorBakeAvailable() &&
    real.approximateColors(Object.values(doc.slides))
  ) {
    store
      .getState()
      .notify(
        'info',
        'Cores aproximadas: imagens com ajustes de cor aparecem sem o ajuste ao abrir uma pasta sem o servidor do VNbobo.',
      );
  }

  // diário: oferecer recuperar (e só então ligar o autosave)
  let recovery: OpenReport['recovery'];
  if (journal && source.fs) {
    try {
      const entry = await journal.get(journalKeyOf(session, project.id));
      if (!alive()) return cancel(t1, t2);
      const extras = !!entry && (!!entry.data || !!entry.files || !!entry.removedFiles?.length);
      const changes = !!entry && (!!entry.project || Object.keys(entry.slides).length > 0 || extras);
      // F6 (L01): tabelas e scripts não são lidos ao abrir — o hash-base deles é conferido agora (os bytes)
      if (entry && extras && source.fs) {
        for (const file of Object.keys(entry.base)) {
          if (session.hashes.has(file) || !(file.startsWith('data/') || file.startsWith('scripts/'))) continue;
          const bytes = await source.fs.read(file).catch(() => null);
          if (bytes) session.hashes.set(file, await sha256Hex(bytes));
        }
        if (!alive()) return cancel(t1, t2);
      }
      if (entry && !session.readOnly && !changes && entry.assets.length) {
        // só bytes de imagens/sons que o documento gravado não usa (ex.: Alterar Imagem… desfeito antes de gravar,
        // guardado para o refazer): nada a recuperar — o diário sai sem perguntar (pedido 6 do E08, W6)
        await journal.delete(entry.key).catch(() => undefined);
        await journal.deleteBlobs(entry.key).catch(() => undefined);
        if (!alive()) return cancel(t1, t2);
      } else if (entry && !session.readOnly && changes) {
        const mismatch = journalMismatches(entry, session.hashes);
        session.ext.set(OFFER_EXT, entry);
        recovery = mismatch.length ? 'mismatch' : 'offered';
        patchIoView(store, {
          recovery: {
            key: entry.key,
            updatedAt: entry.updatedAt,
            slides: Object.keys(entry.slides).length,
            project: !!entry.project,
            assets: entry.assets.length,
            tables: Object.keys(entry.data ?? {}).length,
            scripts: Object.keys(entry.files ?? {}).length + (entry.removedFiles?.length ?? 0),
            mismatch,
          },
        });
      }
    } catch {
      // diário ilegível: segue sem ele
    }
  }
  if (!recovery && journal && opts.autosave !== false)
    startSessionAutosave(store, session, journal, opts.autosave || {});
  // bytes dos slides das seções sujas em fatias ociosas: o 1º Ctrl+B não serializa a seção inteira
  if (source.fs && !session.readOnly) startSaveWarmer(session, store);
  const recent = recentOf(source, project.title, session.meta?.uid ?? null);
  if (recent) void addRecent(recent);

  return {
    ...report(errors.length === 0, t1, t2, t3),
    integrity,
    ...(recoveredSave ? { recoveredSave } : {}),
    ...(repaired.length ? { repaired } : {}),
    ...(failed.length ? { failed } : {}),
    ...(session.readOnly ? { readOnly: true } : {}),
    ...(recovery ? { recovery } : {}),
    ...(derivations ? { derivations } : {}),
  };
}

/** Liga o autosave da sessão (depois da decisão sobre o diário). */
export function startSessionAutosave(
  store: EditorStore,
  session: ProjectSession,
  journal: JournalStore,
  opts: Parameters<typeof startAutosave>[3] = {},
): void {
  if (session.ext.has(AUTOSAVE_EXT)) return;
  const pending = pendingOfSession(session);
  const auto = startAutosave(session, store, journal, {
    pending: () => pending.ids(),
    // W17 (erick-02): o texto digitado no Editor de Scripts (ainda fora do documento) também vai para o diário
    extraFiles: { files: () => scriptDrafts(store), subscribe: subscribeScriptDrafts },
    onError: () =>
      store
        .getState()
        .notify('warning', 'Não foi possível gravar a cópia de segurança (autosave) deste projeto no navegador.'),
    ...opts,
  });
  session.ext.set(AUTOSAVE_EXT, auto);
  // o navegador pode despejar o IndexedDB não persistido: pede para guardar
  void journal.persist?.();
}

/**
 * F8.02: lotes da hidratação na abertura. Um lote entra quando tem pelo menos `HYDRATE_MIN_BATCH` seções e metade
 * (`HYDRATE_GROWTH`) do que já entrou — o nº de redesenhos cresce com o LOGARITMO do nº de seções (150 seções: ~9) —
 * ou quando a leitura demora (`HYDRATE_MAX_WAIT_MS` desde o último lote: o progresso não para numa pasta lenta).
 */
export const HYDRATE_MIN_BATCH = 8;
export const HYDRATE_GROWTH = 0.5;
export const HYDRATE_MAX_WAIT_MS = 1000;

/** Hora de hidratar o lote pendente (`pending` seções lidas; `hydrated` já no documento; `waitedMs` desde o último). */
export function hydrateDue(pending: number, hydrated: number, waitedMs: number): boolean {
  if (pending <= 0) return false;
  return (
    pending >= Math.max(HYDRATE_MIN_BATCH, Math.ceil(hydrated * HYDRATE_GROWTH)) || waitedMs >= HYDRATE_MAX_WAIT_MS
  );
}
/** F8.02: leituras simultâneas de seções (antes 3; a leitura e o hash não seguram a janela). */
export const READ_CONCURRENCY = 6;

type SectionLoad = 'loaded' | 'repaired' | 'cancelled' | { error: string };

/**
 * Uma seção lida e conferida, ainda FORA do documento: `file` = entra pelo `hydrate`; `plan` = não bate com o
 * `project.json` (entra pelo comando `repairSection`); `skip` = a seção não está mais no projeto; `error` = ilegível.
 */
type SectionRead =
  | 'cancelled'
  | 'skip'
  | { file: SectionFile }
  | { chapter: string; section: string; plan: NonNullable<ReturnType<typeof reconcileSection>> }
  | { error: string };

/** Lê e valida UMA seção (tolerante), sem mexer no documento. */
async function readSection(
  store: EditorStore,
  source: ProjectSource,
  session: ProjectSession,
  key: SectionKey,
  opts: { validate: boolean; alive: () => boolean },
): Promise<SectionRead> {
  const [chapter, section] = key.split('/') as [string, string];
  const project = store.getState().doc?.project;
  const sec = project ? findSection(project, chapter, section) : undefined;
  if (!sec) return 'skip';
  try {
    const raw = await readDoc(source, sec.file, session.hashes);
    if (!opts.alive()) return 'cancelled';
    let file: SectionFile;
    if (opts.validate) {
      // F5 (V02): o editor RESOLVE os vinculados (slide visto = resolvido); F6 (L01): lê a lógica nova —
      // aceita o que a engine joga (`ENGINE_ACCEPT`)
      const r = validateSectionFile(raw, ENGINE_ACCEPT);
      if (!r.ok) throw new Error(`${sec.file} inválido: ${firstIssues(r.errors)}`);
      file = r.value;
    } else file = raw as SectionFile;
    if (file.chapter !== chapter || file.section !== section) {
      throw new Error(`${sec.file} declara ${file.chapter}/${file.section}, esperado ${key}.`);
    }
    const plan = reconcileSection(sec, file);
    return plan ? { chapter, section, plan } : { file };
  } catch (e) {
    if (!opts.alive()) return 'cancelled';
    return { error: (e as Error).message };
  }
}

/** Lê, valida e hidrata UMA seção (tolerante) — o "Tentar de novo". */
async function loadSection(
  store: EditorStore,
  source: ProjectSource,
  session: ProjectSession,
  key: SectionKey,
  opts: { validate: boolean; alive: () => boolean },
): Promise<SectionLoad> {
  const r = await readSection(store, source, session, key, opts);
  if (r === 'cancelled') return r;
  if (r === 'skip') return 'loaded';
  if ('error' in r) {
    store.getState().notify('error', r.error);
    return r;
  }
  if (!opts.alive()) return 'cancelled';
  if ('plan' in r) {
    // não bate com o project.json: abre assim mesmo, por um comando (o projeto fica sujo)
    store.getState().dispatch(repairSection, { chapter: r.chapter, section: r.section, plan: r.plan });
    return 'repaired';
  }
  if (store.getState().hydrate([r.file], session.epoch)) return 'loaded';
  if (!opts.alive()) return 'cancelled';
  const now = store.getState().doc?.project;
  const error = `${(now && findSection(now, r.file.chapter, r.file.section)?.file) ?? key}: não foi possível carregar a seção.`;
  store.getState().notify('error', error);
  return { error };
}

/** "Tentar de novo" numa seção que não pôde ser lida. */
export async function retrySection(store: EditorStore, key: SectionKey): Promise<boolean> {
  const session = sessionOf(store);
  const source = session.source;
  if (!source || store.getState().epoch !== session.epoch) return false;
  const epoch = session.epoch;
  const r = await loadSection(store, source, session, key, {
    validate: true,
    alive: () => store.getState().epoch === epoch,
  });
  if (r === 'loaded' || r === 'repaired') {
    const io = (store.getState().view.ext['io'] as { failed?: string[] } | undefined)?.failed ?? [];
    patchIoView(store, { failed: io.filter((k) => k !== key) });
    return true;
  }
  return false;
}
