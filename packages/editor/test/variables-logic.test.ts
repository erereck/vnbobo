// @vitest-environment node
/**
 * F6 — L05 (h): na fixture SINTÉTICA `logic` do formato (placar e vida no HUD, inventário com `itemTable` e
 * `imageExpr`, regra do slide com `Watch.vars`, `showWhen` com a cópia `Section.conditional`, Regra do Capítulo),
 * as VARIÁVEIS usam o percurso ÚNICO do formato (`forEachExprSite`): os usos = os lugares que o percurso visita;
 * renomear troca o nome em CADA lugar (inclusive `Watch.vars`, a barra `meter`, `showWhen` e a cópia, as Regras do
 * Capítulo) numa entrada; excluir é recusado enquanto houver QUALQUER uso — inclusive só numa barra do HUD.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  forEachExprSite,
  freeIdentifiers,
  parseTemplate,
  tryParseExpr,
  validateProject,
  validateSectionFile,
  type ControlObject,
  type ExprSite,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  addVariable,
  deleteVariable,
  renameVariable,
  usePlace,
  variableUseCounts,
  variableUses,
} from '../src/doc/commands/variables.ts';
import { createDoc, hydrateData, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { REPO_ROOT, seqUlid } from './support.ts';

const LOGIC = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic');
const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

function logicDoc(): EditorDoc {
  const project = JSON.parse(readFileSync(join(LOGIC, 'project.json'), 'utf8')) as Project;
  const sections: SectionFile[] = [];
  for (const ch of readdirSync(join(LOGIC, 'chapters')))
    for (const f of readdirSync(join(LOGIC, 'chapters', ch)))
      sections.push(JSON.parse(readFileSync(join(LOGIC, 'chapters', ch, f), 'utf8')) as SectionFile);
  const doc = createDoc(project, sections);
  return hydrateData(doc, { itens: JSON.parse(readFileSync(join(LOGIC, 'data', 'itens.json'), 'utf8')) });
}

function problems(doc: EditorDoc): string[] {
  const out: string[] = [];
  const pr = validateProject(doc.project, ENGINE_ACCEPT);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.chapter}/${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, sectionFiles(doc), { tables: doc.data }))
    if (i.severity === 'error') out.push(`integridade ${i.path}: ${i.message}`);
  return out;
}

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expect(problems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

/** Identificadores livres por OUTRO caminho (o analisador do formato, não o tokenizador do editor). */
function namesIn(src: string, kind: 'expr' | 'template' | 'varName'): string[] {
  if (kind === 'varName') return [src];
  const exprs =
    kind === 'expr'
      ? [src]
      : (() => {
          try {
            return parseTemplate(src).flatMap((p) => ('source' in p ? [p.source] : []));
          } catch {
            return [];
          }
        })();
  return exprs.flatMap((e) => {
    const r = tryParseExpr(e);
    return r.ok ? freeIdentifiers(r.ast) : [];
  });
}

/** Os lugares onde o percurso do formato vê `name` (sem a definição, os nomes antigos e as cópias). */
function walkSites(doc: EditorDoc, name: string): { where: string; site: ExprSite; holder: string }[] {
  const out: { where: string; site: ExprSite; holder: string }[] = [];
  const visit = (holder: string) => (src: string, kind: 'expr' | 'template' | 'varName', site: ExprSite) => {
    if (site.copy || site.access === 'definition' || site.access === 'alias') return;
    if (namesIn(src, kind).includes(name)) out.push({ where: site.where, site, holder });
  };
  forEachExprSite(doc.project, visit('project'));
  for (const s of Object.values(doc.slides)) forEachExprSite(s as Slide, visit(s.id));
  return out;
}

/** Os lugares AGRUPADOS como a grade mostra (lista/controle/regra), para comparar com `variableUses`. */
function places(doc: EditorDoc, name: string): string[] {
  const set = new Set(
    walkSites(doc, name).map(
      (s) =>
        `${s.holder === 'project' ? '' : s.holder} ${s.site.layoutId ?? s.site.chapterId ?? ''} ${s.site.objectId ?? ''} ${usePlace(s.where)}`,
    ),
  );
  return [...set].sort();
}

describe('variáveis na fixture `logic` (percurso único do formato)', () => {
  it('a fixture abre válida com ENGINE_ACCEPT', () => {
    expect(problems(logicDoc())).toEqual([]);
  });

  it('usos = os lugares do percurso da L00 (Watch.vars, barra do HUD, showWhen, Regra do Capítulo…)', () => {
    const doc = logicDoc();
    const counts = variableUseCounts(doc);
    for (const v of doc.project.variables) {
      const mine = variableUses(doc, v.name)
        .map((u) => `${u.slide ?? ''} ${u.layout ?? u.chapter ?? ''} ${u.objectId ?? ''} ${u.where}`)
        .sort();
      expect([v.name, mine]).toEqual([v.name, places(doc, v.name)]);
      expect(counts.get(v.name)).toBe(mine.length);
    }
    const wheres = (n: string) => variableUses(doc, n).map((u) => u.where);
    expect(wheres('Vida')).toEqual(expect.arrayContaining(['control.meter', 'slide.watch:w2', 'chapter.watch:cw1']));
    expect(wheres('Placar')).toEqual(expect.arrayContaining(['slide.showWhen', 'slide.watch:w1']));
    expect(wheres('Itens')).toEqual(expect.arrayContaining(['object.imageExpr', 'object.visibleWhen']));
  });

  it('RENOMEAR troca o nome em CADA lugar visitado pelo forEachExprSite, numa entrada (e a cópia `conditional`)', () => {
    const doc = logicDoc();
    for (const v of doc.project.variables) {
      const before = walkSites(doc, v.name);
      expect(before.length).toBeGreaterThan(0);
      const to = `${v.name}Novo`;
      const r = run(doc, renameVariable, { from: v.name, to });
      expect(walkSites(r.doc, v.name)).toEqual([]); // nenhum lugar ficou com o nome velho
      const after = walkSites(r.doc, to);
      expect(after.map((s) => `${s.holder} ${s.where}`).sort()).toEqual(
        before.map((s) => `${s.holder} ${s.where}`).sort(),
      );
      expect(r.doc.project.variables.find((x) => x.name === to)?.aliases).toEqual([v.name]);
    }
    // os lugares novos da F6, um por um
    const p = run(doc, renameVariable, { from: 'Placar', to: 'Pontos' }).doc;
    expect(p.slides['jogo.s5']!.showWhen).toBe('Pontos >= 3');
    expect(p.project.chapters[0]!.sections[0]!.conditional).toEqual({ 'jogo.s5': 'Pontos >= 3' });
    expect(p.slides['jogo.s3']!.watches![0]!.when).toBe('Pontos >= 3');
    const vida = run(doc, renameVariable, { from: 'Vida', to: 'Energia' }).doc;
    expect(vida.slides['jogo.s3']!.watches![1]!.vars).toEqual(['Energia']);
    expect(vida.project.chapters[0]!.watches![0]!.when).toBe('Energia <= 0');
    const meter = readObject(vida, 'jogo.s10', 'jogo.s10/4') as unknown as ControlObject;
    expect(meter.control).toMatchObject({ value: 'Energia', label: '{Energia}/3' });
  });

  it('EXCLUIR é recusado com QUALQUER uso — inclusive só numa barra do HUD', () => {
    let doc = run(logicDoc(), addVariable, { name: 'VidaMax', type: 'number', initial: 3 }).doc;
    doc = produce(doc, (d) => {
      const hud = d.slides['jogo.s10']!;
      const m = hud.objects.find((o) => o.id === 'jogo.s10/4') as ControlObject;
      m.control = { ...m.control, max: 'VidaMax' } as ControlObject['control'];
    });
    expect(problems(doc)).toEqual([]);
    expect(variableUses(doc, 'VidaMax')).toEqual([
      { slide: 'jogo.s10', objectId: 'jogo.s10/4', where: 'control.meter' },
    ]);
    expect(() => runCommand(doc, deleteVariable, { name: 'VidaMax' }, ctx())).toThrow(/usada em 1 lugar \(1 slide\)/);
    for (const v of ['Placar', 'Vida', 'Itens'])
      expect(() => runCommand(doc, deleteVariable, { name: v }, ctx())).toThrow(/é usada em/);
    // só na Regra do Capítulo (o `project.json`)
    let only = run(logicDoc(), addVariable, { name: 'Fim', type: 'boolean' }).doc;
    only = produce(only, (d) => {
      d.project.chapters[0]!.watches![0]!.when = 'Vida <= 0 || Fim';
    });
    expect(() => runCommand(only, deleteVariable, { name: 'Fim' }, ctx())).toThrow(/1 lugar do capítulo/);
    // sem uso: sai
    const free = run(logicDoc(), addVariable, { name: 'Livre', type: 'number' }).doc;
    expect(run(free, deleteVariable, { name: 'Livre' }).doc.project.variables.map((v) => v.name)).toEqual([
      'Placar',
      'Vida',
      'Itens',
    ]);
  });
});
