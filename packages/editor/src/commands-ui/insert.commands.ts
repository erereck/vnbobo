/**
 * Comandos de INSERIR e DESENHAR (dono: E08 — docs/EDITOR.md §3.2): os planejados Caixa de Texto,
 * Imagens, Áudio e Desenhar Forma Livre (mesmos IDs de `builtin.ts`) e o Alterar Imagem do menu da
 * imagem. A galeria Formas é um controle (`src/insert/shapes.ribbon.tsx`).
 *
 * Imagens/Áudio abrem o seletor de arquivos DENTRO do clique (o `run` é síncrono até o `click()` do
 * `<input>`); a leitura, o hash e o comando vêm depois (`src/insert/files.ts`).
 */
import { ImageEditRegular } from '@fluentui/react-icons/svg/image-edit';
import { MusicNote2Regular } from '@fluentui/react-icons/svg/music-note';
import type { EditorEnv } from '../app/env.tsx';
import { viewSlide } from '../doc/slide-view.ts';
import {
  AUDIO_ACCEPT,
  changeImageFile,
  IMAGE_ACCEPT,
  insertAudioFile,
  insertImageFiles,
  pickFiles,
} from '../insert/files.ts';
import { armDraw, armTextBox, insertModeOf } from '../insert/tool.ts';
import { selectionOf } from '../panes/format/model.ts';
import { st } from './helpers.ts';
import { DrawIcon, ImageIcon, TextboxIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** O slide atual está carregado (dá para inserir nele)? */
export function slideReady(env: EditorEnv): boolean {
  const s = st(env);
  return !!s.doc && !!viewSlide(s.doc, s.selection.slide) && s.view.preview === null;
}

/** A única imagem selecionada (Alterar Imagem). */
function singleImage(env: EditorEnv): string | null {
  const { objects } = selectionOf(env);
  return objects.length === 1 && objects[0]?.kind === 'image' ? objects[0].id : null;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'insert.textbox',
    label: 'Caixa de Texto',
    tip: 'Clique no slide para uma caixa de texto de uma linha, ou arraste para escolher a largura.',
    icon: TextboxIcon,
    enabled: slideReady,
    checked: (env) => insertModeOf(st(env).view)?.kind === 'textbox',
    run: (env) => armTextBox(env),
  },
  {
    id: 'insert.image',
    label: 'Imagens',
    tip: 'Insere imagens do computador (PNG, JPEG, GIF, WebP, BMP) no tamanho natural. Também dá para arrastar o arquivo para o slide.',
    icon: ImageIcon,
    enabled: slideReady,
    run: async (env) => {
      const files = await pickFiles(IMAGE_ACCEPT, true);
      if (files.length) await insertImageFiles(env, files);
    },
  },
  {
    id: 'insert.audio',
    label: 'Áudio',
    tip: 'Insere um áudio do computador. Para virar música de fundo: Reprodução › Reproduzir em Segundo Plano.',
    icon: MusicNote2Regular,
    enabled: slideReady,
    run: async (env) => {
      const [file] = await pickFiles(AUDIO_ACCEPT);
      if (file) await insertAudioFile(env, file);
    },
  },
  {
    id: 'draw.pen',
    label: 'Desenhar Forma Livre',
    tip: 'Arraste no slide para desenhar. Voltar ao começo fecha a forma. Esc cancela.',
    icon: DrawIcon,
    enabled: slideReady,
    checked: (env) => insertModeOf(st(env).view)?.kind === 'draw',
    run: (env) => armDraw(env, 'scribble'),
  },
  {
    id: 'picture.change',
    label: 'Alterar Imagem…',
    tip: 'Troca a imagem mantendo o tamanho, a posição e a formatação.',
    icon: ImageEditRegular,
    enabled: (env) => slideReady(env) && singleImage(env) !== null,
    run: async (env) => {
      const id = singleImage(env);
      if (!id) return;
      const [file] = await pickFiles(IMAGE_ACCEPT);
      if (file) await changeImageFile(env, id, file);
    },
  },
];
