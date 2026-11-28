/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * REPRODUZIR — um caminho no runtime DE VERDADE (F8.13b; F8_DESENHO §4). Dono: F8.13b.
 *
 * `createGame` do `@vnbobo/runtime` com o `@vnbobo/render` sob o happy-dom (`dom-env.ts`), relógio CONDUZIDO (um
 * agendador manual: o tempo do jogo só anda quando o condutor manda — Auto e Pular nunca ligados), transições puladas
 * e as escolhas como ENTRADA (`Game.input` com o evento `click` no item; a gravação sai como `InputRecording`).
 *
 * O condutor só faz o que um jogador faria: toca para avançar (`Game.advance`, o MESMO caminho do toque) e, num menu,
 * clica numa das opções que o runtime MOSTROU (visível no palco; `enabledWhen` avaliado pelo próprio jogo,
 * `Game.evaluate`). A transcrição é o registro do que o runtime APRESENTOU (evento `slide`, com a fala resolvida) —
 * nenhuma condição, `here`/`times`/`chosen` ou `resolveSequential` é avaliado aqui (PLANO_F8 regra 8).
 */
import { emptyPlayerProfile, type ObjectId, type Project, type SlideId } from '@vnbobo/format';
import {
  createAudioEngine,
  createGame,
  createMemoryBackend,
  createSaveStore,
  type Game,
  type GameScheduler,
  type InputEvent,
  type InputRecording,
  type SlideSource,
} from '@vnbobo/runtime';
import { createStage } from '@vnbobo/render';
import { PATHS_CONFIG } from './config.ts';
import type { ChapterPlan, PlannedMenu, PlannedOption } from './plan.ts';

/** Uma escolha feita num caminho. */
export interface ChoiceRef {
  menu: SlideId;
  item: ObjectId;
  index: number;
  label: string;
}

/** O que o jogo apresentou numa entrada de slide. */
export interface PathEntry {
  /** Ordem no caminho (1 = a 1ª entrada). */
  n: number;
  slide: SlideId;
  section: string;
  /** `fala` (com falante), `narracao` (caixa sem falante), `menu` (slide de escolha), `passo` (sem caixa). */
  kind: 'fala' | 'narracao' | 'menu' | 'passo';
  speaker?: string;
  text: string;
  /** Quantas vezes este slide já apareceu NESTE caminho (contando esta): > 1 = repetida por laço. */
  visit: number;
  /**
   * Fase 2 (F8.14): a passagem pela seção em que esta entrada está — a N-ésima vez que o caminho ENTROU na seção vindo
   * de fora (1 = a primeira). Estrutural (troca de seção entre entradas seguidas), como a regra do FORMATO §10.5 para a
   * navegação comum; um `call`/`return` entre seções conta como entrada (aproximação registrada no CONTRACT).
   */
  pass: number;
  /** Quantas vezes este slide apareceu NESTA passagem pela seção (contando esta): a "volta" do laço na passagem. */
  passVisit: number;
  /** Num menu: as opções que o jogo mostrou (visíveis), na ordem. */
  shown?: ChoiceRef[];
  /** Num menu: a(s) escolha(s) feita(s) nesta entrada (um clique que não navega deixa o menu na tela). */
  chosen?: ChoiceRef[];
}

export type PathStatus = 'fim' | 'laco' | 'parou' | 'erro';

export interface PathRun {
  entries: PathEntry[];
  choices: ChoiceRef[];
  recording: InputRecording;
  status: PathStatus;
  /** Como terminou (`fim`): fim do jogo (`endShow`), saída para o próximo capítulo, tela de título. */
  end?: 'endShow' | 'capitulo' | 'titulo';
  /** Por que parou (`laco`/`parou`/`erro`), com o slide. */
  reason?: string;
  /** Erros registrados pelo runtime (ações que falharam, slides que não carregaram). */
  errors: string[];
  /** Tempo de jogo conduzido (ms) e tempo real (ms). */
  gameMs: number;
  ms: number;
}

/** Quem decide a opção de um menu (exploração ou reprodução de um roteiro gravado). `null` = não há o que escolher. */
export type Chooser = (
  menu: PlannedMenu,
  shown: readonly PlannedOption[],
  ctx: { visitsHere: number; pickedThisVisit: ReadonlySet<ObjectId>; choices: readonly ChoiceRef[] },
) => PlannedOption | null | { error: string };

export interface DriveContext {
  project: Project;
  plan: ChapterPlan;
  /** Fonte de slides RESOLVIDOS (compartilhada entre os caminhos: o cache do resolvedor vale para todos). */
  source: SlideSource;
  /** Capítulo → seção de cada slide (para a transcrição). */
  sectionOf: (slide: SlideId) => string;
  chapterOf: (slide: SlideId) => string | undefined;
}

/** Agendador manual: o relógio do jogo só anda com `tick`. */
function conductedClock(): GameScheduler & { tick(ms: number): Promise<void>; readonly time: number } {
  let time = 0;
  let queue: { fn: (t: number) => void; cancelled: boolean }[] = [];
  return {
    now: () => time,
    frame(fn) {
      const item = { fn, cancelled: false };
      queue.push(item);
      return {
        cancel() {
          item.cancelled = true;
        },
      };
    },
    async tick(ms) {
      time += ms;
      const run = queue;
      queue = [];
      for (const q of run) if (!q.cancelled) q.fn(time);
      await settle();
    },
    get time() {
      return time;
    },
  };
}

/** Deixa as promessas pendentes andarem (microtarefas + um ciclo de timers). */
async function settle(): Promise<void> {
  for (let k = 0; k < 8; k++) await Promise.resolve();
  await new Promise<void>((r) => setImmediate(r));
}

/** Áudio mudo (o happy-dom não toca mídia; o caminho não depende de som). */
function silentAudio(): ReturnType<typeof createAudioEngine> {
  const media = (): HTMLAudioElement => {
    const m = {
      src: '',
      loop: false,
      volume: 1,
      paused: true,
      currentTime: 0,
      duration: 1,
      preload: '',
      parentNode: null,
      play: () => Promise.resolve(),
      pause: () => undefined,
      load: () => undefined,
      removeAttribute: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    return m as unknown as HTMLAudioElement;
  };
  return createAudioEngine({
    // sem Web Audio no happy-dom: o motor cai no <audio> direto (o falso acima), com um aviso no registro
    context: () => {
      throw new Error('sem Web Audio (happy-dom)');
    },
    createAudio: media,
    fetch: () => Promise.resolve(new ArrayBuffer(8)),
  });
}

/** O objeto está visível no palco montado pelo runtime (ele e os grupos acima)? */
function shownOnStage(game: Game, id: ObjectId): boolean {
  const h = game.view?.get(id);
  if (!h) return false;
  let el: HTMLElement | null = h.el;
  for (let k = 0; el && k < 32; k++, el = el.parentElement) {
    if (el.style.visibility === 'hidden' || el.style.display === 'none') return false;
    if (el.dataset['nvStage'] !== undefined) break;
  }
  return true;
}

/** A opção pode ser ativada agora (visível e habilitada — a habilitação avaliada pelo PRÓPRIO jogo)? */
function available(game: Game, menu: PlannedMenu, op: PlannedOption): boolean {
  if (!shownOnStage(game, op.item)) return false;
  const o = game.view?.get(op.item)?.object;
  if (o?.enabledWhen !== undefined) {
    try {
      return Boolean(game.evaluate(o.enabledWhen));
    } catch {
      return false;
    }
  }
  void menu;
  return true;
}

const ref = (op: PlannedOption): ChoiceRef => ({ menu: op.menu, item: op.item, index: op.index, label: op.label });

/** Reproduz UM caminho do início do capítulo até o fim (ou até parar), escolhendo pelo `chooser`. */
export async function drivePath(ctx: DriveContext, chooser: Chooser): Promise<PathRun> {
  const t0 = performance.now();
  const { project, plan } = ctx;
  const host = document.createElement('div');
  host.style.width = '960px';
  host.style.height = '540px';
  document.body.appendChild(host);
  const stage = createStage(host, project);
  const clock = conductedClock();
  const storage = createSaveStore(project.id, createMemoryBackend());
  const game = createGame({
    project,
    slides: ctx.source,
    stage,
    assets: { imageUrl: (r) => `/img/${r.asset}`, mediaUrl: (a) => `/media/${a}` },
    storage,
    audio: silentAudio(),
    profile: emptyPlayerProfile(project.id),
    seed: PATHS_CONFIG.seed,
    scheduler: clock,
    skipTransitions: true,
    readyTimeoutMs: PATHS_CONFIG.readyTimeoutMs,
    attachInput: false,
    ui: {
      message: () => Promise.resolve(),
      prompt: () => Promise.resolve(null),
      challenge: () => Promise.resolve('win'),
    },
  });
  const run: PathRun = {
    entries: [],
    choices: [],
    recording: { seed: PATHS_CONFIG.seed, events: [] },
    status: 'fim',
    errors: [],
    gameMs: 0,
    ms: 0,
  };
  const visits = new Map<SlideId, number>();
  // fase 2: passagem estrutural por seção (quantas vezes o caminho entrou na seção) e as aparições NELA
  const passes = new Map<string, number>();
  const passVisits = new Map<SlideId, number>();
  let lastSection: string | null = null;
  let ended: PathRun['end'] | null = null;
  let entered = 0;
  const loopCap = PATHS_CONFIG.loopVisitBase + Math.max(1, plan.maxOptions);
  let stop: { status: PathStatus; reason: string } | null = null;
  const off = game.on((e) => {
    if (stop || ended) return;
    if (e.type === 'endShow') ended = 'endShow';
    else if (e.type === 'halt') ended ??= 'titulo';
    else if (e.type === 'slide') {
      if (ctx.chapterOf(e.slide) !== plan.chapter) {
        ended = 'capitulo';
        return;
      }
      const v = (visits.get(e.slide) ?? 0) + 1;
      visits.set(e.slide, v);
      entered++;
      const section = ctx.sectionOf(e.slide);
      if (section !== lastSection) {
        // entrou na seção vindo de fora: passagem nova (as voltas dos slides dela recomeçam)
        passes.set(section, (passes.get(section) ?? 0) + 1);
        for (const s of [...passVisits.keys()]) if (ctx.sectionOf(s) === section) passVisits.delete(s);
        lastSection = section;
      }
      const pv = (passVisits.get(e.slide) ?? 0) + 1;
      passVisits.set(e.slide, pv);
      const line = e.line;
      const menu = plan.menus.get(e.slide);
      const entry: PathEntry = {
        n: run.entries.length + 1,
        slide: e.slide,
        section,
        kind: menu ? 'menu' : line ? (line.speaker ? 'fala' : 'narracao') : 'passo',
        text: line?.text.replace(/\s+/g, ' ').trim() ?? menu?.question ?? '',
        visit: v,
        pass: passes.get(section) ?? 1,
        passVisit: pv,
      };
      if (line?.speaker) entry.speaker = line.name ?? line.speaker;
      run.entries.push(entry);
      // o laço é por PASSAGEM (fase 2: rejogar a seção na mesma partida é fluxo normal); o teto absoluto pega o laço
      // entre seções (A → B → A …), que recomeça a passagem a cada volta
      if (pv > loopCap)
        stop = { status: 'laco', reason: `laço: o slide ${e.slide} apareceu ${pv} vezes na mesma passagem` };
      else if (v > loopCap * PATHS_CONFIG.maxPassagesPerSlide)
        stop = { status: 'laco', reason: `laço: o slide ${e.slide} apareceu ${v} vezes neste caminho` };
      else if (run.entries.length > PATHS_CONFIG.maxEntriesPerPath)
        stop = { status: 'laco', reason: `mais de ${PATHS_CONFIG.maxEntriesPerPath} entradas de slide` };
    }
  });
  const finished = (): boolean => stop !== null || ended !== null;
  try {
    try {
      await game.start({ chapter: { id: plan.chapter, mode: 'start' } });
    } catch (e) {
      stop = { status: 'erro', reason: `o capítulo não começou: ${(e as Error).message}` };
    }
    let lastEntered = -1;
    let idle = 0;
    let advances = 0;
    let picked = new Set<ObjectId>();
    while (!finished()) {
      if (entered !== lastEntered) {
        lastEntered = entered;
        idle = 0;
        advances = 0;
        picked = new Set();
        // o relógio do slide começa (t = 0 depois do `onEnter`); num menu, um quadro aplica a visibilidade das opções
        if (game.slide && plan.menus.has(game.slide.id)) await clock.tick(PATHS_CONFIG.tickMs);
        else await settle();
        if (finished()) break;
      }
      const slide = game.slide;
      const menu = slide ? plan.menus.get(slide.id) : undefined;
      if (slide && menu && !game.paused && (game.stats().runningLists === 0 || menu.kind === 'choices')) {
        const shown = menu.options.filter((op) => available(game, menu, op));
        const entry = run.entries[run.entries.length - 1];
        if (entry && entry.slide === slide.id && !entry.shown) entry.shown = shown.map(ref);
        const pick = shown.length
          ? chooser(menu, shown, {
              visitsHere: visits.get(slide.id) ?? 0,
              pickedThisVisit: picked,
              choices: run.choices,
            })
          : null;
        if (pick && 'error' in pick) {
          stop = { status: 'erro', reason: pick.error };
          break;
        }
        if (pick) {
          if (picked.has(pick.item) && picked.size >= shown.length) {
            stop = { status: 'parou', reason: `menu ${slide.id}: nenhuma opção saiu do slide` };
            break;
          }
          picked.add(pick.item);
          const ev: InputEvent = { type: 'click', object: pick.item, t: clock.time };
          run.recording.events.push(ev);
          run.choices.push(ref(pick));
          if (entry && entry.slide === slide.id) (entry.chosen ??= []).push(ref(pick));
          game.input(ev);
          for (let k = 0; k < 6 && entered === lastEntered && !finished(); k++) await clock.tick(PATHS_CONFIG.tickMs);
          continue;
        }
        // nenhuma opção visível (ou nada a escolher): o menu pode seguir sozinho (`fecha-vazio`) — o relógio anda
      } else if (slide && !game.paused) {
        const r = game.advance();
        if (r !== 'blocked') {
          if (++advances > 1_000) {
            stop = { status: 'parou', reason: `slide ${slide.id}: o toque não sai do slide` };
            break;
          }
          // completou a fala: o próximo toque avança; avançou: a navegação anda nas promessas (sem quadro)
          if (r === 'advanced') await settle();
          continue;
        }
      }
      await clock.tick(PATHS_CONFIG.tickMs);
      idle += PATHS_CONFIG.tickMs;
      if (idle > PATHS_CONFIG.stuckGameMs) {
        stop = {
          status: 'parou',
          reason: `${game.slide ? `slide ${game.slide.id}` : 'sem slide'}: nada aconteceu em ${PATHS_CONFIG.stuckGameMs / 1000} s de jogo${menu ? ' (menu sem opção visível)' : ''}`,
        };
      }
    }
  } finally {
    off();
    run.errors = game.errors();
    game.destroy();
    stage.destroy();
    host.remove();
  }
  if (stop) {
    const s = stop as { status: PathStatus; reason: string };
    run.status = s.status;
    run.reason = s.reason;
  } else run.end = ended ?? 'titulo';
  run.gameMs = clock.time;
  run.ms = performance.now() - t0;
  return run;
}
