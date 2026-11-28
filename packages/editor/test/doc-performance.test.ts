// @vitest-environment node
/**
 * Desempenho do núcleo no SUB TESTE() real (cópia dos JSON; `skipIf`) — critérios do E01
 * (PLANO_F4): comando comum e desfazer ≤ 50 ms (p95 em 200); 1.000 slides ocultar/excluir
 * < 100 ms; 1ª exclusão com links < 100 ms DEPOIS do aquecimento; transação de 300 prévias;
 * custo do aviso de links relativos por comando.
 *
 * No PORTÃO os `expect` olham o tempo de CPU do processo (`process.cpuUsage`) com limites folgados:
 * o relógio mede também a espera pela CPU quando outros agentes disputam a máquina (revisão do
 * E01: 803 ms de relógio contra 62 ms de CPU). As METAS do plano (50/100 ms, máquina ociosa) valem
 * no relógio com `VNBOBO_E01_PERF=1` (rodada de desempenho à parte). Os números medidos (relógio e
 * CPU) vão para o console e para o CONTRACT.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { forEachAction, type Project, type SectionFile, type SlideId } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import {
  duplicateObjects,
  renameObject,
  reorderObjects,
  setObjectsHidden,
  transformObjects,
} from '../src/doc/commands/objects.ts';
import {
  deleteSlides,
  duplicateSlides,
  moveSlides,
  newSlide,
  setSlideNotes,
  setSlidesHidden,
} from '../src/doc/commands/slides.ts';
import { createDoc, orderedSlideIds, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { countRefs, createRefsWarmer, incomingSlideRefs, isRefsWarm, relativeLinkChanges } from '../src/doc/refs.ts';
import { walkObjects } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

/** `VNBOBO_E01_PERF=1`: confere as METAS do plano no RELÓGIO (máquina ociosa; fora do portão). */
const PERF = process.env['VNBOBO_E01_PERF'] === '1';
// Limite de TEMPO de cada teste abaixo (600 s; não é a medida): ~5–20 s com a máquina livre; no
// portão, com os 45 arquivos do editor juntos e outros agentes disputando a CPU, passou dos 120 s
// (14/10, 15h).
const SUB_REAL = join(LOCAL_PROJECTS, 'subteste');
const HAS_SUB = existsSync(join(SUB_REAL, 'project.json'));
let dir: string | null = null;
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function subDoc(): EditorDoc {
  if (!dir) {
    dir = mkdtempSync(join(tmpdir(), 'vnbobo-e01-perf-'));
    cpSync(join(SUB_REAL, 'project.json'), join(dir, 'project.json'));
    cpSync(join(SUB_REAL, 'chapters'), join(dir, 'chapters'), { recursive: true });
  }
  const d = dir;
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(d, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

const p95 = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0;
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const time = (f: () => unknown): number => {
  const t = performance.now();
  f();
  return performance.now() - t;
};
/** Tempo de CPU do processo (ms) — menos sensível à máquina disputada (outros agentes, paginação). */
const cpuNow = (): number => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};
/** Relógio e CPU de uma chamada. */
const both = (f: () => unknown): { wall: number; cpu: number } => {
  const c = cpuNow();
  const wall = time(f);
  return { wall, cpu: cpuNow() - c };
};

describe.skipIf(!HAS_SUB)('desempenho do núcleo no SUB (2.473 slides, cópia)', () => {
  it('comando comum ≤ 50 ms e desfazer ≤ 50 ms (p95 em 200 comandos, com o aviso de links relativos)', () => {
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(subDoc());
    const st = () => store.getState();
    const doc = st().doc!;
    const ids = orderedSlideIds(doc.project);
    // slides com objetos (o palco de verdade): um a cada ~12
    const withObjects = ids.filter((id) => doc.slides[id]!.objects.length > 3).filter((_, i) => i % 12 === 0);
    const cmds: number[] = [];
    const undos: number[] = [];
    const cmdsCpu: number[] = [];
    const undosCpu: number[] = [];
    const notices: number[] = [];
    for (let i = 0; i < 200; i++) {
      const slide = withObjects[i % withObjects.length] as SlideId;
      const objs: string[] = [];
      walkObjects(st().doc!, slide, (o) => void objs.push(o.id));
      const obj = objs[i % objs.length] as string;
      const kind = i % 10;
      const run = (): boolean => {
        switch (kind) {
          case 0:
            return st().dispatch(newSlide, { after: slide });
          case 1:
            return st().dispatch(duplicateSlides, { ids: [slide] });
          case 2:
            return st().dispatch(setSlidesHidden, { ids: [slide], hidden: !st().doc!.slides[slide]!.hidden });
          case 3: {
            const p = placeOf(st().doc!.project, slide)!;
            return st().dispatch(moveSlides, {
              ids: [slide],
              to: { chapter: p.chapter, section: p.section, index: 0 },
            });
          }
          case 4:
            return st().dispatch(setSlideNotes, { slide, notes: `n${i}` });
          case 5:
            return st().dispatch(transformObjects, { slide, items: [{ id: obj, x: 10 + i, y: 20 }] });
          case 6:
            return st().dispatch(renameObject, { slide, id: obj, name: `o${i}` });
          case 7:
            return st().dispatch(setObjectsHidden, { slide, ids: [obj], hidden: true });
          case 8:
            return st().dispatch(duplicateObjects, { slide, ids: [obj] });
          default:
            return st().dispatch(reorderObjects, { slide, ids: [obj], op: 'front' });
        }
      };
      let ok = false;
      const before = st().doc!;
      const c = both(() => (ok = run()));
      cmds.push(c.wall);
      cmdsCpu.push(c.cpu);
      if (!ok) continue;
      // o que o aviso de links relativos custou dentro do comando (memoizado, como no dispatch)
      const after = st().doc!;
      notices.push(time(() => relativeLinkChanges(before, after)));
      const u = both(() => st().undo());
      undos.push(u.wall);
      undosCpu.push(u.cpu);
    }
    console.log(
      `[editor] SUB, 200 comandos comuns: comando p95 ${p95(cmds).toFixed(1)} ms relógio / ${p95(cmdsCpu).toFixed(1)} ms CPU (mediana ${median(cmds).toFixed(1)} / ${median(cmdsCpu).toFixed(1)}); desfazer p95 ${p95(undos).toFixed(1)} / ${p95(undosCpu).toFixed(1)} ms; aviso de links relativos dentro do comando p95 ${p95(notices).toFixed(1)} ms`,
    );
    expect(undos.length).toBeGreaterThan(150);
    // portão: CPU com folga (a granularidade do relógio de CPU no Windows é ~16 ms)
    expect(p95(cmdsCpu)).toBeLessThan(150);
    expect(p95(undosCpu)).toBeLessThan(150);
    if (PERF) {
      expect(p95(cmds)).toBeLessThanOrEqual(50); // meta do plano
      expect(p95(undos)).toBeLessThanOrEqual(50);
    }
  }, 600_000);

  it('1.000 slides: ocultar e excluir < 100 ms (mediana de 3)', () => {
    const hides: { wall: number; cpu: number }[] = [];
    const dels: { wall: number; cpu: number }[] = [];
    const notice: number[] = [];
    for (let k = 0; k < 3; k++) {
      const store = createEditorStore({ newUlid: seqUlid(), idle: null });
      store.getState().open(subDoc());
      const st = () => store.getState();
      const ep1 = st().doc!.project.chapters.find((c) => c.id === 'ep1')!;
      const ids = ep1.sections.flatMap((s) => s.slides).slice(1, 1001);
      const before = st().doc!;
      hides.push(both(() => st().dispatch(setSlidesHidden, { ids, hidden: true })));
      notice.push(time(() => relativeLinkChanges(before, st().doc!)));
      st().undo();
      dels.push(both(() => st().dispatch(deleteSlides, { ids })));
    }
    const m = (xs: { wall: number; cpu: number }[]) =>
      `${median(xs.map((x) => x.wall)).toFixed(0)} ms relógio / ${median(xs.map((x) => x.cpu)).toFixed(0)} ms CPU`;
    console.log(
      `[editor] SUB 1.000 slides (mediana de 3): ocultar ${m(hides)}, excluir ${m(dels)}; aviso de links relativos no ocultar ${median(notice).toFixed(0)} ms`,
    );
    expect(median(hides.map((x) => x.cpu))).toBeLessThan(400);
    expect(median(dels.map((x) => x.cpu))).toBeLessThan(400);
    if (PERF) {
      expect(median(hides.map((x) => x.wall))).toBeLessThan(100); // meta do plano
      expect(median(dels.map((x) => x.wall))).toBeLessThan(100);
    }
  }, 600_000);

  it('1ª exclusão com links < 100 ms depois do AQUECIMENTO em fatias (frio × aquecido)', () => {
    const doc0 = subDoc();
    // um slide que outros slides citam (links de verdade)
    const all = new Set(orderedSlideIds(doc0.project));
    const incoming = incomingSlideRefs(doc0, all);
    const target = [...incoming.entries()].sort((a, b) => b[1].length - a[1].length)[0]![0];
    const links = countRefs(incomingSlideRefs(doc0, new Set([target]), new Set([target])));
    // frio: documento recém-lido, sem índice
    const cold = createEditorStore({ newUlid: seqUlid(), idle: null });
    cold.getState().open(subDoc());
    const tCold = time(() => cold.getState().dispatch(deleteSlides, { ids: [target], references: 'retarget' }));
    // aquecido: o agendador ocioso roda as fatias (8 ms cada) até terminar
    const queue: (() => void)[] = [];
    const store = createEditorStore({
      newUlid: seqUlid(),
      idle: (cb) => {
        queue.push(() => cb({ timeRemaining: () => 16 }));
        return () => undefined;
      },
    });
    store.getState().open(subDoc());
    let slices = 0;
    const tWarm = time(() => {
      while (queue.length) {
        queue.shift()!();
        slices++;
      }
    });
    expect(store.getState().refsReady()).toBe(true);
    const del = both(() => store.getState().dispatch(deleteSlides, { ids: [target], references: 'retarget' }));
    console.log(
      `[editor] SUB exclusão com ${links} links: fria ${tCold.toFixed(0)} ms; aquecimento ${tWarm.toFixed(0)} ms em ${slices} fatias; 1ª exclusão depois do aquecimento ${del.wall.toFixed(1)} ms relógio / ${del.cpu.toFixed(1)} ms CPU`,
    );
    expect(links).toBeGreaterThan(0);
    expect(del.cpu).toBeLessThan(300);
    if (PERF) expect(del.wall).toBeLessThan(100); // meta do plano
  }, 600_000);

  it('transação com 300 prévias num slide grande + commit = 1 entrada; cancel = intacto', () => {
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(subDoc());
    const st = () => store.getState();
    const doc = st().doc!;
    const big = orderedSlideIds(doc.project).reduce((a, b) =>
      doc.slides[b]!.objects.length > doc.slides[a]!.objects.length ? b : a,
    );
    const objs: string[] = [];
    walkObjects(doc, big, (o) => void objs.push(o.id));
    const top = doc.slides[big]!.objects[0]!.id;
    const tx = st().begin('Arrastar');
    const times: number[] = [];
    const cpu0 = cpuNow();
    for (let i = 0; i < 300; i++)
      times.push(time(() => tx.preview(transformObjects, { slide: big, items: [{ id: top, x: i, y: i }] })));
    const cpuPerPreview = (cpuNow() - cpu0) / 300;
    const tCommit = time(() => tx.commit());
    expect(st().history.past).toHaveLength(1);
    const tx2 = st().begin('Cancelar');
    for (let i = 0; i < 300; i++) tx2.preview(transformObjects, { slide: big, items: [{ id: top, x: -i }] });
    const before = st().history.past.length;
    const shown = st().doc;
    tx2.cancel();
    expect(st().doc).not.toBe(shown);
    expect(st().history.past).toHaveLength(before);
    console.log(
      `[editor] SUB transação no slide de ${objs.length} objetos: prévia p95 ${p95(times).toFixed(2)} ms relógio / ${cpuPerPreview.toFixed(2)} ms CPU (média); commit de 300 prévias ${tCommit.toFixed(1)} ms`,
    );
    expect(cpuPerPreview).toBeLessThan(50);
    if (PERF) expect(p95(times)).toBeLessThan(50);
  }, 600_000);

  it('aviso de links relativos: custo por comando que muda a sequência (Ctrl+M antes de um "voltar" com prev)', () => {
    const doc = subDoc();
    // um slide com "Slide anterior" explícito num botão: inserir logo antes dele
    let withPrev: SlideId | null = null;
    for (const id of orderedSlideIds(doc.project)) {
      forEachAction(doc.slides[id]!, (a, site) => {
        if (!withPrev && a.do === 'prev' && site.where === 'object.click') withPrev = id;
      });
      if (withPrev) break;
    }
    expect(withPrev).not.toBeNull();
    const p = placeOf(doc.project, withPrev!)!;
    const before = doc.project.chapters[p.ci]!.sections.flatMap((s) => s.slides)[p.number - 2] as SlideId;
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(doc);
    store.getState().select({ slide: before, slides: [before] });
    // 1ª vez (links relativos frios) e depois (memoizados)
    const t1 = time(() => store.getState().dispatch(newSlide, {}));
    const msg = store.getState().messages.at(-1);
    store.getState().undo();
    const after = (() => {
      store.getState().dispatch(newSlide, {});
      return store.getState().doc!;
    })();
    store.getState().undo();
    const pure = both(() => relativeLinkChanges(store.getState().doc!, after));
    const tPure = pure.wall;
    console.log(
      `[editor] SUB Ctrl+M antes de um "voltar" (prev): comando + aviso ${t1.toFixed(1)} ms (1ª vez); relativeLinkChanges memoizado ${tPure.toFixed(1)} ms; aviso: ${msg?.text ?? '(nenhum)'}`,
    );
    expect(msg?.action?.label).toBe('Fixar destino antigo');
    expect(pure.cpu).toBeLessThan(50);
    if (PERF) expect(tPure).toBeLessThan(50);
  }, 600_000);

  it('o aquecedor no SUB: fatias de ≤ 8 ms, nada além de refsOf/links', () => {
    const doc = subDoc();
    const queue: ((d: { timeRemaining(): number }) => void)[] = [];
    const warmer = createRefsWarmer((cb) => {
      queue.push(cb);
      return () => undefined;
    });
    warmer.touch(doc);
    const slices: number[] = [];
    const cpu0 = cpuNow();
    while (queue.length) slices.push(time(() => queue.shift()!({ timeRemaining: () => 50 })));
    const cpuPerSlice = (cpuNow() - cpu0) / Math.max(1, slices.length);
    console.log(
      `[editor] SUB aquecimento: ${slices.length} fatias, máx ${Math.max(...slices).toFixed(1)} ms, total ${slices.reduce((a, b) => a + b, 0).toFixed(0)} ms relógio; CPU média por fatia ${cpuPerSlice.toFixed(1)} ms`,
    );
    expect(isRefsWarm(doc)).toBe(true);
    expect(cpuPerSlice).toBeLessThan(30);
    if (PERF) expect(median(slices)).toBeLessThan(30);
  }, 600_000);
});
