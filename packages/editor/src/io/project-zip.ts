/**
 * W20 — EXPORTAR / IMPORTAR PROJETO (.zip), nos DOIS modos (docs/W20_EDITOR_WEB.md §2c). PURO sobre o `ProjectFs` e o
 * `fflate` (sem DOM): a interface (Arquivo › Exportar, Arquivo › Abrir › Importar projeto) baixa/escolhe o arquivo.
 *
 * - Exportar: todos os arquivos da pasta do projeto (sem `.tmp`, sem o manifesto de gravação, sem ocultos) num zip
 *   com UMA pasta na raiz (`<id>/project.json`, …) — descompactado dentro da pasta de projetos do VNbobo para Windows
 *   (`Documentos\VNbobo`), o projeto aparece nos Projetos locais. Determinístico (ordem dos caminhos, data fixa);
 *   imagens/sons/vídeos/fontes guardados sem recompressão (`level 0`), o resto (JSON, scripts) com deflate.
 * - Importar: `project.json` na raiz do zip ou dentro de UMA pasta; caminhos conferidos (`assertSafePath`: sem `..`,
 *   sem absoluto); limites contra zip-bomba (tamanho total, número de arquivos, razão de compressão absurda);
 *   `validateProject` + cada seção listada validada ANTES de gravar; a gravação é o commit em duas fases numa pasta
 *   NOVA (`writeImportedProject`). Os bytes ficam como estão (ida e volta portátil ⇄ site sem perda).
 */
import { unzipSync, zipSync, type UnzipFileInfo, type Zippable } from 'fflate';
import {
  ENGINE_ACCEPT,
  newUlid,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
} from '@vnbobo/format';
import { commitFiles, SAVE_MANIFEST, TMP_SUFFIX } from './commit.ts';
import { assertSafePath, textBytes, type ProjectFs } from './fs.ts';
import { EDITOR_META_FILE, type EditorMeta } from './migration.ts';
import { sourceList, type ProjectSource } from './source.ts';

/** Limites da importação (contra zip-bomba e zip errado). */
export const ZIP_LIMITS = {
  /** Soma dos tamanhos descompactados. */
  maxBytes: 2 * 1024 * 1024 * 1024,
  maxFiles: 20_000,
  /** Descompactado ÷ compactado acima disto (num arquivo com mais de `ratioMinBytes`) = recusa. */
  maxRatio: 1000,
  ratioMinBytes: 1024 * 1024,
} as const;

/** Extensões já comprimidas (guardadas sem recompressão no zip). */
const STORED_EXT = /\.(?:png|jpe?g|gif|webp|avif|bmp|mp3|ogg|oga|opus|m4a|aac|mp4|m4v|webm|mov|woff2?|zip|gz)$/i;
/** Data fixa das entradas (zip determinístico: o mesmo projeto = os mesmos bytes). */
const ZIP_DATE = new Date(Date.UTC(2026, 0, 1, 12, 0, 0));

export class ProjectZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectZipError';
  }
}

/** Fica de fora do zip exportado: temporários do commit, o manifesto de gravação, arquivos ocultos. */
export function exportable(path: string): boolean {
  const name = path.split('/').at(-1) ?? '';
  return !path.endsWith(TMP_SUFFIX) && path !== SAVE_MANIFEST && !name.startsWith('.') && !path.startsWith('.');
}

/** Os arquivos do projeto de uma fonte (caminho → bytes), na ordem dos caminhos. */
export async function readProjectFiles(
  source: Pick<ProjectSource, 'fs' | 'listFiles'>,
): Promise<Map<string, Uint8Array>> {
  const list = await sourceList(source as ProjectSource, '');
  if (!list) throw new ProjectZipError('Esta fonte não lista os arquivos do projeto.');
  const fs = source.fs;
  if (!fs) throw new ProjectZipError('Este projeto está aberto só para leitura: não dá para ler os arquivos dele.');
  const out = new Map<string, Uint8Array>();
  for (const path of [...list].sort()) {
    if (!exportable(path)) continue;
    const data = await fs.read(path);
    if (data) out.set(path, data);
  }
  if (!out.has('project.json')) throw new ProjectZipError('A pasta não tem project.json.');
  return out;
}

/** Monta o zip (uma pasta `<id>/` na raiz). */
export function buildProjectZip(id: string, files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const entries: Zippable = {};
  for (const path of [...files.keys()].sort()) {
    const data = files.get(path) as Uint8Array;
    entries[`${id}/${path}`] = [data, { level: STORED_EXT.test(path) ? 0 : 6, mtime: ZIP_DATE }];
  }
  return zipSync(entries, { mtime: ZIP_DATE });
}

/** Nome do arquivo baixado (`<id>.zip`). */
export const projectZipName = (id: string): string => `${id}.zip`;

/** Exporta o projeto de uma fonte: o zip + quantos arquivos e bytes (sem compressão) foram. */
export async function exportProjectZip(
  source: Pick<ProjectSource, 'fs' | 'listFiles'>,
  id: string,
): Promise<{ zip: Uint8Array; name: string; files: number; bytes: number }> {
  const files = await readProjectFiles(source);
  let bytes = 0;
  for (const d of files.values()) bytes += d.byteLength;
  return { zip: buildProjectZip(id, files), name: projectZipName(id), files: files.size, bytes };
}

/** O projeto lido de um zip, conferido (ainda não gravado). */
export interface ImportedProjectZip {
  /** Caminho relativo à pasta do projeto → bytes. */
  readonly files: Map<string, Uint8Array>;
  readonly project: Project;
  /** O `uid` do `editor.json` (`null` = sem o arquivo). */
  readonly uid: string | null;
  /** A pasta de dentro do zip (`null` = `project.json` na raiz). */
  readonly folder: string | null;
  /** Bytes descompactados. */
  readonly bytes: number;
  /** Arquivos de assets (imagem, som…) que o `project.json` cita e o zip não traz (R1-05). */
  readonly missingAssets: string[];
}

const dec = new TextDecoder();
const ignoredEntry = (name: string): boolean =>
  name.endsWith('/') || name.startsWith('__MACOSX/') || /(?:^|\/)(?:\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(name);

/** Lê e confere um zip de projeto (lança `ProjectZipError` com o motivo em pt-BR). */
export function readProjectZip(
  data: Uint8Array,
  limits: Record<keyof typeof ZIP_LIMITS, number> = ZIP_LIMITS,
): ImportedProjectZip {
  let count = 0;
  let total = 0;
  let raw: Record<string, Uint8Array>;
  try {
    raw = unzipSync(data, {
      filter: (f: UnzipFileInfo) => {
        if (ignoredEntry(f.name)) return false;
        count++;
        total += f.originalSize;
        if (count > limits.maxFiles)
          throw new ProjectZipError(`O zip tem arquivos demais (mais de ${limits.maxFiles.toLocaleString('pt-BR')}).`);
        if (total > limits.maxBytes)
          throw new ProjectZipError('O zip descompactado passa de 2 GB: grande demais para um projeto.');
        if (f.originalSize > limits.ratioMinBytes && f.originalSize / Math.max(1, f.size) > limits.maxRatio)
          throw new ProjectZipError(`O arquivo "${f.name}" do zip tem uma compressão suspeita (zip-bomba?): recusado.`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ProjectZipError) throw e;
    throw new ProjectZipError(`Este arquivo não é um .zip válido (${(e as Error).message}).`);
  }
  const names = Object.keys(raw);
  if (!names.length) throw new ProjectZipError('O zip está vazio.');
  // a pasta: `project.json` na raiz, ou numa pasta só (o zip exportado: `<id>/project.json`)
  let folder: string | null = null;
  if (!names.includes('project.json')) {
    const tops = new Set(names.map((n) => (n.includes('/') ? n.split('/')[0] : '')));
    const top = tops.size === 1 ? [...tops][0] : undefined;
    if (!top || !names.includes(`${top}/project.json`))
      throw new ProjectZipError('O zip não tem um projeto do VNbobo (project.json na raiz ou dentro de uma pasta só).');
    folder = top;
  }
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  for (const name of names.sort()) {
    const rel = folder ? name.slice(folder.length + 1) : name;
    try {
      if (rel.includes('\\') || /^[A-Za-z]:/.test(rel)) throw new Error('caminho do Windows');
      assertSafePath(rel);
    } catch {
      throw new ProjectZipError(`Caminho perigoso no zip: "${name}" — nada foi importado.`);
    }
    if (!exportable(rel)) continue;
    const d = raw[name] as Uint8Array;
    files.set(rel, d);
    bytes += d.byteLength;
  }
  // o projeto e as seções ANTES de gravar
  const json = (path: string): unknown => {
    const d = files.get(path);
    if (!d) throw new ProjectZipError(`Falta ${path} no zip.`);
    try {
      return JSON.parse(dec.decode(d)) as unknown;
    } catch {
      throw new ProjectZipError(`${path} do zip não é um JSON válido.`);
    }
  };
  const pv = validateProject(json('project.json'), ENGINE_ACCEPT);
  if (!pv.ok)
    throw new ProjectZipError(
      `O project.json do zip não é válido: ${pv.errors
        .slice(0, 3)
        .map((e) => `${e.path}: ${e.message}`)
        .join('; ')}`,
    );
  const project = pv.value;
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const sv = validateSectionFile(json(sec.file), ENGINE_ACCEPT);
      if (!sv.ok)
        throw new ProjectZipError(
          `A seção ${sec.file} do zip não é válida: ${sv.errors
            .slice(0, 2)
            .map((e) => `${e.path}: ${e.message}`)
            .join('; ')}`,
        );
    }
  let uid: string | null = null;
  if (files.has(EDITOR_META_FILE)) {
    const m = json(EDITOR_META_FILE) as { uid?: unknown };
    uid = typeof m?.uid === 'string' ? m.uid : null;
  }
  const missingAssets = Object.values(project.assets ?? {})
    .map((a) => a.file)
    .filter((f) => !files.has(f))
    .sort();
  return { files, project, uid, folder, bytes, missingAssets };
}

/**
 * O zip como CÓPIA (outro projeto deste navegador já tem o mesmo `uid`): `editor.json` com `uid` novo e `owned`, como
 * o Salvar como — a trava entre abas e o diário não se misturam com os do original.
 */
export function asCopy(z: ImportedProjectZip, makeUid: () => string = () => newUlid()): ImportedProjectZip {
  const files = new Map(z.files);
  const uid = makeUid();
  const meta: EditorMeta = { editedBy: 'novelo-editor', version: 1, uid, state: 'owned' };
  files.set(EDITOR_META_FILE, textBytes(serializeDocument(meta)));
  return { ...z, files, uid };
}

/**
 * A cópia ganha também o `id` da pasta nova e o título "… (cópia)" (R1-04): dois cartões iguais na lista e o mesmo
 * nome de arquivo ao publicar/exportar confundem.
 */
export function renameCopy(z: ImportedProjectZip, id: string): ImportedProjectZip {
  const files = new Map(z.files);
  const project: Project = { ...z.project, id, title: `${z.project.title} (cópia)` };
  const raw = JSON.parse(dec.decode(files.get('project.json'))) as Record<string, unknown>;
  files.set('project.json', textBytes(serializeDocument({ ...raw, id, title: project.title })));
  return { ...z, files, project };
}

/** Aviso de arquivos que o zip não trouxe (`null` = nada faltando). */
export function missingAssetsText(z: Pick<ImportedProjectZip, 'missingAssets'>): string | null {
  const n = z.missingAssets.length;
  if (n === 0) return null;
  return `O .zip não trouxe ${n === 1 ? '1 arquivo' : `${n} arquivos`} de imagem ou som que o projeto usa (${z.missingAssets[0]?.split('/').at(-1)}${n > 1 ? ' e outros' : ''}). O projeto abre, mas esses itens ficarão em branco até você pôr os arquivos de novo.`;
}

/** Grava o projeto importado numa pasta NOVA (commit em duas fases; `project.json` por último). */
export async function writeImportedProject(fs: ProjectFs, z: Pick<ImportedProjectZip, 'files'>): Promise<void> {
  const paths = [...z.files.keys()].sort((a, b) =>
    a === 'project.json' ? 1 : b === 'project.json' ? -1 : a < b ? -1 : 1,
  );
  await commitFiles(
    fs,
    paths.map((path) => ({ path, data: z.files.get(path) as Uint8Array })),
  );
}
