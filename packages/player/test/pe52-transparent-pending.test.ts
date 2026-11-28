/**
 * Depois da F8 — PE52 (trilha VIEW do plantão f8l) no player: a URL PROVISÓRIA (`pendingImageUrl`) e a do miss
 * (`MISS_IMAGE_URL`) são um PNG 1×1 de fato TRANSPARENTE (decodificado aqui: zlib + filtro; alfa 0) — até a 90f5214 era
 * azul 50 % (RGBA 0,0,255,127) e cada imagem a caminho virava um retângulo azul. O miss segue diagnosticável
 * (`stats.misses` + registro `warn`). A entrada pede o FUNDO e depois o slide inteiro: o pacote do fundo começa
 * primeiro (fila de primeiro plano FIFO), e o 2º `prepare` (que contém o 1º) toma o lugar dele entre os fixos — a
 * pré-carga anterior continua fixa. Tudo SINTÉTICO (bytes gerados).
 */
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { BuildManifest, BuiltFile } from '@vnbobo/format';
import { MISS_IMAGE_URL, MediaPackStore, pendingImageUrl, type ObjectUrlApi } from '../src/media-packs.ts';
import { fixtureManifest } from './support/boot.ts';

/** Decodifica um PNG RGBA 8 bits (sem entrelaçamento) de uma URL `data:` → os pixels [r,g,b,a]. */
function decodePng(url: string): { w: number; h: number; px: number[][] } {
  const b64 = url.replace(/#.*$/, '').replace(/^data:image\/png;base64,/, '');
  const buf = Buffer.from(b64, 'base64');
  expect([...buf.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  let off = 8;
  let w = 0;
  let h = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      expect(data[8]).toBe(8); // 8 bits
      expect(data[9]).toBe(6); // RGBA
      expect(data[12]).toBe(0); // sem entrelaçamento
    } else if (type === 'IDAT') idat.push(data);
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const px: number[][] = [];
  const stride = w * 4;
  let prev = new Uint8Array(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)] as number;
    const line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= 4 ? (line[i - 4] as number) : 0;
      const up = prev[i] as number;
      const c = i >= 4 ? (prev[i - 4] as number) : 0;
      const p = a + up - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - up);
      const pc = Math.abs(p - c);
      const pred = [0, a, up, (a + up) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? up : c][f] as number;
      line[i] = ((line[i] as number) + pred) & 0xff;
    }
    for (let x = 0; x < w; x++) px.push([...line.subarray(x * 4, x * 4 + 4)]);
    prev = line;
  }
  return { w, h, px };
}

describe('PE52 — a provisória e o miss são transparentes', () => {
  it('MISS_IMAGE_URL e pendingImageUrl decodificam para 1×1 com alfa 0', () => {
    for (const url of [MISS_IMAGE_URL, pendingImageUrl('media/a b.webp')]) {
      const png = decodePng(url);
      expect([png.w, png.h]).toEqual([1, 1]);
      expect(png.px).toEqual([[0, 0, 0, 0]]);
    }
    // a provisória continua o miss + o arquivo no fragmento (o `data:` ignora o fragmento)
    expect(pendingImageUrl('media/a b.webp')).toBe(`${MISS_IMAGE_URL}#media%2Fa%20b.webp`);
  });
});

const BASE = 'https://jogo.test/game/';
const A = (i: number): string => `dddddddddddd${i.toString(16).padStart(4, '0')}`;
const PACK = (p: number): string => `media/packs/${p}.0000000${p}.bin`;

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

function urls(): ObjectUrlApi & { revoked: string[] } {
  let n = 0;
  const revoked: string[] = [];
  return { createObjectURL: () => `blob:teste/${++n}`, revokeObjectURL: (u) => void revoked.push(u), revoked };
}

const tick = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

describe('PE52 — o fundo primeiro na loja', () => {
  it('prepare(fundo) e depois prepare(todos): o pacote do fundo baixa SOZINHO primeiro; o resto, na ordem, depois', async () => {
    const s = site(6);
    const started: string[] = [];
    const gates = new Map<string, () => void>();
    const fetch = (u: string): Promise<Response> => {
      const rel = u.replace(/^.*\/game\//, '');
      started.push(rel);
      return new Promise<Response>((done) =>
        gates.set(rel, () => done(new Response((s.files.get(rel) as Uint8Array).slice(), { status: 200 }))),
      );
    };
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: urls() });
    const bg = store.prepare(new Set([A(5)]));
    const all = store.prepare(new Set([A(0), A(1), A(2), A(3), A(4), A(5)]));
    await tick();
    expect(started).toEqual([PACK(6)]);
    (gates.get(PACK(6)) as () => void)();
    await bg;
    await tick();
    expect(started.slice(1)).toEqual([PACK(1), PACK(2), PACK(3), PACK(4)]);
    for (let k = 0; k < 3; k++) {
      for (const [rel, g] of [...gates]) {
        gates.delete(rel);
        g();
      }
      await tick();
    }
    await all;
    expect(started).toEqual([PACK(6), PACK(1), PACK(2), PACK(3), PACK(4), PACK(5)]);
  });

  it('um prepare sozinho (sem fundo) baixa como antes: PACK_FETCH_CONCURRENCY de uma vez, na ordem', async () => {
    const s = site(6);
    const started: string[] = [];
    const fetch = (u: string): Promise<Response> => {
      started.push(u.replace(/^.*\/game\//, ''));
      return new Promise<Response>(() => undefined);
    };
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: urls() });
    void store.prepare(new Set([A(0), A(1), A(2), A(3), A(4), A(5)]));
    await tick();
    expect(started).toEqual([PACK(1), PACK(2), PACK(3), PACK(4)]);
  });

  it('o 2º prepare (que contém o fundo) toma o lugar do 1º entre os fixos: a pré-carga anterior fica', async () => {
    const s = site(4);
    const fetch = (u: string): Promise<Response> =>
      Promise.resolve(new Response((s.files.get(u.replace(/^.*\/game\//, '')) as Uint8Array).slice(), { status: 200 }));
    const u = urls();
    // memória de 1 pacote: só os fixos sobrevivem ao LRU
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: u, memoryBytes: 10 });
    await store.prepare(new Set([A(0)])); // o slide de antes
    await store.prepare(new Set([A(1)]), undefined, { background: true }); // a pré-carga dele
    await store.prepare(new Set([A(2)])); // o fundo do que entra
    await store.prepare(new Set([A(2), A(3)])); // o que entra inteiro
    await tick();
    expect(store.urlFor({ file: `media/${A(1)}.webp` })).not.toBeNull();
    expect(store.urlFor({ file: `media/${A(2)}.webp` })).not.toBeNull();
    expect(store.urlFor({ file: `media/${A(3)}.webp` })).not.toBeNull();
  });

  it('um prepare sem pacote (fundo SOLTO) não empurra a pré-carga anterior para fora dos fixos', async () => {
    const s = site(4);
    const fetch = (u: string): Promise<Response> =>
      Promise.resolve(new Response((s.files.get(u.replace(/^.*\/game\//, '')) as Uint8Array).slice(), { status: 200 }));
    const store = new MediaPackStore(s.manifest, BASE, { fetch, urls: urls(), memoryBytes: 10 });
    await store.prepare(new Set([A(0)])); // o slide de antes
    await store.prepare(new Set([A(1)]), undefined, { background: true }); // a pré-carga dele
    await store.prepare(new Set(['f0f0f0f0f0f0f0f0'])); // o fundo do que entra: arquivo solto (fora dos pacotes)
    await store.prepare(new Set([A(2), A(3)])); // o que entra inteiro
    await tick();
    expect(store.urlFor({ file: `media/${A(1)}.webp` })).not.toBeNull();
    expect(store.urlFor({ file: `media/${A(2)}.webp` })).not.toBeNull();
  });

  it('o miss continua diagnosticável: stats.misses + warn (uma vez por arquivo), com a URL transparente', () => {
    const s = site(1);
    const logs: string[] = [];
    const store = new MediaPackStore(s.manifest, BASE, {
      fetch: () => new Promise<Response>(() => undefined),
      urls: urls(),
      log: (level, m) => logs.push(`${level}:${m}`),
    });
    const b = { file: `media/${A(0)}.webp` };
    expect(store.miss(b)).toBe(MISS_IMAGE_URL);
    expect(store.miss(b)).toBe(MISS_IMAGE_URL);
    expect(store.stats.misses).toBe(2);
    expect(logs.filter((l) => l.startsWith('warn:imagem de pacote pedida antes de pronta')).length).toBe(1);
  });
});
