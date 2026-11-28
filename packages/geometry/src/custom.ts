/**
 * `custGeom` (forma livre) do OOXML → `CustomGeometry` do formato, para o IMPORTADOR.
 *
 * Regras (ECMA-376 Part 1, §20.1.9):
 * - As guias (`avLst` e depois `gdLst`, em ordem) são avaliadas com as embutidas da FORMA
 *   (`w`/`h` = tamanho da caixa em EMU) — igual aos presets.
 * - As coordenadas de cada `a:path` estão no espaço PRÓPRIO do caminho (`path@w × path@h`),
 *   que o renderer escala para a caixa. Sem `w`/`h` (ou 0), o espaço é a própria caixa em EMU
 *   (FORMATO §6: `w/h` > 0 sempre; caixa de 0 EMU vira 1 para continuar válido — todas as
 *   coordenadas dessa direção colapsam no renderer de qualquer jeito).
 * - `arcTo`: raios no espaço do caminho, ângulos convertidos de 1/60 000 de grau para graus.
 * - `a:rect` (retângulo de texto) é avaliado em EMU da forma e vira frações da caixa; a caixa
 *   inteira (`l t r b`) é omitida (ausente = caixa inteira).
 * - `fill="norm"` e `stroke="1"` (padrões) são omitidos; `extrusionOk` não tem uso no formato.
 * - Números arredondados a 1e-4 (coordenadas) / 1e-6 (ângulos e frações), só para tirar o
 *   ruído de ponto flutuante do JSON.
 *
 * Fórmula inválida ou guia inexistente → `GeometryFormulaError` (o importador avisa
 * `geometry.customEval`).
 */
import type { CustomGeometry, CustomPath, PathCommand } from '@vnbobo/format';
import { builtinGuides, compileFormula, evaluateFormula, resolveValue } from './formula.ts';
import type { OoxmlCustomGeometrySource, OoxmlPoint } from './types.ts';

/** Arredonda a `digits` casas (a divisão final devolve o double mais próximo do decimal); sem `-0`. */
function round(n: number, digits: number): number {
  const k = 10 ** digits;
  const r = Math.round(n * k) / k;
  return r === 0 ? 0 : r;
}

const coord = (n: number): number => round(n, 4);
const fine = (n: number): number => round(n, 6);

/**
 * Avalia um `custGeom` com o tamanho da forma (EMU) e devolve a geometria do formato,
 * com coordenadas numéricas no espaço de cada caminho e `textRect` em frações da caixa.
 * Chamado pelo IMPORTADOR (o formato guarda o resultado avaliado).
 */
export function evaluateCustomGeometry(src: OoxmlCustomGeometrySource, wEmu: number, hEmu: number): CustomGeometry {
  const env = builtinGuides(wEmu, hEmu);
  for (const g of [...src.avLst, ...src.gdLst]) env.set(g.name, evaluateFormula(compileFormula(g.fmla), env));
  const v = (s: string): number => resolveValue(s.trim(), env);
  const xy = (p: OoxmlPoint): [number, number] => [coord(v(p.x)), coord(v(p.y))];
  const boxW = wEmu > 0 ? wEmu : 1;
  const boxH = hEmu > 0 ? hEmu : 1;

  const paths: CustomPath[] = src.paths.map((p) => {
    const commands = p.commands.map((c): PathCommand => {
      switch (c.c) {
        case 'moveTo':
          return ['M', ...xy(c.pt)];
        case 'lnTo':
          return ['L', ...xy(c.pt)];
        case 'cubicBezTo':
          return ['C', ...xy(c.pts[0]), ...xy(c.pts[1]), ...xy(c.pts[2])];
        case 'quadBezTo':
          return ['Q', ...xy(c.pts[0]), ...xy(c.pts[1])];
        case 'arcTo':
          return ['A', coord(v(c.wR)), coord(v(c.hR)), fine(v(c.stAng) / 60000), fine(v(c.swAng) / 60000)];
        case 'close':
          return ['Z'];
      }
    });
    const out: CustomPath = {
      w: p.w !== undefined && p.w > 0 ? p.w : boxW,
      h: p.h !== undefined && p.h > 0 ? p.h : boxH,
      commands,
    };
    if (p.fill !== undefined && p.fill !== 'norm') out.fill = p.fill;
    if (p.stroke === false) out.stroke = false;
    return out;
  });
  // O formato exige ao menos um caminho; `custGeom` sem caminho não desenha nada.
  if (paths.length === 0) paths.push({ w: boxW, h: boxH, commands: [] });

  const geometry: CustomGeometry = { custom: { paths } };
  if (src.rect) {
    const fx = (s: string): number => (wEmu > 0 ? fine(v(s) / wEmu) : 0);
    const fy = (s: string): number => (hEmu > 0 ? fine(v(s) / hEmu) : 0);
    const l = fx(src.rect.l);
    const t = fy(src.rect.t);
    const r = wEmu > 0 ? fx(src.rect.r) : 1;
    const b = hEmu > 0 ? fy(src.rect.b) : 1;
    if (l !== 0 || t !== 0 || r !== 1 || b !== 1) geometry.custom.textRect = { l, t, r, b };
  }
  return geometry;
}
