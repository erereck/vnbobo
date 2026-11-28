/**
 * Fonte em memória: testes, exemplos embutidos e projeto novo ainda sem pasta. Grava no próprio
 * mapa (a interface de gravação — `fs` com o commit em duas fases — é a mesma das outras fontes).
 * Arquivos de texto (`*.json`, inclusive os `.tmp` e o manifesto) ficam em `files` como TEXTO
 * (os testes leem e mexem direto); os binários (assets) em `binary`.
 */
import { imageVariantKey, type AssetId, type ImageRef } from '@vnbobo/format';
import { assertSafePath, bytesText, textBytes, type ProjectFs } from './fs.ts';
import { writerOf, type ProjectSource } from './source.ts';

export interface MemorySourceOptions {
  key: string;
  label: string;
  /** Arquivos de texto (JSON) por caminho relativo. */
  files: Record<string, string>;
  /** Arquivos binários (assets) por caminho relativo. */
  binary?: Map<string, Uint8Array>;
  /** URL de um asset (padrão: `memory://<key>/<asset>`). */
  assetUrl?: (asset: AssetId, variantKey: string) => string;
  fontCssUrl?: string | null;
  readOnly?: boolean;
}

/** JSON e (F6) scripts ficam como TEXTO em `files`. */
const isText = (path: string): boolean => /\.(json|ts|js|mjs)(\.tmp)?$/.test(path);

/** `ProjectFs` sobre o mapa de textos + o de binários de uma fonte em memória. */
export function memoryFsOver(files: Record<string, string>, binary: Map<string, Uint8Array>): ProjectFs {
  return {
    async read(path) {
      assertSafePath(path);
      const b = binary.get(path);
      if (b) return b.slice();
      const t = files[path];
      return t === undefined ? null : textBytes(t);
    },
    async write(path, data) {
      assertSafePath(path);
      if (isText(path)) {
        files[path] = bytesText(data);
        binary.delete(path);
      } else {
        binary.set(path, data.slice());
        delete files[path];
      }
    },
    async move(from, to) {
      assertSafePath(from);
      assertSafePath(to);
      const b = binary.get(from);
      const t = files[from];
      if (b === undefined && t === undefined) throw new Error(`Arquivo não encontrado: ${from}`);
      if (b !== undefined) {
        binary.set(to, b);
        binary.delete(from);
      } else {
        files[to] = t as string;
        delete files[from];
      }
    },
    async remove(path) {
      assertSafePath(path);
      binary.delete(path);
      delete files[path];
    },
    async list(dir) {
      const prefix = dir ? `${dir.replace(/\/$/, '')}/` : '';
      return [...new Set([...Object.keys(files), ...binary.keys()])].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

export function createMemorySource(
  opts: MemorySourceOptions,
): ProjectSource & { files: Record<string, string>; binary: Map<string, Uint8Array> } {
  const files = opts.files;
  const binary = opts.binary ?? new Map<string, Uint8Array>();
  const url = opts.assetUrl ?? ((asset: AssetId, key: string) => `memory://${opts.key}/${key || asset}`);
  const fs = opts.readOnly ? null : memoryFsOver(files, binary);
  return {
    kind: 'memory',
    key: `mem:${opts.key}`,
    label: opts.label,
    files,
    binary,
    async readJson(path) {
      const text = files[path];
      if (text === undefined) throw new Error(`Arquivo não encontrado: ${path}`);
      return JSON.parse(text) as unknown;
    },
    async readText(path) {
      assertSafePath(path);
      const t = files[path];
      if (t !== undefined) return t;
      const b = binary.get(path);
      return b ? bytesText(b) : null;
    },
    async listFiles(dir) {
      const prefix = dir ? `${dir.replace(/\/$/, '')}/` : '';
      return [...new Set([...Object.keys(files), ...binary.keys()])].filter((k) => k.startsWith(prefix)).sort();
    },
    imageUrl(ref: ImageRef) {
      return url(ref.asset, imageVariantKey(ref));
    },
    mediaUrl(asset) {
      return url(asset, asset);
    },
    fontCssUrl() {
      return opts.fontCssUrl ?? null;
    },
    fs,
    ...(opts.readOnly ? { readOnlyReason: 'Este projeto é somente leitura.' } : {}),
    writer: writerOf(fs),
  };
}
