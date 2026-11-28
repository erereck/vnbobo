/**
 * Janela **Nova Fala na cena…** (V05 — docs/PLANO_F5.md; Página Inicial › Novo Slide ▾ e o menu das
 * miniaturas): escolher a cena (um slide dela) no seletor de slides; a fala nova herda o palco DELA ("o que
 * você vê" lá: irmã da base, com as sobrescritas e o falante) e entra logo depois do slide atual. Sugestão
 * pronta: a última cena antes do corte (os cortes A-B-A do JANTAR). Modal enquanto aberta.
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { newLineInScene, suggestScene } from '../doc/commands/layouts.ts';
import { placeOf } from '../doc/model.ts';
import { SlidePicker, type PickTarget } from '../thumbnails/SlidePicker.tsx';
import { openScenePicker, scenePickerView, type ScenePickerView } from './state.ts';

const useStyles = makeStyles({
  form: { display: 'flex', flexDirection: 'column', gap: '8px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  wide: { width: '620px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

function ScenePickerDialog({ view }: { view: ScenePickerView }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('layouts.scenePicker'), [env]);
  const suggestion = useMemo(() => (doc ? suggestScene(doc, view.after) : null), [doc, view.after]);
  const [target, setTarget] = useState<PickTarget | null>(suggestion ? { kind: 'slide', slide: suggestion } : null);
  const close = (): void => openScenePicker(env.store, null);
  if (!doc) return null;
  const chapter = placeOf(doc.project, view.after)?.chapter;
  const n = placeOf(doc.project, view.after)?.number;
  const pick = (t: PickTarget | null): void => {
    if (!t || t.kind !== 'slide') return;
    close();
    env.store.getState().dispatch(newLineInScene, { after: view.after, scene: t.slide as SlideId });
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.wide} aria-label="Nova Fala na cena">
        <DialogBody>
          <DialogTitle>Nova Fala na cena…</DialogTitle>
          <DialogContent className={styles.form}>
            <span>
              {`Escolha um slide da cena: a fala nova herda o palco dela e entra logo depois do slide ${n ?? ''}.`}
            </span>
            {suggestion ? (
              <span className={styles.hint}>
                {`Sugestão: a última cena antes do corte (slide ${placeOf(doc.project, suggestion)?.number ?? ''}).`}
              </span>
            ) : null}
            <SlidePicker
              value={target}
              onChange={setTarget}
              onPick={pick}
              {...(chapter ? { chapter } : {})}
              height={340}
              autoFocus
              label="Cena da fala nova"
            />
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              disabled={!target || target.kind !== 'slide'}
              onClick={() => pick(target)}
              data-testid="scene-picker-ok"
            >
              Nova Fala
            </Button>
            <Button className={styles.coarse} onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function ScenePickerOverlay() {
  const view = useEditor((s) => scenePickerView(s.view));
  return view ? <ScenePickerDialog key={view.after} view={view} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'layouts.scenePicker', order: 42, component: ScenePickerOverlay },
];
