/**
 * Ganchos de DIAGNÓSTICO da compactação para o cenário no Edge (`e2e/V07-compact.ts`), pendurados em
 * `window.__vnboboEditor.compact` pela janela Compactar falas… (só quando o gancho de teste do app existe — o mesmo
 * do E00, como os da V02/V05). Só LEEM: os tempos medidos DENTRO da página, o resultado da última execução e a
 * conferência do palco resolvido de TODO slide contra um instantâneo do documento de antes (`compareWithOriginal`,
 * com os IDs pelo `merged` de cada slide compactado). Nada aqui grava nem muda o documento.
 */
import {
  createSlideResolver,
  forEachObject,
  remapIds,
  serializeDocument,
  type ObjectId,
  type SlideId,
} from '@vnbobo/format';
import { changedSince, type EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { summarizePlans } from './apply.ts';
import { compareWithOriginal, touchReachPt } from './detect.ts';
import { lastRun } from './run.ts';

export function compactTestHooks(store: EditorStore) {
  let before: EditorDoc | null = null;
  return {
    /** Guarda o documento de AGORA (o "original" da conferência). */
    snapshot(): number {
      before = store.getState().doc;
      return before ? Object.keys(before.slides).length : 0;
    },
    /** A última detecção da janela (ms, dentro da página; `null` = nenhuma ainda). */
    detectMs(): number | null {
      return lastRun.detectMs;
    },
    /** Tempos e números da última execução. */
    last(): unknown {
      const i = lastRun.info;
      if (!i) return null;
      const sum = summarizePlans(i.outcomes.map((o) => o.plan));
      return {
        lastDetectMs: lastRun.detectMs,
        detectMs: i.detectMs,
        runMs: i.runMs,
        sections: i.outcomes.map((o) => ({
          ref: `${o.ref.chapter}/${o.ref.section}`,
          status: o.status,
          slides: o.plan.part.slides.length,
          excluded: o.plan.excluded.length,
          ms: o.plan.ms,
          bytes: o.plan.bytes,
        })),
        summary: sum,
      };
    },
    /**
     * O palco resolvido de TODO slide do documento de agora = o do instantâneo (IDs pelo `merged` da última
     * execução). Devolve quantos slides foram conferidos e as primeiras diferenças.
     */
    compare(): { checked: number; diffs: string[]; ms: number } {
      const t0 = performance.now();
      const after = store.getState().doc;
      if (!before || !after) return { checked: 0, diffs: ['sem instantâneo'], ms: 0 };
      const merged = new Map<SlideId, Map<ObjectId, ObjectId>>();
      for (const o of lastRun.info?.outcomes ?? [])
        if (o.status === 'applied')
          for (const s of o.plan.part.slides) merged.set(s.id, new Map(Object.entries(s.merged)));
      const layoutIds = new Set<ObjectId>();
      for (const l of after.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
      const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
      const ctx0 = {
        stage: before.project.stage,
        characters: before.project.characters,
        layouts: before.project.layouts,
      };
      const r1 = createSlideResolver((id) => after.slides[id]);
      const r0 = createSlideResolver((id) => (before as EditorDoc).slides[id]);
      const diffs: string[] = [];
      let checked = 0;
      for (const id of Object.keys(after.slides)) {
        const map = merged.get(id);
        const original = r0.resolve(ctx0, id).slide;
        const expected = map?.size ? remapIds(original, { objects: map }) : original;
        const d = compareWithOriginal(expected, r1.resolve(ctx, id).slide, {
          stage: ctx.stage,
          isLayoutObject: (x) => layoutIds.has(x),
          touchReach: touchReachPt(before.project),
        });
        if (d.length && diffs.length < 10) diffs.push(`${id}: ${d[0]?.detail ?? ''}`);
        checked++;
      }
      return { checked, diffs, ms: performance.now() - t0 };
    },
    /** O que a gravação escreveria agora (`changedSince` do gravado). */
    changes(): { project: boolean; sections: string[] } {
      const s = store.getState();
      if (!s.doc || !s.savedDoc) return { project: false, sections: [] };
      const c = changedSince(s.savedDoc, s.doc);
      return { project: c.project, sections: c.sections };
    },
    /**
     * Até `n` falas compactadas com a fala no LAYOUT (vinculadas), na ordem da faixa: o slide, a vaga da fala no
     * resolvido e o texto da fala (o cenário abre uma no F5).
     */
    sample(n: number): { slide: SlideId; slot: ObjectId; text: string }[] {
      const d = store.getState().doc;
      if (!d) return [];
      const out: { slide: SlideId; slot: ObjectId; text: string }[] = [];
      const ctx = { stage: d.project.stage, characters: d.project.characters, layouts: d.project.layouts };
      const r = createSlideResolver((id) => d.slides[id]);
      for (const o of lastRun.info?.outcomes ?? []) {
        if (o.status !== 'applied') continue;
        for (const s of o.plan.part.slides) {
          if (out.length >= n) return out;
          const raw = d.slides[s.id];
          if (!raw?.inherits || !raw.line?.runs.length) continue;
          const resolved = r.resolve(ctx, s.id);
          const slot = resolved.layout?.slots?.find((x) => x.role === 'dialogue')?.object;
          if (!slot) continue;
          out.push({ slide: s.id, slot, text: raw.line.runs.map((x) => x.text).join('') });
        }
      }
      return out;
    },
    /** Os fundidos de cada slide compactado (antigo → novo), para conferir o disco fora da página. */
    merged(): Record<SlideId, Record<ObjectId, ObjectId>> {
      const out: Record<SlideId, Record<ObjectId, ObjectId>> = {};
      for (const o of lastRun.info?.outcomes ?? [])
        if (o.status === 'applied') for (const s of o.plan.part.slides) out[s.id] = { ...s.merged };
      return out;
    },
    /** O documento de agora é IGUAL ao do instantâneo (JSON canônico dos slides e do projeto)? */
    equalsSnapshot(): boolean {
      const now = store.getState().doc;
      if (!before || !now) return false;
      if (now === before) return true;
      if (serializeDocument(now.project) !== serializeDocument(before.project)) return false;
      const a = Object.keys(now.slides);
      if (a.length !== Object.keys(before.slides).length) return false;
      return a.every(
        (id) =>
          now.slides[id] === before?.slides[id] ||
          serializeDocument(now.slides[id]) === serializeDocument(before?.slides[id]),
      );
    },
    /** Quantos slides têm campos da F5 gravados (vinculados/layout/fala) e quantos layouts o projeto tem. */
    f5(): { linked: number; withLine: number; layouts: number } {
      const d = store.getState().doc;
      if (!d) return { linked: 0, withLine: 0, layouts: 0 };
      const all = Object.values(d.slides);
      return {
        linked: all.filter((s) => s.inherits !== undefined).length,
        withLine: all.filter((s) => s.line !== undefined).length,
        layouts: d.project.layouts?.length ?? 0,
      };
    },
  };
}
