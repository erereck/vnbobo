/**
 * Para onde vai o `endShow` (o fim de um capítulo). PURO. Extraído de `state.ts` na F8 (S1; `state.ts` reexporta
 * `endShowDestination`). Dono: F8.04 (onda 2b) — a regra NORMATIVA de F8_DESENHO §1 / FORMATO §5.2 "Fim do capítulo"
 * (`PlayerSettings.lastChapterEnd`, valor efetivo por `lastChapterEndOf` do formato). A frase do editor
 * (`chapterExitOf`, `editor/src/doc/commands/chapter-flow.ts`) usa ESTA função — acompanha sozinha.
 *
 * O runtime não conhece uma "ordem" de capítulos: o "último capítulo" é o capítulo cujo `endShow` não tem para onde
 * voltar (sem `returnTo` válido).
 * (a) `returnTo` válido → esse slide, com qualquer valor de `lastChapterEnd`;
 * (b) `'start'` (a regra da F0, padrão dos IMPORTADOS — `Project.import`): sem `returnTo`, o capítulo de
 *     `project.start` vai à tela de título e qualquer outro vai a `project.start`;
 * (c) `'title'` (padrão dos outros — decisão do Erick, W19): sem `returnTo`, QUALQUER capítulo vai à tela de título.
 * "Tela de título" = `{ kind: 'title' }`: o player mostra o `Project.titleSlide`, quando houver, senão a nativa
 * (`player/src/title/title.ts`).
 */
import { lastChapterEndOf, type Project, type ProjectIndex, type SlideId } from '@vnbobo/format';
import type { GameState } from './state.ts';

/** O destino do `endShow` (regras no topo do arquivo). */
export type EndShowDestination = { kind: 'slide'; slide: SlideId } | { kind: 'title' };

/**
 * Destino do `endShow`: o slide que abriu o capítulo (`returnTo`); sem ele, a regra do `lastChapterEnd` (topo do
 * arquivo). `project` sem `player` (chamadores de antes da F8) = a regra `'start'` de sempre.
 */
export function endShowDestination(
  state: Pick<GameState, 'chapterId' | 'returnTo'>,
  project: Pick<Project, 'start'> & Partial<Pick<Project, 'player' | 'import'>>,
  index: ProjectIndex,
): EndShowDestination {
  if (state.returnTo !== undefined && index.location.has(state.returnTo))
    return { kind: 'slide', slide: state.returnTo };
  const rule = project.player ? lastChapterEndOf(project as Pick<Project, 'player' | 'import'>) : 'start';
  if (rule === 'title') return { kind: 'title' };
  const startChapter = index.location.get(project.start)?.chapter;
  if (startChapter === undefined || startChapter === state.chapterId) return { kind: 'title' };
  return { kind: 'slide', slide: project.start };
}
