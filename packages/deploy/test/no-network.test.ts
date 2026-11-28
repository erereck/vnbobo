/**
 * Contrato "SEM REDE" (PLANO_F7 regra 2b, F7_DESENHO §5): no caminho de publicação, só `@vnbobo/deploy/src/transport.ts`
 * fala com a rede — nenhum outro módulo importa `node:http(s)`, `node:net`, `node:tls`, `node:http2`, `node:dgram`,
 * `undici`, nem chama o `fetch` global (ou `XMLHttpRequest`/`WebSocket`/`EventSource`). Varredura do código-fonte,
 * sem comentários; `import type` é permitido (tipos não abrem conexão).
 *
 * Esqueleto do S0 (arquiteto da F7, 17/10/2026), já valendo. Alcance: `packages/deploy/src/**` e os módulos de
 * publicação das outras tarefas, conferidos quando passarem a existir (B1: `cli/src/commands/{deploy,export}.ts`; D2:
 * `editor/dev/deploy-route.ts`). O transporte da U1 tem o contrato dele. `testing/**` (hospedagens falsas) fica fora.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const PKG = join(import.meta.dirname, '..');
const ROOT = join(PKG, '..', '..');

/** Os ÚNICOS módulos com rede (relativos à raiz do repositório). */
const NETWORK_MODULES = ['packages/deploy/src/transport.ts'];

/** Outros módulos do caminho de publicação (Node), conferidos quando existirem. */
const FUTURE_PUBLISH_MODULES = [
  'packages/cli/src/commands/deploy.ts',
  'packages/cli/src/commands/export.ts',
  'packages/editor/dev/deploy-route.ts',
];

const NETWORK_SPECIFIERS = /^(node:)?(http|https|net|tls|http2|dgram)$|^undici(\/.*)?$/;

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** Cláusula de import só com tipos (`type X` inteiro ou `{ type A, type B }`). */
function typeOnly(typeKeyword: string | undefined, clause: string): boolean {
  if (typeKeyword) return true;
  const braces = /^\{([\s\S]*)\}$/.exec(clause.trim());
  if (!braces) return false;
  const names = (braces[1] ?? '')
    .split(',')
    .map((n) => n.trim())
    .filter(Boolean);
  return names.length > 0 && names.every((n) => /^type\s/.test(n));
}

/** Usos de rede num código-fonte (com ou sem comentários). */
function findNetworkUse(source: string): string[] {
  const code = stripComments(source);
  const found: string[] = [];
  for (const m of code.matchAll(/\b(import|export)\s+(type\s+)?([^;'"]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    const spec = m[4] ?? '';
    if (NETWORK_SPECIFIERS.test(spec) && !typeOnly(m[2], m[3] ?? '')) found.push(`${m[1]} de '${spec}'`);
  }
  for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g))
    if (NETWORK_SPECIFIERS.test(m[1] ?? '')) found.push(`import de efeito '${m[1]}'`);
  for (const m of code.matchAll(/\b(import|require)\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
    if (NETWORK_SPECIFIERS.test(m[2] ?? '')) found.push(`${m[1]}('${m[2]}')`);
  if (/(?<![\w$.])fetch\s*\(/.test(code)) found.push('fetch global');
  if (/\b(globalThis|window|self|global)\s*\.\s*fetch\b/.test(code)) found.push('fetch global (pelo objeto global)');
  if (/\bnew\s+(XMLHttpRequest|WebSocket|EventSource)\b/.test(code)) found.push('XMLHttpRequest/WebSocket/EventSource');
  return found;
}

function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsFiles(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

const rel = (p: string): string => relative(ROOT, p).split(sep).join('/');

describe('contrato "sem rede" (regra 2b)', () => {
  it('a varredura acha cada forma proibida (controle positivo — a guarda não passa por estar cega)', () => {
    const samples: [string, string][] = [
      ["import http from 'node:http';", "import de 'node:http'"],
      ["import { request } from 'https';", "import de 'https'"],
      ["import {\n  connect,\n  type Socket,\n} from 'node:net';", "import de 'node:net'"],
      ["import * as tls from 'node:tls';", "import de 'node:tls'"],
      ["export { request } from 'node:http2';", "export de 'node:http2'"],
      ["import { fetch as f } from 'undici';", "import de 'undici'"],
      ["import 'node:dgram';", "import de efeito 'node:dgram'"],
      ["const m = await import('node:https');", "import('node:https')"],
      ["const h = require('http');", "require('http')"],
      ['const r = await fetch(url);', 'fetch global'],
      ['await globalThis.fetch(url);', 'fetch global (pelo objeto global)'],
      ['new WebSocket(url);', 'XMLHttpRequest/WebSocket/EventSource'],
    ];
    for (const [code, expected] of samples) expect(findNetworkUse(code), code).toContain(expected);
  });

  it('o que NÃO é rede passa (tipos, `.fetch` de outro objeto, comentários)', () => {
    const ok = [
      "import type { IncomingMessage } from 'node:http';",
      "import { type IncomingMessage, type ServerResponse } from 'node:http';",
      "import { createHash } from 'node:crypto';",
      "const worker = 'export default { fetch: (r, env) => env.ASSETS.fetch(r) }';",
      'await transport.fetch(req);',
      "// import http from 'node:http'; fetch(x)",
      "/* new WebSocket(url) */ const url = 'https://api.github.com/user';",
    ];
    for (const code of ok) expect(findNetworkUse(code), code).toEqual([]);
  });

  it('o transporte existe e é o único módulo de rede do pacote', () => {
    for (const m of NETWORK_MODULES) expect(existsSync(join(ROOT, m)), m).toBe(true);
  });

  it('packages/deploy/src/** (menos o transporte) não usa rede', () => {
    const problems: string[] = [];
    for (const f of tsFiles(join(PKG, 'src'))) {
      if (NETWORK_MODULES.includes(rel(f))) continue;
      for (const use of findNetworkUse(readFileSync(f, 'utf8'))) problems.push(`${rel(f)}: ${use}`);
    }
    expect(problems).toEqual([]);
  });

  it('os módulos de publicação das outras tarefas (quando existirem) não usam rede', () => {
    const problems: string[] = [];
    for (const m of FUTURE_PUBLISH_MODULES) {
      const p = join(ROOT, m);
      if (!existsSync(p)) continue;
      for (const use of findNetworkUse(readFileSync(p, 'utf8'))) problems.push(`${m}: ${use}`);
    }
    expect(problems).toEqual([]);
  });
});
