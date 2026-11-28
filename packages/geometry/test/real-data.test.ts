/**
 * Integração com os jogos REAIS (só na máquina do Erick): lê os XML dos slides extraídos em
 * `local/extract/<jogo>/raw/` (privado, fora do git) e confere TODAS as geometrias:
 *
 * - cada `a:prstGeom` resolve no tamanho e com os ajustes reais; os 25 presets dos jogos batem
 *   com a referência escrita à mão (tolerância 0,01 pt);
 * - cada `a:custGeom` passa por `evaluateCustomGeometry` + `resolveGeometry` e o `d` bate PONTO A
 *   PONTO (0,001 pt) com o esperado calculado direto do XML, assim como `fill`/`stroke` e `textRect`.
 *
 * Só contam as geometrias que são filhas DIRETAS de `p:spPr` (como no censo e no importador):
 * - o conteúdo de `mc:Fallback` é ignorado — a representação alternativa (transições antigas e as
 *   imagens que substituem controles ActiveX, com 9 `prstGeom` rect);
 * - o `a:prstGeom` guardado em `a:ln/a:extLst/…/ask:lineSketchStyleProps` (contorno "esboçado")
 *   é só o preset ORIGINAL da forma, para o Office regerar o traço: o que se desenha é o
 *   `a:custGeom` do `p:spPr` (conferido no teste próprio, abaixo).
 * Nada de conteúdo real vai para o repositório: só contagens aparecem nas mensagens.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  GAME_PRESETS,
  evaluateCustomGeometry,
  hasPreset,
  presetDefaults,
  resolveGeometry,
  type OoxmlCustomGeometrySource,
  type OoxmlPathCommandSource,
  type OoxmlPathSource,
  type OoxmlPoint,
  type PathFillMode,
} from '../src/index.ts';
import { childByLocal, childrenByLocal, localName, parseXmlTree, type XmlNode } from '../scripts/xml-tree.ts';
import { diffAgainstReference } from './helpers/compare.ts';
import { REFERENCES } from './helpers/reference.ts';
import { parsePath, pathNumbers } from './helpers/svg.ts';

const EXTRACT = fileURLToPath(new URL('../../../local/extract/', import.meta.url));
const GAMES = ['sub_main', 'sub_ep1', 'sub_ep2', 'sub_ep3', 'salve', 'jantar'] as const;
const EMU_PER_PT = 12700;
/** Os testes com dados reais varrem ~100 MB de XML; em máquina carregada passam dos 5 s padrão. */
const REAL_DATA_TIMEOUT = 60_000;

/** Números do censo (`local/analise/relatorios/census_tabelas.md`, tabela prstGeom, coluna TOTAL). */
const CENSUS_CUSTGEOM = 4084;
const CENSUS_PRSTGEOM: Readonly<Record<string, number>> = {
  rect: 30993,
  roundRect: 6042,
  triangle: 2127,
  notchedRightArrow: 1273,
  round2SameRect: 418,
  ellipse: 258,
  rightArrow: 228,
  pentagon: 154,
  chevron: 147,
  trapezoid: 135,
  foldedCorner: 127,
  line: 88,
  wedgeRoundRectCallout: 73,
  cube: 58,
  mathMultiply: 33,
  snip2SameRect: 13,
  plus: 12,
  verticalScroll: 5,
  wedgeEllipseCallout: 5,
  noSmoking: 3,
  mathPlus: 3,
  donut: 2,
  bentConnector2: 1,
  parallelogram: 1,
};

/**
 * Presets ORIGINAIS guardados no metadado de contorno esboçado (`ask:lineSketchStyleProps`) —
 * medido (revisão adversarial do T01 + correção), fora da tabela do censo: 234 formas (ep1 194,
 * ep2 38, ep3 2). Com eles, a contagem bruta de `<a:prstGeom` vai de 42 199 para 42 433.
 */
const SKETCH_PRESETS: Readonly<Record<string, number>> = { rect: 178, ellipse: 54, horizontalScroll: 2 };

/** Tolerância da conferência ponto a ponto do `custGeom` (o `d` tem 3 casas: erro ≤ 0,0005 pt). */
const POINT_TOL = 0.001;

interface PresetUse {
  preset: string;
  adjust: Record<string, number>;
  cx: number;
  cy: number;
}

interface CustomUse {
  src: OoxmlCustomGeometrySource;
  cx: number;
  cy: number;
  /** Esperado calculado direto do XML, ou o motivo (texto) de não dar para conferir. */
  expected: ExpectedPath[] | string;
}

/** Um caminho de `custGeom` como deve sair de `resolveGeometry`, calculado SEM o pacote. */
interface ExpectedPath {
  /** Letras dos comandos SVG, em ordem (`M L C Q Z`). */
  letters: string;
  /** Coordenadas em pt da caixa: literal × (caixa ÷ espaço do caminho) ÷ 12 700. */
  nums: number[];
  fill: PathFillMode;
  stroke: boolean;
}

const SVG_LETTER: Readonly<Record<string, string>> = {
  moveTo: 'M',
  lnTo: 'L',
  cubicBezTo: 'C',
  quadBezTo: 'Q',
  close: 'Z',
};

const hasData = GAMES.every((g) => existsSync(join(EXTRACT, g, 'raw')));

/**
 * Esperado de um `a:custGeom` real, direto do XML e independente do pacote. Nos jogos todo ponto
 * é literal (as guias só servem ao `cxnLst`), todo `a:rect` é `l t r b` e não há `arcTo` — então o
 * `d` é pura escala do espaço do caminho para a caixa: x × cx ÷ `path@w` ÷ 12 700 (idem y). Fora
 * disso devolve o motivo, que o teste acusa: a conferência nunca fica parcial em silêncio.
 */
function expectedCustom(node: XmlNode, cx: number, cy: number): ExpectedPath[] | string {
  const rect = childByLocal(node, 'rect');
  if (rect && (['l', 't', 'r', 'b'] as const).some((k) => rect.attrs[k] !== k)) return 'a:rect diferente de l t r b';
  const pathLst = childByLocal(node, 'pathLst');
  const out: ExpectedPath[] = [];
  for (const p of pathLst ? childrenByLocal(pathLst, 'path') : []) {
    const pw = Number(p.attrs['w'] ?? 0);
    const ph = Number(p.attrs['h'] ?? 0);
    // Sem `w`/`h`, o espaço do caminho é a própria caixa (1 EMU do caminho = 1 EMU da caixa).
    const sx = (pw > 0 ? cx / pw : 1) / EMU_PER_PT;
    const sy = (ph > 0 ? cy / ph : 1) / EMU_PER_PT;
    let letters = '';
    const nums: number[] = [];
    for (const c of p.children) {
      const letter = SVG_LETTER[localName(c.name)];
      if (letter === undefined) return `comando ${localName(c.name)} fora da conferência`;
      letters += letter;
      for (const pt of childrenByLocal(c, 'pt')) {
        const x = pt.attrs['x'] ?? '';
        const y = pt.attrs['y'] ?? '';
        if (!/^-?\d+$/.test(x) || !/^-?\d+$/.test(y)) return 'ponto com guia (não literal)';
        nums.push(Number(x) * sx, Number(y) * sy);
      }
    }
    const stroke = p.attrs['stroke'];
    out.push({
      letters,
      nums,
      fill: (p.attrs['fill'] ?? 'norm') as PathFillMode,
      stroke: stroke === undefined || !['0', 'false'].includes(stroke),
    });
  }
  return out.length > 0 ? out : 'custGeom sem caminho';
}

/** Preset ORIGINAL do contorno esboçado: `a:ln/a:extLst/a:ext/ask:lineSketchStyleProps/a:prstGeom`. */
function sketchPresetOf(spPr: XmlNode): string | undefined {
  const ln = childByLocal(spPr, 'ln');
  const extLst = ln && childByLocal(ln, 'extLst');
  for (const ext of extLst ? childrenByLocal(extLst, 'ext') : []) {
    const props = childByLocal(ext, 'lineSketchStyleProps');
    const prst = props && childByLocal(props, 'prstGeom');
    if (prst) return prst.attrs['prst'] ?? '';
  }
  return undefined;
}

function point(pt: XmlNode | undefined): OoxmlPoint {
  if (!pt) throw new Error('a:pt ausente');
  return { x: pt.attrs['x'] ?? '', y: pt.attrs['y'] ?? '' };
}

/** `a:custGeom` → fonte do pacote (o mesmo que o importador T02 faz com a árvore dele). */
function customSource(node: XmlNode): OoxmlCustomGeometrySource {
  const guides = (list: XmlNode | undefined): { name: string; fmla: string }[] =>
    list ? childrenByLocal(list, 'gd').map((g) => ({ name: g.attrs['name'] ?? '', fmla: g.attrs['fmla'] ?? '' })) : [];
  const rect = childByLocal(node, 'rect');
  const pathLst = childByLocal(node, 'pathLst');
  const paths: OoxmlPathSource[] = (pathLst ? childrenByLocal(pathLst, 'path') : []).map((p) => {
    const commands = p.children.map((c): OoxmlPathCommandSource => {
      const pts = childrenByLocal(c, 'pt');
      switch (localName(c.name)) {
        case 'moveTo':
          return { c: 'moveTo', pt: point(pts[0]) };
        case 'lnTo':
          return { c: 'lnTo', pt: point(pts[0]) };
        case 'cubicBezTo':
          return { c: 'cubicBezTo', pts: [point(pts[0]), point(pts[1]), point(pts[2])] };
        case 'quadBezTo':
          return { c: 'quadBezTo', pts: [point(pts[0]), point(pts[1])] };
        case 'arcTo':
          return {
            c: 'arcTo',
            wR: c.attrs['wR'] ?? '0',
            hR: c.attrs['hR'] ?? '0',
            stAng: c.attrs['stAng'] ?? '0',
            swAng: c.attrs['swAng'] ?? '0',
          };
        case 'close':
          return { c: 'close' };
        default:
          throw new Error(`comando desconhecido ${c.name}`);
      }
    });
    const out: OoxmlPathSource = { commands };
    if (p.attrs['w'] !== undefined) out.w = Number(p.attrs['w']);
    if (p.attrs['h'] !== undefined) out.h = Number(p.attrs['h']);
    if (p.attrs['fill'] !== undefined) out.fill = p.attrs['fill'] as PathFillMode;
    if (p.attrs['stroke'] !== undefined) out.stroke = !['0', 'false'].includes(p.attrs['stroke']);
    return out;
  });
  const src: OoxmlCustomGeometrySource = {
    avLst: guides(childByLocal(node, 'avLst')),
    gdLst: guides(childByLocal(node, 'gdLst')),
    paths,
  };
  if (rect) {
    src.rect = {
      l: rect.attrs['l'] ?? 'l',
      t: rect.attrs['t'] ?? 't',
      r: rect.attrs['r'] ?? 'r',
      b: rect.attrs['b'] ?? 'b',
    };
  }
  return src;
}

describe.skipIf(!hasData)('dados reais dos 6 jogos (local/extract)', () => {
  const presets: PresetUse[] = [];
  const customs: CustomUse[] = [];
  const presetCount = new Map<string, number>();
  const sketchCount = new Map<string, number>();
  /** Formas esboçadas cuja geometria no `p:spPr` não é o `custGeom` multi-caminho esperado. */
  const sketchProblems: string[] = [];
  let withoutXfrm = 0;
  let slides = 0;

  beforeAll(() => {
    for (const game of GAMES) {
      const raw = join(EXTRACT, game, 'raw');
      for (const f of readdirSync(raw)) {
        if (!/^ppt__slides__slide\d+\.xml$/.test(f)) continue;
        slides++;
        const xml = readFileSync(join(raw, f), 'utf8').replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '');
        // `(?<!\/)>`: um `<p:spPr/>` vazio não pode "engolir" o `p:spPr` da forma seguinte.
        for (const m of xml.matchAll(/<p:spPr\b[^>]*?(?<!\/)>[\s\S]*?<\/p:spPr>/g)) {
          const spPr = parseXmlTree(m[0]);
          const ext = childByLocal(childByLocal(spPr, 'xfrm') ?? spPr, 'ext');
          const prst = childByLocal(spPr, 'prstGeom');
          const cust = childByLocal(spPr, 'custGeom');
          const sketch = sketchPresetOf(spPr);
          if (sketch !== undefined) {
            sketchCount.set(sketch, (sketchCount.get(sketch) ?? 0) + 1);
            const pathLst = cust && childByLocal(cust, 'pathLst');
            const paths = pathLst ? childrenByLocal(pathLst, 'path') : [];
            if (prst || !cust) sketchProblems.push(`${game}: esboço (${sketch}) sem custGeom no spPr`);
            else if (
              paths.length < 2 ||
              !paths.some((p) => p.attrs['fill'] === 'none') ||
              !paths.some((p) => p.attrs['stroke'] === '0')
            ) {
              sketchProblems.push(`${game}: esboço (${sketch}) com custGeom de ${paths.length} caminho(s)`);
            }
          }
          if (!prst && !cust) continue;
          if (!ext) {
            withoutXfrm++;
            continue;
          }
          const cx = Number(ext.attrs['cx']);
          const cy = Number(ext.attrs['cy']);
          if (prst) {
            const preset = prst.attrs['prst'] ?? '';
            presetCount.set(preset, (presetCount.get(preset) ?? 0) + 1);
            const adjust: Record<string, number> = {};
            const av = childByLocal(prst, 'avLst');
            for (const gd of av ? childrenByLocal(av, 'gd') : []) {
              const v = /^val\s+(-?\d+)$/.exec((gd.attrs['fmla'] ?? '').trim());
              if (v) adjust[gd.attrs['name'] ?? ''] = Number(v[1]);
            }
            presets.push({ preset, adjust, cx, cy });
          }
          if (cust) customs.push({ src: customSource(cust), cx, cy, expected: expectedCustom(cust, cx, cy) });
        }
      }
    }
  }, 120_000);

  it('lê todos os slides e acha as geometrias do censo', () => {
    expect(slides).toBe(5 + 1071 + 1125 + 272 + 821 + 1046);
    expect(customs.length).toBe(CENSUS_CUSTGEOM);
    expect(withoutXfrm).toBe(0);
    // Só presets da lista dos jogos. O `horizontalScroll` dela NÃO é geometria desenhada em slide
    // nenhum: só aparece como preset original de contorno esboçado (teste seguinte).
    for (const p of presetCount.keys()) expect(GAME_PRESETS).toContain(p);
    expect(Object.fromEntries(presetCount)).toEqual(CENSUS_PRSTGEOM);
    console.info(
      `[geometry] ${slides} slides; ${presets.length} prstGeom em ${presetCount.size} presets; ${customs.length} custGeom`,
      JSON.stringify([...presetCount].sort((a, b) => b[1] - a[1])),
    );
  });

  it('contorno esboçado: o preset de ask:lineSketchStyleProps não é a geometria desenhada', () => {
    // O Office guarda a forma original do contorno "à mão" só para regerar o traço; o que ele
    // desenha é o `custGeom` do `p:spPr`: um caminho de contorno (`fill="none"`) e um de
    // preenchimento (`stroke="0"`) — 4 caminhos no `horizontalScroll`. Importador e render devem
    // ler só os filhos diretos de `p:spPr` (ignorar o preset do metadado).
    expect(Object.fromEntries(sketchCount)).toEqual(SKETCH_PRESETS);
    for (const p of sketchCount.keys()) expect(GAME_PRESETS).toContain(p);
    expect(sketchProblems.slice(0, 20)).toEqual([]);
  });

  it(
    'tempo: resolver todas as formas reais (sem asserções no laço)',
    () => {
      const t0 = performance.now();
      let chars = 0;
      for (const u of presets) {
        const g = resolveGeometry({ preset: u.preset, adjust: u.adjust }, u.cx / EMU_PER_PT, u.cy / EMU_PER_PT);
        for (const p of g.paths) chars += p.d.length;
      }
      const ms = performance.now() - t0;
      console.info(
        `[geometry] ${presets.length} prstGeom resolvidos em ${ms.toFixed(0)} ms (${((ms * 1000) / presets.length).toFixed(1)} µs/forma, ${chars} caracteres de d)`,
      );
      // Folga larga (máquina compartilhada): mesmo a 100 µs/forma, 173 formas cabem no orçamento de
      // 50 ms do render; medido sem carga: ~6 µs/forma.
      expect(ms / presets.length).toBeLessThan(0.1);
    },
    REAL_DATA_TIMEOUT,
  );

  it(
    'todo prstGeom real resolve no tamanho real; ajustes têm nomes que o preset declara',
    () => {
      // Problemas acumulados e conferidos de uma vez (milhões de `expect` estourariam o tempo).
      const problems: string[] = [];
      let resolved = 0;
      for (const u of presets) {
        if (!hasPreset(u.preset)) {
          problems.push(`preset desconhecido ${u.preset}`);
          continue;
        }
        const declared = Object.keys(presetDefaults(u.preset));
        for (const k of Object.keys(u.adjust)) if (!declared.includes(k)) problems.push(`${u.preset}: ajuste ${k}`);
        const g = resolveGeometry({ preset: u.preset, adjust: u.adjust }, u.cx / EMU_PER_PT, u.cy / EMU_PER_PT);
        for (const p of g.paths) {
          if (!pathNumbers(p.d).every(Number.isFinite)) problems.push(`${u.preset} ${u.cx}×${u.cy}: número inválido`);
        }
        resolved++;
      }
      expect(problems.slice(0, 20)).toEqual([]);
      expect(resolved).toBe(presets.length);
    },
    REAL_DATA_TIMEOUT,
  );

  it(
    'os 25 presets batem com a referência em TODAS as combinações reais (tamanho × ajuste)',
    () => {
      const seen = new Set<string>();
      let compared = 0;
      let degenerate = 0;
      for (const u of presets) {
        const key = `${u.preset}|${JSON.stringify(u.adjust)}|${u.cx}|${u.cy}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const w = u.cx / EMU_PER_PT;
        const h = u.cy / EMU_PER_PT;
        // Caixa com lado 0: a referência (arcos) não modela o caso degenerado — coberto acima (sem NaN).
        if (w === 0 || h === 0) {
          degenerate++;
          continue;
        }
        const ref = REFERENCES[u.preset];
        if (!ref) throw new Error(`sem referência para ${u.preset}`);
        const problems = diffAgainstReference(
          resolveGeometry({ preset: u.preset, adjust: u.adjust }, w, h),
          ref(w, h, u.adjust),
        );
        expect(problems, `${u.preset} ${w}×${h} ${JSON.stringify(u.adjust)}`).toEqual([]);
        compared++;
      }
      console.info(
        `[geometry] ${compared} combinações reais distintas conferidas com a referência (${degenerate} com lado 0)`,
      );
      expect(compared).toBeGreaterThan(1000);
    },
    REAL_DATA_TIMEOUT,
  );

  it(
    'todo custGeom real vira o SVG esperado: ponto a ponto, fill/stroke, textRect; w/h > 0 sempre',
    () => {
      // Tempo medido só da biblioteca; a conferência vem depois, fora do cronômetro.
      const t0 = performance.now();
      const results = customs.map((u) => {
        const g = evaluateCustomGeometry(u.src, u.cx, u.cy);
        return { g, r: resolveGeometry(g, u.cx / EMU_PER_PT, u.cy / EMU_PER_PT) };
      });
      const ms = performance.now() - t0;
      const problems: string[] = [];
      let commands = 0;
      let points = 0;
      let checked = 0;
      let worst = 0;
      results.forEach(({ g, r }, i) => {
        for (const p of g.custom.paths) {
          if (!(p.w > 0 && p.h > 0)) problems.push(`caminho com w/h ${p.w}×${p.h}`);
          commands += p.commands.length;
          if (!p.commands.every((c) => c.slice(1).every((n) => Number.isFinite(n)))) problems.push('número inválido');
        }
        for (const p of r.paths) if (/NaN|Infinity/.test(p.d)) problems.push('d inválido');

        // Conferência geométrica: o `d` contra o esperado calculado direto do XML.
        const u = customs[i];
        if (!u) throw new Error(`custGeom #${i} sumiu`);
        const where = `custGeom #${i} (${u.cx}×${u.cy} EMU)`;
        const expected = u.expected;
        if (typeof expected === 'string') {
          problems.push(`${where}: ${expected}`);
          return;
        }
        if (r.paths.length !== expected.length) {
          problems.push(`${where}: ${r.paths.length} caminhos, esperados ${expected.length}`);
          return;
        }
        expected.forEach((e, j) => {
          const got = r.paths[j];
          if (!got) return;
          const letters = parsePath(got.d)
            .map((s) => s.c)
            .join('');
          if (letters !== e.letters) {
            problems.push(`${where} caminho ${j}: ${letters.length} comandos SVG, esperados ${e.letters.length}`);
          }
          const nums = pathNumbers(got.d);
          if (nums.length !== e.nums.length) {
            problems.push(`${where} caminho ${j}: ${nums.length} coordenadas, esperadas ${e.nums.length}`);
          } else {
            let pathWorst = 0;
            nums.forEach((n, k) => (pathWorst = Math.max(pathWorst, Math.abs(n - (e.nums[k] ?? NaN)))));
            if (!(pathWorst <= POINT_TOL)) problems.push(`${where} caminho ${j}: desvio ${pathWorst} pt`);
            worst = Math.max(worst, pathWorst);
            points += nums.length / 2;
          }
          if (got.fill !== e.fill || got.stroke !== e.stroke) {
            problems.push(
              `${where} caminho ${j}: fill/stroke ${got.fill}/${got.stroke}, esperados ${e.fill}/${e.stroke}`,
            );
          }
        });
        // Todo `a:rect` real é `l t r b`: o retângulo de texto é a caixa inteira.
        const tr = r.textRect;
        const box = [0, 0, u.cx / EMU_PER_PT, u.cy / EMU_PER_PT];
        if ([tr.x, tr.y, tr.w, tr.h].some((v, k) => !(Math.abs(v - (box[k] ?? NaN)) <= POINT_TOL))) {
          problems.push(`${where}: textRect ${JSON.stringify(tr)} ≠ caixa inteira`);
        }
        checked++;
      });
      expect(problems.slice(0, 20)).toEqual([]);
      expect(checked).toBe(customs.length);
      console.info(
        `[geometry] ${customs.length} custGeom (${commands} comandos, ${points} pontos) avaliados e resolvidos em ${ms.toFixed(0)} ms; conferidos ponto a ponto com o XML, maior desvio ${worst.toFixed(5)} pt`,
      );
    },
    REAL_DATA_TIMEOUT,
  );
});
