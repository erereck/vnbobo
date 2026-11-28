// @vitest-environment node
/**
 * Prévia F5 e "Jogar no Celular" (E12) — a parte PURA: como começar (F5 = capítulo, Shift+F5 = slide,
 * Do Começo do Jogo = título), abrir/fechar pelo store (Esc volta ao slide onde o jogo parou), a fonte
 * de slides sobre o documento EM MEMÓRIA (seção não carregada vem da fonte, uma leitura por arquivo),
 * o aviso de texto < 12 px na moldura de celular, o que vai para o celular (só o que difere do
 * gravado) e as contas dos pedaços publicados. Fixture sintética (CLAUDE.md #3).
 */
import {
  emptyProject,
  emptySlide,
  SECTION_CHUNK_SLIDES,
  validateSectionFile,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { newSlide, setSlideNotes } from '../src/doc/commands/slides.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { createDoc } from '../src/doc/model.ts';
import { createDocSlideSource } from '../src/preview/doc-source.ts';
import { MIN_PHONE_TEXT_PX, phoneScale, smallTextMessage, smallTextOn } from '../src/preview/legibility.ts';
import { phonePayload, phonePush, samePayload } from '../src/preview/phone.ts';
import {
  chunkFile,
  chunkName,
  chunksOf,
  liveReloadScript,
  phoneJsonReplacer,
  phoneUrl,
  PHONE_PLAYER_PARAMS,
} from '../src/preview/phone-protocol.ts';
import { previewBindings, previewMessageText } from '../src/preview/session.ts';
import {
  closePreview,
  NO_PREVIEW,
  openPreview,
  patchPreviewExt,
  previewExt,
  previewStartFor,
} from '../src/preview/view.ts';
import { fixtureDoc, fixtureProject, fixtureStore } from './support.ts';

describe('prévia — como começar', () => {
  const { project } = fixtureProject();

  it('F5 = início do CAPÍTULO do slide selecionado; Shift+F5 = o slide; Do Começo do Jogo = título', () => {
    expect(previewStartFor(project, 'chapter', 'demo.s257')).toEqual({ kind: 'chapter', chapter: 'demo' });
    expect(previewStartFor(project, 'current', 'demo.s257')).toEqual({ kind: 'slide', slide: 'demo.s257' });
    expect(previewStartFor(project, 'game', 'demo.s257')).toEqual({ kind: 'title' });
  });

  it('sem seleção (ou slide fora do projeto): o capítulo do início do jogo', () => {
    expect(previewStartFor(project, 'current', null)).toEqual({ kind: 'chapter', chapter: 'demo' });
    expect(previewStartFor(project, 'chapter', 'nada.s1' as SlideId)).toEqual({ kind: 'chapter', chapter: 'demo' });
  });

  it('com dois capítulos, F5 começa no capítulo do slide (não no do início do jogo)', () => {
    const p: Project = {
      ...project,
      chapters: [
        ...project.chapters,
        {
          id: 'ep2',
          title: 'Episódio 2',
          start: 'ep2.s1' as SlideId,
          sections: [{ id: 'a', title: 'A', file: 'chapters/ep2/a.json', slides: ['ep2.s1', 'ep2.s2'] as SlideId[] }],
          onEnd: 'endShow',
        },
      ],
    } as Project;
    expect(previewStartFor(p, 'chapter', 'ep2.s2' as SlideId)).toEqual({ kind: 'chapter', chapter: 'ep2' });
    expect(previewStartFor(p, 'current', 'ep2.s2' as SlideId)).toEqual({ kind: 'slide', slide: 'ep2.s2' });
  });
});

describe('prévia — abrir e fechar pelo store', () => {
  it('abre com o modo e o começo; fecha voltando ao slide em que o jogo parou', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] });
    let flushed = 0;
    store.getState().registerFlush(() => void flushed++);
    expect(openPreview(store, 'chapter')).toBe(true);
    expect(flushed).toBe(1); // o texto digitado entra no documento antes de jogar
    const v = store.getState().view;
    expect(v.preview).toBe('chapter');
    expect(previewExt(v)).toMatchObject({
      start: { kind: 'chapter', chapter: 'demo' },
      from: 'demo.s257',
      at: null,
      run: 1,
    });
    patchPreviewExt(store, { at: 'demo.s259' });
    closePreview(store);
    expect(store.getState().view.preview).toBeNull();
    expect(store.getState().selection.slide).toBe('demo.s259');
    expect(store.getState().selection.slides).toEqual(['demo.s259']);
  });

  it('sem slide alcançado (título), o editor fica onde estava; cada abertura é um jogo novo', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] });
    openPreview(store, 'game');
    expect(previewExt(store.getState().view).start).toEqual({ kind: 'title' });
    closePreview(store);
    expect(store.getState().selection.slide).toBe('demo.s257');
    openPreview(store, 'current', { phoneFrame: true });
    expect(previewExt(store.getState().view)).toMatchObject({ run: 2, phoneFrame: true, at: null });
    closePreview(store);
    openPreview(store, 'current');
    expect(previewExt(store.getState().view).phoneFrame).toBe(false); // F5/Shift+F5 = tela cheia
  });

  it('sem projeto não abre; slide `at` que não existe mais não muda a seleção', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: [] });
    openPreview(store, 'chapter');
    patchPreviewExt(store, { at: 'demo.s999' as SlideId });
    closePreview(store);
    expect(store.getState().selection.slide).toBe('demo.s256');
    store.getState().close();
    expect(openPreview(store, 'chapter')).toBe(false);
    expect(previewExt({ ext: {} })).toBe(NO_PREVIEW);
  });

  it('as teclas do jogo na prévia não têm o Esc (é do editor); a pausa fica no P', () => {
    const b = previewBindings({});
    expect(b['pause']?.keys).toEqual(['KeyP']);
    expect(Object.values(b).some((x) => x.keys.includes('Escape'))).toBe(false);
    const custom = previewBindings({
      input: { bindings: { menu: { keys: ['Escape', 'KeyM'] } } },
    } as unknown as Project);
    expect(custom['menu']?.keys).toEqual(['KeyM']);
  });

  it('aviso do jogo que manda apertar Esc para pausar vira a tecla de pausa da prévia (o Esc fecha a prévia)', () => {
    // o do submarino (`modules/src/bird/config.ts` mouseHint), com as teclas padrão
    expect(previewMessageText('Esc pausa sem mexer o submarino', {})).toBe('P pausa sem mexer o submarino');
    // "Escolha" não é a tecla; sem "Esc", o texto fica igual
    expect(previewMessageText('Escolha uma opção', {})).toBe('Escolha uma opção');
    const only = { input: { bindings: { pause: { keys: ['Escape'] } } } } as unknown as Project;
    expect(previewMessageText('Esc pausa', only)).toBe('❚❚ pausa');
    // projeto sem o Esc na pausa: o Esc do texto não é a pausa — fica
    const noEsc = { input: { bindings: { pause: { keys: ['KeyQ'] } } } } as unknown as Project;
    expect(previewMessageText('Esc pausa', noEsc)).toBe('Esc pausa');
  });
});

describe('prévia — slides do documento em memória', () => {
  it('slide carregado = o do documento (mesma referência, com as edições não gravadas)', async () => {
    const doc = fixtureDoc();
    const src = createDocSlideSource(doc, () => Promise.reject(new Error('não devia ler')));
    expect(await src.get('demo.s257')).toBe(doc.slides['demo.s257']);
    await src.prefetch(['demo.s256', 'demo.s259']);
    expect(src.reads).toEqual([]);
  });

  it('seção ainda não carregada: lida da fonte UMA vez (validada) e o resto vem dela', async () => {
    const { project, sections } = fixtureProject();
    const doc = createDoc(project, []);
    const reads: string[] = [];
    const src = createDocSlideSource(doc, async (path) => {
      reads.push(path);
      return JSON.parse(JSON.stringify(sections[0]));
    });
    const [a, b] = await Promise.all([src.get('demo.s256'), src.get('demo.s259')]);
    expect(a.id).toBe('demo.s256');
    expect(b.id).toBe('demo.s259');
    await src.prefetch(['demo.s257']);
    expect(reads).toEqual(['chapters/demo/main.json']);
    await expect(src.get('nada.s1' as SlideId)).rejects.toThrow(/fora do projeto/);
  });

  it('arquivo de seção estragado = erro claro e nova tentativa na próxima vez', async () => {
    const { project, sections } = fixtureProject();
    let n = 0;
    const src = createDocSlideSource(createDoc(project, []), async () => (++n === 1 ? { lixo: true } : sections[0]));
    await expect(src.get('demo.s256')).rejects.toThrow();
    expect((await src.get('demo.s256')).id).toBe('demo.s256');
  });

  it('tabelas vêm da fonte; sem fonte ou inexistente = rejeição', async () => {
    const { project, sections } = fixtureProject();
    const p = { ...project, tables: [{ id: 'cartas', file: 'data/cartas.json' }] } as Project;
    const src = createDocSlideSource(createDoc(p, sections), async (path) => ({ path }));
    expect(await src.table('cartas')).toEqual({ path: 'data/cartas.json' });
    await expect(src.table('outra')).rejects.toThrow(/inexistente/);
    await expect(createDocSlideSource(createDoc(p, sections), null).table('cartas')).rejects.toThrow();
  });
});

function textShape(id: string, size: number, extra: Partial<TextBody> = {}, raster = false): ShapeObject {
  return {
    id,
    name: `Texto ${size}`,
    kind: 'shape',
    x: 0,
    y: 0,
    w: 200,
    h: 50,
    geometry: { type: 'preset', preset: 'rect' },
    fill: { type: 'none' },
    text: {
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ runs: [{ text: 'Olá', size, font: 'Arial', color: '#000000' }] }],
      ...extra,
    },
    ...(raster ? { raster: { asset: '0123456789abcdef' } } : {}),
  } as unknown as ShapeObject;
}

describe('"Ver como celular" — texto < 12 px', () => {
  const stage = { stage: { w: 960, h: 540 } };

  it('a escala de um Android em paisagem (800 × 360) num palco 16:9 é 2/3', () => {
    expect(phoneScale(stage)).toBeCloseTo(2 / 3, 6);
  });

  it('acha os textos pequenos (com "Reduzir o texto"), ignora dado, imagem pronta e espaço', () => {
    const slide: Slide = {
      ...emptySlide('demo.s1' as SlideId),
      objects: [
        textShape('a', 20), // 13,3 px: ok
        textShape('b', 14), // 9,3 px
        textShape('c', 24, { autofit: 'normal', fontScale: 0.5 }), // 8 px
        textShape('d', 8, { role: 'data' }),
        textShape('e', 8, {}, true),
        {
          ...textShape('f', 6),
          text: {
            ...textShape('f', 6).text!,
            paragraphs: [{ runs: [{ text: '   ', size: 6, font: 'Arial', color: '#000000' }] }],
          },
        },
      ],
    };
    const r = smallTextOn(slide, stage);
    expect(r?.objects.map((o) => o.id)).toEqual(['b', 'c']);
    expect(r?.minPx).toBe(8);
    expect(smallTextMessage(r!)).toBe('2 textos ficam com menos de 12 px no celular (menor: 8 px — Texto 24).');
    expect(MIN_PHONE_TEXT_PX).toBe(12);
  });

  it('a fixture (20 pt e 28 pt) passa; numa tela maior o mesmo texto passa', () => {
    const doc = fixtureDoc();
    for (const id of Object.keys(doc.slides)) expect(smallTextOn(doc.slides[id]!, doc.project)).toBeNull();
    const slide = { ...emptySlide('demo.s1' as SlideId), objects: [textShape('b', 14)] };
    expect(smallTextOn(slide, stage, { w: 1280, h: 720 })).toBeNull();
  });
});

describe('Jogar no Celular — o que vai para o celular', () => {
  it('nada mudou = nada a enviar; editar um texto = só a seção dele, sem o project.json', () => {
    const { store } = fixtureStore();
    const s0 = store.getState();
    expect(phonePayload(s0.doc!, s0.savedDoc)).toEqual({ project: null, sections: [] });
    const o = s0.doc!.slides['demo.s257']!.objects.find((x) => x.id === 'demo.s257/5') as ShapeObject;
    const text: TextBody = {
      ...o.text!,
      paragraphs: [{ ...o.text!.paragraphs[0]!, runs: [{ ...o.text!.paragraphs[0]!.runs[0]!, text: 'Fala nova' }] }],
    };
    expect(store.getState().dispatch(setTextBody, { slide: 'demo.s257', id: o.id, text })).toBe(true);
    const s1 = store.getState();
    const p1 = phonePayload(s1.doc!, s1.savedDoc);
    expect(p1.project).toBeNull();
    expect(p1.sections.map((s) => `${s.chapter}/${s.section}`)).toEqual(['demo/main']);
    expect(validateSectionFile(JSON.parse(JSON.stringify(p1.sections[0]))).ok).toBe(true);
    const fala = p1.sections[0]!.slides.find((s) => s.id === 'demo.s257')!.objects.find(
      (x) => x.id === o.id,
    ) as ShapeObject;
    expect(fala.text?.paragraphs[0]?.runs[0]?.text).toBe('Fala nova');
    const push = phonePush('a'.repeat(32), s1.doc!, s1.savedDoc, 'demo.s257');
    expect(push).toMatchObject({ session: 'a'.repeat(32), slide: 'demo.s257', project: null });
  });

  it('slide novo muda o project.json; gravar (markSaved) volta a não ter nada', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] });
    store.getState().dispatch(newSlide, {});
    const s = store.getState();
    const p = phonePayload(s.doc!, s.savedDoc);
    expect(p.project).toBe(s.doc!.project);
    expect(p.sections).toHaveLength(1);
    store.getState().markSaved();
    const after = store.getState();
    expect(phonePayload(after.doc!, after.savedDoc)).toEqual({ project: null, sections: [] });
  });

  it('mesma diferença por referência = não recarrega o celular; mudança de verdade = recarrega', () => {
    const { store } = fixtureStore();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'nota' });
    const s = store.getState();
    const a = phonePayload(s.doc!, s.savedDoc);
    const b = phonePayload(s.doc!, s.savedDoc);
    expect(a.sections[0]).not.toBe(b.sections[0]); // `sectionFileOf` monta um objeto novo…
    expect(samePayload(a, b)).toBe(true); // …mas os slides são os mesmos
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'nota 2' });
    const s2 = store.getState();
    expect(samePayload(a, phonePayload(s2.doc!, s2.savedDoc))).toBe(false);
    expect(samePayload(null, a)).toBe(false);
    expect(samePayload({ project: null, sections: [] }, { project: null, sections: [] })).toBe(true);
  });

  it('pedaços: os nomes e as faixas do build; a ordem é a de Section.slides', () => {
    const ids = Array.from({ length: 120 }, (_, i) => `c.s${i + 1}` as SlideId);
    const project = {
      chapters: [{ id: 'c', sections: [{ id: 'sec', file: 'chapters/c/sec.json', slides: ids }] }],
    } as unknown as Project;
    const { chunks, sections } = chunksOf(project);
    expect(SECTION_CHUNK_SLIDES).toBe(50);
    expect(sections['c/sec']).toEqual([0, 1, 2].map((k) => chunkName('c', 'sec', k)));
    expect(sections['c/sec']?.[0]).toBe('chapters/c/sec.0.json');
    const file: SectionFile = {
      format: 'novelo/1',
      chapter: 'c',
      section: 'sec',
      slides: [...ids].reverse().map((id) => emptySlide(id)),
    };
    const last = chunkFile(chunks.get('chapters/c/sec.2.json')!, file);
    expect(last.slides.map((s) => s.id)).toEqual(ids.slice(100));
    const first = chunkFile(chunks.get('chapters/c/sec.0.json')!, file);
    expect(first.slides).toHaveLength(50);
    expect(first.slides[0]?.id).toBe('c.s1');
    expect(() =>
      chunkFile(chunks.get('chapters/c/sec.0.json')!, { ...file, slides: file.slides.slice(0, -1) }),
    ).toThrow(/ausente/);
    // seção vazia ainda tem um pedaço (o build também publica)
    const empty = chunksOf({
      chapters: [{ id: 'c', sections: [{ id: 'v', file: 'x.json', slides: [] }] }],
    } as unknown as Project);
    expect(empty.sections['c/v']).toEqual(['chapters/c/v.0.json']);
  });

  it('URL do QR (IPv4/IPv6), parâmetros da prévia, script de recarga e JSON sem a origem dos objetos', () => {
    const t = '0123456789abcdef0123456789abcdef';
    expect(phoneUrl('192.168.0.10', 5000, t, 'ep3.s2680')).toBe(
      `http://192.168.0.10:5000/${t}/?${PHONE_PLAYER_PARAMS}&slide=ep3.s2680`,
    );
    expect(phoneUrl('fe80::1', 80, t)).toBe(`http://[fe80::1]:80/${t}/?dev=1&modules=beta`);
    const js = liveReloadScript(7);
    expect(js).toContain('var v=7;');
    expect(js).toContain("new EventSource('./__live')");
    const slide = {
      id: 'x',
      origin: { index: 3 },
      objects: [{ id: 'x/1', kind: 'shape', x: 0, w: 1, origin: { raw: {} }, name: 'a' }],
    };
    const out = JSON.parse(JSON.stringify(slide, phoneJsonReplacer)) as typeof slide;
    expect(out.origin).toEqual({ index: 3 });
    expect(out.objects[0]).not.toHaveProperty('origin');
  });

  it('W18 fechamento (pedido 5 do pipeline): as Anotações do slide não vão para o celular; o resto fica', () => {
    const slide = {
      id: 'cap1.s1',
      notes: 'lembrete secreto do autor',
      objects: [{ id: 'cap1.s1/1', kind: 'shape', x: 0, w: 1, name: 'a' }],
      module: { module: 'tiro', params: { notes: 'parâmetro do módulo' } },
    };
    const text = JSON.stringify({ format: 'novelo/1', slides: [slide] }, phoneJsonReplacer);
    expect(text).not.toContain('lembrete secreto');
    const out = JSON.parse(text) as { slides: (typeof slide)[] };
    expect(out.slides[0]).not.toHaveProperty('notes');
    // um `notes` fora de um slide (o `params` livre de um módulo) e o resto do slide ficam
    expect(out.slides[0]?.module.params.notes).toBe('parâmetro do módulo');
    expect(out.slides[0]?.objects[0]?.name).toBe('a');
    // o pedaço que o celular recebe (o mesmo caminho do `preview-route`: `chunkFile` + o replacer), com a anotação
    // escrita na aba Anotações
    const { store } = fixtureStore();
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'outro lembrete do autor' });
    const s = store.getState();
    const section = phonePayload(s.doc!, s.savedDoc).sections[0];
    expect(section?.slides.some((x) => x.notes === 'outro lembrete do autor')).toBe(true);
    const { chunks } = chunksOf(s.doc!.project);
    const sent = [...chunks.values()]
      .filter((ref) => ref.slides.includes('demo.s256' as SlideId))
      .map((ref) => JSON.stringify(chunkFile(ref, section!), phoneJsonReplacer));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('demo.s256');
    expect(sent[0]).not.toContain('outro lembrete do autor');
  });

  it('projeto vazio do formato também vira pedaços', () => {
    const p = emptyProject('novo', 'Novo', 'cap1', 'cap1.s1' as SlideId);
    expect(Object.keys(chunksOf(p).sections).length).toBe(p.chapters.reduce((n, c) => n + c.sections.length, 0));
  });
});
