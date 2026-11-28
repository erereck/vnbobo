/**
 * Utilidades de CSS/DOM do renderer: folha de estilo base (injetada uma vez por documento),
 * conversão de cores do formato para CSS e criação de elementos HTML/SVG.
 *
 * Regra: estilos comuns ficam em classes (`.nv-*`) para que a montagem de um slide com
 * ~170 objetos escreva pouco estilo inline (requisito: < 50 ms no Edge).
 */
import { parseColor, type Color } from '@vnbobo/format';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Atributo que marca a folha de estilo base (idempotente por documento). */
const BASE_STYLE_ATTR = 'data-nv-render';

/**
 * Folha base. `pointer-events: none` em tudo: o toque é decidido por `SlideView.hitTest`
 * (regra normativa do formato), não pelo DOM — exceto campos de texto (`.nv-input`).
 * `[data-nv-motion="reduced"]` (F8.07): o "Reduzir movimento" do jogador marca a raiz do player — a granulação animada
 * do Filtro do Slide para na hora, também nos slides já montados (a mesma regra do `prefers-reduced-motion`).
 * `text-size-adjust: none` impede o "font boosting" do Chrome Android.
 * `font-variant-ligatures: none`: o PowerPoint NÃO aplica ligaduras padrão ("fi" sai f + i com
 * o pingo, conferido no Salve s749 com Rubik) — e assim o texto dividido em letras
 * (`textParts`) tem os mesmos glifos do texto inteiro.
 * `text-indent: 0` no marcador (`.nv-bu`) e nas partes divididas (`.nv-w`, `.nv-ch`) — W18, fechamento (pedido 4 do
 * grupo editor): o `text-indent` do parágrafo (`Paragraph.indent`) é HERDADO e um `inline-block` o aplica à PRÓPRIA
 * 1ª linha — o glifo saía `indent` deslocado dentro da caixa dele: o marcador do recuo deslocado (margem 27 / recuo
 * −27) 27 pt FORA da caixa de texto, e cada letra/palavra dividida (máquina de escrever, efeito por letra) de um
 * parágrafo com recuo andava o recuo de novo (medido no Edge: até −161 px numa lista; +36 px com recuo de 1ª linha
 * de 36). O recuo continua valendo na linha do parágrafo (`.nv-p`).
 */
export const BASE_CSS = `
.nv-slide{position:absolute;left:0;top:0;overflow:hidden;pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-text-size-adjust:none;text-size-adjust:none;line-height:normal;font-size:0;text-align:left;font-variant-ligatures:none}
.nv-defs{position:absolute;left:0;top:0;width:0;height:0;overflow:hidden}
.nv-bg{position:absolute;left:0;top:0;overflow:visible}
.nv-o{position:absolute;transform-origin:50% 50%}
.nv-c{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:50% 50%}
.nv-paint{position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:50% 50%}
.nv-shadow,.nv-shadow-copy,.nv-imgfx{position:absolute;left:0;top:0;width:100%;height:100%}
.nv-svg{position:absolute;left:0;top:0;overflow:visible}
.nv-imgbox{position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden}
.nv-area{position:absolute;overflow:hidden}
.nv-imgbox img,.nv-raster{position:absolute;display:block;max-width:none;max-height:none;margin:0;padding:0;border:0}
.nv-text{position:absolute;display:flex;flex-direction:column;overflow:visible;overflow-wrap:break-word;word-wrap:break-word;box-sizing:border-box;transform-origin:50% 50%}
.nv-p{margin:0;padding:0;white-space:pre-wrap;font-size:0;flex:none;min-height:0}
.nv-nowrap>.nv-p{display:flex}
.nv-pi{white-space:pre;flex:none;font-size:0}
.nv-w,.nv-ch{display:inline-block;white-space:pre;transform-origin:50% 50%;text-indent:0}
.nv-wi{display:inline}
.nv-flow .nv-w,.nv-flow .nv-ch{display:inline;white-space:inherit}
.nv-ch{text-decoration:inherit}
.nv-bu{display:inline-block;white-space:pre;text-indent:0}
.nv-disabled{filter:grayscale(1);opacity:.6}
.nv-input{position:absolute;left:0;top:0;width:100%;height:100%;box-sizing:border-box;margin:0;pointer-events:auto;background:#fff;color:#000;border:1px solid #888;padding:0 4px}
.nv-label{position:absolute;left:0;top:0;width:100%;height:100%;white-space:pre-wrap;overflow:visible}
.nv-meter,.nv-meter-fill{position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden}
.nv-meter-label{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;white-space:pre;overflow:visible}
.nv-media{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:fill}
.nv-player .nv-click{cursor:pointer}
[data-nv-motion="reduced"] .nv-fl-grain-anim{animation:none;will-change:auto}
`;

/** Injeta a folha base no documento (uma vez). Compartilhada por todas as visões: não é removida no `dispose`. */
export function ensureBaseStyles(doc: Document): void {
  if (doc.querySelector(`style[${BASE_STYLE_ATTR}]`)) return;
  const style = doc.createElement('style');
  style.setAttribute(BASE_STYLE_ATTR, '');
  style.textContent = BASE_CSS;
  (doc.head ?? doc.documentElement).appendChild(style);
}

/** Número curto para CSS/SVG (3 casas, sem `-0`). */
export function num(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}

export function px(n: number): string {
  return `${num(n)}px`;
}

/** Cor do formato → CSS (`#RRGGBB` ou `rgba(…)` quando há alfa; robusto em qualquer motor). */
export function cssColor(c: Color): string {
  try {
    const { r, g, b, a } = parseColor(c);
    if (a >= 1) return c.slice(0, 7).toUpperCase();
    return `rgba(${r}, ${g}, ${b}, ${num(a)})`;
  } catch {
    return '#000000';
  }
}

/** Cor do formato → par SVG (`#RRGGBB` + opacidade 0..1). */
export function svgColor(c: Color): { color: string; opacity: number } {
  try {
    const { a } = parseColor(c);
    return { color: c.slice(0, 7).toUpperCase(), opacity: a };
  } catch {
    return { color: '#000000', opacity: 1 };
  }
}

/** Mistura duas cores (`t` = 0 → `a`, 1 → `b`), preservando o alfa de `a`. */
export function mixColor(a: Color, b: Color, t: number): Color {
  try {
    const ca = parseColor(a);
    const cb = parseColor(b);
    const h = (n: number): string =>
      Math.max(0, Math.min(255, Math.round(n)))
        .toString(16)
        .toUpperCase()
        .padStart(2, '0');
    const mix = (x: number, y: number): number => x + (y - x) * t;
    const alpha = mix(ca.a, cb.a);
    const aa = Math.round(alpha * 255);
    return `#${h(mix(ca.r, cb.r))}${h(mix(ca.g, cb.g))}${h(mix(ca.b, cb.b))}${aa >= 255 ? '' : h(aa)}`;
  } catch {
    return a;
  }
}

export function html<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  return el;
}

export function svg<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Readonly<Record<string, string | number>> = {},
): SVGElementTagNameMap[K] {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, typeof v === 'number' ? num(v) : v);
  return el;
}

/** Escreve propriedades CSS (inclusive com prefixo de fornecedor) num elemento. */
export function setCss(el: HTMLElement | SVGElement, props: Readonly<Record<string, string | null | undefined>>): void {
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === '') el.style.removeProperty(k);
    else el.style.setProperty(k, v);
  }
}

/** Posiciona um elemento absoluto em pt (= px CSS no palco). */
export function placeBox(el: HTMLElement, x: number, y: number, w: number, h: number): void {
  el.style.left = px(x);
  el.style.top = px(y);
  el.style.width = px(Math.max(0, w));
  el.style.height = px(Math.max(0, h));
}
