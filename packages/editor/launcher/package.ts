/**
 * Gera o PACOTE PORTÁTIL do editor (PLANO_F4 E02; pergunta 7 do PLANO_F4, padrão (a)): um `.zip`
 * que o amigo do JANTAR descompacta e abre com DUPLO CLIQUE em `VNbobo.cmd` — sem instalar nada,
 * sem terminal, sem o repositório:
 *
 *   VNbobo/
 *     VNbobo.cmd          duplo clique: sobe o servidor (janela minimizada) e abre o Edge em modo aplicativo
 *     LEIA-ME.txt         o que é cada coisa, onde ficam os projetos, como atualizar
 *     COMO_USAR.txt       o guia de uso (`docs/COMO_USAR.md`) para o Bloco de Notas (W7, pedido do GUIDE)
 *     node/node.exe       o Node DESTA máquina (`process.execPath`) — nada é baixado
 *     app/server.mjs      o servidor do lançador EMPACOTADO (launcher/portable.ts + dev/project-server.ts…)
 *     app/web/            o BUILD DE PRODUÇÃO do editor (sem mapas de código)
 *     app/player/         o build do player EM DIA (o mesmo do `vnbobo build`: `packages/player/dist` quando é mais
 *                         novo que as fontes, senão um bundle novo em `local/.cache/player` — W7), para a prévia/publicar
 *     app/node_modules/   só o que não dá para empacotar: `sharp` (nativo — imagens com ajustes de cor e
 *                         miniaturas) e as fontes LIVRES (`@fontsource/*`, subconjuntos latin/latin-ext)
 *
 * LICENÇAS (W15, AC1 — `launcher/licenses.ts`): `app/LICENSE` (o VNbobo, MIT), `node/LICENSE` (o texto oficial do
 * Node.js da MESMA versão), `app/THIRD_PARTY.txt` (o servidor empacotado + o índice), `app/web/THIRD_PARTY.txt` (o
 * editor), `app/player/LICENSES.txt` (o player), `app/node_modules/THIRD_PARTY.txt` (sharp, libvips com a tabela das
 * bibliotecas, fontes; LGPL-3.0 + GPL-3.0) e, em cada pacote copiado, os arquivos de licença dele. Faltou algum = o
 * empacotador FALHA (`portableNoticeProblems`).
 *
 * Os PROJETOS ficam FORA do zip (`Documentos\VNbobo`): atualizar o VNbobo = descompactar o zip novo
 * por cima (ou noutra pasta). Nada de `local/` entra no pacote.
 *
 * Uso: `node packages/editor/launcher/package.ts [--out <arquivo.zip>] [--stage <pasta>]`
 * (padrão `local/dist/vnbobo-editor/VNbobo-portatil.zip`). Imprime o tamanho do zip e de cada parte.
 * A 1ª abertura medida (pacote descompactado, sem o Node do sistema no PATH) é do `e2e/E02-portable.ts`.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { WEB_FONTS } from '@vnbobo/fonts';
import { collectModulesPlugin, LICENSE_FILE_RE, packageNotices, renderNotices } from '@vnbobo/assets/notices';
import { guideForNotepad } from './freshness.ts';
import { GNU_LICENSES, licenseCopyText, nodeLicenseText, portableNoticeProblems } from './licenses.ts';
import { SERVER_MINIFY, updatableEntrySource } from './release.ts';
import { oldLayoutProblems } from './update/layout.ts';
import { README_LEGACY_PROJECTS } from './update/package-files.ts';

const EDITOR_DIR = resolve(import.meta.dirname, '..');
const REPO_ROOT = resolve(EDITOR_DIR, '..', '..');
const require = createRequire(join(REPO_ROOT, 'packages', 'assets', 'package.json'));

export interface PackageOptions {
  /** Arquivo `.zip` de saída. */
  out?: string;
  /** Pasta de montagem (padrão: temporária, apagada no fim). */
  stage?: string;
  log?: (m: string) => void;
}

export interface PackageResult {
  zip: string;
  zipBytes: number;
  /** Bytes (descompactados) por parte do pacote. */
  parts: Record<string, number>;
  files: number;
  ms: number;
}

function dirBytes(dir: string): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        bytes += statSync(p).size;
        files++;
      }
    }
  };
  if (existsSync(dir)) walk(dir);
  return { bytes, files };
}

/** Pasta real de um pacote do `node_modules` (resolvido a partir do `@vnbobo/assets`, que usa o sharp). */
function packageDir(name: string, from = require): string {
  // (não pelo `require.resolve('<nome>/package.json')`: pacotes com `exports` recusam o subcaminho)
  for (const base of from.resolve.paths(name) ?? []) {
    const dir = join(base, ...name.split('/'));
    if (existsSync(join(dir, 'package.json'))) return dir;
  }
  throw new Error(`Pacote não encontrado: ${name}`);
}

/**
 * Arquivos de um pacote que vão para o portátil: sem mapas, testes, tipos e `.md` — MENOS os arquivos de licença
 * (`LICENSE*`, `LICENCE*`, `COPYING*`, `NOTICE*`: nunca saem — W15, o `@img/colour` perdia o `LICENSE.md`) e o
 * `README.md` da raiz dos pacotes `@img/*` (o ÚNICO lugar com a tabela das licenças das bibliotecas da libvips).
 */
export function keepPackageFile(name: string, rel: string): boolean {
  const posix = rel.split(sep).join('/');
  if (/(^|\/)(test|docs|src)(\/|$)/.test(posix)) return false;
  const base = basename(posix);
  if (LICENSE_FILE_RE.test(base)) return true;
  if (name.startsWith('@img/') && posix === base && /^readme\.md$/i.test(base)) return true;
  return !/\.(map|d\.ts|md)$/i.test(base);
}

/** Copia um pacote inteiro (`keepPackageFile`) para `app/node_modules/<nome>`; devolve a pasta de origem. */
function copyPackage(name: string, dest: string, from = require): string {
  const src = packageDir(name, from);
  const to = join(dest, ...name.split('/'));
  cpSync(src, to, { recursive: true, filter: (p) => p === src || keepPackageFile(name, relative(src, p)) });
  return src;
}

/** Fontes LIVRES (`WEB_FONTS`) com os subconjuntos publicados (latin, latin-ext) + licença; `dirs` recebe as origens. */
function copyFonts(dest: string, dirs: string[] = []): number {
  const fontsRequire = createRequire(join(REPO_ROOT, 'packages', 'fonts', 'package.json'));
  let n = 0;
  for (const info of new Map(Object.values(WEB_FONTS).map((i) => [i.package, i])).values()) {
    const src = dirname(fontsRequire.resolve(`${info.package}/package.json`));
    dirs.push(src);
    const to = join(dest, ...info.package.split('/'));
    mkdirSync(join(to, 'files'), { recursive: true });
    for (const f of ['package.json', 'unicode.json', 'LICENSE'])
      if (existsSync(join(src, f))) cpSync(join(src, f), join(to, f));
    for (const f of readdirSync(join(src, 'files'))) {
      if (/-(latin|latin-ext)-\d+-(normal|italic)\.woff2$/.test(f)) {
        cpSync(join(src, 'files', f), join(to, 'files', f));
        n++;
      }
    }
  }
  return n;
}

const VNBOBO_CMD = [
  '@echo off',
  'rem VNbobo: sobe o editor (janela minimizada) e abre o Edge. Os projetos ficam em Documentos\\VNbobo.',
  'cd /d "%~dp0"',
  'start "VNbobo" /min "%~dp0node\\node.exe" "%~dp0app\\server.mjs" %*',
  '',
].join('\r\n');

const README = (date: string) =>
  [
    'VNbobo — editor de jogos (versão portátil)',
    `Gerado em ${date}.`,
    '',
    'COMO ABRIR',
    '  Dê dois cliques em VNbobo.cmd. O editor abre numa janela do Edge.',
    '  Uma janela "VNbobo" fica minimizada na barra de tarefas: é o VNbobo funcionando.',
    '  Feche-a só depois de salvar e fechar o editor.',
    '',
    'ONDE FICAM OS PROJETOS',
    '  Na pasta Documentos\\VNbobo (uma pasta por jogo). Ela NÃO fica dentro desta pasta:',
    '  para atualizar o VNbobo, apague esta pasta e descompacte o zip novo — os jogos continuam lá.',
    ...README_LEGACY_PROJECTS,
    '',
    'LEIA ANTES: O GUIA',
    '  COMO_USAR.txt (nesta pasta) é o guia completo: abrir, criar um jogo, testar no celular, publicar.',
    '  Abra com o Bloco de Notas. Para abrir o VNbobo pela 1ª vez, siga a seção 4.3 do guia.',
    '',
    'SE ALGO DER ERRADO',
    '  O editor guarda uma cópia de segurança das alterações não salvas no navegador: ao reabrir o',
    '  projeto ele pergunta "Recuperar alterações não salvas?".',
    '',
    'O QUE TEM AQUI',
    '  node\\      o Node.js que roda o servidor local — só neste computador.',
    '  app\\       o editor, o player e as fontes livres.',
    '',
    'LICENÇAS',
    '  O VNbobo é software livre (licença MIT, em app\\LICENSE). Os componentes de terceiros e as licenças deles:',
    '  node\\LICENSE                      o Node.js e as bibliotecas dele',
    '  app\\THIRD_PARTY.txt               o servidor do editor (e o índice de todos os avisos)',
    '  app\\web\\THIRD_PARTY.txt           o editor (React, Fluent UI, CodeMirror…)',
    '  app\\player\\LICENSES.txt          o player dos jogos',
    '  app\\node_modules\\THIRD_PARTY.txt  o sharp e a libvips (com o texto da LGPL) e as fontes livres',
    '',
  ].join('\r\n');

/** A nota da libvips (LGPL): o que é, onde está o código-fonte, as versões exatas. */
function libvipsNote(native: string, versions: Record<string, string>): string {
  return [
    `O ${native} traz a libvips ${versions['vips'] ?? '?'} pré-compilada (lib/libvips-42.dll), uma biblioteca DINÂMICA:`,
    'pode ser trocada por outra compilação compatível sem mexer no VNbobo. Ela e várias das bibliotecas dentro dela',
    '(glib, pango, librsvg, fribidi, libheif, libexif, proxy-libintl) são LGPL-3.0-or-later: os textos da LGPL-3.0 e',
    'da GPL-3.0 (que a LGPL incorpora) estão logo abaixo; a licença de cada biblioteca está na tabela do README do',
    'pacote (acima). Código-fonte: https://github.com/libvips/libvips (a libvips) e',
    'https://github.com/lovell/sharp-libvips (como esta compilação foi feita). Versões desta compilação',
    `(app/node_modules/${native}/versions.json):`,
    '',
    ...Object.entries(versions).map(([k, v]) => `  ${k} ${v}`),
  ].join('\n');
}

/** `app/node_modules/THIRD_PARTY.txt`: os pacotes copiados + a nota da libvips + LGPL-3.0 + GPL-3.0. */
function nodeModulesNotice(dirs: readonly string[], nativeDir: string, native: string): string {
  const vf = join(nativeDir, 'versions.json');
  const versions = existsSync(vf) ? (JSON.parse(readFileSync(vf, 'utf8')) as Record<string, string>) : {};
  return renderNotices(packageNotices([], dirs), {
    header: [
      'Licenças do que está em app\\node_modules: o sharp (trata as imagens no editor) com a libvips e as fontes livres.',
      'Cada pacote também traz o próprio arquivo de licença na pasta dele. O VNbobo é MIT (app\\LICENSE).',
    ],
    after: [
      {
        heading: 'libvips e as bibliotecas LGPL dentro dela: código-fonte e versões',
        text: libvipsNote(native, versions),
      },
      {
        heading: 'GNU LESSER GENERAL PUBLIC LICENSE, versão 3 (texto oficial)',
        text: licenseCopyText(GNU_LICENSES.lgpl3),
      },
      { heading: 'GNU GENERAL PUBLIC LICENSE, versão 3 (texto oficial)', text: licenseCopyText(GNU_LICENSES.gpl3) },
    ],
  });
}

/** `app/THIRD_PARTY.txt`: o índice dos avisos + os pacotes de terceiros empacotados no servidor. */
function serverNotice(modules: ReadonlySet<string>): string {
  return renderNotices(packageNotices(modules), {
    header: [
      'Licenças do VNbobo portátil. O VNbobo é software livre (licença MIT, arquivo app\\LICENSE).',
      'Este arquivo traz as licenças do servidor do editor (app\\server.mjs); os outros avisos estão em:',
      '',
      '  node\\LICENSE                      o Node.js (node\\node.exe) e as bibliotecas dele (V8, OpenSSL, ICU, libuv…)',
      '  app\\web\\THIRD_PARTY.txt           o editor (React, Fluent UI, CodeMirror…)',
      '  app\\player\\LICENSES.txt          o player dos jogos (vai também em todo site publicado)',
      '  app\\node_modules\\THIRD_PARTY.txt  o sharp e a libvips (com os textos da LGPL-3.0 e da GPL-3.0) e as fontes',
    ],
  });
}

/** Pasta do player EM DIA (`resolvePlayerDist` do `vnbobo build`), ou `null` sem nenhum player. */
async function freshPlayerDist(log: (m: string) => void): Promise<string | null> {
  const { vnboboPaths, resolvePlayerDist } = await import('@vnbobo/cli/site');
  try {
    const player = await resolvePlayerDist(vnboboPaths(REPO_ROOT), (m) => log(`   ${m.trim()}`));
    if (player.source !== 'packages') log(`   player: ${player.dir} (${player.source})`);
    if (player.note) log(`   (aviso: ${player.note})`);
    return player.dir;
  } catch (e) {
    log(`   (aviso: ${(e as Error).message})`);
    return null;
  }
}

/**
 * Entrada do servidor (gerada): o lançador portátil COM a atualização (U1) + todo `dev/*-route.ts` — a mesma lista do
 * despachante do `dev/project-server.ts` (W14: publicar, prévia, scripts, publicação na internet, importação e
 * atualização).
 */
export function entrySource(): string {
  return updatableEntrySource(EDITOR_DIR); // runUpdatable + dev/*-route.ts
}

export async function buildPortable(opts: PackageOptions = {}): Promise<PackageResult> {
  const log = opts.log ?? ((m: string) => console.log(m));
  const t0 = performance.now();
  const out = resolve(opts.out ?? join(REPO_ROOT, 'local', 'dist', 'vnbobo-editor', 'VNbobo-portatil.zip'));
  const stageRoot = opts.stage ? resolve(opts.stage) : mkdtempSync(join(tmpdir(), 'vnbobo-portatil-'));
  const stage = join(stageRoot, 'VNbobo');
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(join(stage, 'app', 'node_modules'), { recursive: true });
  const { build } = await import('vite');
  const { editorConfig } = await import('../vite.config.ts');

  // 1. o editor (produção, sem mapas)
  log('1/6 editor (build de produção)…');
  const web = editorConfig({ outDir: join(stage, 'app', 'web') });
  await build({
    ...web,
    build: { ...web.build, sourcemap: false },
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  });

  // 2. o servidor empacotado (tudo junto — inclusive o gerador de sites `@vnbobo/cli/site` do Publicar —, menos o
  // sharp, que é nativo, e o Vite, que o build só carrega sob demanda: no pacote o player vem pronto em `app/player`;
  // pedido 2 do E13, W6)
  log('2/6 servidor (empacotado)…');
  const entry = join(stageRoot, 'vnbobo-server-entry.ts');
  writeFileSync(entry, entrySource());
  const serverModules = new Set<string>();
  await build({
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
    publicDir: false,
    plugins: [collectModulesPlugin(serverModules)],
    build: {
      ssr: entry,
      outDir: join(stage, 'app'),
      emptyOutDir: false,
      target: 'node24',
      minify: false,
      sourcemap: false,
      rolldownOptions: {
        external: ['sharp', 'vite'],
        output: {
          format: 'es',
          entryFileNames: 'server.mjs',
          chunkFileNames: 'chunks/[name]-[hash].mjs',
          // sem JSDoc no servidor do portátil: ~110 KB a menos na parte app da atualização; licenças (legal) ficam
          comments: { legal: true, annotation: true, jsdoc: false },
          // W18 (VER-02): só os espaços saem (`SERVER_MINIFY`, o mesmo do pacote com versões)
          minify: SERVER_MINIFY,
        },
      },
    },
    ssr: { noExternal: true, external: ['sharp', 'vite'], target: 'node' },
  } as Parameters<typeof build>[0]);

  // 3. o que não empacota: sharp (nativo) e as fontes livres
  log('3/6 sharp e fontes livres…');
  const nm = join(stage, 'app', 'node_modules');
  const sharpDir = copyPackage('sharp', nm);
  const copiedDirs = [sharpDir];
  const sharpRequire = createRequire(join(sharpDir, 'package.json'));
  const sharpPkg = JSON.parse(readFileSync(join(sharpDir, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  for (const dep of Object.keys(sharpPkg.dependencies ?? {})) copiedDirs.push(copyPackage(dep, nm, sharpRequire));
  for (const dep of ['semver']) {
    // dependências das dependências do sharp que ele carrega em tempo de execução
    if (!existsSync(join(nm, dep))) copiedDirs.push(copyPackage(dep, nm, sharpRequire));
  }
  const native = `@img/sharp-${process.platform}-${process.arch}`;
  const nativeDir = copyPackage(native, nm, sharpRequire);
  copiedDirs.push(nativeDir);
  const fontDirs: string[] = [];
  const fonts = copyFonts(nm, fontDirs);
  // o aviso do que vai em app/node_modules (W15): cada pacote + a tabela da libvips + LGPL-3.0 e GPL-3.0
  writeFileSync(join(nm, 'THIRD_PARTY.txt'), nodeModulesNotice([...copiedDirs, ...fontDirs], nativeDir, native));

  // 4. o player (prévia e publicar) — EM DIA: a mesma escolha do `vnbobo build` (`resolvePlayerDist`, W7): o
  // `packages/player/dist` só quando é mais novo que as fontes; senão um bundle novo em `local/.cache/player`
  log('4/6 player…');
  const playerDist = await freshPlayerDist(log);
  if (playerDist)
    cpSync(playerDist, join(stage, 'app', 'player'), { recursive: true, filter: (p) => !p.endsWith('.map') });
  else log('   (aviso: sem player — rode `npm run build` antes; a prévia no celular e o Publicar precisam dele)');

  // 5. o Node desta máquina + VNbobo.cmd + LEIA-ME
  log('5/6 Node e VNbobo.cmd…');
  mkdirSync(join(stage, 'node'), { recursive: true });
  cpSync(process.execPath, join(stage, 'node', 'node.exe'));
  // o LICENSE oficial do Node.js da MESMA versão (W15): a cópia versionada ou o do lado do node.exe; nenhum = ERRO
  const nodeLicense = nodeLicenseText();
  writeFileSync(join(stage, 'node', 'LICENSE'), nodeLicense.text);
  log(`   node/LICENSE (${process.version}) de ${nodeLicense.from}`);
  writeFileSync(join(stage, 'app', 'THIRD_PARTY.txt'), serverNotice(serverModules));
  writeFileSync(join(stage, 'VNbobo.cmd'), VNBOBO_CMD);
  writeFileSync(join(stage, 'LEIA-ME.txt'), README(new Date().toISOString().slice(0, 10)));
  const guide = join(REPO_ROOT, 'docs', 'COMO_USAR.md');
  if (existsSync(guide)) writeFileSync(join(stage, 'COMO_USAR.txt'), guideForNotepad(readFileSync(guide, 'utf8')));
  else log('   (aviso: docs/COMO_USAR.md não existe — o pacote vai sem o guia)');
  const license = join(REPO_ROOT, 'LICENSE');
  if (existsSync(license)) cpSync(license, join(stage, 'app', 'LICENSE'));

  // as licenças conferidas ANTES do zip (W15): faltou um aviso = falha, nunca um pacote sem ele
  const noticeProblems = portableNoticeProblems(
    (rel) => {
      const p = join(stage, ...rel.split('/'));
      return existsSync(p) ? readFileSync(p, 'utf8') : null;
    },
    { player: Boolean(playerDist) },
  );
  if (noticeProblems.length) throw new Error(`Pacote portátil sem os avisos de licença: ${noticeProblems.join('; ')}.`);
  // W18 (VER-01): o que este pacote põe na raiz de app e node é o que a faxina do 1º pacote com o atualizador sabe
  // apagar (`OLD_LAYOUT`) — arquivo novo ali sem entrar na lista = ~140 MB esquecidos no PC do amigo
  const leftovers = oldLayoutProblems(stage);
  if (leftovers.length)
    throw new Error(
      `Pacote portátil com arquivos que a faxina da atualização não conhece: ${leftovers.join(', ')} (OLD_LAYOUT em launcher/update/layout.ts).`,
    );

  // 6. o zip
  log('6/6 zip…');
  const files: Zippable = {};
  let count = 0;
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const rel = relative(stageRoot, p).split(sep).join('/');
        files[rel] = [new Uint8Array(readFileSync(p)), { level: /\.(woff2|png|webp|jpg)$/i.test(p) ? 0 : 6 }];
        count++;
      }
    }
  };
  walk(stage);
  mkdirSync(dirname(out), { recursive: true });
  const zipped = zipSync(files);
  writeFileSync(out, zipped);
  const parts: Record<string, number> = {
    node: dirBytes(join(stage, 'node')).bytes,
    web: dirBytes(join(stage, 'app', 'web')).bytes,
    server: dirBytes(join(stage, 'app', 'chunks')).bytes + statSync(join(stage, 'app', 'server.mjs')).size,
    sharp: dirBytes(nm).bytes - dirBytes(join(nm, '@fontsource')).bytes,
    fonts: dirBytes(join(nm, '@fontsource')).bytes,
    player: dirBytes(join(stage, 'app', 'player')).bytes,
  };
  if (!opts.stage) rmSync(stageRoot, { recursive: true, force: true });
  else rmSync(entry, { force: true });
  const ms = performance.now() - t0;
  const mb = (b: number): string => `${(b / 1024 / 1024).toFixed(1)} MB`;
  log(`Pacote: ${out}`);
  log(`  zip ${mb(zipped.length)} (${count} arquivos; ${fonts} arquivos de fonte) em ${(ms / 1000).toFixed(1)} s`);
  log(
    `  descompactado: ${Object.entries(parts)
      .map(([k, v]) => `${k} ${mb(v)}`)
      .join(' · ')}`,
  );
  return { zip: out, zipBytes: zipped.length, parts, files: count, ms };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  // versões do portátil (U1): só quem publica o VNbobo, num terminal — nunca um agente (F7_DESENHO §12)
  if (argv.includes('--init-key') || argv.includes('--release')) {
    const { releaseMain } = await import('./release.ts');
    process.exit(await releaseMain(argv));
  }
  const val = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const out = val('--out');
  const stage = val('--stage');
  await buildPortable({ ...(out ? { out } : {}), ...(stage ? { stage } : {}) });
}
