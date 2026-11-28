// @vitest-environment happy-dom
/**
 * ZONAS DE MÚSICA × o JOGO de verdade (V06): `createGame` do `@vnbobo/runtime` (o mesmo do player) roda sobre os
 * arquivos que seriam GRAVADOS, com um motor de áudio que só anota a faixa (o molde do `music-runtime.test.ts` do E08).
 *
 * - **Reordenar slides não muda a música tocada de nenhum slide**: chegar DIRETO em cada slide (`goto`, como um link,
 *   um save ou `?slide=`) toca a mesma faixa antes e depois de 30 movimentos sorteados (as zonas são só uma visão:
 *   nenhum `bgm` muda ao mover).
 * - **Arrastar a borda** (30 → 40 slides): exatamente os 10 slides que entraram passam a tocar a faixa da zona; todos
 *   os outros tocam o mesmo de antes.
 */
import {
  emptyPlayerProfile,
  serializeDocument,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
  type TrackDef,
} from '@vnbobo/format';
import { createStage } from '@vnbobo/render';
import { createGame, createMemoryBackend, createSaveStore, type AudioEngine, type SlideSource } from '@vnbobo/runtime';
import { describe, expect, it } from 'vitest';
import { CommandError, runCommand, type CommandContext } from '../src/doc/command.ts';
import { zoneEdge } from '../src/doc/commands/music-zones.ts';
import { moveSlides } from '../src/doc/commands/slides.ts';
import { orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { patternDoc, seeded } from './music-zones-support.ts';
import { seqUlid } from './support.ts';

const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });

/** Motor de áudio que só anota a faixa atual (happy-dom não tem Web Audio). */
function recordingAudio(): AudioEngine {
  let current: string | null = null;
  return {
    unlock: () => Promise.resolve(),
    unlocked: true,
    music(track: (TrackDef & { url: string }) | null) {
      current = track?.id ?? null;
    },
    get currentTrack() {
      return current;
    },
    sfx: () => undefined,
    stopSfx: () => undefined,
    carry: () => undefined,
    slideEntered: () => undefined,
    stopCarry: () => undefined,
    suspend: () => undefined,
    resume: () => undefined,
    setMasterVolume: () => undefined,
    destroy: () => undefined,
    setChannelVolume: () => undefined,
    channelVolume: () => 1,
    carrying: 0,
  } as AudioEngine;
}

/**
 * Faixa que o jogo toca ao chegar DIRETO em cada slide, partindo do 1º slide do capítulo (silêncio) — sobre o que
 * seria gravado (serializado e relido).
 */
async function musicOnArrival(doc: EditorDoc, start: SlideId): Promise<Map<SlideId, string | null>> {
  const project = JSON.parse(serializeDocument(doc.project)) as Project;
  const slides = new Map<SlideId, Slide>();
  for (const f of sectionFiles(doc))
    for (const s of (JSON.parse(serializeDocument(f)) as SectionFile).slides) slides.set(s.id, s);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const stage = createStage(host, project);
  const audio = recordingAudio();
  const source: SlideSource = {
    get: (id) => {
      const s = slides.get(id);
      return s ? Promise.resolve(s) : Promise.reject(new Error(`slide ${id} inexistente`));
    },
    prefetch: () => Promise.resolve(),
    table: () => Promise.reject(new Error('sem tabelas')),
  };
  const game = createGame({
    project,
    slides: source,
    stage,
    assets: { imageUrl: (r) => `/img/${r.asset}`, mediaUrl: (a) => `/media/${a}` },
    storage: createSaveStore(project.id, createMemoryBackend()),
    audio,
    profile: emptyPlayerProfile(project.id),
    seed: 'v06',
    scheduler: {
      now: () => performance.now(),
      frame: (fn) => {
        const t = setTimeout(() => fn(performance.now()), 0);
        return { cancel: () => clearTimeout(t) };
      },
    },
    skipTransitions: true,
    readyTimeoutMs: 50,
    attachInput: false,
  });
  const out = new Map<SlideId, string | null>();
  try {
    for (const id of orderedSlideIds(doc.project)) {
      await game.start({ slide: start });
      await game.goto(id);
      expect(game.slide?.id).toBe(id);
      out.set(id, audio.currentTrack);
    }
  } finally {
    game.destroy();
    stage.destroy();
    host.remove();
  }
  return out;
}

describe('zonas de música × runtime (o jogo do player)', () => {
  it('reordenar slides (30 movimentos sorteados) não muda a música tocada ao chegar em nenhum slide', async () => {
    let doc = patternDoc({ z: ['..aaaa', 'aabbbb', 'cc..dd'] });
    const before = await musicOnArrival(doc, 'z.s1');
    // a música certa no meio das zonas (FORMATO §5.4)
    expect([before.get('z.s4'), before.get('z.s9'), before.get('z.s15'), before.get('z.s17')]).toEqual([
      't-a',
      't-b',
      null,
      't-d',
    ]);
    const rnd = seeded(11);
    let moves = 0;
    for (let k = 0; k < 30; k++) {
      const ids = orderedSlideIds(doc.project).filter((x) => x !== 'z.s1');
      const moving = [
        ...new Set(Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => ids[Math.floor(rnd() * ids.length)]!)),
      ];
      const sec = doc.project.chapters[0]!.sections[Math.floor(rnd() * 3)]!;
      try {
        doc = runCommand(
          doc,
          moveSlides,
          { ids: moving, to: { chapter: 'z', section: sec.id, index: Math.floor(rnd() * (sec.slides.length + 1)) } },
          ctx(),
        ).doc;
        moves++;
      } catch (e) {
        if (!(e instanceof CommandError)) throw e;
      }
    }
    expect(moves).toBeGreaterThan(20);
    expect(orderedSlideIds(doc.project)).not.toEqual([...before.keys()]);
    expect(await musicOnArrival(doc, 'z.s1')).toEqual(before);
  });

  it('borda de uma zona de 30 → 40: só os 10 slides que entram passam a tocar a faixa', async () => {
    const doc = patternDoc({ z: ['.' + 'a'.repeat(30) + '-'.repeat(15), 'b'.repeat(5)] });
    const before = await musicOnArrival(doc, 'z.s1');
    const after = runCommand(doc, zoneEdge, { slide: 'z.s2', edge: 'end', to: 'z.s41' }, ctx()).doc;
    const now = await musicOnArrival(after, 'z.s1');
    const changed = [...now.keys()].filter((id) => now.get(id) !== before.get(id));
    // chegar direto nos 10 que entraram: antes "continua" (o silêncio de onde se partiu), agora a faixa
    expect(changed).toEqual(Array.from({ length: 10 }, (_, i) => `z.s${32 + i}`));
    expect(changed.every((id) => now.get(id) === 't-a')).toBe(true);
  });
});
