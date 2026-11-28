/**
 * Constantes do `vnbobo snapshot` e do `vnbobo revisao` (F8.13a, F8_DESENHO §4). Dono: F8.13a.
 */
export const SHEET_CONFIG = {
  /**
   * Versão das miniaturas em cache (entra na chave): mudou a captura, a sonda ou o formato da miniatura → sobe, e o
   * cache antigo deixa de valer sozinho.
   */
  version: 1,
  /** Edge instalado (NUNCA baixar navegadores — CLAUDE.md #5). */
  channel: 'msedge',
  /** `vnbobo snapshot`: 1280×720 por padrão; `--celular` = 800×360 (Android deitado). */
  viewport: { w: 1280, h: 720 },
  phone: { w: 800, h: 360 },
  /** `vnbobo revisao`: a miniatura é capturada a 640×360 (como a fidelidade) e gravada em JPEG. */
  thumb: { w: 640, h: 360, quality: 76 },
  /** Páginas do Edge em paralelo. */
  concurrency: 4,
  /** Uma página a mais a cada N capturas (até `concurrency`). */
  jobsPerPage: 25,
  /** Recarregar a página de captura a cada N slides (memória estável em capítulos longos). */
  reloadEvery: 150,
  /** Prazo de um slide parado (ms) antes de desistir dele. */
  stillTimeoutMs: 20_000,
  /** Prazo da página do player ficar pronta (ms). */
  readyTimeoutMs: 60_000,
  /**
   * "Igual" na métrica oficial da fidelidade (pixelmatch, limiar 0,1 por pixel): fração de pixels diferentes até a
   * qual duas capturas do mesmo slide contam como a mesma imagem (critério "snapshot = o player no `?still=`").
   */
  equalDiff: 0.005,
  /** Objeto de imagem cobrindo ao menos esta fração do palco = "tela cheia" (quando o projeto não diz a identidade). */
  fullscreenCover: 0.9,
  /** Vaga pelo centro do personagem (fração da largura do palco): abaixo = esquerda, acima = direita. */
  slotLeft: 0.36,
  slotRight: 0.64,
  /** Teto (ms) de cada `close` do Edge e do servidor no fim (o close pode travar com a máquina disputada). */
  closeCapMs: 15_000,
} as const;
