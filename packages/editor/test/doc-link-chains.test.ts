// @vitest-environment node
/**
 * V02 — correção final (verificador da W9): CADEIAS e PÁGINAS NVL/chat. "Sequência toda" numa cadeia
 * depois de um "Só nesta fala" no meio; o RABO de uma página longa que passaria de 64 saltos (Nova Fala
 * no meio, mover para dentro, Duplicar fala); excluir a fala que começa a página; Duplicar fala no meio
 * de uma página; mover uma fala ADV para o meio de uma página; "Daqui em diante" que para no passo de
 * movimento com pose própria; vagas que o resolvedor passaria por cima (cor do falante, lado); a frase
 * do alcance pelo caminho rápido (base com 200 dependentes) e a referência estável do visto. Fixtures
 * SINTÉTICAS (`doc-link-support.ts`); cada passo: formato + integridade + família resolvível.
 */
import { applyPatches, type Patch } from 'immer';
import type { Slide, SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { defineCommand, runCommand, type DocCommand } from '../src/doc/command.ts';
import { newStep } from '../src/doc/commands/link.ts';
import { deleteSlides, duplicateSlides, moveSlides } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { layoutSlideId, patchObject, resolvedOf, viewSlide, type EditScope } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { reachOf, reachText } from '../src/link/reach.ts';
import { installReachWatch } from '../src/link/reach-watch.ts';
import { depthOf, f5Problems, run, shown, stageShape, strip, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const s = (n: number): SlideId => `c.s${n}`;
const SPRITE = 'c.s1/2';

const patch = defineCommand<{ slide: string; id: string; p: Record<string, unknown>; scope: EditScope }>({
  id: 'test.patch',
  label: 'Mover',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, a.p, undefined, { scope: a.scope });
  },
});

/** As falas da página resolvida de `id` (slides de origem, na ordem). */
const page = (doc: EditorDoc, id: SlideId): SlideId[] => resolvedOf(doc, id)?.lines.map((l) => l.slide) ?? [];

/** Store com o aviso de alcance ligado; despacha e devolve a frase da barra (depois da microtarefa e do quadro). */
async function withBar<A>(doc: EditorDoc, slide: SlideId, cmd: DocCommand<A>, args: A) {
  const store = createEditorStore({ newUlid: seqUlid(), idle: null });
  store.getState().open(doc);
  installReachWatch(store);
  store.getState().select({ slide, slides: [slide], objects: [] });
  const ok = store.getState().dispatch(cmd, args);
  await Promise.resolve();
  await Promise.resolve();
  // a frase de uma edição do LAYOUT sai depois do quadro (`setTimeout` do reach-watch, W9)
  await new Promise((r) => setTimeout(r, 0));
  return { ok, doc: store.getState().doc as EditorDoc, text: store.getState().messages.at(-1)?.text ?? null, store };
}

describe('"Sequência toda" numa CADEIA depois de um "Só nesta fala" no meio', () => {
  it('NVL: a fala editada mostra o valor digitado; a do "Só nesta fala" fica com o dela e a barra lista', async () => {
    let doc = syntheticLines({ scenes: [{ lines: 8, kind: 'nvl' }] });
    const old = shown(doc, s(1), SPRITE, 'x');
    doc = run(doc, patch, { slide: s(2), id: SPRITE, p: { x: 200 }, scope: 'here' }).doc;
    expect(shown(doc, s(3), SPRITE, 'x')).toBe(old); // a compensação na seguinte
    const r = await withBar(doc, s(4), patch, { slide: s(4), id: SPRITE, p: { x: 300 }, scope: 'all' });
    expect(r.ok).toBe(true);
    const xs = strip(r.doc).map((id) => shown(r.doc, id, SPRITE, 'x'));
    expect(xs).toEqual([300, 200, 300, 300, 300, 300, 300, 300]);
    expect(r.text).toBe(
      'Mudou também 6 slides vinculados: slides 1, 3 e 5–8; o slide 2 tem valor próprio e ficou como estava (Ctrl+Z desfaz).',
    );
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
  });

  it('ADV com passo de movimento: "Só nesta fala" na fala de partida e "Sequência toda" depois do passo', () => {
    let doc = syntheticLines({ scenes: [{ lines: 6 }] });
    const ulid = seqUlid();
    let r = run(doc, newStep, { after: s(3) }, {}, ulid);
    const step = r.selection?.slide as SlideId;
    r = run(r.doc, newLine, { after: step, mode: 'linked' }, {}, ulid);
    const line = r.selection?.slide as SlideId;
    doc = r.doc;
    expect(doc.slides[line]?.inherits?.from).toBe(step);
    doc = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 200 }, scope: 'here' }).doc;
    doc = run(doc, patch, { slide: line, id: SPRITE, p: { x: 300 }, scope: 'all' }).doc;
    expect(shown(doc, line, SPRITE, 'x')).toBe(300);
    expect(shown(doc, step, SPRITE, 'x')).toBe(300);
    expect(shown(doc, s(3), SPRITE, 'x')).toBe(200); // valor próprio
    expect(shown(doc, s(1), SPRITE, 'x')).toBe(300);
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
  });

  it('objeto do layout com "Sequência toda" numa página NVL: a fala editada mostra o valor', () => {
    let doc = syntheticLines({ scenes: [{ lines: 6, kind: 'nvl' }] });
    const box = 'layout:nvl/1';
    doc = run(doc, patch, { slide: s(2), id: box, p: { y: 111 }, scope: 'here' }).doc;
    doc = run(doc, patch, { slide: s(4), id: box, p: { y: 222 }, scope: 'all' }).doc;
    expect(shown(doc, s(4), box, 'y')).toBe(222);
    expect(shown(doc, s(2), box, 'y')).toBe(111);
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
  });
});

describe('o RABO de uma página NVL longa nunca passa de 64 saltos', () => {
  it('página de 60: 8 Novas Falas depois da 56 — sempre resolvível, e a barra diz onde a página recomeçou', () => {
    let doc = syntheticLines({ scenes: [{ lines: 60, kind: 'nvl' }] });
    const ulid = seqUlid();
    let cur = s(56);
    const said: string[] = [];
    for (let i = 0; i < 8; i++) {
      const r = run(doc, newLine, { after: cur, mode: 'linked' }, {}, ulid);
      doc = r.doc;
      cur = r.selection?.slide as SlideId;
      said.push(...r.messages);
      expect(f5Problems(doc), `Enter ${i + 1}`).toEqual([]);
      expect(Math.max(...strip(doc).map((id) => depthOf(doc, id)))).toBeLessThanOrEqual(64);
    }
    expect(
      said.some((m) => /passou de 64 saltos: a fala do slide \d+ foi congelada e começa uma página nova/.test(m)),
    ).toBe(true);
    // a última fala ainda mostra o palco inteiro
    expect(viewSlide(doc, s(60))?.objects.length).toBe(viewSlide(doc, s(1))?.objects.length);
    // a página resolvida de cada fala segue a ordem da faixa
    const order = strip(doc);
    for (const id of order) {
      const p = page(doc, id);
      const at = p.map((x) => order.indexOf(x));
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(p.at(-1)).toBe(id);
    }
  });

  it('mover uma fala de outra página para o meio de uma página de 65: congela no mesmo comando', () => {
    const doc = syntheticLines({
      scenes: [
        { lines: 65, kind: 'nvl' },
        { lines: 3, kind: 'nvl' },
      ],
    });
    expect(depthOf(doc, s(65))).toBe(64);
    const r = run(doc, moveSlides, { ids: [s(67)], to: { chapter: 'c', section: 'main', index: 30 } });
    expect(f5Problems(r.doc)).toEqual([]);
    expect(r.messages.join(' ')).toMatch(/congelada e começa uma página nova/);
    expect(viewSlide(r.doc, s(65))?.objects.length).toBe(viewSlide(r.doc, s(1))?.objects.length);
  });

  it('Duplicar fala (Ctrl+D) no meio de uma página de 65: congela no mesmo comando', () => {
    const doc = syntheticLines({ scenes: [{ lines: 65, kind: 'nvl' }] });
    const r = run(doc, duplicateSlides, { ids: [s(30)] });
    expect(f5Problems(r.doc)).toEqual([]);
    expect(Math.max(...strip(r.doc).map((id) => depthOf(r.doc, id)))).toBeLessThanOrEqual(64);
  });
});

describe('excluir a fala que COMEÇA a página (line.clear)', () => {
  it('a seguinte passa a começar a página no lugar dela; a barra diz que a fala sai da página', async () => {
    const d0 = syntheticLines({ scenes: [{ lines: 8, kind: 'nvl' }] });
    const raw5 = d0.slides[s(5)] as Slide;
    const doc: EditorDoc = {
      ...d0,
      slides: {
        ...d0.slides,
        [s(5)]: { ...raw5, line: { ...(raw5.line as NonNullable<Slide['line']>), clear: true } },
      },
    };
    expect(page(doc, s(6))).toEqual([s(5), s(6)]);
    const r = await withBar(doc, s(5), deleteSlides, { ids: [s(5)] });
    expect(r.ok).toBe(true);
    expect(page(r.doc, s(6))).toEqual([s(6)]);
    expect(page(r.doc, s(8))).toEqual([s(6), s(7), s(8)]);
    expect(page(r.doc, s(4))).toEqual([s(1), s(2), s(3), s(4)]);
    expect(r.text).toMatch(/a fala excluída SAI da página NVL\/chat das seguintes \(a fala seguinte começa a página/);
    expect(r.text).not.toMatch(/mesmo palco/);
    expect(r.store.getState().history.past).toHaveLength(1);
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
  });

  it('excluir uma fala do MEIO da página: a página das seguintes perde só ela (e a barra diz)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 6, kind: 'nvl' }] });
    const r = run(doc, deleteSlides, { ids: [s(3)] });
    expect(page(r.doc, s(6))).toEqual([s(1), s(2), s(4), s(5), s(6)]);
    expect(r.messages.join(' ')).toMatch(/SAI da página/);
  });

  it('ADV: excluir a base continua dizendo "o mesmo palco"', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const shapes = [s(2), s(3), s(4)].map((id) => stageShape(doc, id));
    const r = run(doc, deleteSlides, { ids: [s(1)] });
    expect([s(2), s(3), s(4)].map((id) => stageShape(r.doc, id))).toEqual(shapes);
    expect(r.messages.join(' ')).toMatch(/continuam com o mesmo palco/);
  });
});

describe('Duplicar fala (Ctrl+D) no meio de uma página NVL/chat', () => {
  for (const kind of ['nvl', 'chat'] as const) {
    it(`${kind}: a cópia continua a página logo depois do original e a seguinte passa a herdar dela`, () => {
      const doc = syntheticLines({ scenes: [{ lines: 8, kind }] });
      const r = run(doc, duplicateSlides, { ids: [s(4)] });
      const copy = r.selection?.slide as SlideId;
      const order = strip(r.doc);
      expect(order.slice(0, 6)).toEqual([s(1), s(2), s(3), s(4), copy, s(5)]);
      expect(r.doc.slides[copy]?.inherits?.from).toBe(s(4));
      expect(r.doc.slides[s(5)]?.inherits?.from).toBe(copy);
      expect(page(r.doc, copy)).toEqual([s(1), s(2), s(3), s(4), copy]);
      expect(page(r.doc, s(5))).toEqual([s(1), s(2), s(3), s(4), copy, s(5)]);
      // a cópia tem a MESMA fala do original
      expect(resolvedOf(r.doc, copy)?.line?.text).toBe(resolvedOf(doc, s(4))?.line?.text);
      expect(r.messages.join(' ')).toMatch(/a cópia continua a página logo depois da original/);
      expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
      // desfazer = igual
      expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    });
  }

  it('a fala que COMEÇA a página (clear): a cópia continua a página dela (não começa outra)', () => {
    const d0 = syntheticLines({ scenes: [{ lines: 8, kind: 'nvl' }] });
    const raw4 = d0.slides[s(4)] as Slide;
    const doc: EditorDoc = {
      ...d0,
      slides: {
        ...d0.slides,
        [s(4)]: { ...raw4, line: { ...(raw4.line as NonNullable<Slide['line']>), clear: true } },
      },
    };
    const r = run(doc, duplicateSlides, { ids: [s(4)] });
    const copy = r.selection?.slide as SlideId;
    expect(r.doc.slides[copy]?.line?.clear).toBeUndefined();
    expect(page(r.doc, copy)).toEqual([s(4), copy]);
    expect(page(r.doc, s(6))).toEqual([s(4), copy, s(5), s(6)]);
  });

  it('duplicar VÁRIAS falas do meio de uma página de uma vez = recusa explicada; a página inteira passa', () => {
    const doc = syntheticLines({ scenes: [{ lines: 8, kind: 'nvl' }] });
    expect(() => run(doc, duplicateSlides, { ids: [s(4), s(6)] })).toThrow(/duplique uma fala por vez/);
    // uma só, levada para longe dela dentro da página: a mesma recusa
    expect(() => run(doc, duplicateSlides, { ids: [s(3)], to: { chapter: 'c', section: 'main', index: 6 } })).toThrow(
      /duplique uma fala por vez/,
    );
    const all = run(doc, duplicateSlides, { ids: strip(doc) });
    expect(f5Problems(all.doc, { orphans: true })).toEqual([]);
  });

  it('ADV: Ctrl+D de uma fala continua a irmã da mesma base (como antes)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const r = run(doc, duplicateSlides, { ids: [s(3)] });
    const copy = r.selection?.slide as SlideId;
    expect(r.doc.slides[copy]?.inherits?.from).toBe(s(1));
  });
});

describe('mover uma fala ADV para o meio de uma página NVL', () => {
  it('a base dela não muda (palco igual) e a barra diz que ela fica entre as falas sem fazer parte da página', () => {
    const doc = syntheticLines({ scenes: [{ lines: 6, kind: 'nvl' }, { lines: 4 }] });
    // c.s7 = base ADV; c.s9 = fala ADV (irmã)
    const before = stageShape(doc, s(9));
    const r = run(doc, moveSlides, { ids: [s(9)], to: { chapter: 'c', section: 'main', index: 3 } });
    expect(r.doc.slides[s(9)]?.inherits?.from).toBe(s(7));
    expect(stageShape(r.doc, s(9))).toBe(before);
    expect(page(r.doc, s(4))).toEqual([s(1), s(2), s(3), s(4)]);
    expect(r.messages.join(' ')).toMatch(/continua com a base de antes .* sem fazer parte dela/);
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
  });
});

describe('"Daqui em diante" PARA no passo de movimento com pose própria', () => {
  it('o passo e o que vem dele ficam; a barra lista o passo', async () => {
    let doc = syntheticLines({ scenes: [{ lines: 8 }] });
    const ulid = seqUlid();
    const st = run(doc, newStep, { after: s(5) }, {}, ulid);
    const step = st.selection?.slide as SlideId;
    doc = st.doc;
    // a pose do passo (o Morph anda até ela)
    doc = run(doc, patch, { slide: step, id: SPRITE, p: { x: 500 }, scope: 'here' }).doc;
    const r = await withBar(doc, s(3), patch, { slide: s(3), id: SPRITE, p: { x: 77 }, scope: 'forward' });
    for (const n of [3, 4, 5, 6, 7, 8]) expect(shown(r.doc, s(n), SPRITE, 'x'), `fala ${n}`).toBe(77);
    expect(shown(r.doc, step, SPRITE, 'x')).toBe(500);
    expect(r.text).toMatch(/tem valor próprio e ficou como estava/);
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
  });

  it('numa VAGA do layout (some no passo) o trecho não para', () => {
    let doc = syntheticLines({ scenes: [{ lines: 8 }] });
    const ulid = seqUlid();
    const st = run(doc, newStep, { after: s(5) }, {}, ulid);
    doc = st.doc;
    const box = 'layout:fala/1';
    doc = run(doc, patch, { slide: st.selection?.slide as SlideId, id: box, p: { y: 400 }, scope: 'here' }).doc;
    doc = run(doc, patch, { slide: s(3), id: box, p: { y: 220 }, scope: 'forward' }).doc;
    for (const n of [3, 4, 5, 6, 7, 8]) expect(shown(doc, s(n), box, 'y'), `fala ${n}`).toBe(220);
  });
});

describe('vagas que o resolvedor passaria por cima: recusa com o porquê (nada ignorado em silêncio)', () => {
  it('a cor do nome e do ▶ vem do falante; o retrato do outro lado some sozinho', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    for (const id of ['layout:fala/3', 'layout:fala/6']) {
      for (const scope of ['here', 'forward', 'all'] as const) {
        expect(() =>
          run(doc, patch, { slide: s(2), id, p: { fill: { type: 'solid', color: '#00FF00' } }, scope }),
        ).toThrow(/vem da cor de/);
      }
      // no modelo de todas as falas (o Slide Mestre) pode
      const ok = run(doc, patch, {
        slide: s(2),
        id,
        p: { fill: { type: 'solid', color: '#00FF00' } },
        scope: 'layout',
      });
      expect(ok.doc).not.toBe(doc);
    }
    // c.s2 fala o Beto (lado direito): o retrato da esquerda some sozinho
    expect(shown(doc, s(2), 'layout:fala/4', 'hidden')).toBe(true);
    expect(() => run(doc, patch, { slide: s(2), id: 'layout:fala/4', p: { hidden: false }, scope: 'here' })).toThrow(
      /some sozinha nesta fala: a vaga é do lado esquerdo/,
    );
    // o contorno da caixa: a COR vem do falante, a espessura vale
    const line = viewSlide(doc, s(2))?.objects.find((o) => o.id === 'layout:fala/1') as unknown as {
      line?: Record<string, unknown>;
    };
    const thick = run(doc, patch, {
      slide: s(2),
      id: 'layout:fala/1',
      p: { line: { ...(line.line ?? {}), width: 9 } },
      scope: 'here',
    });
    expect(thick.doc).not.toBe(doc);
  });

  it('"Todas as falas com o layout X" com valor próprio na fala: a barra diz por que esta não mudou', async () => {
    let doc = syntheticLines({ scenes: [{ lines: 4 }] });
    doc = run(doc, patch, { slide: s(3), id: 'layout:fala/2', p: { rot: 27 }, scope: 'here' }).doc;
    const r = await withBar(doc, s(3), patch, { slide: s(3), id: 'layout:fala/2', p: { rot: 30 }, scope: 'layout' });
    expect(r.ok).toBe(true);
    expect(shown(r.doc, s(3), 'layout:fala/2', 'rot')).toBe(27);
    expect(shown(r.doc, s(2), 'layout:fala/2', 'rot')).toBe(30);
    expect(r.text).toMatch(/esta fala não mudou: ela \(ou uma fala de cima\) tem valor próprio/);
    expect(viewSlide(r.doc, layoutSlideId('fala'))).toBeTruthy();
  });
});

describe('desempenho da frase do alcance e do visto (base com 200 dependentes)', () => {
  const doc = syntheticLines({ scenes: [{ lines: 201 }, { lines: 201 }], objects: 20 });
  const base = s(202);
  const obj = `${base}/3`;

  it('caminho rápido = resolvido; "Só nesta fala" não troca a referência do visto das 200', () => {
    for (const id of strip(doc)) viewSlide(doc, id);
    for (const scope of ['all', 'here', 'forward'] as const) {
      const r = runCommand(
        doc,
        patch,
        { slide: base, id: obj, p: { x: 333 }, scope },
        {
          selection: EMPTY_SELECTION,
          newUlid: seqUlid(),
          now: 0,
        },
      );
      const fast = reachOf(doc, r.doc, r.patches as Patch[], base);
      const full = reachOf(doc, r.doc, r.patches as Patch[], base, { full: true });
      expect(fast).toEqual(full);
      const text = reachText(r.doc, fast as NonNullable<typeof fast>);
      if (scope === 'here') {
        expect(text).toBe('Só nesta fala: os 200 slides que herdam deste continuam como estavam.');
        // o cru das 200 mudou (compensação), o palco não: a miniatura (memo pelo slide) não remonta
        for (const id of [s(203), s(250), s(402)]) expect(viewSlide(r.doc, id)).toBe(viewSlide(doc, id));
      } else {
        expect(text).toBe('Mudou também 200 slides vinculados: slides 203–402 (Ctrl+Z desfaz).');
        expect(viewSlide(r.doc, s(203))).not.toBe(viewSlide(doc, s(203)));
      }
    }
  });

  it('a frase sai em poucos ms (sem resolver as 200 duas vezes)', () => {
    const times: number[] = [];
    for (let i = 0; i < 9; i++) {
      const r = runCommand(
        doc,
        patch,
        { slide: base, id: obj, p: { x: 400 + i }, scope: i % 2 ? 'here' : 'all' },
        {
          selection: EMPTY_SELECTION,
          newUlid: seqUlid(),
          now: 0,
        },
      );
      const t0 = performance.now();
      reachOf(doc, r.doc, r.patches as Patch[], base);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    console.log(`[V02] frase do alcance, base com 200 dependentes: mediana ${(times[4] as number).toFixed(2)} ms`);
    // medido ~1 ms (era ~20 ms resolvendo o antes e o depois das 200); folga para o portão global
    expect(times[4]).toBeLessThan(10);
  });
});
