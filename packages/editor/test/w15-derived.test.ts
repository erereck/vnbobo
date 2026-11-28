// @vitest-environment node
/**
 * W15 (F7, G13 — FORMATO §6.3) no editor: o CONTORNO das imagens derivadas passa ao campo do formato
 * (`AssetEntry.derivedFrom`), sem perder nada.
 * - "Manter Alterações" das ferramentas de imagem grava `derivedFrom` (+ a origem-contorno, que guarda `svg`/cores
 *   assadas); o Restaurar continua voltando à original; o site publicado sai sem o campo;
 * - abrir um projeto com SÓ a origem-contorno → `derivedFrom` no documento (origem existente; órfã fica como estava),
 *   idempotente; gravado no próximo Salvar do `project.json`;
 * - Trocar por versões melhores… com "Manter as antigas" → `derivedFrom: { op: 'replace' }` (sem manter: nada);
 * - Teclado de senha com a tecla ⌫ (pedido 3 da L07: `left`).
 * Projetos SINTÉTICOS (a fixture `minimal` do formato, a `logic` e as artes geradas da A1).
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  serializeDocument,
  validateProject,
  type AssetEntry,
  type AssetId,
  type ImageObject,
  type Project,
} from '@vnbobo/format';
import { ZipReader, blobByteSource } from '@vnbobo/importer';
import { applyPatches } from 'immer';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { analyzeArtSwap } from '../src/art-swap/analyze.ts';
import { planSwaps, withReplaceDerivations, type SwapPlan } from '../src/art-swap/apply.ts';
import { applyArtSwap } from '../src/art-swap/flow.ts';
import { pptxCandidates } from '../src/art-swap/sources.ts';
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import type { ComponentContext } from '../src/components/form/def.ts';
import { backspaceAction, type KeypadValue } from '../src/components/keypad/model.ts';
import { componentDef } from '../src/components/registry.ts';
import { runCommand } from '../src/doc/command.ts';
import { applyComponent, partsOf, type ApplyComponentArgs } from '../src/doc/commands/components.ts';
import {
  derivationOf,
  derivationOrigin,
  restoreOriginalImage,
  sampleDerivedEntry,
} from '../src/doc/commands/image-tools.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { setProjectInfo } from '../src/doc/commands/project.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { applyDerived } from '../src/image-tools/apply.ts';
import type { ImageToolsClient } from '../src/image-tools/client.ts';
import { selectedImage } from '../src/image-tools/state.ts';
import { migrateDerivedOrigins } from '../src/io/derivations.ts';
import { openProjectInto, type OpenReport } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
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
import { logicDoc, savedProblems } from './logic-support.ts';
import { FIXTURE_DIR, seqUlid } from './support.ts';

const NO_PERSIST = { journal: null, lock: false } as const;
const ORIGINAL = 'b0bddbff73a4d537'; // a imagem da fixture `minimal`
const DERIVED = 'e5e5e5e5e5e5e5e5';
const GONE = 'c3c3c3c3c3c3c3c3';
const ORPHAN = 'd4d4d4d4d4d4d4d4';
const LOGO_SLIDE = 'demo.s256';
const LOGO = 'demo.s256/2';

const tmp: string[] = [];
afterAll(() => {
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
});

/** A fixture `minimal` numa pasta temporária; `extra` mexe no `project.json` antes de gravar. */
function writeMinimal(extra: (p: Project) => void = () => undefined): string {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-w15-'));
  tmp.push(root);
  const dir = join(root, 'minimal');
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  extra(project);
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  return dir;
}

async function openDir(dir: string): Promise<{ store: EditorStore; env: EditorEnv; report: OpenReport }> {
  const store = createEditorStore({ newUlid: seqUlid() });
  const source = fsSource(await diskFs(dir));
  const report = await openProjectInto(store, source, NO_PERSIST);
  expect(report.errors).toEqual([]);
  return { store, env: { store, source, assets: null }, report };
}

const assetsOf = (store: EditorStore): Record<AssetId, AssetEntry> => store.getState().doc?.project.assets ?? {};

describe('G13 — o contorno das imagens derivadas vira `derivedFrom` ao abrir', () => {
  /** Derivada (da original, com o vetor e a cor assada na origem-contorno) e uma órfã (origem que sumiu). */
  const withContour = (p: Project): void => {
    const d = sampleDerivedEntry(ORIGINAL, DERIVED, 'removeBackground');
    d.origin = [
      derivationOrigin(
        {
          op: 'removeBackground',
          source: ORIGINAL,
          baked: [{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' }],
        },
        'logo.png',
      ),
    ];
    p.assets[DERIVED] = d;
    const o = sampleDerivedEntry(GONE, ORPHAN, 'transparentColor');
    o.origin = [derivationOrigin({ op: 'transparentColor', source: GONE }, 'sumiu.png')];
    p.assets[ORPHAN] = o;
  };

  it('puro: com a origem no projeto ganha o campo; a origem-contorno FICA; órfã não; idempotente', () => {
    const p = JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')) as Project;
    withContour(p);
    const before = structuredClone(p.assets[DERIVED]?.origin);
    expect(migrateDerivedOrigins(p).migrated).toEqual([DERIVED]);
    expect(p.assets[DERIVED]?.derivedFrom).toEqual({ asset: ORIGINAL, op: 'removeBackground' });
    expect(p.assets[DERIVED]?.origin).toEqual(before);
    // o que só a origem-contorno sabe (as cores assadas) continua lá
    expect(derivationOf(p.assets[DERIVED])?.baked).toEqual([{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' }]);
    expect(p.assets[ORPHAN]?.derivedFrom).toBeUndefined();
    expect(migrateDerivedOrigins(p).migrated).toEqual([]);
    // válido e sem aviso de derivação (a órfã ficou como estava: sem campo, sem aviso a cada abertura)
    expect(validateProject(p, ENGINE_ACCEPT).ok).toBe(true);
    expect(checkProjectIntegrity(p, []).filter((i) => i.path.includes('derivedFrom'))).toEqual([]);
  });

  it('abrir → o documento tem o campo (relatório `derivations`); salvar o project.json grava; reabrir não migra de novo', async () => {
    const dir = writeMinimal(withContour);
    const { store, report } = await openDir(dir);
    expect(report.derivations).toBe(1);
    expect(assetsOf(store)[DERIVED]?.derivedFrom).toEqual({ asset: ORIGINAL, op: 'removeBackground' });
    // qualquer mudança no project.json o grava com o campo
    expect(store.getState().dispatch(setProjectInfo, { title: 'Mínimo (W15)' })).toBe(true);
    expect((await saveProject(store)).status).toBe('saved');
    const disk = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    expect(disk.assets[DERIVED]?.derivedFrom).toEqual({ asset: ORIGINAL, op: 'removeBackground' });
    expect(disk.assets[DERIVED]?.origin[0]?.part).toMatch(/^novelo-derived:removeBackground:/);
    const again = await openDir(dir);
    expect(again.report.derivations).toBeUndefined();
  });
});

describe('G13 — "Manter Alterações" grava `derivedFrom`', () => {
  it('a imagem nova diz de onde saiu (formato + origem-contorno); Restaurar volta à original', async () => {
    const dir = writeMinimal();
    const { store, env } = await openDir(dir);
    store.getState().select({ slide: LOGO_SLIDE, slides: [LOGO_SLIDE], objects: [LOGO] });
    const target = selectedImage(store.getState().doc, store.getState().selection);
    expect(target?.asset).toBe(ORIGINAL);
    // o Worker de mentira: "codificou" um PNG novo (o hash dá o ID)
    const client = {
      usesWorker: false,
      newSession: () => 1,
      dispose: () => undefined,
      request: async () => ({
        type: 'encoded',
        id: 1,
        blob: new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }),
        sha256: `${DERIVED}${'0'.repeat(48)}`,
        bytes: 4,
        w: 4,
        h: 4,
        ms: {},
      }),
    } as unknown as ImageToolsClient;
    const before = Date.now();
    const r = await applyDerived(env, client, 1, target!, 'removeBackground');
    expect(r).toMatchObject({ status: 'applied', asset: DERIVED });
    const entry = assetsOf(store)[DERIVED] as AssetEntry;
    expect(entry.derivedFrom).toMatchObject({ asset: ORIGINAL, op: 'removeBackground' });
    expect(Date.parse(entry.derivedFrom?.at ?? '')).toBeGreaterThanOrEqual(before - 1000);
    expect(derivationOf(entry)).toMatchObject({ op: 'removeBackground', source: ORIGINAL });
    expect(
      checkProjectIntegrity((store.getState().doc as EditorDoc).project, []).filter((i) => /deriv/.test(i.message)),
    ).toEqual([]);
    expect(store.getState().dispatch(restoreOriginalImage, { slide: LOGO_SLIDE, id: LOGO })).toBe(true);
    expect((readObject(store.getState().doc as EditorDoc, LOGO_SLIDE, LOGO) as ImageObject).image.asset).toBe(ORIGINAL);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Trocar por versões melhores… (A1) com "Manter as antigas"
// ---------------------------------------------------------------------------------------------------------------------

interface Art {
  small: ProjectImage;
  pptx: Uint8Array;
}
let art: Art;
beforeAll(async () => {
  const big = await artPng(41, 900, 1200, { transparent: true });
  art = {
    small: await projectImage(await derive(big, { side: 240 }), 'heroi.png'),
    pptx: pptxWith({ 'image1.png': big }),
  };
}, 60_000);

function writeArtProject(id: string): string {
  const doc = imageProject(
    [art.small],
    [
      slideWith('c.s1', [imageObject('c.s1/1', art.small.id, 100, 50, 300, 400)]),
      slideWith('c.s2', [imageObject('c.s2/1', art.small.id, 0, 0, 150, 200)]),
    ],
  );
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-w15-a1-'));
  tmp.push(root);
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'project.json'), serializeDocument({ ...doc.project, id }));
  for (const f of sectionFiles(doc)) writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(f));
  writeFileSync(join(dir, art.small.entry.file), art.small.bytes);
  return dir;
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
  return planSwaps(p.rows, new Set(p.rows.filter((r) => r.marked).map((r) => r.current)), {
    assetIdOf,
    rasterize: sharpRasterize,
    originName: 'Artes.pptx',
    originKind: 'pptx',
  });
}

describe('G13 — Trocar por versões melhores… ("replace")', () => {
  it('puro: só a raster que entra no lugar de UMA antiga e que ainda não está no projeto', () => {
    const e = (id: string): AssetEntry => sampleDerivedEntry(ORIGINAL, id, 'removeBackground');
    const args = {
      swaps: [
        { from: 'a1a1a1a1a1a1a1a1', to: 'b1b1b1b1b1b1b1b1', svg: 'f1f1f1f1f1f1f1f1' },
        { from: 'a2a2a2a2a2a2a2a2', to: 'b2b2b2b2b2b2b2b2' },
        { from: 'a3a3a3a3a3a3a3a3', to: 'b2b2b2b2b2b2b2b2' }, // duas antigas → a mesma nova: ambíguo
        { from: 'a4a4a4a4a4a4a4a4', to: 'b4b4b4b4b4b4b4b4' }, // a nova já existe no projeto
      ],
      entries: {
        b1b1b1b1b1b1b1b1: { ...e('b1b1b1b1b1b1b1b1'), origin: [{ file: 'Artes.pptx' }] },
        f1f1f1f1f1f1f1f1: { ...e('f1f1f1f1f1f1f1f1'), origin: [{ file: 'Artes.pptx' }] },
        b2b2b2b2b2b2b2b2: { ...e('b2b2b2b2b2b2b2b2'), origin: [{ file: 'Artes.pptx' }] },
        b4b4b4b4b4b4b4b4: { ...e('b4b4b4b4b4b4b4b4'), origin: [{ file: 'Artes.pptx' }] },
      },
    };
    const out = withReplaceDerivations(args, { b4b4b4b4b4b4b4b4: {} }, '2026-10-21T00:00:00.000Z');
    expect(out.entries?.['b1b1b1b1b1b1b1b1']?.derivedFrom).toEqual({
      asset: 'a1a1a1a1a1a1a1a1',
      op: 'replace',
      at: '2026-10-21T00:00:00.000Z',
    });
    for (const id of ['f1f1f1f1f1f1f1f1', 'b2b2b2b2b2b2b2b2', 'b4b4b4b4b4b4b4b4'])
      expect(out.entries?.[id]?.derivedFrom, id).toBeUndefined();
    expect(args.entries.b1b1b1b1b1b1b1b1.derivedFrom).toBeUndefined(); // não mexe no plano
    expect(withReplaceDerivations({ swaps: [], entries: {} }, {})).toEqual({ swaps: [], entries: {} });
  });

  it('com "Manter as antigas": a nova leva derivedFrom replace (sobrevive a Salvar/reabrir; integridade sem aviso); sem manter: nada', async () => {
    for (const keepOld of [true, false]) {
      const dir = writeArtProject(keepOld ? 'mantem' : 'limpa');
      const { store, env } = await openDir(dir);
      const plan = await planFor(store.getState().doc as EditorDoc);
      const r = await applyArtSwap(env, plan, undefined, undefined, { keepOld });
      expect(r, String(keepOld)).toEqual({ status: 'applied', dropped: keepOld ? 0 : 1 });
      const to = plan.args.swaps[0]?.to as AssetId;
      const entry = assetsOf(store)[to] as AssetEntry;
      if (keepOld) {
        expect(entry.derivedFrom).toMatchObject({ asset: art.small.id, op: 'replace' });
        expect(assetsOf(store)[art.small.id]).toBeDefined();
      } else expect(entry.derivedFrom).toBeUndefined();
      expect((await saveProject(store)).status).toBe('saved');
      const again = await openDir(dir);
      const p = (again.store.getState().doc as EditorDoc).project;
      expect(p.assets[to]?.derivedFrom?.op, String(keepOld)).toBe(keepOld ? 'replace' : undefined);
      expect(checkProjectIntegrity(p, []).filter((i) => /deriv/.test(i.message))).toEqual([]);
    }
  }, 60_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Teclado de senha com ⌫
// ---------------------------------------------------------------------------------------------------------------------

describe('L07 3 — a tecla ⌫ do Teclado de senha', () => {
  const ulid = seqUlid();
  const slide = 'jogo.s5';
  const def = componentDef('keypad')!;

  function create(doc: EditorDoc, change: (v: KeypadValue) => KeypadValue): { doc: EditorDoc; root: string } {
    const ctx: ComponentContext = { doc, slide, stage: stageOf(doc), selected: [], root: null };
    const value = change(def.create(ctx) as KeypadValue);
    expect(def.problem?.(ctx, value) ?? null).toBeNull();
    const args = componentApplyArgs(def, ctx, null, value, value) as ApplyComponentArgs;
    const r = runCommand(doc, applyComponent, args, { selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });
    expect(savedProblems(r.doc)).toEqual([]); // válido com ENGINE_ACCEPT + integridade (o `left` é do formato)
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    return { doc: r.doc, root: r.selection?.objects[0] as string };
  }

  it('padrão C (como antes); ⌫ = a tecla de baixo à esquerda com `left(v, len(v) - 1)`; relido; voltar ao C', () => {
    const doc0 = logicDoc();
    const plain = create(doc0, (v) => ({ ...v, password: '1234' }));
    const p0 = partsOf(readObject(plain.doc, slide, plain.root)!);
    expect(p0.has('clear')).toBe(true);
    expect(p0.has('backspace')).toBe(false);

    const made = create(doc0, (v) => ({ ...v, password: '1234', erase: 'backspace' }));
    const parts = partsOf(readObject(made.doc, slide, made.root)!);
    expect(parts.has('clear')).toBe(false);
    const back = parts.get('backspace')!;
    const clearBefore = p0.get('clear')!;
    // o mesmo lugar e tamanho do C (o desenho não muda), ≥ 66 pt, texto ⌫
    expect({ x: back.x, y: back.y, w: back.w, h: back.h }).toEqual({
      x: clearBefore.x,
      y: clearBefore.y,
      w: clearBefore.w,
      h: clearBefore.h,
    });
    expect(Math.min(back.w, back.h)).toBeGreaterThanOrEqual(66);
    expect(JSON.stringify(back)).toContain('⌫');
    const v = 'Teclado_digitado';
    expect(back.on?.click).toEqual([backspaceAction(v)]);
    expect(backspaceAction(v)).toEqual({
      do: 'setVar',
      name: v,
      op: 'set',
      value: `left(${v}, len(${v}) - 1)`,
      when: `len(${v}) > 0`,
    });
    // reabrir: a escolha é relida das partes
    const ctx: ComponentContext = { doc: made.doc, slide, stage: stageOf(made.doc), selected: [], root: made.root };
    const reread = def.read(ctx, readObject(made.doc, slide, made.root)!) as KeypadValue;
    expect(reread.erase).toBe('backspace');
    // e de volta ao C
    const args = componentApplyArgs(def, ctx, made.root, reread, { ...reread, erase: 'clear' }) as ApplyComponentArgs;
    const r = runCommand(made.doc, applyComponent, args, { selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });
    const after = partsOf(readObject(r.doc, slide, made.root)!);
    expect(after.has('clear')).toBe(true);
    expect(after.has('backspace')).toBe(false);
  });
});
