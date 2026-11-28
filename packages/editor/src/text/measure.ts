/**
 * MEDIDA do texto para o autoajuste (docs/EDITOR.md §7 regras 5 e 5b): `src/doc` é puro e não mede,
 * e o render não tem API de medida (pedido 13 ao T08, `measureTextHeight`) — então a interface monta
 * o objeto com o PRÓPRIO `@vnbobo/render` (mesma pilha de fontes, mesmo CSS do jogo) fora da tela e
 * mede a altura do conteúdo. Só funciona no navegador (sem layout — happy-dom/Node — devolve `null`
 * e o despacho segue sem medida).
 *
 * - `autofit: 'shape'` ("Redimensionar forma para ajustar o texto"): a altura que faz o texto caber
 *   no retângulo de texto do preset (grava junto no `setTextBody`, o render mantém a gravada).
 * - `autofit: 'normal'` ("Reduzir o texto quando houver excesso"): o maior `fontScale` (com a
 *   redução de entrelinha do PowerPoint) que cabe — o render usa o GRAVADO, sem recalcular.
 */
import { resolveGeometry } from '@vnbobo/geometry';
import { emptySlide, type Project, type Rect, type ShapeObject, type Slide, type TextBody } from '@vnbobo/format';
import { renderSlide, type AssetResolver } from '@vnbobo/render';

export interface TextFit {
  /** `shape`: altura nova da forma (pt). */
  h?: number;
  /** `normal`: escala e redução de entrelinha (1 / 0 = sem redução). */
  fontScale?: number;
  lineSpaceReduction?: number;
}

export interface TextMeasurer {
  /** Altura do CONTEÚDO do texto (pt) com o corpo dado e a largura da forma; `null` sem layout. */
  contentHeight(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody): number | null;
  /** Ajuste do autoajuste do corpo (`shape`/`normal`); `null` = nada a medir ou sem layout. */
  fit(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody): TextFit | null;
  dispose(): void;
}

/**
 * Passos do "Reduzir o texto" (escala, redução de entrelinha) — os valores que o PowerPoint grava
 * (`fontScale` 92500, 85000… e `lnSpcReduction` 10000/20000).
 */
export const SHRINK_STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0.925, 0.1],
  [0.85, 0.1],
  [0.775, 0.2],
  [0.7, 0.2],
  [0.625, 0.2],
  [0.55, 0.2],
  [0.475, 0.2],
  [0.4, 0.2],
  [0.325, 0.2],
  [0.25, 0.2],
];

/** Folga (pt) para "cabe": arredondamento de layout. */
const FIT_SLACK = 0.5;

/** Retângulo de texto do preset/forma livre na caixa `w × h` (retângulo se o preset falhar). */
export function textRectOf(geometry: ShapeObject['geometry'], w: number, h: number): Rect {
  try {
    return resolveGeometry(geometry, w, h).textRect;
  } catch {
    return { x: 0, y: 0, w, h };
  }
}

/** Altura útil (pt) do texto na caixa: retângulo de texto menos as margens. */
export function innerTextHeight(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody, h = o.h): number {
  return textRectOf(o.geometry, o.w, h).h - body.insets.t - body.insets.b;
}

export interface MeasurerOptions {
  project: Pick<Project, 'stage' | 'fonts'>;
  assets: AssetResolver;
  document?: Document;
}

export function createTextMeasurer(opts: MeasurerOptions): TextMeasurer {
  const doc = opts.document ?? globalThis.document;
  let host: HTMLDivElement | null = null;
  const container = (): HTMLDivElement => {
    if (host?.isConnected) return host;
    host = doc.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.dataset['nvMeasure'] = 'text';
    const s = host.style;
    s.position = 'fixed';
    s.left = '-30000px';
    s.top = '0';
    s.width = `${opts.project.stage.w}px`;
    s.height = `${opts.project.stage.h}px`;
    s.visibility = 'hidden';
    s.pointerEvents = 'none';
    doc.body.appendChild(host);
    return host;
  };

  function contentHeight(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody): number | null {
    if (body.vert && body.vert !== 'horz') return null;
    const { rot: _rot, scene3d: _s3d, ...flat } = body;
    void _rot;
    void _s3d;
    const shape: ShapeObject = {
      id: 'medida.s1/1',
      name: '',
      kind: 'shape',
      x: 0,
      y: 0,
      w: o.w,
      h: o.h,
      geometry: o.geometry,
      fill: { type: 'none' },
      text: flat,
    };
    const slide: Slide = { ...emptySlide('medida.s1'), background: { type: 'none' }, objects: [shape] };
    const view = renderSlide(container(), slide, { project: opts.project, assets: opts.assets, mode: 'still' });
    try {
      const el = view.root.querySelector<HTMLElement>('.nv-text');
      if (!el || !(el.getBoundingClientRect().width > 0)) return null;
      const host2 = el.querySelector<HTMLElement>(':scope > div:not(.nv-p)');
      const ps = [...(host2 ?? el).children].filter((c) => c.classList.contains('nv-p')) as HTMLElement[];
      const first = ps[0];
      const last = ps[ps.length - 1];
      if (!first || !last) return 0;
      const view0 = doc.defaultView;
      const margin = (e: HTMLElement, side: 'marginTop' | 'marginBottom'): number =>
        parseFloat(view0?.getComputedStyle(e)[side] ?? '0') || 0;
      const top = first.getBoundingClientRect().top - margin(first, 'marginTop');
      const bottom = last.getBoundingClientRect().bottom + margin(last, 'marginBottom');
      return Math.max(0, bottom - top);
    } finally {
      view.dispose();
    }
  }

  function fit(o: Pick<ShapeObject, 'w' | 'h' | 'geometry'>, body: TextBody): TextFit | null {
    if (body.autofit === 'shape') {
      const need = contentHeight(o, body);
      if (need === null) return null;
      let h = o.h;
      for (let k = 0; k < 4; k++) {
        const tr = textRectOf(o.geometry, o.w, h);
        const delta = need - (tr.h - body.insets.t - body.insets.b);
        if (Math.abs(delta) < 0.01) break;
        // retângulo de texto proporcional à altura (presets): o passo em `h` = delta / (tr.h / h)
        const k2 = h > 0 && tr.h > 0 ? tr.h / h : 1;
        h = Math.max(body.insets.t + body.insets.b, h + delta / k2);
      }
      return { h: Math.round(h * 100) / 100 };
    }
    if (body.autofit === 'normal') {
      const avail = innerTextHeight(o, body);
      let chosen: readonly [number, number] = SHRINK_STEPS[SHRINK_STEPS.length - 1] as readonly [number, number];
      for (const step of SHRINK_STEPS) {
        const [fontScale, lineSpaceReduction] = step;
        const trial: TextBody = { ...body, fontScale, lineSpaceReduction };
        const hgt = contentHeight(o, trial);
        if (hgt === null) return null;
        if (hgt <= avail + FIT_SLACK) {
          chosen = step;
          break;
        }
      }
      return { fontScale: chosen[0], lineSpaceReduction: chosen[1] };
    }
    return null;
  }

  return {
    contentHeight,
    fit,
    dispose() {
      host?.remove();
      host = null;
    },
  };
}

/** Corpo com o ajuste medido aplicado (`normal`: escala/entrelinha; 1/0 saem do JSON). */
export function withFit(body: TextBody, fit: TextFit | null): TextBody {
  if (!fit || body.autofit !== 'normal' || fit.fontScale === undefined) return body;
  const out: TextBody = { ...body };
  if (fit.fontScale >= 1) delete out.fontScale;
  else out.fontScale = fit.fontScale;
  if (!fit.lineSpaceReduction) delete out.lineSpaceReduction;
  else out.lineSpaceReduction = fit.lineSpaceReduction;
  return out;
}
