/**
 * A tela de TÍTULO (F8_DESENHO §5.1). Dono: F8.04 (onda 2b). Extraída de `app.ts` (`PlayerApp.showTitle`) na F8 (S1).
 *
 * - **Título desenhado** (`Project.titleSlide`, um slide de capítulo `launcher`): SUBSTITUI o nativo — o nativo nunca
 *   aparece com ele. Todo caminho que leva ao título (abertura, fim do capítulo que vai ao título — `core/end.ts` —,
 *   "Sair para o título" da pausa, Voltar de Capítulos/Carregar, erro de abertura) passa por `showTitle`, que entra no
 *   slide do título (`startGame({ slide })`). O Continuar do autor é `load { slot: 'latest' }` com
 *   `enabledWhen: "hasSave()"`: sem save fica desabilitado e as escolhas do teclado o pulam (o runtime). No título
 *   desenhado: **Tab/Shift+Tab** andam pelas escolhas do slide como ↓/↑ (o Enter ativa — o runtime) e **Esc** não faz
 *   nada (não abre a pausa sobre o título). `titleSlide` que não existe no projeto (o validador já acusa) = o nativo.
 * - **Título nativo** (sem `titleSlide` — igual a antes da F8): Continuar (save mais novo), Novo jogo, Capítulos (com
 *   mais de um capítulo de história, ou um só que dá para baixar), Carregar, Configurações; F8.04: **Sair** só quando o
 *   hospedeiro sabe sair (`capabilities.quit` — o pacote Windows, F8.10; no site não aparece); ⛶ no canto; a oferta
 *   "Há uma versão nova do jogo — Atualizar" e a linha da versão baixada. Estilo: `title.css`. PE40: o Continuar
 *   ignora um save que caiu num lugar que não grava (`continueAccept` — uma tela de menu); ele segue no Carregar.
 *
 * O que é do APP fica no `TitleHost` (o `PlayerApp` liga): trocar de tela, começar o jogo, abrir as outras telas.
 */
import type { Chapter, Project, SaveData, SlideId } from '@vnbobo/format';
import type { Game, HostCapabilities, SaveStore } from '@vnbobo/runtime';
import { button, h, type UiLayer } from '../ui.ts';
import { continueAccept } from '../saves/wire.ts';
import { adoptPackageHost } from './package-host.ts';

/** O pedido de começo do jogo (`PlayerApp.startGame`). */
export interface StartFrom {
  save?: SaveData;
  slide?: string;
  chapter?: { id: string; mode: 'start' | 'continue' | 'replay' };
}

/** O que a tela de título usa do app. */
export interface TitleHost {
  readonly doc: Document;
  ui(): UiLayer;
  project(): Project;
  storage(): SaveStore;
  /** Troca a tela do app para o título (`PlayerApp.setScreen`). */
  enterTitleScreen(): void;
  /** Fecha todas as telas do player. */
  clearScreens(): void;
  /** Os capítulos de história (fora os `launcher`). */
  storyChapters(): Chapter[];
  /** Dá para baixar capítulos (o "Baixar capítulo" — há service worker controlando a página)? */
  offlineAvailable(): boolean;
  /** Botão de tela cheia de um canto (`null` = sem a Fullscreen API). */
  fullscreenButton(id: string): HTMLButtonElement | null;
  /** A atualização do app pronta ("Atualizar"), ou `null`. */
  updateOffer(): (() => void) | null;
  /** Rótulo de um save para o jogador (`ui.ts#saveLabel`). */
  saveLabel(s: { slideId: string; label?: string; chapterId?: string }): string;
  startGame(from: StartFrom): Promise<void>;
  showChapters(): Promise<void>;
  showSlots(mode: 'save' | 'load', onBack: () => void): Promise<void>;
  showSettings(onBack: () => void): void;
  /** Volta ao título (o "Voltar" do Carregar aberto do título). */
  showTitle(): Promise<void>;
  /** A linha da versão baixada (capítulo de outro build / aberta sem internet) — W17 (J02). */
  staleNotice(screen: HTMLElement): Promise<void>;
  // ---- F8.04 ----
  /** O que o hospedeiro sabe fazer (o "Sair" do nativo só com `quit`). */
  readonly capabilities: Readonly<HostCapabilities>;
  /** O jogo (o título desenhado é um slide dele). */
  requireGame(): Game;
  /**
   * PE47 (opcional): uma entrada a partir do título desenhado está carregando (Continuar, Carregar…) — as teclas do
   * título não agem até ela acabar ou falhar. Ausente = nunca.
   */
  entryBusy?(): boolean;
}

/** Rótulo do botão "Sair" do título nativo (só com `capabilities.quit`). */
export const QUIT_LABEL = 'Sair';

/** O slide do título desenhado (`Project.titleSlide`), quando existe no projeto; senão `null` (o nativo). */
export function titleSlideOf(project: Pick<Project, 'titleSlide' | 'chapters'>): SlideId | null {
  const id = project.titleSlide;
  if (id === undefined) return null;
  for (const c of project.chapters) for (const s of c.sections) if (s.slides.includes(id)) return id;
  return null;
}

/** Mostra o título: o desenhado (`titleSlide`), senão o nativo. */
export async function showTitle(host: TitleHost): Promise<void> {
  // F8.10 (contorno até a ligação no app): no pacote Windows o jogo sabe sair — ANTES do jogo começar, para o
  // `quitlessSlide` do runtime manter o "Sair" desenhado e o nativo mostrar o dele
  adoptPackageHost(host.capabilities, host.doc);
  const designed = titleSlideOf(host.project());
  if (designed !== null) {
    attachTitleKeys(host);
    host.clearScreens();
    await host.startGame({ slide: designed });
    return;
  }
  await showNativeTitle(host);
}

// ---------------------------------------------------------------------------
// Título desenhado: Tab/Shift+Tab e Esc
// ---------------------------------------------------------------------------

const keysAttached = new WeakMap<Document, TitleHost>();

/** O jogo está NO título desenhado, andando (sem pausa, sem tela por cima)? */
export function onDesignedTitle(host: TitleHost): Game | null {
  const id = titleSlideOf(host.project());
  if (id === null) return null;
  let game: Game;
  try {
    game = host.requireGame();
  } catch {
    return null;
  }
  if (game.halted || game.paused || game.slide?.id !== id) return null;
  return game;
}

/**
 * As teclas do título desenhado (regras no topo). Uma vez por documento, na CAPTURA da janela (antes do teclado do
 * jogo); fora do título desenhado não faz nada. O mesmo `host` vale a vida do app (o `shell` do `PlayerApp`).
 */
export function attachTitleKeys(host: TitleHost): void {
  const doc = host.doc;
  if (keysAttached.has(doc)) {
    keysAttached.set(doc, host);
    return;
  }
  keysAttached.set(doc, host);
  const target: EventTarget = doc.defaultView ?? doc;
  target.addEventListener(
    'keydown',
    (ev) => {
      const e = ev as KeyboardEvent;
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      const h0 = keysAttached.get(doc);
      const game = h0 ? onDesignedTitle(h0) : null;
      if (!game) return;
      // PE47: a entrada escolhida ainda carrega — o Tab/Esc não mexem na tela (a guarda do app engole o resto)
      if (h0?.entryBusy?.()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // uma tela do player por cima (Histórico, Configurações abertas do título): ela cuida das teclas
      const active = doc.activeElement;
      if (active instanceof HTMLElement && active.closest('.nvp-screen, [role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return; // Esc no título: nada (nem a pausa)
      // Tab/Shift+Tab = ↓/↑ nas escolhas do slide (o Enter, depois, ativa a escolhida)
      if (active instanceof HTMLElement && active !== doc.body) active.blur();
      const action = e.shiftKey ? 'up' : 'down';
      const t = doc.defaultView?.performance?.now() ?? 0;
      game.input({ type: 'action', action, down: true, t });
      game.input({ type: 'action', action, down: false, t });
    },
    true,
  );
}

// ---------------------------------------------------------------------------
// Título nativo
// ---------------------------------------------------------------------------

/** Mostra o título nativo (sem `titleSlide`). */
async function showNativeTitle(host: TitleHost): Promise<void> {
  host.enterTitleScreen();
  host.clearScreens();
  const latest = await host
    .storage()
    .latest({ accept: continueAccept(host.project()) })
    .catch(() => null);
  const doc = host.doc;
  const story = host.storyChapters();
  const fs = host.fullscreenButton('fullscreen');
  const update = host.updateOffer();
  const quit = host.capabilities.quit;
  const s = host.ui().screen(
    'nvp-title-menu',
    h(doc, 'h1', { class: 'nvp-title', text: host.project().title }),
    h(
      doc,
      'div',
      { class: 'nvp-col' },
      latest
        ? button(doc, {
            label: `Continuar — ${host.saveLabel(latest)}`,
            primary: true,
            id: 'continue',
            onClick: () => {
              s.close();
              void host.startGame({ save: latest });
            },
          })
        : null,
      button(doc, {
        label: 'Novo jogo',
        primary: !latest,
        id: 'new-game',
        onClick: () => {
          s.close();
          void host.startGame({});
        },
      }),
      // jogo de um capítulo só: "Capítulos" aparece quando dá para baixá-lo (jogar sem internet)
      story.length > 1 || (story.length === 1 && host.offlineAvailable())
        ? button(doc, {
            label: 'Capítulos',
            id: 'chapters',
            onClick: () => {
              s.close();
              void host.showChapters();
            },
          })
        : null,
      button(doc, {
        label: 'Carregar',
        id: 'load',
        onClick: () => {
          s.close();
          void host.showSlots('load', () => void host.showTitle());
        },
      }),
      button(doc, { label: 'Configurações', id: 'settings', onClick: () => host.showSettings(() => undefined) }),
      // F8.04: "Sair" só onde o hospedeiro sabe sair (o pacote Windows); no site, nada muda
      quit
        ? button(doc, {
            label: QUIT_LABEL,
            id: 'exit-game',
            onClick: () => {
              try {
                const r = quit();
                if (r && typeof (r as Promise<void>).then === 'function')
                  (r as Promise<void>).catch(() => host.ui().toast('Não foi possível fechar o jogo.'));
              } catch {
                host.ui().toast('Não foi possível fechar o jogo.');
              }
            },
          })
        : null,
    ),
    update
      ? h(
          doc,
          'div',
          { class: 'nvp-update', attrs: { role: 'status' } },
          h(doc, 'span', { text: 'Há uma versão nova do jogo.' }),
          button(doc, { label: 'Atualizar', id: 'apply-update', onClick: () => update() }),
        )
      : null,
  );
  if (fs) s.el.appendChild(fs);
  // W17 (J02): capítulo baixado de outro build (ou a versão baixada aberta sem internet)
  void host.staleNotice(s.el);
}
