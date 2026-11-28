/**
 * EXCLUIR SLIDES pela interface (Delete nas miniaturas, Excluir Slide, Excluir e Redirecionar… —
 * docs/EDITOR.md §8.7), sobre o `deleteSlides` do núcleo (E01):
 *
 * - links de OUTROS slides para os excluídos passam a apontar para o slide que ficou no lugar (o
 *   mesmo do redirecionamento de saves) — ou para o slide ESCOLHIDO no `SlidePicker`
 *   (`retargetTo`) — na MESMA entrada da história; a barra diz quantos (Ctrl+Z desfaz tudo). A
 *   contagem vem do `deleteLinkPlan` do núcleo (o MESMO cálculo do comando), ANTES do despacho: a
 *   frase da interface conta só os links que foram ao destino principal; os do slide que ficou no
 *   lugar que foram ao ANTERIOR, os do próprio destino escolhido e os quebrados vêm logo depois, na
 *   mesma mensagem, nos avisos do comando (antes a frase contava todos e se contradizia);
 * - slides criados nesta sessão e nunca gravados não ganham redirecionamento de save (`unsaved`,
 *   calculado pelo documento gravado);
 * - ainda carregando: exclui mantendo os links e avisa que podem ter ficado quebrados (o
 *   Verificar mostra; não bloqueia a gravação). "Redirecionar para…" espera o fim da abertura.
 */
import type { ChapterId, SectionId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { promotionPreview } from '../doc/commands/link.ts';
import { deleteLinkPlan, deleteSlides } from '../doc/commands/slides.ts';
import { hudAmong } from '../doc/f6.ts';
import { isFullyLoaded, placeOf } from '../doc/model.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import { openDeleteBase } from '../link/delete-base.overlay.tsx';

/** Área do `view.ext` da janela "Excluir o HUD do capítulo?" (`hud-delete.overlay.tsx`). */
export const HUD_DELETE_VIEW = 'thumbHudDelete';

/** O que a pergunta do HUD vai excluir se o usuário confirmar. */
export interface HudDeleteView {
  /** Os slides (um deles é o slide do HUD de um capítulo). */
  readonly ids: readonly SlideId[];
  /** Excluir e Redirecionar…: o slide escolhido para os links e saves. */
  readonly retargetTo?: SlideId;
  /** Remover Seção e Slides: a seção (os `ids` são os slides dela). */
  readonly section?: { readonly chapter: ChapterId; readonly section: SectionId };
}

/** A pergunta aberta, ou `null`. */
export function hudDeleteView(view: Pick<ViewState, 'ext'>): HudDeleteView | null {
  return (view.ext[HUD_DELETE_VIEW] as HudDeleteView | null | undefined) ?? null;
}

/**
 * Abre a pergunta "Excluir o HUD do capítulo?" para excluir `ids` (um deles é o slide do HUD) — uma lista, ou o pedido
 * inteiro (com o destino do Excluir e Redirecionar… ou a seção do Remover Seção e Slides); `null` fecha.
 */
export function openHudDelete(store: EditorStore, ask: readonly SlideId[] | HudDeleteView | null): void {
  const view: HudDeleteView | null = ask === null ? null : 'ids' in ask ? ask : { ids: ask };
  store
    .getState()
    .setViewExt(
      HUD_DELETE_VIEW,
      view && view.ids.length ? ({ ...view, ids: [...view.ids] } satisfies HudDeleteView) : null,
    );
}

/** Opções do `deleteSlidesFromUi`. */
export interface DeleteFromUiOptions {
  /** O usuário já confirmou "Excluir o HUD" (a janela do HUD): exclui sem perguntar de novo. */
  hudConfirmed?: boolean;
}

const linksPhrase = (n: number): string =>
  `${n} ${n === 1 ? 'link que levava' : 'links que levavam'} ao slide excluído agora ${n === 1 ? 'leva' : 'levam'}`;

/**
 * Exclui `ids` (com os links redirecionados). `false` = nada foi excluído (ou a pergunta do HUD abriu: TODO caminho
 * da interface que exclui o slide do HUD de um capítulo pergunta antes — Delete, Excluir e Redirecionar…; F6_DESENHO
 * §D5.6 — a não ser com `hudConfirmed`).
 */
export function deleteSlidesFromUi(
  env: EditorEnv,
  ids: readonly SlideId[],
  retargetTo?: SlideId,
  opts: DeleteFromUiOptions = {},
): boolean {
  const s = env.store.getState();
  const doc = s.doc;
  if (!doc || !ids.length) return false;
  if (!opts.hudConfirmed && hudAmong(doc.project, ids)) {
    openHudDelete(env.store, { ids, ...(retargetTo !== undefined ? { retargetTo } : {}) });
    return false;
  }
  const saved = s.savedDoc;
  const unsaved = saved ? ids.filter((id) => placeOf(saved.project, id) === null) : [];
  if (!isFullyLoaded(doc)) {
    if (retargetTo !== undefined) {
      s.notify('warning', 'Espere o projeto terminar de carregar para redirecionar os links.');
      return false;
    }
    const ok = s.dispatch(deleteSlides, { ids, unsaved });
    if (ok) {
      s.notify(
        'warning',
        'O projeto ainda está carregando: links de outras seções para o slide excluído podem ter ficado quebrados (Verificar Jogo mostra; Ctrl+Z desfaz).',
      );
    }
    return ok;
  }
  // os números do PRÓPRIO comando (`null` = o comando vai recusar e a barra diz o motivo)
  const plan = deleteLinkPlan(doc, { ids, ...(retargetTo !== undefined ? { retargetTo } : {}) });
  const links = plan?.total ?? 0;
  const ok = s.dispatch(deleteSlides, {
    ids,
    unsaved,
    // W17 (codigo-01): "visitou o slide…" do excluído também é corrigido (vai ao slide que ficou no lugar)
    ...(links || plan?.cites || retargetTo !== undefined ? { references: 'retarget' as const } : {}),
    ...(retargetTo !== undefined ? { retargetTo } : {}),
  });
  if (!ok || !plan) return ok;
  // só os que foram ao destino principal (o escolhido, ou o slide que ficou no lugar)
  const main = plan.total - plan.toPrevious - plan.toSelf - plan.broken;
  if (main <= 0) return true;
  const after = env.store.getState().doc;
  const to =
    retargetTo ?? (ids.length === 1 && after ? after.project.redirects?.slides?.[ids[0] as SlideId] : undefined);
  const where = to && after ? placeOf(after.project, to) : null;
  const dest = where ? `ao slide ${where.number}` : 'ao slide que ficou no lugar';
  s.notify('info', `${linksPhrase(main)} ${dest} (Ctrl+Z desfaz).`);
  return true;
}

/**
 * O Delete/Excluir Slide das miniaturas (W9, pedido 1 da V02): se excluir uma BASE de falas faria voltar, oculto no
 * herdeiro, um objeto que o MUNDO alcança (`promotionPreview` → `worldRevived`), abre a janela "Excluir base de
 * falas…" (escolher outra herdeira ou cancelar) em vez de excluir direto. Sem esse caso, exclui como sempre.
 */
export function deleteSlidesOrAsk(env: EditorEnv, ids: readonly SlideId[]): boolean {
  const doc = env.store.getState().doc;
  if (doc && ids.length && isFullyLoaded(doc) && promotionPreview(doc, ids).some((p) => p.worldRevived.length > 0)) {
    openDeleteBase(env.store, ids);
    return false;
  }
  // F6: o slide do HUD do capítulo pergunta "Isto apaga o HUD do capítulo" antes (no `deleteSlidesFromUi`)
  return deleteSlidesFromUi(env, ids);
}
