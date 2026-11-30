/**
 * W20 — PROJETOS NESTE NAVEGADOR (docs/W20_EDITOR_WEB.md §2a): no editor como site, os jogos ficam no armazenamento
 * privado do site (OPFS — `navigator.storage.getDirectory()`), na pasta `vnbobo-projetos/`, uma subpasta por projeto
 * com o NOME = ID do projeto (`projectSlug`, a mesma regra do servidor). Dentro, a pasta de projeto de sempre
 * (`project.json`, `chapters/`, `assets/`, `editor.json` `owned`): a mesma fonte de pasta do computador
 * (`createDirectorySource`), com a chave `nav:<id>` (trava entre abas e diário próprios).
 *
 * - renomear muda só o TÍTULO (IDs estáveis: os saves do jogador e o diário são por ID/`uid`);
 * - excluir recusa o projeto aberto (nesta ou noutra aba — trava `novelo:<uid>`), apaga a pasta, tira dos Recentes e
 *   apaga o diário do `uid`;
 * - o espaço (`estimate`) e o "guardado de forma permanente" (`persist`) aparecem na página Abrir.
 *
 * O `vnbobo-projetos/` isola de outros sites da mesma origem (`<usuário>.github.io` é a origem de TODOS os Pages do
 * usuário, inclusive jogos publicados lá). Testável com um handle falso (`setBrowserRootForTests`).
 */
import { serializeDocument, type Project } from '@vnbobo/format';
import { commitFiles } from './commit.ts';
import { createDirectorySource, directoryFs, type DirectorySource } from './directory-source.ts';
import { textBytes } from './fs.ts';
import { defaultJournalStore } from './idb.ts';
import { isQuotaError, QUOTA_TEXT } from './errors.ts';
import { EDITOR_META_FILE } from './migration.ts';
import { writeNewProject } from './new-project.ts';
import { removeRecent } from './recents.ts';
import { newProjectFiles, projectSlug, type TemplateInfo } from './templates.ts';

/** Pasta (no OPFS do site) com os projetos deste navegador. */
export const BROWSER_PROJECTS_DIR = 'vnbobo-projetos';
/** Prefixo da chave/Recentes/URL de um projeto deste navegador (`nav:<id>`; na URL, `?project=nav/<id>`). */
export const BROWSER_KEY_PREFIX = 'nav:';
/** O `@font-face` das fontes livres no editor como site (`dist/site/editor/fonts/fonts.css`). */
export const SITE_FONT_CSS = './fonts/fonts.css';
/** Acima desta fração da cota o espaço aparece em amarelo. */
export const QUOTA_WARN_FRACTION = 0.8;
/** ID que serve de nome de pasta de projeto deste navegador (o mesmo do `?project=`). */
export const BROWSER_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;

export { QUOTA_TEXT };

export interface BrowserProjectInfo {
  /** ID = nome da pasta. */
  readonly id: string;
  readonly title: string;
  readonly slides: number;
  /** `editor.json`: `owned` (do editor), `migrating` (importado) ou sem o arquivo. */
  readonly state: 'owned' | 'migrating' | 'none';
  /** `uid` do `editor.json` (trava entre abas e diário). */
  readonly uid: string | null;
  /** Última gravação (data do `project.json`, ms). */
  readonly modifiedAt: number;
  /** Bytes da pasta inteira. */
  readonly bytes: number;
  /** A pasta não tem um `project.json` legível ("Projeto danificado" — nunca some calado). */
  readonly damaged?: boolean;
}

type Dir = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  removeEntry(name: string, o?: { recursive?: boolean }): Promise<void>;
};

let testRoot: FileSystemDirectoryHandle | null = null;

/** (Testes) a raiz do OPFS (um handle falso); `null` volta ao `navigator.storage`. */
export function setBrowserRootForTests(root: FileSystemDirectoryHandle | null): void {
  testRoot = root;
}

/** O navegador tem o armazenamento de pastas do site (OPFS)? */
export function hasBrowserStorage(): boolean {
  if (testRoot) return true;
  const s = (globalThis as { navigator?: Navigator }).navigator?.storage;
  return typeof s?.getDirectory === 'function';
}

/** A pasta `vnbobo-projetos/` (criada na 1ª vez). */
export async function browserProjectsRoot(): Promise<FileSystemDirectoryHandle> {
  const base = testRoot ?? (await navigator.storage.getDirectory());
  return base.getDirectoryHandle(BROWSER_PROJECTS_DIR, { create: true });
}

const dec = new TextDecoder();

async function readJsonIn(dir: FileSystemDirectoryHandle, name: string): Promise<{ data: unknown; file: File } | null> {
  try {
    const file = await (await dir.getFileHandle(name)).getFile();
    return { data: JSON.parse(dec.decode(new Uint8Array(await file.arrayBuffer()))) as unknown, file };
  } catch {
    return null;
  }
}

async function folderBytes(dir: FileSystemDirectoryHandle): Promise<number> {
  let n = 0;
  for await (const h of (dir as Dir).values()) {
    if (h.kind === 'directory') n += await folderBytes(h as FileSystemDirectoryHandle);
    else n += (await (h as FileSystemFileHandle).getFile()).size;
  }
  return n;
}

const slidesOf = (p: Partial<Project>): number =>
  (p.chapters ?? []).reduce((n, c) => n + (c.sections ?? []).reduce((m, s) => m + (s.slides?.length ?? 0), 0), 0);

/** Informações de UMA pasta de projeto (lê `project.json` e `editor.json`). */
export async function browserProjectInfo(id: string, dir: FileSystemDirectoryHandle): Promise<BrowserProjectInfo> {
  const bytes = await folderBytes(dir).catch(() => 0);
  const project = await readJsonIn(dir, 'project.json');
  const meta = await readJsonIn(dir, EDITOR_META_FILE);
  const p = project?.data as Partial<Project> | undefined;
  if (!p || typeof p !== 'object' || typeof p.title !== 'string')
    return { id, title: id, slides: 0, state: 'none', uid: null, modifiedAt: 0, bytes, damaged: true };
  const m = meta?.data as { state?: unknown; uid?: unknown } | undefined;
  return {
    id,
    title: p.title,
    slides: slidesOf(p),
    state: m?.state === 'owned' ? 'owned' : m?.state === 'migrating' ? 'migrating' : 'none',
    uid: typeof m?.uid === 'string' ? m.uid : null,
    modifiedAt: project?.file.lastModified ?? 0,
    bytes,
  };
}

/** Os projetos deste navegador (mais recentes primeiro). */
export async function listBrowserProjects(): Promise<BrowserProjectInfo[]> {
  const root = await browserProjectsRoot();
  const out: BrowserProjectInfo[] = [];
  for await (const h of (root as Dir).values()) {
    if (h.kind !== 'directory') continue;
    out.push(await browserProjectInfo(h.name, h as FileSystemDirectoryHandle));
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt || a.id.localeCompare(b.id));
}

/** IDs (pastas) já usados neste navegador. */
export async function browserProjectIds(): Promise<string[]> {
  const root = await browserProjectsRoot();
  const out: string[] = [];
  for await (const h of (root as Dir).values()) if (h.kind === 'directory') out.push(h.name);
  return out.sort();
}

/** A fonte de um projeto deste navegador (chave `nav:<id>`, as fontes livres do site). */
export function browserProjectSource(dir: FileSystemDirectoryHandle, id: string, title: string): DirectorySource {
  return createDirectorySource(dir, {
    key: `${BROWSER_KEY_PREFIX}${id}`,
    label: `${title} (neste navegador)`,
    fontCssBase: SITE_FONT_CSS,
  });
}

/** O ID de projeto deste navegador de uma fonte (`null` = outra fonte). */
export function browserIdOf(source: { key: string } | null | undefined): string | null {
  return source?.key.startsWith(BROWSER_KEY_PREFIX) ? source.key.slice(BROWSER_KEY_PREFIX.length) : null;
}

/** Abre um projeto deste navegador pelo ID (`null` = a pasta não existe mais). */
export async function openBrowserProject(id: string): Promise<DirectorySource | null> {
  if (!BROWSER_ID_RE.test(id)) return null;
  const root = await browserProjectsRoot();
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await root.getDirectoryHandle(id);
  } catch {
    return null;
  }
  const info = await browserProjectInfo(id, dir);
  if (info.damaged) return null;
  return browserProjectSource(dir, id, info.title);
}

/** Uma pasta NOVA (vazia) para um projeto: o ID sai do título, sem repetir os deste navegador. */
export async function newBrowserFolder(title: string): Promise<{ id: string; dir: FileSystemDirectoryHandle }> {
  const root = await browserProjectsRoot();
  const id = projectSlug(title, await browserProjectIds());
  return { id, dir: await root.getDirectoryHandle(id, { create: true }) };
}

/** Novo projeto (um modelo) neste navegador. */
export async function createBrowserProject(
  template: TemplateInfo['id'],
  title: string,
  opts: { newUlid?: () => string } = {},
): Promise<{ id: string; source: DirectorySource }> {
  void requestPersistence();
  const { id, dir } = await newBrowserFolder(title);
  try {
    await writeNewProject(
      directoryFs(dir),
      newProjectFiles(template, { id, title, ...(opts.newUlid ? { newUlid: opts.newUlid } : {}) }),
    );
  } catch (e) {
    await removeBrowserFolder(id).catch(() => undefined);
    throw quotaFriendly(e);
  }
  return { id, source: browserProjectSource(dir, id, title) };
}

/**
 * Renomear (projeto FECHADO): troca o título no `project.json` pelo commit em duas fases. O ID e a pasta NÃO mudam.
 * O projeto aberto é renomeado pelo comando de sempre (Informações) — quem chama decide.
 */
export async function renameBrowserProjectFile(id: string, title: string): Promise<void> {
  const clean = title.trim();
  if (!clean) throw new Error('O nome não pode ficar vazio.');
  const root = await browserProjectsRoot();
  const dir = await root.getDirectoryHandle(id);
  const cur = await readJsonIn(dir, 'project.json');
  const p = cur?.data as (Project & Record<string, unknown>) | undefined;
  if (!p || typeof p !== 'object') throw new Error('Este projeto está danificado (sem project.json legível).');
  const next = { ...p, title: clean };
  await commitFiles(directoryFs(dir), [{ path: 'project.json', data: textBytes(serializeDocument(next)) }]);
}

/** Apaga a pasta do projeto (sem perguntar — quem chama pergunta e confere a trava). */
export async function removeBrowserFolder(id: string): Promise<void> {
  const root = (await browserProjectsRoot()) as Dir;
  await root.removeEntry(id, { recursive: true });
}

/** O projeto está aberto em alguma aba deste navegador (trava `novelo:<uid>`)? */
export async function isOpenInSomeTab(uid: string | null): Promise<boolean> {
  if (!uid) return false;
  const locks = (globalThis as { navigator?: Navigator }).navigator?.locks;
  if (!locks?.query) return false;
  try {
    const snap = await locks.query();
    const name = `novelo:${uid}`;
    return [...(snap.held ?? []), ...(snap.pending ?? [])].some((l) => l.name === name);
  } catch {
    return false;
  }
}

/** Exclui: pasta, Recentes e diário do `uid` (a pergunta e a trava ficam com quem chama). */
export async function deleteBrowserProject(info: Pick<BrowserProjectInfo, 'id' | 'uid'>): Promise<void> {
  await removeBrowserFolder(info.id);
  await removeRecent(`${BROWSER_KEY_PREFIX}${info.id}`);
  const journal = defaultJournalStore();
  if (journal && info.uid) {
    await journal.delete(info.uid).catch(() => undefined);
    await journal.deleteBlobs(info.uid).catch(() => undefined);
  }
}

export interface StorageInfo {
  usage: number | null;
  quota: number | null;
  /** `true` = o navegador não apaga sozinho; `false` = pode apagar se faltar espaço; `null` = não sabe. */
  persisted: boolean | null;
}

/** Espaço usado/cota e se o armazenamento é permanente. */
export async function storageInfo(): Promise<StorageInfo> {
  const s = (globalThis as { navigator?: Navigator }).navigator?.storage;
  let usage: number | null = null;
  let quota: number | null = null;
  let persisted: boolean | null = null;
  try {
    const e = await s?.estimate?.();
    usage = e?.usage ?? null;
    quota = e?.quota ?? null;
  } catch {
    // sem estimativa
  }
  try {
    persisted = (await s?.persisted?.()) ?? null;
  } catch {
    persisted = null;
  }
  return { usage, quota, persisted };
}

/** Pede ao navegador para não apagar os projetos (na 1ª criação/importação). */
export async function requestPersistence(): Promise<boolean> {
  try {
    const s = (globalThis as { navigator?: Navigator }).navigator?.storage;
    if (await s?.persisted?.()) return true;
    return (await s?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

/** Erro de cota (`QuotaExceededError`) vira a mensagem clara; o resto passa como está. */
export function quotaFriendly(e: unknown): Error {
  if (isQuotaError(e)) return new Error(QUOTA_TEXT);
  return e instanceof Error ? e : new Error(String(e));
}

/** "12 MB" (pt-BR). */
export function formatStorage(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3)).toLocaleString('pt-BR')} KB`;
}

/** O `?project=` da URL para um projeto deste navegador. */
export const browserProjectParam = (id: string): string => `nav/${id}`;

/** O `editor.json` de um projeto deste navegador (para o `uid`). */
export async function browserProjectUid(id: string): Promise<string | null> {
  try {
    const dir = await (await browserProjectsRoot()).getDirectoryHandle(id);
    const m = (await readJsonIn(dir, EDITOR_META_FILE))?.data as { uid?: unknown } | undefined;
    return typeof m?.uid === 'string' ? m.uid : null;
  } catch {
    return null;
  }
}
