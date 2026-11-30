/**
 * IMPORTAR DO POWERPOINT no editor — o fluxo (F7, I2 — PLANO_F7 I2):
 *
 * 1. escolher UMA pasta do jogo (preferido: uma permissão SÓ LEITURA, `Data/` e os capítulos descobertos dentro dela)
 *    ou os arquivos (um por capítulo), o nome do jogo e o perfil ("Genérico — recomendado"; "O do projeto" ao
 *    reimportar — resolvido no servidor; "Arquivo de perfil…");
 * 2. o Worker converte (núcleo puro da I1) e o escritor grava numa pasta TEMPORÁRIA (`writer.ts`), com progresso e
 *    Cancelar; no fim, a troca ATÔMICA — falha em qualquer passo = nada pela metade;
 * 3. o projeto abre "em migração" (`editor.json` `migrating` gravado na importação) com o RELATÓRIO DA IMPORTAÇÃO.
 *
 * **Reimportar do PowerPoint** (projeto "em migração"): reabre os originais pelos handles guardados (`handles.ts`; 1
 * permissão por sessão) ou pede de novo conferindo nome + tamanho; mantém `editor.json` e `patches/` e reaplica os
 * patches (`patches/editor.json` inclusive — as edições sobrevivem); projeto `owned` recusa e oferece **Importar como
 * cópia**. A pergunta "Salvar alterações?" do projeto aberto vem depois da permissão dos originais e ANTES de
 * converter; gravar nela relê o projeto no servidor (os patches aplicados são os de agora); Cancelar nela fecha a
 * janela. A conversão espera o projeto aberto terminar de ler as seções em segundo plano.
 *
 * Os originais são SOMENTE LEITURA (CLAUDE.md #1): seletores com `mode: 'read'`, arquivos lidos por fatias de `Blob`.
 *
 * Dono: I2 (F7).
 */
import { newUlid, serializeDocument, type MacroRuleProfile, type PatchFile } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { uiOpenSource } from '../app/backstage/actions.ts';
import { createRawDevSource, devLocation, listDevProjects } from '../io/dev-source.ts';
import { createDirectorySource } from '../io/directory-source.ts';
import { confirmSwitch } from '../io/session.ts';
import {
  defaultOriginalsStore,
  ensureRead,
  originalsKey,
  type OriginalsRecord,
  type OriginalsStore,
} from './handles.ts';
import { defaultImportWorker, hostImport, type HostProgress, type HostRun, type WorkerLike } from './host.ts';
import {
  PRESENTATION_RE,
  describeGameFolder,
  fileTreeFromInput,
  walkDirectory,
  type FileLike,
  type FileTree,
} from './importer.ts';
import {
  draftFromFiles,
  draftFromFolder,
  draftProblems,
  gameDataNames,
  matchReimport,
  projectIdFor,
  refreshReimportDraft,
  reimportDraft,
  treeEntries,
  workerStart,
  type DraftOrigin,
  type ImportDraft,
} from './plan.ts';
import { IMPORT_API, type ProjectImportInfo } from './protocol.ts';
import {
  INITIAL_IMPORT,
  importStore,
  isBusy,
  patchImport,
  type ImportMode,
  type ImportOutcome,
  type ImportPhase,
  type ImportState,
  type ProfileChoice,
} from './state.ts';
import { ImportRefusedError, folderWriter, serverWriter, type DirHandleLike, type ImportWriter } from './writer.ts';
import { serverFetch } from '../app/host.ts';
import { hasServer } from '../app/host.ts';
import {
  browserProjectIds,
  browserProjectSource,
  browserProjectsRoot,
  requestPersistence,
} from '../io/browser-projects.ts';

type Env = Pick<EditorEnv, 'store' | 'source'>;

/** Pasta escolhida pela pessoa (handle só leitura + os arquivos dela). */
export interface PickedFolder {
  name: string;
  tree: FileTree;
  handle?: unknown;
}

export interface PickedFiles {
  files: FileLike[];
  handles?: unknown[];
}

/** O que o fluxo usa do mundo (os testes trocam). */
export interface ImportDeps {
  fetcher: typeof fetch;
  createWorker: () => WorkerLike;
  originals: OriginalsStore;
  newUlid: () => string;
  /** Seletor da PASTA DO JOGO (só leitura); `null` = cancelou. */
  pickFolder: () => Promise<PickedFolder | null>;
  /** Seletor de ARQUIVOS (só leitura); `null` = cancelou. */
  pickFiles: () => Promise<PickedFiles | null>;
  /** Pasta do computador onde gravar o projeto novo (leitura e gravação); `null` = cancelou. */
  pickTarget: () => Promise<DirHandleLike | null>;
}

const isAbort = (e: unknown): boolean => (e as { name?: string })?.name === 'AbortError';

type Picker = (o: object) => Promise<unknown>;
const picker = (name: string): Picker | null => {
  const p = (globalThis as Record<string, unknown>)[name];
  return typeof p === 'function' ? (p as Picker).bind(globalThis) : null;
};

/** O navegador tem os seletores de arquivo/pasta (Edge/Chrome no PC)? Sem eles, a janela usa os `<input>`. */
export const canPickOriginals = (): boolean => picker('showDirectoryPicker') !== null;

const PPT_TYPES = [
  {
    description: 'Apresentações do PowerPoint',
    accept: {
      'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['.pptx', '.pptm'],
      'application/vnd.openxmlformats-officedocument.presentationml.slideshow': ['.ppsx', '.ppsm'],
    },
  },
];

/** O padrão (criado na 1ª importação: abrir o editor não toca no IndexedDB da importação). */
let defaults: ImportDeps | null = null;
const defaultDeps = (): ImportDeps => (defaults ??= { ...DEFAULT_BASE, originals: defaultOriginalsStore() });

const DEFAULT_BASE: Omit<ImportDeps, 'originals'> = {
  fetcher: serverFetch,
  createWorker: () => {
    const w = defaultImportWorker();
    if (!w) throw new Error('este navegador não roda o importador em segundo plano (use o Edge ou o Chrome no PC)');
    return w;
  },
  newUlid: () => newUlid(),
  async pickFolder() {
    const p = picker('showDirectoryPicker');
    if (!p) return null;
    try {
      // SÓ LEITURA: a pasta do jogo nunca recebe gravação (CLAUDE.md #1)
      const handle = (await p({ id: 'novelo-jogo', mode: 'read', startIn: 'documents' })) as FileSystemDirectoryHandle;
      const tree = await walkDirectory(handle as never);
      return { name: handle.name, tree, handle };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },
  async pickFiles() {
    const p = picker('showOpenFilePicker');
    if (!p) return null;
    try {
      const handles = (await p({ id: 'novelo-jogo', multiple: true, types: PPT_TYPES })) as FileSystemFileHandle[];
      const files = await Promise.all(handles.map((h) => h.getFile()));
      return { files, handles };
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },
  async pickTarget() {
    const p = picker('showDirectoryPicker');
    if (!p) return null;
    try {
      return (await p({ id: 'novelo-destino', mode: 'readwrite', startIn: 'documents' })) as DirHandleLike;
    } catch (e) {
      if (isAbort(e)) return null;
      throw e;
    }
  },
};

const depsOf = new WeakMap<object, ImportDeps>();

export function importDeps(env: Env): ImportDeps {
  return depsOf.get(env.store) ?? defaultDeps();
}

/** (Testes, roteiros) troca o que o fluxo usa. */
export function setImportDeps(store: object, deps: Partial<ImportDeps>): void {
  depsOf.set(store, { ...(depsOf.get(store) ?? defaultDeps()), ...deps });
}

const st = (env: Env): ImportState => importStore(env.store).getState();
const patch = (env: Env, p: Partial<ImportState>): ImportState => patchImport(env.store, p);
/** Para o fluxo mostrando `p` na janela. */
const halt = (env: Env, p: Partial<ImportState>): null => {
  patch(env, p);
  return null;
};

/**
 * Fluxos da janela (Importar, Reimportar, Importar como cópia): cada um tem um número; Cancelar (ou fechar enquanto
 * confere o projeto) troca o número e o fluxo antigo para no próximo `await` sem mexer na janela.
 */
const flows = new WeakMap<object, number>();
function beginFlow(env: Env): () => boolean {
  const n = (flows.get(env.store) ?? 0) + 1;
  flows.set(env.store, n);
  return () => flows.get(env.store) === n;
}
const dropFlows = (env: Env): void => void flows.set(env.store, (flows.get(env.store) ?? 0) + 1);

/** A importação em andamento de cada janela do editor (Cancelar). */
const runs = new WeakMap<object, HostRun>();

/**
 * Há alteração não gravada no projeto aberto? (descarrega o pendente antes, como `confirmSwitch`). Gravar na pergunta
 * muda `patches/editor.json` — a reimportação relê o projeto no servidor depois dela.
 */
function openDocDirty(env: Env): boolean {
  const s = env.store.getState();
  if (!s.doc) return false;
  s.flushPending();
  return env.store.getState().isDirty();
}

/**
 * "Salvar alterações?" do projeto aberto, uma vez por fluxo (`switchConfirmed`). Cancelar = a janela vai para `back`
 * (nada fica preso em "Conferindo…"). Gravar na pergunta muda `patches/editor.json`: a REIMPORTAÇÃO relê o projeto no
 * servidor depois dela e usa os patches e títulos de agora. `false` = o fluxo para.
 */
async function confirmOpenProject(env: Env, alive: () => boolean, back: ImportPhase): Promise<boolean> {
  const s = st(env);
  if (s.switchConfirmed || !env.store.getState().doc) return true;
  const dirty = openDocDirty(env);
  const ok = await confirmSwitch(env.store, s.mode === 'reimport' ? 'reimportar' : 'importar');
  if (!alive()) return false;
  if (!ok) return halt(env, { phase: back }) ?? false;
  patch(env, { switchConfirmed: true });
  const info = st(env).info;
  if (!dirty || s.mode !== 'reimport' || !info) return true;
  let fresh: ProjectImportInfo;
  try {
    fresh = await projectInfo(env, info.id);
  } catch (e) {
    if (alive()) halt(env, { phase: 'failed', message: (e as Error).message });
    return false;
  }
  if (!alive()) return false;
  if (fresh.patchError)
    return halt(env, { phase: 'failed', message: `Correções do projeto: ${fresh.patchError}` }) ?? false;
  const draft = st(env).draft;
  patch(env, { info: fresh, ...(draft ? { draft: refreshReimportDraft(draft, fresh) } : {}) });
  return true;
}

/**
 * O projeto aberto ainda lê seções em segundo plano (`io/open.ts`)? A conversão espera a leitura acabar: as duas
 * disputariam a thread principal (PLANO_F7 I2 (f): nenhuma tarefa longa > 100 ms durante a importação). Para no fim
 * da leitura, quando o fluxo é cancelado ou em `maxMs`.
 */
export function settleOpenProject(env: Env, alive: () => boolean, maxMs = 120_000): Promise<void> {
  if (!env.store.getState().loading || !alive()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      offDoc();
      offImport();
      resolve();
    };
    const check = (): void => {
      if (!env.store.getState().loading || !alive()) finish();
    };
    const timer = setTimeout(finish, maxMs);
    const offDoc = env.store.subscribe(check);
    const offImport = importStore(env.store).subscribe(check);
    check();
  });
}

async function takenIds(env: Env): Promise<string[]> {
  // W20: no editor como site, o projeto importado vai para "Projetos neste navegador"
  if (!hasServer()) return browserProjectIds();
  return (await listDevProjects(importDeps(env).fetcher)).filter((p) => p.root === 'local').map((p) => p.id);
}

// ---------------------------------------------------------------------------------------------
// Janela
// ---------------------------------------------------------------------------------------------

/** Arquivo › Abrir › Importar do PowerPoint… */
export function openImportWindow(env: Env): void {
  if (isBusy(st(env))) return void patch(env, {});
  patch(env, {
    ...INITIAL_IMPORT,
    phase: 'choose',
    mode: 'new',
    outcome: st(env).outcome,
    reportOpen: st(env).reportOpen,
    reportFor: st(env).reportFor,
    permissions: st(env).permissions,
  });
}

export function closeImportWindow(env: Env): void {
  const s = st(env);
  // conferindo o projeto (nada gravado ainda): fechar = desistir; convertendo/gravando: só pelo Cancelar
  if (s.phase === 'preparing') dropFlows(env);
  else if (isBusy(s)) return;
  patch(env, {
    phase: 'closed',
    draft: null,
    message: null,
    refusal: null,
    needOriginals: null,
    sizeChanged: [],
    switchConfirmed: false,
  });
}

export function updateDraft(env: Env, change: Partial<ImportDraft>): void {
  const d = st(env).draft;
  if (d) patch(env, { draft: { ...d, ...change }, refusal: null, message: null });
}

/** Nome do jogo: a pasta do projeto acompanha o nome enquanto a pessoa não a mudou (como em Novo projeto). */
export function setDraftTitle(env: Env, title: string): void {
  const s = st(env);
  const d = s.draft;
  if (!d) return;
  const follows = s.mode !== 'reimport' && d.id === projectIdFor(d.title, s.taken);
  updateDraft(env, { title, ...(follows ? { id: projectIdFor(title, s.taken) } : {}) });
}

export function setProfileChoice(env: Env, profile: ProfileChoice): void {
  patch(env, { profile, message: null });
}

/** Rascunho a partir de uma pasta (seletor, `<input webkitdirectory>` ou arrastar). */
async function takeFolder(env: Env, picked: PickedFolder): Promise<void> {
  const s = st(env);
  if (s.mode === 'reimport' || s.mode === 'copy') return takeOriginalsAgain(env, { kind: 'folder', ...picked });
  const taken = await takenIds(env);
  const draft = draftFromFolder(picked.name, picked.tree, taken, picked.handle);
  patch(env, {
    draft,
    taken,
    message: draft.chapters.length ? null : 'Não há apresentação do PowerPoint (.pptm, .pptx, .ppsm) nesta pasta.',
  });
}

async function takeFiles(env: Env, picked: PickedFiles): Promise<void> {
  const s = st(env);
  if (s.mode === 'reimport' || s.mode === 'copy') return takeOriginalsAgain(env, { kind: 'files', ...picked });
  const taken = await takenIds(env);
  const draft = draftFromFiles(picked.files, taken, picked.handles);
  patch(env, {
    draft,
    taken,
    message: draft.chapters.length ? null : 'Escolha arquivos do PowerPoint (.pptm, .pptx, .ppsm).',
  });
}

export async function chooseFolder(env: Env): Promise<void> {
  try {
    const picked = await importDeps(env).pickFolder();
    if (picked) await takeFolder(env, picked);
  } catch (e) {
    patch(env, { message: `Não foi possível ler a pasta: ${(e as Error).message}` });
  }
}

export async function chooseFiles(env: Env): Promise<void> {
  try {
    const picked = await importDeps(env).pickFiles();
    if (picked) await takeFiles(env, picked);
  } catch (e) {
    patch(env, { message: `Não foi possível ler os arquivos: ${(e as Error).message}` });
  }
}

/** Os arquivos de um `<input type="file" webkitdirectory>` (sem handle: a reimportação pede de novo). */
export function takeFolderInput(env: Env, files: Iterable<FileLike & { webkitRelativePath?: string }>): Promise<void> {
  const { name, tree } = fileTreeFromInput(files);
  return takeFolder(env, { name: name || 'jogo', tree });
}

export function takeFilesInput(env: Env, files: Iterable<FileLike>): Promise<void> {
  return takeFiles(env, { files: [...files] });
}

/** O que foi ARRASTADO para a janela (pasta ou arquivos), com os handles quando o navegador dá. */
export async function importDropped(env: Env, items: readonly DataTransferItem[]): Promise<boolean> {
  type WithHandle = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };
  const handles: FileSystemHandle[] = [];
  const files: File[] = [];
  // os handles têm de ser pedidos AGORA (o `DataTransfer` some depois do evento): todos antes de qualquer `await`
  const pending = items
    .filter((i) => i.kind === 'file')
    .map((i) => ({ h: (i as WithHandle).getAsFileSystemHandle?.() ?? null, f: i.getAsFile() }));
  for (const p of pending) {
    const h = p.h ? await p.h.catch(() => null) : null;
    if (h) handles.push(h);
    else if (p.f) files.push(p.f);
  }
  const dir = handles.find((h) => h.kind === 'directory') as FileSystemDirectoryHandle | undefined;
  if (dir) {
    if (st(env).phase === 'closed') openImportWindow(env);
    await takeFolder(env, { name: dir.name, tree: await walkDirectory(dir as never), handle: dir });
    return true;
  }
  const fileHandles = handles.filter((h) => h.kind === 'file') as FileSystemFileHandle[];
  const all = [...(await Promise.all(fileHandles.map((h) => h.getFile()))), ...files].filter((f) =>
    PRESENTATION_RE.test(f.name),
  );
  if (!all.length) return false;
  if (st(env).phase === 'closed') openImportWindow(env);
  await takeFiles(env, { files: all, ...(fileHandles.length ? { handles: fileHandles } : {}) });
  return true;
}

/** Gravar numa pasta do computador em vez da pasta de projetos do VNbobo. */
export async function chooseTargetFolder(env: Env): Promise<void> {
  try {
    const handle = await importDeps(env).pickTarget();
    if (handle) patch(env, { target: { kind: 'folder', name: handle.name, handle } });
  } catch (e) {
    patch(env, { message: `Não foi possível usar a pasta: ${(e as Error).message}` });
  }
}

export function targetServer(env: Env): void {
  patch(env, { target: { kind: 'server' } });
}

// ---------------------------------------------------------------------------------------------
// Perfil
// ---------------------------------------------------------------------------------------------

async function builtinProfile(env: Env, name: string): Promise<MacroRuleProfile> {
  // W20: sem o servidor, o perfil embutido vem do próprio bundle (o mesmo JSON validado)
  if (!hasServer()) {
    const { BUILTIN_PROFILES, loadBuiltinProfile } = await import('@vnbobo/importer/profiles');
    if (!(name in BUILTIN_PROFILES)) throw new Error(`o perfil "${name}" não existe`);
    return loadBuiltinProfile(name as keyof typeof BUILTIN_PROFILES);
  }
  const r = await importDeps(env).fetcher(`${IMPORT_API}/profile/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(`o perfil "${name}" não veio do VNbobo (${r.status})`);
  return (await r.json()) as MacroRuleProfile;
}

async function profileFor(env: Env): Promise<{ profile: MacroRuleProfile; store: boolean }> {
  const s = st(env);
  const choice = s.profile;
  if (choice.kind === 'file') return { profile: choice.profile as MacroRuleProfile, store: true };
  if (choice.kind === 'project') {
    const p = s.info?.profile;
    if (!p) throw new Error(s.info?.profileError ?? 'o perfil do projeto não foi encontrado');
    // o perfil gravado na importação anterior (`import/profile.json`) é regravado: `import/` é regenerado
    return { profile: p.profile, store: p.from === 'project' };
  }
  return { profile: await builtinProfile(env, 'generic'), store: false };
}

/** "Arquivo de perfil…": lê o JSON (o Worker VALIDA — é dado não confiável). */
export async function takeProfileFile(env: Env, file: Blob & { name: string }): Promise<void> {
  try {
    const profile = JSON.parse(await file.text()) as unknown;
    patch(env, { profile: { kind: 'file', name: file.name, profile }, message: null });
  } catch {
    patch(env, { message: `${file.name} não é um arquivo de perfil (JSON) válido.` });
  }
}

// ---------------------------------------------------------------------------------------------
// Importar
// ---------------------------------------------------------------------------------------------

/** Progresso na tela no máximo a cada 100 ms (o Worker manda um por slide). */
function progressSink(env: Env): (p: HostProgress) => void {
  let last = 0;
  let pending: HostProgress | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    timer = null;
    if (!pending) return;
    const p = pending;
    pending = null;
    last = performance.now();
    patch(env, { progress: { slides: p.slides, chapter: p.chapter, slide: p.slide, of: p.of, total: 0 } });
  };
  return (p) => {
    pending = p;
    if (timer) return;
    const wait = Math.max(0, 100 - (performance.now() - last));
    timer = setTimeout(flush, wait);
  };
}

async function writerFor(env: Env): Promise<ImportWriter> {
  const s = st(env);
  // W20: no editor como site, o destino padrão é "Projetos neste navegador" (a pasta `vnbobo-projetos/` do OPFS)
  if (s.target.kind === 'server' && !hasServer())
    return folderWriter((await browserProjectsRoot()) as unknown as DirHandleLike, {
      originals: [],
      dataFileNames: [],
    });
  const deps = importDeps(env);
  if (s.target.kind === 'folder') {
    const originals: unknown[] = [];
    if (s.draft?.origin.kind === 'folder' && s.draft.origin.handle) originals.push(s.draft.origin.handle);
    if (s.draft?.origin.kind === 'files') originals.push(...(s.draft.origin.handles ?? []));
    // os arquivos da `Data/` do jogo: a pasta escolhida não pode ser ela (nem uma cópia/subpasta dela)
    const dataFileNames = s.draft ? gameDataNames(s.draft) : [];
    return folderWriter(s.target.handle as DirHandleLike, { originals, dataFileNames });
  }
  return serverWriter(deps.fetcher);
}

/** Guarda os handles dos originais (Reimportar sem escolher de novo). */
async function rememberOriginals(env: Env, draft: ImportDraft, key: string): Promise<void> {
  const o: DraftOrigin = draft.origin;
  const rec: OriginalsRecord | null =
    o.kind === 'folder' && o.handle
      ? {
          key,
          projectId: draft.id,
          kind: 'folder',
          folder: o.handle,
          ...(draft.dataDir ? { dataDir: draft.dataDir } : {}),
          savedAt: Date.now(),
        }
      : o.kind === 'files' && o.handles?.length
        ? { key, projectId: draft.id, kind: 'files', files: [...o.handles], savedAt: Date.now() }
        : null;
  if (rec) await importDeps(env).originals.put(rec);
}

/** Importar (o botão da janela): converte, grava, troca e abre. */
export async function startImport(env: Env): Promise<ImportOutcome | null> {
  const s = st(env);
  const first = s.draft;
  // `preparing` = a reimportação acabou de achar os originais e segue direto
  if (!first || s.phase === 'running' || s.phase === 'finishing') return null;
  const problems = draftProblems(first);
  if (problems.length)
    return halt(env, { phase: s.phase === 'preparing' ? 'choose' : s.phase, message: problems.join(' ') });
  const mode: ImportMode = s.mode;
  const writeMode = mode === 'reimport' ? 'reimport' : 'new';
  const alive = beginFlow(env);
  // a pergunta "Salvar alterações?" vem ANTES dos minutos de importação (o projeto aberto vai ser trocado); gravar
  // nela relê o projeto (patches e títulos de agora) — o Reimportar já perguntou (`switchConfirmed`)
  if (!(await confirmOpenProject(env, alive, s.phase === 'preparing' ? 'choose' : s.phase))) return null;
  const draft = st(env).draft ?? first;
  const info = st(env).info;
  // o projeto aberto termina de ler as seções ANTES da conversão (as duas não disputam a thread principal)
  if (env.store.getState().loading) {
    patch(env, { phase: 'preparing', message: null, refusal: null });
    await settleOpenProject(env, alive);
    if (!alive()) return null;
  }
  const deps = importDeps(env);
  const t0 = performance.now();
  patch(env, { phase: 'running', startedAt: Date.now(), progress: null, message: null, refusal: null });
  let profile: { profile: MacroRuleProfile; store: boolean };
  try {
    profile = await profileFor(env);
  } catch (e) {
    return alive() ? halt(env, { phase: 'choose', message: `Perfil: ${(e as Error).message}` }) : null;
  }
  if (!alive()) return null;
  const patches: readonly PatchFile[] = mode === 'reimport' ? (info?.patches ?? []) : [];
  const writer = await writerFor(env);
  let have: ReadonlyMap<string, number>;
  try {
    ({ have } = await writer.begin(draft.id, writeMode));
  } catch (e) {
    if (!alive()) return null;
    if (e instanceof ImportRefusedError) return halt(env, { phase: 'choose', refusal: e.refusal });
    return halt(env, { phase: 'failed', message: (e as Error).message });
  }
  // cancelado enquanto o destino abria a gravação: descarta a pasta temporária
  if (!alive()) {
    await writer.abort();
    return null;
  }
  const run = hostImport({
    createWorker: deps.createWorker,
    start: workerStart(draft, profile.profile, patches),
    writer,
    have,
    onProgress: progressSink(env),
  });
  runs.set(env.store, run);
  const r = await run.done;
  runs.delete(env.store);
  if (r.status !== 'done') {
    await writer.abort();
    if (r.status === 'cancelled') return halt(env, { phase: 'cancelled', progress: null });
    const issues = r.issues?.length
      ? ` ${r.issues
          .slice(0, 3)
          .map((i) => `${i.path}: ${i.message}`)
          .join('; ')}`
      : '';
    return halt(env, { phase: 'failed', message: `A importação parou: ${r.message}${issues}` });
  }
  patch(env, { phase: 'finishing' });
  // `editor.json` já "em migração" (com uid: diário, Recentes e os originais lembrados por ele) e o perfil escolhido
  const uid = mode === 'reimport' ? info?.uid : deps.newUlid();
  let finish;
  try {
    if (mode !== 'reimport')
      await writer.putText(
        'editor.json',
        serializeDocument({ editedBy: 'novelo-editor', version: 1, uid: uid as string, state: 'migrating' }),
      );
    if (profile.store) await writer.putText('import/profile.json', serializeDocument(profile.profile));
    finish = await writer.finish();
  } catch (e) {
    await writer.abort();
    if (e instanceof ImportRefusedError) return halt(env, { phase: 'choose', refusal: e.refusal });
    return halt(env, { phase: 'failed', message: `A gravação não terminou: ${(e as Error).message}` });
  }
  await rememberOriginals(env, draft, originalsKey(draft.id, uid));
  // abre o projeto (sem perguntar de novo: a pergunta veio antes)
  let opened = false;
  try {
    if (s.target.kind === 'server' && !hasServer()) {
      void requestPersistence();
      const dir = await (await browserProjectsRoot()).getDirectoryHandle(draft.id);
      opened = await uiOpenSource(env, browserProjectSource(dir, draft.id, draft.title ?? draft.id), {}, true);
    } else if (s.target.kind === 'folder') {
      const parent = s.target.handle as FileSystemDirectoryHandle;
      opened = await uiOpenSource(env, createDirectorySource(await parent.getDirectoryHandle(draft.id)), {}, true);
    } else opened = await uiOpenSource(env, createRawDevSource('local', draft.id, deps.fetcher), {}, true);
  } catch (e) {
    patch(env, { message: `O projeto foi importado, mas não abriu: ${(e as Error).message}` });
  }
  const outcome: ImportOutcome = {
    projectId: draft.id,
    mode,
    report: r.report,
    ms: Math.round(performance.now() - t0),
    workerMs: r.workerMs,
    host: r.host,
    finish,
    permissions: st(env).permissions,
  };
  patch(env, {
    phase: opened ? 'closed' : 'failed',
    ...(opened ? {} : { message: st(env).message ?? 'O projeto foi importado, mas não abriu.' }),
    draft: opened ? null : draft,
    progress: null,
    outcome,
    reportOpen: true,
    reportFor: { projectId: draft.id, report: r.report },
  });
  return outcome;
}

/**
 * Cancelar (≤ 1 s: o Worker para no próximo slide; sem resposta, `terminate`). Antes de a conversão começar (conferindo
 * o projeto, pedindo permissão, lendo o perfil, abrindo a gravação), o fluxo para no próximo passo e nada é gravado.
 */
export function cancelImport(env: Env): void {
  const run = runs.get(env.store);
  if (run) return run.cancel();
  const s = st(env);
  if (s.phase !== 'preparing' && s.phase !== 'running') return;
  dropFlows(env);
  patch(env, { phase: 'cancelled', progress: null });
}

// ---------------------------------------------------------------------------------------------
// Reimportar / Importar como cópia
// ---------------------------------------------------------------------------------------------

async function projectInfo(env: Env, id: string): Promise<ProjectImportInfo> {
  const r = await importDeps(env).fetcher(`${IMPORT_API}/local/${encodeURIComponent(id)}/info`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`não foi possível ler o projeto (${r.status})`);
  return (await r.json()) as ProjectImportInfo;
}

/** O projeto aberto pode ser reimportado? (`null` = sim; senão o motivo). */
export function reimportBlocker(env: Env): string | null {
  const doc = env.store.getState().doc;
  if (!doc) return 'Abra um projeto importado do PowerPoint.';
  if (!doc.project.import) return 'Este projeto não veio de uma importação do PowerPoint.';
  if (!devLocation(env.source)) return 'Reimportar só funciona em projetos da pasta de projetos do VNbobo.';
  return null;
}

/**
 * Arquivo › Reimportar do PowerPoint: confere o projeto no servidor (migração concluída → "Importar como cópia"), acha
 * os originais pelos handles guardados (1 permissão por sessão) ou pede de novo, e importa por cima.
 */
export async function reimportProject(env: Env): Promise<ImportOutcome | null> {
  const why = reimportBlocker(env);
  const loc = devLocation(env.source);
  if (why || !loc) return halt(env, { phase: 'choose', mode: 'reimport', draft: null, message: why });
  if (isBusy(st(env))) return null;
  const alive = beginFlow(env);
  patch(env, {
    ...INITIAL_IMPORT,
    phase: 'preparing',
    mode: 'reimport',
    profile: { kind: 'project' },
    outcome: st(env).outcome,
    reportOpen: st(env).reportOpen,
    reportFor: st(env).reportFor,
    permissions: st(env).permissions,
  });
  let info: ProjectImportInfo;
  try {
    info = await projectInfo(env, loc.id);
  } catch (e) {
    return alive() ? halt(env, { phase: 'failed', message: (e as Error).message }) : null;
  }
  if (!alive()) return null;
  patch(env, { info });
  if (info.state === 'owned')
    return halt(env, {
      phase: 'choose',
      refusal: {
        code: 'owned',
        message:
          'A migração deste projeto foi concluída: ele é do editor agora e reimportar apagaria o que foi feito nele.',
        suggestion: `${loc.id}-copia`,
      },
    });
  if (info.patchError) return halt(env, { phase: 'failed', message: `Correções do projeto: ${info.patchError}` });
  if (!info.profile)
    return halt(env, { phase: 'failed', message: `Perfil do projeto: ${info.profileError ?? 'não encontrado'}` });
  const ok = await originalsFromMemory(env, info, alive);
  if (!ok || !alive()) return null;
  // "Salvar alterações?" DEPOIS da permissão dos originais (que precisa do clique em Reimportar, ainda recente) e
  // ANTES de converter; gravar nela relê os patches. Cancelar fecha a janela (volta ao projeto, nada mudou).
  if (!(await confirmOpenProject(env, alive, 'closed'))) return null;
  return startImport(env);
}

/** Os originais pelos handles guardados (`true` = rascunho pronto). Sem eles: a janela pede de novo. */
async function originalsFromMemory(env: Env, info: ProjectImportInfo, alive: () => boolean): Promise<boolean> {
  const deps = importDeps(env);
  const sources = info.import?.sources ?? [];
  const rec = await deps.originals.get(originalsKey(info.id, info.uid));
  if (!alive()) return false;
  const asked = { count: 0 };
  try {
    if (rec?.kind === 'folder' && rec.folder && (await ensureRead(rec.folder, true, asked))) {
      patch(env, { permissions: st(env).permissions + asked.count });
      const handle = rec.folder as FileSystemDirectoryHandle;
      const tree = await walkDirectory(handle as never);
      if (!alive()) return false;
      return applyMatch(env, info, { kind: 'folder', name: handle.name, tree, handle }, rec.dataDir ?? null);
    }
    if (rec?.kind === 'files' && rec.files?.length) {
      let granted = true;
      for (const h of rec.files) granted = granted && (await ensureRead(h, true, asked));
      patch(env, { permissions: st(env).permissions + asked.count });
      if (granted) {
        const files = await Promise.all(rec.files.map((h) => (h as FileSystemFileHandle).getFile()));
        if (!alive()) return false;
        return applyMatch(env, info, { kind: 'files', files, handles: rec.files }, null);
      }
    }
  } catch {
    // o arquivo/pasta mudou de lugar: pede de novo
  }
  if (!alive()) return false;
  patch(env, {
    phase: 'choose',
    needOriginals: sources.map((s) => s.file),
    message: null,
  });
  return false;
}

type Originals = ({ kind: 'folder' } & PickedFolder) | ({ kind: 'files' } & PickedFiles);

/** A pessoa escolheu de novo (outra porta do lançador, outro navegador, handle sem permissão). */
async function takeOriginalsAgain(env: Env, o: Originals): Promise<void> {
  const info = st(env).info;
  if (!info) return;
  const dataDir = o.kind === 'folder' ? (describeGameFolder(o.tree).dataDir ?? null) : null;
  if (applyMatch(env, info, o, dataDir)) patch(env, { needOriginals: null });
}

/** Casa os originais achados com as fontes da importação anterior; pronto = rascunho na janela. */
function applyMatch(env: Env, info: ProjectImportInfo, o: Originals, dataDir: string | null): boolean {
  const s = st(env);
  const available = o.kind === 'folder' ? treeEntries(o.tree) : o.files.map((f) => ({ path: f.name, file: f }));
  const match = matchReimport(info.import?.sources ?? [], available);
  if (match.missing.length) {
    patch(env, {
      phase: 'choose',
      needOriginals: match.missing,
      message: `Não achei ${match.missing.join(', ')}. Escolha a pasta do jogo (ou os arquivos) com esses nomes.`,
    });
    return false;
  }
  const origin: DraftOrigin =
    o.kind === 'folder'
      ? { kind: 'folder', name: o.name, tree: o.tree, ...(o.handle !== undefined ? { handle: o.handle } : {}) }
      : { kind: 'files', ...(o.handles?.length ? { handles: o.handles } : {}) };
  const draft = reimportDraft(info, match, origin, dataDir);
  if (s.mode === 'copy') {
    const id = s.refusal?.suggestion ?? `${info.id}-copia`;
    patch(env, { draft: { ...draft, id, title: `${draft.title} (cópia)` } });
  } else patch(env, { draft });
  patch(env, { sizeChanged: match.matched.filter((m) => m.sizeChanged).map((m) => m.name) });
  return true;
}

/** "Importar como cópia" (projeto com a migração concluída): os mesmos originais e perfil, num projeto NOVO. */
export async function importAsCopy(env: Env): Promise<void> {
  const s = st(env);
  const info = s.info;
  if (!info) return;
  const alive = beginFlow(env);
  patch(env, { mode: 'copy', phase: 'preparing', refusal: s.refusal, profile: { kind: 'project' } });
  const ok = await originalsFromMemory(env, info, alive);
  if (ok && alive()) patch(env, { phase: 'choose' });
}

// ---------------------------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------------------------

/** Abre o painel Relatório da importação do projeto aberto (lê `import/report.json` pelo servidor). */
export async function showImportReport(env: Env): Promise<void> {
  const doc = env.store.getState().doc;
  if (!doc) return;
  const s = st(env);
  if (s.reportFor?.projectId === doc.project.id) return void patch(env, { reportOpen: true });
  const loc = devLocation(env.source);
  if (!loc) return;
  try {
    const r = await importDeps(env).fetcher(`${IMPORT_API}/local/${encodeURIComponent(loc.id)}/report`, {
      cache: 'no-store',
    });
    if (!r.ok) return;
    patch(env, { reportOpen: true, reportFor: { projectId: doc.project.id, report: await r.json() } });
  } catch {
    // sem relatório
  }
}

export function closeImportReport(env: Env): void {
  patch(env, { reportOpen: false });
}
