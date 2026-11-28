/**
 * Comandos de interface dos COMPONENTES (dono: L07 — PLANO_F6 L07; os IDs planejados pela L01, PLANO_F6 §3 — o real
 * substitui o planejado de mesmo ID):
 *
 * - **Editar Componente…** (`component.edit`, guia contextual Componente e botão direito): reabre o formulário com os
 *   valores RELIDOS das partes. O duplo clique continua editando o TEXTO da forma (o gesto do PowerPoint).
 * - **Converter em Formas** (`component.convert`): tira a marca; ficam os objetos comuns.
 * - Um comando por componente (`component.new.<tipo>` — "Teclado de senha…", "Escolha…"…): o que a galeria
 *   Componentes ▾ roda e o que a Pesquisar comandos acha pelas palavras do usuário (PLANO_F6 §1.2: "senha", "escolha",
 *   "salvar o jogo", "game over"…). Gerados do registro (`components/registry.ts`): os da L08 entram sozinhos.
 * - **Cor do Texto…** (`component.textColor`, botão direito de um Rótulo de Variável/Campo de Texto — a pendência do
 *   E14 "cor no menu").
 */
import { PuzzlePieceRegular } from '@fluentui/react-icons/svg/puzzle-piece';
import { TextColorRegular } from '@fluentui/react-icons/svg/text-color';
import type { SceneObject } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { componentDef, componentDefs } from '../components/registry.ts';
import { openComponentDialog, openNewComponent, openTextColorDialog } from '../components/form/view.ts';
import { convertComponent } from '../doc/commands/components.ts';
import { componentRootOf } from '../doc/f6.ts';
import { readObject, viewSlide, type ReadonlyObject } from '../doc/slide-view.ts';
import { st } from './helpers.ts';
import { slideReady } from './insert.commands.ts';
import type { UiCommand } from './registry.ts';

/** Slide do projeto (não o Slide Mestre) pronto para receber um componente. */
function slideHere(env: EditorEnv): boolean {
  const s = st(env);
  return slideReady(env) && !String(s.selection.slide).startsWith('layout:');
}

/** A raiz do componente da seleção (o 1º objeto selecionado, ou a parte dele), ou `null`. */
export function selectedComponentRoot(env: EditorEnv): ReadonlyObject | null {
  const s = st(env);
  const slide = viewSlide(s.doc, s.selection.slide);
  const id = s.selection.objects[0];
  if (!slide || !id || s.view.preview) return null;
  const root = componentRootOf(slide.objects as SceneObject[], id);
  return root ? (root as ReadonlyObject) : null;
}

/** Os objetos selecionados que são Rótulo de Variável / Campo de Texto (todos), ou `null`. */
function selectedTextControls(env: EditorEnv): string[] | null {
  const s = st(env);
  if (!s.doc || !s.selection.slide || !s.selection.objects.length || s.view.preview) return null;
  const ok = s.selection.objects.every((id) => {
    const o = readObject(s.doc!, s.selection.slide!, id);
    return o?.kind === 'control' && (o.control.type === 'label' || o.control.type === 'textInput');
  });
  return ok ? [...s.selection.objects] : null;
}

const NEW_PREFIX = 'component.new.';

/** O comando que abre o formulário de um componente NOVO. */
export function newComponentCommandId(type: string): string {
  return `${NEW_PREFIX}${type}`;
}

/**
 * Lista PREGUIÇOSA: os comandos por componente vêm do registro (`componentDefs()`), que importa os
 * `component.tsx` — e eles importam módulos da interface que recolhem a faixa (`*.ribbon.tsx` → `builtin.ts` → este
 * arquivo). Montar a lista na hora do import entraria no ciclo com o registro ainda pela metade; o `createRegistry`
 * só lê `COMMANDS` depois de tudo carregado, e aí a lista é montada (uma vez).
 */
function lazyList<T>(build: () => T[]): readonly T[] {
  let list: T[] | null = null;
  const real = (): T[] => (list ??= build());
  return new Proxy([] as T[], {
    get: (_t, k) => Reflect.get(real(), k),
    has: (_t, k) => Reflect.has(real(), k),
    ownKeys: () => Reflect.ownKeys(real()),
    getOwnPropertyDescriptor: (_t, k) => Reflect.getOwnPropertyDescriptor(real(), k),
  });
}

const STATIC_COMMANDS: readonly UiCommand[] = [
  {
    id: 'component.edit',
    label: 'Editar Componente…',
    tip: 'Reabre o formulário do componente selecionado (o duplo clique continua editando o texto).',
    icon: PuzzlePieceRegular,
    keywords: ['componente', 'formulario', 'editar componente'],
    enabled: (env) => {
      const root = selectedComponentRoot(env);
      return !!root && !!componentDef(root.component?.type);
    },
    describe: (env) => {
      const root = selectedComponentRoot(env);
      if (root && !componentDef(root.component?.type))
        return 'Este componente é de uma versão mais nova do VNbobo: dá para Converter em Formas.';
      return 'Editar Componente…';
    },
    run: (env) => {
      const root = selectedComponentRoot(env);
      const slide = st(env).selection.slide;
      if (!root || !slide || !componentDef(root.component?.type)) return;
      openComponentDialog(env.store, { type: root.component!.type, slide, root: root.id, selected: [] });
    },
  },
  {
    id: 'component.convert',
    label: 'Converter em Formas',
    tip: 'Tira a marca de componente: ficam as formas e as ações comuns (não dá mais para reabrir o formulário).',
    keywords: ['componente', 'desagrupar componente', 'converter'],
    enabled: (env) => !!selectedComponentRoot(env),
    run: (env) => {
      const root = selectedComponentRoot(env);
      const slide = st(env).selection.slide;
      if (root && slide) st(env).dispatch(convertComponent, { slide, root: root.id });
    },
  },
  {
    id: 'component.textColor',
    label: 'Cor do Texto…',
    tip: 'A cor do texto do Rótulo de Variável ou do Campo de Texto (como a Cor da Fonte da Página Inicial).',
    icon: TextColorRegular,
    keywords: ['cor', 'cor do texto', 'cor da fonte', 'rotulo'],
    enabled: (env) => !!selectedTextControls(env),
    run: (env) => {
      const ids = selectedTextControls(env);
      const slide = st(env).selection.slide;
      if (ids && slide) openTextColorDialog(env.store, { slide, ids });
    },
  },
];

/** Um comando por componente do registro (os da L08 entram sozinhos). */
export function componentCommands(): UiCommand[] {
  return componentDefs().map((d): UiCommand => ({
    id: newComponentCommandId(d.type),
    label: `${d.label}…`,
    tip: `Componentes: ${d.description}`,
    ...(d.icon ? { icon: d.icon } : {}),
    keywords: ['componente', 'componentes', ...d.keywords],
    enabled: slideHere,
    run: (env) => void openNewComponent(env, d.type),
  }));
}

export const COMMANDS: readonly UiCommand[] = lazyList(() => [...STATIC_COMMANDS, ...componentCommands()]);
