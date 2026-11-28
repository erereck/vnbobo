/**
 * Desenha o MODO DE EXIBIÇÃO de uma tarefa (`VIEW_MODES` — `view-modes.ts`) por cima da área principal enquanto
 * `view.mode` é o ID dele (F6, L01). Sem modos recolhidos (ou com Normal/Classificação), não desenha nada.
 */
import { makeStyles } from '@fluentui/react-components';
import { useEditor } from './env.tsx';
import type { OverlayDef } from './extensions.tsx';
import { useMainArea } from './main-area.ts';
import { OFFICE_COLORS } from './theme.ts';
import { collectViewModes, type ViewModeDef } from './view-modes.ts';

/** Os modos das tarefas (`src/**\/*.view.tsx`). */
export const VIEW_MODE_DEFS: readonly ViewModeDef[] = collectViewModes(
  import.meta.glob('../**/*.view.tsx', { eager: true }),
);

const useStyles = makeStyles({
  area: {
    position: 'fixed',
    zIndex: 20,
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: OFFICE_COLORS.workspace,
    borderTop: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    overflow: 'hidden',
  },
});

/** A sobreposição (exportada para os testes darem os modos deles). */
export function ViewModeLayer({ modes = VIEW_MODE_DEFS }: { modes?: readonly ViewModeDef[] } = {}) {
  const mode = useEditor((s) => s.view.mode);
  const hasDoc = useEditor((s) => s.doc !== null);
  const modal = useEditor((s) => s.view.modals.length > 0);
  const def = modes.find((m) => m.id === mode) ?? null;
  return def && hasDoc && !modal ? <ViewModeHost def={def} /> : null;
}

/**
 * A área do Normal POR BAIXO de um modo de tarefa (F6 — W13 onda 2, Pedido 5 da L09): continua no DOM e em dia (o
 * slide ativo na faixa e no palco, as medidas do `useMainArea`), mas não é PINTADA nem recebe foco/toque — com o Mapa
 * aberto, um clique num bloco esperava 190–350 ms pelo quadro pintando o slide escondido, mesmo com a máquina livre.
 */
export const NORMAL_AREA_COVERED_CSS =
  '[data-testid="thumbnails"], [data-testid="slide-canvas"], [data-testid^="task-pane-"] { visibility: hidden !important; }';

function ViewModeHost({ def }: { def: ViewModeDef }) {
  const styles = useStyles();
  const area = useMainArea(def.id);
  if (!area) return null;
  const Component = def.component;
  return (
    <div
      className={styles.area}
      style={{ top: area.top, left: area.left, width: area.width, height: area.height }}
      role="region"
      aria-label={def.label}
      data-testid="view-mode"
      data-view-mode={def.id}
    >
      <style data-nv-view-mode-cover="">{NORMAL_AREA_COVERED_CSS}</style>
      <Component area={area} />
    </div>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'app.viewModes', order: 11, component: () => <ViewModeLayer /> }];
