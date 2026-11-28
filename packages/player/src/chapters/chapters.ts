/**
 * A tela de CAPÍTULOS: os capítulos de história (fora os `launcher`), cada um liberado ou não pelo `unlockWhen` contra
 * o PERFIL (`profileCondition`), com Continuar (o save mais novo do capítulo) e Começar; a linha "jogar sem internet"
 * (`offlineRow`, do app) nos liberados quando dá para baixar. Extraído de `app.ts` (`PlayerApp.showChapters` e
 * `profileCondition`, que `app.ts` reexporta) na F8 (S1, extração mecânica — nada mudou para o jogador). Estilo:
 * `chapters.css`. Dono depois do S1: F8.09 (onda 2b):
 *
 * - **sem spoiler**: um capítulo bloqueado mostra `Chapter.lockedTitle` ou "Capítulo N" (N = a posição na lista de
 *   história) — NUNCA o título;
 * - **revisita segura** (F8_DESENHO §5.5): com uma partida gravada (`latest()`) e o jogo sabendo revisitar
 *   (`ChaptersHost.canReplay`, ligado pelo app junto com os ganchos da `RevisitSession`), o botão do capítulo vira
 *   "Revisitar" (`startChapter` `mode: 'replay'`): nada é gravado e o Continuar fica intacto. Sem partida, ou sem a
 *   ligação, é o "Começar" de sempre (`mode: 'start'`).
 * - **Revisitar só o concluído** (PE41): com partida, o "Revisitar" fica ligado só para capítulo em
 *   `profile.completedChapters`; liberado e não concluído (o capítulo em andamento) = desligado, com a nota
 *   `REPLAY_LOCKED_NOTE` embaixo (o Continuar do capítulo segue). Sem partida, o "Começar" de sempre.
 * - **partida** (PE40): o save que caiu num lugar que não grava (uma tela de menu) não conta — `continueAccept`
 *   (precisa de `ChaptersHost.project`; ausente = todos os saves, como antes).
 */
import { compileExpr, isTruthy, type Chapter, type PlayerProfile } from '@vnbobo/format';
import { createProfileEvalContext, type SaveStore } from '@vnbobo/runtime';
import type { Project } from '@vnbobo/format';
import type { OfflineContext } from '../offline.ts';
import { continueAccept } from '../saves/wire.ts';
import type { StartFrom } from '../title/title.ts';
import { button, h, type UiLayer } from '../ui.ts';

/** O que a tela de capítulos usa do app. */
export interface ChaptersHost {
  readonly doc: Document;
  ui(): UiLayer;
  storage(): SaveStore;
  profile(): PlayerProfile;
  /** Troca a tela do app para Capítulos (`PlayerApp.setScreen`). */
  enterChaptersScreen(): void;
  clearScreens(): void;
  /** Põe a sentinela do Voltar do Android no histórico. */
  armHistory(): void;
  /** Os capítulos de história (fora os `launcher`). */
  storyChapters(): Chapter[];
  /** Cache API + `fetch` para o "Baixar capítulo", ou `null` (sem service worker controlando a página). */
  offlineContext(): OfflineContext | null;
  /** A linha "jogar sem internet" de um capítulo (estado, Baixar/Remover, progresso). */
  offlineRow(ctx: OfflineContext, chapter: string): HTMLElement;
  startGame(from: StartFrom): Promise<void>;
  /** Sai de Capítulos para o título (cancela o download em andamento). */
  leaveChapters(): void;
  /** F8.09: o jogo sabe revisitar (a `RevisitSession` ligada no `GameRuntime`)? Ausente = não ("Começar" de sempre). */
  canReplay?(): boolean;
  /** PE40: o projeto (o filtro do Continuar — `continueAccept`). Ausente = todos os saves contam. */
  project?(): Project;
}

/** PE41: a nota do "Revisitar" desligado (capítulo liberado que a campanha ainda não concluiu). */
export const REPLAY_LOCKED_NOTE = 'Revisitar abre quando o capítulo for concluído';

/** PE41: o "Revisitar" vale para este capítulo? Só o concluído no perfil (`completedChapters`). */
export function canReplayChapter(profile: Pick<PlayerProfile, 'completedChapters'>, chapter: string): boolean {
  return profile.completedChapters.includes(chapter);
}

/** F8.09: o texto de um capítulo BLOQUEADO — `lockedTitle` ou "Capítulo N"; nunca o título (sem spoiler). */
export function lockedChapterLabel(chapter: Pick<Chapter, 'lockedTitle'>, position: number): string {
  const t = chapter.lockedTitle?.trim();
  return t ? t : `Capítulo ${position}`;
}

/** F8.09: o modo do botão de começo — `replay` com partida gravada e revisita ligada; senão `start`. */
export function chapterStartMode(campaign: boolean, canReplay: boolean): 'start' | 'replay' {
  return campaign && canReplay ? 'replay' : 'start';
}

/** Avalia `Chapter.unlockWhen` contra o PERFIL (sem jogo carregado); condição inválida = liberado. */
export function profileCondition(profile: PlayerProfile): (expr: string) => boolean {
  const ctx = createProfileEvalContext(profile);
  return (expr) => {
    try {
      return isTruthy(compileExpr(expr).evaluate(ctx));
    } catch {
      return true;
    }
  };
}

/** Mostra a tela de capítulos. */
export async function showChapters(host: ChaptersHost): Promise<void> {
  host.enterChaptersScreen();
  host.clearScreens();
  host.armHistory();
  const doc = host.doc;
  const evalCtx = profileCondition(host.profile());
  const offline = host.offlineContext();
  const rows: HTMLElement[] = [];
  // F8.09: uma partida gravada (o Continuar do título) — revisitar nunca a toca
  const canReplay = host.canReplay?.() === true;
  const project = host.project?.();
  const accept = project ? continueAccept(project) : undefined;
  const campaign = canReplay
    ? (await host
        .storage()
        .latest(accept ? { accept } : undefined)
        .catch(() => null)) !== null
    : false;
  const startMode = chapterStartMode(campaign, canReplay);
  const profile = host.profile();
  let position = 0;
  for (const ch of host.storyChapters()) {
    position++;
    const unlocked = !ch.unlockWhen || evalCtx(ch.unlockWhen);
    const save = unlocked
      ? await host
          .storage()
          .latest(accept ? { chapter: ch.id, accept } : { chapter: ch.id })
          .catch(() => null)
      : null;
    // PE41: Revisitar só o concluído; o liberado em andamento fica desligado, com a nota
    const replayLocked = startMode === 'replay' && unlocked && !canReplayChapter(profile, ch.id);
    const startBtn = button(doc, {
      label: startMode === 'replay' ? 'Revisitar' : 'Começar',
      disabled: !unlocked || replayLocked,
      id: `chapter-start-${ch.id}`,
      onClick: () => {
        s.close();
        // `replay` chega ao `startChapter` do runtime (a revisita — tipo alargado no fechamento da 2b)
        void host.startGame({ chapter: { id: ch.id, mode: startMode } });
      },
    });
    if (replayLocked) startBtn.setAttribute('aria-describedby', `chapter-note-${ch.id}`);
    rows.push(
      h(
        doc,
        'div',
        { class: `nvp-chapter${unlocked ? '' : ' nvp-locked'}` },
        h(
          doc,
          'div',
          { class: 'nvp-chapter-main' },
          h(doc, 'span', {
            class: 'nvp-chapter-title',
            text: unlocked ? ch.title : `${lockedChapterLabel(ch, position)} (bloqueado)`,
          }),
          h(
            doc,
            'div',
            { class: 'nvp-row' },
            save
              ? button(doc, {
                  label: 'Continuar',
                  primary: true,
                  id: `chapter-continue-${ch.id}`,
                  onClick: () => {
                    s.close();
                    void host.startGame({ chapter: { id: ch.id, mode: 'continue' } });
                  },
                })
              : null,
            startBtn,
          ),
        ),
        replayLocked
          ? h(doc, 'p', {
              class: 'nvp-small nvp-chapter-note',
              text: REPLAY_LOCKED_NOTE,
              attrs: { id: `chapter-note-${ch.id}` },
            })
          : null,
        offline && unlocked ? host.offlineRow(offline, ch.id) : null,
      ),
    );
  }
  const s = host.ui().screen(
    'nvp-chapters',
    h(doc, 'h2', { class: 'nvp-subtitle', text: 'Capítulos' }),
    h(doc, 'div', { class: 'nvp-list' }, ...rows),
    button(doc, {
      label: 'Voltar',
      id: 'back',
      onClick: () => {
        s.close();
        host.leaveChapters();
      },
    }),
  );
  // F8 (fechamento, AC (10)): foco inicial dentro da tela (o 1º botão ativo — Continuar/Começar do 1º capítulo; sem
  // nenhum, o Voltar): teclado e leitor de tela começam aqui, de qualquer título (nativo ou desenhado)
  const first = [...s.el.querySelectorAll<HTMLButtonElement>('button')].find((b) => !b.disabled);
  first?.focus({ preventScroll: true });
}
