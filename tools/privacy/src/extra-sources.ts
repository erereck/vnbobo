/**
 * FONTES EXTRAS da varredura (F8.12 — `docs/F8_DESENHO.md` §8): a lista PRIVADA `local/privacy/fontes-extras.json`
 * aponta pastas e arquivos de projetos que moram FORA do repositório (um jogo feito no VNbobo noutra pasta), e o
 * dicionário NA MEMÓRIA passa a incluí-los na classe A:
 *
 * - `texto`: frases (≥ 3 palavras, os mesmos filtros do `dictionary.ts`) — a linha inteira e cada trecho dela entre
 *   pontuações. Do roteiro (`.vnr`) só o que é EXIBIDO: falas, narração, opções e os textos entre aspas das diretivas
 *   (comentários `//`, `@meta`, rótulos e a sintaxe não entram); do Markdown, a prosa e as células das tabelas (blocos
 *   de código não entram); do JSON, todas as cadeias.
 * - `nomes`: elenco — num JSON, os valores das chaves de `campos` (e os valores de um mapa guardado numa delas); numa
 *   lista de texto, uma linha por nome ou a `coluna` de uma tabela Markdown (sem o cabeçalho).
 * - `catalogo`: SHA-256 (procurados nos BYTES de cada arquivo e como texto), AssetIds (16 hex), nomes de mídia e os
 *   valores de `campos` (os aliases); numa PASTA, o SHA-256 e o nome de cada arquivo de mídia.
 * - `padroes`: expressões regulares (o formato dos IDs de cena do projeto externo), uma por linha (`#` comenta) ou num
 *   JSON (`[…]` ou `{ "padroes": […] }`), e/ou direto na lista (`"padroes": […]`).
 *
 * Só LEITURA das fontes. NADA desses termos é gravado: o resumo (`ExtraSourceSummary`) só tem o nome que o autor deu
 * à fonte, o tipo e contagens; os relatórios, só contagens, caminhos do repositório e IDs (HMAC); `--reveal` mostra o
 * trecho só no terminal; as mensagens de erro citam a fonte pelo número e pelo nome, nunca o conteúdo nem o caminho.
 * Sem a lista = como antes da F8.12. Lista quebrada ou fonte ausente = ERRO (a varredura não fica mais fraca em
 * silêncio), salvo a fonte marcada `"opcional": true`.
 */
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { matchesGlob } from './allowlist.ts';
import {
  EXTRA_SOURCE_DEFAULTS,
  EXTRA_SOURCE_TYPES,
  PRIVACY_CONFIG,
  PRIVACY_PATHS,
  type ExtraSourceType,
} from './config.ts';
import { compilePattern, type DictEntry, type RawTerm } from './dictionary.ts';
import { COMMON_WORDS } from './common-words.ts';
import { HashCache } from './hashes.ts';
import { fold, normWords } from './normalize.ts';

/** Uma entrada da lista (`local/privacy/fontes-extras.json`). Caminho relativo = relativo à pasta da lista. */
export interface ExtraSourceSpec {
  /** Rótulo do autor (aparece nas mensagens e no resumo; é dele — não é lido de nenhuma fonte). */
  nome: string;
  tipo: ExtraSourceType;
  /** Pasta (percorrida inteira, menos `.git`/`node_modules`/`ignorar`) ou… */
  pasta?: string;
  /** …um arquivo só. */
  arquivo?: string;
  /** Extensões lidas numa pasta (padrão por tipo: `EXTRA_SOURCE_DEFAULTS`). */
  extensoes?: string[];
  /** Globs relativos à pasta que ficam de fora (ex. `["rascunhos/**"]`). */
  ignorar?: string[];
  /** `nomes`/`catalogo` em JSON: as chaves lidas (padrão: `nameFields`/`catalogFields`). */
  campos?: string[];
  /** `nomes` numa tabela Markdown/CSV: a coluna (1 = a primeira; padrão 1). */
  coluna?: number;
  /** `padroes`: expressões direto na lista (com ou sem `arquivo`). */
  padroes?: string[];
  /** Ausente = aviso (sem a marca, ERRO). */
  opcional?: boolean;
}

/** O que uma fonte trouxe — SÓ contagens (o `nome` é o rótulo do autor). */
export interface ExtraSourceSummary {
  nome: string;
  tipo: ExtraSourceType;
  /** Arquivos lidos (ou hasheados, no catálogo por pasta). */
  arquivos: number;
  /** Termos candidatos entregues ao dicionário (antes dos filtros de qualidade). */
  termos: number;
  /** Entradas do dicionário com esta fonte, por tipo (depois dos filtros) — preenchido pelo `buildLocalDictionary`. */
  entradas?: Partial<Record<DictEntry['kind'], number>>;
  /** Arquivos de texto acima de `extraMaxFileBytes` (não lidos). */
  grandes: number;
  /** `nomes`: candidatos que são palavra comum pelo uso nos textos das fontes extras (`CaseStats`) — não entram. */
  genericos?: number;
  /** Fonte `opcional` que não existe. */
  ausente?: true;
  ms: number;
}

export interface ExtraSourcesInfo {
  /** A lista existe? (sem ela, nada muda.) */
  lista: boolean;
  fontes: ExtraSourceSummary[];
  ms: number;
}

/** O que as fontes extras acrescentam ao `DictionaryInput` (os mesmos campos). */
export interface ExtraTerms {
  texts: RawTerm[];
  names: RawTerm[];
  files: RawTerm[];
  assetIds: string[];
  assetHashes: string[];
  binaryHashes: RawTerm[];
  patterns: RawTerm[];
}

/** Erro da lista de fontes extras — a mensagem nunca leva um termo nem um caminho de fora do repositório. */
export class ExtraSourcesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtraSourcesError';
  }
}

/** Rótulo `source` das entradas do dicionário vindas de uma fonte extra. */
export const extraSourceLabel = (nome: string): string => `extra:${nome}`;

const SPEC_KEYS: ReadonlySet<string> = new Set([
  'nome',
  'tipo',
  'pasta',
  'arquivo',
  'extensoes',
  'ignorar',
  'campos',
  'coluna',
  'padroes',
  'opcional',
]);
/** Chaves de comentário (`$comment`, `_leia`…) são aceitas em qualquer nível da lista. */
const isCommentKey = (k: string): boolean => k.startsWith('$') || k.startsWith('_');

const toPosix = (p: string): string => p.split(sep).join('/');

/** `p` está dentro de `dir` (ou é ele)? */
function inside(p: string, dir: string): boolean {
  const rel = relative(dir, p);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Caminho real quando existe (uma junção para dentro do repositório também conta). */
function real(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * A fonte aponta para o REPOSITÓRIO (fora de `local/`) ou para uma pasta que o contém? Então os arquivos da engine
 * virariam termos e tudo acusaria — recusado.
 */
export function pointsIntoRepo(path: string, root: string): boolean {
  const rootReal = real(root);
  const local = resolve(root, PRIVACY_PATHS.local);
  for (const [p, r, l] of [
    [path, root, local],
    [real(path), rootReal, real(local)],
  ] as const) {
    if (inside(r, p)) return true; // a fonte contém o repositório
    if (inside(p, r) && !inside(p, l)) return true;
  }
  return false;
}

/**
 * Como as mensagens citam a lista EFETIVA: o caminho relativo à raiz quando ela está dentro dela (em `local/`; o padrão
 * é `local/privacy/fontes-extras.json`), senão "a lista de --fontes-extras" — um caminho de fora do repositório nunca
 * vai para a mensagem.
 */
export function extraListLabel(root: string, file?: string): string {
  if (!file) return PRIVACY_PATHS.extraSources;
  const rel = relative(resolve(root), resolve(file));
  return rel && !rel.startsWith('..') && !isAbsolute(rel) ? toPosix(rel) : 'a lista de --fontes-extras';
}

const failIn =
  (label: string) =>
  (where: string, msg: string): never => {
    throw new ExtraSourcesError(`${label}: ${where}: ${msg}`);
  };

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Valida a lista (o JSON já lido) e resolve os caminhos. `base` = pasta da lista (caminhos relativos); `label` = como
 * a mensagem cita a lista (`extraListLabel`; padrão `local/privacy/fontes-extras.json`). Erro claro, sem conteúdo: a
 * entrada é citada pelo número e pelo `nome`.
 */
export function parseExtraSources(
  json: unknown,
  opts: { root: string; base: string; label?: string },
): ExtraSourceSpec[] {
  const fail = failIn(opts.label ?? PRIVACY_PATHS.extraSources);
  if (!json || typeof json !== 'object' || Array.isArray(json))
    fail('a lista', 'esperado um objeto { "fontes": [ … ] }');
  const top = json as Record<string, unknown>;
  for (const k of Object.keys(top))
    if (k !== 'fontes' && k !== 'formato' && !isCommentKey(k)) fail('a lista', `chave desconhecida "${k}"`);
  if (!Array.isArray(top['fontes'])) fail('a lista', 'esperado "fontes": [ … ]');
  const out: ExtraSourceSpec[] = [];
  const names = new Set<string>();
  (top['fontes'] as unknown[]).forEach((raw, i) => {
    let where = `fonte nº ${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(where, 'esperado um objeto');
    const e = raw as Record<string, unknown>;
    if (typeof e['nome'] !== 'string' || !e['nome'].trim()) fail(where, 'falta o "nome"');
    const nome = (e['nome'] as string).trim();
    where = `fonte nº ${i + 1} ("${nome}")`;
    if (names.has(nome)) fail(where, 'nome repetido');
    names.add(nome);
    for (const k of Object.keys(e)) if (!SPEC_KEYS.has(k) && !isCommentKey(k)) fail(where, `chave desconhecida "${k}"`);
    const tipo = e['tipo'];
    if (typeof tipo !== 'string' || !(EXTRA_SOURCE_TYPES as readonly string[]).includes(tipo))
      fail(where, `"tipo" precisa ser ${EXTRA_SOURCE_TYPES.join(' | ')}`);
    const spec: ExtraSourceSpec = { nome, tipo: tipo as ExtraSourceType };
    const hasDir = e['pasta'] !== undefined;
    const hasFile = e['arquivo'] !== undefined;
    if (hasDir && hasFile) fail(where, 'use "pasta" OU "arquivo", não os dois');
    if (hasDir && tipo === 'padroes') fail(where, 'padrões vêm de um "arquivo" ou de "padroes" na lista');
    for (const k of ['pasta', 'arquivo'] as const) {
      const v = e[k];
      if (v === undefined) continue;
      if (typeof v !== 'string' || !v.trim()) fail(where, `"${k}" precisa ser um caminho`);
      const abs = isAbsolute(v as string) ? resolve(v as string) : resolve(opts.base, v as string);
      if (pointsIntoRepo(abs, opts.root))
        fail(
          where,
          `"${k}" aponta para DENTRO do repositório (fora de local/) ou para uma pasta que o contém — os arquivos da engine virariam termos`,
        );
      spec[k] = abs;
    }
    if (e['padroes'] !== undefined) {
      if (tipo !== 'padroes') fail(where, '"padroes" só no tipo "padroes"');
      if (!isStringArray(e['padroes'])) fail(where, '"padroes" precisa ser uma lista de textos');
      spec.padroes = e['padroes'] as string[];
    }
    if (!hasDir && !hasFile && !(tipo === 'padroes' && spec.padroes?.length))
      fail(where, tipo === 'padroes' ? 'falta "arquivo" ou "padroes"' : 'falta "pasta" ou "arquivo"');
    for (const k of ['extensoes', 'ignorar', 'campos'] as const) {
      if (e[k] === undefined) continue;
      if (!isStringArray(e[k])) fail(where, `"${k}" precisa ser uma lista de textos`);
      spec[k] =
        k === 'extensoes'
          ? (e[k] as string[]).map((x) => (x.startsWith('.') ? x : `.${x}`).toLowerCase())
          : (e[k] as string[]);
    }
    if (e['coluna'] !== undefined) {
      if (!Number.isInteger(e['coluna']) || (e['coluna'] as number) < 1) fail(where, '"coluna" é um inteiro >= 1');
      spec.coluna = e['coluna'] as number;
    }
    if (e['opcional'] !== undefined) {
      if (typeof e['opcional'] !== 'boolean') fail(where, '"opcional" é true ou false');
      spec.opcional = e['opcional'] as boolean;
    }
    // os padrões são conferidos JÁ (a mensagem não leva o padrão)
    (spec.padroes ?? []).forEach((p, k) => {
      try {
        compilePattern(p);
      } catch (err) {
        fail(where, `padrão nº ${k + 1}: ${(err as Error).message}`);
      }
    });
    out.push(spec);
  });
  return out;
}

/** Lê a lista. Ausente = `undefined` (comportamento de antes). JSON inválido = erro. */
export function readExtraSourcesList(root: string, file?: string): ExtraSourceSpec[] | undefined {
  const list = file ? resolve(file) : resolve(root, PRIVACY_PATHS.extraSources);
  if (!existsSync(list)) return undefined;
  if (pointsIntoRepo(list, root))
    throw new ExtraSourcesError(
      'a lista de fontes extras é PRIVADA: fica em local/ ou fora do repositório (nunca na árvore da engine)',
    );
  const label = extraListLabel(root, file);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(list, 'utf8').replace(/^﻿/, ''));
  } catch {
    throw new ExtraSourcesError(`${label}: JSON inválido`);
  }
  return parseExtraSources(json, { root, base: dirname(list), label });
}

// ---------------------------------------------------------------------------------------------------------------
// Extração (PURA: recebe o conteúdo, devolve candidatos — os filtros de qualidade são os do `createDictionary`)

/** Texto dos bytes: UTF-8 (sem BOM); UTF-8 inválido = Windows-1252 (arquivo antigo do Bloco de Notas). */
export function decodeSource(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Cadeias entre aspas retas ou curvas. */
const quoted = (s: string): string[] =>
  [...s.matchAll(/"([^"\n]+)"|“([^”\n]+)”/g)].map((m) => (m[1] ?? m[2] ?? '').trim()).filter(Boolean);

/** Fala com falante no roteiro: `ANA: …`, `ANA (surpresa): …`, `ANA [sem-retrato]: …`. */
const VNR_SPEECH = /^\p{Lu}[\p{Lu}\p{N}_]*\s*(?:\([^)]*\))?\s*(?:\[[^\]]*\])?\s*:\s*(.*)$/u;

/**
 * O que um roteiro `.vnr` (ROTEIRO v0) EXIBE: falas, narração (`>`), opções (`* …` até o `->`/`{`) e os textos entre
 * aspas das diretivas (título, pergunta, botão, ponto). Fora: comentários `//`, `@meta` (metadados livres do autor),
 * rótulos `#`, saltos `->`, as âncoras `^k` e a própria sintaxe (nomes de diretiva, aliases, atributos).
 */
export function vnrTexts(content: string): string[] {
  const out: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    let s = line.trim();
    if (!s || s.startsWith('//') || s.startsWith('#') || s.startsWith('->')) continue;
    s = s
      .replace(/\s+\/\/.*$/, '')
      .replace(/\s+\^[\w-]+\s*$/, '')
      .trim();
    if (s.startsWith('@')) {
      if (!/^@meta\b/i.test(s)) out.push(...quoted(s));
      continue;
    }
    if (s.startsWith('>')) {
      out.push(s.slice(1).trim());
      continue;
    }
    if (s.startsWith('*')) {
      const body = s.slice(1);
      out.push((body.split(/->|\{/)[0] ?? '').trim(), ...quoted(body));
      continue;
    }
    const speech = VNR_SPEECH.exec(s);
    out.push(speech ? (speech[1] ?? '').trim() : s);
  }
  return out.filter(Boolean);
}

/** Linha separadora de tabela Markdown (`|---|:-:|` — um traço por célula já vale) ou régua (`---`). */
const MD_TABLE_SEP = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

/** Células de uma linha de tabela Markdown (`| a | b |`). */
const mdCells = (s: string): string[] =>
  s
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

/** Tira a marcação EM LINHA (links e imagens ficam com o texto deles). */
const mdInline = (s: string): string =>
  s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim();

/** Tira a marcação de uma LINHA de Markdown (título, citação, lista) e a em linha. */
function mdPlain(s: string): string {
  return mdInline(
    s
      .replace(/^#{1,6}\s+/, '')
      .replace(/^(>\s?)+/, '')
      .replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, ''),
  );
}

/**
 * Prosa de um Markdown: cada linha (sem a marcação) e cada célula de tabela (só sem links: um "- " dentro de uma
 * célula é texto, não lista); blocos de código e linhas separadoras ficam de fora.
 */
export function mdTexts(content: string): string[] {
  const out: string[] = [];
  let fence = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    const s = line.trim();
    if (!s || MD_TABLE_SEP.test(s)) continue;
    if (s.startsWith('|')) out.push(...mdCells(s).map(mdInline));
    else out.push(mdPlain(s));
  }
  return out.filter(Boolean);
}

/** Campos de uma linha CSV/TSV (aspas duplas com `""` dentro). */
export function csvFields(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === delimiter) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  out.push(cur.trim());
  return out;
}

/** Todas as cadeias de um JSON (cada linha de uma cadeia com quebra conta à parte). */
function jsonStrings(node: unknown, out: string[]): void {
  if (typeof node === 'string') out.push(...node.split(/\r?\n/));
  else if (Array.isArray(node)) for (const x of node) jsonStrings(x, out);
  else if (node && typeof node === 'object') for (const v of Object.values(node)) jsonStrings(v, out);
}

const parseJson = (content: string): unknown => {
  try {
    return JSON.parse(content.replace(/^﻿/, ''));
  } catch {
    return undefined;
  }
};

/** Textos de um arquivo de uma fonte `texto`, pela extensão. */
export function extractTexts(content: string, ext: string): string[] {
  switch (ext.toLowerCase()) {
    case '.vnr':
      return vnrTexts(content);
    case '.md':
    case '.markdown':
      return mdTexts(content);
    case '.json': {
      const json = parseJson(content);
      if (json === undefined) break;
      const out: string[] = [];
      jsonStrings(json, out);
      return out.map((s) => s.trim()).filter(Boolean);
    }
    case '.csv':
    case '.tsv':
      return content
        .split(/\r?\n/)
        .flatMap((l) => csvFields(l, ext.toLowerCase() === '.tsv' ? '\t' : ','))
        .filter(Boolean);
    case '.html':
    case '.htm':
      return content
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '\n')
        .replace(/<[^>]+>/g, '\n')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    default:
      break;
  }
  return content
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Candidatos a frase de um texto: ele inteiro e cada trecho entre pontuações (fim de frase, travessão de diálogo,
 * ponto e vírgula, dois-pontos) — uma fala copiada pela metade também vaza. A janela de 6 palavras das falas longas
 * é do casador (`matcher.ts`).
 */
export function phraseCandidates(text: string): string[] {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return [];
  // o fim de frase fica com o trecho ("sol?"): corta no espaço DEPOIS dele
  const parts = t
    .split(/(?<=[.!?…]["'”’»)\]]*)\s+|\s*[—–]\s*|;\s+|:\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set([t, ...parts])];
}

/**
 * Campos de um JSON: uma CHAVE (`nome`: o valor dela em qualquer lugar, ou os valores de um mapa guardado nela) ou um
 * CAMINHO com pontos e `*` (`personagens.*.nome`: só ali — índices de lista não contam no caminho). Num caminho que
 * TERMINA em `*`, o que está ali é a cadeia ou, se for um objeto, a CHAVE dele (`imagens.*`: os aliases do catálogo
 * público, `docs/ROTEIRO.md` §9.3).
 */
export class JsonFields {
  private readonly keys: ReadonlySet<string>;
  private readonly paths: RegExp[];
  private readonly keyPaths: RegExp[];

  constructor(fields: readonly string[]) {
    const toRe = (f: string): RegExp =>
      new RegExp(
        `^${f
          .split('.')
          .map((p) => (p === '*' ? '[^.]+' : p.replace(/[.+^${}()|[\]\\?*]/g, '\\$&')))
          .join('\\.')}$`,
      );
    this.keys = new Set(fields.filter((f) => !f.includes('.')));
    this.paths = fields.filter((f) => f.includes('.')).map(toRe);
    this.keyPaths = fields.filter((f) => f.includes('.') && f.endsWith('.*')).map(toRe);
  }

  /** As cadeias do JSON que estão nos campos (e as chaves dos objetos nos caminhos terminados em `*`). */
  collect(node: unknown, out: string[] = [], path: readonly string[] = []): string[] {
    if (typeof node === 'string') {
      const key = path.at(-1) ?? '';
      const parent = path.at(-2) ?? '';
      const joined = path.join('.');
      if (this.keys.has(key) || this.keys.has(parent) || this.paths.some((r) => r.test(joined))) out.push(node);
    } else if (Array.isArray(node)) for (const x of node) this.collect(x, out, path);
    else if (node && typeof node === 'object') {
      const joined = path.join('.');
      if (path.length && this.keyPaths.some((r) => r.test(joined))) out.push(path.at(-1) as string);
      for (const [k, v] of Object.entries(node)) this.collect(v, out, [...path, k]);
    }
    return out;
  }
}

/** O "nome" de uma linha/célula: até o 1º dois-pontos, travessão, parêntese ou vírgula (o resto é descrição). */
const nameOfLine = (s: string): string => (s.split(/\s*[:—–(,]\s*|\s+-\s+/)[0] ?? '').trim();

/**
 * Nomes de um arquivo de uma fonte `nomes`: JSON pelas chaves de `campos`; tabela Markdown pela `coluna` (sem o
 * cabeçalho); CSV/TSV pela `coluna` (a 1ª linha é o cabeçalho); senão uma linha por nome (até a descrição). Ficam os
 * de até `extraNameMaxWords` palavras (o resto é descrição, não nome).
 */
export function extractNames(
  content: string,
  ext: string,
  opts: { campos?: readonly string[]; coluna?: number } = {},
): string[] {
  const col = (opts.coluna ?? 1) - 1;
  const raw: string[] = [];
  const e = ext.toLowerCase();
  const json = e === '.json' ? parseJson(content) : undefined;
  if (json !== undefined) new JsonFields(opts.campos ?? EXTRA_SOURCE_DEFAULTS.nameFields).collect(json, raw);
  else if (e === '.csv' || e === '.tsv')
    content
      .split(/\r?\n/)
      .slice(1)
      .forEach((l) => raw.push(csvFields(l, e === '.tsv' ? '\t' : ',')[col] ?? ''));
  else {
    const lines = content.split(/\r?\n/).map((l) => l.trim());
    let fence = false;
    lines.forEach((s, i) => {
      if (/^(```|~~~)/.test(s)) fence = !fence;
      if (fence || !s || /^(```|~~~|<!--)/.test(s) || MD_TABLE_SEP.test(s)) return;
      if (s.startsWith('|')) {
        // o cabeçalho é a linha logo ANTES do separador
        if (MD_TABLE_SEP.test(lines[i + 1] ?? '')) return;
        raw.push(mdInline(mdCells(s)[col] ?? ''));
      } else raw.push(mdPlain(s));
    });
  }
  // o valor inteiro (nome composto) e o nome antes da descrição ("Fulano, o Jardineiro" → também "Fulano")
  const out = new Set<string>();
  for (const r of raw)
    for (const s of [r.trim(), nameOfLine(r)])
      if (s && normWords(s).length <= PRIVACY_CONFIG.extraNameMaxWords) out.add(s);
  return [...out];
}

const HEX64 = /\b[0-9a-fA-F]{64}\b/g;
const HEX16 = /\b[0-9a-fA-F]{16}\b/g;

/** Termos de um catálogo (JSON ou texto): SHA-256, AssetIds, nomes de mídia e os valores de `campos` (aliases). */
export function extractCatalog(
  content: string,
  opts: { campos?: readonly string[]; mediaExtensions?: readonly string[] } = {},
): { hashes: string[]; assetIds: string[]; files: string[] } {
  const hashes = new Set<string>();
  const assetIds = new Set<string>();
  const files = new Set<string>();
  for (const m of content.matchAll(HEX64)) hashes.add(m[0].toLowerCase());
  for (const m of content.matchAll(HEX16)) assetIds.add(m[0].toLowerCase());
  const exts = (opts.mediaExtensions ?? EXTRA_SOURCE_DEFAULTS.mediaExtensions).map((x) => x.slice(1)).join('|');
  const media = new RegExp(`[^\\s"'\`<>|:*?\\\\/,;=()[\\]{}]+\\.(?:${exts})\\b`, 'gi');
  for (const m of content.matchAll(media)) files.add(m[0]);
  const json = parseJson(content);
  if (json !== undefined) {
    const aliases = new JsonFields(opts.campos ?? EXTRA_SOURCE_DEFAULTS.catalogFields).collect(json);
    for (const a of aliases)
      if (!/^[0-9a-f]{16}$|^[0-9a-f]{64}$/i.test(a.trim()) && a.trim()) files.add(a.trim().split(/[\\/]/).pop() ?? a);
  }
  return { hashes: [...hashes], assetIds: [...assetIds], files: [...files] };
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/**
 * A palavra em `[s, e)` de `t` está COLADA num identificador: `_` ou dígito encostado, ou `-` `.` `/` `\` `:` `=` `@`
 * `#` entre ela e outra letra/dígito (`nome_feliz`, `nome2`, `nome-sala`, `nome.png`, `pasta/nome`, `tipo:nome`). O
 * ponto final de uma frase ("…falou o nome.") e os dois-pontos de uma fala ("nome: olá") não colam.
 */
function joinedToIdentifier(t: string, s: number, e: number): boolean {
  const before = t[s - 1] ?? '';
  const after = t[e] ?? '';
  if (/[_\d]/.test(before) || /[_\d]/.test(after)) return true;
  return (
    (/[-./\\:=@#]/.test(before) && WORD_CHAR.test(t[s - 2] ?? '')) ||
    (/[-./\\:=@#]/.test(after) && WORD_CHAR.test(t[e + 1] ?? ''))
  );
}

/**
 * Caixa das palavras nos TEXTOS das fontes extras: quantas vezes cada palavra aparece em minúsculas e com só a
 * inicial maiúscula. Uma palavra usada em minúsculas é palavra comum daquele texto ("o jardineiro", "a mangueira"),
 * não nome próprio — o elenco e os glossários de um jogo listam papéis e termos assim, e cada um acusaria a engine
 * inteira. Só conta palavra de PROSA: uma cadeia sem espaço (valor de ID, etiqueta ou alias de um JSON/CSV) não conta,
 * e a palavra colada num identificador também não (`joinedToIdentifier`) — os retratos `nome_feliz`, `nome-sala` de
 * um falante não fazem do nome dele uma palavra comum.
 */
export class CaseStats {
  readonly lower = new Map<string, number>();
  readonly capital = new Map<string, number>();

  add(text: string): void {
    if (!/\s/.test(text.trim())) return;
    for (const m of text.matchAll(/\p{L}[\p{L}\p{M}]*/gu)) {
      const tok = m[0];
      const at = m.index ?? 0;
      if (joinedToIdentifier(text, at, at + tok.length)) continue;
      const key = fold(tok);
      const rest = tok.slice(1);
      if (tok === tok.toLowerCase()) this.lower.set(key, (this.lower.get(key) ?? 0) + 1);
      else if (rest === rest.toLowerCase()) this.capital.set(key, (this.capital.get(key) ?? 0) + 1);
    }
  }

  /** A palavra (normalizada) é comum pelo uso: ≥ `extraCommonLowerMin` vezes em minúsculas e ≥ metade das com inicial. */
  common(word: string): boolean {
    const lower = this.lower.get(word) ?? 0;
    return lower >= PRIVACY_CONFIG.extraCommonLowerMin && lower * 2 >= (this.capital.get(word) ?? 0);
  }

  /** Há texto contado (alguma fonte `texto` na lista)? */
  get empty(): boolean {
    return this.lower.size === 0 && this.capital.size === 0;
  }

  /**
   * Um nome feito só de palavras comuns (da lista fixa, números ou comuns pelo uso) não identifica ninguém. O nome de
   * UMA palavra que os textos escrevem em minúsculas e NUNCA com inicial maiúscula também não: é uma categoria tirada
   * de uma tabela ("Sementeira — canto norte") que a história usa como palavra do dicionário, e acusaria a engine. O
   * nome que os textos nunca escrevem (o do falante, que o roteiro marca por um código) fica.
   */
  genericName(name: string): boolean {
    const words = normWords(name);
    if (words.length === 0) return true;
    if (words.every((w) => COMMON_WORDS.has(w) || /^\d+$/.test(w) || this.common(w))) return true;
    const w = words[0] as string;
    return words.length === 1 && (this.lower.get(w) ?? 0) > 0 && (this.capital.get(w) ?? 0) === 0;
  }
}

/** Padrões de um arquivo: JSON (`[…]` ou `{ "padroes": […] }`) ou uma linha por padrão (`#` comenta). */
export function extractPatterns(content: string, ext: string): string[] {
  if (ext.toLowerCase() === '.json') {
    const json = parseJson(content) as unknown;
    const list = Array.isArray(json) ? json : (json as { padroes?: unknown } | undefined)?.padroes;
    if (!isStringArray(list)) throw new Error('esperado [ … ] ou { "padroes": [ … ] }');
    return list.map((s) => s.trim()).filter(Boolean);
  }
  return content
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
}

// ---------------------------------------------------------------------------------------------------------------
// Leitura (Node; só leitura)

/** Arquivos de uma pasta (pula `.git`/`node_modules` e os globs de `ignorar`; não segue junções). */
function walkSource(dir: string, ignore: readonly string[], out: string[] = [], base = dir): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if ((EXTRA_SOURCE_DEFAULTS.skipDirs as readonly string[]).includes(e.name)) continue;
    const p = join(dir, e.name);
    const rel = toPosix(relative(base, p));
    if (ignore.length && matchesGlob(rel, ignore)) continue;
    if (e.isDirectory()) walkSource(p, ignore, out, base);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

export interface CollectExtraOptions {
  /** Raiz do repositório (onde está `local/`). */
  root: string;
  /** Lista alternativa (testes, `cli.ts --fontes-extras`); padrão `local/privacy/fontes-extras.json`. */
  list?: string;
  /** Sal do HMAC das chaves do cache de hashes (padrão: sem sal). */
  salt?: string;
  log?: (message: string) => void;
  /**
   * SÓ para o terminal (`cli.ts fontes-extras --reveal`): cada nome do elenco/lugares que ficou de FORA por ser palavra
   * comum pelo uso (`CaseStats.genericName`), com o rótulo da fonte. Nada disso vai para o resumo nem para relatório.
   */
  onGenericName?: (fonte: string, nome: string) => void;
}

/**
 * Lê as fontes extras e devolve os termos (memória) + o resumo (contagens). Sem a lista: `lista: false` e nenhum
 * termo — o dicionário fica IGUAL ao de antes da F8.12.
 */
export async function collectExtraSources(
  opts: CollectExtraOptions,
): Promise<{ terms: ExtraTerms; info: ExtraSourcesInfo }> {
  const t0 = performance.now();
  const terms: ExtraTerms = {
    texts: [],
    names: [],
    files: [],
    assetIds: [],
    assetHashes: [],
    binaryHashes: [],
    patterns: [],
  };
  const specs = readExtraSourcesList(opts.root, opts.list);
  if (!specs) return { terms, info: { lista: false, fontes: [], ms: Math.round(performance.now() - t0) } };
  const label = extraListLabel(opts.root, opts.list);
  const salt = opts.salt ?? '';
  const cache = new HashCache(resolve(opts.root, PRIVACY_PATHS.extraHashCache), {
    keyOf: (p) => createHmac('sha256', salt).update(p).digest('hex'),
  });
  const fontes: ExtraSourceSummary[] = [];
  // os nomes esperam o fim: a caixa das palavras vem dos TEXTOS de todas as fontes (a ordem da lista não importa)
  const stats = new CaseStats();
  const pendingNames: { text: string; sum: ExtraSourceSummary; source: string }[] = [];
  for (const [i, spec] of specs.entries()) {
    const s0 = performance.now();
    const where = `fonte nº ${i + 1} ("${spec.nome}")`;
    const source = extraSourceLabel(spec.nome);
    const sum: ExtraSourceSummary = { nome: spec.nome, tipo: spec.tipo, arquivos: 0, termos: 0, grandes: 0, ms: 0 };
    fontes.push(sum);
    const path = spec.pasta ?? spec.arquivo;
    if (path !== undefined && !existsSync(path)) {
      if (spec.opcional) {
        sum.ausente = true;
        opts.log?.(`fonte extra ${where}: não existe (opcional — os termos dela NÃO entram)`);
        continue;
      }
      throw new ExtraSourcesError(
        `${label}: ${where}: ${spec.pasta ? 'a pasta' : 'o arquivo'} não existe (corrija a lista ou marque "opcional": true)`,
      );
    }
    if (spec.pasta && !statSync(spec.pasta).isDirectory())
      throw new ExtraSourcesError(`${label}: ${where}: "pasta" não é uma pasta`);
    if (spec.arquivo && !statSync(spec.arquivo).isFile())
      throw new ExtraSourcesError(`${label}: ${where}: "arquivo" não é um arquivo`);

    const defaults =
      spec.tipo === 'texto'
        ? EXTRA_SOURCE_DEFAULTS.textExtensions
        : spec.tipo === 'nomes'
          ? EXTRA_SOURCE_DEFAULTS.nameExtensions
          : spec.tipo === 'catalogo' && spec.pasta
            ? EXTRA_SOURCE_DEFAULTS.mediaExtensions
            : undefined;
    const exts = spec.extensoes ?? (defaults as readonly string[] | undefined);
    const files = spec.pasta
      ? walkSource(spec.pasta, spec.ignorar ?? []).filter((f) => !exts || exts.includes(extname(f).toLowerCase()))
      : spec.arquivo
        ? [spec.arquivo]
        : [];
    files.sort();
    const read = (f: string): string | undefined => {
      if (statSync(f).size > PRIVACY_CONFIG.extraMaxFileBytes) {
        sum.grandes++;
        return undefined;
      }
      sum.arquivos++;
      return decodeSource(new Uint8Array(readFileSync(f)));
    };

    if (spec.tipo === 'catalogo' && spec.pasta) {
      // pasta de mídia: o SHA-256 de cada arquivo (cópia da arte) e o nome dele
      sum.arquivos = files.length;
      for (const [f, h] of await cache.hashAll(files)) {
        terms.binaryHashes.push({ text: h, source });
        terms.assetHashes.push(h);
        terms.files.push({ text: f.split(/[\\/]/).pop() ?? f, source });
        sum.termos += 2;
      }
    } else
      for (const f of files) {
        const content = read(f);
        if (content === undefined) continue;
        const ext = extname(f);
        if (spec.tipo === 'texto') {
          for (const t of extractTexts(content, ext)) {
            stats.add(t);
            for (const c of phraseCandidates(t)) {
              terms.texts.push({ text: c, source });
              sum.termos++;
            }
          }
        } else if (spec.tipo === 'nomes') {
          const nameOpts = {
            ...(spec.campos ? { campos: spec.campos } : {}),
            ...(spec.coluna ? { coluna: spec.coluna } : {}),
          };
          for (const n of extractNames(content, ext, nameOpts)) {
            pendingNames.push({ text: n, sum, source });
            sum.termos++;
          }
        } else if (spec.tipo === 'catalogo') {
          const c = extractCatalog(content, spec.campos ? { campos: spec.campos } : {});
          for (const h of c.hashes) {
            terms.binaryHashes.push({ text: h, source });
            terms.assetHashes.push(h);
          }
          terms.assetIds.push(...c.assetIds);
          for (const n of c.files) terms.files.push({ text: n, source });
          sum.termos += c.hashes.length + c.assetIds.length + c.files.length;
        } else {
          let list: string[];
          try {
            list = extractPatterns(content, ext);
          } catch (err) {
            throw new ExtraSourcesError(`${label}: ${where}: ${(err as Error).message}`);
          }
          list.forEach((p, k) => {
            try {
              compilePattern(p);
            } catch (err) {
              throw new ExtraSourcesError(
                `${label}: ${where}: padrão nº ${k + 1} do arquivo: ${(err as Error).message}`,
              );
            }
            terms.patterns.push({ text: p, source });
            sum.termos++;
          });
        }
      }
    for (const p of spec.padroes ?? []) {
      terms.patterns.push({ text: p, source });
      sum.termos++;
    }
    sum.ms = Math.round(performance.now() - s0);
  }
  for (const n of pendingNames) {
    if (stats.genericName(n.text)) {
      n.sum.genericos = (n.sum.genericos ?? 0) + 1;
      opts.onGenericName?.(n.sum.nome, n.text);
    } else terms.names.push({ text: n.text, source: n.source });
  }
  cache.save();
  return { terms, info: { lista: true, fontes, ms: Math.round(performance.now() - t0) } };
}

/** Entradas do dicionário por fonte extra e tipo (só contagens) — completa o resumo depois dos filtros. */
export function countExtraEntries(info: ExtraSourcesInfo, entries: readonly DictEntry[]): void {
  const byLabel = new Map(info.fontes.map((f) => [extraSourceLabel(f.nome), f]));
  for (const e of entries)
    for (const s of e.sources) {
      const f = byLabel.get(s);
      if (!f) continue;
      f.entradas ??= {};
      f.entradas[e.kind] = (f.entradas[e.kind] ?? 0) + 1;
    }
}
