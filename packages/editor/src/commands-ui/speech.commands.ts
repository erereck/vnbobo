/**
 * Comandos da FALA (Fala v0 do E15 — docs/EDITOR.md §12.0 — e o Painel de Fala/Modo Roteiro da F5, V03 —
 * docs/PLANO_F5.md V03), com os IDs e as teclas PLANEJADOS (`builtin.ts`): **Nova Fala** (`speech.newLine`,
 * Ctrl+Enter — e Enter dentro da aba Fala), **Falante 1…9** (`speech.speaker1..9`, Ctrl+1..9 — numa fala da F5
 * só `line.speaker`), **Personagens** (`speech.characters`), **Modo Roteiro** (`speech.script`, a seção como
 * lista "Nome: fala") e, no menu do objeto, **Marcar como Caixa de Fala / Nome do Falante** (a referência do
 * "semelhante" nos jogos importados, sem `role`). Novos (V03, sem tecla): **Narração** (`speech.narration`) e
 * **Colar roteiro…** (`speech.pasteScript`).
 *
 * Teclas: escopo `textEdit` com `keyWhen` (`speechKeyWhen`) — valem no palco, nas miniaturas e DENTRO do texto em
 * edição no palco (lá o Ctrl+Enter chega pela sessão de texto, que roteia a tecla ao registro — pedido E15 (3),
 * feito na V03), nunca nos outros campos (Anotações, Formatar). A aba Fala trata as dela (Enter, Ctrl+Enter,
 * Ctrl+1..9) antes.
 */
import { ChatAddRegular } from '@fluentui/react-icons/svg/chat-add';
import { ClipboardPasteRegular } from '@fluentui/react-icons/svg/clipboard-paste';
import { PeopleEditRegular } from '@fluentui/react-icons/svg/people-edit';
import { TextBulletListLtrRegular } from '@fluentui/react-icons/svg/text-bullet-list-ltr';
import { TextFontSizeRegular } from '@fluentui/react-icons/svg/text-font-size';
import type { EditorEnv } from '../app/env.tsx';
import { currentSpeakerOf, isLineSlide, markSpeechRole } from '../doc/commands/speech.ts';
import { objectLink, readObject, resolvedOf } from '../doc/slide-view.ts';
import { isScriptOpen, openPaste, setScriptOpen } from '../script/state.ts';
import { characterAt, hasSpeech, openCharacters, runNewLine, runSpeaker, speechKeyWhen } from '../speech/state.ts';
import { SPEAKER_KEYS } from '../speech/ids.ts';
import { hasLayoutLines, openRefitAll } from '../speech/refit-all.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/**
 * A forma com texto selecionada (uma só) — o alvo do "Marcar como…". Numa fala da F5 (layout de jogo) não há o
 * que marcar: a fala e o nome são as VAGAS do layout (o papel vem do layout) — o item some (o menu da caixa de fala
 * no laptop volta a caber sem rolar).
 */
function selectedTextShape(env: EditorEnv): { slide: string; id: string; role: string | undefined } | null {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || s.selection.objects.length !== 1) return null;
  const id = s.selection.objects[0] as string;
  if (isLineSlide(s.doc, slide) || objectLink(s.doc, slide, id)?.origin === 'layout') return null;
  const o = readObject(s.doc, slide, id);
  return o?.kind === 'shape' && o.text ? { slide, id: o.id, role: o.text.role } : null;
}

function markRole(id: string, label: string, role: 'dialogue' | 'speaker', tip: string): UiCommand {
  return {
    id,
    label,
    tip,
    enabled: (env) => selectedTextShape(env) !== null,
    checked: (env) => selectedTextShape(env)?.role === role,
    run: (env) => {
      const t = selectedTextShape(env);
      if (!t) return;
      st(env).dispatch(markSpeechRole, { slide: t.slide, id: t.id, role: t.role === role ? null : role });
    },
  };
}

/** Quem fala no slide ativo (F5: `line.speaker`; v0: pela etiqueta/cor). */
function speakingId(env: EditorEnv): string | null {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || !s.doc.slides[slide]) return null;
  if (isLineSlide(s.doc, slide)) return s.doc.slides[slide]?.line?.speaker ?? null;
  return currentSpeakerOf(s.doc, slide)?.id ?? null;
}

function speaker(i: number): UiCommand {
  const n = i + 1;
  return {
    id: `speech.speaker${n}`,
    label: `Falante ${n}`,
    describe: (env) => {
      const ch = characterAt(env, i);
      return ch ? `Falante: ${ch.name}` : `Falante ${n}`;
    },
    tip: `Troca o falante da fala para o ${n}º personagem: nome, cor e retrato (ou ícone) de uma vez.`,
    keys: [`Ctrl+${n}`],
    scope: 'textEdit',
    keyWhen: speechKeyWhen,
    enabled: (env) => characterAt(env, i) !== null && hasSpeech(env),
    checked: (env) => {
      const ch = characterAt(env, i);
      return !!ch && speakingId(env) === ch.id;
    },
    run: (env) => void runSpeaker(env, i),
  };
}

/** O slide ativo é uma fala da F5 (a narração só existe lá: na Fala v0 a etiqueta é texto). */
function lineActive(env: EditorEnv): boolean {
  const s = st(env);
  const slide = s.selection.slide;
  return !!s.doc && !!slide && !!s.doc.slides[slide]?.line && isLineSlide(s.doc, slide);
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'speech.newLine',
    label: 'Nova Fala',
    tip: 'Próxima fala: um slide vinculado a este (o que você vê em cima), com o mesmo falante e a caixa vazia (Enter na aba Fala).',
    icon: ChatAddRegular,
    keys: ['Ctrl+Enter'],
    scope: 'textEdit',
    keyWhen: speechKeyWhen,
    enabled: (env) => hasSpeech(env, 'dialogue'),
    run: (env) => void runNewLine(env),
  },
  {
    id: 'speech.characters',
    label: 'Personagens',
    tip: 'Nome, cor e ícone de cada personagem (a etiqueta e a caixa de fala usam; Ctrl+1..9 na ordem da lista).',
    icon: PeopleEditRegular,
    enabled: (env) => st(env).doc !== null,
    run: (env) => openCharacters(env.store),
  },
  ...Array.from({ length: SPEAKER_KEYS }, (_, i) => speaker(i)),
  {
    id: 'speech.narration',
    label: 'Narração',
    tip: 'A fala sem personagem: o nome e o retrato somem (falas com layout de jogo).',
    enabled: lineActive,
    checked: (env) => lineActive(env) && speakingId(env) === null,
    run: (env) => void runSpeaker(env, null),
  },
  {
    id: 'speech.script',
    label: 'Modo Roteiro',
    tip: 'A seção como roteiro, "Nome: fala" — escreva, edite e cole várias falas de uma vez (Word, Docs, WhatsApp).',
    icon: TextBulletListLtrRegular,
    enabled: (env) => st(env).doc !== null,
    checked: (env) => isScriptOpen(st(env).view),
    run: (env) => setScriptOpen(env.store, !isScriptOpen(st(env).view)),
  },
  {
    id: 'speech.pasteScript',
    label: 'Colar roteiro…',
    tip: 'Cole várias linhas de um roteiro, do Word, do Docs ou do WhatsApp: cada linha vira uma fala depois da atual (uma alteração só).',
    icon: ClipboardPasteRegular,
    enabled: (env) => {
      const s = st(env);
      return !!s.doc && !!s.selection.slide;
    },
    run: (env) => {
      const slide = st(env).selection.slide;
      if (!slide) return;
      if (!isScriptOpen(st(env).view)) setScriptOpen(env.store, true);
      openPaste(env.store, { text: '', after: slide });
    },
  },
  {
    // V08 (B.4): o ajuste das falas depois de reestilizar um layout no Slide Mestre (a fonte, o tamanho, a caixa)
    id: 'speech.refitLines',
    label: 'Reajustar o texto das falas',
    tip: 'Mede de novo cada fala na caixa do layout (depois de mudar a fonte, o tamanho ou a caixa no Slide Mestre) e reduz só o texto das que não cabem.',
    icon: TextFontSizeRegular,
    enabled: (env) => hasLayoutLines(st(env).doc),
    run: (env) => {
      const s = st(env);
      const slide = s.selection.slide;
      const layout = s.doc && slide ? (resolvedOf(s.doc, slide)?.layout?.id ?? null) : null;
      openRefitAll(env.store, layout);
    },
  },
  markRole(
    'speech.markDialogue',
    'Marcar como Caixa de Fala',
    'dialogue',
    'A aba Fala edita esta caixa; o Falante e a Nova Fala acham as caixas iguais dos outros slides a partir dela.',
  ),
  markRole(
    'speech.markSpeaker',
    'Marcar como Nome do Falante',
    'speaker',
    'O Falante (Ctrl+1..9) escreve o nome do personagem aqui e pinta com a cor dele.',
  ),
];
