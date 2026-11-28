/**
 * CANÁRIO (PLANO_F7 regra 3): a infraestrutura de `@vnbobo/deploy/testing` (S0) — o token sintético, as formas em que
 * ele pode vazar e as varreduras — e os testes de fluxo que cada tarefa preenche (os `todo` abaixo).
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CANARY_OPAQUE,
  CANARY_SECRETS,
  CANARY_TOKEN,
  canaryForms,
  findCanary,
  scanChildForCanary,
  scanTreeForCanary,
} from '../testing/index.ts';

const b64 = (s: string | Buffer): string => (typeof s === 'string' ? Buffer.from(s) : s).toString('base64');

describe('canário — o valor sintético', () => {
  it('o token tem o formato fine-grained do GitHub (o redator o pega pelo formato) e é claramente sintético', () => {
    expect(CANARY_TOKEN).toMatch(/^github_pat_[A-Za-z0-9_]{20,}$/);
    expect(CANARY_TOKEN).toContain('VNBOBOCANARIO');
  });

  it('o segredo opaco NÃO casa com nenhum formato conhecido (só o registro no redator o pega)', () => {
    for (const re of [/github_pat_/, /gh[pousr]_/, /Basic\s/, /Bearer\s/, /x-access-token/i])
      expect(CANARY_OPAQUE).not.toMatch(re);
    expect(CANARY_SECRETS).toEqual([CANARY_TOKEN, CANARY_OPAQUE]);
  });

  it('formas: texto, hex (as duas caixas), URL, UTF-16LE e base64 nas 3 fases (comum, URL e de UTF-16LE)', () => {
    const forms = canaryForms(CANARY_TOKEN);
    const kinds = forms.map((f) => (f.phase === undefined ? f.form : `${f.form}:${f.phase}`));
    expect(kinds).toEqual(
      expect.arrayContaining([
        'text',
        'hex',
        'hex-upper',
        'url',
        'utf16le',
        'base64:0',
        'base64:1',
        'base64:2',
        'base64url:0',
        'base64url:1',
        'base64url:2',
        'utf16le-base64:0',
        'utf16le-base64:1',
        'utf16le-base64:2',
      ]),
    );
    for (const f of forms) expect(f.needle.length).toBeGreaterThanOrEqual(16);
  });

  it('segredo curto demais para uma busca sem falso positivo é recusado', () => {
    expect(() => canaryForms('abc')).toThrow(/curto/);
  });
});

describe('canário — achar cada vazamento', () => {
  it('base64 em QUALQUER alinhamento (0 a 5 bytes antes, com e sem resto depois), alfabeto comum e de URL', () => {
    for (let before = 0; before < 6; before++) {
      for (const after of ['', 'x', 'yz', '-fim']) {
        const stream = Buffer.concat([Buffer.alloc(before, 0x41), Buffer.from(CANARY_TOKEN), Buffer.from(after)]);
        expect(findCanary(`dados ${stream.toString('base64')} dados`).map((h) => h.form)).toContain('base64');
        expect(findCanary(stream.toString('base64url')).map((h) => h.form)).toContain('base64url');
      }
    }
  });

  it('cabeçalho Basic do git (`x-access-token:<token>`), hex, URL e o `-EncodedCommand` da PowerShell', () => {
    expect(findCanary(`Authorization: Basic ${b64(`x-access-token:${CANARY_TOKEN}`)}`).length).toBeGreaterThan(0);
    expect(findCanary(Buffer.from(CANARY_OPAQUE).toString('hex').toUpperCase()).map((h) => h.form)).toContain(
      'hex-upper',
    );
    expect(findCanary(`?t=${encodeURIComponent(`${CANARY_OPAQUE}/=+`)}`).map((h) => h.form)).toContain('url');
    const script = `$s = '${CANARY_TOKEN}'; ConvertTo-SecureString $s`;
    expect(findCanary(`-EncodedCommand ${b64(Buffer.from(script, 'utf16le'))}`).map((h) => h.form)).toContain(
      'utf16le-base64',
    );
  });

  it('acha em bytes (arquivo binário, UTF-16LE cru) e diz QUAL segredo', () => {
    const bin = Buffer.concat([Buffer.from([0, 1, 2, 255]), Buffer.from(CANARY_OPAQUE, 'utf16le'), Buffer.from([7])]);
    expect(findCanary(bin)).toEqual([{ secret: 1, form: 'utf16le' }]);
  });

  it('texto limpo (até com outros tokens e o mesmo prefixo) dá 0 ocorrências', () => {
    const clean = [
      'Authorization: Bearer [token]',
      `github_pat_${'Z'.repeat(60)}`,
      b64('x-access-token:outro-valor-qualquer-sem-o-canario'),
      CANARY_TOKEN.slice(0, 12),
    ];
    for (const t of clean) expect(findCanary(t), t).toEqual([]);
  });
});

describe('canário — varreduras de pasta e de processo filho', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-canary-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('scanTreeForCanary acha só os arquivos com vazamento (recursivo, caminhos com /)', () => {
    mkdirSync(join(dir, 'game', 'sub'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), '<html>limpo</html>');
    writeFileSync(join(dir, 'game', 'sub', 'log.txt'), `erro: ${b64(CANARY_TOKEN)}`);
    writeFileSync(join(dir, 'game', 'build.json'), '{"limpo":true}');
    const found = scanTreeForCanary(dir);
    expect(found.map((f) => f.file)).toEqual(['game/sub/log.txt']);
  });

  it('scanChildForCanary olha argv, AMBIENTE, stdout e stderr', () => {
    expect(scanChildForCanary({ argv: ['powershell.exe', '-NoProfile'], env: { PATH: 'C:\\x' } })).toEqual([]);
    const dirty = scanChildForCanary({
      argv: ['node', 'vite', 'build'],
      env: { VNBOBO_GITHUB_TOKEN: CANARY_TOKEN },
      stdout: '',
      stderr: `O termo '${CANARY_OPAQUE}' não é reconhecido`,
    });
    expect(dirty.map((d) => d.where)).toEqual(['env', 'stderr']);
  });
});

describe('canário — fluxos (cada tarefa preenche o seu; regra 3)', () => {
  // D1 (redator, cofre com o script quebrado, GitHub Pages, Cloudflare, Vercel, itch e .zip): `canary-flow.test.ts`
  // (+ `redact.test.ts` e `credentials.test.ts`).
  it.todo('B1 marco 2: vnbobo deploy — argv e ambiente de cada filho; process.env sem a variável depois da leitura');
  it.todo('D2: editor inteiro — IndexedDB, localStorage, DOM, respostas da rota, publish.json, editor.json, logs');
});
