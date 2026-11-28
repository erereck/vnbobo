/**
 * P04 (F5 — slide vinculado): a checagem de sanidade confere o slide RESOLVIDO (FORMATO §5.3.7).
 * Fixture SINTÉTICA `vn` do formato (nada dos jogos). A captura no Edge de um projeto com campos da F5
 * depende do player resolver (P01); aqui, as peças sem navegador: leitura, resolução, expectativas e o
 * que entra na chave do cache.
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import { expectSlide } from '../src/expect.ts';
import { linkedSlideIds, loadProjectFolder, resolveSections } from '../src/run.ts';

const VN = resolve(import.meta.dirname, '..', '..', '..', 'packages', 'format', 'fixtures', 'vn');
const MINIMAL = resolve(import.meta.dirname, '..', '..', '..', 'packages', 'format', 'fixtures', 'minimal');

describe('fidelidade sobre o RESOLVIDO (P04)', () => {
  it('lê projeto com campos da F5 ({ f5: accept }) e resolve: o vinculado tem o palco herdado e as vagas', () => {
    const { project, sections } = loadProjectFolder(VN);
    expect(sections[0]?.slides.find((s) => s.id === 'cena.s2')?.inherits).toEqual({ from: 'cena.s1' });
    const resolved = resolveSections(project, sections);
    const s2 = resolved[0]?.slides.find((s) => s.id === 'cena.s2') as Slide;
    expect(s2.inherits).toBeUndefined();
    expect(s2.objects.map((o) => o.id)).toEqual(expect.arrayContaining(['cena.s1/2', 'cena.s1/3', 'layout:fala/2']));
    // expectativas: os objetos herdados e os da caixa, e a máquina de escrever SINTETIZADA na vaga da fala
    const exp = expectSlide(s2, { stage: project.stage });
    expect(exp.byId.has('cena.s1/2')).toBe(true);
    expect(exp.byId.has('layout:fala/2')).toBe(true);
    const typewriter = exp.effects.filter((e) => e.object === 'layout:fala/2');
    expect(typewriter.length).toBeGreaterThan(0);
    expect(typewriter[0]?.partial).toBe('letters');
    // o slide cru (sem resolver) não tinha nada disso: o que a checagem perderia
    const raw = sections[0]?.slides.find((s) => s.id === 'cena.s2') as Slide;
    expect(expectSlide(raw, { stage: project.stage }).objects).toEqual([]);
  });

  it('slide sem campos da F5 = o MESMO objeto e a MESMA seção (nos jogos importados nada muda: mesma chave de cache)', () => {
    const { project, sections } = loadProjectFolder(MINIMAL);
    const resolved = resolveSections(project, sections);
    expect(resolved.every((s, k) => s === sections[k])).toBe(true);
  });

  it('a chave do cache usa o RESOLVIDO: mudar a BASE muda o que entra na chave de quem herda', () => {
    const { project, sections } = loadProjectFolder(VN);
    const before = JSON.stringify(resolveSections(project, sections)[0]?.slides.find((s) => s.id === 'cena.s5'));
    const edited: SectionFile[] = JSON.parse(JSON.stringify(sections)) as SectionFile[];
    const base = edited[0]?.slides.find((s) => s.id === 'cena.s1') as Slide;
    const sprite = base.objects.find((o) => o.id === 'cena.s1/3');
    if (sprite) sprite.y += 40;
    // o cru da fala 5 não mudou…
    expect(JSON.stringify(edited[0]?.slides.find((s) => s.id === 'cena.s5'))).toBe(
      JSON.stringify(sections[0]?.slides.find((s) => s.id === 'cena.s5')),
    );
    // …mas o resolvido (que entra na chave) mudou: a captura dela é refeita
    const after = JSON.stringify(resolveSections(project, edited)[0]?.slides.find((s) => s.id === 'cena.s5'));
    expect(after).not.toBe(before);
  });

  it('herança que não fecha: erro claro com o slide (nada é conferido em silêncio sobre o cru)', () => {
    const project = JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')) as Project;
    const { sections } = loadProjectFolder(VN);
    const broken: SectionFile[] = JSON.parse(JSON.stringify(sections)) as SectionFile[];
    (broken[0]?.slides.find((s) => s.id === 'cena.s9') as Slide).inherits = { from: 'cena.s99' };
    expect(() => resolveSections(project, broken)).toThrow(/cena\.s9: .*cena\.s99/);
  });
});

describe('camada estrutural só nos slides sem F5 (W9, pedido 4 da V07a)', () => {
  it('os slides com campos da F5 (que herdam objetos com o shapeId da base) ficam fora; os importados entram todos', () => {
    const vn = loadProjectFolder(VN);
    const linked = linkedSlideIds(vn.sections);
    const all = vn.sections.flatMap((s) => s.slides);
    expect(linked.has('cena.s2')).toBe(true);
    expect([...linked].sort()).toEqual(
      all
        .filter((s) => s.inherits || s.line || s.overrides || s.removed || s.layout !== undefined)
        .map((s) => s.id)
        .sort(),
    );
    expect(linkedSlideIds(loadProjectFolder(MINIMAL).sections).size).toBe(0);
  });
});
