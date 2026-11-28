/**
 * KeyTips (as letras que o Office mostra com Alt — docs/EDITOR.md §3.2), PURO: quais letras cada
 * aba, grupo recolhido e item da faixa ganha. Navegação: Alt (ou F10) → letras das abas, do
 * Arquivo, do Acesso Rápido e da Pesquisa; a letra da aba → letras dos itens dela; a de um grupo
 * recolhido ("Z…") → letras dos itens do grupo; a de um item → roda o comando (ou foca o
 * controle); Esc volta um nível. A parte com o DOM é `KeyTips.tsx`.
 *
 * As letras do PowerPoint em PORTUGUÊS vêm de um print do PowerPoint do Erick com Alt pressionado
 * (PLANO_F4, pergunta 6) — não da documentação em inglês. Até o print, `TAB_KEYTIPS` (em
 * `tabs.ts`, por aba) e `ITEM_KEYTIPS` abaixo são PADRÕES provisórios; os itens sem letra fixa
 * recebem letras tiradas do rótulo em português (`assignKeyTips`, sem um ser prefixo do outro).
 * Trocar pelas do print = editar essas duas tabelas.
 */
import type { RibbonGroupDef, RibbonItemDef, RibbonTabDef } from './tabs.ts';

/** Letras fixas de itens (padrão provisório: N/I/S = 1/2/3, como o Office faz com B/I/U). */
export const ITEM_KEYTIPS: Readonly<Record<string, string>> = {
  'text.bold': '1',
  'text.italic': '2',
  'text.underline': '3',
  'text.strike': '4',
};

/** Prefixo das letras dos grupos recolhidos (como o "ZE" do Office). */
export const GROUP_KEYTIP_PREFIX = 'Z';

/** Letras do nível de cima (além das abas): Arquivo, Acesso Rápido (1, 2, 3…) e Pesquisar. */
export const FILE_KEYTIP = 'A';
export const SEARCH_KEYTIP = 'Q';

/** Chave de um item da faixa (`command:<id>` | `control:<id>`). */
export function itemKey(item: RibbonItemDef): string {
  return 'command' in item ? `command:${item.command}` : `control:${item.control}`;
}

/** Só letras A–Z (sem acento) e dígitos, em maiúsculas. */
export function keyTipLetters(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Nenhuma letra é começo de outra (senão digitar a curta rodaria antes de chegar à longa). */
export function isPrefixFree(tips: readonly string[]): boolean {
  const sorted = [...tips].sort();
  for (let i = 1; i < sorted.length; i++) {
    const a = sorted[i - 1] as string;
    if (a === sorted[i] || (sorted[i] as string).startsWith(a)) return false;
  }
  return true;
}

export interface KeyTipCandidate {
  key: string;
  label: string;
  /** Letra fixa (tabela); as fixas são respeitadas primeiro. */
  fixed?: string;
}

/**
 * Letras para uma lista de itens, sem nenhuma ser prefixo de outra: letra fixa > 1ª letra do
 * rótulo quando só um item começa com ela > 1ª letra + outra letra do rótulo (como "FP", "AL" do
 * Office) > 1ª letra + dígito. `blockedFirst`: letras que nenhum item pode usar como 1ª (o "Z"
 * dos grupos recolhidos).
 */
export function assignKeyTips(
  items: readonly KeyTipCandidate[],
  blockedFirst: ReadonlySet<string> = new Set(),
): Map<string, string> {
  const out = new Map<string, string>();
  const full = new Set<string>(); // letras atribuídas
  const multiFirst = new Set<string>(); // 1ª letra de alguma letra com 2+ caracteres
  const take = (key: string, tip: string): void => {
    out.set(key, tip);
    full.add(tip);
    if (tip.length > 1) multiFirst.add(tip[0] as string);
  };
  for (const it of items) if (it.fixed) take(it.key, it.fixed);
  const rest = items.filter((it) => !it.fixed);
  const firstOf = (it: KeyTipCandidate): string => keyTipLetters(it.label).replace(/^[0-9]+/, '')[0] ?? 'X';
  const count = new Map<string, number>();
  for (const it of rest) count.set(firstOf(it), (count.get(firstOf(it)) ?? 0) + 1);
  const singleOk = (t: string): boolean => !full.has(t) && !multiFirst.has(t) && !blockedFirst.has(t);
  const multiOk = (t: string): boolean =>
    !full.has(t) && !full.has(t[0] as string) && !blockedFirst.has(t[0] as string);
  // 1ª passada: letra única para quem é o único com aquela inicial
  for (const it of rest) {
    const f = firstOf(it);
    if (count.get(f) === 1 && singleOk(f)) take(it.key, f);
  }
  // 2ª passada: duas letras (inicial + outra letra do rótulo; senão outra inicial; senão dígito)
  for (const it of rest) {
    if (out.has(it.key)) continue;
    const letters = keyTipLetters(it.label);
    const firsts = [...new Set([firstOf(it), ...letters, ...'ABCDEFGHIJKLMNOPQRSTUVWXY'])].filter(
      (c) => /[A-Z]/.test(c) && !blockedFirst.has(c) && !full.has(c),
    );
    let tip: string | undefined;
    for (const f of firsts) {
      const seconds = [...letters.slice(1), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];
      tip = seconds.map((c) => f + c).find(multiOk);
      if (tip) break;
    }
    take(it.key, tip ?? `${firstOf(it)}${out.size}`);
  }
  return out;
}

export interface TabKeyTips {
  /** `itemKey` → letras. */
  items: Map<string, string>;
  /** ID do grupo → letras (para quando ele está recolhido). */
  groups: Map<string, string>;
}

/** Letras de uma aba: itens (sem começar com "Z") e grupos ("Z" + letra). */
export function tabKeyTips(tab: Pick<RibbonTabDef, 'groups'>, labelOf: (item: RibbonItemDef) => string): TabKeyTips {
  const seen = new Set<string>();
  const items: KeyTipCandidate[] = [];
  for (const g of tab.groups)
    for (const it of g.items) {
      const key = itemKey(it);
      if (seen.has(key)) continue;
      seen.add(key);
      const fixed = ITEM_KEYTIPS['command' in it ? it.command : it.control];
      items.push({ key, label: labelOf(it), ...(fixed ? { fixed } : {}) });
    }
  const groupTips = new Map<string, string>();
  const used = new Set<string>();
  for (const g of tab.groups) groupTips.set(g.id, groupTip(g, used));
  return { items: assignKeyTips(items, new Set([GROUP_KEYTIP_PREFIX])), groups: groupTips };
}

function groupTip(g: RibbonGroupDef, used: Set<string>): string {
  const letters = [...keyTipLetters(g.label), ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];
  const tip =
    letters.map((c) => GROUP_KEYTIP_PREFIX + c).find((t) => !used.has(t)) ?? `${GROUP_KEYTIP_PREFIX}${used.size}`;
  used.add(tip);
  return tip;
}

/** Alvos do nível de cima: `file`, `search`, `qat:<comando>`, `tab:<aba>`. */
export function rootKeyTips(
  tabs: readonly Pick<RibbonTabDef, 'id' | 'keyTip'>[],
  quickAccess: readonly string[],
): Map<string, string> {
  const out = new Map<string, string>([
    ['file', FILE_KEYTIP],
    ['search', SEARCH_KEYTIP],
  ]);
  quickAccess.forEach((id, i) => out.set(`qat:${id}`, String(i + 1)));
  for (const t of tabs) if (t.keyTip) out.set(`tab:${t.id}`, t.keyTip);
  return out;
}

/** Estado das KeyTips (`view.ext[KEYTIPS_EXT]`, com `view.keyTips` ligado). */
export interface KeyTipState {
  /** `root` = abas; `tab` = itens da aba ativa; `group` = itens de um grupo recolhido aberto. */
  level: 'root' | 'tab' | 'group';
  group?: string;
  /** Letras já digitadas (letras de 2 caracteres). */
  typed: string;
}

export const KEYTIPS_EXT = 'keyTips';
export const KEYTIPS_ROOT: KeyTipState = { level: 'root', typed: '' };

export function keyTipStateOf(view: { keyTips: boolean; ext: Readonly<Record<string, unknown>> }): KeyTipState | null {
  if (!view.keyTips) return null;
  const s = view.ext[KEYTIPS_EXT] as KeyTipState | undefined;
  return s && (s.level === 'root' || s.level === 'tab' || s.level === 'group') ? s : KEYTIPS_ROOT;
}

/**
 * O que fazer com as letras digitadas: `match` (uma letra inteira), `partial` (começo de alguma —
 * esperar a próxima tecla) ou `none` (nenhuma — ignorar a tecla, como o Office).
 */
export function matchKeyTip(
  typed: string,
  tips: ReadonlyMap<string, string>,
): { kind: 'match'; target: string } | { kind: 'partial' } | { kind: 'none' } {
  let partial = false;
  for (const [target, tip] of tips) {
    if (tip === typed) return { kind: 'match', target };
    if (tip.startsWith(typed)) partial = true;
  }
  return partial ? { kind: 'partial' } : { kind: 'none' };
}
