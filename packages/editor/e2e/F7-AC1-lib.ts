/**
 * Apoio dos roteiros de ACEITAÇÃO da F7 (AC1 — `docs/PLANO_F7.md`, "AC1 ACEITAÇÃO DA F7") no MICROSOFT EDGE:
 * `e2e/F7-AC1-erick.ts` (o caminho do Erick contra o GitHub FALSO), `e2e/F7-AC1-friend.ts` (o caminho do amigo no
 * pacote portátil extraído fora do repositório) e `e2e/F7-AC1-run.ts` (as rodadas seguidas e o placar).
 *
 * - `AC1Report`: verificações com nome/detalhe e medidas, gravadas em `local/.cache/editor/F7-AC1/` (privado; sem
 *   `local/`, na pasta temporária);
 * - `spyChildren()`: espião de TODO processo filho do processo do roteiro (o servidor do editor roda nele): argv,
 *   ambiente, stdout e stderr de cada `spawn`/`execFile` — para o canário (PLANO_F7 regra 3: "argv, ambiente, stdout e
 *   stderr de cada filho"). Troca as funções do `node:child_process` e chama `syncBuiltinESMExports` (os `import {
 *   spawn }` dos módulos já carregados passam a ver o espião); os dados só são LIDOS (um ouvinte `data` a mais);
 * - `fileState`/`originalsState`: sha256 + data de modificação (originais somente leitura: antes = depois);
 * - `unzipTo`: extrai um `.zip` (o pacote portátil, o site) numa pasta — `fflate`, nada de programa externo;
 * - `itchHost`: a página de OUTRA origem com o `<iframe sandbox>` como o itch.io embute um jogo HTML5;
 * - `probeGuards`: pedidos de escrita "de fora" a cada rota do servidor local (o despachante nega por padrão);
 * - `playChapter`: joga um capítulo do começo ao fim por TOQUES no botão de "seguir" de cada slide.
 *
 * Nada dos jogos aqui: os textos são sintéticos; os jogos de verdade só entram pelos caminhos de `local/`.
 *
 * Dono: AC1 (F7).
 */
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import type { Frame, Page } from 'playwright-core';
import { outDirFor, REPO_ROOT } from './support.ts';

export const AC1_OUT = outDirFor('F7-AC1');

// ---------------------------------------------------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------------------------------------------------

export interface AC1Check {
  readonly name: string;
  readonly ok: boolean;
  /** Pulado (dado de `local/` ausente): não conta como verde nem como vermelho. */
  readonly skipped?: true;
  readonly detail?: string;
}

export class AC1Report {
  readonly checks: AC1Check[] = [];
  readonly data: Record<string, unknown> = {};
  readonly startedAt = new Date().toISOString();
  private readonly t0 = performance.now();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  check(ok: boolean, name: string, detail?: unknown): boolean {
    const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 3000) } : {}) });
    console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d && !ok ? ` — ${d.slice(0, 800)}` : ''}`);
    return ok;
  }
  skip(name: string, why: string): void {
    this.checks.push({ name, ok: true, skipped: true, detail: why });
    console.log(`PULADO ${name} — ${why}`);
  }
  set(key: string, value: unknown): void {
    this.data[key] = value;
  }
  get ok(): boolean {
    return this.checks.every((c) => c.ok);
  }
  get counts(): { passed: number; failed: number; skipped: number; total: number } {
    const skipped = this.checks.filter((c) => c.skipped).length;
    const failed = this.checks.filter((c) => !c.ok).length;
    return { passed: this.checks.length - failed - skipped, failed, skipped, total: this.checks.length };
  }
  /** Grava `<F7-AC1>/<nome>-<data>.json` (ou `file`) e devolve o caminho. */
  write(file?: string): string {
    const path = join(AC1_OUT, `${file ?? `${this.name}-${this.startedAt.slice(0, 19).replace(/[:T]/g, '-')}`}.json`);
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          name: this.name,
          startedAt: this.startedAt,
          wallMs: Math.round(performance.now() - this.t0),
          ok: this.ok,
          ...this.counts,
          checks: this.checks,
          data: this.data,
        },
        null,
        2,
      )}\n`,
    );
    return path;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Processos filhos
// ---------------------------------------------------------------------------------------------------------------------

export interface ChildRecord {
  readonly api: string;
  readonly argv: string[];
  readonly env: Record<string, string | undefined>;
  stdout: string;
  stderr: string;
  /** Entrada padrão escrita pelo pai (o cofre manda o segredo SÓ por aqui, como dado — F7_DESENHO §5). */
  stdinBytes: number;
}

type AnyFn = (...a: unknown[]) => unknown;

/**
 * Espião de processos filhos (ver o topo). Devolve a lista viva e `restore()`. Os dados de saída são lidos por um
 * ouvinte `data` a MAIS (o dono do filho continua recebendo tudo).
 */
export function spyChildren(): { readonly children: ChildRecord[]; restore(): void } {
  const cp = createRequire(import.meta.url)('node:child_process') as Record<string, AnyFn>;
  const children: ChildRecord[] = [];
  const names = ['spawn', 'execFile', 'exec', 'fork', 'spawnSync', 'execFileSync', 'execSync'] as const;
  const real = Object.fromEntries(names.map((n) => [n, cp[n]])) as Record<(typeof names)[number], AnyFn>;
  const envOf = (opts: unknown): Record<string, string | undefined> => {
    const e = opts && typeof opts === 'object' ? (opts as { env?: Record<string, string | undefined> }).env : undefined;
    return { ...(e ?? process.env) };
  };
  const record = (api: string, args: unknown[]): ChildRecord => {
    const cmd = String(args[0] ?? '');
    const list = Array.isArray(args[1]) ? (args[1] as unknown[]).map(String) : [];
    const opts = Array.isArray(args[1]) ? args[2] : args[1];
    const r: ChildRecord = { api, argv: [cmd, ...list], env: envOf(opts), stdout: '', stderr: '', stdinBytes: 0 };
    children.push(r);
    return r;
  };
  const tap = (r: ChildRecord, child: unknown): void => {
    const c = child as {
      stdout?: { on(e: string, f: (d: Buffer) => void): void } | null;
      stderr?: { on(e: string, f: (d: Buffer) => void): void } | null;
      stdin?: { write: AnyFn } | null;
    };
    c.stdout?.on('data', (d: Buffer) => (r.stdout += d.toString('latin1')));
    c.stderr?.on('data', (d: Buffer) => (r.stderr += d.toString('latin1')));
    const stdin = c.stdin as { write: AnyFn; end: AnyFn } | null | undefined;
    if (stdin) {
      // `end(dados)` não passa pelo `write` da instância: os dois contam
      const count = (chunk: unknown): void => {
        if (typeof chunk === 'string' || chunk instanceof Uint8Array) r.stdinBytes += Buffer.byteLength(chunk);
      };
      const w = stdin.write.bind(stdin);
      const e = stdin.end.bind(stdin);
      stdin.write = (...a: unknown[]) => {
        count(a[0]);
        return w(...a);
      };
      stdin.end = (...a: unknown[]) => {
        if (typeof a[0] !== 'function') count(a[0]);
        return e(...a);
      };
    }
  };
  for (const n of ['spawn', 'execFile', 'exec', 'fork'] as const) {
    cp[n] = function (this: unknown, ...args: unknown[]) {
      const r = record(n, args);
      const child = real[n].apply(this, args);
      tap(r, child);
      return child;
    };
  }
  for (const n of ['spawnSync', 'execFileSync', 'execSync'] as const) {
    cp[n] = function (this: unknown, ...args: unknown[]) {
      const r = record(n, args);
      const out = real[n].apply(this, args) as { stdout?: unknown; stderr?: unknown } | Buffer | string;
      const text = (x: unknown): string =>
        typeof x === 'string' ? x : x instanceof Uint8Array ? Buffer.from(x).toString('latin1') : '';
      if (out && typeof out === 'object' && !(out instanceof Uint8Array)) {
        r.stdout += text(out.stdout);
        r.stderr += text(out.stderr);
      } else r.stdout += text(out);
      return out;
    };
  }
  syncBuiltinESMExports();
  return {
    children,
    restore() {
      for (const n of names) cp[n] = real[n];
      syncBuiltinESMExports();
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Originais somente leitura
// ---------------------------------------------------------------------------------------------------------------------

export interface FileState {
  readonly sha256: string;
  readonly mtimeMs: number;
  readonly size: number;
}

export function fileState(path: string): FileState {
  const st = statSync(path);
  return {
    sha256: createHash('sha256').update(readFileSync(path)).digest('hex'),
    mtimeMs: st.mtimeMs,
    size: st.size,
  };
}

/** sha256 + data de TODOS os originais do catálogo (`local/games.json`: fontes e pastas de dados). */
export function originalsState(): Record<string, FileState> {
  const catalog = join(REPO_ROOT, 'local', 'games.json');
  const out: Record<string, FileState> = {};
  if (!existsSync(catalog)) return out;
  const games = JSON.parse(readFileSync(catalog, 'utf8')) as Record<
    string,
    { dataDir?: string; sources?: (string | { file?: string; path?: string })[] }
  >;
  const add = (p: string): void => {
    if (!existsSync(p)) return;
    if (statSync(p).isDirectory()) {
      for (const e of readdirSync(p)) add(join(p, e));
      return;
    }
    out[p] = fileState(p);
  };
  for (const [k, g] of Object.entries(games)) {
    if (k.startsWith('$') || !g || typeof g !== 'object') continue;
    for (const s of g.sources ?? []) {
      const p = typeof s === 'string' ? s : (s.file ?? s.path);
      if (p) add(p);
    }
    if (g.dataDir) add(g.dataDir);
  }
  return out;
}

/** Diferenças entre dois retratos (arquivo a mais, a menos ou mudado). */
export function stateDiff(a: Record<string, FileState>, b: Record<string, FileState>): string[] {
  const out: string[] = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k];
    const y = b[k];
    if (!x || !y || x.sha256 !== y.sha256 || x.mtimeMs !== y.mtimeMs || x.size !== y.size) out.push(k);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Zip
// ---------------------------------------------------------------------------------------------------------------------

/** Extrai `zip` em `dir` (cria as pastas). Devolve o número de arquivos. Recusa caminho que sairia da pasta. */
export function unzipTo(zip: string, dir: string): number {
  const entries = unzipSync(new Uint8Array(readFileSync(zip)));
  const root = resolve(dir);
  let n = 0;
  for (const [name, bytes] of Object.entries(entries)) {
    if (name.endsWith('/')) continue;
    const p = resolve(root, ...name.split('/'));
    if (!p.startsWith(root + (root.endsWith('\\') ? '' : '\\')) && !p.startsWith(`${root}/`))
      throw new Error(`entrada do zip fora da pasta: ${name}`);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, bytes);
    n++;
  }
  return n;
}

/** Nomes das entradas de um zip (para conferir o que foi empacotado). */
export function zipEntries(zip: string): string[] {
  return Object.keys(unzipSync(new Uint8Array(readFileSync(zip)))).filter((n) => !n.endsWith('/'));
}

// ---------------------------------------------------------------------------------------------------------------------
// itch.io: o jogo num iframe de OUTRA origem
// ---------------------------------------------------------------------------------------------------------------------

/**
 * O `sandbox` e o `allow` com que o itch.io embute um jogo HTML5 (o jogo vem de outro domínio, `*.itch.zone`, dentro
 * da página do itch.io). Conferido à mão na página de um jogo publicado — item MANUAL da AC1 (d) reconferir no itch de
 * verdade (`docs/TESTE_COM_PESSOAS.md`, F7).
 */
export const ITCH_SANDBOX =
  'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-modals allow-orientation-lock allow-downloads';
export const ITCH_ALLOW = 'autoplay; fullscreen *; gamepad; accelerometer; gyroscope';

export interface ItchHost {
  /** Endereço da página "do itch" (outra origem que a do jogo). */
  readonly url: string;
  close(): Promise<void>;
}

/** Página de OUTRA origem (`localhost`) com o jogo (`127.0.0.1`) num `<iframe>` com o sandbox do itch. */
export async function itchHost(gameUrl: string): Promise<ItchHost> {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Página do jogo (itch falso)</title><style>html,body{margin:0;height:100%;background:#222}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style></head><body><iframe id="game_drop" src="${gameUrl}" sandbox="${ITCH_SANDBOX}" allow="${ITCH_ALLOW}" allowfullscreen="true" scrolling="no"></iframe></body></html>`;
  const server: Server = createServer((req, res) => {
    if (req.url === '/' || req.url?.startsWith('/?')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html);
    } else if (req.url === '/favicon.ico') res.writeHead(204).end();
    else res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404');
  });
  await new Promise<void>((ok) => server.listen(0, 'localhost', () => ok()));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://localhost:${port}/`,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Guardas do servidor local (o despachante nega por padrão)
// ---------------------------------------------------------------------------------------------------------------------

export interface GuardProbe {
  readonly path: string;
  readonly method: string;
  readonly how: string;
  readonly status: number;
}

/**
 * Escrita "de fora" em cada rota: (i) sem `X-VNbobo-Editor`, (ii) com `Origin` de outro site, (iii) com
 * `Sec-Fetch-Site: cross-site` — todas têm de dar 403 (o (iv), endereço fora do loopback, é do teste de contrato:
 * o servidor só escuta no loopback). `paths` = caminhos de rota (`/__vnbobo/<rota>/<ação>`).
 */
export async function probeGuards(base: string, paths: readonly string[]): Promise<GuardProbe[]> {
  const out: GuardProbe[] = [];
  const hows: Record<string, Record<string, string>> = {
    'sem X-VNbobo-Editor': { 'Content-Type': 'application/json' },
    'Origin de outro site': {
      'Content-Type': 'application/json',
      'X-VNbobo-Editor': '1',
      Origin: 'https://site-de-fora.example',
    },
    'Sec-Fetch-Site: cross-site': {
      'Content-Type': 'application/json',
      'X-VNbobo-Editor': '1',
      'Sec-Fetch-Site': 'cross-site',
    },
  };
  for (const path of paths)
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH'])
      for (const [how, headers] of Object.entries(hows)) {
        const r = await fetch(new URL(path, base), {
          method,
          headers,
          body: method === 'DELETE' ? null : '{}',
          redirect: 'manual',
        });
        await r.arrayBuffer().catch(() => undefined);
        out.push({ path, method, how, status: r.status });
      }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Jogar um capítulo por toques
// ---------------------------------------------------------------------------------------------------------------------

type PlayerHook = {
  __vnbobo: {
    ready: Promise<void>;
    slide(): string | null;
    screen?(): string;
    errors(): string[];
    objectPoint?(id: string): { x: number; y: number } | null;
  };
};

/** O que o roteiro precisa de uma página do player (a página inteira ou o `iframe` do itch). */
export interface PlayerSurface {
  readonly frame: Page | Frame;
  /** Toque de verdade (o `touchscreen` da PÁGINA; ponto em coordenadas da página). */
  tap(x: number, y: number): Promise<void>;
  /** Deslocamento do quadro na página (o iframe ocupa a tela toda: 0, 0). */
  readonly offset: { x: number; y: number };
}

export const slideOf = (s: PlayerSurface): Promise<string | null> =>
  s.frame.evaluate(() => (window as unknown as PlayerHook).__vnbobo.slide());
export const screenOf = (s: PlayerSurface): Promise<string | null> =>
  s.frame.evaluate(() => (window as unknown as Partial<PlayerHook>).__vnbobo?.screen?.() ?? null);
export const gameErrors = (s: PlayerSurface): Promise<string[]> =>
  s.frame.evaluate(() => (window as unknown as PlayerHook).__vnbobo.errors());

/** Espera o gancho do player e o `ready`. */
export async function playerReady(s: PlayerSurface, timeoutMs = 60_000): Promise<void> {
  await s.frame.waitForFunction(() => (window as unknown as Partial<PlayerHook>).__vnbobo !== undefined, null, {
    timeout: timeoutMs,
  });
  await s.frame.evaluate(() => (window as unknown as PlayerHook).__vnbobo.ready);
}

/** Espera a tela do player (`tap`, `title`, `game`…). */
export async function waitScreen(s: PlayerSurface, want: string, timeoutMs = 60_000): Promise<void> {
  await s.frame.waitForFunction((w) => (window as unknown as Partial<PlayerHook>).__vnbobo?.screen?.() === w, want, {
    timeout: timeoutMs,
    polling: 100,
  });
}

/** Toca no centro de um elemento do quadro. */
export async function tapSelector(s: PlayerSurface, selector: string, timeoutMs = 60_000): Promise<void> {
  const box = await s.frame.locator(selector).first().boundingBox({ timeout: timeoutMs });
  if (!box) throw new Error(`sem ${selector}`);
  await s.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** Toca num objeto do slide pelo ID (o ponto que o player diz que acerta o objeto). */
export async function tapObject(s: PlayerSurface, id: string): Promise<boolean> {
  const pt = await s.frame.evaluate((x) => (window as unknown as PlayerHook).__vnbobo.objectPoint?.(x) ?? null, id);
  if (!pt) return false;
  await s.tap(pt.x + s.offset.x, pt.y + s.offset.y);
  return true;
}

/** O botão do título: "Novo jogo" ou "Continuar" (que leva o nome do capítulo: "Continuar — Parte 1"). */
export const TITLE_BUTTON = { 'Novo jogo': /^Novo jogo$/, Continuar: /^Continuar\b/ } as const;

/** "Toque para jogar" → título → "Novo jogo" (ou "Continuar") por toques. */
export async function enterGame(s: PlayerSurface, button: keyof typeof TITLE_BUTTON): Promise<void> {
  await waitScreen(s, 'tap');
  await tapSelector(s, '[data-nv-action="tap-to-play"]');
  await waitScreen(s, 'title');
  await s.frame.waitForTimeout(400);
  const b = s.frame.getByRole('button', { name: TITLE_BUTTON[button] });
  const box = await b.first().boundingBox({ timeout: 30_000 });
  if (!box) throw new Error(`sem o botão ${button}`);
  await s.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** Espera o slide mudar de `from` (ou aparecer o 1º); devolve o novo ou `null` se a tela saiu do jogo. */
export async function nextSlide(s: PlayerSurface, from: string | null, timeoutMs = 20_000): Promise<string | null> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const [slide, screen] = await Promise.all([slideOf(s), screenOf(s)]);
    if (screen !== 'game' && screen !== 'loading' && from !== null) return null;
    if (slide && slide !== from) return slide;
    await s.frame.waitForTimeout(80);
  }
  throw new Error(`o slide não mudou de ${from ?? '(nenhum)'} em ${timeoutMs} ms`);
}

/**
 * Joga do slide atual até o FIM do capítulo tocando, em cada slide, no objeto `follow(slide)` (o botão "seguir").
 * O fim é o `onEnd` do capítulo: `endShow` = o player volta ao título (`endScreen: 'title'`); `loop` ("repetir até
 * Esc" do PowerPoint, o padrão do perfil genérico) = o "seguir" do último slide volta ao 1º (`wrappedTo`).
 */
export async function playChapter(
  s: PlayerSurface,
  follow: (slide: string) => string | null,
  opts: { maxSlides?: number; loop?: boolean; onSlide?: (slide: string, index: number) => Promise<void> } = {},
): Promise<{ slides: string[]; endScreen: string | null; wrappedTo: string | null; ms: number }> {
  const t0 = Date.now();
  const seen: string[] = [];
  let cur = await nextSlide(s, null, 60_000);
  while (cur) {
    if (opts.loop && seen.length > 1 && cur === seen[0])
      return { slides: seen, endScreen: await screenOf(s), wrappedTo: cur, ms: Date.now() - t0 };
    seen.push(cur);
    if (opts.onSlide) await opts.onSlide(cur, seen.length - 1);
    if (seen.length > (opts.maxSlides ?? 500))
      throw new Error(`capítulo sem fim (laço?): ${seen.slice(0, 40).join(' → ')}`);
    const target = follow(cur);
    if (!target) throw new Error(`sem botão de seguir no slide ${cur}`);
    // a entrada do slide (transição, animação de entrada) ainda pode estar rodando: o toque espera o alvo existir
    let tapped = false;
    for (let i = 0; i < 50 && !tapped; i++) {
      tapped = await tapObject(s, target);
      if (!tapped) await s.frame.waitForTimeout(100);
    }
    if (!tapped) throw new Error(`o objeto ${target} não está tocável no slide ${cur}`);
    const before = cur;
    cur = await nextSlide(s, before).catch(async (e: unknown) => {
      // 1 nova tentativa (o 1º toque pode ter caído durante a transição de entrada)
      await tapObject(s, target);
      return nextSlide(s, before).catch(() => {
        throw e;
      });
    });
  }
  return { slides: seen, endScreen: await screenOf(s), wrappedTo: null, ms: Date.now() - t0 };
}
