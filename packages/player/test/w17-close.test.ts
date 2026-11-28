/**
 * W17 — fechamento (arquiteto de plantão), pedido 1 do grupo player (J03): a regra do service worker no
 * `vite.config.ts` (configs do arquiteto). Os pedaços das seções com o hash do conteúdo no nome são IMUTÁVEIS e saem
 * do cache SEM ir à rede (CacheFirst, ANTES da NetworkFirst de dados, com o MESMO padrão do contorno da página
 * `HASHED_CHUNK_RE`); a NetworkFirst ganha prazo (`networkTimeoutSeconds`). Os dois no cache de DADOS, o que o
 * "Baixar capítulo" enche. O comportamento no Edge com o SW de verdade fica no `e2e-w17.test.ts` (rodado no portão).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HASHED_CHUNK_RE } from '../src/netcache.ts';
import { DATA_CACHE } from '../src/offline.ts';

const cfg = readFileSync(resolve(import.meta.dirname, '..', 'vite.config.ts'), 'utf8');
const caching = cfg.slice(cfg.indexOf('runtimeCaching'));

/** As regras do `runtimeCaching`, na ordem (o texto de cada `{ … urlPattern … }` até a próxima). */
function rules(): string[] {
  return caching
    .split(/\n\s*\{\s*\n/)
    .slice(1)
    .filter((r) => r.includes('urlPattern'));
}

describe('W17 J03 — regra do service worker para os pedaços com hash', () => {
  it('CacheFirst no cache de dados, ANTES da NetworkFirst, com o padrão do contorno da página', () => {
    const list = rules();
    const hashed = list.findIndex((r) => r.includes("handler: 'CacheFirst'") && r.includes('game\\/chapters'));
    const data = list.findIndex((r) => r.includes("handler: 'NetworkFirst'"));
    expect(hashed).toBeGreaterThanOrEqual(0);
    expect(data).toBeGreaterThan(hashed);
    expect(list[hashed]).toContain(`cacheName: '${DATA_CACHE}'`);
    // o mesmo padrão (texto) do `HASHED_CHUNK_RE` de `src/netcache.ts`
    expect(list[hashed]).toContain(`/${HASHED_CHUNK_RE.source}/.test(url.pathname)`);
  });

  it('o padrão pega só os pedaços com hash (os de nome fixo e o project/build seguem na NetworkFirst)', () => {
    expect(HASHED_CHUNK_RE.test('/jogo/game/chapters/ep1/main.0.1a2b3c4d.json')).toBe(true);
    expect(HASHED_CHUNK_RE.test('/game/chapters/ep1/parte-2.12.00ff00ff.json')).toBe(true);
    expect(HASHED_CHUNK_RE.test('/game/chapters/ep1/main.0.json')).toBe(false);
    expect(HASHED_CHUNK_RE.test('/game/project.json')).toBe(false);
    expect(HASHED_CHUNK_RE.test('/game/build.json')).toBe(false);
    expect(HASHED_CHUNK_RE.test('/game/chapters/ep1/main.0.1A2B3C4D.json')).toBe(false);
  });

  it('a NetworkFirst de dados (json/css/scripts) tem prazo de rede', () => {
    const data = rules().find((r) => r.includes("handler: 'NetworkFirst'")) ?? '';
    expect(data).toContain(`cacheName: '${DATA_CACHE}'`);
    expect(data).toMatch(/networkTimeoutSeconds:\s*5\b/);
  });
});
