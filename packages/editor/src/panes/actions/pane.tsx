/** Registro do painel Configurações de Ação no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { ActionsPane } from './ActionsPane.tsx';

export const PANE: TaskPaneDef = { id: 'actions', title: 'Configurações de Ação', component: ActionsPane };
