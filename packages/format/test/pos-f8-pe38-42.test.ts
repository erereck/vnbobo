/**
 * Depois da F8 — pedidos PE38–PE42 do jogo de teste (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da v0.6
 * (PE38–PE42)"): os campos OPCIONAIS novos do formato e as regras puras. `Chapter.saveable` e `isChapterSaveable`/
 * `isSaveablePlace` (PE40), `Interactions.confirm` (PE38), a função `replaying()` (PE41). Cada um com o positivo, o
 * negativo do validador e a compatibilidade (sem o campo = igual a hoje).
 *
 * Tudo SINTÉTICO: a fixture `fixtures/f8` (título desenhado `menu.s1` num `launcher`; `cap1`, `cap2` de história).
 */
import { describe, expect, it } from 'vitest';
import {
  checkExpr,
  checkProjectIntegrity,
  GAME_FUNCTIONS,
  isChapterSaveable,
  isSaveablePlace,
  validateProject,
  validateSectionFile,
  type Chapter,
  type Project,
  type SectionFile,
  type ValidationResult,
} from '../src/index.ts';
import { loadF8 } from './fixture.ts';

function f8(): { project: Project; sections: SectionFile[] } {
  const x = loadF8();
  return { project: x.project as Project, sections: x.sections as SectionFile[] };
}
const errorsOf = (r: ValidationResult<unknown>): string[] =>
  r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`);
const chapter = (p: Project, id: string): Chapter => {
  const c = p.chapters.find((x) => x.id === id);
  if (!c) throw new Error(`capítulo ${id}`);
  return c;
};

describe('PE40 — Chapter.saveable e a regra do lugar de save', () => {
  it('saveable boolean valida; outro tipo = erro; sem o campo a fixture valida igual', () => {
    const { project } = f8();
    expect(errorsOf(validateProject(project))).toEqual([]);
    chapter(project, 'cap2').saveable = false;
    chapter(project, 'menu').saveable = true;
    expect(errorsOf(validateProject(project))).toEqual([]);
    (chapter(project, 'cap2') as unknown as Record<string, unknown>)['saveable'] = 'nao';
    expect(errorsOf(validateProject(project)).join('\n')).toMatch(/saveable/);
  });

  it('padrão: launcher com titleSlide não grava; launcher sem titleSlide (importado) e story gravam', () => {
    const { project } = f8();
    expect(project.titleSlide).toBe('menu.s1');
    expect(isChapterSaveable(project, chapter(project, 'menu'))).toBe(false);
    expect(isChapterSaveable(project, chapter(project, 'cap1'))).toBe(true);
    const imported = { ...project };
    delete imported.titleSlide;
    expect(isChapterSaveable(imported, chapter(project, 'menu'))).toBe(true);
    expect(isChapterSaveable(project, undefined)).toBe(true);
    // o campo vence o padrão, nos dois sentidos
    expect(isChapterSaveable(project, { kind: 'launcher', saveable: true })).toBe(true);
    expect(isChapterSaveable(project, { kind: 'story', saveable: false })).toBe(false);
  });

  it('isSaveablePlace: titleSlide nunca; capítulo pelo chapterId ou pelas seções; desconhecido grava', () => {
    const { project } = f8();
    expect(isSaveablePlace(project, { slideId: 'menu.s1', chapterId: 'menu' })).toBe(false);
    expect(isSaveablePlace(project, { slideId: 'cap1.s3', chapterId: 'cap1' })).toBe(true);
    // save antigo sem chapterId: o capítulo que contém o slide
    expect(isSaveablePlace(project, { slideId: 'cap1.s3' })).toBe(true);
    chapter(project, 'cap1').saveable = false;
    expect(isSaveablePlace(project, { slideId: 'cap1.s3' })).toBe(false);
    expect(isSaveablePlace(project, { slideId: 'nada.s9' })).toBe(true);
    // sem titleSlide: o título (agora um slide comum de launcher) grava como antes
    const imported = { ...project };
    delete imported.titleSlide;
    expect(isSaveablePlace(imported, { slideId: 'menu.s1', chapterId: 'menu' })).toBe(true);
  });
});

describe('PE38 — Interactions.confirm', () => {
  it('title/chapters/newGame valida; outro valor = erro; integridade sem aviso novo', () => {
    const { project, sections } = f8();
    const menu = sections.find((s) => s.slides.some((x) => x.id === 'menu.s1')) as SectionFile;
    const obj = menu.slides[0]?.objects.find((o) => o.on?.click) as NonNullable<SectionFile['slides'][0]>['objects'][0];
    const before = checkProjectIntegrity(project, sections).map((i) => i.message);
    for (const kind of ['title', 'chapters', 'newGame'] as const) {
      (obj.on as NonNullable<typeof obj.on>).confirm = kind;
      expect(errorsOf(validateSectionFile(menu))).toEqual([]);
    }
    expect(checkProjectIntegrity(project, sections).map((i) => i.message)).toEqual(before);
    (obj.on as Record<string, unknown>)['confirm'] = true;
    expect(errorsOf(validateSectionFile(menu)).join('\n')).toMatch(/confirm/);
  });
});

describe('PE41 — replaying()', () => {
  it('função do jogo sem argumentos; não vale no perfil (unlockWhen)', () => {
    expect(GAME_FUNCTIONS.find((f) => f.name === 'replaying')?.contexts).toEqual(['game']);
    expect(checkExpr('replaying()', 'game')).toBeNull();
    expect(checkExpr('!replaying() && completed("cap1")', 'trigger')).toBeNull();
    expect(checkExpr('replaying(1)', 'game')).toBe('replaying: esperado 0 argumento(s), veio 1');
    expect(checkExpr('replaying()', 'profile')).toMatch(/desconhecida/);
  });
});
