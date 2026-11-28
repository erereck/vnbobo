/**
 * Depois da F8 (PE47, trilha LOAD) — o leitor dos pacotes de mídia com PRIORIDADE (`src/media-packs.ts`,
 * `version/assets.ts`): o `prepare` de FUNDO (a pré-carga) não busca nada enquanto há `prepare` de primeiro plano (o
 * slide que entra) pendente; poucos pacotes por vez, na ordem do slide; o arquivo cujo pacote está A CAMINHO recebe a
 * URL PROVISÓRIA (uma por arquivo, conta `pending`, sem aviso) — não é miss; o resolvedor repassa as opções. Tudo
 * SINTÉTICO (bytes gerados).
 */
import { describe, expect, it } from 'vitest';
import type { BuildManifest, BuiltFile } from '@vnbobo/format';
import {
  MISS_IMAGE_URL,
  MediaPackStore,
  PACK_FETCH_CONCURRENCY,
  pendingImageUrl,
  type ObjectUrlApi,
} from '../src/media-packs.ts';
import { versionedAssetResolver } from '../src/version/assets.ts';
import { fixtureManifest } from './support/boot.ts';

const BASE = 'https://jogo.test/game/';
/** Asset i (16 hex). */
const A = (i: number): string => `dddddddddddd${i.toString(16).padStart(4, '0')}`;
const PACK = (p: number): string => `media/packs/${p}.0000000${p}.bin`;

/** `n` pacotes de UMA imagem de 10 bytes cada (asset i no pacote i+1). */
function site(n: number): { manifest: BuildManifest; files: Map<string, Uint8Array> } {
  const images: Record<string, BuiltFile> = {};
  const packs: NonNullable<BuildManifest['packs']> = {};
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < n; i++) {
    images[A(i)] = {
      file: `media/${A(i)}.webp`,
      mime: 'image/webp',
      bytes: 10,
      pack: { file: PACK(i + 1), offset: 0 },
    };
    packs[PACK(i + 1)] = { bytes: 10, sha256: '0'.repeat(64) };
    files.set(PACK(i + 1), new Uint8Array(10).fill(i));
  }
  const manifest = { ...JSON.parse(JSON.stringify(fixtureManifest)), images, packs } as BuildManifest;
  return { manifest, files };
}

/** `fetch` controlado: cada pedido espera o teste soltar (`release(pacote)`); guarda a ordem dos começos. */
function gatedFetch(files: Map<string, Uint8Array>) {
  const started: string[] = [];
  const gates = new Map<string, () => void>();
  const f = (url: string): Promise<Response> => {
    const rel = url.replace(/^.*\/game\//, '');
    started.push(rel);
    return new Promise<Response>((done) =>
      gates.set(rel, () => done(new Response((files.get(rel) as Uint8Array).slice(), { status: 200 }))),
    );
  };
  const release = async (rel: string): Promise<void> => {
    const g = gates.get(rel);
    if (!g) throw new Error(`${rel} não começou`);
    gates.delete(rel);
    g();
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  };
  return Object.assign(f, { started, release });
}

function urls(): ObjectUrlApi {
  let n = 0;
  return { createObjectURL: () => `blob:teste/${++n}`, revokeObjectURL: () => undefined };
}

const tick = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('PE47 — MediaPackStore com prioridade', () => {
  it('a pré-carga (fundo) não busca enquanto o slide que entra (primeiro plano) tem pacote pendente', async () => {
    const C = PACK_FETCH_CONCURRENCY;
    const s = site(C + 4);
    const fetch = gatedFetch(s.files);
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: urls() });
    // o slide que entra pede C + 2 pacotes; a pré-carga, ao mesmo tempo, outros 2
    const fgPacks = Array.from({ length: C + 2 }, (_, i) => i);
    const fg = store.prepare(new Set(fgPacks.map(A)));
    const bg = store.prepare(new Set([A(C + 2), A(C + 3)]), undefined, { background: true });
    await tick();
    // poucos por vez, na ordem do slide; nenhum de fundo
    expect(fetch.started).toEqual(fgPacks.slice(0, C).map((i) => PACK(i + 1)));
    await fetch.release(PACK(1));
    // vagou uma: entra o próximo do slide, não a pré-carga
    expect(fetch.started).toEqual(fgPacks.slice(0, C + 1).map((i) => PACK(i + 1)));
    for (let i = 2; i <= C + 1; i++) await fetch.release(PACK(i));
    // ainda falta um do slide (o último): a pré-carga continua esperando, mesmo com vagas
    expect(fetch.started).toEqual(fgPacks.map((i) => PACK(i + 1)));
    await fetch.release(PACK(C + 2));
    await fg;
    // o slide terminou: agora a pré-carga
    expect(fetch.started.slice(C + 2)).toEqual([PACK(C + 3), PACK(C + 4)]);
    await fetch.release(PACK(C + 3));
    await fetch.release(PACK(C + 4));
    await bg;
    expect(store.stats.misses).toBe(0);
  });

  it('pacote pedido pela pré-carga e depois pelo slide que entra sobe de prioridade', async () => {
    const s = site(2);
    const fetch = gatedFetch(s.files);
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: urls() });
    const first = store.prepare(new Set([A(0)]));
    const bg = store.prepare(new Set([A(1)]), undefined, { background: true });
    await tick();
    // o 2 é só de fundo: espera o 1º slide
    expect(fetch.started).toEqual([PACK(1)]);
    // o slide seguinte pede o 2: começa sem esperar o 1 acabar
    const fg = store.prepare(new Set([A(1)]));
    await tick();
    expect(fetch.started).toEqual([PACK(1), PACK(2)]);
    await fetch.release(PACK(1));
    await fetch.release(PACK(2));
    await Promise.all([first, bg, fg]);
  });

  it('pacote a caminho: URL provisória por arquivo, conta pending (não miss), sem aviso; pronto = blob:', async () => {
    const s = site(2);
    const fetch = gatedFetch(s.files);
    const log: string[] = [];
    const resolver = versionedAssetResolver(s.manifest, BASE, { fetch, urls: urls(), log: (_, m) => log.push(m) });
    const prep = resolver.prepare?.(new Set([A(0), A(1)]));
    await tick();
    const u0 = resolver.imageUrl({ asset: A(0) });
    const u1 = resolver.imageUrl({ asset: A(1) });
    expect(u0).toBe(pendingImageUrl(`media/${A(0)}.webp`));
    expect(u0.startsWith(`${MISS_IMAGE_URL}#`)).toBe(true);
    expect(u1).not.toBe(u0);
    resolver.imageUrl({ asset: A(0) });
    expect(resolver.packStats()).toMatchObject({ pending: 2, misses: 0 });
    expect(log).toEqual([]);
    await fetch.release(PACK(1));
    await fetch.release(PACK(2));
    await prep;
    expect(resolver.imageUrl({ asset: A(0) })).toMatch(/^blob:/);
    expect(resolver.packStats()).toMatchObject({ pending: 2, misses: 0 });
  });

  it('sem prepare nenhum (pacote nem a caminho): continua sendo miss, com aviso (o PE43)', () => {
    const s = site(1);
    const log: string[] = [];
    const resolver = versionedAssetResolver(s.manifest, BASE, {
      fetch: gatedFetch(s.files),
      urls: urls(),
      log: (_, m) => log.push(m),
    });
    expect(resolver.imageUrl({ asset: A(0) })).toBe(MISS_IMAGE_URL);
    expect(resolver.packStats()).toMatchObject({ misses: 1, pending: 0 });
    expect(log).toHaveLength(1);
  });

  it('o resolvedor repassa { background } ao leitor', async () => {
    const s = site(2);
    const fetch = gatedFetch(s.files);
    const resolver = versionedAssetResolver(s.manifest, BASE, { fetch, urls: urls() });
    const fg = resolver.prepare?.(new Set([A(0)]));
    const bg = resolver.prepare?.(new Set([A(1)]), undefined, { background: true });
    await tick();
    expect(fetch.started).toEqual([PACK(1)]);
    await fetch.release(PACK(1));
    await fg;
    await tick();
    expect(fetch.started).toEqual([PACK(1), PACK(2)]);
    await fetch.release(PACK(2));
    await bg;
  });
});
