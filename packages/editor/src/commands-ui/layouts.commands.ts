/**
 * Comandos de interface dos LAYOUTS DE JOGO (dono: V05 — docs/PLANO_F5.md; arquivo NOVO, dono pelo nome —
 * regra do E00): **Slide Mestre** (`view.master`, o ID planejado de Exibir › Modos de Exibição Mestres),
 * **Criar layout a partir da seleção…**, **Nova Fala na cena…** e **Editar no Slide Mestre** (menus de
 * contexto do objeto, das miniaturas e do Painel de Seleção — `src/layouts/layouts.menu.ts`,
 * `src/panes/selection/roles.menu.ts`). Nenhuma tecla nova. Habilitados só onde a interface dos layouts vale
 * (`layoutsAvailable` — a ordem das ondas, `src/layouts/state.ts`).
 */
import { BookOpenRegular } from '@fluentui/react-icons/svg/book-open';
import { ChatAddRegular } from '@fluentui/react-icons/svg/chat-add';
import { SlideLayoutRegular } from '@fluentui/react-icons/svg/slide-layout';
import type { EditorEnv } from '../app/env.tsx';
import { layoutOfObject } from '../doc/commands/layouts.ts';
import { objectLink } from '../doc/slide-view.ts';
import {
  effectiveLayout,
  LAYOUTS_LATER,
  layoutsAvailable,
  masterView,
  openFromSelection,
  openMaster,
  openScenePicker,
} from '../layouts/state.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** O objeto do LAYOUT selecionado (um só) no slide ativo. */
function selectedLayoutObject(env: EditorEnv): { layout: string; object: string } | null {
  const s = st(env);
  const slide = s.selection.slide;
  const sel = s.selection.objects;
  if (!s.doc || !slide || sel.length !== 1) return null;
  const id = sel[0] as string;
  const link = objectLink(s.doc, slide, id);
  if (link?.origin !== 'layout' || !link.layout) return null;
  // mensagens do chat têm ID sintético: a vaga-modelo é a do layout
  return { layout: link.layout.id, object: layoutOfObject(id) === link.layout.id ? id : '' };
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'view.master',
    label: 'Slide Mestre',
    tip: 'Layouts de jogo (caixa de fala, nome, retrato, avançar): mudar aqui muda todas as falas que usam o layout.',
    icon: SlideLayoutRegular,
    enabled: (env) => layoutsAvailable(st(env).doc),
    checked: (env) => masterView(st(env).view) !== null,
    run: (env) => {
      const s = st(env);
      if (!layoutsAvailable(s.doc)) {
        s.notify('info', LAYOUTS_LATER);
        return;
      }
      openMaster(env.store, { layout: effectiveLayout(s.doc, s.selection.slide) });
    },
  },
  {
    id: 'layout.fromSelection',
    label: 'Criar layout a partir da seleção…',
    tip: 'A caixa de fala, o nome e o ▶ selecionados (e o retrato, a tecla…) viram um layout de jogo, com as animações deles.',
    icon: BookOpenRegular,
    enabled: (env) => {
      const s = st(env);
      // (V03) só objetos do PALCO viram layout: as vagas de um layout já são de um layout — com a camada de VN ligada
      // em todo projeto, o item sobrava no menu da caixa de fala e o menu passava da altura do laptop
      return (
        layoutsAvailable(s.doc) && !!s.selection.slide && s.selection.objects.some((id) => layoutOfObject(id) === null)
      );
    },
    run: (env) => {
      const s = st(env);
      const slide = s.selection.slide;
      if (!slide || !s.selection.objects.length) return;
      openFromSelection(env.store, { slide, ids: [...s.selection.objects] });
    },
  },
  {
    id: 'layout.newLineInScene',
    label: 'Nova Fala na cena…',
    tip: 'Nova fala de OUTRA cena (escolha a cena), logo depois deste slide — para voltar a uma cena depois de um corte.',
    icon: ChatAddRegular,
    enabled: (env) => {
      const s = st(env);
      return layoutsAvailable(s.doc) && !!s.selection.slide;
    },
    run: (env) => {
      const after = st(env).selection.slide;
      if (after) openScenePicker(env.store, { after });
    },
  },
  {
    id: 'layout.editInMaster',
    label: 'Editar no Slide Mestre',
    tip: 'Este objeto vem do layout de jogo: mudá-lo no Slide Mestre muda todas as falas que usam o layout.',
    icon: SlideLayoutRegular,
    enabled: (env) => selectedLayoutObject(env) !== null,
    run: (env) => {
      const o = selectedLayoutObject(env);
      if (o) openMaster(env.store, { layout: o.layout, object: o.object || null });
    },
  },
];
