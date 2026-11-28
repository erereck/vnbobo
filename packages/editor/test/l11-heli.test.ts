// @vitest-environment node
/**
 * L11 (d) — o HELI COMO SCRIPT no HOSPEDEIRO FALSO com semente fixa (PLANO_F6 L11 (d)): o texto que o Erick cola no
 * Editor de Scripts (`e2e/L11-heli-source.ts`, ≤ 150 linhas) passa pelo MESMO empacotador seguro do site publicado
 * (`bundleScript` da `@vnbobo/cli/site`: via do Vite e via `strip` do pacote portátil), vira `GameModule` pelo
 * `scriptModule` do runtime (o que o player e a prévia usam) e roda no `@vnbobo/modules/testing` (o hospedeiro falso,
 * espelho do do navegador). Entradas GRAVADAS (as do jogador, como ações):
 *
 * - "seguir a faixa do inimigo mais próximo e atirar" VENCE em 100/100 sementes (por tempo, `DURACAO`);
 * - "não atirar" PERDE em 100/100 (um inimigo encosta ou passa);
 * - o mesmo resultado nas duas vias do empacotador e a mesma partida com a mesma semente (determinismo).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '@vnbobo/modules/testing';
import { scriptModule, type GameModule, type ScriptExports } from '@vnbobo/runtime/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HELI_SHAPES, HELI_SOURCE } from '../e2e/L11-heli-source.ts';

const SEEDS = 100;
const STEP = 1 / 60;
let work: string;
const modules: Partial<Record<'vite' | 'strip', GameModule>> = {};
const bundled: Partial<Record<'vite' | 'strip', string>> = {};

beforeAll(async () => {
  work = mkdtempSync(join(tmpdir(), 'vnbobo-l11-heli-'));
  mkdirSync(join(work, 'scripts'), { recursive: true });
  writeFileSync(join(work, 'scripts', 'heli.ts'), HELI_SOURCE);
  const site = await import('@vnbobo/cli/site');
  for (const via of ['vite', 'strip'] as const) {
    const out = await site.bundleScript(work, { id: 'heli', entry: 'scripts/heli.ts' }, join(work, 'out', via), {
      bundler: via,
    });
    bundled[via] = out.file;
    const exports = (await import(pathToFileURL(out.file).href)) as ScriptExports;
    const m = scriptModule('heli', exports, 'Heli');
    if (m) modules[via] = m;
  }
}, 120_000);

afterAll(() => rmSync(work, { recursive: true, force: true }));

const SPECS: FakeObjectSpec[] = HELI_SHAPES.map((s) => ({
  id: `jogo.s5/${s.name}`,
  name: s.name,
  x: s.x,
  y: s.y,
  w: s.w,
  h: s.h,
  ...('text' in s ? { text: s.text } : {}),
}));

type Policy = (host: FakeHost, last: { y: number }) => void;

/** "Seguir a faixa do inimigo mais próximo e atirar": ↑/↓ até a faixa dele (com a nave parada), Fogo alinhado. */
const follow: Policy = (host, last) => {
  const nave = host.state('Heli');
  const ahead = host
    .clones('inimigo')
    .map((c) => host.state(c))
    .filter((e) => e.visible && e.x + e.w >= nave.x)
    .sort((a, b) => a.x - b.x);
  const target = ahead[0];
  const moving = Math.abs(nave.y - last.y) > 0.01;
  last.y = nave.y;
  if (!target) return;
  const dy = target.y + target.h / 2 - (nave.y + nave.h / 2);
  if (Math.abs(dy) < 4) host.tapAction('confirm');
  else if (!moving) host.tapAction(dy < 0 ? 'up' : 'down');
};

/** "Não atirar": o jogador não toca em nada. */
const idle: Policy = () => undefined;

interface Run {
  outcome: string | null;
  time: number;
  logs: readonly string[];
  errors: readonly string[];
}

function play(module: GameModule, seed: string, policy: Policy): Run {
  const host = startFakeModule(module, { objects: SPECS, seed, strict: true });
  const last = { y: host.state('Heli').y };
  while (!host.ended && host.time < 30) {
    policy(host, last);
    host.frame(STEP);
  }
  return { outcome: host.outcome, time: host.time, logs: host.logs, errors: host.errors };
}

describe('L11 (d) — o Heli de script no hospedeiro falso (semente fixa, entradas gravadas)', () => {
  it('o arquivo tem ≤ 150 linhas e as duas vias do empacotador dão um minigame (fábrica)', () => {
    expect(HELI_SOURCE.split('\n').length).toBeLessThanOrEqual(150);
    expect(modules.vite).toBeTruthy();
    expect(modules.strip).toBeTruthy();
  });

  for (const via of ['vite', 'strip'] as const) {
    it(`[${via}] "seguir a faixa do inimigo mais próximo e atirar" VENCE em ${SEEDS}/${SEEDS} sementes`, () => {
      const results = Array.from({ length: SEEDS }, (_, i) => play(modules[via]!, `heli-${i}`, follow));
      const wins = results.filter((r) => r.outcome === 'win');
      const bad = results
        .map((r, i) => ({ seed: i, outcome: r.outcome, t: Math.round(r.time * 10) / 10, last: r.logs.at(-1) }))
        .filter((r) => r.outcome !== 'win');
      expect(bad, JSON.stringify(bad.slice(0, 5))).toEqual([]);
      expect(wins.length).toBe(SEEDS);
      // por TEMPO: os 12 s de `DURACAO` (um quadro de folga)
      for (const r of wins) {
        expect(r.time).toBeGreaterThanOrEqual(12);
        expect(r.time).toBeLessThan(12 + 2 * STEP);
        expect(r.logs.some((l) => l.includes('venceu por tempo'))).toBe(true);
        expect(r.errors).toEqual([]);
      }
    });

    it(`[${via}] "não atirar" PERDE em ${SEEDS}/${SEEDS} sementes (um inimigo encosta ou passa)`, () => {
      const results = Array.from({ length: SEEDS }, (_, i) => play(modules[via]!, `heli-${i}`, idle));
      const losses = results.filter((r) => r.outcome === 'lose');
      expect(losses.length).toBe(SEEDS);
      for (const r of losses) {
        expect(r.time).toBeLessThan(12);
        expect(r.logs.some((l) => /um inimigo (passou|bateu no Heli)/.test(l))).toBe(true);
      }
      // os dois motivos aparecem (o inimigo da faixa do Heli encosta; os das outras passam)
      const passed = losses.filter((r) => r.logs.some((l) => l.includes('um inimigo passou'))).length;
      expect(passed).toBeGreaterThan(0);
    });
  }

  it('mesma semente = mesma partida (determinismo) e as duas vias concordam', () => {
    const a = play(modules.vite!, 'heli-7', follow);
    const b = play(modules.vite!, 'heli-7', follow);
    const c = play(modules.strip!, 'heli-7', follow);
    expect(b).toEqual(a);
    expect(c.outcome).toBe(a.outcome);
    expect(c.time).toBe(a.time);
  });
});
