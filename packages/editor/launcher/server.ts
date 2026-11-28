/**
 * LANÇADOR do editor (PLANO_F4 E02; docs/EDITOR.md §0, pergunta 7 do PLANO_F4): um servidor Node
 * MÍNIMO que serve o BUILD DE PRODUÇÃO do editor (nunca o Vite de desenvolvimento) com o MESMO
 * servidor de projetos do `vite.config.ts` (`dev/project-server.ts`: leitura, gravação com
 * `isTrustedWrite`, criar/copiar projeto, imagens) e abre o Edge em MODO APLICATIVO
 * (`msedge --app=<url>` — lá Ctrl+N/T/W chegam à página).
 *
 * - Só o próprio PC: escuta em 127.0.0.1; as rotas `/__vnbobo/*` ainda recusam outro endereço e outro
 *   `Host` (docs/EDITOR.md §8.8). O resto é o build estático do editor (público, sem dados).
 * - PORTA FIXA (padrão 5177): a origem (`http://localhost:5177`) é a chave do IndexedDB do navegador —
 *   diário de recuperação, Recentes e preferências só voltam se a origem for a mesma. Porta ocupada por
 *   OUTRO VNbobo (2º duplo clique) → só abre outra janela nele; por outro programa → tenta as seguintes
 *   (e avisa que o diário daquela origem é outro).
 * - Pasta de projetos FORA do pacote (atualizar = trocar o zip): `--projects <pasta>` (padrão do pacote
 *   portátil: `Documentos\VNbobo`); no repositório, `local/projects`.
 *
 * Uso no repositório (Erick): `node packages/editor/launcher/vnbobo.ts` (constrói o editor se preciso).
 * No pacote portátil: `VNbobo.cmd` → `node\node.exe app\server.mjs --projects …` (`launcher/package.ts`).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import {
  createProjectMiddleware,
  isLocalHostHeader,
  isLoopbackAddress,
  type EditorRoute,
  type Middleware,
} from '../dev/project-server.ts';

/** Porta padrão do lançador (a do `vite` é 5175 e a do `vite preview`, 5176). */
export const LAUNCHER_PORT = 5177;
/** Quantas portas seguintes tentar quando a padrão é de outro programa. */
const PORT_TRIES = 10;

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

export interface LauncherOptions {
  /** Pasta do BUILD do editor (com `index.html`). */
  dist: string;
  /** Pasta dos projetos (`<pasta>/<id>/project.json`) — criada se não existir. */
  projectsDir: string;
  /** Pasta dos exemplos somente leitura (padrão: nenhuma). */
  examplesDir?: string;
  /** Cache das variantes de imagem (padrão: o do servidor de projetos). */
  cacheDir?: string;
  /** Raiz que o servidor de projetos conhece (rotas de outras tarefas). */
  repoRoot?: string;
  /** Build do player (prévia/Publicar). */
  playerDist?: string;
  /** Porta (padrão `LAUNCHER_PORT`; `0` = qualquer livre — testes). */
  port?: number;
  /** Rotas extras (publicar, prévia) já carregadas — o pacote portátil as embute. */
  routes?: EditorRoute[];
  /** Procurar `dev/{publish,preview}-route.ts` ao lado do servidor (repositório). Padrão false. */
  routeFiles?: boolean;
  /**
   * W18 (VER-03): o que entra na IMPRESSÃO deste lançador além do `index.html` do build (`buildStamp`) — no
   * repositório, a data do código mais novo do servidor (`vnbobo.ts`): mudou só o servidor, também é outra versão.
   */
  stampExtra?: string;
  /**
   * W18 (VER-03): o build desta pasta pode ter sido RECONSTRUÍDO com um VNbobo aberto servindo a MESMA pasta (o
   * repositório: `npm run editor` depois de atualizar o código). Sem a impressão do VNbobo aberto (um de antes da W18),
   * não reaproveita. No pacote portátil cada versão tem a pasta dela: um VNbobo antigo aberto serve o PRÓPRIO build
   * (interface e servidor da mesma versão) e continua sendo reaproveitado.
   */
  strictReuse?: boolean;
  /** W19 (rename): a pasta de projetos antiga com jogos que não é a usada (`ProjectServerOptions.legacyLocal`). */
  legacyProjectsDir?: string;
  log?: (message: string) => void;
}

export interface RunningLauncher {
  url: string;
  port: number;
  /** `true` = já havia um VNbobo nesta porta (nada foi iniciado: só use a URL). */
  reused: boolean;
  /**
   * W18 (VER-03): o VNbobo que já estava na porta é de OUTRA versão (a janela preta de antes de atualizar o código, ou
   * de antes da W18, que não diz a versão): abrir a interface nova nele juntaria interface nova e servidor velho
   * (recursos novos somem, o Salvar é recusado com 422). Nada foi iniciado e nenhuma janela deve abrir.
   */
  otherVersion?: boolean;
  close(): Promise<void>;
}

/**
 * Rota da identidade do lançador (W18, VER-03): `{ vnbobo: true, novelo: true, build: <impressão>, dist: <chave da
 * pasta> }`. W19 (rename): também na rota ANTIGA, e com `novelo: true` — o lançador de antes do rename procura um
 * Novelo aberto por ela (e reaproveita/avisa em vez de abrir outro numa porta com outra origem).
 */
export const LAUNCHER_ID_PATH = '/__vnbobo/launcher';
export const LEGACY_LAUNCHER_ID_PATH = '/__novelo/launcher';

/** Identidade de um lançador aberto (a rota `LAUNCHER_ID_PATH`). */
export interface LauncherIdentity {
  /** Impressão do build + servidor (`buildStamp`). */
  readonly build: string;
  /** Chave da PASTA do build (hash do caminho — o caminho não sai do processo). */
  readonly dist: string;
}

/** Chave da pasta do build (o mesmo caminho = a mesma chave). */
export function distKey(dist: string): string {
  return createHash('sha256').update(resolve(dist).toLowerCase()).digest('hex').slice(0, 16);
}

/**
 * Impressão do que o lançador serve: o `index.html` do build (ele cita os arquivos com hash: qualquer mudança no editor
 * muda) + `extra`. Calculada na SUBIDA: o build reconstruído depois (o lançador novo faz isso antes de procurar a porta)
 * não muda a impressão do servidor que já estava aberto.
 */
export function buildStamp(dist: string, extra = ''): string {
  return createHash('sha256')
    .update(readFileSync(join(dist, 'index.html')))
    .update('|')
    .update(extra)
    .digest('hex')
    .slice(0, 24);
}

/**
 * A identidade do VNbobo na porta (`null` = não respondeu à rota: de antes da W18, ou não é VNbobo). W19: pergunta
 * pela rota nova e, sem resposta, pela antiga (um Novelo de antes do rename aberto: `{ novelo: true, … }`).
 */
export async function vnboboIdentityAt(port: number, fetcher: typeof fetch = fetch): Promise<LauncherIdentity | null> {
  for (const path of [LAUNCHER_ID_PATH, LEGACY_LAUNCHER_ID_PATH]) {
    try {
      const r = await fetcher(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) continue;
      const j = (await r.json()) as { vnbobo?: unknown; novelo?: unknown; build?: unknown; dist?: unknown };
      if ((j.vnbobo === true || j.novelo === true) && typeof j.build === 'string' && typeof j.dist === 'string')
        return { build: j.build, dist: j.dist };
    } catch {
      // não respondeu (ou respondeu a página do editor, não JSON): tenta a outra rota
    }
  }
  return null;
}

/**
 * Reaproveitar o VNbobo aberto? (W18, VER-03) O MESMO build: sim. Build de OUTRA pasta (outra versão do pacote
 * portátil): sim — ele serve a própria interface. A MESMA pasta com outro build (reconstruída com ele aberto) ou, com
 * `strict`, um VNbobo que não diz a identidade (de antes da W18): não — a interface nova falaria com o servidor velho.
 */
export function canReuse(theirs: LauncherIdentity | null, mine: LauncherIdentity, strict: boolean): boolean {
  if (!theirs) return !strict;
  return theirs.build === mine.build || theirs.dist !== mine.dist;
}

/** Caminho absoluto de `rel` DENTRO de `base` (o build é plano: nada de `..`). */
function staticPath(base: string, urlPath: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath).replace(/^\/+/, '');
  } catch {
    return null;
  }
  if (rel.includes('\0') || rel.includes('\\') || rel.split('/').some((s) => s === '..')) return null;
  const root = resolve(base);
  const full = resolve(root, rel || 'index.html');
  return full === root || full.startsWith(root + sep) ? full : null;
}

/** Arquivos do build com hash no nome (`assets/x-AbC123.js`): cache longo. */
const HASHED = /^\/assets\/.+-[A-Za-z0-9_-]{6,}\.[a-z0-9]+$/;

/** Atende o BUILD do editor (GET/HEAD); caminho sem arquivo = `index.html` (rotas do app). */
export function staticHandler(dist: string): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://localhost');
    let file = staticPath(dist, url.pathname);
    if (!file) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('caminho inválido');
      return;
    }
    let st = existsSync(file) ? statSync(file) : null;
    if (!st?.isFile()) {
      // rota do app (ou pasta): o index.html — mas arquivo de asset que falta é 404 de verdade
      if (extname(url.pathname)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('não encontrado');
        return;
      }
      file = join(dist, 'index.html');
      st = existsSync(file) ? statSync(file) : null;
      if (!st) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('build do editor ausente');
        return;
      }
    }
    res.writeHead(200, {
      'Content-Type': STATIC_MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': String(st.size),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': HASHED.test(url.pathname) ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
  };
}

/**
 * Responde como VNbobo? (porta ocupada por um lançador já aberto). W19: pela rota nova e, sem resposta, pela antiga
 * (um Novelo de antes do rename só conhece `/__novelo/…`; a nova, ele responde com a página do editor).
 */
export async function isVnboboAt(port: number, fetcher: typeof fetch = fetch): Promise<boolean> {
  for (const base of ['/__vnbobo/', '/__novelo/']) {
    try {
      const r = await fetcher(`http://127.0.0.1:${port}${base}api/projects`, { signal: AbortSignal.timeout(1500) });
      if (r.ok && (r.headers.get('content-type') ?? '').startsWith('application/json')) return true;
    } catch {
      // não respondeu: tenta a outra rota
    }
  }
  return false;
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise((done, fail) => {
    const onError = (e: Error): void => {
      server.off('listening', onListening);
      fail(e);
    };
    const onListening = (): void => {
      server.off('error', onError);
      done((server.address() as AddressInfo).port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

/** Sobe o lançador (ou reaproveita um VNbobo que já está na porta). */
export async function startLauncher(opts: LauncherOptions): Promise<RunningLauncher> {
  const log = opts.log ?? ((m: string) => console.log(m));
  if (!existsSync(join(opts.dist, 'index.html'))) throw new Error(`Build do editor não encontrado em ${opts.dist}`);
  await mkdir(opts.projectsDir, { recursive: true });
  const middleware: Middleware = createProjectMiddleware({
    roots: { local: opts.projectsDir, fixture: opts.examplesDir ?? join(opts.projectsDir, '.sem-exemplos') },
    ...(opts.cacheDir ? { cacheDir: opts.cacheDir } : {}),
    ...(opts.repoRoot ? { repoRoot: opts.repoRoot } : {}),
    ...(opts.playerDist ? { playerDist: opts.playerDist } : {}),
    ...(opts.routes ? { routes: opts.routes } : {}),
    ...(opts.legacyProjectsDir ? { legacyLocal: opts.legacyProjectsDir } : {}),
    noRouteFiles: !opts.routeFiles,
    log: (m) => log(`[vnbobo] ${m}`),
  });
  const serveStatic = staticHandler(opts.dist);
  const identity: LauncherIdentity = { build: buildStamp(opts.dist, opts.stampExtra), dist: distKey(opts.dist) };
  const server = createServer((req, res) => {
    if (
      [LAUNCHER_ID_PATH, LEGACY_LAUNCHER_ID_PATH].includes(req.url?.split('?')[0] ?? '') &&
      isLoopbackAddress(req.socket.remoteAddress) &&
      isLocalHostHeader(req.headers.host)
    ) {
      res
        .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ vnbobo: true, novelo: true, ...identity }));
      return;
    }
    middleware(req, res, () => serveStatic(req, res));
  });
  const wanted = opts.port ?? LAUNCHER_PORT;
  let port = -1;
  for (let i = 0; i < (wanted === 0 ? 1 : PORT_TRIES); i++) {
    const p = wanted === 0 ? 0 : wanted + i;
    try {
      port = await listen(server, p);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
      if (i === 0 && (await isVnboboAt(p))) {
        // 2º duplo clique: o VNbobo já está aberto nesta porta — só abrir outra janela nele. W18 (VER-03): não se ele
        // serve ESTA pasta com outro build (a página nova falaria com o servidor velho) — nada de janela, e o aviso
        const ok = canReuse(await vnboboIdentityAt(p), identity, opts.strictReuse === true);
        return {
          url: `http://localhost:${p}/`,
          port: p,
          reused: true,
          ...(ok ? {} : { otherVersion: true }),
          close: async () => undefined,
        };
      }
      log(
        `[vnbobo] a porta ${p} está ocupada por outro programa; tentando a ${p + 1} (o diário de recuperação desta porta é outro)`,
      );
    }
  }
  if (port < 0) throw new Error(`Nenhuma porta livre entre ${wanted} e ${wanted + PORT_TRIES - 1}.`);
  return {
    url: `http://localhost:${port}/`,
    port,
    reused: false,
    close: () =>
      new Promise<void>((done) => {
        server.closeAllConnections?.();
        server.close(() => done());
      }),
  };
}

/** Caminho do Edge no Windows (`null` = não achou). */
export function findEdge(env: NodeJS.ProcessEnv = process.env): string | null {
  const bases = [env['ProgramFiles(x86)'], env['ProgramFiles'], env['LOCALAPPDATA']].filter(Boolean) as string[];
  for (const base of bases) {
    const exe = join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

/**
 * Abre a URL no Edge em modo aplicativo (janela própria, sem barra de endereço). Sem Edge: o
 * navegador padrão. Não espera o navegador (processo solto).
 */
export function openAppWindow(url: string, log: (m: string) => void = console.log): void {
  const edge = process.platform === 'win32' ? findEdge() : null;
  const [cmd, args] = edge
    ? [edge, [`--app=${url}`]]
    : process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  try {
    const child = spawn(cmd as string, args as string[], { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => log(`Abra no Edge ou no Chrome: ${url}`));
    child.unref();
  } catch {
    log(`Abra no Edge ou no Chrome: ${url}`);
  }
}

export interface CliArgs {
  dist?: string;
  projects?: string;
  examples?: string;
  cache?: string;
  port?: number;
  open: boolean;
}

/** `--dist <pasta> --projects <pasta> --examples <pasta> --cache <pasta> --port <n> --no-open`. */
export function parseLauncherArgs(argv: readonly string[]): CliArgs {
  const out: CliArgs = { open: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Falta o valor de ${a}`);
      return v;
    };
    if (a === '--dist') out.dist = next();
    else if (a === '--projects') out.projects = next();
    else if (a === '--examples') out.examples = next();
    else if (a === '--cache') out.cache = next();
    else if (a === '--port') out.port = Number(next());
    else if (a === '--no-open') out.open = false;
    else throw new Error(`Opção desconhecida: ${a}`);
  }
  if (out.port !== undefined && !(Number.isInteger(out.port) && out.port >= 0 && out.port < 65536))
    throw new Error('--port inválida');
  return out;
}
