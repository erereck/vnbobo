/**
 * Tipos das sondas que rodam na página do player (`page.ts`). Ficam num arquivo SEM DOM: o resto
 * da ferramenta (e a CLI, que importa `@vnbobo/fidelity` e é checada sem a lib DOM) usa só estes
 * tipos; o código da página é carregado por `import()` dinâmico (`loadPageFns`).
 */

export interface ProbeObject {
  id: string;
  /** Desenhado de fato: `visibility` computada, sem `content-visibility: hidden` na cadeia, opacidade > 0. */
  drawn: boolean;
  /** Opacidade acumulada (objeto × grupos). */
  op: number;
  /** Caixa do elemento no DOM (pt do palco): AABB do `.nv-o` transformado. */
  rect: [number, number, number, number];
  /** `baseBounds()` (pt) — a caixa que o render calcula pelo formato. */
  base: [number, number, number, number];
  /** Resultado de `visibleWhen` no estado inicial (só quando há). */
  when?: boolean;
  img?: { ok: number; broken: number };
  text?: {
    /** `.nv-text` (pt): esquerda, topo, direita, base. */
    box: [number, number, number, number];
    /** União dos retângulos das letras (nós de texto: área de conteúdo da fonte), pt. */
    content: [number, number, number, number] | null;
    /** Altura típica de linha (pt). */
    lineH: number;
    nowrap: boolean;
    /** Família computada do 1º trecho. */
    family: string;
  };
}

export interface StaticProbe {
  ok: boolean;
  error?: string;
  /** `stage.w ÷ largura do slide no DOM` (pt por px). */
  scale: number;
  objects: ProbeObject[];
  /** `.nv-o` no DOM sem objeto na visão (`data-nv-id`). */
  extraDom: string[];
  /** Famílias de `@font-face` com status `error`. */
  fontsFailed: string[];
  /** Total de `__vnbobo.errors()` agora (a análise faz a diferença). */
  errorsCount: number;
}

export interface TimelineArgs {
  /** Largura do palco (pt). */
  stageW: number;
  /** Objetos cujo estado é registrado a cada instante. */
  targets: string[];
  /** Objetos ocultos no início que a sonda mostra pelo mundo (`revealForProbe`) para sondar os efeitos deles. */
  reveal: string[];
  /** Objetos com efeitos em partes do texto: conta as partes visíveis. */
  parts: { id: string; kind: 'letters' | 'paragraphs' }[];
  /** Janela mínima por grupo (ms), calculada dos efeitos importados (inclui repetição infinita). */
  windows: Record<string, number>;
  gapMs: number;
  minStepMs: number;
  maxStepMs: number;
  samplesPerGroup: number;
  maxGroupMs: number;
  maxSamples: number;
}

export interface Trace {
  /** 1 = desenhado. */
  v: number[];
  op: number[];
  cx: number[];
  cy: number[];
  w: number[];
  h: number[];
  rot: number[];
  sx: number[];
  sy: number[];
  /** Índice em `clips` (0 = sem recorte). */
  clip: number[];
  /** Partes de texto visíveis (letras ou parágrafos), quando pedido. */
  parts?: number[];
  partsTotal?: number;
}

export interface TimelineProbe {
  ok: boolean;
  error?: string;
  /** Grupos na ordem sondada: chave, início no relógio sondado, fim compilado, gatilho. */
  groups: { key: string; start: number; end: number; window: number; trigger: string }[];
  times: number[];
  traces: Record<string, Trace>;
  /** Textos de recorte (`clip-path`) vistos; índice 0 = nenhum. */
  clips: string[];
  /** Avisos da compilação (`CompiledTimeline.warnings`). */
  warnings: string[];
}

/** Uma amostra das camadas do palco durante uma transição (`pageStartRecorder`). */
export interface TransitionFrame {
  t: number;
  /** Slide atual do jogo naquele quadro. */
  current: string | null;
  kids: { id: string | null; slide: boolean; op: number; tf: string; clip: string; vis: string; bg: string }[];
}

/** Funções da página (assinaturas sem DOM), carregadas de `page.ts` por `loadPageFns`. */
export interface PageFns {
  pageFreezeAnimated(assets: string[]): Promise<{ frozen: number; failed: number }>;
  pageStaticProbe(stage: { w: number; h: number }): StaticProbe;
  pageTimelineProbe(args: TimelineArgs): TimelineProbe;
  pageHasHooks(): boolean;
  pageReady(ms: number): Promise<void>;
  pageStill(args: { id: string; mode: 'static' | 'end'; ms: number }): Promise<void>;
  pageErrors(): string[];
  pageSlideRect(): { x: number; y: number; width: number; height: number } | null;
  pageStartRecorder(): void;
  pageStopRecorder(): TransitionFrame[];
  pageTapToPlay(): Promise<void>;
  pageGameState(): { slide: string | null; timings: { slide: string; transitionMs: number }[] };
  pageGoto(id: string): Promise<void>;
}

/** Carrega as funções da página (`import()` com URL calculada: a CLI não checa o DOM delas). */
export async function loadPageFns(): Promise<PageFns> {
  const url = new URL('./page.ts', import.meta.url).href;
  return (await import(url)) as PageFns;
}
