/** Aba **Fala** da área inferior, ao lado das Anotações (Fala v0 — docs/EDITOR.md §12.0; dono: E15). */
import type { BottomPaneDef } from '../app/extensions.tsx';
import { SpeechPane } from './SpeechPane.tsx';
import { SPEECH_BOTTOM_ID } from './ids.ts';

export const BOTTOM_PANES: readonly BottomPaneDef[] = [
  { id: SPEECH_BOTTOM_ID, title: 'Fala', order: 10, component: SpeechPane },
];
