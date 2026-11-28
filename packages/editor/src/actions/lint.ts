/**
 * Regra `flow.tapAnywhereMenu` (docs/EDITOR.md §11.4 regra 6) do lado do EDITOR — hoje só um ORÁCULO DE TESTE.
 * Desde a L03 da F6 o `@vnbobo/verify` tem a regra (`verify/src/slide-rules.ts`) e o Verificar do editor mostra a
 * DELE (`verify/findings.ts`); nada do produto chama este arquivo. Ele fica para os testes do E11/L06 e os roteiros
 * no Edge conferirem as duas leituras (a do verificador e esta, pelos mesmos `isTapAnywhereMenu`/
 * `clickNavigation` que os comandos usam para perguntar — regra 2). Aviso: slide "Ao tocar em qualquer lugar" com
 * `choices` ou com 2+ objetos navegando para destinos DIFERENTES — tocar fora dos botões levaria ao próximo slide
 * em silêncio. Puro (sem DOM): serve ao documento do editor e ao JSON gravado.
 */
import { buildProjectIndex, forEachObject, type Project, type SectionFile, type SlideId } from '@vnbobo/format';
import {
  clickNavigation,
  isTapAnywhereMenu,
  objectDestinations,
  type ClickNavigation,
} from '../doc/commands/actions.ts';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { viewSlide, type ReadonlyObject } from '../doc/slide-view.ts';

/** Código do aviso (o mesmo nome pedido ao verificador). */
export const TAP_ANYWHERE_MENU = 'flow.tapAnywhereMenu';

/** Slides `tapAnywhere` que viraram menu, no documento do editor (slides carregados). */
export function tapAnywhereMenuSlides(doc: EditorDoc): SlideId[] {
  const out: SlideId[] = [];
  for (const id of orderedSlideIds(doc.project)) {
    const s = viewSlide(doc, id);
    if (!s?.advance.tapAnywhere) continue;
    if (isTapAnywhereMenu(s, clickNavigation(doc, id))) out.push(id);
  }
  return out;
}

/** O mesmo sobre os arquivos gravados (`project.json` + seções). */
export function tapAnywhereMenuInFiles(project: Project, sections: readonly SectionFile[]): SlideId[] {
  const index = buildProjectIndex(project);
  const out: SlideId[] = [];
  for (const f of sections) {
    for (const s of f.slides) {
      if (!s.advance.tapAnywhere) continue;
      const nav: ClickNavigation = { owners: [], destinations: new Set() };
      forEachObject(s.objects, (o) => {
        const d = objectDestinations(o as unknown as ReadonlyObject, s.id, index);
        if (!d.size) return;
        nav.owners.push(o.id);
        for (const k of d) nav.destinations.add(k);
      });
      if (isTapAnywhereMenu(s, nav)) out.push(s.id);
    }
  }
  return out;
}
