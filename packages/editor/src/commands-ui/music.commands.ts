/**
 * Comandos de MÚSICA (dono: E08 — docs/EDITOR.md §11.6): Jogo › Músicas (painel `music`), Reprodução ›
 * Reproduzir (ouvir o áudio selecionado no editor) e **Reproduzir em Segundo Plano** (janela com o
 * slide final — `src/music/background.overlay.tsx`). Os controles da Reprodução (Volume, Iniciar,
 * Tocar entre slides) e a Música do Slide (Transições) estão em `src/music/music.ribbon.tsx`.
 */
import { MusicNote2Regular } from '@fluentui/react-icons/svg/music-note';
import { StopRegular } from '@fluentui/react-icons/svg/stop';
import type { EditorEnv } from '../app/env.tsx';
import type { MediaObject } from '@vnbobo/format';
import { musicExt, openBackgroundDialog, playPreview, stopPreview } from '../music/state.ts';
import { selectedAudio } from '../panes/format/model.ts';
import { st } from './helpers.ts';
import { PlaybackIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

function audio(env: EditorEnv): MediaObject | null {
  return selectedAudio(env) as MediaObject | null;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'game.music',
    label: 'Músicas',
    tip: 'Faixas de música do projeto, volume, repetir e em que slides cada uma toca.',
    icon: MusicNote2Regular,
    enabled: (env) => st(env).doc !== null,
    checked: (env) => st(env).view.taskPane === 'music',
    run: (env) => st(env).setView({ taskPane: st(env).view.taskPane === 'music' ? null : 'music' }),
  },
  {
    id: 'playback.play',
    label: 'Reproduzir',
    describe: (env) => (musicExt(st(env).view).playing ? 'Parar' : 'Reproduzir'),
    tip: 'Ouve o áudio selecionado aqui no editor (de novo = parar).',
    icon: PlaybackIcon,
    enabled: (env) => audio(env) !== null || musicExt(st(env).view).playing !== null,
    checked: (env) => musicExt(st(env).view).playing !== null,
    run: (env) => {
      if (musicExt(st(env).view).playing) return stopPreview(env.store);
      const a = audio(env);
      if (a) playPreview(env, a.media.asset, a.media.volume ?? 1);
    },
  },
  {
    id: 'playback.stop',
    label: 'Parar',
    icon: StopRegular,
    enabled: (env) => musicExt(st(env).view).playing !== null,
    run: (env) => stopPreview(env.store),
  },
  {
    id: 'playback.background',
    label: 'Reproduzir em Segundo Plano',
    tip: 'Vira música de fundo: deste slide até o slide escolhido (bgm explícito na faixa toda); o ícone sai do slide.',
    icon: MusicNote2Regular,
    enabled: (env) => audio(env) !== null,
    run: (env) => {
      const a = audio(env);
      const slide = st(env).selection.slide;
      if (a && slide) openBackgroundDialog(env, slide, a.id);
    },
  },
];
