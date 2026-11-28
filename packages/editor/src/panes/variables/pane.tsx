/** Registro do painel Variáveis no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { VariablesPane } from './VariablesPane.tsx';

export const PANE: TaskPaneDef = { id: 'variables', title: 'Variáveis', component: VariablesPane };
