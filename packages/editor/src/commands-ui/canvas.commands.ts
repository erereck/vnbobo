/**
 * Comandos de OBJETO do palco (dono: E05 — PLANO_F4 §3): duplicar/excluir (do esqueleto), mover
 * com as setas (2 pt; Ctrl = 0,5 pt) e redimensionar com Shift+setas, girar 15° (Alt+←/→), Girar
 * 90°/Inverter (Organizar › Girar ▾), Selecionar Tudo, Tab/Shift+Tab, Esc (cancela o arrasto, sai
 * do Cortar, sai do grupo, limpa), Cortar (Formato da Imagem), Mostrar Objetos Ocultos e
 * Selecionar Objetos (laço sempre).
 *
 * Tudo no sentido da TELA (o PowerPoint também): um filho de grupo girado anda para a direita com
 * → e "girar à direita" é horário mesmo com o pai espelhado — as contas de `canvas/transform.ts`.
 * Objeto travado não se move (a barra avisa). Setas e giros seguidos viram UMA entrada da
 * história (coalescência, docs/EDITOR.md §4.2).
 */
import { CropRegular } from '@fluentui/react-icons/svg/crop';
import { CursorRegular } from '@fluentui/react-icons/svg/cursor';
import { EyeRegular } from '@fluentui/react-icons/svg/eye';
import { FlipHorizontalRegular } from '@fluentui/react-icons/svg/flip-horizontal';
import { FlipVerticalRegular } from '@fluentui/react-icons/svg/flip-vertical';
import { RotateLeftRegular } from '@fluentui/react-icons/svg/rotate-left';
import { RotateRightRegular } from '@fluentui/react-icons/svg/rotate-right';
import { SelectAllOnRegular } from '@fluentui/react-icons/svg/select-all-on';
import { findObject, type ObjectId, type SceneObject } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { canvasExt, setCanvasExt } from '../canvas/api.ts';
import { SELECT_ALL_KEYS } from '../canvas/keyguard.ts';
import { outermost } from '../canvas/pick.ts';
import { exitCropMode, startCropMode } from '../canvas/tools/crop.ts';
import { cancelCanvasGesture, canvasGestureActive } from '../canvas/tools/select.ts';
import { flipped, locate, moved, resizeByFactors, rotated, type Located } from '../canvas/transform.ts';
import { transformOnCanvas, type CanvasTransform } from '../doc/commands/canvas.ts';
import { deleteObjects, duplicateObjects } from '../doc/commands/objects.ts';
import { subtreeIds } from '../doc/ids.ts';
import { countRefs, incomingObjectRefs } from '../doc/refs.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { activeTextSession } from '../text/active.ts';
import { selectAllSlides } from './thumbnails.commands.ts';
import { activeSlide, canvasFocus, objectsSelected, slidesFocus, st } from './helpers.ts';
import { CopyIcon, DeleteIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** Passo das setas (pt) e com Ctrl (fino), como no editor (docs/EDITOR.md §3.4). */
export const NUDGE_PT = { normal: 2, fine: 0.5 } as const;
/** Passo do Alt+←/→ (graus). */
export const ROTATE_STEP_DEG = 15;

/**
 * Exclui os objetos selecionados. Ações de OUTROS objetos/slides que os citam (mostrar,
 * ocultar, trocar texto…) ficam — a barra de mensagens diz quantas (Verificar Jogo lista; na
 * gravação é aviso, não erro — docs/EDITOR.md §8.3).
 */
function deleteSelectedObjects(env: EditorEnv): void {
  const s = st(env);
  const slide = activeSlide(env);
  const view = viewSlide(s.doc, slide);
  if (!slide || !view) return;
  const removed = new Set<ObjectId>();
  for (const id of s.selection.objects) {
    const o = findObject(view.objects, id);
    if (o) for (const x of subtreeIds(o.object)) removed.add(x);
  }
  if (!s.dispatch(deleteObjects, { slide })) return;
  const after = st(env).doc;
  const n = after ? countRefs(incomingObjectRefs(after, removed)) : 0;
  if (n) {
    s.notify(
      'warning',
      `${n} ${n === 1 ? 'ação ainda cita' : 'ações ainda citam'} o objeto excluído (Verificar Jogo mostra; Ctrl+Z desfaz).`,
    );
  }
}

// ---------------------------------------------------------------------------
// Seleção no slide visto
// ---------------------------------------------------------------------------

function slideObjects(env: EditorEnv): readonly SceneObject[] {
  return viewSlide(st(env).doc, activeSlide(env))?.objects ?? [];
}

/** Travado: ele ou um grupo acima dele. */
const lockedLoc = (loc: Located): boolean => !!loc.object.locked || loc.ancestors.some((a) => a.locked);

/**
 * Selecionados que podem ser mexidos (nem eles nem um grupo acima travados), sem um filho cujo
 * grupo também está selecionado (`outermost`: o filho andaria/giraria duas vezes).
 */
function movable(env: EditorEnv): { items: { id: ObjectId; loc: Located }[]; locked: number } {
  const objects = slideObjects(env);
  const items: { id: ObjectId; loc: Located }[] = [];
  let locked = 0;
  for (const id of outermost(objects, st(env).selection.objects)) {
    const loc = locate(objects, id);
    if (!loc) continue;
    if (lockedLoc(loc)) locked++;
    else items.push({ id, loc });
  }
  return { items, locked };
}

const visible = (env: EditorEnv) => (o: SceneObject) => !o.hidden || st(env).view.showHidden;

/**
 * Despacha uma transformação de cada selecionado; travados ficam (a barra avisa se nenhum
 * pôde). `coalesce` = repetir o atalho em até 1 s vira uma entrada.
 */
function transformSelection(
  env: EditorEnv,
  make: (loc: Located) => Omit<CanvasTransform, 'id'>,
  label: string,
  coalesce?: string,
): void {
  const slide = activeSlide(env);
  const { items, locked } = movable(env);
  if (!slide) return;
  if (!items.length) {
    if (locked) st(env).notify('info', 'Objeto bloqueado: destrave no Painel de Seleção para mexer nele.');
    return;
  }
  const args = { slide, items: items.map((i) => ({ id: i.id, ...make(i.loc) })), label };
  st(env).dispatch(
    transformOnCanvas,
    args,
    coalesce ? { coalesceKey: `${coalesce}:${slide}:${items.map((i) => i.id).join(',')}` } : undefined,
  );
}

function nudge(dx: number, dy: number) {
  return (env: EditorEnv): void =>
    transformSelection(env, (loc) => moved(loc.object, loc.parent, { x: dx, y: dy }), 'Mover', 'nudge');
}

/**
 * Lado mínimo (pt) ao encolher pelo teclado: o objeto não some e um GRUPO não leva os filhos a
 * 0 (escalar por 0 não volta). Lado que já é menor (uma linha reta, w = 0) não encolhe mais.
 */
export const KEY_MIN_SIDE_PT = 1;

/** Shift+setas: largura/altura (lado esquerdo/de cima fixo, no referencial do objeto). */
function grow(dw: number, dh: number) {
  const side = (v: number, d: number): number => (d < 0 ? Math.max(Math.min(v, KEY_MIN_SIDE_PT), v + d) : v + d);
  return (env: EditorEnv): void =>
    transformSelection(
      env,
      (loc) => {
        const o = loc.object;
        const fx = o.w > 0 ? side(o.w, dw) / o.w : 1;
        const fy = o.h > 0 ? side(o.h, dh) / o.h : 1;
        const p = resizeByFactors(o, dw !== 0 ? 'e' : 's', fx, fy);
        return {
          x: p.x,
          y: p.y,
          w: dw !== 0 && o.w === 0 ? Math.max(0, dw) : p.w,
          h: dh !== 0 && o.h === 0 ? Math.max(0, dh) : p.h,
        };
      },
      'Redimensionar',
      'grow',
    );
}

function rotateBy(deg: number, label: string, coalesce?: string) {
  return (env: EditorEnv): void =>
    transformSelection(env, (loc) => ({ rot: rotated(loc.object, loc.parent, deg) }), label, coalesce);
}

function flip(axis: 'h' | 'v', label: string) {
  return (env: EditorEnv): void => transformSelection(env, (loc) => flipped(loc.object, loc.parent, axis), label);
}

/** Tab/Shift+Tab: o próximo/anterior no MESMO nível (topo do slide ou dentro do grupo). */
function cycle(env: EditorEnv, dir: 1 | -1): void {
  const objects = slideObjects(env);
  const current = st(env).selection.objects.at(-1);
  const loc = current ? locate(objects, current) : null;
  const parent = loc?.ancestors.at(-1);
  const siblings = (parent && parent.kind === 'group' ? parent.children : objects).filter(visible(env));
  if (!siblings.length) return;
  const i = current ? siblings.findIndex((o) => o.id === current) : -1;
  const next =
    i < 0 ? (dir > 0 ? siblings[0] : siblings.at(-1)) : siblings[(i + dir + siblings.length) % siblings.length];
  if (next) st(env).select({ objects: [next.id] });
}

/** Esc no palco, por prioridade: arrasto em andamento → Cortar → Selecionar Objetos → grupo → limpar. */
function escape(env: EditorEnv): void {
  if (cancelCanvasGesture()) return;
  const s = st(env);
  if (s.view.cropping !== null) return exitCropMode(env);
  if (canvasExt(s.view).marqueeOnly) return setCanvasExt(env, { marqueeOnly: false });
  const objects = slideObjects(env);
  const parents = new Set<ObjectId>();
  for (const id of s.selection.objects) {
    const parent = locate(objects, id)?.ancestors.at(-1);
    if (parent) parents.add(parent.id);
  }
  // como no PowerPoint: Esc com um filho selecionado SAI do grupo (seleciona o grupo)
  s.select({ objects: parents.size ? [...parents] : [] });
}

function singleImage(env: EditorEnv): ObjectId | null {
  const ids = st(env).selection.objects;
  if (ids.length !== 1) return null;
  const loc = locate(slideObjects(env), ids[0] as ObjectId);
  // imagem travada, ou dentro de um grupo travado, não se corta (o Cortar fica desabilitado)
  return loc && loc.object.kind === 'image' && !lockedLoc(loc) ? loc.object.id : null;
}

const hasObjects = (env: EditorEnv): boolean => slideObjects(env).length > 0;
const cropping = (env: EditorEnv): boolean => st(env).view.cropping !== null;

const arrow = (id: string, label: string, key: string, run: (env: EditorEnv) => void): UiCommand => ({
  id,
  label,
  keys: [key],
  scope: 'canvas',
  enabled: objectsSelected,
  keyWhen: (env) => canvasFocus(env) && !cropping(env),
  run,
});

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'object.duplicate',
    label: 'Duplicar',
    tip: 'Duplica os objetos selecionados (Ctrl+D).',
    icon: CopyIcon,
    keys: ['Ctrl+D'],
    scope: 'canvas',
    enabled: objectsSelected,
    keyWhen: canvasFocus,
    run: (env) => {
      const slide = activeSlide(env);
      if (slide) st(env).dispatch(duplicateObjects, { slide });
    },
  },
  {
    id: 'object.delete',
    label: 'Excluir',
    tip: 'Exclui os objetos selecionados (Delete).',
    icon: DeleteIcon,
    keys: ['Delete', 'Backspace'],
    scope: 'canvas',
    enabled: objectsSelected,
    keyWhen: canvasFocus,
    run: deleteSelectedObjects,
  },
  {
    id: 'selection.clear',
    label: 'Limpar seleção',
    tip: 'Esc: cancela o arrasto, termina o Cortar, sai do grupo ou limpa a seleção.',
    keys: ['Escape'],
    scope: 'canvas',
    enabled: (env) =>
      objectsSelected(env) || cropping(env) || canvasExt(st(env).view).marqueeOnly || canvasGestureActive(),
    run: escape,
  },
  // --- selecionar ---------------------------------------------------------------------
  {
    id: 'object.selectAll',
    label: 'Selecionar Tudo',
    icon: SelectAllOnRegular,
    // a dica da faixa já mostra a tecla do perfil (`keysOf`)
    tip: 'Seleciona todos os objetos do slide (com o foco nas miniaturas, todos os slides; com o texto em edição, o texto todo).',
    // Ctrl+A; no perfil português Ctrl+T e Ctrl+A (as mesmas que o palco segura — `keyguard.ts`)
    ...SELECT_ALL_KEYS,
    // com o foco nas miniaturas a TECLA é delas (`slide.selectAll`: todos os slides, como no PowerPoint); o botão
    // da faixa vale de qualquer lugar e age onde está o foco
    keyWhen: (env) => !slidesFocus(env),
    enabled: (env) =>
      slidesFocus(env) ? st(env).doc !== null : hasObjects(env) || activeTextSession(env.store) !== null,
    run: (env) => {
      // com o texto em edição, o TEXTO todo (como o PowerPoint e o Ctrl+T/Ctrl+A dentro do editor): a sessão leva o
      // foco de volta ao texto ANTES de o menu da faixa fechar, então o menu não o devolve ao botão (conferido no
      // Edge pelo E14)
      if (activeTextSession(env.store)?.selectAll()) return;
      if (slidesFocus(env)) return selectAllSlides(env);
      exitCropMode(env);
      st(env).select({
        objects: slideObjects(env)
          .filter(visible(env))
          .map((o) => o.id),
      });
      if (st(env).view.focus !== 'canvas') st(env).setView({ focus: 'canvas' });
    },
  },
  {
    id: 'select.objects',
    label: 'Selecionar Objetos',
    icon: CursorRegular,
    tip: 'Arrastar no slide sempre faz um retângulo de seleção, mesmo começando sobre um objeto (Esc sai).',
    enabled: (env) => activeSlide(env) !== null,
    checked: (env) => canvasExt(st(env).view).marqueeOnly,
    run: (env) => setCanvasExt(env, { marqueeOnly: !canvasExt(st(env).view).marqueeOnly }),
  },
  {
    id: 'object.selectNext',
    label: 'Próximo objeto',
    keys: ['Tab'],
    scope: 'canvas',
    enabled: hasObjects,
    // sem objetos o Tab fica com o navegador (sair do palco pelo teclado)
    keyWhen: (env) => canvasFocus(env) && hasObjects(env),
    run: (env) => cycle(env, 1),
  },
  {
    id: 'object.selectPrevious',
    label: 'Objeto anterior',
    keys: ['Shift+Tab'],
    scope: 'canvas',
    enabled: hasObjects,
    // sem objetos o Tab fica com o navegador (sair do palco pelo teclado)
    keyWhen: (env) => canvasFocus(env) && hasObjects(env),
    run: (env) => cycle(env, -1),
  },
  // --- mover e redimensionar pelo teclado ----------------------------------------------
  arrow('object.nudgeLeft', 'Mover para a esquerda', 'ArrowLeft', nudge(-NUDGE_PT.normal, 0)),
  arrow('object.nudgeRight', 'Mover para a direita', 'ArrowRight', nudge(NUDGE_PT.normal, 0)),
  arrow('object.nudgeUp', 'Mover para cima', 'ArrowUp', nudge(0, -NUDGE_PT.normal)),
  arrow('object.nudgeDown', 'Mover para baixo', 'ArrowDown', nudge(0, NUDGE_PT.normal)),
  arrow('object.nudgeLeftFine', 'Mover um pouco para a esquerda', 'Ctrl+ArrowLeft', nudge(-NUDGE_PT.fine, 0)),
  arrow('object.nudgeRightFine', 'Mover um pouco para a direita', 'Ctrl+ArrowRight', nudge(NUDGE_PT.fine, 0)),
  arrow('object.nudgeUpFine', 'Mover um pouco para cima', 'Ctrl+ArrowUp', nudge(0, -NUDGE_PT.fine)),
  arrow('object.nudgeDownFine', 'Mover um pouco para baixo', 'Ctrl+ArrowDown', nudge(0, NUDGE_PT.fine)),
  arrow('object.growWidth', 'Aumentar largura', 'Shift+ArrowRight', grow(NUDGE_PT.normal, 0)),
  arrow('object.shrinkWidth', 'Diminuir largura', 'Shift+ArrowLeft', grow(-NUDGE_PT.normal, 0)),
  arrow('object.growHeight', 'Aumentar altura', 'Shift+ArrowUp', grow(0, NUDGE_PT.normal)),
  arrow('object.shrinkHeight', 'Diminuir altura', 'Shift+ArrowDown', grow(0, -NUDGE_PT.normal)),
  // --- girar e inverter (Organizar › Girar ▾; Alt+←/→) --------------------------------
  {
    id: 'object.rotateLeft',
    label: 'Girar 15° para a Esquerda',
    keys: ['Alt+ArrowLeft'],
    scope: 'canvas',
    enabled: objectsSelected,
    keyWhen: canvasFocus,
    run: rotateBy(-ROTATE_STEP_DEG, 'Girar', 'rotate'),
  },
  {
    id: 'object.rotateRight',
    label: 'Girar 15° para a Direita',
    keys: ['Alt+ArrowRight'],
    scope: 'canvas',
    enabled: objectsSelected,
    keyWhen: canvasFocus,
    run: rotateBy(ROTATE_STEP_DEG, 'Girar', 'rotate'),
  },
  {
    // nomes do menu Girar ▾ do PowerPoint em português
    id: 'object.rotate90Right',
    label: 'Girar 90° para a Direita',
    icon: RotateRightRegular,
    enabled: objectsSelected,
    run: rotateBy(90, 'Girar 90° para a direita'),
  },
  {
    id: 'object.rotate90Left',
    label: 'Girar 90° para a Esquerda',
    icon: RotateLeftRegular,
    enabled: objectsSelected,
    run: rotateBy(-90, 'Girar 90° para a esquerda'),
  },
  {
    id: 'object.flipVertical',
    label: 'Inverter Verticalmente',
    icon: FlipVerticalRegular,
    enabled: objectsSelected,
    run: flip('v', 'Inverter verticalmente'),
  },
  {
    id: 'object.flipHorizontal',
    label: 'Inverter Horizontalmente',
    icon: FlipHorizontalRegular,
    enabled: objectsSelected,
    run: flip('h', 'Inverter horizontalmente'),
  },
  // --- Formato da Imagem › Cortar ------------------------------------------------------
  {
    id: 'picture.crop',
    label: 'Cortar',
    icon: CropRegular,
    tip: 'Puxe as alças pretas para cortar; arraste a imagem para escolher a parte que aparece. Esc ou Enter termina.',
    enabled: (env) => cropping(env) || singleImage(env) !== null,
    checked: cropping,
    run: (env) => {
      if (cropping(env)) return exitCropMode(env);
      const id = singleImage(env);
      if (id) startCropMode(env, id);
    },
  },
  {
    id: 'picture.cropDone',
    label: 'Terminar o corte',
    keys: ['Enter'],
    scope: 'canvas',
    enabled: cropping,
    keyWhen: (env) => canvasFocus(env) && cropping(env),
    run: exitCropMode,
  },
  // --- Exibir › Mostrar Objetos Ocultos ------------------------------------------------
  {
    id: 'view.showHidden',
    label: 'Mostrar Objetos Ocultos',
    icon: EyeRegular,
    tip: 'Desenha os objetos ocultos esmaecidos e deixa clicar neles (só no editor; o jogo não muda).',
    checked: (env) => st(env).view.showHidden,
    run: (env) => st(env).setView({ showHidden: !st(env).view.showHidden }),
  },
];
