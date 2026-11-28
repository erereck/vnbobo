// @vitest-environment node
/**
 * I1 (F7) no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`): o Worker de importação no BUILD DE
 * PRODUÇÃO (vite, numa pasta temporária), hospedado por uma página de teste servida em 127.0.0.1 (sem tocar no
 * editor). É a MEDIDA do marco 1 = go/no-go do caminho do Worker (PLANO_F7 I1, F7_DESENHO §11):
 *
 *   - sintético (sempre que ligado): bundle ≤ 250 KB gzip e 0 perfis dos jogos; Worker = núcleo no Node (mesmos
 *     arquivos); pasta de dados por um `FileSystemDirectoryHandle` DE VERDADE (OPFS da origem — o seletor de pasta não
 *     é automatizável);
 *   - dados reais (skipIf sem o catálogo): ep2 e o SUB inteiro (menu + 3 capítulos + `Data/`, pela PASTA DO JOGO num
 *     `<input webkitdirectory>`), JANTAR; tempo = só a importação, mediana de 3, Node e Edge NA MESMA RODADA
 *     (alternados); memória do Edge = `PrivateMemorySize64` do renderizador da aba (pid pelo CDP), a cada 250 ms,
 *     menos a linha de base antes de escolher a pasta; Node = `maxRSS` de um processo só da importação. Tetos (um
 *     limiar só): ep2 ≤ 2× o Node e ≤ 1 GiB; SUB ≤ 2× e ≤ 1,25 GiB; JANTAR ≤ 2×. Também: o Worker = o Node (ep2),
 *     cancelar ≤ 1 s, sink HTTP com o SHA-256 de cada asset conferido, original intacto (sha256 + data antes = depois).
 *
 * OPT-IN (`VNBOBO_E2E_I1=1`, ~8 min; `VNBOBO_E2E_I1_ROUNDS` muda as 3 rodadas): é MEDIDA, não conferência — no
 * portão fica PULADO sem a variável (projeto `importer-e2e`, `vitest.e2e.config.ts`, desde o fechamento da F7; como o
 * `e2e-f5` do runtime). Resultado em `local/.cache/i1/measure.json` (privado). Sem Edge, pulado.
 *   VNBOBO_E2E_I1=1 npx vitest run --project importer-e2e packages/importer/test/e2e-worker-real.test.ts
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { assertValidPatchFile, type MacroRuleProfile, type PatchFile } from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bufferByteSource, importProject as importCore, memoryDataDir, projectFiles } from '../src/core.ts';
import { NODE_DIGEST, loadBuiltinProfile } from '../src/index.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import {
  REPO_ROOT,
  buildImporterWorker,
  filesUnder,
  fingerprint,
  nodeImportChild,
  rendererPid,
  sampleMemory,
  startHarness,
  type Harness,
  type NodeImportConfig,
  type WorkerBuild,
} from './e2e/worker-harness.ts';
import { generateDataDir, generatePptx, syntheticProfile } from './gen/pptx.ts';

const ENABLED = process.env['VNBOBO_E2E_I1'] === '1';
const ROUNDS = Math.max(1, Number(process.env['VNBOBO_E2E_I1_ROUNDS'] ?? 3));
const NOW_ISO = '2026-10-17T12:00:00.000Z';
const GiB = 1024 ** 3;
const MiB = 1024 ** 2;

let browserForSynth: Browser | null = null;
let build: WorkerBuild | null = null;
let harness: Harness | null = null;
let tmp = '';
const results: Record<string, unknown> = { date: new Date().toISOString(), rounds: ROUNDS };

async function launchEdge(): Promise<Browser | null> {
  try {
    const { chromium } = await import('playwright-core');
    return await chromium.launch({ channel: 'msedge', headless: true });
  } catch {
    return null;
  }
}

beforeAll(async () => {
  if (!ENABLED) return;
  browserForSynth = await launchEdge();
  if (!browserForSynth) return;
  tmp = mkdtempSync(join(tmpdir(), 'vnbobo-i1-e2e-'));
  build = await buildImporterWorker(join(tmp, 'build'));
  harness = await startHarness(build.dir);
}, 300_000);

afterAll(async () => {
  await browserForSynth?.close();
  await harness?.close();
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  if (ENABLED && Object.keys(results).length > 2) {
    const dir = join(REPO_ROOT, 'local', '.cache', 'i1');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'measure.json'), `${JSON.stringify(results, null, 2)}\n`);
  }
}, 120_000);

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64');
const noDuration = (t: string): string =>
  t.replace(/"durationMs": \d+/g, '"durationMs": 0').replace(/[\d.,\s]+ ms<\/p>/g, '0 ms</p>');
const sha = (t: string): string => createHash('sha256').update(t).digest('hex');

describe.skipIf(!ENABLED)('Worker de importação no Edge — sintético', () => {
  it('bundle de produção do Worker ≤ 250 KB gzip e sem os perfis dos jogos', () => {
    if (!build) return;
    results['bundle'] = build;
    expect(build.gzipBytes).toBeLessThanOrEqual(250 * 1024);
    expect(build.profileScan.checked).toBeGreaterThan(30);
    expect(build.profileScan.found).toBe(0);
  });

  it(
    'pacote sintético no Worker = núcleo no Node; pasta de dados por handle de verdade (OPFS)',
    { timeout: 120_000 },
    async () => {
      if (!browserForSynth || !harness) return;
      const gen = generatePptx({ slides: 40, seed: 77, audioEvery: 5, audioBytes: 32 * 1024 });
      const data = generateDataDir(77, 6);
      const options = { projectId: 'sint', title: 'Sintético', profile: syntheticProfile(), nowIso: NOW_ISO };
      const page = await browserForSynth.newPage();
      try {
        await page.goto(harness.url);
        const cfg = JSON.stringify({
          options,
          pptx: b64(gen.bytes),
          dataFiles: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, b64(v)])),
        });
        const r = (await page.evaluate(
          (json: string) =>
            (globalThis as unknown as { __runWithOpfs(c: unknown): Promise<unknown> }).__runWithOpfs(JSON.parse(json)),
          cfg,
        )) as { ok: boolean; error?: string; files: Record<string, string>; assets: number; stats: { digest: string } };
        expect(r.error).toBeUndefined();
        expect(r.ok).toBe(true);
        expect(r.stats.digest).toBe('subtle');
        const direct = await importCore({
          projectId: 'sint',
          title: 'Sintético',
          profile: syntheticProfile(),
          now: () => new Date(NOW_ISO),
          sources: [{ chapter: 'c1', name: 'jogo.pptx', bytes: bufferByteSource(gen.bytes) }],
          dataDir: memoryDataDir('Data', data),
          digest: NODE_DIGEST,
        });
        const want = projectFiles(direct);
        expect(Object.keys(r.files)).toEqual(want.map((f) => f.path));
        for (const f of want) expect(noDuration(r.files[f.path] as string), f.path).toBe(noDuration(f.text));
        expect(direct.project.tables).toHaveLength(1);
        results['synthetic'] = { slides: 40, assets: r.assets, files: want.length };
      } finally {
        await page.close();
      }
    },
  );
});

// ---------------------------------------------------------------------------
// Dados reais
// ---------------------------------------------------------------------------

interface CatalogGame {
  title: string;
  profile: string;
  dataDir?: string;
  sources: { chapter: string; title?: string; file: string }[];
}
const CATALOG = join(REPO_ROOT, 'local', 'games.json');
const catalog: Record<string, CatalogGame> = existsSync(CATALOG)
  ? (JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<string, CatalogGame>)
  : {};
const sub = catalog['subteste'];
const jantar = catalog['jantar'];
const HAS_REAL =
  !!sub?.dataDir &&
  existsSync(sub.dataDir) &&
  sub.sources.every((s) => existsSync(s.file)) &&
  !!jantar?.sources.every((s) => existsSync(s.file));

function patchesOf(id: string): { dir: string; files: PatchFile[] } | undefined {
  const dir = join(REPO_ROOT, 'local', 'projects', id, 'patches');
  if (!existsSync(dir)) return undefined;
  const files = readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((n) => assertValidPatchFile(JSON.parse(readFileSync(join(dir, n), 'utf8'))));
  return { dir, files };
}

interface Case {
  name: string;
  /** Pasta escolhida no `<input webkitdirectory>` (jogo de vários arquivos) ou arquivo solto. */
  pick: { dir: string } | { files: string[] };
  chapters: { chapter: string; title?: string; path: string }[];
  dataDir?: string;
  profile: MacroRuleProfile;
  node: NodeImportConfig;
  patches?: PatchFile[];
  only?: Record<string, number[]>;
  maxMemory?: number;
}

const ALL_SLIDES = Array.from({ length: 5000 }, (_, i) => i + 1);

function subCase(name: string, only?: Record<string, number[]>): Case {
  const game = sub as CatalogGame;
  const gameDir = dirname(game.dataDir as string);
  const patches = patchesOf('subteste');
  return {
    name,
    pick: { dir: gameDir },
    chapters: game.sources.map((s) => ({
      chapter: s.chapter,
      ...(s.title ? { title: s.title } : {}),
      path: relative(gameDir, s.file).replace(/\\/g, '/'),
    })),
    dataDir: basename(game.dataDir as string),
    profile: loadProfile('subteste'),
    ...(patches ? { patches: patches.files } : {}),
    ...(only ? { only } : {}),
    node: {
      projectId: 'subteste',
      title: game.title,
      sources: game.sources,
      dataDir: game.dataDir as string,
      profile: 'subteste',
      ...(patches ? { patchesDir: patches.dir } : {}),
      ...(only ? { only } : {}),
      nowIso: NOW_ISO,
    },
  };
}

function jantarCase(): Case {
  const game = jantar as CatalogGame;
  const patches = patchesOf('jantar');
  return {
    name: 'jantar',
    pick: { files: game.sources.map((s) => s.file) },
    chapters: game.sources.map((s) => ({
      chapter: s.chapter,
      ...(s.title ? { title: s.title } : {}),
      path: basename(s.file),
    })),
    profile: loadBuiltinProfile('generic'),
    ...(patches ? { patches: patches.files } : {}),
    node: {
      projectId: 'jantar',
      title: game.title,
      sources: game.sources,
      profile: 'generic',
      ...(patches ? { patchesDir: patches.dir } : {}),
      nowIso: NOW_ISO,
    },
  };
}

interface EdgeRun {
  ok: boolean;
  error?: string;
  ms: number;
  workerMs?: number;
  slides?: number;
  assets: number;
  assetBytes: number;
  maxInflight: number;
  stats?: {
    media: { maxRetained: number; puts: number; putBytes: number; reread: number };
    data?: unknown;
    digest: string;
  };
  cancelled?: string;
  cancelMs?: number;
  fileHashes?: Record<string, string>;
  memory: { baselineMiB: number; peakMiB: number; deltaMiB: number; browserPeakMiB: number; samples: number };
}

/** Uma importação no Edge (navegador NOVO por rodada), com a memória do renderizador amostrada. */
async function edgeRun(
  c: Case,
  extra: { sink?: 'ack' | 'http'; keepFiles?: boolean; cancelAt?: number } = {},
): Promise<EdgeRun> {
  const browser = await launchEdge();
  if (!browser || !harness) throw new Error('Edge indisponível');
  try {
    const page: Page = await browser.newPage();
    await page.goto(harness.url);
    const pids = await rendererPid(browser, page);
    const mem = sampleMemory(pids);
    await new Promise((r) => setTimeout(r, 1500));
    const baseline = mem.median(0, mem.elapsed());
    if ('dir' in c.pick) await page.setInputFiles('#dir', c.pick.dir);
    else await page.setInputFiles('#files', c.pick.files);
    const tStart = mem.elapsed();
    const cfg = JSON.stringify({
      options: {
        projectId: c.node.projectId,
        title: c.node.title,
        profile: c.profile,
        ...(c.patches ? { patches: c.patches } : {}),
        ...(c.only ? { only: c.only } : {}),
        nowIso: NOW_ISO,
      },
      chapters: c.chapters,
      ...(c.dataDir ? { dataDir: c.dataDir } : {}),
      sink: extra.sink ?? 'ack',
      keepFiles: !!extra.keepFiles,
      ...(extra.cancelAt ? { cancelAt: extra.cancelAt } : {}),
    });
    const r = (await page.evaluate(async (json: string) => {
      const cfg = JSON.parse(json) as { keepFiles: boolean };
      const w = globalThis as unknown as { __runImport(c: unknown): Promise<Record<string, unknown>> };
      const out = await w.__runImport(cfg);
      // arquivos de texto: só o hash (normalizado: sem a duração), para comparar com o Node
      if (cfg.keepFiles && out['files']) {
        const files = out['files'] as Record<string, string>;
        const hashes: Record<string, string> = {};
        for (const [p, t] of Object.entries(files)) {
          const norm = t.replace(/"durationMs": \d+/g, '"durationMs": 0').replace(/[\d.,\s]+ ms<\/p>/g, '0 ms</p>');
          const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm));
          hashes[p] = [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
        }
        out['fileHashes'] = hashes;
      }
      delete out['files'];
      return out;
    }, cfg)) as unknown as Omit<EdgeRun, 'memory'>;
    await new Promise((res) => setTimeout(res, 600));
    await mem.stop();
    const peak = mem.peak(tStart);
    return {
      ...r,
      memory: {
        baselineMiB: Math.round(baseline / MiB),
        peakMiB: Math.round(peak.renderer / MiB),
        deltaMiB: Math.round((peak.renderer - baseline) / MiB),
        browserPeakMiB: Math.round(peak.browser / MiB),
        samples: mem.samples.length,
      },
    };
  } finally {
    await browser.close();
  }
}

/** As rodadas Node × Edge ALTERNADAS (mesma rodada, mesma carga) e o veredito do caso. */
async function measure(
  c: Case,
): Promise<{ node: number[]; edge: number[]; ratio: number; memMaxMiB: number; nodeRssMiB: number[] }> {
  const node: number[] = [];
  const nodeRss: number[] = [];
  const edge: number[] = [];
  const mem: number[] = [];
  const runs: unknown[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    const n = await nodeImportChild(c.node);
    const e = await edgeRun(c);
    expect(e.error).toBeUndefined();
    expect(e.ok).toBe(true);
    node.push(n.ms);
    nodeRss.push(n.maxRSSMiB);
    edge.push(Math.round(e.ms));
    mem.push(e.memory.deltaMiB);
    runs.push({ node: n, edge: e });
    expect(e.slides).toBe(n.slides);
    expect(e.stats?.media.maxRetained).toBeLessThanOrEqual(64 * MiB);
  }
  const ratio = median(edge) / median(node);
  const out = { node, edge, ratio: Math.round(ratio * 100) / 100, memMaxMiB: Math.max(...mem), nodeRssMiB: nodeRss };
  results[c.name] = { ...out, runs };
  return out;
}

describe.skipIf(!ENABLED || !HAS_REAL)('Worker de importação no Edge — dados reais (go/no-go do marco 1)', () => {
  const originals: string[] = [];
  let before: ReturnType<typeof fingerprint> = {};

  beforeAll(() => {
    if (!harness) return;
    originals.push(...filesUnder(dirname((sub as CatalogGame).dataDir as string)));
    originals.push(...(jantar as CatalogGame).sources.map((s) => s.file));
    before = fingerprint(originals);
  }, 300_000);

  it(
    'ep2: Worker = Node (projeto, seções, relatório sem a duração), sink HTTP confere cada asset',
    { timeout: 600_000 },
    async () => {
      if (!harness) return;
      const c = subCase('ep2', { ep2: ALL_SLIDES });
      const filesOut = join(tmp, 'node-ep2');
      await nodeImportChild({ ...c.node, filesOut });
      const sinkBefore = harness.sink.assets;
      const e = await edgeRun(c, { sink: 'http', keepFiles: true });
      expect(e.error).toBeUndefined();
      const want: Record<string, string> = {};
      for (const f of filesUnder(filesOut))
        want[relative(filesOut, f).replace(/\\/g, '/')] = sha(noDuration(readFileSync(f, 'utf8')));
      expect(Object.keys(e.fileHashes ?? {}).sort()).toEqual(Object.keys(want).sort());
      for (const [p, h] of Object.entries(want)) expect(e.fileHashes?.[p], p).toBe(h);
      expect(harness.sink.badHash).toBe(0);
      expect(harness.sink.assets - sinkBefore).toBe(e.assets);
      results['ep2-http'] = { ...e, fileHashes: Object.keys(e.fileHashes ?? {}).length };
    },
  );

  it('ep2: ≤ 2× o Node da mesma rodada e ≤ 1 GiB', { timeout: 1_200_000 }, async () => {
    if (!harness) return;
    const m = await measure(subCase('ep2', { ep2: ALL_SLIDES }));
    expect(m.ratio).toBeLessThanOrEqual(2);
    expect(m.memMaxMiB * MiB).toBeLessThanOrEqual(GiB);
  });

  it(
    'SUB inteiro (menu + 3 capítulos + Data/, pela pasta do jogo): ≤ 2× o Node e ≤ 1,25 GiB',
    { timeout: 1_800_000 },
    async () => {
      if (!harness) return;
      const m = await measure(subCase('sub'));
      expect(m.ratio).toBeLessThanOrEqual(2);
      expect(m.memMaxMiB * MiB).toBeLessThanOrEqual(1.25 * GiB);
    },
  );

  it('JANTAR: ≤ 2× o Node', { timeout: 900_000 }, async () => {
    if (!harness) return;
    const m = await measure(jantarCase());
    expect(m.ratio).toBeLessThanOrEqual(2);
  });

  it('cancelar no meio do ep2 responde em ≤ 1 s', { timeout: 300_000 }, async () => {
    if (!harness) return;
    const e = await edgeRun(subCase('ep2', { ep2: ALL_SLIDES }), { cancelAt: 300 });
    results['cancel'] = { cancelled: e.cancelled, cancelMs: e.cancelMs, workerMs: e.workerMs };
    expect(e.cancelled).toBe('message');
    expect(e.cancelMs).toBeLessThanOrEqual(1000);
  });

  it('originais intactos: sha256 + data de modificação antes = depois', { timeout: 300_000 }, () => {
    if (!harness) return;
    const after = fingerprint(originals);
    expect(Object.keys(after)).toHaveLength(originals.length);
    for (const p of originals) expect(after[p], p).toEqual(before[p]);
    results['originals'] = { files: originals.length, intact: true };
  });
});
