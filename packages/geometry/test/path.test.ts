import type { PathCommand } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { commandsToSvgPath } from '../src/index.ts';
import { formatNumber, ooxmlArc, parametricAngle } from '../src/path.ts';
import {
  ellipsePointVisual,
  ellipseResidual,
  parsePath,
  sampleSeg,
  svgArcCenter,
  type Ellipse,
  type Pt,
} from './helpers/svg.ts';

const TOL = 0.01;

/** Amostras de todos os segmentos de um `d`. */
function samples(d: string, n = 32): Pt[] {
  return parsePath(d).flatMap((s) => sampleSeg(s, n));
}

/** Ângulo visual (graus) de um ponto em relação ao centro da elipse. */
function visualDeg(e: Ellipse, p: Pt): number {
  return (Math.atan2(p[1] - e.cy, p[0] - e.cx) * 180) / Math.PI;
}

/**
 * Confere um arcTo OOXML isolado: começa em `start`, o centro é deduzido pela forma polar
 * (ponto inicial no ângulo VISUAL stAng), todas as amostras ficam na elipse e o ângulo visual
 * anda monotonicamente de stAng até stAng + swAng.
 */
function checkArc(start: Pt, wR: number, hR: number, stAng: number, swAng: number): void {
  // Centro de referência: o ponto inicial está no ângulo visual stAng.
  const probe = ellipsePointVisual({ cx: 0, cy: 0, a: wR, b: hR }, stAng);
  const e: Ellipse = { cx: start[0] - probe[0], cy: start[1] - probe[1], a: wR, b: hR };
  const d = commandsToSvgPath(
    [
      ['M', start[0], start[1]],
      ['A', wR, hR, stAng, swAng],
    ],
    1000,
    1000,
    1000,
    1000,
  );
  const segs = parsePath(d);
  const pts = segs.flatMap((s) => sampleSeg(s, 64));
  for (const p of pts) expect(ellipseResidual(e, p)).toBeLessThan(TOL);
  // Ponto final no ângulo visual stAng + swAng.
  const last = segs[segs.length - 1] as { to: Pt };
  const expectedEnd = ellipsePointVisual(e, stAng + swAng);
  expect(Math.abs(last.to[0] - expectedEnd[0])).toBeLessThan(TOL);
  expect(Math.abs(last.to[1] - expectedEnd[1])).toBeLessThan(TOL);
  // Varredura monotônica no sentido certo, cobrindo |swAng|.
  let travelled = 0;
  for (let i = 1; i < pts.length; i++) {
    let step = visualDeg(e, pts[i] as Pt) - visualDeg(e, pts[i - 1] as Pt);
    step -= 360 * Math.round(step / 360);
    expect(step * Math.sign(swAng)).toBeGreaterThanOrEqual(-1e-6);
    travelled += step;
  }
  expect(travelled).toBeCloseTo(swAng, 1);
  // Cada pedaço SVG tem no máximo 90°.
  for (const s of segs)
    if (s.c === 'A') expect(Math.abs(svgArcCenter(s).dtheta)).toBeLessThanOrEqual(Math.PI / 2 + 1e-3);
}

describe('commandsToSvgPath — linhas e curvas', () => {
  it('retângulo no próprio espaço', () => {
    const cmds: PathCommand[] = [['M', 0, 0], ['L', 100, 0], ['L', 100, 50], ['L', 0, 50], ['Z']];
    expect(commandsToSvgPath(cmds, 100, 50, 100, 50)).toBe('M0,0 L100,0 L100,50 L0,50 Z');
  });

  it('escala do espaço do caminho para a caixa (não uniforme)', () => {
    const cmds: PathCommand[] = [
      ['M', 0, 100],
      ['L', 100, 0],
      ['C', 150, 0, 200, 50, 200, 100],
      ['Q', 100, 200, 0, 100],
      ['Z'],
    ];
    expect(commandsToSvgPath(cmds, 200, 100, 50, 300)).toBe('M0,300 L25,0 C37.5,0 50,150 50,300 Q25,600 0,300 Z');
  });

  it('caminho em EMU (custGeom) escalado para pt', () => {
    const cmds: PathCommand[] = [
      ['M', 0, 0],
      ['L', 1270000, 635000],
    ];
    expect(commandsToSvgPath(cmds, 1270000, 635000, 100, 50)).toBe('M0,0 L100,50');
  });

  it('pathW/pathH ≤ 0 = sem escala', () => {
    expect(
      commandsToSvgPath(
        [
          ['M', 1, 2],
          ['L', 3, 4],
        ],
        0,
        0,
        10,
        10,
      ),
    ).toBe('M1,2 L3,4');
  });

  it('caminho que não começa com M ganha M no ponto atual (0,0)', () => {
    expect(commandsToSvgPath([['L', 10, 10]], 10, 10, 10, 10)).toBe('M0,0 L10,10');
  });

  it('depois de Z o ponto atual volta ao início do subcaminho', () => {
    const d = commandsToSvgPath([['M', 10, 10], ['L', 20, 10], ['Z'], ['A', 5, 5, 180, 90]], 100, 100, 100, 100);
    // Arco a partir de (10,10) no ângulo 180° → centro (15,10) → fim (15,5).
    expect(d).toBe('M10,10 L20,10 Z A5,5 0 0 1 15,5');
  });

  it('close de subcaminho vazio é omitido (accentCallout* do padrão: moveTo, close, lnTo)', () => {
    expect(commandsToSvgPath([['M', 5, 0], ['Z'], ['L', 5, 50]], 10, 50, 10, 50)).toBe('M5,0 L5,50');
    expect(commandsToSvgPath([['M', 0, 0], ['L', 1, 1], ['Z'], ['Z']], 1, 1, 1, 1)).toBe('M0,0 L1,1 Z');
  });

  it('formata com até 3 casas, sem -0', () => {
    expect(formatNumber(1 / 3)).toBe('0.333');
    expect(formatNumber(-0.0001)).toBe('0');
    expect(formatNumber(2)).toBe('2');
    expect(formatNumber(-12.3456)).toBe('-12.346');
  });

  it('lista vazia → d vazio', () => {
    expect(commandsToSvgPath([], 10, 10, 10, 10)).toBe('');
  });
});

describe('commandsToSvgPath — arcTo OOXML vs amostragem numérica (erro < 0,01 pt)', () => {
  it('círculo: quarto, meia volta, volta inteira e mais de uma volta', () => {
    checkArc([100, 50], 50, 50, 0, 90);
    checkArc([100, 50], 50, 50, 0, 180);
    checkArc([100, 50], 50, 50, 0, 360);
    checkArc([100, 50], 50, 50, 30, 400);
  });

  it('elipse com ângulos fora dos eixos (ângulo VISUAL ≠ paramétrico)', () => {
    checkArc([300, 200], 120, 40, 30, 120);
    checkArc([300, 200], 40, 120, -60, 200);
    checkArc([300, 200], 200, 30, 10, -250);
    checkArc([300, 200], 75, 25, 359, 2);
  });

  it('varredura negativa (anti-horário)', () => {
    checkArc([0, 0], 30, 60, 90, -90);
    checkArc([0, 0], 30, 60, 45, -300);
  });

  it('volta inteira fecha no ponto de partida e passa pelos 4 extremos', () => {
    const d = commandsToSvgPath(
      [
        ['M', 100, 50],
        ['A', 50, 25, 0, 360],
      ],
      200,
      100,
      200,
      100,
    );
    expect(d).toBe('M100,50 A50,25 0 0 1 50,75 A50,25 0 0 1 0,50 A50,25 0 0 1 50,25 A50,25 0 0 1 100,50');
  });

  it('o ponto inicial no ângulo visual: ponto (cx + a·cos t, cy + b·sin t) com t = atan2(a·sin θ, b·cos θ)', () => {
    // Elipse 2:1, θ = 45° visual → o ponto está na diagonal a partir do centro.
    const arc = ooxmlArc(0, 0, 100, 50, 45, 90);
    const dx = 0 - arc.cx;
    const dy = 0 - arc.cy;
    expect(Math.atan2(dy, dx)).toBeCloseTo(Math.PI / 4, 10);
    // E o fim no visual 135°.
    expect(Math.atan2(arc.y - arc.cy, arc.x - arc.cx)).toBeCloseTo((3 * Math.PI) / 4, 10);
  });

  it('parametricAngle mantém o quadrante e as voltas', () => {
    for (const deg of [-400, -135, -90, 0, 10, 89, 90, 91, 180, 269, 271, 360, 725]) {
      const th = (deg * Math.PI) / 180;
      const t = parametricAngle(th, 3, 1);
      expect(Math.abs(t - th)).toBeLessThan(Math.PI / 2);
      if (deg % 90 === 0) expect(t).toBeCloseTo(th, 12);
    }
    expect(parametricAngle(1, 5, 5)).toBe(1);
    expect(parametricAngle(1, 0, 5)).toBe(1);
  });

  it('escala não uniforme preserva o arco (ponto final na elipse escalada)', () => {
    // Caminho 6×6 (como os flowCharts do padrão) desenhado numa caixa 300×60.
    const d = commandsToSvgPath(
      [
        ['M', 0, 1],
        ['A', 3, 1, 180, -180],
      ],
      6,
      6,
      300,
      60,
    );
    const e: Ellipse = { cx: 150, cy: 10, a: 150, b: 10 };
    for (const p of samples(d)) expect(ellipseResidual(e, p)).toBeLessThan(TOL);
    expect(d.endsWith(' 300,10')).toBe(true);
  });

  it('raio zero (os dois) não sai do lugar; raio zero em um eixo vira linha', () => {
    expect(
      commandsToSvgPath(
        [
          ['M', 5, 5],
          ['A', 0, 0, 90, 90],
          ['L', 10, 5],
        ],
        20,
        20,
        20,
        20,
      ),
    ).toBe('M5,5 L10,5');
    // Elipse achatada (largura 0): metade de cima → desce reto 2·hR.
    expect(
      commandsToSvgPath(
        [
          ['M', 5, 0],
          ['A', 0, 10, 270, 180],
        ],
        20,
        20,
        20,
        20,
      ),
    ).toBe('M5,0 L5,10 L5,20');
  });

  it('raio negativo inverte o sentido do pedaço SVG (continua contínuo)', () => {
    const d = commandsToSvgPath(
      [
        ['M', 0, 0],
        ['A', -10, 10, 0, 90],
      ],
      100,
      100,
      100,
      100,
    );
    const arc = ooxmlArc(0, 0, -10, 10, 0, 90);
    const segs = parsePath(d);
    const a = segs[1];
    expect(a?.c).toBe('A');
    if (a?.c === 'A') {
      const c = svgArcCenter(a);
      expect(c.cx).toBeCloseTo(arc.cx, 3);
      expect(c.cy).toBeCloseTo(arc.cy, 3);
    }
  });

  it('varredura absurda (XML malformado) é limitada a 10 voltas, com o mesmo ponto final', () => {
    const huge = ooxmlArc(100, 50, 50, 25, 30, 1e12 + 45);
    const same = ooxmlArc(100, 50, 50, 25, 30, 3600 + ((1e12 + 45) % 360));
    // < 3 960° → no máximo 44 cruzamentos de eixo + início + fim.
    expect(huge.ts.length).toBeLessThanOrEqual(46);
    expect(huge.x).toBeCloseTo(same.x, 9);
    expect(huge.y).toBeCloseTo(same.y, 9);
    expect(
      commandsToSvgPath(
        [
          ['M', 100, 50],
          ['A', 50, 25, 30, -1e15],
        ],
        200,
        100,
        200,
        100,
      ).length,
    ).toBeLessThan(2000);
  });

  it('varredura zero não emite nada', () => {
    expect(
      commandsToSvgPath(
        [
          ['M', 1, 1],
          ['A', 5, 5, 0, 0],
        ],
        10,
        10,
        10,
        10,
      ),
    ).toBe('M1,1');
  });
});
