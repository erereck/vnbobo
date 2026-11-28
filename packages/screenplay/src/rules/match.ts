/**
 * Casamento de padrões das regras de continuidade (F8.03b): curinhas de alias (`ana_*`, `quadro_?`) e termos do
 * texto (sem caixa, sem acento, com fronteira de palavra). Puro.
 */

/** Um padrão de alias com `*` (qualquer sequência) e `?` (um caractere); sem curinha = o alias exato. */
export interface AliasPattern {
  readonly source: string;
  test(alias: string): boolean;
}

const escapeRe = (s: string): string => s.replace(/[.+^${}()|[\]\\]/g, '\\$&');

export function aliasPattern(source: string): AliasPattern {
  if (!/[*?]/.test(source)) return { source, test: (a) => a === source };
  const re = new RegExp(
    `^${source
      .split('')
      .map((c) => (c === '*' ? '.*' : c === '?' ? '.' : escapeRe(c)))
      .join('')}$`,
  );
  return { source, test: (a) => re.test(a) };
}

/** Uma lista de padrões; o resultado por alias fica em cache (o mesmo alias aparece em milhares de quadros). */
export interface AliasMatcher {
  readonly patterns: readonly AliasPattern[];
  /** Índice do 1º padrão que casa (−1 = nenhum). */
  index(alias: string): number;
  test(alias: string): boolean;
}

export function aliasMatcher(sources: readonly string[]): AliasMatcher {
  const patterns = sources.map(aliasPattern);
  const cache = new Map<string, number>();
  const index = (alias: string): number => {
    let hit = cache.get(alias);
    if (hit === undefined) {
      hit = patterns.findIndex((p) => p.test(alias));
      cache.set(alias, hit);
    }
    return hit;
  };
  return { patterns, index, test: (a) => index(a) >= 0 };
}

/** Texto para comparar termos: minúsculas, sem acento, espaços colapsados. */
export function foldText(s: string): string {
  // atalho: texto só ASCII não tem acento a tirar (a normalização NFD é a parte cara)
  if (/^[\x20-\x7e]*$/.test(s)) return s.toLowerCase().replace(/ {2,}/g, ' ').trim();
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Casador de um termo (palavra ou expressão) com fronteira de palavra, sem caixa e sem acento, sobre um texto JÁ
 * dobrado por `foldText` (o avaliador dobra cada texto uma vez por quadro e testa todos os termos sobre ele).
 */
export function foldedTermMatcher(term: string): (folded: string) => boolean {
  const folded = foldText(term);
  if (!folded) return () => false;
  const body = folded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])${body}(?=$|[^\\p{L}\\p{N}])`, 'u');
  return (text) => re.test(text);
}

/** O mesmo sobre o texto cru (dobra a cada chamada; para uso avulso). */
export function termMatcher(term: string): (text: string) => boolean {
  const test = foldedTermMatcher(term);
  return (text) => test(foldText(text));
}
