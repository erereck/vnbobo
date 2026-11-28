/**
 * Casamento do dicionário num arquivo (puro: recebe o texto/bytes, devolve os casamentos).
 *
 * - **Palavras** (`wordStream`): textos (a frase INTEIRA e, se tiver mais de `windowWords` palavras, também QUALQUER
 *   janela de `windowWords` palavras seguidas que passe no filtro de frase), nomes, nomes de arquivo, AssetIds (16 hex)
 *   e sha256 (64 hex).
 * - **Perfil embutido**: a assinatura de cada perfil de jogo (os valores de texto dele) no mesmo fluxo de palavras —
 *   um arquivo com quase todos é uma cópia do perfil (`game-file`), em qualquer extensão e formato.
 * - **Subpalavras** (`subwordStream`): nomes estruturais (classe B) e também os nomes de pessoa dentro de
 *   identificadores (`falaDoFulano` acha "Fulano").
 * - **Regras fixas** sobre o texto cru: caminho `C:\Users\<nome>` (e `/c/Users/`, `/Users/`, `/home/`), e-mail,
 *   chave privada e tokens de hospedagem.
 * - **Bytes**: sha256 do arquivo inteiro contra os assets/mídia/renders/perfis (`asset-bytes`, `game-file`).
 * - **Padrões declarados** (F8.12, `pattern`): as expressões regulares das fontes extras (o formato dos IDs de um
 *   projeto externo) no texto cru e no CAMINHO de cada arquivo; num pedaço minificado, só o casamento com pelo menos
 *   `minifiedPatternMinChars` caracteres (o curto casaria um token de biblioteca empacotada).
 * - **Texto sem marcas** (F8.12): onde há marcas de HTML de texto (`<b>`, `<p>`…), um 2º passe das palavras sem elas
 *   (`stripTextTags`) — a fala quebrada por uma marca no meio também casa.
 *
 * Índice (F8.12): os termos de uma palavra ficam por palavra; os de duas ou mais, pelas DUAS primeiras palavras — as
 * fontes extras trazem milhares de frases que começam por palavras comuns ("o", "e", "que") e, indexadas só pela 1ª,
 * cada "o" da árvore comparava todas elas (medido: a varredura da árvore crescia com o nº de frases).
 */
import { PRIVACY_CONFIG, type FindingKind } from './config.ts';
import { isPhrase, type DictEntry, type Dictionary, type ProfileSignature } from './dictionary.ts';
import {
  averageLineLength,
  stripTextTags,
  subwordStream,
  unescapeText,
  wordStream,
  type WordStream,
} from './normalize.ts';

export interface Match {
  kind: FindingKind;
  /** Entrada do dicionário (ausente nas regras fixas). */
  entry?: DictEntry;
  /** Para as regras fixas: um rótulo SEM o valor (ex. `C:\Users\<nome>`, `e-mail`, `github_pat`). */
  rule?: string;
  line: number;
  /** Valor casado normalizado — só para `--reveal` (terminal) e para a lista de permissões; NUNCA no relatório. */
  value: string;
  /**
   * `file`: o trecho está escrito COMO NOME DE ARQUIVO — a entrada tem a extensão (`DictEntry.fileExt`) e, no texto,
   * a extensão vem logo depois de um ponto (`Tema.mp3`, não "Tema MP3"). É o que conta num site do jogo
   * (`ScanOptions.fileNamesOnly`).
   */
  fileName?: boolean;
}

interface SeqItem {
  words: string[];
  entry: DictEntry;
}

/**
 * Termos indexados pela 1ª palavra (os de uma palavra) e pelas duas primeiras (os de duas ou mais, em dois níveis:
 * nenhuma cadeia é montada por palavra da árvore na busca).
 */
class SeqIndex {
  readonly one = new Map<string, SeqItem[]>();
  readonly two = new Map<string, Map<string, SeqItem[]>>();

  push(words: string[], entry: DictEntry): void {
    const first = words[0];
    if (first === undefined) return;
    let list: SeqItem[] | undefined;
    if (words.length === 1) {
      list = this.one.get(first);
      if (!list) this.one.set(first, (list = []));
    } else {
      const second = words[1] as string;
      let level = this.two.get(first);
      if (!level) this.two.set(first, (level = new Map()));
      list = level.get(second);
      if (!list) level.set(second, (list = []));
    }
    list.push({ words, entry });
  }
}

interface SigItem {
  words: string[];
  sig: number;
  value: number;
}

/** Rótulo da regra do perfil embutido (vai para o relatório; o valor casado é só o id do perfil). */
export const EMBEDDED_PROFILE_RULE = 'perfil de jogo embutido (assinatura)';

/** Regras fixas (texto cru). O rótulo vai para o relatório; o valor casado não. */
export const RULES: readonly { kind: FindingKind; rule: string; re: RegExp; ok?: (m: RegExpMatchArray) => boolean }[] =
  [
    {
      kind: 'user-path',
      rule: 'C:\\Users\\<nome>',
      // aceita \ / \\ e o "C:" opcional; o nome é um segmento real (não <placeholder>, %VAR%, …)
      re: /(?:\b[A-Za-z]:)?(?:\\{1,2}|\/)Users(?:\\{1,2}|\/)([A-Za-z0-9][A-Za-z0-9._-]{1,40})(?=\\|\/|\b)/g,
      // marcadores de exemplo (pt/en) não são pessoas
      ok: (m) =>
        !/^(public|default|all|shared|nome|name|user|users|usuario|voce|you|seu|me|fulano|beltrano|ciclano|exemplo|example|someone|alguem|teste|test|runneradmin)$/i.test(
          m[1] ?? '',
        ),
    },
    {
      kind: 'user-path',
      rule: '/home/<nome>',
      re: /(?<![A-Za-z0-9])\/home\/([a-z][a-z0-9._-]{1,31})(?=\/)/g,
      ok: (m) => !/^(user|usuario|runner|node|fulano|beltrano|ciclano|exemplo|example|teste|test)$/i.test(m[1] ?? ''),
    },
    {
      kind: 'email',
      rule: 'e-mail',
      re: /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}\b/g,
      ok: (m) => {
        const v = m[0].toLowerCase();
        const before = m.input?.[(m.index ?? 0) - 1] ?? '';
        // não é e-mail: usuário:senha@host de uma URL (os testes do D1 usam valores sintéticos; token real cai em
        // "segredo"); nem endereço que não é de ninguém: exemplos, noreply do GitHub/Anthropic, nome de arquivo
        return !(
          before === ':' ||
          before === '/' ||
          /@(example|exemplo|test|teste|localhost|invalid)(\.[a-z]{2,10})+$/.test(v) ||
          /@users\.noreply\.github\.com$/.test(v) ||
          v === 'noreply@anthropic.com' ||
          /\.(png|jpe?g|webp|svg|gif|js|ts|css|json)$/.test(v)
        );
      },
    },
    // só com o CORPO em base64 (a regex que confere um PEM no código não é uma chave)
    {
      kind: 'secret',
      rule: 'chave privada PEM',
      re: /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----(?:\\[rn]|\s)+[A-Za-z0-9+/=]{40,}/g,
    },
    { kind: 'secret', rule: 'github_pat', re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g },
    { kind: 'secret', rule: 'gh[pousr]_', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
    { kind: 'secret', rule: 'AKIA', re: /\bAKIA[0-9A-Z]{16}\b/g },
  ];

export class Matcher {
  private readonly words = new SeqIndex();
  private readonly subs = new SeqIndex();
  private readonly hex = new Map<string, DictEntry>();
  private readonly bytes = new Map<string, DictEntry>();
  private readonly sigs = new Map<string, SigItem[]>();
  private readonly signatures: readonly ProfileSignature[];
  /** Padrões declarados (F8.12), com a expressão compilada. */
  private readonly patterns: (DictEntry & { re: RegExp })[] = [];
  readonly size: number;
  readonly dict: Dictionary;

  /** `windowWords`: só para medir outro tamanho de janela (o padrão é o do `PRIVACY_CONFIG`). */
  constructor(dict: Dictionary, opts: { windowWords?: number } = {}) {
    this.dict = dict;
    const push = (index: SeqIndex, words: string[], entry: DictEntry): void => index.push(words, entry);
    const W = opts.windowWords ?? PRIVACY_CONFIG.windowWords;
    for (const e of dict.entries) {
      switch (e.kind) {
        case 'text': {
          // a frase inteira SEMPRE (copiada literalmente, casa mesmo que nenhuma janela passe no filtro)
          push(this.words, e.words, e);
          if (e.words.length > W) {
            const seen = new Set<string>();
            for (let i = 0; i + W <= e.words.length; i++) {
              const win = e.words.slice(i, i + W);
              const key = win.join(' ');
              if (seen.has(key) || !isPhrase(win)) continue;
              seen.add(key);
              push(this.words, win, e);
            }
          }
          break;
        }
        case 'name':
          push(this.words, e.words, e);
          push(this.subs, e.words, e);
          break;
        case 'file':
          push(this.words, e.words, e);
          break;
        case 'asset-id':
        case 'asset-hash':
          this.hex.set(e.norm, e);
          break;
        case 'asset-bytes':
        case 'game-file':
          this.bytes.set(e.norm, e);
          break;
        case 'profile-name':
        case 'vba-name':
        case 'table-name':
          push(this.subs, e.words, e);
          break;
        case 'pattern':
          if (e.re) this.patterns.push(e as DictEntry & { re: RegExp });
          break;
        default:
          break;
      }
    }
    this.signatures = dict.signatures;
    dict.signatures.forEach((sig, si) =>
      sig.values.forEach((words, vi) => {
        const first = words[0];
        if (first === undefined) return;
        const item = { words, sig: si, value: vi };
        const list = this.sigs.get(first);
        if (list) list.push(item);
        else this.sigs.set(first, [item]);
      }),
    );
    this.size = dict.entries.length;
  }

  /**
   * Perfis de jogo EMBUTIDOS no fluxo de palavras: para cada assinatura, quantos valores distintos aparecem. Dispara
   * com ≥ `profileShare` dos valores estruturais (fora as notas) ou ≥ `profileFreeShare` das notas (e sempre com ≥
   * `profileMinValues` valores achados).
   */
  matchProfiles(ws: WordStream): Match[] {
    if (this.signatures.length === 0) return [];
    const found = this.signatures.map(() => new Set<number>());
    const firstLine = this.signatures.map(() => Number.MAX_SAFE_INTEGER);
    const { words, lines } = ws;
    for (let i = 0; i < words.length; i++) {
      const list = this.sigs.get(words[i] as string);
      if (!list) continue;
      for (const item of list) {
        const n = item.words.length;
        if (i + n > words.length) continue;
        let ok = true;
        for (let k = 1; k < n; k++)
          if (words[i + k] !== item.words[k]) {
            ok = false;
            break;
          }
        if (!ok) continue;
        (found[item.sig] as Set<number>).add(item.value);
        firstLine[item.sig] = Math.min(firstLine[item.sig] as number, lines[i] ?? 1);
      }
    }
    const out: Match[] = [];
    this.signatures.forEach((sig, si) => {
      const hits = found[si] as Set<number>;
      if (hits.size < PRIVACY_CONFIG.profileMinValues) return;
      let free = 0;
      for (const v of hits) if (sig.free[v]) free++;
      // a parte ESTRUTURAL (ids, macros, nomes…) sem as notas: uma cópia sem as notas também dispara
      const structuralCount = sig.values.length - sig.freeCount;
      const share = structuralCount > 0 ? (hits.size - free) / structuralCount : 0;
      const freeShare = sig.freeCount >= PRIVACY_CONFIG.profileFreeMin ? free / sig.freeCount : 0;
      if (share >= PRIVACY_CONFIG.profileShare || freeShare >= PRIVACY_CONFIG.profileFreeShare)
        out.push({
          kind: 'game-file',
          entry: sig.entry,
          rule: EMBEDDED_PROFILE_RULE,
          line: firstLine[si] as number,
          value: sig.entry.norm,
        });
    });
    return out;
  }

  /** Arquivo com os mesmos bytes de um asset/mídia/render/perfil dos jogos? */
  matchBytes(sha256: string): DictEntry | undefined {
    return this.bytes.get(sha256);
  }

  /**
   * Só as regras "duras" (caminho de usuário, segredo) num texto decodificado de um BINÁRIO (executável, `.node`,
   * `.wasm`): executáveis do Windows guardam texto em latin1 e em UTF-16LE — quem chama passa as duas leituras.
   */
  matchHard(raw: string): Match[] {
    const out: Match[] = [];
    let lineOf: ((index: number) => number) | undefined;
    for (const r of RULES) {
      if (r.kind !== 'user-path' && r.kind !== 'secret') continue;
      r.re.lastIndex = 0;
      for (const m of raw.matchAll(r.re)) {
        if (r.ok && !r.ok(m)) continue;
        lineOf ??= lineIndex(raw);
        out.push({ kind: r.kind, rule: r.rule, line: lineOf(m.index ?? 0), value: m[0] });
      }
    }
    return dedupe(out);
  }

  /**
   * Varre um texto. `thirdParty`: só as regras "duras" (arquivo original, AssetId/hash, caminho de usuário) — o
   * texto de pacotes de terceiros e do `node.exe` tem nomes e e-mails dos autores deles, não do autor.
   */
  matchText(raw: string, opts: { thirdParty?: boolean } = {}): Match[] {
    const out: Match[] = [];
    const minified = averageLineLength(raw) > PRIVACY_CONFIG.minifiedLineLength;
    const ws = wordStream(raw);
    // perfil de jogo embutido: também em terceiros (um perfil nunca é legítimo num pacote do npm)
    out.push(...this.matchProfiles(ws));
    const acceptWord = (item: SeqItem): boolean => {
      if (opts.thirdParty && item.entry.kind !== 'file') return false;
      // num bundle minificado, nome curto de uma palavra casaria variável/propriedade — exige mais letras
      if (minified && item.entry.kind === 'name' && item.words.length === 1 && (item.words[0]?.length ?? 0) < 6)
        return false;
      return true;
    };
    this.scanSeq(ws, this.words, out, acceptWord);
    // 2º passe (F8.12): sem as marcas de HTML de texto — uma fala quebrada por `<b>…</b>` também vaza (o 1º passe
    // já viu o que está DENTRO das marcas: atributos `alt`/`title`); o mesmo achado na mesma linha conta uma vez
    if (!opts.thirdParty) {
      const plain = stripTextTags(unescapeText(raw));
      if (plain !== undefined) this.scanSeq(wordStream(plain, { unescaped: true }), this.words, out, acceptWord);
    }
    for (let i = 0; i < ws.words.length; i++) {
      const w = ws.words[i] as string;
      if (w.length !== 16 && w.length !== 64) continue;
      const e = this.hex.get(w);
      if (e) out.push({ kind: e.kind, entry: e, line: ws.lines[i] ?? 1, value: w });
    }
    if (!opts.thirdParty) {
      const ss = subwordStream(raw);
      this.scanSeq(ss, this.subs, out, (item) => {
        if (item.entry.kind === 'name') {
          if (minified && item.words.length === 1 && (item.words[0]?.length ?? 0) < 6) return false;
          return true;
        }
        return true;
      });
    }
    let lineOf: ((index: number) => number) | undefined;
    for (const r of RULES) {
      if (opts.thirdParty && r.kind !== 'user-path') continue;
      r.re.lastIndex = 0;
      for (const m of raw.matchAll(r.re)) {
        if (r.ok && !r.ok(m)) continue;
        lineOf ??= lineIndex(raw);
        out.push({ kind: r.kind, rule: r.rule, line: lineOf(m.index ?? 0), value: m[0] });
      }
    }
    // padrões declarados (F8.12): fora dos terceiros, como os textos e nomes (um pacote do npm não cita o projeto); num
    // pedaço minificado, o casamento CURTO não conta — como o nome curto de uma palavra, ele casaria um token de uma
    // biblioteca empacotada no bundle (onde ela não é "terceiros"); o fonte não minificado é varrido com o padrão todo
    if (!opts.thirdParty)
      for (const p of this.patterns) {
        p.re.lastIndex = 0;
        for (const m of raw.matchAll(p.re)) {
          if (!m[0] || (minified && m[0].length < PRIVACY_CONFIG.minifiedPatternMinChars)) continue;
          lineOf ??= lineIndex(raw);
          out.push({ kind: 'pattern', entry: p, line: lineOf(m.index ?? 0), value: m[0] });
        }
      }
    return dedupe(out);
  }

  /** Há padrões declarados (F8.12)? */
  get hasPatterns(): boolean {
    return this.patterns.length > 0;
  }

  /**
   * Padrões declarados no CAMINHO de um arquivo (F8.12): um arquivo com o ID de uma cena do projeto externo no nome
   * vaza o ID mesmo vazio. Linha 0 = o caminho (não uma linha do conteúdo).
   */
  matchPath(path: string): Match[] {
    const out: Match[] = [];
    for (const p of this.patterns) {
      p.re.lastIndex = 0;
      for (const m of path.matchAll(p.re)) if (m[0]) out.push({ kind: 'pattern', entry: p, line: 0, value: m[0] });
    }
    return dedupe(out);
  }

  private scanSeq(ws: WordStream, index: SeqIndex, out: Match[], accept: (item: SeqItem) => boolean): void {
    const { words, lines } = ws;
    // a frase inteira e as janelas dela são a MESMA entrada: um trecho casado conta uma vez (até onde ele vai)
    const coveredUntil = new Map<string, number>();
    const visit = (i: number, list: readonly SeqItem[]): void => {
      for (const item of list) {
        const n = item.words.length;
        if (i + n > words.length) continue;
        let ok = true;
        for (let k = 1; k < n; k++)
          if (words[i + k] !== item.words[k]) {
            ok = false;
            break;
          }
        if (!ok || !accept(item)) continue;
        const until = coveredUntil.get(item.entry.id) ?? 0;
        coveredUntil.set(item.entry.id, Math.max(until, i + n));
        if (i < until) continue;
        const e = item.entry;
        const kind: FindingKind = e.person && e.cls === 'B' ? 'b-person' : e.kind;
        const fileName = e.kind === 'file' && e.fileExt === true && ws.dots?.[i + n - 1] === 1;
        out.push({
          kind,
          entry: e,
          line: lines[i] ?? 1,
          value: item.words.join(' '),
          ...(fileName ? { fileName } : {}),
        });
      }
    };
    const last = words.length - 1;
    for (let i = 0; i <= last; i++) {
      const w = words[i] as string;
      const one = index.one.get(w);
      if (one) visit(i, one);
      if (i < last) {
        const two = index.two.get(w)?.get(words[i + 1] as string);
        if (two) visit(i, two);
      }
    }
  }
}

/** Índice de linhas do texto: posição → linha (1-based), por busca binária. */
function lineIndex(raw: string): (index: number) => number {
  const starts = [0];
  for (let i = 0; i < raw.length; i++) if (raw.charCodeAt(i) === 10) starts.push(i + 1);
  return (index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/**
 * Um casamento por (entrada|regra, linha). O mesmo texto achado nas palavras e nas subpalavras conta uma vez. Um
 * padrão declarado conta cada ID DIFERENTE da linha (dois IDs de cena na mesma linha são dois vazamentos).
 */
function dedupe(ms: Match[]): Match[] {
  const seen = new Map<string, Match>();
  const out: Match[] = [];
  for (const m of ms) {
    const ref = m.entry?.id ?? `${m.rule}:${m.value}`;
    const key = `${m.kind === 'pattern' ? `${ref}:${m.value}` : ref}@${m.line}`;
    const kept = seen.get(key);
    if (kept) {
      // num pedaço minificado tudo é a linha 1: "Tema MP3" no texto e `Tema.mp3` adiante contam uma vez, como nome
      if (m.fileName) kept.fileName = true;
      continue;
    }
    seen.set(key, m);
    out.push(m);
  }
  return out;
}
