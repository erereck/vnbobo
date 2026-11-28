// @vitest-environment node
/**
 * Seções e capítulos (`commands/sections.ts`) + gravação incremental: `changedSince` lista
 * EXATAMENTE as seções tocadas (e `removed`, os arquivos que saíram) — 20+ cenários.
 */
import { describe, expect, it } from 'vitest';
import { reparentObjects, transformObjects } from '../src/doc/commands/objects.ts';
import { addCharacter, setProjectInfo } from '../src/doc/commands/project.ts';
import {
  addChapter,
  addSection,
  deleteSection,
  DEFAULT_SECTION_TITLE,
  moveSection,
  renameSection,
  setChapter,
} from '../src/doc/commands/sections.ts';
import {
  deleteSlides,
  duplicateSlides,
  moveSlides,
  newSlide,
  setSlideNotes,
  setSlidesHidden,
} from '../src/doc/commands/slides.ts';
import { changedSince, createDoc, isFullyLoaded, sectionFileOf, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { expectDocValid, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

function open(): { s: EditorStore; st: () => ReturnType<EditorStore['getState']>; saved: EditorDoc } {
  const s = createEditorStore({ newUlid: seqUlid(), idle: null });
  const doc = syntheticDoc();
  s.getState().open(doc, 'sintetico');
  return { s, st: () => s.getState(), saved: doc };
}

const sectionsOf = (doc: EditorDoc, chapter: string): { id: string; slides: string[]; hidden?: string[] }[] =>
  doc.project.chapters
    .find((c) => c.id === chapter)!
    .sections.map((x) => ({
      id: x.id,
      slides: x.slides,
      ...(x.hidden ? { hidden: x.hidden } : {}),
    }));

describe('seções', () => {
  it('Adicionar Seção num slide = a seção nova leva ele e os seguintes; ocultos acompanham; slug único', () => {
    const { st } = open();
    expect(st().dispatch(addSection, { before: 'a.s3', title: 'Começo da Aventura' })).toBe(true);
    const doc = st().doc!;
    expect(sectionsOf(doc, 'a').slice(0, 2)).toEqual([
      { id: 'inicio', slides: ['a.s1', 'a.s2'] },
      { id: 'comeco-da-aventura', slides: ['a.s3', 'a.s4'], hidden: ['a.s3'] },
    ]);
    expect(doc.project.chapters[0]!.sections[1]!.file).toBe('chapters/a/comeco-da-aventura.json');
    expect(doc.loaded['a/comeco-da-aventura']).toBe(true);
    expectDocValid(doc);
    // título repetido = slug com sufixo; sem título = "Seção sem Título"
    st().dispatch(addSection, { before: 'a.s4', title: 'Começo da Aventura' });
    st().dispatch(addSection, { chapter: 'b' });
    const ids = st().doc!.project.chapters.flatMap((c) => c.sections.map((x) => x.id));
    expect(ids).toContain('comeco-da-aventura-2');
    expect(st().doc!.project.chapters[1]!.sections.at(-1)!.title).toBe(DEFAULT_SECTION_TITLE);
    expect(st().doc!.project.chapters[1]!.sections.at(-1)!.slides).toEqual([]);
    expectDocValid(st().doc!);
  });

  it('Adicionar Seção no 1º slide de uma seção deixa a de origem vazia (como o PowerPoint) e a seção vazia grava/valida', () => {
    const { st } = open();
    st().dispatch(addSection, { before: 'a.s5', title: 'Hub' });
    expect(sectionsOf(st().doc!, 'a').find((x) => x.id === 'meio')!.slides).toEqual([]);
    expect(sectionFileOf(st().doc!, 'a', 'meio')!.slides).toEqual([]);
    expectDocValid(st().doc!);
  });

  it('Renomear muda só o título (ID e arquivo ficam); nome vazio é recusado', () => {
    const { st } = open();
    st().dispatch(renameSection, { chapter: 'a', section: 'meio', title: ' Parte do meio ' });
    const sec = st().doc!.project.chapters[0]!.sections[1]!;
    expect(sec).toMatchObject({ id: 'meio', title: 'Parte do meio', file: 'chapters/a/meio.json' });
    expect(st().dispatch(renameSection, { chapter: 'a', section: 'meio', title: '  ' })).toBe(false);
  });

  it('Mover seção dentro do capítulo e para outro capítulo (arquivo vai para a pasta nova); guardas de início/Pausa/capítulo vazio', () => {
    const { st } = open();
    st().dispatch(moveSection, { chapter: 'a', section: 'extra', to: { chapter: 'a', index: 0 } });
    expect(sectionsOf(st().doc!, 'a').map((x) => x.id)).toEqual(['extra', 'inicio', 'meio']);
    st().undo();
    // a seção "extra" tem a tela de Pausa (a.s9): não sai do capítulo
    expect(st().dispatch(moveSection, { chapter: 'a', section: 'extra', to: { chapter: 'b', index: 1 } })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/Pausa/);
    st().dispatch(setChapter, { chapter: 'a', pauseSlide: null });
    expect(st().dispatch(moveSection, { chapter: 'a', section: 'extra', to: { chapter: 'b', index: 1 } })).toBe(true);
    const b = st().doc!.project.chapters[1]!;
    expect(b.sections.map((x) => [x.id, x.file])).toEqual([
      ['principal', 'chapters/b/principal.json'],
      ['extra', 'chapters/b/extra.json'],
    ]);
    expect(st().doc!.loaded['b/extra']).toBe(true);
    expect(st().doc!.loaded['a/extra']).toBeUndefined();
    expectDocValid(st().doc!);
    // a seção com o início do capítulo não sai
    expect(st().dispatch(moveSection, { chapter: 'a', section: 'inicio', to: { chapter: 'b', index: 0 } })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/inicial/);
  });

  it('Excluir seção: slides vão para a ANTERIOR (a 1ª manda para a seguinte); a única do capítulo é recusada; "e slides" exclui como o Excluir Slide', () => {
    const { st } = open();
    st().dispatch(deleteSection, { chapter: 'a', section: 'meio' });
    expect(sectionsOf(st().doc!, 'a')).toEqual([
      { id: 'inicio', slides: ['a.s1', 'a.s2', 'a.s3', 'a.s4', 'a.s5', 'a.s6', 'a.s7', 'a.s8'], hidden: ['a.s3'] },
      { id: 'extra', slides: ['a.s9', 'a.s10'] },
    ]);
    expectDocValid(st().doc!);
    st().undo();
    st().dispatch(deleteSection, { chapter: 'a', section: 'inicio' });
    expect(sectionsOf(st().doc!, 'a')[0]).toEqual({
      id: 'meio',
      slides: ['a.s1', 'a.s2', 'a.s3', 'a.s4', 'a.s5', 'a.s6', 'a.s7', 'a.s8'],
      hidden: ['a.s3'],
    });
    expectDocValid(st().doc!);
    st().undo();
    expect(st().dispatch(deleteSection, { chapter: 'b', section: 'principal' })).toBe(false);
    // "Remover Seção e Slides": a Pausa sai com aviso; redirecionamentos de save gravados
    expect(st().dispatch(deleteSection, { chapter: 'a', section: 'extra', slides: 'delete' })).toBe(true);
    const doc = st().doc!;
    expect(sectionsOf(doc, 'a').map((x) => x.id)).toEqual(['inicio', 'meio']);
    expect(doc.slides['a.s9']).toBeUndefined();
    expect(doc.project.chapters[0]!.pauseSlide).toBeUndefined();
    expect(Object.keys(doc.project.redirects?.slides ?? {})).toEqual(['a.s9', 'a.s10']);
    expect(
      st()
        .messages.map((m) => m.text)
        .join('\n'),
    ).toMatch(/tela de Pausa/);
    expectDocValid(doc);
  });

  it('seção ainda não lida não é mexida', () => {
    const s = createEditorStore({ newUlid: seqUlid(), idle: null });
    const full = syntheticDoc();
    s.getState().open({ ...full, loaded: { 'a/inicio': true } });
    expect(isFullyLoaded(s.getState().doc!)).toBe(false);
    expect(s.getState().dispatch(deleteSection, { chapter: 'a', section: 'meio' })).toBe(false);
    expect(s.getState().messages.at(-1)?.text).toMatch(/carregando/);
  });

  it('"Remover Seção e Slides" ainda carregando: exclui mantendo os links e AVISA que podem ter quebrado (revisão do E01)', () => {
    const { project, sections } = syntheticProject();
    const s = createEditorStore({ newUlid: seqUlid(), idle: null });
    // b/principal ainda não chegou — o b.s1 tem `goto a.s4`
    s.getState().open(createDoc(project, sections.slice(0, 3)));
    expect(s.getState().dispatch(deleteSection, { chapter: 'a', section: 'inicio', slides: 'delete' })).toBe(true);
    const msg = s.getState().messages.at(-1)!;
    expect(msg.level).toBe('warning');
    expect(msg.text).toMatch(/ainda está carregando: links de outras seções .* podem ter ficado quebrados/);
    expect(msg.historyId).toBe(s.getState().history.past.at(-1)!.id);
    s.getState().hydrate(sections.slice(3));
    // o link ficou de fato quebrado (o Verificar mostra); Ctrl+Z devolve tudo
    expect(JSON.stringify(s.getState().doc!.slides['b.s1'])).toContain('"a.s4"');
    expect(s.getState().doc!.slides['a.s4']).toBeUndefined();
    s.getState().undo();
    expect(s.getState().doc!.slides['a.s4']).toBeDefined();
    expect(s.getState().messages.some((m) => m.id === msg.id)).toBe(false);
    // com tudo carregado: os links são redirecionados e não há esse aviso
    expect(s.getState().dispatch(deleteSection, { chapter: 'a', section: 'inicio', slides: 'delete' })).toBe(true);
    expect(s.getState().messages.at(-1)?.text ?? '').not.toMatch(/carregando/);
    expect(JSON.stringify(s.getState().doc!.slides['b.s1'])).not.toContain('"a.s4"');
    expectDocValid(s.getState().doc!);
  });
});

describe('capítulos', () => {
  it('título, início, Pausa, fim e tipo; padrões ausentes continuam ausentes; slide de outro capítulo é recusado', () => {
    const { st } = open();
    st().dispatch(setChapter, {
      chapter: 'b',
      title: 'Final',
      start: 'b.s3',
      onEnd: 'loop',
      kind: 'launcher',
      pauseSlide: 'b.s2',
    });
    expect(st().doc!.project.chapters[1]).toMatchObject({
      title: 'Final',
      start: 'b.s3',
      onEnd: 'loop',
      kind: 'launcher',
      pauseSlide: 'b.s2',
    });
    expectDocValid(st().doc!);
    const before = st().history.past.length;
    st().dispatch(setChapter, { chapter: 'a', onEnd: 'endShow', kind: 'story' });
    expect(st().history.past.length).toBe(before); // padrões = nada muda
    expect('onEnd' in st().doc!.project.chapters[0]!).toBe(false);
    expect(st().dispatch(setChapter, { chapter: 'a', start: 'b.s1' })).toBe(false);
    expect(st().dispatch(setChapter, { chapter: 'a', title: '' })).toBe(false);
  });

  it('Novo capítulo: ID do título (único), 1 seção, 1 slide em branco "tocar em qualquer lugar", selecionado', () => {
    const { st } = open();
    st().dispatch(addChapter, { title: 'Capítulo A', after: 'a' });
    const c = st().doc!.project.chapters[1]!;
    expect(c.id).toBe('capitulo-a');
    expect(c.sections).toHaveLength(1);
    const slide = st().doc!.slides[c.start]!;
    expect(slide.advance).toEqual({ onClick: false, tapAnywhere: true });
    expect(st().selection.slide).toBe(c.start);
    expect(c.start.startsWith('capitulo-a.s')).toBe(true);
    expectDocValid(st().doc!);
  });
});

describe('changedSince: exatamente as seções tocadas e os arquivos que saíram (20+ cenários)', () => {
  type Expect = { project: boolean; sections: string[] | ((doc: EditorDoc) => string[]); removed?: string[] };
  const cases: [string, (st: () => ReturnType<EditorStore['getState']>) => void, Expect][] = [
    [
      'anotação',
      (st) => st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'x' }),
      { project: false, sections: ['a/inicio'] },
    ],
    [
      'mover objeto',
      (st) => st().dispatch(transformObjects, { slide: 'a.s1', items: [{ id: 'a.s1/30', x: 1 }] }),
      { project: false, sections: ['a/inicio'] },
    ],
    [
      'tirar do grupo',
      (st) => st().dispatch(reparentObjects, { slide: 'a.s1', ids: ['a.s1/11'], parent: null }),
      { project: false, sections: ['a/inicio'] },
    ],
    [
      'ocultar slide',
      (st) => st().dispatch(setSlidesHidden, { ids: ['a.s4'], hidden: true }),
      { project: true, sections: ['a/inicio'] },
    ],
    ['novo slide', (st) => st().dispatch(newSlide, { after: 'a.s5' }), { project: true, sections: ['a/meio'] }],
    [
      'duplicar slide',
      (st) => st().dispatch(duplicateSlides, { ids: ['a.s2'] }),
      { project: true, sections: ['a/inicio'] },
    ],
    [
      'duplicar para outro capítulo',
      (st) => st().dispatch(duplicateSlides, { ids: ['a.s2'], to: { chapter: 'b', section: 'principal', index: 0 } }),
      { project: true, sections: ['b/principal'] },
    ],
    [
      'excluir slide com link (o hub muda)',
      (st) => st().dispatch(deleteSlides, { ids: ['a.s6'], references: 'retarget' }),
      { project: true, sections: ['a/meio'] },
    ],
    [
      'excluir e redirecionar para outro capítulo (o link de b.s1 muda)',
      (st) => st().dispatch(deleteSlides, { ids: ['a.s4'], retargetTo: 'b.s3' }),
      { project: true, sections: ['a/inicio', 'b/principal'] },
    ],
    [
      'mover entre seções',
      (st) => st().dispatch(moveSlides, { ids: ['a.s2'], to: { chapter: 'a', section: 'meio', index: 0 } }),
      { project: true, sections: ['a/inicio', 'a/meio'] },
    ],
    [
      'mover para outro capítulo',
      (st) => st().dispatch(moveSlides, { ids: ['a.s10'], to: { chapter: 'b', section: 'principal', index: 3 } }),
      { project: true, sections: ['a/extra', 'b/principal'] },
    ],
    [
      'renomear seção',
      (st) => st().dispatch(renameSection, { chapter: 'a', section: 'meio', title: 'M' }),
      { project: true, sections: [] },
    ],
    [
      'adicionar seção no meio de outra',
      (st) => st().dispatch(addSection, { before: 'a.s3', title: 'Nova' }),
      { project: true, sections: ['a/inicio', 'a/nova'] },
    ],
    [
      'adicionar seção vazia',
      (st) => st().dispatch(addSection, { chapter: 'b', title: 'Vazia' }),
      { project: true, sections: ['b/vazia'] },
    ],
    [
      'mover seção dentro do capítulo',
      (st) => st().dispatch(moveSection, { chapter: 'a', section: 'meio', to: { chapter: 'a', index: 0 } }),
      { project: true, sections: [] },
    ],
    [
      'mover seção para outro capítulo',
      (st) => {
        st().dispatch(setChapter, { chapter: 'a', pauseSlide: null });
        st().dispatch(moveSection, { chapter: 'a', section: 'extra', to: { chapter: 'b', index: 1 } });
      },
      { project: true, sections: ['b/extra'], removed: ['chapters/a/extra.json'] },
    ],
    [
      'excluir seção (slides para a anterior)',
      (st) => st().dispatch(deleteSection, { chapter: 'a', section: 'extra' }),
      { project: true, sections: ['a/meio'], removed: ['chapters/a/extra.json'] },
    ],
    [
      'excluir seção e slides',
      (st) => st().dispatch(deleteSection, { chapter: 'a', section: 'extra', slides: 'delete' }),
      { project: true, sections: [], removed: ['chapters/a/extra.json'] },
    ],
    [
      'propriedades do capítulo',
      (st) => st().dispatch(setChapter, { chapter: 'a', title: 'A' }),
      { project: true, sections: [] },
    ],
    [
      'novo capítulo',
      (st) => st().dispatch(addChapter, { title: 'Três' }),
      { project: true, sections: ['tres/principal'] },
    ],
    [
      'informações do projeto',
      (st) => st().dispatch(setProjectInfo, { title: 'Outro' }),
      { project: true, sections: [] },
    ],
    ['personagem', (st) => st().dispatch(addCharacter, { name: 'Caio' }), { project: true, sections: [] }],
    [
      'desfazer tudo de volta ao gravado',
      (st) => {
        st().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'x' });
        st().dispatch(addSection, { before: 'a.s3', title: 'Nova' });
        st().undo();
        st().undo();
      },
      { project: false, sections: [] },
    ],
    [
      'excluir seção e desfazer a metade',
      (st) => {
        st().dispatch(deleteSection, { chapter: 'a', section: 'extra' });
        st().dispatch(setSlideNotes, { slide: 'b.s1', notes: 'y' });
        st().undo();
      },
      { project: true, sections: ['a/meio'], removed: ['chapters/a/extra.json'] },
    ],
  ];

  it.each(cases)('%s', (_name, act, want) => {
    const { st, saved } = open();
    act(st);
    const doc = st().doc!;
    const got = changedSince(saved, doc);
    const sections = typeof want.sections === 'function' ? want.sections(doc) : want.sections;
    expect({
      project: got.project,
      sections: [...got.sections].sort(),
      removed: got.removed.map((r) => r.file),
    }).toEqual({
      project: want.project,
      sections: [...sections].sort(),
      removed: want.removed ?? [],
    });
    expectDocValid(doc);
    expect(cases.length).toBeGreaterThanOrEqual(20);
  });
});
