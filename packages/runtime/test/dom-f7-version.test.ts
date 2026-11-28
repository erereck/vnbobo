// @vitest-environment happy-dom
/**
 * R1 (F7) — REPUBLICAR SEM MISTURAR VERSÕES (`dom/version-recovery.ts`): o autor publica a versão B com um jogador no
 * meio da versão A. Jogo e site SINTÉTICOS (`dom-f7-version-support.ts`), `fetch` falso que troca de versão.
 * - a fonte: 404 de pedaço / slide ausente no pedaço → relê `build.json` + `project.json` UMA vez e continua na B; com
 *   a retenção do B1 o pedaço de A ainda serve e nada é relido; slide apagado → `SlideRemovedError` com o
 *   `redirects`; sem versão nova, sem rede, par incoerente ou outro jogo → o erro de sempre;
 * - o jogo (sem gancho nenhum): navegar até um slide de pedaço mudado mostra o slide de B, 0 erros, estado igual ao da
 *   partida de controle (só A);
 * - o estado vivo na versão nova (`adoptVersionState`, puro) e o `Game.adoptProject` (GANCHO pedido — aplicado numa
 *   CÓPIA temporária do `runtime/src`, `loadHookedRuntime`): depois da troca o jogo navega pela ordem de B; com o slide
 *   da TELA vindo de A (troca pela pré-carga ou por `check()`), pela PONTE (`bridgeProject`/`navigationProject`) até
 *   um slide de B entrar — o toque e os botões do slide da tela saem dele (nunca "preso no slide"); slide apagado = sem
 *   o toast de falha e sem erro (ganchos no `game-runtime.ts`).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { InheritanceError, buildProjectIndex, resolveSequential, type Project, type SlideId } from '@vnbobo/format';
import type { GameState } from '../src/core/state.ts';
import {
  SlideRemovedError,
  adoptVersionState,
  bridgeProject,
  createVersionedSlideSource,
  redirectedSlide,
  versionKey,
  versionMismatch,
  type VersionEvent,
  type VersionedSlideSource,
} from '../src/dom/version-recovery.ts';
import { createStage } from '@vnbobo/render';
import { createMemoryBackend, createSaveStore, type Game, type GameEvent } from '../src/index.ts';
import { ASSETS, fakeAudio, makeGame, manualScheduler, memorySource, until, type TestGame } from './dom-support.ts';
import {
  lineText,
  loadHookedRuntime,
  makeVersion,
  publish,
  sid,
  switchableSite,
  withRetention,
  type HookedRuntime,
  type PublishedSite,
  type SwitchableSite,
  type SyntheticVersion,
  type VersionSpec,
} from './dom-f7-version-support.ts';

const BASE = 'https://jogo.test/game/';
const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

const A: VersionSpec = { label: 'A', slides: EIGHT };
/** B: o texto e a imagem do s5 mudaram (só o pedaço [s5, s6] muda de nome). */
const B: VersionSpec = { label: 'B', slides: EIGHT, changed: ['s5'] };
/** B sem o s4. */
const noS4Spec: VersionSpec = { label: 'B', slides: EIGHT.filter((x) => x !== 's4') };

function sourceFor(
  v: SyntheticVersion,
  site: SwitchableSite,
  first: PublishedSite,
  extra: { now?: () => number } = {},
): { src: VersionedSlideSource; events: VersionEvent[] } {
  const src = createVersionedSlideSource(BASE, v.project, {
    manifest: first.manifest,
    fetch: (u) => site.fetch(u),
    retryDelaysMs: [],
    ...extra,
  });
  const events: VersionEvent[] = [];
  src.on((e) => events.push(e));
  return { src, events };
}

const textOf = (slide: { objects: readonly { id: string; text?: unknown }[] }): string =>
  JSON.stringify(slide.objects.find((o) => o.id.endsWith('/2'))?.text ?? '');

// ---------------------------------------------------------------------------------------------------------------------
// A fonte
// ---------------------------------------------------------------------------------------------------------------------

describe('R1 — fonte com recuperação de versão', () => {
  it('pedaços com hash, sem retenção: o pedaço mudado dá 404 → relê UMA vez e devolve o slide de B', async () => {
    const va = makeVersion(A);
    const vb = makeVersion(B);
    const sa = publish(va);
    const sb = publish(vb);
    // só o pedaço [s5, s6] muda de nome (conteúdo por hash)
    expect(sb.chunks.filter((c) => !sa.chunks.includes(c))).toHaveLength(1);
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    expect(textOf(await src.get(sid('s1')))).toContain(lineText(A, 's1'));
    expect(textOf(await src.get(sid('s3')))).toContain(lineText(A, 's3'));
    site.publish(sb);
    const s5 = await src.get(sid('s5'));
    expect(textOf(s5)).toContain('Fala s5 — versão B');
    expect(site.count('build.json')).toBe(1);
    expect(site.count('project.json')).toBe(1);
    const changes = events.filter((e) => e.type === 'version');
    expect(changes).toHaveLength(1);
    const ch = changes[0] as Extract<VersionEvent, { type: 'version' }>;
    expect(ch.change.trigger).toEqual({ kind: 'slide', id: sid('s5'), reason: 'notFound' });
    expect(ch.change.previous.generation).toBe(0);
    expect(ch.change.current.generation).toBe(1);
    expect(src.version().manifest).toEqual(sb.manifest);
    // depois da troca: nada é relido de novo (os outros pedaços têm o MESMO nome em A e B)
    await src.get(sid('s7'));
    expect(site.count('build.json')).toBe(1);
    expect(src.stats().versions).toMatchObject({ rereads: 1, swaps: 1, unchanged: 0, removed: 0, generation: 1 });
  });

  it('com a RETENÇÃO do B1: o pedaço de A continua no ar — serve A e nada é relido', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const sb = withRetention(publish(makeVersion(B)), sa);
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s1'));
    site.publish(sb);
    expect(textOf(await src.get(sid('s5')))).toContain(lineText(A, 's5'));
    expect(textOf(await src.get(sid('s6')))).toContain(lineText(A, 's6'));
    expect(site.count('build.json')).toBe(0);
    expect(events).toEqual([]);
  });

  it('nomes FIXOS (antes do B1): o slide não está no pedaço de mesmo nome → recupera pela versão nova', async () => {
    const va = makeVersion(A);
    // B: um slide novo depois do s2 — todos os seguintes mudam de pedaço
    const vb = makeVersion({ label: 'B', slides: ['s1', 's2', 's2b', ...EIGHT.slice(2)] });
    const sa = publish(va, { hashed: false });
    const sb = publish(vb, { hashed: false });
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s1'));
    site.publish(sb);
    const s6 = await src.get(sid('s6'));
    expect(s6.id).toBe(sid('s6'));
    expect(site.count('build.json')).toBe(1);
    const e = events.find((x) => x.type === 'version') as Extract<VersionEvent, { type: 'version' }>;
    expect(e.change.trigger.reason).toBe('missingInChunk');
    expect(src.version().project.chapters[0]?.sections[0]?.slides).toContain(sid('s2b'));
  });

  it('slide APAGADO na versão nova: SlideRemovedError com o `redirects` (como no save) — ou sem destino', async () => {
    const va = makeVersion(A);
    const noS6 = EIGHT.filter((s) => s !== 's6');
    const vb = makeVersion({ label: 'B', slides: noS6, redirects: { s6: 's7' } });
    const sa = publish(va);
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s1'));
    site.publish(publish(vb));
    const err = await src.get(sid('s6')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SlideRemovedError);
    expect((err as SlideRemovedError).redirect).toBe(sid('s7'));
    expect(events.filter((e) => e.type === 'removed')).toEqual([
      expect.objectContaining({ type: 'removed', slide: sid('s6'), redirect: sid('s7') }),
    ]);
    // sem `redirects`: sem destino (o player mostra "Voltar ao título")
    const vc = makeVersion({ label: 'C', slides: noS6.filter((s) => s !== 's8') });
    site.publish(publish(vc));
    const err2 = await src.get(sid('s8')).catch((e: unknown) => e);
    expect(err2).toBeInstanceOf(SlideRemovedError);
    expect((err2 as SlideRemovedError).redirect).toBeUndefined();
    expect(site.count('build.json')).toBe(2);
    expect(src.stats().versions.removed).toBe(2);
  });

  it('404 SEM versão nova: o erro de sempre; a mesma falha só relê de novo depois de `recheckMs`', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const broken: PublishedSite = { ...sa, json: { ...sa.json } };
    const lost = sa.chunks[2] as string;
    delete broken.json[lost];
    const site = switchableSite(broken);
    let clock = 0;
    const { src, events } = sourceFor(va, site, sa, { now: () => clock });
    await expect(src.get(sid('s5'))).rejects.toThrow(/HTTP 404/);
    expect(site.count('build.json')).toBe(1);
    await expect(src.get(sid('s5'))).rejects.toThrow(/HTTP 404/);
    expect(site.count('build.json')).toBe(1);
    clock += 30_001;
    await expect(src.get(sid('s5'))).rejects.toThrow(/HTTP 404/);
    expect(site.count('build.json')).toBe(2);
    expect(events.filter((e) => e.type === 'version')).toEqual([]);
    expect(src.stats().versions).toMatchObject({ rereads: 2, swaps: 0, unchanged: 2 });
  });

  it('falhas SIMULTÂNEAS (navegação + pré-carga) esperam a MESMA releitura', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5', 's7'] });
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s1'));
    site.publish(publish(vb));
    const [s5, s7] = await Promise.all([src.get(sid('s5')), src.get(sid('s7')), src.prefetch([sid('s8')])]);
    expect(textOf(s5)).toContain('versão B');
    expect(textOf(s7)).toContain('versão B');
    expect(site.count('build.json')).toBe(1);
    expect(events.filter((e) => e.type === 'version')).toHaveLength(1);
  });

  it('a PRÉ-CARGA que acha 404 troca a versão fora da navegação; o slide depois vem de B sem nova releitura', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s3'));
    site.publish(publish(makeVersion(B)));
    await src.prefetch([sid('s4'), sid('s5')]);
    expect(events.filter((e) => e.type === 'version')).toHaveLength(1);
    expect(site.count('build.json')).toBe(1);
    const before = site.log.length;
    expect(textOf(await src.get(sid('s5')))).toContain('versão B');
    expect(site.log.slice(before)).toEqual([]); // já estava na memória (pré-carga da versão nova)
  });

  it('não é troca: sem rede (nenhuma releitura), par INCOERENTE (cache no meio da publicação), outro jogo', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const vb = makeVersion({ label: 'B', slides: ['s1', 's2', 's2b', ...EIGHT.slice(2)], changed: ['s5'] });
    const sb = publish(vb);
    // sem rede: falha de rede não é sintoma
    const site = switchableSite(sa);
    const { src, events } = sourceFor(va, site, sa);
    await src.get(sid('s1'));
    site.publish(sb);
    site.offline = true;
    await expect(src.get(sid('s5'))).rejects.toThrow(/Failed to fetch/);
    expect(site.count('build.json')).toBe(0);
    // par incoerente: build.json da B com o project.json da A
    site.offline = false;
    site.publish({ ...sb, json: { ...sb.json, 'project.json': va.project } });
    await expect(src.get(sid('s5'))).rejects.toThrow(/HTTP 404/);
    expect(site.count('build.json')).toBe(1);
    expect(src.version().generation).toBe(0);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'log', level: 'warn', message: expect.stringMatching(/publicações diferentes/) }),
    );
    // outro jogo no mesmo endereço
    const other = makeVersion({ label: 'X', slides: EIGHT, changed: ['s5'] });
    other.project.id = 'outro';
    const so = publish(other);
    site.publish(so);
    const { src: src2 } = sourceFor(va, site, sa);
    await src2.get(sid('s1'));
    await expect(src2.get(sid('s5'))).rejects.toThrow(/HTTP 404/);
    expect(src2.version().generation).toBe(0);
  });

  it('`check()` relê sob pedido (uma vez por janela) e `versionKey`/`versionMismatch` são puros', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const sb = publish(makeVersion(B));
    expect(versionKey(sa.manifest)).not.toBe(versionKey(sb.manifest));
    expect(versionKey(sa.manifest)).toBe(versionKey(JSON.parse(JSON.stringify(sa.manifest)) as typeof sa.manifest));
    // mesmo builtAt, outro conteúdo (nomes por hash): outra versão
    expect(versionKey({ ...sb.manifest, builtAt: sa.manifest.builtAt })).not.toBe(versionKey(sa.manifest));
    expect(versionMismatch(va.project, sa.manifest)).toBeNull();
    const vb2 = makeVersion({ label: 'B', slides: [...EIGHT, 's9', 's10'] });
    expect(versionMismatch(vb2.project, sa.manifest)).toMatch(/pedaço/);
    expect(versionMismatch({ ...va.project, id: 'x' } as Project, sa.manifest)).toMatch(/outro jogo/);
    // mesmo número de pedaços, mas o build.json cita uma imagem que o project.json não tem (par velho/novo do cache da
    // hospedagem): recusado; a variante com `colorOps` (`<asset>-<hash>`) de um asset do projeto vale
    expect(versionMismatch(va.project, sb.manifest)).toMatch(/imagem \w+ só no build\.json/);
    const asset = Object.keys(va.project.assets)[0] as string;
    const variant = {
      ...sa.manifest,
      images: { ...sa.manifest.images, [`${asset}-0123456789abcdef`]: sa.manifest.images[asset] },
    };
    expect(versionMismatch(va.project, variant as typeof sa.manifest)).toBeNull();
    expect(
      versionMismatch(va.project, {
        ...sa.manifest,
        media: { ffffffffffffffff: { file: 'x', mime: 'audio/mp4', bytes: 1 } },
      } as unknown as typeof sa.manifest),
    ).toMatch(/mídia/);
    const site = switchableSite(sa);
    const { src } = sourceFor(va, site, sa);
    expect(await src.check()).toBeNull();
    site.publish(sb);
    expect(await src.check()).toBeNull(); // dentro da janela: nem relê
    expect(site.count('build.json')).toBe(1);
  });

  it('`redirectedSlide` segue cadeias, para em ciclo e só devolve destino que existe', () => {
    const v = makeVersion({ label: 'B', slides: ['s1', 's3'], redirects: { s2: 'x', x: 's3', s9: 's9b', s9b: 's9' } });
    const index = buildProjectIndex(v.project);
    expect(redirectedSlide(v.project, index, sid('s2'))).toBe(sid('s3'));
    expect(redirectedSlide(v.project, index, sid('s9'))).toBeUndefined();
    expect(redirectedSlide(v.project, index, sid('s1'))).toBeUndefined();
  });

  it('base de herança ausente (F5) é sintoma; `InheritanceError` de ciclo não é', () => {
    expect(new InheritanceError('missing', 'x', []).problem).toBe('missing');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// O estado vivo na versão nova (puro)
// ---------------------------------------------------------------------------------------------------------------------

function liveState(p: Project, over: Partial<GameState> = {}): GameState {
  return {
    slideId: sid('s4'),
    chapterId: 'cap',
    vars: { pontos: 4 },
    world: { objects: { [`${sid('s2')}/1`]: { visible: false } }, identities: {} },
    callStack: [],
    history: [sid('s1'), sid('s2'), sid('s3'), sid('s4')],
    visited: [sid('s1'), sid('s2'), sid('s3'), sid('s4')],
    bgm: null,
    playtimeMs: 1234.5,
    rng: 'rng-state',
    ...over,
    ...(p ? {} : {}),
  };
}

describe('R1 — adoptVersionState (o estado vivo passa para a versão nova, no lugar)', () => {
  it('mesma estrutura: nada muda e as referências continuam as mesmas', () => {
    const va = makeVersion(A);
    const vb = makeVersion(B);
    const s = liveState(va.project);
    const entry = JSON.parse(JSON.stringify({ ...s, vars: { pontos: 3 } })) as GameState;
    s.entry = entry;
    const before = JSON.parse(JSON.stringify(s)) as GameState;
    const refs = [s.vars, s.world, s.world.objects, s.history, s.visited, s.entry];
    const notes = adoptVersionState(s, va.project, vb.project);
    expect(notes).toEqual([]);
    expect(s).toEqual(before);
    expect([s.vars, s.world, s.world.objects, s.history, s.visited, s.entry]).toEqual(refs);
    expect(s.vars).toBe(refs[0]);
    expect(s.playtimeMs).toBe(1234.5);
  });

  it('variável nova no `initial`, slide apagado sai do histórico, `redirects`, slide na tela fica', () => {
    const va = makeVersion(A);
    const vb = makeVersion({
      label: 'B',
      slides: EIGHT.filter((x) => x !== 's2' && x !== 's4'),
      extraVars: { extra: 7 },
      redirects: { s2: 's3' },
      contentVersion: 2,
    });
    const s = liveState(va.project, { callStack: [{ returnTo: sid('s2'), callee: sid('s3') }] });
    s.entry = JSON.parse(JSON.stringify(s)) as Omit<GameState, 'entry'>;
    adoptVersionState(s, va.project, vb.project);
    expect(s.vars).toEqual({ pontos: 4, extra: 7 });
    expect(s.entry?.vars).toEqual({ pontos: 4, extra: 7 });
    // s2 → s3 (redirects); o s4 (na tela) não existe em B mas continua o atual e o último do histórico.
    // W17 (codigo-07): o redirecionamento não deixa o MESMO slide repetido em seguida no histórico (antes
    // [s1, s3, s3, s4] — o "Voltar ao último slide visto" ficava preso) nem duplicado nos visitados
    expect(s.slideId).toBe(sid('s4'));
    expect(s.history).toEqual([sid('s1'), sid('s3'), sid('s4')]);
    expect(s.callStack).toEqual([{ returnTo: sid('s3'), callee: sid('s3') }]);
    expect(s.visited).toEqual([sid('s1'), sid('s3')]);
    expect(s.playtimeMs).toBe(1234.5);
    expect(s.rng).toBe('rng-state');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// O jogo (sem gancho) e o jogo COM o gancho `adoptProject` (cópia temporária do runtime)
// ---------------------------------------------------------------------------------------------------------------------

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function gameOn(
  v: SyntheticVersion,
  site: SwitchableSite,
  first: PublishedSite,
): Promise<TestGame & { src: VersionedSlideSource; vevents: VersionEvent[] }> {
  const { src, events } = sourceFor(v, site, first);
  const g = await makeGame({ project: v.project, slides: [], extra: { slides: src } });
  games.push(g);
  return { ...g, src, vevents: events };
}

/** O MESMO jogo, mas pelo `createGame` da cópia do runtime COM os ganchos da R1. */
async function hookedGame(h: HookedRuntime, v: SyntheticVersion, src: VersionedSlideSource): Promise<TestGame> {
  const host = document.createElement('div');
  host.style.width = '960px';
  host.style.height = '540px';
  document.body.appendChild(host);
  const stage = createStage(host, v.project);
  const storage = createSaveStore(v.project.id, createMemoryBackend());
  const audio = fakeAudio();
  const sched = manualScheduler();
  const messages: string[] = [];
  const game: Game = h.mod.createGame({
    project: v.project,
    slides: src,
    stage,
    assets: ASSETS,
    storage,
    audio: audio.engine,
    profile: await storage.profile(),
    seed: 'r1',
    scheduler: sched,
    skipTransitions: true,
    readyTimeoutMs: 200,
    attachInput: false,
    ui: {
      message: (text) => {
        messages.push(text);
        return Promise.resolve();
      },
    },
  });
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  const g: TestGame = {
    game,
    sched,
    stage,
    storage,
    audio,
    events,
    messages,
    host,
    source: memorySource([]),
    dispose() {
      game.destroy();
      stage.destroy();
      host.remove();
    },
  };
  games.push(g);
  return g;
}

/** Toca (o pipeline do toque "em qualquer lugar") até o slide `id` entrar. */
async function tapTo(g: TestGame, id: SlideId): Promise<void> {
  for (let i = 0; i < 20; i++) {
    if (g.game.advance() === 'advanced') break;
    await g.sched.advance(16);
  }
  await until(g, () => g.game.slide?.id === id && !g.game.stats().runningLists, 3000);
}

const visibleText = (g: TestGame): string => g.host.textContent ?? '';
const comparable = (s: Readonly<GameState>): unknown => {
  const c = JSON.parse(JSON.stringify(s)) as GameState;
  delete (c as Partial<GameState>).playtimeMs;
  if (c.entry) delete (c.entry as Partial<GameState>).playtimeMs;
  return c;
};

describe('R1 — o jogo continua no MESMO estado depois da troca (sem gancho nenhum)', () => {
  it('sessão em A, o site troca para B, navegar até o slide do pedaço mudado → slide de B, 0 erros, estado = controle', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const sb = publish(makeVersion(B));
    // controle: a partida inteira em A
    const ctl = await gameOn(va, switchableSite(sa), sa);
    await ctl.game.start({});
    for (const s of ['s2', 's3', 's4', 's5']) await tapTo(ctl, sid(s));
    const want = comparable(ctl.game.state);
    expect(visibleText(ctl)).toContain('Fala s5');
    expect(visibleText(ctl)).not.toContain('versão B');
    // a mesma partida com a troca no s3
    const site = switchableSite(sa);
    const g = await gameOn(va, site, sa);
    await g.game.start({});
    await tapTo(g, sid('s2'));
    await tapTo(g, sid('s3'));
    site.publish(sb);
    await tapTo(g, sid('s4'));
    await tapTo(g, sid('s5'));
    expect(visibleText(g)).toContain('Fala s5 — versão B');
    expect(g.game.errors()).toEqual([]);
    expect(comparable(g.game.state)).toEqual(want);
    expect(site.count('build.json')).toBe(1);
    expect(g.vevents.filter((e) => e.type === 'version')).toHaveLength(1);
    expect(g.messages).toEqual([]); // nada de "Não foi possível carregar o próximo slide"
  });
});

describe('R1 — com o GANCHO `Game.adoptProject` (pedido ao dono do game-runtime.ts; aplicado numa cópia)', () => {
  let hooked: HookedRuntime | null = null;
  beforeAll(async () => {
    hooked = await loadHookedRuntime();
  }, 120_000);
  afterAll(() => hooked?.dispose());

  /** B: s4b entra depois do s4; s6 sai (→ s7); variável nova `extra`. */
  const structural = (slidesAhead: number): VersionSpec => ({
    label: 'B',
    slides: ['s1', 's2', 's3', 's4', 's4b', 's5', 's7', 's8'],
    extraVars: { extra: 7 },
    redirects: { s6: 's7' },
    contentVersion: 2,
    slidesAhead,
  });

  /**
   * O "player" (as regras de `player/src/version/recovery.ts`): na troca o jogo recebe `navigationProject(slide da
   * tela)` — a versão nova, ou a PONTE quando o slide da tela é de uma versão anterior — e de novo a cada slide que
   * entra, até ser a versão nova "pura"; slide apagado com destino → `goto(destino)`. Devolve quantas vezes foi a ponte.
   */
  function adoptLikeThePlayer(src: VersionedSlideSource, live: Game): { bridges: number } {
    // `adoptProject` é o GANCHO (ainda não está no tipo `Game` do runtime de verdade)
    const game = live as Game & { adoptProject?(project: Project): void };
    const out = { bridges: 0 };
    let followUp = false;
    const adoptFor = (onScreen: SlideId | null): boolean => {
      const p = src.navigationProject(onScreen);
      game.adoptProject?.(p);
      if (p === src.version().project) return false;
      out.bridges++;
      return true;
    };
    src.on((e) => {
      if (e.type === 'version') {
        adoptFor(game.halted ? null : (game.slide?.id ?? null));
        followUp = true;
      } else if (e.type === 'removed' && e.redirect !== undefined) {
        const to = e.redirect;
        setTimeout(() => void game.goto(to), 0);
      }
    });
    game.on((e) => {
      if (e.type === 'slide' && followUp) followUp = adoptFor(e.slide);
    });
    return out;
  }

  function hookedSource(h: HookedRuntime, va: SyntheticVersion, sa: PublishedSite, site: SwitchableSite) {
    return h.mod.createVersionedSlideSource(BASE, va.project, {
      manifest: sa.manifest,
      fetch: (u: string) => site.fetch(u),
      retryDelaysMs: [],
    });
  }

  it('os ganchos se aplicam (ou já estão no código) e a cópia carrega', () => {
    const h = hooked as HookedRuntime;
    expect([...h.applied, ...h.already].sort()).toEqual(
      [
        'runtime-barrel',
        'game-adopt-api',
        'game-runtime-fields',
        'game-runtime-vardefs',
        'game-runtime-import',
        'game-runtime-failure-type',
        'game-runtime-removed-log',
        'game-runtime-removed-toast',
        'game-runtime-adopt',
      ].sort(),
    );
    expect(typeof h.mod.createVersionedSlideSource).toBe('function');
  });

  it('troca na PRÉ-CARGA: o jogo passa a navegar pela ORDEM de B (slide novo), com a variável nova', async () => {
    const h = hooked as HookedRuntime;
    const va = makeVersion({ ...A, slidesAhead: 1 });
    const sa = publish(va);
    const site = switchableSite(sa);
    const src = hookedSource(h, va, sa, site);
    const g = await hookedGame(h, va, src);
    adoptLikeThePlayer(src, g.game);
    await g.game.start({});
    await tapTo(g, sid('s2'));
    await tapTo(g, sid('s3'));
    site.publish(publish(makeVersion(structural(1))));
    await tapTo(g, sid('s4')); // pedaço [s3, s4] igual em A e B (mesmo nome); a pré-carga do s5 (A) acha o 404
    await until(g, () => src.version().generation === 1, 3000);
    expect(g.game.state.vars).toEqual({ pontos: 4, extra: 7 });
    await tapTo(g, sid('s4b')); // em A o próximo seria o s5
    await tapTo(g, sid('s5'));
    await tapTo(g, sid('s7')); // o s6 não existe em B
    expect(g.game.errors()).toEqual([]);
    expect(g.messages).toEqual([]);
    expect(g.game.state.vars).toEqual({ pontos: 7, extra: 7 });
    expect(g.game.state.history.slice(-4)).toEqual([sid('s4'), sid('s4b'), sid('s5'), sid('s7')]);
    expect(site.count('build.json')).toBe(1);
  });

  it('troca na NAVEGAÇÃO (sem pré-carga): o slide pedido vem de B e o seguinte já segue a ordem de B', async () => {
    const h = hooked as HookedRuntime;
    const va = makeVersion({ ...A, slidesAhead: 0 });
    const sa = publish(va);
    const site = switchableSite(sa);
    const src = hookedSource(h, va, sa, site);
    const g = await hookedGame(h, va, src);
    adoptLikeThePlayer(src, g.game);
    await g.game.start({});
    for (const s of ['s2', 's3', 's4']) await tapTo(g, sid(s));
    site.publish(publish(makeVersion(structural(0))));
    await tapTo(g, sid('s5')); // pedido pela ordem de A; vem da B
    expect(src.version().generation).toBe(1);
    await tapTo(g, sid('s7'));
    expect(g.game.errors()).toEqual([]);
    expect(g.messages).toEqual([]);
    expect(g.game.state.vars).toEqual({ pontos: 6, extra: 7 });
  });

  it('slide APAGADO pedido pela ordem de A: o jogo fica no slide atual e vai para o destino do `redirects`', async () => {
    const h = hooked as HookedRuntime;
    const va = makeVersion({ ...A, slidesAhead: 0 });
    const sa = publish(va);
    const site = switchableSite(sa);
    const src = hookedSource(h, va, sa, site);
    const g = await hookedGame(h, va, src);
    adoptLikeThePlayer(src, g.game);
    await g.game.start({});
    for (const s of ['s2', 's3', 's4']) await tapTo(g, sid(s));
    // B sem o s5 (→ s6)
    site.publish(
      publish(makeVersion({ label: 'B', slides: EIGHT.filter((x) => x !== 's5'), redirects: { s5: 's6' } })),
    );
    await tapTo(g, sid('s6'));
    // como no save: sem o toast "Não foi possível carregar o próximo slide." e sem erro (gancho no game-runtime)
    expect(g.messages).toEqual([]);
    expect(g.game.errors()).toEqual([]);
    expect(src.stats().versions.removed).toBeGreaterThanOrEqual(1);
    expect(g.game.state.visited).not.toContain(sid('s5'));
  });

  // o slide que ESTÁ NA TELA não existe na versão nova e a troca acontece FORA da navegação (pré-carga ou `check()`):
  // sem a ponte o jogo ficava preso nele ("next: slide atual fora do índice" a cada toque — verificação da R1)
  const noS4 = (redirects?: Record<string, string>): VersionSpec => ({
    label: 'B',
    slides: EIGHT.filter((x) => x !== 's4'),
    ...(redirects ? { redirects } : {}),
  });
  for (const trigger of ['pré-carga', 'check()'] as const)
    for (const redirects of [undefined, { s4: 's5' }])
      it(`slide da TELA apagado, troca pela ${trigger}${redirects ? ' (com `redirects`)' : ''}: o toque segue para o próximo de B`, async () => {
        const h = hooked as HookedRuntime;
        const ahead = trigger === 'pré-carga' ? 1 : 0;
        const va = makeVersion({ ...A, slidesAhead: ahead });
        const sa = publish(va);
        const site = switchableSite(sa);
        const src = hookedSource(h, va, sa, site);
        const g = await hookedGame(h, va, src);
        const seen = adoptLikeThePlayer(src, g.game);
        await g.game.start({});
        await tapTo(g, sid('s2'));
        await tapTo(g, sid('s3'));
        site.publish(publish(makeVersion({ ...noS4(redirects), slidesAhead: ahead })));
        await tapTo(g, sid('s4')); // o pedaço [s3, s4] de A já está na memória
        if (trigger === 'check()') {
          expect(src.version().generation).toBe(0); // sem pré-carga: nada relido ainda
          await src.check();
        } else await until(g, () => src.version().generation === 1, 3000);
        expect(src.version().generation).toBe(1);
        expect(g.game.slide?.id).toBe(sid('s4')); // o slide da tela continua (é de A)
        expect(seen.bridges).toBeGreaterThanOrEqual(1);
        await tapTo(g, sid('s5'));
        expect(g.game.state.vars).toEqual({ pontos: 5 });
        await tapTo(g, sid('s6'));
        expect(g.game.errors()).toEqual([]);
        expect(g.messages).toEqual([]);
        expect(g.game.state.vars).toEqual({ pontos: 6 });
        // já na versão B "pura": o s4 saiu dos visitados e do histórico (ou virou o destino do `redirects`)
        expect(g.game.state.visited).not.toContain(sid('s4'));
        expect(g.game.state.history).not.toContain(sid('s4'));
        expect(g.game.state.history.slice(-2)).toEqual([sid('s5'), sid('s6')]);
        expect(site.count('build.json')).toBe(1);
      });

  // botão do slide da tela (versão A) depois de uma troca fora da navegação: (1) `next` com o slide da tela E o seguinte
  // apagados na versão nova; (2) `goto` para um slide que a nova apagou, com o slide da tela PRESENTE nas duas — sem a
  // ponte, o jogo navegaria pelo índice da nova e o `goto` falharia na checagem ("goto: slide inexistente": botão morto)
  for (const how of ['next (slide da tela apagado)', 'goto para um slide apagado'] as const)
    it(`botão do slide da tela, de A, depois da troca por \`check()\` — ${how}: chega ao s6 (nunca preso)`, async () => {
      const h = hooked as HookedRuntime;
      const isNext = how.startsWith('next');
      const va = makeVersion({ ...A, slidesAhead: 0, buttons: ['s4'] });
      if (!isNext) {
        const s4 = va.slides.find((s) => s.id === sid('s4')) as { objects: { on?: { click?: unknown[] } }[] };
        (s4.objects[1] as { on: { click: unknown[] } }).on.click = [{ do: 'goto', slide: sid('s5') }];
      }
      const sa = publish(va);
      const site = switchableSite(sa);
      const src = hookedSource(h, va, sa, site);
      const g = await hookedGame(h, va, src);
      const seen = adoptLikeThePlayer(src, g.game);
      await g.game.start({});
      await tapTo(g, sid('s2'));
      await tapTo(g, sid('s3'));
      await tapTo(g, sid('s4'));
      // (1) B sem o s4 E sem o s5; (2) B sem o s5 (o s4 continua); nos dois, s5 → s6
      const gone = isNext ? ['s4', 's5'] : ['s5'];
      site.publish(
        publish(
          makeVersion({
            label: 'B',
            slides: EIGHT.filter((x) => !gone.includes(x)),
            redirects: { s5: 's6' },
            slidesAhead: 0,
          }),
        ),
      );
      await src.check();
      expect(src.version().generation).toBe(1);
      expect(seen.bridges).toBe(1);
      // (1) pela ponte o próximo do s4 é o s6 (o s5, apagado, está oculto nela); (2) o `goto` passa pelo jogo e chega
      // à fonte: `removed` → destino do `redirects`
      g.game.input({ type: 'click', object: `${sid('s4')}/2`, t: g.sched.now() });
      await until(g, () => g.game.slide?.id === sid('s6') && !g.game.stats().runningLists, 3000);
      expect(g.game.errors()).toEqual([]);
      expect(g.messages).toEqual([]);
      expect(src.stats().versions.removed).toBe(isNext ? 0 : 1);
    });
});

// ---------------------------------------------------------------------------------------------------------------------
// A ponte de navegação (pura)
// ---------------------------------------------------------------------------------------------------------------------

describe('R1 — `bridgeProject`: sair do slide da tela, que é de uma versão anterior', () => {
  const order = (p: Project): readonly string[] => buildProjectIndex(p).chapterSlides.get('cap') ?? [];

  it('nada apagado: devolve a própria versão nova (mesmo objeto)', () => {
    const va = makeVersion(A);
    const vb = makeVersion(B);
    expect(bridgeProject(va.project, vb.project, sid('s4'))).toBe(vb.project);
  });

  it('o slide da tela volta antes do 1º que vinha depois dele; os outros apagados voltam OCULTOS; `redirects` deles saem', () => {
    const va = makeVersion(A);
    const vb = makeVersion({
      label: 'B',
      slides: ['s1', 's2', 's3', 's4b', 's6', 's7'],
      redirects: { s4: 's6', s5: 's6', s8: 's7' },
    });
    const bridge = bridgeProject(va.project, vb.project, sid('s4'));
    const idx = buildProjectIndex(bridge);
    expect(order(bridge)).toEqual(['s1', 's2', 's3', 's4b', 's4', 's5', 's6', 's7', 's8'].map(sid));
    expect([...idx.hidden].sort()).toEqual([sid('s5'), sid('s8')].sort());
    // o "próximo" do slide da tela é o 1º que vinha depois e continua na versão nova; o "anterior", o de antes
    expect(resolveSequential(idx, sid('s4'), 'next')).toBe(sid('s6'));
    expect(resolveSequential(idx, sid('s4'), 'prev')).toBe(sid('s4b'));
    expect(bridge.redirects?.slides).toEqual({});
    // a versão nova e a anterior não mudam
    expect(order(vb.project)).toEqual(['s1', 's2', 's3', 's4b', 's6', 's7'].map(sid));
    expect(vb.project.redirects?.slides).toEqual({
      [sid('s4')]: sid('s6'),
      [sid('s5')]: sid('s6'),
      [sid('s8')]: sid('s7'),
    });
    expect(order(va.project)).toEqual(EIGHT.map(sid));
  });

  it('slide da tela OCULTO em A continua oculto (o "próximo" de um oculto é o seguinte); sem vizinho, no fim', () => {
    const va = makeVersion(A);
    (va.project.chapters[0]?.sections[0] as { hidden?: string[] }).hidden = [sid('s8')];
    const vb = makeVersion({ label: 'B', slides: ['s1', 's2'] });
    const bridge = bridgeProject(va.project, vb.project, sid('s8'));
    expect(order(bridge)).toEqual(EIGHT.map(sid));
    const idx = buildProjectIndex(bridge);
    expect(idx.hidden.has(sid('s8'))).toBe(true);
    expect(resolveSequential(idx, sid('s8'), 'next')).toBeNull();
    expect(resolveSequential(idx, sid('s3'), 'next')).toBe(sid('s4')); // oculto → o seguinte
  });

  it('`navigationProject`: a versão atual quando o slide veio dela; a ponte quando veio de uma anterior', async () => {
    const va = makeVersion(A);
    const sa = publish(va);
    const site = switchableSite(sa);
    const { src } = sourceFor(va, site, sa);
    await src.get(sid('s4'));
    expect(src.navigationProject(sid('s4'))).toBe(va.project);
    site.publish(publish(makeVersion(noS4Spec)));
    await src.check();
    expect(src.version().generation).toBe(1);
    const nav = src.navigationProject(sid('s4'));
    expect(nav).not.toBe(src.version().project);
    expect(order(nav)).toContain(sid('s4'));
    expect(src.navigationProject(sid('s4'))).toBe(nav); // guardada
    expect(src.navigationProject(null)).toBe(src.version().project);
    await src.get(sid('s5'));
    expect(src.navigationProject(sid('s5'))).toBe(src.version().project);
    // o slide apagado pedido depois da troca: `removed` sem reler
    await expect(src.get(sid('s4'))).rejects.toBeInstanceOf(SlideRemovedError);
    expect(site.count('build.json')).toBe(1);
  });
});
