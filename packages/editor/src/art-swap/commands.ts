/**
 * Comandos de interface da troca de artes (A1): **Trocar por versões melhores…** abre a janela (`dialog.tsx`).
 *
 * - `picture.betterVersions` (o ID planejado — PLANO_F7 §3): habilitado com um projeto aberto; para a faixa (Formato
 *   da Imagem › Alterar Imagem ▾ e Jogo — itens pedidos ao arquiteto do editor) e a pesquisa de comandos;
 * - `picture.betterVersionsOfImage`: o MESMO, no menu de contexto de um objeto que mostra imagem (some nos outros —
 *   `hideWhenDisabled`, como o "Alterar Imagem…"): um ID à parte porque o menu esconde pelo "habilitado", e o da faixa
 *   tem de valer sem nada selecionado.
 *
 * LIGAR (gancho, depois que a F5 fechar — CONTRACT, seção A1): `src/commands-ui/art-swap.commands.ts` reexporta
 * `ART_SWAP_COMMANDS` como `COMMANDS` e `src/art-swap/art-swap.menu.ts` reexporta `ART_SWAP_MENU_ITEMS` como
 * `MENU_ITEMS` (os pontos de extensão do editor recolhem por nome de arquivo).
 */
import { ImageSparkleRegular } from '@fluentui/react-icons/svg/image-sparkle';
import type { MenuItemDef } from '../app/menus/contrib.ts';
import type { EditorEnv } from '../app/env.tsx';
import { hasDoc, st } from '../commands-ui/helpers.ts';
import type { UiCommand } from '../commands-ui/registry.ts';
import { readObject } from '../doc/slide-view.ts';
import { openArtSwap } from './state.ts';
import { imageRefsOfObject } from './usage.ts';

const TIP =
  'Troca as imagens do jogo pelas versões MAIORES (ou vetoriais) da mesma arte, de uma pasta de imagens ou de um arquivo do PowerPoint: mostra os pares antes de mudar; recorte, cores e transparência ficam. Ctrl+Z desfaz.';

/** Algum objeto selecionado mostra uma imagem (objeto imagem, forma ou texto com preenchimento de imagem, pôster). */
export function selectionShowsImage(env: EditorEnv): boolean {
  const s = st(env);
  const doc = s.doc;
  const slide = s.selection.slide;
  if (!doc || !slide) return false;
  return s.selection.objects.some((id) => {
    const o = readObject(doc, slide, id);
    return !!o && imageRefsOfObject(o as never).length > 0;
  });
}

export const ART_SWAP_COMMANDS: readonly UiCommand[] = [
  {
    id: 'picture.betterVersions',
    label: 'Trocar por versões melhores…',
    tip: TIP,
    icon: ImageSparkleRegular,
    enabled: hasDoc,
    run: (env) => openArtSwap(env.store),
  },
  {
    id: 'picture.betterVersionsOfImage',
    label: 'Trocar por versões melhores…',
    tip: TIP,
    icon: ImageSparkleRegular,
    enabled: (env) => hasDoc(env) && selectionShowsImage(env),
    run: (env) => openArtSwap(env.store),
  },
];

export const ART_SWAP_MENU_ITEMS: readonly MenuItemDef[] = [
  { menu: 'object', command: 'picture.betterVersionsOfImage', group: 'picture', order: 61, hideWhenDisabled: true },
];
