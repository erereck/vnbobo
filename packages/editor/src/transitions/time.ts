/**
 * Tempos como o PowerPoint em português mostra e aceita (dono: E10) — PURO.
 *
 * - Duração e Atraso: segundos com 2 casas, "00,50" (aceita "0,5", "0.5", "1", "1,25 s", "500 ms").
 * - "Após" do Avançar Slide: "mm:ss,00" — "00:02,50" (aceita também só segundos: "2,5").
 */

const two = (n: number): string => String(n).padStart(2, '0');

/** ms → "00,50" (segundos com 2 casas, parte inteira com 2 dígitos). */
export function formatSeconds(ms: number): string {
  const cs = Math.round(Math.max(0, ms) / 10);
  return `${two(Math.floor(cs / 100))},${two(cs % 100)}`;
}

/** "0,5" / "1.25" / "1,25 s" / "500 ms" → ms (`null` se não for tempo). */
export function parseSeconds(text: string, max = 3_600_000): number | null {
  const t = text.trim().toLowerCase();
  const ms = /^(\d+(?:[.,]\d+)?)\s*ms$/.exec(t);
  if (ms) return Math.min(max, Math.round(Number((ms[1] as string).replace(',', '.'))));
  const m = /^(\d*(?:[.,]\d+)?|\d+)\s*s?$/.exec(t);
  if (!m || !m[1]) return null;
  const v = Number((m[1] as string).replace(',', '.'));
  return Number.isFinite(v) ? Math.min(max, Math.round(v * 1000)) : null;
}

/** ms → "mm:ss,00". */
export function formatClock(ms: number): string {
  const cs = Math.round(Math.max(0, ms) / 10);
  const s = Math.floor(cs / 100);
  return `${two(Math.floor(s / 60))}:${two(s % 60)},${two(cs % 100)}`;
}

/** "mm:ss,00" (ou só segundos) → ms (`null` se não for tempo). */
export function parseClock(text: string): number | null {
  const m = /^\s*(\d{1,3}):(\d{1,2}(?:[.,]\d+)?)\s*$/.exec(text);
  if (m) {
    const s = Number((m[2] as string).replace(',', '.'));
    if (!Number.isFinite(s) || s >= 60) return null;
    return Math.round((Number(m[1]) * 60 + s) * 1000);
  }
  return parseSeconds(text);
}
