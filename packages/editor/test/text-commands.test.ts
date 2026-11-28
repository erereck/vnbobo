// @vitest-environment node
/**
 * E09 — comandos de texto PUROS (`doc/commands/text.ts`): formatação da forma inteira (Fonte,
 * Parágrafo), autoajuste, remapeamento de alvos por parágrafo/caractere, passos de tamanho. Depois
 * de cada comando: projeto e seções válidos + integridade; desfazer devolve o documento igual.
 */
import {
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type SectionFile,
  type ShapeObject,
  type TextBody,
  type Timeline,
} from '@vnbobo/format';
import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  changeParagraph,
  changeRunStyle,
  FONT_SIZES,
  formatParagraphs,
  formatRuns,
  remapTextTargets,
  setTextAutofit,
  setTextBody,
  stepFontSize,
  type TextRemap,
} from '../src/doc/commands/text.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { fixtureDoc, fixtureProject, seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expectValid(r.doc);
  // desfazer = documento igual
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

function expectValid(doc: EditorDoc): void {
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

const BOX = { slide: 'demo.s257', id: 'demo.s257/5' };
const BTN = { slide: 'demo.s256', id: 'demo.s256/3' };
const text = (doc: EditorDoc, t = BOX): TextBody => (readObject(doc, t.slide, t.id) as ShapeObject).text!;

describe('formatação da forma inteira', () => {
  it('Negrito liga em todos os trechos; desligar tira a chave (padrão ausente); nada a mudar = sem patch', () => {
    const doc = fixtureDoc();
    const on = run(doc, formatRuns, {
      targets: [BOX, BTN],
      change: { kind: 'patch', set: { bold: true } },
      label: 'Negrito',
    });
    expect(text(on.doc).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    expect(text(on.doc, BTN).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    const off = run(on.doc, formatRuns, { targets: [BOX], change: { kind: 'patch', unset: ['bold'] } });
    expect(text(off.doc).paragraphs[0]!.runs.every((r) => !('bold' in r))).toBe(true);
    const same = runCommand(off.doc, formatRuns, { targets: [BOX], change: { kind: 'patch', unset: ['bold'] } }, ctx());
    expect(same.patches).toEqual([]);
  });

  it('Fonte nova entra com a substituta livre no projeto (mesmo comando); conhecida não duplica', () => {
    const doc = fixtureDoc();
    const r = run(doc, formatRuns, {
      targets: [BOX],
      change: { kind: 'patch', set: { font: 'Arial' } },
      fonts: { Arial: { family: 'Arimo', metricCompatible: true } },
    });
    expect(text(r.doc).paragraphs[0]!.runs.every((x) => x.font === 'Arial')).toBe(true);
    expect(r.doc.project.fonts.substitutions['Arial']).toEqual({ family: 'Arimo', metricCompatible: true });
    expect(doc.project.fonts.substitutions['Arial']).toBeUndefined();
  });

  it('Aumentar/Diminuir andam pela lista do PowerPoint; Limpar mantém fonte, tamanho e cor', () => {
    expect(stepFontSize(20, 1)).toBe(24);
    expect(stepFontSize(20, -1)).toBe(18);
    expect(stepFontSize(10.5, 1)).toBe(11);
    expect(stepFontSize(96, 1)).toBe(100);
    expect(stepFontSize(8, -1)).toBe(7);
    expect(stepFontSize(1, -1)).toBe(1);
    expect(FONT_SIZES).toContain(10.5);
    const doc = fixtureDoc();
    const g = run(doc, formatRuns, { targets: [BOX], change: { kind: 'grow' } });
    expect(text(g.doc).paragraphs[0]!.runs.map((x) => x.size)).toEqual([24, 24]);
    const c = run(doc, formatRuns, { targets: [BOX], change: { kind: 'clear' } });
    expect(text(c.doc).paragraphs[0]!.runs[0]).toEqual({
      text: 'Ana: ',
      font: 'Comic Sans MS',
      size: 20,
      color: '#00B0F0',
    });
  });

  it('changeRunStyle preserva texto, link e campos futuros; mesma referência sem mudança', () => {
    const r = { text: 'x', font: 'A', size: 10, color: '#000000', link: { click: [] }, future: 1 } as never;
    const next = changeRunStyle(r, { kind: 'patch', set: { italic: true } });
    expect(next).toEqual({
      text: 'x',
      font: 'A',
      size: 10,
      color: '#000000',
      link: { click: [] },
      future: 1,
      italic: true,
    });
    expect(changeRunStyle(next, { kind: 'patch', set: { italic: true } })).toBe(next);
  });

  it('Parágrafo: alinhar (esquerda = padrão, sai do JSON), espaçamento, marcadores', () => {
    const doc = fixtureDoc();
    const c = run(doc, formatParagraphs, { targets: [BOX], change: { set: { align: 'ctr' } }, label: 'Centralizar' });
    expect(text(c.doc).paragraphs[0]!.align).toBe('ctr');
    const l = run(c.doc, formatParagraphs, { targets: [BOX], change: { set: { align: 'l' } } });
    expect('align' in text(l.doc).paragraphs[0]!).toBe(false);
    const s = run(doc, formatParagraphs, {
      targets: [BOX],
      change: { set: { lineSpacing: { pct: 1.5 }, bullet: { type: 'char', char: '•' } } },
    });
    expect(text(s.doc).paragraphs[0]).toMatchObject({ lineSpacing: { pct: 1.5 }, bullet: { type: 'char', char: '•' } });
    expect(changeParagraph({ align: 'r' }, { unset: ['align'] })).toEqual({});
  });

  it('Link do trecho (regra 10): todos os trechos ganham/perdem o link; estilo de fim nunca; Limpar não tira', () => {
    const { project, sections } = fixtureProject();
    const file = structuredClone(sections[0]!) as SectionFile;
    const box = file.slides[1]!.objects[0] as ShapeObject;
    const end = { font: 'Calibri', size: 12, color: '#000000' };
    box.text = { ...box.text!, paragraphs: [...box.text!.paragraphs, { runs: [], endStyle: end }] };
    const doc = createDoc(project, [file]);
    const link = { click: [{ do: 'goto' as const, slide: 'demo.s256' }] };
    const on = run(doc, formatRuns, { targets: [BOX], change: { kind: 'link', link }, label: 'Link' });
    const ps = text(on.doc).paragraphs;
    expect(ps[0]!.runs.every((r) => r.link?.click?.[0]?.do === 'goto')).toBe(true);
    expect(ps[1]!.endStyle).toEqual(end); // sem link no estilo de fim
    const cleared = run(on.doc, formatRuns, { targets: [BOX], change: { kind: 'clear' } });
    expect(text(cleared.doc).paragraphs[0]!.runs.every((r) => !!r.link)).toBe(true);
    const off = run(on.doc, formatRuns, { targets: [BOX], change: { kind: 'link', link: null } });
    expect(text(off.doc).paragraphs[0]!.runs.some((r) => 'link' in r)).toBe(false);
    expect(changeRunStyle({ font: 'A', size: 1, color: '#000000' }, { kind: 'link', link: null })).toEqual({
      font: 'A',
      size: 1,
      color: '#000000',
    });
  });

  it('texto com imagem pronta (raster) fica stale ao formatar', () => {
    const { project, sections } = fixtureProject();
    const file = structuredClone(sections[0]!) as SectionFile;
    (file.slides[1]!.objects[0] as ShapeObject).raster = { asset: 'b0bddbff73a4d537', reason: 'decorativeFont' };
    const doc = createDoc(project, [file]);
    const r = run(doc, formatRuns, { targets: [BOX], change: { kind: 'patch', set: { color: '#FF0000' } } });
    expect(text(r.doc).paragraphs[0]!.runs.every((x) => x.color === '#FF0000')).toBe(true);
    expect((readObject(r.doc, BOX.slide, BOX.id) as ShapeObject).raster?.stale).toBe(true);
  });
});

describe('autoajuste', () => {
  it('"Reduzir o texto quando houver excesso" grava a escala medida; voltar a "Não ajustar" tira a escala', () => {
    const doc = fixtureDoc();
    const n = run(doc, setTextAutofit, { ...BOX, autofit: 'normal', fontScale: 0.775, lineSpaceReduction: 0.2 });
    expect(text(n.doc)).toMatchObject({ autofit: 'normal', fontScale: 0.775, lineSpaceReduction: 0.2 });
    const fits = run(doc, setTextAutofit, { ...BOX, autofit: 'normal', fontScale: 1, lineSpaceReduction: 0 });
    expect('fontScale' in text(fits.doc)).toBe(false);
    const none = run(n.doc, setTextAutofit, { ...BOX, autofit: 'none' });
    expect(text(none.doc)).not.toHaveProperty('fontScale');
    expect(text(none.doc).autofit).toBe('none');
  });

  it('"Redimensionar forma" grava a altura medida no MESMO comando', () => {
    const doc = fixtureDoc();
    const r = run(doc, setTextAutofit, { ...BOX, autofit: 'shape', h: 180 });
    expect(readObject(r.doc, BOX.slide, BOX.id)!.h).toBe(180);
    expect(text(r.doc).autofit).toBe('shape');
  });
});

describe('alvos por parágrafo/caractere (remapTextTargets)', () => {
  const tl = (paragraphs?: [number, number], chars?: [number, number]): Timeline => ({
    main: [
      {
        trigger: 'auto',
        effects: [
          {
            target: { object: 'x/1', ...(paragraphs ? { paragraphs } : {}), ...(chars ? { chars } : {}) },
            class: 'entr',
            start: 'with',
            delay: 0,
            behaviors: [
              {
                type: 'set',
                attr: 'style.visibility',
                to: 'visible',
                delay: 0,
                dur: 1,
                target: { object: 'x/1', paragraphs: paragraphs ?? [0, 0] },
              },
            ],
          },
          { target: { object: 'x/2', paragraphs: [0, 0] }, class: 'entr', start: 'with', delay: 0, behaviors: [] },
        ],
      },
    ],
    interactive: [{ trigger: 'x/3', groups: [{ trigger: 'click', effects: [] }], restart: 'whenNotActive' }],
  });
  const shift = (n: number, deleted = false): TextRemap => ({
    paragraph: (i) => ({ index: i + n, deleted }),
    char: (c) => ({ offset: c + n, deleted }),
  });

  it('identidade = MESMA timeline; deslocamento move efeito e comportamento; outro objeto fica', () => {
    const t = tl([1, 2]);
    expect(remapTextTargets(t, 'x/1', shift(0)).timeline).toBe(t);
    const r = remapTextTargets(t, 'x/1', shift(1));
    expect(r.timeline!.main[0]!.effects[0]!.target.paragraphs).toEqual([2, 3]);
    expect(r.timeline!.main[0]!.effects[0]!.behaviors[0]!.target!.paragraphs).toEqual([2, 3]);
    expect(r.timeline!.main[0]!.effects[1]).toBe(t.main[0]!.effects[1]);
    expect(r.timeline!.interactive).toBe(t.interactive);
    expect(r.adjusted).toBe(0);
  });

  it('caracteres: faixa que some = ajustada (aviso no comando)', () => {
    const t = tl(undefined, [5, 9]);
    const collapse: TextRemap = {
      paragraph: (i) => ({ index: i, deleted: false }),
      char: () => ({ offset: 5, deleted: true }),
    };
    const r = remapTextTargets(t, 'x/1', collapse);
    expect(r.timeline!.main[0]!.effects[0]!.target.chars).toEqual([5, 5]);
    expect(r.adjusted).toBeGreaterThan(0);
  });

  it('setTextBody com remap: aviso na barra só quando parte do texto da faixa saiu', () => {
    const doc = fixtureDoc();
    const slide = doc.slides[BOX.slide]!;
    const t0 = slide.timeline!;
    const targeted = {
      ...t0,
      main: [
        {
          ...t0.main[0]!,
          effects: [{ ...t0.main[0]!.effects[0]!, target: { object: BOX.id, paragraphs: [0, 0] as [number, number] } }],
        },
      ],
    };
    const d2: EditorDoc = { ...doc, slides: { ...doc.slides, [BOX.slide]: { ...slide, timeline: targeted } } };
    const r = runCommand(d2, setTextBody, { ...BOX, text: text(doc), remap: shift(0, true) }, ctx());
    expect(r.messages).toEqual(['Uma animação de parte do texto foi ajustada ao texto que sobrou (Ctrl+Z desfaz).']);
  });
});
