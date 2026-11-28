/**
 * Comandos de interface do SLIDE VINCULADO (dono: V02 — docs/PLANO_F5.md; IDs reservados pelo arquiteto
 * do editor no esqueleto da F5): **Desvincular** (`link.unlink`), **Desvincular só a herança**,
 * **Restaurar herança** (`link.restore`), **Novo passo de movimento** (`speech.newStep`), **Duplicar
 * fala** (irmã que continua vinculada), **Duplicar como slide comum** e **Excluir base de falas…** (janela
 * `link/delete-base.overlay.tsx`: escolher a fala que toma o lugar da base). Sem lugar na faixa ainda (pedido
 * ao arquiteto do editor): menus de contexto das miniaturas e do objeto (`src/link/link.menu.ts`) e a
 * pesquisa de comandos. Nenhum ID planejado é tocado; nenhuma tecla nova.
 */
import { ArrowMoveRegular } from '@fluentui/react-icons/svg/arrow-move';
import { ArrowResetRegular } from '@fluentui/react-icons/svg/arrow-reset';
import { CopyRegular } from '@fluentui/react-icons/svg/copy';
import { LinkDismissRegular } from '@fluentui/react-icons/svg/link-dismiss';
import { hasF5Fields, isLinkedSlide } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import {
  duplicatePlain,
  linkedLinesFor,
  newStep,
  promotionPlan,
  restoreInheritance,
  unlink,
} from '../doc/commands/link.ts';
import { duplicateSlides } from '../doc/commands/slides.ts';
import { inheritanceOf } from '../doc/slide-view.ts';
import { openDeleteBase } from '../link/delete-base.overlay.tsx';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** Os slides selecionados na faixa (ou o ativo) que são BASE de falas que ficam. */
function basesToDelete(env: EditorEnv): readonly string[] | null {
  const s = st(env);
  if (!s.doc) return null;
  const ids = s.selection.slides.length ? s.selection.slides : s.selection.slide ? [s.selection.slide] : [];
  return ids.length && promotionPlan(s.doc, ids).length ? ids : null;
}

/** O slide ativo (carregado) e o cru dele. */
function active(env: EditorEnv) {
  const s = st(env);
  const id = s.selection.slide;
  const raw = s.doc && id ? s.doc.slides[id] : undefined;
  return s.doc && id && raw ? { doc: s.doc, id, raw } : null;
}

/** O objeto selecionado (um só) com sobrescrita NESTE slide. */
function overridden(env: EditorEnv) {
  const a = active(env);
  const sel = st(env).selection.objects;
  if (!a || sel.length !== 1) return null;
  const inh = inheritanceOf(a.doc, a.id, sel[0] as string);
  return inh?.overridden ? { slide: a.id, id: sel[0] as string } : null;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'link.unlink',
    label: 'Desvincular',
    tip: 'Este slide passa a ter o próprio palco (uma cópia de tudo o que herdava): mudar a base não muda mais ele. Os que herdam dele continuam iguais.',
    icon: LinkDismissRegular,
    enabled: (env) => {
      const a = active(env);
      return !!a && hasF5Fields(a.raw);
    },
    run: (env) => {
      const a = active(env);
      if (a) st(env).dispatch(unlink, { slide: a.id });
    },
  },
  {
    id: 'link.unlinkInheritance',
    label: 'Desvincular só a herança',
    tip: 'Congela o palco herdado, mas a fala continua no layout (mudar o layout ainda muda esta fala).',
    icon: LinkDismissRegular,
    enabled: (env) => {
      const a = active(env);
      return !!a && isLinkedSlide(a.raw);
    },
    run: (env) => {
      const a = active(env);
      if (a) st(env).dispatch(unlink, { slide: a.id, mode: 'inheritance' });
    },
  },
  {
    id: 'link.restore',
    label: 'Restaurar herança',
    tip: 'Tira as mudanças deste objeto só nesta fala: ele volta a ser como vem da base (ou do layout).',
    icon: ArrowResetRegular,
    enabled: (env) => overridden(env) !== null,
    run: (env) => {
      const o = overridden(env);
      if (o) st(env).dispatch(restoreInheritance, o);
    },
  },
  {
    id: 'speech.newStep',
    label: 'Novo passo de movimento',
    tip: 'Slide seguinte, vinculado a este e sem fala, com Morph: arraste os personagens para a pose nova (a caixa de fala some sozinha).',
    icon: ArrowMoveRegular,
    enabled: (env) => {
      const a = active(env);
      return !!a && linkedLinesFor(a.doc);
    },
    run: (env) => {
      const a = active(env);
      if (a) st(env).dispatch(newStep, { after: a.id });
    },
  },
  {
    id: 'link.duplicateLine',
    label: 'Duplicar fala (continua vinculada)',
    tip: 'Cópia desta fala que continua herdando da MESMA base: mudar a base muda as duas.',
    icon: CopyRegular,
    enabled: (env) => {
      const a = active(env);
      return !!a && isLinkedSlide(a.raw);
    },
    run: (env) => {
      const a = active(env);
      if (a) st(env).dispatch(duplicateSlides, { ids: [a.id] });
    },
  },
  {
    id: 'link.deleteBase',
    label: 'Excluir base de falas…',
    tip: 'Exclui o slide de que outras falas herdam: uma delas toma o lugar dele com o mesmo palco (escolha qual).',
    icon: DeleteRegular,
    enabled: (env) => basesToDelete(env) !== null,
    run: (env) => {
      const ids = basesToDelete(env);
      if (ids) openDeleteBase(env.store, ids);
    },
  },
  {
    id: 'link.duplicatePlain',
    label: 'Duplicar como slide comum',
    tip: 'Cópia independente com o mesmo palco: não herda de ninguém.',
    icon: CopyRegular,
    enabled: (env) => {
      const a = active(env);
      return !!a && hasF5Fields(a.raw);
    },
    run: (env) => {
      const a = active(env);
      if (a) st(env).dispatch(duplicatePlain, { slide: a.id });
    },
  },
];
