/**
 * Lê `local/` (PRIVADO, só leitura) e monta a entrada do dicionário (F7_DESENHO §16). Nada daqui é gravado fora de
 * `local/` — os relatórios só levam contagens, caminhos e IDs.
 *
 * Fontes:
 * - `local/games.json`: nomes de arquivo dos originais (basename/radical) e a pasta `Data/` (listada, só leitura);
 * - `local/projects/<jogo>/`: textos dos slides (parágrafos), falantes (texto com papel `speaker`), personagens,
 *   textos alternativos, títulos, nomes originais de mídia, `data/*.json`, `patches/*.json`, AssetIds e sha256 dos
 *   assets, identificadores do VBA (`import/vba/**`);
 * - perfis dos jogos: `local/profiles/*.json` (depois da mudança) ou, enquanto ela não for aplicada, os embutidos em
 *   `packages/importer/src/profiles/{subteste,salve}.json`;
 * - `local/privacy/terms.json` (termos extras: ex. o PowerPoint de artes) e `local/art-sources.json` (A1);
 * - mídia dos sites (`local/dist/<jogo>/game/**`, sem as fontes livres) e, com `deep`, os renders;
 * - F8.12: as FONTES EXTRAS da lista privada `local/privacy/fontes-extras.json` (projetos que moram FORA do
 *   repositório — `extra-sources.ts`). Sem a lista, nada muda.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { VBA_KEYWORDS } from './common-words.ts';
import { BINARY_EXTENSIONS, GAME_PROFILE_IDS, PRIVACY_PATHS } from './config.ts';
import {
  createDictionary,
  profileValuesOf,
  type Dictionary,
  type DictionaryInput,
  type ProfileValue,
  type RawTerm,
} from './dictionary.ts';
import { collectExtraSources, countExtraEntries, type ExtraSourcesInfo } from './extra-sources.ts';
import { HashCache, sha256Hex } from './hashes.ts';

export interface LocalDictionaryOptions {
  /** Raiz do repositório (onde está `local/`). */
  root: string;
  /** Inclui os renders do PowerPoint (1,5 GB na 1ª vez; depois vem do cache). */
  deep?: boolean;
  /**
   * F8.12 — fontes extras: `false` deixa a lista de fora (a comparação "antes × depois" do `cli.ts
   * --sem-fontes-extras`); padrão: a lista de `local/privacy/fontes-extras.json`, se existir.
   */
  extraSources?: boolean;
  /** Outra lista de fontes extras (em `local/` ou fora do repositório). */
  extraList?: string;
  /** SÓ para o terminal (`fontes-extras --reveal`): os nomes das fontes extras que ficaram de fora (palavra comum). */
  extraOnGenericName?: (fonte: string, nome: string) => void;
  log?: (message: string) => void;
}

/** O que foi lido (contagens — sem conteúdo). */
export interface LocalSources {
  catalog: boolean;
  games: string[];
  projects: string[];
  /** De onde vieram os perfis dos jogos: `local/profiles` ou os embutidos (antes da mudança). */
  profilesFrom: 'local' | 'embutidos' | 'nenhum';
  profiles: string[];
  dataFiles: number;
  vbaFiles: number;
  assetFiles: number;
  siteMediaFiles: number;
  renderFiles: number;
  terms: boolean;
  artSources: boolean;
  /** F8.12: fontes extras (só o rótulo do autor, o tipo e contagens). Ausente = não consultadas. */
  extra?: ExtraSourcesInfo;
  ms: number;
}

const GENERIC_MEDIA_NAME = /^(image|media|audio|video|oleobj|ole|picture|imagem)\d*\.[a-z0-9]+$/i;
/** Chaves de perfil que não carregam nome de jogo (vocabulário do formato ou notas dos agentes). */
const PROFILE_SKIP_KEYS = new Set([
  'format',
  'id',
  'category',
  'do',
  'note',
  'description',
  'source',
  'role',
  'type',
  'scope',
  'geometry',
  'font',
  'reason',
  'mode',
  'op',
  'trigger',
  'chapters',
  'chapter',
  'kind',
  'valueType',
  'origin',
  'slideKind',
  'module',
]);

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else if (e.isFile()) out.push(p);
  }
  return out;
}

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));

/** Sal privado dos IDs (criado na 1ª rodada; fica em `local/.cache/privacy/salt`). */
export function loadSalt(root: string): string {
  const file = resolve(root, PRIVACY_PATHS.salt);
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const salt = randomBytes(32).toString('hex');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, salt);
  return salt;
}

/** Tokens de identificador de um texto que pode ser regex (`^PortaAzul(\d+)?$` → PortaAzul). */
export function identifierTokens(s: string): string[] {
  const cleaned = s
    .replace(/\\[pPu]\{[^}]*\}/g, ' ')
    .replace(/\\./g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\{\d+(,\d*)?\}/g, ' ')
    .replace(/\$(slide|text|num)\(/g, '(');
  return cleaned.match(/[A-Za-zÀ-ÿ][A-Za-z0-9À-ÿ_]*/g) ?? [];
}

/**
 * Subárvores do projeto que NÃO vêm do PowerPoint: escritas pelo perfil/importador/agentes (títulos de desafio e de
 * módulo, descrições de tabela/variável, leiaute, jogador, entrada, fontes, relatório). Ficam fora da classe A
 * "texto" — o conteúdo dos jogos é o que veio dos slides, da `Data/` e do catálogo.
 */
const ENGINE_SUBTREES = new Set([
  'challenge',
  'modules',
  'tables',
  'variables',
  'layouts',
  'player',
  'input',
  'fonts',
  'stage',
  'import',
  'integrity',
  'timeline',
  'transition',
]);
/** Valores de `file` que são caminhos do próprio projeto/pacote (não nomes de arquivo do autor). */
const PROJECT_PATH_RE = /^(assets|ppt|chapters|data|import|game|patches)\//;

/** Coleta textos/nomes/arquivos de um JSON de projeto (seções e `project.json`). */
export function collectProjectStrings(
  node: unknown,
  source: string,
  out: { texts: RawTerm[]; names: RawTerm[]; files: RawTerm[] },
): void {
  if (Array.isArray(node)) {
    for (const x of node) collectProjectStrings(x, source, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const o = node as Record<string, unknown>;
  // parágrafo: as falas costumam vir quebradas em vários trechos (runs)
  if (Array.isArray(o['runs'])) {
    const text = (o['runs'] as unknown[])
      .map((r) =>
        r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
          ? (r as { text: string }).text
          : '',
      )
      .join('');
    out.texts.push({ text, source });
    if (typeof o['name'] === 'string' && !('kind' in o)) out.names.push({ text: o['name'], source: `${source}:fala` });
  }
  // caixa de NOME de falante (papel `speaker`, F5/I01)
  if (o['role'] === 'speaker' && Array.isArray(o['paragraphs'])) {
    for (const p of o['paragraphs'] as unknown[]) {
      const runs = (p as { runs?: unknown } | null)?.runs;
      if (!Array.isArray(runs)) continue;
      const t = runs.map((r) => ((r as { text?: unknown })?.text as string | undefined) ?? '').join('');
      out.names.push({ text: t, source: `${source}:falante` });
    }
  }
  if (Array.isArray(o['characters']))
    for (const c of o['characters'] as unknown[])
      if (c && typeof (c as { name?: unknown }).name === 'string')
        out.names.push({ text: (c as { name: string }).name, source: `${source}:personagem` });
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') {
      // `text` solto (fora de runs) = ação que escreve texto (vem do VBA do jogo); `title` = capítulo/seção do pptm
      if (k === 'alt' || k === 'title' || k === 'text' || k === 'label') out.texts.push({ text: v, source });
      else if (k === 'originalName') {
        if (!GENERIC_MEDIA_NAME.test(v)) out.files.push({ text: v, source: `${source}:midia` });
      } else if (k === 'file' && !PROJECT_PATH_RE.test(v)) out.files.push({ text: v, source: `${source}:arquivo` });
      continue;
    }
    if (ENGINE_SUBTREES.has(k)) {
      // `import.sources[].file` são os nomes dos ORIGINAIS: entram como arquivo
      if (k === 'import')
        for (const s of ((v as { sources?: unknown[] } | null)?.sources ?? []) as { file?: unknown }[])
          if (typeof s?.file === 'string') out.files.push({ text: s.file, source: `${source}:original` });
      continue;
    }
    collectProjectStrings(v, source, out);
  }
}

/**
 * Valores (`value`) dos patches: correções de texto do jogo (string solta ou corpo de texto). As descrições, IDs e
 * caminhos dos patches foram escritos pelos agentes — não são conteúdo dos jogos.
 */
function collectPatchValues(
  node: unknown,
  source: string,
  out: { texts: RawTerm[]; names: RawTerm[]; files: RawTerm[] },
): void {
  if (Array.isArray(node)) for (const x of node) collectPatchValues(x, source, out);
  else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) {
      if (k !== 'value') collectPatchValues(v, source, out);
      else if (typeof v === 'string') out.texts.push({ text: v, source });
      else collectProjectStrings(v, source, out);
    }
}

/** Strings de um JSON qualquer (dados de jogo, patches): todas viram candidatas a texto. */
function collectAllStrings(node: unknown, out: string[]): void {
  if (typeof node === 'string') out.push(node);
  else if (Array.isArray(node)) for (const x of node) collectAllStrings(x, out);
  else if (node && typeof node === 'object') for (const v of Object.values(node)) collectAllStrings(v, out);
}

/**
 * Identificadores de um módulo VBA que dizem algo do JOGO: procedimentos, tipos, variáveis/constantes de MÓDULO
 * (`Public`/`Global`/`Const` no topo) e nomes de forma citados em `Shapes("…")`. Variáveis locais (`Dim` dentro de
 * procedimento) são genéricas (`i`, `resultado`) e ficam de fora.
 */
export function vbaIdentifiers(source: string): string[] {
  const out = new Set<string>();
  const add = (n: string | undefined): void => {
    if (n && n.length >= 3 && !VBA_KEYWORDS.has(n.toLowerCase())) out.add(n);
  };
  for (const m of source.matchAll(
    /\b(?:Sub|Function|Property\s+(?:Get|Let|Set)|Type|Enum)\s+([A-Za-z_][A-Za-z0-9_]*)/gi,
  ))
    add(m[1]);
  for (const m of source.matchAll(/^[ \t]*(?:Public|Global|Private\s+Const|Public\s+Const|Const)\s+([^\n':=(]+)/gim)) {
    for (const part of (m[1] ?? '').split(','))
      add(part.trim().match(/^(?:Const\s+|WithEvents\s+)?([A-Za-z_][A-Za-z0-9_]*)/i)?.[1]);
  }
  for (const m of source.matchAll(/Shapes\(\s*"([^"\r\n]{2,40})"\s*\)/g)) add(m[1]);
  return [...out];
}

/**
 * Vocabulário de API (JS/DOM/Node): identificadores das declarações do TypeScript e do `@types/node` instalados.
 * Nome do VBA igual a um nome de API (`startsWith`, `readFile`, `stringify`) vem de biblioteca genérica, não do jogo.
 */
export function apiVocabulary(root: string): Set<string> {
  const out = new Set<string>();
  const dirs: string[] = [];
  const ts = join(root, 'node_modules', '@typescript');
  if (existsSync(ts)) for (const d of readdirSync(ts)) dirs.push(join(ts, d, 'lib'));
  dirs.push(join(root, 'node_modules', '@types', 'node'));
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of walkFiles(dir)) {
      if (!f.endsWith('.d.ts')) continue;
      for (const m of readFileSync(f, 'utf8').matchAll(/[A-Za-z_$][A-Za-z0-9_$]{2,}/g)) out.add(m[0].toLowerCase());
    }
  }
  return out;
}

/**
 * Lê um perfil de jogo: nomes de macro/forma/variável (B), tabelas de dados (B) e o hash dos bytes (arquivo de jogo,
 * A). Os textos do perfil foram escritos pelos agentes (notas, títulos de desafio) — não são conteúdo dos jogos.
 */
function collectProfile(file: string, id: string, input: Required<DictionaryInput>): void {
  const bytes = readFileSync(file);
  (input.gameFileHashes as RawTerm[]).push({ text: sha256Hex(bytes), source: `perfil:${id}` });
  const json = JSON.parse(bytes.toString('utf8')) as unknown;
  const names = input.profileNames as RawTerm[];
  const tables = input.tableNames as RawTerm[];
  // assinatura do perfil EMBUTIDO (perfil inlinado num bundle, renomeado, reformatado)
  (input.profileValues as { source: string; values: ProfileValue[] }[]).push({
    source: `perfil:${id}`,
    values: profileValuesOf(json),
  });
  const walk = (node: unknown, key: string, path: string): void => {
    if (typeof node === 'string') {
      if (PROFILE_SKIP_KEYS.has(key) || key === 'title' || key === 'text') return;
      if (key === 'file' && path.includes('tables')) {
        tables.push({ text: basename(node, extname(node)), source: `perfil:${id}:dados` });
        return;
      }
      for (const t of identifierTokens(node)) names.push({ text: t, source: `perfil:${id}` });
      return;
    }
    if (Array.isArray(node)) {
      for (const x of node) walk(x, key, path);
      return;
    }
    // só os VALORES (as chaves são o vocabulário do formato: tapAnywhere, onEnter…)
    if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, k, `${path}.${k}`);
  };
  walk(json, '', '');
}

/** Coleta tudo de `local/` (só leitura). Sem `local/`, devolve uma entrada vazia. */
export async function collectLocalInput(
  opts: LocalDictionaryOptions,
): Promise<{ input: Required<DictionaryInput>; sources: LocalSources }> {
  const t0 = performance.now();
  const root = opts.root;
  const log = opts.log ?? ((): void => {});
  const texts: RawTerm[] = [];
  const names: RawTerm[] = [];
  const files: RawTerm[] = [];
  const input: Required<DictionaryInput> = {
    texts,
    names,
    files,
    assetIds: [] as string[],
    assetHashes: [] as string[],
    binaryHashes: [] as RawTerm[],
    gameFileHashes: [] as RawTerm[],
    profileNames: [] as RawTerm[],
    vbaNames: [] as RawTerm[],
    tableNames: [] as RawTerm[],
    profileValues: [] as { source: string; values: ProfileValue[] }[],
    patterns: [] as RawTerm[],
  };
  const sources: LocalSources = {
    catalog: false,
    games: [],
    projects: [],
    profilesFrom: 'nenhum',
    profiles: [],
    dataFiles: 0,
    vbaFiles: 0,
    assetFiles: 0,
    siteMediaFiles: 0,
    renderFiles: 0,
    terms: false,
    artSources: false,
    ms: 0,
  };
  const cache = new HashCache(resolve(root, PRIVACY_PATHS.hashCache));
  const assetIds = input.assetIds as string[];
  const assetHashes = input.assetHashes as string[];
  const binaryHashes = input.binaryHashes as RawTerm[];
  const gameFileHashes = input.gameFileHashes as RawTerm[];
  const vbaNames = input.vbaNames as RawTerm[];
  const tableNames = input.tableNames as RawTerm[];

  // 1. catálogo: nomes dos originais e a pasta Data/ (SOMENTE LEITURA: só listar)
  const catalogFile = resolve(root, PRIVACY_PATHS.catalog);
  if (existsSync(catalogFile)) {
    sources.catalog = true;
    const raw = readFileSync(catalogFile);
    gameFileHashes.push({ text: sha256Hex(raw), source: 'catalogo' });
    const catalog = JSON.parse(raw.toString('utf8')) as Record<
      string,
      { title?: string; dataDir?: string; sources?: { file?: string }[] }
    >;
    for (const [id, game] of Object.entries(catalog)) {
      if (id.startsWith('$') || !game || typeof game !== 'object') continue;
      sources.games.push(id);
      if (typeof game.title === 'string') texts.push({ text: game.title, source: `${id}:titulo` });
      for (const s of game.sources ?? []) if (s.file) files.push({ text: basename(s.file), source: `${id}:original` });
      if (game.dataDir && existsSync(game.dataDir)) {
        // mídia da Data/ (músicas, imagens): nome do arquivo é A (diz quais músicas de terceiros o jogo usa);
        // tabelas (.lab) e arquivos sem extensão: estruturais (B, como as tabelas do perfil)
        for (const f of walkFiles(game.dataDir)) {
          const ext = extname(f).slice(1).toLowerCase();
          if (ext && BINARY_EXTENSIONS.has(ext)) files.push({ text: basename(f), source: `${id}:Data` });
          else tableNames.push({ text: basename(f, extname(f)), source: `${id}:Data` });
          sources.dataFiles++;
        }
      }
    }
  }

  // 2. termos extras privados e as fontes de artes (A1)
  const termsFile = resolve(root, PRIVACY_PATHS.terms);
  if (existsSync(termsFile)) {
    sources.terms = true;
    const t = readJson(termsFile) as { files?: string[]; names?: string[]; texts?: string[] };
    for (const f of t.files ?? []) files.push({ text: f, source: 'termos' });
    for (const n of t.names ?? []) names.push({ text: n, source: 'termos' });
    for (const x of t.texts ?? []) texts.push({ text: x, source: 'termos' });
  }
  const artFile = resolve(root, PRIVACY_PATHS.artSources);
  if (existsSync(artFile)) {
    sources.artSources = true;
    const strings: string[] = [];
    collectAllStrings(readJson(artFile), strings);
    for (const s of strings)
      if (/\.(pptx|pptm|ppt|zip|png|jpe?g|svg)$/i.test(s)) files.push({ text: basename(s), source: 'artes' });
  }

  // 3. projetos importados
  const projectsDir = resolve(root, PRIVACY_PATHS.projects);
  const assetPaths: string[] = [];
  if (existsSync(projectsDir)) {
    for (const id of readdirSync(projectsDir)) {
      const dir = join(projectsDir, id);
      if (!statSync(dir).isDirectory() || !existsSync(join(dir, 'project.json'))) continue;
      sources.projects.push(id);
      const out = { texts, names, files };
      collectProjectStrings(readJson(join(dir, 'project.json')), id, out);
      const project = readJson(join(dir, 'project.json')) as { assets?: Record<string, unknown> };
      for (const aid of Object.keys(project.assets ?? {})) assetIds.push(aid);
      for (const f of walkFiles(join(dir, 'chapters')))
        if (f.endsWith('.json')) collectProjectStrings(readJson(f), id, out);
      // dados convertidos da Data/ (cartas, inimigos…): conteúdo do jogo; o NOME da tabela é estrutural (B)
      for (const f of walkFiles(join(dir, 'data'))) {
        if (!f.endsWith('.json')) continue;
        tableNames.push({ text: basename(f, '.json'), source: `${id}:data` });
        const strings: string[] = [];
        collectAllStrings(readJson(f), strings);
        for (const s of strings) texts.push({ text: s, source: `${id}:data` });
      }
      for (const f of walkFiles(join(dir, 'patches')))
        if (f.endsWith('.json')) collectPatchValues(readJson(f), `${id}:patches`, out);
      for (const f of walkFiles(join(dir, 'import', 'vba'))) {
        sources.vbaFiles++;
        vbaNames.push({ text: basename(f, extname(f)), source: `${id}:vba` });
        for (const n of vbaIdentifiers(readFileSync(f, 'utf8'))) vbaNames.push({ text: n, source: `${id}:vba` });
      }
      for (const f of walkFiles(join(dir, 'assets'))) {
        assetPaths.push(f);
        const m = /^([0-9a-f]{16})\./.exec(basename(f));
        if (m) assetIds.push(m[1] as string);
      }
    }
  }
  sources.assetFiles = assetPaths.length;
  for (const [p, h] of await cache.hashAll(assetPaths)) {
    assetHashes.push(h);
    binaryHashes.push({ text: h, source: `asset:${relative(projectsDir, p).split(/[\\/]/)[0] ?? ''}` });
  }

  // 4. perfis dos jogos (local/profiles depois da mudança; os embutidos enquanto ela não é aplicada)
  const localProfiles = resolve(root, PRIVACY_PATHS.profiles);
  const builtin = resolve(root, PRIVACY_PATHS.builtinProfiles);
  const profileFiles: [string, string][] = [];
  if (existsSync(localProfiles)) {
    sources.profilesFrom = 'local';
    for (const f of readdirSync(localProfiles))
      if (f.endsWith('.json')) profileFiles.push([join(localProfiles, f), basename(f, '.json')]);
  }
  for (const id of GAME_PROFILE_IDS) {
    const f = join(builtin, `${id}.json`);
    if (existsSync(f)) {
      if (sources.profilesFrom === 'nenhum') sources.profilesFrom = 'embutidos';
      profileFiles.push([f, id]);
    }
  }
  for (const [f, id] of profileFiles) {
    if (!sources.profiles.includes(id)) sources.profiles.push(id);
    collectProfile(f, id, input);
  }

  // 5. mídia dos sites construídos (sem as fontes livres do Fontsource, que são públicas)
  const distDir = resolve(root, PRIVACY_PATHS.dist);
  const siteMedia: string[] = [];
  for (const id of sources.projects) {
    for (const f of walkFiles(join(distDir, id, 'game'))) {
      const ext = extname(f).slice(1).toLowerCase();
      if (!BINARY_EXTENSIONS.has(ext) || ['woff', 'woff2', 'ttf', 'otf'].includes(ext)) continue;
      siteMedia.push(f);
    }
  }
  sources.siteMediaFiles = siteMedia.length;
  for (const [p, h] of await cache.hashAll(siteMedia))
    binaryHashes.push({ text: h, source: `site:${relative(distDir, p).split(/[\\/]/)[0] ?? ''}` });

  // 6. renders do PowerPoint (só com deep)
  if (opts.deep) {
    const renders = walkFiles(resolve(root, PRIVACY_PATHS.renders)).filter((f) => f.endsWith('.png'));
    sources.renderFiles = renders.length;
    log(`hash de ${renders.length} renders…`);
    for (const h of (await cache.hashAll(renders)).values()) binaryHashes.push({ text: h, source: 'render' });
  }
  cache.save();

  // 7. fontes extras (F8.12): projetos que moram FORA do repositório, pela lista privada
  if (opts.extraSources !== false) {
    const salt = existsSync(resolve(root, PRIVACY_PATHS.local)) ? loadSalt(root) : 'sem-local';
    const { terms, info } = await collectExtraSources({
      root,
      salt,
      log,
      ...(opts.extraList ? { list: opts.extraList } : {}),
      ...(opts.extraOnGenericName ? { onGenericName: opts.extraOnGenericName } : {}),
    });
    sources.extra = info;
    texts.push(...terms.texts);
    names.push(...terms.names);
    files.push(...terms.files);
    assetIds.push(...terms.assetIds);
    assetHashes.push(...terms.assetHashes);
    binaryHashes.push(...terms.binaryHashes);
    (input.patterns as RawTerm[]).push(...terms.patterns);
  }
  sources.ms = Math.round(performance.now() - t0);
  return { input, sources };
}

/** Dicionário de `local/` (memória). Sem `local/` = dicionário vazio (a varredura só aplica as regras fixas). */
export async function buildLocalDictionary(
  opts: LocalDictionaryOptions,
): Promise<{ dict: Dictionary; sources: LocalSources; salt: string }> {
  const { input, sources } = await collectLocalInput(opts);
  const salt = existsSync(resolve(opts.root, PRIVACY_PATHS.local)) ? loadSalt(opts.root) : 'sem-local';
  const dict = createDictionary(input, salt, { genericIdentifiers: apiVocabulary(opts.root) });
  if (sources.extra) countExtraEntries(sources.extra, dict.entries);
  return { dict, sources, salt };
}
