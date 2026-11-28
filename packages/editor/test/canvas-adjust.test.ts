// @vitest-environment node
/**
 * Losango de AJUSTE (E05): os dados das alças (`src/canvas/adjust.data.ts`) batem com a fonte
 * (`ahLst` do `presetShapeDefinitions.xml` do ECMA-376 no pacote `modern-openxml`, MIT — a MESMA
 * fonte e o mesmo SHA-256 dos presets do `@vnbobo/geometry`), e as contas (`adjust.ts`): a alça fica
 * onde o preset diz e arrastar até um ponto dá o ajuste que leva a alça até lá.
 *
 * Contorno do Pedido 3 (`presetAdjustHandles` na geometria): quando ele chegar, este arquivo e o
 * `adjust.data.ts` saem. Regenerar os dados: `VNBOBO_REGEN_ADJUST=1 npx vitest run --project editor
 * test/canvas-adjust.test.ts` e depois `npx prettier --write packages/editor/src/canvas/adjust.data.ts`.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { objectMatrix, type PresetGeometry } from '@vnbobo/format';
import { listPresets, resolveGeometry } from '@vnbobo/geometry';
import { describe, expect, it } from 'vitest';
import { adjustHandles, solveAdjust } from '../src/canvas/adjust.ts';
import { ADJUST_SOURCE, PRESET_ADJUST_HANDLES, type AdjustHandleDef } from '../src/canvas/adjust.data.ts';

const SOURCE = 'modern-openxml/presetShapeDefinitions';
const OUT = join(import.meta.dirname, '..', 'src', 'canvas', 'adjust.data.ts');

async function loadSource(): Promise<string | null> {
  try {
    const m = (await import(SOURCE)) as { default?: unknown };
    return typeof m.default === 'string' ? m.default : null;
  } catch {
    return null;
  }
}

const attrs = (tag: string): Record<string, string> =>
  Object.fromEntries([...tag.matchAll(/([A-Za-z]+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!]));

const NUMERIC = /^-?\d+$/;

/** Extrai, de cada preset com `ahLst`, as alças e as guias de que elas dependem (na ordem do XML). */
function generate(xml: string): Record<string, { gd: [string, string][]; ah: AdjustHandleDef[] }> {
  const body = xml.slice(xml.indexOf('<presetShapeDefinitons>') + '<presetShapeDefinitons>'.length);
  const out: Record<string, { gd: [string, string][]; ah: AdjustHandleDef[] }> = {};
  let i = 0;
  for (;;) {
    const open = body.indexOf('<', i);
    if (open < 0 || body[open + 1] === '/') break;
    const name = /^<([A-Za-z0-9]+)/.exec(body.slice(open))![1]!;
    const end = body.indexOf(`</${name}>`, open);
    const def = body.slice(open, end);
    i = end + name.length + 3;
    if (out[name]) continue; // upDownArrow vem duplicado (idêntico) na fonte
    const ahLst = /<ahLst[^>]*>([\s\S]*?)<\/ahLst>/.exec(def)?.[1];
    if (!ahLst) continue;
    const gdLst = /<gdLst[^>]*>([\s\S]*?)<\/gdLst>/.exec(def)?.[1] ?? '';
    const guides = [...gdLst.matchAll(/<gd name="([^"]+)" fmla="([^"]+)"/g)].map(
      (m) => [m[1]!, m[2]!] as [string, string],
    );
    const byName = new Map(guides);
    const need = new Set<string>();
    const visit = (n: string | undefined): void => {
      if (!n || NUMERIC.test(n) || need.has(n) || !byName.has(n)) return;
      need.add(n);
      for (const t of byName.get(n)!.split(' ').slice(1)) visit(t);
    };
    const ah: AdjustHandleDef[] = [];
    for (const m of ahLst.matchAll(/<(ahXY|ahPolar)([^>]*)>\s*<pos x="([^"]+)" y="([^"]+)"\s*\/>\s*<\/\1>/g)) {
      const a = attrs(m[2]!);
      const pos: [string, string] = [m[3]!, m[4]!];
      const h: AdjustHandleDef =
        m[1] === 'ahXY'
          ? [
              'xy',
              a['gdRefX'] ?? '',
              a['minX'] ?? '',
              a['maxX'] ?? '',
              a['gdRefY'] ?? '',
              a['minY'] ?? '',
              a['maxY'] ?? '',
              pos[0],
              pos[1],
            ]
          : [
              'polar',
              a['gdRefR'] ?? '',
              a['minR'] ?? '',
              a['maxR'] ?? '',
              a['gdRefAng'] ?? '',
              a['minAng'] ?? '',
              a['maxAng'] ?? '',
              pos[0],
              pos[1],
            ];
      for (const v of [h[2], h[3], h[5], h[6], h[7], h[8]]) visit(v);
      ah.push(h);
    }
    out[name] = { gd: guides.filter(([n]) => need.has(n)), ah };
  }
  return out;
}

function render(data: ReturnType<typeof generate>, sha256: string): string {
  const lines = Object.entries(data).map(
    ([name, d]) => `  ${JSON.stringify(name)}: { gd: ${JSON.stringify(d.gd)}, ah: ${JSON.stringify(d.ah)} },`,
  );
  return `/**
 * GERADO por \`test/canvas-adjust.test.ts\` (VNBOBO_REGEN_ADJUST=1) — NÃO EDITE À MÃO.
 *
 * Alças de AJUSTE (o losango amarelo) dos presets: \`ahLst\` do \`presetShapeDefinitions.xml\` do
 * ECMA-376 + as guias (\`gdLst\`) de que as posições e os limites dependem, na ordem do XML.
 * Fonte: pacote npm \`modern-openxml@1.13.4\` (MIT), export \`modern-openxml/presetShapeDefinitions\`
 * — a mesma do \`@vnbobo/geometry\` (que omite o \`ahLst\`). Contorno do Pedido 3 do editor
 * (\`presetAdjustHandles\` na geometria); quando ele chegar, este arquivo sai.
 *
 * Alça: [\`xy\`, gdRefX, minX, maxX, gdRefY, minY, maxY, posX, posY] ou
 *       [\`polar\`, gdRefR, minR, maxR, gdRefAng, minAng, maxAng, posX, posY] — texto do XML
 *       (número literal ou nome de guia; vazio = ausente). Ângulos em 1/60 000 de grau.
 * \`upArrow\` falta na fonte (errata da geometria): sem alças.
 */

export type AdjustHandleDef = readonly [
  kind: 'xy' | 'polar',
  ref1: string,
  min1: string,
  max1: string,
  ref2: string,
  min2: string,
  max2: string,
  posX: string,
  posY: string,
];

export interface PresetAdjustDef {
  readonly gd: readonly (readonly [string, string])[];
  readonly ah: readonly AdjustHandleDef[];
}

export const ADJUST_SOURCE = { package: 'modern-openxml', version: '1.13.4', license: 'MIT', sha256: ${JSON.stringify(sha256)} } as const;

export const PRESET_ADJUST_HANDLES: Readonly<Record<string, PresetAdjustDef>> = {
${lines.join('\n')}
};
`;
}

const xml = await loadSource();

describe('dados das alças de ajuste (adjust.data.ts)', () => {
  it.skipIf(!xml)('batem com a fonte (mesmo SHA-256 dos presets da geometria)', () => {
    const sha = createHash('sha256').update(xml!).digest('hex');
    const fresh = generate(xml!);
    if (process.env['VNBOBO_REGEN_ADJUST']) writeFileSync(OUT, render(fresh, sha), 'utf8');
    expect(ADJUST_SOURCE.sha256).toBe(sha);
    expect(JSON.parse(JSON.stringify(PRESET_ADJUST_HANDLES))).toEqual(JSON.parse(JSON.stringify(fresh)));
  });

  it('cobre os presets dos jogos que têm ajuste (balões de fala, retângulo arredondado, setas…)', () => {
    for (const p of [
      'roundRect',
      'wedgeRoundRectCallout',
      'wedgeEllipseCallout',
      'triangle',
      'rightArrow',
      'chevron',
    ]) {
      expect(PRESET_ADJUST_HANDLES[p]?.ah.length, p).toBeGreaterThan(0);
    }
    expect(Object.keys(PRESET_ADJUST_HANDLES).every((p) => listPresets().includes(p))).toBe(true);
  });
});

describe('contas do losango (adjust.ts)', () => {
  it('roundRect: a alça fica no fim da curva do canto (x1, t) e arrastar acha o ajuste', () => {
    const g: PresetGeometry = { preset: 'roundRect', adjust: { adj: 16667 } };
    const [hnd] = adjustHandles(g, 200, 100);
    // x1 = ss · adj / 100000 = 100 · 0,16667
    expect(hnd!.point.x).toBeCloseTo(16.667, 3);
    expect(hnd!.point.y).toBe(0);
    const next = solveAdjust(g, 200, 100, 0, { x: 30, y: 5 });
    expect(next).toEqual({ adj: 30000 });
    // passa do limite (50 000): para no máximo
    expect(solveAdjust(g, 200, 100, 0, { x: 999, y: 0 })).toEqual({ adj: 50000 });
  });

  it('balão de fala: a ponta (adj1, adj2) vai exatamente para o mouse, inclusive para fora da caixa', () => {
    const g: PresetGeometry = { preset: 'wedgeRoundRectCallout' };
    const [tail] = adjustHandles(g, 300, 120);
    // padrão: adj1 −20 833, adj2 62 500 → (hc + w·adj1, vc + h·adj2)
    expect(tail!.point.x).toBeCloseTo(150 - 300 * 0.20833, 3);
    expect(tail!.point.y).toBeCloseTo(60 + 120 * 0.625, 3);
    const next = solveAdjust(g, 300, 120, 0, { x: 400, y: -40 });
    const [moved] = adjustHandles({ ...g, adjust: next }, 300, 120);
    expect(moved!.point.x).toBeCloseTo(400, 0);
    expect(moved!.point.y).toBeCloseTo(-40, 0);
    // e a ponta desenhada pela geometria passa por lá (o caminho inclui o ponto da ponta)
    const d = resolveGeometry({ ...g, adjust: next }, 300, 120).paths[0]!.d;
    const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) }));
    expect(Math.min(...pts.map((q) => Math.hypot(q.x - 400, q.y + 40)))).toBeLessThan(0.01);
  });

  it('alça polar (bloco em arco) e presets sem ajuste', () => {
    const arc: PresetGeometry = { preset: 'blockArc' };
    const hs = adjustHandles(arc, 100, 100);
    expect(hs.length).toBeGreaterThan(0);
    const target = { x: hs[0]!.point.x + 5, y: hs[0]!.point.y + 5 };
    const next = solveAdjust(arc, 100, 100, 0, target);
    expect(Object.keys(next).length).toBeGreaterThan(0);
    expect(adjustHandles({ preset: 'rect' }, 10, 10)).toEqual([]);
    expect(adjustHandles({ preset: 'naoExiste' }, 10, 10)).toEqual([]);
    expect(objectMatrix({ x: 0, y: 0, w: 1, h: 1 })).toBeDefined();
  });
});
