/**
 * Ações de ARQUIVO da interface (E02): Salvar (com as perguntas), Salvar como, Abrir pasta,
 * Recentes, Novo projeto, Fechar, Recuperar/Descartar o diário, Recarregar, Concluir migração.
 * Os comandos (`file.commands.ts`), o Backstage (`StartScreen.tsx`) e as janelas usam as MESMAS.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../env.tsx';
import { createRawDevSource, devLocation, listDevProjects, type DevRoot } from '../../io/dev-source.ts';
import { canPickDirectory, createDirectorySource, ensurePermission, pickDirectory } from '../../io/directory-source.ts';
import {
  createProjectInFolder,
  createProjectOnServer,
  saveProjectAs,
  type SaveAsTarget,
} from '../../io/new-project.ts';
import { SERVER_DOWN_TEXT } from '../../io/errors.ts';
import { journalOfSession } from '../../io/open.ts';
import { serverWatchOf } from '../../io/server-watch.ts';
import { closeProject, openInEditor } from '../../io/opener.ts';
import { recentOf, refreshRecent, removeRecent, retitleRecent, type RecentRecord } from '../../io/recents.ts';
import { discardRecoveryOffer, discardSessionJournal, recoverJournal } from '../../io/recovery.ts';
import { concludeMigrationNow, saveProject, type SaveResult } from '../../io/save.ts';
import { confirmSwitch, sessionOf } from '../../io/session.ts';
import type { ProjectSource } from '../../io/source.ts';
import { isSwitchable } from '../../io/switchable.ts';
import { projectSlug, type TemplateInfo } from '../../io/templates.ts';
import { patchIoView } from '../../io/view.ts';
import { askChoice, askConclude, askConflict, askStructural, openForm } from './dialogs.ts';
import { setProjectInfo } from '../../doc/commands/project.ts';
import {
  browserIdOf,
  createBrowserProject,
  deleteBrowserProject,
  isOpenInSomeTab,
  openBrowserProject,
  quotaFriendly,
  renameBrowserProjectFile,
  type BrowserProjectInfo,
} from '../../io/browser-projects.ts';

type Env = Pick<EditorEnv, 'store' | 'source'>;

const st = (env: Env) => env.store.getState();

/**
 * "Migração concluída" COM o nome do projeto (W17, AMIGO-04): a mensagem solta atravessa a troca de projeto (regra do
 * store) — sem o nome, ao abrir outro (em migração) ela parecia falar dele.
 */
export function migrationDoneText(title: string | undefined, owned = false): string {
  const what = title ? `"${title}"` : 'este projeto';
  return owned
    ? `Migração concluída: o importador não regrava mais ${what}; ele agora é do editor.`
    : `Migração concluída: o importador não regrava mais ${what}.`;
}

/** As mensagens de FALHA de gravação ainda na barra, por store (W17, ROB-02). */
const saveFailures = new WeakMap<Env['store'], Set<number>>();

/**
 * Mensagem do resultado de uma gravação (nada quando deu certo e não há aviso). A gravação que DEU CERTO tira da
 * barra os erros das gravações anteriores ("Não foi possível salvar…" continuava na tela depois do Ctrl+B que
 * gravou — W17, ROB-02) e, se havia algum, confirma "Salvo".
 */
function report(env: Env, r: SaveResult, confirm = true): void {
  const store = env.store;
  if (r.status === 'failed' || r.status === 'invalid') {
    const text = r.message ?? 'Não foi possível salvar.';
    st(env).notify('error', text);
    // o servidor fora do ar: o vigia confere e avisa quando ele voltar (W17, ROB-06)
    if (text.includes(SERVER_DOWN_TEXT)) void serverWatchOf(store)?.probe();
    const msg = st(env).messages.findLast((m) => m.level === 'error' && m.text.includes(text));
    if (msg) {
      const ids = saveFailures.get(store) ?? new Set<number>();
      ids.add(msg.id);
      saveFailures.set(store, ids);
    }
  } else if (r.status === 'readOnly') st(env).notify('warning', r.message ?? 'Somente leitura.');
  else if (r.status === 'saved' || r.status === 'nothing') {
    const ids = saveFailures.get(store);
    const stale = ids ? st(env).messages.filter((m) => ids.has(m.id)) : [];
    saveFailures.delete(store);
    for (const m of stale) st(env).dismiss(m.id);
    if (stale.length && confirm) st(env).notify('info', 'Salvo: as alterações estão no disco.');
  }
  for (const w of r.warnings) st(env).notify('warning', w);
}

/** Gravação mais longa que isto passa a aparecer como "gravando" no estado de visão (`io.saving`). */
const SHOW_SAVING_AFTER_MS = 200;

/** Arquivo › Salvar (Ctrl+B / Ctrl+S): pergunta conflito e migração quando preciso. */
export async function uiSave(env: Env): Promise<SaveResult> {
  const store = env.store;
  const session = sessionOf(store);
  // o estado de visão redesenha a janela: "gravando" só entra se a gravação demorar (como o progresso
  // do PowerPoint) — no começo dela o redesenho custava 19–45 ms medidos no Edge, no caminho da
  // gravação — e o fim entra num patch SÓ, junto do `markSaved` (`onSaved`: um redesenho em vez de dois)
  let settled = false;
  const showSaving = setTimeout(() => {
    if (!settled) patchIoView(store, { saving: true });
  }, SHOW_SAVING_AFTER_MS);
  const settle = (r: SaveResult): void => {
    if (settled) return;
    settled = true;
    clearTimeout(showSaving);
    const ok = r.status === 'saved' || r.status === 'nothing';
    patchIoView(store, {
      saving: false,
      lastSave: { status: r.status, ms: r.ms, written: r.written.length, timings: { ...r.timings } },
      ...(ok ? { savedAt: Date.now(), migrating: session.meta?.state === 'migrating' } : {}),
    });
  };
  let r: SaveResult;
  try {
    r = await saveProject(store, {
      journal: journalOfSession(session),
      onConflict: (files) => askConflict(store, files),
      onStructural: (changes) => askStructural(store, changes),
      onSaved: settle,
    });
  } catch (e) {
    // (o `saveProject` não lança; por garantia, o "gravando" não fica preso)
    settled = true;
    clearTimeout(showSaving);
    patchIoView(store, { saving: false });
    throw e;
  }
  settle(r);
  if (r.status === 'saved' || r.status === 'nothing') {
    // o título dos Recentes acompanha o do projeto (mudado em Jogo › Tela de Título/Informações)
    const title = store.getState().doc?.project.title;
    const recent = session.source && title ? recentOf(session.source, title, session.meta?.uid ?? null) : null;
    if (recent) void refreshRecent(recent);
  }
  if (r.status === 'saved' && r.concluded)
    st(env).notify('info', migrationDoneText(store.getState().doc?.project.title));
  report(env, r);
  if (r.conflict?.answer === 'reload') await uiReload(env, { discard: true });
  if (r.conflict?.answer === 'saveAs' || r.status === 'readOnly') void openForm(store, 'saveAs');
  return r;
}

/** Salvar como (pasta nova no servidor ou no computador). */
export async function uiSaveAs(env: Env, target: SaveAsTarget): Promise<SaveResult> {
  const store = env.store;
  patchIoView(store, { saving: true });
  try {
    const r = await saveProjectAs(store, target, {
      journal: journalOfSession(sessionOf(store)),
      onConflict: (files) => askConflict(store, files),
      onStructural: async () => 'conclude',
    });
    if (r.status === 'saved' || r.status === 'nothing') {
      patchIoView(store, { readOnly: null, migrating: false, savedAt: Date.now() });
      store
        .getState()
        .notify(
          'info',
          target.kind === 'browser' ? `Salvo como "${target.title}" neste navegador.` : `Salvo como "${target.id}".`,
        );
    }
    report(env, r, false);
    return r;
  } finally {
    patchIoView(store, { saving: false });
  }
}

/** Abre uma fonte (pergunta "Salvar alterações?" antes). */
export async function uiOpenSource(
  env: Env,
  source: ProjectSource,
  focus: { chapter?: string; slide?: SlideId } = {},
  confirmed = false,
): Promise<boolean> {
  const r = await openInEditor(env.store, env.source, source, {
    ...(focus.chapter ? { focusChapter: focus.chapter } : {}),
    ...(focus.slide ? { focusSlide: focus.slide } : {}),
    ...(confirmed ? { confirmed } : {}),
  });
  if (r === 'unavailable') st(env).notify('error', 'Não foi possível abrir o projeto nesta janela.');
  return r !== 'cancelled' && r !== 'unavailable' && (r === 'started' || !r.cancelled);
}

/** Projeto do servidor local. */
export function uiOpenDev(
  env: Env,
  root: DevRoot,
  id: string,
  chapter?: string,
  fetcher?: typeof fetch,
): Promise<boolean> {
  return uiOpenSource(env, createRawDevSource(root, id, fetcher), chapter ? { chapter } : {});
}

/** Arquivo › Abrir pasta… (Ctrl+O). */
export async function uiOpenFolder(env: Env): Promise<boolean> {
  if (!canPickDirectory()) {
    st(env).notify('warning', 'Este navegador não abre pastas do computador: use o Edge ou o Chrome no PC.');
    return false;
  }
  try {
    const handle = await pickDirectory();
    if (!handle) return false;
    return uiOpenHandle(env, handle);
  } catch (e) {
    st(env).notify('error', `Não foi possível abrir a pasta: ${(e as Error).message}`);
    return false;
  }
}

/** Abre uma pasta já escolhida (Recentes, testes no Edge com o OPFS). */
export async function uiOpenHandle(env: Env, handle: FileSystemDirectoryHandle): Promise<boolean> {
  const writable = await ensurePermission(handle, true).catch(() => false);
  return uiOpenSource(env, createDirectorySource(handle, { readOnly: !writable }));
}

/** W20: abre um projeto deste navegador pelo ID (`null` da pasta = aviso). */
export async function uiOpenBrowser(env: Env, id: string): Promise<boolean> {
  let source;
  try {
    source = await openBrowserProject(id);
  } catch (e) {
    st(env).notify('error', `Não foi possível abrir o projeto: ${(e as Error).message}`);
    return false;
  }
  if (!source) {
    st(env).notify('warning', `O projeto "${id}" não existe mais neste navegador.`);
    await removeRecent(`nav:${id}`);
    return false;
  }
  return uiOpenSource(env, source);
}

/** O projeto deste navegador aberto nesta janela (`null` = outro tipo / nenhum). */
export function openBrowserId(env: Env): string | null {
  const src = sessionOf(env.store).source;
  const real = src && isSwitchable(src) ? src.target : src;
  return env.store.getState().doc ? browserIdOf(real) : null;
}

/** W20: renomear um projeto deste navegador = mudar o TÍTULO (o ID e a pasta ficam). */
export async function uiRenameBrowser(env: Env, info: BrowserProjectInfo, title: string): Promise<boolean> {
  const clean = title.trim();
  if (!clean || clean === info.title) return false;
  try {
    if (openBrowserId(env) === info.id) {
      // aberto aqui: o comando de sempre (desfazer como qualquer edição) + Salvar
      if (!st(env).dispatch(setProjectInfo, { title: clean })) return false;
      const r = await uiSave(env);
      return r.status === 'saved' || r.status === 'nothing';
    }
    if (await isOpenInSomeTab(info.uid)) {
      st(env).notify('warning', `"${info.title}" está aberto em outra aba: renomeie por lá (Arquivo › Informações).`);
      return false;
    }
    await renameBrowserProjectFile(info.id, clean);
    await retitleRecent(`nav:${info.id}`, clean);
    return true;
  } catch (e) {
    st(env).notify('error', `Não foi possível renomear: ${quotaFriendly(e).message}`);
    return false;
  }
}

/** W20: excluir um projeto deste navegador (pergunta; recusa o aberto aqui ou noutra aba). */
export async function uiDeleteBrowser(env: Env, info: BrowserProjectInfo): Promise<boolean> {
  if (openBrowserId(env) === info.id) {
    st(env).notify('warning', `Feche "${info.title}" (Arquivo › Fechar) antes de excluir.`);
    return false;
  }
  if (await isOpenInSomeTab(info.uid)) {
    st(env).notify('warning', `"${info.title}" está aberto em outra aba: feche-o lá antes de excluir.`);
    return false;
  }
  const answer = await askChoice(env.store, {
    title: `Excluir "${info.title}"?`,
    text: 'Ele será apagado deste navegador e não dá para desfazer. Exporte um .zip antes se quiser guardar.',
    choices: [
      { id: 'delete', label: 'Excluir', danger: true },
      { id: 'cancel', label: 'Cancelar' },
    ],
    testid: 'dialog-delete-project',
  });
  if (answer !== 'delete') return false;
  try {
    await deleteBrowserProject(info);
    st(env).notify('info', `"${info.title}" foi excluído deste navegador.`);
    return true;
  } catch (e) {
    st(env).notify('error', `Não foi possível excluir: ${(e as Error).message}`);
    return false;
  }
}

/** Reabre um Recente. */
export async function uiOpenRecent(env: Env, rec: RecentRecord, fetcher?: typeof fetch): Promise<boolean> {
  if (rec.id.startsWith('nav:')) return uiOpenBrowser(env, rec.id.slice('nav:'.length));
  if (rec.kind === 'dev' && rec.dev) return uiOpenDev(env, rec.dev.root, rec.dev.id, undefined, fetcher);
  if (rec.handle) {
    try {
      return await uiOpenHandle(env, rec.handle);
    } catch {
      st(env).notify('warning', `A pasta "${rec.label}" não está mais acessível. Ela saiu dos Recentes.`);
      await removeRecent(rec.id);
    }
  }
  return false;
}

/** Novo projeto a partir de um modelo, no servidor (padrão) ou numa pasta do computador. */
export async function uiNewProject(
  env: Env,
  template: TemplateInfo['id'],
  title: string,
  where: 'server' | 'folder' | 'browser',
  fetcher?: typeof fetch,
): Promise<boolean> {
  try {
    // W20: "Neste navegador" (o padrão do editor como site)
    if (where === 'browser') {
      if (!(await confirmSwitch(env.store, 'criar um projeto novo'))) return false;
      const created = await createBrowserProject(template, title);
      return uiOpenSource(env, created.source, {}, true);
    }
    // "Salvar alterações?" ANTES de criar a pasta (Cancelar não deixa um projeto novo pela metade);
    // na pasta do computador, o seletor vem primeiro (ele precisa do clique da pessoa)
    if (where === 'server') {
      if (!(await confirmSwitch(env.store, 'criar um projeto novo'))) return false;
      const taken = (await listDevProjects(fetcher)).filter((p) => p.root === 'local').map((p) => p.id);
      const id = projectSlug(title, taken);
      const created = await createProjectOnServer(template, { id, title, ...(fetcher ? { fetcher } : {}) });
      return uiOpenSource(env, created.source, {}, true);
    }
    const handle = await pickDirectory('novelo-novo');
    if (!handle) return false;
    if (!(await confirmSwitch(env.store, 'criar um projeto novo'))) return false;
    const created = await createProjectInFolder(template, handle, { id: projectSlug(title), title });
    return uiOpenSource(env, created.source, {}, true);
  } catch (e) {
    st(env).notify('error', `Não foi possível criar o projeto: ${quotaFriendly(e).message}`);
    return false;
  }
}

/** Arquivo › Fechar. */
export function uiClose(env: Env): Promise<boolean> {
  return closeProject(env.store);
}

/** "Recuperar alterações não salvas" (diário oferecido na abertura) — `io/recovery.ts`. */
export function uiRecover(env: Env): Promise<boolean> {
  return recoverJournal(env.store);
}

/** Descartar o diário oferecido. */
export function uiDiscardRecovery(env: Env): Promise<void> {
  return discardRecoveryOffer(env.store);
}

/** "Não salvar" na troca de projeto: o diário deste projeto deixa de valer. */
export function discardJournal(env: Env): Promise<void> {
  return discardSessionJournal(env.store);
}

/** Recarregar do disco (conflito: "Recarregar" — as alterações daqui se perdem). */
export async function uiReload(env: Env, opts: { discard?: boolean } = {}): Promise<boolean> {
  const store = env.store;
  const session = sessionOf(store);
  const src = session.source;
  if (!src) return false;
  if (opts.discard) {
    await discardJournal(env);
    store.getState().markSaved(); // a pergunta "Salvar alterações?" não volta: a pessoa escolheu recarregar
  }
  const real = isSwitchable(src) ? src.target : src;
  const dev = devLocation(real);
  const fresh = dev ? createRawDevSource(dev.root, dev.id) : real;
  return uiOpenSource(
    env,
    fresh,
    store.getState().selection.slide ? { slide: store.getState().selection.slide as SlideId } : {},
  );
}

/** Arquivo › Concluir migração (pergunta antes: não há como desfazer pela interface). */
export async function uiConcludeMigration(env: Env): Promise<void> {
  if (!(await askConclude(env.store))) return;
  const r = await concludeMigrationNow(env.store);
  if (r.status === 'saved') {
    patchIoView(env.store, { migrating: false });
    st(env).notify('info', migrationDoneText(env.store.getState().doc?.project.title, true));
  } else report(env, r);
}
