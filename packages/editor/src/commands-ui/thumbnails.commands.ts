/**
 * Comandos de SLIDE, de navegação, de seção e de modo de exibição da faixa de miniaturas (dono:
 * E04 — PLANO_F4 §3): Novo/Duplicar/Excluir/Ocultar (E00), Mover para Cima/Baixo (Ctrl+↑/↓),
 * Renomear Slide (F2 com o foco nas miniaturas), Excluir e Redirecionar…, seções (Recolher/
 * Expandir Tudo; adicionar/renomear/mover/remover pelos comandos de seção do núcleo — E01) e
 * Normal / Classificação de Slides. Localizar/Substituir: `find.commands.ts`.
 */
import { RenameRegular as RenameIcon } from '@fluentui/react-icons/svg/rename';
import { SlideArrowRightRegular as RedirectIcon } from '@fluentui/react-icons/svg/slide-arrow-right';
import { SlideGridRegular as SorterIcon } from '@fluentui/react-icons/svg/slide-grid';
import { SlideTextRegular as NormalIcon } from '@fluentui/react-icons/svg/slide-text';
import { TextCollapseRegular as CollapseIcon } from '@fluentui/react-icons/svg/text-collapse';
import { TextExpandRegular as ExpandIcon } from '@fluentui/react-icons/svg/text-expand';
import { TabAddRegular as SectionAddIcon } from '@fluentui/react-icons/svg/tab-add';
import { ArrowDownRegular as MoveDownIcon } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular as MoveUpIcon } from '@fluentui/react-icons/svg/arrow-up';
import { isFullyLoaded, orderedSlideIds, sectionKeys } from '../doc/model.ts';
import { slideAfterForNew } from '../components/inventory/model.ts';
import { duplicateSlides, moveSlides, newSlide, setSlidesHidden, type NewSlideArgs } from '../doc/commands/slides.ts';
import type { EditorEnv } from '../app/env.tsx';
import { deleteSlidesOrAsk } from '../thumbnails/delete.ts';
import { inDocOrder, nudgeTarget } from '../thumbnails/drag.ts';
import { currentSection, sectionActions } from '../thumbnails/sections.ts';
import { openThumbDialog } from '../thumbnails/view.ts';
import { SELECT_ALL_KEYS } from '../canvas/keyguard.ts';
import { HUD_SLIDE_LOCKED } from '../doc/f6.ts';
import { activeSlide, hasDoc, hudSlideSelected, slidesFocus, st } from './helpers.ts';
import { DeleteIcon, DuplicateSlideIcon, HideSlideIcon, NewSlideIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/**
 * Onde o Novo Slide (Ctrl+M) entra: depois do ativo — ou, com o slide do HUD do capítulo ativo (Editar HUD), depois do
 * ÚLTIMO slide da história do capítulo: o slide novo nunca cai na seção oculta do HUD (F6 — Pedido 5 da L08, W13 onda
 * 2; a MESMA regra dos slides novos dos componentes, `slideAfterForNew`).
 */
export function newSlidePlace(env: EditorEnv): NewSlideArgs {
  const s = st(env);
  const at = s.selection.slide;
  if (!s.doc || !at) return {};
  const after = slideAfterForNew(s.doc, at);
  return after !== at ? { after } : {};
}

/** Slides selecionados na faixa (ou o ativo), na ordem do documento. */
export function selectedSlides(env: EditorEnv): string[] {
  const s = st(env);
  if (!s.doc) return [];
  const ids = s.selection.slides.length ? s.selection.slides : s.selection.slide ? [s.selection.slide] : [];
  return inDocOrder(s.doc.project, ids);
}

/**
 * Selecionar TODOS os slides (Ctrl+T/Ctrl+A no perfil português, Ctrl+A no inglês, com o foco nas miniaturas — e a
 * Página Inicial › Selecionar ▾ › Selecionar Tudo com o foco nelas), como o PowerPoint: o projeto inteiro, também os
 * das seções recolhidas; o ativo continua o mesmo. Pendência da onda A (pedido do E05 ao E04), feita no E14.
 */
export function selectAllSlides(env: EditorEnv): void {
  const s = st(env);
  if (!s.doc) return;
  const all = orderedSlideIds(s.doc.project);
  const active = s.selection.slide ?? all[0] ?? null;
  if (!active) return;
  s.select({ slide: active, slides: all, objects: [] });
  if (s.view.focus !== 'slides') s.setView({ focus: 'slides' });
}

/**
 * Ctrl+↑ / Ctrl+↓: um passo (no limite da seção, entra na vizinha). Links relativos ("Próximo
 * slide"/"Slide anterior") que mudam de destino: o próprio store avisa, com "Fixar destino antigo".
 */
export function nudgeSlides(env: EditorEnv, dir: -1 | 1): boolean {
  const s = st(env);
  const doc = s.doc;
  if (!doc) return false;
  const ids = selectedSlides(env);
  const to = ids.length ? nudgeTarget(doc.project, ids, dir) : null;
  return !!to && s.dispatch(moveSlides, { ids, to });
}

const canNudge = (env: EditorEnv, dir: -1 | 1): boolean => {
  const doc = st(env).doc;
  const ids = selectedSlides(env);
  return !!doc && ids.length > 0 && nudgeTarget(doc.project, ids, dir) !== null;
};

/** Recolher/expandir TODAS as seções (Seção ▾, como o PowerPoint). */
function setAllCollapsed(env: EditorEnv, collapse: boolean): void {
  const doc = st(env).doc;
  if (!doc) return;
  st(env).setView({ collapsed: collapse ? sectionKeys(doc.project) : [] });
}

/** O projeto tem mais de uma seção (recolher faz sentido)? */
const hasSections = (env: EditorEnv): boolean => {
  const doc = st(env).doc;
  return !!doc && sectionKeys(doc.project).length > 1;
};

function goRelative(env: EditorEnv, where: 'next' | 'prev' | 'first' | 'last'): void {
  const { doc, selection } = st(env);
  if (!doc) return;
  const ids = orderedSlideIds(doc.project);
  const i = selection.slide ? ids.indexOf(selection.slide) : -1;
  const target =
    where === 'first' ? ids[0] : where === 'last' ? ids[ids.length - 1] : ids[i + (where === 'next' ? 1 : -1)];
  if (target) st(env).select({ slide: target, slides: [target], objects: [] });
}

/**
 * Excluir Slide pela interface (docs/EDITOR.md §8.7): links de OUTROS slides para os excluídos
 * passam ao slide que ficou no lugar, na mesma entrada da história, e a barra diz quantos
 * (`thumbnails/delete.ts`); a base de falas cujo herdeiro traria de volta um objeto do mundo abre a janela da base.
 */
function deleteSelectedSlides(env: EditorEnv): void {
  const s = st(env);
  void deleteSlidesOrAsk(env, s.selection.slides.length ? s.selection.slides : activeIds(env));
}

/** O slide ativo como lista (sem seleção múltipla). */
function activeIds(env: EditorEnv): string[] {
  const id = st(env).selection.slide;
  return id ? [id] : [];
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'slide.selectAll',
    label: 'Selecionar Todos os Slides',
    tip: 'Seleciona todos os slides do projeto (com o foco nas miniaturas).',
    // as MESMAS teclas do Selecionar Tudo do palco (`object.selectAll`), que deixa a tecla para as miniaturas
    ...SELECT_ALL_KEYS,
    scope: 'slides',
    keyWhen: slidesFocus,
    enabled: hasDoc,
    run: selectAllSlides,
  },
  {
    id: 'slide.new',
    label: 'Novo Slide',
    tip: 'Insere um slide depois do atual, com o mesmo fundo, música e modo de avanço (Ctrl+M; Enter nas miniaturas).',
    icon: NewSlideIcon,
    keys: ['Ctrl+M', 'Enter'],
    scope: 'slides',
    enabled: (env) => activeSlide(env) !== null,
    keyWhen: (env, key) => key !== 'Enter' || slidesFocus(env),
    run: (env) => void st(env).dispatch(newSlide, newSlidePlace(env)),
  },
  {
    id: 'slide.duplicate',
    label: 'Duplicar Slide',
    tip: 'Cria uma cópia independente dos slides selecionados (Ctrl+D na faixa de miniaturas).',
    icon: DuplicateSlideIcon,
    keys: ['Ctrl+D'],
    scope: 'slides',
    // F6: o slide do HUD do capítulo não é copiado (a dica diz por quê)
    enabled: (env) => activeSlide(env) !== null && !hudSlideSelected(env),
    describe: (env) => (hudSlideSelected(env) ? HUD_SLIDE_LOCKED : 'Duplicar Slide'),
    run: (env) => void st(env).dispatch(duplicateSlides, {}),
  },
  {
    id: 'slide.delete',
    label: 'Excluir Slide',
    tip: 'Exclui os slides selecionados. Links e saves que levavam a eles passam para o slide seguinte.',
    icon: DeleteIcon,
    keys: ['Delete', 'Backspace'],
    scope: 'slides',
    // o BOTÃO vale com qualquer foco; a TECLA só com o foco nas miniaturas (no palco é do objeto)
    enabled: (env) => activeSlide(env) !== null,
    keyWhen: slidesFocus,
    run: deleteSelectedSlides,
  },
  {
    id: 'slide.toggleHidden',
    label: 'Ocultar Slide',
    tip: '"Próximo" pula slides ocultos; eles continuam alcançáveis por link.',
    // F6 (L11 (g), PLANO_F6 §1.2): as palavras do usuário ("esconder slide", "pular slide")
    keywords: ['esconder slide', 'pular slide', 'esconder', 'pular na sequencia'],
    icon: HideSlideIcon,
    enabled: (env) => activeSlide(env) !== null,
    checked: (env) => {
      const id = activeSlide(env);
      return id ? st(env).doc?.slides[id]?.hidden === true : false;
    },
    run: (env) => {
      const id = activeSlide(env);
      const hidden = id ? st(env).doc?.slides[id]?.hidden === true : false;
      st(env).dispatch(setSlidesHidden, { hidden: !hidden });
    },
  },
  // --- navegação -----------------------------------------------------------------------
  {
    id: 'nav.next',
    label: 'Próximo slide',
    keys: ['PageDown'],
    scope: 'slides',
    enabled: hasDoc,
    run: (env) => goRelative(env, 'next'),
  },
  {
    id: 'nav.prev',
    label: 'Slide anterior',
    keys: ['PageUp'],
    scope: 'slides',
    enabled: hasDoc,
    run: (env) => goRelative(env, 'prev'),
  },
  {
    id: 'nav.first',
    label: 'Primeiro slide',
    keys: ['Home'],
    scope: 'slides',
    enabled: hasDoc,
    run: (env) => goRelative(env, 'first'),
  },
  {
    id: 'nav.last',
    label: 'Último slide',
    keys: ['End'],
    scope: 'slides',
    enabled: hasDoc,
    run: (env) => goRelative(env, 'last'),
  },
  {
    id: 'nav.down',
    label: 'Próximo slide',
    keys: ['ArrowDown'],
    scope: 'slides',
    enabled: hasDoc,
    keyWhen: slidesFocus,
    run: (env) => goRelative(env, 'next'),
  },
  {
    id: 'nav.up',
    label: 'Slide anterior',
    keys: ['ArrowUp'],
    scope: 'slides',
    enabled: hasDoc,
    keyWhen: slidesFocus,
    run: (env) => goRelative(env, 'prev'),
  },
  // --- mover, renomear, excluir e redirecionar ------------------------------------------
  {
    id: 'slide.moveUp',
    label: 'Mover Slide para Cima',
    tip: 'Sobe os slides selecionados uma posição; no início da seção, vão para o fim da seção de cima (Ctrl+↑ nas miniaturas).',
    icon: MoveUpIcon,
    keys: ['Ctrl+ArrowUp'],
    scope: 'slides',
    keyWhen: slidesFocus,
    enabled: (env) => canNudge(env, -1) && !hudSlideSelected(env),
    describe: (env) => (hudSlideSelected(env) ? HUD_SLIDE_LOCKED : 'Mover Slide para Cima'),
    run: (env) => void nudgeSlides(env, -1),
  },
  {
    id: 'slide.moveDown',
    label: 'Mover Slide para Baixo',
    tip: 'Desce os slides selecionados uma posição; no fim da seção, vão para o início da seção de baixo (Ctrl+↓ nas miniaturas).',
    icon: MoveDownIcon,
    keys: ['Ctrl+ArrowDown'],
    scope: 'slides',
    keyWhen: slidesFocus,
    enabled: (env) => canNudge(env, 1) && !hudSlideSelected(env),
    describe: (env) => (hudSlideSelected(env) ? HUD_SLIDE_LOCKED : 'Mover Slide para Baixo'),
    run: (env) => void nudgeSlides(env, 1),
  },
  {
    id: 'slide.rename',
    label: 'Renomear Slide…',
    tip: 'Dá um nome ao slide (F2 nas miniaturas). O nome aparece na miniatura, nos links ("Ir para: Parque") e no Localizar; o número muda quando você insere slides, o nome não.',
    icon: RenameIcon,
    keys: ['F2'],
    scope: 'slides',
    keyWhen: slidesFocus,
    enabled: (env) => activeSlide(env) !== null && !!st(env).doc?.slides[activeSlide(env) as string],
    run: (env) => {
      const id = activeSlide(env);
      if (id) openThumbDialog(env.store, { kind: 'renameSlide', slide: id });
    },
  },
  {
    id: 'slide.deleteTo',
    label: 'Excluir e Redirecionar…',
    tip: 'Exclui os slides selecionados e manda os links e os saves que levavam a eles para um slide escolhido na lista.',
    icon: RedirectIcon,
    enabled: (env) => {
      const doc = st(env).doc;
      return !!doc && isFullyLoaded(doc) && selectedSlides(env).length > 0;
    },
    run: (env) => {
      const ids = selectedSlides(env);
      if (ids.length) openThumbDialog(env.store, { kind: 'deleteTo', ids });
    },
  },
  // --- capítulos (W17, erick-04: o núcleo `chapter.add`/`chapter.set` existia sem nenhum lugar na interface) ---
  {
    id: 'chapter.new',
    label: 'Novo Capítulo…',
    tip: 'Cria um capítulo novo (com uma seção e um slide em branco) depois do capítulo atual: ele aparece na tela Capítulos do jogo.',
    icon: SectionAddIcon,
    keywords: ['capítulo', 'capitulo', 'criar capítulo', 'ato', 'episódio'],
    enabled: (env) => hasDoc(env),
    run: (env) => {
      const s = st(env);
      const ref = currentSection(env);
      const after = ref?.chapter ?? s.doc?.project.chapters.at(-1)?.id;
      openThumbDialog(env.store, { kind: 'newChapter', ...(after ? { after } : {}) });
    },
  },
  {
    id: 'chapter.rename',
    label: 'Renomear Capítulo…',
    tip: 'Muda o título do capítulo (o da tela Capítulos do jogo) e, se quiser, em que slide ele começa.',
    icon: RenameIcon,
    keywords: ['capítulo', 'capitulo', 'título do capítulo', 'início do capítulo'],
    enabled: (env) => currentSection(env) !== null,
    run: (env) => {
      const ref = currentSection(env);
      if (ref) openThumbDialog(env.store, { kind: 'chapter', chapter: ref.chapter });
    },
  },
  // --- seções (comandos de seção do núcleo; a "atual" = cabeçalho clicado ou slide ativo) ---
  {
    id: 'section.add',
    label: 'Adicionar Seção',
    tip: 'Começa uma seção nova no slide selecionado (ele e os seguintes da seção vão para ela) e pede o nome.',
    icon: SectionAddIcon,
    enabled: (env) => hasDoc(env),
    run: (env) => void sectionActions.add(env),
  },
  {
    id: 'section.rename',
    label: 'Renomear Seção…',
    tip: 'Muda o nome da seção (o arquivo continua o mesmo).',
    icon: RenameIcon,
    enabled: (env) => currentSection(env) !== null,
    run: (env) => {
      const ref = currentSection(env);
      if (ref) sectionActions.rename(env, ref.chapter, ref.section);
    },
  },
  {
    id: 'section.remove',
    label: 'Remover Seção',
    tip: 'Tira a divisão: os slides da seção ficam, no fim da seção de cima.',
    icon: DeleteIcon,
    enabled: (env) => sectionActions.canRemove(env, currentSection(env)),
    run: (env) => {
      const ref = currentSection(env);
      if (ref) sectionActions.remove(env, ref, false);
    },
  },
  {
    id: 'section.removeWithSlides',
    label: 'Remover Seção e Slides',
    tip: 'Exclui a seção e os slides dela (links e saves vão para o slide que ficar no lugar; Ctrl+Z desfaz).',
    enabled: (env) => sectionActions.canRemove(env, currentSection(env)),
    run: (env) => {
      const ref = currentSection(env);
      if (ref) sectionActions.remove(env, ref, true);
    },
  },
  {
    id: 'section.moveUp',
    label: 'Mover Seção para Cima',
    icon: MoveUpIcon,
    enabled: (env) => sectionActions.canMove(env, currentSection(env), -1),
    run: (env) => {
      const ref = currentSection(env);
      if (ref) sectionActions.move(env, ref, -1);
    },
  },
  {
    id: 'section.moveDown',
    label: 'Mover Seção para Baixo',
    icon: MoveDownIcon,
    enabled: (env) => sectionActions.canMove(env, currentSection(env), 1),
    run: (env) => {
      const ref = currentSection(env);
      if (ref) sectionActions.move(env, ref, 1);
    },
  },
  {
    id: 'section.collapseAll',
    label: 'Recolher Tudo',
    tip: 'Recolhe todas as seções na faixa de miniaturas.',
    icon: CollapseIcon,
    enabled: hasSections,
    run: (env) => setAllCollapsed(env, true),
  },
  {
    id: 'section.expandAll',
    label: 'Expandir Tudo',
    tip: 'Mostra os slides de todas as seções.',
    icon: ExpandIcon,
    enabled: hasSections,
    run: (env) => setAllCollapsed(env, false),
  },
  // --- modos de exibição ---------------------------------------------------------------
  {
    id: 'view.normal',
    label: 'Normal',
    tip: 'Miniaturas, slide e anotações.',
    icon: NormalIcon,
    enabled: hasDoc,
    checked: (env) => st(env).view.mode === 'normal',
    run: (env) => st(env).setView({ mode: 'normal', focus: 'slides' }),
  },
  {
    id: 'view.slideSorter',
    label: 'Classificação de Slides',
    tip: 'Todos os slides em grade, para reorganizar arrastando (clique duplo volta ao modo Normal no slide).',
    icon: SorterIcon,
    enabled: hasDoc,
    checked: (env) => st(env).view.mode === 'sorter',
    run: (env) => st(env).setView({ mode: 'sorter', focus: 'slides' }),
  },
];
