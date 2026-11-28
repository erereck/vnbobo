/**
 * O CÓDIGO do save (DECISOES #9): ver/copiar/exportar o de um slot e "Colar código" (recusa código de outro jogo com
 * mensagem clara). Extraído de `screens.ts` (`PlayerScreens.saveCode`/`pasteCode`) na F8 (S1, extração mecânica —
 * nada mudou para o jogador). Dono depois do S1: F8.06.
 */
import type { ScreensHost } from '../screens.ts';
import {
  SaveImportError,
  copyText,
  downloadText,
  encodeSaveCode,
  parseSaveText,
  saveFileName,
  saveFileText,
} from '../savecode.ts';
import { button, formatWhen, h, saveLabel } from '../ui.ts';
import { importSave } from './import.ts';

/** Mostra o código do save de um slot: copiar e exportar ARQUIVO. */
export async function showSaveCode(host: ScreensHost, slot: string, onBack: () => void): Promise<void> {
  const doc = host.doc;
  const project = host.project;
  const save = await host.storage.read(slot).catch(() => null);
  if (!save) {
    host.ui.toast('Save não encontrado');
    onBack();
    return;
  }
  const code = encodeSaveCode(save);
  const area = h(doc, 'textarea', {
    class: 'nvp-input nvp-code',
    attrs: { readonly: '', rows: '3', 'data-nv-ui': '', 'data-nv-action': 'code-text', spellcheck: 'false' },
  });
  area.value = code;
  const s = host.ui.screen(
    'nvp-savecode',
    h(doc, 'h2', { class: 'nvp-subtitle', text: 'Código do save' }),
    h(doc, 'p', {
      class: 'nvp-small',
      text: `${/^\d+$/.test(slot) ? `Slot ${slot}` : 'Automático'} · ${saveLabel(host.project, save)} · ${formatWhen(save.timestamp)}`,
    }),
    area,
    h(doc, 'p', {
      class: 'nvp-small',
      text: 'Guarde o código ou o arquivo: em Carregar → Colar código (ou Importar arquivo), o jogo volta daqui — em outro aparelho também.',
    }),
    h(
      doc,
      'div',
      { class: 'nvp-row' },
      button(doc, {
        label: 'Copiar',
        primary: true,
        id: 'copy-code',
        onClick: () =>
          void copyText(doc, code, area).then((ok) =>
            host.ui.toast(ok ? 'Código copiado' : 'Não deu para copiar: selecione o texto e copie'),
          ),
      }),
      button(doc, {
        label: 'Exportar arquivo',
        id: 'export-file',
        onClick: () => {
          downloadText(doc, saveFileName(project, slot), saveFileText(project, save, code));
          host.ui.toast('Arquivo do save baixado');
        },
      }),
      button(doc, { label: 'Voltar', id: 'back', onClick: () => sub.back() }),
    ),
  );
  const sub = host.track(s, onBack);
}

/** "Colar código": caixa de texto + Carregar (recusa código de outro jogo com mensagem clara). */
export function showPasteCode(host: ScreensHost, onBack: () => void): void {
  const doc = host.doc;
  const project = host.project;
  const area = h(doc, 'textarea', {
    class: 'nvp-input nvp-code',
    attrs: {
      rows: '3',
      'data-nv-ui': '',
      'data-nv-action': 'paste-text',
      spellcheck: 'false',
      autocomplete: 'off',
      placeholder: 'Cole aqui o código do save (começa com NV1.)',
    },
  });
  const error = h(doc, 'p', { class: 'nvp-small nvp-error', attrs: { role: 'alert' } });
  const nav = doc.defaultView?.navigator as Navigator | undefined;
  const tryLoad = (): void => {
    try {
      const save = parseSaveText(area.value, project.id, project.title);
      sub.close();
      void importSave(host, save, onBack);
    } catch (e) {
      error.textContent = e instanceof SaveImportError ? e.message : 'Não foi possível ler o código.';
    }
  };
  const s = host.ui.screen(
    'nvp-paste',
    h(doc, 'h2', { class: 'nvp-subtitle', text: 'Colar código' }),
    area,
    error,
    h(
      doc,
      'div',
      { class: 'nvp-row' },
      nav?.clipboard?.readText
        ? button(doc, {
            label: 'Colar',
            id: 'paste-clipboard',
            onClick: () =>
              void nav.clipboard.readText().then(
                (t) => {
                  area.value = t;
                  error.textContent = '';
                },
                () => (error.textContent = 'Toque e segure na caixa para colar.'),
              ),
          })
        : null,
      button(doc, { label: 'Carregar', primary: true, id: 'paste-load', onClick: tryLoad }),
      button(doc, { label: 'Voltar', id: 'back', onClick: () => sub.back() }),
    ),
  );
  const sub = host.track(s, onBack);
}
