/**
 * W18 (2ª rodada da caça a bugs pelo uso real) — consertos do grupo player no núcleo PURO do runtime (`core/save.ts`).
 * Cada bloco nomeia o achado (`local/.cache/w18/CONFIRM.*.json`, privado). Projeto SINTÉTICO.
 */
import { FormatError } from '@vnbobo/format';
import { deflateSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import {
  RUNTIME_CONFIG,
  decodeSaveCode,
  encodeSaveCode,
  enterSlide,
  newGameState,
  snapshotSave,
} from '../src/core/index.ts';
import { makeIndex, makeProject } from './core-support.ts';

const NOW = new Date('2026-10-23T12:00:00.000Z');

/**
 * W18 (correção final): o que o decodificador CHEGA A INFLAR (bytes entregues pelo `Inflate` do fflate) — a prova de que
 * a recusa para no teto sem alocar o inflado, sem depender do relógio (os tetos de 400 ms quebravam com a máquina
 * ocupada: 677 ms no portão com os outros grupos). O `Inflate` é o de verdade, só contado.
 */
const inflated = vi.hoisted(() => ({ bytes: 0 }));
vi.mock('fflate', async (importOriginal) => {
  const real = await importOriginal<typeof import('fflate')>();
  class CountingInflate extends real.Inflate {
    constructor(cb?: import('fflate').FlateStreamHandler) {
      super((chunk, final) => {
        inflated.bytes += chunk.length;
        cb?.(chunk, final);
      });
    }
  }
  return { ...real, Inflate: CountingInflate };
});

/** Folga do teto: o que UM passo do inflate em passos pode entregar a mais (1 KB comprimido × 1032 do deflate, com sobra). */
const STEP_SLACK = 2 * 1024 * 1024;
/** Só uma rede de segurança contra travar (a medida de verdade é `inflated.bytes`): folgada para a máquina cheia. */
const SANITY_MS = 3000;

/** base64url sem `=` (o alfabeto do código de save). */
function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Um "código" feito de `mb` MB de zeros comprimidos (a bomba de deflate do MAL-02). */
function bomb(mb: number): string {
  return RUNTIME_CONFIG.saveCodePrefix + b64url(deflateSync(new Uint8Array(mb * 1024 * 1024), { level: 9 }));
}

describe('MAL-02 — código de save com teto de tamanho (bomba de deflate)', () => {
  it(
    '68 KB de código que inflariam 50 MB: recusa ANTES de inflar tudo, rápido e sem alocar o inflado',
    { timeout: 60_000 },
    () => {
      const code = bomb(50);
      expect(code.length).toBeGreaterThan(60_000);
      expect(code.length).toBeLessThan(RUNTIME_CONFIG.saveCodeMaxChars);
      inflated.bytes = 0;
      const t0 = performance.now();
      let err: unknown = null;
      try {
        decodeSaveCode(code, 'teste');
      } catch (e) {
        err = e;
      }
      const ms = performance.now() - t0;
      expect(err).toBeInstanceOf(FormatError);
      expect((err as Error).message).toMatch(/grande demais/);
      // antes: inflava os 50 MB de uma vez (`inflateSync`: ≈ 0,5 s e +100 MB no Node; o de 200 MB, 1,6–2,1 s e +400 MB) e
      // só então recusava. Agora o inflate em passos para logo depois do teto
      expect(inflated.bytes).toBeGreaterThan(RUNTIME_CONFIG.saveMaxBytes);
      expect(inflated.bytes).toBeLessThanOrEqual(RUNTIME_CONFIG.saveMaxBytes + STEP_SLACK);
      expect(ms).toBeLessThan(SANITY_MS);
    },
  );

  it('o teto vale também com 200 MB comprimidos (273 KB de código)', { timeout: 60_000 }, () => {
    const code = bomb(200);
    inflated.bytes = 0;
    const t0 = performance.now();
    expect(() => decodeSaveCode(code, 'teste')).toThrow(/grande demais/);
    expect(performance.now() - t0).toBeLessThan(SANITY_MS);
    expect(inflated.bytes).toBeGreaterThan(RUNTIME_CONFIG.saveMaxBytes);
    expect(inflated.bytes).toBeLessThanOrEqual(RUNTIME_CONFIG.saveMaxBytes + STEP_SLACK);
  });

  it('código com mais caracteres que o teto: recusa sem decodificar', () => {
    const code = RUNTIME_CONFIG.saveCodePrefix + 'A'.repeat(RUNTIME_CONFIG.saveCodeMaxChars + 10);
    inflated.bytes = 0;
    expect(() => decodeSaveCode(code, 'teste')).toThrow(/grande demais/);
    expect(inflated.bytes).toBe(0);
  });

  it('o save de verdade continua indo e voltando; código cortado ou vazio = corrompido', () => {
    const project = makeProject();
    const s = newGameState(project, { chapter: 'ep1', seed: 'w18' });
    enterSlide(s, 'ep1.s10', makeIndex(project), 'start');
    const save = snapshotSave(s, project, '1', NOW, 'current');
    const code = encodeSaveCode(save);
    expect(decodeSaveCode(code, save.projectId)).toEqual(JSON.parse(JSON.stringify(save)));
    // espaços/quebras de linha no meio (mensageiros) continuam aceitos
    const spaced = `${code.slice(0, 20)}\n ${code.slice(20)}`;
    expect(decodeSaveCode(spaced, save.projectId).slideId).toBe(save.slideId);
    expect(() => decodeSaveCode(code.slice(0, code.length - 12), save.projectId)).toThrow(FormatError);
    expect(() => decodeSaveCode(RUNTIME_CONFIG.saveCodePrefix, save.projectId)).toThrow(/corrompido/);
  });

  it('um save grande, mas de verdade (2 MB de JSON que comprime mal), passa pelo teto', { timeout: 60_000 }, () => {
    const project = makeProject();
    const s = newGameState(project, { chapter: 'ep1', seed: 'w18' });
    enterSlide(s, 'ep1.s10', makeIndex(project), 'start');
    const save = snapshotSave(s, project, '1', NOW, 'current');
    // uma variável de texto enorme e pouco repetitiva (comprime mal): ~2 MB de JSON
    let big = '';
    for (let i = 0; big.length < 2 * 1024 * 1024; i++) big += `${i.toString(36)}-${(i * 7919).toString(16)};`;
    const huge = { ...save, vars: { ...save.vars, Diario: big } };
    const code = encodeSaveCode(huge);
    expect(code.length).toBeLessThan(RUNTIME_CONFIG.saveCodeMaxChars);
    expect(decodeSaveCode(code, save.projectId).vars['Diario']).toBe(big);
  });
});
