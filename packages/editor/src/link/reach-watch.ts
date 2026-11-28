/**
 * Liga ao store as frases do SLIDE VINCULADO que dependem do antes × depois de uma entrada NOVA da
 * história (comando, lote ou transação confirmada — não desfazer/refazer):
 *
 * - o ALCANCE (`reach.ts`): compara o palco resolvido de antes × depois e diz na barra, na MESMA mensagem do
 *   comando, onde mais a edição valeu ("mudou também 11 falas…");
 * - a OFERTA de tirar da fala nova o que a animação do slide de cima faz sair (`exit-offer.ts`), com o
 *   botão "Tirar daqui em diante" (o comando `link.removeExited`, desfazível).
 *
 * As frases entram pelo `noteEntry` do store (W9, pedidos 6 da V02 e 8 da V05): vão para a mensagem DAQUELA
 * entrada da história mesmo que o gesto já tenha fechado (uma janela que fecha no mesmo clique) e saem com o
 * Ctrl+Z dela. A edição de objeto do palco (o caminho rápido do `reach.ts`, ~1 ms) calcula numa microtarefa; a
 * edição do LAYOUT ("Todas as falas com o layout X", Slide Mestre — resolve o antes e o depois de todas as falas
 * daquele layout: ~80–100 ms com 800 falas no Edge) calcula DEPOIS do quadro (`setTimeout`), fora do gesto.
 */
import { applyPatches, type Patch } from 'immer';
import { removeExited, usesF5 } from '../doc/commands/link.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { EditorStore, MessageAction } from '../doc/store.ts';
import { exitOffer, exitOfferText } from './exit-offer.ts';
import { reachOf, reachText } from './reach.ts';

/** A entrada mexe nos layouts do projeto (a frase do alcance resolve as falas deles: cara). */
function touchesLayouts(patches: readonly Patch[]): boolean {
  return patches.some((p) => p.path[0] === 'project' && (p.path[1] === 'layouts' || p.path.length === 1));
}

/** Liga os avisos do vínculo a um store; devolve o "desligar". */
export function installReachWatch(store: EditorStore): () => void {
  return store.subscribe((s, prev) => {
    if (s.history === prev.history || !s.doc || !usesF5(s.doc)) return;
    const top = s.history.past.at(-1);
    if (!top || top === prev.history.past.at(-1)) return; // desfazer (ou nada novo no topo)
    if (top === prev.history.future.at(-1)) return; // refazer
    const grew = s.history.past.length > prev.history.past.length;
    const before: EditorDoc =
      grew && prev.doc && prev.doc !== s.doc ? prev.doc : (applyPatches(s.doc, top.inverse as Patch[]) as EditorDoc);
    const after = s.doc;
    const current = s.selection.slide;
    const previous = prev.selection.slide;
    const patches = top.patches as Patch[];
    const say = (): void => {
      const reach = reachOf(before, after, patches, current);
      const text = reach ? reachText(after, reach) : null;
      const offer = exitOffer(before, after, current, previous);
      const st = store.getState();
      if (text) st.noteEntry(top.id, 'info', text);
      if (offer && st.doc === after) {
        st.noteEntry(top.id, 'info', exitOfferText(after, offer), {
          label: 'Tirar daqui em diante',
          command: removeExited as unknown as MessageAction['command'],
          args: offer,
        });
      }
    };
    if (touchesLayouts(patches)) setTimeout(say, 0);
    else queueMicrotask(say);
  });
}
