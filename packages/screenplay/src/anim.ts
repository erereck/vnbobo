/**
 * Animações do roteiro → efeitos da timeline (as 7 primitivas do formato, FORMATO §7): `anim=` (primitivas do
 * `palco*.json`) e o tremor. Puro. Dono: F8.03a.
 */
import type { Behavior, Effect, ObjectId } from '@vnbobo/format';
import { SHAKES } from './constants.ts';
import type { AnimPrimitiveConfig } from './types.ts';

export interface EffectOptions {
  readonly stageW: number;
  readonly stageH: number;
  /** `Effect.intensity` (só quando o formato tem o campo). */
  readonly intensity?: 'shake' | 'flash' | 'motion';
  /**
   * O papel da animação (ROTEIRO.md §9.4, v0.1), que só vale para os `move` marcados `deslocamento: true`:
   * `chegada` (a diretiva PÕE o objeto: `@entra`, `@fx`, `@objeto`) — o deslocamento sem repetição vira CHEGADA (o
   * objeto vem de -deslocamento até o lugar dele, que é o do palco estático); `saida` (`@sai`) — o deslocamento parte
   * do lugar e a animação sempre termina ESCONDIDA (sem esmaecer próprio, esmaece junto). O `move` sem a marca (ou com
   * repetição) é ênfase relativa, como na v0.
   */
  readonly role?: AnimRole;
}

/** O papel de uma animação (`EffectOptions.role`). */
export type AnimRole = 'chegada' | 'saida';

const repeatOf = (p: AnimPrimitiveConfig): Pick<Behavior, 'repeat' | 'autoReverse'> => ({
  ...(p.repetir === 'sempre'
    ? { repeat: 'indefinite' as const }
    : typeof p.repetir === 'number' && p.repetir > 1
      ? { repeat: p.repetir }
      : {}),
  ...(p.vaiEVolta ? { autoReverse: true } : {}),
});

/** A primitiva roda uma vez só (sem `repetir` nem `vaiEVolta`)? */
const once = (p: AnimPrimitiveConfig): boolean => !p.vaiEVolta && (p.repetir === undefined || p.repetir === 1);

/**
 * Primitivas → um efeito no objeto. `class`: entrada se esmaece de 0 (ou se é uma CHEGADA com deslocamento), saída se
 * esmaece até 0 (ou se tem o papel `saida`), ênfase no resto.
 */
export function primitivesEffect(target: ObjectId, prims: readonly AnimPrimitiveConfig[], opts: EffectOptions): Effect {
  const behaviors: Behavior[] = [];
  let cls: Effect['class'] = 'emph';
  let shown = false;
  let fadesOut = false;
  for (const p of prims) {
    const delay = p.atraso ?? 0;
    const dur = p.ms ?? 500;
    const rep = repeatOf(p);
    switch (p.primitiva) {
      case 'fade':
      case 'esmaecer': {
        const de = p.de ?? 0;
        const para = p.para ?? 1;
        if (de === 0 && para >= 1) {
          cls = 'entr';
          shown = true;
          behaviors.push(
            { type: 'set', attr: 'style.visibility', to: 'visible', delay, dur: 1, fill: 'hold' },
            { type: 'animEffect', transition: 'in', filter: 'fade', delay, dur, ...rep },
          );
        } else if (de >= 1 && para === 0) {
          cls = 'exit';
          fadesOut = true;
          behaviors.push(
            { type: 'animEffect', transition: 'out', filter: 'fade', delay, dur, ...rep },
            { type: 'set', attr: 'style.visibility', to: 'hidden', delay: delay + dur, dur: 1, fill: 'hold' },
          );
        } else behaviors.push({ type: 'anim', attr: 'style.opacity', from: de, to: para, delay, dur, ...rep });
        break;
      }
      case 'escala':
      case 'scale':
        behaviors.push({
          type: 'animScale',
          from: [p.de ?? 1, p.de ?? 1],
          to: [p.para ?? 1, p.para ?? 1],
          delay,
          dur,
          ...rep,
        });
        break;
      case 'move':
      case 'mover': {
        const dx = (p.dx ?? 0) / opts.stageW;
        const dy = (p.dy ?? 0) / opts.stageH;
        // a CHEGADA vem de -deslocamento até o lugar (o do palco estático); a saída e a ênfase partem do lugar
        const arrive = opts.role === 'chegada' && p.deslocamento === true && once(p);
        if (arrive) {
          if (cls === 'emph') cls = 'entr';
          if (!shown)
            behaviors.push({ type: 'set', attr: 'style.visibility', to: 'visible', delay, dur: 1, fill: 'hold' });
          shown = true;
        }
        behaviors.push({
          type: 'animMotion',
          path: arrive ? `M ${round(-dx)} ${round(-dy)} L 0 0` : `M 0 0 L ${round(dx)} ${round(dy)}`,
          origin: 'layout',
          pathEditMode: 'relative',
          delay,
          dur,
          ...rep,
        });
        break;
      }
      case 'gira':
      case 'rotate':
      case 'girar':
        behaviors.push({ type: 'animRot', by: p.graus ?? 0, delay, dur, ...rep });
        break;
      default:
        break;
    }
  }
  // a saída sempre termina escondida: sem esmaecer próprio (e sem repetição sem fim), esmaece junto com o resto
  if (
    opts.role === 'saida' &&
    !fadesOut &&
    prims.some((p) => p.deslocamento === true) &&
    prims.every((p) => p.repetir !== 'sempre')
  ) {
    const start = Math.min(...prims.map((p) => p.atraso ?? 0));
    const end = Math.max(
      ...prims.map(
        (p) =>
          (p.atraso ?? 0) + (p.ms ?? 500) * (typeof p.repetir === 'number' ? p.repetir : 1) * (p.vaiEVolta ? 2 : 1),
      ),
    );
    cls = 'exit';
    behaviors.push(
      { type: 'animEffect', transition: 'out', filter: 'fade', delay: start, dur: Math.max(1, end - start) },
      { type: 'set', attr: 'style.visibility', to: 'hidden', delay: end, dur: 1, fill: 'hold' },
    );
  }
  return {
    target: { object: target },
    class: cls,
    start: 'with',
    delay: 0,
    ...(cls === 'emph' ? {} : { fill: 'hold' as const }),
    behaviors,
    ...(opts.intensity ? { intensity: opts.intensity } : {}),
  } as Effect;
}

/** Primitivas conhecidas (para a mensagem de erro). */
export const KNOWN_PRIMITIVES: readonly string[] = [
  'fade',
  'esmaecer',
  'escala',
  'scale',
  'move',
  'mover',
  'gira',
  'girar',
  'rotate',
];

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

/** O tremor: `ppt_x`/`ppt_y` oscilando em volta da posição base (fração da largura do palco). */
export function shakeEffect(target: ObjectId, strength: string, opts: EffectOptions): Effect {
  const s = SHAKES[strength] ?? (SHAKES['medio'] as { amplitude: number; ms: number });
  const ax = s.amplitude;
  const ay = round(s.amplitude * 0.5 * (opts.stageW / opts.stageH));
  const xs = [0, 1, -1, 0.8, -0.8, 0.5, -0.5, 0.2, 0];
  const ys = [0, -0.6, 0.5, -0.4, 0.6, -0.3, 0.2, -0.1, 0];
  const kf = (vals: number[], attr: 'ppt_x' | 'ppt_y', amp: number): Behavior => ({
    type: 'anim',
    attr,
    delay: 0,
    dur: s.ms,
    keyframes: vals.map((v, i) => ({
      t: round(i / (vals.length - 1)),
      value: v === 0 ? `#${attr}` : `#${attr}${v > 0 ? '+' : '-'}${round(Math.abs(v * amp))}`,
    })),
  });
  return {
    target: { object: target },
    class: 'emph',
    start: 'with',
    delay: 0,
    behaviors: [kf(xs, 'ppt_x', ax), kf(ys, 'ppt_y', ay)],
    ...(opts.intensity ? { intensity: opts.intensity } : {}),
  } as Effect;
}
