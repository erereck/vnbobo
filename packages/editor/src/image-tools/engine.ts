/**
 * Motor das FERRAMENTAS DE IMAGEM (M1): o que o Worker faz com cada pedido (`protocol.ts`). Separado do Worker para
 * os testes rodarem o MESMO motor com dependências de teste (sem canvas no happy-dom) — `image-tools.worker.ts` liga
 * as de verdade (canvas fora da tela, `CompressionStream`, `crypto.subtle`).
 *
 * Uma SESSÃO por imagem aberta na janela: os pixels ORIGINAIS ficam aqui (nunca na página), o Lab é calculado uma
 * vez e cada marca/tolerância nova só refaz a inundação e a borda (`remove-bg.ts`).
 *
 * As "Definir Cor Transparente" exatas do começo da lista (`open.bake`) são ASSADAS com a tolerância do formato da
 * original — o PNG derivado as contém e elas saem do `ImageRef` (`doc/commands/image-tools.ts`). A tolerância
 * pedida é presa em [0, `MAX_TOLERANCE`] (fora da janela, 200 levava 39 s numa 64 × 64 e 1000 estourava a memória).
 *
 * Efeitos Artísticos (27/10, `src/artistic/`): `applyColorOps` recebe SEMPRE `width`/`height` (a op `artistic` exige —
 * sem eles lança e o palco ficaria com a original); `bake.maxPixels` reduz antes (o palco do editor); `fxBase`/`fxApply`
 * guardam BASES reduzidas (até `FX_ENGINE.bases`, a usada há mais tempo sai) para as miniaturas da galeria e a prévia
 * do palco — os efeitos pesados rodam aqui, nunca na página.
 */
import { applyColorOps, clrChangeToleranceFor } from '@vnbobo/assets/color-ops';
import type { ColorOp } from '@vnbobo/format';
import { downscaleRgba, sampleImage, type Rgba } from '../artistic/pixels.ts';
import { labImage } from './lab.ts';
import {
  FX_BASE_MISSING,
  MAX_TOLERANCE,
  type FromImageWorker,
  type OpenBake,
  type PreviewSize,
  type ToImageWorker,
} from './protocol.ts';
import { createRemoveBgSession, type RemoveBgSession } from './remove-bg.ts';
import { pickColor, TRANSPARENT_DEFAULTS, transparentColor } from './transparent-color.ts';

export interface DecodedImage {
  w: number;
  h: number;
  /** RGBA 8 bits, alfa direto. */
  rgba: Uint8ClampedArray;
  hasAlpha: boolean;
  /** Sem o canvas (PNG exato). */
  exact: boolean;
  /** Pedaços de cor do PNG original (copiados na saída). */
  colorChunks: { type: string; data: Uint8Array }[];
}

export interface EngineDeps {
  /**
   * Bytes → pixels. `purpose`: `edit` (remover fundo: cor como o navegador mostra) ou `bake` (cores do arquivo).
   * `canvas`: sem o PNG exato (só a medida que compara os caminhos).
   */
  decode(blob: Blob, purpose: 'edit' | 'bake', opts?: { canvas?: boolean }): Promise<DecodedImage>;
  /** Prévia no tamanho pedido (`null` = sem canvas). */
  preview(rgba: Uint8ClampedArray, w: number, h: number, size: PreviewSize): Promise<ImageBitmap | null>;
  /** RGBA → PNG (com os pedaços de cor e a resolução, se houver). */
  encode(
    rgba: Uint8ClampedArray,
    w: number,
    h: number,
    extra: { colorChunks: DecodedImage['colorChunks']; dpi?: { x: number; y: number } },
  ): Promise<Uint8Array>;
  sha256(bytes: Uint8Array): Promise<string>;
  now(): number;
}

/** Cores assadas de uma sessão: as operações e a tolerância do `clrChange` pelo formato da original. */
interface SessionBake {
  ops: readonly ColorOp[];
  tolerance: number;
}

interface Session {
  img: DecodedImage;
  /** Pixels de PARTIDA da Cor Transparente (prévia "original", conta-gotas): os originais com as cores assadas. */
  base: Uint8ClampedArray;
  bake: SessionBake | null;
  removeBg: RemoveBgSession | null;
  lab: Uint8Array | null;
  /** O último resultado (o que o "Manter Alterações" grava). */
  last: Uint8ClampedArray | null;
  transparentBuf: Uint8ClampedArray | null;
}

export interface ImageToolsEngine {
  handle(msg: ToImageWorker): Promise<{ reply: FromImageWorker; transfer: Transferable[] }>;
  /** Sessões abertas (testes: a janela fechada solta a memória). */
  sessions(): number;
}

/** Limites das bases dos Efeitos Artísticos (`fxBase`). */
export const FX_ENGINE = Object.freeze({
  /** Bases guardadas no Worker (miniaturas + prévia de algumas imagens). */
  bases: 6,
  /** Lado da amostra sintética (sem imagem selecionada). */
  sample: { w: 320, h: 240 },
});

const bytesOf = (a: Uint8ClampedArray | Uint8Array): Uint8Array =>
  a instanceof Uint8Array ? a : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
const clampedOf = (a: Uint8Array): Uint8ClampedArray => new Uint8ClampedArray(a.buffer, a.byteOffset, a.byteLength);

/** PNG de uma imagem com as operações de cor assadas (Pasta do computador — `bake-folder.ts`; palco do editor). */
async function bake(
  deps: EngineDeps,
  blob: Blob,
  ops: readonly ColorOp[],
  mime: string | undefined,
  canvas = false,
  maxPixels = Infinity,
): Promise<{ blob: Blob; exact: boolean }> {
  const img = await deps.decode(blob, 'bake', canvas ? { canvas } : undefined);
  const small = img.w * img.h > maxPixels ? downscaleRgba(bytesOf(img.rgba), img.w, img.h, maxPixels) : null;
  const w = small ? small.w : img.w;
  const h = small ? small.h : img.h;
  const px = applyColorOps(small ? small.rgba : bytesOf(img.rgba), ops, {
    clrChangeTolerance: clrChangeToleranceFor(mime),
    width: w,
    height: h,
  });
  const out = await deps.encode(clampedOf(px), w, h, { colorChunks: img.colorChunks });
  return { blob: new Blob([out as BlobPart], { type: 'image/png' }), exact: img.exact };
}

/** Aplica as cores assadas (cópia; o original fica). */
function bakeInto(img: DecodedImage, bake: SessionBake): Uint8ClampedArray {
  return clampedOf(
    applyColorOps(bytesOf(img.rgba), bake.ops, { clrChangeTolerance: bake.tolerance, width: img.w, height: img.h }),
  );
}

function sessionBake(b: OpenBake | undefined): SessionBake | null {
  return b?.ops.length ? { ops: b.ops, tolerance: clrChangeToleranceFor(b.mime) } : null;
}

/** Tolerância pedida, presa em [0, `MAX_TOLERANCE`] (`'auto'` passa; número inválido = `fallback`). */
export function clampTolerance<T extends number | 'auto'>(t: number | 'auto', fallback: T): number | T {
  if (t === 'auto') return fallback;
  return Number.isFinite(t) ? Math.max(0, Math.min(MAX_TOLERANCE, t)) : fallback;
}

export function createImageToolsEngine(deps: EngineDeps): ImageToolsEngine {
  const sessions = new Map<number, Session>();
  /** Bases reduzidas dos Efeitos Artísticos (ordem = uso: a primeira é a usada há mais tempo). */
  const fxBases = new Map<string, Rgba>();
  const need = (session: number): Session => {
    const s = sessions.get(session);
    if (!s) throw new Error('A imagem não está mais aberta na ferramenta.');
    return s;
  };
  const run = async (msg: ToImageWorker): Promise<{ reply: FromImageWorker; transfer: Transferable[] }> => {
    const t0 = deps.now();
    switch (msg.type) {
      case 'open': {
        const img = await deps.decode(msg.blob, 'edit');
        const bake = sessionBake(msg.bake);
        const base = bake ? bakeInto(img, bake) : img.rgba;
        sessions.set(msg.session, { img, base, bake, removeBg: null, lab: null, last: null, transparentBuf: null });
        return {
          reply: {
            type: 'opened',
            id: msg.id,
            w: img.w,
            h: img.h,
            hasAlpha: img.hasAlpha || bake !== null,
            exact: img.exact,
            ms: deps.now() - t0,
          },
          transfer: [],
        };
      }
      case 'removeBg': {
        const s = need(msg.session);
        s.removeBg ??= createRemoveBgSession(s.img.rgba, s.img.w, s.img.h);
        const tolerance = clampTolerance(msg.params.tolerance, 'auto' as const);
        const r = s.removeBg.run({ tolerance, strokes: msg.params.strokes });
        // as cores assadas vão no RESULTADO (a sugestão leu a foto como ela é)
        s.last = s.bake ? bakeInto({ ...s.img, rgba: r.rgba }, s.bake) : r.rgba;
        const t1 = deps.now();
        const bitmap = await deps.preview(s.last, s.img.w, s.img.h, msg.preview);
        const ms = { ...r.ms, preview: deps.now() - t1, worker: deps.now() - t0 };
        return {
          reply: {
            type: 'preview',
            id: msg.id,
            bitmap,
            removed: r.removed,
            tolerance: r.stats.tolerance,
            ms,
            stats: {
              band: r.stats.band,
              projected: r.stats.projected,
              holes: r.stats.holes,
              islands: r.stats.islands,
              guarded: r.stats.guarded,
            },
          },
          transfer: bitmap ? [bitmap] : [],
        };
      }
      case 'transparent': {
        const s = need(msg.session);
        const { w, h } = s.img;
        const rgba = s.base;
        const t = deps.now();
        s.lab ??= labImage(rgba, w * h);
        const labMs = deps.now() - t;
        s.transparentBuf ??= new Uint8ClampedArray(w * h * 4);
        const r = transparentColor(
          rgba,
          w,
          h,
          {
            color: msg.params.color,
            tolerance: clampTolerance(msg.params.tolerance, TRANSPARENT_DEFAULTS.tolerance),
            contiguous: msg.params.contiguous,
          },
          s.transparentBuf,
          s.lab,
        );
        s.last = r.rgba;
        const t1 = deps.now();
        const bitmap = await deps.preview(r.rgba, w, h, msg.preview);
        const ms = { lab: labMs, transparent: t1 - t - labMs, preview: deps.now() - t1, worker: deps.now() - t0 };
        return {
          reply: {
            type: 'preview',
            id: msg.id,
            bitmap,
            removed: r.changed / (w * h),
            tolerance: clampTolerance(msg.params.tolerance, TRANSPARENT_DEFAULTS.tolerance),
            ms,
          },
          transfer: bitmap ? [bitmap] : [],
        };
      }
      case 'original': {
        const s = need(msg.session);
        s.last = null;
        const bitmap = await deps.preview(s.base, s.img.w, s.img.h, msg.preview);
        return {
          reply: { type: 'preview', id: msg.id, bitmap, removed: 0, tolerance: 0, ms: { worker: deps.now() - t0 } },
          transfer: bitmap ? [bitmap] : [],
        };
      }
      case 'pick': {
        const s = need(msg.session);
        const x = Math.max(0, Math.min(s.img.w - 1, msg.x));
        const y = Math.max(0, Math.min(s.img.h - 1, msg.y));
        return { reply: { type: 'picked', id: msg.id, color: pickColor(s.base, s.img.w, x, y) }, transfer: [] };
      }
      case 'encode': {
        const s = need(msg.session);
        if (!s.last) throw new Error('Nada a gravar: a ferramenta ainda não mostrou o resultado.');
        const t1 = deps.now();
        const bytes = await deps.encode(s.last, s.img.w, s.img.h, {
          colorChunks: s.img.colorChunks,
          ...(msg.dpi ? { dpi: msg.dpi } : {}),
        });
        const t2 = deps.now();
        const sha256 = await deps.sha256(bytes);
        const ms = { encode: t2 - t1, sha256: deps.now() - t2, worker: deps.now() - t0 };
        return {
          reply: {
            type: 'encoded',
            id: msg.id,
            blob: new Blob([bytes as BlobPart], { type: 'image/png' }),
            sha256,
            bytes: bytes.byteLength,
            w: s.img.w,
            h: s.img.h,
            ms,
          },
          transfer: [],
        };
      }
      case 'close': {
        sessions.delete(msg.session);
        return { reply: { type: 'closed', id: msg.id }, transfer: [] };
      }
      case 'bake': {
        const r = await bake(deps, msg.blob, msg.ops, msg.mime, msg.canvas === true, msg.maxPixels ?? Infinity);
        return {
          reply: { type: 'baked', id: msg.id, blob: r.blob, exact: r.exact, ms: deps.now() - t0 },
          transfer: [],
        };
      }
      case 'fxBase': {
        let src: Rgba;
        if (msg.blob) {
          const img = await deps.decode(msg.blob, 'bake');
          const px = msg.ops.length
            ? applyColorOps(bytesOf(img.rgba), msg.ops, {
                clrChangeTolerance: clrChangeToleranceFor(msg.mime),
                width: img.w,
                height: img.h,
              })
            : bytesOf(img.rgba);
          src = { rgba: px, w: img.w, h: img.h };
        } else src = sampleImage(FX_ENGINE.sample.w, FX_ENGINE.sample.h);
        const base = downscaleRgba(src.rgba, src.w, src.h, Math.max(1, msg.maxPixels));
        fxBases.delete(msg.token);
        fxBases.set(msg.token, base);
        for (const k of fxBases.keys()) {
          if (fxBases.size <= FX_ENGINE.bases) break;
          fxBases.delete(k);
        }
        return { reply: { type: 'fxBased', id: msg.id, w: base.w, h: base.h, ms: deps.now() - t0 }, transfer: [] };
      }
      case 'fxApply': {
        const base = fxBases.get(msg.token);
        if (!base) throw new Error(FX_BASE_MISSING);
        fxBases.delete(msg.token);
        fxBases.set(msg.token, base);
        const px = msg.ops.length ? applyColorOps(base.rgba, msg.ops, { width: base.w, height: base.h }) : base.rgba;
        const out = await deps.encode(clampedOf(px), base.w, base.h, { colorChunks: [] });
        return {
          reply: {
            type: 'fxApplied',
            id: msg.id,
            blob: new Blob([out as BlobPart], { type: 'image/png' }),
            w: base.w,
            h: base.h,
            ms: deps.now() - t0,
          },
          transfer: [],
        };
      }
      default: {
        const never: never = msg;
        throw new Error(`pedido desconhecido: ${JSON.stringify(never)}`);
      }
    }
  };
  return {
    async handle(msg) {
      try {
        return await run(msg);
      } catch (e) {
        return {
          reply: { type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) },
          transfer: [],
        };
      }
    },
    sessions: () => sessions.size,
  };
}
