// @vitest-environment node
/**
 * Contrato "sem rede" da U1 (PLANO_F7 regra 2b): no lado do servidor da atualização, SÓ o transporte
 * (`launcher/update/transport.ts`) importa `node:http(s)`/`net`/`tls`/`http2`/`dgram`/`undici` ou chama o `fetch`
 * global; na página, só o cliente (`src/update/client.ts`) chama `fetch`, e só a rota local (endereço relativo).
 * As hospedagens falsas (`launcher/testing/**`) ficam fora (são servidores). Varredura por texto, com controle
 * positivo de cada forma proibida.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const EDITOR = resolve(import.meta.dirname, '..');
const NET_MODULE =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(?:http|https|net|tls|http2|dgram|undici)['"]/;
const IMPORT_TYPE = /import\s+type\s[^;]*from\s+['"](?:node:)?(?:http|https|net|tls|http2|dgram|undici)['"]/g;
/** Qualquer uso do `fetch` global como valor (chamada, `?? fetch`, `globalThis.fetch`) — `typeof fetch` é tipo. */
const FETCH_CALL = /(?<![\w.$'"`])fetch(?![\w$'"`])|globalThis\.fetch\b/;

function files(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

const rel = (p: string): string => relative(EDITOR, p).split(sep).join('/');
/** Texto sem comentários e sem `import type` (tipo não é rede). */
const code = (p: string): string =>
  readFileSync(p, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(IMPORT_TYPE, '')
    .replace(/typeof\s+fetch\b/g, '');

describe('contrato "sem rede" da atualização', () => {
  it('controle positivo: cada forma proibida é pega', () => {
    for (const s of [
      "import http from 'node:http';",
      "import { request } from 'https';",
      "const n = await import('node:net');",
      "import { connect } from 'node:tls';",
      "import { fetch as f } from 'undici';",
      'await fetch(url)',
      'globalThis.fetch',
      'const f = (fetch)',
      'const f = opts.fetcher ?? fetch;',
    ])
      expect(NET_MODULE.test(s) || FETCH_CALL.test(s), s).toBe(true);
    for (const s of [
      "import type { IncomingMessage } from 'node:http';",
      'const fetcher = opts.fetcher;',
      'x.fetch(y)',
      'f?: typeof fetch',
      "'fetch'",
    ]) {
      const c = s.replace(IMPORT_TYPE, '').replace(/typeof\s+fetch\b/g, '');
      expect(NET_MODULE.test(c) || FETCH_CALL.test(c), s).toBe(false);
    }
  });

  it('servidor: só launcher/update/transport.ts tem rede', () => {
    const scanned = [
      ...files(join(EDITOR, 'launcher', 'update')),
      join(EDITOR, 'launcher', 'updatable.ts'),
      join(EDITOR, 'launcher', 'release.ts'),
      join(EDITOR, 'dev', 'update-route.ts'),
    ];
    const offenders = scanned
      .filter((f) => rel(f) !== 'launcher/update/transport.ts')
      .filter((f) => NET_MODULE.test(code(f)) || FETCH_CALL.test(code(f)))
      .map(rel);
    expect(offenders).toEqual([]);
    expect(scanned.length).toBeGreaterThanOrEqual(14);
    // e o transporte de fato usa o fetch (a varredura enxerga o que deve)
    expect(FETCH_CALL.test(code(join(EDITOR, 'launcher', 'update', 'transport.ts')))).toBe(true);
  });

  it('página: só src/update/client.ts chama fetch, e só a rota local (endereço relativo)', () => {
    const page = files(join(EDITOR, 'src', 'update'));
    const callers = page.filter((f) => FETCH_CALL.test(code(f)) || NET_MODULE.test(code(f))).map(rel);
    expect(callers).toEqual(['src/update/client.ts']);
    for (const f of page) expect(code(f), rel(f)).not.toMatch(/['"`]https?:\/\//);
    expect(readFileSync(join(EDITOR, 'src', 'update', 'protocol.ts'), 'utf8')).toMatch(
      /UPDATE_BASE = `\/__vnbobo\/\$\{UPDATE_ROUTE_PREFIX\}`/,
    );
  });
});
