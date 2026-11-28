/**
 * E08 — operações de cor ASSADAS NO NAVEGADOR para o palco do editor (`insert/color-bake.ts`, contorno
 * do pedido 1): a combinação nova de cores (que o servidor local não assa) troca de URL no palco;
 * a que veio do disco fica com a fonte; chaves lembradas depois de gravar/recarregar; uma assadura por
 * asset esperando (o controle deslizante não enfileira tudo); falha volta à URL da fonte; `dispose`
 * devolve o resolvedor. O assar de verdade (canvas) é conferido no Edge (`e2e/E08-insert-format.ts`).
 */
import type { ColorOp, ImageObject, ImageRef } from '@vnbobo/format';
import { forEachObject, imageVariantKey } from '@vnbobo/format';
import { produce } from 'immer';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { setPicture } from '../src/doc/commands/format.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import type { ProjectSource } from '../src/io/source.ts';
import {
  canBakeInBrowser,
  COLOR_BAKE,
  installColorBake,
  type ColorBakeDeps,
  type ColorBakeHandle,
} from '../src/insert/color-bake.ts';
import { IMG, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const S1 = 'a.s1';
const PHOTO = 'a.s1/12';
const GRAY: ColorOp[] = [{ op: 'grayscale' }];

/** Fixture com a foto JÁ com uma operação de cor no disco (duotom). */
function diskDoc(): EditorDoc {
  return produce(syntheticDoc(), (d) => {
    forEachObject(d.slides[S1]!.objects, (o) => {
      if (o.id === PHOTO) (o as ImageObject).image.colorOps = [{ op: 'biLevel', threshold: 0.5 }];
    });
  });
}

interface Rig {
  store: EditorStore;
  env: EditorEnv;
  handle: ColorBakeHandle;
  baked: { key: string; ops: readonly ColorOp[] }[];
  revoked: string[];
  storage: Map<string, string>;
  /** Assaduras seguradas até `release()` (quando `hold`). */
  release(): void;
}

let rigs: Rig[] = [];
afterEach(() => {
  for (const r of rigs) r.handle.dispose();
  rigs = [];
  document.body.innerHTML = '';
});

function rig(
  opts: { hold?: boolean; fail?: (ops: readonly ColorOp[]) => boolean; storage?: Map<string, string> } = {},
): Rig {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(diskDoc(), 'teste');
  const source = { kind: 'dev', key: 'dev:local/teste', label: 'teste' } as unknown as ProjectSource;
  const assets = {
    imageUrl: (ref: ImageRef) => `/img/${imageVariantKey(ref)}`,
    mediaUrl: (asset: string) => `/media/${asset}`,
    thumbUrl: (ref: ImageRef, w: number) => `/img/${imageVariantKey(ref)}?w=${w}`,
  };
  const env: EditorEnv = { store, source, assets };
  const baked: Rig['baked'] = [];
  const revoked: string[] = [];
  const storage = opts.storage ?? new Map<string, string>();
  let gate: () => void = () => undefined;
  let held = new Promise<void>((r) => (gate = r));
  if (!opts.hold) gate();
  let n = 0;
  const deps: Partial<ColorBakeDeps> = {
    load: async (asset) => new Blob([asset]),
    bake: async (_blob, ops) => {
      await held;
      if (opts.fail?.(ops)) throw new Error('não decodifica');
      return new Blob([JSON.stringify(ops)], { type: 'image/png' });
    },
    createUrl: (b) => {
      n++;
      void b;
      return `blob:baked/${n}`;
    },
    revokeUrl: (u) => void revoked.push(u),
    root: () => document,
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) },
  };
  // registra o que foi assado (pela chave) embrulhando o `bake`
  const inner = deps.bake!;
  deps.bake = async (blob, ops, mime) => {
    const out = await inner(blob, ops, mime);
    baked.push({ key: imageVariantKey({ asset: IMG, colorOps: [...ops] }), ops });
    return out;
  };
  const handle = installColorBake(env, deps);
  if (!handle) throw new Error('não instalou');
  const r: Rig = {
    store,
    env,
    handle,
    baked,
    revoked,
    storage,
    release: () => {
      gate();
      held = Promise.resolve();
    },
  };
  rigs.push(r);
  return r;
}

const photoRef = (store: EditorStore): ImageRef => (readObject(store.getState().doc!, S1, PHOTO) as ImageObject).image;
const urlOf = (r: Rig, ref: ImageRef): string => r.env.assets!.imageUrl(ref, { w: 60, h: 40 });

/** Põe um `<img>` do palco com a URL que o render recebeu. */
function stageImg(src: string): HTMLImageElement {
  const img = document.createElement('img');
  img.setAttribute('src', src);
  document.body.appendChild(img);
  return img;
}

describe('cores assadas no navegador (palco do editor)', () => {
  it('sem canvas (happy-dom) e sem `bake` injetado não embrulha nada', () => {
    expect(canBakeInBrowser()).toBe(false);
    const store = createEditorStore({ newUlid: seqUlid() });
    const assets = { imageUrl: () => 'x', mediaUrl: () => 'y' };
    const env: EditorEnv = { store, source: { key: 'k' } as unknown as ProjectSource, assets };
    expect(installColorBake(env)).toBeNull();
    expect(installColorBake({ ...env, assets: null })).toBeNull();
  });

  it('sem operações de cor e a chave que veio do DISCO: a URL da fonte, sem assar', async () => {
    const r = rig();
    expect(urlOf(r, { asset: IMG })).toBe(`/img/${IMG}`);
    const disk = photoRef(r.store);
    expect(urlOf(r, disk)).toBe(`/img/${imageVariantKey(disk)}`);
    await r.handle.idle();
    expect(r.baked).toEqual([]);
    expect(r.handle.stats().remembered).toBe(0);
  });

  it('Cor › Escala de Cinza (chave nova): URL marcada já, depois a assada no palco e nas próximas montagens', async () => {
    const r = rig({ hold: true });
    r.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    const ref = photoRef(r.store);
    const key = imageVariantKey(ref);
    const first = urlOf(r, ref);
    expect(first).toBe(`/img/${key}#${COLOR_BAKE.marker}${key}`);
    const img = stageImg(first);
    // a miniatura pede a reduzida da fonte, marcada com a MESMA chave
    const thumb = (r.env.assets as unknown as { thumbUrl(ref: ImageRef, w: number): string }).thumbUrl(ref, 160);
    expect(thumb).toBe(`/img/${key}?w=160#${COLOR_BAKE.marker}${key}`);
    const mini = stageImg(thumb);
    r.release();
    await r.handle.idle();
    expect(r.baked.map((b) => b.ops)).toEqual([GRAY]);
    expect(img.getAttribute('src')).toBe('blob:baked/1');
    expect(mini.getAttribute('src')).toBe('blob:baked/1');
    expect(urlOf(r, ref)).toBe('blob:baked/1');
    // lembrada por projeto (gravar e recarregar: o servidor ainda serviria o original)
    expect(JSON.parse(r.storage.get(`${COLOR_BAKE.storageKey}:dev:local/teste`)!)).toEqual([key]);
  });

  it('elementos SVG (`<image href>`) e fundo de texto (`background-image`) também trocam', async () => {
    const r = rig({ hold: true });
    r.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    const ref = photoRef(r.store);
    const u = urlOf(r, ref);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    image.setAttribute('href', u);
    svg.appendChild(image);
    const span = document.createElement('span');
    span.style.backgroundImage = `url("${u}")`;
    document.body.append(svg, span);
    r.release();
    await r.handle.idle();
    expect(image.getAttribute('href')).toBe('blob:baked/1');
    expect(span.style.backgroundImage).toContain('blob:baked/1');
    expect(span.style.backgroundImage).not.toContain(COLOR_BAKE.marker);
  });

  it('depois de gravar e "recarregar" (chave no disco E lembrada): continua assando', async () => {
    const storage = new Map<string, string>();
    const a = rig({ storage });
    a.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    const ref = photoRef(a.store);
    urlOf(a, ref);
    await a.handle.idle();
    a.store.getState().markSaved();
    expect(a.store.getState().isDirty()).toBe(false);
    a.handle.dispose();
    // nova página: o documento aberto JÁ tem a chave (gravada) — o lembrete manda assar
    const b = rig({ storage });
    b.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    b.store.getState().markSaved();
    const again = photoRef(b.store);
    expect(urlOf(b, again)).toContain(`#${COLOR_BAKE.marker}`);
    await b.handle.idle();
    expect(urlOf(b, again)).toMatch(/^blob:baked\//);
  });

  it('arrastar o Brilho: uma assadura esperando por asset (a mais nova) e a última assada como provisória', async () => {
    const r = rig({ hold: true });
    const lum = (b: number): ColorOp[] => [{ op: 'lum', bright: b, contrast: 0 }];
    const refs = [0.1, 0.2, 0.3, 0.4].map((b) => ({ asset: IMG, colorOps: lum(b) }) as ImageRef);
    for (const ref of refs) stageImg(urlOf(r, ref));
    r.release();
    await r.handle.idle();
    // 0,1 começou (e 0,2 também: duas ao mesmo tempo, assets iguais), 0,3 foi substituída por 0,4
    const done = r.baked.map((b) => (b.ops[0] as { bright: number }).bright).sort();
    expect(done).toEqual([0.1, 0.2, 0.4]);
    // a próxima combinação nova mostra a última assada do mesmo asset enquanto assa
    const next = { asset: IMG, colorOps: lum(0.5) } as ImageRef;
    const interim = urlOf(r, next);
    expect(interim).toMatch(new RegExp(`^blob:baked/\\d#${COLOR_BAKE.marker}${imageVariantKey(next)}$`));
    await r.handle.idle();
    expect(urlOf(r, next)).toMatch(/^blob:baked\/\d$/);
  });

  it('falha ao assar (imagem que o navegador não decodifica): volta à URL da fonte, sem marca', async () => {
    const r = rig({ hold: true, fail: () => true });
    r.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    const ref = photoRef(r.store);
    const key = imageVariantKey(ref);
    const img = stageImg(urlOf(r, ref));
    r.release();
    await r.handle.idle();
    expect(img.getAttribute('src')).toBe(`/img/${key}`);
    expect(urlOf(r, ref)).toBe(`/img/${key}`);
    expect(r.handle.stats().failed).toBe(1);
  });

  it('dispose devolve o resolvedor original e solta as URLs assadas', async () => {
    const r = rig();
    const before = r.env.assets!.imageUrl;
    r.store.getState().dispatch(setPicture, { slide: S1, ids: [PHOTO], colorOps: GRAY });
    urlOf(r, photoRef(r.store));
    await r.handle.idle();
    r.handle.dispose();
    expect(r.env.assets!.imageUrl).not.toBe(before);
    expect(urlOf(r, photoRef(r.store))).toBe(`/img/${imageVariantKey(photoRef(r.store))}`);
    expect(r.revoked).toEqual(['blob:baked/1']);
  });
});
