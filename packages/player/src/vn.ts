/**
 * A CAMADA DE VISUAL NOVEL do player (F5, P02 — `docs/PLANO_F5.md` §P02), por cima dos ganchos do runtime (P01:
 * evento `slide` com a fala, `lineComplete`, `swipe`, `canSkip`, `advance`, `snapshot`/`rollback`, `setTextScale`,
 * `resolved`) e do leitor puro (`@vnbobo/runtime` `core/reader.ts`). Liga-se a QUALQUER `Game` (o player publicado;
 * a prévia do editor pode usar a mesma — `screens.ts`):
 *
 * - **Histórico**: as falas vistas na sessão (`slideLines`: a fala F5, ou as caixas `text.role` da Fala v0 com o nome
 *   da etiqueta — os 3 jogos importados têm histórico sem compactar). Abre pelo menu rápido, pela roda do mouse para
 *   cima no palco ou pelo arrasto do dedo para BAIXO (o `swipe` do runtime: com limiar, nunca num slide com hover por
 *   arrasto). Tocar numa fala não navega (v1).
 * - **Pular só o lido** (⏩ no menu rápido ou Ctrl segurado — o binding `skip` do runtime): o gancho `canSkip` deixa
 *   passar só os slides já lidos ANTES (`PlayerProfile.seen`; `skipUnread` = "pular tudo") e nunca um campo de texto;
 *   o runtime já para em escolha, minigame/desafio, tela que espera resposta e fim de capítulo. O ⏩ se desliga sozinho
 *   onde o pular parou (slide novo, escolha, minigame, campo de texto, slide sem avanço).
 * - **Auto**: no `lineComplete` (fim da máquina de escrever e das entradas), espera `autoWaitMs` (preferências) e chama
 *   `Game.advance()` — o MESMO pipeline do toque; não faz nada em escolha, minigame e campo de texto (o runtime bloqueia
 *   ou o slide não é de fala); a pausa, o histórico e a lupa seguram a espera (recomeça ao fechar).
 * - **Voltar fala**: `RollbackTrail` com o instantâneo de ENTRADA de cada slide (`Game.snapshot()`, o do autosave);
 *   "Voltar" = `Game.rollback` da última PARADA antes do atual (tudo volta: variáveis, mundo, pilha, música). Passa
 *   por cima dos slides de passagem (`trailKind`: o que avança sozinho pelo `afterMs` — o passo de movimento —, ou
 *   que saiu sozinho antes de qualquer gesto do jogador), que avançariam de novo na hora. Não atravessa minigame/
 *   desafio nem a entrada de capítulo; atravessa escolha. O histórico é cortado no mesmo ponto.
 * - **Tamanho do texto** (3 níveis, `TEXT_SCALES`; `PlayerPrefs.textScale`): `Game.setTextScale` (o render reajusta as
 *   caixas de fala medindo no DOM).
 * - **Menu rápido** (`quickmenu.ts`), **lupa** (`zoom.ts`) e **modo leitura em retrato** (`reading.ts`).
 * - Voltar do Android (`back()`): fecha a lupa, o histórico ou o menu aberto antes da pausa (`app.ts`).
 * - F8.07 (F8_DESENHO §5.4): o RITMO do Auto (`Slide.autoStop` — o Auto e o Pular param; `autoHoldMs` — o Auto segura e
 *   segue), o ▶ discreto num passo sem caixa (`player.idleHintMs`), o teclado da APRESENTAÇÃO COMUM (espaço/→/PageDown
 *   = clique, ←/PageUp = voltar — `core/input.ts#presentationKeyAction`), a tela cheia persistente, "Reduzir
 *   movimento" na raiz (`MOTION_ATTR`) e a vibração dos tremores (`attachShakeVibration`).
 */
import type { PlayerPrefs, Project, Rect } from '@vnbobo/format';
import {
  attachShakeVibration,
  autoRhythm,
  keyOwnedByUi,
  presentationKeyAction,
  type Game,
  type GameEvent,
  type SkipInfo,
} from '@vnbobo/runtime';
import type { Stage } from '@vnbobo/render';
import { showBacklog, warmBacklog, type BacklogScreen } from './backlog.ts';
import { hudContentRects } from './controlspot.ts';
import { hudRects, interactiveRects, type PauseGeometry, type PauseSpot } from './pausespot.ts';
import { QuickMenu, quickObstacles, quickSpot, type QuickSpot } from './quickmenu.ts';
import { ReadingMode } from './reading.ts';
import { applyRootPrefs, attachFullscreenPref, onPrefsChange } from './settings/prefs.ts';
import type { UiLayer } from './ui.ts';
import {
  Backlog,
  RollbackTrail,
  autoWaitMs,
  letterCount,
  readerCanSkip,
  slideLines,
  trailKind,
  type BacklogLine,
  type TrailEntry,
  type TrailKind,
} from './vnreader.ts';
import { attachZoom, type ZoomController, type ZoomState } from './zoom.ts';

/** Os 3 tamanhos do texto de fala (Configurações): Normal, Grande, Muito grande. */
export const TEXT_SCALES: readonly { label: string; scale: number }[] = [
  { label: 'Normal', scale: 1 },
  { label: 'Grande', scale: 1.25 },
  { label: 'Muito grande', scale: 1.5 },
];

/** Velocidades do Auto (Configurações) → `PlayerPrefs.autoDelayMs`/`autoPerLetterMs`. */
export const AUTO_SPEEDS: readonly { label: string; delayMs: number; perLetterMs: number }[] = [
  { label: 'Lenta', delayMs: 1600, perLetterMs: 60 },
  { label: 'Normal', delayMs: 1000, perLetterMs: 40 },
  { label: 'Rápida', delayMs: 500, perLetterMs: 20 },
];

export const VN_CONFIG = {
  /**
   * Slides guardados na trilha do "voltar fala" (cada um guarda o instantâneo de entrada — o tamanho de um save; o
   * critério pede 10).
   */
  rollbackSlides: 40,
  /** ⏩ ligado sem slide novo por este tempo (o pular parou onde o runtime não avisa — fim de capítulo): desliga (ms; acima da transição mais longa dos jogos, ~3 s). */
  skipIdleMs: 5000,
} as const;

/** F8.07: classe do ▶ discreto num passo sem caixa (`player.idleHintMs`; estilo em `settings/settings.css`). */
export const IDLE_HINT_CLASS = 'nvp-idle-hint';

/** O aviso do pular que parou num slide ainda não lido (⏩ ligado ali; Ctrl, uma vez por sessão). */
export const SKIP_UNREAD_HINT =
  'Pular passa só pelo que você já leu (Configurações: “Pular também o que ainda não li”).';

export interface VnHost {
  root: HTMLElement;
  stage: Stage;
  project: Project;
  ui: UiLayer;
  game(): Game | null;
  prefs(): PlayerPrefs;
  persistProfile(): void;
  /** Jogo na tela (`screen === 'game'`)? */
  inGame(): boolean;
  /** Uma tela do player está por cima (slots, configurações, pausa nativa, folha de texto, cartão…)? */
  overlayOpen(): boolean;
  /** Retrato num aparelho de toque (o jogo é de paisagem)? */
  portrait(): boolean;
  /**
   * Depois da F8 (PE45 — aditivo): a pausa DESENHADA (`Chapter.pauseSlide`) está aberta por cima? Então o modo leitura
   * não vale (`ReadingHost.pauseOverlay`). Ausente = nunca (como antes).
   */
  pauseOverlay?(): boolean;
  /** Geometria dos botões flutuantes (a do ❚❚). */
  floatingGeometry(): PauseGeometry | null;
  /** Onde o ❚❚ está agora (`null` = fora da tela). */
  pauseSpot(): PauseSpot | null;
  /** Escala do palco (px por pt). */
  scale(): number;
  /** O `host` do palco mudou de tamanho (modo leitura): reencaixe. */
  refit(): void;
  /** Voltar do Android: precisa de uma sentinela no histórico enquanto o histórico/lupa estão abertos. */
  armHistory(): void;
  toast(text: string): void;
  note(level: 'debug' | 'info' | 'warn' | 'error', message: string): void;
}

/** Uma medida do Auto (diagnóstico/testes): do `lineComplete` até o `advance()`. */
export interface AutoSample {
  slide: string;
  waitMs: number;
  /** F8.07: quanto do `waitMs` foi o `Slide.autoHoldMs` (0 = sem segurar). */
  holdMs: number;
  elapsedMs: number;
  result: string;
}

export interface VnState {
  backlog: {
    open: boolean;
    size: number;
    /** Do pedido até a tela pintada (ms; duas voltas de quadro) — a última abertura. */
    lastOpenMs: number | null;
    entries: { slide: string; name?: string; color?: string; text: string }[];
  };
  skip: boolean;
  auto: boolean;
  canBack: boolean;
  trail: number;
  /** Para onde o "Voltar" leva agora (a última parada antes do slide atual), ou `null`. */
  backTo: string | null;
  /** Entradas da trilha que o "Voltar" passa por cima (slides de passagem). */
  trailPassing: number;
  lastStop: { slide: string; reason: string } | null;
  autoLog: AutoSample[];
  quick: (QuickSpot & { visible: boolean; expanded: boolean; obstacles: Rect[] }) | null;
  zoom: ZoomState;
  reading: ReturnType<ReadingMode['state']>;
  textScale: number;
  rollingBack: boolean;
  /** A fala do slide atual já completou (`lineComplete`): o slide cujo texto terminou de aparecer, ou `null`. */
  lineComplete: string | null;
  /** F8.07: o ▶ discreto (`player.idleHintMs`) está na tela. */
  idleHint: boolean;
  /** F8.07: a tela cheia gravada espera o 1º gesto para voltar. */
  fullscreenPending: boolean;
}

/** Slide que o ⏩ atravessa (o runtime o pula com o `skip` segurado, ou ele avança sozinho)? */
function skippableKind(slide: Game['slide']): { ok: boolean; reason: string } {
  if (!slide) return { ok: false, reason: 'sem slide' };
  if (slide.choices) return { ok: false, reason: 'escolha' };
  if (slide.module || slide.challenge) return { ok: false, reason: 'minigame' };
  if (slide.advance.tapAnywhere !== true && slide.advance.afterMs === undefined)
    return { ok: false, reason: 'sem avanço' };
  let input = false;
  const walk = (objs: NonNullable<Game['slide']>['objects']): void => {
    for (const o of objs) {
      if (o.kind === 'control' && o.control.type === 'textInput') input = true;
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return input ? { ok: false, reason: 'campo de texto' } : { ok: true, reason: '' };
}

export class VnLayer {
  private readonly v: VnHost;
  readonly backlog = new Backlog();
  readonly trail = new RollbackTrail(VN_CONFIG.rollbackSlides);
  private seq = 0;
  /** Textos de fala do último slide (dedupe da Fala v0) e os de cada entrada (o voltar fala recupera). */
  private prevTexts: Set<string> = new Set();
  private readonly textsBySeq = new Map<number, Set<string>>();
  /** Falas do slide atual (o Auto conta as letras daqui). */
  private currentLines: BacklogLine[] = [];
  private backlogScreen: BacklogScreen | null = null;
  private lastOpenMs: number | null = null;
  private skipOn = false;
  /** Slides que o ⏩ atravessou desde que foi ligado. */
  private skipMoved = 0;
  private skipTimer: ReturnType<typeof setTimeout> | null = null;
  private autoOn = false;
  private autoTimer: ReturnType<typeof setTimeout> | null = null;
  /** O slide atual já completou a fala (`lineComplete`) — o Auto conta a partir de `completeAt`. */
  private complete: { slide: string; at: number; text: string } | null = null;
  private readonly autoLog: AutoSample[] = [];
  private lastStop: { slide: string; reason: string } | null = null;
  /** O aviso do pular "só o lido" pelo Ctrl já saiu nesta sessão da página (uma vez só: o Ctrl repete o pedido). */
  private ctrlHintShown = false;
  private rollingBack = false;
  /** Gestos do jogador (toque/clique/tecla na página; o avanço do Auto conta) — o "voltar" vê quem saiu sozinho. */
  private gestures = 0;
  /** A entrada atual da trilha: como o slide espera o jogador e quantos gestos havia ao entrar. */
  private entry: { seq: number; kind: TrailKind; gestures: number } | null = null;
  /** A tela do histórico já foi aquecida (`warmBacklog`, num momento ocioso depois do 1º slide). */
  private warmed = false;
  private readonly quick: QuickMenu;
  private quickSpotNow: QuickSpot | null = null;
  private quickObstaclesNow: Rect[] = [];
  readonly zoom: ZoomController;
  readonly reading: ReadingMode;
  private readonly cleanups: (() => void)[] = [];
  /** Quanto custou cada entrada de slide para a camada de VN (ms; as últimas 500 — `memory()`). */
  private readonly workMs: number[] = [];
  /** F8.07: o ▶ discreto (elemento e espera). */
  private idleEl: HTMLElement | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** F8.07: a tela cheia persistente. */
  private readonly fullscreen: ReturnType<typeof attachFullscreenPref>;

  constructor(v: VnHost) {
    this.v = v;
    this.quick = new QuickMenu(v.root, {
      skip: () => this.setSkip(!this.skipOn),
      auto: () => this.setAuto(!this.autoOn),
      backlog: () => this.openBacklog(),
      back: () => void this.rollback(),
    });
    this.quick.setVisible(false);
    this.zoom = attachZoom({
      root: v.root,
      stage: v.stage,
      view: () => {
        const g = v.game();
        return g && !g.paused ? g.view : null;
      },
      scale: () => v.scale(),
      enabled: () => this.zoomAllowed(),
      onChange: (open) => {
        if (open) {
          this.v.armHistory();
          this.holdAuto();
          this.quick.collapse();
        } else this.resumeAuto();
      },
    });
    this.reading = new ReadingMode({
      root: v.root,
      host: v.stage.host,
      project: v.project,
      game: () => v.game(),
      portrait: () => v.portrait(),
      inGame: () => v.inGame(),
      refit: () => v.refit(),
      pauseOverlay: () => v.pauseOverlay?.() === true,
    });
    // roda do mouse para cima no palco = histórico
    const onWheel = (e: Event): void => {
      if ((e as WheelEvent).deltaY < 0 && this.backlogAllowed()) this.openBacklog();
    };
    v.stage.host.addEventListener('wheel', onWheel, { passive: true });
    this.cleanups.push(() => v.stage.host.removeEventListener('wheel', onWheel));
    // gestos (fase de captura: contam mesmo quando o palco ou um botão para a propagação)
    const onGesture = (): void => void this.gestures++;
    const doc = v.root.ownerDocument;
    v.root.addEventListener('pointerdown', onGesture, true);
    doc.addEventListener('keydown', onGesture, true);
    this.cleanups.push(() => {
      v.root.removeEventListener('pointerdown', onGesture, true);
      doc.removeEventListener('keydown', onGesture, true);
    });
    // F8.07: o ▶ discreto some (e a espera recomeça) a cada gesto
    const onIdleGesture = (): void => this.restartIdleHint();
    v.root.addEventListener('pointerdown', onIdleGesture, true);
    doc.addEventListener('keydown', onIdleGesture, true);
    this.cleanups.push(() => {
      v.root.removeEventListener('pointerdown', onIdleGesture, true);
      doc.removeEventListener('keydown', onIdleGesture, true);
    });
    // F8.07: teclado da apresentação comum (depois do `attachInput` do runtime — fase de bolha)
    const onKey = (e: Event): void => this.onPresentationKey(e as KeyboardEvent);
    doc.addEventListener('keydown', onKey);
    this.cleanups.push(() => doc.removeEventListener('keydown', onKey));
    // F8.07: preferências que valem na raiz, a tela cheia persistente e a vibração dos tremores
    applyRootPrefs(v.root, v.prefs());
    this.cleanups.push(onPrefsChange(doc, () => applyRootPrefs(v.root, v.prefs())));
    this.fullscreen = attachFullscreenPref(
      doc,
      () => v.prefs(),
      () => v.persistProfile(),
    );
    this.cleanups.push(() => this.fullscreen.dispose());
    const nav = doc.defaultView?.navigator as { vibrate?: (p: number | number[]) => boolean } | undefined;
    this.cleanups.push(attachShakeVibration(() => v.prefs(), nav));
  }

  // -------------------------------------------------------------------------
  // F8.07 — teclado da apresentação comum e ▶ discreto
  // -------------------------------------------------------------------------

  /** Espaço/→/PageDown = clique; ←/PageUp = voltar (numa apresentação comum, sem tela por cima). */
  private onPresentationKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat) return;
    const g = this.v.game();
    if (!g || !this.v.inGame() || g.paused || g.halted || this.v.overlayOpen() || this.backlogScreen) return;
    if (this.zoom.open) return;
    const doc = this.v.root.ownerDocument;
    if (keyOwnedByUi(e.target, doc)) return;
    const project = this.v.project;
    const kind = presentationKeyAction(e.code, g.slide, {
      kiosk: project.player.kiosk === true,
      ...(project.input?.bindings ? { bindings: project.input.bindings } : {}),
    });
    if (!kind) return;
    e.preventDefault();
    if (kind === 'click') {
      this.gestures++;
      g.tap();
    } else void this.rollback();
  }

  /** O passo atual pede o ▶ discreto? (`idleHintMs`, slide sem fala que espera o clique/toque.) */
  private idleHintWanted(): number | null {
    const ms = this.v.project.player.idleHintMs;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
    const g = this.v.game();
    const s = g?.slide;
    if (!g || !s || !this.v.inGame() || g.paused || g.halted) return null;
    if (s.choices || s.module || s.challenge) return null;
    if (g.resolved?.line) return null;
    const waits =
      s.advance.tapAnywhere === true || (s.advance.onClick === true && this.v.project.player.kiosk !== true);
    return waits ? ms : null;
  }

  private hideIdleHint(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    this.idleEl?.remove();
    this.idleEl = null;
  }

  /** (Re)arma o ▶ discreto do passo atual (some na hora; volta depois de `idleHintMs` sem gesto). */
  private restartIdleHint(): void {
    this.hideIdleHint();
    const ms = this.idleHintWanted();
    if (ms === null) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.idleHintWanted() === null || this.v.overlayOpen() || this.backlogScreen) return;
      const doc = this.v.root.ownerDocument;
      const el = doc.createElement('div');
      el.className = IDLE_HINT_CLASS;
      el.setAttribute('aria-hidden', 'true');
      el.textContent = '▶';
      this.v.root.appendChild(el);
      this.idleEl = el;
    }, ms);
  }

  // -------------------------------------------------------------------------
  // Ganchos do jogo
  // -------------------------------------------------------------------------

  /** `GameOptions.canSkip` (o pipeline do pular do runtime pergunta antes de cada passo). */
  canSkip(slide: string, info: SkipInfo): boolean {
    const ok = readerCanSkip(info, this.v.prefs());
    const unread = !ok && !info.hasTextInput && info.slide.autoStop !== true && this.v.prefs().skipUnread !== true;
    if (!ok && this.skipOn) {
      this.lastStop = {
        slide,
        reason: info.hasTextInput ? 'campo de texto' : info.slide.autoStop === true ? 'momento de peso' : 'não lido',
      };
      // ligou o ⏩ num slide ainda não lido: explica (nada pulou)
      if (unread && this.skipMoved === 0) this.v.toast(SKIP_UNREAD_HINT);
      queueMicrotask(() => this.setSkip(false));
    } else if (unread && !this.ctrlHintShown) {
      // Ctrl segurado (o ⏩ desligado) recusado por "não lido": o mesmo aviso, uma vez por sessão (o Ctrl repete)
      this.ctrlHintShown = true;
      this.v.toast(SKIP_UNREAD_HINT);
    }
    return ok;
  }

  /** Eventos do jogo (o `app.ts` repassa todos). */
  onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'slide':
        this.onSlide(e);
        break;
      case 'lineComplete':
        this.reading.complete(e.slide);
        this.onLineComplete(e.slide, e.line?.text);
        break;
      case 'swipe':
        if (e.direction === 'down' && this.backlogAllowed()) this.openBacklog();
        break;
      case 'pause':
        if (e.open) {
          this.setSkip(false);
          this.holdAuto();
          this.hideIdleHint();
          this.zoom.close();
          this.quick.collapse();
        } else this.resumeAuto();
        // PE45: a pausa DESENHADA aberta/fechada liga/desliga o modo leitura (em pé, o "Gire o celular" cobre a pausa)
        this.reading.update();
        this.layout();
        break;
      case 'halt':
        this.reset();
        this.layout();
        break;
      case 'gameOver':
        this.setSkip(false);
        this.holdAuto();
        break;
      default:
        break;
    }
  }

  private onSlide(e: Extract<GameEvent, { type: 'slide' }>): void {
    const t0 = performance.now();
    try {
      this.enterSlide(e);
    } finally {
      this.workMs.push(performance.now() - t0);
      if (this.workMs.length > 500) this.workMs.shift();
    }
  }

  /** O trabalho da camada de VN numa entrada de slide (histórico, trilha, pular, menu, leitura). */
  private enterSlide(e: Extract<GameEvent, { type: 'slide' }>): void {
    const g = this.v.game();
    const slide = g?.slide;
    if (!g || !slide) return;
    const seq = ++this.seq;
    // histórico
    let world;
    try {
      world = g.state.world;
    } catch {
      world = undefined;
    }
    const resolved = g.resolved;
    const sl = slideLines({
      slide,
      line: e.line ?? resolved?.line ?? null,
      ...(resolved?.layoutObjects ? { layoutObjects: resolved.layoutObjects } : {}),
      ...(world ? { world } : {}),
      previous: this.prevTexts,
    });
    this.backlog.push(seq, slide.id, sl.lines);
    this.currentLines = sl.lines;
    this.prevTexts = sl.texts;
    this.textsBySeq.set(seq, sl.texts);
    if (this.textsBySeq.size > 200) {
      const first = this.textsBySeq.keys().next().value;
      if (first !== undefined) this.textsBySeq.delete(first);
    }
    // trilha do voltar fala (minigame/desafio = barreira; capítulo novo = trilha nova)
    let chapter = '';
    try {
      chapter = g.state.chapterId;
    } catch {
      chapter = '';
    }
    // o slide de antes aceitava gesto mas avançou sozinho (`timed`) sem nenhum: o jogador não parou nele
    const prev = this.entry;
    if (!this.rollingBack && prev?.kind === 'timed' && prev.gestures === this.gestures)
      this.trail.markPassing(prev.seq);
    // passo de movimento / transição de 0 ms (avança sozinho e não aceita gesto): passagem desde já
    const timedNoTap = slide.advance.afterMs !== undefined && slide.advance.tapAnywhere !== true;
    const view = g.view;
    const kind = trailKind(slide, timedNoTap && !!view && interactiveRects(view).length > 0);
    this.entry = { seq, kind, gestures: this.gestures };
    const snapshot = g.snapshot();
    if (snapshot)
      this.trail.enter(
        { seq, slide: slide.id, chapter, snapshot, ...(kind === 'pass' ? { passing: true } : {}) },
        { barrier: !!(slide.module || slide.challenge) },
      );
    this.rollingBack = false;
    // pular: desliga onde o pular para (o runtime não avança ali)
    if (this.skipOn) {
      this.skipMoved++;
      const k = skippableKind(slide);
      if (!k.ok) {
        this.lastStop = { slide: slide.id, reason: k.reason };
        this.setSkip(false);
      } else this.armSkipIdle();
    }
    // Auto: espera o `lineComplete` do slide novo
    this.clearAutoTimer();
    this.hideIdleHint();
    this.complete = null;
    this.zoom.close();
    // `seq`: entrar de novo no MESMO slide (goto/laço para si mesmo, voltar fala) monta outra visão — a folha é refeita
    this.reading.update(seq);
    this.layout();
    if (!this.warmed) {
      this.warmed = true;
      const win = this.v.root.ownerDocument.defaultView as (Window & typeof globalThis) | null;
      const warm = (): void => {
        if (!this.backlogScreen) warmBacklog(this.v.ui);
      };
      if (win?.requestIdleCallback) win.requestIdleCallback(warm, { timeout: 3000 });
      else setTimeout(warm, 1500);
    }
  }

  private onLineComplete(slide: string, text: string | undefined): void {
    const g = this.v.game();
    if (!g || g.slide?.id !== slide) return;
    const t = text ?? this.currentLines.map((l) => l.text).join('\n');
    this.complete = { slide, at: performance.now(), text: t };
    if (this.autoOn) this.scheduleAuto();
    this.restartIdleHint();
  }

  // -------------------------------------------------------------------------
  // Pular / Auto
  // -------------------------------------------------------------------------

  setSkip(on: boolean): void {
    if (on === this.skipOn) return;
    const g = this.v.game();
    if (on && (!g || !this.v.inGame() || g.paused)) return;
    this.skipOn = on;
    if (on) {
      if (this.autoOn) this.setAuto(false);
      this.lastStop = null;
      this.skipMoved = 0;
      const k = skippableKind(g?.slide ?? null);
      if (!k.ok) {
        // nada a pular aqui (escolha, minigame…): não liga
        this.skipOn = false;
        this.lastStop = { slide: g?.slide?.id ?? '', reason: k.reason };
        this.v.toast('Não dá para pular aqui');
        this.render();
        return;
      }
      g?.input({ type: 'action', action: 'skip', down: true, t: performance.now() });
      this.armSkipIdle();
    } else {
      if (this.skipTimer) clearTimeout(this.skipTimer);
      this.skipTimer = null;
      g?.input({ type: 'action', action: 'skip', down: false, t: performance.now() });
    }
    this.render();
  }

  private armSkipIdle(): void {
    if (this.skipTimer) clearTimeout(this.skipTimer);
    this.skipTimer = setTimeout(() => {
      this.skipTimer = null;
      if (!this.skipOn) return;
      this.lastStop = { slide: this.v.game()?.slide?.id ?? '', reason: 'parado' };
      this.setSkip(false);
    }, VN_CONFIG.skipIdleMs);
  }

  setAuto(on: boolean): void {
    if (on === this.autoOn) return;
    this.autoOn = on;
    if (on) {
      if (this.skipOn) this.setSkip(false);
      if (this.complete) this.scheduleAuto();
    } else this.clearAutoTimer();
    this.render();
  }

  private clearAutoTimer(): void {
    if (this.autoTimer) clearTimeout(this.autoTimer);
    this.autoTimer = null;
  }

  /** Pausa, histórico, lupa: a espera do Auto fica parada (recomeça inteira ao fechar). */
  private holdAuto(): void {
    this.clearAutoTimer();
  }

  private resumeAuto(): void {
    if (this.autoOn && this.complete && !this.autoTimer) {
      this.complete = { ...this.complete, at: performance.now() };
      this.scheduleAuto();
    }
  }

  private scheduleAuto(): void {
    this.clearAutoTimer();
    const c = this.complete;
    if (!c) return;
    // F8.07: o ritmo do slide — "momento de peso" não avança (o toque continua; o Auto segue ligado); segurar soma
    const rhythm = autoRhythm(this.v.game()?.slide);
    if (rhythm.stop) {
      const { slide: here } = c;
      this.lastStop = { slide: here, reason: 'momento de peso' };
      return;
    }
    const wait = autoWaitMs(letterCount(c.text), this.v.prefs()) + rhythm.holdMs;
    const at = c.at;
    this.autoTimer = setTimeout(
      () => {
        this.autoTimer = null;
        const g = this.v.game();
        if (!this.autoOn || !g || g.slide?.id !== c.slide) return;
        if (g.paused || this.v.overlayOpen() || this.backlogScreen || this.zoom.open) return;
        // o Auto esperou a leitura: conta como gesto (o slide foi uma parada)
        this.gestures++;
        const result = g.advance();
        this.autoLog.push({
          slide: c.slide,
          waitMs: wait,
          holdMs: rhythm.holdMs,
          elapsedMs: performance.now() - at,
          result,
        });
        if (this.autoLog.length > 50) this.autoLog.shift();
      },
      Math.max(0, wait - (performance.now() - at)),
    );
  }

  // -------------------------------------------------------------------------
  // Histórico
  // -------------------------------------------------------------------------

  private backlogAllowed(): boolean {
    const g = this.v.game();
    if (!g || !this.v.inGame() || g.paused || g.halted || this.v.overlayOpen() || this.backlogScreen) return false;
    if (this.zoom.open) return false;
    const s = g.slide;
    if (!s || s.module || s.challenge || s.touch?.startZone) return false;
    return true;
  }

  openBacklog(): void {
    if (!this.backlogAllowed()) return;
    const t0 = performance.now();
    this.setSkip(false);
    this.holdAuto();
    this.quick.collapse();
    this.backlogScreen = showBacklog(this.v.ui, this.backlog.entries(), () => {
      this.backlogScreen = null;
      this.resumeAuto();
      this.layout();
    });
    this.v.armHistory();
    this.layout();
    const win = this.v.root.ownerDocument.defaultView;
    const raf = win?.requestAnimationFrame?.bind(win);
    if (raf) raf(() => raf(() => (this.lastOpenMs = performance.now() - t0)));
    else this.lastOpenMs = performance.now() - t0;
  }

  // -------------------------------------------------------------------------
  // Voltar fala
  // -------------------------------------------------------------------------

  /** Há para onde voltar agora? */
  canBack(): boolean {
    const g = this.v.game();
    return !!g && !g.paused && !this.rollingBack && this.trail.target() !== null;
  }

  async rollback(): Promise<boolean> {
    const g = this.v.game();
    if (!g || !this.canBack()) return false;
    const taken = this.trail.takeBack();
    if (!taken) return false;
    this.setSkip(false);
    this.clearAutoTimer();
    this.complete = null;
    const target: TrailEntry = taken.target;
    const savedBacklog = [...this.backlog.entries()];
    this.backlog.truncateFrom(target.seq);
    // o "anterior" do alvo, para o histórico da Fala v0 não repetir nem perder a fala dele
    const before = taken.removed.length ? this.trail.entries()[this.trail.size - 1] : undefined;
    this.prevTexts = (before && this.textsBySeq.get(before.seq)) ?? new Set();
    this.rollingBack = true;
    this.render();
    try {
      await g.rollback(target.snapshot);
      // a entrada do slide já desligou (evento `slide`); garante mesmo sem ele
      this.rollingBack = false;
      this.render();
      return true;
    } catch (err) {
      this.rollingBack = false;
      this.trail.undo(taken);
      this.backlog.clear();
      for (const e of savedBacklog) this.backlog.push(e.seq, e.slide, [e]);
      this.v.note('warn', `voltar fala: ${err instanceof Error ? err.message : String(err)}`);
      this.v.toast('Não foi possível voltar');
      this.render();
      return false;
    }
  }

  // -------------------------------------------------------------------------
  // Tamanho do texto
  // -------------------------------------------------------------------------

  textScale(): number {
    const s = this.v.prefs().textScale;
    return typeof s === 'number' && Number.isFinite(s) && s > 0 ? s : 1;
  }

  setTextScale(scale: number): void {
    this.v.prefs().textScale = scale;
    this.v.game()?.setTextScale(scale);
    this.v.persistProfile();
  }

  // -------------------------------------------------------------------------
  // Menu rápido, lupa, Voltar do Android
  // -------------------------------------------------------------------------

  private zoomAllowed(): boolean {
    const g = this.v.game();
    if (!g || !this.v.inGame() || g.paused || g.halted || this.v.overlayOpen() || this.backlogScreen) return false;
    const s = g.slide;
    if (!s || s.touch?.startZone) return false;
    // hover por arrasto (labirinto de hover): o dedo parado faz parte do jogo
    const drag = (objs: NonNullable<Game['slide']>['objects']): boolean =>
      objs.some(
        (o) =>
          (o.on?.hover?.length && (o.on.hoverTouch ?? 'drag') === 'drag') || (o.kind === 'group' && drag(o.children)),
      );
    return !drag(s.objects);
  }

  /** O menu rápido aparece agora? */
  private quickWanted(): boolean {
    const g = this.v.game();
    if (!g || !this.v.inGame() || g.paused || g.halted || this.v.overlayOpen() || this.backlogScreen || this.zoom.open)
      return false;
    const s = g.slide;
    if (!s || s.module || s.challenge || s.touch?.startZone) return false;
    return true;
  }

  private render(): void {
    this.quick.setState({ skip: this.skipOn, auto: this.autoOn, canBack: this.canBack() });
  }

  /** Recalcula visibilidade e lugar do menu rápido (slide novo, redimensionar, pausa) e o modo leitura. */
  layout(): void {
    const want = this.quickWanted();
    // leituras ANTES de qualquer escrita no DOM (uma escrita antes delas forçaria outro cálculo de estilo/layout na
    // entrada do slide — medido: era o grosso do custo da camada por slide)
    const geo = want ? this.v.floatingGeometry() : null;
    this.quick.setVisible(want);
    this.render();
    const g = this.v.game();
    if (!want || !geo || !g) return;
    const view = g.view;
    // W18 (celular-03): os botões do HUD do capítulo também (como o ❚❚)
    const obstacles = view
      ? [...quickObstacles(view, g.resolved?.layoutObjects ?? new Set()), ...hudRects(g.hudView)]
      : [];
    // W18 (correção final): o que o HUD mostra sem toque (o placar) é obstáculo de 2ª ordem, como para o ❚❚
    const spot = quickSpot(geo, obstacles, this.v.pauseSpot(), hudContentRects(g.hudView));
    this.quickSpotNow = spot;
    this.quickObstaclesNow = obstacles;
    this.quick.place(spot);
  }

  /** O app redimensionou/girou. */
  resized(): void {
    this.reading.update();
    this.layout();
  }

  /** Voltar do Android / Esc: fecha a lupa, o histórico ou o menu aberto. `true` = tratado. */
  back(): boolean {
    if (this.zoom.open) {
      this.zoom.close();
      return true;
    }
    if (this.backlogScreen) {
      this.backlogScreen.close();
      return true;
    }
    if (this.quick.expanded) {
      this.quick.collapse();
      return true;
    }
    return false;
  }

  /** Jogo novo/carregado pelo player (ou saiu para o título): sessão nova do leitor. */
  reset(): void {
    this.setSkip(false);
    this.setAuto(false);
    this.clearAutoTimer();
    this.complete = null;
    this.trail.clear();
    this.entry = null;
    this.backlog.clear();
    this.prevTexts = new Set();
    this.textsBySeq.clear();
    this.currentLines = [];
    this.backlogScreen?.close();
    this.zoom.close();
    this.reading.teardown();
    this.rollingBack = false;
    this.hideIdleHint();
  }

  /**
   * Quanto a camada de VN guarda (diagnóstico de memória — caro: serializa a trilha; só os testes chamam): falas do
   * histórico e instantâneos da trilha do voltar fala, com o tamanho em JSON.
   */
  memory(): {
    backlogEntries: number;
    backlogBytes: number;
    trailEntries: number;
    trailBytes: number;
    slideWork: { n: number; medianMs: number; p95Ms: number; maxMs: number };
  } {
    const w = [...this.workMs].sort((a, b) => a - b);
    const at = (p: number): number => w[Math.min(w.length - 1, Math.floor(p * w.length))] ?? 0;
    return {
      slideWork: { n: w.length, medianMs: at(0.5), p95Ms: at(0.95), maxMs: w[w.length - 1] ?? 0 },
      backlogEntries: this.backlog.size,
      backlogBytes: JSON.stringify(this.backlog.entries()).length,
      trailEntries: this.trail.size,
      trailBytes: JSON.stringify(this.trail.entries()).length,
    };
  }

  state(): VnState {
    const q = this.quickSpotNow;
    return {
      backlog: {
        open: this.backlogScreen !== null,
        size: this.backlog.size,
        lastOpenMs: this.lastOpenMs,
        entries: this.backlog
          .entries()
          .slice(-60)
          .map((e) => ({
            slide: e.slide,
            ...(e.name !== undefined ? { name: e.name } : {}),
            ...(e.color ? { color: e.color } : {}),
            text: e.text,
          })),
      },
      skip: this.skipOn,
      auto: this.autoOn,
      canBack: this.canBack(),
      trail: this.trail.size,
      backTo: this.trail.target()?.slide ?? null,
      trailPassing: this.trail.entries().filter((e) => e.passing === true).length,
      lastStop: this.lastStop,
      autoLog: [...this.autoLog],
      quick: q
        ? { ...q, visible: this.quick.visible, expanded: this.quick.expanded, obstacles: this.quickObstaclesNow }
        : null,
      zoom: this.zoom.state(),
      reading: this.reading.state(),
      textScale: this.textScale(),
      rollingBack: this.rollingBack,
      lineComplete: this.complete?.slide ?? null,
      idleHint: this.idleEl !== null,
      fullscreenPending: this.fullscreen.restorePending(),
    };
  }

  destroy(): void {
    this.reset();
    this.quick.destroy();
    this.zoom.destroy();
    for (const c of this.cleanups.splice(0)) c();
  }
}
