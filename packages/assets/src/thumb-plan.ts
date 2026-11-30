/**
 * W20: a parte PURA das miniaturas de save (F8.06 — regras em `thumb.ts`): QUAIS imagens podem ser miniatura
 * (`thumbCandidates`), a configuração e a imagem publicada de um asset. Sem Node: o Publicar do editor no navegador usa as
 * mesmas regras (`@vnbobo/assets/plan`); a geração com o sharp continua em `thumb.ts`.
 */
import type { AssetId, BuiltFile, Project, SceneObject, Slide } from '@vnbobo/format';

export const THUMB_CONFIG = {
  /** Largura máxima da miniatura (px). */
  width: 320,
  /** Altura máxima da miniatura (px; imagem alta/estreita também é limitada). */
  height: 320,
  /** Teto do arquivo (bytes). */
  maxBytes: 30 * 1024,
  /** Qualidades WebP tentadas, nesta ordem (fica a 1ª que cabe). */
  qualities: [74, 62, 50, 40, 30, 22] as readonly number[],
  /** Escalas da caixa tentadas quando nem a menor qualidade cabe (nenhuma cabe = erro). */
  scales: [1, 0.75, 0.5, 0.35, 0.25] as readonly number[],
  /** Fração mínima do palco que uma imagem cobre para ser "tela cheia" (a mesma do runtime). */
  fullscreenMinArea: 0.9,
  /** Pasta dentro de `game/`. */
  dir: 'media/thumbs',
  /** Versão do passo (entra na chave do cache). */
  version: 2,
} as const;

/** A imagem é de TELA CHEIA para a miniatura? (mesma regra de `isThumbFullscreen` do runtime). */
export function isThumbFullscreenObject(o: SceneObject, stage: { w: number; h: number }): boolean {
  if (o.kind !== 'image' || o.ui === true) return false;
  return Math.max(0, o.w) * Math.max(0, o.h) >= THUMB_CONFIG.fullscreenMinArea * stage.w * stage.h;
}

/**
 * Os assets que podem ser miniatura: fundos de imagem e imagens de tela cheia dos slides RESOLVIDOS, mais o asset fixo
 * de cada `setImage` (em qualquer lugar das seções) cujo alvo — por ID ou por `identity` — é uma imagem de tela cheia.
 */
export function thumbCandidates(
  project: Pick<Project, 'stage'>,
  sections: Iterable<{ slides: readonly Pick<Slide, 'objects' | 'background'>[] }>,
): Set<AssetId> {
  const out = new Set<AssetId>();
  const full = new Set<string>();
  const secs = [...sections];
  for (const sec of secs)
    for (const s of sec.slides) {
      if (s.background.type === 'image') out.add(s.background.image.asset);
      for (const o of s.objects)
        if (o.kind === 'image' && isThumbFullscreenObject(o, project.stage)) {
          out.add(o.image.asset);
          full.add(o.id);
          const identity = (o as { identity?: unknown }).identity;
          if (typeof identity === 'string') full.add(`identity:${identity}`);
        }
    }
  if (full.size) for (const sec of secs) collectSetImage(sec, full, out, 0);
  return out;
}

/** Varre (profundidade limitada) atrás de `{ do: 'setImage', target, asset }` com alvo em `full`. */
function collectSetImage(node: unknown, full: ReadonlySet<string>, out: Set<AssetId>, depth: number): void {
  if (depth > 64 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const x of node) collectSetImage(x, full, out, depth + 1);
    return;
  }
  const r = node as Record<string, unknown>;
  if (r.do === 'setImage' && typeof r.asset === 'string') {
    const t = r.target;
    const key =
      typeof t === 'string'
        ? t
        : t && typeof t === 'object' && typeof (t as { identity?: unknown }).identity === 'string'
          ? `identity:${(t as { identity: string }).identity}`
          : undefined;
    if (key !== undefined && full.has(key)) out.add(r.asset as AssetId);
  }
  for (const v of Object.values(r)) collectSetImage(v, full, out, depth + 1);
}

/** Sufixo da variante com efeito de cor: `imageVariantKey` = `<asset>-<fnv1a64 em 16 hex>` (`format/src/hash.ts`). */
const COLOR_VARIANT_SUFFIX_RE = /^-[0-9a-f]{16}$/;

/** A imagem publicada de um asset: `images[asset]`, senão a 1ª variante com efeito de cor (`<asset>-…`). */
export function publishedImage(images: Readonly<Record<string, BuiltFile>>, asset: AssetId): BuiltFile | undefined {
  const own = images[asset];
  if (own) return own;
  for (const [k, v] of Object.entries(images))
    if (k.startsWith(asset) && COLOR_VARIANT_SUFFIX_RE.test(k.slice(asset.length))) return v;
  return undefined;
}
