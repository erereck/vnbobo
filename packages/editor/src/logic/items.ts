/**
 * ITENS de uma lista (inventário) para o SELETOR DE ITENS (dono: L06 — PLANO_F6 L06 marco 1; F6_DESENHO §D2.6):
 * "Dar item", "Tirar item" e "tem o item" escolhem o item numa lista — NUNCA aspas digitadas.
 *
 * - Lista com `itemTable` (o Inventário da L08 grava): os itens são as CHAVES da tabela, com o nome (coluna
 *   `nome`/`name`/`titulo`, ou a 1ª coluna de texto) e a imagem (a 1ª coluna `asset` das `columns`, ou um campo
 *   `imagem`/`image` com um ID de asset) — a tabela é lida sob demanda (`io/doc-files.ts` `loadTables`; enquanto não
 *   chega, `loaded: false`).
 * - Sem tabela: os itens JÁ usados no projeto para aquela lista (os literais de `giveItem`/`removeItem` e de
 *   `has(lista, "…")` nos slides carregados, nas Regras do Capítulo e nos layouts) + "Novo item…" na interface.
 *
 * O valor gravado é a EXPRESSÃO do item (`"chave"`, com aspas — o formato guarda expressão); a interface só mostra o
 * nome. PURO (sem DOM).
 */
import {
  forEachAction,
  forEachChapterAction,
  forEachExprSite,
  tableRows,
  tryParseExpr,
  type Action,
  type AssetId,
  type ExprAst,
  type JsonValue,
  type TableDef,
  type TableId,
  type VariableDef,
} from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';

/** Um item que o seletor oferece. */
export interface ItemChoice {
  /** Chave do item (o que vai entre aspas na expressão). */
  readonly key: string;
  /** Nome mostrado. */
  readonly label: string;
  /** Imagem (miniatura), quando a tabela tem. */
  readonly image?: AssetId;
}

export interface ItemChoices {
  readonly items: readonly ItemChoice[];
  /** Tabela de itens da lista (`itemTable`), ou `null`. */
  readonly table: TableId | null;
  /** A tabela está lida no documento (sem tabela: sempre `true`). */
  readonly loaded: boolean;
}

const HEX16 = /^[0-9a-f]{16}$/;
const NAME_FIELDS = ['nome', 'name', 'titulo', 'título', 'title', 'label', 'rotulo', 'rótulo'];
const IMAGE_FIELDS = ['imagem', 'image', 'img', 'icone', 'ícone', 'icon'];

/** A variável lista `name` (ou `null`). */
export function listVariable(doc: EditorDoc, name: string): VariableDef | null {
  const v = doc.project.variables.find((x) => x.name === name);
  return v && v.type === 'list' ? v : null;
}

/** Literal de texto de uma expressão de item (`"chave"` → `chave`), ou `null` (expressão calculada). */
export function itemKeyOf(expr: string): string | null {
  const r = tryParseExpr(expr);
  return r.ok && r.ast.k === 'str' ? r.ast.v : null;
}

/** A expressão gravada para um item escolhido (`chave` → `"chave"`). */
export function itemExpr(key: string): string {
  return JSON.stringify(key);
}

/** Linhas de uma tabela lida: chave → campos. */
function rowsOf(def: TableDef, data: JsonValue): { key: string; row: Record<string, JsonValue> }[] {
  try {
    return tableRows(def, data);
  } catch {
    return [];
  }
}

/** O campo do nome e o da imagem de uma tabela de itens (pelas `columns` ou pelos nomes de campo comuns). */
function itemFields(
  def: TableDef,
  rows: readonly { row: Record<string, JsonValue> }[],
): { name?: string; image?: string } {
  const cols = def.columns ?? [];
  const image =
    cols.find((c) => c.type === 'asset')?.name ??
    IMAGE_FIELDS.find((f) => rows.some((r) => typeof r.row[f] === 'string' && HEX16.test(r.row[f] as string)));
  const name =
    cols.find((c) => c.type === 'string' && NAME_FIELDS.includes(c.name.toLowerCase()))?.name ??
    NAME_FIELDS.find((f) => rows.some((r) => typeof r.row[f] === 'string')) ??
    cols.find((c) => c.type === 'string')?.name;
  return { ...(name ? { name } : {}), ...(image ? { image } : {}) };
}

const usedMemo = new WeakMap<object, WeakMap<object, Map<string, string[]>>>();

/**
 * Itens JÁ usados no projeto para a lista (literais de `giveItem`/`removeItem` e de `has(lista, "…")`). Memoizado
 * pelas referências de `doc.slides` e `doc.project` (o SUB tem 2.473 slides).
 */
export function usedItems(doc: EditorDoc, list: string): string[] {
  let byProject = usedMemo.get(doc.slides);
  if (!byProject) usedMemo.set(doc.slides, (byProject = new WeakMap()));
  let byList = byProject.get(doc.project);
  if (!byList) byProject.set(doc.project, (byList = new Map()));
  const hit = byList.get(list);
  if (hit) return hit;
  const found = scanUsedItems(doc, list);
  byList.set(list, found);
  return found;
}

function scanUsedItems(doc: EditorDoc, list: string): string[] {
  const out = new Set<string>();
  const fromAction = (a: Action): void => {
    if ((a.do === 'giveItem' || a.do === 'removeItem') && a.list === list) {
      const k = itemKeyOf(a.item);
      if (k !== null) out.add(k);
    }
  };
  const fromAst = (n: ExprAst): void => {
    if (n.k === 'call') {
      if (n.name === 'has' && n.args[0]?.k === 'id' && n.args[0].name === list && n.args[1]?.k === 'str')
        out.add(n.args[1].v);
      n.args.forEach(fromAst);
    } else if (n.k === 'list') n.items.forEach(fromAst);
    else if (n.k === 'un') fromAst(n.arg);
    else if (n.k === 'bin' || n.k === 'and' || n.k === 'or') {
      fromAst(n.l);
      fromAst(n.r);
    } else if (n.k === 'cond') {
      fromAst(n.c);
      fromAst(n.t);
      fromAst(n.f);
    }
  };
  const visitExpr = (source: string, kind: 'expr' | 'template' | 'varName'): void => {
    if (kind !== 'expr' || !source.includes('has')) return;
    const r = tryParseExpr(source);
    if (r.ok) fromAst(r.ast);
  };
  for (const s of Object.values(doc.slides)) {
    forEachAction(s, fromAction);
    forEachExprSite(s, visitExpr);
  }
  for (const c of doc.project.chapters) forEachChapterAction(c, fromAction);
  forEachExprSite(doc.project, visitExpr);
  return [...out].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

/** Os itens que o seletor oferece para a lista `list`. */
export function itemChoices(doc: EditorDoc, list: string): ItemChoices {
  const v = listVariable(doc, list);
  const tableId = v?.itemTable ?? null;
  const def = tableId ? doc.project.tables.find((t) => t.id === tableId) : undefined;
  if (tableId && def) {
    const data = doc.data[tableId];
    if (data === undefined) return { items: [], table: tableId, loaded: false };
    const rows = rowsOf(def, data);
    const f = itemFields(def, rows);
    const items = rows.map(({ key, row }): ItemChoice => {
      const label =
        f.name && typeof row[f.name] === 'string' && (row[f.name] as string).trim() ? (row[f.name] as string) : key;
      const img = f.image ? row[f.image] : undefined;
      return { key, label, ...(typeof img === 'string' && HEX16.test(img) ? { image: img } : {}) };
    });
    return { items, table: tableId, loaded: true };
  }
  return { items: usedItems(doc, list).map((key) => ({ key, label: key })), table: null, loaded: true };
}

/** Nome de um item para as frases (o da tabela, se lida; senão a chave). */
export function itemLabel(doc: EditorDoc, list: string, key: string): string {
  const v = listVariable(doc, list);
  if (v?.itemTable && doc.data[v.itemTable] !== undefined) {
    const found = itemChoices(doc, list).items.find((i) => i.key === key);
    if (found) return found.label;
  }
  return key;
}
