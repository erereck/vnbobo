/**
 * Leitura de objetos do git para as hospedagens FALSAS e para os testes: desempacotar um pack v2 (sem deltas — o
 * VNbobo não manda), conferir o SHA-1 do fim, ler árvores e commits. D1 (17/10/2026).
 */
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { gitObjectSha, readPktLines, type GitObjectType } from '../src/git.ts';

export interface GitObject {
  readonly type: GitObjectType;
  readonly data: Buffer;
  readonly sha: string;
}

const TYPES: Readonly<Record<number, GitObjectType>> = { 1: 'commit', 2: 'tree', 3: 'blob' };

/** Desempacota um pack v2 (lança em formato quebrado, delta ou SHA-1 errado). */
export function parsePack(pack: Uint8Array): GitObject[] {
  const b = Buffer.from(pack.buffer, pack.byteOffset, pack.byteLength);
  if (b.length < 32 || b.toString('latin1', 0, 4) !== 'PACK') throw new Error('pack sem assinatura');
  if (b.readUInt32BE(4) !== 2) throw new Error('pack com versão diferente de 2');
  const count = b.readUInt32BE(8);
  const trailer = b.subarray(b.length - 20);
  if (
    !createHash('sha1')
      .update(b.subarray(0, b.length - 20))
      .digest()
      .equals(trailer)
  )
    throw new Error('SHA-1 do pack não confere');
  const out: GitObject[] = [];
  let off = 12;
  for (let i = 0; i < count; i++) {
    let c = b[off++] ?? 0;
    const code = (c >> 4) & 7;
    let size = c & 0x0f;
    let shift = 4;
    while (c & 0x80) {
      c = b[off++] ?? 0;
      size += (c & 0x7f) * 2 ** shift;
      shift += 7;
    }
    const type = TYPES[code];
    if (!type) throw new Error(`objeto de tipo ${code} (delta?) não suportado pela falsa`);
    const r = inflateSync(b.subarray(off, b.length - 20), { info: true }) as unknown as {
      buffer: Buffer;
      engine: { bytesWritten: number };
    };
    if (r.buffer.length !== size) throw new Error('tamanho do objeto não confere');
    off += r.engine.bytesWritten;
    out.push({ type, data: r.buffer, sha: gitObjectSha(type, r.buffer) });
  }
  if (off !== b.length - 20) throw new Error('sobra no pack');
  return out;
}

export interface TreeEntry {
  readonly mode: string;
  readonly name: string;
  readonly sha: string;
}

export function parseTree(body: Uint8Array): TreeEntry[] {
  const b = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const out: TreeEntry[] = [];
  let i = 0;
  while (i < b.length) {
    const sp = b.indexOf(0x20, i);
    const nul = b.indexOf(0, sp);
    out.push({
      mode: b.toString('latin1', i, sp),
      name: b.toString('utf8', sp + 1, nul),
      sha: b.subarray(nul + 1, nul + 21).toString('hex'),
    });
    i = nul + 21;
  }
  return out;
}

export interface CommitInfo {
  readonly tree: string;
  readonly parents: readonly string[];
  readonly message: string;
  readonly author: string;
}

export function parseCommit(body: Uint8Array): CommitInfo {
  const s = Buffer.from(body).toString('utf8');
  const blank = s.indexOf('\n\n');
  const head = s.slice(0, blank).split('\n');
  return {
    tree: head.find((l) => l.startsWith('tree '))?.slice(5) ?? '',
    parents: head.filter((l) => l.startsWith('parent ')).map((l) => l.slice(7)),
    author: head.find((l) => l.startsWith('author '))?.slice(7) ?? '',
    message: s.slice(blank + 2),
  };
}

export interface ReceiveCommand {
  readonly old: string;
  readonly new: string;
  readonly ref: string;
}

/** Comandos e pack de um pedido `git-receive-pack`. */
export function parseReceiveRequest(body: Uint8Array): {
  commands: ReceiveCommand[];
  capabilities: string[];
  pack: Buffer;
} {
  const b = Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  const commands: ReceiveCommand[] = [];
  let capabilities: string[] = [];
  let i = 0;
  while (i + 4 <= b.length) {
    const len = Number.parseInt(b.toString('latin1', i, i + 4), 16);
    if (len === 0) {
      i += 4;
      break;
    }
    const line = b.toString('utf8', i + 4, i + len).replace(/\n$/, '');
    const nul = line.indexOf('\0');
    const main = nul >= 0 ? line.slice(0, nul) : line;
    if (nul >= 0)
      capabilities = line
        .slice(nul + 1)
        .split(' ')
        .filter(Boolean);
    const [o, n, ref] = main.split(' ');
    commands.push({ old: o ?? '', new: n ?? '', ref: ref ?? '' });
    i += len;
  }
  return { commands, capabilities, pack: b.subarray(i) };
}

export { readPktLines };
