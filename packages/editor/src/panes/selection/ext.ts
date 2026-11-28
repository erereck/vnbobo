/**
 * Ponto de extensão do PAINEL DE SELEÇÃO — PAPÉIS (contrato do arquiteto do editor — esqueleto da F5,
 * W9; docs/PLANO_F5.md §2). PURO: só tipos e a regra de recolher. O contrato é do arquiteto do editor
 * mesmo com a pasta sendo da V02 na F5 (mudar a interface = pedido; acrescentar campo opcional é livre).
 *
 * `panes/selection/roles*.tsx` (dono: V05 — PLANO_F5 §3) exporta `SELECTION_ROLES: readonly
 * SelectionRolesDef[]`, recolhido pelo `SelectionPane.tsx`. Sem editar o painel, a tarefa:
 *
 * - põe um SELO de papel na linha de cada objeto ("Fala", "Nome", "Retrato", "Caixa", "Avançar" — as
 *   vagas do layout no Slide Mestre, ou o `text.role` da Fala v0 num slide comum), entre o nome e os
 *   ícones de interação, com a dica dizendo o que o papel faz;
 * - opcionalmente torna o selo clicável (`activate` — ex. abrir o menu "Papel ▸"; a linha não é
 *   selecionada pelo clique no selo e o arrastar não começa nele);
 * - opcionalmente mostra uma FAIXA logo abaixo do topo do painel (`header` — ex. "Falta a vaga Nome").
 *
 * Itens de menu de contexto continuam pelo registro de menus: `panes/selection/roles.menu.ts`
 * (`MENU_ITEMS` com `menu: 'selectionPane'`) já é recolhido por `app/menus/contrib.ts`.
 *
 * Desempenho (o painel abre num slide de 173 objetos sem custo por linha): `roles` é PURO e roda UMA
 * vez por (projeto, slide visto) — o painel memoiza; a linha só lê o selo pronto (texto e dica).
 *
 * Importe daqui só TIPOS: o painel recolhe o seu arquivo; o seu arquivo não importa o painel.
 */
import type { ComponentType } from 'react';
import type { ObjectId, Project, Slide, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { collectContributions } from '../../app/collect.ts';
import type { EditorDoc } from '../../doc/model.ts';

/** Selo de papel de uma linha. */
export interface SelectionRoleBadge {
  /** Texto curto ("Fala", "Nome", "Retrato", "Caixa", "Avançar"). */
  readonly label: string;
  /** Dica (o que o papel faz no jogo). */
  readonly tip: string;
  /** Cor: `brand` (vaga do layout), `neutral` (padrão), `warning` (papel com problema). */
  readonly tone?: 'brand' | 'neutral' | 'warning';
}

/** O que o painel passa a `roles` e à faixa. */
export interface SelectionRolesContext {
  readonly doc: EditorDoc;
  readonly project: Project;
  readonly slideId: SlideId;
  /** O slide VISTO (o que o painel lista; na F5, o resolvido — ou o pseudo-slide `layout:<id>`). */
  readonly slide: Slide;
}

export interface SelectionRolesDef {
  /** ID estável (`layout.roles`). */
  readonly id: string;
  readonly order: number;
  /** Papel de cada objeto (`null` = nenhum neste slide). PURO; memoizado pelo painel por (projeto, slide). */
  roles(ctx: SelectionRolesContext): ReadonlyMap<ObjectId, SelectionRoleBadge> | null;
  /** Clique (ou Enter) no selo. Ausente = o selo é só informativo. */
  activate?(env: EditorEnv, slide: SlideId, object: ObjectId): void;
  /** Faixa abaixo do topo do painel (monta com o painel; leia o store pelos ganchos de `app/env.tsx`). */
  readonly header?: ComponentType<{ readonly ctx: SelectionRolesContext }>;
}

/** Módulo `panes/selection/roles*.tsx`. */
export interface SelectionRolesModule {
  readonly SELECTION_ROLES: readonly SelectionRolesDef[];
}

export function collectSelectionRoles(modules: Readonly<Record<string, unknown>>): SelectionRolesDef[] {
  return collectContributions<SelectionRolesDef>(modules, 'SELECTION_ROLES', 'Painel de Seleção');
}

/** Um selo pronto para a linha (com a extensão que o desenhou, para o clique). */
export interface RoleBadgeView extends SelectionRoleBadge {
  readonly def: string;
  readonly clickable: boolean;
}

/** Os selos de cada objeto (todas as extensões, na ordem); `null` = nenhum selo no slide. */
export function roleBadges(
  defs: readonly SelectionRolesDef[],
  ctx: SelectionRolesContext,
): ReadonlyMap<ObjectId, readonly RoleBadgeView[]> | null {
  let out: Map<ObjectId, RoleBadgeView[]> | null = null;
  for (const d of defs) {
    const map = d.roles(ctx);
    if (!map) continue;
    for (const [id, b] of map) {
      out ??= new Map();
      const list = out.get(id) ?? [];
      list.push({ ...b, def: d.id, clickable: !!d.activate });
      out.set(id, list);
    }
  }
  return out;
}
