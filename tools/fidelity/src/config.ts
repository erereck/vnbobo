/**
 * Constantes da checagem de sanidade (DECISOES #19). Tudo que é limiar mora aqui: a análise é
 * refeita a cada execução a partir dos dados guardados no cache (capturas e sondas), então
 * calibrar um limiar NÃO exige capturar de novo.
 */

/** Versão do formato do cache de capturas/sondas: mude quando a SONDA mudar (invalida o cache). */
export const PROBE_VERSION = 9;

/** Versão da observação das transições (cache próprio: `transitions-v<N>-…json`). */
export const TRANSITION_VERSION = 2;

export const FIDELITY_DEFAULTS = {
  viewport: { w: 640, h: 360 },
  /** Limiar por pixel do pixelmatch (0..1); 0.1 = padrão da biblioteca. Métrica oficial (`diff`). */
  threshold: 0.1,
  /** Edge instalado (channel do Playwright). */
  channel: 'msedge',
  concurrency: 4,
  mode: 'static',
} as const;

export const SANITY_CONFIG = {
  /** Palco padrão (pt). */
  stage: { w: 960, h: 540 },
  /** Recarregar a página a cada N slides (memória estável em execuções longas). */
  reloadEvery: 150,
  /** Tempo máximo de um `still` (ms) antes de desistir do slide. */
  stillTimeoutMs: 20_000,
  pixel: {
    /** Resolução da comparação tolerante (ordenação): 640×360 → 160×90 (cada célula = 6×6 pt). */
    lowW: 160,
    lowH: 90,
    /** Limiar do pixelmatch na baixa resolução (mais tolerante que a métrica oficial). */
    lowThreshold: 0.2,
    /** Mancha de diferença (componente conexa em baixa resolução) mínima para virar evidência. */
    minBlobCells: 24,
    /** Região de objeto: só objetos com área ≥ isto (células de baixa resolução) entram. */
    minRegionCells: 12,
    /** Fração da região de um objeto diferente do PowerPoint que vira evidência `pixel.region`. */
    regionDiff: 0.6,
  },
  geometry: {
    /** Diferença de posição (pt) do centro, acima da qual a caixa é "grosseiramente errada". */
    centerPt: 6,
    /** Diferença relativa de tamanho (fração) acima da qual o tamanho é "grosseiramente errado". */
    sizeFrac: 0.12,
    /** Diferença absoluta mínima de tamanho (pt) para contar (caixas pequenas). */
    sizePt: 4,
    /** DOM × formato no repouso (render): tolerância em pt. */
    renderPt: 1.5,
  },
  timeline: {
    /** Intervalo entre grupos sondados (ms). */
    groupGapMs: 400,
    /** Passo da amostragem: entre `minStepMs` e `maxStepMs`, ~`samplesPerGroup` amostras por grupo. */
    minStepMs: 20,
    maxStepMs: 200,
    samplesPerGroup: 150,
    /** Teto da janela sondada de um grupo (ms; grupos maiores são amostrados até aqui). */
    maxGroupMs: 30_000,
    /** Folga de tempo para "no mesmo momento" (ms), além de 1,5 passo da amostragem. */
    timeTolMs: 60,
    /** Movimento mínimo (pt) para contar como "moveu". */
    movePt: 2,
    /** Variação relativa mínima de tamanho para contar como "escalou". */
    scaleFrac: 0.03,
    /** Rotação mínima (graus). */
    rotDeg: 2,
    /** Opacidade intermediária (0..1) para contar como "esmaeceu". */
    fadeMin: 0.05,
    /** Salto entre duas amostras seguidas (pt por passo de 20 ms, escalado pelo passo) = descontinuidade. */
    jumpPtPer20Ms: 60,
    /** Diferença tolerada (pt) entre o deslocamento executado e o do caminho de movimento importado. */
    pathTolPt: 12,
    pathTolFrac: 0.25,
  },
  text: {
    /** Transbordo mínimo (pt) para contar. */
    overflowPt: 3,
    /** … e em fração da altura da 1ª linha. */
    overflowLineFrac: 0.35,
    /** Transbordo (em linhas) que vira `erro`. */
    errorLines: 2,
    /** Parte para fora do slide (pt) que conta como "cortado". */
    cutPt: 3,
    /** Altura da caixa de letra até esta fração do maior tamanho = o texto tem o tamanho do projeto. */
    sameSizeLineFrac: 1.6,
  },
  /** Conferências da onda 2 (`features.ts`). */
  features: {
    /** Região (célula tolerante 160×90) diferente até aqui = mesma finalidade sem ressalva. */
    regionOk: 0.2,
    /** … até aqui = mesma finalidade com diferença visível (aproximado). */
    regionApprox: 0.45,
    /** Diferença de cor MÉDIA da região (0..255) até aqui = mesma cor. */
    colorOk: 18,
    /** Fração das ocorrências dentro da régua para o veredito "confirmado". */
    shareOk: 0.9,
    /** Recortes (nosso × PowerPoint) gravados por conferência. */
    crops: 4,
    /** Bounce: quiques mínimos (altura ≥ `bouncePt`), repouso (pt) e "chão" da saída (pt). */
    minLandings: 3,
    bouncePt: 3,
    restPt: 2,
    floorPt: 4,
    /** Caminhos encadeados: salto máximo (pt) na emenda, além de 3× o passo típico. */
    chainJumpPt: 6,
    /** Fim do caminho: tolerância (pt) e fração do deslocamento. */
    chainEndPt: 12,
  },
  transitions: {
    /** Amostras (pares de slides) por tipo de transição observado no navegador. */
    perType: 2,
    /** Folga relativa da duração observada × `transitionDurationMs`. */
    durationTolFrac: 0.2,
    durationTolMs: 120,
  },
} as const;

/**
 * Esmaecer mínimo das transições exóticas no player — CÓPIA de `RUNTIME_CONFIG.fallbackTransitionMs`
 * (`@vnbobo/runtime`; ver `naturalDurationMs` em expect.ts: um teste confere).
 */
export const FALLBACK_TRANSITION_MS = 300;

/** Peso de cada severidade na ordenação (piores primeiro). */
export const SEVERITY_WEIGHT = { erro: 1000, aviso: 30, info: 0 } as const;
