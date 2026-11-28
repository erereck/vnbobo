/**
 * Palco: camada de `stage.w × stage.h` px CSS (1 px = 1 pt) escalada como um todo dentro do
 * `host` (faixas na cor `letterboxColor`). Mesma conta de `fitStage` do formato.
 */
import { fitStage, type Project, type StageFit } from '@vnbobo/format';
import { cssColor, ensureBaseStyles, html, num, px } from './css.ts';
import type { Stage } from './index.ts';

export function createStage(
  host: HTMLElement,
  project: Pick<Project, 'stage'>,
  opts: { letterboxColor?: string } = {},
): Stage {
  const doc = host.ownerDocument;
  ensureBaseStyles(doc);
  const { w, h } = project.stage;
  const saved = {
    position: host.style.position,
    overflow: host.style.overflow,
    background: host.style.backgroundColor,
  };
  if (!host.style.position || host.style.position === 'static') host.style.position = 'relative';
  host.style.overflow = 'hidden';
  host.style.backgroundColor = opts.letterboxColor ? cssColor(opts.letterboxColor) : '#000000';
  const layer = html(doc, 'div', 'nv-stage');
  layer.style.position = 'absolute';
  layer.style.left = '0';
  layer.style.top = '0';
  layer.style.width = px(w);
  layer.style.height = px(h);
  layer.style.overflow = 'hidden';
  layer.style.transformOrigin = '0 0';
  host.appendChild(layer);
  let fit: StageFit = fitStage(host.clientWidth || w, host.clientHeight || h, { w, h });
  let destroyed = false;

  const apply = (): void => {
    layer.style.transform = `translate(${px(fit.offsetX)}, ${px(fit.offsetY)}) scale(${num(fit.scale)})`;
  };
  apply();

  return {
    host,
    layer,
    fit(viewportW: number, viewportH: number): StageFit {
      fit = fitStage(viewportW, viewportH, { w, h });
      if (!destroyed) apply();
      return fit;
    },
    toStage(clientX: number, clientY: number): { x: number; y: number } {
      const r = host.getBoundingClientRect();
      const s = fit.scale || 1;
      return { x: (clientX - r.left - fit.offsetX) / s, y: (clientY - r.top - fit.offsetY) / s };
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      layer.remove();
      host.style.position = saved.position;
      host.style.overflow = saved.overflow;
      host.style.backgroundColor = saved.background;
    },
  };
}
