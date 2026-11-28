/**
 * Apoio dos testes do `vnbobo roteiro` (F8.03a): uma pasta de roteiro SINTÉTICA numa pasta temporária FORA do
 * repositório — o roteiro de conformidade do `@vnbobo/screenplay` (ANA, CAIO… inventados) com as imagens GERADAS por
 * código (ruído + gradiente; retratos com margem transparente onde o catálogo diz a arte útil) e o `--catalogar` de
 * verdade. Nada de jogo.
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import sharp from 'sharp';
import type { CliIO } from '../src/types.ts';

export const CONFORMIDADE = join(import.meta.dirname, '..', '..', 'screenplay', 'test', 'fixtures', 'conformidade');

export function capture(): CliIO & { lines: string[]; text: () => string } {
  const lines: string[] = [];
  return { lines, out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

export function tempRoot(tag: string): string {
  return mkdtempSync(join(tmpdir(), `vnbobo-roteiro-${tag}-`));
}

/** PRNG com semente (as imagens são as mesmas a cada execução). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * PNG sintético w×h: gradiente com ruído (não de cor única). Com `art` ([x, y, w, h] em px), só a arte útil é opaca
 * e o resto é transparente (a margem que o `--catalogar` acha pelo alfa).
 */
export async function makePng(
  path: string,
  w: number,
  h: number,
  seed: number,
  art?: readonly number[],
): Promise<void> {
  const rnd = seeded(seed);
  const px = Buffer.alloc(w * h * 4);
  const [ax, ay, aw, ah] = art ?? [0, 0, w, h];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const n = Math.floor(rnd() * 40);
      px[i] = Math.min(255, Math.floor((x / w) * 200) + n);
      px[i + 1] = Math.min(255, Math.floor((y / h) * 200) + n);
      px[i + 2] = (seed * 37 + n) % 256;
      const inside =
        x >= (ax as number) &&
        x < (ax as number) + (aw as number) &&
        y >= (ay as number) &&
        y < (ay as number) + (ah as number);
      px[i + 3] = inside ? 255 : 0;
    }
  mkdirSync(dirname(path), { recursive: true });
  await sharp(px, { raw: { width: w, height: h, channels: 4 } })
    .png({ compressionLevel: 1 })
    .toFile(path);
}

/** Escala (para testes rápidos): as imagens do roteiro de conformidade saem com 1/`div` do tamanho do catálogo. */
export interface WorldOptions {
  readonly div?: number;
}

/**
 * Copia o roteiro de conformidade para `<root>/roteiro`, gera as imagens (`imagens/`, `sons/`) e tira o catálogo de
 * mão (o teste roda o `--catalogar` de verdade, que PRESERVA a linha dos olhos e as regiões escritas à mão).
 */
export async function conformidadeWorld(
  root: string,
  opts: WorldOptions = {},
): Promise<{ folder: string; project: string }> {
  const div = opts.div ?? 4;
  const folder = join(root, 'roteiro');
  cpSync(CONFORMIDADE, folder, { recursive: true, filter: (src) => !/arvore\.json$|esperado\.json$/.test(src) });
  const catalog = JSON.parse(readFileSync(join(folder, 'catalogo.json'), 'utf8')) as {
    imagens: Record<
      string,
      {
        arquivo: string;
        largura?: number;
        altura?: number;
        arteUtil?: number[];
        olhos?: number;
        regioes?: Record<string, number[]>;
      }
    >;
  };
  let seed = 1;
  for (const [alias, e] of Object.entries(catalog.imagens)) {
    const path = join(folder, e.arquivo);
    if (e.arquivo.endsWith('.ogg')) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(`OggS sintetico ${alias}`));
      continue;
    }
    const w = Math.max(8, Math.round((e.largura ?? 64) / div));
    const h = Math.max(8, Math.round((e.altura ?? 64) / div));
    const art = e.arteUtil?.map((v) => Math.round(v / div));
    await makePng(path, w, h, seed++, art);
    // o catálogo de mão guarda o que é DE MÃO (olhos, regiões, etiquetas) na escala nova; o resto vem do --catalogar
    if (e.olhos !== undefined) e.olhos = Math.round(e.olhos / div);
    for (const k of Object.keys(e.regioes ?? {}))
      (e.regioes as Record<string, number[]>)[k] = (e.regioes as Record<string, number[]>)[k]!.map((v) =>
        Math.round(v / div),
      );
    delete e.largura;
    delete e.altura;
    delete e.arteUtil;
  }
  writeFileSync(join(folder, 'catalogo.json'), `${JSON.stringify(catalog, null, 2)}\n`);
  return { folder, project: join(root, 'projeto') };
}

/** Todos os arquivos de uma pasta (relativos) com SHA-256 e data — a "lista de arquivos antes = depois". */
export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (abs: string): void => {
    let entries;
    try {
      entries = readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = join(abs, e.name);
      if (e.isDirectory()) walk(p);
      else
        out[relative(dir, p).replace(/\\/g, '/')] =
          `${createHash('sha256').update(readFileSync(p)).digest('hex')}@${statSync(p).mtimeMs}`;
    }
  };
  walk(dir);
  return out;
}

/** Só os hashes (sem data) — "mesmos bytes". */
export const hashes = (snap: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(snap).map(([k, v]) => [k, v.split('@')[0] as string]));
