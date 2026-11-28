/**
 * Comandos de TEXTO da faixa (Página Inicial › Fonte e Parágrafo), dos atalhos e dos menus (dono:
 * E09 — docs/EDITOR.md §7). Os MESMOS IDs e teclas dos planejados (`builtin.ts`), nos dois perfis de
 * teclado (§3.6: no português Ctrl+N negrito, Ctrl+S sublinhado). Com texto em edição no lugar agem
 * na SELEÇÃO DE TEXTO; sem, na forma inteira (`src/text/format.ts`).
 *
 * Dentro do editor de texto (um campo digitável) o atalho não passa pelo `handleShortcut` do app:
 * o próprio editor consulta ESTES comandos pelo perfil (`textShortcut`), então o Ctrl+N vale lá
 * também sem escopo `textEdit` — e nas Anotações (outro campo) não formata a forma por engano.
 */
import { readObject } from '../doc/slide-view.ts';
import { setTextAutofit } from '../doc/commands/text.ts';
import type { EditorEnv } from '../app/env.tsx';
import type { TextBody } from '@vnbobo/format';
import { activeTextSession, beginTextEdit } from '../text/active.ts';
import {
  applyParagraphChange,
  applyRunChange,
  canFormatParagraph,
  canFormatText,
  textFormatState,
  toggleRunFlag,
} from '../text/format.ts';
import { createTextMeasurer } from '../text/measure.ts';
import { canvasFocus, st } from './helpers.ts';
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BoldIcon,
  ClearFormattingIcon,
  FontGrowIcon,
  FontShrinkIcon,
  ItalicIcon,
  JustifyIcon,
  ListIndentIcon,
  ListOutdentIcon,
  StrikeIcon,
  UnderlineIcon,
} from './icons.ts';
import { keysOf, type UiCommand } from './registry.ts';

/** O único objeto selecionado, se for forma (o que F2/duplo clique editam). */
function editableSelection(env: EditorEnv): string | null {
  const s = st(env);
  const slide = s.selection.slide;
  const ids = s.selection.objects;
  if (!s.doc || !slide || ids.length !== 1) return null;
  const o = readObject(s.doc, slide, ids[0] as string);
  return o?.kind === 'shape' ? o.id : null;
}

function align(
  id: string,
  label: string,
  value: NonNullable<TextBody['paragraphs'][number]['align']>,
  extra: Partial<UiCommand>,
): UiCommand {
  return {
    id,
    label,
    enabled: canFormatParagraph,
    checked: (env) => textFormatState(env)?.align === value,
    run: (env) => applyParagraphChange(env, { set: { align: value } }, label),
    ...extra,
  };
}

/** Autoajuste (Formatar › Caixa de Texto, também no menu do objeto): mede e grava num comando. */
function autofit(id: string, label: string, mode: TextBody['autofit'], tip: string): UiCommand {
  const target = (env: EditorEnv) => {
    const s = st(env);
    const slide = s.selection.slide;
    const one = editableSelection(env);
    const o = s.doc && slide && one ? readObject(s.doc, slide, one) : null;
    return o?.kind === 'shape' && o.text && slide ? { slide, o } : null;
  };
  return {
    id,
    label,
    tip,
    enabled: (env) => target(env) !== null,
    checked: (env) => target(env)?.o.text?.autofit === mode,
    run: (env) => {
      activeTextSession(env.store)?.close();
      const t = target(env);
      if (!t || t.o.kind !== 'shape' || !t.o.text) return;
      const s = st(env);
      const body = { ...(t.o.text as TextBody), autofit: mode };
      let fit = null;
      if (mode !== 'none' && env.assets && s.doc && typeof document !== 'undefined') {
        const m = createTextMeasurer({ project: s.doc.project, assets: env.assets });
        try {
          fit = m.fit(t.o as never, body);
        } finally {
          m.dispose();
        }
      }
      s.dispatch(setTextAutofit, {
        slide: t.slide,
        id: t.o.id,
        autofit: mode,
        ...(fit?.fontScale !== undefined ? { fontScale: fit.fontScale } : {}),
        ...(fit?.lineSpaceReduction !== undefined ? { lineSpaceReduction: fit.lineSpaceReduction } : {}),
        ...(fit?.h !== undefined ? { h: fit.h } : {}),
      });
    },
  };
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'text.bold',
    label: 'Negrito',
    tip: 'Aplica negrito ao texto selecionado (ou a todo o texto da forma).',
    icon: BoldIcon,
    keys: ['Ctrl+B'],
    keysByProfile: { pt: ['Ctrl+N'] },
    enabled: canFormatText,
    checked: (env) => textFormatState(env)?.bold === true,
    run: (env) => toggleRunFlag(env, 'bold', 'Negrito'),
  },
  {
    id: 'text.italic',
    label: 'Itálico',
    tip: 'Inclina o texto selecionado.',
    icon: ItalicIcon,
    keys: ['Ctrl+I'],
    enabled: canFormatText,
    checked: (env) => textFormatState(env)?.italic === true,
    run: (env) => toggleRunFlag(env, 'italic', 'Itálico'),
  },
  {
    id: 'text.underline',
    label: 'Sublinhado',
    tip: 'Sublinha o texto selecionado.',
    icon: UnderlineIcon,
    keys: ['Ctrl+U'],
    keysByProfile: { pt: ['Ctrl+S'] },
    enabled: canFormatText,
    checked: (env) => textFormatState(env)?.underline === true,
    run: (env) => toggleRunFlag(env, 'underline', 'Sublinhado'),
  },
  {
    id: 'text.strike',
    label: 'Tachado',
    tip: 'Risca o texto selecionado.',
    icon: StrikeIcon,
    enabled: canFormatText,
    checked: (env) => textFormatState(env)?.strike === true,
    run: (env) => toggleRunFlag(env, 'strike', 'Tachado'),
  },
  {
    id: 'text.grow',
    label: 'Aumentar Tamanho da Fonte',
    icon: FontGrowIcon,
    // `<`, `>`, `[` e `]` pela POSIÇÃO da tecla (`KeyboardEvent.code` — ABNT2, `shortcuts.ts`)
    keys: ['Ctrl+Shift+>', 'Ctrl+]'],
    enabled: canFormatText,
    run: (env) => applyRunChange(env, { kind: 'grow' }, 'Aumentar Tamanho da Fonte'),
  },
  {
    id: 'text.shrink',
    label: 'Diminuir Tamanho da Fonte',
    icon: FontShrinkIcon,
    keys: ['Ctrl+Shift+<', 'Ctrl+['],
    enabled: canFormatText,
    run: (env) => applyRunChange(env, { kind: 'shrink' }, 'Diminuir Tamanho da Fonte'),
  },
  {
    id: 'text.clearFormatting',
    label: 'Limpar Toda a Formatação',
    tip: 'Volta o texto selecionado ao simples: fonte, tamanho e cor ficam; estilos e efeitos saem.',
    icon: ClearFormattingIcon,
    keys: ['Ctrl+Space'],
    enabled: canFormatText,
    run: (env) => applyRunChange(env, { kind: 'clear' }, 'Limpar Toda a Formatação'),
  },
  align('text.alignLeft', 'Alinhar à Esquerda', 'l', {
    icon: AlignLeftIcon,
    keys: ['Ctrl+L'],
    // perfil português: o Ctrl+L é o Localizar; Ctrl+Q como no Office em português (tabela do E03 —
    // PADRÃO até o print/teste do PowerPoint do Erick, PLANO_F4 pergunta 6)
    keysByProfile: { pt: ['Ctrl+Q'] },
  }),
  align('text.alignCenter', 'Centralizar', 'ctr', { icon: AlignCenterIcon, keys: ['Ctrl+E'] }),
  align('text.alignRight', 'Alinhar à Direita', 'r', { icon: AlignRightIcon, keys: ['Ctrl+R'] }),
  align('text.justify', 'Justificar', 'just', { icon: JustifyIcon, keys: ['Ctrl+J'] }),
  // W18 (avancado-07): o nível da lista (Tab/Shift+Tab no começo de um item com marcador fazem o mesmo)
  {
    id: 'text.listIndent',
    label: 'Aumentar Nível da Lista',
    tip: 'Afasta o item da margem (um nível abaixo na lista). Tab no começo de um item com marcador faz o mesmo.',
    keywords: ['recuo', 'aumentar recuo', 'nível', 'lista', 'tab', 'marcadores'],
    icon: ListIndentIcon,
    keys: ['Alt+Shift+ArrowRight'],
    enabled: canFormatParagraph,
    run: (env) => applyParagraphChange(env, { listIndent: 1 }, 'Aumentar Nível da Lista'),
  },
  {
    id: 'text.listOutdent',
    label: 'Diminuir Nível da Lista',
    tip: 'Aproxima o item da margem (um nível acima na lista). Shift+Tab num item com marcador faz o mesmo.',
    keywords: ['recuo', 'diminuir recuo', 'nível', 'lista', 'marcadores'],
    icon: ListOutdentIcon,
    keys: ['Alt+Shift+ArrowLeft'],
    enabled: canFormatParagraph,
    run: (env) => applyParagraphChange(env, { listIndent: -1 }, 'Diminuir Nível da Lista'),
  },
  {
    id: 'text.edit',
    label: 'Editar Texto',
    tip: 'Edita o texto da forma selecionada no lugar (F2; também com duplo clique ou começando a digitar).',
    keys: ['F2'],
    scope: 'canvas',
    keyWhen: canvasFocus,
    enabled: (env) => editableSelection(env) !== null && st(env).view.editingText === null,
    run: (env) => {
      const id = editableSelection(env);
      if (id) beginTextEdit(env.store, id, { mode: 'all' });
    },
  },
  autofit(
    'text.autofitShrink',
    'Reduzir o Texto quando Houver Excesso',
    'normal',
    'A fonte diminui sozinha para o texto caber na caixa (bom para falas longas).',
  ),
  autofit(
    'text.autofitShape',
    'Redimensionar Forma para Ajustar o Texto',
    'shape',
    'A caixa cresce ou encolhe com o texto.',
  ),
  autofit('text.autofitNone', 'Não Ajustar Automaticamente', 'none', 'O texto fica do tamanho escolhido.'),
];

/**
 * Atalho DENTRO do editor de texto (o campo digitável): os comandos acima pelo perfil de teclado
 * em uso. `true` = tratado (o editor segura a tecla).
 */
export function textShortcut(env: EditorEnv, key: string): boolean {
  const profile = st(env).view.keyboardProfile;
  const cmd = COMMANDS.find((c) => c.id !== 'text.edit' && keysOf(c, profile).includes(key));
  if (!cmd || (cmd.enabled && !cmd.enabled(env))) return false;
  st(env).flushPending();
  void cmd.run(env);
  return true;
}
