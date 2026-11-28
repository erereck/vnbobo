/**
 * Git por HTTP INTELIGENTE, escrito aqui (PLANO_F7 regra 8 — sem `isomorphic-git`): objetos (blob, árvore, commit),
 * pack v2 em FLUXO (zlib por objeto, SHA-1 no fim, sem deltas), pkt-line, anúncio de refs do `git-receive-pack` e o
 * `report-status` (com `side-band-64k`). F7_DESENHO §4 "Envio". D1 (marco 1, 17/10/2026).
 *
 * Só Node `crypto`/`zlib`; nenhuma rede aqui (o pedido HTTP é do motorista, pelo transporte).
 */
import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export type GitObjectType = 'commit' | 'tree' | 'blob';

const TYPE_CODE: Readonly<Record<GitObjectType, number>> = { commit: 1, tree: 2, blob: 3 };

export const ZERO_ID = '0000000000000000000000000000000000000000';

/** SHA-1 de um objeto (`<tipo> <n>\0<conteúdo>`). */
export function gitObjectSha(type: GitObjectType, body: Uint8Array): string {
  return createHash('sha1').update(`${type} ${body.length}\0`).update(body).digest('hex');
}

/** Um arquivo da árvore final (modo 100644). */
export interface TreeFile {
  readonly path: string;
  /** SHA-1 do blob. */
  readonly sha: string;
}

export interface BuiltTree {
  /** Pasta (`''` = raiz) → sha e conteúdo da árvore. */
  readonly trees: ReadonlyMap<string, { readonly sha: string; readonly body: Uint8Array }>;
  readonly root: string;
}

interface DirNode {
  readonly dirs: Map<string, DirNode>;
  readonly files: Map<string, string>;
}

/** Ordem do git numa árvore: por bytes do nome, com pastas comparadas como `nome/`. */
function entryKey(name: string, isDir: boolean): Buffer {
  return Buffer.from(isDir ? `${name}/` : name, 'utf8');
}

/** Monta as árvores (todas as pastas) de uma lista de arquivos. Caminhos com `/`, sem `.`/`..`/vazios. */
export function buildTrees(files: readonly TreeFile[]): BuiltTree {
  const root: DirNode = { dirs: new Map(), files: new Map() };
  for (const f of files) {
    const parts = f.path.split('/');
    if (parts.some((p) => p === '' || p === '.' || p === '..' || p === '.git' || p.includes('\0')))
      throw new Error(`caminho inválido para o git: ${f.path}`);
    if (!/^[0-9a-f]{40}$/.test(f.sha)) throw new Error(`sha inválido: ${f.path}`);
    let node = root;
    for (const dir of parts.slice(0, -1)) {
      let next = node.dirs.get(dir);
      if (!next) {
        next = { dirs: new Map(), files: new Map() };
        node.dirs.set(dir, next);
      }
      node = next;
    }
    node.files.set(parts[parts.length - 1] ?? '', f.sha);
  }
  const trees = new Map<string, { sha: string; body: Uint8Array }>();
  const visit = (node: DirNode, path: string): string => {
    const entries: { key: Buffer; mode: string; name: string; sha: string }[] = [];
    for (const [name, child] of node.dirs) {
      const sha = visit(child, path ? `${path}/${name}` : name);
      entries.push({ key: entryKey(name, true), mode: '40000', name, sha });
    }
    for (const [name, sha] of node.files) entries.push({ key: entryKey(name, false), mode: '100644', name, sha });
    entries.sort((a, b) => Buffer.compare(a.key, b.key));
    const body = Buffer.concat(
      entries.flatMap((e) => [Buffer.from(`${e.mode} ${e.name}\0`, 'utf8'), Buffer.from(e.sha, 'hex')]),
    );
    const sha = gitObjectSha('tree', body);
    trees.set(path, { sha, body });
    return sha;
  };
  const rootSha = visit(root, '');
  return { trees, root: rootSha };
}

export interface GitIdentity {
  readonly name: string;
  readonly email: string;
}

const clean = (s: string): string => s.replace(/[<>\n\r\0]/g, '').trim() || 'VNbobo';

/** Corpo de um commit (sem pai = `parent` ausente — o padrão "o repositório guarda só a versão atual"). */
export function commitBody(opts: {
  readonly tree: string;
  readonly parent?: string | null;
  readonly author: GitIdentity;
  readonly when: Date;
  readonly message: string;
}): Uint8Array {
  const secs = Math.floor(opts.when.getTime() / 1000);
  const id = `${clean(opts.author.name)} <${clean(opts.author.email)}> ${secs} +0000`;
  const lines = [`tree ${opts.tree}`];
  if (opts.parent) lines.push(`parent ${opts.parent}`);
  lines.push(`author ${id}`, `committer ${id}`, '', opts.message.replace(/\0/g, ''));
  return Buffer.from(`${lines.join('\n')}\n`, 'utf8');
}

// ---------------------------------------------------------------------------------------------------------------------
// Pack v2
// ---------------------------------------------------------------------------------------------------------------------

/** Um objeto a empacotar: o conteúdo é lido só na hora (o pack vai em fluxo). */
export interface PackObject {
  readonly type: GitObjectType;
  /** sha esperado: o conteúdo lido é conferido (site mudou depois do plano = erro). */
  readonly sha: string;
  /** Nível do zlib (1 para mídia já comprimida, 6 para texto — `DEPLOY_CONFIG`). */
  readonly level: number;
  read(): Promise<Uint8Array> | Uint8Array;
}

/** Cabeçalho tipo+tamanho de um objeto no pack. */
export function packObjectHeader(type: GitObjectType, size: number): Buffer {
  const bytes: number[] = [];
  let c = (TYPE_CODE[type] << 4) | (size & 0x0f);
  let rest = Math.floor(size / 16);
  while (rest > 0) {
    bytes.push(c | 0x80);
    c = rest & 0x7f;
    rest = Math.floor(rest / 128);
  }
  bytes.push(c);
  return Buffer.from(bytes);
}

/** Limite superior do zlib para `n` bytes (blocos guardados): a estimativa honesta de mídia já comprimida. */
export function deflateBound(n: number): number {
  return n + (n >> 12) + (n >> 14) + (n >> 25) + 13;
}

export interface PackStats {
  objects: number;
  bytes: number;
  byType: Record<GitObjectType, number>;
  sha: string;
}

/** Erro quando o conteúdo de um objeto não bate com o sha do plano. */
export class PackMismatchError extends Error {
  override readonly name = 'PackMismatchError';
}

/**
 * Pack v2 em FLUXO: `PACK`, versão 2, contagem; cada objeto com o cabeçalho e o zlib; no fim o SHA-1 do pack.
 * `stats` é preenchido enquanto o fluxo anda.
 */
export async function* packStream(objects: readonly PackObject[], stats: PackStats): AsyncGenerator<Uint8Array> {
  const h = createHash('sha1');
  const emit = (b: Uint8Array): Uint8Array => {
    h.update(b);
    stats.bytes += b.length;
    return b;
  };
  const head = Buffer.alloc(12);
  head.write('PACK', 0, 'latin1');
  head.writeUInt32BE(2, 4);
  head.writeUInt32BE(objects.length, 8);
  yield emit(head);
  for (const o of objects) {
    const data = await o.read();
    if (gitObjectSha(o.type, data) !== o.sha) throw new PackMismatchError(`conteúdo mudou: ${o.type} ${o.sha}`);
    const z = deflateSync(data, { level: o.level });
    stats.objects++;
    stats.byType[o.type]++;
    yield emit(Buffer.concat([packObjectHeader(o.type, data.length), z]));
  }
  const sha = h.digest();
  stats.sha = sha.toString('hex');
  stats.bytes += sha.length;
  yield sha;
}

export const emptyPackStats = (): PackStats => ({
  objects: 0,
  bytes: 0,
  byType: { commit: 0, tree: 0, blob: 0 },
  sha: '',
});

// ---------------------------------------------------------------------------------------------------------------------
// pkt-line, anúncio de refs, report-status
// ---------------------------------------------------------------------------------------------------------------------

/** Uma pkt-line (`<4 hex de tamanho><dados>`). */
export function pktLine(data: string | Uint8Array): Buffer {
  const b = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
  return Buffer.concat([Buffer.from((b.length + 4).toString(16).padStart(4, '0'), 'latin1'), b]);
}

export const FLUSH = Buffer.from('0000', 'latin1');

/** Lê pkt-lines (`null` = flush). Lança em formato quebrado. */
export function readPktLines(data: Uint8Array): (Buffer | null)[] {
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const out: (Buffer | null)[] = [];
  let i = 0;
  while (i + 4 <= b.length) {
    const len = Number.parseInt(b.toString('latin1', i, i + 4), 16);
    if (!Number.isFinite(len)) throw new Error('pkt-line inválida');
    if (len === 0) {
      out.push(null);
      i += 4;
      continue;
    }
    if (len < 4 || i + len > b.length) throw new Error('pkt-line cortada');
    out.push(b.subarray(i + 4, i + len));
    i += len;
  }
  return out;
}

export interface RefAdvertisement {
  readonly refs: ReadonlyMap<string, string>;
  readonly capabilities: ReadonlySet<string>;
}

/** Anúncio do `info/refs?service=git-receive-pack` (repositório vazio: `capabilities^{}` com o id zero). */
export function parseAdvertisement(data: Uint8Array): RefAdvertisement {
  const lines = readPktLines(data);
  const refs = new Map<string, string>();
  const caps = new Set<string>();
  let first = true;
  for (const l of lines) {
    if (l === null) continue;
    const s = l.toString('utf8').replace(/\n$/, '');
    if (s.startsWith('# service=')) continue;
    const nul = s.indexOf('\0');
    const main = nul >= 0 ? s.slice(0, nul) : s;
    if (first && nul >= 0) for (const c of s.slice(nul + 1).split(' ')) if (c) caps.add(c);
    first = false;
    const [sha, name] = main.split(' ');
    if (!sha || !name || !/^[0-9a-f]{40}$/.test(sha)) continue;
    if (name === 'capabilities^{}') continue;
    refs.set(name, sha);
  }
  return { refs, capabilities: caps };
}

export interface ReportStatus {
  readonly unpack: string;
  /** ref → `ok` ou o motivo do `ng`. */
  readonly refs: ReadonlyMap<string, string>;
  /** Mensagens da banda 2 (progresso) e 3 (erro fatal) do servidor. */
  readonly messages: readonly string[];
  readonly fatal: string | null;
}

/** Resposta do `git-receive-pack` (com ou sem `side-band-64k`). */
export function parseReportStatus(data: Uint8Array, sideBand: boolean): ReportStatus {
  let inner: Buffer;
  const messages: string[] = [];
  let fatal: string | null = null;
  if (sideBand) {
    const parts: Buffer[] = [];
    for (const l of readPktLines(data)) {
      if (l === null || l.length === 0) continue;
      const band = l[0];
      const payload = l.subarray(1);
      if (band === 1) parts.push(payload);
      else if (band === 2) messages.push(payload.toString('utf8'));
      else if (band === 3) fatal = payload.toString('utf8').trim();
    }
    inner = Buffer.concat(parts);
  } else inner = Buffer.from(data);
  let unpack = '';
  const refs = new Map<string, string>();
  for (const l of inner.length ? readPktLines(inner) : []) {
    if (l === null) continue;
    const s = l.toString('utf8').replace(/\n$/, '');
    if (s.startsWith('unpack ')) unpack = s.slice(7);
    else if (s.startsWith('ok ')) refs.set(s.slice(3), 'ok');
    else if (s.startsWith('ng ')) {
      const rest = s.slice(3);
      const sp = rest.indexOf(' ');
      refs.set(sp >= 0 ? rest.slice(0, sp) : rest, sp >= 0 ? rest.slice(sp + 1) : 'recusado');
    }
  }
  return { unpack, refs, messages, fatal };
}
