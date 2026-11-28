/**
 * Redator (F7_DESENHO §5; PLANO_F7 regra 3): os 2 segredos sintéticos somem em TODAS as formas do canário, os
 * formatos conhecidos somem sem registro, o registro vale para o processo, e o texto comum fica intacto.
 */
import { describe, expect, it } from 'vitest';
import { REDACTED } from '../src/config.ts';
import { createRedactor, MIN_SECRET, redact, registerSecret, secretVariants } from '../src/redact.ts';
import { CANARY_OPAQUE, CANARY_SECRETS, CANARY_TOKEN, canaryForms, findCanary } from '../testing/index.ts';

const b64 = (s: string | Buffer): string => (typeof s === 'string' ? Buffer.from(s) : s).toString('base64');

describe('redator — valores registrados', () => {
  it('troca os 2 segredos sintéticos por [token] em TODAS as formas de canaryForms (dentro de texto qualquer)', () => {
    const r = createRedactor({ isolated: true });
    for (const s of CANARY_SECRETS) r.add(s);
    for (const secret of CANARY_SECRETS) {
      for (const form of canaryForms(secret)) {
        const text = `antes ${form.needle} depois`;
        const out = r.redact(text);
        expect(findCanary(out), `${form.form}:${form.phase ?? ''}`).toEqual([]);
        expect(out).toContain(REDACTED);
      }
    }
  });

  it('base64 do segredo dentro de um fluxo maior, em qualquer alinhamento (0 a 5 bytes antes)', () => {
    const r = createRedactor({ isolated: true });
    r.add(CANARY_OPAQUE);
    for (let before = 0; before < 6; before++) {
      const stream = Buffer.concat([Buffer.alloc(before, 0x41), Buffer.from(CANARY_OPAQUE), Buffer.from('fim')]);
      for (const enc of ['base64', 'base64url'] as const)
        expect(findCanary(r.redact(`x=${stream.toString(enc)};`)), `${enc}/${before}`).toEqual([]);
    }
  });

  it('o cabeçalho Basic montado (x-access-token:<token>) e o -EncodedCommand (UTF-16LE base64)', () => {
    const r = createRedactor({ isolated: true });
    r.add(CANARY_TOKEN);
    const basic = `Basic ${b64(`x-access-token:${CANARY_TOKEN}`)}`;
    expect(findCanary(r.redact(`pedido com ${basic}`))).toEqual([]);
    const enc = b64(Buffer.from(`$s='${CANARY_TOKEN}'`, 'utf16le'));
    expect(findCanary(r.redact(`powershell -EncodedCommand ${enc}`))).toEqual([]);
  });

  it('valores curtos (< MIN_SECRET) são ignorados — trocá-los destruiria o texto', () => {
    const r = createRedactor({ isolated: true });
    r.add('abc');
    r.add('');
    expect(MIN_SECRET).toBe(8);
    expect(r.redact('abc abc abc')).toBe('abc abc abc');
  });

  it('variantes: texto, URL, hex nas duas caixas, UTF-16LE cru e base64 nas 3 fases', () => {
    const v = secretVariants(CANARY_OPAQUE);
    expect(v).toContain(CANARY_OPAQUE);
    expect(v).toContain(Buffer.from(CANARY_OPAQUE).toString('hex'));
    expect(v).toContain(Buffer.from(CANARY_OPAQUE).toString('hex').toUpperCase());
    // toda agulha do canário é uma variante (as repetidas — URL = texto, base64url = base64 — saem uma vez só)
    for (const secret of CANARY_SECRETS) {
      const all = secretVariants(secret);
      for (const n of canaryForms(secret)) expect(all, `${n.form}:${n.phase ?? ''}`).toContain(n.needle);
    }
  });
});

describe('redator — formatos conhecidos (sem registro)', () => {
  const r = createRedactor({ isolated: true });
  const cases: [string, RegExp][] = [
    [`token github_pat_${'A1_'.repeat(20)}fim`, /github_pat_A1/],
    [`ghp_${'Z9'.repeat(15)} e gho_${'Y8'.repeat(15)}`, /gh[po]_[YZ]/],
    ['Authorization: Bearer abc.def.ghi-segredo-qualquer', /abc\.def/],
    ['{"authorization":"Basic eC1hY2Nlc3MtdG9rZW46c2VncmVkbw=="}', /eC1hY2Nlc3M/],
    ['curl -H "Bearer 0123456789abcdefXYZ"', /0123456789abcdef/],
    ['https://x-access-token:segredo123@github.com/o/r.git', /segredo123/],
    ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJlLWZhbHNh', /eyJhbGciOi/],
  ];
  for (const [text, leak] of cases)
    it(`some: ${text.slice(0, 32)}…`, () => {
      const out = r.redact(text);
      expect(out).not.toMatch(leak);
      expect(out).toContain(REDACTED);
    });

  it('texto comum (pt-BR, caminhos, hashes de arquivo) fica intacto', () => {
    const texts = [
      'O token guardado está estragado — conecte de novo.',
      'Enviado: 971 objetos (959 arquivos, 11 pastas, 1 commit), 123406816 bytes.',
      'game/media/3c1f0a9e5b7d2468.5e0c7a91.webp',
      'commit 4244cc0 feat: música em AAC',
    ];
    for (const t of texts) expect(r.redact(t)).toBe(t);
  });
});

describe('redator do PROCESSO', () => {
  it('registerSecret/redact valem para o processo inteiro', () => {
    const secret = `valor-do-processo-${Date.now()}-sintetico`;
    registerSecret(secret);
    expect(redact(`erro em /rota: ${secret}`)).toBe(`erro em /rota: ${REDACTED}`);
  });

  it('um redator de fluxo registra TAMBÉM no do processo (o catch do servidor não sabe quem registrou)', () => {
    const secret = `valor-de-um-fluxo-${Date.now()}-sintetico`;
    createRedactor().add(secret);
    expect(redact(secret)).toBe(REDACTED);
    const isolated = `valor-isolado-${Date.now()}-sintetico`;
    createRedactor({ isolated: true }).add(isolated);
    expect(redact(isolated)).toBe(isolated);
  });
});
