/**
 * Comandos de caminho do formato → `d` SVG, com o `arcTo` do OOXML convertido.
 *
 * `arcTo` (ECMA-376 Part 1, §20.1.9) NÃO é o arco do SVG: é relativo ao ponto atual, com
 * raios `wR`/`hR`, ângulo inicial `stAng` e varredura `swAng`. O ponto atual está na elipse
 * no ângulo `stAng`; o arco anda `swAng` (positivo = horário, com y para baixo).
 *
 * Os ângulos são VISUAIS (direção do raio a partir do centro), não paramétricos: numa elipse
 * com `wR ≠ hR`, o ponto no ângulo θ é `centro + (wR·cos t, hR·sin t)` com
 * `t = atan2(wR·sin θ, hR·cos θ)`. É a leitura que os próprios presets exigem (ex. `pie`
 * calcula o ponto inicial com `cat2 wd2 (cos hd2 θ) (sin wd2 θ)`, exatamente este `t`) e a
 * que LibreOffice e Apache POI implementam. Nos múltiplos de 90° os dois ângulos coincidem.
 *
 * A conversão é feita no espaço do CAMINHO (raios do caminho); escalar para a caixa
 * (`w/pathW`, `h/pathH`) preserva o ângulo paramétrico, então os pontos escalados continuam
 * certos mesmo com escala não uniforme. Cada arco é dividido nos múltiplos de 90° do ângulo
 * paramétrico (pedaços ≤ 90°, sem ambiguidade de `large-arc` e sem o problema do círculo
 * completo, que um único `A` do SVG não representa). Raio zero (elipse degenerada) vira `L`.
 */
import type { PathCommand } from '@vnbobo/format';

const DEG = Math.PI / 180;
const HALF_PI = Math.PI / 2;
const TWO_PI = Math.PI * 2;
const EPS = 1e-9;

/** Número para o `d`: até 3 casas (0,001 pt), sem zeros à direita, sem `-0`. */
export function formatNumber(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return r === 0 ? '0' : String(r);
}

/**
 * Ângulo paramétrico `t` (rad) do ponto da elipse de raios `a`, `b` que está no ângulo
 * VISUAL `theta` (rad). Mantém a volta (`theta` + 360° → `t` + 360°). Raio ≤ 0 ou círculo:
 * devolve `theta`.
 */
export function parametricAngle(theta: number, a: number, b: number): number {
  if (!(a > 0) || !(b > 0) || a === b) return theta;
  let d = Math.atan2(a * Math.sin(theta), b * Math.cos(theta)) - theta;
  d -= TWO_PI * Math.round(d / TWO_PI);
  return theta + d;
}

/** Geometria de um `arcTo` no espaço do caminho. */
export interface OoxmlArc {
  /** Centro da elipse. */
  cx: number;
  cy: number;
  /** Raios com sinal, como vieram. */
  rx: number;
  ry: number;
  /** Ângulos paramétricos (rad): início, divisões nos múltiplos de 90°, fim. */
  ts: number[];
  /** Ponto final. */
  x: number;
  y: number;
}

/** Varredura máxima tratada (10 voltas): além disso o arco só repassaria pelo mesmo traço. */
const MAX_SWEEP_DEG = 3600;

/**
 * Resolve um `arcTo` OOXML a partir do ponto atual (`px`, `py`): raios `wR`/`hR` e ângulos em
 * GRAUS (formato). Nada de SVG aqui — usado também pelos testes de amostragem. Varredura acima de
 * 10 voltas (só em XML malformado) é reduzida mantendo o ângulo final, para o trabalho ficar limitado.
 */
export function ooxmlArc(px: number, py: number, wR: number, hR: number, stDeg: number, swDeg: number): OoxmlArc {
  const a = Math.abs(wR);
  const b = Math.abs(hR);
  const sweep = Math.abs(swDeg) > MAX_SWEEP_DEG ? Math.sign(swDeg) * (MAX_SWEEP_DEG + (Math.abs(swDeg) % 360)) : swDeg;
  const t1 = parametricAngle(stDeg * DEG, a, b);
  const t2 = parametricAngle((stDeg + sweep) * DEG, a, b);
  const cx = px - wR * Math.cos(t1);
  const cy = py - hR * Math.sin(t1);
  const ts = [t1];
  if (t2 > t1) {
    for (let k = Math.floor(t1 / HALF_PI + EPS) + 1; k * HALF_PI < t2 - EPS; k++) ts.push(k * HALF_PI);
  } else if (t2 < t1) {
    for (let k = Math.ceil(t1 / HALF_PI - EPS) - 1; k * HALF_PI > t2 + EPS; k--) ts.push(k * HALF_PI);
  }
  ts.push(t2);
  return { cx, cy, rx: wR, ry: hR, ts, x: cx + wR * Math.cos(t2), y: cy + hR * Math.sin(t2) };
}

/**
 * Converte comandos do formato (espaço do caminho `pathW × pathH`) em `d` SVG na caixa
 * `w × h`. Trata o `arcTo` OOXML (relativo ao ponto atual, ângulos em graus) — que NÃO é
 * o arco do SVG. `pathW`/`pathH` ≤ 0 = mesmo espaço da caixa (sem escala).
 */
export function commandsToSvgPath(
  commands: readonly PathCommand[],
  pathW: number,
  pathH: number,
  w: number,
  h: number,
): string {
  const sx = pathW > 0 ? w / pathW : 1;
  const sy = pathH > 0 ? h / pathH : 1;
  const p = (x: number, y: number): string => `${formatNumber(x * sx)},${formatNumber(y * sy)}`;
  const out: string[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let started = false;
  /** Tamanho de `out` logo depois do último M/Z: nada desenhado desde então = subcaminho vazio. */
  let mark = 0;
  const ensureStarted = (): void => {
    if (!started) {
      out.push(`M${p(x, y)}`);
      startX = x;
      startY = y;
      started = true;
      mark = out.length;
    }
  };
  for (const c of commands) {
    switch (c[0]) {
      case 'M':
        x = startX = c[1];
        y = startY = c[2];
        out.push(`M${p(x, y)}`);
        started = true;
        mark = out.length;
        break;
      case 'L':
        ensureStarted();
        x = c[1];
        y = c[2];
        out.push(`L${p(x, y)}`);
        break;
      case 'C':
        ensureStarted();
        out.push(`C${p(c[1], c[2])} ${p(c[3], c[4])} ${p(c[5], c[6])}`);
        x = c[5];
        y = c[6];
        break;
      case 'Q':
        ensureStarted();
        out.push(`Q${p(c[1], c[2])} ${p(c[3], c[4])}`);
        x = c[3];
        y = c[4];
        break;
      case 'A': {
        ensureStarted();
        const arc = ooxmlArc(x, y, c[1], c[2], c[3], c[4]);
        const rx = Math.abs(arc.rx * sx);
        const ry = Math.abs(arc.ry * sy);
        const orient = Math.sign(arc.rx) * Math.sign(arc.ry);
        // Raios nulos: o arco não sai do lugar (ex. `roundRect` com ajuste 0).
        const pieces = arc.rx === 0 && arc.ry === 0 ? 0 : arc.ts.length;
        for (let i = 1; i < pieces; i++) {
          const ta = arc.ts[i - 1] as number;
          const tb = arc.ts[i] as number;
          if (tb === ta) continue;
          const ex = arc.cx + arc.rx * Math.cos(tb);
          const ey = arc.cy + arc.ry * Math.sin(tb);
          if (rx === 0 || ry === 0) out.push(`L${p(ex, ey)}`);
          else {
            const sweep = (tb - ta) * orient > 0 ? 1 : 0;
            out.push(`A${formatNumber(rx)},${formatNumber(ry)} 0 0 ${sweep} ${p(ex, ey)}`);
          }
        }
        x = arc.x;
        y = arc.y;
        break;
      }
      case 'Z':
        // `close` de subcaminho vazio (o padrão tem `moveTo, close, lnTo` nos 6 accentCallout*)
        // não é emitido: não muda o ponto atual e evita um ponto de "cap" no contorno.
        if (started && out.length > mark) out.push('Z');
        mark = out.length;
        x = startX;
        y = startY;
        break;
    }
  }
  return out.join(' ');
}
