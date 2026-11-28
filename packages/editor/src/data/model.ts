/**
 * MODELO das TABELAS na grade de Dados (F6, L05 — PLANO_F6 L05; F6_DESENHO §D2.6 e §D5.2): o JSON de
 * `data/<arquivo>.json` (`EditorDoc.data[id]`) visto como linhas × colunas, sem mudar a forma do arquivo.
 *
 * - **Formas** (as duas normativas — FORMATO §5.9.7; o SUB tem as duas): `object` = objeto por chave
 *   (`{ "<chave>": { "<campo>": valor } }`; a chave é a coluna fixa à esquerda) e `list` = lista de objetos com o
 *   campo-chave `TableDef.key` (padrão `key`, a mesma regra do `tableRows` do formato). Outra forma = `problem` (a
 *   grade mostra o aviso e não edita).
 * - **Colunas**: as de `TableDef.columns` (ordem e tipo declarados) e, sem elas, as INFERIDAS dos valores (os campos em
 *   ordem canônica — a mesma da gravação: o que a grade mostra antes de salvar é o que aparece depois de reabrir).
 *   Tipos: número, texto, sim/não, lista, imagem (`asset`), slide, música (`track`); inferir uma coluna de textos que
 *   são TODOS imagens/slides/faixas do projeto dá o tipo de referência (as miniaturas aparecem sozinhas).
 * - **Células**: texto ↔ valor por tipo (`formatCell`/`parseCell`), com o decimal brasileiro ("1,5") e "sim/não".
 *
 * PURO (sem DOM): usado pelos comandos (`doc/commands/data.ts`), pela grade e pelo `useTable` (L08).
 */
import {
  CANONICAL_KEY_ORDER,
  type AssetId,
  type JsonValue,
  type Project,
  type SlideId,
  type TableColumn,
  type TableDef,
} from '@vnbobo/format';

export type ColumnType = TableColumn['type'];
export type TableShape = 'object' | 'list';

/** Os tipos de coluna, na ordem do menu. */
export const COLUMN_TYPES: readonly ColumnType[] = ['string', 'number', 'boolean', 'list', 'asset', 'slide', 'track'];

/** Nome de cada tipo na interface (pt-BR). */
export const COLUMN_TYPE_LABEL: Readonly<Record<ColumnType, string>> = {
  string: 'Texto',
  number: 'Número',
  boolean: 'Sim/Não',
  list: 'Lista',
  asset: 'Imagem',
  slide: 'Slide',
  track: 'Música',
};

/** Uma coluna de DADOS (sem a chave), na ordem da grade. */
export interface ColumnView {
  readonly name: string;
  readonly type: ColumnType;
  /** Veio de `TableDef.columns` (senão: inferida dos valores). */
  readonly declared: boolean;
  readonly description?: string;
}

/** Uma linha da grade. */
export interface RowView {
  /** A chave (forma objeto: a chave do objeto; forma lista: o campo-chave, em texto). */
  readonly key: string;
  readonly values: Readonly<Record<string, JsonValue>>;
}

/** A tabela como a grade a vê. */
export interface TableView {
  readonly def: TableDef;
  readonly shape: TableShape;
  /** Forma lista: o campo-chave (`def.key ?? 'key'`); forma objeto: `null`. */
  readonly keyField: string | null;
  readonly columns: readonly ColumnView[];
  readonly rows: readonly RowView[];
  /** A forma do arquivo não é uma das duas: a grade não edita (mensagem pt-BR). */
  readonly problem?: string;
}

/** O que dá para saber do projeto para inferir/mostrar referências (opcional: sem projeto, só os tipos simples). */
export interface RefCatalog {
  readonly images: ReadonlySet<AssetId>;
  readonly slides: ReadonlySet<SlideId>;
  readonly tracks: ReadonlySet<string>;
}

const CATALOGS = new WeakMap<object, RefCatalog>();

/** Imagens, slides e faixas do projeto (memória pelo projeto congelado). */
export function refCatalog(project: Pick<Project, 'assets' | 'chapters' | 'tracks'>): RefCatalog {
  const hit = CATALOGS.get(project);
  if (hit) return hit;
  const images = new Set<AssetId>();
  for (const [id, a] of Object.entries(project.assets)) if (a.kind === 'image') images.add(id);
  const slides = new Set<SlideId>(project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)));
  const tracks = new Set(project.tracks.map((t) => t.id));
  const cat = { images, slides, tracks };
  CATALOGS.set(project, cat);
  return cat;
}

// ---------------------------------------------------------------------------
// Ordem canônica (a mesma da `serializeDocument`)
// ---------------------------------------------------------------------------

const RANK = new Map(CANONICAL_KEY_ORDER.map((k, i) => [k, i]));

/** Comparação das chaves na gravação canônica (identidade primeiro, depois alfabética). */
export function compareCanonical(a: string, b: string): number {
  const ra = RANK.get(a);
  const rb = RANK.get(b);
  if (ra !== undefined && rb !== undefined) return ra - rb;
  if (ra !== undefined) return -1;
  if (rb !== undefined) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Forma e linhas
// ---------------------------------------------------------------------------

const isRow = (v: unknown): v is Record<string, JsonValue> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Forma do arquivo (`null` = nenhuma das duas). */
export function shapeOf(data: JsonValue | undefined): TableShape | null {
  if (Array.isArray(data)) return data.every(isRow) ? 'list' : null;
  if (isRow(data)) return Object.values(data).every(isRow) ? 'object' : null;
  return null;
}

/** O campo-chave da forma lista (a regra do `tableRows` do formato). */
export function keyFieldOf(def: Pick<TableDef, 'key'>): string {
  return def.key ?? 'key';
}

/** Texto de uma chave guardada (número vira texto; ausente = ""). */
export function keyText(v: JsonValue | undefined): string {
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

/** As linhas na ordem da grade (forma objeto: a ordem das chaves do arquivo; lista: a da lista). */
export function rowsOf(def: Pick<TableDef, 'key'>, data: JsonValue | undefined): RowView[] {
  const shape = shapeOf(data);
  if (shape === 'list') {
    const kf = keyFieldOf(def);
    return (data as Record<string, JsonValue>[]).map((r) => ({ key: keyText(r[kf]), values: r }));
  }
  if (shape === 'object') {
    return Object.entries(data as Record<string, Record<string, JsonValue>>).map(([key, values]) => ({ key, values }));
  }
  return [];
}

// ---------------------------------------------------------------------------
// Tipos: inferência
// ---------------------------------------------------------------------------

/** O tipo de uma coluna pelos valores (vazios não contam; misturados = texto). */
export function inferType(values: readonly (JsonValue | undefined)[], refs?: RefCatalog | null): ColumnType {
  const vs = values.filter((v): v is JsonValue => v !== undefined && v !== null && v !== '');
  if (!vs.length) return 'string';
  if (vs.every((v) => typeof v === 'number')) return 'number';
  if (vs.every((v) => typeof v === 'boolean')) return 'boolean';
  if (vs.every((v) => Array.isArray(v))) return 'list';
  if (!vs.every((v) => typeof v === 'string')) return 'string';
  const ss = vs as string[];
  if (refs) {
    if (ss.every((s) => refs.images.has(s))) return 'asset';
    if (ss.every((s) => refs.slides.has(s))) return 'slide';
    if (ss.every((s) => refs.tracks.has(s))) return 'track';
  }
  return 'string';
}

/** Os campos de dados das linhas (sem o campo-chave da forma lista), em ordem canônica. */
export function dataFields(rows: readonly RowView[], keyField: string | null): string[] {
  const names = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r.values)) if (k !== keyField) names.add(k);
  return [...names].sort(compareCanonical);
}

/** As colunas INFERIDAS (sem `def.columns`): campos em ordem canônica + tipo pelos valores. */
export function inferColumns(
  def: Pick<TableDef, 'key'>,
  data: JsonValue | undefined,
  refs?: RefCatalog | null,
): TableColumn[] {
  const shape = shapeOf(data);
  const keyField = shape === 'list' ? keyFieldOf(def) : null;
  const rows = rowsOf(def, data);
  return dataFields(rows, keyField).map((name) => ({
    name,
    type: inferType(
      rows.map((r) => r.values[name]),
      refs,
    ),
  }));
}

/** A tabela como a grade a vê. */
export function tableView(def: TableDef, data: JsonValue | undefined, refs?: RefCatalog | null): TableView {
  const shape = shapeOf(data);
  if (!shape) {
    return {
      def,
      shape: 'object',
      keyField: null,
      columns: [],
      rows: [],
      problem:
        data === undefined
          ? 'A tabela ainda não foi lida.'
          : 'O arquivo desta tabela não é uma lista de linhas nem um objeto por chave: a grade não consegue editá-lo.',
    };
  }
  const keyField = shape === 'list' ? keyFieldOf(def) : null;
  const rows = rowsOf(def, data);
  const fields = dataFields(rows, keyField);
  let columns: ColumnView[];
  if (def.columns) {
    const declared = def.columns.filter((c) => c.name !== keyField);
    const known = new Set(declared.map((c) => c.name));
    columns = [
      ...declared.map((c) => ({
        name: c.name,
        type: c.type,
        declared: true,
        ...(c.description ? { description: c.description } : {}),
      })),
      ...fields
        .filter((f) => !known.has(f))
        .map((name) => ({
          name,
          type: inferType(
            rows.map((r) => r.values[name]),
            refs,
          ),
          declared: false,
        })),
    ];
  } else {
    columns = fields.map((name) => ({
      name,
      type: inferType(
        rows.map((r) => r.values[name]),
        refs,
      ),
      declared: false,
    }));
  }
  return { def, shape, keyField, columns, rows };
}

/** "N × M" do censo (linhas × campos; na forma lista o campo-chave conta, como no `.lab`). */
export function tableSize(view: Pick<TableView, 'rows' | 'columns' | 'keyField'>): { rows: number; fields: number } {
  return { rows: view.rows.length, fields: view.columns.length + (view.keyField ? 1 : 0) };
}

// ---------------------------------------------------------------------------
// Células: valor ↔ texto
// ---------------------------------------------------------------------------

/** Nomes legíveis das referências (a grade mostra; o texto copiado continua o ID). */
export interface RefNames {
  image?(id: AssetId): string | undefined;
  slide?(id: SlideId): string | undefined;
  track?(id: string): string | undefined;
}

const SIM = /^(sim|s|verdadeiro|true|1|x)$/i;
const NAO = /^(não|nao|n|falso|false|0)$/i;

/**
 * Milhar do Excel/Planilhas em português: "1.500", "12.000", "1.234,5" (grupos de 3 depois do ponto; o 1º grupo não
 * começa com 0 — "0.500" é decimal).
 */
const PT_THOUSANDS = /^[-+]?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/;

/**
 * Número em texto pt-BR ("1,5"), inglês ("1.5") ou com o MILHAR pt-BR ("1.500" = 1500, "1.234,5" = 1234,5 — o que o
 * Excel em português mostra e copia; ler "1.500" como 1,5 trocaria o preço sem aviso); `null` = não é número.
 */
export function parseNumber(text: string): number | null {
  const t = text.trim();
  if (PT_THOUSANDS.test(t)) {
    const n = Number(t.replaceAll('.', '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  if (!/^[-+]?(\d+([.,]\d+)?|[.,]\d+)$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Número com vírgula decimal (como a planilha em português mostra). */
export function formatNumber(n: number): string {
  return String(n).replace('.', ',');
}

/** Texto de uma célula para EDITAR/COPIAR (as referências saem pelo ID — colar de volta funciona). */
export function cellText(type: ColumnType, v: JsonValue | undefined): string {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ');
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'number') return type === 'number' || type === 'string' ? formatNumber(v) : String(v);
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  return v;
}

/** Texto MOSTRADO de uma célula (referências pelo nome). */
export function cellLabel(type: ColumnType, v: JsonValue | undefined, names?: RefNames): string {
  if (typeof v === 'string') {
    if (type === 'asset') return names?.image?.(v) ?? v;
    if (type === 'slide') return names?.slide?.(v) ?? v;
    if (type === 'track') return names?.track?.(v) ?? v;
  }
  return cellText(type, v);
}

/** O valor não combina com o tipo da coluna? (a célula fica marcada; `null` = combina). */
export function cellProblem(type: ColumnType, v: JsonValue | undefined, refs?: RefCatalog | null): string | null {
  if (v === undefined || v === null) return null;
  switch (type) {
    case 'number':
      return typeof v === 'number' ? null : 'não é número';
    case 'boolean':
      return typeof v === 'boolean' ? null : 'não é sim/não';
    case 'list':
      return Array.isArray(v) ? null : 'não é lista';
    case 'string':
      return typeof v === 'string' || typeof v === 'number' ? null : 'não é texto';
    case 'asset':
      if (typeof v !== 'string') return 'não é imagem';
      return v === '' || !refs || refs.images.has(v) ? null : 'imagem que não está no projeto';
    case 'slide':
      if (typeof v !== 'string') return 'não é slide';
      return v === '' || !refs || refs.slides.has(v) ? null : 'slide que não existe';
    case 'track':
      if (typeof v !== 'string') return 'não é música';
      return v === '' || !refs || refs.tracks.has(v) ? null : 'música que não está no projeto';
  }
}

/** Busca por nome (imagem: nome do arquivo; slide: nome; faixa: título), sem caixa; ÚNICO. */
export interface RefLookup {
  image?(text: string): AssetId | null;
  slide?(text: string): SlideId | null;
  track?(text: string): string | null;
}

/**
 * Busca por NOME das referências de um projeto: imagem pelo nome do arquivo (`originalName`, sem caixa e com ou sem
 * extensão), slide pelo nome (`Slide.name`, nos slides carregados), música pelo título. Nome repetido = não acha
 * (ambíguo — digite o ID).
 */
export function refLookup(doc: {
  readonly project: Pick<Project, 'assets' | 'tracks'>;
  readonly slides: Readonly<Record<SlideId, { readonly name?: string | undefined }>>;
}): RefLookup {
  const unique = <T>(pairs: Iterable<[string, T]>): Map<string, T | null> => {
    const m = new Map<string, T | null>();
    for (const [k, v] of pairs) {
      const key = k.trim().toLowerCase();
      if (!key) continue;
      m.set(key, m.has(key) && m.get(key) !== v ? null : v);
    }
    return m;
  };
  let images: Map<string, AssetId | null> | null = null;
  let slides: Map<string, SlideId | null> | null = null;
  let tracks: Map<string, string | null> | null = null;
  const find = <T>(m: Map<string, T | null>, text: string): T | null => m.get(text.trim().toLowerCase()) ?? null;
  return {
    image: (text) => {
      images ??= unique(
        Object.entries(doc.project.assets).flatMap(([id, a]) =>
          a.kind === 'image' && a.originalName
            ? ([
                [a.originalName, id],
                [a.originalName.replace(/\.[^.]+$/, ''), id],
              ] as [string, AssetId][])
            : [],
        ),
      );
      return find(images, text);
    },
    slide: (text) => {
      slides ??= unique(
        Object.entries(doc.slides).flatMap(([id, s]) => (s.name ? ([[s.name, id]] as [string, SlideId][]) : [])),
      );
      return find(slides, text);
    },
    track: (text) => {
      tracks ??= unique(doc.project.tracks.flatMap((t) => (t.title ? ([[t.title, t.id]] as [string, string][]) : [])));
      return find(tracks, text);
    },
  };
}

/** Resultado de ler o texto de uma célula. `value: undefined` = célula vazia (o campo sai da linha). */
export type ParsedCell = { ok: true; value: JsonValue | undefined } | { ok: false; problem: string };

/** Texto digitado/colado → valor do tipo da coluna. */
export function parseCell(
  type: ColumnType,
  text: string,
  refs?: RefCatalog | null,
  lookup?: RefLookup | null,
): ParsedCell {
  const t = text.trim();
  if (t === '') return { ok: true, value: undefined };
  switch (type) {
    case 'string':
      return { ok: true, value: text };
    case 'number': {
      const n = parseNumber(t);
      return n === null ? { ok: false, problem: 'Digite um número (ex.: 12 ou 1,5).' } : { ok: true, value: n };
    }
    case 'boolean':
      if (SIM.test(t)) return { ok: true, value: true };
      if (NAO.test(t)) return { ok: true, value: false };
      return { ok: false, problem: 'Digite "sim" ou "não".' };
    case 'list':
      return {
        ok: true,
        value: t
          .split(/\s*;\s*/)
          .filter((x) => x !== '')
          .map((x) => parseNumber(x) ?? x),
      };
    case 'asset': {
      if (!refs || refs.images.has(t)) return { ok: true, value: t };
      const id = lookup?.image?.(t) ?? null;
      return id ? { ok: true, value: id } : { ok: false, problem: `Nenhuma imagem do projeto se chama "${t}".` };
    }
    case 'slide': {
      if (!refs || refs.slides.has(t)) return { ok: true, value: t };
      const id = lookup?.slide?.(t) ?? null;
      return id ? { ok: true, value: id } : { ok: false, problem: `Nenhum slide se chama "${t}".` };
    }
    case 'track': {
      if (!refs || refs.tracks.has(t)) return { ok: true, value: t };
      const id = lookup?.track?.(t) ?? null;
      return id ? { ok: true, value: id } : { ok: false, problem: `Nenhuma música do projeto se chama "${t}".` };
    }
  }
}

/** O tipo de uma coluna pelos TEXTOS colados (número, sim/não ou texto) — vazios não contam. */
export function inferTextType(texts: readonly string[]): ColumnType {
  const ts = texts.map((t) => t.trim()).filter((t) => t !== '');
  if (!ts.length) return 'string';
  if (ts.every((t) => parseNumber(t) !== null)) return 'number';
  if (ts.every((t) => SIM.test(t) || NAO.test(t)) && ts.some((t) => !/^[01]$/.test(t))) return 'boolean';
  return 'string';
}

/**
 * Converte um valor para outro tipo de coluna (Mudar o tipo): devolve o valor convertido ou `null` quando não dá
 * (a célula fica como estava e a conversão avisa).
 */
export function convertValue(
  v: JsonValue,
  to: ColumnType,
  refs?: RefCatalog | null,
  lookup?: RefLookup | null,
): { ok: true; value: JsonValue | undefined } | { ok: false } {
  // o valor como a grade o escreve ("1,5", "sim", "a; b") lido como o tipo novo
  const r = parseCell(to, cellText('string', v), refs, lookup);
  return r.ok ? r : { ok: false };
}

// ---------------------------------------------------------------------------
// Tabela nova a partir de células (colar numa tabela vazia, importar .csv)
// ---------------------------------------------------------------------------

/** Nome de campo a partir de um cabeçalho (sem espaço sobrando; vazio = `coluna<N>`). */
export function fieldName(header: string, index: number): string {
  const t = header.trim().replace(/\s+/g, ' ');
  return t || `coluna${index + 1}`;
}

/** Torna `name` único em `taken` (`nome`, `nome 2`, `nome 3`…). */
export function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) {
    const n = `${name} ${i}`;
    if (!taken.has(n)) return n;
  }
}

/** Resultado de montar uma tabela a partir de células. */
export interface TableFromCells {
  /** Forma objeto por chave (a 1ª coluna = chave). */
  data: Record<string, Record<string, JsonValue>>;
  /** Colunas de dados inferidas dos TEXTOS (ordem da planilha). */
  columns: TableColumn[];
  /** Avisos (chaves repetidas renomeadas, vazias numeradas). */
  notes: string[];
}

/**
 * Planilha colada/importada → tabela: a 1ª linha é o CABEÇALHO (nomes das colunas), a 1ª coluna é a CHAVE de cada
 * linha; os tipos vêm dos textos (número, sim/não, texto). Chave vazia = `linha <N>`; repetida = `nome 2`.
 */
export function tableFromCells(cells: readonly (readonly string[])[]): TableFromCells {
  const notes: string[] = [];
  const header = cells[0] ?? [];
  const body = cells.slice(1).filter((r) => r.some((c) => c.trim() !== ''));
  const width = Math.max(header.length, ...body.map((r) => r.length), 1);
  const names: string[] = [];
  const takenNames = new Set<string>();
  for (let c = 1; c < width; c++) {
    const n = uniqueName(fieldName(header[c] ?? '', c), takenNames);
    takenNames.add(n);
    names.push(n);
  }
  const columns: TableColumn[] = names.map((name, i) => ({
    name,
    type: inferTextType(body.map((r) => r[i + 1] ?? '')),
  }));
  const data: Record<string, Record<string, JsonValue>> = {};
  const taken = new Set<string>();
  let renamed = 0;
  let numbered = 0;
  body.forEach((r, ri) => {
    let key = (r[0] ?? '').trim();
    if (!key) {
      key = `linha ${ri + 1}`;
      numbered++;
    }
    if (taken.has(key)) {
      key = uniqueName(key, taken);
      renamed++;
    }
    taken.add(key);
    const row: Record<string, JsonValue> = {};
    columns.forEach((col, ci) => {
      const p = parseCell(col.type, r[ci + 1] ?? '');
      if (p.ok && p.value !== undefined) row[col.name] = p.value;
    });
    data[key] = row;
  });
  if (renamed)
    notes.push(`${renamed} ${renamed === 1 ? 'chave repetida ganhou' : 'chaves repetidas ganharam'} um número.`);
  if (numbered)
    notes.push(`${numbered} ${numbered === 1 ? 'linha sem chave ficou' : 'linhas sem chave ficaram'} numerada(s).`);
  return { data, columns, notes };
}

/** As colunas de `columns` são reproduzidas pela inferência (nomes, ordem e tipos)? */
export function sameColumns(
  a: readonly Pick<TableColumn, 'name' | 'type'>[],
  b: readonly Pick<TableColumn, 'name' | 'type'>[],
): boolean {
  return a.length === b.length && a.every((c, i) => c.name === b[i]?.name && c.type === b[i]?.type);
}
