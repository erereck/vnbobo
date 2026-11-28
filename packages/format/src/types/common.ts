/**
 * Tipos primitivos compartilhados do formato novelo/1.
 *
 * Convenções (valem para TODO o formato):
 * - Distâncias e posições em **pontos (pt)**; o palco padrão tem 960 × 540 pt.
 * - Ângulos em **graus**, sentido horário (como no PowerPoint).
 * - Tempos em **milissegundos (ms)**.
 * - Frações em 0..1 (ex.: opacidade, posição de parada de gradiente).
 * - Cores resolvidas em hex: `#RRGGBB` ou `#RRGGBBAA` (maiúsculas).
 * - Campos opcionais ausentes têm o significado do padrão documentado; `null`
 *   só é usado onde o significado é diferente de "ausente" (ex.: `Slide.bgm`).
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/** Pontos tipográficos (1/72 in). */
export type Pt = number;
/** Graus, sentido horário. */
export type Deg = number;
/** Milissegundos. */
export type Ms = number;
/** Número em 0..1 (às vezes fora do intervalo, quando o PowerPoint permite: recorte negativo etc.). */
export type Fraction = number;

/** Cor resolvida: `#RRGGBB` ou `#RRGGBBAA`. Ver `color.ts`. */
export type Color = string;

/** ID de capítulo: slug, ex. `ep1`, `salve`, `menu`. */
export type ChapterId = string;
/** ID de seção dentro do capítulo: slug, ex. `prologo`. */
export type SectionId = string;
/** ID estável de slide: `<capítulo>.s<sldId>` (ou `<capítulo>.s<ULID>` se criado no editor). */
export type SlideId = string;
/** ID estável de objeto: `<slideId>/<shapeId>` (ou `<slideId>/<ULID>` se criado no editor). */
export type ObjectId = string;
/** ID de asset: 16 hex do SHA-256 dos bytes originais. */
export type AssetId = string;
/** ID de faixa de música (nome estável, ex. `TemaDoMenu`). */
export type TrackId = string;
/** Nome de variável: `[A-Za-z_][A-Za-z0-9_]*`. */
export type VariableName = string;
/** ID de personagem (`Project.characters`; o editor usa slug). */
export type CharacterId = string;
/** ID de módulo de jogo (ex. `battle`, `maze`, `heli`). */
export type ModuleId = string;
/** ID de layout de jogo (`Project.layouts`, F5): slug. */
export type LayoutId = string;
/** ID de tabela de dados (ex. `cartas`). */
export type TableId = string;
/**
 * Slot de save: `1`..`99` (manuais; F8 — era `1`..`9`), `quick`, `auto` (genérico) ou `auto:<capítulo>` (um
 * autosave POR capítulo, para o "Continuar" de cada episódio). Regex: `SAVE_SLOT_RE`.
 */
export type SaveSlotId = string;

/**
 * Expressão na linguagem de expressões do VNbobo (ver `expr/` e docs/FORMATO.md §Expressões).
 * Ex.: `money >= 200 && !has(cards, "CartaA")`, `#ppt_x-#ppt_w/2`.
 */
export type ExprSource = string;

/**
 * Texto com interpolação: `"{money} C"` → avalia `money` e concatena.
 * `{{` e `}}` escapam chaves literais. Ver `parseTemplate`.
 */
export type TemplateString = string;

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Margens/recortes nos quatro lados (unidade depende do campo: pt ou fração). */
export interface Insets {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** Alinhamento em uma caixa (OOXML `ST_RectAlignment`). */
export type RectAlign = 'tl' | 't' | 'tr' | 'l' | 'ctr' | 'r' | 'bl' | 'b' | 'br';
