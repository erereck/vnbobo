/**
 * Serialização CANÔNICA dos documentos do projeto (`project.json`, seções, tabelas,
 * patches): importador e editor gravam SEMPRE por aqui, para que o mesmo conteúdo gere os
 * mesmos bytes (diffs limpos no git, desfazer confiável).
 *
 * Regras: 2 espaços, LF, quebra de linha no fim; chaves na ordem `CANONICAL_KEY_ORDER`
 * (identidade primeiro, depois geometria) e o resto em ordem alfabética; números
 * arredondados a `decimals` casas (sem `-0`); `undefined` omitido (como no JSON).
 */
import { round } from './units.ts';

/** Chaves que vêm primeiro, nesta ordem, em qualquer objeto. */
export const CANONICAL_KEY_ORDER: readonly string[] = [
  'format',
  'id',
  'chapter',
  'section',
  'name',
  'title',
  'kind',
  'type',
  'do',
  'op',
  'x',
  'y',
  'w',
  'h',
  'rot',
];

const RANK = new Map(CANONICAL_KEY_ORDER.map((k, i) => [k, i]));

function compareKeys(a: string, b: string): number {
  const ra = RANK.get(a);
  const rb = RANK.get(b);
  if (ra !== undefined && rb !== undefined) return ra - rb;
  if (ra !== undefined) return -1;
  if (rb !== undefined) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function canonical(value: unknown, decimals: number): unknown {
  if (typeof value === 'number') return Number.isFinite(value) ? round(value, decimals) : value;
  if (Array.isArray(value)) return value.map((v) => (v === undefined ? null : canonical(v, decimals)));
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort(compareKeys)) {
      if (obj[k] !== undefined) out[k] = canonical(obj[k], decimals);
    }
    return out;
  }
  return value;
}

/** Texto canônico de um documento JSON (ver regras no topo). */
export function serializeDocument(doc: unknown, opts: { decimals?: number } = {}): string {
  return `${JSON.stringify(canonical(doc, opts.decimals ?? 6), null, 2)}\n`;
}
