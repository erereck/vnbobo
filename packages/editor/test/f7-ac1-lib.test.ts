// @vitest-environment node
/**
 * AC1 (F7) — os ajudantes dos roteiros de aceitação (`e2e/F7-AC1-lib.ts`) que sustentam conclusões do placar:
 *
 * - `spyChildren`: o canário dos PROCESSOS FILHOS só vale se o espião enxerga o `spawn` importado ANTES dele (o servidor
 *   do editor já carregou os módulos quando o roteiro liga o espião): argv, ambiente, stdout, stderr e os bytes da
 *   entrada (`write` e `end`); depois de `restore()`, nada mais é registrado;
 * - `unzipTo`: recusa entrada que sairia da pasta (zip-slip) e extrai o resto;
 * - `probeGuards`: os 3 jeitos "de fora" × os 4 métodos de escrita, com os cabeçalhos certos;
 * - `itchHost`: a página "do itch" com o `<iframe sandbox>` do jogo (outra origem).
 *
 * Dados sintéticos; nada de rede além do loopback.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { ITCH_SANDBOX, itchHost, probeGuards, spyChildren, unzipTo, zipEntries } from '../e2e/F7-AC1-lib.ts';

const work = mkdtempSync(join(tmpdir(), 'vnbobo-ac1-lib-'));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const runChild = (input: string, env: Record<string, string>): Promise<number | null> =>
  new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        '-e',
        'let s="";process.stdin.on("data",(d)=>s+=d);process.stdin.on("end",()=>{process.stdout.write("saida:"+s.length);process.stderr.write("erro-sintetico")})',
      ],
      { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] },
    );
    child.stdout.on('data', () => undefined);
    child.stderr.on('data', () => undefined);
    child.stdin.write('ab');
    child.stdin.end(input);
    child.on('close', (code) => done(code));
  });

describe('spyChildren (o canário dos processos filhos)', () => {
  it('registra argv, ambiente, stdout, stderr e a entrada do `spawn` importado ANTES do espião; restore() desliga', async () => {
    const spy = spyChildren();
    try {
      const code = await runChild('cde', { VNBOBO_AC1_TESTE: 'valor-sintetico' });
      expect(code).toBe(0);
      expect(spy.children).toHaveLength(1);
      const c = spy.children[0];
      expect(c?.api).toBe('spawn');
      expect(c?.argv[0]).toBe(process.execPath);
      expect(c?.argv[1]).toBe('-e');
      expect(c?.env['VNBOBO_AC1_TESTE']).toBe('valor-sintetico');
      expect(c?.stdout).toBe('saida:5');
      expect(c?.stderr).toBe('erro-sintetico');
      expect(c?.stdinBytes).toBe(5); // 'ab' pelo write + 'cde' pelo end
    } finally {
      spy.restore();
    }
    await runChild('x', {});
    expect(spy.children).toHaveLength(1);
  });
});

describe('unzipTo / zipEntries', () => {
  it('extrai as entradas e recusa caminho que sai da pasta', () => {
    const ok = join(work, 'ok.zip');
    writeFileSync(ok, zipSync({ 'index.html': strToU8('<!doctype html>'), 'game/a.json': strToU8('{}') }));
    expect(zipEntries(ok).sort()).toEqual(['game/a.json', 'index.html']);
    expect(unzipTo(ok, join(work, 'ok'))).toBe(2);
    expect(readFileSync(join(work, 'ok', 'game', 'a.json'), 'utf8')).toBe('{}');
    const evil = join(work, 'evil.zip');
    writeFileSync(evil, zipSync({ '../fora.txt': strToU8('x') }));
    expect(() => unzipTo(evil, join(work, 'evil'))).toThrow(/fora da pasta/);
  });
});

describe('probeGuards', () => {
  it('manda os 3 jeitos "de fora" × POST/PUT/DELETE/PATCH com os cabeçalhos de cada um', async () => {
    const seen: { method: string; headers: IncomingMessage['headers'] }[] = [];
    const server = createServer((req, res) => {
      seen.push({ method: req.method ?? '', headers: req.headers });
      req.resume();
      req.on('end', () => res.writeHead(403).end());
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', () => ok()));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
      const r = await probeGuards(base, ['/__vnbobo/deploy/commit']);
      expect(r).toHaveLength(12);
      expect(r.every((p) => p.status === 403)).toBe(true);
      expect(new Set(seen.map((s) => s.method))).toEqual(new Set(['POST', 'PUT', 'DELETE', 'PATCH']));
      expect(seen.filter((s) => s.headers['x-vnbobo-editor'] === undefined)).toHaveLength(4);
      expect(seen.filter((s) => s.headers['origin'] === 'https://site-de-fora.example')).toHaveLength(4);
      expect(seen.filter((s) => s.headers['sec-fetch-site'] === 'cross-site')).toHaveLength(4);
    } finally {
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  });
});

describe('itchHost', () => {
  it('serve a página com o jogo num <iframe sandbox> de outra origem; favicon sem erro', async () => {
    const host = await itchHost('http://127.0.0.1:9/index.html');
    try {
      expect(new URL(host.url).hostname).toBe('localhost');
      const html = await (await fetch(host.url)).text();
      expect(html).toContain('src="http://127.0.0.1:9/index.html"');
      expect(html).toContain(`sandbox="${ITCH_SANDBOX}"`);
      expect(ITCH_SANDBOX).toMatch(/allow-scripts/);
      expect(ITCH_SANDBOX).toMatch(/allow-same-origin/);
      expect((await fetch(new URL('/favicon.ico', host.url))).status).toBe(204);
      expect((await fetch(new URL('/outra', host.url))).status).toBe(404);
    } finally {
      await host.close();
    }
  });
});
