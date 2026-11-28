/**
 * Analisador PURO do COLAR do Modo Roteiro (dono: V03 — docs/PLANO_F5.md V03, a tabela de formatos): texto
 * colado do Word, do Google Docs, do WhatsApp (Android, iPhone, Web/Desktop) ou de um roteiro → as FALAS, cada
 * uma com o nome escrito (ou nenhum), a expressão e os trechos com ênfase. Nada de DOM, nada do editor: a
 * decisão sobre os nomes (personagem existente, criar, "não é nome — narração") é do `plan.ts` e da janela.
 *
 * | Fonte | Formato |
 * |---|---|
 * | roteiro | `Nome: fala`, `Nome — fala`, `Nome – fala`, `Nome - fala`, `NOME` sozinho na linha + a fala na(s) linha(s) seguinte(s) |
 * | WhatsApp Android | `dd/mm/aaaa hh:mm - Nome: fala` (e `dd/mm/aa`; vírgula opcional entre data e hora) |
 * | WhatsApp iPhone | `[dd/mm/aaaa hh:mm:ss] Nome: fala` (com segundos; `,` entre data e hora e ano com 2 dígitos, conforme a região) |
 * | WhatsApp Web/Desktop (copiar) | `[hh:mm, dd/mm/aaaa] Nome: fala` |
 * | mensagem de várias linhas | linha SEM cabeçalho dentro de um bloco de WhatsApp = continuação da mensagem anterior |
 * | linhas de sistema | `<Mídia oculta>`, aviso de criptografia, "Mensagem apagada", entrou/saiu do grupo → descartadas (contadas) |
 * | travessão | `— fala` sem nome → fala do último falante ou narração (escolha da janela: `dash`) |
 * | expressão | `Nome (bravo): fala` → `expression` |
 * | Word/Docs (HTML) | negrito, itálico, sublinhado, tachado → `LineRun` |
 *
 * Linha sem nome = narração; a quebra de linha DENTRO de um parágrafo (Shift+Enter na origem: `<br>` no HTML,
 * U+000B/U+2028 no texto) continua a mesma fala — salvo quando o parágrafo é um roteiro inteiro separado por quebras
 * (página web, e-mail, Docs com Shift+Enter: outra linha dele abre uma fala), aí cada linha conta como no texto puro
 * (`splitScriptParagraphs`). Um "nome" de roteiro só vale com ≤ 3 palavras, ≤ 24
 * caracteres, alguma letra e sem `://` logo depois (senão "https:" viraria falante); o resto ("Obs:", "Então
 * ele disse:") a janela pergunta ANTES de aplicar. "???" (só pontuação — o nome escondido, FORMATO §5.3.2) vale
 * como nome. **Nada se perde**: cada linha não vazia da entrada vira (parte de) uma fala ou uma linha de sistema
 * contada (`ScriptParse.sources` diz de onde cada fala veio).
 */
import type { LineRun } from '@vnbobo/format';

/** Um "nome" de roteiro: no máximo estas palavras e caracteres (PLANO_F5 V03). */
export const NAME_MAX_WORDS = 3;
export const NAME_MAX_CHARS = 24;
/** Nome de contato do WhatsApp (o formato garante que é nome; só o tamanho e o `://` contam). */
export const CONTACT_MAX_CHARS = 48;
/** Expressão entre parênteses: `Nome (bravo): fala`. */
export const EXPRESSION_MAX_CHARS = 24;

export type ScriptFormat =
  /** `Nome: fala`, `Nome — fala`… */
  | 'script'
  /** `NOME` (ou `Nome:`) sozinho + a fala nas linhas seguintes. */
  | 'screenplay'
  | 'whatsapp-android'
  | 'whatsapp-iphone'
  | 'whatsapp-web'
  /** `— fala` (sem nome). */
  | 'dash'
  /** Linha sem nome. */
  | 'narration';

export interface ScriptLine {
  /** Nome como escrito (`null` = sem nome: narração ou travessão). */
  readonly name: string | null;
  /** Expressão (`Nome (bravo): fala`). */
  readonly expression?: string;
  /** A fala: texto e ênfase. */
  readonly runs: readonly LineRun[];
  /** Texto puro da fala. */
  readonly text: string;
  /**
   * A linha INTEIRA de origem com o nome (`Nome: fala`), para quando a pessoa diz que o nome "não é nome": a
   * narração leva o texto todo. Igual a `runs` quando não há nome (ou quando o nome vem do cabeçalho do WhatsApp).
   */
  readonly whole: readonly LineRun[];
  readonly format: ScriptFormat;
  /** Linhas da entrada (1-based) que formam esta fala (cabeçalho + continuações). */
  readonly at: readonly number[];
}

export interface SystemLine {
  readonly at: number;
  readonly text: string;
}

export interface ScriptParse {
  readonly lines: readonly ScriptLine[];
  /** Linhas de sistema descartadas (mídia oculta, criptografia, mensagem apagada, entrou/saiu). */
  readonly system: readonly SystemLine[];
  /** Linhas não vazias da entrada (= as das falas + as de sistema: nenhuma se perde). */
  readonly inputLines: number;
  /** Linhas em branco (separadores). */
  readonly blank: number;
  /** De onde veio o texto: o HTML (Word/Docs) ou o texto puro. */
  readonly from: 'html' | 'text';
  /** Falas por formato. */
  readonly formats: Readonly<Partial<Record<ScriptFormat, number>>>;
}

export interface ScriptInput {
  /** `text/plain` da área de transferência. */
  readonly text: string;
  /** `text/html` (Word, Docs), se houver. */
  readonly html?: string;
  /**
   * Nomes conhecidos (os personagens): um nome conhecido SOZINHO na linha também abre a fala seguinte (como o
   * `NOME` em maiúsculas do roteiro de cinema).
   */
  readonly names?: readonly string[];
}

// ---------------------------------------------------------------------------
// Parágrafos (texto puro ou HTML) com trechos
// ---------------------------------------------------------------------------

/** Ênfase de um trecho (o que o `LineRun` guarda além do texto). */
type Emphasis = Omit<LineRun, 'text'>;

interface Para {
  runs: LineRun[];
  /** Linha (1-based) na entrada. */
  at: number;
}

/** Marcas invisíveis de direção/BOM que o WhatsApp do iPhone põe antes de linhas de sistema e anexos. */
const INVISIBLE = /[\u200e\u200f\u202a-\u202e\ufeff]/g;

function sameEmphasis(a: Emphasis, b: Emphasis): boolean {
  return (
    !!a.bold === !!b.bold &&
    !!a.italic === !!b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.color === b.color &&
    a.highlight === b.highlight
  );
}

/** Junta trechos vizinhos de mesma ênfase e tira os vazios. */
export function mergeLineRuns(runs: readonly LineRun[]): LineRun[] {
  const out: LineRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = out[out.length - 1];
    if (prev && sameEmphasis(prev, r)) prev.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

export function runsText(runs: readonly LineRun[]): string {
  return runs.map((r) => r.text).join('');
}

/** Os trechos a partir do caractere `start` (e até `end`). */
export function sliceRuns(runs: readonly LineRun[], start: number, end = Infinity): LineRun[] {
  const out: LineRun[] = [];
  let pos = 0;
  for (const r of runs) {
    const a = Math.max(start, pos);
    const b = Math.min(end, pos + r.text.length);
    if (b > a) out.push({ ...r, text: r.text.slice(a - pos, b - pos) });
    pos += r.text.length;
  }
  return mergeLineRuns(out);
}

/** Tira espaços do começo e do fim (inclusive em volta das quebras de linha) sem mexer na ênfase. */
export function trimRuns(runs: readonly LineRun[]): LineRun[] {
  const text = runsText(runs);
  const lead = text.length - text.trimStart().length;
  const tail = text.trimEnd().length;
  const cut = sliceRuns(runs, lead, tail);
  // espaços em volta das quebras internas
  return mergeLineRuns(cut.map((r) => ({ ...r, text: r.text.replace(/[ \t]*\n[ \t]*/g, '\n') })));
}

/** Texto puro → parágrafos (uma linha = um parágrafo; U+000B/U+2028 = quebra DENTRO do parágrafo). */
function textParagraphs(text: string): Para[] {
  // (as marcas invisíveis ficam: a do iPhone antes da MENSAGEM diz que é anexo/sistema — `whatsappHeader`)
  const lines = text.split(/\r\n|\r|\n|\u2029/);
  return lines.map((line, i) => ({
    runs: mergeLineRuns([
      {
        text: line
          .replace(/[\u000b\u2028]/g, '\n')
          .replace(/\t/g, ' ')
          // controles que o colar do E09 também limpa
          .replace(/[\u0000-\u0008\u000c\u000e-\u001f\u007f]/g, ''),
      },
    ]),
    at: i + 1,
  }));
}

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'tr',
  'table',
  'blockquote',
  'pre',
  'section',
  'article',
  'header',
  'footer',
  'dt',
  'dd',
  'hr',
  'body',
]);
const SKIP_TAGS = new Set(['head', 'style', 'script', 'title', 'xml', 'template', 'noscript', 'object']);
const VOID_TAGS = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'wbr', 'col', 'area', 'base', 'source']);

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  middot: '·',
  bull: '•',
  copy: '©',
  reg: '®',
  euro: '€',
  ordm: 'º',
  ordf: 'ª',
  deg: '°',
  iexcl: '¡',
  iquest: '¿',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  agrave: 'à',
  Agrave: 'À',
  acirc: 'â',
  ecirc: 'ê',
  ocirc: 'ô',
  Acirc: 'Â',
  Ecirc: 'Ê',
  Ocirc: 'Ô',
  atilde: 'ã',
  otilde: 'õ',
  Atilde: 'Ã',
  Otilde: 'Õ',
  ccedil: 'ç',
  Ccedil: 'Ç',
  uuml: 'ü',
  Uuml: 'Ü',
  ntilde: 'ñ',
  Ntilde: 'Ñ',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e] ?? NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Valor de uma propriedade do `style="…"` (minúsculas), ou `null`. */
function styleProp(style: string, prop: string): string | null {
  const re = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'i');
  const m = re.exec(style);
  return m ? (m[1] as string).trim().toLowerCase() : null;
}

function attrValue(attrs: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = re.exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/** Ênfase de um elemento sobre a herdada (a etiqueta e, por cima, o `style` — o Docs embrulha tudo em `<b style="font-weight:normal">`). */
function elementEmphasis(tag: string, attrs: string, inherited: Emphasis): Emphasis {
  const e: Emphasis = { ...inherited };
  if (tag === 'b' || tag === 'strong') e.bold = true;
  if (tag === 'i' || tag === 'em' || tag === 'cite') e.italic = true;
  if (tag === 'u' || tag === 'ins') e.underline = 'sng';
  if (tag === 's' || tag === 'strike' || tag === 'del') e.strike = 'sng';
  const style = attrValue(attrs, 'style');
  if (style) {
    const weight = styleProp(style, 'font-weight');
    if (weight) {
      if (/^(bold|bolder|[6-9]\d\d)$/.test(weight)) e.bold = true;
      else if (/^(normal|lighter|[1-5]\d\d)$/.test(weight)) delete e.bold;
    }
    const fs = styleProp(style, 'font-style');
    if (fs) {
      if (fs === 'italic' || fs === 'oblique') e.italic = true;
      else if (fs === 'normal') delete e.italic;
    }
    const deco = styleProp(style, 'text-decoration-line') ?? styleProp(style, 'text-decoration');
    if (deco) {
      if (deco.includes('underline')) e.underline = 'sng';
      if (deco.includes('line-through')) e.strike = 'sng';
      if (deco === 'none') {
        delete e.underline;
        delete e.strike;
      }
    }
  }
  return e;
}

/** O HTML parece um DOCUMENTO (Word, Docs, editor de texto) — e não o embrulho de uma conversa? */
export function looksLikeDocument(html: string): boolean {
  return /<(p|div|li|h[1-6]|br|b|strong|i|em|u|span)\b/i.test(html);
}

/** HTML (Word/Docs) → parágrafos com ênfase. Bloco = parágrafo; `<br>` = quebra dentro dele. */
export function htmlParagraphs(html: string): LineRun[][] {
  const out: LineRun[][] = [];
  let cur: LineRun[] = [];
  const stack: { tag: string; emph: Emphasis }[] = [];
  let skipDepth = 0;
  let skipTag = '';
  // `<![if !supportLists]>…<![endif]>` do Word: o "1." da lista falsa
  let skipDirective = false;
  let pre = 0;
  const emph = (): Emphasis => stack[stack.length - 1]?.emph ?? {};
  const flush = (): void => {
    const runs = trimRuns(cur);
    if (runs.length) out.push(runs);
    cur = [];
  };
  const re = /<!--[\s\S]*?-->|<!\[([^\]]*)\]>|<![^>]*>|<\/?([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [whole, directive, rawTag, attrs = '', text] = m;
    if (directive !== undefined) {
      if (/^\s*if\b/i.test(directive) && /supportLists|supportLineBreakNewLine/i.test(directive)) skipDirective = true;
      else if (/^\s*endif\b/i.test(directive)) skipDirective = false;
      continue;
    }
    if (rawTag !== undefined) {
      // (etiquetas com prefixo do Word — `o:p`, `w:sdt` — são trechos comuns)
      const tag = rawTag.toLowerCase();
      const closing = whole[1] === '/';
      if (skipDepth) {
        if (tag === skipTag) skipDepth += closing ? -1 : whole.endsWith('/>') ? 0 : 1;
        continue;
      }
      if (SKIP_TAGS.has(tag) && !closing) {
        if (!whole.endsWith('/>')) {
          skipDepth = 1;
          skipTag = tag;
        }
        continue;
      }
      if (tag === 'br') {
        if (!skipDirective) cur.push({ ...emph(), text: '\n' });
        continue;
      }
      if (BLOCK_TAGS.has(tag)) flush();
      if (tag === 'pre') pre += closing ? -1 : 1;
      if (VOID_TAGS.has(tag)) continue;
      if (closing) {
        const i = stack.map((s) => s.tag).lastIndexOf(tag);
        if (i >= 0) stack.length = i;
      } else if (!whole.endsWith('/>')) {
        stack.push({ tag, emph: elementEmphasis(tag, attrs, emph()) });
      }
      continue;
    }
    if (text !== undefined && !skipDepth && !skipDirective) {
      let t = decodeEntities(text);
      if (!pre) t = t.replace(/[ \t\r\n\f]+/g, ' ');
      else t = t.replace(/\r\n?/g, '\n');
      t = t.replace(/\u00a0/g, ' ').replace(INVISIBLE, '');
      if (t) cur.push({ ...emph(), text: t });
    }
  }
  flush();
  return out.map((runs) => mergeLineRuns(runs));
}

// ---------------------------------------------------------------------------
// Nomes
// ---------------------------------------------------------------------------

/** Só pontuação ("???", "¿?", "…"): o nome ESCONDIDO (FORMATO §5.3.2) — o mesmo critério do `isHiddenName` da V04. */
export function isHiddenNameText(s: string): boolean {
  const t = s.trim();
  return t.length > 0 && t.length <= NAME_MAX_CHARS && !/[\p{L}\p{N}]/u.test(t);
}

/**
 * Um "nome" de roteiro vale? ≤ 3 palavras, ≤ 24 caracteres, alguma letra, sem dígito no começo e sem `://`
 * logo depois (`after` = o texto depois do separador). "???" vale (nome escondido).
 */
export function isNameCandidate(name: string, after = ''): boolean {
  const t = name.trim();
  if (!t || t.length > NAME_MAX_CHARS) return false;
  if (/^\/\//.test(after) || t.includes('://')) return false;
  if (isHiddenNameText(t)) return true;
  if (!/\p{L}/u.test(t) || /^\p{N}/u.test(t)) return false;
  if (/[<>[\]{}=|\\@#]/.test(t)) return false;
  return t.split(/\s+/).length <= NAME_MAX_WORDS;
}

/** Palavras de um nome de contato do WhatsApp (nome e sobrenomes, ou um telefone "+55 11 91234-5678"). */
export const CONTACT_MAX_WORDS = 5;

/**
 * Nome de contato do WhatsApp: o formato já garante; só o tamanho, links e aspas (uma linha de sistema como
 * `Ana mudou o assunto para "Festa: sábado"` tem dois-pontos e não é mensagem).
 */
function isContactName(name: string): boolean {
  const t = name.trim();
  return (
    t.length > 0 &&
    t.length <= CONTACT_MAX_CHARS &&
    !t.includes('://') &&
    !/["“”«»]/.test(t) &&
    t.split(/\s+/).length <= CONTACT_MAX_WORDS
  );
}

/** Pontuação de fim de frase: "OI!" sozinho é fala gritada, não nome. */
const END_PUNCT = /[.!?…,;]$/;

/** `NOME` em maiúsculas (pelo menos 2 letras, nada minúsculo, sem pontuação no fim) — o roteiro de cinema. */
function isUpperName(s: string): boolean {
  const t = s.trim();
  return isNameCandidate(t) && (t.match(/\p{Lu}/gu)?.length ?? 0) >= 2 && !/\p{Ll}/u.test(t) && !END_PUNCT.test(t);
}

function nameKeyOf(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// ---------------------------------------------------------------------------
// Linhas de sistema
// ---------------------------------------------------------------------------

const SYSTEM_MESSAGES: readonly RegExp[] = [
  /^<\s*(m[ií]dia oculta|arquivo de m[ií]dia oculto|media omitted)\s*>$/i,
  /^(imagem|v[ií]deo|[aá]udio|figurinha|gif|documento|contato|cart[aã]o de contato|sticker|image|video|audio|document|contact card)\s+(ocultad[oa]|omitid[oa]|omitted)$/i,
  /^<\s*(anexado|attached)\s*:[^>]*>$/i,
  /^(mensagem apagada|esta mensagem foi apagada|voc[eê] apagou esta mensagem|this message was deleted|you deleted this message)\.?$/i,
  /criptografia de ponta a ponta|end-to-end encrypted/i,
  /^(mensagem de visualiza[cç][aã]o [uú]nica|view once message)$/i,
  /^(liga[cç][aã]o de (voz|v[ií]deo) perdida|missed (voice|video) call)$/i,
  /^null$/,
];

/** Texto de mensagem que é linha de sistema do WhatsApp (descartada e contada). */
export function isSystemMessage(text: string): boolean {
  const t = text.replace(INVISIBLE, '').trim();
  return SYSTEM_MESSAGES.some((re) => re.test(t));
}

/** "<Mensagem editada>" no fim de uma mensagem editada: a marca sai, a mensagem fica. */
const EDITED_MARK = /\s*<\s*(mensagem editada|esta mensagem foi editada|this message was edited)\s*>\s*$/i;

// ---------------------------------------------------------------------------
// Cabeçalhos
// ---------------------------------------------------------------------------

const DATE = String.raw`\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}`;
const AMPM = String.raw`(?:\s?[AaPp]\.?\s?[Mm]\.?)?`;
/** `dd/mm/aaaa hh:mm - resto` (Android). */
const WA_ANDROID = new RegExp(String.raw`^(${DATE}),?\s+(\d{1,2}:\d{2})${AMPM}\s+[-–]\s+([\s\S]*)$`);
/** `[dd/mm/aaaa hh:mm:ss] resto` (iPhone). */
const WA_IPHONE = new RegExp(String.raw`^\[(${DATE}),?\s+(\d{1,2}:\d{2}:\d{2})${AMPM}\]\s*([\s\S]*)$`);
/** `[hh:mm, dd/mm/aaaa] resto` (Web/Desktop). */
const WA_WEB = new RegExp(String.raw`^\[(\d{1,2}:\d{2})${AMPM},\s*(${DATE})\]\s*([\s\S]*)$`);

interface Header {
  format: ScriptFormat;
  /** Nome (`null` = linha de sistema pela estrutura: "Ana entrou…", sem "Nome:"). */
  name: string | null;
  /** Onde a fala começa (caractere do parágrafo). */
  start: number;
  /** A mensagem começa com a marca invisível do iPhone (anexos e sistema). */
  marked?: boolean;
}

/** Cabeçalho do WhatsApp no texto CRU do parágrafo (antes de tirar as marcas). */
function whatsappHeader(raw: string): Header | null {
  const text = raw.replace(INVISIBLE, '');
  for (const [format, re] of [
    ['whatsapp-android', WA_ANDROID],
    ['whatsapp-iphone', WA_IPHONE],
    ['whatsapp-web', WA_WEB],
  ] as const) {
    const m = re.exec(text);
    if (!m) continue;
    const rest = m[3] as string;
    const restAt = text.length - rest.length;
    const sep = /^([^:\n]{1,80}?):\s?/.exec(rest);
    const name = sep ? (sep[1] as string).trim() : null;
    if (!sep || !name || !isContactName(name)) return { format, name: null, start: restAt };
    // a marca do iPhone antes da MENSAGEM (sistema/anexo): olha no texto cru
    const msgStartInRaw = rawIndex(raw, restAt + sep[0].length);
    const marked = /^[\u200e\u200f]/.test(raw.slice(msgStartInRaw));
    return { format, name, start: restAt + sep[0].length, marked };
  }
  return null;
}

/** Índice no texto CRU do caractere `i` do texto sem marcas invisíveis. */
function rawIndex(raw: string, i: number): number {
  let seen = 0;
  for (let k = 0; k < raw.length; k++) {
    if (/[\u200e\u200f\u202a-\u202e\ufeff]/.test(raw[k] as string)) continue;
    if (seen === i) return k;
    seen++;
  }
  return raw.length;
}

/** `Nome (expr): fala`, `Nome — fala`, `Nome – fala`, `Nome - fala`. */
const SCRIPT_HEADER = /^([^:\n—–()[\]]{1,40}?)\s*(?:\(([^()\n]{1,40})\))?\s*(:|\s[—–]\s?|[—–]\s|\s-\s)\s*([\s\S]*)$/;

function scriptHeader(text: string): { name: string; expression?: string; start: number; sep: string } | null {
  const m = SCRIPT_HEADER.exec(text);
  if (!m) return null;
  const name = (m[1] as string).trim();
  const expr = m[2]?.trim();
  const rest = m[4] as string;
  if (!isNameCandidate(name, rest)) return null;
  if (expr !== undefined && (!expr || expr.length > EXPRESSION_MAX_CHARS)) return null;
  return {
    name,
    ...(expr ? { expression: expr } : {}),
    start: text.length - rest.length,
    sep: (m[3] as string).trim(),
  };
}

/** `NOME` sozinho (ou `NOME (bravo)`, `Nome:` sem fala): o roteiro de cinema. */
function screenplayName(text: string, known: ReadonlySet<string>): { name: string; expression?: string } | null {
  const t = text.trim();
  const m = /^(.+?)\s*(?:\(([^()]{1,24})\))?\s*:?$/.exec(t);
  if (!m) return null;
  const name = (m[1] as string).trim();
  const expr = m[2]?.trim();
  if (!isNameCandidate(name)) return null;
  const colon = t.endsWith(':');
  if (!colon && !isUpperName(name) && !(known.has(nameKeyOf(name)) && !END_PUNCT.test(name))) return null;
  return { name, ...(expr ? { expression: expr } : {}) };
}

/** `(bravo)` sozinho logo depois do NOME: a expressão. */
function parenthetical(text: string): string | null {
  const m = /^\(([^()]{1,24})\)$/.exec(text.trim());
  return m ? (m[1] as string).trim() : null;
}

/** `— fala`, `– fala`, `- fala` (travessão sem nome). */
const DASH = /^\s*[—–-]\s+(?=\S)/;

// ---------------------------------------------------------------------------
// Análise
// ---------------------------------------------------------------------------

interface Building {
  name: string | null;
  expression?: string;
  runs: LineRun[];
  whole: LineRun[];
  format: ScriptFormat;
  at: number[];
  /** Continuação aceita: WhatsApp (linha sem cabeçalho) ou o bloco do roteiro de cinema. */
  open: 'whatsapp' | 'screenplay' | null;
}

/** A linha ABRE uma fala: cabeçalho do WhatsApp ou `Nome: fala` (com fala depois do separador). */
function opensSpeech(text: string): boolean {
  if (whatsappHeader(text)) return true;
  const sh = scriptHeader(text);
  return !!sh && sh.start < text.length && !!text.slice(sh.start).trim();
}

/** A linha é um NOME sozinho do roteiro de cinema (`NOME` em maiúsculas ou um personagem conhecido). */
function namesLine(text: string, known: ReadonlySet<string>): boolean {
  const sn = screenplayName(text, known);
  return !!sn && (isUpperName(sn.name) || known.has(nameKeyOf(sn.name)));
}

/**
 * Quebras de linha DENTRO de um parágrafo (`<br>` no HTML; U+000B/U+2028 no texto) continuam a fala (Shift+Enter
 * do Word) — a menos que o parágrafo seja um ROTEIRO inteiro separado por quebras (página web, e-mail, Docs com
 * Shift+Enter: "Ana: Oi<br>Beto: Olá"): se alguma linha depois da 1ª abre uma fala (`Nome: fala`, cabeçalho do
 * WhatsApp) ou é um NOME sozinho seguido da fala, CADA linha do parágrafo vira um parágrafo — como no texto puro da
 * mesma cópia (a ênfase do HTML fica). Sem isso o colar juntava as falas de todos na primeira.
 */
function splitScriptParagraphs(paras: readonly Para[], known: ReadonlySet<string>): Para[] {
  const out: Para[] = [];
  for (const p of paras) {
    const text = runsText(p.runs);
    if (!text.includes('\n')) {
      out.push(p);
      continue;
    }
    const segs = text.split('\n');
    const plain = segs.map((s) => s.replace(INVISIBLE, ''));
    const script = plain.some(
      (s, k) => (k > 0 && opensSpeech(s)) || (namesLine(s, known) && !!plain[k + 1]?.trim() && !opensSpeech(s)),
    );
    if (!script) {
      out.push(p);
      continue;
    }
    let pos = 0;
    for (const seg of segs) {
      out.push({ runs: sliceRuns(p.runs, pos, pos + seg.length), at: p.at });
      pos += seg.length + 1;
    }
  }
  return out;
}

/** Texto colado → falas (ver o topo do arquivo). */
export function parseScript(input: ScriptInput): ScriptParse {
  const known = new Set((input.names ?? []).map(nameKeyOf));
  const textParas = textParagraphs(input.text);
  const hasWhatsApp = textParas.some((p) => whatsappHeader(runsText(p.runs)) !== null);
  // o HTML (ênfase) só quando é um documento — uma conversa copiada vem como texto, com os cabeçalhos
  const useHtml = !!input.html && looksLikeDocument(input.html) && !hasWhatsApp;
  const paras: Para[] = splitScriptParagraphs(
    useHtml ? htmlParagraphs(input.html as string).map((runs, i) => ({ runs, at: i + 1 })) : textParas,
    known,
  );
  const lines: ScriptLine[] = [];
  const system: SystemLine[] = [];
  let blank = 0;
  let inputLines = 0;
  // (`as`: as funções `close`/`start` trocam a fala aberta — o TS não estreitaria para `null`)
  let cur = null as Building | null;
  // NOME sozinho esperando a fala
  let pending = null as { name: string; expression?: string; at: number; raw: LineRun[] } | null;
  // linhas em branco DENTRO de uma mensagem do WhatsApp (só valem se a mensagem continuar)
  let blanksInMessage = 0;
  const formats: Partial<Record<ScriptFormat, number>> = {};

  const close = (): void => {
    if (!cur) return;
    const runs = trimRuns(cur.runs);
    const whole = trimRuns(cur.whole);
    lines.push({
      name: cur.name,
      ...(cur.expression ? { expression: cur.expression } : {}),
      runs,
      text: runsText(runs),
      whole,
      format: cur.format,
      at: cur.at,
    });
    formats[cur.format] = (formats[cur.format] ?? 0) + 1;
    cur = null;
  };
  const flushPending = (): void => {
    if (!pending) return;
    // o NOME nunca ganhou fala: vira narração com o próprio texto (nada se perde)
    const p = pending;
    pending = null;
    cur = { name: null, runs: p.raw, whole: p.raw, format: 'narration', at: [p.at], open: null };
    close();
  };
  const start = (b: Omit<Building, 'open'>, open: Building['open']): void => {
    close();
    cur = { ...b, open };
  };

  for (const para of paras) {
    const raw = runsText(para.runs);
    const text = raw.replace(INVISIBLE, '');
    if (!text.trim()) {
      blank++;
      if (cur?.open === 'whatsapp') blanksInMessage++;
      else if (cur?.open === 'screenplay') close();
      continue;
    }
    inputLines++;
    const runs = para.runs.map((r) => ({ ...r, text: r.text.replace(INVISIBLE, '') }));

    // 1. cabeçalho do WhatsApp
    const wa = whatsappHeader(raw);
    if (wa) {
      flushPending();
      blanksInMessage = 0;
      const msg = text.slice(wa.start).replace(EDITED_MARK, '');
      if (wa.name === null || wa.marked || !msg.trim() || isSystemMessage(msg)) {
        close();
        system.push({ at: para.at, text: text.trim() });
        continue;
      }
      const speech = sliceRuns(runs, wa.start, wa.start + msg.length);
      start({ name: wa.name, runs: speech, whole: speech, format: wa.format, at: [para.at] }, 'whatsapp');
      continue;
    }
    // 2. continuação de uma mensagem do WhatsApp
    if (cur?.open === 'whatsapp') {
      if (isSystemMessage(text)) {
        system.push({ at: para.at, text: text.trim() });
        continue;
      }
      const sep = '\n'.repeat(blanksInMessage + 1);
      blanksInMessage = 0;
      const more = trimRuns(runs);
      cur.runs = [...cur.runs, { text: sep }, ...more];
      cur.whole = cur.runs;
      cur.at.push(para.at);
      continue;
    }
    // linha de sistema solta (um pedaço de conversa sem cabeçalho)
    if (isSystemMessage(text)) {
      flushPending();
      close();
      system.push({ at: para.at, text: text.trim() });
      continue;
    }
    // 3. expressão do NOME sozinho: `(bravo)`
    if (pending && !pending.expression) {
      const expr = parenthetical(text);
      if (expr) {
        pending.expression = expr;
        pending.raw = [...pending.raw, { text: '\n' }, ...runs];
        continue;
      }
    }
    const sh = scriptHeader(text);
    const isHeader = !!sh && sh.start < text.length && !!text.slice(sh.start).trim();
    // 4. a fala do NOME sozinho (roteiro de cinema) — um `Nome: fala` logo depois encerra o NOME (narração)
    if (pending && isHeader) flushPending();
    if (pending) {
      const p: { name: string; expression?: string; at: number; raw: LineRun[] } = pending;
      pending = null;
      const speech = trimRuns(runs);
      start(
        {
          name: p.name,
          ...(p.expression ? { expression: p.expression } : {}),
          runs: speech,
          whole: [...p.raw, { text: '\n' }, ...speech],
          format: 'screenplay',
          at: [p.at, para.at],
        },
        'screenplay',
      );
      continue;
    }
    // 5. `Nome: fala`
    if (sh && isHeader) {
      const speech = sliceRuns(runs, sh.start);
      start(
        {
          name: sh.name,
          ...(sh.expression ? { expression: sh.expression } : {}),
          runs: speech,
          whole: runs,
          format: 'script',
          at: [para.at],
        },
        null,
      );
      continue;
    }
    // 6. NOME sozinho (ou `Nome:` sem fala)
    const sn = screenplayName(text, known);
    if (sn) {
      close();
      pending = { ...sn, at: para.at, raw: trimRuns(runs) };
      continue;
    }
    // 7. continuação do bloco do roteiro de cinema (até a linha em branco)
    if (cur?.open === 'screenplay') {
      cur.runs = [...cur.runs, { text: '\n' }, ...trimRuns(runs)];
      cur.whole = [...cur.whole, { text: '\n' }, ...trimRuns(runs)];
      cur.at.push(para.at);
      continue;
    }
    // 8. travessão sem nome
    const dash = DASH.exec(text);
    if (dash) {
      const speech = sliceRuns(runs, dash[0].length);
      start({ name: null, runs: speech, whole: speech, format: 'dash', at: [para.at] }, null);
      continue;
    }
    // 9. narração
    start({ name: null, runs: trimRuns(runs), whole: trimRuns(runs), format: 'narration', at: [para.at] }, null);
  }
  flushPending();
  close();
  return { lines, system, inputLines, blank, from: useHtml ? 'html' : 'text', formats };
}
