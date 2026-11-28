/**
 * Alvos de animação por parágrafo/caractere acompanham a edição (docs/EDITOR.md §7 regra 6): o
 * `Mapping` do ProseMirror (todas as transações desde o último despacho) vira um `TextRemap` que o
 * comando `setTextBody` aplica NO MESMO comando (`remapTextTargets`, puro, em `doc/commands/text.ts`).
 *
 * Lados: o INÍCIO de uma faixa fica depois de texto inserido exatamente nele e o FIM, antes (a faixa
 * não engole o que foi digitado nas bordas). Parágrafo: o início da faixa segue o começo do
 * conteúdo do parágrafo; o fim, o final dele.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Mapping } from '@tiptap/pm/transform';
import type { TextRemap } from '../doc/commands/text.ts';
import { charToPos, paragraphBounds, paragraphIndexAt, posToChar } from './mapping.ts';

export function pmTextRemap(before: PMNode, after: PMNode, mapping: Mapping): TextRemap {
  return {
    paragraph(old, side) {
      const i = Math.max(0, Math.min(old, before.childCount - 1));
      const b = paragraphBounds(before, i);
      const r = mapping.mapResult(side === 'start' ? b.from : b.to, side === 'start' ? 1 : -1);
      // o parágrafo inteiro saiu (as duas pontas caíram num trecho apagado)
      const gone =
        mapping.mapResult(b.from, 1).deletedAcross && mapping.mapResult(b.to, -1).deletedAcross && b.to > b.from;
      return { index: paragraphIndexAt(after, r.pos), deleted: gone || old >= before.childCount };
    },
    char(old, side) {
      const r = mapping.mapResult(charToPos(before, old), side === 'start' ? 1 : -1);
      return { offset: posToChar(after, r.pos), deleted: r.deleted };
    },
  };
}
