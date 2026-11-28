/**
 * F8 (pedido 4 da F8.05, pedido 5 da F8.03d) — o build publica as IMAGENS do tema do player e as FAMÍLIAS citadas
 * direto (tema e texto dos slides) que existem em `@vnbobo/fonts`; família fora dele (inclusive da Microsoft) = aviso
 * `text.fontUnknown`, nunca arquivo. Projeto SINTÉTICO (imagens geradas por código, famílias inventadas ou livres).
 */
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WARNING_CODES, type AssetEntry, type PlayerTheme, type Project, type SectionFile } from '@vnbobo/format';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAssets, planImages, variantOnDemand } from '../src/index.ts';
import { withThemeImages } from '../src/build.ts';
import { directFontFamilies, planDirectFamilies } from '../src/fonts.ts';
import { ASSET_PIPELINE_DEFAULTS } from '../src/config.ts';
import { assetEntry, png, slide, syntheticProject } from './helpers.ts';

let root = '';
let projectDir = '';
let project: Project;
let sections: SectionFile[];

const COLORS = {
  bg: '#101820',
  surface: '#1C2A38',
  surfaceRaised: '#26384A',
  text: '#F4F1E8',
  textMuted: '#C9C2B0',
  accent: '#E0A030',
  focus: '#7FD4FF',
  danger: '#FF9A8A',
};

/** O mesmo projeto sem `player.theme`. */
function withoutTheme(p: Project): Project {
  const { theme: _theme, ...player } = p.player;
  return { ...p, player };
}

function textObject(id: string, font: string): unknown {
  return {
    id,
    name: 'texto',
    kind: 'shape',
    x: 10,
    y: 10,
    w: 300,
    h: 60,
    geometry: { preset: 'rect' },
    text: {
      insets: { l: 7, t: 3, r: 7, b: 3 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ runs: [{ text: 'Olá', font, size: 20 }] }],
    },
  };
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'vnbobo-assets-f8-theme-'));
  projectDir = join(root, 'proj');
  await mkdir(join(projectDir, 'assets'), { recursive: true });
  await mkdir(join(projectDir, 'chapters', 'c'), { recursive: true });
  // ruído + gradiente (decodificação de verdade, não cor única)
  const art = (w: number, h: number, k: number): Promise<Uint8Array> =>
    png(w, h, (x, y) => [(x * 7 + y * k) % 256, (y * 5 + ((x * y) % 17)) % 256, (x + y * 3) % 256]);
  const files: Record<string, [Uint8Array, Partial<AssetEntry>]> = {
    // painel do tema que TAMBÉM aparece num slide, só com colorOps (outra chave no plano)
    pnl0000000000000: [await art(600, 400, 3), { w: 600, h: 400 }],
    // botão normal do tema que aparece num slide numa caixa pequena (a chave simples nasceria pequena)
    btn0000000000000: [await art(320, 96, 5), { w: 320, h: 96 }],
    // botão em foco e ícone: só do tema
    btf0000000000000: [await art(320, 96, 11), { w: 320, h: 96 }],
    ico0000000000000: [await art(64, 64, 13), { w: 64, h: 64 }],
    // arte de slide comum
    bkg0000000000000: [await art(800, 450, 2), { w: 800, h: 450 }],
  };
  const assets: Record<string, AssetEntry> = {};
  for (const [id, [bytes, over]] of Object.entries(files)) {
    await writeFile(join(projectDir, 'assets', `${id}.png`), bytes);
    assets[id] = assetEntry(id, { bytes: bytes.length, ...over });
  }
  const s1 = slide('c.s1', [
    { id: 'c.s1/1', name: 'fundo', kind: 'image', x: 0, y: 0, w: 960, h: 540, image: { asset: 'bkg0000000000000' } },
    {
      id: 'c.s1/2',
      name: 'painel tingido',
      kind: 'image',
      x: 0,
      y: 0,
      w: 120,
      h: 80,
      image: { asset: 'pnl0000000000000', colorOps: [{ op: 'grayscale' }] },
    },
    { id: 'c.s1/3', name: 'botão', kind: 'image', x: 0, y: 0, w: 40, h: 12, image: { asset: 'btn0000000000000' } },
    textObject('c.s1/4', 'Archivo Black'),
    textObject('c.s1/5', 'Fonte Inventada Sem Arquivo'),
    textObject('c.s1/6', 'Comic Sans MS'),
  ] as never);
  ({ project, sections } = syntheticProject(assets, [s1]));
  // "Comic Sans MS" do texto tem substituição (como na importação); a do tema NÃO passa por ela
  project.fonts.substitutions = { 'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true } };
  project.player.theme = {
    colors: COLORS,
    fonts: { title: 'chewy', ui: 'Nunito', reading: 'Segoe UI' },
    images: {
      panel: 'pnl0000000000000',
      button: { normal: 'btn0000000000000', focus: 'btf0000000000000' },
      icons: { save: 'ico0000000000000', faltando: 'zzz0000000000000' },
    },
  } satisfies PlayerTheme;
  await writeFile(join(projectDir, 'project.json'), JSON.stringify(project));
  await writeFile(join(projectDir, 'chapters', 'c', 'main.json'), JSON.stringify(sections[0]));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('F8 — imagens do tema no build', () => {
  it('cada imagem do tema sai pela chave simples, com no mínimo o palco inteiro; sem tema o plano é o mesmo', () => {
    const st = ASSET_PIPELINE_DEFAULTS;
    const base = planImages(project, sections, st);
    // antes: o painel só existia com colorOps (chave com hash) e o botão numa caixa de 40×12 pt
    expect(base.requests.some((r) => r.key === 'pnl0000000000000')).toBe(false);
    expect(base.requests.find((r) => r.key === 'btn0000000000000')?.maxPx).toEqual({ w: 80, h: 24 });
    const out = withThemeImages(base, project, st);
    expect(out.theme).toEqual(['btf0000000000000', 'btn0000000000000', 'ico0000000000000', 'pnl0000000000000']);
    const stage = { w: 1920, h: 1080 };
    for (const id of out.theme)
      expect(out.requests.find((r) => r.key === id)).toMatchObject({ asset: id, maxPx: stage });
    // a variante tingida do slide continua lá; o asset inexistente do tema fica de fora
    expect(out.requests.some((r) => r.key.startsWith('pnl0000000000000-'))).toBe(true);
    expect(out.requests.some((r) => r.asset === 'zzz0000000000000')).toBe(false);
    expect(out.requests.map((r) => r.key)).toEqual([...out.requests.map((r) => r.key)].sort());
    // projeto sem tema: o MESMO array (nada muda para quem não tem tema)
    const plain = withoutTheme(project);
    const p0 = planImages(plain, sections, st);
    expect(withThemeImages(p0, plain, st).requests).toBe(p0.requests);
  });

  it('buildAssets publica as imagens do tema (manifest.images[<AssetId>]) e conta à parte; a prévia serve a mesma chave', async () => {
    const gameDir = join(root, 'game-img');
    const cacheDir = join(root, 'cache');
    const out = await buildAssets(project, sections, { projectDir, gameDir, cacheDir, ffmpeg: null });
    for (const id of ['pnl0000000000000', 'btn0000000000000', 'btf0000000000000', 'ico0000000000000']) {
      const f = out.images[id];
      expect(f, id).toBeDefined();
      expect((await readFile(join(gameDir, f?.file ?? ''))).length).toBe(f?.bytes);
    }
    // tamanho natural (o palco não amplia): o botão sai 320×96, não 80×24
    expect(out.images['btn0000000000000']).toMatchObject({ w: 320, h: 96 });
    expect(out.images['pnl0000000000000']).toMatchObject({ w: 600, h: 400 });
    expect(out.report.themeImages).toHaveLength(4);
    const notes = out.report.notes.join(' | ');
    expect(notes).toMatch(/4 imagem\(ns\) do tema do player publicada\(s\)/);
    expect(notes).not.toMatch(/sem uso em slide/);
    const prev = await variantOnDemand(project, 'pnl0000000000000', { projectDir, gameDir, cacheDir });
    expect(prev.mime).toBe('image/webp');
  });
});

describe('F8 — famílias citadas direto (tema, texto) no build', () => {
  it('directFontFamilies/planDirectFamilies: livre do @vnbobo/fonts = publicada; fora = text.fontUnknown', () => {
    const used = directFontFamilies(project, sections);
    expect([...used.values()].map((u) => u.family).sort()).toEqual([
      'Archivo Black',
      'Comic Sans MS',
      'Fonte Inventada Sem Arquivo',
      'Nunito',
      'Segoe UI',
      'chewy',
    ]);
    const plan = planDirectFamilies(project, sections);
    // grafia oficial do pacote (o tema escreveu "chewy")
    expect(Object.keys(plan.direct).sort()).toEqual(['Archivo Black', 'Chewy', 'Nunito']);
    expect(plan.warnings).toEqual([
      { code: 'text.fontUnknown', family: 'Fonte Inventada Sem Arquivo', where: ['text'], proprietary: false },
      { code: 'text.fontUnknown', family: 'Segoe UI', where: ['theme'], proprietary: true },
    ]);
    expect(WARNING_CODES['text.fontUnknown']).toBeDefined();
    // um projeto só com famílias substituídas (o importado de sempre): nada direto, nenhum aviso
    const imported = withoutTheme(project);
    const onlySubs: SectionFile[] = [
      { ...(sections[0] as SectionFile), slides: [slide('c.s1', [textObject('c.s1/1', 'Comic Sans MS')] as never)] },
    ];
    expect(planDirectFamilies(imported, onlySubs)).toEqual({ direct: {}, warnings: [] });
  });

  it('buildAssets: fonts.css com as famílias do tema e do texto; nenhuma da Microsoft; aviso no relatório', async () => {
    const gameDir = join(root, 'game-fonts');
    const out = await buildAssets(project, sections, {
      projectDir,
      gameDir,
      cacheDir: join(root, 'cache'),
      ffmpeg: null,
    });
    const css = await readFile(join(gameDir, 'fonts', 'fonts.css'), 'utf8');
    for (const f of ['Archivo Black', 'Chewy', 'Nunito', 'Comic Relief'])
      expect(css, f).toContain(`font-family: "${f}"`);
    expect(css).not.toMatch(/Segoe|Comic Sans|Inventada/);
    const files = await readdir(join(gameDir, 'fonts'));
    for (const slug of ['chewy', 'nunito', 'archivo-black'])
      expect(
        files.some((f) => f.startsWith(`${slug}-latin-400-normal.`)),
        slug,
      ).toBe(true);
    expect(files).toEqual(expect.arrayContaining(['LICENSE-chewy.txt', 'LICENSE-nunito.txt']));
    expect(files.some((f) => /segoe|comic-sans/i.test(f))).toBe(false);
    // cada url() do CSS tem arquivo
    for (const m of css.matchAll(/url\("([^"]+)"\)/g)) expect(files, m[1]).toContain(m[1]);
    expect(out.report.fontFamilies).toEqual(['Archivo Black', 'Chewy', 'Nunito']);
    expect(out.report.fontWarnings.map((w) => [w.code, w.family])).toEqual([
      ['text.fontUnknown', 'Fonte Inventada Sem Arquivo'],
      ['text.fontUnknown', 'Segoe UI'],
    ]);
    const notes = out.report.notes.join(' | ');
    expect(notes).toMatch(/3 família\(s\) do @vnbobo\/fonts citada\(s\) no tema ou no texto publicada\(s\)/);
    expect(notes).toMatch(/text\.fontUnknown: 2 família\(s\) .*"Segoe UI" \(Microsoft\/Monotype\)/);
  });

  it('sem tema e sem família direta: o fonts.css sai byte a byte como antes (só as substituições)', async () => {
    const plain = withoutTheme(project);
    const onlySubs: SectionFile[] = [
      { ...(sections[0] as SectionFile), slides: [slide('c.s1', [textObject('c.s1/1', 'Comic Sans MS')] as never)] },
    ];
    const gameDir = join(root, 'game-plain');
    const out = await buildAssets(plain, onlySubs, {
      projectDir,
      gameDir,
      cacheDir: join(root, 'cache'),
      ffmpeg: null,
    });
    const css = await readFile(join(gameDir, 'fonts', 'fonts.css'), 'utf8');
    expect(css.match(/font-family: "([^"]+)"/g)?.map((x) => x.slice(14, -1))).toEqual(
      expect.arrayContaining(['Comic Relief']),
    );
    expect(new Set(css.match(/font-family: "([^"]+)"/g))).toEqual(new Set(['font-family: "Comic Relief"']));
    expect(out.report).toMatchObject({ fontFamilies: [], fontWarnings: [], themeImages: [] });
    expect(out.report.notes.join(' ')).not.toMatch(/tema|text\.fontUnknown/);
  });
});
