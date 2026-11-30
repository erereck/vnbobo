/**
 * Corpo das gravações em LOTE do servidor local (`POST fs/?op=commit` e `?op=prepare`,
 * `dev/project-write.ts`): o editor manda os arquivos de uma gravação num pedido só e o servidor roda
 * as fases do commit em duas fases de `commit.ts` sobre o disco. Puro (sem Node, sem DOM): o cliente
 * codifica, o servidor decodifica.
 *
 * Formato: `[4 bytes: tamanho do cabeçalho][cabeçalho JSON][bytes dos arquivos, na ordem]`; cabeçalho
 * `{ files: [{ path, size, sha256 }], remove: string[], expect?: { <caminho>: <sha256 | null> } }`
 * (`expect` = como o editor viu cada arquivo — a concorrência otimista conferida do lado do servidor).
 */

export interface BatchFile {
  path: string;
  data: Uint8Array;
  sha256: string;
}

export interface CommitBatch {
  files: BatchFile[];
  remove: string[];
  /** SHA-256 que o editor espera no disco (`null` = arquivo que não deve existir). */
  expect?: Record<string, string | null>;
}

/** Os 4 bytes do tamanho + o cabeçalho JSON. */
function commitHead(
  files: readonly BatchFile[],
  remove: readonly string[],
  expect?: Readonly<Record<string, string | null>> | null,
): Uint8Array {
  const header = new TextEncoder().encode(
    JSON.stringify({
      files: files.map((f) => ({ path: f.path, size: f.data.byteLength, sha256: f.sha256 })),
      remove,
      ...(expect ? { expect } : {}),
    }),
  );
  const out = new Uint8Array(4 + header.byteLength);
  new DataView(out.buffer).setUint32(0, header.byteLength);
  out.set(header, 4);
  return out;
}

export function encodeCommitBody(
  files: readonly BatchFile[],
  remove: readonly string[],
  expect?: Readonly<Record<string, string | null>> | null,
): Uint8Array {
  const head = commitHead(files, remove, expect);
  const out = new Uint8Array(head.byteLength + files.reduce((n, f) => n + f.data.byteLength, 0));
  out.set(head, 0);
  let at = head.byteLength;
  for (const f of files) {
    out.set(f.data, at);
    at += f.data.byteLength;
  }
  return out;
}

/**
 * O MESMO corpo de `encodeCommitBody` como `Blob` (os pedaços sem juntar): é o que o editor manda. Medido
 * no Edge com 4,4 MB: `fetch` com um `Uint8Array` de corpo prende a página ~40 ms (até 95 ms com a
 * máquina disputada) copiando os bytes; com um `Blob`, montar ~3 ms + `fetch` ~1 ms.
 */
export function commitBodyBlob(
  files: readonly BatchFile[],
  remove: readonly string[],
  expect?: Readonly<Record<string, string | null>> | null,
): Blob {
  return new Blob(
    [commitHead(files, remove, expect), ...files.map((f) => f.data)] as ConstructorParameters<typeof Blob>[0],
    {
      type: 'application/octet-stream',
    },
  );
}

export function decodeCommitBody(body: Uint8Array): CommitBatch {
  if (body.byteLength < 4) throw new Error('corpo curto demais');
  const len = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0);
  if (4 + len > body.byteLength) throw new Error('cabeçalho maior que o corpo');
  const header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(4, 4 + len))) as {
    files?: unknown;
    remove?: unknown;
    expect?: unknown;
  };
  if (!Array.isArray(header.files) || !Array.isArray(header.remove)) throw new Error('cabeçalho sem files/remove');
  let at = 4 + len;
  const files = header.files.map((f: { path?: unknown; size?: unknown; sha256?: unknown }) => {
    if (typeof f.path !== 'string' || typeof f.sha256 !== 'string' || typeof f.size !== 'number' || f.size < 0)
      throw new Error('arquivo sem path/size/sha256');
    if (at + f.size > body.byteLength) throw new Error(`${f.path}: corpo menor que o tamanho declarado`);
    const data = body.subarray(at, at + f.size);
    at += f.size;
    return { path: f.path, data, sha256: f.sha256 };
  });
  if (at !== body.byteLength) throw new Error('bytes sobrando no corpo');
  if (header.remove.some((r) => typeof r !== 'string')) throw new Error('remove inválido');
  let expect: Record<string, string | null> | undefined;
  if (header.expect !== undefined) {
    if (!header.expect || typeof header.expect !== 'object' || Array.isArray(header.expect))
      throw new Error('expect inválido');
    expect = {};
    for (const [k, v] of Object.entries(header.expect as Record<string, unknown>)) {
      if (v !== null && typeof v !== 'string') throw new Error('expect inválido');
      expect[k] = v;
    }
  }
  return { files, remove: header.remove as string[], ...(expect ? { expect } : {}) };
}
