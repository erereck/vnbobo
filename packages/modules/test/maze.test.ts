/**
 * LABIRINTO — testes da G2 (dona deste arquivo): regras e simulação PURAS (com semente), planejador de
 * rota e a ligação com os objetos no hospedeiro FALSO (salas sintéticas). Os slides reais ficam em
 * `maze-real.test.ts` (pulado sem `local/`).
 */
import type { Action, Challenge, JsonValue, ModuleRef, SceneObject, Slide, VariableDef } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { seededRand } from '../src/kit/rng.ts';
import { auditMazeRooms, type AuditRoom } from '../src/maze/audit.ts';
import { MAZE_DEFAULTS } from '../src/maze/config.ts';
import { MODULE } from '../src/maze/index.ts';
import { createPlanner, planRoute, segmentOnPath, walkRoute } from '../src/maze/path.ts';
import {
  armChance,
  avatarPlacement,
  grabZone,
  onPath,
  outcomeName,
  parsePortal,
  pickBattle,
  readReturnPoint,
  spawnNumber,
  stringList,
  sweepPoints,
  thicken,
  writeReturnPoint,
} from '../src/maze/rules.ts';
import { MazeSim, type MazeEvent } from '../src/maze/sim.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

type Pt = { x: number; y: number };
const box = (name: string, x: number, y: number, w: number, h: number, extra: Partial<FakeObjectSpec> = {}) =>
  ({ name, x, y, w, h, ...extra }) as FakeObjectSpec;

/**
 * Sala sintética: corredor em L (x 100–500 × y 100–140, depois x 460–500 × y 100–400), um `#` que
 * parece caminho descendo da ponta esquerda, `$1` na ponta esquerda, `$2` DENTRO do portal "2.1" no
 * pé do L, chave no corredor de cima, encontro no meio da descida e uma saída no canto de cima.
 */
const ROOM: FakeObjectSpec[] = [
  box('!', 100, 100, 400, 40),
  box('!', 460, 100, 40, 300),
  box('#', 100, 140, 40, 200),
  box('$1', 110, 115, 10, 10),
  box('$2', 470, 380, 10, 10),
  box('2.1', 455, 360, 50, 40),
  box('%', 300, 110, 20, 20, { id: 'room/key' }),
  box('*', 440, 220, 80, 60, { id: 'room/enc', text: '0' }),
  box('TP FINAL', 470, 100, 30, 30),
  box('Galera', 800, 400, 58, 42),
  box('Local', 810, 442, 38, 38),
];
const START1 = { x: 115, y: 120 };
const START2 = { x: 475, y: 385 };

const VARS = (extra: Record<string, JsonValue> = {}): Record<string, JsonValue> => ({
  maze_spawn: 1,
  maze_keys: [],
  maze_used: [],
  maze_return: [],
  ...extra,
});

/** Ponta do pino (o ponto quente) lida dos objetos. */
const hot = (host: FakeHost): Pt => {
  const s = host.state('Local');
  return { x: s.x + s.w / 2, y: s.y + s.h };
};

/**
 * Arrasta o PONTO QUENTE pelos `hotPoints` (o dedo/mouse fica em `ponto + grab`): desce o dedo no 1º
 * ponto + grab, anda em passos de `step` pt (um por quadro) e solta (se `release`).
 */
function drag(
  host: FakeHost,
  hotPoints: readonly Pt[],
  opts: { touch?: boolean; grab?: Pt; step?: number; release?: boolean } = {},
): void {
  const touch = opts.touch ?? true;
  const g = opts.grab ?? (touch ? { x: 0, y: 30 } : { x: 0, y: -20 });
  const first = hotPoints[0] as Pt;
  host.pointer(first.x + g.x, first.y + g.y, true, touch);
  host.frame();
  for (const p of walkRoute(hotPoints, opts.step ?? 6)) {
    if (host.ended) return;
    host.pointer(p.x + g.x, p.y + g.y, true, touch);
    host.frame();
  }
  if (opts.release ?? true) {
    const last = hotPoints.at(-1) as Pt;
    host.pointer(last.x + g.x, last.y + g.y, false, touch);
    host.frame();
  }
}

const start = (opts: Parameters<typeof startFakeModule>[1] = {}): FakeHost =>
  startFakeModule(MODULE.module, {
    objects: ROOM,
    params: { encounters: ['A', 'B', 'C'], encounterChance: 1, keys: 1 },
    vars: VARS(),
    seed: 1,
    ...opts,
  });

describe('maze — regras puras', () => {
  const safe = [
    { x: 100, y: 100, w: 400, h: 40 },
    { x: 460, y: 100, w: 40, h: 300 },
  ];
  it('caminho = união das caixas `!` (bordas incluídas); `#` e o resto não são seguros', () => {
    expect(onPath({ x: 200, y: 120 }, safe)).toBe(true);
    expect(onPath({ x: 480, y: 300 }, safe)).toBe(true); // só na 2ª caixa
    expect(onPath({ x: 100, y: 100 }, safe)).toBe(true); // quina (inclusivo, como o PointVsRect)
    expect(onPath({ x: 500, y: 400 }, safe)).toBe(true);
    expect(onPath({ x: 99.9, y: 120 }, safe)).toBe(false);
    expect(onPath({ x: 120, y: 200 }, safe)).toBe(false); // em cima do `#` (armadilha): fora
    expect(onPath({ x: 300, y: 300 }, safe)).toBe(false);
    expect(onPath({ x: 0, y: 0 }, [])).toBe(false);
    // `!` encostado num `#`: a parte que é `!` continua segura (o VBA só olha o `!`)
    const withTrap = [...safe];
    expect(onPath({ x: 470, y: 150 }, withTrap)).toBe(true);
  });

  it('portais N.M, pontos de início $N e nomes que não são', () => {
    expect(parsePortal('826.1')).toEqual({ room: 826, spawn: 1 });
    expect(parsePortal('823.3')).toEqual({ room: 823, spawn: 3 });
    expect(parsePortal('446')).toBeNull(); // seta do mapa da prisão (RandomLab), não portal
    expect(parsePortal('a.1')).toBeNull();
    expect(parsePortal('1.2.3')).toBeNull();
    expect(parsePortal('TP FINAL')).toBeNull();
    expect(spawnNumber('$3')).toBe(3);
    expect(spawnNumber('$10')).toBe(10);
    expect(spawnNumber('$velha')).toBeNull();
    expect(spawnNumber('3')).toBeNull();
    expect(spawnNumber('#1', '#')).toBe(1);
  });

  it('nomes de resultado válidos no formato (`^[A-Za-z_][A-Za-z0-9_-]*$`)', () => {
    expect(outcomeName('portal', '826.1')).toBe('portal-826_1');
    expect(outcomeName('encounter', 'Amala1')).toBe('encounter-Amala1');
    expect(outcomeName('encounter', 'Velha Má')).toBe('encounter-Velha_M_');
    for (const n of ['826.1', 'Amala1', 'a b.c']) expect(outcomeName('portal', n)).toMatch(/^[A-Za-z_][A-Za-z0-9_-]*$/);
  });

  it('varredura: passos de no máximo `step`, termina no destino', () => {
    const pts = sweepPoints({ x: 0, y: 0 }, { x: 30, y: 40 }, 4);
    expect(pts.length).toBe(13); // 50 pt / 4 → 13 passos
    expect(pts.at(-1)).toEqual({ x: 30, y: 40 });
    let prev = { x: 0, y: 0 };
    for (const p of pts) {
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThanOrEqual(4 + 1e-9);
      prev = p;
    }
    expect(sweepPoints({ x: 1, y: 1 }, { x: 1, y: 1 }, 4)).toEqual([{ x: 1, y: 1 }]);
  });

  it('chance de armar: a da sala; "menos encontros" = teto SÓ do aleatório (o fixo, chance 1, não muda); 0..1', () => {
    expect(armChance(0.5, false, 0.2)).toBe(0.5);
    expect(armChance(0.5, true, 0.2)).toBe(0.2);
    // encontro FIXO (a rede do ep1: o VBA armava todos no Novo Jogo; cada batalha rende dinheiro da série)
    expect(armChance(1, true, 0.2)).toBe(1);
    expect(armChance(1, false, 0.2)).toBe(1);
    expect(armChance(0.99, true, 0.2)).toBe(0.2);
    expect(armChance(0.1, true, 0.2)).toBe(0.1);
    expect(armChance(3, false, 0.2)).toBe(1);
    expect(armChance(Number.NaN, false, 0.2)).toBe(0);
  });

  it('sorteio da batalha em 30 000: uniforme 1/3 ±1 p.p.; `vbaRound` (o Choice do VBA) 25/50/25 ±1 p.p.', () => {
    const count = (choice: string): number[] => {
      const r = seededRand(`battle-${choice}`);
      const c = [0, 0, 0];
      for (let i = 0; i < 30_000; i++) c[['A', 'B', 'C'].indexOf(pickBattle(r, ['A', 'B', 'C'], choice))]! += 1;
      return c.map((n) => n / 30_000);
    };
    const u = count('uniform');
    for (const f of u) expect(Math.abs(f - 1 / 3)).toBeLessThan(0.01);
    const v = count('vbaRound');
    expect(Math.abs((v[0] as number) - 0.25)).toBeLessThan(0.01);
    expect(Math.abs((v[1] as number) - 0.5)).toBeLessThan(0.01);
    expect(Math.abs((v[2] as number) - 0.25)).toBeLessThan(0.01);
    expect(() => pickBattle(seededRand(1), [], 'uniform')).toThrow(RangeError);
  });

  it('variáveis: listas de texto e ponto de volta com tipo conferido', () => {
    expect(stringList(['a', 1, 'b', null])).toEqual(['a', 'b']);
    expect(stringList('x')).toEqual([]);
    expect(stringList(undefined)).toEqual([]);
    const w = writeReturnPoint('s/9', { x: 1.23456, y: 7 });
    expect(readReturnPoint(w)).toEqual({ id: 's/9', x: 1.235, y: 7 });
    expect(readReturnPoint([])).toBeNull();
    expect(readReturnPoint(['s', 'x', 1])).toBeNull();
    expect(readReturnPoint(null)).toBeNull();
  });

  it('avatar: ponta do pino no ponto quente, sprite centrado acima; zona de pegar desce abaixo do pino', () => {
    const at = avatarPlacement({ x: 200, y: 300 }, { w: 38, h: 38 }, { w: 58, h: 42 });
    expect(at.pin).toEqual({ x: 181, y: 262, w: 38, h: 38 });
    expect(at.avatar).toEqual({ x: 171, y: 220, w: 58, h: 42 });
    const z = grabZone({ x: 200, y: 300 }, at.pin, at.avatar, 20, 60);
    expect(z).toEqual({ x: 151, y: 200, w: 98, h: 160 });
  });
});

describe('maze — ajuda de toque (espessura mínima)', () => {
  it('só caixas finas engordam, no eixo fino, centradas', () => {
    expect(thicken({ x: 100, y: 200, w: 115, h: 9 }, 20)).toEqual({ x: 100, y: 194.5, w: 115, h: 20 });
    expect(thicken({ x: 735, y: 199, w: 10, h: 237 }, 20)).toEqual({ x: 730, y: 199, w: 20, h: 237 });
    const grossa = { x: 0, y: 0, w: 30, h: 27 };
    expect(thicken(grossa, 20)).toBe(grossa);
  });
});

describe('maze — simulação pura (sem hospedeiro)', () => {
  const layout = () => ({
    safe: [
      { x: 100, y: 100, w: 400, h: 40 },
      { x: 460, y: 100, w: 40, h: 300 },
    ],
    portals: [{ name: '2.1', room: 2, spawn: 1, box: { x: 455, y: 360, w: 50, h: 40 } }],
    exits: [{ id: 'exit', box: { x: 470, y: 100, w: 30, h: 30 } }],
    keys: [{ id: 'key', box: { x: 300, y: 110, w: 20, h: 20 } }],
    encounters: [{ id: 'enc', box: { x: 440, y: 220, w: 80, h: 60 } }],
  });
  const types = (ev: MazeEvent[]): string[] => ev.map((e) => (e.type === 'reach' ? `reach:${e.on}` : e.type));

  it('fora do caminho → volta ao início; um salto rápido não atravessa parede', () => {
    const sim = new MazeSim(layout(), { start: START1 });
    expect(types(sim.move({ x: 200, y: 120 }))).toEqual([]);
    expect(sim.pos).toEqual({ x: 200, y: 120 });
    // desce para o `#`: fora
    const ev = sim.move({ x: 200, y: 200 });
    expect(ev.at(-1)).toEqual({ type: 'reset', at: START1 });
    expect(sim.pos).toEqual(START1);
    // salto de um lado ao outro de uma parede (os dois pontos no caminho, o meio não)
    const s2 = new MazeSim(
      { ...layout(), safe: [...layout().safe, { x: 100, y: 300, w: 40, h: 40 }] },
      { start: { x: 120, y: 120 } },
    );
    expect(s2.onPath({ x: 120, y: 320 })).toBe(true);
    expect(types(s2.move({ x: 120, y: 320 }))).toEqual(['reset']);
    expect(s2.pos).toEqual({ x: 120, y: 120 });
  });

  it('chave: encostar pega (uma vez); encontro armado dispara no ponto exato e para o movimento', () => {
    const sim = new MazeSim(layout(), { start: START1 });
    const ev = sim.move({ x: 480, y: 120 });
    expect(types(ev)).toEqual(['key', 'reach:true']); // pegou a chave e entrou na saída (alcance)
    expect(sim.remainingKeys).toEqual([]);
    sim.move({ x: 480, y: 150 });
    const ev2 = sim.move({ x: 480, y: 390 });
    const enc = ev2.find((e) => e.type === 'encounter');
    expect(enc).toMatchObject({ type: 'encounter', id: 'enc' });
    expect((enc as { at: Pt }).at.y).toBeGreaterThanOrEqual(220);
    expect((enc as { at: Pt }).at.y).toBeLessThan(224 + 1e-9); // parou na borda do encontro (passo 4)
    expect(sim.pos).toEqual((enc as { at: Pt }).at);
    expect(sim.armedEncounters).toEqual([]);
    // usado: atravessar de novo não dispara
    expect(types(sim.move({ x: 480, y: 300 }))).toEqual([]);
  });

  it('portal/saída: entrar deixa ao alcance; soltar entra; o que já continha a chegada fica bloqueado até sair', () => {
    // chega pelo $2, DENTRO do portal: soltar ali não volta
    const sim = new MazeSim(layout(), { start: START2 });
    expect(sim.release()).toBeNull();
    expect(types(sim.move({ x: 480, y: 370 }))).toEqual([]);
    expect(sim.release()).toBeNull();
    // sai do portal e volta: agora entra
    expect(types(sim.move({ x: 480, y: 340 }))).toEqual([]);
    expect(types(sim.move({ x: 480, y: 380 }))).toEqual(['reach:true']);
    expect(sim.release()).toMatchObject({ type: 'portal', portal: { name: '2.1', room: 2, spawn: 1 } });
    // nascer em cima de um encontro não dispara batalha
    const s2 = new MazeSim(layout(), { start: { x: 480, y: 250 } });
    expect(types(s2.move({ x: 480, y: 260 }))).toEqual([]);
    expect(types(s2.move({ x: 480, y: 300 }))).toEqual([]); // saiu
    expect(types(s2.move({ x: 480, y: 270 }))).toContain('encounter'); // entrou de novo: dispara
    // saída
    const s3 = new MazeSim(layout(), { start: { x: 400, y: 120 } });
    s3.move({ x: 485, y: 115 });
    expect(s3.release()).toEqual({ type: 'exit', id: 'exit' });
  });

  it('reset e teleporte apagam o alcance (destaque) e o teleporte muda o início', () => {
    const sim = new MazeSim(layout(), { start: { x: 400, y: 120 } });
    expect(types(sim.move({ x: 485, y: 115 }))).toContain('reach:true');
    expect(types(sim.reset())).toEqual(['reach:false', 'reset']);
    expect(sim.release()).toBeNull();
    sim.move({ x: 485, y: 115 });
    expect(types(sim.teleport({ x: 480, y: 300 }))).toEqual(['reach:false']);
    sim.move({ x: 480, y: 330 });
    sim.move({ x: 300, y: 330 }); // fora
    expect(sim.pos).toEqual({ x: 480, y: 300 });
  });
});

describe('maze — planejador de rota (bot)', () => {
  const safe = [
    { x: 100, y: 100, w: 400, h: 40 },
    { x: 460, y: 100, w: 40, h: 300 },
    { x: 100, y: 360, w: 360, h: 40 },
  ];
  it('acha rota pelo meio do caminho; cada segmento fica no caminho; evita o que dá para evitar', () => {
    const r = planRoute(safe, { x: 110, y: 120 }, { x: 100, y: 360, w: 30, h: 40 });
    expect(r).not.toBeNull();
    const pts = (r as NonNullable<typeof r>).points;
    expect(pts[0]).toEqual({ x: 110, y: 120 });
    for (let i = 1; i < pts.length; i++) expect(segmentOnPath(pts[i - 1] as Pt, pts[i] as Pt, safe)).toBe(true);
    expect((r as NonNullable<typeof r>).clearance).toBeGreaterThanOrEqual(12);
    // inalcançável
    expect(planRoute(safe, { x: 110, y: 120 }, { x: 700, y: 100, w: 20, h: 20 })).toBeNull();
    // evitar: sem desvio possível, atravessa (e avisa)
    const p = createPlanner(safe);
    const avoid = [{ x: 440, y: 200, w: 80, h: 60 }];
    const r2 = p.route({ x: 110, y: 120 }, { x: 100, y: 360, w: 30, h: 40 }, avoid);
    expect(r2?.crossedAvoid).toBe(true);
    const r3 = p.route({ x: 110, y: 120 }, { x: 460, y: 100, w: 40, h: 60 }, avoid);
    expect(r3?.crossedAvoid).toBe(false);
  });

  it('com desvio possível, a rota SIMPLIFICADA também não corta a caixa a evitar (nenhum ponto do trajeto nela)', () => {
    // sala larga com um encontro no meio: a busca contorna; o atalho reto do início ao fim cortaria o encontro
    const room = [{ x: 0, y: 0, w: 400, h: 200 }];
    const enc = { x: 180, y: 60, w: 40, h: 80 };
    const r = createPlanner(room).route({ x: 20, y: 100 }, { x: 370, y: 90, w: 20, h: 20 }, [enc]);
    expect(r?.crossedAvoid).toBe(false);
    const inside = walkRoute((r as NonNullable<typeof r>).points, 1).filter(
      (q) => q.x >= enc.x && q.x <= enc.x + enc.w && q.y >= enc.y && q.y <= enc.y + enc.h,
    );
    expect(inside).toEqual([]);
  });
});

describe('maze — módulo no hospedeiro falso (sala sintética)', () => {
  it('começa no $ da variável (ponta do pino no centro), arrasto só pelo avatar, relativo (sem salto)', () => {
    const host = start({ vars: VARS({ maze_spawn: 2 }) });
    host.frame();
    expect(hot(host)).toEqual(START2);
    const g = host.state('Galera');
    const l = host.state('Local');
    expect(g.y + g.h).toBeCloseTo(l.y, 6); // sprite acima do pino
    // tocar longe do avatar não arrasta
    host.pointer(200, 120, true, true);
    host.frame();
    host.pointer(220, 120, true, true);
    host.frame();
    expect(hot(host)).toEqual(START2);
    host.pointer(220, 120, false, true);
    host.frame();
    // dedo 30 pt ABAIXO do pino: pega; o avatar fica acima do dedo e não salta
    host.pointer(START2.x, START2.y + 30, true, true);
    host.frame();
    expect(hot(host)).toEqual(START2);
    host.pointer(START2.x, START2.y - 10, true, true);
    host.frame();
    expect(hot(host)).toEqual({ x: START2.x, y: START2.y - 40 });
    expect(host.outcome).toBeNull();
  });

  it('sair do caminho volta ao início e exige NOVO toque (toque e mouse)', () => {
    for (const touch of [true, false]) {
      const host = start();
      host.frame();
      drag(host, [START1, { x: 200, y: 120 }], { touch, release: false });
      expect(hot(host).x).toBeCloseTo(200, 6);
      // continua arrastando (passos de dedo de verdade) para fora do corredor
      const g = touch ? { x: 0, y: 30 } : { x: 0, y: -20 };
      for (const p of walkRoute(
        [
          { x: 200, y: 120 },
          { x: 200, y: 200 },
        ],
        6,
      )) {
        host.pointer(p.x + g.x, p.y + g.y, true, touch);
        host.frame();
      }
      expect(hot(host)).toEqual(START1);
      // o dedo continua na tela: mexer não arrasta mais
      host.pointer(150 + g.x, 120 + g.y, true, touch);
      host.frame();
      expect(hot(host)).toEqual(START1);
      host.pointer(150 + g.x, 120 + g.y, false, touch);
      host.frame();
      // novo toque no avatar: volta a arrastar
      drag(host, [START1, { x: 160, y: 120 }], { touch });
      expect(hot(host).x).toBeCloseTo(160, 6);
      expect(host.errors).toEqual([]);
    }
  });

  it('TOQUE: outro dedo (salto > `touchJumpPt` num quadro) não move nem volta ao início; recomeça num novo toque', () => {
    const g = { x: 0, y: 30 };
    const fingerAt = (h: FakeHost, p: Pt, down = true): void => {
      h.pointer(p.x + g.x, p.y + g.y, down, true);
      h.frame();
    };
    const host = start({ params: { encounterChance: 0 } });
    host.frame();
    drag(host, [START1, { x: 250, y: 120 }], { release: false });
    expect(hot(host).x).toBeCloseTo(250, 6);
    // 2º dedo longe, FORA do caminho: o runtime passa o gesto a ele sem soltar o 1º (pointer down sem up)
    host.pointer(480, 330, true, true);
    host.frame();
    expect(hot(host).x).toBeCloseTo(250, 6); // não voltou ao $1 nem saltou
    expect(hot(host).y).toBeCloseTo(120, 6);
    expect(host.logs.some((l) => l.includes('salto do dedo'))).toBe(true);
    host.pointer(470, 335, true, true); // o 2º dedo mexe: nada
    host.frame();
    expect(hot(host).x).toBeCloseTo(250, 6);
    // o 2º dedo sai e o gesto volta ao 1º como um toque NOVO (o `handBack` do runtime: up, depois down)
    host.pointer(470, 335, false, true);
    host.frame();
    fingerAt(host, { x: 250, y: 120 });
    for (const p of walkRoute(
      [
        { x: 250, y: 120 },
        { x: 400, y: 120 },
      ],
      6,
    ))
      fingerAt(host, p);
    expect(hot(host).x).toBeCloseTo(400, 6);
    // 2º dedo NO caminho, mais adiante (no corredor que desce): o avatar não salta até ele
    host.pointer(480, 300 + g.y, true, true);
    host.frame();
    expect(hot(host).x).toBeCloseTo(400, 6);
    expect(hot(host).y).toBeCloseTo(120, 6);
    host.pointer(480, 300 + g.y, false, true);
    host.frame();
    expect(host.outcome).toBeNull();
    expect(host.errors).toEqual([]);

    // o limite é por QUADRO e não escala com o `dt` (a 30 Hz ou num quadro lento o 2º dedo não escapa): num quadro
    // lento, 50 pt é arrasto; 150 pt pelo caminho conta como outro dedo — o avatar fica e um toque novo continua
    const slow = start({ params: { encounterChance: 0 } });
    slow.frame();
    drag(slow, [START1, { x: 150, y: 120 }], { release: false });
    slow.pointer(200 + g.x, 120 + g.y, true, true);
    slow.frame(1 / 20);
    expect(hot(slow).x).toBeCloseTo(200, 6);
    slow.pointer(350 + g.x, 120 + g.y, true, true);
    slow.frame(1 / 20);
    expect(hot(slow).x).toBeCloseTo(200, 6);
    slow.pointer(350 + g.x, 120 + g.y, false, true);
    slow.frame();
    drag(slow, [
      { x: 200, y: 120 },
      { x: 260, y: 120 },
    ]);
    expect(hot(slow).x).toBeCloseTo(260, 6);
    // MOUSE: o salto é arrasto varrido, como antes (pelo caminho anda; atravessando a parede, volta ao início)
    const m = start({ params: { encounterChance: 0 } });
    m.frame();
    drag(m, [START1, { x: 150, y: 120 }], { touch: false, release: false });
    m.pointer(400, 120 - 20, true, false);
    m.frame();
    expect(hot(m).x).toBeCloseTo(400, 6);
    m.pointer(250, 300 - 20, true, false);
    m.frame();
    expect(hot(m)).toEqual(START1);
    // `touchJumpPt: 0` desliga: o salto do 2º dedo é varrido (sai do caminho → volta ao início)
    const off = start({ params: { encounterChance: 0 }, config: { touchJumpPt: 0 } });
    off.frame();
    drag(off, [START1, { x: 250, y: 120 }], { release: false });
    off.pointer(480, 330, true, true);
    off.frame();
    expect(hot(off)).toEqual(START1);
  });

  it('chave: encostar pega, some, grava a variável e avisa; com todas, o `!final` aparece e vale como caminho', () => {
    const objects = [...ROOM, box('!final', 100, 140, 40, 200, { hidden: true })];
    const host = start({
      objects,
      params: { keys: 2, encounterChance: 0 },
      vars: VARS({ maze_keys: ['outra-sala/key'] }),
    });
    host.frame();
    expect(host.state('!final').visible).toBe(false);
    drag(host, [START1, { x: 330, y: 120 }]);
    expect(host.state('%').visible).toBe(false);
    expect(host.vars['maze_keys']).toEqual(['outra-sala/key', 'room/key']);
    expect(host.toasts.at(-1)).toBe('Chave 2 de 2: o caminho final apareceu!');
    // o `!final` (antes um buraco no meio do `#`) agora é caminho
    drag(host, [
      { x: 330, y: 120 },
      { x: 120, y: 120 },
      { x: 120, y: 300 },
    ]);
    expect(hot(host).y).toBeCloseTo(300, 6);
    // de volta à sala: a chave pega continua sumida e o caminho final aberto
    const again = start({
      objects,
      params: { keys: 2, encounterChance: 0 },
      vars: VARS({ maze_keys: host.vars['maze_keys'] as JsonValue }),
    });
    again.frame();
    expect(again.state('%').visible).toBe(false);
    expect(again.state('!final').visible).toBe(true);
  });

  it('portal de OUTRA sala: arrastar até ele e soltar → `portal-N_M` e grava o ponto de chegada', () => {
    const host = start({ params: { encounterChance: 0 } });
    host.frame();
    drag(host, [START1, { x: 480, y: 120 }, { x: 480, y: 380 }], { release: false });
    expect(host.state('2.1').highlight).toBe(MAZE_DEFAULTS.reachColor); // ao alcance: destacado
    expect(host.outcome).toBeNull();
    host.pointer(480, 410, false, true);
    host.frame();
    expect(host.outcome).toBe('portal-2_1');
    expect(host.vars['maze_spawn']).toBe(1);
  });

  it('chegar pelo $ dentro do portal de volta: tocar/soltar ali não volta; sair e entrar de novo volta', () => {
    const host = start({ vars: VARS({ maze_spawn: 2 }), params: { encounterChance: 0 } });
    host.frame();
    host.tap(START2.x, START2.y - 5, true);
    host.frame();
    drag(host, [START2, { x: 480, y: 370 }]);
    expect(host.outcome).toBeNull();
    drag(host, [
      { x: 480, y: 370 },
      { x: 480, y: 330 },
      { x: 480, y: 375 },
    ]);
    expect(host.outcome).toBe('portal-2_1');
  });

  it('portal para a PRÓPRIA sala (params.room): teleporte sem navegar; o destino vira o início', () => {
    const objects = ROOM.map((o) => (o.name === '2.1' ? { ...o, name: '7.1' } : o));
    const host = start({ objects, params: { room: 7, encounterChance: 0 }, vars: VARS({ maze_spawn: 2 }) });
    host.frame();
    drag(host, [START2, { x: 480, y: 330 }, { x: 480, y: 375 }]);
    expect(host.outcome).toBeNull();
    expect(hot(host)).toEqual(START1);
    expect(host.vars['maze_spawn']).toBe(1);
    // sair do caminho agora volta ao $1
    drag(host, [START1, { x: 200, y: 120 }, { x: 200, y: 200 }]);
    expect(hot(host)).toEqual(START1);
  });

  it('saída (TP FINAL/Porta) → `win`; tecla cancel volta ao início; devWin = vencer', () => {
    const host = start({ params: { encounterChance: 0 } });
    host.frame();
    drag(host, [START1, { x: 400, y: 120 }], { release: false });
    host.tapAction('cancel');
    host.frame();
    expect(hot(host)).toEqual(START1);
    host.pointer(0, 0, false, true);
    host.frame();
    drag(host, [START1, { x: 485, y: 115 }]);
    expect(host.outcome).toBe('win');
    const h2 = start();
    h2.frame();
    h2.devWin();
    expect(h2.outcome).toBe('win');
  });

  it('teclas: `confirm` (o Espaço do VBA) e `cancel` voltam ao início; `config.resetActions` troca; toque solto não', () => {
    const away = { x: 250, y: 120 };
    for (const action of ['confirm', 'cancel']) {
      const host = start({ params: { encounterChance: 0 } });
      host.frame();
      drag(host, [START1, away], { touch: false, release: false });
      expect(hot(host)).toEqual(away);
      host.tapAction(action);
      host.frame();
      expect(hot(host), action).toEqual(START1);
      expect(host.ended).toBe(false);
    }
    // perfil com só `cancel`: o `confirm` não mexe; um toque/clique fora de portal não é ação (nada muda)
    const only = start({ params: { encounterChance: 0 }, config: { resetActions: ['cancel'] } });
    only.frame();
    drag(only, [START1, away], { touch: false });
    expect(hot(only)).toEqual(away);
    only.tapAction('confirm');
    only.frame();
    only.tap(700, 300);
    only.frame();
    expect(hot(only)).toEqual(away);
    only.tapAction('cancel');
    only.frame();
    expect(hot(only)).toEqual(START1);
    expect(only.errors).toEqual([]);
  });

  it('encontro: dispara `encounter-<batalha>`, grava o usado e o ponto; ao voltar, o avatar está lá e não repete', () => {
    const host = start({ params: { encounters: ['A', 'B', 'C'], encounterChance: 1 } });
    host.frame();
    drag(host, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }]);
    expect(host.outcome).toMatch(/^encounter-[ABC]$/);
    expect(host.vars['maze_used']).toEqual(['room/enc']);
    const ret = readReturnPoint(host.vars['maze_return']);
    expect(ret?.id).toBe('room/enc');
    expect(ret?.y).toBeGreaterThanOrEqual(220);
    // volta da batalha (o `return` reentra na sala): mesmo ponto, encontro usado, início continua o $1
    const back = start({ vars: { ...host.vars } });
    back.frame();
    expect(hot(back)).toEqual({ x: ret?.x, y: ret?.y });
    expect(back.vars['maze_return']).toEqual([]);
    drag(back, [
      { x: ret?.x as number, y: ret?.y as number },
      { x: 480, y: 300 },
      { x: 480, y: 240 },
    ]);
    expect(back.outcome).toBeNull();
    drag(back, [
      { x: 480, y: 240 },
      { x: 300, y: 240 },
    ]); // fora → $1 (não o ponto de volta)
    expect(hot(back)).toEqual(START1);
  });

  it('ponto de volta VELHO (batalha abandonada; o capítulo recomeçou e zerou os usados): começa no $, apaga e arma', () => {
    // encontro DESTA sala, mas fora dos usados: entrada nova, não a volta da batalha
    const host = start({
      params: { encounters: ['A'], encounterChance: 1 },
      vars: VARS({ maze_return: ['room/enc', 480, 250] }),
    });
    host.frame();
    expect(hot(host)).toEqual(START1);
    expect(host.vars['maze_return']).toEqual([]);
    drag(host, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }]);
    expect(host.outcome).toBe('encounter-A'); // o encontro continua armado
    // ponto de OUTRA sala (mesmo usado): ignorado aqui e apagado
    const other = start({ vars: VARS({ maze_used: ['outra/enc'], maze_return: ['outra/enc', 480, 250] }) });
    other.frame();
    expect(hot(other)).toEqual(START1);
    expect(other.vars['maze_return']).toEqual([]);
    expect(other.errors).toEqual([]);
  });

  it('ep2 (`random`): começa no $1, rearma a cada visita NOVA; a volta da batalha não rearma', () => {
    const vars = VARS({ maze_spawn: 2, maze_used: ['room/enc', 'outra/enc'] });
    const host = start({ params: { variant: 'random', encounters: ['L1'], encounterChance: 1 }, vars });
    host.frame();
    expect(hot(host)).toEqual(START1); // ignora a variável de início
    expect(host.vars['maze_used']).toEqual(['outra/enc']); // visita nova: rearmou o desta sala
    drag(host, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }]);
    expect(host.outcome).toBe('encounter-L1');
    const back = start({
      params: { variant: 'random', encounters: ['L1'], encounterChance: 1 },
      vars: { ...host.vars },
    });
    back.frame();
    expect(back.vars['maze_used']).toEqual(['outra/enc', 'room/enc']); // volta: continua usado
    drag(back, [hot(back), { x: 480, y: 330 }]);
    expect(back.outcome).toBeNull();
  });

  it('frequência de encontros: 200 visitas (±5 p.p.) e 20 000 (±1 p.p.), normal e com "menos encontros"', () => {
    const rate = (n: number, prefs: Record<string, JsonValue>): number => {
      let armed = 0;
      for (let i = 0; i < n; i++) {
        const h = start({
          params: { variant: 'random', encounters: ['L1'], encounterChance: 0.5 },
          config: { ...prefs },
          seed: `visita-${i}`,
        });
        h.frame();
        drag(h, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }], { step: 20 });
        if (h.outcome?.startsWith('encounter-')) armed++;
      }
      return armed / n;
    };
    const normal200 = rate(200, {});
    const reduced200 = rate(200, { encounters: 'reduced' });
    expect(Math.abs(normal200 - 0.5)).toBeLessThanOrEqual(0.05);
    expect(Math.abs(reduced200 - 0.2)).toBeLessThanOrEqual(0.05);
    // a regra de armar em si, em 20 000 sorteios
    const r = seededRand('armar');
    let a = 0;
    let b = 0;
    for (let i = 0; i < 20_000; i++) {
      if (r.float() < armChance(0.5, false, 0.2)) a++;
      if (r.float() < armChance(0.5, true, 0.2)) b++;
    }
    expect(Math.abs(a / 20_000 - 0.5)).toBeLessThan(0.01);
    expect(Math.abs(b / 20_000 - 0.2)).toBeLessThan(0.01);
  });

  it('"menos encontros" não tira o encontro FIXO (chance 1 da sala): 100/100 visitas disparam, com e sem a opção', () => {
    for (const prefs of [{}, { encounters: 'reduced' }]) {
      let fired = 0;
      for (let i = 0; i < 100; i++) {
        const h = start({ params: { encounters: ['A'], encounterChance: 1 }, config: { ...prefs }, seed: `fixo-${i}` });
        h.frame();
        drag(h, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }], { step: 20 });
        if (h.outcome === 'encounter-A') fired++;
      }
      expect(fired, JSON.stringify(prefs)).toBe(100);
    }
  });

  it('`params.ignore`: o objeto de ID ignorado não vale como convenção (o `!` girado cuja caixa cobre a sala)', () => {
    // uma "faixa diagonal" cuja caixa alinhada aos eixos cobre a sala inteira (o 827 do ep1)
    const objects = [...ROOM, box('!', 90, 90, 600, 400, { id: 'room/diag' })];
    const away = { x: 300, y: 300 }; // longe do L desenhado, dentro da caixa da faixa
    const open = start({ objects, params: { encounterChance: 0 } });
    open.frame();
    drag(open, [START1, { x: 300, y: 120 }, away], { release: false });
    expect(hot(open)).toEqual(away); // a caixa envolvente "abre" a sala
    const fixed = start({ objects, params: { encounterChance: 0, ignore: ['room/diag'] } });
    fixed.frame();
    drag(fixed, [START1, { x: 300, y: 120 }, away], { release: false });
    expect(hot(fixed)).toEqual(START1); // ignorada: só o L vale, sair dele volta ao início
    // vale para qualquer convenção: a chave ignorada não é pega nem some
    const noKey = start({ params: { encounterChance: 0, keys: 1, ignore: ['room/key'] } });
    noKey.frame();
    drag(noKey, [START1, { x: 400, y: 120 }], { release: false });
    expect(noKey.vars['maze_keys']).toEqual([]);
    expect(noKey.state('%').visible).toBe(true);
    expect(noKey.errors).toEqual([]);
  });

  it('variante `original`: a batalha sai pelo Choice do VBA (25/50/25); mesma semente = mesma batalha', () => {
    const pick = (config: Record<string, JsonValue>, seed: number): string | null => {
      const h = start({ params: { encounters: ['A', 'B', 'C'], encounterChance: 1 }, config, seed });
      h.frame();
      drag(h, [START1, { x: 480, y: 120 }, { x: 480, y: 300 }], { step: 20 });
      return h.outcome;
    };
    expect(pick({}, 42)).toBe(pick({}, 42));
    const c: Record<string, number> = {};
    for (let i = 0; i < 400; i++) {
      const o = pick({ variant: 'original', original: { battleChoice: 'vbaRound' } }, i) as string;
      c[o] = (c[o] ?? 0) + 1;
    }
    expect((c['encounter-B'] ?? 0) / 400).toBeGreaterThan(0.42); // meio ≈ 50 %
    expect((c['encounter-A'] ?? 0) / 400).toBeLessThan(0.33);
  });

  it('mouse sem botão (opção mouseFollow): só depois de passar pelo avatar; clique com portal ao alcance entra', () => {
    const host = start({ config: { mouseFollow: true }, params: { encounterChance: 0 } });
    host.frame();
    host.pointer(300, 300, false, false);
    host.frame();
    host.pointer(320, 300, false, false);
    host.frame();
    expect(hot(host)).toEqual(START1); // longe do avatar: nada
    host.pointer(START1.x, START1.y - 20, false, false); // passa pelo avatar: arma (relativo)
    host.frame();
    for (const p of walkRoute([START1, { x: 480, y: 120 }, { x: 480, y: 330 }, { x: 480, y: 380 }], 6)) {
      host.pointer(p.x, p.y - 20, false, false);
      host.frame();
    }
    expect(hot(host)).toEqual({ x: 480, y: 380 });
    expect(host.outcome).toBeNull();
    host.click();
    host.frame();
    expect(host.outcome).toBe('portal-2_1');
  });

  it('corredor fino (9 pt): no TOQUE, desviar 6 pt ainda vale (espessura 20); no MOUSE, volta ao início', () => {
    const thin: FakeObjectSpec[] = [
      box('!', 100, 100, 60, 60),
      box('!', 160, 125.5, 300, 9),
      box('$1', 125, 125, 10, 10),
      box('Galera', 0, 0, 58, 42),
      box('Local', 0, 0, 38, 38),
    ];
    for (const touch of [true, false]) {
      const host = startFakeModule(MODULE.module, { objects: thin, vars: VARS() });
      host.frame();
      drag(
        host,
        [
          { x: 130, y: 130 },
          { x: 200, y: 130 },
          { x: 300, y: 136 },
          { x: 400, y: 124 },
        ],
        { touch },
      );
      const h = hot(host);
      if (touch) expect(h.x).toBeCloseTo(400, 6);
      else expect(h).toEqual({ x: 130, y: 130 });
      expect(host.errors).toEqual([]);
    }
  });

  it('sala sem batalhas declaradas: encontros desligados com aviso; sala sem `!`/avatar = erro claro (pula)', () => {
    const host = start({ params: { encounterChance: 1 }, config: {} });
    host.frame();
    expect(host.logs.some((l) => l.includes('sem batalhas'))).toBe(true);
    drag(host, [START1, { x: 480, y: 120 }, { x: 480, y: 330 }]);
    expect(host.outcome).toBeNull();
    expect(() => startFakeModule(MODULE.module, { objects: ROOM.filter((o) => o.name !== '!') })).toThrow(/"!"/);
    expect(() => startFakeModule(MODULE.module, { objects: ROOM.filter((o) => o.name !== 'Local') })).toThrow(
      /"Local"/,
    );
    const soft = startFakeModule(MODULE.module, {
      objects: ROOM.filter((o) => !o.name.startsWith('$')),
      strict: false,
    });
    expect(soft.errors[0]).toMatch(/"\$1"/);
    soft.advance(0.1);
    expect(soft.outcome).toBe('skip');
  });

  it('parâmetros e config com tipo errado viram aviso (o módulo não quebra por um perfil malfeito)', () => {
    const host = start({
      params: { variant: 'x', room: 'a', keys: -1, encounterChance: 2, encounters: [1], ignore: 'x' } as never,
      config: { encounters: ['Amala1'], battles: 'x' } as never,
    });
    host.frame();
    for (const k of [
      'variant',
      'room',
      'keys',
      'encounterChance',
      'params.encounters',
      'params.ignore',
      'config encounters',
      'config battles',
    ])
      expect(
        host.logs.some((l) => l.includes(k)),
        k,
      ).toBe(true);
    expect(host.errors).toEqual([]);
  });
});

describe('maze — auditoria das salas contra o contrato com o perfil (G8)', () => {
  const goto = (slide: string): Action[] => [{ do: 'goto', slide }];
  const card = (onWin: Action[]): Challenge => ({
    title: 'Labirinto',
    module: 'maze',
    onWin,
    onLose: [{ do: 'retry' }],
  });
  // rede sintética de 3 salas: 10 ($1, portal 11.2, chave) ↔ 11 ($1, $2, portal 10.1, portal 11.1 da
  // própria sala, encontro) → 12 ($1, saída)
  const base = (): AuditRoom[] => [
    { id: 's10', pos: 10, names: ['Galera', 'Local', '!', '$1', '11.2', '%'] },
    { id: 's11', pos: 11, names: ['Galera', 'Local', '!', '$1', '$2', '10.1', '11.1', '12.1', '*'] },
    { id: 's12', pos: 12, names: ['Galera', 'Local', '!', '$1', 'TP FINAL', '%'] },
  ];
  const ok = (): AuditRoom[] => {
    const rooms = base();
    const mod = (pos: number, outcomes: Record<string, Action[]>): ModuleRef => ({
      module: 'maze',
      params: { variant: 'network', room: pos, keys: 2, encounters: ['A'], encounterChance: 1 },
      onWin: goto('fim'),
      onLose: [{ do: 'retry' }],
      outcomes: { 'encounter-A': [{ do: 'call', slide: 'batalha' }], ...outcomes },
    });
    (rooms[0] as AuditRoom).module = mod(10, { 'portal-11_2': goto('s11') });
    (rooms[1] as AuditRoom).module = mod(11, { 'portal-10_1': goto('s10'), 'portal-12_1': goto('s12') });
    (rooms[2] as AuditRoom).module = mod(12, {});
    for (const r of rooms) r.challenge = card(goto('fim'));
    return rooms;
  };
  /** Slide mínimo (só o que a auditoria lê: objetos com clique, avanço, entrada). */
  const slide = (id: string, extra: Partial<Slide> = {}): Slide =>
    ({ id, objects: [], advance: { onClick: false }, ...extra }) as unknown as Slide;
  const button = (id: string, click: Action[]): SceneObject =>
    ({ id, name: id, kind: 'shape', on: { click } }) as unknown as SceneObject;
  const setVar = (name: string, value: string): Action => ({ do: 'setVar', name, op: 'set', value });

  it('sala bem ligada = nenhum problema; portal da própria sala não precisa de resultado', () => {
    expect(auditMazeRooms(ok())).toEqual([]);
  });

  it('acusa sala sem módulo, params errados, portal sem resultado/destino errado e encontro sem call', () => {
    expect(auditMazeRooms(base())).toEqual([
      's10: sem Slide.module "maze"',
      's11: sem Slide.module "maze"',
      's12: sem Slide.module "maze"',
    ]);
    const rooms = ok();
    const r10 = (rooms[0] as AuditRoom).module as ModuleRef;
    const r11 = (rooms[1] as AuditRoom).module as ModuleRef;
    r10.params = { variant: 'network', room: 9, keys: 1 };
    delete r10.onLose;
    r11.outcomes = { 'portal-10_1': [{ do: 'goto', slide: 's12' }], 'encounter-A': [{ do: 'goto', slide: 'b' }] };
    expect(auditMazeRooms(rooms)).toEqual([
      's10: sem onLose (padrão do contrato: [retry])',
      's10: params.room = 9, esperado 10',
      's10: params.keys = 1, esperado 2',
      's11: resultado "portal-10_1" não leva à sala 10 (s10)',
      's11: falta o resultado "portal-12_1" (goto s12)',
      's11: resultado "encounter-A" sem call (a volta precisa de return)',
    ]);
    // portal para sala inexistente / sem o ponto de chegada; encontros sem batalhas
    const bad = ok();
    (bad[0] as AuditRoom).names = ['!', '$1', '13.1', '11.9', '%'];
    const m11 = (bad[1] as AuditRoom).module as ModuleRef;
    m11.params = { variant: 'network', room: 11, keys: 2 };
    expect(auditMazeRooms(bad)).toEqual([
      's10: portal 13.1: a sala 13 não existe',
      's10: portal 11.9: a sala 11 não tem $9',
      's10: falta o resultado "portal-11_9" (goto s11)',
      's11: sala com encontros sem batalhas (params.encounters / config.battles)',
    ]);
    // as batalhas podem vir do config do módulo
    expect(auditMazeRooms(bad, { battles: ['A'] }).some((m) => m.startsWith('s11'))).toBe(false);
  });

  it('cartão de reserva (challenge): obrigatório, sem outcomes, mesmo onWin; `!` girado só vale em params.ignore', () => {
    const rooms = ok();
    const [r10, r11, r12] = rooms as [AuditRoom, AuditRoom, AuditRoom];
    delete r10.challenge;
    r11.challenge = { ...card(goto('fim')), outcomes: { 'portal-10_1': goto('s10') } };
    r12.challenge = card(goto('outro'));
    r12.rotatedSafe = ['s12/diag'];
    expect(auditMazeRooms(rooms)).toEqual([
      's10: sem challenge (o cartão do modo história)',
      's11: challenge com outcomes (portal-10_1): o cartão mostraria botões internos',
      's12: challenge.onWin diferente do onWin do módulo (pular ≠ sair)',
      's12: "!" girado s12/diag fora de params.ignore (a caixa envolvente abre a sala)',
    ]);
    const fixed = ok();
    const f12 = fixed[2] as AuditRoom;
    f12.rotatedSafe = ['s12/diag'];
    (f12.module as ModuleRef).params = { ...(f12.module as ModuleRef).params, ignore: ['s12/diag'] };
    expect(auditMazeRooms(fixed)).toEqual([]);
  });

  it('variáveis declaradas com o tipo/escopo/valor inicial do contrato (restoreSave descarta as não declaradas)', () => {
    const decl: VariableDef[] = [
      { name: 'maze_spawn', type: 'number', initial: 1, scope: 'series' },
      { name: 'maze_keys', type: 'list', initial: [], scope: 'chapter', chapter: 'ep1' },
      { name: 'maze_used', type: 'list', initial: [], scope: 'chapter', chapter: 'ep1' },
      { name: 'maze_return', type: 'list', initial: [], scope: 'series' },
    ];
    expect(auditMazeRooms(ok(), { variables: decl, chapter: 'ep1' })).toEqual([]);
    expect(auditMazeRooms(ok(), { variables: [], chapter: 'ep1' })).toEqual(
      ['maze_spawn', 'maze_keys', 'maze_used', 'maze_return'].map(
        (n) => `variável ${n}: não declarada (restoreSave descarta; Carregar perderia o estado)`,
      ),
    );
    const wrong: VariableDef[] = [
      { name: 'maze_spawn', type: 'string', initial: '1', scope: 'series' },
      { name: 'maze_keys', type: 'list', initial: [], scope: 'series' },
      { name: 'maze_used', type: 'list', initial: [], scope: 'chapter', chapter: 'ep2' },
      { name: 'maze_return', type: 'list', initial: ['x'], scope: 'chapter', chapter: 'ep1' },
    ];
    expect(auditMazeRooms(ok(), { variables: wrong, chapter: 'ep1' })).toEqual([
      'variável maze_spawn: tipo string, esperado number',
      'variável maze_keys: escopo series, esperado chapter (ep1)',
      'variável maze_used: capítulo ep2, esperado ep1',
      'variável maze_return: valor inicial ["x"], esperado []',
      'variável maze_return: escopo chapter, esperado series',
    ]);
  });

  it('capítulo da rede: todo slide de FORA que leva a uma sala (avanço ou goto) grava o ponto de chegada e zera a volta', () => {
    const rooms = ok();
    const clear = setVar('maze_return', '[]');
    const intro = slide('intro', {
      advance: { onClick: false, afterMs: 500 },
      onEnter: [setVar('maze_spawn', '1'), clear],
    });
    const fim = slide('fim', { objects: [button('voltar', goto('s11'))] });
    const menu = slide('menu', { objects: [button('ir', [setVar('maze_spawn', '2'), clear, ...goto('s11')])] });
    const chapter = [intro, slide('s10'), slide('s11'), slide('s12'), fim, menu];
    expect(auditMazeRooms(rooms, { slides: chapter })).toEqual([
      'fim: leva à sala s11 sem gravar maze_spawn (entrada da rede)',
      'fim: leva à sala s11 sem zerar maze_return (entrada nova: ponto de volta velho)',
    ]);
    const noEntry = [{ ...intro, onEnter: [] }, ...chapter.slice(1, 4), menu];
    expect(auditMazeRooms(rooms, { slides: noEntry })).toEqual([
      'intro: leva à sala s10 sem gravar maze_spawn (entrada da rede)',
      'intro: leva à sala s10 sem zerar maze_return (entrada nova: ponto de volta velho)',
    ]);
    // grava o início mas não zera a volta (ou "zera" com outro valor): o ponto velho valeria na entrada nova
    const spawnOnly = [
      { ...intro, onEnter: [setVar('maze_spawn', '1'), setVar('maze_return', '[1]')] },
      ...chapter.slice(1, 4),
      menu,
    ];
    expect(auditMazeRooms(rooms, { slides: spawnOnly })).toEqual([
      'intro: leva à sala s10 sem zerar maze_return (entrada nova: ponto de volta velho)',
    ]);
    // labirinto SEM encontros: não há ponto de volta a zerar
    const calm = ok().map((r) => ({ ...r, names: r.names.filter((n) => n !== '*') }));
    const noClear = [{ ...intro, onEnter: [setVar('maze_spawn', '1')] }, ...chapter.slice(1, 4)];
    expect(auditMazeRooms(calm, { slides: noClear })).toEqual([]);
  });

  it('salas sorteadas (random): sem portais; encontro com call; destino aninhado em `if` conta', () => {
    const chain: Action[] = [{ do: 'if', cond: 'maze_dest == "x"', then: goto('x'), else: [] }];
    const room: AuditRoom = {
      id: 'r1',
      pos: 5,
      names: ['Galera', 'Local', '!', '$1', 'Porta', '*'],
      module: {
        module: 'maze',
        params: { variant: 'random', encounters: ['L'], encounterChance: 0.5 },
        onWin: chain,
        onLose: [{ do: 'retry' }],
        outcomes: { 'encounter-L': [{ do: 'if', cond: 'true', then: [{ do: 'call', slide: 'b' }] }] },
      },
      challenge: card(chain),
    };
    expect(auditMazeRooms([room])).toEqual([]);
    expect(auditMazeRooms([{ ...room, names: [...room.names, '3.1'] }])).toEqual([
      'r1: variant random com portais (3.1)',
    ]);
    // variáveis das sorteadas: a lista de usados em qualquer escopo, a volta e o destino da série
    expect(auditMazeRooms([room], { variables: [] })).toEqual([
      'variável maze_used: não declarada (restoreSave descarta; Carregar perderia o estado)',
      'variável maze_return: não declarada (restoreSave descarta; Carregar perderia o estado)',
      'variável maze_dest: não declarada (restoreSave descarta; Carregar perderia o estado)',
    ]);
  });

  it('capítulo das sorteadas: seta = setVar do destino + randomGoto SÓ de salas; nada de ação challenge; a porta leva a cada destino', () => {
    const chain: Action[] = [
      {
        do: 'if',
        cond: 'maze_dest == "x"',
        then: goto('x'),
        else: [{ do: 'if', cond: 'maze_dest == "y"', then: goto('y'), else: goto('mapa') }],
      },
    ];
    const roomOf = (id: string, pos: number): AuditRoom => ({
      id,
      pos,
      names: ['Galera', 'Local', '!', '$1', 'Porta'],
      module: { module: 'maze', params: { variant: 'random' }, onWin: chain, onLose: [{ do: 'retry' }] },
      challenge: card(chain),
    });
    const rooms = [roomOf('r1', 2), roomOf('r2', 3)];
    const draw: Action = { do: 'randomGoto', slides: ['r1', 'r2'] };
    const mapa = slide('mapa', {
      objects: [
        button('setaX', [setVar('maze_dest', '"x"'), draw]),
        button('setaY', [setVar('maze_dest', '"y"'), draw]),
      ],
    });
    expect(auditMazeRooms(rooms, { slides: [mapa, slide('r1'), slide('r2')] })).toEqual([]);
    const bad = slide('mapa', {
      objects: [
        button('setaX', [setVar('maze_dest', '"x"'), draw]),
        button('setaY', [draw]),
        button('setaZ', [setVar('maze_dest', '"z"'), { do: 'randomGoto', slides: ['r1', 'mapa'] }]),
        button('velha', [{ do: 'challenge', title: 'Labirinto', module: 'maze', onWin: [], onLose: [] }]),
      ],
    });
    expect(auditMazeRooms(rooms, { slides: [bad, slide('r1'), slide('r2')] })).toEqual([
      'mapa: ação challenge "maze" (roda o labirinto NESTE slide, sem objetos de sala)',
      'mapa: randomGoto das salas sem setVar maze_dest na mesma lista',
      'mapa: randomGoto sorteia slides que não são salas (mapa)',
      'r1: a porta (onWin) não leva ao destino z',
      'r2: a porta (onWin) não leva ao destino z',
    ]);
    expect(auditMazeRooms(rooms, { slides: [slide('mapa'), slide('r1'), slide('r2')] })).toEqual([
      'nenhuma ação leva às salas sorteadas (setVar maze_dest + randomGoto)',
    ]);
    // salas COM encontros: cada seta também zera o ponto de volta, na mesma lista (visita nova)
    const fight = rooms.map((r) => ({
      ...r,
      names: [...r.names, '*'],
      module: {
        ...(r.module as ModuleRef),
        params: { variant: 'random', encounters: ['L'] },
        outcomes: { 'encounter-L': [{ do: 'call', slide: 'b' }] },
      } as ModuleRef,
    }));
    const clear = setVar('maze_return', '[]');
    const good = slide('mapa', {
      objects: [
        button('setaX', [setVar('maze_dest', '"x"'), clear, draw]),
        button('setaY', [clear, setVar('maze_dest', '"y"'), draw]),
      ],
    });
    expect(auditMazeRooms(fight, { slides: [good, slide('r1'), slide('r2')] })).toEqual([]);
    const half = slide('mapa', {
      objects: [
        button('setaX', [setVar('maze_dest', '"x"'), clear, draw]),
        button('setaY', [setVar('maze_dest', '"y"'), draw]),
      ],
      onEnter: [clear], // zerar em OUTRA lista não vale para a seta
    });
    expect(auditMazeRooms(fight, { slides: [half, slide('r1'), slide('r2')] })).toEqual([
      'mapa: randomGoto das salas sem setVar maze_return = [] na mesma lista (visita nova)',
    ]);
  });
});
