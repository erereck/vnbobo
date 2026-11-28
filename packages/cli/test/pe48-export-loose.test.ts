/**
 * Depois da F8 (PE48, trilha PACKER) — `vnbobo export --itch --agrupar-midia` num projeto com camada de VN: o retrato
 * e a pose que as falas mostram vão para os pacotes (o slide RESOLVIDO), a pose que nenhuma fala usa fica solta e o
 * resumo diz "Imagens soltas: N (X) — motivo: n". Projeto SINTÉTICO (a fixture `minimal` + o layout `fala` da fixture
 * `vn`, personagem `ana`, imagens geradas aqui).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { unzipSync } from 'fflate';
import { mediaPackIssues, type BuildManifest } from '@vnbobo/format';
import { PACK_READER_MARKER } from '@vnbobo/deploy';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { exportCommand, looseLine } from '../src/commands/export.ts';
import { NOW, capture, cleanupRoots, makeWorld, type World } from './f7-world.ts';

vi.setConfig({ testTimeout: 180_000 });
afterAll(cleanupRoots);

const build = (w: World) => ({ paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });
const VN = resolve(import.meta.dirname, '../../format/fixtures/vn/project.json');
const ICON = 'c0de0000000000a1';
const FELIZ = 'c0de0000000000a2';
const TRISTE = 'c0de0000000000a3';

/** PNG sintético (cor sólida) gerado aqui. */
async function png(r: number, g: number, b: number): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  return sharp({ create: { width: 32, height: 32, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
}

async function vnWorld(): Promise<World> {
  const w = makeWorld();
  writeFileSync(join(w.player, 'assets', 'leitor-pe48.js'), `const leitor = "${PACK_READER_MARKER}";`);
  const p = JSON.parse(readFileSync(join(w.dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(VN, 'utf8'));
  p.layouts = vn.layouts.filter((l: { id: string }) => l.id === 'fala');
  for (const [id, rgb] of [
    [ICON, [200, 40, 40]],
    [FELIZ, [40, 200, 40]],
    [TRISTE, [40, 40, 200]],
  ] as const) {
    const data = await png(rgb[0], rgb[1], rgb[2]);
    writeFileSync(join(w.dir, 'assets', `${id}.png`), data);
    p.assets[id] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${id}.png`,
      bytes: data.length,
      w: 32,
      h: 32,
      hasAlpha: false,
      originalName: `pose-${id}.png`,
      origin: [],
    };
  }
  p.characters = [
    { id: 'ana', name: 'Ana', color: '#D2486C', icon: ICON, sprites: { feliz: FELIZ, triste: TRISTE }, side: 'left' },
  ];
  const fala = (id: string, expression?: string) => ({
    id,
    hidden: false,
    kind: 'dialogue',
    background: { type: 'solid', color: '#335577' },
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    layout: 'fala',
    line: { speaker: 'ana', runs: [{ text: 'Fala sintética.' }], ...(expression ? { expression } : {}) },
  });
  mkdirSync(join(w.dir, 'chapters', 'cap1'), { recursive: true });
  writeFileSync(
    join(w.dir, 'chapters', 'cap1', 'main.json'),
    JSON.stringify({
      format: 'novelo/1',
      chapter: 'cap1',
      section: 'main',
      slides: [fala('cap1.s1'), fala('cap1.s2', 'feliz')],
    }),
  );
  p.chapters.push({
    id: 'cap1',
    title: 'Capítulo 1',
    start: 'cap1.s1',
    kind: 'story',
    onEnd: 'endShow',
    sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap1/main.json', slides: ['cap1.s1', 'cap1.s2'] }],
  });
  writeFileSync(join(w.dir, 'project.json'), JSON.stringify(p));
  return w;
}

describe('vnbobo export --itch: imagens de personagem nos pacotes e as soltas no resumo (PE48)', () => {
  it('retrato e pose das falas AGRUPADOS; a pose sem fala solta; o resumo lista as soltas por motivo', async () => {
    const w = await vnWorld();
    const out = join(w.root, 'itch.zip');
    const io = capture();
    const code = await exportCommand('minimal', io, { kind: 'itch-zip', out, packMedia: 'always', build: build(w) });
    expect(code, io.text()).toBe(0);
    const z = unzipSync(readFileSync(out));
    const bj = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
    expect(mediaPackIssues(bj)).toEqual([]);
    expect(bj.images[ICON]?.pack, 'retrato da fala').toBeDefined();
    expect(bj.images[FELIZ]?.pack, 'pose da fala').toBeDefined();
    expect(bj.images[TRISTE]?.pack, 'pose sem fala').toBeUndefined();
    expect(z[`game/${bj.images[TRISTE]?.file}`]).toBeDefined();
    const text = io.text();
    expect(text).toMatch(/Imagens agrupadas: \d+ arquivo\(s\) em \d+ pacote\(s\)/);
    // soltas: a pose sem fala e a imagem da fixture que o capítulo `demo` E o layout `fala` (cap1) usam — sozinha no
    // grupo dos dois capítulos (PE49: "compartilhada")
    expect(text).toMatch(/^Imagens soltas: 2 \([^)]+\) — compartilhada: 1, fora-dos-slides: 1\.$/m);
    // a ordem da linha: depois da do agrupamento
    expect(text.indexOf('Imagens soltas')).toBeGreaterThan(text.indexOf('Imagens agrupadas'));
  });

  it('looseLine: motivos na ordem, total e a volta ao 1º capítulo; sem o campo = nada', () => {
    expect(
      looseLine({
        loose: [
          { reason: 'grande', files: 2, bytes: 2_500_000 },
          { reason: 'tema', files: 3, bytes: 30_000 },
        ],
        demotedFiles: 4,
      }),
    ).toBe(
      'Imagens soltas: 5 (2,5 MB) — grande: 2, tema: 3. 4 imagem(ns) de vários capítulos foram para o pacote do 1º capítulo que as usa (para caber no limite).',
    );
    expect(looseLine({ loose: [], demotedFiles: 0 })).toBe('Imagens soltas: 0 (0 B).');
    expect(looseLine({ loose: null, demotedFiles: 0 })).toBeNull();
  });
});
