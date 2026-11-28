/**
 * Operações de cor do PowerPoint (`a:blip` → `ColorOp`) ASSADAS em pixels RGBA (8 bits,
 * alfa não pré-multiplicado — o `raw` do sharp). Puro (sem Node/DOM).
 *
 * As fórmulas seguem a engenharia reversa do LibreOffice (oox + vcl), que é a referência
 * pública mais próxima do PowerPoint; os pontos de escolha estão documentados em cada função.
 * Luminância (duotom, cinza, preto e branco) = Rec. 601 em inteiros, igual ao
 * `BitmapColor::GetLuminance` do LibreOffice: (R·76 + G·151 + B·29) >> 8.
 * Ordem: as operações são aplicadas na ordem do XML (`ImageRef.colorOps`), ANTES de
 * redimensionar (como o PowerPoint, que aplica no bitmap de origem — senão o `clrChange`
 * deixaria um halo nas bordas misturadas pelo redimensionamento).
 */
import type { ColorOp } from '@vnbobo/format';
import { applyArtisticFrames } from './effects/index.ts';

/**
 * Tolerância do `clrChange` ("Definir cor transparente"), por canal (|Δ| ≤ tol em R, G e B),
 * conforme o formato de ORIGEM da imagem. Valores do LibreOffice (tdf#149670, calibrados
 * contra o PowerPoint): JPEG 15 (artefatos de compressão), PNG/TIFF 1, BMP 0 (exato), outros 9.
 */
export const CLR_CHANGE_TOLERANCE: Readonly<Record<string, number>> = {
  'image/jpeg': 15,
  'image/png': 1,
  'image/tiff': 1,
  'image/bmp': 0,
  default: 9,
};

/** Tolerância do `clrChange` para um MIME de origem. */
export function clrChangeToleranceFor(mime: string | undefined): number {
  return (mime ? CLR_CHANGE_TOLERANCE[mime] : undefined) ?? (CLR_CHANGE_TOLERANCE['default'] as number);
}

export interface ColorOpsOptions {
  /** Tolerância do `clrChange` por canal (0..255). Padrão: `CLR_CHANGE_TOLERANCE.default`. */
  clrChangeTolerance?: number;
  /**
   * Largura e altura (px) dos pixels — OBRIGATÓRIAS quando há `artistic` (efeitos olham a vizinhança); as outras
   * operações são por pixel e não precisam. Numa tira de GIF animado, `height` = a altura da TIRA e `frames` = os
   * quadros (cada quadro é processado sozinho). Efeitos Artísticos, 27/10/2026.
   */
  width?: number;
  height?: number;
  frames?: number;
}

/** `#RRGGBB[AA]` → [r, g, b, a]. */
export function parseHexColor(color: string): [number, number, number, number] {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(color);
  if (!m) throw new Error(`cor inválida: ${color}`);
  const hex = m[1] as string;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
    m[2] ? parseInt(m[2], 16) : 255,
  ];
}

function luminance(r: number, g: number, b: number): number {
  return (r * 76 + g * 151 + b * 29) >> 8;
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * `a:lum bright contrast` (brilho/contraste legados), em −1..1 cada. Fórmula do PowerPoint como
 * reconstruída pelo LibreOffice (`Bitmap::Adjust` com `msoBrightness`): metade do brilho antes
 * do contraste e metade depois, por canal:
 *   b = bright·255;  m = c ≥ 0 ? 128 / (128 − 127·c) : (128 + 127·c) / 128   (c = contrast)
 *   saída = (x + b/2 − 128)·m + 128 + b/2
 * Ex.: bright −1 → tudo preto; `bright 0.7 contrast −0.7` = "desbotar" (marca d'água).
 */
export function lumTable(bright: number, contrast: number): Uint8Array {
  const b = Math.max(-1, Math.min(1, bright)) * 255;
  const c = Math.max(-1, Math.min(1, contrast)) * 100;
  const m = c >= 0 ? 128 / Math.max(1e-6, 128 - 1.27 * c) : (128 + 1.27 * c) / 128;
  const t = new Uint8Array(256);
  for (let x = 0; x < 256; x++) t[x] = clamp255((x + b / 2 - 128) * m + 128 + b / 2);
  return t;
}

function applyOne(px: Uint8Array, op: ColorOp, opts: ColorOpsOptions): void {
  const n = px.length;
  switch (op.op) {
    case 'clrChange': {
      // Pixels cuja cor está a até `tol` (por canal) de `from` viram `to`; o alfa do pixel é
      // multiplicado pelo alfa de `to` (o caso real é `to` com alfa 0 = transparente). Pixels já
      // totalmente transparentes ficam como estão. Se `from` = `to` opaco, não faz nada.
      const [fr, fg, fb] = parseHexColor(op.from);
      const [tr, tg, tb, ta] = parseHexColor(op.to);
      if (fr === tr && fg === tg && fb === tb && ta === 255) return;
      // F7 (W15, G13 — `clrChange.tolerance` do formato): a fração 0..1 do PROJETO vale mais que a do formato de origem
      const tol =
        op.tolerance !== undefined
          ? Math.round(op.tolerance * 255)
          : (opts.clrChangeTolerance ?? clrChangeToleranceFor(undefined));
      for (let i = 0; i < n; i += 4) {
        const a = px[i + 3] as number;
        if (a === 0) continue;
        if (
          Math.abs((px[i] as number) - fr) <= tol &&
          Math.abs((px[i + 1] as number) - fg) <= tol &&
          Math.abs((px[i + 2] as number) - fb) <= tol
        ) {
          px[i] = tr;
          px[i + 1] = tg;
          px[i + 2] = tb;
          px[i + 3] = Math.round((a * ta) / 255);
        }
      }
      return;
    }
    case 'duotone': {
      // Interpolação linear entre `dark` (luminância 0) e `light` (luminância 255); o alfa das
      // cores multiplica o do pixel (no PowerPoint as duas são opacas).
      const d = parseHexColor(op.dark);
      const l = parseHexColor(op.light);
      for (let i = 0; i < n; i += 4) {
        const v = luminance(px[i] as number, px[i + 1] as number, px[i + 2] as number) / 255;
        px[i] = clamp255(d[0] + (l[0] - d[0]) * v);
        px[i + 1] = clamp255(d[1] + (l[1] - d[1]) * v);
        px[i + 2] = clamp255(d[2] + (l[2] - d[2]) * v);
        const a = d[3] + (l[3] - d[3]) * v;
        if (a < 255) px[i + 3] = clamp255(((px[i + 3] as number) * a) / 255);
      }
      return;
    }
    case 'grayscale': {
      for (let i = 0; i < n; i += 4) {
        const v = luminance(px[i] as number, px[i + 1] as number, px[i + 2] as number);
        px[i] = v;
        px[i + 1] = v;
        px[i + 2] = v;
      }
      return;
    }
    case 'biLevel': {
      // Luminância ≥ limiar → branco; abaixo → preto. Alfa intacto.
      const thr = Math.max(0, Math.min(1, op.threshold)) * 255;
      for (let i = 0; i < n; i += 4) {
        const v = luminance(px[i] as number, px[i + 1] as number, px[i + 2] as number) >= thr ? 255 : 0;
        px[i] = v;
        px[i + 1] = v;
        px[i + 2] = v;
      }
      return;
    }
    case 'lum': {
      if (op.bright === 0 && op.contrast === 0) return;
      const t = lumTable(op.bright, op.contrast);
      for (let i = 0; i < n; i += 4) {
        px[i] = t[px[i] as number] as number;
        px[i + 1] = t[px[i + 1] as number] as number;
        px[i + 2] = t[px[i + 2] as number] as number;
      }
      return;
    }
    case 'artistic':
      return; // tratado em `applyColorOps` (devolve imagem nova e precisa do tamanho)
    default: {
      const never: never = op;
      throw new Error(`ColorOp desconhecida: ${JSON.stringify(never)}`);
    }
  }
}

/**
 * Aplica as operações (na ordem) sobre uma CÓPIA dos pixels RGBA (4 canais, 8 bits, alfa
 * direto). Lança erro se o tamanho não for múltiplo de 4.
 */
export function applyColorOps(rgba: Uint8Array, ops: readonly ColorOp[], opts: ColorOpsOptions = {}): Uint8Array {
  if (rgba.length % 4 !== 0) throw new Error('bakeColorOps: esperado RGBA (múltiplo de 4 bytes)');
  let px: Uint8Array = new Uint8Array(rgba);
  for (const op of ops) {
    if (op.op === 'artistic') {
      const { width: w, height: h } = opts;
      const frames = Math.max(1, Math.floor(opts.frames ?? 1));
      if (w === undefined || h === undefined || w * h * 4 !== px.length || h % frames !== 0)
        throw new Error(`efeito artístico "${op.effect}" precisa de width/height (e frames) que batam com os pixels`);
      px = applyArtisticFrames(px, w, h / frames, frames, op);
    } else applyOne(px, op, opts);
  }
  return px;
}

/** Verdadeiro se todos os pixels RGBA são 100 % opacos. */
export function isOpaqueRgba(rgba: Uint8Array): boolean {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return false;
  return true;
}
