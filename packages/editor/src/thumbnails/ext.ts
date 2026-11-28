/**
 * Ponto de extensão da FAIXA DE MINIATURAS — CAMADAS (contrato do arquiteto do editor — esqueleto da F5,
 * W9; docs/PLANO_F5.md §2). PURO: só tipos e as contas de geometria/recolher.
 *
 * Um módulo `src/<área>/<nome>.strip.tsx` de qualquer tarefa exporta `STRIP_LAYERS: readonly
 * StripLayerDef[]`, recolhido pela faixa (`ThumbnailPane.tsx`; os SELOS também pela Classificação de
 * Slides). Donos previstos (PLANO_F5 §3): **V06** — zonas de música (`src/music/zones/*.strip.tsx`) e
 * **V09** — selos "vinculada a N"/"base de N", realce da família e blocos recolhíveis
 * (`src/thumbnails/blocks/*.strip.tsx`). Sem editar a faixa, uma camada pode:
 *
 * - **`gutter`**: reservar uma CALHA (px) ao lado das miniaturas — `start` (à esquerda do número) ou
 *   `end` (à direita da miniatura); a faixa encolhe a miniatura para caber e passa a posição da calha à
 *   camada (`StripLayerProps.gutter`);
 * - **`component`**: desenhar por cima (`above`, padrão) ou por baixo (`below`) das linhas, dentro do
 *   conteúdo que ROLA (coordenadas do conteúdo em px: `offsets[i]` é o topo da linha `i`) — recebe as
 *   linhas, os deslocamentos e a janela montada (`from`/`to`): desenhe só o que cruza a janela (a faixa tem
 *   2.473 linhas no SUB). A camada não recebe o mouse (`pointer-events: none`); um elemento que precise
 *   dele (a borda arrastável de uma zona) põe `pointer-events: auto` e o atributo `data-strip-interactive`
 *   — o arrastar de slides da faixa não começa nele;
 * - **`useBadges`**: pôr um SELO no canto da moldura de cada miniatura (faixa e Classificação);
 * - **`useRows`** + **`row`**: REESCREVER as linhas — trocar um trecho de linhas de slide por UMA linha
 *   `custom` (o bloco recolhido), desenhada pelo componente `row` da camada. A faixa continua dona da
 *   rolagem, da virtualização, do arrastar (a linha `custom` aceita soltar antes/depois dela) e de seguir o
 *   slide ativo (um slide dentro do bloco = a linha do bloco — `rowOfSlide`).
 *
 * `useBadges`/`useRows` são GANCHOS do React: a faixa chama os de cada camada sempre na MESMA ordem (a
 * lista de camadas é fixa — recolhida uma vez); dentro deles valem `useEditor`, `useMemo`… Devolvam
 * referências ESTÁVEIS quando nada mudou (o `useRows` alimenta a virtualização: lista nova = medir tudo de
 * novo). Desempenho (V06/V09): p95 ≤ 20 ms por quadro rolando a faixa de 1.071 slides.
 *
 * Importe daqui só TIPOS e as funções puras: a faixa recolhe o seu arquivo; o seu arquivo não importa a
 * faixa.
 */
import type { ComponentType, PointerEvent as ReactPointerEvent } from 'react';
import type { SlideId } from '@vnbobo/format';
import { collectContributions } from '../app/collect.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { CustomRow, RowMetrics, ThumbRow } from './virtual.ts';

/** Selo no canto da moldura de uma miniatura. */
export interface StripBadge {
  /** Texto curto ("base de 12", "vinculada"). */
  readonly label: string;
  /** Dica. */
  readonly tip: string;
  readonly tone?: 'brand' | 'neutral' | 'warning';
}

/** Uma faixa horizontal (px do conteúdo). */
export interface StripSpan {
  readonly x: number;
  readonly width: number;
}

/** O que a faixa passa à camada (`component`). */
export interface StripLayerProps {
  readonly doc: EditorDoc;
  /** As linhas da faixa (já reescritas pelas camadas), o topo de cada uma e a altura total (px). */
  readonly rows: readonly ThumbRow[];
  readonly offsets: readonly number[];
  readonly total: number;
  /** Janela montada: linhas `[from, to)`. */
  readonly from: number;
  readonly to: number;
  /** Largura do conteúdo (px). */
  readonly width: number;
  /** Onde fica a moldura das miniaturas (x e largura). */
  readonly frame: StripSpan;
  /** A calha desta camada (`gutter`), ou `null`. */
  readonly gutter: StripSpan | null;
  readonly metrics: RowMetrics;
}

/** O que a faixa passa a `useRows` (`null` = nenhum projeto aberto: as linhas vêm vazias). */
export interface StripRowsContext {
  readonly doc: EditorDoc;
  readonly metrics: RowMetrics;
}

/** O que a faixa passa ao componente de uma linha `custom` da camada. */
export interface StripCustomRowProps {
  readonly row: CustomRow;
  readonly doc: EditorDoc;
  /** Largura da miniatura (px) e onde fica a moldura. */
  readonly frame: StripSpan;
  readonly metrics: RowMetrics;
  /** Algum slide do bloco está selecionado / o slide ativo está no bloco. */
  readonly selected: boolean;
  readonly active: boolean;
  /**
   * Começa o arrastar de slides pela linha (chame no `onPointerDown`): seleciona os slides do bloco se
   * ainda não estavam todos selecionados e arrasta a seleção — "arrastar um bloco move a família".
   */
  startDrag(e: ReactPointerEvent): void;
  /** O clique que vem junto com o soltar de um arrasto deve ser ignorado? (chame no `onClick`). */
  consumeClick(): boolean;
}

export interface StripLayerDef {
  /** ID estável (`music.zones`, `blocks.families`). */
  readonly id: string;
  /** Ordem: das calhas (de fora para dentro), do desenho (maior por cima) e de `useRows` (em cadeia). */
  readonly order: number;
  readonly gutter?: { readonly side: 'start' | 'end'; readonly width: number };
  /**
   * Gancho: a calha vale AGORA? `false` = a camada não reserva a calha (a miniatura usa a largura toda e o
   * componente recebe `gutter: null`) — ex. as zonas de música num projeto sem faixa nenhuma (W9, pedido 1 da
   * V06). Ausente = sempre. Chamado em todo desenho da faixa, na ordem das camadas.
   */
  readonly useGutter?: () => boolean;
  /** Desenho dentro do conteúdo que rola; `placement` padrão `above`. */
  readonly component?: ComponentType<StripLayerProps>;
  readonly placement?: 'above' | 'below';
  /** Gancho: o selo de cada slide (`null` = sem selo neste projeto/estado). */
  readonly useBadges?: () => ((slide: SlideId) => StripBadge | null) | null;
  /**
   * Gancho: reescreve as linhas (recebe as das camadas anteriores; devolva as MESMAS quando não mexer).
   * `ctx` é `null` sem projeto aberto (devolva `rows`).
   */
  readonly useRows?: (rows: readonly ThumbRow[], ctx: StripRowsContext | null) => readonly ThumbRow[];
  /** Desenho das linhas `custom` com `layer` = este `id` (obrigatório se `useRows` cria alguma). */
  readonly row?: ComponentType<StripCustomRowProps>;
}

/** Módulo `src/**\/*.strip.tsx`. */
export interface StripLayersModule {
  readonly STRIP_LAYERS: readonly StripLayerDef[];
}

export function collectStripLayers(modules: Readonly<Record<string, unknown>>): StripLayerDef[] {
  return collectContributions<StripLayerDef>(modules, 'STRIP_LAYERS', 'Faixa de miniaturas');
}

/** Larguras das calhas (somas de cada lado) e onde fica a de cada camada. */
export interface StripGeometry {
  /** Calhas à esquerda e à direita (px). */
  readonly start: number;
  readonly end: number;
  /** Calha de cada camada (x a partir da borda esquerda do conteúdo). */
  readonly gutters: ReadonlyMap<string, StripSpan>;
}

/**
 * Geometria das calhas para a largura `width` do conteúdo: as `start` lado a lado a partir da esquerda
 * (na ordem), as `end` a partir da direita (a 1ª na borda). `off` = camadas cuja calha não vale agora
 * (`useGutter` devolveu `false`).
 */
export function stripGeometry(
  defs: readonly StripLayerDef[],
  width: number,
  off: ReadonlySet<string> = new Set(),
): StripGeometry {
  const gutters = new Map<string, StripSpan>();
  let start = 0;
  let end = 0;
  for (const d of defs) {
    const g = d.gutter;
    if (!g || !(g.width > 0) || off.has(d.id)) continue;
    if (g.side === 'start') {
      gutters.set(d.id, { x: start, width: g.width });
      start += g.width;
    } else {
      end += g.width;
      gutters.set(d.id, { x: width - end, width: g.width });
    }
  }
  return { start, end, gutters };
}

/** Os slides de uma linha (a de slide ou os de um bloco `custom`; cabeçalhos = nenhum). */
export function slidesOfRow(row: ThumbRow): readonly SlideId[] {
  return row.kind === 'slide' ? [row.slide] : row.kind === 'custom' ? row.slides : [];
}
