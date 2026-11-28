/**
 * Comandos de interface do HUD DO CAPÍTULO (dono: L08 — docs/PLANO_F6.md L08; os IDs planejados pela L01 — o real
 * substitui o planejado de mesmo ID):
 *
 * - **HUD do Capítulo (placar, vida, mochila)…** (`game.hud`, Jogo › Projeto): cria (ou abre) o HUD do capítulo e
 *   entra no modo **Editar HUD**;
 * - **Editar no HUD do Capítulo** (`hud.edit`) — a dica de um objeto do HUD clicado no palco Normal — e **Fechar HUD**
 *   (`hud.close`) — a faixa amarela do Editar HUD;
 * - **Ocultar o HUD do capítulo** (`slide.hideHud`, Design › Personalizar, menu da miniatura e o Formatar Plano de
 *   Fundo) e **Mostrar o HUD neste slide** (`slide.showHud`, num slide de minigame — lá o padrão é oculto);
 * - **Mover para o HUD** (`hud.moveToHud`, menu do objeto que vem de um layout de jogo): o placar que só aparecia nos
 *   slides com o layout passa a aparecer em TODOS os slides do capítulo.
 *
 * Cada um com as PALAVRAS DO USUÁRIO (`keywords`, PLANO_F6 §1.2): "placar", "vida", "mochila", "todas as telas"…
 */
import { ArrowMoveRegular } from '@fluentui/react-icons/svg/arrow-move';
import { EyeOffRegular } from '@fluentui/react-icons/svg/eye-off';
import { EyeRegular } from '@fluentui/react-icons/svg/eye';
import { LayerRegular } from '@fluentui/react-icons/svg/layer';
import type { LayoutId, ObjectId, SceneObject } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { layoutOfObject } from '../doc/commands/layouts.ts';
import { moveLayoutObjectsToHud } from '../doc/commands/hud.ts';
import { objectLink, readObject, viewSlide } from '../doc/slide-view.ts';
import {
  activeChapter,
  closeChapterHud,
  hudHiddenOnAll,
  hudTargets,
  openChapterHud,
  setHudHidden,
} from '../hud/actions.ts';
import {
  chapterOfSlide,
  editingHud,
  HUD_CLOSE_LABEL,
  HUD_COMMAND_LABEL,
  HUD_EDIT_LABEL,
  HUD_HIDE_LABEL,
  HUD_MOVE_HINT,
  HUD_MOVE_LABEL,
  HUD_NONE_TIP,
  HUD_SHOW_LABEL,
  hudSlideOf,
  isModuleSlide,
} from '../hud/model.ts';
import { ioView } from '../io/view.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** Há projeto, sem prévia aberta, e o projeto pode ser gravado? */
function editable(env: EditorEnv): boolean {
  const s = st(env);
  return !!s.doc && s.view.preview === null && ioView(s).readOnly === null;
}

/** O capítulo do slide ativo tem HUD? */
function activeHasHud(env: EditorEnv): boolean {
  const s = st(env);
  return !!s.doc && !!hudSlideOf(chapterOfSlide(s.doc.project, s.selection.slide));
}

/** Contador/Barra/Rótulo de Variável (ou um grupo com um deles) — o que o "Mover para o HUD" oferece. */
export function isHudMaterial(o: Pick<SceneObject, 'kind'> & Partial<SceneObject>): boolean {
  if (o.kind === 'control') {
    const t = (o as { control?: { type?: string } }).control?.type;
    return t === 'label' || t === 'meter';
  }
  if (o.kind === 'group') return ((o as { children?: SceneObject[] }).children ?? []).some((c) => isHudMaterial(c));
  return false;
}

/** Os objetos de LAYOUT selecionados que podem ir para o HUD (um layout só), ou `null`. */
export function layoutHudSelection(env: EditorEnv): { layout: LayoutId; ids: ObjectId[] } | null {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || !s.selection.objects.length || slide.startsWith('layout:')) return null;
  let layout: LayoutId | null = null;
  const ids: ObjectId[] = [];
  for (const id of s.selection.objects) {
    const link = objectLink(s.doc, slide, id);
    if (link?.origin !== 'layout' || !link.layout || layoutOfObject(id) !== link.layout.id) return null;
    if (layout !== null && layout !== link.layout.id) return null;
    layout = link.layout.id;
    const o = readObject(s.doc, slide, id);
    if (!o || !isHudMaterial(o as SceneObject)) return null;
    ids.push(id);
  }
  return layout ? { layout, ids } : null;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'game.hud',
    label: HUD_COMMAND_LABEL,
    tip: 'Placar, vida, dinheiro e mochila que aparecem por cima de todos os slides do capítulo — sem copiar slide.',
    icon: LayerRegular,
    keywords: [
      'hud',
      'placar',
      'pontos',
      'pontuacao',
      'vida',
      'barra',
      'energia',
      'dinheiro',
      'mochila',
      'todos os slides',
      'todas as telas',
      'aparecer sempre',
      'slide mestre',
    ],
    enabled: (env) => !!st(env).doc && st(env).view.preview === null && activeChapter(env) !== null,
    checked: (env) => editingHud(st(env).doc, st(env).selection.slide) !== null,
    run: (env) => void openChapterHud(env),
  },
  {
    id: 'hud.edit',
    label: HUD_EDIT_LABEL,
    tip: 'O placar, a vida e a mochila deste capítulo moram no HUD (um slide que aparece por cima de todos os outros).',
    icon: LayerRegular,
    keywords: ['hud', 'placar', 'editar hud'],
    enabled: (env) => editable(env) && activeHasHud(env) && editingHud(st(env).doc, st(env).selection.slide) === null,
    run: (env) => void openChapterHud(env),
  },
  {
    id: 'hud.close',
    label: HUD_CLOSE_LABEL,
    tip: 'Sai do HUD e volta ao slide em que você estava.',
    icon: LayerRegular,
    keywords: ['hud', 'fechar hud', 'sair do hud'],
    enabled: (env) => editingHud(st(env).doc, st(env).selection.slide) !== null,
    run: (env) => closeChapterHud(env),
  },
  {
    id: 'slide.hideHud',
    label: HUD_HIDE_LABEL,
    tip: 'Este slide aparece sem o placar/vida/mochila do capítulo (título, cena, créditos).',
    describe: (env) => (activeHasHud(env) ? HUD_HIDE_LABEL : HUD_NONE_TIP),
    icon: EyeOffRegular,
    keywords: ['hud', 'esconder hud', 'sem placar', 'ocultar placar', 'ocultar hud'],
    enabled: (env) => editable(env) && hudTargets(env).length > 0,
    checked: (env) => hudHiddenOnAll(env),
    run: (env) => void setHudHidden(env, !hudHiddenOnAll(env)),
  },
  {
    id: 'slide.showHud',
    label: HUD_SHOW_LABEL,
    tip: 'Num slide de minigame o HUD fica oculto (ele cobriria os controles de toque); marque para mostrar mesmo assim.',
    icon: EyeRegular,
    keywords: ['hud', 'mostrar hud', 'minigame'],
    enabled: (env) => {
      if (!editable(env)) return false;
      const doc = st(env).doc;
      const ids = hudTargets(env);
      return !!doc && ids.length > 0 && ids.every((id) => isModuleSlide(viewSlide(doc, id)));
    },
    checked: (env) => hudTargets(env).length > 0 && !hudHiddenOnAll(env),
    run: (env) => void setHudHidden(env, !hudHiddenOnAll(env)),
  },
  {
    id: 'hud.moveToHud',
    label: HUD_MOVE_LABEL,
    tip: HUD_MOVE_HINT,
    icon: ArrowMoveRegular,
    keywords: ['hud', 'mover para o hud', 'todos os slides', 'placar'],
    enabled: (env) => editable(env) && layoutHudSelection(env) !== null && activeChapter(env) !== null,
    run: (env) => {
      const sel = layoutHudSelection(env);
      const chapter = activeChapter(env);
      if (!sel || !chapter) return;
      const s = st(env);
      if (!s.doc?.project.chapters.find((c) => c.id === chapter)?.hud && ioView(s).migrating) {
        // criar o HUD num importado "em migração" pede Concluir migração antes (a mesma janela do HUD)
        void openChapterHud(env, { chapter });
        return;
      }
      s.dispatch(moveLayoutObjectsToHud, { layout: sel.layout, ids: sel.ids, chapter });
    },
  },
];
