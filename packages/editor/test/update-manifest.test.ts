// @vitest-environment node
/**
 * Manifesto da atualização (F7, U1 — docs/F7_DESENHO.md §12): Ed25519 dos bytes exatos, chaves embutidas (ativa +
 * reserva), revogação SÓ pela reserva, formato estrito, versões. Tudo com chaves EFÊMERAS.
 */
import { describe, expect, it } from 'vitest';
import { UPDATE_FORMAT, type PartName } from '../launcher/update/config.ts';
import { UpdateError } from '../launcher/update/errors.ts';
import {
  assessManifest,
  isAllowedUrl,
  serializeManifest,
  validateAppConfig,
  validateManifest,
  verifyManifest,
  type UpdateManifest,
} from '../launcher/update/manifest.ts';
import { generateSigningKey, loadSigningKey, signBytes, verifyBytes, xOf } from '../launcher/update/sign.ts';
import { compareVersions, isVersion, shortVersion } from '../launcher/update/version.ts';
import { ephemeralKeys } from '../launcher/testing/keys.ts';

const PROD = { allowLoopback: false };
const TEST = { allowLoopback: true };
const sha = (c: string): string => c.repeat(64);

function manifest(over: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    format: UPDATE_FORMAT,
    keyId: 'k1',
    version: '0.9.0',
    minFrom: '0.7.0',
    date: '2026-11-02',
    notes: ['Publicar com 1 clique', 'Importar do PowerPoint'],
    mirrors: ['https://exemplo.invalid/vnbobo/0.9.0/', 'https://reserva.invalid/vnbobo/0.9.0/'],
    parts: {
      app: { file: 'app-0.9.0.zip', bytes: 1_310_720, sha256: sha('a') },
      fonts: { file: 'fonts-sharp-aaaaaaaaaaaa.zip', bytes: 16_700_000, sha256: sha('b') },
      node: { file: 'node-bbbbbbbbbbbb.zip', bytes: 39_500_000, sha256: sha('c') },
    } as Record<PartName, { file: string; bytes: number; sha256: string }>,
    revoke: [],
    ...over,
  };
}

const keys = ephemeralKeys();
const signed = (m: UpdateManifest, signer = keys.active) => {
  const bytes = serializeManifest({ ...m, keyId: signer.keyId });
  return { bytes, sig: signBytes(bytes, signer.key) };
};
const expectCode = (fn: () => unknown, code: string): void => {
  let err: unknown = null;
  try {
    fn();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(UpdateError);
  expect((err as UpdateError).code).toBe(code);
  // toda recusa diz que nada mudou, e não ecoa o conteúdo
  expect((err as UpdateError).message).toMatch(/Nada foi mudado no VNbobo\./);
};

describe('versões', () => {
  it('só três números; comparação numérica; "0.9" na interface', () => {
    expect(isVersion('0.9.0')).toBe(true);
    for (const bad of ['0.9', '0.9.0-beta', '01.2.3', 'v0.9.0', '0.9.0 ', '1.2.3&calc', '../1.2.3'])
      expect(isVersion(bad)).toBe(false);
    expect(compareVersions('0.10.0', '0.9.0')).toBeGreaterThan(0);
    expect(compareVersions('0.9.0', '0.9.0')).toBe(0);
    expect(compareVersions('0.8.9', '0.9.0')).toBeLessThan(0);
    expect(shortVersion('0.9.0')).toBe('0.9');
    expect(shortVersion('0.9.1')).toBe('0.9.1');
  });
});

describe('Ed25519', () => {
  it('par com senha: PKCS#8 CIFRADO; senha errada recusada; assinatura confere só com os bytes exatos', () => {
    const g = generateSigningKey('uma senha bem longa');
    expect(g.privatePem).toMatch(/-----BEGIN ENCRYPTED PRIVATE KEY-----/);
    expect(g.privatePem).not.toMatch(/-----BEGIN PRIVATE KEY-----/);
    expect(() => loadSigningKey(g.privatePem, 'senha errada errada')).toThrow(/Senha errada/);
    expect(() => generateSigningKey('curta')).toThrow(/pelo menos 12/);
    const k = loadSigningKey(g.privatePem, 'uma senha bem longa');
    expect(xOf(k)).toBe(g.x);
    const bytes = new TextEncoder().encode('{"a":1}\n');
    const sig = signBytes(bytes, k);
    expect(verifyBytes(bytes, sig, g.x)).toBe(true);
    expect(verifyBytes(bytes, `${sig}\n`, g.x)).toBe(true);
    const other = new Uint8Array(bytes);
    other[2] = 0x62;
    expect(verifyBytes(other, sig, g.x)).toBe(false);
    expect(
      verifyBytes(
        bytes,
        sig.replace(/^./, (c) => (c === 'A' ? 'B' : 'A')),
        g.x,
      ),
    ).toBe(false);
    expect(verifyBytes(bytes, 'lixo', g.x)).toBe(false);
  });
});

describe('formato', () => {
  it('manifesto válido passa; serialização estável', () => {
    const m = manifest();
    expect(validateManifest(JSON.parse(new TextDecoder().decode(serializeManifest(m))), PROD)).toEqual(m);
    expect(serializeManifest(m)).toEqual(serializeManifest({ ...m }));
  });

  it('recusa campo a campo (sem ecoar o valor)', () => {
    const base = JSON.parse(new TextDecoder().decode(serializeManifest(manifest()))) as Record<string, unknown>;
    const cases: [string, unknown][] = [
      ['format', 'novelo-update/2'],
      ['keyId', 'K1 MAIÚSCULA'],
      ['version', '0.9'],
      ['minFrom', 'x'],
      ['date', '02/11/2026'],
      ['notes', ['ok', 7]],
      ['mirrors', []],
      ['mirrors', ['http://exemplo.invalid/']],
      ['mirrors', ['https://exemplo.invalid/sem-barra']],
      ['mirrors', ['https://usuario:senha@exemplo.invalid/']],
      ['parts', { app: base['parts'] }],
      ['revoke', ['K!']],
    ];
    for (const [field, value] of cases) {
      const bad = { ...base, [field]: value };
      let err: unknown = null;
      try {
        validateManifest(bad, PROD);
      } catch (e) {
        err = e;
      }
      expect((err as UpdateError | null)?.code, field).toBe('bad-manifest');
      expect((err as Error).message).not.toContain(String(value).slice(0, 12) || '§');
    }
    const parts = base['parts'] as Record<string, Record<string, unknown>>;
    for (const [k, v] of [
      ['file', '../fora.zip'],
      ['file', 'app.exe'],
      ['bytes', 0],
      ['bytes', 1.5],
      ['bytes', 2 ** 40],
      ['sha256', 'A'.repeat(64)],
    ] as const) {
      const bad = { ...base, parts: { ...parts, app: { ...parts['app'], [k]: v } } };
      expect(() => validateManifest(bad, PROD), `${k}=${String(v)}`).toThrow(UpdateError);
    }
    // mesma parte em dois nomes não
    const dup = { ...base, parts: { ...parts, fonts: { ...parts['fonts'], file: parts['app']?.['file'] } } };
    expect(() => validateManifest(dup, PROD)).toThrow(UpdateError);
  });

  it('endereços: produção só https (sem IP, sem usuário); teste só http://127.0.0.1:<porta>', () => {
    expect(isAllowedUrl('https://github.com/u/vnbobo/releases/latest/download/novelo-update.json', PROD)).toBe(true);
    for (const u of [
      'http://github.com/x',
      'https://1.2.3.4/x',
      'https://[::1]/x',
      'https://u:p@github.com/x',
      'https://github.com/x#f',
      'file:///C:/x',
      'ftp://x/y',
      'javascript:alert(1)',
      'https://git hub.com/',
    ])
      expect(isAllowedUrl(u, PROD), u).toBe(false);
    expect(isAllowedUrl('http://127.0.0.1:5000/canal/novelo-update.json', TEST)).toBe(true);
    for (const u of [
      'https://github.com/x',
      'http://localhost:5000/x',
      'http://127.0.0.2:5000/x',
      'http://127.0.0.1/x',
    ])
      expect(isAllowedUrl(u, TEST), u).toBe(false);
  });

  it('app/update.json: chaves válidas, ids únicos, ativa obrigatória quando há endereço', () => {
    const cfg = {
      format: 'novelo-update-config/1',
      version: '0.8.0',
      manifestUrls: ['https://exemplo.invalid/novelo-update.json'],
      keys: keys.trusted,
    };
    expect(validateAppConfig(cfg, PROD).keys).toHaveLength(2);
    expect(() => validateAppConfig({ ...cfg, keys: [keys.trusted[1]] }, PROD)).toThrow(/sem chave ativa/);
    expect(() => validateAppConfig({ ...cfg, keys: [keys.trusted[0], keys.trusted[0]] }, PROD)).toThrow(/keys/);
    expect(() => validateAppConfig({ ...cfg, keys: [{ id: 'k1', role: 'active', x: 'curta' }] }, PROD)).toThrow();
    expect(validateAppConfig({ ...cfg, manifestUrls: [], keys: [] }, PROD).manifestUrls).toEqual([]);
  });
});

describe('conferência (adulterado, outra chave, revogada, revogação só pela reserva)', () => {
  it('assinatura boa passa', () => {
    const { bytes, sig } = signed(manifest());
    const v = verifyManifest(bytes, sig, keys.trusted, new Set(), PROD);
    expect(v.manifest.version).toBe('0.9.0');
    expect(v.signer.id).toBe('k1');
  });

  it('manifesto adulterado (1 byte) → bad-signature', () => {
    const { bytes, sig } = signed(manifest());
    const t = new TextDecoder().decode(bytes).replace('"0.9.0"', '"9.9.0"');
    expectCode(() => verifyManifest(new TextEncoder().encode(t), sig, keys.trusted, new Set(), PROD), 'bad-signature');
  });

  it('assinatura de OUTRA chave com o mesmo id → bad-signature; chave desconhecida → unknown-key', () => {
    const imp = signed(manifest(), keys.impostor);
    expectCode(() => verifyManifest(imp.bytes, imp.sig, keys.trusted, new Set(), PROD), 'bad-signature');
    const out = signed(manifest(), keys.outsider);
    expectCode(() => verifyManifest(out.bytes, out.sig, keys.trusted, new Set(), PROD), 'unknown-key');
  });

  it('chave revogada → revoked-key (mesmo com a assinatura certa)', () => {
    const { bytes, sig } = signed(manifest());
    expectCode(() => verifyManifest(bytes, sig, keys.trusted, new Set(['k1']), PROD), 'revoked-key');
  });

  it('revoke só num manifesto da RESERVA e nunca dela mesma', () => {
    const byActive = signed(manifest({ revoke: ['k2'] }));
    expectCode(() => verifyManifest(byActive.bytes, byActive.sig, keys.trusted, new Set(), PROD), 'bad-revoke');
    const self = signed(manifest({ revoke: ['k2'] }), keys.reserve);
    expectCode(() => verifyManifest(self.bytes, self.sig, keys.trusted, new Set(), PROD), 'bad-revoke');
    const ok = signed(manifest({ revoke: ['k1'] }), keys.reserve);
    expect(verifyManifest(ok.bytes, ok.sig, keys.trusted, new Set(), PROD).manifest.revoke).toEqual(['k1']);
  });

  it('não é UTF-8/JSON → bad-manifest; mirrors http em produção → bad-manifest (mesmo assinado)', () => {
    expectCode(
      () => verifyManifest(new Uint8Array([0xff, 0xfe, 0x00]), 'x', keys.trusted, new Set(), PROD),
      'bad-manifest',
    );
    const m = signed(manifest({ mirrors: ['http://127.0.0.1:9/'] }));
    expectCode(() => verifyManifest(m.bytes, m.sig, keys.trusted, new Set(), PROD), 'bad-manifest');
    expect(verifyManifest(m.bytes, m.sig, keys.trusted, new Set(), TEST).manifest.mirrors).toEqual([
      'http://127.0.0.1:9/',
    ]);
  });

  it('versão: menor ou igual = not-newer; minFrom maior que a atual = pacote inteiro', () => {
    const m = manifest();
    expect(assessManifest(m, '0.8.0')).toEqual({ kind: 'newer' });
    expect(assessManifest(m, '0.9.0')).toEqual({ kind: 'not-newer' });
    expect(assessManifest(m, '1.0.0')).toEqual({ kind: 'not-newer' });
    expect(assessManifest(m, '0.6.9')).toEqual({ kind: 'needs-full-package', minFrom: '0.7.0' });
  });
});
