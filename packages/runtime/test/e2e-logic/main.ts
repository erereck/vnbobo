/**
 * Página de TESTE da L02 (F6) no Edge: o `@vnbobo/runtime` + `@vnbobo/render` num build de PRODUÇÃO (vite), com uma
 * fonte de slides em MEMÓRIA (projetos sintéticos mandados pelo teste) — `runtime/test/e2e-logic.test.ts`. Expõe
 * `window.__l02` para o teste dirigir (como o `window.__vnbobo` do player). Não é o player: nada de interface,
 * PWA nem saves de verdade; o toque é o de verdade (`attachInput`).
 */
import { emptyPlayerProfile, type Project, type Slide, type SlideId } from '@vnbobo/format';
import { createStage, type Stage } from '@vnbobo/render';
import {
  createAudioEngine,
  createFetchSlideSource,
  createGame,
  createMemoryBackend,
  createSaveStore,
  resolvingSlideSource,
  type Game,
  type GameEvent,
  type SlideSource,
} from '@vnbobo/runtime';

export interface BootConfig {
  project: Project;
  slides: Slide[];
  start?: SlideId;
  skipTransitions?: boolean;
  /** Liga o toque/teclado de verdade (padrão true). */
  input?: boolean;
  /** Nome da instância (várias ao mesmo tempo, para medir em pares intercalados). */
  name?: string;
  /**
   * Pasta CRUA de um projeto servida pelo teste (ex.: `./fixture/logic/`): a fonte passa a ser a de VERDADE
   * (`createFetchSlideSource`, que VALIDA com `ENGINE_ACCEPT` e lê as tabelas) e as imagens vêm de `Asset.file`.
   * Sem ela: os `slides` em memória.
   */
  fetchBase?: string;
}

interface Instance {
  game: Game;
  stage: Stage;
  host: HTMLElement;
  events: GameEvent[];
  /** Textos de `ui.message` (avisos e mensagens das ações). */
  messages: string[];
  /** Largura do palco do projeto (pt). */
  stageW: number;
}

const instances = new Map<string, Instance>();
/** Eventos `trigger` recebidos (contados, não guardados). */
const triggers = { n: 0 };
/**
 * Cada TEMPORIZADOR de slide que disparou, com o RELÓGIO DO JOGO do slide naquele instante (`slideTime()`) e o
 * relógio de parede — o critério da L02 (b) é "`afterMs` ± 1 quadro no relógio do jogo"; medir só pela parede ficava
 * frágil com o Edge sem tela disputado (W13 onda 2: 6 de 12 rodadas vermelhas SEM nenhuma mudança no runtime).
 */
const fired: { id: string; slide: string; slideTime: number; wall: number }[] = [];

/**
 * W16 (tarefa C, item 1): os eventos de ponteiro que CHEGARAM — à JANELA (captura, antes de qualquer outro ouvinte) e
 * ao HOSPEDEIRO do palco (o alvo do `attachInput`) — e os quadros (rAF) que a página pintou desde o carregamento. Numa
 * falha de toque o teste mostra os números: o toque chegou ao documento e ao alvo (o jogo é que não contou) ou nem
 * chegou (o emulador). Medido na W16: no Android emulado do Edge sem tela, o toque chega SEMPRE aos dois (o alvo ~2 ms
 * depois da janela) e o jogo conta no quadro seguinte (`processInput`, ~28 ms depois do `pointerup`); o que varia numa
 * sessão nova com a máquina cheia é a confirmação do toque (o `tap()`) e os quadros da página.
 */
const inputs = {
  window: { pointerdown: 0, pointerup: 0, pointercancel: 0, click: 0 },
  host: { pointerdown: 0, pointerup: 0, pointercancel: 0 },
  frames: 0,
  /** Instante (ms, `performance.now()`) do último `pointerup` na janela e do 1º quadro depois dele. */
  lastUpAt: NaN,
  firstFrameAfterUp: NaN,
};
for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'click'] as const)
  window.addEventListener(
    type,
    () => {
      inputs.window[type]++;
      if (type === 'pointerup') {
        inputs.lastUpAt = performance.now();
        inputs.firstFrameAfterUp = NaN;
      }
    },
    { capture: true, passive: true },
  );
const countFrames = (t: number): void => {
  inputs.frames++;
  if (Number.isNaN(inputs.firstFrameAfterUp) && t >= inputs.lastUpAt) inputs.firstFrameAfterUp = t;
  requestAnimationFrame(countFrames);
};
requestAnimationFrame(countFrames);

function memorySource(slides: readonly Slide[]): SlideSource {
  const map = new Map(slides.map((s) => [s.id, s]));
  return {
    get: (id) => {
      const s = map.get(id);
      return s ? Promise.resolve(s) : Promise.reject(new Error(`slide ${id} inexistente`));
    },
    prefetch: () => Promise.resolve(),
    table: () => Promise.reject(new Error('sem tabelas')),
  };
}

const harness = {
  async boot(cfg: BootConfig): Promise<void> {
    const name = cfg.name ?? 'main';
    harness.destroy(name);
    const host = document.createElement('div');
    host.className = 'host';
    // inline: o `createStage` põe `position: relative` num hospedeiro sem posição INLINE (a classe não conta)
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.dataset['instance'] = name;
    document.body.appendChild(host);
    const stage = createStage(host, cfg.project);
    stage.fit(window.innerWidth, window.innerHeight);
    const storage = createSaveStore(cfg.project.id, createMemoryBackend());
    const messages: string[] = [];
    const game = createGame({
      project: cfg.project,
      slides: cfg.fetchBase
        ? createFetchSlideSource(cfg.fetchBase, cfg.project, { retryDelaysMs: [] })
        : resolvingSlideSource(memorySource(cfg.slides), cfg.project),
      stage,
      assets: {
        imageUrl: (r) =>
          cfg.fetchBase ? `${cfg.fetchBase}${cfg.project.assets[r.asset]?.file ?? ''}` : `./img/${r.asset}.png`,
        mediaUrl: (a) => `./media/${a}`,
      },
      storage,
      audio: createAudioEngine(),
      profile: emptyPlayerProfile(cfg.project.id),
      seed: 'l02',
      skipTransitions: cfg.skipTransitions ?? true,
      attachInput: cfg.input ?? true,
      ui: {
        message: (text) => {
          messages.push(text);
          return Promise.resolve();
        },
        challenge: () => Promise.resolve('skip'),
      },
    });
    // W16: o que chega ao ALVO (depois dos ouvintes do `attachInput`, registrados no `createGame`)
    for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const)
      host.addEventListener(type, () => void inputs.host[type]++);
    const events: GameEvent[] = [];
    // como o player: os eventos `trigger` (muitos por avaliação) são lidos e jogados fora; o resto fica
    game.on((e) => {
      if (e.type === 'trigger') {
        triggers.n++;
        if (e.kind === 'timer' && e.fired && e.owner === 'slide')
          fired.push({
            id: e.id,
            slide: e.ownerId,
            slideTime: Number(game.evaluate('slideTime()')),
            wall: performance.now(),
          });
      } else events.push(e);
    });
    instances.set(name, { game, stage, host, events, messages, stageW: cfg.project.stage.w });
    await game.start(cfg.start ? { slide: cfg.start } : {});
  },
  game(name = 'main'): Game {
    const i = instances.get(name);
    if (!i) throw new Error(`instância ${name} não existe`);
    return i.game;
  },
  events(name = 'main'): GameEvent[] {
    return instances.get(name)?.events ?? [];
  },
  messages(name = 'main'): string[] {
    return instances.get(name)?.messages ?? [];
  },
  /** Os temporizadores de slide que dispararam (com o `slideTime()` do disparo). */
  fired(): readonly { id: string; slide: string; slideTime: number; wall: number }[] {
    return fired;
  },
  triggers(): number {
    return triggers.n;
  },
  /** W16: eventos de ponteiro na janela e no alvo, quadros pintados e o atraso do último `pointerup` ao quadro. */
  inputs(): typeof inputs & { upToFrameMs: number | null } {
    const gap = inputs.firstFrameAfterUp - inputs.lastUpAt;
    return { ...inputs, upToFrameMs: Number.isFinite(gap) ? Math.round(gap) : null };
  },
  host(name = 'main'): HTMLElement | null {
    return instances.get(name)?.host ?? null;
  },
  /** Ponto de TELA (px) do centro de um objeto (do slide ou do HUD), pela caixa medida no DOM. */
  point(id: string, name = 'main'): { x: number; y: number } | null {
    const el = instances.get(name)?.host.querySelector<HTMLElement>(`[data-nv-id="${id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  },
  /** Ponto de TELA (px) de um ponto do PALCO (pt) — para tocar no "vazio" de um slide. */
  stagePoint(x: number, y: number, name = 'main'): { x: number; y: number } | null {
    const i = instances.get(name);
    const el = i?.host.querySelector<HTMLElement>('.nv-stage');
    if (!i || !el) return null;
    const r = el.getBoundingClientRect();
    const k = r.width / i.stageW;
    return { x: r.left + x * k, y: r.top + y * k };
  },
  frame(): Promise<number> {
    return new Promise((r) => requestAnimationFrame((t) => r(t)));
  },
  destroy(name = 'main'): void {
    const i = instances.get(name);
    if (!i) return;
    i.game.destroy();
    i.stage.destroy();
    i.host.remove();
    instances.delete(name);
  },
  /** Laço de CONTROLE (W9): trabalho fixo de CPU — mede o fator real da emulação de CPU. */
  control(): number {
    const t0 = performance.now();
    let x = 0;
    for (let i = 0; i < 2_000_000; i++) x += Math.sqrt(i) % 3;
    if (x < 0) console.log(x);
    return performance.now() - t0;
  },
};

declare global {
  interface Window {
    __l02: typeof harness;
  }
}
window.__l02 = harness;
