// @vitest-environment happy-dom
/**
 * Efeitos Artísticos no EDITOR (27/10 — docs/EFEITOS_ARTISTICOS.md §3 e §6): o modelo puro da lista (trocar, empilhar,
 * Transparência, parâmetros, semente, camadas), os ALVOS (imagem, forma com preenchimento de imagem, fundo do slide),
 * UMA entrada de Desfazer por clique (multisseleção = um lote), o gesto do controle deslizante (prévia sem história →
 * soltar = uma entrada), a prévia ao passar o mouse e o Comparar SÓ no palco (nem Desfazer, nem documento), o
 * `splitColorOps` que preserva o artístico ao Recolorir, a chave da assadura com a versão dos kernels, o motor do Worker
 * (`fxBase`/`fxApply`, `bake` com `maxPixels` e com o tamanho que a op exige), a fila (prioridade, cancelar, base
 * esquecida), a aba na faixa (KeyTip Y, entre Design e Transições, item no Ajustar), os comandos da Pesquisar e a
 * galeria montada. Imagens SINTÉTICAS.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ARTISTIC_EFFECTS, artisticKernelTag } from '@vnbobo/assets/effects';
import { imageVariantKey, type ColorOp, type ImageRef, type ShapeObject, type Slide } from '@vnbobo/format';
import type { SlideView } from '@vnbobo/render';
import { produce } from 'immer';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { applyArtisticChange, endGesture, gestureActive, previewGesture } from '../src/artistic/apply.ts';
import { RIBBON_CONTROLS } from '../src/artistic/artistic.ribbon.tsx';
import { ARTISTIC_COMMANDS, resetArtistic } from '../src/artistic/commands.ts';
import { ARTISTIC_FORMAT_SECTIONS } from '../src/artistic/format-section.tsx';
import { createFxQueue, setFxQueue, type FxQueue } from '../src/artistic/fx-queue.ts';
import { ArtisticGallery, pickEffect } from '../src/artistic/gallery.tsx';
import {
  activeIndex,
  artisticOf,
  artisticTargets,
  chooseEffect,
  moveLayer,
  nextSeed,
  parseDisplayNumber,
  reseed,
  setParam,
  setTransparency,
  withArtistic,
  type ArtisticOp,
} from '../src/artistic/model.ts';
import { downscaleRgba, sampleImage } from '../src/artistic/pixels.ts';
import {
  endPreview,
  hoverPreview,
  registerStage,
  resetStagePreview,
  startCompare,
  endCompare,
  stageMode,
} from '../src/artistic/stage-preview.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { createImageToolsClient, setImageLoader, type ImageToolsClient } from '../src/image-tools/client.ts';
import { FX_ENGINE, createImageToolsEngine } from '../src/image-tools/engine.ts';
import { decodePng } from '../src/image-tools/png.ts';
import { FX_BASE_MISSING, type ToImageWorker } from '../src/image-tools/protocol.ts';
import { bakeKeyOf, COLOR_BAKE, installColorBake, setArtisticBakePreview } from '../src/insert/color-bake.ts';
import { joinColorOps, splitColorOps } from '../src/panes/format/model.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { rootKeyTips } from '../src/ribbon/keytips.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { QUICK_ACCESS, RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { IMG, IMG2, syntheticDoc } from './doc-fixture.ts';
import { nodeDeps, nodeInflate, synthPng } from './image-tools-support.ts';
import { circle, render as renderSynth } from './image-tools-synth.ts';
import { seqUlid } from './support.ts';

const S1 = 'a.s1';
const S4 = 'a.s4';
const PHOTO = 'a.s1/12';
const BOX = 'a.s1/11';

const fx = (effect: string, extra: Partial<ArtisticOp> = {}): ArtisticOp =>
  ({ op: 'artistic', effect, ...extra }) as ArtisticOp;

/** Fixture com a caixa `a.s1/11` preenchida com imagem (alvo 2). */
function doc(): EditorDoc {
  return produce(syntheticDoc(), (d) => {
    const g = d.slides[S1]!.objects.find((o) => o.kind === 'group');
    const box = g && g.kind === 'group' ? (g.children.find((c) => c.id === BOX) as ShapeObject) : null;
    if (box) box.fill = { type: 'image', image: { asset: IMG2 }, mode: 'stretch' };
  });
}

function rig(): { store: EditorStore; env: EditorEnv } {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc(), 'teste');
  const env: EditorEnv = {
    store,
    source: null,
    assets: {
      imageUrl: (ref: ImageRef) => `test://img/${imageVariantKey(ref)}`,
      mediaUrl: (a: string) => `test://media/${a}`,
    } as unknown as EditorEnv['assets'],
  };
  return { store, env };
}

const opsOf = (store: EditorStore, slide: string, id: string): readonly ColorOp[] => {
  const o = readObject(store.getState().doc!, slide, id);
  if (o?.kind === 'image') return o.image.colorOps ?? [];
  if (o?.kind === 'shape' && o.fill?.type === 'image') return o.fill.image.colorOps ?? [];
  return [];
};

const undoCount = (store: EditorStore): number => store.getState().history.past.length;

let png: Uint8Array;
let queue: FxQueue;
let client: ImageToolsClient;
const sent: ToImageWorker['type'][] = [];

beforeAll(async () => {
  const img = renderSynth({
    name: 'efx',
    w: 120,
    h: 90,
    bg: { kind: 'flat', a: [240, 230, 210] },
    shapes: [circle(60, 45, 30, [200, 60, 40])],
  });
  png = await synthPng(img);
  setImageLoader(async () => new Blob([png as BlobPart], { type: 'image/png' }));
  const inner = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
  client = {
    usesWorker: false,
    newSession: () => inner.newSession(),
    request: (msg) => {
      sent.push(msg.type);
      return inner.request(msg);
    },
    dispose: () => inner.dispose(),
  };
  let n = 0;
  queue = createFxQueue({ client: () => client, createUrl: () => `blob:fx/${++n}`, revokeUrl: () => undefined });
  setFxQueue(queue);
});
afterEach(() => {
  cleanup();
  resetStagePreview();
  registerStage(null);
});
afterAll(() => {
  setImageLoader(null);
  setFxQueue(null);
  client.dispose();
});

describe('modelo da lista de efeitos', () => {
  it('galeria TROCA a ativa, Empilhar acrescenta (até 3), "Nenhum" tira; trocar mantém a semente', () => {
    expect(chooseEffect([], 'blur')).toEqual([fx('blur')]);
    expect(chooseEffect([fx('film-grain', { seed: 7 })], 'vhs')).toEqual([fx('vhs', { seed: 7 })]);
    expect(chooseEffect([fx('blur')], 'noir', { stack: true })).toEqual([fx('blur'), fx('noir')]);
    const three = [fx('blur'), fx('noir'), fx('crt')];
    expect(chooseEffect(three, 'vhs', { stack: true })).toEqual([fx('blur'), fx('noir'), fx('vhs')]);
    expect(chooseEffect(three, 'vhs', { layer: 0 })).toEqual([fx('vhs'), fx('noir'), fx('crt')]);
    expect(chooseEffect(three, null, { layer: 1 })).toEqual([fx('blur'), fx('crt')]);
    const same = [fx('blur', { params: { radius: 0.02 } })];
    expect(chooseEffect(same, 'blur')).toEqual(same);
    expect(activeIndex(three, null)).toBe(2);
    expect(activeIndex(three, 9)).toBe(2);
    expect(activeIndex([], 0)).toBe(-1);
  });

  it('Transparência = 1 − amount (0 % sem a chave); parâmetro igual ao padrão sai; semente nova só nos aleatórios', () => {
    expect(setTransparency([fx('blur')], 0, 0.25)).toEqual([fx('blur', { amount: 0.75 })]);
    expect(setTransparency([fx('blur', { amount: 0.5 })], 0, 0)).toEqual([fx('blur')]);
    const def = ARTISTIC_EFFECTS.find((d) => d.params.some((p) => p.kind === 'number'))!;
    const spec = def.params.find((p) => p.kind === 'number')!;
    const other = spec.kind === 'number' ? (spec.default === spec.max ? spec.min : spec.max) : 0;
    const set = setParam([fx(def.id)], 0, spec, other);
    expect(set[0]?.params?.[spec.key]).toBe(other);
    expect(setParam(set, 0, spec, spec.default)).toEqual([fx(def.id)]);
    const seeded = ARTISTIC_EFFECTS.find((d) => d.seeded)!;
    const plain = ARTISTIC_EFFECTS.find((d) => !d.seeded)!;
    expect(reseed([fx(seeded.id)], 0)[0]?.seed).toBe(nextSeed(undefined));
    expect(reseed([fx(plain.id)], 0)).toEqual([fx(plain.id)]);
    expect(nextSeed(5)).toBe(nextSeed(5));
    expect(nextSeed(5)).not.toBe(5);
    expect(moveLayer([fx('blur'), fx('noir')], 0, 1)).toEqual([fx('noir'), fx('blur')]);
  });

  it('artísticos sempre POR ÚLTIMO; Recolorir (split/join) não apaga o efeito', () => {
    const ops: ColorOp[] = [{ op: 'lum', bright: 0.2, contrast: 0 }, fx('noir')];
    expect(withArtistic(ops, [fx('blur')])).toEqual([{ op: 'lum', bright: 0.2, contrast: 0 }, fx('blur')]);
    const p = splitColorOps(ops);
    expect(p.artistic).toEqual([fx('noir')]);
    const recolored = joinColorOps({ ...p, color: [{ op: 'grayscale' }] });
    expect(recolored).toEqual([{ op: 'grayscale' }, { op: 'lum', bright: 0.2, contrast: 0 }, fx('noir')]);
    expect(joinColorOps({ color: [], lum: null, transparent: null })).toEqual([]);
  });

  it('números na unidade da interface: % do menor lado, %, graus, contagem', () => {
    const side = { key: 'r', label: 'Raio', kind: 'number', unit: 'side', min: 0, max: 0.1, default: 0.02 } as const;
    expect(parseDisplayNumber(side, '5%')).toBeCloseTo(0.05);
    expect(parseDisplayNumber(side, '50')).toBe(0.1);
    expect(parseDisplayNumber(side, 'x')).toBeNull();
  });
});

describe('alvos e Desfazer', () => {
  it('imagem, forma com imagem e — sem seleção — o fundo de imagem do slide', () => {
    const { store } = rig();
    const d = store.getState().doc!;
    expect(artisticTargets(d, S1, [PHOTO, BOX]).map((t) => t.kind)).toEqual(['image', 'shapeFill']);
    expect(artisticTargets(d, S4, []).map((t) => t.kind)).toEqual(['background']);
    expect(artisticTargets(d, 'a.s2', [])).toEqual([]);
  });

  it('um clique = UMA entrada para toda a multisseleção; Desfazer volta tudo; Redefinir tira só o artístico', () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S1, objects: [PHOTO, BOX] }));
    const before = undoCount(store);
    expect(pickEffect(env, 'pencil-sketch')).toBe(true);
    expect(undoCount(store)).toBe(before + 1);
    expect(store.getState().history.past.at(-1)?.label).toMatch(/^Efeito Artístico: /);
    expect(artisticOf(opsOf(store, S1, PHOTO))).toEqual([fx('pencil-sketch')]);
    expect(artisticOf(opsOf(store, S1, BOX))).toEqual([fx('pencil-sketch')]);
    applyArtisticChange(env, (l) => setTransparency(l, 0, 0.4), 'T');
    expect(artisticOf(opsOf(store, S1, PHOTO))[0]?.amount).toBe(0.6);
    expect(resetArtistic(env)).toBe(true);
    expect(opsOf(store, S1, PHOTO)).toEqual([]);
    store.getState().undo();
    store.getState().undo();
    store.getState().undo();
    expect(opsOf(store, S1, PHOTO)).toEqual([]);
    expect(opsOf(store, S1, BOX)).toEqual([]);
  });

  it('sem seleção: o fundo de imagem do slide recebe o efeito', () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S4, objects: [] }));
    expect(pickEffect(env, 'noir')).toBe(true);
    const bg = viewSlide(store.getState().doc!, S4)!.background;
    expect(bg.type === 'image' && bg.image.colorOps).toEqual([fx('noir')]);
  });

  it('controle deslizante: arrastar = prévia SEM história; soltar = UMA entrada; cancelar = documento igual', () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S1, objects: [PHOTO] }));
    pickEffect(env, 'blur');
    const n = undoCount(store);
    const docBefore = store.getState().doc;
    for (const t of [0.1, 0.3, 0.5]) previewGesture(env, (l) => setTransparency(l, 0, t), 'Transparência');
    expect(gestureActive()).toBe(true);
    expect(undoCount(store)).toBe(n);
    expect(artisticOf(opsOf(store, S1, PHOTO))[0]?.amount).toBe(0.5);
    expect(endGesture(env, false)).toBe(false);
    expect(store.getState().doc).toBe(docBefore);
    for (const t of [0.2, 0.7]) previewGesture(env, (l) => setTransparency(l, 0, t), 'Transparência');
    expect(endGesture(env, true)).toBe(true);
    expect(undoCount(store)).toBe(n + 1);
    expect(artisticOf(opsOf(store, S1, PHOTO))[0]?.amount).toBe(0.3);
  });
});

/** Um `SlideView` falso com a imagem do objeto e o fundo (`.nv-bg` + `<pattern>`). */
function fakeView(): SlideView {
  const root = document.createElement('div');
  root.innerHTML = `<svg><defs><pattern id="i1"><image href="test://img/bg"></image></pattern></defs></svg>
    <svg class="nv-bg"><rect fill="url(#i1)"></rect></svg><div id="photo"><img src="test://img/photo"></div>`;
  document.body.appendChild(root);
  const photo = root.querySelector('#photo') as HTMLElement;
  return {
    root,
    get: (id: string) => (id === PHOTO ? { el: photo } : undefined),
  } as unknown as SlideView;
}

describe('prévia e Comparar só no palco', () => {
  it('passar o mouse troca a imagem no palco (base reduzida no Worker) sem Desfazer nem documento; sair volta', async () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S1, objects: [PHOTO] }));
    const view = fakeView();
    registerStage({ slide: S1, view: () => view });
    const doc0 = store.getState().doc;
    const n = undoCount(store);
    const targets = artisticTargets(store.getState().doc, S1, [PHOTO]);
    const shown = await hoverPreview(env, targets, (t) => chooseEffect(artisticOf(t.ref.colorOps), 'noir'), 0);
    expect(shown).toBe(true);
    expect(stageMode()).toBe('preview');
    const img = view.root.querySelector('#photo img')!;
    expect(img.getAttribute('src')).toMatch(/^blob:fx\//);
    expect(store.getState().doc).toBe(doc0);
    expect(undoCount(store)).toBe(n);
    expect(sent).toContain('fxBase');
    expect(sent).toContain('fxApply');
    endPreview();
    expect(img.getAttribute('src')).toBe('test://img/photo');
    // a 2ª vez sai do cache (nenhum pedido novo ao Worker)
    const before = sent.length;
    await hoverPreview(env, targets, (t) => chooseEffect(artisticOf(t.ref.colorOps), 'noir'), 0);
    expect(sent.length).toBe(before);
    endPreview();
  });

  it('passar rápido: a prévia de antes é cancelada (atraso de 120 ms)', async () => {
    const { store, env } = rig();
    const targets = artisticTargets(store.getState().doc, S1, [PHOTO]);
    registerStage({ slide: S1, view: () => fakeView() });
    const a = hoverPreview(env, targets, () => [fx('blur')]);
    const b = hoverPreview(env, targets, () => [fx('vhs')], 0);
    expect(await a).toBe(false);
    expect(await b).toBe(true);
  });

  it('fundo do slide: troca a imagem do <pattern> usado pelo .nv-bg', async () => {
    const { store, env } = rig();
    const view = fakeView();
    registerStage({ slide: S4, view: () => view });
    const targets = artisticTargets(store.getState().doc, S4, []);
    await hoverPreview(env, targets, () => [fx('vignette')], 0);
    expect(view.root.querySelector('pattern image')!.getAttribute('href')).toMatch(/^blob:fx\//);
    endPreview();
    expect(view.root.querySelector('pattern image')!.getAttribute('href')).toBe('test://img/bg');
  });

  it('Comparar mostra a imagem SEM os artísticos (as cores ficam) e não muda o documento', () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S1, objects: [PHOTO] }));
    applyArtisticChange(env, () => [fx('crt')], 'x');
    const view = fakeView();
    registerStage({ slide: S1, view: () => view });
    const doc0 = store.getState().doc;
    const targets = artisticTargets(doc0, S1, [PHOTO]);
    expect(startCompare(env, targets)).toBe(1);
    expect(view.root.querySelector('#photo img')!.getAttribute('src')).toBe(`test://img/${IMG}`);
    expect(store.getState().doc).toBe(doc0);
    endCompare();
    expect(view.root.querySelector('#photo img')!.getAttribute('src')).toBe('test://img/photo');
  });
});

describe('assadura (palco) e Worker', () => {
  it('chave com a versão dos kernels só com efeito artístico (cache antigo intacto)', () => {
    const ref: ImageRef = { asset: IMG, colorOps: [{ op: 'grayscale' }] };
    expect(bakeKeyOf(ref)).toBe(imageVariantKey(ref));
    const art: ImageRef = { asset: IMG, colorOps: [{ op: 'grayscale' }, fx('noir')] };
    expect(bakeKeyOf(art)).toBe(`${imageVariantKey(art)}${COLOR_BAKE.fxSeparator}${artisticKernelTag(art.colorOps!)}`);
  });

  it('prévia ligada: a assadura nova com efeito é REDUZIDA e não é lembrada', async () => {
    const { store } = rig();
    const calls: { ops: readonly ColorOp[]; max?: number }[] = [];
    const storage = new Map<string, string>();
    const env: EditorEnv = {
      store,
      source: { kind: 'dev', key: 'dev:t', label: 't' } as unknown as EditorEnv['source'],
      assets: {
        imageUrl: (ref: ImageRef) => `/img/${imageVariantKey(ref)}`,
        mediaUrl: (a: string) => `/media/${a}`,
      } as unknown as EditorEnv['assets'],
    };
    const h = installColorBake(env, {
      load: async () => new Blob(['x']),
      bake: async (_b, ops, _m, o) => {
        calls.push({ ops, ...(o?.maxPixels ? { max: o.maxPixels } : {}) });
        return new Blob(['y']);
      },
      createUrl: () => 'blob:baked',
      revokeUrl: () => undefined,
      root: () => document,
      storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) },
    })!;
    setArtisticBakePreview(true);
    env.assets!.imageUrl({ asset: IMG, colorOps: [fx('vhs')] });
    await h.idle();
    setArtisticBakePreview(false);
    expect(calls).toEqual([{ ops: [fx('vhs')], max: COLOR_BAKE.previewPixels }]);
    expect(h.stats().remembered).toBe(0);
    env.assets!.imageUrl({ asset: IMG, colorOps: [fx('vhs')] });
    await h.idle();
    expect(calls[1]).toEqual({ ops: [fx('vhs')] });
    expect(h.stats().remembered).toBe(1);
    h.dispose();
  });

  it('motor: bake com efeito artístico (tamanho passado) e maxPixels; fxBase reduz e fxApply devolve PNG', async () => {
    const e = createImageToolsEngine(nodeDeps());
    const blob = new Blob([png as BlobPart], { type: 'image/png' });
    const r = await e.handle({ type: 'bake', id: 1, blob, ops: [fx('noir')], maxPixels: 2700 });
    expect(r.reply.type).toBe('baked');
    const out = await decodePng(new Uint8Array(await (r.reply as { blob: Blob }).blob.arrayBuffer()), nodeInflate);
    expect(out!.w * out!.h).toBeLessThanOrEqual(2700);
    expect(out!.w / out!.h).toBeCloseTo(120 / 90, 1);
    const b = await e.handle({ type: 'fxBase', id: 2, token: 't', blob, ops: [{ op: 'grayscale' }], maxPixels: 1200 });
    expect(b.reply).toMatchObject({ type: 'fxBased', w: 40, h: 30 });
    const a = await e.handle({ type: 'fxApply', id: 3, token: 't', ops: [fx('pixel-art')] });
    expect(a.reply.type).toBe('fxApplied');
    const miss = await e.handle({ type: 'fxApply', id: 4, token: 'nope', ops: [] });
    expect(miss.reply).toMatchObject({ type: 'error', message: FX_BASE_MISSING });
    const s = await e.handle({ type: 'fxBase', id: 5, token: 'sample', ops: [], maxPixels: 10_000 });
    expect(s.reply).toMatchObject({ type: 'fxBased' });
    expect(FX_ENGINE.bases).toBeGreaterThanOrEqual(2);
  });

  it('redução por área sem halo: borda transparente não escurece; amostra sintética opaca', () => {
    const w = 4;
    const src = new Uint8Array(w * w * 4);
    for (let i = 0; i < w * w; i++) {
      const x = i % w;
      src.set(x < 2 ? [255, 255, 255, 255] : [0, 0, 0, 0], i * 4);
    }
    const d = downscaleRgba(src, w, w, 4);
    expect([d.w, d.h]).toEqual([2, 2]);
    expect(Array.from(d.rgba.subarray(0, 4))).toEqual([255, 255, 255, 255]);
    expect(Array.from(d.rgba.subarray(4, 8))).toEqual([0, 0, 0, 0]);
    const s = sampleImage(64, 48);
    expect(s.rgba.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
  });

  it('fila: prioridade menor sai antes; cancelar tira da fila; base esquecida é reenviada uma vez', async () => {
    const order: string[] = [];
    let missOnce = true;
    const fake: ImageToolsClient = {
      usesWorker: false,
      newSession: () => 0,
      dispose: () => undefined,
      request: async (msg) => {
        if (msg.type === 'fxBase') return { type: 'fxBased', id: 0, w: 1, h: 1, ms: 0 };
        if (msg.type === 'fxApply') {
          const name = (msg.ops[0] as ArtisticOp | undefined)?.effect ?? 'none';
          if (name === 'glitch' && missOnce) {
            missOnce = false;
            return { type: 'error', id: 0, message: FX_BASE_MISSING };
          }
          order.push(name);
          return { type: 'fxApplied', id: 0, blob: new Blob(['p']), w: 1, h: 1, ms: 1 };
        }
        return { type: 'error', id: 0, message: 'x' };
      },
    };
    const q = createFxQueue({ client: () => fake, createUrl: () => 'blob:q', revokeUrl: () => undefined });
    const src = { token: 's', baseOps: [], maxPixels: 10 };
    const first = q.render(src, [fx('blur')], 2);
    const low = q.render(src, [fx('noir')], 2);
    const gone = q.render(src, [fx('vhs')], 2);
    const high = q.render(src, [fx('glitch')], 0);
    gone.cancel();
    await Promise.all([first.promise, low.promise, high.promise]);
    expect(order).toEqual(['blur', 'glitch', 'noir']);
    expect(await gone.promise).toBeNull();
    expect(q.cached(src, [fx('glitch')])).toBeTruthy();
    q.dispose();
  });
});

describe('faixa, comandos e galeria', () => {
  it('aba Efeitos Artísticos entre Design e Transições, KeyTip Y única; item no Ajustar depois de Cor', () => {
    const ids = RIBBON_TABS.map((t) => t.id);
    expect(ids.indexOf('artisticEffects')).toBe(ids.indexOf('design') + 1);
    expect(ids.indexOf('transitions')).toBe(ids.indexOf('artisticEffects') + 1);
    const tab = RIBBON_TABS.find((t) => t.id === 'artisticEffects')!;
    expect(tab.label).toBe('Efeitos Artísticos');
    expect(tab.contextual).toBeUndefined();
    const tips = [...rootKeyTips(RIBBON_TABS, QUICK_ACCESS).values()];
    expect(tips.filter((t) => t === 'Y')).toHaveLength(1);
    expect(tab.groups.map((g) => g.id)).toEqual(['imageEffects', 'compare', 'slideFilter']);
    const adjust = RIBBON_TABS.find((t) => t.id === 'pictureFormat')!.groups.find((g) => g.id === 'adjust')!;
    const items = adjust.items.map((i) => ('command' in i ? i.command : i.control));
    expect(items.indexOf('picture.artisticEffects')).toBe(items.indexOf('picture.color') + 1);
  });

  it('controles e comandos REAIS (os do filtro ficam planejados até a outra tarefa); Pesquisar acha pelo nome', () => {
    const controls = createControlRegistry();
    for (const id of [
      'artistic.gallery',
      'artistic.amount',
      'artistic.layers',
      'artistic.compare',
      'picture.artisticEffects',
    ])
      expect(controls.get(id)?.component, id).toBeTruthy();
    expect(RIBBON_CONTROLS).toHaveLength(5);
    const reg = createRegistry();
    for (const id of ['artistic.options', 'artistic.reseed', 'artistic.reset', 'artistic.stack'])
      expect(reg.get(id)?.pending, id).toBeUndefined();
    expect(ARTISTIC_COMMANDS.filter((c) => c.id.startsWith('artistic.effect.'))).toHaveLength(ARTISTIC_EFFECTS.length);
    const index = buildSearchIndex(reg, controls);
    const water = ARTISTIC_EFFECTS.find((d) => d.id === 'watercolor-sponge')!;
    expect(
      searchEntries(index, water.label.slice(0, 6)).some((e) => e.id === 'artistic.effect.watercolor-sponge'),
    ).toBe(true);
    // o nome em inglês do PowerPoint também acha
    const pp = ARTISTIC_EFFECTS.find((d) => d.powerpoint?.includes('/'))!;
    const en = pp.powerpoint!.split('/').at(-1)!.trim();
    expect(searchEntries(index, en, 50).some((e) => e.id === `artistic.effect.${pp.id}`)).toBe(true);
    expect(searchEntries(index, 'opcoes')[0]).toMatchObject({ id: 'file.options' });
  });

  it('seção do painel: Imagem com imagem; Preenchimento com fundo de imagem', () => {
    const { store, env } = rig();
    const d = store.getState().doc!;
    const sec = ARTISTIC_FORMAT_SECTIONS[0]!;
    const ctx = (slide: string, ids: string[], tab: 'picture' | 'fill', background: boolean) => ({
      env,
      doc: d,
      slideId: slide,
      slide: viewSlide(d, slide) as Slide,
      objects: ids.map((id) => readObject(d, slide, id)!),
      background,
      tab,
    });
    expect(sec.when!(ctx(S1, [PHOTO], 'picture', false))).toBe(true);
    expect(sec.when!(ctx(S4, [], 'fill', true))).toBe(true);
    expect(sec.when!(ctx('a.s2', [], 'fill', true))).toBe(false);
    expect(sec.when!(ctx(S1, [BOX], 'fill', false))).toBe(true);
  });

  it('galeria: "Nenhum" + 64 por categoria, miniaturas assadas no Worker, clique = uma entrada', async () => {
    const { store, env } = rig();
    act(() => store.getState().select({ slide: S1, objects: [PHOTO] }));
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>
          <ArtisticGallery env={env} />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const tiles = document.querySelectorAll('[data-effect]');
    expect(tiles).toHaveLength(ARTISTIC_EFFECTS.length + 1);
    expect(document.querySelectorAll('[data-category]').length).toBeGreaterThanOrEqual(8);
    await waitFor(() => expect(document.querySelectorAll('[data-fx-thumb="ready"]').length).toBeGreaterThan(10), {
      timeout: 60_000,
    });
    const n = undoCount(store);
    act(() => void fireEvent.click(screen.getByRole('button', { name: ARTISTIC_EFFECTS[0]!.label })));
    expect(undoCount(store)).toBe(n + 1);
    expect(artisticOf(opsOf(store, S1, PHOTO))).toEqual([fx(ARTISTIC_EFFECTS[0]!.id)]);
    await waitFor(() =>
      expect(document.querySelector(`[data-effect="${ARTISTIC_EFFECTS[0]!.id}"]`)!.getAttribute('aria-pressed')).toBe(
        'true',
      ),
    );
  }, 120_000);
});
