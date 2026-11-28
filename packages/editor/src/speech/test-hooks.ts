/**
 * Ganchos de DIAGNÓSTICO dos cenários no Edge da V03 (`e2e/V03-speech.ts`, `e2e/V03-script.ts`), pendurados em
 * `window.__vnboboEditor.speech` (só quando o gancho de teste do app existe — o mesmo do E00/V02). Medem DENTRO
 * da página, no build de produção, o que o PLANO_F5 V03 pede e que não se lê do documento: a fala na vaga
 * TRANSBORDA? — desenhada pelo MESMO `@vnbobo/render` do player, com as escalas de texto do jogador (`textScale`
 * da P01, que reajusta a caixa medindo no DOM). Nada aqui grava em disco nem muda o documento.
 */
import type { SlideId } from '@vnbobo/format';
import { renderSlide, type AssetResolver } from '@vnbobo/render';
import type { EditorDoc } from '../doc/model.ts';
import { resolvedOf, viewSlide } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';
import { browserMeasurer, dialogueSlot, measureLineFits, overflowingLines } from './fit.ts';

export interface SlotOverflow {
  readonly slide: SlideId;
  readonly textScale: number;
  /** Altura do conteúdo do texto e da caixa (px = pt no palco de 1:1). */
  readonly content: number;
  readonly box: number;
  readonly overflow: boolean;
  /** Escala da fonte que o corpo da vaga mostra (o `line.fit` aplicado; o reajuste da P01 por cima). */
  readonly fontScale: number | null;
}

/** Folga (px) do "cabe" — a mesma da medida do E09. */
const SLACK = 0.5;

/**
 * Desenha o slide RESOLVIDO com o render do player (escala de texto `textScale`) fora da tela e mede a vaga da
 * fala: o conteúdo do texto cabe na caixa?
 */
function slotOverflow(doc: EditorDoc, assets: AssetResolver, slide: SlideId, textScale: number): SlotOverflow | null {
  const r = resolvedOf(doc, slide);
  const slot = r ? dialogueSlot(r, slide) : null;
  if (!r?.line || !slot) return null;
  const id = slot.id;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${doc.project.stage.w}px;height:${doc.project.stage.h}px;`;
  document.body.appendChild(host);
  const view = renderSlide(host, r.slide, { project: doc.project, assets, mode: 'still', textScale });
  try {
    const node = host.querySelector<HTMLElement>(`[data-nv-id="${CSS.escape(id)}"]`) ?? null;
    const text = node?.querySelector<HTMLElement>('.nv-text') ?? null;
    if (!node || !text) return null;
    const ps = [...text.querySelectorAll<HTMLElement>('.nv-p')];
    const first = ps[0];
    const last = ps[ps.length - 1];
    const tb = text.getBoundingClientRect();
    const content = first && last ? last.getBoundingClientRect().bottom - first.getBoundingClientRect().top : 0;
    const cs = getComputedStyle(text);
    const inner = tb.height - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    const o = r.slide.objects.find((x) => x.id === id);
    const fontScale = o?.kind === 'shape' ? (o.text?.fontScale ?? null) : null;
    return {
      slide,
      textScale,
      content: Math.round(content * 10) / 10,
      box: Math.round(inner * 10) / 10,
      overflow: content > inner + SLACK,
      fontScale,
    };
  } finally {
    view.dispose();
    host.remove();
  }
}

export function speechTestHooks(store: EditorStore, assets: AssetResolver | null) {
  return {
    /** Os objetos do slide VISTO (resolvido — a fala vinculada da Fala v0 mostra a caixa herdada com o texto dela). */
    viewObjects(slide: SlideId): unknown[] {
      const s = viewSlide(store.getState().doc, slide);
      return s ? (JSON.parse(JSON.stringify(s.objects)) as unknown[]) : [];
    },
    /** A vaga da fala de `slide` desenhada com cada escala de texto do jogador: transborda? */
    overflow(slide: SlideId, scales: readonly number[] = [1]): (SlotOverflow | null)[] {
      const doc = store.getState().doc;
      if (!doc || !assets) return [];
      return scales.map((s) => slotOverflow(doc, assets, slide, s));
    },
    /** O ajuste que a medida do Painel de Fala gravaria agora (sem despachar). */
    fitNow(slide: SlideId) {
      const doc = store.getState().doc;
      if (!doc) return null;
      const m = browserMeasurer(doc, assets);
      try {
        return measureLineFits(doc, slide, undefined, m);
      } finally {
        m?.dispose();
      }
    },
    /** As falas (entre `slides`) que transbordam com o ajuste GRAVADO (escala 1). */
    overflowing(slides: readonly SlideId[]): SlideId[] {
      const doc = store.getState().doc;
      if (!doc) return [];
      const m = browserMeasurer(doc, assets);
      try {
        return overflowingLines(doc, slides, m);
      } finally {
        m?.dispose();
      }
    },
  };
}
