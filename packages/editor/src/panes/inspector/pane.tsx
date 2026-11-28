/** Registro do inspetor JSON do Objeto no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { InspectorPane } from './InspectorPane.tsx';

export const PANE: TaskPaneDef = { id: 'inspector', title: 'JSON do Objeto', component: InspectorPane };
