/** Comparação de uma geometria resolvida com a referência escrita à mão (`reference.ts`). */
import type { ResolvedGeometry } from '../../src/index.ts';
import type { RefGeometry } from './reference.ts';
import { ellipseResidual, parsePath, sampleSeg, svgArcCenter } from './svg.ts';

/** Tolerância do critério de pronto (pt). */
export const TOL = 0.01;

/** Lista as diferenças entre a geometria resolvida e a referência (vazia = bate). */
export function diffAgainstReference(actual: ResolvedGeometry, ref: RefGeometry, tol = TOL): string[] {
  const out: string[] = [];
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= tol;
  if (actual.paths.length !== ref.paths.length) {
    return [`${actual.paths.length} caminhos, esperado ${ref.paths.length}`];
  }
  ref.paths.forEach((rp, pi) => {
    const ap = actual.paths[pi];
    if (!ap) return;
    if (ap.fill !== rp.fill) out.push(`caminho ${pi}: fill ${ap.fill} ≠ ${rp.fill}`);
    if (ap.stroke !== rp.stroke) out.push(`caminho ${pi}: stroke ${ap.stroke} ≠ ${rp.stroke}`);
    const segs = parsePath(ap.d);
    if (segs.length !== rp.cmds.length) {
      out.push(
        `caminho ${pi}: ${segs.length} comandos, esperado ${rp.cmds.length}\n  d   = ${ap.d}\n  ref = ${rp.cmds.map((c) => c[0] + (c.length > 1 ? `${(c[1] as number).toFixed(2)},${(c[2] as number).toFixed(2)}` : '')).join(' ')}`,
      );
      return;
    }
    rp.cmds.forEach((rc, i) => {
      const s = segs[i];
      if (!s) return;
      const where = `caminho ${pi} cmd ${i} (${rc[0]})`;
      if (s.c !== rc[0]) {
        out.push(`${where}: comando ${s.c}`);
        return;
      }
      if (rc[0] === 'Z') return;
      const [x, y] = [rc[1], rc[2]];
      if (!near(s.to[0], x) || !near(s.to[1], y)) {
        out.push(`${where}: ponto (${s.to[0]}, ${s.to[1]}) ≠ (${x.toFixed(4)}, ${y.toFixed(4)})`);
      }
      if (rc[0] === 'A' && s.c === 'A') {
        const e = rc[3];
        const c = svgArcCenter(s);
        // O centro recuperado dos extremos (arredondados a 0,001 no `d`) é mal condicionado em
        // pedaços curtos (ex. 7° de uma elipse achatada: erro de 0,014 no centro com o traçado
        // dentro de 0,01). Nesses, valem as amostras abaixo — um arco do lado errado sairia
        // da elipse pela flecha inteira (dezenas de vezes a tolerância).
        if (Math.abs(c.dtheta) >= Math.PI / 6 && (!near(c.cx, e.cx) || !near(c.cy, e.cy))) {
          out.push(
            `${where}: centro (${c.cx.toFixed(4)}, ${c.cy.toFixed(4)}) ≠ (${e.cx.toFixed(4)}, ${e.cy.toFixed(4)})`,
          );
        }
        if (!near(c.rx, Math.abs(e.a)) || !near(c.ry, Math.abs(e.b))) {
          out.push(`${where}: raios (${c.rx}, ${c.ry}) ≠ (${e.a}, ${e.b})`);
        }
        if (Math.abs(c.dtheta) > Math.PI / 2 + 1e-3) out.push(`${where}: pedaço de ${(c.dtheta * 180) / Math.PI}°`);
        for (const p of sampleSeg(s, 24)) {
          if (ellipseResidual(e, p) > tol) {
            out.push(`${where}: amostra fora da elipse (${ellipseResidual(e, p).toFixed(4)})`);
            break;
          }
        }
      }
    });
  });
  const a = actual.textRect;
  const r = ref.textRect;
  if (!near(a.x, r.x) || !near(a.y, r.y) || !near(a.w, r.w) || !near(a.h, r.h)) {
    out.push(`textRect ${JSON.stringify(a)} ≠ ${JSON.stringify(r)}`);
  }
  return out;
}
