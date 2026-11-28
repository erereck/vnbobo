// @vitest-environment happy-dom
/**
 * V08 — ACEITAÇÃO DA F5 no JOGO (docs/PLANO_F5.md, V08 (a)/(c) e regra 6): o capítulo de teste (`v08-support.ts`,
 * escrito pelos comandos da interface) jogado pelo `createGame` do `@vnbobo/runtime` — o MESMO do player — sobre o que
 * seria GRAVADO (serializado e relido), com a fonte que RESOLVE da prévia do editor (`createDocSlideSource`, que é o
 * `resolvingSlideSource` do runtime) e um relógio manual:
 *
 * - do começo ao fim pelos TOQUES (completa a fala, avança), pelos dois ramos da escolha: os passos de movimento
 *   passam sozinhos (Morph, "após as animações"), cada ramo volta à fala de encontro, a música de cada slide é a da
 *   zona dele (Tema, Noite, silêncio) — 0 erros do jogo;
 * - **o palco nunca depende do caminho**: em CADA fala, chegar direto (`goto` — link, save, `?slide=`) = vir da fala
 *   de cima pelo toque = carregar um save feito NELA no meio da sequência (o palco montado: caixa, transformação,
 *   oculto, imagem e texto de cada objeto).
 */
import {
  emptyPlayerProfile,
  serializeDocument,
  type Project,
  type SaveData,
  type SectionFile,
  type SlideId,
  type TrackDef,
} from '@vnbobo/format';
import { createStage } from '@vnbobo/render';
import {
  createGame,
  createMemoryBackend,
  createSaveStore,
  type AudioEngine,
  type Game,
  type GameEvent,
  type GameScheduler,
} from '@vnbobo/runtime';
import { afterAll, describe, expect, it } from 'vitest';
import { createDoc, orderedSlideIds, sectionFiles } from '../src/doc/model.ts';
import { createDocSlideSource } from '../src/preview/doc-source.ts';
import { buildChapter, lineSlides } from './v08-support.ts';

const ch = buildChapter();
// o que seria GRAVADO, relido (o jogo nunca vê o documento do editor)
const project = JSON.parse(serializeDocument(ch.doc.project)) as Project;
const sections = sectionFiles(ch.doc).map((f) => JSON.parse(serializeDocument(f)) as SectionFile);
const written = createDoc(project, sections);
const order = orderedSlideIds(project);

/** Motor de áudio que só anota a faixa atual (happy-dom não tem Web Audio). */
function recordingAudio(): AudioEngine & { readonly currentTrack: string | null } {
  let current: string | null = null;
  return {
    unlock: () => Promise.resolve(),
    unlocked: true,
    music(track: (TrackDef & { url: string }) | null) {
      current = track?.id ?? null;
    },
    get currentTrack() {
      return current;
    },
    sfx: () => undefined,
    stopSfx: () => undefined,
    carry: () => undefined,
    slideEntered: () => undefined,
    stopCarry: () => undefined,
    suspend: () => undefined,
    resume: () => undefined,
    setMasterVolume: () => undefined,
    destroy: () => undefined,
    setChannelVolume: () => undefined,
    channelVolume: () => 1,
    carrying: 0,
  } as unknown as AudioEngine & { readonly currentTrack: string | null };
}

/** Relógio manual (o tempo só anda com `advance`). */
function manualClock(): GameScheduler & { advance(ms: number): Promise<void> } {
  let time = 0;
  let queue: { fn: (t: number) => void; cancelled: boolean }[] = [];
  const settle = async (): Promise<void> => {
    for (let k = 0; k < 10; k++) await Promise.resolve();
    await new Promise<void>((r) => setTimeout(r, 0));
  };
  return {
    now: () => time,
    frame(fn) {
      const item = { fn, cancelled: false };
      queue.push(item);
      return { cancel: () => void (item.cancelled = true) };
    },
    async advance(ms) {
      let left = ms;
      do {
        const dt = Math.min(16, Math.max(0, left));
        time += dt;
        left -= dt;
        const run = queue;
        queue = [];
        for (const q of run) if (!q.cancelled) q.fn(time);
        await settle();
      } while (left > 0);
    },
  };
}

interface Played {
  game: Game;
  clock: ReturnType<typeof manualClock>;
  audio: ReturnType<typeof recordingAudio>;
  events: GameEvent[];
  host: HTMLElement;
  dispose(): void;
}

const live: Played[] = [];
afterAll(() => {
  for (const p of live.splice(0)) p.dispose();
});

function play(): Played {
  const host = document.createElement('div');
  host.style.width = '960px';
  host.style.height = '540px';
  document.body.appendChild(host);
  const stage = createStage(host, project);
  const audio = recordingAudio();
  const clock = manualClock();
  const game = createGame({
    project,
    slides: createDocSlideSource(written, null),
    stage,
    assets: { imageUrl: (r) => `/img/${r.asset}`, mediaUrl: (a) => `/media/${a}` },
    storage: createSaveStore(project.id, createMemoryBackend()),
    audio,
    profile: emptyPlayerProfile(project.id),
    seed: 'v08',
    scheduler: clock,
    skipTransitions: true,
    readyTimeoutMs: 200,
    attachInput: false,
  });
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  const p: Played = {
    game,
    clock,
    audio,
    events,
    host,
    dispose() {
      game.destroy();
      stage.destroy();
      host.remove();
    },
  };
  live.push(p);
  return p;
}

async function until(p: Played, cond: () => boolean, maxMs = 15_000): Promise<void> {
  for (let t = 0; t <= maxMs; t += 16) {
    if (cond()) return;
    await p.clock.advance(16);
  }
  if (!cond()) throw new Error(`condição não chegou (slide ${p.game.slide?.id ?? '-'})`);
}

/** Completa a fala que aparece (a máquina de escrever e as entradas) — o palco "parado". */
async function settle(p: Played, id: SlideId): Promise<void> {
  await p.clock.advance(32);
  if (p.game.slide?.id !== id || p.game.slide.advance.tapAnywhere !== true) return;
  const seen = p.events.length;
  if (!p.events.slice(seen).some((e) => e.type === 'lineComplete')) {
    if (p.game.advance() === 'completed') await p.clock.advance(32);
  }
  await p.clock.advance(200);
}

/** O palco MONTADO (o que o jogador vê de cada objeto). */
function mounted(p: Played): string {
  const view = p.game.view;
  if (!view) return 'sem visão';
  const out: unknown[] = [];
  for (const h of view.objects.values()) {
    const el = h.el;
    const img = el.querySelector(':scope > .nv-c > .nv-paint img, :scope > .nv-c > .nv-paint image');
    out.push([
      h.id,
      el.style.left,
      el.style.top,
      el.style.width,
      el.style.height,
      el.style.transform,
      el.style.visibility === 'hidden',
      img ? (img.getAttribute('src') ?? img.getAttribute('href')) : null,
      h.object.kind === 'shape' ? (el.querySelector(':scope > .nv-c > .nv-text')?.textContent ?? '') : '',
    ]);
  }
  return JSON.stringify(out);
}

/** Toques até chegar a `want` (ou parar numa escolha); devolve o caminho. */
async function tapUntil(p: Played, stop: (id: SlideId) => boolean, maxTaps = 400): Promise<SlideId[]> {
  // o caminho pelos EVENTOS de slide (um passo de movimento sai sozinho entre dois toques)
  const path: SlideId[] = [];
  const off = p.game.on((e) => {
    if (e.type === 'slide' && path.at(-1) !== e.slide) path.push(e.slide as SlideId);
  });
  const cur = p.game.slide?.id as SlideId | undefined;
  if (cur) path.push(cur);
  try {
    return await tapLoop(p, stop, maxTaps, path);
  } finally {
    off();
  }
}

async function tapLoop(
  p: Played,
  stop: (id: SlideId) => boolean,
  maxTaps: number,
  path: SlideId[],
): Promise<SlideId[]> {
  for (let n = 0; n < maxTaps; n++) {
    const id = p.game.slide?.id as SlideId | undefined;
    if (id && stop(id)) return path;
    const r = p.game.advance();
    await p.clock.advance(r === 'blocked' ? 200 : 48);
  }
  throw new Error(`não chegou (parado em ${p.game.slide?.id})`);
}

describe('V08 — o capítulo de teste no jogo (runtime do player)', () => {
  it('do começo ao fim pelos toques, pelos 2 ramos da escolha: os passos passam sozinhos, cada ramo volta, a música é a da zona', async () => {
    for (const branch of ['A', 'B'] as const) {
      const p = play();
      await p.game.start({ slide: 'cap1.s1' as SlideId });
      await until(p, () => p.game.slide?.id === 'cap1.s1');
      const music = new Map<SlideId, string | null>();
      p.game.on((e) => {
        if (e.type === 'slide') queueMicrotask(() => music.set(e.slide as SlideId, p.audio.currentTrack));
      });
      const toChoice = await tapUntil(p, (id) => id === ch.choice);
      // na escolha: o botão do ramo (o clique resolvido no objeto)
      p.game.input({ type: 'click', object: branch === 'A' ? 'cap1.s4/3' : 'cap1.s4/4', t: 0 });
      await until(p, () => p.game.slide?.id === (branch === 'A' ? ch.branchA[0] : ch.branchB[0]));
      const toEnd = await tapUntil(p, (id) => id === ch.end);
      const path = [...toChoice, ...toEnd];
      // todas as falas da cena ADV, os passos, a narração e a conversa em ordem
      const expected = order.slice(order.indexOf('cap1.s1' as SlideId), order.indexOf(ch.choice) + 1);
      expect(toChoice).toEqual(expected);
      for (const s of ch.steps) expect(toChoice).toContain(s);
      const ramo = branch === 'A' ? ch.branchA : ch.branchB;
      expect(toEnd).toEqual([...ramo, ch.merge, ch.end]);
      expect(p.game.errors()).toEqual([]);
      // a música de cada slide = a da zona dele
      await p.clock.advance(50);
      for (const id of ch.adv) expect(music.get(id), id).toBe('tema');
      for (const id of ch.nvl) expect(music.get(id), id).toBe('noite');
      for (const id of ch.chat) expect(music.get(id), id).toBe(null);
      console.info(`[V08 jogo] ramo ${branch}: ${path.length} slides do começo ao fim, 0 erros`);
      p.dispose();
      live.splice(live.indexOf(p), 1);
    }
  }, 240_000);

  it('o palco nunca depende do caminho: em cada fala, direto (goto) = vindo da de cima pelo toque = carregar um save feito nela', async () => {
    const p = play();
    await p.game.start({ slide: 'cap1.s1' as SlideId });
    await until(p, () => p.game.slide?.id === 'cap1.s1');
    const lines = lineSlides(written);
    let checked = 0;
    let sequenced = 0;
    for (const id of lines) {
      const prev = order[order.indexOf(id) - 1] as SlideId;
      const pa = written.slides[prev]?.advance;
      // a de cima leva a esta pelo toque (próximo) ou sozinha (o passo, "após as animações")? (a escolha leva pelo
      // botão; a última fala do ramo A vai para a fala de volta)
      const leadsHere =
        !!pa &&
        ((pa.tapAnywhere === true && (!pa.tapActions || JSON.stringify(pa.tapActions) === '[{"do":"next"}]')) ||
          (pa.afterMs !== undefined && !pa.tapAnywhere));
      // direto
      await p.game.goto(id);
      await until(p, () => p.game.slide?.id === id);
      await settle(p, id);
      const direct = mounted(p);
      // em sequência: a de cima, completa e o toque (um PASSO de cima sai sozinho para esta)
      if (leadsHere) {
        await p.game.goto(prev);
        await until(p, () => p.game.slide?.id === prev || p.game.slide?.id === id);
        if (p.game.slide?.id === prev) {
          await settle(p, prev);
          // (o passo sai sozinho: só a fala recebe o toque)
          if (p.game.slide?.id === prev && p.game.slide.advance.tapAnywhere) expect(p.game.advance()).toBe('advanced');
        }
        await until(p, () => p.game.slide?.id === id);
        await settle(p, id);
        expect(mounted(p), `${id} vindo de ${prev}`).toBe(direct);
        sequenced++;
      }
      // save no meio da sequência + carregar
      if (p.game.slide?.id !== id) {
        await p.game.goto(id);
        await until(p, () => p.game.slide?.id === id);
        await settle(p, id);
      }
      const save: SaveData = await p.game.save('1');
      await p.game.start({ save });
      await until(p, () => p.game.slide?.id === id);
      await settle(p, id);
      expect(mounted(p), `${id} carregado`).toBe(direct);
      checked++;
    }
    expect(checked).toBe(lines.length);
    expect(sequenced).toBeGreaterThanOrEqual(lines.length - 3);
    expect(p.game.errors()).toEqual([]);
    console.info(`[V08 jogo] ${checked} falas: direto = carregado; ${sequenced} também vindo da de cima`);
  }, 600_000);
});
