/**
 * W20 — `npm run build:site`: o site do GitHub Pages do repositório público (docs/W20_EDITOR_WEB.md §5), em
 * `dist/site/` (ignorado pelo git e pelo Prettier; `site/` continua só com a fonte versionada):
 *
 *   dist/site/index.html          a página do VNbobo (`site/`), com o botão "Abrir o editor no navegador"
 *   dist/site/editor/             o editor como SITE (`editorConfig({ site: true })`: sem servidor, sem mapas de fonte)
 *   dist/site/editor/player/      o player publicado (sem `*.map`) + `files.json` (tamanho e sha256) — o Publicar do
 *                                 editor monta o site do jogo com estes arquivos, baixados do próprio site do editor
 *   dist/site/editor/fonts/       os `.woff2` (latin + latin-ext) de TODAS as famílias livres do `@vnbobo/fonts`,
 *                                 `fonts.css` (o navegador só baixa a face usada), `index.json` (faces → arquivos +
 *                                 `@font-face` prontos + licença, para o Publicar) e as licenças. Só fontes livres
 *                                 (regra 4: nada da Microsoft/Monotype)
 *
 * Não lê `local/` (regra 2). Termina conferindo: `index.html` do editor existe, nenhum `.map`, nenhum caminho de
 * usuário (`C:\`, `/Users/`, a pasta do repositório) nos textos; imprime os tamanhos (MB por pasta).
 *
 * Uso: `npm run build:site` (opções: `--skip-player` reaproveita `dist/site/editor/player` de antes).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { build } from 'vite';
import { WEB_FONTS, type WebFontFaceSpec } from '@vnbobo/fonts';
import { fontFaceCss, locateFontFiles, type FontFile } from '@vnbobo/fonts/node';
import { playerBuildEnv } from '../packages/cli/src/commands/build.ts';
import { editorConfig } from '../packages/editor/vite.config.ts';

const ROOT = resolve(import.meta.dirname, '..');
const OUT = join(ROOT, 'dist', 'site');
const EDITOR = join(OUT, 'editor');
const PLAYER = join(EDITOR, 'player');
const FONTS = join(EDITOR, 'fonts');
const args = process.argv.slice(2);
const skipPlayer = args.includes('--skip-player');

const mb = (n: number): string => `${(n / 1e6).toFixed(2).replace('.', ',')} MB`;
const sha256 = (d: Uint8Array | string): string => createHash('sha256').update(d).digest('hex');

function walk(dir: string, out: string[] = [], base = dir): string[] {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, e.name);
    if (e.isDirectory()) walk(abs, out, base);
    else out.push(relative(base, abs).split('\\').join('/'));
  }
  return out.sort();
}

const sizeOf = (dir: string): { bytes: number; files: number } => {
  const files = walk(dir);
  return { bytes: files.reduce((n, f) => n + statSync(join(dir, f)).size, 0), files: files.length };
};

/** 1. o player de produção (o MESMO `vite build` do `vnbobo build`: ambiente mínimo, `NODE_ENV=production`). */
async function buildPlayer(tmp: string): Promise<void> {
  const viteBin = join(dirname(createRequire(import.meta.url).resolve('vite/package.json')), 'bin', 'vite.js');
  rmSync(tmp, { recursive: true, force: true });
  const code = await new Promise<number | null>((done) => {
    const child = spawn(
      process.execPath,
      [viteBin, 'build', '--outDir', tmp, '--emptyOutDir', '--logLevel', 'warn', '--configLoader', 'runner'],
      { cwd: join(ROOT, 'packages', 'player'), stdio: 'inherit', env: playerBuildEnv() },
    );
    child.on('close', done);
    child.on('error', () => done(-1));
  });
  if (code !== 0 || !existsSync(join(tmp, 'index.html'))) throw new Error(`vite build do player saiu com ${code}`);
}

/** 3. o player em `editor/player/` sem mapas de fonte + `files.json`. */
function copyPlayer(from: string): { files: number; bytes: number } {
  rmSync(PLAYER, { recursive: true, force: true });
  const list: { path: string; bytes: number; sha256: string }[] = [];
  for (const rel of walk(from)) {
    if (rel.endsWith('.map')) continue;
    let data: Buffer | string = readFileSync(join(from, rel));
    // o comentário `sourceMappingURL` apontaria para um mapa que não vai junto
    if (/\.(?:js|mjs|css)$/.test(rel))
      data = data.toString('utf8').replace(/\n?\/[/*]# sourceMappingURL=\S+?(?: \*\/)?\s*$/, '\n');
    const dest = join(PLAYER, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    const bytes = typeof data === 'string' ? Buffer.byteLength(data) : data.length;
    list.push({ path: rel, bytes, sha256: sha256(data) });
  }
  writeFileSync(join(PLAYER, 'files.json'), `${JSON.stringify({ format: 'vnbobo-player-files/1', files: list })}\n`);
  return { files: list.length, bytes: list.reduce((n, f) => n + f.bytes, 0) };
}

/** 4. as fontes livres (todas as faces de todas as famílias). */
function copyFonts(): { files: number; bytes: number; faces: number } {
  rmSync(FONTS, { recursive: true, force: true });
  mkdirSync(FONTS, { recursive: true });
  const all: FontFile[] = [];
  const faces: Record<string, { files: string[]; css: string; license: string; spdx: string }> = {};
  const licenses = new Map<string, string>();
  for (const [family, info] of Object.entries(WEB_FONTS)) {
    for (const weight of info.weights)
      for (const style of info.italic ? (['normal', 'italic'] as const) : (['normal'] as const)) {
        const spec: WebFontFaceSpec = { family, weight, style };
        const files = locateFontFiles(spec);
        if (!files.length) continue;
        const slug = basename(dirname(files[0]!.licensePath));
        const license = `LICENSE-${slug}.txt`;
        licenses.set(license, files[0]!.licensePath);
        for (const f of files) copyFileSync(f.path, join(FONTS, basename(f.path)));
        all.push(...files);
        faces[`${family}|${weight}|${style}`] = {
          files: files.map((f) => basename(f.path)),
          css: fontFaceCss(files, (f) => basename(f.path)),
          license,
          spdx: info.license,
        };
      }
  }
  for (const [name, path] of licenses) copyFileSync(path, join(FONTS, name));
  writeFileSync(
    join(FONTS, 'fonts.css'),
    `/* Gerado por scripts/build-site.ts: só fontes livres (OFL/Apache) do @vnbobo/fonts. */\n${fontFaceCss(all, (f) => basename(f.path))}\n`,
  );
  writeFileSync(join(FONTS, 'index.json'), `${JSON.stringify({ format: 'vnbobo-site-fonts/1', faces })}\n`);
  const s = sizeOf(FONTS);
  return { ...s, faces: Object.keys(faces).length };
}

/** 6. conferências do fim (privacidade e mapas). */
function check(): string[] {
  const problems: string[] = [];
  if (!existsSync(join(EDITOR, 'index.html'))) problems.push('editor/index.html não existe');
  // a pasta do usuário deste PC e a do repositório, nas grafias de barra (os exemplos "C:\Users\…" da interface não
  // são caminho de ninguém e não contam)
  const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const paths = [ROOT, homedir()].flatMap((p) => [p, p.split('\\').join('/'), p.split('\\').join('\\\\')]);
  const needles = [...new Set(paths)].filter((p) => p.length > 3).map((p) => new RegExp(esc(p), 'i'));
  for (const rel of walk(OUT)) {
    if (rel.endsWith('.map')) problems.push(`mapa de fonte publicado: ${rel}`);
    if (!/\.(?:html|js|mjs|css|json|txt|md|webmanifest|svg)$/.test(rel)) continue;
    const text = readFileSync(join(OUT, rel), 'utf8');
    for (const n of needles) if (n.test(text)) problems.push(`caminho local em ${rel} (${n.source})`);
  }
  return problems;
}

const t0 = performance.now();
const playerTmp = join(OUT, '.player-build');
let reusePlayer = false;
if (skipPlayer && existsSync(join(PLAYER, 'files.json'))) {
  // reaproveita o player de antes (o build do editor apaga a pasta dele: guarda à parte)
  rmSync(playerTmp, { recursive: true, force: true });
  mkdirSync(playerTmp, { recursive: true });
  for (const rel of walk(PLAYER)) {
    if (rel === 'files.json') continue;
    mkdirSync(dirname(join(playerTmp, rel)), { recursive: true });
    copyFileSync(join(PLAYER, rel), join(playerTmp, rel));
  }
  reusePlayer = true;
}
for (const e of existsSync(OUT) ? readdirSync(OUT) : [])
  if (e !== '.player-build') rmSync(join(OUT, e), { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

if (!reusePlayer) {
  console.log('1. player (vite build)…');
  await buildPlayer(playerTmp);
}
console.log('2. editor como site (vite build, site: true)…');
const tEditor = performance.now();
await build({
  ...editorConfig({ site: true, outDir: EDITOR }),
  configFile: false,
  root: join(ROOT, 'packages', 'editor'),
  logLevel: 'warn',
});
const editorMs = performance.now() - tEditor;
console.log('3. player em editor/player/…');
const player = copyPlayer(playerTmp);
rmSync(playerTmp, { recursive: true, force: true });
console.log('4. fontes livres em editor/fonts/…');
const fonts = copyFonts();
console.log('5. página (site/)…');
for (const rel of walk(join(ROOT, 'site'))) {
  mkdirSync(dirname(join(OUT, rel)), { recursive: true });
  copyFileSync(join(ROOT, 'site', rel), join(OUT, rel));
}
const problems = check();
const total = sizeOf(EDITOR);
const editorOnly = total.bytes - player.bytes - fonts.bytes - statSync(join(PLAYER, 'files.json')).size;
console.log(
  [
    '',
    `dist/site/editor: ${mb(total.bytes)} em ${total.files} arquivos`,
    `  editor (JS, CSS, Workers): ${mb(editorOnly)} (vite build ${(editorMs / 1000).toFixed(1)} s)`,
    `  player/: ${mb(player.bytes)} em ${player.files} arquivos`,
    `  fonts/: ${mb(fonts.bytes)} em ${fonts.files} arquivos (${fonts.faces} faces)`,
    `dist/site inteiro: ${mb(sizeOf(OUT).bytes)} — ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  ].join('\n'),
);
if (problems.length) {
  console.error(`\nPROBLEMAS (${problems.length}):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('Conferido: sem mapas de fonte, sem caminhos locais.');
