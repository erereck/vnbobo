/**
 * Gancho da F5 no Painel de Seleção (docs/EDITOR.md §12.1): num slide VINCULADO o painel mostra a
 * "corrente" de herança — o objeto vem da base (ou do layout de jogo) e se tem sobrescrita própria
 * nesta fala.
 *
 * Quem resolve a herança é o slide visto (`inheritanceOf` em `doc/slide-view.ts` — V02): o painel não
 * conhece `inherits`/`overrides`. Slide sem F5: `null` (a coluna não aparece).
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../../doc/model.ts';
import { inheritanceOf, type ObjectInheritance } from '../../doc/slide-view.ts';

export type { ObjectInheritance };

/** De onde vem o objeto `id` do slide visto `slide` (`null` = do próprio slide; F4: sempre). */
export function objectInheritance(doc: EditorDoc, slide: SlideId, id: ObjectId): ObjectInheritance | null {
  return inheritanceOf(doc, slide, id);
}

/** Dica da linha; `slideLabel` = "slide 12" ("Herdado do slide 12, com mudança só nesta fala"). */
export function inheritanceTip(i: ObjectInheritance, slideLabel: string): string {
  const from = i.layout ? `Do layout "${i.layout.name}"` : `Herdado do ${slideLabel}`;
  return i.overridden ? `${from}, com mudança só nesta fala` : `${from} (mudar aqui pergunta o alcance)`;
}
