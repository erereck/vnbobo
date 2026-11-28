// @vitest-environment node
/**
 * R1 (F7) — SEM REGRESSÃO nos 3 jogos (critério (b) do PLANO_F7 R1): os sites construídos de verdade
 * (`local/dist/<jogo>`, privado — pulado sem eles) jogados no Edge (Android emulado) com o player de HOJE e com o
 * player COM os ganchos da R1 (`e2e-f7-hooks.ts`), na mesma semente: sem troca de versão, a fonte versionada e o
 * resolvedor que troca de versão têm de se comportar EXATAMENTE como os de antes — o mesmo passeio, o mesmo estado, os
 * mesmos slides e imagens, 0 erro a mais, 0 releitura do `build.json`. Por jogo: um passeio por TOQUES desde o "Novo
 * jogo" (as 30 primeiras ENTRADAS de slide, com o estado em cada uma — não o slide antes de cada toque, que depende do
 * tempo) e uma amostra de slides PARADOS (`Game.still`: os primeiros 40 de cada capítulo e 1 a cada 10 do resto) — sem
 * relógio no meio, o que se compara não depende do tempo (a 1ª versão deste teste amostrava 250 ms depois de um `goto`
 * e pegava avanço automático/transição pela metade: diferença de TEMPO, não de dado). A comparação de TODOS os slides
 * e imagens, sem navegador, está em `version-real.test.ts`.
 * Os avisos "mídia não tocou … interrupted by a call to pause()" (o `play()` do vídeo cortado pela troca seguinte, uma
 * corrida do navegador) são contados à parte e não entram na comparação.
 * Longo (minutos): só com `VNBOBO_E2E_REAL=1`. Só IDs e números no relatório.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  watchPage,
} from './support/edge.ts';
import { buildHookedPlayer } from './e2e-f7-hooks.ts';
import { serveVersions, type VersionServer } from './e2e-f7-site.ts';

const GAMES = (process.env['VNBOBO_E2E_GAMES']?.split(',') ?? ['salve', 'jantar', 'subteste']) as readonly string[];
const gameDir = (g: string): string => join(REPO_ROOT, 'local', 'dist', g, 'game');
const ENABLED = process.env['VNBOBO_E2E_REAL'] === '1' && GAMES.some((g) => existsSync(join(gameDir(g), 'build.json')));

let browser: Browser | null = null;
let plainDir = '';
let hooked: Awaited<ReturnType<typeof buildHookedPlayer>> | null = null;
const servers: VersionServer[] = [];
/** Corrida do navegador (`play()` cortado por `pause()` na troca seguinte): contada, fora da comparação. */
const MEDIA_RACE = /^warn: mídia não tocou .*interrupted by a call to pause\(\)/;
/** Entradas de slide comparadas no passeio por toques (e o teto de toques para chegar a elas). */
const WALK_SLIDES = 30;
const WALK_TAPS = 90;
/** Toques seguidos sem slide novo = parado (tela de nome, minigame): o passeio termina ali (nos dois players). */
const WALK_IDLE_TAPS = 8;
/** Onde cada passeio parou (relatório). */
const walkStops: string[] = [];

beforeAll(async () => {
  if (!ENABLED) return;
  browser = await launchEdge();
  if (!browser) return;
  plainDir = await buildPlayerOnce();
  hooked = await buildHookedPlayer();
}, 600_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  hooked?.dispose();
}, 180_000);

/** Amostra: os primeiros 40 slides de cada capítulo e 1 a cada 10 do resto (cada um começado sozinho). */
function sample(project: Project): string[] {
  const out: string[] = [];
  for (const ch of project.chapters) {
    const ids = ch.sections.flatMap((s) => s.slides);
    ids.forEach((id, i) => {
      if (i < 40 || i % 10 === 0) out.push(id);
    });
  }
  return out;
}

interface Visit {
  slide: string | null;
  images: string[];
  error: string | null;
}

interface Run {
  visits: Visit[];
  walk: string[];
  walked: string | null;
  errors: string[];
  pageErrors: string[];
  consoleErrors: string[];
  buildReads: number;
  ms: number;
}

async function play(playerDir: string, game: string, ids: readonly string[]): Promise<Run> {
  const srv = await serveVersions(playerDir, gameDir(game));
  servers.push(srv);
  const ctx = await androidContext(browser as Browser);
  const page: Page = await ctx.newPage();
  const log = watchPage(page);
  const t0 = Date.now();
  await page.goto(`${srv.url}?seed=r1-regressao`);
  await waitReady(page);
  // passeio por toques desde o "Novo jogo". O que se compara são as ENTRADAS de slide (eventos `slide` do jogo, com
  // o estado naquele instante) até `WALK_SLIDES` entradas — não o slide antes de cada toque: se um toque só completa a
  // fala ou já avança depende da carga da máquina (a 1ª versão, com 30 toques fixos, saía deslocada em 1 entrada,
  // cada rodada num sentido — verificação da R1)
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitScreen(page, 'title');
  await page.evaluate(() => {
    const w = window as unknown as { __r1walk: { slide: string; state: string }[] };
    w.__r1walk = [];
    const g = window.__vnbobo?.game?.();
    g?.on((e) => {
      if (e.type !== 'slide') return;
      const st = g.state;
      w.__r1walk.push({ slide: e.slide, state: JSON.stringify({ vars: st.vars, history: st.history }) });
    });
  });
  await tapSelector(page, '[data-nv-action="new-game"]');
  await page.waitForFunction(() => window.__vnbobo?.slide() !== null, undefined, { timeout: 20_000 });
  const entries = (): Promise<{ slide: string; state: string }[]> =>
    page.evaluate(() => (window as unknown as { __r1walk: { slide: string; state: string }[] }).__r1walk);
  let idle = 0;
  let stop = 'entradas';
  for (let taps = 0; ; taps++) {
    const before = (await entries()).length;
    if (before >= WALK_SLIDES) break;
    if (taps >= WALK_TAPS || idle >= WALK_IDLE_TAPS) {
      stop =
        idle >= WALK_IDLE_TAPS ? `parado em ${await page.evaluate(() => window.__vnbobo?.slide() ?? '-')}` : 'toques';
      break;
    }
    // o alvo vem da DEFINIÇÃO do slide (não do tempo): slide que avança no toque (fala, clique em qualquer lugar) =
    // lugar livre; senão (menu, botões) = os objetos com clique, um por toque sem slide novo, na ordem do slide
    const p = await page.evaluate((k) => {
      const n = window.__vnbobo;
      const slide = n?.game?.()?.view?.slide;
      const free = n?.freePoint?.() ?? null;
      if (!slide) return free;
      const clickable = slide.objects.filter((o) => o.on?.click?.length).map((o) => o.id);
      if (slide.advance.tapAnywhere === true || slide.advance.onClick || clickable.length === 0) return free;
      const target = clickable[k % clickable.length] as string;
      return n?.objectPoint?.(target) ?? free;
    }, idle);
    if (!p) {
      stop = 'sem ponto de toque';
      break;
    }
    await page.touchscreen.tap(p.x, p.y);
    const moved = await page
      .waitForFunction((b) => (window as unknown as { __r1walk: unknown[] }).__r1walk.length > b, before, {
        timeout: 3000,
        polling: 50,
      })
      .then(
        () => true,
        () => false,
      );
    idle = moved ? 0 : idle + 1;
  }
  const all = (await entries()).slice(0, WALK_SLIDES);
  walkStops.push(`${game}: ${all.length} entradas (${stop})`);
  const walk = all.map((e) => e.slide);
  // o estado na ÚLTIMA entrada comparada (o mesmo nos dois players)
  const walked = all.at(-1)?.state ?? null;
  // amostra: cada slide PARADO (`Game.still`, sem transição nem relógio — o mesmo caminho da fidelidade) pela fonte e
  // pelo resolvedor de cada player: o slide montado e as URLs das imagens não dependem de tempo
  const visits: Visit[] = [];
  for (const id of ids) {
    visits.push(
      await page.evaluate(async (sid) => {
        const g = window.__vnbobo?.game?.();
        let error: string | null = null;
        try {
          await g?.still(sid, 'static');
        } catch (e) {
          error = String(e);
        }
        return {
          slide: g?.view?.slide.id ?? null,
          images: [...document.querySelectorAll('.nvp-host img, .nvp-host image')]
            .map((e) => (e.getAttribute('src') ?? e.getAttribute('href') ?? '').replace(/^https?:\/\/[^/]+/, ''))
            .sort(),
          error,
        };
      }, id),
    );
  }
  const run: Run = {
    visits,
    walk,
    walked,
    errors: await page.evaluate(() => window.__vnbobo?.errors() ?? []),
    pageErrors: log.pageErrors,
    consoleErrors: log.console.filter((m) => m.type === 'error').map((m) => m.text),
    buildReads: srv.count('/game/build.json'),
    ms: Date.now() - t0,
  };
  await ctx.close();
  return run;
}

describe.skipIf(!ENABLED)('R1 — sem regressão nos 3 jogos (player de hoje × player com os ganchos)', () => {
  for (const game of GAMES) {
    it.skipIf(!existsSync(join(gameDir(game), 'build.json')))(
      `${game}: mesmo passeio, estado, slides e imagens; 0 erro a mais; 0 releitura`,
      async (t) => {
        if (!browser || !hooked) return t.skip();
        const project = JSON.parse(readFileSync(join(gameDir(game), 'project.json'), 'utf8')) as Project;
        const ids = sample(project);
        const plain = await play(plainDir, game, ids);
        const withHooks = await play(hooked.dir, game, ids);
        const reached = withHooks.visits.filter((v, i) => v.slide === ids[i]).length;
        const imgs = withHooks.visits.reduce((n, v) => n + v.images.length, 0);
        const media = (r: Run): number => r.errors.filter((e) => MEDIA_RACE.test(e)).length;
        console.log(
          `[R1] ${game}: ${ids.length} slides parados (${reached} montados), ${imgs} imagens, passeio ${withHooks.walk.length} entradas; ` +
            `erros ${plain.errors.length}→${withHooks.errors.length} (mídia cortada ${media(plain)}→${media(withHooks)}); ` +
            `console ${plain.consoleErrors.length}→${withHooks.consoleErrors.length}; ` +
            `build.json lido ${plain.buildReads}→${withHooks.buildReads}; ${plain.ms}→${withHooks.ms} ms; ` +
            `passeios: ${walkStops.slice(-2).join(' × ')}`,
        );
        const firstDiff = withHooks.visits.findIndex((v, i) => JSON.stringify(v) !== JSON.stringify(plain.visits[i]));
        if (firstDiff >= 0)
          console.log(
            `[R1] ${game}: 1ª diferença no goto #${firstDiff} (${ids[firstDiff]}): sem gancho ${JSON.stringify(plain.visits[firstDiff])} × com ${JSON.stringify(withHooks.visits[firstDiff])}; anterior ${ids[firstDiff - 1]}`,
          );
        expect(withHooks.visits).toEqual(plain.visits);
        expect(withHooks.walk).toEqual(plain.walk);
        expect(withHooks.walked).toEqual(plain.walked);
        const real = (r: Run): string[] => r.errors.filter((e) => !MEDIA_RACE.test(e));
        expect(real(withHooks)).toEqual(real(plain));
        expect(withHooks.errors.filter((e) => /versão/.test(e))).toEqual([]);
        expect(withHooks.pageErrors).toEqual(plain.pageErrors);
        expect(withHooks.consoleErrors.length).toBe(plain.consoleErrors.length);
        expect(withHooks.buildReads).toBe(1);
      },
      900_000,
    );
  }
});
