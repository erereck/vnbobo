/**
 * Normalização do texto para o casamento (F7_DESENHO §16: "normalizado — sem acento/maiúscula"):
 * - escapes de JSON/JS (`\n`, `é`) e entidades HTML comuns viram o caractere;
 * - NFD sem marcas combinantes, minúsculas;
 * - PALAVRAS = sequências de `[a-z0-9]` (o resto separa) — para textos, nomes e nomes de arquivo;
 * - SUBPALAVRAS = identificadores quebrados em camelCase/sublinhado/dígitos — para os nomes estruturais (classe B:
 *   `PortaAzul` casa `portaAzulAberta` e "Porta Azul").
 */

/**
 * Entidades HTML NOMEADAS comuns no pt-BR (as letras acentuadas viram a letra sem acento: o casamento é sem acento
 * de qualquer jeito) e as de pontuação. As numéricas (`&#227;`, `&#xE3;`) são decodificadas à parte.
 */
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  nbsp: ' ',
  amp: '&',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  ordm: 'º',
  ordf: 'ª',
  iexcl: '¡',
  iquest: '¿',
  szlig: 'ss',
};
const ACCENT_ENTITY = /&([A-Za-z])(acute|grave|circ|tilde|uml|cedil|ring);/g;

/** Caractere de uma entidade numérica (fora do Unicode: deixa como estava). */
const codePoint = (n: number, original: string): string => (n <= 0x10ffff ? String.fromCodePoint(n) : original);

/** Tira escapes de string de JSON/JS e entidades HTML (o texto vazado pode estar escapado). */
export function unescapeText(raw: string): string {
  return raw
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\[nrtbfv]/g, ' ')
    .replace(/&#(\d{1,7});/g, (m: string, d: string) => codePoint(Number(d), m))
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (m: string, h: string) => codePoint(parseInt(h, 16), m))
    .replace(ACCENT_ENTITY, (_, letter: string) => letter)
    .replace(/&([a-z]+);/g, (m: string, e: string) => NAMED_ENTITIES[e] ?? m);
}

/** Sem acento e em minúsculas (sem mexer no resto). */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/** Palavras normalizadas de um texto curto (dicionário). */
export function normWords(s: string): string[] {
  return fold(unescapeText(s))
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Forma canônica de um termo (palavras unidas por um espaço). */
export const normTerm = (s: string): string => normWords(s).join(' ');

/** Letras e dígitos de um termo normalizado (sem espaços). */
export const letterCount = (words: readonly string[]): number => words.reduce((n, w) => n + w.length, 0);

/** Fluxo de palavras de um arquivo, com a linha (1-based) de cada uma. */
export interface WordStream {
  words: string[];
  lines: Uint32Array;
  /**
   * `dots[i] === 1`: a palavra i vem LOGO depois de um ponto (`Tema.mp3` → a extensão). Só no `wordStream`: é o que
   * separa um nome de arquivo escrito como nome de arquivo (`Tema.mp3`) das mesmas palavras num texto ("Tema MP3").
   */
  dots?: Uint8Array;
}

/**
 * Marcas de HTML de TEXTO (de linha e de bloco: `<b>`, `</p>`, `<span class="x">`, `<br/>`), sem diferenciar
 * maiúsculas. Lista fechada de propósito: um genérico do TypeScript (`Array<string>`, `<T>`) não é marca.
 */
const TEXT_TAG =
  /<\/?(?:a|abbr|b|bdi|bdo|big|blockquote|br|button|caption|cite|code|dd|del|dfn|div|dt|em|figcaption|font|h[1-6]|i|ins|kbd|label|legend|li|mark|nobr|p|q|rp|rt|ruby|s|samp|small|span|strike|strong|sub|summary|sup|td|th|time|tt|u|var|wbr)\b[^<>]*>/gi;

/**
 * F8.12 — o texto (JÁ sem escapes) com as marcas de HTML de texto trocadas por espaço, mantendo as quebras de linha
 * de dentro delas (a linha de cada palavra não muda). `undefined` = não há marca: um texto quebrado por
 * `<b>…</b>` ("<b>Fulano saiu</b> cedo") vira a sequência de palavras que vazou, sem o "b" no meio.
 */
export function stripTextTags(text: string): string | undefined {
  TEXT_TAG.lastIndex = 0;
  if (!TEXT_TAG.test(text)) return undefined;
  return text.replace(TEXT_TAG, (m) => ` ${'\n'.repeat(m.split('\n').length - 1)}`);
}

/**
 * Quebra um texto inteiro em palavras normalizadas guardando a linha de cada uma. `unescaped`: o texto já passou
 * pelo `unescapeText` (não desfaz os escapes duas vezes).
 */
export function wordStream(raw: string, opts: { unescaped?: boolean } = {}): WordStream {
  const text = fold(opts.unescaped ? raw : unescapeText(raw));
  const words: string[] = [];
  const lines: number[] = [];
  const dots: number[] = [];
  let line = 1;
  let start = -1;
  for (let i = 0; i <= text.length; i++) {
    const c = i < text.length ? text.charCodeAt(i) : 10;
    const alnum = (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
    if (alnum) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0) {
      words.push(text.slice(start, i));
      lines.push(line);
      dots.push(start > 0 && text.charCodeAt(start - 1) === 46 ? 1 : 0);
      start = -1;
    }
    if (c === 10) line++;
  }
  return { words, lines: Uint32Array.from(lines), dots: Uint8Array.from(dots) };
}

/**
 * Subpalavras de um identificador ou nome: `PortaAzulAberta` → porta azul aberta; `MotorDoJogo2` → motor do jogo 2;
 * `MAX_HP` → max hp. Sem acento, minúsculas.
 */
export function subwords(s: string): string[] {
  const out: string[] = [];
  for (const token of s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .split(/[^A-Za-z0-9]+/)) {
    if (!token) continue;
    const parts = token
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([A-Za-z])(\d)/g, '$1 $2')
      .replace(/(\d)([A-Za-z])/g, '$1 $2')
      .split(' ');
    for (const p of parts) if (p) out.push(p.toLowerCase());
  }
  return out;
}

/** Fluxo de subpalavras de um arquivo (para a classe B), com a linha de cada uma. */
export function subwordStream(raw: string): WordStream {
  const words: string[] = [];
  const lines: number[] = [];
  const text = unescapeText(raw);
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i < text.length && text.charCodeAt(i) !== 10) continue;
    for (const w of subwords(text.slice(lineStart, i))) {
      words.push(w);
      lines.push(line);
    }
    line++;
    lineStart = i + 1;
  }
  return { words, lines: Uint32Array.from(lines) };
}

/** Linha média longa = arquivo minificado (bundle). */
export function averageLineLength(raw: string): number {
  let lines = 1;
  for (let i = 0; i < raw.length; i++) if (raw.charCodeAt(i) === 10) lines++;
  return raw.length / lines;
}
