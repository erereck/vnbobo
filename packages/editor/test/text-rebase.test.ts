// @vitest-environment node
/**
 * E09 — digitação PENDENTE × mudança de FORA (`src/text/rebase.ts`, puro): a mudança de fora vira UM
 * passo mínimo e os passos locais são reaplicados por cima (rebase com espelhos, como o
 * `prosemirror-collab`). O texto digitado não some; o cursor volta para o fim do digitado; o que caiu
 * num trecho apagado por fora é contado.
 */
import type { Paragraph, RunStyle, TextBody } from '@vnbobo/format';
import { TextSelection, EditorState } from '@tiptap/pm/state';
import type { Step } from '@tiptap/pm/transform';
import { describe, expect, it } from 'vitest';
import { bodyToNode, charToPos } from '../src/text/mapping.ts';
import { diffStep, rebaseLocal } from '../src/text/rebase.ts';
import { textSchema } from '../src/text/schema.ts';

const S: RunStyle = { font: 'Comic Sans MS', size: 20, color: '#FFFFFF' };
const B: RunStyle = { ...S, bold: true, color: '#00B0F0' };
const body = (paragraphs: Paragraph[]): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs,
});
const schema = textSchema();
const node = (b: TextBody) => bodyToNode(b, schema);

/** Passos de digitar `text` na posição de caractere `at` (com a marca do vizinho). */
function typeAt(doc: ReturnType<typeof node>, at: number, text: string): { steps: Step[]; doc: typeof doc } {
  let state = EditorState.create({ schema, doc });
  const pos = charToPos(state.doc, at);
  const marks = state.doc.resolve(pos).marks();
  const tr = state.tr.setSelection(TextSelection.create(state.doc, pos)).insert(pos, schema.text(text, marks));
  state = state.apply(tr);
  return { steps: tr.steps, doc: state.doc };
}

const BASE = body([
  {
    runs: [
      { ...B, text: 'Ana: ' },
      { ...S, text: 'Agora que a gente sabe.' },
    ],
  },
  { runs: [{ ...S, text: 'Fim.' }] },
]);
const THEIRS = body([
  {
    runs: [
      { ...B, text: 'Ana: ' },
      { ...S, text: 'TROCADO que a gente sabe.' },
    ],
  },
  { runs: [{ ...S, text: 'Fim.' }] },
]);

describe('diffStep', () => {
  it('troca só o trecho diferente (prefixo e sufixo comuns ficam)', () => {
    const a = node(BASE);
    const b = node(THEIRS);
    const step = diffStep(a, b)!;
    expect(step.apply(a).doc!.eq(b)).toBe(true);
    const json = step.toJSON() as { from: number; to: number };
    // começa depois de "Ana: " (não substitui o documento inteiro)
    expect(json.from).toBeGreaterThan(5);
    expect(json.to).toBeLessThan(a.content.size - 5);
  });

  it('conteúdo igual = null (mudou só o que não está no documento do editor)', () => {
    expect(diffStep(node(BASE), node({ ...BASE, autofit: 'normal', fontScale: 0.9 }))).toBeNull();
  });

  it('texto repetido (prefixo e sufixo sobrepostos) e atributo de parágrafo mudado', () => {
    const a = node(body([{ runs: [{ ...S, text: 'aaaa' }] }]));
    const b = node(body([{ runs: [{ ...S, text: 'aaaaaa' }] }]));
    expect(diffStep(a, b)!.apply(a).doc!.eq(b)).toBe(true);
    const c = node(body([{ runs: [{ ...S, text: 'x' }] }, { align: 'ctr', runs: [{ ...S, text: 'y' }] }]));
    const d = node(body([{ runs: [{ ...S, text: 'x' }] }, { align: 'r', runs: [{ ...S, text: 'y' }] }]));
    expect(diffStep(c, d)!.apply(c).doc!.eq(d)).toBe(true);
  });
});

describe('rebaseLocal', () => {
  it('digitado no fim + troca de fora no começo = os dois; o cursor do fim acompanha', () => {
    const base = node(BASE);
    const typedAt = 'Ana: Agora que a gente sabe.'.length;
    const local = typeAt(base, typedAt, ' pendente');
    const r = rebaseLocal(base, local.steps, node(THEIRS))!;
    expect(r.lost).toBe(0);
    expect(r.doc.textContent).toBe('Ana: TROCADO que a gente sabe. pendenteFim.');
    // cursor que estava no fim do digitado (documento local) → fim do digitado (final)
    const cursor = charToPos(local.doc, typedAt + ' pendente'.length);
    expect(r.mapping.map(cursor)).toBe(charToPos(r.doc, 'Ana: TROCADO que a gente sabe. pendente'.length));
    // o digitado manteve a marca (estilo) do vizinho
    let marked = false;
    r.doc.descendants((n) => {
      if (n.isText && n.text?.includes('pendente')) marked = n.marks.length === 1;
    });
    expect(marked).toBe(true);
  });

  it('várias digitações (antes e depois do trecho trocado) e em outro parágrafo', () => {
    const base = node(BASE);
    const a = typeAt(base, 0, '>> ');
    const b = typeAt(a.doc, 1e9, ' <<'); // no fim (2º parágrafo)
    const r = rebaseLocal(base, [...a.steps, ...b.steps], node(THEIRS))!;
    expect(r.lost).toBe(0);
    expect(r.doc.textContent).toBe('>> Ana: TROCADO que a gente sabe.Fim. <<');
  });

  it('digitado DENTRO do trecho apagado por fora = perdido (contado); o resto fica', () => {
    const base = node(BASE);
    const inside = typeAt(base, 'Ana: Ago'.length, 'X');
    const end = typeAt(inside.doc, 1e9, '!');
    const r = rebaseLocal(base, [...inside.steps, ...end.steps], node(THEIRS))!;
    expect(r.lost).toBe(1);
    expect(r.doc.textContent).toBe('Ana: TROCADO que a gente sabe.Fim.!');
  });

  it('sem mudança de conteúdo (só autoajuste) = o documento local', () => {
    const base = node(BASE);
    const local = typeAt(base, 3, 'zinha');
    const r = rebaseLocal(base, local.steps, node({ ...BASE, autofit: 'shape' }))!;
    expect(r.doc.eq(local.doc)).toBe(true);
    expect(r.lost).toBe(0);
  });

  it('passos que não reproduzem um documento a partir da base = null (quem chama recarrega)', () => {
    const other = node(body([{ runs: [{ ...S, text: 'x' }] }]));
    const local = typeAt(node(BASE), 30, 'abc');
    expect(rebaseLocal(other, local.steps, node(THEIRS))).toBeNull();
  });
});
