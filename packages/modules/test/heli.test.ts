/**
 * HELI — testes da G3 (dona deste arquivo): simulação PURA com semente (`sim.ts`) e ligação com os
 * objetos no hospedeiro FALSO, num slide SINTÉTICO com a convenção de nomes do VBA (`Heli`/`Saida`,
 * `Tiro`, `Vó1..5`, `Timerzão`, `Explo`, `5`). Critérios: `docs/PLANO_F2.md` §G3. O bot e os slides
 * reais estão em `heli-bot.test.ts` e `heli-real.test.ts`.
 */
import type { Rect } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { MODULE, HELI_ENEMY_TAG } from '../src/heli/index.ts';
import { HELI_DEFAULTS, type HeliConfig } from '../src/heli/config.ts';
import {
  HeliSim,
  heliRange,
  maxHeliStep,
  pickLane,
  shotSpawn,
  type HeliInput,
  type HeliLayout,
} from '../src/heli/sim.ts';
import { MissingObjectsError, modulesForProject, readConfig, seededRand } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { SYNTH_LANES as LANES, heliSlideObjects as slideObjects, layoutOf } from './heli-support.ts';

const DT = 1 / 60;
const cfgWith = (over: Partial<HeliConfig> = {}): HeliConfig => ({ ...HELI_DEFAULTS, ...over });

/** Geometria sintética no espírito do slide (palco 960 × 540, faixas a ~99 pt) — a mesma do slide sintético. */
const LAYOUT: HeliLayout = {
  stage: { w: 960, h: 540 },
  heli: { w: 180, h: 120 },
  muzzle: { dx: 40, dy: 96 },
  shot: { w: 40, h: 40 },
  lanes: LANES,
};

const idle: HeliInput = { vertical: 0, fire: false };

function run(sim: HeliSim, seconds: number, input: HeliInput = idle): void {
  for (let t = 0; t < seconds - 1e-9 && sim.outcome === 'playing'; t += DT) sim.step(input, DT);
}

describe('heli: simulação pura', () => {
  it('velocidades em pt/s conferidas por deslocamento em 1 s (helicóptero 300, velha 200, tiro −800/+50)', () => {
    const sim = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1 }), seededRand(1), { x: 770, y: 300 });
    run(sim, 1, { vertical: -1, fire: false });
    expect(sim.heli.y).toBeCloseTo(300 - 300, 6);
    run(sim, 0.5, { vertical: 1, fire: false });
    expect(sim.heli.y).toBeCloseTo(150, 6);
    // a 1ª velha nasceu em 1 s, no molde da faixa; meio segundo (± 1 quadro) depois andou ~100 pt
    expect(sim.spawns).toBe(1);
    const e = sim.enemies[0];
    const moved = (e?.box.x ?? 0) - (LANES[(e?.lane ?? 1) - 1] as Rect).x;
    expect(moved).toBeGreaterThan(100 - 200 / 60 - 1e-6);
    expect(moved).toBeLessThan(100 + 2 * (200 / 60) + 1e-6);
    // tiro: nasce na boca − 15 e anda −800/+50 por segundo
    const s = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1e9 }), seededRand(1), { x: 770, y: 200 });
    s.step({ vertical: 0, fire: true }, DT);
    expect(s.shot).toEqual({ x: 770 + 40 - 15, y: 200 + 96 - 15, w: 40, h: 40 });
    run(s, 0.5);
    expect(s.shot?.x).toBeCloseTo(795 - 400, 6);
    expect(s.shot?.y).toBeCloseTo(281 + 25, 6);
  });

  it('limites do VBA: sobe até Top + H/1.2 = 0 (a boca alcança a faixa 1) e desce até a borda de baixo', () => {
    const sim = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1e9 }), seededRand(1), { x: 770, y: 200 });
    const { minY, maxY } = heliRange(LAYOUT, HELI_DEFAULTS);
    expect(minY).toBeCloseTo(-120 / 1.2, 9);
    expect(maxY).toBe(540 - 120);
    run(sim, 3, { vertical: -1, fire: false });
    expect(sim.heli.y).toBeCloseTo(minY, 9);
    run(sim, 4, { vertical: 1, fire: false });
    expect(sim.heli.y).toBe(maxY);
    // a boca alcança o centro da faixa 1 e da faixa 5
    expect(shotSpawn({ x: 770, y: minY }, LAYOUT, HELI_DEFAULTS).y).toBeLessThan(40);
    expect(shotSpawn({ x: 770, y: maxY }, LAYOUT, HELI_DEFAULTS).y + 40).toBeGreaterThan(436 + 80 / 2);
  });

  it('uma velha a cada spawnEveryS (a 1ª em spawnEveryS), no molde da faixa sorteada', () => {
    const sim = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1 }), seededRand(7));
    const born: number[] = [];
    for (let i = 1; i <= 310; i++) {
      const ev = sim.step(idle, DT);
      for (const e of ev.spawned) {
        born.push(i);
        expect(e.box.y).toBe((LANES[e.lane - 1] as Rect).y);
      }
    }
    // 60 quadros = 1 s (com tolerância de 1 quadro do acumulador em ponto flutuante)
    expect(born.length).toBe(5);
    born.forEach((f, k) => expect(Math.abs(f - 60 * (k + 1))).toBeLessThanOrEqual(1));
  });

  it('sorteio da faixa em 10 000: uniforme (20 % ± 1 p.p.) e original = RandomInt do VBA (12,5/25/25/25/12,5 ± 1 p.p.)', () => {
    const count = (choice: string): number[] => {
      const r = seededRand(`lanes-${choice}`);
      const c = [0, 0, 0, 0, 0];
      for (let i = 0; i < 10_000; i++) (c[pickLane(r, choice, 5) - 1] as number)++;
      return c.map((n) => (n / 10_000) * 100);
    };
    for (const p of count('uniform')) expect(Math.abs(p - 20)).toBeLessThanOrEqual(1);
    const orig = count('vbaRound');
    [12.5, 25, 25, 25, 12.5].forEach((want, i) => expect(Math.abs((orig[i] as number) - want)).toBeLessThanOrEqual(1));
    // a variante original pelo config (o interruptor da DECISOES #10) troca SÓ o sorteio
    const r = readConfig({ variant: 'original' }, HELI_DEFAULTS);
    expect(r.variant).toBe('original');
    expect(r.config.laneChoice).toBe('vbaRound');
    expect({ ...r.config, laneChoice: 'uniform' }).toEqual(HELI_DEFAULTS);
  });

  it('um tiro por vez: segurar Fogo atira de novo só quando o anterior sai da tela', () => {
    const sim = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1e9 }), seededRand(1), { x: 770, y: 200 });
    const fired: number[] = [];
    for (let i = 0; i < 180; i++) if (sim.step({ vertical: 0, fire: true }, DT).fired) fired.push(i);
    // sai em x = 795 e volta quando x + 40 < 0: (795 + 40) / 800 = 1,04 s → ~63 quadros entre tiros
    expect(fired.length).toBe(3);
    expect(fired[1]! - fired[0]!).toBeGreaterThanOrEqual(62);
    expect(fired[1]! - fired[0]!).toBeLessThanOrEqual(64);
    expect(fired[2]! - fired[1]!).toBe(fired[1]! - fired[0]!);
  });

  it('acerto (AABB): velha some, explosão no centro dela (some a explosionFadePerS), tiro disponível de novo', () => {
    const sim = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1 }), seededRand(3), { x: 770, y: 200 });
    run(sim, 1.05);
    const e = sim.enemies[0];
    expect(e).toBeDefined();
    // põe o helicóptero na altura certa e atira
    sim.heli.y = (e as { box: Rect }).box.y + 40 - 20 - 96 + 15;
    let killed = null;
    for (let i = 0; i < 120 && !killed; i++) killed = sim.step({ vertical: 0, fire: true }, DT).killed[0] ?? null;
    expect(killed?.id).toBe(e?.id);
    expect(sim.enemies).toHaveLength(0);
    expect(sim.kills).toBe(1);
    expect(sim.shot).toBeNull();
    expect(sim.explosion?.opacity).toBe(1);
    const center = { x: killed!.box.x + 33, y: killed!.box.y + 40 };
    expect(sim.explosion).toMatchObject(center);
    run(sim, 1 / 3 + DT);
    expect(sim.explosion).toBeNull();
    expect(sim.step({ vertical: 0, fire: true }, DT).fired).toBe(true);
  });

  it('jogador parado: a 1ª velha passa da borda → derrota em ~6,3 s (< 10 s); sem velhas, vitória aos 90 s de jogo', () => {
    const sim = new HeliSim(LAYOUT, HELI_DEFAULTS, seededRand(1));
    let escaped = null;
    while (sim.outcome === 'playing') escaped = sim.step(idle, DT).escaped ?? escaped;
    expect(sim.outcome).toBe('lose');
    expect(escaped?.box.x).toBeGreaterThan(960);
    // 1 s para nascer + (960 + 90) / 200 = 5,25 s para atravessar
    expect(sim.elapsed).toBeGreaterThan(6.2);
    expect(sim.elapsed).toBeLessThan(6.35);
    const calm = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1e9 }), seededRand(1));
    const shown: number[] = [];
    while (calm.outcome === 'playing') {
      calm.step(idle, DT);
      if (shown[shown.length - 1] !== calm.clock.wholeLeft) shown.push(calm.clock.wholeLeft);
    }
    expect(calm.outcome).toBe('win');
    expect(Math.abs(calm.elapsed - 90)).toBeLessThanOrEqual(DT + 1e-9);
    // "Timerzão" em segundos inteiros: 90, 89 (após 1 s), …, 0 — um valor por segundo
    expect(shown.slice(0, 2)).toEqual([90, 89]);
    // (o `wholeLeft` do kit dá −0 no fim; o texto é o mesmo)
    expect(`${shown.at(-1)}s`).toBe('0s');
    expect(shown).toHaveLength(91);
    // passos variados (quadros irregulares, como no celular) somam o mesmo tempo de jogo
    const jit = new HeliSim(LAYOUT, cfgWith({ spawnEveryS: 1e9 }), seededRand(1));
    const r = seededRand('dt');
    while (jit.outcome === 'playing') jit.step(idle, 0.008 + r.float() * 0.05);
    expect(jit.elapsed).toBeGreaterThanOrEqual(90 - 1e-9);
    expect(jit.elapsed).toBeLessThan(90.06);
  });

  it('mesma semente = mesma partida (faixas e eventos idênticos); outra semente muda as faixas', () => {
    const trace = (seed: number): string => {
      const sim = new HeliSim(LAYOUT, HELI_DEFAULTS, seededRand(seed));
      const out: string[] = [];
      for (let i = 0; i < 360; i++) {
        const ev = sim.step({ vertical: i % 90 < 45 ? -1 : 1, fire: i % 7 === 0 }, DT);
        for (const e of ev.spawned) out.push(`s${e.lane}`);
        for (const k of ev.killed) out.push(`k${k.id}`);
        if (ev.fired) out.push('f');
      }
      return `${out.join(',')}|${sim.heli.y.toFixed(6)}`;
    };
    expect(trace(42)).toBe(trace(42));
    expect(trace(42)).not.toBe(trace(43));
  });

  it('quadro longo (até o teto de 0,1 s do runtime): o tiro não atravessa a velha sem acertar', () => {
    // velhas ESTREITAS: a janela de acerto em X (tiro 40 + velha 40 = 80 pt) é menor que a aproximação num passo
    // de 0,1 s ((800 + 200) × 0,1 = 100 pt) — testando só o fim de cada passo inteiro, 7 de 50 tiros passavam
    // direto a 0,1 s e 5 de 50 a 0,09 s (medido 14/10)
    const narrow: HeliLayout = { ...LAYOUT, lanes: LANES.map((b) => ({ ...b, w: 40 })) };
    expect(maxHeliStep(narrow, HELI_DEFAULTS)).toBeCloseTo(80 / 1000 / 2, 12);
    expect(maxHeliStep(LAYOUT, HELI_DEFAULTS)).toBeCloseTo(106 / 1000 / 2, 12);
    expect(maxHeliStep(LAYOUT, cfgWith({ shotSpeedX: 200, shotSpeedY: 0 }))).toBe(Infinity);
    const misses = (dt: number): number => {
      let miss = 0;
      for (let k = 0; k < 50; k++) {
        const sim = new HeliSim(narrow, cfgWith({ spawnEveryS: 1e9 }), seededRand(1), { x: 770, y: 200 });
        const s0 = shotSpawn(sim.heli, narrow, HELI_DEFAULTS);
        // velha na altura do tiro, em x variado: muda a fase da passagem de um tiro para o outro
        sim.enemies.push({ id: 1, lane: 3, box: { x: -60 + k * 3.7, y: s0.y - 10, w: 40, h: 80 } });
        let hit = false;
        for (let i = 0; i < 200 && !hit && sim.outcome === 'playing'; i++)
          hit = sim.step({ vertical: 0, fire: i === 0 }, dt).killed.length > 0;
        if (!hit) miss++;
      }
      return miss;
    };
    for (const dt of [DT, 1 / 30, 1 / 15, 0.09, 0.1]) expect(misses(dt), `dt ${dt}`).toBe(0);
  });

  it('um passo longo é feito em pedaços iguais: dt 0,1 = dois passos de 0,05 (estado e eventos idênticos)', () => {
    // geometria sintética: maxHeliStep = 0,053 s → 0,1 s vira 2 pedaços; 1/30 s (e tudo até 0,053 s, ~19 fps) segue
    // inteiro
    const long = new HeliSim(LAYOUT, HELI_DEFAULTS, seededRand(9));
    const short = new HeliSim(LAYOUT, HELI_DEFAULTS, seededRand(9));
    const evLong: string[] = [];
    const evShort: string[] = [];
    const log = (out: string[], ev: ReturnType<HeliSim['step']>): void => {
      for (const e of ev.spawned) out.push(`s${e.id}:${e.lane}`);
      for (const k of ev.killed) out.push(`k${k.id}`);
      if (ev.escaped) out.push(`x${ev.escaped.id}`);
    };
    const snap = (s: HeliSim): string =>
      JSON.stringify([s.heli, s.shot, s.enemies, s.explosion, s.outcome, s.kills, s.spawns, s.elapsed]);
    for (let i = 0; i < 300 && long.outcome === 'playing'; i++) {
      const input = { vertical: i % 40 < 20 ? -1 : 1, fire: i % 3 === 0 };
      log(evLong, long.step(input, 0.1));
      log(evShort, short.step(input, 0.1 / 2));
      log(evShort, short.step(input, 0.1 / 2));
      expect(snap(long), `passo ${i}`).toBe(snap(short));
    }
    expect(evLong).toEqual(evShort);
    expect(long.kills).toBeGreaterThan(0);
  });
});

describe('heli: ligação com os objetos (hospedeiro falso)', () => {
  it('status e registro: pronto (o player publicado registra), com a opção da variante original', () => {
    expect(MODULE.name).toBe('heli');
    expect(MODULE.status).toBe('ready');
    expect(MODULE.options?.map((o) => [o.key, o.on])).toEqual([['variant', 'original']]);
    const project = { modules: [{ id: 'heli', entry: 'builtin:heli' }] };
    expect(modulesForProject(project).map((m) => m.id)).toEqual(['heli']);
  });

  it('layout lido pelo nome: boca relativa ao grupo, tiro, 5 faixas', () => {
    const l = layoutOf({ objects: slideObjects() });
    expect(l).toEqual(LAYOUT);
    expect(l.heli).toEqual({ w: 180, h: 120 });
    expect(l.muzzle).toEqual({ dx: 40, dy: 96 });
    expect(l.shot).toEqual({ w: 40, h: 40 });
    expect(l.lanes).toEqual(LANES);
  });

  it('arruma o slide salvo sujo (ArrumarVelhas) e liga ↑ ↓ | Fogo (split) no toque', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects() });
    expect(h.state('Heli').x).toBeCloseTo(HELI_DEFAULTS.heliStart.x, 9);
    expect(h.state('Heli').y).toBeCloseTo(HELI_DEFAULTS.heliStart.y, 9);
    expect(h.state('Tiro').visible).toBe(false);
    expect(h.state('Explo').visible).toBe(false);
    expect(h.state('5').visible).toBe(false);
    expect(h.state('Timerzão').text).toBe('90s');
    expect(h.controls).toEqual({ spec: { up: '↑', down: '↓', confirm: 'Fogo' }, opts: { layout: 'split' } });
    expect(h.errors).toEqual([]);
  });

  it('teclado/botões: up/down movem a 300 pt/s; confirm atira (tiro visível andando); um tiro por vez', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects(), config: { spawnEveryS: 1e6 } });
    const y0 = h.state('Heli').y;
    h.press('up');
    h.advance(0.5);
    h.release('up');
    h.frame();
    expect(h.state('Heli').y).toBeCloseTo(y0 - 150, 0);
    h.press('down');
    h.advance(0.25);
    h.release('down');
    h.frame();
    const y1 = h.state('Heli').y;
    expect(y1).toBeCloseTo(y0 - 150 + 75, 0);
    h.tapAction('confirm');
    h.frame();
    const t = h.state('Tiro');
    expect(t.visible).toBe(true);
    expect(t.x).toBeCloseTo(HELI_DEFAULTS.heliStart.x + 40 - 15, 6);
    expect(t.y).toBeCloseTo(y1 + 96 - 15, 6);
    h.advance(0.25);
    expect(h.state('Tiro').x).toBeCloseTo(t.x - 200, 0);
    // apertar de novo com o tiro em voo não cria outro
    h.tapAction('confirm');
    h.frame();
    expect(h.state('Tiro').x).toBeLessThan(t.x - 200);
    h.advance(1);
    expect(h.state('Tiro').visible).toBe(false);
  });

  it('velhas: cópias etiquetadas do molde da faixa; acerto → cópia some, explosão aparece e se apaga', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects(), seed: 'clones' });
    h.advance(1 + DT);
    const [v] = h.clones(HELI_ENEMY_TAG);
    expect(v).toBeDefined();
    const vb = v!.bounds();
    const lane = LANES.findIndex((b) => b.y === vb.y);
    expect(lane).toBeGreaterThanOrEqual(0);
    expect(vb.x).toBeGreaterThan(-90);
    // alinha o helicóptero com a velha (pelo teclado) e atira
    const want = vb.y + 40 - 20 - 96 + 15;
    const dir = want < h.state('Heli').y ? 'up' : 'down';
    h.press(dir);
    h.runUntil(() => Math.abs(h.state('Heli').y - want) < 6, 3);
    h.release(dir);
    h.press('confirm');
    expect(h.runUntil(() => h.state('Explo').visible, 2)).toBe(true);
    h.release('confirm');
    expect(h.clones(HELI_ENEMY_TAG).some((c) => c === v)).toBe(false);
    expect(h.state('Explo').opacity).toBeGreaterThan(0.9);
    h.advance(0.4);
    expect(h.state('Explo').visible).toBe(false);
    expect(h.errors).toEqual([]);
  });

  it('velha passa: overlay de morte, velhas esmaecidas; segurar Fogo ou tocar logo não pula; toque → go.lose()', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects() });
    h.press('confirm');
    h.runUntil(() => h.state('5').visible, 10);
    expect(h.time).toBeLessThan(10);
    expect(h.state('5').visible).toBe(true);
    expect(h.outcome).toBeNull();
    for (const c of h.clones(HELI_ENEMY_TAG)) expect(h.state(c).opacity).toBe(HELI_DEFAULTS.deathDimEnemies);
    // no toque: ↑ ↓ somem e o Fogo vira "Continuar" (botão com a largura do texto, no mesmo canto)
    expect(h.controls).toEqual({ spec: { confirm: 'Continuar' }, opts: { layout: 'row' } });
    // um toque no PALCO logo depois da morte (quem martelava o Fogo e errou o botão por poucos px — em 16:9 sem
    // faixa lateral o Fogo fica sobre o palco) não pula a tela: o mesmo atraso do confirmar
    h.tap(886, 480, true);
    h.frame();
    expect(h.outcome).toBeNull();
    h.advance(HELI_DEFAULTS.deathConfirmDelayS / 2);
    h.tap(480, 270, true);
    h.frame();
    expect(h.outcome).toBeNull();
    h.advance(1);
    expect(h.outcome).toBeNull();
    h.release('confirm');
    h.frame();
    h.tap(480, 270, true);
    h.frame();
    expect(h.outcome).toBe('lose');
    // limpeza total: nenhuma cópia sobra
    expect(h.clones()).toHaveLength(0);
  });

  it('morte no PC: confirmar (Enter/Espaço) só vale depois do atraso; antes não', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects() });
    h.runUntil(() => h.state('5').visible, 10);
    h.tapAction('confirm');
    h.frame();
    expect(h.outcome).toBeNull();
    h.advance(HELI_DEFAULTS.deathConfirmDelayS);
    h.tapAction('confirm');
    h.frame();
    expect(h.outcome).toBe('lose');
  });

  it('sobreviver durationS (relógio do JOGO) → go.win() com o "0s" na tela; quadros parados não contam', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects(), config: { spawnEveryS: 1e6 } });
    h.advance(45);
    expect(h.state('Timerzão').text).toBe('45s');
    // "pausa": o jogo não chama quadros; o relógio do módulo não anda
    expect(h.outcome).toBeNull();
    h.runUntil(() => h.outcome !== null, 46);
    expect(h.outcome).toBe('win');
    expect(Math.abs(h.time - 90)).toBeLessThanOrEqual(DT + 1e-6);
    expect(h.state('Timerzão').text).toBe('0s');
  });

  it('recomeçar: o slide sai (dispose) sem cópias; a execução seguinte começa limpa', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects(), seed: 1 });
    h.advance(3.5);
    expect(h.clones(HELI_ENEMY_TAG).length).toBe(3);
    h.dispose();
    expect(h.clones()).toHaveLength(0);
    expect(h.outcome).toBeNull();
    const again = startFakeModule(MODULE.module, { objects: slideObjects(), seed: 1 });
    expect(again.clones()).toHaveLength(0);
    expect(again.state('Timerzão').text).toBe('90s');
    again.advance(1.5);
    expect(again.clones(HELI_ENEMY_TAG)).toHaveLength(1);
  });

  it('devWin: termina vencendo com o relógio zerado', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects() });
    h.advance(2);
    h.devWin();
    expect(h.outcome).toBe('win');
    expect(h.state('Timerzão').text).toBe('0s');
  });

  it('slide sem os objetos exigidos: MissingObjectsError com todos os nomes; os opcionais só registram', () => {
    const objs = slideObjects().filter((o) => !['Tiro', 'Vó3'].includes(o.name));
    expect(() => startFakeModule(MODULE.module, { objects: objs })).toThrow(MissingObjectsError);
    const h = startFakeModule(MODULE.module, { objects: objs, strict: false });
    expect(h.errors[0]).toContain('"Tiro"');
    expect(h.errors[0]).toContain('"Vó3"');
    h.frame();
    expect(h.outcome).toBe('skip');
    const lean = slideObjects().filter((o) => !['Explo', '5', 'Timerzão'].includes(o.name));
    const l = startFakeModule(MODULE.module, { objects: lean });
    expect(l.logs.filter((m) => m.includes('segue sem'))).toHaveLength(3);
    // sem overlay de morte: a derrota é direta
    l.runUntil(() => l.ended, 10);
    expect(l.outcome).toBe('lose');
  });

  it('variante original (preferência do jogador): registrada no log; sorteio do VBA', () => {
    const h = startFakeModule(MODULE.module, { objects: slideObjects(), config: { variant: 'original' } });
    expect(h.logs.some((m) => m.includes('variante original') && m.includes('vbaRound'))).toBe(true);
    // valor desconhecido: registrado (nunca calado) e o sorteio cai no uniforme
    const odd = startFakeModule(MODULE.module, { objects: slideObjects(), config: { laneChoice: 'zigzag' } });
    expect(odd.logs.some((m) => m.includes('laneChoice "zigzag" desconhecido'))).toBe(true);
    odd.advance(1.5);
    expect(odd.clones(HELI_ENEMY_TAG)).toHaveLength(1);
    expect(odd.errors).toEqual([]);
  });
});
