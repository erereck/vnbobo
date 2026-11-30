/**
 * Comando `file.screenplayUpdate` (Arquivo › Atualizar do roteiro — F8.03c, pedido 3): aparece na Pesquisar comandos e
 * pode ir para o Acesso Rápido; abre a página do Arquivo. Só habilitado em projeto GERADO do roteiro, aberto pelo
 * servidor local (a consulta é a mesma da barra de status — `generated.ts`).
 */
import { requestBackstagePage } from '../app/backstage/pages.ts';
import type { UiCommand } from '../commands-ui/registry.ts';
import { isKnownGenerated } from './generated.ts';

/** O mesmo ID da página em `screenplay.backstage.tsx` (aqui sem importar o componente). */
const PAGE_ID = 'screenplay.update';

export const SCREENPLAY_COMMANDS: readonly UiCommand[] = [
  {
    id: 'file.screenplayUpdate',
    // W20: o compilador do roteiro roda no Node
    needsServer: true,
    label: 'Atualizar do roteiro',
    tip: 'Gera de novo este projeto a partir do roteiro em texto (os arquivos .vnr), mantendo os ajustes feitos aqui.',
    keywords: ['roteiro', 'vnr', 'gerar', 'regerar', 'atualizar', 'script'],
    enabled: (env) => env.store.getState().doc !== null && isKnownGenerated(env.store),
    run: (env) => requestBackstagePage(env.store, PAGE_ID),
  },
];
