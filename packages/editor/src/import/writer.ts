/**
 * ESCRITORES da importação (F7, I2 — F7_DESENHO §11): para onde vão os arquivos que o Worker produz. A mesma interface
 * em três lugares:
 *
 * - `serverWriter` — o servidor local (repositório ou pacote portátil) pela rota `dev/import-route.ts`: pasta
 *   temporária + troca atômica do lado de lá; cada asset num `PUT` (o corpo vai como `Blob`: a página não copia os
 *   bytes de novo);
 * - `folderWriter` — uma pasta do computador (File System Access): subpasta temporária `<id>.importando-<token>` e, no
 *   fim, `move()` para `<id>` (sem `move`, cópia com o `project.json` por ÚLTIMO — sem ele a pasta não abre como
 *   projeto; a cópia que para no meio apaga a `<id>` que criou; sobras de uma aba fechada no meio saem na próxima
 *   importação do mesmo projeto). Guarda (`unsafeFolder`): a pasta escolhida não pode conter um original nem ficar
 *   dentro da pasta do jogo (`resolve` nos dois sentidos), nem parecer a de um jogo (`.ppt*`/`.pps*`, chamar-se `Data`
 *   ou ter uma `Data/` com arquivos do jogo, ter arquivos da `Data/` do jogo);
 * - `memoryWriter` — testes.
 *
 * Dono: I2 (F7).
 */
import {
  ASSET_PATH_RE,
  IMPORT_API,
  IMPORT_WRITE_HEADER,
  PRESENTATION_FILE_RE,
  fileUrl,
  isImportPath,
  parseWorkDir,
  tempDirName,
  type BeginResponse,
  type FinishResponse,
  type ImportMode,
  type ImportRefusal,
} from './protocol.ts';
import { serverFetch } from '../app/host.ts';

export interface WriterBegin {
  /** Assets que o destino já tem (`<id>.<ext>` → bytes): não precisam ir de novo. */
  have: ReadonlyMap<string, number>;
}

export interface ImportWriter {
  readonly kind: 'server' | 'folder' | 'memory';
  begin(id: string, mode: ImportMode): Promise<WriterBegin>;
  putAsset(id: string, ext: string, bytes: Uint8Array): Promise<void>;
  /** Um texto do projeto: `string` ou os bytes UTF-8 já prontos (os do Worker, transferidos — W15). */
  putText(path: string, text: string | Uint8Array): Promise<void>;
  /** Troca atômica: a importação vira o projeto. */
  finish(): Promise<FinishResponse>;
  /** Descarta o que foi gravado (falha, cancelamento). Nunca lança. */
  abort(): Promise<void>;
}

/** Recusa do destino (já existe, migração concluída, pasta de um jogo…) — a janela mostra `refusal.message`. */
export class ImportRefusedError extends Error {
  override readonly name = 'ImportRefusedError';
  readonly refusal: ImportRefusal;
  readonly status: number;
  constructor(refusal: ImportRefusal, status = 409) {
    super(refusal.message);
    this.refusal = refusal;
    this.status = status;
  }
}

async function refusalOf(r: Response, what: string): Promise<Error> {
  let text = '';
  try {
    text = await r.text();
  } catch {
    // sem corpo
  }
  try {
    const body = JSON.parse(text) as Partial<ImportRefusal>;
    if (typeof body.code === 'string' && typeof body.message === 'string')
      return new ImportRefusedError(body as ImportRefusal, r.status);
  } catch {
    // texto simples
  }
  return new Error(`${what} (${r.status}${text ? `: ${text.slice(0, 300)}` : ''})`);
}

// ---------------------------------------------------------------------------------------------
// Servidor local
// ---------------------------------------------------------------------------------------------

export function serverWriter(fetcher: typeof fetch = serverFetch, base = IMPORT_API): ImportWriter {
  let token: string | null = null;
  const write = { [IMPORT_WRITE_HEADER]: '1' };
  const need = (): string => {
    if (!token) throw new Error('importação não começou');
    return token;
  };
  const put = async (rel: string, body: Blob): Promise<void> => {
    const r = await fetcher(fileUrl(base, need(), rel), {
      method: 'PUT',
      headers: { ...write, 'content-type': 'application/octet-stream' },
      body,
    });
    if (!r.ok) throw await refusalOf(r, `Não foi possível gravar ${rel}`);
  };
  return {
    kind: 'server',
    async begin(id, mode) {
      const r = await fetcher(`${base}/local/begin`, {
        method: 'POST',
        headers: { ...write, 'content-type': 'application/json' },
        body: JSON.stringify({ id, mode }),
      });
      if (!r.ok) throw await refusalOf(r, 'Não foi possível começar a gravar a importação');
      const b = (await r.json()) as BeginResponse;
      token = b.token;
      return { have: new Map(Object.entries(b.have ?? {})) };
    },
    putAsset: (id, ext, bytes) => put(`assets/${id}.${ext}`, new Blob([bytes as Uint8Array<ArrayBuffer>])),
    putText: (path, text) => put(path, new Blob([text as string | Uint8Array<ArrayBuffer>])),
    async finish() {
      const r = await fetcher(`${base}/local/${need()}/finish`, { method: 'POST', headers: write });
      if (!r.ok) throw await refusalOf(r, 'Não foi possível concluir a importação');
      token = null;
      return (await r.json()) as FinishResponse;
    },
    async abort() {
      if (!token) return;
      const t = token;
      token = null;
      try {
        await fetcher(`${base}/local/${t}/abort`, { method: 'POST', headers: write });
      } catch {
        // o servidor limpa restos sozinho (`recover`)
      }
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Pasta do computador (File System Access)
// ---------------------------------------------------------------------------------------------

/** O pedaço de `FileSystemDirectoryHandle` usado (OPFS nos testes). */
export interface DirHandleLike {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirHandleLike>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string, opts?: { recursive?: boolean }): Promise<void>;
  values(): AsyncIterable<DirHandleLike | FileHandleLike>;
  resolve?(possibleDescendant: unknown): Promise<string[] | null>;
  move?(parent: DirHandleLike, name: string): Promise<void>;
}

export interface FileHandleLike {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<Blob>;
  createWritable(): Promise<{ write(data: Blob | string | Uint8Array): Promise<void>; close(): Promise<void> }>;
}

const notFound = (e: unknown): boolean => (e as { name?: string })?.name === 'NotFoundError';

async function hasEntry(dir: DirHandleLike, name: string): Promise<boolean> {
  for await (const h of dir.values()) if (h.name.toLowerCase() === name.toLowerCase()) return true;
  return false;
}

/** Arquivos do sistema que aparecem em qualquer pasta do Windows/macOS (não dizem nada sobre a pasta). */
const SYSTEM_FILE_RE = /^(desktop\.ini|thumbs\.db|\.ds_store)$/i;

/** Uma pasta `Data` com arquivos que não são do VNbobo (`.json`) — a de um jogo. */
async function hasGameData(dir: DirHandleLike): Promise<boolean> {
  for await (const x of dir.values())
    if (x.kind === 'directory' || (!x.name.toLowerCase().endsWith('.json') && !SYSTEM_FILE_RE.test(x.name)))
      return true;
  return false;
}

/**
 * A pasta escolhida é (ou fica dentro de, ou contém) a de um JOGO? Motivo em pt-BR, ou `null`. Os originais são
 * SOMENTE LEITURA (CLAUDE.md #1): a importação nunca grava ao lado deles nem dentro da pasta do jogo.
 *
 * - `originals`: os handles escolhidos (a pasta do jogo e/ou as apresentações). A pasta escolhida não pode CONTER
 *   nenhum (`destino.resolve(original)`) nem ficar DENTRO da pasta do jogo (`pastaDoJogo.resolve(destino)` — a `Data/`
 *   do jogo, uma subpasta nova…). Um handle de ARQUIVO não diz em que pasta está: com arquivos soltos, só as regras de
 *   conteúdo abaixo valem (por isso a janela recomenda escolher a pasta do jogo);
 * - `dataFileNames`: nomes dos arquivos da `Data/` do jogo (pasta do jogo escolhida): a pasta escolhida não pode ter
 *   nenhum deles (é a `Data/`, ou uma cópia/subpasta dela);
 * - conteúdo, para qualquer origem: apresentação do PowerPoint dentro; chamar-se `Data` com arquivos de jogo; ter uma
 *   subpasta `Data` com arquivos de jogo.
 */
export async function unsafeFolder(
  dir: DirHandleLike,
  originals: readonly unknown[] = [],
  dataFileNames: readonly string[] = [],
): Promise<string | null> {
  for (const o of originals) {
    const inside = await dir.resolve?.(o).catch(() => null);
    if (inside) return 'a pasta escolhida contém o jogo que está sendo importado';
    const game = o as Partial<DirHandleLike> | null;
    if (game?.kind === 'directory' && typeof game.resolve === 'function') {
      const under = await game.resolve(dir).catch(() => null);
      if (under) return 'a pasta escolhida fica dentro da pasta do jogo';
    }
  }
  if (dir.name.toLowerCase() === 'data' && (await hasGameData(dir)))
    return 'a pasta escolhida parece a pasta Data de um jogo';
  const names = new Set(dataFileNames.filter((n) => !SYSTEM_FILE_RE.test(n)).map((n) => n.toLowerCase()));
  for await (const h of dir.values()) {
    if (h.kind === 'file' && PRESENTATION_FILE_RE.test(h.name))
      return `a pasta escolhida tem uma apresentação do PowerPoint (${h.name})`;
    if (h.kind === 'file' && names.has(h.name.toLowerCase()))
      return `a pasta escolhida tem arquivos do jogo (${h.name})`;
    if (h.kind === 'directory' && h.name.toLowerCase() === 'data' && (await hasGameData(h)))
      return 'a pasta escolhida parece a de um jogo original (tem uma pasta Data)';
  }
  return null;
}

async function dirAt(root: DirHandleLike, parts: readonly string[], create: boolean): Promise<DirHandleLike> {
  let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return d;
}

async function writeAt(root: DirHandleLike, rel: string, data: Blob): Promise<void> {
  const parts = rel.split('/');
  const name = parts.pop() as string;
  const dir = await dirAt(root, parts, true);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

async function existsAt(root: DirHandleLike, rel: string): Promise<boolean> {
  const parts = rel.split('/');
  const name = parts.pop() as string;
  try {
    const dir = await dirAt(root, parts, false);
    await dir.getFileHandle(name);
    return true;
  } catch (e) {
    if (notFound(e) || (e as { name?: string })?.name === 'TypeMismatchError') return false;
    throw e;
  }
}

async function listAll(dir: DirHandleLike, prefix = ''): Promise<string[]> {
  const out: string[] = [];
  for await (const h of dir.values()) {
    const rel = `${prefix}${h.name}`;
    if (h.kind === 'directory') out.push(...(await listAll(h, `${rel}/`)));
    else out.push(rel);
  }
  return out;
}

export interface FolderWriterOptions {
  /** Handles dos originais escolhidos — a pasta do jogo e/ou as apresentações (guarda `resolve`). */
  originals?: readonly unknown[];
  /** Nomes dos arquivos da `Data/` do jogo (guarda: a pasta escolhida não pode ter nenhum). */
  dataFileNames?: readonly string[];
  newToken?: () => string;
  /** Relógio (testes): sobras de importação mais velhas que `STALE_MS` são apagadas no começo. */
  now?: () => number;
}

const randomToken = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Sobra de importação interrompida (aba fechada no meio): sem gravação nova há 2 min. Uma importação em andamento grava
 * a cada asset; a cópia final grava a cada arquivo.
 */
export const STALE_MS = 2 * 60_000;

/** Data da gravação mais nova dentro da pasta (`-Infinity` = vazia ou sem data). */
async function newestWrite(dir: DirHandleLike): Promise<number> {
  let newest = -Infinity;
  for await (const h of dir.values()) {
    const t =
      h.kind === 'directory'
        ? await newestWrite(h)
        : (((await h.getFile().catch(() => null)) as { lastModified?: number } | null)?.lastModified ?? -Infinity);
    if (t > newest) newest = t;
  }
  return newest;
}

/**
 * No começo de uma importação de `id`: apaga as sobras de importações INTERROMPIDAS do mesmo projeto nesta pasta — as
 * temporárias `<id>.importando-*` paradas e, com elas, uma `<id>` pela metade (cópia final interrompida: sem
 * `project.json`). Nunca mexe numa `<id>` com `project.json` (um projeto de verdade).
 */
async function sweepInterrupted(parent: DirHandleLike, id: string, now: number): Promise<void> {
  const stale: string[] = [];
  let partial: DirHandleLike | null = null;
  for await (const h of parent.values()) {
    if (h.kind !== 'directory') continue;
    const w = parseWorkDir(h.name);
    if (w?.kind === 'temp' && w.id === id && now - (await newestWrite(h)) > STALE_MS) stale.push(h.name);
    else if (h.name === id) partial = h;
  }
  if (!stale.length) return;
  for (const name of stale) await parent.removeEntry(name, { recursive: true }).catch(() => undefined);
  if (partial && !(await existsAt(partial, 'project.json')) && now - (await newestWrite(partial)) > STALE_MS)
    await parent.removeEntry(id, { recursive: true }).catch(() => undefined);
}

/** Importação NOVA numa pasta do computador: `<pasta escolhida>/<id>/`. */
export function folderWriter(parent: DirHandleLike, opts: FolderWriterOptions = {}): ImportWriter {
  let temp: DirHandleLike | null = null;
  let tempName = '';
  let id = '';
  let files = 0;
  let bytes = 0;
  const need = (): DirHandleLike => {
    if (!temp) throw new Error('importação não começou');
    return temp;
  };
  const put = async (rel: string, data: Blob): Promise<void> => {
    if (!isImportPath(rel, 'new')) throw new ImportRefusedError({ code: 'invalid', message: `não grava ${rel}` }, 403);
    await writeAt(need(), rel, data);
    files++;
    bytes += data.size;
  };
  return {
    kind: 'folder',
    async begin(projectId, mode) {
      if (mode !== 'new')
        throw new ImportRefusedError({
          code: 'notImported',
          message:
            'Reimportar só funciona em projetos da pasta de projetos do VNbobo. Para uma pasta do computador, use "Importar como cópia".',
        });
      const why = await unsafeFolder(parent, opts.originals, opts.dataFileNames);
      if (why) throw new ImportRefusedError({ code: 'unsafe', message: `Não é possível gravar aqui: ${why}.` });
      await sweepInterrupted(parent, projectId, (opts.now ?? Date.now)());
      if (await hasEntry(parent, projectId))
        throw new ImportRefusedError({ code: 'exists', message: `Já existe uma pasta "${projectId}" aqui.` });
      id = projectId;
      tempName = tempDirName(projectId, (opts.newToken ?? randomToken)());
      temp = await parent.getDirectoryHandle(tempName, { create: true });
      return { have: new Map() };
    },
    putAsset: (assetId, ext, data) => put(`assets/${assetId}.${ext}`, new Blob([data as Uint8Array<ArrayBuffer>])),
    putText: (path, text) => put(path, new Blob([text as string | Uint8Array<ArrayBuffer>])),
    async finish() {
      const t0 = performance.now();
      const dir = need();
      // completa? (`project.json`, seções e assets declarados)
      const pj = await (await (await dir.getFileHandle('project.json')).getFile()).text();
      const project = JSON.parse(pj) as {
        chapters: { sections: { file: string }[] }[];
        assets: Record<string, { file: string }>;
      };
      const need2 = [
        ...project.chapters.flatMap((c) => c.sections.map((s) => s.file)),
        ...Object.values(project.assets).map((a) => a.file),
      ];
      for (const rel of need2)
        if (!(await existsAt(dir, rel)))
          throw new ImportRefusedError({
            code: 'incomplete',
            message: `A importação não terminou de gravar (${rel}); nada foi trocado.`,
          });
      if (await hasEntry(parent, id))
        throw new ImportRefusedError({ code: 'exists', message: `Já existe uma pasta "${id}" aqui.` });
      let moved = false;
      if (dir.move) {
        try {
          await dir.move(parent, id);
          moved = true;
        } catch {
          // cópia abaixo
        }
      }
      if (!moved) {
        // cópia com o `project.json` por ÚLTIMO; parou no meio = a `<id>` (criada AGORA, por esta importação — a
        // conferência acima) sai antes do erro subir: nada pela metade fica visível e a nova tentativa não é recusada
        try {
          const target = await parent.getDirectoryHandle(id, { create: true });
          const all = (await listAll(dir)).filter((r) => r !== 'project.json');
          for (const rel of [...all, 'project.json']) {
            const parts = rel.split('/');
            const name = parts.pop() as string;
            const blob = await (await (await dirAt(dir, parts, false)).getFileHandle(name)).getFile();
            await writeAt(target, rel, blob);
          }
        } catch (e) {
          await parent.removeEntry(id, { recursive: true }).catch(() => undefined);
          throw e;
        }
        await parent.removeEntry(tempName, { recursive: true }).catch(() => undefined);
      }
      temp = null;
      return { id, mode: 'new', files, bytes, kept: 0, ms: Math.round(performance.now() - t0) };
    },
    async abort() {
      if (!temp) return;
      temp = null;
      await parent.removeEntry(tempName, { recursive: true }).catch(() => undefined);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Memória (testes)
// ---------------------------------------------------------------------------------------------

export interface MemoryTarget {
  /** Projetos gravados: id → caminho → bytes. */
  projects: Map<string, Map<string, Uint8Array>>;
}

/** Escritor em memória com a mesma semântica (pasta temporária; troca no fim; reimportação mantém o resto). */
export function memoryWriter(target: MemoryTarget, hooks: { failOn?: (step: string) => boolean } = {}): ImportWriter {
  let temp: Map<string, Uint8Array> | null = null;
  let id = '';
  let mode: ImportMode = 'new';
  let bytes = 0;
  const step = (name: string): void => {
    if (hooks.failOn?.(name)) throw new Error(`falha injetada: ${name}`);
  };
  const enc = new TextEncoder();
  return {
    kind: 'memory',
    async begin(projectId, m) {
      step('begin');
      if (m === 'new' && target.projects.has(projectId))
        throw new ImportRefusedError({ code: 'exists', message: `Já existe um projeto "${projectId}".` });
      if (m === 'reimport' && !target.projects.has(projectId))
        throw new ImportRefusedError({ code: 'missing', message: `O projeto "${projectId}" não existe.` });
      id = projectId;
      mode = m;
      temp = new Map();
      const have = new Map<string, number>();
      for (const [p, b] of target.projects.get(projectId) ?? []) {
        const a = ASSET_PATH_RE.exec(p);
        if (a) have.set(p.slice('assets/'.length), b.length);
      }
      return { have };
    },
    async putAsset(assetId, ext, data) {
      step(`asset:${assetId}`);
      if (!temp) throw new Error('importação não começou');
      temp.set(`assets/${assetId}.${ext}`, data.slice());
      bytes += data.length;
    },
    async putText(path, text) {
      step(`file:${path}`);
      if (!temp) throw new Error('importação não começou');
      if (!isImportPath(path, mode)) throw new Error(`não grava ${path}`);
      const b = typeof text === 'string' ? enc.encode(text) : text.slice();
      temp.set(path, b);
      bytes += b.length;
    },
    async finish() {
      step('finish');
      if (!temp) throw new Error('importação não começou');
      const files = temp.size;
      let kept = 0;
      if (mode === 'reimport') {
        for (const [p, b] of target.projects.get(id) ?? []) {
          if (p === 'project.json' || p.startsWith('chapters/') || p.startsWith('import/') || temp.has(p)) continue;
          temp.set(p, b);
          kept++;
        }
      }
      target.projects.set(id, temp);
      temp = null;
      return { id, mode, files, bytes, kept, ms: 0 };
    },
    async abort() {
      temp = null;
    },
  };
}
