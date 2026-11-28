/**
 * "Jogar no Celular" — parte do SERVIDOR (E12; docs/EDITOR.md §9, montada pelo E02 em
 * `dev/project-server.ts` como `ROUTE`). Contrato com o editor: `src/preview/phone-protocol.ts`.
 *
 * O servidor do editor (só o próprio PC) recebe `start`/`push`/`status`/`stop` e sobe uma PRÉVIA
 * SEPARADA na rede local — outro `http.Server`, outra porta, que NUNCA serve o editor nem o resto do
 * servidor local:
 *
 * - **somente leitura e só o player**: o player EMPACOTADO (`packages/player/dist`, o mesmo que é
 *   publicado — no Android, nada de módulos sem empacotar do Vite de desenvolvimento) e os dados do
 *   projeto ABERTO em `/<token>/game/*`, com as MESMAS regras do build (pedaços de
 *   `SECTION_CHUNK_SLIDES`, plano de imagens `planImages`, variantes do pipeline `variantOnDemand`,
 *   fontes livres do `buildFonts`, áudio/vídeo com `Range`); sem `.map` (o do service worker traz
 *   caminhos da máquina);
 * - **token aleatório** de 128 bits no caminho; sem ele = 403;
 * - **sobreposição EM MEMÓRIA**: o editor empurra o `project.json` e as seções alteradas e NÃO
 *   gravadas (`push`); nada é gravado no projeto nem copiado — um importado "em migração" também testa
 *   no celular. A cada envio, o celular recarrega sozinho (SSE em `/<token>/__live`, pelo script
 *   `__live.js` citado no `index.html` — arquivo, sob a CSP do site: F6, L04-B), no slide em que estava;
 * - **"Celular conectado ✓"** = conexões SSE abertas (`status`);
 * - **só enquanto a janela está aberta**: `stop` fecha; sem notícia do editor por `PHONE_EXPIRE_MS`
 *   (aba fechada sem avisar), fecha sozinha. Servidor e temporizadores não seguram o processo (`unref`).
 *
 * O QR usa o IP do adaptador da ROTA PADRÃO (o do gateway: Wi-Fi/Ethernet), descoberto por um socket
 * UDP "conectado" a um endereço de documentação (192.0.2.1 — o sistema escolhe a rota; nenhum pacote
 * sai); os outros adaptadores vêm listados (vEthernet/WSL/Hyper-V/VirtualBox marcados como virtuais).
 *
 * - **scripts do projeto** (F6, L11 — Pedido 4 da L04-B): SÓ os que o editor manda no `push` (o texto de `scripts/**`
 *   do documento, inclusive o não gravado), e ele só manda com a CONFIANÇA do navegador (`src/code/trust.ts`; regra 3
 *   do PLANO_F6). O servidor NUNCA lê `scripts/` do disco para o celular: sem o envio, o manifesto sai sem `scripts`
 *   e o player mostra o cartão Vencer/Perder/Pular. Os módulos são empacotados pelo empacotador SEGURO da CLI
 *   (`bundleScript` + `checkScriptModuleIds` da `@vnbobo/cli/site`, L04-A) numa pasta TEMPORÁRIA só com esses
 *   arquivos (nada do projeto vira configuração, nada roda no Node) e servidos em `game/scripts/<id>.js` como no build.
 *
 * Não implementado (pendência no CONTRACT, seção E12): imagens INSERIDAS e ainda não gravadas (o celular só as vê
 * depois do Salvar).
 */
import { execFile } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import {
  ENGINE_ACCEPT,
  SECTION_CHUNK_SLIDES,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
  type SlideId,
} from '@vnbobo/format';
import {
  chunkFile,
  chunksOf,
  LIVE_RELOAD_FILE,
  liveReloadScript,
  liveReloadTag,
  PHONE_EXPIRE_MS,
  PHONE_KEEPALIVE_MS,
  PHONE_NETWORK_RECHECK_MS,
  PHONE_PUSH_LIMIT,
  PHONE_ROUTE_PREFIX,
  PHONE_TOKEN_RE,
  phoneJsonReplacer,
  type ChunkRef,
  type PhoneAddress,
  type PhoneStart,
  type PhoneStatus,
} from '../src/preview/phone-protocol.ts';
import { assessNetwork, type PhoneNetwork, type RawNetworkReport } from '../src/preview/network.ts';
import { isPostedScriptPath, SCRIPT_POST_LIMITS } from '../src/code/protocol.ts';
import type { EditorRoute, ProjectRoot, RouteContext } from './project-server.ts';

const ID_RE = /^[a-z0-9][a-z0-9_-]*$/;
const ASSET_KEY_RE = /^[0-9a-f]{16}(-[0-9a-f]{1,32})?$/;
const ASSET_ID_RE = /^[0-9a-f]{16}$/;

const MIME: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
};

/** Adaptadores que o celular quase nunca alcança (listados por último, marcados como virtuais). */
const VIRTUAL_RE =
  /vethernet|wsl|hyper-?v|virtualbox|vbox|vmware|docker|loopback|bluetooth|tailscale|zerotier|hamachi|npcap|vpn/i;

// ---------------------------------------------------------------------------------------------------
// Endereços na rede
// ---------------------------------------------------------------------------------------------------

/**
 * IPv4 local que o sistema usa para a ROTA PADRÃO (o adaptador com gateway). UDP "conectado" não
 * manda pacote: só escolhe a rota. `null` = sem rota padrão (PC fora de qualquer rede).
 */
export function defaultRouteAddress(timeoutMs = 1000): Promise<string | null> {
  return new Promise((done) => {
    let settled = false;
    const sock = createSocket('udp4');
    const finish = (v: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        sock.close();
      } catch {
        // já fechado
      }
      done(v);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    timer.unref?.();
    sock.on('error', () => finish(null));
    try {
      sock.connect(9, '192.0.2.1', () => {
        try {
          finish(sock.address().address);
        } catch {
          finish(null);
        }
      });
    } catch {
      finish(null);
    }
  });
}

/** Faixa privada (a de casa primeiro). */
function privateRank(addr: string): number {
  if (addr.startsWith('192.168.')) return 0;
  if (addr.startsWith('10.')) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(addr)) return 2;
  if (addr.startsWith('169.254.')) return 4;
  return 3;
}

/** Ordena: o da rota padrão, os reais, os privados de casa, os virtuais por último. */
export function rankAddresses(list: readonly Omit<PhoneAddress, 'primary'>[], route: string | null): PhoneAddress[] {
  return list
    .map((a) => ({ ...a, primary: a.address === route }))
    .sort(
      (a, b) =>
        Number(b.primary) - Number(a.primary) ||
        Number(a.virtual) - Number(b.virtual) ||
        privateRank(a.address) - privateRank(b.address) ||
        a.name.localeCompare(b.name),
    );
}

/** IPv4 da rede local deste PC, o do QR primeiro. */
export async function lanAddresses(): Promise<PhoneAddress[]> {
  const route = await defaultRouteAddress();
  const list: Omit<PhoneAddress, 'primary'>[] = [];
  for (const [name, addrs] of Object.entries(networkInterfaces()))
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      list.push({ address: a.address, name, virtual: VIRTUAL_RE.test(name) || a.address.startsWith('169.254.') });
    }
  return rankAddresses(list, route);
}

/**
 * Consulta SOMENTE LEITURA do Windows (PowerShell, ~1 s): a categoria de cada rede
 * (`Get-NetConnectionProfile`) e as regras do firewall do registro que citam o Node (variáveis de
 * ambiente expandidas). Nada é alterado. `rules: null` = o registro não pôde ser lido.
 */
const WINDOWS_NETWORK_SCRIPT = [
  "$ErrorActionPreference='SilentlyContinue'",
  '$p=@(Get-NetConnectionProfile|ForEach-Object{[pscustomobject]@{alias=[string]$_.InterfaceAlias;name=[string]$_.Name;category=[string]$_.NetworkCategory}})',
  '$r=New-Object System.Collections.ArrayList',
  '$ok=$false',
  "foreach($k in @('HKLM:\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules','HKLM:\\SOFTWARE\\Policies\\Microsoft\\WindowsFirewall\\FirewallRules')){try{$i=Get-Item -LiteralPath $k -ErrorAction Stop;$ok=$true;foreach($n in $i.GetValueNames()){$v=[string]$i.GetValue($n);if($v -match 'node'){[void]$r.Add([Environment]::ExpandEnvironmentVariables($v))}}}catch{}}",
  'if(-not $ok){$r=$null}',
  '[pscustomobject]@{profiles=$p;rules=$r}|ConvertTo-Json -Depth 4 -Compress',
].join(';');

/** Lê o JSON da consulta (tolerante: o PowerShell 5.1 às vezes devolve objeto em vez de lista). */
export function parseNetworkReport(text: string): RawNetworkReport | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as { profiles?: unknown; rules?: unknown };
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);
  const profiles = list(o.profiles).flatMap((p) => {
    if (!p || typeof p !== 'object') return [];
    const q = p as Record<string, unknown>;
    return [{ alias: String(q['alias'] ?? ''), name: String(q['name'] ?? ''), category: String(q['category'] ?? '') }];
  });
  const rules = o.rules === null || o.rules === undefined ? null : list(o.rules).map(String);
  return { profiles, rules };
}

/**
 * O que o Windows deixa o celular alcançar no adaptador do QR (`null` fora do Windows ou sem resposta
 * em 8 s). Somente leitura.
 */
export function windowsNetwork(adapter: string | null): Promise<PhoneNetwork | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  return new Promise((done) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', WINDOWS_NETWORK_SCRIPT],
      { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout) => {
        const raw = err ? null : parseNetworkReport(String(stdout));
        done(raw ? assessNetwork(raw, adapter, process.execPath) : null);
      },
    );
  });
}

// ---------------------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------------------

function sendText(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

function sendJson(res: ServerResponse, body: string): void {
  sendText(res, 200, body, MIME['.json']);
}

/**
 * F6 (L04-B): o `index.html` do player com a CSP do site (`withPlayerCsp` da `@vnbobo/cli/site`, carregada só no 1º
 * celular — como o Publicar faz). Sem o gerador de sites nesta instalação, volta igual: o player de hoje já traz a meta
 * no próprio `index.html`.
 */
async function withSiteCsp(html: string): Promise<string> {
  try {
    const { withPlayerCsp } = await import('@vnbobo/cli/site');
    return withPlayerCsp(html);
  } catch {
    return html;
  }
}

/** Arquivo com `Range` (áudio/vídeo no Chrome do Android pedem faixas) e `HEAD`. `false` = não existe. */
async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  mime?: string,
  cache = 'no-cache',
): Promise<boolean> {
  let size: number;
  try {
    const st = await stat(path);
    if (!st.isFile()) return false;
    size = st.size;
  } catch {
    return false;
  }
  const headers: Record<string, string | number> = {
    'Content-Type': mime ?? MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  let start = 0;
  let end = size - 1;
  let status = 200;
  const range = req.headers.range;
  if (range && size > 0) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      } else start = Math.max(0, size - Number(m[2]));
      if (start > end || start >= size) {
        res.writeHead(416, { 'Content-Range': `bytes */${size}` });
        res.end();
        return true;
      }
      status = 206;
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
  }
  headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return true;
  }
  await new Promise<void>((done) => {
    const stream = createReadStream(path, { start, end });
    stream.on('error', () => {
      res.destroy();
      done();
    });
    stream.on('end', done);
    res.on('close', () => {
      stream.destroy();
      done();
    });
    stream.pipe(res);
  });
  return true;
}

/** Caminho de `rel` DENTRO de `base` (nada de `..`, absoluto, `\`, `:` ou byte nulo). */
function resolveIn(base: string, rel: string): string | null {
  if (!rel || rel.includes('\\') || rel.includes('\0') || rel.includes(':') || rel.startsWith('/')) return null;
  if (rel.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) return null;
  const root = resolve(base);
  const full = resolve(root, rel);
  return full.startsWith(root + sep) ? full : null;
}

function sameToken(a: string, b: string): boolean {
  if (!PHONE_TOKEN_RE.test(b) || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/** Semáforo simples (conversões de imagem simultâneas). */
function limiter(n: number): <T>(job: () => Promise<T>) => Promise<T> {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async (job) => {
    if (active >= n) await new Promise<void>((go) => waiting.push(go));
    active++;
    try {
      return await job();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

// ---------------------------------------------------------------------------------------------------
// Scripts do projeto (F6, L11): só os mandados pelo editor com a confiança, pelo empacotador seguro
// ---------------------------------------------------------------------------------------------------

/** O que a prévia usa do empacotador seguro da CLI (`@vnbobo/cli/site`, L04-A) — os testes trocam por um espião. */
export interface PhoneScriptBundler {
  bundleScript(
    projectDir: string,
    module: { id: string; entry: string },
    outDir: string,
    opts?: { bundler?: 'auto' | 'vite' | 'strip' },
  ): Promise<{ file: string }>;
  checkScriptModuleIds(modules: readonly { id: string; entry: string }[]): void;
}

/** Os módulos de script do projeto (`ModuleDecl.entry = scripts/…`). */
function scriptModulesOf(project: Project): { id: string; entry: string }[] {
  return (project.modules ?? []).flatMap((m) =>
    typeof m.entry === 'string' && m.entry.startsWith('scripts/') ? [{ id: m.id, entry: m.entry }] : [],
  );
}

/**
 * Os scripts do `push` (`{ "scripts/…": texto }`), conferidos como a rota dos scripts confere (caminho de script,
 * texto, tamanho). Devolve a mensagem do problema (texto) quando recusa.
 */
export function pushedScripts(raw: unknown): Record<string, string> | string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'scripts: lista inválida';
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > SCRIPT_POST_LIMITS.files) return `scripts: arquivos demais (${entries.length})`;
  const out: Record<string, string> = {};
  for (const [path, text] of entries) {
    if (!isPostedScriptPath(path)) return `scripts: "${path}" não é um caminho de script`;
    if (typeof text !== 'string') return `scripts: ${path}: texto inválido`;
    if (Buffer.byteLength(text, 'utf8') > SCRIPT_POST_LIMITS.fileBytes) return `scripts: ${path} é grande demais`;
    out[path] = text.replace(/\r\n?/g, '\n');
  }
  return out;
}

/** Chave do que foi empacotado (os módulos + os textos): mesma chave = os mesmos JS. */
function scriptsKey(
  modules: readonly { id: string; entry: string }[],
  files: Readonly<Record<string, string>>,
): string {
  const h = createHash('sha256');
  h.update(JSON.stringify(modules));
  for (const p of Object.keys(files).sort()) h.update(`${p}\u0000${files[p]}\u0001`);
  return h.digest('hex');
}

/**
 * Empacota os módulos de script do projeto a partir SÓ dos arquivos mandados (uma pasta temporária com `scripts/`),
 * pela via `auto` do empacotador seguro (o Vite quando há — o mesmo do site publicado; sem ele, a via `strip`).
 * Um módulo que não empacota fica de fora (o celular mostra o cartão dele) e o motivo vai para `errors`.
 */
export async function bundlePhoneScripts(
  project: Project,
  files: Readonly<Record<string, string>>,
  tmpBase: string,
  load: () => Promise<PhoneScriptBundler>,
): Promise<{ js: Map<string, string>; errors: string[] }> {
  const js = new Map<string, string>();
  const errors: string[] = [];
  const modules = scriptModulesOf(project);
  if (!modules.length) return { js, errors };
  let api: PhoneScriptBundler;
  try {
    api = await load();
  } catch (e) {
    errors.push(`empacotador de scripts indisponível: ${(e as Error).message}`);
    return { js, errors };
  }
  try {
    api.checkScriptModuleIds(modules);
  } catch (e) {
    errors.push((e as Error).message);
    return { js, errors };
  }
  await mkdir(tmpBase, { recursive: true });
  const dir = await mkdtemp(join(tmpBase, 'vnbobo-phone-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      const abs = join(dir, ...path.split('/'));
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, text);
    }
    for (const m of modules) {
      if (!(m.entry in files)) {
        errors.push(`${m.id}: ${m.entry} não veio do editor`);
        continue;
      }
      try {
        const out = await api.bundleScript(dir, m, join(dir, '.out', m.id), { bundler: 'auto' });
        js.set(m.id, await readFile(out.file, 'utf8'));
      } catch (e) {
        errors.push(`${m.id}: ${(e as Error).message}`);
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  return { js, errors };
}

const loadSiteBundler = async (): Promise<PhoneScriptBundler> =>
  (await import('@vnbobo/cli/site')) as unknown as PhoneScriptBundler;

// ---------------------------------------------------------------------------------------------------
// Sessão (uma por janela "Jogar no Celular")
// ---------------------------------------------------------------------------------------------------

/**
 * W19 (fechamento; pedido 8 do grupo pipeline, achado 3 da verificação): o que o build NÃO publica (assets
 * `kind: 'other'` — EMF, WMV, MIDI…) sai também do "Jogar no Celular", como na versão publicada e na prévia da CLI
 * (`withoutUnpublishedAssets` da `@vnbobo/cli/site`, puro): vídeo → a imagem parada, imagem → forma vazia, ações de
 * som/troca de imagem → saem. Antes o celular pedia o arquivo (vídeo que nunca tocava, ícone de imagem quebrada).
 * Só carrega a entrada da CLI quando o projeto TEM um asset assim.
 */
type Unpublish = (project: Project, sections: readonly SectionFile[]) => { project: Project; sections: SectionFile[] };

async function unpublishFor(project: Project): Promise<Unpublish | null> {
  const skipped = new Set(
    Object.entries(project.assets)
      .filter(([, e]) => e.kind === 'other')
      .map(([id]) => id),
  );
  if (!skipped.size) return null;
  const { withoutUnpublishedAssets } = await import('@vnbobo/cli/site');
  return (p, sections) => withoutUnpublishedAssets(p, sections, skipped);
}

interface GameData {
  project: Project;
  projectJson: string;
  manifestJson: string;
  /** W19 (fechamento): tira o que não é publicado de cada pedaço (null = o projeto não tem nada assim). */
  unpublish: Unpublish | null;
  chunks: Map<string, ChunkRef>;
  /** `asset/<id>`, `fonts/…`, `fonts.css`, `data/…` → arquivo. */
  files: Map<string, { path: string; mime?: string }>;
  /** Módulo de script → o JS empacotado (só com os scripts mandados pelo editor com a confiança). */
  scripts: Map<string, string>;
  ms: number;
}

interface Session {
  readonly token: string;
  readonly root: ProjectRoot;
  readonly id: string;
  readonly dir: string;
  readonly assetDir: string;
  readonly playerDist: string;
  readonly workGame: string;
  readonly cacheDir: string;
  readonly loadProject: RouteContext['loadProject'];
  readonly log: (msg: string) => void;
  server: Server | null;
  port: number;
  project: Project | null;
  sections: Map<string, SectionFile>;
  /**
   * Os scripts do AUTOR (`scripts/**` → texto) do último `push` — só chegam com a confiança do navegador; `null` =
   * nenhum (o celular joga com o cartão no lugar de cada minigame de script).
   */
  scripts: Record<string, string> | null;
  /** Os JS empacotados da última vez (refeitos só quando os textos ou os módulos mudam). */
  scriptCache: { key: string; js: Map<string, string>; errors: string[] } | null;
  version: number;
  slide: SlideId | null;
  readonly clients: Set<ServerResponse>;
  ever: boolean;
  lastPing: number;
  game: { key: string; data: Promise<GameData> } | null;
  /** Fila da conferência dos dados do jogo (`gameData`). */
  queue: Promise<void>;
  readonly disk: Map<string, { stamp: string; file: SectionFile }>;
  keepalive: ReturnType<typeof setInterval> | null;
  closed: boolean;
  /** Adaptador do QR ("Wi-Fi") — o da consulta de rede/firewall. */
  adapter: string | null;
  /** O que o Windows deixa o celular alcançar (última consulta; `null` = ainda não/indisponível). */
  network: PhoneNetwork | null;
  /** Quando a última consulta terminou (`now()`); `null` = consultando agora. */
  networkAt: number | null;
}

export interface PreviewRouteOptions {
  /** Onde a prévia escuta (padrão `0.0.0.0`, a rede local; testes: `127.0.0.1`). */
  host?: string;
  /** Sem notícia do editor por este tempo, fecha (padrão `PHONE_EXPIRE_MS`). */
  expireMs?: number;
  keepaliveMs?: number;
  /** Endereços do PC (testes). */
  addresses?: () => Promise<PhoneAddress[]>;
  /** Rede/firewall do adaptador do QR (padrão `windowsNetwork`; testes injetam). */
  network?: (adapter: string | null) => Promise<PhoneNetwork | null>;
  /** Sem celular, consulta a rede de novo a cada… (padrão `PHONE_NETWORK_RECHECK_MS`). */
  networkRecheckMs?: number;
  now?: () => number;
  /** O empacotador dos scripts do projeto (padrão: `@vnbobo/cli/site`, importado no 1º celular com scripts). */
  loadScriptBundler?: () => Promise<PhoneScriptBundler>;
}

export interface PreviewRoute extends EditorRoute {
  /** Sessões abertas (testes/diagnóstico). */
  sessions(): { token: string; port: number; phones: number; version: number; game: number | null }[];
  /** Fecha tudo (testes). */
  closeAll(): Promise<void>;
}

export function createPreviewRoute(opts: PreviewRouteOptions = {}): PreviewRoute {
  const host = opts.host ?? '0.0.0.0';
  const expireMs = opts.expireMs ?? PHONE_EXPIRE_MS;
  const keepaliveMs = opts.keepaliveMs ?? PHONE_KEEPALIVE_MS;
  const now = opts.now ?? (() => Date.now());
  const addresses = opts.addresses ?? lanAddresses;
  const network = opts.network ?? windowsNetwork;
  const networkRecheckMs = opts.networkRecheckMs ?? PHONE_NETWORK_RECHECK_MS;
  const loadScriptBundler = opts.loadScriptBundler ?? loadSiteBundler;
  const sessions = new Map<string, Session>();
  const limit = limiter(3);
  let sweeper: ReturnType<typeof setInterval> | null = null;
  let gameMs: number | null = null;

  const status = (s: Session): PhoneStatus => ({
    phones: s.clients.size,
    ever: s.ever,
    version: s.version,
    ...(s.network ? { network: s.network } : {}),
  });

  /**
   * Consulta (em segundo plano) o que o Windows deixa o celular alcançar: a janela avisa JÁ que a rede
   * está como Pública ou que o firewall bloqueia o Node — sem esperar os 20 s do passo a passo.
   */
  function probeNetwork(s: Session): void {
    if (s.closed || s.networkAt === null) return;
    s.networkAt = null;
    network(s.adapter).then(
      (n) => {
        s.network = n;
        s.networkAt = now();
      },
      () => {
        s.networkAt = now();
      },
    );
  }

  async function stop(s: Session): Promise<void> {
    if (s.closed) return;
    s.closed = true;
    sessions.delete(s.token);
    if (s.keepalive) clearInterval(s.keepalive);
    for (const c of s.clients) c.end();
    s.clients.clear();
    const server = s.server;
    s.server = null;
    if (server)
      await new Promise<void>((done) => {
        server.closeAllConnections();
        server.close(() => done());
      });
    if (!sessions.size && sweeper) {
      clearInterval(sweeper);
      sweeper = null;
    }
  }

  function ensureSweeper(): void {
    if (sweeper) return;
    sweeper = setInterval(
      () => {
        for (const s of [...sessions.values()]) if (now() - s.lastPing > expireMs) void stop(s);
      },
      Math.max(250, Math.min(5000, expireMs / 4)),
    );
    sweeper.unref?.();
  }

  function broadcast(s: Session): void {
    const msg = `data: ${JSON.stringify({ type: 'reload', v: s.version })}\n\n`;
    for (const c of s.clients) c.write(msg);
  }

  // --- dados do jogo (o que o build publicaria, lido ao vivo + a sobreposição) -----------------------

  async function diskSection(s: Session, file: string): Promise<SectionFile> {
    const abs = resolveIn(s.dir, file);
    if (!abs) throw new Error(`seção fora do projeto: ${file}`);
    const st = await stat(abs);
    const stamp = `${st.mtimeMs}:${st.size}`;
    const hit = s.disk.get(file);
    if (hit && hit.stamp === stamp) return hit.file;
    const parsed = JSON.parse(await readFile(abs, 'utf8')) as SectionFile;
    s.disk.set(file, { stamp, file: parsed });
    return parsed;
  }

  function sectionFor(s: Session, ref: Pick<ChunkRef, 'chapter' | 'section' | 'file'>): Promise<SectionFile> {
    const mem = s.sections.get(`${ref.chapter}/${ref.section}`);
    return mem ? Promise.resolve(mem) : diskSection(s, ref.file);
  }

  async function diskStamp(s: Session, project: Project): Promise<string> {
    const parts: string[] = [];
    for (const f of ['project.json', ...project.chapters.flatMap((c) => c.sections.map((x) => x.file))]) {
      const abs = resolveIn(s.dir, f);
      try {
        const st = abs ? await stat(abs) : null;
        parts.push(st ? `${st.mtimeMs}:${st.size}` : '-');
      } catch {
        parts.push('-');
      }
    }
    return parts.join('|');
  }

  async function buildGame(s: Session): Promise<GameData> {
    const t0 = performance.now();
    const disk = await s.loadProject(s.dir);
    if (!disk && !s.project) throw new Error('projeto não encontrado');
    const project = s.project ?? (disk as Project);
    const assets = await import('@vnbobo/assets');
    const sections: SectionFile[] = [];
    for (const c of project.chapters)
      for (const sec of c.sections) {
        try {
          sections.push(await sectionFor(s, { chapter: c.id, section: sec.id, file: sec.file }));
        } catch {
          // seção ilegível: o pedaço dela falha no celular (com mensagem); o resto continua
        }
      }
    // imagens: o MESMO plano do build (chaves e tamanhos)
    const plan = assets.planImages(project, sections, assets.ASSET_PIPELINE_DEFAULTS);
    const images: Record<string, BuiltFile> = {};
    for (const r of plan.requests) {
      const e = project.assets[r.asset];
      const natural = { w: e?.w ?? r.maxPx.w, h: e?.h ?? r.maxPx.h };
      const size = assets.outputSize(natural, r.maxPx, assets.ASSET_PIPELINE_DEFAULTS) ?? natural;
      images[r.key] = { file: `variant/${r.key}`, mime: 'image/webp', bytes: 0, w: size.w, h: size.h };
    }
    const files = new Map<string, { path: string; mime?: string }>();
    const media: Record<string, BuiltFile> = {};
    for (const [id, e] of Object.entries(project.assets)) {
      if (e.kind !== 'audio' && e.kind !== 'video') continue;
      const abs = resolveIn(s.assetDir, e.file);
      if (!abs) continue;
      files.set(`asset/${id}`, { path: abs, mime: e.mime });
      media[id] = {
        file: `asset/${id}`,
        mime: e.mime,
        bytes: e.bytes,
        ...(e.w !== undefined ? { w: e.w } : {}),
        ...(e.h !== undefined ? { h: e.h } : {}),
      };
    }
    // fontes livres (cópias dos .woff2 + fonts.css) na pasta de trabalho da prévia
    await mkdir(s.workGame, { recursive: true });
    const fonts = await assets.buildFonts(project, s.workGame, assets.projectFileReader(s.assetDir), () => undefined);
    for (const f of fonts.files) files.set(f, { path: join(s.workGame, f) });
    for (const [id, f] of Object.entries(fonts.media)) {
      media[id] = f;
      files.set(f.file, { path: join(s.workGame, f.file) });
    }
    const tables: Record<string, string> = {};
    for (const t of project.tables) {
      const abs = resolveIn(s.dir, t.file);
      if (!abs) continue;
      tables[t.id] = t.file;
      files.set(t.file, { path: abs, mime: MIME['.json'] as string });
    }
    // F6 (L11): os scripts do projeto, SÓ os mandados com a confiança (nada lido de `scripts/` do disco)
    const scripts = new Map<string, string>();
    if (s.scripts) {
      const key = scriptsKey(scriptModulesOf(project), s.scripts);
      if (!s.scriptCache || s.scriptCache.key !== key) {
        const tmp = join(tmpdir(), 'vnbobo-editor-phone-scripts');
        const r = await bundlePhoneScripts(project, s.scripts, tmp, loadScriptBundler);
        s.scriptCache = { key, ...r };
        for (const e of r.errors) s.log(`prévia no celular: script ${e}`);
      }
      for (const [id, code] of s.scriptCache.js) scripts.set(id, code);
    }
    const { chunks, sections: sectionMap } = chunksOf(project, SECTION_CHUNK_SLIDES);
    const manifest: BuildManifest = {
      format: 'novelo-build/1',
      projectId: project.id,
      builtAt: new Date().toISOString(),
      engineVersion: 'preview',
      images,
      media,
      fontsCss: fonts.fontsCss,
      sections: sectionMap,
      chunkSlides: SECTION_CHUNK_SLIDES,
      tables,
      ...(scripts.size
        ? { scripts: Object.fromEntries([...scripts.keys()].map((id) => [id, `scripts/${id}.js`])) }
        : {}),
      totalBytes: 0,
    };
    const mv = validateBuildManifest(manifest);
    if (!mv.ok) throw new Error(`manifesto da prévia inválido: ${mv.errors[0]?.message ?? '?'}`);
    const unpublish = await unpublishFor(project);
    const ms = performance.now() - t0;
    gameMs = ms;
    return {
      project,
      projectJson: JSON.stringify(unpublish ? unpublish(project, []).project : project, phoneJsonReplacer),
      manifestJson: JSON.stringify(manifest),
      unpublish,
      chunks,
      files,
      scripts,
      ms,
    };
  }

  /**
   * Os dados do jogo da versão atual (refeitos quando a sobreposição ou os arquivos mudam). Os pedidos
   * passam em FILA pela conferência da chave: dois pedidos simultâneos (o aquecimento e o 1º do
   * celular) montavam duas vezes e as duas cópias das fontes disputavam os mesmos arquivos (Windows).
   */
  function gameData(s: Session): Promise<GameData> {
    const next = s.queue.then(async () => {
      const base = s.project ?? (await s.loadProject(s.dir));
      const key = `${s.version}|${base ? await diskStamp(s, base) : '-'}`;
      if (s.game && s.game.key === key) return s.game.data;
      const data = buildGame(s);
      s.game = { key, data };
      data.catch(() => {
        if (s.game?.data === data) s.game = null;
      });
      return data;
    });
    s.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  // --- servidor do celular ---------------------------------------------------------------------------

  const indexCache = new Map<string, { stamp: string; html: string }>();

  /**
   * F6 (L04-B, Pedido 3 da L04-A): o `index.html` sai sob a MESMA CSP do site publicado (`withPlayerCsp` da
   * `@vnbobo/cli/site` — o player de hoje já traz a meta; um bundle antigo ganha aqui) e o script de recarga vai como
   * ARQUIVO (`__live.js`), depois da meta — o celular joga como o site no ar (um `eval` num script falha nos dois).
   */
  async function sendIndex(s: Session, res: ServerResponse): Promise<void> {
    const file = join(s.playerDist, 'index.html');
    const st = await stat(file);
    const stamp = `${st.mtimeMs}:${st.size}`;
    let hit = indexCache.get(file);
    if (!hit || hit.stamp !== stamp) {
      hit = { stamp, html: await withSiteCsp(await readFile(file, 'utf8')) };
      indexCache.set(file, hit);
    }
    const tag = liveReloadTag(s.version);
    const html = hit.html.includes('</head>') ? hit.html.replace('</head>', `${tag}</head>`) : hit.html + tag;
    sendText(res, 200, html, MIME['.html']);
  }

  /** O script de recarga (`__live.js?v=<versão da página>`). */
  function sendLiveScript(res: ServerResponse, search: URLSearchParams): void {
    const v = Number(search.get('v'));
    sendText(res, 200, liveReloadScript(Number.isSafeInteger(v) && v >= 0 ? v : 0), MIME['.js']);
  }

  function openLive(s: Session, req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.write(`retry: 3000\n\ndata: ${JSON.stringify({ type: 'hello', v: s.version })}\n\n`);
    s.clients.add(res);
    s.ever = true;
    const drop = (): void => void s.clients.delete(res);
    req.on('close', drop);
    res.on('close', drop);
  }

  async function handleGame(s: Session, req: IncomingMessage, res: ServerResponse, rel: string): Promise<void> {
    const g = await gameData(s);
    if (rel === 'project.json') return sendJson(res, g.projectJson);
    if (rel === 'build.json') return sendJson(res, g.manifestJson);
    if (rel.startsWith('scripts/') && rel.endsWith('.js')) {
      const code = g.scripts.get(rel.slice('scripts/'.length, -'.js'.length));
      return code === undefined ? sendText(res, 404, 'não encontrado') : sendText(res, 200, code, MIME['.js']);
    }
    const chunk = g.chunks.get(rel);
    if (chunk) {
      const file = await sectionFor(s, chunk);
      const doc = chunkFile(chunk, file);
      const pub = g.unpublish ? (g.unpublish(g.project, [doc]).sections[0] ?? doc) : doc;
      return sendJson(res, JSON.stringify(pub, phoneJsonReplacer));
    }
    if (rel.startsWith('variant/')) {
      const key = rel.slice('variant/'.length);
      if (!ASSET_KEY_RE.test(key)) return sendText(res, 400, 'chave de imagem inválida');
      const assets = await import('@vnbobo/assets');
      const variant = async (k: string) =>
        limit(() =>
          assets.variantOnDemand(g.project, k, { projectDir: s.assetDir, gameDir: s.workGame, cacheDir: s.cacheDir }),
        );
      let v: { path: string; mime: string } | null = null;
      try {
        v = await variant(key);
      } catch {
        // chave nova (só na sobreposição, ainda não no disco): a imagem sem as operações de cor
        v = ASSET_ID_RE.test(key.slice(0, 16)) ? await variant(key.slice(0, 16)).catch(() => null) : null;
      }
      if (v && (await sendFile(req, res, v.path, v.mime))) return;
      return sendText(res, 404, 'imagem não encontrada');
    }
    const f = g.files.get(rel);
    if (f && (await sendFile(req, res, f.path, f.mime))) return;
    return sendText(res, 404, 'não encontrado');
  }

  async function handlePhone(s: Session, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://x');
    const segs = url.pathname.split('/').slice(1);
    const token = segs[0] ?? '';
    if (!sameToken(s.token, token)) {
      return sendText(
        res,
        403,
        'Sem permissão: este endereço não vale mais. Abra "Jogar no Celular" no editor e leia o QR de novo.',
      );
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 405, 'somente leitura');
    if (segs.length === 1) {
      res.writeHead(301, { Location: `/${token}/${url.search}` });
      res.end();
      return;
    }
    let rel: string;
    try {
      rel = segs.slice(1).map(decodeURIComponent).join('/');
    } catch {
      return sendText(res, 400, 'caminho inválido');
    }
    if (rel === '' || rel === 'index.html') return sendIndex(s, res);
    if (rel === LIVE_RELOAD_FILE) return sendLiveScript(res, url.searchParams);
    if (rel === '__live') return openLive(s, req, res);
    if (rel.startsWith('game/')) return handleGame(s, req, res, rel.slice('game/'.length));
    // o player empacotado (sem mapas: o do service worker traz caminhos desta máquina)
    if (rel.endsWith('.map')) return sendText(res, 404, 'não encontrado');
    const abs = resolveIn(s.playerDist, rel);
    if (!abs) return sendText(res, 403, 'caminho recusado');
    if (await sendFile(req, res, abs)) return;
    return sendText(res, 404, 'não encontrado');
  }

  async function startSession(ctx: RouteContext, root: ProjectRoot, id: string, dir: string): Promise<Session> {
    const local = join(ctx.repoRoot, 'local');
    const hasLocal = existsSync(local);
    // a pasta de cache do servidor (`--cache` do lançador) vale também aqui; sem ela, `local/.cache` ou a temporária
    const work = ctx.cacheDir
      ? join(ctx.cacheDir, 'editor', 'preview')
      : hasLocal
        ? join(local, '.cache', 'editor', 'preview')
        : join(tmpdir(), 'vnbobo-editor-preview');
    const s: Session = {
      token: randomBytes(16).toString('hex'),
      root,
      id,
      dir,
      assetDir: ctx.assetDir(root, id),
      playerDist: ctx.playerDist as string,
      workGame: join(work, `${root}-${id}`, 'game'),
      // o MESMO cache de variantes do servidor do editor (as imagens já vistas no palco saem prontas)
      cacheDir:
        ctx.cacheDir ?? (hasLocal ? join(local, '.cache', 'editor', 'assets') : join(tmpdir(), 'vnbobo-editor-assets')),
      loadProject: ctx.loadProject,
      log: (msg) => ctx.log(msg),
      server: null,
      port: 0,
      project: null,
      sections: new Map(),
      scripts: null,
      scriptCache: null,
      version: 0,
      slide: null,
      clients: new Set(),
      ever: false,
      lastPing: now(),
      game: null,
      queue: Promise.resolve(),
      disk: new Map(),
      keepalive: null,
      closed: false,
      adapter: null,
      network: null,
      networkAt: 0,
    };
    const server = createServer((req, res) => {
      handlePhone(s, req, res).catch((err: unknown) => {
        ctx.log(`prévia no celular: ${(err as Error).message}`);
        sendText(res, 500, 'erro na prévia');
      });
    });
    await new Promise<void>((ok, fail) => {
      server.once('error', fail);
      server.listen(0, host, () => ok());
    });
    server.unref();
    const addr = server.address();
    s.server = server;
    s.port = typeof addr === 'object' && addr ? addr.port : 0;
    s.keepalive = setInterval(() => {
      for (const c of s.clients) c.write(': k\n\n');
    }, keepaliveMs);
    s.keepalive.unref?.();
    sessions.set(s.token, s);
    ensureSweeper();
    // aquece o plano (o 1º pedido do celular sai pronto)
    void gameData(s).catch((err: unknown) => ctx.log(`prévia no celular: ${(err as Error).message}`));
    return s;
  }

  async function readJson(ctx: RouteContext, lim: number): Promise<Record<string, unknown>> {
    const data = await ctx.body(lim);
    return JSON.parse(new TextDecoder().decode(data)) as Record<string, unknown>;
  }

  function sessionOf(ctx: RouteContext, token: unknown): Session | null {
    if (typeof token !== 'string' || !PHONE_TOKEN_RE.test(token)) return null;
    const s = sessions.get(token);
    return s && !s.closed ? s : null;
  }

  return {
    prefix: PHONE_ROUTE_PREFIX,
    async handle(req, _res, ctx) {
      // só o editor aberto neste PC (mesma origem + cabeçalho): outra página não abre a rede
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode usar a prévia no celular');
      const method = req.method ?? 'GET';
      const action = ctx.parts[0];
      if (action === 'status' && method === 'GET') {
        const s = sessionOf(ctx, ctx.url.searchParams.get('session'));
        if (!s) return ctx.send(404, 'a prévia no celular já foi fechada');
        s.lastPing = now();
        // sem celular ainda: o autor pode estar trocando a rede para Privada — consulta de novo
        if (!s.ever && s.networkAt !== null && now() - s.networkAt >= networkRecheckMs) probeNetwork(s);
        return ctx.send(200, JSON.stringify(status(s)), MIME['.json']);
      }
      if (method !== 'POST') return ctx.send(405, 'operação não suportada');
      let body: Record<string, unknown>;
      try {
        body = await readJson(ctx, action === 'push' ? PHONE_PUSH_LIMIT : 64 * 1024);
      } catch (e) {
        return ctx.send((e as { status?: number }).status ?? 400, 'corpo inválido');
      }
      if (action === 'start') {
        const root = body['root'];
        const id = body['id'];
        if ((root !== 'local' && root !== 'fixture') || typeof id !== 'string' || !ID_RE.test(id))
          return ctx.send(400, 'projeto inválido');
        const dir = ctx.projectDir(root, id);
        if (!dir) return ctx.send(404, 'projeto não encontrado');
        if (!ctx.playerDist)
          return ctx.send(409, 'O player ainda não foi construído (no repositório: npm run build -w @vnbobo/player).');
        // uma janela por projeto: abrir de novo troca o token (o QR anterior deixa de valer)
        for (const old of [...sessions.values()]) if (old.root === root && old.id === id) await stop(old);
        let s: Session;
        try {
          s = await startSession(ctx, root, id, dir);
        } catch (e) {
          return ctx.send(500, `não foi possível abrir a prévia na rede: ${(e as Error).message}`);
        }
        const out: PhoneStart = { session: s.token, port: s.port, addresses: await addresses() };
        s.adapter = out.addresses[0]?.name ?? null;
        probeNetwork(s);
        return ctx.send(200, JSON.stringify(out), MIME['.json']);
      }
      const s = sessionOf(ctx, body['session']);
      // fechar o que já fechou não é erro (a janela reaberta já trocou o token; o StrictMode do
      // desenvolvimento abre e fecha uma vez a mais)
      if (action === 'stop') {
        if (s) await stop(s);
        return ctx.send(204, '');
      }
      if (!s) return ctx.send(404, 'a prévia no celular já foi fechada');
      s.lastPing = now();
      if (action === 'push') {
        let project: Project | null = null;
        if (body['project'] !== null && body['project'] !== undefined) {
          const v = validateProject(body['project'], ENGINE_ACCEPT);
          if (!v.ok) return ctx.send(422, `project.json: ${v.errors[0]?.path ?? ''} ${v.errors[0]?.message ?? ''}`);
          project = v.value;
        }
        const sections = new Map<string, SectionFile>();
        for (const raw of Array.isArray(body['sections']) ? body['sections'] : []) {
          // W9 (pedido 5 da V02, P01 no portão global): o celular roda o player que RESOLVE (os pedaços vão
          // crus, como no build); um player antigo, sem a P01, recusa com a mensagem da guarda
          const v = validateSectionFile(raw, ENGINE_ACCEPT);
          if (!v.ok) return ctx.send(422, `seção: ${v.errors[0]?.path ?? ''} ${v.errors[0]?.message ?? ''}`);
          sections.set(`${v.value.chapter}/${v.value.section}`, v.value);
        }
        // F6 (L11): os scripts só vêm com a confiança do navegador (o editor decide); ausente = nenhum
        let scripts: Record<string, string> | null = null;
        if (body['scripts'] !== null && body['scripts'] !== undefined) {
          const r = pushedScripts(body['scripts']);
          if (typeof r === 'string') return ctx.send(422, r);
          scripts = r;
        }
        s.project = project;
        s.sections = sections;
        s.scripts = scripts;
        s.slide = typeof body['slide'] === 'string' ? body['slide'] : null;
        s.version++;
        s.game = null;
        broadcast(s);
        return ctx.send(200, JSON.stringify(status(s)), MIME['.json']);
      }
      return ctx.send(404, 'rota desconhecida');
    },
    sessions: () =>
      [...sessions.values()].map((s) => ({
        token: s.token,
        port: s.port,
        phones: s.clients.size,
        version: s.version,
        game: gameMs,
      })),
    closeAll: async () => {
      for (const s of [...sessions.values()]) await stop(s);
    },
  };
}

/** A rota montada pelo servidor do editor (`dev/project-server.ts`) e pelo pacote portátil. */
export const ROUTE: PreviewRoute = createPreviewRoute();
