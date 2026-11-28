/**
 * SHA-256 no navegador (Web Crypto; também existe no Node dos testes). Usado para:
 * - o hash de cada arquivo LIDO e GRAVADO (concorrência otimista: mudou fora → pergunta);
 * - o manifesto da gravação em duas fases (cada `.tmp` conferido antes da troca);
 * - o ID de asset novo (16 hex do SHA-256 dos bytes ORIGINAIS — FORMATO §3).
 */
import { textBytes } from './fs.ts';

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

function toHex(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += HEX[bytes[i] as number];
  return out;
}

/** SHA-256 em hex (64 caracteres) de bytes ou de um texto (UTF-8). */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? textBytes(data) : data;
  // cópia num ArrayBuffer próprio: `digest` não aceita um SharedArrayBuffer nem uma vista parcial
  const buf =
    bytes.buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.slice().buffer;
  return toHex(await crypto.subtle.digest('SHA-256', buf));
}

/** Bytes iguais (comparação por VALOR antes de regravar um arquivo). */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  for (let i = 0; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** `AssetId` de bytes novos (FORMATO §3: os 16 primeiros hex do SHA-256 dos bytes ORIGINAIS). */
export async function assetIdOf(data: Uint8Array): Promise<string> {
  return (await sha256Hex(data)).slice(0, 16);
}
