/**
 * Carregar um slot e GUARDAR um save importado (código colado ou arquivo) — com a escolha de qual slot substituir
 * quando todos estão cheios. Extraído de `screens.ts` (`PlayerScreens.loadSlot`/`importSave`) na F8 (S1, extração
 * mecânica — nada mudou para o jogador: mesmos rótulos, ações `data-nv-action` e navegação). Dono depois do S1: F8.06
 * (onda 2a: confirmar sobrescrita/apagar, páginas de slots).
 */
import type { SaveData } from '@vnbobo/format';
import type { ScreensHost } from '../screens.ts';
import { button, formatWhen, h, saveLabel } from '../ui.ts';

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Carrega um slot (save inexistente = aviso). */
export async function loadSlot(host: ScreensHost, slot: string): Promise<void> {
  const save = await host.storage.read(slot);
  if (!save) {
    host.ui.toast('Save não encontrado');
    return;
  }
  await host.loadSave(save);
}

/**
 * Save importado (código colado ou arquivo): vai para o 1º slot manual VAZIO (todos cheios: o
 * jogador escolhe qual substituir) e o jogo continua dele na hora — e "Continuar" também o acha.
 */
export async function importSave(host: ScreensHost, save: SaveData, onBack: () => void): Promise<void> {
  const doc = host.doc;
  const infos = await host.storage.list().catch(() => []);
  const used = new Set(infos.map((i) => i.slot));
  const n = Math.max(1, host.project.player.saveSlots || 3);
  const manual = Array.from({ length: n }, (_, i) => String(i + 1));
  const free = manual.find((x) => !used.has(x));
  const put = async (slot: string): Promise<void> => {
    try {
      await host.storage.write({ ...save, slotId: slot });
    } catch (e) {
      host.ui.toast(`Não foi possível guardar o save: ${errorMessage(e)}`);
      return;
    }
    host.ui.toast(`Save colocado no Slot ${slot}`);
    host.clearScreens();
    await loadSlot(host, slot);
  };
  if (free) {
    await put(free);
    return;
  }
  const s = host.ui.screen(
    'nvp-slots',
    h(doc, 'h2', { class: 'nvp-subtitle', text: 'Guardar em qual slot?' }),
    h(doc, 'p', { class: 'nvp-small', text: 'Os slots estão cheios: o save escolhido será substituído.' }),
    h(
      doc,
      'div',
      { class: 'nvp-list' },
      ...manual.map((slot) => {
        const i = infos.find((x) => x.slot === slot);
        return button(doc, {
          label: `Slot ${slot}${i ? `\n${saveLabel(host.project, i)} · ${formatWhen(i.timestamp)}` : ''}`,
          id: `import-slot-${slot}`,
          onClick: () => {
            sub.close();
            void put(slot);
          },
        });
      }),
    ),
    button(doc, { label: 'Voltar', id: 'back', onClick: () => sub.back() }),
  );
  const sub = host.track(s, onBack);
}
