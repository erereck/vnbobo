# Dependências

> **Regra:** agentes NÃO instalam dependências. Tudo que a F0/F1 precisa já está instalado.
> Precisou de algo novo? Escreva em "Pedidos pendentes" (com motivo, licença e alternativa sem
> dependência) e siga com um contorno. Só o arquiteto/Erick instala, e registra aqui.
>
> Versões fixas (sem `^`) em todos os `package.json`; `package-lock.json` versionado.
> Verificadas com `npm view` em 12/10/2026 (estáveis mais recentes; Node 26.7, npm 11.19).

## Ferramentas (raiz, devDependencies)

| Pacote | Versão | Licença | Motivo |
|---|---|---|---|
| `typescript` | 7.0.2 | Apache-2.0 | checagem de tipos (compilador nativo, rápido). Sem emissão: os pacotes rodam o `.ts` direto |
| `vitest` | 5.0.3 | MIT | testes (projetos por pacote em `vitest.config.ts`) |
| `@vitest/coverage-v8` | 5.0.3 | MIT | cobertura (`npx vitest run --coverage`) |
| `@types/node` | 26.6.5 | MIT | tipos do Node 26 |
| `happy-dom` | 21.0.1 | MIT | DOM para testes de `render` e `player` (rápido; layout real fica para o Edge/Playwright) |
| `prettier` | 3.9.10 | MIT | formatação (`npm run format` / `npm run lint`). Independe da versão do TypeScript |

**Não instalado de propósito:** `typescript-eslint`/ESLint (o `typescript-eslint` 8.71 exige
TypeScript < 6.1; "lint" = Prettier + `tsc` estrito); `tsx` (o Node 26 já executa TypeScript);
`@playwright/test`/`playwright` (baixariam navegadores; usamos o Edge instalado via `playwright-core`).

## Bibliotecas por pacote

| Pacote | Versão | Licença | Usado por | Motivo |
|---|---|---|---|---|
| `fflate` | 0.8.3 | MIT | importer, runtime, editor (dev: rota do Publicar/.zip, pacote portátil — W6) | descompressão do ZIP (.pptm) com acesso aleatório; deflate do código de save; zip do Publicar e do pacote portátil. Puro JS (serve no navegador) |
| `saxes` | 6.0.0 | ISC | importer (dep), geometry (dev) | parser XML em streaming com namespaces por URI; base da árvore própria (ver ARQUITETURA §9). Mantido (usado pelo jsdom); dep. `xmlchars` (MIT) |
| `cfb` | 1.2.2 | Apache-2.0 | importer | leitura do contêiner OLE/CFB do `vbaProject.bin` (deps `adler-32`, `crc-32`, Apache-2.0) |
| `sharp` | 0.35.5 | Apache-2.0 (+ libvips LGPL-3.0 no binário `@img/sharp-*`) | assets, fidelity, cli (capa da prévia de link) | conversão de imagens (WebP, redimensionar, pixels crus para operações de cor, GIF animado). Nunca no site publicado; vai no pacote portátil (o editor trata imagens) COM os avisos: a tabela das bibliotecas da libvips e os textos da LGPL-3.0 e da GPL-3.0 em `app/node_modules/THIRD_PARTY.txt` (W15, correção final da AC1) |
| `music-metadata` | 12.1.1 | MIT | assets | duração/formato de áudio e vídeo sem ffmpeg |
| `ffmpeg-static` | 5.3.0 | **GPL-3.0-or-later** (o binário: ffmpeg 6.1.1 "essentials" do gyan.dev, `--enable-gpl --enable-version3`; licença e fonte em `node_modules/ffmpeg-static/ffmpeg.exe.LICENSE`/`.README`) | assets (**dev**) | **W8, DECISOES #20:** converter música e efeitos para AAC-LC `.m4a` no BUILD (`packages/assets/src/audio.ts`; formato escolhido por medição — `packages/assets/CONTRACT.md` "W8"). Instalado pelo Erick em 16/10/2026; o `install` do pacote baixa o binário (~83 MB) e por isso está liberado em `allowScripts` no `package.json` da raiz. **Por que a GPL não contamina nada:** o ffmpeg roda como PROGRAMA SEPARADO (`spawn` com um arquivo de entrada e um de saída), não é ligado nem empacotado com o código da engine (que continua MIT); o site publicado leva só os `.m4a` que ele gera (a saída de um programa não herda a licença dele) e nunca o binário. **Pacote portátil:** o zip NÃO leva o ffmpeg (seria redistribuir um binário GPL — com a obrigação de oferecer a fonte — e +83 MB descompactados num zip de ~58 MB); o Publicar do pacote copia o áudio como está, com nota nas notas do Publicar (guia §2.10, "Peso do site e música"). Conferido em 16/10/2026: zip montado e descompactado fora do repositório, nenhum arquivo do ffmpeg dentro, e um projeto com música WAV publicado pelo servidor do pacote com o `.wav` como está e a nota. Sem o pacote (instalação sem devDependencies) é igual: o build não quebra |
| `pngjs` | 7.0.0 | MIT | fidelity (dep), assets (dev) | ler/gravar PNG para o pixelmatch e para testes |
| `@types/pngjs` | 6.0.5 | MIT | fidelity, assets (dev) | tipos |
| `pixelmatch` | 8.0.0 | ISC | fidelity | diferença pixel a pixel contra os renders do PowerPoint |
| `playwright-core` | 1.64.0 | Apache-2.0 | fidelity, player, importer, fonts (dev: testes no Edge; importer desde a W15; fonts desde a F8.11, a mesma versão — nada baixado) | dirigir o **Microsoft Edge instalado** (`channel: 'msedge'`), sem baixar navegadores (verificado: Edge 155 headless) |
| `vite` | 8.3.4 | MIT | player (dev), cli, importer (dev, W15: o Worker de importação no `e2e-worker-real`) | build do player; servidor de prévia (`vnbobo preview`) |
| `vite-plugin-pwa` | 2.0.0 | MIT | player (dev) | manifest + service worker (Workbox). Dep. transitiva `workbox-build` 7.4.1 puxa `glob@11` com aviso de depreciação — só em tempo de build, sem impacto no site |
| `workbox-window` | 7.4.1 | MIT | player | registrar/atualizar o service worker no navegador |
| `modern-openxml` | 1.13.4 | MIT | geometry (dev) | traz o `presetShapeDefinitions.xml` do ECMA-376 como string (`modern-openxml/presetShapeDefinitions`); o gerador converte em dados TS commitados. Não vai para o player |
| `happy-dom` | 21.0.1 (a MESMA da raiz — nada baixado) | MIT | cli (**F8**, S0 marco 0, 25/10/2026) | o `vnbobo caminhos` (F8.13b) reproduz cada caminho no runtime DE VERDADE (`createGame` de `@vnbobo/runtime`, também dependência nova da CLI, do workspace) sob o happy-dom em Node — F8_DESENHO §4, decisão menor 13 da F8. Era só `devDependency` da raiz: no lock, a entrada dele e das dependências dele perderam a marca `dev` (recalculado com `npm install --package-lock-only --offline` numa cópia só dos `package.json`, sem tocar no `node_modules`). Fica FORA do grafo do `@vnbobo/cli/site` (o despachante carrega os comandos da F8 sob demanda; teste `cli/test/f8-s0-commands.test.ts`): não entra no pacote portátil nem no site publicado |

## Editor (`@vnbobo/editor`, trilha F4 — `docs/EDITOR.md`)

Instaladas antes da trilha do editor (DECISOES #19); registradas pelo arquiteto do editor em 12/10/2026.
Todas só no EDITOR (PC); nenhuma vai para o player publicado.

| Pacote | Versão | Licença | Motivo |
|---|---|---|---|
| `react`, `react-dom` | 19.3.0 | MIT | interface do editor (análise §5.1: onde os agentes têm mais experiência) |
| `@fluentui/react-components` | 9.74.9 | MIT | componentes com o visual do Office (abas, botões, menus, painéis, dicas). Não tem Ribbon: a faixa é feita à mão |
| `@fluentui/react-icons` | 2.0.344 | MIT | ícones do Office, importados por ÁTOMO (`@fluentui/react-icons/svg/<nome>`) para não carregar os ~6 mil |
| `immer` | 11.1.21 | MIT | comandos com patches (desfazer/refazer por patches, não cópias); documento congelado |
| `zustand` | 5.0.15 | MIT | store do editor (sem React no núcleo: `zustand/vanilla`) |
| `dexie` | 4.4.6 | Apache-2.0 | autosave/recuperação e "Recentes" no IndexedDB (E02) |
| `@tiptap/core`, `@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, `@tiptap/extension-text-style`, `@tiptap/extension-text-align` | 3.31.4 | MIT | edição de texto rico no lugar, mapeada para `TextBody` sem perder trechos (E09) |
| `@dnd-kit/core` 6.3.1, `@dnd-kit/sortable` 10.0.0 | — | MIT | arrastar miniaturas, objetos no Painel de Seleção, linhas de ações e efeitos |
| `react-resizable-panels` | 4.14.4 | MIT | painéis redimensionáveis da janela |
| `@xyflow/react` | 12.12.0 | MIT | Mapa do jogo (F6) |
| `qrcode` (+ `@types/qrcode` 1.5.6, dev) | 1.5.4 | MIT | "Jogar no Celular" (QR da prévia, E12) |
| `@vitejs/plugin-react` (dev) | 6.1.2 | MIT | JSX/Fast Refresh no Vite e no Vitest |
| `@testing-library/react` 16.3.3, `@testing-library/user-event` 14.6.7 (dev) | — | MIT | testes de componentes em happy-dom |
| `@types/react`, `@types/react-dom` (dev) | 19.3.0 | MIT | tipos |

Também usados (já da raiz/F0): `vite` (app e servidor local), `vitest`/`happy-dom` (testes),
`playwright-core` (fumaça no Edge instalado, `channel: 'msedge'`), `sharp` via `@vnbobo/assets` (só no
servidor local, Node). Observações: `@vitejs/plugin-react` ficou em `packages/editor/node_modules`
(instalação local do workspace); os pacotes `@vnbobo/*` resolvem pelos links do workspace e ainda não
estão declarados no `package.json` do editor (pedido ao arquiteto: declarar + atualizar o lock).
**Não instalados de propósito:** editor de código (Monaco/CodeMirror — F6, pedido quando chegar),
`fake-indexeddb` (Dexie testado com backend injetado/no Edge).

## Fontes livres (`@vnbobo/fonts`, todas 5.3.0, Fontsource)

Arquivos `.woff2` publicados pelo build no lugar das fontes da Microsoft (DECISOES #7). Licença das
fontes: **OFL-1.1**, exceto Chewy (**Apache-2.0**). O build copia o arquivo de licença junto.

| Pacote | Substitui | Métrica igual? |
|---|---|---|
| `@fontsource/comic-relief` | Comic Sans MS (27 % do texto) | sim |
| `@fontsource/rubik` | Rubik (Salve) | é a mesma fonte |
| `@fontsource/nunito` | Arial Rounded MT Bold (JANTAR) | não |
| `@fontsource/fira-sans` | Trebuchet MS | não |
| `@fontsource/carlito` | Calibri (e fonte do tema) | sim |
| `@fontsource/caladea` | Cambria | sim |
| `@fontsource/arimo` | Arial | sim |
| `@fontsource/tinos` | Times New Roman | sim |
| `@fontsource/archivo-black` | Arial Black | não |
| `@fontsource/open-sans` | Segoe UI / Semibold, Tahoma | não |
| `@fontsource/pt-sans` | Abadi | não |
| `@fontsource/inconsolata` | Consolas | não |
| `@fontsource/cascadia-mono` | Cascadia Mono/Code | é a mesma fonte |
| `@fontsource/anton` | Impact | não |
| `@fontsource/barlow`, `@fontsource/barlow-condensed` | Bahnschrift (e Condensed) | não |
| `@fontsource/eb-garamond` | Garamond, Book Antiqua, Bookman Old Style | não |
| `@fontsource/gelasio` | Georgia (**F8.11**, 25/10/2026) | sim (medido) |
| `@fontsource/noto-sans-symbols-2` | Segoe UI Symbol, Webdings (revisar) | — |
| `@fontsource/cinzel-decorative` | Algerian (decorativa) | — |
| `@fontsource/pinyon-script` | Blackadder ITC (decorativa) | — |
| `@fontsource/chewy` | Candy Beans (decorativa) | — |
| `@fontsource/patrick-hand` | Ink Free (decorativa) | — |
| `@fontsource/saira-condensed` | Agency FB (decorativa) | — |

Sem substituta: Selawik não existe no npm (Segoe UI → Open Sans); DFKai-SB (26 caracteres CJK no JANTAR)
fica com a fonte do sistema e aviso.

**Gelasio (F8.11, 25/10/2026; DECISOES #21 + decisão menor 4 da F8).** `@fontsource/gelasio` **5.3.0** (OFL-1.1,
"Copyright 2022 The Gelasio Project Authors", fornecedor `STC`; pesos 400–700, com itálicos), a serifada livre
desenhada com a métrica da Georgia — até a F8 não havia serifada nenhuma com essa métrica (a reserva sem dependência
era a EB Garamond, sem a métrica). Instalação: o tarball OFICIAL do registro do npm (`npm pack`, sha512 conferido
= o `integrity` do lock), extraído em `node_modules/@fontsource/gelasio` e a entrada do lock escrita à mão
(precedente: S0 da F8 e o arquiteto dos minigames) — um `npm install` com outras 5 tarefas da onda 1 rodando
reescreveria a árvore delas; `npm ls --workspaces` sem erro depois. **Medido no Edge** (`fonts/test/f8-georgia-edge`,
texto SINTÉTICO de 200 palavras com `fi`/`fl`, Georgia do SISTEMA só pelo nome — nenhum arquivo dela lido ou
copiado; nas condições do player: ligaduras desligadas, `font-kerning` `none` e `normal`): larguras praticamente
iguais, NÃO idênticas glifo a glifo — mesmas linhas a 1.600 px/24 px nos 4 estilos (critério do PLANO_F8; 88/88 com
11 sementes); numa varredura de 300 a 1.600 px e 12 a 40 px, 700 de 704 configurações com as mesmas linhas (as outras
são empates no limite: a mesma linha na outra fonte passa por ≤ 0,17 px); Δ largura total ≤ 0,012 %, pior linha
0,17 %. Diferem as ligaduras fi/fl/ff/ffi/ffl (desligadas no player; ligadas, a Gelasio fica até 0,18 % mais
estreita e as linhas mudam) e poucos glifos (`µ ¸ ‡ ‰`; `¼ ½ ¾` e `Ó Ö Ø` no itálico; `¢ Ì Í Î` no negrito itálico;
alguns do Latin Extended-A) — lista em `packages/fonts/CONTRACT.md`. Controle: EB Garamond 12,4 %, Tinos 7,1 %,
Caladea 8,5 %, todas quebrando em outras linhas. Peso no site: 19,5–25,8 KB por arquivo; um projeto com Georgia
publica 8 arquivos (4 faces × latin/latin-ext, 181 KB) e o navegador baixa só os usados (2 no teste do player).

## Ferramentas externas

| Ferramenta | Situação | Impacto |
|---|---|---|
| Microsoft Edge | instalado (155) | fidelidade e testes de navegador via `playwright-core` |
| Python 3.14 (`py`) | instalado | só para rodar o protótipo de referência (`local/prototipo`) |
| ffmpeg | instalado (16/10/2026) pelo pacote `ffmpeg-static` 5.3.0 (binário 6.1.1, só na máquina de build; ver a tabela de bibliotecas) | o build converte o áudio para AAC `.m4a` (SUB: música 127,9 → 93,8 MB). Ordem de procura: opção `ffmpeg` do `buildAssets` → variável `VNBOBO_FFMPEG` (caminho, ou `off`) → `ffmpeg-static` (que respeita `FFMPEG_BIN`). Sem nenhum: áudio copiado como está + nota |
| PowerPoint/COM | proibido usar | renders de referência já existem em `local/renders/` |

## Pedidos pendentes

| Data | Quem | Pacote | Motivo | Licença | Alternativa sem dependência |
|---|---|---|---|---|---|
| — | — | (nenhum) | — | — | — |

**Atendido em 16/10/2026:** o pedido do ffmpeg (integrador dos jogos, W7: reencodar a música e converter os 3 WAV)
virou o `ffmpeg-static` 5.3.0 (DECISOES #20, tabela de bibliotecas acima); o uso no build é da trilha ÁUDIO da W8
(`packages/assets/CONTRACT.md`, "W8").

## Avaliados e NÃO instalados (revisão de 12/10/2026)

| Pacote | Para quê | Por que não |
|---|---|---|
| `fake-indexeddb` (Apache-2.0) | testar o armazenamento de saves no vitest (happy-dom não tem IndexedDB) | o `SaveStore` é escrito sobre um `KeyValueBackend` injetável: memória nos testes, IndexedDB real só no Edge (Playwright) |
| (Web Audio falso) | testar o `AudioEngine` | `createAudioEngine({ context })` recebe um `AudioContextLike` injetável |

## CodeMirror 6 (editor de código da guia Desenvolvedor, F6 L10) — 19/10/2026

Autorizado pelo Erick em 19/10/2026 (pergunta 1 do PLANO_F6; DECISOES #21). Instalado só em `@vnbobo/editor` (nada vai para o player/site publicado), versões fixas do F6_DESENHO §D7.1. Licença: todos MIT. ~128,7 KB gzip no editor.

| Pacote | Versão | Licença | Motivo |
|---|---|---|---|
| `codemirror` | 6.0.2 | MIT | editor de código (basicSetup) |
| `@codemirror/view`, `state`, `language`, `commands`, `search`, `autocomplete`, `lint` | 6.43.13 / 6.7.6 / 6.12.4 / 6.11.1 / 6.7.2 / 6.20.3 / 6.9.7 | MIT | núcleo, busca, autocompletar, erros |
| `@codemirror/lang-javascript` | 6.2.5 | MIT | destaque de JS/TS |
| `@lezer/javascript`, `common`, `lr`, `highlight` | 1.5.5 / 1.5.3 / 1.4.10 / 1.2.5 | MIT | analisador do JS/TS |
| transitivas: `style-mod`, `w3c-keyname`, `crelt`, `@marijn/find-cluster-break` | — | MIT | usadas pelo CodeMirror |

## Textos de licença versionados (pacote portátil) — 22/10/2026

W15, correção final da AC1 (achado de privacidade "major": o pacote portátil distribuído sem os avisos de licença).
Não são pacotes: são TEXTOS oficiais guardados em `packages/editor/launcher/licenses/`, com LF, conferidos pelo sha256
em `launcher/licenses.ts` (DECISOES #21: fonte oficial, versão fixa). O empacotador FALHA sem eles.

| Arquivo | Versão | Fonte oficial | Conferência |
|---|---|---|---|
| `node-v26.7.0-LICENSE.txt` | Node.js v26.7.0 (o `node.exe` do PC — instalador MSI, que não traz o `LICENSE`) | o `LICENSE` de dentro de `https://nodejs.org/dist/v26.7.0/node-v26.7.0-win-x64.zip` | zip = sha256 `d3bd7275…7c90f8` do `SHASUMS256.txt`; o `node.exe` do zip = o instalado (`e921fe53…c305b9`, o `win-x64/node.exe` do mesmo `SHASUMS256.txt`); texto LF sha256 `5888dbb9…4c62ace` |
| `LGPL-3.0.txt` | GNU LGPL v3 (29/06/2007) | `https://www.gnu.org/licenses/lgpl-3.0.txt` | sha256 `e3a994d8…c5f23118` |
| `GPL-3.0.txt` | GNU GPL v3 (29/06/2007) | `https://www.gnu.org/licenses/gpl-3.0.txt` (o mesmo texto do `LICENSE` do `ffmpeg-static`) | sha256 `3972dc97…fb36986` |

**Ao trocar o Node.js do PC:** baixe `node-v<versão>-win-x64.zip` de `https://nodejs.org/dist/v<versão>/`, confira no
`SHASUMS256.txt`, copie o `LICENSE` de dentro para `launcher/licenses/node-v<versão>-LICENSE.txt` (LF) e acrescente a
linha em `NODE_LICENSES` (o erro do `npm run portatil` diz o mesmo).

Avisos gerados no build (sem dependência nova): `@vnbobo/assets/notices` (`packages/assets/src/notices.ts`, desde o
fechamento da W16; antes em `tools/privacy/src/notices.ts`, que hoje só reexporta — o `vite` 8.3.4 entrou nas
`devDependencies` do `@vnbobo/assets` só pelo TIPO do plugin, a mesma versão já instalada) lê do `node_modules` o arquivo de licença
de cada pacote de terceiros que entrou num bundle (e a seção de licença do README quando ela cita bibliotecas de
terceiros — a tabela da libvips) → `LICENSES.txt` do player (raiz de todo site), `THIRD_PARTY.txt` do editor, do
servidor e do `app/node_modules` do portátil.
