/**
 * O FLUXO ENTRE CAPÍTULOS (W19, autor-02) — PURO. Num jogo de história em capítulos feito pelo editor, o fim do
 * capítulo 1 voltava à tela de título (o `next` do último slide = `onEnd: 'endShow'`) e o Continuar voltava ao "Fim do
 * capítulo 1" (laço); nada ligava ao capítulo 2 nem travava os seguintes. O formato já tinha tudo — o `goto` para o 1º
 * slide de outro capítulo (o contorno que funcionava pelo Ctrl+K), a ação `completeChapter` e o `Chapter.unlockWhen`
 * com `completed("…")` —, faltava o editor oferecer. Aqui:
 *
 * - **Ao terminar este capítulo**: o "fim" é o último slide VISÍVEL do capítulo (o `next` dele termina o capítulo) e o
 *   que ele faz ao toque (`advance.tapActions`): "Voltar…" (`[completeChapter, next]` — o `next` do último slide
 *   termina o capítulo: `chapterExitOf` diz para onde o jogo vai de verdade) ou "Seguir para o próximo capítulo" (`[completeChapter, goto <início do próximo>]` — o `goto` e não o `startChapter`: este grava o
 *   `returnTo` e o fim do último capítulo voltaria ao fim do anterior). Só no fim que avança pelo toque ("Ao tocar em
 *   qualquer lugar" — o "Fim do capítulo" do modelo e todo slide de fala); o fim que avança por botões fica com o autor
 *   (a mensagem diz como).
 * - **Liberar só depois de terminar o anterior**: `unlockWhen = completed("<anterior>")` (a tela Capítulos mostra o
 *   capítulo travado) — e o fim do anterior passa a marcar o capítulo como concluído (sem isso, nunca libera).
 *
 * Usado pelo `chapter.set` (Renomear Capítulo…) e pelo `chapter.add` (Novo Capítulo…: "Ao terminar <anterior>, seguir
 * para este"). A ligação ACOMPANHA o último slide depois de cada comando (Novo Slide, Modo Roteiro, colar, mover,
 * ocultar, excluir — `../chapter-ends.ts`, correção final da W19).
 */
import type { Draft } from 'immer';
import type { Action, ChapterId, Project, Slide, SlideId } from '@vnbobo/format';
import { endShowDestination, type GameState } from '@vnbobo/runtime/core';
import { chapterEndSlide } from '../chapter-ends.ts';
import { CommandError, requireLoaded } from '../command.ts';
import { docIndex, placeOf, type EditorDoc } from '../model.ts';

type Chapter = Project['chapters'][number];
type AnyDoc = EditorDoc | Draft<EditorDoc>;

/**
 * O que o fim do capítulo faz ao toque. `title` = TERMINA o capítulo (`next`/`endShow` — para onde o jogo vai:
 * `chapterExitOf`); `other` = ações próprias do autor (o editor não mexe).
 */
export type ChapterEnd = 'title' | 'next' | 'other';

/**
 * Para onde o jogo vai quando o capítulo TERMINA (o `next` do último slide): `title` = a tela de título; `start` = o
 * 1º slide do jogo (`project.start`), sem a tela de título; `loop` = recomeça o capítulo (`onEnd: 'loop'`).
 */
export type ChapterExit = { kind: 'title' } | { kind: 'start'; slide: SlideId } | { kind: 'loop' };

/**
 * A saída do capítulo para quem joga do começo (W19, correção final do autor-02: a janela dizia "volta à tela de título"
 * em qualquer capítulo). A regra é a do runtime (`endShowDestination`, sem `returnTo`): só o capítulo do começo do
 * jogo volta à tela de título; os outros voltam ao 1º slide do jogo. Documento IMUTÁVEL (usa os índices memoizados).
 */
export function chapterExitOf(doc: EditorDoc, chapter: ChapterId): ChapterExit {
  const c = doc.project.chapters.find((x) => x.id === chapter);
  if (c?.onEnd === 'loop') return { kind: 'loop' };
  const d = endShowDestination({ chapterId: chapter } as GameState, doc.project, docIndex(doc.project));
  return d.kind === 'title' ? d : { kind: 'start', slide: d.slide };
}

/** Rótulo da saída: "Voltar à tela de título", "Voltar ao começo do jogo (slide 1 de "Capítulo 1")"… */
export function chapterExitLabel(doc: EditorDoc, exit: ChapterExit): string {
  if (exit.kind === 'title') return 'Voltar à tela de título';
  if (exit.kind === 'loop') return 'Recomeçar este capítulo';
  const p = placeOf(doc.project, exit.slide);
  const where = doc.project.chapters.find((x) => x.id === p?.chapter)?.title;
  return `Voltar ao começo do jogo (slide ${p?.number ?? '?'}${where ? ` de "${where}"` : ''})`;
}

export interface ChapterFlow {
  /** O último slide VISÍVEL do capítulo (`null` = nenhum carregado/visível). */
  readonly end: SlideId | null;
  /** O fim avança pelo toque ("Ao tocar em qualquer lugar"): dá para escolher o que ele faz. */
  readonly tappable: boolean;
  readonly atEnd: ChapterEnd;
  /** O fim já marca o capítulo como concluído (`completeChapter`). */
  readonly completes: boolean;
  /** O capítulo de HISTÓRIA seguinte / anterior (os "menus" — `launcher` — ficam de fora). */
  readonly next: Chapter | null;
  readonly previous: Chapter | null;
  /** Travado na tela Capítulos até terminar o anterior (`unlockWhen = completed("<anterior>")`). */
  readonly locked: boolean;
  /** Outra condição de liberar (escrita à mão) — a janela mostra e não troca. */
  readonly customUnlock: string | null;
}

const story = (c: Chapter): boolean => (c.kind ?? 'story') === 'story';

/** `completed("cap1")` — a condição que trava até o capítulo terminar. */
export function completedExpr(chapter: ChapterId): string {
  return `completed(${JSON.stringify(chapter)})`;
}

function neighbors(project: Project, chapter: ChapterId): { next: Chapter | null; previous: Chapter | null } {
  const list = project.chapters;
  const i = list.findIndex((c) => c.id === chapter);
  if (i < 0) return { next: null, previous: null };
  return {
    next: list.slice(i + 1).find(story) ?? null,
    previous: list.slice(0, i).reverse().find(story) ?? null,
  };
}

/** O último slide visível do capítulo — mora em `../chapter-ends.ts` (a ligação acompanha o fim depois de cada comando). */
export { chapterEndSlide };

const plainAction = (a: Action): boolean => a.when === undefined && a.note === undefined;

/** O que as ações do toque do fim fazem (`tapActions` ausente = `next`). */
function classify(
  tap: readonly Action[] | undefined,
  chapter: ChapterId,
  next: Chapter | null,
): { atEnd: ChapterEnd; completes: boolean } {
  const list = tap ?? [{ do: 'next' } as Action];
  let completes = false;
  const rest: Action[] = [];
  for (const a of list) {
    if (a.do === 'completeChapter' && plainAction(a) && (a.chapter === undefined || a.chapter === chapter))
      completes = true;
    else rest.push(a);
  }
  const only = rest.length === 1 ? (rest[0] as Action) : null;
  if (!only || !plainAction(only)) return { atEnd: 'other', completes };
  if (only.do === 'next' || only.do === 'endShow') return { atEnd: 'title', completes };
  if (next && only.do === 'goto' && only.slide === next.start) return { atEnd: 'next', completes };
  if (next && only.do === 'startChapter' && only.chapter === next.id) return { atEnd: 'next', completes };
  return { atEnd: 'other', completes };
}

/** O fluxo de um capítulo como a janela mostra. */
export function chapterFlowOf(doc: AnyDoc, chapter: ChapterId): ChapterFlow {
  const project = doc.project as Project;
  const c = project.chapters.find((x) => x.id === chapter);
  const { next, previous } = neighbors(project, chapter);
  const end = chapterEndSlide(project, chapter);
  const slide = end ? (doc.slides[end] as Slide | undefined) : undefined;
  const tappable = !!slide?.advance.tapAnywhere;
  const { atEnd, completes } = slide
    ? classify(slide.advance.tapActions as Action[] | undefined, chapter, next)
    : { atEnd: 'title' as const, completes: false };
  const unlock = c?.unlockWhen?.trim() || null;
  const locked = !!previous && unlock === completedExpr(previous.id);
  return {
    end,
    tappable,
    atEnd,
    completes,
    next,
    previous,
    locked,
    customUnlock: unlock && !locked ? unlock : null,
  };
}

/** Nome do slide para as mensagens ("Fim", slide 5). */
function slideName(doc: AnyDoc, id: SlideId): string {
  const s = doc.slides[id] as Slide | undefined;
  return s?.name ? `"${s.name}"` : id;
}

/** Grava as ações do toque do fim do capítulo `chapter`. */
function writeEnd(draft: Draft<EditorDoc>, chapter: ChapterId, tap: Action[]): void {
  const end = chapterEndSlide(draft.project as Project, chapter);
  if (!end) throw new CommandError('O capítulo não tem slide visível.');
  requireLoaded(draft, end);
  const s = draft.slides[end] as Draft<Slide>;
  s.advance = { ...s.advance, tapActions: tap as Draft<Action>[] };
}

export interface ChapterFlowArgs {
  /** "Ao terminar este capítulo". */
  atEnd?: 'title' | 'next';
  /** "Liberar na tela Capítulos só depois de terminar o anterior". */
  locked?: boolean;
}

/**
 * Aplica o fluxo pedido (dentro de um comando). Recusa o que não dá (o fim que não avança pelo toque, o último
 * capítulo sem próximo, o 1º sem anterior) com a explicação; `warn` diz o que o autor ainda precisa fazer.
 */
export function applyChapterFlow(
  draft: Draft<EditorDoc>,
  chapter: ChapterId,
  args: ChapterFlowArgs,
  warn: (text: string) => void,
): void {
  const c = (draft.project.chapters as Chapter[]).find((x) => x.id === chapter);
  if (!c) throw new CommandError(`O capítulo ${chapter} não existe.`);
  const flow = chapterFlowOf(draft, chapter);
  if (args.atEnd !== undefined && (args.atEnd !== flow.atEnd || !flow.completes)) {
    if (!flow.end) throw new CommandError('O capítulo não tem slide visível.');
    if (args.atEnd === 'next' && !flow.next) throw new CommandError(`"${c.title}" é o último capítulo da história.`);
    if (!flow.tappable) {
      if (args.atEnd === 'next' || flow.atEnd !== 'title')
        throw new CommandError(
          `O último slide de "${c.title}" (${slideName(draft, flow.end)}) não avança pelo toque: ligue nele "Ao tocar em qualquer lugar" (Transições) ou ponha um botão com Hiperlink para o 1º slide do próximo capítulo (Ctrl+K).`,
        );
    } else {
      const go: Action =
        args.atEnd === 'next' ? { do: 'goto', slide: (flow.next as Chapter).start } : ({ do: 'next' } as Action);
      writeEnd(draft, chapter, [{ do: 'completeChapter' } as Action, go]);
    }
  }
  if (args.locked !== undefined && args.locked !== flow.locked) {
    if (!args.locked) {
      delete (c as { unlockWhen?: string }).unlockWhen;
    } else {
      const prev = flow.previous;
      if (!prev) throw new CommandError(`"${c.title}" é o primeiro capítulo: não há capítulo anterior para terminar.`);
      c.unlockWhen = completedExpr(prev.id);
      // o anterior precisa MARCAR que terminou — senão este nunca libera
      const before = chapterFlowOf(draft, prev.id);
      if (!before.completes) {
        if (before.tappable && before.atEnd !== 'other') {
          const go: Action =
            before.atEnd === 'next'
              ? { do: 'goto', slide: (before.next as Chapter).start }
              : ({ do: 'next' } as Action);
          writeEnd(draft, prev.id, [{ do: 'completeChapter' } as Action, go]);
        } else
          warn(
            `"${c.title}" só libera quando "${prev.title}" for marcado como concluído: ponha a ação "Marcar capítulo concluído" no fim de "${prev.title}" (Configurações de Ação).`,
          );
      }
    }
  }
}
