// @vitest-environment node
/**
 * A1 — APLICAR a troca (`src/art-swap/flow.ts`) com o store, o `PendingAssets` e a gravação de verdade (PLANO_F7 A1,
 * pronto (d)): num projeto "em migração" Aplicar NÃO grava nada sem a escolha (Concluir migração / cópia); com a
 * escolha, a troca entra numa entrada de desfazer; depois sobrevive a Salvar → reabrir e ao PUBLICAR (o build da CLI
 * de verdade, com um player falso) — a imagem publicada é a nova. Projeto SINTÉTICO numa pasta temporária.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '@vnbobo/cli';
import { blobByteSource, ZipReader } from '@vnbobo/importer';
import { collectImageRefs, serializeDocument, type AssetId, type Project } from '@vnbobo/format';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { subscribeDialogs, topDialog } from '../src/app/backstage/dialogs.ts';
import type { EditorEnv } from '../src/app/env.tsx';
import { analyzeArtSwap } from '../src/art-swap/analyze.ts';
import { planSwaps, type SwapPlan } from '../src/art-swap/apply.ts';
import { applyArtSwap, type ApplyDeps } from '../src/art-swap/flow.ts';
import { pptxCandidates } from '../src/art-swap/sources.ts';
import { artSwapGate } from '../src/art-swap/state.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView, patchIoView } from '../src/io/view.ts';
import {
  artPng,
  assetIdOf,
  derive,
  imageObject,
  imageProject,
  pptxWith,
  projectImage,
  sharpDecode,
  sharpRasterize,
  slideWith,
  type ProjectImage,
} from './art-swap-support.ts';
import { diskFs, fsSource } from './io-support.ts';
import { seqUlid } from './support.ts';

const NO_PERSIST = { journal: null, lock: false } as const;
const tmp: string[] = [];
afterAll(() => {
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
});

interface Art {
  /** A imagem do projeto (pequena). */
  small: ProjectImage;
  /** O PowerPoint de artes sintético com a original grande. */
  pptx: Uint8Array;
  big: Uint8Array;
}

let art: Art;
beforeAll(async () => {
  const big = await artPng(41, 900, 1200, { transparent: true });
  art = {
    small: await projectImage(await derive(big, { side: 240 }), 'heroi.png'),
    pptx: pptxWith({ 'image1.png': big }),
    big,
  };
}, 60_000);

/** Pasta de projeto no disco: `project.json`, a seção e o arquivo da imagem; `imported` = "em migração". */
function writeProject(id: string, imported: boolean): { root: string; dir: string } {
  const doc = imageProject(
    [art.small],
    [
      slideWith('c.s1', [imageObject('c.s1/1', art.small.id, 100, 50, 300, 400)]),
      slideWith('c.s2', [imageObject('c.s2/1', art.small.id, 0, 0, 150, 200)]),
    ],
  );
  const project: Project = imported
    ? {
        ...doc.project,
        id,
        import: {
          profile: 'generic',
          importerVersion: '0.0.0-teste',
          sources: [{ chapter: 'c', file: 'artes.pptx', bytes: 1 }],
        },
      }
    : { ...doc.project, id };
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-a1-'));
  tmp.push(root);
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  for (const f of sectionFiles(doc)) writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(f));
  writeFileSync(join(dir, art.small.entry.file), art.small.bytes);
  return { root, dir };
}

async function openDir(dir: string): Promise<{ store: EditorStore; env: EditorEnv }> {
  const store = createEditorStore({ newUlid: seqUlid() });
  const source = fsSource(await diskFs(dir));
  const r = await openProjectInto(store, source, NO_PERSIST);
  expect(r.errors).toEqual([]);
  // o que o app faz ao abrir (Backstage/barra): o estado "em migração" no estado de visão
  patchIoView(store, { migrating: sessionOf(store).meta?.state === 'migrating' });
  return { store, env: { store, source, assets: null } };
}

async function planFor(doc: EditorDoc): Promise<SwapPlan> {
  const origin = await pptxCandidates(
    'Artes.pptx',
    await ZipReader.open(blobByteSource(new Blob([art.pptx as Uint8Array<ArrayBuffer>]))),
  );
  const p = await analyzeArtSwap({
    doc,
    origin,
    readAsset: async () => art.small.bytes,
    decode: sharpDecode,
    assetIdOf,
  });
  await origin.close();
  expect(p.rows.map((r) => [r.marked, r.reason])).toEqual([[true, 'bigger']]);
  return planSwaps(p.rows, new Set(p.rows.filter((r) => r.marked).map((r) => r.current)), {
    assetIdOf,
    rasterize: sharpRasterize,
    originName: 'Artes.pptx',
    originKind: 'pptx',
  });
}

const shownAssets = (doc: EditorDoc | null): AssetId[] =>
  ['c.s1', 'c.s2'].flatMap((s) => collectImageRefs(viewSlide(doc, s) as never).map((r) => r.asset));

describe('projeto "em migração": nada é gravado sem a escolha', () => {
  it('sem escolha → "escolha antes"; desistir da migração → nada; Concluir (pergunta de verdade) → troca, 1 entrada, sobrevive a Salvar/reabrir', async () => {
    const { dir } = writeProject('migrando', true);
    const { store, env } = await openDir(dir);
    // a 1ª gravação cria o editor.json "em migração" (como o app depois de abrir um importado)
    await saveProject(store);
    patchIoView(store, { migrating: sessionOf(store).meta?.state === 'migrating' });
    expect(artSwapGate(store.getState().doc, ioView(store.getState()))).toBe('migrating');
    const plan = await planFor(store.getState().doc as EditorDoc);
    const before = store.getState().doc;
    const pastBefore = store.getState().history.past.length;

    expect(await applyArtSwap(env, plan)).toEqual({ status: 'needsChoice' });
    // desistiu na pergunta do Concluir migração (ou fechou o Salvar como)
    const quit: ApplyDeps = { conclude: async () => undefined, saveAsCopy: async () => undefined };
    expect(await applyArtSwap(env, plan, 'conclude', quit)).toEqual({ status: 'cancelled' });
    expect(await applyArtSwap(env, plan, 'copy', quit)).toEqual({ status: 'cancelled' });
    expect(store.getState().doc).toBe(before);
    expect(store.getState().history.past.length).toBe(pastBefore);
    expect(pendingAssetsOf(store).list()).toEqual([]);
    expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')).state).toBe('migrating');

    // Concluir migração DE VERDADE (a pergunta do Arquivo › Concluir migração, respondida "sim")
    const off = subscribeDialogs(store, () => {
      const d = topDialog(store);
      if (d?.kind === 'conclude') d.resolve(true);
    });
    const r = await applyArtSwap(env, plan, 'conclude');
    off();
    expect(r).toEqual({ status: 'applied', dropped: 1 });
    expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')).state).toBe('owned');
    expect(store.getState().history.past.length).toBe(pastBefore + 1);
    expect(store.getState().history.past.at(-1)?.label).toBe('Trocar por versão melhor');
    const to = plan.args.swaps[0]?.to as AssetId;
    expect(shownAssets(store.getState().doc)).toEqual([to, to]);
    expect(pendingAssetsOf(store).has(to)).toBe(true);

    // desfazer volta igual; refazer e salvar
    store.getState().undo();
    expect(store.getState().doc).toEqual(before);
    store.getState().redo();
    const saved = await saveProject(store);
    expect(saved.status).toBe('saved');
    expect(saved.written).toContain(`assets/${to}.png`);
    const disk = readFileSync(join(dir, 'assets', `${to}.png`));
    expect(createHash('sha256').update(disk).digest('hex').slice(0, 16)).toBe(to);
    // reabrir: a troca está lá
    const again = await openDir(dir);
    expect(shownAssets(again.store.getState().doc)).toEqual([to, to]);
    expect(again.store.getState().doc?.project.assets[to]).toMatchObject({ w: 900, h: 1200, hasAlpha: true });
  });

  it('"Trocar numa cópia": o Salvar como (a cópia sai do editor) e então a troca', async () => {
    const { dir } = writeProject('copiar', true);
    const { store, env } = await openDir(dir);
    await saveProject(store);
    patchIoView(store, { migrating: true });
    const plan = await planFor(store.getState().doc as EditorDoc);
    let asked = 0;
    const r = await applyArtSwap(env, plan, 'copy', {
      conclude: async () => {
        throw new Error('não era para concluir');
      },
      // o Salvar como do app grava a cópia "owned" e passa a editá-la (aqui só o efeito no estado de visão)
      saveAsCopy: async (e) => {
        asked++;
        patchIoView(e.store, { migrating: false });
      },
    });
    expect(asked).toBe(1);
    expect(r.status).toBe('applied');
  });

  it('só leitura e projeto carregando recusam com a frase; marcar nada recusa', async () => {
    const { dir } = writeProject('leitura', false);
    const { store, env } = await openDir(dir);
    const plan = await planFor(store.getState().doc as EditorDoc);
    patchIoView(store, { readOnly: 'exemplo' });
    expect(await applyArtSwap(env, plan)).toEqual({
      status: 'refused',
      message: expect.stringMatching(/só para leitura/),
    });
    patchIoView(store, { readOnly: null });
    expect(await applyArtSwap(env, { ...plan, args: { swaps: [] } })).toEqual({
      status: 'refused',
      message: expect.stringMatching(/Marque/),
    });
  });
});

describe('as versões ANTIGAS: saem do projeto (e da pasta, ao salvar) — ou ficam, se a pessoa pedir', () => {
  it('padrão: a antiga sem uso sai e o Salvar apaga o arquivo; "Manter as versões antigas": fica no manifesto e no disco', async () => {
    const drop = writeProject('sai', false);
    const a = await openDir(drop.dir);
    expect(await applyArtSwap(a.env, await planFor(a.store.getState().doc as EditorDoc))).toEqual({
      status: 'applied',
      dropped: 1,
    });
    expect(a.store.getState().doc?.project.assets[art.small.id]).toBeUndefined();
    expect((await saveProject(a.store)).status).toBe('saved');
    expect(existsSync(join(drop.dir, art.small.entry.file))).toBe(false);

    const keep = writeProject('fica', false);
    const b = await openDir(keep.dir);
    const plan = await planFor(b.store.getState().doc as EditorDoc);
    expect(await applyArtSwap(b.env, plan, undefined, undefined, { keepOld: true })).toEqual({
      status: 'applied',
      dropped: 0,
    });
    expect(b.store.getState().doc?.project.assets[art.small.id]).toBeDefined();
    expect((await saveProject(b.store)).status).toBe('saved');
    expect(existsSync(join(keep.dir, art.small.entry.file))).toBe(true);
    expect(existsSync(join(keep.dir, 'assets', `${plan.args.swaps[0]?.to}.png`))).toBe(true);
  });
});

describe('projeto do editor: Salvar → reabrir → PUBLICAR', () => {
  it('a imagem publicada é a nova (variante refeita, no tamanho que o jogo pede), a antiga sai do site', async () => {
    const { root, dir } = writeProject('publicar', false);
    const { store, env } = await openDir(dir);
    expect(artSwapGate(store.getState().doc, ioView(store.getState()))).toBe('ok');
    const plan = await planFor(store.getState().doc as EditorDoc);
    expect(await applyArtSwap(env, plan)).toEqual({ status: 'applied', dropped: 1 });
    expect((await saveProject(store)).status).toBe('saved');
    const to = plan.args.swaps[0]?.to as AssetId;

    // player falso (o build só copia) e o build da CLI de verdade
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
    // a saída do build só vale dentro de local/ (privado) do "repositório" — aqui, o temporário
    const local = join(root, 'local');
    const out = join(local, 'dist', 'publicar');
    const t0 = performance.now();
    await buildSite('publicar', {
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
    const ms = performance.now() - t0;
    const build = JSON.parse(readFileSync(join(out, 'game', 'build.json'), 'utf8')) as {
      images: Record<string, { file: string; w: number; h: number; bytes: number }>;
    };
    const img = build.images[to];
    expect(img).toBeDefined();
    // a antiga ficou sem uso (sem tabela nem script que a cite): saiu do projeto e não é publicada
    expect(build.images[art.small.id]).toBeUndefined();
    expect(existsSync(join(dir, art.small.entry.file))).toBe(false);
    // a imagem aparece a 300 × 400 pt = 600 × 800 px no palco de referência: a variante publicada cobre isso
    expect([img?.w, img?.h]).toEqual([600, 800]);
    expect(existsSync(join(out, 'game', img?.file as string))).toBe(true);
    console.log(
      `[A1] publicar depois da troca: variante ${img?.w}×${img?.h} (${img?.bytes} B) — antes a imagem tinha ${art.small.entry.w}×${art.small.entry.h}; build ${(ms / 1000).toFixed(1)} s`,
    );
  }, 120_000);
});
