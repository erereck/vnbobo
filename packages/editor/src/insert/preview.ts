/**
 * PRÉVIA do que as ferramentas `insert`/`draw` estão criando (o contorno da forma, a linha, o traço
 * da Forma Livre) — fora do documento e da história: um `<g>` próprio no SVG da camada de edição do
 * palco (`[data-testid="selection-overlay"]`, `viewBox` = palco em pt), com traço sem escala. O palco
 * não tem camada desta área (PLANO_F4 §3: o E08 tem só as ferramentas) — pedido 2 no CONTRACT; até lá
 * a prévia entra como filho próprio desse SVG e sai no fim do gesto.
 */
import { resolveGeometry } from '@vnbobo/geometry';
import type { Geometry, Point, Rect } from '@vnbobo/format';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ATTR = 'data-insert-preview';
/** Cor da prévia (o azul da seleção do Office). */
export const PREVIEW_COLOR = '#2F6FBA';

function overlay(doc: Document = document): SVGSVGElement | null {
  return doc.querySelector<SVGSVGElement>('[data-testid="slide-canvas"] [data-testid="selection-overlay"]');
}

function group(doc: Document = document): SVGGElement | null {
  const svg = overlay(doc);
  if (!svg) return null;
  let g = svg.querySelector<SVGGElement>(`g[${ATTR}]`);
  if (!g) {
    g = doc.createElementNS(SVG_NS, 'g') as SVGGElement;
    g.setAttribute(ATTR, '');
    g.setAttribute('pointer-events', 'none');
    svg.appendChild(g);
  }
  return g;
}

function path(d: string, dashed = false): SVGPathElement {
  const p = document.createElementNS(SVG_NS, 'path') as SVGPathElement;
  p.setAttribute('d', d);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', PREVIEW_COLOR);
  p.setAttribute('stroke-width', '1.25');
  p.setAttribute('vector-effect', 'non-scaling-stroke');
  if (dashed) p.setAttribute('stroke-dasharray', '4 3');
  return p;
}

/** Contorno de uma forma (preset ou livre) na caixa, com os espelhos. */
export function previewShape(geometry: Geometry, box: Rect, flips: { flipH?: boolean; flipV?: boolean } = {}): void {
  const g = group();
  if (!g) return;
  g.replaceChildren();
  const w = Math.max(box.w, 0.01);
  const h = Math.max(box.h, 0.01);
  let paths: string[];
  try {
    paths = resolveGeometry(geometry, w, h).paths.map((p) => p.d);
  } catch {
    paths = [`M0,0 L${w},0 L${w},${h} L0,${h} Z`];
  }
  const inner = document.createElementNS(SVG_NS, 'g');
  const sx = flips.flipH ? -1 : 1;
  const sy = flips.flipV ? -1 : 1;
  inner.setAttribute(
    'transform',
    `translate(${box.x + w / 2} ${box.y + h / 2}) scale(${sx} ${sy}) translate(${-w / 2} ${-h / 2})`,
  );
  for (const d of paths) inner.appendChild(path(d));
  g.appendChild(inner);
  // a caixa tracejada, como o PowerPoint mostra ao arrastar
  if (box.w > 0 && box.h > 0) g.appendChild(path(`M${box.x},${box.y} h${box.w} v${box.h} h${-box.w} Z`, true));
}

/** Traço da Forma Livre (pontos do palco) e, opcional, a linha elástica até o mouse. */
export function previewStroke(points: readonly Point[], rubber?: Point): void {
  const g = group();
  if (!g) return;
  g.replaceChildren();
  if (!points.length) return;
  const all = rubber ? [...points, rubber] : points;
  const d = all.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ');
  g.appendChild(path(d));
}

/** Tira a prévia. */
export function clearPreview(): void {
  const svg = overlay();
  svg?.querySelector(`g[${ATTR}]`)?.remove();
}
