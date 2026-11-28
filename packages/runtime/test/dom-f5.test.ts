// @vitest-environment happy-dom
/**
 * F5 (P01) no navegador (happy-dom): a fonte de slides RESOLVE (cadeia em outros pedaços, LRU que
 * esquece, invólucro em memória), a guarda da F5, `InheritanceError` na carga, o palco montado = o
 * resolvido (fixture `vn` e 1.000 falas sintéticas), "direto no meio = em sequência", o mundo pela
 * linhagem (herdado e cópia desvinculada; save/carga no meio), os efeitos sintetizados do layout
 * (velocidade, 1º toque completa, pular, `custom`, entradas, ▶ no fim), o evento de slide com a fala e
 * os ganchos do player de VN (`canSkip`, `lineComplete`, `advance`, `snapshot`/`rollback`, `swipe`).
 */
import {
  assertValidSectionFile,
  emptyPlayerProfile,
  hasF5Fields,
  iterationUnits,
  type Action,
  type ObjectId,
  type PlayerProfile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { createStage, renderSlide } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GameStartError,
  attachInput,
  createFetchSlideSource,
  createMemoryBackend,
  createSaveStore,
  hasDragHover,
  resolvingSlideSource,
  type GameEvent,
  type GameOptions,
  type ResolvingSlideSource,
  type SlideSource,
} from '../src/index.ts';
import {
  ASSETS,
  FIXTURE,
  FIXTURE_SECTION,
  clone,
  makeGame,
  memorySource,
  until,
  type TestGame,
} from './dom-support.ts';
import {
  chunkedFiles,
  dfsObjects,
  genVnProject,
  independentResolve,
  mountedStage,
  mulberry32,
  objectText,
  vnFixture,
  type MountedObject,
  type VnGen,
} from './f5-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

interface VnGame extends TestGame {
  src: ResolvingSlideSource;
  files: ReturnType<typeof chunkedFiles>;
}

async function vnGame(
  project: Project,
  sections: readonly SectionFile[],
  o: { chunkSlides?: number; maxChunks?: number; extra?: Partial<GameOptions>; profile?: PlayerProfile } = {},
): Promise<VnGame> {
  const files = chunkedFiles(project, sections, o.chunkSlides ?? 50);
  const src = createFetchSlideSource('/g/', project, {
    manifest: files.manifest,
    fetch: files.fetch,
    retryDelaysMs: [],
    ...(o.maxChunks !== undefined ? { maxChunks: o.maxChunks } : {}),
  });
  const storage = createSaveStore(project.id, createMemoryBackend());
  if (o.profile) await storage.saveProfile(o.profile);
  const g = await makeGame({ project, slides: [], storage, extra: { slides: src, ...o.extra } });
  games.push(g);
  return { ...g, src, files };
}

const px = (n: number): string => `${String(Math.round(n * 1000) / 1000)}px`;

/** O que a visão DEVE mostrar (sem mundo), calculado do resolvido independente. */
function expectedStage(slide: Slide): MountedObject[] {
  return dfsObjects(slide).map((o) => {
    const t: string[] = [];
    if (o.rot) t.push(`rotate(${String(Math.round(o.rot * 1000) / 1000)}deg)`);
    if (o.flipH || o.flipV) t.push(`scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`);
    return {
      id: o.id,
      kind: o.kind,
      left: px(o.x),
      top: px(o.y),
      width: px(Math.max(0, o.w)),
      height: px(Math.max(0, o.h)),
      transform: t.join(' '),
      hidden: !!o.hidden,
      image: o.kind === 'image' ? ASSETS.imageUrl(o.image) : null,
      text: objectText(o),
    };
  });
}

function actualStage(g: TestGame): MountedObject[] {
  const view = g.game.view;
  if (!view) throw new Error('sem visão');
  return mountedStage(view).map((m) => ({
    ...m,
    image: m.kind === 'image' ? m.image : null,
    text: m.text.replace(/​/g, ''),
  }));
}

/**
 * Espera a fala terminar de aparecer (completa com `advance` se preciso) — o palco "parado". Slide sem
 * `tapAnywhere` (passo com `afterMs`: sai sozinho) é comparado na hora (sem fala, as vagas não animam).
 */
async function settle(g: TestGame, id: SlideId): Promise<void> {
  if (g.game.slide?.advance.tapAnywhere !== true) return;
  const seen = g.events.length;
  await g.sched.advance(16);
  const done = g.events.slice(seen).some((e) => e.type === 'lineComplete' && e.slide === id);
  if (!done && g.game.slide?.id === id) {
    expect(g.game.advance()).toBe('completed');
    await g.sched.advance(16);
  }
}

// ---------------------------------------------------------------------------
// Fonte de slides que resolve
// ---------------------------------------------------------------------------

describe('fonte de slides resolvida (createFetchSlideSource / resolvingSlideSource)', () => {
  it('devolve o RESOLVIDO buscando a cadeia em outros pedaços; prefetch traz as cadeias; LRU esquece (size ≤ slides vivos)', async () => {
    const gen = genVnProject(11, { lines: 1000 });
    const files = chunkedFiles(gen.project, gen.sections, 50);
    const src = createFetchSlideSource('/g/', gen.project, {
      manifest: files.manifest,
      fetch: files.fetch,
      retryDelaysMs: [],
      maxChunks: 8,
    });
    let maxSize = 0;
    let checked = 0;
    for (const id of gen.order) {
      const s = await src.get(id);
      expect(hasF5Fields(s)).toBe(false);
      expect(s).toEqual(independentResolve(gen.project, gen.byId, id));
      const st = src.stats();
      expect(st.resolverSize).toBeLessThanOrEqual(st.liveSlides);
      expect(st.chunks).toBeLessThanOrEqual(8);
      maxSize = Math.max(maxSize, st.resolverSize);
      checked++;
    }
    expect(checked).toBe(gen.order.length);
    expect(maxSize).toBeGreaterThan(0);
    // prefetch de uma fala cuja base está em OUTRO pedaço traz os dois
    const far = gen.slides.find(
      (s) => s.inherits && files.requests.length && gen.order.indexOf(s.inherits.from) < gen.order.indexOf(s.id) - 60,
    ) as Slide;
    const fresh = chunkedFiles(gen.project, gen.sections, 50);
    const src2 = createFetchSlideSource('/g/', gen.project, { manifest: fresh.manifest, fetch: fresh.fetch });
    await src2.prefetch([far.id]);
    expect(fresh.requests.length).toBeGreaterThanOrEqual(2);
    const before = fresh.requests.length;
    expect(hasF5Fields(await src2.get(far.id))).toBe(false);
    expect(fresh.requests.length).toBe(before); // já estava tudo em memória
    // limite explícito (pedido da R1; L02): ~1–3 s sozinho, 5,7–7,3 s nos portões com a máquina disputada
  }, 30_000);

  it('com o LRU mínimo (2 pedaços) e cadeias que atravessam mais pedaços, os da cadeia ficam presos enquanto resolve', async () => {
    const gen = genVnProject(3, { lines: 300, bases: 3, nvlChain: 30 });
    const files = chunkedFiles(gen.project, gen.sections, 5);
    const src = createFetchSlideSource('/g/', gen.project, {
      manifest: files.manifest,
      fetch: files.fetch,
      retryDelaysMs: [],
      maxChunks: 2,
    });
    // a última fala de uma página NVL de 30 tem a cadeia em ~7 pedaços de 5 slides
    const nvlLast = gen.slides
      .filter((s) => s.inherits && !s.layout && gen.byId.get(s.inherits.from)?.line)
      .at(-1) as Slide;
    const s = await src.get(nvlLast.id);
    expect(s).toEqual(independentResolve(gen.project, gen.byId, nvlLast.id));
    const st = src.stats();
    expect(st.chunks).toBeLessThanOrEqual(2);
    expect(st.resolverSize).toBeLessThanOrEqual(st.liveSlides);
  });

  it('slide SEM campos da F5 = o MESMO objeto cru, sem entrada no resolvedor (os jogos importados não pagam nada)', async () => {
    const project = clone(FIXTURE);
    const section = clone(FIXTURE_SECTION);
    const files = chunkedFiles(project, [section], 2);
    const src = createFetchSlideSource('/g/', project, { manifest: files.manifest, fetch: files.fetch });
    for (const id of project.chapters[0]?.sections[0]?.slides ?? []) {
      const a = await src.get(id);
      const r = await src.resolved(id);
      expect(r.slide).toBe(a);
      expect(await src.get(id)).toBe(a);
      expect(r.line).toBeNull();
    }
    expect(src.stats().resolverSize).toBe(0);
  });

  it('resolvingSlideSource (fonte em memória que devolve CRUS): o mesmo resolvido da fonte por fetch', async () => {
    const { project, section } = vnFixture();
    const files = chunkedFiles(project, [section], 3);
    const viaFetch = createFetchSlideSource('/g/', project, { manifest: files.manifest, fetch: files.fetch });
    const viaMemory = resolvingSlideSource(memorySource(section.slides), project);
    for (const s of section.slides) {
      const a = await viaFetch.resolved(s.id);
      const b = await viaMemory.resolved(s.id);
      expect(b.slide).toEqual(a.slide);
      expect(b.lines).toEqual(a.lines);
      expect(hasF5Fields(b.slide)).toBe(false);
    }
    expect(viaMemory.stats().resolverSize).toBeGreaterThan(0);
  });

  it('base inexistente = InheritanceError (missing); a rede que falha na base sai como o erro da rede', async () => {
    const { project, section } = vnFixture();
    const broken = clone(section);
    (broken.slides[1] as Slide).inherits = { from: 'cena.s99' };
    const src = resolvingSlideSource(memorySource(broken.slides), project);
    await expect(src.get('cena.s2')).rejects.toThrow(/inexistente ou não carregado: cena\.s99/);
    // base em outro pedaço com a rede caindo: o erro da rede (o aviso "sem internet" depende dele)
    const files = chunkedFiles(project, [section], 1);
    const dead = new Set(['/g/chapters/cena/main.0.json']);
    const src2 = createFetchSlideSource('/g/', project, {
      manifest: files.manifest,
      retryDelaysMs: [],
      fetch: (url) => (dead.has(url) ? Promise.reject(new TypeError('Failed to fetch')) : files.fetch(url)),
    });
    await expect(src2.get('cena.s2')).rejects.toThrow(/Failed to fetch/);
    dead.clear();
    expect(hasF5Fields(await src2.get('cena.s2'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Guarda da F5 (critério (f)) e InheritanceError na carga
// ---------------------------------------------------------------------------

describe('guarda da F5 e slide que não carrega', () => {
  it('(f) um player SEM a P01 (fonte que valida com o validador padrão) recusa o projeto com a mensagem da guarda', async () => {
    const { project, section } = vnFixture();
    // a fonte em memória "antiga": valida a seção com a guarda LIGADA, como o player de antes (cujo validador
    // tinha `refuse` por padrão; desde o fechamento da F5 o padrão é `accept` e a guarda é explícita)
    const oldSource: SlideSource = {
      get: (id) => {
        const s = assertValidSectionFile(clone(section), { f5: 'refuse' }).slides.find((x) => x.id === id);
        return s ? Promise.resolve(s) : Promise.reject(new Error(`slide ${id} ausente`));
      },
      prefetch: () => Promise.resolve(),
      table: () => Promise.reject(new Error('sem tabelas')),
    };
    const g = await makeGame({ project, slides: [], extra: { slides: oldSource } });
    games.push(g);
    const err = await g.game.start({ slide: 'cena.s2' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GameStartError);
    expect(String((err as Error).message)).toMatch(/ainda não resolve slides vinculados/);
    expect(g.game.view).toBeNull();
  });

  it('rede de segurança do jogo: fonte sem `resolved` que entrega um slide CRU com campos da F5 é recusada (nunca só os objetos próprios)', async () => {
    const { project, section } = vnFixture();
    const raw = memorySource(section.slides); // devolve o CRU, sem resolver
    const g = await makeGame({ project, slides: [], extra: { slides: raw } });
    games.push(g);
    const err = await g.game.start({ slide: 'cena.s2' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GameStartError);
    expect(String((err as Error).message)).toMatch(/campos da F5 que a fonte de slides não resolveu/);
    // o mesmo projeto pela fonte que resolve entra
    const ok = await makeGame({ project, slides: [], extra: { slides: resolvingSlideSource(raw, project) } });
    games.push(ok);
    await ok.game.start({ slide: 'cena.s2' });
    expect(ok.game.slide?.id).toBe('cena.s2');
    expect(ok.game.view?.get('cena.s1/2')).toBeDefined(); // o sprite herdado da base
  });

  it('InheritanceError na carga = slide que não carrega: aviso, o anterior continua jogável; no começo, GameStartError', async () => {
    const { project, section } = vnFixture();
    const broken = clone(section);
    (broken.slides[1] as Slide).inherits = { from: 'cena.s99' };
    const g = await vnGame(project, [broken], { chunkSlides: 12 });
    await g.game.start({ slide: 'cena.s1' });
    await g.game.goto('cena.s2');
    expect(g.game.slide?.id).toBe('cena.s1');
    expect(g.messages.join('\n')).toMatch(/Não foi possível carregar o próximo slide/);
    expect(g.game.errors().join('\n')).toMatch(/cena\.s2 não carregou: slide-base inexistente/);
    const g2 = await vnGame(project, [broken], { chunkSlides: 12 });
    await expect(g2.game.start({ slide: 'cena.s2' })).rejects.toBeInstanceOf(GameStartError);
  });
});

describe('pré-carga sobre o RESOLVIDO', () => {
  it('as imagens dos próximos slides vêm do resolvido: pose por sobrescrita (overrides.image) e retrato da vaga', async () => {
    const gen = genVnProject(31, { lines: 300, bases: 3, unlinked: 0 });
    const target = gen.slides.find(
      (s) => s.inherits && Object.values(s.overrides ?? {}).some((o) => o.image) && gen.order.indexOf(s.id) > 0,
    ) as Slide;
    expect(target).toBeDefined();
    const asset = Object.values(target.overrides ?? {}).find((o) => o.image)?.image?.asset;
    const seen = new Map<SlideId, Set<string>>();
    const g = await vnGame(gen.project, gen.sections, {
      extra: {
        preloadImages: (slide) => {
          expect(hasF5Fields(slide)).toBe(false);
          const set = seen.get(slide.id) ?? new Set<string>();
          for (const o of dfsObjects(slide)) if (o.kind === 'image') set.add(o.image.asset);
          seen.set(slide.id, set);
          return [];
        },
      },
    });
    const prev = gen.order[gen.order.indexOf(target.id) - 1] as SlideId;
    await g.game.start({ slide: prev });
    await until(g, () => seen.has(target.id), 2000);
    expect(seen.get(target.id)?.has(asset as string)).toBe(true);
    // tudo o que o resolvido mostra (retrato da vaga do layout pela expressão, sprites herdados) entra
    const r = await g.src.resolved(target.id);
    for (const o of dfsObjects(r.slide))
      if (o.kind === 'image') expect(seen.get(target.id)?.has(o.image.asset)).toBe(true);
    if (r.line?.portrait && r.layout?.id === 'fala') expect(seen.get(target.id)?.has(r.line.portrait)).toBe(true);
    expect(g.game.stats().source?.resolverSize).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// (a) palco montado = resolvido; (b) direto no meio = em sequência
// ---------------------------------------------------------------------------

describe('(a) cada slide montado no player = o resolvido (handles e DOM)', () => {
  it('fixture vn: todos os slides (ADV, passo, balão, NVL, chat), com a fala no evento de slide', async () => {
    const { project, section } = vnFixture();
    const byId = new Map(section.slides.map((s) => [s.id, s] as const));
    const g = await vnGame(project, [section], { chunkSlides: 3 });
    await g.game.start({ slide: 'cena.s1' });
    for (const s of section.slides) {
      if (g.game.slide?.id !== s.id) await g.game.goto(s.id);
      await settle(g, s.id);
      const want = independentResolve(project, byId, s.id);
      expect(actualStage(g), s.id).toEqual(expectedStage(want));
      const ev = g.events.filter((e): e is Extract<GameEvent, { type: 'slide' }> => e.type === 'slide').at(-1);
      expect(ev?.slide).toBe(s.id);
      const r = g.game.resolved;
      expect(r?.slide).toBe(g.game.slide);
      if (s.line) {
        expect(ev?.line?.text).toBe(s.line.runs.map((x) => x.text).join(''));
        expect(ev?.lines?.at(-1)).toEqual(ev?.line);
      } else expect(ev?.line).toBeUndefined();
    }
    // NVL acumula a página no evento (o histórico da P02 lê daqui); página nova recomeça
    const nvl = g.events.filter((e): e is Extract<GameEvent, { type: 'slide' }> => e.type === 'slide');
    expect(nvl.find((e) => e.slide === 'cena.s8')?.lines?.map((l) => l.slide)).toEqual(['cena.s7', 'cena.s8']);
    expect(nvl.find((e) => e.slide === 'cena.s9')?.lines?.map((l) => l.slide)).toEqual(['cena.s9']);
    expect(nvl.find((e) => e.slide === 'cena.s2')?.line?.name).toBe('Beto');
    expect(g.game.errors()).toEqual([]);
  });

  it('1.000 falas sintéticas (10 bases, NVL de 30, cópias desvinculadas): cada slide montado = o resolvido', async () => {
    const gen = genVnProject(20261016);
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: gen.order[0] as SlideId });
    for (const id of gen.order) {
      if (g.game.slide?.id !== id) await g.game.goto(id);
      expect(g.game.slide?.id).toBe(id);
      await settle(g, id);
      expect(actualStage(g), id).toEqual(expectedStage(independentResolve(gen.project, gen.byId, id)));
    }
    expect(g.game.errors()).toEqual([]);
    const st = g.src.stats();
    expect(st.resolverSize).toBeLessThanOrEqual(st.liveSlides);
  }, 240_000);
});

describe('(b) ir direto ao meio de uma sequência = chegar em sequência (50 slides sorteados)', () => {
  it('goto × vindo do anterior × carregar save × começar no slide (?slide=) dão o MESMO palco', async () => {
    const gen = genVnProject(99, { lines: 600, bases: 6 });
    const r = mulberry32(5);
    const picks = new Set<SlideId>();
    while (picks.size < 50) {
      const i = 1 + Math.floor(r() * (gen.order.length - 1));
      picks.add(gen.order[i] as SlideId);
    }
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: gen.order[0] as SlideId });
    for (const id of picks) {
      const want = expectedStage(independentResolve(gen.project, gen.byId, id));
      // direto
      await g.game.goto(id);
      await settle(g, id);
      const direct = actualStage(g);
      expect(direct, id).toEqual(want);
      // em sequência: do anterior da faixa, pelo toque (completa + `next`)
      const prev = gen.order[gen.order.indexOf(id) - 1] as SlideId;
      await g.game.goto(prev);
      await settle(g, prev);
      expect(g.game.advance()).toBe('advanced');
      await until(g, () => g.game.slide?.id === id && !g.game.stats().runningLists);
      await settle(g, id);
      expect(actualStage(g), `${id} em sequência`).toEqual(direct);
      // save no meio + carregar
      const save = await g.game.save('1');
      await g.game.start({ save });
      await settle(g, id);
      expect(actualStage(g), `${id} carregado`).toEqual(direct);
    }
    // começar direto no slide num jogo NOVO (o `?slide=` do player), para 10 deles
    for (const id of [...picks].slice(0, 10)) {
      const g2 = await vnGame(gen.project, gen.sections);
      await g2.game.start({ slide: id });
      await settle(g2, id);
      expect(actualStage(g2), `${id} ?slide=`).toEqual(expectedStage(independentResolve(gen.project, gen.byId, id)));
      g2.dispose();
      games.splice(games.indexOf(g2), 1);
    }
  }, 240_000);
});

// ---------------------------------------------------------------------------
// Mundo pela linhagem
// ---------------------------------------------------------------------------

describe('mundo num objeto HERDADO e na cópia desvinculada (linhagem)', () => {
  /** Família 0 do gerador com uma fala que muda o mundo no `onEnter` (objetos da BASE, por ID). */
  function worldProject(): { gen: VnGen; base: SlideId; actor: SlideId; sA: ObjectId; sB: ObjectId; label: ObjectId } {
    const gen = genVnProject(42, { lines: 200, bases: 2, unlinked: 3 });
    const base = gen.bases[0] as SlideId;
    const sA = `${base}/2` as ObjectId;
    const sB = `${base}/3` as ObjectId;
    const label = `${base}/6` as ObjectId;
    const actor = gen.slides.find((s) => s.inherits?.from === base && !s.layout && !gen.unlinked.includes(s.id))
      ?.id as SlideId;
    const onEnter: Action[] = [
      { do: 'hide', targets: [sB] },
      { do: 'setPos', target: sA, x: '777' },
      { do: 'setText', target: label, text: 'mundo' },
    ];
    const s = gen.byId.get(actor) as Slide;
    s.onEnter = onEnter;
    for (const sec of gen.sections) sec.slides = sec.slides.map((x) => (x.id === actor ? s : x));
    return { gen, base, actor, sA, sB, label };
  }

  const handleOf = (g: TestGame, id: ObjectId, lineage = false) => {
    const view = g.game.view;
    if (!view) return undefined;
    const h = view.get(id);
    if (h || !lineage) return h;
    return [...view.objects.values()].find((x) => x.object.aliases?.includes(id));
  };

  it('hide/setPos/setText num objeto herdado valem em toda a cadeia e na cópia desvinculada (e na cópia de cópia)', async () => {
    const { gen, base, actor, sA, sB, label } = worldProject();
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: actor });
    await settle(g, actor);
    expect(g.game.state.world.objects[sB]?.visible).toBe(false);
    // em TODA a família (irmãs, passos, NVL e chat herdam os mesmos IDs) e nas cópias pela linhagem
    const family = gen.order.filter((id) => {
      const chain: SlideId[] = [];
      for (let cur: SlideId | undefined = id; cur; cur = gen.byId.get(cur)?.inherits?.from) chain.push(cur);
      return chain.includes(base);
    });
    const copies = [...gen.unlinked, ...gen.copyOfCopy].filter((id) =>
      (gen.byId.get(id) as Slide).objects.some((o) => o.aliases?.includes(sA)),
    );
    expect(family.length).toBeGreaterThan(20);
    expect(copies.length).toBeGreaterThan(0);
    for (const id of [...family.slice(0, 40), ...copies]) {
      await g.game.goto(id);
      await settle(g, id);
      const lineage = copies.includes(id);
      const a = handleOf(g, sA, lineage);
      const b = handleOf(g, sB, lineage);
      if (b) expect(b.el.style.visibility, `${id} ${b.id}`).toBe('hidden');
      if (a) expect(a.el.style.left, `${id} ${a.id}`).toBe('777px');
      const t = handleOf(g, label, lineage);
      if (t) expect(t.el.textContent, `${id} ${t.id}`).toContain('mundo');
      expect(a ?? b, id).toBeDefined();
    }
  }, 120_000);

  it('a ação de mundo pelo ID do original que roda NO slide desvinculado atualiza a cópia na hora', async () => {
    const { gen, sA } = worldProject();
    const copyId = gen.unlinked.find((id) => (gen.byId.get(id) as Slide).objects.some((o) => o.aliases?.includes(sA)));
    expect(copyId).toBeDefined();
    const copy = gen.byId.get(copyId as SlideId) as Slide;
    copy.objects = copy.objects.map((o) =>
      o.aliases?.includes(sA) ? { ...o, on: { click: [{ do: 'hide', targets: [sA] }] }, ui: true } : o,
    );
    for (const sec of gen.sections) sec.slides = sec.slides.map((x) => (x.id === copy.id ? copy : x));
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: copy.id });
    await settle(g, copy.id);
    const h = [...(g.game.view?.objects.values() ?? [])].find((x) => x.object.aliases?.includes(sA));
    expect(h?.el.style.visibility).toBe('');
    g.game.input({ type: 'click', object: h?.id ?? null, t: g.sched.now() });
    await g.sched.advance(32);
    expect(g.game.state.world.objects[sA]?.visible).toBe(false);
    expect(h?.el.style.visibility).toBe('hidden');
  });

  it('save/carga no meio da sequência com o mundo mudado dão o mesmo palco', async () => {
    const { gen, actor, sA } = worldProject();
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: actor });
    await settle(g, actor);
    const later = gen.order
      .slice(gen.order.indexOf(actor) + 2)
      .find((id) => gen.byId.get(id)?.inherits?.from === gen.bases[0] && !gen.byId.get(id)?.layout) as SlideId;
    await g.game.goto(later);
    await settle(g, later);
    const before = actualStage(g);
    expect(before.find((o) => o.id === sA)?.left).toBe('777px');
    const save = await g.game.save('2');
    const g2 = await vnGame(gen.project, gen.sections);
    await g2.game.start({ save });
    await settle(g2, later);
    expect(actualStage(g2)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------
// Efeitos sintetizados do layout (máquina de escrever, `custom`, entradas, ▶)
// ---------------------------------------------------------------------------

describe('efeitos do layout são efeitos comuns: velocidade do jogador, 1º toque completa, pular, ▶ no fim', () => {
  const lineCompleteAt = async (g: TestGame, id: SlideId, maxMs = 5000): Promise<number> => {
    const t0 = g.sched.time;
    await until(g, () => g.events.some((e) => e.type === 'lineComplete' && e.slide === id), maxMs, 5);
    return g.sched.time - t0;
  };

  it('máquina de escrever (fade 250 ms, 25 ms por letra): fim do texto no tempo do formato; velocidade 2 = metade', async () => {
    const { project, section } = vnFixture();
    // "Oi, Beto!": fim = (letras − 1) × 25 + 250 ms (letras pela MESMA definição do runtime: `iterationUnits`)
    const letters = iterationUnits(
      [{ runs: [{ text: 'Oi, Beto!', font: 'x', size: 1, color: '#000000' }] }],
      'letter',
    ).length;
    const end = (letters - 1) * 25 + 250;
    const g = await vnGame(project, [section]);
    await g.game.start({ slide: 'cena.s1' });
    const t1 = await lineCompleteAt(g, 'cena.s1');
    expect(t1).toBeGreaterThanOrEqual(end - 5);
    expect(t1).toBeLessThanOrEqual(end + 25);
    const fast = clone(project);
    fast.player.typewriterSpeed = 2;
    const g2 = await vnGame(fast, [section]);
    await g2.game.start({ slide: 'cena.s1' });
    const t2 = await lineCompleteAt(g2, 'cena.s1');
    expect(t2).toBeGreaterThanOrEqual(end / 2 - 5);
    expect(t2).toBeLessThanOrEqual(end / 2 + 25);
  });

  it('1º toque completa a fala (lineComplete byTap) e o 2º avança; o ▶ aparece só no fim do texto', async () => {
    const { project, section } = vnFixture();
    const g = await vnGame(project, [section]);
    await g.game.start({ slide: 'cena.s1' });
    await g.sched.advance(32);
    const arrow = g.game.view?.get('layout:fala/6');
    expect(arrow?.el.style.visibility).toBe('hidden'); // antes do fim do texto
    g.game.tap();
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('cena.s1');
    expect(g.events.find((e) => e.type === 'lineComplete')).toMatchObject({ slide: 'cena.s1', byTap: true });
    expect(arrow?.el.style.visibility).toBe('');
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'cena.s2');
  });

  it('custom (Expandir por letra) e entradas (retrato depois de 250 ms, ▶ 100 ms depois do texto) seguem a velocidade e o pular', async () => {
    const gen = genVnProject(8, { lines: 200, bases: 5, nvlChain: 5, unlinked: 0 });
    const rpgBase = gen.bases.find((b) => gen.byId.get(b)?.layout === 'rpg') as SlideId;
    const sib = gen.slides.find((s) => s.inherits?.from === rpgBase && !s.layout && s.line?.speaker !== undefined);
    expect(sib).toBeDefined();
    const id = (sib as Slide).id;
    const resolved = independentResolve(gen.project, gen.byId, id);
    const effects = resolved.timeline?.main[0]?.effects ?? [];
    const box = resolved.objects.find((o) => o.id === 'layout:rpg/2');
    const letters = box?.kind === 'shape' && box.text ? iterationUnits(box.text.paragraphs, 'letter').length : 0;
    expect(letters).toBeGreaterThan(1);
    // fim do texto = (letras − 1) × 20 + 250 (duração natural do Expandir); ▶ entra 100 ms depois e dura 250
    const textEnd = (letters - 1) * 20 + 250;
    expect(effects.find((e) => e.target.object === 'layout:rpg/5')?.delay).toBe(textEnd + 100);
    expect(effects.find((e) => e.target.object === 'layout:rpg/4')?.delay).toBe(250);
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: id });
    const t = await lineCompleteAt(g, id, 20_000);
    expect(t).toBeGreaterThanOrEqual(textEnd + 100 + 250 - 20);
    expect(t).toBeLessThanOrEqual(textEnd + 100 + 250 + 40);
    // velocidade 4: um quarto
    const fast = clone(gen.project);
    fast.player.typewriterSpeed = 4;
    const g2 = await vnGame(fast, gen.sections);
    await g2.game.start({ slide: id });
    const t4 = await lineCompleteAt(g2, id, 20_000);
    expect(t4).toBeLessThanOrEqual((textEnd + 350) / 4 + 40);
    // pular (skip segurado): completa e avança sem esperar a máquina de escrever
    const g3 = await vnGame(gen.project, gen.sections);
    await g3.game.start({ slide: id });
    g3.game.input({ type: 'action', action: 'skip', down: true, t: g3.sched.now() });
    await until(g3, () => g3.game.slide?.id !== id, 2000);
    expect(g3.sched.time).toBeLessThan(textEnd);
  });
});

// ---------------------------------------------------------------------------
// Ganchos do player de VN (marco 1)
// ---------------------------------------------------------------------------

describe('ganchos do player de VN (marco 1 da P01)', () => {
  /** Capítulo sintético de 100 falas ADV/NVL, sem escolhas. */
  const hundred = (): VnGen => genVnProject(77, { lines: 100, bases: 2, nvlChain: 10, unlinked: 0 });

  it('canSkip com seenBefore: o pular para na 1ª fala NÃO lida (50 lidas → para na 51ª)', async () => {
    const gen = hundred();
    const seen = gen.order.slice(0, 50);
    const profile = { ...emptyPlayerProfile(gen.project.id), seen: [...seen] };
    const asked: { slide: SlideId; seenBefore: boolean }[] = [];
    const g = await vnGame(gen.project, gen.sections, {
      profile,
      extra: {
        canSkip: (slide, info) => {
          asked.push({ slide, seenBefore: info.seenBefore });
          return info.seenBefore;
        },
      },
    });
    await g.game.start({ slide: gen.order[0] as SlideId });
    g.game.input({ type: 'action', action: 'skip', down: true, t: g.sched.now() });
    await until(g, () => g.game.slide?.id === gen.order[50], 60_000, 20);
    // segurando mais: continua parado na 51ª
    await g.sched.advance(2000, 20);
    expect(g.game.slide?.id).toBe(gen.order[50]);
    expect(asked.filter((a) => a.slide === gen.order[50]).every((a) => !a.seenBefore)).toBe(true);
    // sem o gancho, o pular de antes (passa por tudo)
    const g2 = await vnGame(gen.project, gen.sections, { profile });
    await g2.game.start({ slide: gen.order[0] as SlideId });
    g2.game.input({ type: 'action', action: 'skip', down: true, t: g2.sched.now() });
    await until(g2, () => g2.game.slide?.id === gen.order[60], 60_000, 20);
  }, 120_000);

  it('canSkip nunca passa por escolha (parada de sempre, antes do gancho)', async () => {
    const { project, section } = vnFixture();
    const s3 = section.slides[2] as Slide;
    s3.objects = [
      {
        id: 'cena.s3/9',
        name: 'Opção',
        kind: 'shape',
        x: 10,
        y: 10,
        w: 100,
        h: 40,
        ui: true,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#FFFFFF' },
        on: { click: [{ do: 'next' }] },
      },
    ];
    s3.choices = { items: ['cena.s3/9'] };
    const g = await vnGame(project, [section], { extra: { canSkip: () => true } });
    await g.game.start({ slide: 'cena.s1' });
    g.game.input({ type: 'action', action: 'skip', down: true, t: g.sched.now() });
    await until(g, () => g.game.slide?.id === 'cena.s3', 5000);
    await g.sched.advance(1500, 20);
    expect(g.game.slide?.id).toBe('cena.s3');
  });

  it('lineComplete uma vez por entrada; advance: completa → avança; bloqueado na pausa e em escolha', async () => {
    const { project, section } = vnFixture();
    const g = await vnGame(project, [section]);
    await g.game.start({ slide: 'cena.s1' });
    expect(g.game.advance()).toBe('completed');
    await g.sched.advance(32);
    expect(g.events.filter((e) => e.type === 'lineComplete')).toHaveLength(1);
    await g.sched.advance(500);
    expect(g.events.filter((e) => e.type === 'lineComplete')).toHaveLength(1);
    g.game.pause();
    expect(g.game.advance()).toBe('blocked');
    g.game.resume();
    expect(g.game.advance()).toBe('advanced');
    await until(g, () => g.game.slide?.id === 'cena.s2');
    const lc = g.events.filter((e) => e.type === 'lineComplete');
    await until(g, () => g.events.filter((e) => e.type === 'lineComplete').length === lc.length + 1, 2000, 5);
    expect(g.events.filter((e) => e.type === 'lineComplete').at(-1)).toMatchObject({
      slide: 'cena.s2',
      byTap: false,
      line: { speaker: 'beto', name: 'Beto' },
    });
  });

  it('rollback ao instantâneo de ENTRADA: voltar 10 falas e avançar de novo dá o MESMO mundo', async () => {
    const gen = hundred();
    // cada fala mexe no mundo e numa variável no `onEnter` (o que "voltar" tem de desfazer)
    gen.project.variables = [{ name: 'lidas', type: 'number', initial: 0, scope: 'series' }];
    const base = gen.bases[0] as SlideId;
    for (const sec of gen.sections)
      for (const s of sec.slides)
        if (s.line && gen.order.indexOf(s.id) < 40)
          s.onEnter = [
            { do: 'setVar', name: 'lidas', op: 'add', value: '1' },
            { do: 'setPos', target: `${base}/2`, x: String(100 + gen.order.indexOf(s.id)) },
          ];
    const g = await vnGame(gen.project, gen.sections);
    await g.game.start({ slide: gen.order[0] as SlideId });
    const snaps: { id: SlideId; save: NonNullable<ReturnType<typeof g.game.snapshot>> }[] = [];
    const states: unknown[] = [];
    for (let i = 0; i < 25; i++) {
      await settle(g, g.game.slide?.id as SlideId);
      snaps.push({
        id: g.game.slide?.id as SlideId,
        save: g.game.snapshot() as NonNullable<ReturnType<typeof g.game.snapshot>>,
      });
      states.push(clone({ vars: g.game.state.vars, world: g.game.state.world, history: g.game.state.history }));
      const at = g.game.slide?.id;
      expect(g.game.advance()).toBe('advanced');
      await until(g, () => g.game.slide?.id !== at && !g.game.stats().runningLists);
    }
    const back = snaps[14] as (typeof snaps)[number];
    await g.game.rollback(back.save);
    expect(g.game.slide?.id).toBe(back.id);
    expect(clone({ vars: g.game.state.vars, world: g.game.state.world, history: g.game.state.history })).toEqual(
      states[14],
    );
    // avançar de novo: cada fala chega ao MESMO estado da 1ª passada
    for (let i = 15; i < 25; i++) {
      await settle(g, g.game.slide?.id as SlideId);
      const at = g.game.slide?.id;
      expect(g.game.advance()).toBe('advanced');
      await until(g, () => g.game.slide?.id !== at && !g.game.stats().runningLists);
      expect(g.game.slide?.id).toBe(snaps[i]?.id);
      expect(clone({ vars: g.game.state.vars, world: g.game.state.world, history: g.game.state.history })).toEqual(
        states[i],
      );
    }
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Arbitragem toque × arrasto vertical (swipe)
// ---------------------------------------------------------------------------

describe('arbitragem toque × arrasto vertical (swipe)', () => {
  const pointer = (host: HTMLElement, type: string, x: number, y: number): void => {
    const e = new (window as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent(type, {
      pointerId: 7,
      pointerType: 'touch',
      isPrimary: true,
      clientX: x,
      clientY: y,
      bubbles: true,
    });
    host.dispatchEvent(e);
  };

  it('arrasto vertical do dedo além do limiar = swipe (nunca clique); curto = toque; slide com hover por arrasto: nada', async () => {
    const { project, section } = vnFixture();
    const g = await vnGame(project, [section], { extra: { attachInput: true } });
    await g.game.start({ slide: 'cena.s2' });
    await settle(g, 'cena.s2');
    const host = g.stage.host;
    const clicks = (): number => g.events.filter((e) => e.type === 'slide').length;
    const before = clicks();
    pointer(host, 'pointerdown', 400, 100);
    pointer(host, 'pointermove', 402, 200);
    pointer(host, 'pointerup', 402, 260);
    await g.sched.advance(32);
    expect(g.events.filter((e) => e.type === 'swipe')).toEqual([
      { type: 'swipe', direction: 'down', distance: 160, slide: 'cena.s2' },
    ]);
    expect(clicks()).toBe(before);
    expect(g.game.slide?.id).toBe('cena.s2');
    // diagonal: não é swipe
    pointer(host, 'pointerdown', 100, 100);
    pointer(host, 'pointerup', 300, 200);
    await g.sched.advance(32);
    expect(g.events.filter((e) => e.type === 'swipe')).toHaveLength(1);
    // um slide com hover por arrasto (objeto com on.hover): o arrasto é do jogo
    const view = g.game.view;
    expect(view && hasDragHover(view)).toBe(false);
  });

  it('attachInput: onSwipe não sai num slide com hover por arrasto (nem vira clique)', () => {
    const host = document.createElement('div');
    host.style.width = '960px';
    host.style.height = '540px';
    document.body.appendChild(host);
    const stage = createStage(host, FIXTURE);
    const swipes: string[] = [];
    const sink: string[] = [];
    const slide: Slide = {
      id: 'cena.s1',
      hidden: false,
      background: { type: 'none' },
      objects: [
        {
          id: 'cena.s1/1',
          name: 'h',
          kind: 'hotspot',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          on: { hover: [{ do: 'next' }] },
        },
      ],
      advance: { onClick: false, tapAnywhere: true },
    };
    const view = renderSlide(stage.layer, slide, { project: FIXTURE, assets: ASSETS, mode: 'player' });
    expect(hasDragHover(view)).toBe(true);
    const plain = renderSlide(
      stage.layer,
      { ...slide, id: 'cena.s2', objects: [] },
      { project: FIXTURE, assets: ASSETS, mode: 'player' },
    );
    expect(hasDragHover(plain)).toBe(false);
    let current = view;
    const detach = attachInput(stage, {}, (e) => sink.push(e.type), {
      view: () => current,
      startZone: () => undefined,
      onSwipe: (d) => swipes.push(d),
      coarsePointer: () => false,
      touchCursor: false,
    });
    pointer(host, 'pointerdown', 10, 10);
    pointer(host, 'pointermove', 10, 150);
    pointer(host, 'pointerup', 10, 200);
    expect(swipes).toEqual([]);
    // o mesmo gesto num slide sem hover: swipe (para cima), e nunca clique
    current = plain;
    pointer(host, 'pointerdown', 500, 400);
    pointer(host, 'pointermove', 500, 300);
    pointer(host, 'pointerup', 500, 250);
    expect(swipes).toEqual(['up']);
    expect(sink.includes('click')).toBe(false);
    detach();
    view.dispose();
    plain.dispose();
    stage.destroy();
    host.remove();
  });

  // 2 dedos arrastando na vertical (pinça/rolagem) NUNCA viram swipe — em qualquer ordem de soltar (o `touchend`
  // sem pontos, os dois juntos, chega como o 1º soltando antes), ou com o 1º continuando sozinho depois que o 2º
  // saiu (o gesto devolvido); o mesmo arrasto com 1 dedo, depois, volta a ser swipe (a marca é do gesto)
  for (const order of ['1º dedo solta antes', '2º dedo solta antes', '2º sai e o 1º continua'] as const)
    it(`attachInput: 2 dedos na vertical (${order}) = nenhum swipe; 1 dedo depois = swipe`, () => {
      const host = document.createElement('div');
      host.style.width = '960px';
      host.style.height = '540px';
      document.body.appendChild(host);
      const stage = createStage(host, FIXTURE);
      const slide: Slide = {
        id: 'cena.s1',
        hidden: false,
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false, tapAnywhere: true },
      };
      const view = renderSlide(stage.layer, slide, { project: FIXTURE, assets: ASSETS, mode: 'player' });
      const swipes: string[] = [];
      const sink: string[] = [];
      const detach = attachInput(stage, {}, (e) => sink.push(e.type), {
        view: () => view,
        startZone: () => undefined,
        onSwipe: (d) => swipes.push(d),
        coarsePointer: () => false,
        touchCursor: false,
      });
      const ev = (type: string, id: number, x: number, y: number): void => {
        host.dispatchEvent(
          new (window as unknown as { PointerEvent: typeof PointerEvent }).PointerEvent(type, {
            pointerId: id,
            pointerType: 'touch',
            isPrimary: id === 1,
            clientX: x,
            clientY: y,
            bubbles: true,
          }),
        );
      };
      ev('pointerdown', 1, 400, 100);
      ev('pointerdown', 2, 500, 100);
      for (let i = 1; i <= 10; i++) {
        ev('pointermove', 1, 400, 100 + i * 15);
        ev('pointermove', 2, 500, 100 + i * 15);
      }
      if (order === '1º dedo solta antes') {
        ev('pointerup', 1, 400, 250);
        ev('pointerup', 2, 500, 250);
      } else if (order === '2º dedo solta antes') {
        ev('pointerup', 2, 500, 250);
        ev('pointerup', 1, 400, 250);
      } else {
        ev('pointerup', 2, 500, 250);
        for (let i = 1; i <= 10; i++) ev('pointermove', 1, 400, 250 + i * 15);
        ev('pointerup', 1, 400, 400);
      }
      expect(swipes).toEqual([]);
      expect(sink.includes('click')).toBe(false);
      // gesto novo, 1 dedo: swipe de novo (a marca de 2 dedos não ficou para trás)
      ev('pointerdown', 1, 400, 300);
      ev('pointermove', 1, 400, 200);
      ev('pointerup', 1, 400, 150);
      expect(swipes).toEqual(['up']);
      detach();
      view.dispose();
      stage.destroy();
      host.remove();
    });
});
