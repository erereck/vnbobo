/**
 * Texto das caixas (ROTEIRO.md §2.1): ênfase `**negrito**`/`*itálico*`, escapes `\*`, `\^`, `\\` e a âncora `^chave`
 * no fim. Puro. Dono: F8.03a.
 */
import { sha256Hex, type LineRun } from '@vnbobo/format';

export const ANCHOR_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Separa a âncora ` ^chave` do fim do texto (um `\^` escapado não conta). */
export function splitAnchor(text: string): { text: string; anchor?: string; anchorColumn?: number } {
  const m = /(\s)\^([^\s^]+)\s*$/.exec(text);
  if (!m || m.index === undefined) return { text };
  const key = m[2] as string;
  if (!ANCHOR_RE.test(key)) return { text };
  return { text: text.slice(0, m.index).replace(/\s+$/, ''), anchor: key, anchorColumn: m.index + 2 };
}

interface Marker {
  readonly type: '**' | '*';
  readonly start: number;
}

export interface MarkupResult {
  readonly runs: LineRun[];
  /** O texto sem marcação (o que o jogador lê). */
  readonly plain: string;
  /** Marcadores sem par (viraram texto). */
  readonly unpaired: number;
}

/** Texto do roteiro → trechos com ênfase (`LineRun[]`). */
export function parseMarkup(text: string): MarkupResult {
  // 1) marcadores e escapes
  const markers: Marker[] = [];
  const escaped = new Set<number>();
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && i + 1 < text.length && '*^\\'.includes(text[i + 1] as string)) {
      escaped.add(i);
      i++;
      continue;
    }
    if (c === '*') {
      if (text[i + 1] === '*') {
        markers.push({ type: '**', start: i });
        i++;
      } else markers.push({ type: '*', start: i });
    }
  }
  // 2) pares por tipo (1º com 2º, 3º com 4º…); o último ímpar vira texto
  const active = new Set<number>();
  let unpaired = 0;
  for (const type of ['**', '*'] as const) {
    const list = markers.filter((m) => m.type === type);
    const pairs = list.length - (list.length % 2);
    for (let k = 0; k < pairs; k++) active.add((list[k] as Marker).start);
    if (list.length % 2) unpaired++;
  }
  // 3) trechos
  const runs: LineRun[] = [];
  let bold = false;
  let italic = false;
  let buf = '';
  let plain = '';
  const flush = (): void => {
    if (!buf) return;
    const last = runs[runs.length - 1];
    if (last && !!last.bold === bold && !!last.italic === italic) last.text += buf;
    else runs.push({ text: buf, ...(bold ? { bold: true } : {}), ...(italic ? { italic: true } : {}) });
    buf = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (escaped.has(i)) {
      buf += text[i + 1] as string;
      plain += text[i + 1] as string;
      i++;
      continue;
    }
    if (c === '*' && active.has(i)) {
      flush();
      if (text[i + 1] === '*') {
        bold = !bold;
        i++;
      } else italic = !italic;
      continue;
    }
    if (c === '*' && text[i + 1] === '*' && !active.has(i)) {
      buf += '**';
      plain += '**';
      i++;
      continue;
    }
    buf += c;
    plain += c;
  }
  flush();
  if (runs.length === 0) runs.push({ text: '' });
  return { runs, plain, unpaired };
}

/** Texto normalizado para o alinhamento de IDs (§8): sem marcação, espaços colapsados. */
export function normalizeText(plain: string): string {
  return plain.replace(/\s+/g, ' ').trim();
}

/** Hash curto do texto normalizado (16 hex do SHA-256). */
export function textHash(plain: string): string {
  return sha256Hex(normalizeText(plain)).slice(0, 16);
}

/** Texto de opção/rótulo normalizado para chave (minúsculas, sem acento, só letras e números). */
export function keyText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}
