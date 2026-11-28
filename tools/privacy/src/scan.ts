/**
 * Varredura de um ALVO: para cada arquivo, as regras estruturais (apresentação do PowerPoint, catálogo, perfil de
 * jogo, render), a fonte (assinatura), os bytes (sha256 contra o dicionário) e o texto (dicionário + regras fixas +
 * perfil de jogo embutido). O texto é lido em UTF-8 ou, com BOM (ou com cara de UTF-16), em UTF-16; os `data:` URIs
 * do texto são decodificados (bytes, fonte e texto conferidos); um compactado DENTRO do alvo (`.zip` numa pasta,
 * `.gz`, `.docx`) é aberto (`<caminho>!/<entrada>`, até `maxArchiveDepth`).
 * O resultado só tem CONTAGENS, CAMINHOS, LINHAS e IDs — o trecho achado só existe com `reveal` (para o terminal).
 */
import { createHash } from 'node:crypto';
import type { Allowlist, AllowEntry } from './allowlist.ts';
import {
  BINARY_EXTENSIONS,
  FONT_EXTENSIONS,
  GAME_PROFILE_IDS,
  KIND_CLASS,
  POWERPOINT_EXTENSIONS,
  PRIVACY_CONFIG,
  type FindingKind,
  type PrivacyClass,
} from './config.ts';
import { inspectFont, isMsFontFileName, sniffFont, type FontInfo } from './fonts.ts';
import type { Match, Matcher } from './matcher.ts';
import { ARCHIVE_SEP, expandArchive, type SourceFile, type Target } from './sources.ts';

export interface FileFinding {
  kind: FindingKind;
  cls: PrivacyClass;
  /** ID da entrada do dicionário (HMAC) ou o rótulo da regra (sem o valor). */
  ref: string;
  count: number;
  firstLine: number;
  /** Entrada da lista de permissões que cobre o achado (as `proposta` não tiram o bloqueio). */
  allowedBy?: string;
  /** Bloqueia? (classe A sem permissão aceita; classe B só se `blockClassB`). */
  blocking: boolean;
}

export interface FileResult {
  path: string;
  findings: FileFinding[];
  thirdParty: boolean;
  font?: Pick<FontInfo, 'format' | 'family' | 'verdict' | 'reason'>;
}

export interface KindTotal {
  occurrences: number;
  files: number;
  entries: number;
  blocking: number;
  allowed: number;
  pending: number;
}

export interface ScanResult {
  target: string;
  kind: Target['kind'];
  files: number;
  bytes: number;
  /** Arquivos lidos de DENTRO de compactados do alvo (e os que passaram do limite e ficaram de fora). */
  nested?: { files: number; skipped: number };
  /** Só os arquivos com achado ou com fonte. */
  results: FileResult[];
  totals: Partial<Record<FindingKind, KindTotal>>;
  /** Classe A que bloqueia (ocorrências) e arquivos com bloqueio. */
  blockingA: number;
  blockingFiles: number;
  classB: number;
  /** Fontes encontradas por veredito. */
  fonts: Record<string, number>;
  /**
   * Com `fileNamesOnly`: casamentos de `file` que NÃO estão escritos como nome de arquivo (radical, palavras do nome
   * num texto) — não contados (conteúdo esperado num site do jogo).
   */
  fileStems?: { occurrences: number; files: number };
  ms: number;
}

export interface ScanOptions {
  matcher: Matcher;
  allowlist?: Allowlist;
  /** Classe B bloqueia (pergunta 13 = "não"). Padrão: não. */
  blockClassB?: boolean;
  /** Guarda os trechos casados (só para o terminal — `--reveal`). */
  reveal?: boolean;
  /**
   * Prefixo dos caminhos do relatório E da lista de permissões (ex. `tools/privacy` quando só essa pasta do
   * repositório é varrida: os caminhos ficam os da raiz, e as entradas por caminho e os donos valem).
   */
  prefix?: string;
  /** Só estes tipos contam (ex. num site publicado de um jogo, o texto do jogo é esperado: só `file`, `user-path`…). */
  onlyKinds?: readonly FindingKind[];
  /**
   * `file` conta só o que está escrito COMO NOME DE ARQUIVO (`Match.fileName`: a entrada tem a extensão e, no texto,
   * ela vem depois de um ponto). Num site publicado de um jogo, as mesmas palavras sem essa forma são conteúdo
   * esperado (o título do episódio na tela, o nome de uma carta ou de um item igual ao da imagem dele, o id de uma
   * faixa, uma descrição de imagem que diz "PNG") — o que não pode ir é o NOME DE ARQUIVO (`Capitulo 1.pptm`,
   * `Tema.mp3`). Os outros casamentos de `file` ficam contados à parte (`ScanResult.fileStems`), sem bloquear.
   */
  fileNamesOnly?: boolean;
}

export interface RevealItem {
  path: string;
  line: number;
  kind: FindingKind;
  value: string;
  /** O achado bloqueia (classe A sem permissão aceita; B só com `blockClassB`) — `--reveal --so-bloqueio`. */
  blocking: boolean;
}

/** Mídia e fontes: binários "de conteúdo" (conferidos por hash e assinatura, não por texto). */
const MEDIA_EXTENSIONS: ReadonlySet<string> = new Set(
  'png jpg jpeg gif webp avif bmp ico tif tiff emf wmf mp3 m4a aac wav ogg oga opus flac mp4 webm mov mid midi woff woff2 ttf otf ttc eot fntdata pptx pptm ppsm ppsx ppt pps xlsx docx pdf zip gz br tgz 7z'.split(
    ' ',
  ),
);

const extOf = (p: string): string => {
  const base = p.slice(p.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
};

export type TextEncoding = 'utf-8' | 'utf-16le' | 'utf-16be';

/**
 * Como ler o arquivo como texto — ou `undefined` (binário). Extensão binária = binário; BOM decide; sem BOM, um
 * texto em UTF-16 (metade dos bytes 0, alternados) também é texto; byte 0 noutro padrão = binário.
 */
export function textEncoding(path: string, bytes: Uint8Array): TextEncoding | undefined {
  if (BINARY_EXTENSIONS.has(extOf(path))) return undefined;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  const n = Math.min(bytes.length, PRIVACY_CONFIG.binarySniffBytes) & ~1;
  let evenZero = 0;
  let oddZero = 0;
  for (let i = 0; i < n; i++)
    if (bytes[i] === 0) {
      if (i % 2 === 0) evenZero++;
      else oddZero++;
    }
  if (evenZero + oddZero === 0) return 'utf-8';
  const half = n / 2;
  if (n >= 8 && oddZero >= 0.9 * half && evenZero <= 0.1 * half) return 'utf-16le';
  if (n >= 8 && evenZero >= 0.9 * half && oddZero <= 0.1 * half) return 'utf-16be';
  return undefined;
}

/**
 * Leituras do texto. UTF-8 inválido (um `.txt`/`.bas` salvo em Windows-1252, com "ã" num byte só) é lido DUAS vezes:
 * em UTF-8 (o que for UTF-8 de verdade) e em Windows-1252 (senão o acento viraria U+FFFD e quebraria a palavra).
 */
export function decodeTexts(bytes: Uint8Array, enc: TextEncoding): string[] {
  if (enc !== 'utf-8') return [decodeText(bytes, enc)];
  try {
    return [new TextDecoder('utf-8', { fatal: true }).decode(bytes)];
  } catch {
    return [new TextDecoder('utf-8').decode(bytes), new TextDecoder('windows-1252').decode(bytes)];
  }
}

/** Texto decodificado (UTF-8 sem erro fatal; UTF-16BE: troca os bytes e lê como LE). */
export function decodeText(bytes: Uint8Array, enc: TextEncoding): string {
  if (enc === 'utf-8') return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (enc === 'utf-16le') return new TextDecoder('utf-16le').decode(bytes);
  const swapped = new Uint8Array(bytes.length & ~1);
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    swapped[i] = bytes[i + 1] as number;
    swapped[i + 1] = bytes[i] as number;
  }
  return new TextDecoder('utf-16le').decode(swapped);
}

/** `data:<tipo>;base64,<…>` e `data:<tipo>,<%XX…>` num texto. */
const DATA_URI_RE = /data:([\w.+-]+\/[\w.+-]+)?((?:;[\w.+-]+=[\w.+-]+)*)(;base64)?,([A-Za-z0-9+/=%._~!$&*:@-]+)/g;
const TEXT_MIME_RE = /^(text\/|application\/(json|xml|javascript|x-javascript|ecmascript)|image\/svg)/;

/** UTF-8 legível (sem bytes de controle além de espaço/tab/quebra) — base64 de texto, não de imagem. */
function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096);
  for (let i = 0; i < n; i++) {
    const b = bytes[i] as number;
    if (b < 9 || (b > 13 && b < 32) || b === 127) return false;
  }
  return true;
}

/**
 * Os `data:` URIs de um texto, decodificados: os bytes vão contra os hashes (asset embutido num bundle), a fonte contra
 * a assinatura e o texto (base64 de texto, SVG `%3Csvg…`) contra o dicionário — na linha do URI.
 */
export function dataUriMatches(raw: string, matcher: Matcher, thirdParty = false): Match[] {
  if (!raw.includes('data:')) return [];
  const out: Match[] = [];
  let pos = 0;
  let line = 1;
  const lineOf = (index: number): number => {
    for (; pos < index; pos++) if (raw.charCodeAt(pos) === 10) line++;
    return line;
  };
  for (const m of raw.matchAll(DATA_URI_RE)) {
    const payload = m[4] ?? '';
    if (payload.length < PRIVACY_CONFIG.minDataUriChars) continue;
    const mime = (m[1] ?? 'text/plain').toLowerCase();
    let bytes: Uint8Array;
    try {
      bytes = m[3]
        ? new Uint8Array(Buffer.from(payload, 'base64'))
        : new TextEncoder().encode(decodeURIComponent(payload));
    } catch {
      continue;
    }
    if (bytes.length === 0) continue;
    const at = lineOf(m.index ?? 0);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const hit = matcher.matchBytes(sha);
    if (hit) out.push({ kind: hit.kind, entry: hit, line: at, value: sha });
    if (sniffFont(bytes)) {
      const info = inspectFont(bytes, '');
      if (info?.verdict === 'ms') out.push({ kind: 'ms-font', rule: info.reason, line: at, value: info.family ?? '' });
      continue;
    }
    const enc = textEncoding('x.txt', bytes);
    if (enc && (TEXT_MIME_RE.test(mime) || !m[3] || enc !== 'utf-8' || looksLikeText(bytes)))
      for (const x of matcher.matchText(decodeText(bytes, enc), { thirdParty })) out.push({ ...x, line: at });
  }
  return out;
}

/** Regras ESTRUTURAIS (sem dicionário): coisas que nunca podem estar na árvore. */
function structural(path: string, bytes: Uint8Array, binary: boolean): Match[] {
  // dentro de um compactado, vale o caminho da entrada (`x.zip!/renders/sub/s0001.png`)
  const inner = path.lastIndexOf(ARCHIVE_SEP);
  if (inner >= 0) path = path.slice(inner + ARCHIVE_SEP.length);
  const out: Match[] = [];
  const base = path.slice(path.lastIndexOf('/') + 1);
  const ext = extOf(path);
  if (POWERPOINT_EXTENSIONS.has(ext))
    out.push({ kind: 'game-file', rule: 'apresentação do PowerPoint', line: 1, value: base });
  if (base.toLowerCase() === 'games.json')
    out.push({ kind: 'game-file', rule: 'catálogo de jogos', line: 1, value: base });
  if (/(^|\/)renders\/[^/]+\/s\d{4}\.png$/i.test(path))
    out.push({ kind: 'game-file', rule: 'render do PowerPoint', line: 1, value: base });
  if (!binary && ext === 'json' && bytes.length < 4 * 1024 * 1024) {
    const head = new TextDecoder().decode(bytes.subarray(0, 4096));
    if (head.includes('"novelo-profile/1"')) {
      try {
        const id = (JSON.parse(new TextDecoder().decode(bytes)) as { id?: unknown }).id;
        if (typeof id === 'string' && GAME_PROFILE_IDS.includes(id))
          out.push({ kind: 'game-file', rule: 'perfil de jogo', line: 1, value: id });
      } catch {
        /* JSON inválido: não é perfil */
      }
    }
  }
  return out;
}

/** Varre um alvo. Determinístico (ordem dos arquivos do alvo). */
export function scanTarget(target: Target, opts: ScanOptions): { result: ScanResult; reveal: RevealItem[] } {
  const t0 = performance.now();
  const reveal: RevealItem[] = [];
  const results: FileResult[] = [];
  const totals: Partial<Record<FindingKind, KindTotal & { ids: Set<string>; fileSet: Set<string> }>> = {};
  const fonts: Record<string, number> = {};
  let bytesTotal = 0;
  const prefix = opts.prefix ? `${opts.prefix}/` : '';
  // compactados DENTRO do alvo entram na fila (com a profundidade)
  const queue: { file: SourceFile; depth: number }[] = target.files.map((file) => ({ file, depth: 0 }));
  const nested = { files: 0, skipped: 0 };
  const fileStems = { occurrences: 0, files: new Set<string>() };

  for (let qi = 0; qi < queue.length; qi++) {
    const { file, depth } = queue[qi] as { file: SourceFile; depth: number };
    const bytes = file.read();
    if (depth === 0) bytesTotal += bytes.length;
    const path = `${prefix}${file.path}`;
    if (depth < PRIVACY_CONFIG.maxArchiveDepth && !file.thirdParty) {
      const inner = expandArchive(file, bytes);
      if (inner) {
        nested.files += inner.files.length;
        nested.skipped += inner.skipped;
        for (const f of inner.files) queue.push({ file: f, depth: depth + 1 });
      }
    }
    const encoding = textEncoding(file.path, bytes);
    const binary = encoding === undefined;
    const matches: Match[] = [...structural(file.path, bytes, binary)];
    // F8.12: o ID de um projeto externo (padrão declarado) no NOME do arquivo/pasta (linha 0 = o caminho)
    if (!file.thirdParty && opts.matcher.hasPatterns) matches.push(...opts.matcher.matchPath(path));
    let font: FileResult['font'];

    // fonte: pela extensão, pelo nome e pela assinatura (pega fonte renomeada)
    const ext = extOf(file.path);
    if (FONT_EXTENSIONS.has(ext) || (binary && sniffFont(bytes))) {
      const info = inspectFont(bytes, file.path);
      if (info) {
        font = {
          format: info.format,
          verdict: info.verdict,
          reason: info.reason,
          ...(info.family ? { family: info.family } : {}),
        };
        fonts[info.verdict] = (fonts[info.verdict] ?? 0) + 1;
        if (info.verdict === 'ms')
          matches.push({ kind: 'ms-font', rule: info.reason, line: 1, value: info.family ?? '' });
      }
    }
    if (isMsFontFileName(file.path.slice(file.path.lastIndexOf('/') + 1)) && font?.verdict !== 'livre')
      matches.push({ kind: 'ms-font', rule: 'nome de arquivo de fonte da Microsoft', line: 1, value: file.path });

    // bytes iguais aos de um arquivo dos jogos
    const sha = createHash('sha256').update(bytes).digest('hex');
    const hit = opts.matcher.matchBytes(sha);
    if (hit) matches.push({ kind: hit.kind, entry: hit, line: 1, value: sha });

    // texto
    if (encoding && bytes.length <= PRIVACY_CONFIG.maxTextScanBytes) {
      const seen = new Set<string>();
      for (const raw of decodeTexts(bytes, encoding))
        for (const m of [
          ...opts.matcher.matchText(raw, { thirdParty: file.thirdParty }),
          ...dataUriMatches(raw, opts.matcher, file.thirdParty),
        ]) {
          // as duas leituras de um texto em Windows-1252 acham o mesmo trecho ASCII: conta uma vez
          const key = `${m.kind}:${m.entry?.id ?? m.rule ?? ''}:${m.line}:${m.value}`;
          if (seen.has(key)) continue;
          seen.add(key);
          matches.push(m);
        }
    } else if (binary && !MEDIA_EXTENSIONS.has(ext) && bytes.length <= PRIVACY_CONFIG.maxTextScanBytes) {
      // executável/biblioteca: caminho de usuário e segredo em latin1 e em UTF-16LE
      const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      matches.push(
        ...opts.matcher.matchHard(buf.toString('latin1')),
        ...opts.matcher.matchHard(buf.toString('utf16le')),
      );
    }

    if (matches.length === 0 && !font) continue;
    const agg = new Map<string, FileFinding>();
    for (const m of matches) {
      if (opts.onlyKinds && !opts.onlyKinds.includes(m.kind)) continue;
      if (opts.fileNamesOnly && m.kind === 'file' && m.entry && !m.fileName) {
        fileStems.occurrences++;
        fileStems.files.add(path);
        continue;
      }
      const ref = m.entry ? m.entry.id : (m.rule ?? m.kind);
      const key = `${m.kind}:${ref}`;
      const values = [m.value, ...(m.entry ? [m.entry.norm] : [])];
      // o caminho COM o prefixo: uma pasta do repositório varrida sozinha (`cli.ts scan`) usa os caminhos da raiz
      const allow: AllowEntry | undefined = opts.allowlist?.find({
        path,
        kind: m.kind,
        values,
        ...(m.entry ? { entryId: m.entry.id } : {}),
      });
      const cls = KIND_CLASS[m.kind];
      const accepted = allow !== undefined && allow.accepted !== 'proposta';
      const blocking = !accepted && (cls === 'A' || opts.blockClassB === true);
      const f = agg.get(key);
      if (f) {
        f.count++;
        f.firstLine = Math.min(f.firstLine, m.line);
      } else
        agg.set(key, {
          kind: m.kind,
          cls,
          ref,
          count: 1,
          firstLine: m.line,
          blocking,
          ...(allow ? { allowedBy: allow.id } : {}),
        });
      if (opts.reveal) reveal.push({ path, line: m.line, kind: m.kind, value: m.value, blocking });
    }
    const findings = [...agg.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.firstLine - b.firstLine);
    for (const f of findings) {
      const t = (totals[f.kind] ??= {
        occurrences: 0,
        files: 0,
        entries: 0,
        blocking: 0,
        allowed: 0,
        pending: 0,
        ids: new Set(),
        fileSet: new Set(),
      });
      t.occurrences += f.count;
      t.ids.add(f.ref);
      t.fileSet.add(path);
      if (f.blocking) t.blocking += f.count;
      else if (f.allowedBy) t.allowed += f.count;
      if (f.allowedBy && f.blocking) t.pending += f.count;
    }
    results.push({ path, findings, thirdParty: file.thirdParty, ...(font ? { font } : {}) });
  }

  const outTotals: Partial<Record<FindingKind, KindTotal>> = {};
  let blockingA = 0;
  let classB = 0;
  for (const [k, t] of Object.entries(totals) as [
    FindingKind,
    KindTotal & { ids: Set<string>; fileSet: Set<string> },
  ][]) {
    outTotals[k] = {
      occurrences: t.occurrences,
      files: t.fileSet.size,
      entries: t.ids.size,
      blocking: t.blocking,
      allowed: t.allowed,
      pending: t.pending,
    };
    if (KIND_CLASS[k] === 'A') blockingA += t.blocking;
    else classB += t.occurrences;
  }
  const blockingFiles = results.filter((r) => r.findings.some((f) => f.blocking)).length;
  return {
    result: {
      target: target.name,
      kind: target.kind,
      files: target.files.length,
      bytes: bytesTotal,
      ...(nested.files || nested.skipped ? { nested } : {}),
      results,
      totals: outTotals,
      blockingA,
      blockingFiles,
      classB,
      fonts,
      ...(opts.fileNamesOnly ? { fileStems: { occurrences: fileStems.occurrences, files: fileStems.files.size } } : {}),
      ms: Math.round(performance.now() - t0),
    },
    reveal,
  };
}
