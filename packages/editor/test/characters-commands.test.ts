// @vitest-environment node
/**
 * PERSONAGENS da F5 (V04 — docs/PLANO_F5.md, V04; FORMATO §5.3.2/§5.3.4) — os comandos PUROS de
 * `src/doc/commands/characters.ts` sobre a fixture SINTÉTICA `vn` (com imagens distintas por personagem) e
 * kits SINTÉTICOS da Fala v0; a cópia do jogo real só com `skipIf` (nada dele no repositório: o teste
 * descobre falantes e imagens pelo próprio projeto).
 *
 * Critérios medidos aqui (os da interface e do Edge ficam em `characters-ui.test.tsx` e `e2e/V04-characters.ts`):
 * trocar a expressão de uma fala = 1 comando; trocar o falante de 10 falas = 1 entrada e SÓ `line.speaker` muda
 * (0 objetos); renomear um personagem com 100 falas = 1 entrada e 0 slides regravados; 12 imagens de 3 arcos × 4
 * expressões = 1 comando; 3 personagens criados a partir das falas de uma cópia do jogo, 0 arquivo importado;
 * "limpar mídia sem uso" nunca tira imagem de personagem.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyPatches, type Patch } from 'immer';
import {
  characterImage,
  checkProjectIntegrity,
  type AssetEntry,
  type Project,
  type SectionFile,
  type ShapeObject,
  type TextBody,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { removeUnusedAssets, unusedAssets } from '../src/doc/commands/assets.ts';
import {
  assignSpeaker,
  characterImages,
  createCharacterFromLine,
  deleteCharacterWithLines,
  imageGrid,
  isHiddenName,
  keyFromFileName,
  lineExpressionTarget,
  linesOf,
  nameKey,
  normalizeImageKey,
  poseTargetOf,
  proposeCharacter,
  quickImageKeys,
  refreshSpokenLines,
  renameCharacterImages,
  setCharacterImages,
  setCharacterSide,
  setLineExpression,
  setLineSide,
  setPose,
  shownImageKey,
  splitImageKey,
  staleV0Lines,
  v0LinesOf,
} from '../src/doc/commands/characters.ts';
import { updateCharacter } from '../src/doc/commands/project.ts';
import { currentSpeakerOf, speechPartsOf } from '../src/doc/commands/speech.ts';
import { changedSince, createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { readObject, setEditScope, viewSlide } from '../src/doc/slide-view.ts';
import {
  ANA_IMAGES,
  assetId,
  BETO_ICON,
  BETO_SERIO,
  frameKitSlide,
  imageEntry,
  pillKitSlide,
  v0Doc,
  vnWithCarla,
  vnWithImages,
} from './characters-support.ts';
import { f5Problems, run, shown, syntheticLines } from './doc-link-support.ts';
import { LOCAL_PROJECTS } from './support.ts';

/** Undo devolve o documento igual. */
function undoes(before: EditorDoc, inverse: Patch[], after: EditorDoc): void {
  expect(applyPatches(after, inverse)).toEqual(before);
}

/** Caminhos dos patches (`slides.<id>.line.speaker`…). */
const paths = (ps: readonly Patch[]): string[] => ps.map((p) => p.path.join('.'));

/** Objeto do slide visto. */
const obj = (doc: EditorDoc, slide: string, id: string) => readObject(doc, slide, id);

// ---------------------------------------------------------------------------

describe('chaves das imagens: arco × expressão', () => {
  it('nome do arquivo → chave (`arco_expressão.png` → `arco/expressão`), prefixo do personagem, padrão', () => {
    const ana = { id: 'ana', name: 'Ana Clara' };
    expect(keyFromFileName('ep2_bravo.png')).toBe('ep2/bravo');
    expect(keyFromFileName('C:\\fotos\\Ato 1_Feliz.PNG')).toBe('ato-1/feliz');
    expect(keyFromFileName('ato_1_feliz.png')).toBe('ato_1/feliz');
    expect(keyFromFileName('feliz.png')).toBe('feliz');
    expect(keyFromFileName('Surpresa Total.webp')).toBe('surpresa-total');
    expect(keyFromFileName('ana_ep2_bravo.png', ana)).toBe('ep2/bravo');
    expect(keyFromFileName('Ana Clara_feliz.png', ana)).toBe('feliz');
    expect(keyFromFileName('ana-clara.png', ana)).toBeNull();
    expect(keyFromFileName('padrão.png', ana)).toBeNull();
    expect(keyFromFileName('icone.png')).toBeNull();
    expect(keyFromFileName('_feliz.png')).toBe('_feliz');
    expect(normalizeImageKey(' Ep2 / Muito Bravo ')).toBe('ep2/muito-bravo');
    expect(normalizeImageKey('a/b/c')).toBe('a-b/c');
    expect(normalizeImageKey('ep2/')).toBeNull();
    expect(splitImageKey('ep2', new Set(['ep2']))).toEqual({ arc: 'ep2', expression: null });
    expect(splitImageKey('ep2', new Set())).toEqual({ arc: null, expression: 'ep2' });
  });

  it('grade: arcos × expressões, padrão do arco, expressão sem arco, linhas/colunas novas vazias', () => {
    const c = {
      icon: 'i',
      sprites: { 'ato10/feliz': 'a', 'ato2/feliz': 'b', 'ato2/bravo': 'c', ato2: 'd', triste: 'e' },
    };
    const g = imageGrid(c, { arcs: ['ato3'], expressions: ['sono'] });
    expect(g.arcs).toEqual(['ato2', 'ato3', 'ato10']);
    expect(g.expressions).toEqual(['bravo', 'feliz', 'sono', 'triste']);
    expect(g.cell(null, null)).toBe('i');
    expect(g.cell('ato2', null)).toBe('d');
    expect(g.cell('ato2', 'bravo')).toBe('c');
    expect(g.cell(null, 'triste')).toBe('e');
    expect(g.cell('ato3', 'feliz')).toBeUndefined();
    expect(g.count).toBe(5);
    expect(characterImages(c).map((i) => i.key)).toEqual([
      null,
      'triste',
      'ato2',
      'ato2/bravo',
      'ato2/feliz',
      'ato10/feliz',
    ]);
  });
});

describe('Personagens: imagens, lado, renomear', () => {
  it('12 imagens (3 arcos × 4 expressões) importadas de uma vez = 1 comando, assets no manifesto, válido e íntegro', () => {
    const doc = vnWithImages();
    const entries: Record<string, AssetEntry> = {};
    const set: Record<string, string> = {};
    let n = 100;
    for (const arc of ['ato1', 'ato2', 'ato3']) {
      for (const e of ['feliz', 'triste', 'bravo', 'surpreso']) {
        const id = assetId(n++);
        const file = `${arc}_${e}.png`;
        entries[id] = imageEntry(id, file);
        set[keyFromFileName(file, { id: 'beto', name: 'Beto' }) as string] = id;
      }
    }
    const r = run(doc, setCharacterImages, { id: 'beto', set, entries });
    const beto = r.doc.project.characters.find((c) => c.id === 'beto')!;
    expect(Object.keys(beto.sprites!)).toHaveLength(13);
    expect(imageGrid(beto).arcs).toEqual(['ato1', 'ato2', 'ato3']);
    expect(imageGrid(beto).expressions).toEqual(['bravo', 'feliz', 'serio', 'surpreso', 'triste']);
    for (const id of Object.keys(entries)) expect(r.doc.project.assets[id]).toBeDefined();
    expect(f5Problems(r.doc)).toEqual([]);
    expect(r.doc.slides).toBe(doc.slides);
    undoes(doc, r.inverse, r.doc);
    // trocar uma que existe avisa; tirar (null) e a chave some
    const r2 = run(r.doc, setCharacterImages, { id: 'beto', set: { 'ato1/feliz': BETO_SERIO, 'ato3/bravo': null } });
    expect(r2.messages.join(' ')).toMatch(/1 imagem foi trocada/);
    expect(r2.doc.project.characters[1]!.sprites!['ato3/bravo']).toBeUndefined();
    // usar imagem do projeto (sem entries): imagem inexistente/não-imagem = recusa
    expect(() => run(doc, setCharacterImages, { id: 'beto', set: { x: 'ffffffffffffffff' } })).toThrow(
      /não está no projeto/,
    );
    expect(() => run(doc, setCharacterImages, { id: 'beto', set: { 'a/': BETO_ICON } })).toThrow(/inválido/);
  });

  it('ícone pela MESMA entrada (o arquivo "padrão" na importação) — pelo setCharacterIcon', () => {
    const doc = vnWithImages();
    const id = assetId(300);
    const r = run(doc, setCharacterImages, {
      id: 'beto',
      set: {},
      icon: id,
      entries: { [id]: imageEntry(id, 'beto.png') },
    });
    expect(r.doc.project.characters[1]!.icon).toBe(id);
    undoes(doc, r.inverse, r.doc);
  });

  it('lado padrão: a fala sem lado próprio muda de lado sozinha (retrato do outro lado)', () => {
    const doc = vnWithImages();
    // cena.s3: Ana (lado esquerdo) fala — o retrato esquerdo aparece, o direito some
    expect(shown(doc, 'cena.s3', 'layout:fala/4', 'hidden')).toBeUndefined();
    expect(shown(doc, 'cena.s3', 'layout:fala/5', 'hidden')).toBe(true);
    const r = run(doc, setCharacterSide, { id: 'ana', side: 'right' });
    expect(shown(r.doc, 'cena.s3', 'layout:fala/4', 'hidden')).toBe(true);
    expect(shown(r.doc, 'cena.s3', 'layout:fala/5', 'hidden')).toBeUndefined();
    expect(r.doc.slides).toBe(doc.slides);
    expect(run(r.doc, setCharacterSide, { id: 'ana', side: null }).doc.project.characters[0]!.side).toBeUndefined();
    undoes(doc, r.inverse, r.doc);
  });

  it('renomear um arco: as chaves E a expressão das falas dele acompanham (1 entrada); nome repetido = recusa', () => {
    let doc = vnWithImages();
    doc = run(doc, setLineExpression, { slides: ['cena.s3'], expression: 'ep2/bravo' }).doc;
    const r = run(doc, renameCharacterImages, { id: 'ana', kind: 'arc', from: 'ep2', to: 'Ato 2' });
    const ana = r.doc.project.characters[0]!;
    expect(Object.keys(ana.sprites!).sort()).toEqual([
      'ato-2/bravo',
      'ato-2/feliz',
      'ep1/feliz',
      'ep1/triste',
      'surpresa',
    ]);
    expect(r.doc.slides['cena.s3']!.line!.expression).toBe('ato-2/bravo');
    expect(r.messages.join(' ')).toMatch(/1 fala acompanhou/);
    undoes(doc, r.inverse, r.doc);
    const e = run(doc, renameCharacterImages, { id: 'ana', kind: 'expression', from: 'feliz', to: 'alegre' });
    expect(Object.keys(e.doc.project.characters[0]!.sprites!).sort()).toEqual([
      'ep1/alegre',
      'ep1/triste',
      'ep2/alegre',
      'ep2/bravo',
      'surpresa',
    ]);
    expect(() => run(doc, renameCharacterImages, { id: 'ana', kind: 'arc', from: 'ep1', to: 'ep2' })).toThrow(
      /Já existe/,
    );
  });

  it('renomear com um nome que já é de arco OU de expressão = recusa (as chaves sem "/" servem aos dois)', () => {
    // a Ana com o padrão do arco ep2 (chave "ep2") e a expressão sem arco "surpresa"
    const extra = assetId(77);
    let doc = vnWithImages();
    doc = createDoc(
      { ...doc.project, assets: { ...doc.project.assets, [extra]: imageEntry(extra) } },
      sectionFiles(doc),
    );
    doc = run(doc, setCharacterImages, { id: 'ana', set: { ep2: extra } }).doc;
    const keys0 = doc.project.characters[0]!.sprites;
    // a expressão "surpresa" → "ep2" juntaria com o padrão do arco ep2 (uma imagem sairia do personagem)
    expect(() =>
      run(doc, renameCharacterImages, { id: 'ana', kind: 'expression', from: 'surpresa', to: 'ep2' }),
    ).toThrow(/já é um arco/);
    // o arco ep2 → "surpresa": o padrão do arco viraria a chave da expressão "surpresa"
    expect(() => run(doc, renameCharacterImages, { id: 'ana', kind: 'arc', from: 'ep2', to: 'surpresa' })).toThrow(
      /já é uma expressão/,
    );
    // sem perda, mas trocaria o sentido da chave "surpresa" (expressão → padrão de um arco): recusa também
    expect(() => run(doc, renameCharacterImages, { id: 'ana', kind: 'arc', from: 'ep1', to: 'Surpresa' })).toThrow(
      /já é uma expressão/,
    );
    expect(doc.project.characters[0]!.sprites).toBe(keys0);
    // um nome novo de verdade passa e não perde nenhuma imagem
    const ok = run(doc, renameCharacterImages, { id: 'ana', kind: 'arc', from: 'ep2', to: 'ato2' });
    const after = ok.doc.project.characters[0]!.sprites!;
    expect(Object.keys(after)).toHaveLength(Object.keys(keys0!).length);
    expect(new Set(Object.values(after))).toEqual(new Set(Object.values(keys0!)));
    expect(after['ato2']).toBe(extra);
  });

  it('renomear um personagem com 100 falas = 1 entrada e 0 slides regravados (só o project.json)', () => {
    const mixed = syntheticLines({ scenes: [{ lines: 100 }] });
    const doc = run(mixed, assignSpeaker, { slides: Object.keys(mixed.slides), character: 'ana' }).doc;
    expect(linesOf(doc, 'ana')).toHaveLength(100);
    const r = run(doc, updateCharacter, { id: 'ana', name: 'Ana Maria', color: '#123456' });
    const changes = changedSince(doc, r.doc);
    expect(changes).toEqual({ project: true, sections: [], removed: [] });
    expect(r.patches.every((p) => p.path[0] === 'project')).toBe(true);
    // e o palco resolvido de cada fala dela mostra o nome e a cor novos
    const speaking = linesOf(r.doc, 'ana');
    expect(speaking).toHaveLength(100);
    for (const s of speaking) {
      const label = obj(r.doc, s, 'layout:fala/3') as ShapeObject;
      expect(label.text!.paragraphs[0]!.runs[0]!.text).toBe('Ana Maria');
      expect(label.fill).toEqual({ type: 'solid', color: '#123456' });
    }
  });
});

describe('falas: falante, expressão e lado (só `line` muda; o resolvedor faz o resto)', () => {
  it('trocar o falante de 10 falas selecionadas = 1 entrada, só `line.speaker`, 0 objetos; nome/cor/retrato/lado sozinhos', () => {
    const doc = syntheticLines({ scenes: [{ lines: 11 }] });
    const ten = Array.from({ length: 10 }, (_, i) => `c.s${i + 2}`);
    const r = run(doc, assignSpeaker, { slides: ten, character: 'beto' });
    expect(new Set(paths(r.patches))).toEqual(
      new Set(ten.filter((s) => doc.slides[s]!.line!.speaker !== 'beto').map((s) => `slides.${s}.line.speaker`)),
    );
    expect(r.patches.some((p) => p.path.includes('objects'))).toBe(false);
    for (const s of ten) {
      expect(r.doc.slides[s]!.objects).toBe(doc.slides[s]!.objects);
      const label = obj(r.doc, s, 'layout:fala/3') as ShapeObject;
      expect(label.text!.paragraphs[0]!.runs[0]!.text).toBe('Beto');
      expect(label.fill).toEqual({ type: 'solid', color: '#2F6FDB' });
      // Beto é do lado DIREITO: o retrato direito aparece, o esquerdo some
      expect(shown(r.doc, s, 'layout:fala/5', 'hidden')).toBeUndefined();
      expect(shown(r.doc, s, 'layout:fala/4', 'hidden')).toBe(true);
    }
    expect(f5Problems(r.doc)).toEqual([]);
    undoes(doc, r.inverse, r.doc);
    // narração: sem falante, a vaga do nome some
    const n = run(r.doc, assignSpeaker, { slides: ['c.s2'], character: null });
    expect(n.doc.slides['c.s2']!.line!.speaker).toBeUndefined();
    expect(shown(n.doc, 'c.s2', 'layout:fala/3', 'hidden')).toBe(true);
  });

  it('Fala v0 (sem `line`): o Falante de sempre (etiqueta, cores) — e um slide sem fala na seleção fica como estava', () => {
    const ana = { id: 'ana', name: 'Ana', color: '#D2486C' };
    const beto = { id: 'beto', name: 'Beto', color: '#2F6FDB' };
    const doc = v0Doc(
      [
        pillKitSlide('k.s1', 'Ana', 'Oi.', assetId(7), '#D2486C'),
        { ...pillKitSlide('k.s2', 'x', 'y', assetId(7), '#000000'), objects: [] },
      ],
      [ana, beto],
    );
    const r = run(doc, assignSpeaker, { slides: ['k.s1', 'k.s2'], character: 'beto' });
    expect(currentSpeakerOf(r.doc, 'k.s1')?.id).toBe('beto');
    expect(r.messages.join(' ')).toMatch(/1 slide sem fala ficou/);
    expect(() => run(doc, assignSpeaker, { slides: ['k.s2'], character: 'beto' })).toThrow(/não tem fala/);
  });

  it('trocar a expressão de uma fala = 1 comando: o retrato da vaga mostra a imagem da chave (characterImage)', () => {
    const doc = vnWithImages();
    const r = run(doc, setLineExpression, { slides: ['cena.s3'], expression: 'ep2/bravo' });
    expect(paths(r.patches)).toEqual(['slides.cena.s3.line.expression']);
    const portrait = obj(r.doc, 'cena.s3', 'layout:fala/4');
    expect(portrait?.kind === 'image' && portrait.image.asset).toBe(ANA_IMAGES['ep2/bravo']);
    // chave sem imagem → a do arco → o ícone (characterImage)
    const r2 = run(doc, setLineExpression, { slides: ['cena.s3'], expression: 'ep1/sono' });
    const p2 = obj(r2.doc, 'cena.s3', 'layout:fala/4');
    expect(p2?.kind === 'image' && p2.image.asset).toBe(characterImage(doc.project.characters[0], 'ep1/sono'));
    const r3 = run(doc, setLineExpression, { slides: ['cena.s3'], expression: null });
    expect(r3.doc.slides['cena.s3']!.line!.expression).toBeUndefined();
    expect(() => run(doc, setLineExpression, { slides: ['cena.s4'], expression: 'feliz' })).toThrow(/layout de jogo/);
    undoes(doc, r.inverse, r.doc);
  });

  it('lado da fala: só `line.side` (o retrato troca de lado); `null` volta ao do personagem', () => {
    const doc = vnWithImages();
    const r = run(doc, setLineSide, { slides: ['cena.s3'], side: 'right' });
    expect(paths(r.patches)).toEqual(['slides.cena.s3.line.side']);
    expect(shown(r.doc, 'cena.s3', 'layout:fala/5', 'hidden')).toBeUndefined();
    expect(
      run(r.doc, setLineSide, { slides: ['cena.s3'], side: null }).doc.slides['cena.s3']!.line!.side,
    ).toBeUndefined();
  });
});

describe('Pose ▾', () => {
  it('sprite de personagem num vinculado: `overrides.image` com o alcance (só nesta fala × daqui em diante)', () => {
    const doc = vnWithImages();
    // cena.s2 herda o sprite da Ana (cena.s1/2) da base
    const t = poseTargetOf(doc, 'cena.s2', 'cena.s1/2')!;
    expect(t.mode).toBe('sprite');
    expect(t.characters.map((c) => c.id)).toEqual(['ana']);
    expect(t.current(t.characters[0]!)).toEqual(['ep1/feliz']);
    const scoped = (scope: 'here' | 'forward') => {
      // o alcance vem do seletor (`editScope`): o `patchObject` usa o alcance AMBIENTE
      setEditScope(scope);
      try {
        return run(doc, setPose, { slide: 'cena.s3', object: 'cena.s1/2', character: 'ana', key: 'ep2/bravo' });
      } finally {
        setEditScope('forward');
      }
    };
    const [h, f] = [scoped('here'), scoped('forward')];
    {
      const img = (d: EditorDoc, s: string) => {
        const o = obj(d, s, 'cena.s1/2');
        return o?.kind === 'image' ? o.image.asset : null;
      };
      expect(h.doc.slides['cena.s3']!.overrides!['cena.s1/2']!.image).toEqual({ asset: ANA_IMAGES['ep2/bravo'] });
      expect(img(h.doc, 'cena.s3')).toBe(ANA_IMAGES['ep2/bravo']);
      expect(img(h.doc, 'cena.s2')).toBe(ANA_IMAGES['ep1/feliz']);
      expect(img(h.doc, 'cena.s1')).toBe(ANA_IMAGES['ep1/feliz']);
      expect(f5Problems(h.doc)).toEqual([]);
      expect(img(f.doc, 'cena.s3')).toBe(ANA_IMAGES['ep2/bravo']);
      expect(img(f.doc, 'cena.s1')).toBe(ANA_IMAGES['ep1/feliz']);
      expect(f5Problems(f.doc)).toEqual([]);
      undoes(doc, h.inverse, h.doc);
    }
  });

  it('slide comum: direto na imagem (recorte sai; transparência fica); forma com imagem também', () => {
    const doc = v0Doc(
      [frameKitSlide('k.s1', 'Fulana', 'Oi.', assetId(8), assetId(9), '#01ADED')],
      [{ id: 'fulana', name: 'Fulana', icon: assetId(8), sprites: { 'ep1/feliz': assetId(10), sorrindo: assetId(9) } }],
    );
    const withAssets = createDoc(
      { ...doc.project, assets: { ...doc.project.assets, [assetId(10)]: imageEntry(assetId(10)) } },
      sectionFiles(doc),
    );
    // o retrato 61 × 61 (forma com imagem) e o sprite grande (imagem)
    expect(poseTargetOf(withAssets, 'k.s1', 'k.s1/5')?.mode).toBe('sprite');
    const r = run(withAssets, setPose, { slide: 'k.s1', object: 'k.s1/5', character: 'fulana', key: 'ep1/feliz' });
    const frame = obj(r.doc, 'k.s1', 'k.s1/5');
    expect(frame?.kind === 'shape' && frame.fill.type === 'image' && frame.fill.image.asset).toBe(assetId(10));
    const r2 = run(withAssets, setPose, { slide: 'k.s1', object: 'k.s1/4', character: 'fulana', key: null });
    const sprite = obj(r2.doc, 'k.s1', 'k.s1/4');
    expect(sprite?.kind === 'image' && sprite.image).toEqual({ asset: assetId(8) });
    expect(() => run(withAssets, setPose, { slide: 'k.s1', object: 'k.s1/6', character: 'fulana', key: null })).toThrow(
      /não é de um personagem/,
    );
  });

  it('expressão SEM a vaga de retrato à vista (3 × 4 sem ícone): pela fala, pela caixa e pelo nome', () => {
    const { doc, images } = vnWithCarla();
    // sem expressão e sem imagem padrão, o retrato some do palco (nada a selecionar ali)
    expect(shown(doc, 'cena.s3', 'layout:fala/4', 'hidden')).toBe(true);
    // a expressão vem pela FALA (o Formatar sem seleção) e por QUALQUER objeto do kit (caixa, fala, nome, ▶)
    const t = lineExpressionTarget(doc, 'cena.s3')!;
    expect(t.mode).toBe('portrait');
    expect(t.characters.map((c) => c.id)).toEqual(['carla']);
    expect(t.current(t.characters[0]!)).toEqual([null]);
    for (const slot of ['layout:fala/1', 'layout:fala/2', 'layout:fala/3', 'layout:fala/4', 'layout:fala/6'])
      expect(poseTargetOf(doc, 'cena.s3', slot)?.mode).toBe('portrait');
    // a faixa: as 12 (≤ QUICK_ALL_MAX), qualquer arco a um clique
    expect(quickImageKeys(t.characters[0]!, t.current(t.characters[0]!))).toHaveLength(12);
    const r = run(doc, setLineExpression, { slides: ['cena.s3'], expression: 'ato3/surpreso' });
    expect(paths(r.patches)).toEqual(['slides.cena.s3.line.expression']);
    const p = obj(r.doc, 'cena.s3', 'layout:fala/4');
    expect(p?.kind === 'image' && p.image.asset).toBe(images['ato3/surpreso']);
    expect(shown(r.doc, 'cena.s3', 'layout:fala/4', 'hidden')).toBeUndefined();
    expect(f5Problems(r.doc)).toEqual([]);
    undoes(doc, r.inverse, r.doc);
    // sem fala (passo de encenação) ou sem falante com imagens: nada
    expect(lineExpressionTarget(doc, 'cena.s4')).toBeNull();
    expect(lineExpressionTarget(doc, 'layout:fala')).toBeNull();
  });

  it('a imagem MOSTRADA marca a faixa (chave exata → padrão do arco → padrão); acima de 16, arco atual + um por arco', () => {
    const c = { icon: 'i', sprites: { ep2: 'a', 'ep2/bravo': 'b', feliz: 'c' } };
    expect(shownImageKey(c, 'ep2/bravo')).toBe('ep2/bravo');
    expect(shownImageKey(c, 'ep2/sono')).toBe('ep2');
    expect(shownImageKey(c, 'ep9/sono')).toBeNull();
    expect(shownImageKey(c, undefined)).toBeNull();
    // 4 arcos × 5 expressões + 1 sem arco + ícone = 22 > 16
    const sprites: Record<string, string> = { surpresa: 's' };
    for (const a of ['a1', 'a2', 'a3', 'a4'])
      for (const e of ['e1', 'e2', 'e3', 'e4', 'e5']) sprites[`${a}/${e}`] = `${a}${e}`;
    sprites['a3'] = 'a3-padrao';
    const big = { icon: 'i', sprites };
    const keys = quickImageKeys(big, ['a2/e3']);
    expect(keys).toEqual([null, 'surpresa', 'a1/e1', 'a2/e1', 'a2/e2', 'a2/e3', 'a2/e4', 'a2/e5', 'a3', 'a4/e1']);
    expect(quickImageKeys(big, [null])).toEqual([null, 'surpresa', 'a1/e1', 'a2/e1', 'a3', 'a4/e1']);
  });

  it('vaga de RETRATO do layout: a pose é a expressão da fala (`line.expression`)', () => {
    const doc = vnWithImages();
    const t = poseTargetOf(doc, 'cena.s3', 'layout:fala/4')!;
    expect(t.mode).toBe('portrait');
    // a fala diz "feliz", que a Ana só tem dentro de um arco: o retrato MOSTRA o padrão, e é ele que a faixa marca
    expect(doc.slides['cena.s3']!.line!.expression).toBe('feliz');
    expect(t.current(t.characters[0]!)).toEqual([null]);
    const r = run(doc, setPose, { slide: 'cena.s3', object: 'layout:fala/4', character: 'ana', key: 'ep1/triste' });
    expect(paths(r.patches)).toEqual(['slides.cena.s3.line.expression']);
    const p = obj(r.doc, 'cena.s3', 'layout:fala/4');
    expect(p?.kind === 'image' && p.image.asset).toBe(ANA_IMAGES['ep1/triste']);
    // a caixa do layout (kit da fala) também dá a expressão; Slide Mestre e objetos comuns: nada a oferecer
    expect(poseTargetOf(doc, 'cena.s3', 'layout:fala/1')?.mode).toBe('portrait');
    expect(poseTargetOf(doc, 'layout:fala', 'layout:fala/4')).toBeNull();
    expect(poseTargetOf(doc, 'cena.s3', 'cena.s1/4')).toBeNull();
  });
});

describe('excluir com falas: reatribuir ou virar narração', () => {
  it('sem escolha = recusa com quantas; reatribuir/narração na MESMA entrada, sem `speaker.missing`', () => {
    const doc = vnWithImages();
    const lines = linesOf(doc, 'ana');
    expect(lines.length).toBeGreaterThan(0);
    expect(() => run(doc, deleteCharacterWithLines, { id: 'ana' })).toThrow(/Ana fala em \d+ slides/);
    const r = run(doc, deleteCharacterWithLines, { id: 'ana', reassign: 'beto' });
    expect(r.doc.project.characters.map((c) => c.id)).toEqual(['beto']);
    for (const s of lines) expect(r.doc.slides[s]!.line!.speaker).toBe('beto');
    const missing = (d: EditorDoc) =>
      checkProjectIntegrity(d.project, sectionFiles(d)).filter((i) => /personagem inexistente/.test(i.message));
    expect(missing(r.doc)).toEqual([]);
    expect(f5Problems(r.doc)).toEqual([]);
    undoes(doc, r.inverse, r.doc);
    const n = run(doc, deleteCharacterWithLines, { id: 'ana', reassign: null });
    for (const s of lines) expect(n.doc.slides[s]!.line!.speaker).toBeUndefined();
    expect(missing(n.doc)).toEqual([]);
    expect(n.messages.join(' ')).toMatch(/viraram narração/);
    expect(() => run(doc, deleteCharacterWithLines, { id: 'ana', reassign: 'ana' })).toThrow(/OUTRO/);
  });
});

describe('criar personagem a partir da fala (imagens do projeto, 0 arquivo)', () => {
  it('kit "moldura": nome da etiqueta, cor do CONTORNO da moldura, retrato 61 × 61 de dentro (não o sprite grande)', () => {
    const doc = v0Doc([frameKitSlide('k.s1', 'Fulana', 'Bom dia.', assetId(8), assetId(9), '#01ADED')]);
    const p = proposeCharacter(doc, 'k.s1');
    expect(p).toMatchObject({ name: 'Fulana', color: '#01ADED', icon: assetId(8) });
    const r = run(doc, createCharacterFromLine, { slide: 'k.s1' });
    expect(r.doc.project.characters).toEqual([{ id: 'fulana', name: 'Fulana', color: '#01ADED', icon: assetId(8) }]);
    expect(Object.keys(r.doc.project.assets)).toEqual(Object.keys(doc.project.assets));
    expect(r.doc.slides).toBe(doc.slides);
    // de novo = recusa (já é personagem)
    expect(() => run(r.doc, createCharacterFromLine, { slide: 'k.s1' })).toThrow(/já é um personagem/);
    // a imagem SELECIONADA vale mais (o sprite grande)
    expect(proposeCharacter(doc, 'k.s1', ['k.s1/4']).icon).toBe(assetId(9));
  });

  it('kit "pílula": cor da caixa/aba, ícone ao lado da aba (não o cenário)', () => {
    const doc = v0Doc([pillKitSlide('k.s1', 'Ciclano', 'Oi!', assetId(11), '#385723')]);
    expect(proposeCharacter(doc, 'k.s1')).toMatchObject({ name: 'Ciclano', color: '#385723', icon: assetId(11) });
  });

  it('fala da F5 sem falante, com nome mostrado: o personagem novo passa a falar nela', () => {
    const doc = vnWithImages();
    const withName = run(doc, assignSpeaker, { slides: ['cena.s3'], character: null }).doc;
    const named = createDoc(
      withName.project,
      sectionFiles(withName).map((f) => ({
        ...f,
        slides: f.slides.map((s) => (s.id === 'cena.s3' ? { ...s, line: { ...s.line!, name: 'Dona Rosa' } } : s)),
      })),
    );
    const r = run(named, createCharacterFromLine, { slide: 'cena.s3' });
    const made = r.doc.project.characters.find((c) => c.name === 'Dona Rosa')!;
    expect(r.doc.slides['cena.s3']!.line).toMatchObject({ speaker: made.id });
    expect(r.doc.slides['cena.s3']!.line!.name).toBeUndefined();
    expect(f5Problems(r.doc)).toEqual([]);
  });
});

describe('Atualizar falas já escritas (Fala v0) e o limpar mídia', () => {
  it('renomear e recolorir não muda as etiquetas; "Atualizar" muda as falas dele (nome/cor de antes), não as dos outros', () => {
    const ana = { id: 'ana', name: 'Ana', color: '#D2486C' };
    const beto = { id: 'beto', name: 'Beto', color: '#2F6FDB' };
    const doc = v0Doc(
      [
        pillKitSlide('k.s1', 'Ana', 'Um.', assetId(7), '#D2486C'),
        pillKitSlide('k.s2', 'Beto', 'Dois.', assetId(7), '#2F6FDB'),
        pillKitSlide('k.s3', 'Ana', 'Três.', assetId(7), '#D2486C'),
      ],
      [ana, beto],
    );
    expect(v0LinesOf(doc, 'ana')).toEqual(['k.s1', 'k.s3']);
    const renamed = run(doc, updateCharacter, { id: 'ana', name: 'Ana Lúcia', color: '#AA00AA' }).doc;
    // sem o "antes", nem nome nem cor batem
    expect(v0LinesOf(renamed, 'ana')).toEqual([]);
    const from = { name: 'Ana', color: '#D2486C' };
    expect(staleV0Lines(renamed, 'ana', from)).toEqual(['k.s1', 'k.s3']);
    const r = run(renamed, refreshSpokenLines, { id: 'ana', from });
    expect(currentSpeakerOf(r.doc, 'k.s1')?.id).toBe('ana');
    const label = obj(r.doc, 'k.s3', 'k.s3/20') as ShapeObject;
    expect(label.text!.paragraphs[0]!.runs[0]!.text).toBe('Ana Lúcia');
    expect(label.fill).toEqual({ type: 'solid', color: '#AA00AA' });
    expect(r.doc.slides['k.s2']).toBe(renamed.slides['k.s2']);
    expect(r.messages.join(' ')).toMatch(/2 falas já escritas/);
    expect(staleV0Lines(r.doc, 'ana', from)).toEqual([]);
    // nada a mudar = nenhum patch (nenhuma entrada)
    expect(run(r.doc, refreshSpokenLines, { id: 'ana', from }).patches).toEqual([]);
    // falas da F5 nunca entram (o resolvedor já mostra o nome novo)
    const vn = run(vnWithImages(), updateCharacter, { id: 'ana', name: 'Aninha' }).doc;
    expect(v0LinesOf(vn, 'ana', { name: 'Ana' })).toEqual([]);
  });

  it('dois falantes da MESMA cor, um ainda sem personagem: "Atualizar" nunca toma a fala do outro (só nome; cor sem nome)', () => {
    const gray = '#808080';
    const ana = { id: 'ana', name: 'Ana', color: gray };
    const noLabel = pillKitSlide('k.s7', 'x', 'Sete.', assetId(7), gray);
    const doc = v0Doc(
      [
        pillKitSlide('k.s1', 'Ana', 'Um.', assetId(7), gray),
        pillKitSlide('k.s2', 'Teodoro', 'Dois.', assetId(7), gray), // Teodoro ainda não é personagem
        pillKitSlide('k.s3', 'Ana', 'Três.', assetId(7), gray),
        pillKitSlide('k.s4', '???', 'Quatro.', assetId(7), gray), // o nome escondido não é de ninguém
        pillKitSlide('k.s5', '', 'Cinco.', assetId(7), gray), // etiqueta vazia: de quem é? fica de fora
        pillKitSlide('k.s6', 'Ana', 'Seis.', assetId(7), '#2F6FDB'), // o nome dela com outra cor: é dela
        { ...noLabel, objects: noLabel.objects.filter((o) => o.id !== 'k.s7/20') }, // sem etiqueta: só a cor acha
      ],
      [ana],
    );
    expect(v0LinesOf(doc, 'ana')).toEqual(['k.s1', 'k.s3', 'k.s6', 'k.s7']);
    // sem renomear nada: "Atualizar" só acerta a fala dela de outra cor; Teodoro, "???" e a vazia ficam como estavam
    expect(staleV0Lines(doc, 'ana')).toEqual(['k.s6']);
    const r = run(doc, refreshSpokenLines, { id: 'ana' });
    for (const s of ['k.s2', 'k.s4', 'k.s5', 'k.s7']) expect(r.doc.slides[s]).toBe(doc.slides[s]);
    expect((obj(r.doc, 'k.s2', 'k.s2/20') as ShapeObject).text!.paragraphs[0]!.runs[0]!.text).toBe('Teodoro');
    expect(r.messages.join(' ')).toMatch(/1 fala já escrita mostra agora Ana/);
    // renomear Ana → Ana Lúcia: as falas com "Ana" — nunca a do Teodoro, a do "???" ou a vazia
    const renamed = run(doc, updateCharacter, { id: 'ana', name: 'Ana Lúcia' }).doc;
    const from = { name: 'Ana', color: gray };
    expect(staleV0Lines(renamed, 'ana', from)).toEqual(['k.s1', 'k.s3', 'k.s6']);
    const r2 = run(renamed, refreshSpokenLines, { id: 'ana', from });
    for (const s of ['k.s2', 'k.s4', 'k.s5']) expect(r2.doc.slides[s]).toBe(renamed.slides[s]);
    expect(r2.messages.join(' ')).toMatch(/3 falas já escritas mostram agora Ana Lúcia/);
    // e o Teodoro, criado da fala dele com a mesma cor, acha a dele (e a sem etiqueta da mesma cor — a ambiguidade
    // que sobra: só a cor; o Falante ali só mexe em cores)
    const teodoro = run(r2.doc, createCharacterFromLine, { slide: 'k.s2' }).doc;
    expect(v0LinesOf(teodoro, 'teodoro')).toEqual(['k.s2', 'k.s7']);
    expect(staleV0Lines(teodoro, 'teodoro')).toEqual([]);
  });

  it('"???" (nome escondido) não é nome: nada a criar a partir da fala, e o comando explica', () => {
    const doc = v0Doc([pillKitSlide('k.s1', '???', 'Quem sou eu?', assetId(11), '#385723')]);
    const p = proposeCharacter(doc, 'k.s1');
    expect(p).toMatchObject({ name: null, fromLabel: false, hiddenName: true });
    // nem com a etiqueta selecionada
    expect(proposeCharacter(doc, 'k.s1', ['k.s1/20']).name).toBeNull();
    expect(() => run(doc, createCharacterFromLine, { slide: 'k.s1' })).toThrow(/esconde o nome/);
    expect(() => run(doc, createCharacterFromLine, { slide: 'k.s1', name: ' ¿? ' })).toThrow(/esconde o nome/);
    for (const s of ['???', '¿?', '…', ' ?! ', '...']) expect(isHiddenName(s)).toBe(true);
    for (const s of ['Ana', 'Dr. X', '?Ana']) expect(isHiddenName(s)).toBe(false);
    // numa fala da F5 com `line.name` "???", sem falante: idem
    const vn = run(vnWithImages(), assignSpeaker, { slides: ['cena.s3'], character: null }).doc;
    const hidden = createDoc(
      vn.project,
      sectionFiles(vn).map((f) => ({
        ...f,
        slides: f.slides.map((s) => (s.id === 'cena.s3' ? { ...s, line: { ...s.line!, name: '???' } } : s)),
      })),
    );
    expect(proposeCharacter(hidden, 'cena.s3')).toMatchObject({ name: null, fromLabel: false, hiddenName: true });
  });

  it('"limpar mídia sem uso" nunca tira imagem de personagem (ícone e sprites que nenhum slide usa)', () => {
    const doc = vnWithImages();
    const unused = unusedAssets(doc) ?? [];
    for (const a of [...Object.values(ANA_IMAGES), BETO_ICON, BETO_SERIO]) expect(unused).not.toContain(a);
    const r = run(doc, removeUnusedAssets, {});
    for (const a of [...Object.values(ANA_IMAGES), BETO_ICON, BETO_SERIO])
      expect(r.doc.project.assets[a]).toBeDefined();
    // tirada do personagem (e de nenhum slide), a imagem passa a ser mídia sem uso
    const out = run(doc, setCharacterImages, { id: 'beto', set: { serio: null } }).doc;
    expect(unusedAssets(out)).toContain(BETO_SERIO);
  });
});

// ---------------------------------------------------------------------------
// Cópia do jogo com caixas de retrato (só com `local/`; nada dele no repositório)
// ---------------------------------------------------------------------------

/** O projeto real de `local/projects/<id>` em memória (cópia: nada é gravado). */
function localDoc(id: string): EditorDoc {
  const dir = join(LOCAL_PROJECTS, id);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

/**
 * A cópia tem as caixas de fala MARCADAS (`text.role: 'speaker'` — o importador marca desde a I01)? "Criar a partir
 * da fala" acha a etiqueta pelo papel; num instantâneo de antes da I01 (`VNBOBO_PROJECTS_DIR` antigo), sem
 * nenhuma etiqueta marcada, estes testes não têm o que medir (pulados, não vermelhos).
 */
function hasSpeakerRoles(id: string): boolean {
  const dir = join(LOCAL_PROJECTS, id);
  const file = join(dir, 'project.json');
  if (!existsSync(file)) return false;
  const project = JSON.parse(readFileSync(file, 'utf8')) as Project;
  return project.chapters.some((c) =>
    c.sections.some((s) => /"role":\s*"speaker"/.test(readFileSync(join(dir, s.file), 'utf8'))),
  );
}

const SALVE = join(LOCAL_PROJECTS, 'salve', 'project.json');

describe.skipIf(!existsSync(SALVE) || !hasSpeakerRoles('salve'))(
  'cópia do Salve (local/, skipIf; etiquetas marcadas pela I01): 3 personagens a partir das falas',
  () => {
    it('3 falantes diferentes → 3 personagens com o nome da etiqueta, a cor do contorno e o retrato do projeto; 0 arquivo', () => {
      void readdirSync;
      let doc = localDoc('salve');
      const assets0 = Object.keys(doc.project.assets).length;
      // os 3 falantes que mais falam (descobertos no projeto) e uma fala de cada
      const byName = new Map<string, string[]>();
      for (const s of Object.keys(doc.slides)) {
        const p = proposeCharacter(doc, s);
        if (p.name && p.icon && p.color) byName.set(p.name, [...(byName.get(p.name) ?? []), s]);
      }
      const top = [...byName.entries()]
        .filter(([n]) => !/^\?+$/.test(n))
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 3);
      expect(top).toHaveLength(3);
      const t0 = performance.now();
      for (const [name, slides] of top) {
        const slide = slides[0]!;
        const r = run(doc, createCharacterFromLine, { slide });
        doc = r.doc;
        const c = doc.project.characters.find((x) => x.name === name)!;
        expect(c).toBeDefined();
        // o retrato é uma imagem que JÁ estava no projeto, usada no próprio slide da fala, menor que a caixa
        expect(doc.project.assets[c.icon!]?.kind).toBe('image');
        const view = viewSlide(doc, slide)!;
        const users = view.objects.filter(
          (o) =>
            (o.kind === 'image' && o.image.asset === c.icon) ||
            (o.kind === 'shape' && o.fill.type === 'image' && o.fill.image.asset === c.icon),
        );
        expect(users.length).toBeGreaterThan(0);
        // a cor é o contorno de uma forma do kit
        expect(
          view.objects.some(
            (o) => o.kind === 'shape' && o.line?.fill.type === 'solid' && o.line.fill.color.slice(0, 7) === c.color,
          ),
        ).toBe(true);
      }
      const ms = performance.now() - t0;
      expect(doc.project.characters).toHaveLength(3);
      expect(Object.keys(doc.project.assets)).toHaveLength(assets0);
      // os retratos são DIFERENTES (um por falante)
      expect(new Set(doc.project.characters.map((c) => c.icon)).size).toBe(3);
      console.log(`[V04] Salve (cópia): 3 personagens a partir das falas em ${ms.toFixed(1)} ms, 0 arquivo importado`);
    });
  },
);

const JANTAR = join(LOCAL_PROJECTS, 'jantar', 'project.json');

describe.skipIf(!existsSync(JANTAR) || !hasSpeakerRoles('jantar'))(
  'cópia do JANTAR (local/, skipIf; etiquetas marcadas pela I01): o personagem que sai de cada fala',
  () => {
    it('a cor e o ícone propostos são os MESMOS em todas as falas de um falante (a cor por personagem do jogo)', () => {
      const doc = localDoc('jantar');
      const t0 = performance.now();
      const byName = new Map<string, { colors: Map<string, number>; icons: Map<string, number>; n: number }>();
      let proposed = 0;
      for (const s of Object.keys(doc.slides)) {
        const p = proposeCharacter(doc, s);
        if (!p.name || !p.fromLabel || /^\?+$/.test(p.name)) continue;
        proposed++;
        const e = byName.get(p.name) ?? { colors: new Map(), icons: new Map(), n: 0 };
        e.n++;
        if (p.color) e.colors.set(p.color, (e.colors.get(p.color) ?? 0) + 1);
        if (p.icon) e.icons.set(p.icon, (e.icons.get(p.icon) ?? 0) + 1);
        byName.set(p.name, e);
      }
      const ms = performance.now() - t0;
      const top = [...byName.values()].sort((a, b) => b.n - a.n).slice(0, 6);
      let consistent = 0;
      let total = 0;
      for (const e of top) {
        const best = Math.max(0, ...e.colors.values());
        consistent += best;
        total += e.n;
        // a cor mais comum de cada um é a de (quase) todas as falas dele
        expect(best / e.n).toBeGreaterThanOrEqual(0.95);
        expect(e.icons.size).toBeGreaterThan(0);
      }
      // e as cores são diferentes entre os falantes (não é a cor da caixa de todos)
      const colors = top.map((e) => [...e.colors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]);
      expect(new Set(colors).size).toBeGreaterThanOrEqual(4);
      console.log(
        `[V04] JANTAR (cópia): ${proposed} falas com etiqueta, ${byName.size} falantes; os 6 que mais falam: ` +
          `${((consistent / total) * 100).toFixed(1)} % das falas com a cor mais comum de cada um, ${new Set(colors).size} cores; ${ms.toFixed(0)} ms`,
      );
    });

    it('"Atualizar falas já escritas" sem renomear nada nunca toma a fala de outro falante (os 10 que mais falam)', () => {
      let doc = localDoc('jantar');
      const label = (d: EditorDoc, s: string): string => {
        for (const id of speechPartsOf(d, s).speaker) {
          const o = readObject(d, s, id);
          if (o?.kind === 'shape' && o.text)
            return (o.text as TextBody).paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join(' ');
        }
        return '';
      };
      const byName = new Map<string, string[]>();
      for (const s of orderedSlideIds(doc.project)) {
        const p = proposeCharacter(doc, s);
        if (p.name && p.fromLabel) byName.set(p.name, [...(byName.get(p.name) ?? []), s]);
      }
      const top = [...byName.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 10);
      for (const [, slides] of top) doc = run(doc, createCharacterFromLine, { slide: slides[0]! }).doc;
      expect(doc.project.characters).toHaveLength(top.length);
      let own = 0;
      let foreign = 0;
      let rewritten = 0;
      for (const c of doc.project.characters) {
        for (const s of v0LinesOf(doc, c.id)) {
          const shownName = label(doc, s).trim();
          if (shownName && nameKey(shownName) !== nameKey(c.name)) foreign++;
          else own++;
        }
        const r = run(doc, refreshSpokenLines, { id: c.id });
        for (const s of new Set(r.patches.filter((p) => p.path[0] === 'slides').map((p) => String(p.path[1])))) {
          rewritten++;
          expect(nameKey(label(doc, s).trim())).toBe(nameKey(c.name));
        }
      }
      expect(foreign).toBe(0);
      console.log(
        `[V04] JANTAR (cópia): ${top.length} personagens criados das falas; "Atualizar" sem renomear acha ${own} falas deles, ` +
          `0 de outros falantes; ${rewritten} acertadas (todas com o nome dele)`,
      );
    });
  },
);
