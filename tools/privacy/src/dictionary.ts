/**
 * Dicionário da varredura (F7_DESENHO §16): montado de `local/` NA MEMÓRIA, nunca gravado. Esta parte é PURA (sem
 * `node:fs`): recebe os termos brutos (`DictionaryInput`) e aplica os filtros de qualidade; quem lê `local/` é
 * `local-dictionary.ts`. Os testes montam dicionários sintéticos por aqui.
 *
 * Cada entrada tem um ID (HMAC com um sal privado) — é o que os relatórios mostram, nunca o texto.
 */
import { createHmac } from 'node:crypto';
import { COMMON_WORDS, contentWords } from './common-words.ts';
import { KIND_CLASS, PRIVACY_CONFIG, type FindingKind, type PrivacyClass } from './config.ts';
import { letterCount, normWords, subwords } from './normalize.ts';

/** Tipos de entrada que vêm do dicionário (os outros achados vêm de regras: caminho, e-mail, segredo, fonte…). */
export type EntryKind = Extract<
  FindingKind,
  | 'text'
  | 'name'
  | 'file'
  | 'asset-id'
  | 'asset-hash'
  | 'asset-bytes'
  | 'game-file'
  | 'profile-name'
  | 'vba-name'
  | 'table-name'
  | 'pattern'
>;

export interface DictEntry {
  /** HMAC curto (`PRIVACY_CONFIG.entryIdHex`) de `kind` + termo normalizado. */
  id: string;
  cls: PrivacyClass;
  kind: EntryKind;
  /** Termo normalizado (palavras ou subpalavras unidas por espaço; hex para hashes). NUNCA sai em relatório. */
  norm: string;
  /** Palavras (modo texto) ou subpalavras (classe B) para o casamento. */
  words: string[];
  /** De onde veio (ex. `subteste:text`, `salve:vba`) — sem o texto. */
  sources: string[];
  /** Classe B que também é nome de pessoa (vira A no achado: `b-person`). */
  person?: boolean;
  /**
   * `file`: o termo é um nome de arquivo COM a extensão (`tema da floresta mp3`). Sem a marca, é só o RADICAL
   * (`tema da floresta`) ou um nome sem extensão — num site do jogo isso é o título, o nome de um item ou de uma faixa
   * (conteúdo esperado ali), e a varredura dos sites (`fileNamesOnly`) só conta o nome com a extensão depois de um
   * ponto (`Match.fileName`).
   */
  fileExt?: boolean;
  /**
   * `pattern` (F8.12): a expressão regular declarada numa fonte extra (o formato dos IDs de um projeto externo), já
   * compilada com `g` (`compilePattern`). `norm` = `/fonte/flags` — como todo `norm`, NUNCA sai em relatório.
   */
  re?: RegExp;
}

/** Um valor de texto de um perfil de jogo (para achar o perfil EMBUTIDO noutro arquivo). */
export interface ProfileValue {
  text: string;
  /** Nota/descrição/título (texto livre escrito para aquele perfil). */
  free: boolean;
}

/**
 * Assinatura de um perfil de jogo: os valores de texto distintos dele, normalizados. Um arquivo com quase todos é uma
 * CÓPIA do perfil (inlinada num bundle, com outro id, reformatada, como objeto TS) — `game-file`, classe A.
 */
export interface ProfileSignature {
  /** Entrada `game-file` do achado (ID para o relatório e para a lista de permissões; `norm` = `perfil:<id>`). */
  entry: DictEntry;
  /** Palavras de cada valor distinto. */
  values: string[][];
  /** `free[i]`: o valor i é texto livre (nota/descrição). */
  free: boolean[];
  freeCount: number;
}

export interface RawTerm {
  text: string;
  source: string;
}

export interface DictionaryInput {
  /** Textos dos slides/dados (classe A se passarem nos filtros de frase). */
  texts?: Iterable<RawTerm>;
  /** Nomes de falantes/personagens/etiquetas (classe A). */
  names?: Iterable<RawTerm>;
  /** Nomes de arquivo (original, `Data/`, artes) — basename com extensão; o radical entra se for distintivo. */
  files?: Iterable<RawTerm>;
  /** AssetIds reais (16 hex). */
  assetIds?: Iterable<string>;
  /** sha256 (64 hex) dos assets — procurados como TEXTO. */
  assetHashes?: Iterable<string>;
  /** sha256 dos BYTES de arquivos dos jogos (assets, mídia dos sites, renders) — conferidos nos binários. */
  binaryHashes?: Iterable<RawTerm>;
  /** sha256 dos bytes de arquivos que NUNCA podem estar na árvore (perfis dos jogos, catálogo). */
  gameFileHashes?: Iterable<RawTerm>;
  /** Nomes de macro/forma/variável dos perfis dos jogos (classe B). */
  profileNames?: Iterable<RawTerm>;
  /** Identificadores do VBA importado (classe B). */
  vbaNames?: Iterable<RawTerm>;
  /** Tabelas de dados dos jogos (`.lab` da `Data/`, `data/*.json` convertidos) — estruturais (classe B). */
  tableNames?: Iterable<RawTerm>;
  /** Valores de texto de cada perfil de jogo (`source` = `perfil:<id>`): a assinatura do perfil embutido. */
  profileValues?: Iterable<{ source: string; values: readonly ProfileValue[] }>;
  /**
   * Padrões declarados (classe A, `pattern` — F8.12): expressões regulares no texto (`E\d\d-\d\d` ou `/x\d+/i`),
   * procuradas no texto cru de cada arquivo e no CAMINHO dele. Inválida = recusada pelos filtros (a lista de fontes
   * extras já recusa antes, com a mensagem).
   */
  patterns?: Iterable<RawTerm>;
}

/** Flags aceitas num padrão declarado (`g` é sempre posta; `y` não faz sentido numa busca). */
const PATTERN_FLAGS = /^[imsu]*$/;

/**
 * Compila um padrão declarado: `/fonte/flags` ou só a fonte. Lança um `Error` SEM o texto do padrão (a mensagem pode
 * ir para um terminal ou um log; o padrão é privado) quando é inválido, tem flag estranha ou casa a cadeia vazia (que
 * acusaria todo arquivo).
 */
export function compilePattern(text: string): RegExp {
  const lit = /^\/(.+)\/([a-z]*)$/s.exec(text.trim());
  const source = lit ? (lit[1] as string) : text.trim();
  const flags = lit ? (lit[2] as string) : '';
  if (!source) throw new Error('padrão vazio');
  if (!PATTERN_FLAGS.test(flags)) throw new Error('flag não aceita (só i, m, s, u)');
  let re: RegExp;
  try {
    re = new RegExp(source, `${flags}g`);
  } catch {
    throw new Error('expressão regular inválida');
  }
  if (new RegExp(`^(?:${source})$`, flags).test('')) throw new Error('o padrão casa o texto vazio (acusaria tudo)');
  return re;
}

export interface DictionaryStats {
  /** Entradas por tipo (depois dos filtros). */
  entries: Partial<Record<EntryKind, number>>;
  /** Termos recusados pelos filtros, por motivo (frase curta/comum, nome curto/comum, B não distintivo…). */
  skipped: Record<string, number>;
}

export interface Dictionary {
  entries: DictEntry[];
  stats: DictionaryStats;
  /** IDs de pessoas (nomes A) normalizados — para o cruzamento B × A. */
  personNames: ReadonlySet<string>;
  /** Assinaturas dos perfis dos jogos (perfil embutido em qualquer arquivo). */
  signatures: ProfileSignature[];
}

const HEX16 = /^[0-9a-f]{16}$/;
const HEX64 = /^[0-9a-f]{64}$/;
/** Nomes genéricos que o PowerPoint dá às formas/mídias (não são conteúdo): "Imagem 12", "image38.png", "Slide215". */
const GENERIC_STRUCTURAL = /^(slide|shape|forma|imagem|image|media|picture|retangulo|grupo|group|caixa|texto)\s*\d*$/;
/** Programas e arquivos do sistema citados por hiperlinks/código (não identificam jogo nem pessoa). */
const GENERIC_FILE_NAMES: ReadonlySet<string> = new Set([
  'explorer exe',
  'cmd exe',
  'powershell exe',
  'notepad exe',
  'calc exe',
  'mspaint exe',
  'chrome exe',
  'msedge exe',
  'iexplore exe',
  'desktop ini',
  'thumbs db',
]);
/** Palavras que são extensão de arquivo ("png.png" não é nome de nada). */
const FILE_EXT_WORDS: ReadonlySet<string> = new Set(
  'png jpg jpeg gif webp bmp svg emf wmf tif tiff mp3 wav ogg m4a aac mp4 webm avi wmv mov mid json txt lab xml exe dll ttf otf woff woff2'.split(
    ' ',
  ),
);
const PRESENTATION_EXT: ReadonlySet<string> = new Set(['pptx', 'pptm', 'ppsm', 'ppsx', 'ppt', 'pps']);

/** O termo veio de uma FONTE EXTRA (F8.12: `extra:<nome>`)? Os filtros a mais valem só para elas. */
export const isExtraSource = (source: string): boolean => source.startsWith('extra:');

/** ID estável de uma entrada (HMAC com o sal privado; o sal nunca entra no repositório). */
export function entryId(salt: string, kind: EntryKind, norm: string): string {
  return createHmac('sha256', salt).update(`${kind}\u0000${norm}`).digest('hex').slice(0, PRIVACY_CONFIG.entryIdHex);
}

/** Uma frase do jogo merece entrar (≥ 3 palavras, ≥ 2 de conteúdo, ≥ 10 letras)? */
export function isPhrase(words: readonly string[]): boolean {
  return (
    words.length >= PRIVACY_CONFIG.minTextWords &&
    contentWords(words) >= PRIVACY_CONFIG.minContentWords &&
    letterCount(words) >= PRIVACY_CONFIG.minTextLetters
  );
}

/**
 * Frase de uma FONTE EXTRA (F8.12): além do `isPhrase`, a curta (< `extraShortPhraseWords` palavras) só entra com
 * `extraShortPhraseContent` palavras de conteúdo. A fonte extra traz cada linha e cada TRECHO entre pontuações (não
 * só o parágrafo inteiro, como os jogos de `local/`): medido na árvore, um trecho de 3 palavras com 2 de conteúdo
 * (uma mensagem de interface) acusava o código do editor.
 */
export function isExtraPhrase(words: readonly string[]): boolean {
  return (
    words.length >= PRIVACY_CONFIG.extraShortPhraseWords ||
    contentWords(words) >= PRIVACY_CONFIG.extraShortPhraseContent
  );
}

/**
 * Nome estrutural "distintivo" (classe B): ≥ 2 subpalavras não todas comuns, ou uma palavra longa e rara. Nome
 * igual a um identificador de API (`generic`: `startsWith`, `readFile`) vem de biblioteca, não do jogo.
 */
export function isDistinctiveName(parts: readonly string[], generic?: ReadonlySet<string>): boolean {
  const letters = parts.filter((p) => /[a-z]/.test(p));
  if (letters.length === 0) return false;
  const joined = parts.join('');
  if (GENERIC_STRUCTURAL.test(parts.join(' ')) || GENERIC_STRUCTURAL.test(joined)) return false;
  if (generic?.has(joined)) return false;
  if (letters.length >= 2) return letters.some((p) => !COMMON_WORDS.has(p)) && joined.length >= 4;
  const [w] = letters as [string];
  return w.length >= PRIVACY_CONFIG.minDistinctiveLetters && !COMMON_WORDS.has(w);
}

class Builder {
  readonly byKey = new Map<string, DictEntry>();
  readonly skipped: Record<string, number> = {};
  private readonly salt: string;
  constructor(salt: string) {
    this.salt = salt;
  }

  skip(reason: string): void {
    this.skipped[reason] = (this.skipped[reason] ?? 0) + 1;
  }

  add(kind: EntryKind, norm: string, words: string[], source: string): DictEntry {
    const key = `${kind}\u0000${norm}`;
    let e = this.byKey.get(key);
    if (!e) {
      e = { id: entryId(this.salt, kind, norm), cls: KIND_CLASS[kind], kind, norm, words, sources: [] };
      this.byKey.set(key, e);
    }
    if (!e.sources.includes(source)) e.sources.push(source);
    return e;
  }
}

export interface DictionaryOptions {
  /** Identificadores genéricos de API (minúsculos): nomes B iguais a eles não entram. */
  genericIdentifiers?: ReadonlySet<string>;
}

/** Monta o dicionário (puro: só memória). `salt` = sal privado dos IDs. */
export function createDictionary(input: DictionaryInput, salt: string, opts: DictionaryOptions = {}): Dictionary {
  const b = new Builder(salt);
  const persons = new Set<string>();

  for (const t of input.names ?? []) {
    const words = normWords(t.text);
    if (letterCount(words) < PRIVACY_CONFIG.minNameLetters || !words.some((w) => /[a-z]/.test(w))) {
      b.skip('nome curto');
      continue;
    }
    // "Mãe", "Doutor 2", "Voz feminina"? — só palavras comuns/números = papel genérico, não pessoa; uma palavra que
    // é identificador de API ("emoji") também é genérica
    if (
      words.every((w) => COMMON_WORDS.has(w) || /^\d+$/.test(w)) ||
      (words.length === 1 && opts.genericIdentifiers?.has(words[0] as string))
    ) {
      b.skip('nome = palavra comum (papel genérico)');
      continue;
    }
    // "Mãe do X": a parte que é nome próprio também entra (as palavras comuns, não)
    const norm = words.join(' ');
    b.add('name', norm, words, t.source);
    persons.add(norm);
  }

  for (const t of input.texts ?? []) {
    const words = normWords(t.text);
    if (!isPhrase(words)) {
      b.skip(words.length < PRIVACY_CONFIG.minTextWords ? 'texto com < 3 palavras' : 'frase comum ou curta');
      continue;
    }
    if (isExtraSource(t.source) && !isExtraPhrase(words)) {
      b.skip('frase curta comum (fonte extra)');
      continue;
    }
    b.add('text', words.join(' '), words, t.source);
  }

  for (const t of input.files ?? []) {
    const base = t.text.split(/[\\/]/).pop() ?? t.text;
    const words = normWords(base);
    const dot = base.lastIndexOf('.');
    const ext = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
    const stem = normWords(dot > 0 ? base.slice(0, dot) : base);
    const stemLetters = stem.join('').replace(/[0-9]/g, '').length;
    // F8.12: o nome/alias de um catálogo EXTERNO feito só de vocabulário de interface/API (um kit de botões:
    // "button_glass") é genérico — medido na árvore: aliases assim acusavam o código do editor
    const extraGeneric =
      isExtraSource(t.source) &&
      stem.every(
        (w) =>
          COMMON_WORDS.has(w) || FILE_EXT_WORDS.has(w) || /^\d+$/.test(w) || opts.genericIdentifiers?.has(w) === true,
      );
    // nome genérico: "1", "png.png", "explorer.exe"… (não identifica o jogo de ninguém)
    if (
      words.length === 0 ||
      stemLetters < 3 ||
      GENERIC_FILE_NAMES.has(words.join(' ')) ||
      stem.every((w) => COMMON_WORDS.has(w) || FILE_EXT_WORDS.has(w) || /^\d+$/.test(w)) ||
      extraGeneric
    ) {
      b.skip('arquivo com nome genérico');
      continue;
    }
    // com a extensão: sempre (ex. "nome do jogo.pptm")
    const full = b.add('file', words.join(' '), words, t.source);
    if (dot > 0) full.fileExt = true;
    // o radical sozinho só para as apresentações (o nome do jogo) e termos extras, ou nome composto (TemaDaFloresta):
    // um radical de uma palavra só ("Abertura", "Final") é palavra do dicionário, não identifica nada
    const parts = subwords(dot > 0 ? base.slice(0, dot) : base).filter((p) => /[a-z]/.test(p));
    const wanted = PRESENTATION_EXT.has(ext) || t.source === 'termos' || t.source === 'artes' || parts.length >= 2;
    const distinctive =
      wanted &&
      letterCount(stem) >= PRIVACY_CONFIG.minFileStemLetters &&
      !stem.every((w) => COMMON_WORDS.has(w) || /^\d+$/.test(w)) &&
      !GENERIC_FILE_NAMES.has(stem.join(' ')) &&
      !GENERIC_STRUCTURAL.test(stem.join(' '));
    if (dot > 0 && distinctive) b.add('file', stem.join(' '), stem, t.source);
    else if (dot > 0) b.skip('radical de arquivo genérico');
  }

  for (const id of input.assetIds ?? []) {
    const h = id.toLowerCase();
    if (HEX16.test(h)) b.add('asset-id', h, [h], 'assets');
  }
  for (const hash of input.assetHashes ?? []) {
    const h = hash.toLowerCase();
    if (HEX64.test(h)) b.add('asset-hash', h, [h], 'assets');
  }
  for (const t of input.binaryHashes ?? []) {
    const h = t.text.toLowerCase();
    if (HEX64.test(h)) b.add('asset-bytes', h, [h], t.source);
  }
  for (const t of input.gameFileHashes ?? []) {
    const h = t.text.toLowerCase();
    if (HEX64.test(h)) b.add('game-file', h, [h], t.source);
  }

  const addStructural = (kind: 'profile-name' | 'vba-name' | 'table-name', terms: Iterable<RawTerm>): void => {
    for (const t of terms) {
      const parts = subwords(t.text);
      if (!isDistinctiveName(parts, opts.genericIdentifiers)) {
        b.skip(`${kind} não distintivo`);
        continue;
      }
      const e = b.add(kind, parts.join(' '), parts, t.source);
      if (persons.has(parts.join(' ')) || persons.has(normWords(t.text).join(' '))) e.person = true;
    }
  };
  addStructural('profile-name', input.profileNames ?? []);
  addStructural('vba-name', input.vbaNames ?? []);
  addStructural('table-name', input.tableNames ?? []);

  for (const t of input.patterns ?? []) {
    let re: RegExp;
    try {
      re = compilePattern(t.text);
    } catch {
      b.skip('padrão inválido');
      continue;
    }
    const e = b.add('pattern', `/${re.source}/${re.flags.replace('g', '')}`, [], t.source);
    e.re = re;
  }

  const entries = [...b.byKey.values()];
  const counts: Partial<Record<EntryKind, number>> = {};
  for (const e of entries) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  // o mesmo perfil lido de dois lugares (local/profiles e o embutido, antes da mudança): uma assinatura só
  const bySource = new Map<string, ProfileValue[]>();
  for (const p of input.profileValues ?? []) bySource.set(p.source, [...(bySource.get(p.source) ?? []), ...p.values]);
  const signatures = [...bySource].map(([source, values]) => profileSignature(salt, source, values));
  return { entries, stats: { entries: counts, skipped: b.skipped }, personNames: persons, signatures };
}

/** Chaves de texto LIVRE de um perfil (escrito para aquele perfil): a parte mais distintiva da assinatura. */
const PROFILE_FREE_KEYS: ReadonlySet<string> = new Set(['title', 'description', 'note', 'reason']);

/**
 * Valores de texto de um perfil (JSON já lido): todos, menos o `format` e o `id` do PERFIL (que uma cópia pode
 * trocar); as notas, descrições e títulos são o texto livre dele.
 */
export function profileValuesOf(json: unknown): ProfileValue[] {
  const values: ProfileValue[] = [];
  const walk = (node: unknown, key: string, depth: number): void => {
    if (typeof node === 'string') {
      if (key !== 'format' && !(key === 'id' && depth === 1))
        values.push({ text: node, free: PROFILE_FREE_KEYS.has(key) });
    } else if (Array.isArray(node)) for (const x of node) walk(x, key, depth + 1);
    else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, k, depth + 1);
  };
  walk(json, '', 0);
  return values;
}

/**
 * Assinatura de um perfil (pura): valores distintos com ≥ `profileValueLetters` letras (um valor que também é texto
 * livre conta como livre). A entrada fica FORA de `entries` (não é um termo procurado sozinho).
 */
export function profileSignature(salt: string, source: string, values: readonly ProfileValue[]): ProfileSignature {
  const byNorm = new Map<string, { words: string[]; free: boolean }>();
  for (const v of values) {
    const words = normWords(v.text);
    if (letterCount(words) < PRIVACY_CONFIG.profileValueLetters) continue;
    const norm = words.join(' ');
    const cur = byNorm.get(norm);
    if (cur) cur.free ||= v.free;
    else byNorm.set(norm, { words, free: v.free });
  }
  const list = [...byNorm.values()];
  const norm = `perfil:${source.replace(/^perfil:/, '')}`;
  return {
    entry: { id: entryId(salt, 'game-file', norm), cls: 'A', kind: 'game-file', norm, words: [], sources: [source] },
    values: list.map((x) => x.words),
    free: list.map((x) => x.free),
    freeCount: list.filter((x) => x.free).length,
  };
}
