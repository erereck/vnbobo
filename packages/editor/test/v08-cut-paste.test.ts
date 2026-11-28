/**
 * V08 — achado da aceitação (f) no Edge (`e2e/V08-salve.ts`): **recortar + colar um slide da F5 no MESMO projeto**
 * (o jeito do PowerPoint de MOVER um slide — o Erick levando o 1º slide do Ato III para o fim do capítulo).
 *
 * Antes: o pacote levava só o RESOLVIDO (a cópia congelada — PLANO_F5, V02 pedido 2) e o colar que devolve o MESMO ID
 * mantinha os IDs dos objetos — também os das vagas do layout (`layout:<id>/n`) e os herdados da base, que continuam
 * existindo lá: o projeto passava a ter "objeto duplicado" e **o Ctrl+B recusava gravar**; e o slide perdia o layout
 * (reestilizar no Slide Mestre não chegava mais nele).
 *
 * Agora: recortar leva também o CRU (`ClipPackage.raw`) e o colar no mesmo projeto = MOVER — o slide volta com o
 * layout e a herança (o mesmo palco; 0 objetos copiados) quando o layout e a base existem aqui; senão, a cópia
 * congelada com ID novo nos objetos que já existem. Copiar (sem recortar) continua colando o congelado.
 *
 * Correção final (verificação independente da V08): o MOVER vale também para a FAMÍLIA — o colar desfaz a promoção
 * que o recorte de uma base fez e aplica as regras do arrastar no lugar novo (página NVL/chat re-encadeada ou
 * recusada). A régua: recortar + colar depois de X = ARRASTAR para depois de X.
 */
import { forEachObject, type Project, type SectionFile, type Slide, type SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { cutSelection, pastePackage } from '../src/clipboard/actions.ts';
import { clipOf } from '../src/clipboard/state.ts';
import { CommandError } from '../src/doc/command.ts';
import { pasteSlides } from '../src/doc/commands/arrange.ts';
import { newSlideWithLayout } from '../src/doc/commands/layouts.ts';
import { moveSlides, setSlideNotes } from '../src/doc/commands/slides.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { resolvedOf } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { f5Problems, run, stageShape, strip, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'teste');
  return store;
}

const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });

/** Recorta os slides (foco nas miniaturas) e cola depois de `after`. */
async function move(store: EditorStore, ids: SlideId[], after: SlideId): Promise<void> {
  const env = envOf(store);
  store.getState().select({ slide: ids[0] as SlideId, slides: ids, objects: [] });
  store.getState().setView({ focus: 'slides' });
  const pkg = cutSelection(env);
  expect(pkg, 'recortar').toBeTruthy();
  for (const id of ids) expect(store.getState().doc!.slides[id], `${id} recortado`).toBeUndefined();
  store.getState().select({ slide: after, slides: [after], objects: [] });
  const out = await pastePackage(env, pkg!, clipOf(store));
  expect(out).toBeTruthy();
}

describe('V08 — recortar + colar um slide da F5 no mesmo projeto = MOVER', () => {
  it('o slide novo com layout (sem falas ainda) vai para o fim: volta com o layout, 0 objetos, e o projeto grava', async () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] });
    const store = storeWith(doc0);
    expect(store.getState().dispatch(newSlideWithLayout, { after: 'c.s2', layout: 'fala' })).toBe(true);
    const made = store.getState().selection.slide as SlideId;
    const stage = stageShape(store.getState().doc!, made);
    await move(store, [made], 'c.s7');
    const doc = store.getState().doc!;
    expect(strip(doc).at(-1)).toBe(made);
    const raw = doc.slides[made] as Slide;
    expect(raw.layout).toBe('fala');
    expect(raw.objects).toEqual([]);
    expect(stageShape(doc, made)).toBe(stage);
    expect(f5Problems(doc)).toEqual([]);
  });

  it('uma fala vinculada vai para outro lugar: volta VINCULADA (a mesma base), o mesmo palco', async () => {
    const store = storeWith(syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] }));
    const stage = stageShape(store.getState().doc!, 'c.s3');
    await move(store, ['c.s3'], 'c.s7');
    const doc = store.getState().doc!;
    expect(strip(doc).at(-1)).toBe('c.s3');
    const raw = doc.slides['c.s3'] as Slide;
    expect(raw.inherits?.from).toBe('c.s1');
    expect(raw.objects).toEqual([]);
    expect(stageShape(doc, 'c.s3')).toBe(stage);
    expect(f5Problems(doc)).toEqual([]);
  });

  it('a página NVL inteira (base + cadeia) recortada junto: volta inteira pelo cru, a cadeia e o palco iguais', async () => {
    const store = storeWith(syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] }));
    const page = ['c.s5', 'c.s6', 'c.s7'] as SlideId[];
    const before = page.map((id) => stageShape(store.getState().doc!, id));
    await move(store, page, 'c.s1');
    const doc = store.getState().doc!;
    expect(strip(doc).slice(1, 4)).toEqual(page);
    expect(doc.slides['c.s6']?.inherits?.from).toBe('c.s5');
    expect(doc.slides['c.s7']?.inherits?.from).toBe('c.s6');
    expect(page.map((id) => stageShape(doc, id))).toEqual(before);
    expect(f5Problems(doc)).toEqual([]);
  });

  it('sem o layout no destino: a cópia congelada, e os objetos que já existem aqui ganham ID novo (nada duplicado)', async () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] });
    const store = storeWith(doc0);
    store.getState().select({ slide: 'c.s3', slides: ['c.s3'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const stage = stageShape(store.getState().doc!, 'c.s3');
    const pkg = cutSelection(envOf(store))!;
    expect(pkg.raw?.[0]?.inherits?.from).toBe('c.s1');
    // o cru cita um layout que não existe aqui (o projeto de destino perdeu o layout): congelado
    const raw = pkg.raw!.map((r) => (r ? { ...r, layout: 'nao-existe' } : r));
    const r = run(store.getState().doc!, pasteSlides, { slides: pkg.slides!, raw, keepIds: true, after: 'c.s7' });
    const doc = r.doc;
    const copy = doc.slides['c.s3'] as Slide;
    expect(copy.inherits).toBeUndefined();
    expect(copy.layout).toBeUndefined();
    // os da base (c.s1/…) e as vagas do layout (layout:fala/…) com ID novo; o palco igual a menos dos IDs
    expect(copy.objects.length).toBeGreaterThan(0);
    expect(copy.objects.every((o) => o.id.startsWith('c.s3/'))).toBe(true);
    expect(stageShape(doc, 'c.s3')).toBe(stage);
    expect(f5Problems(doc)).toEqual([]);
  });

  it('copiar (sem recortar) continua colando o congelado, com IDs novos', async () => {
    const store = storeWith(syntheticLines({ scenes: [{ lines: 4 }] }));
    const env = envOf(store);
    store.getState().select({ slide: 'c.s3', slides: ['c.s3'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const { copySelection } = await import('../src/clipboard/actions.ts');
    const pkg = copySelection(env)!;
    expect(pkg.raw).toBeUndefined();
    await pastePackage(env, pkg, clipOf(store));
    const doc = store.getState().doc!;
    const id = store.getState().selection.slide as SlideId;
    expect(id).not.toBe('c.s3');
    expect(doc.slides[id]?.inherits).toBeUndefined();
    expect(f5Problems(doc)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Correção final da V08 (verificação independente, 2 majors): recortar + colar = MOVER também para a FAMÍLIA.
//
// 1. Recortar a BASE de uma cena sozinha promove um herdeiro (`promoteDependent`: ele fica com os objetos dela, com
//    os MESMOS IDs, e as irmãs herdam dele com compensações). Antes, o colar devolvia a base com IDs NOVOS nos objetos
//    e o `inherits.from` das falas de volta para ela: as sobrescritas/remoções das falas ficavam ÓRFÃS (o sprite da
//    pose voltava ao lugar da base) e o herdeiro continuava com uma cópia do cenário. Agora o colar DESFAZ a promoção
//    (`CutRestore`): a base volta com os objetos de antes e o herdeiro e as irmãs voltam a ser como eram.
// 2. O colar não aplicava as regras do arrastar (`moveSlides` → `rechainMoved`): uma fala de página NVL/chat colada
//    fora da página (ou no meio de outra) mostrava a página antiga no lugar novo. Agora re-encadeia ou recusa, como o
//    arrastar.
//
// A régua: recortar + colar depois de X = ARRASTAR para depois de X (o mesmo documento, ou os dois recusam).
// ---------------------------------------------------------------------------------------------------------------------

/** O palco resolvido COM os IDs (o mundo, os saves e o Morph casam por eles). */
function stageWithIds(doc: EditorDoc, id: SlideId): string {
  const r = resolvedOf(doc, id);
  return r ? JSON.stringify({ background: r.slide.background, objects: r.slide.objects }) : `sem resolver: ${id}`;
}

/**
 * Cena ADV de 5 falas (a 4ª com a pose de um sprite sobrescrita, a 3ª sem um sprite), uma página NVL de 5 (a 4ª com
 * a pose de um sprite), um chat de 4 e a 2ª conversa da mesma base ADV (depois de um corte que esconde um sprite da
 * base pelo ID — uma ação de MUNDO). Ordem: c.s1–c.s5 ADV, c.s6–c.s10 NVL, c.s11–c.s14 chat, c.s15 corte,
 * c.s16–c.s17 a 2ª conversa.
 */
function mixedDoc(): EditorDoc {
  const d0 = syntheticLines({
    scenes: [{ lines: 5 }, { lines: 5, kind: 'nvl' }, { lines: 4, kind: 'chat' }],
    secondTalk: 2,
  });
  const files = JSON.parse(JSON.stringify(sectionFiles(d0))) as SectionFile[];
  const sl = (id: string): Slide => (files[0] as SectionFile).slides.find((x) => x.id === id) as Slide;
  sl('c.s4').overrides = { 'c.s1/2': { x: 400, y: 50 } };
  sl('c.s3').removed = ['c.s1/3'];
  sl('c.s9').overrides = { 'c.s6/2': { x: 300 } };
  sl('c.s15').onEnter = [{ do: 'hide', targets: ['c.s1/4'] }];
  return createDoc(JSON.parse(JSON.stringify(d0.project)) as Project, files);
}

/** O arrastar equivalente a "colar depois de `after`" (a seção única `main`). */
function drag(doc: EditorDoc, ids: SlideId[], after: SlideId): EditorDoc | CommandError {
  const index = strip(doc).indexOf(after) + 1;
  try {
    return run(doc, moveSlides, { ids, to: { chapter: 'c', section: 'main', index } }, { slide: ids[0] as SlideId })
      .doc;
  } catch (e) {
    if (e instanceof CommandError) return e;
    throw e;
  }
}

/** Recorta `ids` e cola depois de `after`; devolve se o colar entrou e as mensagens do colar. */
async function cutPaste(
  store: EditorStore,
  ids: SlideId[],
  after: SlideId,
): Promise<{ ok: boolean; messages: string[] }> {
  const env = envOf(store);
  store.getState().select({ slide: ids[0] as SlideId, slides: ids, objects: [] });
  store.getState().setView({ focus: 'slides' });
  const pkg = cutSelection(env);
  expect(pkg, 'recortar').toBeTruthy();
  const seen = new Set(store.getState().messages.map((m) => m.id));
  store.getState().select({ slide: after, slides: [after], objects: [] });
  const out = await pastePackage(env, pkg!, clipOf(store));
  const messages = store
    .getState()
    .messages.filter((m) => !seen.has(m.id))
    .map((m) => m.text);
  return { ok: out.ok, messages };
}

describe('V08 (correção final) — recortar a BASE sozinha e colar = mover a cena inteira', () => {
  for (const after of ['c.s3', 'c.s5', 'c.s17'] as SlideId[]) {
    it(`base com falas que têm pose, remoção e uma ação de mundo pelo ID, colada depois de ${after}: TODOS os palcos iguais (com os IDs), 0 objeto fora da base, sem órfã`, async () => {
      const doc0 = mixedDoc();
      expect(f5Problems(doc0, { orphans: true })).toEqual([]);
      const ids = strip(doc0);
      const stages = new Map(ids.map((id) => [id, stageWithIds(doc0, id)] as const));
      const store = storeWith(doc0);
      const r = await cutPaste(store, ['c.s1'], after);
      expect(r.ok).toBe(true);
      const doc = store.getState().doc!;
      // o mesmo documento do arrastar (a ordem, as cadeias, os objetos, o projeto)
      const dragged = drag(doc0, ['c.s1'], after);
      expect(dragged).not.toBeInstanceOf(CommandError);
      expect(strip(doc)).toEqual(strip(dragged as EditorDoc));
      expect(doc.slides).toEqual((dragged as EditorDoc).slides);
      expect(doc.project).toEqual((dragged as EditorDoc).project);
      for (const id of ids) expect(stageWithIds(doc, id), id).toBe(stages.get(id));
      // a base com os objetos (os MESMOS IDs); as falas da cena e da 2ª conversa sem objeto próprio, herdando dela
      expect((doc.slides['c.s1'] as Slide).objects).toEqual((doc0.slides['c.s1'] as Slide).objects);
      for (const id of ['c.s2', 'c.s3', 'c.s4', 'c.s5', 'c.s16', 'c.s17']) {
        expect(doc.slides[id]?.inherits?.from, id).toBe('c.s1');
        expect(doc.slides[id]?.objects, id).toEqual([]);
      }
      expect(doc.slides['c.s4']?.overrides).toEqual({ 'c.s1/2': { x: 400, y: 50 } });
      expect(doc.slides['c.s3']?.removed).toEqual(['c.s1/3']);
      expect(f5Problems(doc, { orphans: true })).toEqual([]);
      expect(
        r.messages.some((m) => /voltaram a ser como antes/.test(m)),
        r.messages.join(' | '),
      ).toBe(true);
      // desfazer o colar e o recorte = o original
      store.getState().undo();
      store.getState().undo();
      expect(store.getState().doc!.slides).toEqual(doc0.slides);
      expect(store.getState().doc!.project).toEqual(doc0.project);
    });
  }

  it('a base com UMA fala recortada junto (as outras ficam): a família inteira volta, sem objeto duplicado', async () => {
    const doc0 = mixedDoc();
    const store = storeWith(doc0);
    expect((await cutPaste(store, ['c.s1', 'c.s3'], 'c.s5')).ok).toBe(true);
    const doc = store.getState().doc!;
    expect(doc.slides).toEqual((drag(doc0, ['c.s1', 'c.s3'], 'c.s5') as EditorDoc).slides);
    for (const id of strip(doc0)) expect(stageWithIds(doc, id), id).toBe(stageWithIds(doc0, id));
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
  });

  it('o herdeiro mudou DEPOIS do recorte: a promoção fica, as falas continuam nele (nenhuma órfã) e a barra explica', async () => {
    const doc0 = mixedDoc();
    const store = storeWith(doc0);
    const env = envOf(store);
    store.getState().select({ slide: 'c.s1', slides: ['c.s1'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pkg = cutSelection(env)!;
    const mid = store.getState().doc!;
    const heir = ['c.s2', 'c.s3', 'c.s4', 'c.s5'].find((id) => !mid.slides[id]?.inherits) as SlideId;
    expect(heir, 'um herdeiro').toBeTruthy();
    expect(store.getState().dispatch(setSlideNotes, { slide: heir, notes: 'mudou depois do recorte' })).toBe(true);
    const lines = strip(mid).filter((id) => mid.slides[id]?.inherits?.from === heir);
    expect(lines.length).toBeGreaterThan(3);
    const stages = new Map(strip(mid).map((id) => [id, stageWithIds(store.getState().doc!, id)] as const));
    store.getState().select({ slide: 'c.s17', slides: ['c.s17'], objects: [] });
    const seen = new Set(store.getState().messages.map((m) => m.id));
    expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
    const doc = store.getState().doc!;
    for (const id of lines) expect(doc.slides[id]?.inherits?.from, id).toBe(heir);
    for (const [id, s] of stages) expect(stageWithIds(doc, id), id).toBe(s);
    // a base colada é uma cena à parte: os objetos com ID novo (o herdeiro continua com os de antes)
    const heirIds = new Set<string>();
    forEachObject((doc.slides[heir] as Slide).objects, (o) => void heirIds.add(o.id));
    forEachObject((doc.slides['c.s1'] as Slide).objects, (o) => expect(heirIds.has(o.id), o.id).toBe(false));
    expect(f5Problems(doc, { orphans: true })).toEqual([]);
    const messages = store
      .getState()
      .messages.filter((m) => !seen.has(m.id))
      .map((m) => m.text);
    expect(
      messages.some((m) => /cena à parte/.test(m)),
      messages.join(' | '),
    ).toBe(true);
  });
});

/** Os parágrafos que a página NVL/chat resolvida mostra. */
function pageText(doc: EditorDoc, id: SlideId): string[] {
  const out: string[] = [];
  for (const o of resolvedOf(doc, id)?.slide.objects ?? []) {
    if (o.kind === 'shape' && o.text)
      for (const p of o.text.paragraphs) {
        const t = p.runs.map((x) => x.text).join('');
        if (t) out.push(t);
      }
  }
  return out;
}

describe('V08 (correção final) — recortar + colar uma fala de página NVL/chat segue as regras do arrastar', () => {
  const cases: [string, SlideId[], SlideId][] = [
    ['NVL do meio da página para fora dela (depois de uma fala ADV)', ['c.s8'], 'c.s2'],
    ['NVL do meio da página para o meio do chat', ['c.s8'], 'c.s12'],
    ['chat do meio para fora (para o fim)', ['c.s12'], 'c.s17'],
    ['chat do meio para o meio da página NVL', ['c.s12'], 'c.s7'],
    ['fala ADV para o meio da página NVL (fica com a base dela)', ['c.s3'], 'c.s7'],
    ['NVL para outro lugar da MESMA página', ['c.s7'], 'c.s9'],
    ['a página NVL inteira para o fim', ['c.s6', 'c.s7', 'c.s8', 'c.s9', 'c.s10'], 'c.s17'],
  ];
  for (const [label, ids, after] of cases) {
    it(`${label}: o mesmo documento do arrastar`, async () => {
      const doc0 = mixedDoc();
      const dragged = drag(doc0, ids, after);
      expect(dragged, 'o arrastar aceita').not.toBeInstanceOf(CommandError);
      const store = storeWith(doc0);
      expect((await cutPaste(store, ids, after)).ok).toBe(true);
      const doc = store.getState().doc!;
      expect(strip(doc)).toEqual(strip(dragged as EditorDoc));
      expect(doc.slides).toEqual((dragged as EditorDoc).slides);
      for (const id of strip(doc)) expect(pageText(doc, id), id).toEqual(pageText(dragged as EditorDoc, id));
      expect(f5Problems(doc, { orphans: true })).toEqual([]);
    });
  }

  it('a fala do meio da página NVL colada fora: começa página nova e a seguinte da página não mostra mais o parágrafo dela', async () => {
    const doc0 = mixedDoc();
    expect(pageText(doc0, 'c.s9').some((t) => /Cena 2, fala 3/.test(t))).toBe(true);
    const store = storeWith(doc0);
    await cutPaste(store, ['c.s8'], 'c.s2');
    const doc = store.getState().doc!;
    expect(doc.slides['c.s8']?.line?.clear).toBe(true);
    expect(doc.slides['c.s9']?.inherits?.from).toBe('c.s7');
    const page = pageText(doc, 'c.s8').filter((t) => /Cena 2, fala/.test(t));
    expect(page.length, page.join(' | ')).toBe(1);
    expect(page[0]).toMatch(/Cena 2, fala 3$/);
    expect(pageText(doc, 'c.s9').some((t) => /Cena 2, fala 3/.test(t))).toBe(false);
  });

  for (const [label, base, after] of [
    ['a base da página NVL', 'c.s6', 'c.s2'],
    ['a base do chat', 'c.s11', 'c.s17'],
  ] as [string, SlideId, SlideId][]) {
    it(`${label} colada fora da página: RECUSA como o arrastar (explica), e colar de volta no lugar = o original`, async () => {
      const doc0 = mixedDoc();
      expect(drag(doc0, [base], after)).toBeInstanceOf(CommandError);
      const store = storeWith(doc0);
      const env = envOf(store);
      store.getState().select({ slide: base, slides: [base], objects: [] });
      store.getState().setView({ focus: 'slides' });
      const pkg = cutSelection(env)!;
      const mid = store.getState().doc!;
      store.getState().select({ slide: after, slides: [after], objects: [] });
      expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(false);
      expect(store.getState().doc).toBe(mid);
      expect(store.getState().messages.at(-1)?.text).toMatch(/página[\s\S]*área de transferência/);
      // de volta no lugar de antes: o original
      const prev = strip(doc0)[strip(doc0).indexOf(base) - 1] as SlideId;
      store.getState().select({ slide: prev, slides: [prev], objects: [] });
      expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
      expect(store.getState().doc!.slides).toEqual(doc0.slides);
      expect(strip(store.getState().doc!)).toEqual(strip(doc0));
    });
  }
});

describe('V08 (correção final) — a matriz: cada slide recortado e colado = arrastado', () => {
  it('cada um dos 17 slides para 3 adiante e para 2 atrás: o mesmo documento do arrastar (ou os dois recusam); desfazer ×2 = o original', async () => {
    const doc0 = mixedDoc();
    const order = strip(doc0);
    let refused = 0;
    let moved = 0;
    for (const [i, id] of order.entries()) {
      for (const k of [i + 3, i - 2]) {
        const after = order[Math.max(0, Math.min(order.length - 1, k))] as SlideId;
        if (after === id) continue;
        const dragged = drag(doc0, [id], after);
        const store = storeWith(doc0);
        const r = await cutPaste(store, [id], after);
        if (dragged instanceof CommandError) {
          expect(r.ok, `${id} → depois de ${after}: o arrastar recusa (${dragged.message})`).toBe(false);
          refused++;
          continue;
        }
        expect(r.ok, `${id} → depois de ${after}: ${r.messages.join(' | ')}`).toBe(true);
        const doc = store.getState().doc!;
        expect(strip(doc), `${id} → ${after}`).toEqual(strip(dragged));
        expect(doc.slides, `${id} → ${after}`).toEqual(dragged.slides);
        expect(f5Problems(doc, { orphans: true }), `${id} → ${after}`).toEqual([]);
        store.getState().undo();
        store.getState().undo();
        expect(store.getState().doc!.slides, `${id} → ${after}: desfazer ×2`).toEqual(doc0.slides);
        moved++;
      }
    }
    expect(moved).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(0);
  });
});
