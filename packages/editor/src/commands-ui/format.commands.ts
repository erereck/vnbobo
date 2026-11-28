/**
 * Comandos de FORMATAR (dono: E08 — docs/EDITOR.md §3.2/§3.5): o painel Formatar (Exibir › Janela e
 * o "Formatar Forma…/Formatar Imagem…" do menu do objeto), Design › Formatar Plano de Fundo,
 * Formato da Imagem › Redefinir Imagem e **Definir como Plano de Fundo** (menu da imagem e painel —
 * docs/EDITOR.md §11.3). Os controles ricos (Preenchimento, Contorno, Efeitos, Tamanho, Cor,
 * Correções, Transparência) estão em `src/panes/format/format.ribbon.tsx`.
 */
import { ImageArrowCounterclockwiseRegular } from '@fluentui/react-icons/svg/image-arrow-counterclockwise';
import { SlideLayoutRegular } from '@fluentui/react-icons/svg/slide-layout';
import type { EditorEnv } from '../app/env.tsx';
import { backgroundCandidate, resetPicture, setAsBackground } from '../doc/commands/format.ts';
import { selectionOf, selectedImages } from '../panes/format/model.ts';
import { openFormatPane } from '../panes/format/view.ts';
import { st } from './helpers.ts';
import { FormatPaneIcon, StylesIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';
import { slideReady } from './insert.commands.ts';

/** A única imagem selecionada que pode virar plano de fundo (ou a razão de não poder). */
function backgroundImage(env: EditorEnv): { id: string } | { why: string } | null {
  const { doc, slide, objects } = selectionOf(env);
  if (!doc || !slide || objects.length !== 1 || objects[0]?.kind !== 'image') return null;
  const c = backgroundCandidate(doc, slide, objects[0].id);
  return c.ok ? { id: objects[0].id } : { why: c.why };
}

/** "Formatar Forma…" / "Formatar Imagem…" / "Formatar Plano de Fundo…" conforme a seleção. */
function formatLabel(env: EditorEnv): string {
  const { objects } = selectionOf(env);
  if (!objects.length) return 'Formatar Plano de Fundo…';
  if (objects.every((o) => o.kind === 'image')) return 'Formatar Imagem…';
  if (objects.every((o) => o.kind === 'media')) return 'Formatar Áudio…';
  return 'Formatar Forma…';
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'view.formatPane',
    label: 'Formatar',
    tip: 'Painel Formatar Forma/Imagem/Plano de Fundo: preenchimento, contorno, efeitos, tamanho (cm), imagem e caixa de texto.',
    icon: FormatPaneIcon,
    checked: (env) => st(env).view.taskPane === 'format',
    run: (env) => {
      if (st(env).view.taskPane === 'format') st(env).setView({ taskPane: null });
      else openFormatPane(env, { mode: 'object' });
    },
  },
  {
    id: 'format.object',
    label: 'Formatar Forma…',
    describe: formatLabel,
    tip: 'Abre o painel Formatar do objeto selecionado.',
    icon: FormatPaneIcon,
    enabled: (env) => st(env).doc !== null,
    run: (env) => openFormatPane(env, { mode: 'object' }),
  },
  {
    id: 'design.background',
    label: 'Formatar Plano de Fundo',
    tip: 'Fundo do slide: cor sólida, gradiente, imagem ou padrão — e "Aplicar a Todos".',
    icon: StylesIcon,
    enabled: slideReady,
    run: (env) => openFormatPane(env, { mode: 'background', tab: 'fill' }),
  },
  {
    id: 'picture.reset',
    label: 'Redefinir Imagem',
    tip: 'Descarta a formatação da imagem (cor, correções, transparência, contorno, efeitos). O tamanho e o corte ficam.',
    icon: ImageArrowCounterclockwiseRegular,
    enabled: (env) => selectedImages(env).length > 0,
    run: (env) => {
      const s = st(env);
      const slide = s.selection.slide;
      if (!slide) return;
      s.dispatch(resetPicture, { slide, ids: selectedImages(env).map((o) => o.id) });
    },
  },
  {
    id: 'picture.setAsBackground',
    label: 'Definir como Plano de Fundo',
    tip: 'A imagem vira o fundo do slide (sai dos objetos). Daí em diante o Novo Slide (Ctrl+M) herda o cenário.',
    icon: SlideLayoutRegular,
    enabled: (env) => {
      const b = backgroundImage(env);
      return !!b && 'id' in b;
    },
    run: (env) => {
      const b = backgroundImage(env);
      const slide = st(env).selection.slide;
      if (!b || !slide) return;
      if ('why' in b) return st(env).notify('warning', b.why);
      // o comando avisa quando a aparência muda (esticada, atrás de tudo, sem animação)
      st(env).dispatch(setAsBackground, { slide, id: b.id });
    },
  },
];
