/**
 * Roteiro da M1 (F7 — **ferramentas de imagem**) no MICROSOFT EDGE, BUILD DE PRODUÇÃO do editor com os ganchos da M1
 * aplicados NA MEMÓRIA (`F7-M1-hooks.ts`: comandos → botão da faixa, menu da imagem, assar da pasta do computador):
 *
 * A. **Peso** (pronto (e)): dois builds — SEM a M1 (o de hoje com o que já foi aplicado da M1 desfeito na memória:
 *    `m1UnhooksPlugin`) e com os ganchos — gzip do pedaço de ENTRADA e do pedaço do Worker (carregado só ao abrir a
 *    ferramenta ou ao assar as cores de uma pasta).
 * B. **Worker** (pronto (b)): imagem SINTÉTICA de 2500 × 2496 e as imagens reais ≥ 6 Mpx do SUB (CÓPIAS, só leitura;
 *    pula sem `local/`): abrir → sugestão → marca → gravar (PNG + SHA-256), mediana de 3; MEMÓRIA do Worker (CDP
 *    `Runtime.getHeapUsage` no alvo do Worker: pico amostrado de `backingStorageSize` + `usedSize`); tarefas longas
 *    da thread principal; IoU da sintética contra a máscara verdadeira. O tempo só vale com a máquina calma (régua de
 *    CPU antes, durante e depois ≤ 1,5× e ≥ 1 GiB livre); à parte, o TEMPO DE CPU da sugestão (CDP
 *    `SystemInfo.getProcessInfo`, o processo da página). Processador híbrido (esta máquina): o Edge fica preso aos
 *    núcleos P e a régua a outro núcleo P durante a etapa, com uma medida informativa nos núcleos E (`AFFINITY`).
 * C. **Janela no app** (pronto (c)): projeto sintético com a 2500 × 2496 e uma cópia de fundo real: Formatar › Imagem ›
 *    Ferramentas de Imagem › Remover Plano de Fundo… (a seção do painel) e faixa › Formato da Imagem › Remover Plano de
 *    Fundo (o botão que era "planejado") → sugestão → Marcar Áreas para Remover com o mouse →
 *    Manter Alterações (1 entrada) → Ctrl+S → recarregar → a imagem nova; menu da imagem (Shift+F10) › Restaurar
 *    Imagem Original. Tempos dentro da página e a maior tarefa longa por fase.
 * D. **Pasta do computador** (pronto (d)): o Worker assa as `colorOps` × o servidor (`sharp` + `applyColorOps`, a etapa
 *    de cor da variante) nas famílias dos jogos (cópias de `local/projects`: duotone, clrChange, biLevel, lum; + as
 *    sintéticas sempre): diferença média por canal, com os pixels semitransparentes à parte; o caminho do produto (PNG
 *    exato) e o do `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`.
 * E. **SUB em migração** (cópia; pula sem `local/`): o aviso aparece ANTES de aplicar; Ctrl+S pergunta Concluir
 *    migração ("imagens ou sons novos") → Cancelar; nada gravado (cópia e original iguais).
 * F. 0 erros de console/HTTP (fora os arquivos opcionais da persistência).
 *
 * Uso: `node packages/editor/e2e/F7-M1-remove-bg.ts [--headed] [--worker-only | --weight-only]` (`--worker-only`: só a
 * etapa B, para medir de novo com a máquina calma; `--weight-only`: só a etapa A, o peso — não abre o Edge). Saída: `local/.cache/editor/F7-M1/` (JSON + prints; cada rodada também em `runs/`).
 * Nada de `local/` vai para o repositório: só números (dimensões e tempos) saem no relatório.
 *
 * Dono: M1 (F7).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cpus, freemem, loadavg, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { applyColorOps, clrChangeToleranceFor } from '@vnbobo/assets/color-ops';
import { sniff } from '@vnbobo/assets/sniff';
import {
  imageVariantKey,
  serializeDocument,
  type AssetEntry,
  type ColorOp,
  type ImageRef,
  type Project,
} from '@vnbobo/format';
import type { Browser, CDPSession, Page } from 'playwright-core';
import { build, preview, type InlineConfig, type Plugin } from 'vite';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { decodePng, encodePng } from '../src/image-tools/png.ts';
import { nodeDeflate, nodeInflate, sharpRgba } from '../test/image-tools-support.ts';
import { circle, iou, render, star, type SynthImage } from '../test/image-tools-synth.ts';
import { editorConfig } from '../vite.config.ts';
import { m1HooksPlugin, m1UnhooksPlugin } from './F7-M1-hooks.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  waitOpened,
  watchProblems,
} from './support.ts';

const HEADED = process.argv.includes('--headed');
/** Só a etapa B (o Worker): para medir de novo quando a máquina compartilhada estiver calma (sem o build de comparação nem C/D/E). */
const WORKER_ONLY = process.argv.includes('--worker-only');
/** Só a etapa A (o peso dos dois builds) — sem o Edge. */
const WEIGHT_ONLY = process.argv.includes('--weight-only');
const REPORT = WORKER_ONLY ? 'report-worker.json' : WEIGHT_ONLY ? 'report-weight.json' : 'report.json';
const outDir = outDirFor('F7-M1');
const report: Record<string, unknown> = {
  startedAt: new Date().toISOString(),
  machine: {
    cpus: cpus().length,
    totalGiB: +(totalmem() / 2 ** 30).toFixed(1),
    freeGiB: +(freemem() / 2 ** 30).toFixed(1),
    load: loadavg(),
  },
};
const failures: string[] = [];
/** Medidas de TEMPO feitas com a máquina ocupada (sem valor — nem passa nem falha). */
const inconclusive: string[] = [];
/** Régua até 1,5× da mais rápida = máquina calma; tentativas por imagem. */
const QUIET = 1.5;
/**
 * Memória livre mínima para uma medida de tempo valer: medido em 18/10 (23h19), com 0,8 GiB livres a régua ficou "calma"
 * (1,04–1,4× da mais rápida DAQUELA rodada) e o Worker levou 1,7–1,8 s nas imagens que, às 22h04 com 1,7 GiB livres,
 * levaram 0,86 s — a máquina estava trocando memória com o disco.
 */
const MIN_FREE_GIB = 1;
const MAX_TRIES = WORKER_ONLY ? 6 : 2;
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
const LOCAL = join(REPO_ROOT, 'local', 'projects');
const SUB = join(LOCAL, 'subteste');

function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
}

/** Fração do tempo de CPU da MÁQUINA (todos os núcleos) ocupada entre duas leituras — a carga registrada. */
function cpuSnapshot(): { busy: number; total: number } {
  let busy = 0;
  let total = 0;
  for (const c of cpus()) {
    const t = c.times;
    busy += t.user + t.nice + t.sys + t.irq;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { busy, total };
}
const loadSince = (a: { busy: number; total: number }): number => {
  const b = cpuSnapshot();
  return +((b.busy - a.busy) / Math.max(1, b.total - a.total)).toFixed(2);
};

/**
 * Régua de CPU: um laço FIXO (10⁸ voltas) neste processo. A carga do Windows não basta: medido em 18/10, com a carga em
 * 20 %, o mesmo laço levou 14× mais (outro processo pesado da máquina compartilhada) e o Worker ficou ~5× mais lento.
 * A régua mostra quanto a máquina está devagar AGORA (a mais rápida da rodada = 1×).
 */
function spinMs(): number {
  const t = performance.now();
  let s = 0;
  for (let i = 0; i < 1e8; i++) s = (s + i * 7) | 0;
  if (s === 42) console.log('');
  return performance.now() - t;
}
let bestSpin = Infinity;

/** Régua CURTA (10⁷ voltas, ~10 ms) para amostrar DURANTE a medida — a de antes/depois não vê o que muda no meio. */
function spinSmallMs(): number {
  const t = performance.now();
  let s = 0;
  for (let i = 0; i < 1e7; i++) s = (s + i * 3) | 0;
  if (s === 42) console.log('');
  return performance.now() - t;
}
let bestSmall = Infinity;

/**
 * Roda `run` amostrando a régua curta a cada ~200 ms (custa ~5 % de UM núcleo; os tempos são medidos DENTRO da página,
 * então o atraso da resposta no processo do roteiro não entra). Devolve a lentidão MÉDIA durante `run` (1× = calma).
 */
async function rulerDuring<T>(run: () => Promise<T>): Promise<{ value: T; slowdown: number; samples: number }> {
  const xs: number[] = [];
  let done = false;
  const loop = (async () => {
    while (!done) {
      const ms = spinSmallMs();
      bestSmall = Math.min(bestSmall, ms);
      xs.push(ms);
      await new Promise((r) => setTimeout(r, 200));
    }
  })();
  const value = await run();
  done = true;
  await loop;
  const mean = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  return { value, slowdown: +(mean / bestSmall).toFixed(2), samples: xs.length };
}

/**
 * A máquina é COMPARTILHADA (outros agentes): antes de cada medida de tempo, espera a régua de CPU ficar a até 1,5× da
 * mais rápida da rodada E a carga (todos os núcleos, janela de 2 s) cair abaixo de `limit` — a carga só nos primeiros
 * `loadMs` (medido em 18/10: com 67–84 % de carga a régua ficou em 1,03–1,05× e o Worker mediu 0,93–1,07 s; o que
 * atrasa a medida é a CPU que SOBRA para ela, não a porcentagem) —, no máximo `maxMs`. Devolve a carga e a régua vistas
 * ao começar (registradas no relatório).
 */
async function waitQuiet(
  limit = 0.55,
  maxMs = 180_000,
  loadMs = 30_000,
): Promise<{ load: number; spin: number; slowdown: number; waitedMs: number }> {
  const t0 = performance.now();
  let load = 1;
  let spin = Infinity;
  while (performance.now() - t0 < maxMs) {
    const a = cpuSnapshot();
    await new Promise((r) => setTimeout(r, 2000));
    load = loadSince(a);
    spin = spinMs();
    bestSpin = Math.min(bestSpin, spin);
    if (spin <= QUIET * bestSpin && (load < limit || performance.now() - t0 >= loadMs)) break;
  }
  return {
    load,
    spin: r0(spin),
    slowdown: +(spin / bestSpin).toFixed(2),
    waitedMs: Math.round(performance.now() - t0),
  };
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.floor((s.length - 1) / 2)] as number) : NaN;
};
const r0 = (v: number): number => Math.round(v);
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------------------
// A. Builds
// ---------------------------------------------------------------------------

interface Bundle {
  entryGzip: number;
  /** Todos os JS do build (entrada + pedaços sob demanda + Workers), gzip somado. */
  allJsGzip: number;
  entryBytes: number;
  worker: { file: string; bytes: number; gzip: number } | null;
}

function bundleInfo(dist: string): Bundle {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entry = /<script[^>]+src="\.\/assets\/([^"]+\.js)"/.exec(html)?.[1] ?? '';
  const dir = join(dist, 'assets');
  let entryGzip = 0;
  let entryBytes = 0;
  let allJsGzip = 0;
  let worker: Bundle['worker'] = null;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const buf = readFileSync(join(dir, f));
    allJsGzip += gzipSync(buf, { level: 9 }).byteLength;
    if (f === entry) {
      entryGzip = gzipSync(buf, { level: 9 }).byteLength;
      entryBytes = buf.byteLength;
    }
    if (/image-tools\.worker/.test(f))
      worker = { file: f, bytes: buf.byteLength, gzip: gzipSync(buf, { level: 9 }).byteLength };
  }
  return { entryGzip, entryBytes, allJsGzip, worker };
}

async function buildWith(
  server: ProjectServerOptions,
  plugins: Plugin[],
): Promise<{ dist: string; ms: number; config: InlineConfig }> {
  const dist = mkdtempSync(join(tmpdir(), 'vnbobo-m1-editor-'));
  const base = editorConfig({ server, outDir: dist });
  const config: InlineConfig = {
    ...base,
    plugins: [...plugins, ...(base.plugins ?? [])],
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  };
  const t0 = performance.now();
  await build(config);
  return { dist, ms: performance.now() - t0, config };
}

// ---------------------------------------------------------------------------
// Imagens
// ---------------------------------------------------------------------------

function bigSynthetic(): SynthImage {
  return render({
    name: 'sintética 2500×2496',
    w: 2500,
    h: 2496,
    bg: { kind: 'gradient-noise', a: [214, 228, 246], b: [250, 236, 214], noise: 4, angle: 70 },
    shapes: [
      circle(1250, 1300, 760, [196, 84, 60]),
      star(1250, 1150, 300, 660, 7, [52, 66, 140]),
      circle(560, 620, 210, [90, 150, 70]),
    ],
    seed: 5,
  });
}

interface RealImage {
  label: string;
  bytes: Uint8Array;
  entry: AssetEntry;
  id: string;
}

const isCriterion = (a: AssetEntry): boolean => a.w === 2500 && a.h === 2496;

/** As imagens ≥ 6 Mpx do SUB (cópias lidas de `local/`; o rótulo é só a dimensão): duas de 2500 × 2496 e outras. */
function realBig(): RealImage[] {
  const p = join(SUB, 'project.json');
  if (!existsSync(p)) return [];
  const project = JSON.parse(readFileSync(p, 'utf8')) as Project;
  return Object.entries(project.assets)
    .filter(
      ([, a]) =>
        a.kind === 'image' && a.mime !== 'image/svg+xml' && !a.animated && (a.w ?? 0) * (a.h ?? 0) >= 6_000_000,
    )
    .sort((a, b) => Number(isCriterion(b[1])) - Number(isCriterion(a[1])) || a[0].localeCompare(b[0]))
    .filter((e, i, all) => i < 2 || !isCriterion(e[1]) || all.length < 2)
    .slice(0, 4)
    .map(([id, a]) => ({
      id,
      entry: a,
      label: `SUB ${a.w}×${a.h} ${a.mime.replace('image/', '')}${a.hasAlpha ? ' (alfa)' : ''}`,
      bytes: new Uint8Array(readFileSync(join(SUB, a.file))),
    }));
}

// ---------------------------------------------------------------------------
// Na página: bytes por rota (sem base64) e o cliente das ferramentas
// ---------------------------------------------------------------------------

const blobs = new Map<string, Uint8Array>();
const results = new Map<string, Uint8Array>();
let blobSeq = 0;

async function installRoutes(page: Page): Promise<void> {
  await page.route('**/__m1/in/*', (route) => {
    const k = decodeURIComponent(route.request().url().split('/').pop() as string);
    const b = blobs.get(k);
    return b
      ? route.fulfill({ status: 200, body: Buffer.from(b), contentType: 'application/octet-stream' })
      : route.fulfill({ status: 404 });
  });
  await page.route('**/__m1/out/*', (route) => {
    const k = decodeURIComponent(route.request().url().split('/').pop() as string);
    const body = route.request().postDataBuffer();
    if (body) results.set(k, new Uint8Array(body));
    return route.fulfill({ status: 204 });
  });
}

function put(bytes: Uint8Array): string {
  const k = `b${++blobSeq}`;
  blobs.set(k, bytes);
  return k;
}

/** Memória do Worker das ferramentas (CDP no alvo do Worker), amostrada enquanto `run` corre. */
class WorkerMemory {
  private session: string | null = null;
  private seq = 0;
  private readonly cdp: CDPSession;
  constructor(cdp: CDPSession) {
    this.cdp = cdp;
  }
  async attach(): Promise<boolean> {
    const { targetInfos } = (await this.cdp.send('Target.getTargets')) as {
      targetInfos: { type: string; url: string; targetId: string }[];
    };
    const t = targetInfos.find((x) => x.type === 'worker' && /image-tools/.test(x.url));
    if (!t) return false;
    const r = (await this.cdp.send('Target.attachToTarget', { targetId: t.targetId, flatten: false })) as {
      sessionId: string;
    };
    this.session = r.sessionId;
    return true;
  }
  /** Coleta de lixo no Worker (CDP `HeapProfiler.collectGarbage`) e a memória que sobra — a sessão fechada solta? */
  async afterGc(): Promise<number | null> {
    if (!this.session) return null;
    await this.call('HeapProfiler.collectGarbage');
    const m = await this.read();
    return m ? +((m.used + m.backing) / 2 ** 20).toFixed(1) : null;
  }
  async read(): Promise<{ used: number; backing: number } | null> {
    const r = (await this.call('Runtime.getHeapUsage')) as { usedSize: number; backingStorageSize?: number } | null;
    return r ? { used: r.usedSize, backing: r.backingStorageSize ?? 0 } : null;
  }
  private async call(method: string): Promise<unknown> {
    if (!this.session) return null;
    const sessionId = this.session;
    const id = ++this.seq;
    return new Promise((done) => {
      const timer = setTimeout(() => done(null), 2000);
      const on = (ev: { sessionId: string; message: string }): void => {
        if (ev.sessionId !== sessionId) return;
        const m = JSON.parse(ev.message) as { id: number; result?: unknown };
        if (m.id !== id) return;
        clearTimeout(timer);
        this.cdp.off('Target.receivedMessageFromTarget', on as never);
        done(m.result ?? null);
      };
      this.cdp.on('Target.receivedMessageFromTarget', on as never);
      // a sessão do alvo pode sumir (medido em 18/10: "No session with given id" no meio de uma rodada): sem leitura, a
      // próxima rodada se liga de novo (`attach`) — antes a rejeição sem dono derrubava o roteiro com o Edge aberto
      this.cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method }) }).catch(() => {
        clearTimeout(timer);
        this.cdp.off('Target.receivedMessageFromTarget', on as never);
        if (this.session === sessionId) this.session = null;
        done(null);
      });
    });
  }
  /** Pico de (heap + ArrayBuffers) durante `run` (amostra a cada ~60 ms). */
  async peakDuring<T>(run: () => Promise<T>): Promise<{ value: T; peakMiB: number | null; endMiB: number | null }> {
    let peak = 0;
    let done = false;
    const sampler = (async () => {
      while (!done) {
        const m = await this.read();
        if (m) peak = Math.max(peak, m.used + m.backing);
        await new Promise((r) => setTimeout(r, 60));
      }
    })();
    const value = await run();
    done = true;
    await sampler;
    const end = await this.read();
    if (end) peak = Math.max(peak, end.used + end.backing);
    return {
      value,
      peakMiB: this.session ? +(peak / 2 ** 20).toFixed(1) : null,
      endMiB: end ? +((end.used + end.backing) / 2 ** 20).toFixed(1) : null,
    };
  }
}

/** Arma o observador de tarefas longas (durações com o início, para atribuir às fases). */
async function armLongTasks(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __m1Long?: { start: number; dur: number }[] };
    if (w.__m1Long) return;
    w.__m1Long = [];
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__m1Long?.push({ start: e.startTime, dur: e.duration });
    }).observe({ type: 'longtask', buffered: false });
  });
}

async function longTasksSince(page: Page, t0: number): Promise<{ count: number; max: number }> {
  return page.evaluate((from) => {
    const list = ((window as unknown as { __m1Long?: { start: number; dur: number }[] }).__m1Long ?? []).filter(
      (e) => e.start >= from,
    );
    return { count: list.length, max: Math.round(Math.max(0, ...list.map((e) => e.dur))) };
  }, t0);
}

const pageNow = (page: Page): Promise<number> => page.evaluate(() => performance.now());

interface WorkerRun {
  open: number;
  suggestion: number;
  mark: number;
  encode: number;
  /** Partes da sugestão no Worker (ms). */
  parts: Record<string, number>;
  removed: number;
  tolerance: number;
  pngBytes: number;
  stats: Record<string, unknown>;
}

/** Uma rodada no Worker de verdade (pelo gancho de teste `__vnboboEditor.imageTools`). */
async function workerRun(page: Page, key: string, w: number, h: number, outKey: string | null): Promise<WorkerRun> {
  return page.evaluate(
    async ({ key, w, h, outKey }) => {
      type Client = {
        request(m: unknown): Promise<Record<string, unknown> & { type: string }>;
        newSession(): number;
        usesWorker: boolean;
      };
      const hook = (window as unknown as { __vnboboEditor: { imageTools: { client(): Client } } }).__vnboboEditor
        .imageTools;
      const client = hook.client();
      if (!client.usesWorker) throw new Error('o cliente NÃO está num Worker');
      const blob = await (await fetch(`./__m1/in/${key}`)).blob();
      const session = client.newSession();
      const preview = { maxW: 1000, maxH: 560 };
      let t = performance.now();
      const op = await client.request({ type: 'open', session, blob, preview });
      if (op.type !== 'opened') throw new Error(String(op['message']));
      const open = performance.now() - t;
      t = performance.now();
      const s1 = await client.request({
        type: 'removeBg',
        session,
        params: { tolerance: 'auto', strokes: [] },
        preview,
      });
      if (s1.type !== 'preview') throw new Error(String(s1['message']));
      const suggestion = performance.now() - t;
      (s1['bitmap'] as ImageBitmap | null)?.close();
      const stroke = {
        kind: 'remove',
        radius: Math.max(2, Math.round(Math.max(w, h) * 0.006)),
        points: [
          { x: w * 0.03, y: h * 0.03 },
          { x: w * 0.08, y: h * 0.05 },
        ],
      };
      t = performance.now();
      const s2 = await client.request({
        type: 'removeBg',
        session,
        params: { tolerance: 'auto', strokes: [stroke] },
        preview,
      });
      const mark = performance.now() - t;
      (s2['bitmap'] as ImageBitmap | null)?.close();
      // de volta à sugestão sem marca (o PNG gravado é o da sugestão — o IoU confere contra a máscara verdadeira)
      const s3 = await client.request({
        type: 'removeBg',
        session,
        params: { tolerance: 'auto', strokes: [] },
        preview,
      });
      (s3['bitmap'] as ImageBitmap | null)?.close();
      t = performance.now();
      const enc = await client.request({ type: 'encode', session });
      const encode = performance.now() - t;
      if (enc.type !== 'encoded') throw new Error(String(enc['message']));
      if (outKey) await fetch(`./__m1/out/${outKey}`, { method: 'POST', body: enc['blob'] as Blob });
      await client.request({ type: 'close', session });
      return {
        open,
        suggestion,
        mark,
        encode,
        parts: s1['ms'] as Record<string, number>,
        removed: s1['removed'] as number,
        tolerance: s1['tolerance'] as number,
        stats: s1['stats'] as Record<string, unknown>,
        pngBytes: enc['bytes'] as number,
      };
    },
    { key, w, h, outKey },
  );
}

/** CPU (s) somada dos processos de PÁGINA do Edge (o Worker mora no da página) — `null` sem o `SystemInfo` do CDP. */
async function rendererCpuS(cdp: CDPSession): Promise<number | null> {
  try {
    const r = await cdp.send('SystemInfo.getProcessInfo');
    return r.processInfo.filter((p) => p.type === 'renderer').reduce((s, p) => s + p.cpuTime, 0);
  } catch {
    return null;
  }
}

/**
 * NÚCLEOS desta máquina (i5-12450H, processador HÍBRIDO): lógicos 0–7 = 4 núcleos P (com HT), 8–11 = 4 núcleos E —
 * medido em 18/10 com o laço da régua preso a cada um: 52–67 ms nos P × 91–94 ms nos E (1,7×); o motor da sugestão no
 * Node, sintética 2500 × 2496: 1,16–1,47 s nos P × 1,56–2,43 s nos E. O Windows põe o Worker (e a régua) num ou noutro
 * sem aviso — daí rodadas "calmas" de 0,9 s e de 1,7 s com o MESMO código. A etapa B prende o Edge aos núcleos P 0–2
 * (lógicos 0–5: o que uma janela em primeiro plano ganha com a máquina livre) e a régua ao núcleo P 3 (lógico 6, fora
 * dos do Edge: não disputa o mesmo núcleo físico); à parte, uma medida com o Edge preso aos núcleos E (informativa).
 * Outra máquina = sem afinidade (o Windows decide, como antes).
 */
const HYBRID = process.platform === 'win32' && cpus().length === 12 && /12450H/.test(cpus()[0]?.model ?? '');
const AFFINITY = { edgeP: 0x3f, ruler: 0x40, edgeE: 0xf00, all: 0xfff } as const;

/** Prende processos (os do Edge DESTE roteiro, ou o próprio roteiro) a um conjunto de núcleos lógicos. */
function setAffinity(pids: readonly number[], mask: number): boolean {
  if (!HYBRID || !pids.length) return false;
  const ids = pids.filter((p) => Number.isInteger(p) && p > 0).join(',');
  const r = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `$ok = 0; foreach ($id in @(${ids})) { try { (Get-Process -Id $id -ErrorAction Stop).ProcessorAffinity = ${mask}; $ok++ } catch {} }; $ok`,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return r.status === 0 && Number(r.stdout.trim()) > 0;
}

/** Os processos do Edge deste roteiro (navegador, páginas, GPU, utilitários), pelo CDP. */
async function edgePids(cdp: CDPSession): Promise<number[]> {
  try {
    const r = await cdp.send('SystemInfo.getProcessInfo');
    return r.processInfo.map((p) => p.id);
  } catch {
    return [];
  }
}

/** A régua mais rápida de novo (depois de mudar a afinidade a de antes não vale). */
function resetRuler(): void {
  bestSpin = Infinity;
  bestSmall = Infinity;
  for (let k = 0; k < 5; k++) bestSpin = Math.min(bestSpin, spinMs());
  for (let k = 0; k < 20; k++) bestSmall = Math.min(bestSmall, spinSmallMs());
}

/**
 * TEMPO DE CPU de uma sugestão (abrir e fechar ficam de fora): a CPU gasta pelo processo da página enquanto o Worker
 * calcula. Outro processo tomando a máquina compartilhada atrasa o RELÓGIO, não a CPU gasta — é a evidência do (b)
 * quando o relógio fica "SEM MEDIDA". Inclui as threads auxiliares do V8 (coleta concorrente) e a thread principal
 * (parada, sem tarefa longa): um TETO do trabalho do Worker. Mediana de `n`.
 */
async function suggestionCpu(
  page: Page,
  cdp: CDPSession,
  key: string,
  n = 3,
): Promise<{ cpuMs: number; wallMs: number; runs: { cpuMs: number; wallMs: number }[] } | null> {
  const runs: { cpuMs: number; wallMs: number }[] = [];
  for (let k = 0; k < n; k++) {
    await page.evaluate(async (key) => {
      type Client = { request(m: unknown): Promise<Record<string, unknown> & { type: string }>; newSession(): number };
      const w = window as unknown as {
        __vnboboEditor: { imageTools: { client(): Client } };
        __m1CpuSession?: number;
      };
      const client = w.__vnboboEditor.imageTools.client();
      const blob = await (await fetch(`./__m1/in/${key}`)).blob();
      const session = client.newSession();
      const op = await client.request({ type: 'open', session, blob, preview: { maxW: 1000, maxH: 560 } });
      if (op.type !== 'opened') throw new Error(String(op['message']));
      w.__m1CpuSession = session;
    }, key);
    const c0 = await rendererCpuS(cdp);
    const wallMs = await page.evaluate(async () => {
      type Client = { request(m: unknown): Promise<Record<string, unknown> & { type: string }> };
      const w = window as unknown as {
        __vnboboEditor: { imageTools: { client(): Client } };
        __m1CpuSession?: number;
      };
      const client = w.__vnboboEditor.imageTools.client();
      const t = performance.now();
      const s1 = await client.request({
        type: 'removeBg',
        session: w.__m1CpuSession,
        params: { tolerance: 'auto', strokes: [] },
        preview: { maxW: 1000, maxH: 560 },
      });
      const ms = performance.now() - t;
      if (s1.type !== 'preview') throw new Error(String(s1['message']));
      (s1['bitmap'] as ImageBitmap | null)?.close();
      return ms;
    });
    const c1 = await rendererCpuS(cdp);
    await page.evaluate(async () => {
      type Client = { request(m: unknown): Promise<unknown> };
      const w = window as unknown as {
        __vnboboEditor: { imageTools: { client(): Client } };
        __m1CpuSession?: number;
      };
      await w.__vnboboEditor.imageTools.client().request({ type: 'close', session: w.__m1CpuSession });
      delete w.__m1CpuSession;
    });
    if (c0 === null || c1 === null) return null;
    runs.push({ cpuMs: r0((c1 - c0) * 1000), wallMs: r0(wallMs) });
  }
  return {
    cpuMs: median(runs.map((r) => r.cpuMs)),
    wallMs: median(runs.map((r) => r.wallMs)),
    runs,
  };
}

// ---------------------------------------------------------------------------
// C. Projeto sintético
// ---------------------------------------------------------------------------

const FIXTURE_DIR = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal');
const FIXTURE_ASSET = 'b0bddbff73a4d537';
const LOGO_SLIDE = 'demo.s256';
const LOGO = 'demo.s256/2';
const REAL_SLIDE = 'demo.s257';
const REAL_OBJ = 'demo.s257/50';

/** `local/m1` numa raiz temporária: a fixture `minimal` com o logo = a sintética grande e (se houver) uma cópia real. */
function writeSyntheticProject(
  root: string,
  bigPng: Uint8Array,
  real: RealImage | null,
): { dir: string; big: string; realId: string | null } {
  const dir = join(root, 'm1');
  mkdirSync(join(dir, 'chapters', 'demo'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const big = sha(bigPng).slice(0, 16);
  const project = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8').replaceAll(FIXTURE_ASSET, big),
  ) as Project;
  project.id = 'm1';
  Object.assign(project.assets[big] as AssetEntry, {
    bytes: bigPng.length,
    w: 2500,
    h: 2496,
    originalName: 'sintetica.png',
  });
  const section = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'chapters', 'demo', 'main.json'), 'utf8').replaceAll(FIXTURE_ASSET, big),
  ) as {
    slides: { id: string; objects: unknown[] }[];
  };
  // a imagem no slide sem corte (o PNG inteiro aparece) e grande no palco
  const logo = section.slides[0]?.objects.find((o) => (o as { id: string }).id === LOGO) as {
    image: Record<string, unknown>;
    x: number;
    y: number;
    w: number;
    h: number;
  };
  Object.assign(logo, { x: 280, y: 40, w: 460, h: 459 });
  logo.image = { asset: big };
  let realId: string | null = null;
  if (real) {
    const ext = real.entry.file.split('.').pop() as string;
    realId = sha(real.bytes).slice(0, 16);
    project.assets[realId] = {
      ...real.entry,
      file: `assets/${realId}.${ext}`,
      originalName: `fundo.${ext}`,
      origin: [{ file: `fundo.${ext}` }],
    };
    writeFileSync(join(dir, 'assets', `${realId}.${ext}`), real.bytes);
    section.slides[1]?.objects.push({
      id: REAL_OBJ,
      name: 'Fundo real',
      kind: 'image',
      x: 300,
      y: 40,
      w: 460,
      h: Math.round((460 * (real.entry.h ?? 1)) / (real.entry.w ?? 1)),
      image: { asset: realId },
    });
  }
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'demo', 'main.json'), serializeDocument(section));
  writeFileSync(join(dir, 'assets', `${big}.png`), bigPng);
  return { dir, big, realId };
}

interface DocInfo {
  asset: string;
  past: number;
  undo: string | null;
  derived: string | null;
  dirty: boolean;
}

async function docInfo(page: Page, slide: string, id: string): Promise<DocInfo> {
  return page.evaluate(
    ([slide, id]) => {
      type O = { id: string; kind: string; image?: { asset: string }; children?: O[] };
      type S = {
        doc: {
          slides: Record<string, { objects: O[] }>;
          project: { assets: Record<string, { origin?: { part?: string }[] }> };
        } | null;
        history: { past: unknown[] };
        undoLabel(): string | null;
        isDirty(): boolean;
      };
      const s = (window as unknown as { __vnboboEditor: { store: { getState(): S } } }).__vnboboEditor.store.getState();
      const find = (list: O[]): O | undefined => {
        for (const o of list) {
          if (o.id === id) return o;
          const c = o.children ? find(o.children) : undefined;
          if (c) return c;
        }
        return undefined;
      };
      const asset = find(s.doc?.slides[slide]?.objects ?? [])?.image?.asset ?? '';
      const part =
        s.doc?.project.assets[asset]?.origin?.find((o) => o.part?.startsWith('novelo-derived:'))?.part ?? null;
      return { asset, past: s.history.past.length, undo: s.undoLabel(), derived: part, dirty: s.isDirty() };
    },
    [slide, id] as const,
  );
}

async function selectObject(page: Page, slide: string, id: string): Promise<void> {
  await page.evaluate(
    ([sl, id]) => {
      type St = { getState(): { select(s: unknown): void; setView(v: unknown): void } };
      const st = (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store.getState();
      st.select({ slide: sl, slides: [sl], objects: [id] });
      st.setView({ focus: 'canvas', ribbonTab: 'pictureFormat' });
    },
    [slide, id] as const,
  );
}

/**
 * Cronômetro DENTRO da página: do 1º `start` (clique/soltar o botão) até a janela ficar pronta de novo (`ready`,
 * depois de ter passado por "calculando") ou sumir (`closed`). Sem a ida e volta do Playwright.
 */
async function armPhase(page: Page, start: 'click' | 'pointerup', done: 'ready' | 'closed'): Promise<void> {
  await page.evaluate(
    ({ start, done }) => {
      const w = window as unknown as { __m1Phase?: { t0: number; t1: number; busy: boolean } };
      const ph = { t0: 0, t1: 0, busy: false };
      w.__m1Phase = ph;
      document.addEventListener(start, () => void (ph.t0 ||= performance.now()), { capture: true, once: true });
      const test = (): void => {
        if (!ph.t0 || ph.t1) return;
        const el = document.querySelector('[data-image-tool]');
        const state = el?.getAttribute('data-image-tool-state');
        if (state === 'busy' || state === 'loading') ph.busy = true;
        const ok =
          done === 'closed'
            ? !el
            : ph.busy &&
              state === 'ready' &&
              /(sai|transparente)/.test(el?.querySelector('[data-image-tool-status]')?.textContent ?? '');
        if (ok) {
          ph.t1 = performance.now();
          mo.disconnect();
        }
      };
      const mo = new MutationObserver(test);
      mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    },
    { start, done },
  );
}

async function readPhase(page: Page, timeout = 120_000): Promise<{ ms: number; t0: number }> {
  await page.waitForFunction(() => !!(window as unknown as { __m1Phase?: { t1: number } }).__m1Phase?.t1, null, {
    timeout,
  });
  return page.evaluate(() => {
    const ph = (window as unknown as { __m1Phase: { t0: number; t1: number } }).__m1Phase;
    return { ms: ph.t1 - ph.t0, t0: ph.t0 };
  });
}

/**
 * Abre o Remover Plano de Fundo pela SEÇÃO do painel Formatar › Imagem (`pane`) ou pelo botão da FAIXA (`ribbon`,
 * Formato da Imagem) — os dois atrás dos ganchos — e espera a sugestão. Tempo do clique à prévia, na página.
 */
async function openRemoveBg(
  page: Page,
  via: 'pane' | 'ribbon',
  timeout = 120_000,
): Promise<{ ms: number; status: string; long: { count: number; max: number } }> {
  let btn;
  if (via === 'pane') {
    await page.evaluate(() => {
      type St = { getState(): { setView(v: unknown): void } };
      (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store
        .getState()
        .setView({ taskPane: 'format' });
    });
    const pane = page.getByTestId('format-pane');
    await pane.waitFor({ timeout: 30_000 });
    await pane.locator('[data-format-tab="picture"]').click();
    btn = pane.locator('[data-command="picture.removeBackground"]');
  } else btn = page.getByTestId('ribbon').locator('[data-command="picture.removeBackground"]:visible').first();
  await btn.waitFor({ timeout: 30_000 });
  await armPhase(page, 'click', 'ready');
  await btn.click();
  const { ms, t0 } = await readPhase(page, timeout);
  return {
    ms,
    status: (await page.locator('[data-image-tool-status]').textContent()) ?? '',
    long: await longTasksSince(page, t0),
  };
}

// ---------------------------------------------------------------------------
// D. Cores da pasta × servidor
// ---------------------------------------------------------------------------

interface BakeCase {
  label: string;
  family: string;
  bytes: Uint8Array;
  ops: ColorOp[];
}

/** As famílias de `colorOps` dos jogos: até 3 imagens por família (≤ 3 Mpx), lidas de `local/projects` (cópias). */
function realBakeCases(): BakeCase[] {
  const out: BakeCase[] = [];
  for (const id of ['subteste', 'jantar']) {
    const dir = join(LOCAL, id);
    if (!existsSync(join(dir, 'project.json'))) continue;
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const refs = new Map<string, ImageRef>();
    const walk = (o: unknown): void => {
      if (Array.isArray(o)) return void o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      const r = o as Record<string, unknown>;
      if (typeof r['asset'] === 'string' && Array.isArray(r['colorOps']) && (r['colorOps'] as unknown[]).length) {
        const ref = r as unknown as ImageRef;
        refs.set(imageVariantKey(ref), { asset: ref.asset, ...(ref.colorOps ? { colorOps: ref.colorOps } : {}) });
      }
      for (const v of Object.values(r)) walk(v);
    };
    const chapters = join(dir, 'chapters');
    const files: string[] = [];
    const rec = (p: string): void => {
      for (const f of readdirSync(p)) {
        const q = join(p, f);
        if (statSync(q).isDirectory()) rec(q);
        else if (f.endsWith('.json')) files.push(q);
      }
    };
    if (existsSync(chapters)) rec(chapters);
    for (const f of files) walk(JSON.parse(readFileSync(f, 'utf8')));
    const per = new Map<string, number>();
    for (const ref of [...refs.values()].sort((a, b) => imageVariantKey(a).localeCompare(imageVariantKey(b)))) {
      const a = project.assets[ref.asset];
      if (!a || a.kind !== 'image' || a.animated || a.mime === 'image/svg+xml' || (a.w ?? 0) * (a.h ?? 0) > 3_000_000)
        continue;
      const family = (ref.colorOps ?? []).map((c) => c.op).join('+');
      const k = `${id}:${family}:${a.mime}`;
      if ((per.get(k) ?? 0) >= 2) continue;
      per.set(k, (per.get(k) ?? 0) + 1);
      out.push({
        label: `${id} ${family} ${a.mime.replace('image/', '')} ${a.w}×${a.h}${a.hasAlpha ? ' alfa' : ''}`,
        family,
        bytes: new Uint8Array(readFileSync(join(dir, a.file))),
        ops: [...(ref.colorOps ?? [])],
      });
    }
  }
  return out;
}

/** Casos SINTÉTICOS (sempre): RGBA com alfa variado nas 5 famílias do formato. */
async function syntheticBakeCases(): Promise<BakeCase[]> {
  const w = 320;
  const h = 200;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = (x * 255) / (w - 1);
      rgba[i + 1] = (y * 255) / (h - 1);
      rgba[i + 2] = ((x + y) * 7) & 255;
      rgba[i + 3] = x < w / 2 ? 255 : Math.round(((y % 50) / 49) * 255);
    }
  }
  rgba.set([255, 255, 255, 255], 0);
  const png = await encodePng(rgba, w, h, nodeDeflate);
  const fams: [string, ColorOp[]][] = [
    ['duotone', [{ op: 'duotone', dark: '#1A1040', light: '#F4E8C0' }]],
    ['clrChange', [{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' }]],
    ['biLevel', [{ op: 'biLevel', threshold: 0.5 }]],
    ['lum', [{ op: 'lum', bright: 0.15, contrast: 0.25 }]],
    ['grayscale', [{ op: 'grayscale' }]],
  ];
  return fams.map(([family, ops]) => ({ label: `sintética ${family} png 320×200 alfa`, family, bytes: png, ops }));
}

interface Diff {
  /** Média |Δ| por canal (0..255) nos pixels com alfa > 0 (RGB) + alfa em todos. */
  mean: number;
  max: number;
  /** Os mesmos só nos semitransparentes (0 < α < 255). */
  semiMean: number | null;
  semiMax: number | null;
  semi: number;
}

function diff(got: Uint8Array | Uint8ClampedArray, want: Uint8Array): Diff {
  let s = 0;
  let n = 0;
  let max = 0;
  let ss = 0;
  let sn = 0;
  let smax = 0;
  let semi = 0;
  for (let p = 0; p < want.length / 4; p++) {
    const a = want[p * 4 + 3] as number;
    const isSemi = a > 0 && a < 255;
    if (isSemi) semi++;
    for (let c = a > 0 ? 0 : 3; c < 4; c++) {
      const d = Math.abs((got[p * 4 + c] as number) - (want[p * 4 + c] as number));
      s += d;
      n++;
      max = Math.max(max, d);
      if (isSemi) {
        ss += d;
        sn++;
        smax = Math.max(smax, d);
      }
    }
  }
  return {
    mean: +(s / Math.max(1, n)).toFixed(3),
    max,
    semiMean: sn ? +(ss / sn).toFixed(3) : null,
    semiMax: sn ? smax : null,
    semi,
  };
}

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  // régua de CPU: a mais rápida de 5 voltas no começo (a máquina compartilhada varia muito)
  for (let k = 0; k < 5; k++) bestSpin = Math.min(bestSpin, spinMs());
  for (let k = 0; k < 20; k++) bestSmall = Math.min(bestSmall, spinSmallMs());
  report['cpuRuler'] = { bestMs: r0(bestSpin), loop: 1e8 };
  const reals = realBig();
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-m1-proj-'));
  const sub = existsSync(join(SUB, 'project.json')) ? copyLocalProject('subteste') : null;
  try {
    const synth = bigSynthetic();
    const bigPng = await encodePng(synth.rgba, synth.w, synth.h, nodeDeflate);
    report['synthetic'] = { w: synth.w, h: synth.h, pngBytes: bigPng.length };
    const proj = writeSyntheticProject(sub ? join(sub.dir, '..') : root, bigPng, reals[0] ?? null);
    const server: ProjectServerOptions = sub ? sub.server : { roots: { local: root } };

    // ---------------- A. peso ----------------
    const hooked = await buildWith(server, [m1HooksPlugin()]);
    report['buildMs'] = r0(hooked.ms);
    report['internalText'] = scanBuild(hooked.dist);
    check((report['internalText'] as string[]).length === 0, 'nada de texto interno no JS do build');
    const hb = bundleInfo(hooked.dist);
    if (!WORKER_ONLY) {
      // sem NADA da M1: o Pedido 2 já está no repositório (L01, W13) e é desfeito na memória só neste build
      const base = await buildWith(server, [m1UnhooksPlugin()]);
      const bb = bundleInfo(base.dist);
      rmSync(base.dist, { recursive: true, force: true });
      report['bundle'] = {
        plainEntryGzip: bb.entryGzip,
        hookedEntryGzip: hb.entryGzip,
        m1EntryGzip: hb.entryGzip - bb.entryGzip,
        plainAllJsGzip: bb.allJsGzip,
        hookedAllJsGzip: hb.allJsGzip,
        m1AllJsGzip: hb.allJsGzip - bb.allJsGzip,
        worker: hb.worker,
        plainWorker: bb.worker,
      };
      console.log(
        `[M1] bundle: entrada ${bb.entryGzip} → ${hb.entryGzip} B gzip (com os ganchos); Worker ${hb.worker?.gzip} B gzip; todo o JS ${bb.allJsGzip} → ${hb.allJsGzip} B gzip`,
      );
      check(
        hb.entryGzip - bb.entryGzip <= 30 * 1024,
        `bundle do editor + ${((hb.entryGzip - bb.entryGzip) / 1024).toFixed(1)} KB gzip com os ganchos (≤ 30 KB)`,
      );
      check(
        !!hb.worker && !bb.worker,
        `o Worker das ferramentas num pedaço à parte (${hb.worker?.gzip ?? 0} B gzip), fora do build sem a M1`,
      );
    }
    if (WEIGHT_ONLY) {
      rmSync(hooked.dist, { recursive: true, force: true });
      return;
    }

    const srv = await preview({ ...hooked.config, preview: { port: 0, strictPort: false, host: 'localhost' } });
    const addr = srv.httpServer.address();
    const port = addr && typeof addr === 'object' ? addr.port : 5176;
    const baseUrl = `http://localhost:${port}/`;
    const browser: Browser = await launchEdge({ headed: HEADED });
    try {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      const problems = watchProblems(page);
      await installRoutes(page);
      await page.goto(`${baseUrl}?project=local/m1`);
      const opened = await waitOpened(page);
      check(opened.ok, 'projeto sintético abriu');
      await armLongTasks(page);
      const cdp = await browser.newBrowserCDPSession();

      // ---------------- B. Worker ----------------
      const inputs: { label: string; bytes: Uint8Array; w: number; h: number; synth: boolean }[] = [
        { label: synth.name, bytes: bigPng, w: synth.w, h: synth.h, synth: true },
        ...reals.map((r) => ({ label: r.label, bytes: r.bytes, w: r.entry.w ?? 0, h: r.entry.h ?? 0, synth: false })),
      ];
      const mem = new WorkerMemory(cdp);
      const workerRows: Record<string, unknown>[] = [];
      // núcleos: o Edge nos P 0–2, a régua (este processo) no P 3 — ver `AFFINITY`
      const pids = await edgePids(cdp);
      const pinned = setAffinity(pids, AFFINITY.edgeP) && setAffinity([process.pid], AFFINITY.ruler);
      if (pinned) resetRuler();
      report['affinity'] = pinned
        ? {
            edge: `0x${AFFINITY.edgeP.toString(16)}`,
            ruler: `0x${AFFINITY.ruler.toString(16)}`,
            rulerBestMs: r0(bestSpin),
          }
        : null;
      console.log(
        pinned
          ? `[M1] afinidade: Edge (${pids.length} processos) nos núcleos P 0–2, régua no P 3 (régua mais rápida ${r0(bestSpin)} ms)`
          : '[M1] afinidade: não aplicada (o Windows decide)',
      );
      for (const inp of inputs) {
        const before = sha(inp.bytes);
        const key = put(inp.bytes);
        let runs: WorkerRun[] = [];
        let row: Record<string, unknown> = {};
        let long = { count: 0, max: 0 };
        let quiet = { load: 1, spin: 0, slowdown: Infinity, waitedMs: 0 };
        // máquina ocupada (régua > 1,5× antes OU depois das 3 rodadas) = medida sem valor: tenta de novo (só as de
        // 2500 × 2496, as do critério)
        const tries = inp.w === 2500 && inp.h === 2496 ? MAX_TRIES : 1;
        for (let attempt = 1; attempt <= tries; attempt++) {
          runs = [];
          let peakMiB: number | null = null;
          let endMiB: number | null = null;
          quiet = await waitQuiet();
          const freeGiB = +(freemem() / 2 ** 30).toFixed(1);
          const t0 = await pageNow(page);
          const cpu0 = cpuSnapshot();
          const during = await rulerDuring(async () => {
            for (let k = 0; k < 3; k++) {
              const outKey = inp.synth && k === 0 ? 'synth-out' : null;
              if (k === 0 && !(await mem.attach().catch(() => false))) {
                // o Worker nasce no 1º pedido: uma rodada curta para ele existir
                await workerRun(
                  page,
                  put(await encodePng(new Uint8Array(16 * 16 * 4).fill(200), 16, 16, nodeDeflate)),
                  16,
                  16,
                  null,
                );
                await mem.attach();
              }
              const r = await mem.peakDuring(() => workerRun(page, key, inp.w, inp.h, outKey));
              runs.push(r.value);
              if (r.peakMiB !== null) peakMiB = Math.max(peakMiB ?? 0, r.peakMiB);
              endMiB = r.endMiB;
            }
          });
          long = await longTasksSince(page, t0);
          const machineLoad = loadSince(cpu0);
          const after = spinMs();
          bestSpin = Math.min(bestSpin, after);
          const slowdownAfter = +(after / bestSpin).toFixed(2);
          row = {
            label: inp.label,
            w: inp.w,
            h: inp.h,
            openMs: r0(median(runs.map((r) => r.open))),
            suggestionMs: r0(median(runs.map((r) => r.suggestion))),
            suggestionRuns: runs.map((r) => r0(r.suggestion)),
            markMs: r0(median(runs.map((r) => r.mark))),
            encodeMs: r0(median(runs.map((r) => r.encode))),
            totalMs: r0(median(runs.map((r) => r.open + r.suggestion + r.encode))),
            parts: Object.fromEntries(Object.entries(runs[runs.length - 1]?.parts ?? {}).map(([k, v]) => [k, r0(v)])),
            removed: +(runs[0]?.removed ?? 0).toFixed(3),
            tolerance: runs[0]?.tolerance,
            stats: runs[0]?.stats,
            pngBytes: runs[0]?.pngBytes,
            workerPeakMiB: peakMiB,
            workerAfterCloseMiB: endMiB,
            workerAfterCloseGcMiB: await mem.afterGc(),
            mainLongTasks: long,
            machineLoad,
            loadBefore: quiet,
            slowdownAfter,
            slowdownDuring: during.slowdown,
            rulerSamples: during.samples,
            freeGiB,
            quiet:
              quiet.slowdown <= QUIET && during.slowdown <= QUIET && slowdownAfter <= QUIET && freeGiB >= MIN_FREE_GIB,
            attempt,
          };
          console.log(
            `[M1] Worker ${inp.label} (tentativa ${attempt}): abrir ${row['openMs']} ms, sugestão ${row['suggestionMs']} ms (${JSON.stringify(row['parts'])}), marca ${row['markMs']} ms, PNG ${row['encodeMs']} ms; faixa ${(runs[0]?.stats['band'] as number | undefined) ?? '?'} px; pico ${peakMiB} MiB; tarefas longas ${long.count} (máx ${long.max} ms); carga da máquina ${Math.round(machineLoad * 100)} %, régua ${quiet.slowdown}× antes (esperou ${Math.round(quiet.waitedMs / 1000)} s), ${during.slowdown}× durante e ${slowdownAfter}× depois; ${freeGiB} GiB livres`,
          );
          if (row['quiet']) break;
        }
        if (inp.synth) {
          const out = results.get('synth-out');
          const d = out ? await decodePng(out, nodeInflate) : null;
          row['iou'] = d ? +iou(d.rgba, synth.cover).binary.toFixed(4) : null;
        }
        // tempo de CPU da sugestão (mediana de 3): não depende da disputa pela máquina — evidência à parte do (b)
        const cpu = await suggestionCpu(page, cdp, key);
        row['suggestionCpuMs'] = cpu?.cpuMs ?? null;
        row['suggestionCpuWallMs'] = cpu?.wallMs ?? null;
        row['suggestionCpuRuns'] = cpu?.runs ?? null;
        console.log(
          cpu
            ? `[M1] CPU ${inp.label}: sugestão ${cpu.cpuMs} ms de CPU no processo da página (relógio ${cpu.wallMs} ms; ${cpu.runs.map((r) => `${r.cpuMs}/${r.wallMs}`).join(', ')})`
            : `[M1] CPU ${inp.label}: sem o SystemInfo do CDP`,
        );
        if (pinned) {
          // informativo: o MESMO Worker com o Edge preso aos núcleos E (o que o Windows às vezes escolhe)
          setAffinity(pids, AFFINITY.edgeE);
          const e = await suggestionCpu(page, cdp, key);
          setAffinity(pids, AFFINITY.edgeP);
          row['eCore'] = e;
          console.log(
            `[M1] núcleos E ${inp.label}: sugestão ${e?.wallMs ?? '?'} ms (CPU ${e?.cpuMs ?? '?'} ms; ${e?.runs.map((r) => `${r.cpuMs}/${r.wallMs}`).join(', ') ?? ''})`,
          );
        }
        workerRows.push(row);
        const sugg = row['suggestionMs'] as number;
        if (inp.w === 2500 && inp.h === 2496) {
          if (row['quiet'])
            check(
              sugg <= 1500,
              `${inp.label}: sugestão no Worker ${sugg} ms (≤ 1,5 s; máquina calma${pinned ? '; Edge nos núcleos P' : ''})`,
            );
          else {
            const why = `${inp.label}: ${sugg} ms com a máquina OCUPADA (régua ${quiet.slowdown}× antes, ${row['slowdownAfter']}× depois, ${MAX_TRIES} tentativas) — sem medida de relógio; CPU da sugestão ${cpu ? `${cpu.cpuMs} ms` : '?'}`;
            inconclusive.push(why);
            console.log(`SEM MEDIDA ${why}`);
          }
        }
        check(
          long.max <= 50,
          `${inp.label}: nenhuma tarefa longa > 50 ms na thread principal durante o Worker (máx ${long.max} ms)`,
        );
        check(sha(inp.bytes) === before, `${inp.label}: bytes de entrada intactos`);
      }
      // o critério (b): a sintética E pelo menos um fundo real do SUB de 2500 × 2496 medidos com a máquina calma
      const timed = (synthetic: boolean): boolean =>
        workerRows.some((r, i) => (i === 0) === synthetic && r['w'] === 2500 && r['h'] === 2496 && r['quiet'] === true);
      if (!timed(true)) inconclusive.push('sintética 2500×2496: nenhuma medida com a máquina calma');
      if (reals.some((r) => isCriterion(r.entry)) && !timed(false)) {
        inconclusive.push('SUB 2500×2496: nenhuma medida com a máquina calma');
      }
      report['worker'] = workerRows;
      if (pinned) {
        setAffinity(pids, AFFINITY.all);
        setAffinity([process.pid], AFFINITY.all);
        resetRuler();
      }
      const synthRow = workerRows[0] as { iou?: number };
      check((synthRow.iou ?? 0) >= 0.97, `sintética 2500×2496: IoU da sugestão ${synthRow.iou} (≥ 0,97)`);

      if (!WORKER_ONLY) {
        // ---------------- C. janela no app ----------------
        await selectObject(page, LOGO_SLIDE, LOGO);
        const before = await docInfo(page, LOGO_SLIDE, LOGO);
        const ui = await openRemoveBg(page, 'pane');
        console.log(
          `[M1] janela (sintética 2500×2496): clique → sugestão ${r0(ui.ms)} ms; tarefas longas ${ui.long.count} (máx ${ui.long.max} ms); "${ui.status}"`,
        );
        // marca com o mouse: Marcar Áreas para Remover + arrastar num canto
        await page.locator('[data-image-tool] [data-command="picture.markRemove"]').click();
        const canvas = page.locator('[data-image-tool-canvas]');
        const box = await canvas.boundingBox();
        await armPhase(page, 'pointerup', 'ready');
        if (box) {
          await page.mouse.move(box.x + box.width * 0.04, box.y + box.height * 0.04);
          await page.mouse.down();
          await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.06, { steps: 6 });
          await page.mouse.up();
        }
        const mk = await readPhase(page, 60_000);
        const markMs = mk.ms;
        const markLong = await longTasksSince(page, mk.t0);
        await armPhase(page, 'click', 'closed');
        await page.getByTestId('image-tool-apply').click();
        const ap = await readPhase(page, 60_000);
        const applied = await docInfo(page, LOGO_SLIDE, LOGO);
        const applyMs = ap.ms;
        const applyLong = await longTasksSince(page, ap.t0);
        const lastRun = await page.evaluate(
          () =>
            (window as unknown as { __vnboboEditor: { imageTools: { lastToolRun: unknown } } }).__vnboboEditor
              .imageTools.lastToolRun,
        );
        report['ui'] = {
          openToSuggestionMs: r0(ui.ms),
          openLong: ui.long,
          markMs: r0(markMs),
          markLong,
          applyMs: r0(applyMs),
          applyLong,
          lastToolRun: lastRun,
        };
        console.log(
          `[M1] janela: marca → prévia ${r0(markMs)} ms (máx tarefa longa ${markLong.max} ms); Manter Alterações → documento ${r0(applyMs)} ms (máx tarefa longa ${applyLong.max} ms)`,
        );
        check(ui.long.max <= 50, `janela: nenhuma tarefa longa > 50 ms do clique à sugestão (máx ${ui.long.max} ms)`);
        check(markLong.max <= 50, `janela: nenhuma tarefa longa > 50 ms da marca à prévia (máx ${markLong.max} ms)`);
        check(
          applied.asset !== before.asset && applied.past === before.past + 1,
          'Manter Alterações: imagem nova numa entrada de desfazer',
        );
        check(
          applied.undo === 'Remover Plano de Fundo' && !!applied.derived?.includes(before.asset),
          'a imagem nova diz de onde veio (Restaurar)',
        );
        // Salvar (Ctrl+B no perfil português, como o PowerPoint) → recarregar
        await page.locator('[data-testid="slide-canvas"]').focus();
        await page.keyboard.press('Control+b');
        await page.waitForFunction(
          () =>
            !(
              window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } }
            ).__vnboboEditor.store
              .getState()
              .isDirty(),
          null,
          { timeout: 60_000 },
        );
        const file = join(proj.dir, 'assets', `${applied.asset}.png`);
        check(
          existsSync(file) && sha(new Uint8Array(readFileSync(file))).startsWith(applied.asset),
          'Salvar gravou o PNG novo (nome = hash)',
        );
        const metaFile = existsSync(file) ? await sharpRgba(new Uint8Array(readFileSync(file))) : null;
        check(!!metaFile && metaFile.rgba[3] === 0, 'o PNG gravado tem transparência (o canto saiu)');
        await page.reload();
        await waitOpened(page);
        await armLongTasks(page);
        const reopened = await docInfo(page, LOGO_SLIDE, LOGO);
        check(
          reopened.asset === applied.asset && reopened.derived === applied.derived,
          'reabrir: a imagem nova e a origem continuam',
        );
        // menu da imagem (Shift+F10) › Restaurar Imagem Original
        await selectObject(page, LOGO_SLIDE, LOGO);
        await page.locator('[data-testid="slide-canvas"]').focus();
        await page.keyboard.press('Shift+F10');
        const restore = page.getByRole('menuitem', { name: 'Restaurar Imagem Original' });
        await restore.waitFor({ timeout: 10_000 });
        await restore.click();
        const restored = await docInfo(page, LOGO_SLIDE, LOGO);
        check(
          restored.asset === before.asset && restored.undo === 'Restaurar Imagem Original',
          'menu da imagem › Restaurar Imagem Original volta à original',
        );

        // a cópia do fundo real pela janela (só o tempo)
        if (proj.realId) {
          await selectObject(page, REAL_SLIDE, REAL_OBJ);
          const r = await openRemoveBg(page, 'ribbon');
          report['uiReal'] = { label: reals[0]?.label, openToSuggestionMs: r0(r.ms), long: r.long, status: r.status };
          console.log(
            `[M1] janela (${reals[0]?.label}): clique → sugestão ${r0(r.ms)} ms; tarefas longas ${r.long.count} (máx ${r.long.max} ms)`,
          );
          check(r.long.max <= 50, `janela (fundo real): nenhuma tarefa longa > 50 ms (máx ${r.long.max} ms)`);
          await page.getByTestId('image-tool-discard').click();
          await page.locator('[data-image-tool]').waitFor({ state: 'detached' });
        }

        // ---------------- D. cores da pasta × servidor ----------------
        const cases = [...(await syntheticBakeCases()), ...realBakeCases()];
        const rows: Record<string, unknown>[] = [];
        for (const c of cases) {
          const mime = sniff(c.bytes)?.mime;
          const ref = await sharpRgba(c.bytes);
          const want = applyColorOps(ref.rgba.slice(), c.ops, { clrChangeTolerance: clrChangeToleranceFor(mime) });
          const key = put(c.bytes);
          const one = async (canvasPath: boolean): Promise<{ diff: Diff; exact: boolean; ms: number } | null> => {
            const outKey = `bake-${key}-${canvasPath ? 'c' : 'p'}`;
            const r = await page.evaluate(
              async ({ key, ops, mime, canvasPath, outKey }) => {
                type Client = { request(m: unknown): Promise<Record<string, unknown> & { type: string }> };
                const client = (
                  window as unknown as { __vnboboEditor: { imageTools: { client(): Client } } }
                ).__vnboboEditor.imageTools.client();
                const blob = await (await fetch(`./__m1/in/${key}`)).blob();
                const t = performance.now();
                const res = await client.request({ type: 'bake', blob, ops, mime, canvas: canvasPath });
                const ms = performance.now() - t;
                if (res.type !== 'baked') return { error: String(res['message']) };
                await fetch(`./__m1/out/${outKey}`, { method: 'POST', body: res['blob'] as Blob });
                return { exact: res['exact'] as boolean, ms };
              },
              { key, ops: c.ops, mime, canvasPath, outKey },
            );
            if ('error' in r) {
              console.log(`[M1] assar ${c.label}: ERRO ${r.error}`);
              return null;
            }
            const got = await decodePng(results.get(outKey) as Uint8Array, nodeInflate);
            if (!got || got.w !== ref.w || got.h !== ref.h) return null;
            return { diff: diff(got.rgba, want), exact: r.exact, ms: r0(r.ms) };
          };
          const product = await one(false);
          const viaCanvas = mime === 'image/png' ? await one(true) : product;
          rows.push({ label: c.label, family: c.family, product, viaCanvas });
          console.log(
            `[M1] assar ${c.label}: produto Δ médio ${product?.diff.mean} (máx ${product?.diff.max}; semi ${product?.diff.semiMean ?? '-'}) ${product?.exact ? 'PNG exato' : 'createImageBitmap'} · pelo createImageBitmap Δ ${viaCanvas?.diff.mean} (semi ${viaCanvas?.diff.semiMean ?? '-'}, máx ${viaCanvas?.diff.semiMax ?? '-'})`,
          );
          check(
            !!product && product.diff.mean <= 2,
            `pasta: ${c.label} — diferença média ${product?.diff.mean}/255 contra o servidor (≤ 2)`,
          );
          check(
            !!viaCanvas && viaCanvas.diff.mean <= 2,
            `pasta: ${c.label} — pelo createImageBitmap ${viaCanvas?.diff.mean}/255 (≤ 2; semitransparentes à parte)`,
          );
        }
        report['folderBake'] = rows;
        const families = new Set(
          rows.filter((r) => !String(r['label']).startsWith('sintética')).map((r) => String(r['family']).split('+')[0]),
        );
        report['folderBakeRealFamilies'] = [...families].sort();
        if (existsSync(SUB))
          check(
            ['biLevel', 'clrChange', 'duotone', 'lum'].every((f) => families.has(f)),
            `pasta: as 4 famílias dos jogos medidas com imagens reais (${[...families].sort().join(', ')})`,
          );

        // ---------------- E. SUB em migração ----------------
        const target = sub ? subTarget(sub.dir) : null;
        if (sub) {
          if (target) {
            const projectBefore = statSync(join(sub.dir, 'project.json')).mtimeMs;
            const originalSha = sha(new Uint8Array(readFileSync(join(SUB, 'project.json'))));
            const p2 = await context.newPage();
            const problems2 = watchProblems(p2);
            await installRoutes(p2);
            const t0 = performance.now();
            await p2.goto(`${baseUrl}?project=local/subteste&slide=${encodeURIComponent(target.slide)}`);
            const op2 = await waitOpened(p2, 240_000);
            report['subOpenMs'] = r0(performance.now() - t0);
            check(op2.ok, `SUB (cópia) abriu em ${(r0(performance.now() - t0) / 1000).toFixed(1)} s`);
            await armLongTasks(p2);
            await selectObject(p2, target.slide, target.id);
            const r = await openRemoveBg(p2, 'ribbon', 180_000);
            const warned = await p2.locator('[data-image-tool-migrating]').count();
            report['sub'] = {
              label: target.label,
              openToSuggestionMs: r0(r.ms),
              long: r.long,
              warnedBefore: warned > 0,
            };
            console.log(
              `[M1] SUB em migração (${target.label}): clique → sugestão ${r0(r.ms)} ms; tarefas longas ${r.long.count} (máx ${r.long.max} ms); aviso antes: ${warned > 0}`,
            );
            check(warned > 0, 'SUB em migração: o aviso aparece ANTES de aplicar');
            await p2.getByTestId('image-tool-apply').click();
            await p2.locator('[data-image-tool]').waitFor({ state: 'detached', timeout: 60_000 });
            await p2.locator('[data-testid="slide-canvas"]').focus();
            await p2.keyboard.press('Control+b');
            const asked = p2.getByText('imagens ou sons novos');
            await asked.first().waitFor({ timeout: 60_000 });
            check(
              await p2.getByTestId('structural-conclude').isVisible(),
              'Salvar pede Concluir migração ("imagens ou sons novos")',
            );
            await p2.getByRole('button', { name: 'Cancelar' }).click();
            await p2.waitForTimeout(500);
            check(statSync(join(sub.dir, 'project.json')).mtimeMs === projectBefore, 'Cancelar: nada gravado na cópia');
            check(
              sha(new Uint8Array(readFileSync(join(SUB, 'project.json')))) === originalSha,
              'o projeto em local/ intocado',
            );
            const bad2 = problems2.filter((p) => !OPTIONAL.test(p));
            check(bad2.length === 0, `SUB: 0 erros de console/HTTP (${bad2.slice(0, 3).join(' | ')})`);
            await p2.close();
          } else console.log('[M1] SUB: nenhuma imagem ≥ 6 Mpx num objeto de imagem — etapa E pulada');
        } else console.log('[M1] sem local/: etapas com dados reais puladas');
      }

      const bad = problems.filter((p) => !OPTIONAL.test(p));
      report['problems'] = bad;
      check(bad.length === 0, `0 erros de console/HTTP (${bad.slice(0, 3).join(' | ')})`);
      await page.screenshot({ path: join(outDir, 'final.png') });
    } finally {
      await browser.close();
      await srv.close();
      rmSync(hooked.dist, { recursive: true, force: true });
    }
  } catch (e) {
    failures.push(`exceção: ${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}`);
    console.error(e);
  } finally {
    rmSync(root, { recursive: true, force: true });
    sub?.cleanup();
    report['failures'] = failures;
    report['inconclusive'] = inconclusive;
    report['finishedAt'] = new Date().toISOString();
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, REPORT), JSON.stringify(report, null, 2));
    // histórico: a máquina é compartilhada e os tempos variam muito entre rodadas — cada rodada fica guardada
    const stamp = String(report['startedAt']).replace(/[:.]/g, '-');
    mkdirSync(join(outDir, 'runs'), { recursive: true });
    writeFileSync(
      join(outDir, 'runs', `report-${WORKER_ONLY ? 'worker-' : ''}${stamp}.json`),
      JSON.stringify(report, null, 2),
    );
    const verdict = failures.length
      ? `FALHOU (${failures.length})`
      : inconclusive.length
        ? `INCONCLUSIVO (${inconclusive.length} medida(s) de tempo com a máquina ocupada — rode de novo com --worker-only)`
        : 'OK';
    console.log(`\n${verdict} — relatório em ${join(outDir, REPORT)}`);
  }
  if (failures.length) process.exitCode = 1;
  else if (inconclusive.length) process.exitCode = 2;
}

/**
 * Na cópia do SUB: o objeto `image` (fora de grupo) com a imagem ≥ 6 Mpx mais perto de 2500 × 2496 (os fundos de
 * batalha dessa medida ficam nos dados dos minigames, não em objetos de slide). O rótulo é só a dimensão.
 */
function subTarget(dir: string): { slide: string; id: string; label: string } | null {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const big = (a: AssetEntry | undefined): number =>
    a && a.kind === 'image' && a.mime !== 'image/svg+xml' ? (a.w ?? 0) * (a.h ?? 0) : 0;
  let best: { slide: string; id: string; label: string; px: number } | null = null;
  const stack = [join(dir, 'chapters')];
  while (stack.length) {
    const p = stack.pop() as string;
    for (const f of readdirSync(p)) {
      const q = join(p, f);
      if (statSync(q).isDirectory()) stack.push(q);
      else if (f.endsWith('.json')) {
        const sec = JSON.parse(readFileSync(q, 'utf8')) as {
          slides?: { id: string; objects: { id: string; kind: string; image?: { asset: string } }[] }[];
        };
        for (const s of sec.slides ?? []) {
          for (const o of s.objects) {
            if (o.kind !== 'image' || !o.image) continue;
            const a = project.assets[o.image.asset];
            const px = big(a);
            if (px < 6_000_000 || (best && Math.abs(px - 6_240_000) >= Math.abs(best.px - 6_240_000))) continue;
            best = { slide: s.id, id: o.id, px, label: `SUB ${a?.w}×${a?.h} ${a?.mime.replace('image/', '')}` };
          }
        }
      }
    }
  }
  return best;
}

await main();
