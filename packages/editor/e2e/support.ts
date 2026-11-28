/**
 * Apoio dos cenários no MICROSOFT EDGE (playwright-core, `channel: 'msedge'` — nunca baixa
 * navegadores). Todo cenário `e2e/<tarefa>-<nome>.ts` usa isto em vez de copiar o bootstrap:
 *
 * - `startEditor({ build })`: sobe o editor numa porta LIVRE (vários agentes rodam ao mesmo tempo).
 *   `build: true` (padrão dos cenários de DESEMPENHO) = `vite build` numa pasta temporária + `vite
 *   preview` com o mesmo servidor de projetos — o React de produção, sem StrictMode duplicando nem
 *   transformação sob demanda: as metas de EDITOR §6 valem AQUI. `build: false` = servidor de
 *   desenvolvimento (cenários só funcionais; ~4× mais lento). O "Jogar no Celular" e a prévia do site saem com o player
 *   EM DIA (W16, fechamento — pedido L11 4): sem `server.playerDist`, o do lançador (`resolvePlayerDist` da CLI);
 *   `freshPlayer: false` = o `packages/player/dist` como estiver (o de antes);
 * - `copyLocalProject(id)`: cópia dos JSON de `local/projects/<id>` numa pasta temporária (outros
 *   agentes reimportam `local/projects`); as imagens continuam vindo do original (`assetRoots`);
 * - `launchEdge()` + `watchProblems(page)`: Edge e coleta de erros de console/página/HTTP;
 * - `outDirFor(tarefa)`: `local/.cache/editor/<tarefa>/` (privado; cada tarefa na sua pasta — nada
 *   de um cenário sobrescrever o print do outro) ou a pasta temporária sem `local/`;
 * - `waitOpened(page)`: espera a abertura do projeto terminar (`window.__vnboboEditor.opened`);
 * - `measureInPage(page, tecla, …)`: mede DENTRO da página, do `keydown` até o store mudar, o
 *   palco mostrar o slide e a miniatura dele aparecer (Event Timing do navegador, não o relógio
 *   do Playwright, que soma a ida e volta do protocolo).
 *
 * Testes com dados reais copiam o projeto para uma pasta temporária (outros agentes reimportam
 * `local/projects`); pastas do computador (File System Access) entram por um
 * `FileSystemDirectoryHandle` do OPFS injetado pelo gancho de teste (o seletor nativo não é
 * automatizável) — E02.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { build, createServer, preview } from 'vite';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { editorConfig } from '../vite.config.ts';

export const EDITOR_DIR = resolve(import.meta.dirname, '..');
export const REPO_ROOT = resolve(EDITOR_DIR, '..', '..');

export interface EditorServer {
  /** URL base (`http://localhost:<porta>/`). */
  base: string;
  /** `build` = produção (`vite build` + `vite preview`); `dev` = servidor de desenvolvimento. */
  mode: 'build' | 'dev';
  /** Tempo do `vite build` (ms) e pasta do build (só `mode: 'build'`). */
  buildMs?: number;
  outDir?: string;
  close(): Promise<void>;
}

export interface StartEditorOptions {
  /** Build de PRODUÇÃO servido (padrão: false = servidor de desenvolvimento). */
  build?: boolean;
  /** Pastas do servidor de projetos (`copyLocalProject`). */
  server?: ProjectServerOptions;
  /**
   * O player do "Jogar no Celular"/da prévia do site quando `server.playerDist` não vem (padrão `true`): o do lançador
   * e do `vnbobo build` — `resolvePlayerDist` da CLI: `packages/player/dist` se estiver mais novo que as fontes,
   * senão o bundle de produção em `local/.cache/player/<impressão>` (um `vite build` de ~10–20 s na 1ª vez depois de
   * mudar o player). Antes (até a W16) os roteiros serviam o `packages/player/dist` como estivesse — o de 16/10
   * recusava um projeto com layouts da F5 (TESTE_COM_PESSOAS §9.8). `false` = o de antes.
   */
  freshPlayer?: boolean;
}

/** As opções do servidor de projetos com o player em dia (`StartEditorOptions.freshPlayer`). */
export async function serverWithPlayer(opts: StartEditorOptions): Promise<ProjectServerOptions | undefined> {
  if (opts.freshPlayer === false || opts.server?.playerDist) return opts.server;
  const { vnboboPaths, resolvePlayerDist } = await import('@vnbobo/cli/site');
  const player = await resolvePlayerDist(vnboboPaths(REPO_ROOT), (m) => console.log(m.trim()));
  return { ...opts.server, playerDist: player.dir };
}

const portOf = (address: string | AddressInfo | null | undefined, fallback: number): number =>
  address && typeof address === 'object' ? address.port : fallback;

/** Editor (com o servidor local de projetos) numa porta livre — produção ou desenvolvimento. */
export async function startEditor(opts: StartEditorOptions = {}): Promise<EditorServer> {
  const serverOpts = await serverWithPlayer(opts);
  if (opts.build) {
    const outDir = mkdtempSync(join(tmpdir(), 'vnbobo-editor-build-'));
    const config = {
      ...editorConfig({ ...(serverOpts ? { server: serverOpts } : {}), outDir }),
      configFile: false as const,
      root: EDITOR_DIR,
      logLevel: 'warn' as const,
    };
    const t0 = performance.now();
    await build(config);
    const buildMs = performance.now() - t0;
    const server = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
    const port = portOf(server.httpServer.address(), 5176);
    return {
      base: `http://localhost:${port}/`,
      mode: 'build',
      buildMs,
      outDir,
      close: async () => {
        await server.close();
        rmSync(outDir, { recursive: true, force: true });
      },
    };
  }
  const server = await createServer({
    ...editorConfig(serverOpts ? { server: serverOpts } : {}),
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
    server: { port: 0, strictPort: false, host: 'localhost' },
  });
  await server.listen();
  const port = portOf(server.httpServer?.address(), 5175);
  return { base: `http://localhost:${port}/`, mode: 'dev', close: () => server.close() };
}

export interface ProjectCopy {
  /** Opções do servidor: a raiz `local` aponta para a cópia; as imagens, para o original. */
  server: ProjectServerOptions;
  dir: string;
  cleanup(): void;
}

/**
 * Cópia de `local/projects/<id>` numa pasta temporária: só os JSON e pastas pequenas
 * (`project.json`, `chapters/`, `data/`, `import/`, `patches/`); `assets/` NÃO é copiada nem
 * ligada — o servidor lê as imagens do original pelo `assetRoots` (somente leitura).
 */
export function copyLocalProject(id: string): ProjectCopy {
  const src = join(REPO_ROOT, 'local', 'projects', id);
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-editor-projects-'));
  const dir = join(root, id);
  mkdirSync(dir);
  for (const name of readdirSync(src)) {
    if (name === 'assets') continue;
    cpSync(join(src, name), join(dir, name), { recursive: true });
  }
  return {
    server: { roots: { local: root }, assetRoots: { local: join(REPO_ROOT, 'local', 'projects') } },
    dir,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

/** Textos de tarefa/documento interno que não podem aparecer no build do usuário (PLANO_F4 §1.14). */
// Também o MODELO do texto de desenvolvimento (`tarefa ${…}`, `(tarefa `): a varredura só do texto pronto não via
// `em breve (tarefa ${…})` indo para o JS de produção (pedido 10 do E03, W5).
// F6 (L01): também as tarefas da F5/F6 (`tarefa V0x`/`L0x`) e os planos/desenhos novos (`PLANO_F5`–`F7`, `F6_DESENHO`).
export const INTERNAL_TEXT =
  /\btarefa [EVL]\d\d\b|\bPLANO_F[4-7]\b|F6_DESENHO|docs\/EDITOR\.md|\btarefa \$\{|\(tarefa /;

/** Procura texto interno nos JS do build (`dist/assets/*.js`). Devolve os achados. */
export function scanBuild(outDir: string): string[] {
  const dir = join(outDir, 'assets');
  const found: string[] = [];
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    if (!f.endsWith('.js')) continue;
    const m = readFileSync(join(dir, f), 'utf8').match(new RegExp(INTERNAL_TEXT.source, 'g'));
    if (m) found.push(`${f}: ${[...new Set(m)].join(', ')}`);
  }
  return found;
}

/**
 * Edge disparado por script entra em "modo de eficiência" no Windows e as medidas saem até 5× piores que as do editor
 * em primeiro plano (medido pelo E13, W6): `FOREGROUND_ARGS` desliga isso. Opcional (`args`) para não mudar a base
 * das medidas já registradas das outras tarefas.
 */
export const FOREGROUND_ARGS: readonly string[] = ['--disable-features=UseEcoQoSForBackgroundProcess'];

export function launchEdge(opts: { headed?: boolean; args?: readonly string[] } = {}): Promise<Browser> {
  return chromium.launch({
    channel: 'msedge',
    headless: !opts.headed,
    ...(opts.args?.length ? { args: [...opts.args] } : {}),
  });
}

/** Erros de console, de página e respostas HTTP ≥ 400 (a lista cresce enquanto a página vive). */
export function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => problems.push(`página: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  return problems;
}

/** Pasta de saída da tarefa (`smoke`, `E05`…). */
export function outDirFor(task: string): string {
  const dir = existsSync(join(REPO_ROOT, 'local'))
    ? join(REPO_ROOT, 'local', '.cache', 'editor', task)
    : join(tmpdir(), 'vnbobo-editor-e2e', task);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export interface OpenedReport {
  ok: boolean;
  cancelled: boolean;
  errors: string[];
  ms: Record<string, number>;
}

/** Espera a abertura do projeto terminar; devolve o relatório (`OpenReport`). */
export async function waitOpened(page: Page, timeoutMs = 120_000): Promise<OpenedReport> {
  const handle = await page.waitForFunction(
    () => (window as unknown as { __vnboboEditor?: { opened: unknown } }).__vnboboEditor?.opened ?? null,
    null,
    { timeout: timeoutMs },
  );
  return (await handle.jsonValue()) as OpenedReport;
}

export interface InPageTiming {
  /** keydown → documento novo no store. */
  storeMs: number;
  /** keydown → o palco mostra o slide selecionado (montado e visível). */
  stageMs: number;
  /** keydown → a miniatura do slide selecionado desenhada. */
  thumbMs: number | null;
}

/**
 * Pressiona `press` (sintaxe do Playwright, ex. `Control+d`) e mede dentro da página. O alvo é o
 * slide selecionado DEPOIS do comando (Ctrl+D seleciona a cópia; PageDown, o seguinte).
 */
export async function measureInPage(page: Page, press: string, timeoutMs = 15_000): Promise<InPageTiming> {
  await page.evaluate((timeout) => {
    type Store = {
      getState(): { doc: unknown; selection: { slide: string | null } };
      subscribe(fn: (s: { doc: unknown; selection: { slide: string | null } }) => void): () => void;
    };
    const w = window as unknown as {
      __vnboboEditor: { store: Store };
      __e2eTiming?: Promise<unknown>;
    };
    const store = w.__vnboboEditor.store;
    let t0 = 0;
    window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
    const before = store.getState().doc;
    const beforeSlide = store.getState().selection.slide;
    w.__e2eTiming = new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error('tempo esgotado esperando o palco/miniatura')), timeout);
      const unsub = store.subscribe((s) => {
        // o comando mudou o documento (Ctrl+D) ou o slide ativo (PageDown)
        if (!t0 || (s.doc === before && s.selection.slide === beforeSlide)) return;
        unsub();
        const storeMs = performance.now() - t0;
        const target = s.selection.slide;
        let stageMs = -1;
        let thumbMs = -1;
        const tick = (): void => {
          const now = performance.now() - t0;
          const stage = document.querySelector<HTMLElement>(
            `[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${target}"]`,
          );
          if (stageMs < 0 && stage && stage.style.opacity === '') stageMs = now;
          if (thumbMs < 0 && document.querySelector(`[data-testid="thumbnails"] [data-slide="${target}"] .nv-slide`))
            thumbMs = now;
          if (stageMs >= 0 && (thumbMs >= 0 || now > 3000)) {
            clearTimeout(limit);
            done({ storeMs, stageMs, thumbMs: thumbMs >= 0 ? thumbMs : null });
          } else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    });
  }, timeoutMs);
  await page.keyboard.press(press);
  return (await page.evaluate(
    () => (window as unknown as { __e2eTiming: Promise<unknown> }).__e2eTiming,
  )) as InPageTiming;
}
