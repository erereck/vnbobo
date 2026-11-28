/**
 * Janela **Reproduzir em Segundo Plano** (Reprodução; dono: E08 — docs/EDITOR.md §11.6): o áudio
 * selecionado vira música de fundo deste slide até o slide escolhido no `SlidePicker` (só slides
 * deste em diante, no mesmo capítulo). "Parar a música depois do último slide" grava silêncio no
 * slide seguinte. OK = UM comando (`playInBackground`). Modal pelo store (`openModal`).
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
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { MediaObject, SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { chapterSlides, playInBackground } from '../doc/commands/music.ts';
import { placeOf } from '../doc/model.ts';
import { readObject } from '../doc/slide-view.ts';
import { SlidePicker, type PickTarget } from '../thumbnails/SlidePicker.tsx';
import { MUSIC_EXT, closeBackgroundDialog, type MusicViewExt } from './state.ts';

const useStyles = makeStyles({
  surface: { width: '600px', maxWidth: 'calc(100vw - 32px)' },
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

function BackgroundDialog({ slide, media }: { slide: SlideId; media: string }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('music.background'), [env]);
  const close = (): void => closeBackgroundDialog(env.store);
  const place = doc ? placeOf(doc.project, slide) : null;
  const ids = useMemo(() => (doc && place ? chapterSlides(doc.project, place.chapter) : []), [doc, place]);
  const before = useMemo(() => ids.slice(0, Math.max(0, ids.indexOf(slide))), [ids, slide]);
  const [target, setTarget] = useState<PickTarget | null>(() => {
    const last = ids[ids.length - 1];
    return last ? { kind: 'slide', slide: last } : null;
  });
  const [stopAfter, setStopAfter] = useState(true);
  const o = doc ? (readObject(doc, slide, media) as MediaObject | null) : null;
  if (!doc || !place || !o) return null;
  const until = target?.kind === 'slide' ? target.slide : null;
  const untilNumber = until ? placeOf(doc.project, until)?.number : undefined;
  const name = doc.project.assets[o.media.asset]?.originalName ?? o.name;
  const submit = (pick: PickTarget | null = target): void => {
    const to = pick?.kind === 'slide' ? pick.slide : null;
    if (!to) return;
    const st = env.store.getState();
    const ok = st.dispatch(playInBackground, { slide, media, until: to, stopAfter });
    if (ok) {
      const n = placeOf(st.doc!.project, to)?.number ?? '?';
      st.notify('info', `Música de fundo "${name}": do slide ${place.number} ao ${n} (Ctrl+Z desfaz).`);
    }
    close();
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Reproduzir em Segundo Plano">
        <DialogBody>
          <DialogTitle>Reproduzir em Segundo Plano</DialogTitle>
          <DialogContent className={styles.form}>
            <span>
              "{name}" vira música de fundo a partir do slide {place.number}. Até qual slide ela toca?
            </span>
            <SlidePicker
              value={target}
              onChange={setTarget}
              onPick={(t) => submit(t)}
              chapter={place.chapter}
              exclude={before}
              height={300}
              autoFocus
              label="Último slide com esta música"
            />
            <Checkbox
              checked={stopAfter}
              onChange={(_, d) => setStopAfter(d.checked === true)}
              label="Parar a música depois do último slide"
            />
            <span className={styles.hint}>
              Cada slide do trecho grava a música (chegar no meio por um link ou carregar um save toca a música certa).
              O ícone do áudio sai do slide. {untilNumber ? `Slides ${place.number} a ${untilNumber}.` : ''}
            </span>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" disabled={!until} onClick={() => submit()}>
              OK
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function BackgroundOverlay() {
  const open = useEditor((s) => (s.view.ext[MUSIC_EXT] as MusicViewExt | undefined)?.background ?? null);
  return open ? <BackgroundDialog key={`${open.slide}|${open.media}`} slide={open.slide} media={open.media} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'music.background', order: 40, component: BackgroundOverlay }];
