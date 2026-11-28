/**
 * Painel **Músicas** (Jogo › Músicas — docs/EDITOR.md §11.6; dono: E08): as faixas do projeto
 * (`TrackDef`) com título, volume e "repetir", ouvir no editor e ONDE cada uma toca — os trechos de
 * slides com o `bgm` dela (clicar vai ao 1º slide do trecho). Também: a música do slide atual,
 * "Usar nos slides selecionados", Adicionar Música… e Excluir (só sem uso). Na F5 as "zonas de
 * música" são uma VISÃO destes mesmos dados.
 */
import { Button, Checkbox, makeStyles, Slider, tokens } from '@fluentui/react-components';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { PlayRegular } from '@fluentui/react-icons/svg/play';
import { StopRegular } from '@fluentui/react-icons/svg/stop';
import type { TrackDef } from '@vnbobo/format';
import { useMemo } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import {
  removeTrack,
  setSlideMusic,
  slideMusicOf,
  trackRanges,
  trackUsage,
  updateTrack,
} from '../../doc/commands/music.ts';
import { isFullyLoaded } from '../../doc/model.ts';
import { musicExt, playPreview, stopPreview } from '../../music/state.ts';
import { addMusicFromFile, musicLabel } from '../../music/music.ribbon.tsx';
import { PendingInput } from '../format/ui.tsx';

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 12px 16px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  track: {
    display: 'flex',
    flexDirection: 'column',
    gap: '6px',
    padding: '8px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  row: { display: 'flex', alignItems: 'center', gap: '6px', fontSize: tokens.fontSizeBase200 },
  grow: { flexGrow: 1 },
  ranges: { display: 'flex', flexDirection: 'column', gap: '2px' },
  range: {
    justifyContent: 'flex-start',
    fontWeight: tokens.fontWeightRegular,
    fontSize: tokens.fontSizeBase200,
    minHeight: '24px',
  },
});

function TrackCard({ track }: { track: TrackDef }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const playing = useEditor((s) => musicExt(s.view).playing);
  const ranges = useMemo(() => (doc ? trackRanges(doc, track.id) : []), [doc, track.id]);
  const use = useMemo(() => (doc ? trackUsage(doc, track.id) : { slides: 0, actions: 0 }), [doc, track.id]);
  if (!doc) return null;
  const chapterTitle = (id: string): string => doc.project.chapters.find((c) => c.id === id)?.title ?? id;
  const name = doc.project.assets[track.asset]?.originalName ?? track.asset;
  const isPlaying = playing === track.asset;
  const used = use.slides + use.actions > 0;
  return (
    <div className={styles.track} data-track={track.id}>
      <div className={styles.row}>
        <Button
          size="small"
          appearance="subtle"
          aria-label={isPlaying ? 'Parar' : 'Ouvir'}
          icon={isPlaying ? <StopRegular /> : <PlayRegular />}
          onClick={() => (isPlaying ? stopPreview(env.store) : playPreview(env, track.asset, track.volume ?? 1))}
        />
        <PendingInput
          env={env}
          label="Título da música"
          fieldKey={`track-title-${track.id}`}
          shown={track.title ?? ''}
          width={170}
          parse={(t) => t}
          onCommit={(title, key) =>
            env.store.getState().dispatch(updateTrack, { id: track.id, title }, { coalesceKey: key })
          }
        />
        <Button
          size="small"
          appearance="subtle"
          aria-label="Excluir música"
          title={used ? 'Ainda tocando em slides: troque a Música do Slide antes.' : 'Excluir a música do projeto'}
          disabled={used}
          icon={<DeleteRegular />}
          onClick={() => env.store.getState().dispatch(removeTrack, { id: track.id })}
        />
      </div>
      <span className={styles.hint}>
        {name} · ID {track.id}
      </span>
      <div className={styles.row}>
        <span>Volume: {Math.round((track.volume ?? 1) * 100)}%</span>
        <Slider
          className={styles.grow}
          size="small"
          min={0}
          max={100}
          aria-label="Volume da música"
          value={Math.round((track.volume ?? 1) * 100)}
          onChange={(_, d) =>
            env.store
              .getState()
              .dispatch(
                updateTrack,
                { id: track.id, volume: d.value / 100 },
                { coalesceKey: `music:volume:${track.id}` },
              )
          }
        />
      </div>
      <Checkbox
        label="Repetir (tocar em loop)"
        checked={track.loop !== false}
        onChange={(_, d) => env.store.getState().dispatch(updateTrack, { id: track.id, loop: d.checked === true })}
      />
      <div className={styles.ranges}>
        {ranges.length ? (
          ranges.map((r) => (
            <Button
              key={`${r.chapter}|${r.from}`}
              size="small"
              appearance="subtle"
              className={styles.range}
              data-range={`${r.from}..${r.to}`}
              onClick={() => env.store.getState().select({ slide: r.from, slides: [r.from], objects: [] })}
            >
              {chapterTitle(r.chapter)}:{' '}
              {r.count > 1 ? `slides ${r.fromNumber}–${r.toNumber}` : `slide ${r.fromNumber}`} ({r.count})
            </Button>
          ))
        ) : (
          <span className={styles.hint}>
            Não toca em nenhum slide{use.actions ? ` (usada em ${use.actions} ação(ões))` : ''}.
          </span>
        )}
      </div>
      <div className={styles.row}>
        <Button
          size="small"
          onClick={() => {
            const s = env.store.getState();
            const slides = s.selection.slides.length
              ? s.selection.slides
              : s.selection.slide
                ? [s.selection.slide]
                : [];
            if (slides.length) s.dispatch(setSlideMusic, { slides, music: { track: track.id } });
          }}
        >
          Usar nos slides selecionados
        </Button>
      </div>
    </div>
  );
}

export function MusicPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  if (!doc) return null;
  const current = slide ? slideMusicOf(doc.slides[slide]) : null;
  return (
    <div className={styles.root} data-testid="music-pane">
      <div className={styles.row}>
        <Button size="small" appearance="primary" onClick={() => void addMusicFromFile(env, false)}>
          Adicionar Música…
        </Button>
      </div>
      {current ? <span className={styles.hint}>Neste slide: {musicLabel(env, current)}.</span> : null}
      {!isFullyLoaded(doc) ? (
        <span className={styles.hint}>
          O projeto ainda está carregando: os trechos de slides podem estar incompletos.
        </span>
      ) : null}
      {doc.project.tracks.length ? (
        doc.project.tracks.map((t) => <TrackCard key={t.id} track={t} />)
      ) : (
        <span className={styles.hint}>
          Nenhuma música ainda. Inserir › Áudio e depois Reprodução › Reproduzir em Segundo Plano, ou Adicionar Música…
          aqui.
        </span>
      )}
    </div>
  );
}
