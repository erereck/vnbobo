/**
 * Ed25519 pelo `node:crypto` (sem dependência — PLANO_F7 regra 8): par de chaves, assinatura e conferência
 * dos BYTES EXATOS do manifesto. A chave pública viaja como o `x` do JWK (base64url dos 32 bytes); a privada,
 * só em PKCS#8 CIFRADO com senha (`aes-256-cbc`), criada por quem publica (`launcher/release.ts --init-key`) e
 * guardada fora do repositório. Nenhum agente cria ou lê a chave de verdade: os testes usam um par EFÊMERO
 * (`launcher/testing/keys.ts`).
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto';
import { UpdateError } from './errors.ts';

/** Base64url de 32 bytes (43 caracteres, sem `=`). */
export const PUBLIC_X_RE = /^[A-Za-z0-9_-]{43}$/;
/** Senha mínima da chave privada. */
export const MIN_PASSPHRASE = 12;

export interface GeneratedKey {
  /** PKCS#8 cifrado com a senha (PEM `ENCRYPTED PRIVATE KEY`). */
  privatePem: string;
  /** Chave pública (`x` do JWK). */
  x: string;
}

export function generateSigningKey(passphrase: string): GeneratedKey {
  if (passphrase.length < MIN_PASSPHRASE)
    throw new UpdateError('key', `A senha da chave precisa de pelo menos ${MIN_PASSPHRASE} caracteres.`);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase },
  });
  return { privatePem: privateKey, x: xOf(createPublicKey(publicKey)) };
}

/** `x` (base64url) de uma chave Ed25519 pública ou privada. */
export function xOf(key: KeyObject): string {
  const pub = key.type === 'private' ? createPublicKey(key) : key;
  const jwk = pub.export({ format: 'jwk' }) as { kty?: string; crv?: string; x?: string };
  if (jwk.kty !== 'OKP' || jwk.crv !== 'Ed25519' || !jwk.x) throw new UpdateError('key', 'A chave não é Ed25519.');
  return jwk.x;
}

export function publicKeyFromX(x: string): KeyObject {
  if (!PUBLIC_X_RE.test(x)) throw new UpdateError('key', 'Chave pública inválida.');
  return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x }, format: 'jwk' });
}

/** Abre a chave privada cifrada (senha errada = erro claro, sem mostrar nada da chave). */
export function loadSigningKey(privatePem: string, passphrase: string): KeyObject {
  if (!/-----BEGIN ENCRYPTED PRIVATE KEY-----/.test(privatePem))
    throw new UpdateError('key', 'O arquivo da chave não está cifrado com senha — recuse usá-lo e crie outro.');
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: privatePem, format: 'pem', passphrase });
  } catch {
    throw new UpdateError('key', 'Senha errada (ou o arquivo da chave está estragado).');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new UpdateError('key', 'A chave não é Ed25519.');
  return key;
}

/** Assinatura Ed25519 dos bytes, em base64 (o conteúdo do `.sig`). */
export function signBytes(bytes: Uint8Array, privateKey: KeyObject): string {
  return sign(null, bytes, privateKey).toString('base64');
}

/** A assinatura (base64, com ou sem espaços/quebra no fim) confere com os bytes e a chave `x`? */
export function verifyBytes(bytes: Uint8Array, signatureText: string, x: string): boolean {
  const text = signatureText.trim();
  if (!/^[A-Za-z0-9+/]{86}==$/.test(text)) return false;
  const sig = Buffer.from(text, 'base64');
  if (sig.length !== 64) return false;
  try {
    return verify(null, bytes, publicKeyFromX(x), sig);
  } catch {
    return false;
  }
}
