/**
 * Comandos de MÚSICA e de ÁUDIO (dono: E08 — docs/EDITOR.md §11.6, FORMATO §5.4): faixas do projeto
 * (`TrackDef`), a música de cada slide (`Slide.bgm`: ausente = continua, `null` = silêncio, faixa) e
 * **Reproduzir em Segundo Plano** — o áudio inserido vira música de fundo deste slide até o slide
 * escolhido, com o `bgm` EXPLÍCITO em toda a faixa (chegar no meio por `goto`, carregar um save ou
 * `?slide=` toca a música certa), numa entrada da história. Também as opções de Reprodução de um
 * áudio que fica no slide (volume, repetir, tocar entre slides, "Iniciar").
 *
 * PURO (`src/doc/`).
 */
import type { Draft } from 'immer';
import {
  forEachAction,
  slugify,
  uniqueSlug,
  type AssetEntry,
  type AssetId,
  type BgmCue,
  type ChapterId,
  type MediaSpec,
  type ObjectId,
  type Project,
  type Slide,
  type SlideId,
  type TrackDef,
  type TrackId,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { locateSlide, type EditorDoc } from '../model.ts';
import type { Selection } from '../selection.ts';
import { patchObject, requireObject } from '../slide-view.ts';
import { ensureAsset } from './assets.ts';
import { applyMediaStart, mediaStartOf, type MediaStart } from './insert.ts';
import { deleteObjects } from './objects.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Leitura (interface: painel Músicas, Música do Slide)
// ---------------------------------------------------------------------------

/** Slides de um capítulo na ordem (todas as seções). */
export function chapterSlides(project: Project, chapter: ChapterId): SlideId[] {
  return project.chapters.find((c) => c.id === chapter)?.sections.flatMap((s) => s.slides) ?? [];
}

/** ID livre para uma faixa nova a partir do nome do arquivo ("Tema da Floresta.mp3" → `tema-da-floresta`). */
export function uniqueTrackId(project: Pick<Project, 'tracks'>, name: string): TrackId {
  const base = slugify(name.replace(/\.[a-z0-9]{1,8}$/i, ''), 60) || 'musica';
  return uniqueSlug(base, new Set(project.tracks.map((t) => t.id)));
}

/** Título legível a partir do nome do arquivo ("tema_floresta.mp3" → "tema_floresta"). */
export function titleFromFile(name: string): string {
  return name.replace(/\.[a-z0-9]{1,8}$/i, '').trim() || 'Música';
}

/** Trecho contínuo de slides (na ordem do capítulo) que tocam a mesma faixa. */
export interface TrackRange {
  chapter: ChapterId;
  /** Primeiro e último slide do trecho. */
  from: SlideId;
  to: SlideId;
  /** Números dos slides no capítulo (contando ocultos, como o PowerPoint). */
  fromNumber: number;
  toNumber: number;
  count: number;
}

/**
 * Onde uma faixa toca: os trechos contínuos de slides com `bgm.track` = a faixa (o painel Músicas
 * mostra "Slides 3–9 do Episódio 1"). Só slides carregados entram (o painel avisa enquanto carrega).
 */
export function trackRanges(doc: EditorDoc, track: TrackId): TrackRange[] {
  const out: TrackRange[] = [];
  for (const c of doc.project.chapters) {
    let run: TrackRange | null = null;
    let number = 0;
    for (const s of c.sections) {
      for (const id of s.slides) {
        number++;
        const slide = doc.slides[id];
        const hit = slide?.bgm?.track === track;
        if (hit) {
          if (run) {
            run.to = id;
            run.toNumber = number;
            run.count++;
          } else run = { chapter: c.id, from: id, to: id, fromNumber: number, toNumber: number, count: 1 };
        } else if (run) {
          out.push(run);
          run = null;
        }
      }
    }
    if (run) out.push(run);
  }
  return out;
}

/** Quantos slides tocam a faixa (`bgm`) e quantas ações `music` a citam (carregados). */
export function trackUsage(doc: EditorDoc, track: TrackId): { slides: number; actions: number } {
  let slides = 0;
  let actions = 0;
  for (const s of Object.values(doc.slides)) {
    if (s.bgm?.track === track) slides++;
    forEachAction(s, (a) => {
      if (a.do === 'music' && a.track === track) actions++;
    });
  }
  return { slides, actions };
}

/** Música do slide para a interface: continuar (ausente), silêncio (`null`) ou a faixa. */
export type SlideMusic = 'continue' | 'silence' | BgmCue;

export function slideMusicOf(slide: Pick<Slide, 'bgm'> | null | undefined): SlideMusic {
  if (!slide || slide.bgm === undefined) return 'continue';
  if (slide.bgm === null) return 'silence';
  return slide.bgm;
}

// ---------------------------------------------------------------------------
// Faixas do projeto (Jogo › Músicas)
// ---------------------------------------------------------------------------

export interface AddTrackArgs {
  /** ID novo (`uniqueTrackId`). */
  id: TrackId;
  asset: AssetId;
  /** Entrada nova do asset (áudio que ainda não está no projeto). */
  entry?: AssetEntry;
  title?: string;
  volume?: number;
  loop?: boolean;
}

function trackDef(args: Pick<AddTrackArgs, 'id' | 'asset' | 'title' | 'volume' | 'loop'>): TrackDef {
  const t: TrackDef = { id: args.id, asset: args.asset };
  const title = args.title?.trim();
  if (title) t.title = title;
  if (args.volume !== undefined && args.volume < 1) t.volume = Math.max(0, Math.round(args.volume * 100) / 100);
  if (args.loop === false) t.loop = false;
  return t;
}

function requireAudio(draft: DraftDoc, asset: AssetId): AssetEntry {
  const a = draft.project.assets[asset] as AssetEntry | undefined;
  if (!a) throw new CommandError(`O áudio ${asset} não está no projeto.`);
  if (a.kind !== 'audio') throw new CommandError('Escolha um arquivo de áudio (MP3, OGG, WAV ou M4A).');
  return a;
}

/** Jogo › Músicas › Adicionar música: a faixa (e o asset, se novo) numa entrada. */
export const addTrack = defineCommand<AddTrackArgs>({
  id: 'music.addTrack',
  label: 'Adicionar Música',
  apply(draft, args) {
    if (draft.project.tracks.some((t) => t.id === args.id)) throw new CommandError(`Já existe a faixa ${args.id}.`);
    if (args.entry) ensureAsset(draft, args.asset, args.entry);
    requireAudio(draft, args.asset);
    draft.project.tracks = [...draft.project.tracks, trackDef(args)];
  },
});

export interface UpdateTrackArgs {
  id: TrackId;
  title?: string;
  /** 0..1; 1 = sem a chave. */
  volume?: number;
  loop?: boolean;
}

/** Jogo › Músicas: título, volume e "repetir" de uma faixa. */
export const updateTrack = defineCommand<UpdateTrackArgs>({
  id: 'music.updateTrack',
  label: 'Alterar Música',
  apply(draft, args) {
    const i = draft.project.tracks.findIndex((t) => t.id === args.id);
    const t = draft.project.tracks[i];
    if (!t) throw new CommandError(`A faixa ${args.id} não existe.`);
    const next: TrackDef = { ...(t as TrackDef) };
    if (args.title !== undefined) {
      const title = args.title.trim();
      if (title) next.title = title;
      else delete next.title;
    }
    if (args.volume !== undefined) {
      const v = Math.max(0, Math.min(1, Math.round(args.volume * 100) / 100));
      if (v >= 1) delete next.volume;
      else next.volume = v;
    }
    if (args.loop !== undefined) {
      if (args.loop) delete next.loop;
      else next.loop = false;
    }
    if (deepEqual(next, t)) return;
    draft.project.tracks = draft.project.tracks.map((x, k) => (k === i ? next : x)) as TrackDef[];
  },
});

/** Jogo › Músicas › Excluir: só faixa SEM uso (nenhum slide toca, nenhuma ação `music` cita). */
export const removeTrack = defineCommand<{ id: TrackId }>({
  id: 'music.removeTrack',
  label: 'Excluir Música',
  apply(draft, args) {
    const base = baseDoc(draft);
    if (!base.project.tracks.some((t) => t.id === args.id)) throw new CommandError(`A faixa ${args.id} não existe.`);
    const loadedAll = base.project.chapters.every((c) => c.sections.every((s) => base.loaded[`${c.id}/${s.id}`]));
    if (!loadedAll) throw new CommandError('Espere o projeto terminar de carregar para excluir uma música.');
    const use = trackUsage(base, args.id);
    if (use.slides || use.actions) {
      const parts = [use.slides ? `${use.slides} slide(s)` : '', use.actions ? `${use.actions} ação(ões)` : '']
        .filter(Boolean)
        .join(' e ');
      throw new CommandError(`A música ainda é usada em ${parts}: troque a Música do Slide antes de excluir.`);
    }
    draft.project.tracks = draft.project.tracks.filter((t) => t.id !== args.id);
  },
});

// ---------------------------------------------------------------------------
// Música do slide (Transições › Intervalo › Música do Slide ▾)
// ---------------------------------------------------------------------------

export interface SetSlideMusicArgs {
  /** Padrão: os slides selecionados (ou o atual). */
  slides?: readonly SlideId[];
  music: SlideMusic;
}

/** Continuar (tira o `bgm`) / Silêncio (`null`) / uma faixa — nos slides escolhidos, numa entrada. */
export const setSlideMusic = defineCommand<SetSlideMusicArgs>({
  id: 'music.slide',
  label: 'Música do Slide',
  apply(draft, args, ctx) {
    const slides =
      args.slides ??
      (ctx.selection.slides.length ? ctx.selection.slides : ctx.selection.slide ? [ctx.selection.slide] : []);
    if (!slides.length) throw new CommandError('Selecione um slide.');
    if (typeof args.music === 'object' && !draft.project.tracks.some((t) => t.id === (args.music as BgmCue).track)) {
      throw new CommandError(`A faixa ${args.music.track} não existe.`);
    }
    for (const id of slides) requireLoaded(draft, id);
    for (const id of slides) {
      const s = draft.slides[id] as Draft<Slide>;
      if (args.music === 'continue') {
        if (s.bgm !== undefined) delete s.bgm;
      } else if (args.music === 'silence') {
        if (s.bgm !== null) s.bgm = null;
      } else if (!deepEqual(s.bgm, args.music)) s.bgm = { ...args.music };
    }
  },
});

// ---------------------------------------------------------------------------
// Reproduzir em Segundo Plano
// ---------------------------------------------------------------------------

export interface PlayInBackgroundArgs {
  /** Slide onde a música começa. */
  slide: SlideId;
  /** Último slide da música (no MESMO capítulo, este ou depois). */
  until: SlideId;
  /** Áudio do slide que vira música (sai do slide, a não ser `keepMedia`). */
  media?: ObjectId;
  /** Ou um áudio do projeto/novo. */
  asset?: AssetId;
  entry?: AssetEntry;
  /** Faixa a usar/criar (padrão: a que já toca este áudio, senão uma nova com o nome do arquivo). */
  track?: TrackId;
  title?: string;
  /** Parar a música no slide seguinte ao último (`bgm: null` se ele não tiver música própria). Padrão true. */
  stopAfter?: boolean;
  /** Manter o objeto de áudio no slide (padrão: ele sai — a música toca pelo `bgm`). */
  keepMedia?: boolean;
}

/**
 * Reprodução › **Reproduzir em Segundo Plano** (docs/EDITOR.md §11.6): cria (ou reaproveita, pelo
 * áudio) a faixa e grava `bgm` EXPLÍCITO em todos os slides de `slide` até `until` (ocultos
 * também), para no slide seguinte (`stopAfter`) e tira o objeto de áudio — UMA entrada. Volume do
 * áudio < 100 % vai para a faixa nova (ou para o `bgm` quando a faixa já existia com outro volume).
 */
export const playInBackground = defineCommand<PlayInBackgroundArgs>({
  id: 'music.playInBackground',
  label: 'Reproduzir em Segundo Plano',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const base = baseDoc(draft);
    const from = locateSlide(base.project, args.slide);
    const to = locateSlide(base.project, args.until);
    if (!from || !to) throw new CommandError('O slide escolhido não existe.');
    if (from.chapter !== to.chapter) throw new CommandError('Escolha um slide do mesmo capítulo.');
    if (to.number < from.number) throw new CommandError('Escolha este slide ou um slide DEPOIS dele.');
    // o áudio
    let asset = args.asset;
    let volume: number | undefined;
    let mediaName: string | undefined;
    if (args.media) {
      const o = requireObject(draft, args.slide, args.media);
      if (o.kind !== 'media' || o.media.type !== 'audio') throw new CommandError('Selecione um áudio.');
      asset = o.media.asset;
      volume = o.media.volume;
      mediaName = o.name;
    }
    if (!asset) throw new CommandError('Escolha um áudio.');
    if (args.entry) ensureAsset(draft, asset, args.entry);
    const entry = requireAudio(draft, asset);
    // a faixa
    const tracks = draft.project.tracks as TrackDef[];
    let track = args.track ? tracks.find((t) => t.id === args.track) : tracks.find((t) => t.asset === asset);
    let cueVolume: number | undefined;
    if (track && track.asset !== asset) throw new CommandError(`A faixa ${track.id} toca outro áudio.`);
    if (!track) {
      const id = args.track ?? uniqueTrackId(draft.project, entry.originalName || mediaName || 'musica');
      track = trackDef({
        id,
        asset,
        title: args.title ?? titleFromFile(entry.originalName || mediaName || id),
        ...(volume !== undefined ? { volume } : {}),
      });
      draft.project.tracks = [...tracks, track];
    } else if (volume !== undefined && Math.abs((track.volume ?? 1) - volume) > 1e-3) {
      cueVolume = Math.max(0, Math.min(1, volume / (track.volume ?? 1)));
    }
    // a faixa de slides
    const ids = chapterSlides(base.project, from.chapter);
    const a = ids.indexOf(args.slide);
    const b = ids.indexOf(args.until);
    const range = ids.slice(a, b + 1);
    for (const id of range) requireLoaded(draft, id);
    const cue: BgmCue = {
      track: track.id,
      ...(cueVolume !== undefined ? { volume: Math.round(cueVolume * 100) / 100 } : {}),
    };
    let replaced = 0;
    for (const id of range) {
      const s = draft.slides[id] as Draft<Slide>;
      if (s.bgm && s.bgm.track !== cue.track) replaced++;
      if (!deepEqual(s.bgm, cue)) s.bgm = { ...cue };
    }
    const after = ids[b + 1];
    if ((args.stopAfter ?? true) && after) {
      requireLoaded(draft, after);
      const s = draft.slides[after] as Draft<Slide>;
      if (s.bgm === undefined) {
        s.bgm = null;
      }
    }
    if (args.media && !args.keepMedia) deleteObjects.apply(draft, { slide: args.slide, ids: [args.media] }, ctx);
    if (replaced) ctx.warn(`${replaced} slide(s) tinham outra música e passaram a tocar esta (Ctrl+Z desfaz).`);
    return {
      slide: args.slide,
      slides: [args.slide],
      objects: args.media && !args.keepMedia ? [] : args.media ? [args.media] : [],
    };
  },
});

// ---------------------------------------------------------------------------
// Opções de áudio do slide (aba Reprodução)
// ---------------------------------------------------------------------------

export interface SetMediaOptionsArgs {
  slide: SlideId;
  ids: readonly ObjectId[];
  /** 0..1 (1 = sem a chave). */
  volume?: number;
  loop?: boolean;
  /** "Tocar entre slides": nº de slides contando o de origem (1 = para ao sair — sem a chave; 999 = até o fim). */
  playAcrossSlides?: number;
  hideWhenStopped?: boolean;
}

/** Reprodução › Volume / Repetir até Parar / Tocar entre slides / Ocultar Durante a Apresentação. */
export const setMediaOptions = defineCommand<SetMediaOptionsArgs>({
  id: 'music.mediaOptions',
  label: 'Opções de Áudio',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    let any = false;
    for (const id of args.ids) {
      const o = requireObject(draft, args.slide, id);
      if (o.kind !== 'media') continue;
      any = true;
      const m: MediaSpec = { ...(o.media as MediaSpec) };
      if (args.volume !== undefined) {
        const v = Math.max(0, Math.min(1, Math.round(args.volume * 100) / 100));
        if (v >= 1) delete m.volume;
        else m.volume = v;
      }
      if (args.loop !== undefined) {
        if (args.loop) m.loop = true;
        else delete m.loop;
      }
      if (args.playAcrossSlides !== undefined) {
        const n = Math.max(1, Math.round(args.playAcrossSlides));
        if (n <= 1) delete m.playAcrossSlides;
        else m.playAcrossSlides = n;
      }
      if (args.hideWhenStopped !== undefined) {
        if (args.hideWhenStopped) m.hideWhenStopped = true;
        else delete m.hideWhenStopped;
      }
      if (!deepEqual(m, o.media)) patchObject(draft, args.slide, id, { media: m }, 'media');
    }
    if (!any) throw new CommandError('Selecione um áudio.');
  },
});

export interface SetMediaStartArgs {
  slide: SlideId;
  id: ObjectId;
  start: MediaStart;
}

const START_LABEL: Record<MediaStart, string> = {
  auto: 'Iniciar Automaticamente',
  click: 'Iniciar ao Ser Clicado',
  none: 'Não Iniciar',
};

/**
 * Reprodução › Iniciar: **Automaticamente** (efeito "Reproduzir" no início do slide) ou **Ao Ser
 * Clicado** (sequência interativa do próprio ícone: tocar pausa/retoma). Num slide "Ao tocar em
 * qualquer lugar", "Ao Ser Clicado" marca o ícone como `ui` no MESMO comando (senão o toque nele
 * avançaria o slide — docs/EDITOR.md §11.4) e avisa.
 */
export const setMediaStart = defineCommand<SetMediaStartArgs>({
  id: 'music.mediaStart',
  label: (a) => START_LABEL[a.start],
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'media') throw new CommandError('Selecione um áudio ou vídeo.');
    applyMediaStart(draft, args.slide, args.id, args.start);
    const s = draft.slides[args.slide] as Draft<Slide>;
    if (args.start === 'click' && s.advance.tapAnywhere && !o.ui) {
      patchObject(draft, args.slide, args.id, { ui: true });
      ctx.warn("Este áudio recebe o toque mesmo com 'Ao tocar em qualquer lugar' (Ctrl+Z desfaz).");
    }
  },
});

/** "Iniciar" de uma mídia no documento (para o controle da faixa). */
export function mediaStartIn(doc: EditorDoc, slide: SlideId, id: ObjectId): MediaStart {
  return mediaStartOf(doc.slides[slide], id);
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

const SAMPLE_AUDIO: AssetEntry = {
  kind: 'audio',
  mime: 'audio/ogg',
  file: 'assets/00aa00aa00aa00aa.ogg',
  bytes: 10,
  durationMs: 2000,
  originalName: 'Floresta Calma.ogg',
  origin: [{ file: 'Floresta Calma.ogg' }],
};

export const CONTRACT_SAMPLES: ContractSamples = {
  'music.addTrack': () => [
    { id: 'floresta-calma', asset: '00aa00aa00aa00aa', entry: SAMPLE_AUDIO, title: 'Floresta', volume: 0.5 },
    { id: 'tema-2', asset: 'c3c3c3c3c3c3c3c3', loop: false },
  ],
  'music.updateTrack': () => [{ id: 'tema', title: 'Tema', volume: 0.8, loop: false }],
  // a única faixa do projeto sintético toca no slide de fala (o teste próprio cobre a exclusão sem uso)
  'music.removeTrack': 'skip',
  'music.slide': (f) => [
    { slides: [f.slide, f.otherSlide], music: { track: 'tema' } },
    { slides: [f.slide], music: 'silence' },
    { slides: ['a.s7'], music: 'continue' },
  ],
  'music.playInBackground': (f) => [
    // o áudio de DENTRO do grupo girado vira a música do slide 1 ao 4 (o 5 para)
    { slide: f.slide, media: f.media, until: 'a.s4' },
    { slide: 'a.s5', until: 'a.s8', asset: '00aa00aa00aa00aa', entry: SAMPLE_AUDIO, stopAfter: false },
  ],
  'music.mediaOptions': (f) => [{ slide: f.slide, ids: [f.media], volume: 0.4, loop: true, playAcrossSlides: 999 }],
  'music.mediaStart': (f) => [
    { slide: f.slide, id: f.media, start: 'auto' },
    { slide: f.slide, id: f.media, start: 'click' },
  ],
};
