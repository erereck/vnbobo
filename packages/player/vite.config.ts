/**
 * Build do player (um único bundle, reaproveitado por todos os jogos). O `vnbobo build`
 * copia `packages/player/dist/` para `local/dist/<id>/` e escreve `game/` ao lado.
 *
 * `base: './'` → funciona em subpasta (GitHub Pages) e na raiz (Vercel/Cloudflare).
 * PWA: precache só da CASCA do app; dados do jogo em cache de runtime:
 *   - `game/media/` (nomes com hash) e as fontes `game/fonts/*.woff2` (nomes fixos da versão do
 *     @fontsource, conteúdo imutável): CacheFirst;
 *   - `game/*.json`, `game/fonts/fonts.css` e os scripts do projeto `game/scripts/<id>.js` (F6; nomes FIXOS,
 *     conteúdo muda a cada build — o player pede com `?v=<builtAt>`): NetworkFirst
 *     (atualizações chegam; offline usa o cache). Antes o `fonts.css` caía no CacheFirst e quem
 *     voltasse depois de um rebuild com outras fontes ficava sem as regras `@font-face` novas
 *     (Pedido 3 do T11, decidido na T13).
 * `sourcemap: 'hidden'`: mapas para depurar o build local, sem o comentário de ligação e fora do site
 * (o `sw.js.map` tinha caminhos absolutos da máquina — Pedido 3 do T11).
 * "Baixar capítulo para jogar sem internet" (G7, `src/offline.ts`) põe os arquivos do capítulo NESTES
 * caches pela Cache API — os nomes `novelo-game-media`/`novelo-game-data` são contrato com ele
 * (conferido por teste). `clientsClaim` + `rangeRequests`: ver abaixo.
 * `LICENSES.txt` (W15, AC1 — achado de privacidade): a licença MIT do VNbobo e a de cada pacote de terceiros que entrou
 * no bundle (`noticesPlugin`, lido do `node_modules`) + o Workbox do service worker (gerado à parte pelo PWA:
 * `WORKBOX_SW_PACKAGES`) — vai na raiz de TODO site publicado (o `vnbobo build` copia o player inteiro).
 */
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { noticesPlugin } from '@vnbobo/assets/notices';

/** Módulos do Workbox que o `sw.js` gerado leva (marcas `workbox:<módulo>:` no `workbox-*.js`; conferido por teste). */
export const WORKBOX_SW_PACKAGES = [
  'workbox-core',
  'workbox-expiration',
  'workbox-precaching',
  'workbox-range-requests',
  'workbox-routing',
  'workbox-strategies',
] as const;

const notices = noticesPlugin({
  fileName: 'LICENSES.txt',
  header: [
    'Licenças do player do VNbobo (o programa que roda este jogo) e dos componentes de terceiros dentro dele.',
    'O jogo em si (textos, imagens, músicas) é do autor do jogo. As fontes têm as licenças em game/fonts/.',
  ],
  before: [
    {
      heading: 'VNbobo (o player deste site) — MIT',
      text: readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8'),
    },
  ],
  extraPackages: WORKBOX_SW_PACKAGES,
});

export default defineConfig({
  base: './',
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, sourcemap: 'hidden' },
  worker: { plugins: () => [notices.worker()] },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'VNbobo',
        short_name: 'VNbobo',
        lang: 'pt-BR',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#000000',
        theme_color: '#000000',
        start_url: './',
        scope: './',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,webmanifest}'],
        globIgnores: ['game/**'],
        navigateFallback: 'index.html',
        // 1ª instalação: assume a página na hora (o "Baixar capítulo" vale já nesta visita); a
        // ATUALIZAÇÃO continua esperando o "Atualizar" do jogador (registerType 'prompt', main.ts)
        clientsClaim: true,
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              /\/game\/media\//.test(url.pathname) || /\/game\/fonts\/.*\.woff2$/.test(url.pathname),
            handler: 'CacheFirst',
            // `rangeRequests`: áudio/vídeo pedem faixas (206) — servidas do arquivo inteiro do cache
            // (capítulo baixado, offline: buscar posição/`trimStartMs` continua funcionando)
            options: { cacheName: 'novelo-game-media', expiration: { maxEntries: 10000 }, rangeRequests: true },
          },
          {
            // W17 (J03; fechamento — pedido do grupo player): os PEDAÇOS das seções com o hash do conteúdo no nome
            // (`game/chapters/<cap>/<seção>.<n>.<hash8>.json`) são IMUTÁVEIS — do cache sem ir à rede (o mesmo padrão
            // do `HASHED_CHUNK_RE` de `src/netcache.ts`, o contorno da página); ANTES da NetworkFirst de dados
            urlPattern: ({ url }) => /\/game\/chapters\/.+\.\d+\.[0-9a-f]{8}\.json$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'novelo-game-data' },
          },
          {
            // F6 (W13 onda 2, Pedido 1 da L04-B): também `game/scripts/<id>.js` (os minigames de SCRIPT do projeto —
            // o "Baixar capítulo" guarda o endereço `?v=<builtAt>`, a mesma chave da 1ª tentativa): REABRIR sem rede um
            // capítulo baixado joga o minigame em vez do cartão (medido no Edge com um player de sonda: 6/6)
            urlPattern: ({ url }) => /\/game\/(?:.*\.(?:json|css)|scripts\/[^/]+\.js)$/.test(url.pathname),
            handler: 'NetworkFirst',
            // W17 (J03): rede ruim (pedido que não responde) → a cópia do cache depois de 5 s, em vez de esperar
            options: { cacheName: 'novelo-game-data', networkTimeoutSeconds: 5 },
          },
        ],
      },
    }),
    notices.main,
  ],
});
