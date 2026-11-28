/**
 * LABIRINTO DE HOVER — testes da G5 (dona deste arquivo), sobre dados SINTÉTICOS. A decisão (não é módulo:
 * regra de dados `hoverGoals` + o hover por arrasto do runtime) está em `src/hovermaze/rules.ts`; aqui:
 * a regra (`asHoverGoal`/`applyHoverGoals`), a classificação, o bot (busca em largura, traçado, 1º objeto
 * atingido), a régua de precisão do dedo (`tolerance.ts`) e o modelo do CURSOR DE TOQUE (`cursor.ts`, pedido 7 à
 * G7). Contra os slides REAIS (SUB ep3 e JANTAR, com o teste de toque do render): `hovermaze-real`.
 */
import type { Action, Rect, SceneObject, Slide } from '@vnbobo/format';
import { NotImplementedError } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  clearanceProbe,
  firstHit,
  pathLength,
  segmentClear,
  simplifyPath,
  solveHoverMaze,
  type MazeProbe,
} from '../src/hovermaze/bot.ts';
import { HOVERMAZE_BOT, HOVERMAZE_CURSOR } from '../src/hovermaze/config.ts';
import { createTouchCursor, fingerStrokes } from '../src/hovermaze/cursor.ts';
import {
  MODULE,
  applyHoverGoals,
  asHoverGoal,
  clickNavObjects,
  hasNavigation,
  hoverNavObjects,
  inZone,
  isHoverMazeSlide,
  navDestinations,
  startZoneRects,
} from '../src/hovermaze/index.ts';
import {
  MAZE_CELL,
  cellAt,
  cellKind,
  centreline,
  corridorBottleneck,
  dragSuccess,
  erodeWalls,
  mazeGrid,
  noisyDrag,
  noisyTrace,
  pathClearance,
  startCells,
  traceVerdict,
  wallDistance,
  type MazeGrid,
} from '../src/hovermaze/tolerance.ts';
import { seededRand } from '../src/kit/rng.ts';
import { startFakeModule } from '../src/testing/index.ts';

const box = (id: string, name: string, x: number, y: number, w: number, h: number, on?: object): SceneObject =>
  ({
    id,
    name,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#4472C4' },
    ...(on ? { on } : {}),
  }) as SceneObject;

const BACK: Action[] = [{ do: 'goto', slide: 'syn.s1' }];

/** Labirinto sintético: parede em tudo, corredor em L, alvo no fim, botão de sair fora do labirinto. */
function mazeSlide(): Slide {
  return {
    id: 'syn.s2',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    advance: { onClick: false },
    touch: { startZone: 'syn.s2/start' },
    objects: [
      box('syn.s2/wall', 'Parede', 0, 0, 200, 120, { hover: BACK }),
      box('syn.s2/a', 'Caminho 1', 10, 10, 20, 90),
      box('syn.s2/b', 'Caminho 2', 10, 80, 150, 20),
      box('syn.s2/start', 'Elipse 1', 10, 10, 20, 20),
      box('syn.s2/goal', 'Elipse 9', 140, 80, 20, 20, { click: [{ do: 'next' }] }),
      box('syn.s2/exit', 'Sair', 170, 0, 30, 20, { click: [{ do: 'goto', slide: 'syn.s0' }] }),
      {
        id: 'syn.s2/g',
        name: 'Grupo',
        kind: 'group',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        children: [box('syn.s2/g1', 'Elipse 9', 0, 0, 5, 5, { click: [{ do: 'goto', slide: 'syn.s3' }] })],
      } as SceneObject,
    ],
  } as Slide;
}

/** Sonda sintética: o objeto de HOVER mais de cima no ponto (caixas), ou null. */
function probeOf(slide: Slide): MazeProbe {
  const tops = slide.objects.filter((o) => o.kind !== 'group');
  return (x, y) => {
    for (let i = tops.length - 1; i >= 0; i--) {
      const o = tops[i] as SceneObject;
      if (x < o.x || x > o.x + o.w || y < o.y || y > o.y + o.h) continue;
      return o.on?.hover?.length ? o.id : null;
    }
    return null;
  };
}

const ZONE: Rect[] = [{ x: 10, y: 10, w: 20, h: 20 }];

describe('hovermaze (G5) — decisão: não é módulo', () => {
  it('o MODULE fica stub NÃO usado (nenhum projeto declara builtin:hovermaze; pedido ao arquiteto)', () => {
    expect(MODULE.status).toBe('stub');
    expect(MODULE.owner).toBe('G5');
    expect(() => startFakeModule(MODULE.module)).toThrow(NotImplementedError);
  });
});

describe('hovermaze — regra de dados (alvo: clique → hover por arrasto)', () => {
  it('destinos de navegação, inclusive aninhados (if, desafio)', () => {
    expect(navDestinations([{ do: 'goto', slide: 'a.s1' }])).toEqual(['a.s1']);
    expect(navDestinations([{ do: 'setVar', name: 'x', op: 'set', value: '1' }])).toEqual([]);
    expect(
      navDestinations([
        { do: 'if', cond: 'x', then: [{ do: 'next' }], else: [{ do: 'randomGoto', slides: ['a', 'b'] }] },
      ]),
    ).toEqual(['next', 'a', 'b']);
    expect(hasNavigation([{ do: 'message', text: 'oi' }])).toBe(false);
    expect(hasNavigation(undefined)).toBe(false);
  });

  it('asHoverGoal: o clique vira hover com hoverTouch drag; sem clique devolve o MESMO objeto (idempotente)', () => {
    const goal = box('s/1', 'Alvo', 0, 0, 10, 10, { click: [{ do: 'next' }] });
    const h = asHoverGoal(goal);
    expect(h).not.toBe(goal);
    expect(h.on).toEqual({ hover: [{ do: 'next' }], hoverTouch: 'drag' });
    expect(goal.on).toEqual({ click: [{ do: 'next' }] }); // não muda o original
    expect(asHoverGoal(h)).toBe(h);
    const plain = box('s/2', 'Nada', 0, 0, 1, 1);
    expect(asHoverGoal(plain)).toBe(plain);
  });

  it('applyHoverGoals: por nome (RegExp, em qualquer nível) e por ID; relata o que achou e o que não achou', () => {
    const slide = mazeSlide();
    const r = applyHoverGoals(slide, [/^Elipse 9$/, 'syn.s2/exit-que-nao-existe']);
    expect(r.found).toEqual(['syn.s2/goal', 'syn.s2/g1']);
    expect(r.changed).toEqual(['syn.s2/goal', 'syn.s2/g1']);
    expect(r.unmatched).toEqual(['syn.s2/exit-que-nao-existe']);
    // o original fica intacto; o botão de sair continua de clique
    expect(slide.objects[4]?.on).toEqual({ click: [{ do: 'next' }] });
    expect(clickNavObjects(r.slide).map((o) => o.id)).toEqual(['syn.s2/exit']);
    expect(hoverNavObjects(r.slide).map((o) => o.id)).toEqual(['syn.s2/wall', 'syn.s2/goal', 'syn.s2/g1']);
    // reaplicar (projeto já reimportado com a regra) não muda nada
    const again = applyHoverGoals(r.slide, ['syn.s2/goal']);
    expect(again.changed).toEqual([]);
    expect(again.found).toEqual(['syn.s2/goal']);
  });

  it('applyHoverGoals: RegExp com flag g (sem estado entre objetos) casa TODOS os de mesmo nome', () => {
    const g = /^Alvo$/g;
    const two = {
      ...mazeSlide(),
      objects: [
        box('syn.s2/a1', 'Alvo', 0, 0, 10, 10, { click: [{ do: 'next' }] }),
        box('syn.s2/a2', 'Alvo', 20, 0, 10, 10, { click: [{ do: 'next' }] }),
      ],
    } as Slide;
    const r = applyHoverGoals(two, [g]);
    expect(r.found).toEqual(['syn.s2/a1', 'syn.s2/a2']);
    expect(r.changed).toEqual(['syn.s2/a1', 'syn.s2/a2']);
    expect(r.unmatched).toEqual([]);
    expect(g.lastIndex).toBe(0);
  });

  it('isHoverMazeSlide: zona de início + hover que navega', () => {
    const slide = mazeSlide();
    expect(isHoverMazeSlide(slide)).toBe(true);
    const { touch: _t, ...noZone } = slide;
    void _t;
    expect(isHoverMazeSlide(noZone as Slide)).toBe(false);
    expect(isHoverMazeSlide({ ...slide, objects: slide.objects.slice(1) })).toBe(false);
  });

  it('zona de início: objeto(s) pela caixa medida, retângulo direto; bordas incluídas', () => {
    const bounds = (id: string): Rect | null => (id === 'a' ? { x: 0, y: 0, w: 10, h: 10 } : null);
    expect(startZoneRects('a', bounds)).toEqual([{ x: 0, y: 0, w: 10, h: 10 }]);
    expect(startZoneRects(['a', 'faltando'], bounds)).toHaveLength(1);
    expect(startZoneRects({ x: 1, y: 2, w: 3, h: 4 }, bounds)).toEqual([{ x: 1, y: 2, w: 3, h: 4 }]);
    expect(inZone([{ x: 0, y: 0, w: 10, h: 10 }], 10, 10)).toBe(true);
    expect(inZone([{ x: 0, y: 0, w: 10, h: 10 }], 10.01, 5)).toBe(false);
  });
});

describe('hovermaze — bot (busca em largura sobre a sonda de hover)', () => {
  const ruled = applyHoverGoals(mazeSlide(), ['syn.s2/goal']).slide;
  const probe = probeOf(ruled);
  const isGoal = (id: string): boolean => id === 'syn.s2/goal';

  it('acha o caminho da zona de início até o alvo SEM passar por parede (todo ponto amostrado é caminho)', () => {
    const sol = solveHoverMaze({ stage: { w: 200, h: 120 }, step: HOVERMAZE_BOT.stepPt, start: ZONE, probe, isGoal });
    const path = sol.paths.get('syn.s2/goal');
    expect(path).toBeDefined();
    expect(sol.startCells).toBeGreaterThan(0);
    expect(sol.walls).toEqual(new Set(['syn.s2/wall']));
    const pts = path?.points ?? [];
    expect(inZone(ZONE, pts[0]?.x ?? -1, pts[0]?.y ?? -1)).toBe(true);
    expect(probe(pts.at(-1)?.x ?? -1, pts.at(-1)?.y ?? -1)).toBe('syn.s2/goal');
    expect(pts.slice(0, -1).every((p) => probe(p.x, p.y) === null)).toBe(true);
    // o arrasto pelo traçado dispara o ALVO antes de qualquer parede (o que o runtime faria)
    expect(firstHit(pts, probe)?.id).toBe('syn.s2/goal');
    // comprimento de L: ~70 pt para baixo + ~110 pt para a direita (grade de 2 pt)
    expect(path?.length).toBeGreaterThan(150);
    expect(path?.length).toBeLessThan(200);
  });

  it('folga (clearance): perto da parede conta como parede; alvo no círculo não bloqueia; o traçado se afasta', () => {
    const isG = (id: string): boolean => id === 'syn.s2/goal';
    expect(clearanceProbe(probe, 0, isG)).toBe(probe);
    const c4 = clearanceProbe(probe, 4, isG);
    // corredor vertical x 10..30: no meio, livre; a 2 pt da borda, a parede encosta
    expect(c4(20, 50)).toBeNull();
    expect(c4(12, 50)).toBe('syn.s2/wall');
    expect(probe(12, 50)).toBeNull();
    // no centro do alvo: o alvo; ao lado do alvo (dentro do corredor), o alvo no círculo não bloqueia
    expect(c4(150, 90)).toBe('syn.s2/goal');
    expect(c4(136, 90)).toBeNull();
    const sol = solveHoverMaze({ stage: { w: 200, h: 120 }, step: 2, start: ZONE, probe, isGoal: isG, clearance: 4 });
    const pts = sol.paths.get('syn.s2/goal')?.points ?? [];
    expect(pts.length).toBeGreaterThan(0);
    // todo ponto do traçado (menos o último, dentro do alvo) tem 4 pt de caminho em volta
    expect(pts.slice(0, -1).every((p) => c4(p.x, p.y) === null)).toBe(true);
    expect(firstHit(simplifyPath(pts, c4), probe)?.id).toBe('syn.s2/goal');
  });

  it('stopAfter: a busca para quando achou os alvos pedidos (explora menos)', () => {
    const base = { stage: { w: 200, h: 120 }, step: 2, start: ZONE, probe, isGoal };
    const all = solveHoverMaze(base);
    const early = solveHoverMaze({ ...base, stopAfter: 1 });
    expect(early.paths.get('syn.s2/goal')?.points).toEqual(all.paths.get('syn.s2/goal')?.points);
    expect(early.cells.length).toBeLessThan(all.cells.length);
  });

  it('puxar o barbante: menos pontos, cada reta toda em caminho, mesmo 1º objeto atingido', () => {
    const sol = solveHoverMaze({ stage: { w: 200, h: 120 }, step: 2, start: ZONE, probe, isGoal });
    const pts = sol.paths.get('syn.s2/goal')?.points ?? [];
    const simple = simplifyPath(pts, probe);
    expect(simple.length).toBeLessThan(pts.length / 10);
    for (let i = 1; i < simple.length - 1; i++)
      expect(segmentClear(simple[i - 1] as never, simple[i] as never, probe)).toBe(true);
    expect(firstHit(simple, probe)?.id).toBe('syn.s2/goal');
    expect(pathLength(simple)).toBeLessThanOrEqual(pathLength(pts) + 1e-9);
  });

  it('arrastar em linha reta para fora do caminho encosta na PAREDE (volta ao início)', () => {
    const hit = firstHit(
      [
        { x: 20, y: 20 },
        { x: 120, y: 20 },
      ],
      probe,
    );
    expect(hit?.id).toBe('syn.s2/wall');
    expect(hit?.at.x).toBeGreaterThan(30);
    expect(hit?.at.x).toBeLessThan(32);
  });

  it('alvo isolado (sem caminho até ele) não é alcançado; zona de início toda em parede = nenhuma célula', () => {
    const cut = { ...ruled, objects: ruled.objects.filter((o) => o.id !== 'syn.s2/b') };
    const sol = solveHoverMaze({ stage: { w: 200, h: 120 }, step: 2, start: ZONE, probe: probeOf(cut), isGoal });
    expect(sol.paths.size).toBe(0);
    const none = solveHoverMaze({
      stage: { w: 200, h: 120 },
      step: 2,
      start: [{ x: 50, y: 30, w: 10, h: 10 }],
      probe,
      isGoal,
    });
    expect(none.startCells).toBe(0);
    expect(none.cells).toHaveLength(0);
  });

  it('sem a regra (alvo de CLIQUE), a sonda de hover vê o alvo como caminho: o arrasto não dispara nada', () => {
    const raw = mazeSlide();
    const p = probeOf(raw);
    const sol = solveHoverMaze({ stage: { w: 200, h: 120 }, step: 2, start: ZONE, probe: p, isGoal });
    expect(sol.paths.size).toBe(0);
    // ...e as células alcançadas cobrem o alvo de clique (é o que o teste real usa para achar os alvos)
    expect(sol.cells.some((c) => c.x >= 140 && c.x <= 160 && c.y >= 80 && c.y <= 100)).toBe(true);
  });
});

describe('hovermaze — precisão exigida de um dedo (grade, gargalo, traçado pelo meio, arrasto com erro)', () => {
  const STAGE = { w: 300, h: 100 };
  const isGoal = (id: string): boolean => id === 'alvo';
  /**
   * Corredor reto horizontal (centro y = 50, largura `w`), alvo no fim (x ≥ 260) e, opcional, um GARGALO de
   * largura `neck` em x 140–160 ou um muro inteiro em x 148–152 (`blocked`).
   */
  const corridor =
    (w: number, opts: { neck?: number; blocked?: boolean } = {}): MazeProbe =>
    (x, y) => {
      const half = (opts.neck !== undefined && x >= 140 && x <= 160 ? opts.neck : w) / 2;
      if (opts.blocked && x >= 148 && x <= 152) return 'parede';
      if (Math.abs(y - 50) > half) return 'parede';
      return x >= 260 ? 'alvo' : null;
    };
  const zoneOf = (w: number): Rect[] => [{ x: 0, y: 50 - w / 2, w: 20, h: w }];
  const setup = (probe: MazeProbe, w: number): { g: MazeGrid; d: Float64Array; starts: number[] } => {
    const g = mazeGrid(STAGE, 2, probe, isGoal);
    return { g, d: wallDistance(g), starts: startCells(g, zoneOf(w)) };
  };

  it('grade: caminho/parede/alvo nos nós; fora da grade = caminho; distância até a parede EXATA (euclidiana)', () => {
    const { g, d } = setup(corridor(20), 20);
    expect(g.cols).toBe(151);
    expect(g.rows).toBe(51);
    expect(cellKind(g, 100, 50)).toBe(MAZE_CELL.path);
    expect(cellKind(g, 100, 10)).toBe(MAZE_CELL.wall);
    expect(cellKind(g, 280, 50)).toBe(MAZE_CELL.goal);
    expect(cellKind(g, -50, 50)).toBe(MAZE_CELL.path);
    expect(cellAt(g, 999, 50)).toBe(-1);
    // nó do meio: a parede mais próxima é o nó y = 62 (12 pt); o nó da borda (y = 60) está a 2 pt
    expect(d[cellAt(g, 100, 50)]).toBe(12);
    expect(d[cellAt(g, 100, 60)]).toBe(2);
    expect(d[cellAt(g, 100, 70)]).toBe(0);
    // uma parede só no centro de uma grade 11×11: o canto está a √50 células
    const one: MazeGrid = { step: 2, cols: 11, rows: 11, cells: new Uint8Array(121) };
    one.cells[60] = MAZE_CELL.wall;
    const d1 = wallDistance(one);
    expect(d1[0]).toBeCloseTo(Math.sqrt(50) * 2, 9);
    expect(d1[60]).toBe(0);
    expect(d1[61]).toBe(2);
    // sem parede nenhuma: tudo infinito
    expect(wallDistance({ step: 2, cols: 3, rows: 3, cells: new Uint8Array(9) })[4]).toBe(Infinity);
  });

  it('gargalo: a folga do trecho mais estreito do MELHOR caminho; sem caminho = 0', () => {
    const wide = setup(corridor(20), 20);
    const bw = corridorBottleneck(wide.g, wide.d, wide.starts);
    expect(bw).toBeGreaterThanOrEqual(10);
    expect(bw).toBeLessThanOrEqual(12);
    const neck = setup(corridor(20, { neck: 8 }), 20);
    const bn = corridorBottleneck(neck.g, neck.d, neck.starts);
    expect(bn).toBeGreaterThanOrEqual(4);
    expect(bn).toBeLessThanOrEqual(6);
    const shut = setup(corridor(20, { blocked: true }), 20);
    expect(corridorBottleneck(shut.g, shut.d, shut.starts)).toBe(0);
    expect(centreline(shut.g, shut.d, shut.starts)).toBeNull();
    expect(corridorBottleneck(wide.g, wide.d, [])).toBe(0);
  });

  it('traçado pelo MEIO: fica no centro do corredor (também na curva) e termina no centro do alvo', () => {
    const { g, d, starts } = setup(corridor(20), 20);
    const path = centreline(g, d, starts) ?? [];
    expect(path.length).toBeGreaterThan(250);
    expect(Math.max(...path.map((p) => Math.abs(p.y - 50)))).toBeLessThanOrEqual(1);
    expect(path.at(-1)?.x).toBeCloseTo(280, 0);
    expect(path.at(-1)?.y).toBeCloseTo(50, 0);
    expect(pathClearance(g, d, path)).toBeGreaterThanOrEqual(11);
    // curva em L (corredor de 40 pt): quem corta a quina passa a 0 pt da parede; o traçado fica a ≥ 16 pt
    const L: MazeProbe = (x, y) => {
      const inH = y >= 30 && y <= 70 && x <= 200;
      const inV = x >= 160 && x <= 200 && y >= 30;
      if (!inH && !inV) return 'parede';
      return y >= 190 ? 'alvo' : null;
    };
    const gl = mazeGrid({ w: 220, h: 220 }, 2, L, isGoal);
    const dl = wallDistance(gl);
    const pl = centreline(gl, dl, startCells(gl, [{ x: 0, y: 30, w: 20, h: 40 }])) ?? [];
    expect(pl.length).toBeGreaterThan(0);
    expect(pathClearance(gl, dl, pl)).toBeGreaterThanOrEqual(16);
    expect(cellKind(gl, pl.at(-1)?.x ?? -1, pl.at(-1)?.y ?? -1)).toBe(MAZE_CELL.goal);
  });

  it('arrasto com erro (semente): sem erro chega; erro pequeno × corredor chega sempre; erro grande bate; mesma semente = mesmo número', () => {
    const { g, d, starts } = setup(corridor(20), 20);
    const path = centreline(g, d, starts) ?? [];
    expect(noisyDrag(g, path, { sigma: 0 }, seededRand(1))).toBe('goal');
    const rate = (sigma: number, seed = 'g5'): number => dragSuccess(g, path, { sigma }, 200, seededRand(seed));
    const rates = [0.5, 1, 2, 4, 6, 10].map((s) => rate(s));
    expect(rates[0]).toBe(1);
    expect(rates[1]).toBe(1);
    expect(rates[5]).toBeLessThan(0.2);
    for (let i = 1; i < rates.length; i++) expect(rates[i]).toBeLessThanOrEqual((rates[i - 1] as number) + 1e-9);
    expect(rate(4, 'outra')).toBe(rate(4, 'outra'));
    // o mesmo erro num corredor com gargalo de 8 pt: passa MENOS
    const neck = setup(corridor(20, { neck: 8 }), 20);
    const pn = centreline(neck.g, neck.d, neck.starts) ?? [];
    expect(dragSuccess(neck.g, pn, { sigma: 2 }, 200, seededRand('g5'))).toBeLessThan(rate(2));
    // acabou o traçado sem alvo nem parede = 'end'
    expect(noisyDrag(g, path.slice(0, 50), { sigma: 0 }, seededRand(1))).toBe('end');
  });

  it('tolerância de toque (proposta): parede só conta longe da borda — a fina SOME, a grossa fica', () => {
    const bands: MazeProbe = (_x, y) => ((y >= 30 && y <= 34) || (y >= 60 && y <= 90) ? 'parede' : null);
    const g = mazeGrid({ w: 40, h: 100 }, 2, bands, isGoal);
    expect(erodeWalls(g, 0)).toBe(g);
    const e = erodeWalls(g, 4);
    expect([30, 32, 34].map((y) => cellKind(e, 10, y))).toEqual([0, 0, 0]);
    expect(cellKind(e, 10, 60)).toBe(MAZE_CELL.path);
    expect(cellKind(e, 10, 76)).toBe(MAZE_CELL.wall);
    expect([30, 32, 34].map((y) => cellKind(g, 10, y))).toEqual([1, 1, 1]); // o original intacto
    // no corredor, a tolerância alarga o gargalo em ~t
    const { g: gc, starts } = setup(corridor(20, { neck: 8 }), 20);
    const before = corridorBottleneck(gc, wallDistance(gc), starts);
    const ec = erodeWalls(gc, 4);
    expect(corridorBottleneck(ec, wallDistance(ec), startCells(ec, zoneOf(20)))).toBeGreaterThanOrEqual(before + 4);
  });
});

describe('hovermaze — cursor de toque (modelo do pedido 7) e o trajeto com erro', () => {
  const STAGE = { w: 300, h: 100 };
  const isGoal = (id: string): boolean => id === 'alvo';
  /** Corredor reto de largura `w` (centro y = 50), alvo em x ≥ 260. */
  const corridor =
    (w: number): MazeProbe =>
    (x, y) => {
      if (Math.abs(y - 50) > w / 2) return 'parede';
      return x >= 260 ? 'alvo' : null;
    };

  it('o cursor anda gain × Δdedo; descer/levantar não move; o arrasto seguinte continua DELE; preso no palco', () => {
    const c = createTouchCursor({ x: 10, y: 50 }, { gain: 0.25, stage: STAGE });
    expect([c.x, c.y, c.pressed]).toEqual([10, 50, false]);
    // sem dedo, arrastar não faz nada
    expect(c.drag({ x: 500, y: 500 })).toEqual({ from: { x: 10, y: 50 }, to: { x: 10, y: 50 } });
    // o dedo desce LONGE do cursor (qualquer lugar): o cursor fica
    c.press({ x: 200, y: 80 });
    expect([c.x, c.y, c.pressed]).toEqual([10, 50, true]);
    expect(c.drag({ x: 240, y: 80 })).toEqual({ from: { x: 10, y: 50 }, to: { x: 20, y: 50 } });
    c.release();
    // levanta, desce noutro lugar e arrasta: continua do cursor (sem "teletransporte" para o dedo)
    c.press({ x: 0, y: 0 });
    expect([c.x, c.y]).toEqual([20, 50]);
    expect(c.drag({ x: 8, y: -4 })).toEqual({ from: { x: 20, y: 50 }, to: { x: 22, y: 49 } });
    // preso no palco
    c.drag({ x: -10_000, y: 10_000 });
    expect([c.x, c.y]).toEqual([0, 100]);
    // troca de slide: volta ao centro da zona e solta o dedo
    c.reset({ x: 15, y: 40 });
    expect([c.x, c.y, c.pressed]).toEqual([15, 40, false]);
    expect(() => createTouchCursor({ x: 0, y: 0 }, { gain: 0, stage: STAGE })).toThrow(RangeError);
    expect(() => createTouchCursor({ x: 0, y: 0 }, { gain: 1.5, stage: STAGE })).toThrow(RangeError);
    expect(HOVERMAZE_CURSOR.gain).toBeGreaterThan(0);
    expect(HOVERMAZE_CURSOR.gain).toBeLessThanOrEqual(1);
    expect(HOVERMAZE_CURSOR.minSizePx).toBeGreaterThanOrEqual(44);
  });

  it('traços do dedo (touchpad): reproduzidos no cursor devolvem o trajeto; o dedo fica na área; ganho menor = mais traços', () => {
    const path = Array.from({ length: 251 }, (_, i) => ({ x: 10 + i, y: 50 + 10 * Math.sin(i / 20) }));
    const area = { box: { x: 0, y: 0, w: 200, h: 120 }, anchor: { x: 100, y: 60 } };
    const replay = (gain: number): { strokes: number; maxErr: number; inBox: boolean } => {
      const strokes = fingerStrokes(path, gain, area);
      const c = createTouchCursor(path[0] as { x: number; y: number }, { gain, stage: STAGE });
      const trail: { x: number; y: number }[] = [{ x: c.x, y: c.y }];
      let inBox = true;
      for (const s of strokes) {
        c.press(s[0] as { x: number; y: number });
        for (const f of s.slice(1)) {
          inBox &&= f.x >= 0 && f.x <= 200 && f.y >= 0 && f.y <= 120;
          trail.push(c.drag(f).to);
        }
        c.release();
      }
      expect(trail.length).toBe(path.length);
      const maxErr = Math.max(...trail.map((p, i) => Math.hypot(p.x - (path[i]?.x ?? 0), p.y - (path[i]?.y ?? 0))));
      return { strokes: strokes.length, maxErr, inBox };
    };
    const g1 = replay(1);
    const g4 = replay(0.25);
    expect(g1.maxErr).toBeLessThan(1e-9);
    expect(g4.maxErr).toBeLessThan(1e-9);
    expect(g1.inBox && g4.inBox).toBe(true);
    // o dedo recomeça no CENTRO de uma caixa de 200: 100 pt por traço → 250 pt de dedo = 3 traços; com ganho 1/4,
    // 1 000 pt de dedo = 10
    expect(g1.strokes).toBe(3);
    expect(g4.strokes).toBe(10);
    expect(() => fingerStrokes(path, 0.25, { ...area, anchor: { x: 500, y: 60 } })).toThrow(RangeError);
    expect(() =>
      fingerStrokes(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
        0.25,
        area,
      ),
    ).toThrow(RangeError);
  });

  it('trajeto com erro = mesmo sorteio do arrasto com erro (mesma semente, mesma previsão); a grade decide', () => {
    const g = mazeGrid(STAGE, 2, corridor(16), isGoal);
    const path = centreline(g, wallDistance(g), startCells(g, [{ x: 0, y: 42, w: 20, h: 16 }])) ?? [];
    expect(path.length).toBeGreaterThan(200);
    let goals = 0;
    for (let t = 0; t < 60; t++) {
      const noise = { sigma: 1 + (t % 6) };
      const verdict = noisyDrag(g, path, noise, seededRand(`t${t}`));
      const trace = noisyTrace(path, noise, seededRand(`t${t}`));
      expect(trace.length).toBe(path.length);
      expect(traceVerdict(g, trace)).toBe(verdict);
      if (verdict === 'goal') goals++;
    }
    expect(goals).toBeGreaterThan(0);
    expect(goals).toBeLessThan(60);
    expect(noisyTrace(path, { sigma: 0 }, seededRand(1))).toEqual(path);
    expect(traceVerdict(g, [{ x: 100, y: 50 }])).toBe('end');
  });

  it('o ganho divide a exigência: o mesmo dedo (σ em pt do dedo) que bate no corredor estreito passa pelo cursor', () => {
    const g = mazeGrid(STAGE, 2, corridor(10), isGoal);
    const path = centreline(g, wallDistance(g), startCells(g, [{ x: 0, y: 45, w: 20, h: 10 }])) ?? [];
    const finger = 6; // σ do dedo (pt): no ponto do hover, erro = σ; pelo cursor, erro = gain × σ
    const direct = dragSuccess(g, path, { sigma: finger }, 200, seededRand('dedo'));
    const cursor = dragSuccess(g, path, { sigma: HOVERMAZE_CURSOR.gain * finger }, 200, seededRand('dedo'));
    expect(direct).toBeLessThan(0.1);
    expect(cursor).toBeGreaterThan(0.95);
  });
});
