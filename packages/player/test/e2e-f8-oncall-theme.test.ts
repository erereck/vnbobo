// @vitest-environment node
/**
 * F8 — fechamento da onda 2a (arquiteto de plantão): o tema LIGADO no boot do app (`app.ts` → `applyPlayerTheme`,
 * pedido 1 da F8.05). Build de produção do player no Edge (Android emulado); jogo SINTÉTICO = a fixture `vn` do formato
 * com o tema de exemplo (`EXAMPLE_THEME`) no `project.json`. O `#app` ganha a classe do tema e as variáveis de
 * `themeCssVars`, e o texto da tela de título herda a cor do tema; sem tema no projeto, nada disso.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EXAMPLE_THEME, onAccentColor, THEMED_CLASS, themeCssVars } from '../src/theme/index.ts';
import { REPO_ROOT, androidContext, buildPlayerOnce, launchEdge, waitReady } from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const VN_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/vn');
const VARS = themeCssVars(EXAMPLE_THEME, { onAccent: onAccentColor(EXAMPLE_THEME.colors) });

let browser: Browser | null = null;
let served: Served | null = null;
let dir = '';

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  dir = mkdtempSync(join(tmpdir(), 'vnbobo-plantao2a-'));
  cpSync(VN_DIR, dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { player: Record<string, unknown> };
  project.player['theme'] = EXAMPLE_THEME;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  served = await serveProject({ projectDir: dir, playerDir });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await served?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
}, 180_000);

describe.skipIf(!process.env['PATH'])('plantão 2a — tema do project.json aplicado no boot', () => {
  it('o #app recebe a classe e as variáveis do tema; o texto herda a cor do tema', async (t) => {
    if (!browser || !served) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${served.url}?seed=e2e`);
    await waitReady(page);
    const got = await page.evaluate(
      ({ keys, cls }) => {
        const app = document.getElementById('app') as HTMLElement;
        const cs = getComputedStyle(app);
        return {
          themed: app.classList.contains(cls),
          vars: Object.fromEntries(keys.map((k) => [k, cs.getPropertyValue(k).trim()])),
          color: cs.color,
        };
      },
      { keys: Object.keys(VARS), cls: THEMED_CLASS },
    );
    await ctx.close();
    expect(got.themed).toBe(true);
    for (const [k, v] of Object.entries(VARS)) expect(got.vars[k], k).toBe(v.trim());
    // EXAMPLE_THEME.colors.text = #F5F0E6
    expect(got.color).toBe('rgb(245, 240, 230)');
    expect(errors).toEqual([]);
  }, 120_000);
});
