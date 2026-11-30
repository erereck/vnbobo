/**
 * NOVO PROJETO e SALVAR COMO (docs/EDITOR.md §2 fluxo 1, §8; PLANO_F4 E02).
 *
 * - Novo projeto: um modelo (`templates.ts`) gravado pelo commit em duas fases numa pasta NOVA — no
 *   servidor local (`local/projects/<id>`, a pasta de projetos do lançador), ou numa pasta do
 *   computador (dentro da escolhida, numa subpasta com o nome do projeto quando ela não está vazia).
 * - Salvar como: COPIA a pasta inteira (inclusive `assets/`) para o destino e passa a editar a cópia
 *   — o mesmo documento e a mesma história (como o PowerPoint), com `editor.json` NOVO (`owned`,
 *   outro `uid`) e o `project.id` da pasta nova (os saves do jogador não se misturam com os do
 *   original). As mudanças não gravadas vão para a cópia na mesma operação.
 */
import { newUlid as formatUlid, serializeDocument } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import { commitFiles, SAVE_MANIFEST, TMP_SUFFIX } from './commit.ts';
import { copyDevProject, createDevProject, createRawDevSource, devLocation, type DevRoot } from './dev-source.ts';
import { browserProjectSource, newBrowserFolder } from './browser-projects.ts';
import { createDirectorySource, directoryFs } from './directory-source.ts';
import { textBytes, type ProjectFs } from './fs.ts';
import { sha256Hex } from './hash.ts';
import { journalKeyOf } from './journal.ts';
import { EDITOR_META_FILE, type EditorMeta } from './migration.ts';
import { journalOfSession, moveSessionLock } from './open.ts';
import { rebaseProjectId, saveProject, setProjectId, tidyJournal, type SaveOptions, type SaveResult } from './save.ts';
import { sessionOf } from './session.ts';
import { patchIoView } from './view.ts';
import type { ProjectSource } from './source.ts';
import { isSwitchable } from './switchable.ts';
import { newProjectFiles, type TemplateInfo } from './templates.ts';
import { serverFetch } from '../app/host.ts';

export interface CreatedProject {
  source: ProjectSource;
  id: string;
}

/** Grava os arquivos de um projeto novo numa pasta (commit em duas fases). */
export async function writeNewProject(fs: ProjectFs, files: Record<string, string>): Promise<void> {
  const ordered = Object.keys(files).sort((a, b) =>
    a === 'project.json' ? 1 : b === 'project.json' ? -1 : a < b ? -1 : 1,
  );
  await commitFiles(
    fs,
    ordered.map((path) => ({ path, data: textBytes(files[path] as string) })),
  );
}

/** Novo projeto no servidor local (`local/projects/<id>` ou a pasta de projetos do lançador). */
export async function createProjectOnServer(
  template: TemplateInfo['id'],
  opts: { id: string; title: string; fetcher?: typeof fetch; newUlid?: () => string },
): Promise<CreatedProject> {
  const fetcher = opts.fetcher ?? serverFetch;
  await createDevProject('local', opts.id, fetcher);
  const source = createRawDevSource('local', opts.id, fetcher);
  await writeNewProject(
    source.fs as ProjectFs,
    newProjectFiles(template, { id: opts.id, title: opts.title, ...(opts.newUlid ? { newUlid: opts.newUlid } : {}) }),
  );
  return { source, id: opts.id };
}

/** Pasta vazia? (ignora arquivos ocultos do sistema). */
async function isEmptyDir(dir: FileSystemDirectoryHandle): Promise<boolean> {
  for await (const h of (dir as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> }).values()) {
    if (!h.name.startsWith('.') && h.name !== 'desktop.ini' && h.name !== 'Thumbs.db') return false;
  }
  return true;
}

/** Pasta de destino: a escolhida se vazia, senão uma subpasta nova com o nome do projeto. */
export async function targetFolder(picked: FileSystemDirectoryHandle, id: string): Promise<FileSystemDirectoryHandle> {
  if (await isEmptyDir(picked)) return picked;
  let name = id;
  for (let n = 2; ; n++) {
    try {
      await picked.getDirectoryHandle(name);
      name = `${id}-${n}`;
    } catch {
      return picked.getDirectoryHandle(name, { create: true });
    }
  }
}

/** Novo projeto numa pasta do computador (handle escolhido ou do OPFS). */
export async function createProjectInFolder(
  template: TemplateInfo['id'],
  picked: FileSystemDirectoryHandle,
  opts: { id: string; title: string; newUlid?: () => string },
): Promise<CreatedProject> {
  const dir = await targetFolder(picked, opts.id);
  await writeNewProject(
    directoryFs(dir),
    newProjectFiles(template, { id: opts.id, title: opts.title, ...(opts.newUlid ? { newUlid: opts.newUlid } : {}) }),
  );
  return { source: createDirectorySource(dir), id: opts.id };
}

/** Copia todos os arquivos de um projeto entre duas pastas (menos `.tmp`, manifesto e `editor.json`). */
export async function copyProjectFiles(
  from: ProjectFs,
  to: ProjectFs,
  onProgress?: (done: number, total: number) => void,
): Promise<{ files: number; bytes: number }> {
  if (!from.list) throw new Error('Esta pasta não pode ser listada para copiar.');
  const all = (await from.list('')).filter(
    (p) => !p.endsWith(TMP_SUFFIX) && p !== SAVE_MANIFEST && p !== EDITOR_META_FILE && !p.startsWith('.'),
  );
  let bytes = 0;
  for (let i = 0; i < all.length; i++) {
    const p = all[i] as string;
    const data = await from.read(p);
    if (data) {
      await to.write(p, data);
      bytes += data.byteLength;
    }
    onProgress?.(i + 1, all.length);
  }
  return { files: all.length, bytes };
}

/** Troca o ID do projeto (Salvar como) — mora em `save.ts` (o Salvar também usa). */
export { rebaseProjectId, setProjectId };

export type SaveAsTarget =
  | { kind: 'server'; id: string; fetcher?: typeof fetch }
  | { kind: 'folder'; handle: FileSystemDirectoryHandle; id: string }
  /** W20: uma pasta nova em "Projetos neste navegador" (o ID sai do nome, sem repetir os de lá). */
  | { kind: 'browser'; id: string; title: string };

export interface SaveAsResult extends SaveResult {
  /** Onde ficou a cópia. */
  target?: ProjectSource;
  /** W20: o ID da cópia (no navegador pode diferir do pedido). */
  id?: string;
}

/**
 * Salvar como: copia a pasta do projeto aberto para `target` e passa a editar a cópia (mesmo
 * documento, mesma história). A fonte que a janela guarda (trocável) passa a apontar para a cópia.
 */
export async function saveProjectAs(
  store: EditorStore,
  target: SaveAsTarget,
  opts: SaveOptions & { onProgress?: (done: number, total: number) => void } = {},
): Promise<SaveAsResult> {
  const session = sessionOf(store);
  const st = store.getState();
  const t0 = performance.now();
  const fail = (message: string): SaveAsResult => ({
    status: 'failed',
    written: [],
    removed: [],
    skipped: [],
    ms: performance.now() - t0,
    timings: { prepare: 0, serialize: 0, hash: 0, send: 0, validate: 0, conflicts: 0, write: 0, after: 0 },
    warnings: [],
    message,
  });
  if (!st.doc || !session.source) return fail('Nenhum projeto aberto.');
  st.flushPending();
  const current = isSwitchable(session.source) ? session.source.target : session.source;
  const loc = devLocation(current);
  let copy: ProjectSource;
  /** O ID da cópia (no navegador, o da pasta nova — pode ganhar `-2` se o nome já existir). */
  let newId = target.id;
  try {
    if (target.kind === 'browser') {
      const made = await newBrowserFolder(target.title);
      newId = made.id;
      await copyProjectFiles(current.fs ?? readOnlyFs(current), directoryFs(made.dir), opts.onProgress);
      copy = browserProjectSource(made.dir, made.id, target.title);
      await (copy as ReturnType<typeof createDirectorySource>).prepare(st.doc.project);
    } else if (target.kind === 'server') {
      const fetcher = target.fetcher ?? serverFetch;
      if (loc) await copyDevProject(loc, target.id, fetcher);
      else {
        await createDevProject('local', target.id, fetcher);
        const dst = createRawDevSource('local' as DevRoot, target.id, fetcher);
        await copyProjectFiles(current.fs ?? readOnlyFs(current), dst.fs as ProjectFs, opts.onProgress);
      }
      copy = createRawDevSource('local', target.id, fetcher);
    } else {
      const dir = await targetFolder(target.handle, target.id);
      await copyProjectFiles(current.fs ?? readOnlyFs(current), directoryFs(dir), opts.onProgress);
      copy = createDirectorySource(dir);
      await (copy as ReturnType<typeof createDirectorySource>).prepare(st.doc.project);
    }
  } catch (e) {
    return fail(`Não foi possível copiar o projeto: ${(e as Error).message}`);
  }
  // a cópia é do editor (`owned`, uid novo) — grava o editor.json já
  const meta: EditorMeta = {
    editedBy: 'novelo-editor',
    version: 1,
    uid: (opts.newUlid ?? (() => formatUlid()))(),
    state: 'owned',
  };
  try {
    await commitFiles(copy.fs as ProjectFs, [{ path: EDITOR_META_FILE, data: textBytes(serializeDocument(meta)) }]);
  } catch (e) {
    return fail(`Não foi possível gravar na cópia: ${(e as Error).message}`);
  }
  // passa a editar a cópia: mesma sessão (hashes valem — os bytes copiados são os do disco)
  const oldKey = journalKeyOf(session, st.doc.project.id);
  if (isSwitchable(session.source)) session.source.retarget(copy);
  else session.source = copy;
  session.meta = meta;
  session.patches = null;
  // o ID agora é o da pasta nova (o Salvar confere — desfazer além daqui não o devolve ao original)
  session.projectId = newId;
  // cópia recém-feita (sem manifesto: a gravação do `editor.json` acabou de terminar)
  session.manifestChecked = true;
  for (const k of [...session.hashes.keys()])
    if (k === EDITOR_META_FILE || k.startsWith('patches/')) session.hashes.delete(k);
  session.hashes.set(EDITOR_META_FILE, await sha256Hex(textBytes(serializeDocument(meta))));
  // fonte sem `fs` (exemplo embutido) não guardou o hash do que leu: confere na cópia
  const known = ['project.json', ...st.doc.project.chapters.flatMap((c) => c.sections.map((s) => s.file))];
  for (const path of known) {
    if (session.hashes.has(path)) continue;
    const data = await (copy.fs as ProjectFs).read(path);
    if (data) session.hashes.set(path, await sha256Hex(data));
  }
  // a cópia é OUTRO projeto para a trava entre abas: solta a do original (outra aba pode editá-lo) e
  // pega a da cópia com os avisos da sessão ("também aberto em outra aba")
  await moveSessionLock(store, meta.uid);
  patchIoView(store, { readOnly: null, otherTab: null });
  // o diário (e os bytes pendentes) vão com as alterações para a cópia: o original não oferece
  // "Recuperar…" do que foi gravado na cópia
  const journal = opts.journal === undefined ? journalOfSession(session) : opts.journal;
  if (journal) await tidyJournal(store, session, journal, oldKey, meta.uid);
  // o ID da pasta nova SEM entrada na história: o 1º Ctrl+Z desfaz uma edição de verdade, desfazer
  // nunca devolve o ID do original e o Salvar não apaga o refazer (`rebaseProjectId`)
  rebaseProjectId(store, newId);
  const r = await saveProject(store, opts);
  return { ...r, target: copy, id: newId };
}

/** `ProjectFs` só de leitura sobre uma fonte sem `fs` (exemplo embutido → cópia por arquivos). */
function readOnlyFs(source: ProjectSource): ProjectFs {
  const enc = new TextEncoder();
  const fail = (): Promise<never> => Promise.reject(new Error('somente leitura'));
  return {
    async read(path) {
      try {
        return enc.encode(JSON.stringify(await source.readJson(path)));
      } catch {
        return null;
      }
    },
    write: fail,
    move: fail,
    remove: fail,
  };
}
