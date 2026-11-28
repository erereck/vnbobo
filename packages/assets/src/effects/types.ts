/**
 * Tipos do registro dos Efeitos Artísticos (arquiteto, 27/10/2026 — docs/EFEITOS_ARTISTICOS.md §4). Puro.
 */
import type { ArtisticEffectId } from '@vnbobo/format';

/** Família de kernels (= um arquivo, um dono — docs/EFEITOS_ARTISTICOS.md §5). */
export type ArtisticFamily = 'pp-sketch' | 'pp-paint' | 'cinema' | 'retro' | 'art';

/** Categoria da GALERIA (agrupa na interface; independe da família). */
export type ArtisticCategory =
  'sketch' | 'paint' | 'texture' | 'photo' | 'blur-distort' | 'retro' | 'vision' | 'comic' | 'character';

/** Rótulos pt-BR das categorias, na ordem da galeria. */
export const ARTISTIC_CATEGORIES: readonly { id: ArtisticCategory; label: string }[] = Object.freeze([
  { id: 'sketch', label: 'Desenho e Traço' },
  { id: 'paint', label: 'Pintura' },
  { id: 'texture', label: 'Textura e Material' },
  { id: 'photo', label: 'Foto e Cinema' },
  { id: 'blur-distort', label: 'Desfoque e Distorção' },
  { id: 'retro', label: 'Retrô e Digital' },
  { id: 'vision', label: 'Visões Especiais' },
  { id: 'comic', label: 'Quadrinhos e Pôster' },
  { id: 'character', label: 'Personagem (pelo contorno)' },
]);

/**
 * Unidade de um parâmetro numérico:
 * - `side` = FRAÇÃO do menor lado da imagem (tamanhos: raio, célula, espessura) — independente da resolução;
 * - `fraction` = 0..1 adimensional (força, pressão, posição relativa x/y);
 * - `deg` = graus; `count` = inteiro (níveis, cores, blocos).
 */
export type ParamUnit = 'side' | 'fraction' | 'deg' | 'count';

export type ParamSpec =
  | {
      key: string;
      label: string;
      kind: 'number';
      unit: ParamUnit;
      min: number;
      max: number;
      default: number;
      /** Passo sugerido para a interface (o kernel aceita qualquer valor na faixa). */
      step?: number;
    }
  | { key: string; label: string; kind: 'boolean'; default: boolean }
  | { key: string; label: string; kind: 'color'; default: string }
  | {
      key: string;
      label: string;
      kind: 'choice';
      default: string;
      choices: readonly { value: string; label: string }[];
    };

/** Parâmetros já resolvidos (padrões aplicados, números grampeados, inteiros arredondados). */
export type ResolvedParams = Readonly<Record<string, number | boolean | string>>;

export interface EffectContext {
  /** Parâmetros resolvidos (todas as chaves da especificação presentes). */
  readonly params: ResolvedParams;
  /** Semente (inteiro ≥ 0). Use com `createRng`/`hash2`/`valueNoise` do kit. */
  readonly seed: number;
  /** Menor lado da imagem em px (`sidePx`). */
  readonly minSide: number;
  /** Lê um número/booleano/texto resolvido (atalhos tipados). */
  num(key: string): number;
  bool(key: string): boolean;
  str(key: string): string;
}

/**
 * Comportamento com o ALFA (docs/EFEITOS_ARTISTICOS.md §1.3):
 * - `preserve` — o despacho COPIA o alfa de entrada na saída (transparente continua transparente); o kernel só cuida do
 *   RGB e deve ponderar desfoques pelo alfa (`blurRgba`);
 * - `warp` — distorção geométrica: o alfa anda junto com os pixels (`sampleBilinear`);
 * - `shape` — usa o CONTORNO do alfa de propósito e pode criar/alterar alfa dentro do quadro (silhueta, adesivo,
 *   aura, fantasma).
 */
export type AlphaMode = 'preserve' | 'warp' | 'shape';

/** Custo de referência (Node, por megapixel): leve ≤ 120 ms, médio ≤ 350 ms, pesado ≤ 1,5 s. */
export type EffectCost = 'light' | 'medium' | 'heavy';

export interface ArtisticEffectDef {
  id: ArtisticEffectId;
  /** Nome pt-BR da interface (galeria, dica). */
  label: string;
  /** Uma linha pt-BR com o visual (dica da galeria). */
  look: string;
  category: ArtisticCategory;
  family: ArtisticFamily;
  /** `PowerPoint: <pt-BR> / <en>` ou ausente (novo). */
  powerpoint?: string;
  cost: EffectCost;
  seeded: boolean;
  alpha: AlphaMode;
  params: readonly ParamSpec[];
  /**
   * Versão do kernel (padrão 1). SUBA quando a saída mudar para os mesmos parâmetros — entra na chave do cache do
   * build e do editor (`artisticKernelTag`). Pendente = `p` na etiqueta.
   */
  version?: number;
  /** Kernel ainda não escrito (esqueleto): devolve a imagem igual. A família tira a marca ao entregar. */
  pending?: true;
  /**
   * O kernel: lê `src` (RGBA alfa reto, NÃO altera) e devolve uma imagem NOVA do mesmo tamanho. Não aplica `amount`
   * (o despacho mistura) nem precisa copiar o alfa em `preserve` (o despacho copia).
   */
  apply(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array;
}

// ---------------------------------------------------------------------------
// Construtores de especificação (as famílias usam)
// ---------------------------------------------------------------------------

export const num = (
  key: string,
  label: string,
  unit: ParamUnit,
  min: number,
  max: number,
  def: number,
  step?: number,
): ParamSpec =>
  step === undefined
    ? { key, label, kind: 'number', unit, min, max, default: def }
    : { key, label, kind: 'number', unit, min, max, default: def, step };
export const bool = (key: string, label: string, def: boolean): ParamSpec => ({
  key,
  label,
  kind: 'boolean',
  default: def,
});
export const color = (key: string, label: string, def: string): ParamSpec => ({
  key,
  label,
  kind: 'color',
  default: def,
});
export const choice = (key: string, label: string, def: string, choices: readonly [string, string][]): ParamSpec => ({
  key,
  label,
  kind: 'choice',
  default: def,
  choices: choices.map(([value, l]) => ({ value, label: l })),
});

/** Kernel do esqueleto: devolve a imagem igual (marca `pending`). */
export const pendingApply = (src: Uint8Array): Uint8Array => src.slice();
