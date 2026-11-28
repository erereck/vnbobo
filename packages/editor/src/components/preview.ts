/**
 * W17 (AMIGO-06): os modelos de texto das PARTES de componente — as casas da Mochila
 * (`{table("itens", at(Itens, 0), "nome")}`), o visor do Teclado de senha (`{Teclado_digitado}`) — aparecem no palco,
 * nas miniaturas e no seletor de slides como o JOGO mostra ao começar (o "Novo Jogo" do capítulo: casa vazia, visor
 * vazio), não como código transbordando a caixa. São gerados pelo formulário do componente (não se editam à mão); os
 * rótulos escritos pelo AUTOR (`{Placar}`) continuam crus para editar, como antes (F6_DESENHO §D5.6).
 *
 * Só para DESENHAR: o documento não muda (a cópia do slide tem os mesmos IDs). Memória pela referência do slide e do
 * projeto (o documento é imutável).
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { hudEval } from '../hud/render.ts';

/** Um rótulo de parte de componente com modelo (`{…}`)? */
const templatedPart = (o: SceneObject): boolean =>
  o.component?.part !== undefined && o.kind === 'control' && o.control.type === 'label' && o.control.text.includes('{');

function anyTemplated(list: readonly SceneObject[]): boolean {
  for (const o of list) {
    if (templatedPart(o)) return true;
    if (o.kind === 'group' && anyTemplated(o.children)) return true;
  }
  return false;
}

const memo = new WeakMap<Slide, { project: object; data: object; out: Slide }>();

/** O slide como o palco/miniatura o DESENHA: os modelos das partes de componente já avaliados (ver o topo). */
export function componentPreview(doc: EditorDoc | null | undefined, slide: Slide): Slide {
  if (!doc || !anyTemplated(slide.objects)) return slide;
  const hit = memo.get(slide);
  if (hit && hit.project === doc.project && hit.data === doc.data) return hit.out;
  const ev = hudEval(doc, slide.id, slide);
  const walk = (list: readonly SceneObject[]): SceneObject[] =>
    list.map((o) => {
      if (templatedPart(o) && o.kind === 'control' && o.control.type === 'label') {
        const raw = o.control.text;
        const text = ev.interpolate(raw);
        // o modelo que não avalia (inválido) fica vazio — código cru não é "exemplo legível"
        return { ...o, control: { ...o.control, text: text === raw ? '' : text } } as SceneObject;
      }
      if (o.kind === 'group' && anyTemplated(o.children)) return { ...o, children: walk(o.children) } as SceneObject;
      return o;
    });
  const out: Slide = { ...slide, objects: walk(slide.objects) };
  memo.set(slide, { project: doc.project, data: doc.data, out });
  return out;
}

/** O texto que o seletor de slides mostra de um rótulo de parte de componente (`''` = não é um desses). */
export function isTemplatedComponentPart(o: SceneObject): boolean {
  return templatedPart(o);
}
