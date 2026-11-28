/**
 * Depois da F8 — pedidos PE25–PE37 do jogo de teste (`docs/CONTRATO_MUDANCAS.md`, "Depois da F8: pedidos das telas
 * desenhadas e do jogador"): os campos OPCIONAIS novos do formato, de uma vez. Cada campo tem o caso positivo, o
 * negativo do validador e a compatibilidade (o projeto sem o campo valida e resolve IGUAL). Mais: a reserva do
 * `return` nos percursos (`forEachReference`/`remapIds`), a pausa comum num `launcher` sem aviso (PE35), o encaixe do
 * retrato no resolvedor (PE29).
 *
 * Tudo SINTÉTICO: a fixture `fixtures/f8` (ANA, CAIO, `cap1`/`abertura`/`parque`).
 */
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  childActionLists,
  forEachReference,
  portraitFitCrop,
  remapIds,
  resolveSlide,
  validateProject,
  validateSectionFile,
  type Action,
  type Project,
  type SectionFile,
  type Slide,
  type ValidationResult,
} from '../src/index.ts';
import { loadF8 } from './fixture.ts';

const PNG = 'b0bddbff73a4d537';

function f8(): { project: Project; sections: SectionFile[] } {
  const x = loadF8();
  return { project: x.project as Project, sections: x.sections as SectionFile[] };
}
const errorsOf = (r: ValidationResult<unknown>): string[] =>
  r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`);
const slideOf = (sections: SectionFile[], id: string): Slide => {
  for (const s of sections) for (const sl of s.slides) if (sl.id === id) return sl;
  throw new Error(`slide ${id} não está na fixture`);
};
const lookupOf = (sections: SectionFile[]) => (id: string) => {
  for (const s of sections) for (const sl of s.slides) if (sl.id === id) return sl;
  return undefined;
};
/** Valida o projeto e as seções; devolve os erros dos dois. */
const errorsAll = (project: Project, sections: SectionFile[]): string[] => [
  ...errorsOf(validateProject(project)),
  ...sections.flatMap((s) => errorsOf(validateSectionFile(s))),
];
/** Põe as ações no 'Ao entrar' do slide (o validador confere as ações igual em qualquer lugar). */
const withClick = (sections: SectionFile[], slide: string, click: Action[]): void => {
  slideOf(sections, slide).onEnter = click;
};

describe('PE25–PE37 — campos novos (positivo e negativo)', () => {
  it('a fixture f8 sem nenhum campo novo valida sem erro (compatibilidade)', () => {
    const { project, sections } = f8();
    expect(errorsAll(project, sections)).toEqual([]);
  });

  it('PE30: startChapter.until só com replay; PlayerSettings.replayUntil', () => {
    const { project, sections } = f8();
    withClick(sections, 'menu.s1', [
      { do: 'startChapter', chapter: 'cap1', mode: 'replay', at: 'cap1.s5', until: 'section' },
      { do: 'startChapter', chapter: 'cap1', mode: 'replay', until: 'chapter' },
    ]);
    project.player.replayUntil = 'chapter';
    expect(errorsAll(project, sections)).toEqual([]);
    const bad = f8();
    withClick(bad.sections, 'menu.s1', [{ do: 'startChapter', chapter: 'cap1', mode: 'start', until: 'chapter' }]);
    expect(errorsAll(bad.project, bad.sections).join('\n')).toMatch(/"until" só vale com mode "replay"/);
    const bad2 = f8();
    withClick(bad2.sections, 'menu.s1', [
      { do: 'startChapter', chapter: 'cap1', mode: 'replay', until: 'cena' as never },
    ]);
    (bad2.project.player as { replayUntil?: unknown }).replayUntil = 'capitulo';
    const errs = errorsAll(bad2.project, bad2.sections).join('\n');
    expect(errs).toMatch(/until/);
    expect(errs).toMatch(/replayUntil/);
  });

  it('PE31: confirm em menu e newGame; save/load no slot quick (sem campo novo)', () => {
    const { project, sections } = f8();
    withClick(sections, 'cap1.s1', [
      { do: 'menu', menu: 'title', confirm: true },
      { do: 'newGame', confirm: true },
      { do: 'save', slot: 'quick' },
      { do: 'load', slot: 'quick' },
    ]);
    expect(errorsAll(project, sections)).toEqual([]);
    const bad = f8();
    withClick(bad.sections, 'cap1.s1', [{ do: 'menu', menu: 'title', confirm: 'sim' as never }]);
    expect(errorsAll(bad.project, bad.sections).join('\n')).toMatch(/confirm/);
  });

  it('PE34: return.else (reserva) valida e é percorrida (forEachReference, remapIds, childActionLists)', () => {
    const { project, sections } = f8();
    const ret: Action = { do: 'return', fallback: 'none', else: [{ do: 'goto', slide: 'cap1.s1' }] };
    withClick(sections, 'cap1.s2', [ret]);
    expect(errorsAll(project, sections)).toEqual([]);
    expect(childActionLists(ret)).toEqual([[{ do: 'goto', slide: 'cap1.s1' }]]);
    const s2 = slideOf(sections, 'cap1.s2');
    const seen: string[] = [];
    forEachReference(s2, (ref) => {
      if (ref.kind === 'slide' && ref.where.includes('onEnter')) seen.push(ref.id);
    });
    expect(seen).toContain('cap1.s1');
    const moved = remapIds(s2, { slides: new Map([['cap1.s1', 'cap1.sNOVO']]) });
    const click = moved.onEnter?.[0] as Extract<Action, { do: 'return' }>;
    expect(click.else?.[0]).toEqual({ do: 'goto', slide: 'cap1.sNOVO' });
    const bad = f8();
    withClick(bad.sections, 'cap1.s2', [{ do: 'return', else: { do: 'next' } as never }]);
    expect(errorsAll(bad.project, bad.sections).join('\n')).toMatch(/else/);
  });

  it('PE32/PE33/PE29: readingScale, ChoiceMenu.align, LayoutSlot.fit, AssetEntry.focus', () => {
    const { project, sections } = f8();
    const fala = (project.layouts ?? []).find((l) => (l.slots ?? []).some((s) => s.role === 'portrait'));
    const slot = fala?.slots?.find((s) => s.role === 'portrait');
    if (!slot) throw new Error('fixture sem vaga portrait');
    slot.fit = 'cover';
    (project.assets[PNG] as { focus?: unknown }).focus = { x: 0.5, y: 0.25 };
    const textObj = sections
      .flatMap((s) => s.slides)
      .flatMap((s) => s.objects)
      .find((o) => o.kind === 'shape' && o.text);
    if (!textObj || textObj.kind !== 'shape' || !textObj.text) throw new Error('fixture sem texto');
    textObj.text.readingScale = true;
    const withChoices = sections.flatMap((s) => s.slides).find((s) => s.choices);
    if (withChoices?.choices) withChoices.choices.align = 'top';
    expect(errorsAll(project, sections)).toEqual([]);
    // negativos
    slot.fit = 'esticar' as never;
    (project.assets[PNG] as { focus?: unknown }).focus = { x: 2, y: 0 };
    textObj.text.readingScale = 'sim' as never;
    if (withChoices?.choices) withChoices.choices.align = 'topo' as never;
    const errs = errorsAll(project, sections).join('\n');
    expect(errs).toMatch(/fit/);
    expect(errs).toMatch(/focus/);
    expect(errs).toMatch(/readingScale/);
    if (withChoices) expect(errs).toMatch(/align/);
  });
});

describe('PE35 — a pausa comum num capítulo launcher', () => {
  const pauseWarnings = (project: Project, sections: SectionFile[]): string[] =>
    checkProjectIntegrity(project, sections)
      .filter((i) => /slide de pausa/.test(i.message))
      .map((i) => `${i.severity} ${i.path}`);

  it('pauseSlide de um launcher: sem aviso; de outro capítulo de história: aviso (como antes)', () => {
    const { project, sections } = f8();
    const cap1 = project.chapters.find((c) => c.id === 'cap1');
    const cap2 = project.chapters.find((c) => c.id === 'cap2');
    if (!cap1 || !cap2) throw new Error('fixture');
    cap1.pauseSlide = 'menu.s1';
    cap2.pauseSlide = 'menu.s1';
    expect(pauseWarnings(project, sections)).toEqual([]);
    cap2.pauseSlide = 'cap1.s6';
    expect(pauseWarnings(project, sections)).toEqual(['warning $.chapters[2].pauseSlide']);
  });
});

describe('PE29 — encaixe do retrato (portraitFitCrop e resolvedor)', () => {
  it('contain: a imagem inteira, centrada (recorte negativo); cover: cobre, centrado no foco e preso às bordas', () => {
    // caixa 80×80, imagem 400×800 (retrato em pé)
    expect(portraitFitCrop('contain', { w: 80, h: 80 }, { w: 400, h: 800 })).toEqual({ l: -0.5, t: 0, r: -0.5, b: 0 });
    expect(portraitFitCrop('cover', { w: 80, h: 80 }, { w: 400, h: 800 })).toEqual({ l: 0, t: 0.25, r: 0, b: 0.25 });
    expect(portraitFitCrop('cover', { w: 80, h: 80 }, { w: 400, h: 800 }, { x: 0.5, y: 0.2 })).toEqual({
      l: 0,
      t: 0,
      r: 0,
      b: 0.5,
    });
    expect(portraitFitCrop('cover', { w: 80, h: 80 }, { w: 400, h: 800 }, { x: 0.5, y: 0.6 })).toEqual({
      l: 0,
      t: 0.35,
      r: 0,
      b: 0.15,
    });
    // caixa larga, imagem quadrada
    expect(portraitFitCrop('contain', { w: 200, h: 100 }, { w: 50, h: 50 })).toEqual({ l: -0.5, t: 0, r: -0.5, b: 0 });
    // medida inválida = estica como antes
    expect(portraitFitCrop('cover', { w: 0, h: 80 }, { w: 400, h: 800 })).toBeNull();
    expect(portraitFitCrop('cover', { w: 80, h: 80 }, { w: Number.NaN, h: 800 })).toBeNull();
  });

  it('o resolvedor grava o recorte com as dimensões da imagem; sem fit ou sem dimensões = igual a antes', () => {
    const { project, sections } = f8();
    const lookup = lookupOf(sections);
    const imageOf = (p: Project) =>
      resolveSlide(p, 'cap1.s2', lookup).slide.objects.find((o) => o.id === 'layout:fala/5');
    const before = imageOf(project);
    // sem fit: nada muda
    project.assets[PNG] = { ...(project.assets[PNG] as Project['assets'][string]), w: 400, h: 800 };
    expect(imageOf(project)).toEqual(before);
    // com fit cover + foco
    const slot = project.layouts?.flatMap((l) => l.slots ?? []).find((s) => s.object === 'layout:fala/5');
    if (!slot) throw new Error('fixture');
    slot.fit = 'cover';
    (project.assets[PNG] as { focus?: unknown }).focus = { x: 0.5, y: 0.2 };
    const fitted = imageOf(project);
    expect(fitted?.kind).toBe('image');
    if (fitted?.kind === 'image') expect(fitted.image.crop).toEqual({ l: 0, t: 0, r: 0, b: 0.5 });
    // contexto sem assets (o palco do editor, o offline): estica como antes
    const noAssets = { stage: project.stage, characters: project.characters, layouts: project.layouts };
    const plain = resolveSlide(noAssets, 'cap1.s2', lookup).slide.objects.find((o) => o.id === 'layout:fala/5');
    expect(plain).toEqual(before);
  });
});
