// @vitest-environment node
/**
 * E06 — área de transferência (`src/clipboard/**` + `clipboard.pasteObjects/pasteSlides`): pacote
 * (objetos no referencial do slide, slides inteiros, assets/variáveis/faixas/fontes), colar no mesmo
 * slide (desloca), em outro slide (mesmo lugar no MUNDO), em OUTRO projeto (assets + bytes pelo
 * `PendingAssets`, variáveis/faixas acrescentadas, capítulos de fora desligados com aviso, links entre
 * os colados seguindo as cópias) — o projeto de destino passa na integridade; recortar+colar = mover
 * (identidade/ID mantidos); texto e imagem de fora; o evento NATIVO `paste`; Pincel e semelhantes pela
 * interface. Critério do E06 no SUB real (cópia, `skipIf`): colar slides do ep1 num projeto novo.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  collectAssetIds,
  forEachReference,
  objectMatrix,
  type Matrix2D,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import {
  copySelection,
  cutSelection,
  pasteFromData,
  pasteImage,
  pastePackage,
  pasteText,
  selectSimilar,
  copyFormat,
  pasteFormat,
  textBoxFor,
  toggleFormatPainter,
} from '../src/clipboard/actions.ts';
import { watchPainterAndSimilar } from '../src/clipboard/clipboard.overlay.tsx';
import {
  objectsPackage,
  packagePlainText,
  packageText,
  parsePackage,
  slidesPackage,
  CLIP_MIME,
} from '../src/clipboard/package.ts';
import { clipboardExt, clipOf, similarSet, similarTargets } from '../src/clipboard/state.ts';
import { worldMatrixOf } from '../src/doc/commands/objects.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { childrenOf, readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import type { ProjectSource } from '../src/io/source.ts';
import { applyLine } from '../src/panes/format/apply.ts';
import { AUDIO, docProblems, IMG, syntheticDoc } from './doc-fixture.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const TEMPLATE = join(import.meta.dirname, '..', 'templates', 'em-branco');

/** Projeto NOVO "Em branco" (o modelo do E02) como documento. */
function blankDoc(id = 'novo'): EditorDoc {
  const project = JSON.parse(readFileSync(join(TEMPLATE, 'project.json'), 'utf8')) as Project;
  project.id = id;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(TEMPLATE, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

/** Fonte falsa: os bytes de cada asset são o próprio ID (para conferir que chegaram). */
function fakeSource(key: string, bytes?: (file: string) => Uint8Array | null): ProjectSource {
  return {
    kind: 'memory',
    label: key,
    key,
    readJson: async () => ({}),
    imageUrl: () => '',
    mediaUrl: (a) => `http://localhost/${key}/media/${a}`,
    fontCssUrl: () => null,
    fs: {
      read: async (file: string) => (bytes ? bytes(file) : new TextEncoder().encode(file)),
    } as unknown as ProjectSource['fs'],
    writer: null,
  };
}

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'teste');
  return store;
}

const envOf = (store: EditorStore, source: ProjectSource | null = null): EditorEnv => ({ store, source, assets: null });

/** Troca o projeto aberto na MESMA janela (o pacote em memória continua — como no PowerPoint). */
function reopen(store: EditorStore, doc: EditorDoc): void {
  store.getState().open(doc, 'outro');
}

const near = (a: Matrix2D, b: Matrix2D): boolean => a.every((v, i) => Math.abs(v - (b[i] as number)) < 1e-6);

describe('pacote', () => {
  it('objeto de dentro de grupo girado/espelhado vai no referencial do SLIDE; o grupo leva o filho', () => {
    const doc = syntheticDoc();
    const pkg = objectsPackage(doc, 'a.s1', ['a.s1/21', 'a.s1/30'], { clipId: 'c1' })!;
    expect(pkg.objects!.map((o) => o.id)).toEqual(['a.s1/21', 'a.s1/30']);
    const w0 = worldMatrixOf(doc, 'a.s1', 'a.s1/21')!;
    const copy = pkg.objects![0]!;
    // a colocação no slide reproduz a matriz de mundo
    expect(near(objectMatrix(copy), w0)).toBe(true);
    // grupo + filho dele = só o grupo
    expect(objectsPackage(doc, 'a.s1', ['a.s1/10', 'a.s1/11'], { clipId: 'c2' })!.objects!.map((o) => o.id)).toEqual([
      'a.s1/10',
    ]);
    // o que eles usam vai junto
    const g = objectsPackage(doc, 'a.s1', ['a.s1/10'], { clipId: 'c3', urlOf: (a) => `http://x/${a}` })!;
    expect(Object.keys(g.assets).sort()).toEqual([IMG, AUDIO].sort());
    expect(g.assetUrls![IMG]).toBe(`http://x/${IMG}`);
    expect(g.fonts).toEqual({ 'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true } });
    expect(packagePlainText(g)).toBe('Olá, mundo.');
  });

  it('slides inteiros + variáveis e faixas citadas; texto do sistema ida e volta; lixo não é pacote', () => {
    const doc = syntheticDoc();
    const pkg = slidesPackage(doc, ['a.s7', 'a.s1'], { clipId: 'c4' })!;
    expect(pkg.slides!.map((s) => s.id)).toEqual(['a.s1', 'a.s7']); // ordem do projeto
    expect(pkg.variables!.map((v) => v.name)).toEqual(['money']);
    expect(pkg.tracks!.map((t) => t.id)).toEqual(['tema']);
    expect(Object.keys(pkg.assets)).toContain(AUDIO);
    expect(parsePackage(packageText(pkg))).toEqual(pkg);
    for (const junk of [
      '',
      'texto qualquer',
      '{"a":1}',
      '{"format":"novelo-clipboard/1"',
      '{"format":"outro","clipId":"x"}',
    ])
      expect(parsePackage(junk)).toBeNull();
    expect(objectsPackage(doc, 'a.s1', [], { clipId: 'x' })).toBeNull();
  });
});

describe('colar (pela interface, com o store)', () => {
  it('Ctrl+C/Ctrl+V no mesmo slide desloca a cada colagem; em outro slide fica no mesmo lugar do MUNDO', async () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/21'] });
    store.getState().setView({ focus: 'canvas' });
    const pkg = copySelection(env)!;
    expect(pkg.kind).toBe('objects');
    const w0 = worldMatrixOf(store.getState().doc!, 'a.s1', 'a.s1/21')!;
    expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
    const first = store.getState().selection.objects[0]!;
    expect(first).not.toBe('a.s1/21');
    const m1 = worldMatrixOf(store.getState().doc!, 'a.s1', first)!;
    expect(m1[4] - w0[4]).toBeCloseTo(12, 2); // deslocado 12 pt (como o Ctrl+D; gravado a 0,001 pt)
    await pastePackage(env, pkg, clipOf(store));
    const second = store.getState().selection.objects[0]!;
    expect(worldMatrixOf(store.getState().doc!, 'a.s1', second)![4] - w0[4]).toBeCloseTo(24, 2);
    // em outro slide: o mesmo lugar (sem deslocar), por cima de tudo, sem identidade
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    await pastePackage(env, pkg, clipOf(store));
    const other = store.getState().selection.objects[0]!;
    expect(other.startsWith('a.s2/')).toBe(true);
    expect(near(worldMatrixOf(store.getState().doc!, 'a.s2', other)!, w0)).toBe(true);
    expect(childrenOf(store.getState().doc!, 'a.s2', null).at(-1)!.id).toBe(other);
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('recortar + colar = mover: um desfazer "Recortar"; identidade fica na 1ª colagem, sai na 2ª', async () => {
    const doc = syntheticDoc();
    const withIdentity = createDoc(
      { ...doc.project },
      sectionFiles(doc).map((f) => ({
        ...f,
        slides: f.slides.map((s) =>
          s.id === 'a.s5'
            ? { ...s, objects: s.objects.map((o, i) => (i === 0 ? { ...o, identity: 'a:botao' } : o)) }
            : s,
        ),
      })),
    );
    const store = storeWith(withIdentity);
    const env = envOf(store);
    store.getState().select({ slide: 'a.s5', slides: ['a.s5'], objects: ['a.s5/2'] });
    store.getState().setView({ focus: 'canvas' });
    const pkg = cutSelection(env)!;
    expect(readObject(store.getState().doc!, 'a.s5', 'a.s5/2')).toBeNull();
    expect(store.getState().undoLabel()).toBe('Recortar');
    store.getState().select({ slide: 'a.s6', slides: ['a.s6'], objects: [] });
    await pastePackage(env, pkg, clipOf(store));
    const moved = store.getState().selection.objects[0]!;
    expect(readObject(store.getState().doc!, 'a.s6', moved)!.identity).toBe('a:botao');
    await pastePackage(env, pkg, clipOf(store));
    const again = store.getState().selection.objects[0]!;
    expect(readObject(store.getState().doc!, 'a.s6', again)!.identity).toBeUndefined();
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('recortar + colar SLIDES no mesmo projeto = MOVER: o MESMO ID, e os links que o recorte levou ao vizinho VOLTAM (só esses)', async () => {
    // a.s5/2 (hub) → a.s6; a.s8 entra com "ir para a.s6" (citação do SLIDE); a.s2/2 → a.s7, que é o
    // vizinho que fica no lugar do a.s6 — esse link já era do a.s7 e não pode mudar
    const base = syntheticDoc();
    const store = storeWith(
      createDoc(
        base.project,
        sectionFiles(base).map((f) => ({
          ...f,
          slides: f.slides.map((s): Slide => {
            if (s.id === 'a.s8') return { ...s, onEnter: [{ do: 'goto', slide: 'a.s6' }] };
            if (s.id !== 'a.s2') return s;
            return { ...s, objects: s.objects.map((o) => ({ ...o, on: { click: [{ do: 'goto', slide: 'a.s7' }] } })) };
          }),
        })),
      ),
    );
    const env = envOf(store);
    const linkOf = (slide: string, id: string): unknown =>
      (readObject(store.getState().doc!, slide, id)!.on!.click![0] as { slide?: string }).slide;
    const enterOf = (slide: string): unknown =>
      (store.getState().doc!.slides[slide]!.onEnter![0] as { slide?: string }).slide;
    store.getState().select({ slide: 'a.s6', slides: ['a.s6'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pkg = cutSelection(env)!;
    expect(pkg.kind).toBe('slides');
    expect(store.getState().doc!.slides['a.s6']).toBeUndefined();
    // o Excluir do recorte levou os 2 links ao vizinho (a.s7) e a barra diz que o colar devolve
    expect([linkOf('a.s5', 'a.s5/2'), enterOf('a.s8'), linkOf('a.s2', 'a.s2/2')]).toEqual(['a.s7', 'a.s7', 'a.s7']);
    expect(clipOf(store)!.relinks!.filter((r) => r.slide !== null)).toHaveLength(2);
    expect(store.getState().messages.at(-1)!.text).toMatch(/Colar \(Ctrl\+V\) devolve o slide recortado e os 2 links/);
    // uma mudança no hub DEPOIS do recorte (outro objeto) não atrapalha a volta do link
    store
      .getState()
      .dispatch(
        { id: 't', label: 't', apply: (d) => void Object.assign(d.slides['a.s5']!.objects[1]!, { x: 333 }) },
        undefined,
      );
    store.getState().select({ slide: 'a.s9', slides: ['a.s9'], objects: [] });
    await pastePackage(env, pkg, clipOf(store));
    const doc = store.getState().doc!;
    expect(store.getState().selection.slide).toBe('a.s6');
    const order = orderedSlideIds(doc.project);
    expect(order.indexOf('a.s6')).toBe(order.indexOf('a.s9') + 1);
    expect(doc.project.redirects?.slides?.['a.s6']).toBeUndefined();
    // os links de ENTRADA voltaram ao a.s6; o que já era do a.s7 ficou; a mudança no hub ficou
    expect([linkOf('a.s5', 'a.s5/2'), enterOf('a.s8'), linkOf('a.s2', 'a.s2/2')]).toEqual(['a.s6', 'a.s6', 'a.s7']);
    expect(readObject(doc, 'a.s5', 'a.s5/3')!.x).toBe(333);
    expect(store.getState().messages.at(-1)!.text).toMatch(/2 links voltaram a levar ao slide colado/);
    expect(store.getState().undoLabel()).toBe('Colar slide');
    expect(docProblems(doc)).toEqual([]);
    // desfazer a colagem e colar de novo: o ID está livre outra vez = move de novo, links juntos
    store.getState().undo();
    expect(linkOf('a.s5', 'a.s5/2')).toBe('a.s7');
    store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: [] });
    await pastePackage(env, pkg, clipOf(store));
    expect(store.getState().selection.slide).toBe('a.s6');
    expect([linkOf('a.s5', 'a.s5/2'), enterOf('a.s8')]).toEqual(['a.s6', 'a.s6']);
    // colar outra vez (o slide já está aqui): cópia com ID novo, os links não mexem
    await pastePackage(env, pkg, clipOf(store));
    expect(store.getState().selection.slide).not.toBe('a.s6');
    expect(linkOf('a.s5', 'a.s5/2')).toBe('a.s6');
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('recortar + colar: link mudado DEPOIS do recorte fica (aviso); início e Pausa voltam só no MESMO capítulo; capa volta', async () => {
    const base = syntheticDoc();
    const store = storeWith(createDoc({ ...base.project, cover: { slide: 'a.s9' } }, sectionFiles(base)));
    const env = envOf(store);
    const chapterA = (): { start: string; pauseSlide?: string } => store.getState().doc!.project.chapters[0]!;
    // a Pausa (a.s9), que também é a capa: colada no MESMO capítulo volta a ser a Pausa e a capa
    store.getState().select({ slide: 'a.s9', slides: ['a.s9'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pause = cutSelection(env)!;
    expect(chapterA().pauseSlide).toBeUndefined();
    expect(store.getState().doc!.project.cover).toBeUndefined();
    store.getState().select({ slide: 'a.s10', slides: ['a.s10'], objects: [] });
    await pastePackage(env, pause, clipOf(store));
    expect(chapterA().pauseSlide).toBe('a.s9');
    expect(store.getState().doc!.project.cover).toEqual({ slide: 'a.s9' });
    expect(docProblems(store.getState().doc!)).toEqual([]);
    // o slide INICIAL colado em OUTRO capítulo: o início fica no vizinho (como o Excluir deixou)
    store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const start = cutSelection(env)!;
    expect([store.getState().doc!.project.start, chapterA().start]).toEqual(['a.s2', 'a.s2']);
    store.getState().select({ slide: 'b.s3', slides: ['b.s3'], objects: [] });
    await pastePackage(env, start, clipOf(store));
    expect(store.getState().selection.slide).toBe('a.s1');
    expect([store.getState().doc!.project.start, chapterA().start]).toEqual(['a.s2', 'a.s2']);
    expect(docProblems(store.getState().doc!)).toEqual([]);
    // o link do hub mudado à mão depois do recorte: fica como o usuário deixou, com aviso
    store.getState().select({ slide: 'a.s6', slides: ['a.s6'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const back = cutSelection(env)!;
    store.getState().dispatch(
      {
        id: 't',
        label: 't',
        apply: (d) =>
          void Object.assign(d.slides['a.s5']!.objects[0]!, { on: { click: [{ do: 'goto', slide: 'a.s10' }] } }),
      },
      undefined,
    );
    store.getState().select({ slide: 'a.s7', slides: ['a.s7'], objects: [] });
    await pastePackage(env, back, clipOf(store));
    expect(store.getState().selection.slide).toBe('a.s6');
    const hub = readObject(store.getState().doc!, 'a.s5', 'a.s5/2')!;
    expect((hub.on!.click![0] as { slide: string }).slide).toBe('a.s10');
    expect(
      store
        .getState()
        .messages.map((m) => m.text)
        .join(' | '),
    ).toMatch(/1 link que levava ao slide recortado foi mudado depois do recorte e ficou como está/);
  });

  it('colar slides em OUTRO projeto: assets (entradas + bytes), faixa, variável, fontes; capítulo de fora desligado; links entre os colados seguem as cópias; integridade OK', async () => {
    const source = syntheticDoc();
    const store = storeWith(source);
    const src = fakeSource('origem');
    const env = envOf(store, src);
    // a.s5 (hub) → a.s6 e a.s8; a.s7 (fala com música "tema"); a.s1 (vitrine: imagem, áudio, variável)
    store.getState().select({ slide: 'a.s1', slides: ['a.s1', 'a.s5', 'a.s6', 'a.s7'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pkg = copySelection(env)!;
    // o hub cita a.s8 (não copiado) e a.s1 começa um capítulo?
    reopen(store, blankDoc());
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    const r = await pastePackage(env, pkg, clipOf(store));
    expect(r.ok).toBe(true);
    const doc = store.getState().doc!;
    expect(docProblems(doc)).toEqual([]);
    // integridade COMPLETA do projeto novo: nenhum erro (link para slide de fora = aviso)
    const issues = checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: 'warning' });
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.filter((i) => i.severity === 'warning').map((i) => i.message)).toEqual([
      expect.stringMatching(/slide inexistente: a\.s8/),
    ]);
    const pasted = store.getState().selection.slides;
    expect(pasted).toHaveLength(4);
    expect(pasted.every((id) => id.startsWith('cap1.s'))).toBe(true);
    // o hub (2º colado) leva ao "voltar" colado (3º), não ao a.s6 do outro projeto
    const hub = doc.slides[pasted[1]!]!;
    const targets = hub.objects.flatMap((o) => (o.on?.click ?? []).map((a) => ('slide' in a ? a.slide : null)));
    expect(targets).toEqual([pasted[2], 'a.s8']);
    // projeto: assets (entrada) + bytes no PendingAssets; faixa; variável
    expect(Object.keys(doc.project.assets).sort()).toEqual([IMG, AUDIO].sort());
    const pending = pendingAssetsOf(store);
    expect(pending.ids().sort()).toEqual([IMG, AUDIO].sort());
    expect(await pending.get(IMG)!.blob.text()).toBe(`assets/${IMG}.png`);
    expect(doc.project.tracks.map((t) => t.id)).toEqual(['tema']);
    expect(doc.project.variables.map((v) => v.name)).toEqual(['money']);
    expect(store.getState().messages.at(-1)?.text ?? '').toMatch(/1 link\(s\) levam a slides que não estão/);
    // desfazer = o projeto novo como estava
    store.getState().undo();
    expect(Object.keys(store.getState().doc!.project.assets)).toEqual([]);
  });

  it('colar slides de MINIGAME em outro projeto: o da engine vem (com as variáveis da configuração) quando as tabelas existem lá; senão fica de fora com aviso', async () => {
    const base = syntheticDoc();
    const source = createDoc(
      {
        ...base.project,
        variables: [...base.project.variables, { name: 'grana', type: 'number', initial: 0, scope: 'series' }],
        tables: [
          { id: 'cartas', file: 'data/cartas.json' },
          { id: 'loja', file: 'data/loja.json' },
        ],
        modules: [
          { id: 'battle', entry: 'builtin:battle', title: 'Batalha', config: { cardTable: 'cartas', money: 'grana' } },
          { id: 'heli', entry: 'builtin:heli', title: 'Heli', config: { speed: 200 } },
          { id: 'meu', entry: 'scripts/meu.ts', title: 'Meu jogo' },
        ],
      },
      sectionFiles(base).map((f) => ({
        ...f,
        slides: f.slides.map((s): Slide => {
          if (s.id === 'a.s3')
            return {
              ...s,
              challenge: {
                title: 'Lute!',
                module: 'battle',
                onWin: [{ do: 'setVar', name: 'money', op: 'add', value: 'table("loja", "carta", "preco")' }],
                onLose: [],
              },
            };
          if (s.id === 'a.s4') return { ...s, module: { module: 'heli' } };
          if (s.id === 'a.s10') return { ...s, onEnter: [{ do: 'startModule', module: 'meu' }] };
          return s;
        }),
      })),
    );
    const store = storeWith(source);
    const env = envOf(store, fakeSource('origem'));
    store.getState().select({ slide: 'a.s3', slides: ['a.s3', 'a.s4', 'a.s10'], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pkg = copySelection(env)!;
    expect(pkg.modules!.map((m) => m.id)).toEqual(['battle', 'heli', 'meu']);
    expect(pkg.tables!.map((t) => t.id)).toEqual(['cartas', 'loja']);
    expect(pkg.variables!.map((v) => v.name).sort()).toEqual(['grana', 'money']);
    // projeto novo SEM as tabelas: só o Heli vem; a Batalha (tabela "cartas") e o script ficam de fora
    reopen(store, blankDoc());
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
    let doc = store.getState().doc!;
    expect(doc.project.modules!.map((m) => m.id)).toEqual(['heli']);
    expect(doc.project.variables.map((v) => v.name)).toEqual(['money']);
    const said = store
      .getState()
      .messages.map((m) => m.text)
      .join(' | ');
    expect(said).toMatch(/O minigame "Batalha" precisa da tabela de dados "cartas", que não existe neste projeto/);
    expect(said).toMatch(/O minigame "Meu jogo" é um script do outro projeto \(scripts\/meu\.ts\)/);
    expect(said).toMatch(/A tabela de dados "loja" não existe neste projeto/);
    expect(said).toMatch(/Minigames acrescentados ao projeto: Heli/);
    expect(docProblems(doc)).toEqual([]);
    expect(
      checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: 'warning' }).filter(
        (i) => i.severity === 'error',
      ),
    ).toEqual([]);
    // projeto que TEM a tabela "cartas": a Batalha vem, com a variável que a configuração cita
    const withTable = blankDoc('com-tabela');
    reopen(
      store,
      createDoc(
        { ...withTable.project, tables: [{ id: 'cartas', file: 'data/cartas.json' }] },
        sectionFiles(withTable),
      ),
    );
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
    doc = store.getState().doc!;
    expect(doc.project.modules!.map((m) => m.id)).toEqual(['battle', 'heli']);
    expect(doc.project.modules![0]!.config).toEqual({ cardTable: 'cartas', money: 'grana' });
    expect(doc.project.variables.map((v) => v.name).sort()).toEqual(['grana', 'money']);
    expect(docProblems(doc)).toEqual([]);
  });

  it('colar do evento NATIVO paste: pacote de OUTRA janela (JSON com as URLs dos assets), texto e imagem de fora', async () => {
    const source = syntheticDoc();
    const pkg = objectsPackage(source, 'a.s1', ['a.s1/12'], {
      clipId: 'outra-janela',
      urlOf: (a) => `http://localhost/x/${a}`,
    })!;
    const store = storeWith(blankDoc());
    const env = envOf(store);
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    const fetched: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string) => {
      fetched.push(String(url));
      return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/png' } });
    }) as typeof fetch;
    try {
      const data = fakeData({ [CLIP_MIME]: packageText(pkg) });
      expect((await pasteFromData(env, data))?.kind).toBe('objects');
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(fetched).toEqual([`http://localhost/x/${IMG}`]);
    expect(pendingAssetsOf(store).has(IMG)).toBe(true);
    expect(docProblems(store.getState().doc!)).toEqual([]);
    // texto de fora vira caixa de texto
    expect((await pasteFromData(env, fakeData({ 'text/plain': 'Linha 1\r\nLinha 2' })))?.kind).toBe('text');
    const box = readObject(store.getState().doc!, 'cap1.s1', store.getState().selection.objects[0]!) as ShapeObject;
    expect(box.text!.paragraphs.map((p) => p.runs[0]!.text)).toEqual(['Linha 1', 'Linha 2']);
    // imagem de fora: asset pelo hash, bytes pendentes, tamanho natural (96 ppp)
    const png = new Blob([new Uint8Array([137, 80, 78, 71, 9, 9])], { type: 'image/png' });
    const img = await pasteImage(env, png, 'print', { w: 400, h: 200 });
    expect(img.ok).toBe(true);
    const io = readObject(store.getState().doc!, 'cap1.s1', store.getState().selection.objects[0]!)!;
    expect([io.kind, io.w, io.h]).toEqual(['image', 300, 150]);
    const asset = (io as { image: { asset: string } }).image.asset;
    expect(store.getState().doc!.project.assets[asset]!.file).toBe(`assets/${asset}.png`);
    expect(pendingAssetsOf(store).has(asset)).toBe(true);
    // a mesma imagem de novo = o mesmo asset
    await pasteImage(env, png, 'print', { w: 400, h: 200 });
    expect(Object.keys(store.getState().doc!.project.assets).filter((a) => a === asset)).toHaveLength(1);
    expect(docProblems(store.getState().doc!)).toEqual([]);
    // nada no sistema: o que foi copiado nesta janela
    expect((await pasteFromData(env, fakeData({})))?.kind).toBe('objects');
    expect(textBoxFor('a', { w: 960, h: 540 }, 'cap1.s1').text!.autofit).toBe('shape');
    expect((await pasteText(env, '   ')).ok).toBe(false);
  });
});

describe('Pincel de Formatação e semelhantes (interface)', () => {
  it('Ctrl+Shift+C / Ctrl+Shift+V; Pincel: o próximo selecionado recebe e o Pincel desliga; fixo continua', () => {
    const store = storeWith(syntheticDoc());
    const env = envOf(store);
    const stop = watchPainterAndSimilar(env);
    try {
      store.getState().select({ slide: 'a.s7', slides: ['a.s7'], objects: ['a.s7/2'] });
      store.getState().dispatch(
        {
          id: 't',
          label: 't',
          apply: (d) =>
            void Object.assign(d.slides['a.s7']!.objects[0]!, { fill: { type: 'solid', color: '#123456' } }),
        },
        undefined,
      );
      expect(copyFormat(env)).toBe(true);
      store.getState().select({ objects: ['a.s7/3'] });
      expect(pasteFormat(env)).toBe(true);
      expect((readObject(store.getState().doc!, 'a.s7', 'a.s7/3') as ShapeObject).fill).toEqual(
        (readObject(store.getState().doc!, 'a.s7', 'a.s7/2') as ShapeObject).fill,
      );
      // Pincel (um clique): pinta o próximo e desliga
      store.getState().select({ slide: 'a.s5', slides: ['a.s5'], objects: ['a.s5/2'] });
      const recolor = store.getState().dispatch(
        {
          id: 't',
          label: 't',
          apply: (d) =>
            void Object.assign(d.slides['a.s5']!.objects[0]!, { fill: { type: 'solid', color: '#ABCDEF' } }),
        },
        undefined,
      );
      expect(recolor).toBe(true);
      toggleFormatPainter(env, 1000);
      expect(clipboardExt(store.getState().view).painter).not.toBeNull();
      const before = store.getState().history.past.length;
      store.getState().select({ objects: ['a.s5/3'] });
      expect((readObject(store.getState().doc!, 'a.s5', 'a.s5/3') as ShapeObject).fill).toEqual({
        type: 'solid',
        color: '#ABCDEF',
      });
      expect(store.getState().history.past.length).toBe(before + 1);
      expect(store.getState().undoLabel()).toBe('Pincel de Formatação');
      expect(clipboardExt(store.getState().view).painter).toBeNull();
      // dois cliques seguidos = fixo: pinta dois e continua; seleção vazia (Esc) não desliga o fixo
      store.getState().select({ objects: ['a.s5/2'] });
      toggleFormatPainter(env, 2000);
      toggleFormatPainter(env, 2200);
      expect(clipboardExt(store.getState().view).painter?.sticky).toBe(true);
      store.getState().select({ slide: 'a.s6', slides: ['a.s6'], objects: ['a.s6/2'] });
      expect((readObject(store.getState().doc!, 'a.s6', 'a.s6/2') as ShapeObject).fill).toEqual({
        type: 'solid',
        color: '#ABCDEF',
      });
      expect(clipboardExt(store.getState().view).painter).not.toBeNull();
      toggleFormatPainter(env, 9000);
      expect(clipboardExt(store.getState().view).painter).toBeNull();
    } finally {
      stop();
    }
  });

  it('Selecionar Semelhantes em Todos os Slides: o conjunto, ir a outro slide seleciona os dele, Ctrl+Shift+V em todos numa entrada, clicar em outro objeto encerra', () => {
    // 3 slides com a "caixa de fala" no mesmo lugar (a.s7/2: 40, 380, 880 × 130); SEM papel (como os
    // importados): acha pela forma no mesmo lugar
    const base = syntheticDoc();
    const noRole = sectionFiles(base).map((f) => ({
      ...f,
      slides: f.slides.map((s) => JSON.parse(JSON.stringify(s).replaceAll('"role":"dialogue",', '')) as Slide),
    }));
    const doc = createDoc(base.project, noRole);
    const box = readObject(doc, 'a.s7', 'a.s7/2') as ShapeObject;
    const files = sectionFiles(doc).map((f) => ({
      ...f,
      slides: f.slides.map((s): Slide =>
        s.id === 'a.s8' || s.id === 'a.s9'
          ? {
              ...s,
              objects: [
                { ...(JSON.parse(JSON.stringify(box)) as ShapeObject), id: `${s.id}/5`, name: 'CaixaDeTexto 5' },
              ],
            }
          : s,
      ),
    }));
    const store = storeWith(createDoc(doc.project, files));
    const env = envOf(store);
    const stop = watchPainterAndSimilar(env);
    try {
      store.getState().select({ slide: 'a.s7', slides: ['a.s7'], objects: ['a.s7/2'] });
      expect(selectSimilar(env)).toBe(true);
      const set = similarSet(store.getState().view)!;
      expect(set.total).toBe(3);
      expect(set.hits.map((h) => h.slide)).toEqual(['a.s7', 'a.s8', 'a.s9']);
      // ir ao a.s9 (seleção vazia) seleciona a caixa dele; o conjunto continua
      store.getState().select({ slide: 'a.s9', slides: ['a.s9'], objects: [] });
      expect(store.getState().selection.objects).toEqual(['a.s9/5']);
      expect(similarSet(store.getState().view)).not.toBeNull();
      // a formatação copiada de outro objeto vai para os 3, numa entrada
      store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/30'] });
      // (selecionar outra coisa encerrou o conjunto: refaz)
      expect(similarSet(store.getState().view)).toBeNull();
      store.getState().dispatch(
        {
          id: 't',
          label: 't',
          apply: (d) =>
            void Object.assign(d.slides['a.s1']!.objects[1]!, { fill: { type: 'solid', color: '#FF00AA' } }),
        },
        undefined,
      );
      expect(copyFormat(env)).toBe(true);
      store.getState().select({ slide: 'a.s7', slides: ['a.s7'], objects: ['a.s7/2'] });
      selectSimilar(env);
      expect(similarTargets(env)!.map((t) => t.ids.length)).toEqual([1, 1, 1]);
      const before = store.getState().history.past.length;
      expect(pasteFormat(env)).toBe(true);
      expect(store.getState().history.past.length).toBe(before + 1);
      for (const [s, id] of [
        ['a.s7', 'a.s7/2'],
        ['a.s8', 'a.s8/5'],
        ['a.s9', 'a.s9/5'],
      ] as const)
        expect((readObject(store.getState().doc!, s, id) as ShapeObject).fill).toEqual({
          type: 'solid',
          color: '#FF00AA',
        });
      expect(store.getState().messages.at(-1)!.text).toMatch(/3 objetos de 3 slides/);
      store.getState().undo();
      expect(store.getState().doc!.slides['a.s9']).toEqual(createDoc(doc.project, files).slides['a.s9']);
      // Formatar (E08) com o conjunto ativo: SÓ a propriedade mexida em TODOS, numa entrada (pedido 5 do E06, W6)
      const fillsBefore = (['a.s7/2', 'a.s8/5', 'a.s9/5'] as const).map(
        (id) => (readObject(store.getState().doc!, id.split('/')[0]!, id) as ShapeObject).fill,
      );
      const textBefore = (readObject(store.getState().doc!, 'a.s8', 'a.s8/5') as ShapeObject).text;
      const past = store.getState().history.past.length;
      expect(applyLine(env, { width: 7 })).toBe(true);
      expect(store.getState().history.past.length).toBe(past + 1);
      (['a.s7/2', 'a.s8/5', 'a.s9/5'] as const).forEach((id, i) => {
        const o = readObject(store.getState().doc!, id.split('/')[0]!, id) as ShapeObject;
        expect(o.line?.width, id).toBe(7);
        expect(o.fill, id).toEqual(fillsBefore[i]);
      });
      expect((readObject(store.getState().doc!, 'a.s8', 'a.s8/5') as ShapeObject).text).toEqual(textBefore);
      expect(store.getState().messages.at(-1)!.text).toBe(
        'Contorno da Forma: 3 objetos semelhantes em 3 slides (Ctrl+Z desfaz).',
      );
      expect(docProblems(store.getState().doc!)).toEqual([]);
      store.getState().undo();
      expect(store.getState().doc!.slides['a.s9']).toEqual(createDoc(doc.project, files).slides['a.s9']);
      // fora do conjunto (outro objeto selecionado), só a seleção
      store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/30'] });
      expect(applyLine(env, { width: 3 })).toBe(true);
      expect((readObject(store.getState().doc!, 'a.s9', 'a.s9/5') as ShapeObject).line?.width).not.toBe(3);
    } finally {
      stop();
    }
  });
});

/** `DataTransfer` mínimo (getData + files) para o evento `paste` no Node. */
function fakeData(types: Record<string, string>): DataTransfer {
  return { getData: (t: string) => types[t] ?? '', files: [] as unknown as FileList } as unknown as DataTransfer;
}

// ---------------------------------------------------------------------------
// SUB real (cópia): colar slides do ep1 num projeto novo traz os assets e passa na integridade
// ---------------------------------------------------------------------------

const SUB = join(LOCAL_PROJECTS, 'subteste');
const HAS_SUB = existsSync(join(SUB, 'project.json'));
const tmps: string[] = [];
afterAll(() => {
  for (const t of tmps) rmSync(t, { recursive: true, force: true });
});

function subEp1(): EditorDoc {
  const d = mkdtempSync(join(tmpdir(), 'vnbobo-e06-clip-'));
  tmps.push(d);
  cpSync(join(SUB, 'project.json'), join(d, 'project.json'));
  mkdirSync(join(d, 'chapters'));
  cpSync(join(SUB, 'chapters', 'ep1'), join(d, 'chapters', 'ep1'), { recursive: true });
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const ep1 = project.chapters.find((c) => c.id === 'ep1')!;
  const files = ep1.sections.map((s) => JSON.parse(readFileSync(join(d, s.file), 'utf8')) as SectionFile);
  return createDoc(project, files);
}

describe.skipIf(!HAS_SUB)('SUB real (cópia): slides do ep1 num projeto NOVO', { timeout: 300_000 }, () => {
  it('traz as AssetEntry, os bytes (PendingAssets) e as variáveis/faixas; o projeto novo passa na integridade', async () => {
    const sub = subEp1();
    const ids = orderedSlideIds(sub.project)
      .filter((id) => sub.slides[id])
      .slice(0, 12);
    const store = storeWith(sub);
    const src = fakeSource('sub', (file) => new TextEncoder().encode(`bytes de ${file}`));
    const env = envOf(store, src);
    store.getState().select({ slide: ids[0]!, slides: ids, objects: [] });
    store.getState().setView({ focus: 'slides' });
    const t0 = performance.now();
    const pkg = copySelection(env)!;
    const copyMs = performance.now() - t0;
    const used = new Set<string>();
    for (const s of pkg.slides!) for (const a of collectAssetIds(s)) used.add(a);
    expect(used.size).toBeGreaterThan(0);
    reopen(store, blankDoc('novo-do-sub'));
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    const t1 = performance.now();
    const r = await pastePackage(env, pkg, clipOf(store));
    const pasteMs = performance.now() - t1;
    expect(r.ok).toBe(true);
    const doc = store.getState().doc!;
    expect(docProblems(doc)).toEqual([]);
    const errors = checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: 'warning' }).filter(
      (i) => i.severity === 'error',
    );
    expect(errors).toEqual([]);
    for (const a of used) expect(doc.project.assets[a]).toBeDefined();
    const pending = pendingAssetsOf(store);
    for (const a of Object.keys(doc.project.assets)) expect(pending.has(a)).toBe(true);
    console.log(
      `[E06] SUB ep1 → projeto novo: ${ids.length} slides, ${Object.keys(doc.project.assets).length} assets ` +
        `(${used.size} nos slides), ${doc.project.variables.length} variáveis, ${doc.project.tracks.length} faixas; ` +
        `copiar ${copyMs.toFixed(0)} ms, colar ${pasteMs.toFixed(0)} ms; avisos: ${store
          .getState()
          .messages.map((m) => m.text)
          .join(' | ')}`,
    );
  });

  it('slides de MINIGAME do ep1 (Batalha e Helicóptero) num projeto novo: o Helicóptero vem; a Batalha (tabelas "cartas"/"inimigos") fica de fora com aviso', async () => {
    const sub = subEp1();
    const pick = (module: string): string =>
      orderedSlideIds(sub.project).find((id) => sub.slides[id]?.challenge?.module === module)!;
    const ids = [pick('battle'), pick('heli')];
    expect(ids.every(Boolean)).toBe(true);
    const store = storeWith(sub);
    const env = envOf(store, fakeSource('sub'));
    store.getState().select({ slide: ids[0]!, slides: ids, objects: [] });
    store.getState().setView({ focus: 'slides' });
    const pkg = copySelection(env)!;
    expect(pkg.modules!.map((m) => m.id).sort()).toEqual(['battle', 'heli']);
    reopen(store, blankDoc('novo-minigames'));
    store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'], objects: [] });
    expect((await pastePackage(env, pkg, clipOf(store))).ok).toBe(true);
    const doc = store.getState().doc!;
    expect(doc.project.modules!.map((m) => m.id)).toEqual(['heli']);
    const said = store
      .getState()
      .messages.map((m) => m.text)
      .join(' | ');
    expect(said).toMatch(/O minigame "Batalha de cartas" precisa das tabelas de dados "cartas", "inimigos"/);
    expect(docProblems(doc)).toEqual([]);
    console.log(
      `[E06] minigames do ep1 → projeto novo: módulos ${JSON.stringify(doc.project.modules!.map((m) => m.id))}; avisos: ${said}`,
    );
  });

  it('recortar + colar o slide INICIAL do ep1 (SUB inteiro carregado, links de ENTRADA): links e início voltam ao slide (mesmo ID); desfazer ×2 = o projeto de partida', async () => {
    // o SUB INTEIRO (o Excluir só redireciona links com o projeto todo carregado), lido sem gravar nada
    const project = JSON.parse(readFileSync(join(SUB, 'project.json'), 'utf8')) as Project;
    const files = project.chapters.flatMap((c) =>
      c.sections.map((s) => JSON.parse(readFileSync(join(SUB, s.file), 'utf8')) as SectionFile),
    );
    const sub = createDoc(project, files);
    const order = orderedSlideIds(sub.project).filter((id) => sub.slides[id]);
    const chapter = sub.project.chapters.find((c) => c.id === 'ep1')!;
    const incoming = new Map<string, number>();
    for (const id of order)
      forEachReference(sub.slides[id]!, (r) => {
        if (!r.definition && r.kind === 'slide' && r.id !== id) incoming.set(r.id, (incoming.get(r.id) ?? 0) + 1);
      });
    // o caso da verificação: o início do ep1 (ep1.s260), citado por links de outros slides
    const target =
      (incoming.get(chapter.start) ?? 0) > 0 ? chapter.start : order.find((id) => (incoming.get(id) ?? 0) > 0)!;
    const refsTo = (doc: EditorDoc, to: string): number => {
      let n = 0;
      for (const [sid, s] of Object.entries(doc.slides))
        if (s && sid !== to)
          forEachReference(s, (r) => {
            if (!r.definition && r.kind === 'slide' && r.id === to) n++;
          });
      return n;
    };
    const before = refsTo(sub, target);
    expect(before).toBeGreaterThan(0);
    const store = storeWith(sub);
    const env = envOf(store);
    store.getState().select({ slide: target, slides: [target], objects: [] });
    store.getState().setView({ focus: 'slides' });
    const c0 = performance.now();
    const pkg = cutSelection(env)!;
    const cutMs = performance.now() - c0;
    expect(refsTo(store.getState().doc!, target)).toBe(0);
    const dest = order[order.indexOf(target) + 5]!;
    store.getState().select({ slide: dest, slides: [dest], objects: [] });
    const t0 = performance.now();
    await pastePackage(env, pkg, clipOf(store));
    const pasteMs = performance.now() - t0;
    const doc = store.getState().doc!;
    expect(store.getState().selection.slide).toBe(target);
    expect(refsTo(doc, target)).toBe(before);
    expect(doc.project.chapters.find((c) => c.id === 'ep1')!.start).toBe(chapter.start);
    const now = orderedSlideIds(doc.project);
    expect(now.indexOf(target)).toBe(now.indexOf(dest) + 1);
    expect(docProblems(doc)).toEqual([]);
    store.getState().undo();
    store.getState().undo();
    expect(store.getState().doc!.slides).toEqual(sub.slides);
    expect(store.getState().doc!.project).toEqual(sub.project);
    console.log(
      `[E06] recortar+colar ${target} (SUB inteiro): ${before} link(s) de entrada voltaram (${clipOf(store)!.relinks!.length} citações guardadas no recorte); recortar ${cutMs.toFixed(0)} ms, colar ${pasteMs.toFixed(0)} ms`,
    );
  });
});
