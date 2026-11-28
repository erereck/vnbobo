// @vitest-environment node
/**
 * L04-A (F6) no Edge — o site publicado com a CSP (`csp.ts`) e os scripts empacotados (`scripts.ts`), Android emulado
 * 800×360 com TOQUES de verdade (playwright-core, `channel: 'msedge'`; pulado sem o Edge):
 * - o player DE VERDADE (o mesmo do `vnbobo build`: `resolvePlayerDist`) joga a fixture `minimal` do título ao fim
 *   com 0 violação de CSP, 0 erro de página/console/HTTP;
 * - critério (c): `eval`, `new Function`, `setTimeout("…")` e script embutido são BLOQUEADOS no site (violação
 *   `script-src`), e o build avisou; um `game/scripts/<id>.js` (mesma origem) carrega e o `eval` DENTRO dele falha;
 * - o `index.html` publicado leva a meta antes do script do player; a prévia da CLI (Vite de desenvolvimento) também.
 * O player carregar os scripts sozinho é a L04-B (aqui o teste importa o módulo pela página, como o carregador fará).
 */
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSite, resolvePlayerDist, type BuildResult } from '../src/commands/build.ts';
import { indexHtmlCspProblems } from '../src/csp.ts';
import { REPO_ROOT, vnboboPaths } from '../src/paths.ts';
import { startPreviewServer } from '../src/server-preview.ts';
import { serveStatic, type RunningServer } from '../src/server.ts';
import { NOW, cleanupScriptWorlds, makeScriptWorld } from './script-world.ts';

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

/** Ganchos de teste do player (`window.__vnbobo`) que este teste usa. */
interface NvHooks {
  objectPoint?(id: string): { x: number; y: number; exact: boolean } | null;
  toClient?(x: number, y: number): { x: number; y: number };
}

let browser: Browser | null = null;
let server: RunningServer | null = null;
let built: BuildResult | null = null;

const EVIL = [
  '/** Script SINTÉTICO: tenta montar código em texto (a CSP do site bloqueia). */',
  "export default (): object => ({ id: 'mau' });",
  'export function tentarEval(): string {',
  '  try {',
  "    return String(eval('1 + 1'));",
  '  } catch (e) {',
  '    return (e as Error).name;',
  '  }',
  '}',
  'export function tentarFunction(): string {',
  '  try {',
  "    return String(new Function('return 2')());",
  '  } catch (e) {',
  '    return (e as Error).name;',
  '  }',
  '}',
  '',
].join('\n');

beforeAll(async () => {
  try {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    browser = null;
    return;
  }
  // o player de verdade (o mesmo do `vnbobo build`): `packages/player/dist` em dia ou o bundle em local/.cache/player
  const player = await resolvePlayerDist(vnboboPaths(), () => {});
  const w = makeScriptWorld({
    scripts: { 'mau.ts': EVIL, 'bom.ts': "export default (): object => ({ id: 'bom' });\nexport const valor = 42;\n" },
    modules: [
      { id: 'mau', entry: 'scripts/mau.ts' },
      { id: 'bom', entry: 'scripts/bom.ts' },
    ],
  });
  built = await buildSite(w.id, { paths: w.paths, playerDist: player.dir, cacheDir: w.cacheDir, now: NOW });
  server = await serveStatic(built.outDir, { port: 0 });
}, 400_000);

afterAll(async () => {
  await server?.close();
  await browser?.close();
  cleanupScriptWorlds();
}, 180_000);

async function androidPage(): Promise<{ page: Page; errors: string[]; failed: string[] }> {
  const ctx = await (browser as Browser).newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  // antes de qualquer script da página: registra TODA violação de CSP
  await page.addInitScript(() => {
    // (o tsconfig da CLI não tem o DOM: os tipos do navegador vão escritos aqui)
    type Violation = { violatedDirective: string; blockedURI: string };
    const w = globalThis as unknown as {
      __csp: { d: string; b: string }[];
      document: { addEventListener(type: string, fn: (e: Violation) => void): void };
    };
    w.__csp = [];
    w.document.addEventListener('securitypolicyviolation', (e) =>
      w.__csp.push({ d: e.violatedDirective, b: e.blockedURI }),
    );
  });
  const errors: string[] = [];
  const failed: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => failed.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
  });
  return { page, errors, failed };
}

const violations = (page: Page): Promise<{ d: string; b: string }[]> =>
  page.evaluate(() => (globalThis as unknown as { __csp: { d: string; b: string }[] }).__csp);

async function tap(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  if (!box) throw new Error(`sem caixa: ${selector}`);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/**
 * Espera pelos ganchos do player com predicado FUNÇÃO: um predicado em TEXTO o Playwright avalia com `eval` dentro da
 * página — e a CSP do site bloqueia (medido aqui: `EvalError` no `waitForFunction('…')`).
 */
type Nv = { __vnbobo?: { slide(): string | null; screen?(): string } };
const waitHooks = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => (globalThis as unknown as Nv).__vnbobo !== undefined, undefined, { timeout: 30_000 });
const waitScreen = (page: Page, screen: string, timeout = 20_000): Promise<unknown> =>
  page.waitForFunction((x) => (globalThis as unknown as Nv).__vnbobo?.screen?.() === x, screen, {
    timeout,
    polling: 50,
  });
const waitSlide = (page: Page, id: string, timeout = 20_000): Promise<unknown> =>
  page.waitForFunction((x) => (globalThis as unknown as Nv).__vnbobo?.slide() === x, id, { timeout, polling: 50 });

describe('L04-A no Edge: site com CSP + scripts (Android 800×360, toques)', () => {
  it('o build avisou do eval/new Function e publicou os 2 scripts; o index.html leva a CSP antes do player', async (t) => {
    if (!browser || !built || !server) return t.skip();
    expect(built.manifest.scripts).toEqual({ mau: 'scripts/mau.js', bom: 'scripts/bom.js' });
    expect(built.notes.filter((n) => /O script "mau".*eval\(…\), new Function/.test(n))).toHaveLength(1);
    const html = await (await fetch(`${server.url}index.html`)).text();
    // a meta mora no fonte do player desde a L04-B (formatada pelo Prettier): 1 meta, a política do site, antes do
    // 1º script, nada embutido — a MESMA conferência do build
    expect(indexHtmlCspProblems(html)).toEqual([]);
  });

  it('joga a fixture do título ao fim com toques: 0 violação de CSP, 0 erro', async (t) => {
    if (!browser || !server) return t.skip();
    const { page, errors, failed } = await androidPage();
    await page.goto(`${server.url}?seed=l04a`);
    await waitHooks(page);
    await page.evaluate(() => (globalThis as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
    await tap(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tap(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    const p = await page.evaluate(
      () => (globalThis as unknown as { __vnbobo?: NvHooks }).__vnbobo?.objectPoint?.('demo.s256/3') ?? null,
    );
    expect(p).not.toBeNull();
    await page.touchscreen.tap(p!.x, p!.y);
    await waitSlide(page, 'demo.s257');
    const anywhere = async (): Promise<void> => {
      const q = (await page.evaluate(() =>
        (globalThis as unknown as { __vnbobo?: NvHooks }).__vnbobo?.toClient?.(480, 150),
      )) as { x: number; y: number };
      await page.touchscreen.tap(q.x, q.y);
    };
    await page.waitForTimeout(150);
    await anywhere();
    await page.waitForTimeout(100);
    await anywhere();
    await waitSlide(page, 'demo.s259');
    await waitScreen(page, 'title', 15_000);
    expect(await violations(page)).toEqual([]);
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
    await page.context().close();
  }, 120_000);

  it('(c) no script do jogo eval e new Function falham; setTimeout com texto, <script> embutido e on…= BLOQUEADOS', async (t) => {
    if (!browser || !server) return t.skip();
    const { page } = await androidPage();
    await page.goto(`${server.url}?seed=l04a`);
    await waitHooks(page);
    // Código avaliado PELO PROTOCOLO do Edge (o `page.evaluate`) é isento da CSP (medido: `eval` direto ali dá 2) — o
    // teste de verdade é o código da PÁGINA: o script do jogo (mesma origem, como o carregador da L04-B fará),
    // `setTimeout` com texto, `<script>` embutido e atributo `on…=`. Em TEXTO: o Vitest reescreveria o `import()` de
    // uma função (`__vite_ssr_dynamic_import__`).
    const r = (await page.evaluate(`(async () => {
      const bom = await import(new URL('./game/scripts/bom.js', location.href).href);
      const mau = await import(new URL('./game/scripts/mau.js', location.href).href);
      const out = { bom: String(bom.valor), mauEval: mau.tentarEval(), mauFunction: mau.tentarFunction() };
      setTimeout('window.__timeout = 1', 0);
      const s = document.createElement('script');
      s.textContent = 'window.__inline = 1';
      document.head.append(s);
      const b = document.createElement('button');
      b.setAttribute('onclick', 'window.__handler = 1');
      document.body.append(b);
      b.click();
      b.remove();
      await new Promise((ok) => setTimeout(ok, 150));
      out.timeout = String(window.__timeout ?? 'bloqueado');
      out.inline = String(window.__inline ?? 'bloqueado');
      out.handler = String(window.__handler ?? 'bloqueado');
      return out;
    })()`)) as Record<string, string>;
    expect(r).toEqual({
      bom: '42',
      mauEval: 'EvalError',
      mauFunction: 'EvalError',
      timeout: 'bloqueado',
      inline: 'bloqueado',
      handler: 'bloqueado',
    });
    const v = await violations(page);
    // eval + new Function do script + o setTimeout com texto
    expect(v.filter((x) => x.d.startsWith('script-src') && x.b === 'eval').length).toBe(3);
    // o <script> embutido + o onclick
    expect(v.filter((x) => x.d.startsWith('script-src') && x.b === 'inline').length).toBe(2);
    await page.context().close();
  }, 120_000);

  it('a prévia da CLI (`vnbobo preview`, Vite de desenvolvimento) roda sob a MESMA CSP: título e 1º slide, 0 violação', async (t) => {
    if (!browser) return t.skip();
    const w = makeScriptWorld({
      scripts: { 'bom.ts': "export default (): object => ({ id: 'bom' });\nexport const valor = 42;\n" },
      modules: [{ id: 'bom', entry: 'scripts/bom.ts' }],
    });
    const preview = await startPreviewServer(w.id, {
      paths: w.paths,
      port: 0,
      playerRoot: join(REPO_ROOT, 'packages', 'player'),
      cacheDir: w.cacheDir,
    });
    try {
      const html = await (await fetch(preview.url)).text();
      expect(indexHtmlCspProblems(html)).toEqual([]);
      const { page, errors, failed } = await androidPage();
      await page.goto(`${preview.url}?seed=l04a`);
      // o Vite de desenvolvimento pode RECARREGAR a página na 1ª visita (dependências otimizadas): tenta de novo
      for (let i = 0; ; i++) {
        try {
          await waitHooks(page);
          await page.evaluate(() => (globalThis as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
          break;
        } catch (e) {
          if (i >= 3 || !/context was destroyed|navigat|Target page/i.test(String(e))) throw e;
          await page.waitForLoadState('load');
        }
      }
      await tap(page, '[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
      await tap(page, '[data-nv-action="new-game"]');
      await waitSlide(page, 'demo.s256');
      const js = (await page.evaluate(`(async () => {
        const m = await import(new URL('./game/scripts/bom.js', location.href).href);
        return String(m.valor);
      })()`)) as string;
      expect(js).toBe('42');
      expect(await violations(page)).toEqual([]);
      expect(errors).toEqual([]);
      expect(failed).toEqual([]);
      await page.context().close();
    } finally {
      await preview.close();
    }
  }, 240_000);
});
