/**
 * BIRD (submarino) — testes da G4 (dona deste arquivo): simulação PURA com semente (`sim.ts`) e ligação
 * com os objetos no hospedeiro FALSO, num slide SINTÉTICO com a convenção de nomes do VBA (`Sub`, `Coll`,
 * `Cano{$1,$2,Coin}`, `4`, `Pontos`). Critérios: `docs/PLANO_F2.md` §G4. O bot e os slides reais estão em
 * `bird-bot.test.ts` e `bird-real.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { BIRD_DEFAULTS } from '../src/bird/config.ts';
import { aimFor, nextPair } from '../src/bird/bot.ts';
import { BIRD_PIPE_TAG, MODULE } from '../src/bird/index.ts';
import {
  BirdSim,
  MouseGrip,
  pairGap,
  passesCenter,
  pairRects,
  pickTop,
  steerTarget,
  subHitbox,
  type BirdLayout,
  type BirdPair,
} from '../src/bird/sim.ts';
import { MissingObjectsError, modulesForProject, readConfig, seededRand } from '../src/index.ts';
import { startFakeModule, type FakeHost } from '../src/testing/index.ts';
import { COLL, LAYOUT, SUB, asConfig, birdSlideObjects, cfgWith, playBot } from './bird-support.ts';

const DT = 1 / 60;

/** Submarino longe dos canos (à esquerda do `despawnX`): nada colide — para medir nascimento e andar. */
const SAFE: BirdLayout = { ...LAYOUT, sub: { ...LAYOUT.sub, x: -600 } };

function run(sim: BirdSim, seconds: number, boost = false): BirdPair[] {
  const removed: BirdPair[] = [];
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n && sim.outcome === 'playing'; i++)
    removed.push(...sim.step({ targetY: null, boost }, DT).removed);
  return removed;
}

/** Um par posto à mão (velocidade 0: fica parado onde foi posto). */
function place(sim: BirdSim, x: number, y: number): BirdPair {
  const p: BirdPair = { id: 1000 + sim.pairs.length, x, y, coin: true };
  sim.pairs.push(p);
  return p;
}

describe('bird: simulação pura', () => {
  it('o submarino põe o CENTRO na altura-alvo (Top = Y − h/2), inteiro no palco; null = fica onde está', () => {
    const sim = new BirdSim(SAFE, cfgWith(), seededRand(1));
    expect(sim.subY).toBe(SUB.y);
    sim.step({ targetY: 200, boost: false }, DT);
    expect(sim.subY).toBe(200 - SUB.h / 2);
    sim.step({ targetY: null, boost: false }, DT);
    expect(sim.subY).toBe(200 - SUB.h / 2);
    sim.step({ targetY: -50, boost: false }, DT);
    expect(sim.subY).toBe(0);
    sim.step({ targetY: 9999, boost: false }, DT);
    expect(sim.subY).toBe(540 - SUB.h);
    // a caixa de colisão vai junto, presa ao submarino (o `Coll.Top = Bird.Top + …` do VBA)
    expect(sim.hitbox).toEqual({
      x: SAFE.sub.x + (COLL.x - SUB.x),
      y: 540 - SUB.h + (COLL.y - SUB.y),
      w: COLL.w,
      h: COLL.h,
    });
    expect(subHitbox(0, LAYOUT).y).toBe(COLL.y - SUB.y);
  });

  it('o 1º par nasce no começo (antes do laço, como no VBA); depois um a cada spawnEveryS = 2,25 s', () => {
    const sim = new BirdSim(SAFE, cfgWith(), seededRand(1));
    const ev = sim.step({ targetY: null, boost: false }, DT);
    expect(ev.spawned).toHaveLength(1);
    expect(ev.spawned[0]?.x).toBeCloseTo(LAYOUT.pipe.x - 150 * DT, 9);
    // 2,25 s depois do começo, o 2º; em 22,5 s (+ meio quadro): 1 + 10
    run(sim, 2.25 - 2 * DT);
    expect(sim.spawns).toBe(1);
    run(sim, 2 * DT);
    expect(sim.spawns).toBe(2);
    run(sim, 22.5 - 2.25 + DT / 2);
    expect(sim.spawns).toBe(11);
  });

  it('velocidade dos canos em pt/s conferida por deslocamento em 1 s (150; 300 com o acelerador)', () => {
    const sim = new BirdSim(SAFE, cfgWith({ spawnEveryS: 1e9, boostSpawnEveryS: 1e9 }), seededRand(1));
    sim.step({ targetY: null, boost: false }, DT);
    const p = sim.pairs[0] as BirdPair;
    const x0 = p.x;
    run(sim, 1);
    expect(x0 - p.x).toBeCloseTo(150, 6);
    run(sim, 1, true);
    expect(x0 - p.x).toBeCloseTo(450, 6);
  });

  it('acelerador: um par a cada boostSpawnEveryS = 1,25 s (o `Wait(2.25 − 1)` com Shift)', () => {
    const sim = new BirdSim(SAFE, cfgWith(), seededRand(1));
    run(sim, 12.5 + DT / 2, true);
    expect(sim.spawns).toBe(1 + 10);
  });

  it('o par some quando o canto chega a despawnX = −75 (não antes)', () => {
    const sim = new BirdSim(SAFE, cfgWith({ spawnEveryS: 1e9 }), seededRand(1));
    // de 980 até −75: 1 055 pt a 150 pt/s = 7,03 s
    const before = run(sim, 7.0);
    expect(before).toHaveLength(0);
    expect(sim.pairs).toHaveLength(1);
    const after = run(sim, 0.2);
    expect(after.map((p) => p.id)).toEqual([1]);
    expect(sim.pairs).toHaveLength(0);
  });

  it('sumir um par NÃO congela os outros naquele passo (corr. do `GoTo removeu` do VBA)', () => {
    const sim = new BirdSim(SAFE, cfgWith({ spawnEveryS: 1e9 }), seededRand(1));
    sim.step({ targetY: null, boost: false }, 0); // o 1º par (do começo), parado em 980
    const [first] = sim.pairs as [BirdPair];
    const older = place(sim, 300, -200);
    const newer = place(sim, 600, -200);
    // o mais velho da lista chega à borda: some; os que vêm DEPOIS dele na lista andam no MESMO passo
    sim.pairs = [older, first, newer];
    first.x = BIRD_DEFAULTS.despawnX;
    const ev = sim.step({ targetY: null, boost: false }, DT);
    expect(ev.removed.map((p) => p.id)).toEqual([first.id]);
    expect(sim.pairs.map((p) => p.id)).toEqual([older.id, newer.id]);
    expect(older.x).toBeCloseTo(300 - 150 * DT, 9);
    expect(newer.x).toBeCloseTo(600 - 150 * DT, 9);
  });

  it('um passo longo (quadro travado) não solta uma rajada de pares: no máximo UM logo depois', () => {
    // canos parados (speed 0) para ninguém sumir nem bater: só o relógio dos pares importa
    const sim = new BirdSim(SAFE, cfgWith({ speed: 0 }), seededRand(1));
    sim.step({ targetY: null, boost: false }, DT); // o 1º par
    sim.step({ targetY: null, boost: false }, 10); // 10 s num passo só (o runtime limita o dt; a simulação aguenta)
    expect(sim.spawns).toBe(2);
    // o atraso que sobra vale no máximo um período: um par no passo seguinte, e não mais 3 seguidos
    for (let i = 0; i < 5; i++) sim.step({ targetY: null, boost: false }, DT);
    expect(sim.spawns).toBe(3);
    // e o seguinte um período depois daquele (5 passos já andados)
    run(sim, 2.25 - 7 * DT);
    expect(sim.spawns).toBe(3);
    run(sim, 4 * DT);
    expect(sim.spawns).toBe(4);
    expect(sim.outcome).toBe('playing');
  });

  it('vitória e morte no MESMO passo: vale a 1ª na ordem dos pares (o laço do VBA sai na 1ª: GoToNext/Exit Sub)', () => {
    for (const coinFirst of [true, false]) {
      const sim = new BirdSim(LAYOUT, cfgWith({ speed: 0, spawnEveryS: 1e9, goal: 1 }), seededRand(1));
      sim.step({ targetY: null, boost: false }, DT);
      // `coin`: o vão contém a caixa e a moeda cruza a caixa; `pipe`: o cano de cima cobre a caixa
      const coin = place(sim, 200, -100);
      const pipe = place(sim, 200, 0);
      sim.pairs = coinFirst ? [coin, pipe] : [pipe, coin];
      const ev = sim.step({ targetY: null, boost: false }, DT);
      if (coinFirst) {
        expect(sim.outcome).toBe('win');
        expect(sim.score).toBe(1);
        expect(ev.hit).toBeNull();
      } else {
        expect(sim.outcome).toBe('lose');
        expect(sim.score).toBe(0);
        expect(ev.coins).toEqual([]);
        expect(ev.hit?.id).toBe(pipe.id);
      }
    }
  });

  it('mouse que SOLTOU o submarino (volta da pausa) só segura de novo quando o cursor passa pelo CENTRO dele', () => {
    const subY = 300;
    const c = subY + SUB.h / 2; // 344
    const tol = BIRD_DEFAULTS.regrabTolPt; // 12
    const g = new MouseGrip(tol);
    // começa segurando (o cursor É o submarino, como no VBA): qualquer altura
    expect(g.update(10, subY, LAYOUT)).toBe(true);
    g.release();
    expect(g.update(60, subY, LAYOUT)).toBe(false);
    // em cima do desenho mas longe do centro (o salto seria até meia altura): ainda não
    expect(g.update(subY + 5, subY, LAYOUT)).toBe(false);
    expect(g.update(c - tol - 1, subY, LAYOUT)).toBe(false);
    expect(g.update(c - tol, subY, LAYOUT)).toBe(true); // a folga, borda incluída
    g.release();
    expect(g.update(c + tol + 1, subY, LAYOUT)).toBe(false);
    expect(g.update(c + tol, subY, LAYOUT)).toBe(true);
    // um salto entre dois quadros que ATRAVESSA o centro (de cima para baixo dele) também segura
    g.release();
    expect(g.update(100, subY, LAYOUT)).toBe(false);
    expect(g.update(500, subY, LAYOUT)).toBe(true);
    // soltar de novo esquece a amostra de antes: conta só de onde o cursor está agora
    g.release();
    expect(g.update(100, subY, LAYOUT)).toBe(false);
    g.release();
    expect(g.update(500, subY, LAYOUT)).toBe(false);
    // submarino ENCOSTADO no alto (topo 0, centro 44): o cursor acima do centro, na faixa em que seguir não o
    // moveria (o palco limita), segura na hora — o salto é 0; com o submarino mais abaixo, não
    g.release();
    expect(g.update(5, 0, LAYOUT)).toBe(true);
    g.release();
    expect(g.update(5, tol + 1, LAYOUT)).toBe(false);
    expect(g.update(5, tol, LAYOUT)).toBe(true);
    // e no fundo (topo 540 − 88 = 452): cursor abaixo do centro, até fora do palco
    g.release();
    expect(g.update(600, 452, LAYOUT)).toBe(true);
    expect(passesCenter(100, c - tol - 1, subY, LAYOUT, tol)).toBe(false);
    expect(passesCenter(c + tol + 1, 540, subY, LAYOUT, tol)).toBe(false);
    expect(passesCenter(540, 0, subY, LAYOUT, tol)).toBe(true);
    expect(passesCenter(c, c, subY, LAYOUT, 0)).toBe(true);
    expect(new MouseGrip(-5).tolPt).toBe(0);
  });

  it('topo sorteado em topRange: uniforme (padrão) e vbaRound (variante original, extremos com metade da chance)', () => {
    // intervalo real do VBA: inteiros em [−394, −20], os dois extremos saem
    const r = seededRand('topo');
    const seen = new Set<number>();
    const bins = [0, 0, 0, 0, 0];
    const N = 10_000;
    for (let i = 0; i < N; i++) {
      const t = pickTop(r, BIRD_DEFAULTS);
      expect(Number.isInteger(t) && t >= -394 && t <= -20).toBe(true);
      seen.add(t);
      bins[Math.min(4, Math.floor(((t + 394) / 375) * 5))]!++;
    }
    expect(seen.has(-394) && seen.has(-20)).toBe(true);
    for (const b of bins) expect(Math.abs(b / N - 0.2)).toBeLessThan(0.015);
    // 3 valores: uniforme 1/3 cada; vbaRound 25/50/25 (± 1 p.p. em 30 000)
    const count = (choice: string): number[] => {
      const rr = seededRand(`3-${choice}`);
      const c = [0, 0, 0];
      for (let i = 0; i < 30_000; i++) c[pickTop(rr, { topRange: [0, 2], topChoice: choice })]!++;
      return c.map((x) => x / 30_000);
    };
    for (const f of count('uniform')) expect(Math.abs(f - 1 / 3)).toBeLessThan(0.01);
    const vba = count('vbaRound');
    expect(Math.abs((vba[0] as number) - 0.25)).toBeLessThan(0.01);
    expect(Math.abs((vba[1] as number) - 0.5)).toBeLessThan(0.01);
    expect(Math.abs((vba[2] as number) - 0.25)).toBeLessThan(0.01);
  });

  it('colisão pela caixa MENOR (Coll): cano no desenho do submarino mas fora da caixa não mata; na caixa mata', () => {
    const sim = new BirdSim(LAYOUT, cfgWith({ speed: 0, spawnEveryS: 1e9 }), seededRand(1));
    sim.step({ targetY: null, boost: false }, DT);
    // cano de cima (0..410) cobre a altura do submarino (320..408); x 130..184: só a parte de trás
    const back = place(sim, 130, 0);
    sim.step({ targetY: null, boost: false }, DT);
    expect(sim.outcome).toBe('playing');
    // encostado na borda da caixa (184 → 206 − 54 = 152: borda com borda) ainda não colide (estrito, como o InCollision)
    back.x = COLL.x - LAYOUT.pipe.w;
    sim.step({ targetY: null, boost: false }, DT);
    expect(sim.outcome).toBe('playing');
    back.x += 0.5;
    const ev = sim.step({ targetY: null, boost: false }, DT);
    expect(sim.outcome).toBe('lose');
    expect(ev.hit?.id).toBe(back.id);
    // morto: nada mais anda
    const x = back.x;
    sim.step({ targetY: 100, boost: false }, 1);
    expect(back.x).toBe(x);
  });

  it('moeda: +1 UMA vez (vários quadros em cima contam 1), o cano de baixo também mata, e a meta vence', () => {
    const sim = new BirdSim(LAYOUT, cfgWith({ speed: 0, spawnEveryS: 1e9, goal: 2 }), seededRand(1));
    sim.step({ targetY: null, boost: false }, DT);
    // vão (−100 + 410 = 310 .. −100 + 550 = 450) contém a caixa (345..408); a moeda (360..388) cruza a caixa
    const p = place(sim, 200, -100);
    expect(pairGap(p, LAYOUT)).toEqual({ top: 310, bottom: 450 });
    for (let i = 0; i < 30; i++) sim.step({ targetY: null, boost: false }, DT);
    expect(sim.score).toBe(1);
    expect(p.coin).toBe(false);
    expect(sim.outcome).toBe('playing');
    // segunda moeda = meta
    place(sim, 200, -100);
    const ev = sim.step({ targetY: null, boost: false }, DT);
    expect(ev.coins).toHaveLength(1);
    expect(sim.score).toBe(2);
    expect(sim.outcome).toBe('win');
    // o cano de BAIXO também mata (submarino descido até ele)
    const s2 = new BirdSim(LAYOUT, cfgWith({ speed: 0, spawnEveryS: 1e9 }), seededRand(1));
    s2.step({ targetY: null, boost: false }, DT);
    const q = place(s2, 200, -100);
    s2.step({ targetY: pairRects(q, LAYOUT).bottom.y + 10, boost: false }, DT);
    expect(s2.outcome).toBe('lose');
  });

  it('mesma semente = mesma partida (topos, tempos e fim idênticos); semente diferente = outra', () => {
    const trace = (seed: number): string => {
      const sim = new BirdSim(LAYOUT, cfgWith(), seededRand(seed));
      const out: string[] = [];
      for (let i = 0; i < 60 * 30 && sim.outcome === 'playing'; i++) {
        const ev = sim.step({ targetY: 250 + 150 * Math.sin(i / 40), boost: i % 300 < 60 }, DT);
        for (const p of ev.spawned) out.push(`+${p.id}@${p.y}`);
        for (const p of ev.coins) out.push(`$${p.id}`);
      }
      out.push(`${sim.outcome}:${sim.score}:${sim.time.toFixed(4)}`);
      return out.join(' ');
    };
    expect(trace(7)).toBe(trace(7));
    expect(trace(7)).not.toBe(trace(8));
  });

  it('altura-alvo pelo ponteiro: mouse sempre; dedo só tocando e FORA do botão de pausa (com a folga)', () => {
    const zone = { x: 12, y: 8, w: 82, h: 82 };
    expect(steerTarget(null, zone)).toBeNull();
    // mouse: sempre, até em cima do botão (o cursor é o submarino, como no PC original)
    expect(steerTarget({ x: 50, y: 50, down: false, touch: false }, zone)).toBe(50);
    expect(steerTarget({ x: 700, y: 300, down: true, touch: false }, zone)).toBe(300);
    // dedo: só enquanto toca
    expect(steerTarget({ x: 700, y: 300, down: true, touch: true }, zone)).toBe(300);
    expect(steerTarget({ x: 700, y: 300, down: false, touch: true }, zone)).toBeNull();
    // em cima do botão de pausa (bordas incluídas, como o `tapped`): não guia; logo fora: guia
    expect(steerTarget({ x: 50, y: 50, down: true, touch: true }, zone)).toBeNull();
    expect(steerTarget({ x: 94, y: 90, down: true, touch: true }, zone)).toBeNull();
    expect(steerTarget({ x: 94.5, y: 50, down: true, touch: true }, zone)).toBe(50);
    expect(steerTarget({ x: 50, y: 90.5, down: true, touch: true }, zone)).toBe(90.5);
    // sem zona (slide sem o botão, ou `pauseGuardPt` negativo): o dedo guia em qualquer lugar
    expect(steerTarget({ x: 50, y: 50, down: true, touch: true }, null)).toBe(50);
  });
});

function start(opts: Parameters<typeof startFakeModule>[1] = {}): FakeHost {
  return startFakeModule(MODULE.module, { objects: birdSlideObjects(), seed: 1, ...opts });
}

/**
 * Dedo (ou mouse) guiando (mira o vão) até um par CRUZAR a caixa de colisão com o vão bem abaixo do placar
 * (depois do 1º ponto): o momento em que levar o submarino até o alto da tela seria bater no cano de cima.
 */
function driveUntilHazard(host: FakeHost, touch = true): void {
  let finger = SUB.y + SUB.h / 2;
  const ok = host.runUntil(() => {
    const sub = host.ctx.obj('Sub').bounds();
    const coll = host.ctx.obj('Coll').bounds();
    const pairs = host.clones(BIRD_PIPE_TAG).map((c, i) => ({ id: i, x: c.bounds().x, y: c.bounds().y, coin: true }));
    const crossing = pairs.find((p) => p.x < coll.x + coll.w && p.x + LAYOUT.pipe.w > coll.x);
    if (crossing && Number(host.state('Pontos').text) >= 1 && pairGap(crossing, LAYOUT).top > 150) return true;
    const pair = nextPair(pairs, sub.y, LAYOUT);
    if (pair) finger = aimFor(pair, LAYOUT);
    host.pointer(900, finger, touch, touch);
    return false;
  }, 60);
  expect(ok, 'achou o momento de perigo').toBe(true);
  expect(host.outcome).toBeNull();
}

/** O "Continuar" do slide de pausa do SUB fica no ALTO da tela (o Edge mediu y = 42 px a 1280 × 720 ≈ 63 pt). */
const RESUME_AT = { x: 480, y: 63 };

/**
 * Pausa e volta como no navegador: pausado, o módulo NÃO roda (nenhum quadro) enquanto o cursor anda pelo
 * menu; a volta chega por Esc/P (`pause` apertada no quadro da volta), por clique no "Continuar" do slide de
 * pausa (o clique no quadro da volta) ou pelo menu do player (fora de um quadro); nos três, o quadro
 * seguinte tem dt 0 (o runtime recomeça o relógio do laço).
 */
function pauseAndResume(host: FakeHost, how: 'esc' | 'click' | 'menu', cursor: { x: number; y: number }): void {
  if (how === 'click') host.tap(cursor.x, cursor.y, false);
  else host.pointer(cursor.x, cursor.y, false, false);
  if (how === 'esc') host.tapAction(BIRD_DEFAULTS.pauseAction);
  if (how !== 'menu') host.frame();
  host.frame(0);
}

describe('bird: ligação no hospedeiro falso (slide sintético)', () => {
  it('status ready: o player publicado registra o bird com o ID do projeto (sem ?dev=1)', () => {
    expect(MODULE.status).toBe('ready');
    const list = modulesForProject({ modules: [{ id: 'submarino', entry: 'builtin:bird' }] });
    expect(list.map((m) => m.id)).toEqual(['submarino']);
  });

  it('começa como o SetarBird: placar "0", overlay de morte oculto; o 1º par é uma CÓPIA do Cano, fora da tela', () => {
    const host = start();
    expect(host.state('Pontos').text).toBe('0');
    expect(host.state('4').visible).toBe(false);
    expect(host.clones(BIRD_PIPE_TAG)).toHaveLength(0);
    host.frame();
    const [c] = host.clones(BIRD_PIPE_TAG);
    expect(c).toBeDefined();
    const b = c?.bounds();
    expect(b?.x).toBeGreaterThan(960);
    expect(b?.y).toBeGreaterThanOrEqual(-394);
    expect(b?.y).toBeLessThanOrEqual(-20);
    // os filhos são os da CÓPIA (moeda incluída), com o deslocamento dela
    expect(c?.children().map((k) => k.name)).toEqual(['$1', '$2', 'Coin']);
    expect(c?.child('Coin')?.bounds().y).toBeCloseTo((b?.y ?? 0) + LAYOUT.pipe.coin.y, 9);
    expect(host.errors).toEqual([]);
  });

  it('mouse: o submarino segue a altura do cursor SEMPRE (sem botão); a Coll vai junto; dica do Esc uma vez', () => {
    const host = start();
    host.frame();
    expect(host.toasts).toEqual([]); // sem ponteiro ainda: nenhuma dica
    host.pointer(700, 100, false, false);
    host.frame();
    expect(host.state('Sub').y).toBe(100 - SUB.h / 2);
    expect(host.state('Coll').y).toBe(100 - SUB.h / 2 + (COLL.y - SUB.y));
    expect(host.state('Sub').x).toBe(SUB.x);
    host.pointer(700, 400, true, false);
    host.frame();
    expect(host.state('Sub').y).toBe(400 - SUB.h / 2);
    // o cursor É o submarino: ir até o ❚❚ leva o submarino junto — a dica ensina o Esc (uma vez, só no mouse)
    expect(host.toasts).toEqual([BIRD_DEFAULTS.mouseHint]);
    // o 1º quadro do módulo com dt 0 (o laço recomeçado na navegação) não é "volta da pausa": segue na hora
    const fresh = start();
    fresh.pointer(700, 100, false, false);
    fresh.frame(0);
    expect(fresh.state('Sub').y).toBe(100 - SUB.h / 2);
  });

  it('toque: segue o dedo só ENQUANTO ele está na tela (soltar = fica); dica uma vez', () => {
    const host = start();
    host.frame();
    expect(host.state('Sub').y).toBe(SUB.y);
    host.pointer(700, 150, true, true);
    host.frame();
    expect(host.state('Sub').y).toBe(150 - SUB.h / 2);
    host.pointer(700, 450, false, true);
    host.frame();
    expect(host.state('Sub').y).toBe(150 - SUB.h / 2);
    host.pointer(700, 300, true, true);
    host.frame();
    expect(host.state('Sub').y).toBe(300 - SUB.h / 2);
    expect(host.toasts).toEqual([BIRD_DEFAULTS.touchHint]);
    // um toque rápido longe do submarino (soltar sem arrastar = toque) não congela nada (a espera é só do mouse)
    const pipe = host.clones(BIRD_PIPE_TAG)[0];
    const x = pipe?.bounds().x ?? 0;
    host.tap(700, 60, true);
    host.frame();
    expect(pipe?.bounds().x).toBeCloseTo(x - 150 * DT, 6);
    expect(host.state('Sub').y).toBe(300 - SUB.h / 2);
  });

  it('tocar no submarino não reinicia nada (DECISOES #18c): placar e canos continuam', () => {
    const host = start({ config: asConfig({ goal: 99 }) });
    playBot(host, LAYOUT, { maxSeconds: 12 });
    const score = host.state('Pontos').text;
    const n = host.clones(BIRD_PIPE_TAG).length;
    expect(Number(score)).toBeGreaterThan(0);
    host.tapObject('Sub', true);
    host.frame();
    expect(host.state('Pontos').text).toBe(score);
    expect(host.clones(BIRD_PIPE_TAG)).toHaveLength(n);
    expect(host.outcome).toBeNull();
  });

  it('toque no botão de pausa do slide (Pontos + folga) não leva o submarino ao canto: com um cano passando, não morre', () => {
    for (const guard of [BIRD_DEFAULTS.pauseGuardPt, -1]) {
      const host = start({ config: asConfig({ goal: 99, pauseGuardPt: guard }) });
      driveUntilHazard(host);
      const y0 = host.state('Sub').y;
      const p = host.ctx.obj('Pontos').bounds();
      // um toque humano (~100 ms de dedo) no placar, que no slide é o botão de pausa; a borda da folga também
      const at = { x: p.x - guard / 2, y: p.y + p.h / 2 };
      host.pointer(at.x, at.y, true, true);
      host.advance(0.1);
      host.pointer(at.x, at.y, false, true);
      host.frame();
      if (guard >= 0) {
        expect(host.state('Sub').y, 'o submarino fica').toBe(y0);
        expect(host.state('4').visible, 'não morreu').toBe(false);
        expect(host.outcome).toBeNull();
        // depois (pausa fechada) o dedo volta a guiar normalmente
        host.pointer(900, 300, true, true);
        host.frame();
        expect(host.state('Sub').y).toBe(300 - SUB.h / 2);
      } else {
        // sem a regra (o que o Edge mediu antes dela): o submarino sobe até o placar e bate no cano
        expect(host.state('Sub').y).toBeLessThan(y0);
        expect(host.state('4').visible).toBe(true);
      }
    }
  });

  it('PC: voltar da pausa com o cursor LONGE (o "Continuar" no alto) não leva o submarino até ele — o jogo espera', () => {
    for (const how of ['esc', 'click', 'menu'] as const) {
      const host = start({ config: asConfig({ goal: 99 }) });
      driveUntilHazard(host, false);
      const y0 = host.state('Sub').y;
      const xs = (): number[] => host.clones(BIRD_PIPE_TAG).map((c) => c.bounds().x);
      const xPause = xs();
      const score = host.state('Pontos').text;
      pauseAndResume(host, how, RESUME_AT);
      expect(host.state('Sub').y, `${how}: a volta não leva o submarino até o cursor`).toBe(y0);
      // Esc e o menu: nada anda desde a pausa; o clique: os canos andam UM quadro (o do clique, em que o
      // submarino só fica — o `dt` 0 do quadro seguinte é que mostra que era a volta)
      const x0 = xs();
      expect(x0).toHaveLength(xPause.length);
      x0.forEach((x, i) => expect(x).toBeCloseTo((xPause[i] ?? 0) - (how === 'click' ? 150 * DT : 0), 6));
      const before = host.clones(BIRD_PIPE_TAG).map((c) => [c, c.bounds().x] as const);
      // o cursor continua longe, mexendo: nada anda (sem a regra o submarino subia até o cursor e batia)
      host.pointer(RESUME_AT.x + 40, RESUME_AT.y + 20, false, false);
      host.advance(0.5);
      expect(host.state('Sub').y, `${how}: o submarino fica`).toBe(y0);
      expect(xs(), `${how}: os canos esperam`).toEqual(x0);
      expect(host.state('4').visible, `${how}: não morreu`).toBe(false);
      expect(host.outcome).toBeNull();
      expect(
        host.toasts.filter((t) => t === BIRD_DEFAULTS.mouseRegrabHint),
        `${how}: um aviso`,
      ).toHaveLength(1);
      // o cursor para EM CIMA do desenho, mas longe do centro: ainda espera (segurar ali seria um salto)
      host.pointer(900, y0 + 10, false, false);
      host.frame();
      expect(host.state('Sub').y).toBe(y0);
      expect(xs()).toEqual(x0);
      // o cursor chega ao centro do submarino: ele segue de novo, os canos andam e o jogo segue
      host.pointer(900, y0 + SUB.h / 2, false, false);
      host.frame();
      expect(host.state('Sub').y).toBe(y0);
      const alive = new Set(host.clones(BIRD_PIPE_TAG));
      expect(before.filter(([c]) => alive.has(c)).length).toBeGreaterThan(0);
      for (const [c, x] of before) if (alive.has(c)) expect(c.bounds().x).toBeCloseTo(x - 150 * DT, 6);
      playBot(host, LAYOUT, { maxSeconds: 5 });
      expect(host.outcome, `${how}: segue vivo`).toBeNull();
      expect(Number(host.state('Pontos').text)).toBeGreaterThan(Number(score));
      expect(host.errors).toEqual([]);
    }
  });

  it('PC: pausa e volta com o cursor PARADO no submarino (Esc, Esc) segue na hora; clique comum no jogo não muda nada', () => {
    const host = start({ config: asConfig({ goal: 99 }) });
    driveUntilHazard(host, false);
    const y0 = host.state('Sub').y;
    const mid = y0 + SUB.h / 2;
    const first = (): number => host.clones(BIRD_PIPE_TAG)[0]?.bounds().x ?? Number.NaN;
    const x0 = first();
    pauseAndResume(host, 'esc', { x: 900, y: mid });
    expect(first()).toBeCloseTo(x0 - 150 * DT, 6); // o quadro da volta já andou (o do dt 0, não)
    host.tap(900, mid, false);
    host.frame();
    expect(first()).toBeCloseTo(x0 - 150 * 2 * DT, 6);
    expect(host.state('Sub').y).toBe(y0);
    expect(host.toasts).not.toContain(BIRD_DEFAULTS.mouseRegrabHint);
    expect(host.outcome).toBeNull();
  });

  it('PC: clique comum com o cursor ALÉM da borda (submarino encostado no alto/fundo) não faz o jogo esperar', () => {
    for (const y of [5, 535]) {
      const host = start({ config: asConfig({ goal: 99 }) });
      host.pointer(900, y, false, false);
      host.advance(1); // o 1º par só chega à caixa em ~4,6 s
      const subY = host.state('Sub').y;
      expect(subY).toBe(y < 270 ? 0 : 540 - SUB.h);
      const first = (): number => host.clones(BIRD_PIPE_TAG)[0]?.bounds().x ?? Number.NaN;
      const x0 = first();
      host.tap(900, y, false);
      host.frame();
      expect(first(), `y=${y}: os canos andam`).toBeCloseTo(x0 - 150 * DT, 6);
      expect(host.toasts).not.toContain(BIRD_DEFAULTS.mouseRegrabHint);
      expect(host.state('Sub').y).toBe(subY);
    }
  });

  it('PC: clique comum com o mouse ANDANDO rápido (o submarino um quadro atrás do cursor) não faz o jogo esperar', () => {
    const host = start({ config: asConfig({ goal: 99 }) });
    host.pointer(900, 200, false, false);
    host.advance(1); // o 1º par só chega à caixa em ~4,6 s
    expect(host.state('Sub').y).toBe(200 - SUB.h / 2);
    const first = (): number => host.clones(BIRD_PIPE_TAG)[0]?.bounds().x ?? Number.NaN;
    const x0 = first();
    // num quadro o cursor anda 40 pt (~2 400 pt/s: uma troca rápida de vão) e o jogador clica (no Flappy Bird
    // se clica): o clique pode ser o "Continuar" da pausa, então neste quadro o submarino só FICA…
    host.tap(900, 240, false);
    host.frame();
    expect(host.state('Sub').y).toBe(200 - SUB.h / 2);
    expect(first(), 'os canos andam').toBeCloseTo(x0 - 150 * DT, 6);
    // …e o quadro seguinte (dt > 0: não era a volta da pausa) segue o cursor de novo, sem espera nem aviso
    host.pointer(900, 280, false, false);
    host.frame();
    expect(host.state('Sub').y).toBe(280 - SUB.h / 2);
    expect(first()).toBeCloseTo(x0 - 150 * 2 * DT, 6);
    expect(host.toasts).not.toContain(BIRD_DEFAULTS.mouseRegrabHint);
    expect(host.logs.join('\n')).not.toMatch(/o jogo espera/);
  });

  it('par que passa de despawnX: a CÓPIA sai da tela (só os pares vivos têm cópia)', () => {
    const host = start({ config: asConfig({ goal: 999 }) });
    playBot(host, LAYOUT, { maxSeconds: 7.5 });
    expect(host.outcome).toBeNull();
    // pares nascidos em 0; 2,25; 4,5 e 6,75 s — o 1º passou de −75 em 7,03 s
    const xs = host.clones(BIRD_PIPE_TAG).map((c) => c.bounds().x);
    expect(xs).toHaveLength(3);
    expect(Math.min(...xs)).toBeGreaterThan(BIRD_DEFAULTS.despawnX);
  });

  it('overlay 4 salvo VISÍVEL no slide (o original foi salvo no meio de uma partida): o módulo esconde no começo', () => {
    const host = start({ objects: birdSlideObjects({ deathVisible: true }) });
    expect(host.state('4').visible).toBe(false);
    host.advance(0.5);
    expect(host.state('4').visible).toBe(false);
    expect(host.outcome).toBeNull();
  });

  it('moeda pega: a moeda da CÓPIA some e o placar sobe na tela; a meta vence (go.win)', () => {
    const host = start({ config: asConfig({ goal: 3 }) });
    playBot(host, LAYOUT, { maxSeconds: 5.5 });
    expect(host.state('Pontos').text).toBe('1');
    const [first, second] = host.clones(BIRD_PIPE_TAG);
    expect(host.state(first?.child('Coin') as never).visible).toBe(false);
    expect(host.state(second?.child('Coin') as never).visible).toBe(true);
    expect(host.state('Coin').visible).toBe(true); // o molde não muda
    playBot(host, LAYOUT);
    expect(host.outcome).toBe('win');
    expect(host.state('Pontos').text).toBe('3');
    expect(host.errors).toEqual([]);
  });

  it('cano: overlay 4 visível, canos esmaecidos e parados; toque só depois do tempo e com o dedo solto → lose', () => {
    const host = start();
    // dedo segurando o submarino bem no alto: o 1º par (vão sorteado) bate nele
    host.pointer(700, 0, true, true);
    const died = host.runUntil(() => host.state('4').visible, 15);
    expect(died).toBe(true);
    const clones = host.clones(BIRD_PIPE_TAG);
    expect(clones.every((c) => host.state(c).opacity === BIRD_DEFAULTS.deathPipeOpacity)).toBe(true);
    const x = clones[0]?.bounds().x;
    host.advance(0.2);
    expect(clones[0]?.bounds().x).toBe(x);
    // ainda segurando (o dedo que guiava) e antes do tempo: toque não conta
    host.tap(480, 270, true);
    host.frame();
    expect(host.outcome).toBeNull();
    host.pointer(480, 270, true, true);
    host.advance(1);
    expect(host.outcome).toBeNull();
    // soltou, passou o tempo: toque → perder (no quadro seguinte, que não é o da volta da pausa)
    host.pointer(480, 270, false, true);
    host.advance(0.1);
    host.tap(480, 270, true);
    host.frame();
    expect(host.outcome).toBeNull();
    host.frame();
    expect(host.outcome).toBe('lose');
  });

  it('morte + pausa: o toque no "Continuar" (no lugar do placar) que FECHA a pausa não pula a tela; o seguinte perde', () => {
    const host = start();
    host.pointer(700, 0, true, true);
    expect(host.runUntil(() => host.state('4').visible, 15)).toBe(true);
    host.pointer(700, 0, false, true);
    host.advance(BIRD_DEFAULTS.deathConfirmDelayS + 0.1); // armada
    // tocar no `Pontos` pausa (o runtime para o módulo no mesmo quadro: nenhum quadro do jogo na pausa); o
    // "Continuar" do slide de pausa fica no MESMO lugar e o clique dele chega ao módulo no quadro da volta,
    // seguido do quadro de dt 0 (o relógio recomeçado)
    const p = host.ctx.obj('Pontos').bounds();
    host.tap(p.x + p.w / 2, p.y + p.h / 2, true);
    host.frame();
    host.frame(0);
    expect(host.outcome, 'a volta da pausa não confirma').toBeNull();
    expect(host.state('4').visible).toBe(true);
    expect(host.logs.join('\n')).toMatch(/fechou a pausa não confirma/);
    host.advance(0.3);
    expect(host.outcome).toBeNull();
    // um toque de verdade depois da pausa: perde
    host.tap(480, 270, true);
    host.advance(2 / 60);
    expect(host.outcome).toBe('lose');
    expect(host.errors).toEqual([]);
  });

  it('morte: o dedo que guiava SEGUROU além do tempo e soltou (o runtime conta soltar como toque) → não pula a tela', () => {
    const host = start();
    host.pointer(700, 0, true, true);
    expect(host.runUntil(() => host.state('4').visible, 15)).toBe(true);
    host.advance(BIRD_DEFAULTS.deathConfirmDelayS + 0.5); // ainda segurando
    expect(host.outcome).toBeNull();
    // soltar sem arrastar: no navegador vira um toque (pointer up + click no mesmo quadro)
    host.tap(700, 0, true);
    host.frame();
    expect(host.outcome).toBeNull();
    expect(host.state('4').visible).toBe(true);
    host.advance(0.2); // dedo solto, sem toque: agora arma — e o soltar NÃO ficou valendo como toque
    expect(host.outcome).toBeNull();
    host.tap(480, 270, true);
    host.advance(2 / 60);
    expect(host.outcome).toBe('lose');
  });

  it('morte no PC: confirmar (Enter/Espaço/Z/E) depois do tempo também perde; antes, não', () => {
    const host = start();
    host.pointer(700, 540, false, false);
    expect(host.runUntil(() => host.state('4').visible, 15)).toBe(true);
    host.tapAction('confirm');
    host.frame();
    expect(host.outcome).toBeNull();
    // mouse solto desde a morte, mas antes de `deathConfirmDelayS`: confirmar (e clicar) ainda não conta
    host.advance(BIRD_DEFAULTS.deathConfirmDelayS / 2);
    host.tapAction('confirm');
    host.frame();
    host.tap(480, 270, false);
    host.frame();
    expect(host.outcome).toBeNull();
    host.advance(BIRD_DEFAULTS.deathConfirmDelayS / 2 + 0.05);
    host.tapAction('confirm');
    host.frame();
    expect(host.outcome).toBe('lose');
  });

  it('acelerador: ação boost segurada → pares a cada 1,25 s; sem a ligação (nunca segurada) → 2,25 s', () => {
    // em 3,4 s (antes de o 1º sumir: 980 → −75 a 300 pt/s leva 3,5 s): pares em 0; 1,25; 2,5 com o
    // acelerador, em 0; 2,25 sem ele
    const host = start({ config: asConfig({ goal: 999 }) });
    host.press(BIRD_DEFAULTS.boostAction);
    playBot(host, LAYOUT, { maxSeconds: 3.4 });
    expect(host.clones(BIRD_PIPE_TAG)).toHaveLength(3);
    expect(host.clones(BIRD_PIPE_TAG)[0]?.bounds().x).toBeCloseTo(LAYOUT.pipe.x - 300 * host.time, 6);
    const normal = start({ config: asConfig({ goal: 999 }) });
    playBot(normal, LAYOUT, { maxSeconds: 3.4 });
    expect(normal.clones(BIRD_PIPE_TAG)).toHaveLength(2);
    expect(normal.clones(BIRD_PIPE_TAG)[0]?.bounds().x).toBeCloseTo(LAYOUT.pipe.x - 150 * normal.time, 6);
    expect(host.outcome ?? normal.outcome).toBeNull();
  });

  it('devWin (cheat U oficial, só no dev): placar na meta e vitória', () => {
    const host = start();
    host.advance(1);
    host.devWin();
    expect(host.outcome).toBe('win');
    expect(host.state('Pontos').text).toBe(String(BIRD_DEFAULTS.goal));
  });

  it('slide sem os objetos exigidos: MissingObjectsError com TODOS os que faltam; o jogo registra e PULA', () => {
    expect(() => start({ objects: birdSlideObjects({ without: ['Sub'] }) })).toThrow(MissingObjectsError);
    const host = start({ objects: birdSlideObjects({ without: ['$2', 'Coin'] }), strict: false });
    expect(host.errors.join(' ')).toContain('"Cano/$2", "Cano/Coin"');
    host.advance(0.1);
    expect(host.outcome).toBe('skip');
  });

  it('sem Coll: colide pela caixa do submarino; sem Pontos e sem 4: segue (morte = lose direto)', () => {
    const host = start({ objects: birdSlideObjects({ without: ['Coll', 'Pontos', '4'] }) });
    expect(host.logs.join('\n')).toMatch(/não tem "Coll"/);
    host.pointer(700, 0, false, false);
    expect(host.runUntil(() => host.ended, 15)).toBe(true);
    expect(host.outcome).toBe('lose');
    expect(host.errors).toEqual([]);
  });

  it('config do perfil (goal/spawnEveryS/speed) e variante original (só o sorteio do topo)', () => {
    const profile = { goal: 30, spawnEveryS: 2.25, speed: 150 };
    expect(readConfig(profile, BIRD_DEFAULTS).warnings).toEqual([]);
    const orig = readConfig({ ...profile, variant: 'original' }, BIRD_DEFAULTS);
    expect(orig.config.topChoice).toBe('vbaRound');
    expect({ ...orig.config, topChoice: 'uniform' }).toEqual(readConfig(profile, BIRD_DEFAULTS).config);
    const host = start({ config: asConfig({ ...profile, variant: 'original' } as never) });
    expect(host.logs.join('\n')).toMatch(/variante original, topo vbaRound/);
    // a meta vem da config
    const quick = start({ config: asConfig({ goal: 1 }) });
    playBot(quick, LAYOUT);
    expect(quick.outcome).toBe('win');
    expect(quick.time).toBeLessThan(6);
  });

  it('saída sem resultado (slide saiu): cópias desfeitas, sem erro', () => {
    const host = start();
    host.advance(3);
    expect(host.clones(BIRD_PIPE_TAG).length).toBeGreaterThan(0);
    host.dispose();
    expect(host.clones(BIRD_PIPE_TAG)).toHaveLength(0);
    expect(host.errors).toEqual([]);
  });
});
