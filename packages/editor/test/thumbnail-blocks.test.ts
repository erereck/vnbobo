// @vitest-environment node
/**
 * BLOCOS DE FALAS da faixa (V09 — docs/PLANO_F5.md, V09) — o modelo PURO (`src/thumbnails/blocks/model.ts`) e o
 * estado de visão (`state.ts`), sobre a fixture SINTÉTICA `vn` do formato, o gerador do V02 (`syntheticLines`) e o
 * gerador com semente daqui (`thumbnail-blocks-support.ts`), conferidos contra um GABARITO independente:
 *
 * - blocos = a regra do PLANO: trecho contíguo de uma cena (a base + os dependentes; NVL/chat = a página), ≥ 2 slides,
 *   nunca atravessando seções; 2ª conversa da mesma base = outro bloco; cenas coladas = blocos separados, menos a
 *   junção da COMPACTAÇÃO (slides seguidos do mesmo arquivo importado, mesmo fundo);
 * - selos "vinculada a N" / "base de N" e os de cadeia quebrada;
 * - família do realce, título (1ª fala na ordem, "???" inclusive; Fala v0 pela caixa marcada), números e contagem
 *   (a caixa da Fala v0 conta como fala);
 * - recolher = UMA linha `custom` no lugar das linhas do bloco (soltar antes/depois, seguir o ativo), mesma lista
 *   sem nada recolhido; onde cada bloco está desenhado;
 * - estado de visão POR SLIDE lembrado por projeto (preferência do navegador protegida): acompanha o bloco ao soltar,
 *   excluir a base e desfazer; ↓/↑ passam pelo bloco recolhido como um item; excluir um bloco recolhido avisa;
 * - PROPRIEDADE (200 projetos sorteados) e custo num projeto de 1.000 falas.
 */
import { performance } from 'node:perf_hooks';
import type { Slide, SlideId } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { CommandError, runCommand } from '../src/doc/command.ts';
import { deleteSlides, moveSlides } from '../src/doc/commands/slides.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import {
  BLOCKS_LAYER,
  blockChip,
  blockCount,
  blockLines,
  blockNumbers,
  blockOfRow,
  blockRowHeight,
  blocksOf,
  blockSpans,
  blockTitle,
  collapsedKeys,
  collapseRows,
  continuesScene,
  familyOf,
  hasLinkedSlides,
  isBlockCollapsed,
  linkBadge,
  visibleBlockSpans,
} from '../src/thumbnails/blocks/model.ts';
import {
  BLOCKS_EXT,
  collapsedBlocks,
  collapsedList,
  expandAllBlocks,
  setBlocksCollapsed,
} from '../src/thumbnails/blocks/state.ts';
import { dropTarget } from '../src/thumbnails/drag.ts';
import { buildRows, rowMetrics, rowOfSlide, rowOffsets, type ThumbRow } from '../src/thumbnails/virtual.ts';
import { f5Problems, syntheticLines, vnDoc, vnProject } from './doc-link-support.ts';
import { fixtureDoc, seqUlid } from './support.ts';
import { generateProject, goldBlocks } from './thumbnail-blocks-support.ts';

const M = rowMetrics(176, { w: 960, h: 540 });
const rowsOf = (doc: EditorDoc, collapsedSections: string[] = []): ThumbRow[] =>
  buildRows(doc.project, new Set(collapsedSections), M);
const ids = (doc: EditorDoc): string[][] => blocksOf(doc).blocks.map((b) => [...b.slides]);

/** Documento com os slides trocados (por ID; `undefined` TIRA a chave). */
function withSlides(doc: EditorDoc, change: Record<SlideId, Record<string, unknown>>): EditorDoc {
  const slides = { ...doc.slides };
  for (const [id, patch] of Object.entries(change)) {
    const next: Record<string, unknown> = { ...(slides[id] as Slide) };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    slides[id] = next as unknown as Slide;
  }
  return { ...doc, slides };
}

describe('blocos de falas: quais são', () => {
  it('fixture vn: a cena ADV (base + falas + passo + balão), a 1ª página NVL e o chat; a página de 1 fala fica sozinha', () => {
    const doc = vnDoc();
    expect(hasLinkedSlides(doc)).toBe(true);
    const index = blocksOf(doc);
    expect(ids(doc)).toEqual([
      ['cena.s1', 'cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'],
      ['cena.s7', 'cena.s8'],
      ['cena.s10', 'cena.s11'],
    ]);
    const [adv, nvl, chat] = index.blocks;
    expect(adv).toMatchObject({
      key: 'cena.s1',
      root: 'cena.s1',
      chapter: 'cena',
      section: 'main',
      index: 0,
      page: false,
    });
    // s4 é um passo de movimento (sem fala)
    expect(blockLines(doc, adv!)).toBe(5);
    expect(blockCount(doc, adv!)).toBe('5 falas e 1 slide sem fala');
    expect(blockChip(doc, adv!)).toBe('6 slides · 5 falas');
    expect(nvl).toMatchObject({ key: 'cena.s7', index: 6, page: true });
    expect(chat).toMatchObject({ key: 'cena.s10', index: 9, page: true });
    expect([blockLines(doc, nvl!), blockLines(doc, chat!)]).toEqual([2, 2]);
    expect(blockChip(doc, nvl!)).toBe('2 falas');
    expect(adv!.scenes).toEqual(['cena.s1']);
    // s9 começa página nova (`clear`) e é a única dela: sem bloco, só o selo
    expect(index.bySlide.has('cena.s9')).toBe(false);
    expect(index.bySlide.has('cena.s12')).toBe(false);
    expect(index.byHead.get('cena.s7')).toBe(nvl);
    expect(index.bySlide.get('cena.s5')).toBe(adv);
    // memoizado pela versão dos slides (mesma referência)
    expect(blocksOf(doc)).toBe(index);
  });

  it('projeto sem slide vinculado (a fixture minimal, os jogos importados): nenhum bloco, nenhum selo', () => {
    const doc = fixtureDoc();
    expect(hasLinkedSlides(doc)).toBe(false);
    expect(blocksOf(doc).blocks).toEqual([]);
    for (const id of orderedSlideIds(doc.project)) expect(linkBadge(doc, id)).toBeNull();
    const rows = rowsOf(doc);
    expect(collapseRows(rows, blocksOf(doc), new Set(['demo.s256']), M)).toBe(rows);
  });

  it('cenas ADV e NVL sintéticas; a 2ª conversa da mesma base, depois de um corte, é OUTRO bloco (sem a base)', () => {
    const doc = syntheticLines({
      scenes: [{ lines: 12 }, { lines: 10, kind: 'nvl' }, { lines: 4, kind: 'chat' }],
      secondTalk: 3,
    });
    const blocks = blocksOf(doc).blocks;
    expect(blocks.map((b) => [b.key, b.slides.length, b.root, b.page])).toEqual([
      ['c.s1', 12, 'c.s1', false],
      ['c.s13', 10, 'c.s13', true],
      ['c.s23', 4, 'c.s23', true],
      // corte c.s27; a 2ª conversa (c.s28–c.s30) herda de c.s1
      ['c.s28', 3, 'c.s1', false],
    ]);
    expect(blocks[3]!.index).toBe(27);
  });

  it('cenas coladas = um bloco por CENA (a regra do PLANO), mesmo no mesmo fundo e layout (cenas escritas no editor)', () => {
    // as 4 bases de syntheticLines têm o MESMO fundo e o mesmo layout ADV: escritas no editor, sem `origin`
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 2, kind: 'nvl' }, { lines: 3 }] });
    expect(blocksOf(doc).blocks.map((b) => [b.key, b.slides.length, b.scenes, b.page])).toEqual([
      ['c.s1', 3, ['c.s1'], false],
      ['c.s4', 4, ['c.s4'], false],
      ['c.s8', 2, ['c.s8'], true],
      ['c.s10', 3, ['c.s10'], false],
    ]);
    expect(blocksOf(doc).blocks.map((b) => b.slides)).toEqual(goldBlocks(doc).map((g) => g.slides));
    expect(goldBlocks(doc, 'never').map((g) => g.slides)).toEqual(goldBlocks(doc).map((g) => g.slides));
    expect(continuesScene(doc, 'c.s3', 'c.s4')).toBe(false);
    expect(linkBadge(doc, 'c.s4')?.label).toBe('base de 3');
  });

  it('a junção da COMPACTAÇÃO: slides SEGUIDOS do mesmo arquivo importado no MESMO fundo = a mesma cena; buraco, outro arquivo, outro fundo ou NVL = outro bloco', () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 2, kind: 'nvl' }, { lines: 3 }] });
    const ids = orderedSlideIds(doc0.project);
    const origin = (shift: (i: number) => number, file = 'jogo.pptm') =>
      Object.fromEntries(ids.map((id, i) => [id, { origin: { file, index: shift(i) + 1, sldId: 256 + i } }]));
    // importado, seguidos: as duas cenas ADV coladas viram UM bloco; o NVL nunca se junta
    const imported = withSlides(
      doc0,
      origin((i) => i),
    );
    expect(continuesScene(imported, 'c.s3', 'c.s4')).toBe(true);
    expect(blocksOf(imported).blocks.map((b) => [b.key, b.slides.length, b.scenes, b.page])).toEqual([
      ['c.s1', 7, ['c.s1', 'c.s4'], false],
      ['c.s8', 2, ['c.s8'], true],
      ['c.s10', 3, ['c.s10'], false],
    ]);
    expect(blocksOf(imported).blocks.map((b) => [b.slides, b.scenes])).toEqual(
      goldBlocks(imported).map((g) => [g.slides, g.scenes]),
    );
    // a regra pura do plano dá um bloco por cena; a "conversa" da 1ª entrega juntava tudo que é ADV
    expect(goldBlocks(imported, 'never')).toHaveLength(4);
    expect(goldBlocks(imported, 'always')).toHaveLength(3);
    // um buraco na numeração entre as duas cenas (um slide do original saiu): separadas
    const gap = withSlides(
      doc0,
      origin((i) => (i >= 3 ? i + 1 : i)),
    );
    expect(blocksOf(gap).blocks.map((b) => b.key)).toEqual(['c.s1', 'c.s4', 'c.s8', 'c.s10']);
    // outro arquivo de origem: separadas
    const other = withSlides(imported, { 'c.s4': { origin: { file: 'outro.pptm', index: 4, sldId: 259 } } });
    expect(blocksOf(other).blocks.map((b) => b.key)).toEqual(['c.s1', 'c.s4', 'c.s8', 'c.s10']);
    // outro FUNDO (cor do slide, ou uma imagem de tela cheia por baixo): separadas
    const color = withSlides(imported, { 'c.s4': { background: { type: 'solid', color: '#112233' } } });
    expect(blocksOf(color).blocks.map((b) => b.key)).toEqual(['c.s1', 'c.s4', 'c.s8', 'c.s10']);
    const photo = withSlides(imported, {
      'c.s4': {
        objects: [
          {
            id: 'c.s4/fundo',
            name: 'Fundo',
            kind: 'image',
            x: 0,
            y: 0,
            w: 960,
            h: 540,
            image: { asset: Object.keys(doc0.project.assets)[0]! },
          },
          ...doc0.slides['c.s4']!.objects,
        ],
      },
    });
    expect(blocksOf(photo).blocks.map((b) => b.key)).toEqual(['c.s1', 'c.s4', 'c.s8', 'c.s10']);
    for (const d of [gap, other, color, photo]) {
      expect(blocksOf(d).blocks.map((b) => b.slides)).toEqual(goldBlocks(d).map((g) => g.slides));
    }
  });

  it('NVL: uma fala com página nova (`clear`) começa OUTRO bloco (a página); trocar de layout no meio da cadeia também', () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 10, kind: 'nvl' }] });
    const doc = withSlides(doc0, { 'c.s6': { line: { speaker: 'ana', runs: [{ text: 'página 2' }], clear: true } } });
    expect(blocksOf(doc).blocks.map((b) => [b.key, b.slides.length, b.page])).toEqual([
      ['c.s1', 5, true],
      ['c.s6', 5, true],
    ]);
    // `clear` numa cena ADV não é página (o resolvedor ignora): um bloco só
    const adv = withSlides(syntheticLines({ scenes: [{ lines: 6 }] }), {
      'c.s3': { line: { speaker: 'ana', runs: [{ text: 'x' }], clear: true } },
    });
    expect(ids(adv)).toEqual([['c.s1', 'c.s2', 'c.s3', 'c.s4', 'c.s5', 'c.s6']]);
    // NVL → chat no meio da cadeia: a página recomeça (FORMATO §5.3.3 "enquanto o layout é o mesmo")
    const swap = withSlides(doc0, { 'c.s4': { layout: 'chat' } });
    expect(blocksOf(swap).blocks.map((b) => [b.key, b.slides.length, b.page])).toEqual([
      ['c.s1', 3, true],
      ['c.s4', 7, true],
    ]);
    expect(blocksOf(swap).blocks.map((b) => b.slides)).toEqual(goldBlocks(swap).map((g) => g.slides));
  });

  it('blocos nunca atravessam seções; uma fala com a base noutra seção forma o bloco dela ali', () => {
    const { project, sections } = vnProject();
    const file = sections[0]!;
    // corta a cena ADV ao meio: s1–s3 numa seção, s4–s6 noutra
    const a = { ...file, section: 'a', slides: file.slides.slice(0, 3) };
    const b = { ...file, section: 'b', slides: file.slides.slice(3) };
    const chapter = project.chapters[0]!;
    const p = {
      ...project,
      chapters: [
        {
          ...chapter,
          sections: [
            { id: 'a', title: 'A', file: 'chapters/cena/a.json', slides: a.slides.map((s) => s.id) },
            { id: 'b', title: 'B', file: 'chapters/cena/b.json', slides: b.slides.map((s) => s.id) },
          ],
        },
      ],
    };
    const doc = createDoc(p, [a, b]);
    expect(blocksOf(doc).blocks.map((x) => [x.section, ...x.slides])).toEqual([
      ['a', 'cena.s1', 'cena.s2', 'cena.s3'],
      ['b', 'cena.s4', 'cena.s5', 'cena.s6'],
      ['b', 'cena.s7', 'cena.s8'],
      ['b', 'cena.s10', 'cena.s11'],
    ]);
    // a cena do 2º bloco continua sendo a base da outra seção
    expect(blocksOf(doc).blocks[1]!.root).toBe('cena.s1');
  });
});

describe('selos, família, título', () => {
  it('"vinculada a N" (o slide de onde herda) e "base de N" (todos os que herdam dela)', () => {
    const doc = vnDoc();
    expect(linkBadge(doc, 'cena.s1')).toMatchObject({ label: 'base de 5', tone: 'brand' });
    expect(linkBadge(doc, 'cena.s2')).toMatchObject({ label: 'vinculada a 1', tone: 'neutral' });
    // o passo de movimento herda da base e é a base da fala seguinte
    const step = linkBadge(doc, 'cena.s4')!;
    expect(step.label).toBe('vinculada a 1');
    expect(step.tip).toContain('Também é a base de 1 slide vinculado');
    expect(linkBadge(doc, 'cena.s5')?.label).toBe('vinculada a 4');
    // NVL: a 1ª fala é base de toda a página (cadeia)
    expect(linkBadge(doc, 'cena.s7')?.label).toBe('base de 2');
    expect(linkBadge(doc, 'cena.s9')?.label).toBe('vinculada a 8');
    expect(linkBadge(doc, 'cena.s12')).toBeNull();
  });

  it('base noutro capítulo: "vinculada a <capítulo> · N"; base que não existe = aviso; ainda carregando = neutro', () => {
    const { project, sections } = vnProject();
    const file = sections[0]!;
    const chapter = project.chapters[0]!;
    const other = {
      format: 'novelo/1' as const,
      chapter: 'outro',
      section: 'main',
      slides: [
        {
          id: 'outro.s1',
          hidden: false,
          inherits: { from: 'cena.s1' },
          background: { type: 'none' as const },
          objects: [],
          advance: { onClick: false },
        },
        {
          id: 'outro.s2',
          hidden: false,
          inherits: { from: 'sumiu.s9' },
          background: { type: 'none' as const },
          objects: [],
          advance: { onClick: false },
        },
      ] as Slide[],
    };
    const p = {
      ...project,
      chapters: [
        chapter,
        {
          ...chapter,
          id: 'outro',
          title: 'Outro',
          start: 'outro.s1',
          sections: [{ id: 'main', title: 'M', file: 'chapters/outro/main.json', slides: ['outro.s1', 'outro.s2'] }],
        },
      ],
    };
    const full = createDoc(p, [file, other]);
    expect(linkBadge(full, 'outro.s1')?.label).toBe(`vinculada a ${chapter.title} · 1`);
    expect(linkBadge(full, 'outro.s2')).toMatchObject({ label: 'vinculada a ?', tone: 'warning' });
    // a seção da base ainda não carregou
    const partial = createDoc(p, [other]);
    expect(linkBadge(partial, 'outro.s1')).toMatchObject({ label: 'vinculada', tone: 'neutral' });
  });

  it('família do realce: a cena inteira, de qualquer membro; a base direta do selecionado', () => {
    const doc = vnDoc();
    const f = familyOf(doc, 'cena.s3')!;
    expect(f.root).toBe('cena.s1');
    expect(f.base).toBe('cena.s1');
    expect([...f.members].sort()).toEqual(['cena.s1', 'cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6']);
    expect(familyOf(doc, 'cena.s5')!.base).toBe('cena.s4');
    expect(familyOf(doc, 'cena.s1')!.base).toBeNull();
    expect(familyOf(doc, 'cena.s12')).toBeNull();
    expect(familyOf(doc, null)).toBeNull();
    // memoizado por cena
    expect(familyOf(doc, 'cena.s2')!.members).toBe(f.members);
  });

  it('título = a 1ª fala ("Nome: fala", o "???" inclusive); Fala v0 pela caixa marcada; números e contagem', () => {
    const doc = vnDoc();
    const [adv, nvl] = blocksOf(doc).blocks;
    const first = doc.slides['cena.s1']!.line!.runs.map((r) => r.text).join('');
    const name = doc.project.characters.find((c) => c.id === doc.slides['cena.s1']!.line!.speaker)!.name;
    expect(blockTitle(doc, adv!)).toBe(`${name}: ${first}`.replace(/\s+/g, ' ').trim());
    expect(blockNumbers(doc, adv!)).toEqual({ first: 1, last: 6 });
    expect(blockNumbers(doc, nvl!)).toEqual({ first: 7, last: 8 });
    // "???" (line.name) aparece no título
    const masked = withSlides(doc, { 'cena.s1': { line: { ...doc.slides['cena.s1']!.line!, name: '???' } } });
    expect(blockTitle(masked, blocksOf(masked).blocks[0]!)).toMatch(/^\?\?\?: /);
    // Fala v0: sem `line` — a caixa e a etiqueta marcadas (`text.role`) dão o título
    const v0 = withSlides(syntheticLines({ scenes: [{ lines: 3 }] }), {
      'c.s1': {
        line: undefined,
        layout: undefined,
        objects: [
          ...syntheticLines({ scenes: [{ lines: 3 }] }).slides['c.s1']!.objects,
          {
            id: 'c.s1/box',
            name: 'Caixa',
            kind: 'shape',
            x: 0,
            y: 400,
            w: 900,
            h: 100,
            geometry: { preset: 'rect' },
            fill: { type: 'none' },
            text: { role: 'dialogue', paragraphs: [{ runs: [{ text: 'Oi da caixa' }] }] },
          },
          {
            id: 'c.s1/tag',
            name: 'Nome',
            kind: 'shape',
            x: 0,
            y: 360,
            w: 200,
            h: 40,
            geometry: { preset: 'rect' },
            fill: { type: 'none' },
            text: { role: 'speaker', paragraphs: [{ runs: [{ text: 'Zé' }] }] },
          },
        ],
      },
      'c.s2': { line: undefined },
      'c.s3': { line: undefined },
    });
    const b = blocksOf(v0).blocks[0]!;
    expect(blockLines(v0, b)).toBe(3); // cena sem `line`: cada slide mostra a caixa da v0 com texto
    expect(blockTitle(v0, b)).toBe('Zé: Oi da caixa');
    expect(blockCount(v0, b)).toBe('3 falas');
    // MISTO (a compactação deixa a caixa como objeto quando a formatação não cabe em `LineRun`): o 1º slide com a
    // caixa da v0, os outros com `line` — o título é a 1ª fala NA ORDEM (a da caixa) e as duas fontes contam
    const mixed = withSlides(v0, {
      'c.s2': { line: { speaker: 'ana', runs: [{ text: 'Depois' }] } },
      'c.s3': { line: { speaker: 'beto', runs: [{ text: 'Por fim' }] } },
    });
    const mb = blocksOf(mixed).blocks[0]!;
    expect(blockTitle(mixed, mb)).toBe('Zé: Oi da caixa');
    expect(blockCount(mixed, mb)).toBe('3 falas');
    // um passo sem fala NUM layout: a vaga oculta (com o texto modelo) não conta como fala
    const step = withSlides(syntheticLines({ scenes: [{ lines: 4 }] }), { 'c.s3': { line: undefined } });
    const sb = blocksOf(step).blocks[0]!;
    expect(blockCount(step, sb)).toBe('3 falas e 1 slide sem fala');
    expect(blockChip(step, sb)).toBe('4 slides · 3 falas');
  });
});

describe('recolher: linhas da faixa', () => {
  it('um bloco recolhido = UMA linha custom no lugar das linhas dele; o resto igual; nada recolhido = a MESMA lista', () => {
    const doc = vnDoc();
    const index = blocksOf(doc);
    const rows = rowsOf(doc);
    expect(collapseRows(rows, index, new Set(), M)).toBe(rows);
    const out = collapseRows(rows, index, new Set(['cena.s1', 'cena.s10']), M);
    expect(out.length).toBe(rows.length - 5 - 1);
    const custom = out.filter((r) => r.kind === 'custom');
    expect(custom.map((r) => [r.key, blockOfRow(r)?.key, r.kind === 'custom' && r.slides.length])).toEqual([
      ['block:cena.s1', 'cena.s1', 6],
      ['block:cena.s10', 'cena.s10', 2],
    ]);
    const row = custom[0]!;
    expect(row).toMatchObject({
      layer: BLOCKS_LAYER,
      chapter: 'cena',
      section: 'main',
      index: 0,
      height: blockRowHeight(M),
    });
    // o ativo dentro do bloco = a linha do bloco; soltar: metade de cima = antes do bloco, de baixo = depois
    const at = rowOfSlide(out, 'cena.s4');
    expect(out[at]).toBe(row);
    const { offsets } = rowOffsets(out);
    const top = offsets[at]!;
    expect(dropTarget(doc.project, out, offsets, top + 2)).toMatchObject({ section: 'main', index: 0 });
    expect(dropTarget(doc.project, out, offsets, top + row.height - 2)).toMatchObject({ section: 'main', index: 6 });
    // seção recolhida: nada a trocar
    const folded = rowsOf(doc, ['cena/main']);
    expect(collapseRows(folded, index, new Set(['cena.s1']), M)).toBe(folded);
  });

  it('onde cada bloco está desenhado: aberto = as linhas dos slides; recolhido = a linha dele; a janela por busca binária', () => {
    const doc = vnDoc();
    const index = blocksOf(doc);
    const open = rowsOf(doc);
    const { offsets } = rowOffsets(open);
    const spans = blockSpans(open, offsets, index);
    expect(spans.map((s) => [s.block.key, s.collapsed, s.last - s.first + 1])).toEqual([
      ['cena.s1', false, 6],
      ['cena.s7', false, 2],
      ['cena.s10', false, 2],
    ]);
    const s0 = spans[0]!;
    expect(s0.top).toBe(offsets[s0.first]);
    expect(s0.bottom).toBe(offsets[s0.last]! + open[s0.last]!.height);
    const folded = collapseRows(open, index, new Set(['cena.s7']), M);
    const o2 = rowOffsets(folded).offsets;
    const s2 = blockSpans(folded, o2, index);
    expect(s2.map((s) => [s.block.key, s.collapsed, s.first === s.last])).toEqual([
      ['cena.s1', false, false],
      ['cena.s7', true, true],
      ['cena.s10', false, false],
    ]);
    expect(visibleBlockSpans(s2, s2[1]!.top + 1, s2[1]!.bottom - 1).map((s) => s.block.key)).toEqual(['cena.s7']);
    expect(visibleBlockSpans(s2, 0, 1e9)).toHaveLength(3);
    expect(visibleBlockSpans(s2, 1e9, 2e9)).toEqual([]);
  });

  it('arrastar um bloco recolhido = mover os slides dele (1 comando); o palco de cada um igual; o bloco continua um', () => {
    const doc = syntheticLines({ scenes: [{ lines: 5 }, { lines: 4, kind: 'chat' }] });
    const b = blocksOf(doc).blocks[0]!;
    const res = runCommand(
      doc,
      moveSlides,
      { ids: [...b.slides], to: { chapter: 'c', section: 'main', index: 9 } },
      { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 1 },
    );
    const after = res.doc;
    expect(orderedSlideIds(after.project)).toEqual([
      'c.s6',
      'c.s7',
      'c.s8',
      'c.s9',
      'c.s1',
      'c.s2',
      'c.s3',
      'c.s4',
      'c.s5',
    ]);
    expect(blocksOf(after).blocks.map((x) => [x.key, x.slides.length, x.index])).toEqual([
      ['c.s6', 4, 0],
      ['c.s1', 5, 4],
    ]);
    // a herança é por ID: o palco resolvido de cada slide não muda
    for (const id of orderedSlideIds(doc.project)) {
      expect(JSON.stringify(viewSlide(after, id)), id).toBe(JSON.stringify(viewSlide(doc, id)));
    }
  });
});

describe('arrastar cada bloco (o que a faixa despacha: `moveSlides` com os slides do bloco)', () => {
  it('60 projetos sorteados: cada bloco levado para o fim da seção — 1 comando aplicado (válido, íntegro, família resolvível) ou recusado com o porquê; aplicado, o bloco chega inteiro e junto', () => {
    let applied = 0;
    let refused = 0;
    let pages = 0;
    const reasons = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const { doc } = generateProject(seed);
      for (const b of blocksOf(doc).blocks) {
        const sec = doc.project.chapters.find((c) => c.id === b.chapter)!.sections.find((s) => s.id === b.section)!;
        if (b.index + b.slides.length === sec.slides.length) continue; // já está no fim
        let res;
        try {
          res = runCommand(
            doc,
            moveSlides,
            { ids: [...b.slides], to: { chapter: b.chapter, section: b.section, index: sec.slides.length } },
            { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 1 },
          );
        } catch (e) {
          // recusa do comando (V02: mover uma página NVL/chat que é base de outra família, objetos próprios que as
          // seguintes herdam…) — com mensagem em pt-BR
          expect(e, `semente ${seed} ${b.key}`).toBeInstanceOf(CommandError);
          reasons.add(
            String((e as Error).message)
              .replace(/[\w.]*\.s\d+/g, '…')
              .slice(0, 100),
          );
          refused++;
          continue;
        }
        applied++;
        if (b.page) pages++;
        expect(f5Problems(res.doc), `semente ${seed} ${b.key}`).toEqual([]);
        const after = res.doc.project.chapters
          .find((c) => c.id === b.chapter)!
          .sections.find((s) => s.id === b.section)!;
        expect(after.slides.slice(-b.slides.length)).toEqual(b.slides);
      }
    }
    console.log(
      `V09 arrastar blocos sorteados: ${applied} aplicados (${pages} páginas NVL/chat), ${refused} recusados: ${[...reasons].join(' | ')}`,
    );
    expect(applied).toBeGreaterThan(100);
    expect(pages).toBeGreaterThan(5);
    // (W13, L01: 29 s sozinho; com o portão inteiro e os outros agentes passou dos 60 s — prazo próprio)
  }, 180_000);
});

describe('estado de visão (recolhidos) lembrado por projeto', () => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  afterEach(() => {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  function fakeStorage(): Map<string, string> {
    const map = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
      },
    });
    return map;
  }

  it('recolher/abrir (por SLIDE), a lista na visão e na preferência; outro projeto aberto lê a lembrada dele', () => {
    const map = fakeStorage();
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = vnDoc();
    store.getState().open(doc, doc.project.id);
    const view = () => store.getState().view;
    const [adv, nvl, chat] = blocksOf(doc).blocks;
    expect(collapsedBlocks(view(), doc.project.id).size).toBe(0);
    expect(setBlocksCollapsed(store, [adv!, chat!], true)).toBe(true);
    expect(setBlocksCollapsed(store, [adv!], true)).toBe(false); // já estava
    const set = collapsedBlocks(view(), doc.project.id);
    expect([...set]).toEqual([...adv!.slides, ...chat!.slides]);
    expect(collapsedBlocks(view(), doc.project.id)).toBe(set); // estável
    expect([...collapsedKeys(blocksOf(doc), set)]).toEqual(['cena.s1', 'cena.s10']);
    expect(collapsedKeys(blocksOf(doc), set)).toBe(collapsedKeys(blocksOf(doc), set));
    expect(isBlockCollapsed(nvl!, set)).toBe(false);
    expect(view().ext[BLOCKS_EXT]).toEqual({ project: doc.project.id, collapsed: [...adv!.slides, ...chat!.slides] });
    expect(JSON.parse(map.get(`novelo.editor.blocks:${doc.project.id}`)!)).toEqual([...adv!.slides, ...chat!.slides]);
    expect(setBlocksCollapsed(store, [adv!], false)).toBe(true);
    expect(collapsedList(view(), doc.project.id)).toEqual(chat!.slides);
    // uma lista lembrada antiga (só as cabeças) continua valendo
    expect(isBlockCollapsed(adv!, new Set(['cena.s1']))).toBe(true);
    // outro editor (sessão nova) abre o mesmo projeto: a lista lembrada
    const store2 = createEditorStore({ newUlid: seqUlid() });
    store2.getState().open(doc, doc.project.id);
    expect([...collapsedBlocks(store2.getState().view, doc.project.id)]).toEqual(chat!.slides);
    expect(expandAllBlocks(store)).toBe(true);
    expect(collapsedBlocks(view(), doc.project.id).size).toBe(0);
    expect(map.has(`novelo.editor.blocks:${doc.project.id}`)).toBe(false);
    expect(expandAllBlocks(store)).toBe(false);
  });

  it('preferência do navegador indisponível (janela privada, bloqueio): vale só na sessão, sem erro', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('bloqueado');
      },
    });
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = vnDoc();
    store.getState().open(doc, doc.project.id);
    expect(collapsedBlocks(store.getState().view, doc.project.id).size).toBe(0);
    const adv = blocksOf(doc).blocks[0]!;
    expect(setBlocksCollapsed(store, [adv], true)).toBe(true);
    expect([...collapsedBlocks(store.getState().view, doc.project.id)]).toEqual(adv.slides);
  });
});

describe('o estado recolhido ACOMPANHA o bloco; teclado e exclusão com bloco recolhido', () => {
  /** Projeto importado (com `origin` seguidos): duas cenas ADV no mesmo fundo = um bloco; uma no fundo de outra cor. */
  function importedDoc(): EditorDoc {
    const doc0 = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 3 }, { lines: 2, kind: 'nvl' }] });
    const ids = orderedSlideIds(doc0.project);
    return withSlides(doc0, {
      ...Object.fromEntries(ids.map((id, i) => [id, { origin: { file: 'jogo.pptm', index: i + 1, sldId: 256 + i } }])),
      // a 3ª cena noutro lugar (outro fundo): bloco próprio
      'c.s8': {
        origin: { file: 'jogo.pptm', index: 8, sldId: 263 },
        background: { type: 'solid', color: '#112233' },
      },
    });
  }

  it('soltar um bloco recolhido colado noutro (a junção da compactação) leva o estado; desfazer devolve os dois como eram', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = importedDoc();
    store.getState().open(doc, doc.project.id);
    const project = doc.project.id;
    const [joined, third] = blocksOf(doc).blocks;
    expect([joined!.key, joined!.slides.length, third!.key, third!.slides.length]).toEqual(['c.s1', 7, 'c.s8', 3]);
    // recolhe a 3ª cena e a solta no começo (antes da 1ª): o bloco recolhido é outro (cabeça c.s8), recolhido
    setBlocksCollapsed(store, [third!], true);
    const moved = store.getState().dispatch(moveSlides, {
      ids: [...third!.slides],
      to: { chapter: 'c', section: 'main', index: 0 },
    });
    expect(moved).toBe(true);
    const keysNow = (): string[] => [
      ...collapsedKeys(blocksOf(store.getState().doc!), collapsedBlocks(store.getState().view, project)),
    ];
    expect(keysNow()).toEqual(['c.s8']);
    // desfazer: tudo como era (a 3ª cena recolhida no lugar dela, as duas primeiras abertas)
    store.getState().undo();
    expect(keysNow()).toEqual(['c.s8']);
    // excluir a BASE do bloco recolhido (V02: o herdeiro é promovido e vira a cabeça): continua recolhido
    expect(store.getState().dispatch(deleteSlides, { ids: ['c.s8'] })).toBe(true);
    expect(blocksOf(store.getState().doc!).byHead.get('c.s9')?.slides).toEqual(['c.s9', 'c.s10']);
    expect(keysNow()).toEqual(['c.s9']);
    store.getState().undo();
    expect(keysNow()).toEqual(['c.s8']);
    // soltar a cena recolhida DENTRO do trecho de outra (junção): o bloco resultante continua recolhido (o estado
    // vai junto em vez de sumir com a chave do 1º slide)
    const merged = withSlides(doc, {
      'c.s8': { background: { type: 'solid', color: '#335577' } },
    });
    const mergedBlocks = blocksOf(merged).blocks;
    expect(mergedBlocks.map((b) => [b.key, b.slides.length])).toEqual([
      ['c.s1', 10],
      ['c.s11', 2],
    ]);
    expect([...collapsedKeys(blocksOf(merged), new Set(third!.slides))]).toEqual(['c.s1']);
  });

  it('↓/↑ passam pelo bloco recolhido como UM item (seleciona o bloco, ativo = o último); sem bloco recolhido, a tecla de sempre', async () => {
    const { blockStep } = await import('../src/commands-ui/blocks.commands.ts');
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 3 }] });
    store.getState().open(doc, doc.project.id);
    const env = { store } as unknown as Parameters<typeof blockStep>[0];
    const [a, b] = blocksOf(doc).blocks;
    store.getState().select({ slide: 'c.s3', slides: ['c.s3'] });
    expect(blockStep(env, 1)).toBeNull(); // nada recolhido: nav.down
    setBlocksCollapsed(store, [b!], true);
    // do último slide de A, ↓ entra no bloco B recolhido
    expect(blockStep(env, 1)).toEqual({ block: b });
    store.getState().select({ slide: 'c.s7', slides: [...b!.slides] });
    // dentro de B: ↓ sai para o 1º slide depois dele; ↑ para o último slide antes dele
    expect(blockStep(env, 1)).toEqual({ slide: 'c.s8' });
    expect(blockStep(env, -1)).toEqual({ slide: 'c.s3' });
    // de fora, ↑ a partir do slide logo abaixo de B entra em B
    store.getState().select({ slide: 'c.s8', slides: ['c.s8'] });
    expect(blockStep(env, -1)).toEqual({ block: b });
    // longe de B: a tecla de sempre
    store.getState().select({ slide: 'c.s9', slides: ['c.s9'] });
    expect(blockStep(env, 1)).toBeNull();
    expect(a!.slides).toEqual(['c.s1', 'c.s2', 'c.s3']);
    // bloco recolhido no FIM do projeto: ↓ fica nele
    setBlocksCollapsed(store, [blocksOf(doc).blocks[2]!], true);
    store.getState().select({ slide: 'c.s10', slides: ['c.s8', 'c.s9', 'c.s10'] });
    expect(blockStep(env, 1)).toEqual({ stay: true });
  });

  it('excluir um bloco RECOLHIDO inteiro: a barra diz quantos slides saíram (na mensagem da entrada); desfazer o devolve recolhido', async () => {
    const { noteDeletedBlocks } = await import('../src/thumbnails/blocks/blocks.strip.tsx');
    const store = createEditorStore({ newUlid: seqUlid() });
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 3 }] });
    store.getState().open(doc, doc.project.id);
    const notes: (string | null)[] = [];
    const off = store.subscribe((s, prev) => void notes.push(noteDeletedBlocks(s, prev)));
    const b = blocksOf(doc).blocks[1]!;
    // aberto: nada a dizer
    store.getState().dispatch(deleteSlides, { ids: ['c.s9'] });
    expect(notes.filter(Boolean)).toEqual([]);
    store.getState().undo();
    setBlocksCollapsed(store, [b], true);
    store.getState().select({ slide: 'c.s7', slides: [...b.slides] });
    expect(store.getState().dispatch(deleteSlides, { ids: [...b.slides] })).toBe(true);
    const said = notes.filter(Boolean);
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^Excluído o bloco recolhido ".+: Cena 2, fala 1": 4 slides \(Ctrl\+Z desfaz\)\.$/);
    expect(store.getState().messages.some((m) => m.text.includes('Excluído o bloco recolhido'))).toBe(true);
    // desfazer: o bloco volta, recolhido (os slides continuam na lista)
    store.getState().undo();
    const back = store.getState().doc!;
    expect([...collapsedKeys(blocksOf(back), collapsedBlocks(store.getState().view, back.project.id))]).toEqual([
      'c.s4',
    ]);
    off();
    // (W13, L01: o import dinâmico da camada React leva ~40 s com a máquina disputada — prazo próprio)
  }, 180_000);
});

describe('edição e o índice dos blocos', () => {
  it('editar o que não decide os blocos (texto da fala, pose, notas) reaproveita o índice; herança, layout, página nova, origem, fundo ou slides que entram/saem recalculam', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] });
    const index = blocksOf(doc);
    const same = (d: EditorDoc) => blocksOf(d) === index;
    // a fala com outro texto/falante, uma pose, notas: o MESMO índice (nada recalculado)
    expect(same(withSlides(doc, { 'c.s2': { line: { speaker: 'beto', runs: [{ text: 'outra' }] } } }))).toBe(true);
    expect(same(withSlides(doc, { 'c.s3': { overrides: { 'c.s1/1': { x: 300 } } } }))).toBe(true);
    expect(same(withSlides(doc, { 'c.s1': { notes: 'oi' } }))).toBe(true);
    // a contagem de falas acompanha a edição mesmo com o índice reaproveitado
    const adv = index.blocks[0]!;
    expect(blockLines(doc, adv)).toBe(4);
    const noLine = withSlides(doc, { 'c.s2': { line: undefined } });
    // tirar a fala de um slide muda a página possível (recalcula) e a contagem
    expect(blocksOf(noLine)).not.toBe(index);
    expect(blockLines(noLine, blocksOf(noLine).blocks[0]!)).toBe(3);
    // o MESMO bloco (índice reaproveitado) numa versão nova dos slides: a contagem é refeita para ela
    expect(blocksOf(doc)).toBe(index); // de volta à versão de antes (o desfazer): a próxima edição compara com ela
    const renamed = withSlides(doc, { 'c.s2': { notes: 'x' } });
    expect(blocksOf(renamed).blocks[0]).toBe(adv);
    expect(blockLines(renamed, adv)).toBe(4);
    // o que decide os blocos: recalcula (e o resultado é o de um cálculo do zero)
    const changes: Record<string, Record<string, unknown>>[] = [
      { 'c.s3': { inherits: { from: 'c.s2' } } },
      { 'c.s3': { layout: 'nvl' } },
      { 'c.s7': { line: { speaker: 'ana', runs: [{ text: 'nova página' }], clear: true } } },
      { 'c.s1': { origin: { file: 'x.pptm', index: 1, sldId: 256 } } },
      { 'c.s1': { background: { type: 'solid', color: '#000000' } } },
    ];
    for (const change of changes) {
      const d = withSlides(doc, change);
      expect(blocksOf(d), JSON.stringify(change)).not.toBe(index);
      expect(
        blocksOf(d).blocks.map((b) => b.slides),
        JSON.stringify(change),
      ).toEqual(goldBlocks(d).map((g) => g.slides));
    }
    const removed = { ...doc, slides: { ...doc.slides } };
    delete (removed.slides as Record<string, unknown>)['c.s7'];
    blocksOf(doc);
    expect(blocksOf(removed)).not.toBe(index);
  });
});

describe('propriedade e custo', () => {
  it('200 projetos sorteados: blocos = o gabarito independente; invariantes de recolher, soltar e seguir o ativo', () => {
    const cover = {
      adv: 0,
      nvl: 0,
      chat: 0,
      clears: 0,
      layoutSwaps: 0,
      steps: 0,
      secondTalks: 0,
      crossSection: 0,
      gluedSame: 0,
      gluedOther: 0,
      gaps: 0,
    };
    let blocks = 0;
    let pages = 0;
    let joined = 0;
    let family = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const { doc, counts } = generateProject(seed);
      for (const k of Object.keys(cover) as (keyof typeof cover)[]) cover[k] += counts[k];
      const index = blocksOf(doc);
      const gold = goldBlocks(doc);
      expect(
        index.blocks.map((b) => [b.slides, b.scenes, b.page]),
        `semente ${seed}`,
      ).toEqual(gold.map((g) => [g.slides, g.scenes, g.page]));
      for (const b of index.blocks) expect(b.root).toBe(b.scenes[0]);
      // a regra PURA do plano (um bloco por cena): os blocos daqui são ela com as junções da compactação
      const plain = goldBlocks(doc, 'never');
      family += plain.length;
      joined += index.blocks.filter((b) => b.scenes.length > 1).length;
      for (const g of plain) {
        // cada bloco da regra pura está INTEIRO, e na ordem, num bloco daqui
        const host = index.bySlide.get(g.slides[0]!)!;
        const at = host.slides.indexOf(g.slides[0]!);
        expect(host.slides.slice(at, at + g.slides.length), `semente ${seed}`).toEqual(g.slides);
      }
      for (const b of index.blocks) {
        if (b.scenes.length === 1) continue;
        // só em seção importada (todos com `origin`), nunca página
        expect(b.slides.every((id) => !!doc.slides[id]?.origin)).toBe(true);
        expect(b.page).toBe(false);
      }
      blocks += index.blocks.length;
      pages += index.blocks.filter((b) => b.page).length;
      // nenhum slide em dois blocos; o índice por slide/cabeça bate
      const seen = new Set<string>();
      for (const b of index.blocks) {
        expect(index.byHead.get(b.key)).toBe(b);
        for (const id of b.slides) {
          expect(seen.has(id)).toBe(false);
          seen.add(id);
          expect(index.bySlide.get(id)).toBe(b);
        }
      }
      // recolher todos: linhas = as de antes − Σ(n − 1); cada slide de bloco cai na linha do bloco; o resto, na dele
      const rows = rowsOf(doc);
      const all = new Set(index.blocks.map((b) => b.key));
      const out = collapseRows(rows, index, all, M);
      expect(out.length).toBe(rows.length - index.blocks.reduce((n, b) => n + b.slides.length - 1, 0));
      for (const id of orderedSlideIds(doc.project)) {
        const r = out[rowOfSlide(out, id)]!;
        const b = index.bySlide.get(id);
        if (b) expect(blockOfRow(r)).toBe(b);
        else expect(r).toMatchObject({ kind: 'slide', slide: id });
      }
      // os trechos desenhados: recolhidos = 1 linha; a ordem é a da faixa
      const { offsets } = rowOffsets(out);
      const spans = blockSpans(out, offsets, index);
      expect(spans.map((s) => s.block.key)).toEqual(index.blocks.map((b) => b.key));
      expect(spans.every((s, i) => s.collapsed && (i === 0 || s.top >= spans[i - 1]!.bottom))).toBe(true);
    }
    // o gerador cobriu todos os casos
    for (const [k, v] of Object.entries(cover)) expect(v, k).toBeGreaterThan(5);
    expect(blocks).toBeGreaterThan(400);
    expect(pages).toBeGreaterThan(20);
    expect(joined).toBeGreaterThan(10);
    console.log(
      `V09 propriedade: ${blocks} blocos (${joined} com a junção da compactação) × ${family} pela regra pura`,
    );
  });

  it('1.000 falas (10 cenas ADV de 70 + 10 páginas NVL de 30): 20 blocos em poucos ms, de novo depois de editar uma fala', () => {
    const scenes = [
      ...Array.from({ length: 10 }, () => ({ lines: 70 })),
      ...Array.from({ length: 10 }, () => ({ lines: 30, kind: 'nvl' as const })),
    ];
    const doc = syntheticLines({ scenes });
    expect(orderedSlideIds(doc.project)).toHaveLength(1000);
    const t0 = performance.now();
    const index = blocksOf(doc);
    const cold = performance.now() - t0;
    // cada cena ADV = o bloco dela (cenas escritas no editor nunca se juntam); cada cena NVL = a página dela
    expect(index.blocks).toHaveLength(20);
    // editar uma fala (slides novos): recalcula
    const edited = withSlides(doc, { 'c.s5': { line: { speaker: 'beto', runs: [{ text: 'mudou' }] } } });
    const t1 = performance.now();
    expect(blocksOf(edited).blocks).toHaveLength(20);
    const warm = performance.now() - t1;
    const rows = rowsOf(edited);
    const t2 = performance.now();
    const out = collapseRows(rows, blocksOf(edited), new Set(blocksOf(edited).blocks.map((b) => b.key)), M);
    const fold = performance.now() - t2;
    expect(out.length).toBe(1 + 20); // cabeçalho da seção + 20 blocos
    console.log(
      `V09 blocos, 1.000 falas: ${cold.toFixed(1)} ms frio, ${warm.toFixed(1)} ms depois de editar, recolher tudo ${fold.toFixed(2)} ms`,
    );
    expect(cold).toBeLessThan(250);
    expect(warm).toBeLessThan(100);
  });
});
