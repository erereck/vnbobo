/**
 * Importação — entrada NODE (CLI, testes, editor no servidor). A orquestração mora no núcleo PURO
 * (`pipeline.ts`, F7/I1), o MESMO que roda no Web Worker do navegador; aqui fica só o que é do Node:
 *
 *   - fontes = arquivos abertos SÓ PARA LEITURA (`fileByteSource`, modo `'r'`), na vez de cada capítulo;
 *   - pasta `Data` = `nodeDataDir` (leitura síncrona sob demanda, como o `localDataFiles` de sempre);
 *   - SHA-256 = `node:crypto` (`NODE_DIGEST`, os mesmos `AssetId`);
 *   - gravação: a mídia vai em FLUXO para uma pasta de ESTÁGIO (temporária, fora do projeto) enquanto converte e só
 *     depois da validação entra em `outDir/assets/` (`writeProject`) — o importador NUNCA grava projeto inválido e o
 *     registro não guarda mais os ~600 MB do SUB até o fim;
 *   - guarda dos originais (`assertOutDirSafe`).
 *
 * O resultado (projeto, seções, relatório, tabelas, VBA, assets gravados) é byte a byte o de antes da F7
 * (conferido com os 3 jogos — `CONTRACT.md`, seção I1).
 *
 * Dono: agente IMPORTER-CORE; F7: I1.
 */
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { AssetId } from '@vnbobo/format';
import type { DataFiles } from './actions/actions.ts';
import type {
  AssetRegistry,
  AssetSink,
  DataDirSource,
  ImportContext,
  ImportContextOptions,
  ImportOptions,
} from './context.ts';
import { createAssetRegistry } from './media/media.ts';
import type { DigestProvider } from './media/sha256.ts';
import { baseName, openPackageFromSource, type OoxmlPackage } from './pkg/package.ts';
import { fileByteSource } from './pkg/zip.ts';
import {
  createImportContextWith,
  importProjectCore,
  projectFiles,
  type ImportHooks,
  type ImportResult,
} from './pipeline.ts';

export {
  IMPORTER_VERSION,
  ImportCancelledError,
  ImportValidationError,
  convertSlide,
  createFileContext,
  createSlideContext,
  dropUnreachableDrafts,
  importProjectCore,
  projectFiles,
  pruneAssets,
  pruneDanglingTimeline,
  type CoreImportOptions,
  type CoreImportSource,
  type ImportHooks,
  type ImportProgress,
  type ImportResult,
  type ImportRunStats,
  type ProjectTextFile,
} from './pipeline.ts';

/** SHA-256 do Node (síncrono e nativo): os mesmos `AssetId` do `crypto.subtle` e da reserva pura. */
export const NODE_DIGEST: DigestProvider = {
  sync: (bytes) => createHash('sha256').update(bytes).digest('hex'),
  kind: 'node',
};

/** Abre um pacote em modo SOMENTE LEITURA. */
export async function openPackage(path: string): Promise<OoxmlPackage> {
  return openPackageFromSource(await fileByteSource(path), baseName(path));
}

/**
 * Contexto de importação (avisos, assets, fontes, macros, passos agendados) com o registro do Node: `node:crypto`
 * e os bytes guardados quando `write !== false` (o caminho de sempre dos testes que convertem slide a slide).
 */
export function createImportContext(options: ImportContextOptions, assets?: AssetRegistry): ImportContext {
  return createImportContextWith(
    options,
    (warnings) => assets ?? createAssetRegistry(warnings, { keepBytes: options.write !== false, digest: NODE_DIGEST }),
  );
}

// ---------------------------------------------------------------------------
// Pasta `Data` (SUB TESTE): leitura SOMENTE, para os passos de lógica (T05)
// ---------------------------------------------------------------------------

function listDir(root: string): string[] {
  try {
    return readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((d) => d.isFile())
      .map((d) => relative(root, join(d.parentPath, d.name)).replace(/\\/g, '/'))
      .sort();
  } catch {
    return [];
  }
}

/** Caminho dentro de `root` (ou `undefined` se sair dela). */
function insideRoot(root: string, path: string): string | undefined {
  const p = resolve(root, path);
  const rel = relative(root, p);
  return rel.startsWith('..') || isAbsolute(rel) ? undefined : p;
}

/** `DataFiles` sobre uma pasta local (somente leitura; caminhos relativos com `/`). */
export function localDataFiles(dir: string): DataFiles {
  const root = resolve(dir);
  let list: string[] | undefined;
  return {
    list() {
      return (list ??= listDir(root));
    },
    read(path) {
      const p = insideRoot(root, path);
      if (!p) return undefined;
      try {
        return new Uint8Array(readFileSync(p));
      } catch {
        return undefined;
      }
    },
  };
}

/**
 * A pasta `Data` como `DataDirSource` do núcleo (somente leitura): a mesma listagem e leitura do `localDataFiles`,
 * com `readSync` (o passo de lógica lê sob demanda) e `read` (releitura para o sink).
 */
export function nodeDataDir(dir: string): DataDirSource {
  const root = resolve(dir);
  const files = localDataFiles(root);
  return {
    name: basename(root),
    list: async () => files.list(),
    readSync: (path) => files.read(path),
    async read(path) {
      const p = insideRoot(root, path);
      if (!p) return undefined;
      try {
        return new Uint8Array(await readFile(p));
      } catch {
        return undefined;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------

/**
 * Caminho canônico: `realpath` do ancestral EXISTENTE mais próximo + o resto (o `outDir` pode não
 * existir ainda). Desfaz links simbólicos/junções que apontem para a pasta do jogo.
 */
function canonicalPath(p: string): string {
  const tail: string[] = [];
  let cur = resolve(p);
  for (;;) {
    try {
      return join(realpathSync.native(cur), ...tail);
    } catch {
      const parent = dirname(cur);
      if (parent === cur) return resolve(p);
      tail.unshift(basename(cur));
      cur = parent;
    }
  }
}

/**
 * `path` é `dir` ou está DENTRO dele (caminhos canônicos). `path.relative` resolve `..`/`.` e, no
 * Windows, compara sem diferenciar maiúsculas; outra unidade dá caminho absoluto (= fora).
 */
function isWithin(path: string, dir: string): boolean {
  const rel = relative(canonicalPath(dir), canonicalPath(path));
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !/^\.\.[\\/]/.test(rel));
}

/**
 * Originais são SOMENTE LEITURA (CLAUDE.md #1, DIRECAO #28): nada é gravado na pasta dos jogos.
 * Recusa `outDir` igual ou DENTRO da pasta de qualquer original (inclusive subpastas), que
 * CONTENHA um original, ou igual/dentro/contendo `dataDir` (pasta `Data`). A gravação ainda
 * limpa `chapters/` e `import/` do `outDir` — por isso a checagem vem antes de tudo.
 */
export function assertOutDirSafe(options: Pick<ImportOptions, 'outDir' | 'sources' | 'dataDir'>): void {
  if (!options.outDir) throw new Error('ImportOptions.outDir vazio');
  const out = resolve(options.outDir);
  const refuse = (why: string): never => {
    throw new Error(`outDir ${options.outDir} ${why} — recusado (originais são somente leitura)`);
  };
  for (const s of options.sources) {
    if (isWithin(s.file, out)) refuse(`contém o original ${s.file}`);
    if (isWithin(out, dirname(resolve(s.file)))) refuse(`está na pasta do original ${s.file}`);
  }
  if (options.dataDir) {
    if (isWithin(out, options.dataDir)) refuse(`está na pasta de dados do jogo (${options.dataDir})`);
    if (isWithin(options.dataDir, out)) refuse(`contém a pasta de dados do jogo (${options.dataDir})`);
  }
}

/**
 * Assets entregues em FLUXO a uma pasta de ESTÁGIO (temporária, fora do projeto e dos originais) e colocados no
 * projeto só depois da validação (`writeProject`). Um asset que já existe em `outDir/assets/` com o mesmo tamanho
 * (reimportação) não é copiado de novo — como antes.
 */
export interface StagedAssets {
  /** Coloca o asset em `target` (mover do estágio); `false` = o sink nunca recebeu este asset. */
  place(id: AssetId, target: string): Promise<boolean>;
}

interface StagingSink extends AssetSink, StagedAssets {
  readonly dir: string;
  dispose(): Promise<void>;
}

/** Sink de estágio do Node: grava cada asset novo num arquivo temporário (síncrono para o importador). */
async function createStagingSink(outDir: string): Promise<StagingSink> {
  const dir = await mkdtemp(join(tmpdir(), 'vnbobo-import-'));
  const assetsDir = resolve(outDir, 'assets');
  const staged = new Map<string, { file: string; size: number } | 'present'>();
  return {
    dir,
    async put(id, ext, bytes) {
      // reimportação: o asset (nomeado pelo hash) já está no projeto com o mesmo tamanho → nada a gravar
      const existing = await stat(join(assetsDir, `${id}.${ext}`)).catch(() => null);
      if (existing?.isFile() && existing.size === bytes.length) {
        staged.set(id, 'present');
        return;
      }
      const file = join(dir, `${id}.${ext}`);
      await writeFile(file, bytes);
      staged.set(id, { file, size: bytes.length });
    },
    async place(id, target) {
      const s = staged.get(id);
      if (!s) return false;
      if (s === 'present') return true;
      const existing = await stat(target).catch(() => null);
      if (existing?.isFile() && existing.size === s.size) return true;
      await mkdir(dirname(target), { recursive: true });
      try {
        await rename(s.file, target);
      } catch {
        // outra unidade (EXDEV) ou destino ocupado: copia e apaga o do estágio
        await copyFile(s.file, target);
        await unlink(s.file).catch(() => undefined);
      }
      staged.set(id, 'present');
      return true;
    },
    dispose: () => rm(dir, { recursive: true, force: true }),
  };
}

/** Os dois sinks (o do chamador primeiro), na ordem. */
function teeSinks(first: AssetSink | undefined, second: AssetSink | undefined): AssetSink | undefined {
  if (!first || !second) return first ?? second;
  return {
    async put(id, ext, bytes) {
      // o do chamador recebe uma CÓPIA (ele pode transferir/guardar; o estágio grava os mesmos bytes)
      await first.put(id, ext, bytes.slice());
      await second.put(id, ext, bytes);
    },
  };
}

/**
 * Importa os arquivos de origem e monta o projeto `novelo/1` (valida sempre; grava se
 * `write !== false`). Capítulos ausentes de `options.only` (quando informado) não são
 * importados; com `only`, referências a slides/objetos não importados e a capítulos das fontes
 * deixados de fora são AVISOS no relatório (`project.integrity`), não erros.
 */
export async function importProject(options: ImportOptions, hooks: ImportHooks = {}): Promise<ImportResult> {
  const log = options.log ?? ((): void => {});
  const write = options.write !== false;
  if (write) assertOutDirSafe(options);
  const staging = write ? await createStagingSink(options.outDir) : undefined;
  try {
    const { sources, outDir, dataDir, sink, ...settings } = options;
    void outDir;
    const combined = teeSinks(sink, staging);
    const result = await importProjectCore(
      {
        ...settings,
        sources: sources.map((s) => ({
          chapter: s.chapter,
          ...(s.title !== undefined ? { title: s.title } : {}),
          name: baseName(s.file),
          file: s.file,
          bytes: () => fileByteSource(s.file),
        })),
        ...(dataDir ? { dataDir: nodeDataDir(dataDir) } : {}),
        ...(combined ? { sink: combined } : {}),
        digest: NODE_DIGEST,
      },
      hooks,
    );
    if (staging) {
      await writeProject(options.outDir, result, staging);
      log(`projeto gravado em ${options.outDir}`);
    }
    return result;
  } finally {
    await staging?.dispose();
  }
}

async function writeEnsuringDir(path: string, content: string | Uint8Array): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

/**
 * Grava a pasta do projeto (project.json, seções, assets, data, import/). Limpa só o que é
 * GERADO (`chapters/`, `import/`); `patches/` e `scripts/` (autorais) nunca são tocados.
 * Assets são nomeados pelo hash: se já existem com o mesmo tamanho, não são regravados.
 * `assets` = os bytes (mapa por `AssetId`) ou o estágio do fluxo (`StagedAssets`).
 */
export async function writeProject(
  outDir: string,
  result: ImportResult,
  assets: ReadonlyMap<string, Uint8Array> | StagedAssets,
): Promise<void> {
  const root = resolve(outDir);
  const inside = (rel: string): string => {
    const p = resolve(root, rel);
    const r = relative(root, p);
    if (r.startsWith('..') || isAbsolute(r)) throw new Error(`caminho fora da pasta do projeto: ${rel}`);
    return p;
  };
  await mkdir(root, { recursive: true });
  await rm(inside('chapters'), { recursive: true, force: true });
  await rm(inside('import'), { recursive: true, force: true });

  const files = projectFiles(result);
  // ordem de sempre: project.json e seções, assets, tabelas, relatório, VBA
  const head = 1 + result.sections.length;
  for (const f of files.slice(0, head)) await writeEnsuringDir(inside(f.path), f.text);
  for (const [id, entry] of Object.entries(result.project.assets)) {
    const target = inside(entry.file);
    if ('place' in assets) {
      if (!(await assets.place(id, target))) throw new Error(`bytes do asset ${id} não fornecidos para a gravação`);
      continue;
    }
    const data = assets.get(id);
    if (!data) throw new Error(`bytes do asset ${id} não fornecidos para a gravação`);
    const existing = await stat(target).catch(() => null);
    if (existing?.isFile() && existing.size === data.length) continue;
    await writeEnsuringDir(target, data);
  }
  for (const f of files.slice(head)) await writeEnsuringDir(inside(f.path), f.text);
}
