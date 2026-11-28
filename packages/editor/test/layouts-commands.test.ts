// @vitest-environment node
/**
 * V05 — COMANDOS DOS LAYOUTS DE JOGO (docs/PLANO_F5.md V05, marco 1 e critérios (a), (b) e (d)): criar,
 * renomear, duplicar, excluir layout; vagas, comportamento, máquina de escrever, entradas, chat; objetos do
 * layout pelo pseudo-slide `layout:<id>`; Layout ▾, slide com layout, Nova Fala na cena…, Criar layout a
 * partir da seleção. Depois de CADA comando: formato + seções com `{ f5: 'accept' }` + integridade +
 * família resolvível (PLANO_F5 §1.5); desfazer = o documento igual (`toEqual`). Fixtures SINTÉTICAS (`vn`, o
 * gerador de falas da V02 e o modelo "Novela visual" do Novo projeto).
 */
import { applyPatches } from 'immer';
import {
  createSlideResolver,
  hasF5Fields,
  type LayoutDef,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { CommandResult } from '../src/doc/command.ts';
import {
  createLayout,
  deleteLayout,
  duplicateLayout,
  insertLayoutObject,
  layoutApplyPlan,
  layoutFromSelection,
  layoutSequence,
  newLayoutId,
  newLineInScene,
  newSlideWithLayout,
  patchLayoutObject,
  planLayoutFromSelection,
  removeLayoutObjects,
  renameLayout,
  setLayoutBehavior,
  setLayoutChat,
  setLayoutEntrances,
  setLayoutSlot,
  setLayoutTypewriter,
  setSlideLayout,
  slidesShowing,
  suggestScene,
} from '../src/doc/commands/layouts.ts';
import { changedSince, createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { newStep } from '../src/doc/commands/link.ts';
import { newLine, setSpeaker } from '../src/doc/commands/speech.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { DEFAULT_EDIT_SCOPE, readObject, resolvedOf, setEditScope, viewSlide } from '../src/doc/slide-view.ts';
import { novelaVisual } from '../templates/projects.ts';
import { galleryEffect } from '../templates/layouts.ts';
import { f5Problems, run, syntheticLines, vnDoc, vnProject } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

/** Roda, confere o documento como seria gravado e o desfazer; devolve o resultado. */
function check<A>(doc: EditorDoc, cmd: Parameters<typeof run<A>>[1], args: A, sel = {}): CommandResult {
  const r = run(doc, cmd, args, sel);
  expect(f5Problems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const layoutOf = (doc: EditorDoc, id: string): LayoutDef => {
  const l = doc.project.layouts?.find((x) => x.id === id);
  if (!l) throw new Error(`sem layout ${id}`);
  return l;
};

const objIn = (slide: Slide | null, id: string) => slide?.objects.find((o) => o.id === id);

/** O modelo "Novela visual" do Novo projeto (Fala v0: caixa + nome + ▶ e o typewriter na timeline). */
function novelaDoc(): EditorDoc {
  // (a pasta do Novo projeto saiu na camada de VN desde a V03: a Fala v0 do modelo vem do construtor)
  const { project, sections } = novelaVisual();
  return createDoc(project, sections);
}

describe('V05 marco 1: criar, renomear, duplicar, excluir', () => {
  it('Novo layout (Caixa padrão) e Inserir modelo: IDs únicos, nomes livres, fontes', () => {
    let doc = vnDoc();
    doc = check(doc, createLayout, {}).doc;
    doc = check(doc, createLayout, {}).doc;
    const ids = (doc.project.layouts ?? []).map((l) => l.id);
    expect(ids.slice(-2)).toEqual(['fala-2', 'fala-3']); // `fala` já existia na fixture
    expect((doc.project.layouts ?? []).slice(-2).map((l) => l.name)).toEqual(['Caixa padrão', 'Caixa padrão (2)']);
    doc = check(doc, createLayout, { model: 'julgamento', id: 'tribunal', name: 'Tribunal' }).doc;
    expect(layoutOf(doc, 'tribunal').objects?.[0]?.id).toBe('layout:tribunal/1');
    expect(doc.project.fonts.substitutions['Rubik']).toEqual({ family: 'Rubik', metricCompatible: true });
    expect(() => run(doc, createLayout, { id: 'tribunal' })).toThrow(/Já existe/);
    expect(() => run(doc, createLayout, { model: 'nao-existe' })).toThrow(/inexistente/);
    expect(newLayoutId(doc.project, 'Tribunal')).toBe('tribunal-2');
  });

  it('Renomear e Duplicar (IDs `layout:<novo>/<n>`, vagas e entradas acompanham)', () => {
    let doc = vnDoc();
    doc = check(doc, renameLayout, { layout: 'fala', name: 'Diálogo' }).doc;
    expect(layoutOf(doc, 'fala').name).toBe('Diálogo');
    expect(() => run(doc, renameLayout, { layout: 'fala', name: '  ' })).toThrow(/nome/);
    doc = check(doc, createLayout, { model: 'retrato-tecla', id: 'rt' }).doc;
    const r = check(doc, duplicateLayout, { layout: 'rt' });
    const copy = layoutOf(r.doc, 'rt-copia');
    expect(copy.name).toBe('Retrato e tecla (cópia)');
    expect(copy.objects?.map((o) => o.id)).toEqual(
      layoutOf(doc, 'rt').objects?.map((o) => o.id.replace('layout:rt/', 'layout:rt-copia/')),
    );
    expect(copy.slots?.every((s) => s.object.startsWith('layout:rt-copia/'))).toBe(true);
    expect(copy.entrances?.[0]?.object).toBe('layout:rt-copia/5');
    // logo depois do original na lista
    const order = (r.doc.project.layouts ?? []).map((l) => l.id);
    expect(order.indexOf('rt-copia')).toBe(order.indexOf('rt') + 1);
  });

  it('Excluir: os slides que usam passam ao escolhido (ou a nenhum) e as sobrescritas do layout saem', () => {
    let doc = vnDoc();
    // uma sobrescrita da caixa do layout `fala` na fala 2
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        'cena.s2': {
          ...(doc.slides['cena.s2'] as Slide),
          overrides: { 'cena.s1/2': { flipH: true }, 'layout:fala/1': { y: 10 } },
        },
      },
    };
    expect(f5Problems(doc)).toEqual([]);
    const showing = slidesShowing(doc, 'fala');
    expect(showing.length).toBeGreaterThan(3);
    const toBalao = check(doc, deleteLayout, { layout: 'fala', replacement: 'balao' });
    expect(toBalao.doc.slides['cena.s1']?.layout).toBe('balao');
    expect(toBalao.doc.slides['cena.s2']?.overrides).toEqual({ 'cena.s1/2': { flipH: true } });
    expect(toBalao.doc.project.layouts?.some((l) => l.id === 'fala')).toBe(false);
    const none = check(doc, deleteLayout, { layout: 'fala' });
    expect(none.doc.slides['cena.s1']?.layout).toBeUndefined();
    expect(none.messages.join(' ')).toMatch(/falas ficaram sem layout/);
    // um slide que ANIMA um objeto do layout: recusa explicando
    const animated: EditorDoc = {
      ...doc,
      slides: {
        ...doc.slides,
        'cena.s3': {
          ...(doc.slides['cena.s3'] as Slide),
          timeline: {
            main: [
              {
                trigger: 'auto',
                effects: [
                  { ...galleryEffect('entr.fade', 300), target: { object: 'layout:fala/6' }, start: 'with', delay: 0 },
                ],
              },
            ],
          },
        },
      },
    };
    expect(() => run(animated, deleteLayout, { layout: 'fala' })).toThrow(/animação ou ação num objeto dele/);
  });
});

describe('V05 marco 1: vagas, comportamento, máquina de escrever, entradas, chat', () => {
  it('papel de um objeto (com tinta e lado), recusas explicadas', () => {
    let doc = vnDoc();
    doc = check(doc, setLayoutSlot, { layout: 'fala', object: 'layout:fala/1', role: 'box', tint: 'fill' }).doc;
    expect(layoutOf(doc, 'fala').slots?.find((s) => s.object === 'layout:fala/1')).toEqual({
      role: 'box',
      object: 'layout:fala/1',
      tint: 'fill',
    });
    doc = check(doc, setLayoutSlot, { layout: 'fala', object: 'layout:fala/4', role: 'portrait', side: null }).doc;
    expect(layoutOf(doc, 'fala').slots?.find((s) => s.object === 'layout:fala/4')?.side).toBeUndefined();
    doc = check(doc, setLayoutSlot, { layout: 'fala', object: 'layout:fala/6', role: null }).doc;
    expect(layoutOf(doc, 'fala').slots?.some((s) => s.object === 'layout:fala/6')).toBe(false);
    expect(() => run(doc, setLayoutSlot, { layout: 'fala', object: 'layout:fala/4', role: 'dialogue' })).toThrow(
      /forma com texto/,
    );
    expect(() => run(doc, setLayoutSlot, { layout: 'fala', object: 'layout:fala/99', role: 'box' })).toThrow(
      /não está neste layout/,
    );
  });

  it('comportamento, máquina de escrever (por letra com efeito da biblioteca), entradas e chat', () => {
    let doc = vnDoc();
    doc = check(doc, setLayoutBehavior, { layout: 'fala', behavior: 'nvl' }).doc;
    expect(layoutOf(doc, 'fala').behavior).toBe('nvl');
    const custom = galleryEffect('entr.expand', 250);
    doc = check(doc, setLayoutTypewriter, { layout: 'fala', typewriter: { letterMs: 25, custom, delayMs: 100 } }).doc;
    expect(layoutOf(doc, 'fala').typewriter).toEqual({ letterMs: 25, custom, delayMs: 100 });
    expect(() => run(doc, setLayoutTypewriter, { layout: 'fala', typewriter: { letterMs: 0 } })).toThrow(
      /maior que zero/,
    );
    doc = check(doc, setLayoutEntrances, {
      layout: 'fala',
      entrances: [{ object: 'layout:fala/6', effect: galleryEffect('entr.fade', 500), after: 'text' }],
    }).doc;
    expect(layoutOf(doc, 'fala').entrances).toHaveLength(1);
    expect(() =>
      run(doc, setLayoutEntrances, {
        layout: 'fala',
        entrances: [
          { object: 'layout:fala/6', effect: galleryEffect('entr.fade', 500) },
          { object: 'layout:fala/6', effect: galleryEffect('entr.fade', 200) },
        ],
      }),
    ).toThrow(/entrada só/);
    doc = check(doc, setLayoutTypewriter, { layout: 'fala', typewriter: null }).doc;
    expect(layoutOf(doc, 'fala').typewriter).toBeUndefined();
    doc = check(doc, setLayoutChat, { layout: 'chat', area: { x: 0, y: 0, w: 300, h: 400 }, gap: 12 }).doc;
    expect(layoutOf(doc, 'chat').area).toEqual({ x: 0, y: 0, w: 300, h: 400 });
    expect(layoutOf(doc, 'chat').gap).toBe(12);
    doc = check(doc, setLayoutChat, { layout: 'chat', area: null, gap: null }).doc;
    expect(layoutOf(doc, 'chat').area).toBeUndefined();
  });

  it('objetos do layout: inserir com o papel, editar pelo pseudo-slide, excluir com vagas/entradas/sobrescritas', () => {
    let doc = vnDoc();
    doc = check(doc, createLayout, { id: 'novo' }).doc;
    // o Nome da Caixa padrão sai: inserir um Nome novo ganha o papel
    doc = check(doc, removeLayoutObjects, { layout: 'novo', ids: ['layout:novo/3'] }).doc;
    expect(layoutOf(doc, 'novo').slots?.some((s) => s.role === 'speaker')).toBe(false);
    doc = check(doc, insertLayoutObject, { layout: 'novo', part: 'name' }).doc;
    const l = layoutOf(doc, 'novo');
    expect(l.objects?.at(-1)?.id).toBe('layout:novo/5');
    expect(l.slots?.find((s) => s.role === 'speaker')?.object).toBe('layout:novo/5');
    doc = check(doc, patchLayoutObject, {
      layout: 'novo',
      id: 'layout:novo/1',
      patch: { fill: { type: 'solid', color: '#112233' } },
      label: 'Preenchimento',
    }).doc;
    expect((layoutOf(doc, 'novo').objects?.[0] as ShapeObject).fill).toEqual({ type: 'solid', color: '#112233' });
    // excluir o ▶ do layout `fala`: a vaga e a sobrescrita da fala 2 saem juntas
    const withOv: EditorDoc = {
      ...doc,
      slides: {
        ...doc.slides,
        'cena.s2': {
          ...(doc.slides['cena.s2'] as Slide),
          overrides: { 'cena.s1/2': { flipH: true }, 'layout:fala/6': { hidden: true } },
        },
      },
    };
    const r = check(withOv, removeLayoutObjects, { layout: 'fala', ids: ['layout:fala/6'] });
    expect(layoutOf(r.doc, 'fala').slots?.some((s) => s.role === 'advance')).toBe(false);
    expect(r.doc.slides['cena.s2']?.overrides).toEqual({ 'cena.s1/2': { flipH: true } });
  });
});

describe('V05 (a): reestilizar a caixa de 800 falas = 1 edição no Slide Mestre, só o project.json', () => {
  it('800 falas vinculadas: 1 comando, 1 patch no projeto, `changedSince` = só project.json, todas com a caixa nova', () => {
    const doc = syntheticLines({ scenes: [{ lines: 400 }, { lines: 400 }] });
    expect(Object.keys(doc.slides)).toHaveLength(800);
    const t = performance.now();
    const r = run(doc, patchLayoutObject, {
      layout: 'fala',
      id: 'layout:fala/1',
      patch: { fill: { type: 'solid', color: '#7A1F1F' } },
    });
    const ms = performance.now() - t;
    expect(r.patches.every((p) => p.path[0] === 'project')).toBe(true);
    const changes = changedSince(doc, r.doc);
    expect(changes).toEqual({ project: true, sections: [], removed: [] });
    const resolver = createSlideResolver((id) => r.doc.slides[id]);
    let shown = 0;
    for (const id of orderedSlideIds(r.doc.project)) {
      const box = resolver
        .resolve(r.doc.project, id)
        .slide.objects.find((o) => o.id === 'layout:fala/1') as ShapeObject;
      if (box?.fill.type === 'solid' && box.fill.color === '#7A1F1F') shown++;
    }
    expect(shown).toBe(800);
    console.log(`[V05] reestilizar a caixa de 800 falas: comando ${ms.toFixed(1)} ms, ${r.patches.length} patch(es)`);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  });
});

describe('V05 (b): Layout ▾ — trocar ADV → NVL numa página de 10 falas encadeadas', () => {
  /** 10 falas em CADEIA (cada uma herda da anterior) com o layout ADV. */
  function chain10(): EditorDoc {
    const doc = syntheticLines({ scenes: [{ lines: 10, kind: 'nvl' }] });
    // a mesma cadeia, mas com o layout ADV (`fala`) na base
    const base = orderedSlideIds(doc.project)[0] as SlideId;
    return { ...doc, slides: { ...doc.slides, [base]: { ...(doc.slides[base] as Slide), layout: 'fala' } } };
  }

  it('Layout ▾ na base: as 10 passam a acumular, a letra só na fala nova', () => {
    const doc = chain10();
    const ids = orderedSlideIds(doc.project);
    const last = ids.at(-1) as SlideId;
    const before = resolvedOf(doc, last);
    expect(before?.behavior).toBe('adv');
    const r = check(doc, setSlideLayout, { slides: [ids[0] as SlideId], layout: 'nvl' });
    expect(r.messages.join(' ')).toMatch(/9 falas que herdam/);
    const after = resolvedOf(r.doc, last);
    expect(after?.behavior).toBe('nvl');
    const page = after?.slide.objects.find((o) => o.id === 'layout:nvl/1') as ShapeObject;
    expect(page.text?.paragraphs).toHaveLength(10);
    const tw = after?.slide.timeline?.main[0]?.effects.find((e) => e.iterate?.type === 'letter');
    expect(tw?.target).toEqual({ object: 'layout:nvl/1', paragraphs: [9, 9] });
    // o mesmo trocando o COMPORTAMENTO do layout (Slide Mestre)
    const b = check(doc, setLayoutBehavior, { layout: 'fala', behavior: 'nvl' });
    const p2 = resolvedOf(b.doc, last)?.slide.objects.find((o) => o.id === 'layout:fala/2') as ShapeObject;
    expect(p2.text?.paragraphs).toHaveLength(10);
  });

  it('trocar de layout tira as sobrescritas do layout antigo (no slide e nos que herdam); "o da base" e "nenhum"', () => {
    let doc = vnDoc();
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        'cena.s5': { ...(doc.slides['cena.s5'] as Slide), overrides: { 'layout:fala/1': { y: 20 } } },
      },
    };
    const r = check(doc, setSlideLayout, { slides: ['cena.s4'], layout: 'balao' });
    expect(r.doc.slides['cena.s4']?.layout).toBe('balao');
    expect(r.doc.slides['cena.s5']?.overrides).toBeUndefined();
    const back = check(r.doc, setSlideLayout, { slides: ['cena.s4'], layout: 'inherit' });
    expect(back.doc.slides['cena.s4']?.layout).toBeUndefined();
    const none = check(doc, setSlideLayout, { slides: ['cena.s2'], layout: null });
    expect(none.doc.slides['cena.s2']?.layout).toBeNull();
    expect(viewSlide(none.doc, 'cena.s2')?.objects.some((o) => o.id.startsWith('layout:'))).toBe(false);
    expect(() => run(doc, setSlideLayout, { slides: ['cena.s12'], layout: 'inherit' })).toThrow(/não herda/);
  });
});

describe('V05: Novo Slide ▾ (slide com layout X, Nova Fala na cena…)', () => {
  it('slide com o layout: logo depois, fala vazia do mesmo falante, a caixa aparece', () => {
    const doc = vnDoc();
    const r = check(doc, newSlideWithLayout, { after: 'cena.s12', layout: 'fala' });
    const id = r.selection?.slide as SlideId;
    const ids = orderedSlideIds(r.doc.project);
    expect(ids.indexOf(id)).toBe(ids.indexOf('cena.s12') + 1);
    expect(r.doc.slides[id]?.layout).toBe('fala');
    expect(r.doc.slides[id]?.line).toEqual({ runs: [] });
    expect(objIn(viewSlide(r.doc, id), 'layout:fala/1')?.hidden).toBeFalsy();
    const r2 = check(doc, newSlideWithLayout, { after: 'cena.s3', layout: 'fala' });
    expect(r2.doc.slides[r2.selection?.slide as SlideId]?.line?.speaker).toBe('ana');
  });

  it('Nova Fala na cena…: corte A-B-A — a fala nova volta à cena A (irmã da base dela) logo depois do slide atual', () => {
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 3 }] });
    const ids = orderedSlideIds(doc.project);
    const [a1, a2, , b1, , b3] = ids as SlideId[];
    expect(suggestScene(doc, b3 as SlideId)).toBe(ids[2]); // a última fala da cena A antes do corte
    const r = check(doc, newLineInScene, { after: b3 as SlideId, scene: a2 as SlideId });
    const id = r.selection?.slide as SlideId;
    const after = orderedSlideIds(r.doc.project);
    expect(after.at(-1)).toBe(id);
    expect(r.doc.slides[id]?.inherits?.from).toBe(a1);
    expect(resolvedOf(r.doc, id)?.chain).toEqual([id, a1]);
    expect(b1).toBeTruthy();
    // página de chat/NVL: recusa explicando
    const nvl = syntheticLines({ scenes: [{ lines: 3 }, { lines: 3, kind: 'nvl' }] });
    const n = orderedSlideIds(nvl.project);
    expect(() => run(nvl, newLineInScene, { after: n[1] as SlideId, scene: n[4] as SlideId })).toThrow(
      /uma fala por vez/,
    );
  });
});

describe('V05 (d): Criar layout a partir da seleção', () => {
  it('slide da Fala v0 (modelo "Novela visual"): as 4 vagas certas (Fala, Caixa com a tinta, Nome, Avançar) e a máquina de escrever da timeline', () => {
    const doc = novelaDoc();
    const slide = 'cap1.s2';
    const kit = ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4'];
    const plan = planLayoutFromSelection(doc, slide, kit);
    expect(plan.split).toBe(true);
    expect(plan.slots.map((s) => [s.role, s.tint ?? null])).toEqual([
      ['dialogue', null],
      ['box', 'line'],
      ['speaker', 'fill'],
      ['advance', 'fill'],
    ]);
    expect(plan.typewriter).toEqual({ letterMs: 35 });
    const r = check(doc, layoutFromSelection, { slide, ids: kit, id: 'fala', name: 'Fala' });
    const l = layoutOf(r.doc, 'fala');
    expect(l.objects?.map((o) => o.name)).toEqual(['Caixa de fala', 'Texto', 'Nome', 'Avançar']);
    expect(l.slots?.map((s) => s.role)).toEqual(['dialogue', 'box', 'speaker', 'advance']);
    const text = l.objects?.[1] as ShapeObject;
    expect(text.text?.paragraphs[0]?.runs.map((x) => x.text)).toEqual(['Texto da fala']);
    expect(text.text?.role).toBeUndefined();
    expect(r.messages.join(' ')).toMatch(/4 vagas \(Fala, Caixa, Nome, Avançar\), máquina de escrever/);
    // nada nos slides (só o layout no projeto)
    expect(Object.values(r.doc.slides).some((s) => hasF5Fields(s))).toBe(false);
  });

  it('aplicar à SEQUÊNCIA: as falas com a mesma caixa passam ao layout — kit fora, fala e falante na `line`, o mesmo palco', () => {
    const doc = novelaDoc();
    const kit = ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4'];
    const r = check(doc, layoutFromSelection, { slide: 'cap1.s2', ids: kit, id: 'fala', apply: 'sequence' });
    for (const [id, who] of [
      ['cap1.s2', 'ana'],
      ['cap1.s3', 'beto'],
    ] as const) {
      const s = r.doc.slides[id] as Slide;
      expect(s.layout).toBe('fala');
      expect(s.line?.speaker).toBe(who);
      expect(s.line?.name).toBeUndefined();
      expect(s.objects).toEqual([]);
      expect(s.timeline).toBeUndefined();
      const v = viewSlide(r.doc, id);
      const box = objIn(v, 'layout:fala/1') as ShapeObject;
      const before = objIn(doc.slides[id] as Slide, `${id}/2`) as ShapeObject;
      // a caixa resolvida tem o MESMO lugar e o contorno na cor de quem fala (como antes)
      expect([box.x, box.y, box.w, box.h]).toEqual([before.x, before.y, before.w, before.h]);
      expect(box.line?.fill).toEqual(before.line?.fill);
      const txt = objIn(v, 'layout:fala/2') as ShapeObject;
      expect(txt.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join(''))).toEqual(
        before.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join('')),
      );
      // a máquina de escrever volta pelo layout (35 ms por letra)
      expect(v?.timeline?.main[0]?.effects[0]?.iterate?.interval).toEqual({ ms: 35 });
    }
    expect(r.messages.join(' ')).toMatch(/Aplicado a 2 slides/);
    // o slide da escolha e o fim não têm a caixa: fora da sequência
    expect(r.doc.slides['cap1.s4']?.layout).toBeUndefined();
  });

  it('caixa sem texto: recusa explicando', () => {
    const doc = novelaDoc();
    expect(() => run(doc, layoutFromSelection, { slide: 'cap1.s2', ids: ['cap1.s2/4'] })).toThrow(/texto/);
  });
});

describe('V05 (d): Criar layout a partir da seleção na BASE de falas vinculadas da Fala v0 (PLANO_F5 regra 8)', () => {
  const KIT = ['cap1.s2/2', 'cap1.s2/3', 'cap1.s2/4'];
  const BOX = 'cap1.s2/2';

  /**
   * O que a V02 grava num projeto que usa a F5 sem layout: o "Novela visual" + 3 Novas Falas VINCULADAS (irmãs
   * da base, o texto pela sobrescrita da caixa — a aba Fala), a 2ª com ênfase, a 3ª com OUTRO falante (a
   * etiqueta e as cores por sobrescrita), e um passo de movimento depois da 3ª (sem fala própria).
   */
  function family(): { doc: EditorDoc; lines: SlideId[]; step: SlideId } {
    let doc = novelaDoc();
    const ulid = seqUlid();
    const lines: SlideId[] = [];
    let cur: SlideId = 'cap1.s2';
    for (let i = 0; i < 3; i++) {
      const r = run(doc, newLine, { after: cur, mode: 'linked' }, { slide: cur }, ulid);
      doc = r.doc;
      cur = r.selection?.slide as SlideId;
      lines.push(cur);
    }
    setEditScope('here');
    try {
      lines.forEach((id, i) => {
        const box = readObject(doc, id, BOX) as ShapeObject;
        const body = box.text as NonNullable<ShapeObject['text']>;
        const p0 = body.paragraphs[0] as NonNullable<ShapeObject['text']>['paragraphs'][number];
        const style = { ...(p0.endStyle ?? { font: 'Nunito', size: 24, color: '#222222' }) };
        const runs =
          i === 1
            ? [
                { ...style, text: 'Fala ' },
                { ...style, bold: true, text: 'vinculada' },
                { ...style, text: ' 2' },
              ]
            : [{ ...style, text: `Fala vinculada ${i + 1}` }];
        doc = run(doc, setTextBody, { slide: id, id: BOX, text: { ...body, paragraphs: [{ ...p0, runs }] } }).doc;
      });
      doc = run(doc, setSpeaker, { slides: [lines[2] as SlideId], character: 'beto' }).doc;
    } finally {
      setEditScope(DEFAULT_EDIT_SCOPE);
    }
    const st = run(doc, newStep, { after: lines[2] as SlideId }, { slide: lines[2] as SlideId }, ulid);
    return { doc: st.doc, lines, step: st.selection?.slide as SlideId };
  }

  const textIn = (doc: EditorDoc, slide: SlideId, id: string): string => {
    const o = viewSlide(doc, slide)?.objects.find((x) => x.id === id) as ShapeObject | undefined;
    return o?.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n') ?? '';
  };

  it('a família de antes: cada fala mostra o SEU texto pela sobrescrita da caixa (o caso da V02)', () => {
    const { doc, lines, step } = family();
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
    expect(lines.map((id) => textIn(doc, id, BOX))).toEqual([
      'Fala vinculada 1',
      'Fala vinculada 2',
      'Fala vinculada 3',
    ]);
    expect(lines.every((id) => doc.slides[id]?.inherits?.from === 'cap1.s2')).toBe(true);
    expect(doc.slides[step]?.inherits?.from).toBe(lines[2]);
    expect(textIn(doc, step, BOX)).toBe('Fala vinculada 3'); // o passo mostra a fala de cima (sem fala própria)
  });

  for (const apply of ['slide', 'sequence'] as const) {
    it(`aplicar (${apply}) na base: as falas vinculadas passam JUNTO, cada uma com a PRÓPRIA fala na vaga; janela = barra`, () => {
      const { doc, lines, step } = family();
      const plan = layoutApplyPlan(doc, 'cap1.s2', KIT, apply);
      const family5 = ['cap1.s2', ...lines, step];
      expect(plan.slides).toEqual(apply === 'slide' ? family5 : [...family5, 'cap1.s3']);
      expect(plan.linked).toBe(4);
      expect(plan.skipped).toEqual([]);
      if (apply === 'sequence') expect(layoutSequence(doc, 'cap1.s2', KIT)).toEqual(plan.slides);
      const r = check(doc, layoutFromSelection, { slide: 'cap1.s2', ids: KIT, id: 'fala', apply });
      expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
      const msg = r.messages.join(' ');
      expect(msg).toContain(`Aplicado a ${plan.slides.length} slides, inclusive 4 falas vinculadas`);
      expect(msg).toMatch(/1 deles não tinha fala própria \(um passo\)/);
      expect(msg).not.toMatch(/Ficaram como estavam/);
      // cada fala RESOLVE o próprio texto na vaga Fala (layout:fala/2), com o falante e a ênfase
      expect(lines.map((id) => textIn(r.doc, id, 'layout:fala/2'))).toEqual([
        'Fala vinculada 1',
        'Fala vinculada 2',
        'Fala vinculada 3',
      ]);
      expect(lines.map((id) => r.doc.slides[id]?.line?.speaker)).toEqual(['ana', 'ana', 'beto']);
      expect(r.doc.slides[lines[1] as SlideId]?.line?.runs).toEqual([
        { text: 'Fala ' },
        { text: 'vinculada', bold: true },
        { text: ' 2' },
      ]);
      expect(textIn(r.doc, lines[2] as SlideId, 'layout:fala/3')).toBe('Beto');
      for (const id of lines) {
        const s = r.doc.slides[id] as Slide;
        expect(s.inherits?.from).toBe('cap1.s2');
        expect(s.layout).toBeUndefined(); // herda o layout da base
        expect(s.overrides).toBeUndefined(); // as sobrescritas do kit saíram (a fala foi para `line`)
        expect(s.timeline).toBeUndefined(); // a cópia da máquina de escrever da v0: o layout faz
        // a caixa tem a cor de quem fala (tinta) e a máquina de escrever volta pelo layout
        const v = viewSlide(r.doc, id);
        expect(v?.timeline?.main[0]?.effects[0]?.iterate?.interval).toEqual({ ms: 35 });
      }
      const box = (id: SlideId) => viewSlide(r.doc, id)?.objects.find((o) => o.id === 'layout:fala/1') as ShapeObject;
      const beto = r.doc.project.characters.find((x) => x.id === 'beto')?.color;
      expect(box(lines[2] as SlideId).line?.fill).toEqual({ type: 'solid', color: beto });
      expect(box(lines[0] as SlideId).line?.fill).toEqual(box('cap1.s2').line?.fill);
      // o passo (sem fala própria): sem `line`, as vagas somem — como um passo da camada de VN
      expect(r.doc.slides[step]?.line).toBeUndefined();
      const stepText = viewSlide(r.doc, step)?.objects.find((o) => o.id === 'layout:fala/2');
      expect(stepText?.hidden).toBe(true);
      expect(r.doc.slides['cap1.s2']?.objects).toEqual([]);
    });
  }

  it('selecionar o kit numa fala VINCULADA (herdado): passa a família da base dela, a mesma coisa', () => {
    const { doc, lines, step } = family();
    const at = lines[1] as SlideId;
    const plan = layoutApplyPlan(doc, at, KIT, 'slide');
    expect(plan.slides).toEqual(['cap1.s2', ...lines, step]);
    const r = check(doc, layoutFromSelection, { slide: at, ids: KIT, id: 'fala', apply: 'slide' });
    expect(lines.map((id) => textIn(r.doc, id, 'layout:fala/2'))).toEqual([
      'Fala vinculada 1',
      'Fala vinculada 2',
      'Fala vinculada 3',
    ]);
    expect(r.doc.slides['cap1.s2']?.layout).toBe('fala');
  });

  it('a pose própria do kit numa fala vira sobrescrita das peças do layout (o mesmo palco)', () => {
    const { doc, lines } = family();
    const id = lines[0] as SlideId;
    const s = doc.slides[id] as Slide;
    const moved: EditorDoc = {
      ...doc,
      slides: {
        ...doc.slides,
        [id]: { ...s, overrides: { ...s.overrides, [BOX]: { ...s.overrides?.[BOX], y: 300 } }, removed: ['cap1.s2/4'] },
      },
    };
    expect(f5Problems(moved, { orphans: true })).toEqual([]);
    const r = check(moved, layoutFromSelection, { slide: 'cap1.s2', ids: KIT, id: 'fala', apply: 'slide' });
    const out = r.doc.slides[id] as Slide;
    // a caixa de fala virou DUAS peças (Caixa + Texto): as duas descem; o ▶ removido continua fora
    expect(out.overrides).toEqual({ 'layout:fala/1': { y: 300 }, 'layout:fala/2': { y: 300 } });
    expect(out.removed).toEqual(['layout:fala/4']);
    expect(viewSlide(r.doc, id)?.objects.some((o) => o.id === 'layout:fala/4')).toBe(false);
    expect(textIn(r.doc, id, 'layout:fala/2')).toBe('Fala vinculada 1');
  });

  it('uma fala da família que já é da camada de VN: a base fica como está, explicando (nada se apaga)', () => {
    const { doc, lines } = family();
    const id = lines[1] as SlideId;
    const vn: EditorDoc = {
      ...doc,
      slides: { ...doc.slides, [id]: { ...(doc.slides[id] as Slide), line: { runs: [{ text: 'já VN' }] } } },
    };
    const plan = layoutApplyPlan(vn, 'cap1.s2', KIT, 'slide');
    expect(plan.slides).toEqual([]);
    expect(plan.skipped[0]?.why).toMatch(/é a base de 4 falas vinculadas e o slide 4 já é da camada de VN/);
    const r = run(vn, layoutFromSelection, { slide: 'cap1.s2', ids: KIT, id: 'fala', apply: 'slide' });
    expect(r.messages.join(' ')).toMatch(/Aplicado a 0 slides\. Ficaram como estavam: slide 2: é a base/);
    expect(r.doc.slides).toBe(vn.slides); // só o layout entrou no projeto
  });
});

describe('V05: comandos que varrem os slides esperam o projeto inteiro carregado', () => {
  /** A fixture `vn` com uma seção a mais AINDA NÃO LIDA que usa o layout "balao". */
  function partial(): EditorDoc {
    const { project, sections } = vnProject();
    const ch = project.chapters[0] as Project['chapters'][number];
    const extra = { id: 'extra', title: 'Extra', file: 'chapters/cena/extra.json', slides: ['cena.s99'] };
    return createDoc({ ...project, chapters: [{ ...ch, sections: [...ch.sections, extra] }] }, sections);
  }

  it('excluir layout, excluir objeto do layout, Layout ▾ e aplicar o layout da seleção recusam explicando', () => {
    const doc = partial();
    expect(() => run(doc, deleteLayout, { layout: 'balao', replacement: null })).toThrow(/terminar de carregar/);
    expect(() => run(doc, removeLayoutObjects, { layout: 'balao', ids: ['layout:balao/1'] })).toThrow(
      /terminar de carregar/,
    );
    expect(() => run(doc, setSlideLayout, { slides: ['cena.s4'], layout: 'balao' })).toThrow(/terminar de carregar/);
    const kit = viewSlide(doc, 'cena.s12')
      ?.objects.filter((o) => o.kind === 'shape' && o.text)
      .map((o) => o.id);
    if (kit?.length) {
      expect(() => run(doc, layoutFromSelection, { slide: 'cena.s12', ids: kit, id: 'novo', apply: 'slide' })).toThrow(
        /terminar de carregar/,
      );
    }
    // o que só mexe no project.json continua valendo
    expect(run(doc, renameLayout, { layout: 'balao', name: 'Balão 2' }).doc.project.layouts?.at(-1)?.name).toBe(
      'Balão 2',
    );
  });
});

describe('V05: o layout de um projeto sem a F5 continua inerte (ordem das ondas)', () => {
  it('criar layout só mexe no project.json; os slides da Fala v0 não mudam', () => {
    const doc = novelaDoc();
    const r = check(doc, createLayout, {});
    expect(r.doc.slides).toBe(doc.slides);
    expect(changedSince(doc, r.doc).sections).toEqual([]);
  });
});
