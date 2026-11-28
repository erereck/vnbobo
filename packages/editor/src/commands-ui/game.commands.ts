/**
 * Comandos da CAMADA SEM CÓDIGO (dono: E11 — docs/EDITOR.md §11): os planejados de `builtin.ts` com
 * os MESMOS IDs e teclas — Inserir › Links (**Link**, Ctrl+K; **Ação**, sem atalho, como no
 * PowerPoint), "Editar Link…"/"Remover Link" (menu do objeto e do texto), Inserir › Jogo (Área de
 * Toque, Rótulo de Variável, Campo de Texto) e a aba Jogo (Configurações de Ação, Ao Entrar/Sair do
 * Slide, Recebe Toque, Escolhas, Variáveis).
 *
 * Ctrl+K DENTRO do texto em edição (campo digitável: só escopo `textEdit` vale ali) é o mesmo Link,
 * para o TRECHO selecionado — um comando à parte (`insert.linkText`, escopo `textEdit` + `keyWhen`).
 */
import { BracesVariableRegular } from '@fluentui/react-icons/svg/braces-variable';
import { HandPointRegular } from '@fluentui/react-icons/svg/hand-point';
import { LinkDismissRegular } from '@fluentui/react-icons/svg/link-dismiss';
import { LinkEditRegular } from '@fluentui/react-icons/svg/link-edit';
import { NumberSymbolRegular } from '@fluentui/react-icons/svg/number-symbol';
import { TapSingleRegular } from '@fluentui/react-icons/svg/tap-single';
import { TextFieldRegular } from '@fluentui/react-icons/svg/text-field';
import type { Action, ObjectId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { armHotspot } from '../actions/controls.overlay.tsx';
import { applyLink } from '../actions/link.overlay.tsx';
import { actionsExt, openActionsPane, openControlDialog, openLinkDialog } from '../actions/view.ts';
import { CHOICE_TYPE } from '../components/choice/model.ts';
import { openNewComponent } from '../components/form/view.ts';
import { linkTargetOf, setChoices, setUiElement } from '../doc/commands/actions.ts';
import { readObject, viewSlide } from '../doc/slide-view.ts';
import { insertModeOf, customInsertOf } from '../insert/tool.ts';
import { activeTextSession } from '../text/active.ts';
import { slideReady } from './insert.commands.ts';
import { st } from './helpers.ts';
import { ActionIcon, LinkIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** O texto em edição no lugar (o Link vale para o TRECHO selecionado). */
function textSession(env: EditorEnv) {
  const s = st(env);
  const session = activeTextSession(env.store);
  return session && s.view.editingText === session.id ? session : null;
}

/** Objetos selecionados no slide atual (carregado, sem prévia). */
function selected(env: EditorEnv): { slide: string; ids: ObjectId[] } | null {
  const s = st(env);
  if (!slideReady(env) || !s.selection.slide || !s.selection.objects.length) return null;
  return { slide: s.selection.slide, ids: [...s.selection.objects] };
}

/**
 * Link de TRECHO só com texto SELECIONADO na edição. Só o cursor (acabou de digitar o rótulo do botão) = o Link é da
 * FORMA em edição, como a pessoa espera: antes ia para um trecho VAZIO e nada acontecia, em silêncio (achado do
 * roteiro dos novatos do E14: Inserir › Formas › digitar "Ir à praia" › Inserir › Link › slide › OK = botão sem link).
 */
function rangeSession(env: EditorEnv): ReturnType<typeof textSession> {
  const session = textSession(env);
  return session && session.hasRange() ? session : null;
}

/** O Link atual: do trecho selecionado no texto em edição ou do(s) objeto(s) (a forma em edição sem seleção). */
function hasLink(env: EditorEnv): boolean {
  const session = rangeSession(env);
  if (session) return !!linkTargetOf(session.formatState().link?.click);
  const editing = textSession(env);
  const doc0 = st(env).doc;
  if (editing && doc0)
    return !!linkTargetOf(readObject(doc0, editing.slide, editing.id)?.on?.click as Action[] | undefined);
  const sel = selected(env);
  const doc = st(env).doc;
  if (!sel || !doc) return false;
  return sel.ids.some((id) => !!linkTargetOf(readObject(doc, sel.slide, id)?.on?.click as Action[] | undefined));
}

/** Abre a janela Link (texto em edição: o trecho; senão os objetos selecionados). */
function openLink(env: EditorEnv): void {
  const editing = textSession(env);
  if (editing) {
    openLinkDialog(env.store, { slide: editing.slide, ids: [editing.id], text: editing.hasRange() });
    return;
  }
  const sel = selected(env);
  if (sel) openLinkDialog(env.store, { slide: sel.slide, ids: sel.ids, text: false });
}

const canLink = (env: EditorEnv): boolean => !!textSession(env) || !!selected(env);

/** Um objeto selecionado (Configurações de Ação). */
function oneObject(env: EditorEnv): boolean {
  const sel = selected(env);
  return !!sel && sel.ids.length === 1;
}

const LINK_TIP =
  'Liga o objeto (ou o texto selecionado) a outro slide: Primeiro, Último, Próximo, Anterior ou um slide da lista — como o "Colocar neste Documento" do PowerPoint.';

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'insert.link',
    label: 'Link',
    tip: LINK_TIP,
    icon: LinkIcon,
    keys: ['Ctrl+K'],
    enabled: canLink,
    run: openLink,
  },
  {
    // Ctrl+K com o texto em edição (o campo é digitável: só `textEdit`/`global` valem)
    id: 'insert.linkText',
    label: 'Link no Texto Selecionado',
    tip: LINK_TIP,
    icon: LinkIcon,
    keys: ['Ctrl+K'],
    scope: 'textEdit',
    keyWhen: (env) => !!textSession(env),
    enabled: (env) => !!textSession(env),
    run: openLink,
  },
  {
    id: 'link.edit',
    label: 'Editar Link…',
    tip: 'Muda o destino do link do objeto ou do texto.',
    icon: LinkEditRegular,
    enabled: (env) => canLink(env) && hasLink(env),
    run: openLink,
  },
  {
    id: 'link.remove',
    label: 'Remover Link',
    tip: 'Tira o salto do objeto (ou do texto selecionado); as outras ações ficam.',
    icon: LinkDismissRegular,
    enabled: (env) => canLink(env) && hasLink(env),
    run: (env) => {
      const session = textSession(env);
      if (session) {
        applyLink(env, { slide: session.slide, ids: [session.id], text: true }, null);
        return;
      }
      const sel = selected(env);
      if (sel) applyLink(env, { ...sel, text: false }, null);
    },
  },
  {
    id: 'insert.action',
    label: 'Ação',
    tip: 'Configurações de Ação do objeto selecionado: ao clicar/tocar e ao passar o mouse/arrastar o dedo.',
    icon: ActionIcon,
    enabled: oneObject,
    run: (env) => openActionsPane(env, { mode: 'object', tab: 'click' }),
  },
  {
    id: 'insert.hotspot',
    label: 'Área de Toque',
    tip: 'Retângulo invisível que recebe toque/hover (tracejado só no editor). Arraste no slide.',
    icon: TapSingleRegular,
    enabled: slideReady,
    checked: (env) => insertModeOf(st(env).view)?.kind === 'custom' && customInsertOf(env.store)?.id === 'hotspot',
    run: armHotspot,
  },
  {
    id: 'insert.variableLabel',
    label: 'Rótulo de Variável',
    tip: 'Texto com {Placar} que acompanha a variável.',
    icon: NumberSymbolRegular,
    enabled: slideReady,
    run: (env) => openControlDialog(env.store, { kind: 'label' }),
  },
  {
    id: 'insert.textInput',
    label: 'Campo de Texto',
    tip: 'O jogador digita (nome, senha) numa variável.',
    icon: TextFieldRegular,
    enabled: slideReady,
    run: (env) => openControlDialog(env.store, { kind: 'textInput' }),
  },
  {
    id: 'game.actionSettings',
    label: 'Configurações de Ação',
    tip: 'O que acontece ao tocar/clicar ou ao passar o dedo/mouse no objeto (sem código).',
    icon: ActionIcon,
    enabled: slideReady,
    checked: (env) => st(env).view.taskPane === 'actions',
    run: (env) => openActionsPane(env, { mode: st(env).selection.objects.length === 1 ? 'object' : 'slide' }),
  },
  {
    id: 'game.slideEvents',
    label: 'Ao Entrar/Sair do Slide',
    tip: 'Ações ao entrar e ao sair do slide, o avanço (tocar em qualquer lugar, após N s) e as Escolhas.',
    enabled: slideReady,
    checked: (env) => st(env).view.taskPane === 'actions' && actionsExt(st(env).view).mode === 'slide',
    run: (env) => openActionsPane(env, { mode: 'slide', focus: 'enter' }),
  },
  {
    id: 'game.uiElement',
    label: 'Recebe Toque',
    tip: 'Num slide "Ao tocar em qualquer lugar", só os objetos marcados recebem o toque (nos outros, o toque avança).',
    icon: HandPointRegular,
    enabled: (env) => !!selected(env),
    checked: (env) => {
      const sel = selected(env);
      const doc = st(env).doc;
      return !!sel && !!doc && sel.ids.every((id) => readObject(doc, sel.slide, id)?.ui === true);
    },
    run: (env) => {
      const sel = selected(env);
      const doc = st(env).doc;
      if (!sel || !doc) return;
      const all = sel.ids.every((id) => readObject(doc, sel.slide, id)?.ui === true);
      st(env).dispatch(setUiElement, { slide: sel.slide, ids: sel.ids, ui: !all });
    },
  },
  {
    id: 'game.choices',
    label: 'Escolhas',
    tip: 'Os objetos selecionados viram um menu navegável (↑/↓ e Enter, toque direto), na ordem em que aparecem. Sem nada selecionado num slide sem escolhas: Criar escolha… (o formulário da Escolha).',
    enabled: slideReady,
    checked: (env) => !!viewSlide(st(env).doc, st(env).selection.slide)?.choices?.items.length,
    run: (env) => {
      const sel = selected(env);
      if (sel && st(env).dispatch(setChoices, { slide: sel.slide, items: sel.ids })) {
        openActionsPane(env, { mode: 'slide', focus: 'choices' });
        return;
      }
      // F6 (PLANO_F6 L07, Escolha — Pedido 2 da L07, W13 onda 2): sem objetos selecionados num slide SEM escolhas, o
      // comando oferece "Criar escolha…" — o formulário do componente Escolha (as opções nascem nele)
      const s = st(env);
      if (!sel && !viewSlide(s.doc, s.selection.slide)?.choices?.items.length && openNewComponent(env, CHOICE_TYPE))
        return;
      openActionsPane(env, { mode: 'slide', focus: 'choices' });
    },
  },
  {
    id: 'game.variables',
    label: 'Variáveis',
    tip: 'Placar, nome do jogador, itens: criar, renomear e excluir variáveis do jogo.',
    icon: BracesVariableRegular,
    enabled: (env) => st(env).doc !== null,
    checked: (env) => st(env).view.taskPane === 'variables',
    run: (env) => st(env).setView({ taskPane: st(env).view.taskPane === 'variables' ? null : 'variables' }),
  },
];
