import { readFileSync } from 'node:fs';
import { validateSlide, type CustomGeometry } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  evaluateCustomGeometry,
  GeometryFormulaError,
  resolveGeometry,
  type OoxmlCustomGeometrySource,
} from '../src/index.ts';
import { ellipseResidual, parsePath, sampleSeg } from './helpers/svg.ts';

const W = 1_000_000; // EMU
const H = 500_000;

/** custGeom sintético com guias de vários operadores (nada de conteúdo real). */
const SOURCE: OoxmlCustomGeometrySource = {
  avLst: [{ name: 'adj', fmla: 'val 30000' }],
  gdLst: [
    { name: 'k', fmla: '*/ w adj 100000' }, // 0,3·w
    { name: 'x2', fmla: '+- r 0 k' }, // w − k
    { name: 'sel', fmla: '?: adj k 0' }, // adj > 0 → k
    { name: 'ang', fmla: 'at2 w h' }, // ângulo da diagonal (1/60 000°)
    { name: 'dy', fmla: 'sat2 h w h' }, // h·sin(atan2(h, w))
    { name: 'py', fmla: 'pin 0 dy hd2' }, // limitado a h/2
  ],
  rect: { l: 'k', t: 't', r: 'x2', b: 'py' },
  paths: [
    {
      commands: [
        { c: 'moveTo', pt: { x: 'l', y: 't' } },
        { c: 'lnTo', pt: { x: 'sel', y: '0' } },
        { c: 'lnTo', pt: { x: 'x2', y: 'py' } },
        { c: 'arcTo', wR: 'k', hR: 'k', stAng: 'ang', swAng: 'cd4' },
        { c: 'close' },
      ],
    },
    {
      w: 200,
      h: 100,
      fill: 'none',
      stroke: false,
      extrusionOk: false,
      commands: [
        { c: 'moveTo', pt: { x: '0', y: '100' } },
        { c: 'lnTo', pt: { x: '100', y: '0' } },
        {
          c: 'cubicBezTo',
          pts: [
            { x: '150', y: '0' },
            { x: '200', y: '50' },
            { x: '200', y: '100' },
          ],
        },
        {
          c: 'quadBezTo',
          pts: [
            { x: '100', y: '200' },
            { x: '0', y: '100' },
          ],
        },
        { c: 'close' },
      ],
    },
  ],
};

const DIAG_DEG = (Math.atan2(H, W) * 180) / Math.PI; // 26,565…°
const DY = H * Math.sin(Math.atan2(H, W)); // 223 606,797…

describe('evaluateCustomGeometry (custGeom sintético com guias)', () => {
  const g = evaluateCustomGeometry(SOURCE, W, H);

  it('avalia */ +- ?: at2 sat2 pin e converte os comandos', () => {
    expect(g.custom.paths[0]).toEqual({
      w: W,
      h: H,
      commands: [
        ['M', 0, 0],
        ['L', 300000, 0],
        ['L', 700000, Math.round(DY * 1e4) / 1e4],
        ['A', 300000, 300000, Math.round(DIAG_DEG * 1e6) / 1e6, 90],
        ['Z'],
      ],
    });
  });

  it('caminho com w/h próprios, fill none e sem contorno; extrusionOk descartado', () => {
    expect(g.custom.paths[1]).toEqual({
      w: 200,
      h: 100,
      fill: 'none',
      stroke: false,
      commands: [['M', 0, 100], ['L', 100, 0], ['C', 150, 0, 200, 50, 200, 100], ['Q', 100, 200, 0, 100], ['Z']],
    });
  });

  it('retângulo de texto em frações da caixa', () => {
    expect(g.custom.textRect).toEqual({ l: 0.3, t: 0, r: 0.7, b: Math.round((DY / H) * 1e6) / 1e6 });
  });

  it('o resultado é válido no formato (validateSlide)', () => {
    const fixture = JSON.parse(
      readFileSync(new URL('../../format/fixtures/minimal/chapters/demo/main.json', import.meta.url), 'utf8'),
    ) as { slides: { objects: { kind: string; geometry?: unknown }[] }[] };
    const slide = structuredClone(fixture.slides[0]);
    const shape = slide?.objects.find((o) => o.kind === 'shape');
    if (!slide || !shape) throw new Error('fixture sem shape');
    shape.geometry = g;
    const result = validateSlide(slide);
    expect(result.ok ? [] : result.errors).toEqual([]);
  });

  it('resolveGeometry escala do espaço EMU para a caixa em pt e o arco fica no círculo certo', () => {
    const r = resolveGeometry(g, 100, 50);
    const d0 = r.paths[0]?.d ?? '';
    expect(d0.startsWith('M0,0 L30,0 L70,22.361 A30,30 0 0 1 ')).toBe(true);
    // Centro: ponto atual menos r·(cos, sin) do ângulo inicial (círculo: visual = paramétrico).
    const th = (DIAG_DEG * Math.PI) / 180;
    const e = { cx: 70 - 30 * Math.cos(th), cy: DY / 1e4 - 30 * Math.sin(th), a: 30, b: 30 };
    const arcs = parsePath(d0).filter((s) => s.c === 'A');
    expect(arcs).toHaveLength(2); // dividido no eixo (90°)
    for (const s of arcs) for (const p of sampleSeg(s, 32)) expect(ellipseResidual(e, p)).toBeLessThan(0.01);
    expect(r.paths[1]).toEqual({
      d: 'M0,50 L50,0 C75,0 100,25 100,50 Q50,100 0,50 Z',
      fill: 'none',
      stroke: false,
    });
    expect(r.textRect.x).toBeCloseTo(30, 6);
    expect(r.textRect.y).toBe(0);
    expect(r.textRect.w).toBeCloseTo(40, 6);
    expect(r.textRect.h).toBeCloseTo(DY / 1e4, 3);
  });
});

describe('evaluateCustomGeometry — casos de borda', () => {
  const box = (cmds: OoxmlCustomGeometrySource['paths'][number]['commands']): OoxmlCustomGeometrySource => ({
    avLst: [],
    gdLst: [],
    paths: [{ commands: cmds }],
  });

  it('retângulo de texto = caixa inteira é omitido', () => {
    const g = evaluateCustomGeometry({ ...box([]), rect: { l: 'l', t: 't', r: 'r', b: 'b' } }, W, H);
    expect(g.custom.textRect).toBeUndefined();
  });

  it('sem caminhos → um caminho vazio (o formato exige ≥ 1)', () => {
    expect(evaluateCustomGeometry({ avLst: [], gdLst: [], paths: [] }, W, H)).toEqual({
      custom: { paths: [{ w: W, h: H, commands: [] }] },
    });
  });

  it('caixa de 0 EMU: espaço do caminho vira 1 (w/h > 0 sempre)', () => {
    const g = evaluateCustomGeometry(
      { ...box([{ c: 'moveTo', pt: { x: '0', y: '0' } }]), rect: { l: 'l', t: 't', r: 'r', b: 'b' } },
      0,
      H,
    );
    expect(g.custom.paths[0]?.w).toBe(1);
    expect(g.custom.paths[0]?.h).toBe(H);
    expect(g.custom.textRect).toBeUndefined();
    expect(resolveGeometry(g, 0, 50).paths[0]?.d).toBe('M0,0');
  });

  it('path@w/h = 0 → caixa em EMU', () => {
    const g = evaluateCustomGeometry(
      { avLst: [], gdLst: [], paths: [{ w: 0, h: 0, commands: [{ c: 'moveTo', pt: { x: 'r', y: 'b' } }] }] },
      W,
      H,
    );
    expect(g.custom.paths[0]).toEqual({ w: W, h: H, commands: [['M', W, H]] });
  });

  it('guias do avLst valem e podem ser usadas pelo gdLst', () => {
    const g = evaluateCustomGeometry(
      {
        avLst: [{ name: 'a', fmla: 'val 50000' }],
        gdLst: [{ name: 'x', fmla: '*/ w a 100000' }],
        paths: [{ commands: [{ c: 'moveTo', pt: { x: 'x', y: 'vc' } }] }],
      },
      W,
      H,
    );
    expect(g.custom.paths[0]?.commands).toEqual([['M', 500000, 250000]]);
  });

  it('fórmula inválida ou guia inexistente → GeometryFormulaError', () => {
    expect(() =>
      evaluateCustomGeometry({ avLst: [], gdLst: [{ name: 'x', fmla: 'foo 1 2' }], paths: [] }, W, H),
    ).toThrow(GeometryFormulaError);
    expect(() => evaluateCustomGeometry(box([{ c: 'moveTo', pt: { x: 'nada', y: '0' } }]), W, H)).toThrow(
      /guia desconhecida "nada"/,
    );
  });

  it('números com ruído de ponto flutuante são arredondados (1e-4 / 1e-6)', () => {
    const g = evaluateCustomGeometry(
      {
        avLst: [],
        gdLst: [{ name: 'third', fmla: '*/ w 1 3' }],
        paths: [{ commands: [{ c: 'moveTo', pt: { x: 'third', y: '0' } }] }],
      },
      W,
      H,
    );
    expect(g.custom.paths[0]?.commands[0]).toEqual(['M', 333333.3333, 0]);
  });
});

describe('resolveGeometry com forma livre do formato', () => {
  it('escala cada caminho do seu espaço para a caixa; textRect em frações → pt', () => {
    const g: CustomGeometry = {
      custom: {
        paths: [{ w: 200, h: 100, commands: [['M', 0, 100], ['L', 100, 0], ['C', 150, 0, 200, 50, 200, 100], ['Z']] }],
        textRect: { l: 0.1, t: 0.2, r: 0.9, b: 0.8 },
      },
    };
    expect(resolveGeometry(g, 400, 300)).toEqual({
      paths: [{ d: 'M0,300 L200,0 C300,0 400,150 400,300 Z', fill: 'norm', stroke: true }],
      textRect: { x: 40, y: 60, w: 320, h: 180 },
    });
  });

  it('textRect invertido é normalizado', () => {
    const g: CustomGeometry = {
      custom: { paths: [{ w: 1, h: 1, commands: [] }], textRect: { l: 0.9, t: 0.8, r: 0.1, b: 0.2 } },
    };
    const r = resolveGeometry(g, 100, 100).textRect;
    expect(r.x).toBeCloseTo(10, 9);
    expect(r.y).toBeCloseTo(20, 9);
    expect(r.w).toBeCloseTo(80, 9);
    expect(r.h).toBeCloseTo(60, 9);
  });
});
