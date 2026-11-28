/**
 * O PROGRAMA do pacote Windows de um jogo (F8.10; F8_DESENHO §6) — vira `app\jogo.mjs` no pacote (os tipos são
 * removidos pelo `stripTypeScriptTypes` do Node na hora de empacotar: este arquivo só importa `node:*` e só usa
 * TypeScript "apagável"). O `<Jogo>.cmd` roda `node\node.exe app\jogo.mjs` minimizado.
 *
 * - **Servidor estático SÓ LEITURA** do site em `jogo\`, só em `127.0.0.1`, na **porta fixa** do `app\jogo.json`
 *   (derivada do ID do projeto — `gamePort`): a origem é a chave dos saves no IndexedDB, então a porta NUNCA muda calada.
 *   O `index.html` sai com `<meta name="vnbobo-host" content="windows">` (o player passa a saber sair —
 *   `player/src/title/package-host.ts`). Rotas próprias (só com `Host` local): `GET /__vnbobo/id` (quem sou),
 *   `POST /__vnbobo/sair` (fecha o navegador do jogo e depois o servidor) e `POST /__vnbobo/janela` (outra janela) — as
 *   duas `POST` exigem o cabeçalho `X-VNbobo-Jogo` (uma página de outra origem não consegue mandá-lo sem a pré-checagem
 *   do CORS, que este servidor nunca aprova).
 * - **Abrir**: porta livre → sobe o servidor e abre a janela. Porta respondendo como ESTE jogo (`/__vnbobo/id`) → só
 *   pede outra janela a ele e sai (nenhum servidor novo). Outra versão deste jogo → mensagem. Outro programa → mensagem
 *   clara e NENHUMA outra porta.
 * - **Janela**: Edge `--app` com perfil próprio (`%LOCALAPPDATA%\VNbobo\jogos\<id>\navegador`), `--no-first-run
 *   --no-default-browser-check` e o resto de `GAME_WINDOW_FLAGS` (sem sincronizar com a conta), SEM `detached`, com o
 *   canal de depuração por PIPE (só este processo fala com ele: o "Sair" fecha o navegador com educação, sem a tela
 *   "restaurar páginas"). Sem Edge, o Chrome com as mesmas opções;
 *   sem os dois, o navegador padrão com aviso (o servidor fica até o "Sair" ou fechar a janela minimizada).
 * - **Fechar**: o servidor encerra quando o processo principal do navegador do perfil termina E o `lockfile` do perfil
 *   some (o Chromium o apaga ao sair) — fechar pelo X não deixa `node.exe`. A 2ª abertura que entrega a janela ao
 *   navegador já aberto não conta como término (o processo dela não é o acompanhado).
 *
 * O servidor estático e o `findEdge` são COPIADOS (com crédito) do lançador do portátil do editor
 * (`packages/editor/launcher/server.ts`: `staticPath`, `findEdge`, `listen`) — a CLI não depende do editor; um teste
 * confere que os dois acham o mesmo Edge (`cli/test/windows-package.test.ts`).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  createReadStream,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, resolve, sep } from 'node:path';
import type { Readable, Writable } from 'node:stream';

/** Rota da identidade do jogo. */
export const ID_PATH = '/__vnbobo/id';
/** Rota do "Sair" (fecha a janela e o servidor). */
export const QUIT_PATH = '/__vnbobo/sair';
/** Rota de "outra janela" (2ª abertura com o jogo aberto). */
export const WINDOW_PATH = '/__vnbobo/janela';
/** Cabeçalho exigido nas rotas `POST` (minúsculo, como o Node entrega). */
export const ACTION_HEADER = 'x-vnbobo-jogo';
/** A marca no `index.html` servido: o player sabe que está no pacote Windows. */
export const HOST_META = '<meta name="vnbobo-host" content="windows" />';
/** Faixa das portas dos jogos (`gamePort`): fora da faixa dinâmica do Windows (49152+) e das portas comuns. */
export const PORT_BASE = 20000;
export const PORT_SPAN = 9000;
/** Quanto esperar o navegador fechar com educação depois do "Sair" antes de encerrar à força (ms). */
const QUIT_GRACE_MS = 4000;

/** O que o empacotador grava em `app\jogo.json`. */
export interface GameInfo {
  /** ID do projeto (`BuildManifest.projectId`). */
  readonly id: string;
  /** Título do jogo (janela e mensagens). */
  readonly title: string;
  /** Porta fixa (`gamePort(id)`). */
  readonly port: number;
  /** Impressão do site empacotado (outra versão do mesmo jogo = outra impressão). */
  readonly build: string;
}

/** A porta fixa de um jogo: FNV-1a de 32 bits do ID, na faixa `PORT_BASE`…`PORT_BASE + PORT_SPAN - 1`. */
export function gamePort(id: string): number {
  let h = 0x811c9dc5;
  for (const ch of id) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return PORT_BASE + (h % PORT_SPAN);
}

/** Tipos MIME do site (os mesmos de `cli/src/server.ts#MIME_TYPES` — conferido por teste). */
export const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

// ---------------------------------------------------------------------------------------------------------------------
// Servidor estático (copiado do lançador do editor, com crédito)
// ---------------------------------------------------------------------------------------------------------------------

/** Caminho absoluto de `urlPath` DENTRO de `base` (nada de `..`, `\` nem NUL). Cópia de `launcher/server.ts`. */
export function staticPath(base: string, urlPath: string): string | null {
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

/** O `index.html` com a marca do hospedeiro logo depois do `<head>` (uma vez só). */
export function withHostMeta(html: string): string {
  if (html.includes(HOST_META)) return html;
  const m = /<head\b[^>]*>/i.exec(html);
  if (!m) return `${HOST_META}\n${html}`;
  const at = m.index + m[0].length;
  return `${html.slice(0, at)}\n    ${HOST_META}${html.slice(at)}`;
}

/** `Host` deste servidor (`127.0.0.1:<porta>` ou `localhost:<porta>`)? Protege as rotas contra DNS rebinding. */
export function isOwnHost(host: string | undefined, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Faixa `bytes=a-b` de um arquivo de `size` bytes (`null` = sem faixa válida: o arquivo inteiro). */
function byteRange(header: string | undefined, size: number): { start: number; end: number } | null {
  const m = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null;
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  return start <= end && start < size ? { start, end } : null;
}

/** Atende o site (GET/HEAD; caminho de pasta = o `index.html` dela; nada é gravado). */
export function siteHandler(siteDir: string): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const method = req.method ?? 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    let file = staticPath(siteDir, url.pathname);
    if (!file) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('caminho inválido');
      return;
    }
    let st = existsSync(file) ? statSync(file) : null;
    if (st?.isDirectory()) {
      file = join(file, 'index.html');
      st = existsSync(file) ? statSync(file) : null;
    }
    if (!st?.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('não encontrado');
      return;
    }
    const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const base = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-cache' };
    if (/[\\/]index\.html$/i.test(file) && file.startsWith(resolve(siteDir) + sep)) {
      const body = Buffer.from(withHostMeta(readFileSync(file, 'utf8')), 'utf8');
      res.writeHead(200, { ...base, 'Content-Length': String(body.length) });
      res.end(method === 'HEAD' ? undefined : body);
      return;
    }
    const range = byteRange(req.headers.range, st.size);
    if (range) {
      res.writeHead(206, {
        ...base,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${range.start}-${range.end}/${st.size}`,
        'Content-Length': String(range.end - range.start + 1),
      });
      if (method === 'HEAD') res.end();
      else createReadStream(file, range).pipe(res);
      return;
    }
    res.writeHead(200, { ...base, 'Accept-Ranges': 'bytes', 'Content-Length': String(st.size) });
    if (method === 'HEAD') res.end();
    else createReadStream(file).pipe(res);
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Navegador
// ---------------------------------------------------------------------------------------------------------------------

/** Caminho do Edge no Windows (`null` = não achou). Cópia de `launcher/server.ts#findEdge`. */
export function findEdge(env: NodeJS.ProcessEnv = process.env): string | null {
  const bases = [env['ProgramFiles(x86)'], env['ProgramFiles'], env['LOCALAPPDATA']].filter(Boolean) as string[];
  for (const base of bases) {
    const exe = join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

/** Caminho do Chrome no Windows (`null` = não achou). */
export function findChrome(env: NodeJS.ProcessEnv = process.env): string | null {
  const bases = [env['ProgramFiles'], env['ProgramFiles(x86)'], env['LOCALAPPDATA']].filter(Boolean) as string[];
  for (const base of bases) {
    const exe = join(base, 'Google', 'Chrome', 'Application', 'chrome.exe');
    if (existsSync(exe)) return exe;
  }
  return null;
}

/** Pasta do perfil do navegador do jogo (fora da pasta do pacote: atualizar o jogo não perde os saves). */
export function profileDir(id: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = env['LOCALAPPDATA'] ?? join(env['USERPROFILE'] ?? '.', 'AppData', 'Local');
  return join(base, 'VNbobo', 'jogos', id, 'navegador');
}

/**
 * O navegador do jogo é SÓ o jogo (medido no Edge 141 com um perfil novo): sem `--disable-sync` o Edge entra sozinho
 * com a conta do Windows e abre a janela "Agora estamos sincronizando seus dados…" — ela segura o navegador depois do X
 * (o servidor nunca fechava) e mandaria o perfil do jogo para a conta. Também: sem as extensões internas com página
 * de fundo, sem a tela de escolha do buscador, sem o relançamento de compatibilidade do Edge (o processo acompanhado
 * continua sendo o principal) e sem o relator de falhas (o processo dele sobrevive ao navegador segurando o perfil).
 */
export const GAME_WINDOW_FLAGS: readonly string[] = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-sync',
  '--disable-features=msForceBrowserSignIn,msImplicitSignin',
  '--disable-component-extensions-with-background-pages',
  '--disable-default-apps',
  '--disable-search-engine-choice-screen',
  '--edge-skip-compat-layer-relaunch',
  '--disable-breakpad',
];

/** Opções da janela do jogo (sem o canal de depuração). */
export function windowArgs(url: string, profile: string, extra: readonly string[] = []): string[] {
  return [`--app=${url}`, `--user-data-dir=${profile}`, ...GAME_WINDOW_FLAGS, ...extra];
}

/** O navegador acompanhado: o processo principal do perfil do jogo e o pipe de depuração dele. */
interface TrackedBrowser {
  readonly child: ChildProcess;
  readonly profile: string;
  /** Fecha com educação (`Browser.close` pelo pipe); `false` = não deu para pedir. */
  closeGently(): boolean;
}

/**
 * Acompanha as JANELAS do navegador pelo pipe de depuração (`Target.setDiscoverTargets`): quando a última página
 * some (o X na última janela, ou o "Sair"), `onAllClosed` — o servidor fecha sem esperar o navegador terminar de
 * gravar o perfil (numa máquina carregada isso passou de 20 s, medido). Devolve o leitor das mensagens (separadas
 * por NUL).
 */
export function pageTracker(onAllClosed: () => void): (chunk: Buffer | string) => void {
  const pages = new Set<string>();
  let seen = false;
  let rest = '';
  return (chunk) => {
    rest += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let at: number;
    while ((at = rest.indexOf('\0')) >= 0) {
      const raw = rest.slice(0, at);
      rest = rest.slice(at + 1);
      let msg: { method?: string; params?: { targetInfo?: { targetId?: string; type?: string }; targetId?: string } };
      try {
        msg = JSON.parse(raw) as typeof msg;
      } catch {
        continue;
      }
      const info = msg.params?.targetInfo;
      if ((msg.method === 'Target.targetCreated' || msg.method === 'Target.targetInfoChanged') && info?.targetId) {
        if (info.type === 'page') {
          pages.add(info.targetId);
          seen = true;
        } else pages.delete(info.targetId);
      } else if (msg.method === 'Target.targetDestroyed' && msg.params?.targetId) {
        pages.delete(msg.params.targetId);
        if (seen && pages.size === 0) onAllClosed();
      }
    }
  };
}

function launchTracked(
  exe: string,
  url: string,
  profile: string,
  extra: readonly string[],
  onAllClosed: () => void,
): TrackedBrowser {
  const child = spawn(exe, [...windowArgs(url, profile, extra), '--remote-debugging-pipe'], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
    windowsHide: false,
  });
  const toBrowser = child.stdio[3] as Writable | null;
  const fromBrowser = child.stdio[4] as Readable | null;
  // tudo o que o navegador manda é lido (o pipe cheio travaria o navegador); só os eventos de janela interessam
  fromBrowser?.on('data', pageTracker(onAllClosed));
  fromBrowser?.on('error', () => undefined);
  toBrowser?.on('error', () => undefined);
  const send = (id: number, method: string, params: object = {}): boolean => {
    if (!toBrowser || toBrowser.destroyed || child.exitCode !== null) return false;
    toBrowser.write(`${JSON.stringify({ id, method, params })}\0`);
    return true;
  };
  send(1, 'Target.setDiscoverTargets', { discover: true });
  return { child, profile, closeGently: () => send(2, 'Browser.close') };
}

/** Encerra à força a árvore de um processo (último recurso do "Sair"). */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32')
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // já saiu
    }
}

const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Espera o `lockfile` do perfil sumir (o navegador do perfil terminou de vez); `false` = estourou o prazo (padrão: sem
 * prazo — um navegador do perfil que continua aberto é um jogador jogando).
 */
async function lockReleased(profile: string, ms = Number.POSITIVE_INFINITY): Promise<boolean> {
  const lock = join(profile, 'lockfile');
  const until = Date.now() + ms;
  while (existsSync(lock)) {
    if (Date.now() > until) return false;
    await pause(200);
  }
  return true;
}

/**
 * Marca "o jogo acabou de fechar" (ao lado do perfil): o servidor sai assim que a janela fecha, mas o navegador ainda
 * grava o perfil — numa máquina carregada o serviço de armazenamento dele seguiu vivo por mais de 10 s DEPOIS do
 * processo principal, segurando o banco dos saves (medido: a reabertura nesse intervalo não lia os saves). A próxima
 * abertura que acha a marca recente espera também os processos do perfil terminarem (`waitProfileFree`).
 */
export function closingMarker(profile: string): string {
  return join(dirname(profile), 'fechando.json');
}
/** Quanto a marca vale (ms). */
const MARKER_TTL_MS = 120_000;
/**
 * Quanto a abertura espera, no máximo, o perfil ficar livre (ms). Medido no portão (CPU a 87–98 %, outros Edge
 * abertos): depois do X o navegador anterior levou MAIS de 60 s para terminar de sair — o processo principal e o
 * serviço de armazenamento já estavam "terminando" (o `taskkill` respondia "não há tarefa em execução" com o PID ainda
 * listado) e seguravam o banco dos saves o tempo todo; encerrar à força não adiantou (a trava só solta quando o
 * Windows acaba de fechar o processo). Abrir com o banco preso = "UnknownError: Internal error" no IndexedDB = os
 * saves "somem". Então a abertura espera — com o aviso na tela — até 3 minutos.
 */
const PROFILE_FREE_WAIT_MS = 180_000;

/** Quantos processos do navegador usam o perfil (`null` = não deu para contar). Só Windows (PowerShell/CIM). */
export function profileProcessCount(profile: string): number | null {
  if (process.platform !== 'win32') return null;
  const script =
    "@(Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' OR Name='chrome.exe'\" | Where-Object { " +
    '$_.CommandLine -and $_.CommandLine.ToLower().Contains($env:VNBOBO_PERFIL.ToLower()) }).Count';
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
    env: { ...process.env, VNBOBO_PERFIL: profile },
  });
  const n = Number((r.stdout ?? '').trim());
  return r.status === 0 && Number.isInteger(n) ? n : null;
}

/**
 * Os bancos de armazenamento do perfil que um processo do navegador AINDA segura (caminhos dos `LOCK`; vazio = livre).
 * O LevelDB do Chromium trava a faixa inteira do `LOCK` (LockFileEx): ler 1 byte dele dá `EBUSY` enquanto algum
 * processo (mesmo um auxiliar que sobrou do navegador anterior) segura o banco; solto, a leitura devolve 0 bytes.
 * Medido no Edge: aberto = `EBUSY`; 1 ms depois do fim do navegador = livre. Abrir a janela com o banco preso é o que
 * dava "UnknownError: Internal error" no IndexedDB (os saves "sumiam"). Só leitura; nada é gravado no perfil.
 */
export function storageHeld(profile: string): string[] {
  const locks: string[] = [];
  let entries: string[];
  try {
    entries = readdirSync(profile);
  } catch {
    return [];
  }
  for (const name of entries) {
    if (name !== 'Default' && !name.startsWith('Profile ')) continue;
    const idb = join(profile, name, 'IndexedDB');
    let dbs: string[] = [];
    try {
      dbs = readdirSync(idb).filter((d) => d.endsWith('.leveldb'));
    } catch {
      dbs = [];
    }
    locks.push(...dbs.map((d) => join(idb, d, 'LOCK')), join(profile, name, 'Local Storage', 'leveldb', 'LOCK'));
  }
  const held: string[] = [];
  const one = Buffer.alloc(1);
  for (const lock of locks) {
    let fd: number;
    try {
      fd = openSync(lock, 'r');
    } catch {
      continue; // não existe (ou some no meio): nada preso
    }
    try {
      readSync(fd, one, 0, 1, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EBUSY') held.push(lock);
    } finally {
      closeSync(fd);
    }
  }
  return held;
}

/** De quanto em quanto tempo a espera do perfil confere a trava dos bancos e o `lockfile` (barato: só arquivos). */
const PROFILE_POLL_MS = 200;
/** De quanto em quanto tempo ela conta os processos do perfil (PowerShell/CIM: pesa numa máquina já carregada). */
const PROFILE_COUNT_EVERY_MS = 2500;
/** Depois de quanto tempo de espera o jogador é avisado ("terminando de fechar"). */
const NOTICE_AFTER_MS = 1500;
/**
 * Com o jogo recém-fechado, quanto tempo os ARQUIVOS livres (sem `lockfile`, nenhum banco preso) bastam mesmo com
 * processos do perfil ainda listados (ms): um auxiliar que demora a sair (áudio, GPU) não segura os saves.
 */
const FILES_FREE_ENOUGH_MS = 8000;

/** O que a espera do perfil achou (medidas e testes). */
export interface ProfileWait {
  readonly ms: number;
  /** `false` = estourou o prazo e abriu mesmo assim. */
  readonly free: boolean;
  /** Quantas contagens de processos (PowerShell) rodaram. */
  readonly counts: number;
  /** No fim: o `lockfile` ainda existia, quantos bancos presos, e a última contagem de processos (diagnóstico). */
  readonly lockfile: boolean;
  readonly held: number;
  readonly processes: number | null | undefined;
}

/**
 * Espera o perfil do navegador ficar LIVRE antes de abrir a janela. Sempre: sem `lockfile` (o navegador principal
 * terminou) e sem banco preso (`storageHeld`: nenhum processo segura os saves) — é o que decide. Se o jogo acabou de
 * fechar (`closingMarker` recente), também sem processo do navegador no perfil (contagem pelo CIM, no máximo a cada
 * `PROFILE_COUNT_EVERY_MS`), ou com os arquivos livres há `FILES_FREE_ENOUGH_MS`, ou 3 contagens que falharam com os
 * arquivos livres. Com prazo: estourou, abre mesmo assim. `onSlow` é chamado uma vez se a espera passar de
 * `NOTICE_AFTER_MS`.
 */
export async function waitProfileFree(
  profile: string,
  opts: {
    recentClose: boolean;
    ms?: number;
    enoughMs?: number;
    onSlow?: () => void;
    count?: (profile: string) => number | null;
  },
): Promise<ProfileWait> {
  const t0 = Date.now();
  const until = t0 + (opts.ms ?? PROFILE_FREE_WAIT_MS);
  const enough = opts.enoughMs ?? FILES_FREE_ENOUGH_MS;
  const count = opts.count ?? profileProcessCount;
  let counts = 0;
  let nulls = 0;
  let lastCount = -Infinity;
  let freeSince: number | null = null;
  let processesGone = !opts.recentClose;
  let slowTold = false;
  let processes: number | null | undefined;
  for (;;) {
    const lockfile = existsSync(join(profile, 'lockfile'));
    const held = storageHeld(profile).length;
    const filesFree = !lockfile && held === 0;
    freeSince = filesFree ? (freeSince ?? Date.now()) : null;
    const out = (free: boolean): ProfileWait => ({ ms: Date.now() - t0, free, counts, lockfile, held, processes });
    if (filesFree && !processesGone) {
      if (Date.now() - (freeSince ?? Date.now()) >= enough) processesGone = true;
      else if (Date.now() - lastCount >= PROFILE_COUNT_EVERY_MS) {
        lastCount = Date.now();
        counts++;
        const n = count(profile);
        processes = n;
        // `null` (PowerShell falhou ou estourou o prazo dele): com os arquivos livres, 3 falhas bastam
        if (n === 0 || (n === null && ++nulls >= 3)) processesGone = true;
      }
    }
    if (filesFree && processesGone) return out(true);
    if (Date.now() > until) return out(false);
    if (!slowTold && Date.now() - t0 >= NOTICE_AFTER_MS) {
      slowTold = true;
      opts.onSlow?.();
    }
    await pause(PROFILE_POLL_MS);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Mensagens
// ---------------------------------------------------------------------------------------------------------------------

/** Textos em pt-BR do programa (testados). */
export const TEXTS = {
  portBusy: (title: string, port: number) =>
    `Não foi possível abrir "${title}": outro programa está usando a porta ${port} deste computador.\n\n` +
    'Feche o programa que usa essa porta (ou reinicie o computador) e abra o jogo de novo.\n' +
    'O jogo não troca de porta sozinho: os saves dele ficam guardados para esta porta.',
  otherVersion: (title: string) =>
    `Outra versão de "${title}" já está aberta.\n\nFeche a janela do jogo aberta e abra de novo.`,
  noBrowser: (title: string, url: string) =>
    `"${title}" abriu no navegador padrão (não achamos o Microsoft Edge nem o Google Chrome).\n\n` +
    `Endereço: ${url}\n\nPara fechar o jogo de vez, use "Sair" no jogo ou feche a janela minimizada "${title}" na ` +
    'barra de tarefas.',
  running: (title: string, url: string) =>
    [
      '',
      `  ${title}`,
      `  Endereço: ${url}`,
      '',
      '  Esta janela é o jogo funcionando: ela fecha sozinha quando você fechar o jogo.',
      '',
    ].join('\n'),
  reused: (title: string) => `"${title}" já estava aberto: abrindo outra janela dele.`,
  stillClosing: (title: string) =>
    `"${title}" está terminando de fechar. Aguarde: o jogo abre sozinho assim que terminar (num computador ocupado pode levar alguns minutos).`,
} as const;

/** Mostra uma caixa de mensagem do Windows (por cima das outras janelas) e espera o OK. */
export function showMessageBox(title: string, text: string): void {
  if (process.platform !== 'win32') return;
  const script =
    'Add-Type -AssemblyName System.Windows.Forms; ' +
    '$f = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true }; ' +
    '[void][System.Windows.Forms.MessageBox]::Show($f, $env:VNBOBO_MSG_TEXT, $env:VNBOBO_MSG_TITLE)';
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], {
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, VNBOBO_MSG_TEXT: text, VNBOBO_MSG_TITLE: title },
  });
}

/**
 * Aviso que NÃO prende o programa (caixa do Windows que some sozinha em `seconds`): o processo dele é devolvido para
 * ser fechado quando o aviso perde o sentido (a janela do jogo abriu). `null` fora do Windows.
 */
export function showNotice(title: string, text: string, seconds: number): ChildProcess | null {
  if (process.platform !== 'win32') return null;
  const script =
    '[void](New-Object -ComObject WScript.Shell).Popup($env:VNBOBO_MSG_TEXT, ' +
    `${Math.max(1, Math.round(seconds))}, $env:VNBOBO_MSG_TITLE, 64)`;
  try {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, VNBOBO_MSG_TEXT: text, VNBOBO_MSG_TITLE: title },
    });
    c.on('error', () => undefined);
    return c;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// O programa
// ---------------------------------------------------------------------------------------------------------------------

/** A identidade do jogo nesta porta (`null` = não é um jogo do VNbobo, ou não respondeu). */
export async function gameAt(port: number): Promise<{ id: string; build: string } | null> {
  try {
    const r = await fetch(`http://127.0.0.1:${port}${ID_PATH}`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const j = (await r.json()) as { vnbobo?: unknown; id?: unknown; build?: unknown };
    return j.vnbobo === 'jogo' && typeof j.id === 'string' && typeof j.build === 'string'
      ? { id: j.id, build: j.build }
      : null;
  } catch {
    return null;
  }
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

export interface GameRunOptions {
  readonly info: GameInfo;
  /** Pasta do site (`jogo\`). */
  readonly siteDir: string;
  /** Porta (padrão `info.port`; os testes usam a faixa deles). */
  readonly port?: number;
  /** Navegador: `auto` (Edge, senão Chrome, senão o padrão), um executável, ou `padrao` (o navegador padrão). */
  readonly browser?: string;
  /** Opções a mais para o navegador (testes: `--host-resolver-rules`, porta de depuração). */
  readonly browserArgs?: readonly string[];
  /** Mostrar as mensagens numa caixa do Windows (padrão true; os testes desligam e leem a saída). */
  readonly messageBox?: boolean;
  readonly env?: NodeJS.ProcessEnv;
  readonly log?: (m: string) => void;
  /** Só o servidor, sem janela nenhuma (testes das rotas). */
  readonly noWindow?: boolean;
}

/** Resultado de uma abertura: 0 = jogo aberto (ou outra janela pedida); 1 = não abriu (mensagem mostrada). */
export interface GameRun {
  /** O que aconteceu. */
  readonly outcome: 'started' | 'reused' | 'port-busy' | 'other-version';
  readonly url: string;
  /** Termina quando o jogo fecha (o código de saída do processo). */
  readonly done: Promise<number>;
  /** Encerra tudo (testes). */
  close(): Promise<void>;
}

/** Abre o jogo (regras no topo). */
export async function runGame(opts: GameRunOptions): Promise<GameRun> {
  const { info } = opts;
  const env = opts.env ?? process.env;
  const log = opts.log ?? ((m: string) => console.log(m));
  const port = opts.port ?? info.port;
  const url = `http://127.0.0.1:${port}/`;
  const tell = (text: string): void => {
    log(text);
    if (opts.messageBox !== false) showMessageBox(info.title, text);
  };
  const serveSite = siteHandler(opts.siteDir);
  let browser: TrackedBrowser | null = null;
  let finish: (code: number) => void = () => undefined;
  const done = new Promise<number>((r) => {
    finish = r;
  });
  let closing = false;
  /** A página do jogo foi pedida a este servidor (a janela abriu de verdade). */
  let sawPage = false;
  /** Esperando o perfil do navegador ficar livre (a janela ainda não abriu). */
  let waitingProfile = false;

  const pickBrowser = (): string | null => {
    const want = opts.browser ?? 'auto';
    if (want === 'padrao') return null;
    if (want !== 'auto') return want;
    return findEdge(env) ?? findChrome(env);
  };
  const exe = process.platform === 'win32' || opts.browser ? pickBrowser() : null;
  const profile = profileDir(info.id, env);

  const openExtraWindow = (): void => {
    if (opts.noWindow) log('outra janela pedida (sem janela neste modo)');
    else if (exe) {
      const c = spawn(exe, windowArgs(url, profile, opts.browserArgs ?? []), { stdio: 'ignore', windowsHide: false });
      c.on('error', () => log(`Abra no navegador: ${url}`));
    } else openDefault(url, log);
  };

  const shutdown = async (code: number): Promise<void> => {
    if (closing) return;
    closing = true;
    // o navegador pode seguir gravando o perfil depois daqui: a próxima abertura espera por ele
    if (browser)
      try {
        writeFileSync(closingMarker(profile), JSON.stringify({ at: Date.now() }));
      } catch {
        // sem a marca, a próxima abertura só espera o `lockfile`
      }
    await new Promise<void>((r) => {
      server.closeAllConnections();
      server.close(() => r());
    });
    finish(code);
  };

  const quit = async (): Promise<void> => {
    const b = browser;
    if (!b) {
      await shutdown(0);
      return;
    }
    const exited = new Promise<void>((r) => {
      if (b.child.exitCode !== null) r();
      else b.child.once('exit', () => r());
    });
    if (!b.closeGently()) killTree(b.child.pid);
    const late = await Promise.race([exited.then(() => false), pause(QUIT_GRACE_MS).then(() => true)]);
    if (late) killTree(b.child.pid);
    // o fim do processo do navegador (acompanhado em `watch`) encerra o servidor
  };

  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    if (path.startsWith('/__vnbobo/')) {
      if (!isOwnHost(req.headers.host, port)) {
        res.writeHead(403).end();
        return;
      }
      if (path === ID_PATH && (req.method === 'GET' || req.method === 'HEAD')) {
        res
          .writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          .end(JSON.stringify({ vnbobo: 'jogo', id: info.id, build: info.build }));
        return;
      }
      const origin = req.headers.origin;
      const allowed =
        req.method === 'POST' &&
        req.headers[ACTION_HEADER] !== undefined &&
        (origin === undefined || origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`);
      if (path === QUIT_PATH && allowed) {
        res.writeHead(202, { 'Cache-Control': 'no-store' }).end();
        log('Sair: fechando o jogo…');
        void quit();
        return;
      }
      if (path === WINDOW_PATH && allowed) {
        if (waitingProfile) {
          // a janela deste servidor ainda vai abrir (o perfil está terminando de fechar): abrir outra agora entregaria
          // a janela ao navegador de saída — e a que vem já é a do jogador
          res
            .writeHead(202, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
            .end(JSON.stringify({ aguarde: true }));
          return;
        }
        res.writeHead(202, { 'Cache-Control': 'no-store' }).end();
        openExtraWindow();
        return;
      }
      res.writeHead(path === QUIT_PATH || path === WINDOW_PATH ? 403 : 404).end();
      return;
    }
    if (path === '/' || path === '/index.html') sawPage = true;
    serveSite(req, res);
  });

  try {
    await listen(server, port);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code !== 'EADDRINUSE' && code !== 'EACCES') throw e;
    const there = code === 'EADDRINUSE' ? await gameAt(port) : null;
    if (there && there.id === info.id && there.build === info.build) {
      // 2ª abertura: o jogo já está aberto — só outra janela nele
      const r = await fetch(`http://127.0.0.1:${port}${WINDOW_PATH}`, {
        method: 'POST',
        headers: { [ACTION_HEADER]: '1' },
        signal: AbortSignal.timeout(3000),
      })
        .then(async (x) => (x.headers.get('content-type')?.includes('json') ? ((await x.json()) as unknown) : null))
        .catch(() => null);
      log(
        (r as { aguarde?: unknown } | null)?.aguarde === true
          ? TEXTS.stillClosing(info.title)
          : TEXTS.reused(info.title),
      );
      return { outcome: 'reused', url, done: Promise.resolve(0), close: async () => undefined };
    }
    if (there && there.id === info.id) {
      tell(TEXTS.otherVersion(info.title));
      return { outcome: 'other-version', url, done: Promise.resolve(1), close: async () => undefined };
    }
    tell(TEXTS.portBusy(info.title, port));
    return { outcome: 'port-busy', url, done: Promise.resolve(1), close: async () => undefined };
  }

  log(TEXTS.running(info.title, url));
  /** Espera o perfil ficar livre (com aviso ao jogador se demorar) — antes de TODA abertura acompanhada. */
  const waitProfile = async (): Promise<void> => {
    const marker = closingMarker(profile);
    let recentClose = false;
    try {
      const at = (JSON.parse(readFileSync(marker, 'utf8')) as { at?: unknown }).at;
      recentClose = typeof at === 'number' && Date.now() - at < MARKER_TTL_MS;
    } catch {
      recentClose = false;
    }
    waitingProfile = true;
    let notice: ChildProcess | null = null;
    try {
      const w = await waitProfileFree(profile, {
        recentClose,
        onSlow: () => {
          log(TEXTS.stillClosing(info.title));
          if (opts.messageBox !== false)
            notice = showNotice(info.title, TEXTS.stillClosing(info.title), PROFILE_FREE_WAIT_MS / 1000);
        },
      });
      if (w.ms >= NOTICE_AFTER_MS || !w.free)
        log(
          `perfil livre em ${w.ms} ms${w.free ? '' : ' (prazo estourado)'}; contagens: ${w.counts}; ` +
            `lockfile: ${w.lockfile}; bancos presos: ${w.held}; processos: ${String(w.processes)}`,
        );
    } finally {
      waitingProfile = false;
      const n = notice as ChildProcess | null;
      if (n && n.exitCode === null) killTree(n.pid);
    }
    rmSync(marker, { force: true });
  };
  let relaunched = false;
  const launch = (): void => {
    if (!exe) return;
    try {
      // a última janela do jogo fechou (X ou Sair): o servidor sai já; o navegador termina sozinho
      browser = launchTracked(exe, url, profile, opts.browserArgs ?? [], () => {
        log('a última janela do jogo fechou');
        void shutdown(0);
      });
    } catch {
      browser = null;
      return;
    }
    const b = browser;
    b.child.once('error', () => {
      browser = null;
      tell(TEXTS.noBrowser(info.title, url));
      openDefault(url, log);
    });
    b.child.once('exit', (code) => {
      log(`o navegador principal saiu (código ${String(code)})`);
      // o processo principal saiu: o navegador do perfil só terminou de vez quando o `lockfile` some. Se a página nem
      // chegou a ser pedida aqui, a janela foi entregue a um navegador do perfil que estava terminando: abre de novo
      // (uma vez) quando o perfil ficar livre
      void lockReleased(b.profile).then(async () => {
        if (!sawPage && !relaunched && !closing) {
          relaunched = true;
          await waitProfile();
          if (!closing) launch();
        } else void shutdown(0);
      });
    });
  };
  if (exe && !opts.noWindow) {
    // o jogo acabou de fechar e o navegador ainda grava o perfil: espera ele ficar livre (com prazo) antes de abrir
    await waitProfile();
    launch();
  }
  if (browser) {
    // acompanhado em `launch`
  } else if (!opts.noWindow) {
    openDefault(url, log);
    if (opts.messageBox !== false) setTimeout(() => showMessageBox(info.title, TEXTS.noBrowser(info.title, url)), 0);
    else log(TEXTS.noBrowser(info.title, url));
  }
  return {
    outcome: 'started',
    url,
    done,
    close: async () => {
      if (browser && browser.child.exitCode === null) killTree(browser.child.pid);
      await shutdown(0);
    },
  };
}

/** Abre a URL no navegador padrão (sem Edge nem Chrome). */
function openDefault(url: string, log: (m: string) => void): void {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd.exe', ['/c', 'start', '', url]]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  try {
    const c = spawn(cmd as string, args as string[], { stdio: 'ignore', windowsHide: true });
    c.on('error', () => log(`Abra no navegador: ${url}`));
  } catch {
    log(`Abra no navegador: ${url}`);
  }
}

/** Variável com opções a mais para o navegador (lista JSON) — diagnóstico e testes. */
export const BROWSER_ARGS_ENV = 'VNBOBO_JOGO_NAVEGADOR_ARGS';
/** Variável com um arquivo onde o programa ACRESCENTA o que escreve na janela minimizada — diagnóstico e testes. */
export const LOG_FILE_ENV = 'VNBOBO_JOGO_REGISTRO';

/** Opções da linha de comando (`--porta`, `--navegador`, `--arg-navegador` repetível, `--sem-caixa`). */
export function parseGameArgs(argv: readonly string[]): {
  port?: number;
  browser?: string;
  browserArgs: string[];
  messageBox: boolean;
} {
  const out: { port?: number; browser?: string; browserArgs: string[]; messageBox: boolean } = {
    browserArgs: [],
    messageBox: true,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = (): string => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`Falta o valor de ${a}`);
      return v;
    };
    if (a === '--porta') {
      const p = Number(next());
      if (!(Number.isInteger(p) && p > 0 && p < 65536)) throw new Error('--porta inválida');
      out.port = p;
    } else if (a === '--navegador') out.browser = next();
    else if (a === '--arg-navegador') out.browserArgs.push(next());
    else if (a === '--sem-caixa') out.messageBox = false;
    else throw new Error(`Opção desconhecida: ${a}`);
  }
  return out;
}

/** Entrada do `app\jogo.mjs`: lê `app\jogo.json`, serve `..\jogo` e sai com o código do jogo. */
export async function main(argv: readonly string[], appDir: string): Promise<number> {
  const info = JSON.parse(readFileSync(join(appDir, 'jogo.json'), 'utf8')) as GameInfo;
  const args = parseGameArgs(argv);
  // diagnóstico (e os testes): opções a mais para o navegador numa variável (JSON), sem as aspas do `cmd`
  const fromEnv = process.env[BROWSER_ARGS_ENV];
  if (fromEnv) {
    try {
      const extra = JSON.parse(fromEnv) as unknown;
      if (Array.isArray(extra)) for (const a of extra) if (typeof a === 'string') args.browserArgs.push(a);
    } catch {
      console.log(`${BROWSER_ARGS_ENV} ignorada (não é uma lista JSON).`);
    }
  }
  const logFile = process.env[LOG_FILE_ENV];
  const run = await runGame({
    info,
    siteDir: join(appDir, '..', 'jogo'),
    ...(args.port !== undefined ? { port: args.port } : {}),
    ...(args.browser !== undefined ? { browser: args.browser } : {}),
    browserArgs: args.browserArgs,
    messageBox: args.messageBox,
    ...(logFile
      ? {
          log: (m: string) => {
            console.log(m);
            try {
              appendFileSync(logFile, `${new Date().toISOString()} ${m}\n`);
            } catch {
              // diagnóstico: sem o arquivo, só a janela
            }
          },
        }
      : {}),
  });
  return run.done;
}

if (import.meta.main) {
  process.exitCode = await main(process.argv.slice(2), import.meta.dirname);
  process.exit();
}
