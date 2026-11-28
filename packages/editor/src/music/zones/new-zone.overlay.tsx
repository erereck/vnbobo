/**
 * Janela **Nova Zona de Música** (dono: V06; menu das miniaturas › "Nova Zona de Música a Partir Daqui…"): a faixa
 * escolhida toca deste slide até o escolhido no `SlidePicker` (só slides deste em diante, no mesmo capítulo; o padrão é
 * o fim do trecho em que ele está). "Parar a música depois do último slide" grava silêncio no slide seguinte quando ele
 * não tem música própria. OK = UM comando (`newMusicZone`). Sem músicas no projeto, leva ao painel Músicas.
 */
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  makeStyles,
  Select,
  tokens,
} from '@fluentui/react-components';
import type { SlideId, TrackId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import type { OverlayDef } from '../../app/extensions.tsx';
import { chapterSlides } from '../../doc/commands/music.ts';
import {
  continuesAfter,
  musicMap,
  newMusicZone,
  suggestedZoneEnd,
  trackTitle,
} from '../../doc/commands/music-zones.ts';
import { placeOf } from '../../doc/model.ts';
import { SlidePicker, type PickTarget } from '../../thumbnails/SlidePicker.tsx';
import { closeNewZoneDialog, MUSIC_ZONES_EXT, type MusicZonesExt } from './state.ts';

const useStyles = makeStyles({
  surface: { width: '600px', maxWidth: 'calc(100vw - 32px)' },
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

function NewZoneDialog({ slide }: { slide: SlideId }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('music.newZone'), [env]);
  const close = (): void => closeNewZoneDialog(env.store);
  const place = doc ? placeOf(doc.project, slide) : null;
  const ids = useMemo(() => (doc && place ? chapterSlides(doc.project, place.chapter) : []), [doc, place]);
  const before = useMemo(() => ids.slice(0, Math.max(0, ids.indexOf(slide))), [ids, slide]);
  const tracks = doc?.project.tracks ?? [];
  const current = doc ? musicMap(doc).runOf(slide) : null;
  const [track, setTrack] = useState<TrackId>(
    () => tracks.find((t) => t.id !== current?.track)?.id ?? tracks[0]?.id ?? '',
  );
  const [target, setTarget] = useState<PickTarget | null>(() => {
    const end = doc ? suggestedZoneEnd(doc, slide) : null;
    return end ? { kind: 'slide', slide: end } : null;
  });
  const [stopAfter, setStopAfter] = useState(true);
  if (!doc || !place) return null;
  const until = target?.kind === 'slide' ? target.slide : null;
  const untilNumber = until ? placeOf(doc.project, until)?.number : undefined;
  const canStop = !!until && continuesAfter(doc, until);
  const submit = (pick: PickTarget | null = target): void => {
    const to = pick?.kind === 'slide' ? pick.slide : null;
    if (!to || !track) return;
    const st = env.store.getState();
    const ok = st.dispatch(newMusicZone, { slide, until: to, track, stopAfter: stopAfter && continuesAfter(doc, to) });
    if (ok) {
      const n = placeOf(st.doc!.project, to)?.number ?? '?';
      st.notify(
        'info',
        `Música "${trackTitle(doc.project, track)}": do slide ${place.number} ao ${n} (Ctrl+Z desfaz).`,
      );
    }
    close();
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Nova Zona de Música">
        <DialogBody>
          <DialogTitle>Nova Zona de Música</DialogTitle>
          <DialogContent className={styles.form}>
            {tracks.length ? (
              <>
                <Field label={`A partir do slide ${place.number}, tocar`}>
                  <Select value={track} onChange={(_, d) => setTrack(d.value)} data-testid="zone-track">
                    {tracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title || t.id}
                      </option>
                    ))}
                  </Select>
                </Field>
                <SlidePicker
                  value={target}
                  onChange={setTarget}
                  onPick={(t) => submit(t)}
                  chapter={place.chapter}
                  exclude={before}
                  height={280}
                  label="Último slide com esta música"
                />
                {canStop ? (
                  <Checkbox
                    checked={stopAfter}
                    onChange={(_, d) => setStopAfter(d.checked === true)}
                    label="Parar a música depois do último slide"
                  />
                ) : null}
                <span className={styles.hint}>
                  Cada slide do trecho grava a música (chegar no meio por um link ou carregar um save toca a música
                  certa). {untilNumber ? `Slides ${place.number} a ${untilNumber}.` : ''}
                </span>
              </>
            ) : (
              <span>
                Este projeto ainda não tem músicas. Adicione uma em Jogo › Músicas (ou insira um áudio e use Reprodução
                › Reproduzir em Segundo Plano).
              </span>
            )}
          </DialogContent>
          <DialogActions>
            {tracks.length ? (
              <Button appearance="primary" disabled={!until || !track} onClick={() => submit()}>
                OK
              </Button>
            ) : (
              <Button
                appearance="primary"
                onClick={() => {
                  env.store.getState().setView({ taskPane: 'music' });
                  close();
                }}
              >
                Abrir Músicas
              </Button>
            )}
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function NewZoneOverlay() {
  const open = useEditor((s) => (s.view.ext[MUSIC_ZONES_EXT] as MusicZonesExt | undefined)?.newZone ?? null);
  return open ? <NewZoneDialog key={open} slide={open} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'music.newZone', order: 41, component: NewZoneOverlay }];
