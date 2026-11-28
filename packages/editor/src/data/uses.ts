/**
 * USOS de uma TABELA (F6, L05 — F6_DESENHO §D5.2 "Usos da tabela"): onde o projeto cita a tabela por nome, para a
 * lista "Usos", a recusa do Excluir e o Renomear tabela/coluna que troca os usos LITERAIS:
 *
 * - expressões `table("<tabela>", <chave>, "<coluna>")` em TODO lugar do `forEachExprSite` (ações, condições,
 *   rótulos `{…}`, barras, `imageExpr`, regras…) — 1º argumento literal = uso certo; 1º argumento MONTADO (variável,
 *   conta) = "pode citar" (listado, não trocado);
 * - configurações dos minigames da engine que dizem a tabela (`cardTable: "cartas"`, `table: "loja"`…) — inclusive o
 *   PADRÃO quando a chave falta na configuração (o `deck` do SUB lê a "loja" sem escrever `shopTable`): renomear
 *   ESCREVE a chave com o nome novo; minigame de script/desconhecido com o nome num texto da configuração = "pode
 *   citar";
 * - variáveis lista com "Itens de" (`itemTable`, F6);
 * - `params` de minigame/desafio de um slide com o nome = "pode citar".
 *
 * As chaves e colunas que cada minigame da engine lê estão em `MODULE_TABLES` (conferidas por teste contra os padrões
 * de `@vnbobo/modules` — o registro não exporta as configurações).
 *
 * PURO (sem DOM).
 */
import {
  forEachExprSite,
  tokenizeExpr,
  tryParseExpr,
  type ChapterId,
  type ExprSiteVisitor,
  type JsonValue,
  type LayoutId,
  type ObjectId,
  type Project,
  type Slide,
  type SlideId,
  type TableId,
} from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { templateExprs, usePlace } from '../doc/commands/variables.ts';

// ---------------------------------------------------------------------------
// Minigames da engine: chaves de configuração que dizem tabelas
// ---------------------------------------------------------------------------

/** Uma chave de configuração de minigame que diz uma tabela, o padrão e as colunas que o minigame lê. */
export interface ModuleTableKey {
  readonly key: string;
  /** O nome usado quando a configuração não tem a chave. */
  readonly default: string;
  /** O que a tabela é para o minigame (pt-BR). */
  readonly label: string;
  /** Colunas lidas PELO NOME (renomear uma delas quebra o minigame). */
  readonly columns: readonly string[];
}

const CARDS: ModuleTableKey = {
  key: 'cardTable',
  default: 'cartas',
  label: 'tabela das cartas',
  columns: ['Tipo', 'Poder', 'Desc', 'image'],
};
const TYPES: ModuleTableKey = { key: 'typeTable', default: 'tipos', label: 'ícones dos tipos', columns: ['image'] };

/** Os minigames da engine (`builtin:<nome>`) que leem tabelas. */
export const MODULE_TABLES: Readonly<Record<string, readonly ModuleTableKey[]>> = {
  battle: [
    { key: 'enemyTable', default: 'inimigos', label: 'tabela dos inimigos', columns: ['hp', 'reward', 'deck'] },
    CARDS,
    TYPES,
  ],
  deck: [CARDS, TYPES, { key: 'shopTable', default: 'loja', label: 'tabela da loja', columns: ['name', 'price'] }],
  shop: [{ key: 'table', default: 'loja', label: 'tabela da loja', columns: ['name', 'price'] }, CARDS, TYPES],
};

/** `builtin:<nome>` → nome; outra entrada (`scripts/…`) → `null` (a regra do registro de módulos). */
export function builtinName(entry: string): string | null {
  const m = /^builtin:([A-Za-z0-9_-]+)$/.exec(entry);
  return m ? (m[1] as string) : null;
}

// ---------------------------------------------------------------------------
// `table(…)` nas expressões
// ---------------------------------------------------------------------------

/** Um argumento de uma chamada: literal de texto (com o trecho no código) ou montado. */
export interface CallArg {
  /** O texto do literal; `null` = argumento montado (variável, conta…). */
  readonly literal: string | null;
  /** Trecho `[start, end)` do argumento no código (o literal inteiro, com as aspas). */
  readonly start: number;
  readonly end: number;
}

/** Uma chamada `table(…)` numa expressão. */
export interface TableCall {
  readonly args: readonly CallArg[];
}

/** Fim de um literal de texto que começa em `pos` (as aspas incluídas). */
function stringEnd(src: string, pos: number): number {
  const q = src[pos];
  for (let k = pos + 1; k < src.length; k++) {
    if (src[k] === '\\') k++;
    else if (src[k] === q) return k + 1;
  }
  return src.length;
}

/** As chamadas `table(…)` de UMA expressão (inválida = nenhuma). Barato quando não há "table". */
export function tableCalls(src: string): TableCall[] {
  if (!src.includes('table') || !tryParseExpr(src).ok) return [];
  let toks;
  try {
    toks = tokenizeExpr(src);
  } catch {
    return [];
  }
  const out: TableCall[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (t.kind !== 'id' || t.text !== 'table' || toks[i + 1]?.kind !== 'op' || toks[i + 1]?.text !== '(') continue;
    const args: CallArg[] = [];
    let depth = 0;
    let cur: typeof toks = [];
    const flush = (): void => {
      if (!cur.length) return;
      const first = cur[0]!;
      const last = cur[cur.length - 1]!;
      const lit = cur.length === 1 && first.kind === 'str';
      const end = last.kind === 'str' ? stringEnd(src, last.pos) : last.pos + last.text.length;
      args.push({ literal: lit ? first.text : null, start: first.pos, end });
      cur = [];
    };
    let j = i + 2;
    for (; j < toks.length; j++) {
      const k = toks[j]!;
      if (k.kind === 'eof') break;
      if (k.kind === 'op' && (k.text === '(' || k.text === '[')) depth++;
      if (k.kind === 'op' && (k.text === ')' || k.text === ']')) {
        if (depth === 0) break;
        depth--;
      }
      if (depth === 0 && k.kind === 'op' && k.text === ',') {
        flush();
        continue;
      }
      cur.push(k);
    }
    flush();
    out.push({ args });
    i = j;
  }
  return out;
}

/** Literal de texto com as mesmas aspas do original (`"` padrão). */
function quote(text: string, like: string): string {
  const q = like.startsWith("'") ? "'" : '"';
  return `${q}${text.replaceAll('\\', '\\\\').replaceAll(q, `\\${q}`)}${q}`;
}

/** Troca, numa expressão, o argumento `arg` das chamadas `table(…)` que `pick` escolher. */
function rewriteCalls(src: string, pick: (c: TableCall) => CallArg | null, to: string): string {
  const spans = tableCalls(src)
    .map(pick)
    .filter((a): a is CallArg => a !== null);
  let out = src;
  for (const a of spans.sort((x, y) => y.start - x.start))
    out = out.slice(0, a.start) + quote(to, src.slice(a.start, a.end)) + out.slice(a.end);
  return out;
}

/** `table("from", …)` → `table("to", …)` numa expressão. */
export function renameTableInExpr(src: string, from: TableId, to: TableId): string {
  return rewriteCalls(src, (c) => (c.args[0]?.literal === from ? c.args[0] : null), to);
}

/** `table("t", k, "from")` → `table("t", k, "to")` numa expressão. */
export function renameColumnInExpr(src: string, table: TableId, from: string, to: string): string {
  return rewriteCalls(src, (c) => (c.args[0]?.literal === table && c.args[2]?.literal === from ? c.args[2] : null), to);
}

/** Aplica `fn` às expressões de um modelo (`{…}`). */
function inTemplate(src: string, fn: (expr: string) => string): string {
  if (!src.includes('{')) return src;
  let out = src;
  for (const p of templateExprs(src).reverse()) {
    const next = fn(p.source);
    if (next !== p.source) out = out.slice(0, p.start) + next + out.slice(p.end);
  }
  return out;
}

/** Visitante do `rewriteExprSites` que troca a tabela/coluna nos literais. */
export function tableRenameVisitor(rename: (expr: string) => string): ExprSiteVisitor {
  return (src, kind) => (kind === 'expr' ? rename(src) : kind === 'template' ? inTemplate(src, rename) : undefined);
}

/** As expressões de um slide citam `needle` dentro de `table(`? (filtro barato antes de copiar o slide). */
export function slideMentionsTable(slide: Slide, needle: string): boolean {
  let hit = false;
  forEachExprSite(slide, (src, kind) => {
    if (!hit && kind !== 'varName' && src.includes('table') && src.includes(needle)) hit = true;
  });
  return hit;
}

// ---------------------------------------------------------------------------
// Usos
// ---------------------------------------------------------------------------

/** Um uso de tabela. */
export interface TableUse {
  /** `expr` = `table(…)` numa expressão; `module` = configuração de minigame; `itemTable` = "Itens de" de lista. */
  readonly kind: 'expr' | 'module' | 'itemTable' | 'params';
  readonly slide: SlideId | null;
  readonly objectId?: ObjectId;
  readonly chapter?: ChapterId;
  readonly layout?: LayoutId;
  /** O lugar (`usePlace` do percurso de expressões) ou `module.<id>.<chave>`/`variable.<nome>`/`params`. */
  readonly where: string;
  /** Minigame (`ModuleDecl.id`) e a chave da configuração. */
  readonly module?: string;
  readonly configKey?: string;
  /** A chave está ESCRITA na configuração (`false` = vale o padrão do minigame). */
  readonly explicit?: boolean;
  readonly variable?: string;
  /** O texto do lugar inteiro (expressão ou modelo `{…}`), para mostrar. */
  readonly source?: string;
  /** A EXPRESSÃO onde a chamada está (num modelo, a parte `{…}`). */
  readonly expr?: string;
  /** Coluna citada (3º argumento literal de `table`). */
  readonly column?: string;
}

/** Os usos encontrados: os CERTOS e os que PODEM citar (expressão montada, texto igual numa config desconhecida). */
export interface TableUses {
  readonly uses: readonly TableUse[];
  readonly unsure: readonly TableUse[];
}

function exprUsesIn(
  target: Project | Slide,
  slide: SlideId | null,
  id: TableId,
  uses: TableUse[],
  unsure: TableUse[],
): void {
  forEachExprSite(target, (src, kind, site) => {
    if (kind === 'varName' || site.copy || !src.includes('table')) return;
    const exprs = kind === 'expr' ? [src] : templateExprs(src).map((p) => p.source);
    for (const e of exprs)
      for (const call of tableCalls(e)) {
        const a0 = call.args[0];
        const base = {
          kind: 'expr' as const,
          slide,
          ...(site.objectId !== undefined ? { objectId: site.objectId } : {}),
          ...(site.chapterId !== undefined && slide === null ? { chapter: site.chapterId } : {}),
          ...(site.layoutId !== undefined ? { layout: site.layoutId } : {}),
          where: usePlace(site.where),
          source: src,
        };
        if (a0?.literal === id) {
          const col = call.args[2]?.literal;
          uses.push({ ...base, expr: e, ...(col ? { column: col } : {}) });
        } else if (a0 && a0.literal === null) unsure.push({ ...base, expr: e });
      }
  });
}

/** Strings de um JSON (configuração/params), com o caminho de chaves. */
function stringsOf(v: JsonValue | undefined, path: string, fn: (s: string, path: string) => void): void {
  if (typeof v === 'string') fn(v, path);
  else if (Array.isArray(v)) v.forEach((x, i) => stringsOf(x, `${path}[${i}]`, fn));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) stringsOf(x, path ? `${path}.${k}` : k, fn);
}

/**
 * Onde o projeto cita a tabela `id` (o `project.json` e os slides CARREGADOS — renomear/excluir exigem o projeto
 * inteiro carregado).
 */
export function tableUses(doc: Pick<EditorDoc, 'project' | 'slides'>, id: TableId): TableUses {
  const uses: TableUse[] = [];
  const unsure: TableUse[] = [];
  const project = doc.project;
  // expressões do project.json (Regras do Capítulo, layouts…) — sem as variáveis (definições não citam tabela)
  exprUsesIn({ ...project, variables: [] }, null, id, uses, unsure);
  for (const slide of Object.values(doc.slides)) {
    exprUsesIn(slide, slide.id, id, uses, unsure);
    for (const holder of [slide.module, slide.challenge]) {
      if (!holder?.params) continue;
      stringsOf(holder.params, '', (s, path) => {
        if (s === id) unsure.push({ kind: 'params', slide: slide.id, where: `params.${path}`, source: s });
      });
    }
  }
  for (const decl of project.modules ?? []) {
    const name = builtinName(decl.entry);
    const keys = name ? MODULE_TABLES[name] : undefined;
    const known = new Set((keys ?? []).map((k) => k.key));
    for (const k of keys ?? []) {
      const v = decl.config?.[k.key];
      const value = typeof v === 'string' ? v : v === undefined ? k.default : null;
      if (value === id)
        uses.push({
          kind: 'module',
          slide: null,
          where: `module.${decl.id}.${k.key}`,
          module: decl.id,
          configKey: k.key,
          explicit: v !== undefined,
        });
    }
    stringsOf(decl.config, '', (s, path) => {
      if (s === id && !known.has(path))
        unsure.push({
          kind: 'module',
          slide: null,
          where: `module.${decl.id}.${path}`,
          module: decl.id,
          configKey: path,
        });
    });
  }
  for (const v of project.variables)
    if (v.itemTable === id)
      uses.push({ kind: 'itemTable', slide: null, where: `variable.${v.name}`, variable: v.name });
  return { uses, unsure };
}

/** As colunas que os minigames que usam a tabela leem pelo nome (renomear/excluir uma delas quebra o minigame). */
export function moduleColumns(
  project: Pick<Project, 'modules'>,
  id: TableId,
): { module: string; columns: readonly string[] }[] {
  const out: { module: string; columns: readonly string[] }[] = [];
  for (const decl of project.modules ?? []) {
    const name = builtinName(decl.entry);
    for (const k of (name ? MODULE_TABLES[name] : undefined) ?? []) {
      const v = decl.config?.[k.key];
      if ((typeof v === 'string' ? v : v === undefined ? k.default : null) === id)
        out.push({ module: decl.title ?? decl.id, columns: k.columns });
    }
  }
  return out;
}
