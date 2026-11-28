/**
 * Orquestrador do jogo no navegador: liga núcleo puro (estado, ações, timeline) ao
 * renderer, ao áudio, à entrada e ao armazenamento.
 *
 * CICLO DE UMA NAVEGAÇÃO (normativo; FORMATO §8.1 e §10, análise §4.4):
 *   0. chega um pedido de navegação (fim de lista de ações, toque, auto-avanço) — durante uma
 *      transição a entrada do jogador é ignorada (a pausa fica na fila);
 *   1. `onExit` do slide antigo (navegação pedida dentro dele é IGNORADA, com log); o sinal
 *      das listas ainda rodando no slide antigo é abortado (navegação acumulada descartada);
 *   2. resolver o destino (carregar o pedaço da seção se preciso — F5: e os da CADEIA de herança;
 *      a fonte devolve o slide RESOLVIDO, `source.ts`) e montar a visão nova com o mundo JÁ
 *      atualizado pelo `onExit` (aplicado DEPOIS da resolução, pela linhagem —
 *      `effectiveOverrideOf`); `view.ready()` (imagens decodificadas, fontes);
 *   3. transição de entrada (corte/esmaecer/Morph com `planMorph(…, visível)`/…; duração
 *      por `transitionDurationMs`) → descartar a visão antiga; mídia tocando com
 *      `playAcrossSlides > 1` passa para o canal "carry" e cada entrada de slide desconta 1;
 *   4. histórico (atual por último), visitados, `seen` no perfil; música (`bgm`: regras de
 *      `BgmCue`);
 *   5. INSTANTÂNEO DE ENTRADA (`state.entry`, antes do `onEnter`) e AUTOSAVE se
 *      `isAutosaveEligible` (slot `auto:<capítulo>`; nunca system/minigame/launcher nem
 *      entradas via gameOver/retry/load);
 *   6. `onEnter` (pulado UMA vez se veio de um save manual com `onEnterApplied`), módulo ou
 *      desafio (checkpoint implícito), timeline automática;
 *   7. esperar: toque (pipeline de `tapAnywhere`), ações dos objetos, `input`, escolhas,
 *      auto-avanço em PASSOS (`Advance`: `afterMs` desde o fim da transição; grupos `click`
 *      pendentes disparam antes de sair; a saída é sempre `resolveSequential(next)`),
 *      pré-carga dos próximos.
 * PAUSA: sobreposição (`Chapter.pauseSlide` ou nativa) por cima do slide CONGELADO — fora do
 * histórico, sem autosave, sem `onExit` no slide de baixo; `resume` fecha; navegação dentro
 * dela fecha e navega a partir do slide de baixo; `save` lá dentro grava o slide de baixo.
 * Overlays de vitória/game over recomeçam do estado base a cada entrada (não há estado de
 * animação persistido). Erro numa ação = registrado e ignorado.
 *
 * IMPLEMENTAÇÃO (T10): o orquestrador mora em `game-runtime.ts` (interno); este arquivo tem a
 * API pública (tipos, `createGame`; as fontes de slides moram em `source.ts` e saem daqui). Pontos de
 * projeto:
 * - Relógio do JOGO (`GameScheduler`): avança só fora da pausa; timeline, `afterMs`, `wait` e
 *   módulos do slide usam ele (a pausa congela tudo e nada reinicia). A sobreposição de pausa
 *   tem relógio próprio (tempo real), sem avanço do próprio slide.
 * - Ordem efetiva da entrada: montar → `ready()` (com teto `readyTimeoutMs`) → amostra t=0 da
 *   timeline (entradas começam ocultas) → transição → carry/descartar a visão antiga →
 *   `enterSlide` + `seen` + música + `slideEntered` → instantâneo + autosave → evento `slide` →
 *   `onEnter` (navegação dele vale depois) → checkpoint implícito + módulo/cartão → relógio do
 *   slide começa (t = 0 é o fim da transição + o `onEnter` síncrono) → pré-carga.
 * - Uma navegação por vez: pedido que chega durante outra é descartado (log), menos a pausa
 *   (fila). Entrada do jogador durante a transição é ignorada.
 * - Interface que exige resposta (mensagem modal, prompt, cartão de desafio) vem do player por
 *   `GameOptions.ui`; menus nativos e game over sem slide saem como eventos.
 */
import type {
  ChapterId,
  ExprValue,
  InputBinding,
  JsonValue,
  ModuleDecl,
  PlayerProfile,
  Project,
  ResolvedLine,
  ResolvedSlide,
  SaveData,
  SaveSlotId,
  Slide,
  SlideId,
} from '@vnbobo/format';
import type { AssetResolver, SlideView, Stage } from '@vnbobo/render';
import type { ModuleOutcome, NavigationRequest } from '../core/actions.ts';
import type { InputEvent } from '../core/input.ts';
import type { HostCapabilities } from '../core/menu.ts';
import type { LogicEvent } from '../core/logic.ts';
import type { ControlsOptions, GameModule, ScriptExports } from '../core/modules.ts';
import type { GameState } from '../core/state.ts';
import type { AudioEngine } from './audio.ts';
import type { PreloadImage } from './browser.ts';
import { GameRuntime } from './game-runtime.ts';
import type { ReplayState } from './revisit.ts';
import type { SlideSource, SlideSourceStats } from './source.ts';
import type { SaveStore } from './storage.ts';

export { GameStartError } from './game-runtime.ts';
/** F8 (S1, ganchos): o que o hospedeiro sabe fazer (`core/menu.ts`) e o estado da revisita (`revisit.ts`). */
export type { HostCapabilities } from '../core/menu.ts';
export type { ReplayState } from './revisit.ts';
/**
 * F6 (L02): a parte PÚBLICA da lógica do núcleo (`core/logic.ts`, puro) sai também por aqui — o barril não mudou
 * (`export *` deste arquivo; Pedido 1 da L02: `export * from './logic.ts'` no barril do núcleo — a mesma
 * ligação, sem conflito). `hudVisibleOn` = a regra "o HUD do capítulo aparece neste slide?" (o player e o
 * editor — HUD no palco e nas miniaturas, L08 — usam a MESMA).
 */
export {
  ChangeTracker,
  LogicSession,
  TimerRunner,
  conditionNow,
  hudVisibleOn,
  newCascade,
  sequenceSkip,
  testCondition,
  type ActiveWatch,
  type Cascade,
  type ChangeSet,
  type LogicEvent,
  type LogicHooks,
  type LogicSessionEnv,
} from '../core/logic.ts';
/** F6 (L02): scripts do projeto (puro — mesma regra do bloco acima; Pedido 1 da L02: `./scripts.ts` no barril do núcleo). */
export { isScriptDecl, scriptErrorPosition, scriptFunction, scriptModule } from '../core/scripts.ts';
/**
 * Fontes de slides (F5, P01: devolvem o slide RESOLVIDO — regras no topo de `source.ts`).
 * `createFetchSlideSource` (pedaços por `fetch`, LRU) e `resolvingSlideSource` (invólucro de uma fonte
 * em memória que devolve slides crus: prévia do editor, testes) usam o MESMO código.
 */
export {
  createFetchSlideSource,
  resolvingSlideSource,
  type FetchSlideSourceOptions,
  type ResolveSample,
  type ResolvingSlideSource,
  type SlideSource,
  type SlideSourceStats,
} from './source.ts';

/** Tempos de uma troca de slide (ms; aditivo, T10). */
export interface SlideTiming {
  /** Do pedido até o slide carregado (pedaço da seção). */
  fetchMs: number;
  /** `renderSlide`. */
  mountMs: number;
  /** `view.ready()` (imagens decodificadas, fontes). */
  readyMs: number;
  /** Transição. */
  transitionMs: number;
  /** Do pedido até o slide novo pronto para interação (antes do `onEnter`). */
  totalMs: number;
}

export type GameEvent =
  | {
      type: 'slide';
      slide: SlideId;
      from: SlideId | null;
      timing?: SlideTiming;
      /** F5 (P01, aditivo): a fala DESTE slide (resolvida: nome, cor, retrato, trechos). Ausente = sem fala. */
      line?: ResolvedLine;
      /**
       * F5: as falas visíveis no palco, da mais antiga para a atual (NVL/chat acumulam a página; ADV =
       * `[line]`). Ausente = nenhuma. O histórico (backlog) da P02 lê daqui.
       */
      lines?: readonly ResolvedLine[];
    }
  /**
   * F5 (P01, aditivo — gancho do Auto da P02): a fala do slide terminou de aparecer — o fim da máquina de
   * escrever e das entradas (o grupo automático da timeline), sozinha ou pelo toque que completa (`byTap`).
   * Uma vez por entrada de slide, só em slide de fala (`tapAnywhere`), no relógio do JOGO (a pausa
   * congela). Slide sem animação: logo depois da entrada.
   */
  | { type: 'lineComplete'; slide: SlideId; line?: ResolvedLine; byTap: boolean }
  /**
   * F5 (P01, aditivo — arbitragem toque × arrasto, para o histórico da P02): arrasto VERTICAL no palco com
   * o dedo (toque/caneta) além de `RUNTIME_CONFIG.swipeMinPx` e pelo menos `swipeAxisRatio` × o
   * deslocamento horizontal. Nunca vira toque ("qualquer lugar" ou objeto) e nunca sai num slide com
   * hover por arrasto (zona de início, objeto/trecho com `on.hover` de toque `drag`), de módulo, com a
   * pausa aberta ou durante uma navegação. `distance` em px de TELA.
   */
  | { type: 'swipe'; direction: 'up' | 'down'; distance: number; slide: SlideId }
  | { type: 'menu'; menu: string }
  /**
   * F8 (fechamento, aditivo): a AÇÃO `load` (um slot ou `latest` — o Continuar do título desenhado) vai entrar no
   * save `save`, logo antes do slide dele. O player começa a sessão do leitor e reconstrói o histórico de falas. Não
   * sai no `start({ save })` (quem chamou já sabe).
   */
  | { type: 'saveLoaded'; slot: string; save: SaveData }
  | { type: 'message'; text: string; style: 'toast' | 'modal' }
  /**
   * Registro (ações que falharam, avisos, `ctx.log` dos módulos/scripts). F6 (L02, aditivo): `source` = de onde
   * veio — o slide e o site das ações (`object.click:<id>`, `slide.timer:<id>`, `chapter.watch:<id>`…) ou o
   * arquivo:linha do script (o Console do editor torna clicável).
   */
  | { type: 'log'; level: 'debug' | 'info' | 'warn' | 'error'; message: string; source?: LogSource }
  /**
   * F6 (L02, aditivo — FORMATO §5.9.2 item 10): uma regra/temporizador DISPAROU (`fired: true`) ou foi avaliada
   * FALSA (`fired: false`, com o que espera em `waiting` e os valores de agora em `now`: "esperando Placar ≥ 3 —
   * agora 2"); `kind: 'advance'` = "Só deixar avançar quando…" segurando o avanço. O painel F2 da prévia e o
   * Console leem daqui.
   */
  | ({ type: 'trigger' } & LogicEvent)
  | { type: 'endShow' }
  | { type: 'saved'; slot: SaveSlotId }
  /**
   * Depois da F8 (plantão, aditivo): a AÇÃO `save` com slot foi recusada — `reason: 'title'` = o jogo está no título
   * desenhado (`Project.titleSlide`, PE36; o player mostra `TITLE_SAVE_REFUSED_TEXT`), `'replay'` = revisita em
   * andamento (F8.09), `'place'` (PE40) = capítulo que não grava (`isChapterSaveable`; o player mostra
   * `PLACE_SAVE_REFUSED_TEXT`). Sai logo depois do registro `warn` de sempre. O `Game.save` manual continua lançando o erro.
   */
  | { type: 'saveRefused'; slot: SaveSlotId; reason: SaveRefusalReason }
  /** Pausa aberta/fechada (aditivo, T10). `overlay` = `Chapter.pauseSlide` montado por cima. */
  | { type: 'pause'; open: boolean; overlay: boolean }
  /**
   * Depois da F8 (PE44 — aditivo): a ENTRADA num slide falhou porque o slide (o pedaço, a cadeia ou — PE43 — os pacotes
   * de mídia do `AssetResolver.prepare`) NÃO CARREGOU. Sai junto do registro `error` de sempre ("slide … não carregou:
   * …"), a cada tentativa. `network` = a causa parece ser a rede (`TypeError` do `fetch` ou `navigator.onLine === false`):
   * o player mostra UMA vez o aviso "sem conexão" (trilha BOOT). Slide apagado na versão nova (`SlideRemovedError`) não
   * emite.
   */
  | { type: 'loadFailed'; slide: SlideId; network: boolean }
  /**
   * Depois da F8 (PE47 — aditivo): uma NAVEGAÇÃO começou (`active: true`) ou terminou (`active: false`, com qualquer
   * desfecho: entrou, falhou, foi abandonada). Sai em PAR, uma vez por navegação aceita (a descartada por já haver outra
   * em andamento não emite); durante ela o runtime já ignora a entrada do jogador no slide da tela. O player usa para o
   * sinal de carga e a guarda dos toques numa TELA DE MENU (título desenhado, Carregar) durante uma entrada fria.
   */
  | { type: 'navigation'; active: boolean }
  /**
   * Depois da F8 (R1-04/PE52 — aditivo): a visão do slide que ENTRA ficou visível (a revelação, logo antes do 1º quadro da
   * transição), dentro de uma navegação (entre o par `navigation`). Antes dela a tela mostra o slide de antes (ou o
   * palco vazio); o player usa para o sinal de carga numa navegação que demora a partir de um slide comum.
   */
  | { type: 'reveal'; slide: SlideId }
  /** `gameOver` sem slide: o player mostra a tela nativa (aditivo, T10). */
  | { type: 'gameOver'; offerRetry: boolean }
  /** O jogo saiu do slide para uma tela do player (título/capítulos/carregar; aditivo, T10). */
  | { type: 'halt'; reason: 'title' | 'chapters' | 'load' };

/**
 * F6 (L02): ORIGEM de um registro (`GameEvent 'log'.source`): o slide/capítulo e o site das ações, ou o
 * arquivo:linha:coluna de um script do projeto (pilha do erro).
 */
export type LogSource =
  { slide?: SlideId; chapter?: ChapterId; site?: string } | { script: string; line?: number; column?: number };

/** Opções de um `prompt` (ação `prompt` ou `ModuleContext.ui.prompt`). */
export interface PromptRequest {
  title?: string;
  placeholder?: string;
  maxLength?: number;
  numeric?: boolean;
  password?: boolean;
}

/** Cartão de desafio "Vencer / Perder / Pular" (módulo não registrado ou modo história). */
export interface ChallengeCard {
  title: string;
  description?: string;
  module?: string;
  /** Resultados extras com nome (`outcomes`), além de vencer/perder/pular. */
  outcomes?: readonly string[];
}

/**
 * Depois da F8 (PE31): o pedido de CONFIRMAÇÃO nativa antes de uma saída que perde o que não foi salvo
 * (`MenuAction.confirm` em `title`/`chapters`, `NewGameAction.confirm`). O texto é do player, no idioma do jogo
 * (`Project.locale`): ex. "Voltar ao título? O progresso não salvo será perdido." / "Começar um jogo novo?".
 */
export interface ConfirmRequest {
  readonly kind: 'title' | 'chapters' | 'newGame';
}

/**
 * Interface do player que DEVOLVE resposta (aditivo, T10). Ausente: mensagens só no log,
 * prompt cancelado, cartão = pular.
 *
 * `signal` = o slide que pediu saiu (navegação, título, carregar): a interface FECHA a tela e
 * resolve como cancelada (mensagem: resolve; prompt: `null`; cartão: `null`). O jogo também deixa
 * de esperar sozinho quando o sinal aborta, então uma interface que o ignore não trava nada; a tela
 * só ficaria órfã. Cartão resolvido com `null` (fechado sem escolha) não roda resultado nenhum.
 */
export interface GameUi {
  /**
   * Depois da F8 (PE31): pergunta Sim/Não (diálogo nativo do player); `true` = seguir; `signal` abortado = `false`.
   * Ausente = o jogo segue sem perguntar (como antes).
   */
  confirm?(req: ConfirmRequest, signal?: AbortSignal): Promise<boolean>;
  message?(text: string, style: 'toast' | 'modal', ms?: number, signal?: AbortSignal): Promise<void>;
  prompt?(req: PromptRequest, signal?: AbortSignal): Promise<string | null>;
  challenge?(card: ChallengeCard, signal?: AbortSignal): Promise<ModuleOutcome | null>;
  /**
   * Controles de toque de um módulo (`ModuleContext.controls`); `null` remove. `opts.layout` (aditivo,
   * F2b): `row` | `split` | `dpad` — dica de disposição (ver `ControlsOptions`); desconhecida = `row`.
   */
  controls?(
    spec: Readonly<Record<string, string>> | null,
    press: (action: string, down: boolean) => void,
    opts?: ControlsOptions,
  ): void;
}

/** Relógio/agendador de quadros (injetável nos testes; padrão `requestAnimationFrame`). */
export interface GameScheduler {
  now(): number;
  frame(fn: (t: number) => void): { cancel(): void };
}

export interface GameOptions {
  project: Project;
  slides: SlideSource;
  stage: Stage;
  assets: AssetResolver;
  storage: SaveStore;
  audio: AudioEngine;
  /** Perfil do jogador já carregado (`SaveStore.profile()`); o jogo grava as mudanças. */
  profile: PlayerProfile;
  modules?: readonly GameModule[];
  /** Modo dev: F2, pular para slide, editar variáveis, vencer minigame. */
  devMode?: boolean;
  /** Semente do RNG (padrão: aleatória por partida, gravada no save). */
  seed?: string;
  // ---- aditivos (T10) ----
  /** Interface que devolve resposta (mensagem modal, prompt, cartão de desafio). */
  ui?: GameUi;
  /** Imagens de um slide para a pré-carga (`{url, w, h}`; o player usa o `BuildManifest`). */
  preloadImages?: (slide: Slide) => PreloadImage[];
  /** Agendador de quadros/relógio (testes). */
  scheduler?: GameScheduler;
  /** Teto de espera do `view.ready()` antes da transição (ms). Padrão 4000. */
  readyTimeoutMs?: number;
  /** Pula as transições (testes, captura). */
  skipTransitions?: boolean;
  /** Teclas (padrão `DEFAULT_BINDINGS` + `project.input.bindings`). */
  bindings?: Readonly<Record<string, InputBinding>>;
  /** Não liga teclado/ponteiro (testes que injetam `Game.input`). */
  attachInput?: boolean;
  /** Relógio de parede dos saves (`timestamp`). Padrão `new Date()`. */
  clock?: () => Date;
  // ---- aditivos (F5, P01 — ganchos do player de VN; a P02 não edita o `game-runtime.ts`) ----
  /**
   * O "pular" (`skip` segurado — Ctrl, ou o ⏩ do player injetando a ação) pode passar por este slide?
   * Consultado pelo pipeline do pular ANTES de cada passo (completar/`tapActions`); `false` = o pular PARA
   * aqui (o slide fica esperando o jogador). As paradas de sempre continuam valendo antes dele (escolha,
   * módulo, tela que espera resposta, fim do capítulo, slide sem `tapAnywhere`). Ausente = pula tudo (o
   * comportamento de antes). A P02 injeta "só o lido" com `info.seenBefore`.
   */
  canSkip?: (slide: SlideId, info: SkipInfo) => boolean;
  /**
   * Escala do texto de FALA do jogador (P02 "tamanho do texto"): vale para os objetos com `text.role`
   * `dialogue`/`speaker` (`RenderContext.textScale` — o render reajusta a caixa medindo no DOM e nunca
   * deixa transbordar). Padrão 1 (nada muda). `Game.setTextScale` troca no meio do jogo.
   */
  textScale?: number;
  // ---- aditivos (F6, L02 — marco 2) ----
  /**
   * Carregador dos SCRIPTS do projeto (`ModuleDecl.entry = "scripts/…"`, FORMATO §5.9.8), INJETADO por quem roda o
   * jogo: o player (L04) importa `game/scripts/<id>.js` do `BuildManifest.scripts` (mesma origem, `import()`); a
   * prévia do editor (L10) usa a rota do servidor local. Devolve as exportações do módulo (o namespace do
   * `import()`): a PADRÃO é o minigame (`GameModule` ou fábrica), as NOMEADAS são as funções de "Executar macro"
   * (`runScript`). O runtime chama 1× por módulo (cache; `Game.reloadScripts` esquece). Uma carga REJEITADA (sem
   * internet, queda de rede) vale só para a entrada de slide em que aconteceu: a próxima entrada de slide que usar o
   * módulo chama de novo (W16 — dois slides seguidos com o mesmo minigame: o 2º tenta de novo antes do cartão).
   * Ausente = os minigames de script viram o cartão Vencer/Perder/Pular e o `runScript` só registra. Nunca é chamado
   * para `builtin:`.
   */
  scripts?: ScriptLoader;
  // ---- aditivos (F8, S1 — ganchos) ----
  /**
   * O hospedeiro do jogo e o que ele sabe fazer (`GameHost`; o menu `quit` — F8.04 — depende de `capabilities.quit`).
   * Ausente = o site (`{ capabilities: {} }`).
   */
  host?: GameHost;
}

/**
 * F8 (S1, gancho `host.capabilities`): o HOSPEDEIRO do jogo — o site (nada além da página) ou o pacote Windows (F8.10:
 * sabe sair). Ausente = `{ capabilities: {} }`.
 */
export interface GameHost {
  readonly capabilities: Readonly<HostCapabilities>;
}

/** F6 (L02): carregador de um módulo de SCRIPT do projeto (ver `GameOptions.scripts`). */
export type ScriptLoader = (decl: ModuleDecl) => Promise<ScriptExports>;

/** O que o `canSkip` recebe (F5, P01). */
export interface SkipInfo {
  /** O slide já tinha sido visto ANTES desta entrada (`PlayerProfile.seen` de antes de entrar). */
  seenBefore: boolean;
  /** A fala do slide (resolvida), se houver. */
  line: ResolvedLine | null;
  /** O slide resolvido na tela. */
  slide: Slide;
  /** O slide tem um campo de texto (`control textInput`) — a P02 para o pular aqui. */
  hasTextInput: boolean;
}

/** Resultado de `Game.advance` (F5, P01). */
export type AdvanceResult = 'completed' | 'advanced' | 'blocked';

export interface Game {
  readonly state: Readonly<GameState>;
  /**
   * Começa: novo jogo, a partir de um save, ou direto num slide (dev). REJEITA com `GameStartError`
   * quando termina sem slide nenhum na tela (o 1º slide não carregou — rede instável/offline —, não
   * existe ou não montou): o jogo volta a ficar parado e o player oferece "Tentar de novo" (aceitação
   * da F0; antes ficava uma tela preta sem saída). Abandonado por `halt` (o jogador saiu pela pausa
   * enquanto carregava) resolve sem erro.
   */
  start(from?: {
    save?: SaveData;
    slide?: SlideId;
    chapter?: { id: ChapterId; mode: 'start' | 'continue' | 'replay' };
  }): Promise<void>;
  goto(slide: SlideId): Promise<void>;
  /**
   * Pausa como SOBREPOSIÇÃO: congela timeline/módulo/áudio; nada reinicia ao voltar. Sem slide na
   * tela (o 1º ainda carregando), abre a pausa NATIVA na hora (menu `pause`) — "Sair para o título"
   * (`halt`) abandona o carregamento; o slide que chegar antes entra congelado por baixo dela.
   */
  pause(): void;
  resume(): void;
  /**
   * Save manual (estado atual, `onEnterApplied: true`). No slot do autosave (`auto…`) grava o instantâneo de ENTRADA
   * (FORMATO §10.1), a não ser com `opts.current` (W17, codigo-02): o estado ATUAL também no `auto…` — o "Atualizar"
   * da versão nova recarrega a página no meio do slide e o "Continuar" tem de voltar com o que o jogador fez nele (a
   * compra da loja); carregar não roda o `onEnter` de novo (`onEnterApplied: true`, como o save manual carregado).
   */
  save(slot: SaveSlotId, opts?: { current?: boolean }): Promise<SaveData>;
  /**
   * Mostra um slide parado para captura (ferramenta de fidelidade): sem transição,
   * `static` = sem timeline (igual ao export do PowerPoint), `end` = fim da timeline auto.
   */
  still(slide: SlideId, mode: 'static' | 'end'): Promise<void>;
  on(listener: (e: GameEvent) => void): () => void;
  destroy(): void;
  // ---- aditivos (T10) ----
  /** Pausa aberta (sobreposição ou nativa). */
  readonly paused: boolean;
  /** O jogo está fora de um slide (título/capítulos do player, antes de `start`). */
  readonly halted: boolean;
  /** Slide atual (o de BAIXO, com a pausa aberta). */
  readonly slide: Slide | null;
  /** Visão atual (a da sobreposição de pausa, quando aberta). */
  readonly view: SlideView | null;
  /**
   * W18 (aditivo): a visão do HUD do capítulo (`Chapter.hud`) NA TELA agora — montada e visível no slide atual —, ou
   * `null`. O player tira o ❚❚ de cima dos botões dela (a Mochila do Inventário nasce no canto do ❚❚).
   */
  readonly hudView: SlideView | null;
  /**
   * Navegação pedida pela interface do player (retry, load, startChapter, newGame, endShow…). Com o
   * jogo parado, rejeita com `GameStartError` como o `start` se nada entrar; com um slide na tela, o
   * slide continua jogável e o jogador é avisado (toast).
   */
  request(req: NavigationRequest): Promise<void>;
  /**
   * Sai do slide para uma tela do player (roda o `onExit`, para a música); `start` volta. Abandona a
   * navegação em andamento. Emite `halt` também quando o jogo andava sem slide (1º carregando).
   */
  halt(reason?: 'title' | 'chapters' | 'load'): Promise<void>;
  /** Injeta um evento de entrada (bot, testes, replay). */
  input(e: InputEvent): void;
  /** Toque "em qualquer lugar" (botão da interface/bot): o mesmo pipeline do toque no palco. */
  tap(): void;
  /** Grava agora o autosave e o perfil pendentes (app indo para o segundo plano). */
  flush(): Promise<void>;
  /** Erros registrados (ações que falharam, assets ausentes). */
  errors(): string[];
  /** Diagnóstico (testes de desempenho e vazamento). */
  stats(): GameStats;
  /** Variável (painel dev) — escreve no estado vivo. */
  setVar(name: string, value: JsonValue): void;
  /**
   * Modo dev (`devMode`): "vencer minigame" — o cheat U oficial (DECISOES #16): o módulo rodando (na
   * pausa, se houver; senão no slide) recebe `devWin` e termina com `win` (as ações do resultado rodam
   * normalmente). Devolve `false` fora do modo dev ou sem módulo rodando. Aditivo (F2b; bot de
   * playthrough e painel dev).
   */
  devWinModule(): boolean;
  // ---- aditivos (F5, P01 — ganchos do player de VN) ----
  /**
   * O slide atual RESOLVIDO completo (fala, falas da página, cadeia, layout, objetos do layout); `null` sem
   * slide. `resolved.slide` é o `slide` acima. A P02 lê as vagas daqui (menu rápido fora delas, modo leitura).
   */
  readonly resolved: ResolvedSlide | null;
  /**
   * O MESMO pipeline do toque "em qualquer lugar", chamado direto (sem a fila de entrada — o Auto da P02):
   * com a fala ainda aparecendo, completa (`'completed'`); completa, roda as `tapActions` (`'advanced'`).
   * `'blocked'` (nada feito): fora de um slide de fala (`tapAnywhere`), com escolhas no slide, módulo
   * rodando, tela que espera resposta (prompt, mensagem modal, cartão), pausa aberta, navegação em
   * andamento ou antes do relógio do slide começar.
   */
  advance(): AdvanceResult;
  /**
   * Instantâneo de ENTRADA do slide atual (o mesmo que o autosave grava: `snapshotSave(…, 'entry')`), SEM
   * gravar; `null` sem jogo/slide. Slot `rollback`. A P02 guarda um por fala para o "voltar fala".
   */
  snapshot(): SaveData | null;
  /**
   * "Voltar fala": volta ao instantâneo (de ENTRADA — `snapshot()`) restaurando TUDO (variáveis, mundo,
   * pilha, histórico, música), como um carregar (`restoreSave`; o `onEnter` roda de novo sobre o estado
   * de antes dele). Só o tempo de jogo continua contando. Rejeita com `GameStartError` como o `start` se
   * nada entrar (o slide atual continua na tela).
   */
  rollback(snapshot: SaveData): Promise<void>;
  /** Troca a escala do texto de fala (ver `GameOptions.textScale`) no slide atual e nos seguintes. */
  setTextScale(scale: number): void;
  /**
   * R1 (F7, aditivo): versão nova publicada no meio do jogo (`version-recovery.ts`) — o jogo passa a navegar pelo
   * projeto novo (índice, variáveis); o estado vivo é reconciliado NO LUGAR como num carregar (`adoptVersionState`),
   * sem trocar o slide que está na tela.
   */
  adoptProject?(project: Project): void;
  // ---- aditivos (F6, L02 — marco 2: o Console e a recarga da prévia, L10) ----
  /**
   * Valor de uma expressão da LINGUAGEM DO FORMATO no estado de agora, no contexto do slide atual (`Placar + 1`,
   * `has(Itens, "chave")`, `table("loja", "x", "preco")`, `slideTime()`): o Console da prévia. Lança
   * (`ExprSyntaxError`/`ExprEvalError`) se for inválida ou falhar. Nunca JavaScript (sem `eval`).
   */
  evaluate(expr: string): ExprValue;
  /**
   * Recarga dos scripts (F5 com recarga — a prévia salvou um script): esquece os módulos carregados (`ids`, ou
   * todos) e, se o slide atual usa um deles (`module`/`challenge.module`), REENTRA o slide pelo instantâneo de
   * entrada (variáveis e mundo de antes do `onEnter`, como o "voltar fala"); slide sem o módulo = só troca o registro.
   */
  reloadScripts(ids?: readonly string[]): Promise<void>;
  // ---- aditivos (F8, S1 — ganchos) ----
  /**
   * A revisita em andamento (`revisit.ts`; F8.09 implementa `startChapter` `mode: 'replay'`): com ela ativa nada é
   * gravado e o Salvar fica desabilitado (F8.06). Hoje sempre `{ active: false }`.
   */
  replayState?(): ReplayState;
  // ---- aditivos (depois da F8, PE40 — S0 do plantão; a trilha RUNTIME implementa) ----
  /**
   * Gravar AGORA (o estado do jogo: o slide de BAIXO com a pausa aberta) seria recusado? `null` = grava; senão o
   * motivo (`SaveRefusalReason`, a MESMA decisão de `save`/`saveFromAction`). Síncrono: o player desliga o Salvar
   * da pausa nativa e do ≡, e mostra o aviso do F5, sem tentar gravar. Jogo parado ou sem estado = `null` (nada a
   * gravar; quem chama já não oferece). Ausente (runtime de antes) = o player usa só as regras dele (PE36).
   */
  saveBlock?(): SaveRefusalReason | null;
}

export interface GameStats {
  slideChanges: number;
  frames: number;
  lastTiming: SlideTiming | null;
  /** Visões montadas agora (deve ser 1, ou 2 com a pausa; F6: +1 com o HUD do capítulo). */
  mountedViews: number;
  /** Listas de ações rodando. */
  runningLists: number;
  /** Esperas (`wait`) pendentes. */
  pendingTimers: number;
  /** F5 (P01, aditivo): diagnóstico da fonte de slides (cache do resolvedor, pedaços vivos), se ela tiver. */
  source?: SlideSourceStats;
}

/**
 * Depois da F8 (PE40, S0 do plantão): por que gravar AGORA seria recusado — `title` (no `Project.titleSlide`, PE36),
 * `replay` (revisita, F8.09), `place` (capítulo que não grava: `isSaveablePlace` do formato). Ordem de precedência:
 * `replay`, `title`, `place`.
 */
export type SaveRefusalReason = 'title' | 'replay' | 'place';

/** Cria o jogo (não começa: chame `start`). */
export function createGame(opts: GameOptions): Game {
  return new GameRuntime(opts);
}
