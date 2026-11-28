/**
 * Pesquisar comandos (o "Diga-me" do Office, na barra de título — docs/EDITOR.md §3.2), PURO: o
 * índice junta COMANDOS e CONTROLES da faixa (com a aba/grupo onde moram) e a busca ordena por
 * relevância, sem acento e sem caixa. Os planejados entram ("em breve") para a pesquisa não dizer
 * "nenhum comando" sobre algo a caminho; a interface não os roda.
 */
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import type { RibbonTabId } from '../doc/store.ts';
import type { RibbonControlRegistry } from './controls.ts';
import { QUICK_ACCESS, RIBBON_TABS } from './tabs.ts';

export interface SearchLocation {
  tab: RibbonTabId;
  tabLabel: string;
  group: string;
  groupLabel: string;
  /** A aba só aparece com a guia Desenvolvedor ligada (`RibbonTabDef.developer`). */
  developer?: true;
}

/** Opções da busca. */
export interface SearchOptions {
  /**
   * A guia Desenvolvedor está ligada? `false` = o que só mora nela (Editor de Scripts, Console…) vai para DEPOIS de
   * todo o resto (PLANO_F6 §1.2: "código, script, macro, VBA → Editor de Scripts, só com a guia ligada") — continua
   * achável, mas "código" (de senha) ou "minigame" não levam primeiro a uma aba escondida. Padrão: ligada (sem mudança).
   */
  developer?: boolean;
}

export interface SearchEntry {
  kind: 'command' | 'control';
  id: string;
  label: string;
  tip?: string;
  /** Tarefa/fase que entrega (planejado). */
  pending?: string;
  /** Onde fica na faixa (a 1ª aba não contextual que o tem); ausente = só atalho/menu. */
  location?: SearchLocation;
  /** Texto normalizado (rótulo), (dica) e (F6) as palavras-chave do usuário, para a busca. */
  readonly norm: { label: string; tip: string; keywords?: readonly string[] };
}

const normKeywords = (k: readonly string[] | undefined): { keywords?: string[] } =>
  k?.length ? { keywords: k.map(normalizeSearch).filter(Boolean) } : {};

export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Onde cada comando/controle aparece na faixa (abas normais antes das contextuais). */
function locations(): Map<string, SearchLocation> {
  const out = new Map<string, SearchLocation>();
  const tabs = [...RIBBON_TABS].sort((a, b) => Number(!!a.contextual) - Number(!!b.contextual));
  for (const t of tabs)
    for (const g of t.groups)
      for (const it of g.items) {
        const key = 'command' in it ? `command:${it.command}` : `control:${it.control}`;
        if (!out.has(key))
          out.set(key, {
            tab: t.id,
            tabLabel: t.label,
            group: g.id,
            groupLabel: g.label,
            ...(t.developer ? { developer: true as const } : {}),
          });
      }
  return out;
}

/** Índice da pesquisa (montado uma vez por registro). */
export function buildSearchIndex(registry: UiCommandRegistry, controls: RibbonControlRegistry): SearchEntry[] {
  const where = locations();
  // F7 (W15): os comandos que um controle mostra (`RibbonControlDef.commands` — "Publicar ▾") moram onde ele mora
  const hosted = new Set<string>();
  for (const d of controls.all()) {
    const at = where.get(`control:${d.id}`);
    for (const id of d.commands ?? []) {
      if (at && !where.has(`command:${id}`)) where.set(`command:${id}`, at);
      if (registry.get(id)?.label === d.label) hosted.add(d.id);
    }
  }
  const quick = new Set(QUICK_ACCESS);
  const out: SearchEntry[] = [];
  const seen = new Set<string>();
  for (const c of registry.all()) {
    const location = where.get(`command:${c.id}`);
    // comandos repetidos só de navegação ("Próximo slide" por PageDown e por ↓) aparecem uma vez
    const dedupe = `${c.label}|${location?.tab ?? (quick.has(c.id) ? 'qat' : '')}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({
      kind: 'command',
      id: c.id,
      label: c.label,
      ...(c.tip ? { tip: c.tip } : {}),
      ...(c.pending ? { pending: c.pending } : {}),
      ...(location ? { location } : {}),
      norm: { label: normalizeSearch(c.label), tip: normalizeSearch(c.tip ?? ''), ...normKeywords(c.keywords) },
    });
  }
  for (const d of controls.all()) {
    // o controle cujo rótulo é o de um comando que ele mostra entra pelo COMANDO (que roda de verdade)
    if (hosted.has(d.id)) continue;
    const location = where.get(`control:${d.id}`);
    out.push({
      kind: 'control',
      id: d.id,
      label: d.label,
      ...(d.tip ? { tip: d.tip } : {}),
      ...(d.pending ? { pending: d.pending } : {}),
      ...(location ? { location } : {}),
      norm: { label: normalizeSearch(d.label), tip: normalizeSearch(d.tip ?? ''), ...normKeywords(d.keywords) },
    });
  }
  return out;
}

/**
 * Resultados por relevância: rótulo começa com a busca > uma palavra do rótulo começa com ela >
 * o rótulo contém > a dica contém; cada palavra da busca precisa aparecer (rótulo, dica ou — F6 — uma
 * palavra-chave). A busca IGUAL a uma palavra-chave ("placar" → `keywords: ['placar']`) vale como o rótulo que começa
 * com ela; a que só COMEÇA uma palavra-chave, como uma palavra
 * do rótulo (PLANO_F6 §1.2: a palavra do usuário acha o comando entre os 3 primeiros).
 * Empate: os que já existem antes dos planejados; depois, a ordem do índice. Com a guia Desenvolvedor DESLIGADA
 * (`opts.developer === false`), o que só mora nela fica depois de todo o resto.
 */
export function searchEntries(
  index: readonly SearchEntry[],
  query: string,
  limit = 12,
  opts: SearchOptions = {},
): SearchEntry[] {
  const hidden = opts.developer === false;
  const q = normalizeSearch(query);
  if (!q) return [];
  const words = q.split(' ');
  const scored: { e: SearchEntry; score: number; i: number }[] = [];
  index.forEach((e, i) => {
    const keys = e.norm.keywords ?? [];
    const hay = `${e.norm.label} ${e.norm.tip} ${keys.join(' ')}`;
    if (!words.every((w) => hay.includes(w))) return;
    const l = e.norm.label;
    let score: number;
    if (l.startsWith(q) || keys.includes(q)) score = 0;
    else if (l.split(' ').some((w) => w.startsWith(q))) score = 1;
    else if (keys.some((k) => k.startsWith(q))) score = 1;
    else if (l.includes(q)) score = 2;
    else if (words.every((w) => l.includes(w))) score = 3;
    else score = 4;
    const late = hidden && e.location?.developer ? 100 : 0;
    scored.push({ e, score: late + score * 2 + (e.pending ? 1 : 0), i });
  });
  return scored
    .sort((a, b) => a.score - b.score || a.i - b.i)
    .slice(0, limit)
    .map((s) => s.e);
}
