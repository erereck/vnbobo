/**
 * `vnbobo build <projeto> [--out <pasta>]` — site estático em `local/dist/<projeto>/` (ou `--out`).
 * Dono: T11 CLI. Passos (ARQUITETURA §5, FORMATO §12):
 *
 *   1. carrega e valida o projeto (`loadProjectDir`); erro de integridade RECUSA; e o que mais
 *      impede publicar (`checkPublishable`): importação PARCIAL (`--only`, marcador
 *      `import/cli.json` ou capítulo do catálogo ausente), `--keep-drafts`, patch obrigatório não
 *      aplicado (DECISOES #10) — RECUSA, salvo `allow` (`VNBOBO_BUILD_ALLOW`);
 *   2. verificador (`verifyProject` com `files` + `freeFontFamilies`): `hasBlockingIssues` RECUSA
 *      (a pasta de saída nem é tocada);
 *   3. o site é montado numa pasta IRMÃ temporária (`.<nome>.vnbobo-tmp-<pid>`), nunca direto na
 *      saída: falha em qualquer passo (assets, player, privacidade) deixa o site anterior intacto.
 *      `game/media` e `game/fonts` do site anterior entram por LINK FÍSICO (sem copiar 150 MB);
 *   4. `buildAssets` UMA vez com TODAS as seções → `game/media`, `game/fonts` (dele: ele mesmo
 *      apaga o que sobrou de builds anteriores — `report.pruned`);
 *   5. player: `packages/player/dist` se estiver em dia com as fontes; senão um bundle novo em
 *      `local/.cache/player` (`vite build --outDir`, sem tocar no `dist/` do dono do player).
 *      Mapas de fonte (`*.map`) NÃO são publicados: o `sw.js.map` do Workbox traz caminhos locais;
 *   6. `game/`: `project.json` (sem caminhos — `import.sources` só nomes de arquivo; sem a origem
 *      dos assets), seções em PEDAÇOS de `chunkSlides` slides (`chapters/<cap>/<seção>.<n>.json`,
 *      o pedaço de um slide = `sectionChunkIndex`), tabelas (`data/…`), scripts empacotados
 *      (`scripts/<módulo>.js`); JSON publicado MINIFICADO e sem o rastro de importação dos objetos
 *      (`origin`) nem o XML original dos slides (`origin.raw`) — o player não usa (`CLI_CONFIG`);
 *   7. capa da prévia de link (`cover.ts`: a primeira imagem COM CONTEÚDO na ordem em que o jogador
 *      vê os slides — o slide inicial costuma ser uma vinheta preta — em `game/cover.<hash>.jpg`,
 *      JPEG 1200×630); `index.html` (título, descrição, Open Graph no lugar de `<!--vnbobo:head-->`),
 *      `manifest.webmanifest` (nome do jogo), `sw.js` (revisão do precache dos dois arquivos);
 *   8. varredura de privacidade de TODO texto publicado (pasta de usuário, caminhos dos originais);
 *   9. `game/build.json` (`BuildManifest`, validado) por ÚLTIMO; troca: a saída perde o que não é
 *      preservado (`.git`, `CNAME`, `.vercel`, kit) e recebe o site novo; kit de publicação (só o
 *      que ainda não existe ou é um padrão antigo): `.nojekyll`, `.github/workflows/deploy.yml`,
 *      `vercel.json`, `_headers`; `PUBLICAR.md` sempre regerado;
 *  10. `import/report.{json,html}` do projeto ganham `weight.builtBytes` e o fluxo — só quando a
 *      saída é a padrão (`local/dist/<projeto>`): um `--out` de teste não muda o relatório.
 * O site usa caminhos relativos (`base: './'` do player): funciona na raiz e em subpasta.
 *
 * **F5 — slide vinculado (FORMATO §5.3.7; P04, W9):** o projeto é lido com os campos da F5 ACEITOS
 * (`loadProjectDir`) e RESOLVIDO uma vez (`resolveProject`, um `createSlideResolver`) depois da
 * integridade: os assets (plano de imagens — a pose sobrescrita muda o tamanho pedido, o retrato na
 * vaga, as imagens dos personagens — e a mídia/os sons dos objetos do layout) e a capa veem o RESOLVIDO;
 * os pedaços publicados continuam com os slides CRUS (o player resolve; uma fala vinculada pesa centenas
 * de bytes). O verificador recebe o projeto lido (cru) — resolver lá é do `@vnbobo/verify` (P03). Slide
 * sem campos da F5 resolve para o MESMO objeto: os 3 jogos importados saem byte a byte iguais.
 *
 * **F7 — republicar sem misturar versões (B1 marco 1; F7_DESENHO §2, §10):**
 *   - `publish.json` da pasta do projeto (leitor MÍNIMO `readPublishSettings`, dado não confiável): o `siteUrl` do
 *     alvo pedido (`publishTarget`) ou do `default` vira o endereço do Open Graph quando não há `siteUrl`/
 *     `VNBOBO_SITE_URL` (o `CNAME` continua valendo por último); `hideFromSearch` (padrão LIGADO) põe a meta `robots`
 *     no `index.html` e o `X-Robots-Tag` no `_headers`/`vercel.json`;
 *   - pedaços com o HASH do conteúdo no nome (`chapters/<cap>/<seção>.<n>.<hash8>.json`, listados no
 *     `BuildManifest.sections` como antes): quem está jogando com o `build.json` velho nunca recebe um pedaço novo
 *     com o mesmo nome. Todo pedaço gerado vai para o cache por conteúdo (`<cacheDir>/sections/<projeto>/…`);
 *   - RETENÇÃO ancorada na versão PUBLICADA: a saída leva também os pedaços que a cópia do `build.json` publicado
 *     (`<cacheDir>/published/<projeto>/<alvo>.build.json`, gravada pelo `@vnbobo/deploy` no "No ar ✓") cita e a
 *     versão nova não tem, listados em `game/retained.json` — N reconstruções sem publicar não tiram do ar o que está
 *     no ar. Sem versão publicada (ou noutro PC, sem o cache) não há retenção: a recuperação do player (R1) cobre;
 *   - o `project.json` publicado sai SEM `import` (nomes dos arquivos originais não vão para a internet) e — W15 — sem
 *     `AssetEntry.derivedFrom`; o `build.json` leva `projectSha256` = sha256 dos bytes do `project.json` gravado (G4:
 *     o player recusa um par `project.json`/`build.json` de publicações diferentes);
 *   - `danglingRefs: 'warning'`: referência pendurada (link para slide/objeto que não existe) sai da versão publicada
 *     com aviso (`neutralizeDanglingRefs`) em vez de recusar — o Publicar do editor; o `vnbobo build` continua estrito.
 *
 * **F6 — scripts e CSP (L04-A; F6_DESENHO §D2.8, §D7.6):** os `scripts/` do projeto passam pelo empacotador SEGURO
 * (`../scripts.ts`: nada do projeto executa no Node, nada de fora de `scripts/` entra no site, `vnbobo/kit` liberado;
 * sem o Vite — pacote portátil — um arquivo só, e o script com import fica de fora com a nota); `eval`/`new Function`
 * nos scripts viram AVISO; o `index.html` publicado sai com a CSP do site (`../csp.ts`) e o build recusa um
 * `index.html` com script embutido. O projeto é lido com `ENGINE_ACCEPT` (campos da F6 aceitos — `config.ts`).
 *
 * **F8.01 — projeto em qualquer pasta (F8_DESENHO §7):** o `run` acha a pasta por `../project-dir.ts`
 * (`<projeto>` = `local/projects/<projeto>`; `--dir <pasta>`/`VNBOBO_PROJECT_DIR` = qualquer pasta, com a saída padrão
 * `<pasta>/../dist/<nome-da-pasta>` e o cache `<pasta>/../.cache` quando ela mora fora do repositório) e entrega a
 * `buildSite` os `VnboboPaths` dela — o resto do build é o mesmo, byte a byte. O bundle do player continua no cache
 * da ENGINE (`VnboboPaths.engineCache`, `local/.cache/player`). O `PUBLICAR.md` cita o projeto por `projectArg`
 * (`--dir <pasta-do-projeto>`, nunca o caminho). O `game/build.json` leva a marca da engine (`BuildManifest.engine`:
 * versão, commit e árvore suja pelo git; nada de caminho) — `engineStamp` em `../project-dir.ts`.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { copyFile, link, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  checkProjectIntegrity,
  forEachObject,
  validateBuildManifest,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { buildAssets, buildThumbs, thumbCandidates, type AssetBuildReport } from '@vnbobo/assets';
import { brandEnv, brandEnvName } from '@vnbobo/deploy';
import cliPackage from '../../package.json' with { type: 'json' };
import { loadCatalog, type CatalogGame } from '../catalog.ts';
import { buildCover, type CoverResult } from '../cover.ts';
import {
  CACHE_NAME_RE,
  CLI_CONFIG,
  CliError,
  PUBLISH_CONFIG,
  UsageError,
  catalogNeedles,
  checkPublishable,
  describeNeutralized,
  dirSize,
  displayPath,
  findPrivateText,
  fmtInt,
  fmtMB,
  fmtMs,
  formatIntegrityIssue,
  hasVnLayer,
  loadProjectDir,
  neutralizeDanglingRefs,
  parseBuildAllow,
  readImportReport,
  readPublishSettings,
  resolveProject,
  vnStatsLine,
  type BuildAllowance,
  type LoadedProject,
  type NeutralizedRef,
  type PublishBlocker,
  type PublishCheck,
  type PublishSettings,
  type VnStats,
} from '../config.ts';
import { indexHtmlCspProblems, withPlayerCsp } from '../csp.ts';
import { replaceLiteral } from '../html.ts';
import { distDir, engineCacheDir, vnboboPaths, projectDir, type VnboboPaths } from '../paths.ts';
import { describeEngineStamp, engineStamp, locateForCommand, type EngineStamp } from '../project-dir.ts';
import {
  bundleScript,
  checkScriptModuleIds,
  ScriptNeedsBundlerError,
  type ScriptBundleOptions,
  type ScriptBundler,
} from '../scripts.ts';
import type { CliIO, CommandRun } from '../types.ts';
import { describeUnpublished, unpublishedAssetIds, withoutUnpublishedAssets } from '../unpublishable.ts';
import { printCliError, publishBlockerLines, verifyTextLines, writeReportFiles } from './report.ts';
import { verifyLoaded, type VerifyRun } from './verify.ts';

/** Versão da engine gravada em `BuildManifest.engineVersion`. */
export const ENGINE_VERSION: string = cliPackage.version;

/** Build recusado por importação parcial, rascunhos ou patches (`checkPublishable`). */
export class PublishRefusedError extends CliError {
  readonly blockers: readonly PublishBlocker[];
  constructor(blockers: readonly PublishBlocker[]) {
    super(`Build recusado: ${blockers.map((b) => b.message).join('; ')} (nada foi publicado)`);
    this.blockers = blockers;
  }
}

/** Build recusado pelo verificador: traz o relatório para a saída mostrar os erros. */
export class BuildBlockedError extends CliError {
  readonly verify: VerifyRun;
  constructor(verify: VerifyRun) {
    super('Build recusado: o verificador encontrou ERROS (nada foi publicado)');
    this.verify = verify;
  }
}

export interface BuildOptions {
  paths?: VnboboPaths;
  /** Pasta do site (padrão `local/dist/<id>`). */
  out?: string;
  /** Pasta pronta do player (testes/ferramentas); padrão: `resolvePlayerDist`. */
  playerDist?: string;
  /** Cache do pipeline de assets (padrão `local/.cache/assets`). */
  cacheDir?: string;
  /**
   * URL pública do site (Open Graph absoluto: prévia de link no WhatsApp/Discord — DECISOES #16).
   * Padrão: `VNBOBO_SITE_URL`; senão `https://<domínio>/` do `CNAME` da pasta de saída.
   */
  siteUrl?: string;
  /** Publicar mesmo assim (`BuildAllowance`). Padrão: `VNBOBO_BUILD_ALLOW`. */
  allow?: readonly BuildAllowance[];
  /**
   * F7: alvo do `publish.json` (`gh`, `cf`…) para o endereço lembrado e a RETENÇÃO (só os pedaços da versão publicada
   * DESTE alvo). Ausente = o `default` do arquivo para o endereço e TODAS as versões publicadas do projeto neste PC
   * para a retenção ("Testar no navegador" e `vnbobo build` nunca tiram do ar o que está no ar em nenhum alvo).
   */
  publishTarget?: string;
  /** F7: "Esconder dos buscadores" (meta `robots` + `X-Robots-Tag`). Padrão: o do `publish.json`; sem ele, LIGADO. */
  hideFromSearch?: boolean;
  /**
   * F7 (pedido E13 (3)): referência pendurada (ação para slide/objeto inexistente, redirecionamento, capa) — `error`
   * (padrão: o build recusa, como a integridade estrita) ou `warning` (sai da versão publicada com aviso:
   * `BuildResult.neutralized`; o projeto não muda). O Publicar do editor usa `warning`.
   */
  danglingRefs?: 'error' | 'warning';
  /**
   * F6 (L04-A): via do empacotador dos `scripts/` — `auto` (padrão: o Vite quando instalado; sem ele, como no pacote
   * portátil, `strip`: um arquivo só, sem imports), `vite` ou `strip` (testes).
   */
  scriptBundler?: ScriptBundler;
  /**
   * F8.01: como o projeto é citado nos comandos do `PUBLICAR.md` (padrão: o `<projeto>`). Projeto aberto por pasta
   * (`--dir`): `--dir <pasta-do-projeto>` — o site nunca leva o caminho do PC.
   */
  projectArg?: string;
  /** F8.01: a marca da engine (`BuildManifest.engine`); padrão `engineStamp()` (versão + commit/árvore pelo git). */
  engine?: EngineStamp;
  log?: (message: string) => void;
  now?: () => Date;
}

/** De onde veio o endereço público do Open Graph. */
export type SiteUrlSource = 'option' | 'env' | 'publish.json' | 'cname';

/** Pedaços da versão PUBLICADA mantidos no site (`game/retained.json`). */
export interface RetainedReport {
  /** Caminhos relativos a `game/` (os do `retained.json`). */
  files: string[];
  /** Alvos cujas cópias publicadas foram lidas (`<cacheDir>/published/<projeto>/<alvo>.build.json`). */
  targets: string[];
  /** Citados pela versão publicada, mas ausentes (ou estragados) no cache deste PC — o player relê (R1). */
  missing: number;
  /**
   * W18 (avancado-01): citados pela versão publicada, mas com ANOTAÇÕES de slide (build de antes do conserto) — não
   * retidos, para as anotações saírem do site já nesta publicação (o player relê, como no `missing`).
   */
  withNotes?: number;
}

export interface BuildWeights {
  /** Bundle do player copiado (sem `.map`). */
  player: number;
  /** JSON publicados (`project.json`, pedaços, tabelas, `build.json`) e o mesmo em gzip. */
  json: number;
  jsonGzip: number;
  scripts: number;
  images: number;
  media: number;
  fonts: number;
  /** `game/` inteiro (= `BuildManifest.totalBytes`). */
  game: number;
  /** Site inteiro (sem `.git`). */
  site: number;
  files: number;
  /** Maior pedaço de seção (bytes, gzip). */
  largestChunk: { file: string; bytes: number; gzip: number };
  /** Primeira carga até a tela de título (HTML + JS + CSS do player + project.json + build.json + fonts.css + pedaço inicial), e em gzip. */
  boot: number;
  bootGzip: number;
}

export interface BuildResult {
  id: string;
  outDir: string;
  manifest: BuildManifest;
  verify: VerifyRun;
  assets: AssetBuildReport;
  player: PlayerDist;
  chunks: number;
  /** `resolve` = resolver os slides vinculados (F5; ~0 sem campos da F5). */
  timings: {
    load: number;
    resolve: number;
    verify: number;
    assets: number;
    player: number;
    data: number;
    total: number;
  };
  weights: BuildWeights;
  /** Camada de VN (F5): slides vinculados, falas, layouts, personagens (`vnStatsLine`). */
  vn: VnStats;
  /** Parcial/rascunhos/patches: o que foi liberado por `allow` vira nota. */
  publish: PublishCheck;
  /** URL pública usada no Open Graph (ausente = `og:image` relativa). */
  siteUrl?: string;
  /** F7: de onde veio o `siteUrl`. */
  siteUrlFrom?: SiteUrlSource;
  /** F7: "Esconder dos buscadores" aplicado (meta `robots`, `X-Robots-Tag`). */
  hideFromSearch: boolean;
  /** F7: o que o build leu do `publish.json` (leitor mínimo; as notas também vão para `notes`). */
  publishSettings: PublishSettings;
  /**
   * F7: o `cacheDir` do build (o do áudio e dos assets): o `@vnbobo/deploy` grava ali a cópia do `build.json`
   * publicado (`PlanInput.cacheDir`) e a retenção da próxima reconstrução lê de lá — passe ESTE valor ao motorista.
   */
  cacheDir: string;
  /** F7: pedaços da versão publicada mantidos (`game/retained.json`). */
  retained: RetainedReport;
  /** F7 (`danglingRefs: 'warning'`): referências penduradas tiradas da versão publicada. */
  neutralized: NeutralizedRef[];
  /** Capa da prévia de link (`game/cover.<hash>.jpg`; ausente = sem `og:image`) e a busca. */
  cover: CoverResult;
  /** `import/report.*` do projeto atualizado (só com a saída padrão). */
  reportUpdated: boolean;
  /**
   * F8.01: a marca da engine deste build (versão; com git, commit e árvore suja) — a mesma de
   * `BuildManifest.engine` no `game/build.json` (F8_DESENHO §1 e §7).
   */
  engine: EngineStamp;
  notes: string[];
}

// ---------------------------------------------------------------------------
// Player
// ---------------------------------------------------------------------------

export interface PlayerDist {
  dir: string;
  /** `packages` = `packages/player/dist` em dia; `cache`/`built` = `local/.cache/player`; `stale` = velho (falhou ao gerar). */
  source: 'override' | 'packages' | 'cache' | 'built' | 'stale';
  note?: string;
}

const PLAYER_STAMP = '.vnbobo-player.json';
/** W19 (rename): o carimbo de um player montado ANTES do rename (cache, `app/player` de um pacote) — nunca vai ao site. */
const LEGACY_PLAYER_STAMP = '.novelo-player.json';

function walkFiles(path: string, out: { rel: string; size: number; mtime: number }[], root: string): void {
  if (!existsSync(path)) return;
  const st = statSync(path);
  if (st.isFile()) {
    out.push({ rel: relative(root, path).split('\\').join('/'), size: st.size, mtime: st.mtimeMs });
    return;
  }
  for (const e of readdirSync(path, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist') continue;
    walkFiles(join(path, e.name), out, root);
  }
}

/** Bundles do player guardados em `local/.cache/player/<impressão digital>/` (os mais novos). */
const PLAYER_CACHE_KEEP = 3;

/**
 * Variáveis que o `vite build` do player recebe do ambiente (F7 B1 marco 2, PLANO_F7 B1: "todo filho do caminho de
 * publicação recebe `env` explícito e mínimo"): o que o Node, o esbuild e o Windows precisam para rodar — nada de
 * token (`VNBOBO_<HOST>_TOKEN`, `GITHUB_TOKEN`…), proxy ou configuração do usuário chega ao filho.
 */
const PLAYER_BUILD_ENV_KEEP: readonly string[] = [
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'COMMONPROGRAMFILES',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'OS',
  'LANG',
  'LC_ALL',
  'TZ',
];

/**
 * Ambiente EXPLÍCITO e mínimo do `vite build` do player: só `PLAYER_BUILD_ENV_KEEP` (comparado sem diferenciar
 * maiúsculas — no Windows o nome vem como `Path`, `SystemRoot`…) + `NODE_ENV=production` (V08: herdado do vitest ou
 * do servidor do Vite, o service worker sumia do bundle).
 */
export function playerBuildEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Record<string, string> {
  const keep = new Set(PLAYER_BUILD_ENV_KEEP);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) if (v !== undefined && keep.has(k.toUpperCase())) out[k] = v;
  out['NODE_ENV'] = 'production';
  return out;
}

/**
 * Pasta pronta do player: `packages/player/dist` quando o `index.html` dele é mais novo que TODAS
 * as fontes (`CLI_CONFIG.playerSources`); senão um bundle em `local/.cache/player/<impressão
 * digital das fontes>/` (gerado só quando as fontes mudam; uma pasta por versão, então dois builds
 * em paralelo nunca apagam o bundle que o outro está copiando). Se a geração falhar (ex. o player
 * está no meio de uma edição), usa o `dist/` velho com aviso; sem nenhum, erro.
 */
export async function resolvePlayerDist(
  paths: VnboboPaths,
  log: (m: string) => void,
  override?: string,
): Promise<PlayerDist> {
  if (override) {
    if (!existsSync(join(override, 'index.html'))) throw new CliError(`Player sem index.html: ${override}`);
    return { dir: override, source: 'override' };
  }
  const files: { rel: string; size: number; mtime: number }[] = [];
  for (const p of CLI_CONFIG.playerSources) walkFiles(join(paths.root, p), files, paths.root);
  files.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  const newest = files.reduce((m, f) => Math.max(m, f.mtime), 0);
  const pkgDist = join(paths.root, 'packages', 'player', 'dist');
  const pkgIndex = join(pkgDist, 'index.html');
  if (existsSync(pkgIndex) && statSync(pkgIndex).mtimeMs >= newest) return { dir: pkgDist, source: 'packages' };
  const fingerprint = createHash('sha256')
    // `prod`: o bundle é SEMPRE o de produção (V08: os gerados sob o vitest/o servidor do Vite saíam sem o service
    // worker e ficavam no cache para todo `vnbobo build` seguinte — a marca nova não reaproveita esses)
    .update(`prod\n${files.map((f) => `${f.rel}:${f.size}:${Math.round(f.mtime)}`).join('\n')}`)
    .digest('hex')
    .slice(0, 16);
  const cacheRoot = join(engineCacheDir(paths), 'player');
  const cacheDir = join(cacheRoot, fingerprint);
  if (existsSync(join(cacheDir, 'index.html'))) return { dir: cacheDir, source: 'cache' };
  log(
    `  player: fontes mais novas que packages/player/dist → gerando bundle em local/.cache/player/${fingerprint} (vite build)`,
  );
  await mkdir(cacheRoot, { recursive: true });
  const tmp = join(cacheRoot, `.tmp-${fingerprint}-${process.pid}`);
  await rm(tmp, { recursive: true, force: true });
  const viteBin = join(dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin', 'vite.js');
  const playerDir = join(paths.root, 'packages', 'player');
  const result = await new Promise<{ code: number | null; output: string }>((done) => {
    const child = spawn(
      process.execPath,
      [viteBin, 'build', '--outDir', tmp, '--emptyOutDir', '--logLevel', 'warn', '--configLoader', 'runner'],
      // NODE_ENV de PRODUÇÃO: herdado de quem chama (o vitest põe `test`, o servidor do Vite `development`), o
      // `import.meta.env.PROD` do player ficava falso e o REGISTRO DO SERVICE WORKER sumia do bundle — os sites
      // publicados não baixavam o capítulo para jogar sem rede (V08; medido nos 3 sites de local/dist).
      // F7 B1: ambiente EXPLÍCITO e mínimo (`playerBuildEnv`) — nenhum token do `vnbobo deploy` chega ao filho
      { cwd: playerDir, stdio: ['ignore', 'pipe', 'pipe'], env: playerBuildEnv() },
    );
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('close', (code) => done({ code, output }));
    child.on('error', (e) => done({ code: -1, output: String(e) }));
  });
  if (result.code === 0 && existsSync(join(tmp, 'index.html'))) {
    try {
      await rename(tmp, cacheDir);
    } catch (e) {
      // outro build gerou a mesma versão ao mesmo tempo: fica a dele
      await rm(tmp, { recursive: true, force: true });
      if (!existsSync(join(cacheDir, 'index.html'))) throw e;
    }
    await writeFile(
      join(cacheDir, PLAYER_STAMP),
      JSON.stringify({ fingerprint, files: files.length, builtAt: new Date().toISOString() }),
    );
    // poda: só as versões mais novas ficam (as outras são de fontes que já mudaram)
    const versions = readdirSync(cacheRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^[0-9a-f]{16}$/.test(e.name) && e.name !== fingerprint)
      .map((e) => ({ dir: join(cacheRoot, e.name), mtime: statSync(join(cacheRoot, e.name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of versions.slice(PLAYER_CACHE_KEEP - 1)) await rm(old.dir, { recursive: true, force: true });
    return { dir: cacheDir, source: 'built' };
  }
  await rm(tmp, { recursive: true, force: true });
  const tail = result.output.trim().split('\n').slice(-8).join('\n');
  if (existsSync(pkgIndex)) {
    const note = `não foi possível gerar o player (vite build saiu com ${result.code}); usando packages/player/dist DESATUALIZADO`;
    log(`  AVISO: ${note}\n${tail}`);
    return { dir: pkgDist, source: 'stale', note };
  }
  throw new CliError('Não foi possível gerar o player (vite build)', tail.split('\n'));
}

/**
 * Copia o player para o site, sem mapas de fonte (`*.map` — o do Workbox traz caminhos locais) e
 * sem o comentário `sourceMappingURL` que apontaria para eles.
 */
async function copyPlayer(src: string, dest: string): Promise<{ bytes: number; files: number; mapsSkipped: number }> {
  let bytes = 0;
  let files = 0;
  let mapsSkipped = 0;
  const walk = async (from: string, to: string, top: boolean): Promise<void> => {
    await mkdir(to, { recursive: true });
    for (const e of readdirSync(from, { withFileTypes: true })) {
      if (top && (e.name === 'game' || e.name === PLAYER_STAMP || e.name === LEGACY_PLAYER_STAMP)) continue;
      const a = join(from, e.name);
      const b = join(to, e.name);
      if (e.isDirectory()) {
        await walk(a, b, false);
        continue;
      }
      if (e.name.endsWith('.map')) {
        mapsSkipped++;
        continue;
      }
      const ext = extname(e.name).toLowerCase();
      if (ext === '.js' || ext === '.mjs' || ext === '.css') {
        const text = (await readFile(a, 'utf8'))
          .replace(/\n?\/\/[#@] sourceMappingURL=[^\n]*/g, '')
          .replace(/\n?\/\*[#@] sourceMappingURL=[^*]*\*\//g, '');
        const out = text.endsWith('\n') ? text : `${text}\n`;
        await writeFile(b, out);
        bytes += Buffer.byteLength(out);
      } else {
        await copyFile(a, b);
        bytes += statSync(b).size;
      }
      files++;
    }
  };
  await walk(src, dest, true);
  return { bytes, files, mapsSkipped };
}

// ---------------------------------------------------------------------------
// Pasta de saída
// ---------------------------------------------------------------------------

/**
 * Nomes na raiz do site que o build NUNCA apaga (git do site, domínio, ligação do Vercel, kit de
 * publicação — escrito à parte, só onde falta). Todo o resto é trocado pelo site novo.
 */
const PRESERVED_ROOT = new Set(['.git', '.github', '.vercel', 'CNAME', '.nojekyll', 'vercel.json', '_headers']);
/** Pastas de `game/` que são do `@vnbobo/assets` (ele limpa sozinho). */
const ASSET_DIRS = ['media', 'fonts'] as const;
/** Arquivos de `game/<ASSET_DIRS>` com nome FIXO que o assets regrava sempre: copiados, não ligados. */
const NO_LINK = new Set(['fonts/fonts.css']);

/** `path` é `dir` ou está dentro dele (no Windows, sem diferenciar maiúsculas, como o disco). */
export function isWithin(path: string, dir: string): boolean {
  const rel = relative(resolve(dir), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Recusa pastas de saída perigosas: a raiz do repositório (ou acima), qualquer pasta do repositório
 * fora de `local/`, a pasta do projeto (ou dentro/contendo), a pasta de um original ou de `Data`, e
 * pasta NÃO vazia que não seja um build anterior (`game/build.json`) — o build limpa a saída.
 */
export function assertSafeOutDir(
  outDir: string,
  paths: VnboboPaths,
  project: string,
  privateDirs: readonly string[],
): void {
  const out = resolve(outDir);
  const refuse = (why: string): never => {
    throw new CliError(`Pasta de saída recusada: ${out} — ${why}`);
  };
  if (dirname(out) === out) refuse('é a raiz de um disco');
  if (isWithin(paths.root, out)) refuse('é a raiz do repositório ou acima dela');
  if (isWithin(out, paths.root) && !isWithin(out, paths.local)) refuse('dentro do repositório só em local/ (privado)');
  if (isWithin(out, paths.local) && !isWithin(out, join(paths.local, 'dist')) && !isWithin(out, paths.cache))
    refuse('dentro de local/ só em local/dist/ ou local/.cache/');
  if (isWithin(out, project) || isWithin(project, out)) refuse('é (ou contém) a pasta do projeto');
  for (const d of privateDirs)
    if (isWithin(out, d) || isWithin(d, out)) refuse('é (ou contém) a pasta de um original/Data');
  if (existsSync(out)) {
    const entries = readdirSync(out).filter((n) => !PRESERVED_ROOT.has(n));
    if (entries.length && !isPreviousBuild(out))
      refuse('pasta não vazia e sem um build anterior do VNbobo (game/); escolha uma pasta vazia');
  }
}

/**
 * A pasta já recebeu um build do VNbobo (completo ou interrompido — ex. recusado pela varredura de
 * privacidade, que não grava o `build.json`)?
 */
function isPreviousBuild(out: string): boolean {
  const game = join(out, 'game');
  return (
    existsSync(join(game, 'build.json')) ||
    existsSync(join(game, 'project.json')) ||
    (existsSync(join(game, 'media')) && existsSync(join(game, 'fonts')))
  );
}

/** Pasta temporária de um build (W19: também a de um build do VNbobo de antes do rename, `.novelo-tmp-`, é faxinada). */
const STAGING_RE = /^\.(.+)\.(?:vnbobo|novelo)-tmp-(\d+)$/;

/** O processo ainda existe? (pasta temporária de outro build em andamento não é apagada). */
function processAlive(pid: number): boolean {
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Pasta temporária IRMÃ da saída (mesmo disco: a troca no fim é `rename`), com o pid; apaga as
 * sobras de builds interrompidos desta mesma saída. `game/media` e `game/fonts` do site anterior
 * entram por link físico — o `@vnbobo/assets` só copia o que mudou e poda o resto (apagar o link
 * na pasta temporária não mexe no site anterior). Sem link (disco que não suporta) = cópia normal
 * pelo assets.
 */
async function prepareStaging(out: string): Promise<{ dir: string; linked: number }> {
  const parent = dirname(out);
  const name = basename(out);
  await mkdir(parent, { recursive: true });
  for (const e of readdirSync(parent)) {
    const m = STAGING_RE.exec(e);
    if (m && m[1] === name && !processAlive(Number(m[2]))) await rm(join(parent, e), { recursive: true, force: true });
  }
  const dir = join(parent, `.${name}.vnbobo-tmp-${process.pid}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, 'game'), { recursive: true });
  let linked = 0;
  for (const sub of ASSET_DIRS) {
    const from = join(out, 'game', sub);
    if (!existsSync(from)) continue;
    await mkdir(join(dir, 'game', sub), { recursive: true });
    for (const e of readdirSync(from, { withFileTypes: true })) {
      if (!e.isFile() || NO_LINK.has(`${sub}/${e.name}`)) continue;
      try {
        await link(join(from, e.name), join(dir, 'game', sub, e.name));
        linked++;
      } catch {
        return { dir, linked }; // sem link físico neste disco: o assets copia
      }
    }
  }
  return { dir, linked };
}

/**
 * Troca o site: tira da saída tudo o que não é preservado (`PRESERVED_ROOT`) e move para lá o
 * conteúdo da pasta temporária (`rename`, mesmo disco). Falha no meio (arquivo em uso no Windows)
 * → erro que diz onde ficou o site novo completo.
 */
async function swapIntoOutDir(staging: string, out: string, root: string): Promise<void> {
  let moving = false;
  try {
    await mkdir(out, { recursive: true });
    for (const name of readdirSync(out)) {
      if (PRESERVED_ROOT.has(name)) continue;
      await rm(join(out, name), { recursive: true, force: true });
    }
    moving = true;
    for (const name of readdirSync(staging)) await rename(join(staging, name), join(out, name));
  } catch (e) {
    throw new SwapError(
      `Não foi possível trocar o site em ${displayPath(out, root)} (arquivo em uso? servidor ou explorador aberto na pasta?)`,
      [
        (e as Error).message,
        moving
          ? `a troca parou no meio: o site em ${displayPath(out, root)} está INCOMPLETO e o resto ficou em ${displayPath(staging, root)}`
          : `o site novo está completo em ${displayPath(staging, root)} (o anterior pode ter perdido arquivos)`,
        'feche o que usa a pasta e rode o build de novo (a pasta temporária é apagada no próximo build)',
      ],
    );
  }
  await rm(staging, { recursive: true, force: true });
}

/** Falha na troca final: a pasta temporária fica (é o que sobrou do site novo). */
class SwapError extends CliError {}

// ---------------------------------------------------------------------------
// Dados publicados
// ---------------------------------------------------------------------------

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * Replacer do JSON publicado: tira o rastro de importação dos OBJETOS (`origin`: nome original,
 * macro, `lost`, `raw`, `rasterCandidate`) e o XML original dos SLIDES (`origin.raw`). O player,
 * o render e o runtime não leem `origin`; o projeto em `local/projects` continua completo.
 * F7 B1: a origem do SLIDE inteira também sai (`PUBLISH_CONFIG.slideOrigin`) — ela levava o nome do
 * arquivo ORIGINAL (`origin.file`) para todo pedaço publicado.
 * W18 (avancado-01): as ANOTAÇÕES do slide (`notes`, a aba Anotações) também saem (`PUBLISH_CONFIG.slideNotes`) — são
 * do autor e iam em texto aberto para o site. Como no `origin` do slide, o teste é o do SLIDE (`id` + `objects`): um
 * campo `notes` de outro lugar (o `params` livre de um módulo, por exemplo) fica.
 */
export function publishReplacer(this: unknown, key: string, value: unknown): unknown {
  if (
    key === 'notes' &&
    !PUBLISH_CONFIG.slideNotes &&
    isRecord(this) &&
    typeof this['id'] === 'string' &&
    Array.isArray(this['objects'])
  )
    return undefined;
  if (key === 'origin' && isRecord(this) && typeof this['id'] === 'string' && 'x' in this && 'kind' in this)
    return CLI_CONFIG.publish.objectOrigin ? value : undefined;
  if (
    key === 'origin' &&
    !PUBLISH_CONFIG.slideOrigin &&
    isRecord(this) &&
    typeof this['id'] === 'string' &&
    Array.isArray(this['objects']) &&
    isRecord(value) &&
    'sldId' in value
  )
    return undefined;
  if (key === 'raw' && isRecord(this) && 'sldId' in this) return CLI_CONFIG.publish.slideOriginRaw ? value : undefined;
  // F7 L1 4 (G14, W13 onda 2): `alt` que é só nome de arquivo de mídia levaria o nome do arquivo do jogo para a internet
  if (
    key === 'alt' &&
    typeof value === 'string' &&
    isRecord(this) &&
    'kind' in this &&
    PUBLISH_CONFIG.altFileName.test(value.trim())
  )
    return undefined;
  return value;
}

/**
 * `project.json` publicado: igual ao do projeto, SEM `import` (F7 B1: os nomes dos arquivos originais e o perfil não
 * vão para a internet — campo opcional no formato; o player não lê) e (com `CLI_CONFIG.publish.assetOrigin` false)
 * sem a origem dos assets — `origin: []` e `originalName: ''`, porque o validador (e o `assertValidProject` do player)
 * exige os campos. W15 (G13): sem `AssetEntry.derivedFrom` (de que imagem uma derivada saiu — só o editor usa; o build
 * IGNORA o campo, FORMATO §6.3). W16 (com `CLI_CONFIG.publish.catalogOrigin` false): sem a `origin` das faixas, tabelas
 * e variáveis (de que arquivo/rótulo do original cada uma saiu — opcional no formato; o player não lê).
 */
export function publishedProject(project: Project): Project {
  const p = structuredClone(project);
  delete p.import;
  for (const a of Object.values(p.assets)) delete a.derivedFrom;
  if (!CLI_CONFIG.publish.assetOrigin)
    for (const a of Object.values(p.assets)) {
      a.origin = [];
      a.originalName = '';
    }
  if (!CLI_CONFIG.publish.catalogOrigin) {
    for (const t of p.tracks) delete t.origin;
    for (const t of p.tables) delete t.origin;
    for (const v of p.variables) delete v.origin;
  }
  // F5: os objetos dos LAYOUTS de jogo moram no `project.json` (não passam pelo `publishReplacer` dos
  // pedaços) — sem o rastro de importação, como os objetos dos slides
  if (!CLI_CONFIG.publish.objectOrigin)
    for (const l of p.layouts ?? [])
      forEachObject(l.objects ?? [], (o) => {
        delete o.origin;
      });
  // F7 L1 4 (G14, W13 onda 2): o mesmo do `publishReplacer` para o `alt` que é nome de arquivo de mídia
  for (const l of p.layouts ?? [])
    forEachObject(l.objects ?? [], (o) => {
      if (o.alt !== undefined && PUBLISH_CONFIG.altFileName.test(o.alt.trim())) delete o.alt;
    });
  return p;
}

export interface Chunk {
  /** Nome PUBLICADO, com o hash do conteúdo (`chapters/<cap>/<seção>.<n>.<hash8>.json`), relativo a `game/`. */
  file: string;
  doc: SectionFile;
  /** O JSON publicado (minificado, `publishReplacer`) — exatamente os bytes do arquivo. */
  text: string;
}

/**
 * Nome do pedaço `k` de uma seção SEM hash (relativo a `game/`): o da prévia ao vivo (`server-preview.ts`, manifesto
 * sintetizado a cada mudança). O build publica `hashedChunkFileName`.
 */
export const chunkFileName = (chapter: string, section: string, k: number): string =>
  `chapters/${chapter}/${section}.${k}.json`;

/** F7: nome PUBLICADO do pedaço — `chapters/<cap>/<seção>.<n>.<hash8>.json` (FORMATO §12, emenda da F7). */
export const hashedChunkFileName = (chapter: string, section: string, k: number, hash8: string): string =>
  `chapters/${chapter}/${section}.${k}.${hash8}.json`;

/** Pedaço com hash no nome (relativo a `game/`; `..` é recusado à parte por `safeRel`); o grupo 1 é o `hash8`. */
export const HASHED_CHUNK_RE = /^chapters\/[^/\\:]+\/[^/\\:]+\.\d+\.([0-9a-f]{8})\.json$/;

/** `hash8` do conteúdo publicado de um pedaço (8 hex do sha256). */
export const chunkHash = (text: string | Buffer): string =>
  createHash('sha256').update(text).digest('hex').slice(0, PUBLISH_CONFIG.chunkHashChars);

/** Slides do arquivo da seção na ordem de `Section.slides` (a fonte da verdade da ordem). */
export function orderedSectionSlides(slideIds: readonly string[], file: SectionFile, key: string): Slide[] {
  const byId = new Map(file.slides.map((s) => [s.id, s]));
  return slideIds.map((id) => {
    const s = byId.get(id);
    if (!s) throw new CliError(`Seção ${key}: slide ${id} listado no project.json e ausente do arquivo`);
    return s;
  });
}

/** Quantos pedaços uma seção com `n` slides tem (seção vazia = 1 pedaço vazio). */
export const chunkCount = (n: number, chunkSlides: number = CLI_CONFIG.chunkSlides): number =>
  Math.max(1, Math.ceil(n / chunkSlides));

/**
 * Seções em pedaços de `chunkSlides` slides, na ordem de `Section.slides` (a fonte da verdade):
 * o pedaço k tem as posições [k·n, (k+1)·n) — exatamente o `sectionChunkIndex` do formato.
 * Seção vazia = um pedaço vazio (o manifesto exige ≥ 1 arquivo). F7: o nome leva o hash do JSON
 * PUBLICADO (`text`, com o `publishReplacer`) — mesmo conteúdo, mesmo nome.
 */
export function chunkSections(
  project: Project,
  sections: readonly SectionFile[],
  chunkSlides: number = CLI_CONFIG.chunkSlides,
): { chunks: Chunk[]; sections: Record<string, string[]> } {
  const byKey = new Map(sections.map((s) => [`${s.chapter}/${s.section}`, s]));
  const chunks: Chunk[] = [];
  const out: Record<string, string[]> = {};
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const key = `${ch.id}/${sec.id}`;
      const file = byKey.get(key);
      if (!file) throw new CliError(`Seção ${key} sem arquivo carregado`);
      const ordered = orderedSectionSlides(sec.slides, file, key);
      const n = chunkCount(ordered.length, chunkSlides);
      const files: string[] = [];
      for (let k = 0; k < n; k++) {
        const doc: SectionFile = {
          format: file.format,
          chapter: ch.id,
          section: sec.id,
          slides: ordered.slice(k * chunkSlides, (k + 1) * chunkSlides),
        };
        const text = JSON.stringify(doc, publishReplacer);
        const path = hashedChunkFileName(ch.id, sec.id, k, chunkHash(text));
        files.push(path);
        chunks.push({ file: path, doc, text });
      }
      out[key] = files;
    }
  return { chunks, sections: out };
}

/** Caminho relativo publicado seguro (sem `..`, sem absoluto, com `/`). */
export function safeRel(p: string, what: string): string {
  const norm = p.split('\\').join('/');
  if (!norm || norm.startsWith('/') || /^[A-Za-z]:/.test(norm) || norm.split('/').includes('..'))
    throw new CliError(`${what}: caminho inválido "${p}"`);
  return norm;
}

/**
 * Empacota UM módulo de script (`ModuleDecl.entry = scripts/…`, TS ou JS) em `<outDir>/<id>.js` (ES, minificado, um
 * arquivo só) e devolve o caminho. L04-A da F6: o empacotador SEGURO mora em `../scripts.ts` (`bundleScript` — via do
 * Vite confinada a `scripts/` + `vnbobo/kit`, ou a via sem o Vite do pacote portátil); esta assinatura fica para quem já
 * chamava (prévia da CLI, rota da L10). Avisos (`eval`…) e a via usada: `bundleScript`.
 */
export async function bundleScriptModule(
  projectDirPath: string,
  module: { id: string; entry: string },
  outDir: string,
  opts: ScriptBundleOptions = {},
): Promise<string> {
  return (await bundleScript(projectDirPath, module, outDir, opts)).file;
}

/**
 * Empacota os módulos `scripts/…` do projeto em `game/scripts/<id>.js` (L04-A: `bundleScript`). Avisos (`eval`,
 * `new Function`… — o site publicado bloqueia pela CSP) vão para `notes`; sem o Vite (pacote portátil), um script que
 * importa outros arquivos NÃO é publicado e a nota diz por quê — o Publicar segue (PLANO_F6 L04 (g)).
 */
async function bundleScripts(
  project: Project,
  projectDirPath: string,
  gameDir: string,
  notes: string[],
  bundler: ScriptBundler = 'auto',
): Promise<{ scripts: Record<string, string>; bytes: number }> {
  const mods = (project.modules ?? []).filter((m) => m.entry.startsWith('scripts/'));
  checkScriptModuleIds(mods); // "Heli" e "heli" seriam o MESMO game/scripts/<id>.js no Windows/macOS
  const scripts: Record<string, string> = {};
  let bytes = 0;
  for (const m of mods) {
    let r;
    try {
      r = await bundleScript(projectDirPath, m, join(gameDir, 'scripts'), { bundler });
    } catch (e) {
      if (!(e instanceof ScriptNeedsBundlerError)) throw e;
      notes.push(e.message);
      continue;
    }
    notes.push(...r.warnings);
    scripts[m.id] = `scripts/${m.id}.js`;
    bytes += r.bytes;
  }
  return { scripts, bytes };
}

// ---------------------------------------------------------------------------
// index.html, manifesto do PWA, service worker
// ---------------------------------------------------------------------------

const escAttr = (s: string): string =>
  s.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/**
 * Descrição do jogo: `Project.description` (do autor) ou gerada do título e dos capítulos. Capítulo com `unlockWhen`
 * (bloqueado no começo) fica de fora — o título dele seria spoiler no <head> do site (pedido 4 da F8.09).
 */
export function gameDescription(project: Project): string {
  const own = project.description?.trim();
  if (own) return own.length > CLI_CONFIG.descriptionMax ? `${own.slice(0, CLI_CONFIG.descriptionMax - 1)}…` : own;
  const chapters = project.chapters.filter((c) => c.kind !== 'launcher' && c.unlockWhen === undefined);
  const list = chapters.map((c) => c.title).join(', ');
  const text =
    chapters.length > 1
      ? `${project.title}: ${chapters.length} capítulos (${list}). Jogue no navegador, no celular ou no PC.`
      : `${project.title}. Jogue no navegador, no celular ou no PC.`;
  return text.length > CLI_CONFIG.descriptionMax ? `${text.slice(0, CLI_CONFIG.descriptionMax - 1)}…` : text;
}

/**
 * Metadados do `<head>`. `cover` = capa publicada (`cover.ts`: a primeira imagem COM CONTEÚDO na
 * ordem em que o jogador vê os slides, em JPEG 1200×630), relativa a `game/`; sem ela, sem `og:image`.
 * F7: `hideFromSearch` põe `<meta name="robots" content="noindex,nofollow">` (no GitHub Pages é a única
 * forma: o `_headers` não vale lá).
 */
export function headTags(
  project: Project,
  cover: BuiltFile | undefined,
  siteUrl: string | undefined,
  opts: { hideFromSearch?: boolean } = {},
): string {
  const title = escAttr(project.title);
  const desc = escAttr(gameDescription(project));
  const base = siteUrl ? (siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`) : undefined;
  const tags = [
    ...(opts.hideFromSearch ? [`<meta name="robots" content="${PUBLISH_CONFIG.robotsMeta}" />`] : []),
    `<meta name="description" content="${desc}" />`,
    `<meta name="application-name" content="${title}" />`,
    `<meta name="apple-mobile-web-app-title" content="${title}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:locale" content="${escAttr((project.locale ?? 'pt-BR').replace('-', '_'))}" />`,
  ];
  if (base) tags.push(`<meta property="og:url" content="${escAttr(base)}" />`);
  if (cover) {
    const url = `${base ?? './'}game/${cover.file}`;
    tags.push(
      `<meta property="og:image" content="${escAttr(url)}" />`,
      `<meta property="og:image:type" content="${escAttr(cover.mime)}" />`,
      ...(cover.w && cover.h
        ? [
            `<meta property="og:image:width" content="${cover.w}" />`,
            `<meta property="og:image:height" content="${cover.h}" />`,
          ]
        : []),
      `<meta property="og:image:alt" content="${title}" />`,
      `<meta name="twitter:card" content="summary_large_image" />`,
    );
  } else tags.push(`<meta name="twitter:card" content="summary" />`);
  return tags.join('\n    ');
}

/**
 * Injeta título/descrição/Open Graph no `index.html` do player. W18 (MAL-01): toda troca pelo `replaceLiteral` — o
 * título/descrição/idioma do autor com `$'`, `` $` ``, `$&` ou `$$` entra como está (antes o `String.replace`
 * interpretava: `$'` publicava um `<title>` com o resto do documento e o site nunca carregava).
 */
export function injectHead(html: string, project: Project, head: string, notes: string[]): string {
  let out = html;
  const title = `<title>${escAttr(project.title)}</title>`;
  out = /<title>[\s\S]*?<\/title>/.test(out)
    ? replaceLiteral(out, /<title>[\s\S]*?<\/title>/, title)
    : replaceLiteral(out, '</head>', `${title}</head>`);
  // W19 (rename): o marcador de um player montado ANTES do rename (`<!--novelo:head-->`) também vale
  if (/<!--(?:vnbobo|novelo):head[\s\S]*?-->/.test(out))
    out = replaceLiteral(out, /<!--(?:vnbobo|novelo):head[\s\S]*?-->/, head);
  else {
    notes.push('index.html do player sem o marcador <!--vnbobo:head-->: metadados inseridos antes de </head>');
    out = replaceLiteral(out, '</head>', `    ${head}\n  </head>`);
  }
  out = replaceLiteral(out, /<html lang="[^"]*"/, `<html lang="${escAttr(project.locale ?? 'pt-BR')}"`);
  return out;
}

/**
 * Nome curto do ícone do Android (≤ `shortNameMax`): o título inteiro se couber; senão as palavras
 * iniciais que cabem, sem terminar em palavra de 1–2 letras ("Salve a Pátria" → "Salve"); uma
 * primeira palavra longa demais é cortada.
 */
export function shortName(title: string): string {
  const max = CLI_CONFIG.shortNameMax;
  const t = title.trim();
  if (t.length <= max) return t;
  const words = t.split(/\s+/);
  const kept: string[] = [];
  for (const w of words) {
    if ([...kept, w].join(' ').length > max) break;
    kept.push(w);
  }
  while (kept.length > 1 && (kept.at(-1) ?? '').length <= 2) kept.pop();
  return kept.length ? kept.join(' ') : t.slice(0, max);
}

/** `manifest.webmanifest` com o nome do jogo (nome curto ≤ 12 para o ícone do Android). */
export function rewriteWebManifest(json: string, project: Project): string {
  const m = JSON.parse(json) as Record<string, unknown>;
  m['name'] = project.title;
  m['short_name'] = shortName(project.title);
  m['description'] = gameDescription(project);
  m['lang'] = project.locale ?? 'pt-BR';
  m['orientation'] = project.player.orientation;
  return JSON.stringify(m);
}

const md5 = (s: string | Buffer): string => createHash('md5').update(s).digest('hex');

/**
 * Atualiza a revisão do precache do Workbox para os arquivos reescritos (`index.html`,
 * `manifest.webmanifest`): sem isso, o service worker de um jogo republicado com outro título
 * continuaria servindo a versão velha. Devolve o texto novo e quantas entradas mudaram.
 */
export function updateSwRevisions(sw: string, files: Record<string, string>): { text: string; updated: number } {
  let updated = 0;
  let text = sw;
  for (const [url, revision] of Object.entries(files)) {
    const re = new RegExp(
      `(\\{\\s*"?url"?\\s*:\\s*"${url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*,\\s*"?revision"?\\s*:\\s*")([0-9a-f]+)(")`,
      'g',
    );
    text = text.replace(re, (_m, a: string, _old: string, c: string) => {
      updated++;
      return `${a}${revision}${c}`;
    });
  }
  return { text, updated };
}

// ---------------------------------------------------------------------------
// Kit de publicação
// ---------------------------------------------------------------------------

const DEPLOY_YML = `# Publica no GitHub Pages o site estático gerado pelo "vnbobo build".
#
# Como usar (um jogo por repositório — o caso padrão):
#   1. Crie um repositório (privado, se preferir — Pages em repositório privado exige plano pago;
#      senão use Vercel/Cloudflare, ver PUBLICAR.md) e envie o CONTEÚDO desta pasta para a branch
#      main: este arquivo fica em .github/workflows/ na RAIZ do repositório, como o GitHub exige.
#   2. No GitHub: Settings → Pages → Build and deployment → Source: "GitHub Actions".
#   3. Cada push na main publica de novo. O endereço fica https://<usuário>.github.io/<repositório>/.
#
# Vários jogos num repositório só: o GitHub SÓ roda fluxos de .github/workflows/ na raiz do
# repositório (o .github/ de dentro da pasta de cada jogo é ignorado). Copie este arquivo para a
# raiz e escolha SITE_DIR:
#   - SITE_DIR: .        com uma pasta por jogo (subteste/, salve/…): cada jogo fica em
#                        https://<usuário>.github.io/<repositório>/<jogo>/;
#   - SITE_DIR: <jogo>   publica SÓ aquele jogo, em https://<usuário>.github.io/<repositório>/.
#
# Subpasta / "base path": o site só usa caminhos RELATIVOS (o player é gerado com base './'), então
# funciona igual na raiz e em qualquer subpasta. Nada precisa ser reescrito.
# Prévia de link (WhatsApp/Discord): gere o site com VNBOBO_SITE_URL=<endereço final> (PUBLICAR.md).
name: Publicar no GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

env:
  # Pasta publicada, relativa à raiz do repositório ('.' = o repositório inteiro; ver acima).
  SITE_DIR: .

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: \${{ env.SITE_DIR }}
      - id: deployment
        uses: actions/deploy-pages@v4
`;

/** Opções do kit de publicação que dependem do projeto (F7). */
export interface DeployKitOptions {
  /** "Esconder dos buscadores": `X-Robots-Tag: noindex, nofollow` em todo o site (padrão LIGADO). */
  hideFromSearch?: boolean;
}

/**
 * Arquivos de nome FIXO em `game/` que mudam a cada build (F7): sempre revalidar. Os pedaços (`game/chapters/*`) têm o
 * hash do conteúdo no nome desde a F7 e são imutáveis.
 */
const KIT_NO_CACHE_GAME = ['build.json', 'project.json', PUBLISH_CONFIG.retainedFile] as const;

function vercelJson(opts: DeployKitOptions = {}): string {
  const h = (source: string, value: string): unknown => ({ source, headers: [{ key: 'Cache-Control', value }] });
  return `${JSON.stringify(
    {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      headers: [
        ...(opts.hideFromSearch === false
          ? []
          : [{ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: PUBLISH_CONFIG.robotsHeader }] }]),
        h('/assets/(.*)', CLI_CONFIG.immutableCache),
        h('/game/media/(.*)', CLI_CONFIG.immutableCache),
        h('/game/chapters/(.*)', CLI_CONFIG.immutableCache),
        // só os arquivos de fonte: o `fonts.css` (nome fixo, muda com o conjunto de fontes) revalida
        h('/game/fonts/(.*\\.woff2)', CLI_CONFIG.fontsCache),
        h('/game/fonts/fonts.css', CLI_CONFIG.fontsCssCache),
        ...KIT_NO_CACHE_GAME.map((f) => h(`/game/${f}`, 'no-cache')),
        h('/sw.js', 'no-cache'),
      ],
    },
    null,
    2,
  )}\n`;
}

function headersFile(opts: DeployKitOptions = {}): string {
  return [
    '# Cabeçalhos de cache (Cloudflare Pages / Workers / Netlify). Nomes com hash são imutáveis (inclusive os',
    '# pedaços das seções, game/chapters/); fonts.css, build.json, project.json e retained.json (nome fixo)',
    '# sempre revalidam.',
    ...(opts.hideFromSearch === false
      ? []
      : [
          '# "Esconder dos buscadores" (publish.json): o site não aparece no Google; quem tem o link joga igual.',
          '/*',
          `  X-Robots-Tag: ${PUBLISH_CONFIG.robotsHeader}`,
        ]),
    '/assets/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/media/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/chapters/*',
    `  Cache-Control: ${CLI_CONFIG.immutableCache}`,
    '/game/fonts/*.woff2',
    `  Cache-Control: ${CLI_CONFIG.fontsCache}`,
    '/game/fonts/fonts.css',
    `  Cache-Control: ${CLI_CONFIG.fontsCssCache}`,
    ...KIT_NO_CACHE_GAME.flatMap((f) => [`/game/${f}`, '  Cache-Control: no-cache']),
    '/sw.js',
    '  Cache-Control: no-cache',
    '',
  ].join('\n');
}

/**
 * Hash (md5) do kit gerado por versões ANTERIORES do build: arquivo igual a um destes é padrão
 * velho (não personalizado) e é atualizado; diferente de tudo = do autor, mantido.
 */
const KIT_PREVIOUS_DEFAULTS: Readonly<Record<string, readonly string[]>> = {
  // onda 2 (antes da correção): comentário errado do SITE_DIR; cache de 1 dia no fonts.css
  '.github/workflows/deploy.yml': ['3a73ed14b811002a3b7dec37f01dd7de'],
  // + até a F7 (W13): sem `X-Robots-Tag`, pedaços sem cache imutável, sem `no-cache` no build.json/project.json
  'vercel.json': ['f4b66e18de13675d78f3b40dc1b194d5', 'aa6d5d5e2ac8243c9d81c433f4a33379'],
  _headers: ['2c72562ae17a6e4678931250be0a35fb', 'f1163b22924839b5d90e5f2d1e501b39'],
};

export function publishGuide(
  project: Project,
  folder: string,
  siteUrl: string | undefined,
  opts: { siteUrlFrom?: SiteUrlSource; hideFromSearch?: boolean } = {},
): string {
  const urlState = siteUrl
    ? `Este build usou \`${siteUrl}\` como endereço final (prévia de link com imagem)${
        opts.siteUrlFrom === 'publish.json'
          ? ' — o endereço LEMBRADO no `publish.json` do projeto (o Publicar do editor grava)'
          : ''
      }.`
    : 'Este build NÃO tinha o endereço final: a prévia de link sai sem imagem (ver abaixo).';
  const searchState =
    opts.hideFromSearch === false
      ? 'Este build NÃO está escondido dos buscadores (`"hideFromSearch": false` no `publish.json`): o site pode aparecer no Google.'
      : 'Este build está **escondido dos buscadores** (padrão): `<meta name="robots" content="noindex,nofollow">` no `index.html` e `X-Robots-Tag` no `_headers`/`vercel.json` (no GitHub Pages só a meta vale). Quem tem o link joga igual. Para mostrar no Google: `"hideFromSearch": false` no `publish.json` do projeto (ou desligue "Esconder dos buscadores" no Publicar do editor).';
  return `# Publicar "${project.title}"

Esta pasta é um **site estático completo** gerado pelo VNbobo (player + \`game/\`). Ela
funciona em qualquer hospedagem de arquivos estáticos, na raiz ou numa subpasta (todos os caminhos
são relativos). PWA, tela cheia e "Adicionar à tela inicial" exigem **HTTPS** (todas as opções
abaixo dão HTTPS de graça).

## Sem programar (pelo editor do VNbobo)

Não precisa de terminal nem de Git:

1. No editor, **Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel**. Na 1ª vez o VNbobo pede a conta
   (Contas de publicação) e mostra um resumo; o envio só acontece quando você clica em **Publicar agora**.
2. O VNbobo lembra o endereço do site: a prévia do link no WhatsApp/Discord já sai **com imagem**, e
   publicar de novo envia só o que mudou.
3. Sem conta em nenhuma dessas: arraste ESTA PASTA (descompactada) para o Netlify ("Deploy manually") ou para o
   Cloudflare Pages ("Upload assets"). Para o itch.io, use **Jogo › Publicar ▾ › Pacote para o itch.io**.
4. Abra o link no celular e jogue um pouco antes de mandar para os outros.

O arquivo \`LICENSES.txt\` (licenças do player do VNbobo e dos componentes dele) vai junto com o site — deixe-o lá.

O resto deste arquivo é para quem publica pelo **terminal** (Git, npm).

## Pelo terminal: conferir antes

Antes de publicar, confira localmente: \`npm run vnbobo -- preview ${folder}\` (prévia) ou sirva
esta pasta com qualquer servidor estático (ex. \`py -m http.server -d <esta pasta> --bind 127.0.0.1\`)
e abra no Edge/Chrome. O \`--bind 127.0.0.1\` deixa o site só NESTE computador: sem ele, o Python abre
a pasta para a rede local inteira (e o Firewall do Windows pergunta).

## Prévia de link (WhatsApp, Discord, Facebook)

Esses apps só mostram a imagem da prévia com o endereço COMPLETO (\`og:image\` absoluto, \`og:url\`).
Gere o site com o endereço final, terminado em \`/\`:

- em qualquer terminal: \`npm run vnbobo -- build ${folder} --site-url https://<usuário>.github.io/<repositório>/\`
- ou pela variável \`VNBOBO_SITE_URL\` — PowerShell: \`$env:VNBOBO_SITE_URL = "https://<usuário>.github.io/<repositório>/"; npm run vnbobo -- build ${folder}\`
- bash: \`VNBOBO_SITE_URL=https://<usuário>.github.io/<repositório>/ npm run vnbobo -- build ${folder}\`
- ou LEMBRADO no \`publish.json\` da pasta do projeto (o Publicar do editor grava; o build usa o \`siteUrl\` do alvo
  \`default\`): \`{ "version": 1, "default": "gh", "targets": [{ "id": "gh", …, "siteUrl": "https://<usuário>.github.io/<repositório>/" }] }\`

Vercel: \`https://<projeto>.vercel.app/\`; Cloudflare Pages: \`https://<projeto>.pages.dev/\`; domínio
próprio: \`https://<domínio>/\` (com um arquivo \`CNAME\` nesta pasta o build já usa o domínio dele).
Jogo numa subpasta do repositório: inclua a subpasta (\`…/<repositório>/<jogo>/\`). ${urlState}

## Buscadores (Google)

${searchState}

## GitHub Pages pelo Git (o padrão)

1. Envie o **conteúdo** desta pasta para um repositório (branch \`main\`): o fluxo
   \`.github/workflows/deploy.yml\` (já incluído) fica na raiz do repositório, como o GitHub exige.
2. Settings → Pages → Source: **GitHub Actions**. Cada push publica de novo. Se o 1º push foi
   ANTES deste passo, o fluxo "Publicar no GitHub Pages" falhou: em Actions, abra-o › **Run workflow**.
3. Endereço: \`https://<usuário>.github.io/<repositório>/\`. Domínio próprio: arquivo \`CNAME\`
   nesta pasta (o build não o apaga).

**Vários jogos num repositório:** o GitHub só roda fluxos de \`.github/workflows/\` na RAIZ do
repositório — o \`.github/\` dentro da pasta de cada jogo é ignorado. Copie o \`deploy.yml\` para a
raiz e escolha \`SITE_DIR\` nele: \`.\` com uma pasta por jogo (\`subteste/\`, \`salve/\`…) publica
todos, cada um em \`https://<usuário>.github.io/<repositório>/<jogo>/\`; \`SITE_DIR: <jogo>\`
publica só aquele jogo, em \`https://<usuário>.github.io/<repositório>/\`.

Limites do GitHub Pages: site até 1 GB; arquivo até 100 MB. Pages em repositório **privado** exige
plano pago — para repositório privado grátis, use Vercel ou Cloudflare Pages e DESLIGUE o fluxo do
Pages, que falharia a cada push: Actions › "Publicar no GitHub Pages" › … › **Disable workflow**.

## Vercel (site estático genérico, repositório privado ok)

- Pela linha de comando: \`npx vercel deploy <esta pasta> --prod\` (primeira vez: escolha "Other"
  como framework; **sem** comando de build; diretório de saída = a própria pasta).
- Pelo site: importe o repositório, Framework Preset **Other**, Build Command vazio, Output
  Directory = pasta do site (\`.\` se o repositório for só esta pasta).
- \`vercel.json\` (incluído) só define cabeçalhos: cache (arquivos com hash no nome são imutáveis) e,
  escondido dos buscadores, o \`X-Robots-Tag\`.

## Cloudflare Pages / Netlify

- Cloudflare Pages: "Upload assets" (arraste esta pasta) ou conecte o repositório sem comando de
  build, com o diretório de saída = esta pasta. Netlify: "Deploy manually" (arraste a pasta).
- \`_headers\` (incluído) define o mesmo cache (e o \`X-Robots-Tag\`).

## Atualizar

Rode \`vnbobo build\` de novo na MESMA pasta: o site novo é montado à parte e só substitui o velho
no fim (um build que falha não estraga o publicado); \`.git\`, \`CNAME\`, \`.vercel\` e o kit de
publicação ficam.

**Republicar sem misturar versões.** Imagens, áudio, vídeo, a capa, o código do player e os pedaços
das seções (\`game/chapters/<capítulo>/<seção>.<n>.<hash>.json\`) têm o conteúdo no nome: versões
diferentes nunca se confundem. Só \`index.html\`, \`game/project.json\`, \`game/build.json\` e
\`game/retained.json\` têm nome FIXO. Quem estiver com o jogo ABERTO durante a troca continua com o
\`build.json\` velho na memória e pede os pedaços VELHOS pelo nome: o build mantém nesta pasta os
pedaços da última versão PUBLICADA pelo VNbobo (lista em \`game/retained.json\`), então eles continuam
no ar; sem esse registro (outro PC, 1ª publicação), o player relê a versão nova e segue no mesmo slide.
O GitHub Pages ainda deixa o navegador guardar cada arquivo por até 10 minutos (esse cabeçalho não pode
ser mudado). Se alguém estranhar algo logo depois de republicar, peça para **recarregar a página** (o
save continua valendo: os slides têm ID estável e o que foi apagado é redirecionado ao carregar).
`;
}

/**
 * Conteúdo do kit de publicação (sem o `PUBLICAR.md`, que é regerado sempre). F7: `hideFromSearch` (padrão LIGADO)
 * põe o `X-Robots-Tag` no `_headers` e no `vercel.json`.
 */
export function deployKitFiles(opts: DeployKitOptions = {}): Record<string, string> {
  return {
    '.nojekyll': '',
    '.github/workflows/deploy.yml': DEPLOY_YML,
    'vercel.json': vercelJson(opts),
    _headers: headersFile(opts),
  };
}

/**
 * Escreve o kit na pasta do site: só onde ainda não existe ou onde está um padrão de versão
 * anterior (`KIT_PREVIOUS_DEFAULTS`) — ou o padrão desta versão com o OUTRO "Esconder dos
 * buscadores" (ligar/desligar no `publish.json` troca o kit); o que o autor personalizou fica.
 * Devolve o que gravou.
 */
async function writeDeployKit(out: string, notes: string[], opts: DeployKitOptions = {}): Promise<string[]> {
  const written: string[] = [];
  const kept: string[] = [];
  const other = deployKitFiles({ hideFromSearch: opts.hideFromSearch === false });
  for (const [rel, content] of Object.entries(deployKitFiles(opts))) {
    const abs = join(out, rel);
    if (existsSync(abs)) {
      const current = readFileSync(abs);
      if (current.toString('utf8') === content) continue;
      const hash = md5(current);
      if (!KIT_PREVIOUS_DEFAULTS[rel]?.includes(hash) && md5(other[rel] ?? '') !== hash) {
        kept.push(rel);
        continue;
      }
    }
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, content);
    written.push(rel);
  }
  if (kept.length)
    notes.push(`kit de publicação: ${kept.join(', ')} diferente(s) do padrão — mantido(s) (personalizado pelo autor?)`);
  return written;
}

/** `https://<domínio>/` do arquivo `CNAME` (domínio próprio no GitHub Pages), se houver. */
function siteUrlFromCname(out: string): string | undefined {
  const file = join(out, 'CNAME');
  if (!existsSync(file)) return undefined;
  const host = readFileSync(file, 'utf8').trim().split(/\s+/)[0] ?? '';
  return /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ? `https://${host}/` : undefined;
}

// ---------------------------------------------------------------------------
// Varredura de privacidade e pesos
// ---------------------------------------------------------------------------

const TEXT_EXT = new Set([
  '.html',
  '.json',
  '.js',
  '.mjs',
  '.css',
  '.webmanifest',
  '.txt',
  '.md',
  '.yml',
  '.svg',
  '.xml',
  '',
]);

/**
 * Procura dados privados em TODO arquivo de texto do site (pula `.git` e mídia binária). F7 B1: `names` = os NOMES
 * dos arquivos originais (`originalFileNames`) — no texto e no NOME de qualquer arquivo publicado.
 */
function scanSitePrivacy(out: string, needles: readonly string[], names: readonly string[] = []): string[] {
  const hits: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const p = join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p, r);
      else {
        if (findOriginalName(e.name, names)) hits.push(`${r}: ${ORIGINAL_NAME_LEAK} (no nome do arquivo)`);
        if (!TEXT_EXT.has(extname(e.name).toLowerCase())) continue;
        const text = readFileSync(p, 'utf8');
        const why = findPrivateText(text, needles) ?? findOriginalName(text, names);
        if (why) hits.push(`${r}: ${why}`);
      }
    }
  };
  walk(out, '');
  return hits;
}

const ORIGINAL_NAME_LEAK = 'nome do arquivo original (.pptm/.pptx)';

/**
 * F7 B1: nomes (sem pasta) dos arquivos ORIGINAIS do projeto — `import.sources[].file` e as fontes do catálogo —, só
 * os de apresentação do PowerPoint (`.pptm`, `.pptx`, `.ppsm`, `.ppsx`) e com ≥ 8 caracteres: distintivos o bastante
 * para que achar um no site seja vazamento (o nome sem a extensão pode ser o próprio título do jogo e fica de fora).
 */
export function originalFileNames(project: Project, game: CatalogGame | undefined): string[] {
  const out = new Set<string>();
  const add = (file: string): void => {
    const name = file.split(/[\\/]/).pop() ?? '';
    if (name.length >= 8 && /\.pp[st][mx]$/i.test(name)) out.add(name);
  };
  for (const s of project.import?.sources ?? []) add(s.file);
  for (const s of game?.sources ?? []) add(s.file);
  return [...out].sort();
}

/** Algum nome de arquivo original no texto (também com `\u00XX`/URL-encoding do JSON e da web)? */
function findOriginalName(text: string, names: readonly string[]): string | null {
  for (const n of names) {
    const forms = new Set([n, JSON.stringify(n).slice(1, -1), encodeURIComponent(n), n.replaceAll(' ', '%20')]);
    for (const f of forms) if (text.includes(f)) return ORIGINAL_NAME_LEAK;
  }
  return null;
}

// ---------------------------------------------------------------------------
// F7 — cache de pedaços e retenção da versão PUBLICADA (F7_DESENHO §10)
// ---------------------------------------------------------------------------

/** Cópia do `build.json` PUBLICADO de um alvo (gravada pelo `@vnbobo/deploy` no "No ar ✓"). */
export interface PublishedCopy {
  /** Id do alvo (`gh`, `cf`…) — o nome do arquivo `<alvo>.build.json`. */
  target: string;
  /** Pedaços que ela cita (`BuildManifest.sections`, relativos a `game/`). */
  sections: string[];
}

const PUBLISHED_SUFFIX = '.build.json';

/** `<cacheDir>/sections/<projeto>` — os pedaços por conteúdo (o caminho do pedaço embaixo). */
export const sectionCacheDir = (cacheDir: string, projectId: string): string =>
  join(cacheDir, PUBLISH_CONFIG.sectionCacheDir, projectId);

/** `<cacheDir>/published/<projeto>/<alvo>.build.json` (= `publishedCopyRelPath` do `@vnbobo/deploy`). */
export const publishedCopyPath = (cacheDir: string, projectId: string, target: string): string =>
  join(cacheDir, PUBLISH_CONFIG.publishedCacheDir, projectId, `${target}${PUBLISHED_SUFFIX}`);

/**
 * Cópias publicadas do projeto neste PC: só a do `target` (quando pedido) ou todas. Ilegível, de outro projeto ou
 * sem o formato do VNbobo = ignorada (com nota). Nomes que não servem de pasta (`CACHE_NAME_RE`) nem são procurados.
 */
export function readPublishedCopies(
  cacheDir: string,
  projectId: string,
  target?: string,
  notes: string[] = [],
): PublishedCopy[] {
  if (!CACHE_NAME_RE.test(projectId)) return [];
  if (target !== undefined && !CACHE_NAME_RE.test(target)) return [];
  const dir = join(cacheDir, PUBLISH_CONFIG.publishedCacheDir, projectId);
  if (!existsSync(dir)) return [];
  const names =
    target !== undefined
      ? [`${target}${PUBLISHED_SUFFIX}`]
      : readdirSync(dir)
          .filter((n) => n.endsWith(PUBLISHED_SUFFIX))
          .sort();
  const out: PublishedCopy[] = [];
  for (const name of names) {
    const t = name.slice(0, -PUBLISHED_SUFFIX.length);
    const file = join(dir, name);
    if (!CACHE_NAME_RE.test(t) || !existsSync(file)) continue;
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      notes.push(`cópia da versão publicada (alvo ${t}) ilegível — sem retenção dela`);
      continue;
    }
    if (!isRecord(json) || json['format'] !== 'novelo-build/1' || !isRecord(json['sections'])) {
      notes.push(`cópia da versão publicada (alvo ${t}) não é um build.json do VNbobo — sem retenção dela`);
      continue;
    }
    if (json['projectId'] !== undefined && json['projectId'] !== projectId) {
      notes.push(`cópia da versão publicada (alvo ${t}) é de outro projeto — sem retenção dela`);
      continue;
    }
    const sections: string[] = [];
    for (const list of Object.values(json['sections']))
      if (Array.isArray(list)) for (const f of list) if (typeof f === 'string') sections.push(f);
    out.push({ target: t, sections });
  }
  return out;
}

/**
 * Guarda os pedaços gerados no cache por conteúdo (`<cacheDir>/sections/<projeto>/<caminho>`): só os que ainda não
 * estão lá (mesmo nome = mesmo conteúdo). Gravação atômica (temporário + `rename`). Devolve quantos gravou.
 */
async function storeChunksInCache(dir: string, chunks: readonly Chunk[]): Promise<number> {
  let stored = 0;
  for (const c of chunks) {
    const abs = join(dir, ...c.file.split('/'));
    if (existsSync(abs)) continue;
    await mkdir(dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.tmp`;
    await writeFile(tmp, c.text);
    try {
      await rename(tmp, abs);
    } catch (e) {
      await rm(tmp, { force: true });
      if (!existsSync(abs)) throw e; // outro build gravou o mesmo pedaço ao mesmo tempo: fica o dele
    }
    stored++;
  }
  return stored;
}

/**
 * W18 (avancado-01): o pedaço da versão publicada leva ANOTAÇÕES de slide (`notes` — de um build de antes do conserto)?
 * Então ele não é retido: retê-lo deixaria as anotações do autor no site por mais uma versão. Quem estiver jogando a
 * versão anterior relê a nova (a recuperação do player, como com um pedaço que falta no cache).
 */
export function chunkHasSlideNotes(bytes: Uint8Array | string): boolean {
  if (PUBLISH_CONFIG.slideNotes) return false;
  try {
    const doc: unknown = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes));
    const slides = isRecord(doc) ? doc['slides'] : undefined;
    return Array.isArray(slides) && slides.some((s) => isRecord(s) && s['notes'] !== undefined);
  } catch {
    return false; // pedaço ilegível: o hash do nome já o conferiu; quem lê é o player
  }
}

/**
 * Copia para `gameDir` os pedaços que as versões publicadas citam e a nova não tem, tirados do cache — cada um
 * conferido pelo hash do nome (arquivo estragado ou ausente = não retido, contado em `missing`). Pedaço sem hash no
 * nome (de um build anterior à F7) nunca está no cache: `missing`. W18: pedaço com anotações de slide
 * (`chunkHasSlideNotes`) não é retido — contado em `withNotes`.
 */
async function retainPublishedChunks(
  gameDir: string,
  cache: string,
  copies: readonly PublishedCopy[],
  current: ReadonlySet<string>,
): Promise<{ files: string[]; missing: number; withNotes: number }> {
  const wanted = new Set<string>();
  for (const c of copies) for (const f of c.sections) if (!current.has(f)) wanted.add(f);
  const files: string[] = [];
  let missing = 0;
  let withNotes = 0;
  for (const f of [...wanted].sort()) {
    let rel: string;
    try {
      rel = safeRel(f, 'pedaço da versão publicada');
    } catch {
      missing++;
      continue;
    }
    const m = HASHED_CHUNK_RE.exec(rel);
    const src = join(cache, ...rel.split('/'));
    if (!m || !existsSync(src)) {
      missing++;
      continue;
    }
    const bytes = await readFile(src);
    if (chunkHash(bytes) !== m[1]) {
      missing++;
      continue;
    }
    if (chunkHasSlideNotes(bytes)) {
      withNotes++;
      continue;
    }
    const dest = join(gameDir, ...rel.split('/'));
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    files.push(rel);
  }
  return { files, missing, withNotes };
}

/**
 * Poda do cache de pedaços: sai o que nem `keep` (o build atual + TODAS as cópias publicadas) cita e tem mais de
 * `PUBLISH_CONFIG.sectionCacheGraceMs`; pastas vazias saem junto. Nunca lança (a poda não impede publicar).
 */
function pruneSectionCache(dir: string, keep: ReadonlySet<string>, now: number): number {
  let removed = 0;
  const walk = (abs: string, rel: string): boolean => {
    let empty = true;
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const p = join(abs, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      try {
        if (e.isDirectory()) {
          if (walk(p, r)) rmdirSync(p);
          else empty = false;
          continue;
        }
        if (keep.has(r) || now - statSync(p).mtimeMs < PUBLISH_CONFIG.sectionCacheGraceMs) {
          empty = false;
          continue;
        }
        unlinkSync(p);
        removed++;
      } catch {
        empty = false; // outro build usando: fica para a próxima
      }
    }
    return empty;
  };
  try {
    if (existsSync(dir)) walk(dir, '');
  } catch {
    // sem permissão para listar: só não poda
  }
  return removed;
}

/**
 * `contentVersion` do `game/project.json` do site que está em `out` (a versão no ar, para quem publica da mesma
 * pasta); `null` = sem site ou ilegível (sem piso). Ausente no arquivo = 0.
 */
export function publishedContentVersion(out: string): number | null {
  try {
    const p = JSON.parse(readFileSync(join(out, 'game', 'project.json'), 'utf8')) as { contentVersion?: unknown };
    return typeof p.contentVersion === 'number' && Number.isInteger(p.contentVersion) && p.contentVersion >= 0
      ? p.contentVersion
      : 0;
  } catch {
    return null;
  }
}

/**
 * F7 (`danglingRefs: 'warning'`): o projeto lido SEM as referências penduradas (`neutralizeDanglingRefs`) e a
 * integridade refeita sobre ele — o que a neutralização não resolve (slide-base inexistente, ID repetido…) continua
 * recusando o build.
 */
function withoutDanglingRefs(loaded: LoadedProject): { loaded: LoadedProject; neutralized: NeutralizedRef[] } {
  const clean = neutralizeDanglingRefs(loaded.project, loaded.sections);
  if (!clean.items.length) return { loaded, neutralized: [] };
  const integrity = checkProjectIntegrity(clean.project, clean.sections);
  return {
    loaded: {
      ...loaded,
      project: clean.project,
      sections: clean.sections,
      integrityErrors: integrity.filter((i) => i.severity === 'error'),
      integrityWarnings: integrity.filter((i) => i.severity === 'warning'),
    },
    neutralized: clean.items,
  };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** Build completo (testável; `run` é a casca da linha de comando). */
export async function buildSite(id: string, opts: BuildOptions = {}): Promise<BuildResult> {
  const paths = opts.paths ?? vnboboPaths();
  const log = opts.log ?? ((): void => {});
  const now = opts.now ?? ((): Date => new Date());
  const notes: string[] = [];
  const t0 = performance.now();
  const dir = projectDir(id, paths);
  // F8.01: com que engine este site foi feito (nenhum caminho: versão, commit, árvore suja)
  const engine = opts.engine ?? engineStamp({ root: paths.root });

  // 1. projeto + o que impede publicar (parcial, rascunhos, patches)
  let loaded = loadProjectDir(dir);
  // F7: referência pendurada como AVISO (o Publicar do editor) — sai da versão publicada; o projeto não muda
  let neutralized: NeutralizedRef[] = [];
  if (opts.danglingRefs === 'warning') ({ loaded, neutralized } = withoutDanglingRefs(loaded));
  if (neutralized.length) {
    notes.push(
      `${fmtInt(neutralized.length)} link(s) quebrado(s) fora da versão publicada (o projeto não muda): ` +
        neutralized.slice(0, CLI_CONFIG.issueSamples).map(describeNeutralized).join('; ') +
        (neutralized.length > CLI_CONFIG.issueSamples ? '; …' : ''),
    );
  }
  const { project, sections } = loaded;
  // F7: `publish.json` (leitor mínimo, dado não confiável): endereço lembrado e "Esconder dos buscadores"
  const publishSettings = readPublishSettings(dir, opts.publishTarget);
  notes.push(...publishSettings.notes);
  const hideFromSearch = opts.hideFromSearch ?? publishSettings.hideFromSearch;
  const cacheDir = opts.cacheDir ?? join(paths.cache, 'assets');
  if (loaded.integrityErrors.length)
    throw new CliError(
      'Build recusado: o projeto tem erros de integridade (referência pendente, ID repetido…; nada foi publicado)',
      loaded.integrityErrors.map(formatIntegrityIssue),
    );
  const publish = checkPublishable(dir, id, project, paths);
  const allowed = new Set(opts.allow ?? parseBuildAllow(brandEnv('BUILD_ALLOW'), brandEnvName('BUILD_ALLOW')));
  // projeto parcial liberado: patches com alvo fora da faixa importada são esperados
  if (allowed.has('partial') && publish.blockers.some((b) => b.kind === 'partial')) allowed.add('patches');
  const refused = publish.blockers.filter((b) => !allowed.has(b.kind));
  if (refused.length) throw new PublishRefusedError(refused);
  for (const b of publish.blockers) notes.push(`PUBLICADO MESMO ASSIM (allow ${b.kind}): ${b.message}`);
  const tLoad = performance.now();
  log(
    `Projeto ${id}: ${fmtInt(sections.reduce((n, s) => n + s.slides.length, 0))} slides, ${fmtInt(Object.keys(project.assets).length)} assets (${fmtMs(tLoad - t0)})`,
  );
  // F5: o RESOLVIDO de cada slide (assets e capa); os pedaços publicados continuam CRUS
  const resolved = resolveProject(project, sections);
  const tResolve = performance.now();
  if (hasVnLayer(resolved.stats)) log(`${vnStatsLine(resolved.stats)} — resolvidos em ${fmtMs(resolved.ms)}`);

  // 2. verificador
  const verify = verifyLoaded(loaded, { now });
  const tVerify = performance.now();
  if (verify.blocking) throw new BuildBlockedError(verify);
  log(`Verificador: sem erros (${fmtMs(verify.ms)})`);

  // 3. saída: tudo é montado numa pasta temporária irmã; a saída só muda na troca do fim
  let game: CatalogGame | undefined;
  try {
    game = loadCatalog(paths.catalog)[publish.game];
  } catch {
    game = undefined; // sem catálogo (testes, projeto criado no editor)
  }
  const needles = catalogNeedles(game);
  const defaultOut = distDir(id, paths);
  const outDir = resolve(opts.out ?? defaultOut);
  assertSafeOutDir(outDir, paths, dir, needles);
  const staging = await prepareStaging(outDir);
  try {
    const built = await buildInto(staging.dir, outDir);
    return built;
  } catch (e) {
    if (!(e instanceof SwapError)) await rm(staging.dir, { recursive: true, force: true }).catch(() => undefined);
    throw e;
  }

  async function buildInto(stage: string, out: string): Promise<BuildResult> {
    const gameDir = join(stage, 'game');
    if (staging.linked)
      log(`  saída: site montado à parte (${fmtInt(staging.linked)} arquivos de mídia/fontes reaproveitados por link)`);

    // 4. assets (UMA chamada, todas as seções RESOLVIDAS: o plano de imagens também resolve sozinho, mas a
    // mídia e as imagens não publicáveis do `@vnbobo/assets` percorrem os slides que recebem — assim os
    // sons/vídeos dos objetos do layout e os retratos das vagas também contam)
    const assets = await buildAssets(project, resolved.sections, {
      projectDir: dir,
      gameDir,
      cacheDir,
      log: (m) => log(`  ${m}`),
    });
    // W8 (trilha ÁUDIO): áudio publicado sem conversão (sem ffmpeg — ex. pacote portátil) ou com conversão que
    // falhou também vai para as notas do build, que o Publicar do editor mostra (o terminal já lista `report.notes`)
    notes.push(...(assets.report.audio?.notices ?? []));
    // W19 (PPTX-03/12): o que cita um arquivo que não foi para o site (WMF/EMF, WMV, MIDI…) sai da versão publicada —
    // antes o player pedia `game/media/<id>` (404): ícone de imagem quebrada, vídeo parado que nunca tocava
    const unpublished = withoutUnpublishedAssets(project, sections, unpublishedAssetIds(assets));
    if (unpublished.items.length) {
      const shown = unpublished.items.slice(0, CLI_CONFIG.issueSamples).map(describeUnpublished);
      const more = unpublished.items.length - shown.length;
      notes.push(
        `${fmtInt(unpublished.items.length)} referência(s) a arquivo(s) que o navegador não mostra/toca fora da versão ` +
          `publicada (o projeto não muda; troque o arquivo no editor — Jogo › Verificar Jogo mostra onde): ` +
          `${shown.join('; ')}${more > 0 ? `; … e mais ${fmtInt(more)}` : ''}`,
      );
    }
    const pubProject = unpublished.project;
    const pubSections = unpublished.sections;
    const tAssets = performance.now();

    // 5. player
    const player = await resolvePlayerDist(paths, log, opts.playerDist);
    if (player.note) notes.push(player.note);
    const copied = await copyPlayer(player.dir, stage);
    if (copied.mapsSkipped)
      notes.push(
        `${copied.mapsSkipped} mapa(s) de fonte (*.map) do player não publicado(s) (podem conter caminhos locais)`,
      );
    const tPlayer = performance.now();
    log(
      `Player: ${player.source === 'packages' ? 'packages/player/dist' : displayPath(player.dir, paths.root)} (${player.source}), ${fmtInt(copied.files)} arquivos, ${fmtMB(copied.bytes)}`,
    );

    // 6. game/: projeto, pedaços, tabelas, scripts
    let jsonBytes = 0;
    let jsonGzip = 0;
    const writeText = async (rel: string, text: string): Promise<{ bytes: number; gzip: number }> => {
      const abs = join(gameDir, rel);
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, text);
      const bytes = Buffer.byteLength(text);
      const gzip = gzipSync(text).length;
      jsonBytes += bytes;
      jsonGzip += gzip;
      return { bytes, gzip };
    };
    const writeJson = (
      rel: string,
      doc: unknown,
      replacer?: (this: unknown, k: string, v: unknown) => unknown,
    ): Promise<{ bytes: number; gzip: number }> =>
      writeText(rel, replacer ? JSON.stringify(doc, replacer) : JSON.stringify(doc));
    const published = publishedProject(pubProject);
    // F7 B1 (para o Publicar do editor sem a pasta-sombra): a versão do conteúdo do site NUNCA volta (FORMATO §10.4 —
    // os `saveFixups` são por versão). Projeto com `contentVersion` menor que a do site que está na pasta de saída
    // sai com a do site (o editor já sobe antes; isto é a rede, como era a reescrita na sombra)
    const siteVersion = publishedContentVersion(out);
    if (siteVersion !== null && (published.contentVersion ?? 0) < siteVersion) {
      notes.push(
        `versão do conteúdo mantida em ${siteVersion}, a do site publicado nesta pasta (o projeto tinha ${published.contentVersion ?? 0})`,
      );
      published.contentVersion = siteVersion;
    }
    // W15 (G4): o `build.json` leva o sha256 dos BYTES deste arquivo (`BuildManifest.projectSha256`) — o player confere
    // o par `project.json` + `build.json` (cache da hospedagem no meio de uma republicação)
    const projectText = JSON.stringify(published);
    const projectSha256 = createHash('sha256').update(projectText).digest('hex');
    const projectFile = await writeText('project.json', projectText);
    const { chunks, sections: sectionMap } = chunkSections(pubProject, pubSections, CLI_CONFIG.chunkSlides);
    let largestChunk = { file: '', bytes: 0, gzip: 0 };
    const chunkSize = new Map<string, { bytes: number; gzip: number }>();
    for (const c of chunks) {
      const s = await writeText(c.file, c.text);
      chunkSize.set(c.file, s);
      if (s.bytes > largestChunk.bytes) largestChunk = { file: c.file, ...s };
    }
    // 6b. F7: pedaços no cache por conteúdo + RETENÇÃO dos da versão PUBLICADA (F7_DESENHO §10)
    const retained = await retainChunks(gameDir, chunks);
    await writeJson(PUBLISH_CONFIG.retainedFile, { files: retained.files });
    const tables: Record<string, string> = {};
    for (const t of project.tables) {
      const rel = safeRel(t.file, `tabela ${t.id}`);
      const src = join(dir, rel);
      if (!existsSync(src)) throw new CliError(`Tabela ${t.id}: ${t.file} não existe na pasta do projeto`);
      await writeJson(rel, JSON.parse(readFileSync(src, 'utf8')));
      tables[t.id] = rel;
    }
    const scripts = await bundleScripts(project, dir, gameDir, notes, opts.scriptBundler);
    const tData = performance.now();

    // 7. index.html, manifesto, service worker, instruções
    const covered = await buildCover(project, resolved.sections, assets.images, gameDir);
    const cover = covered.cover;
    // F8.06 (F8_DESENHO §5.3): a variante pequena das imagens que podem ser miniatura de save (fundos e telas cheias),
    // da imagem já publicada — `BuildManifest.thumbs`. O Publicar do editor passa por aqui (o mesmo `buildSite`)
    const thumbBuild = await buildThumbs({
      candidates: thumbCandidates(pubProject, resolved.sections),
      images: assets.images,
      gameDir,
      cacheDir,
    });
    if (thumbBuild.made + thumbBuild.cached)
      log(
        `  miniaturas de save: ${fmtInt(thumbBuild.made + thumbBuild.cached)} (${fmtInt(thumbBuild.cached)} do cache), ${Math.round(thumbBuild.ms)} ms`,
      );
    if (thumbBuild.failed.length)
      notes.push(
        `${fmtInt(thumbBuild.failed.length)} miniatura(s) de save não gerada(s) (o slot fica sem miniatura): ` +
          thumbBuild.failed.slice(0, CLI_CONFIG.issueSamples).join('; '),
      );
    if (cover)
      log(
        `Capa (prévia de link): game/${cover.file}, ${cover.w}×${cover.h}, ${fmtMB(cover.bytes)} — imagem do slide ${cover.slide}`,
      );
    else
      notes.push(
        `sem capa para a prévia de link: nenhuma imagem com conteúdo (≥ ${CLI_CONFIG.cover.minWidth}×${CLI_CONFIG.cover.minHeight}, horizontal, não lisa) ` +
          `nos ${covered.slides} primeiros slides (${covered.examined} examinada(s)) — Open Graph sem og:image`,
      );
    // endereço público: opção > VNBOBO_SITE_URL > o LEMBRADO no publish.json (F7) > o CNAME da saída
    const envUrl = brandEnv('SITE_URL') || undefined;
    const cnameUrl = siteUrlFromCname(out);
    const [siteUrl, siteUrlFrom]: [string | undefined, SiteUrlSource | undefined] = opts.siteUrl
      ? [opts.siteUrl, 'option']
      : envUrl
        ? [envUrl, 'env']
        : publishSettings.siteUrl
          ? [publishSettings.siteUrl, 'publish.json']
          : cnameUrl
            ? [cnameUrl, 'cname']
            : [undefined, undefined];
    if (cover && !siteUrl)
      notes.push(
        'Open Graph com og:image RELATIVA: WhatsApp/Discord/Facebook não mostram a imagem da prévia de link. ' +
          'Gere com --site-url https://<usuário>.github.io/<repositório>/ (ou VNBOBO_SITE_URL, ou o endereço lembrado no ' +
          'publish.json do projeto — o Publicar do editor grava; ver PUBLICAR.md)',
      );
    const indexPath = join(stage, 'index.html');
    // F6 (L04-A): CSP do site (`script-src 'self'`, sem `unsafe-eval` — `../csp.ts`) e a conferência de que o
    // `index.html` continua sem script embutido (a CSP o quebraria): recusa ANTES de tocar na saída
    const indexHtml = withPlayerCsp(
      injectHead(
        await readFile(indexPath, 'utf8'),
        project,
        headTags(project, cover, siteUrl, { hideFromSearch }),
        notes,
      ),
    );
    const cspIssues = indexHtmlCspProblems(indexHtml);
    if (cspIssues.length)
      throw new CliError(
        "Build recusado: o index.html do player não combina com a CSP do site (script-src 'self'; nada foi publicado)",
        cspIssues,
      );
    await writeFile(indexPath, indexHtml);
    const swRevisions: Record<string, string> = { 'index.html': md5(indexHtml) };
    const manifestPath = join(stage, 'manifest.webmanifest');
    if (existsSync(manifestPath)) {
      const wm = rewriteWebManifest(await readFile(manifestPath, 'utf8'), project);
      await writeFile(manifestPath, wm);
      swRevisions['manifest.webmanifest'] = md5(wm);
    } else notes.push('player sem manifest.webmanifest (PWA sem nome do jogo)');
    const swPath = join(stage, 'sw.js');
    if (existsSync(swPath)) {
      const sw = updateSwRevisions(await readFile(swPath, 'utf8'), swRevisions);
      await writeFile(swPath, sw.text);
      if (!sw.updated)
        notes.push('sw.js sem entradas de precache reconhecidas para index.html/manifest (revisão não atualizada)');
    }
    // As instruções são sempre regeneradas (são do build, não do autor).
    await writeFile(
      join(stage, 'PUBLICAR.md'),
      publishGuide(project, opts.projectArg ?? id, siteUrl, {
        ...(siteUrlFrom ? { siteUrlFrom } : {}),
        hideFromSearch,
      }),
    );

    // 8. privacidade de tudo o que é texto publicado (o kit é constante + título: conferido em memória);
    // F7 B1: também os NOMES dos arquivos originais (sem a pasta)
    const originalNames = originalFileNames(project, game);
    const leaks = scanSitePrivacy(stage, needles, originalNames);
    for (const [rel, text] of Object.entries(deployKitFiles({ hideFromSearch }))) {
      const why = findPrivateText(text, needles) ?? findOriginalName(text, originalNames);
      if (why) leaks.push(`${rel}: ${why}`);
    }

    // 9. manifesto do build (por último) — `totalBytes` = `game/` inteiro, contando o próprio build.json
    const before = dirSize(gameDir).bytes;
    const manifest: BuildManifest = {
      format: 'novelo-build/1',
      projectId: project.id,
      builtAt: now().toISOString(),
      engineVersion: ENGINE_VERSION,
      images: assets.images,
      media: assets.media,
      fontsCss: assets.fontsCss,
      sections: sectionMap,
      chunkSlides: CLI_CONFIG.chunkSlides,
      tables,
      ...(Object.keys(scripts.scripts).length ? { scripts: scripts.scripts } : {}),
      totalBytes: before,
      // F8.06: as miniaturas de save (só quando há alguma)
      ...(Object.keys(thumbBuild.thumbs).length ? { thumbs: thumbBuild.thumbs } : {}),
      // F8.01: com que engine (versão, commit, árvore suja; nenhum caminho) — ANTES do `projectSha256`, que continua
      // o último campo (W15: os de antes na mesma ordem)
      engine,
      projectSha256,
    };
    let manifestText = JSON.stringify(manifest);
    for (let i = 0; i < 3; i++) {
      const total = before + Buffer.byteLength(manifestText);
      if (manifest.totalBytes === total) break;
      manifest.totalBytes = total;
      manifestText = JSON.stringify(manifest);
    }
    const mv = validateBuildManifest(manifest);
    if (!mv.ok)
      throw new CliError(
        'BuildManifest inválido (bug do build)',
        mv.errors.map((e) => `${e.path}: ${e.message}`),
      );
    const manifestLeak = findPrivateText(manifestText, needles) ?? findOriginalName(manifestText, originalNames);
    if (manifestLeak) leaks.push(`game/build.json: ${manifestLeak}`);
    if (leaks.length)
      throw new CliError(
        `Build recusado: dados privados no site gerado (nada foi publicado; ${displayPath(out, paths.root)} ficou como estava)`,
        leaks,
      );
    await writeFile(join(gameDir, 'build.json'), manifestText);
    jsonBytes += Buffer.byteLength(manifestText);
    jsonGzip += gzipSync(manifestText).length;

    // troca: a saída recebe o site novo; o kit vai direto nela (só o que falta ou é padrão antigo)
    await swapIntoOutDir(stage, out, paths.root);
    const kit = await writeDeployKit(out, notes, { hideFromSearch });

    // pesos (do site já no lugar)
    const site = dirSize(out);
    const bootFiles = ['index.html'];
    for (const m of indexHtml.matchAll(/<(?:script[^>]*\bsrc|link[^>]*\brel="stylesheet"[^>]*\bhref)="\.?\/?([^"]+)"/g))
      if (m[1]) bootFiles.push(m[1]);
    let boot = 0;
    let bootGzip = 0;
    for (const f of bootFiles) {
      const abs = join(out, f);
      if (!existsSync(abs)) continue;
      const buf = readFileSync(abs);
      boot += buf.length;
      bootGzip += gzipSync(buf).length;
    }
    const fontsCssAbs = join(out, 'game', assets.fontsCss);
    const fontsCssBuf = existsSync(fontsCssAbs) ? readFileSync(fontsCssAbs) : Buffer.alloc(0);
    const startSection = project.chapters
      .flatMap((c) => c.sections.map((s) => ({ c, s })))
      .find((x) => x.s.slides.includes(project.start));
    const startFile = startSection
      ? sectionMap[`${startSection.c.id}/${startSection.s.id}`]?.[
          Math.floor(startSection.s.slides.indexOf(project.start) / CLI_CONFIG.chunkSlides)
        ]
      : undefined;
    const startChunk = startFile ? chunkSize.get(startFile) : undefined;
    boot += projectFile.bytes + Buffer.byteLength(manifestText) + fontsCssBuf.length + (startChunk?.bytes ?? 0);
    bootGzip +=
      projectFile.gzip + gzipSync(manifestText).length + gzipSync(fontsCssBuf).length + (startChunk?.gzip ?? 0);

    const weights: BuildWeights = {
      player: copied.bytes,
      json: jsonBytes,
      jsonGzip,
      scripts: scripts.bytes,
      images: assets.report.imageBytes,
      media: assets.report.mediaBytes,
      fonts: assets.report.fontBytes,
      game: manifest.totalBytes,
      site: site.bytes,
      files: site.files,
      largestChunk,
      boot,
      bootGzip,
    };
    const tEnd = performance.now();

    // relatório do projeto: peso publicado + fluxo — só para o site PADRÃO (`local/dist/<id>`)
    let reportUpdated = false;
    if (resolve(out) === resolve(defaultOut)) {
      try {
        const report = readImportReport(dir);
        report.weight.builtBytes = site.bytes;
        report.flow = verify.report.summary;
        await writeReportFiles(dir, report, {
          verify: verify.report,
          integrityWarnings: loaded.integrityWarnings,
          ...(publish.blockers.length ? { publishBlockers: publish.blockers } : {}),
          build: { manifest, siteBytes: site.bytes, siteFiles: site.files, dir: displayPath(out, paths.root) },
          vn: resolved.stats,
        });
        reportUpdated = true;
      } catch (e) {
        if (!(e instanceof CliError)) throw e;
        notes.push(`relatório do projeto não atualizado (${e.message})`);
      }
    } else
      notes.push(
        `relatório do projeto NÃO atualizado: a saída não é a padrão (${displayPath(defaultOut, paths.root)})`,
      );
    if (kit.length) log(`Kit de publicação: ${kit.join(', ')} + PUBLICAR.md`);

    return {
      id,
      outDir: out,
      manifest,
      verify,
      assets: assets.report,
      player,
      chunks: chunks.length,
      timings: {
        load: tLoad - t0,
        resolve: tResolve - tLoad,
        verify: tVerify - tResolve,
        assets: tAssets - tVerify,
        player: tPlayer - tAssets,
        data: tData - tPlayer,
        total: tEnd - t0,
      },
      weights,
      vn: resolved.stats,
      publish,
      ...(siteUrl ? { siteUrl } : {}),
      ...(siteUrlFrom ? { siteUrlFrom } : {}),
      hideFromSearch,
      publishSettings,
      cacheDir,
      retained: {
        files: retained.files,
        targets: retained.targets,
        missing: retained.missing,
        ...(retained.withNotes ? { withNotes: retained.withNotes } : {}),
      },
      neutralized,
      cover: covered,
      reportUpdated,
      engine,
      notes,
    };
  }

  /**
   * F7 (F7_DESENHO §10): guarda os pedaços novos no cache por conteúdo, copia para `gameDir` os da versão PUBLICADA
   * (do `publishTarget`, ou de todos os alvos) que a nova não tem, e poda o cache. Sem cache utilizável (projeto com
   * id que não serve de pasta, disco sem permissão) = sem retenção, com nota — nunca derruba o build.
   */
  async function retainChunks(
    gameDir: string,
    chunks: readonly Chunk[],
  ): Promise<{ files: string[]; targets: string[]; missing: number; withNotes: number }> {
    const none = { files: [], targets: [], missing: 0, withNotes: 0 };
    if (!CACHE_NAME_RE.test(project.id)) {
      notes.push('id do projeto não serve de nome de pasta: sem cache de pedaços nem retenção da versão publicada');
      return none;
    }
    const cache = sectionCacheDir(cacheDir, project.id);
    try {
      await storeChunksInCache(cache, chunks);
    } catch (e) {
      notes.push(
        `cache de pedaços não gravado (${(e as Error).message}): a próxima reconstrução não retém esta versão`,
      );
    }
    const target = opts.publishTarget;
    if (target !== undefined && !CACHE_NAME_RE.test(target)) {
      notes.push('alvo de publicação com nome inválido: sem retenção da versão publicada');
      return none;
    }
    const all = readPublishedCopies(cacheDir, project.id, undefined, notes);
    const copies = target !== undefined ? all.filter((c) => c.target === target) : all;
    const current = new Set(chunks.map((c) => c.file));
    const kept = await retainPublishedChunks(gameDir, cache, copies, current);
    const keep = new Set([...current, ...all.flatMap((c) => c.sections)]);
    pruneSectionCache(cache, keep, Date.now()); // relógio REAL: compara com a data dos arquivos
    if (kept.files.length)
      log(
        `  versão publicada (${copies.map((c) => c.target).join(', ')}): ${fmtInt(kept.files.length)} pedaço(s) mantido(s) no site (game/${PUBLISH_CONFIG.retainedFile})`,
      );
    if (kept.missing)
      notes.push(
        `${fmtInt(kept.missing)} pedaço(s) da versão publicada não estão no cache deste PC: quem estiver jogando a versão anterior relê a nova (recuperação do player)`,
      );
    if (kept.withNotes)
      notes.push(
        `${fmtInt(kept.withNotes)} pedaço(s) da versão publicada tinham anotações de slide: não ficam no site (as anotações são só do autor; quem estiver jogando a versão anterior relê a nova)`,
      );
    return { ...kept, targets: copies.map((c) => c.target) };
  }
}

/** Uso curto do `build` (erros de uso). */
const BUILD_USAGE =
  'vnbobo build <projeto> | --dir <pasta-do-projeto> [--out <pasta>] [--cache <pasta>] [--site-url <url>] [--allow partial,drafts,patches]';

export const run: CommandRun = async (positionals, values, io) => {
  let allow: BuildAllowance[];
  try {
    allow =
      typeof values['allow'] === 'string'
        ? parseBuildAllow(values['allow'], '--allow')
        : parseBuildAllow(brandEnv('BUILD_ALLOW'), brandEnvName('BUILD_ALLOW'));
  } catch (e) {
    if (e instanceof UsageError) {
      io.err(e.message);
      return 2;
    }
    throw e;
  }
  // F8.01: `<projeto>` (local/projects) ou `--dir`/VNBOBO_PROJECT_DIR; `--out` e `--cache` nos dois modos (depois
  // das opções: uso errado vence a pasta errada)
  const loc = locateForCommand(positionals, values, io, BUILD_USAGE);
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
  return buildCommand(loc.id, io, {
    paths: loc.paths,
    allow,
    ...(loc.out ? { out: loc.out } : {}),
    ...(loc.commandArg !== loc.id ? { projectArg: loc.commandArg } : {}),
    ...(typeof values['site-url'] === 'string' && values['site-url'] ? { siteUrl: values['site-url'] } : {}),
    // F7: `--target <id>` do publish.json (opção registrada no despachante — pedido ao arquiteto)
    ...(typeof values['target'] === 'string' && values['target'] ? { publishTarget: values['target'] } : {}),
  });
};

/**
 * Mostra no terminal um erro do `buildSite` que o usuário resolve (verificador, publicação recusada, `CliError`) e
 * devolve `true`; outro erro = `false` (quem chama relança). Usado pelo `build`, `export` e `deploy` (F7 B1).
 */
export function printBuildError(io: CliIO, e: unknown): boolean {
  if (e instanceof BuildBlockedError) {
    io.err(`Erro: ${e.message}`);
    for (const l of verifyTextLines(e.verify.report, { compact: true })) io.err(`  ${l}`);
    return true;
  }
  if (e instanceof PublishRefusedError) {
    io.err('Erro: build recusado (nada foi publicado; a pasta de saída não foi tocada):');
    for (const l of publishBlockerLines(e.blockers, 12)) io.err(`  ${l}`);
    return true;
  }
  if (e instanceof CliError) {
    printCliError(io, e);
    return true;
  }
  return false;
}

/** Corpo do comando com a saída no terminal (testável). */
export async function buildCommand(id: string, io: CliIO, opts: BuildOptions = {}): Promise<number> {
  const paths = opts.paths ?? vnboboPaths();
  let r: BuildResult;
  try {
    r = await buildSite(id, { ...opts, paths, log: (m) => io.out(m) });
  } catch (e) {
    if (printBuildError(io, e)) return 1;
    throw e;
  }
  const w = r.weights;
  const a = r.assets;
  const t = r.timings;
  io.out(`Site gerado: ${displayPath(r.outDir, paths.root)} (${fmtMs(t.total)})`);
  io.out(
    `  tempos: projeto ${fmtMs(t.load)} · verificador ${fmtMs(t.verify)} · assets ${fmtMs(t.assets)} ` +
      `(${fmtInt(a.variants)} variantes: ${fmtInt(a.fromCache)} do cache, ${fmtInt(a.converted)} convertidas) · player ${fmtMs(t.player)} · dados ${fmtMs(t.data)}`,
  );
  io.out(
    `  peso: site ${fmtMB(w.site)} em ${fmtInt(w.files)} arquivos = player ${fmtMB(w.player)} + imagens ${fmtMB(w.images)} + mídia ${fmtMB(w.media)} + ` +
      `fontes ${fmtMB(w.fonts)} + JSON ${fmtMB(w.json)} (gzip ${fmtMB(w.jsonGzip)})${w.scripts ? ` + scripts ${fmtMB(w.scripts)}` : ''}`,
  );
  io.out(
    `  seções: ${fmtInt(r.chunks)} pedaços de até ${fmtInt(r.manifest.chunkSlides)} slides; maior ${w.largestChunk.file} ${fmtMB(w.largestChunk.bytes)} (gzip ${fmtMB(w.largestChunk.gzip)})`,
  );
  io.out(
    `  primeira carga (HTML+JS+CSS+project.json+build.json+fonts.css+pedaço inicial): ${fmtMB(w.boot)} (gzip ${fmtMB(w.bootGzip)})`,
  );
  if (a.skipped.length) {
    io.out(`  assets fora do site: ${fmtInt(a.skipped.length)}`);
    for (const s of a.skipped.slice(0, CLI_CONFIG.issueSamples)) io.out(`    ${s.key ?? s.asset}: ${s.reason}`);
    if (a.skipped.length > CLI_CONFIG.issueSamples)
      io.out(`    … e mais ${fmtInt(a.skipped.length - CLI_CONFIG.issueSamples)}`);
  }
  if (r.siteUrl)
    io.out(
      `  endereço público (Open Graph): ${r.siteUrl}${r.siteUrlFrom === 'publish.json' ? ' (lembrado no publish.json)' : ''}`,
    );
  io.out(
    r.hideFromSearch
      ? '  buscadores: escondido (meta robots noindex + X-Robots-Tag; "hideFromSearch": false no publish.json mostra)'
      : '  buscadores: VISÍVEL ("hideFromSearch": false no publish.json)',
  );
  if (r.retained.files.length)
    io.out(
      `  versão publicada (${r.retained.targets.join(', ')}): ${fmtInt(r.retained.files.length)} pedaço(s) mantido(s) (game/${PUBLISH_CONFIG.retainedFile})`,
    );
  io.out(`  engine: ${describeEngineStamp(r.engine)} (em game/build.json)`);
  for (const n of new Set([...a.notes, ...r.notes])) io.out(`  nota: ${n}`);
  io.out(`Publicar: ver ${displayPath(join(r.outDir, 'PUBLICAR.md'), paths.root)} (GitHub Pages, Vercel, Cloudflare).`);
  return 0;
}
