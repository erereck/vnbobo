/**
 * Painel de Animação — as LINHAS (PURO; dono: E10). A sequência principal na ordem, com o número do
 * PASSO onde um grupo começa (0 = o grupo automático do começo; 1, 2… = cada "Ao Clicar"), o símbolo
 * da família (entrada/ênfase/saída/trajetória/mídia ou Personalizada), o nome do objeto e do efeito e a
 * barra de tempo (início e fim na prévia, grupos em fila — como a linha do tempo do PowerPoint). Cada
 * sequência interativa vem depois, com o título "Gatilho: <objeto>".
 */
import type { Effect, ObjectId, Slide } from '@vnbobo/format';
import { effectLabel, matchPreset, type PresetFamily } from '../../animation/presets.ts';
import { MAIN_SEQ, sequenceGroups, sequenceTimings, spanFor, type EffectRef } from '../../animation/timing.ts';

export interface AnimationRow {
  readonly ref: EffectRef;
  readonly key: string;
  /** Número do passo no começo de um grupo ("0", "1"…), senão `null`. */
  readonly step: string | null;
  readonly family: PresetFamily | 'custom';
  readonly object: ObjectId;
  readonly objectName: string;
  readonly label: string;
  readonly effect: Effect;
  /** Barra de tempo em frações do total da sequência. */
  readonly left: number;
  readonly width: number;
  /** Início/fim na prévia (ms) e o Atraso relativo. */
  readonly start: number;
  readonly end: number;
  readonly rel: number;
}

export interface AnimationSection {
  readonly seq: number;
  readonly title: string | null;
  readonly rows: readonly AnimationRow[];
  /** Duração total da sequência (ms, grupos em fila). */
  readonly total: number;
}

const memo = new WeakMap<Slide, readonly AnimationSection[]>();

/** Nomes dos objetos do slide (inclusive filhos de grupo). */
function names(slide: Slide): Map<ObjectId, string> {
  const out = new Map<ObjectId, string>();
  const walk = (list: Slide['objects']): void => {
    for (const o of list) {
      out.set(o.id, o.name || o.id);
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return out;
}

export function animationSections(slide: Slide | null): readonly AnimationSection[] {
  if (!slide) return [];
  const hit = memo.get(slide);
  if (hit) return hit;
  const tl = slide.timeline;
  const span = spanFor(slide);
  const nameOf = names(slide);
  const seqs = [MAIN_SEQ, ...(tl?.interactive ?? []).map((_, k) => k)];
  const out: AnimationSection[] = [];
  for (const seq of seqs) {
    const groups = sequenceGroups(tl, seq) ?? [];
    const timings = sequenceTimings(groups, seq, span);
    const total = Math.max(1, ...timings.map((t) => t.end));
    const rows: AnimationRow[] = [];
    let n = 0;
    let click = 0;
    groups.forEach((g, gi) => {
      if (g.trigger === 'click') click++;
      g.effects.forEach((effect, pos) => {
        const t = timings[n] as (typeof timings)[number];
        const m = matchPreset(effect);
        const step = pos === 0 ? (g.trigger === 'click' ? String(click) : gi === 0 ? '0' : null) : null;
        rows.push({
          ref: { seq, index: n },
          key: `${seq}:${n}`,
          step,
          family: m ? m.preset.family : 'custom',
          object: effect.target.object,
          objectName: nameOf.get(effect.target.object) ?? effect.target.object,
          label: effectLabel(effect),
          effect,
          left: t.start / total,
          width: Math.max(0.01, (t.end - t.start) / total),
          start: t.start,
          end: t.end,
          rel: t.rel,
        });
        n++;
      });
    });
    if (!rows.length && seq !== MAIN_SEQ) continue;
    const trigger = seq === MAIN_SEQ ? null : tl?.interactive?.[seq]?.trigger;
    out.push({ seq, title: trigger ? `Gatilho: ${nameOf.get(trigger) ?? trigger}` : null, rows, total });
  }
  memo.set(slide, out);
  return out;
}
