/**
 * Configuração e carregamento compartilhados pelos comandos da CLI (dono: T11 CLI).
 *
 * - `CLI_CONFIG`: constantes (regra do projeto: nada de número mágico espalhado).
 * - Catálogo → importação: perfil (embutido ou arquivo), patches privados
 *   (`local/projects/<id>/patches/*.json`, validados COM o nome do arquivo), `--only`.
 * - Projeto em pasta: `loadProjectDir` (migra, valida, confere integridade) e `listProjectFiles`.
 * - Formatação pt-BR dos números do terminal.
 *
 * Tudo aqui é Node. Mensagens em pt-BR e sem conteúdo privado em excesso (só IDs, contagens,
 * caminhos dentro de `local/`).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import {
  FormatError,
  InheritanceError,
  SECTION_CHUNK_SLIDES,
  assertValidProfile,
  checkProjectIntegrity,
  createSlideResolver,
  ENGINE_ACCEPT,
  hasF5Fields,
  migrateBundle,
  validateImportReport,
  validatePatchFile,
  validateProject,
  validateSectionFile,
  type ChapterId,
  type ImportReport,
  type Issue,
  type LayoutBehavior,
  type MacroRuleProfile,
  type PatchFile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { BUILTIN_PROFILES, loadBuiltinProfile, type BuiltinProfileId } from '@vnbobo/importer';
import { TARGET_ID_RE, validatePublishFile, type PublishFile } from '@vnbobo/deploy';
import { loadCatalog, type CatalogGame } from './catalog.ts';
import { projectDir, type VnboboPaths } from './paths.ts';
import { checkGeneratedPatches } from './screenplay/patch-status.ts';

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

/**
 * O que o `build` aceita publicar mesmo assim (`BuildOptions.allow`, variável `VNBOBO_BUILD_ALLOW`
 * — lista separada por vírgula; a opção `--allow` na linha de comando é Pedido ao arquiteto):
 *   - `partial`: projeto de importação PARCIAL (`--only`) — só para conferir localmente;
 *   - `drafts`:  importação com `--keep-drafts` (rascunhos ocultos inalcançáveis — DIRECAO #27);
 *   - `patches`: patch obrigatório (DECISOES #10) perdido, pulado ou não aplicado.
 */
export type BuildAllowance = 'partial' | 'drafts' | 'patches';
export const BUILD_ALLOWANCES: readonly BuildAllowance[] = ['partial', 'drafts', 'patches'];
const ALLOW_ALIASES: Readonly<Record<string, BuildAllowance>> = {
  partial: 'partial',
  parcial: 'partial',
  drafts: 'drafts',
  rascunhos: 'drafts',
  patches: 'patches',
};

/** Lê `VNBOBO_BUILD_ALLOW` (`partial,patches`; aceita `parcial`/`rascunhos`). Item desconhecido = erro de uso. */
export function parseBuildAllow(value: string | undefined, source = 'VNBOBO_BUILD_ALLOW'): BuildAllowance[] {
  if (!value?.trim()) return [];
  const out = new Set<BuildAllowance>();
  for (const raw of value.split(/[,;\s]+/)) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    const a = ALLOW_ALIASES[t];
    // `source`: de onde veio o valor (W19 — a variável antiga NOVELO_BUILD_ALLOW, ou a opção --allow)
    if (!a) throw new UsageError(`${source}: "${raw}" desconhecido (use ${BUILD_ALLOWANCES.join(', ')})`);
    out.add(a);
  }
  return [...out];
}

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

// ---------------------------------------------------------------------------
// Formatação (pt-BR)
// ---------------------------------------------------------------------------

export const fmtInt = (n: number): string => Math.round(n).toLocaleString('pt-BR');
/** Bytes legíveis: KB abaixo de 1 MB; MB com 2 casas até 10 MB, 1 casa acima. */
export const fmtMB = (bytes: number): string =>
  bytes < 1e6
    ? `${(bytes / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: bytes < 1e4 ? 1 : 0 })} KB`
    : `${(bytes / 1e6).toLocaleString('pt-BR', { minimumFractionDigits: bytes < 1e7 ? 2 : 1, maximumFractionDigits: bytes < 1e7 ? 2 : 1 })} MB`;
export const fmtMs = (ms: number): string =>
  ms < 1000
    ? `${Math.round(ms)} ms`
    : `${(ms / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
export const fmtPct = (a: number, b: number): string =>
  b ? `${((100 * a) / b).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %` : '—';

const PATCH_STATUS: Record<string, readonly [string, string]> = {
  applied: ['aplicado', 'aplicado(s)'],
  lost: ['PERDIDO', 'PERDIDO(S)'],
  skipped: ['pulado', 'pulado(s)'],
};
/** Situação de um patch (`ImportReport.patches[].status`) em pt-BR; `plural` para contagens. */
export const patchStatusLabel = (status: string, plural = false): string =>
  PATCH_STATUS[status]?.[plural ? 1 : 0] ?? status;

/** Caminho para mostrar: relativo a `root` com `/` quando está dentro dele; senão o absoluto. */
export function displayPath(p: string, root: string): string {
  const r = relative(root, p);
  if (r === '') return '.';
  if (r.startsWith('..') || isAbsolute(r)) return p;
  return r.split(sep).join('/');
}

// ---------------------------------------------------------------------------
// Catálogo → importação
// ---------------------------------------------------------------------------

/**
 * Perfil do jogo: nome de perfil EMBUTIDO (`subteste`, `salve`, `generic`) ou caminho de um JSON
 * de perfil — absoluto ou relativo à pasta do catálogo (`local/`). Sempre validado.
 */
export function resolveImportProfile(profile: string, catalogDir: string): { profile: MacroRuleProfile; from: string } {
  if (Object.hasOwn(BUILTIN_PROFILES, profile))
    return { profile: loadBuiltinProfile(profile as BuiltinProfileId), from: `embutido:${profile}` };
  const file = isAbsolute(profile) ? profile : resolve(catalogDir, profile);
  if (!existsSync(file))
    throw new CliError(
      `Perfil "${profile}" não é embutido (${Object.keys(BUILTIN_PROFILES).join(', ')}) nem arquivo existente (${file})`,
    );
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new CliError(`Perfil ${file}: JSON inválido (${(e as Error).message})`);
  }
  try {
    return { profile: assertValidProfile(json), from: file };
  } catch (e) {
    if (e instanceof FormatError)
      throw new CliError(
        `Perfil ${file} inválido`,
        e.issues.map((i) => `${i.path}: ${i.message}`),
      );
    throw e;
  }
}

export interface PatchDir {
  /** Arquivos lidos (só o nome), em ordem. */
  files: string[];
  patchFiles: PatchFile[];
  /** Total de patches (somando os arquivos). */
  count: number;
}

/**
 * Lê `patches/*.json` (ordem alfabética do nome). Cada arquivo é validado (`validatePatchFile`) e o
 * erro diz QUAL arquivo e qual caminho; ID de patch repetido entre arquivos também é erro (o
 * relatório identifica cada patch pelo ID). Pasta ausente = nenhum patch.
 */
export function loadPatchDir(dir: string): PatchDir {
  if (!existsSync(dir)) return { files: [], patchFiles: [], count: 0 };
  const files = readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.json'))
    .sort();
  const issues: string[] = [];
  const patchFiles: PatchFile[] = [];
  const seen = new Map<string, string>();
  for (const f of files) {
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    } catch (e) {
      issues.push(`patches/${f}: JSON inválido (${(e as Error).message})`);
      continue;
    }
    const r = validatePatchFile(json);
    if (!r.ok) {
      for (const i of r.errors) issues.push(`patches/${f}: ${i.path} ${i.message}`);
      continue;
    }
    for (const p of r.value.patches) {
      const prev = seen.get(p.id);
      if (prev) issues.push(`patches/${f}: patch "${p.id}" repetido (já definido em patches/${prev})`);
      else seen.set(p.id, f);
    }
    patchFiles.push(r.value);
  }
  if (issues.length) throw new CliError(`Patches inválidos em ${dir}`, issues);
  return { files, patchFiles, count: patchFiles.reduce((n, p) => n + p.patches.length, 0) };
}

const RANGE_RE = /^(\d+)(?:-(\d+))?$/;
const MAX_POSITION = 100_000;

/**
 * `--only`: capítulos e faixas de slides (posição 1-based no arquivo, CONTANDO ocultos — a mesma
 * numeração do VBA e dos renders `sNNNN.png`). Itens separados por vírgula, `;` ou espaço:
 *   `ep3:1-40`          slides 1 a 40 do ep3
 *   `ep3:1-40,45,50-60` faixas seguintes continuam no mesmo capítulo
 *   `ep3:1-20;menu`     capítulo sem faixa = inteiro
 * Capítulo fora de `chapters` (os do catálogo) é erro de uso. Capítulo ausente = não importado.
 */
export function parseOnlySpec(spec: string, chapters: readonly ChapterId[]): Partial<Record<ChapterId, number[]>> {
  const tokens = spec
    .split(/[,;\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (!tokens.length) throw new UsageError('--only vazio (ex.: --only ep3:1-40)');
  const out: Partial<Record<ChapterId, number[]>> = {};
  const lists = new Map<ChapterId, Set<number> | null>();
  let current: ChapterId | null = null;
  const addRange = (chapter: ChapterId, token: string): void => {
    const m = RANGE_RE.exec(token);
    if (!m) throw new UsageError(`--only: faixa inválida "${token}" (use N ou N-M)`);
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < a || b > MAX_POSITION) throw new UsageError(`--only: faixa inválida "${token}"`);
    let set = lists.get(chapter);
    if (set === null) return; // capítulo inteiro já pedido
    if (!set) lists.set(chapter, (set = new Set()));
    for (let i = a; i <= b; i++) set.add(i);
  };
  for (const token of tokens) {
    const colon = token.indexOf(':');
    if (colon >= 0) {
      const chapter = token.slice(0, colon);
      if (!chapters.includes(chapter))
        throw new UsageError(`--only: capítulo "${chapter}" não está no catálogo (${chapters.join(', ')})`);
      current = chapter;
      const rest = token.slice(colon + 1);
      if (rest) addRange(chapter, rest);
      else lists.set(chapter, null);
    } else if (current && RANGE_RE.test(token)) {
      addRange(current, token);
    } else if (chapters.includes(token)) {
      current = token;
      lists.set(token, null);
    } else {
      throw new UsageError(`--only: "${token}" não é capítulo do catálogo (${chapters.join(', ')}) nem faixa`);
    }
  }
  for (const [chapter, set] of lists) {
    if (set === null) out[chapter] = undefined;
    else out[chapter] = [...set].sort((x, y) => x - y);
  }
  return out;
}

/** Fontes do catálogo no formato do importador (sem a pasta de renders). */
export function catalogSources(game: CatalogGame): { chapter: ChapterId; title?: string; file: string }[] {
  return game.sources.map((s) => ({ chapter: s.chapter, ...(s.title ? { title: s.title } : {}), file: s.file }));
}

// ---------------------------------------------------------------------------
// Projeto em pasta
// ---------------------------------------------------------------------------

export interface LoadedProject {
  dir: string;
  project: Project;
  /** Na ordem de `project.chapters[].sections[]`. */
  sections: SectionFile[];
  /** Migrações aplicadas na leitura (o arquivo em disco não muda). */
  migrations: string[];
  /** Erros de integridade (`checkProjectIntegrity`): referências pendentes, IDs repetidos… */
  integrityErrors: Issue[];
  integrityWarnings: Issue[];
}

const fmtIssue = (prefix: string, i: { path: string; message: string }): string =>
  `${prefix}${i.path.replace(/^\$\.?/, '') || '(raiz)'}: ${i.message}`;

export interface LoadProjectOptions {
  /**
   * Campos da F5 nos slides (`inherits`/`line`/`overrides`/`removed`/`layout` — FORMATO §5.3.7).
   * Padrão `accept` (P04, W9): a CLI RESOLVE onde o slide é consumido — o plano de imagens e a capa
   * do build, a fidelidade e a prévia (pelo player) — e publica os slides CRUS. `refuse` = a guarda
   * do validador ligada (`{ f5: 'refuse' }`: o comportamento de antes da P04; testes e ferramentas que
   * não resolvem). Desde o fechamento da F5 (W9) o padrão do próprio validador também é `accept`.
   */
  f5?: 'accept' | 'refuse';
}

/**
 * Lê `project.json` + todas as seções, migra (`migrateBundle`) e valida (`validateProject` +
 * `validateSectionFile`, com `ENGINE_ACCEPT` — campos da F5 e da F6 ACEITOS; `opts.f5: 'refuse'` liga as guardas de
 * novo). Projeto ausente ou INVÁLIDO →
 * `CliError` com os problemas. Erros de INTEGRIDADE (sobre o slide RESOLVIDO: base inexistente, ciclo,
 * cadeia longa…) não lançam (o verificador ainda roda e mostra tudo): ficam em `integrityErrors`, e
 * quem publica (`build`) recusa. As seções devolvidas são as CRUAS (o que é publicado); quem desenha
 * ou mede usa `resolveProject`.
 */
export function loadProjectDir(dir: string, opts: LoadProjectOptions = {}): LoadedProject {
  // Guarda (PLANO_F6 §1.1, L04-A): a CLI joga/constrói a lógica da F6 → `ENGINE_ACCEPT` (a constante, nunca um
  // literal). `f5: 'refuse'` EXPLÍCITO = o comportamento de antes da P04 (recusa também a F6 — explícito desde que o
  // padrão do validador virou `accept` no fechamento da F6, L11)
  const guard = opts.f5 === 'refuse' ? ({ f5: 'refuse', f6: 'refuse' } as const) : ENGINE_ACCEPT;
  const projectFile = join(dir, 'project.json');
  if (!existsSync(projectFile))
    throw new CliError(`Projeto não encontrado: ${projectFile} (rode "vnbobo import <jogo>" antes)`);
  const readJson = (file: string, label: string): unknown => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      throw new CliError(`${label}: não foi possível ler (${(e as Error).message})`);
    }
  };
  const rawProject = readJson(projectFile, 'project.json') as Record<string, unknown>;
  const declared: { file: string; chapter: string; section: string }[] = [];
  const chapters = Array.isArray(rawProject['chapters']) ? (rawProject['chapters'] as Record<string, unknown>[]) : [];
  for (const c of chapters) {
    const secs = Array.isArray(c['sections']) ? (c['sections'] as Record<string, unknown>[]) : [];
    for (const s of secs)
      if (typeof s['file'] === 'string')
        declared.push({ file: s['file'], chapter: String(c['id']), section: String(s['id']) });
  }
  const issues: string[] = [];
  const rawSections: unknown[] = [];
  for (const d of declared) {
    const abs = resolve(dir, d.file);
    const rel = relative(dir, abs);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      issues.push(`seção ${d.chapter}/${d.section}: arquivo fora da pasta do projeto (${d.file})`);
      continue;
    }
    if (!existsSync(abs)) {
      issues.push(`seção ${d.chapter}/${d.section}: arquivo ausente (${d.file})`);
      continue;
    }
    rawSections.push(readJson(abs, d.file));
  }
  if (issues.length) throw new CliError(`Projeto incompleto em ${dir}`, issues);

  let migrated;
  try {
    migrated = migrateBundle(rawProject, rawSections);
  } catch (e) {
    throw new CliError(`Projeto ${dir}: ${(e as Error).message}`);
  }
  const pv = validateProject(migrated.project, guard);
  if (!pv.ok) issues.push(...pv.errors.map((i) => fmtIssue('project.json: ', i)));
  const sections: SectionFile[] = [];
  migrated.sections.forEach((raw, k) => {
    const sv = validateSectionFile(raw, guard);
    if (!sv.ok) issues.push(...sv.errors.map((i) => fmtIssue(`${declared[k]?.file ?? '?'}: `, i)));
    else sections.push(sv.value);
  });
  if (issues.length || !pv.ok) throw new CliError(`Projeto inválido em ${dir}`, issues);
  const integrity = checkProjectIntegrity(pv.value, sections);
  return {
    dir,
    project: pv.value,
    sections,
    migrations: migrated.applied,
    integrityErrors: integrity.filter((i) => i.severity === 'error'),
    integrityWarnings: integrity.filter((i) => i.severity === 'warning'),
  };
}

export const formatIntegrityIssue = (i: Issue): string => fmtIssue('', i);

// ---------------------------------------------------------------------------
// Slide RESOLVIDO (F5 — FORMATO §5.3.7; P04)
// ---------------------------------------------------------------------------

/** Contagens da camada de visual novel de um projeto (`vnbobo report`, build). */
export interface VnStats {
  slides: number;
  /** Slides com `inherits` (herdam de outro). */
  linked: number;
  /** Slides com `line` (falas). */
  lines: number;
  /** Vinculados SEM fala (passos de encenação). */
  steps: number;
  /** Slides que são base de algum vinculado. */
  bases: number;
  /** Maior cadeia de herança (saltos: 0 = slide sem base). */
  maxDepth: number;
  /** Objetos sobrescritos (entradas de `overrides`) e removidos (`removed`), somados em todos os slides. */
  overrides: number;
  removed: number;
  /** Layouts de jogo (`Project.layouts`), quantos estão em uso (pelo slide RESOLVIDO) e por comportamento. */
  layouts: number;
  layoutsUsed: number;
  byBehavior: Partial<Record<LayoutBehavior, number>>;
  characters: number;
}

export interface ResolvedProject {
  /** As seções com o slide RESOLVIDO no lugar de cada slide (o MESMO objeto quando não há campos da F5). */
  sections: SectionFile[];
  stats: VnStats;
  /** Tempo de resolver tudo (ms). */
  ms: number;
}

/**
 * Resolve TODOS os slides do projeto com UM `createSlideResolver` (cada moldura da cadeia uma vez),
 * para quem desenha ou mede: plano de imagens e mídia, capa, fidelidade. O que é PUBLICADO continua
 * sendo o cru (o player resolve; 1 fala = poucos bytes). Um slide sem campos da F5 resolve para o MESMO
 * objeto — os jogos importados não pagam nada. Cadeia que não fecha (`InheritanceError`: base
 * inexistente, ciclo, > 64 saltos) → `CliError` com cada slide (a integridade já recusa antes no build).
 */
export function resolveProject(project: Project, sections: readonly SectionFile[]): ResolvedProject {
  const t0 = performance.now();
  const byId = new Map<SlideId, Slide>();
  for (const sec of sections) for (const s of sec.slides) byId.set(s.id, s);
  const resolver = createSlideResolver((id) => byId.get(id));
  const problems: string[] = [];
  const stats: VnStats = {
    slides: 0,
    linked: 0,
    lines: 0,
    steps: 0,
    bases: 0,
    maxDepth: 0,
    overrides: 0,
    removed: 0,
    layouts: project.layouts?.length ?? 0,
    layoutsUsed: 0,
    byBehavior: {},
    characters: project.characters.length,
  };
  for (const l of project.layouts ?? []) {
    const b = l.behavior ?? 'adv';
    stats.byBehavior[b] = (stats.byBehavior[b] ?? 0) + 1;
  }
  const bases = new Set<SlideId>();
  const usedLayouts = new Set<string>();
  const out = sections.map((sec) => {
    let changed = false;
    const slides = sec.slides.map((s) => {
      stats.slides++;
      if (s.inherits) {
        stats.linked++;
        bases.add(s.inherits.from);
        if (!s.line) stats.steps++;
      }
      if (s.line) stats.lines++;
      stats.overrides += Object.keys(s.overrides ?? {}).length;
      stats.removed += s.removed?.length ?? 0;
      if (!hasF5Fields(s)) return s;
      try {
        const r = resolver.resolve(project, s.id);
        stats.maxDepth = Math.max(stats.maxDepth, r.chain.length - 1);
        if (r.layout) usedLayouts.add(r.layout.id);
        if (r.slide !== s) changed = true;
        return r.slide;
      } catch (e) {
        if (!(e instanceof InheritanceError)) throw e;
        problems.push(`${s.id}: ${e.message}`);
        return s;
      }
    });
    return changed ? { ...sec, slides } : sec;
  });
  if (problems.length)
    throw new CliError(
      `${fmtInt(problems.length)} slide(s) com herança que não fecha (base inexistente, ciclo ou cadeia longa demais)`,
      problems,
    );
  stats.bases = bases.size;
  stats.layoutsUsed = usedLayouts.size;
  return { sections: out, stats, ms: performance.now() - t0 };
}

/** O projeto usa a camada de VN (algum slide com campos da F5, layout ou personagem)? */
export const hasVnLayer = (s: VnStats): boolean =>
  s.linked > 0 || s.lines > 0 || s.layouts > 0 || s.overrides > 0 || s.removed > 0;

/** Linha do terminal com as contagens da camada de VN (pt-BR). */
export function vnStatsLine(s: VnStats): string {
  if (!hasVnLayer(s) && !s.characters) return 'Camada de VN: nenhum slide vinculado, fala ou layout de jogo';
  const behaviors = Object.entries(s.byBehavior)
    .map(([b, n]) => (n > 1 ? `${b} ×${fmtInt(n)}` : b))
    .join(', ');
  return (
    `Camada de VN: ${fmtInt(s.linked)} de ${fmtInt(s.slides)} slides vinculados ` +
    `(${fmtInt(s.bases)} base(s), cadeia máx. ${fmtInt(s.maxDepth)} salto(s), ${fmtInt(s.steps)} passo(s) sem fala) · ` +
    `${fmtInt(s.lines)} fala(s) · ${fmtInt(s.layouts)} layout(s)${behaviors ? ` (${behaviors})` : ''}, ${fmtInt(s.layoutsUsed)} em uso · ` +
    `${fmtInt(s.characters)} personagem(ns) · ${fmtInt(s.overrides)} sobrescrita(s), ${fmtInt(s.removed)} remoção(ões)`
  );
}

/**
 * Arquivos que existem na pasta (caminhos relativos com `/`), para `VerifyOptions.files`
 * (`asset.missing`). Pula `import/` e `patches/` (não são dados do jogo).
 */
export function listProjectFiles(dir: string): Set<string> {
  const out = new Set<string>();
  const skip = new Set(['import', 'patches', '.git']);
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!rel && skip.has(e.name)) continue;
        walk(join(abs, e.name), r);
      } else out.add(r);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out;
}

/**
 * Soma dos bytes e contagem de arquivos de uma pasta (recursivo). Pula `.git` em qualquer nível:
 * a pasta de um site pode ser o clone do repositório do GitHub Pages, e o histórico não é
 * publicado (o build e o `report` medem igual).
 */
export function dirSize(dir: string): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  const walk = (abs: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = join(abs, e.name);
      if (e.isDirectory()) walk(p);
      else {
        bytes += statSync(p).size;
        files++;
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { bytes, files };
}

// ---------------------------------------------------------------------------
// Marcador da importação pela CLI (`import/cli.json`)
// ---------------------------------------------------------------------------

/** Caminho do marcador, relativo à pasta do projeto (o `import/` é regravado a cada importação). */
export const IMPORT_MARKER_FILE = 'import/cli.json';

/**
 * Como o projeto da pasta foi importado pela CLI (fora do formato; só `local/`). Lido pelo `build`
 * (recusa parcial/rascunhos), pelo `verify` e pelo `report` (alerta no topo) e pela fidelidade
 * (jogo do catálogo de uma pasta `<jogo>.parcial`).
 */
export interface ImportMarker {
  format: 'novelo-cli-import/1';
  /** Jogo do catálogo (a pasta pode ser `<jogo>.parcial`). */
  game: string;
  importedAt: string;
  /** `--only` como digitado (ausente = importação completa). */
  only?: string;
  /** Capítulos importados → posições 1-based (`null` = capítulo inteiro). */
  selection?: Partial<Record<ChapterId, number[] | null>>;
  keepDrafts?: boolean;
  /** Arquivos de `patches/` lidos (nomes). */
  patchFiles: string[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Lê o marcador; ausente → `undefined`; ilegível/inválido → `CliError` (quem publica não adivinha). */
export function readImportMarker(dir: string): ImportMarker | undefined {
  const file = join(dir, IMPORT_MARKER_FILE);
  if (!existsSync(file)) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new CliError(`${IMPORT_MARKER_FILE}: JSON inválido (${(e as Error).message}); reimporte o projeto`);
  }
  const ok =
    isObj(raw) &&
    raw['format'] === 'novelo-cli-import/1' &&
    typeof raw['game'] === 'string' &&
    typeof raw['importedAt'] === 'string' &&
    (raw['only'] === undefined || typeof raw['only'] === 'string') &&
    (raw['keepDrafts'] === undefined || typeof raw['keepDrafts'] === 'boolean') &&
    (raw['selection'] === undefined || isObj(raw['selection'])) &&
    Array.isArray(raw['patchFiles']) &&
    raw['patchFiles'].every((f) => typeof f === 'string');
  if (!ok) throw new CliError(`${IMPORT_MARKER_FILE}: formato desconhecido; reimporte o projeto`);
  return raw as unknown as ImportMarker;
}

/** O `--only` pede TODOS os capítulos do catálogo inteiros (= importação completa)? */
export function isFullSelection(
  selection: Partial<Record<ChapterId, number[]>>,
  chapters: readonly ChapterId[],
): boolean {
  return chapters.every((c) => c in selection && selection[c] === undefined);
}

/**
 * Jogo do catálogo de uma pasta de projeto: o do marcador; senão o nome da pasta sem o sufixo
 * `.parcial`. (A ferramenta de fidelidade usa para achar os renders de uma importação parcial.)
 */
export function catalogGameOf(folderId: string, marker: ImportMarker | undefined): string {
  if (marker) return marker.game;
  return folderId.endsWith(CLI_CONFIG.partialSuffix) ? folderId.slice(0, -CLI_CONFIG.partialSuffix.length) : folderId;
}

/** Texto curto da importação parcial (`--only ep3:1-40`: 40 slides de ep3). */
export function describeSelection(marker: ImportMarker): string {
  const sel = marker.selection ?? {};
  const parts = Object.entries(sel).map(([c, list]) =>
    list ? `${fmtInt(list.length)} slide(s) de ${c}` : `${c} inteiro`,
  );
  return `--only ${marker.only ?? '?'}${parts.length ? ` (${parts.join(', ')})` : ''}`;
}

/** Lê e valida `import/report.json` de um projeto (ausente → `CliError`). */
export function readImportReport(dir: string): ImportReport {
  const file = join(dir, 'import', 'report.json');
  if (!existsSync(file)) throw new CliError(`Relatório não encontrado: ${file} (rode "vnbobo import <jogo>")`);
  let json: unknown;
  try {
    json = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new CliError(`${file}: JSON inválido (${(e as Error).message})`);
  }
  const v = validateImportReport(json);
  if (!v.ok)
    throw new CliError(
      `${file} inválido`,
      v.errors.slice(0, 20).map((i) => `${i.path}: ${i.message}`),
    );
  return v.value;
}

// ---------------------------------------------------------------------------
// O projeto pode ser publicado? (fora o verificador)
// ---------------------------------------------------------------------------

/** Motivo para o `build` recusar (fora erros do verificador/integridade); `kind` = a liberação que o aceita. */
export interface PublishBlocker {
  kind: BuildAllowance;
  message: string;
  details: string[];
}

export interface PublishCheck {
  /** Jogo do catálogo (a pasta pode ser `<jogo>.parcial`). */
  game: string;
  marker?: ImportMarker;
  blockers: PublishBlocker[];
  /**
   * F7 B1: correções do próprio editor em `patches/editor.json` (já gravadas nas seções — nunca bloqueiam; ausente =
   * nenhuma).
   */
  editorPatches?: number;
}

/** A marca do gerador do roteiro (o mesmo `MARK_FILE` de `screenplay/mark.ts`; aqui sem importar o gerador). */
const GENERATOR_MARK_FILE = '.vnbobo-roteiro.json';

/** Correções do próprio editor (`patches/editor.json`, EDITOR §8.4): não são patches obrigatórios (DECISOES #10). */
export const EDITOR_PATCH_FILE = 'editor.json';

/**
 * Por que o projeto da pasta NÃO deve ir ao ar como está:
 *   - importação PARCIAL: marcador com `only`, ou (projeto importado de um jogo do catálogo)
 *     capítulo do catálogo ausente do projeto — vale também para importações feitas sem a CLI;
 *   - `--keep-drafts` (rascunhos ocultos inalcançáveis — DIRECAO #27);
 *   - patches obrigatórios (DECISOES #10) de `local/projects/<jogo>/patches/` que não estão
 *     `applied` no `import/report.json` (perdidos, pulados, ou adicionados depois da importação) — MENOS os do
 *     próprio editor (`patches/editor.json`, F7 B1): esses já estão nas seções gravadas (`editorPatches` conta).
 *   - PE24: num projeto GERADO pelo roteiro (marca `.vnbobo-roteiro.json`), os patches obrigatórios conferem pela
 *     situação que a ÚLTIMA geração registrou na marca (`checkGeneratedPatches`): patch novo/alterado depois dela ou
 *     não aplicado → bloqueia com "gere de novo: vnbobo roteiro …".
 * Projeto sem relatório nem patches (ex. criado no editor) não tem nada a conferir aqui.
 */
export function checkPublishable(dir: string, folderId: string, project: Project, paths: VnboboPaths): PublishCheck {
  const blockers: PublishBlocker[] = [];
  const marker = readImportMarker(dir);
  const game = catalogGameOf(folderId, marker);
  if (marker?.only !== undefined)
    blockers.push({
      kind: 'partial',
      message: `importação PARCIAL (${describeSelection(marker)})`,
      details: [`publique a importação completa: npm run vnbobo -- import ${game} && npm run vnbobo -- build ${game}`],
    });
  let entry: CatalogGame | undefined;
  try {
    entry = loadCatalog(paths.catalog)[game];
  } catch {
    entry = undefined; // sem catálogo (testes, projeto do editor)
  }
  if (entry && project.import && marker?.only === undefined) {
    const have = new Set(project.chapters.map((c) => c.id));
    const missing = entry.sources.map((s) => s.chapter).filter((c) => !have.has(c));
    if (missing.length)
      blockers.push({
        kind: 'partial',
        message: `capítulo(s) do catálogo ausente(s) do projeto: ${missing.join(', ')} (importação parcial?)`,
        details: [`reimporte o jogo inteiro: npm run vnbobo -- import ${game}`],
      });
  }
  if (marker?.keepDrafts)
    blockers.push({
      kind: 'drafts',
      message: 'importado com --keep-drafts: rascunhos ocultos inalcançáveis iriam ao ar (DIRECAO #27)',
      details: [`reimporte sem --keep-drafts: npm run vnbobo -- import ${game}`],
    });

  // patches obrigatórios — os do PROJETO (`<pasta>/patches`); só a importação PARCIAL (`<jogo>.parcial`, marcador com
  // `only`) usa os da pasta canônica do jogo, ao lado dela (é de onde o `import` os leu). F8.01: antes era sempre
  // `projects/<jogo do marcador>/patches` — um projeto copiado para outra pasta (`--dir`) com outro nome lia os patches
  // de uma pasta que não é a dele (ou de nenhuma)
  // PE24: projeto GERADO pelo roteiro (marca `.vnbobo-roteiro.json`, sem marcador de importação) — os patches são os da
  // pasta e quem os reaplica é o `vnbobo roteiro`: a conferência é pela situação registrada na marca (`patch-status.ts`)
  const generated = !marker && existsSync(join(dir, GENERATOR_MARK_FILE));
  const partialImport = generated ? false : marker ? marker.only !== undefined : game !== folderId;
  const patchDir = join(partialImport ? projectDir(game, paths) : dir, 'patches');
  const ids: string[] = [];
  let editorPatches = 0;
  try {
    // F7 B1 (pedido E13 (3)): as correções do PRÓPRIO editor (`patches/editor.json`, EDITOR §8.4) já estão nas seções
    // gravadas — o editor grava a seção E o patch no mesmo Salvar; o patch só existe para sobreviver à reimportação.
    // Não são "obrigatórias" (DECISOES #10): perdida/pulada/não aplicada, não impede publicar.
    const pd = loadPatchDir(patchDir);
    if (generated) {
      for (const b of checkGeneratedPatches(dir, pd, patchStatusLabel) ?? [])
        blockers.push({ kind: 'patches', message: b.message, details: [...b.details] });
      pd.patchFiles.forEach((f, i) => {
        if (pd.files[i] === EDITOR_PATCH_FILE) editorPatches += f.patches.length;
      });
    } else
      pd.patchFiles.forEach((f, i) => {
        if (pd.files[i] === EDITOR_PATCH_FILE) editorPatches += f.patches.length;
        else ids.push(...f.patches.map((p) => p.id));
      });
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    blockers.push({ kind: 'patches', message: e.message, details: [...e.issues] });
  }
  if (ids.length) {
    let report: ImportReport | undefined;
    try {
      report = readImportReport(dir);
    } catch {
      report = undefined;
    }
    if (!report)
      blockers.push({
        kind: 'patches',
        message: `${fmtInt(ids.length)} patch(es) em patches/ e nenhum import/report.json válido para conferir se foram aplicados`,
        details: [`reimporte: npm run vnbobo -- import ${game}`],
      });
    else {
      const status = new Map((report.patches ?? []).map((p) => [p.id, p]));
      const bad: string[] = [];
      for (const id of ids) {
        const p = status.get(id);
        if (!p) bad.push(`${id}: não aplicado (adicionado depois da importação? reimporte)`);
        else if (p.status !== 'applied')
          bad.push(`${id}: ${patchStatusLabel(p.status)}${p.detail ? ` — ${p.detail}` : ''}`);
      }
      if (bad.length)
        blockers.push({
          kind: 'patches',
          message: `${fmtInt(bad.length)} de ${fmtInt(ids.length)} patch(es) obrigatório(s) NÃO aplicado(s): o jogo iria ao ar com o bug do original (DECISOES #10)`,
          details: [
            ...bad,
            `corrija patches/*.json (alvo, test, sourceHash) e reimporte: npm run vnbobo -- import ${game}`,
          ],
        });
    }
  }
  if (editorPatches) return { game, ...(marker ? { marker } : {}), blockers, editorPatches };
  return { game, ...(marker ? { marker } : {}), blockers };
}

// ---------------------------------------------------------------------------
// F7 B1 — publicação: `publish.json` (`validatePublishFile` do `@vnbobo/deploy`), retenção, buscadores
// ---------------------------------------------------------------------------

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

/** Projeto/alvo que serve de nome de pasta no cache (a MESMA regra do `@vnbobo/deploy`, `writePublishedCopy`). */
export const CACHE_NAME_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

/** O que o BUILD usa do `publish.json` (o resto — contas, alvos, `last` — é do `@vnbobo/deploy`). */
export interface PublishSettings {
  /** O arquivo existe e foi lido. */
  found: boolean;
  /** Alvo de onde veio o `siteUrl` (o pedido ou o `default`). */
  target?: string;
  /** Endereço lembrado do alvo (`https://…/`, conferido pelo `validatePublishFile` do `@vnbobo/deploy`). */
  siteUrl?: string;
  /** "Esconder dos buscadores" do arquivo — padrão LIGADO (sem arquivo, campo ausente ou arquivo inválido = `true`). */
  hideFromSearch: boolean;
  /** Avisos em pt-BR que NUNCA ecoam valor do arquivo (dado não confiável: pode ter um token colado por engano). */
  notes: string[];
  /** B1 marco 2: o arquivo VALIDADO (`validatePublishFile`) — o `vnbobo deploy`/`export` usa os alvos dele. */
  file?: PublishFile;
}

const isRec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** `$.targets[0].siteUrl: …` — as mensagens do `validatePublishFile` nunca trazem valor do arquivo. */
const issueText = (i: { path: string; message: string }): string => `${i.path}: ${i.message}`;

/**
 * Lê o `publish.json` da pasta do projeto (F7_DESENHO §2) pelo validador do `@vnbobo/deploy` (`validatePublishFile` —
 * B1 marco 2; no marco 1 era um leitor mínimo próprio): `hideFromSearch` e o `siteUrl` do alvo pedido (`target`) ou do
 * `default`, e o arquivo validado (`file`). Dado NÃO confiável que viaja com a pasta: aqui só decide o endereço do Open
 * Graph e a meta `robots` (quem decide para onde vão bytes é o `@vnbobo/deploy`, com o destino lido da hospedagem).
 * Tolerante: arquivo ausente, grande demais, ilegível ou INVÁLIDO (inclusive com cara de token) = o padrão (sem
 * endereço, buscadores escondidos) + uma nota; nunca lança e nunca ecoa valor (só o id do alvo, quando é um id curto
 * válido).
 */
export function readPublishSettings(projectDirPath: string, target?: string): PublishSettings {
  const out: PublishSettings = { found: false, hideFromSearch: true, notes: [] };
  const file = join(projectDirPath, PUBLISH_CONFIG.file);
  const ignored = 'ignorado (endereço do site não lembrado; buscadores escondidos)';
  if (!existsSync(file)) {
    if (target) out.notes.push('publish.json ausente: o alvo pedido não tem endereço lembrado');
    return out;
  }
  let text: string;
  try {
    if (statSync(file).size > PUBLISH_CONFIG.fileMaxBytes) {
      out.notes.push(`publish.json grande demais — ${ignored}`);
      return out;
    }
    text = readFileSync(file, 'utf8');
  } catch {
    out.notes.push(`publish.json não pôde ser lido — ${ignored}`);
    return out;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    out.notes.push(`publish.json ilegível (JSON inválido) — ${ignored}`);
    return out;
  }
  const v = validatePublishFile(json);
  if (!v.ok) {
    const shown = v.errors.slice(0, CLI_CONFIG.issueSamples).map(issueText);
    out.notes.push(
      `publish.json inválido — ${ignored}: ${shown.join('; ')}${v.errors.length > shown.length ? '; …' : ''}` +
        (v.errors.some((e) => /parece um token/.test(e.message))
          ? ' (apague o token de lá: ele fica só no cofre do Windows; o publish.json viaja com a pasta)'
          : ''),
    );
    return out;
  }
  out.found = true;
  out.file = v.value;
  out.hideFromSearch = v.value.hideFromSearch;
  if (v.warnings.length)
    out.notes.push(
      `publish.json: ${v.warnings.slice(0, CLI_CONFIG.issueSamples).map(issueText).join('; ')}${v.warnings.length > CLI_CONFIG.issueSamples ? '; …' : ''}`,
    );
  const wanted = target ?? v.value.default;
  if (wanted === undefined) return out;
  const t = v.value.targets.find((x) => x.id === wanted);
  if (!t) {
    const label = TARGET_ID_RE.test(wanted) ? `"${wanted}"` : '(id inválido)';
    out.notes.push(`publish.json: alvo ${label} não existe — endereço do site não lembrado`);
    return out;
  }
  out.target = t.id;
  if (t.siteUrl) out.siteUrl = t.siteUrl;
  return out;
}

// ---------------------------------------------------------------------------
// F7 B1 — referência pendurada como AVISO (`BuildOptions.danglingRefs: 'warning'`; pedido E13 (3))
// ---------------------------------------------------------------------------

/** O que saiu da versão PUBLICADA por apontar para o que não existe (o projeto do autor não muda). */
export interface NeutralizedRef {
  readonly slide?: string;
  readonly object?: string;
  /** F6: a referência é de um CAPÍTULO (Regras do Capítulo, HUD) — sem `slide`. */
  readonly chapter?: string;
  /** Ação ou campo (`goto`, `show`, `module.checkpoint`, `redirects.slides`, `cover.slide`…). */
  readonly what: string;
  /** O ID que não existe. */
  readonly target: string;
}

type JsonRec = Record<string, unknown>;
const isStr = (x: unknown): x is string => typeof x === 'string';

interface NeutralizeCtx {
  slides: ReadonlySet<string>;
  /** Objetos de slides e de layouts + os IDs da linhagem (`aliases`) — o mesmo conjunto da integridade. */
  objects: ReadonlySet<string>;
  items: NeutralizedRef[];
  slide?: string | undefined;
  object?: string | undefined;
  /** F6: capítulo dono da referência de PROJETO (Regras do Capítulo, HUD). */
  chapter?: string | undefined;
  changed: boolean;
  /** Só procura (não muda nada): a seção sem nada pendurado não é copiada. */
  dry: boolean;
}

const noteDangling = (ctx: NeutralizeCtx, what: string, target: string): void => {
  ctx.items.push({
    ...(ctx.slide ? { slide: ctx.slide } : {}),
    ...(ctx.object ? { object: ctx.object } : {}),
    ...(ctx.chapter ? { chapter: ctx.chapter } : {}),
    what,
    target,
  });
  ctx.changed = true;
};

/**
 * F6 (o mesmo do Publicar do editor, `editor/src/publish/sanitize.ts`): as referências de CAPÍTULO — as ações das
 * Regras do Capítulo (`chapters[].watches`) perdem as que apontam para o nada, como as dos slides; um HUD
 * (`chapters[].hud.slide`) que não existe sai (o jogo publicado fica sem HUD, como o jogador veria). Muta `chapters`
 * (a CÓPIA) fora do modo `dry`.
 */
function neutralizeChapters(chapters: unknown, ctx: NeutralizeCtx): void {
  if (!Array.isArray(chapters)) return;
  for (const ch of chapters) {
    if (!isRec(ch)) continue;
    ctx.chapter = isStr(ch['id']) ? ch['id'] : undefined;
    if (Array.isArray(ch['watches'])) walkDangling(ch['watches'], ctx);
    const hud = ch['hud'];
    if (isRec(hud) && isStr(hud['slide']) && !ctx.slides.has(hud['slide'])) {
      noteDangling(ctx, 'chapter.hud', hud['slide']);
      if (!ctx.dry) delete ch['hud'];
    }
    ctx.chapter = undefined;
  }
}

/** Referência por ID que não existe (a por identidade — `{ identity }` — fica: a integridade só avisa). */
const missingObjectRef = (ctx: NeutralizeCtx, ref: unknown): boolean => isStr(ref) && !ctx.objects.has(ref);

/** Trata UMA ação (mutando a cópia). `false` = a ação inteira sai da lista. */
function keepDanglingAction(a: JsonRec, ctx: NeutralizeCtx): boolean {
  const kind = a['do'];
  switch (kind) {
    case 'goto':
    case 'call':
    case 'gameOver':
      if (isStr(a['slide']) && !ctx.slides.has(a['slide'])) {
        noteDangling(ctx, kind, a['slide']);
        return false;
      }
      return true;
    case 'randomGoto': {
      const list = Array.isArray(a['slides']) ? (a['slides'] as unknown[]) : [];
      const weights = Array.isArray(a['weights']) ? (a['weights'] as unknown[]) : null;
      const keep = list.map((s) => !isStr(s) || ctx.slides.has(s));
      if (keep.every(Boolean)) return true;
      list.forEach((s, i) => {
        if (!keep[i]) noteDangling(ctx, kind, String(s));
      });
      const slides = list.filter((_, i) => keep[i]);
      if (!slides.length) return false;
      if (ctx.dry) return true;
      a['slides'] = slides;
      if (weights && weights.length === list.length) a['weights'] = weights.filter((_, i) => keep[i]);
      return true;
    }
    case 'show':
    case 'hide': {
      const targets = Array.isArray(a['targets']) ? (a['targets'] as unknown[]) : [];
      const gone = targets.filter((t) => missingObjectRef(ctx, t));
      if (!gone.length) return true;
      for (const t of gone) noteDangling(ctx, kind, String(t));
      const rest = targets.filter((t) => !missingObjectRef(ctx, t));
      if (!rest.length) return false;
      if (!ctx.dry) a['targets'] = rest;
      return true;
    }
    case 'setText':
    case 'setImage':
    case 'setPos':
    case 'media':
      if (missingObjectRef(ctx, a['target'])) {
        noteDangling(ctx, kind, String(a['target']));
        return false;
      }
      return true;
    case 'startModule':
    case 'challenge':
      if (isStr(a['checkpoint']) && !ctx.slides.has(a['checkpoint'])) {
        noteDangling(ctx, `${kind}.checkpoint`, a['checkpoint']);
        if (!ctx.dry) delete a['checkpoint'];
      }
      return true;
    default:
      return true;
  }
}

/** Percorre um valor qualquer: toda lista de ações perde as que apontam para o nada. */
function walkDangling(value: unknown, ctx: NeutralizeCtx): void {
  if (Array.isArray(value)) {
    let removed = false;
    const kept: unknown[] = [];
    for (const item of value) {
      if (isRec(item) && isStr(item['do']) && !keepDanglingAction(item, ctx)) {
        removed = true;
        continue;
      }
      walkDangling(item, ctx);
      kept.push(item);
    }
    if (removed && !ctx.dry) value.splice(0, value.length, ...kept);
    return;
  }
  if (!isRec(value)) return;
  // dentro de um objeto de cena, o achado diz qual objeto (o mesmo teste do `publishReplacer`)
  const isSceneObject = isStr(value['id']) && isStr(value['kind']) && 'x' in value;
  const prev = ctx.object;
  if (isSceneObject) ctx.object = value['id'] as string;
  for (const v of Object.values(value)) walkDangling(v, ctx);
  ctx.object = prev;
}

function neutralizeSlide(slide: JsonRec, ctx: NeutralizeCtx): void {
  ctx.slide = isStr(slide['id']) ? slide['id'] : undefined;
  ctx.object = undefined;
  for (const key of ['module', 'challenge'] as const) {
    const holder = slide[key];
    if (isRec(holder) && isStr(holder['checkpoint']) && !ctx.slides.has(holder['checkpoint'])) {
      noteDangling(ctx, `${key}.checkpoint`, holder['checkpoint']);
      if (!ctx.dry) delete holder['checkpoint'];
    }
  }
  walkDangling(slide, ctx);
  ctx.slide = undefined;
}

/**
 * Tira da versão PUBLICADA as referências penduradas (F7 B1; o mesmo critério do `danglingSeverity` da integridade —
 * `format/src/validate/integrity.ts`): `goto`/`call`/`gameOver {slide}` para slide inexistente, os destinos que faltam
 * de um `randomGoto` (sem nenhum, a ação sai), os alvos que faltam de `show`/`hide`, `setText`/`setImage`/`setPos`/
 * `media` com objeto inexistente, o `checkpoint` de módulo/desafio inexistente (sem ele o módulo começa — com ele a ação
 * inteira falharia), e no projeto os redirecionamentos para o que não existe e a capa (`cover.slide`). No jogo, a ação
 * que aponta para o nada FALHA e é ignorada (o runtime registra e segue): o publicado se comporta como o que o jogador
 * veria. Devolve CÓPIAS só do que mudou (o resto é o mesmo objeto) e a lista do que saiu. Era o contorno do editor
 * (`editor/src/publish/sanitize.ts`, pasta-sombra) — agora o build faz (pedido E13 (3)); objetos dos LAYOUTS e os IDs
 * da linhagem (`aliases`) contam como existentes, como na integridade.
 */
export function neutralizeDanglingRefs(
  project: Project,
  sections: readonly SectionFile[],
): { project: Project; sections: SectionFile[]; items: NeutralizedRef[] } {
  const slides = new Set<string>();
  const objects = new Set<string>();
  const known = new Set<string>();
  const addObjects = (list: readonly SceneObjectLike[] | undefined): void => {
    for (const o of list ?? []) {
      objects.add(o.id);
      known.add(o.id);
      for (const a of o.aliases ?? []) known.add(a);
      if (o.kind === 'group') addObjects(o.children);
    }
  };
  for (const s of sections)
    for (const slide of s.slides) {
      slides.add(slide.id);
      addObjects(slide.objects as readonly SceneObjectLike[]);
    }
  for (const l of project.layouts ?? []) addObjects(l.objects as readonly SceneObjectLike[] | undefined);
  const items: NeutralizedRef[] = [];
  const outSections = sections.map((s) => {
    const probe: NeutralizeCtx = { slides, objects: known, items: [], changed: false, dry: true };
    for (const slide of s.slides) neutralizeSlide(slide as unknown as JsonRec, probe);
    if (!probe.changed) return s;
    const copy = structuredClone(s);
    const ctx: NeutralizeCtx = { slides, objects: known, items, changed: false, dry: false };
    for (const slide of copy.slides) neutralizeSlide(slide as unknown as JsonRec, ctx);
    return copy;
  });
  // projeto: ações dos objetos dos layouts (F5), redirecionamentos, capa e (F6) as referências de capítulo
  const probe: NeutralizeCtx = { slides, objects: known, items: [], changed: false, dry: true };
  walkDangling(project.layouts ?? [], probe);
  neutralizeChapters(project.chapters, probe);
  const redirects = project.redirects;
  const redirectGone = (map: Readonly<Record<string, string>> | undefined, have: ReadonlySet<string>): boolean =>
    Object.values(map ?? {}).some((to) => !have.has(to));
  const projectChanged =
    probe.changed ||
    redirectGone(redirects?.slides, slides) ||
    redirectGone(redirects?.objects, objects) ||
    (project.cover?.slide !== undefined && !slides.has(project.cover.slide));
  if (!projectChanged) return { project, sections: outSections, items };
  const p = structuredClone(project);
  const ctx: NeutralizeCtx = { slides, objects: known, items, changed: false, dry: false };
  if (p.layouts) walkDangling(p.layouts, ctx);
  neutralizeChapters(p.chapters, ctx);
  for (const [key, have] of [
    ['slides', slides],
    ['objects', objects],
  ] as const) {
    const map = p.redirects?.[key] as Record<string, string> | undefined;
    if (!map) continue;
    for (const [from, to] of Object.entries(map))
      if (!have.has(to)) {
        noteDangling(ctx, `redirects.${key}`, to);
        delete map[from];
      }
  }
  if (p.cover?.slide !== undefined && !slides.has(p.cover.slide)) {
    noteDangling(ctx, 'cover.slide', p.cover.slide);
    delete p.cover.slide;
  }
  return { project: p, sections: outSections, items };
}

/** O mínimo de um objeto de cena que a coleta de IDs lê (grupo com filhos; `aliases` da F5). */
interface SceneObjectLike {
  readonly id: string;
  readonly kind: string;
  readonly aliases?: readonly string[];
  readonly children?: readonly SceneObjectLike[];
}

const DANGLING_WHAT: Readonly<Record<string, string>> = {
  goto: '"Ir para"',
  call: '"Chamar"',
  gameOver: '"Fim de jogo"',
  randomGoto: '"Ir para slide aleatório"',
  show: '"Mostrar"',
  hide: '"Ocultar"',
  setText: '"Trocar texto"',
  setImage: '"Trocar imagem"',
  setPos: '"Mover"',
  media: '"Mídia"',
  'startModule.checkpoint': 'ponto de volta do minigame',
  'challenge.checkpoint': 'ponto de volta do desafio',
  'module.checkpoint': 'ponto de volta do minigame',
  'redirects.slides': 'redirecionamento de saves',
  'redirects.objects': 'redirecionamento de saves',
  'cover.slide': 'capa do jogo',
  'chapter.hud': 'HUD do capítulo',
};

/** O que saiu da versão publicada, em pt-BR (`"Ir para" → um slide que não existe (ep1.s9)`). */
export function describeNeutralized(n: NeutralizedRef): string {
  const what = DANGLING_WHAT[n.what] ?? n.what;
  const kind =
    n.what.startsWith('redirects.objects') || /^(show|hide|set|media)/.test(n.what) ? 'um objeto' : 'um slide';
  // F6: numa Regra do Capítulo (a ação não mora num slide)
  const where = n.chapter && !n.slide && n.what !== 'chapter.hud' ? ` (Regras do Capítulo ${n.chapter})` : '';
  return `${what}${where} → ${kind} que não existe (${n.target})${n.slide ? ` — no slide ${n.slide}` : ''}`;
}

// ---------------------------------------------------------------------------
// Privacidade dos arquivos publicados
// ---------------------------------------------------------------------------

/** Pasta de usuário (Windows/macOS/Linux/WSL) em qualquer texto. */
const USER_PATH_RE = [
  /\b[A-Za-z]:[\\/]{1,2}(?:Users|Documents and Settings)[\\/]{1,2}[^\\/\s"'<>|]+/i,
  /(?:^|[\s"'=(>:])\/(?:home|Users)\/[^/\s"'<>]+\//,
  /\/mnt\/[a-z]\/Users\//i,
];

/**
 * Procura dados privados num TEXTO publicado: pasta de usuário, a pasta pessoal desta máquina e
 * os trechos extras (`needles`, ex. caminhos dos originais e da pasta `Data` do catálogo). Devolve
 * o motivo (sem repetir o dado inteiro) ou `null`.
 */
export function findPrivateText(text: string, needles: readonly string[] = []): string | null {
  for (const re of USER_PATH_RE) if (re.test(text)) return 'caminho de pasta de usuário';
  const home = homedir();
  if (home.length > 3) {
    const variants = new Set([home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\')]);
    for (const v of variants) if (text.includes(v)) return 'pasta pessoal desta máquina';
  }
  for (const n of needles) {
    if (n.length < 4) continue;
    const variants = new Set([n, n.replaceAll('\\', '/'), n.replaceAll('/', '\\'), n.replaceAll('\\', '\\\\')]);
    for (const v of variants) if (text.includes(v)) return 'caminho de original/dados do catálogo';
  }
  return null;
}

/** Caminhos privados do catálogo (originais e `Data`) de um jogo, para `findPrivateText`. */
export function catalogNeedles(game: CatalogGame | undefined): string[] {
  if (!game) return [];
  const out = new Set<string>();
  for (const s of game.sources) {
    out.add(s.file);
    out.add(dirname(s.file));
  }
  if (game.dataDir) out.add(game.dataDir);
  return [...out];
}
