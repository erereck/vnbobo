// @vitest-environment node
/**
 * M1 — os comandos das ferramentas de imagem (`picture.derive`, `picture.restoreOriginal`) e o "Manter Alterações"
 * de ponta a ponta (PLANO_F7 M1, pronto (c)):
 * - a imagem derivada entra como ASSET NOVO (PNG com alfa, por hash) numa entrada de desfazer; o corte, a
 *   transparência e as cores FICAM; a versão vetorial sai e volta no Restaurar; "Cor Transparente" tira a exata;
 *   "em todas as imagens iguais"; refazer parte da ORIGINAL; a origem viaja no `project.json`;
 * - pelo store, pelo `PendingAssets` e pelo motor do Worker (dependências de Node): sobrevive a Salvar → reabrir;
 *   Restaurar volta à original DEPOIS de reabrir; o build da CLI de verdade publica WebP COM ALFA;
 * - num projeto "em migração", o Salvar pede **Concluir migração** ("imagens ou sons novos").
 * Projetos SINTÉTICOS (a fixture do editor e a `minimal` do formato com uma imagem gerada).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '@vnbobo/cli';
import { applyColorOps } from '@vnbobo/assets/color-ops';
import {
  serializeDocument,
  type AssetEntry,
  type AssetId,
  type ColorOp,
  type ImageObject,
  type ImageRef,
  type Project,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import {
  CONTRACT_SAMPLES,
  deriveImage,
  derivationOf,
  derivationOrigin,
  derivedName,
  objectDerivation,
  opsToBake,
  otherUses,
  restoreOriginalImage,
  sampleDerivedEntry,
} from '../src/doc/commands/image-tools.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { applyDerived, sourceOf } from '../src/image-tools/apply.ts';
import { createImageToolsClient } from '../src/image-tools/client.ts';
import { selectedImage, toolGate } from '../src/image-tools/state.ts';
import { openProjectInto } from '../src/io/open.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView, patchIoView } from '../src/io/view.ts';
import { docProblems, IMG, IMG2, syntheticDoc } from './doc-fixture.ts';
import { nodeDeps, sha256Hex, sharp, sharpRgba, synthPng } from './image-tools-support.ts';
import { circle, render, star } from './image-tools-synth.ts';
import { diskFs, fsSource } from './io-support.ts';
import { FIXTURE_DIR, seqUlid } from './support.ts';

const DERIVED = 'e5e5e5e5e5e5e5e5';
const DERIVED2 = 'f6f6f6f6f6f6f6f6';
const SLIDE = 'a.s1';
const FOTO = 'a.s1/12';

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'teste');
  return store;
}

const image = (store: EditorStore, slide = SLIDE, id = FOTO): ImageObject =>
  readObject(store.getState().doc as EditorDoc, slide, id) as ImageObject;

describe('picture.derive / picture.restoreOriginal (puro)', () => {
  it('asset novo com alfa numa entrada; corte/transparência/cores ficam; o svg sai e volta no Restaurar; desfazer = igual', () => {
    // a foto com corte, transparência, cor e uma versão vetorial (o IMG2 faz o papel do svg), como vem do importador
    const doc0 = mapFoto(syntheticDoc(), (o) => ({
      ...o,
      image: {
        asset: IMG,
        svg: IMG2,
        crop: { l: 0.1, t: 0, r: 0, b: 0.2 },
        alpha: 0.7,
        colorOps: [{ op: 'grayscale' }],
      },
    }));
    const store = storeWith(doc0);
    const st = store.getState;
    const opened = st().doc;
    const ref0 = image(store).image;
    const entry = sampleDerivedEntry(IMG, DERIVED);
    expect(derivationOf(entry)).toEqual({ op: 'removeBackground', source: IMG });
    expect(st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry })).toBe(true);
    expect(st().history.past.length).toBe(1);
    expect(st().undoLabel()).toBe('Remover Plano de Fundo');
    const ref = image(store).image;
    expect(ref).toEqual({
      asset: DERIVED,
      crop: { l: 0.1, t: 0, r: 0, b: 0.2 },
      alpha: 0.7,
      colorOps: [{ op: 'grayscale' }],
    });
    const a = st().doc?.project.assets[DERIVED] as AssetEntry;
    expect(a.hasAlpha).toBe(true);
    expect(a.mime).toBe('image/png');
    expect(st().doc?.project.assets[IMG]).toBeDefined(); // a original continua (o Restaurar volta a ela)
    expect(docProblems(st().doc as EditorDoc)).toEqual([]);
    expect(objectDerivation(st().doc as EditorDoc, SLIDE, FOTO)).toEqual({ op: 'removeBackground', source: IMG });
    // de novo (parte da original), agora guardando o svg na derivação; Restaurar traz a original E o svg
    const withSvg = sampleDerivedEntry(IMG, DERIVED2);
    withSvg.origin = [derivationOrigin({ op: 'removeBackground', source: IMG, svg: IMG2 }, 'foto.png')];
    expect(st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED2, entry: withSvg })).toBe(true);
    expect(st().dispatch(restoreOriginalImage, { slide: SLIDE, id: FOTO })).toBe(true);
    expect(st().undoLabel()).toBe('Restaurar Imagem Original');
    expect(image(store).image).toEqual(ref0);
    expect(docProblems(st().doc as EditorDoc)).toEqual([]);
    // desfazer tudo = o documento de antes, igual
    st().undo();
    st().undo();
    st().undo();
    expect(st().doc).toEqual(opened);
    expect(image(store).image).toEqual(ref0);
    expect(st().doc?.project.assets[DERIVED]).toBeUndefined();
  });

  it('a "Definir Cor Transparente" ASSADA sai da lista e volta no Restaurar (a original igual); as outras cores ficam', () => {
    const WHITE = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' } as const;
    const LUM = { op: 'lum', bright: 0.1, contrast: 0 } as const;
    const store = storeWith(
      mapFoto(syntheticDoc(), (o) => ({
        ...o,
        image: { asset: IMG, crop: { l: 0.1, t: 0, r: 0, b: 0 }, colorOps: [WHITE, LUM] },
      })),
    );
    const st = store.getState;
    const ref0 = image(store).image;
    // o que a janela manda assar: só as do COMEÇO da lista
    expect(opsToBake(st().doc as EditorDoc, SLIDE, FOTO)).toEqual([WHITE]);
    const entry = sampleDerivedEntry(IMG, DERIVED, 'transparentColor', [WHITE]);
    expect(entry.origin?.[0]?.part).toBe(`novelo-derived:transparentColor:${IMG}:clr:FFFFFF-FFFFFF00`);
    expect(derivationOf(entry)).toEqual({ op: 'transparentColor', source: IMG, baked: [WHITE] });
    expect(st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry })).toBe(true);
    expect(st().undoLabel()).toBe('Cor Transparente');
    expect(image(store).image).toEqual({ asset: DERIVED, crop: { l: 0.1, t: 0, r: 0, b: 0 }, colorOps: [LUM] });
    // refazer na derivada: a lista relativa à ORIGINAL ainda começa com o branco
    expect(opsToBake(st().doc as EditorDoc, SLIDE, FOTO)).toEqual([WHITE]);
    expect(st().dispatch(restoreOriginalImage, { slide: SLIDE, id: FOTO })).toBe(true);
    expect(image(store).image).toEqual(ref0);
    // só a assada sai: Cor Transparente noutra cor SEM nada assado (a imagem não tinha) não mexe na lista
    st().undo();
    st().undo();
    const store2 = storeWith(mapFoto(syntheticDoc(), (o) => ({ ...o, image: { asset: IMG, colorOps: [LUM, WHITE] } })));
    expect(opsToBake(store2.getState().doc as EditorDoc, SLIDE, FOTO)).toEqual([]); // não está no começo: fica
    const plain = sampleDerivedEntry(IMG, DERIVED, 'transparentColor');
    expect(store2.getState().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry: plain })).toBe(
      true,
    );
    expect(image(store2).image.colorOps).toEqual([LUM, WHITE]);
    // a origem diz que assou o branco, mas a imagem não começa com ele (mudou com a janela aberta): recusa
    const store3 = storeWith(mapFoto(syntheticDoc(), (o) => ({ ...o, image: { asset: IMG, colorOps: [LUM] } })));
    expect(store3.getState().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry })).toBe(false);
    expect(store3.getState().messages.at(-1)?.text).toMatch(/cores da imagem mudaram/);
  });

  it('"em todas as imagens iguais" só troca as que têm as MESMAS cores assadas (as outras ficam, e não são contadas)', () => {
    const WHITE = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' } as const;
    const doc = mapFoto(syntheticDoc(), (o) => ({ ...o, image: { asset: IMG, colorOps: [WHITE] } }));
    const json = produceSecondImage(doc);
    // uma 3ª, igual à 1ª (com o branco transparente)
    (json.slides['a.s2'] as unknown as { objects: unknown[] }).objects.push({
      id: 'a.s2/98',
      name: 'Foto 3',
      kind: 'image',
      x: 0,
      y: 0,
      w: 60,
      h: 40,
      image: { asset: IMG, colorOps: [WHITE] },
    });
    const store = storeWith(json);
    const st = store.getState;
    expect(otherUses(st().doc as EditorDoc, SLIDE, FOTO)).toEqual({ images: 1, slides: 1 });
    const entry = sampleDerivedEntry(IMG, DERIVED, 'removeBackground', [WHITE]);
    expect(st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry, everywhere: true })).toBe(true);
    expect(image(store, 'a.s2', 'a.s2/98').image).toEqual({ asset: DERIVED });
    expect(image(store, 'a.s2', 'a.s2/99').image).toEqual({ asset: IMG }); // sem o branco transparente: fica
    expect(st().dispatch(restoreOriginalImage, { slide: SLIDE, id: FOTO, everywhere: true })).toBe(true);
    expect(image(store, 'a.s2', 'a.s2/98').image).toEqual({ asset: IMG, colorOps: [WHITE] });
    expect(image(store).image).toEqual({ asset: IMG, colorOps: [WHITE] });
  });

  it('refazer numa imagem já derivada parte da ORIGINAL; recusas com frase (mudou, igual, sem origem, original apagada)', () => {
    const store = storeWith(syntheticDoc());
    const st = store.getState;
    st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry: sampleDerivedEntry(IMG, DERIVED) });
    // a janela parte da original (sourceOf), e a nova derivada aponta para ela
    const target = selectedImage(st().doc, { slide: SLIDE, objects: [FOTO] });
    expect(target && sourceOf(target, (st().doc as EditorDoc).project.assets).asset).toBe(IMG);
    expect(
      st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED2, entry: sampleDerivedEntry(IMG, DERIVED2) }),
    ).toBe(true);
    expect(image(store).image.asset).toBe(DERIVED2);
    const errors: string[] = [];
    const unsub = store.subscribe((s) => {
      const m = s.messages.at(-1);
      if (m?.level === 'warning' && !errors.includes(m.text)) errors.push(m.text);
    });
    // derivada de OUTRA imagem (o objeto mudou enquanto a janela estava aberta)
    expect(
      st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry: sampleDerivedEntry(IMG2, DERIVED) }),
    ).toBe(false);
    // igual à original
    expect(
      st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: IMG, entry: sampleDerivedEntry(IMG, IMG) }),
    ).toBe(false);
    // sem a origem
    const plain = { ...sampleDerivedEntry(IMG, DERIVED), origin: [{ file: 'foto.png' }] };
    expect(st().dispatch(deriveImage, { slide: SLIDE, id: FOTO, asset: DERIVED, entry: plain })).toBe(false);
    unsub();
    expect(errors.join(' | ')).toMatch(/mudou enquanto a ferramenta.*igual à original.*não diz de onde veio/);
    // original apagada ("Limpar mídia não usada"): o Restaurar recusa explicando
    const doc = st().doc as EditorDoc;
    const { [IMG]: _gone, ...rest } = doc.project.assets;
    st().open({ ...doc, project: { ...doc.project, assets: rest } } as EditorDoc, 'teste');
    expect(st().dispatch(restoreOriginalImage, { slide: SLIDE, id: FOTO })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/não está mais no projeto/);
  });

  it('"em todas as imagens iguais" troca as outras com a MESMA imagem (e o Restaurar também), só com o projeto carregado', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const st = store.getState;
    // uma segunda foto com o mesmo asset noutro slide
    const extra = produceSecondImage(st().doc as EditorDoc);
    st().open(extra, 'teste');
    expect(otherUses(st().doc as EditorDoc, SLIDE, FOTO)).toEqual({ images: 1, slides: 1 });
    expect(
      st().dispatch(deriveImage, {
        slide: SLIDE,
        id: FOTO,
        asset: DERIVED,
        entry: sampleDerivedEntry(IMG, DERIVED),
        everywhere: true,
      }),
    ).toBe(true);
    expect(st().history.past.length).toBe(1);
    expect(image(store, 'a.s2', 'a.s2/99').image.asset).toBe(DERIVED);
    expect(st().dispatch(restoreOriginalImage, { slide: SLIDE, id: FOTO, everywhere: true })).toBe(true);
    expect(image(store, 'a.s2', 'a.s2/99').image.asset).toBe(IMG);
  });

  it('a origem marca a derivação (texto livre do formato), sem `\\` nem `:` no nome; nomes "(sem fundo)"', () => {
    const o = derivationOrigin({ op: 'transparentColor', source: IMG, svg: IMG2 }, 'C:\\fotos\\gato: 1.jpg');
    expect(o.file).toBe('C__fotos_gato_ 1.jpg');
    expect(derivationOf({ origin: [{ file: 'x.pptx', part: 'ppt/media/image1.png' }, o] })).toEqual({
      op: 'transparentColor',
      source: IMG,
      svg: IMG2,
    });
    expect(derivationOf({ origin: [{ file: 'x', part: 'novelo-derived:outra:a1a1a1a1a1a1a1a1' }] })).toBeNull();
    // as cores assadas: ida e volta (com o svg, várias, a caixa das letras mantida); estragada = ignorada
    const baked = [
      { op: 'clrChange', from: '#ffffff', to: '#FFFFFF00' },
      { op: 'clrChange', from: '#00FF00', to: '#00ff0000' },
    ] as const;
    const withClr = derivationOrigin({ op: 'removeBackground', source: IMG, svg: IMG2, baked: [...baked] }, 'a.png');
    expect(withClr.part).toBe(`novelo-derived:removeBackground:${IMG}:svg:${IMG2}:clr:ffffff-FFFFFF00.00FF00-00ff0000`);
    expect(derivationOf({ origin: [withClr] })).toEqual({ op: 'removeBackground', source: IMG, svg: IMG2, baked });
    expect(derivationOf({ origin: [{ file: 'x', part: `novelo-derived:removeBackground:${IMG}:clr:zz-1` }] })).toEqual({
      op: 'removeBackground',
      source: IMG,
    });
    expect(derivedName('gato.jpeg', 'removeBackground')).toBe('gato (sem fundo).png');
    expect(derivedName('gato', 'transparentColor')).toBe('gato (cor transparente).png');
  });

  it('as amostras do teste de contrato existem para picture.derive', () => {
    expect(typeof CONTRACT_SAMPLES['picture.derive']).toBe('function');
  });
});

function mapFoto(doc: EditorDoc, f: (o: ImageObject) => ImageObject): EditorDoc {
  const json = JSON.parse(JSON.stringify(doc)) as EditorDoc;
  const walk = (list: unknown[]): void => {
    for (const o of list as { id: string; kind: string; children?: unknown[] }[]) {
      if (o.id === FOTO) Object.assign(o, f(o as unknown as ImageObject));
      if (o.children) walk(o.children);
    }
  };
  for (const s of Object.values(json.slides)) walk((s as { objects: unknown[] }).objects);
  return json;
}

/** O documento com uma 2ª foto (mesmo asset) no slide `a.s2`. */
function produceSecondImage(doc: EditorDoc): EditorDoc {
  const json = JSON.parse(JSON.stringify(doc)) as EditorDoc;
  const s2 = json.slides['a.s2'] as { objects: unknown[] };
  s2.objects.push({ id: 'a.s2/99', name: 'Foto 2', kind: 'image', x: 0, y: 0, w: 60, h: 40, image: { asset: IMG } });
  return json;
}

// ---------------------------------------------------------------------------
// De ponta a ponta: Worker (motor com dependências de Node) → store → Salvar → reabrir → Publicar
// ---------------------------------------------------------------------------

const tmp: string[] = [];
afterAll(() => {
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
});

const LOGO_SLIDE = 'demo.s256';
const LOGO = 'demo.s256/2';
const FIXTURE_ASSET = 'b0bddbff73a4d537';
const NO_PERSIST = { journal: null, lock: false } as const;

/** A fixture `minimal` numa pasta temporária com a imagem do logo trocada por uma SINTÉTICA de 160 × 120. */
async function writeProject(
  id: string,
  imported: boolean,
  logoColorOps?: ColorOp[],
): Promise<{ root: string; dir: string; asset: AssetId; png: Uint8Array }> {
  const img = render({
    name: 'logo',
    w: 160,
    h: 120,
    bg: { kind: 'flat', a: [250, 250, 248] },
    shapes: [circle(80, 60, 44, [40, 110, 200]), star(80, 60, 12, 26, 5, [240, 200, 40])],
  });
  const png = await synthPng(img);
  const asset = sha256Hex(png).slice(0, 16);
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-m1-'));
  tmp.push(root);
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'demo'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const project = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8').replaceAll(FIXTURE_ASSET, asset),
  ) as Project;
  project.id = id;
  Object.assign(project.assets[asset] as AssetEntry, { bytes: png.length, w: 160, h: 120 });
  if (imported)
    project.import = {
      profile: 'generic',
      importerVersion: '0.0.0-teste',
      sources: [{ chapter: 'demo', file: 'fixture.pptx', bytes: 1 }],
    };
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  const main = readFileSync(join(FIXTURE_DIR, 'chapters', 'demo', 'main.json'), 'utf8').replaceAll(
    FIXTURE_ASSET,
    asset,
  );
  if (logoColorOps) {
    // o logo com as cores pedidas (ex.: a "Definir Cor Transparente" do fundo, como 131 objetos dos jogos)
    const section = JSON.parse(main) as { slides: { objects: { id: string; image?: ImageRef }[] }[] };
    for (const sl of section.slides)
      for (const o of sl.objects) if (o.id === LOGO && o.image) o.image.colorOps = logoColorOps;
    writeFileSync(join(dir, 'chapters', 'demo', 'main.json'), serializeDocument(section));
  } else writeFileSync(join(dir, 'chapters', 'demo', 'main.json'), main);
  writeFileSync(join(dir, 'assets', `${asset}.png`), png);
  return { root, dir, asset, png };
}

async function openDir(dir: string): Promise<{ store: EditorStore; env: EditorEnv }> {
  const store = createEditorStore({ newUlid: seqUlid() });
  const source = fsSource(await diskFs(dir));
  const r = await openProjectInto(store, source, NO_PERSIST);
  expect(r.errors).toEqual([]);
  patchIoView(store, { migrating: sessionOf(store).meta?.state === 'migrating' });
  return { store, env: { store, source, assets: null } };
}

/** "Remover Plano de Fundo" pela conversa de verdade com o motor (sem Worker: na página, com as dependências de Node). */
async function removeBackground(env: EditorEnv, png: Uint8Array): Promise<Awaited<ReturnType<typeof applyDerived>>> {
  const client = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
  const st = env.store.getState();
  st.select({ slide: LOGO_SLIDE, slides: [LOGO_SLIDE], objects: [LOGO] });
  const target = selectedImage(env.store.getState().doc, env.store.getState().selection);
  expect(toolGate(target, ioView(env.store.getState()))).toBe('ok');
  const session = client.newSession();
  const preview = { maxW: 100, maxH: 100 };
  expect((await client.request({ type: 'open', session, blob: new Blob([png as BlobPart]), preview })).type).toBe(
    'opened',
  );
  const r = await client.request({ type: 'removeBg', session, params: { tolerance: 'auto', strokes: [] }, preview });
  expect(r.type).toBe('preview');
  const out = await applyDerived(env, client, session, target!, 'removeBackground');
  client.dispose();
  return out;
}

describe('Manter Alterações → Salvar → reabrir → Restaurar → Publicar', () => {
  it('projeto do editor: o asset novo (PNG com alfa) sobrevive a Salvar/reabrir; Restaurar volta; o site publica WebP com alfa', async () => {
    const { root, dir, asset, png } = await writeProject('m1pub', false);
    const { store, env } = await openDir(dir);
    const past = store.getState().history.past.length;
    const r = await removeBackground(env, png);
    expect(r.status).toBe('applied');
    expect(store.getState().history.past.length).toBe(past + 1);
    const derived = r.asset as AssetId;
    const entry = store.getState().doc?.project.assets[derived] as AssetEntry;
    expect(entry).toMatchObject({
      kind: 'image',
      mime: 'image/png',
      w: 160,
      h: 120,
      hasAlpha: true,
      file: `assets/${derived}.png`,
    });
    expect(entry.originalName).toMatch(/\(sem fundo\)\.png$/);
    expect(derivationOf(entry)).toEqual({ op: 'removeBackground', source: asset });
    expect(pendingAssetsOf(store).has(derived)).toBe(true);
    const lg = readObject(store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject;
    expect(lg.image).toEqual({ asset: derived, crop: { l: 0, t: 0, r: 0.25, b: 0 }, alpha: 0.9 });
    expect(docProblems(store.getState().doc as EditorDoc)).toEqual([]);

    expect((await saveProject(store)).status).toBe('saved');
    const bytes = new Uint8Array(readFileSync(join(dir, entry.file)));
    expect(sha256Hex(bytes).slice(0, 16)).toBe(derived);
    expect((await sharp(bytes).metadata()).hasAlpha).toBe(true);
    // reabrir: a imagem nova e a origem continuam; Restaurar volta à original
    const again = await openDir(dir);
    const doc2 = again.store.getState().doc as EditorDoc;
    expect((readObject(doc2, LOGO_SLIDE, LOGO) as ImageObject).image.asset).toBe(derived);
    expect(derivationOf(doc2.project.assets[derived])).toEqual({ op: 'removeBackground', source: asset });
    expect(again.store.getState().dispatch(restoreOriginalImage, { slide: LOGO_SLIDE, id: LOGO })).toBe(true);
    expect((readObject(again.store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject).image.asset).toBe(
      asset,
    );
    again.store.getState().undo(); // volta à derivada para publicar

    // Publicar: o build da CLI de verdade (player falso: o build só copia)
    const player = join(root, 'player');
    mkdirSync(join(player, 'assets'), { recursive: true });
    writeFileSync(
      join(player, 'index.html'),
      '<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head-->\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n  <link rel="manifest" href="./manifest.webmanifest"></head>\n  <body><div id="app"></div></body>\n</html>\n',
    );
    writeFileSync(join(player, 'assets', 'index-abc.js'), 'console.log("player");\n');
    writeFileSync(
      join(player, 'manifest.webmanifest'),
      JSON.stringify({ name: 'VNbobo', short_name: 'VNbobo', start_url: './', display: 'fullscreen', icons: [] }),
    );
    writeFileSync(
      join(player, 'sw.js'),
      `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"index.html",revision:"${'a'.repeat(32)}"}],{})});\n`,
    );
    const local = join(root, 'local');
    const out = join(local, 'dist', 'm1pub');
    await buildSite('m1pub', {
      paths: {
        root,
        local,
        catalog: join(local, 'games.json'),
        projects: root,
        dist: join(local, 'dist'),
        renders: join(local, 'r'),
        fidelity: join(local, 'f'),
        cache: join(local, '.cache'),
      },
      out,
      playerDist: player,
      cacheDir: join(root, 'cache'),
    });
    const build = JSON.parse(readFileSync(join(out, 'game', 'build.json'), 'utf8')) as {
      images: Record<string, { file: string; w: number; h: number; bytes: number }>;
    };
    const pub = Object.entries(build.images).filter(([k]) => k.startsWith(derived));
    expect(pub.length).toBeGreaterThan(0);
    for (const [, v] of pub) {
      expect(v.file).toMatch(/\.webp$/);
      const meta = await sharp(new Uint8Array(readFileSync(join(out, 'game', v.file)))).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.hasAlpha).toBe(true);
    }
    // o projeto publicado não leva a origem (o build tira `origin`)
    expect(readFileSync(join(out, 'game', 'project.json'), 'utf8')).not.toContain('novelo-derived:');
  }, 180_000);

  it('Cor Transparente NOUTRA cor mantém o fundo transparente (no PNG derivado, pelo build); Restaurar = a original, também depois de Salvar/reabrir', async () => {
    // o fundo do logo com "Definir Cor Transparente" (FAFAF8 → transparente); a Cor Transparente escolhe a ESTRELA
    const BG: ColorOp = { op: 'clrChange', from: '#FAFAF8', to: '#FAFAF800' };
    const { dir, asset, png } = await writeProject('m1clr', false, [BG]);
    const { store, env } = await openDir(dir);
    const original = (readObject(store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject).image;
    expect(original).toEqual({ asset, crop: { l: 0, t: 0, r: 0.25, b: 0 }, alpha: 0.9, colorOps: [BG] });
    store.getState().select({ slide: LOGO_SLIDE, slides: [LOGO_SLIDE], objects: [LOGO] });
    const target = selectedImage(store.getState().doc, store.getState().selection)!;
    const baked = opsToBake(store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO);
    expect(baked).toEqual([BG]);
    // a conversa da janela com o motor: abrir COM as cores assadas, conta-gotas na estrela, Manter Alterações
    const client = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
    const session = client.newSession();
    const preview = { maxW: 100, maxH: 100 };
    const blob = new Blob([png as BlobPart]);
    expect(
      (await client.request({ type: 'open', session, blob, preview, bake: { ops: baked, mime: 'image/png' } })).type,
    ).toBe('opened');
    const picked = await client.request({ type: 'pick', session, x: 80, y: 60 });
    expect(picked).toMatchObject({ type: 'picked', color: [240, 200, 40] });
    const pv = await client.request({
      type: 'transparent',
      session,
      params: { color: [240, 200, 40], tolerance: 10, contiguous: null },
      preview,
    });
    expect(pv.type).toBe('preview');
    const r = await applyDerived(env, client, session, target, 'transparentColor', { baked });
    client.dispose();
    expect(r.status).toBe('applied');
    const derived = r.asset as AssetId;
    const after = (readObject(store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject).image;
    // a "Definir Cor Transparente" saiu da lista (está no PNG) e ficou gravada na origem
    expect(after).toEqual({ asset: derived, crop: { l: 0, t: 0, r: 0.25, b: 0 }, alpha: 0.9 });
    const entry = store.getState().doc?.project.assets[derived] as AssetEntry;
    expect(derivationOf(entry)).toEqual({ op: 'transparentColor', source: asset, baked: [BG] });
    expect((await saveProject(store)).status).toBe('saved');
    // o que o build assa: as cores que SOBRARAM (nenhuma) sobre o PNG derivado — o fundo continua transparente
    const saved = await sharpRgba(new Uint8Array(readFileSync(join(dir, entry.file))));
    const onSite = applyColorOps(saved.rgba, after.colorOps ?? [], { clrChangeTolerance: 1 });
    const alphaAt = (x: number, y: number): number => onSite[(y * saved.w + x) * 4 + 3] as number;
    expect(alphaAt(2, 2)).toBe(0); // fundo (a "Definir Cor Transparente" de antes)
    expect(alphaAt(80, 60)).toBe(0); // a estrela (a cor escolhida agora)
    expect(alphaAt(80, 25)).toBe(255); // o círculo azul fica
    // Restaurar depois de reabrir: a original IGUAL (com a "Definir Cor Transparente" de volta)
    const again = await openDir(dir);
    expect(again.store.getState().dispatch(restoreOriginalImage, { slide: LOGO_SLIDE, id: LOGO })).toBe(true);
    expect((readObject(again.store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject).image).toEqual(
      original,
    );
  }, 120_000);

  it('projeto "em migração": aplicar funciona, e o Salvar pede Concluir migração ("imagens ou sons novos")', async () => {
    const { dir, png } = await writeProject('m1mig', true);
    const { store, env } = await openDir(dir);
    // a 1ª gravação cria o editor.json "em migração" (como o app depois de abrir um importado)
    await saveProject(store);
    patchIoView(store, { migrating: sessionOf(store).meta?.state === 'migrating' });
    expect(ioView(store.getState()).migrating).toBe(true);
    expect((await removeBackground(env, png)).status).toBe('applied');
    const asked: string[][] = [];
    const cancel = await saveProject(store, { onStructural: async (c) => (asked.push(c), 'cancel') });
    expect(cancel.status).toBe('cancelled');
    expect(asked[0]).toContain('imagens ou sons novos');
    const done = await saveProject(store, { onStructural: async () => 'conclude' });
    expect(done.status).toBe('saved');
    expect(done.concluded).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')).state).toBe('owned');
  }, 120_000);

  it('só leitura recusa abrir a ferramenta; imagem animada/vetorial também (com a frase)', () => {
    const store = storeWith(syntheticDoc());
    const t = selectedImage(store.getState().doc, { slide: SLIDE, objects: [FOTO] });
    expect(toolGate(t, { readOnly: null })).toBe('ok');
    expect(toolGate(t, { readOnly: 'outra aba' })).toBe('readOnly');
    expect(
      toolGate(t && { ...t, entry: { ...(t.entry as AssetEntry), animated: true } as AssetEntry }, { readOnly: null }),
    ).toBe('animated');
    expect(
      toolGate(t && { ...t, entry: { ...(t.entry as AssetEntry), mime: 'image/svg+xml' } }, { readOnly: null }),
    ).toBe('vector');
    expect(toolGate(null, { readOnly: null })).toBe('noImage');
    expect(selectedImage(store.getState().doc, { slide: SLIDE, objects: [FOTO, 'a.s1/11'] })).toBeNull();
  });
});
