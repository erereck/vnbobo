/**
 * W20 (R1-03) — o editor aberto numa aba enquanto o site é republicado (GitHub Pages): os pedaços e Workers com nome
 * novo (hash) dão 404 na aba velha. A frase diz o que fazer (recarregar) e que o projeto está salvo. PURO.
 */

/** O que fazer quando um pedaço do editor não carrega. */
export const STALE_TEXT =
  'O editor foi atualizado enquanto esta página estava aberta. Salve (Ctrl+B) e recarregue a página (F5) para continuar.';

/** "O verificador parou: …" — sem mensagem (erro de carga do Worker) acrescenta o que fazer. */
export function workerStoppedText(who: string, message: string): string {
  return message ? `${who} parou: ${message}` : `${who} parou: o Worker não carregou. ${STALE_TEXT}`;
}

/** Liga o aviso de pedaço que não carregou (`vite:preloadError`). Devolve a função que desliga. */
export function installStaleGuard(
  notify: (text: string) => void,
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
): () => void {
  let told = false;
  const on = (ev: Event): void => {
    ev.preventDefault();
    if (told) return;
    told = true;
    notify(STALE_TEXT);
  };
  target.addEventListener('vite:preloadError', on);
  return () => target.removeEventListener('vite:preloadError', on);
}
