/**
 * "Recuperar alterações não salvas?" (docs/EDITOR.md §8.5 — o AutoRecuperação do Office): o que
 * os botões da pergunta fazem, fora do React (a janela é `app/backstage/persistence.overlay.tsx`).
 *
 * - **Recuperar**: os BYTES dos assets inseridos e não gravados voltam ao `PendingAssets` ANTES de
 *   o documento mudar (o palco desenha o slide recuperado logo depois do despacho, e a imagem
 *   precisa já sair pela URL `blob:` — o servidor/pasta só tem o arquivo depois do Salvar); depois,
 *   o comando `applyJournal` (UMA entrada: Ctrl+Z volta ao que está no disco). O diário continua
 *   até a próxima gravação (o autosave liga aqui).
 * - **Descartar**: apaga o diário e os bytes guardados; o autosave liga do zero.
 * - **"Não salvar"** ao trocar de projeto/fechar: o diário daquele projeto deixa de valer.
 */
import type { AssetId } from '@vnbobo/format';
import type { EditorStore } from '../doc/store.ts';
import { loadScripts } from './doc-files.ts';
import { applyJournal, journalKeyOf } from './journal.ts';
import { autosaveOfSession, journalOfSession, OFFER_EXT, recoveryOfferOf, startSessionAutosave } from './open.ts';
import { pendingOfSession } from './pending-assets.ts';
import { sessionOf } from './session.ts';
import { patchIoView } from './view.ts';

/** Aplica o diário oferecido na abertura. `false` = nada a recuperar (ou o comando foi recusado). */
export async function recoverJournal(store: EditorStore): Promise<boolean> {
  const session = sessionOf(store);
  const offer = recoveryOfferOf(session);
  const journal = journalOfSession(session);
  if (!offer || !journal) return false;
  const pending = pendingOfSession(session);
  const blobs = await journal.blobs(offer.key).catch(() => []);
  const added: AssetId[] = [];
  for (const b of blobs) {
    if (pending.has(b.asset)) continue;
    pending.put(b.asset, b.file, b.blob);
    added.push(b.asset);
  }
  // F6 (L01): um script EXCLUÍDO no diário precisa estar lido para a exclusão valer na próxima gravação
  if (offer.removedFiles?.length) await loadScripts(store, offer.removedFiles);
  const ok = store.getState().dispatch(applyJournal, {
    ...(offer.project ? { project: offer.project } : {}),
    slides: offer.slides,
    ...(offer.data ? { data: offer.data } : {}),
    ...(offer.files ? { files: offer.files } : {}),
    ...(offer.removedFiles ? { removedFiles: offer.removedFiles } : {}),
  });
  if (ok)
    store.getState().notify('info', 'Alterações recuperadas. Salve para mantê-las (Ctrl+Z desfaz a recuperação).');
  else pending.delete(added);
  session.ext.delete(OFFER_EXT);
  patchIoView(store, { recovery: null });
  startSessionAutosave(store, session, journal);
  return ok;
}

/** Descarta o diário oferecido (e os bytes guardados com ele). */
export async function discardRecoveryOffer(store: EditorStore): Promise<void> {
  const session = sessionOf(store);
  const offer = recoveryOfferOf(session);
  const journal = journalOfSession(session);
  if (offer && journal) {
    await journal.delete(offer.key).catch(() => undefined);
    await journal.deleteBlobs(offer.key).catch(() => undefined);
  }
  session.ext.delete(OFFER_EXT);
  patchIoView(store, { recovery: null });
  if (journal) startSessionAutosave(store, session, journal);
}

/** "Não salvar" na troca de projeto: para o autosave e apaga o diário do projeto aberto. */
export async function discardSessionJournal(store: EditorStore): Promise<void> {
  const session = sessionOf(store);
  const journal = journalOfSession(session);
  const doc = store.getState().doc;
  if (!journal || !doc) return;
  const key = journalKeyOf(session, doc.project.id);
  autosaveOfSession(session)?.stop();
  await journal.delete(key).catch(() => undefined);
  await journal.deleteBlobs(key).catch(() => undefined);
}
