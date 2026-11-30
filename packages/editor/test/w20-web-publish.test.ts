// @vitest-environment node
/**
 * W20 — o Publicar no NAVEGADOR (`src/publish/web/site.ts`) contra o `vnbobo build` (docs/W20_EDITOR_WEB.md §7 item
 * 7): o MESMO projeto sintético pelos dois → `game/project.json`, os pedaços (`game/chapters/…`) e `game/data/…` iguais
 * BYTE A BYTE; o `build.json` igual fora de `images/media/thumbs/totalBytes/builtAt/engine`; o `fonts.css` igual. E as
 * regras próprias do caminho web: recusa de projeto com scripts, pacote do itch.io (sem kit, licenças juntas), o zip
 * determinístico. Projetos SINTÉTICOS: a fixture `minimal` do formato (+ uma tabela) e o modelo "Novela visual".
 */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { buildSite, vnboboPaths } from '@vnbobo/cli/site';
import { sniff } from '@vnbobo/assets/sniff';
import { WEB_FONTS } from '@vnbobo/fonts';
import { fontFaceCss, locateFontFiles } from '@vnbobo/fonts/node';
import {
  ENGINE_ACCEPT,
  migrateBundle,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import {
  buildWebSite,
  SCRIPTS_REFUSED_TEXT,
  sitePackage,
  WebPublishRefused,
  type ImageEncoder,
  type PlayerFile,
  type SiteFontsIndex,
} from '../src/publish/web/site.ts';
import { zipSite } from '../src/publish/web/zip.ts';
import { newProjectFiles } from '../src/io/templates.ts';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const FIXTURE = join(REPO, 'packages', 'format', 'fixtures', 'minimal');
const NOW = new Date('2026-11-30T12:00:00.000Z');
const roots: string[] = [];
afterAll(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function walk(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(dir, r));
    else out.push(r);
  }
  return out.sort();
}

/** Player falso (o que o build precisa: marcador do head, manifest, sw.js com precache). */
function fakePlayer(root: string): string {
  const dir = join(root, 'player-dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head (substituído)-->\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n  <link rel="manifest" href="./manifest.webmanifest"></head>\n  <body><div id="app"></div></body>\n</html>\n`,
  );
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("player");\n');
  writeFileSync(join(dir, 'LICENSES.txt'), 'licenças do player\n');
  writeFileSync(
    join(dir, 'manifest.webmanifest'),
    JSON.stringify({ name: 'VNbobo', short_name: 'VNbobo', start_url: './', display: 'fullscreen', icons: [] }),
  );
  writeFileSync(
    join(dir, 'sw.js'),
    `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"manifest.webmanifest",revision:"${'b'.repeat(32)}"},{url:"index.html",revision:"${'a'.repeat(32)}"}],{})});\n`,
  );
  return dir;
}

/** O índice de fontes que `scripts/build-site.ts` publica (o mesmo código, sobre o `@vnbobo/fonts/node`). */
function nodeFontsIndex(): { index: SiteFontsIndex; read(file: string): Promise<Uint8Array> } {
  const paths = new Map<string, string>();
  const faces: Record<string, { files: string[]; css: string; license: string }> = {};
  for (const [family, info] of Object.entries(WEB_FONTS))
    for (const weight of info.weights)
      for (const style of info.italic ? (['normal', 'italic'] as const) : (['normal'] as const)) {
        const files = locateFontFiles({ family, weight, style });
        if (!files.length) continue;
        const license = `LICENSE-${basename(dirname(files[0]!.licensePath))}.txt`;
        paths.set(license, files[0]!.licensePath);
        for (const f of files) paths.set(basename(f.path), f.path);
        faces[`${family}|${weight}|${style}`] = {
          files: files.map((f) => basename(f.path)),
          css: fontFaceCss(files, (f) => basename(f.path)),
          license,
        };
      }
  return {
    index: { faces },
    read: async (name) => new Uint8Array(readFileSync(paths.get(name) as string)),
  };
}

/** Imagens como estão (a regra de conteúdo é a mesma; os bytes de mídia podem diferir do sharp). */
const asIs: ImageEncoder = async (job) => {
  const s = sniff(job.bytes);
  if (!s || s.kind !== 'image') return null;
  return { data: job.bytes, mime: s.mime, ext: s.ext };
};

/** Lê o projeto GRAVADO como o Publicar no navegador lê (`readSaved`: migração + validação). */
function loadSaved(dir: string): { project: Project; sections: SectionFile[] } {
  const raw = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = raw.chapters.flatMap((c) => c.sections.map((s) => s.file));
  const migrated = migrateBundle(
    raw,
    files.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as unknown),
  );
  const pv = validateProject(migrated.project, ENGINE_ACCEPT);
  if (!pv.ok) throw new Error(JSON.stringify(pv.errors.slice(0, 3)));
  return {
    project: pv.value,
    sections: migrated.sections.map((s) => {
      const v = validateSectionFile(s, ENGINE_ACCEPT);
      if (!v.ok) throw new Error(JSON.stringify(v.errors.slice(0, 3)));
      return v.value;
    }),
  };
}

function playerFiles(dir: string): PlayerFile[] {
  return walk(dir).map((p) => ({ path: p, data: new Uint8Array(readFileSync(join(dir, p))) }));
}

interface Pair {
  cli: string;
  web: Map<string, Uint8Array>;
  manifest: Record<string, unknown>;
}

async function bothWays(id: string, write: (dir: string) => void): Promise<Pair> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-w20-pub-'));
  roots.push(root);
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, id);
  mkdirSync(dir, { recursive: true });
  write(dir);
  const player = fakePlayer(root);
  const r = await buildSite(id, { paths, playerDist: player, now: () => NOW, cacheDir: join(root, 'cache') });
  const saved = loadSaved(dir);
  const site = await buildWebSite({
    project: saved.project,
    sections: saved.sections,
    readFile: async (p) => {
      try {
        return new Uint8Array(readFileSync(join(dir, p)));
      } catch {
        return null;
      }
    },
    player: playerFiles(player),
    fonts: nodeFontsIndex(),
    encodeImage: asIs,
    now: NOW,
  });
  return { cli: r.outDir, web: site.files, manifest: site.manifest as unknown as Record<string, unknown> };
}

function expectSameJson(p: Pair): void {
  const cliGame = walk(join(p.cli, 'game')).map((f) => `game/${f}`);
  const pick = (f: string): boolean =>
    f === 'game/project.json' ||
    f.startsWith('game/chapters/') ||
    f.startsWith('game/data/') ||
    f === 'game/fonts/fonts.css';
  const cliJson = cliGame.filter(pick);
  const webJson = [...p.web.keys()].filter(pick).sort();
  expect(webJson).toEqual(cliJson);
  expect(cliJson.length).toBeGreaterThan(2);
  for (const f of cliJson) {
    const a = readFileSync(join(p.cli, f));
    const b = Buffer.from(p.web.get(f) as Uint8Array);
    expect(b.equals(a), `${f} igual byte a byte`).toBe(true);
  }
  const cliManifest = JSON.parse(readFileSync(join(p.cli, 'game', 'build.json'), 'utf8')) as Record<string, unknown>;
  const strip = (m: Record<string, unknown>): Record<string, unknown> => {
    const { images: _i, media: _m, thumbs: _t, totalBytes: _b, builtAt: _a, engine: _e, ...rest } = m;
    return rest;
  };
  expect(strip(p.manifest)).toEqual(strip(cliManifest));
  expect(validateBuildManifest(p.manifest).ok).toBe(true);
  // o build.json do web diz o próprio tamanho de game/ (como o build)
  let total = 0;
  for (const [k, v] of p.web) if (k.startsWith('game/')) total += v.byteLength;
  expect(p.manifest['totalBytes']).toBe(total);
}

describe('W20 — Publicar no navegador = os mesmos JSON do vnbobo build', () => {
  it('fixture minimal do formato + uma tabela: project.json, pedaços, data/ e fonts.css byte a byte', async () => {
    const pair = await bothWays('minimal', (dir) => {
      cpSync(FIXTURE, dir, { recursive: true });
      const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      p.tables = [{ id: 'cartas', file: 'data/cartas.json', key: 'key', description: 'cartas sintéticas' }];
      writeFileSync(join(dir, 'project.json'), JSON.stringify(p, null, 2));
      mkdirSync(join(dir, 'data'), { recursive: true });
      writeFileSync(join(dir, 'data', 'cartas.json'), JSON.stringify([{ key: 'a', nome: 'Carta A' }], null, 2));
    });
    expectSameJson(pair);
    expect(pair.web.has('game/data/cartas.json')).toBe(true);
    expect(pair.web.has('index.html') && pair.web.has('sw.js') && pair.web.has('LICENSES.txt')).toBe(true);
  }, 120_000);

  it('o modelo "Novela visual" (falas vinculadas, layout, F5): os mesmos JSON', async () => {
    let n = 0;
    const files = newProjectFiles('novela-visual', {
      id: 'novela',
      title: 'Novela W20',
      newUlid: () => `01J${String(++n).padStart(23, '0')}`,
    });
    const pair = await bothWays('novela', (dir) => {
      for (const [p, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, p)), { recursive: true });
        writeFileSync(join(dir, p), text);
      }
    });
    expectSameJson(pair);
  }, 120_000);
});

describe('W20 — regras do Publicar no navegador', () => {
  const base = async (mutate?: (p: Project) => void) => {
    const saved = loadSaved(FIXTURE);
    if (mutate) mutate(saved.project);
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-w20-pub-'));
    roots.push(root);
    return buildWebSite({
      project: saved.project,
      sections: saved.sections,
      readFile: async (p) => new Uint8Array(readFileSync(join(FIXTURE, p))),
      player: playerFiles(fakePlayer(root)),
      fonts: nodeFontsIndex(),
      encodeImage: asIs,
      now: NOW,
    });
  };

  it('projeto com scripts: recusa explicada (o navegador não empacota scripts)', async () => {
    await expect(
      base((p) => {
        p.modules = [{ id: 'jogo', entry: 'scripts/jogo.ts' } as never];
      }),
    ).rejects.toThrow(WebPublishRefused);
    await expect(
      base((p) => {
        p.modules = [{ id: 'jogo', entry: 'scripts/jogo.ts' } as never];
      }),
    ).rejects.toThrow(SCRIPTS_REFUSED_TEXT);
  });

  it('pacote do site: com o kit e o PUBLICAR.md; itch.io: sem o kit, licenças das fontes em game/fonts/LICENSES.txt', async () => {
    const site = await base();
    const plain = sitePackage(site, 'site', { title: 'Mínimo' });
    for (const f of ['.nojekyll', '_headers', 'vercel.json', '.github/workflows/deploy.yml', 'PUBLICAR.md'])
      expect(plain.has(f), f).toBe(true);
    const itch = sitePackage(site, 'itch', { title: 'Mínimo' });
    for (const f of ['.nojekyll', '_headers', 'vercel.json', '.github/workflows/deploy.yml', 'PUBLICAR.md'])
      expect(itch.has(f), f).toBe(false);
    const lic = [...site.files.keys()].filter((k) => /^game\/fonts\/LICENSE-/.test(k));
    expect(lic.length).toBeGreaterThan(0);
    expect(itch.has('game/fonts/LICENSES.txt')).toBe(true);
    expect([...itch.keys()].some((k) => /^game\/fonts\/LICENSE-/.test(k))).toBe(false);
    expect(new TextDecoder().decode(itch.get('game/fonts/LICENSES.txt'))).toContain('=====');
  });

  it('o zip é determinístico (mesmos arquivos = mesmos bytes) e abre de volta', async () => {
    const site = await base();
    const files = sitePackage(site, 'site', { title: 'Mínimo' });
    const a = zipSite(files, NOW);
    const b = zipSite(new Map([...files].reverse()), NOW);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const back = unzipSync(a);
    expect(Object.keys(back).sort()).toEqual([...files.keys()].sort());
    expect(
      Buffer.from(back['game/project.json'] as Uint8Array).equals(Buffer.from(files.get('game/project.json')!)),
    ).toBe(true);
  });

  it('imagem que o navegador não mostra (o codificador devolve null): fica fora, com a referência tirada e aviso', async () => {
    const saved = loadSaved(FIXTURE);
    const root = mkdtempSync(join(tmpdir(), 'vnbobo-w20-pub-'));
    roots.push(root);
    const site = await buildWebSite({
      project: saved.project,
      sections: saved.sections,
      readFile: async (p) => new Uint8Array(readFileSync(join(FIXTURE, p))),
      player: playerFiles(fakePlayer(root)),
      fonts: nodeFontsIndex(),
      encodeImage: async () => null,
      now: NOW,
    });
    expect(Object.keys(site.manifest.images)).toEqual([]);
    expect(site.notes.some((n) => n.includes('não publicado'))).toBe(true);
    expect(validateBuildManifest(site.manifest).ok).toBe(true);
  });
});
