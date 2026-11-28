/**
 * O PACOTE WINDOWS de um jogo (F8.10; F8_DESENHO §6) — `vnbobo export --dir <projeto> --windows [--out <pasta>]`:
 *
 * ```text
 * <Jogo>\
 *   <Jogo>.cmd          dois cliques: sobe o servidor minimizado e abre a janela do jogo
 *   node\node.exe       o Node DESTA máquina (`process.execPath`, o mesmo do pacote portátil do editor) — nada é baixado
 *   node\LICENSE        o LICENSE oficial do Node.js da MESMA versão (onde o portátil o põe; a varredura de
 *                       privacidade o reconhece como texto de terceiros)
 *   app\jogo.mjs        o programa do pacote (`windows/jogo.ts` sem os tipos): servidor SÓ LEITURA + janela + Sair
 *   app\jogo.json       ID, título, porta fixa e a impressão do site
 *   jogo\               o site publicado (o do `vnbobo build`: sem o kit de publicação nem os pedaços retidos)
 *   LEIA-ME.txt         como abrir, "Desbloquear"/SmartScreen, porta ocupada, sem Edge, onde ficam os saves
 *   LICENCAS\           VNbobo (MIT) e THIRD_PARTY (as dependências do VNbobo e as licenças delas)
 * ```
 *
 * Sai a pasta montada `<saída>\<Jogo>\` e o zip `<saída>\<Jogo>.zip` (com a pasta `<Jogo>\` na raiz). Saída padrão:
 * `<pasta do site>-windows`. O conteúdo é conferido ANTES do zip (`layoutProblems`: só o site, o servidor, o Node e as
 * licenças). Zip determinístico na ordem e nas datas (a data do `builtAt` do `build.json`).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import {
  KIT_FILES,
  citedPaths,
  exclusionReason,
  listSiteFiles,
  parseBuildManifest,
  retainedPaths,
} from '@vnbobo/deploy';
import { REPO_ROOT } from '../paths.ts';
import { gamePort, type GameInfo } from './jogo.ts';

/** O programa do pacote (fonte TypeScript; vira `app/jogo.mjs`). */
export const GAME_PROGRAM_SOURCE = join(import.meta.dirname, 'jogo.ts');
/** Os nomes fixos dentro da pasta do jogo. */
export const LAYOUT = {
  program: 'app/jogo.mjs',
  info: 'app/jogo.json',
  node: 'node/node.exe',
  readme: 'LEIA-ME.txt',
  site: 'jogo',
  licenses: {
    vnbobo: 'LICENCAS/VNbobo-LICENSE.txt',
    node: 'node/LICENSE',
    thirdParty: 'LICENCAS/THIRD_PARTY.txt',
  },
} as const;

export interface WindowsPackageOptions {
  /** Pasta do site construído (`vnbobo build`). */
  siteDir: string;
  /** Pasta de saída (padrão `<siteDir>-windows`), ou um `.zip` (a pasta montada fica ao lado). */
  out?: string;
  /** `node.exe` a empacotar (padrão: o Node que está rodando). */
  nodeExe?: string;
  /** Raiz do repositório (o `LICENSE`, o `THIRD_PARTY.md` e a cópia do LICENSE do Node). */
  repoRoot?: string;
  log?: (m: string) => void;
}

export interface WindowsPackageResult {
  /** Pasta montada (`<saída>/<Jogo>`). */
  folder: string;
  zip: string;
  zipBytes: number;
  /** Arquivos no zip. */
  files: number;
  /** Bytes descompactados por parte. */
  parts: { site: number; node: number; app: number; licenses: number };
  info: GameInfo;
  sha256: string;
  ms: number;
}

/** Erro do empacotador (mensagem em pt-BR para o terminal). */
export class WindowsPackageError extends Error {}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/**
 * Nome da pasta e do `.cmd` a partir do título: sem acentos e só com o que o Windows e o `cmd` aceitam sem susto
 * (letras, números, espaço, `-`, `_`, `.`, parênteses); vazio/reservado = o ID do projeto.
 */
export function packageName(title: string, id: string): string {
  const plain = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 _.()-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 60)
    .trim();
  const safeId = id.replace(/[^A-Za-z0-9_-]+/g, '-') || 'jogo';
  return plain && !RESERVED.test(plain) ? plain : safeId;
}

/** O `<Jogo>.cmd` (ASCII; CRLF). `%*` passa as opções adiante (`--porta`, `--sem-caixa`… — LEIA-ME e testes). */
export function cmdText(name: string): string {
  return [
    '@echo off',
    `rem ${name}: abre o jogo. O servidor fica numa janela minimizada e fecha sozinho quando o jogo fecha.`,
    'cd /d "%~dp0"',
    `start "${name}" /min "%~dp0node\\node.exe" "%~dp0app\\jogo.mjs" %*`,
    '',
  ].join('\r\n');
}

/** O LEIA-ME.txt (pt-BR, CRLF, para o Bloco de Notas). */
export function readmeText(name: string, info: GameInfo, date: string): string {
  return [
    `${info.title} — jogo para Windows`,
    `Feito com o VNbobo. Pacote gerado em ${date}.`,
    '',
    'COMO ABRIR',
    `  1. Descompacte o zip inteiro (botão direito > "Extrair tudo"). Não abra o jogo de dentro do zip.`,
    `  2. Na pasta "${name}", dê dois cliques em "${name}.cmd".`,
    '  O jogo abre numa janela própria do Microsoft Edge. Não precisa instalar nada nem de internet.',
    `  Uma janela "${name}" fica minimizada na barra de tarefas: é o jogo funcionando.`,
    '  Ela fecha sozinha quando você fecha o jogo (pelo X ou pelo "Sair").',
    '',
    'O WINDOWS AVISOU QUE O ARQUIVO VEIO DA INTERNET?',
    '  Este jogo não tem assinatura digital (ela é paga), então o Windows pode desconfiar dele:',
    '  - Antes de descompactar: botão direito no arquivo .zip > Propriedades > marque "Desbloquear" > OK.',
    '    Assim nenhum arquivo de dentro vem marcado como "baixado da internet".',
    '  - Se aparecer "O Windows protegeu o computador" (SmartScreen): clique em "Mais informações" e',
    '    depois em "Executar assim mesmo". Só faça isso se você confia em quem mandou o jogo.',
    '',
    'ONDE FICAM OS SAVES',
    `  Fora desta pasta: em %LOCALAPPDATA%\\VNbobo\\jogos\\${info.id}\\navegador`,
    '  (o "navegador" próprio do jogo). Atualizar o jogo = apagar esta pasta e descompactar o zip novo:',
    '  os saves continuam. Apagar aquela pasta apaga os saves.',
    '  Limpar o histórico do seu navegador do dia a dia NÃO apaga os saves do jogo.',
    '',
    'SE ALGO DER ERRADO',
    `  "Outro programa está usando a porta ${info.port}": o jogo usa sempre a mesma porta deste computador`,
    '    (os saves ficam guardados para ela). Feche o programa que a usa, ou reinicie o computador, e abra',
    '    o jogo de novo. O jogo não troca de porta sozinho para não "perder" os saves.',
    '  "Outra versão do jogo já está aberta": feche a janela do jogo aberta e abra de novo.',
    '  Sem o Microsoft Edge: o jogo abre no Google Chrome; sem os dois, no seu navegador padrão — aí',
    `    feche o jogo pelo "Sair" ou fechando a janela minimizada "${name}".`,
    '  Dois cliques com o jogo já aberto só abrem outra janela do mesmo jogo.',
    '  "... está terminando de fechar. Aguarde": você abriu logo depois de fechar e o navegador do jogo',
    '    ainda está salvando. O jogo abre sozinho quando terminar (num computador ocupado, pode levar alguns',
    '    minutos). Não precisa clicar de novo — os saves estão guardados.',
    '',
    'O QUE TEM AQUI',
    `  ${name}.cmd    abre o jogo`,
    '  jogo\\          o jogo (o mesmo site que pode ir para a internet)',
    '  app\\           o programa que serve o jogo só para este computador (endereço 127.0.0.1)',
    '  node\\          o Node.js, que roda esse programa',
    '  LICENCAS\\      as licenças',
    '',
    'LICENÇAS',
    '  O jogo é do autor dele. O VNbobo é software livre (licença MIT): LICENCAS\\VNbobo-LICENSE.txt.',
    '  node\\LICENSE                   o Node.js (node\\node.exe) e as bibliotecas dele',
    '  LICENCAS\\THIRD_PARTY.txt       as bibliotecas de terceiros do VNbobo e as licenças delas',
    '  jogo\\LICENSES.txt              o player do VNbobo que vai dentro do jogo',
    '  jogo\\game\\fonts\\               as licenças das fontes livres usadas no jogo',
    '',
  ].join('\r\n');
}

/** O texto do LICENSE do Node.js da MESMA versão: o do lado do `node.exe` ou a cópia versionada do portátil. */
export function nodeLicense(
  nodeExe: string,
  repoRoot: string,
  version = process.version,
): { text: string; from: string } {
  const beside = join(dirname(nodeExe), 'LICENSE');
  if (existsSync(beside)) return { text: readFileSync(beside, 'utf8'), from: beside };
  // a cópia conferida do pacote portátil (`editor/launcher/licenses.ts#NODE_LICENSES`) — só lida, nenhum import
  const copy = join(repoRoot, 'packages', 'editor', 'launcher', 'licenses', `node-${version}-LICENSE.txt`);
  if (existsSync(copy)) return { text: readFileSync(copy, 'utf8'), from: copy };
  throw new WindowsPackageError(
    `Sem o LICENSE do Node.js ${version}: nem ao lado do node.exe nem em packages/editor/launcher/licenses/ — ` +
      'acrescente a cópia oficial dessa versão (como no pacote portátil) antes de empacotar.',
  );
}

/** Os arquivos do site que vão no pacote: os do `build.json` atual, sem o kit de publicação, os retidos e os mapas. */
export function siteFilesForPackage(siteDir: string): string[] {
  const bj = join(siteDir, 'game', 'build.json');
  const manifest = existsSync(bj) ? parseBuildManifest(readFileSync(bj, 'utf8')) : null;
  if (!manifest) throw new WindowsPackageError(`Sem site construído em ${siteDir} (falta game/build.json).`);
  const retainedFile = join(siteDir, 'game', 'retained.json');
  const opts = {
    currentCited: citedPaths(manifest),
    retained: retainedPaths(existsSync(retainedFile) ? readFileSync(retainedFile, 'utf8') : null),
  };
  const kit = new Set<string>(KIT_FILES);
  return listSiteFiles(siteDir)
    .map((f) => f.path)
    .filter(
      (p) =>
        exclusionReason('zip', p, opts) === null &&
        !kit.has(p) &&
        !p.startsWith('.github/') &&
        p !== 'CNAME' &&
        !p.endsWith('.map'),
    )
    .sort();
}

/**
 * O que está FORA do desenho na pasta montada (vazio = ok): só `<Jogo>.cmd`, `LEIA-ME.txt`, as 3 licenças,
 * `node/node.exe`, `app/jogo.mjs`, `app/jogo.json` e `jogo/**` (e o `jogo/` = exatamente `site`).
 */
export function layoutProblems(files: readonly string[], name: string, site: readonly string[]): string[] {
  const fixed = new Set<string>([
    `${name}.cmd`,
    LAYOUT.readme,
    LAYOUT.node,
    LAYOUT.program,
    LAYOUT.info,
    ...Object.values(LAYOUT.licenses),
  ]);
  const out: string[] = [];
  const siteSet = new Set(site.map((p) => `${LAYOUT.site}/${p}`));
  for (const f of files) if (!fixed.has(f) && !siteSet.has(f)) out.push(`arquivo fora do desenho: ${f}`);
  const have = new Set(files);
  for (const f of [...fixed, ...siteSet]) if (!have.has(f)) out.push(`faltou: ${f}`);
  return out;
}

function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out;
}

/** O `app/jogo.mjs`: `jogo.ts` sem os tipos (o aviso "experimental" do Node não vai para o terminal do autor). */
export function gameProgram(): string {
  const warn = process.emitWarning;
  process.emitWarning = (() => undefined) as typeof process.emitWarning;
  try {
    return stripTypeScriptTypes(readFileSync(GAME_PROGRAM_SOURCE, 'utf8'), { mode: 'strip' });
  } finally {
    process.emitWarning = warn;
  }
}

/** Bytes de um arquivo de mídia/binário já comprimido (sem recomprimir no zip). */
const STORED = /\.(png|jpe?g|webp|avif|gif|woff2?|mp3|ogg|opus|m4a|aac|mp4|webm|zip)$/i;

/** Monta a pasta e o zip (regras no topo). */
export function buildWindowsPackage(opts: WindowsPackageOptions): WindowsPackageResult {
  const t0 = performance.now();
  const log = opts.log ?? (() => undefined);
  const repoRoot = opts.repoRoot ?? REPO_ROOT;
  const siteDir = resolve(opts.siteDir);
  const site = siteFilesForPackage(siteDir);
  const bjText = readFileSync(join(siteDir, 'game', 'build.json'), 'utf8');
  const bj = JSON.parse(bjText) as { projectId?: unknown; builtAt?: unknown };
  const project = JSON.parse(readFileSync(join(siteDir, 'game', 'project.json'), 'utf8')) as {
    id?: unknown;
    title?: unknown;
  };
  const id = String(bj.projectId ?? project.id ?? 'jogo');
  const title = typeof project.title === 'string' && project.title.trim() ? project.title.trim() : id;
  const name = packageName(title, id);
  const info: GameInfo = {
    id,
    title,
    port: gamePort(id),
    build: createHash('sha256').update(bjText).digest('hex').slice(0, 16),
  };

  // a saída: uma pasta (padrão `<site>-windows`) ou um `.zip` (a pasta montada fica ao lado)
  const outArg = opts.out ? resolve(opts.out) : `${siteDir}-windows`;
  const zipFile = outArg.toLowerCase().endsWith('.zip') ? outArg : join(outArg, `${name}.zip`);
  const outDir = dirname(zipFile);
  const relOut = relative(siteDir, outDir);
  if (relOut === '' || (!relOut.startsWith('..') && !isAbsolute(relOut)))
    throw new WindowsPackageError('A saída do pacote Windows não pode ficar dentro da pasta do site.');
  const folder = join(outDir, name);
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (e) {
    throw new WindowsPackageError(
      `Não foi possível limpar ${folder} (o jogo está aberto a partir dela? feche-o): ${(e as Error).message}`,
    );
  }
  mkdirSync(folder, { recursive: true });

  // 1. o site
  log('1/4 site…');
  for (const p of site) {
    const to = join(folder, LAYOUT.site, ...p.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(siteDir, ...p.split('/')), to);
  }

  // 2. o programa (os tipos removidos pelo próprio Node: o mesmo código que os testes rodam)
  log('2/4 programa (app/jogo.mjs)…');
  const program = gameProgram();
  mkdirSync(join(folder, 'app'), { recursive: true });
  writeFileSync(join(folder, ...LAYOUT.program.split('/')), program);
  writeFileSync(join(folder, ...LAYOUT.info.split('/')), `${JSON.stringify(info, null, 2)}\n`);

  // 3. o Node desta máquina + a licença dele + as do VNbobo
  log('3/4 Node e licenças…');
  const nodeExe = opts.nodeExe ?? process.execPath;
  mkdirSync(join(folder, 'node'), { recursive: true });
  cpSync(nodeExe, join(folder, ...LAYOUT.node.split('/')));
  const lic = nodeLicense(nodeExe, repoRoot);
  mkdirSync(join(folder, 'LICENCAS'), { recursive: true });
  writeFileSync(join(folder, ...LAYOUT.licenses.node.split('/')), lic.text);
  for (const [from, to] of [
    ['LICENSE', LAYOUT.licenses.vnbobo],
    ['THIRD_PARTY.md', LAYOUT.licenses.thirdParty],
  ] as const) {
    const src = join(repoRoot, from);
    if (!existsSync(src))
      throw new WindowsPackageError(`Sem ${from} na raiz do VNbobo: o pacote não vai sem licenças.`);
    writeFileSync(join(folder, ...to.split('/')), readFileSync(src, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  const builtAt = typeof bj.builtAt === 'string' ? new Date(bj.builtAt) : new Date();
  const date = Number.isNaN(builtAt.getTime()) ? new Date() : builtAt;
  writeFileSync(join(folder, `${name}.cmd`), cmdText(name));
  writeFileSync(join(folder, LAYOUT.readme), readmeText(name, info, date.toISOString().slice(0, 10)));

  // conferência ANTES do zip: só o site, o servidor, o Node e as licenças
  const files = walk(folder).sort();
  const problems = layoutProblems(files, name, site);
  if (problems.length) throw new WindowsPackageError(`Pacote Windows fora do desenho: ${problems.join('; ')}.`);

  // 4. o zip (a pasta `<Jogo>/` na raiz; data fixa = `builtAt`; mídia sem recompressão)
  log('4/4 zip…');
  const mtime = date.getUTCFullYear() >= 1980 ? date : new Date('2026-01-01T00:00:00Z');
  const entries: Zippable = {};
  const parts = { site: 0, node: 0, app: 0, licenses: 0 };
  for (const f of files) {
    const bytes = new Uint8Array(readFileSync(join(folder, ...f.split('/'))));
    entries[`${name}/${f}`] = [bytes, { level: STORED.test(f) ? 0 : 6, mtime }];
    const top = f.split('/')[0];
    if (top === LAYOUT.site) parts.site += bytes.length;
    else if (top === 'node') parts.node += bytes.length;
    else if (top === 'LICENCAS') parts.licenses += bytes.length;
    else parts.app += bytes.length;
  }
  const zipped = zipSync(entries);
  mkdirSync(outDir, { recursive: true });
  writeFileSync(zipFile, zipped);
  return {
    folder,
    zip: zipFile,
    zipBytes: zipped.length,
    files: files.length,
    parts,
    info,
    sha256: createHash('sha256').update(zipped).digest('hex'),
    ms: Math.round(performance.now() - t0),
  };
}

/** Os caminhos (com `/`) de uma pasta, relativos a ela — para os testes e a conferência. */
export function listFolder(dir: string): string[] {
  return walk(dir).sort();
}

/** Nome do `.cmd` de uma pasta montada (`<Jogo>.cmd`). */
export function cmdOf(folder: string): string {
  return join(folder, `${basename(folder)}.cmd`);
}
