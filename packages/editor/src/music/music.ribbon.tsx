/**
 * Controles de MÚSICA na faixa (dono: E08; IDs planejados de `ribbon/controls.ts`):
 *
 * - Transições › Intervalo › **Música do Slide ▾**: Continuar (a que estiver tocando — sem `bgm`),
 *   Silêncio (`null`), uma faixa do projeto, Adicionar Música… (arquivo) e Músicas… (painel) — nos
 *   slides selecionados, uma entrada;
 * - Reprodução › Opções de Áudio: **Volume ▾** (Baixo/Médio/Alto/Sem Áudio), **Iniciar**
 *   (Automaticamente / Ao Ser Clicado / Não Iniciar) e **Tocar entre slides**.
 */
import { Checkbox, Dropdown, makeStyles, Option, tokens, Tooltip } from '@fluentui/react-components';
import { MusicNote2Regular } from '@fluentui/react-icons/svg/music-note';
import { SpeakerBoxRegular } from '@fluentui/react-icons/svg/speaker-box';
import type { MediaObject } from '@vnbobo/format';
import { useEditor } from '../app/env.tsx';
import type { EditorEnv } from '../app/env.tsx';
import type { MediaStart } from '../doc/commands/insert.ts';
import {
  addTrack,
  mediaStartIn,
  setMediaOptions,
  setMediaStart,
  setSlideMusic,
  slideMusicOf,
  titleFromFile,
  uniqueTrackId,
  type SlideMusic,
} from '../doc/commands/music.ts';
import { AUDIO_ACCEPT, dispatchWithMedia, pickFiles, readMediaFile } from '../insert/files.ts';
import { selectedAudio } from '../panes/format/model.ts';
import { DropButton, MenuOption, MenuSeparator, MenuTitle } from '../panes/format/ui.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';

const useStyles = makeStyles({
  combo: { minWidth: '150px', width: '150px', height: '24px', fontSize: tokens.fontSizeBase200 },
  row: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200 },
  check: { height: '22px', fontSize: tokens.fontSizeBase200, '& label': { padding: '0 4px' } },
});

/** Slides que a Música do Slide atinge: os selecionados (ou o atual). */
function targetSlides(env: EditorEnv): string[] {
  const s = env.store.getState();
  if (s.selection.slides.length) return [...s.selection.slides];
  return s.selection.slide ? [s.selection.slide] : [];
}

/** Rótulo da música de um slide ("Continuar", "Silêncio" ou o título da faixa). */
export function musicLabel(env: EditorEnv, m: SlideMusic | 'mixed'): string {
  if (m === 'mixed') return 'Vários';
  if (m === 'continue') return 'Continuar a música';
  if (m === 'silence') return 'Silêncio';
  const t = env.store.getState().doc?.project.tracks.find((x) => x.id === m.track);
  return t?.title ?? t?.id ?? m.track;
}

/** Adicionar Música… (arquivo): cria a faixa e, com `andUse`, toca nos slides selecionados. */
export async function addMusicFromFile(env: EditorEnv, andUse: boolean): Promise<string | null> {
  const [file] = await pickFiles(AUDIO_ACCEPT);
  if (!file) return null;
  try {
    const m = await readMediaFile(file, 'audio');
    const st = env.store.getState();
    if (!st.doc) return null;
    const existing = st.doc.project.tracks.find((t) => t.asset === m.id);
    const id = existing?.id ?? uniqueTrackId(st.doc.project, m.entry.originalName);
    if (!existing) {
      const ok = dispatchWithMedia(env, [m], addTrack, {
        id,
        asset: m.id,
        entry: m.entry,
        title: titleFromFile(m.entry.originalName),
      });
      if (!ok) return null;
    }
    if (andUse) env.store.getState().dispatch(setSlideMusic, { slides: targetSlides(env), music: { track: id } });
    return id;
  } catch (e) {
    env.store.getState().notify('error', (e as Error).message);
    return null;
  }
}

function SlideMusicControl({ env, size, iconOnly }: RibbonControlProps) {
  const doc = useEditor((s) => s.doc);
  useEditor((s) => s.selection);
  const slides = targetSlides(env);
  const enabled = !!doc && slides.length > 0 && slides.every((id) => !!doc.slides[id]);
  const musics = doc ? slides.map((id) => slideMusicOf(doc.slides[id])) : [];
  const cur =
    musics.length && musics.every((m) => JSON.stringify(m) === JSON.stringify(musics[0]))
      ? (musics[0] ?? 'continue')
      : 'mixed';
  const set = (music: SlideMusic): void => {
    env.store.getState().dispatch(setSlideMusic, { slides: targetSlides(env), music });
  };
  return (
    <DropButton
      id="slide.music"
      label="Música do Slide"
      tip={`Música deste slide: ${musicLabel(env, cur)}. Continuar / uma faixa / silêncio.`}
      icon={MusicNote2Regular}
      size={size}
      iconOnly={iconOnly}
      disabled={!enabled}
      content={(close) => (
        <div>
          <MenuOption checked={cur === 'continue'} testid="continue" onClick={() => (close(), set('continue'))}>
            Continuar a música (sem mudança)
          </MenuOption>
          <MenuOption checked={cur === 'silence'} testid="silence" onClick={() => (close(), set('silence'))}>
            Silêncio
          </MenuOption>
          {doc?.project.tracks.length ? <MenuTitle>Músicas do projeto</MenuTitle> : null}
          {doc?.project.tracks.map((t) => (
            <MenuOption
              key={t.id}
              checked={typeof cur === 'object' && cur.track === t.id}
              testid={`track-${t.id}`}
              onClick={() => (close(), set({ track: t.id }))}
            >
              {t.title ?? t.id}
            </MenuOption>
          ))}
          <MenuSeparator />
          <MenuOption
            testid="add"
            onClick={() => {
              close();
              void addMusicFromFile(env, true);
            }}
          >
            Adicionar Música…
          </MenuOption>
          <MenuOption
            onClick={() => {
              close();
              env.store.getState().setView({ taskPane: 'music' });
            }}
          >
            Músicas… (onde cada uma toca)
          </MenuOption>
        </div>
      )}
    />
  );
}

/** Volumes do PowerPoint (Reprodução › Volume). */
const VOLUMES: readonly [number, string][] = [
  [0.25, 'Baixo'],
  [0.5, 'Médio'],
  [1, 'Alto'],
  [0, 'Sem Áudio'],
];

function useAudio(env: EditorEnv): MediaObject | null {
  useEditor((s) => s.doc);
  useEditor((s) => s.selection);
  return selectedAudio(env) as MediaObject | null;
}

function VolumeControl({ env, size, iconOnly }: RibbonControlProps) {
  const a = useAudio(env);
  const v = a ? (a.media.volume ?? 1) : null;
  return (
    <DropButton
      id="playback.volume"
      label="Volume"
      tip="Volume do áudio no jogo."
      icon={SpeakerBoxRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!a}
      content={(close) => (
        <div>
          {VOLUMES.map(([value, name]) => (
            <MenuOption
              key={name}
              checked={v === value}
              testid={`volume-${value}`}
              onClick={() => {
                close();
                const slide = env.store.getState().selection.slide;
                if (slide && a) env.store.getState().dispatch(setMediaOptions, { slide, ids: [a.id], volume: value });
              }}
            >
              {name}
            </MenuOption>
          ))}
        </div>
      )}
    />
  );
}

const START_OPTIONS: readonly [MediaStart, string][] = [
  ['auto', 'Automaticamente'],
  ['click', 'Ao Ser Clicado'],
  ['none', 'Não Iniciar'],
];

function StartControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const a = useAudio(env);
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const cur: MediaStart | null = a && doc && slide ? mediaStartIn(doc, slide, a.id) : null;
  return (
    <Tooltip
      content="Quando o áudio começa: ao entrar no slide, ao tocar no ícone, ou só por uma ação."
      relationship="description"
      withArrow
    >
      <span className={styles.row} data-control="playback.start">
        Iniciar:
        <Dropdown
          className={styles.combo}
          size="small"
          aria-label="Iniciar"
          disabled={!a}
          value={START_OPTIONS.find(([k]) => k === cur)?.[1] ?? ''}
          selectedOptions={cur ? [cur] : []}
          onOptionSelect={(_, d) => {
            const start = d.optionValue as MediaStart | undefined;
            if (!start || !a || !slide) return;
            env.store.getState().dispatch(setMediaStart, { slide, id: a.id, start });
          }}
        >
          {START_OPTIONS.map(([k, label]) => (
            <Option key={k} value={k}>
              {label}
            </Option>
          ))}
        </Dropdown>
      </span>
    </Tooltip>
  );
}

function AcrossSlidesControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const a = useAudio(env);
  const on = (a?.media.playAcrossSlides ?? 1) > 1;
  return (
    <Tooltip
      content="Continua tocando nos próximos slides (até o fim) — por cima da música de fundo."
      relationship="description"
      withArrow
    >
      <Checkbox
        className={styles.check}
        data-control="playback.acrossSlides"
        disabled={!a}
        checked={on}
        label="Tocar entre slides"
        onChange={(_, d) => {
          const slide = env.store.getState().selection.slide;
          if (slide && a) {
            env.store
              .getState()
              .dispatch(setMediaOptions, { slide, ids: [a.id], playAcrossSlides: d.checked === true ? 999 : 1 });
          }
        }}
      />
    </Tooltip>
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'slide.music',
    label: 'Música do Slide',
    kind: 'menu',
    tip: 'Continuar / faixa / silêncio (bgm do slide).',
    icon: MusicNote2Regular,
    component: SlideMusicControl,
  },
  { id: 'playback.volume', label: 'Volume', kind: 'menu', icon: SpeakerBoxRegular, component: VolumeControl },
  { id: 'playback.start', label: 'Iniciar', kind: 'combo', width: 200, component: StartControl },
  { id: 'playback.acrossSlides', label: 'Tocar entre slides', kind: 'check', component: AcrossSlidesControl },
];
