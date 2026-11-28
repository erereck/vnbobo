/**
 * Planilha em TEXTO (F6, L05): o que o Excel/Planilhas Google põem na área de transferência (TSV — tabulação entre
 * colunas, aspas em volta da célula com quebra de linha/tabulação/aspas) e os arquivos `.csv` (vírgula ou, no Excel
 * em português, ponto e vírgula). Ler (`parseDelimited`) e escrever (`toDelimited`) com as MESMAS regras: copiar da
 * grade e colar no Excel (e de volta) não perde nada.
 *
 * PURO.
 */

/** Separador de colunas. */
export type Delimiter = '\t' | ',' | ';';

/**
 * Qual separador um texto usa: tabulação (o que vem da área de transferência) se houver; senão, entre `;` e `,`, o
 * que aparece mais na 1ª linha fora de aspas (o `.csv` do Excel em português usa `;`).
 */
export function detectDelimiter(text: string): Delimiter {
  if (text.includes('\t')) return '\t';
  let semi = 0;
  let comma = 0;
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c === ';') semi++;
    else if (!quoted && c === ',') comma++;
  }
  return semi > comma ? ';' : comma > 0 ? ',' : '\t';
}

/**
 * Texto → linhas × células. Aspas: `"a""b"` = `a"b`; dentro de aspas, separador e quebra de linha fazem parte da
 * célula. `\r\n`, `\n` e `\r` quebram linha. A quebra de linha FINAL (o Excel sempre põe) não cria linha vazia. Sem
 * `delimiter`, detecta (`detectDelimiter`).
 */
export function parseDelimited(text: string, delimiter: Delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let quoted = false;
  let started = false; // a linha atual tem algo (para a quebra final não criar linha)
  const endCell = (): void => {
    row.push(cell);
    cell = '';
  };
  const endRow = (): void => {
    endCell();
    rows.push(row);
    row = [];
    started = false;
  };
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // BOM do Excel
  while (i < src.length) {
    const c = src[i] as string;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += c;
      i++;
      continue;
    }
    if (c === '"' && cell === '') {
      quoted = true;
      started = true;
      i++;
      continue;
    }
    if (c === delimiter) {
      endCell();
      started = true;
      i++;
      continue;
    }
    if (c === '\r' || c === '\n') {
      endRow();
      i += c === '\r' && src[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    cell += c;
    started = true;
    i++;
  }
  if (started || cell !== '' || row.length) endRow();
  return rows;
}

/** Uma célula precisa de aspas para o separador dado? */
function needsQuotes(cell: string, delimiter: Delimiter): boolean {
  return cell.includes(delimiter) || cell.includes('"') || cell.includes('\n') || cell.includes('\r');
}

/** Linhas × células → texto (o que o Excel aceita colar). Termina com quebra de linha. */
export function toDelimited(rows: readonly (readonly string[])[], delimiter: Delimiter = '\t'): string {
  return rows
    .map((r) => r.map((c) => (needsQuotes(c, delimiter) ? `"${c.replaceAll('"', '""')}"` : c)).join(delimiter))
    .map((line) => `${line}\r\n`)
    .join('');
}

/** Os bytes 0x80–0x9F do Windows-1252 (o resto do 1252 = Latin-1: o byte é o código). */
const CP1252_HIGH =
  '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f' +
  '\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';

/** Windows-1252 sem `TextDecoder` (ambiente sem os rótulos legados). */
function decodeCp1252(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b >= 0x80 && b <= 0x9f ? CP1252_HIGH[b - 0x80] : String.fromCharCode(b);
  return out;
}

/**
 * Bytes de um `.csv`/`.txt` → texto. O "CSV (separado por vírgulas)" do Excel em português grava **Windows-1252**
 * ("Preço", "Maçã" em 1 byte por letra), o "CSV UTF-8" grava UTF-8 com BOM e o "Texto Unicode" grava UTF-16 com BOM:
 * BOM de UTF-16 → UTF-16; senão UTF-8 ESTRITO (o BOM sai) e, se não for UTF-8 válido, Windows-1252 — ler o 1252 como
 * UTF-8 trocaria cada acento por "�" (perda silenciosa nas chaves e nos nomes das colunas).
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1252').decode(bytes);
    } catch {
      return decodeCp1252(bytes);
    }
  }
}
