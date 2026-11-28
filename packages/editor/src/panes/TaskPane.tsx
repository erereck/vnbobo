/**
 * Painel de tarefas à direita (um por vez, como no PowerPoint). Cada painel mora na pasta da
 * tarefa dona (`panes/<nome>/`) e se registra com `panes/<nome>/pane.tsx` exportando `PANE` —
 * recolhido aqui automaticamente (nenhuma tarefa edita este arquivo). Seleção (E07), Formatar
 * (E08), Animação (E10), Configurações de Ação (E11).
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import type { ComponentType } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { OFFICE_COLORS } from '../app/theme.ts';
import { pendingNote } from '../commands-ui/registry.ts';
import type { TaskPaneId } from '../doc/store.ts';

export interface TaskPaneDef {
  id: TaskPaneId;
  /** Título no cabeçalho, como no PowerPoint ("Seleção", "Formatar Forma"). */
  title: string;
  component: ComponentType;
}

const PLANNED: Record<TaskPaneId, { title: string; task: string }> = {
  selection: { title: 'Seleção', task: 'E07' },
  format: { title: 'Formatar', task: 'E08' },
  animation: { title: 'Painel de Animação', task: 'E10' },
  actions: { title: 'Configurações de Ação', task: 'E11' },
  variables: { title: 'Variáveis', task: 'E11' },
  music: { title: 'Músicas', task: 'E08' },
  find: { title: 'Localizar', task: 'E04' },
  verify: { title: 'Verificar Jogo', task: 'E13' },
  inspector: { title: 'JSON do Objeto', task: 'E03' },
};

const modules = import.meta.glob<{ PANE: TaskPaneDef }>('./*/pane.tsx', { eager: true });
const PANES = new Map<TaskPaneId, TaskPaneDef>(Object.values(modules).map((m) => [m.PANE.id, m.PANE] as const));

const useStyles = makeStyles({
  pane: { display: 'flex', flexDirection: 'column', height: '100%', backgroundColor: '#FFFFFF' },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '6px 8px 6px 12px',
    borderBottom: `1px solid ${OFFICE_COLORS.ribbonBorder}`,
    fontSize: tokens.fontSizeBase400,
    fontWeight: tokens.fontWeightSemibold,
  },
  body: { flexGrow: 1, overflowY: 'auto' },
  pending: { padding: '12px', color: tokens.colorNeutralForeground3 },
});

export function TaskPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const id = useEditor((s) => s.view.taskPane);
  if (!id) return null;
  const pane = PANES.get(id);
  const title = pane?.title ?? PLANNED[id].title;
  const Body = pane?.component;
  return (
    <aside className={styles.pane} aria-label={title} data-testid={`task-pane-${id}`}>
      <div className={styles.header}>
        <span>{title}</span>
        <Button
          size="small"
          appearance="subtle"
          aria-label="Fechar painel"
          onClick={() => env.store.getState().setView({ taskPane: null })}
        >
          ✕
        </Button>
      </div>
      <div className={styles.body}>
        {Body ? (
          <Body />
        ) : (
          <div className={styles.pending}>Em construção — {pendingNote({ pending: PLANNED[id].task })}.</div>
        )}
      </div>
    </aside>
  );
}
