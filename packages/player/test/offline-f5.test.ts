// @vitest-environment happy-dom
/**
 * F5 (P02) — "Baixar capítulo" sobre a FAMÍLIA RESOLVIDA (`offline.ts#planChapter`): os pedaços publicados têm os
 * slides CRUS, então o capítulo baixado precisa também do pedaço da BASE que mora noutro capítulo (em laço: a base da
 * base), das imagens que só existem no resolvido (objeto herdado, sobrescrita de imagem, retrato da vaga, objeto do
 * layout) e dos retratos das falas. Projeto SINTÉTICO de 2 capítulos com assets únicos para cada caso; depois do
 * download o capítulo joga "sem rede" (o `fetch` só responde do cache) até o fim, e toda imagem do palco estava no
 * cache. A fixture `vn` (1 capítulo) também.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { AssetEntry, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import type { Game } from '@vnbobo/runtime';
import {
  DATA_CACHE,
  MEDIA_CACHE,
  downloadChapter,
  planChapter,
  slideChunkFiles,
  type OfflineContext,
} from '../src/offline.ts';
import { createBuildAssetResolver } from '../src/assets.ts';
import { MemoryCaches, boot, destroyApps, fakeFetch, until, type FakeFiles } from './support/boot.ts';
import { filesFor, manifestFor, vnFiles, vnProject, vnSection } from './support/vn.ts';

afterEach(() => destroyApps());

const IMG = {
  base: 'aaaaaaaaaaaa0001',
  pose: 'aaaaaaaaaaaa0002',
  ana: 'aaaaaaaaaaaa0003',
  anaFeliz: 'aaaaaaaaaaaa0004',
  beto: 'aaaaaaaaaaaa0005',
  deco: 'aaaaaaaaaaaa0006',
  baseOfBase: 'aaaaaaaaaaaa0007',
};

const asset = (id: string): AssetEntry =>
  ({
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 100,
    w: 4,
    h: 4,
    hasAlpha: false,
    originalName: `${id}.png`,
    origin: [],
  }) as unknown as AssetEntry;

const img = (id: string, asset: string, x = 100): SceneObject =>
  ({ id, name: id, kind: 'image', x, y: 80, w: 200, h: 300, image: { asset } }) as SceneObject;

const tap = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

/** Capítulo `a` (a base e a base da base) e capítulo `b`, cujas falas herdam da base do `a`. */
function family(): { project: Project; files: FakeFiles } {
  const project = vnProject();
  project.id = 'familia';
  project.start = 'a.s1';
  for (const id of Object.values(IMG)) project.assets[id] = asset(id);
  const ana = project.characters.find((c) => c.id === 'ana');
  const beto = project.characters.find((c) => c.id === 'beto');
  if (!ana || !beto) throw new Error('fixture');
  ana.icon = IMG.ana;
  ana.sprites = { feliz: IMG.anaFeliz };
  beto.icon = IMG.beto;
  delete beto.sprites;
  // um objeto de decoração no layout `fala` (asset só dele)
  const fala = project.layouts?.find((l) => l.id === 'fala');
  fala?.objects?.push(img('layout:fala/90', IMG.deco, 900) as never);
  const a: Slide[] = [
    {
      id: 'a.s0',
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: '#202020' },
      objects: [img('a.s0/2', IMG.baseOfBase, 600)],
      advance: tap,
    } as unknown as Slide,
    {
      id: 'a.s1',
      hidden: false,
      kind: 'dialogue',
      background: { type: 'none' },
      inherits: { from: 'a.s0' },
      layout: 'fala',
      objects: [img('a.s1/2', IMG.base)],
      advance: tap,
      line: { speaker: 'ana', runs: [{ text: 'Base.' }] },
    } as unknown as Slide,
  ];
  const b: Slide[] = [
    {
      id: 'b.s1',
      hidden: false,
      kind: 'dialogue',
      background: { type: 'none' },
      inherits: { from: 'a.s1' },
      objects: [],
      overrides: { 'a.s1/2': { image: { asset: IMG.pose } } },
      advance: tap,
      line: { speaker: 'ana', expression: 'feliz', runs: [{ text: 'Herdei de outro capítulo.' }] },
    } as unknown as Slide,
    {
      id: 'b.s2',
      hidden: false,
      kind: 'dialogue',
      background: { type: 'none' },
      inherits: { from: 'a.s1' },
      objects: [],
      advance: tap,
      line: { speaker: 'beto', runs: [{ text: 'Eu também.' }] },
    } as unknown as Slide,
  ];
  project.chapters = [
    {
      id: 'a',
      title: 'A',
      start: 'a.s0',
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'A', file: 'chapters/a/main.json', slides: a.map((s) => s.id) }],
    },
    {
      id: 'b',
      title: 'B',
      start: 'b.s1',
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'B', file: 'chapters/b/main.json', slides: b.map((s) => s.id) }],
    },
  ] as Project['chapters'];
  const sec = (chapter: string, slides: Slide[]): SectionFile =>
    ({ format: 'novelo/1', chapter, section: 'main', slides }) as unknown as SectionFile;
  return {
    project,
    files: filesFor(project, { 'chapters/a/main.json': sec('a', a), 'chapters/b/main.json': sec('b', b) }),
  };
}

const rel = (u: string): string => u.replace(/^.*\/game\//, '');

function ctxFor(
  project: Project,
  files: FakeFiles,
  caches: MemoryCaches,
  net: ReturnType<typeof fakeFetch>,
): OfflineContext {
  const manifest = files['build.json'] as ReturnType<typeof manifestFor>;
  const gameBase = 'http://x/game/';
  return {
    project,
    manifest,
    gameBase,
    resolver: createBuildAssetResolver(manifest, gameBase),
    env: { caches, fetch: net },
  };
}

describe('baixar capítulo com slides vinculados (F5)', () => {
  it('o plano leva o pedaço da base de OUTRO capítulo e as imagens do resolvido (herdada, pose, retrato, layout)', async () => {
    const { project, files } = family();
    const net = fakeFetch(files);
    const ctx = ctxFor(project, files, new MemoryCaches(), net);
    const plan = await planChapter(ctx, 'b', (f) => net(`http://x/game/${f}`).then((r) => r.json()));
    const got = plan.files.map((f) => rel(f.url)).sort();
    // o pedaço do próprio capítulo E o da base (capítulo `a`)
    expect(got).toContain('chapters/b/main.0.json');
    expect(got).toContain('chapters/a/main.0.json');
    // imagens que só existem no RESOLVIDO
    expect(got).toContain(`media/${IMG.base}.png`); // objeto herdado da base
    expect(got).toContain(`media/${IMG.baseOfBase}.png`); // herdado da base da base
    expect(got).toContain(`media/${IMG.pose}.png`); // sobrescrita de imagem
    expect(got).toContain(`media/${IMG.anaFeliz}.png`); // retrato da vaga pela expressão
    expect(got).toContain(`media/${IMG.beto}.png`); // retrato do outro personagem
    expect(got).toContain(`media/${IMG.deco}.png`); // objeto do layout
    // a imagem da base que o capítulo `b` NÃO mostra (sobrescrita na b.s1, mas a b.s2 mostra a da base): conta
    expect(plan.chunks).toBe(2);
    // o mapa de pedaços (a mesma conta do runtime)
    expect(slideChunkFiles(project, ctx.manifest).get('a.s1')).toBe('chapters/a/main.0.json');
  });

  it('baixado o capítulo `b`, ele joga SEM REDE do começo ao fim (toda imagem do palco estava no cache)', async () => {
    const { project, files } = family();
    const caches = new MemoryCaches();
    const net = fakeFetch(files);
    const ctx = ctxFor(project, files, caches, net);
    const plan = await planChapter(ctx, 'b', (f) => net(`http://x/game/${f}`).then((r) => r.json()));
    await downloadChapter(ctx, plan);
    const cached = new Set([...caches.keys(MEDIA_CACHE), ...caches.keys(DATA_CACHE)].map(rel));
    // "sem rede": o `fetch` do jogo só responde o que está no cache
    const offlineFiles: FakeFiles = {};
    for (const k of cached) offlineFiles[k] = files[k];
    const { app, root, fetch } = await boot('?slide=b.s1', { files: offlineFiles });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'b.s1');
    const images = new Set<string>();
    const collect = (): void => {
      for (const el of root.querySelectorAll('.nvp-host img, .nvp-host image'))
        images.add(rel(el.getAttribute('src') ?? el.getAttribute('href') ?? ''));
      for (const el of root.querySelectorAll<HTMLElement>('.nvp-host [style*="url("]')) {
        const m = /url\(["']?([^"')]+)/.exec(el.style.backgroundImage);
        if (m) images.add(rel(m[1] as string));
      }
    };
    collect();
    g.advance();
    g.advance();
    await until(() => app.hooks.slide() === 'b.s2');
    collect();
    expect(app.hooks.errors().filter((e) => /não carregou|HTTP|fetch/i.test(e))).toEqual([]);
    const missing = [...images].filter((u) => u && !cached.has(u));
    expect(missing).toEqual([]);
    expect(images.size).toBeGreaterThan(0);
    // nenhum pedido falhou (o `fetch` falso responde 404 ao que não está no cache)
    expect(fetch.calls.filter((c) => !cached.has(c) && c.endsWith('.json'))).toEqual([]);
  });

  it('a fixture `vn` (1 capítulo, layouts e personagens): o plano tem os retratos e os objetos dos layouts', async () => {
    const files = vnFiles();
    const project = vnProject();
    const net = fakeFetch(files);
    const ctx = ctxFor(project, files, new MemoryCaches(), net);
    const plan = await planChapter(ctx, 'cena', (f) => net(`http://x/game/${f}`).then((r) => r.json()));
    const got = plan.files.map((f) => rel(f.url));
    expect(got).toContain('chapters/cena/main.0.json');
    expect(got).toContain('media/b0bddbff73a4d537.png');
    expect(vnSection().slides.length).toBe(12);
  });
});
