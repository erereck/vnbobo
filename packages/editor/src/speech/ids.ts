/**
 * Constantes da FALA v0 (dono: E15) num módulo SEM importações: os registros por `import.meta.glob`
 * (`app/extensions.tsx` recolhe `*.bottom.tsx`/`*.overlay.tsx`; `builtin.ts`, os `*.commands.ts`) formam
 * ciclos com `state.ts` — valor lido na AVALIAÇÃO do módulo (o ID da aba, o da janela, os 9 atalhos) tem
 * de vir daqui, senão chega `undefined` conforme a ordem de carga (medido no teste do app).
 */

/** `view.ext.speech` (`SpeechViewExt`). */
export const SPEECH_EXT = 'speech';
/** ID da aba Fala na área inferior (`view.ext.bottom`). */
export const SPEECH_BOTTOM_ID = 'speech';
/** ID da janela modal Personagens (`openModal`/`OVERLAYS`). */
export const CHARACTERS_MODAL = 'speech.characters';
/** Quantos personagens têm atalho (Ctrl+1..9). */
export const SPEAKER_KEYS = 9;
/** ID da janela "Concluir migração antes" da Nova Fala vinculada num projeto em migração (V03). */
export const MIGRATE_MODAL = 'speech.migrate';
/** `view.ext.script` (Modo Roteiro, V03). */
export const SCRIPT_EXT = 'script';
/** ID da janela do colar do Modo Roteiro (V03). */
export const PASTE_MODAL = 'script.paste';
