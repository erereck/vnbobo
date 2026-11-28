/**
 * `vnbobo snapshot <projeto|--dir> --slide <id> [--t <ms>] --out <png>` (e `--slides <lista>` / `--capitulo <id>` com
 * `--out <pasta>`) — o slide em PNG pelo MESMO render do player: o servidor de prévia da CLI + `?still=` no Edge
 * instalado (F8_DESENHO §4). 1280×720 por padrão; `--celular` = 800×360. Sem `--t`: a entrada assentada (o quadro que
 * o leitor vê enquanto lê a caixa); com `--t <ms>`: o instante da entrada, amostrado pelo runtime. Dono: **F8.13a**
 * (o corpo mora em `cli/src/review/sheet/sheet.ts`).
 */
import { isAbsolute, resolve } from 'node:path';
import type { SlideId } from '@vnbobo/format';
import { CliError, displayPath, loadProjectDir, UsageError } from '../config.ts';
import { cliCwd, locateForCommand } from '../project-dir.ts';
import { SHEET_CONFIG } from '../review/sheet/config.ts';
import { requireChapter } from '../review/sheet/model.ts';
import { snapshotSlides } from '../review/sheet/sheet.ts';
import type { CommandRun } from '../types.ts';
import { selectSlides } from './fidelity.ts';
import { printCliError } from './report.ts';

const USAGE =
  'vnbobo snapshot <projeto> | --dir <pasta-do-projeto>  --slide <id> [--t <ms>] --out <arquivo.png>\n' +
  '                (ou --slides <lista> / --capitulo <id> com --out <pasta>) [--celular] [--cache <pasta>]';

const str = (v: string | boolean | undefined): string | undefined => (typeof v === 'string' ? v : undefined);

export const run: CommandRun = async (positionals, values, io) => {
  const usage = (msg: string): number => {
    io.err(msg);
    io.err(`Uso: ${USAGE}`);
    return 2;
  };
  const slide = str(values['slide']);
  const slides = str(values['slides']);
  const chapter = str(values['capitulo']);
  const modes = [slide, slides, chapter].filter((x) => x !== undefined).length;
  if (modes !== 1) return usage('diga UM entre --slide <id>, --slides <lista> e --capitulo <id>');
  const out = str(values['out']);
  if (!out) return usage('falta --out (o arquivo .png com --slide; a pasta com --slides/--capitulo)');
  let t: number | null = null;
  const tRaw = str(values['t']);
  if (tRaw !== undefined) {
    t = Number(tRaw);
    if (!/^\d+(\.\d+)?$/.test(tRaw.trim()) || !Number.isFinite(t))
      return usage(`--t: "${tRaw}" não é um tempo em ms (≥ 0)`);
  }
  if (slide && !/\.png$/i.test(out)) return usage('--out com --slide é o arquivo .png');
  const loc = locateForCommand(positionals, values, io, USAGE);
  if (typeof loc === 'number') return loc;
  const outAbs = loc.out ?? (isAbsolute(out) ? out : resolve(cliCwd(), out));
  const viewport = values['celular'] === true ? SHEET_CONFIG.phone : SHEET_CONFIG.viewport;
  try {
    let list: SlideId[];
    if (slide) list = [slide];
    else {
      const loaded = loadProjectDir(loc.dir);
      if (chapter) requireChapter(loaded.project, chapter);
      list = selectSlides(loaded, chapter, slides) ?? [];
    }
    const r = await snapshotSlides({
      loc,
      slides: list,
      t,
      viewport,
      out: outAbs,
      single: !!slide,
      io,
    });
    const what = t === null ? 'entrada assentada' : `t = ${t} ms`;
    const where = slide
      ? displayPath(outAbs, process.cwd())
      : `${displayPath(outAbs, process.cwd())} (${r.files.length} PNG)`;
    io.out(
      `Snapshot ${viewport.w}×${viewport.h}, ${what}: ${where} em ${(r.ms / 1000).toFixed(1).replace('.', ',')} s`,
    );
    for (const f of r.failed) io.err(`  ${f.slide}: falhou — ${f.error}`);
    return r.failed.length ? 1 : 0;
  } catch (e) {
    if (e instanceof UsageError) return usage(e.message);
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  }
};
