/**
 * O que a janela **Trocar por versões melhores…** usa do navegador (A1), num lugar só e INJETÁVEL (testes no Node e o
 * roteiro no Edge passam os seus):
 *
 * - escolher a PASTA de imagens SÓ PARA LEITURA (`showDirectoryPicker({ mode: 'read' })`; sem ele, o seletor de
 *   pasta do `<input webkitdirectory>`) — nunca permissão de escrita;
 * - escolher o arquivo do PowerPoint (`<input type="file">`, só leitura) e abri-lo pelo leitor de ZIP do núcleo do
 *   importador: `openZip` vem do módulo `zip-core.ts`, carregado sob demanda (pedaço à parte do bundle);
 * - ler os bytes de uma imagem do projeto (`AssetResolver.mediaUrl` — servidor local, pasta ou pendente `blob:`);
 * - decodificar e desenhar o SVG (`decode.ts`).
 */
import type { AssetEntry, AssetId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { ImageDecode } from './analyze.ts';
import type { RasterizeSvg } from './apply.ts';
import { browserDecode, browserRasterize } from './decode.ts';
import type { ApplyDeps } from './flow.ts';
import { walkImageFolder, type DirectoryHandleLike, type FolderFile, type OpenZip } from './sources.ts';

/** A pasta escolhida. */
export interface PickedFolder {
  readonly name: string;
  readonly files: readonly FolderFile[];
  readonly truncated: boolean;
}

/** Arquivo do PowerPoint escolhido (o `File` serve). */
export interface PickedFile {
  readonly name: string;
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  slice(start?: number, end?: number): { readonly size: number; arrayBuffer(): Promise<ArrayBuffer> };
}

export interface ArtSwapServices {
  /** Pasta de imagens (`null` = a pessoa desistiu). */
  pickFolder(signal?: AbortSignal): Promise<PickedFolder | null>;
  /** Arquivo `.pptx/.pptm` (`null` = desistiu). */
  pickPresentation(): Promise<PickedFile | null>;
  /** O leitor de ZIP do núcleo do importador está disponível (falso = o botão do PowerPoint fica desligado). */
  readonly zipAvailable: boolean;
  /** Abre o `.pptx` pelo leitor de ZIP do núcleo do importador (`null` = indisponível). */
  openZip(): Promise<OpenZip | null>;
  readAsset(env: EditorEnv, id: AssetId, entry: AssetEntry): Promise<Uint8Array>;
  readonly decode: ImageDecode;
  readonly rasterize: RasterizeSvg | null;
  /** O que "Concluir migração" e "Trocar numa cópia" chamam (padrão: as do Arquivo). */
  readonly applyDeps?: ApplyDeps;
}

/** Abre o seletor de arquivo/pasta do sistema (dentro do gesto do usuário). */
function pickInput(opts: { accept?: string; directory?: boolean }): Promise<File[]> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') return resolve([]);
    const input = document.createElement('input');
    input.type = 'file';
    if (opts.accept) input.accept = opts.accept;
    if (opts.directory) {
      input.setAttribute('webkitdirectory', '');
      input.multiple = true;
    }
    input.style.display = 'none';
    input.setAttribute('data-testid', opts.directory ? 'art-swap-folder-input' : 'art-swap-file-input');
    let settled = false;
    const done = (files: File[]): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => done([...(input.files ?? [])]));
    input.addEventListener('cancel', () => done([]));
    document.body.appendChild(input);
    input.click();
  });
}

type DirectoryPicker = (opts: { mode: 'read'; id?: string }) => Promise<DirectoryHandleLike>;

export const BROWSER_SERVICES: ArtSwapServices = {
  zipAvailable: true,
  async pickFolder(signal) {
    const picker = (globalThis as { showDirectoryPicker?: DirectoryPicker }).showDirectoryPicker;
    if (picker) {
      let dir: DirectoryHandleLike;
      try {
        dir = await picker({ mode: 'read', id: 'novelo-artes' });
      } catch {
        return null; // cancelou (AbortError) ou sem permissão
      }
      const walked = await walkImageFolder(dir, signal);
      return { name: dir.name, files: walked.files, truncated: walked.truncated };
    }
    const files = await pickInput({ directory: true });
    if (!files.length) return null;
    const rel = (f: File): string => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const top = rel(files[0] as File).split('/')[0] ?? 'Pasta';
    return {
      name: top,
      files: files.map((f) => ({ path: rel(f).split('/').slice(1).join('/') || f.name, file: f })),
      truncated: false,
    };
  },
  async pickPresentation() {
    const [file] = await pickInput({ accept: '.pptx,.pptm,.ppsx,.ppsm,.potx,.potm' });
    return file ?? null;
  },
  async openZip() {
    return (await import('./zip-core.ts')).openZip;
  },
  async readAsset(env, id, entry) {
    const url = env.assets?.mediaUrl(id);
    if (!url) throw new Error('As imagens do projeto não estão disponíveis.');
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Não foi possível ler a imagem ${entry.originalName || id} (${r.status}).`);
    return new Uint8Array(await r.arrayBuffer());
  },
  decode: browserDecode,
  rasterize: browserRasterize,
};
