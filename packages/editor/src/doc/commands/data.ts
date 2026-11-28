/**
 * Comandos de DADOS (F6, L05 — PLANO_F6 L05; F6_DESENHO §D2.6 e §D5.2): Jogo › Dados — as TABELAS do projeto
 * (`project.tables` + `EditorDoc.data`, o JSON de `data/<arquivo>.json`) editadas como planilha. Cada comando = UMA
 * entrada de desfazer; a tabela precisa estar LIDA (`requireTable` — `io/doc-files.ts` `loadTables`).
 *
 * - **Forma do arquivo preservada** (objeto por chave ou lista com o campo-chave — `data/model.ts`): a grade nunca
 *   converte uma na outra. Na forma objeto as linhas ficam na ordem da gravação canônica (a chave em ordem
 *   alfabética), para a grade mostrar antes de salvar o que aparece depois de reabrir; na forma lista a ordem é a da
 *   lista (mover linhas vale).
 * - **Colunas tipadas** (`TableDef.columns`, inerte no jogo): inferidas dos valores quando a tabela não as declara e
 *   GRAVADAS só quando o autor mexe nelas e a inferência não reproduz o que ele quer (ordem, tipo de referência, coluna
 *   vazia) — `syncColumns`. Enquanto o editor não grava campo da F6 (`F6_ON_DISK`), essa gravação é recusada com a
 *   mensagem do Salvar (Ctrl+Z desfaz); editar células, linhas, renomear e colar em colunas que existem gravam já.
 *   Também enquanto `F6_ON_DISK` for falso, quando a ÚNICA diferença é a ORDEM (colar uma planilha, importar .csv,
 *   renomear uma coluna) as colunas não são escritas: ficam na ordem alfabética (a da gravação) e o aviso diz — senão
 *   o Salvar do projeto inteiro seria recusado só para guardar a ordem. Mover coluna é pedir a ordem: escreve.
 * - **Usos literais** (`data/uses.ts`): renomear tabela troca `table("id", …)`, as chaves das configurações dos
 *   minigames da engine (inclusive o PADRÃO — a chave passa a ser escrita) e o "Itens de" das listas; renomear coluna
 *   troca o 3º argumento literal de `table("id", k, "coluna")`; o que não dá para trocar (expressão montada, config de
 *   minigame de script) vai para o aviso. Excluir tabela usada é recusado (a recusa diz onde).
 *
 * PURO (`src/doc/`).
 */
import { castDraft, type Draft } from 'immer';
import { scriptsPending, scriptsUsingTable } from '../../code/exports.ts';
import { TABLE_ID_RE, type JsonValue, type TableColumn, type TableDef, type TableId } from '@vnbobo/format';
import {
  compareCanonical,
  convertValue,
  inferColumns,
  inferTextType,
  keyFieldOf,
  keyText,
  parseCell,
  refCatalog,
  refLookup,
  sameColumns,
  shapeOf,
  tableFromCells,
  tableView,
  uniqueName,
  COLUMN_TYPE_LABEL,
  type ColumnType,
  type TableShape,
  type TableView,
} from '../../data/model.ts';
import {
  moduleColumns,
  renameColumnInExpr,
  renameTableInExpr,
  slideMentionsTable,
  tableCalls,
  tableRenameVisitor,
  tableUses,
  type TableUse,
} from '../../data/uses.ts';
import { F6_ON_DISK } from '../../io/save.ts';
import { baseDoc, CommandError, defineCommand, requireTable, type ContractSamples } from '../command.ts';
import { isFullyLoaded, placeOf, sameJson, type EditorDoc } from '../model.ts';
import { rewriteDocExprSites } from './variables.ts';

type DraftDoc = Draft<EditorDoc>;
type Row = Record<string, JsonValue>;

/** Nome padrão das linhas novas sem chave. */
export const NEW_ROW_KEY = 'nova linha';

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

/** A definição e a vista da tabela no documento ANTES do comando (lida — senão recusa). */
function tableAt(draft: DraftDoc, id: TableId): { index: number; def: TableDef; view: TableView; data: JsonValue } {
  requireTable(draft, id);
  const base = baseDoc(draft);
  const index = base.project.tables.findIndex((t) => t.id === id);
  const def = base.project.tables[index] as TableDef;
  const data = base.data[id] as JsonValue;
  const view = tableView(def, data, refCatalog(base.project));
  if (view.problem) throw new CommandError(view.problem);
  return { index, def, view, data };
}

/** Problema de um ID de tabela novo (`null` = serve). */
export function tableIdProblem(
  project: Pick<EditorDoc['project'], 'tables'>,
  id: string,
  except?: TableId,
): string | null {
  const t = id.trim();
  if (!t) return 'Dê um nome à tabela.';
  if (!TABLE_ID_RE.test(t)) return 'Use só letras sem acento, números, "_" ou "-" (sem espaço).';
  if (project.tables.some((x) => x.id === t && x.id !== except)) return `Já existe a tabela "${t}".`;
  return null;
}

/** Problema de um nome de coluna novo (`null` = serve). */
export function columnNameProblem(
  view: Pick<TableView, 'columns' | 'keyField'>,
  name: string,
  except?: string,
): string | null {
  const t = name.trim();
  if (!t) return 'Dê um nome à coluna.';
  if (t === view.keyField && t !== except) return `"${t}" já é a coluna-chave.`;
  if (view.columns.some((c) => c.name === t && c.name !== except)) return `Já existe a coluna "${t}".`;
  return null;
}

/** As linhas de dados como objetos mutáveis (cópia rasa por linha), na ordem da grade. */
function rowsCopy(view: TableView): { key: string; values: Row }[] {
  return view.rows.map((r) => ({ key: r.key, values: { ...r.values } }));
}

/** Monta o JSON da tabela na MESMA forma (objeto: chaves em ordem canônica; lista: na ordem dada). */
function build(shape: TableShape, rows: readonly { key: string; values: Row }[]): JsonValue {
  if (shape === 'list') return rows.map((r) => r.values);
  const out: Record<string, Row> = {};
  for (const r of [...rows].sort((a, b) => compareCanonical(a.key, b.key))) out[r.key] = r.values;
  return out;
}

/** Colunas que a grade quer mostrar (as atuais, com a mudança do gesto). */
function columnsOf(view: TableView): TableColumn[] {
  return view.columns.map((c) => ({
    name: c.name,
    type: c.type,
    ...(c.description ? { description: c.description } : {}),
  }));
}

/** As mesmas colunas (nomes e tipos), em qualquer ordem? */
function sameColumnSet(
  a: readonly Pick<TableColumn, 'name' | 'type'>[],
  b: readonly Pick<TableColumn, 'name' | 'type'>[],
): boolean {
  const key = (c: Pick<TableColumn, 'name' | 'type'>): string => `${c.name}\u0000${c.type}`;
  const set = new Set(a.map(key));
  return a.length === b.length && b.every((c) => set.has(key(c)));
}

/**
 * Escrever `columns` SÓ pela ordem? Enquanto a gravação recusa os campos da F6 (`F6_ON_DISK` falso), não: a ordem
 * fica a alfabética (a que a inferência e a gravação dão) — o Salvar continua possível.
 */
function orderOnly(inferred: readonly TableColumn[], intended: readonly TableColumn[], keepOrder: boolean): boolean {
  return !F6_ON_DISK && !keepOrder && sameColumnSet(inferred, intended);
}

/** O aviso de quando a ordem pedida não foi guardada. */
export const ORDER_NOT_KEPT =
  'As colunas ficaram em ordem alfabética: esta versão do VNbobo ainda não grava a ordem das colunas (Mover coluna ' +
  'guarda a ordem, mas aí o projeto só poderá ser salvo numa versão mais nova).';

/**
 * Grava `data` e acerta a definição: `editDef` muda a definição (chave, nomes); `intended` = as colunas que a grade
 * quer mostrar — com colunas declaradas elas ficam = `intended` (a coluna-chave declarada, se havia, fica na frente);
 * sem, só são ESCRITAS se a inferência sobre os dados novos não reproduzir `intended` (nomes, ordem e tipos) — e, com
 * `F6_ON_DISK` falso, não pela ORDEM sozinha (`keepOrder` = o gesto é pedir a ordem: Mover coluna). Devolve `true`
 * quando a ordem pedida NÃO foi guardada (o comando avisa `ORDER_NOT_KEPT`).
 */
function writeTable(
  draft: DraftDoc,
  at: { index: number; def: TableDef; data: JsonValue },
  data: JsonValue,
  intended: TableColumn[] | null,
  editDef?: (def: TableDef) => TableDef,
  keepOrder = false,
): boolean {
  let reordered = false;
  const base = baseDoc(draft);
  if (data !== at.data) draft.data[at.def.id] = castDraft(data);
  let def: TableDef = editDef ? editDef({ ...at.def }) : at.def;
  if (intended) {
    const keyField = shapeOf(data) === 'list' ? keyFieldOf(def) : null;
    if (def.columns) {
      const keyCol = def.columns.find((c) => c.name === keyField);
      def = { ...def, columns: keyCol ? [keyCol, ...intended] : intended };
    } else {
      const inferred = inferColumns(def, data, refCatalog(base.project));
      if (!sameColumns(inferred, intended)) {
        if (orderOnly(inferred, intended, keepOrder)) reordered = true;
        else def = { ...def, columns: intended };
      }
    }
  }
  if (!sameJson(def, at.def)) draft.project.tables[at.index] = def;
  return reordered;
}

/** Texto curto de onde está um uso (slide N, regra do capítulo, minigame…), para os avisos. */
function useText(doc: EditorDoc, u: TableUse): string {
  if (u.slide) return `slide ${placeOf(doc.project, u.slide)?.number ?? '?'}`;
  if (u.kind === 'module') return `minigame ${u.module}`;
  if (u.kind === 'itemTable') return `lista ${u.variable}`;
  if (u.layout) return `layout ${u.layout}`;
  if (u.chapter) return `capítulo ${u.chapter}`;
  return 'projeto';
}

/** "slide 3, slide 9 e minigame shop" (até 6, depois "e mais N"). */
function placesText(doc: EditorDoc, uses: readonly TableUse[]): string {
  const names = [...new Set(uses.map((u) => useText(doc, u)))];
  const shown = names.slice(0, 6);
  const rest = names.length - shown.length;
  const list = shown.length <= 1 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} e ${shown[shown.length - 1]}`;
  return rest > 0 ? `${list} e mais ${rest}` : list;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------------------
// Tabelas
// ---------------------------------------------------------------------------

export interface CreateTableArgs {
  id: string;
  /** Forma do arquivo (padrão `object`: objeto por chave). */
  shape?: TableShape;
  /** Forma lista: o campo-chave (padrão `key`). */
  key?: string;
  description?: string;
  /** O conteúdo inicial (na forma escolhida). Padrão: vazio. */
  value?: JsonValue;
  /** Colunas declaradas (o Inventário da L08: nome, imagem). */
  columns?: TableColumn[];
  /** Planilha (colar/importar `.csv`): 1ª linha = cabeçalho, 1ª coluna = chave. Vence `value`/`columns`. */
  cells?: string[][];
}

/** **Nova Tabela** (Dados › Nova tabela; Importar .csv; o Inventário da L08 cria a de itens). */
export const createTable = defineCommand<CreateTableArgs>({
  id: 'data.createTable',
  label: 'Nova Tabela',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const id = args.id.trim();
    const problem = tableIdProblem(base.project, id);
    if (problem) throw new CommandError(problem);
    const file = `data/${id}.json`;
    if (base.project.tables.some((t) => t.file === file))
      throw new CommandError(`Outra tabela já grava em ${file}: escolha outro nome.`);
    let shape: TableShape = args.shape ?? 'object';
    let value: JsonValue = args.value ?? (shape === 'list' ? [] : {});
    let columns = args.columns;
    if (args.cells) {
      const t = tableFromCells(args.cells);
      shape = 'object';
      value = t.data;
      // a ordem da planilha é o que o autor quer ver: grava as colunas só se a inferência não a reproduz (e, enquanto
      // a gravação recusa os campos da F6, não só pela ordem — senão o projeto não poderia mais ser salvo)
      const inferred = inferColumns({}, value, refCatalog(base.project));
      if (sameColumns(inferred, t.columns)) columns = undefined;
      else if (orderOnly(inferred, t.columns, false)) {
        columns = undefined;
        ctx.warn(ORDER_NOT_KEPT);
      } else columns = t.columns;
      for (const n of t.notes) ctx.warn(n);
    }
    if (shapeOf(value) !== shape)
      throw new CommandError(
        shape === 'list'
          ? 'O conteúdo precisa ser uma lista de linhas.'
          : 'O conteúdo precisa ser um objeto por chave.',
      );
    if (columns) {
      const names = columns.map((c) => c.name);
      const dup = names.find((n, i) => names.indexOf(n) !== i);
      if (dup !== undefined) throw new CommandError(`Coluna repetida: ${dup}.`);
    }
    const def: TableDef = {
      id,
      file,
      ...(shape === 'list' && args.key && args.key !== 'key' ? { key: args.key } : {}),
      ...(args.description?.trim() ? { description: args.description.trim() } : {}),
      ...(columns?.length ? { columns } : {}),
    };
    draft.project.tables = [...draft.project.tables, def];
    draft.data[id] = castDraft(value);
  },
});

/** **Excluir tabela** — só sem uso (a recusa diz onde é usada; "pode citar" vira aviso). */
export const deleteTable = defineCommand<{ id: TableId }>({
  id: 'data.deleteTable',
  label: 'Excluir Tabela',
  apply(draft, { id }, ctx) {
    requireTable(draft, id);
    const base = baseDoc(draft);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para excluir a tabela.');
    // W17 (codigo-06): `table('id')` de um script também é uso
    const scripts = scriptsUsingTable(base, id);
    if (scripts.length)
      throw new CommandError(
        `A tabela "${id}" é usada ${scripts.length === 1 ? `pelo script ${scripts[0]}` : `por ${scripts.length} scripts (${scripts.join(', ')})`} (table("${id}")). Tire os usos antes de excluir.`,
      );
    const { uses, unsure } = tableUses(base, id);
    if (uses.length)
      throw new CommandError(
        `A tabela "${id}" é usada em ${plural(uses.length, 'lugar', 'lugares')} (${placesText(base, uses)}). ` +
          'Tire os usos antes de excluir.',
      );
    if (unsure.length)
      ctx.warn(
        `${plural(unsure.length, 'lugar monta', 'lugares montam')} o nome de uma tabela (${placesText(base, unsure)}): confira.`,
      );
    draft.project.tables = draft.project.tables.filter((t) => t.id !== id);
    delete draft.data[id];
    // (a interface lê os scripts antes — `DataWindow`; sem eles, o Excluir não sabe se um script cita a tabela)
    if (scriptsPending(base))
      ctx.warn(
        `Os scripts do projeto ainda não tinham sido lidos: confira se algum usa a tabela "${id}" (Ctrl+Z desfaz).`,
      );
  },
});

/**
 * **Renomear tabela** — o ID, o arquivo (`data/<novo>.json`, quando era o padrão) e os usos LITERAIS numa entrada; o
 * aviso diz quantos foram trocados e lista os que não deu para trocar.
 */
export const renameTable = defineCommand<{ from: TableId; to: string }>({
  id: 'data.renameTable',
  label: 'Renomear Tabela',
  apply(draft, { from, to: raw }, ctx) {
    requireTable(draft, from);
    const base = baseDoc(draft);
    const to = raw.trim();
    if (to === from) return;
    const problem = tableIdProblem(base.project, to, from);
    if (problem) throw new CommandError(problem);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para renomear a tabela.');
    const index = base.project.tables.findIndex((t) => t.id === from);
    const def = base.project.tables[index] as TableDef;
    const file = def.file === `data/${from}.json` ? `data/${to}.json` : def.file;
    if (base.project.tables.some((t) => t.id !== from && t.file === file))
      throw new CommandError(`Outra tabela já grava em ${file}: escolha outro nome.`);
    const { uses, unsure } = tableUses(base, from);
    // a definição e o conteúdo
    draft.project.tables[index] = { ...def, id: to, file };
    draft.data[to] = castDraft(base.data[from] as JsonValue);
    delete draft.data[from];
    // expressões `table("from", …)`
    const exprs = uses.filter((u) => u.kind === 'expr').length;
    rewriteDocExprSites(
      draft,
      base,
      tableRenameVisitor((e) => renameTableInExpr(e, from, to)),
      (s) => slideMentionsTable(s, from),
    );
    // configurações dos minigames (o padrão passa a ser escrito)
    let defaults = 0;
    const modules = uses.filter((u) => u.kind === 'module');
    if (modules.length) {
      draft.project.modules = (base.project.modules ?? []).map((m) => {
        const mine = modules.filter((u) => u.module === m.id);
        if (!mine.length) return m;
        const config = { ...(m.config ?? {}) };
        for (const u of mine) {
          if (!u.explicit) defaults++;
          config[u.configKey as string] = to;
        }
        return { ...m, config };
      });
    }
    // "Itens de" das listas
    const lists = uses.filter((u) => u.kind === 'itemTable');
    if (lists.length)
      draft.project.variables = base.project.variables.map((v) => (v.itemTable === from ? { ...v, itemTable: to } : v));
    const done = [
      ...(exprs ? [plural(exprs, 'expressão', 'expressões')] : []),
      ...(modules.length
        ? [
            `${plural(modules.length, 'minigame', 'minigames')}` +
              (defaults ? ` (${defaults} com o nome agora escrito na configuração)` : ''),
          ]
        : []),
      ...(lists.length ? [plural(lists.length, 'lista', 'listas')] : []),
    ];
    if (done.length) ctx.warn(`Tabela "${from}" agora é "${to}": trocado em ${done.join(', ')}.`);
    if (unsure.length)
      ctx.warn(
        `Não deu para trocar ${plural(unsure.length, 'lugar que monta', 'lugares que montam')} o nome da tabela ` +
          `(${placesText(base, unsure)}): confira à mão.`,
      );
  },
});

/** Descrição da tabela (o que ela guarda). */
export const setTableDescription = defineCommand<{ id: TableId; description: string }>({
  id: 'data.setDescription',
  label: 'Descrição da Tabela',
  apply(draft, { id, description }) {
    const at = tableAt(draft, id);
    const d = description.trim();
    const next: TableDef = { ...at.def };
    if (d) next.description = d;
    else delete next.description;
    if (!sameJson(next, at.def)) draft.project.tables[at.index] = next;
  },
});

// ---------------------------------------------------------------------------
// Células e linhas
// ---------------------------------------------------------------------------

/** Uma célula a escrever: `column: null` = a CHAVE da linha; `value: null` = esvaziar. */
export interface CellWrite {
  row: number;
  column: string | null;
  value: JsonValue | null;
}

/** Quantas chamadas `table("t", "<chave>", …)` citam a chave (o aviso de trocar a chave de uma linha). */
function keyLiteralUses(doc: EditorDoc, table: TableId, key: string): number {
  let n = 0;
  for (const u of tableUses(doc, table).uses)
    if (u.expr) for (const c of tableCalls(u.expr)) if (c.args[0]?.literal === table && c.args[1]?.literal === key) n++;
  return n;
}

/**
 * **Editar células** (digitar, colar por cima, apagar uma faixa): todas numa entrada. Trocar a CHAVE de uma linha
 * recusa vazia ou repetida e avisa quantas expressões ainda citam a chave antiga (não troca — é dado digitado).
 */
export const setCells = defineCommand<{ table: TableId; cells: CellWrite[] }>({
  id: 'data.setCells',
  label: (a) => (a.cells.length === 1 ? 'Editar célula' : 'Editar células'),
  apply(draft, { table, cells }, ctx) {
    const at = tableAt(draft, table);
    const { view } = at;
    const known = new Set(view.columns.map((c) => c.name));
    for (const c of cells) {
      if (!Number.isInteger(c.row) || c.row < 0 || c.row >= view.rows.length)
        throw new CommandError(`A linha ${c.row + 1} não existe na tabela ${table}.`);
      if (c.column !== null && !known.has(c.column) && c.column !== view.keyField)
        throw new CommandError(`A coluna "${c.column}" não existe na tabela ${table}.`);
    }
    const keyWrites = cells.filter((c) => c.column === null || c.column === view.keyField);
    const rows = rowsCopy(view);
    // chaves novas: nem vazias nem repetidas (considerando todas as trocas do gesto)
    if (keyWrites.length) {
      for (const c of keyWrites) {
        const k = keyText(c.value ?? undefined).trim();
        if (!k) throw new CommandError('A chave de uma linha não pode ficar vazia.');
        rows[c.row]!.key = k;
      }
      const seen = new Set<string>();
      for (const r of rows) {
        if (seen.has(r.key)) throw new CommandError(`Já existe uma linha com a chave "${r.key}".`);
        seen.add(r.key);
      }
    }
    for (const c of cells) {
      const r = rows[c.row]!;
      if (c.column === null || c.column === view.keyField) {
        if (view.keyField) r.values[view.keyField] = r.key;
        continue;
      }
      if (c.value === null) delete r.values[c.column];
      else r.values[c.column] = c.value;
    }
    const renamedKeys = keyWrites.filter((c) => view.rows[c.row]!.key !== rows[c.row]!.key);
    if (view.shape === 'object' && renamedKeys.length) {
      writeTable(draft, at, build('object', rows), null);
    } else {
      // célula a célula no rascunho (patch pequeno: a tabela de 66 cartas não é trocada inteira)
      const target = draft.data[table] as unknown as Record<string | number, Row>;
      for (const c of cells) {
        const slot = view.shape === 'list' ? c.row : view.rows[c.row]!.key;
        const row = target[slot] as Row;
        const name = c.column === null ? (view.keyField as string) : c.column;
        const v = rows[c.row]!.values[name];
        if (v === undefined) {
          if (name in row) delete row[name];
        } else if (!sameJson(row[name], v)) row[name] = castDraft(v);
      }
    }
    const base = baseDoc(draft);
    for (const c of renamedKeys) {
      const old = view.rows[c.row]!.key;
      const n = keyLiteralUses(base, table, old);
      if (n)
        ctx.warn(
          `${plural(n, 'expressão ainda cita', 'expressões ainda citam')} a chave antiga "${old}": troque à mão.`,
        );
    }
  },
});

/** Chave nova livre (`nova linha`, `nova linha 2`…). */
function freeKey(taken: Set<string>, wanted?: string): string {
  const k = uniqueName(wanted?.trim() || NEW_ROW_KEY, taken);
  taken.add(k);
  return k;
}

/**
 * **Inserir linhas** em `at` (forma lista; na forma objeto a linha entra no lugar da chave em ordem alfabética). Chave
 * dada repetida = recusa; sem chave = `nova linha` numerada.
 */
export const insertRows = defineCommand<{
  table: TableId;
  at?: number;
  rows?: { key?: string; values?: Row }[];
  count?: number;
}>({
  id: 'data.insertRows',
  label: (a) => ((a.rows?.length ?? a.count ?? 1) === 1 ? 'Inserir Linha' : 'Inserir Linhas'),
  apply(draft, { table, at, rows: given, count }) {
    const t = tableAt(draft, table);
    const rows = rowsCopy(t.view);
    const taken = new Set(rows.map((r) => r.key));
    const items: { key?: string; values?: Row }[] =
      given ?? Array.from({ length: Math.max(1, count ?? 1) }, () => ({}));
    const fresh = items.map((it) => {
      if (it.key !== undefined && it.key.trim() && taken.has(it.key.trim()))
        throw new CommandError(`Já existe uma linha com a chave "${it.key.trim()}".`);
      const key = freeKey(taken, it.key);
      const values: Row = { ...(it.values ?? {}) };
      if (t.view.keyField) values[t.view.keyField] = key;
      return { key, values };
    });
    const pos = Math.max(0, Math.min(rows.length, at ?? rows.length));
    const next = [...rows.slice(0, pos), ...fresh, ...rows.slice(pos)];
    writeTable(draft, t, build(t.view.shape, next), null);
  },
});

/** **Excluir linhas** (pelos números da grade). */
export const deleteRows = defineCommand<{ table: TableId; rows: number[] }>({
  id: 'data.deleteRows',
  label: (a) => (a.rows.length === 1 ? 'Excluir Linha' : 'Excluir Linhas'),
  apply(draft, { table, rows: which }) {
    const t = tableAt(draft, table);
    const drop = new Set(which.filter((i) => Number.isInteger(i) && i >= 0 && i < t.view.rows.length));
    if (!drop.size) return;
    const next = rowsCopy(t.view).filter((_, i) => !drop.has(i));
    writeTable(draft, t, build(t.view.shape, next), null);
  },
});

/** **Mover linhas** (só na forma lista — na forma objeto a ordem é a da chave, como o arquivo grava). */
export const moveRows = defineCommand<{ table: TableId; rows: number[]; to: number }>({
  id: 'data.moveRows',
  label: (a) => (a.rows.length === 1 ? 'Mover Linha' : 'Mover Linhas'),
  apply(draft, { table, rows: which, to }) {
    const t = tableAt(draft, table);
    if (t.view.shape !== 'list')
      throw new CommandError(
        'Nesta tabela as linhas ficam em ordem alfabética da chave (é assim que o arquivo grava).',
      );
    const rows = rowsCopy(t.view);
    const pick = new Set(which.filter((i) => i >= 0 && i < rows.length));
    if (!pick.size) return;
    const moving = rows.filter((_, i) => pick.has(i));
    const rest = rows.filter((_, i) => !pick.has(i));
    const before = rows.slice(0, Math.max(0, Math.min(rows.length, to))).filter((_, i) => !pick.has(i)).length;
    const next = [...rest.slice(0, before), ...moving, ...rest.slice(before)];
    if (next.every((r, i) => r === rows[i])) return;
    writeTable(draft, t, build('list', next), null);
  },
});

// ---------------------------------------------------------------------------
// Colunas
// ---------------------------------------------------------------------------

/** **Inserir coluna** (vazia; com colunas inferidas ela só aparece com valores — então `columns` passa a existir). */
export const addColumn = defineCommand<{ table: TableId; name: string; type?: ColumnType; at?: number }>({
  id: 'data.addColumn',
  label: 'Inserir Coluna',
  apply(draft, { table, name, type, at }) {
    const t = tableAt(draft, table);
    const n = name.trim();
    const problem = columnNameProblem(t.view, n);
    if (problem) throw new CommandError(problem);
    const cols = columnsOf(t.view);
    const pos = Math.max(0, Math.min(cols.length, at ?? cols.length));
    const intended = [...cols.slice(0, pos), { name: n, type: type ?? 'string' }, ...cols.slice(pos)];
    writeTable(draft, t, t.data, intended);
  },
});

/** **Excluir coluna** (o campo sai de todas as linhas). Avisa se um minigame lê a coluna pelo nome. */
export const deleteColumn = defineCommand<{ table: TableId; name: string }>({
  id: 'data.deleteColumn',
  label: 'Excluir Coluna',
  apply(draft, { table, name }, ctx) {
    const t = tableAt(draft, table);
    if (name === t.view.keyField) throw new CommandError('A coluna-chave não se exclui (troque a chave antes).');
    if (!t.view.columns.some((c) => c.name === name)) throw new CommandError(`A coluna "${name}" não existe.`);
    const rows = rowsCopy(t.view);
    for (const r of rows) delete r.values[name];
    writeTable(
      draft,
      t,
      build(t.view.shape, rows),
      columnsOf(t.view).filter((c) => c.name !== name),
    );
    for (const m of moduleColumns(baseDoc(draft).project, table))
      if (m.columns.includes(name))
        ctx.warn(`O minigame "${m.module}" lê a coluna "${name}": ele pode parar de funcionar.`);
  },
});

/**
 * **Renomear coluna** — o campo em todas as linhas e os usos `table("tabela", k, "coluna")` com os dois literais;
 * avisa o que não deu para trocar e se um minigame da engine lê a coluna pelo nome.
 */
export const renameColumn = defineCommand<{ table: TableId; from: string; to: string }>({
  id: 'data.renameColumn',
  label: 'Renomear Coluna',
  apply(draft, { table, from, to: raw }, ctx) {
    const t = tableAt(draft, table);
    const to = raw.trim();
    if (to === from) return;
    const isKey = from === t.view.keyField;
    if (!isKey && !t.view.columns.some((c) => c.name === from))
      throw new CommandError(`A coluna "${from}" não existe.`);
    const problem = columnNameProblem(t.view, to, from);
    if (problem) throw new CommandError(problem);
    const base = baseDoc(draft);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para renomear a coluna.');
    const rows = rowsCopy(t.view);
    for (const r of rows) {
      if (!(from in r.values)) continue;
      const out: Row = {};
      for (const [k, v] of Object.entries(r.values)) out[k === from ? to : k] = v;
      r.values = out;
    }
    const renameCol = (cols: readonly TableColumn[]): TableColumn[] =>
      cols.map((c) => (c.name === from ? { ...c, name: to } : c));
    const reordered = writeTable(
      draft,
      t,
      build(t.view.shape, rows),
      isKey ? null : renameCol(columnsOf(t.view)),
      (def) => {
        // a coluna-chave da forma lista: o campo `key` da definição (`key` é o padrão — fica sem o campo)
        if (isKey) {
          if (to === 'key') delete def.key;
          else def.key = to;
        }
        if (def.columns) def.columns = renameCol(def.columns);
        return def;
      },
    );
    if (reordered)
      ctx.warn(`A coluna "${to}" foi para o lugar dela na ordem alfabética (a ordem das colunas ainda não é gravada).`);
    // usos literais
    let unsure = 0;
    let changed = 0;
    const { uses, unsure: maybe } = tableUses(base, table);
    // montadas: `table(x, …)` (pode ser esta tabela) — configurações de minigame dizem tabelas, não colunas
    unsure += maybe.filter((u) => u.kind === 'expr').length;
    for (const u of uses) {
      if (u.kind !== 'expr' || !u.expr) continue;
      for (const c of tableCalls(u.expr)) {
        if (c.args[0]?.literal !== table) continue;
        if (c.args[2]?.literal === from) changed++;
        else if (c.args[2] && c.args[2].literal === null) unsure++;
      }
    }
    if (changed)
      rewriteDocExprSites(
        draft,
        base,
        tableRenameVisitor((e) => renameColumnInExpr(e, table, from, to)),
        (s) => slideMentionsTable(s, from),
      );
    if (changed)
      ctx.warn(`Coluna "${from}" agora é "${to}": trocada em ${plural(changed, 'expressão', 'expressões')}.`);
    if (unsure)
      ctx.warn(
        `Não deu para trocar ${plural(unsure, 'expressão que monta', 'expressões que montam')} o nome da ` +
          'tabela ou da coluna: confira à mão.',
      );
    for (const m of moduleColumns(base.project, table))
      if (m.columns.includes(from))
        ctx.warn(`O minigame "${m.module}" lê a coluna "${from}" pelo nome: ele pode parar de funcionar.`);
  },
});

/** **Mover coluna** (a ordem da grade; grava as colunas da tabela). */
export const moveColumn = defineCommand<{ table: TableId; name: string; to: number }>({
  id: 'data.moveColumn',
  label: 'Mover Coluna',
  apply(draft, { table, name, to }) {
    const t = tableAt(draft, table);
    const cols = columnsOf(t.view);
    const i = cols.findIndex((c) => c.name === name);
    if (i < 0) throw new CommandError(`A coluna "${name}" não existe.`);
    const moving = cols[i]!;
    const rest = cols.filter((_, j) => j !== i);
    const pos = Math.max(0, Math.min(rest.length, to));
    const intended = [...rest.slice(0, pos), moving, ...rest.slice(pos)];
    if (intended.every((c, j) => c === cols[j])) return;
    writeTable(draft, t, t.data, intended, undefined, true);
  },
});

/**
 * **Tipo da coluna** — converte os valores que dá ("12" → 12, "sim" → sim) e avisa quantas células ficaram como
 * estavam (marcadas na grade).
 */
export const setColumnType = defineCommand<{ table: TableId; name: string; type: ColumnType }>({
  id: 'data.setColumnType',
  label: 'Tipo da Coluna',
  apply(draft, { table, name, type }, ctx) {
    const t = tableAt(draft, table);
    const col = t.view.columns.find((c) => c.name === name);
    if (!col) throw new CommandError(`A coluna "${name}" não existe.`);
    if (col.type === type && col.declared) return;
    const base = baseDoc(draft);
    const refs = refCatalog(base.project);
    const lookup = refLookup(base);
    const rows = rowsCopy(t.view);
    let failed = 0;
    for (const r of rows) {
      const v = r.values[name];
      if (v === undefined || v === null) continue;
      const c = convertValue(v, type, refs, lookup);
      if (!c.ok) failed++;
      else if (c.value === undefined) delete r.values[name];
      else r.values[name] = c.value;
    }
    const intended = columnsOf(t.view).map((c) => (c.name === name ? { ...c, type } : c));
    writeTable(draft, t, build(t.view.shape, rows), intended);
    if (failed)
      ctx.warn(
        `${plural(failed, 'célula não virou', 'células não viraram')} ${COLUMN_TYPE_LABEL[type].toLowerCase()} ` +
          '(ficaram como estavam, marcadas em vermelho).',
      );
  },
});

/** **Usar como chave** (forma lista): a coluna escolhida passa a identificar as linhas (valores únicos e cheios). */
export const setKeyField = defineCommand<{ table: TableId; field: string }>({
  id: 'data.setKeyField',
  label: 'Usar como Chave',
  apply(draft, { table, field }) {
    const t = tableAt(draft, table);
    if (t.view.shape !== 'list')
      throw new CommandError('Nesta tabela a chave é o nome de cada linha (a 1ª coluna): edite-a direto.');
    if (field === t.view.keyField) return;
    if (!t.view.columns.some((c) => c.name === field)) throw new CommandError(`A coluna "${field}" não existe.`);
    const seen = new Set<string>();
    for (const r of t.view.rows) {
      const k = keyText(r.values[field]).trim();
      if (!k) throw new CommandError(`A linha "${r.key}" não tem ${field}: a chave não pode ficar vazia.`);
      if (seen.has(k)) throw new CommandError(`"${k}" aparece em mais de uma linha: a chave precisa ser única.`);
      seen.add(k);
    }
    const next: TableDef = { ...t.def };
    if (field === 'key') delete next.key;
    else next.key = field;
    draft.project.tables[t.index] = next;
  },
});

// ---------------------------------------------------------------------------
// Colar
// ---------------------------------------------------------------------------

export interface PasteArgs {
  table: TableId;
  /** Linha de destino (0 = a 1ª linha de dados). */
  row: number;
  /** Coluna de destino da GRADE: 0 = a chave; 1… = as colunas de dados na ordem da grade. */
  col: number;
  cells: string[][];
}

/**
 * **Colar** (Ctrl+V de uma planilha) — UMA entrada:
 * - tabela VAZIA (sem linhas nem colunas): a 1ª linha colada é o CABEÇALHO e a 1ª coluna a CHAVE (tipos pelos
 *   textos — número, sim/não, texto);
 * - senão, a partir da célula: escreve por cima conforme o tipo de cada coluna (texto que não combina fica como
 *   texto, marcado), cria as linhas que faltarem (chave da coluna 0 colada, ou `nova linha`) e as colunas que
 *   faltarem (`coluna<N>`, tipo pelos textos).
 */
export const pasteCells = defineCommand<PasteArgs>({
  id: 'data.paste',
  label: 'Colar',
  apply(draft, { table, row, col, cells }, ctx) {
    const t = tableAt(draft, table);
    const { view } = t;
    const grid = cells.filter((r, i) => i < cells.length - 1 || r.some((c) => c !== ''));
    if (!grid.length) return;
    const base = baseDoc(draft);
    const refs = refCatalog(base.project);
    const lookup = refLookup(base);
    // --- tabela vazia: planilha inteira com cabeçalho ------------------------------------------------------
    if (!view.rows.length && !view.columns.length && row === 0 && col === 0) {
      const made = tableFromCells(grid);
      const rows = Object.entries(made.data).map(([key, values]) => ({
        key,
        values: view.keyField ? { [view.keyField]: key, ...values } : values,
      }));
      if (writeTable(draft, t, build(view.shape, rows), made.columns)) ctx.warn(ORDER_NOT_KEPT);
      for (const n of made.notes) ctx.warn(n);
      return;
    }
    // --- por cima, a partir da célula ----------------------------------------------------------------------
    const cols = columnsOf(view);
    const width = Math.max(...grid.map((r) => r.length));
    // colunas novas à direita
    const extra = col + width - 1 - cols.length;
    const taken = new Set([...cols.map((c) => c.name), ...(view.keyField ? [view.keyField] : [])]);
    for (let k = 0; k < extra; k++) {
      const gi = cols.length + 1; // índice da grade da coluna nova (0 = a chave)
      const texts = grid.map((r) => r[gi - col] ?? '');
      // o nome pela posição que o autor vê (a chave é a 1ª coluna)
      const name = uniqueName(`coluna${gi + 1}`, taken);
      taken.add(name);
      cols.push({ name, type: inferTextType(texts) });
    }
    const rows = rowsCopy(view);
    const keys = new Set(rows.map((r) => r.key));
    let mismatched = 0;
    grid.forEach((cellsRow, ri) => {
      const target = row + ri;
      if (target >= rows.length) {
        const wanted = col === 0 ? (cellsRow[0] ?? '').trim() : '';
        const key = freeKey(keys, wanted);
        rows.push({ key, values: view.keyField ? { [view.keyField]: key } : {} });
      }
      const r = rows[target]!;
      cellsRow.forEach((text, ci) => {
        const gi = col + ci;
        if (gi === 0) {
          const k = text.trim();
          if (!k || k === r.key) return;
          if (keys.has(k)) throw new CommandError(`Já existe uma linha com a chave "${k}".`);
          keys.delete(r.key);
          keys.add(k);
          r.key = k;
          if (view.keyField) r.values[view.keyField] = k;
          return;
        }
        const c = cols[gi - 1];
        if (!c) return;
        const p = parseCell(c.type, text, refs, lookup);
        if (p.ok) {
          if (p.value === undefined) delete r.values[c.name];
          else r.values[c.name] = p.value;
        } else {
          mismatched++;
          r.values[c.name] = text;
        }
      });
    });
    if (writeTable(draft, t, build(view.shape, rows), extra > 0 ? cols : null)) ctx.warn(ORDER_NOT_KEPT);
    if (mismatched)
      ctx.warn(
        `${plural(mismatched, 'célula colada não combina', 'células coladas não combinam')} com o tipo da coluna ` +
          '(ficaram como texto, marcadas em vermelho).',
      );
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  // o projeto sintético do contrato não tem tabela: criar é o que dá para rodar nele; o resto tem teste próprio
  // (test/data-commands.test.ts — válido + integridade + desfazer igual, comando a comando)
  'data.createTable': () => [
    { id: 'itens', value: { chave: { nome: 'Chave' } } },
    { id: 'loja', shape: 'list', key: 'name', value: [{ name: 'Maçã', price: 5 }] },
    {
      id: 'planilha',
      cells: [
        ['Nome', 'Preço'],
        ['Espada', '10'],
        ['Escudo', '8,5'],
      ],
    },
  ],
  'data.deleteTable': 'skip',
  'data.renameTable': 'skip',
  'data.setDescription': 'skip',
  'data.setCells': 'skip',
  'data.insertRows': 'skip',
  'data.deleteRows': 'skip',
  'data.moveRows': 'skip',
  'data.addColumn': 'skip',
  'data.deleteColumn': 'skip',
  'data.renameColumn': 'skip',
  'data.moveColumn': 'skip',
  'data.setColumnType': 'skip',
  'data.setKeyField': 'skip',
  'data.paste': 'skip',
};
