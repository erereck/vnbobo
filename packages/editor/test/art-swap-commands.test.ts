// @vitest-environment node
/**
 * A1 — o comando `asset.swapArt` (**Trocar por versões melhores…**): troca a imagem em TODAS as referências numa
 * entrada só (fundo, objeto, preenchimento de forma e de texto, pôster, filho de grupo, "Trocar imagem" das ações,
 * personagens, capa, layouts e — num projeto da F5 — as sobrescritas e os objetos herdados), mantém recorte, cores e
 * transparência, grava o `svg` da versão vetorial, deixa a antiga no manifesto, fica válido e o desfazer devolve
 * igual. Projetos SINTÉTICOS (a fixture do editor e a `vn` do formato).
 */
import {
  collectImageRefs,
  forEachAction,
  type AssetEntry,
  type ImageObject,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { CommandError, runCommand, type CommandContext } from '../src/doc/command.ts';
import { swapArt, swapAssetsIn, type SwapArtArgs } from '../src/doc/commands/art-swap.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { docProblems, IMG, IMG2, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { f5Problems, vnDoc } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
const run = (doc: EditorDoc, args: SwapArtArgs) => runCommand(doc, swapArt, args, ctx());

const NEW = '1111111111111111';
const NEW_SVG = '2222222222222222';
const NEW2 = '3333333333333333';
const entry = (id: string, mime = 'image/png', w = 400, h = 400): AssetEntry => {
  const ext = mime === 'image/svg+xml' ? 'svg' : 'png';
  return {
    kind: 'image',
    mime,
    file: `assets/${id}.${ext}`,
    bytes: 500,
    w,
    h,
    originalName: `${id}.${ext}`,
    origin: [{ file: 'Artes.pptx', part: `ppt/media/${id}.${ext}` }],
  };
};

/** Todas as imagens que o jogo MOSTRA (slides vistos + "Trocar imagem"), na ordem — e a raster das formas à parte. */
function shown(doc: EditorDoc): { refs: string[]; actions: string[]; rasters: string[] } {
  const refs: string[] = [];
  const actions: string[] = [];
  const rasters: string[] = [];
  for (const id of orderedSlideIds(doc.project)) {
    const s = viewSlide(doc, id) as Slide;
    for (const r of collectImageRefs(s)) refs.push(`${id}:${r.asset}${r.svg ? `+${r.svg}` : ''}`);
    forEachAction(s, (a) => {
      if (a.do === 'setImage' && a.asset) actions.push(`${id}:${a.asset}`);
    });
    const walk = (list: readonly Slide['objects'][number][]): void => {
      for (const o of list) {
        if ((o.kind === 'shape' || o.kind === 'group') && o.raster) rasters.push(`${id}:${o.raster.asset}`);
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(s.objects);
  }
  return { refs, actions, rasters };
}

/** A fixture do editor com a imagem `IMG` em TODO tipo de lugar (montada no cru, só para o teste). */
function everywhereDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  const s1 = sections[0]?.slides[0] as Slide;
  const s2 = sections[0]?.slides[1] as Slide;
  const next = produce({ project, sections }, (d) => {
    const a1 = d.sections[0]?.slides[0] as Slide;
    const a2 = d.sections[0]?.slides[1] as Slide;
    // a foto do grupo com recorte, cores, transparência e uma alternativa vetorial ANTIGA
    const grp = a1.objects[0];
    if (grp?.kind === 'group') {
      const foto = grp.children[1] as ImageObject;
      foto.image = { asset: IMG, crop: { l: 0.1, t: 0, r: 0.05, b: 0 }, alpha: 0.8, colorOps: [{ op: 'grayscale' }] };
      const som = grp.children[2];
      if (som?.kind === 'media') som.poster = { asset: IMG };
    }
    const fill: ShapeObject = {
      id: 'a.s1/40',
      name: 'Moldura',
      kind: 'shape',
      x: 10,
      y: 10,
      w: 100,
      h: 60,
      geometry: { preset: 'rect' },
      fill: {
        type: 'image',
        image: { asset: IMG, crop: { l: 0, t: 0.2, r: 0, b: 0 } },
        mode: 'stretch',
      } as NonNullable<ShapeObject['fill']>,
      raster: { asset: IMG, box: { x: 0, y: 0, w: 100, h: 60 }, reason: 'manual' } as NonNullable<
        ShapeObject['raster']
      >,
      on: { click: [{ do: 'setImage', target: 'a.s1/12', asset: IMG }] },
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [
          {
            runs: [
              {
                text: 'Brilho',
                font: 'Arimo',
                size: 20,
                color: '#000000',
                fill: { type: 'image', image: { asset: IMG }, mode: 'stretch' },
              },
            ],
          },
        ],
      } as NonNullable<ShapeObject['text']>,
    };
    a1.objects.push(fill);
    a2.background = {
      type: 'image',
      image: { asset: IMG, crop: { l: 0.05, t: 0.05, r: 0.05, b: 0.05 } },
      mode: 'stretch',
    } as Slide['background'];
    a2.onEnter = [{ do: 'setImage', target: 'a.s1/12', asset: IMG }];
    d.project.cover = { image: IMG } as NonNullable<typeof d.project.cover>;
  });
  void s1;
  void s2;
  return createDoc(next.project, next.sections);
}

describe('troca em todas as referências (fixture do editor)', () => {
  it('fundo, objeto, forma, texto, pôster, ações, personagem e capa trocam; recorte/cores/transparência ficam; a raster da forma não', () => {
    const doc = everywhereDoc();
    expect(docProblems(doc)).toEqual([]);
    const before = shown(doc);
    const r = run(doc, {
      swaps: [{ from: IMG, to: NEW, svg: NEW_SVG }],
      entries: { [NEW]: entry(NEW), [NEW_SVG]: entry(NEW_SVG, 'image/svg+xml') },
    });
    const after = shown(r.doc);
    const swapped = (x: string): string => x.replace(new RegExp(`${IMG}(\\+\\w+)?$`), `${NEW}+${NEW_SVG}`);
    expect(after.refs).toEqual(before.refs.map((x) => (x.includes(IMG) ? swapped(x) : x)));
    expect(after.refs.filter((x) => x.includes(NEW)).length).toBe(before.refs.filter((x) => x.includes(IMG)).length);
    // foto (no grupo), pôster, preenchimento da forma, preenchimento do texto, fundo do slide 2
    expect(before.refs.filter((x) => x.includes(IMG)).length).toBe(5);
    expect(after.actions).toEqual(before.actions.map((x) => x.replace(IMG, NEW)));
    expect(after.actions).toHaveLength(2);
    expect(after.rasters).toEqual(before.rasters); // a raster da forma não é arte trocada
    // recorte, cores e transparência da foto ficaram
    const g = viewSlide(r.doc, 'a.s1')?.objects[0];
    const foto = g?.kind === 'group' ? (g.children[1] as ImageObject) : null;
    expect(foto?.image).toEqual({
      asset: NEW,
      crop: { l: 0.1, t: 0, r: 0.05, b: 0 },
      alpha: 0.8,
      colorOps: [{ op: 'grayscale' }],
      svg: NEW_SVG,
    });
    expect(r.doc.project.characters.find((c) => c.id === 'bia')?.icon).toBe(NEW);
    expect(r.doc.project.cover?.image).toBe(NEW);
    // a antiga continua no manifesto (tabelas/scripts podem citar; "Limpar mídia não usada" tira)
    expect(r.doc.project.assets[IMG]).toBeDefined();
    expect(r.doc.project.assets[NEW]?.origin).toEqual([{ file: 'Artes.pptx', part: `ppt/media/${NEW}.png` }]);
    expect(docProblems(r.doc)).toEqual([]);
    expect(r.messages).toEqual([expect.stringMatching(/1 imagem trocada.*Ctrl\+Z/)]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  });

  it('duas trocas de uma vez (sem vetor: o `svg` antigo da referência fica) e a outra imagem não muda', () => {
    const doc = produce(syntheticDoc(), (d) => {
      const g = d.slides['a.s1']?.objects[0];
      if (g?.kind === 'group') (g.children[1] as ImageObject).image = { asset: IMG, svg: 'd4d4d4d4d4d4d4d4' };
    });
    const r = run(doc, {
      swaps: [
        { from: IMG, to: NEW },
        { from: IMG2, to: NEW2 },
      ],
      entries: { [NEW]: entry(NEW), [NEW2]: entry(NEW2, 'image/png', 1920, 1080) },
    });
    const refs = shown(r.doc).refs;
    expect(refs).toContain(`a.s1:${NEW}+d4d4d4d4d4d4d4d4`);
    expect(refs).toContain(`a.s4:${NEW2}`);
    expect(refs.some((x) => x.includes(IMG) || x.includes(IMG2))).toBe(false);
    expect(r.messages[0]).toMatch(/2 imagens trocadas/);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  });

  it.each([
    [
      'imagem que não existe',
      { swaps: [{ from: 'eeeeeeeeeeeeeeee', to: NEW }], entries: { [NEW]: entry(NEW) } },
      /não está no projeto/,
    ],
    [
      'a nova não é raster',
      { swaps: [{ from: IMG, to: NEW_SVG }], entries: { [NEW_SVG]: entry(NEW_SVG, 'image/svg+xml') } },
      /PNG, JPEG/,
    ],
    [
      'o "vetor" não é SVG',
      { swaps: [{ from: IMG, to: NEW, svg: NEW2 }], entries: { [NEW]: entry(NEW), [NEW2]: entry(NEW2) } },
      /não é um SVG/,
    ],
    [
      'troca encadeada',
      {
        swaps: [
          { from: IMG, to: IMG2 },
          { from: IMG2, to: NEW },
        ],
        entries: { [NEW]: entry(NEW) },
      },
      /entra numa troca e sai em outra/,
    ],
    [
      'repetida',
      {
        swaps: [
          { from: IMG, to: NEW },
          { from: IMG, to: NEW2 },
        ],
        entries: { [NEW]: entry(NEW), [NEW2]: entry(NEW2) },
      },
      /duas vezes/,
    ],
    ['por ela mesma', { swaps: [{ from: IMG, to: IMG }] }, /ela mesma/],
    ['nenhuma', { swaps: [] }, /Nenhuma imagem/],
    [
      'sem uso em lugar nenhum',
      { swaps: [{ from: 'd4d4d4d4d4d4d4d4', to: NEW }], entries: { [NEW]: entry(NEW) } },
      /não aparecem/,
    ],
  ] as const)('recusa: %s', (_l, args, msg) => {
    expect(() => run(syntheticDoc(), args as SwapArtArgs)).toThrow(CommandError);
    expect(() => run(syntheticDoc(), args as SwapArtArgs)).toThrow(msg);
  });

  it('com o texto das tabelas/scripts: a antiga SEM USO sai do manifesto na mesma entrada; citada numa tabela, fica', () => {
    const args = (external: Record<string, string>): SwapArtArgs => ({
      swaps: [{ from: IMG, to: NEW }],
      entries: { [NEW]: entry(NEW) },
      dropUnused: { files: external },
    });
    // sem tabela: nada mais usa a antiga (a foto do grupo e o retrato da Bia trocaram)
    const free = run(syntheticDoc(), args({}));
    expect(free.doc.project.assets[IMG]).toBeUndefined();
    expect(free.messages[0]).not.toMatch(/continua/);
    expect(docProblems(free.doc)).toEqual([]);
    expect(applyPatches(free.doc, free.inverse)).toEqual(syntheticDoc());
    // uma tabela cita a antiga pelo ID: fica (e a mensagem diz)
    const withTable = produce(syntheticDoc(), (d) => {
      d.project.tables.push({ id: 'cartas', file: 'data/cartas.json' });
    });
    const cited = run(withTable, args({ 'data/cartas.json': JSON.stringify([{ nome: 'x', image: IMG }]) }));
    expect(cited.doc.project.assets[IMG]).toBeDefined();
    expect(cited.messages[0]).toMatch(/A antiga continua/);
    // sem o texto da tabela não dá para afirmar: fica
    expect(run(withTable, args({})).doc.project.assets[IMG]).toBeDefined();
    // a raster de uma forma ainda usa a antiga (everywhereDoc): fica
    expect(run(everywhereDoc(), args({})).doc.project.assets[IMG]).toBeDefined();
  });

  it('recusa com seção ainda carregando (a troca vale para TODAS as referências)', () => {
    const { project, sections } = syntheticProject();
    const partial = createDoc(project, sections.slice(0, 1));
    expect(() => run(partial, { swaps: [{ from: IMG, to: NEW }], entries: { [NEW]: entry(NEW) } })).toThrow(/carregar/);
  });

  it('swapAssetsIn: mesma referência quando nada muda; só `image`/`poster` e "Trocar imagem"', () => {
    const map = new Map([[IMG, { from: IMG, to: NEW }]]);
    const v = { media: { asset: IMG }, raster: { asset: IMG }, sound: { do: 'sound', asset: IMG }, x: [1, 2] };
    expect(swapAssetsIn(null, v, map)).toBe(v);
    const w = {
      image: { asset: IMG, crop: { l: 0.1 } },
      list: [
        { do: 'setImage', asset: IMG },
        { do: 'sound', asset: IMG },
      ],
    };
    expect(swapAssetsIn(null, w, map)).toEqual({
      image: { asset: NEW, crop: { l: 0.1 } },
      list: [
        { do: 'setImage', asset: NEW },
        { do: 'sound', asset: IMG },
      ],
    });
  });
});

describe('projeto da F5 (fixture `vn`: base, cadeia, layouts, personagens)', () => {
  const OLD = 'b0bddbff73a4d537';
  const OTHER = 'c0c0c0c0c0c0c0c0';

  /** A `vn` + uma 2ª imagem e, numa fala vinculada, uma sobrescrita de pose com a 2ª e outra com a 1ª. */
  function vnWithPoses(): { doc: EditorDoc; posed: string[] } {
    const base = vnDoc();
    const posed: string[] = [];
    const doc = produce(base, (d) => {
      d.project.assets[OTHER] = { ...entry(OTHER), origin: [{ file: 'outra.png' }], originalName: 'outra.png' };
      for (const id of orderedSlideIds(d.project as EditorDoc['project'])) {
        const raw = d.slides[id] as Slide | undefined;
        if (!raw?.inherits || posed.length >= 2) continue;
        const view = viewSlide(base, id);
        const img = view?.objects.find((o) => o.kind === 'image' && !id.startsWith('layout:'));
        if (!img) continue;
        raw.overrides ??= {};
        raw.overrides[img.id] = {
          ...(raw.overrides[img.id] ?? {}),
          image: { asset: posed.length === 0 ? OTHER : OLD },
        };
        posed.push(`${id}|${img.id}`);
      }
    });
    return { doc, posed };
  }

  it('o que cada slide MOSTRA troca igual (próprio, herdado, sobrescrito, layout); a pose com OUTRA imagem fica', () => {
    const { doc, posed } = vnWithPoses();
    expect(f5Problems(doc)).toEqual([]);
    const before = shown(doc);
    expect(before.refs.filter((x) => x.endsWith(OLD)).length).toBeGreaterThan(0);
    const r = run(doc, { swaps: [{ from: OLD, to: NEW }], entries: { [NEW]: entry(NEW) } });
    const after = shown(r.doc);
    expect(after.refs).toEqual(before.refs.map((x) => x.replace(OLD, NEW)));
    if (posed.length) expect(after.refs.some((x) => x.endsWith(OTHER))).toBe(true);
    for (const c of r.doc.project.characters) {
      expect([c.icon, ...Object.values(c.sprites ?? {})].filter(Boolean).every((a) => a === NEW)).toBe(true);
    }
    expect(JSON.stringify(r.doc.project.layouts)).not.toContain(OLD);
    expect(f5Problems(r.doc)).toEqual([]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    console.log(
      `[A1] vn: ${before.refs.filter((x) => x.endsWith(OLD)).length} referências vistas trocadas em ${new Set(after.refs.filter((x) => x.endsWith(NEW)).map((x) => x.split(':')[0])).size} slides; ${r.patches.length} patches; poses: ${posed.length}`,
    );
  });

  it('ícone do falante na BASE (objeto do kit: a escrita vai "só nesta fala" e compensa os dependentes) — o que cada fala mostra troca igual', () => {
    const { doc: posedDoc } = vnWithPoses();
    let tagged = '';
    const doc = produce(posedDoc, (d) => {
      for (const id of orderedSlideIds(d.project as EditorDoc['project'])) {
        const raw = d.slides[id] as Slide | undefined;
        const img = raw?.objects.find((o) => o.kind === 'image');
        if (!raw || raw.inherits || !img) continue;
        img.tags = [...(img.tags ?? []), 'speaker-icon'];
        tagged = `${id}|${img.id}`;
        break;
      }
    });
    expect(tagged).not.toBe('');
    const before = shown(doc);
    const r = run(doc, { swaps: [{ from: OLD, to: NEW }], entries: { [NEW]: entry(NEW) } });
    expect(shown(r.doc).refs).toEqual(before.refs.map((x) => x.replace(OLD, NEW)));
    expect(f5Problems(r.doc)).toEqual([]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  });
});
