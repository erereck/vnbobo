/**
 * Estado de VISÃO da janela **Trocar por versões melhores…** (A1) e a regra de QUANDO a troca pode ser aplicada —
 * no molde da compactação (V07, `compact/state.ts`):
 *
 * - num projeto importado "em migração" a troca NÃO é gravada sem uma escolha (PLANO_F7 pergunta 10, padrão
 *   revisto): asset novo é mudança ESTRUTURAL (EDITOR §8.4) e o importador de hoje apagaria a troca ao reimportar
 *   (ele refaz `project.assets` pelo registro DEPOIS de aplicar os patches) — a janela oferece **Concluir migração e
 *   trocar** ou **Trocar numa cópia do projeto**;
 * - não em projeto aberto só para leitura (nada seria gravado);
 * - com o projeto INTEIRO carregado (a troca vale para todas as referências).
 * A ANÁLISE (só leitura) vale em qualquer caso — a pessoa vê a proposta antes de decidir.
 */
import { isFullyLoaded, type EditorDoc } from '../doc/model.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { IoView } from '../io/view.ts';

export const ART_SWAP_VIEW = 'artSwapDialog';
export const ART_SWAP_MODAL = 'art-swap.dialog';

/** A janela aberta (o estado de visão só diz que está aberta; o resto é estado do componente). */
export interface ArtSwapView {
  readonly open: true;
}

export function artSwapView(view: Pick<ViewState, 'ext'>): ArtSwapView | null {
  return (view.ext[ART_SWAP_VIEW] as ArtSwapView | null | undefined) ?? null;
}

export function openArtSwap(store: EditorStore): void {
  store.getState().setViewExt(ART_SWAP_VIEW, { open: true } satisfies ArtSwapView);
}

export function closeArtSwap(store: EditorStore): void {
  store.getState().setViewExt(ART_SWAP_VIEW, null);
}

/** Por que a troca não pode ser APLICADA agora (`ok` = pode). */
export type ArtSwapGate = 'ok' | 'noDoc' | 'migrating' | 'readOnly' | 'loading';

export function artSwapGate(
  doc: EditorDoc | null | undefined,
  io: Pick<IoView, 'migrating' | 'readOnly'>,
): ArtSwapGate {
  if (!doc) return 'noDoc';
  if (io.readOnly !== null) return 'readOnly';
  if (!isFullyLoaded(doc)) return 'loading';
  if (io.migrating) return 'migrating';
  return 'ok';
}

/** Explicação (pt-BR, sem jargão) de um projeto "em migração" — a janela e a dica do comando dizem o mesmo. */
export const MIGRATING_TEXT =
  'Este projeto foi importado do PowerPoint e ainda está "em migração": uma nova importação refaria a lista de imagens e desfaria a troca. Para guardar a troca, conclua a migração antes (o projeto passa a ser só do editor) — ou faça a troca numa cópia do projeto.';

/** Texto de cada recusa (o `migrating` tem escolha — ver `MIGRATING_TEXT`). */
export const GATE_TEXT: Readonly<Record<Exclude<ArtSwapGate, 'ok' | 'migrating'>, string>> = {
  noDoc: 'Abra um projeto para trocar as imagens.',
  readOnly: 'Este projeto está aberto só para leitura: use Arquivo › Salvar como… para fazer uma cópia sua.',
  loading: 'Espere o projeto terminar de carregar para trocar as imagens.',
};
