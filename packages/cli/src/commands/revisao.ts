/**
 * `vnbobo revisao <projeto|--dir> --capitulo <id> --out <pasta>` — a FOLHA DE REVISÃO de um capítulo: uma linha por
 * caixa (falante, texto, origem) ao lado da miniatura do quadro ativo (o player de verdade no Edge, `?still=`) e do
 * resumo do palco, com os filtros "só caixas sobre tela cheia" e "só falas fora do palco" (F8_DESENHO §4). Miniaturas
 * em cache por chave do slide resolvido em `<cache>/revisao/`. Dono: **F8.13a** (o corpo mora em
 * `cli/src/review/sheet/sheet.ts`).
 */
import { join } from 'node:path';
import { CliError, displayPath, UsageError } from '../config.ts';
import { locateForCommand } from '../project-dir.ts';
import { reviewSheet, reviewSummaryLines } from '../review/sheet/sheet.ts';
import type { CommandRun } from '../types.ts';
import { printCliError } from './report.ts';

const USAGE = 'vnbobo revisao <projeto> | --dir <pasta-do-projeto>  --capitulo <id> --out <pasta> [--cache <pasta>]';

export const run: CommandRun = async (positionals, values, io) => {
  const usage = (msg: string): number => {
    io.err(msg);
    io.err(`Uso: ${USAGE}`);
    return 2;
  };
  const chapter = typeof values['capitulo'] === 'string' ? values['capitulo'] : undefined;
  if (!chapter) return usage('falta --capitulo <id>');
  if (typeof values['out'] !== 'string') return usage('falta --out <pasta> (onde a folha é gravada)');
  const loc = locateForCommand(positionals, values, io, USAGE);
  if (typeof loc === 'number') return loc;
  const out = loc.out as string;
  try {
    const r = await reviewSheet({ loc, chapter, out, io });
    for (const l of reviewSummaryLines(r, displayPath(join(out, 'index.html'), process.cwd()))) io.out(l);
    return r.failed ? 1 : 0;
  } catch (e) {
    if (e instanceof UsageError) return usage(e.message);
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
};
