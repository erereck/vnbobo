/**
 * FILTRO DO SLIDE ao vivo (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2.3): o clima da cena inteira (memória,
 * noite, terror, VHS…) desenhado com CSS sobre o palco, igual no player, no palco do editor e nas miniaturas.
 *
 * Estrutura montada por `renderSlide` quando `resolveSlideFilter(slide.filter)` ≠ null (e o slide NÃO é sobreposição):
 *
 * ```
 * div.nv-slide (isolation: isolate)
 *   svg.nv-defs
 *   div.nv-filter          ← `filter:` com as 8 funções SEMPRE na mesma ordem (o Morph interpola);
 *     svg.nv-bg              o fundo (cor sólida no próprio contêiner) e os objetos do ESCOPO, na ordem z
 *     .nv-o …
 *   div.nv-fl-tint         ← camadas irmãs, `pointer-events: none`, logo acima do contêiner
 *   div.nv-fl-vignette
 *   div.nv-fl-scan
 *   div.nv-fl-grain        ← textura de ruído (SVG `feTurbulence` com semente fixa, ladrilhada); animada só por
 *                            CSS `steps()` (~12 fps) com movimento permitido
 *   .nv-o …                ← fora do escopo (`scope: 'stage'`): objetos `ui` e os do layout de fala (`layout:*`),
 *                            na ordem relativa deles — fala e botões nunca ficam atrás do filtro
 * ```
 *
 * Regras: a mescla preset/ajustes/intensidade é SÓ `resolveSlideFilter` (formato); `blur` em pt do palco (= px CSS
 * dentro do palco escalado), limitado a {@link FILTER_LIMITS.reducedBlurPt} com movimento reduzido (desfoque grande
 * custa caro no celular); a granulação animada exige `mode` `player`/`editor`, `RenderContext.motion !== 'reduced'` e
 * NÃO `prefers-reduced-motion` (regra CSS), e para no `dispose()`. Nada de JS por quadro.
 */
import type { ResolvedSlideFilter, SceneObject } from '@vnbobo/format';
import { cssColor, html, num, px } from './css.ts';

/** Constantes do filtro (config, não números soltos). */
export const FILTER_LIMITS = Object.freeze({
  /** Desfoque máximo (pt do palco) com movimento reduzido / celular fraco. */
  reducedBlurPt: 8,
  /** Desfoque máximo do formato (pt). */
  maxBlurPt: 20,
  /** Lado do ladrilho de ruído (px do palco) com `grain.size` 0; cresce até ×4 com `size` 1. */
  grainTilePt: 96,
  /** Duração de um ciclo da granulação animada (8 passos ≈ 12 fps). */
  grainCycleMs: 660,
  /** Passos do ciclo. */
  grainSteps: 8,
});

/** Classe do contêiner filtrado. */
export const FILTER_CLASS = 'nv-filter';
/** Classe comum das camadas por cima do contêiner. */
export const FILTER_LAYER_CLASS = 'nv-fl';

const STYLE_ATTR = 'data-nv-render-filter';

/** Posições (fração da camada) da granulação animada — fixas, determinísticas. */
const GRAIN_STEPS: readonly (readonly [number, number])[] = [
  [0, 0],
  [-3.1, 2.4],
  [2.7, -3.6],
  [-1.8, -2.2],
  [3.4, 1.6],
  [-3.7, -0.9],
  [1.2, 3.3],
  [-0.6, -3.9],
];

function filterCss(): string {
  const n = FILTER_LIMITS.grainSteps;
  const frames = GRAIN_STEPS.slice(0, n)
    .map(([x, y], i) => `${num((i * 100) / n)}%{transform:translate(${x}%,${y}%)}`)
    .join('');
  return [
    `.${FILTER_CLASS}{position:absolute;left:0;top:0;overflow:hidden;pointer-events:none}`,
    `.${FILTER_LAYER_CLASS}{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}`,
    `.nv-fl-grain{left:-10%;top:-10%;width:120%;height:120%;mix-blend-mode:overlay;background-repeat:repeat}`,
    `@keyframes nv-fl-grain{${frames}}`,
    `.nv-fl-grain-anim{animation:nv-fl-grain ${FILTER_LIMITS.grainCycleMs}ms steps(1,end) infinite;will-change:transform}`,
    `@media (prefers-reduced-motion: reduce){.nv-fl-grain-anim{animation:none;will-change:auto}}`,
  ].join('\n');
}

/** Injeta a folha do filtro no documento (uma vez; compartilhada, não sai no `dispose`). */
export function ensureFilterStyles(doc: Document): void {
  if (doc.querySelector(`style[${STYLE_ATTR}]`)) return;
  const style = doc.createElement('style');
  style.setAttribute(STYLE_ATTR, '');
  style.textContent = filterCss();
  (doc.head ?? doc.documentElement).appendChild(style);
}

/**
 * O objeto de TOPO vai para dentro do contêiner filtrado? `all` = todos; `stage` (padrão) = tudo menos os objetos
 * `ui` e os do layout de fala (`layout:*` — a caixa de fala continua legível).
 */
export function inFilterScope(o: Pick<SceneObject, 'id' | 'ui'>, scope: ResolvedSlideFilter['scope']): boolean {
  if (scope === 'all') return true;
  return o.ui !== true && !o.id.startsWith('layout:');
}

/**
 * `filter:` CSS com as 8 funções SEMPRE na mesma ordem (brilho, contraste, saturação, sépia, tons de cinza, matiz,
 * inversão, desfoque) — o CSS interpola listas de mesma ordem sozinho (Morph, transições). `null` = o neutro.
 */
export function slideFilterCss(f: ResolvedSlideFilter | null, opts: { maxBlurPt?: number } = {}): string {
  const b = f ?? null;
  const blur = Math.max(0, Math.min(opts.maxBlurPt ?? FILTER_LIMITS.maxBlurPt, b?.blur ?? 0));
  return [
    `brightness(${num(b?.brightness ?? 1)})`,
    `contrast(${num(b?.contrast ?? 1)})`,
    `saturate(${num(b?.saturate ?? 1)})`,
    `sepia(${num(b?.sepia ?? 0)})`,
    `grayscale(${num(b?.grayscale ?? 0)})`,
    `hue-rotate(${num(b?.hueRotate ?? 0)}deg)`,
    `invert(${num(b?.invert ?? 0)})`,
    `blur(${px(blur)})`,
  ].join(' ');
}

/** Chave estável do filtro efetivo (igualdade entre slides — o Morph mantém as camadas quando é o mesmo). */
export function slideFilterKey(f: ResolvedSlideFilter | null): string {
  return f ? JSON.stringify(f) : '';
}

/** Ruído em SVG (`feTurbulence`, semente fixa, ladrilhável), cinza — gerado pelo navegador uma vez por URL. */
function grainUrl(): string {
  const t = FILTER_LIMITS.grainTilePt;
  const svgText =
    `<svg xmlns='http://www.w3.org/2000/svg' width='${t}' height='${t}'>` +
    `<filter id='n' x='0' y='0' width='100%' height='100%'>` +
    `<feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' seed='7' stitchTiles='stitch'/>` +
    `<feColorMatrix type='saturate' values='0'/></filter>` +
    `<rect width='100%' height='100%' filter='url(#n)'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svgText)}")`;
}

const hexA = (c: string, a: number): string => {
  const base = cssColor(c);
  if (base.startsWith('rgba(')) return base.replace(/,\s*[\d.]+\)$/, `, ${num(a)})`);
  const r = Number.parseInt(base.slice(1, 3), 16);
  const g = Number.parseInt(base.slice(3, 5), 16);
  const bl = Number.parseInt(base.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${bl}, ${num(a)})`;
};

/** Gradiente da vinheta: livre até `size` (fração da meia-diagonal), cheia `softness` depois. */
export function vignetteGradient(v: NonNullable<ResolvedSlideFilter['vignette']>): string {
  const inner = Math.max(0, Math.min(1, v.size));
  const outer = Math.min(1, inner + Math.max(0.02, v.softness) * (1 - inner));
  return `radial-gradient(ellipse farthest-corner at 50% 50%, ${hexA(v.color, 0)} ${num(inner * 100)}%, ${hexA(v.color, 1)} ${num(Math.max(outer, inner + 0.01) * 100)}%)`;
}

/** Período das linhas de varredura (pt do palco), dentro dos limites do formato. */
export function scanlineSpacing(s: NonNullable<ResolvedSlideFilter['scanlines']>): number {
  return Math.max(1, Math.min(20, s.spacing));
}

/** Altura (px) do ladrilho de UM período das linhas de varredura. */
const SCAN_TILE_PX = 16;

/** CRC-32 (PNG) de `bytes`. */
function crc32(bytes: readonly number[]): number {
  let c = 0xffffffff;
  for (const v of bytes) {
    c ^= v;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

const be32 = (v: number): number[] => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

/** PNG RGBA 1 × `alphas.length` preto com o alfa de cada linha (deflate "guardado", sem compressão). */
function blackColumnPng(alphas: readonly number[]): string {
  const raw: number[] = [];
  for (const a of alphas) raw.push(0, 0, 0, 0, a);
  let s1 = 1;
  let s2 = 0;
  for (const v of raw) {
    s1 = (s1 + v) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  const n = raw.length;
  // zlib: cabeçalho, UM bloco "guardado" (final) com LEN/NLEN, os dados e o Adler-32.
  const stored = [0x01, n & 255, n >>> 8, ~n & 255, (~n >>> 8) & 255];
  const zlib = [0x78, 0x01, ...stored, ...raw, ...be32(((s2 << 16) | s1) >>> 0)];
  const chunk = (type: string, data: readonly number[]): number[] => {
    const td = [...type].map((ch) => ch.charCodeAt(0)).concat(data);
    return [...be32(data.length), ...td, ...be32(crc32(td))];
  };
  const bytes = [
    ...PNG_SIGNATURE,
    ...chunk('IHDR', [...be32(1), ...be32(alphas.length), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', zlib),
    ...chunk('IEND', []),
  ];
  let bin = '';
  for (const v of bytes) bin += String.fromCharCode(v);
  return `data:image/png;base64,${btoa(bin)}`;
}

const PNG_SIGNATURE: readonly number[] = [137, 80, 78, 71, 13, 10, 26, 10];

let scanTileUrl: string | null = null;

/** Alfa (0..255) de cada linha do ladrilho de UM período: cosseno elevado, média ≈ 50 %, sem degrau duro. */
export function scanlineProfile(): number[] {
  const alphas: number[] = [];
  for (let y = 0; y < SCAN_TILE_PX; y++)
    alphas.push(Math.round(255 * Math.sin((Math.PI * (y + 0.5)) / SCAN_TILE_PX) ** 2));
  return alphas;
}

/**
 * Linhas de varredura: UM período por ladrilho (`spacing` pt), perfil SUAVE (cosseno elevado: escurece no meio,
 * some nas pontas; média 50 %, como a linha dura de meia altura de antes). Ladrilho em IMAGEM rasterizada, não
 * gradiente: com o palco reduzido (miniatura, celular) o navegador filtra a imagem ao reduzir e as linhas viram um
 * escurecimento uniforme — um gradiente é avaliado ponto a ponto e fazia MOIRÉ (faixas grossas periódicas).
 */
export function scanlineGradient(): string {
  scanTileUrl ??= blackColumnPng(scanlineProfile());
  return `url("${scanTileUrl}")`;
}

export interface SlideFilterOptions {
  /** Tamanho do palco (pt). */
  w: number;
  h: number;
  /** Granulação animada permitida (modo + `motion`); a regra CSS ainda respeita `prefers-reduced-motion`. */
  animate: boolean;
  /** Movimento reduzido / celular fraco: desfoque limitado. */
  reduced: boolean;
}

/** O filtro montado num slide. */
export interface SlideFilterMount {
  /** Contêiner filtrado (fundo + objetos do escopo). */
  readonly container: HTMLElement;
  /** Camadas por cima (tom, vinheta, linhas, granulação), na ordem. */
  readonly layers: readonly HTMLElement[];
  /** Para a animação (o `dispose` do slide chama). */
  stop(): void;
}

/**
 * Monta o contêiner filtrado e as camadas (ainda NÃO anexados: quem chama põe o fundo e os objetos do escopo no
 * `container` e anexa `container` + `layers` na raiz, nessa ordem).
 */
export function createSlideFilter(doc: Document, f: ResolvedSlideFilter, o: SlideFilterOptions): SlideFilterMount {
  ensureFilterStyles(doc);
  const container = html(doc, 'div', FILTER_CLASS);
  container.style.width = px(o.w);
  container.style.height = px(o.h);
  container.style.filter = slideFilterCss(f, o.reduced ? { maxBlurPt: FILTER_LIMITS.reducedBlurPt } : {});
  container.dataset['nvFilterKey'] = slideFilterKey(f);
  const layers: HTMLElement[] = [];
  const layer = (kind: string): HTMLElement => {
    const el = html(doc, 'div', `${FILTER_LAYER_CLASS} nv-fl-${kind}`);
    el.setAttribute('aria-hidden', 'true');
    el.dataset['nvFilterLayer'] = kind;
    layers.push(el);
    return el;
  };
  if (f.tint && f.tint.amount > 0) {
    const el = layer('tint');
    el.style.backgroundColor = cssColor(f.tint.color);
    el.style.mixBlendMode = f.tint.blend ?? 'multiply';
    el.style.opacity = num(Math.min(1, f.tint.amount));
  }
  if (f.vignette && f.vignette.amount > 0) {
    const el = layer('vignette');
    el.style.backgroundImage = vignetteGradient(f.vignette);
    el.style.opacity = num(Math.min(1, f.vignette.amount));
  }
  if (f.scanlines && f.scanlines.amount > 0) {
    const el = layer('scan');
    const sp = scanlineSpacing(f.scanlines);
    el.style.backgroundImage = scanlineGradient();
    el.style.backgroundSize = `${px(sp)} ${px(sp)}`;
    el.style.backgroundRepeat = 'repeat';
    el.style.opacity = num(Math.min(1, f.scanlines.amount));
  }
  let grain: HTMLElement | null = null;
  if (f.grain && f.grain.amount > 0) {
    grain = layer('grain');
    const tile = FILTER_LIMITS.grainTilePt * (1 + 3 * Math.max(0, Math.min(1, f.grain.size)));
    grain.style.backgroundImage = grainUrl();
    grain.style.backgroundSize = `${px(tile)} ${px(tile)}`;
    grain.style.opacity = num(Math.min(1, f.grain.amount));
    if (f.grain.animated && o.animate) grain.classList.add('nv-fl-grain-anim');
  }
  return {
    container,
    layers,
    stop() {
      grain?.classList.remove('nv-fl-grain-anim');
    },
  };
}
