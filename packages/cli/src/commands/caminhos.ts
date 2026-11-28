/**
 * `vnbobo caminhos <projeto|--dir> --capitulo <id> --out <pasta>` — transcrição por caminho e cobertura das escolhas,
 * reproduzidas no runtime DE VERDADE (`createGame` sob o happy-dom em Node; F8_DESENHO §4, decisão menor 13).
 * Dono: **F8.13b** (`cli/src/review/paths/**`).
 *
 * Fica FORA do grafo do `@vnbobo/cli/site` (não entra no pacote portátil): o despachante carrega este módulo sob
 * demanda, só quando o comando roda. As opções e o texto de uso são registrados pelo S0 em `cli/src/index.ts`.
 *
 * Grava em `--out`: `transcricao.md`, `caminhos.json` e `roteiros.json` (`review/paths/write.ts`). Código de saída:
 * 0 = todos os caminhos chegaram ao fim e a reprodução de cada um deu igual (opção não coberta é ACHADO, listado, não
 * falha); 1 = algum caminho parou (laço, slide preso, erro) ou a reprodução divergiu, ou o projeto não abre; 2 = uso.
 * `--cache` é aceito e não usado (o comando não guarda nada entre execuções).
 */
import { CliError, displayPath, fmtMs, loadProjectDir, type LoadedProject } from '../config.ts';
import { cliCwd, locateForCommand } from '../project-dir.ts';
import type { CommandRun } from '../types.ts';
import { printCliError } from './report.ts';
import { projectTables } from './verify.ts';

const USAGE = 'vnbobo caminhos <projeto> | --dir <pasta-do-projeto>  --capitulo <id> --out <pasta> [--cache <pasta>]';

const fmtMin = (ms: number): string => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`;
};

export const run: CommandRun = async (positionals, values, io) => {
  const loc = locateForCommand(positionals, values, io, USAGE, { command: 'caminhos' });
  if (typeof loc === 'number') return loc;
  if (!loc.out) {
    io.err('Falta --out <pasta> (onde gravar a transcrição, caminhos.json e roteiros.json).');
    io.err(`Uso: ${USAGE}`);
    return 2;
  }
  let loaded: LoadedProject;
  try {
    loaded = loadProjectDir(loc.dir);
  } catch (e) {
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
  if (loaded.integrityErrors.length) {
    io.err(
      `Erro: o projeto tem ${loaded.integrityErrors.length} erro(s) de integridade — rode "vnbobo verify" primeiro.`,
    );
    return 1;
  }
  const chapters = loaded.project.chapters;
  let chapter = typeof values['capitulo'] === 'string' ? values['capitulo'] : undefined;
  if (!chapter && chapters.length === 1) chapter = chapters[0]?.id;
  if (!chapter || !chapters.some((c) => c.id === chapter)) {
    io.err(
      chapter
        ? `Capítulo "${chapter}" não existe no projeto.`
        : 'Falta --capitulo <id> (o projeto tem mais de um capítulo).',
    );
    io.err(`Capítulos: ${chapters.map((c) => c.id).join(', ')}`);
    io.err(`Uso: ${USAGE}`);
    return 2;
  }
  // o runtime, o render e o happy-dom só carregam quando há o que reproduzir (uso errado e pasta errada respondem logo)
  const { explorePaths } = await import('../review/paths/explore.ts');
  const { writePathsReport } = await import('../review/paths/write.ts');
  const report = await explorePaths(loaded.project, loaded.sections, chapter, { tables: projectTables(loaded) });
  const files = writePathsReport(loc.out, report, loc.id);
  const ok = report.paths.filter((p) => p.status === 'fim' && p.replay.ok).length;
  io.out(`Caminhos — ${loc.id}, capítulo ${chapter}`);
  io.out(
    `${report.paths.length} caminho(s); ${ok}/${report.paths.length} chegaram ao fim e a reprodução deu igual; ` +
      `opções cobertas ${report.coverage.covered}/${report.coverage.total} ` +
      `(${report.coverage.percent.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} %).`,
  );
  if (report.shortest && report.longest) {
    io.out(
      `Mais curto: ${report.shortest.path} (${report.shortest.boxes} caixas, ${report.shortest.choices} escolhas, ${fmtMin(report.shortest.readingMs)}); ` +
        `mais longo: ${report.longest.path} (${report.longest.boxes} caixas, ${report.longest.choices} escolhas, ${fmtMin(report.longest.readingMs)}).`,
    );
  }
  const same = report.menus.reduce((n, m) => n + m.sameTarget.length, 0);
  io.out(`Ecos: ${report.echoes.length} caixa(s) condicionada(s) a escolhas; menus com opções no mesmo alvo: ${same}.`);
  for (const p of report.paths)
    if (p.status !== 'fim' || !p.replay.ok)
      io.out(
        `  ${p.id}: ${p.status !== 'fim' ? `parou (${p.status}) — ${p.reason ?? ''}` : `reprodução divergiu — ${p.replay.reason ?? ''}`}`,
      );
  for (const o of report.coverage.options.filter((x) => !x.covered))
    io.out(`  não coberta: "${o.label}" (menu ${o.menu})${o.neverShown ? ' — nunca apareceu visível' : ''}`);
  io.out(
    `Gravado em ${displayPath(loc.out, cliCwd())}: ${files.join(', ')} ` +
      `(planejar ${fmtMs(report.timings.plan)}, explorar ${fmtMs(report.timings.explore)}, reproduzir ${fmtMs(report.timings.replay)}, total ${fmtMs(report.timings.total)}).`,
  );
  return ok === report.paths.length ? 0 : 1;
};
