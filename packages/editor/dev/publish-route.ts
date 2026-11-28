/**
 * Rota de PUBLICAR do servidor local do editor (E13; docs/EDITOR.md §8.7, PLANO_F4 E13) — montada por
 * `dev/project-server.ts` (Vite e lançador) e embutida no pacote portátil (`launcher/package.ts`).
 * Prefixo `/__vnbobo/publish/<raiz>/<id>/<ação>`; a conversa está em `src/publish/protocol.ts`.
 *
 * - **build**: o MESMO build da CLI (`buildSite` do `@vnbobo/cli`, carregado só quando alguém publica —
 *   o servidor de desenvolvimento não paga a importação), com o PROGRESSO em NDJSON (uma linha por
 *   evento: passo, linha do log, resultado). O site vai para:
 *     - no repositório, projetos de `local/projects` → `local/dist/<id>` (o mesmo do `vnbobo build`);
 *     - exemplos (raiz `fixture`) → `local/dist/exemplo-<id>` (nunca escreve na pasta do exemplo);
 *     - pasta de projetos fora do repositório (pacote portátil: `Documentos\VNbobo`; testes) →
 *       `<pasta> - publicados\<id>`, ao lado dela.
 *   F7 (sem a pasta-sombra): o build lê o projeto DIRETO da pasta dele com `danglingRefs: 'warning'` — link
 *   quebrado NÃO bloqueia (sai da versão publicada, o projeto do autor não muda: `BuildResult.neutralized`),
 *   as correções do próprio editor (`patches/editor.json`) não bloqueiam e a versão do conteúdo nunca volta
 *   (o build faz as três). A cópia de trabalho por links físicos só existe quando os ASSETS moram noutra
 *   pasta (`assetRoots`, roteiros no Edge). O resto que o build recusa (importação parcial, patch do autor
 *   não aplicado, erro do verificador ou de integridade) volta como RECUSA com os motivos. Uma operação
 *   por site de cada vez — build, plano ou envio, também da rota de publicação com 1 clique (409).
 *   Música convertendo pela 1ª vez (cache de áudio frio) = aviso na hora (`note`).
 * - **saves**: compara o site publicado com o projeto gravado (`src/publish/saves.ts`) — o editor
 *   incrementa `contentVersion` antes do build quando um save de jogador cita o que saiu.
 * - **zip**: "Exportar .zip" pelo pacote `.zip` do `@vnbobo/deploy` (a pasta do site na RAIZ do zip, em
 *   fluxo, mídia sem recompressão, determinístico, SEM os pedaços retidos da versão anterior), em
 *   `<pasta do site>.zip`.
 * - a publicação com 1 clique (contas, plano, envio) é a `dev/deploy-route.ts`, em `/__vnbobo/deploy/…` pelo
 *   despachante (o repasse `publish/deploy/…` de antes saiu); as duas rotas se esperam pela pasta do site (`claimSite`).
 * - **open**: abre a pasta do site (ou mostra o .zip) no Explorador; **serve**: sobe o servidor
 *   estático da CLI (`serveStatic`, só `127.0.0.1`) com o site num subcaminho, como o GitHub Pages.
 *
 * Guardas: as do servidor (só o próprio PC, `Host` local) + `isTrustedWrite` em todo POST; o ID e a
 * raiz vêm validados pelo servidor (`ctx.projectDir`); os caminhos abertos/servidos são SÓ a pasta do
 * site e o .zip calculados aqui (nada vem do pedido).
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { copyFile, link, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { createRedactor, driverFor, memoryStore, type DeployContext, type ZipTarget } from '@vnbobo/deploy';
import type { BuildResult, VnboboPaths, RunningServer } from '@vnbobo/cli/site';
import type { ProjectRoot, RouteContext, EditorRoute } from './project-server.ts';
import {
  PUBLISH_STEPS,
  type PublishEvent,
  type PublishIssue,
  type PublishRefusal,
  type PublishResult,
  type PublishStatus,
  type PublishStep,
  type SavesResponse,
  type ZipResult,
} from '../src/publish/protocol.ts';
import type { NeutralizedRef, SectionInput } from '../src/publish/sanitize.ts';
import { contentIdsOf, savesImpact, type ContentIds } from '../src/publish/saves.ts';
import type { SiteFile } from '@vnbobo/deploy/limits';

export type CliModule = typeof import('@vnbobo/cli/site');

// ---------------------------------------------------------------------------
// Uma operação por site (build, plano ou envio — as duas rotas)
// ---------------------------------------------------------------------------

export type SiteBusy = 'build' | 'plan' | 'commit';

/**
 * O que está acontecendo com cada pasta de site AGORA — do Publicar ("Só gerar a pasta") e da publicação com 1 clique
 * (`dev/deploy-route.ts`): as duas gravam a MESMA pasta, então uma espera a outra (409). Do processo (um servidor).
 */
const SITE_BUSY = new Map<string, SiteBusy>();

/** Operação em andamento na pasta do site (`null` = livre). */
export const siteBusy = (outDir: string): SiteBusy | null => SITE_BUSY.get(resolve(outDir)) ?? null;

/** Reserva a pasta do site; `false` = ocupada (responda 409). Solte com `releaseSite`. */
export function claimSite(outDir: string, what: SiteBusy): boolean {
  const key = resolve(outDir);
  if (SITE_BUSY.has(key)) return false;
  SITE_BUSY.set(key, what);
  return true;
}

export function releaseSite(outDir: string): void {
  SITE_BUSY.delete(resolve(outDir));
}

/** Muda o que está acontecendo numa pasta JÁ reservada (o plano gera o site e depois confere o destino). */
export function markSite(outDir: string, what: SiteBusy): void {
  const key = resolve(outDir);
  if (SITE_BUSY.has(key)) SITE_BUSY.set(key, what);
}

export interface PublishRouteDeps {
  /** O `@vnbobo/cli` (testes trocam o `buildSite`). Padrão: importado na 1ª publicação. */
  loadCli?: () => Promise<Pick<CliModule, 'buildSite' | 'serveStatic' | 'vnboboPaths'>>;
  /** Abre uma pasta/arquivo no gerenciador de arquivos (testes: um falso). */
  openPath?: (path: string, select: boolean) => void;
  /**
   * Pasta de cache (sombra do projeto, variantes, cópias de trabalho) — padrão: a do servidor (`RouteContext.cacheDir`,
   * o `--cache` do lançador), senão `local/.cache` no repositório ou a da máquina (`LOCALAPPDATA`) fora dele.
   */
  cacheDir?: string;
  /**
   * Apaga a cópia de trabalho depois do build (testes: um falso que falha). Padrão: `rm` recursivo com
   * novas tentativas (no Windows um antivírus/indexador segura o arquivo por um instante: EBUSY/ENOTEMPTY).
   */
  removeDir?: (dir: string) => Promise<void>;
  /**
   * Player FIXO para o build (roteiros: uma cópia congelada no começo — outros agentes reconstroem o player no meio
   * de uma medida). Padrão: no repositório, o mais novo (`resolvePlayerDist` da CLI); no pacote, o empacotado.
   */
  playerDist?: string;
}

/** `rm` recursivo com novas tentativas (EBUSY/ENOTEMPTY/EPERM passageiros no Windows). */
export const removeTree = (dir: string): Promise<void> =>
  rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

/**
 * Cópias de trabalho mais velhas que isto são restos (limpeza que falhou, servidor fechado no meio) e saem
 * na próxima publicação. Nenhum build leva 1 h; uma cópia mais nova pode ser de OUTRO servidor publicando
 * agora (cada build tem a sua pasta — `mkdtemp`), então fica.
 */
const STALE_WORK_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Onde fica o site
// ---------------------------------------------------------------------------

export interface PublishLayout {
  root: ProjectRoot;
  id: string;
  projectDir: string;
  /** De onde vêm os arquivos de asset (testes no Edge: o original; normalmente = `projectDir`). */
  assetDir: string;
  /** Repositório do VNbobo (com `packages/player`) — senão o pacote portátil. */
  repoMode: boolean;
  /** Pasta dos sites e a do site deste projeto. */
  sitesDir: string;
  outDir: string;
  /** Nome do site (pasta e subcaminho do "testar"). */
  siteName: string;
  zipPath: string;
  cacheDir: string;
}

const samePath = (a: string, b: string): boolean => resolve(a).toLowerCase() === resolve(b).toLowerCase();

/** Onde o site deste projeto fica (regras no topo do arquivo). */
export function publishLayout(ctx: RouteContext, root: ProjectRoot, id: string, cacheDir?: string): PublishLayout {
  const projectDir = join(ctx.roots[root], id);
  const repoMode = existsSync(join(ctx.repoRoot, 'packages', 'player', 'package.json'));
  const repoProjects = join(ctx.repoRoot, 'local', 'projects');
  const sitesDir =
    repoMode && samePath(ctx.roots.local, repoProjects)
      ? join(ctx.repoRoot, 'local', 'dist')
      : join(dirname(resolve(ctx.roots.local)), `${basename(resolve(ctx.roots.local))} - publicados`);
  const siteName = root === 'fixture' ? `exemplo-${id}` : id;
  const outDir = join(sitesDir, siteName);
  const local = process.env['LOCALAPPDATA'];
  const cache =
    cacheDir ??
    ctx.cacheDir ??
    (repoMode
      ? join(ctx.repoRoot, 'local', '.cache')
      : local
        ? join(local, 'VNbobo', 'cache')
        : join(tmpdir(), 'vnbobo-cache'));
  return {
    root,
    id,
    projectDir,
    // pasta de assets à parte (testes no Edge: cópia só dos JSON) — sem `assets/` lá, a do projeto
    assetDir: existsSync(join(ctx.assetDir(root, id), 'assets')) ? ctx.assetDir(root, id) : projectDir,
    repoMode,
    sitesDir,
    outDir,
    siteName,
    zipPath: `${outDir}.zip`,
    cacheDir: cache,
  };
}

// ---------------------------------------------------------------------------
// Leitura do projeto (cru: a validação é do build)
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await readFile(file, 'utf8')) as unknown;
}

/** `project.json` e as seções declaradas (arquivos que faltam ficam de fora — o build diz). */
export async function readProjectRaw(dir: string): Promise<{ project: unknown; sections: SectionInput[] }> {
  const project = await readJson(join(dir, 'project.json'));
  const sections: SectionInput[] = [];
  const chapters = isObj(project) && Array.isArray(project['chapters']) ? project['chapters'] : [];
  for (const c of chapters) {
    const secs = isObj(c) && Array.isArray(c['sections']) ? c['sections'] : [];
    for (const s of secs) {
      if (!isObj(s) || typeof s['file'] !== 'string') continue;
      const file = s['file'];
      const abs = resolve(dir, file);
      if (!abs.startsWith(resolve(dir) + sep) || !existsSync(abs)) continue;
      sections.push({ file, data: await readJson(abs) });
    }
  }
  return { project, sections };
}

// ---------------------------------------------------------------------------
// Cópia de trabalho (links físicos) — só quando os assets moram noutra pasta
// ---------------------------------------------------------------------------

/** Arquivos que não vão para a sombra (gravação interrompida, controle de versão). */
const SKIP_NAMES = new Set(['.git', '.novelo-save.json']);

function walkFiles(dir: string, rel = '', out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_NAMES.has(e.name) || e.name.endsWith('.tmp')) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walkFiles(join(dir, e.name), r, out);
    else if (e.isFile()) out.push(r);
  }
  return out;
}

async function linkOrCopy(from: string, to: string): Promise<'link' | 'copy'> {
  await mkdir(dirname(to), { recursive: true });
  try {
    await link(from, to);
    return 'link';
  } catch {
    await copyFile(from, to);
    return 'copy';
  }
}

/**
 * Monta `<sombra>/<id>` com o projeto: arquivos por LINK FÍSICO (sem copiar centenas de MB; apagar o
 * link não mexe no original — nunca junção/link simbólico, que uma limpeza recursiva atravessaria), os
 * `assets/` da pasta de assets e os JSON reescritos como arquivos NOVOS (nunca escrever num link: seria
 * escrever no original). `shadowRoot` é uma pasta NOVA e só deste build (`workDirFor`).
 */
export async function buildShadow(
  layout: Pick<PublishLayout, 'projectDir' | 'assetDir' | 'id'>,
  shadowRoot: string,
  rewrites: ReadonlyMap<string, unknown>,
): Promise<{ dir: string; linked: number; copied: number; written: number }> {
  const dir = join(shadowRoot, layout.id);
  await mkdir(dir, { recursive: true });
  let linked = 0;
  let copied = 0;
  let written = 0;
  const separateAssets = !samePath(layout.assetDir, layout.projectDir);
  for (const rel of walkFiles(layout.projectDir)) {
    if (rewrites.has(rel)) continue;
    if (separateAssets && rel.startsWith('assets/')) continue;
    const how = await linkOrCopy(join(layout.projectDir, ...rel.split('/')), join(dir, ...rel.split('/')));
    if (how === 'link') linked++;
    else copied++;
  }
  if (separateAssets) {
    for (const rel of walkFiles(join(layout.assetDir, 'assets'), 'assets')) {
      const how = await linkOrCopy(join(layout.assetDir, ...rel.split('/')), join(dir, ...rel.split('/')));
      if (how === 'link') linked++;
      else copied++;
    }
  }
  for (const [rel, data] of rewrites) {
    const to = join(dir, ...rel.split('/'));
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, JSON.stringify(data));
    written++;
  }
  return { dir, linked, copied, written };
}

/** Pasta das cópias de trabalho (uma por build, `<raiz>-<id>-XXXXXX`). */
export const workRootOf = (layout: Pick<PublishLayout, 'cacheDir'>): string =>
  join(layout.cacheDir, 'editor', 'publish');

/**
 * Pasta de trabalho NOVA e só deste build (`mkdtemp`): dois servidores (ou um teste e o editor) publicando o
 * mesmo projeto nunca apagam a cópia um do outro. Antes, varre os restos com mais de 1 h (`STALE_WORK_MS`) —
 * sem lançar: a limpeza nunca impede publicar.
 */
export async function workDirFor(
  layout: Pick<PublishLayout, 'cacheDir' | 'root' | 'id'>,
  remove: (dir: string) => Promise<void> = removeTree,
  now = Date.now(),
): Promise<string> {
  const base = workRootOf(layout);
  await mkdir(base, { recursive: true });
  try {
    for (const name of await readdir(base)) {
      if (name.startsWith('.')) continue;
      const p = join(base, name);
      try {
        if (now - (await stat(p)).mtimeMs > STALE_WORK_MS) await remove(p);
      } catch {
        // outro servidor apagou antes, ou ainda preso: fica para a próxima
      }
    }
  } catch {
    // sem permissão para listar: só não varre
  }
  return mkdtemp(join(base, `${layout.root}-${layout.id}-`));
}

// ---------------------------------------------------------------------------
// Site gerado
// ---------------------------------------------------------------------------

/** Arquivos do site (sem `.git`: o histórico de um clone do GitHub Pages não é publicado). */
export function listSiteFiles(dir: string): SiteFile[] {
  const out: SiteFile[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      const p = join(abs, e.name);
      if (e.isDirectory()) walk(p, r);
      else if (e.isFile()) out.push({ path: r, size: statSync(p).size });
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/**
 * Contexto do `@vnbobo/deploy` para os pacotes LOCAIS (.zip, itch.io): sem rede (o transporte recusa) e sem cofre de
 * verdade — nenhum segredo passa por aqui.
 */
export function localPackageContext(): DeployContext {
  const redactor = createRedactor();
  return {
    redactor,
    credentials: memoryStore(redactor),
    transport: () => {
      throw new Error('pacote local: sem rede');
    },
  };
}

/**
 * "Exportar .zip": o pacote `.zip` do `@vnbobo/deploy` (o MESMO do `vnbobo export --zip` e do destino "Arquivo .zip"):
 * a pasta do site na RAIZ do zip, em fluxo (memória do tamanho de um arquivo), mídia sem recompressão, determinístico,
 * gravado num `.tmp` e trocado no fim — e SEM `game/retained.json` nem os pedaços retidos da versão anterior.
 */
export async function zipSite(siteDir: string, zipPath: string): Promise<ZipResult> {
  const t0 = performance.now();
  const ctx = localPackageContext();
  const driver = driverFor('zip');
  const target: ZipTarget = { id: 'zip', kind: 'zip' };
  const input = { target, projectId: basename(siteDir), siteDir, hideFromSearch: true, outFile: zipPath };
  const plan = await driver.plan(input, ctx);
  const r = await driver.commit(plan, input, ctx, () => undefined);
  const out = r.output ?? { file: zipPath, bytes: statSync(zipPath).size, files: plan.finalFiles.length };
  return { path: out.file, bytes: out.bytes, files: out.files, ms: performance.now() - t0 };
}

/** Variáveis que um filho da publicação recebe (o resto do ambiente do servidor NÃO passa — PLANO_F7 D2, regra 3). */
const CHILD_ENV_KEYS = [
  'SystemRoot',
  'windir',
  'SystemDrive',
  'TEMP',
  'TMP',
  'USERPROFILE',
  'USERNAME',
  'HOMEDRIVE',
  'HOMEPATH',
  'LOCALAPPDATA',
  'APPDATA',
  'PATH',
  'PATHEXT',
  'ComSpec',
  'HOME',
  'LANG',
  'DISPLAY',
  'WAYLAND_DISPLAY',
  'XDG_RUNTIME_DIR',
  'DBUS_SESSION_BUS_ADDRESS',
] as const;

/** Ambiente EXPLÍCITO e mínimo de um processo filho (sem herdar o do servidor). */
export function childEnv(from: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  const lower = new Map(Object.keys(from).map((k) => [k.toLowerCase(), k]));
  for (const k of CHILD_ENV_KEYS) {
    const real = lower.get(k.toLowerCase());
    if (real !== undefined && from[real] !== undefined) out[k] = from[real];
  }
  return out;
}

/** Abre a pasta (ou mostra o arquivo selecionado) no gerenciador de arquivos do sistema. */
export function openInFileManager(path: string, select: boolean): void {
  const run = (cmd: string, args: string[]): void => {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false, env: childEnv() });
    child.on('error', () => undefined);
    child.unref();
  };
  if (process.platform === 'win32') run('explorer.exe', select ? [`/select,${path}`] : [path]);
  else if (process.platform === 'darwin') run('open', select ? ['-R', path] : [path]);
  else run('xdg-open', [select ? dirname(path) : path]);
}

/** IDs do site publicado (para a versão do conteúdo): `game/project.json` + os pedaços do `build.json`. */
async function publishedIds(outDir: string): Promise<{ ids: ContentIds; builtAt?: string } | null> {
  const game = join(outDir, 'game');
  if (!existsSync(join(game, 'build.json')) || !existsSync(join(game, 'project.json'))) return null;
  const manifest = await readJson(join(game, 'build.json'));
  const project = await readJson(join(game, 'project.json'));
  const chunks: unknown[] = [];
  const sections = isObj(manifest) && isObj(manifest['sections']) ? manifest['sections'] : {};
  for (const files of Object.values(sections)) {
    if (!Array.isArray(files)) continue;
    for (const f of files) {
      if (typeof f !== 'string') continue;
      const abs = resolve(game, f);
      if (!abs.startsWith(resolve(game) + sep) || !existsSync(abs)) continue;
      chunks.push(await readJson(abs));
    }
  }
  const builtAt = isObj(manifest) && typeof manifest['builtAt'] === 'string' ? manifest['builtAt'] : undefined;
  return { ids: contentIdsOf(project, chunks), ...(builtAt ? { builtAt } : {}) };
}

// ---------------------------------------------------------------------------
// Resultado e recusa (para a interface)
// ---------------------------------------------------------------------------

/** Notas do build que são de quem DESENVOLVE (linha de comando, relatório da importação, mapas do player). */
const DEV_NOTE = /^relatório do projeto|mapa\(s\) de fonte/;

/** Notas do áudio do build (W8, `@vnbobo/assets` `report.audio.notices`): sem conversor e conversão que falhou. */
const AUDIO_UNCONVERTED =
  /^áudio sem conversão — (.*?): (\d+) arquivo\(s\) publicado\(s\) como está\(ão\), ([\d,]+) MB/;
const AUDIO_FAILED = /^áudio: (\d+) conversão\(ões\) falhou\(aram\)/;

/** Nota do áudio em pt-BR sem jargão (ffmpeg, AAC) — a frase do guia, "Peso do site e música" (§2.10). */
function audioNote(n: string): string | null {
  const unconverted = AUDIO_UNCONVERTED.exec(n);
  if (unconverted) {
    const [, reason = '', files, mb] = unconverted;
    // o motivo vem do `findFfmpeg` do `@vnbobo/assets`: desligado, ausente (pacote portátil) ou não funcionou
    const why = /desligada/.test(reason)
      ? 'a compressão de música está desligada neste computador'
      : /nesta instalação|binário/.test(reason)
        ? 'este computador não tem o conversor de áudio — normal no pacote portátil'
        : 'o conversor de áudio não funcionou neste computador';
    return (
      `A música foi publicada sem compressão (${files} arquivo(s), ${mb} MB): ${why}. O jogo funciona igual, só fica ` +
      'mais pesado para baixar (veja "Peso do site e música" no guia).'
    );
  }
  const failed = AUDIO_FAILED.exec(n);
  if (failed)
    return (
      `${failed[1]} música(s) não puderam ser comprimidas e foram publicadas como estão: o jogo funciona igual, só ` +
      'fica mais pesado para baixar.'
    );
  return null;
}

/**
 * Notas do build da F7 (`publish.json`, retenção, versão do conteúdo, links tirados) em pt-BR para quem não programa
 * (verificador do B1, 18/10: o texto do terminal chegava à janela). `null` = a nota some (já aparece de outro jeito).
 * NUNCA ecoa trecho do `publish.json` (dado não confiável — pode ter um token colado por engano).
 */
const F7_NOTES: readonly (readonly [RegExp, (m: RegExpExecArray) => string | null])[] = [
  // a lista dos links tirados aparece à parte (`PublishResult.neutralized`)
  [/^[\d.]+ link\(s\) quebrado\(s\) fora da versão publicada/, () => null],
  [/^publish\.json ausente/, () => null],
  [
    /^publish\.json inválido/,
    (m) =>
      'As configurações de publicação deste projeto estão com problema e foram ignoradas: o site saiu sem o endereço ' +
      'lembrado e escondido dos buscadores. Escolha o destino de novo no Publicar.' +
      (/token/.test(m.input)
        ? ' Havia um token colado nelas: apague-o de lá — o token fica só no cofre deste computador.'
        : ''),
  ],
  [
    /^publish\.json (grande demais|não pôde ser lido|ilegível)/,
    () =>
      'As configurações de publicação deste projeto não puderam ser lidas e foram ignoradas: o site saiu sem o ' +
      'endereço lembrado e escondido dos buscadores.',
  ],
  [
    /^publish\.json: alvo /,
    () => 'O destino escolhido não está nas configurações de publicação: o endereço do site não foi lembrado.',
  ],
  [/^publish\.json: /, () => 'As configurações de publicação têm campos que este VNbobo não conhece (ignorados).'],
  [
    /^([\d.]+) pedaço\(s\) da versão publicada não estão no cache deste PC/,
    (m) =>
      `Parte da versão que está no ar (${m[1]} arquivo(s)) não está neste computador: quem estiver jogando agora ` +
      'pode precisar recarregar o jogo depois desta publicação.',
  ],
  [
    /^cópia da versão publicada \(alvo [^)]*\) /,
    () =>
      'O registro da última publicação neste computador não pôde ser usado: quem estiver jogando a versão anterior ' +
      'pode precisar recarregar o jogo depois desta publicação.',
  ],
  [
    /^versão do conteúdo mantida em (\d+), a do site publicado nesta pasta \(o projeto tinha (\d+)\)/,
    (m) => `Versão do conteúdo mantida em ${m[1]}, a do site já publicado (o projeto tinha ${m[2]}; ela nunca volta).`,
  ],
  [
    /^(id do projeto não serve de nome de pasta|alvo de publicação com nome inválido|cache de pedaços não gravado)/,
    () =>
      'Esta publicação não guardou neste computador a cópia do que vai ao ar: na próxima, quem estiver jogando pode ' +
      'precisar recarregar o jogo.',
  ],
];

/**
 * "Sem capa" com uma capa em `Project.cover` (escolhida pela pessoa OU a do modelo "Novela visual", o slide 1): a causa é
 * o CONTEÚDO (o slide sem imagem, ou ela pequena/lisa demais — a regra do `findCover` da CLI), nunca "este computador"
 * (W15, achado de produto da AC1: a frase culpava o PC por uma capa que o modelo escolheu).
 */
export const COVER_NOT_MADE_NOTE =
  'A capa de Jogo › Tela de Título não tem uma imagem que sirva para a prévia do link (o slide da capa não tem imagem, ou ela é pequena ou lisa demais): o link do jogo vai aparecer sem imagem (WhatsApp, Discord). Escolha outro slide ou imagem em Jogo › Tela de Título.';

/**
 * Notas do build para o usuário do editor (sem jargão de linha de comando). `coverChosen` = o projeto tem a capa
 * escolhida pelo autor (`Project.cover`): o "sem capa" não manda escolher uma.
 */
export function userNotes(notes: readonly string[], opts: { coverChosen?: boolean } = {}): string[] {
  const out: string[] = [];
  for (const n of notes) {
    if (DEV_NOTE.test(n)) continue;
    const rule = F7_NOTES.find(([re]) => re.test(n));
    if (rule) {
      const text = rule[1](rule[0].exec(n) as RegExpExecArray);
      if (text !== null && !out.includes(text)) out.push(text);
      continue;
    }
    out.push(
      /og:image RELATIVA/.test(n)
        ? 'A prévia do link (WhatsApp, Discord) fica sem imagem até o site saber o próprio endereço: publique por um destino (Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel) — o VNbobo lembra o endereço e põe a imagem.'
        : /^sem capa para a prévia de link/.test(n)
          ? opts.coverChosen
            ? COVER_NOT_MADE_NOTE
            : 'O link do jogo vai aparecer sem imagem (WhatsApp, Discord): escolha uma capa em Jogo › Tela de Título.'
          : (audioNote(n) ?? n),
    );
  }
  return out;
}

/** Aviso na hora em que a música começa a ser convertida (pedido da W8: o 1º Publicar com música demora). */
export const AUDIO_COLD_NOTE =
  'Convertendo as músicas para o formato do celular (só na 1ª vez — pode levar 1 a 2 minutos; das próximas vezes é rápido).';

/**
 * Observa a pasta de trabalho do conversor de áudio (`<cache de assets>/tmp`: o `@vnbobo/assets` grava ali a entrada
 * e a saída de CADA conversão, e só quando a música NÃO está no cache) e avisa UMA vez quando uma conversão começa.
 */
export function watchAudioConversion(
  assetsCacheDir: string,
  onCold: () => void,
  everyMs = 250,
): { stop(): void; readonly seen: boolean } {
  const tmp = join(assetsCacheDir, 'tmp');
  let seen = false;
  const look = (): void => {
    if (seen) return;
    let names: string[];
    try {
      names = readdirSync(tmp);
    } catch {
      return;
    }
    if (names.some((n) => /\.in\.[a-z0-9]+$|\.out\.m4a$/i.test(n))) {
      seen = true;
      onCold();
    }
  };
  const timer = setInterval(look, everyMs);
  timer.unref?.();
  return {
    stop: () => {
      look();
      clearInterval(timer);
    },
    get seen() {
      return seen;
    },
  };
}

const issueOf = (i: {
  code: string;
  severity: string;
  message: string;
  slideId?: string;
  objectId?: string;
}): PublishIssue => ({
  code: i.code,
  severity: i.severity === 'error' ? 'error' : i.severity === 'warn' ? 'warn' : 'info',
  message: i.message,
  ...(i.slideId ? { slideId: i.slideId } : {}),
  ...(i.objectId ? { objectId: i.objectId } : {}),
});

/**
 * Um motivo do `checkPublishable` da CLI (`kind` = a liberação que o aceitaria) em pt-BR para quem não
 * programa: sem comando de terminal, nome de arquivo ou referência a documento interno (o texto da CLI vai
 * para os "Detalhes técnicos", recolhidos).
 */
export function friendlyBlocker(b: { kind: string; message: string }): string {
  if (b.kind === 'partial')
    return 'Este projeto foi importado só em parte (faltam capítulos do jogo): publicar levaria o jogo incompleto. Importe o jogo inteiro de novo antes de publicar.';
  if (b.kind === 'drafts')
    return 'Este projeto foi importado junto com os rascunhos escondidos do original, e eles iriam para a internet. Importe o jogo de novo sem os rascunhos.';
  if (b.kind === 'patches') {
    // PE24: projeto GERADO pelo roteiro — os patches entram numa nova geração, não numa importação
    if (/geração do roteiro|foram aplicados na geração/.test(b.message)) {
      const g = /^([\d.]+) de ([\d.]+) patch/.exec(b.message);
      const head = g
        ? `${g[1]} de ${g[2]} correções próprias (pasta patches) ainda não estão neste projeto ou não deram certo na última geração.`
        : 'Não deu para conferir se as correções próprias (pasta patches) entraram na última geração do projeto (o registro dela falta ou está estragado).';
      return `${head} Elas entram quando o projeto for gerado de novo a partir do roteiro (Arquivo › Atualizar do roteiro).`;
    }
    const m = /^([\d.]+) de ([\d.]+) patch/.exec(b.message);
    if (m)
      return `${m[1]} de ${m[2]} correções do jogo original ainda não estão neste projeto: o jogo iria ao ar com os erros que elas corrigem. Elas entram quando o jogo for importado de novo.`;
    return 'Não deu para conferir se as correções do jogo original estão neste projeto (o registro da importação falta ou está estragado). Importar o jogo de novo resolve.';
  }
  return 'Há algo no projeto que impede publicar (veja os detalhes técnicos).';
}

/** Erro do build → recusa para a interface (pelas FORMAS das exceções da CLI: o barril não as exporta). */
export function refusalOf(e: unknown): PublishRefusal {
  const err = e as {
    message?: string;
    blockers?: { kind: string; message: string; details?: string[] }[];
    verify?: { report?: { issues?: { code: string; severity: string; message: string }[] } };
    issues?: readonly string[];
  };
  const raw = err?.message ?? String(e);
  if (Array.isArray(err?.blockers))
    return {
      kind: 'blocked',
      message: 'O jogo não pode ir para a internet como está (nada foi publicado).',
      reasons: [...new Set(err.blockers.map(friendlyBlocker))],
      details: [raw, ...err.blockers.flatMap((b) => [b.message, ...(b.details ?? []).map((d) => `  ${d}`)])],
      issues: [],
    };
  const verifyIssues = err?.verify?.report?.issues;
  if (Array.isArray(verifyIssues))
    return {
      kind: 'verify',
      message:
        'O jogo tem erros que impedem publicar (nada foi publicado). Clique num erro para ir até ele, ou abra o Verificar Jogo.',
      reasons: [],
      details: [raw],
      issues: verifyIssues.filter((i) => i.severity === 'error').map(issueOf),
    };
  const issues = Array.isArray(err?.issues) ? [...err.issues] : [];
  // a falta do gerador já tem texto para o usuário
  if (e instanceof CliMissingError) return { kind: 'error', message: raw, reasons: [], details: issues, issues: [] };
  return {
    kind: 'error',
    message:
      'O gerador de sites parou com um erro (nada foi publicado). Rode o Verificar Jogo; se continuar, os detalhes técnicos ajudam quem cuida do VNbobo.',
    reasons: [],
    details: [raw, ...issues],
    issues: [],
  };
}

function resultOf(
  r: BuildResult,
  files: SiteFile[],
  neutralized: readonly NeutralizedRef[],
  allowed: readonly string[],
  before: { cli: number; prepare: number },
  extraNotes: readonly string[] = [],
  coverChosen = false,
): PublishResult {
  let bytes = 0;
  for (const f of files) bytes += f.size;
  return {
    outDir: r.outDir,
    builtAt: r.manifest.builtAt,
    files,
    bytes,
    ms: r.timings.total,
    // `cli` = carregar o gerador (1ª vez); `prepare` = ler, tirar links quebrados, sombra; o resto é do build
    timings: { ...before, ...r.timings },
    notes: [...extraNotes, ...userNotes(r.notes, { coverChosen })],
    warnings: r.verify.report.issues.filter((i) => i.severity === 'warn').map(issueOf),
    neutralized,
    allowed,
    ...(r.siteUrl ? { siteUrl: r.siteUrl } : {}),
  };
}

/** Passo do build pela linha do log (`buildSite` só informa por texto). */
function stepOfLog(line: string): PublishStep | null {
  if (line.startsWith('Projeto ')) return 'verify';
  if (line.startsWith('Verificador:')) return 'assets';
  if (/^\s*player:/.test(line)) return 'player';
  if (line.startsWith('Player:')) return 'data';
  if (line.startsWith('Kit de publicação') || line.startsWith('Capa ')) return 'finish';
  return null;
}

const STEP_LABEL = Object.fromEntries(PUBLISH_STEPS.map((s) => [s.step, s.label])) as Record<PublishStep, string>;

// ---------------------------------------------------------------------------
// A rota
// ---------------------------------------------------------------------------

const JSON_TYPE = 'application/json; charset=utf-8';

/**
 * Carrega o gerador de sites SÓ quando alguém publica, pela entrada `@vnbobo/cli/site` (sem os comandos de
 * importar/prévia/fidelidade, que puxam playwright-core e o Vite): o pacote portátil (`launcher/package.ts`)
 * embute esta rota e o gerador no `server.mjs` (o `vite` fica de fora — no pacote o player vem pronto). Pedidos 1 e
 * 2 do E13, aplicados pelo arquiteto na W6 (antes: o barril inteiro por um nome que o empacotador não seguia, e o
 * pacote portátil não publicava). Falhar ao carregar continua virando a mensagem para o usuário.
 */
export async function importCli(): Promise<CliModule> {
  try {
    return await import('@vnbobo/cli/site');
  } catch (e) {
    throw new CliMissingError(e);
  }
}

/** Esta instalação não tem o gerador de sites (`@vnbobo/cli`). */
export class CliMissingError extends Error {
  readonly issues: readonly string[];
  constructor(cause: unknown) {
    super(
      'Esta instalação do VNbobo não tem o gerador de sites, então ainda não publica. Publique pelo VNbobo do repositório (ou peça uma versão nova do pacote).',
    );
    this.name = 'CliMissingError';
    this.issues = [cause instanceof Error ? cause.message : String(cause)];
  }
}

/**
 * Apaga a cópia de trabalho SEM nunca lançar: o site já foi gerado (ou a recusa já tem o motivo), então uma falha aqui
 * vira só uma nota — e a pasta sai na varredura de uma próxima publicação.
 */
async function cleanupWork(
  dir: string,
  ctx: RouteContext,
  removeDir: (dir: string) => Promise<void>,
): Promise<string | null> {
  try {
    await removeDir(dir);
    return null;
  } catch (e) {
    ctx.log(`publicar: a cópia de trabalho ${dir} não foi apagada: ${(e as Error).message}`);
    return 'A cópia de trabalho do projeto (pasta temporária do VNbobo) não pôde ser apagada agora; ela sai sozinha numa próxima publicação. O site foi gerado normalmente.';
  }
}

export interface SiteBuildInput {
  readonly layout: PublishLayout;
  readonly ctx: RouteContext;
  readonly emit: (e: PublishEvent) => void;
  readonly loadCli: NonNullable<PublishRouteDeps['loadCli']>;
  readonly removeDir: (dir: string) => Promise<void>;
  /**
   * F7: alvo do `publish.json` — o endereço lembrado (Open Graph absoluto), o "Esconder dos buscadores" e a retenção
   * da versão publicada DESTE alvo. Ausente ("Só gerar a pasta"): o `default` do arquivo e a retenção de TODOS.
   */
  readonly publishTarget?: string;
  /** Player fixo (`PublishRouteDeps.playerDist`). */
  readonly playerDist?: string;
}

export interface SiteBuildOutput {
  readonly result: PublishResult;
  readonly build: BuildResult;
}

/**
 * O build do site do Publicar (o MESMO `buildSite` da CLI), com o progresso por `emit` — usado pelo "Só gerar a pasta"
 * (`POST build`) e pelo plano da publicação com 1 clique (`dev/deploy-route.ts`). Quem chama reserva a pasta do site
 * (`claimSite`). Lança a recusa/erro do build (vire `refusalOf`).
 */
export async function runSiteBuild(input: SiteBuildInput): Promise<SiteBuildOutput> {
  const { layout, ctx, emit } = input;
  const step = (s: PublishStep): void => emit({ t: 'step', step: s, label: STEP_LABEL[s] });
  step('prepare');
  const t0 = performance.now();
  const cli = await input.loadCli();
  const tCli = performance.now();
  // os assets noutra pasta (roteiros no Edge): o build lê uma cópia de trabalho com links físicos
  const separateAssets = !samePath(layout.assetDir, layout.projectDir);
  const extraNotes: string[] = [];
  let workDir: string | null = null;
  let projectsDir = ctx.roots[layout.root];
  let r: BuildResult;
  let tPrepare = tCli;
  const assetsCache = join(layout.cacheDir, 'assets');
  const audio = watchAudioConversion(assetsCache, () => emit({ t: 'note', text: AUDIO_COLD_NOTE }));
  try {
    if (separateAssets) {
      workDir = await workDirFor(layout, input.removeDir);
      const sh = await buildShadow(layout, workDir, new Map());
      projectsDir = dirname(sh.dir);
      emit({
        t: 'log',
        text: `Cópia de trabalho do projeto (links físicos): ${Math.round(performance.now() - tCli)} ms`,
      });
    }
    tPrepare = performance.now();
    const base: VnboboPaths = layout.repoMode
      ? cli.vnboboPaths(ctx.repoRoot)
      : {
          root: ctx.repoRoot,
          local: join(ctx.repoRoot, 'local'),
          catalog: join(ctx.repoRoot, 'local', 'games.json'),
          projects: projectsDir,
          dist: layout.sitesDir,
          renders: join(layout.cacheDir, 'renders'),
          fidelity: join(layout.cacheDir, 'fidelity'),
          cache: layout.cacheDir,
        };
    // relatório da importação (`import/report.*`) só para o projeto de verdade, com a saída padrão
    // (como o `vnbobo build`); exemplo e cópia de trabalho nunca recebem escrita
    const writesReport = layout.root === 'local' && workDir === null;
    const paths: VnboboPaths = {
      ...base,
      projects: projectsDir,
      dist: writesReport ? layout.sitesDir : join(workRootOf(layout), '.sem-relatorio'),
      cache: layout.cacheDir,
    };
    let last: PublishStep = 'prepare';
    r = await cli.buildSite(layout.id, {
      paths,
      out: layout.outDir,
      // link quebrado NÃO bloqueia: sai da versão publicada (o projeto não muda) — F7, pedido E13 (3)
      danglingRefs: 'warning',
      ...(input.publishTarget !== undefined ? { publishTarget: input.publishTarget } : {}),
      cacheDir: assetsCache,
      // no pacote portátil o player é o empacotado junto (sem as fontes para conferir); um player fixo vence
      ...(input.playerDist
        ? { playerDist: input.playerDist }
        : !layout.repoMode && ctx.playerDist
          ? { playerDist: ctx.playerDist }
          : {}),
      log: (m) => {
        const s = stepOfLog(m);
        if (s && s !== last) {
          last = s;
          step(s);
        }
        emit({ t: 'log', text: m });
      },
    });
  } finally {
    audio.stop();
    // a cópia sai ANTES do resultado e nunca o derruba (uma falha vira nota)
    if (workDir) {
      const note = await cleanupWork(workDir, ctx, input.removeDir);
      if (note) extraNotes.push(note);
    }
  }
  if (audio.seen) extraNotes.unshift('As músicas foram convertidas para o formato do celular (só na 1ª vez).');
  if (r.neutralized.length)
    emit({
      t: 'log',
      text: `${r.neutralized.length} link(s) quebrado(s) fora da versão publicada (o projeto não muda).`,
    });
  const editorPatches = r.publish.editorPatches ?? 0;
  const allowed = editorPatches
    ? [`${editorPatches} correção(ões) feita(s) no editor já estão nas seções gravadas.`]
    : [];
  const files = listSiteFiles(r.outDir);
  const before = { cli: tCli - t0, prepare: tPrepare - tCli };
  return {
    result: resultOf(r, files, r.neutralized, allowed, before, extraNotes, coverChosenIn(layout.projectDir)),
    build: r,
  };
}

/** O projeto tem a capa ESCOLHIDA pelo autor (`Project.cover`)? Só para a frase da nota (falha de leitura = não). */
function coverChosenIn(projectDir: string): boolean {
  try {
    const p = JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')) as { cover?: unknown };
    return !!p.cover && typeof p.cover === 'object';
  } catch {
    return false;
  }
}

export function createPublishRoute(deps: PublishRouteDeps = {}): EditorRoute {
  const loadCli = deps.loadCli ?? importCli;
  const openPath = deps.openPath ?? openInFileManager;
  const removeDir = deps.removeDir ?? removeTree;
  const servers = new Map<string, Promise<RunningServer>>();

  async function status(layout: PublishLayout): Promise<PublishStatus> {
    let builtAt: string | undefined;
    try {
      const m = await readJson(join(layout.outDir, 'game', 'build.json'));
      if (isObj(m) && typeof m['builtAt'] === 'string') builtAt = m['builtAt'];
    } catch {
      // nunca publicado
    }
    let zip: PublishStatus['zip'];
    try {
      const st = await stat(layout.zipPath);
      zip = { path: layout.zipPath, bytes: st.size, at: st.mtime.toISOString() };
    } catch {
      zip = undefined;
    }
    return {
      outDir: layout.outDir,
      built: builtAt !== undefined,
      ...(builtAt ? { builtAt } : {}),
      ...(zip ? { zip } : {}),
      readOnly: layout.root === 'fixture',
      building: siteBusy(layout.outDir) !== null,
    };
  }

  async function saves(layout: PublishLayout): Promise<SavesResponse> {
    const published = await publishedIds(layout.outDir);
    const raw = await readProjectRaw(layout.projectDir);
    const current = contentIdsOf(
      raw.project,
      raw.sections.map((s) => s.data),
    );
    return {
      ...savesImpact(published?.ids ?? null, current),
      ...(published?.builtAt ? { builtAt: published.builtAt } : {}),
    };
  }

  async function handle(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> {
    const [rootPart, idPart, action, ...extra] = ctx.parts;
    const method = req.method ?? 'GET';
    if ((rootPart !== 'local' && rootPart !== 'fixture') || !idPart || !action || extra.length)
      return ctx.send(404, 'rota desconhecida');
    if (!ctx.projectDir(rootPart, idPart)) return ctx.send(404, 'projeto não encontrado');
    const layout = publishLayout(ctx, rootPart, idPart, deps.cacheDir);
    const json = (status: number, body: unknown): void => ctx.send(status, JSON.stringify(body), JSON_TYPE);
    const reading = method === 'GET' || method === 'HEAD';
    if (!reading) {
      if (method !== 'POST') return ctx.send(405, 'operação não suportada');
      if (!ctx.trusted) return ctx.send(403, 'só o editor aberto neste computador pode publicar');
    }

    if (action === 'status' && reading) return json(200, await status(layout));
    if (action === 'saves' && reading) {
      try {
        return json(200, await saves(layout));
      } catch (e) {
        return ctx.send(500, `não foi possível comparar com o site publicado: ${(e as Error).message}`);
      }
    }
    if (action === 'zip' && reading) {
      if (!existsSync(layout.zipPath)) return ctx.send(404, 'o .zip ainda não foi exportado');
      const st = statSync(layout.zipPath);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Length', String(st.size));
      res.setHeader('Content-Disposition', `attachment; filename="${layout.siteName}-site.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (method === 'HEAD') return void res.end();
      return void createReadStream(layout.zipPath).pipe(res);
    }
    if (reading) return ctx.send(405, 'use POST');

    if (action === 'build') {
      if (!claimSite(layout.outDir, 'build')) return ctx.send(409, 'este jogo já está sendo publicado');
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // depois do `done` o site EXISTE: nada que falhe depois vira recusa (só registro)
      let done = false;
      const emit = (e: PublishEvent): void => {
        if (e.t === 'done') done = true;
        if (!res.writableEnded) res.write(`${JSON.stringify(e)}\n`);
      };
      try {
        const out = await runSiteBuild({
          layout,
          ctx,
          emit,
          loadCli,
          removeDir,
          ...(deps.playerDist ? { playerDist: deps.playerDist } : {}),
        });
        emit({ t: 'done', result: out.result });
      } catch (e) {
        ctx.log(`publicar ${layout.root}/${layout.id}: ${(e as Error).message}`);
        if (!done) emit({ t: 'refused', refusal: refusalOf(e) });
      } finally {
        releaseSite(layout.outDir);
        res.end();
      }
      return;
    }
    if (action === 'zip') {
      if (!existsSync(join(layout.outDir, 'index.html'))) return ctx.send(409, 'publique o jogo antes de exportar');
      if (!claimSite(layout.outDir, 'build')) return ctx.send(409, 'espere a publicação terminar');
      try {
        return json(200, await zipSite(layout.outDir, layout.zipPath));
      } catch (e) {
        return ctx.send(500, `não foi possível exportar o .zip: ${(e as Error).message}`);
      } finally {
        releaseSite(layout.outDir);
      }
    }
    if (action === 'open') {
      let what = 'site';
      try {
        const body = JSON.parse(new TextDecoder().decode(await ctx.body(1024))) as { what?: unknown };
        if (body.what === 'zip' || body.what === 'itch') what = body.what;
      } catch {
        // corpo vazio = a pasta do site
      }
      // os caminhos são SÓ os calculados aqui (nada vem do pedido): a pasta do site, o .zip e o pacote do itch.io
      const path = what === 'zip' ? layout.zipPath : what === 'itch' ? `${layout.outDir}-itch.zip` : layout.outDir;
      if (!existsSync(path))
        return ctx.send(404, what === 'site' ? 'publique antes' : 'o arquivo ainda não foi gerado');
      openPath(path, what !== 'site');
      return json(200, { opened: path });
    }
    if (action === 'serve') {
      if (!existsSync(join(layout.outDir, 'index.html'))) return ctx.send(409, 'publique o jogo antes de testar');
      let server = servers.get(layout.outDir);
      if (!server) {
        server = loadCli().then((cli) =>
          cli.serveStatic(layout.outDir, { port: 0, host: '127.0.0.1', base: `/${layout.siteName}/` }),
        );
        servers.set(layout.outDir, server);
        server.catch(() => servers.delete(layout.outDir));
      }
      try {
        return json(200, { url: (await server).url });
      } catch (e) {
        return ctx.send(500, `não foi possível servir o site: ${(e as Error).message}`);
      }
    }
    return ctx.send(404, 'ação desconhecida');
  }

  return {
    prefix: 'publish',
    handle: (req, res, ctx) => handle(req, res, ctx),
  };
}

export const ROUTE: EditorRoute = createPublishRoute();
