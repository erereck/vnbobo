// @vitest-environment node
/**
 * V05 — MARCO 2 (docs/PLANO_F5.md regra 3): o modelo "Novela visual" do Novo projeto na camada de VN
 * (`templates/projects.ts` `novelaVisualVn`: layout ADV "Caixa padrão" + falas vinculadas). O passo explícito
 * (ligar `LINKED_BY_DEFAULT` e rodar `templates/generate.ts`) foi dado pela V03 (W9, onda 2): a pasta
 * `templates/novela-visual/` = `novelaVisualVn()` (o gerador escolhe pela chave — conferido aqui).
 */
import {
  checkProjectIntegrity,
  createSlideResolver,
  hasF5Fields,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type SectionFile,
  type ShapeObject,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { LINKED_BY_DEFAULT } from '../src/doc/commands/link.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { createDoc } from '../src/doc/model.ts';
import { NOVELA_VISUAL_HUD, withExampleHud } from '../src/hud/example.ts';
import { templateFiles } from '../src/io/templates.ts';
import { novelaVisual, novelaVisualVn } from '../templates/projects.ts';
import { f5Problems, rawBytes, run } from './doc-link-support.ts';

describe('V05 marco 2: o "Novela visual" na camada de VN', () => {
  it('válido (seções com f5: accept), íntegro, toda fala resolve; a 2ª fala herda da 1ª', () => {
    const { project, sections } = novelaVisualVn();
    expect(validateProject(project).ok).toBe(true);
    for (const s of sections) expect(validateSectionFile(s, { f5: 'accept' }).ok).toBe(true);
    expect(checkProjectIntegrity(project, sections).filter((i) => i.severity === 'error')).toEqual([]);
    const all = new Map(sections.flatMap((s) => s.slides).map((s) => [s.id, s] as const));
    expect(all.get('cap1.s3')?.inherits).toEqual({ from: 'cap1.s2' });
    const resolver = createSlideResolver((id) => all.get(id));
    for (const id of all.keys()) expect(() => resolver.resolve(project, id)).not.toThrow();
    const s3 = resolver.resolve(project, 'cap1.s3').slide;
    const box = s3.objects.find((o) => o.id === 'layout:fala/1') as ShapeObject;
    expect(box.line?.fill).toEqual({ type: 'solid', color: '#2F78BE' }); // a cor do Beto
    const tw = s3.timeline?.main[0]?.effects.find((e) => e.iterate?.type === 'letter');
    expect(tw?.iterate?.interval).toEqual({ ms: 35 });
  });

  it('o MESMO palco da Fala v0: caixa, nome e ▶ no mesmo lugar, o texto da fala na caixa', () => {
    const v0 = novelaVisual();
    const vn = novelaVisualVn();
    const v0s2 = v0.sections.flatMap((s) => s.slides).find((s) => s.id === 'cap1.s2');
    const all = new Map(vn.sections.flatMap((s) => s.slides).map((s) => [s.id, s] as const));
    const r = createSlideResolver((id) => all.get(id)).resolve(vn.project, 'cap1.s2').slide;
    const pairs: [string, string][] = [
      ['cap1.s2/2', 'layout:fala/1'],
      ['cap1.s2/3', 'layout:fala/3'],
      ['cap1.s2/4', 'layout:fala/4'],
    ];
    for (const [a, b] of pairs) {
      const o = v0s2?.objects.find((x) => x.id === a);
      const n = r.objects.find((x) => x.id === b);
      expect([n?.x, n?.y, n?.w, n?.h, n?.rot]).toEqual([o?.x, o?.y, o?.w, o?.h, o?.rot]);
    }
    const text = r.objects.find((x) => x.id === 'layout:fala/2') as ShapeObject;
    expect(text.text?.paragraphs[0]?.runs.map((x) => x.text).join('')).toMatch(/^Oi! Esta é a primeira fala/);
    expect(text.text?.role).toBe('dialogue');
  });

  it('no editor: Nova Fala na fala 2 = irmã da MESMA base, poucos bytes, sem objeto copiado', () => {
    const { project, sections } = novelaVisualVn();
    const doc = createDoc(project, sections);
    const r = run(doc, newLine, { after: 'cap1.s3' });
    expect(f5Problems(r.doc)).toEqual([]);
    const id = r.selection?.slide as string;
    expect(r.doc.slides[id]?.inherits?.from).toBe('cap1.s2');
    expect(r.doc.slides[id]?.objects).toEqual([]);
    expect(rawBytes(r.doc.slides[id]!)).toBeLessThan(600);
  });

  it('a pasta do Novo projeto segue a chave: LIGADA pela V03 (LINKED_BY_DEFAULT) = a camada de VN, com as falas vinculadas', () => {
    expect(LINKED_BY_DEFAULT).toBe(true);
    const files = templateFiles('novela-visual');
    const sections = Object.entries(files)
      .filter(([p]) => p.startsWith('chapters/'))
      .map(([, t]) => JSON.parse(t) as SectionFile);
    // L11: o gerador aplica o HUD de exemplo (seção "HUD" a mais) quando `NOVELA_VISUAL_HUD` está ligado
    const expected = (NOVELA_VISUAL_HUD ? withExampleHud(novelaVisualVn()) : novelaVisualVn()).sections;
    expect(sections.map((s) => s.section).sort()).toEqual(expected.map((s) => s.section).sort());
    for (const s of sections) {
      const e = expected.find((x) => x.section === s.section);
      expect(serializeDocument(s)).toBe(serializeDocument(e));
    }
    expect(sections.flatMap((s) => s.slides.filter((x) => hasF5Fields(x)).map((x) => x.id))).toEqual([
      'cap1.s2',
      'cap1.s3',
    ]);
    // a Fala v0 continua no construtor (projetos da F4 e os testes da v0)
    expect(novelaVisual().sections.some((s) => s.slides.some((x) => hasF5Fields(x)))).toBe(false);
  });
});
