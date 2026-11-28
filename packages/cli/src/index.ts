/**
 * @vnbobo/cli — `vnbobo <comando>` (rodar com `npm run vnbobo -- <comando> …`).
 *
 *   import   <jogo>     importa do catálogo (local/games.json) → local/projects/<jogo>/
 *   build    <projeto>  site estático → local/dist/<projeto>/ (player + game/ + PWA)
 *   preview  <projeto>  servidor de prévia (Vite) direto da pasta do projeto
 *   verify   <projeto>  verificador de fluxo + checagens (sai com erro se houver "error")
 *   fidelity <projeto>  checagem de sanidade contra os renders do PowerPoint (Edge headless) → relatório HTML
 *   report   <projeto>  regenera import/report.html juntando importação, fluxo e fidelidade
 *   export   <projeto>  o site num .zip ou no pacote do itch.io (F7, B1)
 *   deploy   <projeto>  publica no alvo do publish.json, com confirmação (F7, B1)
 *   roteiro  <pasta>    roteiro em texto (.vnr) → projeto (F8.03a)
 *   snapshot <projeto>  um slide em PNG pelo render do player (F8.13a)
 *   revisao  <projeto>  folha de revisão de um capítulo (F8.13a)
 *   caminhos <projeto>  transcrição por caminho e cobertura das escolhas (F8.13b)
 *
 * O despachante e a ajuda estão implementados; cada comando é de um agente (CONTRACT.md). Os comandos e TODAS as
 * opções da F8 são registrados aqui pelo S0 (`docs/PLANO_F8.md`): o `parseArgs` é estrito, então opção nova = pedido.
 */
import { NotImplementedError } from '@vnbobo/format';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { run as runBuild } from './commands/build.ts';
import { DEPLOY_COMMAND } from './commands/deploy.ts';
import { EXPORT_COMMAND } from './commands/export.ts';
import { run as runFidelity } from './commands/fidelity.ts';
import { run as runImport } from './commands/import.ts';
import { run as runPreview } from './commands/preview.ts';
import { run as runReport } from './commands/report.ts';
import { run as runVerify } from './commands/verify.ts';
import type { CliIO, CommandRun } from './types.ts';

export type { CliIO, CommandRun } from './types.ts';

export { REPO_ROOT, distDir, vnboboPaths, projectDir, type VnboboPaths } from './paths.ts';
export { loadCatalog, type CatalogGame, type CatalogSource, type GameCatalog } from './catalog.ts';
// API por função (editor E12/E13 e T13): os mesmos passos dos comandos, sem o terminal.
export { importGame, type ImportGameOptions, type ImportGameResult } from './commands/import.ts';
export { buildSite, type BuildOptions, type BuildResult } from './commands/build.ts';
export { startPreviewServer, type PreviewOptions, type PreviewServer } from './server-preview.ts';
export { serveStatic, type RunningServer, type StaticServerOptions } from './server.ts';
export { checkPublishable, type PublishCheck } from './config.ts';
// F7 (B1, ligado na W14): publicar com 1 clique pela linha de comando
export { exportCommand } from './commands/export.ts';
export { deployCommand } from './commands/deploy.ts';
export { readPublishSettings, neutralizeDanglingRefs, describeNeutralized, PUBLISH_CONFIG } from './config.ts';

export const consoleIO: CliIO = {
  out: (l) => process.stdout.write(`${l}\n`),
  err: (l) => process.stderr.write(`${l}\n`),
};

export interface CliCommand {
  name: string;
  summary: string;
  usage: string;
  options: NonNullable<ParseArgsConfig['options']>;
  /** Retorna o código de saída (0 = ok). */
  run: CommandRun;
}

type CliOptions = CliCommand['options'];

/**
 * F8.01 (F8_DESENHO §7): projeto em qualquer pasta. `--dir` = a pasta do projeto (no lugar de `local/projects/<id>`),
 * `--cache` = o cache do pipeline, `--out` = a saída. Declaradas pelo S0 nos 6 comandos de antes da F8; a RESOLUÇÃO é
 * da F8.01 (`cli/src/project-dir.ts`) — até ela ligar, um comando que não lê a opção a ignora.
 */
const DIR_OPTIONS: CliOptions = { dir: { type: 'string' }, cache: { type: 'string' }, out: { type: 'string' } };
const DIR_USAGE =
  '  --dir    pasta do projeto fora de local/projects (padrão: VNBOBO_PROJECT_DIR); --cache  cache do pipeline';

/**
 * Os comandos da F8 são carregados SOB DEMANDA: o `caminhos` traz o runtime e o happy-dom (F8_DESENHO §4), que não
 * podem pesar na partida da CLI nem entrar no grafo do `@vnbobo/cli/site` (pacote portátil).
 */
const lazy =
  (load: () => Promise<{ run: CommandRun }>): CommandRun =>
  async (positionals, values, io) =>
    (await load()).run(positionals, values, io);

/** F8 (S0 marco 0): os 4 comandos novos com TODAS as opções da F8_DESENHO §3.1, §4 e §6 (donos nos stubs). */
export const F8_COMMANDS: readonly CliCommand[] = [
  {
    name: 'roteiro',
    summary: 'roteiro em texto (.vnr) → projeto VNbobo (F8)',
    usage:
      'vnbobo roteiro <pasta-do-roteiro> --dir <pasta-do-projeto> [--cenas <ids> | --capitulos <ids>]\n' +
      '               [--proposta <arquivo.vnr>] [--integrar] [--vincular] [--verificar] [--relatorio <pasta>]\n' +
      '               [--force] [--cache <pasta>] [--com-dependencias] [--json]\n' +
      '       vnbobo roteiro <pasta-do-roteiro> --catalogar <pasta-de-imagens>\n' +
      '  --integrar   grava os travamentos de IDs (<cena>.ids.json), sob a trava da pasta do roteiro\n' +
      '  --vincular   link físico para as imagens no mesmo volume (conferido pelo SHA-256 no build/verify)\n' +
      '  --verificar  compila e avalia as regras sem gravar nada (código ≠ 0 com violação de erro)\n' +
      '  --catalogar  grava/atualiza o catalogo.json do roteiro a partir de uma pasta de imagens\n' +
      '  Especificação: docs/ROTEIRO.md',
    options: {
      dir: { type: 'string' },
      cache: { type: 'string' },
      cenas: { type: 'string' },
      capitulos: { type: 'string' },
      proposta: { type: 'string' },
      integrar: { type: 'boolean' },
      vincular: { type: 'boolean' },
      verificar: { type: 'boolean' },
      relatorio: { type: 'string' },
      force: { type: 'boolean' },
      catalogar: { type: 'string' },
      // F8-B (plantão, abertura da onda 2): opções da F8.03a-fix declaradas antes — PE03 e PE11 (PLANO_F8).
      'com-dependencias': { type: 'boolean' },
      json: { type: 'boolean' },
    },
    run: lazy(() => import('./commands/roteiro.ts')),
  },
  {
    name: 'snapshot',
    summary: 'um slide em PNG pelo mesmo render do player (F8)',
    usage:
      'vnbobo snapshot <projeto> | --dir <pasta-do-projeto>  --slide <id> [--t <ms>] --out <arquivo.png>\n' +
      '                (ou --slides <lista> / --capitulo <id> com --out <pasta>) [--celular] [--cache <pasta>]\n' +
      '  --t        o instante (ms) da entrada do slide; --celular  800×360 (padrão 1280×720)',
    options: {
      ...DIR_OPTIONS,
      slide: { type: 'string' },
      slides: { type: 'string' },
      t: { type: 'string' },
      capitulo: { type: 'string' },
      celular: { type: 'boolean' },
    },
    run: lazy(() => import('./commands/snapshot.ts')),
  },
  {
    name: 'revisao',
    summary: 'folha de revisão de um capítulo: cada caixa ao lado do quadro ativo (F8)',
    usage: 'vnbobo revisao <projeto> | --dir <pasta-do-projeto>  --capitulo <id> --out <pasta> [--cache <pasta>]',
    options: { ...DIR_OPTIONS, capitulo: { type: 'string' } },
    run: lazy(() => import('./commands/revisao.ts')),
  },
  {
    name: 'caminhos',
    summary: 'transcrição por caminho e cobertura das escolhas, no runtime de verdade (F8)',
    usage: 'vnbobo caminhos <projeto> | --dir <pasta-do-projeto>  --capitulo <id> --out <pasta> [--cache <pasta>]',
    options: { ...DIR_OPTIONS, capitulo: { type: 'string' } },
    run: lazy(() => import('./commands/caminhos.ts')),
  },
];

export const COMMANDS: readonly CliCommand[] = [
  {
    name: 'import',
    summary: 'importa um jogo do catálogo para local/projects/<jogo>/',
    usage:
      'vnbobo import <jogo> [--only ep3:1-40] [--no-write] [--keep-drafts] [--force]\n' +
      '  --force  grava mesmo sobre uma pasta do editor (editor.json "owned"; o trabalho do editor ali se perde)\n' +
      '           (pasta "em migração" no editor reimporta sem --force e reaplica patches/editor.json)',
    options: {
      only: { type: 'string' },
      'no-write': { type: 'boolean' },
      'keep-drafts': { type: 'boolean' },
      force: { type: 'boolean' },
    },
    run: runImport,
  },
  {
    name: 'build',
    summary: 'gera o site estático em local/dist/<projeto>/',
    usage:
      'vnbobo build <projeto> [--out <pasta>] [--site-url <url>] [--allow partial,drafts,patches] [--target <id>]\n' +
      '  --site-url  endereço público do site (og:image absoluto); padrão: VNBOBO_SITE_URL ou o CNAME da pasta\n' +
      '  --allow     libera publicar projeto parcial/com rascunhos/com patches perdidos; padrão: VNBOBO_BUILD_ALLOW\n' +
      DIR_USAGE,
    options: {
      ...DIR_OPTIONS,
      'site-url': { type: 'string' },
      allow: { type: 'string' },
      target: { type: 'string' },
    },
    run: runBuild,
  },
  {
    ...EXPORT_COMMAND,
    usage:
      `${EXPORT_COMMAND.usage}\n${DIR_USAGE}\n` +
      '  --windows  pacote Windows do jogo: dois cliques, sem instalar nada (F8.10)',
    options: { ...EXPORT_COMMAND.options, ...DIR_OPTIONS, windows: { type: 'boolean' } },
  },
  DEPLOY_COMMAND,
  {
    name: 'preview',
    summary: 'abre o servidor de prévia (Vite) com o player e o projeto',
    usage:
      'vnbobo preview <projeto> [--port 5173] [--host] [--player-dist <pasta>]\n' +
      '  --player-dist  serve um player JÁ CONSTRUÍDO (ex. packages/player/dist) em vez do Vite\n' +
      DIR_USAGE,
    options: {
      ...DIR_OPTIONS,
      port: { type: 'string' },
      host: { type: 'boolean' },
      'player-dist': { type: 'string' },
    },
    run: runPreview,
  },
  {
    name: 'verify',
    summary: 'verificador de fluxo e checagens estáticas',
    usage: `vnbobo verify <projeto> [--json]\n${DIR_USAGE}`,
    options: { ...DIR_OPTIONS, json: { type: 'boolean' } },
    run: runVerify,
  },
  {
    name: 'fidelity',
    summary: 'checagem de sanidade de cada slide contra o render do PowerPoint (Edge headless)',
    usage:
      'vnbobo fidelity <projeto> [--chapter ep3] [--slides 1-40] [--mode static|end] [--build]\n' +
      '                [--concurrency <n>] [--no-cache] [--no-transitions]\n' +
      '  com --chapter/--slides grava *.parcial.* (o relatório completo e o fidelity.json ficam intactos)\n' +
      '  padrões: VNBOBO_FIDELITY_CONCURRENCY, VNBOBO_FIDELITY_NO_CACHE=1, VNBOBO_FIDELITY_TRANSITIONS=0\n' +
      DIR_USAGE,
    options: {
      ...DIR_OPTIONS,
      chapter: { type: 'string' },
      slides: { type: 'string' },
      mode: { type: 'string' },
      build: { type: 'boolean' },
      concurrency: { type: 'string' },
      'no-cache': { type: 'boolean' },
      'no-transitions': { type: 'boolean' },
    },
    run: runFidelity,
  },
  {
    name: 'report',
    summary: 'regenera o relatório HTML (importação + fluxo + fidelidade)',
    usage: `vnbobo report <projeto>\n${DIR_USAGE}`,
    options: { ...DIR_OPTIONS },
    run: runReport,
  },
  ...F8_COMMANDS,
];

export function helpText(): string {
  const w = Math.max(...COMMANDS.map((c) => c.name.length));
  return [
    'Uso: vnbobo <comando> [opções]',
    '',
    ...COMMANDS.map((c) => `  ${c.name.padEnd(w)}  ${c.summary}`),
    '',
    'Detalhes: vnbobo <comando> --help',
  ].join('\n');
}

/** Ponto de entrada (testável; `commands` injetável nos testes do despachante): devolve o código de saída. */
export async function main(
  argv: readonly string[],
  io: CliIO = consoleIO,
  commands: readonly CliCommand[] = COMMANDS,
): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === '--help' || name === '-h' || name === 'help') {
    io.out(helpText());
    return name ? 0 : 1;
  }
  const cmd = commands.find((c) => c.name === name);
  if (!cmd) {
    io.err(`Comando desconhecido: ${name}\n`);
    io.err(helpText());
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    io.out(`${cmd.summary}\n\nUso: ${cmd.usage}`);
    return 0;
  }
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({ args: [...rest], options: cmd.options, allowPositionals: true, strict: true });
  } catch (e) {
    io.err(`${(e as Error).message}\nUso: ${cmd.usage}`);
    return 2;
  }
  try {
    return await cmd.run(parsed.positionals, parsed.values as Record<string, string | boolean | undefined>, io);
  } catch (e) {
    if (e instanceof NotImplementedError) {
      io.err(`"${cmd.name}" ainda não foi implementado (${e.feature}). Ver docs/PLANO_F0.md.`);
      return 3;
    }
    io.err(`Erro: ${(e as Error).stack ?? String(e)}`);
    return 1;
  }
}
