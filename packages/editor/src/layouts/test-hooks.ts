/**
 * Ganchos de DIAGNÓSTICO dos layouts para o cenário no Edge (`e2e/V05-master.ts`), pendurados em
 * `window.__vnboboEditor.layouts` pelo Slide Mestre (só quando o gancho de teste do app existe — o mesmo do
 * E00, como os da V02). Só LEEM o documento (o palco resolvido de cada slide, o que mudou desde a gravação);
 * nada aqui grava nem muda o documento.
 */
import type { ObjectId, SceneObject, SlideId } from '@vnbobo/format';
import { changedSince } from '../doc/model.ts';
import { rawSlide, viewSlide } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';

function find(list: readonly SceneObject[], id: ObjectId): SceneObject | undefined {
  for (const o of list) {
    if (o.id === id) return o;
    if (o.kind === 'group') {
      const hit = find(o.children, id);
      if (hit) return hit;
    }
  }
  return undefined;
}

export function layoutsTestHooks(store: EditorStore) {
  const doc = () => store.getState().doc;
  return {
    /** A cor sólida do preenchimento de `object` no palco RESOLVIDO de cada slide (`null` = sem/outro tipo). */
    fills(ids: readonly SlideId[], object: ObjectId): (string | null)[] {
      const d = doc();
      return ids.map((id) => {
        const o = find(viewSlide(d, id)?.objects ?? [], object) as
          { fill?: { type: string; color?: string } } | undefined;
        return o?.fill?.type === 'solid' ? (o.fill.color ?? null) : null;
      });
    },
    /** O texto (puro; parágrafos com `\n`) de `object` no palco RESOLVIDO de `id` (`''` = sem texto/oculto). */
    text(id: SlideId, object: ObjectId): string {
      const o = find(viewSlide(doc(), id)?.objects ?? [], object);
      if (o?.kind !== 'shape' || !o.text || o.hidden) return '';
      return o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
    },
    /** Quantos parágrafos o texto de `object` tem no palco resolvido de `id` (NVL: as falas da página). */
    paragraphs(id: SlideId, object: ObjectId): number {
      const o = find(viewSlide(doc(), id)?.objects ?? [], object);
      return o?.kind === 'shape' ? (o.text?.paragraphs.length ?? 0) : 0;
    },
    /** Alvo do efeito por letra (a máquina de escrever sintetizada) no slide resolvido. */
    letterTarget(id: SlideId): unknown {
      const tl = viewSlide(doc(), id)?.timeline;
      return tl?.main[0]?.effects.find((e) => e.iterate?.type === 'letter')?.target ?? null;
    },
    /** O que a gravação escreveria agora (`changedSince` do gravado). */
    changes(): { project: boolean; sections: string[] } {
      const s = store.getState();
      if (!s.doc || !s.savedDoc) return { project: false, sections: [] };
      const c = changedSince(s.savedDoc, s.doc);
      return { project: c.project, sections: c.sections };
    },
    /** IDs dos slides com campos de layout gravados (`layout`) e os objetos próprios de um slide. */
    raw(id: SlideId): { layout: unknown; objects: number; line: unknown } | null {
      const s = rawSlide(doc(), id);
      return s ? { layout: s.layout, objects: s.objects.length, line: s.line ?? null } : null;
    },
  };
}
