// @vitest-environment node
import {
  checkProjectIntegrity,
  emptySlide,
  forEachObject,
  forEachReference,
  isObjectId,
  isSlideId,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { CommandError, runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  deleteObjects,
  duplicateObjects,
  DUPLICATE_OFFSET_PT,
  renameObject,
  reorderList,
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
import { setTextBody } from '../src/doc/commands/text.ts';
import { countRefs, incomingObjectRefs, incomingSlideRefs, refsOf } from '../src/doc/refs.ts';
import { dependentsOf, readObject, viewSlide } from '../src/doc/slide-view.ts';
import {
  changedSince,
  createDoc,
  hydrateSections,
  sectionFileOf,
  sectionFiles,
  type EditorDoc,
} from '../src/doc/model.ts';
import { EMPTY_SELECTION, selectSlide, type Selection } from '../src/doc/selection.ts';
import { fixtureDoc, fixtureProject, seqUlid } from './support.ts';

const ulid = seqUlid();
const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({ selection, newUlid: ulid, now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) {
  return runCommand(doc, cmd, args, ctx(selection));
}

/** Projeto + seções gravados (JSON de verdade) passam no validador e na integridade. */
function expectValid(doc: EditorDoc, allowDangling = false): void {
  const project = JSON.parse(serializeDocument(doc.project)) as unknown;
  const pr = validateProject(project);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  const files = sectionFiles(doc).map((f) => JSON.parse(serializeDocument(f)) as unknown);
  for (const f of files) {
    const r = validateSectionFile(f);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  const issues = checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error');
  if (!allowDangling) expect(issues).toEqual([]);
}

const order = (doc: EditorDoc): string[] => doc.project.chapters[0]!.sections[0]!.slides;
const hiddenList = (doc: EditorDoc): string[] | undefined => doc.project.chapters[0]!.sections[0]!.hidden;

describe('modelo do documento', () => {
  it('a fixture abre válida, congelada e com a seção carregada', () => {
    const doc = fixtureDoc();
    expect(doc.loaded['demo/main']).toBe(true);
    expect(Object.keys(doc.slides)).toHaveLength(4);
    expect(Object.isFrozen(doc.slides['demo.s256'])).toBe(true);
    expectValid(doc);
  });

  it('hidratação recusa arquivo que não bate com o project.json', () => {
    const { project, sections } = fixtureProject();
    const bad: SectionFile = { ...sections[0]!, slides: sections[0]!.slides.slice(1) };
    expect(() => createDoc(project, [bad])).toThrow(/não bate/);
  });

  it('sectionFileOf deriva o arquivo na ordem do project.json; null para seção não lida', () => {
    const { project } = fixtureProject();
    expect(sectionFileOf(createDoc(project), 'demo', 'main')).toBeNull();
    const f = sectionFileOf(fixtureDoc(), 'demo', 'main')!;
    expect(f.slides.map((s) => s.id)).toEqual(['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']);
  });
});

describe('comandos de slide', () => {
  it('Novo Slide: depois do ativo, ID ULID do capítulo, mesmo fundo, toque avança', () => {
    const doc = fixtureDoc();
    const r = run(doc, newSlide, {}, selectSlide('demo.s257'));
    const id = order(r.doc)[2]!;
    expect(isSlideId(id)).toBe(true);
    expect(id).toMatch(/^demo\.s[0-9A-HJKMNP-TV-Z]{26}$/);
    const s = r.doc.slides[id]!;
    expect(s.background).toEqual(doc.slides['demo.s257']!.background);
    expect(s.advance).toEqual({ onClick: false, tapAnywhere: true });
    expect(r.selection?.slide).toBe(id);
    expectValid(r.doc);
    expect(r.patches.length).toBeGreaterThan(0);
  });

  it('Duplicar Slide (Ctrl+D): IDs novos em tudo, referências internas acompanham, nomes iguais, sem origin', () => {
    const doc = fixtureDoc();
    const r = run(doc, duplicateSlides, {}, selectSlide('demo.s257'));
    const copyId = order(r.doc)[2]!;
    expect(copyId).not.toBe('demo.s257');
    const copy = r.doc.slides[copyId]!;
    const original = doc.slides['demo.s257']!;
    expect(copy.origin).toBeUndefined();
    const ids: string[] = [];
    forEachObject(copy.objects, (o) => ids.push(o.id));
    expect(ids).toHaveLength(4); // caixa, grupo, seta (filho), forma livre
    for (const id of ids) {
      expect(isObjectId(id)).toBe(true);
      expect(id.startsWith(`${copyId}/`)).toBe(true);
    }
    const names: string[] = [];
    forEachObject(copy.objects, (o) => names.push(o.name));
    const originalNames: string[] = [];
    forEachObject(original.objects, (o) => originalNames.push(o.name));
    expect(names).toEqual(originalNames);
    // nenhuma referência da cópia aponta para objetos do original (timeline, build…)
    const originalObjects = new Set<string>();
    forEachObject(original.objects, (o) => originalObjects.add(o.id));
    forEachReference(copy, (ref) => {
      if (ref.kind === 'object') expect(originalObjects.has(ref.id)).toBe(false);
    });
    expect(copy.timeline?.main[0]?.effects[0]?.target.object).toBe(copy.objects[0]!.id);
    expect(Object.keys(copy.timeline?.build ?? {})).toEqual([copy.objects[0]!.id]);
    expectValid(r.doc);
  });

  it('Duplicar vários: as cópias vão, em ordem, depois do último selecionado; oculto continua oculto', () => {
    const doc = fixtureDoc();
    const sel: Selection = { slide: 'demo.s258', slides: ['demo.s258', 'demo.s256'], objects: [] };
    const r = run(doc, duplicateSlides, {}, sel);
    const o = order(r.doc);
    expect(o.slice(0, 3)).toEqual(['demo.s256', 'demo.s257', 'demo.s258']);
    expect(o).toHaveLength(6);
    const [c1, c2] = [o[3]!, o[4]!];
    expect(r.doc.slides[c1]!.kind).toBe('system'); // cópia do s256
    expect(r.doc.slides[c2]!.hidden).toBe(true); // cópia do s258
    expect(hiddenList(r.doc)).toEqual(['demo.s258', c2]);
    expect(r.selection?.slides).toEqual([c1, c2]);
    expectValid(r.doc);
  });

  it('Excluir Slide: redireciona para o seguinte VISÍVEL; links ficam quebrados (keep) ou acompanham (retarget)', () => {
    const doc = fixtureDoc();
    const keep = run(doc, deleteSlides, { ids: ['demo.s257'] });
    expect(order(keep.doc)).toEqual(['demo.s256', 'demo.s258', 'demo.s259']);
    // s258 é oculto: o redirecionamento pula para o s259
    expect(keep.doc.project.redirects?.slides).toEqual({ 'demo.s257': 'demo.s259' });
    const dangling = checkProjectIntegrity(keep.doc.project, sectionFiles(keep.doc)).filter(
      (i) => i.severity === 'error',
    );
    expect(dangling.map((i) => i.message).join('\n')).toMatch(/demo\.s257/);

    const fix = run(doc, deleteSlides, { ids: ['demo.s257'], references: 'retarget' });
    const button = readObject(fix.doc, 'demo.s256', 'demo.s256/3')!;
    expect(button.on?.click?.[1]).toEqual({ do: 'goto', slide: 'demo.s259' });
    expectValid(fix.doc);
  });

  it('Excluir o slide inicial move start do capítulo e do projeto; esvaziar o capítulo é recusado', () => {
    const doc = fixtureDoc();
    const r = run(doc, deleteSlides, { ids: ['demo.s256'], references: 'retarget' });
    expect(r.doc.project.start).toBe('demo.s257');
    expect(r.doc.project.chapters[0]!.start).toBe('demo.s257');
    expectValid(r.doc);
    expect(() => run(doc, deleteSlides, { ids: order(doc) })).toThrow(CommandError);
  });

  it('redirecionamentos antigos que apontavam para o slide apagado são refeitos', () => {
    const doc = fixtureDoc();
    const a = run(doc, deleteSlides, { ids: ['demo.s257'], references: 'retarget' }).doc;
    const r = run(a, deleteSlides, { ids: ['demo.s259'], references: 'retarget' });
    const b = r.doc;
    // s259 era o último: o anterior VISÍVEL (s256) vence o oculto (s258)
    expect(b.project.redirects?.slides).toEqual({ 'demo.s257': 'demo.s256', 'demo.s259': 'demo.s256' });
    // o botão do s256 levava ao s259: redirecionar faria um laço para o próprio s256 — fica
    // quebrado (aviso), em vez de "agora leva ao slide 1" em silêncio
    expect(readObject(b, 'demo.s256', 'demo.s256/3')!.on?.click?.[1]).toEqual({ do: 'goto', slide: 'demo.s259' });
    expect(r.messages.join('\n')).toMatch(/1 link ficou quebrado/);
    expectValid(b, true);
  });

  it('retarget: o link de VOLTA do slide seguinte vai para o ANTERIOR, não para ele mesmo', () => {
    const doc = fixtureDoc();
    // s259 ganha "voltar" para o s257; excluir o s257 → o substituto seria o próprio s259 (s258 é oculto)
    const back = run(doc, setSlideNotes, { slide: 'demo.s259', notes: 'x' }).doc;
    const withBack = createDoc(back.project, [
      {
        ...sectionFiles(back)[0]!,
        slides: sectionFiles(back)[0]!.slides.map((s) =>
          s.id === 'demo.s259'
            ? {
                ...s,
                objects: [
                  ...s.objects,
                  {
                    id: 'demo.s259/99',
                    name: 'Voltar',
                    kind: 'hotspot',
                    x: 0,
                    y: 0,
                    w: 50,
                    h: 50,
                    on: { click: [{ do: 'goto', slide: 'demo.s257' }] },
                  } as SceneObject,
                ],
              }
            : s,
        ),
      },
    ]);
    const r = run(withBack, deleteSlides, { ids: ['demo.s257'], references: 'retarget' });
    expect(readObject(r.doc, 'demo.s259', 'demo.s259/99')!.on?.click).toEqual([{ do: 'goto', slide: 'demo.s256' }]);
    expect(r.messages.join('\n')).toMatch(/ANTERIOR/);
    expectValid(r.doc);
  });

  it('excluir a tela de Pausa avisa; mover a Pausa para outro capítulo é recusado', () => {
    const { project, sections } = fixtureProject();
    const two: Slide = { ...emptySlide('two.s1'), background: { type: 'solid', color: '#000000' } };
    const p2: Project = {
      ...project,
      chapters: [
        { ...project.chapters[0]!, pauseSlide: 'demo.s258' },
        {
          id: 'two',
          title: 'Dois',
          start: 'two.s1',
          sections: [{ id: 'main', title: 'Principal', file: 'chapters/two/main.json', slides: ['two.s1'] }],
        },
      ],
    };
    const doc = createDoc(p2, [...sections, { format: 'novelo/1', chapter: 'two', section: 'main', slides: [two] }]);
    expectValid(doc);
    expect(() =>
      run(doc, moveSlides, { ids: ['demo.s258'], to: { chapter: 'two', section: 'main', index: 0 } }),
    ).toThrow(/Pausa/);
    const r = run(doc, deleteSlides, { ids: ['demo.s258'] });
    expect(r.doc.project.chapters[0]!.pauseSlide).toBeUndefined();
    expect(r.messages.join('\n')).toMatch(/tela de Pausa do capítulo "Demonstração"/);
    expectValid(r.doc);
  });

  it('slides nunca gravados (unsaved) não ganham redirecionamento; nada de objeto vazio no project.json', () => {
    const doc = fixtureDoc();
    const created = run(doc, newSlide, {}, selectSlide('demo.s256'));
    const fresh = created.selection!.slide!;
    const gone = run(created.doc, deleteSlides, { ids: [fresh], unsaved: [fresh] });
    expect(gone.doc.project.redirects).toEqual(doc.project.redirects);
    expect(gone.doc.project).toEqual(doc.project);
    // o mesmo slide SEM `unsaved` ganharia redirecionamento
    const kept = run(created.doc, deleteSlides, { ids: [fresh] });
    expect(kept.doc.project.redirects?.slides?.[fresh]).toBe('demo.s257');
  });

  it('Mover slides: posição de soltar antes de tirar os movidos; ocultos ressincronizados', () => {
    const doc = fixtureDoc();
    const r = run(doc, moveSlides, {
      ids: ['demo.s259', 'demo.s258'],
      to: { chapter: 'demo', section: 'main', index: 0 },
    });
    expect(order(r.doc)).toEqual(['demo.s258', 'demo.s259', 'demo.s256', 'demo.s257']);
    expect(hiddenList(r.doc)).toEqual(['demo.s258']);
    const down = run(doc, moveSlides, { ids: ['demo.s256'], to: { chapter: 'demo', section: 'main', index: 3 } });
    expect(order(down.doc)).toEqual(['demo.s257', 'demo.s258', 'demo.s256', 'demo.s259']);
    expectValid(r.doc);
  });

  it('Mover entre capítulos; o slide inicial não sai do capítulo dele', () => {
    const { project, sections } = fixtureProject();
    const extra = emptySlide('extra.s1');
    const p: Project = {
      ...project,
      chapters: [
        ...project.chapters,
        {
          id: 'extra',
          title: 'Extra',
          start: 'extra.s1',
          sections: [{ id: 'a', title: 'A', file: 'chapters/extra/a.json', slides: ['extra.s1'] }],
        },
      ],
    };
    const doc = createDoc(p, [...sections, { format: 'novelo/1', chapter: 'extra', section: 'a', slides: [extra] }]);
    const r = run(doc, moveSlides, { ids: ['demo.s257'], to: { chapter: 'extra', section: 'a', index: 1 } });
    expect(r.doc.project.chapters[1]!.sections[0]!.slides).toEqual(['extra.s1', 'demo.s257']);
    expectValid(r.doc);
    expect(() =>
      run(doc, moveSlides, { ids: ['demo.s256'], to: { chapter: 'extra', section: 'a', index: 0 } }),
    ).toThrow(/inicial/);
    expect(() =>
      run(doc, moveSlides, { ids: ['extra.s1'], to: { chapter: 'demo', section: 'main', index: 0 } }),
    ).toThrow(CommandError);
  });

  it('Ocultar/mostrar slide mantém Section.hidden na ordem dos slides', () => {
    const doc = fixtureDoc();
    const a = run(doc, setSlidesHidden, { ids: ['demo.s257'], hidden: true }).doc;
    expect(hiddenList(a)).toEqual(['demo.s257', 'demo.s258']);
    const b = run(a, setSlidesHidden, { ids: ['demo.s257', 'demo.s258'], hidden: false }).doc;
    expect(hiddenList(b)).toBeUndefined();
    expectValid(b);
    // sem mudança = sem patch
    expect(run(doc, setSlidesHidden, { ids: ['demo.s258'], hidden: true }).patches).toEqual([]);
  });

  it('Anotações: grava, apaga quando vazia, sem patch se igual', () => {
    const doc = fixtureDoc();
    const a = run(doc, setSlideNotes, { slide: 'demo.s256', notes: 'lembrar da música' }).doc;
    expect(a.slides['demo.s256']!.notes).toBe('lembrar da música');
    expect('notes' in run(a, setSlideNotes, { slide: 'demo.s256', notes: '' }).doc.slides['demo.s256']!).toBe(false);
    expect(run(a, setSlideNotes, { slide: 'demo.s256', notes: 'lembrar da música' }).patches).toEqual([]);
  });

  it('comandos recusam seção ainda não carregada', () => {
    const { project } = fixtureProject();
    expect(() => run(createDoc(project), newSlide, {}, selectSlide('demo.s256'))).toThrow(/carregando/);
  });
});

describe('comandos de objeto', () => {
  it('Mover/girar/espelhar no referencial do pai; padrões saem do JSON; nada muda = sem patch', () => {
    const doc = fixtureDoc();
    const r = run(doc, transformObjects, {
      slide: 'demo.s257',
      items: [
        { id: 'demo.s257/5', x: 50, y: 370, w: -10 },
        { id: 'demo.s257/8', rot: 360, flipH: false },
      ],
    });
    const box = readObject(r.doc, 'demo.s257', 'demo.s257/5')!;
    expect([box.x, box.y, box.w]).toEqual([50, 370, 0]);
    const arrow = readObject(r.doc, 'demo.s257', 'demo.s257/8')!;
    expect('rot' in arrow).toBe(false);
    expect('flipH' in arrow).toBe(false);
    expectValid(r.doc);
    const same = run(doc, transformObjects, { slide: 'demo.s257', items: [{ id: 'demo.s257/5', x: 40 }] });
    expect(same.patches).toEqual([]);
  });

  it('Excluir objeto leva junto as animações, o build e os filhos', () => {
    const doc = fixtureDoc();
    const r = run(doc, deleteObjects, { slide: 'demo.s257', ids: ['demo.s257/5', 'demo.s257/7'] });
    const s = r.doc.slides['demo.s257']!;
    expect(s.objects.map((o) => o.id)).toEqual(['demo.s257/9']);
    expect(s.timeline).toBeUndefined();
    expectValid(r.doc);
    expect(() => run(doc, deleteObjects, { slide: 'demo.s257', ids: ['demo.s256/3'] })).toThrow(CommandError);
  });

  it('Organizar (reorderList): frente, trás, avançar, recuar com vários selecionados', () => {
    const list = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
    expect(reorderList(list, new Set(['b', 'd']), 'front').map((o) => o.id)).toEqual(['a', 'c', 'e', 'b', 'd']);
    expect(reorderList(list, new Set(['b', 'd']), 'back').map((o) => o.id)).toEqual(['b', 'd', 'a', 'c', 'e']);
    expect(reorderList(list, new Set(['b', 'd']), 'forward').map((o) => o.id)).toEqual(['a', 'c', 'b', 'e', 'd']);
    expect(reorderList(list, new Set(['b', 'd']), 'backward').map((o) => o.id)).toEqual(['b', 'a', 'd', 'c', 'e']);
    expect(reorderList(list, new Set(['e']), 'forward').map((o) => o.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('Trazer para a Frente reordena dentro do pai', () => {
    const doc = fixtureDoc();
    const r = run(doc, reorderObjects, { slide: 'demo.s257', ids: ['demo.s257/5'], op: 'front' });
    expect(r.doc.slides['demo.s257']!.objects.map((o) => o.id)).toEqual(['demo.s257/7', 'demo.s257/9', 'demo.s257/5']);
    expectValid(r.doc);
    expect(run(r.doc, reorderObjects, { slide: 'demo.s257', ids: ['demo.s257/5'], op: 'front' }).patches).toEqual([]);
  });

  it('Duplicar objeto: grupo copiado com filhos de ID novo, deslocado, logo acima do original', () => {
    const doc = fixtureDoc();
    const r = run(doc, duplicateObjects, { slide: 'demo.s257', ids: ['demo.s257/7'] });
    const objs = r.doc.slides['demo.s257']!.objects;
    expect(objs).toHaveLength(4);
    const copy = objs[2]!;
    expect(copy.name).toBe('Next');
    expect(copy.x).toBe(880 + DUPLICATE_OFFSET_PT);
    expect(copy.kind === 'group' && copy.children[0]!.id).not.toBe('demo.s257/8');
    expect(r.selection?.objects).toEqual([copy.id]);
    expectValid(r.doc);
  });

  it('Painel de Seleção: renomear (sem nome vazio), ocultar/mostrar', () => {
    const doc = fixtureDoc();
    const a = run(doc, renameObject, { slide: 'demo.s256', id: 'demo.s256/3', name: '  Jogar  ' }).doc;
    expect(readObject(a, 'demo.s256', 'demo.s256/3')!.name).toBe('Jogar');
    expect(() => run(doc, renameObject, { slide: 'demo.s256', id: 'demo.s256/3', name: ' ' })).toThrow(CommandError);
    const b = run(doc, setObjectsHidden, { slide: 'demo.s257', ids: ['demo.s257/9'], hidden: false }).doc;
    expect('hidden' in readObject(b, 'demo.s257', 'demo.s257/9')!).toBe(false);
  });

  it('Editar texto troca o TextBody e marca a imagem pronta como desatualizada', () => {
    const { project, sections } = fixtureProject();
    const file = structuredClone(sections[0]!) as SectionFile;
    const box = file.slides[1]!.objects[0] as ShapeObject;
    box.raster = { asset: 'b0bddbff73a4d537', reason: 'decorativeFont' };
    const doc = createDoc(project, [file]);
    const text = {
      ...box.text!,
      paragraphs: [{ runs: [{ text: 'Olá', font: 'Comic Sans MS', size: 20, color: '#FFFFFF' }] }],
    };
    const r = run(doc, setTextBody, { slide: 'demo.s257', id: 'demo.s257/5', text });
    const after = r.doc.slides['demo.s257']!.objects[0] as ShapeObject;
    expect(after.text?.paragraphs[0]?.runs[0]?.text).toBe('Olá');
    expect(after.raster?.stale).toBe(true);
    expect(() => run(doc, setTextBody, { slide: 'demo.s256', id: 'demo.s256/2', text })).toThrow(/formas/);
  });
});

describe('gravação incremental (changedSince)', () => {
  it('só a seção e o project.json mudados', () => {
    const doc = fixtureDoc();
    expect(changedSince(doc, doc)).toEqual({ project: false, sections: [], removed: [] });
    const notes = run(doc, setSlideNotes, { slide: 'demo.s259', notes: 'x' }).doc;
    expect(changedSince(doc, notes)).toEqual({ project: false, sections: ['demo/main'], removed: [] });
    const dup = run(doc, duplicateSlides, {}, selectSlide('demo.s256')).doc;
    expect(changedSince(doc, dup)).toEqual({ project: true, sections: ['demo/main'], removed: [] });
  });

  it('hidratar não suja: o MESMO objeto entra no documento e no gravado', () => {
    const { project, sections } = fixtureProject();
    const empty = createDoc(project);
    const a = hydrateSections(empty, sections);
    const b = hydrateSections(empty, sections);
    expect(a.slides['demo.s256']).toBe(b.slides['demo.s256']);
    expect(Object.isFrozen(a.slides['demo.s256'] as Slide)).toBe(true);
    expect(changedSince(a, b)).toEqual({ project: false, sections: [], removed: [] });
  });
});

describe('revisão do E00: herança do Novo Slide, cópias independentes, desempenho e referências', () => {
  it('Novo Slide herda fundo, música explícita, modo de avanço e kind (sem afterMs/tapActions)', () => {
    const doc = fixtureDoc();
    const afterDialogue = run(doc, newSlide, {}, selectSlide('demo.s257'));
    const a = afterDialogue.doc.slides[order(afterDialogue.doc)[2]!]!;
    expect(a.kind).toBe('dialogue');
    expect(a.advance).toEqual({ onClick: false, tapAnywhere: true });
    expect('bgm' in a).toBe(false);
    expectValid(afterDialogue.doc);

    const afterSystem = run(doc, newSlide, {}, selectSlide('demo.s256'));
    const b = afterSystem.doc.slides[order(afterSystem.doc)[1]!]!;
    expect(b.kind).toBeUndefined(); // system/minigame não são herdados (tiram o autosave)
    expect(b.advance).toEqual({ onClick: false }); // hub/quiosque gera quiosque
    expect(b.bgm).toBeNull(); // silêncio explícito continua explícito
    expectValid(afterSystem.doc);

    const afterTimed = run(doc, newSlide, {}, selectSlide('demo.s259'));
    const c = afterTimed.doc.slides[order(afterTimed.doc)[4]!]!;
    expect(c.kind).toBe('cutscene');
    expect(c.advance).toEqual({ onClick: false }); // o "Após 3 s" era daquele slide

    const atStart = run(doc, newSlide, { section: { chapter: 'demo', section: 'main' } });
    const d = atStart.doc.slides[order(atStart.doc)[0]!]!;
    expect(d.advance).toEqual({ onClick: false, tapAnywhere: true });
    expect(d.background).toEqual({ type: 'solid', color: '#FFFFFF' });
  });

  it('Duplicar OBJETO tira a identity (dele e dos filhos); duplicar SLIDE mantém', () => {
    const { project, sections } = fixtureProject();
    const file = structuredClone(sections[0]!) as SectionFile;
    const group = file.slides[1]!.objects[1]!;
    group.identity = 'demo:Next';
    if (group.kind === 'group') group.children[0]!.identity = 'demo:Seta';
    const doc = createDoc(project, [file]);
    const r = run(doc, duplicateObjects, { slide: 'demo.s257', ids: ['demo.s257/7'] });
    const copy = r.doc.slides['demo.s257']!.objects[2]!;
    const identities: (string | undefined)[] = [];
    forEachObject([copy], (o) => identities.push(o.identity));
    expect(identities).toEqual([undefined, undefined]);
    expectValid(r.doc);
    const slideCopy = run(doc, duplicateSlides, {}, selectSlide('demo.s257'));
    const dup = slideCopy.doc.slides[order(slideCopy.doc)[2]!]!;
    expect(dup.objects[1]!.identity).toBe('demo:Next');
  });

  it('Excluir/duplicar/ocultar trocam a lista da seção por inteiro (poucos patches)', () => {
    const doc = fixtureDoc();
    const del = run(doc, deleteSlides, { ids: ['demo.s257'] });
    // slides (1) + seção.slides (1) + start? não + redirects (1–2): nada de um patch por índice
    expect(del.patches.length).toBeLessThanOrEqual(4);
    const dup = run(doc, duplicateSlides, { ids: ['demo.s256', 'demo.s257'] });
    expect(dup.patches.length).toBeLessThanOrEqual(4);
    const hide = run(doc, setSlidesHidden, { ids: ['demo.s256', 'demo.s257'], hidden: true });
    expect(hide.patches.length).toBeLessThanOrEqual(3);
    for (const r of [del, dup, hide]) expectValid(r.doc, true);
  });

  it('índice de referências: quem tem link para um slide/objeto (memoizado por slide)', () => {
    const doc = fixtureDoc();
    const toSlide = incomingSlideRefs(doc, new Set(['demo.s257']));
    expect(toSlide.get('demo.s257')).toEqual(['demo.s256']);
    expect(countRefs(incomingSlideRefs(doc, new Set(['demo.s257']), new Set(['demo.s256'])))).toBe(0);
    expect(refsOf(doc.slides['demo.s256']!)).toBe(refsOf(doc.slides['demo.s256']!)); // memo
    const toObject = incomingObjectRefs(doc, new Set(['demo.s257/5']));
    expect(countRefs(toObject)).toBeGreaterThan(0); // animação + build do próprio slide
  });

  it('slide visto (F4 = o próprio slide) e objeto editável pelo helper', () => {
    const doc = fixtureDoc();
    expect(viewSlide(doc, 'demo.s257')).toBe(doc.slides['demo.s257']);
    expect(viewSlide(doc, null)).toBeNull();
    expect(dependentsOf(doc, 'demo.s257')).toEqual([]);
  });
});
