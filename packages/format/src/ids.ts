/**
 * IDs estáveis. Regra de ouro: um ID NUNCA é a posição do slide.
 *
 * - Capítulo:  slug `[a-z0-9][a-z0-9_-]*`                       ex. `ep1`
 * - Seção:     slug                                              ex. `prologo`
 * - Slide:     `<capítulo>.s<local>`; local = sldId (dígitos) ou ULID   ex. `ep1.s1873`
 * - Objeto:    `<slideId>/<local>`;  local = shapeId (dígitos) ou ULID  ex. `ep1.s1873/52`
 *              ou, em layouts (F5), `layout:<layoutId>/<local>`         ex. `layout:fala-a/3`
 * - Asset:     16 hex minúsculos (prefixo do SHA-256 dos bytes originais)
 * - Variável:  `[A-Za-z_][A-Za-z0-9_]*`
 *
 * IDs são OPACOS e IMUTÁVEIS depois de criados: o prefixo diz onde o ID NASCEU (espaço de
 * nomes de origem), NÃO onde a coisa está agora. Um objeto recortado para outro slide, ou um
 * slide movido de capítulo, MANTÉM o ID (saves, links e patches continuam valendo). A única
 * invariante é a unicidade no projeto. Para LOCALIZAR, use `ProjectIndex.location` (slides)
 * ou a árvore carregada — nunca `chapterOfSlide`/`slideOfObject`, que só dizem a origem.
 *
 * Reimportar o mesmo arquivo gera sempre os mesmos IDs (sldId e shapeId são do PowerPoint).
 */
import { ASSET_ID_HEX_LENGTH } from './constants.ts';
import type { AssetId, ChapterId, LayoutId, ObjectId, SlideId } from './types/common.ts';

export const CHAPTER_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
export const SECTION_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
export const LAYOUT_ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
export const SLIDE_ID_RE = /^([a-z0-9][a-z0-9_-]*)\.s([0-9]+|[0-9A-HJKMNP-TV-Z]{26})$/;
export const OBJECT_ID_RE =
  /^(?:([a-z0-9][a-z0-9_-]*\.s(?:[0-9]+|[0-9A-HJKMNP-TV-Z]{26}))|layout:([a-z0-9][a-z0-9_-]*))\/([0-9]+|[0-9A-HJKMNP-TV-Z]{26})$/;
export const ASSET_ID_RE = new RegExp(`^[0-9a-f]{${ASSET_ID_HEX_LENGTH}}$`);
export const VARIABLE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const TRACK_ID_RE = /^[^\s/\\]{1,80}$/;
/** Slot de save: `1`..`99` (F8: era `1`..`9`; sem zero à esquerda), `quick`, `auto` ou `auto:<capítulo>`. */
export const SAVE_SLOT_RE = /^(auto(:[a-z0-9][a-z0-9_-]*)?|quick|[1-9][0-9]?)$/;
/** F6: ID de temporizador/regra (`SlideTimer.id`, `Watch.id`), estável no dono (ULID curto do editor). */
export const LOGIC_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** ID de tabela de dados (`TableDef.id`). */
export const TABLE_ID_RE = /^[A-Za-z0-9_-]+$/;

/** Slot de autosave de um capítulo (`auto:ep2`). */
export function autosaveSlot(chapter: ChapterId): string {
  return `auto:${chapter}`;
}

export function isChapterId(s: string): boolean {
  return CHAPTER_ID_RE.test(s);
}
export function isSlideId(s: string): s is SlideId {
  return SLIDE_ID_RE.test(s);
}
export function isObjectId(s: string): s is ObjectId {
  return OBJECT_ID_RE.test(s);
}
export function isAssetId(s: string): s is AssetId {
  return ASSET_ID_RE.test(s);
}
export function isVariableName(s: string): boolean {
  return VARIABLE_NAME_RE.test(s);
}

/** `slideId('ep1', 1873)` → `ep1.s1873`. */
export function slideId(chapter: ChapterId, local: number | string): SlideId {
  const id = `${chapter}.s${local}`;
  if (!isSlideId(id)) throw new Error(`ID de slide inválido: ${id}`);
  return id;
}

/** `objectId('ep1.s1873', 52)` → `ep1.s1873/52`. */
export function objectId(slide: SlideId, local: number | string): ObjectId {
  const id = `${slide}/${local}`;
  if (!isObjectId(id)) throw new Error(`ID de objeto inválido: ${id}`);
  return id;
}

export interface ParsedSlideId {
  chapter: ChapterId;
  /** sldId numérico, se o slide veio do PowerPoint. */
  sldId?: number;
  /** Parte local (sldId em texto ou ULID). */
  local: string;
}

export function parseSlideId(id: SlideId): ParsedSlideId | null {
  const m = SLIDE_ID_RE.exec(id);
  if (!m) return null;
  const chapter = m[1] as string;
  const local = m[2] as string;
  return /^[0-9]+$/.test(local) ? { chapter, local, sldId: Number(local) } : { chapter, local };
}

/** `layoutObjectId('fala-a', 3)` → `layout:fala-a/3` (objetos de layout, F5). */
export function layoutObjectId(layout: LayoutId, local: number | string): ObjectId {
  const id = `layout:${layout}/${local}`;
  if (!isObjectId(id)) throw new Error(`ID de objeto de layout inválido: ${id}`);
  return id;
}

export interface ParsedObjectId {
  /** Slide de ORIGEM (prefixo), para objetos de slide. */
  slide?: SlideId;
  /** Layout de origem, para objetos `layout:<id>/…`. */
  layout?: LayoutId;
  /** shapeId numérico, se veio do PowerPoint. */
  shapeId?: number;
  local: string;
}

export function parseObjectId(id: ObjectId): ParsedObjectId | null {
  const m = OBJECT_ID_RE.exec(id);
  if (!m) return null;
  const local = m[3] as string;
  const owner: ParsedObjectId = m[1] !== undefined ? { slide: m[1], local } : { layout: m[2] as string, local };
  if (/^[0-9]+$/.test(local)) owner.shapeId = Number(local);
  return owner;
}

/**
 * Slide de ORIGEM de um objeto (`ep1.s5/3` → `ep1.s5`). NÃO é a localização atual (IDs são
 * opacos: um objeto movido mantém o ID). Use para diagnóstico/importação, não para achar.
 */
export function slideOfObject(id: ObjectId): SlideId | null {
  return parseObjectId(id)?.slide ?? null;
}

/**
 * Capítulo de ORIGEM de um slide (`ep1.s5` → `ep1`). Para saber onde o slide está, use
 * `ProjectIndex.location`.
 */
export function chapterOfSlide(id: SlideId): ChapterId | null {
  return parseSlideId(id)?.chapter ?? null;
}

/** Converte um hex de SHA-256 (ou maior) num AssetId. */
export function assetIdFromDigestHex(hex: string): AssetId {
  const id = hex.slice(0, ASSET_ID_HEX_LENGTH).toLowerCase();
  if (!isAssetId(id)) throw new Error(`Digest inválido para AssetId: ${hex}`);
  return id;
}

/**
 * Slug para IDs de capítulo/seção/projeto: minúsculas, sem acento, `-` como separador.
 * `slugify('Ch 1 - Parte 2')` → `ch-1-parte-2`.
 */
export function slugify(text: string, maxLength = 40): string {
  const s = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return s || 'x';
}

/** Garante unicidade acrescentando `-2`, `-3`… */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) {
    const c = `${base}-${i}`;
    if (!taken.has(c)) return c;
  }
}

// ---------------------------------------------------------------------------
// ULID (para slides/objetos criados no editor)
// ---------------------------------------------------------------------------

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export type RandomBytes = (n: number) => Uint8Array;

function defaultRandomBytes(n: number): Uint8Array {
  const c = (globalThis as { crypto?: { getRandomValues(a: Uint8Array): Uint8Array } }).crypto;
  if (!c) throw new Error('crypto.getRandomValues indisponível; passe randomBytes');
  return c.getRandomValues(new Uint8Array(n));
}

/**
 * ULID (26 caracteres Crockford): 48 bits de tempo + 80 bits aleatórios.
 * Ordenável pelo tempo de criação.
 */
export function newUlid(timeMs: number = Date.now(), randomBytes: RandomBytes = defaultRandomBytes): string {
  let t = Math.floor(timeMs);
  let time = '';
  for (let i = 0; i < 10; i++) {
    time = (CROCKFORD[t % 32] as string) + time;
    t = Math.floor(t / 32);
  }
  const bytes = randomBytes(10);
  // 80 bits → 16 caracteres de 5 bits
  let bits = 0;
  let acc = 0;
  let rand = '';
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      rand += CROCKFORD[(acc >> bits) & 31] as string;
    }
    acc &= (1 << bits) - 1;
  }
  return time + rand;
}
