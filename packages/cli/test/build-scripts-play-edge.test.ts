// @vitest-environment node
/**
 * L04-B (F6) no Edge — o PLAYER carrega e JOGA os scripts do projeto num site construído pelo `vnbobo build`
 * (critérios (a), (f) e a parte "joga" do (g) do PLANO_F6 L04; pulado sem o Edge). O projeto é a fixture SINTÉTICA
 * `logic` do formato (HUD do capítulo, Regra do Capítulo, Inventário por "Trocar imagem conforme…") com:
 * - 2 scripts SINTÉTICOS: `heli` (minigame-FÁBRICA, com `vnbobo/kit` e um import relativo) e `macro` (a função
 *   `bonus` do "Executar macro:", com um import relativo), no lugar do script vazio da fixture;
 * - um botão "Minigame" no Lugar B (leva ao slide do minigame) e o objeto "Heli" no slide do minigame;
 * - 3 imagens SINTÉTICAS de cor pura (vermelha, verde, azul) na tabela de itens (as casas da mochila).
 * Nada dos jogos. O roteiro (do título ao fim, por TOQUE ou MOUSE): Lugar A → Aro (ponto + chave) → Voltar → Lugar B →
 * Mapa → Mochila do HUD (as casas com as imagens CERTAS, conferidas pelo pixel do centro) → Voltar → Minigame (o
 * script já PRÉ-CARREGADO; "Fogo" ×2 → venceu) → o "Executar macro" soma o bônus → Fim → título.
 * - (a) Android emulado 800×360 com toques de verdade e PC (1280×720, mouse): 0 violação de CSP
 *   (`securitypolicyviolation`), 0 erro de página/console/jogo, 0 resposta ≥ 400, os scripts pedidos pelo endereço
 *   do `BuildManifest.scripts` com `?v=<builtAt>` (o player importa sozinho — nada pelo `page.evaluate`);
 * - (f) "Baixar capítulo" com a rede ligada → rede DESLIGADA (sem o cache HTTP) → o mesmo roteiro até o fim;
 * - (g) o empacotador SEM o Vite (`scriptBundler: 'strip'`, a via do pacote portátil): os 2 scripts de arquivo
 *   único publicados e jogados; o 3º (com import) fica fora com a nota, sem quebrar o Publicar, e o painel dev diz
 *   "não publicado".
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { BuildManifest, Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSite, resolvePlayerDist, type BuildResult } from '../src/commands/build.ts';
import { vnboboPaths } from '../src/paths.ts';
import { serveStatic, type RunningServer } from '../src/server.ts';
import { NOW, cleanupScriptWorlds, makeScriptWorld, type ScriptWorld } from './script-world.ts';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

/** Itens da mochila → imagem SINTÉTICA de cor pura (64 × 64). */
const ITEMS = {
  chave: { asset: 'f6b4000000000001', rgb: [220, 30, 30] },
  lanterna: { asset: 'f6b4000000000002', rgb: [30, 200, 30] },
  mapa: { asset: 'f6b4000000000003', rgb: [30, 60, 220] },
} as const;

/** PNG RGB de cor pura (sem dependência: zlib do Node). */
function solidPng(w: number, h: number, rgb: readonly number[]): Buffer {
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8 bits por canal
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Minigame SINTÉTICO (via do Vite): fábrica com `vnbobo/kit` + import relativo. Cada "Fogo" empurra o Heli e soma 1. */
const HELI = [
  "import type { ModuleContext } from 'vnbobo';",
  "import { clamp } from 'vnbobo/kit';",
  "import { PASSO, TIROS_PARA_VENCER } from './regras.ts';",
  '',
  '/** Cada "Fogo" (botão de toque, tecla ou toque/clique no palco) empurra o Heli; 2 tiros = venceu. */',
  'export default (ctx: ModuleContext) => {',
  "  const heli = ctx.obj('Heli');",
  '  let tiros = 0;',
  "  ctx.controls({ confirm: 'Fogo' }, { layout: 'split' });",
  '  return {',
  '    tick(): void {',
  "      if (!ctx.input.pressed('confirm') && ctx.input.taps().length === 0) return;",
  '      tiros++;',
  '      heli.x = clamp(heli.x + PASSO, 0, ctx.stage.w - 80);',
  "      ctx.vars.set('Placar', Number(ctx.vars.get('Placar') ?? 0) + 1);",
  '      if (tiros >= TIROS_PARA_VENCER) ctx.go.win();',
  '    },',
  '    exit(): void {',
  '      ctx.log(`heli: ${tiros} tiros`);',
  '    },',
  '  };',
  '};',
  '',
].join('\n');
const REGRAS = 'export const PASSO = 120;\nexport const TIROS_PARA_VENCER = 2;\n';

/** "Executar macro:" SINTÉTICO (via do Vite): `bonus(api, n, rótulo)` com um import relativo; espera uma promessa. */
const MACRO = [
  "import type { ScriptApi } from 'vnbobo';",
  "import { somar } from './util.ts';",
  '',
  'export async function bonus(api: ScriptApi, n: number, rotulo: string): Promise<void> {',
  '  await Promise.resolve();',
  "  api.vars.set('Placar', somar(Number(api.vars.get('Placar') ?? 0), n));",
  '  api.ui.toast(`Bônus ${rotulo}: +${n}`);',
  '}',
  '',
].join('\n');
const UTIL = 'export function somar(a: number, b: number): number {\n  return a + b;\n}\n';

/** Os mesmos dois, em ARQUIVO ÚNICO (a via sem o Vite do pacote portátil só publica script sem import). */
const HELI_SINGLE = [
  "import type { ModuleContext } from 'vnbobo';",
  'const PASSO: number = 120;',
  'export default (ctx: ModuleContext) => {',
  "  const heli = ctx.obj('Heli');",
  '  let tiros = 0;',
  "  ctx.controls({ confirm: 'Fogo' }, { layout: 'split' });",
  '  return {',
  '    tick(): void {',
  "      if (!ctx.input.pressed('confirm') && ctx.input.taps().length === 0) return;",
  '      tiros++;',
  '      heli.x = Math.min(heli.x + PASSO, ctx.stage.w - 80);',
  "      ctx.vars.set('Placar', Number(ctx.vars.get('Placar') ?? 0) + 1);",
  '      if (tiros >= 2) ctx.go.win();',
  '    },',
  '  };',
  '};',
  '',
].join('\n');
const MACRO_SINGLE = [
  "import type { ScriptApi } from 'vnbobo';",
  'export function bonus(api: ScriptApi, n: number): void {',
  "  api.vars.set('Placar', Number(api.vars.get('Placar') ?? 0) + n);",
  '}',
  '',
].join('\n');

/** Um botão do palco (forma com texto), no molde dos da fixture. */
function button(id: string, name: string, x: number, y: number, click: unknown[]): unknown {
  return {
    id,
    name,
    kind: 'shape',
    x,
    y,
    w: 200,
    h: 66,
    fill: { type: 'solid', color: '#4472C4' },
    geometry: { preset: 'roundRect' },
    on: { click },
    text: {
      anchor: 'ctr',
      autofit: 'none',
      insets: { b: 3.6, l: 7.2, r: 7.2, t: 3.6 },
      paragraphs: [{ align: 'ctr', runs: [{ color: '#FFFFFF', font: 'Arimo', size: 20, text: name }] }],
      wrap: true,
    },
    ui: true,
  };
}

/**
 * A fixture `logic` do mundo pronta para o roteiro: imagens de cor pura nos itens, o botão "Minigame" no Lugar B, o
 * "Heli" no slide do minigame e o "Executar macro" do slide final apontando para o módulo `macro`.
 */
function prepareLogic(w: ScriptWorld): void {
  const pj = JSON.parse(readFileSync(join(w.dir, 'project.json'), 'utf8')) as Project;
  const table: Record<string, { imagem: string; nome: string }> = {};
  for (const [name, it] of Object.entries(ITEMS)) {
    const png = solidPng(64, 64, it.rgb);
    const file = `assets/${it.asset}.png`;
    writeFileSync(join(w.dir, file), png);
    pj.assets[it.asset] = {
      kind: 'image',
      mime: 'image/png',
      file,
      bytes: png.length,
      w: 64,
      h: 64,
      hasAlpha: false,
      originalName: `${name}.png`,
      origin: [{ file: 'sintetico.pptx' }],
    };
    table[name] = { imagem: it.asset, nome: name };
  }
  writeFileSync(join(w.dir, 'project.json'), JSON.stringify(pj, null, 2));
  writeFileSync(join(w.dir, 'data', 'itens.json'), JSON.stringify(table, null, 2));
  const file = join(w.dir, 'chapters', 'jogo', 'main.json');
  const sec = JSON.parse(readFileSync(file, 'utf8')) as SectionFile;
  const byId = new Map(sec.slides.map((s) => [s.id, s]));
  const s3 = byId.get('jogo.s3') as Slide;
  s3.objects.push(button('jogo.s3/3', 'Minigame', 700, 400, [{ do: 'goto', slide: 'jogo.s7' }]) as never);
  const s7 = byId.get('jogo.s7') as Slide;
  const heli = button('jogo.s7/1', 'Heli', 100, 200, []) as Record<string, unknown>;
  delete heli['on'];
  delete heli['ui'];
  s7.objects.push(heli as never);
  const s8 = byId.get('jogo.s8') as Slide;
  s8.onEnter = [{ do: 'runScript', module: 'macro', fn: 'bonus', args: [10, 'fim'] }];
  writeFileSync(file, JSON.stringify(sec, null, 2));
}

let browser: Browser | null = null;
let playerDir = '';
let viteSite: { built: BuildResult; server: RunningServer } | null = null;
let stripSite: { built: BuildResult; server: RunningServer } | null = null;

async function buildAndServe(
  w: ScriptWorld,
  bundler: 'auto' | 'strip',
): Promise<{ built: BuildResult; server: RunningServer }> {
  const built = await buildSite(w.id, {
    paths: w.paths,
    playerDist: playerDir,
    cacheDir: w.cacheDir,
    now: NOW,
    scriptBundler: bundler,
  });
  // num subcaminho, como um site de projeto do GitHub Pages
  const server = await serveStatic(built.outDir, { port: 0, base: '/jogo-l04b/' });
  return { built, server };
}

beforeAll(async () => {
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    browser = null;
    return;
  }
  // o player de verdade (o mesmo do `vnbobo build`): `packages/player/dist` em dia ou o bundle em local/.cache/player.
  // `VNBOBO_L04B_PLAYER_DIST=<pasta>` joga com OUTRO bundle do player (a sonda do Pedido 1 da L04-B: o player gerado
  // com a regra do service worker para `game/scripts/*.js` — o (f) confere o reabrir sem rede pelo `sw.js` publicado)
  const override = process.env['VNBOBO_L04B_PLAYER_DIST'];
  playerDir = (await resolvePlayerDist(vnboboPaths(), () => {}, override || undefined)).dir;
  const a = makeScriptWorld({
    fixture: 'logic',
    scripts: { 'heli.ts': HELI, 'regras.ts': REGRAS, 'macro.ts': MACRO, 'util.ts': UTIL },
    modules: [
      { id: 'heli', entry: 'scripts/heli.ts', title: 'Heli (sintético)' },
      { id: 'macro', entry: 'scripts/macro.ts' },
    ],
  });
  prepareLogic(a);
  viteSite = await buildAndServe(a, 'auto');
  const b = makeScriptWorld({
    fixture: 'logic',
    scripts: {
      'heli.ts': HELI_SINGLE,
      'macro.ts': MACRO_SINGLE,
      'composto.ts': "import { somar } from './util.ts';\nexport function x(): number {\n  return somar(1, 2);\n}\n",
      'util.ts': UTIL,
    },
    modules: [
      { id: 'heli', entry: 'scripts/heli.ts' },
      { id: 'macro', entry: 'scripts/macro.ts' },
      { id: 'composto', entry: 'scripts/composto.ts' },
    ],
  });
  prepareLogic(b);
  stripSite = await buildAndServe(b, 'strip');
}, 600_000);

// o `browser.close()` do Edge chega a 60–80 s com a máquina disputada (Pedido 5 da L02): no máximo 15 s
afterAll(async () => {
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  await viteSite?.server.close();
  await stripSite?.server.close();
  cleanupScriptWorlds();
}, 180_000);

/** O que a página registrou: violações de CSP, erros, requisições que falharam/≥ 400, pedidos de script. */
interface Watch {
  errors: string[];
  failed: string[];
  scripts: string[];
}

async function newPage(
  kind: 'android' | 'pc',
  opts: { serviceWorkers?: 'allow' | 'block' } = {},
): Promise<{ ctx: BrowserContext; page: Page; watch: Watch }> {
  const b = browser as Browser;
  const ctx =
    kind === 'android'
      ? await b.newContext({
          viewport: { width: 800, height: 360 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          userAgent: ANDROID_UA,
          locale: 'pt-BR',
          serviceWorkers: opts.serviceWorkers ?? 'block',
        })
      : await b.newContext({
          viewport: { width: 1280, height: 720 },
          locale: 'pt-BR',
          serviceWorkers: opts.serviceWorkers ?? 'block',
        });
  const page = await ctx.newPage();
  // antes de qualquer script da página: registra TODA violação de CSP (o tsconfig da CLI não tem o DOM)
  await page.addInitScript(() => {
    type Violation = { violatedDirective: string; blockedURI: string };
    const g = globalThis as unknown as {
      __csp: { d: string; b: string }[];
      document: { addEventListener(type: string, fn: (e: Violation) => void): void };
    };
    g.__csp = [];
    g.document.addEventListener('securitypolicyviolation', (e) =>
      g.__csp.push({ d: e.violatedDirective, b: e.blockedURI }),
    );
  });
  const watch: Watch = { errors: [], failed: [], scripts: [] };
  page.on('console', (m) => {
    if (m.type() === 'error') watch.errors.push(m.text());
  });
  page.on('pageerror', (e) => watch.errors.push(String(e)));
  page.on('requestfailed', (r) => watch.failed.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
  page.on('response', (r) => {
    if (r.status() >= 400) watch.failed.push(`${r.status()} ${r.url()}`);
  });
  page.on('request', (r) => {
    if (/\/game\/scripts\//.test(r.url())) watch.scripts.push(r.url());
  });
  return { ctx, page, watch };
}

const violations = (page: Page): Promise<{ d: string; b: string }[]> =>
  page.evaluate(() => (globalThis as unknown as { __csp: { d: string; b: string }[] }).__csp);

/** Ganchos do player (`window.__vnbobo`) usados aqui. */
interface Nv {
  __vnbobo?: {
    ready: Promise<void>;
    slide(): string | null;
    goto(id: string): Promise<void>;
    screen?(): string;
    errors(): string[];
    objectPoint?(id: string): { x: number; y: number; exact: boolean } | null;
    toClient?(x: number, y: number): { x: number; y: number };
    game?(): { state: { vars: Record<string, unknown> } } | null;
  };
}

/** Predicados FUNÇÃO (o `waitForFunction('texto')` avalia com `eval` dentro da página — a CSP do site bloqueia). */
const waitHooks = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => (globalThis as unknown as Nv).__vnbobo !== undefined, undefined, { timeout: 30_000 });
const waitScreen = (page: Page, screen: string, timeout = 20_000): Promise<unknown> =>
  page.waitForFunction((x) => (globalThis as unknown as Nv).__vnbobo?.screen?.() === x, screen, {
    timeout,
    polling: 50,
  });
const waitSlide = (page: Page, id: string, timeout = 20_000): Promise<unknown> =>
  page.waitForFunction((x) => (globalThis as unknown as Nv).__vnbobo?.slide() === x, id, { timeout, polling: 50 });
const vars = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(() => ({ ...((globalThis as unknown as Nv).__vnbobo?.game?.()?.state.vars ?? {}) }));
const waitVar = (page: Page, name: string, value: unknown, timeout = 10_000): Promise<unknown> =>
  page.waitForFunction(
    ([n, v]) => JSON.stringify((globalThis as unknown as Nv).__vnbobo?.game?.()?.state.vars[n as string]) === v,
    [name, JSON.stringify(value)] as const,
    { timeout, polling: 50 },
  );
const gameErrors = (page: Page): Promise<string[]> =>
  page.evaluate(() => ((globalThis as unknown as Nv).__vnbobo?.errors() ?? []).filter((e) => e.startsWith('error')));

/** Toque (Android) ou clique (PC) num ponto do cliente. */
function pointer(page: Page, kind: 'android' | 'pc'): (x: number, y: number) => Promise<void> {
  return (x, y) => (kind === 'android' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
}

/** Casas da mochila: visível, arquivo da imagem e o pixel do centro (a imagem DE VERDADE que o navegador desenhou). */
async function casas(page: Page): Promise<{ visible: boolean; file: string | null; rgb: number[] | null }[]> {
  return (await page.evaluate(`(async () => {
    const out = [];
    for (const n of [1, 2, 3]) {
      const el = document.querySelector('[data-nv-id="jogo.s9/' + n + '"]');
      const img = el && el.querySelector('img');
      if (img && !img.complete) await new Promise((r) => img.addEventListener('load', r, { once: true }));
      let rgb = null;
      if (img && img.naturalWidth) {
        const c = document.createElement('canvas');
        c.width = 8;
        c.height = 8;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0, 8, 8);
        rgb = Array.from(g.getImageData(4, 4, 1, 1).data.slice(0, 3));
      }
      const src = img ? img.currentSrc || img.src : '';
      out.push({
        visible: !!el && el.style.visibility !== 'hidden',
        file: src ? new URL(src).pathname.replace(/^.*\\/game\\//, '') : null,
        rgb,
      });
    }
    return out;
  })()`)) as { visible: boolean; file: string | null; rgb: number[] | null }[];
}

const near = (rgb: readonly number[] | null, want: readonly number[]): boolean =>
  !!rgb && rgb.every((v, i) => Math.abs(v - (want[i] ?? 0)) <= 24);

/**
 * O roteiro do título ao fim (a partir do 1º slide). `fire` = como dar "Fogo" no minigame; `preload` = conferir que o
 * script do minigame foi pedido ANTES de entrar no slide dele (com a rede ligada). Devolve o `Placar` no fim.
 */
async function playRoute(
  page: Page,
  kind: 'android' | 'pc',
  manifest: BuildManifest,
  watch: Watch,
  opts: { preload: boolean },
): Promise<RouteReport> {
  const t0 = Date.now();
  const at = pointer(page, kind);
  const arrive = async (id: string): Promise<void> => {
    await waitSlide(page, id);
    await page.waitForTimeout(250); // durante a navegação a entrada é ignorada
  };
  const tapObj = async (id: string): Promise<void> => {
    const p = await page.evaluate((oid) => (globalThis as unknown as Nv).__vnbobo?.objectPoint?.(oid) ?? null, id);
    expect(p, `ponto de ${id}`).not.toBeNull();
    await at(p!.x, p!.y);
  };
  const tapStage = async (x: number, y: number): Promise<void> => {
    const p = await page.evaluate(([px, py]) => (globalThis as unknown as Nv).__vnbobo?.toClient?.(px, py) ?? null, [
      x,
      y,
    ] as const);
    expect(p).not.toBeNull();
    await at(p!.x, p!.y);
  };
  await arrive('jogo.s1');
  const start = Number((await vars(page))['Placar'] ?? 0);
  // Lugar A → Aro (+1 e a chave) → Voltar
  await tapObj('jogo.s1/1');
  await arrive('jogo.s2');
  await tapObj('jogo.s2/1');
  await waitVar(page, 'Placar', start + 1);
  await tapObj('jogo.s2/3');
  await arrive('jogo.s1');
  // Lugar B → Mapa
  await tapObj('jogo.s1/2');
  await arrive('jogo.s3');
  await tapObj('jogo.s3/1');
  await waitVar(page, 'Itens', ['chave', 'mapa']);
  // Mochila (botão do HUD): as casas com as imagens CERTAS pela tabela (`imageExpr`)
  await tapStage(840, 43);
  await arrive('jogo.s9');
  const c = await casas(page);
  expect(c.map((x) => x.visible)).toEqual([true, true, false]);
  expect(c[0]?.file).toBe(manifest.images[ITEMS.chave.asset]?.file);
  expect(c[1]?.file).toBe(manifest.images[ITEMS.mapa.asset]?.file);
  expect(near(c[0]?.rgb ?? null, ITEMS.chave.rgb), `casa 1 = vermelha: ${JSON.stringify(c[0]?.rgb)}`).toBe(true);
  expect(near(c[1]?.rgb ?? null, ITEMS.mapa.rgb), `casa 2 = azul: ${JSON.stringify(c[1]?.rgb)}`).toBe(true);
  await tapObj('jogo.s9/9');
  await arrive('jogo.s3');
  // o script do minigame já foi pedido (pré-carga junto com os pedaços), antes de entrar no slide dele
  if (opts.preload) {
    const t0 = Date.now();
    while (!watch.scripts.some((u) => /\/scripts\/heli\.js\?v=/.test(u)) && Date.now() - t0 < 10_000)
      await page.waitForTimeout(100);
    expect(
      watch.scripts.some((u) => /\/scripts\/heli\.js\?v=/.test(u)),
      'heli.js pré-carregado',
    ).toBe(true);
    expect(await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.slide())).toBe('jogo.s3');
  }
  // o minigame de SCRIPT roda no lugar do cartão Vencer/Perder/Pular; "Fogo" ×2 → venceu → slide final
  await tapObj('jogo.s3/3');
  await arrive('jogo.s7');
  expect(await page.locator('[data-nv-action="win"]').count()).toBe(0);
  const placarAntes = Number((await vars(page))['Placar']);
  let fires = 0;
  for (
    let i = 0;
    i < 6 && (await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.slide())) === 'jogo.s7';
    i++
  ) {
    fires++;
    if (kind === 'android') {
      const fire = page.locator('[data-nv-action="touch-confirm"]');
      const box = await fire.first().boundingBox();
      expect(box, 'botão Fogo na tela').not.toBeNull();
      await at(box!.x + box!.width / 2, box!.y + box!.height / 2);
    } else await tapStage(480, 300);
    await page.waitForTimeout(300);
  }
  await waitSlide(page, 'jogo.s8');
  // 2 tiros do Heli + o "Executar macro" (bonus 10) do slide final
  await waitVar(page, 'Placar', placarAntes + 2 + 10);
  const placar = Number((await vars(page))['Placar']);
  await page.waitForTimeout(250);
  await tapObj('jogo.s8/1');
  await waitScreen(page, 'title', 20_000);
  return { ms: Date.now() - t0, casas: c.map((x) => x.rgb), fires, placar };
}

/** O que o roteiro mediu (vai para o log do teste — `[L04-B]`). */
interface RouteReport {
  ms: number;
  /** Pixel do centro de cada casa da mochila (`null` = casa sem imagem/oculta). */
  casas: (number[] | null)[];
  /** Quantos "Fogo" até vencer o minigame. */
  fires: number;
  placar: number;
}

async function openAndStart(page: Page, url: string, kind: 'android' | 'pc'): Promise<void> {
  await page.goto(url);
  await waitHooks(page);
  await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.ready);
  const at = pointer(page, kind);
  const box = await page.locator('[data-nv-action="tap-to-play"]').first().boundingBox();
  if (box) await at(box.x + box.width / 2, box.y + box.height / 2);
  await waitScreen(page, 'title');
  const ng = await page.locator('[data-nv-action="new-game"]').first().boundingBox();
  expect(ng).not.toBeNull();
  await at(ng!.x + ng!.width / 2, ng!.y + ng!.height / 2);
}

describe('L04-B no Edge: o player carrega e joga os scripts do site publicado (CSP do site)', () => {
  it('o build publicou os 2 scripts (via do Vite) e o manifesto os lista', (t) => {
    if (!browser || !viteSite) return t.skip();
    expect(viteSite.built.manifest.scripts).toEqual({ heli: 'scripts/heli.js', macro: 'scripts/macro.js' });
    for (const it of Object.values(ITEMS)) expect(viteSite.built.manifest.images[it.asset]?.file).toBeTruthy();
  });

  for (const kind of ['android', 'pc'] as const) {
    it(`(a) ${kind === 'android' ? 'Android 800×360, toques' : 'PC 1280×720, mouse'}: do título ao fim com o minigame e o "Executar macro" de script — 0 violação, 0 erro`, async (t) => {
      if (!browser || !viteSite) return t.skip();
      const { ctx, page, watch } = await newPage(kind);
      await openAndStart(page, `${viteSite.server.url}?seed=l04b-${kind}`, kind);
      const r = await playRoute(page, kind, viteSite.built.manifest, watch, { preload: true });
      // o player importou SOZINHO pelo endereço do manifesto, com `?v=<builtAt>` (1× cada)
      const v = `?v=${encodeURIComponent(viteSite.built.manifest.builtAt)}`;
      const base = `${viteSite.server.url}game/scripts/`;
      expect([...new Set(watch.scripts)].sort()).toEqual([`${base}heli.js${v}`, `${base}macro.js${v}`]);
      console.log(`[L04-B] (a) ${kind}:`, JSON.stringify({ ...r, scriptRequests: watch.scripts.length }));
      expect(await violations(page)).toEqual([]);
      expect(watch.errors).toEqual([]);
      expect(watch.failed).toEqual([]);
      expect(await gameErrors(page)).toEqual([]);
      await ctx.close();
    }, 180_000);
  }

  it('(f) Baixar capítulo → rede DESLIGADA → o roteiro até o fim: imagens certas na mochila e o minigame de script', async (t) => {
    if (!browser || !viteSite) return t.skip();
    const { ctx, page, watch } = await newPage('android', { serviceWorkers: 'allow' });
    await page.goto(`${viteSite.server.url}?sw=1&seed=l04b-off`);
    await waitHooks(page);
    await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.ready);
    await page.waitForFunction(
      () =>
        (globalThis as unknown as { navigator: { serviceWorker?: { controller: unknown } } }).navigator.serviceWorker
          ?.controller != null,
      undefined,
      { timeout: 30_000 },
    );
    const tapSel = async (sel: string): Promise<void> => {
      const box = await page.locator(sel).first().boundingBox();
      expect(box, sel).not.toBeNull();
      await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
    };
    await tapSel('[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSel('[data-nv-action="chapters"]');
    await page.waitForSelector('[data-nv-action="offline-download-jogo"]');
    await tapSel('[data-nv-action="offline-download-jogo"]');
    await page.waitForSelector('[data-nv-action="offline-confirm-jogo"]');
    await tapSel('[data-nv-action="offline-confirm-jogo"]');
    await page.waitForFunction(
      () =>
        (
          (
            globalThis as unknown as { document: { querySelector(s: string): { textContent: string | null } | null } }
          ).document.querySelector('.nvp-offline-status')?.textContent ?? ''
        ).startsWith('Baixado'),
      undefined,
      { timeout: 60_000 },
    );
    // o download importou os scripts do capítulo (ficam no mapa de módulos da página) e guardou o MESMO endereço
    const v = `?v=${encodeURIComponent(viteSite.built.manifest.builtAt)}`;
    await page.waitForTimeout(500);
    expect(watch.scripts.filter((u) => u.endsWith(`heli.js${v}`)).length).toBeGreaterThanOrEqual(1);
    const cached = (await page.evaluate(`(async () => {
      const c = await caches.open('novelo-game-data');
      return (await c.keys()).map((r) => r.url).filter((u) => u.includes('/game/scripts/'));
    })()`)) as string[];
    expect(cached.sort()).toEqual([
      `${viteSite.server.url}game/scripts/heli.js${v}`,
      `${viteSite.server.url}game/scripts/macro.js${v}`,
    ]);
    // sem o cache HTTP (o que carregar vem do Cache Storage pelo service worker) e sem rede
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await ctx.setOffline(true);
    watch.failed.length = 0;
    const before = watch.scripts.length;
    await tapSel('[data-nv-action="chapter-start-jogo"]');
    const r = await playRoute(page, 'android', viteSite.built.manifest, watch, { preload: false });
    console.log('[L04-B] (f) offline:', JSON.stringify({ ...r, cachedScripts: cached.length }));
    // nenhum pedido novo de script sem rede (os do capítulo já estavam importados)
    expect(watch.scripts.slice(before)).toEqual([]);
    expect(await violations(page)).toEqual([]);
    expect(watch.errors).toEqual([]);
    expect(watch.failed).toEqual([]);
    expect(await gameErrors(page)).toEqual([]);
    // REABRIR sem rede (o uso real do "Baixar capítulo"): o service worker serve `game/scripts/*.js` (Pedido 1 da
    // L04-B — a regra do `vite.config.ts` entrou na W13 onda 2) e o minigame de script RODA, sozinho. Só com OUTRO
    // bundle do player (`VNBOBO_L04B_PLAYER_DIST`, sem a regra) o teste aceita o cartão "não deu para carregar" (nunca
    // "ainda não chegou nesta versão") — ele segue o `sw.js` publicado
    const sw = readFileSync(join(viteSite.built.outDir, 'sw.js'), 'utf8');
    const swServesScripts = /scripts\\\//.test(sw);
    if (!process.env['VNBOBO_L04B_PLAYER_DIST'])
      expect(swServesScripts, 'o sw.js publicado serve os scripts').toBe(true);
    await page.reload();
    await waitHooks(page);
    await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.ready);
    await tapSel('[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSel('[data-nv-action="new-game"]');
    await waitSlide(page, 'jogo.s1');
    await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.goto('jogo.s7'));
    await waitSlide(page, 'jogo.s7');
    if (swServesScripts) {
      await page.waitForSelector('[data-nv-action="touch-confirm"]', { timeout: 10_000 });
      expect(await page.locator('[data-nv-action="win"]').count()).toBe(0);
    } else {
      await page.waitForSelector('[data-nv-action="win"]', { timeout: 10_000 });
      const card = (await page.locator('.nvp-challenge').first().textContent()) ?? '';
      expect(card).toContain('Não deu para carregar este minigame agora');
      expect(card).not.toContain('ainda não chegou');
    }
    console.log('[L04-B] (f) reaberto sem rede:', JSON.stringify({ swServesScripts }));
    expect(await violations(page)).toEqual([]);
    await ctx.setOffline(false);
    await ctx.close();
  }, 240_000);

  it('(f2) a falha do script não fica para a sessão: queda passageira = nova tentativa; sem rede = cartão "não deu para carregar"; a rede volta COM o cartão na tela → sair e voltar = minigame', async (t) => {
    if (!browser || !viteSite) return t.skip();
    const v = `?v=${encodeURIComponent(viteSite.built.manifest.builtAt)}`;
    const heliUrl = `${viteSite.server.url}game/scripts/heli.js${v}`;
    const minigameOn = async (page: Page): Promise<void> => {
      await page.waitForSelector('[data-nv-action="touch-confirm"]', { timeout: 10_000 });
      expect(await page.locator('[data-nv-action="win"]').count()).toBe(0);
    };
    const go = (page: Page, id: string): Promise<unknown> =>
      page.evaluate((x) => (globalThis as unknown as Nv).__vnbobo?.goto(x), id);
    // S3: o 1º pedido do heli.js cai (conexão reiniciada) com a rede LIGADA (`navigator.onLine` continua true)
    {
      const { ctx, page, watch } = await newPage('android');
      let drops = 0;
      await page.route(/\/game\/scripts\/heli\.js/, async (route) => {
        if (drops < 1) {
          drops++;
          await route.abort('connectionreset');
        } else await route.continue();
      });
      await openAndStart(page, `${viteSite.server.url}?seed=l04b-s3`, 'android');
      await waitSlide(page, 'jogo.s1');
      await go(page, 'jogo.s7');
      await waitSlide(page, 'jogo.s7');
      // a nova tentativa sozinha (`&r=1`, ~1 s depois): o minigame, sem o cartão
      await minigameOn(page);
      const heli = watch.scripts.filter((u) => u.includes('/scripts/heli.js'));
      expect(heli).toEqual([heliUrl, `${heliUrl}&r=1`]);
      expect(await gameErrors(page)).toEqual([]);
      expect(await violations(page)).toEqual([]);
      console.log('[L04-B] (f2) S3 queda passageira:', JSON.stringify({ heli: heli.length }));
      await ctx.close();
    }
    // S4: SEM rede ao entrar no minigame → o cartão; a rede volta com o cartão NA TELA → ele fica; sair e voltar = o
    // minigame (o runtime esqueceu a falha na troca de slide)
    {
      const { ctx, page, watch } = await newPage('android');
      await openAndStart(page, `${viteSite.server.url}?seed=l04b-s4`, 'android');
      await waitSlide(page, 'jogo.s1');
      await ctx.setOffline(true);
      await go(page, 'jogo.s7');
      await waitSlide(page, 'jogo.s7');
      await page.waitForSelector('[data-nv-action="win"]', { timeout: 10_000 });
      const card = (await page.locator('.nvp-challenge').first().textContent()) ?? '';
      expect(card).toContain('Não deu para carregar este minigame agora');
      await ctx.setOffline(false);
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.slide())).toBe('jogo.s7');
      expect(await page.locator('[data-nv-action="win"]').count()).toBe(1);
      await go(page, 'jogo.s1');
      await waitSlide(page, 'jogo.s1');
      await go(page, 'jogo.s7');
      await waitSlide(page, 'jogo.s7');
      await minigameOn(page);
      const heli = watch.scripts.filter((u) => u.includes('/scripts/heli.js'));
      expect(heli[0]).toBe(heliUrl);
      expect(heli.at(-1)).toMatch(/&r=[1-9]\d*$/);
      expect(await violations(page)).toEqual([]);
      // os únicos erros: os pedidos sem rede (o heli.js, registrado pelo jogo como deve, e o "Failed to load
      // resource" do navegador)
      expect(watch.errors.filter((e) => !/heli|Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(e))).toEqual([]);
      console.log('[L04-B] (f2) S4 a rede volta com o cartão:', JSON.stringify({ heli: heli.length, card }));
      await ctx.close();
    }
  }, 240_000);

  it('(g) sem o Vite (via do pacote portátil): os de arquivo único publicados e JOGADOS; o com import fica fora, com a nota', async (t) => {
    if (!browser || !stripSite) return t.skip();
    const { built, server } = stripSite;
    expect(built.manifest.scripts).toEqual({ heli: 'scripts/heli.js', macro: 'scripts/macro.js' });
    expect(built.notes.filter((n) => /composto.*importa outros arquivos/.test(n))).toHaveLength(1);
    // o JS publicado é o fonte sem os tipos (um arquivo, sem import)
    const heli = readFileSync(join(built.outDir, 'game', 'scripts', 'heli.js'), 'utf8');
    expect(heli).not.toMatch(/\bimport\b/);
    expect(heli).toContain('export default');
    const { ctx, page, watch } = await newPage('android');
    await openAndStart(page, `${server.url}?dev=1&seed=l04b-strip`, 'android');
    await waitSlide(page, 'jogo.s1');
    await page.waitForTimeout(250);
    const at = pointer(page, 'android');
    const tapObj = async (id: string): Promise<void> => {
      const p = await page.evaluate((oid) => (globalThis as unknown as Nv).__vnbobo?.objectPoint?.(oid) ?? null, id);
      expect(p, id).not.toBeNull();
      await at(p!.x, p!.y);
    };
    await tapObj('jogo.s1/2');
    await waitSlide(page, 'jogo.s3');
    await page.waitForTimeout(250);
    await tapObj('jogo.s3/3');
    await waitSlide(page, 'jogo.s7');
    await page.waitForTimeout(250);
    expect(await page.locator('[data-nv-action="win"]').count()).toBe(0);
    for (
      let i = 0;
      i < 6 && (await page.evaluate(() => (globalThis as unknown as Nv).__vnbobo?.slide())) === 'jogo.s7';
      i++
    ) {
      const box = await page.locator('[data-nv-action="touch-confirm"]').first().boundingBox();
      expect(box).not.toBeNull();
      await at(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.waitForTimeout(300);
    }
    await waitSlide(page, 'jogo.s8');
    await waitVar(page, 'Placar', 2 + 10);
    // painel dev (F2): os scripts do projeto e o estado de cada um
    const dev = await page.locator('[data-nv-action="dev-panel"]').first().boundingBox();
    expect(dev).not.toBeNull();
    await at(dev!.x + dev!.width / 2, dev!.y + dev!.height / 2);
    await page.waitForSelector('.nvp-dev-info');
    const info = (await page.locator('.nvp-dev-info').first().textContent()) ?? '';
    expect(info).toContain('script heli — pronto (minigame)');
    expect(info).toContain('script macro — pronto (funções: bonus)');
    expect(info).toContain('script composto — não publicado');
    expect([...new Set(watch.scripts.map((u) => new URL(u).pathname.replace(/^.*\/game\//, '')))].sort()).toEqual([
      'scripts/heli.js',
      'scripts/macro.js',
    ]);
    expect(await violations(page)).toEqual([]);
    expect(watch.errors).toEqual([]);
    expect(watch.failed).toEqual([]);
    expect(await gameErrors(page)).toEqual([]);
    await ctx.close();
  }, 180_000);
});
