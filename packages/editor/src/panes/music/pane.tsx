/** Registro do painel Músicas no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { MusicPane } from './MusicPane.tsx';

export const PANE: TaskPaneDef = { id: 'music', title: 'Músicas', component: MusicPane };
