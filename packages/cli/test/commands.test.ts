/**
 * Comandos da CLI — dono: T11 CLI (`commands/{import,build,preview,verify,report}.ts`,
 * `src/{config,server}*.ts`). Projetos SINTÉTICOS (cópia da fixture `minimal` do formato numa pasta
 * temporária com o layout `local/`); o player é uma pasta falsa (o bundle real é do T10).
 * Servidores: `commands-server.test.ts`; dados reais (skipIf): `commands-real.test.ts`.
 * O comando `fidelity` é da T12 e é testado em `tools/fidelity`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  sectionChunkIndex,
  validateBuildManifest,
  validateImportReport,
  validateProject,
  validateSectionFile,
  type BuildManifest,
  type ImportReport,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { REPO_ROOT, vnboboPaths, type CliIO, type VnboboPaths } from '../src/index.ts';
import {
  CliError,
  IMPORT_MARKER_FILE,
  UsageError,
  catalogGameOf,
  checkPublishable,
  dirSize,
  findPrivateText,
  isFullSelection,
  loadPatchDir,
  loadProjectDir,
  parseBuildAllow,
  parseOnlySpec,
  readImportMarker,
  resolveImportProfile,
  type ImportMarker,
} from '../src/config.ts';
import {
  assertSafeOutDir,
  buildCommand,
  buildSite,
  chunkSections,
  deployKitFiles,
  gameDescription,
  injectHead,
  publishGuide,
  publishedProject,
  shortName,
  updateSwRevisions,
} from '../src/commands/build.ts';
import {
  authorCover,
  coverCandidates,
  coverSizeOk,
  coverSlideOrder,
  hasCoverContent,
  imageContent,
  loadSharp,
  writeCoverJpeg,
} from '../src/cover.ts';
import { verifyCommand, run as runVerify } from '../src/commands/verify.ts';
import {
  groupVerifyIssues,
  importReportLines,
  readBuildInfo,
  regenerateReport,
  renderCliReportHtml,
} from '../src/commands/report.ts';
import { editorStateOf, importGame, run as runImport } from '../src/commands/import.ts';
import { run as runBuild } from '../src/commands/build.ts';
import { run as runPreview } from '../src/commands/preview.ts';
import { run as runReport } from '../src/commands/report.ts';

const FIXTURE = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
const NOW = (): Date => new Date('2026-10-12T12:00:00.000Z');
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function capture(): CliIO & { text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

/** Raiz temporária com `local/projects/minimal` (cópia da fixture). */
function makeRoot(): { root: string; paths: VnboboPaths; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-cli-'));
  roots.push(root);
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'minimal');
  cpSync(FIXTURE, dir, { recursive: true });
  return { root, paths, dir };
}

const SW = (idx: string, man: string): string =>
  `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"manifest.webmanifest",revision:"${man}"},{url:"index.html",revision:"${idx}"},{url:"assets/index-abc.js",revision:null},{url:"manifest.webmanifest",revision:"${man}"}],{})});\n//# sourceMappingURL=sw.js.map\n`;

/** Player falso com o que o build precisa: marcador do head, manifest, sw.js com precache, um .map privado. */
function fakePlayer(root: string): string {
  const dir = join(root, 'player-dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head (substituído)-->\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n    <link rel="stylesheet" crossorigin href="./assets/index-abc.css">\n  <link rel="manifest" href="./manifest.webmanifest"></head>\n  <body><div id="app"></div></body>\n</html>\n`,
  );
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("player");\n//# sourceMappingURL=index-abc.js.map\n');
  writeFileSync(join(dir, 'assets', 'index-abc.js.map'), '{"sources":["C:/Users/fulano/vnbobo/src/main.ts"]}');
  writeFileSync(join(dir, 'assets', 'index-abc.css'), 'body{margin:0}\n/*# sourceMappingURL=index-abc.css.map */\n');
  writeFileSync(
    join(dir, 'manifest.webmanifest'),
    JSON.stringify({
      name: 'VNbobo',
      short_name: 'VNbobo',
      start_url: './',
      scope: './',
      display: 'fullscreen',
      icons: [],
    }),
  );
  writeFileSync(join(dir, 'sw.js'), SW('a'.repeat(32), 'b'.repeat(32)));
  writeFileSync(join(dir, 'sw.js.map'), '{"sourcesContent":["import x from \'C:/Users/fulano/node_modules/w.mjs\'"]}');
  writeFileSync(join(dir, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  return dir;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

function listAll(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listAll(dir, r));
    else out.push(r);
  }
  return out;
}

/** Relatório de importação mínimo válido (o `import` real grava um destes). */
function minimalReport(): ImportReport {
  return {
    format: 'novelo-import-report/1',
    projectId: 'minimal',
    generatedAt: '2026-10-12T10:00:00.000Z',
    importerVersion: '0.0.0',
    profile: 'generic',
    durationMs: 1,
    sources: [],
    chapters: [],
    warnings: [],
    macros: [],
    unresolved: [],
    fonts: [],
    weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
  };
}

/** Marcador `import/cli.json` como o `import` grava. */
function writeMarker(dir: string, extra: Partial<ImportMarker> = {}): void {
  const m: ImportMarker = {
    format: 'novelo-cli-import/1',
    game: 'minimal',
    importedAt: NOW().toISOString(),
    patchFiles: [],
    ...extra,
  };
  mkdirSync(join(dir, 'import'), { recursive: true });
  writeFileSync(join(dir, IMPORT_MARKER_FILE), JSON.stringify(m));
}

/** Patch válido sobre o slide inicial da fixture. */
const patchDoc = (...ids: string[]): unknown => ({
  format: 'novelo-patches/1',
  patches: ids.map((id) => ({
    id,
    description: 'correção do original',
    target: { kind: 'slide', id: 'demo.s256' },
    ops: [{ op: 'set', path: '/name', value: 'Novo' }],
  })),
});

/**
 * PNG SINTÉTICO: preto liso (a vinheta inicial dos jogos importados) ou "cena" (degradês cruzados
 * de faixa inteira + blocos — entropia e contraste de foto). Nada dos jogos.
 */
async function syntheticPng(w: number, h: number, kind: 'black' | 'scene'): Promise<Buffer> {
  const sharp = loadSharp();
  if (kind === 'black')
    return sharp({ create: { width: w, height: h, channels: 3, background: '#000000' } })
      .png()
      .toBuffer();
  const px = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const block = ((x >> 5) + (y >> 5)) % 2 ? 40 : 0;
      px[i] = Math.floor((x * 255) / w);
      px[i + 1] = (Math.floor((y * 255) / h) + block) & 255;
      px[i + 2] = Math.floor(((x + y) * 255) / (w + h));
    }
  return sharp(px, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

const BLACK_ID = 'c0ffee0000000001';
const SCENE_ID = 'c0ffee0000000002';

/**
 * Como nos jogos reais: o slide INICIAL (`demo.s256`) com fundo PRETO 1920×1080 e o slide seguinte
 * (`demo.s257`, alcançado pelo botão "Começar") com uma cena 1280×720 de fundo (sem `scene` = só o preto).
 */
async function addCoverImages(dir: string, scene = true): Promise<void> {
  const p = readJson<Project>(join(dir, 'project.json'));
  const sec = readJson<SectionFile>(join(dir, 'chapters/demo/main.json'));
  const add = async (id: string, w: number, h: number, kind: 'black' | 'scene'): Promise<void> => {
    const png = await syntheticPng(w, h, kind);
    writeFileSync(join(dir, 'assets', `${id}.png`), png);
    p.assets[id] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${id}.png`,
      bytes: png.length,
      w,
      h,
      hasAlpha: false,
      originalName: `${kind}.png`,
      origin: [],
    };
  };
  await add(BLACK_ID, 1920, 1080, 'black');
  sec.slides[0]!.background = { type: 'image', image: { asset: BLACK_ID }, mode: 'stretch' };
  if (scene) {
    await add(SCENE_ID, 1280, 720, 'scene');
    sec.slides[1]!.background = { type: 'image', image: { asset: SCENE_ID }, mode: 'stretch' };
  }
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
}

/** Catálogo sintético (caminhos que não existem: o build só lê a lista de capítulos). */
function writeCatalog(paths: VnboboPaths, game: string, chapters: string[]): void {
  mkdirSync(paths.local, { recursive: true });
  writeFileSync(
    paths.catalog,
    JSON.stringify({
      [game]: {
        title: 'Demo',
        profile: 'generic',
        sources: chapters.map((c) => ({ chapter: c, file: join(paths.root, 'originais', `${c}.pptm`) })),
      },
    }),
  );
}

// ---------------------------------------------------------------------------

describe('import: --only, perfil, patches (T11)', () => {
  const chapters = ['menu', 'ep1', 'ep2', 'ep3'];

  it('--only: faixas, continuação, capítulo inteiro, separadores', () => {
    expect(parseOnlySpec('ep3:1-5', chapters)).toEqual({ ep3: [1, 2, 3, 4, 5] });
    expect(parseOnlySpec('ep3:1-3,7,9-10', chapters)).toEqual({ ep3: [1, 2, 3, 7, 9, 10] });
    const all = parseOnlySpec('ep3:2;menu ep1:4', chapters);
    expect(all).toEqual({ ep3: [2], menu: undefined, ep1: [4] });
    expect('menu' in all).toBe(true); // presente = importado (inteiro)
    expect(parseOnlySpec('ep2:', chapters)).toEqual({ ep2: undefined });
    expect(parseOnlySpec('ep1:3,1-2,2', chapters)).toEqual({ ep1: [1, 2, 3] });
  });

  it('--only: erros de uso com mensagem clara', () => {
    expect(() => parseOnlySpec('', chapters)).toThrow(UsageError);
    expect(() => parseOnlySpec('ep9:1-3', chapters)).toThrow(/ep9.*não está no catálogo/);
    expect(() => parseOnlySpec('ep3:5-2', chapters)).toThrow(/faixa inválida/);
    expect(() => parseOnlySpec('ep3:0', chapters)).toThrow(/faixa inválida/);
    expect(() => parseOnlySpec('12', chapters)).toThrow(/não é capítulo/);
    expect(() => parseOnlySpec('ep3:a-b', chapters)).toThrow(/faixa inválida/);
  });

  it('perfil embutido ou arquivo (relativo à pasta do catálogo), sempre validado', () => {
    const { root } = makeRoot();
    expect(resolveImportProfile('generic', root).profile.id).toBe('generic');
    const prof = resolveImportProfile('generic', root).profile;
    writeFileSync(join(root, 'meu-perfil.json'), JSON.stringify({ ...prof, id: 'meu' }));
    const r = resolveImportProfile('meu-perfil.json', root);
    expect(r.profile.id).toBe('meu');
    expect(r.from).toBe(join(root, 'meu-perfil.json'));
    writeFileSync(join(root, 'ruim.json'), JSON.stringify({ format: 'novelo-profile/1', id: 'x' }));
    expect(() => resolveImportProfile('ruim.json', root)).toThrow(CliError);
    expect(() => resolveImportProfile('nao-existe.json', root)).toThrow(/nem arquivo existente/);
  });

  it('patches: ordem do nome, validação com o NOME do arquivo, ID repetido entre arquivos', () => {
    const { root } = makeRoot();
    const dir = join(root, 'patches');
    expect(loadPatchDir(dir)).toEqual({ files: [], patchFiles: [], count: 0 });
    mkdirSync(dir);
    const patch = (id: string): unknown => ({
      id,
      description: 'x',
      target: { kind: 'slide', id: 'demo.s256' },
      ops: [{ op: 'set', path: '/name', value: 'Novo' }],
    });
    writeFileSync(join(dir, 'b.json'), JSON.stringify({ format: 'novelo-patches/1', patches: [patch('p2')] }));
    writeFileSync(
      join(dir, 'a.json'),
      JSON.stringify({ format: 'novelo-patches/1', patches: [patch('p1'), patch('p3')] }),
    );
    writeFileSync(join(dir, 'leia.txt'), 'não é patch');
    const ok = loadPatchDir(dir);
    expect(ok.files).toEqual(['a.json', 'b.json']);
    expect(ok.count).toBe(3);
    writeFileSync(join(dir, 'c.json'), JSON.stringify({ format: 'novelo-patches/1', patches: [{ id: 'p4' }] }));
    writeFileSync(join(dir, 'd.json'), '{ quebrado');
    writeFileSync(join(dir, 'e.json'), JSON.stringify({ format: 'novelo-patches/1', patches: [patch('p1')] }));
    try {
      loadPatchDir(dir);
      expect.unreachable();
    } catch (e) {
      const issues = (e as CliError).issues.join('\n');
      expect(issues).toMatch(/patches\/c\.json: /);
      expect(issues).toMatch(/patches\/d\.json: JSON inválido/);
      expect(issues).toMatch(/patches\/e\.json: patch "p1" repetido \(já definido em patches\/a\.json\)/);
    }
  });

  it('uso errado → código 2', async () => {
    const io = capture();
    expect(await runImport([], {}, io)).toBe(2);
    expect(await runBuild(['a', 'b'], {}, io)).toBe(2);
    expect(await runVerify([], {}, io)).toBe(2);
    expect(await runReport([], {}, io)).toBe(2);
    expect(await runPreview([], {}, io)).toBe(2);
    expect(await runPreview(['x'], { port: 'abc' }, io)).toBe(2);
  });

  it('--only com TODOS os capítulos inteiros = completa; marcador; jogo de uma pasta .parcial', () => {
    expect(isFullSelection(parseOnlySpec('menu;ep1;ep2;ep3', chapters), chapters)).toBe(true);
    expect(isFullSelection(parseOnlySpec('menu;ep1;ep2;ep3:1-5', chapters), chapters)).toBe(false);
    expect(isFullSelection(parseOnlySpec('ep3', chapters), chapters)).toBe(false);
    const { dir } = makeRoot();
    expect(readImportMarker(dir)).toBeUndefined();
    writeMarker(dir, { game: 'demo', only: 'demo:1-2', selection: { demo: [1, 2] } });
    expect(readImportMarker(dir)?.only).toBe('demo:1-2');
    expect(catalogGameOf('x.parcial', readImportMarker(dir))).toBe('demo');
    expect(catalogGameOf('subteste.parcial', undefined)).toBe('subteste');
    expect(catalogGameOf('subteste', undefined)).toBe('subteste');
    writeFileSync(join(dir, IMPORT_MARKER_FILE), '{"format":"outro"}');
    expect(() => readImportMarker(dir)).toThrow(/reimporte/);
  });

  it('pasta gravada pelo EDITOR (editor.json) não é sobrescrita sem force (EDITOR §8.4)', async () => {
    const { paths } = makeRoot();
    writeCatalog(paths, 'minimal', ['demo']);
    writeFileSync(join(paths.projects, 'minimal', 'editor.json'), '{"editedBy":"novelo-editor","version":1}');
    await expect(importGame('minimal', { paths })).rejects.toThrow(/gravado pelo EDITOR/);
    // estado `owned` (migração concluída) também recusa; `migrating` reimporta (falha adiante só porque o original
    // sintético não existe) e AVISA que editor.json e patches/ ficam (W5, pedido 2 do E02)
    const editorJson = (state: string): void =>
      writeFileSync(
        join(paths.projects, 'minimal', 'editor.json'),
        JSON.stringify({ editedBy: 'novelo-editor', version: 1, uid: '01J0000000000000000000000A', state }),
      );
    editorJson('owned');
    expect(editorStateOf(join(paths.projects, 'minimal'))).toBe('owned');
    await expect(importGame('minimal', { paths })).rejects.toThrow(/gravado pelo EDITOR/);
    editorJson('migrating');
    expect(editorStateOf(join(paths.projects, 'minimal'))).toBe('migrating');
    const logs: string[] = [];
    await expect(importGame('minimal', { paths, log: (m) => logs.push(m) })).rejects.not.toThrow(/gravado pelo EDITOR/);
    expect(logs.some((m) => m.includes('Pasta em migração no editor'))).toBe(true);
    writeFileSync(join(paths.projects, 'minimal', 'editor.json'), '{ quebrado');
    expect(editorStateOf(join(paths.projects, 'minimal'))).toBe('owned');
    expect(editorStateOf(join(paths.projects, 'nada'))).toBeNull();
    await expect(importGame('minimal', { paths })).rejects.toThrow(/gravado pelo EDITOR/);
    // a importação parcial vai para outra pasta: o editor.json da completa não a impede (aqui ela
    // falha adiante só porque o original sintético não existe)
    await expect(importGame('minimal', { paths, only: 'demo:1' })).rejects.not.toThrow(/gravado pelo EDITOR/);
  });

  it('VNBOBO_BUILD_ALLOW: lista, sinônimos em pt-BR, item desconhecido = uso errado', () => {
    expect(parseBuildAllow(undefined)).toEqual([]);
    expect(parseBuildAllow(' parcial, patches ')).toEqual(['partial', 'patches']);
    expect(parseBuildAllow('rascunhos;partial')).toEqual(['drafts', 'partial']);
    expect(() => parseBuildAllow('tudo')).toThrow(UsageError);
    // W19: o erro cita de onde veio o valor (a variável antiga, ou a opção)
    expect(() => parseBuildAllow('tudo')).toThrow(/^VNBOBO_BUILD_ALLOW: "tudo" desconhecido/);
    expect(() => parseBuildAllow('bogus', 'NOVELO_BUILD_ALLOW')).toThrow(/^NOVELO_BUILD_ALLOW: "bogus" desconhecido/);
    expect(() => parseBuildAllow('bogus', '--allow')).toThrow(/^--allow: "bogus" desconhecido/);
  });
});

describe('projeto em pasta e privacidade (T11)', () => {
  it('loadProjectDir: válido; ausente/incompleto/inválido → CliError com o arquivo', () => {
    const { paths, dir } = makeRoot();
    const ok = loadProjectDir(dir);
    expect(ok.project.id).toBe('minimal');
    expect(ok.sections).toHaveLength(1);
    expect(ok.integrityErrors).toEqual([]);
    expect(() => loadProjectDir(join(paths.projects, 'nada'))).toThrow(/vnbobo import/);
    const p = readJson<Project>(join(dir, 'project.json'));
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ ...p, start: 42 }));
    expect(() => loadProjectDir(dir)).toThrow(CliError);
    writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
    rmSync(join(dir, 'chapters/demo/main.json'));
    try {
      loadProjectDir(dir);
      expect.unreachable();
    } catch (e) {
      expect((e as CliError).issues.join()).toMatch(/demo\/main: arquivo ausente/);
    }
  });

  it('referência pendente = erro de INTEGRIDADE (não lança; o build recusa)', () => {
    const { dir } = makeRoot();
    const sec = readJson<SectionFile>(join(dir, 'chapters/demo/main.json'));
    (sec.slides[0] as Slide).onEnter = [{ do: 'goto', slide: 'demo.s999' }];
    writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
    const l = loadProjectDir(dir);
    expect(l.integrityErrors.length).toBeGreaterThan(0);
  });

  it('findPrivateText: pasta de usuário, pasta pessoal, caminhos do catálogo', () => {
    expect(findPrivateText('{"a":"C:\\\\Users\\\\fulano\\\\x.png"}')).toMatch(/usuário/);
    expect(findPrivateText('import "C:/Users/fulano/w.mjs"')).toMatch(/usuário/);
    expect(findPrivateText('/home/fulano/jogo.pptm')).toMatch(/usuário/);
    expect(findPrivateText('D:/Jogos/SUB/x.pptm', ['D:/Jogos/SUB'])).toMatch(/catálogo/);
    expect(findPrivateText('D:\\Jogos\\SUB\\x.pptm', ['D:/Jogos/SUB'])).toMatch(/catálogo/);
    expect(findPrivateText('{"file":"media/abc.webp","url":"https://site/Users/x"}')).toBeNull();
  });
});

describe('build: funções puras (T11)', () => {
  const project = (): Project => readJson<Project>(join(FIXTURE, 'project.json'));

  it('project.json publicado: sem import (F7 B1 — antes: import.sources só com o nome do arquivo)', () => {
    const p = project();
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ chapter: 'demo', file: 'C:\\Users\\fulano\\Jogos\\demo.pptm', bytes: 1 }],
    };
    const pub = publishedProject(p);
    expect(pub.import).toBeUndefined();
    expect(p.import.sources[0]?.file).toContain('Users'); // o original não muda
    expect(validateProject(pub).ok).toBe(true);
    // origem dos assets fora do publicado (o player não lê; ~31 % do project.json do SUB)
    const withOrigin = Object.values(p.assets).filter((a) => a.origin.length || a.originalName);
    expect(withOrigin.length).toBeGreaterThan(0);
    for (const a of Object.values(pub.assets)) {
      expect(a.origin).toEqual([]);
      expect(a.originalName).toBe('');
    }
    expect(Object.values(p.assets).some((a) => a.origin.length > 0)).toBe(true); // o projeto não muda
  });

  it('kit: fonts.css sempre revalida (woff2 com 1 dia); guia com VNBOBO_SITE_URL e SITE_DIR certo', () => {
    const kit = deployKitFiles();
    expect(kit['_headers']).toContain('/game/fonts/fonts.css\n  Cache-Control: no-cache');
    expect(kit['_headers']).toContain('/game/fonts/*.woff2\n  Cache-Control: public, max-age=86400');
    expect(kit['_headers']).not.toMatch(/\/game\/fonts\/\*\n/);
    const vercel = JSON.parse(kit['vercel.json']!) as { headers: { source: string; headers: { value: string }[] }[] };
    const rule = (src: string): string | undefined => vercel.headers.find((h) => h.source === src)?.headers[0]?.value;
    expect(rule('/game/fonts/fonts.css')).toBe('no-cache');
    expect(rule('/game/fonts/(.*\\.woff2)')).toBe('public, max-age=86400');
    expect(rule('/game/fonts/(.*)')).toBeUndefined();
    const yml = kit['.github/workflows/deploy.yml']!;
    expect(yml).toMatch(/SÓ roda fluxos de \.github\/workflows\/ na raiz/);
    expect(yml).toMatch(/SITE_DIR: \.\s+com uma pasta por jogo/);
    expect(yml).not.toMatch(/mude SITE_DIR/);
    const guide = publishGuide(project(), 'minimal', undefined);
    expect(guide).toMatch(/VNBOBO_SITE_URL/);
    expect(guide).toMatch(/NÃO tinha o endereço final/);
    expect(guide).toMatch(/RAIZ do\s+repositório/);
    // W7 (pedidos do GUIDE): servidor local só no loopback; 1º push antes do Pages; fluxo desligado no privado
    expect(guide).toContain('py -m http.server -d <esta pasta> --bind 127.0.0.1');
    expect(guide).toMatch(/Run workflow/);
    expect(guide).toMatch(/Disable workflow/);
    expect(publishGuide(project(), 'minimal', 'https://x.github.io/r/')).toContain('`https://x.github.io/r/`');
    // "Atualizar": pedaços/build.json têm nome FIXO — o guia não promete que versões nunca se misturam
    expect(guide).not.toMatch(/nunca\s+misturam/);
    expect(guide).toMatch(/nome\s+FIXO/);
    expect(guide).toMatch(/recarregar a página/);
    expect(guide).toMatch(/até 10 minutos/);
  });

  it('pedaços: posições [k·n, (k+1)·n) de Section.slides = sectionChunkIndex', () => {
    const p = project();
    const sec = readJson<SectionFile>(join(FIXTURE, 'chapters/demo/main.json'));
    const r = chunkSections(p, [sec], 3);
    // F7 B1: o nome leva o hash do conteúdo publicado (`<seção>.<n>.<hash8>.json`)
    expect(r.sections['demo/main']).toHaveLength(2);
    r.sections['demo/main']!.forEach((f, k) =>
      expect(f).toMatch(new RegExp(`^chapters/demo/main\\.${k}\\.[0-9a-f]{8}\\.json$`)),
    );
    const section = p.chapters[0]!.sections[0]!;
    for (const [k, c] of r.chunks.entries()) {
      expect(validateSectionFile(c.doc).ok).toBe(true);
      for (const s of c.doc.slides) expect(sectionChunkIndex(section, s.id, 3)).toBe(k);
    }
    // ordem do project.json manda, mesmo com o arquivo em outra ordem
    const shuffled = { ...sec, slides: [...sec.slides].reverse() };
    expect(chunkSections(p, [shuffled], 50).chunks[0]!.doc.slides.map((s) => s.id)).toEqual(section.slides);
    // slide listado e ausente do arquivo → erro claro
    expect(() => chunkSections(p, [{ ...sec, slides: sec.slides.slice(1) }], 50)).toThrow(/ausente do arquivo/);
  });

  it('head: título, descrição, Open Graph; sem marcador → nota', () => {
    const p = project();
    const notes: string[] = [];
    const html = injectHead(
      '<html lang="en"><head><title>VNbobo</title><!--vnbobo:head x--></head></html>',
      p,
      '<meta name="x" />',
      notes,
    );
    expect(html).toContain('<title>Projeto mínimo (fixture)</title>');
    expect(html).toContain('<meta name="x" />');
    expect(html).toContain('<html lang="pt-BR"');
    expect(notes).toEqual([]);
    injectHead('<html><head></head></html>', p, '<meta />', notes);
    expect(notes[0]).toMatch(/marcador/);
    expect(gameDescription(p)).toMatch(/^Projeto mínimo \(fixture\)\. Jogue/);
    // F8.09 (pedido 4): capítulo bloqueado (`unlockWhen`) não aparece na descrição gerada
    const c0 = p.chapters[0]!;
    const two = {
      ...p,
      chapters: [
        c0,
        { ...c0, id: 'c2', title: 'Aberto Qy' },
        { ...c0, id: 'zz', title: 'Lacrado Qz', unlockWhen: 'false' },
      ],
    };
    expect(gameDescription(two)).toContain('Aberto Qy');
    expect(gameDescription(two)).not.toContain('Lacrado Qz');
    // descrição do autor (Project.description, T13) vence a gerada; cortada no limite
    expect(gameDescription({ ...p, description: '  Uma história curta.  ' })).toBe('Uma história curta.');
    expect(gameDescription({ ...p, description: 'x'.repeat(500) }).length).toBeLessThanOrEqual(500);
    expect(gameDescription({ ...p, description: 'x'.repeat(500) }).endsWith('…')).toBe(true);
  });

  it('nome curto do ícone (≤ 12, sem cortar no meio da palavra)', () => {
    expect(shortName('SUB TESTE()')).toBe('SUB TESTE()');
    expect(shortName('Salve a Pátria')).toBe('Salve');
    expect(shortName('JANTAR')).toBe('JANTAR');
    expect(shortName('Supercalifragilístico')).toBe('Supercalifra');
    expect(shortName('Um Dia de Chuva Forte')).toBe('Um Dia'); // não termina em "de"
  });

  it('sw.js: revisão do precache dos arquivos reescritos (todas as ocorrências)', () => {
    const r = updateSwRevisions(SW('1'.repeat(32), '2'.repeat(32)), {
      'index.html': 'f'.repeat(32),
      'manifest.webmanifest': 'e'.repeat(32),
    });
    expect(r.updated).toBe(3);
    expect(r.text).toContain(`{url:"index.html",revision:"${'f'.repeat(32)}"}`);
    expect(r.text).not.toContain('2'.repeat(32));
    expect(updateSwRevisions('nada', { 'index.html': 'f' }).updated).toBe(0);
  });

  it('pasta de saída: recusa raiz, repositório fora de local/, projeto, pasta não vazia sem build', () => {
    const { root, paths, dir } = makeRoot();
    const refuse = (out: string, re: RegExp): void => expect(() => assertSafeOutDir(out, paths, dir, [])).toThrow(re);
    refuse(root, /raiz do repositório/);
    refuse(join(root, '..'), /raiz do repositório/);
    refuse(join(root, 'packages', 'x'), /só em local/);
    refuse(join(paths.local, 'projects', 'outro'), /local\/dist/);
    expect(() => assertSafeOutDir(join(paths.dist, 'novo'), paths, dir, [])).not.toThrow();
    const dirty = join(paths.dist, 'sujo');
    mkdirSync(dirty, { recursive: true });
    writeFileSync(join(dirty, 'importante.txt'), 'x');
    refuse(dirty, /não vazia/);
    mkdirSync(join(dirty, 'game'));
    writeFileSync(join(dirty, 'game', 'build.json'), '{}');
    expect(() => assertSafeOutDir(dirty, paths, dir, [])).not.toThrow();
    const orig = mkdtempSync(join(tmpdir(), 'vnbobo-orig-'));
    roots.push(orig);
    expect(() => assertSafeOutDir(join(orig, 'site'), paths, dir, [orig])).toThrow(/original/);
    expect(() => assertSafeOutDir(join(orig, '..'), paths, dir, [orig])).toThrow(CliError); // contém o original
    expect(() => assertSafeOutDir(resolve('/'), paths, dir, [])).toThrow(/raiz de um disco/);
  });
});

describe('capa da prévia de link (T11)', { timeout: 60_000 }, () => {
  const project = (): Project => readJson<Project>(join(FIXTURE, 'project.json'));
  const section = (): SectionFile => readJson<SectionFile>(join(FIXTURE, 'chapters/demo/main.json'));
  const built = (file: string, w: number, h: number, bytes: number) => ({ file, mime: 'image/webp', bytes, w, h });

  it('ordem dos slides = a que o jogador vê (busca em largura a partir do início)', () => {
    const order = coverSlideOrder(project(), [section()]).map((s) => s.id);
    expect(order[0]).toBe('demo.s256');
    expect(order[1]).toBe('demo.s257'); // botão "Começar" → goto
    expect(new Set(order).size).toBe(order.length);
    expect(coverSlideOrder(project(), [section()], 1).map((s) => s.id)).toEqual(['demo.s256']);
  });

  it('candidatas: grandes e horizontais, ordem dos slides, mais bytes primeiro no slide, cada arquivo uma vez', () => {
    expect(coverSizeOk({ w: 1920, h: 1080 })).toBe(true);
    expect(coverSizeOk({ w: 600, h: 315 })).toBe(true);
    expect(coverSizeOk({ w: 77, h: 77 })).toBe(false); // logotipo
    expect(coverSizeOk({ w: 936, h: 1535 })).toBe(false); // personagem em pé (retrato)
    expect(coverSizeOk({ w: 1000, h: 300 })).toBe(false); // faixa baixa demais
    const img = (asset: string) => ({ asset });
    const slides: Slide[] = [
      {
        ...section().slides[0]!,
        id: 'a',
        background: { type: 'image', image: img('a000000000000001'), mode: 'stretch' },
      },
      {
        ...section().slides[0]!,
        id: 'b',
        background: { type: 'image', image: img('a000000000000002'), mode: 'stretch' },
        objects: [
          {
            ...(section().slides[0]!.objects[0] as Extract<Slide['objects'][number], { kind: 'image' }>),
            image: img('a000000000000003'),
          },
          {
            ...(section().slides[0]!.objects[0] as Extract<Slide['objects'][number], { kind: 'image' }>),
            image: img('a000000000000001'),
          },
        ],
      },
    ];
    const images = {
      a000000000000001: built('media/preto.webp', 1920, 1080, 3_800),
      a000000000000002: built('media/fundo.webp', 1920, 1080, 90_000),
      a000000000000003: built('media/foto.webp', 1200, 675, 150_000),
    };
    const c = coverCandidates(slides, images);
    // slide a primeiro (mesmo sendo a pior); no b, a de MAIS bytes antes; o preto repetido não volta
    expect(c.map((x) => [x.slide, x.image.file])).toEqual([
      ['a', 'media/preto.webp'],
      ['b', 'media/foto.webp'],
      ['b', 'media/fundo.webp'],
    ]);
    // escolha do autor (Project.cover, T13): imagem → a variante sem operações (ou a maior variante dela);
    // slide → a maior imagem publicada dele; nada publicado → heurística (null)
    const sf: SectionFile = { ...section(), slides };
    const withCover = (cover: Project['cover']): Project => ({ ...project(), ...(cover ? { cover } : {}) });
    expect(authorCover(withCover(undefined), [sf], images)).toBeNull();
    expect(authorCover(withCover({ image: 'a000000000000002' }), [sf], images)?.image.file).toBe('media/fundo.webp');
    expect(
      authorCover(withCover({ image: 'a000000000000009' }), [sf], {
        ...images,
        'a000000000000009-1111111111111111': built('media/v1.webp', 800, 450, 10),
        'a000000000000009-2222222222222222': built('media/v2.webp', 800, 450, 20),
      })?.image.file,
    ).toBe('media/v2.webp');
    expect(authorCover(withCover({ slide: 'b' }), [sf], images)?.image.file).toBe('media/fundo.webp'); // empate em área: a 1ª
    expect(authorCover(withCover({ slide: 'zz', image: 'ffffffffffffffff' }), [sf], images)).toBeNull();
  });

  it('conteúdo: preto, degradê e logo sobre fundo liso NÃO; cena SIM (valores medidos nos jogos reais)', async () => {
    expect(hasCoverContent({ entropy: 0, stdev: 0, opaque: true })).toBe(false); // vinheta preta
    expect(hasCoverContent({ entropy: 3.75, stdev: 12.4, opaque: true })).toBe(false); // degradê prateado
    expect(hasCoverContent({ entropy: 4.73, stdev: 28, opaque: true })).toBe(false); // logotipo sobre branco
    expect(hasCoverContent({ entropy: 6.86, stdev: 43.2, opaque: true })).toBe(true); // fundo do menu (mar)
    expect(hasCoverContent({ entropy: 7.5, stdev: 80, opaque: false })).toBe(false); // recorte com transparência
    const { root } = makeRoot();
    writeFileSync(join(root, 'preto.png'), await syntheticPng(1920, 1080, 'black'));
    writeFileSync(join(root, 'cena.png'), await syntheticPng(1280, 720, 'scene'));
    const black = await imageContent(join(root, 'preto.png'));
    expect([black.entropy, black.stdev]).toEqual([0, 0]);
    expect(hasCoverContent(black)).toBe(false);
    expect(hasCoverContent(await imageContent(join(root, 'cena.png')))).toBe(true);
  });

  it('JPEG 1200×630 com recorte central; imagem menor NÃO é ampliada; nome pelo conteúdo', async () => {
    const { root } = makeRoot();
    writeFileSync(join(root, 'cena.png'), await syntheticPng(1280, 720, 'scene'));
    writeFileSync(join(root, 'pequena.png'), await syntheticPng(800, 450, 'scene'));
    const a = await writeCoverJpeg(join(root, 'cena.png'), root);
    expect([a.w, a.h, a.mime]).toEqual([1200, 630, 'image/jpeg']);
    expect(a.file).toMatch(/^cover\.[0-9a-f]{8}\.jpg$/);
    const meta = await loadSharp()(join(root, a.file)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
    expect(readFileSync(join(root, a.file)).length).toBe(a.bytes);
    expect(a.bytes).toBeLessThanOrEqual(300_000);
    const b = await writeCoverJpeg(join(root, 'pequena.png'), root);
    expect([b.w, b.h]).toEqual([800, 420]);
    expect((await writeCoverJpeg(join(root, 'cena.png'), root)).file).toBe(a.file); // reprodutível
  });

  it('build: só a vinheta preta (ou imagens pequenas) → SEM og:image e nota; nunca um retângulo preto', async () => {
    const { root, paths, dir } = makeRoot();
    await addCoverImages(dir, false);
    const r = await buildSite('minimal', { paths, playerDist: fakePlayer(root), now: NOW });
    expect(r.cover.cover).toBeUndefined();
    expect(r.cover.examined).toBe(1); // o preto 1920×1080 foi olhado e recusado; o 4×4 nem candidato é
    const html = readFileSync(join(r.outDir, 'index.html'), 'utf8');
    expect(html).not.toContain('og:image');
    expect(html).toContain('name="twitter:card" content="summary"');
    expect(r.notes.join('\n')).toMatch(/sem capa para a prévia de link: nenhuma imagem com conteúdo/);
    expect(r.notes.join('\n')).not.toMatch(/og:image RELATIVA/);
    expect(listAll(join(r.outDir, 'game')).filter((f) => f.startsWith('cover.'))).toEqual([]);
  });
});

describe('relatório da importação no terminal (T11)', () => {
  it('patches: resumo E linhas de detalhe em pt-BR (aplicado / PERDIDO / pulado)', () => {
    const rep = minimalReport();
    rep.patches = [
      { id: 'p1', status: 'applied' },
      { id: 'p2', status: 'lost', detail: 'alvo inexistente' },
      { id: 'p3', status: 'skipped', detail: 'fora da faixa' },
    ];
    const lines = importReportLines(rep);
    expect(lines).toContain('Patches: 1 aplicado(s), 1 PERDIDO(S), 1 pulado(s)');
    expect(lines).toContain('  PERDIDO: p2 — alvo inexistente');
    expect(lines).toContain('  pulado: p3 — fora da faixa');
    expect(lines.join('\n')).not.toMatch(/\b(lost|skipped|applied)\b/);
  });
});

// Builds de verdade (sharp + escrita em disco): ~2 s cada sozinhos, bem mais com o portão em
// paralelo e a importação real (skipIf) disputando a CPU.
describe('build do projeto sintético (T11)', { timeout: 60_000 }, () => {
  it('gera index.html + game/ (project.json, pedaços, build.json válido), kit e relatório; sem .map nem caminho local', async () => {
    const { root, paths, dir } = makeRoot();
    mkdirSync(join(dir, 'import'));
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(minimalReport()));
    await addCoverImages(dir);
    const player = fakePlayer(root);
    const r = await buildSite('minimal', {
      paths,
      playerDist: player,
      now: NOW,
      cacheDir: join(paths.cache, 'assets'),
    });
    const out = join(paths.dist, 'minimal');
    expect(r.outDir).toBe(out);
    const files = listAll(out);
    expect(files).toEqual(
      expect.arrayContaining([
        'index.html',
        'assets/index-abc.js',
        'manifest.webmanifest',
        'sw.js',
        'game/project.json',
        'game/build.json',
        expect.stringMatching(/^game\/chapters\/demo\/main\.0\.[0-9a-f]{8}\.json$/), // F7 B1: hash no nome
        'game/fonts/fonts.css',
        '.nojekyll',
        '.github/workflows/deploy.yml',
        'vercel.json',
        '_headers',
        'PUBLICAR.md',
      ]),
    );
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([]);
    for (const f of files.filter((x) => /\.(js|css|html|json|md|yml)$/.test(x)))
      expect(findPrivateText(readFileSync(join(out, f), 'utf8')), f).toBeNull();
    expect(readFileSync(join(out, 'assets/index-abc.js'), 'utf8')).not.toContain('sourceMappingURL');

    // manifesto: válido, pedaços, totalBytes = game/ inteiro
    const manifest = readJson<BuildManifest>(join(out, 'game/build.json'));
    expect(validateBuildManifest(manifest).ok).toBe(true);
    expect(manifest.builtAt).toBe(NOW().toISOString());
    expect(manifest.sections).toEqual({
      'demo/main': [expect.stringMatching(/^chapters\/demo\/main\.0\.[0-9a-f]{8}\.json$/)],
    });
    expect(manifest.chunkSlides).toBe(50);
    expect(manifest.fontsCss).toBe('fonts/fonts.css');
    const imgKeys = Object.keys(manifest.images);
    expect(imgKeys.length).toBeGreaterThan(0);
    for (const b of Object.values(manifest.images)) expect(existsSync(join(out, 'game', b.file))).toBe(true);
    const gameBytes = listAll(join(out, 'game')).reduce((n, f) => n + readFileSync(join(out, 'game', f)).length, 0);
    expect(manifest.totalBytes).toBe(gameBytes);

    // project.json publicado válido; pedaço válido e SEM origin de objeto nem origin.raw de slide
    expect(validateProject(readJson(join(out, 'game/project.json'))).ok).toBe(true);
    const chunk = readJson<SectionFile>(join(out, 'game', manifest.sections['demo/main']![0]!));
    expect(validateSectionFile(chunk).ok).toBe(true);
    expect(chunk.slides.map((s) => s.id)).toEqual(['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']);
    expect(JSON.stringify(chunk.slides.flatMap((s) => s.objects))).not.toContain('"origin"');
    expect(chunk.slides[0]?.origin).toBeUndefined(); // F7 B1: a do slide também sai (levava o nome do original)
    expect(readFileSync(join(out, 'game/project.json'), 'utf8')).not.toContain('\n'); // minificado

    // index.html, manifesto do PWA, revisões do service worker
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain('<title>Projeto mínimo (fixture)</title>');
    expect(html).toContain('property="og:title"');
    // capa: NÃO a vinheta preta do slide inicial, e sim a cena do slide seguinte, em JPEG 1200×630
    expect(r.cover.cover?.slide).toBe('demo.s257');
    const coverFile = r.cover.cover?.file ?? '';
    expect(coverFile).toMatch(/^cover\.[0-9a-f]{8}\.jpg$/);
    expect(html).toContain(`property="og:image" content="./game/${coverFile}"`);
    expect(html).toContain('property="og:image:type" content="image/jpeg"');
    expect(html).toContain('property="og:image:width" content="1200"');
    expect(html).toContain('property="og:image:height" content="630"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect([...readFileSync(join(out, 'game', coverFile)).subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(html).not.toContain('vnbobo:head');
    const wm = readJson<Record<string, unknown>>(join(out, 'manifest.webmanifest'));
    expect(wm['name']).toBe('Projeto mínimo (fixture)');
    expect(wm['orientation']).toBe('landscape');
    const sw = readFileSync(join(out, 'sw.js'), 'utf8');
    const md5 = (f: string): string =>
      createHash('md5')
        .update(readFileSync(join(out, f)))
        .digest('hex');
    expect(sw).toContain(`{url:"index.html",revision:"${md5('index.html')}"}`);
    expect(sw).toContain(`{url:"manifest.webmanifest",revision:"${md5('manifest.webmanifest')}"}`);
    expect(sw).not.toContain('sourceMappingURL');

    // relatório do projeto: peso publicado e fluxo
    const rep = readJson<ImportReport>(join(dir, 'import/report.json'));
    expect(validateImportReport(rep).ok).toBe(true);
    expect(rep.weight.builtBytes).toBe(r.weights.site);
    expect(rep.flow?.reachable).toBeGreaterThan(0);
    expect(readFileSync(join(dir, 'import/report.html'), 'utf8')).toContain('Build publicado');

    // números do resultado
    expect(r.chunks).toBe(1);
    expect(r.weights.boot).toBeGreaterThan(0);
    expect(r.weights.bootGzip).toBeLessThan(r.weights.boot);
    expect(r.notes.join()).toMatch(/mapa\(s\) de fonte/);
    expect(r.player.source).toBe('override');
    expect(r.reportUpdated).toBe(true);
    expect(r.publish.blockers).toEqual([]);
    // sem endereço público: og:image relativa + nota que ensina o VNBOBO_SITE_URL
    expect(r.siteUrl).toBeUndefined();
    expect(r.notes.join('\n')).toMatch(/og:image RELATIVA.*VNBOBO_SITE_URL/);
    // project.json publicado sem a origem dos assets (válido mesmo assim)
    const pub = readJson<Project>(join(out, 'game/project.json'));
    for (const a of Object.values(pub.assets)) expect([a.origin, a.originalName]).toEqual([[], '']);
    // a pasta temporária da montagem não sobra
    expect(readdirSync(paths.dist).filter((n) => n.includes('vnbobo-tmp'))).toEqual([]);
  });

  it('rebuild na mesma pasta: limpa o velho, mantém .git/CNAME e o kit personalizado; atualiza kit de padrão antigo', async () => {
    const { root, paths, dir } = makeRoot();
    await addCoverImages(dir);
    const player = fakePlayer(root);
    await buildSite('minimal', { paths, playerDist: player, now: NOW });
    const out = join(paths.dist, 'minimal');
    writeFileSync(join(out, 'CNAME'), 'jogo.example.com');
    mkdirSync(join(out, '.git'));
    writeFileSync(join(out, '.git', 'HEAD'), 'ref: refs/heads/main');
    writeFileSync(join(out, '.git', 'pesado.pack'), Buffer.alloc(50_000));
    writeFileSync(join(out, 'vercel.json'), '{"meu":true}');
    // `_headers` como a versão anterior do build gerava (fonts.css com 1 dia): padrão velho → atualiza
    const oldHeaders = [
      '# Cabeçalhos de cache (Cloudflare Pages / Netlify). Nomes com hash são imutáveis.',
      '/assets/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      '/game/media/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      '/game/fonts/*',
      '  Cache-Control: public, max-age=86400',
      '/sw.js',
      '  Cache-Control: no-cache',
      '',
    ].join('\n');
    expect(createHash('md5').update(oldHeaders).digest('hex')).toBe('2c72562ae17a6e4678931250be0a35fb');
    writeFileSync(join(out, '_headers'), oldHeaders);
    writeFileSync(join(out, 'velho.js'), 'x');
    mkdirSync(join(out, 'game', 'lixo'));
    writeFileSync(join(out, 'game', 'chapters', 'demo', 'main.7.json'), '{}');
    // sobra de um build interrompido (processo que não existe mais) é apagada; a de outro jogo fica
    const stale = join(paths.dist, '.minimal.vnbobo-tmp-999999');
    const other = join(paths.dist, '.outro.vnbobo-tmp-999999');
    mkdirSync(join(stale, 'game'), { recursive: true });
    mkdirSync(other, { recursive: true });
    const r = await buildSite('minimal', { paths, playerDist: player, now: NOW });
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(other)).toBe(true);
    expect(existsSync(join(out, 'CNAME'))).toBe(true);
    expect(existsSync(join(out, '.git', 'HEAD'))).toBe(true);
    expect(readFileSync(join(out, 'vercel.json'), 'utf8')).toBe('{"meu":true}');
    expect(r.notes.join()).toMatch(/vercel\.json diferente\(s\) do padrão — mantido/);
    expect(readFileSync(join(out, '_headers'), 'utf8')).toBe(deployKitFiles()['_headers']);
    expect(existsSync(join(out, 'velho.js'))).toBe(false);
    expect(existsSync(join(out, 'game', 'lixo'))).toBe(false);
    expect(existsSync(join(out, 'game', 'chapters', 'demo', 'main.7.json'))).toBe(false);
    // domínio do CNAME = endereço público do Open Graph (absoluto)
    expect(r.siteUrl).toBe('https://jogo.example.com/');
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    expect(html).toContain('property="og:url" content="https://jogo.example.com/"');
    expect(html).toContain(`property="og:image" content="https://jogo.example.com/game/${r.cover.cover?.file}"`);
    // a capa tem nome pelo conteúdo: rebuild igual = mesmo arquivo (e nenhuma capa velha sobrando)
    expect(listAll(join(out, 'game')).filter((f) => f.startsWith('cover.'))).toEqual([r.cover.cover?.file]);
    // o peso do site não conta o .git (o build e o report medem igual)
    const everything = listAll(out).reduce((n, f) => n + readFileSync(join(out, f)).length, 0);
    const gitBytes = 50_000 + 'ref: refs/heads/main'.length;
    expect(r.weights.site).toBe(everything - gitBytes);
    expect(dirSize(out).bytes).toBe(r.weights.site);
    const info = readBuildInfo(out, paths.root);
    expect(info?.siteBytes).toBe(r.weights.site);
    expect(info?.dir).toBe('local/dist/minimal'); // relativo, sem a pasta do usuário
  });

  it('falha DEPOIS de um build bom (ex. privacidade) deixa o site anterior INTACTO', async () => {
    const { root, paths } = makeRoot();
    const player = fakePlayer(root);
    await buildSite('minimal', { paths, playerDist: player, now: NOW });
    const out = join(paths.dist, 'minimal');
    const before = new Map(listAll(out).map((f) => [f, readFileSync(join(out, f)).toString('base64')]));
    writeFileSync(join(player, 'assets', 'index-abc.js'), 'import "C:/Users/fulano/vnbobo/x.ts";\n');
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: player, now: NOW })).toBe(1);
    expect(io.text()).toMatch(/dados privados/);
    expect(io.text()).toMatch(/local\/dist\/minimal ficou como estava/);
    const after = new Map(listAll(out).map((f) => [f, readFileSync(join(out, f)).toString('base64')]));
    expect(after).toEqual(before);
    expect(readdirSync(paths.dist).filter((n) => n.includes('vnbobo-tmp'))).toEqual([]);
  });

  it('importação PARCIAL (marcador) recusa ANTES de tocar a saída; allow partial publica com nota', async () => {
    const { root, paths, dir } = makeRoot();
    writeMarker(dir, { only: 'demo:1-2', selection: { demo: [1, 2] } });
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root), allow: [] })).toBe(1);
    expect(io.text()).toContain('importação PARCIAL (--only demo:1-2 (2 slide(s) de demo))');
    expect(io.text()).toContain('VNBOBO_BUILD_ALLOW=partial');
    expect(existsSync(join(paths.dist, 'minimal'))).toBe(false);
    const r = await buildSite('minimal', { paths, playerDist: fakePlayer(root), allow: ['partial'] });
    expect(r.notes.join('\n')).toMatch(/PUBLICADO MESMO ASSIM \(allow partial\): importação PARCIAL/);
  });

  it('capítulo do catálogo ausente do projeto IMPORTADO = parcial (mesmo sem marcador); --keep-drafts recusa', async () => {
    const { root, paths, dir } = makeRoot();
    const p = readJson<Project>(join(dir, 'project.json'));
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ chapter: 'demo', file: 'demo.pptm', bytes: 1 }],
    };
    writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
    writeCatalog(paths, 'minimal', ['demo', 'ep2']);
    const check = checkPublishable(dir, 'minimal', p, paths);
    expect(check.blockers.map((b) => [b.kind, b.message])).toEqual([
      ['partial', 'capítulo(s) do catálogo ausente(s) do projeto: ep2 (importação parcial?)'],
    ]);
    writeCatalog(paths, 'minimal', ['demo']);
    writeMarker(dir, { keepDrafts: true });
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root), allow: [] })).toBe(1);
    expect(io.text()).toMatch(/--keep-drafts: rascunhos ocultos inalcançáveis/);
    expect(io.text()).toContain('VNBOBO_BUILD_ALLOW=drafts');
  });

  it('patches obrigatórios (DECISOES #10): perdido, pulado ou não aplicado RECUSA; todos aplicados publica', async () => {
    const { root, paths, dir } = makeRoot();
    const p = readJson<Project>(join(dir, 'project.json'));
    mkdirSync(join(dir, 'patches'));
    writeFileSync(join(dir, 'patches', 'correcoes.json'), JSON.stringify(patchDoc('p1', 'p2', 'p3')));
    // sem relatório: não dá para conferir
    expect(checkPublishable(dir, 'minimal', p, paths).blockers[0]?.message).toMatch(/nenhum import\/report\.json/);
    const rep = minimalReport();
    rep.patches = [
      { id: 'p1', status: 'applied', detail: 'ok' },
      { id: 'p2', status: 'lost', detail: 'alvo inexistente' },
    ];
    mkdirSync(join(dir, 'import'), { recursive: true });
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(rep));
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root), allow: [] })).toBe(1);
    const t = io.text();
    expect(t).toMatch(/2 de 3 patch\(es\) obrigatório\(s\) NÃO aplicado\(s\)/);
    expect(t).toContain('p2: PERDIDO — alvo inexistente');
    expect(t).toContain('p3: não aplicado (adicionado depois da importação? reimporte)');
    expect(existsSync(join(paths.dist, 'minimal'))).toBe(false);
    rep.patches = ['p1', 'p2', 'p3'].map((id) => ({ id, status: 'applied' as const }));
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(rep));
    expect(await buildCommand('minimal', capture(), { paths, playerDist: fakePlayer(root), allow: [] })).toBe(0);
  });

  it('--out fora da padrão: o relatório do projeto NÃO muda (era sobrescrito com o peso de outro site)', async () => {
    const { root, paths, dir } = makeRoot();
    mkdirSync(join(dir, 'import'));
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(minimalReport()));
    await addCoverImages(dir);
    const other = join(paths.cache, 'teste-out');
    const r = await buildSite('minimal', { paths, playerDist: fakePlayer(root), out: other, now: NOW });
    expect(r.outDir).toBe(other);
    expect(r.reportUpdated).toBe(false);
    expect(r.notes.join('\n')).toMatch(/relatório do projeto NÃO atualizado/);
    expect(readJson<ImportReport>(join(dir, 'import', 'report.json')).weight.builtBytes).toBeUndefined();
    // e com endereço público explícito: Open Graph absoluto
    const s = await buildSite('minimal', {
      paths,
      playerDist: fakePlayer(root),
      out: other,
      siteUrl: 'https://fulano.github.io/jogo',
    });
    expect(s.siteUrl).toBe('https://fulano.github.io/jogo');
    expect(readFileSync(join(other, 'index.html'), 'utf8')).toContain(
      `property="og:image" content="https://fulano.github.io/jogo/game/${s.cover.cover?.file}"`,
    );
    expect(s.notes.join('\n')).not.toMatch(/og:image RELATIVA/);
  });

  it('seção grande: 120 slides → 3 pedaços de 50, cada slide no pedaço do sectionChunkIndex', async () => {
    const { root, paths, dir } = makeRoot();
    const p = readJson<Project>(join(dir, 'project.json'));
    const ids = Array.from({ length: 120 }, (_, i) => `demo.s${1000 + i}`);
    const slides: Slide[] = ids.map((id, i) => ({
      id,
      hidden: false,
      kind: 'cutscene',
      background: { type: 'solid', color: '#000000' },
      objects: [],
      advance: i === ids.length - 1 ? { onClick: false } : { onClick: false, afterMs: 1000 },
    }));
    p.start = ids[0]!;
    p.chapters[0]!.start = ids[0]!;
    p.chapters[0]!.sections[0]!.slides = ids;
    delete p.chapters[0]!.sections[0]!.hidden;
    writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
    writeFileSync(
      join(dir, 'chapters/demo/main.json'),
      JSON.stringify({ format: 'novelo/1', chapter: 'demo', section: 'main', slides }),
    );
    const r = await buildSite('minimal', { paths, playerDist: fakePlayer(root), now: NOW });
    const files = r.manifest.sections['demo/main']!;
    expect(files).toHaveLength(3);
    files.forEach((f, k) => expect(f).toMatch(new RegExp(`^chapters/demo/main\\.${k}\\.[0-9a-f]{8}\\.json$`)));
    const section = p.chapters[0]!.sections[0]!;
    for (let k = 0; k < 3; k++) {
      const c = readJson<SectionFile>(join(r.outDir, 'game', files[k]!));
      expect(c.slides).toHaveLength(k < 2 ? 50 : 20);
      for (const s of c.slides) expect(sectionChunkIndex(section, s.id, r.manifest.chunkSlides)).toBe(k);
    }
    expect(r.weights.largestChunk.file).toMatch(/main\.[01]\.[0-9a-f]{8}\.json$/);
  });

  it('erro do verificador BLOQUEIA: código 1, erros listados, pasta de saída intocada', async () => {
    const { root, paths, dir } = makeRoot();
    const sec = readJson<SectionFile>(join(dir, 'chapters/demo/main.json'));
    (sec.slides[0]!.objects[0] as { alt?: string }).alt = 'C:\\Users\\fulano\\Fotos\\logo.png';
    writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root) })).toBe(1);
    expect(io.text()).toMatch(/Build recusado/);
    expect(io.text()).toMatch(/privacy\.localPath/);
    expect(io.text()).not.toContain('fulano'); // a mensagem do verificador mascara o usuário
    expect(existsSync(join(paths.dist, 'minimal'))).toBe(false);
  });

  it('erro de integridade (referência pendente) recusa o build', async () => {
    const { root, paths, dir } = makeRoot();
    const sec = readJson<SectionFile>(join(dir, 'chapters/demo/main.json'));
    sec.slides[0]!.onEnter = [{ do: 'goto', slide: 'demo.s999' }];
    writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root) })).toBe(1);
    expect(io.text()).toMatch(/integridade/);
  });

  it('dado privado no site gerado (ex. player com caminho local) recusa e não grava build.json', async () => {
    const { root, paths } = makeRoot();
    const player = fakePlayer(root);
    writeFileSync(join(player, 'assets', 'index-abc.js'), 'import "C:/Users/fulano/vnbobo/x.ts";\n');
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: player })).toBe(1);
    expect(io.text()).toMatch(/dados privados.*\n.*assets\/index-abc\.js: caminho de pasta de usuário/);
    expect(existsSync(join(paths.dist, 'minimal', 'game', 'build.json'))).toBe(false);
    // corrigido o player, o build seguinte na MESMA pasta (interrompida) funciona
    writeFileSync(join(player, 'assets', 'index-abc.js'), 'console.log("ok");\n');
    expect(await buildCommand('minimal', capture(), { paths, playerDist: player })).toBe(0);
    expect(existsSync(join(paths.dist, 'minimal', 'game', 'build.json'))).toBe(true);
  });

  it('saída do terminal: tempos, pesos, pedaços, primeira carga', async () => {
    const { root, paths } = makeRoot();
    const io = capture();
    expect(await buildCommand('minimal', io, { paths, playerDist: fakePlayer(root), now: NOW })).toBe(0);
    const t = io.text();
    expect(t).toMatch(/Site gerado: local\/dist\/minimal/);
    expect(t).toMatch(/tempos: projeto .* verificador .* assets .* player .* dados/);
    expect(t).toMatch(/peso: site .* = player .* \+ imagens .* \+ JSON .* \(gzip/);
    expect(t).toMatch(/seções: 1 pedaços de até 50 slides/);
    expect(t).toMatch(/primeira carga/);
    expect(t).toMatch(/PUBLICAR\.md/);
  });
});

describe('verify e report (T11)', () => {
  it('verify: saída legível, --json e código 1 com erro', async () => {
    const { paths, dir } = makeRoot();
    const io = capture();
    expect(await verifyCommand('minimal', io, { paths, now: NOW })).toBe(0);
    expect(io.text()).toMatch(/Verificador — minimal \(4 slides/);
    expect(io.text()).toMatch(/Fluxo: \d+ alcançáveis/);
    expect(io.text()).toMatch(/Resultado: OK/);
    const j = capture();
    expect(await verifyCommand('minimal', j, { paths, json: true, now: NOW })).toBe(0);
    const parsed = JSON.parse(j.text()) as { ok: boolean; summary: { reachable: number }; issues: unknown[] };
    expect(parsed.ok).toBe(true);
    expect(parsed.summary.reachable).toBeGreaterThan(0);
    const sec = readJson<SectionFile>(join(dir, 'chapters/demo/main.json'));
    (sec.slides[0]!.objects[0] as { alt?: string }).alt = 'C:\\Users\\fulano\\x.png';
    writeFileSync(join(dir, 'chapters/demo/main.json'), JSON.stringify(sec));
    const bad = capture();
    expect(await verifyCommand('minimal', bad, { paths })).toBe(1);
    expect(bad.text()).toMatch(/erro\s+privacy\.localPath/);
    expect(bad.text()).toMatch(/Resultado: BLOQUEADO/);
    const badJson = capture();
    expect(await verifyCommand('minimal', badJson, { paths, json: true })).toBe(1);
    expect(JSON.parse(badJson.text()).ok).toBe(false);
    const missing = capture();
    expect(await verifyCommand('nada', missing, { paths })).toBe(1);
    expect(missing.text()).toMatch(/vnbobo import/);
  });

  it('verify: importação parcial → ATENÇÃO no topo e publish.blocked no JSON (fluxo OK = código 0)', async () => {
    const { paths, dir } = makeRoot();
    writeMarker(dir, { only: 'demo:1-2', selection: { demo: [1, 2] } });
    const io = capture();
    expect(await verifyCommand('minimal', io, { paths, now: NOW })).toBe(0);
    const lines = io.text().split('\n');
    expect(lines[1]).toMatch(/^ATENÇÃO: o build RECUSA publicar — importação PARCIAL/);
    expect(io.text()).toMatch(/Resultado: fluxo OK, mas o build RECUSA publicar/);
    const j = capture();
    expect(await verifyCommand('minimal', j, { paths, json: true, now: NOW })).toBe(0);
    const parsed = JSON.parse(j.text()) as {
      ok: boolean;
      publish: { blocked: boolean; import?: ImportMarker; blockers: { kind: string }[] };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.publish.blocked).toBe(true);
    expect(parsed.publish.import?.only).toBe('demo:1-2');
    expect(parsed.publish.blockers.map((b) => b.kind)).toEqual(['partial']);
  });

  it('grupos: flow.incomplete no topo; severidades misturadas contadas por caso', () => {
    const groups = groupVerifyIssues([
      { code: 'touch.smallTarget', severity: 'warn', message: 'a' },
      { code: 'flow.unreachable', severity: 'warn', message: 'b' },
      { code: 'flow.unreachable', severity: 'info', message: 'c' },
      { code: 'flow.incomplete', severity: 'warn', message: 'd' },
      { code: 'privacy.localPath', severity: 'error', message: 'e' },
    ]);
    expect(groups.map((g) => g.code)).toEqual([
      'flow.incomplete',
      'privacy.localPath',
      'flow.unreachable',
      'touch.smallTarget',
    ]);
    expect(groups[2]?.bySeverity).toEqual({ error: 0, warn: 1, info: 1 });
  });

  it('report junta import/report.json + fluxo + fidelity.json + build → report.json e report.html', async () => {
    const { root, paths, dir } = makeRoot();
    mkdirSync(join(dir, 'import'), { recursive: true });
    const rep = minimalReport();
    rep.warnings = [{ code: 'text.fontSubstituted', severity: 'info', message: 'Comic Sans MS → Comic Relief' }];
    writeFileSync(join(dir, 'import', 'report.json'), JSON.stringify(rep));
    const fid = join(paths.fidelity, 'minimal');
    mkdirSync(fid, { recursive: true });
    writeFileSync(
      join(fid, 'fidelity.json'),
      JSON.stringify({
        generatedAt: NOW().toISOString(),
        mode: 'static',
        meanDiff: 0.031,
        slides: [{ slideId: 'demo.s256', diff: 0.031, diffPixels: 7142 }],
      }),
    );
    writeFileSync(join(fid, 'index.html'), '<html></html>');
    await buildSite('minimal', { paths, playerDist: fakePlayer(root), now: NOW });
    const io = capture();
    const r = await regenerateReport('minimal', io, { paths, now: NOW });
    expect(r.fidelity).toBe(true);
    expect(r.build).toBe(true);
    const saved = readJson<ImportReport>(join(dir, 'import', 'report.json'));
    expect(validateImportReport(saved).ok).toBe(true);
    expect(saved.flow?.generatedAt).toBe(NOW().toISOString());
    expect(saved.fidelity?.meanDiff).toBe(0.031);
    expect(saved.weight.builtBytes).toBeGreaterThan(0);
    const html = readFileSync(join(dir, 'import', 'report.html'), 'utf8');
    expect(html).toContain('Verificador (fluxo e checagens)'); // VERIFY_CODES
    expect(html).toContain('text.fontSubstituted'); // WARNING_CODES (parte do importador)
    expect(html).toContain('Fidelidade visual');
    expect(html).toContain('href="../../../fidelity/minimal/index.html"');
    expect(html).toContain('Build publicado');
    expect(html).toContain('<p class="muted">local/dist/minimal · '); // caminho relativo, sem o usuário
    expect(html).not.toContain(paths.root);
    // projeto parcial: alerta no TOPO do HTML e no terminal
    writeMarker(dir, { only: 'demo:1', selection: { demo: [1] } });
    const io2 = capture();
    const r2 = await regenerateReport('minimal', io2, { paths, now: NOW });
    expect(r2.publish?.blockers.map((b) => b.kind)).toEqual(['partial']);
    const html2 = readFileSync(join(dir, 'import', 'report.html'), 'utf8');
    const alert = html2.indexOf('O build recusa publicar: importação PARCIAL');
    expect(alert).toBeGreaterThan(html2.indexOf('<main>'));
    expect(alert).toBeLessThan(html2.indexOf('<h1>'));
    // sem relatório de importação → erro claro
    rmSync(join(dir, 'import', 'report.json'));
    await expect(regenerateReport('minimal', capture(), { paths })).rejects.toThrow(/vnbobo import/);
  }, 60_000);

  it('HTML: flow.incomplete e build bloqueado viram alertas no TOPO', () => {
    const html = renderCliReportHtml(minimalReport(), {
      verify: {
        summary: { generatedAt: 'x', reachable: 1, unreachable: [], deadEnds: [], deadLinks: [] },
        issues: [
          { code: 'flow.incomplete', severity: 'warn', message: 'limite' },
          { code: 'flow.deadLink', severity: 'error', message: 'goto', slideId: 'demo.s256' },
        ],
      },
    });
    const main = html.indexOf('<main>');
    const alert = html.indexOf('flow.incomplete — o verificador não convergiu');
    const h1 = html.indexOf('<h1>');
    expect(alert).toBeGreaterThan(main);
    expect(alert).toBeLessThan(h1);
    expect(html).toContain('Build bloqueado: 1 erro(s)');
  });
});
