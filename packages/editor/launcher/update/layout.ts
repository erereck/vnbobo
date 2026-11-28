/**
 * O pacote portátil COM VERSÕES no disco (`config.ts` tem o desenho): achar o pacote a partir da pasta da
 * versão em uso, ler/gravar `atual.txt` e o estado sem deixar arquivo pela metade (grava num temporário e
 * renomeia), montar uma versão nova com LINKS FÍSICOS das partes iguais (`fs.link`, NTFS; cópia se falhar),
 * medir o espaço de verdade (arquivos com o mesmo número de arquivo contam uma vez) e apagar as versões que
 * sobraram. Nada aqui toca a pasta de projetos (`Documentos\VNbobo`, fora do pacote).
 */
import { createHash, randomBytes } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { copyFile, link, mkdir, open, readdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import {
  AVAILABLE_DIR,
  CURRENT_FILE,
  INSTALLED_FILE,
  PARTIAL_PREFIX,
  PENDING_FILE,
  RESTART_FILE,
  STATE_FILE,
  STATE_FORMAT,
  TRASH_PREFIX,
  VERSIONS_DIR,
  KEY_ID_RE,
} from './config.ts';
import { inPool } from './async.ts';
import { validateInstalled, type InstalledRecord } from './manifest.ts';
import { compareVersions, isVersion } from './version.ts';

export interface PackageLayout {
  /** Pasta do pacote (onde está o `VNbobo.cmd`). */
  readonly root: string;
  readonly versionsDir: string;
  readonly currentFile: string;
  readonly stateFile: string;
  readonly pendingFile: string;
  readonly restartFile: string;
  readonly availableDir: string;
}

export function layoutAt(root: string): PackageLayout {
  const versionsDir = join(root, VERSIONS_DIR);
  return {
    root,
    versionsDir,
    currentFile: join(root, CURRENT_FILE),
    stateFile: join(root, STATE_FILE),
    pendingFile: join(versionsDir, PENDING_FILE),
    restartFile: join(versionsDir, RESTART_FILE),
    availableDir: join(versionsDir, AVAILABLE_DIR),
  };
}

export function versionDirOf(layout: PackageLayout, version: string): string {
  if (!isVersion(version)) throw new Error('versão inválida');
  return join(layout.versionsDir, version);
}

/**
 * A pasta `…/versoes/<versão>` de um pacote com versões? Devolve o pacote e a versão (a do NOME da pasta), ou
 * `null` (repositório, `npm run dev`, pacote antigo sem versões).
 */
export function detectLayout(versionDir: string): { layout: PackageLayout; version: string } | null {
  const version = basename(versionDir);
  const versions = dirname(versionDir);
  if (!isVersion(version) || basename(versions).toLowerCase() !== VERSIONS_DIR) return null;
  const root = dirname(versions);
  if (!existsSync(join(root, CURRENT_FILE))) return null;
  return { layout: layoutAt(root), version };
}

/** Grava sem deixar o arquivo pela metade: temporário ao lado + renomear (troca o antigo no Windows). */
export function writeFileAtomic(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(tmp, path);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Versão em `atual.txt` (`null` = ausente ou inválido). */
export function readCurrent(layout: PackageLayout): string | null {
  try {
    const v = readFileSync(layout.currentFile, 'utf8').replace(/^﻿/, '').trim();
    return isVersion(v) ? v : null;
  } catch {
    return null;
  }
}

/** `atual.txt` = `version` (sem BOM, com CRLF: o `set /p` do `VNbobo.cmd` lê a 1ª linha). */
export function writeCurrent(layout: PackageLayout, version: string): void {
  if (!isVersion(version)) throw new Error('versão inválida');
  writeFileAtomic(layout.currentFile, `${version}\r\n`);
}

/** Versões instaladas (pastas com nome de versão), da mais velha para a mais nova. */
export function listVersions(layout: PackageLayout): string[] {
  let names: string[];
  try {
    names = readdirSync(layout.versionsDir);
  } catch {
    return [];
  }
  return names.filter((n) => isVersion(n) && statSync(join(layout.versionsDir, n)).isDirectory()).sort(compareVersions);
}

/** Estado do pacote (`atualizacao.json`): só preferências e o que a conferência precisa lembrar. */
export interface UpdateState {
  readonly format: typeof STATE_FORMAT;
  /** Conferir ao abrir (Opções › Atualizações). */
  readonly enabled: boolean;
  /** Última conferência AUTOMÁTICA (ISO). */
  readonly lastCheckAt: string | null;
  /** Chaves revogadas por um manifesto da reserva. */
  readonly revoked: readonly string[];
  /** Versão para onde "Voltar à versão anterior" leva (a de onde a atual veio). */
  readonly previous: string | null;
  /** Troca em andamento (gravada antes de sair com 75; resolvida pela versão que abrir). */
  readonly switching: SwitchRecord | null;
}

export interface SwitchRecord {
  readonly kind: 'update' | 'rollback';
  readonly from: string;
  readonly to: string;
  /** O `previous` de antes da troca (volta a valer se a versão nova não abrir). */
  readonly previousBefore: string | null;
}

export const DEFAULT_STATE: UpdateState = {
  format: STATE_FORMAT,
  enabled: true,
  lastCheckAt: null,
  revoked: [],
  previous: null,
  switching: null,
};

function readSwitch(v: unknown): SwitchRecord | null {
  if (typeof v !== 'object' || v === null) return null;
  const s = v as Record<string, unknown>;
  if ((s['kind'] !== 'update' && s['kind'] !== 'rollback') || !isVersion(s['from']) || !isVersion(s['to'])) return null;
  const pb = s['previousBefore'];
  return { kind: s['kind'], from: s['from'], to: s['to'], previousBefore: isVersion(pb) ? pb : null };
}

/** Lê o estado (estragado ou ausente = o padrão; revogações nunca se perdem por campo inválido ao lado). */
export function readState(layout: PackageLayout): UpdateState {
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(layout.stateFile, 'utf8'));
  } catch {
    return DEFAULT_STATE;
  }
  if (typeof json !== 'object' || json === null) return DEFAULT_STATE;
  const j = json as Record<string, unknown>;
  const revoked = Array.isArray(j['revoked'])
    ? j['revoked'].filter((k): k is string => typeof k === 'string' && KEY_ID_RE.test(k))
    : [];
  const last =
    typeof j['lastCheckAt'] === 'string' && !Number.isNaN(Date.parse(j['lastCheckAt'])) ? j['lastCheckAt'] : null;
  return {
    format: STATE_FORMAT,
    enabled: j['enabled'] !== false,
    lastCheckAt: last,
    revoked: [...new Set(revoked)],
    previous: isVersion(j['previous']) ? j['previous'] : null,
    switching: readSwitch(j['switching']),
  };
}

export function writeState(layout: PackageLayout, state: UpdateState): void {
  writeFileAtomic(layout.stateFile, `${JSON.stringify(state, null, 2)}\n`);
}

export function readInstalled(dir: string): InstalledRecord | null {
  try {
    return validateInstalled(JSON.parse(readFileSync(join(dir, INSTALLED_FILE), 'utf8')));
  } catch {
    return null;
  }
}

export function writeInstalled(dir: string, rec: InstalledRecord): void {
  writeFileAtomic(join(dir, INSTALLED_FILE), `${JSON.stringify(rec)}\n`);
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Arquivos (caminho relativo com `/`) de uma pasta, em ordem; `skip` = nomes relativos a ignorar. */
export function listTree(dir: string, skip: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join('/');
      if (skip.has(rel)) continue;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.push(rel);
    }
  };
  walk(dir);
  return out.sort();
}

/**
 * O mesmo que `listTree`, sem segurar o laço de eventos (cada pasta lida por `fs/promises`): a montagem lista as
 * ~70 pastas de uma versão enquanto a página pergunta o progresso, e com o disco disputado cada leitura de pasta
 * pode levar dezenas de ms.
 */
export async function listTreeAsync(dir: string, skip: ReadonlySet<string> = new Set()): Promise<string[]> {
  const out: string[] = [];
  const walk = async (d: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join('/');
      if (skip.has(rel)) continue;
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) out.push(rel);
    }
  };
  await walk(dir);
  return out.sort();
}

/*
 * O trabalho pesado no disco (conferir ~130 MB de partes por sha256, linkar ~560 arquivos, apagar uma versão
 * velha) roda no servidor do editor enquanto a página pergunta o progresso: é tudo ASSÍNCRONO (`fs/promises`,
 * leitura em fluxo), poucos arquivos ao mesmo tempo, para o laço de eventos continuar respondendo (o status, as
 * outras janelas, as imagens). Medido antes (tudo síncrono, máquina carregada): 13 s seguidos sem responder.
 */

/** Arquivos tratados ao mesmo tempo (as threads do Node são 4: sobra uma para o servidor). */
const DISK_CONCURRENCY = 3;

/** sha256 (hex) de um arquivo, lido em fluxo (não segura o laço de eventos nem o arquivo inteiro na memória). */
export function hashFile(path: string): Promise<string> {
  return new Promise((done, fail) => {
    const h = createHash('sha256');
    createReadStream(path, { highWaterMark: 1024 * 1024 })
      .on('data', (chunk) => h.update(chunk))
      .on('error', fail)
      .on('end', () => done(h.digest('hex')));
  });
}

/** sha256 de cada arquivo (`rels` relativos a `dir`, com `/`). */
export async function hashFiles(dir: string, rels: readonly string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await inPool(rels, DISK_CONCURRENCY, async (rel) => {
    out[rel] = await hashFile(join(dir, ...rel.split('/')));
  });
  return out;
}

/** sha256 já calculado de um arquivo, com a identidade dele no disco quando foi lido. */
export interface KnownHash {
  readonly ino: bigint;
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly sha256: string;
}

/** sha256 já calculados, pelo caminho RELATIVO à pasta da versão (`app/…`, `node/…`). */
export type HashCache = Map<string, KnownHash>;

/**
 * sha256 de cada arquivo reaproveitando `cache` quando o arquivo no disco é o MESMO de quando foi lido (mesmo número
 * de arquivo, tamanho e data de modificação — um link físico é o mesmo arquivo; qualquer gravação muda a data).
 * O resto é lido e entra no cache. `stop()` = parar entre um arquivo e outro (o que já foi lido fica no cache).
 *
 * Cada arquivo é ABERTO uma vez só (a identidade sai do arquivo aberto, antes e depois de ler): no Windows, um
 * `stat` pelo caminho também abre o arquivo, e com o disco disputado (antivírus conferindo arquivos recém-
 * descompactados) o tempo vai no número de aberturas — medido no roteiro com o portão rodando junto: 507 arquivos
 * das fontes conferidos em 20,4 s (0,6 s com a máquina folgada).
 */
export async function hashFilesCached(
  dir: string,
  rels: readonly string[],
  cache: HashCache,
  opts: { readonly concurrency?: number; readonly stop?: () => boolean } = {},
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const same = (a: KnownHash, b: { ino: bigint; size: bigint; mtimeNs: bigint }): boolean =>
    a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ino !== 0n;
  await inPool(rels, opts.concurrency ?? DISK_CONCURRENCY, async (rel) => {
    if (opts.stop?.()) return;
    const fh = await open(join(dir, ...rel.split('/')), 'r');
    try {
      const before = await fh.stat({ bigint: true });
      const known = cache.get(rel);
      if (known && same(known, before)) {
        out[rel] = known.sha256;
        return;
      }
      const h = createHash('sha256');
      for await (const chunk of fh.createReadStream({ highWaterMark: 1024 * 1024, autoClose: false }))
        h.update(chunk as Buffer);
      const sha256 = h.digest('hex');
      const after = await fh.stat({ bigint: true });
      // mudou enquanto era lido: o valor vale para esta conta, mas não entra no cache
      if (after.ino === before.ino && after.size === before.size && after.mtimeNs === before.mtimeNs)
        cache.set(rel, { ino: after.ino, size: after.size, mtimeNs: after.mtimeNs, sha256 });
      out[rel] = sha256;
    } finally {
      await fh.close();
    }
  });
  return out;
}

/** sha256 de cada arquivo da pasta da versão (menos o `instalada.json`). */
export async function hashTree(dir: string): Promise<Record<string, string>> {
  return hashFiles(dir, await listTreeAsync(dir, new Set([INSTALLED_FILE])));
}

export interface LinkResult {
  linked: number;
  copied: number;
}

/**
 * Leva os arquivos de `from/<prefixo>` para `to/<prefixo>` por LINK FÍSICO (o mesmo arquivo no disco, sem
 * ocupar espaço de novo); se o link falhar (outro volume, FAT), copia. `skipUnder` = sub-prefixos que ficam de
 * fora (a parte `app/` sem `app/node_modules/`).
 *
 * Cada pasta é criada UMA vez (antes) e cada arquivo custa um pedido ao disco só (o link): com o disco disputado,
 * o tempo vai no número de pedidos, não nos bytes — medido no roteiro com o portão rodando junto: 507 arquivos das
 * fontes em 18,9 s com `mkdir` + `link` + `stat` por arquivo (0,3 s com a máquina folgada).
 */
export async function linkTree(
  from: string,
  to: string,
  prefix: string,
  skipUnder: readonly string[] = [],
): Promise<LinkResult> {
  const r: LinkResult = { linked: 0, copied: 0 };
  const base = join(from, ...prefix.split('/').filter(Boolean));
  const rels = (await listTreeAsync(base))
    .map((rel) => `${prefix}${rel}`)
    .filter((full) => !skipUnder.some((s) => full.startsWith(s)));
  // as pastas, da mais rasa para a mais funda (cada uma uma vez; a de cima já existe quando a de baixo é criada)
  const dirs = [...new Set(rels.map((full) => dirname(join(to, ...full.split('/')))))].sort(
    (a, b) => a.length - b.length || (a < b ? -1 : 1),
  );
  await inPool(dirs, DISK_CONCURRENCY, async (d) => {
    await mkdir(d, { recursive: true });
  });
  await inPool(rels, DISK_CONCURRENCY, async (full) => {
    const src = join(from, ...full.split('/'));
    const dst = join(to, ...full.split('/'));
    try {
      await link(src, dst);
      r.linked++;
    } catch {
      await copyFile(src, dst);
      r.copied++;
    }
  });
  return r;
}

/**
 * Apaga uma pasta do pacote; se um arquivo estiver em uso (Windows), renomeia para `versoes/.apagar-*` e fica
 * para a próxima abertura. Devolve `true` se sumiu de vez.
 */
export async function removeTree(layout: PackageLayout, path: string): Promise<boolean> {
  if (!existsSync(path)) return true;
  try {
    await rm(path, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
    return true;
  } catch {
    try {
      const trash = join(layout.versionsDir, `${TRASH_PREFIX}${basename(path)}-${randomBytes(3).toString('hex')}`);
      await rename(path, trash);
    } catch {
      // fica onde está: a próxima abertura tenta de novo
    }
    return false;
  }
}

export interface CleanupResult {
  removed: string[];
  failed: string[];
}

/**
 * Deixa em `versoes/` só as versões de `keep` (a atual e a anterior): apaga as outras, as montagens que
 * ficaram pela metade e o lixo de tentativas anteriores. A LISTA é tirada na hora da chamada (uma montagem que
 * começar depois não entra).
 */
export function cleanupVersions(layout: PackageLayout, keep: ReadonlySet<string>): Promise<CleanupResult> {
  const res: CleanupResult = { removed: [], failed: [] };
  let names: string[];
  try {
    names = readdirSync(layout.versionsDir);
  } catch {
    return Promise.resolve(res);
  }
  const doomed = names.filter((n) => {
    const isOldVersion = isVersion(n) && !keep.has(n);
    const isLeftover = n.startsWith(PARTIAL_PREFIX) || n.startsWith(TRASH_PREFIX);
    if (!isOldVersion && !isLeftover) return false;
    try {
      return statSync(join(layout.versionsDir, n)).isDirectory();
    } catch {
      return false;
    }
  });
  return (async () => {
    for (const n of doomed)
      ((await removeTree(layout, join(layout.versionsDir, n))) ? res.removed : res.failed).push(n);
    return res;
  })();
}

/** Espaço de uma pasta: bytes aparentes e bytes REAIS (cada arquivo físico uma vez — links físicos). */
export interface DiskUsage {
  files: number;
  bytes: number;
  uniqueBytes: number;
  uniqueFiles: number;
}

export function diskUsage(dir: string): DiskUsage {
  const seen = new Set<bigint>();
  const u: DiskUsage = { files: 0, bytes: 0, uniqueBytes: 0, uniqueFiles: 0 };
  for (const rel of listTree(dir)) {
    const st = statSync(join(dir, ...rel.split('/')), { bigint: true });
    u.files++;
    u.bytes += Number(st.size);
    if (st.ino === 0n || !seen.has(st.ino)) {
      if (st.ino !== 0n) seen.add(st.ino);
      u.uniqueFiles++;
      u.uniqueBytes += Number(st.size);
    }
  }
  return u;
}

/**
 * Arquivos que o pacote ANTIGO (sem versões: `VNbobo/{node,app}`) tinha nessas pastas. W18 (VER-01): com o
 * `app/THIRD_PARTY.txt` que todo pacote grava desde o fechamento da F7 (58e5ee8) — sem ele a faxina desistia
 * ("kept-unknown-files") e ~140 MB ficavam para sempre no PC do amigo. O gerador do pacote (`launcher/package.ts`)
 * confere o que montou contra esta lista (`oldLayoutProblems`): arquivo novo na raiz de `app`/`node` = erro no build.
 */
export const OLD_LAYOUT: Readonly<Record<'app' | 'node', ReadonlySet<string>>> = {
  app: new Set(['server.mjs', 'chunks', 'web', 'player', 'node_modules', 'LICENSE', 'THIRD_PARTY.txt']),
  node: new Set(['node.exe', 'LICENSE']),
};

/**
 * O que um pacote montado (`<raiz>/app`, `<raiz>/node`) tem na raiz dessas pastas FORA da lista `OLD_LAYOUT` — a
 * faxina do 1º pacote com o atualizador não apagaria. Vazio = ok.
 */
export function oldLayoutProblems(root: string): string[] {
  const out: string[] = [];
  for (const part of ['app', 'node'] as const) {
    const dir = join(root, part);
    if (!existsSync(dir)) continue;
    for (const n of readdirSync(dir)) if (!OLD_LAYOUT[part].has(n)) out.push(`${part}/${n}`);
  }
  return out;
}

/**
 * O amigo descompactou o 1º zip com o atualizador POR CIMA do pacote antigo: as pastas `node\` e `app\` da raiz
 * ficaram sem uso (≈ 136 MB). Apaga as duas SÓ se tiverem exatamente o que o pacote antigo punha lá (qualquer
 * outra coisa dentro = não mexe). Os projetos nunca ficaram aí (`Documentos\VNbobo`).
 */
export async function cleanupOldLayout(layout: PackageLayout): Promise<'removed' | 'none' | 'kept-unknown-files'> {
  const app = join(layout.root, 'app');
  const node = join(layout.root, 'node');
  if (!existsSync(join(app, 'server.mjs')) || !existsSync(join(node, 'node.exe'))) return 'none';
  for (const [dir, allowed] of [
    [app, OLD_LAYOUT.app],
    [node, OLD_LAYOUT.node],
  ] as const) {
    if (readdirSync(dir).some((n) => !allowed.has(n))) return 'kept-unknown-files';
  }
  await removeTree(layout, node);
  await removeTree(layout, app);
  return existsSync(app) || existsSync(node) ? 'kept-unknown-files' : 'removed';
}

/** Pedido de reinício gravado antes de sair com 75: a porta (a origem do navegador não muda). */
export interface RestartNote {
  readonly port: number;
  readonly at: string;
  readonly from: string;
  readonly to: string;
}

export function writeRestartNote(layout: PackageLayout, note: RestartNote): void {
  writeFileAtomic(layout.restartFile, `${JSON.stringify(note)}\n`);
}

/**
 * Lê o pedido de reinício (só vale se for recente). NÃO apaga: se a versão nova não abrir, o `VNbobo.cmd` volta para
 * a anterior e ela também precisa da porta — quem apaga é a versão que abriu (`clearRestartNote`).
 */
export function readRestartNote(layout: PackageLayout, maxAgeMs: number, now = Date.now()): RestartNote | null {
  let raw: string;
  try {
    raw = readFileSync(layout.restartFile, 'utf8');
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(raw) as Partial<RestartNote>;
    const at = typeof j.at === 'string' ? Date.parse(j.at) : NaN;
    if (!Number.isInteger(j.port) || (j.port as number) < 1 || (j.port as number) > 65535) return null;
    if (!Number.isFinite(at) || now - at > maxAgeMs || at - now > 60_000) return null;
    return { port: j.port as number, at: j.at as string, from: String(j.from ?? ''), to: String(j.to ?? '') };
  } catch {
    return null;
  }
}

export function clearRestartNote(layout: PackageLayout): void {
  rmSync(layout.restartFile, { force: true });
}
