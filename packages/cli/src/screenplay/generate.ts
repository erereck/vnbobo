/**
 * `vnbobo roteiro` — a geração (F8_DESENHO §3.1, §3.5–§3.9; ROTEIRO.md §11): lê a pasta do roteiro, compila com o
 * `@vnbobo/screenplay` (puro), avalia as regras (`regras.json`, F8.03b), valida (formato + integridade), roda o
 * Verificar e grava o projeto no `--dir` — imagens copiadas/vinculadas conferidas pelo SHA-256, `patches/*.json`
 * reaplicados ("em migração"), a marca do gerador, os travamentos (só com `--integrar`, sob a trava) e os relatórios.
 * Erro de compilação, de validação ou violação de regra de severidade "erro" = NADA gravado. Dono: F8.03a.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  F5_SLIDE_FIELDS,
  forEachObject,
  FORMAT_ID,
  newUlid,
  NotImplementedError,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Character,
  type LayoutDef,
  type Patch,
  type PatchFile,
  type PatchOp,
  type Project,
  type SectionFile,
  type TrackDef,
  type VariableDef,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { applyPatches, createImportContext, type PatchResult } from '@vnbobo/importer';
import {
  buildReports,
  compileScreenplay,
  evaluateContinuity,
  formatCostumeLine,
  normalizeStage,
  engineRegistry,
  formatDiagnostic,
  formatLocation,
  sceneReferences,
  varName,
  type ParsedScene,
  type CompileResult,
  type ContinuityRules,
  type ContinuityViolation,
  type DirectiveRegistry,
  type SceneIdLock,
  type ScreenplayCatalog,
  type ScreenplayCatalogEntry,
  type ScreenplayConfig,
  type ScreenplayDiagnostic,
} from '@vnbobo/screenplay';
import { verifyProject, type VerifyIssue, type VerifyReport } from '@vnbobo/verify';
import { CliError, listProjectFiles, loadPatchDir, patchStatusLabel, type PatchDir } from '../config.ts';
import { checkSources, placeAssets, ShaCache, textSha256, type PlaceResult } from './assets.ts';
import { acquireFolderLock } from './lock.ts';
import { sectionStructure } from './structure.ts';
import { checkOverwrite, EDITOR_META, MARK_FILE, newMark, patchesDigest } from './mark.ts';
import { generatedPatchStatuses, type GeneratedPatchStatus } from './patch-status.ts';
import { listVnr, readable, readScreenplayFolder, readText, type ScreenplayFolder } from './read.ts';

export interface RoteiroRun {
  /** Pasta do roteiro (absoluta). */
  readonly folder: string;
  /** Pasta do projeto (absoluta). Obrigatória para gravar; `--verificar` e `--proposta` não gravam nela. */
  readonly dir?: string;
  /** Raiz do cache (o SHA-256 das origens). */
  readonly cache?: string;
  /** `--cenas` (IDs de cena). */
  readonly scenes?: readonly string[];
  /** `--capitulos` (IDs de capítulo). */
  readonly chapters?: readonly string[];
  /** `--proposta` (arquivo `.vnr`, absoluto). */
  readonly proposal?: string;
  readonly integrate?: boolean;
  readonly link?: boolean;
  readonly verifyOnly?: boolean;
  /** `--relatorio` (pasta, absoluta). */
  readonly report?: string;
  readonly force?: boolean;
  /** Quem integra (a trava). */
  readonly agent?: string;
  readonly lockWaitMs?: number;
  readonly log?: (line: string) => void;
  /** Registro de diretivas (padrão: o da engine — núcleo + vitrine). */
  readonly registry?: DirectiveRegistry;
  /**
   * `--com-dependencias` (PE03): o projeto gerado é o escopo (ou os capítulos `gerar` ≠ false) MAIS as cenas que ele
   * cita (salto, opção, `visto()`…, recursivo), cada uma no SEU capítulo — capítulo só de dependências vira
   * `launcher`. Não mescla com a geração anterior (o projeto do `--dir` é substituído); os IDs são os da geração inteira.
   */
  readonly withDependencies?: boolean;
}

export interface RoteiroOutcome {
  /** Sem erro (compilação, dados, validação, regras de severidade "erro"). */
  readonly ok: boolean;
  readonly diagnostics: readonly ScreenplayDiagnostic[];
  readonly violations: readonly ContinuityViolation[];
  readonly result?: CompileResult;
  /** O projeto final (com os patches e a mescla do escopo). */
  readonly project?: Project;
  readonly sections?: readonly SectionFile[];
  readonly verify?: VerifyReport;
  /** Arquivos gravados no projeto (relativos, com `/`). */
  readonly written: readonly string[];
  /** Travamentos gravados (relativos à pasta do roteiro). */
  readonly locksWritten: readonly string[];
  /** Relatórios gravados (nomes). */
  readonly reports: readonly string[];
  readonly patches?: readonly PatchResult[];
  readonly assets?: PlaceResult;
  /** IDs provisórios (não vieram do travamento), por tipo. */
  readonly newIds: Readonly<Record<string, number>>;
  readonly timings: Readonly<Record<string, number>>;
  /** O pedido de inclusão (só com `--proposta`). */
  readonly request?: string;
  /** Cenas trazidas pelo `--com-dependencias` (IDs), na ordem em que foram achadas. */
  readonly dependencies?: readonly string[];
  /** Cenas do roteiro que ficaram FORA do projeto gerado (geração parcial: `gerar: false`, `--com-dependencias`). */
  readonly outside?: readonly string[];
}

const posix = (p: string): string => p.replace(/\\/g, '/');
const ms = (t0: number): number => Math.round(performance.now() - t0);

/** Erro de uso do comando (código 2). */
export class RoteiroUsageError extends Error {
  override readonly name = 'RoteiroUsageError';
}

/** O escopo: as cenas que esta geração grava. `null` = tudo o que o roteiro.json marca para gerar. */
function scopeOf(run: RoteiroRun, folder: ScreenplayFolder): { scenes: Set<string>; files: Set<string> } | null {
  if (!run.scenes?.length && !run.chapters?.length) return null;
  const scenes = new Set<string>();
  const files = new Set<string>();
  const fileOf = new Map(folder.scenes.map((s) => [s.id, s.file]));
  for (const id of run.scenes ?? []) {
    scenes.add(id);
    const f = fileOf.get(id);
    if (f) files.add(f);
    else
      for (const src of folder.sources)
        if (
          src.name
            .split('/')
            .pop()
            ?.replace(/\.vnr$/i, '') === id
        )
          files.add(src.name);
  }
  const caps = folder.config?.capitulos ?? [];
  for (const c of run.chapters ?? []) {
    const ch =
      caps.find((x) => x.id === c) ??
      (c === 'cap1' && !caps.length ? { id: 'cap1', cenas: folder.sources.map((s) => s.name) } : undefined);
    if (!ch) throw new RoteiroUsageError(`--capitulos: capítulo "${c}" não existe no roteiro.json`);
    for (const f of ch.cenas) {
      files.add(posix(f));
      const sc = folder.scenes.find((s) => s.file === posix(f));
      if (sc) scenes.add(sc.id);
    }
  }
  for (const id of run.scenes ?? [])
    if (
      !fileOf.has(id) &&
      ![...files].some(
        (f) =>
          f
            .split('/')
            .pop()
            ?.replace(/\.vnr$/i, '') === id,
      )
    )
      throw new RoteiroUsageError(`--cenas: a cena "${id}" não está no roteiro`);
  return { scenes, files };
}

/** `roteiro.json` com a cena proposta inserida depois da cena do `@depois` dela. */
function withProposal(folder: ScreenplayFolder, proposalName: string, after: string): ScreenplayConfig {
  const base: ScreenplayConfig = folder.config?.capitulos?.length
    ? folder.config
    : { ...(folder.config ?? {}), capitulos: [{ id: 'cap1', cenas: listVnr(folder.root) }] };
  const fileOfAfter = folder.scenes.find((s) => s.id === after)?.file;
  let placed = false;
  const capitulos = (base.capitulos ?? []).map((c) => {
    const i = c.cenas.findIndex((f) => posix(f) === fileOfAfter);
    if (i < 0) return c;
    placed = true;
    return { ...c, cenas: [...c.cenas.slice(0, i + 1), proposalName, ...c.cenas.slice(i + 1)] };
  });
  if (!placed) throw new CliError(`--proposta: a cena "${after}" do @depois não está na lista oficial`);
  return { ...base, capitulos };
}

/** Rebaixa um erro de arquivo fora do escopo a aviso (não derruba a geração). */
function demote(d: ScreenplayDiagnostic): ScreenplayDiagnostic {
  return d.severity === 'error' ? { ...d, severity: 'warning', message: `(fora do escopo) ${d.message}` } : d;
}

const PROJECT_FILE = 'project.json';

/** Lê o projeto da geração anterior (para a mescla do escopo). */
function readPrevious(dir: string): { project: Project; sections: Map<string, SectionFile> } {
  const project = JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8')) as Project;
  const sections = new Map<string, SectionFile>();
  for (const ch of project.chapters)
    for (const s of ch.sections) {
      const p = join(dir, s.file);
      if (existsSync(p)) sections.set(`${ch.id}/${s.id}`, JSON.parse(readFileSync(p, 'utf8')) as SectionFile);
    }
  return { project, sections };
}

const unionBy = <T>(key: (x: T) => string, fresh: readonly T[], old: readonly T[]): T[] => {
  const seen = new Set(fresh.map(key));
  return [...fresh, ...old.filter((x) => !seen.has(key(x)))];
};

/** Mescla as seções do escopo sobre a geração anterior (F8_DESENHO §3.6): as de fora ficam como estão. */
function mergeScope(
  result: CompileResult,
  prev: { project: Project; sections: Map<string, SectionFile> },
  inScope: (chapter: string, section: string) => boolean,
): { project: Project; sections: SectionFile[]; kept: Set<string> } {
  const fresh = new Map(result.sections.map((s) => [`${s.chapter}/${s.section}`, s]));
  const sections: SectionFile[] = [];
  /** Slides das seções mantidas como estão (da geração anterior). */
  const kept = new Set<string>();
  // capítulos: os compilados agora, mais os da geração anterior que sumiram da compilação FORA do escopo (um .vnr
  // com erro de sintaxe fora do escopo não derruba a geração: fica a versão anterior)
  const compiledCh = result.project.chapters;
  const chapterList = [...compiledCh];
  for (const old of prev.project.chapters)
    if (!compiledCh.some((c) => c.id === old.id) && old.sections.every((s) => !inScope(old.id, s.id)))
      chapterList.push(old);
  const chapters = chapterList.map((ch) => {
    const oldCh = prev.project.chapters.find((c) => c.id === ch.id);
    const compiledIds = ch.sections.map((s) => s.id);
    const oldIds = oldCh?.sections.map((s) => s.id) ?? [];
    // a ordem: a compilada, com as seções antigas de fora do escopo que sumiram da compilação logo depois da vizinha
    const finalIds = [...compiledIds];
    for (const [i, id] of oldIds.entries()) {
      if (finalIds.includes(id) || inScope(ch.id, id)) continue;
      let pos = 0;
      for (let j = i - 1; j >= 0; j--) {
        const k = finalIds.indexOf(oldIds[j] as string);
        if (k >= 0) {
          pos = k + 1;
          break;
        }
      }
      finalIds.splice(pos, 0, id);
    }
    const secs = finalIds.map((id) => {
      const s = ch.sections.find((x) => x.id === id);
      if (s && inScope(ch.id, id)) {
        const f = fresh.get(`${ch.id}/${id}`);
        if (f) sections.push(f);
        return s;
      }
      const old = oldCh?.sections.find((o) => o.id === id);
      const oldFile = prev.sections.get(`${ch.id}/${id}`);
      if (old && oldFile) {
        sections.push(oldFile);
        for (const sl of oldFile.slides) kept.add(sl.id);
        return old;
      }
      const f = fresh.get(`${ch.id}/${id}`); // cena nova fora do escopo: entra como compilada agora
      if (f) sections.push(f);
      return s as (typeof ch.sections)[number];
    });
    return { ...ch, sections: secs };
  });
  // F8.03a-fix (rodada 3): o começo compilado agora pode ser um slide de ENTRADA que a seção MANTIDA da geração anterior
  // (fora do escopo) não tem — então vale o começo anterior, que está nela (o mesmo para o início do jogo)
  const present = new Set(sections.flatMap((s) => s.slides.map((x) => x.id)));
  const startOf = (now: string, before: string | undefined): string =>
    present.has(now) || before === undefined || !present.has(before) ? now : before;
  const startedChapters = chapters.map((ch) => {
    const before = prev.project.chapters.find((c) => c.id === ch.id)?.start;
    const start = startOf(ch.start, before);
    return start === ch.start ? ch : { ...ch, start };
  });
  const p = result.project;
  const project: Project = {
    ...p,
    start: startOf(p.start, prev.project.start),
    chapters: startedChapters,
    variables: unionBy((v: VariableDef) => v.name, p.variables, prev.project.variables),
    characters: unionBy((c: Character) => c.id, p.characters, prev.project.characters),
    tracks: unionBy((t: TrackDef) => t.id, p.tracks, prev.project.tracks),
    ...(p.layouts || prev.project.layouts
      ? { layouts: unionBy((l: LayoutDef) => l.id, p.layouts ?? [], prev.project.layouts ?? []) }
      : {}),
    assets: Object.fromEntries(
      Object.entries({ ...prev.project.assets, ...p.assets }).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    ),
    ...(p.redirects || prev.project.redirects
      ? { redirects: { slides: { ...(prev.project.redirects?.slides ?? {}), ...(p.redirects?.slides ?? {}) } } }
      : {}),
  };
  return { project, sections, kept };
}

/** Validação do formato + integridade: as mensagens de erro (vazio = válido). */
export function formatErrors(project: Project, sections: readonly SectionFile[]): string[] {
  const out: string[] = [];
  const p = validateProject(JSON.parse(JSON.stringify(project)), ENGINE_ACCEPT);
  if (!p.ok) out.push(...p.errors.map((e) => `project.json ${e.path}: ${e.message}`));
  for (const s of sections) {
    const r = validateSectionFile(JSON.parse(JSON.stringify(s)), ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${s.chapter}/${s.section} ${e.path}: ${e.message}`));
  }
  if (!out.length)
    for (const i of checkProjectIntegrity(project, sections))
      if (i.severity === 'error') out.push(`integridade ${i.path}: ${i.message}`);
  return out;
}

/** Prefixo com que os campos da F5 viajam durante a aplicação dos patches (contorno do Pedido 1). */
const F5_STASH = '__vnbobo_f5_';
const F5_KEYS: ReadonlySet<string> = new Set(F5_SLIDE_FIELDS);

/** Renomeia (ida ou volta) os campos da F5 de todos os slides do rascunho. */
function stashF5(sections: readonly SectionFile[], back: boolean): void {
  for (const sec of sections)
    for (const s of sec.slides) {
      const r = s as unknown as Record<string, unknown>;
      for (const k of F5_SLIDE_FIELDS) {
        const from = back ? `${F5_STASH}${k}` : k;
        if (!Object.hasOwn(r, from)) continue;
        r[back ? k : `${F5_STASH}${k}`] = r[from];
        delete r[from];
      }
    }
}

/** O caminho de um patch de SLIDE que começa num campo da F5 ganha o prefixo (`/line/text` → `/__vnbobo_f5_line/text`). */
function stashPath(path: string): string {
  const first = path.split('/')[1]?.replaceAll('~1', '/').replaceAll('~0', '~');
  return first !== undefined && F5_KEYS.has(first) ? `/${F5_STASH}${path.slice(1)}` : path;
}

export interface PatchesOutcome {
  readonly results: PatchResult[];
  readonly warnings: string[];
  /** Os arquivos de `patches/` (nomes), para a marca. */
  readonly files: string[];
  /** Patches de slides/objetos de seções mantidas da geração anterior (já aplicados nelas): não reaplicados. */
  readonly kept: number;
  /** PE24: os IDs desses patches mantidos (a marca herda a situação deles da geração anterior). */
  readonly keptIds?: ReadonlySet<string>;
  /** PE24: a pasta lida (a situação de cada patch obrigatório vai para a marca). */
  readonly loaded?: PatchDir;
}

/** O patch `id` é de `patches/editor.json` (correção do próprio editor: não bloqueia a publicação)? */
function isEditorPatch(loaded: PatchDir | undefined, id: string): boolean {
  const i = loaded?.files.indexOf(EDITOR_PATCHES_FILE) ?? -1;
  return i >= 0 && (loaded?.patchFiles[i]?.patches.some((p) => p.id === id) ?? false);
}
const EDITOR_PATCHES_FILE = 'editor.json';

/**
 * Reaplica os `patches/*.json` da pasta do projeto (FORMATO §11.2) com a função do importador (`applyPatches`):
 * uma posição ajustada no editor ("em migração") sobrevive às regenerações.
 *
 * CONTORNO (Pedido 1 da F8.03a, no `CONTRACT.md`): o `applyPatches` valida cada slide tocado com a guarda da
 * IMPORTAÇÃO (`IMPORT_GUARD`: campos da F5 RECUSADOS — o importador nunca os gera), mas todo slide do gerador tem
 * `line`/`inherits`/`overrides`/`layout`. Enquanto o importador não aceitar a guarda da engine por opção, os campos da
 * F5 viajam com outro nome DURANTE a aplicação (e os caminhos dos patches de slide que começam neles também) e voltam
 * depois: a semântica de aplicar (operações, `test`, alvos, referências penduradas) continua a do importador, e o
 * projeto inteiro é validado depois, com os campos de volta, antes de qualquer gravação.
 *
 * `keep` = os slides das seções mantidas COMO ESTÃO da geração anterior (escopo): os patches deles já estão no arquivo
 * gravado e não são reaplicados (um `append` repetido duplicaria).
 */
function reapplyPatches(
  dir: string,
  draft: { project: Project; sections: SectionFile[] },
  keep: ReadonlySet<string>,
): PatchesOutcome {
  const loaded = loadPatchDir(join(dir, 'patches'));
  if (!loaded.count) return { results: [], warnings: [], files: loaded.files, kept: 0 };
  const objectSlide = new Map<string, string>();
  if (keep.size)
    for (const sec of draft.sections)
      for (const s of sec.slides)
        if (keep.has(s.id))
          forEachObject(s.objects, (o) => {
            objectSlide.set(o.id, s.id);
          });
  let kept = 0;
  const keptIds = new Set<string>();
  const files: PatchFile[] = loaded.patchFiles.map((f) => ({
    ...f,
    patches: f.patches.flatMap((p): Patch[] => {
      const t = p.target;
      if ((t.kind === 'slide' && keep.has(t.id)) || (t.kind === 'object' && objectSlide.has(t.id))) {
        kept++;
        keptIds.add(p.id);
        return [];
      }
      return t.kind === 'slide'
        ? [{ ...p, ops: p.ops.map((op) => ({ ...op, path: stashPath(op.path) }) as PatchOp) }]
        : [p];
    }),
  }));
  const ctx = createImportContext({
    projectId: draft.project.id,
    title: draft.project.title,
    sources: [],
    profile: { format: 'novelo-profile/1', id: 'roteiro', title: 'roteiro', macros: [], shapes: [] },
    write: false,
  });
  stashF5(draft.sections, false);
  let results: PatchResult[];
  try {
    results = applyPatches(draft, files, () => undefined, ctx);
  } finally {
    stashF5(draft.sections, true);
  }
  const warnings = ctx.warnings.list
    .filter((w) => w.code !== 'patch.applied')
    .map((w) => `${w.code}: ${w.message.replaceAll(F5_STASH, '')}`);
  return { results, warnings, files: loaded.files, kept, keptIds, loaded };
}

/**
 * F8_DESENHO §3.1: o SHA-256 do catálogo é CONFERIDO quando existe (o `--catalogar` sempre o grava). Num
 * `catalogo.json` escrito à mão SEM ele, a CLI calcula o da origem (pelo cache por tamanho + data — a cópia confere
 * os bytes de novo) e o compilador recebe o catálogo completo: o ID do asset sai do SHA-256. Entrada `ausente`, sem
 * `arquivo`, fora da pasta ou com a origem ilegível fica como está (o compilador acusa a falta do SHA-256; a cópia, a
 * origem). Um `sha256` escrito (mesmo inválido) nunca é trocado: é ele que se confere.
 */
export function fillCatalogSha(
  folder: string,
  catalog: ScreenplayCatalog,
  cache: ShaCache,
  readRoot: string = folder,
): { catalog: ScreenplayCatalog; filled: string[] } {
  const images = catalog.imagens;
  if (!images) return { catalog, filled: [] };
  const filled: string[] = [];
  const out: Record<string, ScreenplayCatalogEntry> = {};
  for (const [alias, e] of Object.entries(images)) {
    out[alias] = e;
    if (!e || typeof e !== 'object' || e.sha256 !== undefined || e.ausente === true) continue;
    if (typeof e.arquivo !== 'string' || !readable(folder, readRoot, e.arquivo)) continue;
    try {
      out[alias] = { ...e, sha256: cache.sha(e.arquivo).sha };
      filled.push(alias);
    } catch {
      /* origem ilegível: o compilador acusa a falta do SHA-256 */
    }
  }
  return filled.length ? { catalog: { ...catalog, imagens: out }, filled: filled.sort() } : { catalog, filled };
}

/**
 * PE03 (`--com-dependencias`): o `roteiro.json` adaptado — os capítulos com as cenas do escopo (ou de `gerar` ≠
 * false) e as cenas que elas citam, recursivamente, cada uma no SEU capítulo (o ID do capítulo não muda: os IDs de
 * slide são os da geração inteira). Capítulo que só tem dependências entra como `launcher` (fora da lista nativa e do
 * Continuar).
 */
function withDependencies(
  folder: ScreenplayFolder,
  scope: { scenes: Set<string>; files: Set<string> } | null,
): { config: ScreenplayConfig; dependencies: string[] } {
  const caps: readonly { id: string; cenas: readonly string[]; gerar?: boolean; tipo?: string }[] = folder.config
    ?.capitulos?.length
    ? folder.config.capitulos
    : [{ id: 'cap1', cenas: folder.sources.map((s) => s.name).sort() }];
  const base = new Set<string>();
  if (scope) for (const f of scope.files) base.add(posix(f));
  else for (const c of caps) if (c.gerar !== false) for (const f of c.cenas) base.add(posix(f));
  const byId = new Map<string, ParsedScene>();
  for (const s of folder.scenes) {
    byId.set(s.id, s);
    if (!byId.has(s.id.toLowerCase())) byId.set(s.id.toLowerCase(), s);
  }
  const byFile = new Map(folder.scenes.map((s) => [s.file, s]));
  const included = new Set(base);
  const dependencies: string[] = [];
  const queue = [...base].map((f) => byFile.get(f)).filter((s): s is ParsedScene => !!s);
  while (queue.length) {
    const s = queue.shift() as ParsedScene;
    for (const id of sceneReferences(s)) {
      const dep = byId.get(id) ?? byId.get(id.toLowerCase());
      if (!dep || included.has(dep.file)) continue;
      included.add(dep.file);
      dependencies.push(dep.id);
      queue.push(dep);
    }
  }
  const capitulos = caps.flatMap((c) => {
    const cenas = c.cenas.filter((f) => included.has(posix(f)));
    if (!cenas.length) return [];
    const own = c.cenas.some((f) => base.has(posix(f)));
    return [
      {
        ...c,
        ...(folder.config?.capitulos?.length ? {} : { titulo: folder.name }),
        cenas,
        gerar: true,
        ...(own ? {} : { tipo: 'launcher' as const }),
      },
    ];
  });
  return { config: { ...(folder.config ?? {}), capitulos } as ScreenplayConfig, dependencies };
}

/** Variáveis ESCRITAS pelas cenas de fora do projeto gerado (`@var`, atribuições das opções) — PE12. */
function writesOf(scenes: readonly ParsedScene[]): string[] {
  const out = new Set<string>();
  for (const s of scenes)
    for (const n of s.nodes) {
      if (n.kind === 'option') for (const a of n.assigns) out.add(varName(a.name));
      else if (n.kind === 'directive' && n.name === 'var') {
        const m = /^(?:local\s+)?([A-Za-z_][A-Za-z0-9_.]*)\s*(?:\+=|-=|=)/.exec(n.rest.trim());
        if (m) out.add(varName(m[1] as string));
      }
    }
  return [...out].sort();
}

const OUTSIDE_LOGIC: ReadonlySet<string> = new Set(['logic.conditionConstant', 'logic.varNeverWritten']);

/**
 * PE12: numa geração PARCIAL, os avisos de lógica de variáveis escritas fora do projeto gerado (ou declaradas no
 * `roteiro.json`) viram INFORMATIVOS marcados "(fora do escopo)" — nunca somem calados. O Verificar roda de novo
 * contando essas variáveis como escritas; o que sumir na 2ª rodada é o que muda de classe.
 */
function reclassifyOutside(
  report: VerifyReport,
  rerun: (writes: string[]) => VerifyReport,
  writes: readonly string[],
): VerifyReport {
  if (!writes.length || !report.issues.some((i) => OUTSIDE_LOGIC.has(i.code))) return report;
  const key = (i: VerifyIssue): string =>
    [i.code, i.slideId ?? '', i.objectId ?? '', i.path ?? '', i.message].join('|');
  const still = new Set(rerun([...writes]).issues.map(key));
  const issues = report.issues.map((i) =>
    OUTSIDE_LOGIC.has(i.code) && !still.has(key(i))
      ? { ...i, severity: 'info' as const, message: `(fora do escopo) ${i.message}` }
      : i,
  );
  return { ...report, issues };
}

/** O pedido de inclusão de uma cena proposta (para quem é dono do `roteiro.json`). */
function inclusionRequest(
  proposalName: string,
  sceneId: string,
  after: string,
  chapter: string,
  out: CompileResult,
): string {
  const s = out.scenes.find((x) => x.id === sceneId);
  return [
    `# Pedido de inclusão: cena \`${sceneId}\``,
    '',
    `- Arquivo: \`${proposalName}\``,
    `- Posição: no capítulo \`${chapter}\`, logo depois de \`${after}\` (\`@depois ${after}\`)`,
    `- Caixas: ${s ? s.counts.falas + s.counts.narracoes : 0} (${s?.counts.falas ?? 0} falas, ${s?.counts.narracoes ?? 0} narrações), ${s?.counts.menus ?? 0} menu(s), ${s?.words ?? 0} palavras`,
    `- Imagens: ${s?.images.join(', ') || '—'}`,
    '',
    'No `roteiro.json`, acrescente na lista `cenas` do capítulo:',
    '',
    '```json',
    `"${proposalName}"`,
    '```',
    '',
    'A cena foi compilada e verificada com as regras de continuidade na posição acima; nada foi gravado no projeto',
    'oficial nem nos travamentos.',
    '',
  ].join('\n');
}

/** Gera (ou só verifica) o projeto a partir da pasta do roteiro. */
export async function generateFromScreenplay(run: RoteiroRun): Promise<RoteiroOutcome> {
  const log = run.log ?? ((): void => {});
  const timings: Record<string, number> = {};
  const t0 = performance.now();
  if (run.proposal && run.integrate)
    throw new RoteiroUsageError('--proposta não grava travamentos: não use com --integrar');
  if (run.proposal && (run.scenes?.length || run.chapters?.length))
    throw new RoteiroUsageError('--proposta não combina com --cenas/--capitulos');
  if (run.scenes?.length && run.chapters?.length) throw new RoteiroUsageError('use --cenas OU --capitulos');
  if (run.proposal && run.withDependencies)
    throw new RoteiroUsageError('--proposta não combina com --com-dependencias');
  const writes = !run.verifyOnly && !run.proposal;
  if (writes && !run.dir) throw new RoteiroUsageError('falta --dir <pasta-do-projeto> (onde gravar o projeto gerado)');
  const release = run.integrate
    ? await acquireFolderLock(run.folder, {
        agent: run.agent ?? 'vnbobo',
        ...(run.lockWaitMs !== undefined ? { waitMs: run.lockWaitMs } : {}),
        log,
      })
    : (): void => {};
  try {
    // --- leitura -----------------------------------------------------------------------------------------
    let proposalName: string | undefined;
    if (run.proposal) {
      if (!existsSync(run.proposal)) throw new CliError('--proposta: o arquivo não existe');
      const rel = relative(run.folder, run.proposal);
      proposalName =
        rel.startsWith('..') || rel.includes(':')
          ? posix(run.proposal.split(/[\\/]/).pop() ?? 'proposta.vnr')
          : posix(rel);
    }
    const tr = performance.now();
    let folder = readScreenplayFolder(run.folder, run.proposal ? { extraVnr: [run.proposal] } : {});
    timings['ler'] = ms(tr);
    let config = folder.config;
    let proposalScene: string | undefined;
    let proposalAfter: string | undefined;
    if (run.proposal && proposalName) {
      const ps = folder.scenes.find((s) => s.file === proposalName);
      if (!ps) {
        const d = folder.parseDiagnostics.get(proposalName) ?? [];
        return failed(
          d.length
            ? [...d]
            : [{ severity: 'error', code: 'roteiro.proposta', message: 'a cena proposta não pôde ser lida' }],
        );
      }
      proposalScene = ps.id;
      const depois = ps.nodes.find((n) => n.kind === 'directive' && n.name === 'depois');
      const after = depois?.kind === 'directive' ? depois.args.find((a) => a.kind === 'word')?.value : undefined;
      if (!after)
        return failed([
          {
            severity: 'error',
            code: 'roteiro.proposta',
            message: 'a cena proposta precisa de "@depois <cena>" no cabeçalho (a posição dela)',
            at: ps.at,
          },
        ]);
      proposalAfter = after;
      config = withProposal(folder, proposalName, after);
      folder = { ...folder, config };
    }
    let scope = scopeOf(run, folder);
    // PE03: com --com-dependencias, o roteiro.json adaptado (escopo + citadas) e SEM mescla com a geração anterior
    let dependencies: string[] | undefined;
    let generatedFiles: Set<string> | undefined;
    if (run.withDependencies) {
      const adapted = withDependencies(folder, scope);
      config = adapted.config;
      folder = { ...folder, config };
      dependencies = adapted.dependencies;
      generatedFiles = new Set((config.capitulos ?? []).flatMap((c) => c.cenas.map((f) => posix(f))));
      scope = null;
    }
    // PE05: o que fica FORA da geração (capítulo gerar: false, ou fora do adaptado) — erro de análise vira aviso
    const inScopeFile = (file: string | undefined): boolean =>
      generatedFiles
        ? file !== undefined && generatedFiles.has(file)
        : (!scope || (file !== undefined && scope.files.has(file))) &&
          (file === undefined || !folder.notGenerated.has(file));

    const diagnostics: ScreenplayDiagnostic[] = [...folder.dataDiagnostics];
    for (const [file, list] of folder.parseDiagnostics)
      diagnostics.push(...(inScopeFile(file) ? list : list.map(demote)));

    // SHA-256 das origens por tamanho + data (F8_DESENHO §3.8); o catálogo escrito à mão sem SHA-256 o ganha aqui
    const cache = new ShaCache(run.folder, run.cache);
    const catalog = folder.catalog ? fillCatalogSha(run.folder, folder.catalog, cache, folder.readRoot) : undefined;
    if (catalog?.filled.length)
      diagnostics.push({
        severity: 'info',
        code: 'dados.catalogoSha',
        message: `${catalog.filled.length} imagem(ns) sem SHA-256 no ${folder.catalogFile}: calculado da origem (${catalog.filled.slice(0, 5).join(', ')}${catalog.filled.length > 5 ? '…' : ''}); o --catalogar o grava`,
        at: { file: folder.catalogFile, line: 1, column: 1 },
      });

    // --- compilação ----------------------------------------------------------------------------------------
    const tc = performance.now();
    const result = compileScreenplay({
      scenes: folder.scenes,
      ...(config ? { config } : {}),
      ...(catalog ? { catalog: catalog.catalog } : {}),
      ...(folder.cast ? { cast: folder.cast } : {}),
      stage: folder.stage,
      locks: folder.locks,
      projectId: folder.name,
      title: folder.name,
      registry: run.registry ?? engineRegistry(),
    });
    timings['compilar'] = ms(tc);
    if (!folder.catalog)
      diagnostics.push({
        severity: 'error',
        code: 'dados.catalogo',
        message: `sem ${folder.catalogFile}: rode "vnbobo roteiro <pasta-do-roteiro> --catalogar <pasta-de-imagens>"`,
        at: { file: folder.catalogFile, line: 1, column: 1 },
      });
    // as cenas do roteiro que ficaram fora do projeto (gerar: false, --com-dependencias)
    const compiledScenes = new Set(result.scenes.map((s) => s.id));
    const outsideScenes = folder.scenes.filter((s) => !compiledScenes.has(s.id));
    const outsideIds = new Set(outsideScenes.map((s) => s.id));
    const hint = (d: ScreenplayDiagnostic): ScreenplayDiagnostic => {
      // PE03: alvo/função que cita uma cena que existe no roteiro mas não entra na geração → a mensagem cita a opção
      if (d.severity !== 'error' || (d.code !== 'roteiro.alvo' && d.code !== 'roteiro.expressao')) return d;
      const cited = [...d.message.matchAll(/["(]([A-Za-z0-9][A-Za-z0-9_-]*)[#")]/g)].map((m) => m[1] as string);
      const out = cited.find((id) => outsideIds.has(id));
      return out
        ? {
            ...d,
            message: `${d.message} — a cena ${out} existe no roteiro mas não entra nesta geração: use --com-dependencias`,
          }
        : d;
    };
    for (const d of result.diagnostics) diagnostics.push(hint(inScopeFile(d.at?.file) || !d.at ? d : demote(d)));

    // --- regras de continuidade (F8.03b) -----------------------------------------------------------------------
    let violations: ContinuityViolation[] = [];
    let costumeReport: Record<string, string> = {};
    if (folder.rules !== undefined) {
      const trl = performance.now();
      try {
        // pedido 1 da F8.03b: as marcas `@meta troca=` (scenes), a ordem de TODAS as cenas (escopo parcial), o nome
        // do arquivo das regras e as camadas do palco
        const continuity = evaluateContinuity(
          result.frames,
          folder.rules as ContinuityRules,
          folder.catalog ?? {},
          folder.cast ?? {},
          {
            scenes: result.scenes,
            sceneOrder: folder.scenes.map((s) => s.id),
            rulesFile: folder.rulesFile,
            layers: normalizeStage(folder.stage, () => {}).layers,
          },
        );
        violations = [...continuity.violations];
        costumeReport = { 'figurino.txt': formatCostumeLine(continuity.costume) + '\n' };
      } catch (e) {
        if (!(e instanceof NotImplementedError)) throw e;
        diagnostics.push({
          severity: 'warning',
          code: 'regras.pendente',
          message: 'regras.json não avaliado: o avaliador de continuidade ainda não existe (F8.03b)',
        });
      }
      timings['regras'] = ms(trl);
      // com escopo: só as violações das cenas do escopo; os problemas do próprio regras.json (sem cena) ficam
      if (scope) violations = violations.filter((v) => v.scene === '' || inScopeFile(v.at.file));
    }

    // --- projeto final (mescla do escopo) ------------------------------------------------------------------------
    let project = result.project;
    let sections: SectionFile[] = [...result.sections];
    let keptSlides = new Set<string>();
    const sceneSection = new Map(result.scenes.map((s) => [s.id, `${s.chapter}/${s.section}`]));
    const scopeSections = scope
      ? new Set([...scope.scenes].map((id) => sceneSection.get(id)).filter((x): x is string => !!x))
      : null;
    if (scope && writes) {
      const dir = run.dir as string;
      const markPath = join(dir, MARK_FILE);
      if (!existsSync(join(dir, PROJECT_FILE)) || !existsSync(markPath))
        return failed([
          {
            severity: 'error',
            code: 'roteiro.escopo',
            message:
              'sem geração anterior no --dir: gere o projeto inteiro primeiro (sem --cenas/--capitulos) ou use --com-dependencias (o escopo e as cenas que ele cita, sem mescla)',
          },
        ]);
      const prev = readPrevious(dir);
      const merged = mergeScope(result, prev, (c, s) => scopeSections?.has(`${c}/${s}`) ?? true);
      project = merged.project;
      sections = merged.sections;
      keptSlides = merged.kept;
    }

    // --- patches do editor ("em migração", FORMATO §11.2): ANTES da validação, como na importação ------------------------
    let patched: PatchesOutcome = { results: [], warnings: [], files: [], kept: 0 };
    if (run.dir && !run.proposal && existsSync(join(run.dir, 'patches'))) {
      const tp = performance.now();
      const draft = { project: structuredClone(project), sections: structuredClone(sections) };
      patched = reapplyPatches(run.dir, draft, keptSlides);
      project = draft.project;
      sections = draft.sections;
      timings['patches'] = ms(tp);
      if (patched.results.length) {
        const applied = patched.results.filter((r) => r.status === 'applied').length;
        log(
          `Patches reaplicados: ${applied} de ${patched.results.length}${patched.kept ? ` (+${patched.kept} já nas seções mantidas)` : ''}` +
            `${patched.warnings.length ? ` — ${patched.warnings.length} aviso(s)` : ''}.`,
        );
        for (const w of patched.warnings.slice(0, 20)) log(`  ${w}`);
      }
      // PE24: patch obrigatório que não aplicou bloqueia a publicação (a marca registra a situação) — avisa aqui
      const failedPatches = patched.results.filter(
        (r) => r.status !== 'applied' && !isEditorPatch(patched.loaded, r.id),
      );
      if (failedPatches.length) {
        log(
          `Aviso: ${failedPatches.length} patch(es) de patches/ NÃO aplicado(s) — a publicação (build/verify) fica bloqueada até corrigir e gerar de novo:`,
        );
        for (const r of failedPatches.slice(0, 20))
          log(`  ${r.id}: ${patchStatusLabel(r.status)}${r.detail ? ` — ${r.detail}` : ''}`);
      }
    }

    // --- validação, regras e o Verificar ---------------------------------------------------------------------------
    const tv = performance.now();
    const problems = formatErrors(project, sections);
    timings['validar'] = ms(tv);
    for (const p of problems) diagnostics.push({ severity: 'error', code: 'formato', message: p });
    const ruleErrors = violations.filter((v) => v.severity === 'erro');
    const hasErrors = diagnostics.some((d) => d.severity === 'error') || ruleErrors.length > 0;
    let verify: VerifyReport | undefined;
    // o Verificar em memória só quando NADA vai ser gravado (com gravação, ele roda uma vez, sobre o disco)
    // PE12: numa geração parcial, as variáveis escritas pelas cenas de fora (ou declaradas no roteiro.json)
    const outsideWrites = outsideScenes.length
      ? [...new Set([...writesOf(outsideScenes), ...(config?.variaveis ?? []).map((v) => v.name)])].sort()
      : [];
    if (!problems.length && (hasErrors || !writes)) {
      const tf = performance.now();
      const opts = { freeFontFamilies: Object.keys(WEB_FONTS) };
      verify = reclassifyOutside(
        verifyProject(project, sections, opts),
        (w) => verifyProject(project, sections, { ...opts, scriptVars: { reads: [], writes: w } }),
        outsideWrites,
      );
      timings['verificar'] = ms(tf);
    }
    const newIds: Record<string, number> = {};
    for (const n of result.newIds) if (!scope || scope.scenes.has(n.scene)) newIds[n.kind] = (newIds[n.kind] ?? 0) + 1;
    const base = {
      diagnostics,
      violations,
      result,
      project,
      sections,
      ...(verify ? { verify } : {}),
      newIds,
      timings,
      ...(dependencies ? { dependencies } : {}),
      ...(outsideScenes.length ? { outside: outsideScenes.map((s) => s.id) } : {}),
    };

    if (hasErrors || run.verifyOnly) {
      const reports = !hasErrors && run.report ? writeReports(run.report, result, costumeReport) : [];
      timings['total'] = ms(t0);
      return { ok: !hasErrors, written: [], locksWritten: [], reports, ...base };
    }

    // --- cena proposta: relatórios e o pedido, nada no projeto nem no travamento ---------------------------------------
    if (run.proposal && proposalName && proposalScene && proposalAfter) {
      const chapter =
        (config?.capitulos ?? []).find((c) => c.cenas.some((f) => posix(f) === proposalName))?.id ?? 'cap1';
      const request = inclusionRequest(proposalName, proposalScene, proposalAfter, chapter, result);
      const reports = run.report
        ? writeReports(run.report, result, { ...costumeReport, 'pedido-de-inclusao.md': request })
        : [];
      timings['total'] = ms(t0);
      return { ok: true, written: [], locksWritten: [], reports, request, ...base };
    }

    // --- gravação -----------------------------------------------------------------------------------------------------
    const dir = run.dir as string;
    const tw = performance.now();
    mkdirSync(dir, { recursive: true });
    const draft = { project, sections };
    const roteiroId = project.id;
    // SHA-256 por tamanho + data (F8_DESENHO §3.8): o da ORIGEM (`cache`, criado antes da compilação) e o dos
    // arquivos do PROJETO (a conferência do "em migração" e das cópias não relê as imagens numa regeneração sem mudança)
    const projectShas = new ShaCache(dir, run.cache);
    // a guarda de estrutura: os IDs de slide/objeto que ESTA geração grava, por arquivo de seção (já com os patches)
    const structure = sectionStructure(draft.project, draft.sections);
    const guard = checkOverwrite(
      dir,
      roteiroId,
      patchesDigest(dir, patched.files),
      run.force === true,
      projectShas,
      structure,
    );
    const placeOpts = {
      folder: run.folder,
      readRoot: folder.readRoot,
      projectDir: dir,
      link: run.link === true,
      cache,
      projectCache: projectShas,
    };
    checkSources(result.assets, placeOpts);
    const placed = placeAssets(result.assets, placeOpts);
    for (const w of placed.warnings) log(`Aviso: ${w}`);
    cache.save();
    // os arquivos do projeto
    const files = new Map<string, string>();
    files.set(PROJECT_FILE, serializeDocument(draft.project));
    for (const s of draft.sections) {
      const sec = draft.project.chapters.find((c) => c.id === s.chapter)?.sections.find((x) => x.id === s.section);
      files.set(sec?.file ?? `chapters/${s.chapter}/${s.section}.json`, serializeDocument({ ...s, format: FORMAT_ID }));
    }
    const arquivos: Record<string, string> = {};
    const written: string[] = [];
    for (const [rel, text] of files) {
      const abs = join(dir, rel);
      const sha = textSha256(text);
      // o que já está no disco confere pelo SHA-256 (tamanho + data no cache): uma regeneração sem mudança não relê
      // os arquivos do projeto (correção final da F8.03a — a etapa "gravar" relia e comparava o texto de todos)
      const same = projectShas.stat(rel) !== null && projectShas.sha(rel).sha === sha;
      if (!same) {
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, text);
        projectShas.remember(rel, sha);
        written.push(rel);
      }
      arquivos[rel] = sha;
    }
    const shaOfFile = new Map(Object.values(result.assets).map((a) => [a.file, a.image.sha256 as string]));
    for (const f of placed.files) arquivos[f] = shaOfFile.get(f) ?? projectShas.sha(f).sha;
    // o que a geração anterior gravou e esta não grava mais: sai (só o que é do gerador, pela marca)
    for (const old of Object.keys(guard.mark?.arquivos ?? {}))
      if (!Object.hasOwn(arquivos, old) && existsSync(join(dir, old)))
        try {
          unlinkSync(join(dir, old));
          written.push(`-${old}`);
        } catch {
          /* fica; o Verificar não o lê */
        }
    if (!existsSync(join(dir, EDITOR_META))) {
      writeFileSync(
        join(dir, EDITOR_META),
        `${JSON.stringify({ editedBy: 'novelo-editor', version: 1, uid: newUlid(), state: 'migrating' }, null, 2)}\n`,
      );
      written.push(EDITOR_META);
    }
    const patchStatuses: GeneratedPatchStatus[] = generatedPatchStatuses(
      patched.loaded,
      patched.results,
      patched.keptIds ?? new Set(),
      guard.mark?.situacaoPatches,
    );
    const mark = newMark(
      roteiroId,
      arquivos,
      patchesDigest(dir, patched.files),
      placed.linkedFiles,
      structure,
      patchStatuses,
    );
    const markText = `${JSON.stringify(mark, null, 2)}\n`;
    if (!existsSync(join(dir, MARK_FILE)) || readFileSync(join(dir, MARK_FILE), 'utf8') !== markText) {
      writeFileSync(join(dir, MARK_FILE), markText);
      written.push(MARK_FILE);
    }
    projectShas.save();
    timings['gravar'] = ms(tw);
    // os travamentos (só --integrar, sob a trava)
    const locksWritten: string[] = [];
    if (run.integrate)
      for (const [scene, lock] of Object.entries(result.locks) as [string, SceneIdLock][]) {
        if (scope && !scope.scenes.has(scene)) continue;
        const p = folder.lockPaths.get(scene);
        if (!p) continue;
        const text = `${JSON.stringify(lock, null, 2)}\n`;
        if (!existsSync(p) || readText(p) !== text) {
          writeAtomic(p, text);
          locksWritten.push(posix(relative(run.folder, p)));
        }
      }
    // o Verificar sobre o que foi GRAVADO (assets no disco)
    const tf = performance.now();
    const diskOpts = { files: listProjectFiles(dir), freeFontFamilies: Object.keys(WEB_FONTS) };
    const verifyDisk = reclassifyOutside(
      verifyProject(draft.project, draft.sections, diskOpts),
      (w) => verifyProject(draft.project, draft.sections, { ...diskOpts, scriptVars: { reads: [], writes: w } }),
      outsideWrites,
    );
    timings['verificar'] = ms(tf);
    const reports = run.report ? writeReports(run.report, result, costumeReport) : [];
    timings['total'] = ms(t0);
    return {
      ...base,
      ok: true,
      project: draft.project,
      sections: draft.sections,
      verify: verifyDisk,
      written,
      locksWritten,
      reports,
      patches: patched.results,
      assets: placed,
    };

    function failed(d: ScreenplayDiagnostic[]): RoteiroOutcome {
      timings['total'] = ms(t0);
      return {
        ok: false,
        diagnostics: d,
        violations: [],
        written: [],
        locksWritten: [],
        reports: [],
        newIds: {},
        timings,
      };
    }
  } finally {
    release();
  }
}

/**
 * Grava `text` em `path` de uma vez: num temporário ao lado (`<arquivo>.tmp-<pid>`) e depois renomeia — como as cópias
 * das imagens (`placeAssets`). Uma geração SEM `--integrar` (que não pega a trava) lê os `<cena>.ids.json` ao mesmo
 * tempo; com a gravação no lugar, ela podia ver um JSON truncado. No Windows a renomeação falha (EPERM/EBUSY/EACCES)
 * enquanto alguém está com o destino aberto: tenta de novo por até ~2 s.
 */
export function writeAtomic(path: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  for (let attempt = 0; ; attempt++)
    try {
      renameSync(tmp, path);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? '';
      if (attempt >= 40 || !['EPERM', 'EBUSY', 'EACCES'].includes(code)) {
        try {
          unlinkSync(tmp);
        } catch {
          /* o temporário fica; não é lido por ninguém */
        }
        throw e;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
}

/** Grava os relatórios (`cenas.csv`, `imagens.json`, `menus.json` e extras) — nunca com caminho do PC. */
function writeReports(dir: string, result: CompileResult, extra: Record<string, string> = {}): string[] {
  mkdirSync(dir, { recursive: true });
  const all = { ...buildReports(result), ...extra };
  for (const [name, text] of Object.entries(all)) writeFileSync(join(dir, name), text);
  return Object.keys(all).sort();
}

/** Linhas de diagnóstico para o terminal (erros e avisos; notas só contadas). */
export function diagnosticLines(diags: readonly ScreenplayDiagnostic[], max = 200): string[] {
  const shown = diags.filter((d) => d.severity !== 'info');
  const lines = shown.slice(0, max).map(formatDiagnostic);
  if (shown.length > max) lines.push(`… e mais ${shown.length - max}`);
  const notes = diags.length - shown.length;
  if (notes) lines.push(`(${notes} nota(s) — use --relatorio para o detalhe)`);
  return lines;
}

/** Uma violação de regra numa linha. */
export const violationLine = (v: ContinuityViolation): string =>
  `${formatLocation(v.at)}: ${v.severity} [regra ${v.rule}] ${v.reason}${v.scene ? ` (cena ${v.scene})` : ''}`;

/** Caminho absoluto a partir da pasta de quem chamou. */
export const absFrom = (cwd: string, p: string): string => resolve(cwd, p);
