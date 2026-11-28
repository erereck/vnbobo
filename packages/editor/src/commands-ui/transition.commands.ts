/**
 * Comandos de TRANSIÇÕES (dono: E10 — docs/EDITOR.md §10; IDs planejados de `builtin.ts`): Transições ›
 * Visualizar (toca a transição de entrada no palco, vinda do slide anterior, com o `runTransition` do
 * jogo) e Aplicar a Todos (a transição deste slide em todos os slides do capítulo). A galeria, as
 * Opções de Efeito, a Duração e o Avançar Slide são controles da faixa (`transitions/transition.ribbon.tsx`).
 */
import type { EditorEnv } from '../app/env.tsx';
import { applyTransitionToAll } from '../doc/commands/transition.ts';
import { locateSlide } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { transitionLabel } from '../transitions/catalog.ts';
import { requestTransitionPreview, transitionExt } from '../transitions/view.ts';
import { st } from './helpers.ts';
import { TransitionIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

const current = (env: EditorEnv) => viewSlide(st(env).doc, st(env).selection.slide);

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'transition.preview',
    label: 'Visualizar',
    tip: 'Mostra a transição deste slide no palco, vindo do slide anterior (como no jogo).',
    icon: TransitionIcon,
    enabled: (env) => !!current(env)?.transition && !transitionExt(st(env).view).playing,
    run: (env) => {
      const id = st(env).selection.slide;
      if (id) requestTransitionPreview(env, id);
    },
  },
  {
    id: 'transition.applyAll',
    label: 'Aplicar a Todos',
    tip: 'Usa a transição deste slide (tipo, opções e duração) em todos os slides do capítulo. O Avançar Slide de cada um fica.',
    enabled: (env) => current(env) !== null,
    run: (env) => {
      const s = st(env);
      const id = s.selection.slide;
      const slide = current(env);
      if (!id || !slide || !s.doc) return;
      const place = locateSlide(s.doc.project, id);
      const chapter = place ? s.doc.project.chapters[place.ci] : undefined;
      const n = chapter?.sections.reduce((a, sec) => a + sec.slides.length, 0) ?? 0;
      if (s.dispatch(applyTransitionToAll, { slide: id })) {
        st(env).notify(
          'info',
          `Transição "${transitionLabel(slide.transition)}" em todos os ${n} slides de "${chapter?.title ?? ''}" (Ctrl+Z desfaz).`,
        );
      }
    },
  },
];
