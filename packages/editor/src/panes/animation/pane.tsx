/** Registro do Painel de Animação no painel de tarefas (recolhido por `panes/TaskPane.tsx`). */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { AnimationPane } from './AnimationPane.tsx';

export const PANE: TaskPaneDef = { id: 'animation', title: 'Painel de Animação', component: AnimationPane };
