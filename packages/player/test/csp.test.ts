/**
 * L04-A (F6) — o player cabe na CSP do site publicado (`script-src 'self'; object-src 'none'; base-uri 'self';
 * worker-src 'self'` — `packages/cli/src/csp.ts`, posta pelo `vnbobo build` no `index.html`):
 * - o `index.html` do player não tem script embutido, atributo `on…=` nem link `javascript:` (o aviso do `file://` da
 *   R1 é HTML + `<style>` estático) e o build consegue pôr a meta ANTES do script do player — desde a L04-B a meta
 *   já mora no FONTE (o "Jogar no Celular" serve o script de recarga como arquivo) e o build não muda nada;
 * - o código do player não monta código em texto (`eval`, `new Function`, `setTimeout("…")`), não cria worker de
 *   `blob:`/`data:` nem usa WebAssembly (a CSP sem `unsafe-eval`/`wasm-unsafe-eval` quebraria).
 * O site de verdade no Edge (0 violação jogando, `eval` bloqueado) é o `cli/test/build-scripts-edge.test.ts`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLAYER_CSP, indexHtmlCspProblems, withPlayerCsp } from '../../cli/src/csp.ts';

const PLAYER = resolve(import.meta.dirname, '..');

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('player × CSP do site (L04-A)', () => {
  it('index.html: sem script embutido, sem on…=, sem javascript:; a meta entra antes do módulo do player', () => {
    const html = readFileSync(join(PLAYER, 'index.html'), 'utf8');
    // L04-B: a meta mora no FONTE do player (o "Jogar no Celular" deixou de embutir o script de recarga): o
    // `withPlayerCsp` do build não muda nada e o fonte já passa na conferência do build
    expect(withPlayerCsp(html)).toBe(html);
    expect(indexHtmlCspProblems(html)).toEqual([]);
    expect(html.indexOf(PLAYER_CSP)).toBeGreaterThan(html.indexOf('<meta charset'));
    const withCsp = withPlayerCsp(html);
    expect(indexHtmlCspProblems(withCsp)).toEqual([]);
    expect(withCsp.indexOf(PLAYER_CSP)).toBeLessThan(withCsp.indexOf('<script'));
    // o único <script> é o módulo do player, por src
    expect([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0])).toEqual([
      '<script type="module" src="./src/main.ts">',
    ]);
  });

  it('src/**: nada que a CSP sem unsafe-eval bloquearia (eval, new Function, setTimeout com texto, worker de blob, wasm)', () => {
    const hits: string[] = [];
    for (const f of sources(join(PLAYER, 'src'))) {
      const code = readFileSync(f, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1');
      const rel = f.slice(PLAYER.length + 1);
      if (/(?<![\w$.])eval\s*\(/.test(code)) hits.push(`${rel}: eval(`);
      if (/(?<![\w$.])(?:new\s+)?Function\s*\(/.test(code)) hits.push(`${rel}: new Function(`);
      if (/(?<![\w$.])set(?:Timeout|Interval)\s*\(\s*["'`]/.test(code)) hits.push(`${rel}: setTimeout("…")`);
      if (/new\s+(?:Shared)?Worker\s*\(/.test(code)) hits.push(`${rel}: new Worker(`);
      if (/\bWebAssembly\./.test(code)) hits.push(`${rel}: WebAssembly`);
    }
    expect(hits).toEqual([]);
  });
});
