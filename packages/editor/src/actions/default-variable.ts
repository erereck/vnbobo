/**
 * A VARIÁVEL PADRÃO de uma ação, condição ou componente NOVO ("☑ Mudar variável:", "Se… senão", "Dar item", o
 * Contador, o Campo de Texto, o Inventário, "Quando estas variáveis mudarem"). Antes era "a 1ª variável do tipo": com
 * duas ou mais, o amigo criava [Vida, Placar], punha o Contador `{Placar}` no HUD e o "Mudar variável" do aro somava em
 * VIDA (achado do verificador da L11; o HUD de exemplo do "Novela visual" fazia o mesmo com "Pontos").
 *
 * A ordem (puro, sem DOM):
 *
 * 1. a mais RECENTE na história de desfazer — a que a pessoa acabou de criar, ligar a um componente, escolher num
 *    seletor ou citar numa ação/condição (as últimas entradas, do topo para baixo; desfeito não conta);
 * 2. sem nada na história (projeto reaberto): a que o HUD do capítulo MOSTRA — a do Contador/Rótulo (`{Placar}`) antes
 *    da da Barra;
 * 3. senão, a 1ª do tipo (o de antes).
 *
 * LISTAS ("Dar item", "Tem o item…"): primeiro as que um **Inventário** mostra (a mochila — o lugar dos itens que o
 * jogador pega); a lista de compras de uma Loja ou o baralho de um Deck só quando não há mochila.
 */
import type { VariableDef, VariableType } from '@vnbobo/format';
import type { History, HistoryEntry } from '../doc/history.ts';
import type { EditorDoc } from '../doc/model.ts';
import { exprIdentifiers, templateIdentifiers } from '../doc/commands/variables.ts';
import { walkObjects } from '../doc/slide-view.ts';

/** Todos os tipos (a ação que aceita qualquer variável). */
export const ANY_VARIABLE: readonly VariableType[] = ['number', 'string', 'boolean', 'list'];

/** O que a escolha lê da história (só as entradas feitas — o "refazer" não conta). */
export type VariableHistory = Pick<History, 'past'>;

/** Quantas entradas do topo da história olhar e quantos nós de cada uma (projetos grandes: limite de custo). */
const SCAN_ENTRIES = 40;
const NODE_BUDGET = 6000;

/** Chaves cujo texto é o NOME de uma variável (`setVar.name`, `prompt.variable`, `giveItem.list`, `watch.vars`…). */
const NAME_KEYS: ReadonlySet<string> = new Set(['name', 'variable', 'var', 'vars', 'list']);
/** Chaves cujo texto é uma EXPRESSÃO da linguagem do formato. */
const EXPR_KEYS: ReadonlySet<string> = new Set([
  'cond',
  'when',
  'visibleWhen',
  'enabledWhen',
  'showWhen',
  'imageExpr',
  'value',
  'max',
  'min',
  'expr',
  'until',
  'item',
]);

/**
 * Os nomes de variável que uma entrada TOCOU (do último patch para o primeiro), sem repetir: só os TEXTOS que mudaram
 * contam — o patch é comparado com o inverso do mesmo caminho (itens de lista com `id` pareados pelo `id`, os outros
 * pela posição), e cada texto novo ou mudado dá as variáveis dele na ordem em que aparecem ("Placar >= 3 and Vida > 0"
 * → Placar, depois Vida). Um patch que regrava um pedaço grande (o slide inteiro, a lista de objetos) não puxa as
 * citações que já estavam lá.
 */
function mentions(entry: HistoryEntry, known: ReadonlyMap<string, VariableDef>): string[] {
  const out: string[] = [];
  const push = (name: unknown): void => {
    if (typeof name === 'string' && known.has(name) && !out.includes(name)) out.push(name);
  };
  let budget = NODE_BUDGET;
  /** As variáveis de UM texto (o nome, o modelo `{…}`, a expressão), na ordem. */
  const fromText = (v: string, key: string): void => {
    if (NAME_KEYS.has(key) && known.has(v)) return push(v);
    if (v.includes('{')) for (const x of templateIdentifiers(v)) push(x);
    if (EXPR_KEYS.has(key)) for (const x of exprIdentifiers(v)) push(x);
  };
  const idOf = (x: unknown): unknown =>
    x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>)['id'] : undefined;
  /** Os textos de `now` que não estão iguais em `before` (o mesmo lugar). */
  const changed = (before: unknown, now: unknown, key: string): void => {
    if (--budget < 0) return;
    if (typeof now === 'string') {
      if (before !== now) fromText(now, key);
      return;
    }
    if (Array.isArray(now)) {
      const old = Array.isArray(before) ? before : [];
      const byId = new Map(old.flatMap((x) => (idOf(x) !== undefined ? [[idOf(x), x] as const] : [])));
      now.forEach((x, i) => changed(idOf(x) !== undefined ? byId.get(idOf(x)) : old[i], x, key));
      return;
    }
    if (now && typeof now === 'object') {
      const old =
        before && typeof before === 'object' && !Array.isArray(before) ? (before as Record<string, unknown>) : {};
      for (const [k, x] of Object.entries(now as Record<string, unknown>)) changed(old[k], x, k);
    }
  };
  const samePath = (a: readonly (string | number)[], b: readonly (string | number)[]): boolean =>
    a.length === b.length && a.every((x, i) => x === b[i]);
  for (const p of [...entry.patches].reverse()) {
    if (p.op === 'remove') continue;
    const path = p.path;
    if (path[0] === 'project' && path[1] === 'variables' && path.length === 2 && Array.isArray(p.value)) {
      // a lista inteira trocada (Nova Variável, editar uma): só as definições NOVAS ou mudadas contam
      const before = entry.inverse.find(
        (q) => q.path.length === 2 && q.path[0] === 'project' && q.path[1] === 'variables',
      );
      const old = new Map(
        (Array.isArray(before?.value) ? (before.value as VariableDef[]) : []).map((d) => [d.name, JSON.stringify(d)]),
      );
      for (const d of [...(p.value as VariableDef[])].reverse())
        if (old.get(d.name) !== JSON.stringify(d)) push(d.name);
      continue;
    }
    const inverse = entry.inverse.find((q) => q.op !== 'remove' && samePath(q.path, path));
    changed(inverse?.value, p.value, String(path[path.length - 1] ?? ''));
  }
  return out;
}

/** As variáveis citadas nas últimas entradas da história, da mais recente para a mais antiga (só as que existem). */
export function recentVariables(doc: EditorDoc, history: VariableHistory | null | undefined): string[] {
  if (!history?.past.length) return [];
  const known = new Map(doc.project.variables.map((v) => [v.name, v] as const));
  if (!known.size) return [];
  const out: string[] = [];
  const past = history.past;
  for (let i = past.length - 1, n = 0; i >= 0 && n < SCAN_ENTRIES; i--, n++)
    for (const name of mentions(past[i] as HistoryEntry, known)) if (!out.includes(name)) out.push(name);
  return out;
}

const inventoryMemo = new WeakMap<object, ReadonlySet<string>>();

/** As listas que um Inventário (a mochila) mostra: as citadas nas partes dele (`has(Itens, …)`, `at(Itens, k)`). */
export function inventoryLists(doc: EditorDoc): ReadonlySet<string> {
  let out = inventoryMemo.get(doc.slides);
  // memória pelo par slides + projeto (uma lista nova muda o projeto, um Inventário novo muda os slides)
  if (out && inventoryMemo.get(doc.project) === out) return out;
  const lists = new Set(doc.project.variables.filter((v) => v.type === 'list').map((v) => v.name));
  const found = new Set<string>();
  if (lists.size)
    for (const id of Object.keys(doc.slides))
      walkObjects(doc, id, (o) => {
        if ((o as { component?: { type?: string } }).component?.type !== 'inventory') return;
        for (const e of [o.visibleWhen, (o as { imageExpr?: string }).imageExpr])
          if (typeof e === 'string') for (const n of exprIdentifiers(e)) if (lists.has(n)) found.add(n);
      });
  inventoryMemo.set(doc.slides, (out = found));
  inventoryMemo.set(doc.project, out);
  return out;
}

const hudMemo = new WeakMap<object, readonly string[]>();

/**
 * As variáveis que o HUD de algum capítulo MOSTRA, na ordem: as dos rótulos (`{Placar} pts` — o Contador, o Rótulo de
 * Variável) e depois as das barras (`control meter`).
 */
export function hudVariables(doc: EditorDoc): readonly string[] {
  let out = hudMemo.get(doc.slides);
  if (out && hudMemo.get(doc.project) === out) return out;
  const huds = new Set(doc.project.chapters.flatMap((c) => (c.hud ? [c.hud.slide] : [])));
  const labels: string[] = [];
  const meters: string[] = [];
  for (const id of huds)
    if (doc.slides[id])
      walkObjects(doc, id, (o) => {
        const c = (o as { control?: Record<string, unknown> }).control;
        if (!c) return;
        if (c['type'] === 'label' && typeof c['text'] === 'string') labels.push(...templateIdentifiers(c['text']));
        else if (c['type'] === 'meter')
          for (const k of ['value', 'var', 'variable'])
            if (typeof c[k] === 'string') meters.push(...exprIdentifiers(c[k] as string));
      });
  out = [...new Set([...labels, ...meters])];
  hudMemo.set(doc.slides, out);
  hudMemo.set(doc.project, out);
  return out;
}

/**
 * A variável padrão dos tipos pedidos (ver o cabeçalho) — `undefined` = nenhuma desses tipos. `only` (W19, autor-09):
 * restringe às que servem ali (as que valem no capítulo do componente).
 */
export function preferredVariable(
  doc: EditorDoc,
  types: readonly VariableType[],
  history?: VariableHistory | null,
  only?: (v: VariableDef) => boolean,
): VariableDef | undefined {
  let vars = doc.project.variables.filter((v) => types.includes(v.type) && (!only || only(v)));
  if (vars.length > 1 && types.length === 1 && types[0] === 'list') {
    const bags = inventoryLists(doc);
    const shown = vars.filter((v) => bags.has(v.name));
    if (shown.length) vars = shown;
  }
  if (vars.length <= 1) return vars[0];
  for (const name of [...recentVariables(doc, history), ...hudVariables(doc)]) {
    const hit = vars.find((v) => v.name === name);
    if (hit) return hit;
  }
  return vars[0];
}
