/**
 * O ARQUIVO do save: "Importar arquivo" (o seletor de arquivos do sistema) e a leitura do arquivo (o `.txt` exportado
 * ou um JSON de `SaveData`; grande demais nem é lido). Extraído de `screens.ts` (`PlayerScreens.pickSaveFile`/
 * `importFile`) na F8 (S1, extração mecânica — nada mudou para o jogador). Dono depois do S1: F8.06.
 */
import type { ScreensHost } from '../screens.ts';
import { SAVE_TEXT_MAX_CHARS, SAVE_TOO_BIG_TEXT, SaveImportError, parseSaveText } from '../savecode.ts';
import { h } from '../ui.ts';
import { importSave } from './import.ts';

/** "Importar arquivo": o seletor de arquivos do sistema (no mesmo gesto do toque). */
export function pickSaveFile(host: ScreensHost, onBack?: () => void): void {
  const input = h(host.doc, 'input', {
    attrs: { type: 'file', accept: '.txt,.json,text/plain,application/json', 'data-nv-ui': '' },
  });
  input.style.display = 'none';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    input.remove();
    if (file) void importSaveFile(host, file, onBack);
  });
  input.addEventListener('cancel', () => input.remove());
  host.ui.el.appendChild(input);
  input.click();
}

/** Lê um arquivo de save (gancho de teste também). `onBack` = para onde o "Voltar" do slot cheio leva. */
export async function importSaveFile(host: ScreensHost, file: Blob, onBack?: () => void): Promise<void> {
  const project = host.project;
  // W18 (MAL-02): o arquivo grande demais nem é lido (o `file.text()` de um arquivo de centenas de MB trava o celular)
  if (file.size > SAVE_TEXT_MAX_CHARS) {
    host.ui.toast(SAVE_TOO_BIG_TEXT);
    return;
  }
  let text: string;
  try {
    text = await file.text();
  } catch {
    host.ui.toast('Não foi possível ler o arquivo');
    return;
  }
  try {
    const save = parseSaveText(text, project.id, project.title);
    await importSave(host, save, onBack ?? (() => undefined));
  } catch (e) {
    host.ui.toast(e instanceof SaveImportError ? e.message : 'Não foi possível ler o arquivo');
  }
}
