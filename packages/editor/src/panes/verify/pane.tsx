/** Registro do painel Verificar Jogo no painel de tarefas (recolhido por `panes/TaskPane.tsx`) — E13. */
import type { TaskPaneDef } from '../TaskPane.tsx';
import { VerifyPane } from './VerifyPane.tsx';

export const PANE: TaskPaneDef = { id: 'verify', title: 'Verificar Jogo', component: VerifyPane };
