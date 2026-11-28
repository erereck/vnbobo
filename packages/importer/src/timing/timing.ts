/**
 * `p:timing` → `Timeline` e `p:transition` → `Transition` + `Advance`.
 *
 * Regras (protótipo `pptx2web.py` §timing, validado nos 4.215 efeitos; FORMATO §5.1 e §7):
 * - NÃO mapear presets: converter os comportamentos primitivos (`p:set`, `p:anim` com
 *   `tavLst`/fórmulas — preservadas, inclusive `.3` sem zero —, `p:animEffect`,
 *   `p:animMotion` — caminho normalizado removendo SÓ o `E` final ISOLADO; expoentes como
 *   `1.66667E-6` ficam —, `p:animScale`, `p:animRot` em graus, `p:cmd`); `cTn@tmFilter` →
 *   `tmFilter`; `animClr` e afins → `unsupported`. O `$` dentro de `fmla` é o VALOR interpolado
 *   (FORMATO §7.2): o importador só PRESERVA `value` + `fmla` de cada quadro-chave.
 * - `mainSeq`: um `EffectGroup` por `p:par` de clique; `trigger: auto` quando há
 *   `evt=onBegin` ou atraso numérico; delays dos efeitos são SOMADOS até o grupo
 *   (o PowerPoint já grava os tempos de "após o anterior").
 * - `interactiveSeq` com gatilho `p:spTgt` → `InteractiveSequence` (+ `restart`). O descarte do
 *   `ppaction://media` redundante no gatilho (`anim.triggerMediaDropped`) é das ações (T05).
 * - `p:iterate` (`lt`/`wd`/`el`, `tmPct`/`tmAbs`), `p:txEl/p:pRg`, `bldP animBg`.
 * - `p:audio`/`p:video` (`cMediaNode`: vol, numSld, repeat, showWhenStopped) →
 *   devolvidos em `media` para o módulo de shapes mesclar no `MediaObject`.
 * - Transição: tipo (`p:fade thruBlk`, `p159:morph option`, `p14:*`…), duração com
 *   ORIGEM: `p14:dur` → `msSource: explicit`; senão, tipo novo (`p14:*`/`p159:*`) →
 *   `typeDefault` (`TRANSITION_DEFAULT_MS`, ou `ms` do import); senão `spd` (ausente = fast)
 *   → `speed` + `speed`; opções exóticas em `raw` (→ `SlideOrigin.raw`); `advClick`/`advTm`,
 *   `p:sndAc` (som, ver `pendingSound`). Exóticas → `type: 'other'` + `original`.
 *
 * Implementação: `timeline.ts` (timing), `transition.ts` (transição + `resolveTransitionSound`),
 * `values.ts` (leitura de valores OOXML). Detalhes e números medidos: seção T04 do CONTRACT.md.
 *
 * Dono: agente IMPORTER-TIMING.
 */
import type { Advance, MediaSpec, ObjectId, Timeline, Transition } from '@vnbobo/format';
import type { SlideContext } from '../context.ts';
import { convertTimingImpl } from './timeline.ts';
import { convertTransitionImpl } from './transition.ts';

/** Propriedades de mídia vindas da timeline, por objeto. */
export type MediaTimingInfo = Pick<
  MediaSpec,
  'volume' | 'loop' | 'playAcrossSlides' | 'hideWhenStopped' | 'fullscreen'
> & {
  object: ObjectId;
};

export interface TimingResult {
  timeline?: Timeline;
  media: MediaTimingInfo[];
}

/** W19 (PPTX-04): o "Som" de um efeito (`p:subTnLst/p:audio/p:sndTgt`) pedido ao orquestrador. */
export interface EffectSoundRequest {
  /** `r:embed` do `p:sndTgt` (relação do slide). */
  rId: string;
  /** `p:sndTgt@name` (pode trazer pasta: use só o nome do arquivo). */
  name: string;
  /** `cMediaNode@vol` (0..1; `mute` = 0). */
  volume: number;
}

/**
 * Cria (ou reaproveita) o objeto de áudio que toca o som do efeito e devolve o ID dele; `null` = sem som (parte
 * ausente, formato que o navegador não toca — quem cria avisa).
 */
export type EffectSoundHook = (req: EffectSoundRequest) => ObjectId | null;

export interface TimingOptions {
  /** W19 (PPTX-04): ausente = o som do efeito continua só avisado (`anim.approx` do `p:subTnLst`). */
  effectSound?: EffectSoundHook;
}

/**
 * Converte `p:timing` do slide. `spidToObject` mapeia `spid` (shapeId) → ObjectId dos
 * objetos já convertidos (efeitos com alvo inexistente → aviso e descartados).
 */
export function convertTiming(
  sctx: SlideContext,
  spidToObject: ReadonlyMap<number, ObjectId>,
  opts: TimingOptions = {},
): TimingResult {
  return convertTimingImpl(sctx, spidToObject, opts);
}

/** Som de transição cujos bytes ainda não foram lidos (a leitura do pacote é assíncrona). */
export interface PendingSound {
  /** Parte da mídia no pacote (`ppt/media/audio1.wav`). */
  part: string;
  /** Nome original do arquivo (sem caminho). */
  name: string;
  loop?: boolean;
}

export interface TransitionResult {
  transition?: Transition;
  advance: Advance;
  /**
   * XML canônico (`serializeXml`) de opções de transição sem campo no formato, por nome do
   * elemento (ex. `p15:prstTrans`). O orquestrador mescla em `SlideOrigin.raw`.
   */
  raw?: Record<string, string>;
  /**
   * Som de transição a registrar: o orquestrador (assíncrono) chama `resolveTransitionSound`
   * (`timing/transition.ts`), que lê os bytes, registra o asset e preenche `transition.sound`.
   */
  pendingSound?: PendingSound;
}

export function convertTransition(sctx: SlideContext): TransitionResult {
  return convertTransitionImpl(sctx);
}
