/**
 * Comandos das ZONAS DE MÚSICA (dono: V06 — docs/PLANO_F5.md, V06): os itens do menu de contexto das miniaturas
 * (`src/music/zones/zones.menu.ts`) — **Parar Música Aqui**, **Nova Zona de Música a Partir Daqui…** (janela
 * `src/music/zones/new-zone.overlay.tsx`) e **Estender a Música de Cima até Aqui** (o caminho pelo TECLADO —
 * Shift+F10 na faixa — do arrastar a borda de uma zona). Valem para o slide ATIVO.
 */
import { MusicNote2Regular } from '@fluentui/react-icons/svg/music-note';
import { MusicNoteOff2Regular } from '@fluentui/react-icons/svg/music-note-off';
import type { EditorEnv } from '../app/env.tsx';
import {
  extendAboveArgs,
  musicMap,
  runLength,
  stopMusicHere,
  trackTitle,
  zoneEdge,
} from '../doc/commands/music-zones.ts';
import { openNewZoneDialog } from '../music/zones/state.ts';
import { activeSlide, st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** O slide ativo, se já foi carregado. */
function loadedSlide(env: EditorEnv): string | null {
  const doc = st(env).doc;
  const id = activeSlide(env);
  return doc && id && doc.slides[id] ? id : null;
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'music.stopHere',
    label: 'Parar Música Aqui',
    tip: 'Silêncio a partir deste slide até o fim da zona de música (cada slide grava "sem música").',
    icon: MusicNoteOff2Regular,
    enabled: (env) => {
      const id = loadedSlide(env);
      const run = id ? musicMap(st(env).doc!).runOf(id) : null;
      return !!run && run.kind !== 'silence' && run.kind !== 'loading';
    },
    run: (env) => {
      const id = loadedSlide(env);
      if (id) st(env).dispatch(stopMusicHere, { slide: id });
    },
  },
  {
    id: 'music.newZone',
    label: 'Nova Zona de Música a Partir Daqui…',
    tip: 'Escolha a música e até que slide ela toca (cada slide grava a música: chegar no meio por um link ou carregar um save toca a certa).',
    icon: MusicNote2Regular,
    enabled: (env) => loadedSlide(env) !== null,
    run: (env) => {
      const id = loadedSlide(env);
      if (id) openNewZoneDialog(env.store, id);
    },
  },
  {
    id: 'music.extendHere',
    label: 'Estender a Música de Cima até Aqui',
    tip: 'A zona de música logo acima passa a tocar até este slide (o mesmo que arrastar a borda dela na faixa).',
    enabled: (env) => {
      const id = loadedSlide(env);
      return !!id && extendAboveArgs(st(env).doc!, id) !== null;
    },
    run: (env) => {
      const id = loadedSlide(env);
      const doc = st(env).doc;
      const args = doc && id ? extendAboveArgs(doc, id) : null;
      if (!doc || !args) return;
      const run = musicMap(doc).runOf(args.slide);
      const before = run ? runLength(run) : 0;
      if (!st(env).dispatch(zoneEdge, args) || !run) return;
      const after = musicMap(st(env).doc!).runOf(args.slide);
      st(env).notify(
        'info',
        `Música "${trackTitle(doc.project, run.track ?? '')}": ${before} → ${after ? runLength(after) : before} slides (Ctrl+Z desfaz).`,
      );
    },
  },
];
