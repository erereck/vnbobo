/** Registro do Painel de Seleção no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { SelectionPane } from './SelectionPane.tsx';

export const PANE: TaskPaneDef = { id: 'selection', title: 'Seleção', component: SelectionPane };
