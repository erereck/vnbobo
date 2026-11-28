// @vitest-environment node
/**
 * V02 — NOVA FALA E HERANÇA NO EDITOR (docs/PLANO_F5.md, critérios de pronto a–h): Nova Fala vinculada
 * ("o que você vê em cima"), alcances no RESOLVIDO, "???" que continua, páginas NVL que seguem a faixa,
 * Desvincular, excluir a base com dependentes, o caminho SEM layout (JANTAR real, cópia, `skipIf`),
 * animação e texto num vinculado. Depois de cada comando que toca vínculo: formato + seções com
 * `{ f5: 'accept' }` + integridade + família resolvível (PLANO_F5 §1.5); desfazer = `toEqual`.
 * Fixtures SINTÉTICAS (`vn` e o gerador de `doc-link-support.ts`).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyPatches } from 'immer';
import {
  hasF5Fields,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { defineCommand } from '../src/doc/command.ts';
import { addAnimation } from '../src/doc/commands/animation.ts';
import {
  duplicatePlain,
  insertLinkedLine,
  newStep,
  promotionPreview,
  restoreInheritance,
  unlink,
  usesF5,
} from '../src/doc/commands/link.ts';
import { deleteLinkPlan, deleteSlides, duplicateSlides, moveSlides } from '../src/doc/commands/slides.ts';
import { newLine, speechPartsOf } from '../src/doc/commands/speech.ts';
import { duplicateObjects } from '../src/doc/ids.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { patchObject, resolvedOf, viewSlide, type EditScope } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveIssues } from '../src/io/save.ts';
import { incomingSlideRefs, refsOf } from '../src/doc/refs.ts';
import { createDocSlideSource } from '../src/preview/doc-source.ts';
import { installReachWatch } from '../src/link/reach-watch.ts';
import {
  depthOf,
  f5Problems,
  rawBytes,
  run,
  shown,
  stageShape,
  strip,
  syntheticLines,
  vnDoc,
  vnProject,
} from './doc-link-support.ts';
import { memSource } from './io-support.ts';
import { fixtureDoc, LOCAL_PROJECTS, seqUlid } from './support.ts';

const s = (n: number): SlideId => `c.s${n}`;
const SPRITE = 'c.s1/2';

const patch = defineCommand<{ slide: string; id: string; p: Record<string, unknown>; scope?: EditScope }>({
  id: 'test.patch',
  label: 'Mover',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, a.p, undefined, a.scope ? { scope: a.scope } : {});
  },
});

/** Nova Fala vinculada depois de `after` (via o comando da faixa, `speech.newLine`). */
function enter(doc: EditorDoc, after: SlideId, ulid = seqUlid()): { doc: EditorDoc; id: SlideId } {
  const r = run(doc, newLine, { after, mode: 'linked' }, {}, ulid);
  const id = r.selection?.slide as SlideId;
  return { doc: r.doc, id };
}

describe('(a) Nova Fala vinculada: poucos bytes e 0 objetos copiados', () => {
  it('50 falas ADV sobre uma base de 20 objetos: ≤ 600 bytes por fala sem sobrescrita, irmãs da MESMA base', () => {
    let doc = syntheticLines({ scenes: [{ lines: 1 }], objects: 20 });
    const ulid = seqUlid();
    let last: SlideId = s(1);
    const made: SlideId[] = [];
    for (let i = 0; i < 50; i++) {
      const r = enter(doc, last, ulid);
      doc = r.doc;
      last = r.id;
      made.push(r.id);
    }
    const bytes = made.map((id) => rawBytes(doc.slides[id] as Slide));
    console.log(`[V02] (a) 50 falas: bytes por fala ${Math.min(...bytes)}–${Math.max(...bytes)}`);
    expect(Math.max(...bytes)).toBeLessThanOrEqual(600);
    for (const id of made) {
      const raw = doc.slides[id] as Slide;
      expect(raw.objects).toEqual([]);
      expect(raw.inherits?.from).toBe(s(1)); // irmãs (1 salto), nunca uma cadeia que cresce
      expect(raw.line?.runs).toEqual([]);
    }
    // a ordem da faixa: cada fala logo depois da anterior
    expect(strip(doc)).toEqual([s(1), ...made]);
    expect(f5Problems(doc)).toEqual([]);
  });
});

describe('(b) alcances no RESOLVIDO', () => {
  it('Daqui em diante na 3 (com um passo na 6) e Nova Fala na 12 → a 13 já sai com a pose nova; a 2ª conversa da mesma base fica intocada', () => {
    let doc = syntheticLines({ scenes: [{ lines: 12 }], secondTalk: 3 });
    const ulid = seqUlid();
    const order0 = strip(doc);
    const second = order0.slice(13); // depois do corte
    // um passo de movimento logo depois da fala 5 (fica na família, no trecho)
    const st = run(doc, newStep, { after: s(5) }, {}, ulid);
    const step = st.selection?.slide as SlideId;
    doc = st.doc;
    expect(doc.slides[step]?.inherits?.from).toBe(s(5));
    const before2 = second.map((id) => shown(doc, id, SPRITE, 'x'));
    doc = run(doc, patch, { slide: s(3), id: SPRITE, p: { x: 444 }, scope: 'forward' }).doc;
    for (let n = 3; n <= 12; n++) expect(shown(doc, s(n), SPRITE, 'x')).toBe(444);
    expect(shown(doc, step, SPRITE, 'x')).toBe(444);
    expect(shown(doc, s(2), SPRITE, 'x')).not.toBe(444);
    expect(second.map((id) => shown(doc, id, SPRITE, 'x'))).toEqual(before2);
    const r = enter(doc, s(12), ulid);
    expect(shown(r.doc, r.id, SPRITE, 'x')).toBe(444);
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
  });

  it('Sequência toda na BASE (objeto próprio): as 12 mudam e a barra diz "mudou também 11"; Só nesta fala: as 11 continuam e a barra diz', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(syntheticLines({ scenes: [{ lines: 12 }] }));
    installReachWatch(store);
    store.getState().select({ slide: s(1), slides: [s(1)], objects: [] });
    store.getState().dispatch(patch, { slide: s(1), id: SPRITE, p: { x: 640 }, scope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    const msg = store.getState().messages.at(-1)?.text ?? '';
    expect(msg).toMatch(/Mudou também 11 slides vinculados: slides 2–12/);
    for (let n = 1; n <= 12; n++) expect(shown(store.getState().doc as EditorDoc, s(n), SPRITE, 'x')).toBe(640);
    // o Ctrl+Z tira o aviso
    store.getState().undo();
    expect(store.getState().messages.some((m) => /Mudou também/.test(m.text))).toBe(false);
    store.getState().dispatch(patch, { slide: s(1), id: SPRITE, p: { x: 10 }, scope: 'here' });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getState().messages.at(-1)?.text).toMatch(/Só nesta fala: os 11 slides que herdam deste continuam/);
    // um valor próprio fica e a barra lista
    store.getState().undo();
    store.getState().dispatch(patch, { slide: s(9), id: SPRITE, p: { x: 900 }, scope: 'here' });
    store.getState().select({ slide: s(4), slides: [s(4)], objects: [] });
    store.getState().dispatch(patch, { slide: s(4), id: SPRITE, p: { x: 300 }, scope: 'all' });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.getState().messages.at(-1)?.text).toMatch(/o slide 9 tem valor próprio e ficou como estava/);
  });
});

describe('(c) o "???" continua', () => {
  it('5 Novas Falas seguidas mantêm o nome mostrado, o falante, a expressão e o lado', () => {
    let doc = syntheticLines({ scenes: [{ lines: 2 }] });
    const base = doc.slides[s(2)] as Slide;
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        [s(2)]: {
          ...base,
          line: { speaker: 'beto', name: '???', expression: 'feliz', side: 'right', runs: [{ text: 'Quem?' }] },
        },
      },
    };
    let last = s(2);
    const ulid = seqUlid();
    for (let i = 0; i < 5; i++) {
      const r = enter(doc, last, ulid);
      doc = r.doc;
      last = r.id;
      expect(doc.slides[last]?.line).toEqual({
        speaker: 'beto',
        name: '???',
        expression: 'feliz',
        side: 'right',
        runs: [],
      });
      expect(resolvedOf(doc, last)?.line?.name).toBe('???');
    }
    expect(f5Problems(doc)).toEqual([]);
  });
});

/** As falas (slides de origem) que a página de `id` mostra. */
const page = (doc: EditorDoc, id: SlideId): SlideId[] => resolvedOf(doc, id)?.lines.map((l) => l.slide) ?? [];

/** A página esperada pela FAIXA: os membros da página (mesma cadeia) até `id`, na ordem da faixa. */
function expectPagesFollowStrip(doc: EditorDoc, members: readonly SlideId[]): void {
  const order = strip(doc).filter((x) => members.includes(x));
  order.forEach((id, i) => expect(page(doc, id)).toEqual(order.slice(0, i + 1)));
}

describe('(d) páginas NVL seguem a ordem da faixa', () => {
  it('inserir uma fala no meio de uma página de 10 e mover outra para fora', () => {
    let doc = syntheticLines({ scenes: [{ lines: 10, kind: 'nvl' }, { lines: 2 }] });
    const members = Array.from({ length: 10 }, (_, i) => s(i + 1));
    expectPagesFollowStrip(doc, members);
    // Nova Fala depois da 5: a 6 passa a herdar da nova (no MESMO comando)
    const r = enter(doc, s(5));
    doc = r.doc;
    expect(doc.slides[s(6)]?.inherits?.from).toBe(r.id);
    expectPagesFollowStrip(doc, [...members, r.id]);
    expect(f5Problems(doc)).toEqual([]);
    // mover a fala 3 para depois da cena seguinte (fora da página)
    const end = strip(doc).length;
    doc = run(doc, moveSlides, { ids: [s(3)], to: { chapter: 'c', section: 'main', index: end } }).doc;
    expect(doc.slides[s(4)]?.inherits?.from).toBe(s(2));
    expect(doc.slides[s(3)]?.line?.clear).toBe(true);
    expectPagesFollowStrip(
      doc,
      [...members, r.id].filter((x) => x !== s(3)),
    );
    expect(page(doc, s(3))).toEqual([s(3)]);
    expect(f5Problems(doc)).toEqual([]);
  });

  it('reordenar dentro da página e entrar numa página re-encadeiam; base de outra família = recusa', () => {
    let doc = syntheticLines({ scenes: [{ lines: 6, kind: 'nvl' }] });
    // a 4 para antes da 3
    doc = run(doc, moveSlides, { ids: [s(4)], to: { chapter: 'c', section: 'main', index: 2 } }).doc;
    expect(strip(doc)).toEqual([s(1), s(2), s(4), s(3), s(5), s(6)]);
    expectPagesFollowStrip(doc, strip(doc));
    expect(f5Problems(doc)).toEqual([]);
    // a base da página (s1) não sai sozinha de baixo das falas
    expect(() => run(doc, moveSlides, { ids: [s(1)], to: { chapter: 'c', section: 'main', index: 6 } })).toThrow(
      /base da página/,
    );
  });

  it('arrastar a PÁGINA inteira de que a página seguinte da cena herda: a recusa fala da CENA (W9, pedido 4 da V09)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 6, kind: 'nvl' }] });
    // página 1 = s1–s3 (s3 com pose própria que a página 2 herda), página 2 = s4–s6 (s4 começa página nova)
    const p2 = doc.slides[s(4)] as Slide;
    const p1end = doc.slides[s(3)] as Slide;
    const changed: EditorDoc = {
      ...doc,
      slides: {
        ...doc.slides,
        [s(4)]: { ...p2, line: { ...(p2.line as NonNullable<Slide['line']>), clear: true } },
        [s(3)]: { ...p1end, overrides: { [`${s(1)}/1`]: { x: 123 } } },
      },
    };
    expect(f5Problems(changed)).toEqual([]);
    const page1 = [s(1), s(2), s(3)];
    expect(() => run(changed, moveSlides, { ids: page1, to: { chapter: 'c', section: 'main', index: 6 } })).toThrow(
      /mova a cena inteira \(todas as páginas\)/,
    );
    // a cena inteira passa (as duas páginas juntas)
    const all = [s(1), s(2), s(3), s(4), s(5), s(6)];
    expect(() => run(changed, moveSlides, { ids: all, to: { chapter: 'c', section: 'main', index: 6 } })).not.toThrow();
  });
});

describe('(e) Desvincular o meio de uma cadeia', () => {
  it('palco igual (a menos dos IDs) em TODOS os slides, netos inclusive; integridade sem erro; desfazer = igual', () => {
    let doc = syntheticLines({ scenes: [{ lines: 1 }] });
    // cadeia de 10 passos (cada um herda do anterior)
    const chain: SlideId[] = [s(1)];
    const ulid = seqUlid();
    for (let i = 0; i < 9; i++) {
      const r = run(doc, newStep, { after: chain.at(-1) as SlideId }, {}, ulid);
      doc = r.doc;
      chain.push(r.selection?.slide as SlideId);
      // cada passo move o sprite um pouco (pose própria pela sobrescrita)
      doc = run(doc, patch, { slide: chain.at(-1) as SlideId, id: SPRITE, p: { x: 100 + i * 10 }, scope: 'here' }).doc;
    }
    const before = chain.map((id) => stageShape(doc, id));
    const mid = chain[4] as SlideId;
    const r = run(doc, unlink, { slide: mid });
    const after = chain.map((id) => stageShape(r.doc, id));
    expect(after).toEqual(before);
    expect(r.doc.slides[mid]?.inherits).toBeUndefined();
    expect(r.doc.slides[chain[5] as SlideId]?.inherits?.from).toBe(mid);
    // a linhagem: a cópia responde pelo ID do original (o mundo e o Morph continuam casando)
    const copy = viewSlide(r.doc, mid)?.objects.find((o) => o.aliases?.includes(SPRITE));
    expect(copy).toBeDefined();
    expect(f5Problems(r.doc, { orphans: true })).toEqual([]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    // só a herança (mantém layout e fala)
    const inh = run(doc, unlink, { slide: chain[2] as SlideId, mode: 'inheritance' });
    expect(chain.map((id) => stageShape(inh.doc, id))).toEqual(before);
    expect(f5Problems(inh.doc)).toEqual([]);
  });

  it('Duplicar como slide comum = cópia congelada com o mesmo palco; Ctrl+D de um vinculado = irmã vinculada', () => {
    const doc = vnDoc();
    const plain = run(doc, duplicatePlain, { slide: 'cena.s3' });
    const copy = plain.selection?.slide as SlideId;
    expect(hasF5Fields(plain.doc.slides[copy] as Slide)).toBe(false);
    expect(stageShape(plain.doc, copy)).toEqual(stageShape(doc, 'cena.s3'));
    const dup = run(doc, duplicateSlides, { ids: ['cena.s3'] });
    const sister = dup.selection?.slide as SlideId;
    expect(dup.doc.slides[sister]?.inherits?.from).toBe('cena.s1');
    for (const d of [plain.doc, dup.doc]) expect(f5Problems(d)).toEqual([]);
  });

  it('copiar a base com as falas = UM mapa para a família (as cópias herdam da cópia da base)', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const r = run(doc, duplicateSlides, { ids: [s(1), s(2), s(3), s(4)] });
    const copies = r.selection?.slides as SlideId[];
    expect(copies).toHaveLength(4);
    for (const c of copies.slice(1)) expect(r.doc.slides[c]?.inherits?.from).toBe(copies[0]);
    copies.forEach((c, i) => expect(stageShape(r.doc, c)).toEqual(stageShape(doc, s(i + 1))));
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('Restaurar herança tira a sobrescrita (todas ou uma chave)', () => {
    const doc = vnDoc();
    const r = run(doc, restoreInheritance, { slide: 'cena.s2', id: 'cena.s1/2' });
    expect(r.doc.slides['cena.s2']?.overrides).toBeUndefined();
    expect(shown(r.doc, 'cena.s2', 'cena.s1/2', 'flipH')).toBe(shown(doc, 'cena.s1', 'cena.s1/2', 'flipH'));
    expect(() => run(r.doc, restoreInheritance, { slide: 'cena.s2', id: 'cena.s1/2' })).toThrow(/Nada a restaurar/);
  });

  it('cópia independente de objetos tira `aliases` junto com `identity` (FORMATO §5.3.5)', () => {
    const { copies } = duplicateObjects(
      [{ ...(vnDoc().slides['cena.s1']?.objects[0] as ShapeObject), identity: 'x', aliases: ['cena.s1/2'] }],
      'cena.s3',
      seqUlid(),
    );
    expect(copies[0]?.identity).toBeUndefined();
    expect(copies[0]?.aliases).toBeUndefined();
    const moved = duplicateObjects(
      [{ ...(vnDoc().slides['cena.s1']?.objects[0] as ShapeObject), aliases: ['a.s1/1'] }],
      'cena.s3',
      seqUlid(),
      { keepIdentity: true },
    );
    expect(moved.copies[0]?.aliases).toEqual(['a.s1/1']);
  });
});

describe('(f) excluir uma base com dependentes', () => {
  it('base com 10 dependentes = 1 entrada; todos com o MESMO palco; o save que estava na base abre no herdeiro', () => {
    const doc = syntheticLines({ scenes: [{ lines: 11 }, { lines: 2 }] });
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(doc);
    const before = Array.from({ length: 10 }, (_, i) => stageShape(doc, s(i + 2)));
    expect(store.getState().dispatch(deleteSlides, { ids: [s(1)] })).toBe(true);
    const after = store.getState().doc as EditorDoc;
    expect(store.getState().history.past).toHaveLength(1);
    expect(Array.from({ length: 10 }, (_, i) => stageShape(after, s(i + 2)))).toEqual(before);
    expect(after.project.redirects?.slides?.[s(1)]).toBe(s(2));
    expect(after.slides[s(2)]?.inherits).toBeUndefined();
    for (let n = 3; n <= 11; n++) expect(after.slides[s(n)]?.inherits?.from).toBe(s(2));
    expect(f5Problems(after)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    // a herança NÃO é link: excluir a base redirecionando os links (o caminho da interface) não conta as
    // falas como "links que levavam ao slide excluído" nem manda a herdeira para o slide anterior
    const plan = deleteLinkPlan(doc, { ids: [s(1)] });
    expect(plan?.total).toBe(0);
    const r = run(doc, deleteSlides, { ids: [s(1)], references: 'retarget' });
    expect(r.messages.join(' ')).not.toMatch(/link/);
    expect(Array.from({ length: 10 }, (_, i) => stageShape(r.doc, s(i + 2)))).toEqual(before);
  });

  it('o herdeiro que tinha REMOVIDO um objeto do mundo: a prévia avisa (outro herdeiro ou cancelar)', () => {
    let doc = syntheticLines({ scenes: [{ lines: 4 }] });
    // a fala 2 remove o sprite e a 3 tem um botão que o MOSTRA (mundo)
    const raw2 = doc.slides[s(2)] as Slide;
    const raw3 = doc.slides[s(3)] as Slide;
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        [s(2)]: { ...raw2, removed: [SPRITE] },
        [s(3)]: { ...raw3, onEnter: [{ do: 'show', targets: [SPRITE] }] },
      },
    };
    const auto = promotionPreview(doc, [s(1)]);
    expect(auto[0]?.heir).toBe(s(3)); // o que não remove nada
    expect(auto[0]?.revived).toEqual([]);
    const forced = promotionPreview(doc, [s(1)], { [s(1)]: s(2) });
    expect(forced[0]?.revived).toContain(SPRITE);
    expect(forced[0]?.worldRevived).toContain(SPRITE);
    const r = run(doc, deleteSlides, { ids: [s(1)], heirs: { [s(1)]: s(2) } });
    expect(r.messages.join(' ')).toMatch(/OCULTO/);
    expect(f5Problems(r.doc)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// (g) caminho SEM layout: JANTAR real (cópia dos JSON, skipIf)
// ---------------------------------------------------------------------------

const JANTAR = join(LOCAL_PROJECTS, 'jantar');
const HAS_JANTAR = existsSync(join(JANTAR, 'project.json'));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function jantarDoc(): EditorDoc {
  if (!tmp) {
    tmp = mkdtempSync(join(tmpdir(), 'vnbobo-v02-'));
    cpSync(join(JANTAR, 'project.json'), join(tmp, 'project.json'));
    cpSync(join(JANTAR, 'chapters'), join(tmp, 'chapters'), { recursive: true });
  }
  const d = tmp;
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((x) => JSON.parse(readFileSync(join(d, x.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

describe.skipIf(!HAS_JANTAR)('(g) Fala v0 vinculada — JANTAR real (cópia)', { timeout: 300_000 }, () => {
  it('30 Enters: profundidade ≤ 2, caixa vazia por overrides.text e os efeitos do kit do slide de origem em todas', () => {
    let doc = jantarDoc();
    // um slide de fala com a caixa achada (role marcado pela I01 ou o "semelhante")
    const start = orderedSlideIds(doc.project).find((id) => speechPartsOf(doc, id).dialogue.length > 0) as SlideId;
    expect(start).toBeDefined();
    const kitOf = (d: EditorDoc, id: SlideId): string =>
      JSON.stringify(
        (d.slides[id]?.timeline?.main ?? []).flatMap((g) => g.effects.filter((e) => e.target.object === box)),
      );
    const box = speechPartsOf(doc, start).dialogue[0] as string;
    let last = start;
    const made: SlideId[] = [];
    const ulid = seqUlid();
    const t0 = performance.now();
    for (let i = 0; i < 30; i++) {
      const r = run(doc, newLine, { after: last, mode: 'linked' }, {}, ulid);
      doc = r.doc;
      last = r.selection?.slide as SlideId;
      made.push(last);
    }
    console.log(`[V02] (g) JANTAR: 30 Enters em ${(performance.now() - t0).toFixed(0)} ms`);
    for (const id of made) {
      expect(depthOf(doc, id)).toBeLessThanOrEqual(2);
      const v = viewSlide(doc, id) as Slide;
      const shownBox = v.objects.find((o) => o.id === box) as ShapeObject | undefined;
      expect(shownBox?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('')).toBe('');
      // o JANTAR não tem máquina de escrever na timeline (0 `iterate`): a fala nova leva o MESMO do de origem
      expect(kitOf(doc, id)).toBe(kitOf(doc, start));
    }
    const changed = sectionFiles(doc).filter((f) => f.slides.some((x) => made.includes(x.id)));
    const probe = { ...doc, slides: Object.fromEntries(changed.flatMap((f) => f.slides).map((x) => [x.id, x])) };
    expect(usesF5(probe)).toBe(true);
  });
});

describe('(h) animação e texto num vinculado gravam o CRU certo', () => {
  it('editar uma animação num vinculado não põe a máquina de escrever (`iterate`) da vaga no CRU', () => {
    const doc = vnDoc();
    expect(viewSlide(doc, 'cena.s2')?.timeline).toBeDefined(); // a sintetizada
    const r = run(doc, addAnimation, { slide: 'cena.s2', objects: ['cena.s1/2'], item: 'entr.fade', mode: 'add' });
    const raw = r.doc.slides['cena.s2'] as Slide;
    const effects = (raw.timeline?.main ?? []).flatMap((g) => g.effects);
    expect(effects.length).toBeGreaterThan(0);
    expect(effects.some((e) => e.target.object.startsWith('layout:'))).toBe(false);
    expect(effects.some((e) => e.iterate)).toBe(false);
    expect(f5Problems(r.doc)).toEqual([]);
  });
});

describe('guarda da F5: o editor abre, grava e mostra na prévia um projeto com vinculados', () => {
  it('abrir (validação com { f5: "accept" }), problemas de gravação e a fonte da prévia resolvida', async () => {
    const { project, sections } = vnProject();
    const files: Record<string, string> = { 'project.json': JSON.stringify(project) };
    for (const sec of sections) files[`chapters/${sec.chapter}/${sec.section}.json`] = JSON.stringify(sec);
    const store = createEditorStore({ newUlid: seqUlid() });
    const report = await openProjectInto(store, memSource(files), { journal: null, lock: false });
    expect(report.errors).toEqual([]);
    const doc = store.getState().doc as EditorDoc;
    expect(Object.keys(doc.slides)).toHaveLength(12);
    expect(saveIssues(doc, sectionFiles(doc), true).errors).toEqual([]);
    const src = createDocSlideSource(doc, null);
    const got = await src.get('cena.s5');
    expect(hasF5Fields(got)).toBe(false);
    // o MESMO palco do editor (o invólucro do runtime resolve o mesmo cru com o mesmo resolvedor)
    expect(got).toEqual(viewSlide(doc, 'cena.s5'));
    // W9 (pedido 3 da P01): a fonte tem o `resolved` — a fala chega ao evento de slide da prévia
    const r = await src.resolved('cena.s5');
    expect(r.slide).toEqual(got);
    expect(r.line).toEqual(resolvedOf(doc, 'cena.s5')?.line);
  });

  it('cadeia que NÃO fecha (ciclo) = InheritanceError na prévia, nunca só os objetos próprios', async () => {
    const { project, sections } = vnProject();
    const all = sections.flatMap((sec) => sec.slides);
    const linked = all.filter((sl) => sl.inherits);
    const a = linked[0] as Slide;
    const b = linked[1] as Slide;
    // a herda de b e b herda de a: o ciclo
    const cyc = sections.map((sec) => ({
      ...sec,
      slides: sec.slides.map((sl) =>
        sl.id === a.id
          ? { ...sl, inherits: { from: b.id } }
          : sl.id === b.id
            ? { ...sl, inherits: { from: a.id } }
            : sl,
      ),
    }));
    const doc = createDoc(project, cyc);
    const src = createDocSlideSource(doc, null);
    await expect(src.get(a.id)).rejects.toThrow(/ciclo/);
  });

  it('a prévia resolve um vinculado de seção ainda NÃO lida, buscando a base noutra seção', async () => {
    const { project, sections } = vnProject();
    // a base numa seção e a fala noutra; nenhuma carregada no documento
    const base = sections[0]?.slides[0] as Slide;
    const line = sections[0]?.slides[1] as Slide;
    const p: Project = {
      ...project,
      start: base.id,
      chapters: [
        {
          ...(project.chapters[0] as Project['chapters'][number]),
          start: base.id,
          sections: [
            { id: 'a', title: 'A', file: 'chapters/cena/a.json', slides: [base.id] },
            { id: 'b', title: 'B', file: 'chapters/cena/b.json', slides: [line.id] },
          ],
        },
      ],
    };
    const fileOf: Record<string, SectionFile> = {
      'chapters/cena/a.json': { format: 'novelo/1', chapter: 'cena', section: 'a', slides: [base] },
      'chapters/cena/b.json': { format: 'novelo/1', chapter: 'cena', section: 'b', slides: [line] },
    };
    const doc = createDoc(p, []);
    const src = createDocSlideSource(doc, async (f) => fileOf[f]);
    const got = await src.get(line.id);
    expect(hasF5Fields(got)).toBe(false);
    expect(got.objects.map((o) => o.id)).toContain('cena.s1/2');
    expect([...src.reads].sort()).toEqual(['chapters/cena/a.json', 'chapters/cena/b.json']);
  });
});

/** Projeto SEM layout (Fala v0): base com a caixa (`role`), o nome e a máquina de escrever NA timeline. */
function v0Doc(): EditorDoc {
  const doc = syntheticLines({ scenes: [{ lines: 1 }] });
  const raw = doc.slides[s(1)] as Slide;
  const text = (t: string, role: 'dialogue' | 'speaker') => ({
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 't' as const,
    wrap: true,
    autofit: 'none' as const,
    paragraphs: [{ runs: [{ text: t, font: 'Arimo', size: 20, color: '#000000' }] }],
    role,
  });
  const box: ShapeObject = {
    id: 'c.s1/50',
    name: 'Caixa',
    kind: 'shape',
    x: 10,
    y: 400,
    w: 900,
    h: 120,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FFFFFF' },
    text: text('Olá!', 'dialogue'),
  };
  const label: ShapeObject = { ...box, id: 'c.s1/51', name: 'Nome', y: 360, h: 40, text: text('Ana', 'speaker') };
  const { layout: _l, line: _ln, ...rest } = raw;
  const base: Slide = {
    ...rest,
    objects: [...raw.objects, box, label],
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            {
              target: { object: box.id },
              class: 'entr',
              presetId: 1,
              presetSubtype: 0,
              start: 'with',
              delay: 0,
              iterate: { type: 'letter', interval: { ms: 30 } },
              behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
            },
            {
              target: { object: 'c.s1/2' },
              class: 'entr',
              presetId: 10,
              presetSubtype: 0,
              start: 'with',
              delay: 0,
              behaviors: [{ type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 300 }],
            },
          ],
        },
      ],
    },
  };
  return { ...doc, slides: { ...doc.slides, [s(1)]: base } };
}

describe('Fala v0 vinculada (sem layout) — sintético', () => {
  it('30 Enters: irmãs (profundidade 1), caixa vazia por overrides.text e a máquina de escrever do kit em todas', () => {
    let doc = v0Doc();
    let last = s(1);
    const ulid = seqUlid();
    const made: SlideId[] = [];
    for (let i = 0; i < 30; i++) {
      const r = run(doc, newLine, { after: last, mode: 'linked' }, {}, ulid);
      doc = r.doc;
      last = r.selection?.slide as SlideId;
      made.push(last);
    }
    for (const id of made) {
      expect(depthOf(doc, id)).toBe(1);
      const raw = doc.slides[id] as Slide;
      expect(raw.inherits?.from).toBe(s(1));
      expect(raw.line).toBeUndefined();
      const box = raw.overrides?.['c.s1/50']?.text;
      expect(box?.paragraphs.flatMap((p) => p.runs)).toEqual([]);
      const effects = (raw.timeline?.main ?? []).flatMap((g) => g.effects);
      // só os efeitos do KIT (a caixa) vêm junto — o "aparecer" do sprite é da base
      expect(effects.map((e) => e.target.object)).toEqual(['c.s1/50']);
      expect(effects[0]?.iterate).toEqual({ type: 'letter', interval: { ms: 30 } });
    }
    expect(f5Problems(doc)).toEqual([]);
  });
});

describe('Nova Fala: as outras regras', () => {
  it('slide sem fala (a base, um passo) → herda DELE; fala com objetos próprios → herda dela; bgm/transição/avanço copiados', () => {
    let doc = vnDoc();
    // do passo de movimento (cena.s4, sem fala) → herda dele
    const a = enter(doc, 'cena.s4');
    expect(a.doc.slides[a.id]?.inherits?.from).toBe('cena.s4');
    // (V03: depois de um passo a conversa continua com o falante de cima — a fala do cena.s1 é da Ana)
    expect(a.doc.slides[a.id]?.line).toEqual({ runs: [], speaker: 'ana' });
    // de uma fala com objeto próprio → herda dela (vê o objeto sem copiá-lo)
    const raw3 = doc.slides['cena.s3'] as Slide;
    const extra: ShapeObject = {
      ...(doc.slides['cena.s1']?.objects[0] as ShapeObject),
      id: 'cena.s3/1',
      name: 'Extra',
    };
    doc = { ...doc, slides: { ...doc.slides, 'cena.s3': { ...raw3, objects: [extra], bgm: { track: 'x' } } } };
    const b = enter(doc, 'cena.s3');
    expect(b.doc.slides[b.id]?.inherits?.from).toBe('cena.s3');
    expect(b.doc.slides[b.id]?.objects).toEqual([]);
    expect(viewSlide(b.doc, b.id)?.objects.some((o) => o.id === 'cena.s3/1')).toBe(true);
    expect(b.doc.slides[b.id]?.bgm).toEqual({ track: 'x' });
    expect(b.doc.slides[b.id]?.advance).toEqual(raw3.advance);
  });

  it('no limite de 64 saltos a fala nasce CONGELADA (e a barra avisa)', () => {
    let doc = syntheticLines({ scenes: [{ lines: 64, kind: 'nvl' }] });
    const last = s(64);
    expect(depthOf(doc, last)).toBe(63);
    const ulid = seqUlid();
    let r = run(doc, newLine, { after: last, mode: 'linked' }, {}, ulid);
    doc = r.doc;
    const id = r.selection?.slide as SlideId;
    expect(depthOf(doc, id)).toBe(64);
    r = run(doc, newLine, { after: id, mode: 'linked' }, {}, ulid);
    const frozen = r.selection?.slide as SlideId;
    expect(r.doc.slides[frozen]?.inherits).toBeUndefined();
    expect(r.doc.slides[frozen]?.line?.clear).toBe(true);
    expect(r.messages.join(' ')).toMatch(/congelada/);
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('sem F5 no projeto: a cópia da Fala v0 continua valendo (`mode: copy`); o "auto" cria a vinculada desde a V03', () => {
    const plain = fixtureDoc();
    expect(usesF5(plain)).toBe(false);
    const from = orderedSlideIds(plain.project).find((id) => speechPartsOf(plain, id).dialogue.length) as SlideId;
    const r = run(plain, newLine, { after: from, mode: 'copy' });
    const id = r.selection?.slide as SlideId;
    expect(hasF5Fields(r.doc.slides[id] as Slide)).toBe(false);
    expect(Object.values(r.doc.slides).some((x) => hasF5Fields(x))).toBe(false);
    // V03 ligou `LINKED_BY_DEFAULT`: o "auto" num projeto sem F5 já grava a fala VINCULADA (Fala v0 irmã)
    const linked = run(plain, newLine, { after: from });
    expect(linked.doc.slides[linked.selection?.slide as SlideId]?.inherits?.from).toBe(from);
    expect(f5Problems(linked.doc)).toEqual([]);
    // num projeto que JÁ usa a F5 o "auto" cria a vinculada (o núcleo também é chamável direto)
    const vn = syntheticLines({ scenes: [{ lines: 2 }] });
    expect(usesF5(vn)).toBe(true);
    const auto = run(vn, newLine, { after: s(2) });
    expect(auto.doc.slides[auto.selection?.slide as SlideId]?.inherits?.from).toBe(s(1));
    const core = run(
      vn,
      defineCommand<null>({
        id: 'test.core',
        label: 'core',
        apply(d, _a, ctx) {
          insertLinkedLine(d, ctx, s(2));
        },
      }),
      null,
    );
    expect(f5Problems(core.doc)).toEqual([]);
  });
});

describe('herança não é navegação (W9, pedido 4 da V02)', () => {
  it('refsOf/incomingSlideRefs não contam o inherits.from: as falas não "levam" à base', () => {
    const { project, sections } = vnProject();
    const doc = createDoc(project, sections);
    const linked = Object.values(doc.slides).filter((sl) => sl.inherits);
    expect(linked.length).toBeGreaterThan(0);
    for (const sl of linked) expect(refsOf(sl).slides).not.toContain(sl.inherits!.from);
    const bases = new Set(linked.map((sl) => sl.inherits!.from));
    // quem "leva" a uma base é só quem tem um link de verdade para ela (nenhuma fala só por herdar)
    for (const [base, from] of incomingSlideRefs(doc, bases))
      for (const sid of from) expect(refsOf(doc.slides[sid]!).slides).toContain(base);
    const onlyInherit = linked.filter((sl) => !refsOf(sl).slides.includes(sl.inherits!.from));
    expect(onlyInherit).toHaveLength(linked.length);
  });
});
