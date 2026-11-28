/**
 * O app do jogador (T10): carrega `game/project.json` + `game/build.json`, monta o palco, o
 * jogo (`@vnbobo/runtime`) e as telas do player (DOM puro, `ui.ts`).
 *
 * Fluxo: carregando → "Toque para jogar" (destrava o áudio, tela cheia + paisagem no Android)
 * → título (Continuar / Novo jogo / Capítulos / Carregar / Configurações) → jogo. `?slide=`
 * começa direto num slide depois do toque; `?still=` monta um slide parado, sem interface,
 * para captura (fidelidade), e resolve `window.__vnbobo.ready` quando ele está pronto.
 *
 * Celular (DECISOES #1, #8): tocar em qualquer lugar avança a fala (o 1º toque completa o
 * typewriter) — o pipeline é do runtime; aqui ficam o botão de pausa na tela (≥ 44 px, na faixa
 * lateral quando houver), o botão Voltar do Android (abre/fecha a pausa), a pausa automática ao
 * ir para o segundo plano (e o autosave/perfil gravados na hora), o aviso "Gire o celular" e a
 * pausa nativa/slots/configurações/cartão de desafio/fim de jogo.
 *
 * F8 (S1, extração mecânica — nada mudou para o jogador): o título nativo mora em `title/title.ts`, o tratamento dos
 * menus pedidos pelo jogo em `title/menus.ts`, a tela de capítulos em `chapters/chapters.ts` e as opções dos módulos
 * das Configurações em `settings/options.ts`; o app liga cada um pelo `shell` (o que eles podem usar daqui).
 */
import {
  assertValidProject,
  collectAssetIds,
  collectImageRefs,
  ENGINE_ACCEPT,
  imageVariantKey,
  validateBuildManifest,
  type BuildManifest,
  type Chapter,
  type PlayerProfile,
  type Project,
  type SaveData,
  type Slide,
} from '@vnbobo/format';
import {
  createAudioEngine,
  createGame,
  createIndexedDbBackend,
  createMemoryBackend,
  createSaveStore,
  createVersionedSlideSource,
  GameStartError,
  projectFileMismatch,
  type AudioContextLike,
  type AudioEngine,
  type ChallengeCard,
  type ControlsOptions,
  type Game,
  type GameEvent,
  type GameHost,
  type GameModule,
  type GameScheduler,
  type KeyValueBackend,
  type ModuleOutcome,
  type SaveStore,
  type SkipInfo,
  type SlideTiming,
} from '@vnbobo/runtime';
import { createStage, installFontCss, type AssetResolver, type SlideView, type Stage } from '@vnbobo/render';
import { modulesForProject, parseModuleInclude, type ModuleInclude } from '@vnbobo/modules';
import { UiLayer, actOnSecondaryPointers, button, h, saveLabel } from './ui.ts';
import {
  attachVersionToApp,
  versionedAssetResolver,
  type AppVersionRecovery,
  type VersionedAssetResolver,
} from './version/index.ts';
import { bootAssetIds } from './media-packs.ts';
import { PlayerScripts, SW_SERVES_PROJECT_SCRIPTS, scriptStatusLines, type ScriptImporter } from './scripts.ts';
import { createTouchControls, type ControlsLayout, type TouchControls } from './controls.ts';
import { DPAD_SPRITE_FRAC, contentRects, dpadSpot, hudContentRects, shownNow, type DpadSpot } from './controlspot.ts';
import { hudRects, interactiveRects, pauseSpot, type PauseCorner, type PauseSpot } from './pausespot.ts';
import { quickObstacles } from './quickmenu.ts';
import { attachTextSheet, type TextSheet } from './textsheet.ts';
import { attachTouchCursor, type TouchCursorLayer } from './touchcursor.ts';
import {
  OfflineDownloadError,
  adoptUnchangedDownloads,
  chapterOfflineState,
  downloadChapter,
  downloadQuestion,
  formatBytes,
  knownEstimate,
  missingFromCache,
  pinnedPair,
  planChapter,
  progressPercent,
  rememberEstimate,
  removeChapter,
  staleDownloadInfo,
  type EstimateStore,
  type OfflineContext,
  type OfflineEnv,
} from './offline.ts';
import { gameDataFetch, type DataFetch } from './netcache.ts';
import type { PlayerTestHooks, PlayerUrlParams } from './types.ts';
import { VnLayer } from './vn.ts';
import { CARD_SCRIPT_FAILED_TEXT, PlayerScreens } from './screens.ts';
import { showChapters, type ChaptersHost } from './chapters/chapters.ts';
import { moduleOptionToggles } from './settings/options.ts';
import { onMenu, type MenusHost } from './title/menus.ts';
import { packageHost } from './title/package-host.ts';
import { attachTitleKeys, showTitle, titleSlideOf, type TitleHost } from './title/title.ts';
import { gameConfirm } from './confirm.ts';
import { applyPlayerTheme, type ThemeHandle } from './theme/index.ts';
import { attachSaves, onTitleSlide, type SavesAttachment } from './saves/wire.ts';
import { thumbUrl } from './assets.ts';
import { bindHighContrast, seedGameOptions } from './settings/prefs.ts';
import { projectAudioChannels } from './settings/audio.ts';
import { attachContentWarnings, type ContentWarnings } from './warnings/warnings.ts';
import { OFFLINE_SECTION_TEXT, OFFLINE_SECTION_TOAST_MS, OfflineSectionNotice } from './sw-warm.ts';

/** F8 (S1): a tela de capítulos mora em `chapters/chapters.ts`; a API pública de antes continua saindo daqui. */
export { profileCondition } from './chapters/chapters.ts';

/** Dependências injetáveis (testes); o padrão usa o navegador. */
export interface PlayerDeps {
  /** `text()` (o `fetch` do navegador tem): o `project.json` é conferido contra `BuildManifest.projectSha256` (W15). */
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text?(): Promise<string> }>;
  /** Backend dos saves (padrão IndexedDB, com queda para memória). */
  backend?: KeyValueBackend;
  audioContext?: () => AudioContextLike;
  scheduler?: GameScheduler;
  skipTransitions?: boolean;
  modules?: readonly GameModule[];
  /** Instalar o `fonts.css` do build (padrão true; happy-dom não carrega CSS). */
  fonts?: boolean;
  // ---- G7 (acabamento F1) ----
  /**
   * Cache API + `fetch` para "Baixar capítulo" (padrão: os do navegador, só com um service worker
   * controlando a página — sem ele o download não serviria offline). `null` desliga.
   */
  offline?: OfflineEnv | null;
  /** Aparelho de toque? (padrão `(pointer: coarse)` ou um toque já visto). Controles e folha de texto. */
  touch?: () => boolean;
  // ---- W7 (aceitação dos jogos) ----
  /** Onde lembrar o tamanho calculado de cada capítulo para baixar (padrão `localStorage`; `null` = não lembrar). */
  estimates?: EstimateStore | null;
  // ---- F6 (L04-B, scripts do projeto) ----
  /**
   * Importa `game/scripts/<id>.js` (o endereço do `BuildManifest.scripts`, `scripts.ts#scriptUrl`) e devolve as
   * exportações. Padrão: o `import()` do navegador (mesma origem). Os testes injetam.
   */
  importScript?: ScriptImporter;
  /** Espera antes da nova tentativa automática de um script que falhou com internet (ms; padrão `SCRIPT_RETRY_MS`). */
  scriptRetryMs?: number;
  // ---- W17 ----
  /** Prazo da rede para os JSON de nome fixo com cópia no cache (ms; padrão `GAME_DATA_TIMEOUT_MS` — J03). */
  dataTimeoutMs?: number;
  /** Prazo da sonda "a hospedagem responde?" da abertura (ms; padrão `REACH_TIMEOUT_MS` — J02). */
  reachTimeoutMs?: number;
  // ---- F8 (S1, gancho `host.capabilities`) ----
  /**
   * O HOSPEDEIRO do jogo e o que ele sabe fazer (`GameHost`): o site não sabe nada além da página; o pacote Windows
   * (F8.10) sabe sair. Vai para o jogo (`GameOptions.host`) e para os menus (`title/menus.ts` — o `quit` da F8.04).
   * Padrão: `{ capabilities: {} }`.
   */
  host?: GameHost;
}

type Screen = 'loading' | 'tap' | 'title' | 'chapters' | 'game' | 'still' | 'error';

/** Espera antes de mostrar "Carregando…" no 1º slide (ms): carga rápida não pisca nada. */
const BUSY_DELAY_MS = 400;

/**
 * R1-04 (VIEW, f8l): espera antes de mostrar "Carregando…" numa navegação que demora a partir de um slide COMUM do jogo
 * (ms). Maior que o do 1º slide: o slide de antes continua na tela, e a navegação de sempre (o slide já pré-carregado)
 * revela bem antes disso — o sinal só aparece quando a rede está de fato atrasando.
 */
export const BUSY_DELAY_GAME_MS = 1000;

/** O "Carregando…" pendente/na tela. */
interface BusyHandle {
  timer: ReturnType<typeof setTimeout> | null;
  el: HTMLElement | null;
  menu?: boolean;
  /** R1-04: o sinal de uma navegação a partir de um slide comum (some na revelação). */
  nav?: boolean;
}

/** W17 (J02): quanto a abertura espera a hospedagem responder antes de concluir "sem internet" (ms). */
const REACH_TIMEOUT_MS = 4000;
/**
 * W17 (J02) / W18 (REG-01): o título com um capítulo baixado de outro build que MUDOU de verdade (o de mesmo conteúdo é
 * adotado em silêncio — `adoptUnchangedDownloads`) e com a cópia do par (download da W17 em diante): sem internet o jogo
 * continua, na versão baixada. O texto antigo ("…para continuar jogando sem internet") dizia o contrário.
 */
export const OFFLINE_STALE_TEXT =
  'Há uma versão nova do jogo: baixe o capítulo de novo em Capítulos. Sem internet, abre a versão baixada.';
/**
 * W18 (VER-04): capítulo baixado numa versão ANTERIOR à W17 (sem a cópia do par) e que mudou: sem internet ele NÃO abre
 * (o par do cache é o novo e cita pedaços que nunca foram baixados) — o título diz isso, com e sem internet.
 */
export const OFFLINE_STALE_OLD_TEXT =
  'O capítulo baixado é de uma versão anterior do jogo e não abre sem internet: baixe-o de novo em Capítulos.';
/** W17 (J02): o título sem internet, com a versão baixada aberta (a do cache de dados é mais nova). */
const OFFLINE_PINNED_TEXT = 'Sem internet: jogando a versão baixada do jogo.';
/**
 * W18 (VER-04): a falha de abertura SEM internet de um capítulo baixado noutra versão (não "ainda não foi baixada" —
 * foi, numa versão anterior).
 */
export const START_ERROR_OLD_DOWNLOAD_TEXT =
  'Esta parte do jogo foi baixada numa versão anterior e não abre sem internet nesta versão nova. Com internet, baixe o capítulo de novo em Capítulos.';

/** Espaço entre os botões empilhados da pausa sobreposta (px; o mesmo `gap` do `.nvp-floatbar`). */
const FLOAT_GAP_PX = 8;
/** Toque que não acertou nada (W7 — `watchMissedTaps`): folga do toque, quantos alvos pulsam no máximo, duração. */
const MISS_TAP_SLOP_PX = 12;
const MISS_PULSE_MAX_TARGETS = 4;
const MISS_PULSE_MS = 1000;
/**
 * W19 (REG3-02): o toque no palco que o "Só deixar avançar quando…" segurou — o runtime avisa pelo `GameEvent 'trigger'`
 * (`kind: 'advance'`) no quadro seguinte; ele conta como "não acertou nada" se veio até N ms depois do toque.
 */
const HELD_TAP_WINDOW_MS = 800;

/** Aviso quando imagens do slide falham SEM internet (W7 — `watchBrokenImages`). */
export const OFFLINE_IMAGES_TEXT =
  'Sem internet: algumas imagens não carregaram (elas voltam quando a conexão voltar). Para jogar sem internet, baixe o capítulo em Capítulos.';

/** Fim do "Baixar capítulo" (G7). */
export const OFFLINE_DONE_TEXT = 'Capítulo baixado: dá para jogar sem internet';
/**
 * Fim do "Baixar capítulo" de um capítulo com minigame/"Executar macro" de SCRIPT do projeto enquanto o service worker
 * não serve `game/scripts/*.js` (`SW_SERVES_PROJECT_SCRIPTS`, Pedido 1 da L04-B): com a página aberta eles jogam sem
 * internet (já importados); reabrir sem rede = o cartão.
 */
export const OFFLINE_DONE_SCRIPTS_TEXT =
  'Capítulo baixado: dá para jogar sem internet. Os minigames dele só funcionam sem internet se esta página continuar aberta.';

/** Intervalo para conferir de novo o canto dos botões flutuantes da pausa sobreposta (ms; W7). */
const FLOAT_RECHECK_MS = 500;

/** Deslizantes de volume: grava o perfil no máximo a cada tanto durante o arrasto (ms). */
const PROFILE_SAVE_THROTTLE_MS = 400;

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export interface TimingRecord {
  slide: string;
  from: string | null;
  timing: SlideTiming;
}

export class PlayerApp {
  readonly root: HTMLElement;
  readonly params: PlayerUrlParams;
  readonly hooks: PlayerTestHooks;
  private readonly doc: Document;
  private readonly win: Window & typeof globalThis;
  private readonly deps: PlayerDeps;
  /** F8 (S1, gancho): o hospedeiro do jogo (`PlayerDeps.host`; o site = nenhuma capacidade). */
  private readonly gameHost: GameHost;
  private readonly gameBase: string;
  private readonly errorsList: string[] = [];
  private readonly timingsList: TimingRecord[] = [];
  private readonly cleanups: (() => void)[] = [];
  private project!: Project;
  private manifest!: BuildManifest;
  private resolver!: AssetResolver;
  private host!: HTMLElement;
  private stage!: Stage;
  private ui!: UiLayer;
  private storage!: SaveStore;
  private audio!: AudioEngine;
  private profile!: PlayerProfile;
  private game: Game | null = null;
  private screen: Screen = 'loading';
  private pauseBtn: HTMLButtonElement | null = null;
  /** Onde o ❚❚ está (`pausespot.ts`; gancho `pauseSpot()` dos testes). */
  private pauseSpotNow: PauseSpot | null = null;
  private lastFit: { scale: number; offsetX: number; offsetY: number } | null = null;
  /** Controles de toque (ações extras do slide + controles do módulo rodando). */
  private touchControls: TouchControls | null = null;
  /** Onde o direcional (`dpad`) ficou no slide atual (W7 — `controlspot.ts`). */
  private dpadSpotNow: DpadSpot | null = null;
  /** Quantas vezes os alvos pulsaram por um toque que não acertou nada (diagnóstico; W7). */
  private missPulses = 0;
  /** Instante (`performance.now`) do último toque simples no palco (W19, REG3-02 — `HELD_TAP_WINDOW_MS`). */
  private lastStageTapAt = Number.NEGATIVE_INFINITY;
  /** Bytes no fio (`content-length`) dos JSON lidos na abertura (para a estimativa do "Baixar capítulo"; W7). */
  private readonly wireBytes = new Map<string, number>();
  private touchButtonsKey = '';
  private moduleControls: {
    spec: Readonly<Record<string, string>>;
    press: (action: string, down: boolean) => void;
    layout: ControlsLayout;
  } | null = null;
  /** Já houve um toque de verdade (aparelho híbrido sem `pointer: coarse`). */
  private seenTouch = false;
  /** Último ponteiro usado foi o MOUSE (`null` = nenhum ainda) — G7b, a regra do ❚❚ nos minigames. */
  private pointerIsMouse: boolean | null = null;
  /** IDs dos módulos REGISTRADOS no jogo (os que rodam no lugar do cartão). */
  private moduleIds: ReadonlySet<string> = new Set();
  /** Cursor de toque dos labirintos de hover (G7b — o runtime diz onde; `touchcursor.ts` desenha). */
  private touchCursor: TouchCursorLayer | null = null;
  private textSheet: TextSheet | null = null;
  /** Botões flutuantes da pausa SOBREPOSTA (⚙ Configurações + ⛶ tela cheia, empilhados). */
  private pauseFloat: HTMLElement | null = null;
  private floatTimer: ReturnType<typeof setInterval> | null = null;
  /** Gravação do perfil adiada (deslizantes de volume durante o arrasto — `showSettings`). */
  private profileSaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Atualização do app pronta (service worker novo esperando): aplicar = recarregar com a versão nova. */
  private updateOffer: (() => void) | null = null;
  private nativePause: { close(): void } | null = null;
  /** Pausa aberta (sobreposição ou nativa), pelos eventos `pause` do jogo. */
  private pauseOpen = false;
  /** PE45: a pausa aberta é a DESENHADA (`Chapter.pauseSlide` por cima — evento `pause` com `overlay`)? */
  private pauseOverlayOpen = false;
  /** PE44: o aviso "sem conexão" de uma parte do jogo nunca baixada — uma vez por queda (`sw-warm.ts`). */
  private readonly offlineSection = new OfflineSectionNotice();
  /** PE44: a fonte de slides do jogo (o aquecimento da 1ª visita lê o 1º slide por ela). */
  private slideSource: ReturnType<typeof createVersionedSlideSource> | null = null;
  /**
   * PE44: a navigação acabou de falhar por REDE (`loadFailed` com `network`): o toast "o próximo slide não carregou" que
   * o runtime manda logo depois (a cada toque) não sai — o aviso "sem conexão" (uma vez por queda) fala por ele. Vale
   * até o fim da tarefa (o toast vem nas microtarefas seguintes).
   */
  private netFailToast = false;
  /**
   * Tela de slots/configurações aberta por cima do jogo (pela pausa ou por um menu): o Voltar do
   * Android volta dela primeiro; fecha junto quando a pausa fecha.
   */
  private subScreen: { close(): void; back(): void } | null = null;
  /** F8 (fechamento): quem abriu a tela por cima do jogo (o foco volta para ele no "Voltar" — `trackSub`). */
  private subOrigin: HTMLElement | null = null;
  /** F8.05: o tema do projeto aplicado no `#app` (a F8.07 troca a paleta de alto contraste por ele). */
  private theme: ThemeHandle | null = null;
  /** F8.15: os avisos de conteúdo ligados ao jogo (`warnings/warnings.ts`). */
  private contentWarnings: ContentWarnings | null = null;
  /** F8.06: gravação/carga rápida, miniatura e histórico reconstruído ao carregar (`saves/wire.ts`). */
  private saves: SavesAttachment | null = null;
  private devPanel: HTMLElement | null = null;
  /** "Carregando…" do 1º slide (ver `showBusy`); `menu` = o da entrada a partir de uma tela de menu (PE47). */
  private busy: BusyHandle | null = null;
  /**
   * PE47 (LOAD): a guarda de uma entrada a partir de uma TELA DE MENU (título desenhado; o Carregar/Capítulos abertos
   * dele): uma camada transparente por cima de tudo que engole os toques e o teclado até `navigation { active: false }`
   * ou `loadFailed` — os botões da tela não reagem enquanto o slide escolhido carrega.
   */
  private entryGuard: { el: HTMLElement; off: () => void } | null = null;
  /**
   * Plantão (achado da verificação da LOAD): um `startGame` em curso — Continuar/Carregar/Capítulos das telas NATIVAS
   * com um slide na tela (a pausa de um jogo em curso). A navegação dele também ganha a guarda e o sinal.
   */
  private startingGame = 0;
  /** R1-06: slide → `"<capítulo>/<seção>"` do projeto atual (e a ordem das seções) para o `enterSection` dos pacotes. */
  private sectionIndex: { project: Project; of: Map<string, string>; order: string[] } | null = null;
  /** Mesma consulta do aviso "Gire o celular" (style.css): retrato num aparelho de toque. */
  private portrait: MediaQueryList | null = null;
  private resolveReady: () => void = () => undefined;
  private rejectReady: (e: unknown) => void = () => undefined;
  /** Camada de visual novel (F5, P02 — `vn.ts`): histórico, pular, auto, voltar fala, menu rápido, lupa, leitura. */
  private vn: VnLayer | null = null;
  /** R1 (F7): versão nova publicada no meio do jogo (`version/`). */
  private version: AppVersionRecovery | null = null;
  /** F6 (L04-B): os scripts do projeto (`game/scripts/<id>.js` do `BuildManifest.scripts` — `scripts.ts`). */
  private scripts: PlayerScripts | null = null;
  /**
   * W17 (J03): os JSON do jogo pelo cache quando a rede não ajuda (`netcache.ts`): os pedaços com hash do capítulo
   * baixado saem do cache sem ir à rede; os de nome fixo esperam a rede no máximo `GAME_DATA_TIMEOUT_MS`.
   */
  private dataFetch: DataFetch | null = null;
  /** W17 (J02): sem internet, o jogo abriu a versão BAIXADA (o `builtAt` dela) em vez da do cache de dados. */
  private playingPinned: string | null = null;

  constructor(root: HTMLElement, params: PlayerUrlParams, deps: PlayerDeps = {}) {
    this.root = root;
    this.params = params;
    this.deps = deps;
    this.doc = root.ownerDocument;
    // F8.10 (pedido 1, ligado no fechamento da F8): sem hospedeiro injetado, o do PACOTE WINDOWS quando a página veio
    // dele (a meta `vnbobo-host`; o `quit` fecha a janela e o servidor) — no site, nenhuma capacidade, como antes
    this.gameHost = deps.host ?? packageHost(this.doc);
    this.win = this.doc.defaultView as Window & typeof globalThis;
    this.gameBase = new URL(params.game, this.doc.baseURI).href;
    const ready = new Promise<void>((res, rej) => {
      this.resolveReady = res;
      this.rejectReady = rej;
    });
    ready.catch(() => undefined);
    this.hooks = {
      ready,
      slide: () => this.game?.slide?.id ?? null,
      goto: (id) => this.gotoSlide(id),
      still: (id, mode) => this.requireGame().still(id, mode),
      errors: () => [...this.errorsList, ...(this.game?.errors() ?? [])],
      screen: () => this.screen,
      game: () => this.game,
      objectPoint: (id, link) => this.objectPoint(id, link),
      freePoint: () => this.freePoint(),
      toClient: (x, y) => this.toClient(x, y),
      timings: () => [...this.timingsList],
      tapToPlay: () => this.tapToPlay(),
      pauseSpot: () => (this.pauseBtn ? this.pauseSpotNow : null),
      touchControls: () =>
        this.touchControls
          ? {
              layout: this.touchControls.layout,
              held: this.touchControls.held(),
              ...(this.touchControls.layout === 'dpad' && this.dpadSpotNow ? { dpad: { ...this.dpadSpotNow } } : {}),
            }
          : null,
      touchCursor: () => this.touchCursor?.state() ?? null,
      missPulses: () => this.missPulses,
      vn: () => this.vn?.state() ?? null,
      vnMemory: () => this.vn?.memory() ?? null,
    };
  }

  // -------------------------------------------------------------------------
  // Inicialização
  // -------------------------------------------------------------------------

  async boot(): Promise<void> {
    try {
      await this.load();
    } catch (e) {
      this.fail(e);
      this.rejectReady(e);
      throw e;
    }
  }

  /** JSON relativo ao jogo; `onBytes` recebe o `content-length` da resposta quando o servidor manda (W7). */
  private async getJson(url: string, onBytes?: (n: number) => void): Promise<unknown> {
    return (await this.getJsonText(url, onBytes)).json;
  }

  /**
   * O JSON e o TEXTO (quando a resposta tem `text()` — o `fetch` do navegador tem): o texto do `project.json` é
   * conferido contra `BuildManifest.projectSha256` (W15, G4). `fresh` = sem cache nenhum (`no-store`: nem o do
   * navegador nem a revalidação) — a 2ª leitura de um par incoerente.
   */
  private async getJsonText(
    url: string,
    onBytes?: (n: number) => void,
    fresh = false,
  ): Promise<{ json: unknown; text: string | null }> {
    // W17 (J03): a leitura comum passa pelo cache quando a rede não ajuda (`netcache.ts`); a FRESCA é só da rede
    const f = fresh ? (this.deps.fetch ?? ((u: string) => this.win.fetch(u, { cache: 'no-store' }))) : this.gameData();
    const r = await f(url);
    if (!r.ok) throw new Error(`HTTP ${r.status} ao carregar ${url}`);
    if (onBytes) {
      const len = Number((r as { headers?: { get(k: string): string | null } }).headers?.get('content-length'));
      if (Number.isFinite(len) && len > 0) onBytes(len);
    }
    if (typeof r.text === 'function') {
      const text = await r.text();
      return { json: JSON.parse(text) as unknown, text };
    }
    return { json: await r.json(), text: null };
  }

  /**
   * `project.json` + `build.json` da MESMA publicação (W15, G4 — R1 4): com `projectSha256` no manifesto, o texto do
   * `project.json` tem de bater; senão (cache da hospedagem no meio de uma republicação: o `max-age` do GitHub Pages)
   * relê os dois SEM cache uma vez. Ainda incoerente: segue com o par relido e registra (a recuperação de versão do
   * jogo — `version-recovery` — cobre o resto). Site sem o campo: como antes.
   */
  private async loadPublishedPair(): Promise<{ pj: unknown; bj: unknown }> {
    const read = (
      fresh: boolean,
    ): Promise<[{ json: unknown; text: string | null }, { json: unknown; text: string | null }]> =>
      Promise.all([
        this.getJsonText(`${this.gameBase}project.json`, (n) => this.wireBytes.set('project.json', n), fresh),
        this.getJsonText(`${this.gameBase}build.json`, (n) => this.wireBytes.set('build.json', n), fresh),
      ]);
    const mismatch = (p: { text: string | null }, b: { json: unknown }): string | null => {
      const mv = validateBuildManifest(b.json);
      return mv.ok ? projectFileMismatch(p.text, mv.value) : null;
    };
    let [p, b] = await read(false);
    const why = mismatch(p, b);
    if (why) {
      this.note('warn', `versão: ${why} — relendo project.json e build.json sem cache`);
      [p, b] = await read(true);
      const still = mismatch(p, b);
      if (still) this.note('warn', `versão: ${still} — segue com o que a hospedagem entregou`);
    }
    return { pj: p.json, bj: b.json };
  }

  /** W17 (J03): o `fetch` dos JSON do jogo (`netcache.ts`), criado uma vez (com a Cache API do service worker). */
  private gameData(): DataFetch {
    if (!this.dataFetch) {
      const base: DataFetch = this.deps.fetch ?? ((u: string) => this.win.fetch(u, { cache: 'no-cache' }));
      const env = this.offlineEnv();
      this.dataFetch = gameDataFetch({
        fetch: base,
        caches: env?.caches ?? null,
        ...(this.deps.dataTimeoutMs !== undefined ? { timeoutMs: this.deps.dataTimeoutMs } : {}),
      });
    }
    return this.dataFetch;
  }

  /**
   * W17 (J02): sem internet e com um capítulo BAIXADO de outro build (`pinnedPair` — o download guardou a cópia do par
   * dele), o jogo abre a versão baixada: o `build.json` do cache de dados já é o da versão nova (a 1ª visita online o
   * trocou) e cita pedaços que nunca foram baixados ("Esta parte do jogo ainda não foi baixada"). Com internet, fica a
   * versão nova (o título avisa para baixar de novo — `staleNotice`).
   */
  private async usePinnedIfOffline(): Promise<void> {
    const ctx = this.offlineContext();
    if (!ctx) return;
    const pin = await pinnedPair(ctx).catch(() => null);
    if (!pin || (await this.reachable())) return;
    try {
      const project = assertValidProject(JSON.parse(pin.project) as unknown, ENGINE_ACCEPT);
      const mv = validateBuildManifest(JSON.parse(pin.build) as unknown);
      if (!mv.ok || project.id !== this.project.id) return;
      this.note('info', `sem internet: jogando a versão baixada (${pin.builtAt}) em vez da ${this.manifest.builtAt}`);
      this.project = project;
      this.manifest = mv.value;
      this.playingPinned = pin.builtAt;
    } catch (e) {
      this.note('warn', `a versão baixada não abriu: ${errorMessage(e)}`);
    }
  }

  /**
   * W17 (J02): a hospedagem responde AGORA? Um `HEAD` sem cache (o service worker não trata `HEAD`): qualquer resposta
   * = sim; falha ou `REACH_TIMEOUT_MS` sem resposta (rede que não anda) = não.
   */
  private async reachable(): Promise<boolean> {
    if (this.win.navigator?.onLine === false) return false;
    const url = `${this.gameBase}build.json`;
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    const ask = this.deps.fetch
      ? this.deps.fetch(url)
      : this.win.fetch(url, { method: 'HEAD', cache: 'no-store', ...(ac ? { signal: ac.signal } : {}) });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        ac?.abort();
        resolve(false);
      }, this.deps.reachTimeoutMs ?? REACH_TIMEOUT_MS);
    });
    try {
      return await Promise.race([ask.then(() => true as const), late]);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * W17 (J02): a linha do título sobre a versão BAIXADA — capítulo baixado de outro build ("baixe de novo para jogar sem
   * internet"; antes só aparecia dentro de Capítulos) ou o jogo aberto na versão baixada sem internet.
   */
  private async staleNotice(screen: HTMLElement): Promise<void> {
    const ctx = this.offlineContext();
    if (!ctx) return;
    let text: string | null = null;
    if (this.playingPinned) text = OFFLINE_PINNED_TEXT;
    else {
      // W18 (REG-01): o capítulo de outro build com o MESMO conteúdo vale para este (republicação sem mudança: nada a
      // avisar); o que mudou de verdade avisa — e diz a verdade sobre jogar sem internet (VER-04: sem a cópia do par,
      // o download anterior à W17 não abre). Correção final: sem capítulo baixado de outro build (só o cache), nada a
      // esperar; com ele, o aviso espera a conferência (que agora não vai à rede quando um pedaço mudou)
      const empty = { chapters: [], unpinned: [] };
      const first = await staleDownloadInfo(ctx).catch(() => empty);
      if (!first.chapters.length) return;
      await this.adoptDownloads(ctx);
      const info = await staleDownloadInfo(ctx).catch(() => empty);
      if (info.unpinned.length) text = OFFLINE_STALE_OLD_TEXT;
      else if (info.chapters.length) text = OFFLINE_STALE_TEXT;
    }
    if (!text || !screen.isConnected || screen.querySelector('.nvp-offline-stale')) return;
    screen.appendChild(
      h(this.doc, 'div', { class: 'nvp-offline-stale', attrs: { role: 'status' } }, h(this.doc, 'span', { text })),
    );
  }

  private async load(): Promise<void> {
    this.root.classList.add('nvp-root');
    if (this.params.still) this.root.classList.add('nvp-still');
    this.host = h(this.doc, 'div', { class: 'nvp-host' });
    // posição inline: o `createStage` só põe `relative` quando não há posição (e aí a altura seria 0)
    this.host.style.position = 'absolute';
    this.host.style.inset = '0';
    this.root.appendChild(this.host);
    this.ui = new UiLayer(this.root);
    const loading = this.params.still
      ? null
      : this.ui.screen('nvp-loading', h(this.doc, 'p', { class: 'nvp-text', text: 'Carregando…' }));
    // W15 (G4): o par da MESMA publicação (`projectSha256`), relido sem cache uma vez se vier misturado
    const { pj, bj } = await this.loadPublishedPair();
    // F6 (marco m1b da L02; W13 onda 1): o player joga a lógica da F6 — valida como a engine (`ENGINE_ACCEPT`)
    this.project = assertValidProject(pj, ENGINE_ACCEPT);
    const mv = validateBuildManifest(bj);
    if (!mv.ok) throw new Error(`build.json inválido: ${mv.errors[0]?.message ?? '?'}`);
    this.manifest = mv.value;
    // W17 (J02): sem internet, com um capítulo baixado de OUTRO build (uma visita online trocou o par do cache), joga a
    // versão BAIXADA inteira — o par dela e os pedaços que o download guardou
    if (!this.params.still) await this.usePinnedIfOffline();
    // R1 (F7): o resolvedor troca de versão por dentro (o jogo recebe este objeto uma vez)
    this.resolver = versionedAssetResolver(this.manifest, this.gameBase);
    // PE43 (S0 do plantão): com pacotes de mídia, as imagens do tema (telas nativas) ficam prontas antes de usar
    if (this.resolver.prepare) await this.resolver.prepare(bootAssetIds(this.project));
    // F8.05 (pedido 1, plantão da onda 2a): o tema do projeto — cores, fontes e imagens das telas nativas
    const theme = applyPlayerTheme(this.root, this.project.player.theme, {
      imageUrl: (id) => (this.manifest.images[id] ? this.resolver.imageUrl({ asset: id }) : undefined),
    });
    this.theme = theme;
    this.cleanups.push(() => {
      theme.dispose();
      if (this.theme === theme) this.theme = null;
    });
    // F6 (L04-B): os scripts do projeto pelo manifesto em uso (a versão nova publicada no meio do jogo troca os dois)
    this.scripts = new PlayerScripts({
      project: () => this.project,
      manifest: () => this.manifest,
      gameBase: this.gameBase,
      origin: this.pageOrigin(),
      ...(this.deps.importScript ? { importer: this.deps.importScript } : {}),
      ...(this.deps.scriptRetryMs !== undefined ? { retryMs: this.deps.scriptRetryMs } : {}),
      online: () => this.win.navigator?.onLine !== false,
      log: (l, m) => this.note(l, m),
      onChange: () => this.updateDev(),
    });
    this.doc.title = this.project.title;
    if (this.manifest.fontsCss && this.deps.fonts !== false)
      void installFontCss(this.doc, this.gameBase + this.manifest.fontsCss);
    this.stage = createStage(
      this.host,
      this.project,
      this.project.player.letterboxColor ? { letterboxColor: this.project.player.letterboxColor } : {},
    );
    // cursor de toque dos labirintos (G7b): ouve o runtime no `host` antes de o jogo existir
    if (!this.params.still) {
      const cursor = attachTouchCursor({ root: this.root, host: this.host, fit: () => this.lastFit });
      this.touchCursor = cursor;
      this.cleanups.push(() => {
        cursor.destroy();
        if (this.touchCursor === cursor) this.touchCursor = null;
      });
    }
    if (!this.params.still) {
      this.watchBrokenImages();
      this.watchMissedTaps();
      this.watchScriptsOnline();
      this.watchServiceWorker();
      this.watchOfflineSection();
    }
    this.fit();
    const onResize = (): void => this.fit();
    this.win.addEventListener('resize', onResize);
    this.win.visualViewport?.addEventListener('resize', onResize);
    this.cleanups.push(() => {
      this.win.removeEventListener('resize', onResize);
      this.win.visualViewport?.removeEventListener('resize', onResize);
    });
    let backend: KeyValueBackend;
    if (this.deps.backend) backend = this.deps.backend;
    else if (this.params.still) backend = createMemoryBackend();
    else {
      try {
        backend = createIndexedDbBackend();
        await backend.keys('novelo:'); // abre já (navegação privada pode recusar)
      } catch (e) {
        this.note('warn', `saves só nesta sessão (IndexedDB indisponível: ${String(e)})`);
        backend = createMemoryBackend();
      }
    }
    this.storage = createSaveStore(this.project.id, backend, { log: (l, m) => this.note(l, m) });
    this.profile = await this.storage.profile();
    // F8.07 (pedido 3, plantão da 2b): o padrão das opções do jogo no perfil — `flag(id)` certo desde o 1º slide
    if (seedGameOptions(this.project.player, this.profile)) this.persistProfile();
    // F8.07 (pedido 1, plantão da 2b): "Alto contraste" troca a paleta das telas nativas (agora e a cada mudança)
    if (this.theme) {
      const theme = this.theme;
      this.cleanups.push(
        bindHighContrast(
          this.doc,
          () => this.profile.prefs,
          theme,
          () => this.project.player.theme,
        ),
      );
    }
    this.audio = createAudioEngine({
      ...(this.deps.audioContext ? { context: this.deps.audioContext } : {}),
      log: (l, m) => this.note(l === 'warn' ? 'warn' : 'debug', m),
    });
    this.applyVolumes();
    const source = createVersionedSlideSource(this.gameBase, this.project, {
      manifest: this.manifest,
      // W17 (J03): os pedaços e as tabelas pelo cache quando a rede não ajuda; a releitura da versão, só da rede
      fetch: this.gameData(),
      fetchFresh: this.deps.fetch ?? ((u: string) => this.win.fetch(u, { cache: 'no-store' })),
    });
    this.slideSource = source;
    const modules = this.deps.modules ?? this.builtinModules();
    this.moduleIds = new Set(modules.map((m) => m.id));
    if (!this.params.still) this.vn = this.createVn();
    const textScale = this.vn?.textScale() ?? 1;
    this.game = createGame({
      project: this.project,
      slides: source,
      stage: this.stage,
      assets: this.resolver,
      storage: this.storage,
      audio: this.audio,
      profile: this.profile,
      devMode: this.params.dev,
      ...(this.params.seed ? { seed: this.params.seed } : {}),
      modules,
      // F6 (L04-B): os minigames e o "Executar macro" dos scripts do projeto (`scripts.ts`)
      scripts: this.scripts.loader,
      // F8 (S1, gancho): o que o hospedeiro sabe fazer (`core/menu.ts#menuEffect`)
      host: this.gameHost,
      ...(this.deps.scheduler ? { scheduler: this.deps.scheduler } : {}),
      ...(this.deps.skipTransitions ? { skipTransitions: true } : {}),
      attachInput: !this.params.still,
      preloadImages: (s) => this.preloadImages(s),
      // F5 (P02): "pular só o lido" e o tamanho do texto da fala (`vn.ts`)
      ...(this.vn ? { canSkip: (id: string, info: SkipInfo) => this.vn?.canSkip(id, info) ?? true } : {}),
      ...(textScale !== 1 ? { textScale } : {}),
      ui: {
        message: (text, style, ms, signal) => {
          if (style === 'modal') return this.ui.modal(text, signal);
          // PE44: a falha de rede da navigação já tem o aviso próprio (uma vez por queda), não um toast por toque
          if (this.netFailToast && /próximo slide/.test(text)) return Promise.resolve();
          this.ui.toast(text, ms);
          return Promise.resolve();
        },
        prompt: (req, signal) => this.ui.prompt(req, signal),
        challenge: (card, signal) => this.challengeCard(card, signal),
        // depois da F8 (PE31): a confirmação nativa do `confirm` de `menu`/`newGame` (`confirm.ts`)
        confirm: (req, signal) => gameConfirm(this.ui, req, this.project.locale, signal),
        controls: (spec, press, opts) => this.setModuleControls(spec, press, opts),
      },
    });
    this.game.on((e) => this.onGameEvent(e));
    // F8.15 (pedido 1, plantão da 2b): avisos de conteúdo 1× por capítulo, com o jogo SEGURO enquanto a caixa está aberta
    const warnings = (this.contentWarnings = attachContentWarnings({
      doc: this.doc,
      game: () => this.game,
      layer: this.ui.el,
      project: () => this.project,
      profile: () => this.profile,
      persistProfile: () => this.persistProfile(),
      note: (l, m) => this.note(l, m),
    }));
    this.cleanups.push(() => warnings.dispose());
    this.game.on((e) => warnings.onGameEvent(e));
    // R1 (F7): versão nova publicada no meio do jogo — relê e continua (`version/`)
    this.version = attachVersionToApp(source, this.game, this.resolver, this.ui, this.gameBase, this.cleanups);
    this.version.listen(
      (l, m) => this.note(l, m),
      (p, m) => {
        this.project = p;
        this.manifest = m;
        this.theme?.update(p.player.theme);
      },
    );
    loading?.close();
    if (this.params.still) {
      this.screen = 'still';
      await this.game.still(this.params.still, this.params.mode);
      this.resolveReady();
      return;
    }
    // F8.06 (pedido 1, plantão da onda 2a): F5/F9, miniatura do slot e histórico reconstruído ao carregar
    const saves = attachSaves({
      doc: this.doc,
      project: this.project,
      game: () => this.game,
      storage: this.storage,
      loadSave: async (save) => {
        this.nativePause?.close();
        this.nativePause = null;
        await this.startGame({ save });
      },
      thumbUrl: (a) => thumbUrl(this.manifest, this.gameBase, a),
      resolved: (id) => source.resolved(id),
      backlog: () => this.vn?.backlog ?? null,
      toast: (t) => this.ui.toast(t),
      canQuick: () => this.screen === 'game' && !!this.game && !this.game.paused && !this.subScreen,
    });
    this.saves = saves;
    this.cleanups.push(() => {
      saves.dispose();
      if (this.saves === saves) this.saves = null;
    });
    this.installSystemHandlers();
    // campo de texto do slide no celular: folha no topo, acima do teclado virtual (achado 6)
    this.textSheet = attachTextSheet({ root: this.root, host: this.host, enabled: () => this.isTouch() });
    this.showTapToPlay();
    this.resolveReady();
  }

  /**
   * Imagens do slide SEM internet (W7, aceitação dos jogos — capítulo não baixado): o pedaço JSON já tinha vindo,
   * as imagens não — o slide aparecia branco, com ícones de imagem quebrada, sem aviso, e continuava assim depois
   * que a rede voltava (só o slide seguinte se recuperava). Agora: a falha de uma imagem do palco com
   * `navigator.onLine === false` mostra UMA vez o aviso `OFFLINE_IMAGES_TEXT` (de novo só depois de a rede voltar e
   * cair outra vez), e no evento `online` as imagens que falharam e ainda estão na tela são pedidas de novo.
   */
  private watchBrokenImages(): void {
    const broken = new Set<Element>();
    let warned = false;
    const onError = (e: Event): void => {
      const t = e.target as Element | null;
      if (!t || (t.localName !== 'img' && t.localName !== 'image')) return;
      broken.add(t);
      if (this.win.navigator?.onLine === false && !warned) {
        warned = true;
        this.note('info', 'imagens do slide não carregaram (sem internet)');
        this.ui.toast(OFFLINE_IMAGES_TEXT, 6000);
      }
    };
    const onOnline = (): void => {
      warned = false;
      const again = [...broken];
      broken.clear();
      let n = 0;
      for (const el of again) {
        if (!el.isConnected) continue;
        // a mesma URL de novo: tirar e pôr o atributo pede outra vez (a falha não fica no cache)
        for (const attr of el.localName === 'img' ? ['src'] : ['href', 'xlink:href']) {
          const v = el.getAttribute(attr);
          if (v === null) continue;
          el.removeAttribute(attr);
          el.setAttribute(attr, v);
          n++;
        }
      }
      if (n) this.note('info', `a internet voltou: ${n} imagem(ns) do slide pedida(s) de novo`);
    };
    this.host.addEventListener('error', onError, true);
    this.win.addEventListener('online', onOnline);
    this.cleanups.push(() => {
      this.host.removeEventListener('error', onError, true);
      this.win.removeEventListener('online', onOnline);
    });
  }

  /** Na volta da internet, o runtime esquece os scripts do projeto que falharam (`forgetFailedScripts`). */
  private watchScriptsOnline(): void {
    const onOnline = (): void => this.forgetFailedScripts('a internet voltou');
    this.win.addEventListener('online', onOnline);
    this.cleanups.push(() => this.win.removeEventListener('online', onOnline));
  }

  /**
   * Script do projeto que não carregou (sem internet, queda de rede — F6, L04-B): o RUNTIME guarda a falha (1 carga
   * por módulo — o minigame vira o cartão até `Game.reloadScripts`). A cada troca de slide (e na volta da internet, na
   * volta ao título e depois do "Baixar capítulo"), os que falharam são esquecidos no runtime: o próximo slide que usar
   * um deles importa de novo (`&r=<n>`). Fica de fora só o minigame/desafio do slide NA TELA (`Slide.module`/
   * `challenge.module` — a regra do `reloadScripts`: esquecê-lo reentraria o slide, com o cartão na mão do jogador);
   * ele é esquecido na troca seguinte. Cada falha é esquecida uma vez (`PlayerScripts.takeStale`). W16: o próprio
   * runtime esquece a falha na ENTRADA de cada slide novo (antes de resolver o módulo dele — o evento `slide`, que
   * dispara isto, vem depois): o 2º de dois slides seguidos com o mesmo minigame também tenta de novo.
   */
  private forgetFailedScripts(why: string): void {
    const g = this.game;
    const s = this.scripts;
    if (!g || !s) return;
    const slide = g.slide;
    const keep = new Set<string>();
    if (slide?.module) keep.add(slide.module.module);
    if (slide?.challenge?.module !== undefined) keep.add(slide.challenge.module);
    const ids = s.takeStale(keep);
    if (!ids.length) return;
    this.note('info', `${why}: os scripts ${ids.join(', ')} serão pedidos de novo quando um slide os usar`);
    void g.reloadScripts(ids).catch((e: unknown) => this.note('warn', `recarga dos scripts: ${errorMessage(e)}`));
  }

  /**
   * Toque/clique que não acerta NADA num slide que só avança pelos botões dele (W7, aceitação dos jogos — o JANTAR
   * 214 só avança pelo ▶, patch da G8, pergunta 8 do PLANO_F2): depois de 213 slides avançando com toque em qualquer
   * lugar, o amigo achava que tinha travado. Agora os poucos alvos de clique VISÍVEIS do slide (até
   * `MISS_PULSE_MAX_TARGETS`) PULSAM uma vez (`.nvp-pulse`, CSS) — "é aqui". Só em slide sem "tocar em qualquer
   * lugar", sem labirinto (`startZone`), sem minigame e sem objeto de hover; nada muda no jogo.
   */
  private watchMissedTaps(): void {
    /** Dedos/botões descidos no palco agora (um toque com outro dedo junto não conta). */
    const downs = new Map<number, { x: number; y: number; alone: boolean }>();
    const onDown = (e: Event): void => {
      const pe = e as PointerEvent;
      for (const d of downs.values()) d.alone = false;
      downs.set(pe.pointerId, { x: pe.clientX, y: pe.clientY, alone: downs.size === 0 });
    };
    const onUp = (e: Event): void => {
      const pe = e as PointerEvent;
      const d = downs.get(pe.pointerId);
      downs.delete(pe.pointerId);
      if (!d?.alone || Math.hypot(pe.clientX - d.x, pe.clientY - d.y) > MISS_TAP_SLOP_PX) return;
      if ((pe.target as Element | null)?.closest?.('[data-nv-ui], .nv-input')) return;
      this.lastStageTapAt = performance.now();
      this.pulseIfMissed(pe.clientX, pe.clientY, pe.pointerType !== 'mouse');
    };
    const onCancel = (e: Event): void => void downs.delete((e as PointerEvent).pointerId);
    this.host.addEventListener('pointerdown', onDown);
    this.host.addEventListener('pointerup', onUp);
    this.host.addEventListener('pointercancel', onCancel);
    this.cleanups.push(() => {
      this.host.removeEventListener('pointerdown', onDown);
      this.host.removeEventListener('pointerup', onUp);
      this.host.removeEventListener('pointercancel', onCancel);
    });
  }

  private pulseIfMissed(clientX: number, clientY: number, touch: boolean): void {
    const g = this.game;
    if (!g || g.paused || this.screen !== 'game' || this.subScreen) return;
    const view = g.view;
    const slide = g.slide;
    if (!view || !slide || view.slide.id !== slide.id) return;
    if (slide.advance.tapAnywhere || slide.advance.onClick || slide.touch?.startZone || slide.module || slide.challenge)
      return;
    if (slide.timeline?.interactive?.length || slide.choices) return;
    const fit = this.lastFit;
    if (!fit) return;
    const p = this.stage.toStage(clientX, clientY);
    const minTargetPt = touch
      ? (Number.parseFloat(this.win.getComputedStyle?.(this.root).getPropertyValue('--vnbobo-touch-min') ?? '') || 44) /
        (fit.scale || 1)
      : 0;
    if (view.hitTest(p.x, p.y, { interaction: 'click', touch, minTargetPt })) return;
    this.pulseTargets(view, false);
  }

  /**
   * W19 (REG3-02): o toque no palco de uma fala cujo "Só deixar avançar quando…" está FALSO (o runtime já esconde o ▶ —
   * `GameEvent 'trigger'`, `kind: 'advance'`, logo depois do toque) também é um toque que "não acertou nada": os poucos
   * botões visíveis do slide pulsam — "é aqui" — em vez de nada acontecer. Num slide de fala só os objetos `ui` recebem
   * o toque, então só eles pulsam. O aviso que não veio de um toque (o tempo do Avançar acabou) não pulsa nada.
   */
  private pulseIfHeld(e: Extract<GameEvent, { type: 'trigger' }>): void {
    if (e.kind !== 'advance' || e.fired || performance.now() - this.lastStageTapAt > HELD_TAP_WINDOW_MS) return;
    this.lastStageTapAt = Number.NEGATIVE_INFINITY;
    const g = this.game;
    if (!g || g.paused || this.screen !== 'game' || this.subScreen) return;
    const view = g.view;
    const slide = g.slide;
    if (!view || !slide || view.slide.id !== slide.id || slide.id !== e.ownerId) return;
    if (slide.touch?.startZone || slide.module || slide.challenge || slide.choices) return;
    this.pulseTargets(view, slide.advance.tapAnywhere === true);
  }

  /** Pulsa os poucos alvos de clique VISÍVEIS do slide (até `MISS_PULSE_MAX_TARGETS`); `uiOnly` = só os `ui`. */
  private pulseTargets(view: SlideView, uiOnly: boolean): void {
    const targets: HTMLElement[] = [];
    for (const hnd of view.objects.values()) {
      const o = hnd.object;
      if (o.on?.hover?.length) return; // slide de hover: o toque fora tem outro sentido
      if (!o.on?.click?.some((a) => a.do !== 'unsupported') || !shownNow(hnd.el)) continue;
      if (uiOnly && !o.ui) continue;
      targets.push(hnd.el);
    }
    if (!targets.length || targets.length > MISS_PULSE_MAX_TARGETS) return;
    for (const el of targets) {
      el.classList.remove('nvp-pulse');
      void el.offsetWidth; // recomeça a animação num 2º toque seguido
      el.classList.add('nvp-pulse');
      setTimeout(() => el.classList.remove('nvp-pulse'), MISS_PULSE_MS);
    }
    this.missPulses++;
  }

  /**
   * A camada de visual novel (F5, P02 — `vn.ts`) ligada a este app: o jogo, as telas, os botões flutuantes (o menu
   * rápido fica junto do ❚❚) e as preferências do perfil.
   */
  private createVn(): VnLayer {
    return new VnLayer({
      root: this.root,
      stage: this.stage,
      project: this.project,
      ui: this.ui,
      game: () => this.game,
      prefs: () => this.profile.prefs,
      persistProfile: () => this.persistProfile(),
      // depois da F8 (PE36): no título desenhado o menu rápido (≡) não aparece — o título não é lugar de ler
      inGame: () => this.screen === 'game' && !onTitleSlide(this.project, this.game),
      overlayOpen: () =>
        this.subScreen !== null ||
        this.nativePause !== null ||
        this.textSheet?.open === true ||
        this.ui.pendingDialogs > 0,
      portrait: () => this.portrait?.matches === true,
      // PE45: com a pausa desenhada aberta, nada de modo leitura (em pé, o "Gire o celular" de sempre)
      pauseOverlay: () => this.pauseOverlayOpen,
      floatingGeometry: () => this.floatingGeometry(),
      pauseSpot: () => (this.pauseBtn ? this.pauseSpotNow : null),
      scale: () => this.lastFit?.scale ?? 1,
      refit: () => this.fit(),
      armHistory: () => this.armHistory(),
      toast: (t) => this.ui.toast(t),
      note: (l, m) => this.note(l, m),
    });
  }

  /** Aparelho de toque (controles na tela, folha de texto): `pointer: coarse` ou um toque já visto. */
  private isTouch(): boolean {
    if (this.deps.touch) return this.deps.touch();
    return this.seenTouch || this.win.matchMedia?.('(pointer: coarse)').matches === true;
  }

  private fail(e: unknown): void {
    this.screen = 'error';
    const msg = e instanceof Error ? e.message : String(e);
    this.note('error', msg);
    this.root.querySelectorAll('.nvp-screen').forEach((n) => n.remove());
    const box = h(
      this.doc,
      'div',
      { class: 'nvp-screen nvp-error-screen', attrs: { role: 'alert' } },
      h(
        this.doc,
        'div',
        { class: 'nvp-panel' },
        h(this.doc, 'p', { class: 'nvp-text', text: 'Não foi possível abrir o jogo.' }),
        h(this.doc, 'p', { class: 'nvp-small', text: msg }),
        // tela cheia/PWA instalado não têm o botão de recarregar do navegador
        h(
          this.doc,
          'div',
          { class: 'nvp-row' },
          button(this.doc, {
            label: 'Tentar de novo',
            primary: true,
            id: 'reload',
            onClick: () => this.win.location.reload(),
          }),
        ),
      ),
    );
    this.root.appendChild(box);
  }

  /**
   * Módulos de minigame da engine (`@vnbobo/modules`) para as declarações `builtin:` do projeto: só os
   * PRONTOS; com `?dev=1&modules=…`, também os em teste (F2b — `docs/PLANO_F2.md` §1). Os não registrados
   * viram o cartão "Vencer / Perder / Pular" (modo história, DECISOES #5).
   */
  private builtinModules(): GameModule[] {
    const include = this.params.dev ? parseModuleInclude(this.params.modules) : undefined;
    return modulesForProject(this.project, {
      ...(include !== undefined ? { include } : {}),
      log: (m) => this.note('info', m),
    });
  }

  private note(level: 'debug' | 'info' | 'warn' | 'error', message: string): void {
    if (level === 'warn' || level === 'error') {
      this.errorsList.push(`${level}: ${message}`);
      if (this.errorsList.length > 500) this.errorsList.splice(0, this.errorsList.length - 500);
      (level === 'error' ? console.error : console.warn)(`[vnbobo] ${message}`);
    } else if (this.params.dev) console.info(`[vnbobo] ${message}`);
  }

  private requireGame(): Game {
    if (!this.game) throw new Error('jogo ainda não carregou');
    return this.game;
  }

  private fit(): void {
    if (!this.stage) return;
    const fit = this.stage.fit(
      this.host.clientWidth || this.win.innerWidth,
      this.host.clientHeight || this.win.innerHeight,
    );
    this.lastFit = fit;
    // botão de pausa na faixa lateral quando houver espaço (não tapa o slide)
    this.root.style.setProperty('--nvp-side', `${Math.max(0, fit.offsetX)}px`);
    this.touchCursor?.refresh();
    this.placeTouchControls();
    this.placePauseButton();
    if (this.pauseFloat) this.placeFloating(this.pauseFloat);
    // F5 (P02): modo leitura em retrato e o menu rápido junto do ❚❚
    this.vn?.resized();
  }

  private applyVolumes(): void {
    const v = this.profile.prefs.volume ?? {};
    this.audio.setMasterVolume(v.master ?? 1);
    this.audio.setChannelVolume('music', v.music ?? 1);
    this.audio.setChannelVolume('sfx', v.sfx ?? 1);
  }

  /** Origem da página (o script do projeto precisa ser dela — `scripts.ts`); `undefined` sem `location`. */
  private pageOrigin(): string | undefined {
    try {
      return this.win.location?.origin;
    } catch {
      return undefined;
    }
  }

  private preloadImages(slide: Slide): { url: string; w: number; h: number }[] {
    // F6 (L04-B): o script do minigame/"Executar macro" do slide vem junto com o pedaço dele
    this.scripts?.preloadSlide(slide);
    const out: { url: string; w: number; h: number }[] = [];
    const seen = new Set<string>();
    for (const ref of collectImageRefs(slide)) {
      const built = this.manifest.images[imageVariantKey(ref)] ?? this.manifest.images[ref.asset];
      const asset = this.project.assets[ref.asset];
      const url = this.resolver.imageUrl(ref);
      if (seen.has(url)) continue;
      seen.add(url);
      out.push({ url, w: built?.w ?? asset?.w ?? 960, h: built?.h ?? asset?.h ?? 540 });
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Sistema (Voltar do Android, segundo plano, orientação)
  // -------------------------------------------------------------------------

  /**
   * Voltar do Android = `popstate` de uma entrada-SENTINELA (`{ novelo: true }` — W19: a chave antiga FICA, a entrada
   * já está no histórico das abas abertas antes do rename) que o player põe
   * no histórico enquanto há para onde voltar DENTRO do app (jogo, capítulos, slots/configurações
   * abertos do título). Quando o evento chega, a sentinela JÁ foi consumida; a regra é sempre
   * recolocá-la quando a tela seguinte ainda tiver para onde voltar (`armHistory` olha o
   * `history.state` de verdade, não uma flag que pode mentir):
   * - jogo: fecha a tela de slots/configurações aberta (volta para a pausa ou o jogo, como o
   *   "Voltar" dela); senão abre/fecha a pausa — nunca sai do jogo;
   * - capítulos → título; slots/configurações abertos do título → título;
   * - título (raiz): o próximo Voltar sai do app (convenção do Android); avisa com um toast.
   */
  private installSystemHandlers(): void {
    const onPop = (): void => {
      switch (this.screen) {
        case 'game':
          if (!this.game) return;
          // W18 (celular-04): a caixa do slide aberta (texto/senha, mensagem) fecha como o Cancelar dela — antes a pausa
          // abria POR CIMA dela e, ao Continuar, o campo ficava sem foco (o teclado não voltava)
          if (!this.game.paused && !this.subScreen && this.ui.back()) {
            this.armHistory();
            return;
          }
          // PE31 (correção final): a confirmação do jogo aberta (pausa desenhada, jogo PAUSADO) — o Voltar é o "Não":
          // fecha só a pergunta e a pausa continua aberta no mesmo slide (antes caía no `resume()` abaixo)
          if (this.ui.el.querySelector('.nvp-game-confirm') && this.ui.back()) {
            this.armHistory();
            return;
          }
          // F5 (P02): a lupa, o histórico e o menu rápido aberto fecham antes (nunca sai do jogo)
          if (this.vn?.back()) {
            this.armHistory();
            return;
          }
          if (this.subScreen) this.subScreen.back();
          else if (this.game.paused) this.game.resume();
          else if (onTitleSlide(this.project, this.game)) {
            // PE36 (correção final): o título desenhado é a raiz — sem pausa; o próximo Voltar sai do app (como a
            // tela de título nativa: a sentinela NÃO é recolocada)
            this.ui.toast('Aperte Voltar de novo para sair');
            return;
          } else this.game.pause();
          this.armHistory();
          return;
        case 'chapters':
          // W18 (celular-02): o mesmo do botão Voltar da tela — cancela o download em andamento
          this.leaveChapters();
          return;
        case 'title':
          if (this.subScreen) this.subScreen.back();
          else this.ui.toast('Aperte Voltar de novo para sair');
          return;
        default:
          return;
      }
    };
    const onVisibility = (): void => {
      if (this.doc.visibilityState === 'hidden' && this.game) {
        // PE36 (correção final): no título desenhado não há pausa — ao voltar, o título segue como estava
        if (this.screen === 'game' && !this.game.paused && !onTitleSlide(this.project, this.game)) this.game.pause();
        void this.game.flush();
      }
    };
    this.portrait = this.win.matchMedia?.('(orientation: portrait) and (pointer: coarse)') ?? null;
    const portrait = this.portrait;
    const onOrientation = (): void => {
      this.pauseIfPortrait();
      this.fit();
    };
    // aparelho híbrido (tela de toque sem `pointer: coarse`): o 1º toque de verdade liga os controles
    const onPointer = (e: Event): void => {
      const type = (e as PointerEvent).pointerType;
      // G7b: o ❚❚ de um minigame some/volta conforme o ponteiro em uso (mouse × toque/caneta)
      const mouse = type === 'mouse';
      if (this.pointerIsMouse !== mouse) {
        this.pointerIsMouse = mouse;
        this.updatePauseButton();
      }
      if (type !== 'touch' || this.seenTouch) return;
      this.seenTouch = true;
      this.renderTouchButtons();
    };
    const onFullscreen = (): void => this.syncFullscreenButtons();
    this.win.addEventListener('popstate', onPop);
    this.doc.addEventListener('visibilitychange', onVisibility);
    this.win.addEventListener('pointerdown', onPointer, true);
    this.win.addEventListener('pointermove', onPointer, true);
    this.doc.addEventListener('fullscreenchange', onFullscreen);
    portrait?.addEventListener?.('change', onOrientation);
    if (this.project.player.orientation === 'landscape') this.root.classList.add('nvp-landscape');
    this.cleanups.push(() => {
      this.win.removeEventListener('popstate', onPop);
      this.doc.removeEventListener('visibilitychange', onVisibility);
      this.win.removeEventListener('pointerdown', onPointer, true);
      this.win.removeEventListener('pointermove', onPointer, true);
      this.doc.removeEventListener('fullscreenchange', onFullscreen);
      portrait?.removeEventListener?.('change', onOrientation);
    });
  }

  /** Põe a sentinela no topo do histórico, se ela ainda não estiver lá. */
  private armHistory(): void {
    try {
      const state = this.win.history.state as { novelo?: boolean } | null;
      if (state?.novelo === true) return;
      this.win.history.pushState({ novelo: true }, '');
    } catch {
      // sem histórico (iframe sandbox)
    }
  }

  /**
   * Jogo em paisagem obrigatória com o aparelho em retrato (o aviso "Gire o celular" cobre a
   * tela): o jogo fica PAUSADO — ao mudar a orientação, ao começar já em retrato (tela cheia ou
   * trava de orientação recusadas, navegador embutido de app), a cada slide novo e se a pausa
   * fechar (Voltar do Android) ainda em retrato.
   */
  private pauseIfPortrait(): void {
    const game = this.game;
    if (
      this.project.player.orientation === 'landscape' &&
      this.portrait?.matches &&
      this.screen === 'game' &&
      game &&
      !game.paused &&
      !game.halted &&
      // PE36 (correção final): no título desenhado não há pausa (o aviso "Gire o celular" cobre a tela sozinho)
      !onTitleSlide(this.project, game) &&
      // F5 (P02): slide de fala em pé = modo leitura (palco em cima, fala embaixo), sem girar
      !this.vn?.reading.wanted()
    )
      game.pause();
  }

  // -------------------------------------------------------------------------
  // Telas
  // -------------------------------------------------------------------------

  private setScreen(s: Screen): void {
    this.screen = s;
    this.root.classList.toggle('nvp-ingame', s === 'game');
    this.updatePauseButton();
    if (s !== 'game') {
      this.textSheet?.cancel();
      this.dropTouchControls();
      this.setPausedClass(false);
    }
    this.syncFullscreenButtons();
    this.vn?.layout();
  }

  private showTapToPlay(): void {
    this.setScreen('tap');
    const s = this.ui.screen(
      'nvp-tap',
      h(this.doc, 'h1', { class: 'nvp-title', text: this.project.title }),
      button(this.doc, {
        label: 'Toque para jogar',
        primary: true,
        id: 'tap-to-play',
        onClick: () => void this.tapToPlay(s.close),
      }),
    );
    // tocar em qualquer lugar da tela também serve
    s.el.addEventListener('click', () => void this.tapToPlay(s.close), { once: true });
  }

  private tapping = false;
  /** Gesto do usuário: destrava o áudio, tela cheia/paisagem no Android, segue para o título. */
  private async tapToPlay(close?: () => void): Promise<void> {
    if (this.tapping || this.screen !== 'tap') return;
    this.tapping = true;
    (close ?? (() => this.clearScreens()))();
    this.clearScreens();
    const unlocked = this.audio.unlock();
    this.enterFullscreen();
    await unlocked.catch(() => undefined);
    this.tapping = false;
    if (this.params.slide) await this.startGame({ slide: this.params.slide });
    else await this.showTitle();
  }

  private enterFullscreen(): void {
    const coarse = this.win.matchMedia?.('(pointer: coarse)').matches;
    if (!coarse) return;
    void this.requestFullscreen();
  }

  // -------------------------------------------------------------------------
  // Tela cheia (DECISOES #16: botão no título e na pausa, onde houver a Fullscreen API)
  // -------------------------------------------------------------------------

  /** A Fullscreen API existe e está liberada (no iPhone não há: o botão some). */
  private fullscreenSupported(): boolean {
    const el = this.doc.documentElement as HTMLElement & { requestFullscreen?: unknown };
    return this.doc.fullscreenEnabled === true && typeof el.requestFullscreen === 'function';
  }

  private isFullscreen(): boolean {
    return !!this.doc.fullscreenElement;
  }

  private async requestFullscreen(): Promise<void> {
    try {
      const el = this.doc.documentElement as HTMLElement & { requestFullscreen?: (o?: object) => Promise<void> };
      await el.requestFullscreen?.({ navigationUI: 'hide' });
      const o = this.win.screen?.orientation as
        (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
      if (this.project.player.orientation === 'landscape') void o?.lock?.('landscape').catch(() => undefined);
    } catch {
      // recusada (sem gesto, política do navegador): segue em janela
    }
  }

  private async toggleFullscreen(): Promise<void> {
    if (this.isFullscreen()) {
      try {
        await this.doc.exitFullscreen?.();
      } catch {
        // já saiu
      }
    } else await this.requestFullscreen();
    this.syncFullscreenButtons();
  }

  private fullscreenLabel(): string {
    return this.isFullscreen() ? 'Sair da tela cheia' : 'Tela cheia';
  }

  /** Botão de tela cheia (ícone) para cantos de tela; some sem a API. */
  private fullscreenButton(id: string): HTMLButtonElement | null {
    if (!this.fullscreenSupported()) return null;
    const b = button(this.doc, { label: '⛶', id, onClick: () => void this.toggleFullscreen() });
    b.classList.add('nvp-fsbtn');
    b.setAttribute('aria-label', this.fullscreenLabel());
    b.title = this.fullscreenLabel();
    return b;
  }

  /**
   * Atualiza rótulos dos botões de tela cheia e os botões FLUTUANTES da pausa sobreposta. A pausa do SUB
   * é um slide do capítulo, sem lista de botões do player e sem Configurações (salvar, cartas, loja,
   * sair, continuar): ⚙ Configurações ("Pular minigames", opções dos minigames, volumes… sem voltar ao
   * título — nota 7 da G3) e ⛶ tela cheia ficam EMPILHADOS num canto livre dela. Somem com uma tela do
   * player aberta por cima (slots, configurações) e voltam quando ela fecha.
   */
  private syncFullscreenButtons(): void {
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.nvp-fsbtn')) {
      b.setAttribute('aria-label', this.fullscreenLabel());
      b.title = this.fullscreenLabel();
    }
    // pausa SOBREPOSTA já montada (a visão atual é a do `pauseSlide`, não a do slide de baixo)
    const g = this.game;
    const overlayPause =
      this.screen === 'game' &&
      this.pauseOpen &&
      !this.nativePause &&
      !this.subScreen &&
      !!g?.paused &&
      !!g.view &&
      g.view.slide.id !== g.slide?.id;
    if (overlayPause && !this.pauseFloat) {
      const bar = h(this.doc, 'div', { class: 'nvp-floatbar' });
      const settings = button(this.doc, {
        label: '⚙︎',
        id: 'settings-overlay',
        onClick: () => this.showSettings(() => undefined),
      });
      settings.setAttribute('aria-label', 'Configurações');
      settings.title = 'Configurações';
      bar.appendChild(settings);
      const fs = this.fullscreenButton('fullscreen-overlay');
      if (fs) bar.appendChild(fs);
      this.root.appendChild(bar);
      this.pauseFloat = bar;
      this.placeFloating(bar);
      // a loja/o deck mudam o slide da pausa (cartas, setas): confere de novo o canto enquanto ela está aberta
      this.floatTimer = setInterval(() => {
        if (this.pauseFloat === bar) this.placeFloating(bar);
      }, FLOAT_RECHECK_MS);
    } else if (!overlayPause && this.pauseFloat) {
      this.pauseFloat.remove();
      this.pauseFloat = null;
      if (this.floatTimer) clearInterval(this.floatTimer);
      this.floatTimer = null;
    }
  }

  /** Chama `fn` quando a sobreposição de pausa estiver montada (ou a pausa fechar; teto 3 s). */
  private whenOverlayMounted(fn: () => void): void {
    const t0 = Date.now();
    const check = (): void => {
      const g = this.game;
      if (!g?.paused || this.screen !== 'game') return;
      if ((g.view && g.view.slide.id !== g.slide?.id) || Date.now() - t0 > 3000) {
        fn();
        return;
      }
      setTimeout(check, 30);
    };
    check();
  }

  /** O título nativo (`title/title.ts` — F8, S1). */
  private showTitle(): Promise<void> {
    return showTitle(this.shell);
  }

  /**
   * W17 (J06): o service worker passou a controlar a página DEPOIS de o título ser desenhado (1ª visita: ele instala e
   * assume — `clientsClaim`): o título ganha "Capítulos" (o "Baixar capítulo" só vale com ele) sem precisar recarregar.
   * Antes, num jogo de 1 capítulo (JANTAR, Salve), o botão só aparecia ao voltar ao título ou recarregar.
   */
  private watchServiceWorker(): void {
    const sw = (this.win.navigator as Navigator | undefined)?.serviceWorker;
    if (!sw || typeof sw.addEventListener !== 'function') return;
    const onControl = (): void => {
      if (this.screen !== 'title' || this.subScreen) return;
      if (this.root.querySelector('[data-nv-action="chapters"]')) return;
      if (this.storyChapters().length > 0 && this.offlineContext()) void this.showTitle();
    };
    sw.addEventListener('controllerchange', onControl);
    this.cleanups.push(() => sw.removeEventListener('controllerchange', onControl));
  }

  /**
   * PE44: as URLs que a 1ª visita aquece SEMPRE pelo service worker (`sw-warm.ts#warmFirstVisit`, chamado pelo
   * `main.ts`): o par `project.json`/`build.json` com a MESMA URL do boot, o `fonts.css` do manifesto e as imagens do
   * 1º slide do Novo jogo (`project.start`) — o pedaço dele é lido AGORA pela fonte de slides (com o service worker
   * já controlando, a resposta fica no cache; se o título já o tinha lido, a entrada de recurso o traz). Quem só abriu o
   * título continua jogando o começo sem rede.
   */
  async bootUrls(): Promise<{ gameBase: string; urls: string[] }> {
    const urls = [`${this.gameBase}project.json`, `${this.gameBase}build.json`];
    if (this.manifest.fontsCss) urls.push(this.gameBase + this.manifest.fontsCss);
    const source = this.slideSource;
    if (source && !this.params.still) {
      try {
        const id = this.project.start;
        const slide = source.resolved ? (await source.resolved(id)).slide : await source.get(id);
        // PE43 (pacotes de mídia): o `prepare` busca os pacotes do slide (agora pelo SW) ANTES de pedir as URLs — as dos
        // agrupados viram `blob:` (o aquecimento as ignora); as soltas entram
        if (this.resolver.prepare) await this.resolver.prepare(collectAssetIds(slide));
        for (const img of this.preloadImages(slide)) urls.push(img.url);
      } catch (e) {
        this.note('debug', `aquecimento: o 1º slide não foi lido (${errorMessage(e)})`);
      }
    }
    return { gameBase: this.gameBase, urls };
  }

  /** PE44: a rede voltou — o próximo "sem conexão" avisa de novo. */
  private watchOfflineSection(): void {
    const onOnline = (): void => this.offlineSection.online();
    this.win.addEventListener('online', onOnline);
    this.cleanups.push(() => this.win.removeEventListener('online', onOnline));
  }

  /**
   * Service worker novo esperando (`main.ts`): o título mostra "Atualizar" (recarrega com a versão
   * nova). No jogo não interrompe nada: a oferta aparece quando o jogador voltar ao título.
   */
  offerUpdate(apply: () => void): void {
    this.updateOffer = apply;
    this.version?.offerUpdate(apply); // R1 (F7): também no jogo, fora de slide de fala
    if (this.screen === 'title' && !this.subScreen && !this.root.querySelector('.nvp-update')) void this.showTitle();
  }

  /** Rótulo de um save para o jogador (W7 — `ui.ts#saveLabel`: "Episódio 1 · Ch 1 - Parte 2"). */
  private saveLabel(s: { slideId: string; label?: string; chapterId?: string }): string {
    return saveLabel(this.project, s);
  }

  private storyChapters(): Chapter[] {
    return this.project.chapters.filter((c) => (c.kind ?? 'story') !== 'launcher');
  }

  /** A tela de capítulos (`chapters/chapters.ts` — F8, S1). */
  private showChapters(): Promise<void> {
    return showChapters(this.shell);
  }

  /**
   * Sai de Capítulos para o título — o botão Voltar da tela e (W18, celular-02) o Voltar do Android: o download em
   * andamento é CANCELADO ("Download cancelado"). Antes o Voltar do Android saía sem cancelar e o download de 51 MB
   * seguia escondido, gastando dados, e a tela reaberta oferecia baixar de novo.
   */
  private leaveChapters(): void {
    this.offlineJob?.abort.abort();
    void this.showTitle();
  }

  // -------------------------------------------------------------------------
  // Baixar capítulo para jogar sem internet (PWA; offline.ts)
  // -------------------------------------------------------------------------

  /**
   * W18 (celular-02): o download em andamento (um por vez) — vive fora da linha de Capítulos: sair da tela por
   * "Começar"/"Continuar" deixa o download seguir, e a tela REABERTA mostra o progresso e o Cancelar dele (a linha nova
   * passa a mostrá-lo — `offlineRow`); o Voltar (o da tela e o do Android — `leaveChapters`) cancela. Antes a linha
   * reaberta só olhava o cache ("Baixar capítulo", sem progresso nem Cancelar) com o download correndo por baixo.
   */
  private offlineJob: {
    chapter: string;
    abort: AbortController;
    /** O que a linha mostra agora — os MESMOS botões passam para a linha reaberta (os toques deles valem). */
    text: string;
    buttons: HTMLButtonElement[];
    /** A linha que mostra o download (a última montada para o capítulo). */
    view: { set(text: string, ...buttons: HTMLButtonElement[]): void; refresh(): Promise<void>; row: HTMLElement };
  } | null = null;

  /**
   * W18 (REG-01): os capítulos baixados de outro build com o MESMO conteúdo passam a valer para este (`offline.ts`
   * `adoptUnchangedDownloads`) — uma vez por abertura, só com internet e fora da versão baixada (`playingPinned`). O
   * aviso do título e o estado em Capítulos esperam por ela.
   */
  private adoption: { builtAt: string; done: Promise<void>; settled: boolean } | null = null;
  private adoptDownloads(ctx: OfflineContext): Promise<void> {
    if (this.playingPinned || this.win.navigator?.onLine === false) return Promise.resolve();
    const builtAt = ctx.manifest.builtAt;
    if (this.adoption?.builtAt !== builtAt) {
      const adoption: NonNullable<PlayerApp['adoption']> = { builtAt, done: Promise.resolve(), settled: false };
      adoption.done = adoptUnchangedDownloads(ctx)
        .then((ids) => {
          if (ids.length) this.note('info', `capítulos baixados ainda valem no build ${builtAt}: ${ids.join(', ')}`);
        })
        .catch((e: unknown) => this.note('warn', `conferência dos capítulos baixados: ${errorMessage(e)}`))
        .finally(() => {
          adoption.settled = true;
        });
      this.adoption = adoption;
    }
    return this.adoption.done;
  }

  /** W18 (correção final): a conferência dos capítulos baixados (`adoptDownloads`) deste build ainda corre? */
  private adoptionPending(ctx: OfflineContext): boolean {
    return this.adoption?.builtAt === ctx.manifest.builtAt && !this.adoption.settled;
  }

  /**
   * Cache API + `fetch` para o download, ou `null` sem service worker controlando a página (sem ele o
   * que foi baixado não seria usado offline: dev, prévia, automação sem `?sw=1`).
   */
  private offlineContext(): OfflineContext | null {
    const env = this.offlineEnv();
    if (!env) return null;
    return { project: this.project, manifest: this.manifest, gameBase: this.gameBase, resolver: this.resolver, env };
  }

  /** Cache API + `fetch` do service worker (`deps.offline` nos testes), ou `null` sem SW controlando a página. */
  private offlineEnv(): OfflineEnv | null {
    if (this.deps.offline !== undefined) return this.deps.offline;
    const nav = this.win.navigator as Navigator | undefined;
    const caches = (this.win as { caches?: CacheStorage }).caches;
    return caches && nav?.serviceWorker?.controller ? { caches, fetch: (u, i) => this.win.fetch(u, i) } : null;
  }

  /** Onde lembrar o tamanho já calculado de cada capítulo (W7; `localStorage`, que pode não existir). */
  private estimateStore(): EstimateStore | null {
    if (this.deps.estimates !== undefined) return this.deps.estimates;
    try {
      return this.win.localStorage ?? null;
    } catch {
      return null;
    }
  }

  /** Linha "sem internet" de um capítulo: estado, Baixar/Remover, progresso. */
  private offlineRow(ctx: OfflineContext, chapter: string): HTMLElement {
    const status = h(this.doc, 'span', { class: 'nvp-small nvp-offline-status', text: 'Jogar sem internet: …' });
    const actions = h(this.doc, 'div', { class: 'nvp-row' });
    const row = h(this.doc, 'div', { class: 'nvp-offline', attrs: { 'data-nv-offline': chapter } }, status, actions);
    const set = (text: string, ...buttons: (HTMLButtonElement | null)[]): void => {
      status.textContent = text;
      actions.replaceChildren(...buttons.filter((b): b is HTMLButtonElement => !!b));
    };
    const download = async (): Promise<void> => {
      this.offlineJob?.abort.abort();
      const abort = new AbortController();
      const job: NonNullable<PlayerApp['offlineJob']> = {
        chapter,
        abort,
        text: '',
        buttons: [],
        view: { set, refresh, row },
      };
      this.offlineJob = job;
      // W18 (celular-02): o que o download mostra vai para a linha que o mostra AGORA (a reaberta, se for o caso)
      const show = (text: string, ...buttons: HTMLButtonElement[]): void => {
        job.text = text;
        job.buttons = buttons;
        job.view.set(text, ...buttons);
      };
      const cancel = button(this.doc, {
        label: 'Cancelar',
        id: `offline-cancel-${chapter}`,
        onClick: () => abort.abort(),
      });
      const known = knownEstimate(ctx, chapter, this.estimateStore());
      show(known ? 'Preparando o download…' : 'Calculando o tamanho…', cancel);
      try {
        // o tamanho no FIO de cada pedaço (comprimido): a estimativa mostrada antes de baixar é o que vai gastar
        const wire = new Map<string, number>(this.wireBytes);
        const plan = await planChapter(
          ctx,
          chapter,
          (file) => this.getJson(`${this.gameBase}${file}`, (n) => wire.set(file, n)),
          (file) => wire.get(file),
        );
        if (abort.signal.aborted) throw new DOMException('cancelado', 'AbortError');
        // W18 (REG-01): a PERGUNTA diz o que FALTA no cache (a mídia e os pedaços já baixados não vêm de novo) — o
        // "Baixar de novo" de uma versão nova perguntava o capítulo inteiro ("57,4 MB") e trafegava 0,7 MB. O tamanho
        // LEMBRADO continua o do capítulo inteiro: é o do rótulo "Baixar capítulo (N MB)", que baixa sem perguntar (depois
        // de "Remover", o que faltava pouco volta a ser tudo)
        const missing = await missingFromCache(ctx, plan).catch(() => ({ bytes: plan.bytes }));
        if (abort.signal.aborted) throw new DOMException('cancelado', 'AbortError');
        rememberEstimate(ctx, chapter, plan.bytes, this.estimateStore());
        // W7: o tamanho ANTES de gastar os dados (o SUB tem capítulos de 65–91 MB) — o 1º toque pergunta; depois
        // dele o botão já mostra o número e baixa direto
        if (!known) {
          // PE53 (S0 do plantão f8l): o texto da pergunta é do plano offline (`offline.ts#downloadQuestion`)
          const ask = downloadQuestion(plan, missing);
          const go = await new Promise<boolean>((resolve) => {
            abort.signal.addEventListener('abort', () => resolve(false), { once: true });
            show(
              ask.text,
              button(this.doc, {
                label: ask.confirm,
                primary: true,
                id: `offline-confirm-${chapter}`,
                onClick: () => resolve(true),
              }),
              button(this.doc, { label: 'Agora não', id: `offline-later-${chapter}`, onClick: () => resolve(false) }),
            );
          });
          if (!go) {
            if (this.offlineJob === job) this.offlineJob = null;
            if (job.view.row.isConnected) void job.view.refresh();
            return;
          }
        }
        show('Preparando o download…', cancel);
        const r = await downloadChapter(ctx, plan, {
          signal: abort.signal,
          onProgress: (p) =>
            // W17 (J08): a porcentagem pelos BYTES do plano (contar arquivos dizia 96 % com 4 de 25 MB)
            show(`Baixando… ${progressPercent(p)} % · ${formatBytes(p.bytes)}`, cancel),
        });
        this.note(
          'info',
          `capítulo ${chapter} baixado: ${plan.files.length} arquivos, ${r.bytes} bytes (${r.fetched} da rede)`,
        );
        // F6 (L04-B): reabrir sem rede um capítulo com script ainda não joga o minigame (Pedido 1) — não prometer
        this.ui.toast(
          plan.scripts.length && !SW_SERVES_PROJECT_SCRIPTS ? OFFLINE_DONE_SCRIPTS_TEXT : OFFLINE_DONE_TEXT,
          plan.scripts.length && !SW_SERVES_PROJECT_SCRIPTS ? 6000 : undefined,
        );
        void this.version?.prune(); // R1 (F7): os pedaços que ninguém cita mais saem do cache
        // F6 (L04-B): os scripts do capítulo já importados nesta visita (o capítulo joga sem rede com a página aberta) —
        // também os que FALHARAM antes (o jogador pediu o download); depois, o runtime esquece a falha guardada
        const scripts = this.scripts;
        if (scripts && plan.scripts.length)
          void scripts
            .preload(plan.scripts, { retryFailed: true })
            .then(() => this.forgetFailedScripts('capítulo baixado'));
      } catch (e) {
        if (abort.signal.aborted) this.ui.toast('Download cancelado');
        else {
          this.note('warn', `download do capítulo ${chapter}: ${errorMessage(e)}`);
          this.ui.toast(
            e instanceof OfflineDownloadError || this.win.navigator?.onLine === false
              ? 'Não deu para baixar tudo. Confira a internet e tente de novo.'
              : 'Não foi possível baixar o capítulo.',
          );
        }
      } finally {
        if (this.offlineJob === job) this.offlineJob = null;
      }
      if (job.view.row.isConnected) void job.view.refresh();
    };
    /** W18 (correção final): "Removendo…" na linha — a conferência que termina no meio não a redesenha. */
    let removing = false;
    const remove = async (): Promise<void> => {
      removing = true;
      set('Removendo…');
      // W18 (correção final): o Remover aparece já durante a conferência dos baixados — ela termina antes (senão
      // regravaria o registro do capítulo recém-removido)
      if (this.adoptionPending(ctx)) await this.adoption?.done;
      await removeChapter(ctx, chapter).catch((e: unknown) =>
        this.note('warn', `remover capítulo: ${errorMessage(e)}`),
      );
      removing = false;
      this.ui.toast('Download removido');
      void refresh();
    };
    const refresh = async (): Promise<void> => {
      // W18 (REG-01): o capítulo baixado de outro build com o mesmo conteúdo já vale para este (sem "versão nova").
      // Correção final: a linha mostra LOGO o estado do registro; só o "versão nova" espera a conferência terminar (na
      // internet lenta ela levava 18 s com a linha em "Jogar sem internet: …", sem Baixado nem Remover)
      const adoption = this.adoptDownloads(ctx);
      const st = await chapterOfflineState(ctx, chapter).catch(() => ({ state: 'none' as const }));
      // W18 (celular-02): um download deste capítulo começou enquanto isto esperava — a linha mostra ele
      const live = this.offlineJob;
      if ((live && live.chapter === chapter && live.view.row === row) || removing) return;
      const dl = (label: string): HTMLButtonElement =>
        button(this.doc, { label, id: `offline-download-${chapter}`, onClick: () => void download() });
      const rm = button(this.doc, { label: 'Remover', id: `offline-remove-${chapter}`, onClick: () => void remove() });
      if (st.state === 'stale' && this.adoptionPending(ctx)) {
        set(`Baixado (${formatBytes(st.bytes)}) · conferindo se há versão nova…`, rm);
        await adoption;
        if (row.isConnected) await refresh();
        return;
      }
      if (st.state === 'done') set(`Baixado para jogar sem internet (${formatBytes(st.bytes)})`, rm);
      else if (st.state === 'stale') set('Há uma versão nova deste capítulo para baixar.', dl('Baixar de novo'), rm);
      else {
        const known = knownEstimate(ctx, chapter, this.estimateStore());
        set('Jogar sem internet:', dl(known ? `Baixar capítulo (${formatBytes(known)})` : 'Baixar capítulo'));
      }
    };
    // W18 (celular-02): Capítulos reaberto com o download deste capítulo em andamento — a linha mostra o progresso e o
    // Cancelar dele (os mesmos botões), não o estado do cache
    const job = this.offlineJob;
    if (job && job.chapter === chapter && !job.abort.signal.aborted) {
      job.view = { set, refresh, row };
      set(job.text, ...job.buttons);
    } else void refresh();
    return row;
  }

  private async startGame(from: {
    save?: SaveData;
    slide?: string;
    chapter?: { id: string; mode: 'start' | 'continue' | 'replay' };
  }): Promise<void> {
    const game = this.requireGame();
    this.clearScreens();
    // F5 (P02): jogo novo/carregado = sessão nova do leitor (histórico e trilha do voltar fala)
    this.vn?.reset();
    this.setScreen('game');
    this.armHistory();
    const busy = this.showBusy();
    this.startingGame++;
    try {
      await game.start(from);
      // F8.06: o histórico de falas volta junto com o save (sem esperar: reconstrói ao fundo)
      if (from.save) void this.saves?.afterLoad(from.save);
      this.pauseIfPortrait();
      // W18 (celular-01): o app foi para o segundo plano enquanto o capítulo carregava (rede lenta): o jogo não começa
      // rodando escondido (o runtime guarda a pausa pedida antes de navegar; isto cobre o resto da janela)
      if (
        this.doc.visibilityState === 'hidden' &&
        this.screen === 'game' &&
        !game.paused &&
        !game.halted &&
        !onTitleSlide(this.project, game)
      ) {
        game.pause();
        void game.flush();
      }
    } catch (e) {
      // o 1º slide não carregou (rede instável, offline sem o capítulo no cache): o runtime já parou
      // o jogo e registrou o motivo; aqui o jogador ganha a saída (aceitação da F0: tela preta sem saída)
      if (!(e instanceof GameStartError)) this.note('error', `não foi possível começar: ${errorMessage(e)}`);
      this.showStartError(() => void this.startGame(from), e, from);
    } finally {
      this.startingGame--;
      // o par `navigation` já fecha a guarda; isto cobre um `start` que falhou antes de navegar
      if (!this.startingGame) this.endMenuEntry();
      this.hideBusy(busy);
    }
  }

  /**
   * "Carregando…" discreto quando o 1º slide demora (rede lenta): sem ele a tela ficava preta e
   * parecia travada. Não bloqueia o toque (o ❚❚ e o Voltar do Android continuam valendo — a pausa
   * sem slide tem "Sair para o título"). Some no 1º slide, no `halt` ou quando ESTE `start` termina
   * (um `start` substituído — "Carregar" na pausa durante o carregamento — não apaga o do seguinte).
   */
  private showBusy(menu = false, nav = false): object {
    this.hideBusy();
    const handle: BusyHandle = { timer: null, el: null, menu, nav };
    handle.timer = setTimeout(
      () => {
        // PE47: na entrada a partir do título desenhado há slide na tela (o título) — o sinal vale assim mesmo; R1-04:
        // a navegação a partir de um slide comum também (o slide de antes fica parado na tela)
        if (this.busy !== handle || this.screen !== 'game' || (!menu && !nav && this.game?.slide)) return;
        handle.el = h(this.doc, 'div', { class: 'nvp-busy', text: 'Carregando…', attrs: { role: 'status' } });
        this.ui.el.appendChild(handle.el);
      },
      nav ? BUSY_DELAY_GAME_MS : BUSY_DELAY_MS,
    );
    this.busy = handle;
    return handle;
  }

  /**
   * PE47 (LOAD): uma navegação começou NUMA TELA DE MENU (o título desenhado — também por baixo do Carregar/Capítulos
   * abertos dele, que fecham antes de o jogo carregar): a guarda na hora e, depois de `BUSY_DELAY_MS`, o mesmo
   * "Carregando…" do 1º slide. Fora das telas de menu: nada (o caminho de sempre).
   */
  private beginMenuEntry(): void {
    // o título desenhado; ou um `startGame` das telas nativas com um slide na tela (pausa → Carregar). Sem slide na tela
    // (título nativo → jogo): o caminho de sempre — o "Carregando…" do 1º slide e a pausa com "Sair para o título"
    const nativeOverSlide = this.startingGame > 0 && !!this.game?.slide;
    if (this.entryGuard) return;
    if (!nativeOverSlide && !onTitleSlide(this.project, this.game)) {
      // R1-04 (VIEW, f8l): um slide COMUM do jogo na tela — sem guarda nova (o runtime já ignora a entrada no slide
      // durante a navegação); só o mesmo "Carregando…", depois de `BUSY_DELAY_GAME_MS`, até a revelação
      if (this.screen === 'game' && this.game?.slide && !this.busy) this.showBusy(false, true);
      return;
    }
    const doc = this.doc;
    const el = h(doc, 'div', { class: 'nvp-entry-guard', attrs: { 'aria-hidden': 'true' } });
    el.style.cssText = 'position:absolute;inset:0;pointer-events:auto;background:transparent;z-index:20';
    const swallow = (ev: Event): void => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    for (const type of ['pointerdown', 'pointerup', 'click', 'touchstart', 'mousedown', 'contextmenu'])
      el.addEventListener(type, swallow);
    const win = doc.defaultView;
    const keys = (ev: Event): void => {
      const k = (ev as KeyboardEvent).key;
      // F11/tela cheia e as teclas do navegador seguem; o resto (Enter, setas, Esc, Tab…) não chega na tela de menu
      if (k === 'F11' || k === 'F5' || k === 'F12') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
    };
    win?.addEventListener('keydown', keys, true);
    win?.addEventListener('keyup', keys, true);
    this.ui.el.appendChild(el);
    this.entryGuard = {
      el,
      off: () => {
        win?.removeEventListener('keydown', keys, true);
        win?.removeEventListener('keyup', keys, true);
        el.remove();
      },
    };
    this.showBusy(true);
  }

  /** PE47: a entrada da tela de menu acabou (entrou, falhou, foi abandonada): libera a tela e some com o sinal. */
  private endMenuEntry(): void {
    if (!this.entryGuard) return;
    this.entryGuard.off();
    this.entryGuard = null;
    if (this.busy?.menu) this.hideBusy();
  }

  /** R1-04 (VIEW, f8l): some com o sinal de uma navegação a partir de um slide comum (o de menu/1º slide fica). */
  private endNavBusy(): void {
    if (this.busy?.nav) this.hideBusy();
  }

  /** PE47: a guarda de uma entrada a partir de uma tela de menu está ativa (as teclas do título não agem). */
  entryBusy(): boolean {
    return this.entryGuard !== null;
  }

  /**
   * R1-06: avisa a loja de pacotes de mídia da SEÇÃO do slide que entrou (`"<capítulo>/<seção>"` e a seguinte na ordem
   * do projeto) — ela revoga o que nem esta seção nem a anterior usaram. Slide fora das seções (ou sem pacotes): nada.
   */
  private noteSection(slide: string): void {
    const resolver = this.resolver as Partial<VersionedAssetResolver>;
    if (!resolver.enterSection) return;
    if (this.sectionIndex?.project !== this.project) {
      const of = new Map<string, string>();
      const order: string[] = [];
      for (const ch of this.project.chapters)
        for (const sec of ch.sections) {
          const key = `${ch.id}/${sec.id}`;
          order.push(key);
          for (const id of sec.slides) if (!of.has(id)) of.set(id, key);
        }
      this.sectionIndex = { project: this.project, of, order };
    }
    const key = this.sectionIndex.of.get(slide);
    if (key === undefined) return;
    const next = this.sectionIndex.order[this.sectionIndex.order.indexOf(key) + 1];
    resolver.enterSection(key, next);
  }

  /** Some com o "Carregando…" (só o de `which`, quando dado). */
  private hideBusy(which?: object): void {
    if (!this.busy || (which && this.busy !== which)) return;
    if (this.busy.timer) clearTimeout(this.busy.timer);
    this.busy.el?.remove();
    this.busy = null;
  }

  /**
   * O jogo não começou (`GameStartError`: o 1º slide não carregou, não existe ou não montou): tela
   * com "Tentar de novo" e "Voltar ao título" no lugar da tela preta sem saída (aceitação da F0). O
   * Voltar do Android volta ao título.
   */
  private showStartError(
    retry: () => void,
    e: unknown,
    from?: { save?: SaveData; slide?: string; chapter?: { id: string } },
  ): void {
    this.hideBusy();
    this.clearScreens();
    this.setScreen('title');
    const msg = errorMessage(e);
    const offline = this.win.navigator?.onLine === false || /fetch|network|HTTP 5\d\d|HTTP 408|HTTP 429/i.test(msg);
    const body = h(this.doc, 'p', {
      class: 'nvp-text',
      text: offline
        ? 'Esta parte do jogo ainda não foi baixada. Confira a internet e tente de novo.'
        : 'Esta parte do jogo não abriu. Tente de novo; se continuar, recarregue a página.',
    });
    // W18 (VER-04): sem internet, o capítulo BAIXADO numa versão anterior (sem a cópia do par — download de antes da W17
    // — ou a versão nova sem os pedaços dele): a frase diz a verdade, não "ainda não foi baixada"
    const ctx = offline && !this.playingPinned ? this.offlineContext() : null;
    if (ctx) {
      const chapter = this.chapterOfStart(e, from);
      void staleDownloadInfo(ctx)
        .then((info) => {
          const old = chapter !== null ? info.chapters.includes(chapter) : info.chapters.length > 0;
          if (old && body.isConnected) body.textContent = START_ERROR_OLD_DOWNLOAD_TEXT;
        })
        .catch(() => undefined);
    }
    const s = this.ui.screen(
      'nvp-start-error',
      h(this.doc, 'h2', { class: 'nvp-subtitle', text: offline ? 'Sem conexão' : 'Não foi possível carregar' }),
      body,
      h(
        this.doc,
        'div',
        { class: 'nvp-row' },
        button(this.doc, {
          label: 'Tentar de novo',
          primary: true,
          id: 'retry-start',
          onClick: () => {
            sub.close();
            retry();
          },
        }),
        button(this.doc, { label: 'Voltar ao título', id: 'title', onClick: () => sub.back() }),
      ),
    );
    const sub = this.trackSub(s, () => void this.showTitle());
  }

  /** W18 (VER-04): o capítulo que a abertura tentou — o do slide que não entrou, o do slide/save pedido, o pedido. */
  private chapterOfStart(
    e: unknown,
    from?: { save?: SaveData; slide?: string; chapter?: { id: string } },
  ): string | null {
    const slide = (e instanceof GameStartError ? e.slide : null) ?? from?.slide ?? from?.save?.slideId ?? null;
    if (slide !== null) {
      const ch = this.project.chapters.find((c) => c.sections.some((sec) => sec.slides.includes(slide)));
      if (ch) return ch.id;
    }
    return from?.chapter?.id ?? from?.save?.chapterId ?? null;
  }

  private async gotoSlide(id: string): Promise<void> {
    const game = this.requireGame();
    if (game.halted || this.screen !== 'game') await this.startGame({ slide: id });
    else await game.goto(id);
  }

  /** O ponteiro em uso é o MOUSE (o último usado; sem nenhum ainda, o aparelho sem toque)? */
  private mouseInUse(): boolean {
    return this.pointerIsMouse ?? !this.isTouch();
  }

  /**
   * Há um minigame RODANDO no slide? Mesma regra do runtime para rodar o módulo no lugar do cartão: `Slide.module`
   * (ou `Slide.challenge.module`) declarado no projeto, registrado no jogo (ou, F6, um script do projeto carregado
   * que exporta um minigame) e fora do modo história.
   */
  private moduleRunning(): boolean {
    const slide = this.game?.slide;
    if (!slide) return false;
    const id = slide.module ? slide.module.module : slide.challenge?.module;
    if (id === undefined || !(this.moduleIds.has(id) || this.scripts?.minigameReady(id))) return false;
    if (!(this.project.modules ?? []).some((m) => m.id === id)) return false;
    return !(this.profile.prefs.storyMode ?? this.project.player.storyMode ?? false);
  }

  private updatePauseButton(): void {
    // depois da F8 (PE36): no título desenhado (`Project.titleSlide`) nada de ❚❚ (nem o ≡ — `createVn#inGame`); o Esc
    // de lá não pausa (`title.ts#attachTitleKeys`, ligado aqui também para quem CHEGA ao título por um `goto`)
    const onTitle = onTitleSlide(this.project, this.game);
    if (onTitle && titleSlideOf(this.project) !== null) attachTitleKeys(this.shell);
    const live = this.screen === 'game' && !!this.game && !this.game.paused && !onTitle;
    // G7b (pedido 6b da G4): com o MOUSE, num minigame rodando, o ❚❚ sai do caminho — num módulo em que o cursor é
    // o avatar (o submarino do Bird segue a ALTURA do mouse), ir até o botão, no palco OU na faixa, levava o avatar
    // junto. Esc (e a pausa do próprio slide, como o placar `Pontos`) continuam pausando; no toque nada muda.
    const show = live && !(this.mouseInUse() && this.moduleRunning());
    // o "dev" primeiro: o ❚❚ o trata como obstáculo ao escolher o canto
    this.updateDevButton(live);
    if (show && !this.pauseBtn) {
      this.pauseBtn = button(this.doc, {
        label: '❚❚',
        id: 'pause',
        onClick: () => this.game?.pause(),
      });
      this.pauseBtn.classList.add('nvp-pausebtn');
      this.pauseBtn.setAttribute('aria-label', 'Pausa');
      // um 2º dedo também pausa (o polegar segurando ↑/↓ no Heli — pedido 5 da G3)
      actOnSecondaryPointers(this.pauseBtn, () => this.game?.pause());
      this.root.appendChild(this.pauseBtn);
      this.placePauseButton();
    } else if (!show && this.pauseBtn) {
      this.pauseBtn.remove();
      this.pauseBtn = null;
    }
    this.vn?.layout();
  }

  /** Áreas seguras (`env(safe-area-inset-*)`) em px, medidas por uma sonda CSS. */
  private safeInsets(): { top: number; right: number; bottom: number; left: number } {
    const probe = h(this.doc, 'div', { class: 'nvp-safe-probe' });
    this.root.appendChild(probe);
    const cs = this.win.getComputedStyle?.(probe);
    const n = (v: string | undefined): number => {
      const x = Number.parseFloat(v ?? '');
      return Number.isFinite(x) ? x : 0;
    };
    const out = {
      top: n(cs?.paddingTop),
      right: n(cs?.paddingRight),
      bottom: n(cs?.paddingBottom),
      left: n(cs?.paddingLeft),
    };
    probe.remove();
    return out;
  }

  /** A última geometria dos botões flutuantes e o encaixe (`lastFit`) com que foi medida. */
  private floatingGeo: { fit: object; geo: Parameters<typeof pauseSpot>[0] } | null = null;

  /**
   * Geometria da área do player para os botões flutuantes (`pausespot.ts`). Guardada por ENCAIXE (`lastFit`, refeito a
   * cada redimensionar/girar/modo leitura — o que muda a área, a faixa e as áreas seguras): medir de novo a cada slide
   * forçava dois cálculos de estilo da página (a sonda das áreas seguras e a variável do alvo mínimo) — F5, P02.
   */
  private floatingGeometry(): Parameters<typeof pauseSpot>[0] | null {
    const fit = this.lastFit;
    if (!fit) return null;
    if (this.floatingGeo?.fit === fit) return this.floatingGeo.geo;
    const css = this.win.getComputedStyle?.(this.root).getPropertyValue('--vnbobo-touch-min');
    const size = Number.parseFloat(css ?? '') || 44;
    const geo = {
      viewportW: this.host.clientWidth || this.win.innerWidth,
      viewportH: this.host.clientHeight || this.win.innerHeight,
      scale: fit.scale,
      offsetX: fit.offsetX,
      offsetY: fit.offsetY,
      size,
      margin: 6,
      safe: this.safeInsets(),
    };
    this.floatingGeo = { fit, geo };
    return geo;
  }

  /**
   * ❚❚ fora do palco quando há faixa; sem faixa (tela 16:9), num canto LIVRE de objetos com toque do
   * slide atual (achado 5 da aceitação da F0 — `pausespot.ts`), semitransparente. Recalculado a cada
   * slide, ao redimensionar e quando os controles de toque mudam.
   */
  private placePauseButton(): void {
    const btn = this.pauseBtn;
    if (!btn) return;
    const g = this.floatingGeometry();
    if (!g) return;
    const view = this.game?.view ?? null;
    // W18 (celular-03): os botões do HUD do capítulo (a Mochila) também — ele fica por cima de todo slide
    const rects = view ? [...interactiveRects(view), ...hudRects(this.game?.hudView)] : [];
    // os controles de toque do minigame (e o "dev" do modo dev) também são alvos (pt do palco)
    const s = g.scale || 1;
    const hostRect = this.host.getBoundingClientRect();
    const others: Element[] = [...(this.touchControls?.el.querySelectorAll('.nvp-ctl, .nvp-dpad') ?? [])];
    if (this.devBtn) others.push(this.devBtn);
    for (const el of others) {
      const r = el.getBoundingClientRect();
      if (r.width > 0)
        rects.push({
          x: (r.left - hostRect.left - g.offsetX) / s,
          y: (r.top - hostRect.top - g.offsetY) / s,
          w: r.width / s,
          h: r.height / s,
        });
    }
    // W18 (correção final): 2ª ordem — o que o HUD mostra sem toque (o placar) e as caixas de fala/vagas do layout: o
    // ❚❚ saía de cima da Mochila para cima do "0 pts" (e, só com o HUD, iria para cima da caixa de fala)
    const soft = view
      ? [
          ...hudContentRects(this.game?.hudView),
          ...quickObstacles(view, this.game?.resolved?.layoutObjects ?? new Set()),
        ]
      : [];
    const spot = pauseSpot(g, rects, undefined, soft);
    this.pauseSpotNow = spot;
    btn.style.left = `${spot.x}px`;
    btn.style.top = `${spot.y}px`;
    btn.style.right = 'auto';
    btn.classList.toggle('nvp-onstage', spot.onStage);
    btn.dataset['corner'] = spot.corner;
  }

  /**
   * Botões flutuantes da pausa sobreposta (`.nvp-floatbar`: os botões empilhados) num canto livre da
   * visão atual — a mesma regra do ❚❚ com a altura da coluna inteira, livre também do TEXTO visível (W7: no PC
   * 1280×720, sem faixa, eles ficavam em cima do HUD de dinheiro do SUB); fica no canto em que já está enquanto
   * ele continuar livre (`prefer`).
   */
  private placeFloating(bar: HTMLElement): void {
    const g = this.floatingGeometry();
    if (!g) return;
    const n = bar.children.length;
    const measured = bar.getBoundingClientRect().height;
    g.height = measured > 0 ? measured : n * g.size + Math.max(0, n - 1) * FLOAT_GAP_PX;
    const view = this.game?.view ?? null;
    const rects = view ? [...interactiveRects(view), ...contentRects(view)] : [];
    const spot = pauseSpot(g, rects, bar.dataset['corner'] as PauseCorner | undefined);
    bar.style.left = `${spot.x}px`;
    bar.style.top = `${spot.y}px`;
    bar.dataset['corner'] = spot.corner;
    bar.classList.toggle('nvp-onstage', spot.onStage);
  }

  /** "DEV" (só `?dev=1`): abre o painel dev no celular (sem F2). */
  private devBtn: HTMLButtonElement | null = null;
  private updateDevButton(show: boolean): void {
    const want = show && this.params.dev;
    if (want && !this.devBtn) {
      this.devBtn = button(this.doc, { label: 'dev', id: 'dev-panel', onClick: () => this.toggleDev() });
      this.devBtn.classList.add('nvp-devbtn');
      actOnSecondaryPointers(this.devBtn, () => this.toggleDev());
      this.root.appendChild(this.devBtn);
    } else if (!want && this.devBtn) {
      this.devBtn.remove();
      this.devBtn = null;
    }
  }

  private setPausedClass(on: boolean): void {
    this.root.classList.toggle('nvp-paused', on);
  }

  private onGameEvent(e: GameEvent): void {
    switch (e.type) {
      case 'slide':
        this.hideBusy();
        // R1-06: a política de memória dos pacotes de mídia é por seção
        this.noteSection(e.slide);
        if (this.screen !== 'game') this.setScreen('game');
        if (e.timing) this.timingsList.push({ slide: e.slide, from: e.from, timing: e.timing });
        if (this.timingsList.length > 5000) this.timingsList.splice(0, 1000);
        this.updateDev();
        this.textSheet?.cancel();
        this.renderTouchButtons();
        this.placeTouchControls();
        // o ❚❚ pode sumir/voltar com o minigame do slide novo (G7b: mouse em módulo)
        this.updatePauseButton();
        this.placePauseButton();
        this.pauseIfPortrait();
        // PE44: uma entrada deu certo — a próxima falha sem rede avisa de novo
        this.offlineSection.entered();
        // F6 (L04-B): o runtime esquece os scripts que falharam (menos o minigame deste slide)
        this.forgetFailedScripts('troca de slide');
        break;
      case 'pause':
        this.pauseOpen = e.open;
        this.pauseOverlayOpen = e.open && e.overlay;
        this.setPausedClass(e.open);
        if (e.open) {
          // botões segurados soltam (o dedo que estava no ↑ não fica "preso" depois da pausa)
          this.touchControls?.releaseAll();
          this.textSheet?.cancel();
          // a sobreposição monta depois do evento: o botão de tela cheia procura o canto livre DELA
          if (e.overlay) this.whenOverlayMounted(() => this.syncFullscreenButtons());
          // F8 (fechamento, AC (10)): pausa DESENHADA — o teclado é dela (↑/↓/Enter nas escolhas); um controle do player
          // com foco (o ≡ do menu rápido, o ❚❚) prenderia as setas e o Enter
          const active = this.doc.activeElement;
          if (e.overlay && active instanceof HTMLElement && active !== this.doc.body && !active.closest('.nvp-screen'))
            active.blur();
        } else {
          // a pausa fechou (Continuar, navegação, Voltar): as telas abertas a partir dela fecham junto
          this.nativePause?.close();
          this.nativePause = null;
          this.subScreen?.close();
          // W18 (celular-04): a caixa de texto do slide que ficou por baixo da pausa (❚❚) ganha o foco de novo — no
          // mesmo toque do Continuar, para o teclado do celular voltar
          this.ui.refocus();
          // ainda em retrato (ex.: Voltar do Android atrás do aviso): o jogo não roda escondido
          queueMicrotask(() => this.pauseIfPortrait());
        }
        this.updatePauseButton();
        this.syncFullscreenButtons();
        break;
      case 'menu':
        this.onMenu(e.menu);
        break;
      case 'gameOver':
        this.showGameOver(e.offerRetry);
        break;
      case 'navigation':
        // PE47: o sinal de carga e a guarda numa tela de menu (o runtime já ignora a entrada durante a navegação)
        if (e.active) this.beginMenuEntry();
        else {
          this.endMenuEntry();
          this.endNavBusy();
        }
        break;
      case 'reveal':
        // R1-04: o slide que entra ficou visível — o sinal da navegação comum some (antes da transição)
        this.endNavBusy();
        break;
      case 'halt':
        this.pauseOpen = false;
        this.pauseOverlayOpen = false;
        this.endMenuEntry();
        this.hideBusy();
        this.clearScreens();
        if (e.reason === 'chapters') void this.showChapters();
        else if (e.reason === 'load') void this.showSlots('load', () => void this.showTitle());
        else void this.showTitle();
        // F6 (L04-B): fora do jogo nenhum minigame está na tela — o runtime esquece TODOS os scripts que falharam
        this.forgetFailedScripts('fora do jogo');
        break;
      case 'saved':
        if (!e.slot.startsWith('auto')) this.ui.toast('Jogo salvo');
        break;
      case 'saveLoaded':
        // F8 (fechamento, AC (2)): carregou pela AÇÃO (o Continuar do título desenhado, um `load` de botão) — sessão
        // nova do leitor e o histórico do save de volta, como no Carregar das telas (`startGame`)
        this.vn?.reset();
        void this.saves?.afterLoad(e.save);
        break;
      case 'log':
        this.note(e.level, e.message);
        break;
      case 'loadFailed':
        // PE47: a entrada falhou — a tela de menu volta a responder (o toque seguinte funciona)
        this.endMenuEntry();
        this.endNavBusy();
        // PE44: uma parte do jogo que falta SEM REDE, no meio do jogo (a falha do começo tem a tela própria —
        // `showStartError`): o aviso UMA vez por queda, não um erro mudo a cada toque
        if (e.network && this.screen === 'game') {
          this.netFailToast = true;
          setTimeout(() => (this.netFailToast = false), 0);
        }
        if (this.screen === 'game' && this.offlineSection.failed(e.network)) {
          this.note('info', `sem conexão: o slide ${e.slide} não carregou (parte do jogo ainda não baixada)`);
          this.ui.toast(OFFLINE_SECTION_TEXT, OFFLINE_SECTION_TOAST_MS);
        }
        break;
      case 'trigger':
        // W19 (REG3-02): o toque que o "Só deixar avançar quando…" segurou pulsa os botões do slide
        this.pulseIfHeld(e);
        break;
      default:
        break;
    }
    // F5 (P02): a camada de VN depois do app (o ❚❚ já está no lugar: o menu rápido fica junto dele)
    this.vn?.onEvent(e);
  }

  /** Os menus pedidos pelo jogo (`title/menus.ts` — F8, S1: o gancho `onMenu`). */
  private onMenu(menu: string): void {
    onMenu(this.shell, menu);
  }

  /**
   * F8 (S1): o que as telas extraídas (título, menus, capítulos) usam do app — um objeto só, criado na 1ª vez (o app já
   * carregou o jogo): cada uma declara a parte dela (`TitleHost`, `MenusHost`, `ChaptersHost`). Gancho novo = pedido ao
   * arquiteto de plantão (este arquivo é dele depois do S1).
   */
  private shellRef: (TitleHost & MenusHost & ChaptersHost) | null = null;
  private get shell(): TitleHost & MenusHost & ChaptersHost {
    this.shellRef ??= {
      doc: this.doc,
      ui: () => this.ui,
      project: () => this.project,
      storage: () => this.storage,
      profile: () => this.profile,
      enterTitleScreen: () => this.setScreen('title'),
      enterChaptersScreen: () => this.setScreen('chapters'),
      clearScreens: () => this.clearScreens(),
      armHistory: () => this.armHistory(),
      storyChapters: () => this.storyChapters(),
      offlineAvailable: () => this.offlineContext() !== null,
      offlineContext: () => this.offlineContext(),
      offlineRow: (ctx, chapter) => this.offlineRow(ctx, chapter),
      fullscreenButton: (id) => this.fullscreenButton(id),
      updateOffer: () => this.updateOffer,
      saveLabel: (save) => this.saveLabel(save),
      startGame: (from) => this.startGame(from),
      showChapters: () => this.showChapters(),
      showSlots: (mode, onBack) => this.showSlots(mode, onBack),
      showSettings: (onBack) => this.showSettings(onBack),
      showTitle: () => this.showTitle(),
      staleNotice: (screen) => this.staleNotice(screen),
      leaveChapters: () => this.leaveChapters(),
      requireGame: () => this.requireGame(),
      // PE47: durante a entrada a partir do título desenhado, as teclas do título não agem
      entryBusy: () => this.entryBusy(),
      pauseOpen: () => this.pauseOpen,
      showNativePause: () => this.showNativePause(),
      toast: (text) => this.ui.toast(text),
      toggleDev: () => this.toggleDev(),
      capabilities: this.gameHost.capabilities,
      // F8.04 (pedido 1, plantão da 2b): o botão `menu: 'backlog'` mostra as falas desta sessão
      backlogEntries: () => this.vn?.backlog.entries() ?? [],
      note: (level, m) => this.note(level, m),
      // F8.09 (pedido 1, plantão da 2b): a `RevisitSession` está ligada no runtime — Capítulos › Revisitar
      canReplay: () => true,
    };
    return this.shellRef;
  }

  /**
   * Telas reaproveitáveis (pausa nativa, slots, código do save, Configurações, cartão, fim de jogo — `screens.ts`, o
   * ponto de entrada sem o boot que a prévia do editor também usa). O app diz como registrar a tela (Voltar do
   * Android), carregar um save e gravar o perfil.
   */
  private screensRef: PlayerScreens | null = null;
  private get screens(): PlayerScreens {
    this.screensRef ??= new PlayerScreens({
      doc: this.doc,
      ui: this.ui,
      project: this.project,
      storage: this.storage,
      prefs: () => this.profile.prefs,
      game: () => this.game,
      track: (s, onBack, onClose) => this.trackSub(s, onBack, onClose),
      clearScreens: () => this.clearScreens(),
      loadSave: async (save) => {
        this.nativePause?.close();
        this.nativePause = null;
        await this.startGame({ save });
      },
      persistProfile: (soon) => this.persistProfile(soon),
      applyVolumes: () => this.applyVolumes(),
      // F8.08 (pedido 1, plantão da 2b): só os canais que o projeto usa (sem áudio = o aviso, sem deslizante)
      audioChannels: () => projectAudioChannels(this.project),
      // F8.07 (pedido 2, plantão da 2b): as opções do jogo gravam as flags do perfil VIVO
      profile: () => this.profile,
      settingsExtras: (sc) => ({
        before: moduleOptionToggles(this.doc, this.project, this.profile.prefs, this.moduleInclude(), sc.toggle),
        after: this.vn ? sc.vnSettings(this.vn) : [],
      }),
      fullscreenButton: (id) => this.fullscreenButton(id),
      storyMode: () => this.profile.prefs.storyMode ?? this.project.player.storyMode ?? false,
      retry: () => {
        const game = this.requireGame();
        const retry = (): void => {
          this.setScreen('game');
          void game.request({ kind: 'retry' }).catch((e: unknown) => this.showStartError(retry, e));
        };
        retry();
      },
      quitToTitle: () => void this.game?.halt('title'),
    });
    return this.screensRef;
  }

  private showNativePause(): void {
    this.nativePause?.close();
    this.nativePause = this.screens.nativePause(() => (this.nativePause = null));
  }

  private showSlots(mode: 'save' | 'load', onBack: () => void): Promise<void> {
    return this.screens.slots(mode, onBack);
  }

  /** Lê um arquivo de save (gancho de teste também). */
  async importFile(file: Blob): Promise<void> {
    await this.screens.importFile(file, () => void this.showSlots('load', () => void this.showTitle()));
  }

  /**
   * Registra a tela de slots/configurações por cima do jogo: `back()` = o botão "Voltar" dela (o
   * Voltar do Android chama o mesmo); `close()` só fecha (a pausa fechou, outra tela entrou).
   */
  private trackSub(s: { close(): void }, onBack: () => void, onClose?: () => void): { close(): void; back(): void } {
    this.subScreen?.close();
    // o Voltar do Android fecha esta tela (precisa de uma sentinela no histórico)
    this.armHistory();
    // F8 (fechamento, AC (10)): o controle que abriu a tela (o botão da pausa nativa, do título…) recebe o foco de
    // volta no "Voltar"; numa troca de tela por dentro (slots → código → slots) o foco passa pelo <body> e a origem
    // da 1ª tela vale para a cadeia toda. Aberta por um botão DESENHADO (foco no <body>): o teclado segue com o jogo.
    const active = this.doc.activeElement;
    if (active instanceof HTMLElement && active !== this.doc.body && !active.closest('.nvp-slots-screen'))
      this.subOrigin = active;
    let closed = false;
    const sub = {
      close: (): void => {
        if (closed) return;
        closed = true;
        if (this.subScreen === sub) this.subScreen = null;
        onClose?.();
        s.close();
        this.syncFullscreenButtons();
      },
      back: (): void => {
        if (closed) return;
        sub.close();
        onBack();
        const origin = this.subOrigin;
        this.subOrigin = null;
        if (origin)
          setTimeout(() => {
            const now = this.doc.activeElement;
            if (this.subScreen || !origin.isConnected || (now && now !== this.doc.body)) return;
            if (origin.closest('[hidden]') || origin.closest<HTMLElement>('.nvp-screen')?.style.display === 'none')
              return;
            origin.focus({ preventScroll: true });
          }, 0);
      },
    };
    // Esc numa tela por cima do jogo = o "Voltar" dela (aberta da pausa: volta para a pausa, não para o jogo)
    const el = (s as { el?: unknown }).el;
    if (el instanceof HTMLElement)
      el.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        sub.back();
      });
    this.subScreen = sub;
    // os botões flutuantes da pausa sobreposta saem enquanto esta tela está aberta (ficavam por cima dela)
    this.syncFullscreenButtons();
    return sub;
  }

  /** Fecha todas as telas do player (as caixas que esperavam resposta resolvem como canceladas). */
  private clearScreens(): void {
    this.subScreen = null;
    this.subOrigin = null;
    this.ui.clear();
  }

  /**
   * Grava o perfil do jogador agora (preferências). `soon`: no máximo uma vez a cada
   * `PROFILE_SAVE_THROTTLE_MS` (deslizante sendo arrastado); a gravação "agora" cancela a pendente.
   */
  private persistProfile(soon = false): void {
    if (soon) {
      if (this.profileSaveTimer) return;
      this.profileSaveTimer = setTimeout(() => {
        this.profileSaveTimer = null;
        this.persistProfile();
      }, PROFILE_SAVE_THROTTLE_MS);
      return;
    }
    if (this.profileSaveTimer) clearTimeout(this.profileSaveTimer);
    this.profileSaveTimer = null;
    this.storage
      .saveProfile(this.profile)
      .catch((e: unknown) => this.note('warn', `não foi possível gravar as configurações: ${errorMessage(e)}`));
  }

  /** Configurações (`screens.ts`): as de sempre + as opções dos minigames + as preferências de VN. */
  private showSettings(onBack: () => void): void {
    this.screens.settings(onBack);
  }

  /** Mesmo critério de registro do `builtinModules` (só `?dev=1` abre os em teste). */
  private moduleInclude(): ModuleInclude | undefined {
    return this.params.dev ? parseModuleInclude(this.params.modules) : undefined;
  }

  /**
   * Controles pedidos pelo módulo rodando (`GameUi.controls`): `null` = o módulo terminou (somem).
   * `press` é do runtime (a ação entra no relógio do jogo como uma tecla).
   */
  private setModuleControls(
    spec: Readonly<Record<string, string>> | null,
    press: (action: string, down: boolean) => void,
    opts?: ControlsOptions,
  ): void {
    const layout: ControlsLayout = opts?.layout === 'split' || opts?.layout === 'dpad' ? opts.layout : 'row';
    this.moduleControls = spec && Object.keys(spec).length ? { spec, press, layout } : null;
    this.renderTouchButtons();
  }

  /**
   * Botões de toque (`controls.ts`): as AÇÕES EXTRAS do slide (`InputBinding.touchButton`, só enquanto
   * o slide atual trata a ação — `Slide.input`) e os controles do módulo rodando, na disposição dele
   * (`row`/`split`/`dpad`). Só em aparelho de toque; refeitos só quando a lista muda.
   */
  private renderTouchButtons(): void {
    const actions: [string, string][] = [];
    const mod = this.moduleControls;
    const slideInput = this.screen === 'game' ? (this.game?.slide?.input ?? {}) : {};
    for (const [action, b] of Object.entries(this.project.input?.bindings ?? {}))
      if (b.touchButton && slideInput[action]?.length && !mod?.spec[action]) actions.push([action, b.label ?? action]);
    for (const [action, label] of Object.entries(mod?.spec ?? {})) actions.push([action, label]);
    const layout: ControlsLayout = mod?.layout ?? 'row';
    const show = actions.length > 0 && this.screen === 'game' && this.isTouch();
    const key = show ? JSON.stringify([layout, actions]) : '';
    if (key === this.touchButtonsKey) return;
    this.touchButtonsKey = key;
    this.touchControls?.destroy();
    this.touchControls = null;
    if (show) {
      const moduleActions = new Set(Object.keys(mod?.spec ?? {}));
      const tc = createTouchControls(this.doc, {
        actions,
        layout,
        press: (action, down) => {
          if (moduleActions.has(action) && this.moduleControls) this.moduleControls.press(action, down);
          else this.game?.input({ type: 'action', action, down, t: performance.now() });
        },
      });
      this.root.appendChild(tc.el);
      this.touchControls = tc;
    }
    this.placeTouchControls();
    // os controles mudaram: o ❚❚ não pode ficar em cima deles
    this.placePauseButton();
  }

  /**
   * Direcional (`dpad`) fora do que o jogador precisa ler (W7 — `controlspot.ts`): no canto de baixo à esquerda
   * quando ele não tapa texto nem alvo do slide; senão mais para a direita na faixa de baixo e/ou compacto; sem
   * lugar livre, o de menor sobreposição, mais transparente. Recalculado quando os controles mudam, a cada slide e
   * no redimensionamento.
   */
  private placeTouchControls(): void {
    const tc = this.touchControls;
    this.dpadSpotNow = null;
    if (!tc || tc.layout !== 'dpad') return;
    const cluster = tc.el.querySelector<HTMLElement>('.nvp-ctl-left');
    const pad = tc.el.querySelector<HTMLElement>('.nvp-dpad');
    const g = this.floatingGeometry();
    if (!cluster || !pad || !g) return;
    const css = this.win.getComputedStyle?.(this.root).getPropertyValue('--nvp-dpad-arm');
    const arm = Number.parseFloat(css ?? '') || 56;
    const view = this.game?.view ?? null;
    const spot = dpadSpot(
      {
        viewportW: g.viewportW,
        viewportH: g.viewportH,
        scale: g.scale,
        offsetX: g.offsetX,
        offsetY: g.offsetY,
        arm,
        margin: 10,
        ...(g.safe ? { safe: g.safe } : {}),
      },
      // a seta da cirurgia (figura pequena sem texto) também: ela mostra a resposta escolhida
      view ? contentRects(view, { spriteMaxArea: DPAD_SPRITE_FRAC * this.project.stage.w * this.project.stage.h }) : [],
    );
    this.dpadSpotNow = spot;
    cluster.style.left = `${spot.left}px`;
    pad.classList.toggle('nvp-dpad-compact', spot.compact);
    pad.classList.toggle('nvp-dpad-ghost', spot.blocked > 0);
  }

  /** Tira os controles da tela (fora do jogo) — os do módulo voltam se ele ainda estiver rodando. */
  private dropTouchControls(): void {
    this.touchControls?.destroy();
    this.touchControls = null;
    this.touchButtonsKey = '';
  }

  /** Cartão "Vencer / Perder / Pular"; `null` = fechado sem escolha (slide saiu, telas limpas). */
  private challengeCard(card: ChallengeCard, signal?: AbortSignal): Promise<ModuleOutcome | null> {
    // F6 (L04-B): o script do projeto está publicado mas não carregou agora — não é "ainda não chegou nesta versão"
    const failed = card.module !== undefined && this.scripts?.loadFailed(card.module) === true;
    return this.screens.challenge(card, signal, failed ? CARD_SCRIPT_FAILED_TEXT : undefined);
  }

  private showGameOver(offerRetry: boolean): void {
    this.screens.gameOver(offerRetry);
  }

  // -------------------------------------------------------------------------
  // Dev (F2: mínimo)
  // -------------------------------------------------------------------------

  private toggleDev(): void {
    if (this.devPanel) {
      this.devPanel.remove();
      this.devPanel = null;
      return;
    }
    const input = h(this.doc, 'input', {
      class: 'nvp-input',
      attrs: { placeholder: 'ir para slide (ID)', 'data-nv-ui': '' },
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && input.value.trim()) void this.gotoSlide(input.value.trim());
    });
    this.devPanel = h(
      this.doc,
      'div',
      { class: 'nvp-dev', attrs: { 'data-nv-ui': '' } },
      h(this.doc, 'pre', { class: 'nvp-dev-info' }),
      input,
      h(
        this.doc,
        'div',
        { class: 'nvp-row' },
        // o cheat U oficial (DECISOES #16: só no modo dev) — o módulo rodando termina com `win`
        button(this.doc, {
          label: 'Vencer minigame',
          id: 'dev-win-module',
          onClick: () => {
            if (!this.game?.devWinModule()) this.ui.toast('Nenhum minigame rodando');
          },
        }),
      ),
    );
    this.devPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.appendChild(this.devPanel);
    this.updateDev();
  }

  private updateDev(): void {
    const pre = this.devPanel?.querySelector('.nvp-dev-info');
    if (!pre || !this.game) return;
    let vars = '';
    try {
      vars = JSON.stringify(this.game.state.vars);
    } catch {
      vars = '';
    }
    // F6 (L04-B): os módulos de SCRIPT do projeto e o estado de cada um (carregado, falhou, não publicado…)
    const scripts = scriptStatusLines(this.scripts?.status() ?? []);
    pre.textContent = [this.game.slide?.id ?? '-', vars, ...scripts].join('\n');
  }

  // -------------------------------------------------------------------------
  // Ganchos de teste
  // -------------------------------------------------------------------------

  private toClient(x: number, y: number): { x: number; y: number } {
    const r = this.stage.layer.getBoundingClientRect();
    const s = r.width / this.project.stage.w || 1;
    return { x: r.left + x * s, y: r.top + y * s };
  }

  /** Ponto de tela (px do cliente) que acerta o objeto pelo teste de toque, ou null. */
  private objectPoint(
    id: string,
    link?: { paragraph: number; run: number },
  ): { x: number; y: number; exact: boolean } | null {
    const view = this.game?.view;
    const handle = view?.get(id);
    if (!view || !handle) return null;
    const b = handle.measuredBounds();
    const tapAnywhere = view.slide.advance.tapAnywhere === true && !this.game?.paused;
    // grade grossa e depois fina (links de trecho são faixas estreitas do texto)
    for (const [nx, ny] of [
      [7, 7],
      [24, 16],
    ] as const)
      for (let gy = 0; gy < ny; gy++)
        for (let gx = 0; gx < nx; gx++) {
          const x = b.x + (b.w * (gx + 0.5)) / nx;
          const y = b.y + (b.h * (gy + 0.5)) / ny;
          const hit = view.hitTest(x, y, { interaction: 'click', uiOnly: tapAnywhere });
          if (!hit || hit.target.id !== id) continue;
          if (link && (hit.link?.paragraph !== link.paragraph || hit.link.run !== link.run)) continue;
          return { ...this.toClient(x, y), exact: true };
        }
    return { ...this.toClient(b.x + b.w / 2, b.y + b.h / 2), exact: false };
  }

  /** Ponto do palco sem alvo de clique (o "qualquer lugar" do slide de fala), em px do cliente. */
  private freePoint(): { x: number; y: number } | null {
    const view = this.game?.view;
    if (!view) return null;
    const { w, h: hh } = this.project.stage;
    const tapAnywhere = view.slide.advance.tapAnywhere === true && !this.game?.paused;
    const r = this.stage.layer.getBoundingClientRect();
    const minTargetPt = (this.project.player.minTouchPx ?? 44) / (r.width / w || 1);
    for (const fy of [0.45, 0.3, 0.6, 0.15, 0.75, 0.9])
      for (const fx of [0.5, 0.3, 0.7, 0.15, 0.85, 0.05, 0.95]) {
        const x = w * fx;
        const y = hh * fy;
        if (!view.hitTest(x, y, { interaction: 'click', uiOnly: tapAnywhere, touch: true, minTargetPt }))
          return this.toClient(x, y);
      }
    return null;
  }

  destroy(): void {
    this.endMenuEntry();
    this.offlineJob?.abort.abort();
    if (this.profileSaveTimer) clearTimeout(this.profileSaveTimer);
    this.profileSaveTimer = null;
    if (this.floatTimer) clearInterval(this.floatTimer);
    this.floatTimer = null;
    this.textSheet?.dispose();
    this.dropTouchControls();
    this.vn?.destroy();
    this.vn = null;
    this.game?.destroy();
    this.audio?.destroy();
    for (const c of this.cleanups.splice(0)) c();
    this.ui?.destroy();
    this.stage?.destroy();
  }
}
