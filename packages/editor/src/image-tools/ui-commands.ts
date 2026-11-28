/**
 * Comandos de interface das FERRAMENTAS DE IMAGEM (M1). **Ainda não recolhidos**: o registro só lê
 * `commands-ui/*.commands.ts`, e tornar `picture.removeBackground` real agora muda a lista de "planejados que
 * sobram" de um teste da F4 (`test/e14-integration.test.tsx`). O GANCHO pedido ao arquiteto do editor (CONTRACT,
 * seção M1) é UMA linha num arquivo novo — `commands-ui/image-tools.commands.ts`:
 *
 *     export { IMAGE_TOOLS_COMMANDS as COMMANDS } from '../image-tools/ui-commands.ts';
 *
 * + tirar `'picture.removeBackground:F7'` da lista daquele teste. Com isso o botão que JÁ está na faixa (Formato da
 * Imagem › Ajustar › Remover Plano de Fundo, `picture.removeBackground`) e o menu da imagem (`menu-items.ts`) passam a
 * abrir a janela (`tool-window.tsx`, também atrás de gancho). Testados pelo registro com
 * `createRegistry(IMAGE_TOOLS_COMMANDS)` (`test/image-tools-ui.test.tsx`) e no Edge com os ganchos na memória
 * (`e2e/F7-M1-hooks.ts`).
 */
import { CropRegular } from '@fluentui/react-icons/svg/crop';
import { ImageEditRegular } from '@fluentui/react-icons/svg/image-edit';
import type { Insets, Placement } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { UiCommand } from '../commands-ui/registry.ts';
import { cropImage } from '../doc/commands/canvas.ts';
import { objectDerivation, restoreOriginalImage } from '../doc/commands/image-tools.ts';
import { readObject } from '../doc/slide-view.ts';
import { ioView } from '../io/view.ts';
import { CROP_RATIOS, cropToRatio } from './crop-ratio.ts';
import { imageToolsView, openImageTool, selectedImage, toggleBrush, toolGate, type ImageToolMode } from './state.ts';

const target = (env: EditorEnv) => {
  const s = env.store.getState();
  return selectedImage(s.doc, s.selection);
};

const canOpen = (env: EditorEnv): boolean => toolGate(target(env), ioView(env.store.getState())) === 'ok';

const open = (env: EditorEnv, mode: ImageToolMode): void => {
  const t = target(env);
  if (t) openImageTool(env.store, { mode, slide: t.slide, object: t.object });
};

const windowOpen = (env: EditorEnv): boolean => imageToolsView(env.store.getState().view)?.mode === 'removeBackground';

/** Cortar para Proporção vale agora (UMA imagem selecionada, projeto gravável)? */
export function canCropToRatio(env: EditorEnv): boolean {
  const s = env.store.getState();
  return selectedImage(s.doc, s.selection) !== null && ioView(s).readOnly === null;
}

/**
 * Corta a imagem selecionada na proporção `ratio` (largura ÷ altura) — uma entrada de desfazer. Já na proporção:
 * avisa e não muda nada. Devolve se mudou.
 */
export function cropSelectionToRatio(env: EditorEnv, ratio: number): boolean {
  const s = env.store.getState();
  const t = selectedImage(s.doc, s.selection);
  const o = t && s.doc ? readObject(s.doc, t.slide, t.object) : null;
  if (!t || !o || o.kind !== 'image' || ioView(s).readOnly !== null) return false;
  const next = cropToRatio(o as unknown as Placement, o.image.crop as Insets | undefined, ratio);
  if (!next) {
    s.notify('info', 'A imagem já está nessa proporção.');
    return false;
  }
  return s.dispatch(cropImage, { slide: t.slide, id: t.object, crop: next.crop, box: next.box });
}

export const IMAGE_TOOLS_COMMANDS: readonly UiCommand[] = [
  {
    id: 'picture.removeBackground',
    label: 'Remover Plano de Fundo',
    tip: 'Tira o fundo da imagem, como o PowerPoint: a sugestão aparece sozinha; marque o que fica e o que sai. Vira uma imagem nova (PNG com transparência); Ctrl+Z desfaz.',
    icon: ImageEditRegular,
    enabled: canOpen,
    run: (env) => open(env, 'removeBackground'),
  },
  {
    id: 'picture.transparentColor',
    label: 'Cor Transparente…',
    tip: 'Clique numa cor da imagem: ela e as parecidas (com a tolerância que você escolher) ficam transparentes.',
    enabled: canOpen,
    run: (env) => open(env, 'transparentColor'),
  },
  {
    id: 'picture.restoreOriginal',
    label: 'Restaurar Imagem Original',
    tip: 'Volta à imagem de antes do Remover Plano de Fundo / Cor Transparente.',
    enabled: (env) => {
      const t = target(env);
      const s = env.store.getState();
      return !!t && !!s.doc && ioView(s).readOnly === null && objectDerivation(s.doc, t.slide, t.object) !== null;
    },
    run: (env) => {
      const t = target(env);
      if (t) env.store.getState().dispatch(restoreOriginalImage, { slide: t.slide, id: t.object });
    },
  },
  {
    id: 'picture.markKeep',
    label: 'Marcar Áreas para Manter',
    tip: 'No Remover Plano de Fundo: pinte por cima do que deve FICAR.',
    enabled: windowOpen,
    checked: (env) => imageToolsView(env.store.getState().view)?.brush === 'keep',
    run: (env) => toggleBrush(env.store, 'keep'),
  },
  {
    id: 'picture.markRemove',
    label: 'Marcar Áreas para Remover',
    tip: 'No Remover Plano de Fundo: pinte por cima do que deve SAIR.',
    enabled: windowOpen,
    checked: (env) => imageToolsView(env.store.getState().view)?.brush === 'remove',
    run: (env) => toggleBrush(env.store, 'remove'),
  },
  ...CROP_RATIOS.map((r): UiCommand => ({
    id: `picture.cropRatio.${r.id}`,
    label: `Cortar para Proporção ${r.label}`,
    tip: `O maior pedaço ${r.label} da imagem, no meio do que aparece hoje (mesma escala).`,
    icon: CropRegular,
    enabled: canCropToRatio,
    run: (env) => void cropSelectionToRatio(env, r.value),
  })),
];
