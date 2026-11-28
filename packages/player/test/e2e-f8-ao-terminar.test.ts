// @vitest-environment node
/**
 * F8 depois do fechamento (arquiteto de plantão) — PE14 no Microsoft Edge: um jogo GERADO do roteiro com
 * `"aoTerminar": "proximo"` passa do fim do capítulo 1 ao começo do capítulo 2 no player de PRODUÇÃO, num site de
 * verdade (`buildSite` da CLI), SEM passar pela tela de título; o cap1 fica concluído; o automático do cap1 sai (a tela
 * Capítulos não oferece "Continuar" num capítulo concluído — pedido do PE14, `game-runtime.ts`); o fim do último
 * capítulo volta ao título. Roteiro SINTÉTICO (inventado), imagens geradas por código. Servidor na faixa do plantão
 * (6150–6159). 0 erro de console/página/HTTP.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SectionFile } from '@vnbobo/format';
import { REPO_ROOT, buildPlayerOnce, launchEdge, waitReady, waitScreen, watchPage } from './support/edge.ts';

const PORTS = [6150, 6151, 6152, 6153, 6154, 6155, 6156, 6157, 6158, 6159];
const quiet = { out: (): void => undefined, err: (): void => undefined };
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

let browser: Browser | null = null;
let root = '';
let site: { url: string; close: () => Promise<void> | void } | null = null;
/** Fala → ID do slide (do projeto gerado). */
const lineSlide = new Map<string, string>();
const report: Record<string, unknown> = {};

async function png(path: string, w: number, h: number, seed: number): Promise<string> {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (i * seed) % 251;
    px[i * 4 + 1] = (i >> 3) % 253;
    px[i * 4 + 2] = (seed * 40) % 256;
    px[i * 4 + 3] = 255;
  }
  mkdirSync(join(path, '..'), { recursive: true });
  await sharp(px, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toFile(path);
  return sha(readFileSync(path));
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const t0 = performance.now();
  const playerDist = await buildPlayerOnce();
  const { main } = await import('../../cli/src/index.ts');
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { locateProject } = await import('../../cli/src/project-dir.ts');
  const { serveStatic } = await import('../../cli/src/server.ts');
  root = mkdtempSync(join(tmpdir(), 'vnbobo-pe14-edge-'));
  const folder = join(root, 'roteiro');
  const projectDir = join(root, 'projeto');
  const hash = await png(join(folder, 'imagens', 'fundo_a.png'), 192, 108, 3);
  writeFileSync(
    join(folder, 'roteiro.json'),
    JSON.stringify({
      projeto: { id: 'teste-fim', titulo: 'Teste do fim do capítulo' },
      aoTerminar: 'proximo',
      capitulos: [
        { id: 'cap1', titulo: 'Um', cenas: ['um.vnr'] },
        { id: 'cap2', titulo: 'Dois', cenas: ['dois.vnr'], unlockWhen: 'completed("cap1")' },
      ],
    }),
  );
  writeFileSync(join(folder, 'elenco.json'), JSON.stringify({ personagens: {} }));
  writeFileSync(
    join(folder, 'catalogo.json'),
    JSON.stringify({
      formato: 'catalogo/0',
      imagens: {
        fundo_a: { arquivo: 'imagens/fundo_a.png', largura: 192, altura: 108, alfa: false, sha256: hash },
      },
    }),
  );
  writeFileSync(join(folder, 'um.vnr'), '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n');
  writeFileSync(join(folder, 'dois.vnr'), '@cena dois\n@fundo fundo_a\n> Dois começa.\n> Dois termina.\n');
  expect(await main(['roteiro', folder, '--dir', projectDir, '--cache', join(root, 'cache')], quiet)).toBe(0);
  for (const ch of ['cap1', 'cap2'])
    for (const f of readdirSync(join(projectDir, 'chapters', ch)).filter((x) => x.endsWith('.json'))) {
      const sec = JSON.parse(readFileSync(join(projectDir, 'chapters', ch, f), 'utf8')) as SectionFile;
      for (const s of sec.slides) {
        const t = s.line?.runs.map((r) => r.text).join('');
        if (t) lineSlide.set(t, s.id);
      }
    }
  const loc = locateProject(
    { positionals: [], values: { dir: projectDir, out: join(root, 'site'), cache: join(root, 'cache') } },
    { env: {} },
  );
  const built = await buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    playerDist,
    projectArg: loc.commandArg,
    now: () => new Date('2026-10-29T12:00:00.000Z'),
    engine: { version: '0.0.0' },
  });
  for (const port of PORTS) {
    try {
      const s = await serveStatic(built.outDir, { port });
      site = { url: s.url, close: () => s.close() };
      break;
    } catch {
      // porta ocupada: a próxima da faixa
    }
  }
  if (!site) throw new Error('portas 6150–6159 ocupadas');
  report['preparoMs'] = Math.round(performance.now() - t0);
}, 600_000);

afterAll(async () => {
  console.info(`[PE14 Edge] ${JSON.stringify(report)}`);
  // as medidas também em local/ (privado), quando existe
  const out = join(REPO_ROOT, 'local', '.cache', 'f8e', 'oncall');
  if (existsSync(join(REPO_ROOT, 'local'))) {
    mkdirSync(out, { recursive: true });
    writeFileSync(
      join(out, 'pe14-edge.json'),
      `${JSON.stringify(report, null, 2)}
`,
    );
  }
  await browser?.close();
  await site?.close();
  if (root) rmSync(root, { recursive: true, force: true });
}, 120_000);

/** Toca num lugar livre até a fala `want` (o 1º toque pode só completar a fala). */
async function tapTo(page: Page, want: string): Promise<void> {
  const id = lineSlide.get(want);
  expect(id, `fala "${want}" no projeto gerado`).toBeTruthy();
  for (let i = 0; i < 30; i++) {
    if ((await page.evaluate(() => window.__vnbobo?.slide() ?? null)) === id) return;
    const p = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    if (p) await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(250);
  }
  throw new Error(`não chegou em "${want}" (está em ${await page.evaluate(() => window.__vnbobo?.slide() ?? '-')})`);
}

describe('PE14 no Edge — aoTerminar "proximo" no player de produção', () => {
  it('fim do cap1 → começo do cap2 sem tela de título; cap1 concluído e sem automático; fim do cap2 → título', async (ctx) => {
    if (!browser || !site) return ctx.skip();
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
      locale: 'pt-BR',
    });
    const page = await context.newPage();
    const log = watchPage(page);
    const http: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) http.push(`${r.status()} ${r.url()}`);
    });
    try {
      await page.goto(site.url);
      await waitReady(page);
      await page.click('[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
      await page.click('[data-nv-action="new-game"]');
      await page.waitForFunction(() => window.__vnbobo?.slide() !== null, undefined, { timeout: 20_000 });
      // a partir daqui: as telas e as paradas do jogo (o fim do cap1 NÃO pode passar pelo título)
      await page.evaluate(() => {
        const w = window as unknown as { __pe14: { halts: number; screens: string[] } };
        w.__pe14 = { halts: 0, screens: [] };
        window.__vnbobo?.game?.()?.on((e) => {
          if (e.type === 'halt') w.__pe14.halts++;
        });
        const tick = (): void => {
          const s = window.__vnbobo?.screen?.() ?? '';
          if (s && w.__pe14.screens.at(-1) !== s) w.__pe14.screens.push(s);
          requestAnimationFrame(tick);
        };
        tick();
      });
      const t1 = performance.now();
      await tapTo(page, 'Um começa.');
      await tapTo(page, 'Um termina.');
      await tapTo(page, 'Dois começa.');
      report['cap1ParaCap2Ms'] = Math.round(performance.now() - t1);
      const seen = await page.evaluate(() => (window as unknown as { __pe14: unknown }).__pe14);
      report['durante'] = seen;
      expect(seen).toMatchObject({ halts: 0 });
      expect((seen as { screens: string[] }).screens).not.toContain('title');
      const state = await page.evaluate(async () => {
        const g = window.__vnbobo?.game?.();
        await g?.flush();
        return { chapter: g?.state.chapterId ?? null };
      });
      expect(state.chapter).toBe('cap2');
      // o último capítulo: o fim de sempre (tela de título)
      await tapTo(page, 'Dois termina.');
      for (let i = 0; i < 6 && (await page.evaluate(() => window.__vnbobo?.screen?.() ?? '')) !== 'title'; i++) {
        const p = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
        if (p) await page.mouse.click(p.x, p.y);
        await page.waitForTimeout(400);
      }
      await waitScreen(page, 'title');
      // Capítulos: os dois abertos (cap2 por completed("cap1")); NENHUM "Continuar" — o cap1 foi concluído pelo
      // encadeamento (o automático dele saiu: pedido do PE14) e o cap2, pelo fim de sempre (endShow)
      await page.click('[data-nv-action="chapters"]');
      await page.locator('[data-nv-action="chapter-start-cap2"]').waitFor({ timeout: 15_000 });
      const rows = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-nv-action^="chapter-"]')].map((e) => ({
          action: e.dataset['nvAction'] ?? '',
          disabled: (e as HTMLButtonElement).disabled === true,
        })),
      );
      report['capitulos'] = rows;
      expect(rows.filter((r) => r.action.startsWith('chapter-continue-'))).toEqual([]);
      expect(rows.find((r) => r.action === 'chapter-start-cap2')?.disabled).toBe(false);
      expect(log.pageErrors).toEqual([]);
      expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
      expect(log.failedRequests).toEqual([]);
      expect(http).toEqual([]);
    } finally {
      await context.close();
    }
  }, 300_000);
});
