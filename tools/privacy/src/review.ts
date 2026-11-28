/**
 * Revisão MANUAL (W15, `cli.ts radicais`): radicais de UMA palavra dos arquivos de mídia dos jogos que aparecem num
 * alvo. O dicionário os pula DE PROPÓSITO (`createDictionary`: "um radical de uma palavra só é palavra do dicionário" —
 * casaria texto comum); o nome com a extensão continua entrando sempre. Mas uma faixa de música com nome próprio, citada
 * como exemplo num teste ou num doc, é conteúdo do jogo — esta revisão lista os candidatos para uma pessoa decidir.
 * Não bloqueia; a palavra achada só sai no terminal (`--reveal`). Puro (recebe os termos e o alvo).
 */
import { COMMON_WORDS } from './common-words.ts';
import { BINARY_EXTENSIONS, PRIVACY_CONFIG } from './config.ts';
import type { RawTerm } from './dictionary.ts';
import { subwords, wordStream } from './normalize.ts';
import type { Target } from './sources.ts';

/**
 * Radicais de UMA palavra (≥ `minLetters` letras — padrão: o mínimo de um nome de pessoa, 4 — fora das palavras
 * comuns) dos nomes de arquivo, sem repetir.
 */
export function oneWordStems(files: Iterable<RawTerm>, minLetters = PRIVACY_CONFIG.minNameLetters): string[] {
  const out = new Set<string>();
  for (const t of files) {
    const base = t.text.split(/[\\/]/).pop() ?? t.text;
    const dot = base.lastIndexOf('.');
    if (dot <= 0) continue;
    const parts = subwords(base.slice(0, dot)).filter((p) => /[a-z]/.test(p));
    const [w] = parts;
    if (parts.length === 1 && w !== undefined && w.length >= minLetters && !COMMON_WORDS.has(w)) out.add(w);
  }
  return [...out].sort();
}

export interface StemHit {
  stem: string;
  /** Arquivos do alvo em que a palavra aparece (texto; os binários ficam de fora). */
  paths: string[];
}

/** Onde cada radical aparece como PALAVRA inteira (as mesmas fronteiras do casamento da varredura). */
export function findStems(target: Target, stems: readonly string[]): StemHit[] {
  const wanted = new Set(stems);
  const hits = new Map<string, string[]>();
  for (const f of target.files) {
    const dot = f.path.lastIndexOf('.');
    if (dot > f.path.lastIndexOf('/') && BINARY_EXTENSIONS.has(f.path.slice(dot + 1).toLowerCase())) continue;
    const seen = new Set<string>();
    for (const w of wordStream(Buffer.from(f.read()).toString('utf8')).words)
      if (wanted.has(w) && !seen.has(w)) {
        seen.add(w);
        const list = hits.get(w);
        if (list) list.push(f.path);
        else hits.set(w, [f.path]);
      }
  }
  return [...hits]
    .map(([stem, paths]) => ({ stem, paths }))
    .sort((a, b) => b.paths.length - a.paths.length || a.stem.localeCompare(b.stem));
}
