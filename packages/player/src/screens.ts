/**
 * Telas do player REAPROVEITÁVEIS (pedido E12 (5) da W6, F5 — P02; `docs/PLANO_F5.md` §P02): pausa nativa, slots
 * (salvar/carregar, código do save, colar código, importar arquivo), Configurações, cartão de desafio "Vencer / Perder
 * / Pular" e fim de jogo — mais os controles de toque (`controls.ts`) e a camada de visual novel (`vn.ts`) —, num
 * ponto de entrada SEM o boot do app (`PlayerApp`, que carrega `game/`): quem tem um `Game` (a prévia do editor, com
 * saves em memória) monta AS MESMAS telas do jogo publicado. O `PlayerApp` usa esta classe (nada mudou para o
 * jogador: mesmos rótulos, ações `data-nv-action`, ordem e navegação — "Navegação entre telas" no CONTRACT).
 *
 * O que é do APP fica no `ScreensHost`: registrar a tela por cima do jogo (Voltar do Android — `track`), começar o
 * jogo de um save, gravar o perfil, os volumes, os itens extras das Configurações (opções dos minigames, preferências
 * de VN) e o botão de tela cheia.
 *
 * F8 (S1, extração mecânica — nada mudou para o jogador nem para quem usa esta classe): os slots, o código e o arquivo
 * do save moram em `saves/**` (dono: F8.06) e as Configurações em `settings/**` (F8.07; o áudio, `settings/audio.ts`,
 * é da F8.08); `PlayerScreens` continua com a MESMA API e delega. Aqui ficam a pausa nativa, o cartão de desafio e o
 * fim de jogo.
 *
 * Estilo: o `style.css` do player (classes `nvp-*`; base e variáveis) e o CSS de cada módulo (`saves/saves.css`,
 * `settings/settings.css`…).
 */
import type { PlayerPrefs, PlayerProfile, Project, SaveData } from '@vnbobo/format';
import type { ChallengeCard, Game, ModuleOutcome, SaveStore } from '@vnbobo/runtime';
import { showPasteCode, showSaveCode } from './saves/code.ts';
import { importSaveFile, pickSaveFile } from './saves/file.ts';
import { importSave, loadSlot } from './saves/import.ts';
import { showSlots } from './saves/slots.ts';
import { PLACE_SAVE_TEXT, saveBlockOf } from './saves/wire.ts';
import { rangeControl, selectControl, toggleControl } from './settings/controls.ts';
import type { AudioChannels } from './settings/audio.ts';
import { speedSelect, vnSettings } from './settings/display.ts';
import { showSettings } from './settings/index.ts';
import { UiLayer, button, h } from './ui.ts';
import type { VnLayer } from './vn.ts';

export { UiLayer, actOnSecondaryPointers, button, h } from './ui.ts';
export { createTouchControls, type ControlsLayout, type TouchControls, type TouchControlsOptions } from './controls.ts';
export { AUTO_SPEEDS, TEXT_SCALES, VnLayer, type VnHost, type VnState } from './vn.ts';
/** O código do save (F8, S1: as telas dele moram em `saves/code.ts`) — para quem monta as telas sem o boot. */
export { SaveImportError, encodeSaveCode, parseSaveText } from './savecode.ts';

/** Cartão de desafio: o jogador ligou "Pular minigames" (Configurações). */
export const CARD_STORY_TEXT = 'Você escolheu pular os minigames (Configurações). Escolha como este desafio termina.';
/** Cartão de desafio: o minigame não existe nesta versão (módulo da engine não registrado, script não publicado). */
export const CARD_NOT_YET_TEXT = 'Este minigame ainda não chegou nesta versão. Escolha como o desafio termina.';
/**
 * Cartão de desafio: o script do PROJETO está publicado, mas não carregou agora (sem internet, queda de rede — F6,
 * L04-B). Outra frase que a do "ainda não chegou": o jogo não está incompleto, vale tentar de novo com internet.
 */
export const CARD_SCRIPT_FAILED_TEXT =
  'Não deu para carregar este minigame agora (sem internet?). Escolha como o desafio termina.';

/** Uma tela por cima do jogo: `back()` = o "Voltar" dela (o Voltar do Android chama o mesmo); `close()` só fecha. */
export interface SubScreen {
  close(): void;
  back(): void;
}

/** Interruptor das Configurações (rótulo, valor, gravação, `data-nv-action`). */
export type ToggleFn = (label: string, get: () => boolean, set: (v: boolean) => void, id: string) => HTMLElement;

export interface ScreensHost {
  readonly doc: Document;
  readonly ui: UiLayer;
  readonly project: Project;
  readonly storage: SaveStore;
  /** Preferências do jogador (o perfil carregado; as telas mudam e o host grava). */
  prefs(): PlayerPrefs;
  game(): Game | null;
  /** Registra a tela aberta por cima do jogo (Voltar do Android); `onClose` = ao fechar por qualquer caminho. */
  track(s: { close(): void }, onBack: () => void, onClose?: () => void): SubScreen;
  /** Fecha todas as telas (as caixas que esperavam resposta resolvem como canceladas). */
  clearScreens(): void;
  /** Começa o jogo a partir de um save (Carregar, colar código, importar arquivo). */
  loadSave(save: SaveData): Promise<void>;
  /** Grava o perfil (`soon` = no máximo a cada tanto — deslizante sendo arrastado). */
  persistProfile(soon?: boolean): void;
  /** Aplica os volumes das preferências. */
  applyVolumes(): void;
  /** F8.08: os canais de áudio que o projeto usa (`settings/audio.ts`); ausente = música e efeitos, como antes. */
  audioChannels?(): AudioChannels;
  /** F8.07: o perfil VIVO (as opções do jogo — `player.options[]` — gravam as flags dele). */
  profile?(): PlayerProfile;
  /**
   * Itens extras das Configurações: `before` = depois de "Pular minigames" (as opções dos minigames), `after` = depois
   * da velocidade do texto (as preferências de VN). Recebe as próprias telas (interruptor, caixa de seleção).
   */
  settingsExtras?(screens: PlayerScreens): { before: HTMLElement[]; after: HTMLElement[] };
  /** Botão de tela cheia de um canto (`null` = sem a Fullscreen API). */
  fullscreenButton?(id: string): HTMLButtonElement | null;
  /** O jogador escolheu "Pular minigames": o cartão de desafio explica. */
  storyMode?(): boolean;
  /** "Tentar de novo" do fim de jogo (o app volta para a tela de jogo e pede `retry`). */
  retry?(): void;
  /** "Sair para o título" da pausa nativa / "Voltar ao título" do fim de jogo. */
  quitToTitle?(): void;
}

/** As telas reaproveitáveis (regras no topo do arquivo). */
export class PlayerScreens {
  private readonly s: ScreensHost;
  /** Interruptor que grava na hora (`settings/controls.ts`). */
  readonly toggle: ToggleFn;

  constructor(host: ScreensHost) {
    this.s = host;
    this.toggle = toggleControl(host);
  }

  private get doc(): Document {
    return this.s.doc;
  }

  private requireGame(): Game {
    const g = this.s.game();
    if (!g) throw new Error('jogo ainda não carregou');
    return g;
  }

  // -------------------------------------------------------------------------
  // Pausa nativa
  // -------------------------------------------------------------------------

  /**
   * Pausa NATIVA (sem `Chapter.pauseSlide`): Continuar, Salvar (só com um slide na tela), Carregar, Configurações,
   * Sair para o título; ⛶ no canto. Salvar/Carregar/Configurações escondem a pausa e a mostram de novo no "Voltar".
   */
  nativePause(onQuit: () => void = () => undefined): { el: HTMLElement; close(): void } {
    const game = this.requireGame();
    const placeBlocked = !!game.slide && saveBlockOf(this.s.project, game) === 'place';
    const s = this.s.ui.screen(
      'nvp-pause',
      h(this.doc, 'h2', { class: 'nvp-subtitle', text: 'Pausado' }),
      h(
        this.doc,
        'div',
        { class: 'nvp-col' },
        button(this.doc, { label: 'Continuar', primary: true, id: 'resume', onClick: () => game.resume() }),
        // pausa aberta com o 1º slide ainda carregando: nada para salvar ainda; PE40: numa tela de menu (lugar que
        // não grava — `saveBlockOf`) o Salvar fica desligado
        game.slide
          ? button(this.doc, {
              label: 'Salvar',
              id: 'save',
              disabled: placeBlocked,
              onClick: () => {
                s.el.style.display = 'none';
                void this.slots('save', () => (s.el.style.display = ''));
              },
            })
          : null,
        // PE40 (plantão): o motivo do Salvar desligado, ligado ao botão por aria-describedby (leitor de tela)
        placeBlocked
          ? h(this.doc, 'p', {
              class: 'nvp-small',
              text: `${PLACE_SAVE_TEXT}.`,
              attrs: { role: 'note', id: 'pause-save-note' },
            })
          : null,
        button(this.doc, {
          label: 'Carregar',
          id: 'load',
          onClick: () => {
            s.el.style.display = 'none';
            void this.slots('load', () => (s.el.style.display = ''));
          },
        }),
        button(this.doc, {
          label: 'Configurações',
          id: 'settings',
          onClick: () => {
            s.el.style.display = 'none';
            this.settings(() => (s.el.style.display = ''));
          },
        }),
        button(this.doc, {
          label: 'Sair para o título',
          id: 'quit',
          onClick: () => {
            onQuit();
            s.close();
            if (this.s.quitToTitle) this.s.quitToTitle();
            else void game.halt('title');
          },
        }),
      ),
    );
    // tela cheia: ícone no canto (como no título), não um 6º item da lista — com ele a lista passava da
    // altura de um celular pequeno deitado (568×320: "Sair para o título" em y 302–346, medido no Edge)
    const fs = this.s.fullscreenButton?.('fullscreen-pause') ?? null;
    if (fs) s.el.appendChild(fs);
    if (placeBlocked)
      s.el.querySelector('[data-nv-action="save"]')?.setAttribute('aria-describedby', 'pause-save-note');
    return s;
  }

  // -------------------------------------------------------------------------
  // Slots, código do save, arquivo (`saves/**` — F8, S1)
  // -------------------------------------------------------------------------

  slots(mode: 'save' | 'load', onBack: () => void): Promise<void> {
    return showSlots(this.s, mode, onBack);
  }

  /** Carrega um slot (save inexistente = aviso). */
  loadSlot(slot: string): Promise<void> {
    return loadSlot(this.s, slot);
  }

  /** Mostra o código do save de um slot: copiar e exportar ARQUIVO. */
  saveCode(slot: string, onBack: () => void): Promise<void> {
    return showSaveCode(this.s, slot, onBack);
  }

  /** "Colar código": caixa de texto + Carregar (recusa código de outro jogo com mensagem clara). */
  pasteCode(onBack: () => void): void {
    showPasteCode(this.s, onBack);
  }

  /** "Importar arquivo": o seletor de arquivos do sistema (no mesmo gesto do toque). */
  pickSaveFile(onBack?: () => void): void {
    pickSaveFile(this.s, onBack);
  }

  /** Lê um arquivo de save (gancho de teste também). `onBack` = para onde o "Voltar" do slot cheio leva. */
  importFile(file: Blob, onBack?: () => void): Promise<void> {
    return importSaveFile(this.s, file, onBack);
  }

  /**
   * Save importado (código colado ou arquivo): vai para o 1º slot manual VAZIO (todos cheios: o
   * jogador escolhe qual substituir) e o jogo continua dele na hora — e "Continuar" também o acha.
   */
  importSave(save: SaveData, onBack: () => void): Promise<void> {
    return importSave(this.s, save, onBack);
  }

  // -------------------------------------------------------------------------
  // Configurações (`settings/**` — F8, S1)
  // -------------------------------------------------------------------------

  /** Deslizante 0..1 (grava durante o arrasto, com limite, e no fim). */
  range(label: string, get: () => number, set: (v: number) => void, id: string): HTMLElement {
    return rangeControl(this.s, label, get, set, id);
  }

  /** Caixa de seleção que grava na hora (`data-nv-action` = `id`). */
  select(
    label: string,
    id: string,
    options: readonly string[],
    current: number,
    onPick: (i: number) => void,
  ): HTMLElement {
    return selectControl(this.s, label, id, options, current, onPick);
  }

  /** "Velocidade do texto" (relógio dos slides de fala; 1 = tempos do PowerPoint). */
  speedSelect(): HTMLElement {
    return speedSelect(this.s);
  }

  /**
   * Configurações. Cada mudança é GRAVADA na hora (interruptores, velocidade; volumes no fim do arrasto e,
   * durante, com limite) — antes só o fechamento gravava, e a aba morta pelo Android (ou recarregada) antes do
   * "Voltar" perdia a escolha sem aviso (nota 8 da G3). Fechar grava de novo (o mesmo perfil).
   */
  settings(onBack: () => void): void {
    showSettings(this, this.s, onBack);
  }

  /**
   * Preferências do player de VN (F5, P02 — `vn.ts`): tamanho do texto da fala (3 níveis, `PlayerPrefs.textScale`; o
   * render reajusta a caixa), velocidade do Auto (`autoDelayMs`/`autoPerLetterMs`) e "pular também o que ainda não
   * li" (`skipUnread`; padrão: só o lido).
   */
  vnSettings(vn: VnLayer): HTMLElement[] {
    return vnSettings(this.s, vn, (l, i, o, c, p) => this.select(l, i, o, c, p), this.toggle);
  }

  // -------------------------------------------------------------------------
  // Cartão de desafio, fim de jogo
  // -------------------------------------------------------------------------

  /**
   * Cartão "Vencer / Perder / Pular"; `null` = fechado sem escolha (slide saiu, telas limpas). `why` = a frase do
   * porquê do cartão quando o app sabe (o script do projeto que não carregou — `CARD_SCRIPT_FAILED_TEXT`); o modo
   * história ("Pular minigames") vale antes dela.
   */
  challenge(card: ChallengeCard, signal?: AbortSignal, why?: string): Promise<ModuleOutcome | null> {
    const story = this.s.storyMode?.() ?? false;
    return this.s.ui.dialog<ModuleOutcome | null>(null, signal, (pick) =>
      this.s.ui.screen(
        'nvp-challenge',
        h(this.doc, 'h2', { class: 'nvp-subtitle', text: card.title }),
        card.description ? h(this.doc, 'p', { class: 'nvp-text', text: card.description }) : null,
        h(this.doc, 'p', {
          class: 'nvp-small',
          // por que o cartão (e não o minigame): o jogador ligou "Pular minigames", o script do minigame não carregou
          // agora (L04-B) ou o minigame ainda não chegou (módulo não registrado / script não publicado)
          text: story ? CARD_STORY_TEXT : (why ?? CARD_NOT_YET_TEXT),
        }),
        h(
          this.doc,
          'div',
          { class: 'nvp-row' },
          button(this.doc, { label: 'Vencer', primary: true, id: 'win', onClick: () => pick('win') }),
          button(this.doc, { label: 'Perder', id: 'lose', onClick: () => pick('lose') }),
          button(this.doc, { label: 'Pular', id: 'skip', onClick: () => pick('skip') }),
          ...(card.outcomes ?? []).map((o) =>
            button(this.doc, { label: o, id: `outcome-${o}`, onClick: () => pick(o) }),
          ),
        ),
      ),
    );
  }

  /** Fim de jogo nativo ("Tentar de novo" com checkpoint/save; "Voltar ao título"). */
  gameOver(offerRetry: boolean): { el: HTMLElement; close(): void } {
    const game = this.requireGame();
    const s = this.s.ui.screen(
      'nvp-gameover',
      h(this.doc, 'h2', { class: 'nvp-subtitle', text: 'Fim de jogo' }),
      h(
        this.doc,
        'div',
        { class: 'nvp-col' },
        offerRetry
          ? button(this.doc, {
              label: 'Tentar de novo',
              primary: true,
              id: 'retry',
              onClick: () => {
                s.close();
                if (this.s.retry) this.s.retry();
                else void game.request({ kind: 'retry' });
              },
            })
          : null,
        button(this.doc, {
          label: 'Voltar ao título',
          id: 'title',
          onClick: () => {
            s.close();
            if (this.s.quitToTitle) this.s.quitToTitle();
            else void game.halt('title');
          },
        }),
      ),
    );
    return s;
  }
}
