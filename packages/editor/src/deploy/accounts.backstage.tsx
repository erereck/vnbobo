/**
 * Arquivo › **Contas de publicação** (F7, G6 — W15): a página do Backstage pelo ponto `*.backstage.tsx`
 * (`app/backstage/pages.ts`), com o MESMO painel da janela `deploy.accounts` (`AccountsPanel.tsx`). Vale também na tela
 * inicial (as contas são deste computador, não do projeto).
 */
import type { BackstagePageDef } from '../app/backstage/pages.ts';
import { AccountsBody } from './AccountsPanel.tsx';

function AccountsPage() {
  return (
    <div
      data-testid="deploy-accounts-page"
      style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '760px' }}
    >
      <AccountsBody />
    </div>
  );
}

export const BACKSTAGE_PAGES: readonly BackstagePageDef[] = [
  // W20: contas só no VNbobo para Windows (CORS, token sem o cofre do Windows — `needsServer`)
  { id: 'deploy.accounts', label: 'Contas de publicação', order: 50, component: AccountsPage, needsServer: true },
];
