/**
 * Estado de VISÃO da janela das FERRAMENTAS DE IMAGEM (M1 — Remover Plano de Fundo, Cor Transparente com tolerância)
 * e a regra de QUANDO a ferramenta vale para a seleção. Nunca entra na história (`view.ext`).
 */
import type { AssetEntry, AssetId, ObjectId, SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import type { IoView } from '../io/view.ts';
import type { MarkKind } from './marks.ts';

export const IMAGE_TOOLS_VIEW = 'imageTools';
export const IMAGE_TOOLS_MODAL = 'imageTools.window';

export type ImageToolMode = 'removeBackground' | 'transparentColor';

export interface ImageToolsView {
  readonly mode: ImageToolMode;
  readonly slide: SlideId;
  readonly object: ObjectId;
  /** Pincel ativo (Marcar Áreas para Manter / Remover); ausente = nenhum. */
  readonly brush?: MarkKind | null;
}

export function imageToolsView(view: Pick<ViewState, 'ext'>): ImageToolsView | null {
  return (view.ext[IMAGE_TOOLS_VIEW] as ImageToolsView | null | undefined) ?? null;
}

export function openImageTool(store: EditorStore, v: ImageToolsView | null): void {
  store.getState().setViewExt(IMAGE_TOOLS_VIEW, v);
}

/** Troca o pincel da janela aberta (o mesmo de novo = desliga). Sem janela: nada. */
export function toggleBrush(store: EditorStore, kind: MarkKind): void {
  const v = imageToolsView(store.getState().view);
  if (!v || v.mode !== 'removeBackground') return;
  openImageTool(store, { ...v, brush: v.brush === kind ? null : kind });
}

/** A imagem que a ferramenta edita: UM objeto `image` selecionado no slide ativo. */
export interface ImageTarget {
  readonly slide: SlideId;
  readonly object: ObjectId;
  readonly asset: AssetId;
  readonly entry: AssetEntry | undefined;
}

export function selectedImage(
  doc: EditorDoc | null,
  selection: { slide: SlideId | null; objects: readonly ObjectId[] },
): ImageTarget | null {
  if (!doc || !selection.slide || selection.objects.length !== 1) return null;
  const id = selection.objects[0] as ObjectId;
  const o = readObject(doc, selection.slide, id);
  if (!o || o.kind !== 'image') return null;
  return { slide: selection.slide, object: id, asset: o.image.asset, entry: doc.project.assets[o.image.asset] };
}

/** Por que a ferramenta não vale AGORA para a imagem (`ok` = vale). */
export type ToolGate = 'ok' | 'noImage' | 'readOnly' | 'animated' | 'vector' | 'missing';

export function toolGate(target: ImageTarget | null, io: Pick<IoView, 'readOnly'>): ToolGate {
  if (!target) return 'noImage';
  if (!target.entry) return 'missing';
  if (target.entry.animated) return 'animated';
  if (target.entry.mime === 'image/svg+xml') return 'vector';
  if (io.readOnly !== null) return 'readOnly';
  return 'ok';
}

/** Texto de cada recusa (pt-BR, sem jargão). */
export const GATE_TEXT: Readonly<Record<Exclude<ToolGate, 'ok'>, string>> = {
  noImage: 'Selecione UMA imagem no slide.',
  readOnly: 'O projeto está aberto só para leitura: nada seria gravado.',
  animated: 'Imagem animada (GIF/WebP com movimento): a ferramenta deixaria só o primeiro quadro.',
  vector: 'Imagem vetorial (SVG): use a versão PNG.',
  missing: 'A imagem não está no projeto.',
};

/** Aviso ANTES de aplicar num projeto importado "em migração" (EDITOR §8.4). */
export const MIGRATING_WARNING =
  'Este projeto foi importado e ainda está "em migração". A imagem nova é uma mudança que a reimportação não guarda: para gravar, o Salvar vai pedir para Concluir a migração — e o projeto deixa de ser reimportado do PowerPoint.';
