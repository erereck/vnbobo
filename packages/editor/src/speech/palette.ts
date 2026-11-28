/**
 * Cores dos PERSONAGENS NOVOS (Jogo › Personagens › Novo personagem e os nomes novos do Modo Roteiro) — PURO.
 *
 * W19 (autor-10): antes a cor era `paleta[n % 8]` — com 17 personagens, 8 grupos com a mesma cor (Ana, Íris e Raquel
 * iguais), e é pela cor que a aba Fala, as etiquetas e o Modo Roteiro distinguem quem fala. Agora: as cores da paleta
 * que NENHUM personagem usa (na ordem; contraste com o texto branco da etiqueta), depois cores geradas o mais longe
 * possível das que já estão em uso.
 */

/** A paleta (escura o bastante para o texto branco da etiqueta; matizes distantes entre si). */
export const CHARACTER_PALETTE: readonly string[] = [
  '#D2486C',
  '#2F78BE',
  '#3E8E41',
  '#B5651D',
  '#7B4FB0',
  '#00838F',
  '#C0392B',
  '#5D6D7E',
  '#283593',
  '#8E7300',
  '#A0208E',
  '#5C7A0A',
  '#E2560E',
  '#6D4C41',
  '#1F6F5C',
];

type Rgb = readonly [number, number, number];

function rgbOf(hex: string | undefined): Rgb | null {
  const m = /^#?([0-9a-f]{6})/i.exec(hex ?? '');
  if (!m) return null;
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const hex2 = (n: number): string =>
  Math.round(Math.max(0, Math.min(255, n)))
    .toString(16)
    .padStart(2, '0');
const hexOf = (c: Rgb): string => `#${hex2(c[0])}${hex2(c[1])}${hex2(c[2])}`.toUpperCase();

/** HSL (graus, 0–1, 0–1) → RGB. */
function hsl(h: number, s: number, l: number): Rgb {
  const k = (n: number): number => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

/** Distância perceptual simples ("redmean") entre duas cores. */
function distance(a: Rgb, b: Rgb): number {
  const r = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}

/** Candidatas geradas (matiz a cada 10°, duas luminosidades escuras — o texto branco continua legível). */
const GENERATED: readonly Rgb[] = Array.from({ length: 36 }, (_, i) => i * 10).flatMap((h) => [
  hsl(h, 0.62, 0.36),
  hsl(h, 0.45, 0.28),
]);

/**
 * As `count` cores dos próximos personagens, dado o que já está em `used` (as cores dos personagens existentes): as da
 * `palette` que ninguém usa (na ordem); esgotadas, a gerada mais distante de todas as em uso.
 */
export function nextCharacterColors(
  used: readonly (string | undefined)[],
  count = 1,
  palette: readonly string[] = CHARACTER_PALETTE,
): string[] {
  const taken = used.map((c) => rgbOf(c)).filter((c): c is Rgb => c !== null);
  const takenHex = new Set(taken.map(hexOf));
  const out: string[] = [];
  for (const p of palette) {
    if (out.length >= count) return out;
    const c = rgbOf(p);
    if (!c || takenHex.has(hexOf(c))) continue;
    out.push(hexOf(c));
    taken.push(c);
    takenHex.add(hexOf(c));
  }
  while (out.length < count) {
    let best: Rgb | null = null;
    let bestD = -1;
    for (const g of GENERATED) {
      const d = taken.length ? Math.min(...taken.map((t) => distance(g, t))) : Infinity;
      if (d > bestD) {
        bestD = d;
        best = g;
      }
    }
    const c = best as Rgb;
    out.push(hexOf(c));
    taken.push(c);
  }
  return out;
}

/** A cor do próximo personagem. */
export function nextCharacterColor(used: readonly (string | undefined)[]): string {
  return nextCharacterColors(used, 1)[0] as string;
}
