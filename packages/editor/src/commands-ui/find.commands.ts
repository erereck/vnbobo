/**
 * LOCALIZAR e SUBSTITUIR (dono: E04 — Página Inicial › Edição; docs/EDITOR.md §3.3, §3.6):
 * Localizar (Ctrl+L no perfil português, Ctrl+F), Localizar Próxima/Anterior (F3/Shift+F3),
 * Substituir (Ctrl+U no perfil português, Ctrl+H) e Substituir Fontes. Todos `global`: valem com o
 * foco na caixa do painel Localizar (e o navegador nunca recebe Ctrl+F/Ctrl+H/F3). O painel é o
 * `find` (`panes/find/pane.tsx`); a busca usa o índice de texto (`thumbnails/text-index.ts`).
 */
import { ArrowSwapRegular as ReplaceIcon } from '@fluentui/react-icons/svg/arrow-swap';
import { TextFontRegular as FontIcon } from '@fluentui/react-icons/svg/text-font';
import type { EditorEnv } from '../app/env.tsx';
import { isFullyLoaded } from '../doc/model.ts';
import { findNext } from '../thumbnails/find.ts';
import { findState, openThumbDialog, setFindState } from '../thumbnails/view.ts';
import { hasDoc, st } from './helpers.ts';
import { SearchIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** Abre o painel Localizar (com a parte "Substituir por" se `replace`) e põe o foco na caixa. */
export function openFind(env: EditorEnv, replace: boolean): void {
  const s = st(env);
  const state = findState(s.view);
  // texto selecionado na página (anotações, painel) vira a busca, como no PowerPoint
  const picked = typeof getSelection === 'function' ? (getSelection()?.toString() ?? '').trim() : '';
  setFindState(env.store, {
    showReplace: replace || state.showReplace,
    focusTick: state.focusTick + 1,
    ...(picked && picked.length <= 200 && !picked.includes('\n') ? { query: picked, current: null } : {}),
  });
  if (s.view.taskPane !== 'find') s.setView({ taskPane: 'find' });
}

function step(env: EditorEnv, dir: 1 | -1): void {
  if (!findState(st(env).view).query) {
    openFind(env, false);
    return;
  }
  findNext(env, dir);
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'find.find',
    label: 'Localizar',
    tip: 'Procura texto, nome de objeto, anotações, nome ou número de slide ("ep2 705"; "ep2 #705" = posição no .pptm). F3 = próxima.',
    icon: SearchIcon,
    keys: ['Ctrl+F'],
    keysByProfile: { pt: ['Ctrl+L', 'Ctrl+F'] },
    global: true,
    enabled: hasDoc,
    run: (env) => openFind(env, false),
  },
  {
    id: 'find.next',
    label: 'Localizar Próxima',
    tip: 'Vai para a próxima ocorrência da última busca (F3).',
    keys: ['F3'],
    global: true,
    enabled: hasDoc,
    run: (env) => step(env, 1),
  },
  {
    id: 'find.prev',
    label: 'Localizar Anterior',
    tip: 'Volta para a ocorrência anterior da última busca (Shift+F3).',
    keys: ['Shift+F3'],
    global: true,
    enabled: hasDoc,
    run: (env) => step(env, -1),
  },
  {
    id: 'find.replace',
    label: 'Substituir…',
    tip: 'Troca um texto por outro: uma ocorrência por vez ou em todos os slides de uma vez (um Ctrl+Z desfaz tudo).',
    icon: ReplaceIcon,
    keys: ['Ctrl+H'],
    keysByProfile: { pt: ['Ctrl+U', 'Ctrl+H'] },
    global: true,
    enabled: hasDoc,
    run: (env) => openFind(env, true),
  },
  {
    id: 'find.replaceFonts',
    label: 'Substituir Fontes…',
    tip: 'Troca uma fonte por outra em todos os textos do projeto.',
    icon: FontIcon,
    enabled: (env) => {
      const doc = st(env).doc;
      return !!doc && isFullyLoaded(doc);
    },
    run: (env) => openThumbDialog(env.store, { kind: 'replaceFonts' }),
  },
];
