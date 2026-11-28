/**
 * Aplicar Efeitos Artísticos (docs/EFEITOS_ARTISTICOS.md §3.2): cada gesto vira UMA entrada de Desfazer ("Efeito
 * Artístico: Lápis") para TODOS os alvos (multisseleção = um lote) — imagem pelo `setPicture`, forma com
 * preenchimento de imagem pelo `setFill`, fundo do slide pelo `setBackground` (os três já seguem o alcance "Aplicar a"
 * da F5). Arrastar um controle deslizante = PRÉVIA numa transação do store (sem história; a assadura reduzida da
 * prévia em `color-bake.ts`) e soltar = UMA entrada.
 *
 * Também mora aqui o estado de VISÃO da aba (`view.ext.artistic`): a camada ativa, "Empilhar" e o Comparar.
 */
import type { ColorOp } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { setBackground, setFill, setPicture } from '../doc/commands/format.ts';
import type { Transaction } from '../doc/store.ts';
import { step, type BatchStep } from '../doc/transaction.ts';
import { setArtisticBakePreview } from '../insert/color-bake.ts';
import { ioView } from '../io/view.ts';
import { artisticOf, artisticTargets, withArtistic, type ArtTarget, type ArtisticOp } from './model.ts';

// ---------------------------------------------------------------------------
// Estado de visão
// ---------------------------------------------------------------------------

export const ARTISTIC_EXT = 'artistic';

export interface ArtisticViewExt {
  /** Camada ativa (índice na lista; `null` = a última). */
  layer: number | null;
  /** A galeria EMPILHA o próximo efeito (até 3) em vez de trocar. */
  stack: boolean;
}

export const ARTISTIC_DEFAULTS: ArtisticViewExt = Object.freeze({ layer: null, stack: false });

export function artisticExt(view: { ext: Readonly<Record<string, unknown>> }): ArtisticViewExt {
  return (view.ext[ARTISTIC_EXT] as ArtisticViewExt | undefined) ?? ARTISTIC_DEFAULTS;
}

export function setArtisticExt(env: EditorEnv, patch: Partial<ArtisticViewExt>): void {
  const st = env.store.getState();
  const cur = artisticExt(st.view);
  const next = { ...cur, ...patch };
  if (next.layer !== cur.layer || next.stack !== cur.stack) st.setViewExt(ARTISTIC_EXT, next);
}

// ---------------------------------------------------------------------------
// Alvos e gestos
// ---------------------------------------------------------------------------

/** Os alvos de agora (seleção do slide; sem seleção, o fundo de imagem do slide). */
export function currentTargets(env: EditorEnv, opts: { background?: boolean } = {}): ArtTarget[] {
  const s = env.store.getState();
  return artisticTargets(s.doc, s.selection.slide, s.selection.objects, opts);
}

/** O projeto aceita edição (não é só leitura)? */
export const canEdit = (env: EditorEnv): boolean => ioView(env.store.getState()).readOnly === null;

/** Os passos que gravam `ops(t)` em cada alvo (só os que mudam). */
export function stepsFor(targets: readonly ArtTarget[], ops: (t: ArtTarget) => ColorOp[]): BatchStep[] {
  const out: BatchStep[] = [];
  for (const t of targets) {
    const next = ops(t);
    if (JSON.stringify(next) === JSON.stringify(t.ref.colorOps ?? [])) continue;
    const ref = { ...t.ref };
    if (next.length) ref.colorOps = next;
    else delete ref.colorOps;
    if (t.kind === 'image') out.push(step(setPicture, { slide: t.slide, ids: [t.id], colorOps: next }));
    else if (t.kind === 'shapeFill')
      out.push(step(setFill, { slide: t.slide, ids: [t.id], fill: { ...t.fill, image: ref } }));
    else out.push(step(setBackground, { slides: [t.slide], fill: { ...t.fill, image: ref } }));
  }
  return out;
}

/** Os passos de uma MUDANÇA da lista de artísticos (`change(lista do alvo, alvo)`). */
export function changeSteps(
  targets: readonly ArtTarget[],
  change: (list: ArtisticOp[], t: ArtTarget) => ArtisticOp[],
): BatchStep[] {
  return stepsFor(targets, (t) => withArtistic(t.ref.colorOps, change(artisticOf(t.ref.colorOps), t)));
}

/** Aviso único por gesto: imagem com versão vetorial (o efeito usa a versão em imagem). */
function svgNotice(env: EditorEnv, targets: readonly ArtTarget[]): void {
  if (targets.some((t) => t.ref.svg))
    env.store.getState().notify('info', 'O efeito usa a versão em imagem (PNG); a versão vetorial (SVG) fica sem ele.');
}

/**
 * Aplica uma mudança a TODOS os alvos numa entrada (`label` = o nome no Desfazer). `false` = nada mudou ou nada para
 * mudar. `coalesceKey`: digitar num campo (mesma chave em até 1 s = uma entrada).
 */
export function applyArtisticChange(
  env: EditorEnv,
  change: (list: ArtisticOp[], t: ArtTarget) => ArtisticOp[],
  label: string,
  o: { coalesceKey?: string; targets?: readonly ArtTarget[] } = {},
): boolean {
  endGesture(env);
  const targets = o.targets ?? currentTargets(env);
  if (!targets.length) {
    env.store.getState().notify('info', 'Selecione uma imagem (ou uma forma com imagem) para aplicar o efeito.');
    return false;
  }
  if (!canEdit(env)) return false;
  const steps = changeSteps(targets, change);
  if (!steps.length) return false;
  const ok = env.store
    .getState()
    .dispatchBatch(label, steps, o.coalesceKey ? { coalesceKey: o.coalesceKey } : undefined);
  if (ok) svgNotice(env, targets);
  return ok;
}

// ---------------------------------------------------------------------------
// Gesto de controle deslizante (prévia → soltar grava)
// ---------------------------------------------------------------------------

interface Gesture {
  tx: Transaction;
  targets: readonly ArtTarget[];
  label: string;
}

let gesture: Gesture | null = null;

/**
 * PRÉVIA de um gesto (arrastar um controle deslizante): a 1ª chamada abre uma transação; as seguintes trocam a prévia.
 * A história não muda e o documento não fica sujo até `endGesture(env, true)`.
 */
export function previewGesture(
  env: EditorEnv,
  change: (list: ArtisticOp[], t: ArtTarget) => ArtisticOp[],
  label: string,
  only?: readonly ArtTarget[],
): boolean {
  if (!canEdit(env)) return false;
  if (!gesture || !gesture.tx.active) {
    const targets = only ?? currentTargets(env);
    if (!targets.length) return false;
    if (gesture) setArtisticBakePreview(false);
    gesture = { tx: env.store.getState().begin(label), targets, label };
    setArtisticBakePreview(true);
  }
  // cada prévia parte dos alvos de ANTES do gesto (as prévias não se somam)
  const steps = changeSteps(gesture.targets, change);
  const st = env.store.getState();
  const before = gesture.tx;
  before.cancel();
  if (!st.doc) return false;
  const tx = st.begin(label);
  gesture = { ...gesture, tx };
  for (const s of steps) tx.preview(s.command, s.args as never);
  return true;
}

/** Termina o gesto: `commit` = UMA entrada; senão a prévia some. Sem gesto = nada. */
export function endGesture(env: EditorEnv, commit = false): boolean {
  const g = gesture;
  if (!g) return false;
  gesture = null;
  setArtisticBakePreview(false);
  if (!g.tx.active) return false;
  if (!commit) {
    g.tx.cancel();
    return false;
  }
  const ok = g.tx.commit({ label: g.label });
  if (ok) svgNotice(env, g.targets);
  return ok;
}

/** Há um gesto em andamento? */
export const gestureActive = (): boolean => !!gesture?.tx.active;
