/**
 * Tipos da checagem de sanidade (DECISOES #19): achados por slide, com CATEGORIA (o que está
 * errado), CAMADA (onde: importação, render, runtime, player, pixel) e severidade.
 */
import type { ChapterId, FidelitySummary, ObjectId, Rect, SlideId } from '@vnbobo/format';

/** (a) objeto · (b) geometria · (c) animação/transição · (d) texto · (e) erro · pixel (só ordena). */
export type SanityCategory = 'objeto' | 'geometria' | 'animacao' | 'transicao' | 'texto' | 'erro' | 'pixel';

/** Onde o problema foi visto: XML original × projeto, projeto × DOM, timeline executada, player, pixels. */
export type SanityLayer = 'importacao' | 'render' | 'runtime' | 'player' | 'pixel';

export type SanitySeverity = 'erro' | 'aviso' | 'info';

export interface SanityCodeInfo {
  category: SanityCategory;
  layer: SanityLayer;
  severity: SanitySeverity;
  /** Descrição pt-BR (legenda do relatório). */
  description: string;
}

/** Catálogo dos achados (código → categoria, camada, severidade padrão, descrição). */
export const SANITY_CODES = {
  // ---- importação: XML original (local/extract) × projeto importado ----
  'import.objectMissing': {
    category: 'objeto',
    layer: 'importacao',
    severity: 'erro',
    description: 'forma do XML original sem objeto no projeto e sem aviso de remoção',
  },
  'import.objectExtra': {
    category: 'objeto',
    layer: 'importacao',
    severity: 'aviso',
    description: 'objeto do projeto sem forma correspondente no XML original',
  },
  'import.hidden': {
    category: 'objeto',
    layer: 'importacao',
    severity: 'aviso',
    description: 'objeto oculto no projeto e visível no original (ou o contrário)',
  },
  'import.geometry': {
    category: 'geometria',
    layer: 'importacao',
    severity: 'erro',
    description: 'caixa do objeto no projeto longe da caixa do XML original',
  },
  'import.effectMissing': {
    category: 'animacao',
    layer: 'importacao',
    severity: 'erro',
    description: 'efeito do XML original ausente do projeto (sem aviso)',
  },
  'import.effectExtra': {
    category: 'animacao',
    layer: 'importacao',
    severity: 'aviso',
    description: 'efeito do projeto sem efeito correspondente no XML original',
  },
  'import.effectTarget': {
    category: 'animacao',
    layer: 'importacao',
    severity: 'erro',
    description: 'efeito aplicado a OUTRO objeto que o do original',
  },
  'import.effectKind': {
    category: 'animacao',
    layer: 'importacao',
    severity: 'erro',
    description: 'efeito trocado (classe, preset ou comportamentos diferentes do original)',
  },
  'import.effectTiming': {
    category: 'animacao',
    layer: 'importacao',
    severity: 'aviso',
    description: 'efeito em outro momento (grupo, gatilho ou atraso diferentes do original)',
  },
  'import.transition': {
    category: 'transicao',
    layer: 'importacao',
    severity: 'erro',
    description: 'transição do slide diferente da do original (tipo ou direção)',
  },
  'import.slide': {
    category: 'objeto',
    layer: 'importacao',
    severity: 'aviso',
    description: 'slide do original sem slide no projeto (ou o contrário)',
  },
  // ---- render: projeto × DOM montado (repouso, `?still=&mode=static`) ----
  'render.objectMissing': {
    category: 'objeto',
    layer: 'render',
    severity: 'erro',
    description: 'objeto que devia aparecer não foi desenhado (ausente, oculto ou transparente no DOM)',
  },
  'render.objectExtra': {
    category: 'objeto',
    layer: 'render',
    severity: 'erro',
    description: 'objeto desenhado que não devia aparecer (ou elemento sem objeto no projeto)',
  },
  'render.hiddenByLogic': {
    category: 'objeto',
    layer: 'render',
    severity: 'info',
    description: 'objeto escondido por `visibleWhen` no estado inicial (lógica do jogo; o PowerPoint mostra)',
  },
  'render.geometry': {
    category: 'geometria',
    layer: 'render',
    severity: 'erro',
    description: 'caixa desenhada (DOM) diferente da caixa do projeto',
  },
  'render.imageBroken': {
    category: 'erro',
    layer: 'render',
    severity: 'erro',
    description: 'imagem que não carregou',
  },
  // ---- runtime: efeitos importados × o que o player EXECUTA (timeline amostrada no DOM) ----
  'anim.endState': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'erro',
    description: 'depois do efeito o objeto não ficou como devia (entrada invisível / saída ainda visível)',
  },
  'anim.startState': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'aviso',
    description: 'antes da entrada o objeto já estava visível (aparece antes da hora)',
  },
  'anim.notExecuted': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'erro',
    description: 'efeito sem nenhuma mudança visível durante a janela dele',
  },
  'anim.channels': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'aviso',
    description: 'animação executada diferente da importada (ex.: devia mover e só esmaeceu)',
  },
  'anim.timing': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'aviso',
    description: 'a mudança aconteceu fora do momento do efeito importado',
  },
  'anim.path': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'aviso',
    description: 'caminho de movimento terminou longe do fim do caminho importado',
  },
  'anim.jump': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'aviso',
    description: 'salto de posição no meio de um efeito (descontinuidade)',
  },
  'anim.approx': {
    category: 'animacao',
    layer: 'runtime',
    severity: 'info',
    description: 'parte do efeito não é desenhada (comportamento sem suporte ou filtro aproximado; DECISOES #19)',
  },
  'anim.probe': {
    category: 'erro',
    layer: 'runtime',
    severity: 'aviso',
    description: 'não foi possível sondar a timeline deste slide',
  },
  'transition.approx': {
    category: 'transicao',
    layer: 'runtime',
    severity: 'info',
    description: 'transição aproximada pelo player (exótica → esmaecer etc.; DECISOES #19)',
  },
  'transition.observed': {
    category: 'transicao',
    layer: 'runtime',
    severity: 'erro',
    description: 'o player executou outra transição (ou outra duração) na amostra observada no Edge',
  },
  // ---- texto ----
  'text.overflow': {
    category: 'texto',
    layer: 'render',
    severity: 'aviso',
    description: 'texto transborda a caixa',
  },
  'text.cut': {
    category: 'texto',
    layer: 'render',
    severity: 'erro',
    description: 'texto transborda a caixa e sai do slide (cortado)',
  },
  'text.font': {
    category: 'texto',
    layer: 'player',
    severity: 'erro',
    description: 'fonte que não carregou (texto com a fonte genérica)',
  },
  // ---- player ----
  'player.console': {
    category: 'erro',
    layer: 'player',
    severity: 'erro',
    description: 'erro/aviso no console do navegador',
  },
  'player.request': {
    category: 'erro',
    layer: 'player',
    severity: 'erro',
    description: 'pedido HTTP que falhou (asset faltando)',
  },
  'player.errors': {
    category: 'erro',
    layer: 'player',
    severity: 'aviso',
    description: 'erro registrado pelo jogo (`__vnbobo.errors()`)',
  },
  'player.still': {
    category: 'erro',
    layer: 'player',
    severity: 'erro',
    description: 'o slide não montou no `?still=`',
  },
  // ---- pixel (só ordena; nunca vira erro sozinho) ----
  'pixel.region': {
    category: 'pixel',
    layer: 'pixel',
    severity: 'info',
    description: 'região do objeto muito diferente do render do PowerPoint',
  },
  'pixel.unexplained': {
    category: 'pixel',
    layer: 'pixel',
    severity: 'info',
    description: 'mancha de diferença onde não há objeto nosso (o PowerPoint desenha algo que não desenhamos?)',
  },
} as const satisfies Record<string, SanityCodeInfo>;

export type SanityCode = keyof typeof SANITY_CODES;

export interface Finding {
  code: SanityCode;
  category: SanityCategory;
  layer: SanityLayer;
  severity: SanitySeverity;
  /** Mensagem pt-BR específica do caso (só IDs e números; nada de texto do jogo). */
  message: string;
  objectId?: ObjectId;
  /** `cTn id` do efeito (rastreabilidade com o XML). */
  effectId?: number;
  /** Caixa (pt do palco) para destacar no relatório. */
  box?: Rect;
  data?: Record<string, string | number | boolean | null>;
}

/** Contexto conhecido do slide (avisos do importador que explicam diferenças de pixel). */
export interface KnownApprox {
  code: string;
  count: number;
}

export interface SlidePixels {
  /** Métrica oficial (pixelmatch 640×360, `threshold`). */
  diff: number;
  diffPixels: number;
  /** Comparação tolerante em baixa resolução (ordena). */
  diffLow: number;
}

export interface SlideSanity {
  slideId: SlideId;
  chapter: ChapterId;
  section: string;
  /** Posição 1-based no arquivo original (nome do render `sNNNN.png`). */
  index: number;
  hidden: boolean;
  /** Arquivos relativos à pasta do relatório. */
  shot?: string;
  render?: string;
  diffImage?: string;
  pixels?: SlidePixels;
  findings: Finding[];
  known: KnownApprox[];
  /** Pontuação de ordenação (maior = pior). */
  score: number;
  /** Tempos da captura (ms). */
  timings?: { still: number; probe: number; timeline: number };
  /** Captura reaproveitada do cache. */
  cached?: boolean;
  /** Efeitos sondados × efeitos com alvo visual no slide. */
  effects?: { probed: number; total: number };
}

/** Transição observada no navegador (amostra por tipo). */
export interface TransitionAudit {
  type: string;
  dir?: string;
  throughBlack?: boolean;
  from: SlideId;
  to: SlideId;
  expectedKind: string;
  observedKind: string;
  expectedMs: number;
  observedMs: number | null;
  /** Sentido do MOVIMENTO esperado (`push`/`cover`/`pull`/`wipe`: o `dir`; `split`: `in`/`out`). */
  expectedDir?: string;
  /** Sentido observado nos quadros (`null` = não se aplica ou não deu para medir). */
  observedDir?: string | null;
  ok: boolean;
  note?: string;
}

/** Conferência pedida na onda 2 (PLANO_F0, "Entradas da onda 2", T12). */
export interface FeatureCheck {
  id: string;
  title: string;
  /** Ocorrências no projeto (slides/objetos). */
  occurrences: { slideId: SlideId; objectId?: ObjectId; note?: string }[];
  /** Medidas (ex.: diferença da região × PowerPoint, saltos, direção do wipe). */
  measures: Record<string, number | string>;
  verdict: 'confirmado' | 'aproximado' | 'divergente' | 'sem-ocorrencia' | 'nao-verificavel';
  notes: string[];
  /** Recortes (nosso × PowerPoint) relativos à pasta do relatório. */
  crops?: { slideId: SlideId; ours: string; ref?: string; label?: string }[];
}

export interface SanityRunInfo {
  projectId: string;
  generatedAt: string;
  mode: 'static' | 'end';
  baseUrl: string;
  /** Impressão digital do player servido (cache). */
  player: string;
  durationMs: number;
  slides: number;
  captured: number;
  cached: number;
  failed: number;
  /** Capítulos sem pasta de XML original (checagens de importação puladas). */
  noXml: ChapterId[];
  /** Capítulos sem renders do PowerPoint (sem pixels). */
  noRenders: ChapterId[];
  /** Capítulos na ordem do projeto (ordem das tabelas do relatório). */
  chapters?: ChapterId[];
}

/** `sanity.json` (formato próprio da ferramenta, fora do formato do projeto). */
export interface SanityReport {
  format: 'novelo-sanity/1';
  run: SanityRunInfo;
  summary: FidelitySummary;
  /** Contagens por categoria/severidade/código. */
  totals: {
    bySeverity: Record<SanitySeverity, number>;
    byCategory: Record<string, { erro: number; aviso: number; info: number; slides: number }>;
    byCode: Record<string, number>;
    slidesWithFindings: number;
  };
  slides: SlideSanity[];
  transitions: TransitionAudit[];
  features: FeatureCheck[];
}
