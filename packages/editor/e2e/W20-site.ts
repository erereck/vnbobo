/**
 * W20 — o EDITOR COMO SITE no MICROSOFT EDGE (docs/W20_EDITOR_WEB.md §7): `npm run build:site` → `dist/site/` servido
 * por um servidor ESTÁTICO PURO (nenhuma rota do VNbobo) num SUBCAMINHO `/vnbobo/` (como o GitHub Pages), projetos
 * SINTÉTICOS (o modelo "Novela visual", PNG e WAV gerados aqui — nada dos jogos), 1366×768:
 *
 *  1. Novo › Novela visual › "Criar neste navegador" (≤ 3 s), editar uma fala, Ctrl+B, RECARREGAR → o mesmo projeto
 *     reabre (`?project=nav/<id>`) com a fala; a pasta existe no OPFS (`vnbobo-projetos/<id>/`, `editor.json` `owned`);
 *  2. F5: título › Novo jogo › 1ª fala;
 *  3. Inserir › Imagens (PNG) e Inserir › Áudio como música de fundo (WAV), Ctrl+B, recarregar: imagem no palco, som no
 *     projeto;
 *  4. Publicar › "Baixar site (.zip)" → descompactado em `local/.cache/w20/` → servido estático → o player abre,
 *     Novo jogo, avança até a 1ª ESCOLHA, a imagem aparece, a música está no `build.json` e é pedida com 200;
 *     `validateBuildManifest` ok; 0 erro no player. "Baixar para o itch.io (.zip)" → sem kit, com
 *     `game/fonts/LICENSES.txt`, dentro de `TARGET_LIMITS['itch-zip']`;
 *  5. Exportar .zip → Importar .zip num CONTEXTO NOVO do Edge → os mesmos arquivos byte a byte; o mesmo zip
 *     descompactado na pasta de projetos de um servidor de testes abre no modo servidor;
 *  6. Projetos neste navegador: renomear muda o título e mantém o ID; excluir pergunta e some do OPFS, dos Recentes e
 *     do diário;
 *  7. Silêncio: 0 erro de console, 0 resposta ≥ 400 e 0 pedido a `/__vnbobo/` nas páginas do editor; sem Contas,
 *     Atualizar do roteiro e Atualizações; "Jogar no Celular" explica;
 *  8. Peso e tempo: tamanho de `dist/site/editor` (editor/player/fontes), transferido na 1ª abertura e a 1ª abertura
 *     (cache frio, mediana de 5); o build NORMAL do editor não contém o texto do modo site (tree-shaking).
 *
 * Uso: `node packages/editor/e2e/W20-site.ts [--headed] [--skip-build]` (grava `local/.cache/w20/W20-site.json`).
 */
import { spawnSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';
import { unzipSync } from 'fflate';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { build } from 'vite';
import { checkTargetLimits } from '@vnbobo/deploy/browser';
import { validateBuildManifest } from '@vnbobo/format';
import { editorConfig } from '../vite.config.ts';
import { EDITOR_DIR, launchEdge, REPO_ROOT, startEditor, waitOpened, watchProblems } from './support.ts';

const HEADED = process.argv.includes('--headed');
const SKIP_BUILD = process.argv.includes('--skip-build');
const OUT = existsSync(join(REPO_ROOT, 'local'))
  ? join(REPO_ROOT, 'local', '.cache', 'w20')
  : join(tmpdir(), 'vnbobo-w20');
mkdirSync(OUT, { recursive: true });
const SITE = join(REPO_ROOT, 'dist', 'site');
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const data: Record<string, unknown> = {};
const check = (ok: boolean, name: string, detail?: unknown): void => {
  const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
  checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 2000) } : {}) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d ? ` — ${d.slice(0, 300)}` : ''}`);
};

// --- arquivos sintéticos ------------------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC[(c ^ b) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makePng(w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      raw[i] = x < w / 2 ? 220 : 30;
      raw[i + 1] = (y * 3) & 255;
      raw[i + 2] = x < w / 2 ? 40 : 200;
      raw[i + 3] = 255;
    }
  }
  const chunk = (type: string, body: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), body]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function makeWav(ms: number): Buffer {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const body = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) body.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + body.length, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(body.length, 40);
  return Buffer.concat([h, body]);
}

// --- servidor ESTÁTICO puro (sem nenhuma rota do VNbobo) -----------------------------------------------------------
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.wasm': 'application/wasm',
};
const mounts: { prefix: string; dir: string }[] = [];
const serverHits: string[] = [];
function serveStaticPure(port: number): Promise<Server> {
  const srv = createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    serverHits.push(p);
    const m = mounts.find((x) => p.startsWith(x.prefix));
    let f = m ? join(m.dir, p.slice(m.prefix.length)) : '';
    if (f && existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!f || !existsSync(f) || !statSync(f).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', TYPES[extname(f)] ?? 'application/octet-stream');
    res.end(readFileSync(f));
  });
  return new Promise((done, fail) => {
    srv.once('error', fail);
    srv.listen(port, '127.0.0.1', () => done(srv));
  });
}
async function freePortServer(): Promise<{ srv: Server; port: number }> {
  for (let port = 6820; port < 6900; port++) {
    try {
      return { srv: await serveStaticPure(port), port };
    } catch {
      // ocupada
    }
  }
  throw new Error('nenhuma porta livre em 6820–6899');
}

// --- ajudas do editor ----------------------------------------------------------------------------------------------
type Hooked = {
  __vnboboEditor: {
    store: {
      getState(): {
        doc: {
          project: {
            id: string;
            title: string;
            assets: Record<string, { kind: string; originalName: string }>;
            tracks: { id: string; asset: string }[];
          };
          slides: Record<string, { objects: { kind: string; id: string }[] }>;
        } | null;
        selection: { slide: string | null; objects: string[] };
        view: { ext: Record<string, unknown> };
      };
    };
    opened: unknown;
  };
};

/** A página do editor com a coleta de problemas e dos pedidos. */
async function editorPage(
  ctx: BrowserContext,
  label: string,
): Promise<{ page: Page; problems: string[]; requests: string[] }> {
  const page = await ctx.newPage();
  const problems = watchProblems(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  pages.push({ label, problems, requests });
  return { page, problems, requests };
}
const pages: { label: string; problems: string[]; requests: string[] }[] = [];

const docState = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return s.doc
      ? { id: s.doc.project.id, title: s.doc.project.title, assets: s.doc.project.assets, tracks: s.doc.project.tracks }
      : null;
  });
const slideText = (page: Page, sid: string) =>
  page.evaluate(
    (id) => JSON.stringify((window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[id] ?? null),
    sid,
  );

async function waitFreshOpen(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as unknown as Hooked).__vnboboEditor?.opened, null, { timeout: 60_000 });
}

async function save(page: Page): Promise<void> {
  await page.keyboard.press('Control+b');
  await page.waitForFunction(
    () => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as { isDirty(): boolean };
      return !s.isDirty();
    },
    null,
    { timeout: 30_000 },
  );
}

async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).click();
}

async function openFile(page: Page, item: string): Promise<void> {
  await page
    .getByRole('tab', { name: 'Arquivo' })
    .click()
    .catch(async () => page.locator('button:has-text("Arquivo")').first().click());
  await page.waitForSelector('[data-testid="start-screen"]', { timeout: 10_000 });
  await page.click(`[data-testid="${item}"]`);
}

/** Hash (sha256) de cada arquivo de uma pasta de projeto no OPFS. */
const opfsHashes = (page: Page, id: string) =>
  page.evaluate(async (pid) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('vnbobo-projetos');
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await root.getDirectoryHandle(pid);
    } catch {
      return null;
    }
    const out: Record<string, string> = {};
    const walk = async (d: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
      for await (const h of (d as unknown as { values(): AsyncIterable<FileSystemHandle> }).values()) {
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${h.name}/`);
        else {
          const buf = await (await (h as FileSystemFileHandle).getFile()).arrayBuffer();
          const hash = await crypto.subtle.digest('SHA-256', buf);
          out[`${prefix}${h.name}`] = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
        }
      }
    };
    await walk(dir, '');
    return out;
  }, id);

const sha = async (d: Uint8Array): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', d as BufferSource))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

function unzipTo(zip: Uint8Array, dir: string): string[] {
  rmSync(dir, { recursive: true, force: true });
  const files = unzipSync(zip);
  const names: string[] = [];
  for (const [name, d] of Object.entries(files)) {
    if (name.endsWith('/')) continue;
    const abs = join(dir, name);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, d);
    names.push(name);
  }
  return names.sort();
}

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};
const mb = (n: number): number => Math.round((n / 1e6) * 100) / 100;
function dirBytes(dir: string): number {
  let n = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    n += e.isDirectory() ? dirBytes(abs) : statSync(abs).size;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------------
const t00 = Date.now();
if (!SKIP_BUILD) {
  console.log('npm run build:site…');
  const r = spawnSync(process.execPath, [join(REPO_ROOT, 'scripts', 'build-site.ts')], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  check(r.status === 0, 'build:site terminou sem problema');
}
check(existsSync(join(SITE, 'editor', 'index.html')), 'dist/site/editor/index.html existe');
const sizes = {
  editorTotalMB: mb(dirBytes(join(SITE, 'editor'))),
  playerMB: mb(dirBytes(join(SITE, 'editor', 'player'))),
  fontsMB: mb(dirBytes(join(SITE, 'editor', 'fonts'))),
};
data['sizes'] = {
  ...sizes,
  editorOnlyMB: Math.round((sizes.editorTotalMB - sizes.playerMB - sizes.fontsMB) * 100) / 100,
};
check(
  sizes.editorTotalMB <= 25,
  `peso: dist/site/editor ${sizes.editorTotalMB} MB (meta ≤ 25 MB, sem .map)`,
  data['sizes'],
);

const { srv, port } = await freePortServer();
mounts.push({ prefix: '/vnbobo/', dir: SITE });
const BASE = `http://127.0.0.1:${port}/vnbobo/editor/`;
const browser: Browser = await launchEdge({ headed: HEADED });
const VIEW = { width: 1366, height: 768 };
const pngPath = join(OUT, 'Cenario Teste.png');
const wavPath = join(OUT, 'Tema Teste.wav');
writeFileSync(pngPath, makePng(640, 360));
writeFileSync(wavPath, makeWav(1500));

try {
  // ---- 8. 1ª abertura (cache frio, 5×) ------------------------------------------------------------------------------
  const opens: number[] = [];
  const transfers: number[] = [];
  const rawTransfers: number[] = [];
  for (let i = 0; i < 5; i++) {
    const ctx = await browser.newContext({ viewport: VIEW });
    const { page } = await editorPage(ctx, `abertura-${i}`);
    await page.goto(BASE);
    await page.waitForSelector('[data-testid="backstage-new"]', { timeout: 30_000 });
    opens.push(await page.evaluate(() => Math.round(performance.now())));
    await page.waitForTimeout(500);
    // o que a 1ª abertura baixou: o servidor de teste não comprime; o GitHub Pages serve HTML/JS/CSS/JSON com gzip —
    // a medida é a soma do gzip de cada arquivo de texto (e o tamanho cru do resto, as fontes woff2)
    const urls = await page.evaluate(() =>
      [...performance.getEntriesByType('navigation'), ...performance.getEntriesByType('resource')].map((e) => e.name),
    );
    let raw = 0;
    let gz = 0;
    for (const u of new Set(urls)) {
      const path = decodeURIComponent(new URL(u).pathname);
      if (!path.startsWith('/vnbobo/')) continue;
      let f = join(SITE, path.slice('/vnbobo/'.length));
      if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
      if (!existsSync(f)) continue;
      const buf = readFileSync(f);
      raw += buf.length;
      gz += /.(?:html|js|css|json|svg|txt)$/.test(f) ? gzipSync(buf).length : buf.length;
    }
    rawTransfers.push(raw);
    transfers.push(gz);
    await ctx.close();
  }
  data['firstOpen'] = {
    ms: opens,
    medianMs: median(opens),
    gzipMB: mb(median(transfers)),
    rawMB: mb(median(rawTransfers)),
  };
  check(median(opens) <= 4000, `1ª abertura: mediana ${median(opens)} ms (meta ≤ 4 s)`, opens);
  check(
    median(transfers) <= 3e6,
    `transferido na 1ª abertura: ${mb(median(transfers))} MB com gzip (como o Pages serve; ${mb(median(rawTransfers))} MB sem compressão; meta ≤ 3 MB)`,
  );

  // ---- 1. Novo no navegador, fala, Ctrl+B, recarregar ---------------------------------------------------------------
  const ctx = await browser.newContext({ viewport: VIEW, acceptDownloads: true });
  const { page } = await editorPage(ctx, 'editor');
  await page.goto(BASE);
  await page.waitForSelector('[data-testid="site-banner"]', { timeout: 30_000 });
  check(true, 'faixa "Você está usando o VNbobo no navegador" no Arquivo');
  await page.click('[data-testid="backstage-new"]');
  await page.click('[data-testid="template-novela-visual"]');
  const createLabel = await page.locator('[data-testid="create-project"]').innerText();
  const tNew = Date.now();
  await page.click('[data-testid="create-project"]');
  await waitFreshOpen(page);
  const newMs = Date.now() - tNew;
  const id = (await docState(page))?.id ?? '';
  check(
    createLabel.includes('neste navegador') && newMs <= 3000,
    `1: "Criar neste navegador" → aberto em ${newMs} ms (≤ 3 s)`,
    { createLabel, id },
  );
  check(page.url().endsWith(`?project=nav/${id}`), '1: a URL acompanha o projeto (?project=nav/<id>)', page.url());
  const LINE = 'Fala escrita no editor do navegador (W20).';
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s2"]').first().click();
  await page.getByRole('tab', { name: 'Fala' }).click();
  await page.getByTestId('speech-text').click();
  await page.keyboard.press('Control+t');
  await page.keyboard.type(LINE);
  await page.keyboard.press('Escape').catch(() => undefined);
  await save(page);
  await page.reload();
  await waitFreshOpen(page);
  const reopened = await docState(page);
  check(
    reopened?.id === id && (await slideText(page, 'cap1.s2')).includes(LINE),
    '1: RECARREGAR reabre o mesmo projeto com a fala editada',
    { id: reopened?.id, url: page.url() },
  );
  const meta = await page.evaluate(async (pid) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('vnbobo-projetos');
    const f = await (await (await root.getDirectoryHandle(pid)).getFileHandle('editor.json')).getFile();
    return JSON.parse(await f.text()) as { state?: string; uid?: string };
  }, id);
  check(meta.state === 'owned', `1: OPFS vnbobo-projetos/${id}/editor.json owned`, meta);
  data['new'] = { id, newMs, uid: meta.uid };

  // ---- 3. Inserir imagem e música de fundo, Ctrl+B, recarregar ------------------------------------------------------
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s2"]').first().click();
  await tab(page, 'Inserir');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('[data-command="insert.image"]:visible').first().click(),
  ]);
  await chooser.setFiles(pngPath);
  await page.waitForFunction(
    () =>
      Object.values((window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project.assets ?? {}).some(
        (a) => a.kind === 'image',
      ),
    null,
    { timeout: 20_000 },
  );
  const [chooser2] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('[data-command="insert.audio"]:visible').first().click(),
  ]);
  await chooser2.setFiles(wavPath);
  await page.waitForFunction(
    () => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      return !!s.doc && s.doc.slides[s.selection.slide ?? '']!.objects.some((o) => o.kind === 'media');
    },
    null,
    { timeout: 20_000 },
  );
  await tab(page, 'Reprodução');
  await page.locator('[data-command="playback.background"]:visible').first().click();
  const bgDialog = page.getByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
  await bgDialog.waitFor();
  await bgDialog.locator('[role="option"][data-slide="cap1.s5"]').click();
  await bgDialog.getByRole('button', { name: 'OK' }).click();
  await page.waitForTimeout(300);
  await save(page);
  await page.reload();
  await waitFreshOpen(page);
  const after = await docState(page);
  const imageAsset = Object.entries(after?.assets ?? {}).find(([, a]) => a.kind === 'image')?.[0] ?? null;
  const audioAsset = Object.entries(after?.assets ?? {}).find(([, a]) => a.kind === 'audio')?.[0] ?? null;
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s2"]').first().click();
  const imgOnStage = await page
    .waitForFunction(
      () =>
        [...document.querySelectorAll<HTMLImageElement>('[data-testid="slide-canvas"] img')].some(
          (i) => i.naturalWidth > 0,
        ) || [...document.querySelectorAll('[data-testid="slide-canvas"] image')].length > 0,
      null,
      { timeout: 15_000 },
    )
    .then(() => true)
    .catch(() => false);
  check(
    !!imageAsset && !!audioAsset && imgOnStage && (after?.tracks.length ?? 0) > 0,
    '3: depois de recarregar — imagem no palco e o som no projeto (música de fundo)',
    { imageAsset, audioAsset, tracks: after?.tracks },
  );

  // ---- 2. F5: título › Novo jogo › 1ª fala --------------------------------------------------------------------------
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s1"]').first().click();
  await tab(page, 'Apresentação de Slides');
  await page.getByRole('button', { name: /Do Começo do Jogo/ }).click();
  await page.waitForSelector('[data-testid="preview"] [data-screen="title"]', { timeout: 20_000 });
  const reqBeforeF5 = pages[pages.length - 1]!.requests.length;
  await page.click('[data-testid="preview"] [data-action="new-game"]');
  const previewAt = (): Promise<string | null> =>
    page.evaluate(
      () =>
        (
          (window as unknown as Hooked).__vnboboEditor.store.getState().view.ext['preview'] as
            { at?: string } | undefined
        )?.at ?? null,
    );
  let at = await previewAt();
  for (let i = 0; i < 40 && at !== 'cap1.s2'; i++) {
    if (at === 'cap1.s1') {
      const box = await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox();
      if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    await page.waitForTimeout(250);
    at = await previewAt();
  }
  const f5Requests = pages[pages.length - 1]!.requests.slice(reqBeforeF5).filter(
    (u) => !u.startsWith('blob:') && !u.startsWith('data:'),
  );
  check(at === 'cap1.s2', '2: F5 — título › Novo jogo › 1ª fala', { at });
  check(
    f5Requests.every((u) => u.startsWith(BASE)),
    `2: a prévia não pediu nada fora dos arquivos do editor (${f5Requests.length} pedido(s))`,
    f5Requests.slice(0, 10),
  );
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 }).catch(() => undefined);

  // ---- 7. o que some no site ---------------------------------------------------------------------------------------
  await tab(page, 'Apresentação de Slides');
  const phoneBtn = page.locator('[data-command="show.phone"]:visible').first();
  let phoneText = '';
  if (await phoneBtn.count()) {
    await phoneBtn.click();
    await page.waitForTimeout(500);
    phoneText = (await page.locator('body').innerText()).includes(
      'No navegador não dá para abrir o jogo no celular pela rede',
    )
      ? 'explica'
      : '';
    await phoneBtn.click().catch(() => undefined);
  }
  check(phoneText === 'explica', '7: "Jogar no Celular" mostra a explicação (sem servidor na rede)');
  await openFile(page, 'backstage-open');
  const fileNav = await page.locator('nav[aria-label="Arquivo"]').innerText();
  check(
    !/Contas de publicação|Atualizar do roteiro/.test(fileNav),
    '7: Arquivo sem "Contas de publicação" e sem "Atualizar do roteiro"',
    fileNav.replace(/\s+/g, ' '),
  );
  await page.click('[data-testid="backstage-options"]');
  await page.waitForTimeout(400);
  const optionsText = await page
    .locator('[role="dialog"]')
    .last()
    .innerText()
    .catch(() => '');
  check(!/Atualizações/.test(optionsText), '7: Opções sem "Atualizações"');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.locator('[data-testid="start-screen"]').count())
    await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
  await page.waitForSelector('[data-testid="start-screen"]', { state: 'detached', timeout: 10_000 });
  const statusText = await page.locator('body').innerText();
  check(!/Versão nova do VNbobo/.test(statusText), '7: barra de status sem "Atualizações do portátil"');

  // ---- 4. Publicar: site (.zip) e itch.io (.zip) --------------------------------------------------------------------
  await tab(page, 'Jogo');
  await page.locator('[data-command="game.publish"]:visible').first().click();
  await page.waitForSelector('[data-testid="web-publish-dialog"]', { timeout: 10_000 });
  const tPub = Date.now();
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    page.click('[data-testid="web-publish-site"]'),
  ]);
  const siteZipPath = join(OUT, 'site.zip');
  await dl.saveAs(siteZipPath);
  await page.waitForSelector('[data-testid="web-publish-dialog"][data-phase="done"]', { timeout: 60_000 });
  const publishMs = Date.now() - tPub;
  const siteZip = readFileSync(siteZipPath);
  const jogoDir = join(OUT, 'jogo');
  const siteNames = unzipTo(siteZip, jogoDir);
  const manifest = JSON.parse(readFileSync(join(jogoDir, 'game', 'build.json'), 'utf8')) as {
    media: Record<string, { file: string }>;
    images: Record<string, { file: string }>;
  };
  const mv = validateBuildManifest(manifest);
  check(
    mv.ok,
    '4: build.json do site baixado válido (validateBuildManifest)',
    mv.ok ? undefined : mv.errors.slice(0, 3),
  );
  check(
    [
      '.nojekyll',
      '_headers',
      'vercel.json',
      '.github/workflows/deploy.yml',
      'PUBLICAR.md',
      'game/retained.json',
      'index.html',
      'LICENSES.txt',
    ].every((f) => siteNames.includes(f)),
    `4: "Baixar site (.zip)": site + kit (${siteNames.length} arquivos, ${mb(siteZip.byteLength)} MB, ${publishMs} ms)`,
  );
  const musicFile = audioAsset ? manifest.media[audioAsset]?.file : undefined;
  check(!!musicFile, '4: a música está no build.json (media)', musicFile);
  data['publish'] = { publishMs, zipMB: mb(siteZip.byteLength), files: siteNames.length };
  // o player publicado, servido estático
  mounts.unshift({ prefix: '/jogo/', dir: jogoDir });
  const pctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const p = await pctx.newPage();
  const pprob = watchProblems(p);
  const mediaHits: { url: string; status: number }[] = [];
  p.on('response', (r) => {
    if (r.url().includes('/game/media/')) mediaHits.push({ url: r.url(), status: r.status() });
  });
  await p.goto(`http://127.0.0.1:${port}/jogo/`);
  await p.waitForFunction(() => !!(window as unknown as { __vnbobo?: unknown }).__vnbobo, null, { timeout: 30_000 });
  await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
  await p.evaluate(() => (window as unknown as { __vnbobo: { tapToPlay?(): Promise<void> } }).__vnbobo.tapToPlay?.());
  await p.getByRole('button', { name: 'Novo jogo' }).click({ timeout: 20_000 });
  const slideNow = (): Promise<string | null> =>
    p.evaluate(() => (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide());
  let cur = await slideNow();
  let sawImage = false;
  for (let i = 0; i < 60 && cur !== 'cap1.s4'; i++) {
    if (cur === 'cap1.s2' && !sawImage)
      sawImage = await p
        .waitForFunction(
          (asset) =>
            [...document.querySelectorAll<Element>('.nv-slide image, .nv-slide img, svg image')].some((el) =>
              (el.getAttribute('href') ?? (el as HTMLImageElement).src ?? '').includes(`game/media/${asset}`),
            ),
          imageAsset,
          { timeout: 5000 },
        )
        .then(() => true)
        .catch(() => false);
    const pt = await p.evaluate(
      () =>
        (window as unknown as { __vnbobo: { freePoint?(): { x: number; y: number } | null } }).__vnbobo.freePoint?.() ??
        null,
    );
    if (pt) await p.mouse.click(pt.x, pt.y);
    await p.waitForTimeout(350);
    cur = await slideNow();
  }
  await p.waitForTimeout(800);
  await p.screenshot({ path: join(OUT, 'W20-player-escolha.png') });
  check(cur === 'cap1.s4', '4: o player do site baixado: Novo jogo › … › a 1ª ESCOLHA', { cur });
  check(sawImage, '4: a imagem inserida aparece no player (game/media/<asset>…)');
  const musicHit = mediaHits.find((h) => musicFile && h.url.endsWith(musicFile));
  check(!!musicHit && musicHit.status === 200, '4: a música é pedida com 200', mediaHits.slice(0, 6));
  check(pprob.length === 0, `4: 0 erro de console/HTTP no player (${pprob.length})`, pprob.slice(0, 5));
  await pctx.close();
  // itch.io
  const [dl2] = await Promise.all([
    page.waitForEvent('download', { timeout: 120_000 }),
    page.click('[data-testid="web-publish-itch"]'),
  ]);
  const itchZip = readFileSync(await dl2.path());
  const itch = unzipSync(itchZip);
  const itchNames = Object.keys(itch).filter((n) => !n.endsWith('/'));
  const limits = checkTargetLimits(
    'itch-zip',
    itchNames.map((n) => ({ path: n, size: itch[n]!.byteLength })),
  );
  check(
    !itchNames.some(
      (n) => ['.nojekyll', '_headers', 'vercel.json', 'PUBLICAR.md'].includes(n) || n.startsWith('.github/'),
    ) &&
      itchNames.includes('game/fonts/LICENSES.txt') &&
      limits.refusals.length === 0,
    `4: "Baixar para o itch.io (.zip)": sem kit, com game/fonts/LICENSES.txt, dentro dos limites (${itchNames.length} arquivos)`,
    limits.refusals,
  );
  await page.click('[data-testid="web-publish-close"]');
  await page.waitForTimeout(300);

  // ---- 5. Exportar .zip → importar num contexto novo; abrir no modo servidor ----------------------------------------
  await openFile(page, 'backstage-export');
  const [dl3] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.click('[data-testid="export-zip"]'),
  ]);
  const projZipPath = join(OUT, `${id}.zip`);
  await dl3.saveAs(projZipPath);
  const projZip = new Uint8Array(readFileSync(projZipPath));
  const zipFiles = unzipSync(projZip);
  const zipHashes: Record<string, string> = {};
  for (const [n, d] of Object.entries(zipFiles)) if (!n.endsWith('/')) zipHashes[n.slice(id.length + 1)] = await sha(d);
  const origHashes = (await opfsHashes(page, id)) ?? {};
  const ctx2 = await browser.newContext({ viewport: VIEW });
  const { page: page2 } = await editorPage(ctx2, 'outro-perfil');
  await page2.goto(BASE);
  await page2.waitForSelector('[data-testid="import-zip"]', { timeout: 30_000 });
  await page2.setInputFiles('[data-testid="import-zip-input"]', projZipPath);
  await waitFreshOpen(page2);
  const importedId = (await docState(page2))?.id ?? '';
  const importedHashes = (await opfsHashes(page2, importedId)) ?? {};
  const keys = Object.keys(zipHashes).sort();
  const same = keys.every((k) => importedHashes[k] === zipHashes[k] && origHashes[k] === zipHashes[k]);
  check(
    importedId === id && same && keys.length === Object.keys(importedHashes).length,
    `5: Exportar .zip → Importar .zip num contexto NOVO: os ${keys.length} arquivos byte a byte iguais`,
    { importedId, keys: keys.length, imported: Object.keys(importedHashes).length },
  );
  await ctx2.close();
  // o mesmo zip na pasta de projetos de um servidor de testes (modo servidor)
  const serverRoot = join(OUT, 'servidor-projetos');
  unzipTo(projZip, serverRoot);
  const ed = await startEditor({ build: false, freshPlayer: false, server: { roots: { local: serverRoot } } });
  try {
    const sctx = await browser.newContext({ viewport: VIEW });
    const sp = await sctx.newPage();
    const sprob = watchProblems(sp);
    await sp.goto(`${ed.base}?project=local/${id}`);
    const rep = await waitOpened(sp);
    check(
      rep.ok && rep.errors.length === 0 && sprob.length === 0,
      '5: o zip descompactado na pasta de projetos abre no modo SERVIDOR (portátil ⇄ site)',
      { errors: rep.errors, sprob: sprob.slice(0, 3) },
    );
    await sctx.close();
  } finally {
    await ed.close();
  }

  // ---- 6. Projetos neste navegador: renomear e excluir --------------------------------------------------------------
  await page.goto(BASE); // sem ?project: a tela inicial (o projeto fica no OPFS)
  await page.waitForSelector(`[data-testid="browser-project-${id}"]`, { timeout: 30_000 });
  const card = page.locator(`[data-testid="browser-project-${id}"]`);
  await card.locator('[data-testid="browser-rename"]').click();
  await page.fill('[data-testid="browser-rename-input"]', 'Novela Renomeada');
  await page.click('[data-testid="browser-rename-ok"]');
  await page.waitForFunction(
    (pid) =>
      document.querySelector(`[data-testid="browser-project-${pid}"]`)?.textContent?.includes('Novela Renomeada'),
    id,
    { timeout: 10_000 },
  );
  const renamedTitle = await page.evaluate(async (pid) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('vnbobo-projetos');
    const f = await (await (await root.getDirectoryHandle(pid)).getFileHandle('project.json')).getFile();
    return JSON.parse(await f.text()) as { title: string; id: string };
  }, id);
  check(
    renamedTitle.title === 'Novela Renomeada' && renamedTitle.id === id,
    '6: renomear muda o título e mantém o ID (a pasta)',
    renamedTitle,
  );
  await card.locator('[data-testid="browser-delete"]').click();
  await page.waitForSelector('[data-testid="dialog-delete-project"]', { timeout: 10_000 });
  await page.click('[data-testid="choice-delete"]');
  await page.waitForSelector(`[data-testid="browser-project-${id}"]`, { state: 'detached', timeout: 10_000 });
  const gone = await page.evaluate(
    async ({ pid, uid }) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('vnbobo-projetos');
      let folder = true;
      try {
        await root.getDirectoryHandle(pid);
      } catch {
        folder = false;
      }
      const db = await new Promise<IDBDatabase>((ok, ko) => {
        const r = indexedDB.open('novelo-editor');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ko(r.error);
      });
      const get = (store: string, key: string): Promise<unknown> =>
        new Promise((ok) => {
          const r = db.transaction(store).objectStore(store).get(key);
          r.onsuccess = () => ok(r.result);
          r.onerror = () => ok('erro');
        });
      return {
        folder,
        recent: await get('recents', `nav:${pid}`),
        journal: uid ? await get('journal', uid) : undefined,
      };
    },
    { pid: id, uid: meta.uid ?? null },
  );
  check(
    !gone.folder && gone.recent === undefined && gone.journal === undefined,
    '6: excluir pergunta e some do OPFS, dos Recentes e do diário',
    gone,
  );
  await page.screenshot({ path: join(OUT, 'W20-abrir.png') });
  await ctx.close();
} catch (e) {
  check(false, `roteiro parou: ${(e as Error).message}`);
} finally {
  // ---- 7. silêncio nas páginas do editor ----------------------------------------------------------------------------
  const allProblems = pages.flatMap((p) => p.problems.map((x) => `${p.label}: ${x}`));
  const vnboboReqs = pages.flatMap((p) =>
    p.requests.filter((u) => u.includes('/__vnbobo/') || u.includes('/__novelo/')),
  );
  check(
    allProblems.length === 0,
    `7: 0 erro de console e 0 resposta ≥ 400 nas páginas do editor (${allProblems.length})`,
    allProblems.slice(0, 8),
  );
  check(
    vnboboReqs.length === 0 && !serverHits.some((h) => h.includes('/__vnbobo/')),
    `7: 0 pedido a /__vnbobo/ (${vnboboReqs.length})`,
    vnboboReqs.slice(0, 5),
  );
  await browser.close();
  srv.close();
}

// ---- 8. o build NORMAL não leva o texto do modo site (tree-shaking) ---------------------------------------------------
const normalOut = join(OUT, 'normal-dist');
await build({ ...editorConfig({ outDir: normalOut }), configFile: false, root: EDITOR_DIR, logLevel: 'warn' });
let hits = 0;
for (const f of readdirSync(join(normalOut, 'assets')))
  if (f.endsWith('.js') && readFileSync(join(normalOut, 'assets', f), 'utf8').includes('Projetos neste navegador'))
    hits++;
let siteHits = 0;
for (const f of readdirSync(join(SITE, 'editor', 'assets')))
  if (f.endsWith('.js') && readFileSync(join(SITE, 'editor', 'assets', f), 'utf8').includes('Projetos neste navegador'))
    siteHits++;
check(
  hits === 0 && siteHits > 0,
  `8: "Projetos neste navegador" no build normal: ${hits} arquivo(s) (site: ${siteHits})`,
);
rmSync(normalOut, { recursive: true, force: true });

const ok = checks.filter((c) => c.ok).length;
data['checks'] = checks;
data['summary'] = { ok, total: checks.length, minutes: Math.round((Date.now() - t00) / 600) / 100 };
writeFileSync(join(OUT, 'W20-site.json'), `${JSON.stringify(data, null, 2)}\n`);
console.log(`\nW20-site: ${ok}/${checks.length} ok (${join(OUT, 'W20-site.json')})`);
process.exit(ok === checks.length ? 0 : 1);
