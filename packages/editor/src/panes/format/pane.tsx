/** Registro do painel Formatar no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { FormatPane } from './FormatPane.tsx';

export const PANE: TaskPaneDef = { id: 'format', title: 'Formatar', component: FormatPane };
