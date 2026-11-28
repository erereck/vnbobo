/**
 * Modelo do EDITOR DE LISTA de ações (dono: E11 — docs/EDITOR.md §11.2): abrir uma lista = cada
 * ação vira uma LINHA (frase legível + campos do catálogo + sublistas abertas: então/senão, cheia,
 * resultados); gravar = juntar as linhas de volta. Aberta e gravada SEM mudança, a lista sai IGUAL
 * (o teste com os 3 jogos confere em todas as listas) — e uma chave fora do catálogo apareceria em
 * `extra` (contada, nunca perdida: volta como estava). Operações de linha (inserir, tirar, mover,
 * trocar) devolvem listas NOVAS (o comando troca a lista inteira). Puro (sem DOM).
 */
import type { Action } from '@vnbobo/format';
import { actionPhrase, actionUi, joinAction, splitAction, type PhraseContext, type SplitAction } from './catalog.ts';

/** Uma linha do editor de lista. */
export interface ActionRow {
  phrase: string;
  split: SplitAction;
  /** Sublistas abertas (campos `actions`), por chave. */
  lists: Record<string, ActionRow[]>;
  /** Resultados com nome abertos (campos `outcomes`), por chave → nome. */
  outcomes: Record<string, Record<string, ActionRow[]>>;
}

/** Abre uma lista (com as sublistas). */
export function openActionList(list: readonly Action[] | undefined, phrases: PhraseContext): ActionRow[] {
  return (list ?? []).map((a) => openAction(a, phrases));
}

export function openAction(a: Action, phrases: PhraseContext): ActionRow {
  const split = splitAction(a);
  const lists: Record<string, ActionRow[]> = {};
  const outcomes: Record<string, Record<string, ActionRow[]>> = {};
  for (const f of actionUi(a.do).fields) {
    const v = split.values[f.key];
    if (v === undefined) continue;
    if (f.kind === 'actions') lists[f.key] = openActionList(v as Action[], phrases);
    else if (f.kind === 'outcomes') {
      const rec: Record<string, ActionRow[]> = {};
      for (const [name, l] of Object.entries(v as Record<string, Action[]>)) rec[name] = openActionList(l, phrases);
      outcomes[f.key] = rec;
    }
  }
  return { phrase: actionPhrase(a, phrases), split, lists, outcomes };
}

/** Grava as linhas de volta (as sublistas abertas substituem os valores). */
export function saveActionList(rows: readonly ActionRow[]): Action[] {
  return rows.map(saveAction);
}

export function saveAction(row: ActionRow): Action {
  const values = { ...row.split.values };
  for (const [k, l] of Object.entries(row.lists)) values[k] = saveActionList(l);
  for (const [k, rec] of Object.entries(row.outcomes)) {
    const out: Record<string, Action[]> = {};
    for (const [name, l] of Object.entries(rec)) out[name] = saveActionList(l);
    values[k] = out;
  }
  return joinAction({ ...row.split, values });
}

/** Chaves fora do catálogo em toda a árvore (`kind.chave` — devia ser vazio). */
export function unknownKeys(rows: readonly ActionRow[], out: Set<string> = new Set()): Set<string> {
  for (const r of rows) {
    for (const k of Object.keys(r.split.extra)) out.add(`${r.split.kind}.${k}`);
    for (const l of Object.values(r.lists)) unknownKeys(l, out);
    for (const rec of Object.values(r.outcomes)) for (const l of Object.values(rec)) unknownKeys(l, out);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Operações (listas novas — o comando troca a lista INTEIRA)
// ---------------------------------------------------------------------------

export function insertAt(list: readonly Action[], index: number, a: Action): Action[] {
  const i = Math.max(0, Math.min(index, list.length));
  return [...list.slice(0, i), a, ...list.slice(i)];
}

export function removeAt(list: readonly Action[], index: number): Action[] {
  return list.filter((_, i) => i !== index);
}

export function replaceAt(list: readonly Action[], index: number, a: Action): Action[] {
  return list.map((x, i) => (i === index ? a : x));
}

// ---------------------------------------------------------------------------
// F6 (L06): ENDEREÇOS de sublistas a partir da lista-raiz — "Se/Senão em blocos" e arrastar uma
// ação para DENTRO/FORA de um bloco (de uma sublista para outra), sem mudar o JSON (o `if` de hoje)
// ---------------------------------------------------------------------------

/** Um passo da raiz até uma sublista: a ação `index` da lista, o campo `key` (e o resultado `name`). */
export interface ListStep {
  readonly index: number;
  readonly key: string;
  /** Resultado com nome (campos `outcomes`). */
  readonly name?: string;
}

/** Endereço de uma lista a partir da raiz (`[]` = a própria raiz). */
export type ListAddr = readonly ListStep[];

/** Chave estável de um endereço (ids do arrastar). */
export function addrKey(addr: ListAddr): string {
  return addr.map((s) => `${s.index}.${s.key}${s.name !== undefined ? `.${s.name}` : ''}`).join('/');
}

/** A sublista de uma ação (`[]` se ausente). */
function sublistOf(a: Action, step: ListStep): readonly Action[] {
  const v = (a as unknown as Record<string, unknown>)[step.key];
  if (step.name !== undefined) return ((v as Record<string, Action[]> | undefined) ?? {})[step.name] ?? [];
  return (v as Action[] | undefined) ?? [];
}

/** A lista no endereço (`undefined` = o endereço não existe mais). */
export function listAt(root: readonly Action[], addr: ListAddr): readonly Action[] | undefined {
  let list: readonly Action[] = root;
  for (const s of addr) {
    const a = list[s.index];
    if (!a) return undefined;
    list = sublistOf(a, s);
  }
  return list;
}

/** O campo `key` da ação é opcional no catálogo (vazio = a chave sai)? */
function optionalField(a: Action, key: string): boolean {
  return !!actionUi(a.do).fields.find((f) => f.key === key)?.optional;
}

/** A ação com a sublista trocada (opcional vazia sai; resultado com nome fica, mesmo vazio). */
function withSublist(a: Action, step: ListStep, list: Action[]): Action {
  const out = { ...(a as unknown as Record<string, unknown>) };
  if (step.name !== undefined) {
    const rec = { ...((out[step.key] as Record<string, Action[]> | undefined) ?? {}) };
    rec[step.name] = list;
    out[step.key] = rec;
  } else if (!list.length && optionalField(a, step.key)) delete out[step.key];
  else out[step.key] = list;
  return out as unknown as Action;
}

/** A raiz com a lista do endereço trocada por `fn(lista)` (listas e ações NOVAS no caminho). */
export function withListAt(root: readonly Action[], addr: ListAddr, fn: (list: Action[]) => Action[]): Action[] {
  if (!addr.length) return fn([...root]);
  const [s, ...rest] = addr as [ListStep, ...ListStep[]];
  const a = root[s.index];
  if (!a) return [...root];
  const inner = withListAt(sublistOf(a, s), rest, fn);
  return root.map((x, i) => (i === s.index ? withSublist(a, s, inner) : x));
}

/** O endereço `inner` está DENTRO da ação `index` da lista `outer` (ou é ela)? */
function inside(outer: ListAddr, index: number, inner: ListAddr): boolean {
  if (inner.length <= outer.length) return false;
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i] as ListStep;
    const q = inner[i] as ListStep;
    if (p.index !== q.index || p.key !== q.key || p.name !== q.name) return false;
  }
  return (inner[outer.length] as ListStep).index === index;
}

const sameAddr = (a: ListAddr, b: ListAddr): boolean => addrKey(a) === addrKey(b);

/**
 * Move a ação `from.index` da lista `from.addr` para a posição `to.index` da lista `to.addr` (arrastar para dentro/
 * fora de um bloco "Se…"). `null` = movimento sem sentido (para dentro dela mesma, ou endereço que não existe mais).
 * Na mesma lista, é o `moveTo` de sempre.
 */
export function moveAction(
  root: readonly Action[],
  from: { addr: ListAddr; index: number },
  to: { addr: ListAddr; index: number },
): Action[] | null {
  const src = listAt(root, from.addr);
  const item = src?.[from.index];
  if (!src || !item || !listAt(root, to.addr)) return null;
  if (inside(from.addr, from.index, to.addr)) return null;
  if (sameAddr(from.addr, to.addr)) return from.index === to.index ? null : moveTo([...src], from.index, to.index);
  // tira primeiro (o endereço de destino pode passar pela lista de origem: os índices DEPOIS da origem caem 1)
  const fix = (addr: ListAddr): ListAddr => {
    const n = from.addr.length;
    if (addr.length <= n) return addr;
    for (let i = 0; i < n; i++) {
      const p = from.addr[i] as ListStep;
      const q = addr[i] as ListStep;
      if (p.index !== q.index || p.key !== q.key || p.name !== q.name) return addr;
    }
    const step = addr[n] as ListStep;
    if (step.index <= from.index) return addr;
    return [...addr.slice(0, n), { ...step, index: step.index - 1 }, ...addr.slice(n + 1)];
  };
  const removed = withListAt(root, from.addr, (l) => removeAt(l, from.index));
  const dest = fix(to.addr);
  return withListAt(removed, dest, (l) => insertAt(l, to.index, item));
}

/** Move a linha `from` para a posição `to` (arrastar ou ↑/↓). */
export function moveTo(list: readonly Action[], from: number, to: number): Action[] {
  if (from === to || from < 0 || from >= list.length) return [...list];
  const out = [...list];
  const [item] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, item as Action);
  return out;
}
