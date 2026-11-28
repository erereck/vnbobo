// @vitest-environment node
/**
 * W18 — fechamento (arquiteto de plantão; pedido 4 do grupo editor ao render, avancado-07) no Microsoft Edge INSTALADO
 * (`playwright-core`, `channel: 'msedge'`; sem Edge = pulado), com o `@vnbobo/render` num BUILD DE PRODUÇÃO (vite →
 * pasta temporária; a página `test/e2e-w18-text/`). O `text-indent` do parágrafo é HERDADO e um `inline-block` o
 * aplica à própria 1ª linha:
 * - o glifo do MARCADOR de um parágrafo com recuo deslocado (margem 27 / recuo −27, o do PowerPoint e o da lista do
 *   editor) saía 27 px FORA da área de texto — agora na margem da área, e o texto começa 27 px depois;
 * - o texto DIVIDIDO em partes (`textParts`: máquina de escrever, efeito por letra/palavra) de um parágrafo com recuo
 *   andava o recuo de novo em cada palavra/letra (até −161 px numa lista; +36 px com recuo de 1ª linha de 36) —
 *   agora cada glifo fica onde estava no texto inteiro.
 * Slide SINTÉTICO. Roda no projeto `runtime-e2e`.
 */
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import type { Paragraph, Slide } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { launchEdge } from '../../player/test/support/edge.ts';
import type { GlyphMeasure } from './e2e-w18-text/main.ts';

const HARNESS = resolve(import.meta.dirname, 'e2e-w18-text');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

let browser: Browser | null = null;
let server: Server | null = null;
let base = '';
let out = '';

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  out = mkdtempSync(join(tmpdir(), 'vnbobo-w18-text-'));
  const { build } = await import('vite');
  const prev = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
  try {
    await build({
      root: HARNESS,
      configFile: false,
      base: './',
      mode: 'production',
      logLevel: 'warn',
      build: { outDir: out, emptyOutDir: true, target: 'es2022', sourcemap: false },
    });
  } finally {
    if (prev === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = prev;
  }
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^[\\/]+/, '');
    const file = join(out, path || 'index.html');
    if (!file.startsWith(out) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
}, 180_000);

afterAll(async () => {
  // o Edge desta máquina demora a FECHAR (ver `e2e-logic.test.ts`): espera no máximo 15 s
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  if (out) rmSync(out, { recursive: true, force: true });
}, 60_000);

const BOX = 'w18.s1/1';
const run = (text: string): Paragraph['runs'][number] => ({ text, font: 'Comic Relief', size: 20, color: '#000000' });

/** A caixa de texto (x 100, margem interna 7,2) com: lista numerada e com marcador (recuo deslocado de 27), recuo de
 * 1ª linha de 36 e um parágrafo sem recuo; as linhas quebram. */
function textSlide(): Slide {
  return {
    id: 'w18.s1',
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    advance: { onClick: false },
    objects: [
      {
        id: BOX,
        name: 'caixa',
        kind: 'shape',
        x: 100,
        y: 60,
        w: 420,
        h: 420,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: {
          insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [
            {
              marginLeft: 27,
              indent: -27,
              bullet: { type: 'autoNum', scheme: 'arabicPeriod' },
              runs: [run('Primeiro item com um texto comprido que quebra a linha')],
            },
            { marginLeft: 27, indent: -27, bullet: { type: 'char', char: '•' }, runs: [run('Marcador redondo')] },
            { indent: 36, runs: [run('Recuo de primeira linha que também quebra no fim da caixa')] },
            { runs: [run('Sem recuo')] },
          ],
        },
      },
    ],
  } as Slide;
}

async function openPage(): Promise<Page> {
  if (!browser) throw new Error('sem Edge');
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto(base);
  await page.waitForFunction(() => typeof window.__w18text === 'object');
  // o slide vai como JSON (o tipo `Slide` inteiro estoura a inferência do `evaluate`)
  const slide: unknown = textSlide();
  await page.evaluate((s) => window.__w18text.mount(s as Slide), slide);
  return page;
}

describe('W18 fechamento — o recuo do parágrafo no marcador e no texto dividido (Edge)', { timeout: 120_000 }, () => {
  it('o glifo do marcador fica na margem da área de texto e o texto começa 27 px depois (recuo deslocado)', async (t) => {
    if (!browser) return t.skip();
    const page = await openPage();
    try {
      const m = await page.evaluate((id) => window.__w18text.measure(id), BOX);
      expect(m.bullets).toHaveLength(2);
      // antes: o glifo saía 27 px à ESQUERDA da área (fora da caixa de texto)
      for (const b of m.bullets) expect(Math.abs(b - m.area)).toBeLessThan(0.6);
      expect(Math.abs((m.glyphs[0]?.x ?? 0) - (m.area + 27))).toBeLessThan(0.6);
    } finally {
      await page.close();
    }
  });

  it('dividir o texto em partes (máquina de escrever/efeito por letra) não move nenhum glifo, com ou sem recuo', async (t) => {
    if (!browser) return t.skip();
    const page = await openPage();
    try {
      const before: GlyphMeasure = await page.evaluate((id) => window.__w18text.measure(id), BOX);
      expect(await page.evaluate((id) => window.__w18text.split(id), BOX)).toBe(true);
      const after: GlyphMeasure = await page.evaluate((id) => window.__w18text.measure(id), BOX);
      expect(after.glyphs.map((g) => g.c).join('')).toBe(before.glyphs.map((g) => g.c).join(''));
      const worst = Math.max(
        ...before.glyphs.map((g, i) => {
          const a = after.glyphs[i];
          return a ? Math.max(Math.abs(a.x - g.x), Math.abs(a.y - g.y)) : Infinity;
        }),
      );
      // antes: até 161 px na lista e 36 px no recuo de 1ª linha (o recuo aplicado de novo em cada parte)
      expect(worst).toBeLessThan(0.6);
      for (const b of after.bullets) expect(Math.abs(b - after.area)).toBeLessThan(0.6);
    } finally {
      await page.close();
    }
  });
});
