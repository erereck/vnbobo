/**
 * Janela **"Concluir migração antes"** da Nova Fala vinculada (dono: V03 — docs/PLANO_F5.md regra 8 e V03;
 * EDITOR §8.4): num projeto IMPORTADO ainda "em migração", a próxima importação regravaria os slides — falas
 * novas (slides vinculados) se perderiam. Antes de criar, a janela explica e oferece concluir a migração (o
 * projeto passa a ser só do editor; o importador não o regrava mais — não há como desfazer pela interface) ou
 * cancelar. Concluída, a ação que esperava (a Nova Fala, o colar do Modo Roteiro) roda.
 *
 * Aberta por `askMigrationFirst` (`speech/state.ts`); enquanto aberta é MODAL (`openModal`).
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
import { migrationDoneText } from '../app/backstage/actions.ts';
import { useEffect, useState } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import { concludeMigrationNow } from '../io/save.ts';
import { patchIoView } from '../io/view.ts';
import { MIGRATE_MODAL } from './ids.ts';
import { finishMigrationAsk, speechExt } from './state.ts';

const useStyles = makeStyles({
  text: { display: 'flex', flexDirection: 'column', gap: '8px', fontSize: tokens.fontSizeBase300 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  wide: { width: '520px', maxWidth: 'calc(100vw - 32px)' },
  coarse: { '@media (pointer: coarse)': { minHeight: '44px' } },
});

function MigrateDialog({ what }: { what: string }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [busy, setBusy] = useState(false);
  useEffect(() => env.store.getState().openModal(MIGRATE_MODAL), [env]);
  const cancel = (): void => finishMigrationAsk(env.store, false);
  const conclude = async (): Promise<void> => {
    setBusy(true);
    const r = await concludeMigrationNow(env.store);
    setBusy(false);
    if (r.status === 'saved') {
      patchIoView(env.store, { migrating: false });
      env.store.getState().notify('info', migrationDoneText(env.store.getState().doc?.project.title, true));
      finishMigrationAsk(env.store, true);
      return;
    }
    env.store
      .getState()
      .notify(
        'warning',
        `Não foi possível concluir a migração: ${'message' in r && r.message ? r.message : r.status}. A fala não foi criada.`,
      );
    finishMigrationAsk(env.store, false);
  };
  return (
    <Dialog open modalType="alert" onOpenChange={(_, d) => !d.open && cancel()}>
      <DialogSurface className={styles.wide} data-testid="speech-migrate">
        <DialogBody>
          <DialogTitle>Concluir migração antes de {what}?</DialogTitle>
          <DialogContent className={styles.text}>
            <span>
              Este projeto foi importado de uma apresentação e ainda está "em migração": uma nova importação regravaria
              os slides, e as falas criadas aqui se perderiam.
            </span>
            <span>
              Para {what}, conclua a migração: o projeto passa a ser só do editor e o importador não o regrava mais.
            </span>
            <span className={styles.hint}>Isto não tem como ser desfeito pelo editor (o projeto é gravado agora).</span>
          </DialogContent>
          <DialogActions>
            <Button
              appearance="primary"
              className={styles.coarse}
              disabled={busy}
              onClick={() => void conclude()}
              data-testid="speech-migrate-conclude"
            >
              Concluir migração e {what}
            </Button>
            <Button className={styles.coarse} onClick={cancel} disabled={busy}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function MigrateOverlay() {
  const env = useEditorEnv();
  const what = useEditor((s) => speechExt(s.view).migrate?.what ?? null);
  // ganchos de diagnóstico dos cenários no Edge (`e2e/V03-*.ts`): só com o gancho de teste do app, à parte
  useEffect(() => {
    const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
    const hook = w.__vnboboEditor;
    if (!hook) return;
    let live = true;
    void import('./test-hooks.ts').then((m) => {
      if (live) hook['speech'] = m.speechTestHooks(env.store, env.assets);
    });
    return () => {
      live = false;
    };
  }, [env]);
  return what ? <MigrateDialog what={what} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: MIGRATE_MODAL, order: 45, component: MigrateOverlay }];
