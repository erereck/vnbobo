// @vitest-environment node
/**
 * Pedidos da F6 aplicados pelo arquiteto da F6 de plantão no editor (W13 onda 2 — `docs/CONTRATO_MUDANCAS.md`,
 * "Pedidos da W13 onda 2"; projeto SINTÉTICO):
 * - Pedido 2 da L07: **Escolhas** sem nada selecionado num slide sem escolhas abre o formulário da Escolha
 *   ("Criar escolha…"); com objetos selecionados continua o de sempre (o menu pelos objetos);
 * - Pedido 5 da L08: **Novo Slide** (Ctrl+M) com o slide do HUD do capítulo ativo entra DEPOIS do último slide da
 *   história (nunca na seção oculta do HUD); fora do HUD, depois do ativo;
 * - Pedido 3 da L09: num modo de exibição de TAREFA (o Mapa), os atalhos de escopo `slides`/`canvas`/`textEdit` não
 *   rodam (o palco e as miniaturas estão escondidos) — Delete com um objeto selecionado não apaga nada.
 */
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { CHOICE_TYPE } from '../src/components/choice/model.ts';
import { componentsExt } from '../src/components/form/view.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { handleShortcut, isTaskViewMode, TASK_MODE_HIDDEN_SCOPES } from '../src/commands-ui/shortcuts.ts';
import { createHud } from '../src/doc/commands/hud.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const storeWith = (doc: EditorDoc): EditorStore => {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'teste');
  return store;
};
const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
const doc = (store: EditorStore): EditorDoc => store.getState().doc as EditorDoc;
const REG = createRegistry();
const run = (env: EditorEnv, id: string): void => {
  const c = REG.get(id);
  if (!c) throw new Error(id);
  void c.run(env);
};
/** Tecla (ambiente Node, sem KeyboardEvent: o atalho só lê estes campos). */
const key = (k: string) =>
  ({
    key: k,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    metaKey: false,
    target: null,
    defaultPrevented: false,
  }) as unknown as KeyboardEvent;

describe('Pedido 2 da L07 — Escolhas oferece "Criar escolha…"', () => {
  it('sem nada selecionado num slide sem escolhas: abre o formulário da Escolha (nada muda no documento)', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    const before = doc(store);
    run(env, 'game.choices');
    expect(componentsExt(store.getState().view).dialog).toMatchObject({ type: CHOICE_TYPE, slide: 'a.s2', root: null });
    expect(doc(store)).toBe(before);
  });

  it('com objetos selecionados: o de sempre (os objetos viram o menu) — o formulário não abre', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: ['a.s2/2'] });
    run(env, 'game.choices');
    expect(componentsExt(store.getState().view).dialog).toBeNull();
    const slide = doc(store).slides['a.s2'];
    expect(slide?.choices?.items).toEqual(['a.s2/2']);
    expect(docProblems(doc(store))).toEqual([]);
  });
});

describe('Pedido 5 da L08 — Novo Slide com o HUD do capítulo ativo', () => {
  it('entra depois do ÚLTIMO slide da história (não na seção do HUD); fora do HUD, depois do ativo', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(true);
    const hud = doc(store).project.chapters[0]!.hud!.slide;
    const sections = () => doc(store).project.chapters[0]!.sections;
    const story = () => sections().filter((s) => !s.slides.includes(hud));
    const lastStory = story().at(-1)!.slides.at(-1)!;
    store.getState().select({ slide: hud, slides: [hud], objects: [] });
    run(env, 'slide.new');
    const fresh = store.getState().selection.slide!;
    expect(fresh).not.toBe(hud);
    expect(sections().find((s) => s.slides.includes(hud))!.slides).toEqual([hud]);
    const last = story().at(-1)!.slides;
    expect(last.slice(-2)).toEqual([lastStory, fresh]);
    expect(docProblems(doc(store))).toEqual([]);
    // fora do HUD: o de sempre (depois do ativo)
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    run(env, 'slide.new');
    const fresh2 = store.getState().selection.slide!;
    const sec = sections().find((s) => s.slides.includes('a.s2'))!.slides;
    expect(sec[sec.indexOf('a.s2') + 1]).toBe(fresh2);
  });
});

describe('Pedido 3 da L09 — atalhos do palco/miniaturas num modo de exibição de tarefa', () => {
  it('Delete com um objeto selecionado: apaga no Normal; no Mapa (modo de tarefa) não roda', () => {
    expect(isTaskViewMode('normal')).toBe(false);
    expect(isTaskViewMode('sorter')).toBe(false);
    expect(isTaskViewMode('map')).toBe(true);
    expect([...TASK_MODE_HIDDEN_SCOPES].sort()).toEqual(['canvas', 'slides', 'textEdit']);
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    const has = () => doc(store).slides['a.s2']?.objects.some((o) => o.id === 'a.s2/2') ?? false;
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: ['a.s2/2'] });
    store.getState().setView({ focus: 'canvas', mode: 'map' });
    handleShortcut(key('Delete'), REG, env);
    expect(has()).toBe(true);
    store.getState().setView({ mode: 'normal' });
    expect(handleShortcut(key('Delete'), REG, env)).toBe('ran');
    expect(has()).toBe(false);
  });
});
