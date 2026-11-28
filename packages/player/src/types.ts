/**
 * Tipos de contrato do player com CLI, prévia, ferramenta de fidelidade e bot (T10).
 */
import type { SlideId } from '@vnbobo/format';
import type { Game, SlideTiming } from '@vnbobo/runtime';
import type { VnState } from './vn.ts';

/** Parâmetros de URL reconhecidos pelo player (contrato com CLI/prévia/fidelidade). */
export interface PlayerUrlParams {
  /** `?slide=<id>`: começa direto neste slide (dev/prévia). */
  slide?: SlideId;
  /** `?still=<id>`: modo captura — mostra o slide parado, sem UI (ferramenta de fidelidade). */
  still?: SlideId;
  /** `?mode=static|end` (com `still`). Padrão `static` (igual ao export do PowerPoint). */
  mode: 'static' | 'end';
  /** `?dev=1`: modo desenvolvedor (F2). */
  dev: boolean;
  /** `?seed=<texto>`: semente fixa do RNG (testes reprodutíveis). */
  seed?: string;
  /** `?game=<url>`: base dos dados do jogo (padrão `./game/`). */
  game: string;
  /**
   * `?modules=all|beta|<nomes,…>` (SÓ com `?dev=1`): registra também módulos de minigame ainda não
   * prontos (`@vnbobo/modules`, status `stub`/`beta`) para testar no navegador. Sem ele, só os `ready`
   * (o resto vira o cartão do modo história). Aditivo (F2b, arquiteto dos minigames).
   */
  modules?: string;
  /**
   * `?sw=1`: registra o service worker mesmo sob automação (`navigator.webdriver` — o padrão é não
   * registrar ali): testes do "Baixar capítulo" offline no Edge. Aditivo (G7).
   */
  sw?: boolean;
}

/** Ganchos de teste expostos em `window.__vnbobo` (Playwright/fidelidade/bot). */
export interface PlayerTestHooks {
  /** Resolve quando o player está pronto para interação (ou o slide `still` pronto para captura). */
  ready: Promise<void>;
  /** Slide atual. */
  slide(): SlideId | null;
  goto(slide: SlideId): Promise<void>;
  /** Monta um slide parado e resolve quando imagens+fontes estiverem prontas. */
  still(slide: SlideId, mode: 'static' | 'end'): Promise<void>;
  /** Erros registrados (ações que falharam, assets ausentes). */
  errors(): string[];
  // ---- aditivos (T10) ----
  /** Tela atual do player: `loading`, `tap`, `title`, `chapters`, `game`, `still`, `error`. */
  screen?(): string;
  /** O jogo (estado, pausa, eventos) — bot e testes. */
  game?(): Game | null;
  /**
   * Ponto em px do cliente que ACERTA o objeto pelo teste de toque (`exact: false` = só o centro).
   * Com `link`, o ponto precisa cair NESSE trecho com link (parágrafo, trecho).
   */
  objectPoint?(id: string, link?: { paragraph: number; run: number }): { x: number; y: number; exact: boolean } | null;
  /** Ponto (px do cliente) que conta como "tocar em qualquer lugar" no slide atual (nenhum alvo de clique). */
  freePoint?(): { x: number; y: number } | null;
  /** pt do palco → px do cliente. */
  toClient?(x: number, y: number): { x: number; y: number };
  /** Tempos das trocas de slide (do pedido até o slide novo pronto). */
  timings?(): { slide: string; from: string | null; timing: SlideTiming }[];
  /** O mesmo que tocar em "Toque para jogar". */
  tapToPlay?(): Promise<void>;
  // ---- aditivos (G7, acabamento F1) ----
  /**
   * Onde o ❚❚ está (`null` = fora da tela): canto (`band-right`/`band-top` = na faixa, fora do palco;
   * `tr`/`tl`/`bl`/`br`/`mr`/`ml`/`tc` = sobre o palco), posição em px, caixa em pt do palco e quanto
   * ele cobre de objetos com toque (`blocked`, pt²; 0 = livre). Aditivo (W18, correção final): `covered` = pt² cobertos
   * do que fica na tela sem toque (o placar do HUD, as caixas de fala e vagas do layout).
   */
  pauseSpot?(): {
    corner: string;
    x: number;
    y: number;
    onStage: boolean;
    blocked: number;
    covered?: number;
    stageRect: { x: number; y: number; w: number; h: number };
  } | null;
  /**
   * Controles de toque na tela (`null` = nenhum): disposição e ações seguradas agora. Aditivo (W7): `dpad` = onde o
   * direcional ficou (px da área do player, lado, compacto, `blocked` = px² de conteúdo coberto; `standard` = no canto
   * de sempre).
   */
  touchControls?(): {
    layout: string;
    held: string[];
    dpad?: {
      left: number;
      top: number;
      size: number;
      arm: number;
      compact: boolean;
      blocked: number;
      standard: boolean;
    };
  } | null;
  // ---- aditivos (G7b, entrada de toque) ----
  /**
   * Cursor de toque dos labirintos de hover (`null` = escondido): o ponto do hover em pt do palco, o centro do
   * desenho em px do cliente e o lado do desenho em px. Aditivo (W7): `hint` = texto da dica de 1ª vez na tela
   * (`null` = sem dica agora).
   */
  touchCursor?(): {
    x: number;
    y: number;
    clientX: number;
    clientY: number;
    sizePx: number;
    hint?: string | null;
  } | null;
  // ---- aditivos (W7, aceitação dos jogos) ----
  /** Quantas vezes os alvos do slide pulsaram por um toque/clique que não acertou nada (`.nvp-pulse`). */
  missPulses?(): number;
  // ---- aditivos (F5, P02 — player de VN) ----
  /**
   * Estado da camada de visual novel (`vn.ts`): histórico (aberto, tamanho, tempo da última abertura, as últimas
   * falas), pular/auto ligados e onde o pular parou, a trilha do "voltar fala", o menu rápido (lugar, obstáculos em pt
   * do palco, `blocked`), a lupa, o modo leitura em retrato e o tamanho do texto. `null` no modo captura (`?still=`).
   */
  vn?(): VnState | null;
  /** O que a camada de VN guarda (histórico e trilha do voltar fala, com o tamanho em JSON) — diagnóstico de memória. */
  vnMemory?(): {
    backlogEntries: number;
    backlogBytes: number;
    trailEntries: number;
    trailBytes: number;
    /** Custo da camada de VN por entrada de slide (ms). */
    slideWork: { n: number; medianMs: number; p95Ms: number; maxMs: number };
  } | null;
}

declare global {
  interface Window {
    __vnbobo?: PlayerTestHooks;
  }
}
