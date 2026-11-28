// @vitest-environment node
/**
 * E08 — comandos de INSERIR (`doc/commands/insert.ts`), puros: formas com os padrões do Office,
 * linhas (espelhos pelo sentido do arrasto), caixa de texto (Calibri + a substituta livre no MESMO
 * comando), Forma Livre (`custom`), imagem (mesmo hash = um asset; tamanho natural limitado ao
 * slide) e áudio (ícone oculto parado + "Iniciar"). Depois de cada comando: projeto e seções válidos
 * + integridade; desfazer devolve o documento igual.
 */
import type { AssetEntry, ImageObject, MediaObject, ShapeObject } from '@vnbobo/format';
import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import {
  AUDIO_ICON_PT,
  dragBox,
  emptyTextBoxBody,
  freeformShape,
  insertAudio,
  insertImage,
  insertShape,
  lineBox,
  mediaStartOf,
  naturalImageBox,
  OFFICE_DEFAULTS,
  simplifyPolyline,
} from '../src/doc/commands/insert.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { childrenOf, readObject } from '../src/doc/slide-view.ts';
import { AUDIO, docProblems, IMG, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

// um gerador só por arquivo: comandos encadeados nunca repetem um ID (como no store)
const ulid = seqUlid();
const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) {
  const r = runCommand(doc, cmd, args, ctx());
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const PNG: AssetEntry = {
  kind: 'image',
  mime: 'image/png',
  file: 'assets/1111222233334444.png',
  bytes: 1234,
  w: 1920,
  h: 1080,
  hasAlpha: true,
  originalName: 'cenario.png',
  origin: [{ file: 'cenario.png' }],
};

const MP3: AssetEntry = {
  kind: 'audio',
  mime: 'audio/mpeg',
  file: 'assets/5555666677778888.mp3',
  bytes: 5000,
  durationMs: 3000,
  originalName: 'Tema da Floresta.mp3',
  origin: [{ file: 'Tema da Floresta.mp3' }],
};

describe('formas, linhas e caixa de texto', () => {
  it('forma: padrões do Office, por cima de tudo, nome do PowerPoint e selecionada', () => {
    const doc = syntheticDoc();
    const r = run(doc, insertShape, {
      slide: 'a.s2',
      geometry: { preset: 'roundRect' },
      box: { x: 100, y: 50, w: 200, h: 80 },
      baseName: 'Retângulo: Cantos Arredondados',
    });
    const top = childrenOf(r.doc, 'a.s2', null);
    const o = top.at(-1) as ShapeObject;
    expect(r.selection).toEqual({ slide: 'a.s2', slides: ['a.s2'], objects: [o.id] });
    expect(o.id).toMatch(/^a\.s2\/[0-9A-Z]{26}$/);
    expect(o).toMatchObject({
      kind: 'shape',
      name: 'Retângulo: Cantos Arredondados 2',
      x: 100,
      y: 50,
      w: 200,
      h: 80,
      geometry: { preset: 'roundRect' },
      fill: { type: 'solid', color: OFFICE_DEFAULTS.fill },
      line: { width: 1, fill: { type: 'solid', color: OFFICE_DEFAULTS.line } },
    });
    expect(o.text).toBeUndefined();
    // o 2º nome no mesmo slide não repete
    const r2 = run(r.doc, insertShape, {
      slide: 'a.s2',
      geometry: { preset: 'roundRect' },
      box: { x: 0, y: 0, w: 10, h: 10 },
      baseName: 'Retângulo: Cantos Arredondados',
    });
    expect((childrenOf(r2.doc, 'a.s2', null).at(-1) as ShapeObject).name).toBe('Retângulo: Cantos Arredondados 3');
  });

  it('linha: só contorno, espelhos pelo sentido do arrasto; seta = ponta no fim', () => {
    const doc = syntheticDoc();
    const { box, flipH, flipV } = lineBox({ x: 300, y: 100 }, { x: 100, y: 200 });
    expect({ box, flipH, flipV }).toEqual({ box: { x: 100, y: 100, w: 200, h: 100 }, flipH: true, flipV: false });
    const r = run(doc, insertShape, { slide: 'a.s2', geometry: { preset: 'line' }, box, flipH, style: 'line' });
    const o = childrenOf(r.doc, 'a.s2', null).at(-1) as ShapeObject;
    expect(o).toMatchObject({
      flipH: true,
      fill: { type: 'none' },
      line: { width: OFFICE_DEFAULTS.connectorWidth, fill: { type: 'solid', color: OFFICE_DEFAULTS.connector } },
    });
    expect(o.flipV).toBeUndefined();
    const r2 = run(doc, insertShape, {
      slide: 'a.s2',
      geometry: { preset: 'straightConnector1' },
      box: { x: 0, y: 0, w: 100, h: 0 },
      style: 'arrow',
    });
    expect((childrenOf(r2.doc, 'a.s2', null).at(-1) as ShapeObject).line?.tail).toEqual({ type: 'triangle' });
    // Shift = passos de 45°
    const snapped = lineBox({ x: 0, y: 0 }, { x: 100, y: 10 }, true);
    expect(snapped.box.h).toBe(0);
    expect(snapped.box.w).toBeCloseTo(Math.hypot(100, 10), 2);
  });

  it('caixa de texto: sem preenchimento/contorno, Calibri 18 preta, autoajuste da forma; a substituta livre entra junto', () => {
    const doc = syntheticDoc();
    expect(doc.project.fonts.substitutions['Calibri']).toBeUndefined();
    const r = run(doc, insertShape, {
      slide: 'a.s2',
      geometry: { preset: 'rect' },
      box: { x: 10, y: 10, w: 240, h: 30 },
      style: 'textbox',
    });
    const o = childrenOf(r.doc, 'a.s2', null).at(-1) as ShapeObject;
    expect(o.name).toBe('CaixaDeTexto 2');
    expect(o.fill).toEqual({ type: 'none' });
    expect(o.line).toBeUndefined();
    expect(o.text).toEqual(emptyTextBoxBody());
    expect(o.text?.paragraphs[0]?.endStyle).toEqual({ font: 'Calibri', size: 18, color: '#000000' });
    expect(r.doc.project.fonts.substitutions['Calibri']).toEqual({ family: 'Carlito', metricCompatible: true });
  });

  it('arrastar: caixa normalizada; Shift = quadrado; Ctrl = a partir do centro', () => {
    expect(dragBox({ x: 100, y: 100 }, { x: 40, y: 160 })).toEqual({ x: 40, y: 100, w: 60, h: 60 });
    expect(dragBox({ x: 0, y: 0 }, { x: 50, y: 20 }, { square: true })).toEqual({ x: 0, y: 0, w: 50, h: 50 });
    expect(dragBox({ x: 100, y: 100 }, { x: 130, y: 110 }, { fromCenter: true })).toEqual({
      x: 70,
      y: 90,
      w: 60,
      h: 20,
    });
  });

  it('Forma Livre: caixa dos pontos, caminho no espaço da caixa; fechada preenche, aberta é só contorno', () => {
    const pts = [
      { x: 100, y: 100 },
      { x: 150, y: 100.2 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
      { x: 100, y: 200 },
    ];
    // o ponto quase reto some na simplificação
    expect(simplifyPolyline(pts, 0.75)).toHaveLength(4);
    const closed = freeformShape(pts, true)!;
    expect(closed.box).toEqual({ x: 100, y: 100, w: 100, h: 100 });
    expect(closed.geometry.custom.paths[0]).toEqual({
      w: 100,
      h: 100,
      commands: [['M', 0, 0], ['L', 100, 0], ['L', 100, 100], ['L', 0, 100], ['Z']],
    });
    const doc = syntheticDoc();
    const r = run(doc, insertShape, { slide: 'a.s2', ...closed, baseName: 'Forma Livre: Forma' });
    const o = childrenOf(r.doc, 'a.s2', null).at(-1) as ShapeObject;
    expect(o.fill).toEqual({ type: 'solid', color: OFFICE_DEFAULTS.fill });
    const open = freeformShape(pts.slice(0, 4), false)!;
    expect(open.geometry.custom.paths[0]?.fill).toBe('none');
    const r2 = run(doc, insertShape, { slide: 'a.s2', ...open, baseName: 'Forma Livre: Rabisco' });
    const o2 = childrenOf(r2.doc, 'a.s2', null).at(-1) as ShapeObject;
    expect(o2.fill).toEqual({ type: 'none' });
    expect(o2.line?.width).toBe(OFFICE_DEFAULTS.connectorWidth);
    // reta horizontal: o caminho tem altura mínima 1 (> 0, FORMATO §6)
    const flat = freeformShape(
      [
        { x: 0, y: 0 },
        { x: 50, y: 0 },
      ],
      false,
    )!;
    expect(flat.geometry.custom.paths[0]?.h).toBe(1);
    expect(freeformShape([{ x: 1, y: 1 }], true)).toBeNull();
  });

  it('seção ainda carregando: recusa sem mexer em nada', () => {
    const doc = syntheticDoc();
    const half = { ...doc, slides: { ...doc.slides }, loaded: { ...doc.loaded } };
    delete (half.slides as Record<string, unknown>)['a.s2'];
    delete (half.loaded as Record<string, unknown>)['a/inicio'];
    expect(() =>
      runCommand(
        half,
        insertShape,
        { slide: 'a.s2', geometry: { preset: 'rect' }, box: { x: 0, y: 0, w: 1, h: 1 } },
        ctx(),
      ),
    ).toThrow(/carregando/);
  });
});

describe('imagens', () => {
  it('tamanho natural (px × 72 / 96), reduzido para caber no slide e centrado', () => {
    expect(naturalImageBox({ w: 192, h: 96 }, { w: 960, h: 540 })).toEqual({ x: 408, y: 234, w: 144, h: 72 });
    // 1920×1080 px = 1440×810 pt → cabe em 960×540
    expect(naturalImageBox({ w: 1920, h: 1080 }, { w: 960, h: 540 })).toEqual({ x: 0, y: 0, w: 960, h: 540 });
    // dpi do arquivo
    expect(naturalImageBox({ w: 300, h: 300, dpi: { x: 300, y: 300 } }, { w: 960, h: 540 }).w).toBe(72);
    // soltar perto da borda: fica dentro do slide
    expect(naturalImageBox({ w: 192, h: 96 }, { w: 960, h: 540 }, { x: 950, y: 5 })).toEqual({
      x: 816,
      y: 0,
      w: 144,
      h: 72,
    });
  });

  it('inserir a MESMA imagem duas vezes = UM asset (as origens somam); objetos independentes', () => {
    const doc = syntheticDoc();
    const n0 = Object.keys(doc.project.assets).length;
    const r1 = run(doc, insertImage, { slide: 'a.s2', asset: '1111222233334444', entry: PNG });
    const again = { ...PNG, originalName: 'copia.png', origin: [{ file: 'copia.png' }] };
    const r2 = run(r1.doc, insertImage, { slide: 'a.s5', asset: '1111222233334444', entry: again });
    expect(Object.keys(r2.doc.project.assets)).toHaveLength(n0 + 1);
    expect(r2.doc.project.assets['1111222233334444']?.origin).toEqual([{ file: 'cenario.png' }, { file: 'copia.png' }]);
    const a = childrenOf(r2.doc, 'a.s2', null).at(-1) as ImageObject;
    const b = childrenOf(r2.doc, 'a.s5', null).at(-1) as ImageObject;
    expect(a.image).toEqual({ asset: '1111222233334444' });
    expect(b.image).toEqual({ asset: '1111222233334444' });
    expect(a.id).not.toBe(b.id);
    expect(a).toMatchObject({ name: 'Imagem 2', x: 0, y: 0, w: 960, h: 540 });
    // inserir de novo a mesma origem não muda o manifesto (só o objeto)
    const r3 = run(r2.doc, insertImage, { slide: 'a.s2', asset: '1111222233334444', entry: PNG });
    expect(r3.doc.project.assets).toBe(r2.doc.project.assets);
  });

  it('imagem já do projeto, texto alternativo, ponto de soltar; recusa áudio como imagem', () => {
    const doc = syntheticDoc();
    const r = run(doc, insertImage, { slide: 'a.s2', asset: IMG, at: { x: 100, y: 100 }, alt: '  Foto  ' });
    const o = readObject(r.doc, 'a.s2', r.selection!.objects[0]!) as ImageObject;
    expect(o).toMatchObject({ alt: 'Foto', x: 96.25, y: 96.25, w: 7.5, h: 7.5 });
    expect(() => runCommand(doc, insertImage, { slide: 'a.s2', asset: AUDIO }, ctx())).toThrow(/imagem/);
    expect(() => runCommand(doc, insertImage, { slide: 'a.s2', asset: 'ffffffffffffffff' }, ctx())).toThrow(/não está/);
  });
});

describe('áudio', () => {
  it('objeto media (ícone de 36 pt, oculto parado) + "Reproduzir" automático no início do slide', () => {
    const doc = syntheticDoc();
    const r = run(doc, insertAudio, { slide: 'a.s2', asset: '5555666677778888', entry: MP3 });
    const id = r.selection!.objects[0]!;
    const o = readObject(r.doc, 'a.s2', id) as MediaObject;
    expect(o).toMatchObject({
      kind: 'media',
      name: 'Áudio 2',
      w: AUDIO_ICON_PT,
      h: AUDIO_ICON_PT,
      media: { asset: '5555666677778888', type: 'audio', hideWhenStopped: true },
    });
    const s = r.doc.slides['a.s2']!;
    expect(mediaStartOf(s, id)).toBe('auto');
    expect(s.timeline?.main[0]).toEqual({
      trigger: 'auto',
      effects: [
        {
          target: { object: id },
          class: 'media',
          presetId: 1,
          start: 'with',
          delay: 0,
          behaviors: [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur: 1, fill: 'hold' }],
        },
      ],
    });
  });

  it('"Ao Ser Clicado" = sequência interativa do próprio ícone; "nenhum" = sem efeito', () => {
    const doc = syntheticDoc();
    const r = run(doc, insertAudio, { slide: 'a.s2', asset: AUDIO, start: 'click' });
    const id = r.selection!.objects[0]!;
    const tl = r.doc.slides['a.s2']!.timeline!;
    expect(tl.main).toEqual([]);
    expect(tl.interactive?.[0]?.trigger).toBe(id);
    expect(tl.interactive?.[0]?.groups[0]?.effects[0]?.behaviors[0]).toMatchObject({ cmd: 'togglePause' });
    const r2 = run(doc, insertAudio, { slide: 'a.s2', asset: AUDIO, start: 'none' });
    expect(r2.doc.slides['a.s2']!.timeline).toBeUndefined();
    expect(() => runCommand(doc, insertAudio, { slide: 'a.s2', asset: IMG }, ctx())).toThrow(/áudio/);
  });

  it('no slide com animações automáticas, o "Reproduzir" entra no 1º grupo automático', () => {
    const doc = syntheticDoc();
    // o slide-vitrine começa com um grupo "click": um grupo automático novo vai à frente
    const r = run(doc, insertAudio, { slide: 'a.s1', asset: AUDIO, at: { x: 0, y: 0 } });
    const main = r.doc.slides['a.s1']!.timeline!.main;
    expect(main[0]?.trigger).toBe('auto');
    expect(main).toHaveLength(doc.slides['a.s1']!.timeline!.main.length + 1);
    const o = readObject(r.doc, 'a.s1', r.selection!.objects[0]!) as MediaObject;
    expect([o.x, o.y]).toEqual([0, 0]); // dentro do slide
  });
});

describe('catálogo da galeria Formas', () => {
  it('as categorias do PowerPoint, nomes únicos, presets que a geometria conhece e ícone para cada um', async () => {
    const { SHAPE_CATEGORIES, shapeIconPaths, shapeName } = await import('../src/insert/shapes.ts');
    const { hasPreset, GAME_PRESETS } = await import('@vnbobo/geometry');
    expect(SHAPE_CATEGORIES.map((c) => c.title)).toEqual([
      'Linhas',
      'Retângulos',
      'Formas Básicas',
      'Setas Largas',
      'Formas de Equação',
      'Fluxograma',
      'Estrelas e Faixas',
      'Textos Explicativos',
      'Botões de Ação',
    ]);
    const all = SHAPE_CATEGORIES.flatMap((c) => c.shapes);
    expect(all.length).toBeGreaterThan(150);
    expect(new Set(all.map((s) => s.name)).size).toBe(all.length);
    for (const s of all) {
      if (!s.draw) expect(hasPreset(s.preset), s.preset).toBe(true);
      const paths = shapeIconPaths(s);
      expect(paths.length, s.name).toBeGreaterThan(0);
      for (const p of paths) expect(p.d).toMatch(/^M/);
    }
    // os presets usados nos 3 jogos têm nome em português na galeria (exceto conectores internos)
    const missing = GAME_PRESETS.filter((p) => shapeName(p) === p && p !== 'bentConnector2');
    expect(missing).toEqual([]);
  });
});
