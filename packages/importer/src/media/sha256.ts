/**
 * SHA-256 do importador (F7, I1 — F7_DESENHO §11). O `AssetId` é o prefixo do SHA-256 dos bytes ORIGINAIS
 * (`assetIdFromDigestHex`), então as três vias têm de dar o MESMO hash:
 *
 * - `webDigest()` — `crypto.subtle.digest('SHA-256')` (global no Node ≥ 19 e no Worker em contexto seguro:
 *   `localhost`/`127.0.0.1` são), ASSÍNCRONO: usado no ponto de leitura assíncrono (`AssetRegistry.addAsync`);
 * - a entrada Node injeta o `node:crypto` (síncrono e nativo — `import.ts`, `nodeDigest`);
 * - `sha256Hex` — implementação PURA em JS, só RESERVA (sem `crypto.subtle`, ou num passo síncrono do núcleo).
 *
 * Puro (sem Node nem DOM): conferido pelo typecheck de pureza (`test/core-pure/`).
 */

/** Hash SHA-256 em hex minúsculo (64 caracteres). */
export type DigestHex = string;

/**
 * Como o registro de assets calcula o SHA-256. `sync` é obrigatório (os passos de lógica são síncronos);
 * `async`, quando existe, é preferido nos pontos assíncronos (`addAsync`) e na pré-leitura da pasta de dados.
 */
export interface DigestProvider {
  /** SHA-256 síncrono (Node: `node:crypto`; reserva: `sha256Hex`). */
  readonly sync: (bytes: Uint8Array) => DigestHex;
  /** SHA-256 assíncrono (`crypto.subtle`). Ausente = só `sync`. */
  readonly async?: (bytes: Uint8Array) => Promise<DigestHex>;
  /** Para relatório/medida: `node`, `subtle`, `js`. */
  readonly kind: string;
}

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
  0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
  0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
  0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
  0xc67178f2,
]);

/** Comprime blocos de 64 bytes de `b` a partir de `off` (`n` blocos) no estado `h`. */
function blocks(h: Uint32Array, w: Uint32Array, b: Uint8Array, off: number, n: number): void {
  let h0 = h[0] as number;
  let h1 = h[1] as number;
  let h2 = h[2] as number;
  let h3 = h[3] as number;
  let h4 = h[4] as number;
  let h5 = h[5] as number;
  let h6 = h[6] as number;
  let h7 = h[7] as number;
  for (let blk = 0; blk < n; blk++, off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] =
        ((b[j] as number) << 24) | ((b[j + 1] as number) << 16) | ((b[j + 2] as number) << 8) | (b[j + 3] as number);
    }
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15] as number;
      const y = w[i - 2] as number;
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      w[i] = ((w[i - 16] as number) + s0 + (w[i - 7] as number) + s1) | 0;
    }
    let a = h0;
    let bb = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let hh = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + (K[i] as number) + (w[i] as number)) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = bb;
      bb = a;
      a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + bb) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + hh) | 0;
  }
  h[0] = h0;
  h[1] = h1;
  h[2] = h2;
  h[3] = h3;
  h[4] = h4;
  h[5] = h5;
  h[6] = h6;
  h[7] = h7;
}

/** SHA-256 em JS puro (reserva). ~uma ordem de grandeza mais lento que o nativo: só sem `crypto.subtle`. */
export function sha256(bytes: Uint8Array): Uint8Array {
  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const full = Math.floor(bytes.length / 64);
  blocks(h, w, bytes, 0, full);
  // cauda + preenchimento (1 ou 2 blocos)
  const rest = bytes.length - full * 64;
  const tail = new Uint8Array(rest < 56 ? 64 : 128);
  tail.set(bytes.subarray(full * 64));
  tail[rest] = 0x80;
  const bits = bytes.length * 8;
  const hi = Math.floor(bits / 0x100000000);
  const lo = bits >>> 0;
  const end = tail.length;
  tail[end - 8] = hi >>> 24;
  tail[end - 7] = hi >>> 16;
  tail[end - 6] = hi >>> 8;
  tail[end - 5] = hi;
  tail[end - 4] = lo >>> 24;
  tail[end - 3] = lo >>> 16;
  tail[end - 2] = lo >>> 8;
  tail[end - 1] = lo;
  blocks(h, w, tail, 0, end / 64);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const v = h[i] as number;
    out[i * 4] = v >>> 24;
    out[i * 4 + 1] = v >>> 16;
    out[i * 4 + 2] = v >>> 8;
    out[i * 4 + 3] = v;
  }
  return out;
}

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function toHex(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += HEX[b] as string;
  return s;
}

/** SHA-256 em hex pela implementação pura (reserva). */
export function sha256Hex(bytes: Uint8Array): DigestHex {
  return toHex(sha256(bytes));
}

/** Reserva pura (síncrona). */
export const JS_DIGEST: DigestProvider = { sync: sha256Hex, kind: 'js' };

/** `crypto.subtle` sem depender dos tipos do Node nem do DOM (o núcleo é puro). */
interface SubtleLike {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
}

/** O `crypto.subtle` do ambiente, se houver (Node ≥ 19; Worker/página em contexto seguro). */
export function subtleCrypto(): SubtleLike | undefined {
  const c = (globalThis as { crypto?: { subtle?: SubtleLike } }).crypto;
  return c?.subtle && typeof c.subtle.digest === 'function' ? c.subtle : undefined;
}

/**
 * Digest do navegador: `async` pelo `crypto.subtle`, `sync` pela reserva pura. `undefined` sem `crypto.subtle`
 * (contexto inseguro): quem chama usa `JS_DIGEST`.
 */
export function webDigest(): DigestProvider | undefined {
  const subtle = subtleCrypto();
  if (!subtle) return undefined;
  return {
    sync: sha256Hex,
    async: async (bytes) => toHex(new Uint8Array(await subtle.digest('SHA-256', bytes))),
    kind: 'subtle',
  };
}
