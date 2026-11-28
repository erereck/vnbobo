// @vitest-environment node
/**
 * Comandos de PROJETO (Arquivo › Informações, Jogo › Personagens, Publicar) e de ASSET
 * (acrescentar, Alterar Imagem, limpar mídia sem uso) — `commands/{project,assets}.ts`.
 */
import { applyPatches } from 'immer';
import { checkProjectIntegrity, type AssetEntry } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { runCommand, type DocCommand } from '../src/doc/command.ts';
import {
  addAssets,
  assetUsageFiles,
  assetUsageGap,
  ensureAsset,
  removedAssetFiles,
  removeUnusedAssets,
  setObjectImage,
  unusedAssets,
} from '../src/doc/commands/assets.ts';
import {
  addCharacter,
  bumpContentVersion,
  deleteCharacter,
  moveCharacter,
  setFontSubstitution,
  setPlayerSettings,
  setProjectInfo,
  updateCharacter,
} from '../src/doc/commands/project.ts';
import { defineCommand, CommandError } from '../src/doc/command.ts';
import { deleteObjects } from '../src/doc/commands/objects.ts';
import { deleteSection } from '../src/doc/commands/sections.ts';
import { deleteSlides } from '../src/doc/commands/slides.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { expectDocValid, IMG, IMG2, syntheticDoc, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) =>
  runCommand(doc, cmd, args, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

const NEW = '0123456789abcdef';
const entry = (origin = 'nova.png'): AssetEntry => ({
  kind: 'image',
  mime: 'image/png',
  file: `assets/${NEW}.png`,
  bytes: 10,
  w: 4,
  h: 3,
  originalName: origin,
  origin: [{ file: origin }],
});

describe('projeto', () => {
  it('Informações: título, versão, autores, descrição, capa, início; vazio tira; padrão igual = sem patch', () => {
    const doc = syntheticDoc();
    const r = run(doc, setProjectInfo, {
      title: ' Meu Jogo ',
      version: '2.0',
      authors: [' Ana ', '', 'Bia'],
      description: 'Uma história.',
      cover: { image: IMG2 },
      start: 'a.s2',
    });
    expect(r.doc.project).toMatchObject({
      title: 'Meu Jogo',
      version: '2.0',
      authors: ['Ana', 'Bia'],
      description: 'Uma história.',
      cover: { image: IMG2 },
      start: 'a.s2',
    });
    expectDocValid(r.doc);
    const cleared = run(r.doc, setProjectInfo, { version: '', description: '', authors: [], cover: null });
    for (const k of ['version', 'description', 'authors', 'cover']) expect(k in cleared.doc.project).toBe(false);
    expect(run(doc, setProjectInfo, { title: 'Projeto sintético' }).patches).toEqual([]);
    expect(() => run(doc, setProjectInfo, { title: ' ' })).toThrow(CommandError);
    expect(() => run(doc, setProjectInfo, { cover: { image: 'ffffffffffffffff' } })).toThrow(/não está no projeto/);
    expect(() => run(doc, setProjectInfo, { cover: { image: '0000000000000000' } })).toThrow(CommandError);
    expect(() => run(doc, setProjectInfo, { start: 'zz.s1' })).toThrow(/não existe/);
  });

  it('Configurações do jogador: faixas validadas; cor normalizada; igual = sem patch', () => {
    const doc = syntheticDoc();
    const r = run(doc, setPlayerSettings, {
      typewriterSpeed: 1.5,
      saveSlots: 9,
      storyMode: true,
      letterboxColor: '#abcdef',
      preload: { slidesAhead: 2, maxDecodedMB: 100 },
    });
    expect(r.doc.project.player).toMatchObject({
      typewriterSpeed: 1.5,
      saveSlots: 9,
      storyMode: true,
      letterboxColor: '#ABCDEF',
      preload: { slidesAhead: 2, maxDecodedMB: 100 },
    });
    expectDocValid(r.doc);
    expect(run(doc, setPlayerSettings, { kiosk: true }).patches).toEqual([]);
    expect(() => run(doc, setPlayerSettings, { saveSlots: 10 })).toThrow(/0 a 9/);
    expect(() => run(doc, setPlayerSettings, { typewriterSpeed: 0 })).toThrow(CommandError);
    expect(() => run(doc, setPlayerSettings, { letterboxColor: 'azul' })).toThrow(/Cor inválida/);
    // nada inválido entra no project.json: "1e999" numa caixa numérica vira Infinity; campos
    // desconhecidos e tipos errados também são recusados
    for (const bad of [
      { typewriterSpeed: Infinity },
      { typewriterSpeed: Number.NaN },
      { minTouchPx: Infinity },
      { minTouchPx: -1 },
      { preload: { slidesAhead: 2, maxDecodedMB: Infinity } },
      { preload: { slidesAhead: Infinity, maxDecodedMB: 10 } },
      { saveSlots: Infinity },
      { orientation: 'portrait' },
      { kiosk: 'sim' },
      { qualquer: 1 },
      // `null` de uma caixa "limpar" (revisão do E01): recusa com mensagem, nunca TypeError
      { typewriterSpeed: null },
      { saveSlots: null },
      { minTouchPx: null },
      { preload: null },
      { preload: { slidesAhead: 2, maxDecodedMB: null } },
      { kiosk: null },
      { orientation: null },
      { letterboxColor: 12 },
      { letterboxColor: {} },
    ]) {
      expect(() => run(doc, setPlayerSettings, bad as never), JSON.stringify(bad)).toThrow(CommandError);
    }
    expectDocValid(run(doc, setPlayerSettings, { orientation: 'any', minTouchPx: 48, reduceFlashes: true }).doc);
    // "Limpar cor" das faixas: `letterboxColor: null` tira a chave (volta à padrão, preto); sem cor = sem patch
    const colored = run(doc, setPlayerSettings, { letterboxColor: '#123456' }).doc;
    const cleared = run(colored, setPlayerSettings, { letterboxColor: null });
    expect(cleared.doc.project.player.letterboxColor).toBeUndefined();
    expect('letterboxColor' in cleared.doc.project.player).toBe(false);
    expectDocValid(cleared.doc);
    const bare = run(cleared.doc, setPlayerSettings, { letterboxColor: null });
    expect(bare.patches).toEqual([]);
    // pelo store: recusa vira mensagem na barra (não escapa do dispatch)
    const store = createEditorStore({ newUlid: seqUlid(), idle: null });
    store.getState().open(syntheticDoc());
    expect(store.getState().dispatch(setPlayerSettings, { letterboxColor: 7 } as never)).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/Cor inválida/);
    expect(store.getState().dispatch(setPlayerSettings, { letterboxColor: '#ABCDEF' })).toBe(true);
    expect(store.getState().dispatch(setPlayerSettings, { letterboxColor: null })).toBe(true);
    expect(store.getState().doc!.project.player.letterboxColor).toBeUndefined();
  });

  it('Substituição de fonte e versão do conteúdo', () => {
    const doc = syntheticDoc();
    const a = run(doc, setFontSubstitution, {
      family: 'Segoe Print',
      substitution: { family: 'Comic Relief', metricCompatible: false },
    }).doc;
    expect(a.project.fonts.substitutions['Segoe Print']).toEqual({ family: 'Comic Relief', metricCompatible: false });
    expect(
      run(a, setFontSubstitution, {
        family: 'Segoe Print',
        substitution: { family: 'Comic Relief', metricCompatible: false },
      }).patches,
    ).toEqual([]);
    const b = run(a, setFontSubstitution, { family: 'Comic Sans MS', substitution: null }).doc;
    expect(b.project.fonts.substitutions['Comic Sans MS']).toBeUndefined();
    expectDocValid(b);
    expect(run(doc, bumpContentVersion, {}).doc.project.contentVersion).toBe(2);
    const { project, sections } = syntheticProject();
    delete project.contentVersion;
    expect(run(createDoc(project, sections), bumpContentVersion, {}).doc.project.contentVersion).toBe(1);
  });

  it('Personagens: criar (ID do nome, único), editar (cor/ícone; null tira), mover (Ctrl+1..9 = ordem), excluir', () => {
    let doc = syntheticDoc();
    doc = run(doc, addCharacter, { name: 'Ana', color: '#00ff00', icon: IMG }).doc; // já existe "ana"
    expect(doc.project.characters.map((c) => c.id)).toEqual(['ana', 'bia', 'ana-2']);
    expect(doc.project.characters[2]).toEqual({ id: 'ana-2', name: 'Ana', color: '#00FF00', icon: IMG });
    doc = run(doc, addCharacter, { name: 'Caio', index: 0 }).doc;
    expect(doc.project.characters[0]!.id).toBe('caio');
    doc = run(doc, updateCharacter, { id: 'bia', name: 'Beatriz', color: null, icon: null }).doc;
    expect(doc.project.characters.find((c) => c.id === 'bia')).toEqual({ id: 'bia', name: 'Beatriz' });
    doc = run(doc, moveCharacter, { id: 'bia', index: 0 }).doc;
    expect(doc.project.characters.map((c) => c.id)).toEqual(['bia', 'caio', 'ana', 'ana-2']);
    doc = run(doc, deleteCharacter, { id: 'ana-2' }).doc;
    expect(doc.project.characters.map((c) => c.id)).toEqual(['bia', 'caio', 'ana']);
    expectDocValid(doc);
    expect(() => run(doc, addCharacter, { name: ' ' })).toThrow(CommandError);
    expect(() => run(doc, addCharacter, { name: 'X', id: 'bia' })).toThrow(/Já existe/);
    // ID explícito: slug (chave do Falante e de Ctrl+1..9 no E15); espaços = o slug do nome, único
    for (const id of ['Ana Bia/../x', 'Bia', '-x', 'a b', 'x'.repeat(41), '../x'])
      expect(() => run(doc, addCharacter, { name: 'X', id }), id).toThrow(/ID de personagem inválido/);
    expect(run(doc, addCharacter, { name: 'Ana', id: '   ' }).doc.project.characters.at(-1)!.id).toBe('ana-2');
    expect(run(doc, addCharacter, { name: 'X', id: ' narrador_2 ' }).doc.project.characters.at(-1)!.id).toBe(
      'narrador_2',
    );
    expect(() => run(doc, addCharacter, { name: 'X', icon: 'c3c3c3c3c3c3c3c3' })).toThrow(/imagem/); // é áudio
    expect(() => run(doc, updateCharacter, { id: 'nada' })).toThrow(/não existe/);
    expect(() => run(doc, deleteCharacter, { id: 'nada' })).toThrow(/não existe/);
    expect(run(doc, moveCharacter, { id: 'bia', index: 0 }).patches).toEqual([]);
  });
});

describe('assets', () => {
  it('acrescentar: mesmo hash = mesma entrada (origens somadas, sem repetir); ID e caminho validados', () => {
    const doc = syntheticDoc();
    const a = run(doc, addAssets, { entries: { [NEW]: entry() } });
    expect(a.patches).toHaveLength(1); // uma chave nova = 1 patch
    expect(a.doc.project.assets[NEW]).toEqual(entry());
    expect(run(a.doc, addAssets, { entries: { [NEW]: entry() } }).patches).toEqual([]);
    const twice = run(a.doc, addAssets, { entries: { [NEW]: entry('outra.png') } }).doc;
    expect(twice.project.assets[NEW]!.origin).toEqual([{ file: 'nova.png' }, { file: 'outra.png' }]);
    expectDocValid(twice);
    expect(() => run(doc, addAssets, { entries: { XYZ: entry() } })).toThrow(/inválido/);
    // o arquivo é SEMPRE assets/<o próprio id>.<ext> — a gravação apaga o que sai do manifesto
    for (const file of [
      '../fora.png',
      'chapters/a/inicio.json',
      'data/cartas.json',
      'project.json',
      `assets/${IMG}.png`, // arquivo de OUTRO asset
      `assets/${NEW}`,
      `assets/${NEW}.PNG`,
      `assets/sub/${NEW}.png`,
      `/assets/${NEW}.png`,
    ]) {
      expect(() => run(doc, addAssets, { entries: { [NEW]: { ...entry(), file } } }), file).toThrow(/inválido/);
    }
    expect(
      run(doc, addAssets, { entries: { [NEW]: { ...entry(), file: `assets/${NEW}.webp` } } }).patches,
    ).toHaveLength(1);
    // dentro de outro comando (E08 insere imagem + objeto numa entrada)
    const insert = defineCommand<null>({
      id: 'test.insert',
      label: 'Inserir imagem',
      apply(draft) {
        ensureAsset(draft, NEW, entry());
      },
    });
    expect(run(doc, insert, null).doc.project.assets[NEW]).toBeDefined();
  });

  it('Alterar Imagem: troca o asset, mantém caixa e transparência, tira corte e cor; forma com preenchimento de imagem; asset novo no mesmo comando', () => {
    const doc = syntheticDoc();
    const r = run(doc, setObjectImage, { slide: 'a.s1', id: 'a.s1/12', asset: NEW, entry: entry() });
    const o = readObject(r.doc, 'a.s1', 'a.s1/12')!;
    expect(o.kind === 'image' && o.image).toEqual({ asset: NEW });
    expect([o.x, o.y, o.w, o.h]).toEqual([60, 0, 60, 40]);
    expect(r.doc.project.assets[NEW]).toBeDefined();
    expectDocValid(r.doc);
    expect(() => run(doc, setObjectImage, { slide: 'a.s1', id: 'a.s1/11', asset: IMG2 })).toThrow(/imagem/);
    expect(() => run(doc, setObjectImage, { slide: 'a.s1', id: 'a.s1/12', asset: 'c3c3c3c3c3c3c3c3' })).toThrow(
      /arquivo de imagem/,
    );
    expect(run(doc, setObjectImage, { slide: 'a.s1', id: 'a.s1/12', asset: IMG }).patches).toEqual([]);
  });

  it('mídia sem uso: lista só o que nenhum slide nem o project.json cita; limpar = 1 entrada; arquivos a apagar; recusa carregando', () => {
    const doc = syntheticDoc();
    expect(unusedAssets(doc)).toEqual(['d4d4d4d4d4d4d4d4']);
    const r = run(doc, removeUnusedAssets, {});
    expect(Object.keys(r.doc.project.assets).sort()).toEqual([IMG, IMG2, 'c3c3c3c3c3c3c3c3'].sort());
    expect(r.messages.join()).toMatch(/1 mídia sem uso/);
    expect(removedAssetFiles(doc, r.doc)).toEqual(['assets/d4d4d4d4d4d4d4d4.png']);
    expect(removedAssetFiles(doc, doc)).toEqual([]);
    expectDocValid(r.doc);
    expect(run(r.doc, removeUnusedAssets, {}).patches).toEqual([]);
    // com uma seção ainda não lida: "sem uso" não dá para afirmar
    const partial: EditorDoc = { ...doc, loaded: { 'a/inicio': true } };
    expect(unusedAssets(partial)).toBeNull();
    expect(() => run(partial, removeUnusedAssets, {})).toThrow(/carregar/);
  });

  it('mídia sem uso com TABELAS e scripts: imagem citada só numa tabela (carta da batalha) NÃO sai; sem o texto delas recusa', () => {
    const CARD = 'e5e5e5e5e5e5e5e5';
    const SCRIPTED = 'f6f6f6f6f6f6f6f6';
    const PATCHED = '9a9a9a9a9a9a9a9a';
    const { project, sections } = syntheticProject();
    for (const id of [CARD, SCRIPTED, PATCHED]) project.assets[id] = { ...entry(), file: `assets/${id}.png` };
    project.tables = [{ id: 'cartas', file: 'data/cartas.json' }];
    project.modules = [
      { id: 'battle', entry: 'builtin:battle', config: { cardTable: 'cartas' } },
      { id: 'heli', entry: 'scripts/heli.js' },
    ];
    const doc = createDoc(project, sections);
    expectDocValid(doc);
    const cartas = JSON.stringify({ Fogo: { Poder: 13, image: CARD } });
    // o ID do script está COLADO num hash maior (a busca olha toda janela de 16 hex)
    const heli = `sprite("x${'0'.repeat(5)}${SCRIPTED}ff");`;
    // sem o texto das tabelas e dos scripts: não dá para afirmar "sem uso"
    expect(unusedAssets(doc)).toBeNull();
    expect(assetUsageFiles(doc.project)).toEqual(['data/cartas.json', 'scripts/heli.js']);
    expect(assetUsageGap(doc)).toMatch(/data\/cartas\.json, scripts\/heli\.js/);
    expect(() => run(doc, removeUnusedAssets, {})).toThrow(/tabelas e scripts/);
    expect(unusedAssets(doc, { files: { 'data/cartas.json': cartas } })).toBeNull(); // falta o script
    // com os textos: só o que NINGUÉM cita sai (patches/*.json entram se o chamador tiver)
    const external = { files: { 'data/cartas.json': cartas, 'scripts/heli.js': heli } };
    expect(unusedAssets(doc, external)?.sort()).toEqual([PATCHED, 'd4d4d4d4d4d4d4d4'].sort());
    const withPatch = { files: { ...external.files, 'patches/x.json': `{"value":"${PATCHED}"}` } };
    expect(unusedAssets(doc, withPatch)).toEqual(['d4d4d4d4d4d4d4d4']);
    const r = run(doc, removeUnusedAssets, { external });
    expect(Object.keys(r.doc.project.assets)).toEqual(expect.arrayContaining([CARD, SCRIPTED]));
    expect(removedAssetFiles(doc, r.doc).sort()).toEqual(
      [`assets/${PATCHED}.png`, 'assets/d4d4d4d4d4d4d4d4.png'].sort(),
    );
    expectDocValid(r.doc);
  });

  it('removedAssetFiles só devolve arquivos assets/<id>.<ext> (nunca seção, tabela ou project.json)', () => {
    const { project, sections } = syntheticProject();
    // entrada que não passaria pelos comandos (projeto editado à mão): mesmo assim não é apagada
    project.assets['e5e5e5e5e5e5e5e5'] = { ...entry(), file: 'chapters/a/inicio.json' };
    project.assets['f6f6f6f6f6f6f6f6'] = { ...entry(), file: 'data/cartas.json' };
    const saved = createDoc(project, sections);
    const r = run(saved, removeUnusedAssets, {});
    expect(r.doc.project.assets['e5e5e5e5e5e5e5e5']).toBeUndefined();
    expect(removedAssetFiles(saved, r.doc)).toEqual(['assets/d4d4d4d4d4d4d4d4.png']);
  });
});

describe('referências do project.json nunca penduradas (a integridade ESTRITA do `vnbobo build`)', () => {
  const strictErrors = (doc: EditorDoc): string[] =>
    checkProjectIntegrity(doc.project, sectionFiles(doc))
      .filter((i) => i.severity === 'error')
      .map((i) => `${i.path}: ${i.message}`);

  it('excluir o slide da CAPA: volta à capa automática com aviso; com imagem fica a imagem; Remover Seção e Slides igual', () => {
    const doc = run(syntheticDoc(), setProjectInfo, { cover: { slide: 'a.s6' } }).doc;
    const r = run(doc, deleteSlides, { ids: ['a.s6'], references: 'retarget' });
    expect(r.doc.project.cover).toBeUndefined();
    expect(r.messages.join()).toMatch(/capa do jogo/);
    expect(strictErrors(r.doc)).toEqual([]);
    expectDocValid(r.doc);
    expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    // capa com imagem: a imagem já era a capa — só o slide sai, sem aviso
    const both = run(syntheticDoc(), setProjectInfo, { cover: { slide: 'a.s6', image: IMG2 } }).doc;
    const b = run(both, deleteSlides, { ids: ['a.s6'], references: 'retarget' });
    expect(b.doc.project.cover).toEqual({ image: IMG2 });
    expect(b.messages.join()).not.toMatch(/capa/);
    expect(strictErrors(b.doc)).toEqual([]);
    // Remover Seção e Slides (a seção "meio" tem o a.s6)
    const s = run(doc, deleteSection, { chapter: 'a', section: 'meio', slides: 'delete' });
    expect(s.doc.project.cover).toBeUndefined();
    expect(strictErrors(s.doc)).toEqual([]);
    // e com "manter links" também (a capa não é link de slide)
    expect(run(doc, deleteSlides, { ids: ['a.s6'], references: 'keep' }).doc.project.cover).toBeUndefined();
  });

  it('redirecionamento de save para um objeto que sai (Excluir objeto, Excluir slide) também sai', () => {
    const { project, sections } = syntheticProject();
    project.redirects = { objects: { 'a.s1/98': 'a.s1/11', 'a.s1/99': 'a.s1/30' } };
    const doc = createDoc(project, sections);
    expect(strictErrors(doc)).toEqual([]);
    const o = run(doc, deleteObjects, { slide: 'a.s1', ids: ['a.s1/11'] });
    expect(o.doc.project.redirects).toEqual({ objects: { 'a.s1/99': 'a.s1/30' } });
    expect(strictErrors(o.doc)).toEqual([]);
    expect(applyPatches(o.doc, o.inverse)).toEqual(doc);
    const s = run(doc, deleteSlides, { ids: ['a.s1'], references: 'retarget' });
    expect(s.doc.project.redirects?.objects).toBeUndefined();
    expect(s.doc.project.redirects?.slides).toEqual({ 'a.s1': 'a.s2' });
    expect(strictErrors(s.doc)).toEqual([]);
    expectDocValid(s.doc);
  });
});
