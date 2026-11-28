/**
 * Ações do FORMATAR sobre a seleção (dono: E08): os controles da faixa e o painel chamam AQUI, que
 * despacham os comandos de `doc/commands/format.ts` — um gesto = uma entrada; campo digitado
 * coalesce (`coalesceKey`) durante a edição pendente. Sem seleção, o preenchimento vale para o
 * PLANO DE FUNDO do slide (como o painel do PowerPoint sem nada selecionado).
 */
import type { ColorOp, Effects, Fill, Line, ObjectId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { similarTargets } from '../../clipboard/state.ts';
import { commandLabel, type DocCommand } from '../../doc/command.ts';
import {
  setBackground,
  setEffects,
  setFill,
  setLine,
  setPicture,
  setTextBox,
  type SetTextBoxArgs,
} from '../../doc/commands/format.ts';
import { transformObjects, type ObjectTransform } from '../../doc/commands/objects.ts';
import { step } from '../../doc/transaction.ts';
import { selectionOf } from './model.ts';

interface Opts {
  /** Coalescência (digitar num campo): mesma chave em até 1 s = uma entrada. */
  coalesceKey?: string;
}

function target(env: EditorEnv): { slide: string; ids: ObjectId[] } | null {
  const s = env.store.getState();
  const slide = s.selection.slide;
  if (!slide || !s.doc) return null;
  return { slide, ids: [...s.selection.objects] };
}

const opts = (o?: Opts) => (o?.coalesceKey ? { coalesceKey: o.coalesceKey } : undefined);

/**
 * Alvos do preenchimento/contorno/efeitos: com o conjunto de "Selecionar Semelhantes em Todos os Slides" ativo (E06,
 * `similarTargets`) e a seleção dentro dele, TODOS os semelhantes — só a propriedade mexida, numa entrada (pedido 5 do
 * E06, aplicado pelo arquiteto na W6; o Pincel leva tudo, como no PowerPoint). Senão, a seleção do slide.
 */
function paintTargets(env: EditorEnv, t: { slide: string; ids: ObjectId[] }): { slide: string; ids: ObjectId[] }[] {
  const all = similarTargets(env);
  if (!all || all.length < 2 || !t.ids.length) return [t];
  const here = all.find((x) => x.slide === t.slide);
  return here && t.ids.every((id) => here.ids.includes(id)) ? all : [t];
}

/** Um passo por slide alvo: um slide = `dispatch` direto; vários = um lote (uma entrada) e a barra diz quantos. */
function dispatchPaint<A extends { slide: string; ids: readonly ObjectId[] }>(
  env: EditorEnv,
  cmd: DocCommand<A>,
  targets: readonly { slide: string; ids: ObjectId[] }[],
  args: (t: { slide: string; ids: ObjectId[] }) => A,
  o?: Opts,
): boolean {
  const st = env.store.getState();
  if (targets.length === 1) return st.dispatch(cmd, args(targets[0]!), opts(o));
  const first = args(targets[0]!);
  const label = commandLabel(cmd, first);
  const ok = st.dispatchBatch(
    label,
    targets.map((t) => step(cmd, args(t))),
    opts(o),
  );
  if (ok && !o?.coalesceKey) {
    const n = targets.reduce((k, t) => k + t.ids.length, 0);
    st.notify('info', `${label}: ${n} objetos semelhantes em ${targets.length} slides (Ctrl+Z desfaz).`);
  }
  return ok;
}

interface FillOpts extends Opts {
  /**
   * Painel em modo "Formatar Plano de Fundo": o preenchimento vai SEMPRE para o fundo do slide,
   * mesmo com objetos selecionados (o painel mostra o fundo, não a seleção).
   */
  background?: boolean;
}

/** Preenchimento da seleção (ou do fundo do slide: sem seleção ou no modo Plano de Fundo). */
export function applyFill(env: EditorEnv, fill: Fill, o?: FillOpts): boolean {
  const t = target(env);
  if (!t) return false;
  const st = env.store.getState();
  if (o?.background || !t.ids.length) return st.dispatch(setBackground, { slides: [t.slide], fill }, opts(o));
  return dispatchPaint(env, setFill, paintTargets(env, t), (x) => ({ slide: x.slide, ids: x.ids, fill }), o);
}

/** Contorno: campos mesclados em cada objeto; `null` = Sem Contorno. */
export function applyLine(env: EditorEnv, line: Partial<Line> | null, unset?: (keyof Line)[], o?: Opts): boolean {
  const t = target(env);
  if (!t || !t.ids.length) return false;
  return dispatchPaint(
    env,
    setLine,
    paintTargets(env, t),
    (x) => ({ slide: x.slide, ids: x.ids, line, ...(unset ? { unset } : {}) }),
    o,
  );
}

export function applyEffects(env: EditorEnv, set: Partial<Effects>, unset: (keyof Effects)[] = [], o?: Opts): boolean {
  const t = target(env);
  if (!t || !t.ids.length) return false;
  return dispatchPaint(env, setEffects, paintTargets(env, t), (x) => ({ slide: x.slide, ids: x.ids, set, unset }), o);
}

/** Imagens selecionadas (diretas). */
function imageIds(env: EditorEnv): ObjectId[] {
  return selectionOf(env)
    .objects.filter((x): boolean => x.kind === 'image')
    .map((x) => x.id);
}

/** Transparência das imagens (0..1 → `alpha` = 1 − t). */
export function applyPictureTransparency(env: EditorEnv, transparency: number, o?: Opts): boolean {
  const slide = env.store.getState().selection.slide;
  const ids = imageIds(env);
  if (!slide || !ids.length) return false;
  const alpha = 1 - Math.max(0, Math.min(1, transparency));
  return env.store.getState().dispatch(setPicture, { slide, ids, alpha: alpha >= 1 ? null : alpha }, opts(o));
}

/**
 * Operações de cor: cada imagem recebe `change(ops dela)` (Cor troca só a parte de cor e mantém as
 * Correções e a Cor Transparente de cada uma) — várias imagens = um lote, uma entrada.
 */
export function applyColorOps(
  env: EditorEnv,
  change: (ops: readonly ColorOp[]) => ColorOp[],
  label = 'Cor da Imagem',
  o?: Opts,
): boolean {
  const { slide, objects } = selectionOf(env);
  const images = objects.filter((x): boolean => x.kind === 'image');
  if (!slide || !images.length) return false;
  const steps = images.map((img) =>
    step(setPicture, { slide, ids: [img.id], colorOps: change((img.kind === 'image' && img.image.colorOps) || []) }),
  );
  const st = env.store.getState();
  return steps.length === 1
    ? st.dispatch(setPicture, steps[0]!.args as Parameters<typeof setPicture.apply>[1], opts(o))
    : st.dispatchBatch(label, steps, opts(o));
}

/** Caixa de Texto (margens, ancoragem, quebra). */
export function applyTextBox(env: EditorEnv, args: Omit<SetTextBoxArgs, 'slide' | 'ids'>, o?: Opts): boolean {
  const t = target(env);
  if (!t || !t.ids.length) return false;
  return env.store.getState().dispatch(setTextBox, { slide: t.slide, ids: t.ids, ...args }, opts(o));
}

/**
 * Tamanho/posição/rotação (Tamanho e Propriedades, caixas da faixa): cada objeto selecionado
 * recebe os campos pedidos no referencial do pai (como o PowerPoint mostra). Com "Bloquear
 * proporção", mudar um lado muda o outro na mesma razão.
 */
export function applyTransform(
  env: EditorEnv,
  patch: Omit<ObjectTransform, 'id'>,
  lockAspect = false,
  o?: Opts,
): boolean {
  const { slide, objects } = selectionOf(env);
  if (!slide || !objects.length) return false;
  const items: ObjectTransform[] = objects
    .filter((x) => !x.locked)
    .map((x) => {
      const t: ObjectTransform = { id: x.id, ...patch };
      if (lockAspect && x.w > 0 && x.h > 0) {
        if (patch.w !== undefined && patch.h === undefined) t.h = (patch.w * x.h) / x.w;
        if (patch.h !== undefined && patch.w === undefined) t.w = (patch.h * x.w) / x.h;
      }
      return t;
    });
  if (!items.length) return false;
  const label =
    patch.rot !== undefined ? 'Girar' : patch.x !== undefined || patch.y !== undefined ? 'Posição' : 'Tamanho';
  return env.store.getState().dispatch(transformObjects, { slide, items, label }, opts(o));
}
