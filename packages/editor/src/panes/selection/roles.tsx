/**
 * PAPÉIS no Painel de Seleção (dono: V05 — docs/PLANO_F5.md; ponto de extensão `panes/selection/ext.ts` do
 * arquiteto do editor). Dois selos, um por fonte do papel:
 *
 * - **vagas do layout** (`layout.roles`, tom `brand`, CLICÁVEIS): num slide que usa um layout de jogo, os
 *   objetos do layout com vaga — "Fala", "Nome", "Retrato", "Caixa", "Avançar" (as mensagens do chat, "Fala")
 *   —; no pseudo-slide `layout:<id>`, as vagas do próprio layout. Clicar abre o Slide Mestre com o objeto
 *   selecionado. A faixa no topo avisa quando a fala do slide não tem lugar (layout sem vaga Fala, ou fala
 *   sem layout), com o botão para o Slide Mestre;
 * - **Fala v0** (`speech.roles`, tom `neutral`, informativo): num slide sem layout, as caixas com
 *   `text.role` (`dialogue`/`speaker`) e o ▶ (`advance-button`).
 *
 * `roles` é PURO e roda uma vez por (projeto, slide visto) — o painel memoiza.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import type { LayoutDef, LayoutSlot, ObjectId } from '@vnbobo/format';
import { useEditorEnv } from '../../app/env.tsx';
import { layoutOfObject, roleName } from '../../doc/commands/layouts.ts';
import { layoutOfSlide, resolvedOf } from '../../doc/slide-view.ts';
import { openMaster } from '../../layouts/state.ts';
import type { SelectionRoleBadge, SelectionRolesContext, SelectionRolesDef } from './ext.ts';

const ROLE_TIPS: Readonly<Record<LayoutSlot['role'], string>> = {
  dialogue: 'Vaga Fala do layout: mostra o texto da fala de cada slide (o texto daqui é só o estilo).',
  speaker: 'Vaga Nome do layout: mostra o nome de quem fala (some na narração).',
  portrait: 'Vaga Retrato do layout: mostra a imagem de quem fala, pela expressão (some sem imagem).',
  box: 'Vaga Caixa do layout: decoração que recebe a cor de quem fala.',
  advance: 'Vaga Avançar do layout: o ▶ que aparece quando o texto termina.',
};

/** O layout de um slide visto (o próprio, no pseudo-slide) e os objetos dele que estão no palco. */
function layoutAt(ctx: SelectionRolesContext): { layout: LayoutDef; ids: ReadonlySet<ObjectId> | null } | null {
  const pseudo = layoutOfSlide(ctx.slideId);
  if (pseudo !== null) {
    const layout = ctx.project.layouts?.find((l) => l.id === pseudo);
    return layout ? { layout, ids: null } : null;
  }
  const r = resolvedOf(ctx.doc, ctx.slideId);
  return r?.layout ? { layout: r.layout, ids: r.layoutObjects } : null;
}

function layoutRoles(ctx: SelectionRolesContext): ReadonlyMap<ObjectId, SelectionRoleBadge> | null {
  const at = layoutAt(ctx);
  if (!at) return null;
  const out = new Map<ObjectId, SelectionRoleBadge>();
  const slots = at.layout.slots ?? [];
  for (const s of slots) {
    if (at.ids && !at.ids.has(s.object)) continue;
    const side = s.side ? ` (${s.side === 'left' ? 'esquerda' : 'direita'})` : '';
    out.set(s.object, {
      label: `${roleName(s.role)}${side}`,
      tip: `${ROLE_TIPS[s.role]}${s.tint ? ' Recebe a cor de quem fala.' : ''} Clique para editar no Slide Mestre.`,
      tone: 'brand',
    });
  }
  // chat: as mensagens (IDs sintéticos — a vaga Fala repetida) também são "Fala"
  if (at.ids && (at.layout.behavior ?? 'adv') === 'chat') {
    const own = new Set((at.layout.objects ?? []).map((o) => o.id));
    for (const id of at.ids) {
      if (own.has(id) || out.has(id)) continue;
      out.set(id, {
        label: 'Fala',
        tip: 'Mensagem da conversa (a vaga Fala do layout, uma por fala da página).',
        tone: 'brand',
      });
    }
  }
  return out.size ? out : null;
}

function speechRoles(ctx: SelectionRolesContext): ReadonlyMap<ObjectId, SelectionRoleBadge> | null {
  if (layoutOfSlide(ctx.slideId) !== null || resolvedOf(ctx.doc, ctx.slideId)?.layout) return null;
  const out = new Map<ObjectId, SelectionRoleBadge>();
  const walk = (list: SelectionRolesContext['slide']['objects']): void => {
    for (const o of list) {
      if (o.kind === 'shape' && o.text?.role === 'dialogue')
        out.set(o.id, { label: 'Fala', tip: 'Caixa de fala: a aba Fala edita este texto; Nova Fala esvazia.' });
      else if (o.kind === 'shape' && o.text?.role === 'speaker')
        out.set(o.id, { label: 'Nome', tip: 'Etiqueta do nome de quem fala: Falante (Ctrl+1..9) troca.' });
      else if (o.tags?.includes('advance-button'))
        out.set(o.id, { label: 'Avançar', tip: 'O ▶ da fala (recebe a cor de quem fala no Falante).' });
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(ctx.slide.objects);
  return out.size ? out : null;
}

const useStyles = makeStyles({
  band: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '4px 8px',
    fontSize: tokens.fontSizeBase200,
    color: tokens.colorPaletteDarkOrangeForeground1,
    backgroundColor: tokens.colorPaletteYellowBackground1,
  },
  text: { flex: 1, minWidth: 0 },
  button: { flexShrink: 0, '@media (pointer: coarse)': { minHeight: '44px' } },
});

/** A faixa do topo: a fala deste slide não tem lugar no palco. */
function LayoutHeader({ ctx }: { ctx: SelectionRolesContext }) {
  const env = useEditorEnv();
  const styles = useStyles();
  if (layoutOfSlide(ctx.slideId) !== null) {
    const l = ctx.project.layouts?.find((x) => x.id === layoutOfSlide(ctx.slideId));
    if (!l || (l.slots ?? []).some((s) => s.role === 'dialogue')) return null;
    return (
      <div className={styles.band} role="status" data-layout-header="no-dialogue">
        <span className={styles.text}>Falta a vaga Fala: dê o papel Fala a uma forma com texto.</span>
      </div>
    );
  }
  const r = resolvedOf(ctx.doc, ctx.slideId);
  if (!r?.line) return null;
  if (!r.layout) {
    return (
      <div className={styles.band} role="status" data-layout-header="no-layout">
        <span className={styles.text}>Esta fala não tem layout: o texto não aparece (Página Inicial › Layout).</span>
      </div>
    );
  }
  if ((r.layout.slots ?? []).some((s) => s.role === 'dialogue')) return null;
  const layout = r.layout;
  return (
    <div className={styles.band} role="status" data-layout-header="no-dialogue">
      <span
        className={styles.text}
      >{`O layout "${layout.name}" não tem a vaga Fala: a fala deste slide não aparece.`}</span>
      <Button size="small" className={styles.button} onClick={() => openMaster(env.store, { layout: layout.id })}>
        Slide Mestre
      </Button>
    </div>
  );
}

export const SELECTION_ROLES: readonly SelectionRolesDef[] = [
  {
    id: 'layout.roles',
    order: 10,
    roles: layoutRoles,
    activate(env, slide, object) {
      const s = env.store.getState();
      const pseudo = layoutOfSlide(slide);
      const layout = pseudo ?? (s.doc ? resolvedOf(s.doc, slide)?.layout?.id : undefined) ?? layoutOfObject(object);
      if (!layout) return;
      openMaster(env.store, { layout, object: layoutOfObject(object) === layout ? object : null });
    },
    header: LayoutHeader,
  },
  { id: 'speech.roles', order: 20, roles: speechRoles },
];
