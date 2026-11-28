// @vitest-environment happy-dom
/**
 * M1 — **Pasta do computador: cores exatas** (`bake-folder.ts`, PLANO_F7 M1 pronto (d), a parte que não precisa do
 * Edge): o resolvedor de imagens da fonte embrulhado ATRÁS DO GANCHO pedido (`io/assets.ts`). Só numa PASTA e só em
 * imagem com `colorOps`: a URL de sempre volta na hora, marcada; o Worker assa; os elementos marcados (img, `<image>`
 * do SVG, fundo por CSS) trocam para a assada; as próximas montagens já recebem a assada; falha = fica a original;
 * trocar de pasta zera; `dispose` devolve o resolvedor. A assadura de verdade (o motor, com dependências de Node) é a
 * mesma do build — conferida pixel a pixel em `image-tools-pixels.test.ts`; contra o servidor no Edge, no roteiro
 * `e2e/F7-M1-remove-bg.ts`.
 */
import type { ColorOp, ImageRef } from '@vnbobo/format';
import { imageVariantKey } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { createImageToolsClient } from '../src/image-tools/client.ts';
import {
  createFolderColorBake,
  disposeFolderColorBake,
  FOLDER_BAKE,
  folderColorBakeAvailable,
  withFolderColorBake,
} from '../src/image-tools/bake-folder.ts';
import { decodePng, encodePng } from '../src/image-tools/png.ts';
import { nodeDeflate, nodeDeps, nodeInflate } from './image-tools-support.ts';

const GRAY: ColorOp[] = [{ op: 'grayscale' }];
const ref = (asset: string, colorOps?: ColorOp[]): ImageRef => ({ asset, ...(colorOps ? { colorOps } : {}) });

function resolver() {
  return {
    imageUrl: (r: ImageRef) => `test://img/${r.asset}`,
    mediaUrl: (a: string) => `test://media/${a}`,
    thumbUrl: (r: ImageRef, px: number) => `test://thumb/${r.asset}/${px}`,
  };
}

type Deps = NonNullable<Parameters<typeof createFolderColorBake>[2]>;

interface Fake {
  loads: string[];
  revoked: string[];
  /** Ler os bytes falha. */
  broken: boolean;
}

function fakeDeps(root: ParentNode): { deps: Deps; f: Fake } {
  let n = 0;
  const f: Fake = { loads: [], revoked: [], broken: false };
  const deps: Deps = {
    load: async (url) => {
      f.loads.push(url);
      if (f.broken) throw new Error('sem arquivo');
      return new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10])], { type: 'image/png' });
    },
    bake: async () => new Blob(['assada']),
    createUrl: () => `blob:assada/${++n}`,
    revokeUrl: (u) => void f.revoked.push(u),
    root: () => root,
  };
  return { deps, f };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('pasta do computador: cores exatas (atrás do gancho)', () => {
  it('marca, assa, troca os elementos e lembra; sem cor ou fora de uma pasta, nada muda', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const { deps, f } = fakeDeps(root);
    const source = { kind: 'directory' as const, key: 'pasta:1' };
    const bake = createFolderColorBake(resolver(), source, deps);
    const r = bake.resolver;
    const gray = ref('a1a1a1a1a1a1a1a1', GRAY);
    const key = imageVariantKey(gray);
    expect(r.imageUrl(ref('a1a1a1a1a1a1a1a1'))).toBe('test://img/a1a1a1a1a1a1a1a1'); // sem cor
    const url = r.imageUrl(gray);
    expect(url).toBe(`test://img/a1a1a1a1a1a1a1a1#${FOLDER_BAKE.marker}${key}`);
    const thumb = r.thumbUrl(gray, 120);
    expect(thumb).toBe(`test://thumb/a1a1a1a1a1a1a1a1/120#${FOLDER_BAKE.marker}${key}`);
    // os 3 jeitos que o render e as miniaturas usam a URL
    root.innerHTML = `<img src="${url}"><svg><image href="${thumb}"></image></svg><div style="background-image: url(&quot;${url}&quot;)"></div>`;
    await bake.idle();
    expect(bake.stats()).toEqual({ baked: 1, failed: 0, pending: 0 });
    expect(root.querySelector('img')?.getAttribute('src')).toBe('blob:assada/1');
    expect(root.querySelector('image')?.getAttribute('href')).toBe('blob:assada/1');
    expect((root.querySelector('div') as HTMLElement).style.backgroundImage).toContain('blob:assada/1');
    // a próxima montagem já recebe a assada; os bytes ORIGINAIS vieram da URL de mídia; o formato pelos bytes
    expect(r.imageUrl(gray)).toBe('blob:assada/1');
    expect(f.loads).toEqual(['test://media/a1a1a1a1a1a1a1a1']);
    // pelo servidor, o servidor assa: nada muda
    const server = createFolderColorBake(resolver(), { kind: 'server', key: 's' } as never, fakeDeps(root).deps);
    expect(server.resolver.imageUrl(gray)).toBe('test://img/a1a1a1a1a1a1a1a1');
    bake.dispose();
    expect(r.imageUrl(gray)).toBe('test://img/a1a1a1a1a1a1a1a1');
  });

  it('falha = a original (sem tentar de novo); trocar de pasta zera e solta as URLs; o cache tem limite', async () => {
    const root = document.createElement('div');
    const { deps, f } = fakeDeps(root);
    f.broken = true;
    const source = { kind: 'directory' as const, key: 'pasta:1' };
    const bake = createFolderColorBake(resolver(), source, deps);
    const r = bake.resolver;
    const gray = ref('b2b2b2b2b2b2b2b2', GRAY);
    r.imageUrl(gray);
    await bake.idle();
    expect(bake.stats().failed).toBe(1);
    expect(r.imageUrl(gray)).toBe('test://img/b2b2b2b2b2b2b2b2');
    f.broken = false;
    // outra pasta (fonte trocável): tudo de novo
    source.key = 'pasta:2';
    expect(r.imageUrl(gray)).toContain(FOLDER_BAKE.marker);
    await bake.idle();
    expect(bake.stats()).toEqual({ baked: 1, failed: 0, pending: 0 });
    // limite do cache: as mais antigas saem (e a URL é solta)
    for (let i = 0; i < FOLDER_BAKE.cacheEntries + 3; i++)
      r.imageUrl(ref(`c${i.toString(16).padStart(15, '0')}`, GRAY));
    await bake.idle();
    expect(bake.stats().baked).toBe(FOLDER_BAKE.cacheEntries);
    expect(f.revoked.length).toBeGreaterThanOrEqual(4);
    bake.dispose();
  });

  it('o limite do cache não solta a URL de uma imagem À VISTA; disposeFolderColorBake solta as do resolvedor largado', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const { deps, f } = fakeDeps(root);
    const bake = createFolderColorBake(resolver(), { kind: 'directory', key: 'pasta:1' }, deps);
    const r = bake.resolver;
    const first = ref('d0d0d0d0d0d0d0d0', GRAY);
    const img = document.createElement('img');
    img.setAttribute('src', r.imageUrl(first));
    root.append(img);
    await bake.idle();
    const shown = root.querySelector('img')?.getAttribute('src') as string;
    expect(shown).toMatch(/^blob:assada/);
    // enche o cache além do limite: a mais antiga (à vista) fica; as outras antigas saem
    for (let i = 0; i < FOLDER_BAKE.cacheEntries + 3; i++)
      r.imageUrl(ref(`e${i.toString(16).padStart(15, '0')}`, GRAY));
    await bake.idle();
    expect(f.revoked).not.toContain(shown);
    expect(f.revoked.length).toBeGreaterThanOrEqual(3);
    expect(r.imageUrl(first)).toBe(shown); // continua valendo
    bake.dispose();
    expect(f.revoked).toContain(shown);
    // o gancho do App: o resolvedor embrulhado por withFolderColorBake é solto pela função (e só ele)
    const g = globalThis as Record<string, unknown>;
    const saved = { createImageBitmap: g['createImageBitmap'], OffscreenCanvas: g['OffscreenCanvas'] };
    try {
      g['createImageBitmap'] = () => undefined;
      g['OffscreenCanvas'] = function OffscreenCanvas() {};
      const plain = resolver();
      const before = plain.imageUrl;
      const wrapped = withFolderColorBake(plain, { kind: 'directory', key: 'x' });
      expect(wrapped.imageUrl).not.toBe(before);
      disposeFolderColorBake(wrapped);
      expect(wrapped.imageUrl).toBe(before); // devolvido ao de antes
      disposeFolderColorBake(wrapped); // de novo: nada
      disposeFolderColorBake(null);
      disposeFolderColorBake(resolver()); // nunca embrulhado: nada
    } finally {
      g['createImageBitmap'] = saved.createImageBitmap;
      g['OffscreenCanvas'] = saved.OffscreenCanvas;
    }
  });

  it('o gancho de UMA linha: sem canvas fora da tela, devolve o MESMO resolvedor (cores aproximadas, como hoje)', () => {
    const g = globalThis as Record<string, unknown>;
    const saved = { createImageBitmap: g['createImageBitmap'], OffscreenCanvas: g['OffscreenCanvas'] };
    try {
      g['createImageBitmap'] = undefined;
      g['OffscreenCanvas'] = undefined;
      expect(folderColorBakeAvailable()).toBe(false);
      const r = resolver();
      const plain = r.imageUrl;
      expect(withFolderColorBake(r, { kind: 'directory', key: 'x' }).imageUrl).toBe(plain);
      g['createImageBitmap'] = () => undefined;
      g['OffscreenCanvas'] = function OffscreenCanvas() {};
      expect(folderColorBakeAvailable()).toBe(true);
      expect(withFolderColorBake(r, { kind: 'directory', key: 'x' }).imageUrl).not.toBe(plain);
    } finally {
      g['createImageBitmap'] = saved.createImageBitmap;
      g['OffscreenCanvas'] = saved.OffscreenCanvas;
    }
  });

  it('a assadura pelo cliente das ferramentas (motor na página): PNG com as cores do build, alfa direto', async () => {
    const client = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
    const W = 8;
    const H = 4;
    const rgba = new Uint8Array(W * H * 4);
    for (let p = 0; p < W * H; p++) rgba.set([p * 8, 200 - p * 4, 30 + p, p % 2 ? 255 : 77], p * 4);
    const png = await encodePng(rgba, W, H, nodeDeflate);
    const r = await client.request({ type: 'bake', blob: new Blob([png as BlobPart]), ops: GRAY, mime: 'image/png' });
    expect(r.type).toBe('baked');
    const out = r.type === 'baked' ? await decodePng(new Uint8Array(await r.blob.arrayBuffer()), nodeInflate) : null;
    // cinza: R = G = B; o alfa (77 nos meio transparentes) não muda nem é pré-multiplicado
    expect(out?.rgba[4 * 3 + 0]).toBe(out?.rgba[4 * 3 + 1]);
    expect(out?.rgba[3]).toBe(77);
    expect(out?.rgba[7]).toBe(255);
    client.dispose();
  });
});
