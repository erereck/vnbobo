/**
 * PASTA DO COMPUTADOR (File System Access API do Edge/Chrome — docs/EDITOR.md §8.1): Arquivo › Abrir
 * pasta… (`showDirectoryPicker({ mode: 'readwrite' })`), Recentes (o handle guardado no IndexedDB) ou
 * um handle INJETADO (`__vnboboEditor.openDirectory(handle)` — o OPFS nos testes no Edge, porque o
 * seletor nativo não é automatizável).
 *
 * - Leitura/gravação pelo `ProjectFs` (`createWritable` grava num `.crswap` e troca no `close`;
 *   `move()` quando o navegador tem, senão cópia idempotente) — o commit em duas fases é o de sempre.
 * - Imagens e mídia: `URL.createObjectURL` do ARQUIVO (um `File` é só uma referência ao disco; nada
 *   é lido para a memória). A URL precisa sair na hora (o render pede síncrono), então a abertura
 *   indexa a pasta `assets/` antes (`prepare`); as URLs são criadas sob demanda, guardadas e soltas
 *   no `dispose`. Miniaturas: variante REDUZIDA pela largura com `createImageBitmap` (pronta para a
 *   próxima vez que a miniatura for desenhada).
 * - Operações de COR (`colorOps`) não são assadas no navegador até o pedido 5 ao T06 (`applyColorOps`
 *   puro): a imagem original aparece e a abertura avisa "cores aproximadas".
 */
import { collectImageRefs, imageVariantKey, slugify, type AssetId, type ImageRef, type Project } from '@vnbobo/format';
import { hasServer } from '../app/host.ts';
import { assertSafePath, type ProjectFs } from './fs.ts';
import { familiesCssUrl, writerOf, type ImageUrlOptions, type ProjectSource } from './source.ts';

/** Partes do File System Access que usamos (o `lib.dom` do TS não traz todas). */
type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
};
interface MovableFile extends FileSystemFileHandle {
  move?(dir: FileSystemDirectoryHandle, name: string): Promise<void>;
}

const isNotFound = (e: unknown): boolean =>
  (e as { name?: string })?.name === 'NotFoundError' || (e as { name?: string })?.name === 'TypeMismatchError';

async function dirOf(
  root: FileSystemDirectoryHandle,
  parts: readonly string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle | null> {
  let cur = root;
  for (const p of parts) {
    try {
      cur = await cur.getDirectoryHandle(p, { create });
    } catch (e) {
      if (isNotFound(e)) return null;
      throw e;
    }
  }
  return cur;
}

function split(path: string): { dirs: string[]; name: string } {
  assertSafePath(path);
  const parts = path.split('/');
  return { dirs: parts.slice(0, -1), name: parts.at(-1) as string };
}

async function fileHandle(root: FileSystemDirectoryHandle, path: string): Promise<FileSystemFileHandle | null> {
  const { dirs, name } = split(path);
  const dir = await dirOf(root, dirs, false);
  if (!dir) return null;
  try {
    return await dir.getFileHandle(name);
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

async function writeHandle(root: FileSystemDirectoryHandle, path: string, data: Uint8Array): Promise<void> {
  const { dirs, name } = split(path);
  const dir = (await dirOf(root, dirs, true)) as FileSystemDirectoryHandle;
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  try {
    await w.write(data as unknown as FileSystemWriteChunkType);
    await w.close();
  } catch (e) {
    await w.abort().catch(() => undefined);
    throw e;
  }
}

/** `ProjectFs` sobre um `FileSystemDirectoryHandle`. */
export function directoryFs(root: FileSystemDirectoryHandle): ProjectFs {
  return {
    async read(path) {
      const fh = await fileHandle(root, path);
      if (!fh) return null;
      return new Uint8Array(await (await fh.getFile()).arrayBuffer());
    },
    write: (path, data) => writeHandle(root, path, data),
    async move(from, to) {
      const src = (await fileHandle(root, from)) as MovableFile | null;
      if (!src) throw new Error(`Arquivo não encontrado: ${from}`);
      const { dirs, name } = split(to);
      const dir = (await dirOf(root, dirs, true)) as FileSystemDirectoryHandle;
      if (src.move) {
        try {
          // o destino é substituído: apaga antes (o `move` do Chromium recusa sobrescrever em algumas versões)
          await dir.removeEntry(name).catch(() => undefined);
          await src.move(dir, name);
          return;
        } catch {
          // cai na cópia
        }
      }
      // cópia (idempotente: a recuperação pode repetir) + apagar o `.tmp`
      const data = new Uint8Array(await (await src.getFile()).arrayBuffer());
      await writeHandle(root, to, data);
      const f = split(from);
      await ((await dirOf(root, f.dirs, false)) as FileSystemDirectoryHandle)
        .removeEntry(f.name)
        .catch(() => undefined);
    },
    async remove(path) {
      const { dirs, name } = split(path);
      const dir = await dirOf(root, dirs, false);
      if (!dir) return;
      try {
        await dir.removeEntry(name);
      } catch (e) {
        if (!isNotFound(e)) throw e;
      }
    },
    async list(dirPath) {
      const out: string[] = [];
      const start = dirPath ? await dirOf(root, dirPath.split('/'), false) : root;
      const walk = async (dir: DirHandle, prefix: string): Promise<void> => {
        for await (const h of dir.values?.() ?? []) {
          if (h.kind === 'directory') await walk(h as DirHandle, `${prefix}${h.name}/`);
          else out.push(`${prefix}${h.name}`);
        }
      };
      if (start) await walk(start as DirHandle, dirPath ? `${dirPath.replace(/\/$/, '')}/` : '');
      return out.sort();
    },
  };
}

type UrlApi = Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;

/** W20: as fontes livres da pasta — a rota do servidor ou, no editor como site, o `fonts.css` estático do site. */
const defaultFontCss = (): string => (hasServer() ? '/__vnbobo/api/fonts.css' : './fonts/fonts.css');

export interface DirectorySourceOptions {
  /** Nome para mostrar (padrão: o nome da pasta). */
  label?: string;
  /**
   * W20: chave da fonte (trava entre abas, diário antes do `uid`, Recentes). Padrão `dir:<nome da pasta>`; os projetos
   * deste navegador usam `nav:<id>` (duas pastas com o mesmo nome não colidem).
   */
  key?: string;
  /**
   * Rota de `@font-face` das fontes livres no servidor local (padrão `/__vnbobo/api/fonts.css`: o
   * editor da F4 sempre roda com ele; W20: no editor como site, `./fonts/fonts.css` — o arquivo estático do site);
   * `null` = fontes do sistema.
   */
  fontCssBase?: string | null;
  url?: UrlApi;
  /** Reduz imagens das miniaturas (padrão: `createImageBitmap` + canvas). */
  shrink?: (file: Blob, maxWidthPx: number) => Promise<Blob | null>;
  /** Somente leitura (sem permissão de gravar). */
  readOnly?: boolean;
}

export interface DirectorySource extends ProjectSource {
  readonly handle: FileSystemDirectoryHandle;
  /** Indexa `assets/` (as URLs de imagem saem síncronas depois disto). Chamado pela abertura. */
  prepare(project: Project): Promise<void>;
  /** O projeto tem operações de cor que esta fonte não assa (aviso "cores aproximadas"). */
  approximateColors(slides: Iterable<{ objects: unknown }>): boolean;
}

async function defaultShrink(file: Blob, maxWidthPx: number): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null;
  const probe = await createImageBitmap(file);
  if (probe.width <= maxWidthPx) {
    probe.close();
    return null;
  }
  const h = Math.max(1, Math.round((probe.height * maxWidthPx) / probe.width));
  probe.close();
  const bmp = await createImageBitmap(file, { resizeWidth: maxWidthPx, resizeHeight: h, resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(maxWidthPx, h);
  canvas.getContext('2d')?.drawImage(bmp, 0, 0);
  bmp.close();
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.8 });
}

/** Fonte sobre uma pasta do computador (ou um handle do OPFS). */
export function createDirectorySource(
  handle: FileSystemDirectoryHandle,
  opts: DirectorySourceOptions = {},
): DirectorySource {
  const url: UrlApi | null = opts.url ?? (typeof URL !== 'undefined' && 'createObjectURL' in URL ? URL : null);
  const fs = opts.readOnly ? null : directoryFs(handle);
  const readFs = directoryFs(handle);
  let project: Project | null = null;
  const files = new Map<AssetId, File>();
  const urls = new Map<string, string>();
  const thumbs = new Map<string, string>();
  const shrinking = new Set<string>();
  const shrink = opts.shrink ?? defaultShrink;
  const dec = new TextDecoder();

  const fileUrl = (asset: AssetId): string => {
    const hit = urls.get(asset);
    if (hit) return hit;
    const f = files.get(asset);
    if (!f || !url) return '';
    const u = url.createObjectURL(f);
    urls.set(asset, u);
    return u;
  };

  return {
    kind: 'directory',
    handle,
    key: opts.key ?? `dir:${slugify(handle.name) || 'pasta'}`,
    label: opts.label ?? `Pasta: ${handle.name}`,
    fs,
    ...(fs ? {} : { readOnlyReason: 'Sem permissão para gravar nesta pasta: use Salvar como….' }),
    writer: writerOf(fs),
    async readJson(path) {
      const d = await readFs.read(path);
      if (!d) throw new Error(`Arquivo não encontrado: ${path}`);
      return JSON.parse(dec.decode(d)) as unknown;
    },
    // F6 (L01): scripts — também numa pasta sem permissão de gravar
    async readText(path) {
      const d = await readFs.read(path);
      return d ? dec.decode(d) : null;
    },
    listFiles: (dir) => (readFs.list as NonNullable<ProjectFs['list']>)(dir),
    async prepare(p) {
      project = p;
      const assetsDir = await dirOf(handle, ['assets'], false);
      if (!assetsDir) return;
      const byName = new Map<string, FileSystemFileHandle>();
      for await (const h of (assetsDir as DirHandle).values?.() ?? [])
        if (h.kind === 'file') byName.set(h.name, h as FileSystemFileHandle);
      const wanted = Object.entries(p.assets).flatMap(([id, e]) => {
        const name = e.file.startsWith('assets/') ? e.file.slice('assets/'.length) : null;
        const fh = name ? byName.get(name) : undefined;
        return fh ? [[id, fh] as const] : [];
      });
      // `getFile` é barato (referência ao disco); em lotes para não abrir milhares de uma vez
      for (let i = 0; i < wanted.length; i += 64) {
        await Promise.all(
          wanted.slice(i, i + 64).map(async ([id, fh]) => {
            try {
              files.set(id, await fh.getFile());
            } catch {
              // arquivo sumiu: a imagem fica quebrada (o Verificar acusa)
            }
          }),
        );
      }
    },
    approximateColors(slides) {
      for (const s of slides) for (const r of collectImageRefs(s as never)) if (r.colorOps?.length) return true;
      return false;
    },
    imageUrl(ref: ImageRef, _displayPt?: { w: number; h: number }, o?: ImageUrlOptions) {
      if (o?.maxWidthPx) {
        const key = `${imageVariantKey(ref)}@${o.maxWidthPx}`;
        const t = thumbs.get(key);
        if (t) return t;
        const f = files.get(ref.asset);
        if (f && url && !shrinking.has(key)) {
          shrinking.add(key);
          void shrink(f, o.maxWidthPx)
            .then((b) => thumbs.set(key, b ? url.createObjectURL(b) : fileUrl(ref.asset)))
            .catch(() => thumbs.set(key, fileUrl(ref.asset)));
        }
      }
      return fileUrl(ref.asset);
    },
    mediaUrl: (asset) => fileUrl(asset),
    fontCssUrl() {
      const base = opts.fontCssBase === undefined ? defaultFontCss() : opts.fontCssBase;
      if (!base || !project) return null;
      const families = [...new Set(Object.values(project.fonts.substitutions).map((s) => s.family))].sort();
      return families.length ? `${base}?${families.map((f) => `f=${encodeURIComponent(f)}`).join('&')}` : null;
    },
    fontCssUrlFor(families) {
      const base = opts.fontCssBase === undefined ? defaultFontCss() : opts.fontCssBase;
      return base ? familiesCssUrl(base, families) : null;
    },
    dispose() {
      for (const u of urls.values()) url?.revokeObjectURL(u);
      for (const u of thumbs.values())
        if (u.startsWith('blob:') && ![...urls.values()].includes(u)) url?.revokeObjectURL(u);
      urls.clear();
      thumbs.clear();
      files.clear();
    },
  };
}

export function isDirectorySource(s: ProjectSource | null | undefined): s is DirectorySource {
  return !!s && s.kind === 'directory' && typeof (s as Partial<DirectorySource>).prepare === 'function';
}

/** `showDirectoryPicker` existe (Edge/Chrome no PC)? */
export function canPickDirectory(): boolean {
  return typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

/** Abre o seletor de pasta (leitura e gravação). `null` = a pessoa cancelou. */
export async function pickDirectory(id = 'novelo-projeto'): Promise<FileSystemDirectoryHandle | null> {
  const picker = (globalThis as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> })
    .showDirectoryPicker;
  if (!picker) throw new Error('Este navegador não abre pastas do computador (use o Edge ou o Chrome no PC).');
  try {
    return await picker({ id, mode: 'readwrite', startIn: 'documents' });
  } catch (e) {
    if ((e as { name?: string })?.name === 'AbortError') return null;
    throw e;
  }
}

/** Confere/pede a permissão de gravar (Recentes: precisa de um clique da pessoa). */
export async function ensurePermission(handle: FileSystemDirectoryHandle, ask: boolean): Promise<boolean> {
  const h = handle as DirHandle;
  const mode = { mode: 'readwrite' as const };
  if ((await h.queryPermission?.(mode)) === 'granted') return true;
  if (!ask || !h.requestPermission) return !h.queryPermission;
  return (await h.requestPermission(mode)) === 'granted';
}
