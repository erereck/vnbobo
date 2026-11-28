/**
 * Apresentação de Slides (E12; docs/EDITOR.md §9 e §3.6): F5 = Do Começo (do CAPÍTULO), Shift+F5 =
 * Do Slide Atual, Do Começo do Jogo (título → Novo Jogo), Jogar no Celular (QR), "Ver como Celular" e
 * o Esc que encerra a apresentação (escopo `preview`: com a prévia aberta só ele vale). Os IDs e as
 * teclas são os planejados em `builtin.ts` — o botão da faixa e o ▶ da barra de status passam a
 * funcionar sem editar `tabs.ts`.
 */
import { HomeRegular } from '@fluentui/react-icons/svg/home';
import { PhoneRegular } from '@fluentui/react-icons/svg/phone';
import { PhoneLaptopRegular } from '@fluentui/react-icons/svg/phone-laptop';
import type { EditorEnv } from '../app/env.tsx';
import { closePreview, openPreview, patchPreviewExt, previewExt } from '../preview/view.ts';
import { st } from './helpers.ts';
import { PlayCurrentIcon, PlayIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** Dá para abrir a prévia agora? (projeto aberto, nenhuma janela modal, prévia fechada) */
function canPlay(env: EditorEnv): boolean {
  const s = st(env);
  return s.doc !== null && env.assets !== null && s.view.preview === null && s.view.modals.length === 0;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'show.fromStart',
    label: 'Do Começo',
    tip: 'Joga o capítulo atual desde o início, com o estado inicial (F5).',
    icon: PlayIcon,
    keys: ['F5'],
    global: true,
    enabled: canPlay,
    run: (env) => void openPreview(env.store, 'chapter'),
  },
  {
    id: 'show.fromCurrent',
    label: 'Do Slide Atual',
    tip: 'Joga a partir do slide selecionado (Shift+F5).',
    icon: PlayCurrentIcon,
    keys: ['Shift+F5'],
    global: true,
    enabled: canPlay,
    run: (env) => void openPreview(env.store, 'current'),
  },
  {
    id: 'show.fromGameStart',
    label: 'Do Começo do Jogo',
    tip: 'Tela de título e Novo Jogo, como o jogador.',
    icon: HomeRegular,
    enabled: canPlay,
    run: (env) => void openPreview(env.store, 'game'),
  },
  {
    id: 'show.asPhone',
    label: 'Ver como Celular',
    tip: 'Joga a partir do slide selecionado numa tela de celular em paisagem (800 × 360 px), com o aviso de texto pequeno.',
    icon: PhoneLaptopRegular,
    enabled: canPlay,
    run: (env) => void openPreview(env.store, 'current', { phoneFrame: true }),
  },
  {
    id: 'show.phone',
    label: 'Jogar no Celular',
    tip: 'QR code para abrir o jogo no celular da mesma rede Wi-Fi; ele recarrega sozinho a cada mudança, sem salvar.',
    icon: PhoneRegular,
    // habilitado com qualquer projeto: fora da pasta de projetos (pasta do computador) a janela explica
    enabled: (env) => st(env).doc !== null,
    checked: (env) => previewExt(st(env).view).phone,
    run: (env) => patchPreviewExt(env.store, { phone: !previewExt(st(env).view).phone }),
  },
  {
    id: 'preview.close',
    label: 'Encerrar Apresentação',
    tip: 'Volta ao editor no slide em que o jogo está (Esc).',
    keys: ['Escape'],
    scope: 'preview',
    enabled: (env) => st(env).view.preview !== null,
    run: (env) => closePreview(env.store),
  },
];
