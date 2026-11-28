/**
 * **Reajustar o texto das falas** (V08 — docs/PLANO_F5.md, "Entrada da V08" B.4; a pendência da V03, desvio 6): o
 * ajuste da fala (`line.fit`, FORMATO §5.3.2) é MEDIDO ao gravar a fala e refeito quando um gesto da fala muda o texto
 * mostrado — mas NÃO quando o LAYOUT muda no Slide Mestre (a fonte, o tamanho, a caixa): reestilizar 800 falas é uma
 * edição só do `project.json` (critério (d) da V03, (b) da V08), e refazer o ajuste de cada fala ali regravaria as
 * seções. Medido na V08 (JANTAR compactado, 725 falas do layout da pílula): a COR da caixa não muda nada; o tamanho do
 * texto modelo +4 pt fez 67 falas a mais transbordarem com o ajuste gravado. Este é o gesto EXPLÍCITO que mede de novo
 * as falas (do projeto ou de um layout) e grava o que mudou — numa entrada de desfazer, com progresso (a medida desenha
 * cada fala fora da tela: ~1 ms por fala, até 11 desenhos quando ela não cabe).
 *
 * Puro de interface: a janela (`refit-all.overlay.tsx`) e o comando (`speech.refitLines`) chamam daqui.
 */
import type { LayoutId, LineFit, SlideId } from '@vnbobo/format';
import { setLineFits } from '../doc/commands/speech.ts';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { resolvedOf } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';
import { dialogueSlot, refitLines, type FitMeasurer } from './fit.ts';

/** Falas medidas por fatia (entre uma fatia e outra o navegador desenha o progresso). */
export const REFIT_CHUNK = 40;

/** `view.ext.refitAll`: a janela aberta (com o layout de partida — `null` = todas as falas do projeto). */
export const REFIT_EXT = 'refitAll';

export interface RefitAllView {
  readonly layout: LayoutId | null;
}

export function refitAllView(view: Pick<ViewState, 'ext'>): RefitAllView | null {
  return (view.ext[REFIT_EXT] as RefitAllView | undefined) ?? null;
}

/** Abre (ou fecha, com `undefined`) a janela "Reajustar o texto das falas". */
export function openRefitAll(store: EditorStore, layout: LayoutId | null | undefined): void {
  store.getState().setViewExt(REFIT_EXT, layout === undefined ? undefined : { layout });
}

/** O projeto tem falas com layout (o gesto vale)? */
export function hasLayoutLines(doc: EditorDoc | null | undefined): boolean {
  if (!doc?.project.layouts?.length) return false;
  for (const s of Object.values(doc.slides)) if (s?.line) return true;
  return false;
}

/** As falas (com vaga Fala no palco resolvido) a reajustar, na ordem da faixa; `layout` = só as desse layout. */
export function refitTargets(doc: EditorDoc, layout?: LayoutId | null): SlideId[] {
  const out: SlideId[] = [];
  for (const id of orderedSlideIds(doc.project)) {
    const s = doc.slides[id];
    if (!s?.line) continue;
    const r = resolvedOf(doc, id);
    if (!r?.line || !dialogueSlot(r, id)) continue;
    if (layout && r.layout?.id !== layout) continue;
    out.push(id);
  }
  return out;
}

export interface RefitAllResult {
  /** Falas medidas. */
  readonly measured: number;
  /** Ajustes que MUDAM (gravados numa entrada); `null` = a fala passa a caber sem ajuste. */
  readonly fits: Readonly<Record<SlideId, LineFit | null>>;
  /** Falas que nem o ajuste mínimo faz caber. */
  readonly overflow: readonly SlideId[];
  /** O projeto mudou durante a medida (nada gravado). */
  readonly stale: boolean;
  /** Cancelado (nada gravado). */
  readonly cancelled: boolean;
  /** Entrada de desfazer gravada. */
  readonly applied: boolean;
  readonly ms: number;
}

export interface RefitAllOptions {
  readonly slides: readonly SlideId[];
  readonly measurer: FitMeasurer | null;
  readonly chunk?: number;
  readonly onProgress?: (done: number, total: number) => void;
  /** Devolve a vez ao navegador entre as fatias (padrão: um `setTimeout` 0). */
  readonly yieldEach?: () => Promise<void>;
  readonly signal?: AbortSignal;
}

const yieldNow = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/**
 * Mede as falas em fatias sobre o documento de AGORA e grava os ajustes que mudaram numa entrada
 * (`speech.lineFits`). Se o documento mudar entre as fatias (a janela é modal, mas o salvamento automático ou outra
 * aba podem mexer), nada é gravado (`stale`) — a medida valeria para outro texto.
 */
export async function refitAll(store: EditorStore, opts: RefitAllOptions): Promise<RefitAllResult> {
  const t0 = performance.now();
  const doc = store.getState().doc;
  const total = opts.slides.length;
  const fits: Record<SlideId, LineFit | null> = {};
  const overflow: SlideId[] = [];
  const done = (extra: Partial<RefitAllResult>): RefitAllResult => ({
    measured: 0,
    fits,
    overflow,
    stale: false,
    cancelled: false,
    applied: false,
    ms: Math.round(performance.now() - t0),
    ...extra,
  });
  if (!doc || !opts.measurer || !total) return done({});
  const chunk = Math.max(1, opts.chunk ?? REFIT_CHUNK);
  const yieldEach = opts.yieldEach ?? yieldNow;
  let measured = 0;
  opts.onProgress?.(0, total);
  for (let i = 0; i < total; i += chunk) {
    if (opts.signal?.aborted) return done({ measured, cancelled: true });
    if (store.getState().doc !== doc) return done({ measured, stale: true });
    const part = opts.slides.slice(i, i + chunk);
    const r = refitLines(doc, part, opts.measurer, { expand: false });
    Object.assign(fits, r.fits);
    overflow.push(...r.overflow);
    measured += part.length;
    opts.onProgress?.(measured, total);
    if (i + chunk < total) await yieldEach();
  }
  if (opts.signal?.aborted) return done({ measured, cancelled: true });
  if (store.getState().doc !== doc) return done({ measured, stale: true });
  const applied = Object.keys(fits).length > 0 && store.getState().dispatch(setLineFits, { fits });
  return done({ measured, applied });
}

/** A frase do resultado (barra de mensagens e janela). */
export function refitSummary(r: RefitAllResult): string {
  if (r.cancelled) return 'Reajuste cancelado: nada mudou.';
  if (r.stale) return 'O projeto mudou durante a medida: nada foi gravado. Rode "Reajustar o texto das falas" de novo.';
  const changed = Object.keys(r.fits).length;
  const shrunk = Object.values(r.fits).filter((f) => f !== null).length;
  const freed = changed - shrunk;
  const parts: string[] = [];
  parts.push(
    changed
      ? `${changed} ${changed === 1 ? 'fala reajustada' : 'falas reajustadas'} de ${r.measured} medidas` +
          (freed ? ` (${freed} ${freed === 1 ? 'voltou' : 'voltaram'} a caber sem reduzir o texto)` : '')
      : `As ${r.measured} falas já estavam com o texto ajustado à caixa`,
  );
  if (r.overflow.length)
    parts.push(
      `${r.overflow.length} ${r.overflow.length === 1 ? 'fala não cabe' : 'falas não cabem'} nem com o texto reduzido ao mínimo`,
    );
  return `${parts.join('; ')}.${changed ? ' Ctrl+Z desfaz.' : ''}`;
}
