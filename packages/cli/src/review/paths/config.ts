/**
 * Constantes do `vnbobo caminhos` (F8.13b; F8_DESENHO §4). Dono: F8.13b.
 *
 * Tudo o que é número de conduta (limites de laço, relógio, leitura estimada) mora aqui — nunca solto no código.
 */
export const PATHS_CONFIG = {
  /** Semente do RNG do jogo em TODOS os caminhos (o mesmo roteiro → a mesma transcrição). */
  seed: 'vnbobo-caminhos',
  /** Passo do relógio do jogo enquanto espera algo acontecer (ms de jogo). */
  tickMs: 50,
  /**
   * Quanto tempo de JOGO um slide pode ficar sem sair do lugar antes de o caminho ser dado como parado (ms). Cobre
   * auto-avanço (`afterMs`), `wait` e timelines longas; o relógio é conduzido, então isto não custa tempo real.
   */
  stuckGameMs: 120_000,
  /** Teto do `view.ready()` (ms reais): sob o happy-dom as imagens não decodificam, não há o que esperar. */
  readyTimeoutMs: 1,
  /**
   * "Laços até a 2ª volta" (F8_DESENHO §4): um slide pode aparecer no MESMO caminho até `loopVisitBase` + o maior
   * número de opções de um menu do capítulo vezes (um menu de ordem livre de N opções volta N vezes). Passou disso, o
   * caminho é cortado como "laço" (e o relatório diz onde).
   */
  loopVisitBase: 2,
  /**
   * Fase 2 (F8.14): o laço conta por PASSAGEM pela seção (rejogar a seção na mesma partida recomeça as voltas). Um
   * slide pode aparecer no caminho inteiro até `maxPassagesPerSlide` × o limite de uma passagem — o teto que corta o
   * laço ENTRE seções (A → B → A …), em que cada volta é uma passagem nova.
   */
  maxPassagesPerSlide: 4,
  /** Teto absoluto de entradas de slide num caminho (proteção contra grafos gigantes em laço). */
  maxEntriesPerPath: 200_000,
  /** Teto de caminhos explorados (cada um cobre ao menos uma opção nova; senão a exploração para). */
  maxPaths: 500,
  /** Leitura estimada: palavras por minuto do texto das caixas (leitura de VN, pt-BR). */
  readingWordsPerMinute: 200,
  /** Leitura estimada: custo fixo de cada caixa (o toque, o olhar para o palco), ms. */
  boxOverheadMs: 700,
  /** Leitura estimada: custo de cada escolha (ler as opções e decidir), ms. */
  choiceMs: 4_000,
} as const;
