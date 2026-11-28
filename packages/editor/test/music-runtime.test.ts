// @vitest-environment happy-dom
/**
 * E08 — critério do PLANO_F4: "Reproduzir em Segundo Plano do slide 3 ao 9 grava `bgm` em 3..9 e
 * `goto` para o 6 TOCA a faixa (teste com o runtime)". O documento é editado pelos comandos do
 * editor e o jogo de verdade (`createGame` do `@vnbobo/runtime`, o mesmo do player) roda sobre os
 * arquivos que seriam gravados (`sectionFiles`), com um motor de áudio que só anota o que tocaria.
 */
import {
  emptyPlayerProfile,
  serializeDocument,
  type AssetEntry,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
  type TrackDef,
} from '@vnbobo/format';
import { createStage } from '@vnbobo/render';
import { createGame, createMemoryBackend, createSaveStore, type AudioEngine, type SlideSource } from '@vnbobo/runtime';
import { produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import { insertAudio } from '../src/doc/commands/insert.ts';
import { playInBackground } from '../src/doc/commands/music.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();
const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });
const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) => runCommand(doc, cmd, args, ctx());

const OGG: AssetEntry = {
  kind: 'audio',
  mime: 'audio/ogg',
  file: 'assets/0b0b0b0b0b0b0b0b.ogg',
  bytes: 999,
  durationMs: 60_000,
  originalName: 'Cena da Praia.ogg',
  origin: [{ file: 'Cena da Praia.ogg' }],
};

/** Projeto sintético + o capítulo `c` com 12 slides (o 5 oculto). */
function longDoc(): EditorDoc {
  return produce(syntheticDoc(), (d) => {
    const ids = Array.from({ length: 12 }, (_, i) => `c.s${i + 1}`);
    d.project.chapters.push({
      id: 'c',
      title: 'Capítulo C',
      start: 'c.s1',
      sections: [{ id: 'um', title: 'Um', file: 'chapters/c/um.json', slides: ids, hidden: ['c.s5'] }],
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
  });
}

/** Motor de áudio que anota as trocas de música (happy-dom não tem Web Audio). */
function recordingAudio(): AudioEngine & { tracks: (string | null)[] } {
  let current: string | null = null;
  const tracks: (string | null)[] = [];
  return {
    tracks,
    unlock: () => Promise.resolve(),
    unlocked: true,
    music(track: (TrackDef & { url: string }) | null) {
      current = track?.id ?? null;
      tracks.push(current);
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
  };
}

/** O que seria GRAVADO (serializado e relido): o jogo roda sobre os arquivos, não sobre o documento. */
function savedFiles(doc: EditorDoc): { project: Project; slides: Map<SlideId, Slide> } {
  const project = JSON.parse(serializeDocument(doc.project)) as Project;
  const slides = new Map<SlideId, Slide>();
  for (const f of sectionFiles(doc)) {
    for (const s of (JSON.parse(serializeDocument(f)) as SectionFile).slides) slides.set(s.id, s);
  }
  return { project, slides };
}

async function gameOn(doc: EditorDoc) {
  const { project, slides } = savedFiles(doc);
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
    seed: 'e08',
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
  return {
    game,
    audio,
    dispose() {
      game.destroy();
      stage.destroy();
      host.remove();
    },
  };
}

describe('Reproduzir em Segundo Plano × runtime (o jogo do player)', () => {
  it('3 → 9: goto para o 6 (no meio da faixa) toca a música; o 10 para; antes do 3, nada', async () => {
    const doc0 = longDoc();
    const ins = run(doc0, insertAudio, { slide: 'c.s3', asset: '0b0b0b0b0b0b0b0b', entry: OGG });
    const media = ins.selection!.objects[0]!;
    const doc = run(ins.doc, playInBackground, { slide: 'c.s3', media, until: 'c.s9' }).doc;
    const track = doc.project.tracks.find((t) => t.asset === '0b0b0b0b0b0b0b0b')!.id;
    const g = await gameOn(doc);
    try {
      await g.game.start({ slide: 'c.s1' });
      expect(g.game.slide?.id).toBe('c.s1');
      expect(g.audio.currentTrack).toBeNull();
      // chegar NO MEIO por goto (como um link, um save ou ?slide=): a faixa certa toca
      await g.game.goto('c.s6');
      expect(g.game.slide?.id).toBe('c.s6');
      expect(g.audio.currentTrack).toBe(track);
      expect(g.game.state.bgm).toEqual({ track });
      // o oculto do meio também tem a música explícita
      await g.game.goto('c.s5');
      expect(g.audio.currentTrack).toBe(track);
      // depois do último: silêncio
      await g.game.goto('c.s10');
      expect(g.audio.currentTrack).toBeNull();
      expect(g.game.state.bgm).toBeNull();
      // voltar ao 9 toca de novo
      await g.game.goto('c.s9');
      expect(g.audio.currentTrack).toBe(track);
      // (o 1º slide, sem música, começa em silêncio)
      expect([...g.audio.tracks]).toEqual([null, track, track, null, track]);
    } finally {
      g.dispose();
    }
  });
});
