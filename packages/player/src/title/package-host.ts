/**
 * O HOSPEDEIRO do pacote Windows (F8.10; F8_DESENHO §5.1 e §6): o servidor do pacote (`cli/src/windows/jogo.ts`) serve
 * o `index.html` com `<meta name="vnbobo-host" content="windows">`; com ela, o jogo SABE SAIR — `capabilities.quit` faz
 * `POST /__vnbobo/sair` (com o cabeçalho `X-VNbobo-Jogo`, que uma página de outra origem não manda) e o servidor fecha a
 * janela do navegador do jogo e depois a si mesmo. Sem a marca (o site publicado), nada muda: nenhum "Sair".
 *
 * - `packageHost(doc)`: o `GameHost` para o `PlayerApp` (`PlayerDeps.host`) — a ligação no `main.ts`/`app.ts` é do
 *   arquiteto de plantão (pedido 1 da F8.10 no `player/CONTRACT.md`).
 * - `adoptPackageHost(capabilities, doc)`: o CONTORNO até lá — o título (`title.ts#showTitle`, que roda antes do jogo
 *   começar) e o menu `quit` (`menus.ts`) acrescentam o `quit` ao objeto de capacidades que o app já repassa ao jogo
 *   (o mesmo objeto: o `quitlessSlide` do runtime passa a manter o "Sair" desenhado). Com a ligação feita, não faz nada.
 */
import type { GameHost, HostCapabilities } from '@vnbobo/runtime';

/** Nome da meta que o servidor do pacote põe no `index.html`. */
export const PACKAGE_HOST_META = 'vnbobo-host';
/** Valor da meta no pacote Windows. */
export const PACKAGE_HOST_WINDOWS = 'windows';
/** Rota do "Sair" no servidor do pacote. */
export const PACKAGE_QUIT_PATH = '/__vnbobo/sair';
/** Cabeçalho que o servidor exige nas rotas de ação. */
export const PACKAGE_ACTION_HEADER = 'X-VNbobo-Jogo';

/** A página foi servida pelo pacote Windows? */
export function isPackageHost(doc: Document): boolean {
  const meta = doc.querySelector(`meta[name="${PACKAGE_HOST_META}"]`);
  return meta?.getAttribute('content') === PACKAGE_HOST_WINDOWS;
}

/** O `quit` do pacote (`null` fora dele): pede ao servidor para fechar a janela e o servidor. */
export function packageQuit(doc: Document): (() => Promise<void>) | null {
  if (!isPackageHost(doc)) return null;
  return async () => {
    const win = doc.defaultView;
    if (!win) throw new Error('sem janela');
    const url = new URL(PACKAGE_QUIT_PATH, doc.baseURI).href;
    const r = await win.fetch(url, {
      method: 'POST',
      headers: { [PACKAGE_ACTION_HEADER]: 'sair' },
      cache: 'no-store',
    });
    if (!r.ok) throw new Error(`o servidor do jogo respondeu ${r.status}`);
  };
}

/** O hospedeiro para o `PlayerApp` (`PlayerDeps.host`): o do pacote, ou o do site (nenhuma capacidade). */
export function packageHost(doc: Document): GameHost {
  const quit = packageQuit(doc);
  return { capabilities: quit ? { quit } : {} };
}

/**
 * Contorno até a ligação no app: acrescenta o `quit` do pacote ao objeto de capacidades que o app repassa ao jogo
 * (sem a marca, ou com um `quit` já ligado, não muda nada). Devolve o `quit` em vigor.
 */
export function adoptPackageHost(
  capabilities: Readonly<HostCapabilities>,
  doc: Document,
): HostCapabilities['quit'] | undefined {
  if (capabilities.quit) return capabilities.quit;
  const quit = packageQuit(doc);
  if (!quit || Object.isFrozen(capabilities)) return undefined;
  (capabilities as HostCapabilities).quit = quit;
  return quit;
}
