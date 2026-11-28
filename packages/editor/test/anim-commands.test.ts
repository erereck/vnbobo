// @vitest-environment node
/**
 * E10 — comandos de ANIMAÇÃO (`doc/commands/animation.ts`), puros: galeria (trocar) e Adicionar
 * Animação, Iniciar/Duração/Atraso relativo (os absolutos refeitos por `relayoutGroup`), Repetir,
 * Opções de Efeito (direção, Animar texto por letra), Mover Antes/Depois e arrastar, Remover e o
 * **Pincel de Animação** (1 entrada; no JANTAR real, cópia: 50 slides selecionados → o typewriter igual
 * nas caixas de fala SEMELHANTES, que têm 8 nomes diferentes). Cada comando: válido + integridade;
 * desfazer devolve igual.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Effect, Project, SectionFile, ShapeObject, Slide } from '@vnbobo/format';
import { forEachObject } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { afterAll, describe, expect, it } from 'vitest';
import { effectLabel, matchPreset } from '../src/animation/presets.ts';
import { flattenSequence, MAIN_SEQ, relativeDelays, spanFor } from '../src/animation/timing.ts';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  addAnimation,
  moveAnimations,
  paintAnimations,
  removeAnimations,
  reorderAnimations,
  setAnimationOptions,
  setAnimationTiming,
} from '../src/doc/commands/animation.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { findSimilar } from '../src/doc/similar.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { docProblems, syntheticDoc } from './doc-fixture.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const effects = (doc: EditorDoc, slide: string): Effect[] =>
  flattenSequence(viewSlide(doc, slide)?.timeline, MAIN_SEQ).map((f) => f.effect);

/** O projeto sintético com um slide de fala de 3 caixas de texto (c.s1), sem animação. */
function doc3(): EditorDoc {
  return produce(syntheticDoc(), (d) => {
    const box = (id: string, y: number, t: string): ShapeObject => ({
      id,
      name: `Caixa ${y}`,
      kind: 'shape',
      x: 40,
      y,
      w: 600,
      h: 60,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [{ runs: [{ text: t, font: 'Arial', size: 20, color: '#000000' }] }],
      },
    });
    const slide = d.slides['a.s7'] as Slide;
    d.slides['a.s7'] = {
      ...slide,
      objects: [...slide.objects, box('a.s7/10', 100, 'abcdefghij klmnopqrst uvwxyzab'), box('a.s7/11', 200, 'oi')],
    } as never;
  });
}

describe('galeria e Adicionar Animação', () => {
  it('num slide de fala: a 1ª animação começa Com o Anterior, a seguinte Após o Anterior (no fim do typewriter)', () => {
    let doc = doc3();
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'entr.typewriter' }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/11'], item: 'entr.fade', mode: 'add' }).doc;
    const [a, b] = effects(doc, 'a.s7');
    expect(a?.start).toBe('with');
    expect(b?.start).toBe('after');
    // 28 letras, 100 ms por letra, 10 % → a última começa em 270 ms e acaba em 370 ms
    expect(b?.delay).toBe(370);
    expect(effectLabel(a!)).toBe('Zoom (por letra)');
    expect(viewSlide(doc, 'a.s7')?.timeline?.main.map((g) => g.trigger)).toEqual(['auto']);
  });

  it('a galeria TROCA a animação do objeto mantendo o tempo; Adicionar acrescenta', () => {
    let doc = doc3();
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'entr.fade' }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/11'], item: 'entr.fade', mode: 'add' }).doc;
    doc = run(doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 0 }], delay: 300 }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'entr.flyIn' }).doc;
    const list = effects(doc, 'a.s7');
    expect(list.map((e) => matchPreset(e)?.preset.key)).toEqual(['entr.flyIn', 'entr.fade']);
    expect(list[0]?.delay).toBe(300); // Atraso mantido
    expect(list[1]?.delay).toBe(800); // após: 300 + 500
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'emph.spin', mode: 'add' }).doc;
    expect(effects(doc, 'a.s7')).toHaveLength(3);
  });

  it('Reproduzir só vale para áudio/vídeo (recusa); a seleção do painel troca no lugar', () => {
    const doc = doc3();
    expect(() =>
      runCommand(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'media.play' }, ctx()),
    ).toThrow(/áudio e vídeo/);
    const d1 = run(doc, addAnimation, {
      slide: 'a.s1',
      objects: [],
      item: 'entr.wipe',
      refs: [{ seq: -1, index: 1 }],
    }).doc;
    const list = effects(d1, 'a.s1');
    expect(matchPreset(list[1]!)?.preset.key).toBe('entr.wipe');
    expect(list[1]?.start).toBe('with'); // o Iniciar de antes
    expect(list[0]?.presetId).toBe(10); // o outro ficou
  });
});

describe('Intervalo e Opções de Efeito', () => {
  function seeded(): EditorDoc {
    let doc = doc3();
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'entr.fade' }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/11'], item: 'entr.flyIn', mode: 'add' }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/2'], item: 'exit.fade', mode: 'add' }).doc;
    return doc;
  }

  it('Duração do 1º empurra os "Após o Anterior" seguintes; Atraso é relativo', () => {
    let doc = seeded();
    expect(effects(doc, 'a.s7').map((e) => e.delay)).toEqual([0, 500, 1000]);
    doc = run(doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 0 }], duration: 2000 }).doc;
    expect(effects(doc, 'a.s7').map((e) => e.delay)).toEqual([0, 2000, 2500]);
    doc = run(doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 1 }], delay: 250 }).doc;
    expect(effects(doc, 'a.s7').map((e) => e.delay)).toEqual([0, 2250, 2750]);
    const s = viewSlide(doc, 'a.s7') as Slide;
    expect(relativeDelays(effects(doc, 'a.s7'), spanFor(s))).toEqual([0, 250, 0]);
    // o modelo do preset refaz os comportamentos (Esmaecer de 2 s)
    expect(matchPreset(effects(doc, 'a.s7')[0]!)?.params.dur).toBe(2000);
  });

  it('Com o Anterior junta ao aglomerado de antes; Ao Clicar abre grupo e avisa no slide de fala', () => {
    let doc = seeded();
    doc = run(doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 1 }], start: 'with' }).doc;
    expect(effects(doc, 'a.s7').map((e) => [e.start, e.delay])).toEqual([
      ['with', 0],
      ['with', 0],
      ['after', 500],
    ]);
    const r = run(doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 2 }], start: 'click' });
    expect(viewSlide(r.doc, 'a.s7')?.timeline?.main.map((g) => g.trigger)).toEqual(['auto', 'click']);
    expect(r.messages.join(' ')).toMatch(/slide de fala/);
    // e voltar a "Após o Anterior" junta de novo
    const back = run(r.doc, setAnimationTiming, { slide: 'a.s7', refs: [{ seq: -1, index: 2 }], start: 'after' }).doc;
    expect(viewSlide(back, 'a.s7')?.timeline?.main.map((g) => g.trigger)).toEqual(['auto']);
  });

  it('Repetir, Ida e volta, Suavizar (soma limitada a 1)', () => {
    let doc = seeded();
    doc = run(doc, setAnimationTiming, {
      slide: 'a.s7',
      refs: [{ seq: -1, index: 0 }],
      repeat: 'indefinite',
      autoReverse: true,
      accel: 0.7,
      decel: 0.7,
    }).doc;
    const e = effects(doc, 'a.s7')[0]!;
    expect([e.repeat, e.autoReverse, e.accel, e.decel]).toEqual(['indefinite', true, 0.7, expect.closeTo(0.3, 6)]);
    doc = run(doc, setAnimationTiming, {
      slide: 'a.s7',
      refs: [{ seq: -1, index: 0 }],
      repeat: null,
      autoReverse: false,
    }).doc;
    expect(effects(doc, 'a.s7')[0]?.repeat).toBeUndefined();
  });

  it('Opções de Efeito: direção do Voar, Animar texto por letra; opção que não vale recusa', () => {
    let doc = seeded();
    doc = run(doc, setAnimationOptions, { slide: 'a.s7', refs: [{ seq: -1, index: 1 }], subtype: 8 }).doc;
    const fly = effects(doc, 'a.s7')[1]!;
    expect(fly.presetSubtype).toBe(8);
    expect(matchPreset(fly)?.params.subtype).toBe(8);
    doc = run(doc, setAnimationOptions, {
      slide: 'a.s7',
      refs: [{ seq: -1, index: 0 }],
      iterate: { type: 'letter', interval: { fraction: 0.1 } },
    }).doc;
    // 28 letras × 50 ms (10 % de 500) → o 2º (após) começa em 27 × 50 + 500 = 1.850
    expect(effects(doc, 'a.s7').map((e) => e.delay)).toEqual([0, 1850, 2350]);
    expect(() =>
      runCommand(doc, setAnimationOptions, { slide: 'a.s7', refs: [{ seq: -1, index: 0 }], subtype: 4 }, ctx()),
    ).toThrow(/não vale/);
  });

  it('Mover Antes/Depois e arrastar mantêm o Iniciar de cada um', () => {
    let doc = seeded();
    doc = run(doc, moveAnimations, { slide: 'a.s7', refs: [{ seq: -1, index: 2 }], by: -1 }).doc;
    expect(effects(doc, 'a.s7').map((e) => e.target.object)).toEqual(['a.s7/10', 'a.s7/2', 'a.s7/11']);
    doc = run(doc, reorderAnimations, { slide: 'a.s7', refs: [{ seq: -1, index: 0 }], to: 2 }).doc;
    expect(effects(doc, 'a.s7').map((e) => e.target.object)).toEqual(['a.s7/2', 'a.s7/11', 'a.s7/10']);
    // o que era "Com o Anterior" na frente vira o 1º do grupo automático
    expect(effects(doc, 'a.s7').map((e) => e.start)).toEqual(['after', 'after', 'with']);
  });

  it('Remover: pela seleção do painel e todas de um objeto (galeria › Nenhuma); sem efeitos = sem timeline', () => {
    let doc = seeded();
    doc = run(doc, removeAnimations, { slide: 'a.s7', refs: [{ seq: -1, index: 1 }] }).doc;
    expect(effects(doc, 'a.s7')).toHaveLength(2);
    expect(effects(doc, 'a.s7').map((e) => e.delay)).toEqual([0, 500]);
    doc = run(doc, removeAnimations, { slide: 'a.s7', objects: ['a.s7/10', 'a.s7/2'] }).doc;
    expect(viewSlide(doc, 'a.s7')?.timeline).toBeUndefined();
  });

  it('Remover em VÁRIAS sequências interativas: a que esvazia sai e as refs seguintes continuam certas', () => {
    // a.s1 com 3 sequências interativas: [Som] (1 efeito), [Olá, Foto] (2) e [grupo] (1)
    const fx = (id: number, object: string, start: Effect['start']): Effect =>
      ({
        id,
        target: { object },
        class: 'entr',
        presetId: 1,
        start,
        delay: 0,
        behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
      }) as Effect;
    const doc = produce(syntheticDoc(), (d) => {
      const s = d.slides['a.s1'] as Slide;
      s.timeline = {
        ...s.timeline!,
        interactive: [
          { trigger: 'a.s1/14', groups: [{ trigger: 'click', effects: [fx(10, 'a.s1/13', 'click')] }] },
          {
            trigger: 'a.s1/30',
            groups: [{ trigger: 'click', effects: [fx(11, 'a.s1/11', 'click'), fx(12, 'a.s1/12', 'with')] }],
          },
          { trigger: 'a.s1/12', groups: [{ trigger: 'click', effects: [fx(13, 'a.s1/10', 'click')] }] },
        ],
      } as never;
    });
    const seqs = (d: EditorDoc): (number | undefined)[][] =>
      (viewSlide(d, 'a.s1')?.timeline?.interactive ?? []).map((q) =>
        q.groups.flatMap((g) => g.effects.map((e) => e.id)),
      );
    expect(seqs(doc)).toEqual([[10], [11, 12], [13]]);
    // a 1ª esvazia: a ref da 2ª ainda aponta para a 2ª (antes: recusa "Essa sequência… não existe mais")
    const a = run(doc, removeAnimations, {
      slide: 'a.s1',
      refs: [
        { seq: 0, index: 0 },
        { seq: 1, index: 0 },
      ],
    }).doc;
    expect(seqs(a)).toEqual([[12], [13]]);
    // e na outra ordem, e com o 2º efeito da 2ª (antes: saía o efeito da 3ª sequência)
    const b = run(doc, removeAnimations, {
      slide: 'a.s1',
      refs: [
        { seq: 1, index: 1 },
        { seq: 0, index: 0 },
      ],
    }).doc;
    expect(seqs(b)).toEqual([[11], [13]]);
    // a principal junto não mexe nas interativas
    const c = run(doc, removeAnimations, {
      slide: 'a.s1',
      refs: [
        { seq: 0, index: 0 },
        { seq: -1, index: 0 },
        { seq: 2, index: 0 },
      ],
    }).doc;
    expect(seqs(c)).toEqual([[11, 12]]);
    expect(effects(c, 'a.s1').map((e) => e.id)).toEqual([2]);
  });
});

describe('Pincel de Animação', () => {
  it('copia para outros objetos de vários slides numa entrada; a animação antiga do alvo sai', () => {
    let doc = doc3();
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/10'], item: 'entr.typewriter' }).doc;
    doc = run(doc, addAnimation, { slide: 'a.s7', objects: ['a.s7/11'], item: 'emph.spin', mode: 'add' }).doc;
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(doc, 'teste');
    const before = store.getState().history.past.length;
    expect(
      store.getState().dispatch(paintAnimations, {
        source: { slide: 'a.s7', object: 'a.s7/10' },
        targets: [
          { slide: 'a.s7', ids: ['a.s7/11', 'a.s7/10'] },
          { slide: 'a.s1', ids: ['a.s1/11', 'a.s1/30'] },
        ],
      }),
    ).toBe(true);
    const after = store.getState().doc!;
    expect(store.getState().history.past.length).toBe(before + 1);
    expect(docProblems(after)).toEqual([]);
    const s7 = effects(after, 'a.s7');
    expect(s7.map((e) => [e.target.object, effectLabel(e)])).toEqual([
      ['a.s7/10', 'Zoom (por letra)'],
      ['a.s7/11', 'Zoom (por letra)'],
    ]);
    // o alvo a.s1/11 tinha a 1ª animação do a.s1: saiu; o grupo click do a.s1 continua com o outro
    const s1 = effects(after, 'a.s1');
    expect(s1.filter((e) => e.target.object === 'a.s1/11').every((e) => e.iterate?.type === 'letter')).toBe(true);
    expect(s1.some((e) => e.target.object === 'a.s1/30')).toBe(true);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });
});

// ---------------------------------------------------------------------------
// JANTAR real (cópia): 50 slides, caixas de fala semelhantes com 8 nomes
// ---------------------------------------------------------------------------

const JANTAR = join(LOCAL_PROJECTS, 'jantar');
const HAS_JANTAR = existsSync(join(JANTAR, 'project.json'));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function jantarDoc(withRoles = false): EditorDoc {
  tmp = mkdtempSync(join(tmpdir(), 'vnbobo-e10-painter-'));
  cpSync(join(JANTAR, 'project.json'), join(tmp, 'project.json'));
  cpSync(join(JANTAR, 'chapters'), join(tmp, 'chapters'), { recursive: true });
  const d = tmp;
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(d, s.file), 'utf8')) as SectionFile),
  );
  // O JANTAR é REIMPORTADO com os papéis de fala (`text.role`, I01 da F5). `jantarDoc()` = o projeto SEM papel
  // (o "semelhante" acha as caixas pela GEOMETRIA, a regra 2: 798); `jantarDoc(true)` = como está no disco.
  if (!withRoles)
    for (const f of files)
      for (const s of f.slides)
        forEachObject(s.objects, (o) => {
          if (o.kind === 'shape' && (o.text?.role === 'dialogue' || o.text?.role === 'speaker')) delete o.text.role;
        });
  return createDoc(project, files);
}

describe.skipIf(!HAS_JANTAR)('JANTAR real (cópia): Pincel de Animação nos semelhantes', { timeout: 300_000 }, () => {
  it('typewriter numa caixa de fala → 50 slides selecionados = 1 entrada e o MESMO typewriter em todos', () => {
    const doc0 = jantarDoc();
    // a 1ª caixa de fala (x 220,8 · y 49,7 · w 518,4 pt) — achada pela geometria, como o E06
    let ref: { slide: string; id: string } | null = null;
    for (const [sid, s] of Object.entries(doc0.slides)) {
      const hit = s.objects.find(
        (o) =>
          o.kind === 'shape' && Math.abs(o.x - 220.8) <= 1 && Math.abs(o.y - 49.7) <= 1 && Math.abs(o.w - 518.4) <= 1,
      );
      if (hit) {
        ref = { slide: sid, id: hit.id };
        break;
      }
    }
    expect(ref).not.toBeNull();
    const all = findSimilar(doc0, ref!);
    expect(all.total).toBe(798);
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(doc0, 'jantar (cópia)');
    expect(
      store.getState().dispatch(addAnimation, { slide: ref!.slide, objects: [ref!.id], item: 'entr.typewriter' }),
    ).toBe(true);
    const doc = store.getState().doc!;
    // 50 slides "selecionados nas miniaturas": os primeiros com caixa de fala (fora o de origem)
    const slides = all.hits
      .map((h) => h.slide)
      .filter((s) => s !== ref!.slide)
      .slice(0, 50);
    const names = new Set<string>();
    const found = findSimilar(doc, ref!, { slides });
    for (const h of found.hits)
      for (const id of h.ids) names.add(viewSlide(doc, h.slide)!.objects.find((o) => o.id === id)!.name);
    const before = store.getState().history.past.length;
    const t0 = performance.now();
    expect(
      store
        .getState()
        .dispatch(paintAnimations, { source: { slide: ref!.slide, object: ref!.id }, targets: found.hits }),
    ).toBe(true);
    const ms = performance.now() - t0;
    expect(store.getState().history.past.length).toBe(before + 1);
    const after = store.getState().doc!;
    const source = effects(after, ref!.slide).filter((e) => e.target.object === ref!.id);
    let painted = 0;
    for (const h of found.hits) {
      for (const id of h.ids) {
        const got = effects(after, h.slide).filter((e) => e.target.object === id);
        expect(got.map((e) => ({ ...e, target: undefined, delay: undefined }))).toEqual(
          source.map((e) => ({ ...e, target: undefined, delay: undefined })),
        );
        painted++;
      }
    }
    const changed = Object.keys(after.slides).filter((id) => after.slides[id] !== doc.slides[id]);
    expect(docProblems(after)).toEqual([]);
    console.log(
      `[E10] JANTAR: Pincel de Animação em ${found.hits.length} slides → ${painted} caixas (${names.size} nomes diferentes), ` +
        `1 entrada, ${changed.length} slides mudaram, ${ms.toFixed(0)} ms`,
    );
    expect(found.hits.length).toBe(50);
    expect(names.size).toBeGreaterThan(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });
});
