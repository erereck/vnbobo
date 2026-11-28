/**
 * Conversa da página com o Worker das FERRAMENTAS DE IMAGEM (M1). A imagem vai como `Blob` (sem copiar os bytes na
 * página); a prévia volta como `ImageBitmap` já no tamanho da janela (transferida); o resultado final, como `Blob`
 * PNG + o SHA-256 — a página só monta a `AssetEntry` e despacha o comando. Nenhum trabalho de pixel na página: a
 * interface não trava (critério (b): nenhuma tarefa longa > 50 ms na thread principal).
 */
import type { ColorOp } from '@vnbobo/format';
import type { Stroke } from './marks.ts';

/** Tamanho máximo da prévia (px de tela). */
export interface PreviewSize {
  maxW: number;
  maxH: number;
}

export interface RemoveBgParams {
  /** ΔE76 ou `'auto'` (pelo ruído da borda). */
  tolerance: number | 'auto';
  strokes: readonly Stroke[];
}

export interface TransparentParams {
  color: readonly [number, number, number];
  tolerance: number;
  contiguous: { x: number; y: number } | null;
}

/**
 * Cores ASSADAS nos pixels (as "Definir Cor Transparente" exatas do começo da lista — `opsToBake` em
 * `doc/commands/image-tools.ts`), com a tolerância do formato da ORIGINAL (`mime` da `AssetEntry`, detectado pelos
 * bytes — a mesma do build): o PNG derivado as contém. Cor Transparente: nos pixels de PARTIDA (a prévia e o
 * conta-gotas veem o que o slide mostra). Remover Plano de Fundo: no RESULTADO (a sugestão continua lendo a foto
 * inteira, com o fundo opaco — é o que ela separa melhor).
 */
export interface OpenBake {
  ops: readonly ColorOp[];
  mime?: string;
}

/** Tolerância máxima aceita pelo motor (ΔE76): acima disso o custo da inundação dispara (a janela vai até 40 e 60). */
export const MAX_TOLERANCE = 60;

/** Acima disto (pixels) a janela avisa que cada passo pode levar vários segundos. */
export const BIG_IMAGE_PX = 24_000_000;

export type ToImageWorker =
  | { type: 'open'; id: number; session: number; blob: Blob; preview: PreviewSize; bake?: OpenBake }
  | { type: 'removeBg'; id: number; session: number; params: RemoveBgParams; preview: PreviewSize }
  | { type: 'transparent'; id: number; session: number; params: TransparentParams; preview: PreviewSize }
  | { type: 'original'; id: number; session: number; preview: PreviewSize }
  | { type: 'pick'; id: number; session: number; x: number; y: number }
  | { type: 'encode'; id: number; session: number; dpi?: { x: number; y: number } }
  | { type: 'close'; id: number; session: number }
  /**
   * Assar `colorOps` (pasta do computador). `canvas`: decodificar SEMPRE pelo `createImageBitmap` (sem o PNG exato) —
   * só para a medida que compara os dois caminhos (`e2e/F7-M1-remove-bg.ts`).
   */
  | {
      type: 'bake';
      id: number;
      blob: Blob;
      ops: readonly ColorOp[];
      mime?: string;
      canvas?: boolean;
      /**
       * Efeitos Artísticos (27/10): acima disto (px) a imagem é REDUZIDA (média de área) ANTES das operações — o palco
       * do editor (`COLOR_BAKE.maxPixels`). Ausente = tamanho natural (a pasta do computador, como o build).
       */
      maxPixels?: number;
    }
  /**
   * Efeitos Artísticos (27/10, `src/artistic/`): BASE reduzida de uma imagem para as miniaturas da galeria e a prévia
   * do palco — decodifica uma vez, aplica as operações de cor NÃO artísticas no tamanho natural (`ops`) e guarda uma
   * cópia de no máximo `maxPixels` com o nome `token`. Sem `blob` = a imagem de AMOSTRA sintética (nada selecionado).
   */
  | {
      type: 'fxBase';
      id: number;
      token: string;
      blob?: Blob;
      ops: readonly ColorOp[];
      mime?: string;
      maxPixels: number;
    }
  /** Aplica `ops` (os efeitos artísticos, na ordem) à base `token` e devolve o PNG. Base esquecida = erro `FX_BASE_MISSING`. */
  | { type: 'fxApply'; id: number; token: string; ops: readonly ColorOp[] };

export interface OpenedReply {
  type: 'opened';
  id: number;
  w: number;
  h: number;
  /** O arquivo declara alfa. */
  hasAlpha: boolean;
  /** Decodificado sem o canvas (PNG exato) ou pelo canvas. */
  exact: boolean;
  ms: number;
}

export interface PreviewReply {
  type: 'preview';
  id: number;
  /** A prévia (com alfa) no tamanho pedido; `null` sem canvas (testes). */
  bitmap: ImageBitmap | null;
  /** Fração dos pixels que saíram (0..1). */
  removed: number;
  /** Tolerância usada (a automática, quando pedida). */
  tolerance: number;
  /** Tempo de cada parte (ms) no Worker. */
  ms: Readonly<Record<string, number>>;
  /** Remover Plano de Fundo: pixels na faixa da borda suave, buracos e ilhas (diagnóstico das medidas). */
  stats?: { band: number; projected: number; holes: number; islands: number; guarded: boolean };
}

export interface PickReply {
  type: 'picked';
  id: number;
  color: [number, number, number];
}

export interface EncodedReply {
  type: 'encoded';
  id: number;
  blob: Blob;
  /** SHA-256 (hex) dos bytes do PNG. */
  sha256: string;
  bytes: number;
  w: number;
  h: number;
  ms: Readonly<Record<string, number>>;
}

export interface BakedReply {
  type: 'baked';
  id: number;
  blob: Blob;
  exact: boolean;
  ms: number;
}

/** Base reduzida pronta (`fxBase`). */
export interface FxBaseReply {
  type: 'fxBased';
  id: number;
  w: number;
  h: number;
  ms: number;
}

/** Base com os efeitos (`fxApply`). */
export interface FxApplyReply {
  type: 'fxApplied';
  id: number;
  blob: Blob;
  w: number;
  h: number;
  ms: number;
}

/** Mensagem de erro do `fxApply` quando a base saiu da memória do Worker (o cliente manda a base de novo). */
export const FX_BASE_MISSING = 'FX_BASE_MISSING';

export type FromImageWorker =
  | OpenedReply
  | PreviewReply
  | PickReply
  | EncodedReply
  | BakedReply
  | FxBaseReply
  | FxApplyReply
  | { type: 'closed'; id: number }
  | { type: 'error'; id: number; message: string };
