/**
 * L10 — os RASCUNHOS do Editor de Scripts (`src/code/drafts.ts`) e quem depende deles (correção final da L10):
 *
 * - o rascunho mora FORA da janela: Fechar (`closeScripts`) e o Alt+F11 que esconde a janela encaixada
 *   (`toggleDockedScripts`) descarregam ANTES — o texto entra no documento, que fica "sujo";
 * - rascunho de outro projeto (a época do store mudou) não entra no documento novo;
 * - edição de FORA do mesmo arquivo com um rascunho diferente: aviso, nada trocado, o hash do disco da sessão FICA —
 *   o Salvar cai na pergunta de conflito (nada apagado em silêncio);
 * - (m) numa sessão nova, a lista de "Executar macro:" (L06, `macrosOf`) pede a leitura dos scripts e aparece sozinha;
 * - com o Console solto aberto, encaixar o Editor de Scripts abre a aba Console da janela.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { toggleDockedScripts } from '../src/code/code.overlay.tsx';
import {
  commitScriptDrafts,
  dropScriptDraft,
  hasScriptDraft,
  scriptDraft,
  scriptDrafts,
  setScriptDraft,
} from '../src/code/drafts.ts';
import { applyExternalChanges, bindLiveStore, ensureAuthorScripts, flushScriptDrafts } from '../src/code/live.ts';
import { closeScripts, codeExt, openScripts, patchCodeExt } from '../src/code/view.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { saveProject } from '../src/io/save.ts';
import { beginSession, sessionOf } from '../src/io/session.ts';
import { macrosOf } from '../src/logic/macros.ts';
import { fakeClock, fixtureFiles, fixtureProject, seqUlid } from './support.ts';

const PATH = 'scripts/heli.ts';
const HELI =
  "import type { ModuleContext, ScriptApi } from 'vnbobo';\n" +
  "export default (ctx: ModuleContext) => ({ tick() { ctx.log('v1'); } });\n" +
  'export function bonus(api: ScriptApi, pontos: number, motivo: string): void {}\n';

/** Projeto da fixture com o módulo `heli` e o arquivo no "disco" (fonte em memória que grava). */
function open(): { store: EditorStore; disk: Record<string, string> } {
  const { project, sections } = fixtureProject();
  project.modules = [...(project.modules ?? []), { id: 'heli', entry: PATH, title: 'Heli' }];
  const files = { ...fixtureFiles(), [PATH]: HELI };
  const source = createMemorySource({ key: 'minimal', label: 'minimal (teste)', files });
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  const epoch = store.getState().beginOpen();
  beginSession(store, source, epoch);
  store.getState().open(createDoc(project, sections), 'minimal', epoch);
  // como a sobreposição do app (`code.overlay.tsx`): os rascunhos entram em todo `flushPending`
  store.getState().registerFlush(() => void flushScriptDrafts(store));
  return { store, disk: source.files };
}

afterEach(() => bindLiveStore(null));

describe('rascunhos do Editor de Scripts (L10)', () => {
  it('Fechar descarrega: o rascunho entra no documento (sujo) e nada some com a janela', async () => {
    const { store } = open();
    await ensureAuthorScripts(store);
    expect(store.getState().isDirty()).toBe(false);
    openScripts(store, PATH);
    setScriptDraft(store, PATH, `${HELI}// R_FECHAR\n`);
    expect(hasScriptDraft(store, PATH)).toBe(true);
    expect(store.getState().isDirty()).toBe(false); // só rascunho, ainda fora do documento
    closeScripts(store);
    expect(codeExt(store.getState().view).open).toBeUndefined();
    expect(store.getState().doc!.files[PATH]).toMatch(/\/\/ R_FECHAR/);
    expect(store.getState().isDirty()).toBe(true);
    expect(scriptDrafts(store)).toEqual({});
    // uma entrada de desfazer ("Salvar Script")
    expect(store.getState().undoLabel()).toBe('Salvar Script');
  });

  it('Alt+F11 que ESCONDE a janela encaixada descarrega; encaixar com o Console solto abre a aba Console', async () => {
    const { store } = open();
    await ensureAuthorScripts(store);
    patchCodeExt(store, { console: true });
    toggleDockedScripts(store); // mostra
    expect(codeExt(store.getState().view)).toMatchObject({ open: true, dock: true, bottom: 'console' });
    setScriptDraft(store, PATH, `${HELI}// R_DOCK\n`);
    toggleDockedScripts(store); // esconde
    expect(codeExt(store.getState().view).dock).toBeUndefined();
    expect(store.getState().doc!.files[PATH]).toMatch(/\/\/ R_DOCK/);
    expect(scriptDraft(store, PATH)).toBeUndefined();
  });

  it('rascunho de OUTRO projeto (a época mudou) não entra no documento novo', async () => {
    const { store } = open();
    await ensureAuthorScripts(store);
    setScriptDraft(store, PATH, '// de outro projeto\n');
    store.getState().beginOpen();
    expect(scriptDrafts(store)).toEqual({});
    expect(commitScriptDrafts(store)).toEqual([]);
    dropScriptDraft(store, PATH); // nada a esquecer: não lança
  });

  it('(f) edição de FORA com um rascunho diferente: aviso, nada trocado, e o Salvar PERGUNTA (nada apagado)', async () => {
    const { store, disk } = open();
    await ensureAuthorScripts(store);
    const hashBefore = sessionOf(store).hashes.get(PATH);
    expect(hashBefore).toBeTruthy();
    setScriptDraft(store, PATH, `${HELI}// RASCUNHO_X\n`);
    // o VS Code grava outro texto no mesmo arquivo
    disk[PATH] = `${HELI}// DE_FORA_Y\n`;
    expect(await applyExternalChanges(store, [PATH])).toEqual([]);
    const warn = store.getState().messages.at(-1);
    expect(warn?.level).toBe('warning');
    expect(warn?.text).toMatch(/mudou fora do editor.*alterações não salvas/);
    expect(store.getState().doc!.files[PATH]).toBe(HELI); // o documento não trocou
    expect(scriptDraft(store, PATH)).toMatch(/RASCUNHO_X/); // o rascunho ficou
    expect(sessionOf(store).hashes.get(PATH)).toBe(hashBefore); // o hash do disco NÃO foi atualizado
    // Salvar: o rascunho entra e a gravação cai na pergunta de conflito (cancelada = o disco fica com o de fora)
    store.getState().flushPending();
    let asked: readonly string[] = [];
    const r = await saveProject(store, {
      onConflict: async (files) => {
        asked = files;
        return 'cancel';
      },
    });
    expect(asked).toContain(PATH);
    expect(r.status).not.toBe('saved');
    expect(disk[PATH]).toMatch(/DE_FORA_Y/);
  });

  it('(f) rascunho IGUAL ao texto antigo: não é alteração — o texto de fora entra e o rascunho sai', async () => {
    const { store, disk } = open();
    await ensureAuthorScripts(store);
    setScriptDraft(store, PATH, HELI);
    disk[PATH] = `${HELI}// DE_FORA\n`;
    expect(await applyExternalChanges(store, [PATH])).toEqual([PATH]);
    expect(store.getState().doc!.files[PATH]).toMatch(/DE_FORA/);
    expect(scriptDraft(store, PATH)).toBeUndefined();
  });

  it('(m) sessão NOVA: "Executar macro:" pede a leitura dos scripts e a lista aparece sozinha', async () => {
    const { store } = open();
    bindLiveStore(store);
    expect(PATH in store.getState().doc!.files).toBe(false);
    // o 1º desenho da lista (L06): ainda vazia, mas a leitura foi pedida
    expect(macrosOf(store.getState().doc!, 'heli')).toEqual([]);
    await new Promise((r) => setTimeout(r, 50));
    await expect.poll(() => PATH in store.getState().doc!.files).toBe(true);
    expect(macrosOf(store.getState().doc!, 'heli')).toEqual([
      {
        file: PATH,
        module: 'heli',
        name: 'bonus',
        params: [
          { name: 'pontos', type: 'number' },
          { name: 'motivo', type: 'string' },
        ],
      },
    ]);
    // ler não suja o documento
    expect(store.getState().isDirty()).toBe(false);
  });
});
