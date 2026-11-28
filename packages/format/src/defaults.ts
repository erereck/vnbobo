/**
 * Valores padrão e construtores mínimos (importador, editor e testes usam os mesmos).
 */
import { FORMAT_ID, MIN_TOUCH_PX, PROFILE_FORMAT_VERSION, SAVE_SLOTS, STAGE_DEFAULT } from './constants.ts';
import type { ChapterId, SlideId } from './types/common.ts';
import type { PlayerSettings, Project, SectionFile } from './types/project.ts';
import type { Slide } from './types/slide.ts';
import type { PlayerProfile, WorldState } from './types/save.ts';

export const DEFAULT_PLAYER_SETTINGS: PlayerSettings = {
  kiosk: true,
  dialogueTapAdvance: true,
  typewriterSpeed: 1,
  pauseEverywhere: true,
  saveSlots: SAVE_SLOTS,
  autosave: true,
  orientation: 'landscape',
  minTouchPx: MIN_TOUCH_PX,
  reduceFlashes: false,
  storyMode: false,
  preload: { slidesAhead: 3, maxDecodedMB: 150 },
  letterboxColor: '#000000',
};

/** Projeto vazio válido estruturalmente (falta pelo menos um slide para ter integridade). */
export function emptyProject(id: string, title: string, firstChapter: ChapterId, start: SlideId): Project {
  return {
    format: FORMAT_ID,
    id,
    title,
    locale: 'pt-BR',
    stage: { w: STAGE_DEFAULT.w, h: STAGE_DEFAULT.h },
    start,
    chapters: [{ id: firstChapter, title: firstChapter, start, sections: [] }],
    variables: [],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: { ...DEFAULT_PLAYER_SETTINGS },
    assets: {},
  };
}

/** Slide vazio (fundo preto, quiosque). */
export function emptySlide(id: SlideId): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: [],
    advance: { onClick: false },
  };
}

export function emptySectionFile(chapter: ChapterId, section: string): SectionFile {
  return { format: FORMAT_ID, chapter, section, slides: [] };
}

export function emptyWorld(): WorldState {
  return { objects: {}, identities: {} };
}

/** Perfil do jogador novo (preferências vazias = padrões do projeto). */
export function emptyPlayerProfile(projectId: string): PlayerProfile {
  return {
    formatVersion: PROFILE_FORMAT_VERSION,
    projectId,
    prefs: {},
    flags: {},
    completedChapters: [],
    seen: [],
  };
}
