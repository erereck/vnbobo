/**
 * Documento do editor (docs/EDITOR.md §4.1): o projeto novelo/1 NORMALIZADO e IMUTÁVEL.
 *
 * - `project`: o `project.json` inteiro. A ORDEM dos slides é `Section.slides` (fonte da
 *   verdade, como no formato); `Section.hidden` é mantido em sincronia pelos comandos.
 * - `slides`: os slides CARREGADOS, por ID estável. Os `SectionFile` NÃO ficam guardados: são
 *   derivados na gravação (`sectionFileOf`), então não há duas cópias a sincronizar.
 * - `loaded`: seções cujo arquivo já foi lido. Abrir um projeto grande mostra o primeiro slide
 *   antes de ler as 19 seções do SUB; a hidratação (`hydrateSections`) NÃO entra na história.
 * - `data` (F6, L01): as TABELAS lidas (`data/<arquivo>.json`, o JSON inteiro), por `TableId`, carregadas SOB
 *   DEMANDA (`hydrateData`, fora da história, como as seções): abrir um projeto não lê nenhuma; a grade de Dados, o
 *   Inventário e a Loja pedem (`io/doc-files.ts`). Tabela ausente aqui = ainda não lida (não "vazia").
 * - `files` (F6, L01): o TEXTO dos scripts lidos (`scripts/**`), por caminho relativo (`scripts/heli.ts`), também
 *   sob demanda (`hydrateFiles`). A digitação no editor de código fica na história DELE; o documento só muda ao
 *   salvar/aplicar o script (uma entrada). Caminho ausente = não lido (ou excluído desde a gravação).
 *
 * Imutável: toda mudança passa por um comando (Immer, `command.ts`); o resto do editor compara
 * por REFERÊNCIA (miniatura de um slide só é refeita se `doc.slides[id]` mudou).
 * Puro: sem DOM, sem Node (roda nos testes e, depois, num Worker).
 */
import {
  buildProjectIndex,
  FORMAT_ID,
  type ChapterId,
  type JsonValue,
  type Project,
  type ProjectIndex,
  type SectionFile,
  type SectionId,
  type Slide,
  type SlideId,
  type TableId,
} from '@vnbobo/format';
import { freeze } from 'immer';

/** Chave de seção `<capítulo>/<seção>` (a mesma de `BuildManifest.sections`). */
export type SectionKey = string;

export function sectionKey(chapter: ChapterId, section: SectionId): SectionKey {
  return `${chapter}/${section}`;
}

export interface EditorDoc {
  readonly project: Project;
  readonly slides: Readonly<Record<SlideId, Slide>>;
  readonly loaded: Readonly<Record<SectionKey, true>>;
  /** Tabelas LIDAS (`data/<arquivo>.json` inteiro), por ID — sob demanda (F6). */
  readonly data: Readonly<Record<TableId, JsonValue>>;
  /** Texto dos scripts LIDOS (`scripts/**`, LF), por caminho relativo — sob demanda (F6). */
  readonly files: Readonly<Record<string, string>>;
}

/** Pasta dos scripts do projeto (`ModuleDecl.entry = "scripts/…"`). */
export const SCRIPTS_DIR = 'scripts';

/** Nome reservado de dispositivo no Windows (com ou sem extensão: `con`, `nul.ts`, `com1`, `lpt9.js`…). */
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i;

/**
 * Caminho de script que o editor lê e grava: `scripts/…/<nome>.ts|.js|.mjs` (relativo), cada segmento PORTÁTIL — sem
 * `.`/`..`, sem caractere proibido no Windows, sem ponto/espaço no fim (o Windows os corta) nem nome reservado (`con`,
 * `nul`, `com1`…). O mesmo critério da rota `fs/` do servidor local (`isPortableSegment` de `dev/project-write.ts`).
 */
export function isScriptPath(path: string): boolean {
  if (!/^scripts\/(?:[^/]+\/)*[^/]+\.(?:ts|js|mjs)$/.test(path)) return false;
  return path
    .split('/')
    .every(
      (seg) =>
        seg !== '' &&
        seg !== '.' &&
        seg !== '..' &&
        !/[\\:*?"<>|#\x00-\x1f]/.test(seg) &&
        !/[. ]$/.test(seg) &&
        !WINDOWS_RESERVED.test(seg),
    );
}

/** Maior script aceito (texto UTF-8): 1 MB — o mesmo limite da rota `fs/` do servidor local. */
export const MAX_SCRIPT_BYTES = 1024 * 1024;

/** Texto de script normalizado para gravar (fim de linha LF — PLANO_F6 L01). */
export function scriptText(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Onde um slide está (índices no `project.chapters[ci].sections[si].slides[index]`). */
export interface SlidePlace {
  chapter: ChapterId;
  section: SectionId;
  ci: number;
  si: number;
  /** Posição dentro da seção. */
  index: number;
  /** Posição dentro do capítulo (1-based = "Slide N" do PowerPoint, contando ocultos). */
  number: number;
}

/** Erro de carga/hidratação (mensagem pt-BR para a interface). */
export class DocLoadError extends Error {
  override name = 'DocLoadError';
}

/**
 * Cria o documento a partir do `project.json` (e das seções já lidas, se houver). Congela tudo
 * (Immer): mutação acidental vira erro em vez de corromper a história.
 */
export function createDoc(project: Project, files: readonly SectionFile[] = []): EditorDoc {
  const doc: EditorDoc = { project: freeze(project, true), slides: {}, loaded: {}, data: {}, files: {} };
  return files.length ? hydrateSections(doc, files) : doc;
}

/**
 * Acrescenta TABELAS lidas (fora da história). Só tabela DECLARADA em `project.tables` entra (outra = recusada
 * com `DocLoadError`); uma já lida não é trocada (a do documento pode ter edições não gravadas).
 */
export function hydrateData(doc: EditorDoc, tables: Readonly<Record<TableId, JsonValue>>): EditorDoc {
  let data: Record<TableId, JsonValue> | null = null;
  for (const [id, value] of Object.entries(tables)) {
    if (!doc.project.tables.some((t) => t.id === id))
      throw new DocLoadError(`A tabela ${id} não está declarada no project.json.`);
    if (id in doc.data) continue;
    (data ??= { ...doc.data })[id] = freeze(value, true);
  }
  return data ? { ...doc, data } : doc;
}

/**
 * Acrescenta o texto de SCRIPTS lidos (fora da história). Caminho fora de `scripts/` = recusado; um já lido não é
 * trocado (pode ter edições não gravadas).
 */
export function hydrateFiles(doc: EditorDoc, texts: Readonly<Record<string, string>>): EditorDoc {
  let files: Record<string, string> | null = null;
  for (const [path, text] of Object.entries(texts)) {
    if (!isScriptPath(path)) throw new DocLoadError(`Caminho de script inválido: ${path}.`);
    if (path in doc.files) continue;
    (files ??= { ...doc.files })[path] = scriptText(text);
  }
  return files ? { ...doc, files } : doc;
}

/** Arquivo de uma tabela declarada (`null` = não existe). */
export function tableFileOf(project: Project, id: TableId): string | null {
  return project.tables.find((t) => t.id === id)?.file ?? null;
}

/**
 * Acrescenta seções lidas ao documento (fora da história de desfazer). Exige que o arquivo
 * bata com o `project.json` (mesmos slides, mesma ordem) — divergência = projeto corrompido,
 * recusado com `DocLoadError` (o importador e o editor gravam os dois juntos).
 */
export function hydrateSections(doc: EditorDoc, files: readonly SectionFile[]): EditorDoc {
  if (!files.length) return doc;
  const slides: Record<SlideId, Slide> = { ...doc.slides };
  const loaded: Record<SectionKey, true> = { ...doc.loaded };
  for (const file of files) {
    const key = sectionKey(file.chapter, file.section);
    const sec = findSection(doc.project, file.chapter, file.section);
    if (!sec) throw new DocLoadError(`A seção ${key} não está declarada no project.json.`);
    const ids = file.slides.map((s) => s.id);
    if (ids.length !== sec.slides.length || ids.some((id, i) => id !== sec.slides[i])) {
      throw new DocLoadError(`A seção ${key} (${sec.file}) não bate com a lista de slides do project.json.`);
    }
    for (const s of file.slides) slides[s.id] = freeze(s, true);
    loaded[key] = true;
  }
  return { ...doc, slides, loaded };
}

/**
 * `doc` + as seções que `other` tem carregadas e `doc` não (mesmas referências). Usado ao marcar
 * gravado um INSTANTÂNEO tirado antes de a hidratação terminar (`markSaved(snapshot)`): as seções
 * que chegaram durante a gravação vieram do disco e continuam "limpas".
 *
 * Só entra seção que EXISTE no projeto de `doc` (ainda não lida quando o instantâneo foi tirado),
 * com a MESMA lista de slides e todos eles em `other`: uma seção que o usuário excluiu ou levou
 * para outro capítulo antes do instantâneo também falta em `doc.loaded`, mas não pode voltar
 * (slides órfãos no documento gravado — e, depois de desfazer/refazer até o ponto gravado, no
 * documento mostrado).
 *
 * F6: tabelas e scripts LIDOS durante a gravação também (os que `other` tem e `doc` não). `before` = o documento
 * gravado de quando o instantâneo foi tirado: o que ele JÁ tinha e `doc` não tem foi EXCLUÍDO pelo usuário (não
 * volta). Sem `before`, só tabelas ainda declaradas (um script excluído não se distingue de um lido depois).
 */
export function withLoadedFrom(doc: EditorDoc, other: EditorDoc, before?: EditorDoc): EditorDoc {
  const extra = loadedExtras(doc, other, before);
  const missing = Object.keys(other.loaded).filter((k) => !doc.loaded[k]);
  if (!missing.length) return extra ? { ...doc, ...extra } : doc;
  let slides: Record<SlideId, Slide> | null = null;
  let loaded: Record<SectionKey, true> | null = null;
  for (const key of missing) {
    const [chapter, section] = key.split('/') as [ChapterId, SectionId];
    const sec = findSection(doc.project, chapter, section);
    const theirs = findSection(other.project, chapter, section);
    if (!sec || !theirs || sec.slides.length !== theirs.slides.length) continue;
    if (sec.slides.some((id, i) => id !== theirs.slides[i] || !other.slides[id])) continue;
    slides ??= { ...doc.slides };
    loaded ??= { ...doc.loaded };
    for (const id of sec.slides) slides[id] = other.slides[id] as Slide;
    loaded[key] = true;
  }
  if (!slides || !loaded) return extra ? { ...doc, ...extra } : doc;
  return { ...doc, ...extra, slides, loaded };
}

/** As tabelas/scripts que `other` leu e `doc` não tem (ver `withLoadedFrom`); `null` = nenhum. */
function loadedExtras(
  doc: EditorDoc,
  other: EditorDoc,
  before: EditorDoc | undefined,
): { data?: Record<TableId, JsonValue>; files?: Record<string, string> } | null {
  let data: Record<TableId, JsonValue> | null = null;
  for (const [id, v] of Object.entries(other.data)) {
    if (id in doc.data || (before && id in before.data)) continue;
    if (!doc.project.tables.some((t) => t.id === id)) continue;
    (data ??= { ...doc.data })[id] = v;
  }
  let files: Record<string, string> | null = null;
  if (before)
    for (const [p, v] of Object.entries(other.files)) {
      if (p in doc.files || p in before.files) continue;
      (files ??= { ...doc.files })[p] = v;
    }
  if (!data && !files) return null;
  return { ...(data ? { data } : {}), ...(files ? { files } : {}) };
}

export function findSection(
  project: Project,
  chapter: ChapterId,
  section: SectionId,
): Project['chapters'][number]['sections'][number] | undefined {
  return project.chapters.find((c) => c.id === chapter)?.sections.find((s) => s.id === section);
}

/** Todas as seções do projeto, na ordem (capítulo, seção). */
export function sectionKeys(project: Project): SectionKey[] {
  return project.chapters.flatMap((c) => c.sections.map((s) => sectionKey(c.id, s.id)));
}

export function isFullyLoaded(doc: EditorDoc): boolean {
  return sectionKeys(doc.project).every((k) => doc.loaded[k]);
}

/** Total de slides declarados (carregados ou não). */
export function slideCount(project: Project): number {
  let n = 0;
  for (const c of project.chapters) for (const s of c.sections) n += s.slides.length;
  return n;
}

const placeCache = new WeakMap<Project, Map<SlideId, SlidePlace>>();

function computePlaces(project: Project): Map<SlideId, SlidePlace> {
  const map = new Map<SlideId, SlidePlace>();
  project.chapters.forEach((c, ci) => {
    let number = 0;
    c.sections.forEach((s, si) => {
      s.slides.forEach((id, index) => {
        number++;
        map.set(id, { chapter: c.id, section: s.id, ci, si, index, number });
      });
    });
  });
  return map;
}

/**
 * Mapa ID → lugar, memoizado pela referência do `project`. SÓ para documentos imutáveis: dentro
 * de um comando (rascunho do Immer, que muda durante o comando) use `locateSlide`.
 */
export function slidePlaces(project: Project): ReadonlyMap<SlideId, SlidePlace> {
  let map = placeCache.get(project);
  if (!map) {
    map = computePlaces(project);
    placeCache.set(project, map);
  }
  return map;
}

/** Lugar de um slide num documento imutável (memoizado). */
export function placeOf(project: Project, id: SlideId): SlidePlace | null {
  return slidePlaces(project).get(id) ?? null;
}

/** Lugar de um slide SEM memória (seguro em rascunhos do Immer). */
export function locateSlide(project: Project, id: SlideId): SlidePlace | null {
  for (let ci = 0; ci < project.chapters.length; ci++) {
    const c = project.chapters[ci] as Project['chapters'][number];
    let number = 0;
    for (let si = 0; si < c.sections.length; si++) {
      const s = c.sections[si] as Project['chapters'][number]['sections'][number];
      const index = s.slides.indexOf(id);
      if (index >= 0) return { chapter: c.id, section: s.id, ci, si, index, number: number + index + 1 };
      number += s.slides.length;
    }
  }
  return null;
}

/** Slides na ordem do projeto (todos os capítulos). */
export function orderedSlideIds(project: Project): SlideId[] {
  return project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
}

const indexCache = new WeakMap<Project, ProjectIndex>();

/** Índice de navegação do formato (`resolveSequential`), memoizado pela referência do projeto. */
export function docIndex(project: Project): ProjectIndex {
  let idx = indexCache.get(project);
  if (!idx) {
    idx = buildProjectIndex(project);
    indexCache.set(project, idx);
  }
  return idx;
}

/**
 * `SectionFile` derivado de uma seção CARREGADA (o que a gravação escreve, sempre via
 * `serializeDocument`). `null` se a seção não foi carregada.
 */
export function sectionFileOf(doc: EditorDoc, chapter: ChapterId, section: SectionId): SectionFile | null {
  const sec = findSection(doc.project, chapter, section);
  if (!sec || !doc.loaded[sectionKey(chapter, section)]) return null;
  const slides: Slide[] = [];
  for (const id of sec.slides) {
    const s = doc.slides[id];
    if (!s) return null;
    slides.push(s);
  }
  return { format: FORMAT_ID, chapter, section, slides };
}

/** Todos os `SectionFile` carregados (para validar com `checkProjectIntegrity` ou gravar). */
export function sectionFiles(doc: EditorDoc): SectionFile[] {
  const out: SectionFile[] = [];
  for (const c of doc.project.chapters) {
    for (const s of c.sections) {
      const f = sectionFileOf(doc, c.id, s.id);
      if (f) out.push(f);
    }
  }
  return out;
}

/** O que a gravação precisa escrever e apagar (`changedSince`). */
export interface DocChanges {
  /** O `project.json` mudou. */
  project: boolean;
  /** Seções (carregadas) cujo arquivo derivado mudou — lista de slides, algum slide ou o arquivo. */
  sections: SectionKey[];
  /**
   * Arquivos de seção que SAÍRAM: seção excluída (ou movida para outro capítulo) ou arquivo
   * renomeado ("Salvar como"/E01). A gravação apaga DEPOIS de gravar o `project.json` novo.
   */
  removed: { key: SectionKey; file: string }[];
  /**
   * F6: tabelas LIDAS cujo arquivo derivado mudou (conteúdo ou caminho). Ausente = nenhuma (o objeto continua
   * `{ project, sections, removed }` quando não há tabela nem script).
   */
  data?: TableId[];
  /** F6: scripts LIDOS novos ou com o texto mudado (caminhos). Ausente = nenhum. */
  files?: string[];
  /**
   * F6: arquivos de tabela (`data/…`) e de script (`scripts/…`) que SAÍRAM (tabela excluída/renomeada, script
   * excluído). A gravação apaga depois do `project.json`, como as seções. Ausente = nenhum.
   */
  removedFiles?: string[];
}

/**
 * O que mudou desde `saved` (comparação por REFERÊNCIA — barata graças à imutabilidade):
 * `project` = o `project.json` mudou; `sections` = seções cujo arquivo derivado mudou (lista de
 * slides, algum slide ou o caminho do arquivo); `removed` = arquivos de seção que não existem
 * mais. É o conjunto que a gravação escreve e apaga (docs/EDITOR.md §8.3). Referência diferente
 * com conteúdo igual (desfazer recria objetos — `applyPatches` copia) conta como mudança: a
 * gravação compara por VALOR antes de escrever (E02).
 */
export function changedSince(saved: EditorDoc, doc: EditorDoc): DocChanges {
  const sections: SectionKey[] = [];
  const files = new Set<string>();
  for (const c of doc.project.chapters) {
    for (const s of c.sections) {
      files.add(s.file);
      const key = sectionKey(c.id, s.id);
      if (!doc.loaded[key]) continue;
      const before = findSection(saved.project, c.id, s.id);
      if (!before || before.slides !== s.slides || before.file !== s.file) {
        sections.push(key);
        continue;
      }
      if (s.slides.some((id) => doc.slides[id] !== saved.slides[id])) sections.push(key);
    }
  }
  const removed: DocChanges['removed'] = [];
  if (saved.project !== doc.project) {
    for (const c of saved.project.chapters) {
      for (const s of c.sections) {
        if (!files.has(s.file)) removed.push({ key: sectionKey(c.id, s.id), file: s.file });
      }
    }
  }
  const out: DocChanges = { project: saved.project !== doc.project, sections, removed };
  // --- F6: tabelas e scripts (só os LIDOS: o que não foi lido não mudou) ------------------------------
  if (saved.data !== doc.data || saved.project.tables !== doc.project.tables) {
    const data: TableId[] = [];
    const removedFiles: string[] = [];
    for (const t of doc.project.tables) {
      if (!(t.id in doc.data)) continue;
      const before = saved.project.tables.find((x) => x.id === t.id);
      if (!before || before.file !== t.file || saved.data[t.id] !== doc.data[t.id]) data.push(t.id);
    }
    // arquivo de tabela que saiu (tabela excluída ou com outro arquivo): só se a tabela tinha sido LIDA — o
    // comando que exclui/renomeia exige a tabela lida; uma que nunca foi lida não perde o arquivo por engano
    const using = new Set(doc.project.tables.map((t) => t.file));
    for (const t of saved.project.tables)
      if (!using.has(t.file) && t.id in saved.data && !removedFiles.includes(t.file)) removedFiles.push(t.file);
    if (data.length) out.data = data;
    if (removedFiles.length) out.removedFiles = removedFiles;
  }
  if (saved.files !== doc.files) {
    const changed = Object.keys(doc.files).filter((p) => saved.files[p] !== doc.files[p]);
    const gone = Object.keys(saved.files).filter((p) => !(p in doc.files));
    if (changed.length) out.files = changed.sort();
    if (gone.length) out.removedFiles = [...(out.removedFiles ?? []), ...gone.sort()];
  }
  return out;
}

/** Igualdade estrutural de JSON (objetos do documento: sem ciclos, sem `undefined` relevante). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameJson(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined);
  const kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

/**
 * Depois de desfazer/refazer (o `applyPatches` do Immer COPIA os valores): o que voltou IGUAL ao
 * documento gravado reaproveita a referência dele — slides tocados, o `project.json` inteiro ou
 * a lista de slides de cada seção. Assim `changedSince` lista só o que mudou de verdade (a
 * gravação não regrava seção igual) e a miniatura de um slide que voltou ao gravado não é
 * refeita. `touched` = slides e/ou projeto que os patches tocaram.
 */
export function reuseSaved(
  next: EditorDoc,
  saved: EditorDoc,
  touched: { slides: ReadonlySet<SlideId>; project: boolean; data?: ReadonlySet<TableId> },
): EditorDoc {
  let slides: Record<SlideId, Slide> | null = null;
  for (const id of touched.slides) {
    const a = next.slides[id];
    const b = saved.slides[id];
    if (a && b && a !== b && sameJson(a, b)) (slides ??= { ...next.slides })[id] = b;
  }
  // F6: a tabela que voltou igual à gravada reaproveita a referência (os scripts são texto: comparam por valor)
  let data: Record<TableId, JsonValue> | null = null;
  for (const id of touched.data ?? []) {
    const a = next.data[id];
    const b = saved.data[id];
    if (a !== undefined && b !== undefined && a !== b && sameJson(a, b)) (data ??= { ...next.data })[id] = b;
  }
  if (data) next = { ...next, data: freeze(data) };
  let project = next.project;
  if (touched.project && project !== saved.project) {
    if (sameJson(project, saved.project)) project = saved.project;
    else {
      // a lista de slides de cada seção igual à gravada volta a ser a MESMA (changedSince compara
      // a referência da lista)
      let changed = false;
      const chapters = project.chapters.map((c) => {
        const sc = saved.project.chapters.find((x) => x.id === c.id);
        if (!sc) return c;
        let secChanged = false;
        const sections = c.sections.map((s) => {
          const ss = sc.sections.find((x) => x.id === s.id);
          if (!ss || ss.slides === s.slides || !sameJson(ss.slides, s.slides)) return s;
          secChanged = true;
          return { ...s, slides: ss.slides };
        });
        if (!secChanged) return c;
        changed = true;
        return { ...c, sections };
      });
      if (changed) project = freeze({ ...project, chapters }, true);
    }
  }
  if (!slides && project === next.project) return next;
  return { ...next, project, slides: slides ? freeze(slides) : next.slides };
}
