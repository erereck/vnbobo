/**
 * Apoio da MEDIDA do Worker de importação no Edge (F7, I1 — PLANO_F7 I1 "marco 1 = go/no-go do Worker"):
 *
 *   - `buildImporterWorker` — build de PRODUÇÃO (vite, minificado) do Worker de referência (`src/worker.ts`) numa
 *     pasta temporária, com o peso (bruto e gzip) e a varredura "0 perfis dos jogos no bundle";
 *   - `startHarness` — servidor local (127.0.0.1, porta livre) com a página de teste (escolhe a pasta do jogo por
 *     `<input webkitdirectory>` ou arquivos soltos, hospeda o Worker e escreve os assets num sink HTTP que confere
 *     o SHA-256 de cada um), sem tocar no editor;
 *   - `rendererPid` + `sampleMemory` — memória do Edge pela métrica DEFINIDA no plano: `PrivateMemorySize64` do
 *     processo RENDERIZADOR da aba (pid pelo CDP `SystemInfo.getProcessInfo`; a aba é o renderizador cujo tempo de
 *     CPU mais cresce num laço de 400 ms dentro dela), amostrado a cada 250 ms;
 *   - `nodeImportChild` — a MESMA importação no Node (entrada Node = núcleo + `node:crypto`, sem gravar), num
 *     processo filho para o `maxRSS` ser só dela.
 *
 * Os originais são abertos SÓ PARA LEITURA (o navegador lê os `File`; o Node abre com `'r'`).
 *
 * Dono: I1 (F7).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Browser, Page } from 'playwright-core';

export const PKG_DIR = resolve(import.meta.dirname, '..', '..');
export const REPO_ROOT = resolve(PKG_DIR, '..', '..');

// ---------------------------------------------------------------------------
// Build do Worker
// ---------------------------------------------------------------------------

export interface WorkerBuild {
  dir: string;
  /** Arquivos do build (nome → bytes brutos). */
  files: Record<string, number>;
  rawBytes: number;
  gzipBytes: number;
  /** Strings distintivas dos perfis embutidos conferidas e quantas apareceram no bundle (meta: 0). */
  profileScan: { checked: number; found: number };
}

/**
 * Strings longas e DISTINTIVAS dos perfis — o embutido e os dos jogos, que moram em `local/profiles` (PLANO_F7 L1) —
 * que não aparecem em nenhum outro fonte do importador.
 */
export function profileFingerprints(): string[] {
  const profileDirs = [join(PKG_DIR, 'src', 'profiles'), join(REPO_ROOT, 'local', 'profiles')].filter((d) =>
    existsSync(d),
  );
  const strings = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (v.length >= 16) strings.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const dir of profileDirs)
    for (const f of readdirSync(dir)) if (f.endsWith('.json')) walk(JSON.parse(readFileSync(join(dir, f), 'utf8')));
  // fora: o que também está no CÓDIGO de algum pacote (identificador de formato, nome de forma predefinida…) —
  // não é "o perfil" no bundle; o que sobra só existe nos perfis
  const packagesDir = join(PKG_DIR, '..');
  const code = readdirSync(packagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(packagesDir, d.name, 'src')))
    .flatMap((d) => sourceFiles(join(packagesDir, d.name, 'src')))
    .filter((f) => !f.includes(join('importer', 'src', 'profiles')))
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
  return [...strings].filter((s) => !code.includes(s) && !code.includes(JSON.stringify(s).slice(1, -1)));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.ts'))
    .map((d) => join(d.parentPath, d.name));
}

/** `vite build` de PRODUÇÃO do Worker (entrada `src/worker.ts`, ES module, minificado) em `outDir`. */
export async function buildImporterWorker(outDir: string): Promise<WorkerBuild> {
  const { build } = await import('vite');
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({
      configFile: false,
      root: PKG_DIR,
      mode: 'production',
      logLevel: 'warn',
      // como o editor fará (app, não `lib`: no modo lib o formato ES não minifica os espaços)
      build: {
        outDir,
        emptyOutDir: true,
        minify: true,
        sourcemap: false,
        target: 'es2022',
        modulePreload: false,
        copyPublicDir: false,
        chunkSizeWarningLimit: 4096,
        rollupOptions: {
          input: join(PKG_DIR, 'src', 'worker.ts'),
          output: { format: 'es', entryFileNames: 'worker.js', chunkFileNames: '[name]-[hash].js' },
        },
      },
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  const files: Record<string, number> = {};
  let rawBytes = 0;
  let gzipBytes = 0;
  let text = '';
  for (const f of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue;
    const full = join(f.parentPath, f.name);
    const buf = readFileSync(full);
    files[full.slice(outDir.length + 1).replace(/\\/g, '/')] = buf.length;
    if (/\.(m?js)$/.test(f.name)) {
      rawBytes += buf.length;
      gzipBytes += gzipSync(buf, { level: 9 }).length;
      text += buf.toString('utf8');
    }
  }
  const prints = profileFingerprints();
  const found = prints.filter((s) => text.includes(s) || text.includes(JSON.stringify(s).slice(1, -1))).length;
  return { dir: outDir, files, rawBytes, gzipBytes, profileScan: { checked: prints.length, found } };
}

// ---------------------------------------------------------------------------
// Página e servidor
// ---------------------------------------------------------------------------

const PAGE_HTML = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Importar no Worker (medida I1)</title></head>
<body>
<p>Medida da importação no Worker (I1). Escolha a pasta do jogo ou os arquivos.</p>
<input type="file" id="dir" webkitdirectory multiple>
<input type="file" id="files" multiple>
<pre id="log"></pre>
<script type="module" src="/page.js"></script>
</body></html>`;

/**
 * O hospedeiro do Worker (o que o editor — I2 — fará): monta o \`start\`, escreve cada asset no sink (PUT) e só
 * então confirma (\`ack\` = contrapressão), guarda os arquivos de texto, cancela com o prazo de 1 s.
 */
const PAGE_JS = `
const rel = (f) => (f.webkitRelativePath || f.name).replace(/^[^/]*\\//, '');
window.__busy = (ms) => { const t = performance.now(); let x = 0; while (performance.now() - t < ms) x++; return x; };
window.__runImport = (cfg) => new Promise((resolve) => {
  const dirFiles = [...document.getElementById('dir').files];
  const loose = [...document.getElementById('files').files];
  const byPath = new Map(dirFiles.map((f) => [rel(f), f]));
  for (const f of loose) byPath.set(f.name, f);
  const sources = cfg.chapters.map((c) => ({ chapter: c.chapter, title: c.title, name: c.path.split('/').pop(), file: byPath.get(c.path) }));
  const missing = sources.filter((s) => !s.file).map((s) => s.name);
  if (missing.length) return resolve({ ok: false, error: 'arquivos não escolhidos: ' + missing.join(', ') });
  let data;
  if (cfg.dataDir) {
    const p = cfg.dataDir + '/';
    data = { name: cfg.dataDir, files: dirFiles.filter((f) => rel(f).startsWith(p)).map((f) => ({ path: rel(f).slice(p.length), file: f })) };
  }
  const worker = new Worker('/worker.js', { type: 'module' });
  const t0 = performance.now();
  const out = { ok: false, assets: 0, assetBytes: 0, inflight: 0, maxInflight: 0, progress: 0, files: {}, log: [] };
  let cancelAt = 0;
  const uploads = [];
  let active = 0;
  const pump = () => {
    while (active < 2 && uploads.length) {
      const { m, done } = uploads.shift();
      active++;
      fetch('/sink/asset?id=' + m.id + '&ext=' + m.ext, { method: 'PUT', body: m.bytes })
        .then((r) => r.arrayBuffer())
        .finally(() => { active--; done(); pump(); });
    }
  };
  let finished = false;
  const finish = (r) => { if (finished) return; finished = true; worker.terminate(); resolve(Object.assign(out, r, { ms: performance.now() - t0 })); };
  worker.onerror = (e) => finish({ ok: false, error: 'worker: ' + (e.message || e.type) });
  worker.onmessage = async (ev) => {
    const m = ev.data;
    if (m.type === 'asset') {
      out.assets++; out.assetBytes += m.bytes.length; out.inflight += m.bytes.length;
      out.maxInflight = Math.max(out.maxInflight, out.inflight);
      if (cfg.sink === 'http') {
        // escritor: fila com no máximo 2 envios ao mesmo tempo; o ack só depois de gravado (contrapressão real)
        await new Promise((done) => { uploads.push({ m, done }); pump(); });
      }
      out.inflight -= m.bytes.length;
      worker.postMessage({ type: 'ack', seq: m.seq });
    } else if (m.type === 'progress') {
      out.progress++;
      if (cfg.cancelAt && out.progress === cfg.cancelAt) {
        cancelAt = performance.now();
        worker.postMessage({ type: 'cancel' });
        setTimeout(() => finish({ ok: false, cancelled: 'terminate', cancelMs: performance.now() - cancelAt }), 1000);
      }
    } else if (m.type === 'file') {
      out.files[m.path] = new TextDecoder().decode(m.bytes);
    } else if (m.type === 'log') {
      if (out.log.length < 50) out.log.push(m.message);
    } else if (m.type === 'done') {
      finish({ ok: true, workerMs: m.ms, stats: m.stats, warnings: m.report.warnings.length, slides: m.report.chapters.reduce((n, c) => n + c.slides, 0), mediaBytes: m.report.weight.mediaBytes });
    } else if (m.type === 'cancelled') {
      finish({ ok: false, cancelled: 'message', cancelMs: performance.now() - cancelAt, workerMs: m.ms });
    } else if (m.type === 'error') {
      finish({ ok: false, error: m.name + ': ' + m.message });
    }
  };
  worker.postMessage({ type: 'start', options: cfg.options, sources, data, files: !!cfg.keepFiles });
});
// Pasta do jogo por HANDLE de verdade (OPFS): grava arquivos sintéticos na origem e passa o handle ao Worker.
window.__runWithOpfs = async (cfg) => {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('i1-dados', { create: true });
  for (const [path, b64] of Object.entries(cfg.dataFiles)) {
    const parts = path.split('/');
    let d = dir;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
    const fh = await d.getFileHandle(parts.at(-1), { create: true });
    const w = await fh.createWritable();
    await w.write(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    await w.close();
  }
  const src = Uint8Array.from(atob(cfg.pptx), (c) => c.charCodeAt(0));
  const file = new File([src], 'jogo.pptx');
  const worker = new Worker('/worker.js', { type: 'module' });
  return await new Promise((resolve) => {
    const files = {};
    let assets = 0;
    worker.onmessage = (ev) => {
      const m = ev.data;
      if (m.type === 'asset') { assets++; worker.postMessage({ type: 'ack', seq: m.seq }); }
      else if (m.type === 'file') files[m.path] = new TextDecoder().decode(m.bytes);
      else if (m.type === 'done') { worker.terminate(); resolve({ ok: true, assets, files, stats: m.stats }); }
      else if (m.type === 'error') { worker.terminate(); resolve({ ok: false, error: m.message }); }
    };
    worker.postMessage({ type: 'start', options: cfg.options, sources: [{ chapter: 'c1', name: 'jogo.pptx', file }], data: { handle: dir }, files: true });
  });
};
`;

export interface Harness {
  url: string;
  /** Assets recebidos pelo sink HTTP: quantos, bytes e quantos com SHA-256 que NÃO bate com o id. */
  sink: { assets: number; bytes: number; badHash: number; ids: Set<string> };
  close(): Promise<void>;
}

/** Servidor local da página de medida (só 127.0.0.1). */
export async function startHarness(buildDir: string): Promise<Harness> {
  const sink = { assets: 0, bytes: 0, badHash: 0, ids: new Set<string>() };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(PAGE_HTML);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/page.js') {
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
      res.end(PAGE_JS);
      return;
    }
    if (req.method === 'GET') {
      const file = resolve(buildDir, `.${decodeURIComponent(url.pathname)}`);
      if (file.startsWith(buildDir)) {
        try {
          const st = statSync(file);
          if (st.isFile()) {
            res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
            res.end(readFileSync(file));
            return;
          }
        } catch {
          // 404 abaixo
        }
      }
    }
    if (req.method === 'PUT' && url.pathname === '/sink/asset') {
      const id = url.searchParams.get('id') ?? '';
      const hash = createHash('sha256');
      let n = 0;
      req.on('data', (c: Buffer) => {
        hash.update(c);
        n += c.length;
      });
      req.on('end', () => {
        sink.assets++;
        sink.bytes += n;
        sink.ids.add(id);
        if (!hash.digest('hex').startsWith(id)) sink.badHash++;
        res.writeHead(204);
        res.end();
      });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  // sem Nagle: no Windows, PUT pequeno + ACK atrasado custava ~80 ms por pedido (464 assets do ep2: 34 s)
  server.on('connection', (socket) => socket.setNoDelay(true));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/`,
    sink,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

// ---------------------------------------------------------------------------
// Memória do Edge
// ---------------------------------------------------------------------------

/** Pid do renderizador da aba e do processo do navegador (CDP `SystemInfo.getProcessInfo` + laço de CPU na aba). */
export async function rendererPid(browser: Browser, page: Page): Promise<{ renderer: number; browser: number }> {
  const cdp = await browser.newBrowserCDPSession();
  type Info = { processInfo: { type: string; id: number; cpuTime: number }[] };
  const before = (await cdp.send('SystemInfo.getProcessInfo' as never)) as unknown as Info;
  await page.evaluate(() => (globalThis as unknown as { __busy(ms: number): number }).__busy(400));
  const after = (await cdp.send('SystemInfo.getProcessInfo' as never)) as unknown as Info;
  await cdp.detach();
  const cpu = new Map(before.processInfo.map((p) => [p.id, p.cpuTime]));
  const renderers = after.processInfo
    .filter((p) => p.type === 'renderer')
    .map((p) => ({ id: p.id, delta: p.cpuTime - (cpu.get(p.id) ?? 0) }))
    .sort((a, b) => b.delta - a.delta);
  const top = renderers[0];
  if (!top || top.delta < 0.2) throw new Error(`renderizador da aba não identificado: ${JSON.stringify(renderers)}`);
  const browserProc = after.processInfo.find((p) => p.type === 'browser');
  return { renderer: top.id, browser: browserProc?.id ?? 0 };
}

export interface MemorySampler {
  /** Amostras: [ms desde o início, privada do renderizador, privada do navegador] (bytes). */
  samples: [number, number, number][];
  stop(): Promise<void>;
  /** Máximo do renderizador (e do navegador) a partir de `fromMs`. */
  peak(fromMs?: number): { renderer: number; browser: number };
  /** Mediana do renderizador entre `fromMs` e `toMs`. */
  median(fromMs: number, toMs: number): number;
  elapsed(): number;
}

/** Amostra `PrivateMemorySize64` dos dois pids a cada 250 ms (PowerShell, um processo só). */
export function sampleMemory(pids: { renderer: number; browser: number }, everyMs = 250): MemorySampler {
  const script = `$ErrorActionPreference='Stop'; $r=${pids.renderer}; $b=${pids.browser}; while ($true) { try { $pr = [System.Diagnostics.Process]::GetProcessById($r); $mb = 0; try { $mb = ([System.Diagnostics.Process]::GetProcessById($b)).PrivateMemorySize64 } catch {}; [Console]::Out.WriteLine(([DateTime]::UtcNow.Ticks).ToString() + ' ' + $pr.PrivateMemorySize64 + ' ' + $mb); [Console]::Out.Flush() } catch { break }; Start-Sleep -Milliseconds ${everyMs} }`;
  const child: ChildProcess = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const t0 = performance.now();
  const samples: [number, number, number][] = [];
  let buf = '';
  child.stdout?.on('data', (d: Buffer) => {
    buf += d.toString();
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const [, r, b] = line.split(' ');
      if (r) samples.push([performance.now() - t0, Number(r), Number(b ?? 0)]);
    }
  });
  return {
    samples,
    elapsed: () => performance.now() - t0,
    stop: () =>
      new Promise<void>((r) => {
        if (child.exitCode !== null) return r();
        child.once('exit', () => r());
        child.kill();
      }),
    peak(fromMs = 0) {
      let renderer = 0;
      let browser = 0;
      for (const [t, rr, bb] of samples)
        if (t >= fromMs) {
          renderer = Math.max(renderer, rr);
          browser = Math.max(browser, bb);
        }
      return { renderer, browser };
    },
    median(fromMs, toMs) {
      const xs = samples
        .filter(([t]) => t >= fromMs && t <= toMs)
        .map(([, r]) => r)
        .sort((a, b) => a - b);
      return xs.length ? (xs[Math.floor(xs.length / 2)] as number) : NaN;
    },
  };
}

// ---------------------------------------------------------------------------
// Node (a referência da mesma rodada)
// ---------------------------------------------------------------------------

export interface NodeImportConfig {
  sources: { chapter: string; title?: string; file: string }[];
  dataDir?: string;
  profile: 'subteste' | 'salve' | 'generic';
  patchesDir?: string;
  only?: Record<string, number[]>;
  projectId: string;
  title: string;
  nowIso: string;
  /** Gravar os textos do projeto (`projectFiles`) nesta pasta (para comparar com o Worker). */
  filesOut?: string;
}

export interface NodeImportResult {
  ms: number;
  maxRSSMiB: number;
  slides: number;
  assets: number;
  mediaBytes: number;
  maxRetained: number;
  timing?: Record<string, number>;
}

/** A importação no Node num processo FILHO (`test/e2e/node-import.ts`): tempo só da importação e `maxRSS`. */
export function nodeImportChild(cfg: NodeImportConfig): Promise<NodeImportResult> {
  return new Promise((resolveP, reject) => {
    const child = spawn(process.execPath, [join(PKG_DIR, 'test', 'e2e', 'node-import.ts'), JSON.stringify(cfg)], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.stderr.on('data', (d: Buffer) => (err += d.toString()));
    child.on('exit', (code) => {
      const line = out.trim().split(/\r?\n/).at(-1) ?? '';
      if (code !== 0) return reject(new Error(`node-import saiu com ${code}: ${err.slice(-2000)}`));
      try {
        resolveP(JSON.parse(line) as NodeImportResult);
      } catch {
        reject(new Error(`saída inesperada: ${out.slice(-500)} ${err.slice(-500)}`));
      }
    });
  });
}

/** SHA-256 + data de modificação de cada arquivo (para "original intacto: antes = depois"). */
export function fingerprint(paths: string[]): Record<string, { sha256: string; mtimeMs: number; size: number }> {
  const out: Record<string, { sha256: string; mtimeMs: number; size: number }> = {};
  for (const p of paths) {
    const st = statSync(p);
    out[p] = { sha256: createHash('sha256').update(readFileSync(p)).digest('hex'), mtimeMs: st.mtimeMs, size: st.size };
  }
  return out;
}

/** Todos os arquivos (recursivo) de uma pasta. */
export function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name));
}
