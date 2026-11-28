/**
 * `vnbobo import <jogo> [--only ep3:1-40] [--no-write] [--keep-drafts]` — catálogo
 * (`local/games.json`) → `importProject` → `local/projects/<jogo>/`. Dono: T11 CLI.
 *
 * Caminho comprovado pelo integrador da onda 1: perfil embutido ou arquivo de perfil, `dataDir` do
 * catálogo (tabelas `.lab`, `Musicas/`), patches privados de `local/projects/<jogo>/patches/*.json`
 * (validados com o nome do arquivo), `write: true`. Depois de gravar, o verificador de fluxo roda
 * sobre o projeto GRAVADO e o resumo vai para `ImportReport.flow` (`import/report.{json,html}`; o
 * HTML ganha os achados por código de `VERIFY_CODES`). Originais: SOMENTE LEITURA (a guarda do
 * `outDir` é do importador; o comando nunca escreve fora de `local/projects/`).
 *
 * Importação PARCIAL (`--only` que não pede todos os capítulos inteiros) vai para
 * `local/projects/<jogo>.parcial/` — a completa (prévia, build, testes com dados reais de outros
 * pacotes) nunca é trocada por uma parcial — e grava o marcador `import/cli.json` (`only`,
 * `keepDrafts`, patches lidos): o `build` RECUSA projeto parcial ou com rascunhos, e `verify`/`report`
 * avisam no topo. Pasta com `editor.json` (o editor gravou ali — EDITOR §8.4): em `state: "owned"` (ou sem
 * estado legível) não é sobrescrita sem `force`; em `"migrating"` reimporta — o importador só regrava
 * `project.json`, `chapters/` e `import/`, então `editor.json` e `patches/` ficam, e as edições do editor
 * (`patches/editor.json`) são reaplicadas como os outros patches (W5, pedido 2 do E02).
 */
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { ChapterId } from '@vnbobo/format';
import { ImportValidationError, importProject, type ImportResult } from '@vnbobo/importer';
import { verifyProject, type VerifyReport } from '@vnbobo/verify';
import { WEB_FONTS } from '@vnbobo/fonts';
import { loadCatalog, type CatalogGame } from '../catalog.ts';
import {
  CLI_CONFIG,
  CliError,
  IMPORT_MARKER_FILE,
  checkPublishable,
  UsageError,
  catalogSources,
  describeSelection,
  displayPath,
  fmtInt,
  fmtMB,
  fmtMs,
  isFullSelection,
  listProjectFiles,
  loadPatchDir,
  parseOnlySpec,
  resolveImportProfile,
  type ImportMarker,
} from '../config.ts';
import { vnboboPaths, projectDir, type VnboboPaths } from '../paths.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { importReportLines, printCliError, verifyTextLines, writeReportFiles } from './report.ts';

export interface ImportGameOptions {
  paths?: VnboboPaths;
  /** Texto do `--only` (ex. `ep3:1-40`). */
  only?: string;
  /** false = só converte e relata (`--no-write`). Padrão true. */
  write?: boolean;
  keepDrafts?: boolean;
  /**
   * Grava mesmo numa pasta com `editor.json` (o trabalho feito no editor ali SE PERDE). Na linha de
   * comando: `--force`.
   */
  force?: boolean;
  log?: (message: string) => void;
  now?: () => Date;
}

export interface ImportGameResult {
  game: CatalogGame;
  result: ImportResult;
  verify: VerifyReport;
  outDir: string;
  /** Nome da pasta em `local/projects/` (`<jogo>` ou `<jogo>.parcial`) = o `<projeto>` dos outros comandos. */
  folder: string;
  written: boolean;
  /** `--only` que não cobre todos os capítulos inteiros. */
  partial: boolean;
  importMs: number;
  verifyMs: number;
  patchFiles: string[];
  profileFrom: string;
  only?: Partial<Record<ChapterId, number[]>>;
  /** Marcador gravado em `import/cli.json` (só com `write`). */
  marker?: ImportMarker;
}

/**
 * Estado do EDITOR numa pasta de projeto (`editor.json`, EDITOR §8.4): `null` = sem `editor.json`;
 * `migrating` = importado em migração (o importador ainda regrava); `owned` = do editor — também quando o
 * arquivo não tem um estado legível (na dúvida, não sobrescrever).
 */
export function editorStateOf(dir: string): 'migrating' | 'owned' | null {
  const file = join(dir, 'editor.json');
  if (!existsSync(file)) return null;
  try {
    const meta = JSON.parse(readFileSync(file, 'utf8')) as { state?: unknown } | null;
    return meta?.state === 'migrating' ? 'migrating' : 'owned';
  } catch {
    return 'owned';
  }
}

/**
 * Importa um jogo do catálogo. Projeto inválido → `ImportValidationError` (nada é gravado);
 * catálogo/perfil/patches inválidos ou pasta do editor → `CliError`; `--only` errado → `UsageError`.
 */
export async function importGame(id: string, opts: ImportGameOptions = {}): Promise<ImportGameResult> {
  const paths = opts.paths ?? vnboboPaths();
  const log = opts.log ?? ((): void => {});
  const now = opts.now ?? ((): Date => new Date());
  const catalog = loadCatalog(paths.catalog);
  const game = catalog[id];
  if (!game)
    throw new UsageError(
      `Jogo "${id}" não está no catálogo (${displayPath(paths.catalog, paths.root)}): ${Object.keys(catalog).join(', ') || 'vazio'}`,
    );
  const chapters = game.sources.map((s) => s.chapter);
  const selection = opts.only !== undefined ? parseOnlySpec(opts.only, chapters) : undefined;
  // `--only` com todos os capítulos inteiros = importação completa (vai para a pasta canônica)
  const partial = selection !== undefined && !isFullSelection(selection, chapters);
  const only = partial ? selection : undefined;
  const { profile, from: profileFrom } = resolveImportProfile(game.profile, dirname(paths.catalog));
  const folder = partial ? `${id}${CLI_CONFIG.partialSuffix}` : id;
  const outDir = projectDir(folder, paths);
  const write = opts.write !== false;
  const editorState = write ? editorStateOf(outDir) : null;
  if (editorState === 'owned' && !opts.force)
    throw new CliError(
      `${displayPath(outDir, paths.root)} foi gravado pelo EDITOR (editor.json, migração concluída): reimportar regrava chapters/ e import/ e o trabalho feito no editor se perderia`,
      [
        'Salve uma cópia do projeto no editor (recomendado) antes de reimportar;',
        `ou apague ${displayPath(join(outDir, 'editor.json'), paths.root)} se quiser mesmo reimportar por cima.`,
      ],
    );
  if (editorState === 'migrating')
    log(
      'Pasta em migração no editor (editor.json "migrating"): editor.json e patches/ ficam; as edições do editor (patches/editor.json) são reaplicadas.',
    );
  // Os patches são do JOGO: a importação parcial usa os mesmos da pasta canônica.
  const patches = loadPatchDir(join(projectDir(id, paths), 'patches'));
  log(
    `Importando ${id} (${game.title}) — perfil ${profileFrom.startsWith('embutido:') ? profile.id : displayPath(profileFrom, paths.root)}, ` +
      `${game.sources.length} capítulo(s), Data: ${game.dataDir ? 'sim' : 'não'}, patches: ${fmtInt(patches.count)} em ${fmtInt(patches.files.length)} arquivo(s)` +
      `${opts.only !== undefined ? `, --only ${opts.only}${partial ? ' (PARCIAL)' : ' (todos os capítulos: completa)'}` : ''}${write ? '' : ' (sem gravar)'}`,
  );
  const t0 = performance.now();
  const result = await importProject({
    projectId: id,
    title: game.title,
    sources: catalogSources(game),
    outDir,
    profile,
    ...(game.dataDir ? { dataDir: game.dataDir } : {}),
    ...(patches.count ? { patches: patches.patchFiles } : {}),
    ...(opts.keepDrafts ? { keepDrafts: true } : {}),
    ...(only ? { only } : {}),
    write,
    log: (m) => log(`  ${m}`),
    ...(opts.now ? { now: opts.now } : {}),
  });
  const importMs = performance.now() - t0;
  // Verificador sobre o que foi GRAVADO (mesmas opções do build); o resumo vai para o relatório.
  const tv = performance.now();
  const verify = verifyProject(result.project, result.sections, {
    ...(write ? { files: listProjectFiles(outDir) } : {}),
    freeFontFamilies: Object.keys(WEB_FONTS),
    ...(opts.now ? { now: opts.now } : {}),
  });
  const verifyMs = performance.now() - tv;
  result.report.flow = verify.summary;
  let marker: ImportMarker | undefined;
  if (write) {
    marker = {
      format: 'novelo-cli-import/1',
      game: id,
      importedAt: now().toISOString(),
      ...(only && opts.only !== undefined
        ? {
            only: opts.only,
            selection: Object.fromEntries(Object.entries(only).map(([c, list]) => [c, list ?? null])),
          }
        : {}),
      ...(opts.keepDrafts ? { keepDrafts: true } : {}),
      patchFiles: patches.files,
    };
    // o `import/` acabou de ser regravado pelo importador: o marcador vai junto com o relatório
    await writeFile(join(outDir, IMPORT_MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`);
    const publish = checkPublishable(outDir, folder, result.project, paths);
    await writeReportFiles(outDir, result.report, {
      verify,
      ...(publish.blockers.length ? { publishBlockers: publish.blockers } : {}),
    });
  }
  return {
    game,
    result,
    verify,
    outDir,
    folder,
    written: write,
    partial,
    importMs,
    verifyMs,
    patchFiles: patches.files,
    profileFrom,
    ...(only ? { only } : {}),
    ...(marker ? { marker } : {}),
  };
}

export const run: CommandRun = async (positionals, values, io) => {
  const [id, ...extra] = positionals;
  if (!id || extra.length) {
    io.err('Uso: vnbobo import <jogo> [--only ep3:1-40] [--no-write] [--keep-drafts] [--force]');
    return 2;
  }
  return importCommand(id, io, {
    ...(typeof values['only'] === 'string' ? { only: values['only'] } : {}),
    write: values['no-write'] !== true,
    keepDrafts: values['keep-drafts'] === true,
    ...(values['force'] === true ? { force: true } : {}),
  });
};

/** Corpo do comando com a saída no terminal (testável). */
export async function importCommand(id: string, io: CliIO, opts: ImportGameOptions = {}): Promise<number> {
  const paths = opts.paths ?? vnboboPaths();
  let r: ImportGameResult;
  try {
    r = await importGame(id, { ...opts, paths, log: (m) => io.out(m) });
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message);
      return 2;
    }
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    if (e instanceof ImportValidationError) {
      io.err(`Erro: projeto importado INVÁLIDO — nada foi gravado (${fmtInt(e.issues.length)} problema(s)):`);
      for (const i of e.issues.slice(0, 30)) io.err(`  ${i.path}: ${i.message}`);
      if (e.issues.length > 30) io.err(`  … e mais ${fmtInt(e.issues.length - 30)}`);
      return 1;
    }
    throw e;
  }
  const { result, verify } = r;
  const slides = result.report.chapters.reduce((n, c) => n + c.slides, 0);
  io.out(
    `${r.written ? 'Gravado' : 'Convertido (NÃO gravado: --no-write)'}: ${fmtInt(slides)} slides em ${fmtInt(result.report.chapters.length)} capítulo(s), ` +
      `${fmtInt(Object.keys(result.project.assets).length)} assets (${fmtMB(result.report.weight.mediaBytes)} de mídia), ` +
      `importação ${fmtMs(r.importMs)}${r.written ? ` → ${displayPath(r.outDir, paths.root)}` : ''}`,
  );
  for (const l of importReportLines(result.report)) io.out(l);
  io.out(`Verificador (${fmtMs(r.verifyMs)}):`);
  for (const l of verifyTextLines(verify, { compact: true, project: result.project })) io.out(`  ${l}`);
  if (verify.issues.some((i) => i.severity === 'error'))
    io.out('  O "vnbobo build" vai RECUSAR este projeto até os erros acima serem corrigidos (patches ou perfil).');
  if (r.partial) {
    io.out(
      `Atenção: importação PARCIAL (${r.marker ? describeSelection(r.marker) : `--only ${opts.only ?? ''}`}) → ${r.written ? displayPath(r.outDir, paths.root) : '(não gravada)'}; ` +
        `a importação completa em ${displayPath(projectDir(id, paths), paths.root)} NÃO foi tocada.`,
    );
    if (r.written)
      io.out(
        `  Conferir: npm run vnbobo -- preview ${r.folder} (ou verify/report ${r.folder}). O build RECUSA projeto parcial ` +
          `(para conferir localmente: VNBOBO_BUILD_ALLOW=partial); rode sem --only antes de publicar.`,
      );
  }
  if (opts.keepDrafts && r.written)
    io.out(
      'Atenção: --keep-drafts manteve rascunhos ocultos inalcançáveis; o build recusa publicar (VNBOBO_BUILD_ALLOW=drafts).',
    );
  if (r.written) io.out(`Relatório: ${displayPath(join(r.outDir, 'import', 'report.html'), paths.root)}`);
  return 0;
}
