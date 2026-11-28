/**
 * O tratamento dos MENUS que o jogo pede (`GameEvent 'menu'` — a ação `{ do: 'menu' }`, a pausa nativa, o modo dev):
 * gancho `onMenu(host, menu)` do player. Extraído de `app.ts` (`PlayerApp.onMenu`) na F8 (S1). Aberto DE DENTRO da
 * pausa (ex.: "Salvar" da sobreposição do SUB): voltar = voltar para a pausa, que continua aberta (FORMATO §5.6:
 * save/settings são sobreposições); aberto por uma ação no slide (o jogo congelou só para o menu): voltar = retomar o
 * jogo. Menu desconhecido: nada. Dono: F8.04 (onda 2b — F8_DESENHO §5.1).
 *
 * F8.04:
 * - `backlog`: abre o Histórico (as falas do leitor de VN — `MenusHost.backlogEntries`) e, ao fechar, volta ao MESMO
 *   slide (retoma o jogo, ou fica na pausa de onde veio).
 * - `quit`: chama `host.capabilities.quit` (o pacote Windows, F8.10, fecha a janela e o servidor). Sem a capacidade (o
 *   site) o botão nem aparece (`runtime/src/core/menu.ts#quitlessSlide`); se o pedido chegar mesmo assim, só retoma.
 *   Sair que falha: retoma e avisa.
 * - Carregar/Salvar abertos do TÍTULO DESENHADO (`Project.titleSlide`): se o índice de saves mudou lá dentro (o 1º save
 *   gravado, o último apagado), o título desenhado entra de novo ao voltar — o Continuar (`enabledWhen: "hasSave()"`)
 *   reflete o índice sem recarregar a página (contorno até o jogo reavaliar a tela ao retomar — pedido no CONTRACT).
 */
import type { Game, HostCapabilities, SaveStore } from '@vnbobo/runtime';
import type { Project } from '@vnbobo/format';
import { showBacklog } from '../backlog.ts';
import type { BacklogEntry } from '../vnreader.ts';
import type { UiLayer } from '../ui.ts';
import { adoptPackageHost } from './package-host.ts';
import { titleSlideOf } from './title.ts';

/** O que o tratamento dos menus usa do app. */
export interface MenusHost {
  requireGame(): Game;
  /** A pausa está aberta (sobreposição ou nativa) — pelos eventos `pause` do jogo. */
  pauseOpen(): boolean;
  showNativePause(): void;
  showSlots(mode: 'save' | 'load', onBack: () => void): Promise<void>;
  showSettings(onBack: () => void): void;
  toast(text: string): void;
  toggleDev(): void;
  /** O que o hospedeiro sabe fazer (gancho da F8.04/F8.10). */
  readonly capabilities: Readonly<HostCapabilities>;
  // ---- F8.04 ----
  ui(): UiLayer;
  project(): Project;
  storage(): SaveStore;
  /** Volta ao título (o desenhado, quando houver). */
  showTitle(): Promise<void>;
  /**
   * As falas do histórico do leitor de VN (`vn.backlog.entries()`). Gancho pedido ao plantão (o leitor mora no app);
   * ausente = o Histórico abre vazio ("Nenhuma fala ainda nesta sessão").
   */
  backlogEntries?(): readonly BacklogEntry[];
  /** Registro (o diário do player). Ausente = nada. */
  note?(level: 'info' | 'warn' | 'error', message: string): void;
}

/** Texto do aviso quando o hospedeiro não conseguiu fechar o jogo. */
export const QUIT_FAILED_TEXT = 'Não foi possível fechar o jogo.';

function hasSaveNow(host: MenusHost): boolean | null {
  try {
    const f = host.storage().hasSave;
    return f ? f.call(host.storage()) === true : null;
  } catch {
    return null;
  }
}

/** Gancho: o jogo pediu o menu `menu` (regras no topo do arquivo). */
export function onMenu(host: MenusHost, menu: string): void {
  const game = host.requireGame();
  // aberto DE DENTRO da pausa (ex.: "Salvar" da sobreposição do SUB): voltar = voltar para a
  // pausa, que continua aberta (FORMATO §5.6: save/settings são sobreposições); aberto por uma
  // ação no slide (o jogo congelou só para o menu): voltar = retomar o jogo
  const back = host.pauseOpen() ? () => undefined : () => game.resume();
  switch (menu) {
    case 'pause':
      host.showNativePause();
      break;
    case 'save':
    case 'load': {
      // F8.04: do título desenhado, o índice que mudou lá dentro refaz o título (o Continuar acompanha)
      const title = titleSlideOf(host.project());
      const onTitle = title !== null && game.slide?.id === title && !host.pauseOpen();
      const before = onTitle ? hasSaveNow(host) : null;
      const onBack = onTitle
        ? () => {
            const after = hasSaveNow(host);
            if (before !== null && after !== null && after !== before && game.slide?.id === title)
              void host.showTitle();
            else back();
          }
        : back;
      void host.showSlots(menu, onBack);
      break;
    }
    case 'settings':
      host.showSettings(back);
      break;
    case 'inventory':
      host.toast('Inventário: em breve');
      back();
      break;
    case 'backlog':
      showBacklog(host.ui(), host.backlogEntries?.() ?? [], back);
      break;
    case 'quit':
      quit(host, back);
      break;
    case 'dev':
      host.toggleDev();
      break;
    default:
      break;
  }
}

/** `menu: 'quit'` (regras no topo). */
function quit(host: MenusHost, back: () => void): void {
  // F8.10 (contorno até a ligação no app): o `quit` do pacote Windows, se o título ainda não o acrescentou
  const doc = (host as Partial<{ doc: Document }>).doc;
  const fn = doc ? adoptPackageHost(host.capabilities, doc) : host.capabilities.quit;
  if (!fn) {
    host.note?.('warn', 'menu "quit": o hospedeiro não sabe sair (site) — ignorado');
    back();
    return;
  }
  const failed = (e: unknown): void => {
    host.note?.('error', `menu "quit" falhou: ${e instanceof Error ? e.message : String(e)}`);
    host.toast(QUIT_FAILED_TEXT);
    back();
  };
  try {
    const r = fn();
    if (r && typeof (r as Promise<void>).then === 'function') (r as Promise<void>).catch(failed);
  } catch (e) {
    failed(e);
  }
}
