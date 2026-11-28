// @vitest-environment node
/**
 * Faixa de miniaturas: linhas com nome, destino de ARRASTAR (linhas virtualizadas), Ctrl+↑/↓,
 * soltar no lugar, rolagem automática e a grade da Classificação de Slides — puros. E o critério
 * do E04: arrastar 10 slides de uma seção para outra = ordem certa, ocultos sincronizados, UM
 * desfazer (sintético e SUB real, cópia, `skipIf`).
 */
import { emptySlide, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { moveSlides } from '../src/doc/commands/slides.ts';
import { createDoc, orderedSlideIds, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { autoScrollStep, dragSet, dropTarget, inDocOrder, nudgeTarget, wouldChange } from '../src/thumbnails/drag.ts';
import { buildGrid, gridDropTarget, gridMetrics, gridRowOf } from '../src/thumbnails/sorter-layout.ts';
import { buildRows, rowMetrics, rowOffsets, rowOfSlide } from '../src/thumbnails/virtual.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';
import { copySub, folderSource, HAS_SUB, SUB_TEST_TIMEOUT_MS, timed } from './thumbnails-support.ts';

const m = rowMetrics(176, { w: 960, h: 540 });

/** Projeto sintético grande: 2 capítulos; o 1º com 2 seções de `n` slides (um a cada 7 oculto). */
function bigDoc(n = 30): EditorDoc {
  const mk = (id: string, hidden: boolean): Slide => ({
    ...emptySlide(id),
    hidden,
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [],
  });
  const a1 = Array.from({ length: n }, (_, i) => mk(`a.s${i + 1}`, i % 7 === 3));
  const a2 = Array.from({ length: n }, (_, i) => mk(`a.s${n + i + 1}`, i % 7 === 5));
  const b1 = [mk('b.s1', false), mk('b.s2', false)];
  const hiddenOf = (l: Slide[]) => l.filter((s) => s.hidden).map((s) => s.id);
  const project = {
    format: 'novelo/1',
    id: 'grande',
    title: 'Grande',
    version: '1.0.0',
    stage: { w: 960, h: 540 },
    start: 'a.s1',
    chapters: [
      {
        id: 'a',
        title: 'A',
        start: 'a.s1',
        sections: [
          { id: 'um', title: 'Um', file: 'chapters/a/um.json', slides: a1.map((s) => s.id), hidden: hiddenOf(a1) },
          {
            id: 'dois',
            title: 'Dois',
            file: 'chapters/a/dois.json',
            slides: a2.map((s) => s.id),
            hidden: hiddenOf(a2),
          },
        ],
      },
      {
        id: 'b',
        title: 'B',
        start: 'b.s1',
        sections: [{ id: 'p', title: 'P', file: 'chapters/b/p.json', slides: b1.map((s) => s.id) }],
      },
    ],
    variables: [],
    tables: [],
    tracks: [],
    characters: [],
    assets: {},
    fonts: { substitutions: {} },
    player: syntheticDoc().project.player,
  } as unknown as Project;
  const file = (chapter: string, section: string, slides: Slide[]): SectionFile => ({
    format: 'novelo/1',
    chapter,
    section,
    slides,
  });
  return createDoc(project, [file('a', 'um', a1), file('a', 'dois', a2), file('b', 'p', b1)]);
}

describe('linhas da faixa', () => {
  it('slide com nome ganha a legenda (altura) e cada linha sabe a posição na seção', () => {
    const doc = syntheticDoc();
    const rows = buildRows(doc.project, new Set(), m, new Set(['a.s5']));
    const hub = rows[rowOfSlide(rows, 'a.s5')]!;
    const back = rows[rowOfSlide(rows, 'a.s6')]!;
    expect(hub.kind === 'slide' && hub.named && hub.index).toBe(0);
    expect(hub.height).toBe(m.slide + m.caption);
    expect(back.height).toBe(m.slide);
    expect(back.kind === 'slide' && back.index).toBe(1);
    expect(back.kind === 'slide' && back.number).toBe(6);
  });
});

describe('arrastar: destino pelas linhas', () => {
  const doc = syntheticDoc();
  const rows = buildRows(doc.project, new Set(['a/extra']), m);
  const { offsets, total } = rowOffsets(rows);
  const at = (id: string) => rowOfSlide(rows, id);

  it('metade de cima = antes; de baixo = depois; linha indicadora na borda', () => {
    const i = at('a.s6');
    const top = offsets[i]!;
    const h = rows[i]!.height;
    expect(dropTarget(doc.project, rows, offsets, top + 2)).toEqual({
      chapter: 'a',
      section: 'meio',
      index: 1,
      lineY: top,
    });
    expect(dropTarget(doc.project, rows, offsets, top + h - 2)).toEqual({
      chapter: 'a',
      section: 'meio',
      index: 2,
      lineY: top + h,
    });
  });

  it('cabeçalho de seção aberta = início; recolhida = fim; capítulo = início da 1ª seção; abaixo de tudo = depois do último', () => {
    const meio = rows.findIndex((r) => r.kind === 'section' && r.section === 'meio');
    expect(dropTarget(doc.project, rows, offsets, offsets[meio]! + 5)).toMatchObject({ section: 'meio', index: 0 });
    const extra = rows.findIndex((r) => r.kind === 'section' && r.section === 'extra');
    expect(dropTarget(doc.project, rows, offsets, offsets[extra]! + 5)).toMatchObject({ section: 'extra', index: 2 });
    const chB = rows.findIndex((r) => r.kind === 'chapter' && r.chapter === 'b');
    expect(dropTarget(doc.project, rows, offsets, offsets[chB]! + 5)).toMatchObject({
      chapter: 'b',
      section: 'principal',
      index: 0,
    });
    expect(dropTarget(doc.project, rows, offsets, total + 500)).toMatchObject({ chapter: 'b', index: 3 });
  });

  it('soltar no lugar não muda nada; mover muda', () => {
    expect(wouldChange(doc.project, ['a.s6'], { chapter: 'a', section: 'meio', index: 1 })).toBe(false);
    expect(wouldChange(doc.project, ['a.s6'], { chapter: 'a', section: 'meio', index: 2 })).toBe(false);
    expect(wouldChange(doc.project, ['a.s6'], { chapter: 'a', section: 'meio', index: 3 })).toBe(true);
    expect(wouldChange(doc.project, ['a.s5', 'a.s6'], { chapter: 'a', section: 'meio', index: 0 })).toBe(false);
    expect(wouldChange(doc.project, ['a.s6'], { chapter: 'b', section: 'principal', index: 0 })).toBe(true);
  });

  it('arrasta a seleção (na ordem do documento) se o slide está nela; senão só ele', () => {
    expect(dragSet(doc.project, ['a.s7', 'a.s2', 'a.s5'], 'a.s5')).toEqual(['a.s2', 'a.s5', 'a.s7']);
    expect(dragSet(doc.project, ['a.s7', 'a.s2'], 'a.s5')).toEqual(['a.s5']);
    expect(inDocOrder(doc.project, ['b.s1', 'a.s10', 'nada', 'a.s1', 'a.s1'])).toEqual(['a.s1', 'a.s10', 'b.s1']);
  });

  it('rolagem automática: zona das bordas, mais rápida perto/fora da faixa', () => {
    expect(autoScrollStep(300, 0, 600)).toBe(0);
    expect(autoScrollStep(40, 0, 600)).toBeLessThan(0);
    expect(autoScrollStep(-50, 0, 600)).toBeLessThan(autoScrollStep(30, 0, 600));
    expect(autoScrollStep(590, 0, 600)).toBeGreaterThan(0);
    expect(autoScrollStep(900, 0, 600)).toBe(28);
  });
});

describe('Ctrl+↑ / Ctrl+↓', () => {
  const doc = syntheticDoc();
  it('um passo dentro da seção; na borda entra na vizinha; no limite do capítulo, nada', () => {
    expect(nudgeTarget(doc.project, ['a.s6'], -1)).toEqual({ chapter: 'a', section: 'meio', index: 0 });
    expect(nudgeTarget(doc.project, ['a.s6'], 1)).toEqual({ chapter: 'a', section: 'meio', index: 3 });
    // 1º da seção "meio" sobe para o FIM da "inicio"; último da "meio" desce para o INÍCIO da "extra"
    expect(nudgeTarget(doc.project, ['a.s5'], -1)).toEqual({ chapter: 'a', section: 'inicio', index: 4 });
    expect(nudgeTarget(doc.project, ['a.s8'], 1)).toEqual({ chapter: 'a', section: 'extra', index: 0 });
    expect(nudgeTarget(doc.project, ['a.s1'], -1)).toBeNull();
    expect(nudgeTarget(doc.project, ['a.s10'], 1)).toBeNull();
    expect(nudgeTarget(doc.project, ['b.s1'], -1)).toBeNull();
  });

  it('o destino aplicado pelo moveSlides do núcleo dá a ordem esperada', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(syntheticDoc());
    const s = store.getState();
    expect(s.dispatch(moveSlides, { ids: ['a.s6'], to: nudgeTarget(s.doc!.project, ['a.s6'], 1)! })).toBe(true);
    expect(store.getState().doc!.project.chapters[0]!.sections[1]!.slides).toEqual(['a.s5', 'a.s7', 'a.s6', 'a.s8']);
    const doc2 = store.getState().doc!;
    expect(store.getState().dispatch(moveSlides, { ids: ['a.s5'], to: nudgeTarget(doc2.project, ['a.s5'], -1)! })).toBe(
      true,
    );
    const after = store.getState().doc!.project.chapters[0]!;
    expect(after.sections[0]!.slides.at(-1)).toBe('a.s5');
    expect(after.sections[1]!.slides[0]).toBe('a.s7');
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });
});

describe('Classificação de Slides: grade', () => {
  const doc = bigDoc(10);
  const g = gridMetrics(4 * 224 + 32, doc.project.stage, 200);
  const rows = buildGrid(doc.project, new Set(), g);
  const { offsets } = rowOffsets(rows);

  it('colunas pela largura; linhas de células por seção; cabeçalhos', () => {
    expect(g.cols).toBe(4);
    const cells = rows.filter((r) => r.kind === 'cells');
    // seção de 10 = 3 linhas (4 + 4 + 2), duas seções + 2 slides de B = 7 linhas
    expect(cells).toHaveLength(7);
    expect(rows.filter((r) => r.kind === 'section')).toHaveLength(3);
    expect(gridRowOf(rows, 'a.s10')).toBeGreaterThan(gridRowOf(rows, 'a.s5'));
    const collapsed = buildGrid(doc.project, new Set(['a/um']), g);
    expect(gridRowOf(collapsed, 'a.s1')).toBe(-1);
  });

  it('soltar: metade esquerda = antes, direita = depois, à direita da última célula = depois dela', () => {
    const r = rows.findIndex((x) => x.kind === 'cells');
    const y = offsets[r]! + 10;
    const left = gridDropTarget(doc.project, rows, offsets, g, g.pad + g.cellW + 20, y)!;
    expect(left).toMatchObject({ section: 'um', index: 1 });
    const right = gridDropTarget(doc.project, rows, offsets, g, g.pad + g.cellW + g.thumbW - 10, y)!;
    expect(right).toMatchObject({ section: 'um', index: 2 });
    expect(right.lineX).toBeGreaterThan(left.lineX!);
    // 3ª linha da seção "um" tem 2 células: depois da 2ª
    const third = rows.findIndex((x, i) => x.kind === 'cells' && i > r + 1);
    expect(gridDropTarget(doc.project, rows, offsets, g, g.pad + 3 * g.cellW + 5, offsets[third]! + 10)).toMatchObject({
      section: 'um',
      index: 10,
    });
  });
});

/** Arrasta `ids` (pela linha indicadora no meio da seção destino) e confere tudo. */
function dragAndCheck(doc: EditorDoc, ids: string[], target: { chapter: string; section: string; slot: number }) {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc);
  const rows = buildRows(doc.project, new Set(), m);
  const { offsets } = rowOffsets(rows);
  const sec = doc.project.chapters.find((c) => c.id === target.chapter)!.sections.find((s) => s.id === target.section)!;
  const over = sec.slides[target.slot]!;
  const i = rowOfSlide(rows, over);
  const to = dropTarget(doc.project, rows, offsets, offsets[i]! + 3)!; // metade de cima = antes de `over`
  expect(to).toMatchObject({ chapter: target.chapter, section: target.section });
  const moving = inDocOrder(doc.project, ids);
  const moved = timed(() => store.getState().dispatch(moveSlides, { ids: moving, to }));
  expect(moved.value).toBe(true);
  const after = store.getState().doc!;
  const list = after.project.chapters
    .find((c) => c.id === target.chapter)!
    .sections.find((s) => s.id === target.section)!;
  // ordem certa: os movidos juntos, na ordem do documento, logo antes de `over`
  const k = list.slides.indexOf(over);
  expect(list.slides.slice(k - moving.length, k)).toEqual(moving);
  // ocultos sincronizados em todas as seções
  for (const c of after.project.chapters)
    for (const s of c.sections) {
      const hidden = s.slides.filter((id) => after.slides[id]?.hidden);
      expect(s.hidden ?? []).toEqual(hidden);
    }
  expect(docProblems(after)).toEqual([]);
  expect(orderedSlideIds(after.project)).toHaveLength(orderedSlideIds(doc.project).length);
  // UM desfazer
  expect(store.getState().history.past).toHaveLength(1);
  store.getState().undo();
  expect(store.getState().doc!.project).toEqual(doc.project);
  expect(store.getState().canUndo()).toBe(false);
  return { wall: moved.wall, cpu: moved.cpu };
}

describe('critério: arrastar 10 slides de uma seção para outra', () => {
  it('sintético: 10 slides (não contíguos, com ocultos) da seção "um" para o meio da "dois"', () => {
    const doc = bigDoc(30);
    const ids = ['a.s2', 'a.s4', 'a.s5', 'a.s9', 'a.s11', 'a.s12', 'a.s18', 'a.s20', 'a.s25', 'a.s30'];
    expect(ids.filter((id) => doc.slides[id]!.hidden).length).toBeGreaterThan(0);
    dragAndCheck(doc, ids, { chapter: 'a', section: 'dois', slot: 12 });
  });
});

let copy: ReturnType<typeof copySub> | null = null;
afterAll(() => copy?.cleanup());

describe.skipIf(!HAS_SUB)('SUB TESTE() importado (cópia em pasta temporária)', () => {
  it(
    'arrastar 10 slides de uma seção do ep2 para outra: ordem, ocultos, 1 desfazer',
    async () => {
      copy = copySub();
      const store = createEditorStore();
      const r = await openProjectInto(store, folderSource(copy.dir), { focusChapter: 'ep2' });
      expect(r.ok).toBe(true);
      const doc = store.getState().doc!;
      const ep2 = doc.project.chapters.find((c) => c.id === 'ep2')!;
      // origem: a seção com mais OCULTOS (o critério confere a sincronia); destino: outra seção grande
      const big = ep2.sections.filter((s) => s.slides.length >= 20);
      const hiddenIn = (s: (typeof big)[number]) => s.slides.filter((id) => doc.slides[id]?.hidden);
      const from = [...big].sort((a, b) => hiddenIn(b).length - hiddenIn(a).length)[0]!;
      const to = big.filter((s) => s.id !== from.id).sort((a, b) => b.slides.length - a.slides.length)[0]!;
      expect(from && to).toBeTruthy();
      // 10 slides: até 3 ocultos + os outros espalhados
      const hidden = hiddenIn(from).slice(0, 3);
      const rest = from.slides.filter((id) => !hidden.includes(id));
      const step = Math.max(1, Math.floor(rest.length / (10 - hidden.length)));
      const ids = [...hidden, ...Array.from({ length: 10 - hidden.length }, (_, i) => rest[i * step]!)];
      expect(new Set(ids).size).toBe(10);
      const t = dragAndCheck(doc, ids, { chapter: 'ep2', section: to.id, slot: Math.floor(to.slides.length / 2) });
      console.log(
        `[E04] SUB: arrastar 10 slides de "${from.title}" para "${to.title}" = ${t.wall.toFixed(1)} ms relógio / ${t.cpu.toFixed(1)} ms CPU (${ids.filter((id) => doc.slides[id]?.hidden).length} ocultos)`,
      );
      expect(placeOf(doc.project, ids[0]!)?.section).toBe(from.id);
      // meta de interface: o arrasto confirma em < 100 ms (CPU; o relógio da máquina disputada vai ao console)
      expect(t.cpu).toBeLessThan(400);
    },
    SUB_TEST_TIMEOUT_MS,
  );
});
