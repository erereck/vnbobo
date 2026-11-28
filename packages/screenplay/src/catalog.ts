/**
 * `--catalogar` (F8_DESENHO §3.8; ROTEIRO.md §9.3), a parte PURA: alias pelo nome do arquivo, a caixa da arte útil pelo
 * alfa e a mescla com o catálogo existente (preserva o editado à mão; relata novos, mudados e sumidos — nunca apaga).
 * A leitura dos arquivos e a decodificação (sharp) são da CLI. Dono: F8.03a.
 */
import { CATALOG_KEYS } from './data.ts';
import type { ScreenplayCatalog, ScreenplayCatalogEntry } from './types.ts';

/** Alias pelo nome do arquivo: sem extensão, minúsculas, sem acento, `[^a-z0-9_]` → `_`. */
export function aliasFromFileName(name: string): string {
  const base = name.replace(/\\/g, '/').split('/').pop() ?? name;
  const noExt = base.replace(/\.[^.]+$/, '');
  const a = noExt
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return a || 'imagem';
}

/**
 * Caixa da arte útil pelo alfa: o menor retângulo com alfa > `threshold`. `alpha` = um byte por pixel (linha a linha).
 * Sem nenhum pixel visível = a imagem inteira.
 */
export function usefulArtBox(
  width: number,
  height: number,
  alpha: ArrayLike<number>,
  threshold = 8,
): [number, number, number, number] {
  let x0 = width;
  let y0 = height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if ((alpha[row + x] as number) > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return [0, 0, width, height];
  return [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
}

/** O que a CLI mediu de um arquivo da pasta de imagens. */
export interface CatalogScan {
  /** Caminho relativo à pasta do roteiro, com `/`. */
  readonly arquivo: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly largura?: number;
  readonly altura?: number;
  readonly alfa?: boolean;
  readonly arteUtil?: readonly [number, number, number, number];
}

export interface CatalogMergeReport {
  readonly novos: readonly string[];
  readonly mudaram: readonly string[];
  readonly sumiram: readonly string[];
  readonly iguais: number;
  /** Arquivos com o mesmo alias (o 2º em diante ganhou sufixo). */
  readonly renomeados: readonly { readonly arquivo: string; readonly alias: string }[];
}

const COMPUTED = ['arquivo', 'sha256', 'bytes', 'largura', 'altura', 'alfa', 'arteUtil'] as const;

/**
 * Mescla as medições com o catálogo existente. `scannedPrefix` = a pasta varrida (relativa ao roteiro, com `/`): só as
 * entradas dela que sumiram são marcadas `ausente`.
 */
export function mergeCatalog(
  old: ScreenplayCatalog | undefined,
  scans: readonly CatalogScan[],
  scannedPrefix: string,
): { catalog: ScreenplayCatalog; report: CatalogMergeReport } {
  const prev = (old?.imagens ?? {}) as Readonly<Record<string, ScreenplayCatalogEntry>>;
  const byFile = new Map<string, string>();
  for (const [alias, e] of Object.entries(prev)) if (typeof e?.arquivo === 'string') byFile.set(e.arquivo, alias);
  const next: Record<string, ScreenplayCatalogEntry> = {};
  for (const [alias, e] of Object.entries(prev)) next[alias] = e;
  const novos: string[] = [];
  const mudaram: string[] = [];
  const renomeados: { arquivo: string; alias: string }[] = [];
  let iguais = 0;
  const seenNow = new Set<string>();
  for (const s of [...scans].sort((a, b) => (a.arquivo < b.arquivo ? -1 : a.arquivo > b.arquivo ? 1 : 0))) {
    let alias = byFile.get(s.arquivo);
    if (!alias) {
      const base = aliasFromFileName(s.arquivo);
      alias = base;
      for (let n = 2; Object.hasOwn(next, alias) && next[alias]?.arquivo !== s.arquivo; n++) alias = `${base}_${n}`;
      if (alias !== base) renomeados.push({ arquivo: s.arquivo, alias });
    }
    seenNow.add(alias);
    const before = next[alias];
    const kept: Record<string, unknown> = {};
    if (before)
      for (const [k, v] of Object.entries(before))
        if (!(COMPUTED as readonly string[]).includes(k) && k !== 'ausente') kept[k] = v;
    const entry: Record<string, unknown> = {
      ...kept,
      arquivo: s.arquivo,
      sha256: s.sha256,
      bytes: s.bytes,
      ...(s.largura !== undefined ? { largura: s.largura } : {}),
      ...(s.altura !== undefined ? { altura: s.altura } : {}),
      ...(s.alfa !== undefined ? { alfa: s.alfa } : {}),
      ...(s.arteUtil ? { arteUtil: [...s.arteUtil] } : {}),
    };
    next[alias] = entry as ScreenplayCatalogEntry;
    if (!before) novos.push(alias);
    else if (before.sha256 !== s.sha256) mudaram.push(alias);
    else iguais++;
  }
  const sumiram: string[] = [];
  const prefix = scannedPrefix ? `${scannedPrefix.replace(/\/+$/, '')}/` : '';
  for (const [alias, e] of Object.entries(next)) {
    if (seenNow.has(alias)) continue;
    if (typeof e.arquivo !== 'string' || (prefix && !e.arquivo.startsWith(prefix))) continue;
    if (e.ausente !== true) sumiram.push(alias);
    next[alias] = { ...e, ausente: true };
  }
  const sorted: Record<string, ScreenplayCatalogEntry> = {};
  for (const k of Object.keys(next).sort()) sorted[k] = next[k] as ScreenplayCatalogEntry;
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(old ?? {})) if (k !== 'imagens' && k !== 'formato') extra[k] = v;
  return {
    catalog: { formato: 'catalogo/0', ...extra, imagens: sorted },
    report: { novos, mudaram, sumiram, iguais, renomeados },
  };
}

/** Chaves que o `--catalogar` calcula (o resto do catálogo é preservado). */
export const CATALOG_COMPUTED_KEYS: readonly string[] = COMPUTED;
export { CATALOG_KEYS };
