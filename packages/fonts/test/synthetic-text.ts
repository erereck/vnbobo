/**
 * Texto SINTÉTICO em pt-BR para os testes de métrica da F8.11 (CLAUDE.md #3: nada de conteúdo de jogo). Vocabulário
 * comum, sorteado com semente (mesma saída em toda rodada), com os acentos, as aspas curvas, o travessão e as
 * reticências que a cobertura de glifos confere — e as sequências `fi`/`fl` (abertura fixa + vocabulário): a Gelasio
 * tem as ligaduras padrão fi/fl/ff/ffi/ffl, mais estreitas que o par da Georgia; o texto as traz SEMPRE, qualquer que
 * seja a semente, para a medida exercitar a única diferença sistemática entre as duas (com as ligaduras desligadas,
 * como no player, elas somem).
 */

/** Palavras comuns do português (vocabulário genérico, SEM nomes próprios — a varredura de privacidade confere). */
const VOCAB = [
  'casa', 'tempo', 'caminho', 'manhã', 'coração', 'ação', 'você', 'também', 'água', 'árvore', 'pão', 'irmão',
  'música', 'último', 'lâmpada', 'janela', 'porta', 'cidade', 'rua', 'noite', 'dia', 'sol', 'chuva', 'vento',
  'estrela', 'mesa', 'cadeira', 'livro', 'papel', 'história', 'memória', 'escola', 'ônibus', 'café', 'açúcar',
  'maçã', 'feijão', 'rápido', 'devagar', 'sempre', 'nunca', 'talvez', 'então', 'porém', 'até', 'já', 'só', 'é',
  'está', 'estão', 'são', 'foi', 'será', 'pôde', 'têm', 'vêm', 'difícil', 'fácil', 'possível', 'útil', 'ótimo',
  'péssimo', 'conversa', 'pergunta', 'resposta', 'lembrança', 'esperança', 'emoção', 'canção', 'atenção',
  'opinião', 'questão', 'razão', 'mãos', 'olhos', 'cabeça', 'ombro', 'passo', 'volta', 'começo', 'fim', 'meio',
  'alguém', 'ninguém', 'cada', 'outro', 'mesmo', 'grande', 'pequeno', 'claro', 'escuro', 'quente', 'frio',
  // fi/fl (ligaduras padrão da Gelasio)
  'ficar', 'flor', 'afinal', 'filho', 'fila', 'confiança', 'reflexo', 'final', 'firme', 'perfil', 'fluxo', 'ofício',
  // maiúsculas acentuadas: palavras que começam com elas e ênfase em caixa alta (sem nomes próprios)
  'Água', 'Época', 'Índice', 'Ótimo', 'Último', 'Âncora', 'Êxito', 'Ônibus', 'Àquela', 'AÇÃO', 'LIÇÕES', 'CORAÇÃO',
  'MÃOS', 'PÕE',
]; // prettier-ignore

/** mulberry32: PRNG pequeno com semente (o `createRng` do runtime não é dependência deste pacote). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uma "palavra" do texto: o que fica entre espaços (pode levar pontuação colada ou ser só o travessão). */
export interface SyntheticText {
  tokens: string[];
  /** Quantos tokens são palavras (têm letra). */
  words: number;
  text: string;
}

const isWord = (t: string): boolean => /\p{L}/u.test(t);

/**
 * Abertura fixa: garante no texto TODOS os caracteres do critério (`Á É Í Ó Ú Â Ê Ô Ã Õ Ç À “ ” — …`) e as sequências
 * `fi`/`fl` qualquer que seja a semente.
 */
const OPENING = [
  '—', '“Água,', 'Época,', 'Índice,', 'Ótimo,', 'Último…', 'Âncora,', 'Êxito,', 'Ônibus,', 'Àquela', 'AÇÃO',
  'põe', 'LIÇÕES', 'à', 'mão.”', 'Afinal,', 'a', 'flor', 'ficou', 'no', 'fim', 'da', 'fila.',
]; // prettier-ignore

/**
 * `words` palavras: a abertura fixa e frases sorteadas de 5–13 palavras: maiúscula no começo; vírgula às vezes; fim
 * com `.`, `!`, `?` ou `…`; às vezes uma fala entre aspas curvas “…” ou aberta com travessão (— Palavra…).
 */
export function syntheticText(words = 200, seed = 0x5eed): SyntheticText {
  const r = rng(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const tokens: string[] = [...OPENING];
  let count = OPENING.filter(isWord).length;
  while (count < words) {
    const len = Math.min(5 + Math.floor(r() * 9), words - count);
    const style = r();
    const sentence: string[] = [];
    for (let i = 0; i < len; i++) {
      let w = pick(VOCAB);
      if (i === 0) w = w.charAt(0).toUpperCase() + w.slice(1);
      else if (r() < 0.12 && i < len - 1) w += ',';
      sentence.push(w);
    }
    const last = sentence.length - 1;
    sentence[last] = `${sentence[last]}${pick(['.', '.', '.', '!', '?', '…'])}`;
    if (style < 0.2) {
      sentence[0] = `“${sentence[0]}`;
      sentence[last] = `${sentence[last]}”`;
    } else if (style < 0.35) tokens.push('—');
    tokens.push(...sentence);
    count += len;
  }
  return { tokens, words: tokens.filter(isWord).length, text: tokens.join(' ') };
}
