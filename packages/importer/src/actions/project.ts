/**
 * Passos de PROJETO da lógica (T05), chamados pelo orquestrador (`importProject`, T02)
 * depois dos passos agendados (`ctx.deferred`) e antes da limpeza de privacidade, dos
 * patches e da validação:
 *
 *   runLogicProjectPasses(draft, ctx, { files, data })
 *     1. applyProfileParams — variáveis e módulos do perfil, `pauseSlideByChapter`
 *        (→ `Chapter.pauseSlide`), `gameOverSlideByChapter` (→ `kind: 'system'`),
 *        `chapterKind`, `onEnd` (só preenche o que estiver ausente) e variáveis dos campos de
 *        texto ActiveX;
 *     2. zonas de música (`extractMusicZones` por arquivo + `applyMusicZones`), com as
 *        faixas lidas de `Data/Musicas` (registradas em `ctx.assets`);
 *     3. tabelas `.lab` → `project.tables` + valores iniciais (o conteúdo de `data/*.json`
 *        volta em `tables` para o `writeProject` gravar e para os patches de tabela);
 *     4. (G8) estrutura dos labirintos (`params.mazes` → `applyMazeStructure`, `maze.ts`): depois da
 *        música (as salas sorteadas sem `bgm` herdam a do mapa).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  forEachObject,
  type AssetId,
  type ChapterId,
  type JsonValue,
  type SlideId,
  type TableId,
  type VariableDef,
} from '@vnbobo/format';
import type { FileContext, ImportContext, ProjectDraft } from '../context.ts';
import type { VbaProject } from '../vba/vba.ts';
import { applyLabData, convertLabData, type DataFiles } from './data.ts';
import { applyMazeStructure, type MazeStats } from './maze.ts';
import { applyMusicZones, extractMusicZones, type MusicPassStats, type MusicZone } from './music.ts';
import { profileParams } from './params.ts';

function slideByIndex(draft: ProjectDraft, chapter: ChapterId, index: number): SlideId | undefined {
  for (const sec of draft.sections) {
    if (sec.chapter !== chapter) continue;
    const s = sec.slides.find((x) => x.origin?.index === index);
    if (s) return s.id;
  }
  return undefined;
}

/** Aplica os parâmetros do perfil ao rascunho (idempotente). */
export function applyProfileParams(draft: ProjectDraft, ctx: ImportContext): void {
  const profile = ctx.options.profile;
  const params = profileParams(profile);
  const project = draft.project;
  const chapters = new Set(project.chapters.map((c) => c.id));

  for (const v of profile.variables ?? []) {
    if (project.variables.some((x) => x.name === v.name)) continue;
    if (v.scope === 'chapter' && v.chapter !== undefined && !chapters.has(v.chapter)) continue;
    project.variables.push(structuredClone(v));
  }
  for (const m of params.modules) {
    const list = (project.modules ??= []);
    if (!list.some((x) => x.id === m.id)) list.push(structuredClone(m));
  }
  if (params.input) {
    const bindings = (project.input ??= { bindings: {} }).bindings;
    for (const [k, b] of Object.entries(params.input.bindings)) bindings[k] ??= structuredClone(b);
  }

  for (const ch of project.chapters) {
    const pauseN = params.pauseSlideByChapter[ch.id];
    if (pauseN !== undefined) {
      const sid = slideByIndex(draft, ch.id, pauseN);
      if (sid) ch.pauseSlide = sid;
      else
        ctx.warnings.add('action.deadLink', `pauseSlideByChapter: slide ${pauseN} não existe em ${ch.id}`, {
          chapter: ch.id,
        });
    }
    const goN = params.gameOverSlideByChapter[ch.id];
    if (goN !== undefined) {
      const sid = slideByIndex(draft, ch.id, goN);
      const slide = draft.sections.flatMap((s) => s.slides).find((s) => s.id === sid);
      if (slide) slide.kind = 'system';
      else
        ctx.warnings.add('action.deadLink', `gameOverSlideByChapter: slide ${goN} não existe em ${ch.id}`, {
          chapter: ch.id,
        });
    }
    const kind = params.chapterKind[ch.id];
    if (kind && ch.kind === undefined) ch.kind = kind;
    const onEnd = params.onEnd[ch.id] ?? params.onEnd['*'];
    if (onEnd && ch.onEnd === undefined) ch.onEnd = onEnd;
  }

  // Campos de texto ActiveX: a variável precisa existir (string, do capítulo).
  for (const sec of draft.sections)
    for (const s of sec.slides)
      forEachObject(s.objects, (o) => {
        if (o.kind !== 'control' || o.control.type !== 'textInput') return;
        const name = o.control.variable;
        if (project.variables.some((v) => v.name === name)) return;
        const def: VariableDef = {
          name,
          type: 'string',
          initial: '',
          scope: 'chapter',
          chapter: sec.chapter,
          origin: `${o.name}.Text`,
        };
        project.variables.push(def);
      });
}

/** Resolve faixas a partir de `Data/<dir>`: nome antes do primeiro ponto (alias do MCI). */
export function musicTrackResolver(
  ctx: ImportContext,
  files: DataFiles,
  dir: string,
): (name: string) => AssetId | undefined {
  const prefix = `${dir.replace(/\\/g, '/').replace(/\/$/, '')}/`.toLowerCase();
  const byAlias = new Map<string, string>();
  for (const f of files.list()) {
    const n = f.replace(/\\/g, '/');
    if (!n.toLowerCase().startsWith(prefix)) continue;
    const base = n.slice(prefix.length);
    if (base.includes('/')) continue;
    const alias = base.split('.')[0]?.toLowerCase() ?? '';
    if (alias && !byAlias.has(alias)) byAlias.set(alias, n);
  }
  const cache = new Map<string, AssetId | undefined>();
  return (name) => {
    const key = name.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    const path = byAlias.get(key);
    const bytes = path ? files.read(path) : undefined;
    let id: AssetId | undefined;
    if (path && bytes) {
      id = ctx.assets.add(bytes, { file: path }, path.slice(path.lastIndexOf('/') + 1));
      if (ctx.assets.get(id)?.kind !== 'audio') {
        ctx.warnings.add('media.unsupportedFormat', `Data/${path} não é áudio reconhecido (faixa ${name})`);
      }
    }
    cache.set(key, id);
    return id;
  };
}

export interface LogicPassInput {
  /** Arquivos de origem (um por capítulo), com o VBA lido. */
  files: readonly FileContext[];
  /** Pasta `Data` (SUB TESTE): `.lab` e `Musicas/`. Ausente = sem tabelas nem faixas. */
  data?: DataFiles;
}

export interface LogicPassResult {
  /** Conteúdo de `data/<id>.json` (o `writeProject` grava; patches de tabela editam). */
  tables: Record<TableId, JsonValue>;
  /** `sourceHash` das tabelas (para o `sourceHashOf` dos patches). */
  tableHashes: Record<TableId, string>;
  zones: Partial<Record<ChapterId, MusicZone[]>>;
  music: MusicPassStats;
  /** (G8) Labirintos estruturados (`params.mazes`). */
  mazes: MazeStats[];
}

/**
 * Conteúdo das tabelas por rascunho (o MESMO objeto de `LogicPassResult.tables`). Interno
 * (fora do barril): `applyPatches` usa quando o chamador não passa `extra.tables` (o
 * `importProject` passa), para que patches de tabela editem exatamente o que é gravado.
 */
export const draftTables: WeakMap<ProjectDraft, Record<TableId, JsonValue>> = new WeakMap();

/** Todos os passos de projeto da lógica, na ordem (ver topo do arquivo). */
export function runLogicProjectPasses(draft: ProjectDraft, ctx: ImportContext, input: LogicPassInput): LogicPassResult {
  applyProfileParams(draft, ctx);
  const params = profileParams(ctx.options.profile);
  const zones: Partial<Record<ChapterId, MusicZone[]>> = {};
  for (const f of input.files) zones[f.chapter] = extractMusicZones(f);
  const music = applyMusicZones(draft, ctx, {
    zones,
    ...(input.data && params.music ? { resolveTrack: musicTrackResolver(ctx, input.data, params.music.dir) } : {}),
  });
  let tables: Record<TableId, JsonValue> = {};
  let tableHashes: Record<TableId, string> = {};
  if (input.data) {
    const lab = convertLabData(ctx, input.data);
    applyLabData(draft, ctx, lab);
    tables = lab.data;
    tableHashes = lab.hashes;
  }
  draftTables.set(draft, tables);
  const mazes = applyMazeStructure(draft, ctx);
  return { tables, tableHashes, zones, music, mazes };
}

/** Arquivos `import/vba/<capítulo>/<módulo>.bas` (referência) + entradas do relatório. */
export function vbaExportFiles(
  chapter: ChapterId,
  vba: VbaProject,
): { path: string; text: string; entry: { chapter: ChapterId; module: string; lines: number; file: string } }[] {
  return vba.modules.map((m) => {
    const safe = m.name.replace(/[^\p{L}\p{N}_-]/gu, '_');
    const path = `import/vba/${chapter}/${safe}.bas`;
    const text = m.code.replace(/\r\n?/g, '\n');
    return { path, text, entry: { chapter, module: m.name, lines: text.split('\n').length, file: path } };
  });
}
