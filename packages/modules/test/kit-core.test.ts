/**
 * Kit PURO (dono: arquiteto dos minigames): configuração com padrões e variante `original`, sorteios
 * (uniforme × `RandomInt` do VBA), colisão AABB e relógios por `dt`.
 */
import { describe, expect, it } from 'vitest';
import {
  Cooldown,
  Countdown,
  Interval,
  center,
  centeredAt,
  chance,
  clamp,
  contains,
  hitbox,
  indexContaining,
  inset,
  offstage,
  overlaps,
  pick,
  pickWeighted,
  readConfig,
  roundHalfEven,
  seededRand,
  shuffle,
  uniformInt,
  vbaRandomInt,
} from '../src/index.ts';

type Cfg = {
  speed: number;
  names: { a: string; b: string };
  list: string[];
  original: { speed: number };
};
const DEFAULTS: Cfg = { speed: 150, names: { a: 'A', b: 'B' }, list: ['x'], original: { speed: 300 } };

describe('readConfig', () => {
  it('padrões ← config (só chaves conhecidas, tipo certo, objetos fundidos); os padrões não mudam', () => {
    const r = readConfig({ speed: 200, names: { b: 'Bê' }, list: ['y', 'z'], extra: 1 }, DEFAULTS);
    expect(r.config).toEqual({ speed: 200, names: { a: 'A', b: 'Bê' }, list: ['y', 'z'], original: { speed: 300 } });
    expect(r.variant).toBe('fixed');
    expect(r.warnings).toEqual([]);
    expect(DEFAULTS.speed).toBe(150);
    r.config.list.push('w');
    expect(DEFAULTS.list).toEqual(['x']);
  });

  it('tipo errado mantém o padrão e avisa', () => {
    const r = readConfig({ speed: 'rápido', names: 3 }, DEFAULTS);
    expect(r.config.speed).toBe(150);
    expect(r.config.names).toEqual({ a: 'A', b: 'B' });
    expect(r.warnings.length).toBe(2);
  });

  it('variant original aplica `original` (da config por cima dos padrões do módulo)', () => {
    expect(readConfig({ variant: 'original' }, DEFAULTS).config.speed).toBe(300);
    const r = readConfig({ variant: 'original', original: { speed: 999 } }, DEFAULTS);
    expect(r.variant).toBe('original');
    expect(r.config.speed).toBe(999);
    // módulo sem `original` nos padrões: usa o da config; sem nenhum, avisa
    const noOrig = { speed: 1 };
    expect(readConfig({ variant: 'original', original: { speed: 2 } }, noOrig).config.speed).toBe(2);
    expect(readConfig({ variant: 'original' }, noOrig).warnings.length).toBe(1);
  });
});

// 30 000 sorteios: os fora do intervalo são CONTADOS no laço e conferidos num `expect` só no fim (antes eram 2
// `expect` por sorteio = 60 000 chamadas, 9–15 s com a máquina dividida — pedidos G3.9/G4.5/G6, W5). Tempo-limite
// próprio de 30 s como folga para o portão global (isolados levam < 0,5 s).
describe('sorteios', { timeout: 30_000 }, () => {
  const N = 30_000;
  const histogram = (f: () => number, lo: number, hi: number): number[] => {
    const h = Array.from({ length: hi - lo + 1 }, () => 0);
    const outside: number[] = [];
    for (let i = 0; i < N; i++) {
      const v = f();
      if (!Number.isInteger(v) || v < lo || v > hi) outside.push(v);
      else (h[v - lo] as number)++;
    }
    expect(outside).toEqual([]);
    return h.map((c) => c / N);
  };

  it('uniformInt é uniforme (corrigido) e aceita min > max', () => {
    const r = seededRand('u');
    for (const p of histogram(() => uniformInt(r, 2, 4), 2, 4)) expect(p).toBeCloseTo(1 / 3, 1);
    expect(uniformInt(seededRand(1), 5, 5)).toBe(5);
    const v = uniformInt(seededRand(2), 10, 1);
    expect(v).toBeGreaterThanOrEqual(1);
    expect(v).toBeLessThanOrEqual(10);
    expect(() => uniformInt(seededRand(3), 1.2, 1.8)).toThrow(RangeError);
  });

  it('vbaRandomInt reproduz o viés do RandomInt do VBA: extremos com metade da chance (25/50/25)', () => {
    const r = seededRand('vba');
    const [a, b, c] = histogram(() => vbaRandomInt(r, 0, 2), 0, 2);
    expect(a).toBeCloseTo(0.25, 1);
    expect(b).toBeCloseTo(0.5, 1);
    expect(c).toBeCloseTo(0.25, 1);
    // intervalo invertido do Bird (RandomInt(-20, -394))
    const v = vbaRandomInt(seededRand(9), -20, -394);
    expect(v).toBeLessThanOrEqual(-20);
    expect(v).toBeGreaterThanOrEqual(-394);
    expect(roundHalfEven(2.5)).toBe(2);
    expect(roundHalfEven(3.5)).toBe(4);
    expect(roundHalfEven(-0.5)).toBe(0);
    expect(roundHalfEven(1.49)).toBe(1);
  });

  it('mesma semente = mesma sequência; pick/pickWeighted/shuffle/chance', () => {
    const a = seededRand('s');
    const b = seededRand('s');
    expect(Array.from({ length: 5 }, () => a.float())).toEqual(Array.from({ length: 5 }, () => b.float()));
    const r = seededRand('p');
    // repetidos pesam mais (o deck do inimigo com 4× a mesma carta)
    const deck = ['V', 'V', 'V', 'V', 'R'];
    let v = 0;
    for (let i = 0; i < 5000; i++) if (pick(r, deck) === 'V') v++;
    expect(v / 5000).toBeCloseTo(0.8, 1);
    expect(() => pick(r, [])).toThrow(RangeError);
    let heavy = 0;
    for (let i = 0; i < 5000; i++) if (pickWeighted(r, ['a', 'b'], (x) => (x === 'a' ? 3 : 1)) === 'a') heavy++;
    expect(heavy / 5000).toBeCloseTo(0.75, 1);
    expect(pickWeighted(r, ['a', 'b'], (x) => (x === 'b' ? 1 : 0))).toBe('b');
    expect(() => pickWeighted(r, ['a'], () => 0)).toThrow(RangeError);
    const s = shuffle(r, [1, 2, 3, 4, 5, 6]);
    expect([...s].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    let yes = 0;
    for (let i = 0; i < 5000; i++) if (chance(r, 0.5)) yes++;
    expect(yes / 5000).toBeCloseTo(0.5, 1);
  });
});

describe('colisão AABB', () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  it('overlaps estrito, contains inclusivo', () => {
    expect(overlaps(a, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
    expect(overlaps(a, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
    expect(contains(a, { x: 10, y: 10 })).toBe(true);
    expect(contains(a, { x: 10.01, y: 0 })).toBe(false);
    expect(indexContaining([a, { x: 20, y: 0, w: 5, h: 5 }], { x: 22, y: 1 })).toBe(1);
    expect(indexContaining([a], { x: 50, y: 50 })).toBe(-1);
  });
  it('inset/hitbox/center/centeredAt/offstage/clamp', () => {
    expect(inset(a, 2)).toEqual({ x: 2, y: 2, w: 6, h: 6 });
    expect(inset(a, 20)).toEqual({ x: 5, y: 5, w: 0, h: 0 });
    expect(hitbox({ x: 0, y: 0, w: 100, h: 50 }, 0.5)).toEqual({ x: 25, y: 12.5, w: 50, h: 25 });
    expect(center(a)).toEqual({ x: 5, y: 5 });
    expect(centeredAt({ x: 5, y: 5 }, 4, 2)).toEqual({ x: 3, y: 4, w: 4, h: 2 });
    const stage = { w: 960, h: 540 };
    expect(offstage({ x: 961, y: 0, w: 5, h: 5 }, stage)).toBe(true);
    expect(offstage({ x: 961, y: 0, w: 5, h: 5 }, stage, 0, 'left')).toBe(false);
    expect(offstage({ x: -80, y: 0, w: 54, h: 5 }, stage, 0, 'left')).toBe(true);
    expect(offstage({ x: 100, y: 100, w: 5, h: 5 }, stage)).toBe(false);
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
  });
});

describe('relógios por dt', () => {
  it('Countdown: inteiros para mostrar arredondam para cima; fração; done', () => {
    const c = new Countdown(90);
    expect(c.wholeLeft).toBe(90);
    c.update(0.5);
    expect(c.wholeLeft).toBe(90);
    c.update(0.5);
    expect(c.wholeLeft).toBe(89);
    expect(c.fraction).toBeCloseTo(89 / 90);
    c.update(1000);
    expect(c.done).toBe(true);
    expect(c.left).toBe(0);
    expect(Object.is(c.wholeLeft, 0)).toBe(true); // nunca -0 (pedido G3.3)
    c.reset(5);
    expect(c.wholeLeft).toBe(5);
    expect(new Countdown(0).fraction).toBe(0);
  });
  it('Interval conta disparos (inclusive vários num passo grande) e aceita período variável', () => {
    const i = new Interval(1);
    expect(i.update(0.5)).toBe(0);
    expect(i.update(0.5)).toBe(1);
    expect(i.update(2.5)).toBe(2);
    i.period = 0.5;
    expect(i.update(0.5)).toBe(2);
    expect(new Interval(1, { fireAtStart: true }).update(0)).toBe(1);
    expect(new Interval(0).update(10)).toBe(0);
  });
  it('Cooldown: um uso por vez', () => {
    const c = new Cooldown(0.3);
    expect(c.trigger()).toBe(true);
    expect(c.trigger()).toBe(false);
    c.update(0.2);
    expect(c.ready).toBe(false);
    c.update(0.1);
    expect(c.trigger()).toBe(true);
  });
});
