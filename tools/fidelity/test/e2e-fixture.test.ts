/**
 * Ponta a ponta no Edge instalado (`channel: 'msedge'`; pulado sem ele) com a fixture `minimal`
 * do formato servida pela PRÉVIA da CLI (player já construído): o comando `vnbobo fidelity`
 * inteiro e a detecção de falhas — o projeto (expectativa) diz uma coisa e o player executa
 * outra (objeto movido, oculto, sumido do projeto, animação trocada).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  validateImportReport,
  type FidelitySummary,
  type ImportReport,
  type SectionFile,
  type ShapeObject,
} from '@vnbobo/format';
import { resolvePlayerDist } from '../../../packages/cli/src/commands/build.ts';
import { fidelityCommand } from '../../../packages/cli/src/commands/fidelity.ts';
import { loadProjectDir } from '../../../packages/cli/src/config.ts';
import { vnboboPaths, type VnboboPaths } from '../../../packages/cli/src/paths.ts';
import { startPreviewServer, type PreviewServer } from '../../../packages/cli/src/server-preview.ts';
import { runFidelity, type SanityReport } from '../src/index.ts';

const FIXTURE = resolve(import.meta.dirname, '../../../packages/format/fixtures/minimal');
const root = mkdtempSync(join(tmpdir(), 'vnbobo-fidelity-e2e-'));
const paths: VnboboPaths = vnboboPaths(root);
let server: PreviewServer | null = null;
let edge = false;

beforeAll(async () => {
  try {
    const { chromium } = await import('playwright-core');
    const b = await chromium.launch({ channel: 'msedge', headless: true });
    await b.close();
    edge = true;
  } catch {
    return; // sem Edge instalado: os testes se pulam
  }
  cpSync(FIXTURE, join(paths.projects, 'minimal'), { recursive: true });
  const player = await resolvePlayerDist(vnboboPaths(), () => undefined);
  server = await startPreviewServer('minimal', { paths, port: 0, player: { static: player.dir } });
}, 240_000);

afterAll(async () => {
  await server?.close();
  rmSync(root, { recursive: true, force: true });
}, 60_000);

describe('vnbobo fidelity no Edge (fixture minimal)', () => {
  it('comando inteiro: 4 slides capturados, nenhum erro/aviso, saídas válidas e offline', async (t) => {
    if (!edge || !server) return t.skip();
    const lines: string[] = [];
    const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(`ERR ${l}`) };
    const t0 = Date.now();
    const code = await fidelityCommand('minimal', io, {
      paths,
      baseUrl: server.url,
      now: () => new Date('2026-10-13T00:00:00Z'),
    });
    const ms = Date.now() - t0;
    expect(code, lines.join('\n')).toBe(0);
    const out = join(paths.fidelity, 'minimal');
    const sanity = JSON.parse(readFileSync(join(out, 'sanity.json'), 'utf8')) as SanityReport;
    expect(sanity.run).toMatchObject({ slides: 4, captured: 4, failed: 0 });
    const bad = sanity.slides.flatMap((s) =>
      s.findings.filter((f) => f.severity !== 'info').map((f) => `${s.slideId} ${f.code}: ${f.message}`),
    );
    expect(bad).toEqual([]);
    // o typewriter do s257 foi sondado (letra a letra, executado pelo runtime do player)
    expect(sanity.slides.find((s) => s.slideId === 'demo.s257')?.effects).toEqual({ probed: 1, total: 1 });
    // sem renders nem catálogo: sem pixels, mas FidelitySummary válido para o `vnbobo report`
    const summary = JSON.parse(readFileSync(join(out, 'fidelity.json'), 'utf8')) as FidelitySummary;
    const report: ImportReport = {
      format: 'novelo-import-report/1',
      projectId: 'minimal',
      generatedAt: 'x',
      importerVersion: 'x',
      profile: 'generic',
      durationMs: 0,
      sources: [],
      chapters: [],
      warnings: [],
      macros: [],
      unresolved: [],
      fonts: [],
      weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
      fidelity: summary,
    };
    expect(validateImportReport(report).ok).toBe(true);
    expect(summary).toMatchObject({ mode: 'static', meanDiff: 0, slides: [] });
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).not.toMatch(/(src|href)="https?:/);
    expect(existsSync(join(paths.fidelity, 'index.html'))).toBe(true);
    expect(lines.join('\n')).toMatch(/0 erro\(s\), 0 aviso\(s\)/);
    // 2ª execução: tudo do cache (o player e os slides não mudaram)
    const again: string[] = [];
    await fidelityCommand(
      'minimal',
      { out: (l) => again.push(l), err: (l) => again.push(l) },
      { paths, baseUrl: server.url, transitions: false },
    );
    expect(again.join('\n')).toMatch(/4 do cache, 0 a capturar/);
    expect(ms).toBeLessThan(60_000);
  }, 300_000);

  it('detecta o que o player executa diferente do projeto (expectativa mutada × site servido)', async (t) => {
    if (!edge || !server) return t.skip();
    const loaded = loadProjectDir(join(paths.projects, 'minimal'));
    const sections = structuredClone(loaded.sections) as SectionFile[];
    const slide = (id: string) =>
      sections.flatMap((s) => s.slides).find((s) => s.id === id) as SectionFile['slides'][number];
    // (1) objeto MOVIDO 60 pt no projeto (o servido continua no lugar) → caixa desenhada longe
    (slide('demo.s256').objects[0] as { x: number }).x += 60;
    // (2) objeto que o projeto diz OCULTO e o player desenha
    (slide('demo.s259').objects[0] as ShapeObject).hidden = true;
    // (3) objeto que sumiu do projeto e continua no DOM
    slide('demo.s256').objects.splice(1, 1);
    // (4) animação TROCADA: o projeto diz "voar da esquerda" e o player faz o typewriter
    const fx = slide('demo.s257').timeline?.main[0]?.effects[0];
    if (!fx) throw new Error('fixture sem efeito no s257');
    delete fx.iterate;
    fx.presetId = 2;
    fx.behaviors = [
      { type: 'set', attr: 'style.visibility', delay: 0, dur: 1, fill: 'hold', to: 'visible' },
      {
        type: 'anim',
        attr: 'ppt_x',
        calc: 'lin',
        valueType: 'num',
        delay: 0,
        dur: 800,
        fill: 'hold',
        keyframes: [
          { t: 0, value: '0-#ppt_w/2' },
          { t: 1, value: '#ppt_x' },
        ],
      },
    ];
    const run = await runFidelity({
      projectId: 'minimal',
      baseUrl: server.url,
      rendersByChapter: {},
      outDir: join(root, 'mutado'),
      project: loaded.project,
      sections,
      transitions: false,
    });
    const by = (id: string): string[] =>
      run.sanity.slides
        .find((s) => s.slideId === id)
        ?.findings.filter((f) => f.severity !== 'info')
        .map((f) => `${f.code} ${f.objectId ?? ''}`.trim()) ?? [];
    expect(by('demo.s256')).toEqual(
      expect.arrayContaining(['render.geometry demo.s256/2', 'render.objectExtra demo.s256/3']),
    );
    expect(by('demo.s259')).toContain('render.objectExtra demo.s259/2');
    expect(by('demo.s257').some((c) => c.startsWith('anim.'))).toBe(true);
    // o slide sem mutação continua limpo
    expect(by('demo.s258')).toEqual([]);
  }, 300_000);
});
