/**
 * Constantes do pipeline de assets (regra do Erick: constantes em config). Medidas de
 * referência: análise §4.10 (série SUB 506 MB → ~32,5 MB sem música; 1 versão WebP 1080p).
 */

/**
 * Versão do pipeline: entra na chave do cache. Suba quando a SAÍDA de uma conversão mudar
 * (fórmula, codificador, regra de tamanho) para invalidar o cache. 2 = GIF redimensionado quadro
 * a quadro; JPEG original sem miniatura JFIF/MPF/dados após o EOI. 3 = JPEG original só com
 * SOF0/1/2 de 8 bits; BMP com máscara alfa e todos os alfas = 0 sai opaco.
 */
export const ASSET_PIPELINE_VERSION = 3;

export const ASSET_PIPELINE_DEFAULTS = {
  /**
   * Resolução de referência do palco para dimensionar imagens. Também é o teto das imagens sem
   * uso em slide (tabelas, módulos): no máximo o palco inteiro (× `zoomFactor`).
   */
  targetStagePx: { w: 1920, h: 1080 },
  /** Folga sobre o maior tamanho exibido (zoom/telas densas). */
  zoomFactor: 1,
  webpQuality: 80,
  /** Esforço do codificador WebP (0..6; 4 = padrão do libwebp). */
  webpEffort: 4,
  /** Imagens com lado maior que isto são sempre reduzidas. */
  maxSidePx: 4096,
  /**
   * Só redimensiona se a escala ficar ABAIXO disto: reduzir 5–10 % quase não economiza e
   * borra (cada reamostragem perde nitidez).
   */
  resizeThreshold: 0.9,
  /**
   * Imagens de saída com até tantos pixels também são codificadas em WebP SEM PERDAS; fica a
   * menor (ícones e artes chapadas costumam sair menores e perfeitas). Animações: sempre.
   */
  losslessMaxPixels: 512 * 512,
  /** Teto do fator de `animScale` considerado no tamanho exibido. */
  maxAnimScale: 4,
  /** Conversões simultâneas (cada uma já usa as threads do libvips). */
  concurrency: 4,
  /**
   * Áudio (W8, DECISOES #20): AAC-LC em `.m4a` (MP4 com edit list — o atraso do codificador é
   * compensado pelo próprio arquivo), escolhido por MEDIÇÃO nas faixas reais (CONTRACT, "W8"): toca
   * no Chrome do Android e no Safari do iPhone; no Edge a duração fica a ≤ 1 ms do original e o
   * `currentTime = trimStart` cai a ≤ 3 ms do ponto pedido em 13 de 16 buscas, máx. 39 ms (MP3 VBR
   * errava até 278 ms). Taxa para ESTÉREO; faixa mono sai mono com a metade.
   */
  audioBitrateKbps: 96,
  /** Acima disto (Hz) a faixa é reamostrada para 48 kHz (o resto mantém a taxa de origem). */
  audioMaxSampleRate: 48000,
  /**
   * MP3/M4A já tocam em todo lugar: só são trocados se o AAC economizar pelo menos esta fração
   * (senão fica o original — música já pequena não perde qualidade à toa). WAV também segue a regra
   * (na prática sempre converte); formato que não toca em todo lugar (OGG…) converte sempre.
   */
  audioMinSavings: 0.1,
  /**
   * Conferência de sanidade da saída: duração apresentada (edit list do MP4) × duração da origem
   * (`music-metadata`). Passou disto (ms, ou 2 % da duração, o maior) → fica o original (nota).
   * Não é a medida de precisão (essa é no navegador: ver CONTRACT); a leitura do MP3 pelo
   * `music-metadata` conta o atraso/enchimento do LAME (≈ 25–70 ms a mais que o navegador).
   */
  audioDurationGuardMs: 250,
  /** Codificações de áudio simultâneas (cada ffmpeg usa ~1 núcleo). 0 = automático (núcleos − 1, até 8). */
  audioConcurrency: 0,
  /** Tempo máximo de UMA codificação (ms); passou → fica o original (nota). */
  audioTimeoutMs: 300_000,
} as const;

export interface AssetPipelineSettings {
  targetStagePx: { w: number; h: number };
  zoomFactor: number;
  webpQuality: number;
  webpEffort: number;
  maxSidePx: number;
  resizeThreshold: number;
  losslessMaxPixels: number;
  maxAnimScale: number;
  concurrency: number;
  audioBitrateKbps: number;
  audioMaxSampleRate: number;
  audioMinSavings: number;
  audioDurationGuardMs: number;
  audioConcurrency: number;
  audioTimeoutMs: number;
}

export function pipelineSettings(over?: Partial<AssetPipelineSettings>): AssetPipelineSettings {
  return { ...ASSET_PIPELINE_DEFAULTS, ...over };
}
