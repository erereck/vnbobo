// @vitest-environment node
/**
 * Ferramentas de imagem (M1) **sem rede** (PLANO_F7 regra 2): nada em `src/image-tools/**` nem em
 * `src/doc/commands/image-tools.ts` importa `node:http(s)`/`net`/`tls`/`http2`/`dgram`/`undici` nem cita endereço
 * `http(s)://`; o `fetch` global só aparece em DOIS lugares, e os dois leem a URL que o PRÓPRIO projeto deu (o
 * resolvedor de imagens da fonte: `blob:` dos assets inseridos, a pasta do computador ou o servidor local do editor):
 * `client.ts` (`loadImageBlob`, os bytes da imagem que a janela abre) e `bake-folder.ts` (os bytes originais para
 * assar as cores). Varredura por texto, sem comentários; os casos positivos conferem que a varredura enxerga.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const EDITOR = resolve(import.meta.dirname, '..');
const NET_MODULE =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](?:node:)?(?:http|https|net|tls|http2|dgram|undici)['"]/;
const FETCH_CALL = /(?<![\w.$'"`])fetch(?![\w$'"`])|globalThis\.fetch\b/;
const URL_LITERAL = /['"`]https?:\/\//;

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
/** Texto sem comentários e sem `typeof fetch` (tipo não é rede). */
const code = (text: string): string =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(/typeof\s+fetch\b/g, '');

describe('M1 — ferramentas de imagem sem rede', () => {
  it('controle: a varredura pega cada forma proibida e ignora as permitidas', () => {
    for (const s of ["import http from 'node:http';", "await import('undici')", 'await fetch(u)', 'globalThis.fetch'])
      expect(NET_MODULE.test(code(s)) || FETCH_CALL.test(code(s)), s).toBe(true);
    for (const s of ['x.fetch(y)', 'f?: typeof fetch', '// fetch(u)', "'fetch'"])
      expect(NET_MODULE.test(code(s)) || FETCH_CALL.test(code(s)), s).toBe(false);
    expect(URL_LITERAL.test("const u = 'https://exemplo.invalid/';")).toBe(true);
  });

  it('nenhum módulo de rede nem endereço; fetch só em client.ts e bake-folder.ts (a URL do próprio projeto)', () => {
    const scanned = [
      ...files(join(EDITOR, 'src', 'image-tools')),
      join(EDITOR, 'src', 'doc', 'commands', 'image-tools.ts'),
    ];
    expect(scanned.length).toBeGreaterThanOrEqual(20);
    const text = new Map(scanned.map((f) => [rel(f), code(readFileSync(f, 'utf8'))]));
    expect([...text].filter(([, c]) => NET_MODULE.test(c) || URL_LITERAL.test(c)).map(([f]) => f)).toEqual([]);
    const callers = [...text].filter(([, c]) => FETCH_CALL.test(c)).map(([f]) => f);
    expect(callers.sort()).toEqual(['src/image-tools/bake-folder.ts', 'src/image-tools/client.ts']);
    // e os dois só buscam a URL recebida (do resolvedor da fonte), nunca um endereço montado aqui
    for (const f of callers) {
      const calls = (text.get(f) as string).match(/(?<![\w.$])fetch\(([^)]*)\)/g) ?? [];
      expect(calls.length, f).toBeGreaterThan(0);
      for (const c of calls) expect(c, f).toBe('fetch(url)');
    }
  });
});
