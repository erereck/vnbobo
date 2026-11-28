/**
 * Predefinições da vitrine (F8.03d; `docs/ROTEIRO_VITRINE.md` §9): luzes, cartões, carimbos, estilos de texto e
 * posições do menu. Todas usam SÓ as fontes livres de `@vnbobo/fonts` (CLAUDE.md, inegociável 4). O `palco*.json` de
 * um projeto acrescenta ou substitui pelo nome (chaves `luzes`, `cartoes`, `carimbos`, `estilosVitrine`, `menu`,
 * lidas por `ctx.resolve.stageData`). Puro. Dono: F8.03d.
 */
import type { MenuPlacement } from '../../extension.ts';

/** Uma luz (`@luz <nome>`): cor e opacidade do véu. */
export interface LightPreset {
  readonly cor: string;
  readonly opacidade: number;
}

export const LIGHT_PRESETS: Readonly<Record<string, LightPreset>> = Object.freeze({
  noite: { cor: '#0B1640', opacidade: 0.45 },
  entardecer: { cor: '#C2561A', opacidade: 0.28 },
  amanhecer: { cor: '#F2B36B', opacidade: 0.22 },
  nublado: { cor: '#5A6470', opacidade: 0.3 },
  lembranca: { cor: '#8A6A3A', opacidade: 0.3 },
  alerta: { cor: '#B01020', opacidade: 0.3 },
  escuro: { cor: '#000000', opacidade: 0.55 },
});

/** Um estilo de texto da vitrine (cartão, carimbo, `@objeto … estilo=` sem estilo no palco). */
export interface VitrineTextStyle {
  readonly fonte: string;
  readonly tamanho: number;
  readonly cor: string;
  readonly negrito?: boolean;
  readonly italico?: boolean;
  /** Fundo da caixa (`#RRGGBB[AA]`). */
  readonly fundo?: string;
  /** Contorno da caixa. */
  readonly borda?: string;
  readonly larguraBorda?: number;
  /** Giro (graus). */
  readonly rot?: number;
}

/**
 * Biblioteca de estilos de texto com as fontes livres (PE09): cada um legível sobre fundo claro OU escuro pelo
 * próprio fundo da caixa (contraste ≥ 4,5:1 conferido em `test/vitrine-texto.test.ts`).
 */
export const TEXT_STYLES: Readonly<Record<string, VitrineTextStyle>> = Object.freeze({
  diario: { fonte: 'Comic Relief', tamanho: 20, cor: '#1E2A44', fundo: '#FFF8E7F2' },
  cupom: { fonte: 'Barlow Condensed', tamanho: 18, cor: '#FFFFFF', negrito: true, fundo: '#1D3557E6' },
  mural: { fonte: 'Archivo Black', tamanho: 22, cor: '#FFFFFF', fundo: '#2D6A4FF2', borda: '#FFFFFF', larguraBorda: 2 },
  quadrinho: { fonte: 'Anton', tamanho: 28, cor: '#1A1A1A', fundo: '#F4D35EF2' },
  datilografado: { fonte: 'Cascadia Mono', tamanho: 17, cor: '#FFFFFF', fundo: '#000000B3' },
  jornal: { fonte: 'EB Garamond', tamanho: 20, cor: '#2B2118', fundo: '#F5EBDCF2' },
});

/** Um cartão (`@cartao "título" sub="…"`): estilos do título e do subtítulo e a faixa. */
export interface CardPreset {
  readonly titulo: VitrineTextStyle;
  readonly sub: VitrineTextStyle;
  /** Faixa atrás do texto (fração da altura do palco, centrada). */
  readonly faixa: { readonly cor: string; readonly altura: number };
}

export const CARD_PRESETS: Readonly<Record<string, CardPreset>> = Object.freeze({
  padrao: {
    titulo: { fonte: 'EB Garamond', tamanho: 40, cor: '#FFFFFF' },
    sub: { fonte: 'Barlow Condensed', tamanho: 20, cor: '#E8E8E8', italico: true },
    faixa: { cor: '#000000C0', altura: 0.34 },
  },
  claro: {
    titulo: { fonte: 'EB Garamond', tamanho: 40, cor: '#1A1A1A' },
    sub: { fonte: 'Barlow Condensed', tamanho: 20, cor: '#333333', italico: true },
    faixa: { cor: '#FFFFFFD9', altura: 0.34 },
  },
});

/** Carimbos (`@carimbo "texto"`): texto grande, girado, com contorno. */
export const STAMP_PRESETS: Readonly<Record<string, VitrineTextStyle>> = Object.freeze({
  padrao: {
    fonte: 'Archivo Black',
    tamanho: 34,
    cor: '#C01818',
    fundo: '#FFFFFF00',
    borda: '#C01818',
    larguraBorda: 4,
    rot: -12,
  },
  verde: {
    fonte: 'Archivo Black',
    tamanho: 34,
    cor: '#1B7A2E',
    fundo: '#FFFFFF00',
    borda: '#1B7A2E',
    larguraBorda: 4,
    rot: -8,
  },
});

/**
 * Posições do menu (`@escolha posicao=`, PE07) no formato do gancho (a) da F8.03a-fix (`CompileContext.placeMenu`):
 * a FAIXA vertical em que a pilha de opções se centra (frações da altura), a largura (fração) e o alinhamento.
 */
export const MENU_POSITIONS: Readonly<Record<string, MenuPlacement>> = Object.freeze({
  alto: { top: 0.03, bottom: 0.42, width: 0.6, align: 'centro' },
  baixo: { top: 0.36, bottom: 0.7, width: 0.6, align: 'centro' },
  esquerda: { top: 0.08, bottom: 0.66, width: 0.42, align: 'esquerda' },
  direita: { top: 0.08, bottom: 0.66, width: 0.42, align: 'direita' },
});

/** A chave `menu` do `palco*.json` (valores ≤ 1 = fração do palco; > 1 = pt). */
export interface StageMenuConfig {
  readonly topo?: number;
  readonly base?: number;
  readonly largura?: number;
  readonly alinhamento?: 'esquerda' | 'centro' | 'direita';
  /** v0.6 (PE33): onde a pilha encosta na faixa (e onde as visíveis se reempilham no player). */
  readonly pilha?: 'topo' | 'centro' | 'base';
}

/** v0.6 (PE33): `pilha=` / `menu.pilha` → `MenuPlacement.stack` (`ChoiceMenu.align`). */
export const MENU_STACKS: Readonly<Record<string, NonNullable<MenuPlacement['stack']>>> = Object.freeze({
  topo: 'top',
  centro: 'center',
  base: 'bottom',
});

/** A chave `menu` do palco → a posição do gancho (a) (frações). `null` = chave ausente ou inválida. */
export function stageMenuPlacement(raw: unknown, stage: { w: number; h: number }): MenuPlacement | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as StageMenuConfig;
  const frac = (v: unknown, ref: number): number | undefined =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? (v <= 1 ? v : v / ref) : undefined;
  const top = frac(m.topo, stage.h);
  const bottom = frac(m.base, stage.h);
  const width = frac(m.largura, stage.w);
  const align =
    m.alinhamento === 'esquerda' || m.alinhamento === 'direita' || m.alinhamento === 'centro'
      ? m.alinhamento
      : undefined;
  const stack = typeof m.pilha === 'string' && Object.hasOwn(MENU_STACKS, m.pilha) ? MENU_STACKS[m.pilha] : undefined;
  return {
    ...(stack ? { stack } : {}),
    ...(top !== undefined ? { top } : {}),
    ...(bottom !== undefined ? { bottom } : {}),
    ...(width !== undefined ? { width } : {}),
    ...(align ? { align } : {}),
  };
}

/** Lê um registro de predefinições do `palco*.json` (objeto de objetos) por cima das embutidas. */
export function presetsFrom<T>(builtin: Readonly<Record<string, T>>, extra: unknown): Readonly<Record<string, T>> {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return builtin;
  return { ...builtin, ...(extra as Record<string, T>) };
}
