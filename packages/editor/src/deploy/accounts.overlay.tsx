/**
 * Janela **Contas de publicação** (`deploy.accounts`; F7): o painel `AccountsPanel.tsx` (as contas DESTE computador
 * com "Esquecer" e o "Conectar" por hospedagem) numa janela — aberta pelo comando (Pesquisar comandos: "contas",
 * "token"), por "Publicar ▾ › Contas de publicação…" na faixa, pelo link "Contas de publicação…" da janela do Publicar
 * e pela configuração de um destino. O mesmo painel é a página Arquivo › Contas de publicação (W15, G6 —
 * `accounts.backstage.tsx`).
 *
 * Por cima da janela do Publicar (EMPILHADA — W15): ao fechar (Fechar, Esc ou clique fora) o foco VOLTA ao link que a
 * abriu e a janela de baixo continua acessível (sem `aria-hidden`) — conferido no Edge (`e2e/F7-D2-publish.ts`).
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
} from '@fluentui/react-components';
import { useEffect } from 'react';
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { EditorState, EditorStore } from '../doc/store.ts';
import { useKeepFocusInside, useReturnFocus } from '../app/return-focus.ts';
import { AccountsBody } from './AccountsPanel.tsx';
import type { HostId } from './protocol.ts';

/** `view.ext[ACCOUNTS_EXT]`. */
export const ACCOUNTS_EXT = 'deploy.accounts';

interface AccountsView {
  readonly open: boolean;
  readonly epoch: number;
  readonly host: HostId;
}

const CLOSED: AccountsView = { open: false, epoch: -1, host: 'github' };

export function accountsView(s: Pick<EditorState, 'view' | 'epoch'>): AccountsView {
  const v = s.view.ext[ACCOUNTS_EXT] as AccountsView | undefined;
  return v && v.epoch === s.epoch ? v : CLOSED;
}

/** Abre a janela Contas de publicação (na aba da hospedagem). */
export function openAccounts(store: EditorStore, host: HostId = 'github'): void {
  const s = store.getState();
  s.setViewExt(ACCOUNTS_EXT, { open: true, epoch: s.epoch, host } satisfies AccountsView);
}

export function closeAccounts(store: EditorStore): void {
  const s = store.getState();
  s.setViewExt(ACCOUNTS_EXT, { ...accountsView(s), open: false, epoch: s.epoch } satisfies AccountsView);
}

const useStyles = makeStyles({
  surface: { width: '720px', maxWidth: 'calc(100vw - 32px)' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    maxHeight: 'calc(100vh - 220px)',
    overflowY: 'auto',
    '& > *': { flexShrink: 0 },
  },
});

function AccountsDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const v = useEditor((s) => accountsView(s));
  useEffect(() => env.store.getState().openModal('deploy.accounts'), [env]);
  // empilhada por cima do Publicar: ao fechar, o foco volta ao link que a abriu (a janela de baixo volta a ser a da vez)
  useReturnFocus();
  // conectar/esquecer troca o conteúdo (o botão focado some): o foco volta à janela, não ao `<body>`
  const surfaceRef = useKeepFocusInside<HTMLDivElement>();
  const close = (): void => closeAccounts(env.store);
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface
        ref={surfaceRef as never}
        className={styles.surface}
        aria-label="Contas de publicação"
        data-testid="deploy-accounts-dialog"
      >
        <DialogBody>
          <DialogTitle>Contas de publicação</DialogTitle>
          <DialogContent className={styles.content}>
            <AccountsBody initialHost={v.host} />
          </DialogContent>
          <DialogActions>
            <Button onClick={close}>Fechar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function AccountsOverlay() {
  const open = useEditor((s) => accountsView(s).open);
  return open ? <AccountsDialog /> : null;
}

// W20: contas só no VNbobo para Windows (`needsServer`)
export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'deploy.accounts', order: 45, component: AccountsOverlay, needsServer: true },
];
