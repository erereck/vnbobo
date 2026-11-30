/**
 * W20 — Exportar / Importar projeto (.zip) pela interface (Arquivo › Exportar; Arquivo › Abrir › Importar projeto),
 * nos DOIS modos: no editor como site o zip importado vai para "Projetos neste navegador"; com o servidor do VNbobo,
 * para os Projetos locais (pasta de projetos do portátil). O núcleo puro está em `io/project-zip.ts`.
 */
import type { EditorEnv } from '../env.tsx';
import { hasServer } from '../host.ts';
import {
  browserIdOf,
  browserProjectSource,
  browserProjectsRoot,
  deleteBrowserProject,
  isOpenInSomeTab,
  listBrowserProjects,
  newBrowserFolder,
  openBrowserProject,
  quotaFriendly,
  requestPersistence,
  type BrowserProjectInfo,
} from '../../io/browser-projects.ts';
import { createDevProject, createRawDevSource, devLocation, listDevProjects } from '../../io/dev-source.ts';
import { directoryFs } from '../../io/directory-source.ts';
import { downloadBytes } from '../../io/download.ts';
import type { ProjectFs } from '../../io/fs.ts';
import { EDITOR_META_FILE } from '../../io/migration.ts';
import { markBackup } from '../../io/backup-reminder.ts';
import {
  asCopy,
  exportProjectZip,
  missingAssetsText,
  readProjectZip,
  renameCopy,
  writeImportedProject,
  type ImportedProjectZip,
} from '../../io/project-zip.ts';
import { confirmSwitch, sessionOf } from '../../io/session.ts';
import { isSwitchable } from '../../io/switchable.ts';
import { projectSlug } from '../../io/templates.ts';
import { ioView } from '../../io/view.ts';
import { openBrowserId, uiOpenSource, uiSave } from './actions.ts';
import { askChoice } from './dialogs.ts';

type Env = Pick<EditorEnv, 'store' | 'source'>;

const mb = (n: number): string => `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;

/** Arquivo › Exportar › Exportar projeto (.zip) — o projeto ABERTO (pergunta "Salvar antes?" com mudança). */
export async function uiExportOpenProject(env: Env): Promise<boolean> {
  const store = env.store;
  const st = store.getState();
  if (!st.doc) return false;
  st.flushPending();
  if (st.isDirty() && ioView(st).readOnly === null) {
    const a = await askChoice(store, {
      title: 'Salvar antes de exportar?',
      text: 'O .zip leva o que está gravado. Há alterações ainda não salvas.',
      choices: [
        { id: 'save', label: 'Salvar e exportar' },
        { id: 'saved', label: 'Exportar sem salvar' },
        { id: 'cancel', label: 'Cancelar' },
      ],
      testid: 'dialog-export-save',
    });
    if (a !== 'save' && a !== 'saved') return false;
    if (a === 'save') {
      const r = await uiSave(env);
      if (r.status !== 'saved' && r.status !== 'nothing') return false;
    }
  }
  const src = sessionOf(store).source;
  const real = src && isSwitchable(src) ? src.target : src;
  if (!real) return false;
  const doc = store.getState().doc;
  const id = browserIdOf(real) ?? devLocation(real)?.id ?? doc?.project.id ?? 'projeto';
  try {
    const r = await exportProjectZip(real, id);
    downloadBytes(r.zip, r.name);
    markBackup();
    store
      .getState()
      .notify('info', `Exportado: ${r.name} (${r.files.toLocaleString('pt-BR')} arquivos, ${mb(r.zip.byteLength)}).`);
    return true;
  } catch (e) {
    store.getState().notify('error', `Não foi possível exportar: ${(e as Error).message}`);
    return false;
  }
}

/** Exportar um projeto deste navegador direto da lista (sem abrir). */
export async function uiExportBrowserProject(env: Env, info: BrowserProjectInfo): Promise<boolean> {
  const source = await openBrowserProject(info.id).catch(() => null);
  if (!source) {
    env.store.getState().notify('warning', `Não foi possível ler "${info.title}".`);
    return false;
  }
  try {
    const r = await exportProjectZip(source, info.id);
    downloadBytes(r.zip, r.name);
    markBackup();
    env.store.getState().notify('info', `Exportado: ${r.name} (${r.files.toLocaleString('pt-BR')} arquivos).`);
    return true;
  } catch (e) {
    env.store.getState().notify('error', `Não foi possível exportar: ${(e as Error).message}`);
    return false;
  } finally {
    source.dispose?.();
  }
}

/** Pergunta do `uid` repetido: Substituir / Criar uma cópia / Cancelar. */
async function askSameProject(env: Env, title: string, canReplace: boolean): Promise<'replace' | 'copy' | null> {
  const a = await askChoice(env.store, {
    title: `"${title}" já está aqui`,
    text: canReplace
      ? 'O zip é do mesmo projeto. Substituir apaga o que está aqui e põe o do zip no lugar; Criar uma cópia guarda os dois.'
      : 'O zip é do mesmo projeto. Criar uma cópia guarda os dois (o original não muda).',
    choices: [
      ...(canReplace ? [{ id: 'replace', label: 'Substituir' }] : []),
      { id: 'copy', label: 'Criar uma cópia' },
      { id: 'cancel', label: 'Cancelar' },
    ],
    testid: 'dialog-import-same',
  });
  return a === 'replace' || a === 'copy' ? a : null;
}

/** Arquivo › Abrir › Importar projeto (.zip): confere, grava numa pasta NOVA e abre. */
export async function uiImportProjectZip(env: Env, file: Blob): Promise<boolean> {
  const store = env.store;
  let z: ImportedProjectZip;
  try {
    z = readProjectZip(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    store.getState().notify('error', `Não foi possível importar: ${(e as Error).message}`);
    return false;
  }
  try {
    return hasServer() ? await importToServer(env, z) : await importToBrowser(env, z);
  } catch (e) {
    store.getState().notify('error', `Não foi possível importar: ${quotaFriendly(e).message}`);
    return false;
  }
}

/** R1-05: o zip não trouxe arquivos que o projeto cita — avisa (o projeto abre mesmo assim). */
function warnMissing(env: Env, z: ImportedProjectZip): void {
  const t = missingAssetsText(z);
  if (t) env.store.getState().notify('warning', t);
}

async function importToBrowser(env: Env, zip: ImportedProjectZip): Promise<boolean> {
  let z = zip;
  const same = z.uid ? (await listBrowserProjects()).find((p) => p.uid === z.uid && !p.damaged) : undefined;
  let replace: BrowserProjectInfo | null = null;
  let copied = false;
  if (same) {
    const a = await askSameProject(env, same.title, true);
    if (!a) return false;
    if (a === 'copy') {
      z = asCopy(z);
      copied = true;
    } else {
      if (openBrowserId(env) === same.id || (await isOpenInSomeTab(same.uid))) {
        env.store
          .getState()
          .notify('warning', `"${same.title}" está aberto: feche-o (Arquivo › Fechar) e importe de novo.`);
        return false;
      }
      replace = same;
    }
  }
  if (!(await confirmSwitch(env.store, 'abrir o projeto importado'))) return false;
  void requestPersistence();
  let id: string;
  let dir: FileSystemDirectoryHandle;
  if (replace) {
    await deleteBrowserProject(replace);
    id = replace.id;
    dir = await (await browserProjectsRoot()).getDirectoryHandle(id, { create: true });
  } else ({ id, dir } = await newBrowserFolder(z.project.id));
  if (copied) z = renameCopy(z, id);
  await writeImportedProject(directoryFs(dir), z);
  const ok = await uiOpenSource(env, browserProjectSource(dir, id, z.project.title), {}, true);
  warnMissing(env, z);
  return ok;
}

async function importToServer(env: Env, zip: ImportedProjectZip): Promise<boolean> {
  let z = zip;
  let copied = false;
  const local = (await listDevProjects()).filter((p) => p.root === 'local');
  if (z.uid) {
    const dec = new TextDecoder();
    for (const p of local) {
      const meta = await (createRawDevSource('local', p.id).fs as ProjectFs).read(EDITOR_META_FILE).catch(() => null);
      let uid: unknown = null;
      try {
        uid = meta ? (JSON.parse(dec.decode(meta)) as { uid?: unknown }).uid : null;
      } catch {
        uid = null;
      }
      if (uid === z.uid) {
        // no servidor, sempre como cópia (o original continua na pasta dele)
        if (!(await askSameProject(env, p.title, false))) return false;
        z = asCopy(z);
        copied = true;
        break;
      }
    }
  }
  if (!(await confirmSwitch(env.store, 'abrir o projeto importado'))) return false;
  const id = projectSlug(
    z.project.id,
    local.map((p) => p.id),
  );
  await createDevProject('local', id);
  if (copied) z = renameCopy(z, id);
  const source = createRawDevSource('local', id);
  await writeImportedProject(source.fs as ProjectFs, z);
  const ok = await uiOpenSource(env, source, {}, true);
  warnMissing(env, z);
  return ok;
}
