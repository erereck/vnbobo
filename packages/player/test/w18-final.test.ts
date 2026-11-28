// @vitest-environment happy-dom
/**
 * W18 — correção final do grupo player (o verificador do conserto: `local/.cache/w18/FIX.player-verify.json`, privado).
 * - Adoção dos capítulos baixados (REG-01) sem custo de rede à toa: sem `HEAD` dos tamanhos, cada arquivo de nome fixo
 *   UMA vez, nenhum pedido quando um pedaço mudou, e o tamanho do registro igual ao do download de antes.
 * - Capítulos mostra LOGO o estado do registro (com Remover) enquanto a conferência corre.
 * - O ❚❚ (e o menu rápido) também evitam o que o HUD do capítulo MOSTRA sem toque (o placar) — 2ª ordem.
 * Fixture `minimal` mexida por teste; Cache API em memória. Projeto SINTÉTICO.
 */
import type { BuildManifest, Chapter, Project, SectionFile, Slide } from '@vnbobo/format';
import { createMemoryBackend } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { hudContentRects } from '../src/controlspot.ts';
import {
  OFFLINE_CACHE,
  adoptUnchangedDownloads,
  type FetchLike,
  type OfflineContext,
  type OfflineRecord,
} from '../src/offline.ts';
import { createBuildAssetResolver } from '../src/assets.ts';
import { pauseSpot } from '../src/pausespot.ts';
import { quickSpot } from '../src/quickmenu.ts';
import {
  MemoryCaches,
  boot,
  click,
  defaultFiles,
  destroyApps,
  fakeFetch,
  until,
  type FakeFiles,
} from './support/boot.ts';

afterEach(() => destroyApps());

const happy = (): { setViewport?(v: object): void } | undefined =>
  (window as unknown as { happyDOM?: { setViewport?(v: object): void } }).happyDOM;
afterEach(() => happy()?.setViewport?.({ width: 1024, height: 768 }));

const btn = (root: HTMLElement, action: string): HTMLElement | null =>
  root.querySelector(`[data-nv-action="${action}"]`);
const status = (root: HTMLElement): string => root.querySelector('.nvp-offline-status')?.textContent ?? '';
const notice = (root: HTMLElement): string => root.querySelector('.nvp-offline-stale')?.textContent ?? '';
const gameBase = (): string => new URL('./game/', document.baseURI).href;
const tick = (ms = 30): Promise<void> => new Promise((r) => setTimeout(r, ms));
const rel = (u: string): string => u.replace(/^.*\/game\//, '');

const VA = '2026-10-20T00:00:00.000Z';
const VB = '2026-10-22T00:00:00.000Z';

/**
 * O jogo publicado como o `vnbobo build`: o pedaço com HASH no nome e servido com espaços (como o gzip, os bytes NO FIO
 * não são os do texto compacto), uma TABELA, o `fonts.css` com uma fonte de nome só desta suíte (o `offline.ts` lembra
 * os tamanhos já perguntados por `HEAD` no módulo) e a imagem com o tamanho de verdade no manifesto.
 */
function site(hash: string, builtAt: string, font: string): FakeFiles {
  const files = defaultFiles();
  const manifest = files['build.json'] as BuildManifest;
  const project = files['project.json'] as Project;
  const chunk = `chapters/demo/main.0.${hash}.json`;
  manifest.builtAt = builtAt;
  manifest.sections = { 'demo/main': [chunk] };
  files[chunk] = JSON.stringify(files['chapters/demo/main.0.json'] as SectionFile, null, 2);
  delete files['chapters/demo/main.0.json'];
  project.tables = [{ id: 'cartas', file: 'data/cartas.json' }] as Project['tables'];
  manifest.tables = { cartas: 'data/cartas.json' };
  files['data/cartas.json'] = [];
  files['fonts/fonts.css'] = `@font-face{font-family:X;src:url('${font}') format('woff2')}`;
  files[`fonts/${font}`] = 'WOFF2-final';
  delete files['fonts/x.woff2'];
  const img = manifest.images['b0bddbff73a4d537'];
  if (img) img.bytes = new TextEncoder().encode(files['media/b0bddbff73a4d537.webp'] as string).length;
  return files;
}

/** `fetch` que anota `MÉTODO arquivo` e não responde tamanho ao `HEAD` (o tamanho não fica lembrado no módulo). */
function recording(files: FakeFiles): { fetch: FetchLike; log: string[] } {
  const net = fakeFetch(files);
  const log: string[] = [];
  const fetch: FetchLike = (url, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    log.push(`${method} ${rel(url)}`);
    return method === 'HEAD' ? Promise.resolve(new Response(null, { status: 405 })) : net(url, init);
  };
  return { fetch, log };
}

function ctxOf(files: FakeFiles, caches: MemoryCaches, fetch: FetchLike): OfflineContext {
  const manifest = files['build.json'] as BuildManifest;
  return {
    project: files['project.json'] as Project,
    manifest,
    gameBase: gameBase(),
    resolver: createBuildAssetResolver(manifest, gameBase()),
    env: { caches, fetch },
  };
}

async function record(caches: MemoryCaches): Promise<OfflineRecord | null> {
  const c = await caches.open(OFFLINE_CACHE);
  const key = caches.keys(OFFLINE_CACHE)[0];
  return key ? ((await (await c.match(key))?.json()) as OfflineRecord) : null;
}

/** Capítulos › Baixar › confirmar › "Baixado" pelo app (a versão A). */
async function downloadA(caches: MemoryCaches, files: FakeFiles): Promise<void> {
  const { fetch } = recording(files);
  const { app, root } = await boot('', { files, backend: createMemoryBackend(), deps: { offline: { caches, fetch } } });
  await until(() => app.hooks.screen?.() === 'title');
  click(root, 'chapters');
  await until(() => btn(root, 'offline-download-demo') !== null);
  click(root, 'offline-download-demo');
  await until(() => btn(root, 'offline-confirm-demo') !== null || status(root).startsWith('Baixado'));
  if (btn(root, 'offline-confirm-demo')) click(root, 'offline-confirm-demo');
  await until(() => status(root).startsWith('Baixado'), 5000);
  destroyApps();
}

// ---------------------------------------------------------------------------------------------------------------------
// REG-01 (correção final) — a adoção sem custo de rede à toa
// ---------------------------------------------------------------------------------------------------------------------

describe('REG-01 (correção final) — a conferência dos capítulos baixados na 1ª visita à versão nova', () => {
  it('republicação sem mudança: sem HEAD, cada arquivo de nome fixo UMA vez, nada de mídia/pedaço/fonte, o mesmo tamanho', async () => {
    const caches = new MemoryCaches();
    const font = 'w18f-a.woff2';
    await downloadA(caches, site('aaaaaaaa', VA, font));
    const before = await record(caches);
    expect(before?.builtAt).toBe(VA);
    // o registro do download soma TODOS os arquivos (antes, `bytes += await …` com 4 em paralelo perdia somas: 86 B
    // de 7 arquivos aqui)
    const a = site('aaaaaaaa', VA, font);
    const size = (k: string): number => {
      const body = a[k];
      return new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)).length;
    };
    expect(before?.bytes).toBe((before?.urls ?? []).reduce((sum, u) => sum + size(rel(u)), 0));
    const b = site('aaaaaaaa', VB, font); // só o `builtAt` mudou
    const net = recording(b);
    const adopted = await adoptUnchangedDownloads(ctxOf(b, caches, net.fetch));
    expect(adopted).toEqual(['demo']);
    const after = await record(caches);
    expect(after?.builtAt).toBe(VB);
    // antes: um HEAD por arquivo sem tamanho (a fonte; 128 no SUB) e as tabelas/o fonts.css duas vezes
    expect(net.log.filter((l) => l.startsWith('HEAD '))).toEqual([]);
    const gets = net.log.map((l) => l.replace(/^GET /, ''));
    expect(gets.filter((g) => g === 'data/cartas.json')).toHaveLength(1);
    expect(gets.filter((g) => g === 'fonts/fonts.css')).toHaveLength(1);
    expect(new Set(gets).size).toBe(gets.length);
    expect(gets.filter((g) => /^(media|chapters)\//.test(g) || g === `fonts/${font}`)).toEqual([]);
    // antes: o pedaço contava o texto compacto (o "Baixado (51,4 MB)" virava "(57,1 MB)" em silêncio)
    expect(after?.bytes).toBe(before?.bytes);
  });

  it('um pedaço mudou: NENHUM pedido de rede (a conferência só olha o cache) e o registro fica como estava', async () => {
    const caches = new MemoryCaches();
    const font = 'w18f-b.woff2';
    await downloadA(caches, site('aaaaaaaa', VA, font));
    const b = site('bbbbbbbb', VB, font);
    const net = recording(b);
    expect(await adoptUnchangedDownloads(ctxOf(b, caches, net.fetch))).toEqual([]);
    expect(net.log).toEqual([]); // antes: as tabelas, o fonts.css e o HEAD da fonte, para no fim não adotar
    expect((await record(caches))?.builtAt).toBe(VA);
  });

  it('Capítulos mostra LOGO o registro (com Remover) enquanto a conferência corre; depois, "Baixado"', async () => {
    const caches = new MemoryCaches();
    const font = 'w18f-c.woff2';
    await downloadA(caches, site('aaaaaaaa', VA, font));
    const b = site('aaaaaaaa', VB, font);
    // a internet lenta: a tabela da conferência só chega quando o teste mandar
    const net = recording(b);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fetch: FetchLike = (u, i) =>
      u.endsWith('data/cartas.json') ? gate.then(() => net.fetch(u, i)) : net.fetch(u, i);
    const { app, root } = await boot('', {
      files: b,
      backend: createMemoryBackend(),
      deps: { offline: { caches, fetch } },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'chapters');
    // antes: "Jogar sem internet: …" sem botão nenhum até a conferência terminar (18 s no SUB em Slow 3G)
    await until(() => status(root).startsWith('Baixado'));
    expect(status(root)).toMatch(/conferindo/);
    expect(btn(root, 'offline-remove-demo')).not.toBeNull();
    expect(btn(root, 'offline-download-demo')).toBeNull(); // nada de "versão nova" antes de a conferência dizer
    release();
    await until(() => status(root).startsWith('Baixado para jogar sem internet'));
    expect(btn(root, 'offline-remove-demo')).not.toBeNull();
    click(root, 'back');
    await until(() => app.hooks.screen?.() === 'title');
    await tick(50);
    expect(notice(root)).toBe('');
  });

  it('Remover tocado durante a conferência: o capítulo sai mesmo (a conferência não o regrava)', async () => {
    const caches = new MemoryCaches();
    const font = 'w18f-d.woff2';
    await downloadA(caches, site('aaaaaaaa', VA, font));
    const b = site('aaaaaaaa', VB, font);
    const net = recording(b);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fetch: FetchLike = (u, i) =>
      u.endsWith('data/cartas.json') ? gate.then(() => net.fetch(u, i)) : net.fetch(u, i);
    const { app, root } = await boot('', {
      files: b,
      backend: createMemoryBackend(),
      deps: { offline: { caches, fetch } },
    });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'chapters');
    await until(() => btn(root, 'offline-remove-demo') !== null);
    click(root, 'offline-remove-demo');
    await tick(30);
    expect(status(root)).toBe('Removendo…');
    release();
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(status(root)).toMatch(/^Jogar sem internet:/);
    expect(await record(caches)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-03 (correção final) — o ❚❚ fora do placar do HUD
// ---------------------------------------------------------------------------------------------------------------------

const MOCHILA = { x: 798, y: 12, w: 146, h: 66 };
const PLACAR = { x: 12, y: 12, w: 180, h: 50 };

/** O HUD do capítulo com a Mochila (toque) no canto de cima à direita e o PLACAR (só texto) no da esquerda. */
function hudFiles(): FakeFiles {
  const files = defaultFiles();
  const section = files['chapters/demo/main.0.json'] as SectionFile;
  const project = files['project.json'] as Project;
  const hud: Slide = {
    id: 'demo.s300',
    hidden: true,
    kind: 'system',
    background: { type: 'solid', color: '#000000' },
    advance: { onClick: false },
    objects: [
      {
        id: 'demo.s300/1',
        name: 'Mochila',
        kind: 'shape',
        ...MOCHILA,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#336699' },
        on: { click: [{ do: 'message', text: 'mochila' }] },
      },
      {
        id: 'demo.s300/2',
        name: 'Placar',
        kind: 'shape',
        ...PLACAR,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#101010' },
        text: {
          insets: { l: 4, t: 4, r: 4, b: 4 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [{ runs: [{ text: '0 pts', font: 'Nunito', size: 20, color: '#FFFFFF' }] }],
        },
      },
    ] as Slide['objects'],
  };
  (section.slides as Slide[]).push(hud);
  const ch = project.chapters[0] as Chapter;
  const sec = ch.sections[0] as Chapter['sections'][number];
  sec.slides.push(hud.id);
  sec.hidden = [...(sec.hidden ?? []), hud.id];
  ch.hud = { slide: hud.id };
  return files;
}

const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

describe('celular-03 (correção final) — o ❚❚ e o menu rápido também evitam o que o HUD MOSTRA', () => {
  it('640×360 sem faixa, fala com caixa: o ❚❚ não fica sobre o placar, a Mochila nem a caixa de fala', async () => {
    const { app } = await boot('', { files: hudFiles() });
    happy()?.setViewport?.({ width: 640, height: 360 });
    window.dispatchEvent(new Event('resize'));
    await until(() => app.hooks.screen?.() === 'title');
    await app.hooks.goto('demo.s257');
    await until(() => app.hooks.slide() === 'demo.s257');
    await until(() => app.hooks.game?.()?.hudView !== null);
    window.dispatchEvent(new Event('resize'));
    const spot = app.hooks.pauseSpot?.();
    expect(spot?.onStage).toBe(true);
    // antes: 'tl', por cima do "0 pts" (só os botões do HUD contavam); só com o HUD, iria para 'bl' (sobre a caixa)
    expect(overlap(spot?.stageRect ?? PLACAR, PLACAR)).toBe(0);
    expect(overlap(spot?.stageRect ?? MOCHILA, MOCHILA)).toBe(0);
    expect(spot?.blocked).toBe(0);
    expect(spot?.covered).toBe(0);
    expect(spot?.corner).toBe('mr');
  });

  it('`hudContentRects`: o que desenha e está visível conta; área de toque invisível, forma vazia e oculto não', () => {
    const el = (shown: boolean): HTMLElement => {
      const e = document.createElement('div');
      if (!shown) e.style.display = 'none';
      return e;
    };
    const R = { x: 1, y: 2, w: 30, h: 40 };
    const obj = (o: object, shown = true) => ({ object: o, el: el(shown), baseBounds: () => ({ ...R }) });
    const view = {
      slide: {},
      objects: new Map<string, unknown>([
        [
          't',
          obj({ id: 't', kind: 'shape', fill: { type: 'none' }, text: { paragraphs: [{ runs: [{ text: '3/3' }] }] } }),
        ],
        ['f', obj({ id: 'f', kind: 'shape', fill: { type: 'solid', color: '#ff0000' } })],
        ['i', obj({ id: 'i', kind: 'image' })],
        ['e', obj({ id: 'e', kind: 'shape', fill: { type: 'none' } })],
        ['h', obj({ id: 'h', kind: 'hotspot' })],
        ['g', obj({ id: 'g', kind: 'group', children: [] })],
        ['x', obj({ id: 'x', kind: 'image' }, false)],
      ]),
    } as unknown as Parameters<typeof hudContentRects>[0];
    expect(hudContentRects(view)).toHaveLength(3);
    expect(hudContentRects(null)).toEqual([]);
  });

  it('`pauseSpot`/`quickSpot` com 2ª ordem: livre de tudo vence; sem ele, livre de toque e o que tapa menos', () => {
    const g = { viewportW: 640, viewportH: 360, scale: 640 / 960, offsetX: 0, offsetY: 0, size: 44, margin: 6 };
    // sem `soft`: a regra de sempre
    expect(pauseSpot(g, [MOCHILA]).corner).toBe('tl');
    // o placar (2ª ordem) no canto de cima à esquerda: o próximo livre de tudo
    const s = pauseSpot(g, [MOCHILA], undefined, [PLACAR]);
    expect(s).toMatchObject({ corner: 'bl', blocked: 0, covered: 0 });
    // tudo coberto pela 2ª ordem: o livre de toque que tapa MENOS (nunca um alvo de toque)
    const everywhere = [
      { x: 0, y: 0, w: 960, h: 80 },
      { x: 0, y: 460, w: 960, h: 80 },
      { x: 0, y: 200, w: 120, h: 140 },
      { x: 840, y: 200, w: 120, h: 140 },
    ];
    const t = pauseSpot(g, [MOCHILA], undefined, everywhere);
    expect(t.blocked).toBe(0);
    expect(t.covered).toBeGreaterThan(0);
    // o menu rápido: junto do ❚❚ se não tapar o placar
    const pause = pauseSpot(g, [], undefined, []); // 'tr'
    const q = quickSpot(g, [], pause, [{ x: 860, y: 80, w: 100, h: 60 }]);
    expect(q.covered).toBe(0);
    expect(overlap(q.stageRect, { x: 860, y: 80, w: 100, h: 60 })).toBe(0);
  });
});
