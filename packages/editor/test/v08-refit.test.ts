// @vitest-environment node
/**
 * V08 — **Reajustar o texto das falas** (`src/speech/refit-all.ts`; a medida B.4 da "Entrada da V08": depois de
 * reestilizar o layout no Slide Mestre, as falas guardam o ajuste do estilo de antes), com um MEDIDOR FALSO
 * determinístico (o do navegador desenha com o `@vnbobo/render`; aqui a altura sai da contagem de caracteres):
 *
 * - quais falas: todas as do projeto, ou só as de um layout (a página NVL inteira: cada fala mostra o texto acumulado);
 * - mede em FATIAS (o progresso chega a cada uma) e grava os ajustes que MUDARAM numa entrada de desfazer — o que
 *   passou a caber volta a `null`, o que nem o mínimo resolve sai como `overflow`; desfazer = igual;
 * - o documento mudou no meio (outro gesto): nada gravado (`stale`); cancelado: nada gravado;
 * - reestilizar o layout (o texto modelo MAIOR) → falas transbordando com o ajuste gravado → reajustar → 0.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyProject,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type TextBody,
} from '@vnbobo/format';
import { patchLayoutObject } from '../src/doc/commands/layouts.ts';
import { setLineText } from '../src/doc/commands/speech.ts';
import { changedSince, createDoc, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { overflowingLines, type FitMeasurer } from '../src/speech/fit.ts';
import { refitAll, refitSummary, refitTargets } from '../src/speech/refit-all.ts';
import { innerTextHeight, SHRINK_STEPS } from '../src/text/measure.ts';
import { layoutModel } from '../templates/layouts.ts';
import { f5Problems } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

/** Medidor falso: linhas = caracteres × largura da letra / largura útil; altura = linhas × entrelinha (com a escala). */
function contentHeight(o: Pick<ShapeObject, 'w' | 'h'>, body: TextBody): number {
  const s = body.fontScale ?? 1;
  const lsr = body.lineSpaceReduction ?? 0;
  const size = body.paragraphs[0]?.runs[0]?.size ?? 18;
  const width = Math.max(1, o.w - body.insets.l - body.insets.r);
  const perLine = Math.max(1, Math.floor(width / (size * 0.5 * s)));
  let lines = 0;
  for (const p of body.paragraphs) lines += Math.max(1, Math.ceil(p.runs.map((r) => r.text).join('').length / perLine));
  return lines * size * 1.2 * s * (1 - lsr);
}
const fake: FitMeasurer = {
  contentHeight,
  fit(o, body) {
    const avail = innerTextHeight(o, body);
    let chosen = SHRINK_STEPS[SHRINK_STEPS.length - 1] as readonly [number, number];
    for (const step of SHRINK_STEPS) {
      if (contentHeight(o, { ...body, fontScale: step[0], lineSpaceReduction: step[1] }) <= avail + 0.5) {
        chosen = step;
        break;
      }
    }
    return { fontScale: chosen[0], lineSpaceReduction: chosen[1] };
  },
  dispose() {},
};

const WORDS = 'era uma vez um reino distante onde as estrelas caíam devagar e os rios cantavam baixinho'.split(' ');
const words = (n: number, seed = 0): string => {
  let t = '';
  let i = seed;
  while (t.length < n) t += `${WORDS[i++ % WORDS.length]} `;
  return t.trim().slice(0, n);
};
const ADV: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

/** Uma cena ADV ("Caixa padrão" via pílula) de 12 falas de tamanhos crescentes e uma página NVL de 4. */
function project(): EditorDoc {
  const pilula = layoutModel('pilula')!.build('pilula');
  const nvl = layoutModel('narracao')!.build('narracao');
  const slides: Slide[] = [];
  const line = (id: string, n: number, extra: Partial<Slide>): Slide =>
    ({
      id,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'none' },
      objects: [],
      advance: ADV,
      line: { speaker: 'ana', runs: [{ text: words(n, n) }] },
      ...extra,
    }) as Slide;
  slides.push(line('c.s1', 40, { layout: 'pilula', background: { type: 'solid', color: '#000000' } }));
  for (let i = 2; i <= 12; i++) slides.push(line(`c.s${i}`, 20 + i * 18, { inherits: { from: 'c.s1' } }));
  slides.push(line('c.s20', 120, { layout: 'narracao', background: { type: 'solid', color: '#101820' } }));
  for (let i = 21; i <= 23; i++) slides.push(line(`c.s${i}`, 160, { inherits: { from: `c.s${i - 1}` } }));
  const p: Project = {
    ...emptyProject('refit', 'Reajustar', 'c', 'c.s1'),
    characters: [{ id: 'ana', name: 'Ana', color: '#D2486C' }],
    layouts: [pilula, nvl],
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  return createDoc(p, [file]);
}

function storeWith(doc: EditorDoc) {
  const store = createEditorStore({ newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'refit');
  return store;
}

describe('V08 — Reajustar o texto das falas', () => {
  it('as falas: todas, ou só as de um layout (a página NVL inteira)', () => {
    const doc = project();
    expect(refitTargets(doc)).toHaveLength(16);
    expect(refitTargets(doc, 'pilula')).toHaveLength(12);
    expect(refitTargets(doc, 'narracao')).toEqual(['c.s20', 'c.s21', 'c.s22', 'c.s23']);
  });

  it('mede em fatias com progresso e grava SÓ o que mudou numa entrada; o que voltou a caber volta a null; desfazer = igual', async () => {
    const store = storeWith(project());
    const doc0 = store.getState().doc!;
    const over0 = overflowingLines(doc0, refitTargets(doc0), fake);
    expect(over0.length).toBeGreaterThan(0);
    const progress: number[] = [];
    const h0 = store.getState().history.past.length;
    const r = await refitAll(store, {
      slides: refitTargets(doc0),
      measurer: fake,
      chunk: 5,
      onProgress: (done) => progress.push(done),
      yieldEach: () => Promise.resolve(),
    });
    expect(progress).toEqual([0, 5, 10, 15, 16]);
    expect(r.applied).toBe(true);
    expect(r.measured).toBe(16);
    expect(store.getState().history.past.length).toBe(h0 + 1);
    const doc1 = store.getState().doc!;
    expect(overflowingLines(doc1, refitTargets(doc1), fake)).toEqual(r.overflow);
    expect(f5Problems(doc1)).toEqual([]);
    expect(refitSummary(r)).toMatch(/falas reajustadas de 16 medidas/);
    // de novo: nada muda (as medidas já estão gravadas)
    const again = await refitAll(store, {
      slides: refitTargets(doc1),
      measurer: fake,
      yieldEach: () => Promise.resolve(),
    });
    expect(again.applied).toBe(false);
    expect(Object.keys(again.fits)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc!.slides).toEqual(doc0.slides);
  });

  it('o projeto mudou no meio = nada gravado (stale); cancelado = nada gravado', async () => {
    const store = storeWith(project());
    const doc0 = store.getState().doc!;
    const h0 = store.getState().history.past.length;
    let n = 0;
    const stale = await refitAll(store, {
      slides: refitTargets(doc0),
      measurer: fake,
      chunk: 4,
      yieldEach: async () => {
        if (n++ === 1) store.getState().dispatch(setLineText, { slide: 'c.s2', runs: [{ text: 'outra' }] });
      },
    });
    expect(stale.stale).toBe(true);
    expect(stale.applied).toBe(false);
    expect(store.getState().history.past.length).toBe(h0 + 1); // só a edição do meio
    const ctrl = new AbortController();
    ctrl.abort();
    const cancelled = await refitAll(store, { slides: refitTargets(doc0), measurer: fake, signal: ctrl.signal });
    expect(cancelled.cancelled).toBe(true);
    expect(refitSummary(cancelled)).toMatch(/nada mudou/);
  });

  it('reestilizar o layout (texto modelo MAIOR) faz falas transbordarem com o ajuste gravado; reajustar → 0 (as seções regravadas, o project.json não)', async () => {
    const store = storeWith(project());
    let doc = store.getState().doc!;
    await refitAll(store, { slides: refitTargets(doc), measurer: fake, yieldEach: () => Promise.resolve() });
    doc = store.getState().doc!;
    store.getState().markSaved();
    const baseOver = overflowingLines(doc, refitTargets(doc), fake).length;
    // o texto modelo da vaga Fala da pílula 4 pt maior (1 edição no Slide Mestre)
    const pil = doc.project.layouts!.find((l) => l.id === 'pilula')!;
    const slot = pil.slots!.find((s) => s.role === 'dialogue')!.object;
    const o = (pil.objects ?? []).find((x) => x.id === slot) as ShapeObject;
    const text: TextBody = {
      ...o.text!,
      paragraphs: o.text!.paragraphs.map((p) => ({
        ...p,
        runs: p.runs.map((r) => ({ ...r, size: (r.size ?? 18) + 4 })),
      })),
    };
    expect(store.getState().dispatch(patchLayoutObject, { layout: 'pilula', id: slot, patch: { text } })).toBe(true);
    doc = store.getState().doc!;
    expect(changedSince(store.getState().savedDoc!, doc)).toMatchObject({ project: true, sections: [] });
    const after = overflowingLines(doc, refitTargets(doc, 'pilula'), fake).length;
    expect(after).toBeGreaterThan(baseOver);
    const r = await refitAll(store, {
      slides: refitTargets(doc, 'pilula'),
      measurer: fake,
      yieldEach: () => Promise.resolve(),
    });
    expect(r.applied).toBe(true);
    doc = store.getState().doc!;
    expect(overflowingLines(doc, refitTargets(doc, 'pilula'), fake)).toEqual(r.overflow);
    expect(changedSince(store.getState().savedDoc!, doc).sections).toEqual(['c/main']);
    console.info(`[V08 B.4] reestilizar +4 pt: ${baseOver} → ${after} transbordando; reajustar: ${r.overflow.length}`);
  });
});
