/**
 * `@vnbobo/cli/site-core` — o NÚCLEO PURO do `vnbobo build` (W20, docs/W20_EDITOR_WEB.md §3): sem `node:`, para o
 * Publicar do editor montar o site do jogo NO NAVEGADOR com as MESMAS funções (uma implementação só — os JSON
 * publicados saem byte a byte iguais; `test/site-core.test.ts`). O `commands/build.ts` importa daqui e continua
 * reexportando tudo (os testes e o editor que já importavam de lá não mudam).
 *
 * Aqui: as constantes do build (`CLI_CONFIG`, `PUBLISH_CONFIG`) e os erros (`CliError`, `UsageError`); o JSON publicado
 * (`publishReplacer`, `publishedProject`, pedaços com o hash do conteúdo — `chunkSections`); `index.html`, manifesto do
 * PWA e service worker (`headTags`, `injectHead`, `rewriteWebManifest`, `updateSwRevisions`); o kit de publicação
 * (`deployKitFiles`, `publishGuide`) e a CSP do site (`withPlayerCsp`, `indexHtmlCspProblems`, de `csp.ts`).
 * `tsconfig.src.json` confere que este arquivo não usa o Node.
 */
import {
  forEachObject,
  SECTION_CHUNK_SLIDES,
  sha256Hex,
  type BuiltFile,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import cliPackage from '../package.json' with { type: 'json' };
import { replaceLiteral } from './html.ts';

export { indexHtmlCspProblems, PLAYER_CSP, withPlayerCsp } from './csp.ts';
// a versão publicada sem o que o build não publica (EMF, WMV…) — puro
export {
  describeUnpublished,
  unpublishedAssetIds,
  withoutUnpublishedAssets,
  type UnpublishedRef,
} from './unpublishable.ts';

/** Versão da engine gravada em `BuildManifest.engineVersion`. */
export const ENGINE_VERSION: string = cliPackage.version;

export const CLI_CONFIG = {
  /** Slides por pedaço de seção publicado (`BuildManifest.chunkSlides`). */
  chunkSlides: SECTION_CHUNK_SLIDES,
  /** Porta padrão da prévia (Vite). */
  previewPort: 5173,
  /** Porta padrão do servidor estático (`serveStatic`). */
  staticPort: 4173,
  /** Exemplos por código de aviso/achado no terminal. */
  issueSamples: 4,
  /** Exemplos por código no relatório HTML. */
  htmlIssueSamples: 60,
  /** Códigos mais frequentes listados no resumo do terminal (o resto vai somado). */
  topCodes: 12,
  /**
   * Fontes do bundle do player: se alguma for mais nova que `packages/player/dist/index.html`, o
   * build gera um player novo (em `local/.cache/player`, sem tocar no `dist/` do dono do player).
   */
  playerSources: [
    'packages/player/src',
    'packages/player/public',
    'packages/player/index.html',
    'packages/player/vite.config.ts',
    'packages/player/package.json',
    'packages/runtime/src',
    'packages/render/src',
    'packages/format/src',
    'packages/geometry/src',
    'packages/fonts/src',
    // W15 (AC1): o `LICENSES.txt` do player é gerado no build por estes dois (avisos de licença + o MIT do VNbobo);
    // W16 (fechamento): os avisos moram em `@vnbobo/assets/notices`
    'packages/assets/src/notices.ts',
    'LICENSE',
  ],
  /** Cabeçalho de cache dos arquivos com hash no nome (`game/media/*`, `assets/*` do Vite). */
  immutableCache: 'public, max-age=31536000, immutable',
  /** Arquivos de fonte livres (`game/fonts/*.woff2`: nomes estáveis, conteúdo quase nunca muda). */
  fontsCache: 'public, max-age=86400',
  /**
   * `game/fonts/fonts.css` tem nome FIXO e muda quando o conjunto de fontes muda: sempre revalidar
   * (com cache de 1 dia, quem voltasse ao jogo ficaria sem as regras `@font-face` novas).
   */
  fontsCssCache: 'no-cache',
  /**
   * Sufixo da pasta de uma importação PARCIAL (`--only`): `local/projects/<jogo>.parcial/`. A
   * importação completa (`local/projects/<jogo>/`, lida pelos testes com dados reais, pela prévia e
   * pelo build) nunca é sobrescrita por uma parcial.
   */
  partialSuffix: '.parcial',
  /** Nome curto do app (ícone do Android): recomendação do Chrome. */
  shortNameMax: 12,
  /** Descrição do Open Graph (caracteres). */
  descriptionMax: 200,
  /**
   * Capa da prévia de link (`og:image`, `cover.ts`): a primeira imagem COM CONTEÚDO na ordem em que
   * o jogador vê os slides. Medido nos jogos reais (entropia em bits / desvio-padrão RGB): vinheta
   * preta 0 / 0; degradê prateado 3,75 / 12; logotipo sobre fundo claro 4,73 / 28; fundo do menu
   * 6,86 / 43; fotos de cenário 6,8–7,7 / 35–80. Tamanho mínimo e proporção: as prévias grandes do
   * Facebook/WhatsApp pedem ≥ 600×315 e recortam em 1,91:1 (retrato vira uma faixa do meio).
   */
  cover: {
    /** Slides percorridos na busca em largura a partir de `project.start`. */
    maxSlides: 40,
    /** Imagens decodificadas no máximo (cada uma ~10–40 ms). */
    maxDecodes: 24,
    minWidth: 600,
    minHeight: 315,
    /** Largura/altura mínima (horizontal). */
    minAspect: 1.2,
    minEntropy: 5,
    minStdev: 20,
    /** JPEG publicado (proporção 1,91:1; imagem menor não é ampliada). */
    width: 1200,
    height: 630,
    /** Qualidades tentadas, em ordem, até caber em `maxBytes` (o WhatsApp ignora imagens grandes). */
    quality: [82, 72, 62] as readonly number[],
    maxBytes: 300_000,
  },
  /**
   * O que do rastro de importação vai para o site PUBLICADO (`true` = publica). O player, o render
   * e o runtime não leem `origin`; o projeto em `local/projects` continua completo (editor,
   * fidelidade). Medido no SUB (2.473 slides): seções minificadas 16,95 MB → 14,25 MB sem o
   * `origin` dos objetos (−16 %; o `origin.raw` dos slides é ~0,4 MB). Nomes de shape e macros do
   * original também deixam de ser publicados. `assetOrigin`: `assets[*].origin` (arquivo/parte de
   * onde a mídia saiu) e `originalName` do `project.json` — o validador exige os campos, então o
   * publicado leva `[]` e `''` (SUB: project.json 276 KB → 189 KB, ~31 % da 1ª carga do JSON).
   * `catalogOrigin` (W16): a `origin` das FAIXAS, TABELAS e VARIÁVEIS (`Data/Musicas/<faixa>`, `Data/<arquivo>.lab`,
   * `Label1.Caption` — de onde o importador tirou cada uma); campo opcional no formato, o player não lê (SUB: 46
   * faixas, 4 tabelas e 7 variáveis; Salve e JANTAR não têm).
   */
  publish: { objectOrigin: false, slideOriginRaw: false, assetOrigin: false, catalogOrigin: false },
} as const;

/** Erro de USO da linha de comando (código de saída 2). */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}

/** Erro com lista de problemas (código de saída 1); `issues` já vêm formatados em pt-BR. */
export class CliError extends Error {
  override readonly name = 'CliError';
  readonly issues: readonly string[];
  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.issues = issues;
  }
}

/**
 * Constantes da publicação no build (F7_DESENHO §2, §10). Os nomes de arquivo e a disposição do cache são CONTRATO com
 * o `@vnbobo/deploy` (`PUBLISH_FILE_NAME`, `RETAINED_FILE`, `CACHE_SECTIONS_DIR`, `CACHE_PUBLISHED_DIR`,
 * `publishedCopyRelPath` — `cli/test/build-f7.test.ts` confere que são os mesmos) e com o player (R1 lê o
 * `retained.json`).
 */
export const PUBLISH_CONFIG = {
  /** Arquivo de publicação na pasta do PROJETO (fora do formato, nunca publicado, nunca com segredo). */
  file: 'publish.json',
  /** O `publish.json` é pequeno (nomes de conta e endereços): maior que isto não é lido. */
  fileMaxBytes: 256 * 1024,
  /** Pedaços da versão PUBLICADA anterior mantidos no site (relativo a `game/`): `{ "files": [...] }`. */
  retainedFile: 'retained.json',
  /** No `cacheDir` do build: `sections/<projeto>/<caminho do pedaço>` (por conteúdo). */
  sectionCacheDir: 'sections',
  /** No `cacheDir` do build: `published/<projeto>/<alvo>.build.json` (gravado pelo `@vnbobo/deploy` no "No ar ✓"). */
  publishedCacheDir: 'published',
  /** Hex do sha256 do conteúdo publicado no nome do pedaço (`<seção>.<n>.<hash8>.json`). */
  chunkHashChars: 8,
  /**
   * Poda do cache de pedaços: sai o que nem o build atual nem uma cópia publicada cita E tem mais de 1 dia (um build
   * que ainda vai ser publicado — o `plan` de agora com o `commit` daqui a pouco — não perde os pedaços para um
   * "Testar no navegador" no meio).
   */
  sectionCacheGraceMs: 24 * 60 * 60 * 1000,
  /** "Esconder dos buscadores": `<meta name="robots">` e o cabeçalho `X-Robots-Tag`. */
  robotsMeta: 'noindex,nofollow',
  robotsHeader: 'noindex, nofollow',
  /**
   * A origem do SLIDE (`origin`: nome do arquivo ORIGINAL, posição, `sldId`, layout e seção do PowerPoint) nos pedaços
   * publicados. `false` (F7 B1): o nome do `.pptm` de cada slide ia para a internet em TODO pedaço (medido nos 3 sites
   * de `local/dist`, 18/10) — o player, o render e o runtime não leem; o verificador e a fidelidade leem o projeto.
   */
  slideOrigin: false,
  /**
   * As ANOTAÇÕES do slide (`Slide.notes`, a aba Anotações do editor — as "anotações do apresentador" do PowerPoint) nos
   * pedaços publicados. `false` (W18, avancado-01): são do AUTOR — no PowerPoint não aparecem na apresentação — e iam
   * em texto aberto para o site (qualquer um com o link baixava o pedaço e lia). O player, o render e o runtime não
   * leem; o projeto em `local/projects` continua com elas. Os 3 jogos importados têm 0 anotações: só o que o autor
   * escreve no editor saía.
   */
  slideNotes: false,
  /**
   * `alt` que é só o NOME de um arquivo de mídia (o PowerPoint grava o nome da imagem inserida como descrição): não vai
   * para o site publicado (F7 L1 4 — 1.087 nos 3 sites de 18/10; gancho G14, aplicado na W13 onda 2). O player desenha
   * igual: o `alt` só vira `aria-label`.
   */
  altFileName:
    /\.(?:png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp|ico|mp3|wav|m4a|aac|ogg|wma|mid|mp4|m4v|wmv|avi|mov|webm)$/i,
} as const;

/** De onde veio o endereço público do Open Graph. */
export type SiteUrlSource = 'option' | 'env' | 'publish.json' | 'cname';

// ---------------------------------------------------------------------------
// Dados publicados
// ---------------------------------------------------------------------------

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * Replacer do JSON publicado: tira o rastro de importação dos OBJETOS (`origin`: nome original,
 * macro, `lost`, `raw`, `rasterCandidate`) e o XML original dos SLIDES (`origin.raw`). O player,
 * o render e o runtime não leem `origin`; o projeto em `local/projects` continua completo.
 * F7 B1: a origem do SLIDE inteira também sai (`PUBLISH_CONFIG.slideOrigin`) — ela levava o nome do
 * arquivo ORIGINAL (`origin.file`) para todo pedaço publicado.
 * W18 (avancado-01): as ANOTAÇÕES do slide (`notes`, a aba Anotações) também saem (`PUBLISH_CONFIG.slideNotes`) — são
 * do autor e iam em texto aberto para o site. Como no `origin` do slide, o teste é o do SLIDE (`id` + `objects`): um
 * campo `notes` de outro lugar (o `params` livre de um módulo, por exemplo) fica.
 */
export function publishReplacer(this: unknown, key: string, value: unknown): unknown {
  if (
    key === 'notes' &&
    !PUBLISH_CONFIG.slideNotes &&
    isRecord(this) &&
    typeof this['id'] === 'string' &&
    Array.isArray(this['objects'])
  )
    return undefined;
  if (key === 'origin' && isRecord(this) && typeof this['id'] === 'string' && 'x' in this && 'kind' in this)
    return CLI_CONFIG.publish.objectOrigin ? value : undefined;
  if (
    key === 'origin' &&
    !PUBLISH_CONFIG.slideOrigin &&
    isRecord(this) &&
    typeof this['id'] === 'string' &&
    Array.isArray(this['objects']) &&
    isRecord(value) &&
    'sldId' in value
  )
    return undefined;
  if (key === 'raw' && isRecord(this) && 'sldId' in this) return CLI_CONFIG.publish.slideOriginRaw ? value : undefined;
  // F7 L1 4 (G14, W13 onda 2): `alt` que é só nome de arquivo de mídia levaria o nome do arquivo do jogo para a internet
  if (
    key === 'alt' &&
    typeof value === 'string' &&
    isRecord(this) &&
    'kind' in this &&
    PUBLISH_CONFIG.altFileName.test(value.trim())
  )
    return undefined;
  return value;
}

/**
 * `project.json` publicado: igual ao do projeto, SEM `import` (F7 B1: os nomes dos arquivos originais e o perfil não
 * vão para a internet — campo opcional no formato; o player não lê) e (com `CLI_CONFIG.publish.assetOrigin` false)
 * sem a origem dos assets — `origin: []` e `originalName: ''`, porque o validador (e o `assertValidProject` do player)
 * exige os campos. W15 (G13): sem `AssetEntry.derivedFrom` (de que imagem uma derivada saiu — só o editor usa; o build
 * IGNORA o campo, FORMATO §6.3). W16 (com `CLI_CONFIG.publish.catalogOrigin` false): sem a `origin` das faixas, tabelas
 * e variáveis (de que arquivo/rótulo do original cada uma saiu — opcional no formato; o player não lê).
 */
export function publishedProject(project: Project): Project {
  const p = structuredClone(project);
  delete p.import;
  for (const a of Object.values(p.assets)) delete a.derivedFrom;
  if (!CLI_CONFIG.publish.assetOrigin)
    for (const a of Object.values(p.assets)) {
      a.origin = [];
      a.originalName = '';
    }
  if (!CLI_CONFIG.publish.catalogOrigin) {
    for (const t of p.tracks) delete t.origin;
    for (const t of p.tables) delete t.origin;
    for (const v of p.variables) delete v.origin;
  }
  // F5: os objetos dos LAYOUTS de jogo moram no `project.json` (não passam pelo `publishReplacer` dos
  // pedaços) — sem o rastro de importação, como os objetos dos slides
  if (!CLI_CONFIG.publish.objectOrigin)
    for (const l of p.layouts ?? [])
      forEachObject(l.objects ?? [], (o) => {
        delete o.origin;
      });
  // F7 L1 4 (G14, W13 onda 2): o mesmo do `publishReplacer` para o `alt` que é nome de arquivo de mídia
  for (const l of p.layouts ?? [])
    forEachObject(l.objects ?? [], (o) => {
      if (o.alt !== undefined && PUBLISH_CONFIG.altFileName.test(o.alt.trim())) delete o.alt;
    });
  return p;
}

export interface Chunk {
  /** Nome PUBLICADO, com o hash do conteúdo (`chapters/<cap>/<seção>.<n>.<hash8>.json`), relativo a `game/`. */
  file: string;
  doc: SectionFile;
  /** O JSON publicado (minificado, `publishReplacer`) — exatamente os bytes do arquivo. */
  text: string;
}

/**
 * Nome do pedaço `k` de uma seção SEM hash (relativo a `game/`): o da prévia ao vivo (`server-preview.ts`, manifesto
 * sintetizado a cada mudança). O build publica `hashedChunkFileName`.
 */
export const chunkFileName = (chapter: string, section: string, k: number): string =>
  `chapters/${chapter}/${section}.${k}.json`;

/** F7: nome PUBLICADO do pedaço — `chapters/<cap>/<seção>.<n>.<hash8>.json` (FORMATO §12, emenda da F7). */
export const hashedChunkFileName = (chapter: string, section: string, k: number, hash8: string): string =>
  `chapters/${chapter}/${section}.${k}.${hash8}.json`;

/** Pedaço com hash no nome (relativo a `game/`; `..` é recusado à parte por `safeRel`); o grupo 1 é o `hash8`. */
export const HASHED_CHUNK_RE = /^chapters\/[^/\\:]+\/[^/\\:]+\.\d+\.([0-9a-f]{8})\.json$/;

/** `hash8` do conteúdo publicado de um pedaço (8 hex do sha256). */
export const chunkHash = (text: string | Uint8Array, sha256: (d: string | Uint8Array) => string = sha256Hex): string =>
  sha256(text).slice(0, PUBLISH_CONFIG.chunkHashChars);

/** Slides do arquivo da seção na ordem de `Section.slides` (a fonte da verdade da ordem). */
export function orderedSectionSlides(slideIds: readonly string[], file: SectionFile, key: string): Slide[] {
  const byId = new Map(file.slides.map((s) => [s.id, s]));
  return slideIds.map((id) => {
    const s = byId.get(id);
    if (!s) throw new CliError(`Seção ${key}: slide ${id} listado no project.json e ausente do arquivo`);
    return s;
  });
}

/** Quantos pedaços uma seção com `n` slides tem (seção vazia = 1 pedaço vazio). */
export const chunkCount = (n: number, chunkSlides: number = CLI_CONFIG.chunkSlides): number =>
  Math.max(1, Math.ceil(n / chunkSlides));

/**
 * Seções em pedaços de `chunkSlides` slides, na ordem de `Section.slides` (a fonte da verdade):
 * o pedaço k tem as posições [k·n, (k+1)·n) — exatamente o `sectionChunkIndex` do formato.
 * Seção vazia = um pedaço vazio (o manifesto exige ≥ 1 arquivo). F7: o nome leva o hash do JSON
 * PUBLICADO (`text`, com o `publishReplacer`) — mesmo conteúdo, mesmo nome.
 */
export function chunkSections(
  project: Project,
  sections: readonly SectionFile[],
  chunkSlides: number = CLI_CONFIG.chunkSlides,
  sha256: (d: string | Uint8Array) => string = sha256Hex,
): { chunks: Chunk[]; sections: Record<string, string[]> } {
  const byKey = new Map(sections.map((s) => [`${s.chapter}/${s.section}`, s]));
  const chunks: Chunk[] = [];
  const out: Record<string, string[]> = {};
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const key = `${ch.id}/${sec.id}`;
      const file = byKey.get(key);
      if (!file) throw new CliError(`Seção ${key} sem arquivo carregado`);
      const ordered = orderedSectionSlides(sec.slides, file, key);
      const n = chunkCount(ordered.length, chunkSlides);
      const files: string[] = [];
      for (let k = 0; k < n; k++) {
        const doc: SectionFile = {
          format: file.format,
          chapter: ch.id,
          section: sec.id,
          slides: ordered.slice(k * chunkSlides, (k + 1) * chunkSlides),
        };
        const text = JSON.stringify(doc, publishReplacer);
        const path = hashedChunkFileName(ch.id, sec.id, k, chunkHash(text, sha256));
        files.push(path);
        chunks.push({ file: path, doc, text });
      }
      out[key] = files;
    }
  return { chunks, sections: out };
}

/** Caminho relativo publicado seguro (sem `..`, sem absoluto, com `/`). */
export function safeRel(p: string, what: string): string {
  const norm = p.split('\\').join('/');
  if (!norm || norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || norm.split('/').includes('..'))
    throw new CliError(`${what}: caminho inválido "${p}"`);
  return norm;
}

// ---------------------------------------------------------------------------
// index.html, manifesto do PWA, service worker
// ---------------------------------------------------------------------------

const escAttr = (s: string): string =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * Descrição do jogo: `Project.description` (do autor) ou gerada do título e dos capítulos. Capítulo com `unlockWhen`
 * (bloqueado no começo) fica de fora — o título dele seria spoiler no <head> do site (pedido 4 da F8.09).
 */
export function gameDescription(project: Project): string {
  const own = project.description?.trim();
  if (own) return own.length > CLI_CONFIG.descriptionMax ? `${own.slice(0, CLI_CONFIG.descriptionMax - 1)}…` : own;
  const chapters = project.chapters.filter((c) => c.kind !== 'launcher' && c.unlockWhen === undefined);
  const list = chapters.map((c) => c.title).join(', ');
  const text =
    chapters.length > 1
      ? `${project.title}: ${chapters.length} capítulos (${list}). Jogue no navegador, no celular ou no PC.`
      : `${project.title}. Jogue no navegador, no celular ou no PC.`;
  return text.length > CLI_CONFIG.descriptionMax ? `${text.slice(0, CLI_CONFIG.descriptionMax - 1)}…` : text;
}

/**
 * Metadados do `<head>`. `cover` = capa publicada (`cover.ts`: a primeira imagem COM CONTEÚDO na
 * ordem em que o jogador vê os slides, em JPEG 1200×630), relativa a `game/`; sem ela, sem `og:image`.
 * F7: `hideFromSearch` põe `<meta name="robots" content="noindex,nofollow">` (no GitHub Pages é a única
 * forma: o `_headers` não vale lá).
 */
export function headTags(
  project: Project,
  cover: BuiltFile | undefined,
  siteUrl: string | undefined,
  opts: { hideFromSearch?: boolean } = {},
): string {
  const title = escAttr(project.title);
  const desc = escAttr(gameDescription(project));
  const base = siteUrl ? (siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`) : undefined;
  const tags = [
    ...(opts.hideFromSearch ? [`<meta name="robots" content="${PUBLISH_CONFIG.robotsMeta}" />`] : []),
    `<meta name="description" content="${desc}" />`,
    `<meta name="application-name" content="${title}" />`,
    `<meta name="apple-mobile-web-app-title" content="${title}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:locale" content="${escAttr((project.locale ?? 'pt-BR').replace('-', '_'))}" />`,
  ];
  if (base) tags.push(`<meta property="og:url" content="${escAttr(base)}" />`);
  if (cover) {
    const url = `${base ?? './'}game/${cover.file}`;
    tags.push(
      `<meta property="og:image" content="${escAttr(url)}" />`,
      `<meta property="og:image:type" content="${escAttr(cover.mime)}" />`,
      ...(cover.w && cover.h
        ? [
            `<meta property="og:image:width" content="${cover.w}" />`,
            `<meta property="og:image:height" content="${cover.h}" />`,
          ]
        : []),
      `<meta property="og:image:alt" content="${title}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
    );
  } else tags.push(`<meta name="twitter:card" content="summary" />`);
  return tags.join('\n    ');
}

/**
 * Injeta título/descrição/Open Graph no `index.html` do player. W18 (MAL-01): toda troca pelo `replaceLiteral` — o
 * título/descrição/idioma do autor com `$'`, `` $` ``, `$&` ou `$$` entra como está (antes o `String.replace`
 * interpretava: `$'` publicava um `<title>` com o resto do documento e o site nunca carregava).
 */
export function injectHead(html: string, project: Project, head: string, notes: string[]): string {
  let out = html;
  const title = `<title>${escAttr(project.title)}</title>`;
  out = /<title>[\s\S]*?<\/title>/.test(out)
    ? replaceLiteral(out, /<title>[\s\S]*?<\/title>/, title)
    : replaceLiteral(out, '</head>', `${title}</head>`);
  // W19 (rename): o marcador de um player montado ANTES do rename (`<!--novelo:head-->`) também vale
  if (/<!--(?:vnbobo|novelo):head[\s\S]*?-->/.test(out))
    out = replaceLiteral(out, /<!--(?:vnbobo|novelo):head[\s\S]*?-->/, head);
  else {
    notes.push('index.html do player sem o marcador <!--vnbobo:head-->: metadados inseridos antes de </head>');
    out = replaceLiteral(out, '</head>', `    ${head}\n  </head>`);
  }
  out = replaceLiteral(out, /<html lang="[^"]*"/, `<html lang="${escAttr(project.locale ?? 'pt-BR')}"`);
  return out;
}

/**
 * Nome curto do ícone do Android (≤ `shortNameMax`): o título inteiro se couber; senão as palavras
 * iniciais que cabem, sem terminar em palavra de 1–2 letras ("Salve a Pátria" → "Salve"); uma
 * primeira palavra longa demais é cortada.
 */
export function shortName(title: string): string {
  const max = CLI_CONFIG.shortNameMax;
  const t = title.trim();
  if (t.length <= max) return t;
  const words = t.split(/\s+/);
  const kept: string[] = [];
  for (const w of words) {
    if ([...kept, w].join(' ').length > max) break;
    kept.push(w);
  }
  while (kept.length > 1 && (kept.at(-1) ?? '').length <= 2) kept.pop();
  return kept.length ? kept.join(' ') : t.slice(0, max);
}

/** `manifest.webmanifest` com o nome do jogo (nome curto ≤ 12 para o ícone do Android). */
export function rewriteWebManifest(json: string, project: Project): string {
  const m = JSON.parse(json) as Record<string, unknown>;
  m['name'] = project.title;
  m['short_name'] = shortName(project.title);
  m['description'] = gameDescription(project);
  m['lang'] = project.locale ?? 'pt-BR';
  m['orientation'] = project.player.orientation;
  return JSON.stringify(m);
}

/**
 * Atualiza a revisão do precache do Workbox para os arquivos reescritos (`index.html`,
 * `manifest.webmanifest`): sem isso, o service worker de um jogo republicado com outro título
 * continuaria servindo a versão velha. Devolve o texto novo e quantas entradas mudaram.
 */
export function updateSwRevisions(sw: string, files: Record<string, string>): { text: string; updated: number } {
  let updated = 0;
  let text = sw;
  for (const [url, revision] of Object.entries(files)) {
    const re = new RegExp(
      `(\\{\\s*"?url"?\\s*:\\s*"${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*,\\s*"?revision"?\\s*:\\s*")([0-9a-f]+)(")`,
      'g',
    );
    text = text.replace(re, (_m, a: string, _old: string, c: string) => {
      updated++;
      return `${a}${revision}${c}`;
    });
  }
  return { text, updated };
}

// ---------------------------------------------------------------------------
// Kit de publicação
// ---------------------------------------------------------------------------

const DEPLOY_YML = `# Publica no GitHub Pages o site estático gerado pelo "vnbobo build".
#
# Como usar (um jogo por repositório — o caso padrão):
#   1. Crie um repositório (privado, se preferir — Pages em repositório privado exige plano pago;
#      senão use Vercel/Cloudflare, ver PUBLICAR.md) e envie o CONTEÚDO desta pasta para a branch
#      main: este arquivo fica em .github/workflows/ na RAIZ do repositório, como o GitHub exige.
#   2. No GitHub: Settings → Pages → Build and deployment → Source: "GitHub Actions".
#   3. Cada push na main publica de novo. O endereço fica https://<usuário>.github.io/<repositório>/.
#
# Vários jogos num repositório só: o GitHub SÓ roda fluxos de .github/workflows/ na raiz do
# repositório (o .github/ de dentro da pasta de cada jogo é ignorado). Copie este arquivo para a
# raiz e escolha SITE_DIR:
#   - SITE_DIR: .        com uma pasta por jogo (subteste/, salve/…): cada jogo fica em
#                        https://<usuário>.github.io/<repositório>/<jogo>/;
#   - SITE_DIR: <jogo>   publica SÓ aquele jogo, em https://<usuário>.github.io/<repositório>/.
#
# Subpasta / "base path": o site só usa caminhos RELATIVOS (o player é gerado com base './'), então
# funciona igual na raiz e em qualquer subpasta. Nada precisa ser reescrito.
# Prévia de link (WhatsApp/Discord): gere o site com VNBOBO_SITE_URL=<endereço final> (PUBLICAR.md).
name: Publicar no GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

env:
  # Pasta publicada, relativa à raiz do repositório ('.' = o repositório inteiro; ver acima).
  SITE_DIR: .

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: \${{ env.SITE_DIR }}
      - id: deployment
        uses: actions/deploy-pages@v4
`;

/** Opções do kit de publicação que dependem do projeto (F7). */
export interface DeployKitOptions {
  /** "Esconder dos buscadores": `X-Robots-Tag: noindex, nofollow` em todo o site (padrão LIGADO). */
  hideFromSearch?: boolean;
}

/**
 * Arquivos de nome FIXO em `game/` que mudam a cada build (F7): sempre revalidar. Os pedaços (`game/chapters/*`) têm o
 * hash do conteúdo no nome desde a F7 e são imutáveis.
 */
const KIT_NO_CACHE_GAME = ['build.json', 'project.json', PUBLISH_CONFIG.retainedFile] as const;

function vercelJson(opts: DeployKitOptions = {}): string {
  const h = (source: string, value: string): unknown => ({ source, headers: [{ key: 'Cache-Control', value }] });
  return `${JSON.stringify(
    {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      headers: [
        ...(opts.hideFromSearch === false
          ? []
          : [{ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: PUBLISH_CONFIG.robotsHeader }] }]),
        h('/assets/(.*)', CLI_CONFIG.immutableCache),
        h('/game/media/(.*)', CLI_CONFIG.immutableCache),
        h('/game/chapters/(.*)', CLI_CONFIG.immutableCache),
        // só os arquivos de fonte: o `fonts.css` (nome fixo, muda com o conjunto de fontes) revalida
        h('/game/fonts/(.*\\.woff2)', CLI_CONFIG.fontsCache),
        h('/game/fonts/fonts.css', CLI_CONFIG.fontsCssCache),
        ...KIT_NO_CACHE_GAME.map((f) => h(`/game/${f}`, 'no-cache')),
        h('/sw.js', 'no-cache'),
      ],
    },
    null,
    2,
  )}\n`;
}

function headersFile(opts: DeployKitOptions = {}): string {
  return [
    '# Cabeçalhos de cache (Cloudflare Pages / Workers / Netlify). Nomes com hash são imutáveis (inclusive os',
    '# pedaços das seções, game/chapters/); fonts.css, build.json, project.json e retained.json (nome fixo)',
    '# sempre revalidam.',
    ...(opts.hideFromSearch === false
      ? []
      : [
          '# "Esconder dos buscadores" (publish.json): o site não aparece no Google; quem tem o link joga igual.',
          '/*',
          `  X-Robots-Tag: ${PUBLISH_CONFIG.robotsHeader}`,
        ]),
    '/assets/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/media/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/chapters/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/fonts/*.woff2',
    `  Cache-Control: ${CLI_CONFIG.fontsCache}`,
    '/game/fonts/fonts.css',
    `  Cache-Control: ${CLI_CONFIG.fontsCssCache}`,
    ...KIT_NO_CACHE_GAME.flatMap((f) => [`/game/${f}`, '  Cache-Control: no-cache']),
    '/sw.js',
    '  Cache-Control: no-cache',
    '',
  ].join('\n');
}

export function publishGuide(
  project: Project,
  folder: string,
  siteUrl: string | undefined,
  opts: { siteUrlFrom?: SiteUrlSource; hideFromSearch?: boolean } = {},
): string {
  const urlState = siteUrl
    ? `Este build usou \`${siteUrl}\` como endereço final (prévia de link com imagem)${
        opts.siteUrlFrom === 'publish.json'
          ? ' — o endereço LEMBRADO no `publish.json` do projeto (o Publicar do editor grava)'
          : ''
      }.`
    : 'Este build NÃO tinha o endereço final: a prévia de link sai sem imagem (ver abaixo).';
  const searchState =
    opts.hideFromSearch === false
      ? 'Este build NÃO está escondido dos buscadores (`"hideFromSearch": false` no `publish.json`): o site pode aparecer no Google.'
      : 'Este build está **escondido dos buscadores** (padrão): `<meta name="robots" content="noindex,nofollow">` no `index.html` e `X-Robots-Tag` no `_headers`/`vercel.json` (no GitHub Pages só a meta vale). Quem tem o link joga igual. Para mostrar no Google: `"hideFromSearch": false` no `publish.json` do projeto (ou desligue "Esconder dos buscadores" no Publicar do editor).';
  return `# Publicar "${project.title}"

Esta pasta é um **site estático completo** gerado pelo VNbobo (player + \`game/\`). Ela
funciona em qualquer hospedagem de arquivos estáticos, na raiz ou numa subpasta (todos os caminhos
são relativos). PWA, tela cheia e "Adicionar à tela inicial" exigem **HTTPS** (todas as opções
abaixo dão HTTPS de graça).

## Sem programar (pelo editor do VNbobo)

Não precisa de terminal nem de Git:

1. No editor, **Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel**. Na 1ª vez o VNbobo pede a conta
   (Contas de publicação) e mostra um resumo; o envio só acontece quando você clica em **Publicar agora**.
2. O VNbobo lembra o endereço do site: a prévia do link no WhatsApp/Discord já sai **com imagem**, e
   publicar de novo envia só o que mudou.
3. Sem conta em nenhuma dessas: arraste ESTA PASTA (descompactada) para o Netlify ("Deploy manually") ou para o
   Cloudflare Pages ("Upload assets"). Para o itch.io, use **Jogo › Publicar ▾ › Pacote para o itch.io**.
4. Abra o link no celular e jogue um pouco antes de mandar para os outros.

O arquivo \`LICENSES.txt\` (licenças do player do VNbobo e dos componentes dele) vai junto com o site — deixe-o lá.

O resto deste arquivo é para quem publica pelo **terminal** (Git, npm).

## Pelo terminal: conferir antes

Antes de publicar, confira localmente: \`npm run vnbobo -- preview ${folder}\` (prévia) ou sirva
esta pasta com qualquer servidor estático (ex. \`py -m http.server -d <esta pasta> --bind 127.0.0.1\`)
e abra no Edge/Chrome. O \`--bind 127.0.0.1\` deixa o site só NESTE computador: sem ele, o Python abre
a pasta para a rede local inteira (e o Firewall do Windows pergunta).

## Prévia de link (WhatsApp, Discord, Facebook)

Esses apps só mostram a imagem da prévia com o endereço COMPLETO (\`og:image\` absoluto, \`og:url\`).
Gere o site com o endereço final, terminado em \`/\`:

- em qualquer terminal: \`npm run vnbobo -- build ${folder} --site-url https://<usuário>.github.io/<repositório>/\`
- ou pela variável \`VNBOBO_SITE_URL\` — PowerShell: \`$env:VNBOBO_SITE_URL = "https://<usuário>.github.io/<repositório>/"; npm run vnbobo -- build ${folder}\`
- bash: \`VNBOBO_SITE_URL=https://<usuário>.github.io/<repositório>/ npm run vnbobo -- build ${folder}\`
- ou LEMBRADO no \`publish.json\` da pasta do projeto (o Publicar do editor grava; o build usa o \`siteUrl\` do alvo
  \`default\`): \`{ "version": 1, "default": "gh", "targets": [{ "id": "gh", …, "siteUrl": "https://<usuário>.github.io/<repositório>/" }] }\`

Vercel: \`https://<projeto>.vercel.app/\`; Cloudflare Pages: \`https://<projeto>.pages.dev/\`; domínio
próprio: \`https://<domínio>/\` (com um arquivo \`CNAME\` nesta pasta o build já usa o domínio dele).
Jogo numa subpasta do repositório: inclua a subpasta (\`…/<repositório>/<jogo>/\`). ${urlState}

## Buscadores (Google)

${searchState}

## GitHub Pages pelo Git (o padrão)

1. Envie o **conteúdo** desta pasta para um repositório (branch \`main\`): o fluxo
   \`.github/workflows/deploy.yml\` (já incluído) fica na raiz do repositório, como o GitHub exige.
2. Settings → Pages → Source: **GitHub Actions**. Cada push publica de novo. Se o 1º push foi
   ANTES deste passo, o fluxo "Publicar no GitHub Pages" falhou: em Actions, abra-o › **Run workflow**.
3. Endereço: \`https://<usuário>.github.io/<repositório>/\`. Domínio próprio: arquivo \`CNAME\`
   nesta pasta (o build não o apaga).

**Vários jogos num repositório:** o GitHub só roda fluxos de \`.github/workflows/\` na RAIZ do
repositório — o \`.github/\` dentro da pasta de cada jogo é ignorado. Copie o \`deploy.yml\` para a
raiz e escolha \`SITE_DIR\` nele: \`.\` com uma pasta por jogo (\`subteste/\`, \`salve/\`…) publica
todos, cada um em \`https://<usuário>.github.io/<repositório>/<jogo>/\`; \`SITE_DIR: <jogo>\`
publica só aquele jogo, em \`https://<usuário>.github.io/<repositório>/\`.

Limites do GitHub Pages: site até 1 GB; arquivo até 100 MB. Pages em repositório **privado** exige
plano pago — para repositório privado grátis, use Vercel ou Cloudflare Pages e DESLIGUE o fluxo do
Pages, que falharia a cada push: Actions › "Publicar no GitHub Pages" › … › **Disable workflow**.

## Vercel (site estático genérico, repositório privado ok)

- Pela linha de comando: \`npx vercel deploy <esta pasta> --prod\` (primeira vez: escolha "Other"
  como framework; **sem** comando de build; diretório de saída = a própria pasta).
- Pelo site: importe o repositório, Framework Preset **Other**, Build Command vazio, Output
  Directory = pasta do site (\`.\` se o repositório for só esta pasta).
- \`vercel.json\` (incluído) só define cabeçalhos: cache (arquivos com hash no nome são imutáveis) e,
  escondido dos buscadores, o \`X-Robots-Tag\`.

## Cloudflare Pages / Netlify

- Cloudflare Pages: "Upload assets" (arraste esta pasta) ou conecte o repositório sem comando de
  build, com o diretório de saída = esta pasta. Netlify: "Deploy manually" (arraste a pasta).
- \`_headers\` (incluído) define o mesmo cache (e o \`X-Robots-Tag\`).

## Atualizar

Rode \`vnbobo build\` de novo na MESMA pasta: o site novo é montado à parte e só substitui o velho
no fim (um build que falha não estraga o publicado); \`.git\`, \`CNAME\`, \`.vercel\` e o kit de
publicação ficam.

**Republicar sem misturar versões.** Imagens, áudio, vídeo, a capa, o código do player e os pedaços
das seções (\`game/chapters/<capítulo>/<seção>.<n>.<hash>.json\`) têm o conteúdo no nome: versões
diferentes nunca se confundem. Só \`index.html\`, \`game/project.json\`, \`game/build.json\` e
\`game/retained.json\` têm nome FIXO. Quem estiver com o jogo ABERTO durante a troca continua com o
\`build.json\` velho na memória e pede os pedaços VELHOS pelo nome: o build mantém nesta pasta os
pedaços da última versão PUBLICADA pelo VNbobo (lista em \`game/retained.json\`), então eles continuam
no ar; sem esse registro (outro PC, 1ª publicação), o player relê a versão nova e segue no mesmo slide.
O GitHub Pages ainda deixa o navegador guardar cada arquivo por até 10 minutos (esse cabeçalho não pode
ser mudado). Se alguém estranhar algo logo depois de republicar, peça para **recarregar a página** (o
save continua valendo: os slides têm ID estável e o que foi apagado é redirecionado ao carregar).
`;
}

/**
 * Conteúdo do kit de publicação (sem o `PUBLICAR.md`, que é regerado sempre). F7: `hideFromSearch` (padrão LIGADO)
 * põe o `X-Robots-Tag` no `_headers` e no `vercel.json`.
 */
export function deployKitFiles(opts: DeployKitOptions = {}): Record<string, string> {
  return {
    '.nojekyll': '',
    '.github/workflows/deploy.yml': DEPLOY_YML,
    'vercel.json': vercelJson(opts),
    _headers: headersFile(opts),
  };
}
