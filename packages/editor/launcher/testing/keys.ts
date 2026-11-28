/**
 * Chaves EFÊMERAS para os testes e roteiros da atualização (nunca a chave de verdade — PLANO_F7 U1): um par ativo
 * (`k1`), um reserva (`k2`) e um de FORA (`k9`, que nenhum pacote embute), criados na memória a cada chamada.
 */
import { generateKeyPairSync, type KeyObject } from 'node:crypto';
import type { TrustedKey } from '../update/manifest.ts';
import type { ReleaseSigner } from '../update/release-core.ts';
import { xOf } from '../update/sign.ts';

export interface EphemeralKeys {
  /** As chaves públicas que os pacotes de teste embutem (`k1` ativa, `k2` reserva). */
  readonly trusted: readonly TrustedKey[];
  readonly active: ReleaseSigner;
  readonly reserve: ReleaseSigner;
  /** Assina com um id que os pacotes conhecem (`k1`), mas com outra chave: assinatura que não confere. */
  readonly impostor: ReleaseSigner;
  /** Chave que nenhum pacote conhece. */
  readonly outsider: ReleaseSigner;
}

function pair(): KeyObject {
  return generateKeyPairSync('ed25519').privateKey;
}

export function ephemeralKeys(): EphemeralKeys {
  const k1 = pair();
  const k2 = pair();
  return {
    trusted: [
      { id: 'k1', role: 'active', x: xOf(k1) },
      { id: 'k2', role: 'reserve', x: xOf(k2) },
    ],
    active: { keyId: 'k1', key: k1 },
    reserve: { keyId: 'k2', key: k2 },
    impostor: { keyId: 'k1', key: pair() },
    outsider: { keyId: 'k9', key: pair() },
  };
}
