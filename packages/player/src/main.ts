/**
 * Entrada do bundle do player (Vite). Registra o service worker (PWA: casca offline + capítulos
 * baixados) só no build de produção e fora do modo captura; sob automação (`navigator.webdriver`:
 * testes, fidelidade) só com `?sw=1` (teste do "Baixar capítulo" offline — G7).
 *
 * Atualização (G7): o service worker novo fica ESPERANDO (`registerType: 'prompt'`); o player
 * oferece "Atualizar" no título (`PlayerApp.offerUpdate`) — aceitar manda o novo assumir
 * (`messageSkipWaiting`) e a página recarrega quando ele passa a controlar. Nunca recarrega no meio
 * do jogo sem o jogador pedir. Na 1ª instalação o service worker assume a página na hora
 * (`clientsClaim`), sem recarregar: o "Baixar capítulo" já vale nesta visita.
 *
 * PE44 (depois da F8): nessa 1ª instalação o que o boot já tinha buscado SEM o service worker (o par `project.json` +
 * `build.json`, o `fonts.css` e as fontes, o pedaço e as imagens do começo) é buscado de novo por ele
 * (`sw-warm.ts#warmFirstVisit`) — offline depois de UMA visita, o jogo abre. Da 2ª visita em diante (já controlada) e
 * sem service worker: nada a mais.
 */
import { bootPlayer, parsePlayerUrl } from './index.ts';
import { removeBootNotice, removeFileNotice } from './version/file-notice.ts';
import { WARM_TIMING_BUFFER, browserWarmEnv, warmFirstVisit } from './sw-warm.ts';
import './style.css';
// F8 (S1): o CSS de cada tela extraída mora junto do módulo — importado DEPOIS da base (as regras na ordem de antes)
import './title/title.css';
import './saves/saves.css';
import './settings/settings.css';
import './chapters/chapters.css';
import './quickmenu.css';

// R1 (F7): o módulo carregou (endereço de verdade): o aviso do `file://` sai
removeFileNotice(document);
const root = document.getElementById('app') ?? document.body;
const params = parsePlayerUrl(location.search);

const app = bootPlayer({ root, params });
// W17 (J09): o player já montou o "Carregando…" dele (na mesma tarefa, antes de qualquer pintura): o estático sai
removeBootNotice(document);
app.catch((e: unknown) => {
  console.error(e);
});

const automation = navigator.webdriver === true && !params.sw;
if (import.meta.env.PROD && !params.still && 'serviceWorker' in navigator && !automation) {
  // PE44: 1ª instalação (nenhum service worker controla esta página ainda) — quando ele assumir, aquece o que o boot buscou
  if (!navigator.serviceWorker.controller) {
    try {
      performance.setResourceTimingBufferSize(WARM_TIMING_BUFFER);
    } catch {
      // sem a API: o aquecimento usa o que houver
    }
    navigator.serviceWorker.addEventListener(
      'controllerchange',
      () => {
        const controlledAt = performance.now();
        void app
          .then((a) => a.bootUrls())
          .then(({ gameBase, urls }) => warmFirstVisit(browserWarmEnv(window), { gameBase, extra: urls, controlledAt }))
          .catch(() => undefined);
      },
      { once: true },
    );
  }
  void import('workbox-window')
    .then(({ Workbox }) => {
      const wb = new Workbox('./sw.js');
      wb.addEventListener('waiting', () => {
        void app.then((a) =>
          a.offerUpdate(() => {
            // Recarrega quando o novo assumir. Não usa o `isUpdate` do evento `controlling` do Workbox: ele é
            // calculado no `register()` e fica `false` na visita em que o 1º service worker foi instalado
            // (assumiu pela `clientsClaim`) — aí "Atualizar" nunca recarregava (medido no Edge, G7).
            navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
            wb.messageSkipWaiting();
          }),
        );
      });
      return wb.register();
    })
    .catch((e: unknown) => console.warn('[vnbobo] service worker não registrado', e));
}
