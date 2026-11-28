/**
 * Seleção pela GEOMETRIA PINTADA (docs/EDITOR.md §5.4), como no PowerPoint: o clique no miolo
 * vazio de uma forma sem preenchimento passa para o que está embaixo; fora da elipse (mas dentro
 * da caixa) não pega a elipse. Mesma regra do teste de toque do render (FORMATO §6, `paintedAt`
 * interno do `@vnbobo/render`), sem olhar interação:
 *
 * - imagem prona válida (`raster`) = caixa do raster; `hit: 'bounds'`, controle e área de toque
 *   = caixa;
 * - imagem/mídia = caixa (ignora o alfa, como o PowerPoint), ou a máscara (`geometry`) se não for
 *   retângulo;
 * - forma com preenchimento (qualquer alfa, inclusive 0 — o "botão invisível") = geometria; com
 *   contorno = perto do traço; com texto visível = o retângulo do texto;
 * - forma sem preenchimento, sem contorno e sem texto (caixa vazia) = caixa (senão nunca seria
 *   clicável no editor).
 *
 * Contorno local do Pedido 4 (`SlideView.paintedAt` público no render): caminhos da
 * `@vnbobo/geometry` (os mesmos que o render desenha) testados com `Path2D` +
 * `isPointInPath`/`isPointInStroke` do navegador, memoizados pela referência do objeto
 * (congelado). Sem `Path2D` (Node/happy-dom) devolve `null` e o chamador usa a caixa.
 */
import { OOXML_DEFAULTS, type Rect, type SceneObject } from '@vnbobo/format';
import { resolveGeometry } from '@vnbobo/geometry';

/** Tolerância mínima (pt) para pegar o contorno — a do teste de toque do render. */
export const STROKE_PICK_TOLERANCE_PT = 3;

interface Painted {
  fill: Path2D[];
  stroke: Path2D[];
  text: Rect | null;
}

const memo = new WeakMap<object, Painted | null>();
let context2d: CanvasRenderingContext2D | null | undefined;

function ctx(): CanvasRenderingContext2D | null {
  if (context2d !== undefined) return context2d;
  try {
    context2d =
      typeof Path2D === 'function' && typeof document !== 'undefined'
        ? (document.createElement('canvas').getContext('2d') ?? null)
        : null;
  } catch {
    context2d = null;
  }
  return context2d;
}

/** Desliga/força o contexto 2D (testes). */
export function setPaintContextForTests(c: CanvasRenderingContext2D | null | undefined): void {
  context2d = c;
}

const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;

function hasVisibleText(o: SceneObject): boolean {
  if (o.kind !== 'shape' || !o.text) return false;
  return o.text.paragraphs.some((p) => p.runs.some((r) => /\S/u.test(r.text)));
}

function textRectOf(o: SceneObject, textRect: Rect): Rect | null {
  if (o.kind !== 'shape' || !o.text || !hasVisibleText(o)) return null;
  const ins = o.text.insets ?? OOXML_DEFAULTS.textInsets;
  return {
    x: textRect.x + ins.l,
    y: textRect.y + ins.t,
    w: Math.max(0, textRect.w - ins.l - ins.r),
    h: Math.max(0, textRect.h - ins.t - ins.b),
  };
}

function build(o: SceneObject): Painted | null {
  const geometry = 'geometry' in o ? o.geometry : undefined;
  if (!geometry) return null;
  try {
    const g = resolveGeometry(geometry, o.w, o.h);
    return {
      fill: g.paths.filter((p) => p.fill !== 'none').map((p) => new Path2D(p.d)),
      stroke: g.paths.filter((p) => p.stroke).map((p) => new Path2D(p.d)),
      text: textRectOf(o, g.textRect),
    };
  } catch {
    return null;
  }
}

function paintedOf(o: SceneObject): Painted | null {
  if (memo.has(o)) return memo.get(o) ?? null;
  const p = build(o);
  memo.set(o, p);
  return p;
}

/**
 * O ponto `(x, y)` (caixa LOCAL do objeto, pré-espelho) está na área pintada? `null` = não dá para
 * saber aqui (sem `Path2D`, geometria desconhecida): o chamador decide pela caixa.
 */
export function paintedAt(o: SceneObject, x: number, y: number, tolPt = STROKE_PICK_TOLERANCE_PT): boolean | null {
  const box: Rect = { x: 0, y: 0, w: o.w, h: o.h };
  const raster = 'raster' in o ? o.raster : undefined;
  if (raster && !raster.stale) return inRect(raster.box ?? box, x, y);
  if (o.hit === 'bounds' || o.kind === 'control' || o.kind === 'hotspot') return inRect(box, x, y);
  if (o.kind === 'group') return null;
  if (o.kind === 'image' || o.kind === 'media') {
    const g = o.geometry;
    if (!g || ('preset' in g && g.preset === 'rect')) return inRect(box, x, y);
  }
  const c = ctx();
  if (!c) return null;
  const p = paintedOf(o);
  if (!p) return null;
  if (o.kind === 'image' || o.kind === 'media') return p.fill.some((f) => c.isPointInPath(f, x, y, 'evenodd'));
  if (o.kind !== 'shape') return null;
  const filled = o.fill.type !== 'none';
  if (filled && p.fill.some((f) => c.isPointInPath(f, x, y, 'evenodd'))) return true;
  if (o.line && p.stroke.length) {
    c.lineWidth = 2 * Math.max(o.line.width / 2, tolPt);
    if (p.stroke.some((s) => c.isPointInStroke(s, x, y))) return true;
  }
  if (p.text && inRect(p.text, x, y)) return true;
  // caixa vazia (sem preenchimento, contorno nem texto): clicável pela caixa
  if (!filled && !o.line && !p.text) return inRect(box, x, y);
  return false;
}
