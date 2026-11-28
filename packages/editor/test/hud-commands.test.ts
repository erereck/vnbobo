/**
 * L08 — o HUD DO CAPÍTULO no documento e nos comandos de interface (Node, fixtures SINTÉTICAS: o projeto sintético do
 * editor, a fixture `logic` e a `vn` do formato — nada dos jogos, CLAUDE.md #3). PLANO_F6 regra 6: depois de cada
 * comando o que seria GRAVADO valida com `ENGINE_ACCEPT` + integridade e o verificador não ganha ERRO; desfazer volta
 * o documento igual (`toEqual`).
 *
 * - criar o HUD (`hud.create`): seção "HUD" oculta no fim do capítulo, slide `kind: 'system'` oculto e sem fundo, o
 *   `Chapter.hud` — numa entrada; a regra de onde o HUD aparece (`hudOver` = `hudVisibleOn` do jogo);
 * - Ocultar o HUD do capítulo / Mostrar o HUD neste slide (`hud.setSlides`) em vários slides numa entrada;
 * - Mover para o HUD (`hud.moveFromLayout`): o contador de um layout fica SÓ no HUD;
 * - os comandos de interface (`game.hud`, `hud.close`, `slide.hideHud`, `slide.showHud`) e o projeto "em migração";
 * - o desenho do HUD como no começo do jogo (`hudEval`: "{Placar} pts" → "0 pts") e as caixas de toque do palco;
 * - o vigia do "Mover para o HUD" (um contador que ENTRA num layout oferece o botão na mensagem do mesmo gesto).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  forEachObject,
  type ControlObject,
  type LayoutDef,
  type Project,
  type SceneObject,
  type SectionFile,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { hudHitBoxes } from '../src/canvas/layers/hud.tsx';
import { COMMANDS, isHudMaterial } from '../src/commands-ui/hud.commands.ts';
import { defineCommand } from '../src/doc/command.ts';
import { createHud, moveLayoutObjectsToHud, setSlidesHud } from '../src/doc/commands/hud.ts';
import { deleteSlides, newSlide } from '../src/doc/commands/slides.ts';
import { slideAfterForNew } from '../src/components/inventory/model.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { rawSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { HUD_MIGRATE_VIEW, hudMigrateView } from '../src/hud/actions.ts';
import {
  newLayoutHudMaterial,
  newSlidesInHudSection,
  watchHudSectionSlides,
  watchLayoutCounters,
} from '../src/hud/hud.overlay.tsx';
import {
  editingHud,
  HUD_MOVE_HINT,
  HUD_MOVE_LABEL,
  HUD_SECTION_SLIDE_HINT,
  HUD_TO_STORY_LABEL,
  hudEditView,
  hudHiddenOn,
  hudOver,
  hudReferenceSlide,
} from '../src/hud/model.ts';
import { hudEval, hudValueText } from '../src/hud/render.ts';
import { patchIoView } from '../src/io/view.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { logicDoc, savedProblems, verifierErrors } from './logic-support.ts';
import { fakeClock, REPO_ROOT, seqUlid } from './support.ts';

const storeWith = (doc: EditorDoc): EditorStore => {
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
  store.getState().open(doc, 'teste');
  return store;
};
const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
const cmd = (id: string) => {
  const c = COMMANDS.find((x) => x.id === id);
  if (!c) throw new Error(id);
  return c;
};
const doc = (store: EditorStore): EditorDoc => store.getState().doc as EditorDoc;
const entries = (store: EditorStore): number => store.getState().history.past.length;

/** A fixture `vn` do formato com a variável Placar e um CONTADOR no layout "fala" (o que o "Mover para o HUD" leva). */
function vnWithLayoutCounter(): EditorDoc {
  const dir = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn');
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  project.variables = [{ name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
  const layout = (project.layouts ?? []).find((l) => l.id === 'fala') as LayoutDef;
  const counter: ControlObject = {
    id: 'layout:fala/90',
    name: 'Placar',
    kind: 'control',
    x: 20,
    y: 16,
    w: 180,
    h: 44,
    control: { type: 'label', text: '{Placar} pts', style: { font: 'Arimo', size: 22, color: '#FFFFFF' } },
  };
  layout.objects = [...(layout.objects ?? []), counter];
  return createDoc(project, sections);
}

/** Onde aparece um rótulo com este texto no projeto (slides e layouts). */
function labelsWith(d: EditorDoc, text: string): string[] {
  const out: string[] = [];
  const look = (where: string, list: readonly SceneObject[]): void =>
    forEachObject(list, (o) => {
      if (o.kind === 'control' && o.control.type === 'label' && o.control.text === text) out.push(`${where}:${o.id}`);
    });
  for (const s of Object.values(d.slides)) look(s.id, s.objects);
  for (const l of d.project.layouts ?? []) look(`layout ${l.id}`, l.objects ?? []);
  return out;
}

describe('criar o HUD do capítulo (hud.create)', () => {
  it('seção "HUD" oculta no fim do capítulo, slide system oculto e sem fundo, Chapter.hud — uma entrada; desfazer = igual', () => {
    const store = storeWith(syntheticDoc());
    const before = doc(store);
    const errorsBefore = verifierErrors(before);
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(true);
    const after = doc(store);
    const ch = after.project.chapters.find((c) => c.id === 'a')!;
    const hud = ch.hud?.slide as string;
    expect(hud).toMatch(/^a\.s/);
    const last = ch.sections[ch.sections.length - 1]!;
    expect(last).toMatchObject({ id: 'hud', title: 'HUD', file: 'chapters/a/hud.json', slides: [hud], hidden: [hud] });
    expect(after.slides[hud]).toMatchObject({
      kind: 'system',
      hidden: true,
      background: { type: 'none' },
      objects: [],
    });
    expect(after.loaded['a/hud']).toBe(true);
    expect(store.getState().selection.slide).toBe(hud);
    expect(entries(store)).toBe(1);
    expect(savedProblems(after)).toEqual([]);
    expect(verifierErrors(after)).toEqual(errorsBefore);
    // de novo no mesmo capítulo: recusa (nada muda)
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(false);
    expect(entries(store)).toBe(1);
    store.getState().undo();
    expect(doc(store)).toEqual(before);
  });

  it('excluir o HUD e criar de novo: a seção "HUD" vazia é reaproveitada (sem "HUD (0)" + "HUD (1)"); desfazer = igual', () => {
    const store = storeWith(syntheticDoc());
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(true);
    const first = doc(store).project.chapters.find((c) => c.id === 'a')!.hud!.slide;
    expect(store.getState().dispatch(deleteSlides, { ids: [first] })).toBe(true);
    const gone = doc(store);
    const ch0 = gone.project.chapters.find((c) => c.id === 'a')!;
    expect(ch0.hud).toBeUndefined();
    expect(ch0.sections.filter((s) => s.title === 'HUD').map((s) => s.slides.length)).toEqual([0]);
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(true);
    const ch = doc(store).project.chapters.find((c) => c.id === 'a')!;
    const hud = ch.hud!.slide;
    expect(ch.sections.filter((s) => s.title === 'HUD')).toEqual([
      { id: 'hud', title: 'HUD', file: 'chapters/a/hud.json', slides: [hud], hidden: [hud] },
    ]);
    expect(ch.sections).toHaveLength(ch0.sections.length);
    expect(savedProblems(doc(store))).toEqual([]);
    store.getState().undo();
    expect(doc(store)).toEqual(gone);
  });

  it('onde o HUD aparece: em todo slide do capítulo, menos o próprio HUD, "hide", minigame sem "show" e outro capítulo', () => {
    const store = storeWith(logicDoc());
    const d = doc(store);
    const hudId = d.project.chapters[0]!.hud!.slide;
    expect(hudOver(d, 'jogo.s1')?.hud.id).toBe(hudId);
    expect(hudOver(d, hudId)).toBeNull();
    // o slide de minigame da fixture tem `hud: 'show'`
    const module = Object.values(d.slides).find((s) => s.module !== undefined)!;
    expect(module.hud).toBe('show');
    expect(hudOver(d, module.id)?.hud.id).toBe(hudId);
    expect(store.getState().dispatch(setSlidesHud, { slides: [module.id], hud: null })).toBe(true);
    // sem o "show", um minigame fica sem HUD (padrão)
    expect(hudOver(doc(store), module.id)).toBeNull();
    expect(hudHiddenOn(doc(store), module.id)).toBe(true);
    expect(store.getState().dispatch(setSlidesHud, { slides: ['jogo.s1'], hud: 'hide' })).toBe(true);
    expect(hudOver(doc(store), 'jogo.s1')).toBeNull();
    // outro capítulo (o sintético tem dois): sem HUD nenhum
    const s2 = storeWith(syntheticDoc());
    s2.getState().dispatch(createHud, { chapter: 'a' });
    expect(hudOver(doc(s2), 'a.s2')).not.toBeNull();
    expect(hudOver(doc(s2), 'b.s1')).toBeNull();
    expect(hudHiddenOn(doc(s2), 'b.s1')).toBeNull();
  });
});

describe('Ocultar o HUD do capítulo / Mostrar o HUD neste slide (hud.setSlides)', () => {
  it('vários slides numa entrada; o próprio HUD e um layout recusam; nada a mudar recusa; desfazer = igual', () => {
    const store = storeWith(logicDoc());
    const before = doc(store);
    const hudId = before.project.chapters[0]!.hud!.slide;
    expect(store.getState().dispatch(setSlidesHud, { slides: ['jogo.s1', 'jogo.s2', 'jogo.s3'], hud: 'hide' })).toBe(
      true,
    );
    expect(entries(store)).toBe(1);
    for (const id of ['jogo.s1', 'jogo.s2', 'jogo.s3']) expect(rawSlide(doc(store), id)?.hud).toBe('hide');
    expect(savedProblems(doc(store))).toEqual([]);
    expect(store.getState().dispatch(setSlidesHud, { slides: [hudId], hud: 'hide' })).toBe(false);
    expect(store.getState().dispatch(setSlidesHud, { slides: ['layout:x'], hud: 'hide' })).toBe(false);
    expect(store.getState().dispatch(setSlidesHud, { slides: ['jogo.s1'], hud: 'hide' })).toBe(false);
    expect(entries(store)).toBe(1);
    store.getState().undo();
    expect(doc(store)).toEqual(before);
  });
});

describe('Mover para o HUD (hud.moveFromLayout)', () => {
  it('o contador sai do layout e fica SÓ no HUD (criado na mesma entrada); válido; desfazer = igual', () => {
    const store = storeWith(vnWithLayoutCounter());
    const before = doc(store);
    expect(savedProblems(before)).toEqual([]);
    expect(labelsWith(before, '{Placar} pts')).toEqual(['layout fala:layout:fala/90']);
    expect(
      store.getState().dispatch(moveLayoutObjectsToHud, { layout: 'fala', ids: ['layout:fala/90'], chapter: 'cena' }),
    ).toBe(true);
    const after = doc(store);
    expect(entries(store)).toBe(1);
    const hud = after.project.chapters[0]!.hud!.slide;
    const where = labelsWith(after, '{Placar} pts');
    expect(where).toHaveLength(1);
    expect(where[0]).toMatch(new RegExp(`^${hud.replace('.', '\\.')}:${hud.replace('.', '\\.')}/`));
    const moved = after.slides[hud]!.objects[0] as ControlObject;
    expect(moved).toMatchObject({ x: 20, y: 16, w: 180, h: 44, name: 'Placar' });
    expect(savedProblems(after)).toEqual([]);
    expect(store.getState().messages.at(-1)?.text).toMatch(/foi para o HUD do capítulo/);
    store.getState().undo();
    expect(doc(store)).toEqual(before);
  });

  it('objeto que não está no layout: recusa', () => {
    const store = storeWith(vnWithLayoutCounter());
    expect(
      store.getState().dispatch(moveLayoutObjectsToHud, { layout: 'fala', ids: ['layout:fala/77'], chapter: 'cena' }),
    ).toBe(false);
  });

  it('o vigia: um contador que ENTRA num layout oferece "Mover para o HUD" na mensagem do mesmo gesto', async () => {
    const store = storeWith(vnWithLayoutCounter());
    store.getState().select({ slide: 'cena.s1', slides: ['cena.s1'], objects: [] });
    const stop = watchLayoutCounters(store);
    const addCounter = defineCommand<{ id: string }>({
      id: 'test.addLayoutCounter',
      label: 'Inserir no layout',
      apply(draft, args) {
        const l = draft.project.layouts!.find((x) => x.id === 'nvl')!;
        l.objects = [
          ...(l.objects ?? []),
          {
            id: args.id,
            name: 'Vida',
            kind: 'control',
            x: 700,
            y: 16,
            w: 200,
            h: 30,
            control: { type: 'meter', value: 'Placar', max: '10', fill: { type: 'solid', color: '#E03C31' } },
          } as SceneObject,
        ];
      },
    });
    expect(newLayoutHudMaterial(doc(store), doc(store))).toBeNull();
    expect(store.getState().dispatch(addCounter, { id: 'layout:nvl/90' })).toBe(true);
    // a dica entra depois do despacho terminar (na mensagem da MESMA entrada)
    await Promise.resolve();
    const msg = store.getState().messages.at(-1);
    expect(msg?.text).toContain(HUD_MOVE_HINT);
    expect(msg?.action?.label).toBe(HUD_MOVE_LABEL);
    expect(msg?.action?.args).toEqual({ layout: 'nvl', ids: ['layout:nvl/90'], chapter: 'cena' });
    // o botão da mensagem move (uma entrada nova)
    expect(store.getState().runMessageAction(msg!.id)).toBe(true);
    expect(labelsWith(doc(store), '{Placar} pts')).toHaveLength(1);
    let meterAt = '';
    for (const s of Object.values(doc(store).slides))
      forEachObject(s.objects, (o) => {
        if (o.kind === 'control' && o.control.type === 'meter') meterAt = s.id;
      });
    expect(meterAt).toBe(doc(store).project.chapters[0]!.hud!.slide);
    // desfazer/refazer não oferece de novo
    const n = store.getState().messages.length;
    store.getState().undo();
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().messages.filter((m) => m.action?.label === HUD_MOVE_LABEL).length).toBeLessThanOrEqual(n);
    stop();
  });

  it('o que o "Mover para o HUD" aceita: Contador, Barra, Rótulo de Variável ou grupo com um deles', () => {
    expect(isHudMaterial({ kind: 'control', control: { type: 'label', text: '{x}' } } as SceneObject)).toBe(true);
    expect(isHudMaterial({ kind: 'control', control: { type: 'textInput' } } as unknown as SceneObject)).toBe(false);
    expect(isHudMaterial({ kind: 'shape' } as SceneObject)).toBe(false);
    expect(
      isHudMaterial({
        kind: 'group',
        children: [{ kind: 'shape' }, { kind: 'control', control: { type: 'meter' } }],
      } as unknown as SceneObject),
    ).toBe(true);
  });
});

describe('comandos de interface: HUD do Capítulo…, Fechar HUD, Ocultar/Mostrar o HUD', () => {
  it('game.hud cria e entra no Editar HUD; de novo só entra; Fechar HUD volta ao slide de onde veio', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'a.s4', slides: ['a.s4'], objects: [] });
    expect(cmd('game.hud').enabled?.(env)).toBe(true);
    void cmd('game.hud').run(env);
    const hud = doc(store).project.chapters[0]!.hud!.slide;
    expect(store.getState().selection.slide).toBe(hud);
    expect(editingHud(doc(store), hud)?.id).toBe('a');
    expect(hudEditView(store.getState().view)).toEqual({ chapter: 'a', back: 'a.s4' });
    expect(cmd('game.hud').checked?.(env)).toBe(true);
    // a referência do Editar HUD é o slide de onde veio
    expect(hudReferenceSlide(doc(store), doc(store).project.chapters[0]!, 'a.s4')).toBe('a.s4');
    expect(cmd('hud.close').enabled?.(env)).toBe(true);
    void cmd('hud.close').run(env);
    expect(store.getState().selection.slide).toBe('a.s4');
    expect(hudEditView(store.getState().view)).toBeNull();
    // de novo: só entra (sem entrada nova)
    const n = entries(store);
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    void cmd('game.hud').run(env);
    expect(entries(store)).toBe(n);
    expect(store.getState().selection.slide).toBe(hud);
  });

  it('Novo Slide (Ctrl+M) com o HUD no palco: o slide cai na seção do HUD → a mensagem avisa e "Levar para a história" leva', async () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'a.s4', slides: ['a.s4'], objects: [] });
    void cmd('game.hud').run(env);
    const hud = doc(store).project.chapters[0]!.hud!.slide;
    expect(store.getState().selection.slide).toBe(hud);
    const stop = watchHudSectionSlides(store);
    expect(store.getState().dispatch(newSlide, {})).toBe(true);
    await Promise.resolve();
    const fresh = store.getState().selection.slide!;
    const hudSection = (d: EditorDoc) => d.project.chapters[0]!.sections.find((s) => s.slides.includes(hud))!;
    expect(hudSection(doc(store)).slides).toEqual([hud, fresh]);
    const msg = store.getState().messages.at(-1);
    expect(msg?.text).toContain(HUD_SECTION_SLIDE_HINT);
    expect(msg?.action?.label).toBe(HUD_TO_STORY_LABEL);
    // o botão leva para o fim da história (uma entrada nova); a seção do HUD fica só com o HUD
    expect(store.getState().runMessageAction(msg!.id)).toBe(true);
    expect(hudSection(doc(store)).slides).toEqual([hud]);
    const story = doc(store).project.chapters[0]!.sections.filter((s) => !s.slides.includes(hud));
    expect(story.at(-1)!.slides.at(-1)).toBe(fresh);
    expect(savedProblems(doc(store))).toEqual([]);
    // desfazer/refazer não avisam de novo; um Novo Slide fora do HUD não avisa
    const n = store.getState().messages.filter((m) => m.text.includes(HUD_SECTION_SLIDE_HINT)).length;
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    expect(store.getState().dispatch(newSlide, {})).toBe(true);
    await Promise.resolve();
    expect(store.getState().messages.filter((m) => m.text.includes(HUD_SECTION_SLIDE_HINT))).toHaveLength(n);
    expect(newSlidesInHudSection(doc(store), doc(store))).toBeNull();
    stop();
  });

  it('Mochila/Loja/Deck criados com o HUD no palco: o slide novo entra depois do último da história (não na seção do HUD)', () => {
    const d0 = syntheticDoc();
    const store = storeWith(d0);
    expect(store.getState().dispatch(createHud, { chapter: 'a' })).toBe(true);
    const d = doc(store);
    const hud = d.project.chapters[0]!.hud!.slide;
    const story = d.project.chapters[0]!.sections.filter((s) => !s.slides.includes(hud)).flatMap((s) => s.slides);
    expect(slideAfterForNew(d, hud)).toBe(story.at(-1));
    expect(slideAfterForNew(d, 'a.s2')).toBe('a.s2');
  });

  it('projeto "em migração": nada é criado, a janela que pede Concluir migração abre', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    patchIoView(store, { migrating: true });
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    const before = doc(store);
    void cmd('game.hud').run(env);
    expect(doc(store)).toBe(before);
    expect(hudMigrateView(store.getState().view)).toEqual({ chapter: 'a', back: 'a.s2' });
    store.getState().setViewExt(HUD_MIGRATE_VIEW, null);
  });

  it('slide.hideHud liga/desliga nos slides selecionados (uma entrada); num minigame slide.showHud', () => {
    const store = storeWith(logicDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'jogo.s2', slides: ['jogo.s1', 'jogo.s2'], objects: [] });
    expect(cmd('slide.hideHud').enabled?.(env)).toBe(true);
    expect(cmd('slide.hideHud').checked?.(env)).toBe(false);
    void cmd('slide.hideHud').run(env);
    expect(entries(store)).toBe(1);
    expect(rawSlide(doc(store), 'jogo.s1')?.hud).toBe('hide');
    expect(rawSlide(doc(store), 'jogo.s2')?.hud).toBe('hide');
    expect(cmd('slide.hideHud').checked?.(env)).toBe(true);
    void cmd('slide.hideHud').run(env);
    expect(rawSlide(doc(store), 'jogo.s1')?.hud).toBeUndefined();
    // minigame (com `hud: 'show'` na fixture): Mostrar o HUD neste slide marcado; desmarcar tira o "show"
    const module = Object.values(doc(store).slides).find((s) => s.module !== undefined)!.id;
    store.getState().select({ slide: module, slides: [module], objects: [] });
    expect(cmd('slide.showHud').enabled?.(env)).toBe(true);
    expect(cmd('slide.showHud').checked?.(env)).toBe(true);
    void cmd('slide.showHud').run(env);
    expect(rawSlide(doc(store), module)?.hud).toBeUndefined();
    expect(cmd('slide.showHud').checked?.(env)).toBe(false);
    void cmd('slide.showHud').run(env);
    expect(rawSlide(doc(store), module)?.hud).toBe('show');
    // num slide comum, "Mostrar o HUD neste slide" não vale
    store.getState().select({ slide: 'jogo.s1', slides: ['jogo.s1'], objects: [] });
    expect(cmd('slide.showHud').enabled?.(env)).toBe(false);
    // no próprio HUD: nada
    const hud = doc(store).project.chapters[0]!.hud!.slide;
    store.getState().select({ slide: hud, slides: [hud], objects: [] });
    expect(cmd('slide.hideHud').enabled?.(env)).toBe(false);
    expect(savedProblems(doc(store))).toEqual([]);
  });
});

describe('o desenho do HUD como no começo do jogo', () => {
  it('"{Placar} pts" → "0 pts"; a barra de vida no valor inicial; 3 objetos tocáveis no palco', () => {
    const d = logicDoc({ tables: true });
    const hud = d.slides[d.project.chapters[0]!.hud!.slide]!;
    const ev = hudEval(d, 'jogo.s1', hud);
    expect(ev.interpolate('{Placar} pts')).toBe('0 pts');
    expect(ev.interpolate('{Vida}/3')).toBe('3/3');
    expect(ev.evaluate('Vida > 0')).toBe(true);
    expect(ev.evaluate('len(Itens) > 0')).toBe(false);
    // inválida: como no jogo, não esconde
    expect(ev.evaluate('Nada >')).toBe(true);
    expect(hudValueText(d, 'jogo.s1', hud, 'Vida')).toBe('3');
    const boxes = hudHitBoxes(hud, ev.evaluate);
    expect(boxes.map((b) => b.id)).toEqual(['jogo.s10/1', 'jogo.s10/4', 'jogo.s10/5']);
    expect(boxes[0]).toMatchObject({ x: 20, y: 16, w: 180, h: 50 });
  });
});
