/**
 * Pixels PUROS dos Efeitos Artísticos no editor (sem DOM: roda no Worker das ferramentas de imagem e nos testes em
 * Node): a REDUÇÃO por média de área (pré-multiplicada pelo alfa — sem halo escuro na borda de um PNG recortado) que
 * prepara a base das miniaturas da galeria e da prévia do palco, e a imagem de AMOSTRA sintética que a galeria mostra
 * quando nada com imagem está selecionado (céu, sol, morro, uma figura — cores e bordas para os efeitos mostrarem o
 * que fazem). Nada de conteúdo dos jogos.
 */

export interface Rgba {
  rgba: Uint8Array;
  w: number;
  h: number;
}

/** Tamanho que cabe em `maxPixels` mantendo a proporção (nunca aumenta). */
export function fitPixels(w: number, h: number, maxPixels: number): { w: number; h: number } {
  const px = w * h;
  if (px <= maxPixels || px === 0) return { w, h };
  const k = Math.sqrt(maxPixels / px);
  return { w: Math.max(1, Math.floor(w * k)), h: Math.max(1, Math.floor(h * k)) };
}

/**
 * Reduz por MÉDIA DE ÁREA (cada pixel de saída = a média ponderada pela cobertura dos pixels de entrada), com as cores
 * pré-multiplicadas pelo alfa. Já cabe = cópia.
 */
export function downscaleRgba(src: Uint8Array, w: number, h: number, maxPixels: number): Rgba {
  const out = fitPixels(w, h, maxPixels);
  if (out.w === w && out.h === h) return { rgba: src.slice(), w, h };
  const { w: ow, h: oh } = out;
  const sx = w / ow;
  const sy = h / oh;
  const dst = new Uint8Array(ow * oh * 4);
  // pesos por coluna (reaproveitados em todas as linhas)
  const colStart = new Int32Array(ow);
  const colEnd = new Int32Array(ow);
  const colW: Float64Array[] = [];
  for (let x = 0; x < ow; x++) {
    const x0 = x * sx;
    const x1 = x0 + sx;
    const a = Math.floor(x0);
    const b = Math.min(w, Math.ceil(x1));
    colStart[x] = a;
    colEnd[x] = b;
    const ws = new Float64Array(b - a);
    for (let i = a; i < b; i++) ws[i - a] = Math.min(i + 1, x1) - Math.max(i, x0);
    colW.push(ws);
  }
  const acc = new Float64Array(ow * 4);
  for (let y = 0; y < oh; y++) {
    acc.fill(0);
    const y0 = y * sy;
    const y1 = y0 + sy;
    const ya = Math.floor(y0);
    const yb = Math.min(h, Math.ceil(y1));
    for (let j = ya; j < yb; j++) {
      const wy = Math.min(j + 1, y1) - Math.max(j, y0);
      const row = j * w * 4;
      for (let x = 0; x < ow; x++) {
        const a = colStart[x] as number;
        const b = colEnd[x] as number;
        const ws = colW[x] as Float64Array;
        let r = 0;
        let g = 0;
        let bl = 0;
        let al = 0;
        for (let i = a; i < b; i++) {
          const k = row + i * 4;
          const wt = (ws[i - a] as number) * wy;
          const alpha = (src[k + 3] as number) * wt;
          r += (src[k] as number) * alpha;
          g += (src[k + 1] as number) * alpha;
          bl += (src[k + 2] as number) * alpha;
          al += alpha;
        }
        const o = x * 4;
        acc[o] = (acc[o] as number) + r;
        acc[o + 1] = (acc[o + 1] as number) + g;
        acc[o + 2] = (acc[o + 2] as number) + bl;
        acc[o + 3] = (acc[o + 3] as number) + al;
      }
    }
    const area = sx * sy;
    for (let x = 0; x < ow; x++) {
      const o = x * 4;
      const al = acc[o + 3] as number;
      const d = (y * ow + x) * 4;
      if (al <= 0) continue; // transparente continua transparente (cor 0)
      dst[d] = Math.round((acc[o] as number) / al);
      dst[d + 1] = Math.round((acc[o + 1] as number) / al);
      dst[d + 2] = Math.round((acc[o + 2] as number) / al);
      dst[d + 3] = Math.round(al / area);
    }
  }
  return { rgba: dst, w: ow, h: oh };
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Imagem de AMOSTRA (`w × h`, opaca): céu em degradê, sol, nuvem, morros, uma árvore e uma figura com rosto — bordas
 * nítidas, tons de pele, sombras e áreas lisas, para cada efeito mostrar o seu jeito na galeria.
 */
export function sampleImage(w = 192, h = 144): Rgba {
  const rgba = new Uint8Array(w * h * 4);
  const s = Math.min(w, h);
  const sun = { x: w * 0.78, y: h * 0.26, r: s * 0.14 };
  const head = { x: w * 0.36, y: h * 0.47, r: s * 0.11 };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = y / h;
      // céu: azul em cima, pêssego no horizonte
      let r = mix(70, 250, t * 1.1);
      let g = mix(130, 190, t);
      let b = mix(220, 160, t);
      const ds = Math.hypot(x - sun.x, y - sun.y);
      if (ds < sun.r) {
        r = 255;
        g = 214;
        b = 90;
      } else if (ds < sun.r * 1.6) {
        const k = 1 - (ds - sun.r) / (sun.r * 0.6);
        r = mix(r, 255, k * 0.5);
        g = mix(g, 220, k * 0.5);
        b = mix(b, 140, k * 0.5);
      }
      // nuvem
      const cl =
        Math.hypot((x - w * 0.22) / 1.8, y - h * 0.2) < s * 0.07 ||
        Math.hypot((x - w * 0.3) / 1.6, y - h * 0.17) < s * 0.08;
      if (cl) {
        r = 245;
        g = 247;
        b = 252;
      }
      // morros
      const hill1 = h * (0.68 + 0.06 * Math.sin((x / w) * 6.2));
      const hill2 = h * (0.78 + 0.05 * Math.cos((x / w) * 4.1 + 1));
      if (y > hill1) {
        r = 70;
        g = 140;
        b = 80;
      }
      if (y > hill2) {
        const k = (y - hill2) / (h - hill2);
        r = mix(50, 30, k);
        g = mix(110, 70, k);
        b = mix(60, 40, k);
      }
      // árvore
      if (Math.abs(x - w * 0.12) < s * 0.025 && y > h * 0.55 && y < h * 0.8) {
        r = 100;
        g = 64;
        b = 36;
      }
      if (Math.hypot(x - w * 0.12, y - h * 0.5) < s * 0.1) {
        r = 40;
        g = 120;
        b = 50;
      }
      // figura: corpo (camisa vermelha) e rosto
      const body = Math.abs(x - head.x) < s * 0.13 * (1 - Math.max(0, (h * 0.62 - y) / (h * 0.3))) && y > h * 0.58;
      if (body) {
        r = 200;
        g = 50;
        b = 60;
      }
      const dh = Math.hypot(x - head.x, y - head.y);
      if (dh < head.r) {
        r = 240;
        g = 196;
        b = 160;
        // cabelo
        if (y < head.y - head.r * 0.35) {
          r = 60;
          g = 40;
          b = 30;
        }
        // olhos
        if (Math.hypot(x - (head.x - head.r * 0.38), y - head.y) < s * 0.012) r = g = b = 30;
        if (Math.hypot(x - (head.x + head.r * 0.38), y - head.y) < s * 0.012) r = g = b = 30;
      }
      const i = (y * w + x) * 4;
      rgba[i] = Math.round(r);
      rgba[i + 1] = Math.round(g);
      rgba[i + 2] = Math.round(b);
      rgba[i + 3] = 255;
    }
  }
  return { rgba, w, h };
}
