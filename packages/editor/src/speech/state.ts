/**
 * Estado de visão e ações da FALA (Fala v0 do E15 — docs/EDITOR.md §12.0 — e o Painel de Fala da F5, V03 —
 * docs/PLANO_F5.md V03), usados pelos comandos de interface (`commands-ui/speech.commands.ts`), pela aba Fala
 * (`speech.bottom.tsx`), pelo controle Falante ▾ (`speaker.ribbon.tsx`), pelo Modo Roteiro (`src/script/`) e
 * pela janela Personagens (`characters.overlay.tsx`).
 *
 * `view.ext.speech` (`SpeechViewExt`): a janela Personagens aberta, o PEDIDO de foco da aba Fala (um contador:
 * a Nova Fala por Ctrl+Enter no palco leva o cursor para a aba, onde a próxima fala é digitada — uma ação por
 * fala) e o "Concluir migração antes" da Nova Fala vinculada num projeto importado em migração (PLANO_F5 regra
 * 8, EDITOR §8.4: criar slides lá se perderia na próxima importação).
 */
import type { Character, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { BOTTOM_EXT } from '../app/extensions.tsx';
import { isTypingTarget } from '../commands-ui/shortcuts.ts';
import { linkedLinesFor } from '../doc/commands/link.ts';
import {
  isLineSlide,
  newLine,
  setLineSpeaker,
  setSpeaker,
  speechModeOf,
  speechPartsOf,
} from '../doc/commands/speech.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { isScriptOpen, requestScriptEdit } from '../script/state.ts';
import { SPEECH_BOTTOM_ID, SPEECH_EXT } from './ids.ts';
import { dispatchRefitting, gestureKey, refitAfter } from './refit.ts';

export { CHARACTERS_MODAL, MIGRATE_MODAL, SPEAKER_KEYS, SPEECH_BOTTOM_ID, SPEECH_EXT } from './ids.ts';

export interface SpeechViewExt {
  /** Janela Personagens aberta. */
  readonly characters?: boolean;
  /** Pedido de foco na aba Fala (cresce a cada pedido). */
  readonly focus?: number;
  /** Janela "Concluir migração antes" aberta (o que fazer depois mora em `pendingAfterMigration`). */
  readonly migrate?: { readonly what: string };
}

const EMPTY: SpeechViewExt = Object.freeze({});

export function speechExt(view: Pick<ViewState, 'ext'>): SpeechViewExt {
  return (view.ext[SPEECH_EXT] as SpeechViewExt | undefined) ?? EMPTY;
}

function setSpeechExt(
  store: EditorStore,
  patch: { readonly [K in keyof SpeechViewExt]?: SpeechViewExt[K] | undefined },
): void {
  const st = store.getState();
  const next: Record<string, unknown> = { ...speechExt(st.view), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  st.setViewExt(SPEECH_EXT, next);
}

export function openCharacters(store: EditorStore): void {
  setSpeechExt(store, { characters: true });
}

export function closeCharacters(store: EditorStore): void {
  setSpeechExt(store, { characters: false });
}

/** Mostra a aba Fala (área inferior visível) e leva o cursor para ela. */
export function focusSpeechPane(store: EditorStore): void {
  const st = store.getState();
  if (!st.view.notesVisible) st.setView({ notesVisible: true });
  st.setViewExt(BOTTOM_EXT, SPEECH_BOTTOM_ID);
  setSpeechExt(store, { focus: (speechExt(st.view).focus ?? 0) + 1 });
}

/** Slides do Falante: os selecionados (o ativo, se a seleção não o inclui). */
export function speakerSlides(env: EditorEnv): SlideId[] {
  const { selection } = env.store.getState();
  if (!selection.slide) return [];
  return selection.slides.includes(selection.slide) ? [...selection.slides] : [selection.slide];
}

/**
 * O slide ativo tem fala — caixa (ou etiqueta) da Fala v0, ou uma fala da F5 (um PASSO de uma cadeia com layout
 * também: a Nova Fala vale lá, as vagas é que somem) — o Falante e a Nova Fala valem?
 */
export function hasSpeech(env: EditorEnv, need: 'dialogue' | 'any' = 'any'): boolean {
  const { doc, selection } = env.store.getState();
  if (!doc || !selection.slide || !doc.slides[selection.slide]) return false;
  const mode = speechModeOf(doc, selection.slide);
  if (mode.kind === 'line') return need === 'dialogue' || mode.hasLine;
  if (mode.kind === 'orphan') return true;
  const parts = speechPartsOf(doc, selection.slide);
  return need === 'dialogue' ? parts.dialogue.length > 0 : parts.dialogue.length > 0 || parts.speaker.length > 0;
}

/** O personagem `index` (0 = Ctrl+1). */
export function characterAt(env: EditorEnv, index: number): Character | null {
  return env.store.getState().doc?.project.characters[index] ?? null;
}

/** O falante que a fala ativa MOSTRA (F5: o da `line`; v0: o da etiqueta/cor) — o botão marcado. */
export function currentSpeakerId(env: EditorEnv): string | null {
  const { doc, selection } = env.store.getState();
  const slide = selection.slide;
  if (!doc || !slide || !doc.slides[slide]) return null;
  if (isLineSlide(doc, slide)) return doc.slides[slide]?.line?.speaker ?? null;
  return null;
}

/**
 * Falante = o personagem `index` nos slides do Falante (UMA entrada) — `null` = narração (só F5). Numa fala da
 * F5 só `line.speaker` muda (a V04: nome, cor e retrato pelo resolvedor; num balão a âncora vai sozinha ao
 * sprite dele). Sem esse personagem: a barra diz onde criar. Devolve se aplicou.
 */
export function runSpeaker(env: EditorEnv, index: number | null): boolean {
  const st = env.store.getState();
  st.flushPending();
  const ch = index === null ? null : characterAt(env, index);
  if (index !== null && !ch) {
    st.notify('info', `Não há o ${index + 1}º personagem: crie em Jogo › Personagens.`);
    return false;
  }
  const slides = speakerSlides(env);
  const doc = st.doc;
  const f5 = !!doc && slides.some((s) => isLineSlide(doc, s));
  // o nome entra no texto MOSTRADO do inline/NVL ("Nome: fala"): o ajuste é medido de novo na MESMA entrada
  if (f5 || !ch) return dispatchRefitting(env, setLineSpeaker, { slides, character: ch?.id ?? null }, slides);
  return st.dispatch(setSpeaker, { slides, character: ch.id });
}

/** O que fazer depois de "Concluir migração" (por store: a janela só guarda a frase). */
const pendingAfterMigration = new WeakMap<EditorStore, () => void>();

/**
 * Num projeto importado ainda "em migração", criar falas vinculadas (slides novos) se perderia na próxima
 * importação: pede **Concluir migração** ANTES (PLANO_F5 regra 8). `what` = o que a pessoa ia fazer ("criar a
 * fala"); `then` roda depois de concluir. Devolve se precisou perguntar.
 */
export function askMigrationFirst(env: EditorEnv, what: string, then: () => void): boolean {
  const st = env.store.getState();
  if (!st.doc || !ioView(st).migrating || !linkedLinesFor(st.doc)) return false;
  pendingAfterMigration.set(env.store, then);
  setSpeechExt(env.store, { migrate: { what } });
  return true;
}

/** A janela "Concluir migração antes" respondeu: `true` = concluiu (roda o que esperava). */
export function finishMigrationAsk(store: EditorStore, concluded: boolean): void {
  const then = pendingAfterMigration.get(store);
  pendingAfterMigration.delete(store);
  setSpeechExt(store, { migrate: undefined });
  if (concluded) then?.();
}

/** Nova Fala depois do slide ativo; a aba Fala recebe o cursor. Devolve se criou. */
export function runNewLine(env: EditorEnv): boolean {
  const st = env.store.getState();
  st.flushPending();
  const after = st.selection.slide;
  if (!after) return false;
  if (askMigrationFirst(env, 'criar a fala', () => void runNewLine(env))) return false;
  const key = gestureKey('speech.newLine');
  const ok = st.dispatch(newLine, { after }, { coalesceKey: key });
  // a fala nova (vazia) e, no meio de uma página NVL, as seguintes (que passam a mostrar mais um parágrafo): o ajuste
  // medido na MESMA entrada
  const made = env.store.getState().selection.slide;
  if (ok && made && made !== after) refitAfter(env, [made], key);
  // no Modo Roteiro o cursor vai para a linha nova da lista; no Normal, para a aba Fala
  if (ok) {
    if (isScriptOpen(env.store.getState().view)) requestScriptEdit(env.store);
    else focusSpeechPane(env.store);
  }
  return ok;
}

/**
 * Atalho da fala FORA da aba Fala (que trata as dela): no palco e nas miniaturas, e dentro do texto em edição no
 * palco (o Ctrl+Enter de lá chega pela sessão de texto, que roteia a tecla ao registro — pedido E15 (3)) — não
 * nos outros campos (Anotações, caixas do Formatar…), onde o teclado é do campo, mesmo com um texto do palco
 * ainda em edição.
 */
export function speechKeyWhen(env: EditorEnv): boolean {
  const active = typeof document === 'undefined' ? null : document.activeElement;
  if (!isTypingTarget(active)) return true;
  return env.store.getState().view.editingText !== null && (active as HTMLElement).isContentEditable === true;
}
