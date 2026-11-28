/**
 * W19 (3ª caça a bugs — conserto do grupo pipeline, 24/10/2026). Projetos SINTÉTICOS (`f7-world.ts`: a fixture
 * `minimal` copiada para uma raiz temporária, player falso) — nada dos jogos.
 *
 * - PPTX-03/12: objeto que cita um arquivo que o navegador não mostra/toca (EMF, WMV…). O build deixava o ARQUIVO de
 *   fora (`report.skipped`) mas a REFERÊNCIA ia para o site: o player pedia `game/media/<id>` (404) — ícone de imagem
 *   quebrada no lugar do EMF, vídeo parado que nunca tocava no lugar do WMV. Agora a versão publicada não cita o que
 *   não foi publicado (`withoutUnpublishedAssets`) e as notas do build dizem o que saiu.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest, MediaObject, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { buildSite, type BuildResult } from '../src/commands/build.ts';
import { createGameMiddleware } from '../src/server-preview.ts';
import { describeUnpublished, unpublishedAssetIds, withoutUnpublishedAssets } from '../src/unpublishable.ts';
import { NOW, cleanupRoots, makeWorld, readJson, type World } from './f7-world.ts';

afterAll(cleanupRoots);

const PNG = 'b0bddbff73a4d537';
const EMF = 'e0e0e0e0e0e0e0e0';
const WMV = 'a5a5a5a5a5a5a5a5';
const MID = 'd1d1d1d1d1d1d1d1';

/** Bytes mínimos com a assinatura real de cada formato (o `sniff` reconhece). */
const EMF_BYTES = (() => {
  const b = new Uint8Array(88);
  b.set([1, 0, 0, 0], 0);
  b.set([0x20, 0x45, 0x4d, 0x46], 40); // " EMF"
  return b;
})();
const ASF_BYTES = new Uint8Array([
  0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0x00, 0xaa, 0x00, 0x62, 0xce, 0x6c, 0, 0, 0, 0,
]);
const MIDI_BYTES = new TextEncoder().encode('MThd\u0000\u0000\u0000\u0006\u0000\u0001');

const box = { x: 10, y: 10, w: 100, h: 80 };
const emfImage: SceneObject = { id: 'demo.s257/90', name: 'Clip-art', kind: 'image', ...box, image: { asset: EMF } };
const wmvVideo: MediaObject = {
  id: 'demo.s257/91',
  name: 'filme antigo',
  kind: 'media',
  ...box,
  media: { asset: WMV, type: 'video' },
  poster: { asset: PNG },
  line: { width: 1, fill: { type: 'solid', color: '#000000' } },
};
const midSound: MediaObject = {
  id: 'demo.s257/92',
  name: 'musiquinha',
  kind: 'media',
  ...box,
  media: { asset: MID, type: 'audio' },
};
const button: SceneObject = {
  id: 'demo.s257/93',
  name: 'Botão',
  kind: 'shape',
  ...box,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FFFFFF' },
  on: {
    click: [
      { do: 'sound', asset: MID },
      { do: 'sound', asset: MID, stopAll: true },
      { do: 'media', target: 'demo.s257/91', op: 'play' },
      { do: 'media', target: 'demo.s257/92', op: 'toggle' },
      { do: 'goto', slide: 'demo.s256' },
    ],
  },
};

function addAssets(w: World): void {
  const p = readJson<Project>(join(w.dir, 'project.json'));
  const entry = (id: string, mime: string, ext: string, bytes: Uint8Array, name: string): void => {
    writeFileSync(join(w.dir, 'assets', `${id}.${ext}`), bytes);
    p.assets[id] = {
      kind: 'other',
      mime,
      file: `assets/${id}.${ext}`,
      bytes: bytes.length,
      originalName: name,
      origin: [{ file: 'fixture.pptx', part: `ppt/media/${name}` }],
    };
  };
  entry(EMF, 'image/emf', 'emf', EMF_BYTES, 'farol.emf');
  entry(WMV, 'video/x-ms-asf', 'asf', ASF_BYTES, 'antigo.wmv');
  entry(MID, 'audio/midi', 'mid', MIDI_BYTES, 'tema.mid');
  writeFileSync(join(w.dir, 'project.json'), JSON.stringify(p));
  const file = join(w.dir, 'chapters/demo/main.json');
  const s = readJson<SectionFile>(file);
  const slide = s.slides.find((x) => x.id === 'demo.s257') as Slide;
  slide.objects.push(
    structuredClone(emfImage),
    structuredClone(wmvVideo),
    structuredClone(midSound),
    structuredClone(button),
  );
  writeFileSync(file, JSON.stringify(s));
}

/** O slide `demo.s257` como foi PUBLICADO (os pedaços de `game/chapters/demo`). */
function publishedSlide(w: World, id: string): Slide {
  const dir = join(w.paths.dist, 'minimal', 'game', 'chapters', 'demo');
  for (const f of readdirSync(dir)) {
    const c = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { slides: Slide[] };
    const s = c.slides.find((x) => x.id === id);
    if (s) return s;
  }
  throw new Error(`slide ${id} não publicado`);
}

const byId = (s: Slide, id: string): SceneObject | undefined => s.objects.find((o) => o.id === id);

describe('W19 PPTX-03/12 — o site publicado não cita arquivo que não foi publicado', { timeout: 60_000 }, () => {
  it('build: EMF vira forma vazia; WMV vira a imagem parada; MIDI some; as ações nesses arquivos saem; notas dizem', async () => {
    const w = makeWorld();
    mkdirSync(join(w.dir, 'assets'), { recursive: true });
    addAssets(w);
    const r: BuildResult = await buildSite('minimal', {
      paths: w.paths,
      playerDist: w.player,
      now: NOW,
      cacheDir: w.cacheDir,
    });
    const manifest = readJson<BuildManifest>(join(w.paths.dist, 'minimal', 'game', 'build.json'));
    for (const id of [EMF, WMV, MID]) expect(manifest.media[id]).toBeUndefined();
    const s = publishedSlide(w, 'demo.s257');
    const text = JSON.stringify(s);
    // sem o conserto: as três referências iam para o site (o player pedia game/media/<id> → 404)
    for (const id of [EMF, WMV, MID]) expect(text).not.toContain(id);
    expect(byId(s, 'demo.s257/90')).toMatchObject({
      kind: 'shape',
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
    });
    expect(byId(s, 'demo.s257/91')).toMatchObject({ kind: 'image', image: { asset: PNG }, line: { width: 1 } });
    expect(byId(s, 'demo.s257/91')).not.toHaveProperty('media');
    expect(byId(s, 'demo.s257/92')).toMatchObject({ kind: 'shape', fill: { type: 'none' } });
    expect(byId(s, 'demo.s257/93')?.on?.click).toEqual([
      { do: 'sound', stopAll: true },
      { do: 'goto', slide: 'demo.s256' },
    ]);
    const note = r.notes.find((n) => /fora da versão publicada \(o projeto não muda; troque o arquivo/.test(n));
    expect(note).toMatch(/^7 referência\(s\)/);
    expect(note).toContain('«Clip-art»');
    expect(note).toContain('«filme antigo»');
    // o PROJETO não muda
    const own = readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json'));
    expect(JSON.stringify(own)).toContain(EMF);
  });

  it('withoutUnpublishedAssets: sem nada fora do site devolve os mesmos objetos (nada copiado)', () => {
    const w = makeWorld();
    const p = readJson<Project>(join(w.dir, 'project.json'));
    const s = [readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json'))];
    const r = withoutUnpublishedAssets(p, s, new Set());
    expect(r.project).toBe(p);
    expect(r.sections[0]).toBe(s[0]);
    expect(r.items).toEqual([]);
    const other = withoutUnpublishedAssets(p, s, new Set([EMF]));
    expect(other.sections[0]).toBe(s[0]); // a seção não cita o EMF: não é copiada
  });

  it('preenchimentos de imagem (forma, fundo, trecho de texto), som de transição, layouts e personagens', () => {
    const w = makeWorld();
    const p = readJson<Project>(join(w.dir, 'project.json'));
    const sec = readJson<SectionFile>(join(w.dir, 'chapters/demo/main.json'));
    const slide = sec.slides[1] as Slide;
    slide.background = { type: 'image', image: { asset: EMF }, mode: 'stretch' };
    slide.transition = { type: 'fade', ms: 300, sound: { asset: MID } } as NonNullable<Slide['transition']>;
    slide.objects.push({
      id: 'demo.s257/95',
      name: 'Faixa',
      kind: 'shape',
      ...box,
      geometry: { preset: 'rect' },
      fill: { type: 'image', image: { asset: EMF }, mode: 'stretch' },
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [
          {
            runs: [
              {
                text: 'oi',
                font: 'Arimo',
                size: 12,
                color: '#000000',
                fill: { type: 'image', image: { asset: EMF }, mode: 'stretch' },
              },
            ],
          },
        ],
      },
    } as SceneObject);
    p.layouts = [{ id: 'cena', name: 'Cena', objects: [structuredClone(emfImage)] }] as NonNullable<Project['layouts']>;
    p.characters = [
      { id: 'ana', name: 'Ana', icon: EMF, sprites: { feliz: PNG, triste: EMF } },
    ] as Project['characters'];
    const r = withoutUnpublishedAssets(p, [sec], new Set([EMF, MID]));
    const out = r.sections[0]?.slides[1] as Slide;
    expect(out.background).toEqual({ type: 'none' });
    expect(out.transition).toEqual({ type: 'fade', ms: 300 });
    const faixa = out.objects.find((o) => o.id === 'demo.s257/95');
    expect(faixa).toMatchObject({ kind: 'shape', fill: { type: 'none' } });
    expect(JSON.stringify(faixa)).not.toContain(EMF);
    expect(r.project.layouts?.[0]?.objects?.[0]).toMatchObject({ kind: 'shape', fill: { type: 'none' } });
    expect(r.project.characters[0]).toEqual({ id: 'ana', name: 'Ana', sprites: { feliz: PNG } });
    // o original não muda
    expect(JSON.stringify(sec)).toContain(EMF);
    expect(p.characters[0]?.icon).toBe(EMF);
    expect(r.items.map((i) => i.what).sort()).toEqual(
      ['character.icon:ana', 'character.sprite:ana:triste', 'fill', 'fill', 'fill', 'image', 'transition'].sort(),
    );
    expect(describeUnpublished({ slide: 'demo.s257', name: 'Faixa', what: 'image', asset: EMF })).toContain(
      'o lugar fica vazio',
    );
  });

  it('unpublishedAssetIds: só o asset INTEIRO fora (uma variante que falhou não conta; o que tem arquivo publicado também não)', () => {
    expect(
      unpublishedAssetIds({
        report: {
          skipped: [{ asset: EMF }, { asset: PNG, key: `${PNG}-abc` }, { asset: WMV }, { asset: MID }],
        },
        images: { [`${PNG}-def`]: {} },
        media: { [MID]: {} },
      }),
    ).toEqual(new Set([EMF, WMV]));
  });
});

describe('W19 PPTX-03/12 — a prévia da CLI mostra o que vai ser publicado', { timeout: 60_000 }, () => {
  it('GET /game/chapters/…: o EMF vira forma vazia e o WMV a imagem parada, como no build', async () => {
    const w = makeWorld();
    mkdirSync(join(w.dir, 'assets'), { recursive: true });
    addAssets(w);
    const mw = createGameMiddleware({ projectDir: w.dir, cacheDir: w.cacheDir, workDir: join(w.root, 'previa') });
    const server = createServer((req, res) => mw(req, res, () => res.writeHead(404).end('next')));
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const build = (await (await fetch(`${url}/game/build.json`)).json()) as BuildManifest;
      const files = Object.values(build.sections).flat();
      let slide: Slide | undefined;
      for (const f of files) {
        const c = (await (await fetch(`${url}/game/${f}`)).json()) as { slides: Slide[] };
        slide ??= c.slides.find((x) => x.id === 'demo.s257');
      }
      // sem o conserto: os objetos iam crus (a prévia pedia o arquivo que o navegador não mostra)
      expect(byId(slide as Slide, 'demo.s257/90')).toMatchObject({ kind: 'shape', fill: { type: 'none' } });
      expect(byId(slide as Slide, 'demo.s257/91')).toMatchObject({ kind: 'image', image: { asset: PNG } });
      for (const id of [EMF, WMV, MID]) expect(JSON.stringify(slide)).not.toContain(id);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((ok) => server.close(() => ok()));
    }
  });
});
