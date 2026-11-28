/**
 * ORGANIZAR (dono: E06 — PLANO_F4 §3; docs/EDITOR.md §3.2, §3.4): Trazer para a Frente/Enviar para
 * Trás/Avançar/Recuar (com os ícones — pedido 2 do E03: a faixa encolhida mostra só o ícone), Agrupar
 * (Ctrl+G) / Desagrupar (Ctrl+Shift+G), os itens do Alinhar ▾ (alinhar, distribuir, "ao slide" ×
 * "aos objetos selecionados"), Exibir › Réguas e Guias, as guias fixas (menu do palco) e Página
 * Inicial › Selecionar ▾ › Selecionar Semelhantes em Todos os Slides.
 */
import { AlignBottomRegular } from '@fluentui/react-icons/svg/align-bottom';
import { AlignCenterHorizontalRegular } from '@fluentui/react-icons/svg/align-center-horizontal';
import { AlignCenterVerticalRegular } from '@fluentui/react-icons/svg/align-center-vertical';
import { AlignLeftRegular } from '@fluentui/react-icons/svg/align-left';
import { AlignRightRegular } from '@fluentui/react-icons/svg/align-right';
import { AlignSpaceEvenlyHorizontalRegular } from '@fluentui/react-icons/svg/align-space-evenly-horizontal';
import { AlignSpaceEvenlyVerticalRegular } from '@fluentui/react-icons/svg/align-space-evenly-vertical';
import { AlignTopRegular } from '@fluentui/react-icons/svg/align-top';
import { CopySelectRegular } from '@fluentui/react-icons/svg/copy-select';
import { GridRegular } from '@fluentui/react-icons/svg/grid';
import { GroupDismissRegular } from '@fluentui/react-icons/svg/group-dismiss';
import { GroupRegular } from '@fluentui/react-icons/svg/group';
import { PositionBackwardRegular } from '@fluentui/react-icons/svg/position-backward';
import { PositionForwardRegular } from '@fluentui/react-icons/svg/position-forward';
import { PositionToBackRegular } from '@fluentui/react-icons/svg/position-to-back';
import { PositionToFrontRegular } from '@fluentui/react-icons/svg/position-to-front';
import { RulerRegular } from '@fluentui/react-icons/svg/ruler';
import type { EditorEnv } from '../app/env.tsx';
import { addFixedGuide, alignTo, setAlignTo } from '../canvas/guides/view.ts';
import { selectSimilar } from '../clipboard/actions.ts';
import { alignObjects, ALIGN_LABELS, groupObjects, ungroupObjects, type AlignOp } from '../doc/commands/arrange.ts';
import { reorderObjects, type ReorderOp } from '../doc/commands/objects.ts';
import { readObject } from '../doc/slide-view.ts';
import { activeSlide, objectsSelected, st } from './helpers.ts';
import type { IconComponent, UiCommand } from './registry.ts';

function reorder(op: ReorderOp) {
  return (env: EditorEnv): void => {
    const slide = activeSlide(env);
    if (slide) st(env).dispatch(reorderObjects, { slide, op });
  };
}

const twoOrMore = (env: EditorEnv): boolean => st(env).selection.objects.length >= 2;

/** Há um GRUPO entre os selecionados? */
function groupSelected(env: EditorEnv): boolean {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide) return false;
  return s.selection.objects.some((id) => readObject(s.doc!, slide, id)?.kind === 'group');
}

function align(op: AlignOp) {
  return (env: EditorEnv): void => {
    const slide = activeSlide(env);
    if (slide) st(env).dispatch(alignObjects, { slide, op, to: alignTo(env) });
  };
}

const ALIGN_ICONS: Readonly<Record<AlignOp, IconComponent>> = {
  left: AlignLeftRegular,
  center: AlignCenterHorizontalRegular,
  right: AlignRightRegular,
  top: AlignTopRegular,
  middle: AlignCenterVerticalRegular,
  bottom: AlignBottomRegular,
  distributeH: AlignSpaceEvenlyHorizontalRegular,
  distributeV: AlignSpaceEvenlyVerticalRegular,
};

const ALIGN_TIPS: Readonly<Partial<Record<AlignOp, string>>> = {
  distributeH: 'Espaços iguais na horizontal (3 ou mais objetos; ou ao slide com "Alinhar ao Slide").',
  distributeV: 'Espaços iguais na vertical (3 ou mais objetos; ou ao slide com "Alinhar ao Slide").',
};

/** IDs dos comandos de alinhar (o menu Alinhar ▾ lista nesta ordem). */
export const ALIGN_COMMANDS: readonly string[] = [
  'align.left',
  'align.center',
  'align.right',
  'align.top',
  'align.middle',
  'align.bottom',
  'align.distributeH',
  'align.distributeV',
];

const alignCommands: UiCommand[] = (Object.keys(ALIGN_LABELS) as AlignOp[]).map((op) => ({
  id: `align.${op}`,
  label: ALIGN_LABELS[op],
  ...(ALIGN_TIPS[op] ? { tip: ALIGN_TIPS[op] } : {}),
  icon: ALIGN_ICONS[op],
  enabled: objectsSelected,
  run: align(op),
}));

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'object.front',
    label: 'Trazer para a Frente',
    tip: 'Põe os objetos selecionados por cima de todos (no grupo deles).',
    icon: PositionToFrontRegular,
    enabled: objectsSelected,
    run: reorder('front'),
  },
  {
    id: 'object.back',
    label: 'Enviar para Trás',
    tip: 'Põe os objetos selecionados por baixo de todos (no grupo deles).',
    icon: PositionToBackRegular,
    enabled: objectsSelected,
    run: reorder('back'),
  },
  {
    id: 'object.forward',
    label: 'Avançar',
    tip: 'Uma camada para cima.',
    icon: PositionForwardRegular,
    enabled: objectsSelected,
    run: reorder('forward'),
  },
  {
    id: 'object.backward',
    label: 'Recuar',
    tip: 'Uma camada para baixo.',
    icon: PositionBackwardRegular,
    enabled: objectsSelected,
    run: reorder('backward'),
  },
  {
    id: 'object.group',
    label: 'Agrupar',
    tip: 'Junta os objetos selecionados num grupo (Ctrl+G). A aparência não muda.',
    icon: GroupRegular,
    keys: ['Ctrl+G'],
    enabled: twoOrMore,
    run: (env) => {
      const slide = activeSlide(env);
      if (slide) st(env).dispatch(groupObjects, { slide });
    },
  },
  {
    id: 'object.ungroup',
    label: 'Desagrupar',
    tip: 'Separa o grupo selecionado nos objetos dele (Ctrl+Shift+G).',
    icon: GroupDismissRegular,
    keys: ['Ctrl+Shift+G'],
    enabled: groupSelected,
    run: (env) => {
      const slide = activeSlide(env);
      if (slide) st(env).dispatch(ungroupObjects, { slide });
    },
  },
  ...alignCommands,
  {
    id: 'align.toSlide',
    label: 'Alinhar ao Slide',
    tip: 'Alinhar e Distribuir usam as bordas e o centro do SLIDE.',
    checked: (env) => alignTo(env) === 'slide',
    run: (env) => setAlignTo(env, 'slide'),
  },
  {
    id: 'align.toSelection',
    label: 'Alinhar Objetos Selecionados',
    tip: 'Alinhar e Distribuir usam a caixa dos objetos selecionados (com um objeto só, vale o slide).',
    checked: (env) => alignTo(env) === 'selection',
    run: (env) => setAlignTo(env, 'selection'),
  },
  // --- Exibir ---------------------------------------------------------------------------
  {
    id: 'view.rulers',
    label: 'Réguas',
    tip: 'Réguas em cm em cima e à esquerda do slide (0 no centro, como no PowerPoint).',
    icon: RulerRegular,
    checked: (env) => st(env).view.rulers,
    run: (env) => st(env).setView({ rulers: !st(env).view.rulers }),
  },
  {
    id: 'view.guides',
    label: 'Guias',
    tip: 'Guias de desenho arrastáveis (os objetos encaixam nelas). Arraste uma guia para fora do slide para tirá-la; Ctrl+arrastar copia.',
    icon: GridRegular,
    checked: (env) => st(env).view.guides,
    run: (env) => st(env).setView({ guides: !st(env).view.guides }),
  },
  {
    id: 'guides.addVertical',
    label: 'Adicionar Guia Vertical',
    enabled: (env) => st(env).doc !== null,
    run: (env) => addFixedGuide(env, 'v'),
  },
  {
    id: 'guides.addHorizontal',
    label: 'Adicionar Guia Horizontal',
    enabled: (env) => st(env).doc !== null,
    run: (env) => addFixedGuide(env, 'h'),
  },
  // --- Edição › Selecionar ▾ --------------------------------------------------------------
  {
    id: 'select.similar',
    label: 'Selecionar Semelhantes em Todos os Slides',
    tip: 'Acha os objetos que fazem o mesmo papel em todos os slides (mesma caixa de fala, mesma etiqueta…): o Pincel de Formatação aplica em todos de uma vez.',
    icon: CopySelectRegular,
    enabled: objectsSelected,
    run: (env) => void selectSimilar(env),
  },
];
