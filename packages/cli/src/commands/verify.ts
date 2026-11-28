/**
 * `vnbobo verify <projeto> [--json]` — verificador de fluxo e checagens estáticas
 * (`@vnbobo/verify`) sobre o projeto GRAVADO em `local/projects/<projeto>/`.
 * Saída legível (resumo, capítulos, achados por código com exemplos) ou JSON (`--json`).
 * Código de saída 1 se houver ERRO (o mesmo critério que bloqueia o `vnbobo build`): erro do
 * verificador (`hasBlockingIssues`) ou erro de integridade do projeto. O que mais impede a
 * PUBLICAÇÃO (importação parcial, `--keep-drafts`, patch obrigatório não aplicado —
 * `checkPublishable`) aparece no TOPO da saída e em `publish` no JSON, sem mudar o código de saída
 * (o fluxo de uma importação parcial é verificável; quem recusa publicar é o `build`). Dono: T11 CLI.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { JsonValue, TableId } from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject, type VerifyReport } from '@vnbobo/verify';
import {
  CliError,
  checkPublishable,
  fmtMs,
  formatIntegrityIssue,
  listProjectFiles,
  loadProjectDir,
  type LoadedProject,
} from '../config.ts';
import { vnboboPaths, projectDir, type VnboboPaths } from '../paths.ts';
import { locateForCommand } from '../project-dir.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { printCliError, publishBlockerLines, verifyTextLines } from './report.ts';

export interface VerifyRun {
  report: VerifyReport;
  ms: number;
  /** Erro do verificador OU de integridade: o build recusa. */
  blocking: boolean;
}

/**
 * F6 (Pedido 3 da L03, W13 onda 1): as tabelas `data/<id>.json` lidas do disco para o verificador conferir os itens
 * (`logic.itemUnknown`) e os tipos das colunas (`logic.tableType`). Sem `scriptVars`: com script, o padrão `'any'`
 * desliga as regras de variável (o certo para a CLI). Tabela que não abre fica de fora (o arquivo ausente/inválido é
 * da integridade e do build).
 */
export function projectTables(loaded: Pick<LoadedProject, 'dir' | 'project'>): Record<TableId, JsonValue> {
  const out: Record<TableId, JsonValue> = {};
  for (const t of loaded.project.tables) {
    try {
      out[t.id] = JSON.parse(readFileSync(join(loaded.dir, t.file), 'utf8')) as JsonValue;
    } catch {
      // fica de fora: o verificador só não confere os itens/tipos dela
    }
  }
  return out;
}

/**
 * Roda o verificador com as opções do build: arquivos que existem na pasta (`asset.missing`), as
 * famílias de fonte LIVRES disponíveis (`font.unlicensed`) e as tabelas (F6).
 */
export function verifyLoaded(loaded: LoadedProject, opts: { now?: () => Date } = {}): VerifyRun {
  const t0 = performance.now();
  const report = verifyProject(loaded.project, loaded.sections, {
    files: listProjectFiles(loaded.dir),
    tables: projectTables(loaded),
    freeFontFamilies: Object.keys(WEB_FONTS),
    ...(opts.now ? { now: opts.now } : {}),
  });
  const ms = performance.now() - t0;
  return { report, ms, blocking: hasBlockingIssues(report) || loaded.integrityErrors.length > 0 };
}

export interface VerifyCommandOptions {
  paths?: VnboboPaths;
  json?: boolean;
  now?: () => Date;
}

/** Corpo do comando (testável): devolve o código de saída. */
export async function verifyCommand(id: string, io: CliIO, opts: VerifyCommandOptions = {}): Promise<number> {
  const paths = opts.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  let loaded: LoadedProject;
  const t0 = performance.now();
  try {
    loaded = loadProjectDir(dir);
  } catch (e) {
    if (e instanceof CliError) {
      if (opts.json) io.out(JSON.stringify({ project: id, ok: false, error: e.message, issues: e.issues }, null, 2));
      else printCliError(io, e);
      return 1;
    }
    throw e;
  }
  const loadMs = performance.now() - t0;
  const v = verifyLoaded(loaded, opts.now ? { now: opts.now } : {});
  let publish;
  try {
    publish = checkPublishable(dir, id, loaded.project, paths);
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
    publish = { game: id, blockers: [{ kind: 'partial' as const, message: e.message, details: [...e.issues] }] };
  }
  const slides = loaded.sections.reduce((n, s) => n + s.slides.length, 0);
  if (opts.json) {
    io.out(
      JSON.stringify(
        {
          project: id,
          ok: !v.blocking,
          slides,
          loadMs: Math.round(loadMs),
          verifyMs: Math.round(v.ms),
          summary: v.report.summary,
          chapters: v.report.chapters ?? [],
          counts: v.report.counts ?? {},
          integrity: {
            errors: loaded.integrityErrors.map(formatIntegrityIssue),
            warnings: loaded.integrityWarnings.map(formatIntegrityIssue),
          },
          publish: {
            game: publish.game,
            blocked: v.blocking || publish.blockers.length > 0,
            ...(publish.marker ? { import: publish.marker } : {}),
            blockers: publish.blockers,
          },
          issues: v.report.issues,
        },
        null,
        2,
      ),
    );
    return v.blocking ? 1 : 0;
  }
  io.out(
    `Verificador — ${id} (${slides.toLocaleString('pt-BR')} slides; leitura ${fmtMs(loadMs)}, verificação ${fmtMs(v.ms)})`,
  );
  if (loaded.migrations.length) io.out(`Migrações aplicadas na leitura: ${loaded.migrations.join('; ')}`);
  for (const l of publishBlockerLines(publish.blockers)) io.out(l);
  for (const l of verifyTextLines(v.report, {
    integrityErrors: loaded.integrityErrors,
    integrityWarnings: loaded.integrityWarnings,
    project: loaded.project,
  }))
    io.out(l);
  io.out(
    v.blocking
      ? 'Resultado: BLOQUEADO — corrija os erros acima (o "vnbobo build" recusa publicar).'
      : publish.blockers.length
        ? 'Resultado: fluxo OK, mas o build RECUSA publicar este projeto (ver ATENÇÃO no topo).'
        : 'Resultado: OK — nenhum erro (o build pode seguir).',
  );
  return v.blocking ? 1 : 0;
}

export const run: CommandRun = async (positionals, values, io) => {
  // F8.01: `<projeto>` ou `--dir`/VNBOBO_PROJECT_DIR; o verify só LÊ (`--cache` aceito sem efeito; `--out` não)
  const loc = locateForCommand(positionals, values, io, 'vnbobo verify <projeto> | --dir <pasta-do-projeto> [--json]', {
    unsupported: ['out'],
    command: 'verify',
    json: values['json'] === true,
  });
  if (typeof loc === 'number') return loc;
  // F8 onda 1 (plantão): assets vinculados (--vincular) com a origem editada no lugar = erro antes de ler o projeto
  // import tardio: o grafo do @vnbobo/cli/site não pode alcançar o @vnbobo/screenplay (f8-s0-commands)
  const { checkLinkedAssets } = await import('../screenplay/mark.ts');
  const linkedProblems = checkLinkedAssets(projectDir(loc.id, loc.paths));
  if (linkedProblems.length) {
    printCliError(
      io,
      new CliError('a arte de origem de assets vinculados mudou (projeto gerado com --vincular)', linkedProblems),
    );
    return 1;
  }
  return verifyCommand(loc.id, io, { paths: loc.paths, json: values['json'] === true });
};
