/**
 * Janela **Excluir o HUD do capítulo?** (F6 — PLANO_F6 L01, F6_DESENHO §D5.6 "Proteção"): o Delete/Excluir Slide
 * sobre o slide do HUD de um capítulo (`Chapter.hud.slide`) PERGUNTA antes, porque o HUD aparece por cima de TODOS
 * os slides do capítulo (placar, vida, mochila). Excluir mesmo assim = o `deleteSlides` de sempre, que limpa o
 * `Chapter.hud` na MESMA entrada de desfazer (com aviso na barra).
 *
 * Aberta por `openHudDelete` — de TODO caminho da interface que exclui o slide do HUD: Delete/Excluir Slide
 * (`deleteSlidesFromUi`), Excluir e Redirecionar… (com o destino escolhido) e Remover Seção e Slides (a seção inteira,
 * `sectionActions.remove`); confirmar faz a MESMA exclusão que foi pedida. MODAL enquanto aberta.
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
import { useEffect } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { hudChapterOf } from '../doc/f6.ts';
import { deleteSlidesFromUi, hudDeleteView, openHudDelete, type HudDeleteView } from './delete.ts';
import { sectionActions } from './sections.ts';

const useStyles = makeStyles({
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  wide: { width: '480px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

function HudDeleteDialog({ ask }: { ask: HudDeleteView }) {
  const ids: readonly SlideId[] = ask.ids;
  const env = useEditorEnv();
  const styles = useStyles();
  const project = useEditor((s) => s.doc?.project ?? null);
  useEffect(() => env.store.getState().openModal('thumbnails.hudDelete'), [env]);
  const close = (): void => openHudDelete(env.store, null);
  if (!project) return null;
  const chapters = [...new Set(ids.flatMap((id) => hudChapterOf(project, id) ?? []))];
  const names = chapters.map((c) => `"${c.title || c.id}"`).join(', ');
  const many = chapters.length > 1;
  const confirm = (): void => {
    close();
    if (ask.section) sectionActions.remove(env, ask.section, true, { hudConfirmed: true });
    else deleteSlidesFromUi(env, ids, ask.retargetTo, { hudConfirmed: true });
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.wide} aria-label="Excluir o HUD do capítulo">
        <DialogBody>
          <DialogTitle>Excluir o HUD do capítulo?</DialogTitle>
          <DialogContent>
            <p>
              {`${ask.section ? 'A seção tem o slide do HUD. ' : ''}Isto apaga o HUD ${many ? 'dos capítulos' : 'do capítulo'} ${names}: o placar, a vida e a mochila deixam de aparecer por cima dos slides ${many ? 'deles' : 'dele'}.`}
            </p>
            <span className={styles.hint}>Ctrl+Z desfaz.</span>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" className={styles.coarse} onClick={confirm} data-testid="hud-delete-confirm">
              Excluir o HUD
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

function HudDeleteOverlay() {
  const state = useEditor((s) => hudDeleteView(s.view));
  return state ? <HudDeleteDialog ask={state} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'thumbnails.hudDelete', order: 41, component: HudDeleteOverlay }];
