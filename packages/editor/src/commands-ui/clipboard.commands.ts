/**
 * ÁREA DE TRANSFERÊNCIA (dono: E06 — docs/EDITOR.md §3.2, §3.6, §4.3): Colar, Recortar, Copiar,
 * Colar Especial, Pincel de Formatação, Copiar/Colar Formatação. Os MESMOS IDs e teclas dos
 * planejados (`builtin.ts`).
 *
 * Ctrl+C / Ctrl+X / Ctrl+V: o ATALHO não roda o comando (`keyWhen` falso) — a tecla fica com o
 * navegador, que dispara o evento NATIVO `copy`/`cut`/`paste`, e o ouvinte do documento
 * (`clipboard/clipboard.overlay.tsx`) põe/lê o pacote no `clipboardData` (sem pedir permissão de
 * leitura; num campo de texto o texto é copiado/colado normalmente). Os BOTÕES e os menus rodam o
 * comando (`run`): API assíncrona do navegador + a memória da janela.
 */
import type { EditorEnv } from '../app/env.tsx';
import {
  copyFormat,
  copySelection,
  copyTarget,
  cutSelection,
  pasteFormat,
  pasteFromButton,
  toggleFormatPainter,
  writeSystemClipboard,
} from '../clipboard/actions.ts';
import { clipboardExt, copiedFormat, openPasteSpecial, setPainter } from '../clipboard/state.ts';
import { HUD_SLIDE_LOCKED } from '../doc/f6.ts';
import { hudSlideSelected, st } from './helpers.ts';
import { CopyIcon, CutIcon, PasteIcon, StylesIcon } from './icons.ts';
import type { UiCommand } from './registry.ts';

/** A tecla fica com o navegador (evento nativo `copy`/`cut`/`paste` — ver o topo do arquivo). */
const nativeKey = (): boolean => false;

const canCopy = (env: EditorEnv): boolean => copyTarget(env) !== null;
const hudCut = (env: EditorEnv): boolean => copyTarget(env) === 'slides' && hudSlideSelected(env);
const hasDoc = (env: EditorEnv): boolean => st(env).doc !== null && st(env).selection.slide !== null;

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'clipboard.copy',
    label: 'Copiar',
    tip: 'Copia os objetos selecionados (ou os slides, com o foco nas miniaturas) — com as imagens: dá para colar em outro projeto (Ctrl+C).',
    icon: CopyIcon,
    keys: ['Ctrl+C'],
    keyWhen: nativeKey,
    enabled: canCopy,
    run: async (env) => {
      const pkg = copySelection(env);
      if (pkg) await writeSystemClipboard(pkg);
    },
  },
  {
    id: 'clipboard.cut',
    label: 'Recortar',
    tip: 'Recorta a seleção: colar MOVE (no mesmo projeto, o slide volta com o mesmo ID; o objeto mantém a identidade) (Ctrl+X).',
    icon: CutIcon,
    keys: ['Ctrl+X'],
    keyWhen: nativeKey,
    // F6: recortar o slide do HUD do capítulo fica desabilitado (a dica diz por quê)
    enabled: (env) => canCopy(env) && !hudCut(env),
    describe: (env) => (hudCut(env) ? HUD_SLIDE_LOCKED : 'Recortar'),
    run: async (env) => {
      const pkg = cutSelection(env);
      if (pkg) await writeSystemClipboard(pkg);
    },
  },
  {
    id: 'clipboard.paste',
    label: 'Colar',
    tip: 'Cola objetos ou slides copiados (também de outro projeto), uma imagem ou um texto de outro programa (Ctrl+V).',
    icon: PasteIcon,
    keys: ['Ctrl+V'],
    keyWhen: nativeKey,
    enabled: hasDoc,
    run: async (env) => void (await pasteFromButton(env)),
  },
  {
    id: 'clipboard.pasteSpecial',
    label: 'Colar Especial…',
    tip: 'Escolhe como colar: com a formatação de origem ou só o texto (Ctrl+Alt+V).',
    keys: ['Ctrl+Alt+V'],
    enabled: hasDoc,
    run: (env) => openPasteSpecial(env, true),
  },
  {
    id: 'clipboard.formatPainter',
    label: 'Pincel de Formatação',
    tip: 'Copia a formatação do objeto selecionado para o próximo em que você clicar. Dois cliques = continua ligado até Esc. Com os semelhantes selecionados, Ctrl+Shift+V aplica em todos.',
    icon: StylesIcon,
    enabled: (env) => st(env).selection.objects.length > 0 || clipboardExt(st(env).view).painter !== null,
    checked: (env) => clipboardExt(st(env).view).painter !== null,
    run: (env) => toggleFormatPainter(env),
  },
  {
    id: 'clipboard.copyFormat',
    label: 'Copiar Formatação',
    tip: 'Copia preenchimento, contorno, efeitos e estilo do texto do objeto selecionado (Ctrl+Shift+C).',
    keys: ['Ctrl+Shift+C'],
    enabled: (env) => st(env).selection.objects.length > 0 && !st(env).view.editingText,
    run: (env) => void copyFormat(env),
  },
  {
    id: 'clipboard.pasteFormat',
    label: 'Colar Formatação',
    tip: 'Aplica a formatação copiada nos objetos selecionados — ou em TODOS os semelhantes, se estiverem selecionados (Ctrl+Shift+V).',
    keys: ['Ctrl+Shift+V'],
    enabled: (env) =>
      copiedFormat(env.store) !== null && st(env).selection.objects.length > 0 && !st(env).view.editingText,
    run: (env) => void pasteFormat(env),
  },
  {
    id: 'clipboard.cancelPainter',
    label: 'Cancelar o Pincel de Formatação',
    keys: ['Escape'],
    // escopo "slides" (atrás do Esc do palco, que limpa a seleção — e o Pincel desliga junto): com o
    // Pincel ligado e nada selecionado, o Esc é dele
    scope: 'slides',
    keyWhen: (env) => clipboardExt(st(env).view).painter !== null,
    enabled: (env) => clipboardExt(st(env).view).painter !== null,
    run: (env) => setPainter(env, null),
  },
];
