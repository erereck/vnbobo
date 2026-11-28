/**
 * Comandos de ANIMAÇÕES (dono: E10 — docs/EDITOR.md §10; IDs planejados de `builtin.ts`): Animações ›
 * Visualizar (toca no palco; de novo = parar), Painel de Animação, **Pincel de Animação** (Alt+Shift+C —
 * `animation/painter.ts`) e Mover Antes/Depois. A galeria, as Opções de Efeito, Adicionar Animação e o
 * Intervalo (Iniciar/Duração/Atraso) são controles da faixa (`animation/animation.ribbon.tsx`).
 */
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { PaintBrushRegular } from '@fluentui/react-icons/svg/paint-brush';
import { StopRegular } from '@fluentui/react-icons/svg/stop';
import type { EditorEnv } from '../app/env.tsx';
import { disarmPainter, painterSource, togglePainter } from '../animation/painter.ts';
import { flattenSequence } from '../animation/timing.ts';
import { activeEffects, animationExt, requestPlay, setAnimationExt, stopPlay } from '../animation/view.ts';
import { moveAnimations } from '../doc/commands/animation.ts';
import { timelineSlide } from '../doc/slide-view.ts';
import { st } from './helpers.ts';
import { AnimationIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

const hasEffects = (env: EditorEnv): boolean => {
  const s = st(env);
  const tl = timelineSlide(s.doc, s.selection.slide)?.timeline;
  return !!tl && (tl.main.some((g) => g.effects.length > 0) || !!tl.interactive?.length);
};

const active = (env: EditorEnv) => {
  const s = st(env);
  return activeEffects(s.doc, s.selection, s.view);
};

/** Pode mover as animações ativas (todas numa sequência, e há para onde ir)? */
export function canMove(env: EditorEnv, by: -1 | 1): boolean {
  const a = active(env);
  if (!a.slide || !a.refs.length) return false;
  const seq = a.refs[0]?.seq ?? -1;
  if (a.refs.some((r) => r.seq !== seq)) return false;
  const n = flattenSequence(timelineSlide(st(env).doc, a.slide)?.timeline, seq).length;
  return by < 0 ? a.refs.some((r) => r.index > 0) : a.refs.some((r) => r.index < n - 1);
}

/** Mover Antes/Depois as animações ativas (a seleção do painel acompanha). */
export function move(env: EditorEnv, by: -1 | 1): void {
  const a = active(env);
  if (!a.slide || !a.refs.length) return;
  const n = flattenSequence(timelineSlide(st(env).doc, a.slide)?.timeline, a.refs[0]?.seq ?? -1).length;
  if (!st(env).dispatch(moveAnimations, { slide: a.slide, refs: a.refs, by })) return;
  // a seleção do painel acompanha (as que podiam andar andaram)
  if (a.fromPane) {
    const set = new Set(a.refs.map((r) => r.index));
    const refs = a.refs.map((r) => {
      const j = r.index + by;
      return j >= 0 && j < n && !set.has(j) ? { ...r, index: j } : r;
    });
    setAnimationExt(env, { refs });
  }
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'animation.preview',
    label: 'Visualizar',
    describe: (env) => (animationExt(st(env).view).playing ? 'Parar' : 'Visualizar'),
    tip: 'Toca as animações deste slide no palco, como no jogo (de novo = parar).',
    icon: AnimationIcon,
    enabled: (env) => animationExt(st(env).view).playing || hasEffects(env),
    checked: (env) => animationExt(st(env).view).playing,
    run: (env) => {
      const s = st(env);
      if (animationExt(s.view).playing || animationExt(s.view).play) return stopPlay(env);
      if (s.selection.slide) requestPlay(env, s.selection.slide);
    },
  },
  {
    id: 'animation.stop',
    label: 'Parar',
    icon: StopRegular,
    enabled: (env) => animationExt(st(env).view).playing,
    run: (env) => stopPlay(env),
  },
  {
    id: 'animation.pane',
    label: 'Painel de Animação',
    tip: 'Lista as animações do slide na ordem: Iniciar, Duração, Atraso, reordenar, Reproduzir.',
    icon: AnimationIcon,
    enabled: (env) => st(env).doc !== null,
    checked: (env) => st(env).view.taskPane === 'animation',
    run: (env) => st(env).setView({ taskPane: st(env).view.taskPane === 'animation' ? null : 'animation' }),
  },
  {
    id: 'animation.painter',
    label: 'Pincel de Animação',
    tip:
      'Copia a animação do objeto selecionado: clique no objeto que vai receber — ou selecione slides nas ' +
      'miniaturas e aperte Alt+Shift+C para aplicar nos objetos SEMELHANTES (mesmo papel, forma e lugar, ou mesmo nome).',
    icon: PaintBrushRegular,
    keys: ['Alt+Shift+C'],
    enabled: (env) =>
      animationExt(st(env).view).painter !== null || painterSource(st(env).doc, st(env).selection) !== null,
    checked: (env) => animationExt(st(env).view).painter !== null,
    run: (env) => togglePainter(env),
  },
  {
    id: 'animation.cancelPainter',
    label: 'Cancelar o Pincel de Animação',
    keys: ['Escape'],
    // escopo "slides" (atrás do Esc do palco, que limpa a seleção — o pincel desarma junto pelo `watchPainter`): com o
    // pincel armado e nada selecionado, o Esc é dele, como no PowerPoint (pedido 2 do E10, W6)
    scope: 'slides',
    keyWhen: (env) => animationExt(st(env).view).painter !== null,
    enabled: (env) => animationExt(st(env).view).painter !== null,
    run: (env) => disarmPainter(env),
  },
  {
    id: 'animation.moveEarlier',
    label: 'Mover Antes',
    tip: 'Toca esta animação antes na ordem.',
    icon: ArrowUpRegular,
    enabled: (env) => canMove(env, -1),
    run: (env) => move(env, -1),
  },
  {
    id: 'animation.moveLater',
    label: 'Mover Depois',
    tip: 'Toca esta animação depois na ordem.',
    icon: ArrowDownRegular,
    enabled: (env) => canMove(env, 1),
    run: (env) => move(env, 1),
  },
];
