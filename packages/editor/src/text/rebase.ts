/**
 * Digitação PENDENTE × mudança de FORA no mesmo texto (docs/EDITOR.md §7 regras 9 e 11): quem muda
 * o documento sem `flushPending` antes (um painel que despacha direto) não pode apagar em silêncio o
 * que foi digitado e ainda não despachado. Os passos locais (ProseMirror, desde o último despacho)
 * são REAPLICADOS por cima da mudança de fora — o "rebase" do `prosemirror-collab`: desfaz os
 * locais, aplica o de fora como UM passo mínimo, refaz os locais mapeados (com espelhos, para o
 * texto digitado e o cursor voltarem ao lugar). Passo que caiu num trecho que a mudança de fora
 * apagou não tem onde entrar: conta como perdido (quem chama avisa).
 *
 * Puro (ProseMirror sem DOM): roda no Node.
 */
import { Slice, type Node as PMNode } from '@tiptap/pm/model';
import { Mapping, ReplaceStep, type Step } from '@tiptap/pm/transform';

/**
 * Passo mínimo que leva `a` a `b` (troca só o trecho entre o prefixo e o sufixo comuns); `null`
 * quando o conteúdo é igual (mudou só o que fica fora do documento do editor: margens, autoajuste…).
 */
export function diffStep(a: PMNode, b: PMNode): Step | null {
  const start = a.content.findDiffStart(b.content);
  if (start === null) return null;
  const end = a.content.findDiffEnd(b.content);
  let endA = end?.a ?? a.content.size;
  let endB = end?.b ?? b.content.size;
  // prefixo e sufixo comuns sobrepostos (texto repetido): recua o fim
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  const whole = (): Step => new ReplaceStep(0, a.content.size, new Slice(b.content, 0, 0));
  try {
    const step = new ReplaceStep(start, endA, b.slice(start, endB));
    return tryApply(step, a)?.eq(b) ? step : whole();
  } catch {
    return whole();
  }
}

/** Aplica o passo; `null` se não couber (o ProseMirror também LANÇA com posição fora do documento). */
function tryApply(step: Step, doc: PMNode): PMNode | null {
  try {
    const r = step.apply(doc);
    return r.failed === null && r.doc ? r.doc : null;
  } catch {
    return null;
  }
}

export interface Rebased {
  /** Documento final: a mudança de fora + os passos locais que couberam. */
  doc: PMNode;
  /** Passos locais reaplicados (sobre o documento de fora). */
  steps: Step[];
  /** Posições do documento LOCAL (antes) → documento final (cursor). */
  mapping: Mapping;
  /** Passos locais que não couberam (o trecho deles foi apagado pela mudança de fora). */
  lost: number;
}

/**
 * Reaplica os passos `local` (feitos sobre `base`) por cima de `theirs` (o mesmo `base` mudado por
 * fora). `null` se os passos locais não reproduzem um documento a partir de `base` (estado
 * inconsistente — quem chama recarrega).
 */
export function rebaseLocal(base: PMNode, local: readonly Step[], theirs: PMNode): Rebased | null {
  const inverted: Step[] = [];
  let d = base;
  for (const s of local) {
    const next = tryApply(s, d);
    if (!next) return null;
    inverted.push(s.invert(d));
    d = next;
  }
  const n = local.length;
  // mapa: inversos dos locais (do último ao 1º), a mudança de fora, os locais reaplicados
  const mapping = new Mapping();
  for (let i = n - 1; i >= 0; i--) mapping.appendMap((inverted[i] as Step).getMap());
  const ext = diffStep(base, theirs);
  if (ext) mapping.appendMap(ext.getMap());
  let doc = theirs;
  const steps: Step[] = [];
  let lost = 0;
  for (let i = 0; i < n; i++) {
    // o passo i parte do documento depois dos locais 0..i-1: mapeia desde o inverso de i-1
    const mapped = (local[i] as Step).map(mapping.slice(n - i));
    const next = mapped ? tryApply(mapped, doc) : null;
    if (mapped && next) {
      // espelho do inverso do passo i: o que ele apagou volta no lugar (texto e cursor)
      mapping.appendMap(mapped.getMap(), n - 1 - i);
      doc = next;
      steps.push(mapped);
    } else {
      lost++;
    }
  }
  return { doc, steps, mapping, lost };
}
