/**
 * Arquivo › **Atualizar do roteiro** (F8.03c): a página do Backstage pelo ponto `*.backstage.tsx`
 * (`app/backstage/pages.ts`) — só com projeto aberto e só em projeto GERADO do roteiro (`when`, pedido 3 da F8.03c).
 * Dono: F8.03c.
 */
import type { BackstagePageDef } from '../app/backstage/pages.ts';
import { loadScreenplayStatus } from './generated.ts';
import { UpdatePanel } from './UpdatePanel.tsx';

function UpdatePage() {
  return <UpdatePanel />;
}

export const SCREENPLAY_PAGE_ID = 'screenplay.update';

export const BACKSTAGE_PAGES: readonly BackstagePageDef[] = [
  {
    id: SCREENPLAY_PAGE_ID,
    label: 'Atualizar do roteiro',
    order: 20,
    needsDoc: true,
    // W20: o compilador do roteiro roda no Node (`needsServer`)
    needsServer: true,
    when: async (env) => !!(await loadScreenplayStatus(env.store))?.generated,
    component: UpdatePage,
  },
];
