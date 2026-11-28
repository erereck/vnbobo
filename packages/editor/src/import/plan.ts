/**
 * O que importar (F7, I2 — PLANO_F7 I2): da escolha da pessoa (UMA pasta do jogo — preferida para jogos com vários
 * arquivos: uma permissão só — ou um ou mais arquivos, um por capítulo, na ordem escolhida) ao `start` do Worker; e,
 * na REIMPORTAÇÃO, o casamento dos arquivos achados com as fontes da importação anterior (`project.import.sources`:
 * nome + tamanho). PURO (sem DOM): os testes usam objetos falsos.
 *
 * Padrões: capítulos `cap1`, `cap2`… com o título "Capítulo N" (editáveis na janela); o título do jogo vem do nome da
 * pasta (ou do arquivo, sem a extensão); o nome da pasta do projeto é o título em slug, livre entre os que existem.
 *
 * Dono: I2 (F7).
 */
import { slugify, uniqueSlug, type ImportSource, type MacroRuleProfile, type PatchFile } from '@vnbobo/format';
import {
  PRESENTATION_RE,
  describeGameFolder,
  subTree,
  type FileLike,
  type FileTree,
  type WorkerDataDir,
  type WorkerStart,
} from './importer.ts';
import { PROJECT_ID_RE } from './protocol.ts';

/** Um capítulo a importar (uma apresentação). */
export interface ChapterChoice {
  /** Caminho na pasta escolhida (ou o nome do arquivo solto). */
  path: string;
  /** Nome do arquivo, sem caminho (vai para `project.import.sources[].file`). */
  name: string;
  size: number;
  file: FileLike;
  /** ID do capítulo (slug) e título. */
  chapter: string;
  title: string;
  include: boolean;
}

/** De onde vieram os arquivos. */
export type DraftOrigin =
  | {
      kind: 'folder';
      /** Nome da pasta do jogo. */
      name: string;
      tree: FileTree;
      /** O handle (só leitura) quando veio de `showDirectoryPicker`/arrastar — guardado para Reimportar. */
      handle?: unknown;
    }
  | {
      kind: 'files';
      /** Handles dos arquivos (só leitura) quando vieram de `showOpenFilePicker`/arrastar. */
      handles?: readonly unknown[];
    };

export interface ImportDraft {
  title: string;
  /** Nome da pasta do projeto (slug). */
  id: string;
  chapters: ChapterChoice[];
  /** Pasta `Data/` do jogo dentro da pasta escolhida (relativa), se houver. */
  dataDir: string | null;
  origin: DraftOrigin;
}

/** "Meu Jogo [Parte 1].pptm" → "Meu Jogo [Parte 1]". */
export function titleFromName(name: string): string {
  const base = name
    .replace(/\.[^.]+$/, '')
    .replace(/[_\s]+/g, ' ')
    .trim();
  return base || 'Jogo importado';
}

/** Nome de pasta livre (slug) a partir do título. */
export function projectIdFor(title: string, taken: Iterable<string> = []): string {
  const slug = slugify(title);
  const base = slug === 'x' && !/x/i.test(title) ? 'jogo' : slug;
  return uniqueSlug(base, new Set([...taken].map((t) => t.toLowerCase())));
}

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function chaptersOf(entries: readonly { path: string; file: FileLike }[]): ChapterChoice[] {
  return entries.map((e, i) => ({
    path: e.path,
    name: fileName(e.path),
    size: e.file.size,
    file: e.file,
    chapter: `cap${i + 1}`,
    title: `Capítulo ${i + 1}`,
    include: true,
  }));
}

/** Rascunho a partir de UMA pasta do jogo (as apresentações dela, menos as de dentro de `Data/`, e a `Data/`). */
export function draftFromFolder(
  name: string,
  tree: FileTree,
  takenIds: Iterable<string> = [],
  handle?: unknown,
): ImportDraft {
  const found = describeGameFolder(tree);
  const title = titleFromName(name);
  return {
    title,
    id: projectIdFor(title, takenIds),
    chapters: chaptersOf(found.presentations.map((path) => ({ path, file: tree.get(path) as FileLike }))),
    dataDir: found.dataDir ?? null,
    origin: { kind: 'folder', name, tree, ...(handle !== undefined ? { handle } : {}) },
  };
}

/** Rascunho a partir de arquivos soltos (um por capítulo, na ordem dada). */
export function draftFromFiles(
  files: readonly FileLike[],
  takenIds: Iterable<string> = [],
  handles?: readonly unknown[],
): ImportDraft {
  const pres = files.filter((f) => PRESENTATION_RE.test(f.name));
  const title = titleFromName(pres[0]?.name ?? 'Jogo importado');
  return {
    title,
    id: projectIdFor(title, takenIds),
    chapters: chaptersOf(pres.map((f) => ({ path: f.name, file: f }))),
    dataDir: null,
    origin: { kind: 'files', ...(handles?.length ? { handles } : {}) },
  };
}

/** Problemas que impedem importar (pt-BR; vazio = pode). */
export function draftProblems(d: Pick<ImportDraft, 'title' | 'id' | 'chapters'>): string[] {
  const out: string[] = [];
  if (!d.title.trim()) out.push('Dê um nome ao jogo.');
  if (!PROJECT_ID_RE.test(d.id) || d.id.length > 64)
    out.push('O nome da pasta do projeto só pode ter letras minúsculas, números, - e _.');
  const used = d.chapters.filter((c) => c.include);
  if (!used.length) out.push('Escolha pelo menos uma apresentação do PowerPoint (.pptm, .pptx ou .ppsm).');
  const seen = new Set<string>();
  for (const c of used) {
    if (!PROJECT_ID_RE.test(c.chapter))
      out.push(`O código do capítulo "${c.title}" só pode ter letras minúsculas e números.`);
    else if (seen.has(c.chapter)) out.push(`Dois capítulos com o mesmo código "${c.chapter}".`);
    seen.add(c.chapter);
    if (!c.title.trim()) out.push(`Dê um título ao capítulo ${c.chapter}.`);
  }
  return out;
}

/** Move um capítulo uma posição (↑ = -1, ↓ = +1) — os códigos `capN` seguem a ordem nova se ainda são os padrão. */
export function moveChapter(chapters: readonly ChapterChoice[], index: number, delta: -1 | 1): ChapterChoice[] {
  const j = index + delta;
  if (j < 0 || j >= chapters.length) return [...chapters];
  const out = [...chapters];
  [out[index], out[j]] = [out[j] as ChapterChoice, out[index] as ChapterChoice];
  return renumberDefaults(out);
}

const DEFAULT_ID = /^cap\d+$/;
const DEFAULT_TITLE = /^Capítulo \d+$/;

/** Capítulos com código/título PADRÃO acompanham a posição (os editados pela pessoa ficam). */
export function renumberDefaults(chapters: readonly ChapterChoice[]): ChapterChoice[] {
  let n = 0;
  return chapters.map((c) => {
    if (!c.include) return c;
    n++;
    return {
      ...c,
      ...(DEFAULT_ID.test(c.chapter) ? { chapter: `cap${n}` } : {}),
      ...(DEFAULT_TITLE.test(c.title) ? { title: `Capítulo ${n}` } : {}),
    };
  });
}

/** A pasta de dados para o Worker (os arquivos já listados da pasta do jogo). */
export function dataDirOf(d: Pick<ImportDraft, 'dataDir' | 'origin'>): WorkerDataDir | undefined {
  if (!d.dataDir || d.origin.kind !== 'folder') return undefined;
  const tree = subTree(d.origin.tree, d.dataDir);
  return { name: d.dataDir, files: [...tree].map(([path, file]) => ({ path, file })) };
}

/** Nomes (sem caminho) dos arquivos da `Data/` do jogo escolhido — a guarda da pasta do computador (`writer.ts`). */
export function gameDataNames(d: Pick<ImportDraft, 'dataDir' | 'origin'>): string[] {
  if (!d.dataDir || d.origin.kind !== 'folder') return [];
  return [...subTree(d.origin.tree, d.dataDir).keys()].map(fileName);
}

/** O `start` do Worker (sem o `type`). */
export function workerStart(
  d: ImportDraft,
  profile: MacroRuleProfile,
  patches?: readonly PatchFile[],
): Omit<WorkerStart, 'type'> {
  const data = dataDirOf(d);
  return {
    options: {
      projectId: d.id,
      title: d.title.trim(),
      profile,
      ...(patches?.length ? { patches: [...patches] } : {}),
    },
    sources: d.chapters
      .filter((c) => c.include)
      .map((c) => ({ chapter: c.chapter, title: c.title.trim(), name: c.name, file: c.file })),
    ...(data ? { data } : {}),
    files: true,
  };
}

// ---------------------------------------------------------------------------------------------
// Reimportação: os arquivos de antes, pelo nome e pelo tamanho
// ---------------------------------------------------------------------------------------------

export interface ReimportMatch {
  /** Fonte casada (na ordem de `sources`). */
  matched: { chapter: string; name: string; path: string; file: FileLike; sizeChanged: boolean }[];
  /** Fontes sem arquivo com o mesmo nome. */
  missing: string[];
}

/**
 * Casa os arquivos achados (pasta do jogo ou arquivos soltos) com as fontes da importação anterior: pelo NOME (sem
 * diferenciar maiúsculas, fora de `Data/`), conferindo o TAMANHO (mudou = o original foi alterado depois da importação:
 * a janela pergunta). Os IndexedDB são POR ORIGEM: noutra porta do lançador os handles somem e a pessoa escolhe de
 * novo — este casamento é a conferência (PLANO_F7 I2 (h)).
 */
export function matchReimport(
  sources: readonly ImportSource[],
  available: readonly { path: string; file: FileLike }[],
): ReimportMatch {
  const byName = new Map<string, { path: string; file: FileLike }>();
  for (const a of available) {
    if (/^data\//i.test(a.path)) continue;
    const key = fileName(a.path).toLowerCase();
    if (!byName.has(key)) byName.set(key, a);
  }
  const matched: ReimportMatch['matched'] = [];
  const missing: string[] = [];
  for (const s of sources) {
    const hit = byName.get(s.file.toLowerCase());
    if (!hit) missing.push(s.file);
    else
      matched.push({
        chapter: s.chapter,
        name: s.file,
        path: hit.path,
        file: hit.file,
        sizeChanged: hit.file.size !== s.bytes,
      });
  }
  return { matched, missing };
}

/** O rascunho da REIMPORTAÇÃO (mesmo ID, título e capítulos; a pasta de dados da pasta do jogo, se houver). */
export function reimportDraft(
  info: { id: string; title?: string; chapters?: readonly { id: string; title: string }[] },
  match: ReimportMatch,
  origin: DraftOrigin,
  dataDir: string | null,
): ImportDraft {
  const titles = new Map((info.chapters ?? []).map((c) => [c.id, c.title]));
  return {
    title: info.title ?? info.id,
    id: info.id,
    chapters: match.matched.map((m) => ({
      path: m.path,
      name: m.name,
      size: m.file.size,
      file: m.file,
      chapter: m.chapter,
      title: titles.get(m.chapter) ?? m.chapter,
      include: true,
    })),
    dataDir,
    origin,
  };
}

/**
 * O rascunho da reimportação depois de reler o projeto (gravou na pergunta "Salvar alterações?"): o título do jogo e
 * os dos capítulos de agora; os arquivos casados ficam.
 */
export function refreshReimportDraft(
  draft: ImportDraft,
  info: { id: string; title?: string; chapters?: readonly { id: string; title: string }[] },
): ImportDraft {
  if (draft.id !== info.id) return draft;
  const titles = new Map((info.chapters ?? []).map((c) => [c.id, c.title]));
  return {
    ...draft,
    title: info.title ?? draft.title,
    chapters: draft.chapters.map((c) => ({ ...c, title: titles.get(c.chapter) ?? c.title })),
  };
}

/** Os arquivos de uma pasta do jogo como lista (para `matchReimport`). */
export function treeEntries(tree: FileTree): { path: string; file: FileLike }[] {
  return [...tree].map(([path, file]) => ({ path, file }));
}
