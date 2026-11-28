/**
 * Selo "ƒ" no PAINEL DE SELEÇÃO (dono: L06 — PLANO_F6 L06; F6_DESENHO §D5.3, §D5.7; ponto de extensão
 * `SELECTION_ROLES` do arquiteto do editor): cada objeto com **Visível quando…**, **Habilitado quando…** ou **Trocar
 * imagem conforme…** mostra "ƒ" com as frases na dica ("Visível quando Placar ≥ 3") — um ícone DIFERENTE do "Gatilho
 * de animação" (que continua do Painel de Animação). Clicar no selo seleciona o objeto e abre Formatar › Lógica.
 *
 * `roles` é PURO e roda uma vez por (projeto, slide visto) — o painel memoiza.
 */
import type { ObjectId } from '@vnbobo/format';
import { objectsWithLogic } from '../../logic/model.ts';
import { openFormatPane } from '../format/view.ts';
import type { SelectionRoleBadge, SelectionRolesContext, SelectionRolesDef } from './ext.ts';

function logicRoles(ctx: SelectionRolesContext): ReadonlyMap<ObjectId, SelectionRoleBadge> | null {
  if (!ctx.doc.slides[ctx.slideId]) return null;
  const found = objectsWithLogic(ctx.doc, ctx.slideId);
  if (!found.size) return null;
  const out = new Map<ObjectId, SelectionRoleBadge>();
  for (const [id, phrases] of found)
    out.set(id, {
      label: 'ƒ',
      tip: `${phrases.join(' · ')}. Clique para editar em Formatar › Lógica.`,
      tone: 'neutral',
    });
  return out;
}

export const SELECTION_ROLES: readonly SelectionRolesDef[] = [
  {
    id: 'logic.conditions',
    order: 30,
    roles: logicRoles,
    activate(env, slide, object) {
      const st = env.store.getState();
      st.select({ slide, slides: [slide], objects: [object] });
      openFormatPane(env, { mode: 'object', tab: 'size' });
    },
  },
];
