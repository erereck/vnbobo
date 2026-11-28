/**
 * `vnbobo export <projeto> --zip|--itch [--out <arquivo>] [--no-build]` — o site num PACOTE LOCAL (F7 B1 marco 2;
 * PLANO_F7 "B1"; F7_DESENHO §8, §9; pedido GUIDE (5) "comando de zip para jogos grandes"): o MESMO build do `vnbobo
 * build` e o MESMO pacote do `@vnbobo/deploy` (D1) — `.zip` com a pasta do site na raiz, ou o pacote do itch.io (só os
 * arquivos do `build.json` atual, sem o kit, licenças das fontes juntadas, conferido contra as regras do itch ANTES de
 * gravar). Os dois SEM os pedaços retidos (num envio que substitui tudo eles não servem) — o `retained.json` vai VAZIO
 * (PE50: o player com service worker o pede) — e determinísticos (mesmo site = mesmo arquivo, conferível pelo sha256
 * que o comando mostra).
 *
 * Nada vai para a internet: é um arquivo no seu PC (subir no itch.io/hospedagem é com você). Sem rede aqui.
 *
 * F8.10: `--windows` — o PACOTE WINDOWS do jogo (`windows/package.ts`; F8_DESENHO §6): o mesmo site + um servidor local
 * só leitura + o Node + as licenças, numa pasta `<Jogo>\` e no zip dela; dois cliques no `<Jogo>.cmd` abrem o jogo.
 * `--out` é a PASTA de saída (ou um `.zip`); padrão `<pasta do site>-windows`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DeployError,
  createRedactor,
  driverFor,
  mediaPacksLooseLine,
  memoryStore,
  type LooseImages,
  type LooseReason,
  type DeployContext,
  type DeployDriver,
  type DeployTarget,
  type ItchZipTarget,
  type ZipTarget,
} from '@vnbobo/deploy';
import { formatSize } from '@vnbobo/deploy/limits';
import { displayPath, readPublishSettings } from '../config.ts';
import type { CliCommand } from '../index.ts';
import { distDir, vnboboPaths, projectDir } from '../paths.ts';
import { locateForCommand } from '../project-dir.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { buildSite, printBuildError, type BuildOptions } from './build.ts';
import { planSummaryLines, printDeployError, redactedIO, sha256File } from './deploy.ts';
import { buildWindowsPackage, WindowsPackageError } from '../windows/package.ts';

export type ExportKind = 'zip' | 'itch-zip' | 'windows';

/** PE51: a linha do resumo do `export --zip`/`--itch` sobre o `game/retained.json` do pacote (o vazio do PE50). */
export const RETAINED_EMPTY_LINE = 'game/retained.json: vazio (nenhum pedaço retido)';

export interface ExportCommandOptions {
  kind: ExportKind;
  /**
   * Arquivo de saída (padrão do D1: `<pasta do site>.zip` / `<pasta do site>-itch.zip`). `windows`: a PASTA de saída
   * (ou um `.zip`); padrão `<pasta do site>-windows`.
   */
  out?: string;
  /** Usa o site JÁ construído (`local/dist/<projeto>`, ou `build.out`) sem construir de novo. */
  noBuild?: boolean;
  /**
   * Depois da F8 (PE43), só `itch-zip`: agrupar as imagens dos slides em pacotes de mídia (`--agrupar-midia` =
   * `always`, `--sem-agrupar` = `never`). Ausente = o do `publish.json`/padrão (`auto`: só quando passaria de 1.000
   * arquivos).
   */
  packMedia?: 'always' | 'never';
  /** Opções do build (testes: `paths`, `playerDist`, `now`, `cacheDir`; `out` = pasta do site). */
  build?: Omit<BuildOptions, 'log'>;
}

/** Contexto do `@vnbobo/deploy` para pacote LOCAL: sem conta, sem transporte (pedir rede aqui é bug). */
function localContext(): DeployContext {
  const redactor = createRedactor();
  return {
    credentials: memoryStore(redactor),
    redactor,
    transport: () => {
      throw new DeployError('local.network', 'Pacote local não usa a rede (bug).', 'Avise quem mantém o VNbobo.');
    },
  };
}

/** Corpo do `vnbobo export` (testável). 0 = pacote gravado; 1 = erro; 2 = uso errado. */
export async function exportCommand(id: string, rawIO: CliIO, opts: ExportCommandOptions): Promise<number> {
  const ctx = localContext();
  const io = redactedIO(rawIO, ctx.redactor);
  const paths = opts.build?.paths ?? vnboboPaths();
  const dir = projectDir(id, paths);
  if (!existsSync(join(dir, 'project.json'))) {
    io.err(`Erro: projeto não encontrado: ${id} (${displayPath(join(dir, 'project.json'), paths.root)})`);
    return 1;
  }
  const settings = readPublishSettings(dir);
  let siteDir: string;
  let projectId: string;
  let hideFromSearch: boolean;
  if (opts.noBuild) {
    siteDir = opts.build?.out ?? distDir(id, paths);
    const bj = join(siteDir, 'game', 'build.json');
    if (!existsSync(bj)) {
      io.err(`Erro: sem site construído em ${siteDir} — rode sem --no-build (ou "vnbobo build ${id}" antes).`);
      return 1;
    }
    try {
      projectId = String((JSON.parse(readFileSync(bj, 'utf8')) as { projectId?: unknown }).projectId ?? id);
    } catch {
      io.err(`Erro: o game/build.json de ${siteDir} está ilegível — construa de novo.`);
      return 1;
    }
    hideFromSearch = settings.hideFromSearch;
  } else {
    try {
      const r = await buildSite(id, { ...opts.build, paths, log: (m) => io.out(`  ${m}`) });
      siteDir = r.outDir;
      projectId = r.manifest.projectId;
      hideFromSearch = r.hideFromSearch;
      io.out(`Site: ${r.weights.files} arquivos, ${formatSize(r.weights.site)} em ${siteDir}`);
    } catch (e) {
      if (printBuildError(io, e)) return 1;
      throw e;
    }
  }
  if (opts.kind === 'windows') return windowsPackage(io, siteDir, opts.out);
  // o alvo do publish.json desse tipo (a página do itch, para o link), ou um anônimo
  const fromFile = settings.file?.targets.find((t): t is ZipTarget | ItchZipTarget => t.kind === opts.kind);
  let target: DeployTarget =
    fromFile ?? (opts.kind === 'zip' ? { id: 'zip', kind: 'zip' } : { id: 'itch', kind: 'itch-zip' });
  if (target.kind === 'itch-zip' && opts.packMedia) target = { ...target, packMedia: opts.packMedia };
  const driver = driverFor(opts.kind) as DeployDriver;
  const input = { target, projectId, siteDir, hideFromSearch, ...(opts.out ? { outFile: opts.out } : {}) };
  try {
    const plan = await driver.plan(input, ctx);
    for (const l of planSummaryLines(plan.summary)) io.out(l);
    // PE51: o pacote leva o `retained.json` VAZIO (PE50) — não está "fora do envio"; dizer o que vai no lugar
    io.out(RETAINED_EMPTY_LINE);
    const packs = mediaPacksOf(plan.driverData);
    if (packs) {
      io.out(
        `Imagens agrupadas: ${packs.files} arquivo(s) em ${packs.packs.length} pacote(s) (${packs.filesAfter} arquivos no pacote; maior pacote ${formatSize(packs.largest)}).`,
      );
      const loose = looseLine(packs);
      if (loose) io.out(loose);
    }
    const result = await driver.commit(plan, input, ctx, (e) => {
      if (e.type === 'step') io.out(e.message);
    });
    const out = result.output;
    if (!out) throw new Error('o pacote não informou o arquivo gravado (bug)');
    io.out(
      `${opts.kind === 'itch-zip' ? 'Pacote do itch.io' : 'Arquivo .zip'}: ${out.file} — ${out.files.toLocaleString('pt-BR')} arquivo(s), ${formatSize(out.bytes)}; sha256 ${sha256File(out.file)}`,
    );
    return 0;
  } catch (e) {
    if (printDeployError(io, e)) return 1;
    throw e;
  }
}

/**
 * PE43: o resumo do agrupamento de mídia no plano do itch (`driverData.mediaPacks` do `@vnbobo/deploy`; o barril
 * não exporta o leitor — pedido no CONTRACT do deploy). `null` = sem pacotes.
 */
function mediaPacksOf(data: unknown): MediaPacksSummary | null {
  const m = (data as { mediaPacks?: unknown } | undefined)?.mediaPacks as
    | {
        files?: unknown;
        packs?: unknown;
        filesAfter?: unknown;
        largest?: unknown;
        loose?: unknown;
        demoted?: { files?: unknown };
      }
    | undefined;
  if (!m || !Array.isArray(m.packs) || typeof m.files !== 'number' || typeof m.filesAfter !== 'number') return null;
  const loose = Array.isArray(m.loose)
    ? (m.loose as { reason?: unknown; files?: unknown; bytes?: unknown }[])
        .filter((l) => typeof l.reason === 'string' && typeof l.files === 'number')
        .map((l) => ({ reason: String(l.reason), files: Number(l.files), bytes: Number(l.bytes) || 0 }))
    : null;
  return {
    files: m.files,
    packs: m.packs,
    filesAfter: m.filesAfter,
    largest: Number(m.largest) || 0,
    loose,
    demotedFiles: typeof m.demoted?.files === 'number' ? m.demoted.files : 0,
  };
}

interface MediaPacksSummary {
  files: number;
  packs: readonly unknown[];
  filesAfter: number;
  largest: number;
  /** PE48: as imagens soltas por motivo (`null` = deploy de antes, sem o campo). */
  loose: { reason: string; files: number; bytes: number }[] | null;
  /** PE49: imagens de vários capítulos que voltaram ao pacote do 1º capítulo (para caber no limite). */
  demotedFiles: number;
}

/**
 * PE48: "Imagens soltas: N (X) — grande: a, tema: b, …" (os motivos na ordem do deploy) e, PE49, quantas imagens de
 * vários capítulos voltaram ao pacote do 1º capítulo para caber no limite. `null` = sem o campo.
 */
export function looseLine(m: Pick<MediaPacksSummary, 'loose' | 'demotedFiles'>): string | null {
  // plantão (PE48): o texto é o do deploy (uma cópia só); aqui só a forma lida do plano
  if (!m.loose) return null;
  return mediaPacksLooseLine({
    loose: m.loose.map((l): LooseImages => ({ reason: l.reason as LooseReason, files: l.files, bytes: l.bytes })),
    ...(m.demotedFiles ? { demoted: { groups: 0, files: m.demotedFiles } } : {}),
  });
}

/** F8.10: monta o pacote Windows a partir do site construído e mostra a pasta, o zip, o tamanho e o sha256. */
function windowsPackage(io: CliIO, siteDir: string, out: string | undefined): number {
  try {
    const r = buildWindowsPackage({ siteDir, ...(out ? { out } : {}), log: (m) => io.out(`  ${m}`) });
    io.out(`Pacote Windows: ${r.folder}`);
    io.out(
      `  zip ${r.zip} — ${r.files.toLocaleString('pt-BR')} arquivo(s), ${formatSize(r.zipBytes)}; sha256 ${r.sha256} (${r.ms} ms)`,
    );
    io.out(
      `  descompactado: site ${formatSize(r.parts.site)} · node ${formatSize(r.parts.node)} · app ${formatSize(r.parts.app)} · licenças ${formatSize(r.parts.licenses)}`,
    );
    io.out(`  porta fixa do jogo: ${r.info.port} (127.0.0.1); para abrir: dois cliques no .cmd da pasta`);
    return 0;
  } catch (e) {
    if (e instanceof WindowsPackageError) {
      io.err(`Erro: ${e.message}`);
      return 1;
    }
    throw e;
  }
}

export const EXPORT_USAGE =
  'vnbobo export <projeto> | --dir <pasta-do-projeto>  --zip|--itch|--windows [--out <arquivo>] [--no-build]\n' +
  '  --zip       o site inteiro num .zip (a pasta na raiz; sem os pedaços retidos)\n' +
  '  --itch      pacote para o itch.io (HTML5): só o jogo atual, sem o kit, conferido contra os limites do itch\n' +
  '  --out       arquivo de saída (padrão: <pasta do site>.zip ou <pasta do site>-itch.zip; o site vai para\n' +
  '              local/dist/<projeto> — com --dir, <pasta-do-projeto>/../dist/<nome-da-pasta>)\n' +
  '  --no-build  usa o site já construído (a pasta do site acima) em vez de construir de novo\n' +
  '  --agrupar-midia  (--itch) agrupa as imagens dos slides em pacotes mesmo abaixo de 1.000 arquivos\n' +
  '  --sem-agrupar    (--itch) nunca agrupa (o padrão agrupa só quando o site passaria de 1.000 arquivos)';

export const run: CommandRun = async (positionals, values, io) => {
  const zip = values['zip'] === true;
  const itch = values['itch'] === true;
  const windows = values['windows'] === true;
  const kinds = [zip, itch, windows].filter(Boolean).length;
  if (kinds !== 1) {
    if (positionals.length || values['dir'] !== undefined)
      io.err(
        kinds > 1
          ? 'Escolha UM: --zip ou --itch (ou --windows).'
          : 'Falta o tipo do pacote: --zip ou --itch (ou --windows).',
      );
    io.err(`Uso: ${EXPORT_USAGE}`);
    return 2;
  }
  // F8.01: `<projeto>` ou `--dir` (o site vai para a saída padrão do projeto; `--out` continua sendo o ARQUIVO do
  // pacote e `--cache` o cache do pipeline)
  const packAlways = values['agrupar-midia'] === true;
  const packNever = values['sem-agrupar'] === true;
  if (packAlways && packNever) {
    io.err('Escolha UM: --agrupar-midia ou --sem-agrupar.');
    return 2;
  }
  if ((packAlways || packNever) && !itch) {
    io.err('--agrupar-midia e --sem-agrupar só valem com --itch.');
    return 2;
  }
  const loc = locateForCommand(positionals, values, io, EXPORT_USAGE);
  if (typeof loc === 'number') return loc;
  return exportCommand(loc.id, io, {
    kind: windows ? 'windows' : zip ? 'zip' : 'itch-zip',
    ...(loc.out ? { out: loc.out } : {}),
    ...(values['no-build'] === true ? { noBuild: true } : {}),
    ...(packAlways ? { packMedia: 'always' as const } : packNever ? { packMedia: 'never' as const } : {}),
    build: { paths: loc.paths, ...(loc.commandArg !== loc.id ? { projectArg: loc.commandArg } : {}) },
  });
};

/**
 * Descritor do comando para o despachante (`cli/src/index.ts` é do arquiteto — PEDIDO: incluir em `COMMANDS`). Até
 * lá: `node packages/cli/src/commands/export.ts <projeto> --zip|--itch`.
 */
export const EXPORT_COMMAND: CliCommand = {
  name: 'export',
  summary: 'o site num .zip ou no pacote do itch.io (arquivo local)',
  usage: EXPORT_USAGE,
  options: {
    zip: { type: 'boolean' },
    itch: { type: 'boolean' },
    windows: { type: 'boolean' },
    out: { type: 'string' },
    'no-build': { type: 'boolean' },
    'agrupar-midia': { type: 'boolean' },
    'sem-agrupar': { type: 'boolean' },
  },
  run,
};

if (import.meta.main) {
  // contorno até o registro no despachante; import DINÂMICO (sem ciclo de módulos com o `index.ts`)
  const cli = await import('../index.ts');
  process.exitCode = await cli.main(['export', ...process.argv.slice(2)], cli.consoleIO, [EXPORT_COMMAND]);
}
