/**
 * Efeitos de forma (FORMATO §6.1, `Effects`) em CSS/SVG e a câmera 3D (`scene3d`).
 *
 * - `outerShadow` → `drop-shadow()` (desfoque CSS = `blur` do OOXML); `rotateWithShape: false`
 *   desconta a rotação/espelhamento acumulados do deslocamento.
 * - Sombra em PERSPECTIVA (`sx/sy/kx/ky` fora do padrão — a sombra "deitada no chão": 269 imagens
 *   do ep1, 79 do ep2, 389 do JANTAR, todas em `p:pic`): camada própria por baixo da pintura =
 *   cópia da pintura → silhueta colorida e desfocada (filtro SVG) → escala/inclinação em torno
 *   do ponto `align` → deslocamento (`perspectiveShadowCss`). Em grupos e em texto, aproximada
 *   pelo `drop-shadow()` comum.
 * - `glow` → dois `drop-shadow(0 0 r)`.
 * - `softEdge` → filtro SVG (erosão + desfoque do alfa) em formas; máscara CSS em imagens
 *   retangulares (barato no celular).
 * - `innerShadow` → filtro SVG pelo alfa: nos caminhos (formas) e numa camada em volta da imagem
 *   recortada (as 75 fotos com sombra interna do SUB: ep1 s696–719, ep2 s317–349 e s1119).
 * - `reflection` → `-webkit-box-reflect` (Chromium/WebKit; o alvo é Android/Chromium).
 * - `scene3d` → CSS 3D: ortográfica/isométrica/oblíqua = rotações sem perspectiva (projeção
 *   afim); `perspective*` = `perspective()` com o `fov`. Câmeras sem `a:rot` usam a rotação do
 *   PRESET (tabela abaixo). Convenção e tabela CALIBRADAS nos renders do PowerPoint (ver
 *   `scene3dTransform`).
 */
import type { Effects, Glow, InnerShadow, OuterShadow, Reflection, Scene3D } from '@vnbobo/format';
import { cssColor, num, px, svg } from './css.ts';
import type { Defs } from './paint.ts';

/** Matriz linear 2×2 `[a, b, c, d]` (mesma ordem de `Matrix2D` sem a translação). */
export type Linear2 = readonly [number, number, number, number];

/** Inversa de uma matriz linear (singular → identidade). */
export function invertLinear([a, b, c, d]: Linear2): Linear2 {
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 1];
  return [d / det, -b / det, -c / det, a / det];
}

/** Deslocamento da sombra no referencial LOCAL do elemento. */
export function shadowOffset(
  s: { dist: number; dir: number },
  world: Linear2,
  rotateWithShape: boolean,
): [number, number] {
  const r = (s.dir * Math.PI) / 180;
  const dx = s.dist * Math.cos(r);
  const dy = s.dist * Math.sin(r);
  if (rotateWithShape) return [dx, dy];
  const [a, b, c, d] = invertLinear(normalizeLinear(world));
  return [a * dx + c * dy, b * dx + d * dy];
}

/** Remove a escala (fica só rotação/espelhamento) para que a distância continue em pt. */
function normalizeLinear([a, b, c, d]: Linear2): Linear2 {
  const sx = Math.hypot(a, b) || 1;
  const sy = Math.hypot(c, d) || 1;
  return [a / sx, b / sx, c / sy, d / sy];
}

export function dropShadowCss(s: OuterShadow, world: Linear2): string {
  const [dx, dy] = shadowOffset(s, world, s.rotateWithShape !== false);
  return `drop-shadow(${px(dx)} ${px(dy)} ${px(Math.max(0, s.blur))} ${cssColor(s.color)})`;
}

export function glowCss(g: Glow): string {
  const r = px(Math.max(0, g.radius / 2));
  const c = cssColor(g.color);
  return `drop-shadow(0 0 ${r} ${c}) drop-shadow(0 0 ${r} ${c})`;
}

/** Filtro SVG de borda suave (para formas e para imagens com máscara não retangular). */
export function softEdgeFilter(defs: Defs, radius: number): string {
  const id = defs.id('se');
  const f = svg(defs.doc, 'filter', {
    id,
    x: '-10%',
    y: '-10%',
    width: '120%',
    height: '120%',
    'color-interpolation-filters': 'sRGB',
  });
  f.appendChild(
    svg(defs.doc, 'feMorphology', { in: 'SourceAlpha', operator: 'erode', radius: radius / 2, result: 'e' }),
  );
  f.appendChild(svg(defs.doc, 'feGaussianBlur', { in: 'e', stdDeviation: radius / 4, result: 'b' }));
  f.appendChild(svg(defs.doc, 'feComposite', { in: 'SourceGraphic', in2: 'b', operator: 'in' }));
  defs.el.appendChild(f);
  return id;
}

/** Máscara CSS de borda suave numa caixa retangular. */
export function softEdgeMaskCss(radius: number): string {
  const r = px(radius);
  return (
    `linear-gradient(to right, transparent, #000 ${r}, #000 calc(100% - ${r}), transparent), ` +
    `linear-gradient(to bottom, transparent, #000 ${r}, #000 calc(100% - ${r}), transparent)`
  );
}

/**
 * Filtro SVG de sombra interna (`innerShdw`): o alfa INVERTIDO (o que está fora da forma),
 * desfocado e deslocado, recortado pela forma. A região do filtro precisa de folga FORA da
 * caixa de pelo menos 3σ + distância (σ = blur / 2), senão a sombra sai fraca: `box` (pt) dimensiona
 * a folga (as sombras internas das fotos do ep2 têm blur 100 pt em caixas de ~230 × 156).
 */
export function innerShadowFilter(defs: Defs, s: InnerShadow, box?: { w: number; h: number }): string {
  const id = defs.id('is');
  const r = (s.dir * Math.PI) / 180;
  const c = cssColor(s.color);
  const margin = 1.5 * Math.max(0, s.blur) + Math.abs(s.dist) + 1;
  const fx = Math.max(0.1, box && box.w > 0 ? margin / box.w : 0.1);
  const fy = Math.max(0.1, box && box.h > 0 ? margin / box.h : 0.1);
  const f = svg(defs.doc, 'filter', {
    id,
    x: `${num(-fx * 100)}%`,
    y: `${num(-fy * 100)}%`,
    width: `${num((1 + 2 * fx) * 100)}%`,
    height: `${num((1 + 2 * fy) * 100)}%`,
  });
  f.appendChild(svg(defs.doc, 'feComponentTransfer', { in: 'SourceAlpha', result: 'inv' })).appendChild(
    svg(defs.doc, 'feFuncA', { type: 'table', tableValues: '1 0' }),
  );
  f.appendChild(svg(defs.doc, 'feGaussianBlur', { in: 'inv', stdDeviation: s.blur / 2, result: 'blur' }));
  f.appendChild(
    svg(defs.doc, 'feOffset', { in: 'blur', dx: s.dist * Math.cos(r), dy: s.dist * Math.sin(r), result: 'off' }),
  );
  f.appendChild(svg(defs.doc, 'feFlood', { 'flood-color': c, result: 'color' }));
  f.appendChild(svg(defs.doc, 'feComposite', { in: 'color', in2: 'off', operator: 'in', result: 'sh' }));
  f.appendChild(svg(defs.doc, 'feComposite', { in: 'sh', in2: 'SourceAlpha', operator: 'in', result: 'inner' }));
  const merge = svg(defs.doc, 'feMerge');
  merge.appendChild(svg(defs.doc, 'feMergeNode', { in: 'SourceGraphic' }));
  merge.appendChild(svg(defs.doc, 'feMergeNode', { in: 'inner' }));
  f.appendChild(merge);
  defs.el.appendChild(f);
  return id;
}

/** `-webkit-box-reflect` do reflexo (a máscara é aplicada antes de espelhar: base = perto da forma). */
export function reflectionCss(r: Reflection): string {
  const st = Math.max(0, Math.min(1, r.startAlpha));
  const en = Math.max(0, Math.min(1, r.endAlpha));
  return (
    `below ${px(Math.max(0, r.dist))} linear-gradient(to top, rgba(0,0,0,${num(st)}) ${num(r.startPos * 100)}%, ` +
    `rgba(0,0,0,${num(en)}) ${num(r.endPos * 100)}%)`
  );
}

/**
 * Filtros CSS de um objeto (sombra externa e brilho), na ordem em que o PowerPoint compõe:
 * brilho por baixo da sombra. `world` = parte linear da matriz no slide (para
 * `rotateWithShape: false`). `skipPerspectiveShadow`: a sombra em perspectiva é desenhada
 * numa camada própria (`perspectiveShadowCss`) e fica fora dos filtros.
 */
export function cssEffectFilters(fx: Effects | undefined, world: Linear2, skipPerspectiveShadow = false): string[] {
  const out: string[] = [];
  if (!fx) return out;
  if (fx.glow && fx.glow.radius > 0) out.push(glowCss(fx.glow));
  if (fx.outerShadow && !(skipPerspectiveShadow && isPerspectiveShadow(fx.outerShadow)))
    out.push(dropShadowCss(fx.outerShadow, world));
  return out;
}

// ---------------------------------------------------------------------------
// Sombra em perspectiva
// ---------------------------------------------------------------------------

/** Sombra com escala/inclinação fora do padrão (`sx`, `sy` ≠ 1 ou `kx`, `ky` ≠ 0). */
export function isPerspectiveShadow(s: OuterShadow): boolean {
  return (s.sx ?? 1) !== 1 || (s.sy ?? 1) !== 1 || (s.kx ?? 0) !== 0 || (s.ky ?? 0) !== 0;
}

/**
 * Filtro SVG que troca o desenho pela SILHUETA (alfa) na cor da sombra, desfocada
 * (`stdDeviation` = blur / 2, a mesma conta do `drop-shadow()` do CSS).
 */
export function silhouetteFilter(defs: Defs, color: string, blur: number): string {
  const id = defs.id('ps');
  // região folgada: a sombra inclinada sai da caixa do objeto (kx 20° desloca o topo 0,36 × altura)
  const f = svg(defs.doc, 'filter', {
    id,
    x: '-100%',
    y: '-100%',
    width: '300%',
    height: '300%',
    'color-interpolation-filters': 'sRGB',
  });
  const { r, g, b, a } = (() => {
    const m = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})?$/.exec(color);
    if (!m) return { r: 0, g: 0, b: 0, a: 1 };
    const h = (x: string | undefined): number => Number.parseInt(x ?? 'FF', 16);
    return { r: h(m[1]), g: h(m[2]), b: h(m[3]), a: h(m[4]) / 255 };
  })();
  f.appendChild(svg(defs.doc, 'feFlood', { 'flood-color': `rgb(${r}, ${g}, ${b})`, 'flood-opacity': a, result: 'c' }));
  f.appendChild(svg(defs.doc, 'feComposite', { in: 'c', in2: 'SourceAlpha', operator: 'in', result: 's' }));
  if (blur > 0) f.appendChild(svg(defs.doc, 'feGaussianBlur', { in: 's', stdDeviation: blur / 2 }));
  defs.el.appendChild(f);
  return id;
}

const ALIGN_POINT: Readonly<Record<string, readonly [number, number]>> = {
  tl: [0, 0],
  t: [0.5, 0],
  tr: [1, 0],
  l: [0, 0.5],
  ctr: [0.5, 0.5],
  r: [1, 0.5],
  bl: [0, 1],
  b: [0.5, 1],
  br: [1, 1],
};

/**
 * Transformação CSS da camada de sombra em perspectiva, no referencial LOCAL do objeto
 * (caixa `w × h`):
 *
 *   origem = ponto `align` da caixa (padrão `b`);  M = S(sx, sy) · K(kx, ky)
 *   (a inclinação primeiro, depois a escala — conferido no ep2 s505: a sombra de `sy` 23 %,
 *   `kx` 20° deita PARA A ESQUERDA e se estende ~0,36 × a altura); depois o deslocamento
 *   `dist`/`dir`. Com `rotateWithShape: false` (o caso de todos os 737 dos jogos) M e o
 *   deslocamento valem no referencial do SLIDE: M_local = N⁻¹ · M · N, com N = rotação/espelho
 *   acumulados do objeto, e o ponto `align` é o canto do slide (ex. "baixo-direita" na tela).
 */
export function perspectiveShadowCss(
  s: OuterShadow,
  world: Linear2,
  w: number,
  h: number,
): { origin: string; transform: string } {
  const rad = (d: number): number => (d * Math.PI) / 180;
  const sx = s.sx ?? 1;
  const sy = s.sy ?? 1;
  const tkx = Math.tan(rad(s.kx ?? 0));
  const tky = Math.tan(rad(s.ky ?? 0));
  // M = S·K = [[sx, sx·tkx], [sy·tky, sy]] em [a, b, c, d] = [M00, M10, M01, M11]
  let m: Linear2 = [sx, sy * tky, sx * tkx, sy];
  let [ax, ay] = ALIGN_POINT[s.align ?? 'b'] ?? [0.5, 1];
  const rotate = s.rotateWithShape !== false;
  if (!rotate) {
    const n = normalizeLinear(world);
    const ni = invertLinear(n);
    m = mulLinear(ni, mulLinear(m, n));
    // canto do slide → ponto local: direção (ax − ½, ay − ½) desfeita da rotação/espelho
    const vx = ax - 0.5;
    const vy = ay - 0.5;
    ax = 0.5 + ni[0] * vx + ni[2] * vy;
    ay = 0.5 + ni[1] * vx + ni[3] * vy;
  }
  const [dx, dy] = shadowOffset(s, world, rotate);
  const t: string[] = [];
  if (dx || dy) t.push(`translate(${px(dx)}, ${px(dy)})`);
  t.push(`matrix(${m.map(num).join(', ')}, 0, 0)`);
  return { origin: `${px(ax * w)} ${px(ay * h)}`, transform: t.join(' ') };
}

/** Produto de matrizes lineares 2×2 (`[a, b, c, d]` = colunas (a, b) e (c, d)). */
export function mulLinear([a1, b1, c1, d1]: Linear2, [a2, b2, c2, d2]: Linear2): Linear2 {
  return [a1 * a2 + c1 * b2, b1 * a2 + d1 * b2, a1 * c2 + c1 * d2, b1 * c2 + d1 * d2];
}

/** Rotação CSS `rotate(deg)` (horária na tela, y para baixo) como matriz linear. */
export function rotationLinear(deg: number): Linear2 {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c, s, -s, c];
}

/** Aplica uma matriz linear a um vetor. */
export function applyLinear([a, b, c, d]: Linear2, x: number, y: number): [number, number] {
  return [a * x + c * y, b * x + d * y];
}

// ---------------------------------------------------------------------------
// Câmera 3D
// ---------------------------------------------------------------------------

/**
 * Rotação implícita (graus: lat, lon, rev) dos presets de câmera quando o XML não traz
 * `a:rot`: os valores de "Rotação 3D" do PowerPoint (X = lon, Y = lat, Z = rev).
 *
 * Na projeção ortográfica só importam |lat|, |lon| e o sinal de sin(lat)·sin(lon) (com a
 * convenção de `scene3dTransform`). CALIBRADO nos renders do PowerPoint (sub_ep2):
 * - `isometricOffAxis2Left` (faixa do s5 e logo do s513): horizontais DESCEM para a direita;
 * - `isometricOffAxis1Right` (cubo e rótulo do s44): compressão horizontal ≈ 0,93 e inclinação
 *   −0,12 (sobem) — a tabela antiga (lon 296°, compressão 0,44) estava errada; `OffAxis1Left`
 *   por simetria;
 * - `isometricRightUp` (escudo do s454): compressões 0,73 × 0,81 e horizontais SUBINDO — os
 *   nomes Up/Down da tabela antiga estavam trocados ("Right Up" = o lado direito sobe).
 * Os demais presets ficam sem caso real para conferir [A VERIFICAR na fidelidade T12].
 */
export const CAMERA_PRESETS: Readonly<Record<string, readonly [number, number, number]>> = {
  orthographicFront: [0, 0, 0],
  perspectiveFront: [0, 0, 0],
  isometricLeftDown: [324.74, 45, 0],
  isometricLeftUp: [35.26, 45, 0],
  isometricRightDown: [324.74, 315, 0],
  isometricRightUp: [35.26, 315, 0],
  isometricTopDown: [54.74, 0, 315],
  isometricTopUp: [305.26, 0, 45],
  isometricBottomDown: [54.74, 0, 45],
  isometricBottomUp: [305.26, 0, 315],
  isometricOffAxis1Left: [342, 334, 0],
  isometricOffAxis1Right: [342, 26, 0],
  isometricOffAxis1Top: [301.3, 306.5, 57.6],
  isometricOffAxis2Left: [18, 26, 0],
  isometricOffAxis2Right: [18, 334, 0],
  isometricOffAxis2Top: [301.3, 53.5, 302.4],
  isometricOffAxis3Left: [342, 64, 0],
  isometricOffAxis3Right: [342, 296, 0],
  isometricOffAxis3Bottom: [58.7, 306.5, 302.4],
  isometricOffAxis4Left: [342, 26, 0],
  isometricOffAxis4Right: [342, 334, 0],
  isometricOffAxis4Bottom: [58.7, 53.5, 57.6],
  obliqueTopLeft: [0, 0, 0],
  obliqueTop: [0, 0, 0],
  obliqueTopRight: [0, 0, 0],
  obliqueLeft: [0, 0, 0],
  obliqueRight: [0, 0, 0],
  obliqueBottomLeft: [0, 0, 0],
  obliqueBottom: [0, 0, 0],
  obliqueBottomRight: [0, 0, 0],
  perspectiveLeft: [0, 20, 0],
  perspectiveRight: [0, 340, 0],
  perspectiveAbove: [340, 0, 0],
  perspectiveBelow: [20, 0, 0],
  perspectiveAboveLeftFacing: [337.3, 33.4, 0],
  perspectiveAboveRightFacing: [337.3, 326.6, 0],
  perspectiveContrastingLeftFacing: [10.4, 43.9, 356.4],
  perspectiveContrastingRightFacing: [10.4, 316.1, 3.6],
  perspectiveHeroicLeftFacing: [10.3, 34.5, 356.5],
  perspectiveHeroicRightFacing: [10.3, 325.5, 3.5],
  perspectiveHeroicExtremeLeftFacing: [8.3, 34.6, 357.2],
  perspectiveHeroicExtremeRightFacing: [8.3, 325.4, 2.8],
  perspectiveRelaxed: [309.6, 0, 0],
  perspectiveRelaxedModerately: [324.8, 0, 0],
};

/** Campo de visão padrão (graus) das câmeras em perspectiva sem `fov`. */
export const DEFAULT_CAMERA_FOV = 45;

function normDeg(a: number): number {
  const r = a % 360;
  return r > 180 ? r - 360 : r < -180 ? r + 360 : r;
}

/**
 * Transformação CSS 3D de uma câmera (`transform-origin` = centro do objeto). `null` = câmera
 * frontal sem rotação (nada a fazer). `stageH` = altura do palco (pt), referência da distância
 * da perspectiva.
 *
 * Convenção (CALIBRADA nos renders do PowerPoint — o objeto gira ao CONTRÁRIO da câmera):
 *
 *   perspective(d) rotateZ(−rev) rotateX(−lat) rotateY(−lon)
 *
 * (CSS aplica da direita para a esquerda: primeiro lon, depois lat, depois rev.) Evidências:
 * texto 3D do ep3 s132 (lat 15, lon 340: a linha de base SOBE para a direita), cartas
 * isométricas do ep1 s119/ep2 s505 (lon 347 sobe, lon 12 desce) e a carta em perspectiva do
 * ep1 s163 (lat 327,6, lon 329, rev 10): ajuste dos 4 cantos com erro RMS de 7,9 pt — o melhor
 * das 48 ordens/sinais entre os que acertam as inclinações dos casos ortográficos (o seguinte: 11,3 pt).
 *
 * Perspectiva: d = (stageH / 2) / tan(fov / 2) — a câmera "enquadra" a altura do palco
 * (fov 45° → 652 pt no palco de 540; o ajuste do s163 dá o mínimo em d ≈ 700–750). [A VERIFICAR
 * na fidelidade T12 com outros tamanhos; uma distância proporcional ao OBJETO ficou pior
 * (RMS ≥ 17 pt com fov 45°).]
 */
export function scene3dTransform(s: Scene3D, stageH: number): string | null {
  const explicit = s.lat !== 0 || s.lon !== 0 || s.rev !== 0;
  const [lat, lon, rev] = explicit ? [s.lat, s.lon, s.rev] : (CAMERA_PRESETS[s.camera] ?? [0, 0, 0]);
  const rz = -normDeg(rev);
  const rx = -normDeg(lat);
  const ry = -normDeg(lon);
  const parts: string[] = [];
  if (rz) parts.push(`rotateZ(${num(rz)}deg)`);
  if (rx) parts.push(`rotateX(${num(rx)}deg)`);
  if (ry) parts.push(`rotateY(${num(ry)}deg)`);
  if (s.zoom !== undefined && s.zoom !== 1) parts.push(`scale(${num(s.zoom)})`);
  if (parts.length === 0) return null;
  if (s.camera.startsWith('perspective')) {
    const fov = Math.max(1, Math.min(179, s.fov ?? DEFAULT_CAMERA_FOV));
    const dist = Math.max(1, stageH) / 2 / Math.tan(((fov / 2) * Math.PI) / 180);
    parts.unshift(`perspective(${px(Math.max(dist, 1))})`);
  }
  return parts.join(' ');
}
