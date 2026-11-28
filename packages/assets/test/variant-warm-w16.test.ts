/**
 * W16 (D 4): o pedido QUENTE de variante (já no cache) não relê o original nem refaz o SHA-256 dele — o hash fica
 * lembrado pela IDENTIDADE do arquivo (`projectFileIdentity`: caminho, tamanho, datas, inode). A chave do cache continua
 * a do CONTEÚDO (a mesma de antes: caches velhos valem) e, numa conversão, os bytes lidos mandam.
 */
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ASSET_PIPELINE_VERSION,
  cacheGet,
  convertImage,
  ensureVariant,
  pipelineSettings,
  projectFileIdentity,
  projectFileReader,
  sha256Hex,
  type AssetReader,
  type ImageVariantRequest,
  type VariantContext,
} from '../src/index.ts';
import { assetEntry, bmp24 } from './helpers.ts';

const req = (w: number, h: number): ImageVariantRequest => ({ key: 'k', asset: 'a', maxPx: { w, h } });
const imageA = bmp24(120, 80, (x, y) => [x % 256, y % 256, 90]);
const imageB = bmp24(120, 80, (x, y) => [y % 256, 200, x % 256]);

let dir = '';
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vnbobo-assets-warm-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

/**
 * Contexto com leitor e identidade observáveis (os bytes e a identidade trocáveis no meio do teste). A identidade é
 * única por teste (a memória do hash é do módulo).
 */
function observed(cacheDir: string) {
  const state = { bytes: imageA, identity: `${cacheDir}|1` as string | null, reads: 0, idents: 0, conversions: 0 };
  const read: AssetReader = async () => {
    state.reads++;
    return state.bytes;
  };
  const ctx: VariantContext = {
    cacheDir,
    settings: pipelineSettings(),
    read,
    identity: async () => {
      state.idents++;
      return state.identity;
    },
    convert: async (...args) => {
      state.conversions++;
      return convertImage(...args);
    },
  };
  return { state, ctx };
}

describe('W16 — variante QUENTE sem reler o original', () => {
  it('com identidade: o 1º pedido lê e converte; os seguintes (mesma identidade) vêm do cache SEM ler', async () => {
    const { state, ctx } = observed(join(dir, 'c1'));
    const entry = assetEntry('a', { mime: 'image/bmp', w: 120, h: 80 });
    const first = await ensureVariant(req(60, 40), entry, ctx);
    expect(first.cached).toBe(false);
    expect([state.reads, state.conversions]).toEqual([1, 1]);
    for (let i = 0; i < 3; i++) {
      const again = await ensureVariant(req(60, 40), entry, ctx);
      expect(again.cached).toBe(true);
      expect(again.path).toBe(first.path);
    }
    expect([state.reads, state.conversions, state.idents]).toEqual([1, 1, 4]);
    // outra variante do MESMO original: a chave nova pede conversão (relê os bytes uma vez para converter)
    const other = await ensureVariant(req(30, 20), entry, ctx);
    expect(other.cached).toBe(false);
    expect([state.reads, state.conversions]).toEqual([2, 2]);
  });

  it('a chave é a do CONTEÚDO (a de antes): sem identidade, o mesmo arquivo acha a mesma entrada', async () => {
    const cacheDir = join(dir, 'c2');
    const { ctx } = observed(cacheDir);
    const entry = assetEntry('a', { mime: 'image/bmp', w: 120, h: 80 });
    const withIdentity = await ensureVariant(req(60, 40), entry, ctx);
    const plain: VariantContext = { cacheDir, settings: pipelineSettings(), read: async () => imageA };
    const without = await ensureVariant(req(60, 40), entry, plain);
    expect(without).toMatchObject({ cached: true, path: withIdentity.path });
    // a regra de antes: sha256(sha256(bytes) \n parâmetros)
    const hit = await cacheGet(cacheDir, sha256Hex(sha256Hex(imageA), '\n', paramsOf(60, 40)));
    expect(hit?.path).toBe(withIdentity.path);
  });

  it('identidade nova (o arquivo mudou) = relê: a variante dos bytes NOVOS', async () => {
    const { state, ctx } = observed(join(dir, 'c3'));
    const entry = assetEntry('a', { mime: 'image/bmp', w: 120, h: 80 });
    const a = await ensureVariant(req(60, 40), entry, ctx);
    state.bytes = imageB;
    state.identity = `${state.identity}-novo`;
    const b = await ensureVariant(req(60, 40), entry, ctx);
    expect(b.cached).toBe(false);
    expect(b.path).not.toBe(a.path);
    expect(b.meta.sha256).not.toBe(a.meta.sha256);
    expect(state.reads).toBe(2);
  });

  it('o arquivo mudou SEM mudar a identidade e o cache não tem a variante: os bytes lidos mandam na chave', async () => {
    const cacheDir = join(dir, 'c4');
    const { state, ctx } = observed(cacheDir);
    const entry = assetEntry('a', { mime: 'image/bmp', w: 120, h: 80 });
    await ensureVariant(req(60, 40), entry, ctx); // lembra o hash de A
    state.bytes = imageB; // mesma identidade (caso patológico)
    const b = await ensureVariant(req(30, 20), entry, ctx); // variante nova → lê para converter
    expect(b.cached).toBe(false);
    // a entrada ficou na chave de B (não na de A): um leitor sem identidade lendo B a acha
    const plainB: VariantContext = { cacheDir, settings: pipelineSettings(), read: async () => imageB };
    expect(await ensureVariant(req(30, 20), entry, plainB)).toMatchObject({ cached: true, path: b.path });
    // e o hash lembrado passou a ser o de B
    const again = await ensureVariant(req(30, 20), entry, ctx);
    expect(again).toMatchObject({ cached: true, path: b.path });
  });

  it('identidade `null` = o caminho de antes (lê sempre)', async () => {
    const { state, ctx } = observed(join(dir, 'c5'));
    state.identity = null;
    const entry = assetEntry('a', { mime: 'image/bmp', w: 120, h: 80 });
    await ensureVariant(req(60, 40), entry, ctx);
    await ensureVariant(req(60, 40), entry, ctx);
    expect(state.reads).toBe(2);
  });

  it('projectFileIdentity: muda quando o arquivo muda; null fora da pasta ou sem arquivo', async () => {
    const projectDir = join(dir, 'proj');
    await mkdir(join(projectDir, 'assets'), { recursive: true });
    const file = join(projectDir, 'assets', 'a.bmp');
    await writeFile(file, imageA);
    const identity = projectFileIdentity(projectDir);
    const entry = assetEntry('a', { file: 'assets/a.bmp', mime: 'image/bmp' });
    const i1 = await identity('a', entry);
    expect(i1).toEqual(expect.stringContaining('a.bmp|'));
    expect(await identity('a', entry)).toBe(i1);
    // mesmo tamanho, conteúdo e data novos
    await writeFile(file, imageB);
    await utimes(file, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
    const i2 = await identity('a', entry);
    expect(i2).not.toBe(i1);
    expect(await identity('x', assetEntry('x', { file: '../fora.bmp' }))).toBeNull();
    expect(await identity('y', assetEntry('y', { file: 'assets/nao-existe.bmp' }))).toBeNull();
    // e o caminho completo com o leitor padrão: a 2ª variante igual vem do cache sem converter
    const cacheDir = join(dir, 'c6');
    let conversions = 0;
    const ctx: VariantContext = {
      cacheDir,
      settings: pipelineSettings(),
      read: projectFileReader(projectDir),
      identity,
      convert: async (...args) => {
        conversions++;
        return convertImage(...args);
      },
    };
    const v1 = await ensureVariant(req(60, 40), entry, ctx);
    const v2 = await ensureVariant(req(60, 40), entry, ctx);
    expect([v1.cached, v2.cached, conversions]).toEqual([false, true, 1]);
  });
});

/** Os parâmetros da chave (espelho de `cacheParams` em `variant.ts`, com as configurações padrão). */
function paramsOf(w: number, h: number): string {
  const st = pipelineSettings();
  return JSON.stringify({
    v: ASSET_PIPELINE_VERSION,
    ops: [],
    maxPx: { w, h },
    q: st.webpQuality,
    e: st.webpEffort,
    side: st.maxSidePx,
    rt: st.resizeThreshold,
    ll: st.losslessMaxPixels,
  });
}
