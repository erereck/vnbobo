// @vitest-environment node
/**
 * V03 — os comandos do Painel de Fala e do Modo Roteiro na F5 (docs/PLANO_F5.md V03), sobre a fixture SINTÉTICA
 * `vn` (com imagens distintas por personagem — `characters-support.ts`) e o "Novela visual" do Novo projeto:
 * - o modo do painel (fala da F5, passo, Fala v0, nada);
 * - `speech.lineText` (só `line.runs` e o `line.fit` medido; nada de objeto), `speech.lineMeta` ("???",
 *   página nova, âncora), `speech.lineSpeaker` (só `line.speaker` — o lado volta ao do personagem — e, no
 *   balão, a âncora PADRÃO = o sprite do novo falante, sem ação a mais);
 * - a Nova Fala depois de um PASSO mantém o falante de cima;
 * - o COLAR (lote: Nova Fala + preencher) — N falas vinculadas numa entrada, irmãs da MESMA base, ≤ 600 bytes,
 *   válidas, íntegras e com a família resolvível; na página NVL a ordem segue a faixa; na Fala v0, a caixa e a
 *   etiqueta; desfazer = igual;
 * - critério (d): reestilizar o layout depois de 20 falas não regrava nenhuma (`changedSince` = só o projeto).
 */
import { describe, expect, it } from 'vitest';
import { lineText, type Slide, type SlideId } from '@vnbobo/format';
import { patchLayoutObject } from '../src/doc/commands/layouts.ts';
import {
  addLineHere,
  defaultAnchor,
  fillLine,
  newLine,
  setLineMeta,
  setLineSpeaker,
  setLineText,
  speechModeOf,
} from '../src/doc/commands/speech.ts';
import { changedSince, createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { resolvedOf, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { runBatch } from '../src/doc/transaction.ts';
import { parseScript } from '../src/script/parse.ts';
import { lineIsEmpty, pasteSteps } from '../src/script/paste.ts';
import { planPaste } from '../src/script/plan.ts';
import { novelaVisual, novelaVisualVn } from '../templates/projects.ts';
import { ANA_IMAGES, BETO_ICON, vnWithImages } from './characters-support.ts';
import { f5Problems, rawBytes, run, vnDoc } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

function storeWith(doc: EditorDoc) {
  const store = createEditorStore({ newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'teste');
  return store;
}

function paste(doc: EditorDoc, after: SlideId, text: string, opts: { fillFirst?: boolean } = {}) {
  const parse = parseScript({ text, names: doc.project.characters.map((c) => c.name) });
  const plan = planPaste(parse, doc.project.characters);
  const steps = pasteSteps(doc, plan, { after, ...opts });
  // (outro relógio de ULID: os IDs das falas coladas não podem repetir os de um `run` anterior do teste)
  const r = runBatch(doc, steps, {
    selection: { slide: after, slides: [after], objects: [] },
    newUlid: seqUlid(1_800_000_000_000),
    now: 0,
  });
  return { doc: r.tx.doc, plan, steps, selection: r.selection };
}

/** Os slides depois de `after` na faixa (os `n` novos). */
function after(doc: EditorDoc, id: SlideId, n: number): SlideId[] {
  const order = orderedSlideIds(doc.project);
  const at = order.indexOf(id);
  return order.slice(at + 1, at + 1 + n);
}

describe('modo do Painel de Fala', () => {
  it('fala da F5, passo de encenação, fala sem lugar, Fala v0 e slide comum', () => {
    const doc = vnDoc();
    expect(speechModeOf(doc, 'cena.s2')).toMatchObject({ kind: 'line', behavior: 'adv', hasLine: true });
    expect(speechModeOf(doc, 'cena.s4')).toMatchObject({ kind: 'line', hasLine: false });
    expect(speechModeOf(doc, 'cena.s6')).toMatchObject({ kind: 'line', behavior: 'balloon' });
    expect(speechModeOf(doc, 'cena.s8')).toMatchObject({ kind: 'line', behavior: 'nvl' });
    expect(speechModeOf(doc, 'cena.s12').kind).toBe('none');
    const v0 = novelaVisual();
    expect(speechModeOf(createDoc(v0.project, v0.sections), 'cap1.s2').kind).toBe('v0');
  });
});

describe('comandos da fala (F5)', () => {
  it('texto da fala: só line.runs (e o ajuste medido), a família resolve, desfazer = igual', () => {
    const doc = vnDoc();
    const r = run(doc, setLineText, {
      slide: 'cena.s2',
      runs: [{ text: 'Olá, ' }, { text: 'mundo', bold: true }, { text: '' }],
      fits: { 'cena.s2': { fontScale: 0.85, lineSpaceReduction: 0.1 } },
    });
    expect(r.patches.every((p) => p.path.slice(0, 3).join('.') === 'slides.cena.s2.line')).toBe(true);
    expect(r.doc.slides['cena.s2']?.line?.runs).toEqual([{ text: 'Olá, ' }, { text: 'mundo', bold: true }]);
    expect(r.doc.slides['cena.s2']?.line?.fit).toEqual({ fontScale: 0.85, lineSpaceReduction: 0.1 });
    expect(f5Problems(r.doc)).toEqual([]);
    // o palco mostra a fala na vaga, com o corpo ajustado
    const slot = viewSlide(r.doc, 'cena.s2')?.objects.find((o) => o.id === 'layout:fala/2');
    expect(slot?.kind === 'shape' && slot.text?.fontScale).toBe(0.85);
    // `null` = cabe: o ajuste sai
    const r2 = run(r.doc, setLineText, { slide: 'cena.s2', runs: [{ text: 'Oi' }], fits: { 'cena.s2': null } });
    expect(r2.doc.slides['cena.s2']?.line?.fit).toBeUndefined();
    // passo de encenação: recusa explicando
    expect(() => run(doc, setLineText, { slide: 'cena.s4', runs: [{ text: 'x' }] })).toThrow(/passo de encenação/);
  });

  it('nome mostrado "???", página nova (NVL) e âncora — numa entrada; "???" continua nas Novas Falas', () => {
    const doc = vnDoc();
    let r = run(doc, setLineMeta, { slides: ['cena.s3'], name: '???' });
    expect(r.doc.slides['cena.s3']?.line?.name).toBe('???');
    expect(resolvedOf(r.doc, 'cena.s3')?.line?.name).toBe('???');
    // 5 Novas Falas seguidas mantêm o "???"
    let cur: SlideId = 'cena.s3';
    let d = r.doc;
    for (let k = 0; k < 5; k++) {
      const x = run(d, newLine, { after: cur });
      d = x.doc;
      cur = x.selection?.slide as SlideId;
      expect(d.slides[cur]?.line?.name).toBe('???');
    }
    r = run(d, setLineMeta, { slides: ['cena.s3'], name: null });
    expect(r.doc.slides['cena.s3']?.line?.name).toBeUndefined();
    const nvl = run(vnDoc(), setLineMeta, { slides: ['cena.s8'], clear: true });
    expect(nvl.doc.slides['cena.s8']?.line?.clear).toBe(true);
    expect(resolvedOf(nvl.doc, 'cena.s8')?.lines.map((l) => l.slide)).toEqual(['cena.s8']);
    expect(f5Problems(nvl.doc)).toEqual([]);
  });

  it('Falante numa fala da F5: só line.speaker (o lado volta ao do personagem); no balão a âncora vai ao sprite do novo falante', () => {
    const doc = vnWithImages();
    // o balão da Ana aponta para o sprite dela (Ana feliz do ep1); o do Beto é o 2º sprite
    expect(defaultAnchor(doc, 'cena.s6', 'ana')).toBe('cena.s1/2');
    expect(defaultAnchor(doc, 'cena.s6', 'beto')).toBe('cena.s1/3');
    const r = run(doc, setLineSpeaker, { slides: ['cena.s6'], character: 'beto' });
    expect(r.doc.slides['cena.s6']?.line).toMatchObject({ speaker: 'beto', anchor: 'cena.s1/3' });
    expect(r.patches.every((p) => p.path.slice(0, 3).join('.') === 'slides.cena.s6.line')).toBe(true);
    expect(f5Problems(r.doc)).toEqual([]);
    // ADV: o lado copiado da fala de cima sai (o novo falante usa o lado dele)
    const raw = doc.slides['cena.s2'] as Slide;
    const s2: Slide = { ...raw, line: { ...(raw.line as NonNullable<Slide['line']>), side: 'right' } };
    const d2: EditorDoc = { ...doc, slides: { ...doc.slides, 'cena.s2': s2 } };
    const r2 = run(d2, setLineSpeaker, { slides: ['cena.s2'], character: 'ana' });
    expect(r2.doc.slides['cena.s2']?.line).toMatchObject({ speaker: 'ana' });
    expect(r2.doc.slides['cena.s2']?.line?.side).toBeUndefined();
    // o mesmo falante = nada muda (nem o lado)
    const same = run(d2, setLineSpeaker, { slides: ['cena.s2'], character: 'beto' });
    expect(same.patches).toEqual([]);
    expect(ANA_IMAGES.icon).not.toBe(BETO_ICON);
  });

  it('Nova Fala depois de um PASSO mantém o falante de cima; "pôr uma fala" num passo', () => {
    const doc = vnDoc();
    const r = run(doc, newLine, { after: 'cena.s4' });
    const id = r.selection?.slide as SlideId;
    expect(r.doc.slides[id]?.inherits?.from).toBe('cena.s4');
    expect(r.doc.slides[id]?.line?.speaker).toBe('ana');
    expect(f5Problems(r.doc)).toEqual([]);
    const h = run(doc, addLineHere, { slide: 'cena.s4' });
    expect(h.doc.slides['cena.s4']?.line).toEqual({ runs: [], speaker: 'ana' });
    expect(f5Problems(h.doc)).toEqual([]);
  });
});

describe('colar do Modo Roteiro (lote)', () => {
  const SCRIPT = Array.from({ length: 30 }, (_, k) => `${k % 3 ? 'Ana' : 'Beto'}: fala número ${k + 1}`).join('\n');

  it('30 falas ADV: irmãs da MESMA base, na ordem, falantes certos, ≤ 600 bytes, 0 objetos, válidas, 1 entrada', () => {
    const doc = vnDoc();
    const out = paste(doc, 'cena.s3', SCRIPT);
    const ids = after(out.doc, 'cena.s3', 30);
    expect(ids.map((id) => lineText(out.doc.slides[id]!.line!))).toEqual(
      Array.from({ length: 30 }, (_, k) => `fala número ${k + 1}`),
    );
    expect(ids.map((id) => out.doc.slides[id]!.line!.speaker)).toEqual(
      Array.from({ length: 30 }, (_, k) => (k % 3 ? 'ana' : 'beto')),
    );
    for (const id of ids) {
      expect(out.doc.slides[id]?.inherits?.from).toBe('cena.s1');
      expect(out.doc.slides[id]?.objects).toEqual([]);
      expect(rawBytes(out.doc.slides[id]!)).toBeLessThanOrEqual(600);
    }
    expect(f5Problems(out.doc)).toEqual([]);
    // pelo store: UMA entrada; desfazer volta o documento igual
    const store = storeWith(doc);
    const st = store.getState();
    st.select({ slide: 'cena.s3', slides: ['cena.s3'], objects: [] });
    const before = store.getState().history.past.length;
    expect(st.dispatchBatch('Colar roteiro', out.steps)).toBe(true);
    expect(store.getState().history.past.length).toBe(before + 1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('fala vazia no começo recebe a 1ª do colar (não sobra fala vazia)', () => {
    const base = run(vnDoc(), newLine, { after: 'cena.s3' });
    const empty = base.selection?.slide as SlideId;
    expect(lineIsEmpty(base.doc, empty)).toBe(true);
    const out = paste(base.doc, empty, 'Ana: um\nBeto: dois', { fillFirst: true });
    expect(lineText(out.doc.slides[empty]!.line!)).toBe('um');
    expect(after(out.doc, empty, 1).map((id) => lineText(out.doc.slides[id]!.line!))).toEqual(['dois']);
  });

  it('página NVL: as falas coladas entram na página, na ordem da faixa; a seguinte da página continua nela', () => {
    const doc = vnDoc();
    const out = paste(doc, 'cena.s8', 'Ana: a\nBeto: b\nAna: c');
    const ids = after(out.doc, 'cena.s8', 3);
    expect(f5Problems(out.doc)).toEqual([]);
    // a cadeia: cada uma herda da anterior; a cena.s9 (que tinha página nova) herda da última
    expect(ids.map((id) => out.doc.slides[id]?.inherits?.from)).toEqual(['cena.s8', ids[0], ids[1]]);
    expect(out.doc.slides['cena.s9']?.inherits?.from).toBe(ids[2]);
    const page = resolvedOf(out.doc, ids[2] as SlideId)?.lines.map((l) => l.text);
    expect(page?.slice(-3)).toEqual(['a', 'b', 'c']);
  });

  it('balão: a âncora de cada fala colada é o sprite de quem fala', () => {
    const doc = vnWithImages();
    const out = paste(doc, 'cena.s6', 'Beto: oi\nAna: oi, Beto');
    const ids = after(out.doc, 'cena.s6', 2);
    expect(ids.map((id) => out.doc.slides[id]?.line?.anchor)).toEqual(['cena.s1/3', 'cena.s1/2']);
    expect(f5Problems(out.doc)).toEqual([]);
  });

  it('Fala v0 (sem layout): a caixa com o texto e a ênfase, a etiqueta com o nome, vinculadas e válidas', () => {
    const v0 = novelaVisual();
    const doc = createDoc(v0.project, v0.sections);
    const parse = parseScript({
      text: 'Ana: oi\nBeto: tudo bem?',
      html: '<p>Ana: <b>oi</b></p><p>Beto: tudo bem?</p>',
    });
    const plan = planPaste(parse, doc.project.characters);
    const r = runBatch(doc, pasteSteps(doc, plan, { after: 'cap1.s3' }), {
      selection: { slide: 'cap1.s3', slides: ['cap1.s3'], objects: [] },
      newUlid: seqUlid(),
      now: 0,
    });
    const ids = after(r.tx.doc, 'cap1.s3', 2);
    expect(f5Problems(r.tx.doc)).toEqual([]);
    const texts = ids.map((id) => {
      const s = viewSlide(r.tx.doc, id)!;
      const box = s.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
      const label = s.objects.find((o) => o.kind === 'shape' && o.text?.role === 'speaker');
      const t = (o: typeof box): string =>
        o?.kind === 'shape' ? (o.text?.paragraphs ?? []).flatMap((p) => p.runs.map((x) => x.text)).join('') : '';
      return [t(box), t(label)];
    });
    expect(texts).toEqual([
      ['oi', 'Ana'],
      ['tudo bem?', 'Beto'],
    ]);
    const box0 = viewSlide(r.tx.doc, ids[0] as SlideId)!.objects.find(
      (o) => o.kind === 'shape' && o.text?.role === 'dialogue',
    );
    expect(box0?.kind === 'shape' && box0.text?.paragraphs[0]?.runs[0]?.bold).toBe(true);
    for (const id of ids) expect(r.tx.doc.slides[id]?.inherits).toBeTruthy();
  });

  it('fillLine numa fala da F5: trechos, falante, nome escondido e expressão', () => {
    const doc = vnDoc();
    const r = run(doc, fillLine, {
      slide: 'cena.s2',
      line: { speaker: null, name: '???', expression: 'feliz', runs: [{ text: 'Quem é?' }] },
    });
    expect(r.doc.slides['cena.s2']?.line).toEqual({ runs: [{ text: 'Quem é?' }], name: '???', expression: 'feliz' });
  });
});

describe('critério (d): reestilizar o layout não regrava as falas', () => {
  it('20 falas de 2 personagens no "Novela visual"; a caixa do layout muda = só o project.json', () => {
    const vn = novelaVisualVn();
    const doc = createDoc(vn.project, vn.sections);
    const script = Array.from({ length: 20 }, (_, k) => `${k % 2 ? 'Beto' : 'Ana'}: fala ${k + 1}`).join('\n');
    const out = paste(doc, 'cap1.s3', script);
    const ids = after(out.doc, 'cap1.s3', 20);
    expect(ids).toHaveLength(20);
    expect(f5Problems(out.doc)).toEqual([]);
    const r = run(out.doc, patchLayoutObject, {
      layout: 'fala',
      id: 'layout:fala/1',
      patch: { fill: { type: 'solid', color: '#202060' } },
    });
    expect(changedSince(out.doc, r.doc)).toEqual({ project: true, sections: [], removed: [] });
    for (const id of ids) {
      const box = viewSlide(r.doc, id)?.objects.find((o) => o.id === 'layout:fala/1');
      expect(box?.kind === 'shape' && box.fill).toEqual({ type: 'solid', color: '#202060' });
    }
  });
});
