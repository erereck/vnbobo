/**
 * Comando **Versão nova do VNbobo** (`app.update` — PLANO_F7 §3, ID novo da F7): abre a janela da versão nova
 * quando há uma; senão procura agora (pedido da pessoa) e abre a janela com o resultado. Nunca instala: quem
 * instala é o "Atualizar agora" da janela. Fora do VNbobo portátil fica desabilitado.
 *
 * Entra pelo registro de comandos (`commands-ui/*.commands.ts`) — `commands-ui/update.commands.ts` é PEDIDO da U1
 * ao arquiteto do editor (a pasta `commands-ui/` não é da U1). Lugar na faixa: pedido (contorno: o aviso da
 * barra de status e Arquivo › Opções › Atualizações).
 */
import { ArrowSyncRegular } from '@fluentui/react-icons/svg/arrow-sync';
import type { UiCommand } from '../commands-ui/registry.ts';
import { updateModel, type UpdateModel } from './model.ts';

export const UPDATE_COMMAND_ID = 'app.update';

export function updateCommands(model: () => UpdateModel = updateModel): readonly UiCommand[] {
  return [
    {
      id: UPDATE_COMMAND_ID,
      label: 'Versão nova do VNbobo',
      tip: 'Mostra se há uma versão nova do VNbobo e o que mudou. Nada é instalado sem você clicar em "Atualizar agora".',
      icon: ArrowSyncRegular,
      // W20: sem o portátil no site
      needsServer: true,
      enabled: () => model().store.getState().status?.mode === 'portable',
      run: async () => {
        const m = model();
        const s = m.store.getState().status;
        if (s?.mode !== 'portable') return;
        if (!s.available && !s.job) await m.checkNow();
        m.openNotes();
      },
    },
  ];
}

export const UPDATE_COMMANDS: readonly UiCommand[] = updateCommands();
