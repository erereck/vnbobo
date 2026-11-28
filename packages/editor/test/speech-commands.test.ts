// @vitest-environment node
/**
 * E15 — Fala v0 (docs/EDITOR.md §12.0), comandos PUROS sobre o modelo "Novela visual" da Fala v0 (sintético, MIT,
 * `templates/projects.ts` `novelaVisual` — a pasta do Novo projeto é a camada de VN desde a V03): Falante (etiqueta, contorno da caixa, ▶ e ícone numa entrada), Nova Fala
 * (duplica logo depois, esvazia, mantém o falante e o typewriter), "Marcar como Caixa de Fala" + o
 * SEMELHANTE nos slides sem `role` (jogos importados), recusas e a conversão texto puro ⇄ corpo da aba
 * Fala. Depois de cada comando: `validateProject` + seções + integridade; desfazer = documento igual. No
 * JANTAR real (cópia dos JSON, `skipIf`): marcar UMA caixa acha as caixas dos outros slides pelo
 * semelhante, e Nova Fala/Falante funcionam lá.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  forEachObject,
  type AssetEntry,
  type ImageObject,
  type Paragraph,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type TextBody,
  type TextLink,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject } from '@vnbobo/verify';
import { afterAll, describe, expect, it } from 'vitest';
import { addCharacter } from '../src/doc/commands/project.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import {
  currentSpeakerOf,
  emptiedBody,
  labelBody,
  markSpeechRole,
  newLine,
  setCharacterIcon,
  setSpeaker,
  speechPartsOf,
  SPEAKER_ICON_TAG,
  tint,
} from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { readObject, walkObjects } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { applyPlainText, bodyPlainText, cleanPlainText, plainEdit } from '../src/speech/plain.ts';
import { novelaVisual } from '../templates/projects.ts';
import { docProblems } from './doc-fixture.ts';
import { fakeClock, LOCAL_PROJECTS, seqUlid } from './support.ts';

const ICON_ANA = 'a0a0a0a0a0a0a0a0';
const ICON_BETO = 'b0b0b0b0b0b0b0b0';

/**
 * O modelo "Novela visual" da FALA V0 (o construtor: a pasta do Novo projeto saiu na camada de VN desde a V03 —
 * a Fala v0 continua valendo para os projetos da F4 e os importados; a Nova Fala aqui é a CÓPIA, `mode: 'copy'`).
 */
function templateParts(): { project: Project; sections: SectionFile[] } {
  return novelaVisual();
}

const iconEntry = (id: string): AssetEntry => ({
  kind: 'image',
  mime: 'image/png',
  file: `assets/${id}.png`,
  bytes: 100,
  w: 64,
  h: 64,
  originalName: `${id}.png`,
  origin: [{ file: `${id}.png` }],
});

/**
 * O modelo; com `icons`, a 1ª fala ganha um ÍCONE do falante (imagem com a tag `speaker-icon`) e os dois
 * personagens ganham ícone; com `noRoles`, nenhum texto tem `role` (como os jogos importados). Com
 * `untagged`, os ícones são imagens COMUNS (Inserir › Imagens: sem a tag, reconhecidas pelo asset) e a
 * 2ª fala (do Beto) também tem uma imagem com o ícone da ANA.
 */
function templateDoc(opts: { icons?: boolean; noRoles?: boolean; untagged?: boolean } = {}): EditorDoc {
  const { project, sections } = templateParts();
  if (opts.icons) {
    project.assets[ICON_ANA] = iconEntry(ICON_ANA);
    project.assets[ICON_BETO] = iconEntry(ICON_BETO);
    project.characters = project.characters.map((c) => ({ ...c, icon: c.id === 'ana' ? ICON_ANA : ICON_BETO }));
    const slides = sections.flatMap((f) => f.slides);
    const iconIn = (slide: string): ImageObject => ({
      id: `${slide}/9`,
      name: 'Ícone',
      kind: 'image',
      x: 64,
      y: 270,
      w: 64,
      h: 64,
      image: { asset: ICON_ANA },
      ...(opts.untagged ? {} : { tags: [SPEAKER_ICON_TAG] }),
    });
    for (const id of opts.untagged ? ['cap1.s2', 'cap1.s3'] : ['cap1.s2']) {
      const s = slides.find((x) => x.id === id) as Slide;
      s.objects = [...s.objects, iconIn(id)];
    }
  }
  if (opts.noRoles) {
    for (const f of sections)
      for (const s of f.slides)
        forEachObject(s.objects, (o) => {
          if (o.kind === 'shape' && o.text) delete o.text.role;
        });
  }
  return createDoc(project, sections);
}

function openStore(doc: EditorDoc): EditorStore {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'novela (teste)');
  return store;
}

const shapeOf = (doc: EditorDoc, slide: string, id: string): ShapeObject => readObject(doc, slide, id) as ShapeObject;
const plain = (b: TextBody | undefined): string => bodyPlainText(b);
const entries = (store: EditorStore): number => store.getState().history.past.length;

/** Documento válido (formato + integridade) e o VERIFICADOR do `vnbobo verify` sem erro bloqueante. */
function expectPlayable(doc: EditorDoc): void {
  expect(docProblems(doc)).toEqual([]);
  const files = new Set(['project.json', ...doc.project.chapters.flatMap((c) => c.sections.map((s) => s.file))]);
  for (const a of Object.values(doc.project.assets)) files.add(a.file);
  const report = verifyProject(doc.project, sectionFiles(doc), { files, freeFontFamilies: Object.keys(WEB_FONTS) });
  expect(report.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}: ${i.message}`)).toEqual([]);
  expect(hasBlockingIssues(report)).toBe(false);
}

describe('peças da fala (modelo "Novela visual")', () => {
  it('caixa, etiqueta e ▶ pelo papel/tag; falante pelo nome da etiqueta', () => {
    const doc = templateDoc();
    const parts = speechPartsOf(doc, 'cap1.s2');
    expect(parts).toEqual({
      dialogue: ['cap1.s2/2'],
      speaker: ['cap1.s2/3'],
      advance: ['cap1.s2/4'],
      icons: [],
      reference: null,
    });
    expect(currentSpeakerOf(doc, 'cap1.s2')?.id).toBe('ana');
    expect(currentSpeakerOf(doc, 'cap1.s3')?.id).toBe('beto');
    // o hub e a abertura não têm fala
    expect(speechPartsOf(doc, 'cap1.s4').dialogue).toEqual([]);
    expect(speechPartsOf(doc, 'cap1.s1').dialogue).toEqual([]);
  });

  it('sem role na etiqueta, ela é achada pelo semelhante; sem nome reconhecido, o falante vem da COR', () => {
    const store = openStore(templateDoc());
    const st = store.getState();
    expect(st.dispatch(markSpeechRole, { slide: 'cap1.s3', id: 'cap1.s3/3', role: null })).toBe(true);
    const parts = speechPartsOf(store.getState().doc!, 'cap1.s3');
    expect(parts.speaker).toEqual(['cap1.s3/3']);
    expect(parts.reference).toBe('cap1.s2');
    // etiqueta com um texto que não é nome de personagem: a cor dela ainda diz quem fala
    const label = shapeOf(store.getState().doc!, 'cap1.s3', 'cap1.s3/3');
    expect(st.dispatch(setTextBody, { slide: 'cap1.s3', id: label.id, text: labelBody(label.text!, '???') })).toBe(
      true,
    );
    expect(currentSpeakerOf(store.getState().doc!, 'cap1.s3')?.id).toBe('beto');
  });
});

describe('Falante (Ctrl+1..9)', () => {
  it('troca nome e cor da etiqueta, contorno da caixa e ▶ numa entrada; desfazer volta igual', () => {
    const doc = templateDoc();
    const store = openStore(doc);
    store.getState().select({ slide: 'cap1.s2', slides: ['cap1.s2'] });
    expect(store.getState().dispatch(setSpeaker, { character: 'beto' })).toBe(true);
    const after = store.getState().doc!;
    expect(entries(store)).toBe(1);
    const label = shapeOf(after, 'cap1.s2', 'cap1.s2/3');
    expect(plain(label.text)).toBe('Beto');
    // o estilo do nome fica (negrito, branco, Comic Sans 22, centralizado)
    expect(label.text!.paragraphs[0]!.runs[0]).toEqual({
      bold: true,
      color: '#FFFFFF',
      font: 'Comic Sans MS',
      size: 22,
      text: 'Beto',
    });
    expect(label.text!.paragraphs[0]!.align).toBe('ctr');
    expect(label.text!.role).toBe('speaker');
    expect(label.fill).toEqual({ type: 'solid', color: '#2F78BE' });
    const box = shapeOf(after, 'cap1.s2', 'cap1.s2/2');
    expect(box.line).toEqual({ width: 3, fill: { type: 'solid', color: '#2F78BE' } });
    // a transparência do preenchimento da caixa não é do falante: fica
    expect(box.fill).toEqual({ type: 'solid', color: '#FFFFFFEB' });
    expect(plain(box.text)).toBe(plain(shapeOf(doc, 'cap1.s2', 'cap1.s2/2').text));
    expect(shapeOf(after, 'cap1.s2', 'cap1.s2/4').fill).toEqual({ type: 'solid', color: '#2F78BE' });
    expect(currentSpeakerOf(after, 'cap1.s2')?.id).toBe('beto');
    expectPlayable(after);
    // de novo o mesmo falante: nada muda, nenhuma entrada nova
    expect(store.getState().dispatch(setSpeaker, { character: 'beto' })).toBe(false);
    expect(entries(store)).toBe(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('em 10 slides selecionados = 1 entrada; todos com nome, cores e ícone certos; sem ícone = ícone oculto', () => {
    const doc = templateDoc({ icons: true });
    const store = openStore(doc);
    store.getState().select({ slide: 'cap1.s2', slides: ['cap1.s2'] });
    // 9 falas novas a partir da 1ª (Ana): 10 slides de fala da Ana em sequência
    for (let i = 0; i < 9; i++) expect(store.getState().dispatch(newLine, { mode: 'copy' })).toBe(true);
    const ten = orderedSlideIds(store.getState().doc!.project).slice(1, 11);
    expect(ten[0]).toBe('cap1.s2');
    expect(ten.every((id) => currentSpeakerOf(store.getState().doc!, id)?.id === 'ana')).toBe(true);
    const before = entries(store);
    store.getState().select({ slide: ten[0]!, slides: ten });
    const t0 = performance.now();
    expect(store.getState().dispatch(setSpeaker, { character: 'beto' })).toBe(true);
    const ms = performance.now() - t0;
    expect(entries(store)).toBe(before + 1);
    const after = store.getState().doc!;
    for (const id of ten) {
      const parts = speechPartsOf(after, id);
      expect(parts.dialogue).toHaveLength(1);
      expect(plain(shapeOf(after, id, parts.speaker[0]!).text)).toBe('Beto');
      expect(shapeOf(after, id, parts.speaker[0]!).fill).toEqual({ type: 'solid', color: '#2F78BE' });
      expect(shapeOf(after, id, parts.dialogue[0]!).line?.fill).toEqual({ type: 'solid', color: '#2F78BE' });
      expect(shapeOf(after, id, parts.advance[0]!).fill).toEqual({ type: 'solid', color: '#2F78BE' });
      expect(parts.icons).toHaveLength(1);
      const icon = readObject(after, id, parts.icons[0]!) as ImageObject;
      expect(icon.image.asset).toBe(ICON_BETO);
      expect(icon.hidden).toBeUndefined();
    }
    expectPlayable(after);
    console.log(`[E15] Falante em 10 slides: ${ms.toFixed(1)} ms, 1 entrada`);
    // personagem SEM ícone: o ícone fica oculto (e volta com o personagem que tem)
    store.getState().dispatch(setCharacterIcon, { id: 'ana', icon: null });
    store.getState().dispatch(setSpeaker, { character: 'ana' });
    const hidden = store.getState().doc!;
    for (const id of ten) {
      const icon = readObject(hidden, id, speechPartsOf(hidden, id).icons[0]!) as ImageObject;
      expect(icon.hidden).toBe(true);
    }
    store.getState().dispatch(setSpeaker, { character: 'beto' });
    for (const id of ten) {
      const now = store.getState().doc!;
      const icon = readObject(now, id, speechPartsOf(now, id).icons[0]!) as ImageObject;
      expect(icon.hidden).toBeUndefined();
      expect(icon.image.asset).toBe(ICON_BETO);
    }
    // desfazer tudo volta ao documento aberto
    while (store.getState().canUndo()) store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('trocar ou tirar o ícone do personagem DEPOIS de usado: as imagens acompanham e o Falante continua trocando', () => {
    // ícones inseridos como imagens comuns (sem a tag): reconhecidos só pelo asset do ícone da Ana
    const doc = templateDoc({ icons: true, untagged: true });
    const store = openStore(doc);
    const st = () => store.getState();
    const icon = (slide: string): ImageObject => readObject(st().doc!, slide, `${slide}/9`) as ImageObject;
    expect(speechPartsOf(doc, 'cap1.s2').icons).toEqual(['cap1.s2/9']);
    expect(currentSpeakerOf(doc, 'cap1.s3')?.id).toBe('beto');
    // 1. a Ana troca de ícone: na fala DELA a imagem acompanha; na fala do Beto, a imagem com o ícone
    // ANTIGO dela também (não é de outro personagem) — numa entrada, e as duas ficam marcadas
    const ICON_NEW = 'c0c0c0c0c0c0c0c0';
    expect(st().dispatch(setCharacterIcon, { id: 'ana', icon: ICON_NEW, entry: iconEntry(ICON_NEW) })).toBe(true);
    expect(entries(store)).toBe(1);
    for (const s of ['cap1.s2', 'cap1.s3']) {
      expect(icon(s).image.asset).toBe(ICON_NEW);
      expect(icon(s).tags).toEqual([SPEAKER_ICON_TAG]);
    }
    expect(st().messages.at(-1)?.text).toMatch(/trocado em 2 imagens/);
    expectPlayable(st().doc!);
    // 2. Falante Beto na 1ª fala: troca para o ícone dele
    st().select({ slide: 'cap1.s2', slides: ['cap1.s2'] });
    expect(st().dispatch(setSpeaker, { character: 'beto' })).toBe(true);
    expect(icon('cap1.s2').image.asset).toBe(ICON_BETO);
    // 3. o Beto fica SEM ícone (Personagens › Sem ícone): nas falas dele o ícone fica oculto — e continua
    // reconhecido (antes ficava solto: o Falante não o trocava mais e a etiqueta e o ícone desencontravam)
    expect(st().dispatch(setCharacterIcon, { id: 'beto', icon: null })).toBe(true);
    expect(icon('cap1.s2').hidden).toBe(true);
    expect(icon('cap1.s3').hidden).toBe(true);
    expect(st().messages.at(-1)?.text).toMatch(/oculto em 2 imagens/);
    expect(speechPartsOf(st().doc!, 'cap1.s2').icons).toEqual(['cap1.s2/9']);
    // 4. Ctrl+1 (Ana) mostra o ícone NOVO dela; Ctrl+2 (Beto, sem ícone) oculta de novo
    expect(st().dispatch(setSpeaker, { character: 'ana' })).toBe(true);
    expect(icon('cap1.s2').hidden).toBeUndefined();
    expect(icon('cap1.s2').image.asset).toBe(ICON_NEW);
    expect(st().dispatch(setSpeaker, { character: 'beto' })).toBe(true);
    expect(icon('cap1.s2').hidden).toBe(true);
    // 5. o Beto ganha ícone de novo: as falas dele mostram (as imagens estavam ocultas)
    expect(st().dispatch(setCharacterIcon, { id: 'beto', icon: ICON_BETO })).toBe(true);
    for (const s of ['cap1.s2', 'cap1.s3']) {
      expect(icon(s).hidden).toBeUndefined();
      expect(icon(s).image.asset).toBe(ICON_BETO);
    }
    // 6. a Nova Fala copia o ícone CERTO (o do falante)
    expect(st().dispatch(newLine, { after: 'cap1.s2', mode: 'copy' })).toBe(true);
    const copy = st().selection.slide!;
    const copied = speechPartsOf(st().doc!, copy).icons;
    expect(copied).toHaveLength(1);
    expect((readObject(st().doc!, copy, copied[0]!) as ImageObject).image.asset).toBe(ICON_BETO);
    expectPlayable(st().doc!);
    // 7. imagem que é o ícone de OUTRO personagem também: só muda onde este fala
    const shared = templateDoc({ icons: true, untagged: true });
    const s2 = openStore(shared);
    s2.getState().dispatch(setCharacterIcon, { id: 'beto', icon: ICON_ANA }); // Beto passa a usar a imagem da Ana
    expect(s2.getState().dispatch(setCharacterIcon, { id: 'ana', icon: ICON_NEW, entry: iconEntry(ICON_NEW) })).toBe(
      true,
    );
    const sd = s2.getState().doc!;
    expect((readObject(sd, 'cap1.s2', 'cap1.s2/9') as ImageObject).image.asset).toBe(ICON_NEW); // a Ana fala
    expect((readObject(sd, 'cap1.s3', 'cap1.s3/9') as ImageObject).image.asset).toBe(ICON_ANA); // o Beto fala
    // desfazer tudo volta ao documento aberto
    while (st().canUndo()) st().undo();
    expect(st().doc).toEqual(doc);
  });

  it('recusas e avisos: slide sem fala, personagem inexistente, seleção mista', () => {
    const store = openStore(templateDoc());
    const st = store.getState();
    st.select({ slide: 'cap1.s4', slides: ['cap1.s4'] });
    expect(st.dispatch(setSpeaker, { character: 'beto' })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/não tem caixa de fala/);
    expect(st.dispatch(setSpeaker, { slides: ['cap1.s2'], character: 'zeca' })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/não existe/);
    // a fala muda; o hub fica como estava (aviso), numa entrada
    expect(st.dispatch(setSpeaker, { slides: ['cap1.s2', 'cap1.s4'], character: 'beto' })).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toMatch(/1 slide sem caixa de fala ficou como estava/);
    expect(entries(store)).toBe(1);
  });

  it('cor com transparência fica com a transparência; etiqueta sem preenchimento ganha a cor no TEXTO', () => {
    expect(tint('#FFFFFF80', '#2F78BE')).toBe('#2F78BE80');
    expect(tint('#000000', '#2f78be')).toBe('#2F78BE');
    const body: TextBody = {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      role: 'speaker',
      paragraphs: [
        { runs: [{ text: 'Ana', font: 'Arial', size: 20, color: '#11223380', bold: true }] },
        { runs: [{ text: 'sobra', font: 'Arial', size: 12, color: '#000000' }] },
      ],
    };
    expect(labelBody(body, 'Beto', '#2F78BE').paragraphs).toEqual([
      { runs: [{ text: 'Beto', font: 'Arial', size: 20, color: '#2F78BE80', bold: true }] },
    ]);
  });
});

describe('Nova Fala (Enter na aba Fala, Ctrl+Enter)', () => {
  it('duplica logo depois, esvazia a fala (estilo no fim), mantém o falante e o typewriter; 1 entrada', () => {
    const doc = templateDoc();
    const store = openStore(doc);
    store.getState().select({ slide: 'cap1.s3', slides: ['cap1.s3'] });
    expect(store.getState().dispatch(newLine, { mode: 'copy' })).toBe(true);
    expect(entries(store)).toBe(1);
    const after = store.getState().doc!;
    const order = orderedSlideIds(after.project);
    const id = store.getState().selection.slide!;
    expect(order.indexOf(id)).toBe(order.indexOf('cap1.s3') + 1);
    expect(order[order.indexOf(id) + 1]).toBe('cap1.s4');
    const slide = after.slides[id]!;
    expect(slide.name).toBeUndefined(); // "Segunda fala" é o nome do OUTRO slide
    expect(slide.advance).toEqual(after.slides['cap1.s3']!.advance);
    const parts = speechPartsOf(after, id);
    const box = shapeOf(after, id, parts.dialogue[0]!);
    expect(plain(box.text)).toBe('');
    expect(box.text!.paragraphs).toEqual([
      { runs: [], endStyle: { color: '#222222', font: 'Comic Sans MS', size: 24 } },
    ]);
    expect(box.text!.autofit).toBe('normal');
    expect(box.text!.role).toBe('dialogue');
    // o falante continua o mesmo (Beto) e o typewriter aponta para a caixa NOVA
    expect(currentSpeakerOf(after, id)?.id).toBe('beto');
    const effect = slide.timeline?.main[0]?.effects[0];
    expect(effect?.target).toEqual({ object: box.id });
    expect(effect?.iterate?.type).toBe('letter');
    // o slide original não mudou
    expect(after.slides['cap1.s3']).toBe(doc.slides['cap1.s3']);
    expectPlayable(after);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    expect(store.getState().selection.slide).toBe('cap1.s3');
  });

  it('não copia anotações nem Ao Entrar/Ao Sair (aviso); recusa slide sem caixa de fala', () => {
    const { project, sections } = templateParts();
    const s3 = sections.flatMap((f) => f.slides).find((s) => s.id === 'cap1.s3') as Slide;
    s3.notes = 'anotação da fala 2';
    s3.onEnter = [{ do: 'setVar', name: 'pontos', op: 'add', value: '1' }];
    project.variables = [{ name: 'pontos', type: 'number', initial: 0, scope: 'series' }];
    const store = openStore(createDoc(project, sections));
    expect(store.getState().dispatch(newLine, { after: 'cap1.s3', mode: 'copy' })).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toMatch(/Ao Entrar\/Ao Sair/);
    const id = store.getState().selection.slide!;
    const copy = store.getState().doc!.slides[id]!;
    expect(copy.notes).toBeUndefined();
    expect(copy.onEnter).toBeUndefined();
    expect(docProblems(store.getState().doc!)).toEqual([]);
    expect(store.getState().dispatch(newLine, { after: 'cap1.s4', mode: 'copy' })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/não tem caixa de fala/);
  });

  it('esvaziar guarda as propriedades do parágrafo e tira a escala do "Reduzir o texto"', () => {
    const body: TextBody = {
      insets: { l: 1, t: 1, r: 1, b: 1 },
      anchor: 't',
      wrap: true,
      autofit: 'normal',
      fontScale: 0.85,
      lineSpaceReduction: 0.1,
      role: 'dialogue',
      paragraphs: [
        {
          align: 'ctr',
          runs: [{ text: 'Uma fala bem longa', font: 'Arial', size: 30, color: '#123456', italic: true }],
        },
        { runs: [{ text: 'outra linha', font: 'Arial', size: 10, color: '#000000' }] },
      ],
    };
    const empty = emptiedBody(body);
    expect(empty.fontScale).toBeUndefined();
    expect(empty.lineSpaceReduction).toBeUndefined();
    expect(empty.paragraphs).toEqual([
      { align: 'ctr', runs: [], endStyle: { font: 'Arial', size: 30, color: '#123456', italic: true } },
    ]);
  });
});

describe('jogos importados: "Marcar como Caixa de Fala" + semelhante', () => {
  it('sem role nenhum não há fala; marcar UMA caixa e UMA etiqueta acha as dos outros slides', () => {
    const doc = templateDoc({ noRoles: true });
    const store = openStore(doc);
    expect(speechPartsOf(doc, 'cap1.s3').dialogue).toEqual([]);
    expect(store.getState().dispatch(newLine, { after: 'cap1.s3', mode: 'copy' })).toBe(false);
    const st = store.getState();
    expect(st.dispatch(markSpeechRole, { slide: 'cap1.s2', id: 'cap1.s2/2', role: 'dialogue' })).toBe(true);
    expect(st.dispatch(markSpeechRole, { slide: 'cap1.s2', id: 'cap1.s2/3', role: 'speaker' })).toBe(true);
    const marked = store.getState().doc!;
    const parts = speechPartsOf(marked, 'cap1.s3');
    expect(parts.dialogue).toEqual(['cap1.s3/2']);
    expect(parts.speaker).toEqual(['cap1.s3/3']);
    expect(parts.reference).toBe('cap1.s2');
    // Falante e Nova Fala pelo semelhante
    expect(st.dispatch(setSpeaker, { slides: ['cap1.s3'], character: 'ana' })).toBe(true);
    expect(plain(shapeOf(store.getState().doc!, 'cap1.s3', 'cap1.s3/3').text)).toBe('Ana');
    expect(shapeOf(store.getState().doc!, 'cap1.s3', 'cap1.s3/2').line?.fill).toEqual({
      type: 'solid',
      color: '#D2486C',
    });
    expect(st.dispatch(newLine, { after: 'cap1.s3', mode: 'copy' })).toBe(true);
    const id = store.getState().selection.slide!;
    expect(plain(shapeOf(store.getState().doc!, id, speechPartsOf(store.getState().doc!, id).dialogue[0]!).text)).toBe(
      '',
    );
    expectPlayable(store.getState().doc!);
    // desmarcar volta ao que era
    expect(st.dispatch(markSpeechRole, { slide: 'cap1.s2', id: 'cap1.s2/2', role: 'dialogue' })).toBe(false);
    while (store.getState().canUndo()) store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('só forma com texto pode ser caixa de fala', () => {
    const store = openStore(templateDoc());
    // o ▶ é forma SEM texto
    expect(store.getState().dispatch(markSpeechRole, { slide: 'cap1.s2', id: 'cap1.s2/4', role: 'dialogue' })).toBe(
      false,
    );
    expect(store.getState().messages.at(-1)?.text).toMatch(/Só uma forma com texto/);
  });
});

describe('aba Fala: texto puro ⇄ corpo (plain.ts)', () => {
  const S = { font: 'Comic Sans MS', size: 24, color: '#222222' } as const;
  const B = { ...S, bold: true } as const;
  const body = (paragraphs: Paragraph[]): TextBody => ({
    insets: { l: 0, t: 0, r: 0, b: 0 },
    anchor: 't',
    wrap: true,
    autofit: 'normal',
    role: 'dialogue',
    paragraphs,
  });

  it('a troca contígua (prefixo/sufixo comuns) não parte emoji', () => {
    expect(plainEdit('abc', 'abc')).toBeNull();
    expect(plainEdit('abc', 'abXc')).toEqual({ start: 2, end: 2, inserted: 'X' });
    expect(plainEdit('oi 😀', 'oi 😃')).toEqual({ start: 3, end: 5, inserted: '😃' });
  });

  it('digitar no fim continua no estilo do último trecho; o negrito do meio fica', () => {
    const b = body([
      {
        runs: [
          { ...S, text: 'Oi, ' },
          { ...B, text: 'Beto' },
          { ...S, text: '!' },
        ],
      },
    ]);
    const r = applyPlainText(b, 'Oi, Beto! Tudo bem?');
    expect(r.body.paragraphs[0]!.runs).toEqual([
      { ...S, text: 'Oi, ' },
      { ...B, text: 'Beto' },
      { ...S, text: '! Tudo bem?' },
    ]);
    // sem mudança = o MESMO corpo (nenhum despacho)
    expect(applyPlainText(b, 'Oi, Beto!').body).toBe(b);
  });

  it('corpo vazio (Nova Fala) recebe o texto no estilo do fim do parágrafo', () => {
    const b = body([{ runs: [], endStyle: S }]);
    const r = applyPlainText(b, 'Primeira linha\nsegunda');
    // o estilo de fim do parágrafo fica (o PowerPoint guarda o `endParaRPr`)
    expect(r.body.paragraphs).toEqual([{ runs: [{ ...S, text: 'Primeira linha\nsegunda' }], endStyle: S }]);
    expect(bodyPlainText(r.body)).toBe('Primeira linha\nsegunda');
  });

  it('apagar através do fim de parágrafo junta os dois (propriedades do 1º); alvos remapeados', () => {
    const b = body([
      { align: 'ctr', runs: [{ ...S, text: 'abc' }] },
      { runs: [{ ...B, text: 'def' }] },
      { runs: [{ ...S, text: 'ghi' }] },
    ]);
    expect(bodyPlainText(b)).toBe('abc\ndef\nghi');
    const r = applyPlainText(b, 'abef\nghi');
    expect(r.body.paragraphs).toEqual([
      {
        align: 'ctr',
        runs: [
          { ...S, text: 'ab' },
          { ...B, text: 'ef' },
        ],
      },
      { runs: [{ ...S, text: 'ghi' }] },
    ]);
    // parágrafo 2 (ghi) vira o 1; o caractere 9 ('h') anda 3 para trás ('c', o fim do parágrafo e o 'd'); o 'd' (4) saiu
    expect(r.remap!.paragraph(2, 'start')).toEqual({ index: 1, deleted: false });
    expect(r.remap!.paragraph(0, 'start')).toEqual({ index: 0, deleted: false });
    expect(r.remap!.char(9, 'start')).toEqual({ offset: 6, deleted: false });
    expect(r.remap!.char(4, 'start').deleted).toBe(true);
    expect(r.remap!.char(1, 'start')).toEqual({ offset: 1, deleted: false });
  });

  it('quebra do sistema vira quebra de linha; caractere de controle sai (tabulação fica)', () => {
    const b = body([{ runs: [], endStyle: S }]);
    const typed = ['a', String.fromCharCode(13, 10), 'b', String.fromCharCode(1), 'c', String.fromCharCode(9), 'd'];
    expect(bodyPlainText(applyPlainText(b, typed.join('')).body)).toBe(`a\nbc${String.fromCharCode(9)}d`);
    expect(cleanPlainText(`x${String.fromCharCode(0x2028)}y`)).toBe('x\ny');
  });

  it('link e campo só ficam onde o texto não mudou', () => {
    const link: TextLink = { click: [{ do: 'goto', slide: 'cap1.s4' }] };
    const b = body([
      {
        runs: [
          { ...S, text: 'veja ', link },
          { ...S, text: '7', field: 'slidenum' },
        ],
      },
    ]);
    const r = applyPlainText(b, 'veja 7 agora');
    expect(r.body.paragraphs[0]!.runs).toEqual([
      { ...S, text: 'veja ', link },
      { ...S, text: '7', field: 'slidenum' },
      { ...S, text: ' agora' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// JANTAR real (cópia; sem `role` de fala — pedido 12 ao importador)
// ---------------------------------------------------------------------------

const JANTAR = join(LOCAL_PROJECTS, 'jantar');
const HAS_JANTAR = existsSync(join(JANTAR, 'project.json'));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function jantarDoc(withRoles = false): EditorDoc {
  if (!tmp) {
    tmp = mkdtempSync(join(tmpdir(), 'vnbobo-e15-speech-'));
    cpSync(join(JANTAR, 'project.json'), join(tmp, 'project.json'));
    cpSync(join(JANTAR, 'chapters'), join(tmp, 'chapters'), { recursive: true });
  }
  const d = tmp;
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(d, s.file), 'utf8')) as SectionFile),
  );
  // O JANTAR é REIMPORTADO com os papéis de fala (`text.role`, I01 da F5). `jantarDoc()` = o projeto SEM papel
  // (o "semelhante" acha as caixas pela GEOMETRIA, a regra 2: 798); `jantarDoc(true)` = como está no disco.
  if (!withRoles)
    for (const f of files)
      for (const s of f.slides)
        forEachObject(s.objects, (o) => {
          if (o.kind === 'shape' && (o.text?.role === 'dialogue' || o.text?.role === 'speaker')) delete o.text.role;
        });
  return createDoc(project, files);
}

/** A 1ª caixa de fala do JANTAR pela geometria (a mesma referência do teste do E06). */
function firstBox(doc: EditorDoc): { slide: string; id: string } {
  for (const sid of orderedSlideIds(doc.project)) {
    let hit = null as string | null;
    walkObjects(doc, sid, (o) => {
      if (
        !hit &&
        o.kind === 'shape' &&
        Math.abs(o.x - 220.8) <= 1 &&
        Math.abs(o.y - 49.7) <= 1 &&
        Math.abs(o.w - 518.4) <= 1 &&
        o.h > 100
      ) {
        hit = o.id;
      }
    });
    if (hit) return { slide: sid, id: hit };
  }
  throw new Error('caixa de fala não achada');
}

describe.skipIf(!HAS_JANTAR)('JANTAR real (cópia): marcar uma caixa acha as outras', { timeout: 300_000 }, () => {
  it('as caixas dos outros slides pelo semelhante; Nova Fala e Falante em 10 slides', () => {
    const doc = jantarDoc();
    const store = openStore(doc);
    const ref = firstBox(doc);
    expect(store.getState().dispatch(markSpeechRole, { slide: ref.slide, id: ref.id, role: 'dialogue' })).toBe(true);
    const marked = store.getState().doc!;
    const ids = orderedSlideIds(marked.project);
    const t0 = performance.now();
    let boxes = 0;
    let slides = 0;
    for (const id of ids) {
      const n = speechPartsOf(marked, id).dialogue.length;
      boxes += n;
      if (n) slides++;
    }
    const coldMs = performance.now() - t0;
    const t1 = performance.now();
    for (const id of ids) speechPartsOf(marked, id);
    const warmMs = performance.now() - t1;
    console.log(
      `[E15] JANTAR: 1 caixa marcada → ${boxes} caixas de fala em ${slides} de ${ids.length} slides ` +
        `(todos os slides: ${coldMs.toFixed(0)} ms frio, ${warmMs.toFixed(0)} ms quente)`,
    );
    expect(boxes).toBe(798);
    // personagens novos (o JANTAR importado não tem) e Falante em 10 slides de fala = 1 entrada
    store.getState().dispatch(addCharacter, { name: 'Teste A', color: '#D2486C' });
    const ch = store.getState().doc!.project.characters.at(-1)!;
    const ten = ids.filter((id) => speechPartsOf(marked, id).dialogue.length > 0).slice(0, 10);
    const before = store.getState().history.past.length;
    const t2 = performance.now();
    expect(store.getState().dispatch(setSpeaker, { slides: ten, character: ch.id })).toBe(true);
    const speakerMs = performance.now() - t2;
    expect(store.getState().history.past.length).toBe(before + 1);
    // Nova Fala num slide de fala: a caixa da cópia vazia, o resto igual
    const t3 = performance.now();
    expect(store.getState().dispatch(newLine, { after: ten[0]!, mode: 'copy' })).toBe(true);
    const lineMs = performance.now() - t3;
    const copy = store.getState().selection.slide!;
    const now = store.getState().doc!;
    expect(plain(shapeOf(now, copy, speechPartsOf(now, copy).dialogue[0]!).text)).toBe('');
    expect(docProblems(now)).toEqual([]);
    console.log(`[E15] JANTAR: Falante em 10 slides ${speakerMs.toFixed(0)} ms; Nova Fala ${lineMs.toFixed(0)} ms`);
    while (store.getState().canUndo()) store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });
  it('COM os papéis do importador (I01): as 799 caixas já vêm marcadas (sem marcar nada) e marcar de novo não muda o documento', () => {
    const doc = jantarDoc(true);
    const store = openStore(doc);
    const ref = firstBox(doc);
    expect(store.getState().dispatch(markSpeechRole, { slide: ref.slide, id: ref.id, role: 'dialogue' })).toBe(false);
    expect(store.getState().doc).toEqual(doc);
    let boxes = 0;
    for (const id of orderedSlideIds(doc.project)) boxes += speechPartsOf(doc, id).dialogue.length;
    expect(boxes).toBe(799);
  });
});
