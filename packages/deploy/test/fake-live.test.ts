/**
 * Site FALSO "no ar" (`testing/fake-live.ts`) com o `Content-Type` pela extensão (pedido 4 da D2, W15): sem ele o
 * navegador recusava o módulo do player e o site "no ar" falso não abria num navegador (o roteiro da D2 servia a
 * árvore por outro servidor). Aqui, de uma PASTA: o tipo de cada arquivo do kit e do jogo, 404 fora da pasta.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { fakeLiveSite } from '../testing/index.ts';
import { siteContentType } from '../testing/http.ts';

const dir = mkdtempSync(join(tmpdir(), 'vnbobo-fake-live-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('site falso "no ar": Content-Type pela extensão', () => {
  it('index.html, módulo do player, JSON do jogo, imagem e áudio com o tipo certo; desconhecido = octet-stream', async () => {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    mkdirSync(join(dir, 'game'), { recursive: true });
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>');
    writeFileSync(join(dir, 'assets', 'player.js'), 'export {};');
    writeFileSync(join(dir, 'game', 'build.json'), '{}');
    writeFileSync(join(dir, 'game', 'a.webp'), 'x');
    writeFileSync(join(dir, 'game', 'm.m4a'), 'x');
    writeFileSync(join(dir, 'game', 'dado.xyz'), 'x');
    const live = await fakeLiveSite({ from: { dir } });
    try {
      const type = async (p: string): Promise<string | null> => {
        const r = await fetch(`${live.url}/${p}`);
        await r.arrayBuffer();
        return r.status === 200 ? r.headers.get('content-type') : `HTTP ${r.status}`;
      };
      expect(await type('')).toBe('text/html; charset=utf-8');
      expect(await type('assets/player.js')).toBe('text/javascript; charset=utf-8');
      expect(await type('game/build.json')).toBe('application/json; charset=utf-8');
      expect(await type('game/a.webp')).toBe('image/webp');
      expect(await type('game/m.m4a')).toBe('audio/mp4');
      expect(await type('game/dado.xyz')).toBe('application/octet-stream');
      expect(await type('..%2Ffora.txt')).toBe('HTTP 404');
    } finally {
      await live.close();
    }
    expect(siteContentType('sw.js')).toMatch(/^text\/javascript/);
    expect(siteContentType('fonts/x.WOFF2')).toBe('font/woff2');
  });
});
