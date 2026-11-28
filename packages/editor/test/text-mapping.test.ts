// @vitest-environment node
/**
 * E09 — mapeamento `TextBody` ↔ ProseMirror (docs/EDITOR.md §7 regra 4): ida e volta =
 * `normalizeRuns(original)` em 30 casos SINTÉTICOS (efeitos de trecho, tabulação, quebra, parágrafo
 * vazio com `endStyle`, link de trecho, campo, RTL, campos futuros…), o documento produzido é
 * VÁLIDO no esquema (`check()`), e as conversões caractere ↔ posição batem com o runtime.
 */
import type { Paragraph, Run, RunStyle, TextBody } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { normalizeParagraphRuns, normalizeRuns } from '../src/doc/commands/text.ts';
import {
  bodyToJSON,
  bodyToNode,
  charToPos,
  nodeToBody,
  paragraphBounds,
  paragraphIndexAt,
  posToChar,
} from '../src/text/mapping.ts';
import { textSchema } from '../src/text/schema.ts';

const S: RunStyle = { font: 'Comic Sans MS', size: 20, color: '#FFFFFF' };
const B: RunStyle = { ...S, bold: true, color: '#00B0F0' };
const run = (text: string, style: RunStyle = S, extra: Partial<Run> = {}): Run => ({ ...style, text, ...extra });
const body = (paragraphs: Paragraph[], extra: Partial<TextBody> = {}): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs,
  ...extra,
});

/** Ida e volta pelo esquema do editor (com `check()` do ProseMirror). */
function roundTrip(b: TextBody): TextBody {
  const node = bodyToNode(b);
  node.check();
  // também pelo JSON (o que o Tiptap carrega)
  const again = textSchema().nodeFromJSON(JSON.parse(JSON.stringify(bodyToJSON(b))));
  expect(again.eq(node)).toBe(true);
  return nodeToBody(node, b);
}

export const SYNTHETIC: [string, TextBody][] = [
  ['um trecho', body([{ runs: [run('Olá, mundo')] }])],
  ['dois estilos', body([{ runs: [run('Ana: ', B), run('fala de teste.')] }])],
  ['adjacentes iguais (funde)', body([{ runs: [run('a'), run('b'), run('c', B), run('d', B)] }])],
  ['quebra no meio', body([{ runs: [run('linha 1\nlinha 2')] }])],
  ['quebra sozinha com outro estilo', body([{ runs: [run('a'), run('\n', B), run('b')] }])],
  ['quebras nas pontas', body([{ runs: [run('\ninício e fim\n')] }])],
  ['quebras seguidas', body([{ runs: [run('a\n\n\nb')] }])],
  ['tabulação', body([{ runs: [run('col1\tcol2\t\tcol3')] }])],
  ['parágrafo vazio com endStyle', body([{ runs: [run('x')] }, { runs: [], endStyle: B }, { runs: [run('y')] }])],
  ['parágrafo vazio sem nada', body([{ align: 'ctr', runs: [] }])],
  ['trecho fantasma + endStyle', body([{ runs: [run('', B)], endStyle: S }])],
  ['vazios entre textos (saem)', body([{ runs: [run('a'), run('', B), run('', S), run('b', B)] }])],
  ['campo entre trechos', body([{ runs: [run('Slide '), run('3', S, { field: 'slidenum' }), run(' de 9')] }])],
  ['campo vazio', body([{ runs: [run('', S, { field: 'datetime' }), run('depois')] }])],
  [
    'link de trecho',
    body([{ runs: [run('vá '), run('aqui', { ...S, underline: 'sng' }, { link: { click: [{ do: 'next' }] } })] }]),
  ],
  [
    'mesmo estilo, links diferentes (não funde)',
    body([
      {
        runs: [
          run('um', S, { link: { click: [{ do: 'next' }] } }),
          run('dois', S, { link: { click: [{ do: 'prev' }] } }),
          run('três', S),
        ],
      },
    ]),
  ],
  [
    'efeitos de trecho que o editor não mostra',
    body([
      {
        runs: [
          run('efeitos', {
            ...S,
            outline: { width: 1.5, fill: { type: 'solid', color: '#000000' } },
            shadow: { color: '#00000080', blur: 4, dist: 3, dir: 45 },
            glow: { color: '#FFFF00', radius: 6 },
            fill: {
              type: 'gradient',
              kind: 'linear',
              angle: 90,
              stops: [
                { pos: 0, color: '#FF0000' },
                { pos: 1, color: '#0000FF' },
              ],
            },
            highlight: '#FFFF00',
            baseline: 0.3,
            caps: 'small',
            spacing: 1.5,
            kern: 12,
            lang: 'pt-BR',
            fontEa: 'MS Gothic',
            fontCs: 'Arial',
            fontSym: 'Wingdings',
            generic: 'serif',
            strike: 'dbl',
            italic: true,
          }),
        ],
      },
    ]),
  ],
  [
    'propriedades de parágrafo',
    body([
      {
        align: 'just',
        level: 2,
        marginLeft: 18,
        indent: -18,
        lineSpacing: { pct: 0.9 },
        spaceBefore: { pt: 6 },
        spaceAfter: { pct: 0.5 },
        bullet: { type: 'char', char: '•', font: 'Arial', color: '#FF0000', size: 1.2 },
        rtl: false,
        tabSize: 36,
        tabs: [
          { pos: 72, align: 'l' },
          { pos: 144, align: 'dec' },
        ],
        runs: [run('item')],
        endStyle: S,
      },
      { bullet: { type: 'autoNum', scheme: 'arabicPeriod', startAt: 3 }, runs: [run('numerado')] },
    ]),
  ],
  ['RTL', body([{ rtl: true, align: 'r', runs: [run('שלום עולם '), run('مرحبا', B)] }])],
  ['emoji e combinantes', body([{ runs: [run('👍🏽 ok ✔️ é (é) 👨‍👩‍👧')] }])],
  [
    'campos do bloco preservados',
    body([{ runs: [run('bloco')] }], {
      insets: { l: 1, t: 2, r: 3, b: 4 },
      anchor: 'b',
      anchorCenter: true,
      wrap: false,
      autofit: 'normal',
      fontScale: 0.85,
      lineSpaceReduction: 0.1,
      vert: 'vert270',
      rot: 15,
      upright: true,
      scene3d: { camera: 'orthographicFront', lat: 0, lon: 0, rev: 0 },
      columns: { count: 2, spacing: 12 },
      role: 'dialogue',
    }),
  ],
  ['sem parágrafos', body([])],
  [
    'vários parágrafos mistos',
    body([
      { align: 'ctr', runs: [run('Título', { ...B, size: 32 })], endStyle: B },
      { runs: [], endStyle: S },
      { runs: [run('a\tb', S), run('\nc', B)] },
    ]),
  ],
  ['campo futuro no estilo', body([{ runs: [{ ...run('futuro'), futureRunKey: { a: 1 } } as unknown as Run] }])],
  ['campo futuro no parágrafo', body([{ futureParaKey: [1, 2, 3], runs: [run('p')] } as unknown as Paragraph])],
  [
    'mesmo estilo com chaves em outra ordem (funde)',
    body([{ runs: [run('a', S), { text: 'b', color: '#FFFFFF', size: 20, font: 'Comic Sans MS' }] }]),
  ],
  ['só espaços', body([{ runs: [run('   '), run(' \t ', B)] }])],
  ['texto longo', body([{ runs: [run('palavra '.repeat(400))] }])],
  ['fantasma diferente do endStyle', body([{ runs: [run('', { ...S, size: 40 })], endStyle: { ...S, size: 10 } }])],
  [
    'autofit shape com quebra e campo',
    body([{ runs: [run('fala\n', S), run('7', B, { field: 'slidenum' }), run('\t!', S)] }], { autofit: 'shape' }),
  ],
];

describe('ida e volta TextBody ↔ ProseMirror', () => {
  it('30 casos sintéticos', () => expect(SYNTHETIC).toHaveLength(30));

  for (const [name, b] of SYNTHETIC) {
    it(name, () => {
      expect(roundTrip(b)).toEqual(normalizeRuns(b));
      // a forma canônica é ponto fixo
      expect(roundTrip(normalizeRuns(b))).toEqual(normalizeRuns(b));
    });
  }

  it('normalizeRuns: funde só adjacentes iguais, mantém campos e o fantasma', () => {
    expect(normalizeParagraphRuns([run('a'), run('b'), run('c', B)])).toEqual([run('ab'), run('c', B)]);
    expect(normalizeParagraphRuns([run('', B), run('', S)])).toEqual([run('', B)]);
    expect(normalizeParagraphRuns([])).toEqual([]);
    const f = run('3', S, { field: 'slidenum' });
    expect(normalizeParagraphRuns([run('a'), f, run('b')])).toEqual([run('a'), f, run('b')]);
  });

  it('o documento tem os nós esperados (quebra = hardBreak, campo atômico, marca única)', () => {
    const node = bodyToNode(body([{ runs: [run('a\nb'), run('9', B, { field: 'slidenum' })] }]));
    const p = node.child(0);
    expect(p.childCount).toBe(4);
    expect(p.child(1).type.name).toBe('hardBreak');
    expect(p.child(1).marks[0]?.type.name).toBe('nvRun');
    expect(p.child(3).type.name).toBe('nvField');
    expect(p.child(3).isAtom).toBe(true);
    for (let i = 0; i < 3; i++) expect(p.child(i).marks).toHaveLength(1);
  });
});

describe('posições: caractere do runtime ↔ ProseMirror', () => {
  const b = body([
    { runs: [run('ab\ncd')] }, // 5 caracteres (0..4), fim em 5
    { runs: [] }, // vazio (6), fim em 6
    { runs: [run('x'), run('12', B, { field: 'slidenum' }), run('y')] }, // x=7, campo=8..9, y=10
  ]);
  const doc = bodyToNode(b);

  it('ida e volta das posições de cada caractere', () => {
    // posições: p0 abre em 0 → "ab"=1..3, br=3, "cd"=4..6, fecha 6/7; p1 abre 7, fecha 8; p2 abre 9…
    expect(charToPos(doc, 0)).toBe(1);
    expect(charToPos(doc, 2)).toBe(3); // antes da quebra
    expect(charToPos(doc, 3)).toBe(4); // depois da quebra ("c")
    expect(charToPos(doc, 5)).toBe(6); // fim do 1º parágrafo
    expect(charToPos(doc, 6)).toBe(8); // parágrafo vazio
    expect(charToPos(doc, 7)).toBe(10); // "x"
    expect(charToPos(doc, 8)).toBe(11); // início do campo
    expect(charToPos(doc, 9)).toBe(11); // dentro do campo → início dele
    expect(charToPos(doc, 10)).toBe(12); // "y"
    for (const c of [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11]) expect(posToChar(doc, charToPos(doc, c))).toBe(c);
    expect(charToPos(doc, 999)).toBe(doc.content.size - 1);
  });

  it('parágrafo de uma posição e limites', () => {
    expect(paragraphIndexAt(doc, 0)).toBe(0);
    expect(paragraphIndexAt(doc, 6)).toBe(0);
    expect(paragraphIndexAt(doc, 8)).toBe(1);
    expect(paragraphIndexAt(doc, 10)).toBe(2);
    expect(paragraphIndexAt(doc, 9999)).toBe(2);
    expect(paragraphBounds(doc, 1)).toEqual({ from: 8, to: 8 });
    expect(paragraphBounds(doc, 2)).toEqual({ from: 10, to: 13 });
  });
});
