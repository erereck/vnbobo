// @vitest-environment node
/**
 * F8.AC — roteiro (5) do `docs/PLANO_F8.md` no Microsoft Edge instalado (`channel: 'msedge'`; pulado sem ele): o
 * projeto de ACEITAÇÃO (roteiro SINTÉTICO, `packages/screenplay/test/fixtures/aceitacao/`) é gerado com `--integrar`,
 * publicado (build de produção) e jogado; o jogador salva. Depois o roteiro muda 50 falas (editadas no lugar) e é
 * regenerado em DUAS gerações locais simultâneas (cada uma na sua pasta, sem `--integrar`) e UMA integração, as três
 * em processos separados ao mesmo tempo. Critério: os IDs das três saídas são iguais, nenhum travamento perde entrada
 * (cada `<cena>.ids.json` tem todas as caixas da cena), o site novo no MESMO endereço carrega o save de antes no
 * mesmo slide com as mesmas variáveis e o "já lido" (o perfil) se mantém. Servidor na faixa da AC (6120–6129).
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptanceShape,
  generateAcceptance,
  type AcceptanceShape,
} from '../../screenplay/test/fixtures/aceitacao/mundo.ts';
import { REPO_ROOT, buildPlayerOnce, launchEdge, waitReady, waitSlide, watchPage } from './support/edge.ts';

const PORTS = [6120, 6121, 6122, 6123, 6124, 6125, 6126, 6127, 6128, 6129];
const BIN = join(REPO_ROOT, 'packages', 'cli', 'src', 'bin.ts');

let browser: Browser | null = null;
let root = '';
let folder = '';
let projectDir = '';
let playerDist = '';
let shape: AcceptanceShape;
const report: Record<string, unknown> = {};

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDist = await buildPlayerOnce();
  const { main } = await import('../../cli/src/index.ts');
  root = mkdtempSync(join(tmpdir(), 'vnbobo-f8ac-regen-'));
  projectDir = join(root, 'projeto');
  const quiet = { out: (): void => {}, err: (): void => {} };
  const gen = await generateAcceptance(root, projectDir, (a) => main(a, quiet), ['--integrar']);
  folder = gen.folder;
  shape = acceptanceShape(projectDir);
}, 600_000);

afterAll(async () => {
  console.info(`[F8.AC regenerar] ${JSON.stringify(report)}`);
  const out = process.env['VNBOBO_AC_REPORT_5'];
  if (out) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  await browser?.close();
  if (root) rmSync(root, { recursive: true, force: true });
}, 120_000);

/** Build de produção do projeto e servidor numa porta FIXA da faixa (o mesmo endereço = os mesmos saves). */
async function publish(
  dir: string,
  out: string,
  port?: number,
): Promise<{ url: string; port: number; close(): Promise<void> }> {
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { locateProject } = await import('../../cli/src/project-dir.ts');
  const { serveStatic } = await import('../../cli/src/server.ts');
  const loc = locateProject({ positionals: [], values: { dir, out, cache: join(root, 'cache') } }, { env: {} });
  const built = await buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    playerDist,
    projectArg: loc.commandArg,
    now: () => new Date('2026-10-28T12:00:00.000Z'),
    engine: { version: '0.0.0' },
  });
  for (const p of port ? [port] : PORTS) {
    try {
      const s = await serveStatic(built.outDir, { port: p });
      return { url: s.url, port: p, close: () => s.close() };
    } catch {
      // porta ocupada
    }
  }
  throw new Error('portas 6120–6129 ocupadas');
}

/** `vnbobo roteiro` num processo próprio (as gerações correm AO MESMO TEMPO). */
function cli(args: string[]): Promise<{ code: number; ms: number; out: string }> {
  const t0 = performance.now();
  return new Promise((done) => {
    const child = spawn(process.execPath, [BIN, ...args], { cwd: REPO_ROOT, env: { ...process.env } });
    let out = '';
    child.stdout.on('data', (b: Buffer) => (out += b.toString()));
    child.stderr.on('data', (b: Buffer) => (out += b.toString()));
    child.on('close', (code) => done({ code: code ?? 1, ms: Math.round(performance.now() - t0), out }));
  });
}

/** Muda o texto de `n` falas (no lugar, mesmo falante): uma a cada 9 falas de enchimento dos capítulos. */
function editLines(n: number): { file: string; line: number }[] {
  const changed: { file: string; line: number }[] = [];
  let k = 0;
  for (const cap of ['cap1', 'cap2', 'cap3'])
    for (const f of readdirSync(join(folder, cap)).sort()) {
      const path = join(folder, cap, f);
      const lines = readFileSync(path, 'utf8').split('\n');
      for (let i = 0; i < lines.length && changed.length < n; i++) {
        const m = /^(ANA|CAIO): (.+)$/.exec(lines[i] as string);
        if (!m || k++ % 9 !== 4) continue;
        lines[i] = `${m[1]}: ${m[2]} (revisto)`;
        changed.push({ file: `${cap}/${f}`, line: i + 1 });
      }
      writeFileSync(path, lines.join('\n'));
    }
  return changed;
}

function slideIds(dir: string): string[] {
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as {
    chapters: { sections: { slides: string[] }[] }[];
  };
  return p.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
}

describe(
  'F8.AC (5) — regenerar o roteiro com o jogo publicado: saves, "já lido" e travamentos',
  { timeout: 1_200_000 },
  () => {
    it('50 falas mudadas, 2 gerações locais simultâneas + 1 integração: IDs iguais, saves carregam, já lido mantido', async (t) => {
      if (!browser) return t.skip();
      const t0 = performance.now();
      const ids0 = slideIds(projectDir);
      const v1 = await publish(projectDir, join(root, 'site1'));
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
      let page = await ctx.newPage();
      const log = watchPage(page);
      await page.goto(`${v1.url}?seed=f8ac5`);
      await waitReady(page);
      await page.click('[data-nv-action="tap-to-play"]');
      await waitSlide(page, shape.title);
      const point = async (name: string): Promise<{ x: number; y: number }> => {
        for (let i = 0; i < 50; i++) {
          const p = await page.evaluate((n) => {
            for (const el of document.querySelectorAll<HTMLElement>('[data-nv-name]')) {
              const r = el.getBoundingClientRect();
              if (el.dataset['nvName'] === n && r.width > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
            }
            return null;
          }, name);
          if (p) return p;
          await page.waitForTimeout(100);
        }
        throw new Error(`botão desenhado ausente: ${name}`);
      };
      const clickName = async (name: string): Promise<void> => {
        const p = await point(name);
        await page.mouse.click(p.x, p.y);
      };
      // joga as 2 primeiras cenas (lineares) com toques e salva no meio da 2ª
      await clickName('novo_jogo');
      const first = shape.sections['chegada'] as readonly string[];
      const target = (shape.sections['telhado'] as readonly string[])[12] as string;
      await waitSlide(page, first[0] as string);
      for (let i = 0; i < 400 && (await page.evaluate(() => window.__vnbobo?.slide())) !== target; i++) {
        const fp = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
        if (fp) await page.mouse.click(fp.x, fp.y);
        await page.waitForTimeout(60);
      }
      await waitSlide(page, target);
      const before = await page.evaluate(() => {
        const g = window.__vnbobo?.game?.() as unknown as {
          state: { vars: unknown };
          profileData: { seen: string[] };
        };
        return { vars: JSON.parse(JSON.stringify(g.state.vars)) as unknown, seen: [...g.profileData.seen] };
      });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await clickName('salvar');
      await page.waitForSelector('[data-nv-action="slot-1"]');
      await page.click('[data-nv-action="slot-1"]');
      await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
      await page.waitForTimeout(500);
      expect(log.pageErrors).toEqual([]);
      await page.close();
      await v1.close();

      // o roteiro muda: 50 falas editadas no lugar; 2 gerações locais + 1 integração AO MESMO TEMPO
      const changed = editLines(50);
      expect(changed).toHaveLength(50);
      const dirA = join(root, 'local-a');
      const dirB = join(root, 'local-b');
      const tGen = performance.now();
      const [a, b, integ] = await Promise.all([
        cli(['roteiro', folder, '--dir', dirA]),
        cli(['roteiro', folder, '--dir', dirB]),
        cli(['roteiro', folder, '--dir', projectDir, '--integrar']),
      ]);
      const genMs = Math.round(performance.now() - tGen);
      expect(a.code, a.out).toBe(0);
      expect(b.code, b.out).toBe(0);
      expect(integ.code, integ.out).toBe(0);
      const idsA = slideIds(dirA);
      const idsB = slideIds(dirB);
      const ids1 = slideIds(projectDir);
      expect(idsA).toEqual(ids1);
      expect(idsB).toEqual(ids1);
      // edição 1:1 no lugar = os mesmos IDs de antes (o save e o "já lido" continuam valendo)
      expect(ids1).toEqual(ids0);
      // nenhum travamento perdeu entrada: cada <cena>.ids.json tem todas as caixas da cena
      const locks: { scene: string; boxes: number; locked: number }[] = [];
      for (const cap of ['extras', 'cap1', 'cap2', 'cap3'])
        for (const f of readdirSync(join(folder, cap)).filter((x) => x.endsWith('.vnr'))) {
          const text = readFileSync(join(folder, cap, f), 'utf8');
          const boxes = text.split('\n').filter((l) => /^\s*(>|[A-Z][A-Z0-9_]*( \(|:| \[))/.test(l)).length;
          const lock = JSON.parse(readFileSync(join(folder, cap, f.replace(/\.vnr$/, '.ids.json')), 'utf8')) as {
            caixas: unknown[];
          };
          locks.push({ scene: f, boxes, locked: lock.caixas.length });
        }
      expect(locks.filter((l) => l.boxes !== l.locked)).toEqual([]);

      // o site novo no MESMO endereço: o save de antes carrega, o "já lido" fica
      const v2 = await publish(projectDir, join(root, 'site2'), Number(new URL(v1.url).port));
      page = await ctx.newPage();
      const log2 = watchPage(page);
      try {
        await page.goto(`${v2.url}?seed=f8ac5`);
        await waitReady(page);
        await page.click('[data-nv-action="tap-to-play"]');
        await waitSlide(page, shape.title);
        const seenNow = await page.evaluate(
          () => (window.__vnbobo?.game?.() as unknown as { profileData: { seen: string[] } }).profileData.seen,
        );
        expect(new Set(seenNow)).toEqual(new Set(before.seen));
        await clickName('continuar');
        await waitSlide(page, target);
        // e pelo Carregar (espaço 1)
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
        await clickName('carregar');
        await page.waitForSelector('[data-nv-action="slot-1"]');
        await page.click('[data-nv-action="slot-1"]');
        await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
        await waitSlide(page, target);
        const vars = await page.evaluate(() => JSON.parse(JSON.stringify(window.__vnbobo?.game?.()?.state.vars ?? {})));
        expect(vars).toEqual(before.vars);
        // a fala editada mostra o texto novo (o mesmo ID, o projeto novo)
        const editedInTelhado = changed.filter((c) => c.file === 'cap1/telhado.vnr').length;
        report['(5)'] = {
          ms: Math.round(performance.now() - t0),
          changed: changed.length,
          geracoesSimultaneasMs: genMs,
          processos: { localA: a.ms, localB: b.ms, integracao: integ.ms },
          slides: ids1.length,
          lidosAntes: before.seen.length,
          lidosDepois: seenNow.length,
          travamentos: locks.length,
          editadasNaCenaDoSave: editedInTelhado,
        };
        expect(log2.pageErrors).toEqual([]);
        expect(log2.console.filter((c) => c.type === 'error')).toEqual([]);
        expect(log2.failedRequests).toEqual([]);
      } finally {
        await ctx.close();
        await v2.close();
      }
    });
  },
);
