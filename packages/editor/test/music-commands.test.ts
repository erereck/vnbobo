// @vitest-environment node
/**
 * E08 — comandos de MÚSICA (`doc/commands/music.ts`), puros: faixas do projeto, Música do Slide
 * (continuar/silêncio/faixa), **Reproduzir em Segundo Plano** (o `bgm` EXPLÍCITO em toda a faixa de
 * slides, ocultos inclusive, parada no seguinte, o áudio saindo do slide — UMA entrada), opções e
 * "Iniciar" do áudio que fica. Cada comando: válido + integridade; desfazer devolve igual.
 * (Tocar de verdade no runtime: `music-runtime.test.ts`.)
 */
import type { AssetEntry, MediaObject, Slide } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import { insertAudio, mediaStartOf } from '../src/doc/commands/insert.ts';
import {
  addTrack,
  chapterSlides,
  playInBackground,
  removeTrack,
  setMediaOptions,
  setMediaStart,
  setSlideMusic,
  slideMusicOf,
  titleFromFile,
  trackRanges,
  trackUsage,
  uniqueTrackId,
  updateTrack,
} from '../src/doc/commands/music.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION, type Selection } from '../src/doc/selection.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { AUDIO, docProblems, IMG, syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();
const ctx = (selection: Selection = EMPTY_SELECTION): CommandContext => ({ selection, newUlid: ulid, now: 0 });

function run<A>(doc: EditorDoc, cmd: DocCommand<A>, args: A, selection?: Selection) {
  const r = runCommand(doc, cmd, args, ctx(selection));
  expect(docProblems(r.doc)).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

const OGG: AssetEntry = {
  kind: 'audio',
  mime: 'audio/ogg',
  file: 'assets/0a0a0a0a0a0a0a0a.ogg',
  bytes: 999,
  durationMs: 60_000,
  originalName: 'Floresta Calma.ogg',
  origin: [{ file: 'Floresta Calma.ogg' }],
};

/** Projeto sintético + um capítulo longo (c.s1..c.s12, o c.s5 oculto) para as faixas de slides. */
function longDoc(): EditorDoc {
  const base = syntheticDoc();
  return produce(base, (d) => {
    const ids = Array.from({ length: 12 }, (_, i) => `c.s${i + 1}`);
    d.project.chapters.push({
      id: 'c',
      title: 'Capítulo C',
      start: 'c.s1',
      sections: [
        { id: 'um', title: 'Um', file: 'chapters/c/um.json', slides: ids.slice(0, 6), hidden: ['c.s5'] },
        { id: 'dois', title: 'Dois', file: 'chapters/c/dois.json', slides: ids.slice(6) },
      ],
    });
    for (const id of ids) {
      d.slides[id] = {
        id,
        hidden: id === 'c.s5',
        background: { type: 'solid', color: '#FFFFFF' },
        objects: [],
        advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
      } satisfies Slide;
    }
    d.loaded['c/um'] = true;
    d.loaded['c/dois'] = true;
  });
}

describe('faixas do projeto (Jogo › Músicas)', () => {
  it('ID e título a partir do nome do arquivo, sem repetir', () => {
    const doc = syntheticDoc();
    expect(uniqueTrackId(doc.project, 'Floresta Calma.ogg')).toBe('floresta-calma');
    expect(uniqueTrackId(doc.project, 'Tema.mp3')).toBe('tema-2'); // 'tema' já existe
    expect(titleFromFile('Floresta Calma.ogg')).toBe('Floresta Calma');
  });

  it('adicionar (com o asset novo), alterar título/volume/repetir e excluir só SEM uso', () => {
    const doc = syntheticDoc();
    const r = run(doc, addTrack, { id: 'floresta-calma', asset: '0a0a0a0a0a0a0a0a', entry: OGG, title: 'Floresta' });
    expect(r.doc.project.tracks.at(-1)).toEqual({ id: 'floresta-calma', asset: '0a0a0a0a0a0a0a0a', title: 'Floresta' });
    expect(r.doc.project.assets['0a0a0a0a0a0a0a0a']).toEqual(OGG);
    const r2 = run(r.doc, updateTrack, { id: 'floresta-calma', volume: 0.5, loop: false, title: '' });
    expect(r2.doc.project.tracks.at(-1)).toEqual({
      id: 'floresta-calma',
      asset: '0a0a0a0a0a0a0a0a',
      volume: 0.5,
      loop: false,
    });
    const r3 = run(r2.doc, updateTrack, { id: 'floresta-calma', volume: 1, loop: true });
    expect(r3.doc.project.tracks.at(-1)).toEqual({ id: 'floresta-calma', asset: '0a0a0a0a0a0a0a0a' });
    const r4 = run(r3.doc, removeTrack, { id: 'floresta-calma' });
    expect(r4.doc.project.tracks.map((t) => t.id)).toEqual(['tema']);
    // 'tema' toca no slide de fala: recusa e diz onde
    expect(() => runCommand(r4.doc, removeTrack, { id: 'tema' }, ctx())).toThrow(/1 slide/);
    expect(() => runCommand(doc, addTrack, { id: 'x', asset: IMG }, ctx())).toThrow(/áudio/);
    expect(() => runCommand(doc, addTrack, { id: 'tema', asset: AUDIO }, ctx())).toThrow(/Já existe/);
  });
});

describe('Música do Slide', () => {
  it('continuar (sem bgm) / silêncio (null) / faixa — nos slides selecionados', () => {
    const doc = syntheticDoc();
    const sel = { slide: 'a.s2', slides: ['a.s2', 'a.s4'], objects: [] };
    const r = run(doc, setSlideMusic, { music: { track: 'tema', volume: 0.5 } }, sel);
    expect(r.doc.slides['a.s2']?.bgm).toEqual({ track: 'tema', volume: 0.5 });
    expect(r.doc.slides['a.s4']?.bgm).toEqual({ track: 'tema', volume: 0.5 });
    const r2 = run(r.doc, setSlideMusic, { slides: ['a.s2'], music: 'silence' });
    expect(r2.doc.slides['a.s2']?.bgm).toBeNull();
    expect(slideMusicOf(r2.doc.slides['a.s2'])).toBe('silence');
    const r3 = run(r2.doc, setSlideMusic, { slides: ['a.s2'], music: 'continue' });
    expect('bgm' in r3.doc.slides['a.s2']!).toBe(false);
    expect(slideMusicOf(r3.doc.slides['a.s4'])).toEqual({ track: 'tema', volume: 0.5 });
    expect(() => runCommand(doc, setSlideMusic, { slides: ['a.s2'], music: { track: 'nada' } }, ctx())).toThrow(
      /não existe/,
    );
  });
});

describe('Reproduzir em Segundo Plano', () => {
  it('do slide 3 ao 9: bgm EXPLÍCITO em 3..9 (o oculto também), null no 10, o áudio sai — uma entrada', () => {
    const doc = longDoc();
    const ins = run(doc, insertAudio, { slide: 'c.s3', asset: '0a0a0a0a0a0a0a0a', entry: OGG });
    const media = ins.selection!.objects[0]!;
    const r = run(ins.doc, playInBackground, { slide: 'c.s3', media, until: 'c.s9' });
    const ids = chapterSlides(r.doc.project, 'c');
    const bgm = ids.map((id) => r.doc.slides[id]?.bgm);
    expect(bgm).toEqual([
      undefined,
      undefined,
      ...Array.from({ length: 7 }, () => ({ track: 'floresta-calma' })),
      null,
      undefined,
      undefined,
    ]);
    expect(r.doc.project.tracks.at(-1)).toEqual({
      id: 'floresta-calma',
      asset: '0a0a0a0a0a0a0a0a',
      title: 'Floresta Calma',
    });
    expect(readObject(r.doc, 'c.s3', media)).toBeNull();
    // o efeito "Reproduzir" do áudio saiu junto
    expect(r.doc.slides['c.s3']?.timeline).toBeUndefined();
    expect(trackRanges(r.doc, 'floresta-calma')).toEqual([
      { chapter: 'c', from: 'c.s3', to: 'c.s9', fromNumber: 3, toNumber: 9, count: 7 },
    ]);
    expect(trackUsage(r.doc, 'floresta-calma')).toEqual({ slides: 7, actions: 0 });
  });

  it('o mesmo áudio de novo reaproveita a faixa; volume do áudio vai para a faixa nova ou para o bgm', () => {
    const doc = longDoc();
    const ins = run(doc, insertAudio, { slide: 'c.s1', asset: '0a0a0a0a0a0a0a0a', entry: OGG });
    const m1 = ins.selection!.objects[0]!;
    const quiet = run(ins.doc, setMediaOptions, { slide: 'c.s1', ids: [m1], volume: 0.5 });
    const r1 = run(quiet.doc, playInBackground, { slide: 'c.s1', media: m1, until: 'c.s2', stopAfter: false });
    expect(r1.doc.project.tracks.at(-1)?.volume).toBe(0.5);
    expect(r1.doc.slides['c.s3']?.bgm).toBeUndefined();
    const ins2 = run(r1.doc, insertAudio, { slide: 'c.s10', asset: '0a0a0a0a0a0a0a0a' });
    const r2 = run(ins2.doc, playInBackground, { slide: 'c.s10', media: ins2.selection!.objects[0]!, until: 'c.s12' });
    expect(r2.doc.project.tracks.filter((t) => t.asset === '0a0a0a0a0a0a0a0a')).toHaveLength(1);
    // áudio no volume padrão: toca no volume da faixa (Jogo › Músicas manda)
    expect(r2.doc.slides['c.s10']?.bgm).toEqual({ track: 'floresta-calma' });
    expect(trackRanges(r2.doc, 'floresta-calma').map((x) => [x.from, x.to])).toEqual([
      ['c.s1', 'c.s2'],
      ['c.s10', 'c.s12'],
    ]);
    // áudio a 25 % com a faixa a 50 %: o bgm leva a diferença (volume efetivo = faixa × bgm)
    const ins3 = run(r2.doc, insertAudio, { slide: 'c.s6', asset: '0a0a0a0a0a0a0a0a' });
    const m3 = ins3.selection!.objects[0]!;
    const q3 = run(ins3.doc, setMediaOptions, { slide: 'c.s6', ids: [m3], volume: 0.25 });
    const r3 = run(q3.doc, playInBackground, { slide: 'c.s6', media: m3, until: 'c.s6' });
    expect(r3.doc.slides['c.s6']?.bgm).toEqual({ track: 'floresta-calma', volume: 0.5 });
  });

  it('slides que tinham outra música: troca e avisa; slide seguinte com música própria não é tocado', () => {
    const doc = produce(longDoc(), (d) => {
      (d.slides['c.s4'] as Slide).bgm = { track: 'tema' };
      (d.slides['c.s6'] as Slide).bgm = { track: 'tema' };
    });
    const r = run(doc, playInBackground, { slide: 'c.s3', until: 'c.s5', asset: '0a0a0a0a0a0a0a0a', entry: OGG });
    expect(r.messages[0]).toMatch(/1 slide/);
    expect(r.doc.slides['c.s6']?.bgm).toEqual({ track: 'tema' });
  });

  it('recusa: outro capítulo, slide ANTES, objeto que não é áudio', () => {
    const doc = longDoc();
    expect(() => runCommand(doc, playInBackground, { slide: 'c.s3', until: 'a.s2', asset: AUDIO }, ctx())).toThrow(
      /mesmo capítulo/,
    );
    expect(() => runCommand(doc, playInBackground, { slide: 'c.s3', until: 'c.s2', asset: AUDIO }, ctx())).toThrow(
      /DEPOIS/,
    );
    expect(() => runCommand(doc, playInBackground, { slide: 'a.s1', until: 'a.s2', media: 'a.s1/12' }, ctx())).toThrow(
      /áudio/,
    );
  });
});

describe('opções e "Iniciar" do áudio que fica no slide', () => {
  it('volume, repetir, tocar entre slides, ocultar parado (padrões fora do JSON)', () => {
    const doc = syntheticDoc();
    const r = run(doc, setMediaOptions, {
      slide: 'a.s1',
      ids: ['a.s1/13'],
      volume: 0.25,
      loop: true,
      playAcrossSlides: 999,
      hideWhenStopped: true,
    });
    expect((readObject(r.doc, 'a.s1', 'a.s1/13') as MediaObject).media).toEqual({
      asset: AUDIO,
      type: 'audio',
      volume: 0.25,
      loop: true,
      playAcrossSlides: 999,
      hideWhenStopped: true,
    });
    const r2 = run(r.doc, setMediaOptions, {
      slide: 'a.s1',
      ids: ['a.s1/13'],
      volume: 1,
      loop: false,
      playAcrossSlides: 1,
      hideWhenStopped: false,
    });
    expect((readObject(r2.doc, 'a.s1', 'a.s1/13') as MediaObject).media).toEqual({ asset: AUDIO, type: 'audio' });
  });

  it('Automaticamente / Ao Ser Clicado (num slide de fala marca ui e avisa) / nenhum', () => {
    const doc = longDoc();
    const ins = run(doc, insertAudio, { slide: 'c.s1', asset: AUDIO, start: 'none' });
    const id = ins.selection!.objects[0]!;
    const r = run(ins.doc, setMediaStart, { slide: 'c.s1', id, start: 'auto' });
    expect(mediaStartOf(r.doc.slides['c.s1'], id)).toBe('auto');
    const r2 = run(r.doc, setMediaStart, { slide: 'c.s1', id, start: 'click' });
    expect(mediaStartOf(r2.doc.slides['c.s1'], id)).toBe('click');
    expect(r2.doc.slides['c.s1']?.timeline?.main).toEqual([]);
    expect((readObject(r2.doc, 'c.s1', id) as MediaObject).ui).toBe(true);
    expect(r2.messages[0]).toMatch(/recebe o toque/);
    const r3 = run(r2.doc, setMediaStart, { slide: 'c.s1', id, start: 'none' });
    expect(r3.doc.slides['c.s1']?.timeline).toBeUndefined();
    expect(() => runCommand(doc, setMediaStart, { slide: 'a.s1', id: 'a.s1/12', start: 'auto' }, ctx())).toThrow(
      /áudio/,
    );
  });
});
