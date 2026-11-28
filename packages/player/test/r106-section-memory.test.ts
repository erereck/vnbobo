/**
 * Depois da F8 (R1-06, trilha LOAD) — a memória dos pacotes de mídia por SEÇÃO (`MediaPackStore.enterSection`): na
 * troca de seção, as URLs `blob:` dos pacotes que nem a seção atual nem a anterior usaram são revogadas (antes só o LRU
 * de 48 MB agia: atravessando 6 seções as URLs vivas só subiam). Voltar a uma seção revogada = o `prepare` da montagem
 * recria (0 misses). Com o índice do manifesto (`MediaPackInfo.sections`), o pacote que a seção seguinte cita fica.
 * Tudo SINTÉTICO: 3 capítulos × 2 seções, 20 imagens por seção, pacotes de 6 imagens na ordem do 1º uso (os pacotes
 * cruzam a fronteira das seções, como no PE43).
 */
import { describe, expect, it } from 'vitest';
import type { BuildManifest, BuiltFile } from '@vnbobo/format';
import { MediaPackStore, type ObjectUrlApi } from '../src/media-packs.ts';
import { fixtureManifest } from './support/boot.ts';

const BASE = 'https://jogo.test/game/';
const A = (i: number): string => `eeeeeeeeeeee${i.toString(16).padStart(4, '0')}`;
const SECTIONS = ['cap1/a', 'cap1/b', 'cap2/a', 'cap2/b', 'cap3/a', 'cap3/b'];
const PER_SECTION = 20;
const PER_PACK = 6;
const SIZE = 100;

/** O site: a imagem i é da seção ⌊i/20⌋, no pacote ⌊i/6⌋+1. `indexed` = com `MediaPackInfo.sections`. */
function site(indexed: boolean) {
  const images: Record<string, BuiltFile> = {};
  const packs: NonNullable<BuildManifest['packs']> = {};
  const files = new Map<string, Uint8Array>();
  const total = SECTIONS.length * PER_SECTION;
  const packOf = (i: number): string => `media/packs/${Math.floor(i / PER_PACK) + 1}.00000000.bin`;
  for (let i = 0; i < total; i++) {
    const pack = packOf(i);
    const offset = (i % PER_PACK) * SIZE;
    images[A(i)] = { file: `media/${A(i)}.webp`, mime: 'image/webp', bytes: SIZE, pack: { file: pack, offset } };
    const info = (packs[pack] ??= { bytes: 0, sha256: '0'.repeat(64) });
    info.bytes += SIZE;
    if (indexed) {
      const sec = SECTIONS[Math.floor(i / PER_SECTION)] as string;
      info.sections ??= [];
      if (!info.sections.includes(sec)) info.sections.push(sec);
    }
  }
  for (const [p, info] of Object.entries(packs)) files.set(p, new Uint8Array(info.bytes));
  const manifest = { ...JSON.parse(JSON.stringify(fixtureManifest)), images, packs } as BuildManifest;
  return { manifest, files, packOf };
}

function harness(indexed: boolean) {
  const s = site(indexed);
  const fetched: string[] = [];
  const live = new Set<string>();
  let n = 0;
  const api: ObjectUrlApi = {
    createObjectURL: () => {
      const u = `blob:teste/${++n}`;
      live.add(u);
      return u;
    },
    revokeObjectURL: (u) => void live.delete(u),
  };
  const store = new MediaPackStore(s.manifest, BASE, {
    urls: api,
    fetch: async (url) => {
      const rel = url.replace(/^.*\/game\//, '');
      fetched.push(rel);
      return new Response((s.files.get(rel) as Uint8Array).slice(), { status: 200 });
    },
  });
  /** Joga a seção k: um slide por imagem (prepare → a URL, como o runtime monta), o aviso de seção no 1º slide. */
  const play = async (k: number): Promise<void> => {
    for (let j = 0; j < PER_SECTION; j++) {
      const i = k * PER_SECTION + j;
      await store.prepare(new Set([A(i)]));
      if (j === 0) store.enterSection(SECTIONS[k] as string, SECTIONS[k + 1]);
      expect(store.urlFor(s.manifest.images[A(i)] as BuiltFile)).toMatch(/^blob:/);
    }
  };
  /** URLs dos pacotes que as seções `ks` usam (o teto do critério). */
  const urlsOfSections = (ks: number[]): number => {
    const packs = new Set<string>();
    for (const k of ks) for (let j = 0; j < PER_SECTION; j++) packs.add(s.packOf(k * PER_SECTION + j));
    return [...packs].reduce(
      (sum, p) => sum + Object.values(s.manifest.images).filter((b) => b.pack?.file === p).length,
      0,
    );
  };
  return { s, store, live, fetched, play, urlsOfSections };
}

describe('R1-06 — memória dos pacotes por seção', () => {
  it('atravessando 6 seções: URLs vivas ≤ as dos pacotes da atual + anterior, revogadas > 0; voltar 2 seções: 0 misses', async () => {
    const h = harness(false);
    const perSection: { section: string; live: number; limit: number }[] = [];
    for (let k = 0; k < SECTIONS.length; k++) {
      await h.play(k);
      const limit = h.urlsOfSections(k > 0 ? [k - 1, k] : [k]);
      perSection.push({ section: SECTIONS[k] as string, live: h.live.size, limit });
      expect(h.live.size).toBeLessThanOrEqual(limit);
    }
    expect(h.store.stats.revokedBySection).toBeGreaterThan(0);
    expect(h.store.stats.revoked).toBe(h.store.stats.revokedBySection);
    expect(h.store.stats.sections).toBe(6);
    // voltar 2 seções (cap2/b) e depois a 1ª (a "galeria" remonta slides antigos): o prepare recria, 0 misses
    const before = h.fetched.length;
    await h.play(3);
    await h.play(0);
    expect(h.store.stats.misses).toBe(0);
    expect(h.fetched.length).toBeGreaterThan(before);
    // o LRU de 48 MB nunca agiu
    expect(h.store.stats.revokedByEviction).toBe(0);
    expect(perSection.map((p) => p.live)).not.toContain(SECTIONS.length * PER_SECTION);
  });

  it('a mesma seção de novo não revoga; a imagem do slide na tela nunca é revogada', async () => {
    const h = harness(false);
    await h.play(0);
    await h.play(1);
    const revoked = h.store.stats.revoked;
    h.store.enterSection('cap1/b', 'cap2/a');
    expect(h.store.stats.revoked).toBe(revoked);
    // salto direto da cap1/b para a cap3/b (Capítulos): o slide que abriu a seção continua com a URL viva
    const i = 5 * PER_SECTION;
    await h.store.prepare(new Set([A(i)]));
    h.store.enterSection('cap3/b');
    const url = h.store.urlFor(h.s.manifest.images[A(i)] as BuiltFile) as string;
    expect(h.live.has(url)).toBe(true);
  });

  it('com o índice do manifesto: o pacote que a seção SEGUINTE cita fica (a pré-carga não baixa de novo)', async () => {
    const h = harness(true);
    await h.play(0);
    await h.play(1);
    // a cap1/a (pacotes 1–4) ficou para trás duas vezes, mas o pacote 4 (imagens 18–23) também é da cap1/b
    await h.play(2);
    const p4 = h.s.packOf(18);
    const u = h.store.urlFor(h.s.manifest.images[A(18)] as BuiltFile);
    expect(u).toMatch(/^blob:/);
    expect(h.fetched.filter((f) => f === p4)).toHaveLength(1);
    // sem nenhuma relação com a atual/anterior/seguinte: revogado
    expect(h.store.urlFor(h.s.manifest.images[A(0)] as BuiltFile)).toBeNull();
  });
});
