// @vitest-environment node
/**
 * LOCALIZAR / SUBSTITUIR (E04): comparador (padrão = só a CAIXA, como o PowerPoint; "Ignorar
 * acentos"; "Diferenciar maiúsculas" = exato) com posições exatas, índice de texto por slide, busca por número ("ep2 705" / "ep2 #705"), Localizar Próxima com
 * volta, Substituir dentro dos trechos (estilo, campos, parágrafo vazio), Substituir Tudo = UM
 * comando, rótulo de variável (só o texto literal do modelo), autoajuste medido no MESMO comando,
 * Substituir Fontes. Com o SUB real (cópia, `skipIf`): tempos de busca, "ep2 #705"
 * depois de inserir 3 slides antes e Substituir em 800 slides = 1 entrada.
 */
import {
  parseTemplate,
  type Paragraph,
  type Run,
  type SceneObject,
  type ShapeObject,
  type TextBody,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import {
  autofitTargets,
  charTargetedObjects,
  countFolded,
  escapeTemplateText,
  findInText,
  fold,
  foldBy,
  foldCase,
  foldModeOf,
  foldWithMap,
  fontsInUse,
  labelSearchText,
  replaceFonts,
  replaceInBody,
  replaceText,
} from '../src/doc/commands/find.ts';
import { newSlide } from '../src/doc/commands/slides.ts';
import { createDoc, orderedSlideIds, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { openProjectInto } from '../src/io/open.ts';
import { measureReplaceFits, optionsOf, stepHit } from '../src/thumbnails/find.ts';
import { pickerRows } from '../src/thumbnails/picker-rows.ts';
import {
  countInSlide,
  haystack,
  hitsInSlide,
  numberHits,
  parseNumberQuery,
  searchDoc,
  slidesMatching,
  slideTextEntry,
  snippetOf,
  warmTextIndex,
} from '../src/thumbnails/text-index.ts';
import { docProblems, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';
import { copySub, folderSource, HAS_SUB, SUB_TEST_TIMEOUT_MS, timed } from './thumbnails-support.ts';

const style = { font: 'Comic Sans MS', size: 20, color: '#FFFFFF' } as const;
const run = (text: string, extra: Partial<Run> = {}): Run => ({ ...style, text, ...extra });
const body = (...paragraphs: Paragraph[]): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs,
});
const textOf = (b: TextBody): string => b.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc);
  return store;
}

/** O projeto sintético com `edits[id]` aplicado a cada objeto `id` (procura dentro dos grupos). */
function syntheticWith(edits: Record<string, (o: SceneObject) => SceneObject>): EditorDoc {
  const { project, sections } = syntheticProject();
  const walk = (list: SceneObject[]): SceneObject[] =>
    list.map((o) => {
      const edit = edits[o.id];
      if (edit) return edit(o);
      return o.kind === 'group' ? { ...o, children: walk(o.children) } : o;
    });
  for (const f of sections) for (const sl of f.slides) sl.objects = walk(sl.objects);
  return createDoc(project, sections);
}

describe('comparador', () => {
  it('dobra acento e caixa ("Ignorar acentos"); volta às posições EXATAS do original', () => {
    expect(fold('Ação ÉPICA')).toBe('acao epica');
    const { folded, map } = foldWithMap('Ação');
    expect(folded).toBe('acao');
    expect(map).toEqual([0, 1, 2, 3, 4]);
    // forma decomposta (e + acento combinante): a ocorrência cobre o acento
    const decomposed = 'Café bom';
    expect(findInText(decomposed, 'café')).toEqual([{ start: 0, end: 5 }]);
    // padrão (como o PowerPoint): só a CAIXA — "AÇÃO" acha "Ação", não "acao"; "Ignorar acentos": os dois
    expect(findInText('Ação e acao', 'AÇÃO')).toEqual([{ start: 0, end: 4 }]);
    expect(findInText('Ação e acao', 'AÇÃO', { ignoreAccents: true })).toEqual([
      { start: 0, end: 4 },
      { start: 7, end: 11 },
    ]);
  });

  it('acento: padrão respeita ("esta" ≠ "está"), Ignorar acentos dobra, Diferenciar maiúsculas = exato; NFD composto × decomposto', () => {
    const composed = 'Está esta ESTA'; // "á" composto (U+00E1)
    const decomposed = 'Esta\u0301 esta ESTA'; // "a" + acento combinante (U+0301)
    expect(decomposed.length).toBe(composed.length + 1);
    for (const text of [composed, decomposed]) {
      const k = text.length - composed.length; // o decomposto tem 1 a mais depois do "Está"
      // padrão: "esta" não acha "Está" (a ocorrência não pode parar antes do acento combinante)
      expect(findInText(text, 'esta')).toEqual([
        { start: 5 + k, end: 9 + k },
        { start: 10 + k, end: 14 + k },
      ]);
      // "está" composto ou decomposto acha o "Está" das DUAS formas, cobrindo o acento inteiro
      expect(findInText(text, 'está')).toEqual([{ start: 0, end: 4 + k }]);
      expect(findInText(text, 'esta\u0301')).toEqual([{ start: 0, end: 4 + k }]);
      expect(findInText(text, 'ESTÁ')).toEqual([{ start: 0, end: 4 + k }]);
      // Ignorar acentos: as três
      expect(findInText(text, 'esta', { ignoreAccents: true })).toHaveLength(3);
      // Diferenciar maiúsculas = exato (com ela, Ignorar acentos não vale)
      expect(findInText(text, 'esta', { matchCase: true })).toEqual([{ start: 5 + k, end: 9 + k }]);
      expect(findInText(text, 'esta', { matchCase: true, ignoreAccents: true })).toEqual([
        { start: 5 + k, end: 9 + k },
      ]);
    }
    // exato com acento combinante: "Esta" não para antes do U+0301
    expect(findInText(decomposed, 'Esta', { matchCase: true })).toEqual([]);
    // "e" não acha "é"/"É"; "é" acha "é" e "É" (só a caixa)
    expect(findInText('é É e', 'e')).toEqual([{ start: 4, end: 5 }]);
    expect(findInText('é É e', 'é')).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ]);
    expect(foldModeOf({})).toBe('case');
    expect(foldModeOf({ ignoreAccents: true })).toBe('accents');
    expect(foldModeOf({ matchCase: true, ignoreAccents: true })).toBe('exact');
    expect(foldCase('Está')).toBe('esta\u0301');
    expect(foldCase('ABC')).toBe('abc');
    // a interface: com "Diferenciar maiúsculas" a opção de acento nem vai para a busca
    expect(optionsOf({ matchCase: true, wholeWord: false, ignoreAccents: true })).toEqual({ matchCase: true });
    expect(optionsOf({ matchCase: false, wholeWord: true, ignoreAccents: true })).toEqual({
      wholeWord: true,
      ignoreAccents: true,
    });
    // a contagem rápida do palheiro (`countFolded`) segue a MESMA regra do `findInText` em cada modo
    for (const mode of ['exact', 'case', 'accents'] as const) {
      const opts = mode === 'exact' ? { matchCase: true } : mode === 'accents' ? { ignoreAccents: true } : {};
      for (const text of [composed, decomposed, 'é É e', 'Ação e acao', 'caçar CAÇAR cacar']) {
        for (const q of ['esta', 'está', 'e', 'é', 'ação', 'acao', 'ESTA', 'caça', 'ca']) {
          expect(countFolded(foldBy(mode, text), foldBy(mode, q), mode), `${mode}: ${text} / ${q}`).toBe(
            findInText(text, q, opts).length,
          );
        }
      }
    }
  });

  it('atalho ASCII do fold e dobrar por parte = o mesmo palheiro (índice frio mais barato)', () => {
    const slow = (s: string): string =>
      s
        .normalize('NFD')
        .replace(/\p{M}+/gu, '')
        .toLowerCase();
    const samples = [
      'Retângulo 5',
      'TextBox 12',
      'ABC xyz 0-9 !?',
      '\u0301começa com acento combinante',
      'Café bom',
      'ΟΔΟΣ ΣΟΦΟΣ',
      'İstanbul ẞ ǅ',
      '',
      'a\tb\nc',
    ];
    for (const s of samples) expect(fold(s)).toBe(slow(s));
    // o separador do palheiro (U+0000) não deixa a NFD, as marcas nem a caixa atravessarem
    const SEP = '\u0000';
    for (let i = 0; i < samples.length; i++) {
      const parts = [samples[i] as string, samples[(i + 1) % samples.length] as string, 'ΣΑΣ'];
      expect(parts.map(fold).join(SEP)).toBe(slow(parts.join(SEP)));
    }
  });

  it('Diferenciar maiúsculas = exato; palavras inteiras', () => {
    expect(findInText('Ana ana ANA', 'ana', { matchCase: true })).toEqual([{ start: 4, end: 7 }]);
    expect(findInText('ana banana anagrama ana.', 'ana', { wholeWord: true })).toEqual([
      { start: 0, end: 3 },
      { start: 20, end: 23 },
    ]);
    expect(findInText('', 'x')).toEqual([]);
    expect(findInText('x', '')).toEqual([]);
  });

  it('trecho em volta com a marca', () => {
    const s = snippetOf('um texto bem longo com a palavra alvo no meio de tudo isso aqui', 33, 37, 30);
    expect(s.text.slice(s.mark[0], s.mark[1])).toBe('alvo');
    expect(s.text.startsWith('…')).toBe(true);
  });
});

describe('Substituir dentro dos trechos', () => {
  it('ocorrência que atravessa trechos: herda o estilo de onde começa; trechos vazios saem', () => {
    const b = body({ runs: [run('Olá, mu'), run('ndo', { bold: true }), run('!')] });
    const r = replaceInBody(b, 'mundo', 'jogo');
    expect(r.replaced).toBe(1);
    expect(r.body.paragraphs[0]!.runs.map((x) => [x.text, !!x.bold])).toEqual([
      ['Olá, jogo', false],
      ['!', false],
    ]);
    // corpo original intacto (sem mutação)
    expect(textOf(b)).toBe('Olá, mundo!');
  });

  it('várias ocorrências e escolha por índice (a do Localizar)', () => {
    const b = body({ runs: [run('a-a-a')] }, { runs: [run('a')] });
    expect(textOf(replaceInBody(b, 'a', 'B').body)).toBe('B-B-B\nB');
    expect(textOf(replaceInBody(b, 'a', 'B', {}, (k) => k === 3).body)).toBe('a-a-a\nB');
    expect(textOf(replaceInBody(b, 'a', 'B', {}, (k) => k === 1).body)).toBe('a-B-a\na');
  });

  it('campo não é tocado; parágrafo que esvazia guarda o estilo em endStyle', () => {
    const b = body({ runs: [run('pág. '), run('7', { field: 'slidenum' })] }, { runs: [run('apagar', { size: 31 })] });
    const r = replaceInBody(b, '7', 'X');
    expect(r.replaced).toBe(0);
    expect(r.skippedFields).toBe(1);
    expect(r.body).toBe(b);
    const e = replaceInBody(b, 'apagar', '');
    expect(e.body.paragraphs[1]!.runs).toEqual([]);
    expect(e.body.paragraphs[1]!.endStyle?.size).toBe(31);
  });

  it('nada achado = mesmo corpo (mesma referência)', () => {
    const b = body({ runs: [run('nada aqui')] });
    expect(replaceInBody(b, 'zzz', 'y').body).toBe(b);
  });
});

describe('índice de texto e busca', () => {
  const doc = fixtureDoc();

  it('entrada por slide: texto, nomes de objeto, anotações, nome do slide (memoizada)', () => {
    const e = slideTextEntry(doc, 'demo.s257')!;
    expect(e.parts.map((p) => p.kind)).toEqual(expect.arrayContaining(['text', 'objectName']));
    expect(slideTextEntry(doc, 'demo.s257')).toBe(e);
    const t = slideTextEntry(doc, 'demo.s256')!;
    expect(t.parts[0]).toEqual({ kind: 'slideName', text: 'Título' });
  });

  it('sem caixa; sem ACENTO só com "Ignorar acentos"; na ordem do documento; conta tudo mesmo com limite', () => {
    // o texto é "CAPÍTULO CONCLUÍDO": a caixa nunca conta; o acento, só com "Ignorar acentos"
    expect(searchDoc(doc, 'capítulo').total).toBe(1);
    expect(searchDoc(doc, 'CAPITULO').total).toBe(0);
    const r = searchDoc(doc, 'CAPITULO', { ignoreAccents: true });
    expect(r.total).toBe(1);
    expect(r.hits[0]).toMatchObject({ slide: 'demo.s259', kind: 'text' });
    expect(r.hits[0]!.snippet.slice(r.hits[0]!.mark[0], r.hits[0]!.mark[1])).toBe('CAPÍTULO');
    // cada modo tem o seu palheiro (feito na 1ª busca que o pede)
    const e = slideTextEntry(doc, 'demo.s259')!;
    expect(haystack(e, 'case')).toContain(foldCase('capítulo')); // NFD em minúsculas
    expect(haystack(e, 'case')).not.toContain('capitulo');
    expect(haystack(e, 'accents')).toContain('capitulo');
    expect(haystack(e, 'exact')).toContain('CAPÍTULO');
    for (const mode of ['exact', 'case', 'accents'] as const) {
      const opts = mode === 'exact' ? { matchCase: true } : mode === 'accents' ? { ignoreAccents: true } : {};
      for (const q of ['CAPÍTULO', 'capitulo', 'Você', 'voce', 'é', 'e']) {
        // contagem rápida pelo palheiro = ocorrências por parte
        for (const id of orderedSlideIds(doc.project)) {
          expect(countInSlide(doc, id, q, opts), `${mode} ${id} ${q}`).toBe(hitsInSlide(doc, id, q, opts).length);
        }
        expect(slidesMatching(doc, q, opts)).toEqual(
          orderedSlideIds(doc.project).filter((id) => hitsInSlide(doc, id, q, opts).length > 0),
        );
      }
    }
    const limited = searchDoc(doc, 'e', {}, 1);
    expect(limited.hits).toHaveLength(1);
    expect(limited.total).toBeGreaterThan(1);
    expect(limited.total).toBe(orderedSlideIds(doc.project).reduce((n, id) => n + countInSlide(doc, id, 'e'), 0));
    expect(searchDoc(doc, 'fala', { kinds: ['objectName'] }).hits.map((h) => h.kind)).toEqual(['objectName']);
  });

  it('aquecer prepara os palheiros do Localizar (padrão: sem caixa) e do SlidePicker (sem acento)', async () => {
    const d = fixtureDoc();
    const r = await warmTextIndex(d, { schedule: (fn) => fn() });
    expect(r.indexed).toBe(orderedSlideIds(d.project).length);
    const e = slideTextEntry(d, 'demo.s259')!;
    expect(Object.keys(e.hay ?? {}).sort()).toEqual(['accents', 'case']);
  });

  it('"12", "#3", "original 3", "demo 2", "slide 4": número atual × posição no .pptm', () => {
    const p = doc.project;
    expect(parseNumberQuery(p, '12')).toEqual({ original: false, n: 12 });
    expect(parseNumberQuery(p, '#3')).toEqual({ original: true, n: 3 });
    expect(parseNumberQuery(p, 'original 3')).toEqual({ original: true, n: 3 });
    expect(parseNumberQuery(p, 'demo 2')).toEqual({ chapter: 'demo', original: false, n: 2 });
    expect(parseNumberQuery(p, 'Demonstração #2')).toEqual({ chapter: 'demo', original: true, n: 2 });
    expect(parseNumberQuery(p, 'slide 4')).toEqual({ original: false, n: 4 });
    expect(parseNumberQuery(p, 'Ana fala')).toBeNull();
    expect(parseNumberQuery(p, 'x 3')).toBeNull();
    expect(numberHits(doc, { original: false, n: 2 }, 'demo')).toEqual([
      { slide: 'demo.s257', chapter: 'demo', number: 2 },
    ]);
    expect(numberHits(doc, { original: true, n: 4 })).toEqual([
      { slide: 'demo.s259', chapter: 'demo', number: 4, originalIndex: 4 },
    ]);
  });

  it('#N acha pela posição ORIGINAL mesmo depois de inserir slides antes; N acha pela atual', () => {
    const store = storeWith(fixtureDoc());
    for (let i = 0; i < 3; i++) store.getState().dispatch(newSlide, { after: 'demo.s256' });
    const d = store.getState().doc!;
    expect(numberHits(d, { original: true, n: 3 })[0]).toMatchObject({ slide: 'demo.s258', number: 6 });
    expect(numberHits(d, { original: false, n: 3 }, 'demo')[0]!.slide).not.toBe('demo.s258');
  });

  it('Localizar Próxima/Anterior: a partir do cursor, dando a volta', () => {
    const d = syntheticDoc();
    // "Uma fala." (a.s7) e "Olá, mundo." (a.s1, dentro do grupo)
    const a = stepHit(d, 'a', {}, { slide: 'a.s7', cursor: null }, 1)!;
    expect(a.slide).toBe('a.s7');
    const b = stepHit(d, 'a', {}, { slide: 'a.s7', cursor: { slide: 'a.s7', part: a.part, start: a.start } }, 1)!;
    expect(b.slide === 'a.s7' && b.start > a.start).toBe(true);
    // depois da última ocorrência do projeto, volta ao começo
    let cur = b;
    const seen = new Set<string>();
    for (let i = 0; i < 50 && !seen.has(`${cur.slide}:${cur.part}:${cur.start}`); i++) {
      seen.add(`${cur.slide}:${cur.part}:${cur.start}`);
      cur = stepHit(
        d,
        'a',
        {},
        { slide: cur.slide, cursor: { slide: cur.slide, part: cur.part, start: cur.start } },
        1,
      )!;
    }
    expect(seen.size).toBe(searchDoc(d, 'a').total);
    const prev = stepHit(d, 'mundo', {}, { slide: 'a.s7', cursor: null }, -1)!;
    expect(prev.slide).toBe('a.s1');
    expect(stepHit(d, 'zzzz', {}, { slide: 'a.s1', cursor: null }, 1)).toBeNull();
  });
});

describe('SlidePicker: linhas (puro)', () => {
  it('sem busca: relativos no topo, capítulos e seções; com busca: número e texto', () => {
    const d = syntheticDoc();
    const all = pickerRows(d, '', { relative: ['next', 'prev'] });
    expect(all.found).toBeNull();
    expect(all.rows.slice(0, 2).map((r) => r.kind === 'relative' && r.rel)).toEqual(['next', 'prev']);
    expect(all.rows.filter((r) => r.kind === 'slide')).toHaveLength(orderedSlideIds(d.project).length);
    // 2 capítulos (cabeçalho de cada) + as 3 seções do 1º (o 2º tem uma só: sem cabeçalho)
    expect(all.rows.filter((r) => r.kind === 'header').map((r) => r.kind === 'header' && r.text)).toEqual([
      d.project.chapters[0]!.title,
      'Início',
      'Meio',
      'Extra',
      d.project.chapters[1]!.title,
    ]);
    // texto (anotação "pausa" do a.s9), sem acento/caixa
    const byText = pickerRows(d, 'PAUSA');
    expect(byText.found).toBe(1);
    expect(byText.rows.filter((r) => r.kind === 'slide').map((r) => r.kind === 'slide' && r.slide)).toEqual(['a.s9']);
    // procurar SLIDE ignora o acento (não troca nada): "OLA" acha o "Olá, mundo." do a.s1
    const byAccent = pickerRows(d, 'OLA');
    expect(byAccent.rows.filter((r) => r.kind === 'slide').map((r) => r.kind === 'slide' && r.slide)).toEqual(['a.s1']);
    expect(searchDoc(d, 'OLA').total).toBe(0); // o Localizar, no padrão, respeita o acento
    // só um capítulo
    expect(pickerRows(d, '', { chapter: 'b' }).rows.every((r) => r.kind !== 'slide' || r.chapter === 'b')).toBe(true);
  });

  it('"#N" = posição no .pptm: nota "era N" só quando a posição atual mudou', () => {
    const store = storeWith(fixtureDoc());
    expect(
      pickerRows(store.getState().doc!, '#3').rows.find((r) => r.kind === 'slide' && r.slide === 'demo.s258'),
    ).not.toHaveProperty('note');
    store.getState().dispatch(newSlide, { after: 'demo.s256' });
    const row = pickerRows(store.getState().doc!, '#3').rows.find((r) => r.kind === 'slide');
    expect(row).toMatchObject({ slide: 'demo.s258', number: 4, note: 'era 3 no .pptm' });
  });
});

describe('comandos Substituir / Substituir Fontes', () => {
  it('Substituir Tudo: UMA entrada, válido, relatório, desfazer volta igual (Ignorar acentos: "a" troca também "á")', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const report = { replaced: 0, slides: 0 };
    const args = { query: 'A', replacement: 'Æ', ignoreAccents: true, report };
    expect(store.getState().dispatch(replaceText, args)).toBe(true);
    expect(store.getState().history.past).toHaveLength(1);
    const after = store.getState().doc!;
    expect(docProblems(after)).toEqual([]);
    expect(report.slides).toBe(2);
    expect(report.replaced).toBe(searchDoc(doc, 'A', { kinds: ['text', 'label'], ignoreAccents: true }).total);
    expect(textOf((readObject(after, 'a.s7', 'a.s7/2') as unknown as ShapeObject).text!)).toBe('UmÆ fÆlÆ.');
    expect(textOf((readObject(after, 'a.s1', 'a.s1/11') as unknown as ShapeObject).text!)).toBe('OlÆ, mundo.');
    expect(searchDoc(after, 'fala').total).toBe(0);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('Substituir Tudo no PADRÃO respeita o acento: "a" não troca o "á" (a lista mostra o que será trocado)', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const report = { replaced: 0, slides: 0 };
    expect(store.getState().dispatch(replaceText, { query: 'A', replacement: 'Æ', report })).toBe(true);
    const after = store.getState().doc!;
    expect(report).toEqual({ replaced: 3, slides: 1 });
    // a contagem do botão "Substituir Tudo (N)" do painel = o que o comando troca
    expect(report.replaced).toBe(searchDoc(doc, 'A', { kinds: ['text', 'label'] }).total);
    expect(textOf((readObject(after, 'a.s1', 'a.s1/11') as unknown as ShapeObject).text!)).toBe('Olá, mundo.');
    expect(textOf((readObject(after, 'a.s7', 'a.s7/2') as unknown as ShapeObject).text!)).toBe('UmÆ fÆlÆ.');
    expect(docProblems(after)).toEqual([]);
    // "á" acentuado troca só o acentuado (composto no texto; a busca chega decomposta)
    const store2 = storeWith(doc);
    expect(store2.getState().dispatch(replaceText, { query: 'A\u0301', replacement: 'Á' })).toBe(true);
    expect(textOf((readObject(store2.getState().doc!, 'a.s1', 'a.s1/11') as unknown as ShapeObject).text!)).toBe(
      'OlÁ, mundo.',
    );
    expect(textOf((readObject(store2.getState().doc!, 'a.s7', 'a.s7/2') as unknown as ShapeObject).text!)).toBe(
      'Uma fala.',
    );
  });

  it('Substituir (uma ocorrência) troca SÓ ela; rótulo de variável; recusa sem achar', () => {
    const doc = syntheticDoc();
    const store = storeWith(doc);
    const s = store.getState();
    expect(
      s.dispatch(replaceText, {
        query: 'a',
        replacement: '4',
        only: { slide: 'a.s7', object: 'a.s7/2', occurrence: 1 },
      }),
    ).toBe(true);
    const shape = readObject(store.getState().doc!, 'a.s7', 'a.s7/2') as unknown as ShapeObject;
    expect(textOf(shape.text!)).toBe('Uma f4la.');
    expect(
      store.getState().dispatch(replaceText, { query: 'C', replacement: 'moedas', matchCase: true, wholeWord: true }),
    ).toBe(true);
    const label = readObject(store.getState().doc!, 'a.s1', 'a.s1/15');
    expect(label?.kind === 'control' && label.control.type === 'label' && label.control.text).toBe('{money} moedas');
    expect(store.getState().dispatch(replaceText, { query: 'nao existe', replacement: 'x' })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/Não foi encontrado/);
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('objeto com animação por CARACTERES fica de fora com aviso', () => {
    const doc = syntheticDoc();
    const slide = doc.slides['a.s7']!;
    const withChars: EditorDoc = {
      ...doc,
      slides: {
        ...doc.slides,
        'a.s7': {
          ...slide,
          timeline: {
            main: [
              {
                trigger: 'auto',
                effects: [
                  {
                    target: { object: 'a.s7/2', chars: [0, 3] },
                    class: 'entr',
                    start: 'with',
                    delay: 0,
                    behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', dur: 1, delay: 0 }],
                  },
                ],
              },
            ],
          },
        } as typeof slide,
      },
    };
    expect([...charTargetedObjects(withChars.slides['a.s7']!)]).toEqual(['a.s7/2']);
    const store = storeWith(withChars);
    expect(store.getState().dispatch(replaceText, { query: 'fala', replacement: 'voz' })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/animação por trecho de caracteres/);
    expect(store.getState().dispatch(replaceText, { query: 'mundo', replacement: 'jogo' })).toBe(true);
  });

  it('Substituir Fontes: todos os trechos, fins de parágrafo; substituta gravada; desfazer', () => {
    const doc = syntheticDoc();
    expect(fontsInUse(doc)[0]).toMatchObject({ font: 'Comic Sans MS' });
    const store = storeWith(doc);
    const sub = { family: 'Arimo', metricCompatible: true };
    expect(store.getState().dispatch(replaceFonts, { from: 'Comic Sans MS', to: 'Arial', substitution: sub })).toBe(
      true,
    );
    const after = store.getState().doc!;
    expect(fontsInUse(after).map((f) => f.font)).toEqual(['Arial']);
    expect(after.project.fonts.substitutions['Arial']).toEqual(sub);
    expect(docProblems(after)).toEqual([]);
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    expect(store.getState().dispatch(replaceFonts, { from: 'Inexistente', to: 'Arial' })).toBe(false);
  });
});

describe('rótulo de variável: só o texto LITERAL do modelo', () => {
  const Z = String.fromCharCode(0);
  /** O rótulo `a.s1/15` (dentro do grupo) com outro modelo. */
  const withLabel = (text: string): EditorDoc =>
    syntheticWith({
      'a.s1/15': (o) => (o.kind === 'control' ? ({ ...o, control: { ...o.control, text } } as SceneObject) : o),
    });
  const labelText = (d: EditorDoc): string | null => {
    const o = readObject(d, 'a.s1', 'a.s1/15');
    return o?.kind === 'control' && o.control.type === 'label' ? o.control.text : null;
  };

  it('labelSearchText: expressões {…} e chaves {{ }} viram U+0000 (MESMO comprimento); "{" sem "}" = até o fim', () => {
    const cases: [string, string][] = [
      ['{money} C', `${Z.repeat(7)} C`],
      ['{{literal}} e {x}', `${Z}${Z}literal${Z}${Z} e ${Z.repeat(3)}`],
      ['sem chaves', 'sem chaves'],
      ['{aberto sem fechar', Z.repeat(18)],
      ['a}b', `a${Z}b`],
      ['{{', `${Z}${Z}`],
      ['x {a}{b} y', `x ${Z.repeat(6)} y`],
      ['', ''],
    ];
    for (const [template, search] of cases) {
      expect(labelSearchText(template), template).toBe(search);
      expect(labelSearchText(template)).toHaveLength(template.length);
    }
    // texto novo dentro do modelo: as chaves viram literais
    expect(escapeTemplateText('a{b}c')).toBe('a{{b}}c');
    expect(escapeTemplateText('{{')).toBe('{{{{');
    expect(escapeTemplateText('sem')).toBe('sem');
    expect(parseTemplate(`x ${escapeTemplateText('{y}')}`)).toEqual([{ text: 'x {y}' }]);
  });

  it('Localizar não acha dentro de {money}; Substituir troca só o literal, escapa chaves no texto novo e o modelo segue válido', () => {
    const doc = withLabel('{{literal}} money {money}');
    // a palavra "money" LITERAL é achada; a expressão {money}, não; o trecho mostra o texto como é
    const hits = searchDoc(doc, 'money', { kinds: ['label'] }).hits;
    expect(hits.map((h) => [h.start, h.end])).toEqual([[12, 17]]);
    expect(hits[0]!.snippet).toBe('{{literal}} money {money}');
    expect(searchDoc(doc, 'literal', { kinds: ['label'] }).total).toBe(1);
    expect(searchDoc(doc, '{', { kinds: ['label'] }).total).toBe(0);
    // trocar "money" por um texto com chaves: só o literal; as chaves novas viram {{ }}
    const store = storeWith(doc);
    expect(store.getState().dispatch(replaceText, { query: 'money', replacement: '{moedas}' })).toBe(true);
    const after = store.getState().doc!;
    expect(labelText(after)).toBe('{{literal}} {{moedas}} {money}');
    expect(parseTemplate(labelText(after)!).map((p) => ('text' in p ? p.text : `<${p.source}>`))).toEqual([
      '{literal} {moedas} ',
      '<money>',
    ]);
    expect(docProblems(after)).toEqual([]);
    // dentro do {{literal}}: o literal troca, as chaves ficam
    expect(store.getState().dispatch(replaceText, { query: 'literal', replacement: 'novo' })).toBe(true);
    expect(labelText(store.getState().doc!)).toBe('{{novo}} {{moedas}} {money}');
    // só a expressão: nada a trocar (a referência à variável não quebra)
    expect(
      storeWith(withLabel('{money} C')).getState().dispatch(replaceText, { query: 'money', replacement: 'x' }),
    ).toBe(false);
    // uma ocorrência só (o índice do Localizar conta só as literais)
    const one = storeWith(withLabel('{money} money e money'));
    expect(
      one.getState().dispatch(replaceText, {
        query: 'money',
        replacement: 'grana',
        only: { slide: 'a.s1', object: 'a.s1/15', occurrence: 1 },
      }),
    ).toBe(true);
    expect(labelText(one.getState().doc!)).toBe('{money} money e grana');
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });
});

describe('Substituir com AUTOAJUSTE (docs/EDITOR.md §7 regras 5/5b): medida da interface no MESMO comando', () => {
  /** "Uma fala." (a.s7/2) em `shape` e "Olá, mundo." (a.s1/11, dentro do grupo girado) em `normal`. */
  const autofitDoc = (): EditorDoc =>
    syntheticWith({
      'a.s7/2': (o) =>
        o.kind === 'shape' && o.text ? ({ ...o, text: { ...o.text, autofit: 'shape' } } as SceneObject) : o,
      'a.s1/11': (o) =>
        o.kind === 'shape' && o.text ? ({ ...o, text: { ...o.text, autofit: 'normal' } } as SceneObject) : o,
    });
  const shapeOf = (d: EditorDoc, slide: string, id: string): ShapeObject =>
    readObject(d, slide, id) as unknown as ShapeObject;

  it('autofitTargets: só os corpos com autoajuste que a troca muda, já com o texto NOVO', () => {
    const doc = autofitDoc();
    const t = autofitTargets(doc, { query: 'fala', replacement: 'fala muito mais longa' });
    expect(t.map((x) => [x.slide, x.object.id, x.body.autofit])).toEqual([['a.s7', 'a.s7/2', 'shape']]);
    expect(textOf(t[0]!.body)).toBe('Uma fala muito mais longa.');
    expect(textOf(t[0]!.object.text!)).toBe('Uma fala.'); // o objeto ainda é o de antes
    // dentro do grupo; os dois modos
    expect(autofitTargets(doc, { query: 'm', replacement: 'mm' }).map((x) => x.object.id)).toEqual([
      'a.s1/11',
      'a.s7/2',
    ]);
    // uma ocorrência só (`only`): o texto novo é o da troca de UMA
    const only = autofitTargets(doc, {
      query: 'a',
      replacement: 'A',
      only: { slide: 'a.s7', object: 'a.s7/2', occurrence: 2 },
    });
    expect(only.map((x) => textOf(x.body))).toEqual(['Uma falA.']);
    // `autofit: 'none'`, nada achado e busca vazia: nada a medir
    expect(autofitTargets(syntheticDoc(), { query: 'fala', replacement: 'y' })).toEqual([]);
    expect(autofitTargets(doc, { query: 'zzz', replacement: 'y' })).toEqual([]);
    expect(autofitTargets(doc, { query: '', replacement: 'y' })).toEqual([]);
  });

  it('fits gravados no MESMO replaceText (altura em `shape`, escala em `normal`); 1 entrada; desfazer volta igual', () => {
    const doc = autofitDoc();
    const store = storeWith(doc);
    const h7 = shapeOf(doc, 'a.s7', 'a.s7/2').h;
    const h1 = shapeOf(doc, 'a.s1', 'a.s1/11').h;
    expect(
      store.getState().dispatch(replaceText, {
        query: 'm',
        replacement: 'mm',
        fits: [
          { slide: 'a.s7', object: 'a.s7/2', h: h7 + 40.5 },
          { slide: 'a.s1', object: 'a.s1/11', fontScale: 0.75, lineSpaceReduction: 0.1, h: 999 },
          { slide: 'a.s9', object: 'a.s9/nada', h: 999 }, // objeto que a troca não muda: ignorado
        ],
      }),
    ).toBe(true);
    expect(store.getState().history.past).toHaveLength(1);
    const after = store.getState().doc!;
    const s7 = shapeOf(after, 'a.s7', 'a.s7/2');
    expect(textOf(s7.text!)).toBe('Umma fala.');
    expect(s7.h).toBe(h7 + 40.5);
    const s1 = shapeOf(after, 'a.s1', 'a.s1/11');
    expect(textOf(s1.text!)).toBe('Olá, mmundo.');
    expect(s1.text).toMatchObject({ fontScale: 0.75, lineSpaceReduction: 0.1 });
    expect(s1.h).toBe(h1); // `normal` não muda a caixa (a altura do ajuste só vale em `shape`)
    expect(docProblems(after)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    store.getState().redo();
    expect(store.getState().doc).toEqual(after);
    // escala 1 / redução 0 saem do JSON; altura não finita é ignorada
    const store2 = storeWith(autofitDoc());
    expect(
      store2.getState().dispatch(replaceText, {
        query: 'm',
        replacement: 'mm',
        fits: [
          { slide: 'a.s7', object: 'a.s7/2', h: Number.NaN },
          { slide: 'a.s1', object: 'a.s1/11', fontScale: 1, lineSpaceReduction: 0 },
        ],
      }),
    ).toBe(true);
    const d2 = store2.getState().doc!;
    expect(shapeOf(d2, 'a.s7', 'a.s7/2').h).toBe(h7);
    expect(shapeOf(d2, 'a.s1', 'a.s1/11').text).not.toHaveProperty('fontScale');
    expect(shapeOf(d2, 'a.s1', 'a.s1/11').text).not.toHaveProperty('lineSpaceReduction');
    expect(docProblems(d2)).toEqual([]);
  });

  it('measureReplaceFits sem layout (Node, sem resolvedor): nada medido — o comando mantém altura/escala gravadas', () => {
    const doc = autofitDoc();
    const store = storeWith(doc);
    const env: EditorEnv = { store, source: null, assets: null };
    const r = measureReplaceFits(env, doc, { query: 'fala', replacement: 'fala longa' });
    expect(r).toMatchObject({ fits: [], measured: 0 });
  });
});

let sub: ReturnType<typeof copySub> | null = null;
afterAll(() => sub?.cleanup());

describe.skipIf(!HAS_SUB)('SUB TESTE() importado (cópia em pasta temporária)', () => {
  it(
    'Localizar: índice frio e quente; "ep2 #705" depois de inserir 3 slides; Substituir em 800 slides = 1 entrada',
    async () => {
      sub = copySub();
      const store = createEditorStore({ newUlid: seqUlid() });
      const r = await openProjectInto(store, folderSource(sub.dir), { focusChapter: 'ep2' });
      expect(r.ok).toBe(true);
      const doc = store.getState().doc!;
      const count = orderedSlideIds(doc.project).length;

      // índice FRIO (1ª busca paga a indexação) e QUENTE. O portão confere o tempo de CPU (o relógio
      // multiplica por até 20× com outros agentes disputando a máquina); o relógio vai para o console.
      const cold = timed(() => searchDoc(doc, 'dinheiro'));
      const warm = ['dinheiro', 'você', 'jogo', 'xyzzy-nada', 'a'].map((q) => timed(() => searchDoc(doc, q)));
      const wallOf = (xs: { wall: number }[]) => xs.map((x) => x.wall).sort((a, b) => a - b);
      const cpuOf = (xs: { cpu: number }[]) => xs.map((x) => x.cpu).sort((a, b) => a - b);
      console.log(
        `[E04] SUB (${count} slides): busca com índice frio ${cold.wall.toFixed(1)} ms relógio / ${cold.cpu.toFixed(1)} ms CPU (${cold.value.total} ocorrências); quente mediana ${wallOf(warm)[2]!.toFixed(1)} / ${cpuOf(warm)[2]!.toFixed(1)} ms, pior ${wallOf(warm)[4]!.toFixed(1)} / ${cpuOf(warm)[4]!.toFixed(1)} ms`,
      );
      expect(cold.value.total).toBeGreaterThan(0);
      // metas (máquina ociosa, Edge): < 200 ms frio, < 100 ms quente — no portão, folga para a carga
      expect(cold.cpu).toBeLessThan(800);
      expect(cpuOf(warm)[2]!).toBeLessThan(300);

      // aquecimento em fatias cobre o resto (2ª abertura: tudo já memoizado)
      const warmRun = await warmTextIndex(doc, { schedule: (fn) => fn() });
      expect(warmRun.indexed).toBe(0);

      // SlidePicker (mesmo índice): busca por texto e por número, índice quente
      const picker = ['dinheiro', 'você', 'ep2 #705', 'jogo', 'a'].map((q) => {
        const r = timed(() => pickerRows(doc, q, { current: null }));
        expect(r.value.found).toBeGreaterThan(0);
        return r;
      });
      console.log(
        `[E04] SUB: SlidePicker (índice quente) mediana ${wallOf(picker)[2]!.toFixed(1)} ms relógio / ${cpuOf(picker)[2]!.toFixed(1)} ms CPU, pior ${wallOf(picker)[4]!.toFixed(1)} / ${cpuOf(picker)[4]!.toFixed(1)} ms`,
      );
      expect(cpuOf(picker)[2]!).toBeLessThan(300);

      // "ep2 #705" = posição no .pptm, mesmo depois de inserir 3 slides antes dele
      const q = parseNumberQuery(doc.project, 'ep2 #705')!;
      const before = numberHits(doc, q);
      expect(before).toHaveLength(1);
      const target = before[0]!.slide;
      const placeBefore = placeOf(doc.project, target)!;
      const ids = orderedSlideIds(doc.project).filter((id) => placeOf(doc.project, id)?.chapter === 'ep2');
      const anchor = ids[ids.indexOf(target) - 5]!;
      for (let i = 0; i < 3; i++) expect(store.getState().dispatch(newSlide, { after: anchor })).toBe(true);
      const d2 = store.getState().doc!;
      const after = numberHits(d2, q);
      expect(after.map((h) => h.slide)).toEqual([target]);
      expect(after[0]!.number).toBe(placeBefore.number + 3);
      // e o "ep2 705" (número ATUAL) já é outro slide
      expect(numberHits(d2, parseNumberQuery(d2.project, 'ep2 705')!)[0]!.slide).not.toBe(target);
      for (let i = 0; i < 3; i++) store.getState().undo();

      // Substituir em 800 slides = UMA entrada na história
      const base = store.getState().doc!;
      const slides = orderedSlideIds(base.project)
        .filter((id) => hitsInSlide(base, id, 'a', { matchCase: true, kinds: ['text', 'label'] }).length)
        .slice(0, 800);
      expect(slides).toHaveLength(800);
      const pastBefore = store.getState().history.past.length;
      const report = { replaced: 0, slides: 0 };
      const replaced = timed(() =>
        store.getState().dispatch(replaceText, { query: 'a', replacement: 'A', matchCase: true, slides, report }),
      );
      expect(replaced.value).toBe(true);
      expect(store.getState().history.past.length).toBe(pastBefore + 1);
      console.log(
        `[E04] SUB: Substituir em ${report.slides} slides (${report.replaced} ocorrências) = ${replaced.wall.toFixed(0)} ms relógio / ${replaced.cpu.toFixed(0)} ms CPU, 1 entrada na história`,
      );
      expect(report.slides).toBeGreaterThanOrEqual(790); // alguns objetos com animação por caractere ficam de fora
      expect(docProblems(store.getState().doc!)).toEqual([]);
      store.getState().undo();
      expect(store.getState().doc!.project).toEqual(base.project);
      expect(
        Object.keys(store.getState().doc!.slides).every(
          (id) =>
            store.getState().doc!.slides[id] === base.slides[id] ||
            JSON.stringify(store.getState().doc!.slides[id]) === JSON.stringify(base.slides[id]),
        ),
      ).toBe(true);
    },
    SUB_TEST_TIMEOUT_MS,
  );
});
