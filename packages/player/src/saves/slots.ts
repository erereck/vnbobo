/**
 * A tela de SLOTS (Salvar/Carregar): os slots manuais (`player.saveSlots`, padrão 3, até 99) e, no Carregar, os
 * automáticos e o rápido; cada slot ocupado com "Código" e "Apagar"; no Carregar, "Colar código" e "Importar arquivo".
 * Extraído de `screens.ts` (`PlayerScreens.slots`) na F8 (S1, extração mecânica). Estilo: `saves.css`.
 *
 * F8.06 (onda 2a, F8_DESENHO §5.3):
 * - **páginas** de `SLOTS_PER_PAGE` (12) slots, com "Anterior"/"Próxima" (até 12 slots: uma página, como antes);
 * - **apagar** com confirmação; **sobrescrever** um slot ocupado só com confirmação (`confirm.ts`: foco inicial em
 *   "Voltar", Esc cancela, o foco volta ao slot);
 * - **miniatura** do momento (`SaveData.thumb` → a variante pequena do build, pela ligação `savesWiring`): imagem que
 *   sumiu ou site sem variante = slot sem miniatura;
 * - **revisita** (`Game.replayState`): o Salvar fica desabilitado, com o aviso.
 * - **lugar que não grava** (PE40, `saveBlockOf` — as telas de menu): a tela abre com os slots desligados e o aviso
 *   `PLACE_SAVE_TEXT` (como na revisita); no título desenhado (PE36) o aviso vem direto, sem a tela.
 * Saves antigos (slots 1–9 de antes da F8) aparecem e carregam como sempre.
 */
import type { Game } from '@vnbobo/runtime';
import type { ScreensHost } from '../screens.ts';
import { button, formatPlaytime, formatWhen, h, saveLabel, slotTitle } from '../ui.ts';
import { showPasteCode, showSaveCode } from './code.ts';
import { confirmDialog, type ConfirmHandle } from './confirm.ts';
import { pickSaveFile } from './file.ts';
import { loadSlot } from './import.ts';
import { isSaveRefusalError, PLACE_SAVE_TEXT, saveBlockOf, savesWiring, TITLE_SAVE_TEXT } from './wire.ts';

/** Slots por página da tela de slots (F8_DESENHO §5.3). */
export const SLOTS_PER_PAGE = 12;

/** Como reabrir a tela (a página e o controle que recebe o foco). */
export interface SlotsView {
  page?: number;
  /** `data-nv-action` do controle que recebe o foco ao abrir (o foco volta para onde estava). */
  focus?: string;
}

function requireGame(host: ScreensHost): Game {
  const g = host.game();
  if (!g) throw new Error('jogo ainda não carregou');
  return g;
}

/** Os slots da tela, na ordem: os manuais e, no Carregar, o rápido e os automáticos gravados. */
export function slotList(saveSlots: number, mode: 'save' | 'load', saved: readonly string[]): string[] {
  const n = Math.min(99, Math.max(1, saveSlots || 3));
  const slots: string[] = Array.from({ length: n }, (_, i) => String(i + 1));
  if (mode === 'load') {
    // saves de slots manuais além do número atual (o projeto diminuiu `saveSlots`): continuam carregáveis
    const extra = saved.filter((s) => /^\d+$/.test(s) && Number(s) > n).sort((a, b) => Number(a) - Number(b));
    slots.push(...extra);
    for (const s of saved) if (s === 'quick' || s.startsWith('auto')) slots.push(s);
  }
  return slots;
}

/** Salvar/Carregar: a lista de slots (`onBack` = o "Voltar" da tela). */
export async function showSlots(
  host: ScreensHost,
  mode: 'save' | 'load',
  onBack: () => void,
  view: SlotsView = {},
): Promise<void> {
  const game = requireGame(host);
  const doc = host.doc;
  const project = host.project;
  // PE36 (correção final): no título desenhado não há o que gravar — o aviso vem direto, sem a lista nem o
  // "Substituir o slot?" (antes a pergunta aparecia e só depois o runtime recusava)
  const block = mode === 'save' ? saveBlockOf(project, game) : null;
  if (block === 'title') {
    host.ui.toast(TITLE_SAVE_TEXT);
    onBack();
    return;
  }
  const wiring = savesWiring(doc);
  const infos = await host.storage.list().catch(() => []);
  const bySlot = new Map(infos.map((i) => [i.slot, i]));
  const slots = slotList(project.player.saveSlots, mode, [...bySlot.keys()]);
  const pages = Math.max(1, Math.ceil(slots.length / SLOTS_PER_PAGE));
  const page = Math.min(pages - 1, Math.max(0, view.page ?? 0));
  const shown = slots.slice(page * SLOTS_PER_PAGE, (page + 1) * SLOTS_PER_PAGE);
  const replay = block === 'replay';
  const place = block === 'place';
  const describeSlot = (slot: string): string => {
    const i = bySlot.get(slot);
    const label = i ? saveLabel(host.project, i) : '';
    const name = slotTitle(slot, project.chapters, label);
    // duas linhas (`white-space: pre-line`): o nome e, embaixo, capítulo · seção · data · tempo de jogo
    return i ? `${name}\n${label} · ${formatWhen(i.timestamp)} · ${formatPlaytime(i.playtimeMs)}` : `${name}\nvazio`;
  };
  const reopen = (next: SlotsView = {}): void => void showSlots(host, mode, onBack, { page, ...next });
  /** O diálogo aberto agora (o Voltar do Android o fecha antes da tela). */
  let asking: ConfirmHandle | null = null;
  const ask = async (spec: Parameters<typeof confirmDialog>[2], focusId: string): Promise<boolean> => {
    asking = confirmDialog(doc, s.el, spec, {
      returnFocus: () => s.el.querySelector<HTMLElement>(`[data-nv-action="${focusId}"]`),
    });
    const ok = await asking.answer;
    asking = null;
    return ok;
  };
  const save = async (slot: string): Promise<void> => {
    if (bySlot.has(slot)) {
      const ok = await ask(
        {
          title: `Substituir o ${slotTitle(slot, project.chapters).toLowerCase()}?`,
          message: 'O save que está nele será trocado pelo de agora.',
          confirmLabel: 'Substituir',
          danger: true,
        },
        `slot-${slot}`,
      );
      if (!ok) return;
    }
    sub.close();
    await game.save(slot).then(
      () => onBack(),
      (err: unknown) => {
        // PE36/PE40: o runtime recusa (`TitleSaveRefusedError`, `PlaceSaveRefusedError`): o aviso é a própria mensagem
        const text = err instanceof Error ? err.message : String(err);
        host.ui.toast(isSaveRefusalError(err) ? text : `Não foi possível salvar: ${text}`);
        onBack();
      },
    );
  };
  const remove = async (slot: string): Promise<void> => {
    const ok = await ask(
      {
        title: `Apagar o save do ${slotTitle(slot, project.chapters).toLowerCase()}?`,
        message: 'Isto não pode ser desfeito.',
        confirmLabel: 'Apagar',
        danger: true,
      },
      `delete-${slot}`,
    );
    if (!ok) return;
    try {
      await host.storage.remove(slot);
      host.ui.toast('Save apagado');
    } catch (e) {
      host.ui.toast(`Não foi possível apagar: ${e instanceof Error ? e.message : String(e)}`);
    }
    sub.close();
    // o foco volta ao slot (vazio agora); o rápido/automático some da lista — o foco vai ao Voltar
    reopen({ focus: slots.includes(slot) && /^\d+$/.test(slot) ? `slot-${slot}` : 'back' });
  };
  const thumb = (slot: string): HTMLElement | null => {
    const asset = bySlot.get(slot)?.thumb;
    const url = asset && wiring ? wiring.thumbUrl(asset) : null;
    if (!url) return null;
    const img = h(doc, 'img', {
      class: 'nvp-slot-thumb',
      attrs: { src: url, alt: '', 'aria-hidden': 'true', loading: 'lazy', decoding: 'async', draggable: 'false' },
    });
    // a miniatura que não carrega some (o slot continua)
    img.addEventListener('error', () => img.remove());
    return img;
  };
  const pager =
    pages > 1
      ? h(
          doc,
          'div',
          { class: 'nvp-row nvp-pager' },
          button(doc, {
            label: '‹ Anterior',
            id: 'page-prev',
            disabled: page === 0,
            onClick: () => {
              sub.close();
              reopen({ page: page - 1, focus: page - 1 === 0 ? 'page-next' : 'page-prev' });
            },
          }),
          h(doc, 'span', {
            class: 'nvp-small nvp-page',
            text: `Página ${page + 1} de ${pages}`,
            attrs: { 'aria-live': 'polite' },
          }),
          button(doc, {
            label: 'Próxima ›',
            id: 'page-next',
            disabled: page >= pages - 1,
            onClick: () => {
              sub.close();
              reopen({ page: page + 1, focus: page + 1 >= pages - 1 ? 'page-prev' : 'page-next' });
            },
          }),
        )
      : null;
  const s = host.ui.screen(
    'nvp-slots',
    h(doc, 'h2', { class: 'nvp-subtitle', text: mode === 'save' ? 'Salvar' : 'Carregar' }),
    replay ? h(doc, 'p', { class: 'nvp-small', text: 'Revisita: o jogo não grava agora.' }) : null,
    place ? h(doc, 'p', { class: 'nvp-small', attrs: { role: 'note' }, text: `${PLACE_SAVE_TEXT}.` }) : null,
    h(
      doc,
      'div',
      { class: 'nvp-list' },
      ...shown.map((slot) =>
        h(
          doc,
          'div',
          { class: 'nvp-slot' },
          thumb(slot),
          button(doc, {
            label: describeSlot(slot),
            id: `slot-${slot}`,
            disabled: replay || place || (mode === 'load' && !bySlot.has(slot)),
            onClick: () => {
              if (mode === 'save') void save(slot);
              else {
                sub.close();
                void loadSlot(host, slot);
              }
            },
          }),
          // código do save (DECISOES #9): ver, copiar, exportar arquivo
          bySlot.has(slot)
            ? button(doc, {
                label: 'Código',
                id: `code-${slot}`,
                onClick: () => {
                  sub.close();
                  void showSaveCode(host, slot, () => reopen({ focus: `code-${slot}` }));
                },
              })
            : null,
          bySlot.has(slot)
            ? button(doc, { label: 'Apagar', id: `delete-${slot}`, onClick: () => void remove(slot) })
            : null,
        ),
      ),
    ),
    pager,
    h(
      doc,
      'div',
      { class: 'nvp-row' },
      mode === 'load'
        ? button(doc, {
            label: 'Colar código',
            id: 'paste-code',
            onClick: () => {
              sub.close();
              showPasteCode(host, () => reopen({ focus: 'paste-code' }));
            },
          })
        : null,
      mode === 'load'
        ? button(doc, { label: 'Importar arquivo', id: 'import-file', onClick: () => pickSaveFile(host) })
        : null,
      button(doc, { label: 'Voltar', id: 'back', onClick: () => sub.back() }),
    ),
  );
  const sub = host.track(s, () => {
    // Voltar do Android com o diálogo aberto: fecha só o diálogo (a tela volta igual)
    if (asking) {
      asking.cancel();
      reopen({});
      return;
    }
    onBack();
  });
  if (view.focus) {
    const el = s.el.querySelector<HTMLButtonElement>(`[data-nv-action="${view.focus}"]`);
    // o controle de origem ficou desabilitado (o slot apagado no Carregar): o foco vai ao Voltar
    (el && !el.disabled ? el : s.el.querySelector<HTMLElement>('[data-nv-action="back"]'))?.focus();
  } else {
    // F8 (fechamento, AC (10)): foco inicial dentro da tela — o 1º slot ativo (no Carregar, o 1º com save); nenhum
    // ativo (revisita, nada gravado): o Voltar
    const first = [...s.el.querySelectorAll<HTMLButtonElement>('[data-nv-action^="slot-"]')].find((b) => !b.disabled);
    (first ?? s.el.querySelector<HTMLElement>('[data-nv-action="back"]'))?.focus({ preventScroll: true });
  }
}
