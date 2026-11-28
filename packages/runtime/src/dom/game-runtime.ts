/**
 * Implementação do jogo no navegador (`createGame`) — INTERNO (o barril exporta só
 * `game.ts`). Regras normativas e ordem do ciclo: topo de `game.ts`. Dono: T10.
 */
import {
  buildProjectIndex,
  collectAssetIds,
  collectImageRefs,
  compileExpr,
  type ConfirmKind,
  effectiveOverrideOf,
  forEachAction,
  hasF5Fields,
  isTruthy,
  parseTemplate,
  renderTemplate,
  resolveSequential,
  tapAdvances,
  type Action,
  type AssetId,
  type BgmCue,
  type Chapter,
  type ChapterId,
  type CompiledExpr,
  type EntryVia,
  type EvalContext,
  type ExprValue,
  type InputBinding,
  type JsonObject,
  type JsonValue,
  type MediaObject,
  type MediaSpec,
  type ModuleDecl,
  type ObjectId,
  type ObjectRef,
  type PlayerProfile,
  type PlayerSettings,
  type Project,
  type ProjectIndex,
  type Rect,
  type ResolvedSlide,
  type SaveData,
  type SceneObject,
  type SaveSlotId,
  type Slide,
  type SlideId,
  type TemplatePart,
  type TrackId,
  type VariableDef,
  type WorldOverride,
  type WorldState,
  applyToPoint,
  multiply,
  objectMatrix,
  type Matrix2D,
  type Point,
  type ImageRef,
} from '@vnbobo/format';
import {
  renderSlide,
  type AssetResolver,
  type ObjectHandle,
  type RenderContext,
  type SlideView,
  type Stage,
} from '@vnbobo/render';
import {
  createEvalContext,
  runActions,
  sequentialRequest,
  type ActionContext,
  type ActionHost,
  type CancelSignal,
  type ModuleOutcome,
  type NavigationRequest,
} from '../core/actions.ts';
import { DEFAULT_BINDINGS, RUNTIME_CONFIG } from '../core/config.ts';
import { effectAllowed, prefsSlide } from '../core/effect-filter.ts';
import { endShowDestination } from '../core/end.ts';
import { createActionRepeater, createInputState, type InputEvent, type InputFrame } from '../core/input.ts';
import {
  LogicSession,
  TimerRunner,
  hudVisibleOn,
  sequenceSkip,
  testCondition,
  conditionNow,
  usesSlideTime,
  type Cascade,
} from '../core/logic.ts';
import { menuEffect, quitlessSlide, type HostCapabilities, type MenuName } from '../core/menu.ts';
import type { GameModule, ScriptApi, ScriptExports } from '../core/modules.ts';
import { planMorph } from '../core/morph.ts';
import { onChoiceActivated, onSlideEntered, passageVersion } from '../core/passage.ts';
import {
  ScriptStoppedError,
  guardScriptApi,
  isScriptDecl,
  scriptErrorPosition,
  scriptFunction,
  scriptModule,
} from '../core/scripts.ts';
import { createRng, restoreRng, type Rng } from '../core/rng.ts';
import { restoreSave, snapshotSave } from '../core/save.ts';
import { describeSensitiveSwap, sensitiveContextOf, sensitiveSlide, type SensitiveContext } from '../core/sensitive.ts';
import {
  baseVisible,
  enterSlide,
  makeCheckpoint,
  newGameState,
  retryState,
  takeEntrySnapshot,
  type GameState,
} from '../core/state.ts';
import {
  compileTimeline,
  createSlideClock,
  sampleTimeline,
  type CompiledTimeline,
  type SlideClock,
  type TargetKey,
} from '../core/timeline.ts';
import type { AudioEngine, CarryOptions } from './audio.ts';
import { attachInput, createPreloader, runTransition, type PreloadImage, type Preloader } from './browser.ts';
import { renderMotion, transitionPrefs } from './effect-prefs.ts';
import {
  ChoiceRefit,
  choiceFitApplies,
  choiceTargetScale,
  choiceTargetSlide,
  choiceVisibility,
  uiTouchView,
} from './choice-targets.ts';
import { nextFrame, nowMs } from './frame.ts';
import type {
  AdvanceResult,
  ChallengeCard,
  Game,
  GameEvent,
  GameHost,
  GameOptions,
  GameScheduler,
  GameStats,
  GameUi,
  LogSource,
  SaveRefusalReason,
  ScriptLoader,
  SkipInfo,
  SlideTiming,
} from './game.ts';
import { startModule, type ModuleRun } from './module-host.ts';
import { RevisitSession, planStartChapter, type ReplayState } from './revisit.ts';
import { GameSaves } from './saves.ts';
import type { SlideSource } from './source.ts';
import { SlideRemovedError, adoptVersionState } from './version-recovery.ts';
import type { SaveStore } from './storage.ts';

/**
 * Aviso quando o próximo slide não carregou SEM internet (`navigator.onLine === false` — W7, aceitação dos
 * jogos): o antigo dizia só "Não foi possível carregar o próximo slide." e o jogador não sabia que era a rede.
 */
export const NEXT_SLIDE_OFFLINE_TEXT =
  'Sem internet: o próximo slide não carregou. Tente de novo quando a conexão voltar — ou baixe o capítulo em Capítulos para jogar sem internet.';

/**
 * W17 (J01): o slide do save carregado não existe mais nesta versão do jogo (apagado sem redirecionamento) — o jogo
 * continua no último slide visto que ainda existe (ou no início do capítulo) e AVISA, em vez de recomeçar calado.
 */
const SAVE_RELOCATED_TEXT =
  'O jogo mudou desde este save e o ponto onde você parou não existe mais: você continua no trecho mais perto dele.';

// ---------------------------------------------------------------------------
// Tipos internos
// ---------------------------------------------------------------------------

/** Pedidos internos além dos do intérprete. */
type Req =
  | NavigationRequest
  /** `rollback`: o "voltar fala" (F5) — não é um CARREGAR (não mexe no autosave). */
  | { kind: 'save'; save: SaveData; rollback?: true }
  | { kind: 'startAt'; slide: SlideId }
  | { kind: 'begin' };

interface EntryPlan {
  state: GameState;
  target: SlideId;
  via: EntryVia;
  /** Save manual carregado: o `onEnter` não roda (uma vez). */
  skipOnEnter: boolean;
  /** O estado foi trocado (load/retry/newGame/startChapter): a música do estado vale sem `bgm`. */
  fresh: boolean;
  /** Para o carry (endShow, startChapter, newGame, load). */
  stopCarry: boolean;
  /**
   * W15 (pedido 6 da L11): entrada por CARREGAR um save (Carregar, Continuar, `load`, `retry` sem checkpoint — não o
   * "voltar fala"): o autosave do capítulo passa a ser ESTE ponto (FORMATO §10.1), senão recarregar a página logo
   * depois e "Continuar" voltava ao automático de ANTES do Carregar.
   */
  loaded?: { label?: string };
  /** F8.09: a marca da revisita (`revisit.ts`; só é carregada até o `commitEntry`). */
  revisit?: unknown;
}

type Plan =
  | { kind: 'enter'; build: () => EntryPlan }
  /**
   * `finished` (W19, fechamento — pedido 3 do grupo editor): o `endShow` do FIM de um capítulo que volta à tela de
   * título — o autosave dele (o slide do fim) sai, senão "Continuar" voltava ao fim e o toque, ao título (laço).
   */
  | { kind: 'title'; finished?: ChapterId }
  | { kind: 'gameOver'; offerRetry: boolean }
  | { kind: 'menu'; menu: 'load' };

/**
 * Como terminou uma navegação (interno): `entered` = slide novo na tela; `title`/`gameOver`/`menu` =
 * tela do player; `failed` = nada mudou (sem plano, slide que não carregou ou não montou);
 * `abandoned` = abortada no meio por `halt`/`destroy` ou por um `start` que a substituiu (quem abortou
 * é dono do estado — ninguém é avisado); `dropped` = descartada porque outra estava em andamento.
 */
type NavOutcome = 'entered' | 'title' | 'gameOver' | 'menu' | 'failed' | 'abandoned' | 'dropped';

/**
 * `Game.start`/`Game.request` terminaram SEM slide nenhum na tela (aceitação da F0): o 1º slide não
 * carregou (rede instável; offline sem o pedaço no cache), não existe, ou não montou. O jogo volta a
 * ficar parado (`halted`) e o player oferece "Tentar de novo". Exportado pelo barril via `game.ts`.
 */
export class GameStartError extends Error {
  /** Slide que não entrou (quando se sabe). */
  readonly slide: SlideId | null;
  constructor(message: string, slide: SlideId | null) {
    super(message);
    this.name = 'GameStartError';
    this.slide = slide;
  }
}

/** A navegação foi abandonada (`halt`/`destroy` no meio dela): não é falha, ninguém é avisado. */
class NavigationAbandoned extends Error {
  constructor() {
    super('navegação abandonada');
    this.name = 'NavigationAbandoned';
  }
}

/** A promessa, ou rejeição `NavigationAbandoned` assim que o sinal abortar (o pedido segue no cache). */
function unlessAbandoned<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.reject(new NavigationAbandoned());
  }
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => {
      p.catch(() => undefined);
      reject(new NavigationAbandoned());
    };
    signal.addEventListener('abort', abort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', abort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

interface Timer {
  due: number;
  domain: 'game' | 'real';
  resolve: () => void;
}

type PartRef = { handle: ObjectHandle; part?: HTMLElement };

const READY_TIMEOUT_MS = RUNTIME_CONFIG.readyTimeoutMs;
/** Aviso do toque num objeto cujas ações são todas `unsupported` (recurso de uma fase posterior). */
const UNSUPPORTED_TEXT = 'Disponível numa próxima versão.';
const PROFILE_SAVE_DEBOUNCE_MS = 1000;
const ERRORS_LIMIT = 500;
/**
 * Canal da mídia de SLIDE (volumes "Música" × "Efeitos" das Configurações): `loop` = música;
 * `playAcrossSlides > 1` com duração ≥ este valor (s) = música; o resto = efeito. Nos 3 jogos
 * os efeitos levados entre slides têm ≤ 15 s e as músicas sem `loop` ≥ 60 s.
 */
const MEDIA_MUSIC_MIN_S = 30;

const EMPTY_INHERITED: ResolvedSlide['inherited'] = new Map();
const EMPTY_LAYOUT_OBJECTS: ResolvedSlide['layoutObjects'] = new Set();

/** Resolvido de um slide sem nada da F5 (fonte antiga, sem `resolved`): o próprio slide, sem fala. */
function plainResolved(slide: Slide): ResolvedSlide {
  return {
    slide,
    chain: [slide.id],
    layout: null,
    behavior: null,
    line: null,
    lines: [],
    inherited: EMPTY_INHERITED,
    layoutObjects: EMPTY_LAYOUT_OBJECTS,
    issues: [],
  };
}

/** Um slide montado (o atual, ou a sobreposição de pausa, ou a captura `still`). */
class SlideRun {
  readonly slide: Slide;
  /** F5: o resolvido completo (fala, falas da página, objetos do layout). */
  readonly resolved: ResolvedSlide;
  readonly view: SlideView;
  readonly overlay: boolean;
  /** F5 (`canSkip`): o slide já tinha sido visto ANTES desta entrada. */
  seenBefore = false;
  /** F5: o evento `lineComplete` já saiu nesta entrada. */
  completeSent = false;
  /** F5: a fala foi completada por um toque/`confirm`/`advance` (não sozinha). */
  tapCompleted = false;
  /** Handles por ID da LINHAGEM (`aliases` das cópias desvinculadas; preguiçoso). */
  private aliasIndex: Map<ObjectId, ObjectHandle[]> | null = null;
  abort = new AbortController();
  /** O `onExit` já rodou (game over nativo deixa o slide montado; o retry não roda de novo). */
  exited = false;
  readonly evalCtx: EvalContext;
  readonly host: ActionHost;
  readonly media: ObjectHandle[] = [];
  readonly applied = new Map<TargetKey, string>();
  readonly parts = new Map<TargetKey, PartRef | null>();
  readonly geom = new Map<TargetKey, Rect>();
  tl: CompiledTimeline | null = null;
  clock: SlideClock | null = null;
  /** O relógio do slide já começou (fim da transição + `onEnter`). */
  started = false;
  /** Velocidade do relógio do slide (preferência "velocidade do texto" nos slides de fala). */
  speed = 1;
  /** Origem do relógio (no domínio de tempo da visão: jogo ou real). */
  t0 = 0;
  dirty = true;
  settled = false;
  /** Amostrar até este instante (sequência interativa disparada). */
  forceUntil = 0;
  choice = -1;
  module: ModuleRun | null = null;
  /**
   * W17 (erick-01): módulos/cartões do slide EM ANDAMENTO — do pedido (a carga do script, o cartão na tela) até o
   * resultado (as ações dele inclusive, no módulo do próprio slide). Enquanto > 0, o toque "em qualquer lugar", o
   * `confirm` e o pular não avançam o slide: só o RESULTADO do módulo navega (FORMATO §5.5).
   */
  moduleBusy = 0;
  /**
   * W18 (celular-06, fechamento): os ▶ das vagas `advance` do layout escondidos enquanto o minigame/cartão do slide
   * segura o toque (`syncAdvanceSlots`); `null` = nada segurado.
   */
  advanceHeld: ObjectHandle[] | null = null;
  /**
   * W17 (AMIGO-01): o autosave desta ENTRADA (o instantâneo de antes do `onEnter`, calculado na entrada), gravado só
   * quando o slide ASSENTA (`settleEntry`). `null` = slide sem autosave (ou já entregue).
   */
  entryAutosave: { save: SaveData; afterLoad: boolean } | null = null;
  /**
   * W17 (AMIGO-01): a entrada ASSENTOU — o `onEnter` (e as Regras da entrada) terminou SEM sair do slide: o jogador
   * ganhou o controle aqui. Um slide que navega na hora pelo "Ao entrar" (o "se… senão ir para" que decide) nunca
   * assenta: não vira autosave nem ponto de volta de uma derrota.
   */
  entrySettled = false;
  /** W17 (J07): o minigame em andamento foi descartado para dar lugar ao cartão ("Pular minigames" ligado no meio). */
  toCard = false;
  lists = 0;
  pausedMedia: HTMLMediaElement[] = [];
  disposed = false;
  // ---- F6 (L02) ----
  /** É o HUD do capítulo (`Chapter.hud`): camada por cima do slide, sem avanço/regras/temporizadores próprios. */
  hud = false;
  /** Temporizadores do slide (só o slide atual; o HUD e a pausa não têm). */
  timers: TimerRunner | null = null;
  /** O auto-avanço terminou com "Só deixar avançar quando…" falsa: esperando ela ficar verdadeira. */
  exitWaiting = false;
  /** O aviso dessa espera já saiu (1× por entrada). */
  exitWarned = false;
  /** Algo na tela depende de `slideTime()` (`meter`, rótulos, condições, `imageExpr`): reavalia a cada quadro. */
  perFrame = false;
  /** Objetos com "Trocar imagem conforme…" (`imageExpr`) — a imagem inválida é registrada 1×. */
  imageExprs: ObjectId[] = [];
  /** F6 (m2): o módulo do slide montado ANTES da transição (`GameModule.mountBeforeTransition`) — o resultado. */
  earlyModule: Promise<ModuleOutcome | null> | null = null;
  /** F6 (m2): hospedeiros das FUNÇÕES de script (`runScript`) por módulo — desfeitos quando o slide sai. */
  readonly scriptHosts = new Map<string, ModuleRun>();

  constructor(resolved: ResolvedSlide, view: SlideView, overlay: boolean, evalCtx: EvalContext, host: ActionHost) {
    this.slide = resolved.slide;
    this.resolved = resolved;
    this.view = view;
    this.overlay = overlay;
    this.evalCtx = evalCtx;
    this.host = host;
    for (const h of view.objects.values()) if (h.object.kind === 'media') this.media.push(h);
  }

  /**
   * Handles que respondem por `ref` PELA LINHAGEM (F5, `answersToId`): as cópias desvinculadas cujo
   * `aliases` tem o ID — o `hide <ID do original>` que roda no slide desvinculado acha a cópia.
   */
  byAlias(ref: ObjectId): readonly ObjectHandle[] {
    if (!this.aliasIndex) {
      const idx = new Map<ObjectId, ObjectHandle[]>();
      for (const h of this.view.objects.values())
        for (const a of h.object.aliases ?? []) {
          const list = idx.get(a);
          if (list) list.push(h);
          else idx.set(a, [h]);
        }
      this.aliasIndex = idx;
    }
    return this.aliasIndex.get(ref) ?? [];
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * PE43 (S0 do plantão): os assets que MONTAR este slide pode pedir ao resolvedor — os do slide resolvido
 * (`collectAssetIds`: objetos — os do layout já estão nele —, fundo, ações, sobrescritas) e as imagens trocadas no
 * MUNDO (`WorldOverride.image`, que valem também neste slide). Entrada do `AssetResolver.prepare`.
 */
function mountAssetIds(r: { slide: Slide }, world: WorldState | null | undefined): Set<AssetId> {
  const out = collectAssetIds(r.slide);
  for (const ov of Object.values(world?.objects ?? {})) if (ov.image) out.add(ov.image);
  for (const ov of Object.values(world?.identities ?? {})) if (ov.image) out.add(ov.image);
  return out;
}

/**
 * PE54 (STAGE, f8m): uma imagem VISÍVEL na entrada, em qualquer nível da árvore, com a fração do palco que a parte dela
 * dentro do palco cobre (`cover`, 0..1). Anda a árvore numa passada com a matriz acumulada `multiply(pai,
 * objectMatrix(o))` (posição — com `WorldOverride.x/y` —, rotação, espelho; a escala do grupo já vem resolvida nos
 * filhos). Visível = o objeto e todos os grupos acima passam no `entryVisible` (PE55: o predicado único; ver lá). Um
 * grupo com `raster` válido é UMA imagem (a do raster, na caixa dele) e não desce. `obj` = o objeto de imagem (ou o
 * grupo do raster), para distinguir duas imagens do mesmo asset. PE55 (WAIT, f8n): `ref` = a `ImageRef` que a MONTAGEM
 * vai pedir ao resolvedor (a do objeto; com a imagem trocada no mundo, só o asset e o `alpha`, como o render).
 */
interface StageImage {
  asset: AssetId;
  cover: number;
  obj: SceneObject;
  ref: ImageRef;
}

const MATRIX_ID: Matrix2D = [1, 0, 0, 1, 0, 0];

/**
 * PE55 (WAIT, f8n): opções do `entryHoldAssetIds` (retrocompatível: sem elas, a regra de antes). `evaluate` = o
 * avaliador das condições `visibleWhen` na entrada (o runtime passa um SEM consumir o RNG do jogo); expressão que falha
 * conta como `false` (não visível, como sem avaliador).
 */
export interface EntryHoldOptions {
  evaluate?(expr: string): boolean;
}

/**
 * PE55 (WAIT, f8n; pendência do PE54): os objetos que são alvo (`Effect.target.object`) de um efeito de ENTRADA
 * (`class: 'entr'`) que só toca DEPOIS de um passo — os grupos de `timeline.main` a partir do 1º `trigger: 'click'` e
 * toda `timeline.interactive`. Não estão na tela na revelação: não seguram nada. Os de `entr` da abertura automática
 * (os grupos `auto` antes do 1º `click`) entram logo depois da transição e CONTINUAM contando (um alvo das duas listas
 * conta).
 */
function steppedEntranceTargets(slide: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const tl = slide.timeline;
  if (!tl) return out;
  const opening = new Set<ObjectId>();
  let stepped = false;
  for (const g of tl.main) {
    if (g.trigger === 'click') stepped = true;
    for (const ef of g.effects) if (ef.class === 'entr') (stepped ? out : opening).add(ef.target.object);
  }
  for (const s of tl.interactive ?? [])
    for (const g of s.groups) for (const ef of g.effects) if (ef.class === 'entr') out.add(ef.target.object);
  for (const id of opening) out.delete(id);
  return out;
}

function inSet(o: Pick<SceneObject, 'id' | 'aliases'>, ids: ReadonlySet<ObjectId>): boolean {
  if (!ids.size) return false;
  if (ids.has(o.id)) return true;
  for (const a of o.aliases ?? []) if (ids.has(a)) return true;
  return false;
}

/**
 * PE55 (WAIT, f8n; pendência do PE54): o predicado ÚNICO de "visível na entrada" (do objeto em si; os grupos acima
 * passam pelo mesmo). Com avaliador: `baseVisible(o, mundo, visibleWhen avaliado)` — `visibleWhen` falso vence até o
 * mundo mostrando; verdadeiro conta. Sem avaliador (a regra de antes): `effectiveOverrideOf(mundo, o)?.visible` e, sem
 * mudança no mundo, `hidden` falso e SEM `visibleWhen` (não há contexto: a regra do `saveThumbAsset`).
 */
function entryVisible(o: SceneObject, world: WorldState | null | undefined, opts: EntryHoldOptions): boolean {
  if (opts.evaluate) {
    let when: boolean | undefined;
    if (o.visibleWhen !== undefined) {
      try {
        when = opts.evaluate(o.visibleWhen) === true;
      } catch {
        when = false;
      }
    }
    return world ? baseVisible(o, world, when) : when !== false && o.hidden !== true;
  }
  const ov = world ? effectiveOverrideOf(world, o) : undefined;
  return ov?.visible ?? (o.hidden !== true && o.visibleWhen === undefined);
}

/** PE55: a `ImageRef` da montagem de um objeto de imagem (a troca do mundo como no `imageRef` do render). */
function mountedImageRef(o: Extract<SceneObject, { kind: 'image' }>, swap: AssetId | undefined): ImageRef {
  const ref = o.image;
  if (swap === undefined || swap === ref.asset) return ref;
  return ref.alpha !== undefined ? { asset: swap, alpha: ref.alpha } : { asset: swap };
}

function stageImages(
  slide: Slide,
  stage: { w: number; h: number },
  world?: WorldState | null,
  opts: EntryHoldOptions = {},
  skip: ReadonlySet<ObjectId> = new Set(),
): StageImage[] {
  const out: StageImage[] = [];
  const area = stage.w * stage.h;
  if (!(area > 0)) return out;
  const walk = (objects: readonly SceneObject[], parent: Matrix2D): void => {
    for (const o of objects) {
      if (o.kind !== 'image' && o.kind !== 'group') continue;
      if (inSet(o, skip) || !entryVisible(o, world, opts)) continue;
      const ov = world ? effectiveOverrideOf(world, o) : undefined;
      const m = multiply(
        parent,
        objectMatrix(ov?.x !== undefined || ov?.y !== undefined ? { ...o, x: ov.x ?? o.x, y: ov.y ?? o.y } : o),
      );
      if (o.kind === 'image') {
        const ref = mountedImageRef(o, ov?.image);
        out.push({ asset: ref.asset, cover: coverOf(m, { x: 0, y: 0, w: o.w, h: o.h }, stage), obj: o, ref });
      } else if (o.raster && !o.raster.stale) {
        const box = o.raster.box ?? { x: 0, y: 0, w: o.w, h: o.h };
        out.push({ asset: o.raster.asset, cover: coverOf(m, box, stage), obj: o, ref: { asset: o.raster.asset } });
      } else walk(o.children, m);
    }
  };
  walk(slide.objects, MATRIX_ID);
  return out;
}

/**
 * PE54: a fração do palco coberta pelo retângulo `box` (referencial local) transformado por `m` — a área da interseção
 * do quadrilátero com o palco (recorte de Sutherland-Hodgman pelos 4 lados do palco; vale alinhado ou girado) / a área
 * do palco.
 */
function coverOf(m: Matrix2D, box: Rect, stage: { w: number; h: number }): number {
  if (!(box.w > 0 && box.h > 0)) return 0;
  let poly: Point[] = [
    applyToPoint(m, { x: box.x, y: box.y }),
    applyToPoint(m, { x: box.x + box.w, y: box.y }),
    applyToPoint(m, { x: box.x + box.w, y: box.y + box.h }),
    applyToPoint(m, { x: box.x, y: box.y + box.h }),
  ];
  // cada lado do palco: `inside(p)` e o ponto onde o segmento a→b cruza o lado
  const edges: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
    [(p) => p.x >= 0, (a, b) => cut(a, b, (a.x - 0) / (a.x - b.x))],
    [(p) => p.x <= stage.w, (a, b) => cut(a, b, (a.x - stage.w) / (a.x - b.x))],
    [(p) => p.y >= 0, (a, b) => cut(a, b, (a.y - 0) / (a.y - b.y))],
    [(p) => p.y <= stage.h, (a, b) => cut(a, b, (a.y - stage.h) / (a.y - b.y))],
  ];
  for (const [inside, cross] of edges) {
    const next: Point[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i] as Point;
      const b = poly[(i + 1) % poly.length] as Point;
      const ai = inside(a);
      const bi = inside(b);
      if (ai) next.push(a);
      if (ai !== bi) next.push(cross(a, b));
    }
    poly = next;
    if (poly.length < 3) return 0;
  }
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Point;
    const b = poly[(i + 1) % poly.length] as Point;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2 / (stage.w * stage.h);
}

function cut(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * PE52 (VIEW, f8l) + PE54 (STAGE, f8m): o FUNDO do slide resolvido — a imagem de `Slide.background` (`type: 'image'`)
 * e a de toda imagem VISÍVEL na entrada (em qualquer nível, com a transformação dos grupos acima; ver `stageImages`)
 * cuja parte dentro do palco cobre ≥ `LOAD_BACKGROUND_MIN_COVER` dele (com a imagem trocada no MUNDO, quando houver).
 * Várias no mesmo lugar (troca de fundo por visibilidade) = todas as VISÍVEIS. Mantém também a regra do PE52 para as de
 * 1º nível (caixa alinhada, visível sem olhar `visibleWhen`/identidade): o resultado contém sempre o de antes. Pedido
 * ANTES do resto na entrada; a entrada que venceu o teto espera por ele (a fala, o ▶ e a linha do tempo não começam
 * sobre o palco vazio).
 */
export function backgroundAssetIds(
  slide: Slide,
  stage: { w: number; h: number },
  world?: WorldState | null,
  opts?: EntryHoldOptions,
): Set<AssetId> {
  return entryHoldAssetIds(slide, stage, world, opts).background;
}

/**
 * R1-02 (STAGE, f8m): o que segura a revelação de uma entrada que venceu o teto — `background` (o
 * `backgroundAssetIds`) e `hold`: UMA imagem visível que não é fundo, a de MAIOR cobertura, se cobrir ≥
 * `LOAD_HOLD_MIN_COVER` do palco (uma CG grande; um personagem não). `null` = nenhuma.
 * PE55 (WAIT, f8n): `opts.evaluate` (o predicado `entryVisible`) e, sempre, fora os alvos de `entr` depois de um passo
 * (`steppedEntranceTargets`, o objeto ou um grupo acima).
 */
export function entryHoldAssetIds(
  slide: Slide,
  stage: { w: number; h: number },
  world?: WorldState | null,
  opts?: EntryHoldOptions,
): { background: Set<AssetId>; hold: AssetId | null } {
  const t = entryHoldTargets(slide, stage, world, opts);
  return { background: t.background, hold: t.hold };
}

/**
 * PE55 (WAIT, f8n): o `entryHoldAssetIds` com as `ImageRef` que a MONTAGEM vai pedir para o fundo e o `hold` (`refs`,
 * sem repetir a mesma URL): o que a entrada PRÉ-CARREGA (`EntryPreload`).
 */
function entryHoldTargets(
  slide: Slide,
  stage: { w: number; h: number },
  world?: WorldState | null,
  opts: EntryHoldOptions = {},
): { background: Set<AssetId>; hold: AssetId | null; refs: ImageRef[] } {
  const background = new Set<AssetId>();
  const refs: ImageRef[] = [];
  const seen = new Set<string>();
  const addRef = (ref: ImageRef): void => {
    const key = JSON.stringify(ref);
    if (seen.has(key)) return;
    seen.add(key);
    refs.push(ref);
  };
  if (slide.background.type === 'image') {
    background.add(slide.background.image.asset);
    addRef(slide.background.image);
  }
  const area = stage.w * stage.h;
  if (!(area > 0)) return { background, hold: null, refs };
  const skip = steppedEntranceTargets(slide);
  // PE52 (como antes): imagem de 1º nível, caixa alinhada; PE55: com avaliador, o predicado único
  for (const o of slide.objects) {
    if (o.kind !== 'image' || inSet(o, skip)) continue;
    const ov = world?.objects?.[o.id];
    if (opts.evaluate) {
      if (!entryVisible(o, world, opts)) continue;
    } else if (ov?.visible === false || (o.hidden && ov?.visible !== true)) continue;
    const w = Math.min(stage.w, o.x + o.w) - Math.max(0, o.x);
    const h = Math.min(stage.h, o.y + o.h) - Math.max(0, o.y);
    if (w > 0 && h > 0 && (w * h) / area >= RUNTIME_CONFIG.LOAD_BACKGROUND_MIN_COVER) {
      const ref = mountedImageRef(o, opts.evaluate ? effectiveOverrideOf(world ?? EMPTY_WORLD, o)?.image : ov?.image);
      background.add(ref.asset);
      addRef(ref);
    }
  }
  // PE54: a árvore inteira, com a transformação dos grupos
  const images = stageImages(slide, stage, world, opts, skip);
  for (const i of images)
    if (i.cover >= RUNTIME_CONFIG.LOAD_BACKGROUND_MIN_COVER) {
      background.add(i.asset);
      addRef(i.ref);
    }
  let best: StageImage | null = null;
  for (const i of images) {
    if (background.has(i.asset) || i.cover < RUNTIME_CONFIG.LOAD_HOLD_MIN_COVER) continue;
    // empate: a de cima na ordem de desenho (a última achada)
    if (!best || i.cover >= best.cover) best = i;
  }
  if (best) addRef(best.ref);
  return { background, hold: best?.asset ?? null, refs };
}

const EMPTY_WORLD: WorldState = { objects: {}, identities: {} };

/**
 * Depois da F8 (PE46): o teto do `ready()` de uma ENTRADA. O valor explícito (`GameOptions.readyTimeoutMs`) vence;
 * senão `RUNTIME_CONFIG.readyTimeoutSlowMs` quando `navigator.connection.effectiveType` diz rede lenta
 * (`slowConnectionTypes`) e `RUNTIME_CONFIG.readyTimeoutMs` no resto (sem a API — Firefox, Safari — também).
 */
export function entryReadyTimeoutMs(explicit: number | undefined, nav: Navigator | null | undefined): number {
  if (explicit !== undefined) return explicit;
  const type = (nav as { connection?: { effectiveType?: unknown } } | null | undefined)?.connection?.effectiveType;
  return typeof type === 'string' && RUNTIME_CONFIG.slowConnectionTypes.includes(type)
    ? RUNTIME_CONFIG.readyTimeoutSlowMs
    : RUNTIME_CONFIG.readyTimeoutMs;
}

/**
 * PE55 (WAIT, f8n): a PRÉ-CARGA do fundo e do `hold` de uma entrada — `new win.Image()` (`decoding = 'async'`) com a
 * MESMA URL que a montagem vai pedir e `decode()` (sem ele, `load`/`error`, como o `decodeImage` do render). NÃO é
 * `fetch`: medido no S0, `fetch` + `<img>` baixa duas vezes; uma `Image` viva + o `<img>` na mesma URL, uma (o cache de
 * memória do navegador, com o cache HTTP ligado ou não). Por isso as `Image` ficam PRESAS até a revelação e o `<img>`
 * do slide completar (`release`), ou até a entrada morrer. `start` é preguiçoso (com pacotes, só depois do `prepare` do
 * fundo: antes, a URL de um asset em pacote seria a provisória) e não faz nada depois do `release`. `done` resolve
 * quando todas decodificaram (ou falharam), ou no `release`.
 */
class EntryPreload {
  readonly done: Promise<void>;
  private finish: () => void = () => undefined;
  private images: HTMLImageElement[] = [];
  private left = 0;
  private started = false;
  private released = false;
  private readonly win: (Window & typeof globalThis) | null;
  private readonly urls: () => string[];
  private readonly registry: Set<EntryPreload>;

  constructor(win: (Window & typeof globalThis) | null, urls: () => string[], registry: Set<EntryPreload>) {
    this.win = win;
    this.urls = urls;
    this.registry = registry;
    this.done = new Promise<void>((done) => (this.finish = done));
    registry.add(this);
  }

  /** Já começou e ainda há imagem a caminho, ou ainda nem começou (o `prepare` do fundo a caminho)? */
  get pending(): boolean {
    return !this.released && (!this.started || this.left > 0);
  }

  start(): void {
    if (this.started || this.released) return;
    this.started = true;
    const Img = this.win?.Image;
    let urls: string[] = [];
    try {
      urls = typeof Img === 'function' ? this.urls() : [];
    } catch {
      urls = [];
    }
    this.left = urls.length;
    if (!this.left) {
      this.finish();
      return;
    }
    const settle = (): void => {
      if (--this.left <= 0) this.finish();
    };
    for (const url of urls) {
      const img = new (Img as typeof Image)();
      img.decoding = 'async';
      img.src = url;
      this.images.push(img);
      if (typeof img.decode === 'function') img.decode().then(settle, settle);
      else {
        img.addEventListener('load', settle, { once: true });
        img.addEventListener('error', settle, { once: true });
      }
    }
  }

  release(): void {
    if (this.released) return;
    this.released = true;
    this.images = [];
    this.registry.delete(this);
    this.finish();
  }
}

/** PE44 (S0 do plantão): a falha de carga parece ser de REDE (`fetch` que não respondeu, ou o aparelho sem rede)? */
function isNetworkFailure(err: unknown, win: (Window & typeof globalThis) | null): boolean {
  if (win?.navigator?.onLine === false) return true;
  // o `fetch` que não respondeu: Chromium "Failed to fetch", Firefox "NetworkError…", Safari "Load failed"
  return err instanceof Error && /failed to fetch|networkerror|load failed/i.test(err.message);
}

/** F6 (L02): a ORIGEM de um registro (`GameEvent 'log'.source`) a partir do diagnóstico das ações/scripts. */
function logSourceOf(data: JsonObject | undefined): LogSource | undefined {
  if (!data) return undefined;
  const script = data['script'];
  if (typeof script === 'string') {
    const s: { script: string; line?: number; column?: number } = { script };
    const line = data['line'];
    const column = data['column'];
    if (typeof line === 'number') s.line = line;
    if (typeof column === 'number') s.column = column;
    return s;
  }
  const out: { slide?: SlideId; site?: string; chapter?: ChapterId } = {};
  const slide = data['slide'];
  const site = data['site'];
  const chapter = data['chapter'];
  if (typeof slide === 'string') out.slide = slide;
  if (typeof site === 'string') out.site = site;
  if (typeof chapter === 'string') out.chapter = chapter;
  return out.slide !== undefined || out.site !== undefined || out.chapter !== undefined ? out : undefined;
}

function describe(req: Req): string {
  switch (req.kind) {
    case 'slide':
      return `${req.via} → ${req.slide}`;
    case 'startChapter':
      return `startChapter ${req.chapter} (${req.mode})`;
    case 'startAt':
      return `início em ${req.slide}`;
    default:
      return req.kind;
  }
}

function withTimeout(p: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    p.then(
      () => {
        clearTimeout(timer);
        resolve(true);
      },
      () => {
        clearTimeout(timer);
        resolve(true);
      },
    );
  });
}

/**
 * A promessa da interface (cartão, prompt, mensagem modal, módulo) termina também quando o slide
 * sai (sinal abortado), com `onAbort`: nada fica esperando para sempre (nem a lista, nem o
 * `SlideRun` descartado preso na memória), mesmo se a interface ignorar o sinal.
 */
function settleOnAbort<T>(p: Promise<T>, signal: AbortSignal, onAbort: T): Promise<T> {
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.resolve(onAbort);
  }
  return new Promise<T>((resolve, reject) => {
    const abort = (): void => resolve(onAbort);
    signal.addEventListener('abort', abort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener('abort', abort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

/** Escala do texto de fala válida (0,5–3; outra coisa = 1). */
function sanitizeTextScale(v: number | undefined): number {
  return v !== undefined && Number.isFinite(v) && v > 0 ? Math.min(3, Math.max(0.5, v)) : 1;
}

/** O objeto tem um campo de texto (`control textInput`)? */
function hasTextInput(view: SlideView): boolean {
  for (const h of view.objects.values())
    if (h.object.kind === 'control' && h.object.control.type === 'textInput') return true;
  return false;
}

/** Visita os objetos do slide (filhos de grupo inclusive). */
function eachObject(objects: readonly SceneObject[], fn: (o: SceneObject) => void): void {
  for (const o of objects) {
    fn(o);
    if (o.kind === 'group') eachObject(o.children, fn);
  }
}

/** W17 (J05): os objetos de mídia do slide (filhos de grupo inclusive). */
function mediaObjectsOf(objects: readonly SceneObject[]): MediaObject[] {
  const out: MediaObject[] = [];
  eachObject(objects, (o) => {
    if (o.kind === 'media') out.push(o);
  });
  return out;
}

const PLAY_CMD_RE = /^(playFrom\(|play$|resume$|togglePause$)/;

/**
 * W17 (J05): a mídia `id` começa SOZINHA neste slide — um comando de tocar na sequência PRINCIPAL da timeline (a
 * "Iniciar automaticamente" do PowerPoint; os grupos de clique também andam sozinhos no quiosque) ou `media play`/
 * `toggle` no "Ao entrar". Gatilho de objeto (sequência interativa) e botões não contam: dependem do jogador.
 */
function startsOnEntry(slide: Slide, id: ObjectId): boolean {
  for (const g of slide.timeline?.main ?? [])
    for (const e of g.effects)
      for (const b of e.behaviors)
        if (b.type === 'cmd' && (b.target?.object ?? e.target.object) === id && PLAY_CMD_RE.test(b.cmd)) return true;
  for (const a of slide.onEnter ?? [])
    if (a.do === 'media' && a.target === id && a.op !== 'pause' && a.op !== 'stop') return true;
  return false;
}

/** F6: o que a montagem de um slide precisa saber da lógica dele (memorizado por slide — o slide é imutável). */
interface SlideLogicInfo {
  /**
   * Algo NA TELA depende de `slideTime()` (FORMATO §5.9.5 — a lista "a cada quadro"): `meter`, rótulos,
   * `visibleWhen`/`enabledWhen`, `imageExpr`. O resto só é reavaliado quando algo muda.
   */
  perFrame: boolean;
  /** Objetos com "Trocar imagem conforme…" (`ImageObject.imageExpr`). */
  imageExprs: ObjectId[];
}

const slideLogicMemo = new WeakMap<Slide, SlideLogicInfo>();

/** Uma passada pelos objetos do slide (custo zero nas revisitas). */
function slideLogicInfo(slide: Slide): SlideLogicInfo {
  let info = slideLogicMemo.get(slide);
  if (info) return info;
  let perFrame = false;
  const imageExprs: ObjectId[] = [];
  eachObject(slide.objects, (o) => {
    if (o.kind === 'image' && o.imageExpr !== undefined) {
      imageExprs.push(o.id);
      if (usesSlideTime(o.imageExpr)) perFrame = true;
    }
    if (perFrame) return;
    if (usesSlideTime(o.visibleWhen) || usesSlideTime(o.enabledWhen)) perFrame = true;
    else if (o.kind === 'control') {
      const c = o.control;
      if (c.type === 'label') perFrame = usesSlideTime(c.text);
      else if (c.type === 'meter') perFrame = [c.value, c.max, c.min, c.label].some((x) => usesSlideTime(x));
    }
  });
  info = { perFrame, imageExprs };
  slideLogicMemo.set(slide, info);
  return info;
}

/**
 * F8 (S1, gancho `transformResolvedSlide`): o slide RESOLVIDO com as preferências do jogador aplicadas ANTES do render
 * — as de leitura (`core/effect-filter.ts#prefsSlide`, F8.07) e depois o conteúdo sensível (`core/sensitive.ts`,
 * F8.15). Chamado em todo slide carregado (`loadResolved`: entrada, pausa desenhada, HUD, captura). Plantão (fechamento
 * da 2b): `opts.player` = o mínimo de opacidade do PROJETO (pedido 2 da F8.07), `opts.sensitive` = a opção sensível do
 * projeto e o registro das trocas (pedido 1 da F8.15), `opts.capabilities` = sem `quit` o "Sair" desenhado não monta
 * (`quitlessSlide`, pedido 1 da F8.04). Sem `opts`, o de antes. Interno (fora do barril).
 */
export function transformResolvedSlide(
  slide: ResolvedSlide,
  prefs: Readonly<PlayerProfile['prefs']>,
  profile: Readonly<PlayerProfile>,
  opts: {
    player?: Pick<PlayerSettings, 'minBoxOpacity'>;
    sensitive?: SensitiveContext;
    capabilities?: Readonly<HostCapabilities>;
  } = {},
): ResolvedSlide {
  const out = sensitiveSlide(prefsSlide(slide, prefs, opts.player), prefs, profile, opts.sensitive);
  return opts.capabilities ? quitlessSlide(out, opts.capabilities) : out;
}

/** `AssetId` (16 hex). */
const ASSET_ID_RE = /^[0-9a-f]{16}$/;

function defaultScheduler(win: (Window & typeof globalThis) | null): GameScheduler {
  return { now: nowMs, frame: (fn) => nextFrame(win, fn) };
}

const exprCache = new Map<string, CompiledExpr | null>();
const templateCache = new Map<string, TemplatePart[] | null>();

// ---------------------------------------------------------------------------
// O jogo
// ---------------------------------------------------------------------------

export class GameRuntime implements Game {
  private project: Project;
  private index: ProjectIndex;
  private readonly source: SlideSource;
  private readonly stageRef: Stage;
  private readonly assets: AssetResolver;
  private readonly storage: SaveStore;
  private readonly audio: AudioEngine;
  private readonly profileData: PlayerProfile;
  private readonly seenSet: Set<SlideId>;
  private readonly registry = new Map<string, GameModule>();
  private readonly ui: GameUi;
  private readonly sched: GameScheduler;
  private readonly win: (Window & typeof globalThis) | null;
  private readonly readyTimeoutMs: number;
  /** PE46: o `GameOptions.readyTimeoutMs` dado (o teto da entrada é escolhido a cada entrada sem ele). */
  private readonly readyTimeoutExplicit: number | undefined;
  private readonly skipTransitions: boolean;
  private readonly devMode: boolean;
  private readonly seed: string | undefined;
  private readonly wallClock: () => Date;
  private readonly listeners = new Set<(e: GameEvent) => void>();
  private readonly inputState = createInputState();
  private readonly repeater = createActionRepeater();
  private readonly preloader: Preloader;
  private readonly tables = new Map<string, JsonValue>();
  private varDefs: Map<string, VariableDef>;
  private readonly timers: Timer[] = [];
  private readonly errorList: string[] = [];
  private detachInput: (() => void) | null = null;

  private gameState: GameState | null = null;
  private rng: Rng = createRng('novelo');
  /** PE55 (WAIT, f8n): as pré-cargas vivas (fundo/`hold` de uma entrada; `EntryPreload`). */
  private readonly entryPreloads = new Set<EntryPreload>();
  private cur: SlideRun | null = null;
  private overlayRun: SlideRun | null = null;
  private stillRun: SlideRun | null = null;
  private isPaused = false;
  private pauseOverlayPending = false;
  private navigating = false;
  /** Sinal da navegação em andamento: `halt`/`destroy` abortam (o 1º slide ainda carregando). */
  private navAbort: AbortController | null = null;
  /** Fim da navegação em andamento (o `start` seguinte espera por ele). */
  private navDone: Promise<NavOutcome> | null = null;
  /** Por que a última navegação não entrou (para o `GameStartError`). */
  private lastFailure: { slide: SlideId | null; why: string; removed?: true } | null = null;
  private pendingPause = false;
  /**
   * W18 (celular-01): um `start` saindo do PARADO ainda não começou a navegar (as tabelas carregando — rede lenta) e
   * a pausa pedida nessa janela (o app foi para o segundo plano, ❚❚, Voltar do Android) — vale assim que o `start`
   * navega: o 1º slide entra CONGELADO por baixo da pausa. Antes o pedido se perdia (`pause` com o jogo parado não faz
   * nada) e o jogo começava rodando, com o áudio tocando em segundo plano.
   */
  private startingFromHalt = false;
  private pauseOnStart = false;
  private isHalted = true;
  private destroyed = false;
  private gameTime = 0;
  private realTime = 0;
  private lastFrameAt: number | null = null;
  private frameHandle: { cancel(): void } | null = null;
  private lastFrame: InputFrame | null = null;
  private tablesLoaded: Promise<void> | null = null;
  private transitionAbort: AbortController | null = null;
  /** F8 (S1): os saves do jogo — gravar, autosave da entrada, carregar, listar (`saves.ts`). */
  private readonly saves: GameSaves;
  /** F8 (S1, gancho): a revisita (`revisit.ts`; hoje sempre inativa — F8.09). */
  private readonly revisit = new RevisitSession();
  /** F8 (S1, gancho `host.capabilities`): o hospedeiro do jogo (`GameOptions.host`; o site = nenhuma capacidade). */
  private readonly hostInfo: GameHost;
  /**
   * W17 (AMIGO-01): o checkpoint de quando o jogo SAIU do último slide que assentou (ou o do estado novo de um
   * carregar, `retry`, Novo jogo). Uma cadeia de entradas que não assentam (o "Ao entrar" que navega na hora) e acaba
   * numa DERROTA (slide `system`, `gameOver`) volta o `state.checkpoint` para ele: o checkpoint marcado no "Ao entrar"
   * do próprio slide que decidiu a derrota levaria o "Tentar de novo" de volta à mesma decisão, para sempre.
   */
  private chainCheckpoint: GameState['checkpoint'] = undefined;
  /**
   * F8 depois do fechamento (pedido do PE14): o capítulo que um `completeChapter` acabou de concluir. Se a PRÓXIMA
   * entrada sai dele para outro capítulo (o fim que encadeia o seguinte por `goto` — roteiro `aoTerminar`, editor
   * W19 `chapter-flow.ts`), o automático dele sai, como no `endShow` do fim (`forgetFinishedAutosave`).
   */
  private justCompleted: ChapterId | null = null;
  private profileTimer: ReturnType<typeof setTimeout> | null = null;
  private listsRunning = 0;
  private slideChanges = 0;
  private frames = 0;
  private lastTiming: SlideTiming | null = null;
  /** Telas da interface que esperam resposta abertas agora (prompt, mensagem modal, cartão). */
  private uiOpen = 0;
  /** Um quadro está rodando agora (o laço se reagenda no fim; `ensureLoop` não duplica). */
  private inFrame = false;
  /**
   * Rampas de `MediaSpec.fadeInMs` em andamento (volume do elemento; tempo real). O alvo é
   * recalculado a cada quadro (`mediaVolume`): mudar o volume nas Configurações vale no meio da rampa.
   */
  private readonly mediaFades = new Map<HTMLMediaElement, { t0: number; ms: number; spec: MediaSpec }>();
  /** Desliga o aviso de mudança de volume do motor de áudio. */
  private offVolume: (() => void) | null = null;
  /** F5 (P01): gancho do pular da P02 (`GameOptions.canSkip`). */
  private readonly canSkipHook: GameOptions['canSkip'];
  /** F5 (P01): escala do texto de fala (`GameOptions.textScale`). */
  private textScale = 1;
  // ---- F6 (L02): lógica sem código (FORMATO §5.9) ----
  /** Pontos de avaliação das regras (`core/logic.ts`). */
  private readonly logic: LogicSession<NavigationRequest>;
  /** `skip` do `resolveSequential` ("Mostrar na sequência só quando…"); `undefined` = projeto sem `showWhen`. */
  private skip: ((id: SlideId) => boolean) | undefined;
  /** Versão do perfil do jogador (`setFlag`/`completeChapter`) para as mudanças por diferença. */
  private profileVersion = 0;
  /** Depois da F8 (PE41): a revisita estava ativa na última olhada (`syncReplay`)? */
  private replayWas = false;
  /**
   * Depois da F8 (PE41): durante a MONTAGEM de uma entrada, o `replaying()` que ela vai ter (a revisita só começa ou
   * acaba no `commitEntry`, depois da montagem — sem isto, o 1º slide da revisita montaria com o valor de antes).
   */
  private replayPreview: boolean | null = null;
  /** Capítulo da última entrada (o 1º slide de OUTRO capítulo é linha de base das Regras do Capítulo). */
  private logicChapter: ChapterId | null = null;
  /** Um módulo escreveu variável neste quadro (ponto de avaliação (iv)). */
  private moduleWrote = false;
  /** HUD do capítulo montado (`Chapter.hud`; camada por cima dos slides). */
  private hudRun: SlideRun | null = null;
  /** O HUD montado precisa ser remontado na próxima entrada (carregar, `retry`, `startChapter`, Novo Jogo). */
  private hudStale = false;
  /** O HUD aparece no slide atual (`hudVisibleOn`). */
  private hudShown = false;
  /** `imageExpr` inválidas já registradas (1× por objeto e valor). */
  private readonly imageExprWarned = new Set<string>();
  /** Avisos que saem 1× (condição de temporizador quebrada…). */
  private readonly warnedOnce = new Set<string>();
  // ---- F6 (L02, marco 2): scripts do projeto ----
  /** Carregador injetado (`GameOptions.scripts`). */
  private readonly scriptLoader: ScriptLoader | undefined;
  /** Exportações de cada módulo de script (1 carga por módulo; `null` = não carregou — já registrado). */
  private readonly scriptCache = new Map<string, Promise<ScriptExports | null>>();
  /**
   * W16: módulos de script cuja carga FALHOU (o carregador rejeitou) — a falha vale só para a ENTRADA de slide em que
   * aconteceu: a próxima entrada esquece (`forgetScriptFailures`) e o slide que usar o módulo pede de novo.
   */
  private readonly scriptFailed = new Set<string>();
  /** Minigames de script já adaptados (`GameModule` com o ID do projeto). */
  private readonly scriptModules = new Map<string, GameModule>();
  /**
   * Slides com hospedeiro de FUNÇÕES de script (`runScript`): as animações deles andam a cada quadro
   * (`tickScriptHosts`) — o slide atual, o HUD, a pausa e o que está saindo (o `onExit` roda com ele fora de `cur`).
   */
  private readonly scriptRuns = new Set<SlideRun>();
  /** PE23/PE16: o reajuste do menu de escolha montado (variável, `show`/`hide`, redimensionar) — `choice-targets.ts`. */
  private readonly choiceRefits = new WeakMap<SlideRun, ChoiceRefit>();
  private readonly onChoiceResize = (): void => this.refitChoices(this.cur);

  constructor(opts: GameOptions) {
    this.canSkipHook = opts.canSkip;
    this.textScale = sanitizeTextScale(opts.textScale);
    this.scriptLoader = opts.scripts;
    this.project = opts.project;
    this.index = buildProjectIndex(opts.project);
    this.source = opts.slides;
    this.stageRef = opts.stage;
    this.assets = opts.assets;
    this.storage = opts.storage;
    this.saves = new GameSaves({
      storage: opts.storage,
      project: () => this.project,
      state: () => this.gameState,
      clock: () => this.wallClock(),
      chapterOf: (id) => this.chapterOf(id),
      log: (level, message) => this.log(level, message),
      saved: (slot) => this.emit({ type: 'saved', slot }),
      refused: (slot, reason) => this.emit({ type: 'saveRefused', slot, reason }),
      dropEntryAutosave: () => {
        if (this.cur) this.cur.entryAutosave = null;
      },
      openSaveMenu: () => this.openMenu('save'),
      // F8.06 (pedidos do runtime, plantão da onda 2a): revisita não grava; a miniatura conta a tela cheia que o
      // `visibleWhen` mostra no slide na tela
      replaying: () => this.revisit.state().active,
      visibleWhen: (o) => o.visibleWhen !== undefined && this.evalBool(this.cur, o.visibleWhen),
    });
    this.hostInfo = opts.host ?? { capabilities: {} };
    this.audio = opts.audio;
    this.profileData = opts.profile;
    this.seenSet = new Set(opts.profile.seen);
    for (const m of opts.modules ?? []) this.registry.set(m.id, m);
    this.ui = opts.ui ?? {};
    this.win = (opts.stage.host.ownerDocument.defaultView as (Window & typeof globalThis) | null) ?? null;
    this.sched = opts.scheduler ?? defaultScheduler(this.win);
    this.readyTimeoutMs = opts.readyTimeoutMs ?? READY_TIMEOUT_MS;
    this.readyTimeoutExplicit = opts.readyTimeoutMs;
    this.skipTransitions = opts.skipTransitions ?? false;
    this.devMode = opts.devMode ?? false;
    this.seed = opts.seed;
    this.wallClock = opts.clock ?? (() => new Date());
    this.varDefs = new Map(opts.project.variables.map((d) => [d.name, d]));
    // F6 (L02): regras, temporizadores, "mostrar na sequência", "só deixar avançar" (FORMATO §5.9)
    this.skip = this.makeSkip();
    this.logic = new LogicSession<NavigationRequest>({
      project: () => this.project,
      state: () => this.requireState(),
      slide: () => this.cur?.slide ?? null,
      evalContext: () => this.conditionContext(),
      profileVersion: () => this.profileVersion,
      busy: () => this.navigating || this.isHalted || this.destroyed || !this.gameState,
      runOwn: (actions, site, cascade) => this.runRuleList(actions, site, cascade),
      navigate: async (nav) => {
        await this.navigate(nav);
      },
      log: (level, message, data) => this.log(level, message, data),
      emit: (e) => this.emit({ type: 'trigger', ...e }),
      // F8.04 (pedido 2, plantão): a regra "Quando hasSave()" só vira candidata quando o índice de saves muda
      hasSave: () => this.saves.hasSave(),
      debug: this.devMode,
    });
    this.logic.tracker.freeze = this.devMode;
    const images = opts.preloadImages ?? ((s: Slide) => this.defaultPreloadImages(s));
    this.preloader = createPreloader({
      maxDecodedMB: opts.project.player.preload?.maxDecodedMB ?? 150,
      images,
      // PE43 (S0 do plantão): a pré-carga também garante os pacotes de mídia dos próximos slides — PE47: como pedido de
      // FUNDO (o leitor só busca quando o slide que entra não tem mais nada pendente)
      load: async (id) => {
        const slide = await this.source.get(id);
        if (this.assets.prepare)
          await this.assets.prepare(mountAssetIds({ slide }, this.gameState?.world), undefined, { background: true });
        return slide;
      },
    });
    // volumes das Configurações valem na mídia de slide que JÁ toca (a do carry o motor reaplica)
    this.offVolume = this.audio.onVolumeChange?.(() => this.applyMediaVolumes()) ?? null;
    // PE16 (limite resolvido): girar/redimensionar com o menu aberto refaz o menu (`refitChoices`)
    this.win?.addEventListener('resize', this.onChoiceResize);
    this.win?.visualViewport?.addEventListener('resize', this.onChoiceResize);
    if (opts.attachInput !== false) {
      const bindings: Readonly<Record<string, InputBinding>> = opts.bindings ?? {
        ...DEFAULT_BINDINGS,
        ...(opts.project.input?.bindings ?? {}),
      };
      this.detachInput = attachInput(this.stageRef, bindings, (e) => this.inputState.push(e), {
        view: () => {
          const v = this.isHalted ? null : (this.overlayRun?.view ?? (this.isPaused ? null : (this.cur?.view ?? null)));
          // PE37 (depois da F8): o alvo de toque ≥ minTouchPx dos botões `ui` das telas desenhadas (choice-targets.ts)
          return v ? uiTouchView(v, this.project) : null;
        },
        startZone: () => (this.overlayRun ? undefined : this.cur?.slide.touch?.startZone),
        uiOnly: () => (this.overlayRun ? false : this.cur ? this.tapAnywhere(this.cur) : false),
        minTargetPt: () => this.minTargetPt(),
        now: () => this.sched.now(),
        onSwipe: (direction, distance) => this.onSwipe(direction, distance),
        hud: () => this.hudInputView(),
      });
    }
  }

  // -------------------------------------------------------------------------
  // API pública
  // -------------------------------------------------------------------------

  get state(): Readonly<GameState> {
    if (!this.gameState) throw new Error('jogo ainda não começou');
    return this.gameState;
  }

  get paused(): boolean {
    return this.isPaused;
  }

  get halted(): boolean {
    return this.isHalted;
  }

  get slide(): Slide | null {
    return this.cur?.slide ?? null;
  }

  get view(): SlideView | null {
    return this.overlayRun?.view ?? this.stillRun?.view ?? this.cur?.view ?? null;
  }

  /** W18 (celular-03): a visão do HUD do capítulo NA TELA agora (montado e visível neste slide), ou `null`. */
  get hudView(): SlideView | null {
    const run = this.hudRun;
    return run && !run.disposed && this.hudShown ? run.view : null;
  }

  async start(
    from: { save?: SaveData; slide?: SlideId; chapter?: { id: ChapterId; mode: 'start' | 'continue' | 'replay' } } = {},
  ): Promise<void> {
    if (this.destroyed) throw new Error('jogo destruído');
    // W18 (celular-01): da entrada até navegar, a pausa pedida com o jogo PARADO fica guardada (`pauseOnStart`)
    const fromHalt = this.isHalted;
    if (fromHalt) {
      this.startingFromHalt = true;
      this.pauseOnStart = false;
    }
    let nav: Promise<NavOutcome>;
    let req: Req;
    try {
      await this.loadTables();
      this.disposeStill();
      // uma navegação ainda em andamento (o 1º slide de um começo anterior ainda carregando — ex.:
      // "Carregar" na pausa aberta durante o carregamento) é SUBSTITUÍDA por esta: abandona e espera
      if (this.navigating) {
        this.navAbort?.abort();
        this.transitionAbort?.abort();
        if (this.navDone) await this.navDone;
      }
      this.isHalted = false;
      this.ensureLoop();
      if (from.save) req = { kind: 'save', save: from.save };
      else if (from.chapter) req = { kind: 'startChapter', chapter: from.chapter.id, mode: from.chapter.mode };
      else if (from.slide) req = { kind: 'startAt', slide: from.slide };
      else req = { kind: 'begin' };
      nav = this.navigate(req);
    } finally {
      if (fromHalt) this.startingFromHalt = false;
    }
    // a navegação já começou (a pausa aberta AGORA não é "de antes" dela: o 1º slide entra congelado por baixo)
    if (this.pauseOnStart) {
      this.pauseOnStart = false;
      this.pause();
    }
    this.requireOnScreen(await nav, req);
  }

  async goto(slide: SlideId): Promise<void> {
    await this.navigate({ kind: 'slide', slide, via: 'goto' });
  }

  async request(req: NavigationRequest): Promise<void> {
    if (this.isHalted) {
      this.isHalted = false;
      this.ensureLoop();
    }
    await this.loadTables();
    this.requireOnScreen(await this.navigate(req), req);
  }

  /**
   * Depois de `start`/`request`: se NADA entrou e não há slide na tela (o 1º slide não carregou —
   * rede instável, offline sem o pedaço no cache —, não existe ou não montou), o jogo volta a ficar
   * PARADO e a promessa rejeita com `GameStartError`; o player oferece "Tentar de novo". Antes o
   * jogador ficava numa tela preta sem saída (aceitação da F0): sem slide, a pausa e o Voltar do
   * Android não faziam nada. Navegação abandonada (`halt`: o jogador saiu para o título; ou outro
   * `start` que a substituiu — "Carregar" na pausa aberta durante o carregamento) não é falha.
   */
  private requireOnScreen(outcome: NavOutcome, req: Req): void {
    if (this.cur || this.isHalted || this.destroyed) return;
    // menu do player aberto; navegação abandonada; ou descartada porque OUTRA (que decide) estava em andamento
    if (outcome === 'menu' || outcome === 'abandoned' || outcome === 'dropped') return;
    if (this.isPaused) {
      // a pausa nativa aberta enquanto o slide carregava fecha (o player mostra a falha)
      const overlay = this.overlayRun !== null || this.pauseOverlayPending;
      this.closePause();
      this.emit({ type: 'pause', open: false, overlay });
    }
    this.isHalted = true;
    this.stopLoop();
    this.audio.music(null);
    this.audio.stopCarry();
    // W19 (SES-01): fora do jogo o cache de sons decodificados volta (o motor de áudio vive a sessão inteira)
    this.audio.releaseSounds?.();
    const failure = this.lastFailure;
    const why = failure?.why ?? 'nenhum slide entrou';
    const message = `não foi possível começar (${describe(req)}): ${why}`;
    this.log('warn', message);
    throw new GameStartError(message, failure?.slide ?? null);
  }

  pause(): void {
    // W18 (celular-01): parado, mas um `start` a caminho (tabelas carregando): a pausa vale quando ele navegar
    if (this.isHalted && this.startingFromHalt && !this.destroyed) {
      this.pauseOnStart = true;
      return;
    }
    if (this.isHalted || this.destroyed || this.isPaused) return;
    if (!this.cur) {
      // Sem slide na tela (o 1º ainda carrega — rede lenta): a pausa NATIVA abre na hora e "Sair para
      // o título" abandona a navegação (`halt`). O slide que chegar entra congelado por baixo dela.
      // Antes não fazia nada (aceitação da F0: tela preta em que nem o ❚❚ nem o Voltar respondiam).
      this.freeze();
      this.emit({ type: 'menu', menu: 'pause' });
      this.emit({ type: 'pause', open: true, overlay: false });
      return;
    }
    if (this.navigating) {
      this.pendingPause = true;
      return;
    }
    this.freeze();
    const chapter = this.chapterOf(this.gameState?.chapterId);
    const ps = chapter?.pauseSlide;
    if (ps && ps !== this.cur.slide.id) {
      this.pauseOverlayPending = true;
      void this.openOverlay(ps);
      this.emit({ type: 'pause', open: true, overlay: true });
    } else {
      this.emit({ type: 'menu', menu: 'pause' });
      this.emit({ type: 'pause', open: true, overlay: false });
    }
  }

  resume(): void {
    this.pauseOnStart = false; // W18 (celular-01): o pedido guardado na janela do `start` também se desfaz
    if (!this.isPaused || this.destroyed) return;
    const overlay = this.overlayRun !== null || this.pauseOverlayPending;
    this.closePause();
    // W17 (J07): voltou da pausa (o Continuar dela) — o "Pular minigames" ligado nas Configurações vale já
    if (this.cur) this.storyModeNow(this.cur);
    // F8.04 (pedido 3, plantão): uma tela por cima (Salvar/Carregar/pausa) pode ter mudado o que as expressões leem
    // (`hasSave()`, flags do perfil): reavalia a visão e tira a seleção de uma escolha que ficou desabilitada
    this.refreshViews();
    const run = this.cur;
    const items = run?.slide.choices?.items;
    if (run && items && run.choice >= 0) {
      const id = items[run.choice];
      if (id !== undefined && !this.choiceEnabled(run, id)) this.initChoices(run);
    }
    this.emit({ type: 'pause', open: false, overlay });
  }

  async save(slot: SaveSlotId, opts: { current?: boolean } = {}): Promise<SaveData> {
    const state = this.requireState();
    // F8 (S1): a gravação mora em `saves.ts` (mesmas regras)
    return this.saves.save(state, slot, opts);
  }

  async still(slide: SlideId, mode: 'static' | 'end'): Promise<void> {
    await this.halt();
    this.disposeStill();
    const s = await this.loadResolved(slide);
    const state = this.gameState ?? newGameState(this.project, { seed: this.seed ?? 'still' });
    const run = this.mount(s, false, state, 'still');
    this.stillRun = run;
    // W17 (erick-06): o render só esconde a mídia "ocultar quando não estiver tocando" no modo `player` (no editor e
    // nas miniaturas o ícone aparece); a captura do JOGO parado mostra o slide como na apresentação
    for (const h of run.media)
      if ((h.object as MediaObject).media.hideWhenStopped) {
        const paint = h.el.querySelector<HTMLElement>('.nv-paint');
        if (paint) paint.style.visibility = 'hidden';
      }
    await withTimeout(run.view.ready(), Math.max(10_000, this.readyTimeoutMs));
    if (run.disposed) return;
    if (mode === 'end') {
      this.prepareTimeline(run, state);
      const tl = run.tl as CompiledTimeline;
      const clock = run.clock as SlideClock;
      const t = tl.autoEnd + 1;
      clock.update(t);
      this.applySample(run, t, state);
    }
    // dois quadros: o navegador pinta antes da captura
    await new Promise<void>((r) => nextFrame(this.win, () => nextFrame(this.win, () => r())));
  }

  on(listener: (e: GameEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async halt(reason: 'title' | 'chapters' | 'load' = 'title'): Promise<void> {
    this.pauseOnStart = false; // W18 (celular-01)
    // F8.09 (gancho 3, plantão): o jogo parou (título, Capítulos, Carregar) — a revisita acabou
    this.revisit.halted();
    this.syncReplay(); // PE41
    if (this.isHalted && !this.cur) return;
    // jogo andando SEM slide (o 1º ainda carregando: "Sair para o título" da pausa) também avisa o player
    const wasRunning = !this.isHalted;
    // a navegação em andamento é abandonada (o slide que chegar depois não monta)
    this.navAbort?.abort();
    this.transitionAbort?.abort();
    if (this.isPaused) this.closePause();
    const old = this.cur;
    this.cur = null;
    if (old) {
      old.abort.abort();
      this.stopModule(old);
      await this.runOnExit(old);
      this.disposeRun(old);
    }
    this.disposeHud();
    this.isHalted = true;
    this.audio.music(null);
    this.audio.stopCarry();
    // W19 (SES-01): fora do jogo o cache de sons decodificados volta (o motor de áudio vive a sessão inteira)
    this.audio.releaseSounds?.();
    this.stopLoop();
    await this.flush();
    if (old || wasRunning) this.emit({ type: 'halt', reason });
  }

  input(e: InputEvent): void {
    this.inputState.push(e);
  }

  tap(): void {
    this.inputState.push({ type: 'click', object: null, t: this.sched.now() });
  }

  async flush(): Promise<void> {
    const pending = this.saves.takePendingAutosave();
    if (pending) await this.saves.writeSave(pending);
    if (this.profileTimer) {
      clearTimeout(this.profileTimer);
      this.profileTimer = null;
      await this.writeProfile();
    }
  }

  errors(): string[] {
    return [...this.errorList];
  }

  stats(): GameStats {
    let mounted = 0;
    for (const r of [this.cur, this.overlayRun, this.stillRun, this.hudRun]) if (r && !r.disposed) mounted++;
    return {
      slideChanges: this.slideChanges,
      frames: this.frames,
      lastTiming: this.lastTiming,
      mountedViews: mounted,
      runningLists: this.listsRunning,
      pendingTimers: this.timers.length,
      ...(this.source.stats ? { source: this.source.stats() } : {}),
    };
  }

  setVar(name: string, value: JsonValue): void {
    const state = this.requireState();
    state.vars[name] = value;
    this.refreshViews();
    // F6: a escrita do modo dev faz as regras dispararem como qualquer outra (mudanças por diferença)
    this.logicChanged();
  }

  devWinModule(): boolean {
    if (!this.devMode) return false;
    const run = this.overlayRun?.module && !this.overlayRun.module.ended ? this.overlayRun : this.cur;
    const m = run?.module;
    if (!m || m.ended) return false;
    this.log('info', 'modo dev: vencer minigame');
    m.devWin();
    return true;
  }

  // ---- F5 (P01): ganchos do player de VN ----

  get resolved(): ResolvedSlide | null {
    return this.cur?.resolved ?? null;
  }

  advance(): AdvanceResult {
    if (this.isHalted || this.destroyed || this.isPaused || this.navigating) return 'blocked';
    const run = this.cur;
    if (!run || run.disposed || !run.started || !this.tapAnywhere(run) || run.slide.choices) return 'blocked';
    if (this.moduleBlocks(run) || this.uiOpen > 0) return 'blocked';
    return this.tapPipeline(run);
  }

  snapshot(): SaveData | null {
    const state = this.gameState;
    if (!state || !this.cur) return null;
    return snapshotSave(state, this.project, 'rollback', this.wallClock(), 'entry');
  }

  async rollback(snapshot: SaveData): Promise<void> {
    if (this.destroyed) throw new Error('jogo destruído');
    // tudo volta como num carregar — menos o tempo de jogo, que continua contando
    const playtime = this.gameState?.playtimeMs;
    const save: SaveData =
      playtime !== undefined
        ? { ...snapshot, playtimeMs: Math.max(snapshot.playtimeMs, Math.round(playtime)) }
        : snapshot;
    if (this.isHalted) {
      this.isHalted = false;
      this.ensureLoop();
    }
    await this.loadTables();
    // o "voltar fala" não é um Carregar: o autosave fica como está (W15)
    const req: Req = { kind: 'save', save, rollback: true };
    this.requireOnScreen(await this.navigate(req), req);
  }

  // ---- F6 (L02, marco 2): Console e recarga dos scripts (prévia do editor, L10) ----

  evaluate(expr: string): ExprValue {
    const run = this.cur;
    return compileExpr(expr).evaluate(run && !run.disposed ? run.evalCtx : this.conditionContext());
  }

  async reloadScripts(ids?: readonly string[]): Promise<void> {
    const scriptIds = (this.project.modules ?? []).filter((m) => isScriptDecl(m)).map((m) => m.id);
    const touched = new Set(ids ? ids.filter((id) => scriptIds.includes(id)) : scriptIds);
    if (!touched.size) return;
    for (const id of touched) {
      this.scriptCache.delete(id);
      this.scriptFailed.delete(id);
      this.scriptModules.delete(id);
    }
    for (const r of [this.cur, this.overlayRun, this.hudRun])
      if (r)
        for (const [id, h] of [...r.scriptHosts])
          if (touched.has(id)) {
            h.dispose();
            r.scriptHosts.delete(id);
          }
    const run = this.cur;
    const uses = run
      ? [run.slide.module?.module, run.slide.challenge?.module].some((m) => m !== undefined && touched.has(m))
      : false;
    if (!uses) return;
    // reentra o slide pelo instantâneo de ENTRADA (variáveis e mundo de antes do `onEnter`, como o "voltar fala")
    const snap = this.snapshot();
    if (snap) await this.rollback(snap);
  }

  /** R1 (F7): versão nova publicada — navega pelo projeto novo; o estado vivo é reconciliado no lugar. */
  adoptProject(project: Project): void {
    const index = buildProjectIndex(project);
    if (this.gameState) adoptVersionState(this.gameState, this.project, project, index);
    this.project = project;
    this.index = index;
    this.varDefs = new Map(project.variables.map((d) => [d.name, d]));
    // F6 (L02): o `showWhen` do índice novo (as Regras do Capítulo a `LogicSession` já lê do projeto atual)
    this.skip = this.makeSkip();
    // W17 (codigo-08): o estado reconciliado é a nova linha de base das regras (como no carregar: não dispara)
    if (this.gameState) this.logic.rebaseline();
  }

  /** F8 (S1, gancho): a revisita em andamento (`revisit.ts`; hoje sempre inativa). */
  replayState(): ReplayState {
    return this.revisit.state();
  }

  /**
   * Depois da F8 (PE40): gravar AGORA seria recusado? (a decisão de `saves.ts#refusal`: `replay` > `title` > `place`;
   * com a pausa aberta, o slide de BAIXO — `GameState.slideId`). Jogo parado ou sem estado = `null`.
   */
  saveBlock(): SaveRefusalReason | null {
    const state = this.gameState;
    if (!state || this.isHalted || this.destroyed) return null;
    // a revisita pela MESMA leitura pública (`replayState`) que o player usa — quem a substitui vê a recusa coerente
    if (this.replayState().active) return 'replay';
    return this.saves.refusal(state);
  }

  setTextScale(scale: number): void {
    const s = sanitizeTextScale(scale);
    if (s === this.textScale) return;
    this.textScale = s;
    for (const run of [this.cur, this.overlayRun]) {
      if (!run || run.disposed) continue;
      // o render reconstrói (e reajusta) as caixas de fala; as partes de texto antigas não valem mais
      const rebuilt = run.view.setTextScale?.(s) ?? [];
      for (const id of rebuilt) {
        const h = run.view.get(id);
        if (h) this.invalidate(h);
      }
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    void this.flush();
    this.destroyed = true;
    this.isHalted = true;
    this.stopLoop();
    this.navAbort?.abort();
    this.transitionAbort?.abort();
    for (const r of [this.cur, this.overlayRun, this.stillRun]) {
      if (!r) continue;
      r.abort.abort();
      this.stopModule(r);
      this.disposeRun(r);
    }
    this.cur = null;
    this.overlayRun = null;
    this.stillRun = null;
    this.disposeHud();
    this.detachInput?.();
    this.detachInput = null;
    this.preloader.dispose();
    for (const t of this.timers.splice(0)) t.resolve();
    this.mediaFades.clear();
    this.offVolume?.();
    this.offVolume = null;
    this.win?.removeEventListener('resize', this.onChoiceResize);
    this.win?.visualViewport?.removeEventListener('resize', this.onChoiceResize);
    this.audio.music(null);
    this.audio.stopSfx();
    this.audio.releaseSounds?.();
    this.listeners.clear();
  }

  // -------------------------------------------------------------------------
  // Estado, eventos, log
  // -------------------------------------------------------------------------

  private requireState(): GameState {
    if (!this.gameState) throw new Error('jogo ainda não começou');
    return this.gameState;
  }

  private emit(e: GameEvent): void {
    for (const l of [...this.listeners]) {
      try {
        l(e);
      } catch (err) {
        // um ouvinte quebrado não derruba o jogo
        void err;
      }
    }
  }

  /**
   * Registro (F6, L02: com a ORIGEM — `source`, para o Console do editor e o painel F2). `data` = o objeto de
   * diagnóstico das ações (`slide`, `site`, …) ou uma origem de script (`script`, `line`, `column`).
   */
  private log(level: 'debug' | 'info' | 'warn' | 'error', message: string, data?: JsonObject): void {
    if (level === 'warn' || level === 'error') {
      this.errorList.push(`${level}: ${message}`);
      if (this.errorList.length > ERRORS_LIMIT) this.errorList.splice(0, this.errorList.length - ERRORS_LIMIT);
    }
    const source = logSourceOf(data);
    this.emit(source ? { type: 'log', level, message, source } : { type: 'log', level, message });
  }

  private chapterOf(id: ChapterId | undefined): Chapter | undefined {
    return id === undefined ? undefined : this.project.chapters.find((c) => c.id === id);
  }

  private setState(state: GameState): void {
    if (state === this.gameState) return;
    this.gameState = state;
    try {
      this.rng = restoreRng(state.rng);
    } catch {
      this.rng = createRng(state.rng);
    }
  }

  /**
   * Tabelas de dados (`project.tables`), uma vez. A que falhou (offline, rede instável) é buscada de
   * novo no próximo `start`/`request` — antes a falha ficava guardada e o jogo seguia SEM a tabela
   * depois de a rede voltar (aceitação da F0, cenário offline → "Tentar de novo").
   */
  private loadTables(): Promise<void> {
    if (!this.tablesLoaded) {
      let failed = false;
      const p: Promise<void> = Promise.all(
        this.project.tables
          .filter((t) => !this.tables.has(t.id))
          .map(async (t) => {
            try {
              this.tables.set(t.id, (await this.source.table(t.id)) as JsonValue);
            } catch (e) {
              failed = true;
              this.log('warn', `tabela ${t.id} não carregou: ${errorText(e)}`);
            }
          }),
      ).then(() => {
        if (failed && this.tablesLoaded === p) this.tablesLoaded = null;
      });
      this.tablesLoaded = p;
    }
    return this.tablesLoaded;
  }

  // -------------------------------------------------------------------------
  // Expressões
  // -------------------------------------------------------------------------

  private evalBool(run: SlideRun | null, expr: string, ctx?: EvalContext): boolean {
    const c = ctx ?? run?.evalCtx;
    if (!c) return true;
    let compiled = exprCache.get(expr);
    if (compiled === undefined) {
      try {
        compiled = compileExpr(expr);
      } catch {
        compiled = null;
      }
      if (exprCache.size > 4096) exprCache.clear();
      exprCache.set(expr, compiled);
    }
    if (!compiled) return true;
    try {
      return isTruthy(compiled.evaluate(c));
    } catch {
      // condição inválida não esconde nem desabilita (o erro aparece no verificador)
      return true;
    }
  }

  /** F6: valor de uma expressão (cache compartilhado com `evalBool`); lança se for inválida ou falhar. */
  private evalValue(expr: string, ctx: EvalContext): ExprValue {
    let compiled = exprCache.get(expr);
    if (compiled === undefined) {
      try {
        compiled = compileExpr(expr);
      } catch {
        compiled = null;
      }
      if (exprCache.size > 4096) exprCache.clear();
      exprCache.set(expr, compiled);
    }
    if (!compiled) throw new Error(`expressão inválida: ${expr}`);
    return compiled.evaluate(ctx);
  }

  /**
   * F6 (FORMATO §5.9.5): `imageExpr` que não dá uma imagem do projeto (`null`/`""` valem: a imagem base) é
   * registrada 1× por objeto e valor — o render mostra a imagem base.
   */
  private checkImageExprs(run: SlideRun): void {
    for (const id of run.imageExprs) {
      const o = run.view.get(id)?.object;
      if (!o || o.kind !== 'image' || o.imageExpr === undefined) continue;
      let bad: string | null = null;
      try {
        const v = this.evalValue(o.imageExpr, run.evalCtx);
        if (v === null || v === '') continue;
        if (typeof v !== 'string' || !ASSET_ID_RE.test(v) || !Object.hasOwn(this.project.assets, v))
          bad = `não é uma imagem do projeto (${JSON.stringify(v)})`;
      } catch (e) {
        bad = errorText(e);
      }
      if (bad === null) continue;
      const key = `${id}|${bad}`;
      if (this.imageExprWarned.has(key)) continue;
      this.imageExprWarned.add(key);
      this.log('warn', `"Trocar imagem conforme…" de ${id}: ${bad} — fica a imagem base`, {
        slide: run.slide.id,
        site: `object.imageExpr:${id}`,
      });
    }
  }

  private interpolate(ctx: EvalContext, template: string): string {
    let parts = templateCache.get(template);
    if (parts === undefined) {
      try {
        parts = parseTemplate(template);
      } catch {
        parts = null;
      }
      if (templateCache.size > 4096) templateCache.clear();
      templateCache.set(template, parts);
    }
    if (!parts) return template;
    try {
      return renderTemplate(parts, ctx);
    } catch {
      return template;
    }
  }

  /**
   * Contexto de expressões. F6 (L02): `slideTime()` = ms no relógio do JOGO desde o fim da transição de entrada
   * do slide (`timeOf` devolve o `SlideRun` cujo relógio vale: o próprio slide; a pausa e o HUD usam o slide de
   * baixo). 0 enquanto o slide não começou (durante a transição) ou não é o atual.
   */
  private makeEvalContext(state: GameState, slide: Slide | null, timeOf?: () => SlideRun | null): EvalContext {
    return createEvalContext({
      state,
      rng: this.rng,
      tables: this.tables,
      profile: this.profileData,
      slide,
      tableDefs: this.project.tables,
      slideTime: () => {
        const r = timeOf ? timeOf() : this.cur;
        return r && r === this.cur && r.started && !r.disposed ? Math.max(0, this.gameTime - r.t0) : 0;
      },
      // F8 (S0 marco 1): `hasSave()` sobre os saves do jogo (o índice síncrono é da F8.06 — `saves.ts`)
      saves: this.saves,
      // Depois da F8 (PE41): `replaying()` — a revisita rodando (na montagem de uma entrada, a que ela VAI ter)
      replaying: () => this.replayPreview ?? this.revisit.state().active,
    });
  }

  /**
   * Depois da F8 (PE41): a revisita começou ou acabou desde a última olhada? Então a versão das expressões sobe (as
   * Regras com `replaying()` reavaliam — mudança por diferença) e as visões na tela reavaliam (`visibleWhen`).
   */
  private syncReplay(): void {
    const active = this.revisit.state().active;
    if (active === this.replayWas) return;
    this.replayWas = active;
    this.profileVersion++;
    this.refreshViews();
  }

  /** F6: o `skip` do `resolveSequential` para o índice atual (`undefined` = nenhum `showWhen`). */
  private makeSkip(): ((id: SlideId) => boolean) | undefined {
    return sequenceSkip(
      this.index,
      () => this.conditionContext(),
      (m, data) =>
        this.log('warn', m, {
          site: 'section.conditional',
          ...(data['when'] !== undefined ? { when: data['when'] } : {}),
        }),
    );
  }

  /** F6: contexto das CONDIÇÕES de regras/`showWhen`/`Advance.when` — o do slide atual (o de baixo, na pausa). */
  private conditionContext(): EvalContext {
    if (this.cur && !this.cur.disposed) return this.cur.evalCtx;
    const st = this.gameState;
    return st ? this.makeEvalContext(st, null) : { get: () => undefined };
  }

  // -------------------------------------------------------------------------
  // Montagem
  // -------------------------------------------------------------------------

  private mount(
    resolved: ResolvedSlide,
    overlay: boolean,
    state: GameState,
    mode: RenderContext['mode'] = 'player',
    hud = false,
  ): SlideRun {
    const slide = resolved.slide;
    let run: SlideRun | null = null;
    // F6: o relógio do `slideTime()` — o do próprio slide; a pausa e o HUD olham o slide de baixo
    const evalCtx = this.makeEvalContext(state, slide, overlay || hud ? () => this.cur : () => run);
    const ctx: RenderContext = {
      project: this.project,
      assets: this.assets,
      mode,
      world: state.world,
      evaluate: (expr) => this.evalBool(null, expr, evalCtx),
      interpolate: (t) => this.interpolate(evalCtx, t),
    };
    // o HUD é uma SOBREPOSIÇÃO no render (sem fundo, raiz transparente), mas não é a pausa no jogo
    if (overlay || hud) ctx.overlay = true;
    if (this.textScale !== 1 && mode === 'player') ctx.textScale = this.textScale;
    // Efeitos Artísticos (Filtro do Slide): celular fraco = granulação estática e desfoque limitado
    // F8.07 (pedido 4, plantão): "Reduzir movimento" também sem a camada de VN (o player já marca a raiz)
    if (weakDevice() || renderMotion(this.profileData.prefs) === 'reduced') ctx.motion = 'reduced';
    // PE16: no jogo, os itens do menu de escolha com ≥ `minTouchPx` px CSS na escala de agora; PE23: só as opções
    // VISÍVEIS empilhadas (`choice-targets.ts`)
    const refit = mode === 'player' && choiceFitApplies(slide, this.project);
    const visible = refit ? choiceVisibility(state.world, ctx.evaluate) : undefined;
    const shown = refit
      ? choiceTargetSlide(slide, this.project, this.stageRef.host, this.win, resolved.layoutObjects, visible)
      : slide;
    const view = renderSlide(this.stageRef.layer, shown, ctx);
    const host = this.makeHost(() => run as SlideRun);
    run = new SlideRun(resolved, view, overlay, evalCtx, host);
    if (visible && !hud) {
      const scale = choiceTargetScale(this.stageRef.host, this.project, this.win);
      this.choiceRefits.set(run, new ChoiceRefit(slide, resolved.layoutObjects, scale, visible));
    }
    run.hud = hud;
    // F6: camadas — o HUD por cima dos slides, a pausa por cima do HUD (`RUNTIME_CONFIG.hudZIndex`/`pauseZIndex`)
    if (hud) {
      view.root.style.zIndex = String(RUNTIME_CONFIG.hudZIndex);
      // W13 onda 2 (Pedido 1 da L08): a raiz do HUD é MARCADA — o véu da pausa do player (`.nv-overlay::before`,
      // escurece e desfoca o jogo por baixo) não vale para ela; o HUD é transparente como no palco do editor
      view.root.dataset['nvHud'] = '';
    } else if (overlay) view.root.style.zIndex = String(RUNTIME_CONFIG.pauseZIndex);
    const logic = slideLogicInfo(slide);
    run.perFrame = logic.perFrame;
    run.imageExprs = logic.imageExprs;
    this.syncInputs(run, state);
    if (run.imageExprs.length) this.checkImageExprs(run);
    return run;
  }

  /**
   * O slide RESOLVIDO (F5): `SlideSource.resolved` quando a fonte resolve; senão `get` como slide sem
   * fala. Um slide que ainda tenha campos da F5 é RECUSADO (a fonte não resolveu: montar mostraria só os
   * objetos próprios de um vinculado) — o mesmo caminho de um slide que não carrega.
   */
  private async loadResolved(id: SlideId): Promise<ResolvedSlide> {
    const r = await this.resolveRaw(id);
    // PE43 (S0 do plantão): os pacotes de mídia do slide (e das imagens do mundo) ANTES de montar — sem `prepare` (todo
    // resolvedor de antes), nada
    if (this.assets.prepare) await this.assets.prepare(mountAssetIds(r, this.gameState?.world));
    return this.finishResolved(id, r);
  }

  /** O slide RESOLVIDO cru (a fonte busca a cadeia), antes do `prepare` e das preferências. */
  private async resolveRaw(id: SlideId): Promise<ResolvedSlide> {
    return this.source.resolved ? await this.source.resolved(id) : plainResolved(await this.source.get(id));
  }

  /**
   * PE47 (LOAD): o `loadResolved` de uma ENTRADA — o teto `limitMs` (o `entryReadyTimeoutMs`) conta do COMEÇO do
   * `prepare`: rejeitou antes = o slide não entra (o erro sobe, como no `loadResolved`); não acabou no teto = devolve
   * mesmo assim, com `late` (o `prepare` ainda a caminho: o resolvedor dá a URL provisória e o `watchLatePrepare` troca
   * as imagens quando os pacotes chegam). `readyLeftMs` = o que sobra do teto para o `ready()` (`null` = sem `prepare`:
   * o `ready()` tem o teto inteiro, como antes).
   * PE55 (WAIT, f8n): com o MUNDO DA ENTRADA (`e.state.world`: no Carregar/Continuar, o do save) e a PRÉ-CARGA do fundo
   * e do `hold` (`preload`; sem `prepare`, já aqui; com `prepare`, quando o `prepare` do fundo resolver — na hora, se
   * for tudo solto). `deadline` = `t0 + 2·limitMs`, o MESMO teto extra do PE52, até onde o `enter` espera a pré-carga.
   */
  private async loadEntry(
    e: EntryPlan,
    limitMs: number,
  ): Promise<{
    resolved: ResolvedSlide;
    late: Promise<void> | null;
    readyBy: number | null;
    preload: EntryPreload | null;
    deadline: number;
  }> {
    const id = e.target;
    const r = await this.resolveRaw(id);
    const t0 = nowMs();
    const deadline = t0 + 2 * limitMs;
    const world = e.state.world;
    // PE52 (VIEW, f8l): o FUNDO primeiro — os pacotes dele entram antes na fila de primeiro plano (FIFO). PE54 (STAGE,
    // f8m): também o fundo dentro de grupos. R1-02: mais a MAIOR imagem não-fundo (uma CG), no mesmo `prepare` (o que
    // abre a leva), depois do fundo — a espera com o teto vencido é por ela também, no MESMO teto extra. PE55: com o
    // avaliador do `visibleWhen` e sem os alvos de `entr` depois de um passo
    const held = entryHoldTargets(r.slide, this.project.stage, world, { evaluate: this.entryEvaluator(e, r.slide) });
    const preload = held.refs.length
      ? new EntryPreload(this.win, () => held.refs.map((ref) => this.assets.imageUrl(ref)), this.entryPreloads)
      : null;
    if (!this.assets.prepare) {
      // PE55 (b): o site comum — sem pacotes, a URL já é a definitiva
      preload?.start();
      return { resolved: this.finishResolved(id, r), late: null, readyBy: null, preload, deadline };
    }
    try {
      const bg = new Set(held.background);
      if (held.hold !== null) bg.add(held.hold);
      const bgPrep = bg.size ? this.assets.prepare(bg) : null;
      // o desfecho do fundo é o do `prep` (que o contém); a rejeição dele aqui só encerra a espera
      bgPrep?.catch(() => undefined);
      // PE55 (a): a pré-carga depois do `prepare` do fundo (o `imageUrl` dá a URL de verdade: solta ou do pacote). Misto
      // (fundo em pacote + `hold` solto): o solto começa depois do pacote do fundo
      if (preload)
        bgPrep?.then(
          () => preload.start(),
          () => undefined,
        );
      const prep = this.assets.prepare(mountAssetIds(r, world));
      let timer: ReturnType<typeof setTimeout> | null = null;
      const inTime = await Promise.race([
        prep.then(() => true),
        new Promise<boolean>((done) => (timer = setTimeout(() => done(false), Math.max(0, limitMs)))),
      ]).finally(() => {
        if (timer !== null) clearTimeout(timer);
      });
      let late: Promise<void> | null = null;
      let readyBy = t0 + limitMs;
      if (!inTime) {
        late = prep;
        // o desfecho é do `watchLatePrepare`; até lá a rejeição não fica "sem tratamento"
        late.catch(() => undefined);
        // PE52: o fundo ainda não chegou — espera por ele até MAIS um teto (o par `navigation` segue aberto: o
        // "Carregando…" continua), para a revelação, a fala e o ▶ não começarem sobre o palco vazio
        let bgIn = true;
        if (bgPrep) {
          let t2: ReturnType<typeof setTimeout> | null = null;
          bgIn = await Promise.race([
            bgPrep.then(
              () => true,
              () => true,
            ),
            new Promise<boolean>((done) => (t2 = setTimeout(() => done(false), Math.max(0, limitMs)))),
          ]).finally(() => {
            if (t2 !== null) clearTimeout(t2);
          });
          // o `ready()` (decodificar o fundo que acabou de chegar) tem o que sobra do 2º teto
          readyBy = t0 + 2 * limitMs;
        }
        this.log(
          'info',
          `slide ${id}: os pacotes de mídia não chegaram em ${limitMs} ms — entra com as imagens a caminho` +
            (bgPrep ? (bgIn ? ' (o fundo chegou)' : ' (nem o fundo, depois de mais um teto)') : ''),
        );
      }
      return { resolved: this.finishResolved(id, r), late, readyBy, preload, deadline };
    } catch (err) {
      preload?.release();
      throw err;
    }
  }

  /**
   * PE55 (WAIT, f8n; pendência do PE54): o avaliador do `visibleWhen` na ENTRADA, antes de montar — o contexto do estado
   * da entrada (`e.state`) com uma CÓPIA do RNG dele (o RNG do jogo não anda: o mesmo save e a mesma semente dão o mesmo
   * jogo), `slideTime()` = 0 e o `replaying()` que a entrada vai ter. Expressão inválida ou que falha = `false` (não
   * conta, como sem avaliador).
   */
  private entryEvaluator(e: EntryPlan, slide: Slide): (expr: string) => boolean {
    let ctx: EvalContext | null = null;
    return (expr) => {
      try {
        if (!ctx) {
          let rng: Rng;
          try {
            rng = restoreRng(e.state.rng);
          } catch {
            rng = createRng(e.state.rng);
          }
          ctx = createEvalContext({
            state: e.state,
            rng,
            tables: this.tables,
            profile: this.profileData,
            slide,
            tableDefs: this.project.tables,
            slideTime: () => 0,
            saves: this.saves,
            replaying: () => this.revisit.activeAfter(e),
          });
        }
        let compiled = exprCache.get(expr);
        if (compiled === undefined) {
          try {
            compiled = compileExpr(expr);
          } catch {
            compiled = null;
          }
          if (exprCache.size > 4096) exprCache.clear();
          exprCache.set(expr, compiled);
        }
        return compiled ? isTruthy(compiled.evaluate(ctx)) : false;
      } catch {
        return false;
      }
    };
  }

  /**
   * PE47 (LOAD): o slide entrou com o `prepare` a caminho — a cada `LOAD_REBIND_POLL_MS` e no fim, `rebindImages` (cada
   * imagem aparece com o esmaecer quando o pacote DELA chega). Rejeitou depois de entrar = `warn` + `loadFailed` (as
   * imagens que faltam ficam vazias até a próxima entrada, que prepara de novo). O slide saiu antes = para.
   */
  private watchLatePrepare(run: SlideRun, late: Promise<void>): void {
    const fadeMs = RUNTIME_CONFIG.revealFadeMs;
    const rebind = (): void => {
      if (!run.disposed && !this.destroyed) run.view.rebindImages?.({ fadeMs });
    };
    const poll = setInterval(() => {
      if (run.disposed || this.destroyed) clearInterval(poll);
      else rebind();
    }, RUNTIME_CONFIG.LOAD_REBIND_POLL_MS);
    late.then(
      () => {
        clearInterval(poll);
        rebind();
      },
      (err: unknown) => {
        clearInterval(poll);
        if (run.disposed || this.destroyed) return;
        // plantão (achado da verificação da LOAD): sem `rebind()` aqui — o pacote que falhou não está mais a caminho e
        // pedir a URL de novo viraria um miss com recarga muda; o que chegou já foi trocado pela sondagem
        this.log('warn', `slide ${run.slide.id}: imagens não carregaram depois da entrada: ${errorText(err)}`);
        this.emit({ type: 'loadFailed', slide: run.slide.id, network: isNetworkFailure(err, this.win) });
      },
    );
  }

  /** O fim do `loadResolved`: recusa o slide com campos da F5 e aplica preferências/conteúdo sensível/"Sair". */
  private finishResolved(id: SlideId, r: ResolvedSlide): ResolvedSlide {
    if (hasF5Fields(r.slide))
      throw new Error(
        `slide ${id} com campos da F5 que a fonte de slides não resolveu (o jogo não mostra só os objetos próprios de um vinculado)`,
      );
    // F8 (S1, gancho; ligado no fechamento da 2b): preferências de leitura (com o mínimo do projeto), conteúdo sensível
    // (com o registro de cada troca) e o "Sair" desenhado só com a capacidade do hospedeiro
    return transformResolvedSlide(r, this.profileData.prefs, this.profileData, {
      player: this.project.player,
      sensitive: sensitiveContextOf(this.project.player, (s) => this.log('info', describeSensitiveSwap(s))),
      capabilities: this.hostInfo.capabilities,
    });
  }

  /** Campos de texto nativos mostram o valor atual da variável. */
  private syncInputs(run: SlideRun, state: GameState): void {
    for (const h of run.view.objects.values()) {
      const o = h.object;
      if (o.kind !== 'control' || o.control.type !== 'textInput') continue;
      const input = h.el.querySelector('input');
      const v = state.vars[o.control.variable];
      if (input && v !== undefined && v !== null && typeof v !== 'object') {
        // `defaultValue` = o valor que o jogo pôs (o campo só confirma o que o jogador mudar)
        input.defaultValue = String(v);
        input.value = String(v);
      }
    }
  }

  private disposeRun(run: SlideRun): void {
    if (run.disposed) return;
    run.disposed = true;
    run.abort.abort();
    if (run.module) {
      run.module.dispose();
      run.module = null;
    }
    for (const h of run.scriptHosts.values()) h.dispose();
    run.scriptHosts.clear();
    this.scriptRuns.delete(run);
    run.view.dispose();
    run.parts.clear();
    run.geom.clear();
    run.applied.clear();
  }

  private disposeStill(): void {
    if (this.stillRun) {
      this.disposeRun(this.stillRun);
      this.stillRun = null;
    }
  }

  // -------------------------------------------------------------------------
  // Timeline
  // -------------------------------------------------------------------------

  private prepareTimeline(run: SlideRun, state: GameState): void {
    const world = state.world;
    const prefs = this.profileData.prefs;
    run.tl = compileTimeline(
      run.slide,
      (obj) => {
        // com texto trocado pelo mundo, a contagem vem do DOM (o render dividiu o texto efetivo); F5: o
        // mundo pela LINHAGEM, como o render na montagem (`effectiveOverrideOf`)
        const h = run.view.get(obj);
        if (!h) return null;
        const ov = effectiveOverrideOf(world, h.object);
        if (ov?.text === undefined) return null;
        const p = h.textParts();
        return p ? { letters: p.letters.length, words: p.words.length, paragraphs: p.paragraphs.length } : null;
      },
      // F8 (S1, gancho `effectAllowed`): o filtro dos efeitos pelas preferências e pelo padrão do projeto (F8.07)
      { allow: (effect) => effectAllowed(effect, prefs, this.project.player) },
    );
    for (const w of run.tl.warnings) this.log('debug', `timeline ${run.slide.id}: ${w}`);
    // a sobreposição de pausa (e o HUD do capítulo — F6) não tem o avanço do próprio slide
    run.clock = createSlideClock(run.tl, run.overlay || run.hud ? {} : run.slide.advance);
    run.dirty = true;
    run.settled = false;
    this.applySample(run, 0, state);
  }

  private partOf(run: SlideRun, key: TargetKey): PartRef | null {
    if (run.parts.has(key)) return run.parts.get(key) ?? null;
    let ref: PartRef | null = null;
    const hash = key.lastIndexOf('#');
    const objId = hash >= 0 ? key.slice(0, hash) : key;
    const handle = run.view.get(objId);
    if (handle) {
      if (hash < 0) ref = { handle };
      else {
        const suffix = key.slice(hash + 1);
        const parts = handle.textParts();
        let part: HTMLElement | null | undefined;
        if (suffix === 'bg') part = parts?.background ?? null;
        else {
          const i = Number(suffix.slice(1));
          const list = suffix[0] === 'p' ? parts?.paragraphs : suffix[0] === 'w' ? parts?.words : parts?.letters;
          part = list?.[i];
        }
        ref = part ? { handle, part } : suffix === 'bg' ? { handle } : null;
      }
    }
    run.parts.set(key, ref);
    return ref;
  }

  private geometry(run: SlideRun, key: TargetKey): Rect {
    let r = run.geom.get(key);
    if (r) return r;
    const ref = this.partOf(run, key);
    if (!ref) r = { x: 0, y: 0, w: 1, h: 1 };
    else if (ref.part) r = ref.handle.partBounds(ref.part);
    else r = ref.handle.baseBounds();
    run.geom.set(key, r);
    return r;
  }

  private applySample(run: SlideRun, t: number, state: GameState): void {
    const tl = run.tl;
    const clock = run.clock;
    if (!tl || !clock || run.disposed || tl.targets.length === 0) {
      run.dirty = false;
      run.settled = true;
      return;
    }
    const hiddenMemo = new Map<ObjectId, boolean>();
    const sample = sampleTimeline(tl, t, clock.triggers, (k) => this.geometry(run, k), this.project.stage, undefined, {
      hiddenObjects: (id) => {
        let v = hiddenMemo.get(id);
        if (v === undefined) {
          const o = run.view.get(id)?.object;
          v = o
            ? !baseVisible(o, state.world, o.visibleWhen !== undefined ? this.evalBool(run, o.visibleWhen) : undefined)
            : false;
          hiddenMemo.set(id, v);
        }
        return v;
      },
    });
    for (const [key, v] of sample.visuals) {
      const sig = `${v.tx.toFixed(3)},${v.ty.toFixed(3)},${v.sx.toFixed(4)},${v.sy.toFixed(4)},${v.rot.toFixed(3)},${v.opacity.toFixed(4)},${v.visible},${v.clip}`;
      if (run.applied.get(key) === sig) continue;
      run.applied.set(key, sig);
      const ref = this.partOf(run, key);
      if (!ref) continue;
      ref.handle.setVisual(v, ref.part);
    }
    run.dirty = false;
  }

  /** Um quadro de um slide montado. `now` = tempo do domínio (jogo ou real). */
  private stepRun(run: SlideRun, now: number): void {
    if (!run.started || run.disposed || !run.clock || !run.tl) return;
    const state = this.gameState;
    if (!state) return;
    const t = (now - run.t0) * run.speed;
    const upd = run.clock.update(t);
    if (upd.started.length) {
      run.dirty = true;
      run.settled = false;
    }
    if (upd.exit && !run.overlay && !run.hud && run === this.cur) {
      // F6: "Só deixar avançar quando…" falsa = o auto-avanço ESPERA (e avisa 1× — o jogo não trava calado)
      if (this.advanceOpen(run, true)) this.autoNext(state);
      else {
        run.exitWaiting = true;
        if (!run.exitWarned) {
          run.exitWarned = true;
          this.log(
            'warn',
            `o tempo do "Avançar" de ${run.slide.id} acabou, mas "Só deixar avançar quando…" está falsa: esperando`,
            { slide: run.slide.id, site: 'advance.when' },
          );
        }
      }
    } else if (run.exitWaiting && run === this.cur && !this.navigating && this.advanceOpen(run, false)) {
      run.exitWaiting = false;
      this.autoNext(state);
    }
    // F6: temporizadores (relógio do JOGO desde o fim da transição de entrada — sem a velocidade do texto)
    if (run.timers && run === this.cur) this.fireTimers(run, now - run.t0);
    // F6: o que depende de `slideTime()` é reavaliado a cada quadro
    if (run.perFrame) {
      try {
        run.view.refresh();
      } catch (e) {
        this.log('warn', `refresh falhou: ${errorText(e)}`);
      }
      if (run.imageExprs.length) this.checkImageExprs(run);
    }
    const complete = run.clock.isComplete(t);
    const animating = !complete || run.tl.hasInfinite || t < run.forceUntil;
    if (run.dirty || animating || !run.settled) {
      this.applySample(run, t, state);
      run.settled = !animating;
    }
    // F5 (P01): "fala completa" — o fim da máquina de escrever/entradas (o Auto da P02 conta daqui)
    if (
      complete &&
      !run.completeSent &&
      !run.overlay &&
      run === this.cur &&
      this.tapAnywhere(run) &&
      !this.moduleBlocks(run)
    ) {
      run.completeSent = true;
      const line = run.resolved.line;
      this.emit(
        line
          ? { type: 'lineComplete', slide: run.slide.id, line, byTap: run.tapCompleted }
          : { type: 'lineComplete', slide: run.slide.id, byTap: run.tapCompleted },
      );
    }
    for (const c of run.clock.commands(t)) this.mediaCommand(run, c.target, c.cmd);
    this.checkMediaTrims(run);
  }

  /** Auto-avanço: `next` (com o "Mostrar na sequência só quando…"). */
  private autoNext(state: GameState): void {
    const req = sequentialRequest(this.project, this.index, state.slideId, 'next', this.skip);
    if (req) void this.navigate(req.kind === 'slide' ? { ...req, via: 'next' } : req, 'auto');
  }

  /**
   * F6: "Só deixar avançar quando…" (`Advance.when`) deixa avançar agora? Falsa = o avanço espera; `emit` = sai o
   * `GameEvent 'trigger'` com o que ela espera (o ▶ do player pulsa por ele).
   */
  private advanceOpen(run: SlideRun, emit: boolean): boolean {
    if (run.slide.advance.when === undefined) return true;
    return this.logic.advanceOpen(run.slide, emit);
  }

  /** F6: os temporizadores do slide que vencem em `t` (ms desde o fim da transição) — cada um, uma lista própria. */
  private fireTimers(run: SlideRun, t: number): void {
    const timers = run.timers;
    if (!timers || this.navigating || run.abort.signal.aborted) return;
    for (const timer of timers.due(t)) {
      if (timer.when !== undefined) {
        let ok: boolean;
        try {
          ok = testCondition(timer.when, run.evalCtx);
        } catch (e) {
          this.warnOnce(
            `timer:${run.slide.id}:${timer.id}`,
            `condição do temporizador ${timer.id} falhou (não disparou): ${errorText(e)}`,
            {
              slide: run.slide.id,
              site: `slide.timer:${timer.id}`,
            },
          );
          ok = false;
        }
        if (!ok) {
          // o "esperando" do temporizador: só no modo dev (o mesmo das regras — `LogicSessionEnv.debug`)
          if (this.devMode)
            this.emit({
              type: 'trigger',
              id: timer.id,
              kind: 'timer',
              owner: 'slide',
              ownerId: run.slide.id,
              fired: false,
              waiting: timer.when,
              now: conditionNow(timer.when, run.evalCtx),
            });
          continue;
        }
      }
      this.emit({ type: 'trigger', id: timer.id, kind: 'timer', owner: 'slide', ownerId: run.slide.id, fired: true });
      timers.begin(timer.id);
      void this.runList(run, timer.actions, undefined, { site: `slide.timer:${timer.id}` }).finally(() =>
        timers.end(timer.id),
      );
    }
  }

  /** Registro de aviso 1× por chave. */
  private warnOnce(key: string, message: string, data?: JsonObject): void {
    if (this.warnedOnce.has(key)) return;
    this.warnedOnce.add(key);
    this.log('warn', message, data);
  }

  // -------------------------------------------------------------------------
  // Laço de quadros
  // -------------------------------------------------------------------------

  /**
   * Garante UM laço de quadros. Dentro de um quadro (ex.: `resume` pelo clique no "Despausar",
   * Esc/P) não agenda nada: o próprio quadro se reagenda no fim. Antes, o `resume` síncrono no
   * meio do quadro encontrava `frameHandle` nulo e abria um 2º laço (medido no Edge: 60 → 120 →
   * 359 → 661 quadros do jogo por segundo depois de 1/5/10 "Despausar").
   */
  private ensureLoop(): void {
    if (this.frameHandle || this.inFrame || this.destroyed) return;
    this.lastFrameAt = null;
    this.frameHandle = this.sched.frame(this.frame);
  }

  private stopLoop(): void {
    this.frameHandle?.cancel();
    this.frameHandle = null;
  }

  private readonly frame = (): void => {
    this.frameHandle = null;
    if (this.destroyed) return;
    this.inFrame = true;
    try {
      const now = this.sched.now();
      const dt =
        this.lastFrameAt === null
          ? 0
          : Math.max(0, Math.min(now - this.lastFrameAt, RUNTIME_CONFIG.maxDtSeconds * 1000));
      this.lastFrameAt = now;
      this.realTime = now;
      if (!this.isPaused && !this.isHalted) {
        this.gameTime += dt;
        // tempo de jogo do save (relógio do JOGO: pausa, telas do player e segundo plano não contam)
        if (this.gameState) this.gameState.playtimeMs += dt;
      }
      this.frames++;
      // pausa no COMEÇO do quadro: quando o `processInput` a FECHA (toque no ⏵ do `pauseSlide`, Esc/P), o módulo do
      // slide não recebe o `tick` deste quadro — a entrada (o toque que fechou a pausa) não é dele e o relógio do jogo
      // não andou (pedido 6 da G1, `packages/modules/CONTRACT.md`; W5)
      const pausedAtStart = this.isPaused;
      this.processInput();
      this.resolveTimers();
      // W18 (celular-06): o ▶ some enquanto o minigame segura o toque e volta quando ele termina sem navegar
      if (this.cur) this.syncAdvanceSlots(this.cur);
      if (this.cur && !this.isPaused && !this.isHalted) {
        this.stepRun(this.cur, this.gameTime);
        if (this.cur?.module && !this.cur.module.ended && !pausedAtStart) this.cur.module.tick(dt / 1000);
      }
      if (this.overlayRun) {
        this.stepRun(this.overlayRun, this.realTime);
        if (this.overlayRun?.module && !this.overlayRun.module.ended) this.overlayRun.module.tick(dt / 1000);
      }
      // F6: o HUD do capítulo anda no relógio do JOGO (congela com a pausa, como o slide de baixo)
      if (this.hudRun && !this.isPaused && !this.isHalted) this.stepRun(this.hudRun, this.gameTime);
      // F6: as animações (`fadeOut`/`moveTo`) das funções de script, como as do módulo do slide
      if (this.scriptRuns.size) this.tickScriptHosts(dt / 1000);
      // F6: ponto de avaliação (iv) — fim do quadro de um módulo que escreveu variável
      if (this.moduleWrote) {
        this.moduleWrote = false;
        this.logicChanged();
      }
      this.stepMediaFades(now);
    } catch (e) {
      this.log('error', `erro no quadro: ${errorText(e)}`);
    } finally {
      this.inFrame = false;
    }
    // reagenda só se ninguém agendou no meio (halt → start no mesmo quadro já tem o seu)
    if (!this.isHalted && !this.destroyed && this.frameHandle === null) this.frameHandle = this.sched.frame(this.frame);
  };

  /**
   * F6 (L02): um quadro dos hospedeiros das FUNÇÕES de script ("Executar macro:" — `fadeOut`/`moveTo` do `api.obj`).
   * Relógio do JOGO (a pausa e as telas do player congelam; o hospedeiro mede pelo `now()` dele), na pausa sobreposta
   * o relógio real — os mesmos do módulo do slide e do da pausa.
   */
  private tickScriptHosts(dt: number): void {
    const gameRuns = !this.isPaused && !this.isHalted;
    for (const run of [...this.scriptRuns]) {
      if (run.disposed) {
        this.scriptRuns.delete(run);
        continue;
      }
      if (!run.overlay && !gameRuns) continue;
      for (const h of [...run.scriptHosts.values()]) if (!h.ended) h.tick(dt);
    }
  }

  private stepMediaFades(now: number): void {
    for (const [el, f] of this.mediaFades) {
      const p = f.ms > 0 ? Math.min(1, Math.max(0, (now - f.t0) / f.ms)) : 1;
      try {
        el.volume = this.mediaVolume(f.spec, el) * p;
      } catch {
        // elemento já liberado
      }
      if (p >= 1) this.mediaFades.delete(el);
    }
  }

  private resolveTimers(): void {
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i] as Timer;
      const now = t.domain === 'game' ? this.gameTime : this.realTime;
      if (now >= t.due) {
        this.timers.splice(i, 1);
        t.resolve();
      }
    }
  }

  private wait(
    ms: number,
    domain: 'game' | 'real',
    signal: { aborted: boolean; addEventListener(type: 'abort', l: () => void, o?: { once?: boolean }): void },
  ): Promise<void> {
    if (signal.aborted || ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const now = domain === 'game' ? this.gameTime : this.sched.now();
      const timer: Timer = { due: now + ms, domain, resolve };
      this.timers.push(timer);
      signal.addEventListener(
        'abort',
        () => {
          const i = this.timers.indexOf(timer);
          if (i >= 0) this.timers.splice(i, 1);
          resolve();
        },
        { once: true },
      );
    });
  }

  // -------------------------------------------------------------------------
  // Entrada
  // -------------------------------------------------------------------------

  private minTargetPt(): number {
    const host = this.stageRef.host;
    const { w, h } = this.project.stage;
    const scale = Math.min((host.clientWidth || w) / w, (host.clientHeight || h) / h) || 1;
    return (this.project.player.minTouchPx ?? 44) / scale;
  }

  private tapAnywhere(run: SlideRun): boolean {
    return (
      !run.overlay &&
      !run.hud &&
      run.slide.advance.tapAnywhere === true &&
      this.project.player.dialogueTapAdvance !== false
    );
  }

  /**
   * W17 (erick-01): o minigame/cartão do slide está em andamento (carregando, rodando ou esperando a resposta do
   * cartão)? Então o toque é DELE: tocar no palco, `confirm` (Enter, o botão "Fogo" da tela) e o pular não rodam o
   * pipeline do toque — antes, num slide de fala (`tapAnywhere`, o que o "Novo Slide" de uma fala cria) o 1º toque
   * levava ao slide SEGUINTE sem vencer nem perder. O minigame continua recebendo a entrada (`ctx.input`).
   */
  private moduleBlocks(run: SlideRun): boolean {
    return run.moduleBusy > 0 || (run.module !== null && !run.module.ended);
  }

  /**
   * W18 (celular-06, fechamento — pedido 1 do grupo pipeline): o ▶ da vaga `advance` promete "toque para continuar".
   * Enquanto o minigame/cartão do slide segura o toque (`moduleBlocks`; e, da montagem ao começo do relógio, o slide
   * que vai começar um — o ▶ não pisca na transição) ele some. Quando o módulo termina SEM navegar, o toque volta a
   * avançar (W17) e o ▶ volta — só onde tocar avança pela regra EFETIVA do projeto (`tapAdvances` com `player`; o
   * resolvido já o escondeu onde não avança), com a visibilidade que o mundo der a ele. O ▶ com clique próprio é botão
   * (o toque nele não é do módulo) e fica. A sobreposição de pausa e o HUD não têm o avanço do slide.
   * W19 (REG3-02): o mesmo vale enquanto o "Só deixar avançar quando…" (`Advance.when`) está FALSO (`advanceWhenHolds`):
   * o ▶ some e volta quando a condição valer.
   */
  private syncAdvanceSlots(run: SlideRun): void {
    if (run.overlay || run.hud || run.disposed) return;
    const slots = run.resolved.layout?.slots;
    if (!slots?.some((s) => s.role === 'advance')) return;
    const hold =
      this.moduleBlocks(run) ||
      (!run.started && (run.slide.module !== undefined || run.slide.challenge !== undefined)) ||
      this.advanceWhenHolds(run);
    if (hold === (run.advanceHeld !== null)) return;
    if (hold) {
      const held: ObjectHandle[] = [];
      for (const s of slots) {
        if (s.role !== 'advance') continue;
        const h = run.view.get(s.object);
        if (!h || h.object.hidden || h.object.on?.click?.length) continue;
        h.setVisible(false);
        this.invalidate(h);
        held.push(h);
      }
      run.advanceHeld = held;
      return;
    }
    const held = run.advanceHeld ?? [];
    run.advanceHeld = null;
    if (!tapAdvances(run.slide, this.project.player)) return;
    const world = this.gameState?.world;
    for (const h of held) {
      h.setVisible((world ? effectiveOverrideOf(world, h.object)?.visible : undefined) ?? true);
      this.invalidate(h);
    }
  }

  /**
   * W19 (REG3-02): "Só deixar avançar quando…" (`Advance.when`) FALSA segura o avanço — o ▶ some enquanto ela segura e
   * volta quando ela valer (antes o ▶ ficava prometendo o toque e tocar nele ou no palco não fazia nada). Avaliada no
   * contexto do PRÓPRIO slide (vale da montagem: o ▶ não pisca na transição); condição que falha ao avaliar não segura
   * (o avanço fica liberado — `LogicSession.advanceOpen` registra o erro no toque).
   */
  private advanceWhenHolds(run: SlideRun): boolean {
    const when = run.slide.advance.when;
    if (when === undefined) return false;
    try {
      return !testCondition(when, run.evalCtx);
    } catch {
      return false;
    }
  }

  private runTime(run: SlideRun): number {
    return ((run.overlay ? this.realTime : this.gameTime) - run.t0) * run.speed;
  }

  private processInput(): void {
    const f = this.inputState.frame();
    this.lastFrame = f;
    if (this.isHalted) return;
    if (this.navigating) {
      // durante a transição a entrada é ignorada; a pausa fica na fila — sem slide na tela (o 1º
      // ainda carregando), a pausa nativa abre/fecha na hora (mesma regra do ❚❚ e do Voltar)
      if (f.pressed.has('pause')) {
        if (this.cur) this.pendingPause = true;
        else if (this.isPaused) this.resume();
        else this.pause();
      }
      // V08 (4) (decisão 7 da L04-B, W13 onda 2): o toque/confirmar DURANTE a transição de entrada a COMPLETA na hora e
      // NÃO conta para o slide novo (como o 1º toque completa a máquina de escrever — DECISOES #8). O gesto cujo
      // `pointerdown` caiu na transição e o `pointerup` depois dela também não vira clique: ele começou na visão do
      // slide antigo (`attachInput`, `v !== g.view`)
      if (this.transitionAbort && (f.pressed.has('confirm') || f.events.some((e) => e.type === 'click')))
        this.transitionAbort.abort();
      this.repeater.reset();
      return;
    }
    for (const action of f.pressed) this.onAction(action);
    if (this.repeater.tick(f.held.has('skip'), this.sched.now())) this.onSkip();
    for (const e of f.events) {
      if (this.navigating) break;
      switch (e.type) {
        case 'click':
          this.onClick(e.object, e.link);
          break;
        case 'hoverEnter':
          this.onHover(e.object, e.link);
          break;
        case 'text':
          this.onText(e.target, e.value);
          break;
        default:
          break;
      }
    }
  }

  private activeRun(): SlideRun | null {
    if (this.overlayRun) return this.overlayRun;
    if (this.isPaused) return null;
    return this.cur;
  }

  private onAction(action: string): void {
    if (action === 'pause') {
      if (this.isPaused) this.resume();
      else this.pause();
      return;
    }
    if (action === 'dev') {
      if (this.devMode) this.emit({ type: 'menu', menu: 'dev' });
      return;
    }
    const run = this.activeRun();
    if (!run) return;
    // F8 (fechamento, AC (10)): as escolhas valem também na SOBREPOSIÇÃO da pausa (a pausa desenhada pelo teclado)
    if (run.slide.choices && (action === 'up' || action === 'down' || action === 'confirm')) {
      if (action === 'confirm') this.confirmChoice(run);
      else this.moveChoice(run, action === 'up' ? -1 : 1);
      return;
    }
    if (action === 'confirm' && this.tapAnywhere(run)) {
      if (!this.moduleBlocks(run)) this.tapPipeline(run);
      return;
    }
    const list = run.slide.input?.[action];
    if (list?.length) void this.runList(run, list);
  }

  /**
   * Segurar `skip` repete o pipeline do toque e PARA em escolhas, módulos, telas que esperam
   * resposta (prompt, mensagem modal, cartão) e no fim do capítulo (FORMATO §5.1).
   */
  private onSkip(): void {
    const run = this.activeRun();
    if (!run || run.overlay || !this.tapAnywhere(run) || run.slide.choices) return;
    if (this.moduleBlocks(run) || this.uiOpen > 0) return;
    if (run.started && run.clock?.isComplete(this.runTime(run)) && this.tapEndsChapter(run)) return;
    // F5 (P01): a regra do player ("só o lido", P02) decide se o pular passa por este slide
    if (this.canSkipHook && run.started && !this.skipAllowed(run)) return;
    this.tapPipeline(run);
  }

  private skipAllowed(run: SlideRun): boolean {
    const hook = this.canSkipHook;
    if (!hook) return true;
    const info: SkipInfo = {
      seenBefore: run.seenBefore,
      line: run.resolved.line,
      slide: run.slide,
      hasTextInput: hasTextInput(run.view),
    };
    try {
      return hook(run.slide.id, info) !== false;
    } catch (e) {
      // gancho quebrado não pula nada (o jogador continua no controle)
      this.log('warn', `canSkip falhou em ${run.slide.id}: ${errorText(e)}`);
      return false;
    }
  }

  /** As `tapActions` do slide levam ao fim do capítulo (`endShow`, `completeChapter`, `next` no último)? */
  private tapEndsChapter(run: SlideRun): boolean {
    const list = run.slide.advance.tapActions ?? [{ do: 'next' } as Action];
    for (const a of list) {
      if (a.do === 'endShow' || a.do === 'completeChapter') return true;
      if (
        a.do === 'next' &&
        resolveSequential(this.index, run.slide.id, 'next', this.skip ? { skip: this.skip } : {}) === null
      )
        return true;
    }
    return false;
  }

  private tapPipeline(run: SlideRun): AdvanceResult {
    if (!run.started || !run.clock || run.disposed) return 'blocked';
    if (run.slide.choices) {
      this.confirmChoice(run);
      return 'blocked';
    }
    const r = run.clock.tap(this.runTime(run));
    run.dirty = true;
    run.settled = false;
    if (r === 'actions') {
      // F6: "Só deixar avançar quando…" falsa = o toque NÃO roda as `tapActions` (o evento `trigger` sai: o ▶ pulsa)
      if (!this.advanceOpen(run, true)) return 'blocked';
      void this.runList(run, run.slide.advance.tapActions ?? [{ do: 'next' }], undefined, { site: 'advance.tap' });
      return 'advanced';
    }
    run.tapCompleted = true;
    return 'completed';
  }

  /** F5 (P01): arrasto vertical do dedo (`attachInput`) → evento `swipe` (o histórico da P02). */
  private onSwipe(direction: 'up' | 'down', distance: number): void {
    if (this.isHalted || this.destroyed || this.isPaused || this.navigating || this.overlayRun) return;
    const run = this.cur;
    if (!run || run.disposed) return;
    this.emit({ type: 'swipe', direction, distance, slide: run.slide.id });
  }

  private onClick(object: ObjectId | null, link?: { paragraph: number; run: number }): void {
    // F6: objeto do HUD do capítulo (o toque já foi decidido no HUD — nunca é "qualquer lugar")
    if (object !== null && this.hudInputView()) {
      const hh = this.hudRun?.view.get(object);
      if (hh) {
        this.onHudClick(hh, link);
        return;
      }
    }
    const run = this.activeRun();
    if (!run) return;
    if (object === null) {
      if (run.overlay) return;
      // W17 (erick-01): com o minigame/cartão do slide em andamento, o toque fora de objeto é DELE
      if (this.moduleBlocks(run)) return;
      if (this.tapAnywhere(run)) this.tapPipeline(run);
      else if (!this.project.player.kiosk && run.slide.advance.onClick && run.started) {
        // W19 (PPTX-01): apresentação COMUM (fora do quiosque), como no PowerPoint: o clique mostra antes o próximo
        // grupo "Ao Clicar" do slide (completando o que ainda entra); só sem grupo pendente ele troca de slide (antes o
        // 1º clique pulava para o seguinte e o conteúdo "Ao Clicar" nunca aparecia)
        if (run.clock?.clickStep(this.runTime(run))) {
          run.dirty = true;
          run.settled = false;
          return;
        }
        if (!this.advanceOpen(run, true)) return;
        const req = sequentialRequest(this.project, this.index, this.requireState().slideId, 'next', this.skip);
        if (req) void this.navigate(req, 'tap');
      }
      return;
    }
    const h = run.view.get(object);
    if (!h) return;
    let list: Action[] | undefined;
    if (link) {
      const o = h.object;
      list = o.kind === 'shape' ? o.text?.paragraphs[link.paragraph]?.runs[link.run]?.link?.click : undefined;
    } else list = h.object.on?.click;
    // gatilho de sequência interativa: o passo dispara e o clique NÃO chega ao slide
    if (run.tl && run.clock && run.tl.interactive.some((s) => s.trigger === object)) {
      const t = this.runTime(run);
      if (run.clock.triggerInteractive(object, t)) {
        const seq = run.tl.interactive.find((s) => s.trigger === object);
        const longest = Math.max(0, ...(seq?.groups.map((g) => g.end) ?? [0]));
        run.forceUntil = Math.max(run.forceUntil, t + longest + 50);
        run.dirty = true;
        run.settled = false;
      }
    }
    const items = run.slide.choices?.items;
    if (items && items.includes(object)) {
      run.choice = items.indexOf(object);
      this.highlightChoice(run);
      // F8 (S1, gancho): o item das escolhas foi ATIVADO (`core/passage.ts`, F8.14)
      this.choiceActivated(run, object);
    }
    if (list?.length && list.every((a) => a.do === 'unsupported') && run.module && !run.module.ended) {
      // com um módulo rodando no slide, o toque é DELE (`ctx.input.taps()`/`tapped()`): a interface do
      // minigame que o importador marcou como `unsupported` (cartas da batalha, loja) não mostra aviso
      this.log('debug', `toque em ${object}: entregue ao módulo`);
      return;
    }
    if (list?.length && list.every((a) => a.do === 'unsupported')) {
      // botão de um recurso que ainda não existe no player (ex.: os botões dos módulos de cartas na pausa
      // do SUB, módulos da F2b): o toque não fica mudo (aceitação da F0)
      this.log(
        'debug',
        `toque em ${object}: ${list.map((a) => (a.do === 'unsupported' ? a.reason : a.do)).join('; ')}`,
      );
      this.emit({ type: 'message', text: UNSUPPORTED_TEXT, style: 'toast' });
      void this.ui.message?.(UNSUPPORTED_TEXT, 'toast');
      return;
    }
    if (!list?.length) return;
    const go = (): void =>
      void this.runList(run, list, undefined, { site: `${link ? 'run.link.click' : 'object.click'}:${object}` });
    // Depois da F8 (PE38): a pergunta do OBJETO (`on.confirm`) antes de qualquer ação do clique (não do link de trecho)
    const kind = link ? undefined : h.object.on?.confirm;
    if (kind) void this.confirmThen(run, kind, go);
    else go();
  }

  /**
   * Depois da F8 (PE38): `Interactions.confirm` — pergunta ao player (`GameUi.confirm`, o diálogo nativo do tipo) e só
   * com Sim roda `go` (a lista inteira do clique); Não, o slide saindo ou a falha da pergunta = nada acontece
   * (registrado). Sem `ui.confirm` = segue sem perguntar (como as ações com `confirm`, PE31).
   */
  private async confirmThen(run: SlideRun, kind: ConfirmKind, go: () => void): Promise<void> {
    const ask = this.ui.confirm;
    if (!ask) {
      go();
      return;
    }
    const signal = run.abort.signal;
    let ok = false;
    this.uiOpen++;
    try {
      ok = await settleOnAbort(ask.call(this.ui, { kind }, signal), signal, false);
    } catch (e) {
      this.log('warn', `confirmação falhou (${kind}): ${errorText(e)} — nada acontece`);
      return;
    } finally {
      this.uiOpen--;
    }
    if (!ok) {
      this.log('info', `confirmação recusada (${kind}): nada acontece`);
      return;
    }
    if (run.disposed || this.destroyed) return;
    go();
  }

  private onHover(object: ObjectId, link?: { paragraph: number; run: number }): void {
    // F6: "passar o mouse"/toque num objeto do HUD do capítulo (a lista é do slide de baixo)
    const hh = this.hudInputView() ? this.hudRun?.view.get(object) : undefined;
    if (hh && this.hudRun && this.cur) {
      const o = hh.object;
      const list = link
        ? o.kind === 'shape'
          ? o.text?.paragraphs[link.paragraph]?.runs[link.run]?.link?.hover
          : undefined
        : o.on?.hover;
      if (list?.length) void this.runList(this.hudRun, list, 'slide', { site: `hud.hover:${object}`, owner: this.cur });
      return;
    }
    const run = this.activeRun();
    if (!run) return;
    const h = run.view.get(object);
    if (!h) return;
    let list: Action[] | undefined;
    if (link) {
      const o = h.object;
      list = o.kind === 'shape' ? o.text?.paragraphs[link.paragraph]?.runs[link.run]?.link?.hover : undefined;
    } else list = h.object.on?.hover;
    const items = run.slide.choices?.items;
    if (items && items.includes(object)) {
      run.choice = items.indexOf(object);
      this.highlightChoice(run);
    }
    if (list?.length)
      void this.runList(run, list, undefined, { site: `${link ? 'run.link.hover' : 'object.hover'}:${object}` });
  }

  private onText(target: ObjectId, value: string): void {
    const run = [this.overlayRun, this.cur].find((r) => r && r.view.get(target)) ?? null;
    const o = run?.view.get(target)?.object;
    if (!run || !o || o.kind !== 'control' || o.control.type !== 'textInput') return;
    const state = this.requireState();
    const def = this.varDefs.get(o.control.variable);
    if (!def) {
      this.log('warn', `campo de texto ligado a variável não declarada: ${o.control.variable}`);
      return;
    }
    if (def.type === 'number') {
      const n = Number(value.trim().replace(',', '.'));
      if (value.trim() !== '' && Number.isFinite(n)) state.vars[def.name] = n;
      else this.log('info', `campo numérico com valor não numérico ignorado (${def.name})`);
    } else if (def.type === 'boolean') state.vars[def.name] = value.trim() !== '' && value.trim() !== '0';
    else if (def.type === 'string') state.vars[def.name] = value;
    this.refreshViews();
    if (o.control.onSubmit?.length)
      void this.runList(run, o.control.onSubmit, undefined, { site: `control.submit:${target}` });
    // F6: sem ação de confirmar, a escrita do campo é avaliada aqui (o fim da lista faria isso)
    else this.logicChanged();
  }

  // ---- escolhas -----------------------------------------------------------

  private choiceEnabled(run: SlideRun, id: ObjectId): boolean {
    const h = run.view.get(id);
    if (!h) return false;
    const st = this.requireState();
    const o = h.object;
    if (!baseVisible(o, st.world, o.visibleWhen ? this.evalBool(run, o.visibleWhen) : undefined)) return false;
    return o.enabledWhen ? this.evalBool(run, o.enabledWhen) : true;
  }

  private initChoices(run: SlideRun): void {
    const ch = run.slide.choices;
    if (!ch || !ch.items.length) return;
    let i = Math.min(Math.max(0, ch.initial ?? 0), ch.items.length - 1);
    for (let k = 0; k < ch.items.length && !this.choiceEnabled(run, ch.items[i] as ObjectId); k++)
      i = (i + 1) % ch.items.length;
    run.choice = i;
    this.highlightChoice(run);
  }

  private moveChoice(run: SlideRun, delta: number): void {
    const ch = run.slide.choices;
    if (!ch || !ch.items.length) return;
    const n = ch.items.length;
    const wrap = ch.wrap ?? true;
    let i = run.choice < 0 ? 0 : run.choice;
    for (let k = 0; k < n; k++) {
      let j = i + delta;
      if (j < 0 || j >= n) {
        if (!wrap) return;
        j = (j + n) % n;
      }
      i = j;
      if (this.choiceEnabled(run, ch.items[i] as ObjectId)) {
        run.choice = i;
        this.highlightChoice(run);
        return;
      }
    }
  }

  private highlightChoice(run: SlideRun): void {
    const ch = run.slide.choices;
    if (!ch) return;
    const color = ch.selectedFill?.type === 'solid' ? ch.selectedFill.color.slice(0, 7) : '#007AE5';
    ch.items.forEach((id, i) => {
      const h = run.view.get(id);
      if (!h) return;
      const sel = i === run.choice;
      h.el.dataset['nvSelected'] = sel ? '1' : '0';
      h.el.style.filter = sel ? `drop-shadow(0 0 4px ${color}) drop-shadow(0 0 2px ${color})` : '';
      if (ch.disabledColor) h.el.style.opacity = this.choiceEnabled(run, id) ? '' : '0.55';
    });
  }

  private confirmChoice(run: SlideRun): void {
    const ch = run.slide.choices;
    if (!ch || !run.clock) return;
    const t = this.runTime(run);
    if (run.started && !run.clock.isComplete(t)) {
      run.clock.complete(t);
      run.dirty = true;
      run.settled = false;
      return;
    }
    const id = ch.items[run.choice];
    if (id === undefined || !this.choiceEnabled(run, id)) return;
    // F8 (S1, gancho): o item das escolhas foi ATIVADO (`core/passage.ts`, F8.14)
    this.choiceActivated(run, id);
    const on = run.view.get(id)?.object.on;
    const list = on?.click;
    if (!list?.length) return;
    // Depois da F8 (PE38): a pergunta do objeto vale também na escolha confirmada pelo teclado
    if (on?.confirm) void this.confirmThen(run, on.confirm, () => void this.runList(run, list));
    else void this.runList(run, list);
  }

  /** F8 (S1, gancho `onChoiceActivated`): só com o jogo andando (o estado vivo é o da partida). */
  private choiceActivated(run: SlideRun, item: ObjectId): void {
    const state = this.gameState;
    if (!state) return;
    try {
      onChoiceActivated({ state, project: this.project, index: this.index }, run.slide.id, item);
    } catch (e) {
      this.log('warn', `passagem (escolha ${item}): ${errorText(e)}`);
    }
  }

  // -------------------------------------------------------------------------
  // Listas de ações
  // -------------------------------------------------------------------------

  /**
   * Roda uma lista de NÍVEL MAIS ALTO e aplica a navegação pedida. F6 (L02): com regras valendo, o intérprete
   * recebe os pontos de avaliação (`LogicSession.hooks`); `site` vai nos registros; `owner` = o slide dono do
   * sinal e da navegação (as listas do HUD rodam no host/contexto do HUD, mas são do slide de BAIXO).
   */
  private async runList(
    run: SlideRun,
    list: readonly Action[],
    context?: 'slide' | 'onExit' | 'pauseOverlay',
    opts: { site?: string; owner?: SlideRun } = {},
  ): Promise<void> {
    const state = this.gameState;
    const owner = opts.owner ?? run;
    if (!state || !list.length || run.disposed || owner.disposed) return;
    const ctxName = context ?? (owner.overlay ? 'pauseOverlay' : 'slide');
    run.lists++;
    this.listsRunning++;
    try {
      const ctx: ActionContext = {
        project: this.project,
        index: this.index,
        state,
        rng: this.rng,
        host: run.host,
        eval: run.evalCtx,
        signal: owner.abort.signal,
        context: ctxName,
      };
      if (opts.site !== undefined) ctx.site = opts.site;
      if (this.skip) ctx.skip = this.skip;
      if (ctxName !== 'onExit' && (owner === this.cur || owner === this.overlayRun) && this.logic.active)
        ctx.logic = this.logic.hooks;
      const res = await runActions(list, ctx);
      if (!run.disposed) {
        this.refreshViews();
        run.dirty = true;
        run.settled = false;
      }
      if (res.navigation && ctxName !== 'onExit' && !owner.disposed && state === this.gameState) {
        if (owner.overlay) {
          // navegação na pausa: fecha e navega a partir do slide de baixo
          if (owner === this.overlayRun) await this.navigate(res.navigation);
        } else if (owner === this.cur) await this.navigate(res.navigation);
      }
    } catch (e) {
      this.log('error', `lista de ações falhou: ${errorText(e)}`);
    } finally {
      run.lists--;
      this.listsRunning--;
    }
  }

  /**
   * F6: as ações de UMA regra como lista de nível mais alto PRÓPRIA (pontos (ii)–(v); FORMATO §5.9.2 item 6)
   * no slide ativo (a pausa, se aberta; senão o atual), dentro da cascata. Devolve a navegação pedida SEM aplicar
   * (a `LogicSession` aplica a última, depois de todas as regras do ponto).
   */
  private async runRuleList(
    actions: readonly Action[],
    site: string,
    cascade: Cascade,
  ): Promise<NavigationRequest | null> {
    const state = this.gameState;
    const run = this.overlayRun ?? this.cur;
    if (!state || !actions.length || !run || run.disposed) return null;
    run.lists++;
    this.listsRunning++;
    try {
      const ctx: ActionContext = {
        project: this.project,
        index: this.index,
        state,
        rng: this.rng,
        host: run.host,
        eval: run.evalCtx,
        signal: run.abort.signal,
        context: run.overlay ? 'pauseOverlay' : 'slide',
        logic: this.logic.hooks,
        cascade,
        site,
      };
      if (this.skip) ctx.skip = this.skip;
      const res = await runActions(actions, ctx);
      if (!run.disposed) {
        this.refreshViews();
        run.dirty = true;
        run.settled = false;
      }
      return res.navigation && !run.disposed && state === this.gameState ? res.navigation : null;
    } catch (e) {
      this.log('error', `regra ${site} falhou: ${errorText(e)}`, { site });
      return null;
    } finally {
      run.lists--;
      this.listsRunning--;
    }
  }

  /**
   * F6: ponto de avaliação fora de uma lista (quadro de módulo que escreveu variável, campo de texto, `setVar`
   * do modo dev): as regras olham as mudanças pendentes como listas próprias.
   */
  private logicChanged(): void {
    if (!this.logic.active) return;
    void this.logic.changed().catch((e: unknown) => this.log('error', `regras falharam: ${errorText(e)}`));
  }

  private async runOnExit(run: SlideRun): Promise<void> {
    if (run.exited) return;
    run.exited = true;
    const list = run.slide.onExit;
    if (!list?.length || !this.gameState) return;
    // o sinal do slide já foi abortado: o onExit roda com um sinal próprio
    const signal = new AbortController().signal;
    try {
      await runActions(list, {
        project: this.project,
        index: this.index,
        state: this.gameState,
        rng: this.rng,
        host: run.host,
        eval: run.evalCtx,
        signal,
        context: 'onExit',
      });
    } catch (e) {
      this.log('error', `onExit falhou: ${errorText(e)}`);
    }
  }

  private refreshViews(): void {
    for (const r of [this.cur, this.overlayRun, this.hudRun]) {
      if (!r || r.disposed) continue;
      try {
        r.view.refresh();
      } catch (e) {
        this.log('warn', `refresh falhou: ${errorText(e)}`);
      }
      this.refitChoices(r);
      if (r.slide.choices && !r.hud) this.highlightChoice(r);
      if (r.imageExprs.length) this.checkImageExprs(r);
    }
  }

  /**
   * PE23/PE16: refaz o menu de escolha MONTADO (só as opções visíveis empilhadas, na escala de agora) sem remontar o
   * slide — `ChoiceRefit` em `choice-targets.ts`. Nada mudou = nada feito.
   */
  private refitChoices(run: SlideRun | null): void {
    if (!run || run.disposed) return;
    const refit = this.choiceRefits.get(run);
    const st = this.gameState;
    if (!refit || !st) return;
    try {
      const moved = refit.update(
        this.project,
        this.stageRef.host,
        this.win,
        choiceVisibility(st.world, (expr) => this.evalBool(run, expr)),
        (id) => run.view.get(id),
        (o) => {
          const ov = effectiveOverrideOf(st.world, o);
          return ov?.x !== undefined || ov?.y !== undefined;
        },
      );
      for (const h of moved) this.invalidate(h as ObjectHandle);
    } catch (e) {
      this.log('warn', `menu de escolha: reajuste falhou: ${errorText(e)}`);
    }
  }

  // -------------------------------------------------------------------------
  // Host das ações
  // -------------------------------------------------------------------------

  /**
   * Objetos na tela que uma ação de mundo alcança: pelo ID — o próprio e, F5, as cópias desvinculadas
   * que respondem por ele (`answersToId`: a ação `hide <ID do original>` rodando no slide desvinculado,
   * onde o original não está mais no palco, atualiza a VISÃO da cópia na hora) — ou pela identidade.
   */
  private handlesFor(ref: ObjectRef): ObjectHandle[] {
    const out: ObjectHandle[] = [];
    // F6: o HUD do capítulo também (um `hide`/`setText` num objeto do HUD vale de qualquer lista)
    for (const r of [this.cur, this.overlayRun, this.hudRun]) {
      if (!r || r.disposed) continue;
      if (typeof ref === 'string') {
        const h = r.view.get(ref);
        if (h) out.push(h);
        for (const a of r.byAlias(ref)) if (a !== h) out.push(a);
      } else for (const h of r.view.objects.values()) if (h.object.identity === ref.identity) out.push(h);
    }
    return out;
  }

  /**
   * Valor que a visão de `h` mostra depois de uma ação de mundo em `ref`: o da ação; numa cópia achada
   * pela LINHAGEM, o EFETIVO (`effectiveOverrideOf` — o mundo gravado no ID da própria cópia vence o do
   * original, como na montagem). O mundo já foi gravado quando o host é chamado.
   */
  private worldValue<K extends 'visible' | 'text' | 'image' | 'x' | 'y'>(
    h: ObjectHandle,
    ref: ObjectRef,
    key: K,
    value: WorldOverride[K],
  ): WorldOverride[K] {
    if (typeof ref !== 'string' || h.id === ref || !this.gameState) return value;
    const eff = effectiveOverrideOf(this.gameState.world, h.object)?.[key];
    return eff !== undefined ? eff : value;
  }

  private invalidate(h: ObjectHandle): void {
    for (const r of [this.cur, this.overlayRun, this.hudRun]) {
      if (!r) continue;
      for (const k of [...r.geom.keys()]) if (k === h.id || k.startsWith(`${h.id}#`)) r.geom.delete(k);
      for (const k of [...r.parts.keys()]) if (k === h.id || k.startsWith(`${h.id}#`)) r.parts.delete(k);
      for (const k of [...r.applied.keys()]) if (k === h.id || k.startsWith(`${h.id}#`)) r.applied.delete(k);
      r.dirty = true;
      r.settled = false;
    }
  }

  private makeHost(runOf: () => SlideRun): ActionHost {
    return {
      setVisible: (targets, visible) => {
        for (const t of targets)
          for (const h of this.handlesFor(t)) {
            h.setVisible(this.worldValue(h, t, 'visible', visible) ?? visible);
            this.invalidate(h);
          }
        this.refitChoices(this.cur); // PE23: uma opção do menu escondida/mostrada pelo mundo
      },
      setText: (target, text) => {
        for (const h of this.handlesFor(target)) {
          h.setText(this.worldValue(h, target, 'text', text) ?? text);
          this.invalidate(h);
        }
      },
      setImage: (target, asset) => {
        for (const h of this.handlesFor(target)) h.setImage(this.worldValue(h, target, 'image', asset) ?? asset);
      },
      setPosition: (target, x, y) => {
        for (const h of this.handlesFor(target)) {
          const b = h.object;
          const wx = this.worldValue(h, target, 'x', x);
          const wy = this.worldValue(h, target, 'y', y);
          h.setPosition(wx ?? b.x, wy ?? b.y);
          this.invalidate(h);
        }
      },
      media: (target, op, fromMs) => this.mediaOp(target, op, fromMs),
      sound: (asset, o) => {
        if (o.stopAll) {
          this.audio.stopSfx();
          for (const r of [this.cur, this.overlayRun]) if (r) for (const h of r.media) h.media()?.pause();
        }
        if (asset) this.audio.sfx(this.assets.mediaUrl(asset), o.volume ?? 1);
      },
      music: (track, o) => this.playTrack(track, o),
      message: async (text, style, ms) => {
        this.emit({ type: 'message', text, style });
        if (!this.ui.message) {
          this.log('info', `mensagem (${style}): ${text}`);
          return;
        }
        const signal = runOf().abort.signal;
        if (style !== 'modal') {
          await this.ui.message(text, style, ms, signal);
          return;
        }
        this.uiOpen++;
        try {
          await settleOnAbort(this.ui.message(text, style, ms, signal), signal, undefined);
        } finally {
          this.uiOpen--;
        }
      },
      prompt: async (o) => {
        if (!this.ui.prompt) {
          this.log('warn', 'prompt sem interface: cancelado');
          return null;
        }
        const signal = runOf().abort.signal;
        this.uiOpen++;
        try {
          return await settleOnAbort(this.ui.prompt(o, signal), signal, null);
        } finally {
          this.uiOpen--;
        }
      },
      wait: (ms, signal) => this.wait(ms, runOf().overlay ? 'real' : 'game', signal),
      pause: () => this.pause(),
      resume: () => this.resume(),
      // Depois da F8 (PE31): a pergunta Sim/Não do `menu`/`newGame` com `confirm` — o diálogo nativo do player
      // (`GameUi.confirm`); sem ele, segue sem perguntar (o núcleo não chama sem o método)
      ...(this.ui.confirm
        ? {
            confirm: async (req: { readonly kind: 'title' | 'chapters' | 'newGame' }) => {
              const ask = this.ui.confirm;
              if (!ask) return true;
              const signal = runOf().abort.signal;
              this.uiOpen++;
              try {
                return await settleOnAbort(ask.call(this.ui, { kind: req.kind }, signal), signal, false);
              } finally {
                this.uiOpen--;
              }
            },
          }
        : {}),
      openMenu: (menu) => {
        // um menu aberto por OUTRA ação não leva o nome do local de um ponto de save anterior
        this.saves.menuSavePlace = null;
        this.openMenu(menu);
      },
      openUrl: (href) => {
        try {
          this.win?.open(href, '_blank', 'noopener');
        } catch (e) {
          this.log('warn', `não abriu ${href}: ${errorText(e)}`);
        }
      },
      save: (slot, label) => this.saves.saveFromAction(slot, label),
      checkpoint: (label) => this.log('info', `checkpoint${label ? ` (${label})` : ''}`),
      completeChapter: (chapter) => {
        this.justCompleted = chapter;
        // Depois da F8 (PE41): numa REVISITA o perfil não ganha capítulo concluído (nem a versão muda) — revisitar um
        // capítulo que a campanha não concluiu não libera o seguinte; o resto do fim do capítulo segue como sempre
        if (this.revisit.state().active) {
          this.log('info', `completeChapter "${chapter}" na revisita: o perfil não muda (a campanha não o concluiu)`);
          return;
        }
        if (!this.profileData.completedChapters.includes(chapter)) {
          this.profileData.completedChapters.push(chapter);
          this.profileVersion++;
        }
        this.scheduleProfileSave(true);
      },
      setFlag: (name, value) => {
        this.profileData.flags[name] = value;
        this.profileVersion++;
        this.scheduleProfileSave(true);
      },
      startModule: (module, params, checkpoint) => {
        void checkpoint;
        return this.moduleOrCard(runOf(), { module, params });
      },
      challenge: (o) => {
        const card: ChallengeCard = { title: o.title };
        if (o.description !== undefined) card.description = o.description;
        if (o.module !== undefined) card.module = o.module;
        return this.moduleOrCard(
          runOf(),
          o.module !== undefined ? { module: o.module, params: o.params ?? {}, card } : { card },
        );
      },
      // F6 (L02, marco 2): "Executar macro:" — a função do script do projeto (FORMATO §5.9.8)
      runScript: (module, fn, args, signal) => this.runScriptFn(runOf(), module, fn, args, signal),
      log: (level, message, data) => this.log(level, message, data),
    };
  }

  /** Abre um menu (F8, S1: o que fazer com cada um mora em `core/menu.ts#menuEffect`). */
  private openMenu(menu: MenuName): void {
    const effect = menuEffect(menu, this.hostInfo.capabilities);
    if (effect.kind === 'pause') {
      this.pause();
      return;
    }
    if (effect.kind === 'halt') {
      // telas do player que tiram o jogador do slide
      queueMicrotask(() => void this.halt(effect.reason));
      return;
    }
    // o player abre por cima com o jogo congelado; `resume` fecha
    if (!this.isPaused && this.cur) this.freeze();
    this.emit({ type: 'menu', menu });
  }

  // -------------------------------------------------------------------------
  // Mídia e música
  // -------------------------------------------------------------------------

  private mediaHandle(target: ObjectId): ObjectHandle | null {
    for (const r of [this.cur, this.overlayRun]) {
      const h = r?.view.get(target);
      if (h && h.object.kind === 'media') return h;
    }
    return null;
  }

  /** Canal da mídia de slide (regra em `MEDIA_MUSIC_MIN_S`; sem metadados ainda = efeito). */
  private mediaChannel(spec: MediaSpec, el: HTMLMediaElement): 'music' | 'sfx' {
    if (spec.loop) return 'music';
    if ((spec.playAcrossSlides ?? 1) > 1) {
      const d = el.duration;
      if (Number.isFinite(d) && d >= MEDIA_MUSIC_MIN_S) return 'music';
    }
    return 'sfx';
  }

  /** Volume do elemento = `MediaSpec.volume` × mestre × canal. */
  private mediaVolume(spec: MediaSpec, el: HTMLMediaElement): number {
    const v = (spec.volume ?? 1) * this.audio.channelVolume(this.mediaChannel(spec, el));
    return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
  }

  /**
   * Reaplica o volume na mídia das visões montadas (o slide e a sobreposição de pausa) — chamado
   * quando o volume muda nas Configurações; a do carry o motor de áudio reaplica sozinho.
   */
  private applyMediaVolumes(): void {
    for (const r of [this.cur, this.overlayRun])
      for (const h of r?.media ?? []) {
        const el = h.media();
        if (!el || this.mediaFades.has(el)) continue;
        try {
          el.volume = this.mediaVolume((h.object as MediaObject).media, el);
        } catch {
          // elemento já liberado
        }
      }
  }

  private playMedia(h: ObjectHandle, fromMs?: number): void {
    const el = h.media();
    if (!el) return;
    const spec = (h.object as MediaObject).media;
    const start = (spec.trimStartMs ?? 0) / 1000;
    const volume = this.mediaVolume(spec, el);
    let fromStart = false;
    try {
      if (fromMs !== undefined) {
        el.currentTime = start + fromMs / 1000;
        fromStart = fromMs <= 0;
      } else if (el.ended || el.currentTime <= start) {
        el.currentTime = start;
        fromStart = true;
      }
    } catch {
      // mídia ainda sem metadados
      fromStart = fromMs === undefined || fromMs <= 0;
    }
    // `fadeInMs`: entra em rampa quando começa do início (retomar de uma pausa não refaz a rampa)
    const fadeMs = spec.fadeInMs ?? 0;
    if (fadeMs > 0 && fromStart && el.paused) {
      el.volume = 0;
      this.mediaFades.set(el, { t0: this.sched.now(), ms: fadeMs, spec });
    } else {
      this.mediaFades.delete(el);
      el.volume = volume;
    }
    // o canal de quem toca entre slides depende da duração: decide de novo quando ela chegar
    if (!spec.loop && (spec.playAcrossSlides ?? 1) > 1 && !Number.isFinite(el.duration))
      el.addEventListener(
        'loadedmetadata',
        () => {
          if (!this.mediaFades.has(el) && !el.closest?.('[data-nv-carry]')) el.volume = this.mediaVolume(spec, el);
        },
        { once: true },
      );
    // W19 (PPTX-02): a MESMA mídia que ainda toca "entre slides" (levada de uma visita anterior a este slide, ou de
    // outro slide com o mesmo arquivo) para — esta começa no lugar dela, como no PowerPoint (voltar ao slide reinicia
    // a mídia; nunca duas cópias: antes cada volta ao slide 1 somava mais uma música tocando junto). Só a mídia do slide
    // de BAIXO (a que vai ao carry): a da pausa sobreposta some com ela e não pode calar a música que segue
    if (this.audio.carrying > 0 && this.cur?.view.get(h.id) === h) this.audio.stopCarry(spec.asset);
    const p = el.play();
    if (p && typeof p.catch === 'function')
      p.catch((e: unknown) => this.log('warn', `mídia não tocou (${h.id}): ${errorText(e)}`));
  }

  private mediaOp(target: ObjectId, op: 'play' | 'pause' | 'toggle' | 'stop', fromMs?: number): void {
    const h = this.mediaHandle(target);
    const el = h?.media();
    if (!h || !el) {
      this.log('debug', `mídia fora da visão: ${target}`);
      return;
    }
    switch (op) {
      case 'play':
        this.playMedia(h, fromMs);
        break;
      case 'pause':
        el.pause();
        break;
      case 'toggle':
        if (el.paused || el.ended) this.playMedia(h, fromMs);
        else el.pause();
        break;
      case 'stop':
        el.pause();
        try {
          el.currentTime = ((h.object as MediaObject).media.trimStartMs ?? 0) / 1000;
        } catch {
          // sem metadados
        }
        break;
    }
  }

  private mediaCommand(run: SlideRun, target: ObjectId, cmd: string): void {
    const h = run.view.get(target);
    if (!h || h.object.kind !== 'media') return;
    const m = /^playFrom\(\s*([0-9.]+)\s*\)$/.exec(cmd);
    if (m) this.playMedia(h, Number(m[1]) * 1000);
    else if (cmd === 'togglePause') this.mediaOp(target, 'toggle');
    else if (cmd === 'pause') this.mediaOp(target, 'pause');
    else if (cmd === 'resume' || cmd === 'play') this.mediaOp(target, 'play');
    else if (cmd === 'stop') this.mediaOp(target, 'stop');
    else this.log('debug', `comando de mídia desconhecido: ${cmd}`);
  }

  /** `trimEndMs` = ms cortados do FIM (FORMATO §6): para (ou recomeça em `loop`) ali. */
  private checkMediaTrims(run: SlideRun): void {
    for (const h of run.media) {
      const spec = (h.object as MediaObject).media;
      if (!spec.trimEndMs) continue;
      const el = h.media();
      if (!el || el.paused || !Number.isFinite(el.duration) || el.duration <= 0) continue;
      const end = el.duration - spec.trimEndMs / 1000;
      if (el.currentTime >= end) {
        if (spec.loop) el.currentTime = (spec.trimStartMs ?? 0) / 1000;
        else el.pause();
      }
    }
  }

  private carryMedia(run: SlideRun): void {
    for (const h of run.media) {
      const spec = (h.object as MediaObject).media;
      const n = spec.playAcrossSlides ?? 1;
      const el = h.media();
      if (!el || n <= 1 || el.paused || el.ended) continue;
      // volume base + canal: o motor reaplica quando o volume muda nas Configurações; a chave (o asset) = uma cópia
      // por mídia no carry (W19, PPTX-02)
      const o: CarryOptions = { volume: spec.volume ?? 1, channel: this.mediaChannel(spec, el), key: spec.asset };
      if (spec.fadeOutMs !== undefined) o.fadeOutMs = spec.fadeOutMs;
      if (spec.trimStartMs !== undefined) o.trimStartMs = spec.trimStartMs;
      if (spec.trimEndMs !== undefined) o.trimEndMs = spec.trimEndMs;
      // tirar o elemento da raiz ANTES do `dispose` (regra do T08): o motor MOVE para o
      // contêiner do carry (no documento — mídia desanexada é pausada pelo navegador)
      this.audio.carry(el, n - 1, o);
    }
  }

  /**
   * W17 (J05): ao CARREGAR (Carregar, Continuar, colar o código, `retry` sem checkpoint — não o "voltar fala"), a música "tocar
   * entre slides" (`playAcrossSlides`) que ainda tocaria no slide carregado VOLTA. O carry não entra no save (FORMATO
   * §6) e para no `load` — o jogador ficava em silêncio até o próximo slide com música (no SUB, ~10 slides). Sem mudar
   * o `SaveData`: reconstruído pelo HISTÓRICO salvo — o slide k entradas atrás (mesmo capítulo; o carry para no
   * `startChapter`) com mídia de áudio em REPETIÇÃO (`loop`: a música de fundo; um efeito curto já teria acabado) que
   * ele toca SOZINHO (`playFrom` na sequência principal da timeline, ou `media play` no "Ao entrar") e N − 1 ≥ k. Ela
   * volta do começo do recorte, pelo canal carry, com o que falta (N − 1 − k entradas); a ocorrência mais recente de
   * cada arquivo decide; o arquivo que o próprio slide carregado já tem fica com ele.
   */
  private async restoreCarry(run: SlideRun): Promise<void> {
    const state = this.gameState;
    if (!state) return;
    const history = state.history;
    if (history[history.length - 1] !== run.slide.id) return;
    const skip = new Set<string>();
    for (const h of run.media) skip.add((h.object as MediaObject).media.asset);
    const max = Math.min(history.length - 1, RUNTIME_CONFIG.carryRestoreLookback);
    for (let k = 1; k <= max; k++) {
      const id = history[history.length - 1 - k] as SlideId;
      if (this.index.location.get(id)?.chapter !== state.chapterId) break;
      let slide: Slide;
      try {
        slide = (await this.loadResolved(id)).slide;
      } catch {
        continue;
      }
      if (run.disposed || run !== this.cur || this.gameState !== state) return;
      for (const o of mediaObjectsOf(slide.objects)) {
        const spec = o.media;
        const left = (spec.playAcrossSlides ?? 1) - 1 - k;
        if (spec.type !== 'audio' || !spec.loop || left < 0 || skip.has(spec.asset)) continue;
        if (!startsOnEntry(slide, o.id)) continue;
        skip.add(spec.asset);
        this.carryFromSave(spec, left, id);
      }
    }
  }

  private carryFromSave(spec: MediaSpec, left: number, from: SlideId): void {
    const doc = this.stageRef.host.ownerDocument;
    const el = doc.createElement('audio');
    el.preload = 'auto';
    el.src = this.assets.mediaUrl(spec.asset);
    el.loop = true;
    try {
      el.currentTime = (spec.trimStartMs ?? 0) / 1000;
    } catch {
      // sem metadados ainda
    }
    el.volume = this.mediaVolume(spec, el);
    const o: CarryOptions = { volume: spec.volume ?? 1, channel: this.mediaChannel(spec, el), key: spec.asset };
    if (spec.fadeOutMs !== undefined) o.fadeOutMs = spec.fadeOutMs;
    if (spec.trimStartMs !== undefined) o.trimStartMs = spec.trimStartMs;
    if (spec.trimEndMs !== undefined) o.trimEndMs = spec.trimEndMs;
    // tocar ANTES de entregar ao carry (o motor pausa o que recebe com o jogo suspenso)
    const p = el.play();
    if (p && typeof p.catch === 'function')
      p.catch((e: unknown) => this.log('warn', `mídia do carry não tocou (${from}): ${errorText(e)}`));
    this.audio.carry(el, left, o);
    this.log('info', `save carregado: a música de ${from} (tocar entre slides) volta por mais ${left} slide(s)`);
  }

  private playTrack(track: TrackId | null, o: { fadeMs?: number; volume?: number; restart?: boolean }): void {
    if (track === null) {
      this.audio.music(null, o);
      return;
    }
    const def = this.project.tracks.find((t) => t.id === track);
    if (!def) {
      this.log('warn', `faixa inexistente: ${track}`);
      return;
    }
    this.audio.music({ ...def, url: this.assets.mediaUrl(def.asset) }, o);
  }

  private playCue(cue: BgmCue | null): void {
    if (cue === null) {
      this.playTrack(null, {});
      return;
    }
    const o: { fadeMs?: number; volume?: number; restart?: boolean } = {};
    if (cue.volume !== undefined) o.volume = cue.volume;
    if (cue.restart) o.restart = true;
    if (cue.fadeInMs !== undefined) o.fadeMs = cue.fadeInMs;
    this.playTrack(cue.track, o);
  }

  // -------------------------------------------------------------------------
  // Módulos e desafios
  // -------------------------------------------------------------------------

  private storyMode(): boolean {
    return this.profileData.prefs.storyMode ?? this.project.player.storyMode ?? false;
  }

  private moduleDecl(id: string): ModuleDecl | undefined {
    return this.project.modules?.find((m) => m.id === id);
  }

  private moduleTitle(id: string): string {
    return this.moduleDecl(id)?.title ?? this.registry.get(id)?.title ?? this.scriptModules.get(id)?.title ?? id;
  }

  /**
   * F6 (L02): o `GameModule` de um módulo DECLARADO — o da engine (registrado em `GameOptions.modules`) ou o do
   * SCRIPT do projeto (`ModuleDecl.entry = "scripts/…"`, carregado 1× pelo `GameOptions.scripts`). `null` = não
   * declarado, não registrado, script que não carregou ou que não exporta um minigame (já registrado).
   */
  private async moduleFor(id: string): Promise<GameModule | null> {
    const decl = this.moduleDecl(id);
    if (!decl) return null;
    const builtin = this.registry.get(id);
    if (builtin) return builtin;
    if (!isScriptDecl(decl)) return null;
    const ready = this.scriptModules.get(id);
    if (ready) return ready;
    const exports = await this.loadScript(decl);
    if (!exports) return null;
    const m = this.scriptModules.get(id) ?? scriptModule(id, exports, decl.title);
    if (!m) {
      this.warnOnce(
        `script-module:${id}`,
        `o script ${decl.entry} não exporta um minigame (exportação padrão): o slide mostra o cartão`,
        { script: decl.entry },
      );
      return null;
    }
    this.scriptModules.set(id, m);
    return m;
  }

  /** O módulo RODA agora (declarado + registrado/carregado + fora do modo história)? `null` = cartão. */
  private runnableModule(id: string): Promise<GameModule | null> {
    return this.storyMode() ? Promise.resolve(null) : this.moduleFor(id);
  }

  /**
   * F6 (L02): as exportações de um módulo de script, pelo carregador injetado (1× por módulo; `reloadScripts`
   * esquece). Sem carregador ou falha = `null`, registrado (com o arquivo) — o jogo segue (cartão / macro ignorada).
   * W16: uma carga que FALHOU (o carregador rejeitou — sem internet, queda de rede) vale só para a entrada de slide em
   * que aconteceu: a próxima entrada de slide pede de novo (`forgetScriptFailures`). Antes a falha ficava até o player
   * pedir `reloadScripts` na troca de slide — DEPOIS de o slide novo resolver o módulo dele: dois slides SEGUIDOS com
   * o mesmo minigame mostravam o cartão no 2º sem tentar de novo, mesmo com a internet de volta.
   */
  private loadScript(decl: ModuleDecl): Promise<ScriptExports | null> {
    let p = this.scriptCache.get(decl.id);
    if (!p) {
      const loader = this.scriptLoader;
      if (!loader) {
        this.warnOnce(
          'script-loader',
          `os scripts do projeto não carregam aqui (sem carregador): o minigame ${decl.id} vira o cartão`,
          { script: decl.entry },
        );
        p = Promise.resolve(null);
      } else {
        let call: Promise<ScriptExports>;
        try {
          call = Promise.resolve(loader(decl));
        } catch (e) {
          call = Promise.reject(e instanceof Error ? e : new Error(String(e)));
        }
        const loading: Promise<ScriptExports | null> = call.then(
          (x) => (x && typeof x === 'object' ? x : null),
          (e: unknown) => {
            this.log(
              'error',
              `o script ${decl.entry} não carregou: ${errorText(e)}`,
              scriptErrorPosition(e, decl.entry),
            );
            // só a carga em uso (um `reloadScripts` no meio já trocou a do cache)
            if (this.scriptCache.get(decl.id) === loading) this.scriptFailed.add(decl.id);
            return null;
          },
        );
        p = loading;
      }
      this.scriptCache.set(decl.id, p);
    }
    return p;
  }

  /** W16: a entrada de um slide NOVO esquece as cargas de script que falharam (o slide que usar pede de novo). */
  private forgetScriptFailures(): void {
    for (const id of this.scriptFailed) this.scriptCache.delete(id);
    this.scriptFailed.clear();
  }

  /**
   * Módulo (ação `startModule`/`challenge`) ou cartão. Cancelado (slide saiu, tela fechada sem
   * escolha, módulo descartado): NÃO devolve resultado — a promessa só termina quando o sinal do
   * slide aborta (o intérprete descarta), para nenhuma ação depois dele rodar por engano.
   */
  private async moduleOrCard(
    run: SlideRun,
    o: { module?: string; params?: JsonObject; card?: ChallengeCard },
  ): Promise<ModuleOutcome> {
    // W17 (erick-01): da carga ao resultado, o toque em qualquer lugar não avança o slide
    run.moduleBusy++;
    try {
      let outcome: ModuleOutcome | null;
      const module = o.module !== undefined ? await this.runnableModule(o.module) : null;
      if (run.disposed) return await this.whenAborted(run);
      if (module && o.module !== undefined) outcome = await this.runModule(run, module, o.module, o.params ?? {});
      else outcome = null;
      // W17 (J07): "Pular minigames" ligado no meio do minigame — o cartão no lugar dele
      const toCard = module !== null && outcome === null && run.toCard && !run.disposed;
      run.toCard = false;
      if (!module || toCard) {
        const card: ChallengeCard = o.card ?? { title: this.moduleTitle(o.module ?? '') };
        if (o.module !== undefined && card.module === undefined) card.module = o.module;
        if (!this.ui.challenge) {
          this.log('info', `desafio sem interface: pulado (${card.title})`);
          return 'skip';
        }
        outcome = await this.showCard(run, card);
      }
      return outcome ?? (await this.whenAborted(run));
    } finally {
      run.moduleBusy--;
    }
  }

  /** Cartão de desafio; `null` = cancelado (slide saiu ou a interface fechou sem escolha). */
  private async showCard(run: SlideRun, card: ChallengeCard): Promise<ModuleOutcome | null> {
    if (!this.ui.challenge) return 'skip';
    const signal = run.abort.signal;
    this.uiOpen++;
    try {
      return await settleOnAbort(this.ui.challenge(card, signal), signal, null);
    } finally {
      this.uiOpen--;
    }
  }

  /** Termina (com um valor que o intérprete descarta) só quando o slide sair. */
  private whenAborted(run: SlideRun): Promise<ModuleOutcome> {
    const signal = run.abort.signal;
    if (signal.aborted) return Promise.resolve('skip');
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve('skip'), { once: true }));
  }

  /** Roda um módulo; `null` = descartado sem resultado (slide saiu, outro módulo no lugar). */
  private runModule(run: SlideRun, module: GameModule, id: string, params: JsonObject): Promise<ModuleOutcome | null> {
    if (run.module) run.module.dispose();
    const handle = startModule(this.moduleEnv(run, module, id, params));
    run.module = handle;
    return handle.outcome.finally(() => {
      if (run.module === handle) run.module = null;
    });
  }

  /**
   * F6 (L02): a API das FUNÇÕES de script (`runScript`, "Executar macro:") no slide `run` — o hospedeiro de módulos
   * sem quadro nem entrada (`ScriptApi`), um por módulo e por slide (o que a função mexe/cria dura até o slide sair).
   * As animações dele andam a cada quadro (`tickScriptHosts`). A API é da CHAMADA: viva enquanto o slide está
   * montado, a lista que chamou não foi abortada (`signal`) e o hospedeiro é o mesmo (a recarga troca); depois, a
   * função para na próxima chamada (`ScriptStoppedError`) — nada dela é escrito no slide seguinte.
   */
  private scriptApi(run: SlideRun, decl: ModuleDecl, signal?: CancelSignal): ScriptApi {
    let host = run.scriptHosts.get(decl.id);
    if (!host || host.ended) {
      host = startModule(this.moduleEnv(run, { id: decl.id }, decl.id, {}));
      run.scriptHosts.set(decl.id, host);
      this.scriptRuns.add(run);
    }
    const h = host;
    const c = h.ctx;
    const api: ScriptApi = {
      stage: c.stage,
      prefs: c.prefs,
      obj: c.obj,
      find: c.find,
      all: c.all,
      tagged: c.tagged,
      rand: c.rand,
      vars: c.vars,
      table: c.table,
      audio: c.audio,
      ui: c.ui,
      log: c.log,
    };
    return guardScriptApi(api, () => !run.disposed && !h.ended && !(signal?.aborted ?? false) && !this.destroyed);
  }

  /**
   * F6 (L02, FORMATO §5.9.8): a ação `runScript` — chama `fn(api, ...args)` do script do projeto, ESPERA a promessa
   * e segue; erro = registrado (com arquivo:linha) e a lista continua. Script nunca navega. `signal` = o da lista que
   * chamou (o slide saiu = a função é interrompida na próxima chamada da API e isso é registrado como `info`).
   */
  private async runScriptFn(
    run: SlideRun,
    id: string,
    fn: string,
    args: readonly JsonValue[],
    signal?: CancelSignal,
  ): Promise<void> {
    const decl = this.moduleDecl(id);
    if (!decl || !isScriptDecl(decl)) {
      this.log('warn', `"Executar macro": "${id}" não é um script do projeto (${fn} ignorado)`, {
        slide: run.slide.id,
      });
      return;
    }
    const exports = await this.loadScript(decl);
    if (!exports || run.disposed) return;
    const f = scriptFunction(exports, fn);
    if (!f) {
      this.log('warn', `"Executar macro": o script ${decl.entry} não tem a função "${fn}"`, { script: decl.entry });
      return;
    }
    if (signal?.aborted) return;
    try {
      await f(this.scriptApi(run, decl, signal), ...args);
    } catch (e) {
      if (e instanceof ScriptStoppedError)
        this.log('info', `script ${decl.entry}: ${fn} ${e.message}`, { script: decl.entry });
      else this.log('error', `script ${decl.entry}: ${fn} falhou: ${errorText(e)}`, scriptErrorPosition(e, decl.entry));
    }
  }

  /** O ambiente do hospedeiro de módulos sobre a visão do slide `run` (módulo da engine, de script, ou as funções). */
  private moduleEnv(
    run: SlideRun,
    module: GameModule,
    id: string,
    params: JsonObject,
  ): Parameters<typeof startModule>[0] {
    const decl = this.moduleDecl(id);
    const config: JsonObject = { ...(decl?.config ?? {}), ...(this.profileData.prefs.modules?.[id] ?? {}) };
    const source: JsonObject | undefined = decl && isScriptDecl(decl) ? { script: decl.entry } : undefined;
    return {
      module,
      params,
      config,
      prefs: this.profileData.prefs,
      stage: this.project.stage,
      view: run.view,
      rng: () => this.rng,
      input: () => this.lastFrame,
      vars: {
        get: (name) => this.requireState().vars[name] ?? null,
        set: (name, value) => {
          // W17 (codigo-06): o SCRIPT que grava variável não declarada avisa (1× por nome; F2, Console do editor) —
          // o valor vale na partida, mas o save não o leva. Os módulos da engine guardam o estado deles (sem aviso).
          if (source && !this.varDefs.has(name))
            this.warnOnce(
              `vars.set:${id}:${name}`,
              `script ${String(source['script'])}: vars.set("${name}") — a variável não está declarada (Jogo › Variáveis): o valor vale nesta partida, mas some ao carregar um save`,
              source,
            );
          this.requireState().vars[name] = value;
          // F6: ponto de avaliação (iv) no fim do quadro do módulo
          this.moduleWrote = true;
          this.refreshViews();
        },
      },
      table: (tid) => this.tables.get(tid) ?? null,
      audio: {
        music: (track) => this.playTrack(track, {}),
        sfx: (asset, volume) => this.audio.sfx(this.assets.mediaUrl(asset as AssetId), volume ?? 1),
      },
      ui: {
        message: (text) =>
          this.ui.message
            ? settleOnAbort(this.ui.message(text, 'modal', undefined, run.abort.signal), run.abort.signal, undefined)
            : Promise.resolve(),
        prompt: (title, po = {}) => {
          if (!this.ui.prompt) return Promise.resolve(null);
          const req: { title: string; numeric?: boolean; maxLength?: number } = { title };
          if (po.numeric !== undefined) req.numeric = po.numeric;
          if (po.maxLength !== undefined) req.maxLength = po.maxLength;
          return settleOnAbort(this.ui.prompt(req, run.abort.signal), run.abort.signal, null);
        },
        toast: (text, ms) => {
          this.emit({ type: 'message', text, style: 'toast' });
          void this.ui.message?.(text, 'toast', ms);
        },
      },
      now: () => (run.overlay ? this.realTime : this.gameTime),
      controls: (spec, opts) =>
        this.ui.controls?.(
          spec,
          (action, down) => this.inputState.push({ type: 'action', action, down, t: this.sched.now() }),
          opts ?? {},
        ),
      // falha do módulo (onEnter/onTick/timer… lançou) vai para os ERROS do jogo (bot, painel, console); F6: com o
      // arquivo do script como origem (o Console do editor) e, com o erro, a LINHA dele (`scriptErrorPosition`, como o
      // `runScript` — W13 onda 2, Pedido 3 da L10)
      log: (m, level, err) =>
        this.log(
          level ?? 'info',
          `módulo ${id}: ${m}`,
          source && decl && err !== undefined ? scriptErrorPosition(err, decl.entry) : source,
        ),
    };
  }

  private stopModule(run: SlideRun): void {
    if (run.module) {
      run.module.dispose();
      run.module = null;
    }
  }

  /** Módulo ou desafio do PRÓPRIO slide (na entrada), com checkpoint implícito. */
  private async startSlideModule(run: SlideRun): Promise<void> {
    const ref = run.slide.module;
    const ch = run.slide.challenge;
    if (!ref && !ch) return;
    // W17 (erick-01): da carga ao fim das ações do resultado, o toque em qualquer lugar não avança o slide
    run.moduleBusy++;
    try {
      await this.slideModuleBody(run, ref, ch);
    } finally {
      run.moduleBusy--;
    }
  }

  private async slideModuleBody(run: SlideRun, ref: Slide['module'], ch: Slide['challenge']): Promise<void> {
    const state = this.requireState();
    state.checkpoint = makeCheckpoint(state, ref?.checkpoint ?? ch?.checkpoint ?? run.slide.id);
    let outcome: ModuleOutcome | null;
    let lists: { onWin?: Action[]; onLose?: Action[]; onSkip?: Action[]; outcomes?: Record<string, Action[]> };
    // F6: módulo de script = carregado aqui (se a pré-carga ainda não trouxe); `mountBeforeTransition` = já rodando
    const refModule = ref && !run.earlyModule ? await this.runnableModule(ref.module) : null;
    const chModule = !ref && ch?.module !== undefined ? await this.runnableModule(ch.module) : null;
    if (run.disposed || run !== this.cur) return;
    let ran = false;
    if (ref && run.earlyModule) {
      outcome = await run.earlyModule;
      lists = ref;
      ran = true;
    } else if (ref && refModule) {
      outcome = await this.runModule(run, refModule, ref.module, ref.params ?? {});
      lists = ref;
      ran = true;
    } else if (!ref && ch?.module !== undefined && chModule) {
      // `Slide.challenge` com `module`: mesma semântica da ação `challenge` (FORMATO §5.5,
      // `ChallengeAction`): o módulo roda no lugar do cartão quando declarado + registrado + fora do
      // modo história (F2b; antes só `Slide.module` rodava e o desafio virava sempre cartão)
      outcome = await this.runModule(run, chModule, ch.module, ch.params ?? {});
      lists = ch;
      ran = true;
    } else {
      outcome = null;
      lists = ch ?? ref ?? {};
    }
    // W17 (J07): "Pular minigames" ligado no meio do minigame — ele foi descartado para dar lugar ao cartão
    const toCard = ran && outcome === null && run.toCard && !run.disposed && run === this.cur;
    run.toCard = false;
    if (!ran || toCard) {
      const card: ChallengeCard = ch ? { title: ch.title } : { title: this.moduleTitle(ref?.module ?? '') };
      const desc = ch?.description;
      if (desc !== undefined) card.description = desc;
      const mod = ch?.module ?? ref?.module;
      if (mod !== undefined) card.module = mod;
      const named = Object.keys((ch ?? ref)?.outcomes ?? {});
      if (named.length) card.outcomes = named;
      if (this.ui.challenge) outcome = await this.showCard(run, card);
      else {
        this.log('info', `desafio sem interface: pulado (${card.title})`);
        outcome = 'skip';
      }
      if (!toCard) lists = ch ?? ref ?? {};
    }
    // cancelado (slide saiu, tela fechada sem escolha, módulo descartado): nenhum resultado roda
    if (outcome === null || run.disposed || run !== this.cur) return;
    let list: Action[] | undefined;
    if (outcome === 'win') list = lists.onWin;
    else if (outcome === 'lose') list = lists.onLose;
    else if (outcome === 'skip') list = lists.onSkip ?? lists.onWin;
    else {
      list = lists.outcomes?.[outcome];
      if (!list) {
        this.log('warn', `resultado de módulo desconhecido "${outcome}": rodando onLose`);
        list = lists.onLose;
      }
    }
    if (list?.length) await this.runList(run, list, undefined, { site: `module.${outcome}` });
  }

  // -------------------------------------------------------------------------
  // Pausa
  // -------------------------------------------------------------------------

  /** Congela o slide de baixo (relógio do jogo, mídia, áudio). */
  private freeze(): void {
    if (this.isPaused) return;
    this.isPaused = true;
    const run = this.cur;
    if (run) {
      run.pausedMedia = [];
      this.holdMedia(run);
    }
    this.audio.suspend();
    this.repeater.reset();
  }

  /** Para a mídia que toca no slide; `closePause` a retoma. */
  private holdMedia(run: SlideRun): void {
    for (const h of run.media) {
      const el = h.media();
      if (el && !el.paused) {
        el.pause();
        if (!run.pausedMedia.includes(el)) run.pausedMedia.push(el);
      }
    }
  }

  private closePause(): void {
    this.saves.menuSavePlace = null;
    this.pauseOverlayPending = false;
    const ov = this.overlayRun;
    this.overlayRun = null;
    if (ov) {
      ov.abort.abort();
      this.stopModule(ov);
      this.disposeRun(ov);
    }
    if (!this.isPaused) return;
    this.isPaused = false;
    this.audio.resume();
    const run = this.cur;
    if (run) {
      for (const el of run.pausedMedia) {
        const p = el.play();
        if (p && typeof p.catch === 'function') p.catch(() => undefined);
      }
      run.pausedMedia = [];
    }
    this.lastFrameAt = null;
    this.ensureLoop();
  }

  /**
   * W17 (J07): "Pular minigames (modo história)" ligado NO MEIO de um minigame (Configurações da pausa): ao VOLTAR da
   * pausa (`resume` — sair dela por uma navegação não conta), o minigame em andamento vira o cartão Vencer/Perder/Pular — o mesmo de quem entra no slide com a opção
   * ligada, com os destinos do slide. Antes a opção só valia no PRÓXIMO minigame e a tela não dizia.
   */
  private storyModeNow(run: SlideRun): void {
    const m = run.module;
    if (!m || m.ended || run.disposed || run.overlay || !this.storyMode()) return;
    this.log('info', `modo história ligado: o minigame de ${run.slide.id} vira o cartão`);
    run.toCard = true;
    run.module = null;
    m.dispose();
  }

  private async openOverlay(id: SlideId): Promise<void> {
    let resolved: ResolvedSlide;
    try {
      resolved = await this.loadResolved(id);
    } catch (e) {
      this.log('warn', `slide de pausa ${id} não carregou: ${errorText(e)}`);
      if (this.isPaused && this.pauseOverlayPending) {
        this.pauseOverlayPending = false;
        this.emit({ type: 'menu', menu: 'pause' });
      }
      return;
    }
    if (!this.isPaused || !this.pauseOverlayPending || this.destroyed) return;
    this.pauseOverlayPending = false;
    const state = this.requireState();
    const run = this.mount(resolved, true, state);
    const slide = run.slide;
    this.overlayRun = run;
    await withTimeout(run.view.ready(), this.readyTimeoutMs);
    if (run.disposed) return;
    this.prepareTimeline(run, state);
    run.t0 = this.realTime || this.sched.now();
    run.started = true;
    if (slide.onEnter?.length) await this.runList(run, slide.onEnter, 'pauseOverlay');
    // F8 (fechamento, AC (10)): a escolha inicial marcada (↑/↓/Enter andam na pausa desenhada)
    if (!run.disposed) this.initChoices(run);
    void this.startOverlayModule(run).catch((e: unknown) =>
      this.log('error', `módulo da pausa falhou: ${errorText(e)}`),
    );
  }

  /**
   * `Slide.module` do `pauseSlide` montado como SOBREPOSIÇÃO (deck, loja do SUB — F2b): roda SEM
   * checkpoint e sem olhar o modo história (é interface, não minigame), no relógio real da pausa; o
   * resultado roda no contexto da pausa (ex. `resume`). Não registrado: a pausa segue sem ele.
   */
  private async startOverlayModule(run: SlideRun): Promise<void> {
    const ref = run.slide.module;
    if (!ref || run.disposed || run !== this.overlayRun) return;
    // a pausa é interface (deck, loja): roda sem olhar o modo história; F6: módulo de script também
    const module = await this.moduleFor(ref.module);
    if (!module) {
      this.log('info', `módulo da pausa não registrado: ${ref.module}`);
      return;
    }
    if (run.disposed || run !== this.overlayRun) return;
    const outcome = await this.runModule(run, module, ref.module, ref.params ?? {});
    if (outcome === null || run.disposed || run !== this.overlayRun) return;
    let list: Action[] | undefined;
    if (outcome === 'win' || outcome === 'skip') list = ref.onWin;
    else if (outcome === 'lose') list = ref.onLose;
    else {
      list = ref.outcomes?.[outcome];
      if (!list) {
        // mesma regra do slide (`startSlideModule`): nome fora de `outcomes` = `onLose`, registrado
        this.log('warn', `resultado de módulo desconhecido "${outcome}" na pausa: rodando onLose`);
        list = ref.onLose;
      }
    }
    if (list?.length) await this.runList(run, list, 'pauseOverlay');
  }

  // -------------------------------------------------------------------------
  // HUD do capítulo (F6, L02 — FORMATO §5.9.4)
  // -------------------------------------------------------------------------

  /**
   * O HUD do capítulo para o slide que vai entrar (chamado ANTES da transição: o HUD não entra nela nem no Morph).
   * Monta na 1ª entrada de um slide do capítulo (e de novo depois de carregar/`retry`/`startChapter`/Novo Jogo —
   * `hudStale`), mantém entre slides, desmonta ao sair do capítulo. `hide` esconde SEM desmontar.
   */
  private syncHud(slide: Slide, state: GameState): Promise<void> | null {
    const chapterId = this.index.location.get(slide.id)?.chapter ?? state.chapterId;
    const hudId = this.chapterOf(chapterId)?.hud?.slide;
    // sem HUD; ou o próprio slide do HUD alcançado como slide comum (`goto`): sem a camada
    if (!hudId || hudId === slide.id || !this.index.location.has(hudId)) {
      this.disposeHud();
      return null;
    }
    const cur = this.hudRun;
    if (cur && (cur.slide.id !== hudId || this.hudStale || cur.disposed)) this.disposeHud();
    this.hudStale = false;
    // o caminho de TODA troca dentro do capítulo é síncrono (só a visibilidade); montar é a exceção
    if (this.hudRun) {
      this.applyHudVisibility(slide);
      return null;
    }
    return this.mountHud(hudId, state).then(() => this.applyHudVisibility(slide));
  }

  private async mountHud(id: SlideId, state: GameState): Promise<void> {
    let resolved: ResolvedSlide;
    try {
      resolved = await this.loadResolved(id);
    } catch (e) {
      this.warnOnce(`hud:${id}`, `HUD do capítulo (${id}) não carregou: ${errorText(e)}`, {
        slide: id,
        site: 'chapter.hud',
      });
      return;
    }
    if (this.destroyed || this.hudRun) return;
    const run = this.mount(resolved, false, state, 'player', true);
    this.hudRun = run;
    await withTimeout(run.view.ready(), this.readyTimeoutMs);
    if (run.disposed || run !== this.hudRun) return;
    this.prepareTimeline(run, state);
    run.t0 = this.gameTime;
    run.started = true;
    // o `onEnter` do HUD roda a CADA montagem (só o que não muda estado — o verificador recusa o resto)
    const onEnter = run.slide.onEnter;
    if (onEnter?.length) void this.runList(run, onEnter, 'slide', { site: 'hud.onEnter' });
  }

  private disposeHud(): void {
    const run = this.hudRun;
    this.hudRun = null;
    this.hudShown = false;
    if (run) {
      run.abort.abort();
      this.disposeRun(run);
    }
  }

  /** `hud: 'hide'` / slide com módulo sem `hud: 'show'` = oculto (sem desmontar). */
  private applyHudVisibility(slide: Pick<Slide, 'hud' | 'module'>): void {
    const run = this.hudRun;
    if (!run) return;
    const show = hudVisibleOn(slide);
    this.hudShown = show;
    const v = show ? '' : 'hidden';
    if (run.view.root.style.visibility !== v) run.view.root.style.visibility = v;
  }

  /** O HUD recebe toque agora? (na tela, sem pausa/menu por cima, jogo andando) */
  private hudInputView(): SlideView | null {
    const run = this.hudRun;
    if (!run || run.disposed || !this.hudShown || this.isHalted || this.isPaused || this.overlayRun || !this.cur)
      return null;
    return run.view;
  }

  /** Toque num objeto do HUD: a lista roda no HUD, mas é do slide de BAIXO (sinal e navegação). */
  private onHudClick(h: ObjectHandle, link?: { paragraph: number; run: number }): void {
    const hud = this.hudRun;
    const owner = this.cur;
    if (!hud || !owner) return;
    let list: Action[] | undefined;
    if (link) {
      const o = h.object;
      list = o.kind === 'shape' ? o.text?.paragraphs[link.paragraph]?.runs[link.run]?.link?.click : undefined;
    } else list = h.object.on?.click;
    if (!list?.length) return;
    if (list.every((a) => a.do === 'unsupported')) {
      this.emit({ type: 'message', text: UNSUPPORTED_TEXT, style: 'toast' });
      void this.ui.message?.(UNSUPPORTED_TEXT, 'toast');
      return;
    }
    const go = (): void => void this.runList(hud, list, 'slide', { site: `hud.click:${h.id}`, owner });
    // Depois da F8 (PE38): a pergunta do objeto do HUD (o slide de BAIXO é o dono: saindo ele, nada acontece)
    const kind = link ? undefined : h.object.on?.confirm;
    if (kind) void this.confirmThen(owner, kind, go);
    else go();
  }

  // -------------------------------------------------------------------------
  // Navegação
  // -------------------------------------------------------------------------

  private async planFor(req: Req): Promise<Plan | null> {
    const project = this.project;
    const index = this.index;
    const cur = this.gameState;
    // F8.09 (gancho 1, plantão): a revisita assume `startChapter replay` e, com ela ativa, o fim/`retry` do capítulo
    const revisit = await this.revisit.intercept(req, {
      project,
      index,
      state: cur,
      onScreen: () => this.cur !== null,
      saves: this.saves,
    });
    if (revisit) return revisit;
    switch (req.kind) {
      case 'begin':
        return {
          kind: 'enter',
          build: () => {
            const s = this.seed !== undefined ? newGameState(project, { seed: this.seed }) : newGameState(project);
            return { state: s, target: s.slideId, via: 'newGame', skipOnEnter: false, fresh: true, stopCarry: true };
          },
        };
      case 'startAt': {
        if (!index.location.has(req.slide)) {
          this.lastFailure = { slide: req.slide, why: `slide inexistente: ${req.slide}` };
          this.log('error', this.lastFailure.why);
          return null;
        }
        return {
          kind: 'enter',
          build: () => {
            const s =
              cur ?? (this.seed !== undefined ? newGameState(project, { seed: this.seed }) : newGameState(project));
            return { state: s, target: req.slide, via: 'start', skipOnEnter: false, fresh: s !== cur, stopCarry: true };
          },
        };
      }
      case 'save': {
        const restored = restoreSave(req.save, project, index);
        for (const n of restored.notes) this.log('info', `save: ${n}`);
        const loaded = req.rollback !== true;
        const moved = restored.relocated;
        return {
          kind: 'enter',
          build: () => {
            // W17 (J01): o ponto do save não existe mais nesta versão — o jogador fica sabendo por que está ali
            if (moved && loaded) {
              this.emit({ type: 'message', text: SAVE_RELOCATED_TEXT, style: 'toast' });
              void this.ui.message?.(SAVE_RELOCATED_TEXT, 'toast', RUNTIME_CONFIG.relocatedNoticeMs);
            }
            return {
              state: restored.state,
              target: restored.state.slideId,
              via: 'load',
              skipOnEnter: !restored.runOnEnter,
              fresh: true,
              stopCarry: true,
              ...(loaded ? { loaded: req.save.label !== undefined ? { label: req.save.label } : {} } : {}),
            };
          },
        };
      }
      case 'slide': {
        if (!cur) return null;
        const via: EntryVia = req.via;
        return {
          kind: 'enter',
          build: () => ({ state: cur, target: req.slide, via, skipOnEnter: false, fresh: false, stopCarry: false }),
        };
      }
      case 'endShow': {
        if (!cur) return { kind: 'title' };
        const d = endShowDestination(cur, project, index);
        if (d.kind === 'title') return { kind: 'title', finished: cur.chapterId };
        return {
          kind: 'enter',
          build: () => ({
            state: cur,
            target: d.slide,
            via: 'endShow',
            skipOnEnter: false,
            fresh: false,
            stopCarry: true,
          }),
        };
      }
      case 'gameOver': {
        if (!cur) return null;
        if (req.slide === undefined) return { kind: 'gameOver', offerRetry: req.offerRetry };
        const target = req.slide;
        return {
          kind: 'enter',
          build: () => ({ state: cur, target, via: 'gameOver', skipOnEnter: false, fresh: false, stopCarry: false }),
        };
      }
      case 'retry': {
        if (cur?.checkpoint) {
          return {
            kind: 'enter',
            build: () => {
              const s = retryState(cur, index) as GameState;
              return { state: s, target: s.slideId, via: 'retry', skipOnEnter: false, fresh: true, stopCarry: false };
            },
          };
        }
        const latest = await this.saves.latest();
        if (latest) return this.planFor({ kind: 'save', save: latest });
        if (!cur) return null;
        return this.planFor({ kind: 'startChapter', chapter: cur.chapterId, mode: 'start' });
      }
      case 'load': {
        if (req.slot === null) return { kind: 'menu', menu: 'load' };
        const save = req.slot === 'latest' ? await this.saves.latest() : await this.saves.read(req.slot);
        if (!save) {
          this.log('warn', `load: nenhum save em ${req.slot}`);
          return null;
        }
        const plan = await this.planFor({ kind: 'save', save });
        if (plan?.kind !== 'enter') return plan;
        // F8 (fechamento, AC (2)): carregar pela AÇÃO (o Continuar do título desenhado, `load` de um botão) avisa o
        // player — ele começa a sessão do leitor e reconstrói o histórico do save, como no Carregar das telas
        const slot = req.slot;
        const build = plan.build;
        return {
          kind: 'enter',
          build: () => {
            const entry = build();
            this.emit({ type: 'saveLoaded', slot, save });
            return entry;
          },
        };
      }
      case 'newGame': {
        const chapter = req.chapter;
        return {
          kind: 'enter',
          build: () => {
            const o: { chapter?: ChapterId; seed?: string } = {};
            if (chapter !== undefined) o.chapter = chapter;
            if (this.seed !== undefined) o.seed = this.seed;
            const s = newGameState(project, o);
            return { state: s, target: s.slideId, via: 'newGame', skipOnEnter: false, fresh: true, stopCarry: true };
          },
        };
      }
      case 'startChapter': {
        // F8 (S1): o plano do `startChapter` mora em `revisit.ts` (mesmas regras)
        const build = await planStartChapter(
          { project, index, state: cur, onScreen: () => this.cur !== null, saves: this.saves },
          req.chapter,
          req.mode,
          // F8 (S0 marco 1): a revisita leva `at`/`set` (F8.09)
          { ...(req.at !== undefined ? { at: req.at } : {}), ...(req.set !== undefined ? { set: req.set } : {}) },
        );
        return { kind: 'enter', build };
      }
    }
  }

  /**
   * Navega. NUNCA rejeita (os chamadores usam `void this.navigate(…)`): qualquer exceção vira
   * erro no log, e o slide antigo continua jogável quando o novo não pôde ser montado. Devolve
   * como terminou (`start`/`request` usam para não deixar a tela preta sem saída).
   */
  private navigate(req: Req, origin?: string): Promise<NavOutcome> {
    if (this.navigating && !this.destroyed) {
      this.log('debug', `navegação descartada (outra em andamento): ${describe(req)}`);
      return Promise.resolve('dropped');
    }
    // PE47 (S0 do plantão): o par `navigation` (o player mostra o sinal de carga numa tela de menu)
    this.emit({ type: 'navigation', active: true });
    const done = this.navigateInner(req, origin)
      .catch((e: unknown): NavOutcome => {
        this.navigating = false;
        this.log('error', `navegação falhou (${describe(req)}): ${errorText(e)}`);
        return 'failed';
      })
      .then((outcome) => {
        this.emit({ type: 'navigation', active: false });
        return outcome;
      });
    this.navDone = done;
    return done;
  }

  private async navigateInner(req: Req, origin?: string): Promise<NavOutcome> {
    void origin;
    if (this.destroyed) return 'failed';
    this.navigating = true;
    this.lastFailure = null;
    const nav = new AbortController();
    this.navAbort = nav;
    // pausa aberta ANTES desta navegação (ex.: "Carregar" da pausa) fecha quando ela segue
    const pausedBefore = this.isPaused;
    const t0 = nowMs();
    let entered: { run: SlideRun; plan: EntryPlan } | null = null;
    try {
      let plan: Plan | null;
      try {
        plan = await this.planFor(req);
      } catch (e) {
        this.log('error', `navegação falhou (${describe(req)}): ${errorText(e)}`);
        this.lastFailure = { slide: null, why: errorText(e) };
        plan = null;
      }
      if (nav.signal.aborted) return 'abandoned';
      if (!plan) return 'failed';
      if (plan.kind === 'menu') {
        this.openMenu(plan.menu);
        return 'menu';
      }
      // navegação a partir da pausa fecha a pausa; a pausa aberta SEM slide DURANTE esta navegação
      // (o 1º ainda carregando) continua aberta e o slide entra congelado por baixo dela
      if (this.isPaused && (this.cur || pausedBefore)) {
        const overlay = this.overlayRun !== null || this.pauseOverlayPending;
        this.closePause();
        this.emit({ type: 'pause', open: false, overlay });
      }
      const old = this.cur;
      if (old) {
        old.abort.abort();
        this.stopModule(old);
        await this.runOnExit(old);
        if (nav.signal.aborted) return 'abandoned';
      }
      if (plan.kind === 'title') {
        this.cur = null;
        this.justCompleted = null;
        if (old) this.disposeRun(old);
        this.disposeHud();
        this.isHalted = true;
        this.audio.music(null);
        this.audio.stopCarry();
        // W19 (SES-01): fora do jogo o cache de sons decodificados volta (o motor de áudio vive a sessão inteira)
        this.audio.releaseSounds?.();
        this.stopLoop();
        // W19 (fechamento; pedido 3 do grupo editor): o jogo TERMINOU no fim do capítulo e voltou ao título — o
        // autosave do capítulo (o slide do fim) sai ANTES da tela de título ler os saves: "Continuar" não volta ao fim
        // (laço fim → título); com outros saves, ele vai ao mais recente deles; sem nenhum, some
        if (plan.finished !== undefined) await this.saves.forgetFinishedAutosave(plan.finished);
        this.emit({ type: 'endShow' });
        this.emit({ type: 'halt', reason: 'title' });
        void this.flush();
        return 'title';
      }
      if (plan.kind === 'gameOver') {
        if (old) {
          old.started = false;
          // W17 (AMIGO-01): a derrota decidida no "Ao entrar" (sem o jogador jogar o slide) não deixa o checkpoint dele
          if (!old.entrySettled && this.gameState) this.revertDoomedCheckpoint(this.gameState, 'o fim de jogo');
        }
        this.emit({ type: 'gameOver', offerRetry: plan.offerRetry });
        return 'gameOver';
      }
      try {
        entered = await this.enter(plan.build(), old, t0, nav.signal);
      } catch (e) {
        this.log('error', `navegação falhou (${describe(req)}): ${errorText(e)}`);
        this.lastFailure = { slide: null, why: errorText(e) };
        entered = null;
      }
      if (!entered && old && this.cur === old && !old.disposed && !nav.signal.aborted) {
        // o slide novo não carregou: o antigo continua jogável (sinal novo, onExit pode rodar de novo)
        old.abort = new AbortController();
        old.exited = false;
        old.started = true;
        // sem internet (W7): o aviso diz o que fazer — tentar de novo com a conexão de volta, ou baixar o capítulo
        const offline = (globalThis as { navigator?: { onLine?: boolean } }).navigator?.onLine === false;
        const text = offline ? NEXT_SLIDE_OFFLINE_TEXT : 'Não foi possível carregar o próximo slide.';
        // R1 (F7): slide apagado na versão nova — sem o toast de falha (o player cuida)
        if (!this.lastFailure?.removed) {
          this.emit({ type: 'message', text, style: 'toast' });
          void this.ui.message?.(text, 'toast');
        }
      }
    } finally {
      this.navigating = false;
      if (this.navAbort === nav) this.navAbort = null;
    }
    if (entered) {
      try {
        await this.afterEnter(entered.run, entered.plan);
      } catch (e) {
        // o slide já é o atual: começa o relógio mesmo assim (nunca fica parado sem resposta)
        const run = entered.run;
        this.log('error', `entrada de ${run.slide.id} falhou: ${errorText(e)}`);
        if (!run.started && !run.disposed) {
          run.t0 = this.gameTime;
          run.started = true;
          run.dirty = true;
        }
        this.settleEntry(run);
      }
      // entrou por baixo da pausa aberta enquanto carregava: a mídia que o `onEnter` tocou espera o Continuar
      if (this.isPaused && this.cur === entered.run) this.holdMedia(entered.run);
    }
    if (this.pendingPause) {
      this.pendingPause = false;
      if (!this.isPaused) this.pause();
    }
    return entered ? 'entered' : nav.signal.aborted ? 'abandoned' : 'failed';
  }

  private visibleIn(run: SlideRun, id: ObjectId, state: GameState): boolean {
    const h = run.view.get(id);
    if (!h) return false;
    // W18 (celular-06): o ▶ segurado pelo minigame não entra no Morph
    if (run.advanceHeld?.includes(h)) return false;
    const o = h.object;
    if (!baseVisible(o, state.world, o.visibleWhen !== undefined ? this.evalBool(run, o.visibleWhen) : undefined))
      return false;
    // efeito de entrada ainda não começou = oculto na amostra t=0
    const sig = run.applied.get(id);
    return !sig || !sig.includes(',false,');
  }

  private async enter(
    e: EntryPlan,
    old: SlideRun | null,
    t0: number,
    signal: AbortSignal,
  ): Promise<{ run: SlideRun; plan: EntryPlan } | null> {
    // W16: a falha de carga de um script era da entrada ANTERIOR — este slide, se usar o módulo, tenta de novo (o
    // minigame dele é outro desafio: o cartão já respondido não decide este; sem internet o cartão volta, com ela, joga)
    this.forgetScriptFailures();
    let resolved: ResolvedSlide;
    // PE47 (LOAD): o teto da entrada conta do começo do `prepare` (os pacotes de mídia) e vale também para ele
    const limit = entryReadyTimeoutMs(this.readyTimeoutExplicit, this.win?.navigator);
    let late: Promise<void> | null = null;
    let readyBy: number | null = null;
    // PE55 (WAIT, f8n): a pré-carga do fundo/`hold` e o prazo dela (`t0 + 2·limit` do `loadEntry`)
    let preload: EntryPreload | null = null;
    let deadline = 0;
    const loading = this.loadEntry(e, limit);
    try {
      // F5: o RESOLVIDO (a fonte busca a cadeia); `InheritanceError` = slide que não carrega
      const entry = await unlessAbandoned(loading, signal);
      resolved = entry.resolved;
      late = entry.late;
      readyBy = entry.readyBy;
      preload = entry.preload;
      deadline = entry.deadline;
    } catch (err) {
      if (err instanceof NavigationAbandoned) {
        // PE55: a entrada morreu — a pré-carga que ela ainda vai devolver é solta
        loading.then(
          (x) => x.preload?.release(),
          () => undefined,
        );
        this.log('debug', `navegação abandonada (${e.target}): o jogo parou enquanto o slide carregava`);
        return null;
      }
      this.lastFailure = { slide: e.target, why: `slide ${e.target} não carregou: ${errorText(err)}` };
      // R1 (F7): slide apagado na versão nova não é falha — o player vai ao destino (`redirects`) ou à tela
      if (err instanceof SlideRemovedError) this.lastFailure.removed = true;
      this.log(this.lastFailure.removed ? 'info' : 'error', this.lastFailure.why);
      // PE44 (S0 do plantão): o player decide o aviso "sem conexão" por este evento (não pelo texto do registro)
      if (!this.lastFailure.removed)
        this.emit({ type: 'loadFailed', slide: e.target, network: isNetworkFailure(err, this.win) });
      return null;
    }
    const tFetch = nowMs();
    const slide = resolved.slide;
    const state = e.state;
    // FASE 1 (reversível): estado novo, montagem, `ready`, timeline, transição. Uma exceção aqui
    // devolve o estado anterior e descarta a visão nova; o slide antigo continua jogável.
    const prevState = this.gameState;
    const prevRng = this.rng;
    let run: SlideRun | null = null;
    let tMount = tFetch;
    let tReady = tFetch;
    try {
      this.setState(state);
      // PE41: a visão monta com o `replaying()` que a entrada vai ter
      this.replayPreview = this.revisit.activeAfter(e);
      let mounted: SlideRun;
      try {
        mounted = this.mount(resolved, false, state);
      } finally {
        this.replayPreview = null;
      }
      run = mounted;
      // PE46: a visão nova fica INVISÍVEL da montagem até a revelação (logo antes da transição): nunca pinta pela metade
      // por cima do quadro anterior enquanto as imagens baixam (nem some quando a transição começa do zero)
      mounted.view.root.style.visibility = 'hidden';
      tMount = nowMs();
      // PE47: os pacotes a caminho trocam as imagens quando chegarem (o slide pode sair antes: o vigia para)
      if (late) this.watchLatePrepare(mounted, late);
      const left = readyBy === null ? limit : Math.max(0, readyBy - nowMs());
      let ok = await unlessAbandoned(withTimeout(mounted.view.ready(), left), signal);
      if (!ok) {
        this.log('warn', `slide ${slide.id}: imagens/fontes não ficaram prontas em ${limit} ms`);
        // PE55 (WAIT, f8n): o fundo/`hold` SOLTO (ou o de um pacote que chegou tarde) ainda a caminho — espera a
        // pré-carga até `t0 + 2·limit` (o MESMO teto extra do PE52; o par `navigation` segue aberto, antes do
        // `reveal`) e dá uma última volta curta do `ready()` no mesmo prazo, para o `<img>` do slide (que chega pelo
        // cache de memória) decodificar e não esmaecer à toa
        if (preload?.pending && nowMs() < deadline) {
          const tWait = nowMs();
          const got = await unlessAbandoned(withTimeout(preload.done, Math.max(0, deadline - nowMs())), signal);
          this.log(
            'info',
            `slide ${slide.id}: esperou o fundo/a imagem grande por ${Math.round(nowMs() - tWait)} ms` +
              (got && !preload.pending ? '' : ' (o prazo venceu)'),
          );
        }
        if (preload && nowMs() < deadline)
          ok = await unlessAbandoned(
            withTimeout(
              mounted.view.ready(),
              Math.max(0, Math.min(deadline - nowMs(), RUNTIME_CONFIG.LOAD_REBIND_POLL_MS)),
            ),
            signal,
          );
        // PE46: o teto venceu — cada imagem ainda não decodificada fica invisível até o `decode()` dela (com esmaecer)
        if (!ok) mounted.view.holdUndecoded?.({ fadeMs: RUNTIME_CONFIG.revealFadeMs });
      }
      tReady = nowMs();
      this.prepareTimeline(mounted, state);
      // W18 (celular-06): o slide com minigame entra sem o ▶ (nem na transição)
      this.syncAdvanceSlots(mounted);
      // F6: o HUD do capítulo (montado/escondido ANTES da transição — ele não entra nela nem no Morph)
      if (e.fresh) this.hudStale = true;
      const hudMount = this.syncHud(slide, state);
      if (hudMount) await unlessAbandoned(hudMount, signal);
      // F6 (L02; G6 (8)): o módulo do slide é resolvido aqui (o de SCRIPT é carregado antes da transição) e o com
      // `mountBeforeTransition` já começa — o `onEnter` dele mexe nos objetos ANTES do 1º quadro da transição
      const ref = slide.module;
      if (ref) {
        const m = await unlessAbandoned(this.runnableModule(ref.module), signal);
        if (m?.mountBeforeTransition && !mounted.disposed)
          mounted.earlyModule = this.runModule(mounted, m, ref.module, ref.params ?? {});
      }
      // PE46: a revelação — no mesmo passo síncrono do 1º quadro da transição (o `tween` aplica p=0 na hora)
      mounted.view.root.style.visibility = '';
      // R1-04/PE52 (S0 do plantão f8l): a revelação — o player some com o sinal de carga de uma navegação comum
      this.emit({ type: 'reveal', slide: slide.id });
      // PE55: a pré-carga fica presa até o `<img>` do slide completar (o `ready()`) ou o slide sair (`abort`)
      if (preload) {
        const p = preload;
        preload = null;
        if (mounted.disposed) p.release();
        else {
          mounted.abort.signal.addEventListener('abort', () => p.release(), { once: true });
          mounted.view.ready().then(
            () => p.release(),
            () => p.release(),
          );
        }
      }
      // transição (a entrada do jogador é ignorada até o fim)
      const transition = slide.transition;
      if (!this.skipTransitions && transition && transition.type !== 'cut') {
        const opts: { morph?: ReturnType<typeof planMorph>; reduceFlashes: boolean; signal?: AbortSignal } =
          transitionPrefs(this.profileData.prefs, this.project);
        if (transition.type === 'morph' && old) {
          const prev = old;
          opts.morph = planMorph(prev.slide, slide, (id) =>
            prev.view.get(id) ? this.visibleIn(prev, id, state) : this.visibleIn(mounted, id, state),
          );
        }
        this.transitionAbort = new AbortController();
        opts.signal = this.transitionAbort.signal;
        try {
          await runTransition(old?.view ?? null, mounted.view, transition, opts);
        } catch (err) {
          this.log('warn', `transição falhou: ${errorText(err)}`);
        }
        this.transitionAbort = null;
        if (signal.aborted) throw new NavigationAbandoned();
        // a transição Morph mexe no estado visual dos pares: reaplica a amostra t=0
        mounted.applied.clear();
        this.applySample(mounted, 0, state);
      }
    } catch (err) {
      this.transitionAbort = null;
      if (err instanceof NavigationAbandoned)
        this.log('debug', `navegação abandonada (${e.target}): o jogo parou durante a montagem`);
      else {
        this.lastFailure = { slide: e.target, why: `slide ${e.target} não pôde ser montado: ${errorText(err)}` };
        this.log('error', this.lastFailure.why);
      }
      preload?.release();
      if (run) this.disposeRun(run);
      this.gameState = prevState;
      this.rng = prevRng;
      if (old && !old.disposed) {
        // a transição pode ter mexido na raiz antiga (push/pull/wipe): volta ao estado parado
        const st = old.view.root.style;
        st.transform = '';
        st.opacity = '';
        st.zIndex = '';
        st.clipPath = '';
        st.visibility = '';
        old.applied.clear();
        old.dirty = true;
        old.settled = false;
        // F6: o HUD volta ao do slide antigo (o novo pode ter montado outro, com o estado novo)
        if (prevState) {
          if (e.fresh) this.hudStale = true;
          void this.syncHud(old.slide, prevState)?.catch(() => undefined);
        }
      } else if (!old) this.disposeHud();
      return null;
    }
    // FASE 2 (efetiva): a partir daqui o slide novo é o atual; falhas são registradas e seguem
    if (!run) return null;
    const tTrans = nowMs();
    if (old) {
      if (!e.stopCarry) this.carryMedia(old);
      this.disposeRun(old);
    }
    if (e.stopCarry) this.audio.stopCarry();
    if (this.destroyed) {
      this.disposeRun(run);
      return null;
    }
    this.cur = run;
    const from = old?.slide.id ?? null;
    // F5 (`canSkip`): visto ANTES desta entrada (o `markSeen` do `commitEntry` já o marca)
    run.seenBefore = this.seenSet.has(slide.id);
    try {
      this.commitEntry(e, slide, state, run, old);
    } catch (err) {
      this.log('error', `entrada de ${slide.id} incompleta: ${errorText(err)}`);
    }
    const timing: SlideTiming = {
      fetchMs: tFetch - t0,
      mountMs: tMount - tFetch,
      readyMs: tReady - tMount,
      transitionMs: tTrans - tReady,
      totalMs: nowMs() - t0,
    };
    this.lastTiming = timing;
    this.slideChanges++;
    const ev: Extract<GameEvent, { type: 'slide' }> = { type: 'slide', slide: slide.id, from, timing };
    if (resolved.line) ev.line = resolved.line;
    if (resolved.lines.length) ev.lines = resolved.lines;
    this.emit(ev);
    return { run, plan: e };
  }

  /** Histórico, visitados, lidos, música, carry, instantâneo de entrada e autosave. */
  private commitEntry(e: EntryPlan, slide: Slide, state: GameState, run: SlideRun, old: SlideRun | null): void {
    // F8.09 (gancho 2, plantão): a entrada ativa/encerra a revisita ANTES do autosave (revisita não grava)
    this.revisit.entered(e);
    // Depois da F8 (PE41): a revisita começou/acabou — as expressões com `replaying()` reavaliam
    this.syncReplay();
    // Depois da F8 (PE42): entrar no título desenhado por qualquer via que não seja `call` nem `return` zera a pilha
    // de chamadas (sair para o título de dentro de uma tela chamada deixava o quadro dela — a pilha crescia a cada
    // volta); o `return` ao título mantém os quadros de baixo (história `call` título `call` tela `return`)
    if (
      this.project.titleSlide !== undefined &&
      slide.id === this.project.titleSlide &&
      e.via !== 'call' &&
      e.via !== 'return'
    )
      state.callStack = [];
    // W17 (AMIGO-01): a cadeia de entradas começa ao sair de um slide que assentou (ou num estado novo); dentro dela, a
    // derrota (slide `system` — a tela de derrota desenhada — ou `gameOver` com slide) desfaz o checkpoint da cadeia
    if (!old || old.entrySettled || e.fresh) this.chainCheckpoint = state.checkpoint;
    else if (slide.kind === 'system' || e.via === 'gameOver') this.revertDoomedCheckpoint(state, slide.id);
    // histórico, visitados, lidos, música, carry
    const fromChapter = state.chapterId;
    enterSlide(state, slide.id, this.index, e.via, (lvl, m) => this.log(lvl, m));
    // F8 (pedido do PE14): o fim que CONCLUIU o capítulo e seguiu para outro (`completeChapter` + `goto`) — o automático
    // do concluído (o slide do fim) sai, para Capítulos não oferecer "Continuar" nele; revisita e carregar não mexem
    const completed = this.justCompleted;
    this.justCompleted = null;
    if (
      completed !== null &&
      completed === fromChapter &&
      state.chapterId !== fromChapter &&
      e.loaded === undefined &&
      !e.fresh &&
      !this.revisit.state().active
    )
      void this.saves.forgetFinishedAutosave(completed);
    // F8 (S1, gancho): a entrada no slide para o estado de passagem (`core/passage.ts`, F8.14) — antes do instantâneo
    const passageBefore = passageVersion(state);
    try {
      onSlideEntered({ state, project: this.project, index: this.index }, old?.slide.id ?? null, slide.id, {
        via: e.via,
        fresh: e.fresh,
        loaded: e.loaded !== undefined,
      });
    } catch (err) {
      this.log('warn', `passagem (entrada em ${slide.id}): ${errorText(err)}`);
    }
    // F8.14 (pedido 1, plantão): a visão foi avaliada na MONTAGEM, antes da entrada; com a passagem mudada,
    // `here`/`times`/`chosen` do próprio slide e a volta de um `return` são reavaliados agora (o contorno
    // `pendingPassage` continua valendo para os quadros da transição, que mostram o slide antes desta linha)
    const passageAfter = passageVersion(state);
    if (passageAfter.ref !== passageBefore.ref || passageAfter.version !== passageBefore.version) {
      try {
        run.view.refresh();
      } catch (err) {
        this.log('warn', `refresh falhou: ${errorText(err)}`);
      }
    }
    this.markSeen(slide.id);
    if (slide.bgm !== undefined) {
      state.bgm =
        slide.bgm === null
          ? null
          : slide.bgm.volume !== undefined
            ? { track: slide.bgm.track, volume: slide.bgm.volume }
            : { track: slide.bgm.track };
      this.playCue(slide.bgm);
    } else if (e.fresh) {
      if (state.bgm)
        this.playTrack(state.bgm.track, state.bgm.volume !== undefined ? { volume: state.bgm.volume } : {});
      else this.playTrack(null, {});
    }
    this.audio.slideEntered();
    // instantâneo de entrada + autosave (calculado AGORA, gravado quando o slide assentar — `settleEntry`)
    if (!e.skipOnEnter) takeEntrySnapshot(state);
    run.entryAutosave = this.saves.entryAutosave(slide, e.via, e.loaded);
  }

  /**
   * W17 (AMIGO-01): a entrada ASSENTOU (o `onEnter` e as Regras da entrada terminaram sem sair do slide): o autosave
   * dela é gravado agora. Antes ele era gravado na entrada, ANTES do `onEnter` — o slide cujo "Ao entrar" decide uma
   * derrota na hora (o "Placar que decide o fim", COMO_USAR §7.1) virava o "Continuar"/`load latest`, e carregar
   * rodava a mesma decisão de novo: o jogador ficava preso na tela de derrota (FORMATO §10.1: "Continuar, `load
   * latest` e `retry` nunca caem num game over"). Quem navega pelo "Ao entrar" não assenta: o automático continua o do
   * último slide em que o jogador ficou (o destino, se for jogável, grava o dele).
   */
  private settleEntry(run: SlideRun): void {
    if (run.entrySettled || run.disposed || run !== this.cur) return;
    run.entrySettled = true;
    const pending = run.entryAutosave;
    run.entryAutosave = null;
    if (pending) this.saves.queueAutosave(pending.save, pending.afterLoad);
  }

  /** W17 (AMIGO-01): o checkpoint da cadeia que levou direto à derrota sai — volta o de antes dela. */
  private revertDoomedCheckpoint(state: GameState, target: string): void {
    const cp = this.chainCheckpoint;
    if (state.checkpoint === cp) return;
    if (cp) state.checkpoint = cp;
    else delete state.checkpoint;
    this.log(
      'info',
      `checkpoint desfeito: o "Ao entrar" levou direto a ${target} (derrota); "Tentar de novo" volta ${
        cp ? `ao checkpoint de ${cp.slideId}` : 'ao último save'
      }`,
    );
  }

  private async afterEnter(run: SlideRun, plan: EntryPlan): Promise<void> {
    if (run.disposed || run !== this.cur) return;
    // F6 (FORMATO §5.9.2): linha de base das regras e o ponto de avaliação (v) — ANTES do `onEnter` (que PODE
    // disparar as regras do slide). Começo, carregar, `retry`, Novo Jogo, `startChapter` e o 1º slide de outro
    // capítulo = linha de base de TODAS (carregar não dispara).
    const chapterId = this.gameState?.chapterId ?? null;
    const fresh = plan.fresh || chapterId !== this.logicChapter;
    this.logicChapter = chapterId;
    if (this.logic.active) {
      if (await this.logic.enter(fresh)) return; // uma Regra do Capítulo navegou
      if (run.disposed || run !== this.cur) return;
    } else void this.logic.enter(fresh);
    const onEnter = run.slide.onEnter;
    if (!plan.skipOnEnter && onEnter?.length) await this.runList(run, onEnter, undefined, { site: 'slide.onEnter' });
    if (run.disposed || run !== this.cur) return;
    // W17 (AMIGO-01): o jogador ficou neste slide — o autosave da entrada vale
    this.settleEntry(run);
    // W17 (J05): carregou um save (Carregar, Continuar, colar o código, `retry` sem checkpoint — não o "voltar fala"
    // da F5, que segue a regra de sempre) — a música "tocar entre slides" que ainda tocaria aqui volta
    if (plan.via === 'load' && plan.loaded !== undefined)
      void this.restoreCarry(run).catch((e: unknown) => this.log('warn', `carry do save: ${errorText(e)}`));
    this.initChoices(run);
    // o relógio do slide começa (t = 0); nos slides de fala anda na "velocidade do texto"
    // (`PlayerPrefs.typewriterSpeed`, padrão `player.typewriterSpeed`; 1 = tempos do PowerPoint)
    if (this.tapAnywhere(run)) {
      const sp = this.profileData.prefs.typewriterSpeed ?? this.project.player.typewriterSpeed ?? 1;
      run.speed = Number.isFinite(sp) ? Math.min(4, Math.max(0.25, sp)) : 1;
    }
    run.t0 = this.gameTime;
    run.started = true;
    run.dirty = true;
    run.settled = false;
    // F6: temporizadores contam a partir daqui (o mesmo instante do `advance.afterMs`)
    if (run.slide.timers?.length) run.timers = new TimerRunner(run.slide.timers);
    this.updatePreload(run);
    void this.startSlideModule(run).catch((e: unknown) => this.log('error', `módulo/desafio falhou: ${errorText(e)}`));
  }

  // -------------------------------------------------------------------------
  // Saves (`saves.ts` — F8, S1), perfil, pré-carga
  // -------------------------------------------------------------------------

  private markSeen(id: SlideId): void {
    if (this.seenSet.has(id)) return;
    this.seenSet.add(id);
    this.profileData.seen.push(id);
    this.scheduleProfileSave(false);
  }

  private scheduleProfileSave(now: boolean): void {
    if (this.profileTimer) clearTimeout(this.profileTimer);
    this.profileTimer = setTimeout(
      () => {
        this.profileTimer = null;
        void this.writeProfile();
      },
      now ? 0 : PROFILE_SAVE_DEBOUNCE_MS,
    );
  }

  private async writeProfile(): Promise<void> {
    try {
      await this.storage.saveProfile(this.profileData);
    } catch (e) {
      this.log('warn', `perfil não gravado: ${errorText(e)}`);
    }
  }

  private defaultPreloadImages(slide: Slide): PreloadImage[] {
    const out: PreloadImage[] = [];
    const seen = new Set<string>();
    for (const ref of collectImageRefs(slide)) {
      const a = this.project.assets[ref.asset];
      const url = this.assets.imageUrl(ref);
      if (seen.has(url)) continue;
      seen.add(url);
      out.push({ url, w: a?.w ?? 960, h: a?.h ?? 540 });
    }
    return out;
  }

  /** Próximos slides prováveis: a cadeia de `next` e os destinos das ações do slide. */
  private nextIds(slide: Slide): SlideId[] {
    const ahead = Math.max(0, this.project.player.preload?.slidesAhead ?? 3);
    const out: SlideId[] = [];
    const push = (id: SlideId | null | undefined): void => {
      if (id && id !== slide.id && !out.includes(id) && this.index.location.has(id)) out.push(id);
    };
    let cursor: SlideId | null = slide.id;
    // F6: "Mostrar na sequência só quando…" — a pré-carga pede os candidatos até o 1º que NÃO pula (os pulados
    // não contam no `slidesAhead`)
    const seq = this.skip ? { skip: this.skip } : {};
    for (let i = 0; i < ahead && cursor; i++) {
      cursor = resolveSequential(this.index, cursor, 'next', seq);
      push(cursor);
    }
    forEachAction(slide, (a) => {
      if (a.do === 'goto' || a.do === 'call') push(a.slide);
      else if (a.do === 'randomGoto') for (const s of a.slides) push(s);
    });
    return out.slice(0, ahead + 6);
  }

  private updatePreload(run: SlideRun): void {
    const ids = this.nextIds(run.slide);
    // F6: o pedaço do HUD dos capítulos que vêm a seguir (o do atual já está montado)
    const fetch = [...ids];
    for (const id of ids) {
      const hud = this.chapterOf(this.index.location.get(id)?.chapter)?.hud?.slide;
      if (hud && hud !== this.hudRun?.slide.id && !fetch.includes(hud)) fetch.push(hud);
    }
    void this.source.prefetch(fetch).catch(() => undefined);
    this.preloader.update(run.slide, ids);
  }
}

/**
 * Celular fraco (Efeitos Artísticos, docs/EFEITOS_ARTISTICOS.md §2.3): `deviceMemory` ≤ 2 GB ou até 2 núcleos — o
 * render recebe `motion: 'reduced'` (Filtro do Slide sem granulação animada e com desfoque limitado). Medido 1×.
 */
let weak: boolean | null = null;
function weakDevice(): boolean {
  if (weak !== null) return weak;
  const nav = (globalThis as { navigator?: { deviceMemory?: number; hardwareConcurrency?: number } }).navigator;
  const mem = nav?.deviceMemory;
  const cores = nav?.hardwareConcurrency;
  weak = (typeof mem === 'number' && mem > 0 && mem <= 2) || (typeof cores === 'number' && cores > 0 && cores <= 2);
  return weak;
}
