// @vitest-environment node
/**
 * V08 — ACEITAÇÃO DA F5, critério (f) (docs/PLANO_F5.md, V08): **o caminho real do Erick**, numa CÓPIA do Salve
 * (`local/projects/salve` copiado para uma pasta temporária, sem as imagens; `skipIf` sem ela — CLAUDE.md #3: daqui só
 * saem NÚMEROS), pelos MESMOS comandos que a interface despacha (o roteiro do Edge `e2e/V08-salve.ts` faz o mesmo com
 * teclado e mouse; as comparações moram em `test/v08-salve-kit.ts`, as MESMAS nos dois):
 *
 * 1. "Concluir migração" (o projeto deixa de ser regravado pela importação — o `editor.json`; o DOCUMENTO não muda, por
 *    isso aqui não há passo: quem confere o gesto e o disco é o roteiro do Edge);
 * 2. **Criar layout a partir da seleção** num slide do Ato II: a caixa, o retrato, o nome, o texto e o "Z" → o layout
 *    com 5 vagas, a máquina de escrever (Expandir por letra) e o "Z" (esmaecer depois do texto) tirados da timeline —
 *    só criar (o Ato II fica como está);
 * 3. **personagens a partir das imagens do projeto** (V04: "Criar personagem a partir desta fala" nas falas dos 3 que
 *    mais falam): nome da etiqueta, cor do contorno, retrato que JÁ está no projeto — 0 arquivo importado;
 * 4. **o começo do Ato III numa seção nova**: o 1º slide com o layout (Novo Slide ▾ › o layout do Salve), o cenário de
 *    um slide do Ato II, um sprite (imagem do projeto), **20 falas** (Nova Fala) dos 3 personagens e **2 passos de
 *    movimento**;
 * 5. o palco RESOLVIDO de cada fala nova tem a MESMA caixa, cores, fontes e animação do slide do Ato II (objeto a
 *    objeto, a menos do texto) e **0 objetos copiados**; válido, íntegro, a família resolvível, o verificador sem erro.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WEB_FONTS } from '@vnbobo/fonts';
import type { Project, SectionFile, Slide, SlideId } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { afterAll, describe, expect, it } from 'vitest';
import type { DocCommand } from '../src/doc/command.ts';
import { createCharacterFromLine, proposeCharacter } from '../src/doc/commands/characters.ts';
import { setBackground } from '../src/doc/commands/format.ts';
import { insertImage } from '../src/doc/commands/insert.ts';
import { layoutFromSelection, newSlideWithLayout, planLayoutFromSelection } from '../src/doc/commands/layouts.ts';
import { newStep } from '../src/doc/commands/link.ts';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { addSection } from '../src/doc/commands/sections.ts';
import { newLine, setLineSpeaker, setLineText } from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { f5Problems } from './doc-link-support.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';
import { compareWithModel, salveKit } from './v08-salve-kit.ts';
import { canonicalBytes } from './v08-support.ts';

const HAS = existsSync(join(LOCAL_PROJECTS, 'salve', 'project.json'));
const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

/** Cópia (sem as imagens; o original só é LIDO) e o documento inteiro carregado. */
function loadCopy(): EditorDoc {
  const src = join(LOCAL_PROJECTS, 'salve');
  const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-v08-salve-'));
  temps.push(tmp);
  for (const name of readdirSync(src))
    if (name !== 'assets') cpSync(join(src, name), join(tmp, name), { recursive: true });
  const project = JSON.parse(readFileSync(join(tmp, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(tmp, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, sections);
}

describe.skipIf(!HAS)('V08 (f) — o começo do Ato III numa cópia do Salve, com os layouts do Salve', () => {
  it('layout a partir da seleção (Ato II) → personagens das imagens do projeto → 20 falas + 2 passos numa seção nova = o palco do Ato II, 0 objetos copiados', () => {
    const t0 = performance.now();
    const doc0 = loadCopy();
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(doc0, 'salve');
    const st = () => store.getState();
    const run = <A>(cmd: DocCommand<A>, args: A): void => {
      const m0 = st().messages.length;
      const ok = st().dispatch(cmd, args);
      const err = st()
        .messages.slice(m0)
        .find((m) => m.level === 'error');
      if (!ok && err) throw new Error(`${cmd.id}: ${err.text}`);
    };
    const assets0 = Object.keys(doc0.project.assets).length;
    const chapter = doc0.project.chapters[0]!;

    // 2. o slide do Ato II e o kit dele
    const act2 = chapter.sections.find((s) => /Ato II/.test(s.title) && !/III/.test(s.title))!;
    const model = act2.slides.map((id) => doc0.slides[id] as Slide).find((s) => s && salveKit(s))!;
    expect(model, 'um slide do Ato II com a caixa padrão').toBeTruthy();
    const kit = salveKit(model)!;
    const plan = planLayoutFromSelection(doc0, model.id, kit.ids);
    expect(plan.slots.map((s) => s.role).sort()).toEqual(['advance', 'box', 'dialogue', 'portrait', 'speaker']);
    run(layoutFromSelection, { slide: model.id, ids: kit.ids, id: 'salve-padrao', apply: 'none' });
    const layout = st().doc!.project.layouts?.find((l) => l.id === 'salve-padrao')!;
    expect(layout.slots?.length).toBe(5);
    // o Ato II continua como estava (só criar)
    expect(st().doc!.slides[model.id]).toEqual(doc0.slides[model.id]);

    // 3. personagens a partir das falas dos 3 que mais falam (as imagens do projeto)
    const byName = new Map<string, SlideId[]>();
    for (const id of orderedSlideIds(doc0.project)) {
      const p = proposeCharacter(st().doc!, id);
      if (p.name && p.icon && p.color && !/^\?+$/.test(p.name)) byName.set(p.name, [...(byName.get(p.name) ?? []), id]);
    }
    const top = [...byName.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
    expect(top).toHaveLength(3);
    for (const [, slides] of top) run(createCharacterFromLine, { slide: slides[0] as SlideId });
    const chars = st().doc!.project.characters;
    expect(chars).toHaveLength(3);
    expect(new Set(chars.map((c) => c.icon)).size).toBe(3);

    // 4. a seção nova do Ato III: o 1º slide com o layout do Salve, o cenário do Ato II e um sprite
    const lastSlide = chapter.sections.at(-1)!.slides.at(-1) as SlideId;
    st().select({ slide: lastSlide, slides: [lastSlide], objects: [] });
    run(newSlideWithLayout, { after: lastSlide, layout: 'salve-padrao' });
    const base = st().selection.slide as SlideId;
    run(addSection, { before: base, title: 'Ato III - Continuação' });
    run(setBackground, { slides: [base], fill: model.background });
    run(insertImage, { slide: base, asset: chars[0]!.icon!, box: { x: 600, y: 60, w: 160, h: 220 } });
    const sprite = st().selection.objects[0] as string;
    run(setLineSpeaker, { slides: [base], character: chars[0]!.id });
    run(setLineText, { slide: base, runs: [{ text: 'Fala 1 do Ato III: a história continua daqui.' }] });
    const lines: SlideId[] = [base];
    const steps: SlideId[] = [];
    let cur = base;
    for (let i = 2; i <= 20; i++) {
      run(newLine, { after: cur });
      cur = st().selection.slide as SlideId;
      const who = chars[i % 3]!;
      run(setLineSpeaker, { slides: [cur], character: who.id });
      run(setLineText, { slide: cur, runs: [{ text: `Fala ${i} do Ato III, de ${who.name}.` }] });
      lines.push(cur);
      if (i === 7 || i === 14) {
        run(newStep, { after: cur });
        const step = st().selection.slide as SlideId;
        steps.push(step);
        run(transformObjects, { slide: step, items: [{ id: sprite, x: 600 - 120 * steps.length }] });
        cur = step;
      }
    }
    const doc = st().doc!;
    const ms = performance.now() - t0;

    // 5. o palco de cada fala nova = o do slide do Ato II (a menos do texto) e 0 objetos copiados
    const act3 = doc.project.chapters[0]!.sections.at(-1)!;
    expect(act3.title).toBe('Ato III - Continuação');
    expect(act3.slides).toEqual(orderedSlideIds(doc.project).filter((id) => act3.slides.includes(id)));
    expect(act3.slides.filter((id) => !!doc.slides[id]?.line)).toHaveLength(20);
    expect(steps).toHaveLength(2);
    const cmp = compareWithModel(doc, model, kit, layout, lines, base);
    expect(cmp.copied, 'objetos copiados').toEqual([]);
    expect(cmp.noSpeaker, 'falas sem falante').toEqual([]);
    expect(cmp.mismatches.slice(0, 8)).toEqual([]);
    // válido, íntegro, família resolvível; verificador sem erro; nenhum arquivo novo
    expect(f5Problems(doc)).toEqual([]);
    const report = verifyProject(doc.project, sectionFiles(doc), { freeFontFamilies: Object.keys(WEB_FONTS) });
    const errors = report.issues.filter((i) => i.severity === 'error');
    expect(errors.map((e) => `${e.code} ${e.slideId ?? ''}`)).toEqual([]);
    expect(Object.keys(doc.project.assets)).toHaveLength(assets0);
    const bytes = lines.slice(1).map((id) => canonicalBytes(doc.slides[id] as Slide));
    console.info(
      `[V08 (f)] Salve (cópia): layout de ${layout.slots?.length} vagas do ${model.id}, ${chars.length} personagens (${chars.map((c) => c.name).length} retratos do projeto), Ato III com 20 falas + 2 passos em ${ms.toFixed(0)} ms; ` +
        `bytes por fala ${Math.min(...bytes)}–${Math.max(...bytes)}; verificador ${JSON.stringify(report.counts)}`,
    );
  });
});
