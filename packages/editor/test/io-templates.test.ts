// @vitest-environment node
/**
 * NOVO PROJETO (PLANO_F4 E02; docs/EDITOR.md §2 fluxo 1, §12.0 item 4): os dois modelos ("Em branco"
 * e "Novela visual", SINTÉTICOS) viram projetos válidos — formato, integridade e o VERIFICADOR do
 * `vnbobo verify` sem erro (mesmas opções da CLI) —, em bytes canônicos, com `editor.json` "owned"; o
 * projeto criado abre no editor, edita e grava. O jogo no player (build + Edge) fica no
 * `e2e/E02-save-recover.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  createSlideResolver,
  forEachObject,
  lineText,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
  type ShapeObject,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject } from '@vnbobo/verify';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createMemoryFs } from '../src/io/fs.ts';
import { parseEditorMeta } from '../src/io/migration.ts';
import { writeNewProject } from '../src/io/new-project.ts';
import { openProjectInto } from '../src/io/open.ts';
import { saveProject } from '../src/io/save.ts';
import { newProjectFiles, projectSlug, TEMPLATES, templateFiles } from '../src/io/templates.ts';
import { fsSource } from './io-support.ts';
import { seqUlid } from './support.ts';

function load(files: Record<string, string>): { project: Project; sections: SectionFile[] } {
  const project = JSON.parse(files['project.json']!) as Project;
  const sections = project.chapters.flatMap((c) => c.sections.map((s) => JSON.parse(files[s.file]!) as SectionFile));
  return { project, sections };
}

describe('modelos do Novo projeto', () => {
  it('os dois modelos existem e o nome da pasta sai do título (único)', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual(['em-branco', 'novela-visual']);
    for (const t of TEMPLATES) expect(templateFiles(t.id)['project.json']).toBeTruthy();
    expect(projectSlug('Minha Novela!')).toBe('minha-novela');
    expect(projectSlug('Minha Novela', ['minha-novela'])).toBe('minha-novela-2');
    expect(projectSlug('   ')).toBe('projeto');
  });

  for (const t of TEMPLATES) {
    it(`${t.title}: válido, íntegro, verificador sem erro, bytes canônicos, editor.json "owned"`, () => {
      const files = newProjectFiles(t.id, { id: 'meu-jogo', title: 'O Jantar da Ana', newUlid: () => 'ULIDDOMODELO' });
      for (const [path, text] of Object.entries(files)) {
        expect(text, path).toBe(serializeDocument(JSON.parse(text)));
      }
      const { project, sections } = load(files);
      expect(project.id).toBe('meu-jogo');
      expect(project.title).toBe('O Jantar da Ana');
      expect(project.import).toBeUndefined();
      expect(validateProject(project).ok).toBe(true);
      // (o "Novela visual" sai na camada de VN desde a V03: as seções têm falas vinculadas)
      for (const s of sections) {
        expect(validateSectionFile(s, { f5: 'accept' }).ok, `${s.chapter}/${s.section}`).toBe(true);
      }
      expect(checkProjectIntegrity(project, sections).filter((i) => i.severity === 'error')).toEqual([]);
      // = `vnbobo verify` (mesmas opções da CLI: arquivos da pasta e fontes livres)
      const report = verifyProject(project, sections, {
        files: new Set(Object.keys(files)),
        freeFontFamilies: Object.keys(WEB_FONTS),
      });
      expect(
        report.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}: ${i.message}`),
        t.id,
      ).toEqual([]);
      expect(hasBlockingIssues(report)).toBe(false);
      const meta = parseEditorMeta(JSON.parse(files['editor.json']!));
      expect(meta).toEqual({ editedBy: 'novelo-editor', version: 1, uid: 'ULIDDOMODELO', state: 'owned' });
    });
  }

  it('Novela visual (camada de VN, V03): fala pronta — layout com caixa "Reduzir o texto", nome, ▶ e letra a letra; falas vinculadas —, escolha e 2 personagens', () => {
    const { project, sections } = load(newProjectFiles('novela-visual', { id: 'x', title: 'Minha História' }));
    expect(project.characters.map((c) => c.name)).toEqual(['Ana', 'Beto']);
    const slides = sections.flatMap((s) => s.slides);
    // o título desenhado na abertura acompanha o nome do jogo
    const texts: string[] = [];
    forEachObject(slides[0]!.objects, (o) => {
      if (o.kind === 'shape') for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) texts.push(r.text);
    });
    expect(texts).toContain('Minha História');
    expect(project.layouts?.map((l) => [l.name, l.behavior, l.typewriter?.letterMs])).toEqual([
      ['Caixa padrão', 'adv', 35],
    ]);
    const all = new Map(slides.map((s) => [s.id, s] as const));
    const resolver = createSlideResolver((id) => all.get(id));
    const falas = slides.filter((s) => s.kind === 'dialogue');
    expect(falas.length).toBeGreaterThanOrEqual(2);
    // a 2ª fala é VINCULADA à 1ª (o que a Nova Fala faz a cada Enter)
    expect(falas[1]?.inherits?.from).toBe(falas[0]?.id);
    for (const s of falas) {
      expect(s.line?.runs.length, s.id).toBeGreaterThan(0);
      const r = resolver.resolve(project, s.id).slide;
      const shapes = r.objects.filter((o): o is ShapeObject => o.kind === 'shape');
      const box = shapes.find((o) => o.text?.role === 'dialogue');
      const label = shapes.find((o) => o.text?.role === 'speaker');
      expect(box?.text?.autofit, s.id).toBe('normal');
      expect(box?.text?.paragraphs.flatMap((p) => p.runs.map((x) => x.text)).join(''), s.id).toBe(lineText(s.line!));
      expect(label?.text?.paragraphs[0]?.runs[0]?.text, s.id).toBe(
        project.characters.find((c) => c.id === s.line?.speaker)?.name,
      );
      expect(s.advance?.tapAnywhere, s.id).toBe(true);
      const effects = (r.timeline?.main ?? []).flatMap((g) => g.effects);
      expect(effects.some((e) => e.target.object === box!.id && e.iterate?.type === 'letter')).toBe(true);
    }
    // hub de escolha: quiosque, dois destinos diferentes
    const hub = slides.find((s) => s.kind === 'exploration')!;
    expect(hub.advance?.tapAnywhere ?? false).toBe(false);
    const targets = new Set<string>();
    forEachObject(hub.objects, (o) => {
      for (const a of o.on?.click ?? []) if (a.do === 'goto') targets.add(a.slide);
    });
    expect(targets.size).toBe(2);
  });

  it('projeto criado (commit em duas fases numa pasta vazia) abre no editor, edita e grava', async () => {
    for (const t of TEMPLATES) {
      const fs = createMemoryFs();
      await writeNewProject(fs, newProjectFiles(t.id, { id: 'novo', title: 'Novo' }));
      expect([...fs.files.keys()].some((f) => f.endsWith('.tmp') || f === '.novelo-save.json')).toBe(false);
      const store = createEditorStore({ newUlid: seqUlid() });
      const r = await openProjectInto(store, fsSource(fs, `tpl-${t.id}`), { journal: null, lock: false });
      expect(r.errors, t.id).toEqual([]);
      expect(r.integrity.errors, t.id).toBe(0);
      const first = store.getState().doc!.project.start;
      store.getState().dispatch(setSlideNotes, { slide: first, notes: 'primeira nota' });
      const s = await saveProject(store);
      expect(s.status, t.id).toBe('saved');
      // projeto do editor: nunca "em migração", sem patches
      expect(s.written.some((f) => f.startsWith('patches/'))).toBe(false);
      expect(s.written).not.toContain('editor.json');
    }
  });
});
