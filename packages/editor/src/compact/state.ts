/**
 * Estado de VISÃO da janela **Compactar falas…** (V07 — docs/PLANO_F5.md) e a regra de QUANDO a compactação vale:
 *
 * - só em projeto `owned` — um projeto importado "em migração" seria REGRAVADO pela próxima importação (EDITOR
 *   §8.4) e a compactação se perderia: a janela explica e oferece **Concluir migração**;
 * - não em projeto aberto só para leitura (nada seria gravado);
 * - com o projeto INTEIRO carregado (os alvos do mundo vêm de todos os slides: a detecção exige).
 *
 * Diferente dos layouts (V05), a compactação NÃO espera o projeto já usar a F5: ela é o passo explícito que faz um
 * importado passar a usar (a P01 está no portão global — PLANO_F5 §0 —, então gravar campos da F5 vale).
 */
import type { ChapterId, SectionId } from '@vnbobo/format';
import { isFullyLoaded, type EditorDoc } from '../doc/model.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { IoView } from '../io/view.ts';

export const COMPACT_VIEW = 'compactDialog';
export const COMPACT_MODAL = 'compact.dialog';

export interface CompactView {
  /** A seção de onde a janela abriu (a do slide ativo ou a do menu da seção). */
  readonly chapter: ChapterId;
  readonly section: SectionId;
  /** O alcance pedido: só a seção ou o capítulo inteiro. */
  readonly scope: 'section' | 'chapter';
}

export function compactView(view: Pick<ViewState, 'ext'>): CompactView | null {
  return (view.ext[COMPACT_VIEW] as CompactView | null | undefined) ?? null;
}

export function openCompact(store: EditorStore, v: CompactView | null): void {
  store.getState().setViewExt(COMPACT_VIEW, v);
}

/** Abre a janela na seção atual (a do menu da seção ou a do slide ativo), só ela no alcance. */
export function openCompactAt(store: EditorStore, ref: { chapter: ChapterId; section: SectionId } | null): void {
  if (ref) openCompact(store, { chapter: ref.chapter, section: ref.section, scope: 'section' });
}

/** Por que a compactação não vale AGORA (`ok` = vale). */
export type CompactGate = 'ok' | 'noDoc' | 'migrating' | 'readOnly' | 'loading';

export function compactGate(
  doc: EditorDoc | null | undefined,
  io: Pick<IoView, 'migrating' | 'readOnly'>,
): CompactGate {
  if (!doc) return 'noDoc';
  if (io.readOnly !== null) return 'readOnly';
  if (io.migrating) return 'migrating';
  if (!isFullyLoaded(doc)) return 'loading';
  return 'ok';
}

/** Explicação (pt-BR, sem jargão) de um projeto "em migração" — a janela e a dica do comando dizem o mesmo. */
export const MIGRATING_TEXT =
  'Este projeto foi importado e ainda está "em migração": a próxima importação regravaria as seções e desfaria a compactação. Para compactar, conclua a migração antes — o importador deixa de regravar este projeto, e ele passa a ser só do editor.';
