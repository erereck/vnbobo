/**
 * Argumentos das diretivas (ROTEIRO.md §3): posicionais, `chave=valor`, aspas com `\"`, `se <condição>` até o fim da
 * linha e `// comentário` no fim (fora de aspas). Exportado para a extensão (03b/03d). Puro. Dono: F8.03a.
 */
import type { SourceLocation } from './types.ts';

export interface ArgToken {
  /** `word` = palavra solta; `string` = entre aspas; `named` = `chave=valor`. */
  readonly kind: 'word' | 'string' | 'named';
  readonly key?: string;
  readonly value: string;
  /** O valor veio entre aspas. */
  readonly quoted: boolean;
  readonly at: SourceLocation;
}

export interface ParsedArgs {
  readonly tokens: readonly ArgToken[];
  /** `se <condição>` (o texto cru, sem o `se`). */
  readonly cond?: { readonly source: string; readonly at: SourceLocation };
  readonly errors: readonly { readonly message: string; readonly at: SourceLocation }[];
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_-]*=/;

/** Corta um `// comentário` do fim (fora de aspas, depois de espaço ou no começo). */
export function stripTrailingComment(text: string): string {
  let inQuote = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && inQuote) {
      i++;
      continue;
    }
    if (c === '"') inQuote = !inQuote;
    else if (!inQuote && c === '/' && text[i + 1] === '/' && (i === 0 || /\s/.test(text[i - 1] as string)))
      return text.slice(0, i).replace(/\s+$/, '');
  }
  return text;
}

/**
 * `text` = o que vem depois do nome da diretiva; `at` = a posição do 1º caractere de `text` (para as colunas).
 */
export function parseArgs(text: string, at: SourceLocation): ParsedArgs {
  const tokens: ArgToken[] = [];
  const errors: { message: string; at: SourceLocation }[] = [];
  const pos = (i: number): SourceLocation => ({ file: at.file, line: at.line, column: at.column + i });
  let i = 0;
  const n = text.length;
  const readQuoted = (start: number): { value: string; end: number } | null => {
    let out = '';
    let j = start + 1;
    while (j < n) {
      const c = text[j] as string;
      if (c === '\\' && j + 1 < n) {
        out += text[j + 1] as string;
        j += 2;
        continue;
      }
      if (c === '"') return { value: out, end: j + 1 };
      out += c;
      j++;
    }
    return null;
  };
  while (i < n) {
    const c = text[i] as string;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') break; // comentário até o fim
    if (c === '"') {
      const q = readQuoted(i);
      if (!q) {
        errors.push({ message: 'aspas sem fechar', at: pos(i) });
        break;
      }
      tokens.push({ kind: 'string', value: q.value, quoted: true, at: pos(i) });
      i = q.end;
      continue;
    }
    // palavra (ou chave=valor)
    const rest = text.slice(i);
    const key = KEY_RE.exec(rest);
    if (key) {
      const k = key[0].slice(0, -1);
      const vStart = i + key[0].length;
      if (text[vStart] === '"') {
        const q = readQuoted(vStart);
        if (!q) {
          errors.push({ message: `aspas sem fechar em ${k}=`, at: pos(vStart) });
          break;
        }
        tokens.push({ kind: 'named', key: k, value: q.value, quoted: true, at: pos(i) });
        i = q.end;
      } else {
        let j = vStart;
        while (j < n && !/\s/.test(text[j] as string)) j++;
        tokens.push({ kind: 'named', key: k, value: text.slice(vStart, j), quoted: false, at: pos(i) });
        i = j;
      }
      continue;
    }
    let j = i;
    while (j < n && !/\s/.test(text[j] as string)) j++;
    const word = text.slice(i, j);
    if (word === 'se') {
      const condStart = j;
      let k = condStart;
      while (k < n && /\s/.test(text[k] as string)) k++;
      const source = stripTrailingComment(text.slice(k)).trim();
      if (!source) errors.push({ message: '"se" sem condição', at: pos(i) });
      return { tokens, cond: { source, at: pos(k) }, errors };
    }
    tokens.push({ kind: 'word', value: word, quoted: false, at: pos(i) });
    i = j;
  }
  return { tokens, errors };
}

/** Os `chave=valor` de uma lista de argumentos (o 1º de cada chave; a repetição é conferida pelo analisador). */
export function namedArgs(tokens: readonly ArgToken[]): Map<string, ArgToken> {
  const out = new Map<string, ArgToken>();
  for (const t of tokens) if (t.kind === 'named' && t.key !== undefined && !out.has(t.key)) out.set(t.key, t);
  return out;
}

/** As palavras e textos soltos (posicionais), na ordem. */
export function positionalArgs(tokens: readonly ArgToken[]): ArgToken[] {
  return tokens.filter((t) => t.kind !== 'named');
}

/** `x%,y%` ou `x%,y%,l%,a%` (o `%` é opcional) → frações 0..1. */
export function parsePercentBox(value: string): { x: number; y: number; w?: number; h?: number } | null {
  const parts = value.split(',').map((p) => p.trim());
  if (parts.length !== 2 && parts.length !== 4) return null;
  const nums = parts.map((p) => (/^-?\d+(?:[.,]\d+)?%?$/.test(p) ? Number(p.replace('%', '').replace(',', '.')) : NaN));
  if (nums.some((v) => !Number.isFinite(v))) return null;
  const [x, y, w, h] = nums.map((v) => v / 100) as [number, number, number?, number?];
  return w === undefined || h === undefined ? { x, y } : { x, y, w, h };
}
