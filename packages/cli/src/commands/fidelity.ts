/**
 * `vnbobo fidelity <projeto> [--chapter ep3] [--slides 1-40] [--mode static|end] [--build]` —
 * CHECAGEM DE SANIDADE (DECISOES #19) de todos os slides contra o XML original e o render do
 * PowerPoint, no Edge instalado: objeto faltando/sobrando, posição/tamanho grosseiramente
 * errados, animação/transição trocada (o que o player EXECUTA × o importado), texto
 * cortado/transbordando, erro de console/asset faltando. Pixels só ordenam suspeitos.
 *
 * Servidor: sem `--build`, a PRÉVIA (`startPreviewServer`, dados ao vivo da pasta do projeto) com o
 * player construído (`resolvePlayerDist`: em dia com as fontes); com `--build`, `buildSite` +
 * `serveStatic` (o site que vai ser publicado; importação `.parcial` com `allow: ['partial']`).
 * Saída: `local/fidelity/<projeto>/` (`fidelity.json` = `FidelitySummary`, lido pelo
 * `vnbobo report`; `sanity.json`; `index.html` offline) e `local/fidelity/index.html` (todos os
 * projetos). Renders e XML do catálogo: `catalogGameOf(pasta, marcador)` → `sources[].renders`
 * (`local/renders/<chave>`, `local/extract/<chave>/raw`).
 *
 * Variáveis (opções sem flag no despachante — Pedido ao arquiteto): `VNBOBO_FIDELITY_CONCURRENCY`
 * (páginas do Edge, padrão 4), `VNBOBO_FIDELITY_NO_CACHE=1` (captura tudo de novo),
 * `VNBOBO_FIDELITY_TRANSITIONS=0` (não observa as transições). Dono: T12 FIDELITY.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ChapterId, ImportReport, SlideId } from '@vnbobo/format';
import { brandEnv } from '@vnbobo/deploy';
import { outputFiles, runFidelity, SANITY_CODES, type FidelityRun, type SanityReport } from '@vnbobo/fidelity';
import { loadCatalog, type CatalogGame } from '../catalog.ts';
import {
  CliError,
  UsageError,
  catalogGameOf,
  displayPath,
  loadProjectDir,
  readImportMarker,
  readImportReport,
  type LoadedProject,
} from '../config.ts';
import { vnboboPaths, projectDir, type VnboboPaths } from '../paths.ts';
import { locateForCommand } from '../project-dir.ts';
import { serveStatic, type RunningServer } from '../server.ts';
import { startPreviewServer } from '../server-preview.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { buildSite, resolvePlayerDist } from './build.ts';
import { printCliError } from './report.ts';

export interface FidelityCommandOptions {
  paths?: VnboboPaths;
  chapter?: ChapterId;
  /** Posições 1-based (`1-40,45`) ou IDs de slide, separados por vírgula. */
  slides?: string;
  mode?: 'static' | 'end';
  /** Gera o site (`buildSite`) e confere o publicado; sem isso, a prévia ao vivo. */
  build?: boolean;
  concurrency?: number;
  noCache?: boolean;
  transitions?: boolean;
  /** URL de um servidor já aberto (testes): não sobe prévia nem build. */
  baseUrl?: string;
  /**
   * F8.01: pasta do relatório (padrão `<paths.fidelity>/<projeto>` — `local/fidelity/<projeto>`, ou
   * `<pasta-do-projeto>/../fidelity/<nome>` com `--dir` fora do repositório). Com outra pasta, o índice de todos os
   * projetos (`<paths.fidelity>/index.html`) não é tocado.
   */
  out?: string;
  /** F8.01: como o projeto é citado no `PUBLICAR.md` do site do `--build` (`BuildOptions.projectArg`). */
  projectArg?: string;
  now?: () => Date;
}

/** `1-40,45` (posições, `origin.index`) e/ou IDs de slide → filtro. */
export function parseSlideSpec(spec: string): { ranges: [number, number][]; ids: Set<SlideId> } {
  const ranges: [number, number][] = [];
  const ids = new Set<SlideId>();
  for (const raw of spec.split(/[,;\s]+/).filter(Boolean)) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(raw);
    if (m) {
      const a = Number(m[1]);
      const b = m[2] !== undefined ? Number(m[2]) : a;
      if (a < 1 || b < a) throw new UsageError(`--slides: faixa inválida "${raw}"`);
      ranges.push([a, b]);
    } else if (/^[a-z0-9][a-z0-9_-]*\.s[0-9A-Za-z]+$/.test(raw)) ids.add(raw);
    else throw new UsageError(`--slides: "${raw}" não é posição, faixa nem ID de slide`);
  }
  return { ranges, ids };
}

/** Slides escolhidos por capítulo e `--slides`. */
export function selectSlides(
  loaded: LoadedProject,
  chapter: ChapterId | undefined,
  spec: string | undefined,
): SlideId[] | undefined {
  if (!chapter && !spec) return undefined;
  if (chapter && !loaded.project.chapters.some((c) => c.id === chapter))
    throw new UsageError(
      `--chapter: capítulo "${chapter}" não existe (${loaded.project.chapters.map((c) => c.id).join(', ')})`,
    );
  const sel = spec ? parseSlideSpec(spec) : null;
  const out: SlideId[] = [];
  for (const sec of loaded.sections) {
    if (chapter && sec.chapter !== chapter) continue;
    for (const s of sec.slides) {
      if (!sel) {
        out.push(s.id);
        continue;
      }
      const index = s.origin?.index ?? 0;
      if (sel.ids.has(s.id) || sel.ranges.some(([a, b]) => index >= a && index <= b)) out.push(s.id);
    }
  }
  if (!out.length) throw new UsageError('nenhum slide corresponde a --chapter/--slides');
  return out;
}

/** Renders e XML original por capítulo, pelo catálogo (`sources[].renders`). */
export function catalogInputs(
  game: CatalogGame | undefined,
  paths: VnboboPaths,
): { renders: Record<string, string>; xml: Record<string, string> } {
  const renders: Record<string, string> = {};
  const xml: Record<string, string> = {};
  for (const s of game?.sources ?? []) {
    if (!s.renders) continue;
    renders[s.chapter] = join(paths.renders, s.renders);
    const raw = join(paths.local, 'extract', s.renders, 'raw');
    if (existsSync(raw)) xml[s.chapter] = raw;
  }
  return { renders, xml };
}

const pct = (v: number): string => `${(v * 100).toFixed(2).replace('.', ',')} %`;

/** Linhas do resumo no terminal. */
export function fidelitySummaryLines(sanity: SanityReport, top = 12): string[] {
  const t = sanity.totals;
  const lines = [
    `Checagem de sanidade de ${sanity.run.projectId}: ${sanity.run.slides} slide(s) (${sanity.run.captured} capturado(s), ${sanity.run.cached} do cache${sanity.run.failed ? `, ${sanity.run.failed} falharam` : ''}) em ${(sanity.run.durationMs / 1000).toFixed(1).replace('.', ',')} s`,
    `  ${t.bySeverity.erro} erro(s), ${t.bySeverity.aviso} aviso(s), ${t.bySeverity.info} info; ${t.slidesWithFindings} slide(s) com erro/aviso; diferença média ${pct(sanity.summary.meanDiff)} (métrica oficial)`,
  ];
  const cats = Object.entries(t.byCategory).sort((a, b) => b[1].erro - a[1].erro || b[1].aviso - a[1].aviso);
  if (cats.length) {
    lines.push('  por categoria:');
    for (const [cat, n] of cats)
      lines.push(`    ${cat.padEnd(10)} ${n.erro} erro · ${n.aviso} aviso · ${n.info} info (${n.slides} slide(s))`);
  }
  const codes = Object.entries(t.byCode)
    .filter(([code]) => SANITY_CODES[code as keyof typeof SANITY_CODES]?.severity !== 'info' || t.byCode[code])
    .sort((a, b) => b[1] - a[1]);
  if (codes.length) {
    lines.push('  por código:');
    for (const [code, n] of codes.slice(0, 20)) lines.push(`    ${String(n).padStart(5)}  ${code}`);
  }
  const bad = sanity.transitions.filter((a) => !a.ok && a.observedKind !== 'erro');
  if (sanity.transitions.length)
    lines.push(
      `  transições observadas no Edge: ${sanity.transitions.length} amostra(s), ${bad.length} diferente(s)${bad.length ? `: ${bad.map((a) => `${a.type}${a.dir ? ` ${a.dir}` : ''} (${a.note ?? ''})`).join('; ')}` : ''}`,
    );
  for (const f of sanity.features) lines.push(`  conferência: ${f.title} — ${f.verdict} (${f.occurrences.length})`);
  const worst = sanity.slides.filter((s) => s.findings.some((f) => f.severity !== 'info')).slice(0, top);
  if (worst.length) {
    lines.push('  piores slides:');
    for (const s of worst) {
      const f = s.findings.filter((x) => x.severity !== 'info');
      const first = f.find((x) => x.severity === 'erro') ?? f[0];
      lines.push(
        `    ${s.slideId} (pos. ${s.index}): ${f.length} achado(s)${s.pixels ? `, pixels ${pct(s.pixels.diffLow)}` : ''} — ${first ? `${first.code}: ${first.message.slice(0, 140)}` : ''}`,
      );
    }
  }
  return lines;
}

/** `local/fidelity/index.html`: um resumo de cada projeto já conferido (links relativos). */
export function writeFidelityIndex(fidelityRoot: string): string | null {
  if (!existsSync(fidelityRoot)) return null;
  const rows: string[] = [];
  for (const e of readdirSync(fidelityRoot, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const file = join(fidelityRoot, e.name, 'sanity.json');
    if (!existsSync(file)) continue;
    try {
      const s = JSON.parse(readFileSync(file, 'utf8')) as SanityReport;
      const t = s.totals;
      const esc = (x: string): string => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      rows.push(
        `<tr><td><a href="${encodeURIComponent(e.name)}/index.html">${esc(e.name)}</a></td><td>${esc(s.run.generatedAt)}</td><td class="n">${s.run.slides}</td><td class="n" style="color:#c62828">${t.bySeverity.erro}</td><td class="n" style="color:#b26a00">${t.bySeverity.aviso}</td><td class="n">${t.bySeverity.info}</td><td class="n">${t.slidesWithFindings}</td><td class="n">${(s.summary.meanDiff * 100).toFixed(2)} %</td></tr>`,
      );
    } catch {
      // projeto com relatório ilegível: fica de fora
    }
  }
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sanidade dos jogos</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;background:#f7f7f5;color:#1d1d1b}@media (prefers-color-scheme:dark){body{background:#141413;color:#e9e9e4}a{color:#8fa8ff}}table{border-collapse:collapse}th,td{padding:5px 10px;border-bottom:1px solid #8884;text-align:left}td.n{text-align:right;font-variant-numeric:tabular-nums}</style></head>
<body><h1>Checagem de sanidade</h1><p>DECISOES #19: "mesma animação, mesma finalidade". Um relatório por projeto (<code>vnbobo fidelity &lt;projeto&gt;</code>).</p>
<table><tr><th>projeto</th><th>gerado</th><th>slides</th><th>erros</th><th>avisos</th><th>info</th><th>slides com erro/aviso</th><th>diferença média</th></tr>${rows.join('')}</table></body></html>\n`;
  const out = join(fidelityRoot, 'index.html');
  writeFileSync(out, html);
  return out;
}

/** Corpo do comando (testável): devolve o código de saída. */
export async function fidelityCommand(id: string, io: CliIO, opts: FidelityCommandOptions = {}): Promise<number> {
  const paths = opts.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  let server: RunningServer | null = null;
  try {
    const loaded = loadProjectDir(dir);
    const slides = selectSlides(loaded, opts.chapter, opts.slides);
    const marker = readImportMarker(dir);
    const gameId = catalogGameOf(id, marker);
    let game: CatalogGame | undefined;
    if (existsSync(paths.catalog)) game = loadCatalog(paths.catalog)[gameId];
    if (!game) io.out(`  aviso: "${gameId}" não está no catálogo — sem renders do PowerPoint e sem XML original`);
    const inputs = catalogInputs(game, paths);
    let importReport: ImportReport | undefined;
    try {
      importReport = readImportReport(dir);
    } catch {
      io.out('  aviso: sem import/report.json — removidos com aviso aparecem como faltando');
    }
    let baseUrl = opts.baseUrl;
    if (!baseUrl) {
      if (opts.build) {
        io.out(`Gerando o site de ${id} (build)…`);
        const built = await buildSite(id, {
          paths,
          ...(opts.projectArg ? { projectArg: opts.projectArg } : {}),
          ...(marker?.only ? { allow: ['partial'] as const } : {}),
          log: (m) => io.out(m),
        });
        server = await serveStatic(built.outDir, { port: 0 });
        io.out(`  site ${displayPath(built.outDir, paths.root)} servido em ${server.url}`);
      } else {
        const player = await resolvePlayerDist(paths, (m) => io.out(m));
        server = await startPreviewServer(id, { paths, port: 0, player: { static: player.dir }, log: () => undefined });
        io.out(`  prévia de ${id} (player ${displayPath(player.dir, paths.root)}) em ${server.url}`);
      }
      baseUrl = server.url;
    }
    const defaultOut = join(paths.fidelity, id);
    const outDir = opts.out ?? defaultOut;
    mkdirSync(outDir, { recursive: true });
    const run: FidelityRun = await runFidelity({
      projectId: id,
      baseUrl,
      rendersByChapter: inputs.renders,
      xmlByChapter: inputs.xml,
      outDir,
      project: loaded.project,
      sections: loaded.sections,
      ...(importReport ? { importReport } : {}),
      ...(slides ? { slides } : {}),
      mode: opts.mode ?? 'static',
      ...(opts.concurrency ? { concurrency: opts.concurrency } : {}),
      ...(opts.noCache ? { noCache: true } : {}),
      ...(opts.transitions === false ? { transitions: false } : {}),
      ...(opts.now ? { now: opts.now } : {}),
      log: (m) => io.out(m),
    });
    for (const l of fidelitySummaryLines(run.sanity)) io.out(l);
    const files = outputFiles(!!slides);
    io.out(
      `Relatório${slides ? ' PARCIAL (o completo continua em index.html)' : ''}: ${displayPath(join(outDir, files.html), paths.root)} (abre offline)`,
    );
    // o índice de todos os projetos só acompanha o relatório na pasta padrão (um --out não grava fora dele)
    const index = resolve(outDir) === resolve(defaultOut) ? writeFidelityIndex(paths.fidelity) : null;
    if (index) io.out(`Todos os projetos: ${displayPath(index, paths.root)}`);
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message);
      return 2;
    }
    if (e instanceof CliError) {
      printCliError(io, e);
      return 1;
    }
    throw e;
  } finally {
    await server?.close();
  }
}

const FIDELITY_USAGE =
  'vnbobo fidelity <projeto> | --dir <pasta-do-projeto> [--chapter ep3] [--slides 1-40] [--mode static|end] [--build] [--concurrency <n>] [--no-cache] [--no-transitions] [--out <pasta>] [--cache <pasta>]';

export const run: CommandRun = async (positionals, values, io) => {
  const mode = values['mode'];
  if (mode !== undefined && mode !== 'static' && mode !== 'end') {
    io.err(`Uso: ${FIDELITY_USAGE}`);
    return 2;
  }
  const env = process.env;
  const conc = Number(
    typeof values['concurrency'] === 'string' ? values['concurrency'] : brandEnv('FIDELITY_CONCURRENCY', env),
  );
  if (typeof values['concurrency'] === 'string' && !(Number.isInteger(conc) && conc > 0)) {
    io.err(`--concurrency: "${values['concurrency']}" não é um inteiro positivo`);
    return 2;
  }
  // F8.01: `<projeto>` ou `--dir`/VNBOBO_PROJECT_DIR; `--out` = a pasta do relatório; `--cache` = o do pipeline
  const loc = locateForCommand(positionals, values, io, FIDELITY_USAGE);
  if (typeof loc === 'number') return loc;
  const id = loc.id;
  return fidelityCommand(id, io, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    ...(loc.commandArg !== id ? { projectArg: loc.commandArg } : {}),
    ...(typeof values['chapter'] === 'string' ? { chapter: values['chapter'] } : {}),
    ...(typeof values['slides'] === 'string' ? { slides: values['slides'] } : {}),
    ...(mode === 'end' ? { mode: 'end' as const } : {}),
    build: values['build'] === true,
    ...(Number.isInteger(conc) && conc > 0 ? { concurrency: conc } : {}),
    noCache: values['no-cache'] === true || brandEnv('FIDELITY_NO_CACHE', env) === '1',
    transitions: values['no-transitions'] !== true && brandEnv('FIDELITY_TRANSITIONS', env) !== '0',
  });
};
