/**
 * W20 — ONDE o editor roda: com o servidor do VNbobo (pacote portátil, `npm run dev`, os e2e de sempre) ou como SITE
 * estático (GitHub Pages, `npm run build:site` — sem nenhuma rota `/__vnbobo/`). Este é o ÚNICO lugar que decide
 * (docs/W20_EDITOR_WEB.md §1): ninguém mais sonda o servidor com `fetch` nem testa 404 para saber.
 *
 * O modo é fixado NO BUILD: `editorConfig({ site: true })` define `__VNBOBO_SITE__ = true` (o `define` do Vite troca o
 * identificador pelo literal); o build normal define `false` e o código do site sai pelo tree-shaking. Sem o `define`
 * (Vitest), o identificador é lido do `globalThis` — `setHostModeForTests` troca o modo num teste.
 */

export type HostMode = 'server' | 'site';

/** O build é o do SITE (sem servidor)? */
export function isSiteBuild(): boolean {
  // (a declaração do identificador: `src/site-env.d.ts`)
  return typeof __VNBOBO_SITE__ !== 'undefined' && __VNBOBO_SITE__ === true;
}

/** `server` = há o servidor do VNbobo; `site` = editor estático no navegador. */
export function hostMode(): HostMode {
  return isSiteBuild() ? 'site' : 'server';
}

/** Há o servidor do VNbobo (rotas `/__vnbobo/…`)? */
export function hasServer(): boolean {
  return !isSiteBuild();
}

/** (Testes) troca o modo — o `globalThis.__VNBOBO_SITE__` que o código lê quando não há o `define` do Vite. */
export function setHostModeForTests(mode: HostMode): void {
  (globalThis as { __VNBOBO_SITE__?: boolean }).__VNBOBO_SITE__ = mode === 'site';
}

/** Endereço do VNbobo para Windows (a página de downloads do repositório público). */
export const DOWNLOAD_PORTABLE_URL = 'https://github.com/erereck/vnbobo/releases/latest';

/** O que aparece quando algo precisa do servidor do VNbobo e o editor está no navegador. */
export const NO_SERVER_TEXT = 'Isto só funciona no VNbobo para Windows (o editor no navegador não tem o servidor).';

/**
 * O `fetch` das rotas do servidor do VNbobo (`/__vnbobo/…`): no editor como site recusa NA HORA, sem pedido de rede
 * (nenhum 404 no console do GitHub Pages) — os clientes tratam como "sem servidor", como já faziam com a falha de rede.
 * Lê o `fetch` global a cada chamada (os testes trocam).
 */
export const serverFetch: typeof fetch = (...args) =>
  hasServer() ? fetch(...args) : Promise.reject(new TypeError(NO_SERVER_TEXT));
