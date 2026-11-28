/**
 * Fontes de SÍMBOLOS (Wingdings, Webdings, Symbol…): os caracteres são gravados como códigos
 * de 8 bits — na área de uso privado U+F020–U+F0FF (`a:sym`, e o PowerPoint também aceita
 * U+F000–U+F01F) ou como ASCII comum quando a PRÓPRIA fonte latina é de símbolos
 * (ex.: "Fase 2" escrito em Webdings vira ícones). No Android esses códigos viram "tofu"
 * ou letras comuns: o importador troca pelo equivalente Unicode quando há mapeamento
 * CONFIÁVEL e de mesma aparência, senão marca o objeto para `raster` (FORMATO §6.2).
 *
 * Só entram aqui mapeamentos para caracteres do PLANO BÁSICO (BMP): trocar 1 código PUA por
 * um caractere astral mudaria os deslocamentos UTF-16 dos alvos de animação por caractere.
 * Webdings, Wingdings 2/3, Marlett etc. não têm tabela: sempre `raster`.
 *
 * Dono: agente IMPORTER-TEXT.
 */

/** Família de símbolos conhecida (chave das tabelas). `other` = símbolos sem tabela. */
export type SymbolFontKind = 'wingdings' | 'symbol' | 'webdings' | 'other';

/** Início/fim do bloco PUA usado pelas fontes de símbolos no Office (F000 + código de 8 bits). */
export const SYMBOL_PUA_START = 0xf000;
export const SYMBOL_PUA_END = 0xf0ff;

const KNOWN_SYMBOL_FONTS: Readonly<Record<string, SymbolFontKind>> = {
  wingdings: 'wingdings',
  symbol: 'symbol',
  webdings: 'webdings',
  'wingdings 2': 'other',
  'wingdings 3': 'other',
  marlett: 'other',
  'mt extra': 'other',
  'ms outlook': 'other',
  'bookshelf symbol 7': 'other',
  'ms reference specialty': 'other',
  'zapf dingbats': 'other',
  zapfdingbats: 'other',
  'itc zapf dingbats': 'other',
};

/**
 * A família é de símbolos? Pelo NOME (lista conhecida) ou pelo `charset="2"`
 * (SYMBOL_CHARSET) gravado no elemento de fonte. `null` = fonte de texto comum.
 */
export function symbolFontKind(family: string | undefined, charset?: string): SymbolFontKind | null {
  if (!family) return null;
  const k = KNOWN_SYMBOL_FONTS[family.trim().toLowerCase()];
  if (k) return k;
  return charset === '2' ? 'other' : null;
}

/** Monta uma tabela código (8 bits) → caractere a partir de pares `[código, texto]`. */
function table(pairs: readonly (readonly [number, string])[]): ReadonlyMap<number, string> {
  return new Map(pairs);
}

/** Faixa contígua de códigos para caracteres consecutivos (`from` → `startChar`, `from+1` → `startChar+1`…). */
function run(from: number, count: number, startCp: number): [number, string][] {
  return Array.from({ length: count }, (_, i) => [from + i, String.fromCodePoint(startCp + i)] as [number, string]);
}

/**
 * Wingdings → Unicode. Só os glifos com equivalente de MESMA aparência no BMP, com prioridade
 * para os que o Office gera sozinho: AutoCorreção (`-->` → 0xE0 →, `<--` → 0xDF ←, `==>` →
 * 0xE8, `<==` → 0xE7, `<=>` → 0xF3, `:)` → 0x4A ☺, `:(` → 0x4C ☹) e os marcadores da
 * biblioteca do Word (§ ▪, Ø ➢, v ❖, q ❑, ü ✓, l ●, n ■).
 */
const WINGDINGS: ReadonlyMap<number, string> = table([
  [0x20, ' '],
  [0x22, '✂'], // ✂ tesoura
  [0x23, '✁'], // ✁
  [0x28, '☎'], // ☎
  [0x29, '✆'], // ✆
  [0x2a, '✉'], // ✉
  [0x36, '⌛'], // ⌛
  [0x37, '⌨'], // ⌨
  [0x3e, '✇'], // ✇
  [0x3f, '✍'], // ✍
  [0x41, '✌'], // ✌
  [0x45, '☜'], // ☜
  [0x46, '☞'], // ☞
  [0x47, '☝'], // ☝
  [0x48, '☟'], // ☟
  [0x4a, '☺'], // ☺  (AutoCorreção ":)")
  [0x4c, '☹'], // ☹  (AutoCorreção ":(")
  [0x4e, '☠'], // ☠
  [0x51, '✈'], // ✈
  [0x52, '☼'], // ☼
  [0x54, '❄'], // ❄
  [0x56, '✞'], // ✞
  [0x58, '✠'], // ✠
  [0x59, '✡'], // ✡
  [0x5a, '☪'], // ☪
  [0x5b, '☯'], // ☯
  [0x5c, 'ॐ'], // ॐ
  [0x5d, '☸'], // ☸
  ...run(0x5e, 12, 0x2648), // ♈..♓ (signos)
  [0x6c, '●'], // ●
  [0x6d, '❍'], // ❍
  [0x6e, '■'], // ■
  [0x6f, '□'], // □
  [0x71, '❑'], // ❑
  [0x72, '❒'], // ❒
  [0x73, '⬧'], // ⬧
  [0x74, '⧫'], // ⧫
  [0x75, '◆'], // ◆
  [0x76, '❖'], // ❖
  [0x77, '⬥'], // ⬥
  [0x78, '⌧'], // ⌧
  [0x7a, '⌘'], // ⌘
  [0x7b, '❀'], // ❀
  [0x7c, '✿'], // ✿
  [0x7d, '❝'], // ❝
  [0x7e, '❞'], // ❞
  [0x80, '⓪'], // ⓪
  ...run(0x81, 10, 0x2460), // ①..⑩
  [0x8b, '⓿'], // ⓿
  ...run(0x8c, 10, 0x2776), // ❶..❿
  [0x9e, '·'], // ·
  [0x9f, '•'], // •
  [0xa0, '▪'], // ▪
  [0xa1, '○'], // ○
  [0xa4, '◉'], // ◉
  [0xa5, '◎'], // ◎
  [0xa7, '▪'], // ▪  (marcador "§" do Word)
  [0xa8, '◻'], // ◻
  [0xaa, '✦'], // ✦
  [0xab, '★'], // ★
  [0xac, '✶'], // ✶
  [0xad, '✴'], // ✴
  [0xae, '✹'], // ✹
  [0xaf, '✵'], // ✵
  [0xb1, '⌖'], // ⌖
  [0xb3, '⌑'], // ⌑
  [0xb5, '✪'], // ✪
  [0xd5, '⌫'], // ⌫
  [0xd6, '⌦'], // ⌦
  [0xd8, '➢'], // ➢  (marcador "Ø" do Word)
  [0xdf, '←'], // ←  (AutoCorreção "<--")
  [0xe0, '→'], // →  (AutoCorreção "-->")
  [0xe1, '↑'], // ↑
  [0xe2, '↓'], // ↓
  [0xe3, '↖'], // ↖
  [0xe4, '↗'], // ↗
  [0xe5, '↙'], // ↙
  [0xe6, '↘'], // ↘
  [0xe7, '⬅'], // ⬅  (AutoCorreção "<==")
  [0xe8, '➔'], // ➔  (AutoCorreção "==>")
  [0xe9, '⬆'], // ⬆
  [0xea, '⬇'], // ⬇
  [0xeb, '⬉'], // ⬉
  [0xec, '⬈'], // ⬈
  [0xed, '⬋'], // ⬋
  [0xee, '⬊'], // ⬊
  [0xef, '⇦'], // ⇦
  [0xf0, '⇨'], // ⇨
  [0xf1, '⇧'], // ⇧
  [0xf2, '⇩'], // ⇩
  [0xf3, '⬄'], // ⬄  (AutoCorreção "<=>")
  [0xf4, '⇳'], // ⇳
  [0xf9, '▭'], // ▭
  [0xfa, '▫'], // ▫
  [0xfb, '✗'], // ✗
  [0xfc, '✓'], // ✓  (marcador "ü" do Word)
  [0xfd, '☒'], // ☒
  [0xfe, '☑'], // ☑
]);

/** Symbol (codificação Adobe Symbol) → Unicode: gregas e matemática. Os códigos ASCII não listados são iguais. */
const SYMBOL: ReadonlyMap<number, string> = table([
  ...Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => [0x20 + i, String.fromCharCode(0x20 + i)] as [number, string]),
  [0x22, '∀'], // ∀
  [0x24, '∃'], // ∃
  [0x27, '∋'], // ∋
  [0x2a, '∗'], // ∗
  [0x2d, '−'], // −
  [0x40, '≅'], // ≅
  ...(
    [
      ['A', 'Α'],
      ['B', 'Β'],
      ['C', 'Χ'],
      ['D', 'Δ'],
      ['E', 'Ε'],
      ['F', 'Φ'],
      ['G', 'Γ'],
      ['H', 'Η'],
      ['I', 'Ι'],
      ['J', 'ϑ'],
      ['K', 'Κ'],
      ['L', 'Λ'],
      ['M', 'Μ'],
      ['N', 'Ν'],
      ['O', 'Ο'],
      ['P', 'Π'],
      ['Q', 'Θ'],
      ['R', 'Ρ'],
      ['S', 'Σ'],
      ['T', 'Τ'],
      ['U', 'Υ'],
      ['V', 'ς'],
      ['W', 'Ω'],
      ['X', 'Ξ'],
      ['Y', 'Ψ'],
      ['Z', 'Ζ'],
      ['a', 'α'],
      ['b', 'β'],
      ['c', 'χ'],
      ['d', 'δ'],
      ['e', 'ε'],
      ['f', 'φ'],
      ['g', 'γ'],
      ['h', 'η'],
      ['i', 'ι'],
      ['j', 'ϕ'],
      ['k', 'κ'],
      ['l', 'λ'],
      ['m', 'μ'],
      ['n', 'ν'],
      ['o', 'ο'],
      ['p', 'π'],
      ['q', 'θ'],
      ['r', 'ρ'],
      ['s', 'σ'],
      ['t', 'τ'],
      ['u', 'υ'],
      ['v', 'ϖ'],
      ['w', 'ω'],
      ['x', 'ξ'],
      ['y', 'ψ'],
      ['z', 'ζ'],
    ] as const
  ).map(([k, v]) => [k.charCodeAt(0), v] as [number, string]),
  [0x5c, '∴'], // ∴
  [0x5e, '⊥'], // ⊥
  [0x7e, '∼'], // ∼
  [0xa1, 'ϒ'], // ϒ
  [0xa2, '′'], // ′
  [0xa3, '≤'], // ≤
  [0xa4, '⁄'], // ⁄
  [0xa5, '∞'], // ∞
  [0xa6, 'ƒ'], // ƒ
  [0xa7, '♣'], // ♣
  [0xa8, '♦'], // ♦
  [0xa9, '♥'], // ♥
  [0xaa, '♠'], // ♠
  [0xab, '↔'], // ↔
  [0xac, '←'], // ←
  [0xad, '↑'], // ↑
  [0xae, '→'], // →
  [0xaf, '↓'], // ↓
  [0xb0, '°'], // °
  [0xb1, '±'], // ±
  [0xb2, '″'], // ″
  [0xb3, '≥'], // ≥
  [0xb4, '×'], // ×
  [0xb5, '∝'], // ∝
  [0xb6, '∂'], // ∂
  [0xb7, '•'], // •
  [0xb8, '÷'], // ÷
  [0xb9, '≠'], // ≠
  [0xba, '≡'], // ≡
  [0xbb, '≈'], // ≈
  [0xbc, '…'], // …
  [0xbf, '↵'], // ↵
  [0xc0, 'ℵ'], // ℵ
  [0xc1, 'ℑ'], // ℑ
  [0xc2, 'ℜ'], // ℜ
  [0xc3, '℘'], // ℘
  [0xc4, '⊗'], // ⊗
  [0xc5, '⊕'], // ⊕
  [0xc6, '∅'], // ∅
  [0xc7, '∩'], // ∩
  [0xc8, '∪'], // ∪
  [0xc9, '⊃'], // ⊃
  [0xca, '⊇'], // ⊇
  [0xcb, '⊄'], // ⊄
  [0xcc, '⊂'], // ⊂
  [0xcd, '⊆'], // ⊆
  [0xce, '∈'], // ∈
  [0xcf, '∉'], // ∉
  [0xd0, '∠'], // ∠
  [0xd1, '∇'], // ∇
  [0xd2, '®'], // ®
  [0xd3, '©'], // ©
  [0xd4, '™'], // ™
  [0xd5, '∏'], // ∏
  [0xd6, '√'], // √
  [0xd7, '⋅'], // ⋅
  [0xd8, '¬'], // ¬
  [0xd9, '∧'], // ∧
  [0xda, '∨'], // ∨
  [0xdb, '⇔'], // ⇔
  [0xdc, '⇐'], // ⇐
  [0xdd, '⇑'], // ⇑
  [0xde, '⇒'], // ⇒
  [0xdf, '⇓'], // ⇓
  [0xe0, '◊'], // ◊
  [0xe1, '〈'], // 〈
  [0xe2, '®'], // ®
  [0xe3, '©'], // ©
  [0xe4, '™'], // ™
  [0xe5, '∑'], // ∑
  [0xf1, '〉'], // 〉
  [0xf2, '∫'], // ∫
]);

const TABLES: Readonly<Partial<Record<SymbolFontKind, ReadonlyMap<number, string>>>> = {
  wingdings: WINGDINGS,
  symbol: SYMBOL,
};

/** Equivalente Unicode de um código de 8 bits numa fonte de símbolos (`null` = sem mapeamento). */
export function mapSymbolCode(kind: SymbolFontKind, code: number): string | null {
  return TABLES[kind]?.get(code) ?? null;
}

export function isSymbolPua(cp: number): boolean {
  return cp >= SYMBOL_PUA_START && cp <= SYMBOL_PUA_END;
}

/** Resultado da troca de símbolos num trecho. */
export interface SymbolConversion {
  text: string;
  /** Caracteres trocados por Unicode. */
  mapped: number;
  /** Códigos sem mapeamento (ficaram como estavam: o objeto deve virar `raster`). */
  unmapped: number[];
}

/**
 * Converte o texto de um trecho desenhado com fonte de símbolos.
 * - `mode: 'pua'` (fonte em `a:sym`, texto em fonte comum): só os caracteres U+F000–U+F0FF
 *   são símbolos (código = cp − 0xF000); o resto é texto normal.
 * - `mode: 'all'` (a fonte LATINA é de símbolos): todo caractere até U+00FF também é um
 *   código da fonte; espaços em branco ficam como estão.
 */
export function convertSymbolText(text: string, kind: SymbolFontKind, mode: 'pua' | 'all'): SymbolConversion {
  let out = '';
  let mapped = 0;
  const unmapped: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    let code: number | null = null;
    if (isSymbolPua(cp)) code = cp - SYMBOL_PUA_START;
    else if (mode === 'all' && cp <= 0xff && !/\s/.test(ch)) code = cp;
    if (code === null) {
      out += ch;
      continue;
    }
    const m = mapSymbolCode(kind, code);
    if (m === null) {
      unmapped.push(code);
      out += ch;
    } else {
      // Um código mapeado para si mesmo (ASCII igual na fonte Symbol) não conta como troca.
      if (m !== ch) mapped++;
      out += m;
    }
  }
  return { text: out, mapped, unmapped };
}

/** Há algum caractere que a fonte de símbolos desenharia (para decidir avisos)? */
export function hasSymbolChars(text: string, mode: 'pua' | 'all'): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (isSymbolPua(cp)) return true;
    if (mode === 'all' && cp <= 0xff && !/\s/.test(ch)) return true;
  }
  return false;
}
