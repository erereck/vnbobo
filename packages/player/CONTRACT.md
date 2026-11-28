# @vnbobo/player — contrato

**Responsabilidade:** o app que o jogador abre (site estático + PWA), igual para todos os jogos. Lê
`game/project.json` + `game/build.json` relativos à página, monta o palco (`@vnbobo/render`) e roda o
jogo (`@vnbobo/runtime`).

**Dono:** T10 PLAYER — `packages/player/**` (e `packages/runtime/src/dom/**`). **W4 (13/10/2026):** G7 (acabamento F1 no celular,
`docs/PLANO_F2.md`), menos `app.ts#builtinModules` e `test/modules.test.ts` (arquiteto dos minigames).

**Estado (13/10/2026): IMPLEMENTADO (T10, onda 2) e CORRIGIDO após DUAS revisões adversariais e a aceitação da F0** (ver "Navegação entre telas", "Correções da 2ª revisão", "Correções da aceitação da F0" e `runtime/CONTRACT.md`, T10). `npm run build -w @vnbobo/player` → `dist/` (bundle
418 KB, 118 KB gzip — o maior pedaço são os presets de geometria; PWA). Telas da F0 prontas, testes em
happy-dom e no **Edge real** (Playwright, `channel: 'msedge'`, Android emulado 800×360 paisagem com toque),
inclusive o SUB TESTE() importado jogado do launcher ao fim do ep3. Portão da tarefa:
`npm run gate -- player --paths packages/player`.

**W4 — G7 (13–14/10/2026): acabamento F1 no celular FEITO** — controles `split`/`dpad` dos minigames,
opções dos módulos e "Vencer minigame", ❚❚ num canto livre em 16:9, folha de texto do celular, código de
save e arquivo, "Baixar capítulo" (PWA offline) + atualização do service worker, tela cheia, patches de
conteúdo. Seção **"G7 — acabamento F1 no celular"** abaixo (decisões e números medidos no site
CONSTRUÍDO). Retomada (14/10 05h–06h): ❚❚ que responde a um 2º dedo (Heli), varredura do hover nos labirintos
(runtime/dom), patches da G5 nos projetos.

**F8 (S1, 25/10/2026):** a extração mecânica (nada mudou para o jogador) tirou de `app.ts`/`screens.ts`/`style.css` as
telas com dono na F8 — `title/**` (F8.04), `saves/**` (F8.06), `settings/**` (F8.07; `settings/audio.ts` da F8.08),
`chapters/**` (F8.09), `quickmenu.css` (F8.05) — e pôs os ganchos `onMenu` e `PlayerDeps.host` (`host.capabilities`).
Depois do S1, `app.ts` e `screens.ts` são do arquiteto de plantão: gancho novo = pedido. Mapa e medidas: seção "F8.S1"
no fim.

## Contratos externos (não mudar sem avisar CLI e fidelidade)

- **URL**: `?slide=<id>` (começa ali, depois do toque), `?still=<id>&mode=static|end` (captura sem UI),
  `?dev=1` (F2), `?seed=<texto>` (RNG fixo), `?game=<url>` (base dos dados; padrão `./game/`),
  `?modules=<nomes>|beta|all` (SÓ com `?dev=1`: registra também os módulos de minigame ainda não prontos — F2b),
  `?sw=1` (aditivo, G7: registra o service worker mesmo sob automação — `navigator.webdriver` —, para testar o
  "Baixar capítulo" offline; sem ele, testes e fidelidade seguem sem service worker).
- **Módulos de minigame** (F2b, arquiteto dos minigames): o jogo recebe `modulesForProject(project)` do
  `@vnbobo/modules` (só os `ready`, com o ID do projeto) — os outros viram o cartão do modo história. Desde a W6
  todos os do SUB e do Salve são `ready` (batalha inclusive); os testes que usam o desafio `builtin:battle` da fixture
  como CARTÃO passam `deps.modules = []` (`player.test.ts`, `g7.test.ts` — pedido 1 da G8). Desenho dos
  controles de toque pela dica `layout` (`row`/`split`/`dpad`) e as opções por módulo nas Configurações: FEITO
  (G7 — `src/controls.ts`, seção G7).
- **Scripts do projeto** (F6, L04-B — `src/scripts.ts`): o player importa `game/scripts/<id>.js` SÓ do
  `BuildManifest.scripts` (`scripts/<nome>.js`, dentro de `game/scripts/`, na origem da página, com `?v=<builtAt>`) e
  injeta no runtime (`GameOptions.scripts`); nunca por parâmetro de URL (`?modules=` continua só para módulos da
  engine). Aditivo: `PlayerDeps.importScript` (o `import()` injetável — testes), `PlayerDeps.scriptRetryMs` (a espera
  da nova tentativa automática — testes), `ChapterPlan.scripts` (os scripts que o "Baixar capítulo" guarda) e o 3º
  parâmetro opcional `why` de `PlayerScreens.challenge` (a frase do porquê do cartão). Detalhe na seção "L04-B".
- **`window.__vnbobo`** (`PlayerTestHooks`, posto ANTES de carregar): `ready`, `slide()`, `goto(id)`,
  `still(id, mode)`, `errors()`. Aditivos (T10): `screen()`, `game()`, `objectPoint(id, link?)` (ponto em px
  do cliente que o teste de toque CONFIRMA — o bot toca nele), `freePoint()` ("qualquer lugar" do slide de
  fala), `toClient(x, y)`, `timings()` (tempos de cada troca de slide), `tapToPlay()`. Aditivos (G7):
  `pauseSpot()` (onde o ❚❚ está: canto, px, caixa em pt do palco, `blocked` = pt² de objetos com toque que ele
  cobre) e `touchControls()` (disposição e ações seguradas dos controles de toque, ou `null`). Aditivo (G7b, W6 —
  registrado pelo arquiteto): `touchCursor()` → `{ x, y }` (pt do palco: o ponto em que o hover é testado),
  `clientX`/`clientY` (centro do desenho) e `sizePx`, ou `null` (escondido). Aditivos (P02, F5 — registrados pelo
  arquiteto da F5 no fim da onda 2): `vn()` (estado da camada de visual novel — histórico, pular, auto, voltar fala
  com `backTo`/`trailPassing`, menu rápido, lupa, modo leitura, tamanho do texto) e `vnMemory()`; ver a seção "P02".
- **Ações da camada de VN** (P02, `data-nv-action`): `quick-menu`, `quick-skip`, `quick-auto`, `quick-backlog`,
  `quick-back`, `backlog-close`, `zoom-close`, `text-size`, `auto-speed`, `skip-unread` (roteiros do Android da V08).
- **Telas sem o boot** (P02): `@vnbobo/player/screens` (`src/screens.ts` — `PlayerScreens`, `ScreensHost`,
  `SubScreen`, `UiLayer`, `VnLayer`) para a prévia do editor; não alcança `app.ts`/`index.ts`/`main.ts` (teste).
- **Cursor de toque e ❚❚** (G7b, W6): nos slides com `touch.startZone`, no toque/caneta, o player desenha o cursor
  que o runtime anuncia (`TOUCH_CURSOR_EVENT`, anel ≥ 44 px); com o MOUSE num minigame rodando, o ❚❚ não aparece (Esc
  e a pausa do slide continuam). Detalhe na seção "G7b" abaixo e no `runtime/CONTRACT.md`.
- **index.html**: comentário `<!--vnbobo:head …-->` substituído pelo `vnbobo build` (título, descrição,
  Open Graph). `manifest.webmanifest` reescrito com o título do jogo.
- **Dados**: sempre via `BuildManifest` (`createBuildAssetResolver`); nunca montar URL de asset à mão.
  Seções chegam em PEDAÇOS (`sections["<cap>/<seção>"]`, `chunkSlides`; o pedaço de um slide é
  `sectionChunkIndex` do formato). Pedaço = `SectionFile` só com os slides dele (ou lista de slides) —
  Pedido 2 do T10 no `runtime/CONTRACT.md`. `project.json`, `build.json` e cada slide são VALIDADOS:
  dado inválido = tela de erro clara, nunca tela quebrada.
- **PWA**: precache só da casca; `game/media/` e `game/fonts/*.woff2` CacheFirst; `game/*.json` e
  `game/fonts/fonts.css` NetworkFirst (vite.config.ts; o `fonts.css` tem nome fixo e muda a cada build — T13,
  Pedido 3 do T11). `sourcemap: 'hidden'` (mapas só para depurar o build local).
  O service worker só é registrado no build de produção, fora de `?still=` e fora de automação
  (`navigator.webdriver`; `?sw=1` libera nos testes). **G7:** os nomes de cache `novelo-game-media` /
  `novelo-game-data` são contrato com o "Baixar capítulo" (`src/offline.ts`; conferido por teste) e o registro
  de cada capítulo baixado fica em `novelo-offline`; a mídia responde `Range` do cache (`rangeRequests`).
  1ª instalação assume a página na hora (`clientsClaim`); ATUALIZAÇÃO espera o jogador (`registerType:
'prompt'`): o título mostra "Há uma versão nova do jogo. — Atualizar" e só então a página recarrega.
- **Perfil do jogador** (`PlayerProfile`, via `SaveStore.profile()`): preferências (velocidade do texto,
  volumes, reduzir flashes, "pular minigames" = `storyMode`, escala do texto, opções por módulo),
  capítulos concluídos, flags, slides lidos. A tela de capítulos avalia `Chapter.unlockWhen` contra ele
  (`profileCondition` = `createProfileEvalContext`), sem jogo carregado.
- **Continuar**: global = `SaveStore.latest()`; por capítulo = `latest({ chapter })`. Autosave por
  capítulo no slot `auto:<capítulo>`.
- **Saves**: IndexedDB (banco `novelo`, chaves `novelo:<projectId>:…`); sem IndexedDB (navegação
  privada), memória com aviso.
- **Código de save**: `decodeSaveCode(código, project.id)` recusa save de outro jogo. Interface (G7,
  `src/savecode.ts`): Carregar/Salvar → "Código" de cada slot ocupado (copiar, "Exportar arquivo"
  `<jogo>-slot<n>.txt` = linha legível + o código); Carregar → "Colar código" (aceita o código no meio de
  texto e quebrado em linhas) e "Importar arquivo" (o `.txt` exportado ou um JSON de `SaveData`); slots cheios
  → o jogador escolhe qual substituir.

## Telas

| Tela                                                                                                                                       | F0 (feito)                                                                                                                                                                                                                                                                                                                                                                                                              | F1                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Toque para jogar                                                                                                                           | destrava o áudio no gesto; no toque (Android) pede tela cheia e trava em paisagem                                                                                                                                                                                                                                                                                                                                       | guia "Adicionar à Tela de Início" no iPhone                                                                                                                    |
| Título                                                                                                                                     | Continuar (save mais novo), Novo jogo, Capítulos (se houver > 1), Carregar, Configurações                                                                                                                                                                                                                                                                                                                               | —                                                                                                                                                              |
| Capítulos                                                                                                                                  | `unlockWhen` contra o perfil; Começar / Continuar por capítulo                                                                                                                                                                                                                                                                                                                                                          | —                                                                                                                                                              |
| Pausa                                                                                                                                      | `Chapter.pauseSlide` por cima do slide congelado (runtime), com VÉU escuro + desfoque entre os dois (aceitação da F0), ou a nativa (Continuar, Salvar, Carregar, Configurações, Sair para o título; sem "Salvar" enquanto o 1º slide carrega); botão ❚❚ de 44 px na faixa lateral; Voltar do Android abre/fecha; segundo plano pausa e grava; com o 1º slide ainda carregando, o ❚❚/Voltar abrem a pausa nativa na hora | inventário/cartas (F2b: módulo `deck` na pausa); ❚❚ em 16:9 sem faixa: FEITO (G7 — canto livre de objetos com toque, `pausespot.ts`); tela cheia na pausa (G7) |
| Configurações                                                                                                                              | pular minigames, reduzir flashes, volume música/efeitos, velocidade do texto (perfil)                                                                                                                                                                                                                                                                                                                                   | opções por módulo: FEITO (G7); escala do texto                                                                                                                 |
| Slots                                                                                                                                      | 3 + automáticos + rápido (carregar); salvar com rótulo da seção, data, tempo de jogo                                                                                                                                                                                                                                                                                                                                    | código de save, exportar/importar arquivo: FEITO (G7)                                                                                                          |
| Mensagem (toast/modal), prompt, cartão de desafio "Vencer / Perder / Pular" (+ resultados com nome), fim de jogo nativo ("Tentar de novo") | sim                                                                                                                                                                                                                                                                                                                                                                                                                     | estilo final                                                                                                                                                   |
| Botões de toque das ações extras (`InputBinding.touchButton`, só quando o slide trata) e dos módulos                                       | sim (só em tela de toque)                                                                                                                                                                                                                                                                                                                                                                                               | disposições `row`/`split`/`dpad` dos minigames, multitoque: FEITO (G7)                                                                                         |
| Gire o celular                                                                                                                             | aviso em retrato (CSS) + pausa automática (ao girar, ao começar já em retrato, a cada slide novo e se a pausa fechar ainda em retrato)                                                                                                                                                                                                                                                                                  | acabamento                                                                                                                                                     |
| Falha ao começar (o 1º slide não carregou: rede instável, offline sem o capítulo no cache)                                                 | "Sem conexão"/"Não foi possível carregar" com **Tentar de novo** e **Voltar ao título** (Voltar do Android = título); "Carregando…" discreto depois de 400 ms sem slide (não pega o toque); erro ao ABRIR o jogo com "Tentar de novo" (recarrega — tela cheia/PWA não têm o botão do navegador)                                                                                                                         | recuperação de versão no 404 (com os pedaços com hash)                                                                                                         |
| Toque num recurso de fase posterior (ações todas `unsupported`)                                                                            | toast "Disponível numa próxima versão." (runtime)                                                                                                                                                                                                                                                                                                                                                                       | —                                                                                                                                                              |
| Painel dev                                                                                                                                 | `?dev=1` + F2: slide atual, variáveis, ir para slide                                                                                                                                                                                                                                                                                                                                                                    | "Vencer minigame": FEITO (G7; botão "dev" no canto de cima à esquerda no celular); editar variáveis                                                            |
| "Baixar capítulo para jogar offline"                                                                                                       | —                                                                                                                                                                                                                                                                                                                                                                                                                       | FEITO (G7): em Capítulos, por capítulo, com progresso, tamanho e "Remover"                                                                                     |
| Campo de texto do slide no celular (senha, chave mestra)                                                                                   | o campo nativo do slide                                                                                                                                                                                                                                                                                                                                                                                                 | FEITO (G7): tocar abre a FOLHA de entrada no topo (campo grande, OK/Cancelar), acima do teclado virtual — `textsheet.ts`                                       |
| Tela cheia                                                                                                                                 | pedida no "Toque para jogar" (Android)                                                                                                                                                                                                                                                                                                                                                                                  | FEITO (G7): ícone no título e na pausa nativa, flutuante na sobreposição; escondido sem a Fullscreen API                                                       |

Alvos ≥ 44 px (`--vnbobo-touch-min`); `touch-action: none` no palco; elementos de interface levam
`data-nv-ui` (o toque neles não chega ao jogo).

**Navegação entre telas (correção da revisão adversarial, 12/10/2026):**

- Menus `save`/`load`/`settings`/`inventory` abertos DE DENTRO da pausa (ex.: "Salvar" da sobreposição do
  SUB, `save` sem slot) voltam PARA A PAUSA (FORMATO §5.6: são sobreposições); abertos por uma ação no
  slide (o jogo congelou só para o menu), "Voltar" retoma o jogo. Antes, salvar da pausa do ep3 jogava o
  jogador de volta no slide com a pausa fechada.
- Voltar do Android: com slots/configurações abertos, faz o mesmo que o "Voltar" deles (volta para a
  pausa ou para o jogo); senão abre/fecha a pausa. Quando a pausa fecha por qualquer caminho, as telas
  abertas a partir dela fecham junto (configurações gravam o perfil ao fechar).
- Voltar do Android FORA do jogo (2ª revisão): o player mantém uma entrada-sentinela
  (`history.state = { novelo: true }` — a chave antiga fica, W19) no topo do histórico enquanto houver para onde voltar dentro do
  app — jogo, capítulos, slots/configurações abertos do título — e decide pelo `history.state` de
  verdade (nunca por uma flag). Capítulos → título; slots/configurações do título → título; título
  (raiz) → toast "Aperte Voltar de novo para sair" e o Voltar seguinte sai do app (convenção do
  Android). Antes, um Voltar no título gastava a sentinela e o Voltar seguinte, já DENTRO do jogo,
  fechava a página.
- Teclado no PC (DECISOES #8): com o foco num botão/caixa/faixa do player, Enter/Espaço/setas são do
  controle (o runtime não chama `preventDefault`); só `pause` (Esc/P) e `dev` (F2) continuam valendo.
- Telas com lista (slots, capítulos, configurações, título) em celular deitado: o meio do painel ROLA
  (com o dedo) e o título e o "Voltar" ficam sempre à vista; slots em duas colunas a partir de 600 px de
  largura (nome na 1ª linha; seção · data · tempo de jogo na 2ª). Configurações/slots abertos do título
  têm fundo opaco (o menu de trás não aparece através).
- Caixas que esperam resposta (mensagem modal, prompt, cartão de desafio) fecham e resolvem como
  CANCELADAS quando o slide que pediu sai (`signal` da `GameUi`) ou no `UiLayer.clear()` (título,
  carregar, novo jogo): cartão cancelado = `null` (o jogo não roda resultado nenhum).

## Critérios de pronto (PLANO_F0 T10) — medidos

Tudo no Microsoft Edge instalado (headless), contexto Android emulado (800×360 paisagem, `isMobile`,
`hasTouch`, toques de verdade com `touchscreen.tap`), servidor local de teste (`test/support/serve.ts`).

1. **Fixture `minimal` jogável do título ao fim** (`test/e2e-fixture.test.ts`): Toque para jogar → título →
   Novo jogo → "Começar" → fala (1º toque completa o typewriter — 0 letras ocultas —, o 2º avança, pulando o
   oculto) → mensagem "Você tem 50 C." → auto-avanço de 3 s → `endShow` → título com "Continuar". Autosave
   conferido no **IndexedDB real**. 0 erros de console, 0 exceções, 0 requisições falhas.
2. **`?still=` resolve `ready` em < 2 s por slide** (página nova, navegador a frio, desde a navegação):
   fixture 150–550 ms; **ep3 real** (amostra de 19 slides, variantes de imagem do build): ver "Correções da
   2ª revisão" — o teste mede o PLAYER com o servidor de teste aquecido (no site publicado as variantes
   são arquivos prontos; o servidor de teste as gera sob demanda).
3. **Sem vazamento em 100 trocas de slide** (métricas do Chromium depois de coletar o lixo:
   `JSEventListeners`, `Nodes`, heap, ouvintes de `window`/`document`): fixture 49 → 49 ouvintes, 180 → 180
   nós; **ep3 real** (ciclo de 10 slides com fala, Morph e o PC) 54 → 54 ouvintes, 362 → 362 nós, heap
   +0,5 MB. Antes das correções medidas nesta tarefa vazavam +21 nós por troca (pré-carga) e +1 ouvinte e
   +2 nós por troca de faixa (BGM) — ver `runtime/CONTRACT.md`, T10.
4. **Playthrough real do ep3** (`test/e2e-real.test.ts`, com `VNBOBO_E2E_REAL=1`; relatório só com IDs e
   números em `local/.cache/t10/`): ver "Números" no `runtime/CONTRACT.md`, T10.
5. **Áudio com a política de autoplay real** (revisão adversarial; `test/e2e-audio.test.ts` e o carry real
   do `e2e-real`): BGM depois do toque, carry atravessando slides, laço do jogo = rAF (60/s) depois de 10
   ciclos de pausa. Números no `runtime/CONTRACT.md`, T10 ("Depois das correções da revisão").

## Correções da 2ª revisão adversarial (13/10/2026)

Tabela completa (achado, veredito, correção, antes → depois) no `runtime/CONTRACT.md`, T10. Todos os 6
achados se confirmaram no Edge com os scripts do revisor ANTES da correção; nenhuma discordância.

- **Voltar do Android** (maior): ver "Navegação entre telas". `r2/backtitle.ts`: o Voltar no jogo
  depois de um Voltar no título saía para `about:blank` → abre a pausa (`menu.s257`, `paused:true`, mesma URL).
- **`?still=` instável no portão** (maior): a latência era do SERVIDOR DE TESTE, não do player — o 1º
  pedido de variante montava o plano do build (lê e analisa todas as seções do SUB, ~1 s com o laço de
  eventos parado; até a fonte de 30 KB esperava 900 ms). Agora o plano é montado na subida do servidor,
  o teste aquece as variantes da amostra (`warm`) e mede o navegador a frio (contexto novo, cache HTTP
  vazio). Três execuções seguidas: mediana 142 / 167 / 234 ms, máx. 194 / 213 / 369 ms (era mediana
  353 ms, máx. 2 018 ms); com o cache HTTP cheio, mediana 127–233 ms. O script do revisor (`r2/still.ts`,
  sem aquecer as variantes, só com o plano montado na subida): CPU 1× 1ª rodada máx. 525 ms (era 1 589);
  CPU 4× 1ª rodada máx. 756 ms (era 2 316, pico 3 894).
- **Retrato desde o início** (menor): `r2/portrait.ts` 360×800: o slide avançava sozinho com o vídeo
  tocando atrás do aviso → `paused:true` em todas as 12 amostras.
- **Volumes na mídia de slide** (menor): regra do canal e reaplicação em `runtime/CONTRACT.md` (Decisões).
  Salve: música `salve.s258/8` (loop) 0,8 → 0,24 com Música = 0,3; Efeitos = 0 não mexe nela; no carry
  (`salve.s259`) 0,4 com Música = 0,5; vídeo `salve.s256` (efeito) 0,8 → 0 com Efeitos = 0.
- **Enter/Espaço no PC** (menor): `r2/portrait.ts` (b): Enter e Espaço no "Novo jogo" focado → `game`.
- **Slots em 360 px de altura** (menor): `slotsui.ts` 800×360 com 7 linhas: "Voltar" em 408–452 (fora da
  tela) → 295–339, tudo à vista sem rolar (duas colunas); 568×320 (uma coluna): a lista rola com o dedo e
  o "Voltar" fica em 268–312. Capturas em `local/.cache/t10fix/`.
- De quebra (visto nas capturas): Configurações abertas do título deixavam o menu do título aparecer
  através do fundo translúcido → fundo opaco.

Depois das correções, playthrough real do ep3 (`VNBOBO_E2E_REAL=1`, CPU 4×, 4/4 testes): 222/272 slides,
230 passos, 0 travas, 0 forçados, 0 erros de console, 0 exceções, `completedChapters: ["ep3"]`; troca sem
transição mediana 16,5 ms (p90 32 ms, máx. 201 ms); nós 356 → 204, ouvintes 56 → 53.

## Correções da aceitação da F0 (T13, rodada final, 13/10/2026)

O revisor de aceitação aceitou a F0 e apontou 1 achado MAIOR e 8 menores. Corrigidos aqui (com o runtime — regras em
`runtime/CONTRACT.md`, T10, "Correções da aceitação da F0"):

- **Tela preta sem saída quando o 1º slide não carrega** (maior): o `startGame` agora recebe a rejeição
  (`GameStartError`) e mostra "Sem conexão" (offline ou erro de rede) / "Não foi possível carregar" com **Tentar
  de novo** (o mesmo começo: Novo jogo, capítulo, Continuar ou save) e **Voltar ao título**; o Voltar do Android
  nessa tela volta ao título; o "Fim de jogo → Tentar de novo" usa a mesma tela se falhar com o jogo parado.
  Enquanto o 1º slide carrega: "Carregando…" depois de 400 ms (`pointer-events: none`; some atrás de uma tela
  aberta), e o ❚❚/Voltar abrem a pausa nativa (sem "Salvar"; "Sair para o título" abandona o carregamento). Erro
  ao ABRIR o jogo (`project.json`/`build.json`) ganhou "Tentar de novo" (recarrega a página).
- **Pausa do SUB ilegível** (menor): véu `rgba(0,0,0,.5)` + `backdrop-filter: blur(4px)` no `::before` da raiz da
  sobreposição (`.nv-slide.nv-overlay`, só no player; o render continua transparente para o editor e a
  fidelidade); só escurece (65 %) com `prefers-reduced-transparency: reduce`. **De quebra:** o desfoque das telas do
  player (`.nvp-screen`) NUNCA chegava ao site publicado — com `backdrop-filter` e `-webkit-backdrop-filter`
  escritos à mão, o minificador do build ficava só com o prefixado, que o Chrome/Edge ignora; agora só o sem
  prefixo é escrito (o minificador acrescenta o do Safari). Conferido no CSS publicado (teste no Edge).
- **Botões de módulos da F2b mudos na pausa** (menor): toast "Disponível numa próxima versão." (runtime).

Medido no site construído do SUB (`local/.cache/t13/accept-fix.ts`, Edge, Android emulado, CPU 4×): os 5 cenários
(1 requisição abortada do pedaço do ep3; pedaço sempre falhando; offline; rede lenta com ❚❚ → "Sair para o título";
pausa do ep3 com véu + desfoque e toast nos 2 botões) passam. Ficam para a F1: ❚❚ em tela 16:9 sem faixa lateral,
campo de senha do ep3 com o teclado virtual, recuperação de versão no 404 (com os pedaços com hash).

## G7 — acabamento F1 no celular (W4, 13–14/10/2026)

Dono: G7 (`docs/PLANO_F2.md` §G7): `packages/player/**` (menos `app.ts#builtinModules` e `test/modules.test.ts`),
`runtime/src/dom/**` fora dos trechos de módulo, `local/projects/*/patches/**`. O runtime NÃO precisou mudar (o
player usa `GameUi.controls(spec, press, { layout })`, o evento `change` dos campos e `Game.devWinModule()`, já
existentes — `runtime/CONTRACT.md`, seção G7).

### Feito (item a item do plano) e decisões

1. **Controles dos minigames** (`src/controls.ts`): `row` (canto de baixo à direita — ações extras do slide e
   módulos sem dica), `split` (↑ em cima de ↓ à esquerda, o resto à direita — Heli) e `dpad` (cruz à esquerda que é
   UM alvo só: a direção sai do ponto do dedo em 8 setores de 45°, zona morta de 20 % do raio, o dedo desliza de um
   braço para outro sem soltar; o resto à direita — cirurgia). Botões redondos de 64 px, braço de 56 px (cruz de
   168 px), fileira ≥ 44 px. MULTITOQUE: cada botão captura o PRÓPRIO ponteiro (`setPointerCapture`), a mesma ação
   em dois dedos só solta no último, o dedo que escorrega para fora não solta. O contêiner não pega toque
   (`pointer-events: none` — fora dos botões o toque é do palco) e os botões ficam fora do `host` (nunca viram
   clique no slide). Só em aparelho de toque (`pointer: coarse` ou um toque já visto); escondidos na pausa (o que
   estava segurado solta — `releaseAll`); somem quando o módulo termina; respeitam `env(safe-area-inset-*)`.
   - Botão **"dev"** (só `?dev=1`) passou para o canto de CIMA à esquerda (na faixa lateral, quando há): embaixo ele
     caía em cima do ↓ do `split` e da borda do direcional depois de uma pausa (pedidos 4 da G3 e 5 da G6 — o
     `updateDevButton` o recolocava no fim da raiz, por cima). O ❚❚ o trata como obstáculo.
   - **Direcional e a faixa lateral** (pedido 2 da G6, "encostar mais"): fica a 10 px da borda. 168 px é o mínimo
     com braços de 56 px (critério do plano) e a borda esquerda do Android é a zona do gesto "Voltar" (um toque que
     COMEÇA nela vira gesto do sistema) — encostar mais trocaria cobertura por toques perdidos. A 800×360 ele entra
     98 px no palco (medido; fundo a 20 % de preto — as opções embaixo seguem legíveis, captura da G6).
2. **Opções dos módulos** nas Configurações: um interruptor por `ModuleOption` (`kind: 'toggle'`) dos módulos
   declarados E registrados (`projectModules`; sem `?dev=1` só os `ready` — módulo que vira cartão não mostra
   opção), gravando `prefs.modules[<id do projeto>][key] = on` (desligado = chave ausente), ao lado de "Pular
   minigames"; o módulo lê no próximo começo. Painel dev: **"Vencer minigame"** (`game.devWinModule()`; sem módulo
   rodando, toast "Nenhum minigame rodando").
3. **❚❚ em 16:9** (`src/pausespot.ts`, puro): com faixa lateral, na faixa (fora do palco, como antes); com faixa
   em cima (tela mais alta que 16:9), nela; sem faixa, SOBRE o palco (opacidade 0,5) no 1º canto LIVRE na ordem
   ↗ ↖ ↙ ↘, meio da direita, meio da esquerda, meio de cima — livre = a caixa do botão + 2 pt de folga não encosta
   em nenhum objeto que recebe toque (clique, hover, link de trecho, item de escolha, campo, gatilho de sequência; no
   slide de fala só os `ui`), pela caixa de LAYOUT (a seta "»" que só aparece no fim do typewriter conta desde a
   entrada). Alvos com ≥ 50 % do palco não contam (tocar-em-qualquer-lugar de tela cheia: não há canto livre deles
   e o botão cobre < 1 % deles); nenhum canto livre → o de menor sobreposição. Recalculado a cada slide, ao
   redimensionar e quando os controles de toque (também obstáculos) mudam. O botão de tela cheia da pausa sobreposta
   usa a mesma regra.
4. **Campo de texto no celular** (`src/textsheet.ts`). ESCOLHA: folha de entrada do player no TOPO (campo grande,
   Cancelar/OK) — não rolar/elevar o palco: é uma cena fixa em tela cheia, o teclado em paisagem cobre mais da metade
   da altura e o campo de 25 px continuaria minúsculo. Tocar no campo do slide abre a folha e passa o foco para ela
   no mesmo gesto (o teclado abre para ela). Confirmar (OK, Enter ou tocar FORA) escreve no campo do slide e dispara
   `change` → `{ type: 'text' }` do runtime (o mesmo caminho do PC); tocar fora confirma ANTES do toque chegar ao
   palco (o "ok" do slide lê a variável já escrita); Cancelar/Esc não muda nada; acompanha a viewport visual; senha
   e `maxLength` copiados do campo. No PC o campo do slide é usado direto.
5. **Textos sobrepostos do ep3** (achado 7): PATCH de conteúdo
   (`local/projects/subteste/patches/g7-acabamento.json`): `ep3.s2761/40` (+8 pt, 2 pt para a esquerda),
   `ep3.s2761/26` (+17,5 pt, mesmo centro) e `ep3.s2779/38` (24 → 22 pt e +11 pt, mesmo centro) — nomes de arquivo
   que quebravam em 2 linhas com a Saira Condensed (substituta do Agency FB, mais larga; um `sizeAdjust` global
   mexeria em todos os textos dessa fonte).
6. **Disclaimer do VBE no launcher** (achado 9): no mesmo arquivo, `menu.s259/24` sem o texto (padrão "esconder" —
   pergunta 4 ao Erick). E, por pedido da G6, `local/projects/salve/patches/g7-acabamento.json`: tutorial da
   cirurgia (`salve.s674/9`) "10 segundos" → "5 segundos" (decisão menor da DECISOES). `sourceHash` conferidos
   pela importação SEM gravar (`local/.cache/g7/patch-hash.ts` → `applied` nos 5). Entram nos projetos quando a
   G8 reimportar (a G7 não reimporta — §1.10); a conferência abaixo usou CÓPIAS privadas com os patches aplicados.
7. **Código de save** (`src/savecode.ts`; DECISOES #9): Salvar/Carregar → "Código" de cada slot ocupado (copiar;
   "Exportar arquivo" `<jogo>-slot<n>.txt`); Carregar → "Colar código" (lê o código no meio de texto/quebrado em
   linhas; botão "Colar" com a área de transferência quando há) e "Importar arquivo"; slots cheios → o jogador
   escolhe qual substituir. Mensagens SEM jargão: outro jogo ("Este código é de outro jogo — não dá para usar em
   <título>."), corrompido/incompleto, não é código.
8. **"Baixar capítulo para jogar sem internet"** (`src/offline.ts`): em Capítulos (também num jogo de 1 capítulo,
   quando dá para baixar), por capítulo: Baixar → progresso (% e bytes) → "Baixado para jogar sem internet (N MB)" /
   Remover / Cancelar; build novo (outro `builtAt`) = "Há uma versão nova deste capítulo para baixar". O plano sai dos
   próprios pedaços (lidos na hora; o build não mudou): `project.json`, `build.json`, tabelas (+ imagens citadas
   nelas — cartas), `fonts.css` + fontes, os pedaços do capítulo E do launcher (o fim volta para ele), imagens
   (variantes do build), mídia dos slides e as faixas de música. Vai para os caches do service worker (Cache API);
   falha num arquivo = não marca como baixado; "Remover" apaga só o que nenhum outro capítulo baixado usa. Só
   aparece com um service worker controlando a página. **Atualização do service worker** conferida e CORRIGIDA: o
   "Atualizar" nunca recarregava na visita em que o 1º service worker foi instalado (o `isUpdate` do Workbox fica
   `false` ali) → recarrega no `controllerchange`; e o bundle dos testes nunca registrava o service worker (o
   Vitest põe `NODE_ENV=test` → `PROD` falso; `buildPlayerOnce` agora builda em produção).
9. **Tela cheia**: ícone ⛶ no canto de cima à direita do título e da pausa nativa (rótulo "Tela cheia"/"Sair da
   tela cheia") e botão flutuante (canto livre) na pausa sobreposta; escondidos sem a Fullscreen API (iPhone). Na
   pausa nativa ele era um 6º item da lista e empurrava "Sair para o título" para fora de um celular pequeno deitado
   (568×320: y 302–346, medido no Edge — o `e2e-system` acusou) → virou o ícone do canto, como no título.
10. **Cartão de desafio**: conferido a 800×360; o player diz POR QUE o cartão apareceu ("Este minigame ainda não
    chegou nesta versão…" × "Você escolheu pular os minigames (Configurações)…"). O título/descrição vêm do PERFIL:
    os que têm jargão vão para a G8 (Pedidos).

- **FlowBot** (`test/support/bot.ts`; pedidos 2 da G3, 3 da G4 e 4 da G6): nas arestas `challenge.*`/`module.*`
  toca "Pular" se houver cartão OU, com o minigame PRONTO rodando no lugar dele, usa `devWinModule()` (só com
  `?dev=1`); sem nenhum dos dois, trava registrada (o percurso da série da G8 usa `?dev=1`, "Pular minigames" ou os
  bots das tarefas).

### Medido (Edge, 14/10/2026)

Site CONSTRUÍDO (`buildSite` do `vnbobo build`) sobre o player NOVO (`packages/player/dist` do
`npm run build -w @vnbobo/player` das 01:57 — ver o fim da lista), servido em SUBPASTA (`/<jogo>/`); o SUB e o
Salve saíram das cópias com os patches. Roteiros: `local/.cache/g7/site-check.ts` (`build`, `sweep`) e
`site-real.ts` (`real`); relatórios (só IDs e números) em `local/.cache/g7/site-check/`. Android = 800×360
paisagem, `isMobile`/`hasTouch`, DPR 2, toques DE VERDADE (`touchscreen`, `Input.dispatchTouchEvent`); CPU 4× onde
há tempo de quadro.

- **❚❚ × objetos com toque, TODOS os slides** (o botão medido logo que o slide entra; hit test do próprio render
  em 6×6 pontos da caixa, clique e hover):

  | Jogo (slides)  | 800×360: medidos / na faixa / com objeto | 960×540 (16:9): medidos / cantos / com objeto |
  | -------------- | ---------------------------------------- | --------------------------------------------- |
  | SUB (2 473)    | 2 458 / 2 458 / **0**                    | 2 463 / ↗ 1 461, ↖ 981, ↙ 21 / **5** (*)      |
  | Salve (820)    | 812 / 812 / **0**                        | 818 / ↗ 818 / **0**                           |
  | JANTAR (1 042) | 1 042 / 1 042 / **0**                    | 1 042 / ↗ 1 041, ↖ 1 / **2** (*)              |

  (*) Todos são alvos de TELA CHEIA (960×540: o "toque em qualquer lugar" de ep1 s802/s803, ep2 s1532/s1830/
  s1996, JANTAR s256 e o hover de tela cheia do s1279) — não há canto livre deles; o ❚❚ cobre 0,4 % e o resto
  continua tocável. Os "não medidos" (15/10 no SUB, 8/2 no Salve) são slides de auto-avanço imediato (`afterMs 0`)
  ou minigames prontos que terminam sozinhos: o slide seguinte foi o medido. 0 erros, 0 slides sem botão.

- **Chave mestra** (ep3 s2733): o campo do slide tem 195×25 px em y = 255 (terço de baixo); toque → folha no topo
  (campo 554×58 px em y = 8); com a altura reduzida a 180 px (o teclado), campo (y 8–66) e OK (704,15 · 55×44) à
  vista, foco na folha; a senha (lida da condição do slide, não impressa) digitada + Enter → variável escrita →
  toque no botão de confirmar do slide (`ep3.s2733/19`) → **ep3 s2776 (aceita)**. 0 erros.
- **Patches de texto**: `vnbobo fidelity` na cópia (s2761, s2779 e o launcher s259): **0 achados** (só o `known`
  `text.decorativeFont`); launcher a 800×360 e 960×540: o objeto existe sem texto, "DISCLAIMER"/VBE em lugar
  nenhum da página; Salve s674 (tutorial da cirurgia): "5 segundos" na tela, "10 segundos" em lugar nenhum.
- **Código de save** (SUB, ep2): `Dinheiro` 777 e `Vida` 42 → ❚❚ (toque) → pausa do ep2 → "Salvar" (objeto da
  pausa) → Slot 1 (em s1305) → título → Carregar → Código (502 caracteres) → Copiar (área de transferência = o
  código) → Exportar arquivo (`subteste-slot1.txt`) → IndexedDB APAGADO → título sem "Continuar" → Colar código →
  **s1305 com as mesmas variáveis** (+ `cards`); Continuar depois = o mesmo; ARQUIVO num armazenamento apagado = o
  mesmo; código de OUTRO jogo, código truncado e texto qualquer → recusados com a mensagem certa, continua no
  título. 0 erros.
- **Tela cheia** (PC 1280×720): ícone do título 44 px liga (`document.fullscreenElement`, "Sair da tela cheia") e
  desliga; botão flutuante da pausa sobreposta do ep1 (nenhum objeto com toque sob ele) liga; "Tela cheia" da pausa
  nativa (launcher) liga. 0 erros.
- **Controles nos minigames PRONTOS do site publicado** (sem `?dev`): Heli (ep1 s726, `split`): ↑ (10,212) e ↓
  (10,286) na faixa esquerda, Fogo (726,286), 64×64 px, ❚❚ sem sobreposição; dedo 1 segurando ↑ + dedo 2 em Fogo →
  `held` = [confirm, up]; solta o Fogo → [up]; o Heli subiu 256 px; quadros com CPU 4× p95 **17,2 ms** (máx. 17,4).
  Cirurgia (Salve s676, `dpad`): cruz 168 px em (10,182), braços 56×56, OK 64 px; dedo em ↑ → [up] (cursor −36 px),
  desliza até → sem soltar → [right] (cursor +242 px); p95 **17,0 ms** (máx. 17,5). Com `?dev=1`, antes E depois de
  uma pausa: "dev" em (18,6) 44×44, 0 px² sobre ↑/↓/Fogo/❚❚, `elementFromPoint` no centro de cada botão = o próprio
  botão, um toque real no ↓ segura `down` (painel dev fechado); direcional: 0/144 pontos do círculo fora dele
  (antes 3/144 — G6). 0 erros.
- **Cartão do modo história** (a batalha ainda é `beta`): ep1 s375 e s1087 a 800×360: cabe sem rolar, botões
  82/80/70 × 44 px.
- **Offline** (SUB, service worker de verdade com `?sw=1`): Capítulos → Baixar, por capítulo (com o launcher
  junto): **ep3 30,1 MB** (320 arquivos), **ep1 71,6 MB** (517), **ep2 97,0 MB** (616) — servidor local, 2–5 s
  cada com a máquina calma (27–34 s numa rodada anterior com 60 Edge de outros agentes). Depois: rede DESLIGADA
  (`setOffline`) + cache HTTP desligado (`Network.setCacheDisabled`), CPU 4× → Capítulos → Começar o ep3 → o
  FlowBot joga **31 slides distintos** (30 passos, 0 travas, 0 forçados): **0 requisições falhas**, 18 respostas de
  `game/` e TODAS vindas do service worker, 0 erros de console/jogo. Atualização do service worker ("Atualizar" no
  título → recarrega com a versão nova): `e2e-mobile`.
- **Player publicado**: `npm run build -w @vnbobo/player` (G7, 14/10 01:57) → `packages/player/dist` com o código
  da G7 (bundle 521,3 KB; precache 8 arquivos, 524,5 KiB; build determinístico — um build privado das mesmas fontes
  saiu idêntico byte a byte). Todas as medidas acima são do site construído sobre ELE (rodada final 01:58–02:00 e a
  varredura do ❚❚ logo depois), menos a fidelidade dos patches (13/10, mesma cópia e mesmo patch).

### Retomada (14/10/2026, 05h20–06h): pedidos das outras tarefas à G7

A rodada acima terminou às 02:04; os pedidos à G7 abertos nas seções G3 e G5 do `packages/modules/CONTRACT.md`
(escritos entre 00h30 e 02h05) e o vermelho do portão das 01:44 foram tratados assim:

| Pedido                                                                                                                | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Medido                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G3 #5** — o ❚❚ não respondia a um 2º dedo enquanto outro segurava ↑/↓ (Heli)                                        | `actOnSecondaryPointers` (`src/ui.ts`) no ❚❚ e no "dev": o navegador só gera `click` para o ponteiro PRIMÁRIO; um toque NÃO primário que começa no botão (capturado) e termina dentro dele (± 12 px) age no `pointerup`. Primário, mouse e teclado seguem pelo `click` (nunca os dois); `pointercancel`/captura perdida esquecem o toque sem agir.                                                                                                                                                                   | Edge (fixture, Android 800×360, CDP): dedo 1 segurando ↑ + dedo 2 no ❚❚ → pausa, `held` `[up]` → `[]`, o slide não muda, 0 erros; SEM a ligação, o mesmo roteiro não pausa (`waitForFunction` estoura 5 s — conferido no Edge). happy-dom: primário no `pointerup` não pausa; não primário pausa; cancelado não; o "dev" abre o painel com o 2º dedo.   |
| **G3 #6** (nota) — em 16:9 SEM faixa lateral os botões do `split` caem no palco                                       | **Decisão: sem mudança.** Os botões já ficam nos cantos de baixo (onde os polegares ficam) com 64 px; diminuir passaria do conforto do toque (≥ 44 px é o mínimo, o `split` usa 64 para não errar no meio da ação) e o fundo já é translúcido. Os celulares Android de hoje (19,5:9–20:9) têm faixa lateral (medido pela G3: 0 px² sobre o palco a 800×360 e 915×412). Reabrir se aparecer queixa num aparelho 16:9.                                                                                                 | —                                                                                                                                                                                                                                                                                                                                                       |
| **G5 #3** — patches de conteúdo da G5 (pista do teclado e cor do `Alterno` do ep1 547; menu iniciar do PC do ep3 126) | Copiados de `local/.cache/g5/patches/` para `local/projects/subteste/patches/` (`g5-alterno-cor.json`, `g5-grupos-ocultos.json`), iguais ao proposto + o `sourceHash` de cada alvo (como os da G7: se o ORIGINAL mudar, o patch vira `targetLost` em vez de aplicar às cegas). Entram no projeto quando a G8 reimportar (§1.10).                                                                                                                                                                                     | Importação SEM gravar (`local/.cache/g7/patch-dir-check.ts`, ep1 547 + ep3 126 + os slides da G7): os 3 da G5 e os 4 da G7 `applied` juntos (a pasta inteira: 17 patches; os 7 "lost" são das outras correções, cujos slides ficaram fora do recorte). O efeito no jogo foi medido pela G5 no Edge (azul ↔ branco, pista aparece/some; menu 0 → 9 → 0). |
| **G5 #4** — varredura do hover no labirinto (peteleco atravessava as paredes)                                         | `runtime/src/dom/browser.ts` (`attachInput`): nos slides com `startZone`, a reta entre o último ponto avaliado e o atual é testada a cada ≤ 2 pt e o 1º objeto de hover em que ela entra dispara. Detalhes no `runtime/CONTRACT.md`, seção G7.                                                                                                                                                                                                                                                                       | Edge (roteiro da G5 com `hoverGoals` na rede): peteleco 0/12 Android e 0/12 PC (era 8/12); arrasto 8/8 e paredes 56/56 por aparelho; labirinto inteiro do ep3 nos dois; p95 18,1–18,6 ms com CPU 4×; 0 erros.                                                                                                                                           |
| **G5 #5** (opcional) — `FlowBot` com hover                                                                            | **Não feito (decisão).** Hoje os alvos ainda são de CLIQUE (a regra `hoverGoals` não foi importada) e o FlowBot passa por eles; depois dela, o labirinto do PC do ep3 é um DESVIO (o caminho principal do ep3 não passa por ele — o `e2e-real` só o visita como desvio opcional) e o roteiro da G5 o joga de ponta a ponta. Fazer bem exige o planejador da G5 (`solveHoverMaze` & cia., não exportados por `@vnbobo/modules`) e a espera do fantasma do s2747 — pedido abaixo, se a G8 quiser no percurso da série. | —                                                                                                                                                                                                                                                                                                                                                       |
| G3 #2, G4 #3, G6 #4 (notas) — o FlowBot e os minigames `ready` sem cartão                                             | Já atendido na rodada anterior: nas arestas `challenge.*`/`module.*` o FlowBot usa o "Vencer minigame" (`devWinModule`, com `?dev=1`) quando não há cartão.                                                                                                                                                                                                                                                                                                                                                          | `test/support/bot.ts`.                                                                                                                                                                                                                                                                                                                                  |
| Portão das 01:44: `e2e-system` (slots) esperava 7 botões                                                              | A tela "Carregar" tem o "Código" em cada slot ocupado: o teste conta 7 linhas, 7 "Código" e 14 botões (todos ≥ 44 px, "Voltar" à vista, a lista rola com o dedo).                                                                                                                                                                                                                                                                                                                                                    | Ver "Portão" abaixo.                                                                                                                                                                                                                                                                                                                                    |

- **Heli de verdade no player PUBLICADO** (`packages/player/dist` NOVO — abaixo; prévia da CLI sobre o SUB importado,
  ep1 s726, sem `?dev`: o Heli é `ready`; Android 800×360, CPU 4×, toques reais pelo CDP; roteiro da G3 copiado
  para `local/.cache/g7/heli-pause-hold.ts`): dedo 0 segurando ↑ + dedo 2 no ❚❚ → **pausa em 6/6** (o build da G3
  das 05:15, sem a correção, no mesmo roteiro: 0/2 — só pausa depois de soltar o ↑); depois de continuar, ↑ 400 ms
  sobe 124–128 pt, ↓ desce até o chão (418,5) e Fogo atira; ❚❚ sem outro dedo 3/3 rodadas; "pausa segurando" e
  "solta durante a pausa" iguais ao build anterior (nada fica preso); 0 erros de jogo e de console.
- **Portão** `npm run gate -- player --paths packages/player` (14/10 05:49–05:51, vitest 149 s): typecheck OK, prettier OK;
  **10/11 arquivos, 78 testes + 1 pulado** (o playthrough do ep3, só com `VNBOBO_E2E_REAL=1`) — os 6 `e2e-*` no Edge
  verdes (inclusive o `?still=` < 2 s do `e2e-real` e as telas com lista do `e2e-system`, vermelhos às 01:44 com a
  máquina cheia/o teste antigo). O único vermelho é `test/modules.test.ts` (do arquiteto — Pedido 1). Portão do
  runtime: verde (`runtime/CONTRACT.md`, seção G7).
- **Player publicado de novo**: `npm run build -w @vnbobo/player` (14/10 05:52) → `packages/player/dist` com a
  retomada (bundle 522,7 KB + `workbox-window` 5,7 KB; precache 8 entradas, 525,8 KiB). Registra os módulos `ready`
  da árvore de agora: `heli`, `bird`, `surgery`, `deck`, `shop` (`battle` e `maze` seguem `beta`, `hovermaze`
  `stub`). A G7 não reimporta nem roda `vnbobo build` (§1.10): o site oficial fica para a G8.

### Consolidação W5 (14/10 22h30 – 15/10, G7)

Ponto de partida conferido no CÓDIGO: não há `review_G7.json` (a revisão de 14/10 06h deixou só medições em
`local/.cache/review-G7/`) e os relatórios da W4 foram sobrescritos por re-execuções — daí a autoauditoria item a
item abaixo. O que mudou desde a "Retomada":

1. **Rodada de 14/10 18:38 (notas 7 e 8 da G3 — não registrada aqui até agora):**
   - pausa SOBREPOSTA (o `pauseSlide` do SUB, sem lista do player): **⚙ Configurações** + **⛶ tela cheia**
     EMPILHADOS (`.nvp-floatbar`) num canto livre do slide da pausa, pela regra do ❚❚ (`pauseSpot` com `height` = a
     coluna inteira). ⚙ abre as Configurações (opções dos minigames, "Pular minigames", volumes…) sem sair do
     episódio; os botões somem com uma tela do player por cima e quando a pausa fecha; a pausa NATIVA não os ganha
     (já tem Configurações na lista).
   - Configurações gravadas NA HORA (`persistProfile`): interruptores e velocidade a cada `change`; volumes durante o
     arrasto no máximo a cada `PROFILE_SAVE_THROTTLE_MS` e no fim; fechar grava de novo. Antes só o "Voltar" gravava
     e a aba morta pelo Android perdia a escolha sem aviso.
   - Testes: `g7.test.ts` ("Configurações dentro do episódio e gravação na hora", 3), `pausespot.test.ts` (botões
     empilhados), `e2e-mobile.test.ts` ("Configurações na pausa sobreposta", 800×360 e 960×540).
2. **Runtime** (W5): a varredura dos labirintos segue o TRAJETO reportado (pontos agrupados) e o gesto VOLTA ao dedo
   que ficou quando um 2º dedo sai (pedido 7 da G4) — `runtime/CONTRACT.md`, seção G7, "Consolidação W5".
3. **Cartões com texto de jogador por PATCH** (item 10: "a G7 cobre por patch o que sobrar" — o perfil da G8 não
   mudou): `local/projects/subteste/patches/g7-cartoes.json`, 32 patches com `test` + `sourceHash`. Títulos de
   batalha com o nome INTERNO do inimigo (a chave da tabela): ep1 s436 "Zenonic2" → "Batalha: Zenonic";
   s497/s507/s523 "Crianca1–3" → "Batalha: Criança"; s1101/s1104/s1107 "Amala1–3" → o título com o nome do lugar;
   ep2 s1844/s1847/s1850 "Lab1–3" → "Batalha no labirinto da prisão". E as 22 ações `challenge` do labirinto da
   prisão (ep2 s1774–s1830), cuja descrição citava "salas 496–503" e "batalhas Lab1–Lab3" → "Um labirinto curto,
   sorteado a cada vez, com 50% de chance de batalha no caminho.". Só o texto muda (`params.enemy` e a recompensa
   leem a chave). Importação SEM gravar: **32/32 `applied`** (a pasta inteira: 49 patches, 42 `applied` + 7 `lost`
   de slides fora do recorte, como antes). Se a G8 reescrever esses textos no perfil, os `test` falham e o patch não
   se aplica (aviso `patch.testFailed`) — nada duplica. **Correção final (abaixo): +3 cartões que tinham escapado
   (ep1 s562, s818, s852) → 35 patches.**
4. `runtime/test/dom-runtime.test.ts`, "vazamentos": tempo explícito (estourava os 5 s com a máquina cheia).
5. **Player publicado de novo** (15/10 01:01, `npm run build -w @vnbobo/player`): bundle 528,0 KB + `workbox-window`
   5,7 KB, precache 8 entradas (531,2 KiB). Leva o `browser.ts` da W5 e os módulos de AGORA (bird e maze mudaram nas
   consolidações G4/G2 depois do build de 14/10 22:43). `ready`: heli, bird, surgery, deck, shop (battle e maze
   `beta`, hovermaze `stub`).

**Autoauditoria × PLANO §G7, medida de novo** (15/10 01:05–01:35; site do `buildSite` sobre esse dist, em
subpasta; SUB e Salve das cópias com os patches; Android 800×360 com toque real do CDP, CPU 4× onde há quadro; 16:9 =
960×540 com toque; PC 1280×720; roteiros `local/.cache/g7/w5b/site-{check,real}.ts`, relatórios em
`local/.cache/g7/w5b/site-check/`):

| Item                                | Medido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 controles                         | Heli `split`: ↑ (10,212), ↓ (10,286), Fogo (726,286), 64×64; ↑ + Fogo ao mesmo tempo → `[confirm, up]`, solta o Fogo → `[up]`, o Heli sobe 256 px; p95 17,2 ms (CPU 4×); ❚❚ tocado por um 2º dedo com o 1º segurando ↑ → pausa **5/5** (`held` [up] → []). Cirurgia `dpad`: cruz de 168 px, braços 56×56; ↑ → `[up]` (cursor −36 px), desliza → `[right]` (+242 px), p95 16,8 ms. `?dev=1` antes e depois da pausa: "dev" em (18,6), 0 px² sobre os controles e o ❚❚; 144/144 pontos do direcional nele. PC: nenhum controle de toque, ↑ do teclado sobe 180 px, Esc pausa e continua. 0 erros. |
| 2 opções e "Vencer minigame"        | `g7.test` (interruptores gravando `prefs.modules[id][key]`, só os `ready` sem `?dev`, "Vencer minigame"). Pausa sobreposta do ep1 (800×360 e 960×540): ⚙ e ⛶ 44×44 empilhados, 0 px² sobre objetos com toque da pausa; ⚙ → Configurações → Voltar → a pausa continua; 0 erros.                                                                                                                                                                                                                                                                                                                  |
| 3 ❚❚ × objetos (TODOS os slides)    | 800×360: SUB 2 465, Salve 818, JANTAR 1 042 medidos, todos na faixa, **0** com objeto. 960×540: SUB 2 466 (↗ 1 464, ↖ 981, ↙ 21), Salve 818 (↗), JANTAR 1 042 (↗ 1 041, ↖ 1): **0** com objeto fora os **7 alvos de TELA CHEIA** (≥ 50 % do palco: ep1 s802/23, s803/2; ep2 s1532/4, s1830/6146, s1996/10; JANTAR s256/11 e o hover s1279/5122) — sem canto livre possível; o botão cobre 0,4 % deles e o resto continua tocável. 0 erros, 0 slides sem botão.                                                                                                                                  |
| 4 campo de texto                    | Chave mestra (ep3 s2733): campo 195×25 em y 255 → folha no topo (campo 554×58 em y 8); a 800×180 (o teclado) campo e OK (705,15 · 55×44) à vista, foco na folha; a senha (lida do slide, não impressa) + Enter → variável escrita → confirmar do slide → **s2776**. 0 erros.                                                                                                                                                                                                                                                                                                                    |
| 5/6 patches de texto e disclaimer   | `g7-acabamento.json` (SUB e Salve) `applied` de novo na importação sem gravar; launcher a 800×360 e 960×540: o objeto sem texto, nada de DISCLAIMER/VBE na página. `vnbobo fidelity` na cópia (ep3 s2761, s2779 e o launcher s259; 15/10): **0 erros, 0 avisos, 0 info**, diferença média 3,72 %.                                                                                                                                                                                                                                                                                               |
| 7 código de save                    | ep2: Dinheiro 777, Vida 42, cartas → "Salvar" da pausa → slot 1 em s1305 → código de 502 caracteres (área de transferência = o código) → `subteste-slot1.txt` → armazenamento apagado → colar → **s1305 com as mesmas variáveis**; Continuar e o ARQUIVO idem; outro jogo, truncado e texto qualquer recusados com a mensagem certa. 0 erros.                                                                                                                                                                                                                                                   |
| 8 offline                           | ep3 baixado: **30,1 MB, 320 arquivos**, 9–10 s; rede e cache HTTP desligados, CPU 4× → Começar o ep3 → FlowBot **31 slides** (30 passos, 0 travas, 0 forçados), **0 requisições falhas**, 18 respostas de `game/`, todas do service worker. O achado da revisão de 14/10 (3 `ERR_ABORTED` de mp3 offline): os **272** slides do ep3 por `goto`, 150 ms cada → 5 `ERR_ABORTED` de mp3, **todos no Cache Storage** (o `<audio>` descartado quando o slide sai antes de carregar: aborto, não falta) e 205 respostas, todas do service worker.                                                     |
| 9 tela cheia                        | PC: ícone do título (44 px) liga (`document.fullscreenElement`, rótulo "Sair da tela cheia") e desliga; ⛶ da pausa sobreposta (nenhum objeto com toque sob ele) liga; "Tela cheia" da pausa nativa liga.                                                                                                                                                                                                                                                                                                                                                                                        |
| 10 cartão                           | ep1 s375 e s1087 a 800×360: cabe sem rolar, botões 82/80/70 × 44. Com o `g7-cartoes.json` aplicado (cópia): ep1 s436 "Batalha: Zenonic", s497 "Batalha: Criança", s1101 (o título com o nome do lugar), ep2 s1844 "Batalha no labirinto da prisão" e s1774 (cartão aberto pelo toque no objeto) com a descrição nova — cabem sem rolar, botões ≥ 44 px, 0 erros.                                                                                                                                                                                                                                |
| 2º dedo no arrasto (pedido 7 da G4) | Bird (ep2 s1910): A guiando → B toca o palco e sai → o submarino volta a A e o segue: **3/3** (player de 14/10 05:52: 0/3). E o 2º dedo no PLACAR (`Pontos`, a pausa do slide) com o 1º guiando — roteiro da G4 (`pause-touch.ts second`, cópia em `local/.cache/g7/w5b/`): pausa 3/3, o submarino não se mexe (0 px), congela e volta sem morrer, 0 erros.                                                                                                                                                                                                                                     |
| labirinto de hover (pedido 4 da G5) | ep3 s2745/s2746/s2750: peteleco 9/9 na parede; arrasto 6/6 e rajadas 6/6 sem parede; PC 3/3 e 3/3 (detalhes e o limite de 24 px entre pontos: `runtime/CONTRACT.md`).                                                                                                                                                                                                                                                                                                                                                                                                                           |

Pedidos de outras tarefas à G7 abertos depois da retomada (seção G4 do `packages/modules/CONTRACT.md`):

- **G4 #7 (2º dedo acidental no arrasto)** — ATENDIDO no runtime (acima).
- **G4 #6 (pausa com o MOUSE)** — (a) o sinal "a pausa fechou" para o módulo é API (arquiteto). (b) o ❚❚ sobre o
  palco no caminho do cursor que é o avatar: **decisão da G7, sem mudança no player.** Numa tela 16:9 sem faixa não há
  lugar fora do palco e QUALQUER canto fica no caminho de um cursor-avatar; esconder o ❚❚ no mouse tiraria a única
  pausa visível do PC. O Bird já cobre (aviso "Esc pausa sem mexer o submarino" e a ESPERA na volta). Se o arquiteto
  criar uma dica do módulo (ex. `ctx.ui.pauseButton('touch')`), o player passa a respeitá-la (pedido 6).

**Portões (15/10):** `npm run gate -- player --paths packages/player` (01:31–01:37, vitest 307 s): typecheck OK,
prettier OK, **10/11 arquivos, 84 testes + 1 pulado** — os 6 `e2e-*` no Edge verdes (o pulado é o playthrough do ep3,
só com `VNBOBO_E2E_REAL=1`); o único vermelho continua `test/modules.test.ts`, do arquiteto (pedido 1). Runtime
(01:37): OK, 11/11 arquivos, 191/191 (`runtime/CONTRACT.md`, seção G7).

### Correção final W5 (15/10 02h30, G7) — achados do verificador independente

| Achado                                                                                      | Conferido                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (major) portão do player vermelho por `test/modules.test.ts`                                | Confirmado: o arquivo não muda desde 13/10 07:24 e espera `Não implementado` de uma batalha que já é `beta` ("battle: falta params.enemy"). A sugestão "trocar por `hovermaze`" **sozinha não basta**: o slide da fixture (`demo.s258`) declara `module: battle`, então `?modules=hovermaze` não roda nada nele.                                                                                                                                            | **Não editado** — o arquivo é do arquiteto dos minigames (PLANO_F2 §3; CLAUDE.md #6). Pedido 1 reescrito com a correção de 1 linha CONFERIDA numa cópia privada (`local/.cache/g7/w5c/modtest/`): **3/3 verdes**.                                                                                                                                                                                                                                                                                                             |
| (minor) 3 cartões de batalha ainda com a CHAVE da tabela de inimigos                        | Confirmado: dos 17 títulos de batalha do SUB, os de ep1 s562, s818 e s852 são a chave da tabela (o texto da caixa "Inimigo", fora do palco — sem espaço nem acento), não um nome que o jogador veja. O nome certo é o de quem fala nos slides vizinhos (s548–s563, s819–s824 e s837–s857; grafia do jogo). Os outros 4 títulos sem patch já são nomes que aparecem no jogo (conferido nos slides vizinhos; lista em `local/.cache/g7/w5c/battle-names.ts`). | `g7-cartoes.json`: **+3 patches** (`test` do título atual + `set` + `sourceHash`), cada um "Batalha: <nome de quem fala>" (35 no arquivo; textos só no patch, privado). Importação SEM gravar de TODOS os slides-alvo da pasta oficial: **35/35 `g7-cartao` `applied`**, 4/4 de acabamento, 3/3 da G5 (46 `applied` + 6 `skipped` do `decisoes-10`, só por causa do recorte). Edge a 800×360 (toque, site do verificador com os 3 títulos trocados na resposta): os 3 cartões cabem sem rolar, botões 82/80/70 × 44, 0 erros. |
| (minor) a nota "até lá o site oficial ainda tem os textos antigos" (pedido 4) estava ERRADA | Confirmado com o `checkPublishable` da CLI sobre os projetos oficiais (15/10 02h40): **SUB recusa** ("42 de 52 patch(es) obrigatório(s) NÃO aplicado(s)": 35 `g7-cartao-*`, 4 de acabamento, 3 da G5), **Salve recusa** (1 de 3: o "5 segundos"), JANTAR publica. Os `import/report.json` oficiais são de 13/10, anteriores a esses patches.                                                                                                                | Pedido 4 reescrito: reimportar SUB e Salve é **pré-requisito de QUALQUER `vnbobo build`** desses dois jogos — até lá o build dá `PublishRefusedError`; não existe "site oficial com os textos antigos".                                                                                                                                                                                                                                                                                                                       |

Nada do código do player/runtime mudou nesta correção (o `packages/player/dist` de 15/10 01:01 continua em dia —
conferido byte a byte pelo verificador). Roteiros e evidências: `local/.cache/g7/w5c/` (`battle-names.ts`,
`make-3-cards.ts`, `merge-3-cards.ts`, `only-spec.ts`, `cards3-edge.ts` + `cards3-edge.json` e capturas,
`publishable.ts`, `modtest/`).

**Portão (15/10 02h45):** `npm run gate -- player --paths packages/player` (vitest 247 s): typecheck OK, prettier OK,
**10/11 arquivos, 84 testes + 1 pulado**, os 6 `e2e-*` no Edge verdes; o único vermelho continua
`test/modules.test.ts` (do arquiteto — pedido 1, com a correção conferida). Runtime: nenhum arquivo de
`packages/runtime` mudou desde o portão verde do verificador (01:48, 11/11 arquivos, 191/191).

## Testes

Os arquivos `e2e-*` (Edge) formam o projeto `player-e2e` (`vitest.e2e.config.ts`, T13): no portão global rodam
depois dos outros projetos e um arquivo por vez; `npm run gate -- player` roda `player` e `player-e2e`.

- `test/player.test.ts` (happy-dom, fetch falso com a fixture): URL, resolver, desbloqueio por perfil,
  toque para jogar → título → jogo → pausa nativa → salvar → sair → Continuar; `?slide=` + cartão de
  desafio; `?still=` sem interface; projeto inválido = tela de erro; alvos ≥ 44 px no CSS; pausa
  sobreposta: "Salvar" volta para a pausa e o Voltar do Android fecha os slots primeiro; cartão aberto fecha
  quando o slide sai; (aceitação da F0) pedaço do 1º slide em 404 → "Tentar de novo"/"Voltar ao título", Voltar do
  Android = título, a rede volta → "Tentar de novo" começa; véu da pausa sobreposta no CSS.
- `test/e2e-network.test.ts` (Edge, fixture; aceitação da F0): UMA requisição abortada do 1º pedaço (`route.abort`
  uma vez) → o jogo começa (2 pedidos, 0 erros); OFFLINE (`setOffline`) → "Sem conexão", "Voltar ao título",
  online → "Tentar de novo" começa; rede LENTA (pedaço segurado) → "Carregando…", ❚❚ = pausa nativa sem "Salvar",
  "Sair para o título" abandona (o pedaço que chega depois não monta); Voltar do Android abre a pausa e o slide que
  chega entra por baixo dela.
- `test/e2e-fixture.test.ts` (Edge; pulado sem Edge): critérios 1–3 com a fixture.
- `test/e2e-system.test.ts` (Edge, fixture; 2ª revisão): Voltar de verdade (`page.goBack()` depois de uma
  página anterior) — título → Voltar → jogo → Voltar abre a pausa e a URL não muda; Voltar nos slots do
  título; jogo começado em RETRATO (360×800) fica pausado atrás do aviso e retoma depois de girar; PC
  1280×720: Enter/Espaço no botão focado do título e da pausa nativa, Esc com foco num botão fecha a
  pausa; slots (7 linhas) e configurações em 800×360 e 568×320: título e "Voltar" à vista, lista rola com
  arrasto de dedo de verdade (`Input.dispatchTouchEvent`) até o último slot; (aceitação da F0) o CSS PUBLICADO
  tem `backdrop-filter` sem prefixo nas telas e no véu da pausa (o minificador tirava).
- `test/e2e-audio.test.ts` (Edge com a política de autoplay REAL, sem a flag; projeto sintético com dois
  WAV gerados no teste): BGM toca depois do toque; mídia `playAcrossSlides = 3` continua (conectada, no
  contêiner do carry, tempo andando) nos 2 slides seguintes e para no 3º; 5 ciclos ❚❚ + "Despausar" e 5
  Esc/Esc não multiplicam o laço (quadros do jogo = rAF). Falha com o código antigo (conferido).
- `test/e2e-real.test.ts` (Edge + `local/projects/subteste`; pulado sem eles): `?still=`, vazamento e
  CARRY REAL (a 1ª mídia `playAcrossSlides > 2` do capítulo inicial, achada pelos dados, continua tocando
  depois de sair do slide; Edge sem a flag de autoplay) em slides reais (sempre); playthrough completo
  do ep3 (só com `VNBOBO_E2E_REAL=1`; ~5 min com CPU 4×).
- Apoio: `test/support/serve.ts` (servidor de teste: player + `game/` sintetizado de uma pasta de projeto,
  pedaços, `Range`, fontes livres, variantes do build — plano do build montado na SUBIDA e
  `warm(slides)` para gerar antes as variantes de uma amostra), `edge.ts` (Edge — `launchEdge({ realAutoplay })` —,
  Android, métricas, `trackMedia`/`mediaSamples` para seguir cada `<audio>`/`<video>` criado),
  `bot.ts` (bot que planeja no grafo do `@vnbobo/verify` e joga por toque, resolvendo senha e teclado; G7: cartão
  OU `devWinModule()` nos minigames prontos).
- **G7:** `test/controls.test.ts` (happy-dom: disposições, setores do direcional, multitoque por eventos de
  ponteiro, `releaseAll`, alvos ≥ 44/56 px no CSS), `test/pausespot.test.ts` (regra pura do ❚❚: faixas, cantos,
  menor sobreposição, alvos de tela cheia, áreas seguras, o que conta como alvo), `test/g7.test.ts` (player de
  verdade em happy-dom: controles no módulo — pausa solta e esconde, fim do módulo tira, PC sem controles, ❚❚ e "dev"
  com um 2º dedo (não primário) enquanto o 1º segura ↑ —,
  interruptores gravando o perfil, "Vencer minigame", folha de texto (OK/Esc/tocar fora; PC direto), código de save
  ida e volta + arquivo + outro jogo/lixo + slots cheios, tela cheia escondida sem a API, "Baixar capítulo" com
  Cache API em memória (o que entra, versão nova, falha de rede, Remover), cartão que diz por que apareceu, gancho
  `pauseSpot`, Configurações gravadas a cada mudança, ⚙ + ⛶ na pausa sobreposta e não na nativa);
  `test/e2e-mobile.test.ts` (Edge, fixture: `split`/`dpad` medidos com multitoque do CDP, ❚❚ tocado por um 2º dedo
  enquanto o 1º segura ↑, "dev" fora dos controles antes e depois da pausa, ❚❚ em 16:9 pelo hit test, folha com a
  altura pela metade, código pela área de transferência + arquivo por download/seletor, tela cheia, ⚙ + ⛶ na pausa
  sobreposta a 800×360 e 960×540 (hit test, Configurações, escolha gravada sem "Voltar"), PWA com service worker de
  verdade: baixar → offline → jogar; atualização → "Atualizar" → recarrega); apoio `test/support/boot.ts` (fixture
  com `fetch` falso e Cache API em memória).

## Pedidos

**T13 (13/10/2026):** o 1 foi **ACEITO** (dependências declaradas no `package.json` do player e no lock; nada
baixado). Pedidos de outros AO player, decididos na T13: `sourcemap: 'hidden'` + `fonts.css` fora do CacheFirst
(Pedido 3 do T11) **ACEITO**; recuperação de versão no 404 de pedaço (Pedido 9 do T11) e gancho público de
amostragem/GIF congelado no `?still=` (Pedidos 1 e 2 do T12) **ADIADOS para a F1** (`docs/CONTRATO_MUDANCAS.md`).

1. (arquiteto) Declarar `playwright-core` (e `@vnbobo/verify`, `@vnbobo/assets`, `@vnbobo/fonts`) como
   `devDependencies` do player: os testes os importam (já estão no `node_modules` do monorepo; nada foi
   instalado).

### Pedidos da G7 (14/10/2026)

1. **[ATENDIDO na W5 pelo arquiteto: o teste aponta a declaração `battle` da fixture para o esqueleto do registro — verde e independente do status da batalha]** **Arquiteto dos minigames — `test/modules.test.ts` (seu) está VERMELHO no portão do player**: o teste
   "?dev=1&modules=battle registra o esqueleto…" espera o erro `Não implementado`, mas a G1 implementou a batalha
   (agora `beta`) e o erro vira "battle: falta params.enemy". Sugestão: usar um módulo ainda `stub` (`hovermaze`) ou
   um módulo sintético que lança. Contorno: nenhum (o arquivo não é meu); os outros 4 arquivos do projeto `player`
   passam. **Ainda vermelho na retomada (14/10 05h40), na consolidação W5 e na correção final (15/10)** — o único
   vermelho do portão do player (arquivo sem mudança desde 13/10 07:24). Atenção: trocar só para `hovermaze` NÃO
   resolve — o slide da fixture (`demo.s258`) declara `module: battle`. A correção mínima, que mantém o que o teste
   quer provar (o módulo em teste roda no lugar do cartão; a falha vai para os erros e conta como PULAR), é a linha
   107: `.toContain('Não implementado')` → `.toContain('módulo battle: onEnter do módulo falhou')` — conferida numa
   cópia privada (`local/.cache/g7/w5c/modtest/`, vitest com happy-dom): **3/3 verdes**. Ela depende de a batalha
   continuar fora de `ready` (o 1º teste já confere isso); quando a G1 a promover, o teste precisa de um módulo
   sintético que lança (ex. injetado por `PlayerDeps.modules`, sem passar pelo `?modules=`) ou de um slide de fixture
   com um módulo ainda `stub`.
2. **[ATENDIDO na W5: `CONTRATO_MUDANCAS`, tabela W5]** **Arquiteto — `docs/CONTRATO_MUDANCAS.md` (W4)**: registrar os aditivos do contrato do player — URL `?sw=1`;
   ganchos `pauseSpot()`/`touchControls()`; nomes de cache `novelo-game-media`/`novelo-game-data`/`novelo-offline`
   (contrato com `offline.ts`); service worker `registerType: 'prompt'` + `clientsClaim`. E, no
   `runtime/CONTRACT.md` ("API de módulos — Pendências"), a linha "o desenho é do player (G7); até lá, a fileira" já
   pode sair (feito). Da retomada: a VARREDURA do hover nos slides com `startZone` (comportamento de entrada do
   `attachInput`, sem API nova — `runtime/CONTRACT.md`, seção G7) e o ❚❚/"dev" respondendo a um 2º dedo
   (interno do player, nenhum contrato muda). Da consolidação W5: a varredura segue o TRAJETO reportado (pontos
   agrupados) e o gesto VOLTA ao dedo que ficou quando um 2º dedo sai (comportamento de entrada, sem API nova —
   `runtime/CONTRACT.md`, seção G7); `PauseGeometry.height` (botões empilhados ⚙ + ⛶ da pausa sobreposta — interno
   do player).
3. ~~**G8 — textos de cartão com jargão**~~ — **COBERTO POR PATCH pela G7 (W5)**: `g7-cartoes.json` (35 patches —
   32 da consolidação + 3 da correção final: ep1 s562, s818, s852 —, `applied` na importação sem gravar; conferido no
   Edge — "Consolidação W5", item 3, e "Correção final W5"). A G8 só precisa
   reimportar (pedido 4). Se preferir reescrever esses textos no perfil (`subteste.json`: o título "Batalha:
   `$text(Inimigo)`" e a descrição do labirinto da prisão), os `test` dos patches deixam de passar e eles não se
   aplicam (aviso `patch.testFailed`) — pode apagar o arquivo junto. Opcional (pedido da G4): o texto do ep2 s571 fala
   só do mouse — no toque o aviso do módulo cobre.
4. **G8 — reimportar SUB e Salve** para os patches entrarem nos projetos: `g7-acabamento.json` nos dois e, no SUB,
   `g7-cartoes.json` e os da G5 (`g5-alterno-cor.json`, `g5-grupos-ocultos.json` — pista e cor do teclado do ep1 547,
   menu iniciar do PC do ep3 126); `sourceHash` conferidos (15/10 02h40): os 42 da G7/G5 no SUB e o do Salve
   `applied` na importação sem gravar. **Reimportar é PRÉ-REQUISITO de qualquer `vnbobo build subteste` /
   `vnbobo build salve`:** os `import/report.json` oficiais são de 13/10, anteriores a esses patches, e o
   `checkPublishable` da CLI recusa (DECISOES #10) — `PublishRefusedError` "42 de 52 patch(es) obrigatório(s) NÃO
   aplicado(s)" no SUB e "1 de 3" no Salve (medido 15/10 02h40; o JANTAR publica). Não existe, então, "site oficial
   com os textos antigos": quem precisar de um build ANTES da reimportação (verificador, F2_STATUS) só consegue com
   `VNBOBO_BUILD_ALLOW=patches` (para conferir localmente, nunca para publicar) ou de uma cópia com os patches
   aplicados. Depois da reimportação, conferir no `import/report.json` os 52 (SUB) e 3 (Salve) como `applied`.
5. **[W5: RECUSADO por ora — sem consumidor; se vier, por `@vnbobo/modules/testing`]** **Arquiteto (opcional — só se a G8 quiser o labirinto de hover do PC do ep3 no percurso da série PELO FlowBot):**
   exportar o planejador da G5 (`solveHoverMaze`, `clearanceProbe`, `simplifyPath`, `HOVERMAZE_BOT` de
   `modules/src/hovermaze`) por `@vnbobo/modules` (ou `/testing`); com ele o `FlowBot` ganha o passo "arrastar
   desde a zona" nas arestas `object.hover` dos slides com `startZone` (grade do teste de toque da página, traçado
   com folga, espera do fantasma do s2747 — o roteiro da G5 é a referência). Contorno: o roteiro da G5
   (`local/.cache/g5/edge.ts mazefull`) ou `?slide=`; o labirinto é um desvio do ep3, não o caminho principal.
6. **[W5: o ❚❚ no mouse vai à G7b; o sinal "a pausa fechou" ADIADO — o quadro do ⏵ não chega mais ao módulo e o seguinte tem `dt` 0]** **Arquiteto dos minigames (API, opcional — pedido 6 da G4):** uma dica do módulo para o botão de pausa do player
   (ex. `ctx.ui.pauseButton('touch')`: no MOUSE, nada de ❚❚ por cima do palco — Esc e o objeto de pausa do slide
   continuam) para os módulos em que o cursor é o avatar (Bird), e o sinal "a pausa fechou" (`ctx.resumed()` ou
   `onResume`). Com a dica, o player esconde o ❚❚ no mouse enquanto o módulo roda. Contorno (do módulo): o aviso "Esc
   pausa sem mexer o submarino" e a ESPERA na volta.

## G7b — cursor de toque e ❚❚ do mouse nos minigames (W6, 15/10/2026)

Dono: G7b (`docs/PLANO_F2.md` §G7b; no player só o que a entrada precisa). O comportamento da entrada está no
`runtime/CONTRACT.md`, seção "G7b" (cursor de toque nos labirintos de hover, mouse preso no palco, 2º dedo nos
módulos — com os números do Edge).

- **Desenho do cursor de toque** (`src/touchcursor.ts`, `attachTouchCursor`): ouve o `TOUCH_CURSOR_EVENT` do runtime
  no `host` do palco e desenha `.nvp-touchcursor` (anel de `max(44px, --vnbobo-touch-min)`, branco com sombra escura,
  o PONTO de teste vermelho no centro — `.nvp-touchcursor-dot`) na raiz do player, em px = deslocamento + pt × escala
  do encaixe (`lastFit`), reposicionado no redimensionamento; `pointer-events: none`, `z-index` 8 (abaixo do ❚❚, dos
  controles e das telas); `hidden` quando o runtime manda `null` (fora dos labirintos, na pausa, no mouse). Não existe
  no modo `?still=`.
- **Gancho novo** (aditivo, `PlayerTestHooks`): `touchCursor()` → `{ x, y }` (pt do palco — o ponto em que o hover é
  testado), `clientX`/`clientY` (centro do desenho) e `sizePx` (lado medido), ou `null` = escondido.
- **❚❚ com o MOUSE num minigame** (pedido 6b da G4, `app.ts#updatePauseButton`): com o mouse em uso (o tipo do ÚLTIMO
  ponteiro, `pointerdown`/`pointermove` na janela; sem nenhum ainda, aparelho sem toque) e um minigame RODANDO no slide
  (`Slide.module` ou `Slide.challenge.module` declarado no projeto, registrado no jogo e fora do modo história — a
  regra do runtime), o ❚❚ não aparece, nem no palco nem na faixa: no Bird o submarino segue a ALTURA do mouse e ir
  até o botão o levava junto (2/2 mortes medidas pela G4). Esc e a pausa do próprio slide (o placar) continuam; o
  botão volta no fim do minigame, num slide comum, no modo história (cartão) e assim que o ponteiro é toque/caneta
  (recalculado a cada slide e a cada troca de tipo de ponteiro). O "dev" (`?dev=1`) não muda.
- Testes (`test/touchcursor.test.ts`, happy-dom, 6): o desenho no ponto do runtime pelo encaixe, esconder com `null`,
  acompanhar o encaixe e sair no `destroy`; o CSS (≥ 44 px, centrado, sem pegar toque, `hidden`); no jogo de verdade
  (fixture com um labirinto): o 1º toque mostra o cursor no centro da zona pelo gancho, arrastar o move e sair do
  labirinto o esconde; ❚❚ no PC some com o minigame rodando (Esc pausa) e volta no slide seguinte; no toque fica, o
  mesmo aparelho passando ao mouse o tira e o toque o devolve; no modo história fica. Edge: `runtime/CONTRACT.md`,
  seção G7b (desenho 44×44 px no Android 800×360; Bird no PC sem ❚❚ e com Esc pausando; Android com ❚❚ na faixa).

## W7 — correção final dos jogos (aceitação, 16/10/2026)

Dono: integrador dos jogos (W7; `packages/player/**`, `runtime/**`, `modules/**`, perfis do importador e os patches
privados). Achados do revisor de aceitação (`local/.cache/w7/GAMES.accept.json`); medidas no Edge headless pelo SITE
CONSTRUÍDO (`local/dist/<jogo>` em `/<jogo>/`, servidor tipo GitHub Pages), Android 800×360 (toques reais por CDP,
CPU 4×) e PC 1280×720. Roteiros e capturas: `local/.cache/w7/games-fix/` (privado). A parte do runtime (BGM e o
aviso do slide sem internet) está no `runtime/CONTRACT.md`, seção "W7".

### Feito (achado a achado)

- **Direcional fora do texto** (`src/controlspot.ts`, `app.ts#placeTouchControls`, CSS `nvp-dpad-compact`/
  `nvp-dpad-ghost`): no layout `dpad` o direcional fica no canto de baixo à esquerda quando não tapa NADA que o
  jogador precisa ver (texto visível ou que vai aparecer — as respostas da cirurgia entram com animação —, alvos de
  toque e figuras pequenas sem texto, como a seta `Cursor`); senão anda pela faixa de baixo (passo 8 px, centro até
  50 % da largura — a metade direita é do OK), primeiro no tamanho normal, depois COMPACTO (braço 44 px, o alvo
  mínimo); sem lugar livre, o de menor sobreposição, mais transparente. Recalculado a cada slide, quando os controles
  mudam e no redimensionamento. Gancho: `touchControls().dpad`.
- **Dica de 1ª vez do cursor de toque** (`src/touchcursor.ts`, `TOUCH_CURSOR_HINT`): ao aparecer o cursor de um
  labirinto de hover no toque, uma faixa curta "Arraste o dedo em qualquer lugar da tela para mover o ◯ — sem
  encostar nas paredes." do lado LONGE do cursor, sem pegar toque; some no 1º arrasto e não volta na visita depois
  de o jogador guiar o cursor de verdade (`HINT_LEARNED_PT` = 60 pt). Gancho: `touchCursor().hint`.
- **Imagens do slide sem internet** (`app.ts#watchBrokenImages`, `OFFLINE_IMAGES_TEXT`): falha de imagem do palco com
  `navigator.onLine === false` mostra UMA vez por queda "Sem internet: algumas imagens não carregaram (elas voltam
  quando a conexão voltar). Para jogar sem internet, baixe o capítulo em Capítulos."; no `online` as imagens que
  falharam e ainda estão na tela são pedidas de novo (o slide atual se recupera, não só o seguinte).
- **"Baixar capítulo" com o tamanho ANTES** (`offline.ts` `knownEstimate`/`rememberEstimate`/`wireBytes`,
  `app.ts#offlineRow`): o 1º toque calcula o plano (lê só os pedaços JSON do capítulo) e PERGUNTA "Baixar 90,9 MB
  para jogar sem internet? (use o Wi-Fi se puder)" — `offline-confirm-<cap>` "Baixar (90,9 MB)" / `offline-later-<cap>`
  "Agora não"; o número fica guardado por build no `localStorage` (conveniência, nunca estado do jogo) e o botão passa
  a dizer "Baixar capítulo (90,9 MB)" e baixa direto. A estimativa usa o tamanho NO FIO dos pedaços (`content-length`,
  comprimido) e um HEAD das fontes (que o manifesto não lista).
- **Painel de slots/Configurações/código com o jogo pausado** (CSS `.nvp-root.nvp-paused …`): fundo
  `rgba(0,0,0,0.94)` — os botões da pausa sobreposta do SUB não aparecem mais através dos "Slot 1/2/3".
- **Botões flutuantes da pausa sobreposta** (`pausespot.ts` `prefer`, `app.ts#placeFloating`): ⚙/⛶ empilhados no
  canto livre também do TEXTO visível da pausa (o HUD de dinheiro/seta "»" do SUB no canto de cima à direita),
  conferidos de novo a cada 500 ms com a pausa aberta (loja/deck mudam o slide) sem pular de um canto ainda livre.
- **Rótulos dos saves** (`ui.ts#saveLabel`/`slotTitle`): num jogo de vários capítulos de história, o capítulo antes
  da seção — "Continuar — Episódio 1 · Ch 1 - Parte 2", "Slot 1 / Episódio 1 · Prólogo · data · tempo"; seção igual
  ao capítulo ou sem nome = só o capítulo; o automático do capítulo não repete o episódio ("Automático" em cima de
  "Episódio 1 · Prólogo"). Jogo de um capítulo e launcher: a seção, como antes. Vale para os saves antigos (lido do
  projeto pelo slide).
- **Toque que não acerta nada num slide que só avança pelos botões** (`app.ts#watchMissedTaps`, CSS `.nvp-pulse` com
  `scale`, respeita "reduzir movimento"): os alvos de clique visíveis (até 4) PULSAM uma vez — o ▶ do JANTAR 214
  (patch da G8, pergunta 8 do PLANO_F2). Não vale em slide de tocar-em-qualquer-lugar, labirinto, minigame, hover,
  escolhas ou animação interativa; arrasto e dois dedos não contam. Gancho: `missPulses()`.

### Decisões (com motivo)

- Direcional: NÃO encolher para a faixa lateral de 80 px — caberia só com braço de 26 px, abaixo do alvo mínimo de
  44 px; andar pela faixa de baixo e o compacto resolvem as caixas de texto nas 13 cirurgias. Em 4 delas, a 800×360,
  não existe lugar livre de tudo: o menor custo é cobrir a SETA da cirurgia na posição de partida (ela anda para a
  resposta escolhida no 1º toque), com o direcional translúcido — nenhuma resposta fica coberta.
- Cursor de toque: a razão de 1/4 do movimento do dedo (G7b, medida) fica; a dica explica a regra.
- JANTAR 214: o patch da G8 fica (pergunta 8 continua do Erick, padrão escrito); o pulso dá o retorno visual pedido.
- Tamanho do download: perguntar no 1º toque (o plano precisa ler os pedaços JSON — 82–397 KB — e não deve gastar
  dados sem o jogador pedir); depois o número aparece antes do toque.

### Medido (Edge, sites reconstruídos em 16/10)

- Direcional × caixas das respostas (13 cirurgias; antes = canto de sempre 10,182,168 px): a 800×360 cobria 34,2 % da
  resposta de baixo à esquerda em s676/s683/s985, 37,8 % em s1025, 27,8 % em s1012 e 19,4 % em s1043/s1046/s1049;
  depois 0 % de qualquer resposta nas 13 (s1012/s1043/s1046/s1049: compacto no canto; s676/s683/s985: normal em
  x=306 px; s1025: compacto em x=298 px; as outras 5 no canto de sempre). A 960×540 com toque: 0 % nas 13 (4 com o
  compacto em x=322 px).
- Dica do cursor: na entrada dos 4 labirintos (SUB ep3.s2745/s2746, JANTAR cap1.s963/s1279) a faixa aparece
  (400×55 px, `pointer-events: none`) e some no 1º arrasto; labirintos vencidos com o roteiro: 7 traços/7,7 s e 14/12,0 s
  (SUB), 12/11,7 s e 46/31,2 s (JANTAR); 0 erro.
- Imagens sem internet: salto offline para ep1.s491 (pedaço já lido) = 4 de 6 imagens quebradas + o aviso; com a rede
  de volta, 0 quebradas NO MESMO slide; 0 erro de jogo/página.
- "Baixar capítulo": pergunta com o tamanho em 1,7–2,9 s — SUB ep1 65,4 MB, ep2 90,9 MB, ep3 28,3 MB; Salve 7,5 MB
  (baixado de verdade: 7,69 milhões de bytes no fio); JANTAR 25,0 MB. O plano leu 397/305/82 KB de pedaços no SUB.
- Pausa sobreposta do SUB: PC 1280×720 com ⚙/⛶ no canto de baixo à esquerda (6, 618 px) sem cobrir nada; Android na
  faixa da direita; slots com fundo 0,94. JANTAR 214: toque (Android) e clique (PC) no meio = fica no cap1.s962 e o ▶
  pulsa; no ▶ = cap1.s963; 0 erro.

### Testes (happy-dom; `npm run gate -- player` verde)

`test/controlspot.test.ts` (novo, 5), `test/w7.test.ts` (novo, 7: rótulos e nome do slot, imagens offline + nova
tentativa no `online`, pulso só no slide de botões, CSS do pulso e dos slots), `g7.test.ts` (direcional fora do texto
no jogo de verdade; tamanho antes de baixar), `touchcursor.test.ts` (dica de 1ª vez), `pausespot.test.ts`
(`prefer`), `e2e-mobile.test.ts` (Edge: o tamanho antes de baixar).

### Pendências

- Legibilidade das cartas no celular (descrições a 5–6 px CSS a 800×360): toque longo/ampliar carta = F5+.
- Android de verdade (direcional compacto, dica, pulso) fica para o Erick.

### Pedidos da W7

1. **[W7: ACEITO — registrado]** **Arquiteto — registros (`docs/CONTRATO_MUDANCAS.md`):** ganchos aditivos `touchControls().dpad`,
   `touchCursor().hint` e `missPulses()`; ações novas `offline-confirm-<cap>`/`offline-later-<cap>` (o 1º toque em
   `offline-download-<cap>` agora pergunta); `PlayerDeps.estimates` (aditivo). Nada no barril. Contorno: nenhum
   necessário (tudo aditivo).

## P02 — player de visual novel (F5, W9, 17/10/2026)

Dono: P02 (`docs/PLANO_F5.md` §P02 e §3) — `packages/player/src/**` (inclusive `offline.ts`), `packages/player/test/**`,
`packages/runtime/src/core/reader.ts` (novo) e esta seção. Construída SÓ sobre os ganchos da P01 (`runtime/CONTRACT.md`,
"P01", item 7: evento `slide` com a fala, `lineComplete`, `swipe`, `canSkip`, `advance()`, `snapshot()`/`rollback()`,
`setTextScale`, `Game.resolved`) — nenhuma linha do `game-runtime.ts`, do render ou do formato mudou. Nada de
`SaveData` mudou (`SAVE_FORMAT_VERSION` 1, PLANO_F5 §1.10); as preferências novas são as que JÁ existiam no formato
(`PlayerPrefs.autoDelayMs`/`autoPerLetterMs`/`skipUnread`/`textScale`).

**Estado: FEITA** (W9, fim da onda 2 — nota do arquiteto: o critério que ficara PARCIAL, os 3 tamanhos nos 3 jogos,
FECHOU com o piso do reajuste aplicado no render — ver "Respostas do arquiteto", no fim da seção). Até então: os 3
tamanhos do texto nos 3 jogos: sem o piso do reajuste (Pedido 2,
render) o Grande/Muito grande deixa a fala do Salve MENOR que no Normal. Correção final da verificação independente
aplicada (subseção "Correção final", no fim). Marcos que outras tarefas podem usar (anunciados aqui):

- **Telas reaproveitáveis — PRONTO** (E12 (5); a prévia do editor e a V08): `src/screens.ts` é um ponto de entrada SEM
  o boot (não alcança `app.ts`/`index.ts`/`main.ts` — conferido por teste): `PlayerScreens` (pausa nativa, slots com
  código/arquivo, Configurações com as preferências de VN, cartão "Vencer / Perder / Pular", fim de jogo) sobre
  QUALQUER `Game` + `ScreensHost` (o que é do app), e reexporta `UiLayer`, `createTouchControls`, `VnLayer`/`VnHost`.
  O `PlayerApp` usa a MESMA classe (nada mudou para o jogador). Importar pelo pacote espera o Pedido 3 (o `exports`).
- **Leitor de VN puro — PRONTO** (V08, prévia do editor): `runtime/src/core/reader.ts` (`Backlog`, `slideLines`,
  `speechBlocks`, `readerCanSkip`, `autoWaitMs`/`letterCount`, `RollbackTrail`, `READER_CONFIG`) — sem DOM nem Node
  (`tsconfig.src.json`). No barril `@vnbobo/runtime/core` só depois do Pedido 1 (até lá: `src/vnreader.ts`).

### Feito (item a item do PLANO)

1. **Histórico** (`src/backlog.ts`, `vn.ts`; regra em `core/reader.ts`): as falas vistas na sessão (até 300), a mais
   nova embaixo e à vista, o nome numa etiqueta na COR do falante (texto claro/escuro pelo contraste), os trechos com
   ênfase (`LineRun`). Abre pelo menu rápido (`quick-backlog`), pela roda do mouse para cima no palco e pelo arrasto do
   dedo para BAIXO (o `swipe` da P01: limiar de 64 px, nunca num slide com hover por arrasto); nunca em minigame/
   desafio/labirinto, na pausa ou com outra tela por cima. Fecha por "Fechar" (`backlog-close`), Esc, Voltar do Android
   e roda para baixo com a lista no fim. Tocar numa fala não navega (v1). **Fala v0 (os 3 jogos, sem compactar)**: o
   texto das caixas `text.role: 'dialogue'` VISÍVEIS (o mundo vale: `hide`/`setText`, pela linhagem) e o nome da
   etiqueta `speaker` MAIS PERTO (até 96 pt — a regra da I01), na cor do preenchimento dela (senão o contorno dela,
   senão o da caixa — o JANTAR). Sem repetir: texto igual no MESMO slide conta uma vez (a 2ª camada do estilo B do SUB)
   e uma caixa com o MESMO texto do slide anterior já foi vista (a narração do Salve que fica na tela). Fala F5 = a
   `ResolvedLine` do evento (`slide.line`). Montagem: as 16 mais novas na hora (`BACKLOG_FIRST_ITEMS`), as antigas
   POR CIMA em fatias de 48 por quadro (`BACKLOG_CHUNK_ITEMS`; só elas com `content-visibility`, fora da vista); a
   lista segue o FIM (a fala mais nova à vista) até o jogador mexer nela (dedo, roda, teclado) — rola até o fim na
   abertura, de novo depois do 1º quadro e a cada fatia — e nenhum item encolhe na coluna (`flex: none`); a tela é
   "aquecida" uma vez num momento ocioso depois do 1º slide (a 1ª abertura pagava ~140 ms de estilo/fonte com CPU 4×).
2. **Pular só o lido** (`vn.ts#canSkip` → `GameOptions.canSkip`; `readerCanSkip`): ⏩ do menu rápido (`quick-skip`) ou
   Ctrl segurado (a ação `skip` do runtime — os dois são o MESMO pipeline: o ⏩ segura a ação). Passa só pelo que foi
   visto ANTES desta entrada (`SkipInfo.seenBefore` = `PlayerProfile.seen`) e nunca por campo de texto; as outras
   paradas (escolha, módulo/desafio, tela que espera resposta, fim do capítulo, slide sem avanço) são do runtime. O ⏩
   se DESLIGA onde o pular parou (motivo em `vn().lastStop`: `não lido`, `escolha`, `minigame`, `campo de texto`, `sem
avanço`, `parado` — 5 s sem slide novo) e não liga onde não há o que pular ("Não dá para pular aqui"); ligar num
   slide ainda não lido explica a regra (`SKIP_UNREAD_HINT`), e o Ctrl recusado por "não lido" mostra o MESMO aviso,
   uma vez por sessão da página (o Ctrl repete o pedido a cada passo). "Pular também o que ainda não li"
   (`skip-unread`) = `PlayerPrefs.skipUnread`.
3. **Auto** (`quick-auto`): no `lineComplete` (fim da máquina de escrever e das entradas), espera `autoDelayMs + letras ×
autoPerLetterMs` (letras = a unidade da máquina de escrever, `iterationUnits`, sem espaços) e chama `Game.advance()`
   (o mesmo pipeline do toque; `blocked` em escolha/módulo/campo de texto — o Auto fica esperando). A pausa, o
   histórico e a lupa SEGURAM a espera (recomeça inteira ao fechar). Velocidades nas Configurações (`auto-speed`):
   Lenta 1.600 + 60/letra, Normal 1.000 + 40 (o padrão, `READER_CONFIG`), Rápida 500 + 20 ms. Ligar o Auto desliga o ⏩
   e vice-versa.
4. **Voltar fala** (`quick-back`; `RollbackTrail`): o instantâneo de ENTRADA de cada slide (`Game.snapshot()`, o do
   autosave; até 40 slides) e "Voltar" = `Game.rollback` da última PARADA antes do atual (variáveis, mundo, pilha,
   música — tudo). Passa POR CIMA dos slides de PASSAGEM (`trailKind`, `TrailEntry.passing`): o que avança sozinho
   pelo `afterMs` sem aceitar gesto (`pass`: o passo de movimento da F5, as transições de 0 ms dos jogos) e o que
   aceita gesto mas avança sozinho (`timed`: `tapAnywhere` ou objeto interativo com `afterMs`) e SAIU sozinho sem
   nenhum gesto do jogador (toque/clique/tecla na página; o avanço do Auto conta como gesto) — voltar até eles os faria
   avançar de novo na hora e o jogador ficava preso no slide atual. NÃO atravessa minigame/desafio (a trilha recomeça
   depois dele) nem a entrada de capítulo (capítulo novo = trilha nova); atravessa escolha (pergunta 3 do PLANO_F5
   §5, o padrão). O histórico é cortado no mesmo ponto; se o `rollback` falhar, trilha e histórico voltam como
   estavam ("Não foi possível voltar").
5. **Tamanho do texto** (`text-size`: Normal 1, Grande 1,25, Muito grande 1,5 — `TEXT_SCALES`; `PlayerPrefs.textScale`):
   `GameOptions.textScale` na criação e `Game.setTextScale` ao mudar (o render reajusta as caixas `dialogue`/`speaker`
   medindo no DOM — P01). O PISO do reajuste com escala > 1 (encaminhado à P02 na W9) é uma linha do render: Pedido 2,
   com a medida.
6. **Modo leitura em retrato** (`src/reading.ts`; pergunta 4, o padrão): celular EM PÉ num jogo de paisagem, slide de
   FALA (toque em qualquer lugar avança, sem escolha/minigame/campo de texto, com uma caixa de fala visível —
   `speechBlocks`: a vaga `dialogue` do layout ou a caixa `text.role` da Fala v0) = o palco em cima, na largura da tela,
   e a FOLHA DE LEITURA embaixo (letra 19 px, `--nvp-read-size`, nome na cor do falante). As caixas de fala, as etiquetas
   e (com layout) todas as vagas somem do palco (`opacity: 0 !important`: continuam lá para o runtime medir/animar/
   testar o toque) — o texto não aparece duas vezes. A folha segue a MESMA máquina de escrever (cada letra copia, a
   cada quadro, a visibilidade da `.nv-ch` correspondente do palco) e tocar nela = `Game.tap()`: o 1º toque completa,
   o seguinte avança. Entrar de novo no MESMO slide (goto/laço para si mesmo, voltar fala para o mesmo ID) monta uma
   visão nova no palco: a folha é refeita pela ENTRADA (a ordem do evento `slide`), não pelo ID. Os outros slides
   continuam pedindo para girar (o aviso e a pausa de sempre).
7. **Lupa por toque longo** (`src/zoom.ts`; GAMES (5)): só com o DEDO, fora de labirinto (zona de início) e de hover
   por arrasto: o dedo parado (folga 12 px) por 500 ms sobre texto PEQUENO (< 12 px CSS na tela) abre a lente. Foco
   (`pickZoomFocus`, pura) = o objeto de CIMA com texto pequeno sob o dedo, subindo até o GRUPO de nível mais alto que
   ainda vale (a carta inteira, também com o dedo na figura dela); nunca um objeto com caixa ≥ metade do palco (as fotos
   de tela cheia do ep1). Texto < 3 pt ou transparente não conta (truque de layout das cartas). Ampliação: o menor texto
   legível do foco fica ≥ 16 px CSS (até 8×); a lente é uma CÓPIA do slide naquele instante (sem mídia), arrastável
   dentro; tocar, ✕ (`zoom-close`), Esc ou Voltar do Android fecham. O gesto que abriu NÃO vira clique (`pointercancel`
   para o runtime: a carta não é jogada); toque curto continua sendo toque. `contextmenu` e `-webkit-touch-callout`
   bloqueados no palco.
8. **Menu rápido** (`src/quickmenu.ts`): ⏩, Auto, Histórico e Voltar numa coluna RECOLHÍVEL atrás de UM alvo de 44 px
   (`quick-menu`), junto do ❚❚: com o ❚❚ na FAIXA lateral (800×360) logo abaixo dele, fora do palco; sem faixa (16:9)
   ao lado do ❚❚ se o lugar estiver livre, senão o 1º canto livre pela regra do ❚❚ — livre = sem cobrir os retângulos
   do RESOLVIDO (vagas do layout — `Game.resolved.layoutObjects` —, caixas `dialogue`/`speaker`, objetos `ui` e alvos de
   toque; `quickObstacles`/`quickSpot`, puras). Some em minigame/desafio/labirinto, na pausa e com tela por cima. A
   coluna fecha a cada escolha, num toque fora e no Voltar. No PC (mouse: `hover: hover` e `pointer: fine`) o alvo
   SOBRE o palco fica mais discreto (opacidade 0,25) até o mouse passar ou o foco chegar nele (no 16:9 sem faixa não
   há lugar fora do palco; ele só cobre cenário). **Voltar do Android** (`app.ts`, sentinela do histórico):
   fecha a lupa, o histórico ou o menu aberto ANTES da pausa; nunca sai do jogo.
9. **Offline por capítulo sobre a FAMÍLIA resolvida** (`offline.ts`): os pedaços publicados têm os slides CRUS; o plano
   lê também os pedaços das BASES de outra seção/capítulo (`inheritanceChain` em laço; `slideChunkFiles` = a conta do
   `sectionChunkIndex` da fonte do runtime), resolve (`createSlideResolver`) e junta as imagens que só existem no
   resolvido (`collectImageRefs` do resolvido: herdados, `overrides.image`, retrato da vaga, objetos do layout), os
   assets dos layouts usados (`collectLayoutAssetIds`) e os retratos/sprites das falas (`characterImage`). Slide sem
   campo da F5 = o MESMO plano de antes (os 3 jogos).
10. **Telas reaproveitáveis** (`src/screens.ts`, marco acima): pausa, slots, código, Configurações, cartão e fim de
    jogo saíram do `app.ts` sem mudar rótulo, `data-nv-action`, ordem ou navegação; as Configurações ganharam as
    preferências de VN (`text-size`, `auto-speed`, `skip-unread`) depois da velocidade do texto.
11. **Playthrough longo do ep3 que parava no `endShow`** (encaminhado pela P01/I01): era o ROTEIRO. A ação `save` do
    botão "concluir + salvar" (`ep3.s2880/26`) abre a tela Salvar (slots) POR CIMA do slide; o teste tocava o "voltar"
    (`endShow`) por baixo dela e nada acontecia — o player estava certo (o mesmo com o HEAD). `e2e-real.test.ts` agora
    escolhe o slot 1, espera a tela fechar e toca o "voltar"; o `endShow` volta ao `menu.*`.
12. **Ganchos de teste** (`window.__vnbobo`, aditivos): `vn()` (`VnState`: histórico — aberto, tamanho, `lastOpenMs`, as
    últimas 60 falas —, `skip`, `auto`, `canBack`, `trail`, `backTo` (para onde o Voltar leva), `trailPassing`
    (passagens na trilha), `lastStop`, `autoLog`, menu rápido com lugar e obstáculos,
    lupa, modo leitura, `textScale`, `rollingBack`, `lineComplete`) e `vnMemory()` (o que a camada guarda, em JSON, e o
    custo dela por entrada de slide). `null` no `?still=` (a camada não existe no modo captura).

### Decisões e desvios (com motivo)

- **O leitor puro mora no runtime (`core/reader.ts`)** e a camada com DOM no player (`vn.ts`): as regras (o que entra
  no histórico, o que o pular atravessa, a espera do Auto, a trilha do voltar) são testáveis em Node e servem à prévia
  do editor sem o player. O barril `core/index.ts` é do arquiteto: ponte `src/vnreader.ts` (o ÚNICO import por caminho).
- **O ⏩ segura a ação `skip` do runtime** em vez de um laço próprio de `advance()`: uma regra só para Ctrl e ⏩ (o
  `canSkip` da P01 e as paradas de sempre), e o pular continua completando timelines como antes.
- **Histórico da Fala v0 pela regra de distância da I01 (≤ 96 pt)** e não pelo "semelhante" do editor: o player não
  tem o documento e os papéis já vêm marcados; nos 3 jogos a etiqueta certa está sempre a ≤ 96 pt (60/60 falas do ep3
  com nome).
- **Trilha do voltar com 40 slides** (o critério pede 10): cada entrada é um instantâneo do tamanho de um save (1–8 KB por
  slide nos 3 jogos; a trilha cheia do SUB ep1 = 33 instantâneos, 264 KB — medido em `vnMemory`).
- **Modo leitura esconde as vagas por opacidade, não por `display`**: o runtime continua medindo e animando a caixa e a
  folha copia o estado das letras dela; tirar a caixa da árvore mudaria o palco (regra 6 do PLANO_F5).
- **Lupa é uma cópia do slide, não um `transform` do palco**: o palco não muda (o jogo não "sabe" da lupa) e o
  arrasto dentro dela não vira gesto do jogo.
- **Menu rápido some na pausa**: a pausa sobreposta dos jogos tem botões próprios (⚙/⛶ da W7 continuam onde estavam).
- **Custo por slide medido e cortado**: a camada de VN roda no evento `slide` (histórico, instantâneo, pular, menu,
  leitura). O perfil por parte (SUB ep1, 300 slides, CPU 4×) mostrou o lugar do menu rápido como o grosso (mediana 1,8 /
  p95 4,7 ms): o `floatingGeometry()` do app media de novo, a cada slide, a sonda das áreas seguras e a variável do alvo
  mínimo DEPOIS de escritas no DOM (dois cálculos de estilo forçados). Agora a geometria fica guardada por ENCAIXE
  (`lastFit`, refeito a cada redimensionar/girar/modo leitura — vale também para o ❚❚ da W7, que pagava o mesmo), o
  `vn.ts` lê antes de escrever e o menu só escreve o que mudou: o lugar do menu caiu para mediana 0,2 / p95 1,0 ms.
- **Voltar fala: parada × passagem pela ESTRUTURA do slide e pelo gesto** (correção final): `pass` (avança sozinho e
  não aceita gesto) é passagem sempre — mesmo que o jogador toque, impaciente, num passo de movimento; `timed` (aceita
  gesto e tem `afterMs`) é parada só se houve gesto nele. Gesto = `pointerdown` na raiz do player ou `keydown` no
  documento (fase de captura) e o avanço do Auto; o `Game.advance()`/`tap()` chamado por código (testes) não conta.
  Trade-off: a fala com tempo em que o jogador NÃO tocou (JANTAR: 7 slides com toque e `afterMs` 2.000; SUB `ep1.s351`,
  que fica ~0,1 s) e o menu com tempo em que ele não clicou viram passagem — voltar até eles os faria sair sozinhos de
  novo; o histórico guarda a fala. Censo (`local/projects`, só leitura): `pass` SUB 526 / Salve 81 / JANTAR 126 slides;
  `timed` 56 / 5 / 22 (toque + `afterMs`: 1 / 4 / 7; objeto interativo + `afterMs`: 55 / 1 / 15).
- **Histórico em fatias, sem virtualizar**: 48 falas antigas por quadro (6 fatias com 300) e `content-visibility` só
  nelas — com `flex: none` o item fora da vista fica no tamanho reservado (64 px) e não é desenhado; a virtualização
  (lista com janela) não se paga em 300 itens curtos.
- **Escala "Grande" não cresce onde a caixa já está cheia** (o reajuste encolhe até caber): no Salve as caixas estão
  justas e a fala NÃO cresce com 1,25/1,5 — o ganho de leitura no celular em pé é o modo leitura. Hoje, sem o piso, ela
  chega a ficar MENOR que no Normal (Pedido 2).
- **Desvio medido — JANTAR no Normal (1×)**: 30 das 59 caixas de fala/nome da amostra (28 etiquetas de nome e 2 caixas)
  já transbordam a LINHA em até 7,4 pt no tamanho de sempre (fonte livre no lugar da Arial Rounded numa etiqueta de
  34 pt), como antes da P02 — o render não mexe em nada com escala 1 (contrato da P01). Nos tamanhos Grande e Muito
  grande o reajuste deixa ≤ 0,17 pt. É o domínio das fontes/fidelidade (DECISOES #7, "relatório de textos que
  transbordam"), não do player; fica registrado (Pendências).

### Testes (happy-dom, `--project player`; Edge, `--project player-e2e`)

- `backlog` (11): falas F5 com nome/cor/trechos; Fala v0 com a etiqueta mais perto e longe demais = narração; sem
  repetir (estilo B, frase que fica na tela); o mundo vale; cor (alfa 00, contorno da etiqueta, da caixa); `Backlog`
  (ordem, corte, máximo); no jogo — fixture `vn` (NVL/chat não repetem a página; abre pelo menu), Fala v0, roda/swipe
  abrem e o Voltar do Android fecha sem sair do jogo; a tela com 300 falas (as 16 novas na hora sem
  `content-visibility`, as antigas por cima em 6 fatias ≤ 48, a ordem certa, fechar no meio para as fatias) e o CSS
  (`flex: none`; `content-visibility` só nas antigas).
- `skip` (4): regra pura; ⏩ com 100 falas e 50 lidas para na escolha, no desafio, no campo de texto e na 51ª; Ctrl
  segurado igual — e o aviso do "não lido" sai UMA vez, também com o Ctrl de novo — e "pular tudo" passa da 51ª; não
  liga na escolha e desliga na pausa.
- `auto` (3): espera pura; no jogo (±50 ms, para na escolha); a pausa segura e o 1º toque completa com o Auto ligado.
- `rollback` (7): trilha pura (barreira, capítulo, máximo; passagens: o alvo é a última parada, `markPassing`, só
  passagens = nada a voltar) e `trailKind`; voltar 10 e avançar 10 = o MESMO mundo (`toEqual`) com o histórico
  cortado; não atravessa o desafio; fixture `vn`: de `cena.s5` o Voltar vai a `cena.s3` (por cima do passo
  `cena.s4`), fica lá, e segue até `cena.s1`; capítulo sintético com passo de movimento e fala com tempo: sem gesto =
  passagem, com uma tecla nela = parada.
- `portrait` (4: + entrar de novo no MESMO slide pelo `goto` refaz a folha e esconde as caixas da visão nova, com
  layout e na Fala v0), `zoom` (3), `quickmenu` (6), `offline-f5` (3), `screens` (2: o ponto de entrada não alcança o
  app; as telas e a camada de VN sobre um `Game` com fonte em memória, como a prévia).
- `e2e-vn` (12, Edge, build de produção, fixture `vn` + capítulos SINTÉTICOS `support/vn.ts`): histórico (a fala
  mais nova À VISTA — o último item dentro da área visível da lista e 0 px até o fim — com 10 e 55 falas, logo ao
  abrir e depois das fatias, Android e PC; o histórico CHEIO de 300 com CPU 4×: tempo e tarefas longas), pular, Auto,
  voltar (10 falas; e por cima do passo de movimento da fixture `vn`), 3 tamanhos, retrato (+ re-entrada no mesmo
  slide), lupa (toque longo real), menu rápido, offline (base noutro capítulo; fixture `vn`), com DECISOES #8.
  Limiares de tempo só com `VNBOBO_E2E_PERF=1` (no portão: sanidade — a máquina é disputada).
- `e2e-vn-real` (6, `skipIf` sem `local/`): sempre — histórico do SUB ep3 (com a mais nova à vista), histórico nos 3
  jogos (20 falas seguidas, aberto pelo toque: a mais nova à vista), voltar fala no SUB por cima dos automáticos
  (`ep1.s978` → `ep1.s976`; `ep1.s353` → `ep1.s350`) e a lupa no ep1.s375; com `VNBOBO_E2E_VN_REAL=1` (~5 min) — 3
  tamanhos × 30 falas × 3 jogos (com `VNBOBO_E2E_TEXT_FLOOR=1` EXIGE nenhuma caixa que cabia no Normal menor que
  no Normal: liga quando o Pedido 2 entrar) e menu rápido em 30 slides × 3 jogos × 2 telas.
- `e2e-real`: o roteiro do fim do ep3 (item 11); `afterAll` com 120–180 s nos 5 arquivos do Edge (com a máquina
  carregada o `browser.close()` passou de 60 s e o gancho estourava depois do teste verde).

**Portão da tarefa** (`npm run gate -- player --paths packages/player/src packages/player/test
packages/runtime/src/core/reader.ts`): **VERDE** (17/10, 16h45, carga 34 %) — typecheck, `player` + `player-e2e`: 25
arquivos, 155 testes + 3 pulados (os opt-in), 520 s; Prettier dos caminhos. `npm run gate -- runtime --paths
packages/runtime/src/core/reader.ts`: VERDE (2 configurações de tipos; 14 arquivos / 244 testes + 3 pulados). Opt-in
rodados à mão: `e2e-vn` + `e2e-vn-real` com `VNBOBO_E2E_VN_REAL=1 VNBOBO_E2E_PERF=1` 14/14 (432 s) e `e2e-real` com
`VNBOBO_E2E_REAL=1` 4/4 (330 s). Logs: `local/.cache/w9/P02/gate-*.log`, `optin-*.log`. (Uma rodada do portão às 15h20
teve 1 vermelho — `?still=` do ep3.s2229 em 2,6 s > 2 s — com dois builds do Vite rodando ao lado; sozinho e no portão
final, verde.) **Correção final** (17/10, 18h45 e de novo às 19h, depois do último ajuste): o mesmo portão do player VERDE —
typecheck; 25 arquivos, **167 testes** + 3 pulados (os opt-in), 392–396 s; Prettier dos caminhos — e o do runtime
VERDE (14 arquivos / 244 testes + 3 pulados, 43 s). Logs: `local/.cache/w9/P02fix/gate-{player,player-final,runtime}.log`.

### Números medidos (critérios de pronto)

Edge instalado (`playwright-core`, `channel: 'msedge'`), build de PRODUÇÃO do player, Android emulado 800×360
(`isMobile`, toques reais por CDP; CPU 4× nas medidas de tempo, salvo indicação) e PC 1280×720. Resultados (só IDs e
números) em `local/.cache/w9/P02/e2e-vn.jsonl` e `e2e-vn-real.jsonl`; roteiros privados em `local/.cache/w9/P02/`.

| Critério                                                         | Medido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| histórico de 50 falas ≤ 100 ms p95, nomes e cores                | 55 falas, 15 aberturas por rodada, 4 rodadas (carga 33–44 %): Android 4× p95 **52,8–91,8 ms** (mediana 28,8–31,6), PC p95 **28,6–31,8 ms**; nomes e cores no DOM certos. Correção final (17/10 18h30–18h50, 2 rodadas — a 2ª com `VNBOBO_E2E_PERF=1`): Android 4× p95 **32,0–37,8 ms**, PC **28,8 ms**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| … a fala mais nova À VISTA (correção final)                      | o último item inteiro dentro da área visível da lista e **0 px** até o fim: 10 e 55 falas, Android 4× e PC, logo ao abrir e 600 ms depois (as fatias já entraram); nos **3 jogos** (20 falas seguidas do meio, aberto pelo toque, Android): 0 px nos 3, ao abrir e depois; SUB ep3 (60): 0 px. Antes: 379–607 px (verificador)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| … histórico CHEIO (300 falas, correção final)                    | Android CPU 4×, 8 aberturas, 2 rodadas: p95 **31,1–48,5 ms** (mediana 28,2–29,0), **0 tarefa longa** (> 50 ms) do toque até 800 ms depois, a mais nova à vista (0 px, 300 itens). Antes: p95 108 ms e tarefa longa de até 181 ms (verificador)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| … no SUB ep3 (cópia), nomes das etiquetas                        | 60 slides da Fala v0: 60/60 falas no histórico, **60/60 com nome** (7 falantes, cada um na cor da etiqueta), abre em p95 **38,0–47,9 ms** (CPU 4×, 3 rodadas; correção final: 37,6 ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 100 falas, 50 lidas: para na 51ª, nunca passa por escolha/módulo | ⏩ por toques: parou na escolha (`escolha`), no desafio (`minigame`) e na 51ª (`não lido`); cada um visitado 1×, a 52ª nunca; 52 slides em 12,7 s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Auto ±50 ms                                                      | espera configurada 1.080 ms: desvio máx. **4,0–6,1 ms** (Android 1×), **12,9–29,0 ms** (Android 4×), **3,7–4,1 ms** (PC); 7 avanços cada, 4 rodadas (correção final: 2,5 / 10,4 / 3,9 ms)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| voltar 10 e avançar = mesmo mundo                                | do `c.s23` ao `c.s13` por 10 toques no Voltar do menu (`c.s22`, …, `c.s13` — atravessando a escolha que está no meio); avançando de novo até o `c.s23`: variáveis + mundo `toEqual` (4 rodadas; e na correção final)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| … por cima do que avança sozinho (correção final)                | fixture `vn` por toques no Voltar: `cena.s5` → **`cena.s3`** → `cena.s2` → `cena.s1` (1,2 s parado em cada; antes: preso no `cena.s5`); SUB (cópia): `ep1.s978` → **`ep1.s976`** (o `s977`, `afterMs` 0 sem toque, é passagem) e `ep1.s353` → **`ep1.s350`** (o `s352` e o `s351` — fala com toque e `afterMs` 0, sem animação: fica ~0,1 s e sai sozinho — são passagens), 2,5 s parado no alvo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3 tamanhos sem transbordo — fixture e falas longas               | 120 caixas, pior transbordo **0 pt** (fala longa ADV: 30 px pedidos com 1,25 → 17,8 px; 36 → 18,3 com 1,5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| … 30 falas de cada jogo (cópias)                                 | SUB 61 caixas e Salve 57: **0 pt** em 1 / 1,25 / 1,5; JANTAR 59: com 1,25 ≤ 0,17 pt e 1,5 ≤ 0,03 pt, e **no Normal 30 já transbordam até 7,4 pt** (desvio acima, antes da P02); nenhuma caixa transborda mais que no Normal. **PARCIAL** até o Pedido 2 (piso do reajuste, render): com Grande/Muito grande o Salve fica com 57/57 caixas MENORES que no Normal (0,887–0,99×; o verificador: 24/24) e o JANTAR com 2 das que cabiam — a preferência piora a leitura no Salve; o SUB cresce (1,13–1,5×). Rodada da correção final (opt-in): caixas que CABIAM no Normal e ficaram menores — SUB 3/61, Salve 57/57 (até 0,887×), JANTAR 2/59 (as outras 30 do JANTAR já transbordavam no Normal)                                                                                                                                                                                                       |
| retrato 360×800                                                  | folha com **19 px**, sem o "Gire", jogo não pausado, vagas/caixas do palco com opacidade 0 (sem texto duplicado), palco 360×202,5 em cima; a folha começa com 110 letras ocultas (máquina de escrever seguindo) — 1º toque completa, o 2º avança; escolha em pé pede para girar. O mesmo com a Fala v0 (279 letras). Correção final: entrar de novo no MESMO slide (`goto` para si mesmo) — visão nova, **0 caixa** de fala no palco, 1 folha (fixture com layout e Fala v0; e nos 3 jogos: `ep1.s274`, `salve.s271`, `cap1.s783`)                                                                                                                                                                                                                                                                                                                                                                   |
| lupa numa cópia do ep1.s375                                      | a descrição da carta: **6,3 px CSS na tela → 19,2 px** na lente (foco = o grupo da carta, 3,0×); o toque longo não jogou a carta, o toque curto jogou                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| menu rápido: 0 sobreposição em 30 slides de cada jogo            | 800×360: **0 pt²** nos 90 (na faixa, abaixo do ❚❚); 960×540 sem faixa: **0 pt²** nos 90 (ao lado do ❚❚); fixture `vn`: 0 nos 12 × 2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| offline da fixture `vn`                                          | baixar → rede desligada → 11 slides jogados por toques: **58 imagens, 0 quebrada, 0 pedido falho**; família com a base noutro capítulo: 6 imagens, 0 quebrada                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| DECISOES #8                                                      | 1º toque durante a máquina de escrever completa sem avançar; ❚❚ pausa no slide de fala (no teste do offline e no retrato)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| os 3 jogos nos roteiros da W7, sem regressão                     | os 9 roteiros da correção final da W7 (`local/.cache/w7/games-fix/cmd`: direcional × respostas nas 13 cirurgias em 800×360 e 960×540, dica do cursor e os 4 labirintos de hover jogados, música sem internet, imagens sem internet ×2, pausa sobreposta/slots/Continuar no PC e no Android, textos dos tutoriais, JANTAR 214, chave mestra do ep3) rodados de novo com o player da P02 sobre os sites de `local/dist` (cópia do site com o bundle novo; `local/.cache/w9/P02/w7/`): **todos ok, 0 erro de jogo/página**, os MESMOS resultados dos sites com o player da P01 (0 diferença no dpad, imagens offline e textos; BGM igual; na pausa só datas/minutos de jogo) — a única linha a mais é o 404 do `sw.js`, que a cópia do site não tem. Playthrough longo do ep3 (launcher → fim do ep3 por toques, `VNBOBO_E2E_REAL=1`): **verde** (330 s). `--project player-e2e` inteiro verde (abaixo) |

**Os 3 jogos, player ANTES da P02 (fontes do HEAD, com o runtime/render da árvore — a P01 inclusa) × DEPOIS**
(`local/.cache/w9/P02/ab-heap2.ts`, `ab-heap2.json`: build de produção, Android 800×360, CPU 4×, 3 rodadas alternadas,
mediana; SUB 300 slides do ep1, Salve e JANTAR 150, em sequência pelo `goto` — 300/300 e 150/150 slides ENTRARAM em
todas as rodadas; carga 3–63 %):

|                                             | SUB                                                  | Salve                    | JANTAR                   |
| ------------------------------------------- | ---------------------------------------------------- | ------------------------ | ------------------------ |
| troca total p95 (ms)                        | 2.022,5 → 2.027,1                                    | 825,6 → 825,2            | 1.035,9 → 1.038,3        |
| preparo p95 (busca + montagem + pronto, ms) | 146,4 → 132,2                                        | 89,9 → 95,5              | 69,4 → 60,5              |
| heap depois do GC (MB)                      | 10,56 → 10,91 (+3,3 %)                               | 7,16 → 7,63 (+6,6 %)     | 6,51 → 6,79 (+4,3 %)     |
| ouvintes / nós                              | 74 → 82 / 203 → 205                                  | 68 → 76 / 213 → 215      | 68 → 76 / 107 → 109      |
| o que a camada guarda (`vnMemory`)          | histórico 176 falas (35 KB), trilha 33 (264 KB JSON) | 129 (21 KB), 40 (134 KB) | 110 (18 KB), 40 (125 KB) |
| custo da camada por entrada de slide (ms)   | mediana 1,4, p95 3,7                                 | 1,3 / 2,8                | 1,0 / 2,2                |

Trocas dentro do ruído (as diferenças trocam de sinal entre os jogos); 0 erro. O heap a mais é o código e o DOM da
camada (~0,2–0,3 MB: na rodada com CPU 1× e 5 rodadas — `ab-heap.json`, onde o `goto` logo depois de um quadro perdeu
slides para os auto-avanços: SUB 39 e Salve 51 entraram, JANTAR 150 — deu SUB +1,9 %, Salve +3,6 %, JANTAR +4,5 %)
e os dados que ela guarda POR DESENHO, com teto fixo: a trilha do voltar fala (≤ 40 instantâneos,
`VN_CONFIG.rollbackSlides`) e o histórico (≤ 300 falas, `READER_CONFIG.backlogMax`). Além do teto, só a
lista de slides visitados dentro de cada instantâneo cresce — com o capítulo, nunca com o tempo de jogo (o Salve passa
de 5 % por ser o menor heap e encher a trilha). O custo por entrada de slide era 2,4–3,2
ms de mediana e 6,1–6,2 ms de p95 antes da correção do lugar do menu rápido (Decisões; `work.ts`: 1,1–1,4 / 2,6–5,0 ms
depois).

Peso do bundle (build de produção, sem o service worker): JS 560,3 → 594,7 KB (gzip 168,0 → 178,7 KB, +10,7 KB), CSS
10,2 → 13,0 KB.

### Pendências

- **Aparelho Android de verdade**: MANUAL, com o Erick (PLANO_F5 §1.11) — toque longo, arrasto do histórico, folha em
  retrato.
- **Piso do reajuste** (Pedido 2): até entrar, "Grande"/"Muito grande" deixam parte da fala MENOR que no Normal
  (Salve 57/57 caixas da amostra a 0,89–0,99×; SUB 3/61) — o critério "3 tamanhos nos 3 jogos" fica PARCIAL. Ao
  aplicar: rodar o `e2e-vn-real` com `VNBOBO_E2E_VN_REAL=1 VNBOBO_E2E_TEXT_FLOOR=1` (exige 0 caixa que cabia no
  Normal menor que no Normal) e trocar o `TEXT_FLOOR` para sempre ligado.
- **JANTAR no Normal**: as etiquetas de nome transbordam a linha com a fonte livre (antes da P02; fontes/fidelidade).
- **Prévia do editor com as telas e a camada de VN**: o ponto de entrada existe (marco); usar na prévia é do editor
  (e do `exports`, Pedido 3).

### Pedidos da P02

1. **Arquiteto (barril `runtime/src/core/index.ts`)**: `export * from './reader.ts';` — o leitor puro no
   `@vnbobo/runtime/core` (nomes novos, sem colisão: `Backlog`, `RollbackTrail`, `READER_CONFIG`, `slideLines`,
   `speechBlocks`, `roleBoxes`, `shapeText`, `opaqueColor`, `speakerColor`, `lineEntry`, `readerCanSkip`, `letterCount`,
   `autoWaitMs`, `trailKind` e os tipos). **Contorno**: `player/src/vnreader.ts` importa pelo caminho (o ÚNICO import
   entre pacotes por caminho relativo — o verificador apontou; fica até o barril); quando o barril reexportar, o
   arquivo vira `export … from '@vnbobo/runtime/core'` (a P02 ou o arquiteto troca; nada mais muda).
2. **Arquiteto de plantão (render, `node.ts#fitSpeech`) — o PISO do reajuste com escala > 1** (encaminhado à P02 na
   W9: "a mudança é uma linha do render e o arquiteto aplica com a medida dela"). Proposta (12 linhas; protótipo numa
   CÓPIA do render em `local/.cache/w9/P02/render-floor/src/node.ts`, medido pelo player com alias no build — `floor.ts`,
   `floor.json`): com `target > 1`, medir também na escala 1; se COUBER, o piso da busca é 1 (e 1 já é o "maior que
   coube"); se não couber (já transbordava no Normal), fica o piso de hoje (`SPEECH_FIT_FLOOR × target`, encolhe até
   caber). Medido nos 3 jogos (30 falas cada, 1,25 e 1,5): **hoje** SUB 3/61 e Salve 57/57 caixas abaixo do original
   (até 0,887×), JANTAR 32/59 (2 que cabiam no Normal); **com o piso** SUB 0, Salve 0, JANTAR 30 (só as que já
   transbordavam no Normal, encolhendo para caber); transbordo IGUAL nos dois (SUB/Salve 0 pt, JANTAR ≤ 0,17 pt) e
   nenhuma caixa transbordando mais que no Normal. Custo: uma medida a mais por caixa de fala só com escala > 1.
   Caso sintético: uma caixa justa (fala que cabe no Normal e transborda com 1,25) — com o piso, a fonte final é a do
   Normal. **Contorno**: nenhum no player (o reajuste é do render); o `e2e-vn-real` mede e a pendência fica escrita.
3. **Arquiteto (configs: `packages/player/package.json`)**: `"exports": { ".": "./src/index.ts", "./screens":
"./src/screens.ts" }` — o ponto de entrada das telas sem o boot para a prévia do editor (`@vnbobo/player/screens`).
   **Contorno**: nenhum consumidor ainda (o editor importa quando for usar; até lá o teste do player importa pelo
   caminho).
4. **Arquiteto — registros (`docs/CONTRATO_MUDANCAS.md` e a seção "Contratos externos" deste CONTRACT, que não é
   da P02)**: ganchos aditivos `vn()`/`vnMemory()` (`PlayerTestHooks`; `VnState` com `backTo`/`trailPassing` desde a
   correção final) — a linha proposta para "Contratos externos", depois do `touchCursor()`: "Aditivos (P02, F5):
   `vn()` (estado da camada de visual novel — histórico, pular, auto, voltar fala, menu rápido, lupa, modo leitura,
   tamanho do texto) e `vnMemory()`; ver a seção "P02"." (a P02 tinha escrito essa linha e a de status no topo; a
   correção final TIROU as duas — a matriz dá à P02 só a seção dela); ações novas `quick-menu`, `quick-skip`,
   `quick-auto`, `quick-backlog`, `quick-back`, `backlog-close`, `zoom-close`, `text-size`, `auto-speed`,
   `skip-unread`; `src/screens.ts` (`PlayerScreens`, `ScreensHost`, `SubScreen`); `offline.ts` `slideChunkFiles` e o
   plano sobre a família resolvida; `runtime/src/core/reader.ts` (novo, dono P02; `trailKind`/`TrailKind` e
   `TrailEntry.passing` desde a correção final). Nada no barril do player. Contorno: nenhum (tudo aditivo).
5. **V08 (informativo)**: o roteiro do Android do critério (c) pode usar `window.__vnbobo.vn()` (estado do histórico,
   pular, auto, voltar, retrato, lupa) e os IDs acima; as medidas longas da P02 são opt-in:
   `VNBOBO_E2E_VN_REAL=1 VNBOBO_E2E_PERF=1 npx vitest run --project player-e2e test/e2e-vn.test.ts
test/e2e-vn-real.test.ts` e o playthrough `VNBOBO_E2E_REAL=1 … test/e2e-real.test.ts`.

### Correção final (verificação independente da P02, 17/10/2026, 18h–19h)

O verificador (Edge, build de produção, Android 800×360 com toques e PC; `local/.cache/verify9-P02/`) deu
`needs_fixes` com 3 majors e 5 minors. Cada um conferido no código e medido de novo depois da correção:

| #                   | Achado                                                                                                                                           | O que foi feito                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Medido depois                                                                                                                                                                                                                               |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 (major)           | o histórico abria LONGE da fala mais nova (gap 379–607 px; `scrollTop = scrollHeight` com os itens `content-visibility: auto` ainda sem tamanho) | CONFIRMADO pela causa: na coluna flex o item ainda não desenhado ENCOLHIA até caber (`scrollHeight` = `clientHeight`). `backlog.ts`/`style.css`: `flex: none` em todo item; `content-visibility` só nas antigas (`nvp-backlog-old`, inseridas fora da vista); a lista segue o FIM até o jogador mexer nela (abertura, depois do 1º quadro e a cada fatia)                                                                                                                                                                                                                                                              | 0 px até o fim e o último item inteiro à vista: 10/55 falas (Android 4× e PC, ao abrir e depois das fatias), 300 falas, os 3 jogos (20 falas, toque) e o SUB ep3 (60) — asserções novas no `e2e-vn`/`e2e-vn-real`                           |
| 2 (major)           | "Voltar fala" TRAVA depois de slide que avança sozinho (alvo = o automático, que avança de novo)                                                 | CONFIRMADO. `reader.ts`: `trailKind` (`stop`/`pass`/`timed`), `TrailEntry.passing`, `markPassing`; o alvo é a última PARADA e o `takeBack` tira tudo depois dela (barreira de minigame e capítulo iguais). `vn.ts`: `pass` na entrada; `timed` vira passagem se saiu sem gesto (toque/clique/tecla na página; o Auto conta). Desvio do texto do achado: o alvo do SUB `ep1.s353` é o `ep1.s350`, não o `ep1.s351` — o `s351` é fala com toque e `afterMs` 0 SEM animação (fica ~0,1 s e sai sozinho): pela regra do próprio achado ("saiu sozinho antes de qualquer gesto") é passagem; com um toque nele, vira parada | fixture `vn`: `cena.s5` → `cena.s3` → `s2` → `s1`, parado no alvo; SUB: `ep1.s978` → `ep1.s976`, `ep1.s353` → `ep1.s350` (Edge, toque no Voltar); happy-dom: passo de movimento e fala com tempo (sem gesto = passagem, com tecla = parada) |
| 3 (major)           | Grande/Muito grande deixam a fala do Salve MENOR que no Normal                                                                                   | CONFIRMADO; a correção é do render (`fitSpeech`, Pedido 2 — o player não tem medida por caixa nem escala por objeto para um contorno honesto). Critério marcado PARCIAL (Estado, Números, Pendências). `e2e-vn-real` mede `shrankBelowOriginalThatFit` e, com `VNBOBO_E2E_TEXT_FLOOR=1`, EXIGE 0                                                                                                                                                                                                                                                                                                                       | sem mudança no player (o mesmo do verificador: Salve 24/24 menores no Grande)                                                                                                                                                               |
| 4 (minor)           | retrato: entrar de novo no MESMO slide deixava a caixa no palco (texto duas vezes)                                                               | CONFIRMADO. `reading.ts`: a folha é refeita pela ENTRADA (`update(seq)` do evento `slide`), não pelo ID; o giro/redimensionar continua só reencaixando                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 0 caixa no palco depois do `goto` para si mesmo (fixture layout e v0 no Edge e no happy-dom; nos 3 jogos: `ep1.s274`, `salve.s271`, `cap1.s783`); o teste do happy-dom falha com a regra antiga                                             |
| 5 (minor)           | histórico cheio: p95 108 ms e tarefa longa de 181 ms depois de abrir                                                                             | CONFIRMADO (a mesma causa do 1: os 300 itens encolhidos ficavam "à vista" e eram todos desenhados). Fatias de 48 por quadro (`BACKLOG_CHUNK_ITEMS`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 300 falas, Android 4×: p95 31,1–48,5 ms, 0 tarefa longa (> 50 ms)                                                                                                                                                                           |
| 6 (minor)           | Ctrl recusado por "não lido" sem aviso                                                                                                           | CONFIRMADO. `canSkip`: o mesmo aviso do ⏩ (`SKIP_UNREAD_HINT`), uma vez por sessão da página                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `skip.test.ts`: 1 aviso, também com o Ctrl de novo                                                                                                                                                                                          |
| 7 (minor)           | edição fora da seção da P02 no CONTRACT (linha de status no topo; ganchos em "Contratos externos") e import entre pacotes por caminho            | CONFIRMADO. As duas edições fora da seção foram TIRADAS (o diff do CONTRACT contra o HEAD agora é só a seção P02); o texto da linha dos ganchos foi para o Pedido 4 (o arquiteto registra). O import por caminho é o contorno documentado do Pedido 1 (fica até o barril)                                                                                                                                                                                                                                                                                                                                              | `git diff HEAD -- packages/player/CONTRACT.md`: só inserções depois da seção W7                                                                                                                                                             |
| 8 (minor, opcional) | no PC o ≡ fica sobre o palco ao lado do ❚❚ e cobre cenário                                                                                       | ACEITO em parte: com mouse (`hover: hover`, `pointer: fine`) o alvo sobre o palco fica com opacidade 0,25 até o mouse passar/o foco chegar (o lugar e os obstáculos não mudam: ele nunca cobre vagas, `ui`, caixas nem alvos — o critério; recolher para fora do palco não existe no 16:9 sem faixa)                                                                                                                                                                                                                                                                                                                   | CSS; lugar/obstáculos iguais (o `quickSpot` não mudou)                                                                                                                                                                                      |

Arquivos: `runtime/src/core/reader.ts`, `player/src/{backlog,vn,reading,vnreader}.ts`, `player/src/style.css`;
testes `player/test/{backlog,skip,rollback,portrait,e2e-vn,e2e-vn-real}.test.ts`, `test/support/vn.ts`
(`stepAfter`, `timedAfter`), `test/support/backlog-view.ts` (novo). Logs: `local/.cache/w9/P02fix/`.
Opt-in rodados (`VNBOBO_E2E_VN_REAL=1 VNBOBO_E2E_PERF=1`, `e2e-vn` + `e2e-vn-real`): **19/19** em 461 s — histórico 55
falas p95 32 ms (Android 4×), 300 falas p95 48,5 ms e 0 tarefa longa, Auto desvio máx. 3,4 / 7,1 / 3,9 ms (Android 1× /
4× / PC), menu rápido 0 pt² nos 90 + 90 slides dos 3 jogos (800×360 na faixa; 960×540 ao lado do ❚❚), tamanhos como
acima (PARCIAL). Portão da tarefa (player e runtime) verde — ver "Portão da tarefa" acima.

### Respostas do arquiteto (W9, fim da onda 2 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 2")

1. **ACEITO**: `runtime/src/core/index.ts` reexporta o `reader.ts`; o `src/vnreader.ts` importa de `@vnbobo/runtime/core`
   (o import por caminho entre pacotes saiu; o arquivo continua como o ponto único do player para esses nomes).
2. **ACEITO** (render `fitSpeech`, o protótipo da P02 com teste próprio). Medido no Edge com
   `VNBOBO_E2E_VN_REAL=1 VNBOBO_E2E_TEXT_FLOOR=1` (`e2e-vn-real` 7/7, 313 s; `local/.cache/w9/ONCALL2/e2e-vn-real-floor.log`):
   caixas que cabiam no Normal e ficavam menores com 1,25/1,5 — SUB 3/61 → **0**, Salve 57/57 → **0**, JANTAR 2/59 →
   **0** (as 30 do JANTAR abaixo do original são as que já transbordavam no Normal); transbordo SUB/Salve 0 pt, JANTAR ≤
   0,17 pt; nenhuma caixa transborda mais que no Normal. A asserção do piso no `e2e-vn-real` ficou SEMPRE ligada (sem a
   variável). **O critério "3 tamanhos sem transbordo … sem a fala ficar menor que no Normal" FECHOU.**
3. **ACEITO**: `exports["./screens"]` (`@vnbobo/player/screens` resolve). Usar as telas na prévia F5 do editor: ADIADO
   (pós-F5, arquiteto do editor — a prévia já toca o resolvido; o "Jogar no Celular" e o site têm a camada inteira).
4. **ACEITO**: registrado no `docs/CONTRATO_MUDANCAS.md` (W9 onda 2) e em "Contratos externos" (acima).
5. **ENCAMINHADO à V08** (PLANO_F5 V08, "Entrada da V08", itens A.2 e B.9).

## R1 — republicar sem misturar versões, o lado do player (F7, W12, 18/10/2026)

Dono (PLANO_F7 §3): `src/version/**` (novo), `test/version*.test.ts`, `test/e2e-f7-*.ts`. Os ganchos no `src/app.ts`,
no `src/main.ts` e no `index.html` (L04 da F6, hoje a F5) são **PEDIDOS** (abaixo, com o trecho exato): o código está
pronto atrás deles e o e2e aplica os mesmos ganchos no `vite build` dos testes (pasta temporária; `dist/` intocado). A
fonte de slides que relê a versão publicada é do runtime (`runtime/CONTRACT.md`, seção "R1").

### Feito (item a item do PLANO_F7 R1)

- **Resolvedor que troca de versão** (`version/assets.ts`): `versionedAssetResolver(manifest, gameBase)` — o MESMO
  `createBuildAssetResolver` por dentro; `swap(manifest)` antes de o slide da versão nova montar (o jogo recebe o objeto
  uma vez); `onUnknown` avisa do asset que o manifesto atual não conhece (com os nomes FIXOS de hoje, é o sintoma de um
  pedaço da versão nova lido com o manifesto velho).
- **Ligação com o app** (`version/recovery.ts`): `attachVersionRecovery({ source, game, resolver, ui, gameBase, adopt?,
log?, win?, caches?, fetch? })` → `VersionRecovery` (`offerUpdate`, `prune`, `lastPrune`, `stats`, `dispose`). O
  gancho do `app.ts` usa `attachVersionToApp(source, game, resolver, ui, gameBase, cleanups)` (`version/app-hook.ts`: o
  mesmo, com o `dispose` na lista de limpeza do app e `listen(log, adopt)` para o log e o "guardar" do app) — 3 linhas.
  - **Troca** (`version`, síncrono): `resolver.swap`, `adopt(project, manifest)` (o app guarda os novos: "Baixar
    capítulo", rótulos dos saves, pré-carga de imagens), `game.adoptProject(source.navigationProject(slide da tela))`
    agora E de novo a cada slide que entra, até ser a versão nova "pura" (o estado que a navegação em curso montou também
    passa para a versão nova), toast **"Jogo atualizado"**, limpeza dos caches; motor novo (`engineVersion` diferente) →
    `registration.update()` (o service worker confere a versão nova do app).
  - **Slide da TELA de uma versão anterior** (troca pela pré-carga ou por `check()`): o jogo recebe a PONTE do runtime
    (a versão nova com os slides apagados de volta, ocultos) até um slide da versão nova entrar (ou o título); o toque,
    o avanço automático e os botões do slide da tela continuam saindo dele — nunca "preso no slide".
  - **Slide apagado** (`removed`): o jogo continua no slide de antes (sem o toast de falha — gancho no runtime); com
    `redirects`, `goto(destino)` depois da navegação que falhou; sem destino, a tela **"Este jogo foi atualizado"** com
    **"Voltar ao título"** (`version-title`) — nunca tela preta.
  - **Asset desconhecido**: `source.check()` no máximo 1× por versão.
  - **"Atualizar" no jogo** (service worker novo esperando — `app.offerUpdate`): botão "Versão nova do jogo —
    Atualizar" (`version-update`, classe `nvp-version-pill`, alvo de 44 px) SÓ em slide onde o jogador escolhe
    (`offersUpdateOn`: menu/botões; nunca em fala, minigame/módulo, desafio, exploração, cena nem slide que passa
    sozinho) e sem pausa aberta; o toque grava no slot do autosave do capítulo (o "Continuar" volta a este slide) e só
    então recarrega. No título continua o "Atualizar" de sempre (G7).
- **Caches** (`version/caches.ts`): `pruneGameCaches({ caches, gameBase, projectId, manifest, retained })` tira do
  `novelo-game-data` os pedaços (`game/chapters/**.json`) DESTE jogo que nem o `build.json` novo, nem o
  `game/retained.json` (`readRetained`/`parseRetained`, tolerante), nem um capítulo baixado (registros
  `novelo-offline`) citam; mídia e JSON de nome fixo ficam; outro jogo na mesma origem nunca é tocado. Roda na troca
  de versão e depois de "Baixar capítulo" (gancho).
- **`index.html` por `file://`** (`version/file-notice.ts`): bloco HTML ESTÁTICO (`FILE_NOTICE_BODY`) + `<style>`
  embutido (`FILE_NOTICE_HEAD`), sem script embutido (CSP `script-src 'self'` da L04): invisível no começo e revelado
  por animação CSS com atraso de 1,5 s; o CSS do bundle (`file-notice.css`) o esconde de vez (por `http(s)://` ele
  carrega antes da 1ª pintura — o aviso nunca pisca, nem com o JS atrasado) e o módulo o REMOVE ao iniciar
  (`removeFileNotice`, no `main.ts`). Por `file://` o módulo e o CSS do bundle são bloqueados (origem `null`) e a
  mensagem aparece.

### Decisões e desvios (com motivo)

- **Sem gancho no `offline.ts`** (o PLANO listava): a limpeza lê os registros pelos nomes que o `offline.ts` já exporta
  (`DATA_CACHE`, `OFFLINE_CACHE`, `OfflineRecord`) e é chamada no `app.ts` depois do "Capítulo baixado" (1 linha).
- **`<style>` embutido** no lugar do script clássico `./assets/file-check.js` (alternativa do F7_DESENHO §10): a CSP
  da L04 não tem `style-src`; sem script, nada a empacotar. Se um dia a CSP ganhar `style-src 'self'`, o aviso perde o
  atraso mas continua escondido por `http(s)://` (CSS do bundle) — conferir junto.
- "Atualizar" no jogo grava ANTES de recarregar (falhou a gravação = toast "Não deu para guardar o jogo antes de
  atualizar. Tente de novo." e não recarrega). Só em slide de escolha (menu/botões): num minigame o dedo controla o
  jogo (no Bird, a altura — tocar no alto e no centro é natural) e um toque acidental gravaria e recarregaria no meio.
- **Ganchos do `app.ts` ≤ 5 linhas cada** (PLANO_F7 §2.1): o maior é o `app-attach`, 3 linhas (comentário + a chamada
  - o `listen`); antes da correção final eram 14 — o objeto de opções mudou para `version/app-hook.ts`.
- Sem retenção (antes do B1), a limpeza pede o `retained.json` e o navegador registra um 404 no console (esperado).

### Testes

- `test/version.test.ts` (happy-dom, 15): resolvedor (`swap`, `onUnknown`); `parseRetained`; **(d)** duas versões +
  "Baixar capítulo" de novo → o cache só com os pedaços citados (contados); `attachVersionRecovery` com fonte, jogo e
  interface falsos (troca, motor novo, slide apagado com e sem destino, asset desconhecido, sem `adoptProject`,
  "Atualizar" só fora de fala/pausa e gravando antes; **`offersUpdateOn` — nunca em módulo, desafio, minigame,
  exploração, cena ou `afterMs`; nenhum botão num slide de módulo**); **slide da TELA apagado com a fonte VERSIONADA DE
  VERDADE (runtime) + troca pela pré-carga: o jogo recebe a ponte (o s4 nela, "próximo" = s5) e a versão pura quando o
  s5 entra**; **`attachVersionToApp`** (`listen`, limpeza); `removeFileNotice`; o `index.html` com o gancho sem script
  embutido.
- `test/version-real.test.ts` (happy-dom, skipIf sem `local/dist`): fonte e resolvedor versionados × os de hoje em
  TODOS os slides e imagens dos 3 jogos.
- `test/e2e-f7-version.test.ts` (Edge, Android 800×360 com toques reais; player construído COM os ganchos e a CSP da
  L04 simulada; servidor estático de teste que troca o `game/` no meio — `e2e-f7-site.ts`), 13 casos (+3 na correção
  final: slide apagado COM destino na navegação sem o toast de falha; slide da TELA apagado com a troca pela pré-carga,
  sem e com `redirects`).
- `test/e2e-f7-games.test.ts` (Edge, opt-in `VNBOBO_E2E_REAL=1`): os 3 sites de `local/dist` com o player de hoje × o
  com os ganchos — passeio por toques (as 30 primeiras ENTRADAS de slide, com o estado em cada uma; o alvo do toque
  vem da definição do slide; para depois de 8 toques seguidos sem slide novo), 118/141/362 slides PARADOS
  (`Game.still`) com as imagens.
- Apoio: `e2e-f7-hooks.ts` (`R1_PLAYER_HOOKS` + `R1_RUNTIME_HOOKS` como dados, `r1HooksPlugin`, `buildHookedPlayer`),
  `e2e-f7-site.ts` (`writeGame`, `serveVersions` com contagem, atraso e troca), o jogo sintético do runtime
  (`runtime/test/dom-f7-version-support.ts`).

### Critérios de pronto — medidos (18/10/2026; máquina compartilhada com a F5 e outras tarefas da F7)

- **(a)** Edge, Android emulado, player com os ganchos (13/13 às 17h25 de 18/10): sessão em A, o site troca para B no
  s3, toques até o s5 → **o texto e a imagem do s5 de B**, 0 erro de jogo/página/CSP, **estado `toEqual` ao da partida
  de controle só em A**, **1 releitura** (`build.json` + `project.json`), toast "Jogo atualizado"; os 404 vistos = o
  pedaço de A e o `retained.json`. Com a **retenção** do B1: o s5 de A, **0 releitura, 0 404**. Sem pré-carga (troca no
  toque): s5 de B em 61–78 ms do toque, 1 releitura. Estrutura mudada (s4b novo, s6 apagado → s7, variável nova):
  segue a ordem de B, `vars` `{ pontos: 7, extra: 7 }`, histórico `… s4, s401, s5, s7`. Slide apagado sem destino: o
  s4 continua, tela "Este jogo foi atualizado" → título. **Slide apagado COM destino na navegação: chega ao s6, toasts
  = `["Jogo atualizado"]`, 0 erro.** **Slide da TELA apagado + troca pela pré-carga (sem e com `redirects`): o toque
  leva ao s5 de B em 61–75 ms, s6 com `pontos` 6, 0 erro, 0 toast de falha, o s4 fora do histórico, 1 releitura.** Com
  o **service worker** (`?sw=1`, NetworkFirst): 1 releitura e o `novelo-game-data` passa de 2 pedaços (os 2 de A) a 2
  (o de A que B não cita saiu; 0 fora de B). "Atualizar" no jogo: 0 botão no slide de fala, botão 251×44 px no slide de
  botão; o toque grava, recarrega com o service worker novo ativo (0 oferta depois) e o "Continuar" volta ao s3 com as
  mesmas `vars`.
- **(b)** Sem regressão nos 3 jogos: dados — fonte e resolvedor versionados × os de hoje em **4.335/4.335 slides**
  (Salve 820, JANTAR 1.042, SUB 2.473) e **25.378 referências de imagem × 3 tamanhos** + 69 mídias: 0 diferença, 0
  releitura, 0 404, os mesmos pedidos de pedaço (24/21/58), 0 asset desconhecido (17h30 de novo). Edge
  (`VNBOBO_E2E_REAL=1`, 18h25–18h34 e 18h35–18h47): Salve, JANTAR e SUB com o player de hoje × com os ganchos —
  **passeio por toques de 30 ENTRADAS de slide igual nos 3, com o mesmo estado (`vars` + histórico) em cada entrada**
  (a 1ª versão anotava o slide antes de cada um de 30 toques e parava cedo: 6/2/3 slides distintos; agora o alvo vem da
  definição do slide — lugar livre em fala/clique, os objetos com clique em menu), 118/141/362 slides parados todos
  montados com as MESMAS imagens (431/854/2.239), 0 erro de jogo e de console nos dois, `build.json` lido 1× nos dois;
  ~8,5 min os 3 jogos. Os roteiros privados da W7 (`local/.cache/w7/games-fix/`) não foram refeitos
  com o player com os ganchos (eles servem o `local/dist` com o player de hoje): este teste é o substituto até o dono
  aplicar os ganchos — depois, os roteiros rodam como sempre.
- **(c)** `file://` (Edge, CSP da L04 ligada): oculto aos 0 e 500 ms, visível aos 2.000 ms (1º quadro visível
  1.527–1.632 ms); console = só o bundle bloqueado (módulo e CSS por CORS + os 2 `net::ERR_FAILED` deles); 0 violação
  de CSP; 0 erro de página. `http://`: **0 de 50–67 amostras** visíveis (de 0 até 2,8–3,9 s), também com o JS do
  player atrasado 3 s (até 3,9–4,1 s); o bloco é removido; 0 erro de console.
- **(d)** happy-dom, duas versões: "Baixar capítulo" de novo na B → o cache passa de **7 pedaços a 5** (os 4 de B + 1
  de outro capítulo baixado); com a retenção, os 2 retidos ficam; o pedaço de outro jogo na mesma origem fica.
- Tudo o que depende dos ganchos (o player de verdade usar a fonte nova) está provado ATRÁS deles: **(a)–(c) PARCIAIS
  até os pedidos abaixo entrarem** — os mesmos testes passam a valer sobre o código de verdade (ganchos já aplicados
  são pulados pelo `r1HooksPlugin`). A **(d)** está medida no módulo; no player de verdade a limpeza depois de "Baixar
  capítulo" é o gancho `app-prune-after-download` (Pedido 1) — parcial até ele.

### Correção final (verificação independente da R1, 18/10/2026 13h25–14h05)

| Achado                                                                                                                  | O que mudou                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **major** — slide da TELA ausente na versão nova + troca pela pré-carga: jogador preso no s4 (Edge: 8 toques, 8 avisos) | o jogo recebe a PONTE (`source.navigationProject`, runtime) até um slide da versão nova entrar; e2e: 2 casos novos (sem e com `redirects`), happy-dom: 1 com a fonte de verdade (+6 no runtime)                                                                                                                 |
| minor — apagado com destino na navegação: toast "Não foi possível carregar o próximo slide." + 2 `error`                | ganchos no `game-runtime.ts` (runtime, Pedido 3); e2e novo exige toasts = `["Jogo atualizado"]` e 0 erro                                                                                                                                                                                                        |
| minor — "Atualizar" aparecia em slide de minigame                                                                       | `offersUpdateOn` (só slide de escolha); teste com slide de módulo, desafio, minigame, exploração, cena e `afterMs`                                                                                                                                                                                              |
| minor — passeio do `e2e-f7-games` dependia do tempo (Salve deslocado em 1 toque)                                        | compara as ENTRADAS de slide (eventos `slide`, com o estado), não o slide antes de cada toque; o alvo do toque vem da definição do slide (menu = os objetos com clique, em ordem); para depois de 8 toques sem slide novo. Antes: 6/2/3 slides distintos; agora 30 entradas iguais nos 3 jogos, em duas rodadas |
| minor — gancho `app-attach` com 14 linhas (§2.1 pede ≤ 5)                                                               | `attachVersionToApp` (`version/app-hook.ts`): 3 linhas no `app.ts`                                                                                                                                                                                                                                              |
| minor — coerência do par relido só estrutural                                                                           | runtime: `versionMismatch` confere imagens e mídias; o resto é o Pedido 4 do `runtime/CONTRACT.md`                                                                                                                                                                                                              |

### Portão da tarefa (correção final, 18/10 18h04–18h25; máquina com outras tarefas da F7 rodando Edge e portões)

`npm run gate -- player --paths <os 14 arquivos da R1: src/version/** e test/{version,version-real,e2e-f7-*}>`:
**VERDE** — typecheck OK, **198/204 testes** (6 pulados; `player` + `player-e2e`, 28/29 arquivos — o
`e2e-f7-games` é opt-in), prettier OK, 1.220 s. Rodadas à parte nesta correção: `version.test.ts` 15/15,
`version-real.test.ts` 3/3 (4.335 slides), `e2e-f7-version.test.ts` 13/13 três vezes (17h22, 17h25 e no portão),
`e2e-f7-games.test.ts` (opt-in) 3/3 em duas rodadas; ganchos: 22
aplicados, 0 já no código; `src/` do runtime + do player com os ganchos: `tsc` exit 0; os 6 arquivos com ganchos
passam no prettier.

### Pendências

- B1 marco 1 (nomes por hash, `retained.json`) ainda não entrou nos sites de `local/dist`: os casos "pedaço com hash"
  e "retenção" rodam com o site SINTÉTICO publicado no formato do F7_DESENHO §10 (`<seção>.<n>.<hash8>.json`).
- `fonts.css` novo não é reinstalado numa troca (só ao recarregar); Android de verdade (o toast, a tela e o botão
  "Atualizar" no jogo) fica para o Erick.
- `docs/COMO_USAR.md` §3.5 ("avise todos e espere 10 min") e o `PUBLICAR.md` gerado podem perder o aviso quando os
  ganchos entrarem (proposta do PLANO_F7 §7 — arquiteto/guia; o texto do `PUBLICAR.md` é do B1).

### Pedidos da R1

1. **L04 da F6 / F5 — `src/app.ts`** (o diff exato; teste: `test/e2e-f7-version.test.ts` e `test/version.test.ts`;
   a lista como dados é `R1_PLAYER_HOOKS` em `test/e2e-f7-hooks.ts`; todo trecho ≤ 3 linhas):

   ```diff
   @@ import {
      createAudioEngine,
   -  createFetchSlideSource,
      createGame,
   @@ import {
      createSaveStore,
   +  createVersionedSlideSource,
      GameStartError,
   @@
    import { UiLayer, actOnSecondaryPointers, button, h, saveLabel } from './ui.ts';
   -import { createBuildAssetResolver } from './assets.ts';
   +import { attachVersionToApp, versionedAssetResolver, type AppVersionRecovery } from './version/index.ts';
   @@ export class PlayerApp {
      private vn: VnLayer | null = null;
   +  /** R1 (F7): versão nova publicada no meio do jogo (`version/`). */
   +  private version: AppVersionRecovery | null = null;
   @@ (load)
        this.manifest = mv.value;
   -    this.resolver = createBuildAssetResolver(this.manifest, this.gameBase);
   +    // R1 (F7): o resolvedor troca de versão por dentro (o jogo recebe este objeto uma vez)
   +    this.resolver = versionedAssetResolver(this.manifest, this.gameBase);
   @@
        this.applyVolumes();
   -    const source = createFetchSlideSource(this.gameBase, this.project, {
   +    const source = createVersionedSlideSource(this.gameBase, this.project, {
   @@
        this.game.on((e) => this.onGameEvent(e));
   +    // R1 (F7): versão nova publicada no meio do jogo — relê e continua (`version/`)
   +    this.version = attachVersionToApp(source, this.game, this.resolver, this.ui, this.gameBase, this.cleanups);
   +    this.version.listen((l, m) => this.note(l, m), (p, m) => void ((this.project = p), (this.manifest = m)));
   @@ offerUpdate(apply: () => void): void {
        this.updateOffer = apply;
   +    this.version?.offerUpdate(apply); // R1 (F7): também no jogo, fora de slide de fala
   @@ (download do capítulo)
            this.ui.toast('Capítulo baixado: dá para jogar sem internet');
   +        void this.version?.prune(); // R1 (F7): os pedaços que ninguém cita mais saem do cache
   ```

   Depende do Pedido 1 do `runtime/CONTRACT.md` "R1" (barril) para `createVersionedSlideSource` e dos Pedidos 2/3 de
   lá para o `adoptProject` e o slide apagado sem o toast de falha (sem eles o jogo continua jogável: avisa 1× no log e
   navega pela ordem da versão aberta).

2. **L04 / F5 — `src/main.ts`**:

   ```diff
    import { bootPlayer, parsePlayerUrl } from './index.ts';
   +import { removeFileNotice } from './version/file-notice.ts';
    import './style.css';

   +// R1 (F7): o módulo carregou (endereço de verdade): o aviso do `file://` sai
   +removeFileNotice(document);
    const root = document.getElementById('app') ?? document.body;
   ```

3. **L04 / F5 — `index.html`** (bloco estático do `file://`, sem script): no `<head>`, antes do `<!--vnbobo:head …-->`,
   o texto EXATO de `FILE_NOTICE_HEAD`; no `<body>`, antes do `<div id="app"></div>`, o de `FILE_NOTICE_BODY` (ambos em
   `src/version/file-notice.ts`; o teste `version.test.ts` confere o `index.html` com eles). O resultado passa no
   prettier e na CSP `script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'` (0 violação no Edge):

   ```html
   <style>
     /* aberto direto do arquivo (file://): o player não carrega; este aviso aparece depois de 1.5 s (R1, F7) */
     .nvp-file-notice {
       position: fixed;
       inset: 0;
       display: flex;
       flex-direction: column;
       align-items: center;
       justify-content: center;
       gap: 12px;
       padding: 24px;
       background: #000;
       color: #fff;
       font-family: system-ui, sans-serif;
       font-size: 18px;
       line-height: 1.4;
       text-align: center;
       visibility: hidden;
       animation: nvp-file-notice 0s linear 1.5s forwards;
     }
     .nvp-file-notice h1 {
       margin: 0;
       font-size: 22px;
     }
     .nvp-file-notice p {
       margin: 0;
       max-width: 36em;
     }
     @keyframes nvp-file-notice {
       to {
         visibility: visible;
       }
     }
   </style>
   <!-- … e no <body>: -->
   <div id="nvp-file-notice" class="nvp-file-notice" role="alert">
     <h1>Este jogo não abre direto do arquivo</h1>
     <p>Ele precisa de um endereço da internet (http:// ou https://).</p>
     <p>No computador, use o “Testar no navegador” do VNbobo.</p>
     <p>Para jogar no celular ou mandar para alguém, publique o jogo.</p>
   </div>
   ```

4. **Arquiteto — registro** (`docs/CONTRATO_MUDANCAS.md`): ações novas `version-update` e `version-title`, classes
   `nvp-version-pill`/`nvp-version-removed-screen`/`nvp-file-notice`, o toast "Jogo atualizado"; nenhum parâmetro de
   URL novo. Informativo: depois dos ganchos, `src/assets.ts#createBuildAssetResolver` continua (o `version/assets.ts`
   o usa por dentro) e o `createFetchSlideSource` sai do `app.ts` (continua no runtime para a prévia e a fidelidade).

#### Respostas do arquiteto da F7 (W14, 19/10/2026)

1. **ADIADO para a L04-B** (dona do `src/app.ts`): o trecho exato é o trecho C do `docs/PLANO_F7.md` §2.2 (G3). O que
   travava (o `createVersionedSlideSource` fora do barril do runtime) foi resolvido na W14 (pedido 1 do runtime).
2. e 3. Aplicados pela L04-A (W13).
3. **REGISTRADO** no `docs/CONTRATO_MUDANCAS.md` ("W14 — ganchos da F7"): ações `version-update`/`version-title`, classes
   `nvp-version-pill`/`nvp-version-removed-screen`/`nvp-file-notice`, o toast "Jogo atualizado"; nenhum parâmetro de URL.

#### Resposta da L04-B (F6, dona do `src/app.ts` — 21/10/2026)

1. **APLICADO** (G3 do `docs/PLANO_F7.md` §2.2, marcado FEITO lá): o trecho C inteiro, igual ao pedido — sem
   `createFetchSlideSource`/`createBuildAssetResolver` no `app.ts`; `createVersionedSlideSource` +
   `versionedAssetResolver` + `attachVersionToApp(…)` e o `listen` logo depois de `this.game.on(…)`; `offerUpdate` e o
   `prune()` depois do "Capítulo baixado". Conferido: `test/version.test.ts` (o `R1_PLAYER_HOOKS` acha os 4 ganchos
   "já no código") e `test/e2e-f7-version.test.ts` no Edge, verdes no `player-e2e` (seção L04-B, "Portão"). Os
   scripts do projeto seguem o manifesto EM USO (o `adopt` troca `this.manifest`; o carregador lê por função) — ver a
   Decisão 8 da L04-B.

## L04-A (F6) — o player sob a CSP do site + ganchos 2 e 3 da R1 (W13, 19/10/2026) — FEITA

Dono (PLANO_F6 §3, linha L04): `src/**`, `index.html`, `test/**` do player (a L04-A só tocou o que segue). O resto da
L04-A (empacotador seguro, CSP posta pelo build, guarda da CLI, contagens do `report`) está no `cli/CONTRACT.md`, seção
"L04-A (F6)".

### Feito

- **CSP do site** (`script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'` — `cli/src/csp.ts`): o
  `vnbobo build` põe a meta no `index.html` PUBLICADO, logo depois do `<meta charset>`, e recusa publicar um
  `index.html` com script embutido. **Não** mora no fonte `index.html` (desvio, Decisão 1 do `cli/CONTRACT.md`): o
  "Jogar no Celular" do editor injeta um script de recarga EMBUTIDO no `index.html` do player (pedido 3 da CLI ao
  arquiteto do editor); quando ele virar arquivo, a meta pode entrar aqui (1 linha, L04-B).
- `test/csp.test.ts` (happy-dom, 2): o `index.html` do player não tem script embutido, `on…=` nem `javascript:` (o
  único `<script>` é o módulo por `src`) e a meta entra ANTES dele; `src/**` não monta código em texto (`eval`,
  `new Function`, `setTimeout("…")`), não cria worker nem usa WebAssembly.
- **Pedidos 2 e 3 da R1 APLICADOS** (o texto EXATO de `R1_PLAYER_HOOKS` — `main-import`, `main-remove-notice`,
  `html-head`, `html-body` — aplicado pelo mesmo `applyHooks` dela): `src/main.ts` chama `removeFileNotice(document)`
  antes de montar; `index.html` com o `<style>` (`FILE_NOTICE_HEAD`) e o bloco estático (`FILE_NOTICE_BODY`) do aviso
  do `file://`. O `r1HooksPlugin` dos testes da R1 passa a contá-los como "já no código".
- **Pedido 1 da R1 (`src/app.ts`) NÃO aplicado**: o `createVersionedSlideSource` ainda não sai do barril do runtime
  (Pedido 1 do `runtime/CONTRACT.md`, seção R1) — o `app.ts` não compilaria. Fica para a L04-B (que mexe no `app.ts`
  pela guarda) quando o runtime exportar.

### Medido (19/10/2026)

- Os 3 sites reconstruídos com o player novo (`cli/CONTRACT.md`, L04-A (b)): `game/**` byte a byte igual à linha de
  base; mudaram só `index.html`, `sw.js` e `assets/*`; Edge com a CSP, Android 800×360, toques: passeio de 60
  entradas de slide, 118/141/362 slides parados com 431/854/2.239 imagens e o service worker de verdade (`?sw=1`)
  controlando a página — **0 violação de CSP, 0 erro de página/console, 0 resposta ≥ 400** (Salve, JANTAR, SUB).
- O aviso do `file://` está nos 3 `index.html` publicados (0 script embutido).

### Pendências

- L04-B: carregar `game/scripts/<id>.js` (`BuildManifest.scripts`), `ENGINE_ACCEPT` no `app.ts` (marco da L02 m1b),
  "Baixar capítulo" com os scripts e `collectDynamicAssetIds`, o gancho 1 da R1, a meta da CSP no fonte (depois do
  pedido 3 da CLI).
- `packages/player/dist` não foi regerado pela L04-A (o `vnbobo build` usa o bundle em dia de `local/.cache/player`).

### Pedidos

- Os da L04-A estão no `cli/CONTRACT.md` (1: `@vnbobo/cli/site`; 3: o script de recarga do celular como arquivo; 4:
  registro no `CONTRATO_MUDANCAS`, inclusive os ganchos 2 e 3 da R1 aplicados aqui).

### Portão

`npm run gate -- player --paths packages/player/index.html packages/player/src/main.ts packages/player/test/csp.test.ts`:
**19/10, 03h52–04h00: VERDE** — typecheck ok, `player` + `player-e2e`: 29 arquivos / 200 testes verdes (1 arquivo e 6 testes
pulados — o `e2e-f7-games` é opt-in), 471 s; Prettier dos caminhos ok (log em `local/.cache/w13/L04-A/gate-player.log`).

## W13 onda 1 (F6) — a guarda do player e o e2e com a fixture `logic` (arquiteto da F6 de plantão, 19/10/2026)

O dono do `player/src/**` na F6 é a L04 (L04-A fechada; a L04-B é da onda 2): o plantão fez o que o marco m1b da L02
pedia para o player (PLANO_F6 §1.1) — `docs/CONTRATO_MUDANCAS.md`, "W13 onda 1".

- `src/app.ts`: `assertValidProject(pj, ENGINE_ACCEPT)` — o player joga a lógica da F6 (antes recusava a fixture `logic`
  na tela de erro com a mensagem da guarda). Projeto sem F6: igual.
- `test/e2e-logic.test.ts` (NOVO, projeto `player-e2e`): a fixture `logic` servida pelo `support/serve.ts` no Edge,
  Android 800×360 com toques reais — abre; HUD por cima do 1º slide ("0 pts", barra 3/3); aro → "1 pts" e a chave; mapa;
  `setVar('Vida', 2)` → a barra em 2/3 no MESMO quadro; Mochila (botão do HUD por toque) → as casas pela tabela
  (`visível:4, visível:4, oculta:4`) → Voltar; `Vida = 0` → a Regra do Capítulo leva à falha com o HUD escondido; 0
  erro de página/console/jogo. **1/1 verde (44 s)**. Base do roteiro da L04-B com o minigame de script (o slide do
  `heli` não é visitado aqui).
- `test/e2e-real.test.ts` (T10, Pedido 8 da L02): o slide que passou de 2 s no "?still= a frio" é medido de novo UMA vez
  num contexto NOVO e vale a melhor das duas medidas — o critério "cada slide < 2 s a frio" não muda.

## L04-B (F6) — scripts do projeto no player, "Baixar capítulo" com scripts e imagens por expressão, G3 da R1, CSP no fonte (W13 onda 2, 19–21/10/2026) — FEITA

**Anúncio — L04-B PRONTA** (nenhuma tarefa da onda 2 espera por ela; a L11 sim): o player importa e JOGA os scripts
do projeto (`game/scripts/<id>.js` do `BuildManifest.scripts`) — minigame-fábrica e "Executar macro:" —, pré-carrega o
script junto com o pedaço do slide, o "Baixar capítulo" leva os scripts e as imagens que aparecem por expressão, o
painel dev (F2) mostra os scripts, o gancho G3 da R1 está no `app.ts` e o `index.html` do player traz a CSP do site.
Retomada: a 1ª passada (19/10, 16h18–16h33) parou no meio, com o código na árvore; esta (21/10, 07h–08h) conferiu o
que estava lá, escreveu o roteiro no Edge com o site CONSTRUÍDO e mediu os critérios.

**Dono (PLANO_F6 §3, linha L04):** `player/src/**`, `player/index.html`, `player/test/**`, `assets/src/plan.ts` (só o
objeto com `imageExpr` e os `setImage` das Regras do Capítulo), `cli/test/*script*` e as seções L04 dos CONTRACT do
player e da CLI; mais os trechos CEDIDOS pelo plantão (Pedido 3 da L04-A): em `editor/src/preview/phone-protocol.ts` e
`editor/dev/preview-route.ts`, só a recarga do celular e a CSP. Na CLI (mesma linha L04 da matriz): `cli/src/csp.ts`
(`withPlayerCspFirst`, novo) e a CSP da prévia em `cli/src/server-preview.ts` (o cliente do Vite vinha antes da meta
do fonte — `cli/CONTRACT.md`, seção L04-B), uma expectativa do `cli/test/build-scripts-edge.test.ts` e um teste a mais
no `cli/test/build-scripts.test.ts`.

### Feito

| Onde                       | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/scripts.ts` (novo)    | `PlayerScripts` = o `GameOptions.scripts` do runtime: `import()` do endereço do `BuildManifest.scripts` (`scriptUrl`: só `scripts/<nome>.js` com a regra de ID da CLI, resolvido DENTRO de `game/scripts/` e na ORIGEM da página, com `?v=<builtAt>`); um `import()` por módulo (pré-carga e runtime dividem a promessa); só módulos declarados como script (`entry = "scripts/…"`); não publicado / caminho fora / outra origem = rejeição pt-BR SEM pedir nada ("o script scripts/x.ts não está publicado neste jogo (veja as notas do build)" — o runtime registra e mostra o cartão); falha = a próxima tentativa com `&r=<n>`; a pré-carga não repete o que falhou; `status()` (aguardando/carregando/pronto/falhou/não publicado, minigame?, funções) e `scriptStatusLines` para o painel dev; `slideModuleIds`/`chapterModuleIds`/`layoutModuleIds` (minigame do slide, desafio, "Executar macro", `startModule`/`challenge` em qualquer lista — objetos, temporizadores, regras) e `scriptDeclsOf` |
| `src/app.ts`               | `scripts: this.scripts.loader` no `createGame`; `PlayerDeps.importScript` (o `import()` injetável); a pré-carga do script vai junto com a das imagens do slide (`preloadImages` → `preloadSlide`: o runtime já pede os slides seguintes e os destinos); `moduleRunning()` conta o minigame de script CARREGADO (❚❚ e controles); evento `online` → `Game.reloadScripts` dos que falharam fora do slide da tela (o próximo slide que usar importa de novo); painel dev com as linhas dos scripts; depois do "Capítulo baixado", `scripts.preload(plan.scripts)`; G3 da R1 (o trecho C inteiro — resposta na seção R1)                                                                                                                                                                                                                                                                                                                                                                                       |
| `src/offline.ts`           | `planChapter`: os scripts que o capítulo usa (slides lidos, Regras do Capítulo, objetos dos layouts usados) entram no plano no MESMO endereço do carregador (`scriptUrl`), no cache de DADOS (`novelo-game-data`: nome fixo, conteúdo muda a cada build); `ChapterPlan.scripts` (IDs); as imagens que podem aparecer por expressão (`collectDynamicAssetIds(slide, project)` — "Trocar imagem conforme…" e `setImage {assetExpr}`, inclusive das Regras do Capítulo); o slide do HUD do capítulo que mora noutra seção ainda não lida; script não publicado fica fora (o jogo mostra o cartão)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `assets/src/plan.ts`       | a norma do `setImage {assetExpr}` (FORMATO §5.9.5) estendida: o objeto com `imageExpr` é alvo dinâmico (a caixa dele, com `animScale`, entra na maior caixa da 2ª passada) e os `setImage` das Regras do Capítulo (`forEachChapterAction`) entram na 2ª passada como os dos slides — o caso da L00 (`Chapter.watches[0].actions = [setImage {target 'jogo.s3/1', assetExpr 'str(Placar)'}]`) coberto; projeto sem F6 = o MESMO plano                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `index.html`               | a meta da CSP do site no FONTE (logo depois do `<meta charset>`; a mesma política de `cli/src/csp.ts`): o `withPlayerCsp` do build não muda nada e a conferência do build continua valendo para qualquer player                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| editor (Pedido 3 da L04-A) | `phone-protocol.ts`: `LIVE_RELOAD_FILE` (`__live.js`), `liveReloadScript(v)` devolve o CORPO do script e `liveReloadTag(v)` a tag `<script src="./__live.js?v=N">`; `preview-route.ts`: `sendIndex` serve o `index.html` por `withPlayerCsp` (da `@vnbobo/cli/site`, importada só no 1º celular; sem ela volta igual — o player de hoje já traz a meta) + a tag do arquivo; rota `/<token>/__live.js?v=`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

### Decisões (com o motivo)

1. **Endereço com `?v=<builtAt>`** — o nome `game/scripts/<id>.js` é fixo e o cache HTTP do Pages (10 min) juntaria o
   script velho com o projeto novo; o "Baixar capítulo" guarda o MESMO endereço (é a chave do Cache Storage).
2. **Script só do manifesto, mesma origem, nada por URL** — `?game=` de outro site não traz script (o carregador
   recusa ANTES de pedir; a CSP `script-src 'self'` também barraria); `?dev=1&modules=…` continua só para a engine.
3. **Pré-carga pela pré-carga de imagens do runtime** (`GameOptions.preloadImages`), sem gancho novo no runtime: o
   runtime já pede os slides seguintes e os destinos de `goto`; o `import()` do minigame fica pronto antes do slide.
4. **Falha** = o cartão Vencer/Perder/Pular + registro (regra do runtime), com a frase "Não deu para carregar este
   minigame agora (sem internet?)…" (`CARD_SCRIPT_FAILED_TEXT`) — nunca o "ainda não chegou nesta versão", que fica
   para módulo não registrado/script não publicado; a nova tentativa usa `&r=<n>` (um `import()` que falhou pode ficar
   marcado no mapa de módulos do navegador). **A falha não dura a sessão** (correção final, abaixo): com internet, 1
   nova tentativa sozinha; o runtime guarda a falha, e o app a faz esquecer a cada troca de slide (menos o minigame do
   slide na tela). A pré-carga não repete o que falhou (sem rede cada slide vizinho pediria de novo).
5. **"Baixar capítulo"**: os scripts vão para o cache de DADOS e são IMPORTADOS no fim do download (ficam no mapa de
   módulos), inclusive os que tinham FALHADO antes — o capítulo joga sem rede com a página aberta (medido abaixo). Ao
   REABRIR sem rede o service worker não serve `game/scripts/*.js` (a regra do Workbox está no `vite.config.ts`, do
   arquiteto): o minigame de script vira o cartão "não deu para carregar" — medido e pedido (Pedido 1); até a regra
   entrar, o aviso do fim do download diz que os minigames do capítulo pedem a página aberta
   (`OFFLINE_DONE_SCRIPTS_TEXT`, chaveado por `SW_SERVES_PROJECT_SCRIPTS`).
6. **CSP no fonte do player** (o desvio da L04-A desfeito): com o script de recarga do celular como ARQUIVO, o "Jogar
   no Celular" joga sob a MESMA política do site; o build continua conferindo o `index.html` FINAL.
7. **V08 (4)** ("um toque NÃO vale para dois slides", ENCAMINHADO à L04-B para DECIDIR): decidido o padrão proposto —
   **o toque que chega durante a navegação/transição de ENTRADA de um slide COMPLETA a transição e NÃO conta para o
   slide novo** (como o 1º toque completa a máquina de escrever, DECISOES #8). Hoje a entrada já é ignorada durante a
   navegação (`processInput`), mas o `click` sai no `pointerup`: um toque cujo `pointerdown` caiu na transição vira
   clique no slide novo quando o dedo sobe depois dela. A regra mora no runtime (`dom/browser.ts`/`game-runtime.ts`,
   dono L02) — Pedido 2, com o caso.
8. **Versão nova no meio do jogo (R1) e scripts**: o carregador lê o projeto e o manifesto EM USO (o `adopt` da R1 os
   troca), então um script ainda não usado vem da versão nova (`?v=` novo); um já importado continua o da versão em que
   entrou (o runtime guarda 1× por módulo, e recarregar no meio reentraria o slide). Fica como pendência (republicar
   com o script mudado no meio de uma partida é raro; o erro, se houver, é registrado e o jogo segue).

### Medido (21/10/2026; máquina COMPARTILHADA — outros agentes da W13 rodando vitest/Edge; brutos em `local/.cache/w13/L04-B/`)

- **(a)** `cli/test/build-scripts-play-edge.test.ts` — a fixture `logic` com 2 scripts SINTÉTICOS (`heli`:
  minigame-fábrica com `vnbobo/kit` + import relativo; `macro`: a função `bonus(api, n, rótulo)` do "Executar macro:",
  com import relativo), CONSTRUÍDA pelo `buildSite` (empacotador seguro da L04-A, player DE VERDADE pelo
  `resolvePlayerDist`) e servida num SUBCAMINHO (`/jogo-l04b/`, como o Pages). Roteiro do título ao fim: Lugar A → Aro
  → Voltar → Lugar B → Mapa → Mochila (HUD) → casas pela tabela → Voltar → Minigame (o `heli.js` já PEDIDO enquanto o
  slide era o Lugar B — pré-carga) → "Fogo" ×2 → venceu → o "Executar macro" soma 10 → Fim → título. **Android 800×360
  com toques**: 3,6 s, Placar 13, 2 "Fogo" (o botão de toque do minigame); **PC 1280×720 com mouse**: 3,4 s, idem (o
  "Fogo" pelo clique no palco). Nos dois: **0 violação de CSP, 0 erro de página/console/jogo, 0 resposta ≥ 400**,
  exatamente 2 pedidos de script (`…/game/scripts/{heli,macro}.js?v=<builtAt>`, feitos pelo PLAYER — nada pelo
  `page.evaluate`).
- **(f)** mesmo arquivo: `?sw=1` (service worker de verdade) → Capítulos → Baixar → "Baixado" → no Cache Storage
  `novelo-game-data` exatamente os 2 scripts no endereço do carregador → **sem o cache HTTP e SEM REDE** → o roteiro
  inteiro até o título (3,5 s): as casas da mochila com as imagens CERTAS — o arquivo da variante da `chave`/do `mapa`
  pelo `build.json` e o pixel do centro (vermelho `[220,30,30]`, azul `[30,60,220]`; 3 imagens de cor pura
  sintéticas) —, o minigame de script e o "Executar macro" (0 pedido novo de script), 0 violação, 0 erro, 0 requisição
  falhada. **Reabrir SEM rede** (sonda temporária, `offline-reload-probe.txt`): o minigame vira o cartão e o jogo
  registra "o script scripts/heli.ts não carregou" — o service worker não serve `game/scripts/*.js` (Pedido 1).
- **(g)** mesmo arquivo, `scriptBundler: 'strip'` (a via do pacote portátil, sem o Vite): os 2 scripts de arquivo único
  publicados (o JS = o fonte sem os tipos, sem `import`) e JOGADOS no Edge Android (minigame + "Executar macro",
  Placar 12); o 3º (`composto`, com import) fica FORA com a nota do build e o Publicar segue; o painel dev (`?dev=1`)
  mostra `script heli — pronto (minigame)`, `script macro — pronto (funções: bonus)`, `script composto — não publicado`;
  0 violação, 0 erro. (O "publica com o código EMPACOTADO como no pacote" é o `portable.mts` da L04-A — o mesmo
  `buildSite`.)
- **(b)** os 3 sites RECONSTRUÍDOS com o player da L04-B (`sites.mts`; saída em `local/.cache/w13/L04-B/sites/<jogo>`,
  `local/dist` intocado) × a linha de base do B1 (`local/dist`, 18/10 22h22): **Salve 175/175, JANTAR 533/533, SUB
  964/964 arquivos; `game/**` byte a byte igual (o `build.json` só no `builtAt`); mudaram SÓ `index.html`, `sw.js` e
  `assets/*`**; `indexHtmlCspProblems` vazio nos 3 (1 meta, antes do script, 0 script embutido), o aviso do `file://`
  presente. Edge com a CSP (`walk.mts`, Android 800×360, toques): passeio de **60 entradas de slide** em cada jogo
  (Salve 60 distintas, JANTAR 20 — o hub em laço —, SUB 60), **slides parados 118/141/362 com 431/854/2.239 imagens**,
  a **PAUSA conferida de verdade** (a pendência da L04-A): Salve e JANTAR com a nativa (❚❚ → `paused` → Continuar →
  fechada), SUB com a sobreposta (❚❚ → `paused` → ⚙ → Configurações → Voltar → a pausa de volta → Esc → fechada); e o
  service worker de verdade controlando a página: **0 violação de CSP, 0 erro de página/console, 0 resposta ≥ 400, 0
  erro do jogo** nos 3 (Salve 194 s, JANTAR 23 s, SUB 172 s).
- **"Jogar no Celular" sob a CSP** (`phone-probe.mts`: a rota do editor de verdade + o player do build + a fixture
  `minimal`, Edge Android): o `index.html` com 1 meta antes de qualquer script, 0 script embutido, a tag do
  `__live.js`; "Celular conectado" (1 SSE aberto pelo ARQUIVO); o editor envia a fala alterada → o celular RECARREGOU
  sozinho no slide em que estava e mostrou o texto novo em 0,6 s; **0 violação de CSP, 0 erro**.
- **Peso** do JS do player publicado: 636,9 KB (191,9 KB gzip) no build da L04-A (19/10 03h40) → 669,5 KB (202,8 KB
  gzip) agora — +10,9 KB gzip, que somam a L04-B (`scripts.ts`), o G3 (`version/` + a fonte versionada do runtime) e o
  que a L02 entrou depois daquele build.

### Testes

- `player/test/scripts.test.ts` (happy-dom, 16 desde a correção final — os 6 novos na seção dela): `scriptUrl` (manifesto, subpasta/`..`/outra extensão/URL/`%2e%2e`,
  outra origem, `?v=`); minigame-fábrica no lugar do cartão + "Executar macro" com args posicionais (a lista espera a
  promessa); pré-carga ANTES do slide do minigame e 1 `import()` por script; nada por URL (`?dev=1&modules=<URL>`,
  `?game=` de outro site → cartão sem pedir); não publicado / fora de `scripts/` → cartão sem pedir; falha → `&r=<n>`
  na nova tentativa; sem internet → cartão, a pré-carga não repete, `online` → importa de novo; função interrompida
  (`ScriptStoppedError`) = registro `info`, nunca erro, e o painel dev com os scripts; `scriptStatusLines` e
  `slideModuleIds`; "Baixar capítulo": os scripts no MESMO endereço no cache de DADOS, o de fora do capítulo não, a
  imagem que só aparece por `imageExpr` entra; depois do download os scripts já importados.
- `player/test/csp.test.ts` (2): a meta no FONTE (o `withPlayerCsp` não muda nada; `indexHtmlCspProblems` vazio; o
  único `<script>` é o módulo do player) e o `src/**` sem `eval`/`new Function`/`setTimeout("…")`/worker/wasm.
- `assets/test/plan-f6.test.ts` (4): `imageExpr` = a MESMA caixa de um `setImage {assetExpr}`; no layout também; a
  fixture `logic` (casas do Inventário + a Regra do Capítulo com `setImage {assetExpr}` — o caso da L00); projeto sem
  F6 = o mesmo plano.
- `cli/test/build-scripts-play-edge.test.ts` (Edge, 6 — pulado sem o Edge): o manifesto, (a) Android e PC, (f) (+ o
  reabrir sem rede, correção final), (f2) (a falha não dura a sessão, correção final), (g).
- `editor/test/preview-route.test.ts` (2 casos ajustados): a tag `__live.js?v=N`, a CSP antes de qualquer script,
  nenhum script embutido, o `__live.js` como JavaScript com a versão.
- De outros donos, conferidos verdes com o player novo: o `player-e2e` inteiro (inclusive `e2e-f7-version` — G3 —,
  `e2e-logic`, `e2e-mobile` com o "Baixar capítulo" sem rede, `e2e-vn*`, agora todos sob a CSP do fonte) e
  `cli/test/build-scripts-edge.test.ts`.

### Desvios do plano

- A CSP voltou ao `player/index.html` (o plano a pedia lá; a L04-A a tinha posto só no build — Decisão 6).
- O roteiro de aceitação mora na CLI (`cli/test/build-scripts-play-edge.test.ts`, linha `cli/test/*script*` da L04)
  e não no `player/test/e2e-logic.test.ts`: o servidor de teste do player sintetiza o `game/` sem empacotar scripts, e
  o critério (a) pede o site CONSTRUÍDO. O `e2e-logic` (do plantão) foi a base do roteiro (o mesmo projeto e trajeto).
- (b): como na L04-A, o `walk.mts` substitui os roteiros privados da W7 (eles servem `local/dist`, sem a CSP).
- Editados fora das linhas do player: os trechos cedidos do editor; na CLI (linha L04), `withPlayerCspFirst` e a CSP
  da prévia (`server-preview.ts`) e uma expectativa do `build-scripts-edge.test.ts` (a meta do fonte vem quebrada em
  linhas pelo Prettier: a conferência passou a ser a `indexHtmlCspProblems`, a mesma do build).

### Pendências

- **MANUAL**: Android de verdade com um site que tenha um minigame de script (o Erick).
- **Reabrir o jogo SEM rede** com o capítulo baixado: o minigame de script vira o cartão ("não deu para carregar") até
  a regra do service worker entrar (Pedido 1 — medida com um player de sonda: com a regra, joga). Quando ela entrar:
  `SW_SERVES_PROJECT_SCRIPTS = true` (o `test/scripts.test.ts` cai até isso) e o (f) do
  `cli/test/build-scripts-play-edge.test.ts` passa sozinho a exigir o minigame (segue o `sw.js` publicado).
- A internet volta COM o cartão do minigame na tela: o cartão fica (esquecer a falha do slide na tela reentraria o
  slide pelo `Game.reloadScripts`); sair e voltar = o minigame. Dois slides SEGUIDOS com o mesmo minigame que falhou:
  o 2º também mostra o cartão (o runtime resolve o módulo antes do evento de troca de slide); o seguinte que não o
  usa esquece a falha.
- **"Jogar no Celular" do editor não serve scripts** (`preview-route.ts` sintetiza o manifesto sem `scripts` —
  "Não implementado: scripts de projeto (F6)" no cabeçalho dele): no celular o minigame de script vira o cartão. É da
  prévia da L10 (Pedido 4).
- Versão nova no meio do jogo com o script MUDADO (Decisão 8).
- `packages/player/dist` não foi regerado (o `vnbobo build` usa o bundle em dia de `local/.cache/player`).

### Pedidos

1. **Arquiteto (`packages/player/vite.config.ts`, config)**: a regra `NetworkFirst` do `novelo-game-data` passa a
   cobrir também os scripts do projeto —
   `urlPattern: ({ url }) => /\/game\/(?:.*\.(?:json|css)|scripts\/[^/]+\.js)$/.test(url.pathname)` (o "Baixar
   capítulo" já guarda `game/scripts/<id>.js?v=<builtAt>` nesse cache, no endereço que o carregador importa). Caso: o
   (f) do `cli/test/build-scripts-play-edge.test.ts`, que desde a correção final RECARREGA a página sem rede → hoje o
   cartão "não deu para carregar" e "o script scripts/heli.ts não carregou … ERR_INTERNET_DISCONNECTED"
   (`local/.cache/w13/L04-B/offline-reload-probe.txt`). **Medido com a regra** (21/10, player de SONDA gerado com uma
   CÓPIA do `vite.config.ts` só com esta linha mudada — `local/.cache/w13/L04-B-finalfix/vite.sw-probe.config.ts` —
   e o teste com `VNBOBO_L04B_PLAYER_DIST=<essa pasta>`): reabrir sem rede = **o minigame roda** (6/6 verdes,
   `play-edge-sw-probe.log`). A chave do Cache Storage é o endereço com `?v=<builtAt>`: a 1ª tentativa de uma página
   aberta é sempre esse endereço (o `&r=<n>` só vem depois de uma falha, e a nova tentativa automática só com
   internet) — não precisa de `ignoreSearch`. Depois de aplicar: `SW_SERVES_PROJECT_SCRIPTS = true` em
   `player/src/scripts.ts` (o `test/scripts.test.ts` cobra; é 1 linha da L04 — o arquiteto pode virar junto). Contorno
   até lá: com a página aberta o capítulo joga sem rede (os scripts ficam no mapa de módulos) e o aviso do fim do
   download diz isso.
2. **Runtime (L02 / arquiteto — `dom/browser.ts`, `dom/game-runtime.ts`)**: a regra da Decisão 7 (V08 (4)) — um gesto
   cujo `pointerdown` foi DURANTE a navegação/transição de entrada não vira `click` no slide novo, e o toque na
   transição a COMPLETA (como o typewriter). Caso: o item I do `V08-play` antes da correção do roteiro (o toque duplo no
   fim pula a tela final) e a sonda `offline.mts` do verificador da V08 (2 de 3 rodadas). Teste sugerido:
   `pointerdown` no meio de uma transição `fade` de 600 ms e `pointerup` depois dela → o slide novo NÃO avança.
3. **Arquiteto (`docs/CONTRATO_MUDANCAS.md`, `docs/ARQUITETURA.md` §7, `docs/PLANO_F6.md` §2)**: registrar a L04-B —
   `PlayerDeps.importScript`, `ChapterPlan.scripts`, `?v=<builtAt>` nos scripts, a CSP no `player/index.html`, a rota
   `/<token>/__live.js` do "Jogar no Celular" (`LIVE_RELOAD_FILE`, `liveReloadTag`), `withPlayerCspFirst` (CSP da
   prévia da CLI), o G3 FEITO (a linha "Republicar sem misturar versões" da ARQUITETURA §7 ainda diz "espera a
   L04-B") e a decisão da V08 (4); e responder a V08 (4) na tabela "Pedidos da W13" (ENCAMINHADO → DECIDIDO, Pedido 2)
   e o pedido da L00 à L04 (`format/CONTRACT.md`, tabela de pedidos: "Baixar capítulo" com `collectDynamicAssetIds` e
   o `plan.ts` com os `setImage` das Regras do Capítulo — **ATENDIDOS** pela L04-B, com o caso da L00 no
   `assets/test/plan-f6.test.ts`).
4. **L10 (prévia)**: o "Jogar no Celular" com os scripts do projeto — `scripts` no manifesto sintetizado pela
   `preview-route.ts` e `game/scripts/<id>.js` pelo empacotador da `@vnbobo/cli/site` (SÓ projeto com confiança),
   como a prévia da CLI faz; o player do celular já carrega pelo manifesto.
5. **L11**: o Android de verdade com um minigame de script; o roteiro do Heli de aceitação pode partir de
   `cli/test/build-scripts-play-edge.test.ts` (o mundo do `prepareLogic`).

### Portão

`npm run gate -- player --paths packages/player/index.html packages/player/src/{app,scripts,offline}.ts
packages/player/test/{scripts,csp}.test.ts`: **21/10, 07h27–07h34: VERDE** — typecheck ok, `player` + `player-e2e`:
**31 arquivos / 211 testes** verdes (1 arquivo e 6 testes pulados — o `e2e-f7-games` é opt-in), 425 s, com outros
agentes rodando Edge; Prettier dos caminhos ok (`local/.cache/w13/L04-B/gate-player-1.log`; antes, o `player-e2e`
sozinho: 10 arquivos / 60 testes, 407 s — `player-e2e-1.log`).

Os outros pacotes que a L04-B tocou:

- `npm run gate -- assets --paths packages/assets/src/plan.ts packages/assets/test/plan-f6.test.ts`: **VERDE** (10
  arquivos / 76 testes; `gate-assets-1.log`).
- `npm run gate -- cli --paths packages/cli/src/{csp,server-preview}.ts
packages/cli/test/{build-scripts,build-scripts-edge,build-scripts-play-edge}.test.ts`: **VERDE** (15 arquivos / 194
  testes, Edge incluído, 27 s; `gate-cli-2.log`). A 1ª rodada (`gate-cli-1.log`) caiu SÓ no caso da prévia da CLI do
  `build-scripts-edge` (a meta depois do cliente do Vite) — consertado com o `withPlayerCspFirst` (`cli/CONTRACT.md`).
- `npm run gate -- editor --paths packages/editor/src/preview/phone-protocol.ts packages/editor/dev/preview-route.ts
packages/editor/test/preview-route.test.ts`: typecheck ok, Prettier ok; vitest **185/193 arquivos, 2.288/2.296
  testes** — os 8 vermelhos são de trabalho EM ANDAMENTO de outras tarefas da onda 2 (componentes/HUD/Pesquisar comandos:
  `app-window`, `commands-ui-window`, `components-app`, `components-state`, `doc-contract` — `doc/commands/components.ts`
  —, `f6-extension-points`, `hud-app`, `logic-app`); nenhum toca a prévia do celular. Os 7 arquivos que usam o
  `phone-protocol`/a `preview-route` (`dev-server-f6`, `f6-guard-sweep`, `f7-server-guard`, `preview-app`,
  `preview-core`, `preview-route`, `update-activation`): **85/85 verdes** (`gate-editor-1.log`, `editor-related.log`).

### Correção final (21/10/2026, 08h05–08h50 — verificação `needs_fixes`: 2 major + 1 minor, os 3 confirmados)

Brutos em `local/.cache/w13/L04-B-finalfix/`. Os 3 achados conferidos no código antes de mexer (o runtime guarda a falha
em `scriptCache` e só o `Game.reloadScripts` esquece; o app só chamava isso no `online` e sem o slide da tela; a
pré-carga pulava `falhou` também no fim do download; o `vite.config.ts` sem regra para `game/scripts/*.js`; o cartão
com "ainda não chegou nesta versão" para um script publicado que só não baixou).

| Achado                                                                                                                                     | Conserto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **major 1** — a falha do script durava a sessão (queda passageira com rede; a rede volta com o cartão na tela; baixar depois de uma falha) | `scripts.ts`: COM internet (`navigator.onLine`) e falha de REDE (`isNetworkImportError` — o `TypeError` de busca dos 3 navegadores; erro do próprio script não repete), **1 nova tentativa sozinha** com `&r=<n>` depois de `SCRIPT_RETRY_MS` (1 s); a carga que o RUNTIME recebeu e falhou fica marcada (`stale`) e `takeStale(keep)` a entrega uma vez; `preload(ids, { retryFailed })`. `app.ts`: `forgetFailedScripts` (→ `Game.reloadScripts`) a cada troca de slide (evento `slide`), na volta da internet, na volta ao título (`halt`) e depois do "Baixar capítulo" — fica de fora só o minigame/desafio do slide NA TELA (`Slide.module`/`challenge.module`, a mesma regra do `reloadScripts`, que reentraria o slide); o fim do download pré-carrega com `retryFailed: true`; `minigameReady` é falso enquanto o runtime guarda a falha (❚❚/controles) |
| **major 2** — reabrir sem rede um capítulo baixado = o cartão, e o aviso prometia "jogar sem internet"                                     | fora do dono (Pedido 1, reforçado com a medição abaixo). Contorno: `SW_SERVES_PROJECT_SCRIPTS = false` (`scripts.ts`) e, para capítulo com script, o fim do download diz `OFFLINE_DONE_SCRIPTS_TEXT` ("…Os minigames dele só funcionam sem internet se esta página continuar aberta."); o `test/scripts.test.ts` cobra que a constante acompanhe o `runtimeCaching` do `vite.config.ts`; o (f) do Edge recarrega a página sem rede e segue o `sw.js` publicado                                                                                                                                                                                                                                                                                                                                                                                                   |
| **minor** — "ainda não chegou nesta versão" para um script que só não baixou                                                               | `screens.ts`: `challenge(card, signal, why?)` + `CARD_SCRIPT_FAILED_TEXT` ("Não deu para carregar este minigame agora (sem internet?). Escolha como o desafio termina."); o app passa a frase quando `PlayerScripts.loadFailed(card.module)`; "ainda não chegou" (`CARD_NOT_YET_TEXT`) fica para módulo não registrado/script não publicado; o modo história vale antes das duas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Decisões: (1) a falha do slide NA TELA não é esquecida na hora (a rede volta com o cartão aberto = o cartão fica): o
`reloadScripts` reentraria o slide pelo instantâneo de entrada com o jogador no meio da escolha — sair e voltar já
basta; (2) a pré-carga continua sem repetir o que falhou (o pedido de novo é do runtime, quando um slide usar, ou do
"Baixar capítulo"); (3) 1 nova tentativa só (não um laço): sem rede o `navigator.onLine` já corta, e com o servidor
fora do ar cada visita ao slide pede de novo; (4) `SW_SERVES_PROJECT_SCRIPTS` como constante cobrada por teste (o
player não sabe, em tempo de execução, as regras do service worker).

**Medido** (Edge, `cli/test/build-scripts-play-edge.test.ts`, site CONSTRUÍDO, `play-edge-2.log`): (a) Android 3,6 s e
PC 3,3 s, 2 pedidos de script, Placar 13, 0 violação/erro (sem regressão); (f) offline até o fim 3,4 s + **reabrir sem
rede → o cartão com "Não deu para carregar este minigame agora"** (`swServesScripts: false`); **(f2) S3** — a 1ª busca do
`heli.js` cai (`connectionreset`, rede ligada) → `heli.js?v=…` e `heli.js?v=…&r=1` e o minigame RODA, sem cartão, 0 erro
do jogo; **S4** — sem rede → o cartão "não deu para carregar"; a rede volta com o cartão na tela → continua no
`jogo.s7` com o cartão; `jogo.s1` → `jogo.s7` = o minigame (2º pedido com `&r=1`). **Sonda do Pedido 1** (player gerado
com a cópia do `vite.config.ts` só com a regra — `vite.sw-probe.config.ts`, `VNBOBO_L04B_PLAYER_DIST`,
`play-edge-sw-probe.log`): 6/6 verdes e **reabrir sem rede = o minigame roda** (`swServesScripts: true`). Unitários
novos (`scripts.test.ts`): queda passageira → `&r=1` e minigame; 2 falhas com rede → cartão "não deu para carregar",
sair/voltar → minigame (`&r=2`); `online` com o cartão na tela → o cartão fica, sair/voltar → minigame; baixar depois
de uma falha → o download importa de novo (`&r=1`) → sem rede o minigame roda sem pedido novo; `isNetworkImportError`

- erro do script sem nova tentativa + `takeStale`/`retryFailed`; a constante × `vite.config.ts`; e a frase de cada
  cartão nos casos que já existiam (não publicado = "ainda não chegou").

**Portão** (21/10): `npm run gate -- player --paths packages/player/src/{app,scripts,screens}.ts
packages/player/test/scripts.test.ts`: **VERDE** — typecheck ok, `player` + `player-e2e` **31 arquivos / 217 testes**
(1 arquivo e 6 testes pulados — o `e2e-f7-games` é opt-in), 545 s com outros agentes no Edge, Prettier ok
(`gate-player.log`). `npm run gate -- cli --paths packages/cli/test/build-scripts-play-edge.test.ts`: **VERDE** — 15
arquivos / 195 testes (Edge incluído, 0 pulado), 32 s (`gate-cli.log`). O `cli/CONTRACT.md` (L04-B) registra o (f)/(f2).

### Respostas do arquiteto da F6 de plantão (W13 onda 2, 21/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2")

1. **APLICADO** — a regra do service worker: o `novelo-game-data` (NetworkFirst) serve também `game/scripts/<id>.js`
   (`vite.config.ts`, a expressão desta seção) e `SW_SERVES_PROJECT_SCRIPTS = true`; o `test/scripts.test.ts` cobra a
   constante pelo `urlPattern` (não por um comentário) e que é a regra do cache de DADOS; o (f) de
   `cli/test/build-scripts-play-edge.test.ts` EXIGE o minigame ao reabrir sem rede (medido: `swServesScripts: true`, o
   minigame roda; o cartão só é aceito com outro bundle por `VNBOBO_L04B_PLAYER_DIST`). O "major 2" FECHA.
2. **APLICADO** — V08 (4) no runtime (`dom/browser.ts` `Gesture.startView`; `dom/game-runtime.ts` `processInput`): o
   toque/`confirm` durante a transição de entrada a completa e não conta para o slide novo; o gesto que desceu na
   transição e subiu depois dela não vira clique (antes VIRAVA: o laço do hover trocava `Gesture.view` para a visão
   nova — reproduzido pelo teste `runtime/test/dom-f6-oncall.test.ts` antes do conserto).
3. **APLICADO** — o registro da L04-B na ARQUITETURA §7 (linhas "Carregador de scripts" e "Cartões e avisos do player";
   a da R1 deixa de dizer "espera a L04-B") e no `docs/CONTRATO_MUDANCAS.md` ("Registro das APIs da onda 2").
4. **ENCAMINHADO à L11** — o "Jogar no Celular" com os scripts do projeto (`scripts` no manifesto sintetizado de
   `editor/dev/preview-route.ts`); 5 **ENCAMINHADO à L11** (Android de verdade, o Heli a partir do `prepareLogic`).
   Opcional (o 2º de dois slides seguidos com o mesmo minigame que falhou): **ADIADO** (limite documentado).

- Também nesta passada (Pedido 1 da L08 — o BLOQUEADOR): `src/style.css` ganhou
  `.nvp-root .nv-slide.nv-overlay[data-nv-hud]::before { content: none }` — o HUD do capítulo (a raiz marcada pelo
  runtime) não leva o véu da pausa; `test/player.test.ts` e `test/e2e-logic.test.ts` conferem (o `::before` do HUD com
  `content: none` no Edge).
- E o Pedido 1 da L07 (o nome do local no slot): `src/ui.ts` `saveLabel` — o rótulo gravado que NÃO é o padrão do
  runtime (o título da seção do slide, ou o do capítulo) vale no lugar da seção ("Episódio 1 · Parque"); os casos da W7
  continuam (`test/w7.test.ts`); teste NOVO `test/save-place.test.ts`. Custo aceito: um save de uma seção RENOMEADA
  depois mostra o nome antigo dela.

## W15 — T1, arquiteto do formato e dono do player nesta onda (fechamento da F7, 21/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W15 — T1". Evidência (privada): `local/.cache/w15/T1/`.

### Feito

1. **G4 (R1 4) — a ABERTURA confere o par** (`src/app.ts`, `loadPublishedPair`/`getJsonText`): o `project.json` é lido
   como TEXTO (`text()` do `fetch`; o JSON sai do mesmo texto) e conferido contra `BuildManifest.projectSha256`
   (`projectFileMismatch` do runtime). Par misturado (cache da hospedagem no meio de uma republicação — o `max-age` do
   GitHub Pages) → relê os DOIS com `cache: 'no-store'` UMA vez e abre com o par relido; ainda misturado → segue com o
   que veio e registra no log ("segue com o que a hospedagem entregou") — nunca trava a abertura (a recuperação de
   versão da R1 cobre o resto no jogo). Site sem o campo, `fetch` injetado só com `json()` ou par certo: UMA leitura de
   cada, como antes. `PlayerDeps.fetch` ganhou `text?()` (opcional; os testes de antes continuam).
2. **"Continuar" depois de Carregar** (pedido 6 da L11): o conserto é no runtime (`dom/game-runtime.ts` — FORMATO
   §10.1); o player só ganhou o roteiro no Edge.
3. **`e2e-f7-version` (c) `file://`** (registrado à R1 no fechamento da F6: 1 de 4 rodadas sem a mensagem aos
   2.000 ms): os instantes contam da PRESENÇA do aviso no DOM (o atraso de 1,5 s da animação começa quando o elemento
   ganha estilo), não do começo da navegação; a espera vai até haver amostra 2,1 s depois da presença (amostras até
   8 s). As asserções são as mesmas (0 e 500 ms invisível, 2.000 ms visível, ≥ 1.400 ms até aparecer).

### Testes

- `test/version-w15.test.ts` (NOVO, 3, happy-dom): par misturado → relê sem cache uma vez e abre com o par certo; ainda
  misturado → abre e registra; par certo / sem o campo / sem `text()` → uma leitura de cada.
- `test/e2e-w15-continue.test.ts` (NOVO, player-e2e, Edge Android emulado, IndexedDB de verdade): autosave em s259,
  Pausa › Carregar › Slot 1 (s257), recarregar a página logo depois → "Continuar" volta a s257. VERDE; VERMELHO com o
  conserto do runtime desligado (A/B, 21/10 21h13).
- `test/e2e-f7-version.test.ts`: 13/13 verdes com a mudança do (c) (21/10 21h17).
- Os 3 sites reconstruídos abertos no Edge com o player novo: `cli/CONTRACT.md`, W15 "Medido".

### Pedidos

Nenhum ao player. Este arquivo NÃO passa pelo `prettier --write` (já estava fora do estilo dele antes desta onda).

## W15 — correção final da AC1 (achado de privacidade: o site sem aviso de licença; 22/10/2026)

`vite.config.ts` (config do arquiteto; registro em `docs/CONTRATO_MUDANCAS.md`, "W15 — AC1: correção final"): o
`noticesPlugin` (`tools/privacy/src/notices.ts`) grava `LICENSES.txt` no build — o MIT do VNbobo e a licença de cada
pacote de terceiros que entrou no bundle e nos Workers, mais os módulos do Workbox que o `sw.js` gerado à parte leva
(`WORKBOX_SW_PACKAGES`, conferido pelas marcas `workbox:<módulo>:` em `packages/cli/test/licenses-w15.test.ts`). Medido:
4.560 B, 8 pacotes (fflate 0.8.3, workbox-core/expiration/precaching/range-requests/routing/strategies/window 7.4.1).
O `vnbobo build` copia o player inteiro: o arquivo vai na raiz de todo site. Sem mudança no código do player.

## W16 — tarefa C: toque no celular e casos do player (dono de player/runtime/render nesta onda, 22/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W16 — tarefa C"; o conserto do item 2 e as medidas do item 1:
`runtime/CONTRACT.md`, W16. Evidência (privada, só IDs e números): `local/.cache/w16/C/`.

### Feito

1. **Dois slides SEGUIDOS com o mesmo minigame de script que não carregou** (item 2): o 2º TENTA de novo (outro
   endereço, `&r=<n>`) e, ainda sem internet, mostra o PRÓPRIO cartão (a resposta do 1º não decide o 2º); com a
   internet de volta, JOGA. O conserto mora no runtime (a falha vale só para a entrada de slide em que aconteceu —
   decisão e motivo no `runtime/CONTRACT.md`, W16). No player: `PlayerScripts.loader` DESMARCA a falha (`stale =
false`) quando a carga que o runtime recebeu dá certo (antes a marca de uma falha velha ficava: `loadFailed`
   continuava verdadeiro, o `minigameReady` falso e o app pedia `reloadScripts` de um módulo que já tinha carregado);
   comentários do `scripts.ts` e do `forgetFailedScripts` (`app.ts`) com a regra nova.
2. **O 1º toque no Android emulado** (item 1): medido também no PLAYER de verdade (build de produção, fixture
   sintética `logic`, Android emulado, um Edge NOVO por sessão): "Toque para jogar" (o 1º toque da sessão — destrava o
   áudio e pede tela cheia) → "Novo jogo" → 1º toque no jogo (botão Mochila do HUD) → Voltar → Lugar A → Aro (+1):
   50 sessões × 6 toques = 300, **0 perdido**; do toque à reação (mediana / máx): Toque para jogar 174 / 545 ms, Novo
   jogo 66 / 162, 1º toque no jogo 33 / 66, Voltar 31 / 170, Lugar A 33 / 53, Aro 30 / 40 (o `pointerdown` do 1º
   toque no jogo chega ao palco, não a um overlay — 50 de 50). Nada a consertar no player (o "Toque para jogar", a
   tela cheia e o destravamento do áudio não engolem o toque seguinte); a causa e o roteiro robusto:
   `runtime/CONTRACT.md`, W16.

### Testes

- `test/scripts.test.ts`, bloco "W16 — dois slides SEGUIDOS…" (3, happy-dom, o app inteiro com o `importScript`
  falso): ainda sem internet o 2º pede de novo e mostra o cartão DELE, que decide os destinos DELE; a internet volta
  com o 1º cartão na tela → respondido, o 2º JOGA (sem cartão, nenhuma falha nova); `PlayerScripts` desmarca a falha
  quando a carga dá certo. A/B: sem o conserto do runtime, 2 vermelhos; sem o "desmarcar", 1.
- Portão `player` (player + player-e2e no Edge; 22/10 16h34, 930 s, com as outras tarefas da W16 rodando): **OK** —
  35 arquivos (34 + 1 pulado), 232 testes (226 + 6 pulados).
- Os 3 jogos nos **10 roteiros da W7** (o driver da AC1) contra sites ESPELHO — o player de HOJE (build de produção com
  a W16) + o `game/**` publicado de `local/dist/<jogo>`: **10/10 ok**, só as famílias de diferença já conhecidas
  contra a AC1 (`docs/CONTRATO_MUDANCAS.md`, W16).

### Pedidos

Nenhum.

## W16 — fechamento (arquiteto de plantão; 23/10/2026)

`vite.config.ts`: o `noticesPlugin` vem de `@vnbobo/assets/notices` (antes `../../tools/privacy/src/notices.ts`; o
`@vnbobo/assets` já era `devDependency` daqui — sem dependência nova, sem ciclo). O `LICENSES.txt` gerado saiu IGUAL
byte a byte (4.560 B). O `startEditor` dos roteiros do editor agora serve o "Jogar no Celular" com o player EM DIA
(`resolvePlayerDist`), não mais o `dist/` deste pacote como estiver (`editor/CONTRACT.md`, "W16 — fechamento").

## W17 — conserto do grupo player: caça a bugs pelo uso real (dono de player/runtime/render/modules nesta onda, 23/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W17 — conserto do grupo player". Achados (privado, com a evidência dos
verificadores): `local/.cache/w17/CONFIRM.{erick,amigo,jogador,codigo}.json`; trabalho e A/B: `local/.cache/w17/FIX/`.
Os consertos do runtime (erick-01, AMIGO-01, J01, J04, J05, J07, codigo-03/07/08 e o lado do runtime do codigo-02):
`runtime/CONTRACT.md`, W17; o do render (erick-06): `render/CONTRACT.md`, W17. O `vite.config.ts` (do arquiteto —
configs) NÃO mudou: o contorno do J03 mora na página (`netcache.ts`) e a regra do service worker é pedido (abaixo).

### Feito (achado a achado)

1. **J02 (major) — o capítulo baixado parava de funcionar sem internet depois de abrir ONLINE uma versão nova.** O
   service worker (NetworkFirst) troca o `build.json`/`project.json` do cache de dados na 1ª visita online à versão
   nova; sem internet, o par do cache citava pedaços que nunca foram baixados ("Sem conexão — Esta parte do jogo ainda
   não foi baixada"). Agora:
   - o "Baixar capítulo" guarda a CÓPIA do par que os pedaços dele usam (`offline.ts`: `pinPair` no cache próprio
     `novelo-offline-pins` — `PIN_CACHE`, só da página; a cópia só entra se o `builtAt` for o do download), apagada
     quando nenhum capítulo baixado é mais daquele build (`removeChapter`, baixar de novo);
   - a abertura (`app.ts` `usePinnedIfOffline`): com um capítulo baixado de OUTRO build (`pinnedPair`) e a hospedagem
     sem responder (`reachable`: `HEAD` sem cache — o SW não trata `HEAD` —, prazo `REACH_TIMEOUT_MS` = 4 s; nem
     pergunta com `navigator.onLine === false`), o jogo abre a VERSÃO BAIXADA inteira (o par dela + os pedaços que o
     download guardou). Com internet, a versão nova;
   - o TÍTULO diz o que está acontecendo (`staleNotice`): "Há uma versão nova do jogo: baixe o capítulo de novo em
     Capítulos para continuar jogando sem internet." (antes só dentro de Capítulos) ou "Sem internet: jogando a versão
     baixada do jogo.".
2. **J03 (major) — capítulo baixado com a rede que não anda: o jogo esperava a rede (25 s por pedido).** NOVO
   `src/netcache.ts` `gameDataFetch`, o `fetch` dos JSON do jogo (a abertura e a fonte de slides/tabelas do runtime —
   a releitura da versão, `fetchFresh`, continua só da rede): os PEDAÇOS com hash no nome (`HASHED_CHUNK_RE`, conteúdo
   imutável) saem do cache de dados sem ir à rede; os de nome fixo esperam a rede no máximo `GAME_DATA_TIMEOUT_MS`
   (3 s) quando o cache tem cópia (sem cópia, esperam a rede; a resposta que chegar o SW guarda); a rede FALHOU: o
   cache. Sem service worker controlando (dev, prévia): o `fetch` de sempre. Medido no Edge (abaixo): título 4,0 s, 1º
   slide 0,2 s, s1 → s3 0,2 s com cada JSON levando 25 s (antes 25,6 s / 26,3 s / 25 s por slide).
3. **J06 (minor) — 1ª visita a um jogo de 1 capítulo: o título sem "Capítulos".** `watchServiceWorker`: no
   `controllerchange` (o SW da 1ª instalação assume — `clientsClaim`), o título sem "Capítulos" é redesenhado com ele.
4. **J08 (minor) — a porcentagem do "Baixar capítulo" contava ARQUIVOS.** `DownloadProgress.plannedDone/plannedTotal`
   (aditivo) e `progressPercent`: a porcentagem pelos BYTES do plano (o tamanho anunciado no botão), 100 % só com tudo
   pronto; sem tamanhos conhecidos, por arquivos como antes.
5. **J09 (minor) — Slow 3G: tela preta até o JavaScript do player chegar.** `index.html` ganhou o "Carregando…"
   ESTÁTICO (`#nvp-boot`, HTML + `<style>` embutido, sem script — CSP `script-src 'self'`; textos exatos em
   `version/file-notice.ts`: `BOOT_NOTICE_HEAD`/`BOOT_NOTICE_BODY`), visível na 1ª pintura e ANTES do aviso do
   `file://` (que o cobre por `file://`); o `main.ts` o tira (`removeBootNotice`) logo depois de o player montar o
   "Carregando…" dele, na mesma tarefa (sem pintura no meio). O `html`/`body` pretos também vêm do estilo embutido.
6. **codigo-02 (minor) — o "Versão nova do jogo — Atualizar" perdia o que o jogador fez no slide.** `version/recovery.ts`:
   o botão grava `game.save(autosaveSlot(capítulo), { current: true })` — o estado de AGORA (a compra da loja), não o
   instantâneo de entrada (o gancho é do runtime: `Game.save(slot, opts)`, aditivo). `VersionGameLike.save` ganhou o
   `opts` opcional.

### Decisões (com o motivo)

- **J02: abrir a versão baixada inteira** (o par dela) em vez de misturar o `build.json` novo com os pedaços velhos ou
  de baixar de novo sozinho (dados móveis — W7: o jogador escolhe quando baixar). A sonda só roda quando EXISTE um
  capítulo baixado de outro build (o caso raro); com internet nada muda (a versão nova, e o título avisa). Um save
  feito na versão nova e aberto na baixada passa pelas regras de conteúdo do `restoreSave` (com o J01, o slide que não
  existe na baixada vai ao último visto que existe).
- **J03 na página, não no service worker**: o `vite.config.ts` é do arquiteto (configs); a regra do SW (CacheFirst nos
  pedaços com hash, `networkTimeoutSeconds` nos de nome fixo) fica pedida — o contorno continua certo depois dela.
  3 s de prazo: o `project.json` do SUB (37 KB comprimido) chega em ~1,2 s no Slow 3G (400 ms, 60 KB/s); com cópia no
  cache e a rede mais lenta que isso, abre a cópia e a recuperação de versão (R1) acha a nova depois.
- **J09: um bloco HTML e não um `<script>`/CSS do bundle**: o CSS do bundle bloqueia a 1ª pintura até chegar (1,8 s
  no Slow 3G) — depois dele, o bloco aparece; o JavaScript (676 KB) é que demorava 12 s.

### Testes

- `test/w17.test.ts` (NOVO, 12, happy-dom): `gameDataFetch` (4: o padrão do nome com hash; pedaço com hash do cache
  SEM rede; nome fixo com a rede parada → o cache depois do prazo; rede a tempo / falha / sem cache / sem Cache API);
  J02 (2: v1 baixada → a v2 chega e o "SW" troca o par → com internet o título avisa; sem internet o título diz
  "versão baixada" e Continuar joga; Remover apaga as cópias); J03 no app (a abertura e o 1º slide com o fetch que
  nunca responde); J06 (`controllerchange` → "Capítulos"); J08 (3 pequenos prontos e a música grande faltando: 0, 0,
  1 % — não 25/50/75 %); J09 (2: o `index.html` e o `main.ts`); codigo-02 (o botão de verdade sobre o jogo de verdade
  → Continuar com Dinheiro 70 e a Espada). A/B contra o código de ANTES (`app.ts`, `offline.ts`, `recovery.ts`,
  `index.html`, `main.ts` pelo HEAD): **8 vermelhos**, 4 verdes (os testes do `netcache.ts`, módulo novo).
- `test/e2e-w17.test.ts` (NOVO, 3, Edge com o SERVICE WORKER de verdade, build de produção, Android emulado,
  toques): J06 + J02 (o SW chega 2,5 s depois do título → "Capítulos" sem recarregar; Baixar; jogar até o s2; o autor
  publica a B; online o título avisa e o `build.json` do cache já é o da B; `setOffline` → recarregar → "Sem
  internet: jogando a versão baixada" → Continuar → s2 → s3 em 0,7 s); J03 (cada `game/*.json` com 25 s: título
  4.053 ms, 1º slide 209 ms, s1 → s3 165 ms); J09 (o JS do player atrasado 4 s: aos 1 s, "Carregando…" visível; depois
  o bloco sai e o aviso do `file://` também). A/B (o player construído com os 4 arquivos do HEAD): **3 vermelhos**.
- Portão `player` (player + player-e2e no Edge; 23/10 ~13h40, 462 s, com os outros grupos da W17 trabalhando): **OK** —
  37 arquivos (36 + 1 pulado), 247 testes (241 + 6 pulados); typecheck e o prettier dos caminhos desta tarefa.

### Pedidos

1. **Arquiteto — `player/vite.config.ts` (configs)**: na `runtimeCaching`, ANTES da regra NetworkFirst, os pedaços
   com hash (imutáveis) em CacheFirst, e a NetworkFirst com prazo:
   ```ts
   {
     // W17 (J03): pedaços das seções com o hash no nome (`<seção>.<n>.<hash8>.json`): conteúdo imutável
     urlPattern: ({ url }) => /\/game\/chapters\/.+\.\d+\.[0-9a-f]{8}\.json$/.test(url.pathname),
     handler: 'CacheFirst',
     options: { cacheName: 'novelo-game-data' },
   },
   // a regra de hoje (json/css/scripts) ganha `networkTimeoutSeconds: 5` nas `options`
   ```
   Hoje o contorno da página (`netcache.ts`) já evita a espera para quem tem o capítulo baixado; a regra no SW tira
   também o pedido à rede dos pedaços imutáveis que o jogador visitou online (e o `scripts.test.ts`/`g7.test.ts` que
   leem o `vite.config.ts` continuam valendo: a regra dos scripts segue NetworkFirst no `novelo-game-data`).
2. **Arquiteto — `docs/`**: o "Baixar capítulo" do `docs/COMO_USAR.md` (se descrever o aviso) — o título agora avisa a
   versão nova do capítulo baixado e, sem internet, abre a versão baixada.

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

- **Pedido 1 (J03) APLICADO** — `vite.config.ts` (`runtimeCaching`): os pedaços com o hash do conteúdo no nome
  (`game/chapters/<cap>/<seção>.<n>.<hash8>.json`, o mesmo padrão do `HASHED_CHUNK_RE` de `src/netcache.ts`) em
  **CacheFirst** no `novelo-game-data`, ANTES da NetworkFirst; a NetworkFirst de dados ganhou `networkTimeoutSeconds:
5`. O contorno da página (`netcache.ts`) continua (é ele que serve o capítulo baixado com o SW ainda chegando).
  NOVO `test/w17-close.test.ts` (3: a ordem e o padrão da regra, o padrão só pega pedaços com hash, o prazo da
  NetworkFirst; os de `g7`/`scripts` que leem o `vite.config.ts` continuam verdes). No Edge (SW de verdade):
  `e2e-w17` + `e2e-network` 7/7. A/B: sem a regra, 2 de 3 vermelhos (o 3º é o controle do padrão).
- **Pedido 2 (docs) APLICADO** — `docs/COMO_USAR.md` §5 ("Jogar sem internet": o aviso da versão nova e a versão
  baixada sem internet).
- **Achado menor do verificador (J02)**: `.nvp-offline-stale` centrada (`align-self: center`, margem embaixo) — no
  Edge, Android 800×360: o aviso com o centro em 400 px, como o menu (antes 264 px; 16 px da borda de baixo, antes 8).
  O `e2e-w17.test.ts` (J06 + J02) ganhou a conferência da posição. A/B: sem as 2 linhas, vermelho (264 × 400).

## W18 — conserto do grupo player: 2ª caça a bugs pelo uso real (dono de player/runtime/render/modules nesta onda, 23/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W18 — conserto do grupo player". Achados (privado, com a evidência dos
verificadores): `local/.cache/w18/CONFIRM.{versoes,celular,malicioso,regressao}.json`; trabalho, A/B e as reproduções
no Edge com os sites de verdade: `local/.cache/w18/FIX/player/`. Os consertos do runtime (celular-01, a parte do
runtime do celular-03 e do MAL-02): `runtime/CONTRACT.md`, W18. Nenhuma linha de `packages/format`, do `vite.config.ts`
nem dos barris mudou; nenhum save, perfil ou nome de cache mudou.

### Feito (achado a achado)

1. **REG-01 (major) — toda republicação mandava baixar de novo o capítulo baixado, com um aviso falso.** O capítulo
   contava como "versão nova" quando o `builtAt` mudava — e todo `vnbobo build` muda o `builtAt`. Agora (`offline.ts`):
   - `adoptUnchangedDownloads`: com internet, na abertura (título e Capítulos esperam por ela — `app.ts`
     `adoptDownloads`, uma vez por build, fora da versão baixada), cada capítulo baixado de OUTRO build é replanejado no
     build ATUAL lendo os pedaços com hash SÓ do cache (pedaço que não está lá = conteúdo novo; pedaço de nome fixo, de
     site anterior à F7, também não adota) e as tabelas da rede; se toda a mídia/imagem/fonte e todo pedaço com hash do
     plano já estão no cache, o capítulo é ADOTADO: o `downloadChapter` traz só os de nome fixo (o par, as tabelas, o
     `fonts.css`, os scripts) e grava o registro e a cópia do par do build atual. Sem aviso, "Baixado", sem mídia;
   - mudou de verdade: o aviso do título diz a verdade — `OFFLINE_STALE_TEXT` "Há uma versão nova do jogo: baixe o
     capítulo de novo em Capítulos. Sem internet, abre a versão baixada." (o J02 da W17 faz isso);
   - o "Baixar de novo" PERGUNTA o que falta (`missingFromCache`: o que `reusableFromCache` já tem não conta; os de nome
     fixo contam sempre) — o tamanho lembrado (`rememberEstimate`, o do rótulo que baixa sem perguntar) continua o do
     capítulo inteiro;
   - o `downloadChapter` reaproveita do cache também os PEDAÇOS com hash (`reusableFromCache`; antes só a mídia).
     `HASHED_CHUNK_RE` mudou de casa para `offline.ts` (o `netcache.ts` reexporta, o mesmo padrão).
2. **VER-04 (minor) — download de antes da W17 (sem a cópia do par) e uma versão nova: sem internet, "ainda não foi
   baixada".** Esse download não tem como abrir sem internet (o par antigo não existe mais). Agora a frase diz a
   verdade: `staleDownloadInfo` separa os capítulos de outro build SEM a cópia do par (`unpinned`); o título mostra
   `OFFLINE_STALE_OLD_TEXT` ("O capítulo baixado é de uma versão anterior do jogo e não abre sem internet: baixe-o de
   novo em Capítulos.", com e sem internet) e a falha da abertura sem internet de um capítulo baixado noutra versão
   (`chapterOfStart`: o do slide que não entrou, do slide/save pedido) mostra `START_ERROR_OLD_DOWNLOAD_TEXT`. Com o
   conteúdo IGUAL o download antigo é adotado (item 1) e continua jogável sem internet.
3. **celular-02 (major) — o Voltar do Android em Capítulos não cancelava o "Baixar capítulo".** `leaveChapters` (o
   botão Voltar da tela e o `popstate` de Capítulos) cancela o download ("Download cancelado"). O download virou um
   TRABALHO do app (`offlineJob`, um por vez): saindo de Capítulos por "Começar"/"Continuar" ele segue, e a tela
   REABERTA mostra o progresso e o Cancelar dele (os mesmos botões passam para a linha nova; a pergunta do tamanho
   também).
4. **celular-03 (major) — o ❚❚ por cima da Mochila do HUD.** `placePauseButton` conta também os objetos com toque do
   HUD do capítulo na tela (`pausespot.ts` `hudRects(Game.hudView)` — todo objeto com interação, com ou sem `ui`); o
   menu rápido (`vn.ts`) também. No Edge (640×360, fixture `logic` e os `invtest`/`celtest` do verificador): o ❚❚ vai
   para `tl`, 0 % da Mochila coberto, o toque nela abre a mochila (antes `tr`, 27–53 % coberto, o toque pausava).
5. **celular-04 (minor) — Voltar do Android com a caixa "Digitar a senha" aberta.** `UiLayer.dialog(..., { back: true })`
   (a mensagem e a caixa de texto do slide) e `UiLayer.back()`: o Voltar fecha a caixa de cima como o Cancelar dela
   (a mensagem, como o OK) — sem a pausa por cima; o Voltar seguinte abre a pausa como sempre. `UiLayer.refocus()`: a
   pausa que fechou (Continuar) devolve o foco ao campo da caixa que ficou por baixo (o app saiu da frente com a caixa
   aberta), no mesmo toque — o teclado do celular volta. No Edge o ❚❚ fica POR BAIXO da caixa (o toque não o alcança).
6. **celular-05 (minor) — rolar as Configurações com o dedo na barra de volume mudava o volume.** `screens.ts` `range`:
   no TOQUE, o volume só muda quando o gesto é do deslizante — um toque parado ou um arrasto na horizontal
   (`RANGE_SLOP_PX` = 8); virou rolagem (`pointercancel`/arrasto vertical), o valor volta ao de antes e nada é gravado.
   Mouse e teclado como antes. No Edge (celtest 640×360): rolagem começando na barra → Música 100 (antes 20, gravado).
7. **celular-01 (major, lado do player)** — o fim do `startGame` confere `document.visibilityState`: escondido, pausa e
   grava (o runtime guarda a pausa pedida na janela do carregamento — `runtime/CONTRACT.md`, W18).
8. **MAL-02 (minor, lado do player)** — `savecode.ts`: `SAVE_TEXT_MAX_CHARS` (o maior código + folga) e
   `SAVE_TOO_BIG_TEXT`; `parseSaveText` recusa o texto acima do teto na hora (`SaveImportError` com o motivo NOVO
   `tooBig`) e traduz o "grande demais" do runtime; `importFile` recusa pelo `size` do arquivo SEM lê-lo.

### Decisões (com o motivo)

- **REG-01: adotar só com o CONTEÚDO provado igual** (nome com hash = conteúdo) e não "só o `builtAt` mudou" pelo
  `build.json`: uma correção num capítulo republica o jogo inteiro — os outros capítulos baixados continuam valendo, o
  mudado avisa. As tabelas (nome fixo) vêm da rede na conferência porque as imagens citadas nelas entram no plano.
  Custo da adoção: só os arquivos de nome fixo (dezenas de KB), uma vez por republicação.
- **A adoção só com internet** (`navigator.onLine`), e não na versão baixada (`playingPinned`): sem rede, o service
  worker devolveria do cache as tabelas antigas. Limite conhecido: com a rede "que não anda" (o SW responde do cache
  depois de 5 s), uma tabela mudada sem nenhum pedaço/mídia mudado pode ficar a antiga — raro, e a versão nova volta a
  ser lida na próxima visita.
- **VER-04: dizer a verdade, não abrir.** O par do download anterior à W17 não existe mais em lugar nenhum (o SW o
  trocou na visita online); a frase manda baixar de novo com internet.
- **celular-02: o Voltar cancela, e o download que segue (saiu por "Começar") aparece ao reabrir** — as duas
  alternativas do achado: o jogador entende o Voltar como "cancelar"; quem foi jogar deixa baixando e vê o progresso.
- **celular-04: só a mensagem e a caixa de texto fecham com o Voltar**; o cartão de desafio e o "slide não existe mais"
  (versão) não — neles o Voltar continua abrindo a pausa / não faz nada.

### Testes

- `test/w18.test.ts` (NOVO, 18, happy-dom): MAL-02 (3: a bomba de 68 KB colada pela interface; texto acima do teto;
  arquivo grande demais sem ler); celular-01 (2: a pausa na janela da tabela lenta e a conferência do fim do `start`);
  celular-02 (3: o Voltar do Android cancela; saiu por "Começar" e a tela reaberta mostra o progresso e o Cancelar;
  termina "Baixado" na linha reaberta); celular-03 (2: 640×360 com a Mochila do HUD; `hudRects`); celular-04 (2: o
  Voltar fecha a caixa sem a pausa; saiu do app com a caixa aberta → Continuar → o foco volta); celular-05 (2: arrasto
  vertical na barra não muda nem grava; toque parado e arrasto horizontal mudam); REG-01 (2: só o `builtAt` → nenhum
  aviso, "Baixado", 0 mídia/pedaço pela rede, sem internet joga; mudou → o aviso novo e "Baixar N KB"); VER-04 (2:
  título e falha sem internet; controle com o conteúdo igual). A/B contra o HEAD (os arquivos do player e do runtime
  pelo HEAD, `local/.cache/w18/FIX/player/ab-player*.txt`): **16 de 18 VERMELHOS** (os 2 verdes: `hudRects`, puro, e o
  controle do toque na barra).
- `test/e2e-w18.test.ts` (NOVO, 6, Edge, build de produção, Android emulado com toque; os 3 últimos com o SERVICE
  WORKER de verdade): celular-05 (rolagem pelo CDP começando na barra: 100 → 100, rolou 111 px; toque parado a 30 % →
  29); celular-03 (fixture `logic` 640×360: ❚❚ `tl`, 0 pt² sobre a Mochila, o toque nela abre o `jogo.s9`); celular-01
  (a tabela atrasada 2,5 s, o app escondido 0,3 s depois de "Novo jogo": `jogo.s1` entra pausado, 0 mídia tocando);
  celular-02 (Voltar do Android no "Baixando…": toast, 0 pedido de `game/` em 4 s, a tela reaberta oferece baixar);
  REG-01 (a mesma versão publicada de novo: 0 aviso, 0 mídia/pedaço pedido, "Baixado", sem internet Continuar → s2 →
  s3); VER-04 (sem as cópias do par, a versão B: os dois títulos e a falha dizem "versão anterior"). A/B (o player
  construído com os arquivos do HEAD): **6 de 6 VERMELHOS**.
- `test/g7.test.ts`: o caso "build novo = versão nova para baixar" passou a mudar a IMAGEM (só o `builtAt` agora é
  adotado — é o REG-01).
- Reproduções dos verificadores com os sites de verdade, construídos pelo `buildSite` com o player de agora
  (`local/.cache/w18/FIX/player/celular/ev-*.json`, `regressao/evid-*.json`): SUB Slow 3G escondido → `ep1.s260`
  pausado, 0 mídia, não avança (antes despausado, áudio tocando, s262/s263); SUB Voltar no download → toast, 0 pedido
  em 5 s (antes 98–109); celtest rolagem na barra → 100 (antes 20); invtest/celtest ❚❚ `tl` 0 % (antes `tr` 38/53/27 %);
  Salve republicado sem mudança → sem aviso, "Baixado", sem internet s258 → s259 → s261, 0 imagem quebrada; Salve com
  1 pedaço mudado → aviso verdadeiro, sem internet a versão baixada, "Baixar 60 KB" (antes "10,6 MB") e 60.977 bytes no
  fio depois do OK.
- Portão `player` (player + player-e2e no Edge; 23/10 19h14–19h46, 1.944 s, com os outros grupos da W18 rodando
  vitest/Edge): **OK** — 40 arquivos (39 + 1 pulado), 274 testes (268 + 6 pulados); typecheck e o Prettier dos caminhos
  desta tarefa. Consumidores: typecheck de `editor`, `cli`, `modules` e `render` ok.

### Pedidos

1. **Arquiteto — `docs/COMO_USAR.md` §5 ("Jogar sem internet")**: republicar sem mudar o capítulo não pede para baixar
   de novo (o capítulo baixado continua valendo); quando mudou, o título diz "Há uma versão nova do jogo: baixe o
   capítulo de novo em Capítulos. Sem internet, abre a versão baixada." e o "Baixar de novo" mostra só o que falta; o
   download feito antes da W17 não abre sem internet depois de uma versão nova ("O capítulo baixado é de uma versão
   anterior…"); o Voltar do Android em Capítulos cancela o download.
2. **Editor (opcional)** — `backpackPlace`: a Mochila do Inventário poderia nascer longe do canto do ❚❚ (cima à
   direita). Com o conserto do item 4 não é preciso (o ❚❚ sai de cima dela).

### Correção final (23/10/2026, 21h31–22h25 — verificação `needs_fixes`: 1 major + 4 minor, todos confirmados)

O verificador do conserto (`local/.cache/w18/FIX.player-verify.json`, privado). Evidência, A/B e os roteiros no Edge:
`local/.cache/w18/FIX/player-final/`.

1. **(major) `e2e-w17.test.ts` vermelho (J06 + J02).** Desde o REG-01 o aviso do título (`.nvp-offline-stale`) é
   ASSÍNCRONO de propósito: espera a conferência dos capítulos baixados (um capítulo de outro build com o mesmo
   conteúdo não ganha aviso). O teste lia o aviso logo que o título aparecia — uma corrida (o aviso chegava 18 ms
   depois). Agora o teste espera o aviso (`noticeText`: até 10 s; sem aviso, `''`), na leitura online e na sem internet.
   Do lado do app, o `staleNotice` só espera a conferência quando HÁ capítulo baixado de outro build (só o cache), e a
   conferência não vai mais à rede quando um pedaço mudou (item 3) — o aviso verdadeiro do J02 sai sem pedido nenhum.
   `e2e-w17` sozinho: **3 de 3 verdes** (`logs/e2e-w17-run{1,2,3}.log`).
2. **(minor) Tetos de relógio dos testes do MAL-02** (400/500 ms; 677 ms com a máquina cheia). Trocados por medidas de
   COMPORTAMENTO, com uma rede de segurança folgada (3 s) só contra travar: no runtime (`core-w18.test.ts`), o
   `Inflate` do fflate de verdade, contado (`vi.mock`): a recusa entrega entre 4 MiB e 4 MiB + 2 MiB inflados (antes da
   1ª rodada: o `inflateSync` inflava os 50/200 MB de uma vez) e 0 no código acima do teto; no player (`w18.test.ts`),
   o texto de 6 MB é feito FORA da medida e o `JSON.parse` não roda (espião). Contra o HEAD (sem o MAL-02) os testes
   reescritos continuam vermelhos: player 3 de 3, runtime 4 de 5 (o verde é o controle).
3. **(minor) A adoção (REG-01) custava rede e espera na internet lenta.** `offline.ts` `adoptUnchangedDownloads`:
   - antes de qualquer rede, `chunksAllCached`: os pedaços das seções do capítulo (e dos launchers) no build atual têm
     de estar TODOS no cache com o mesmo nome (hash) — senão o conteúdo mudou e fica o aviso, com **0 pedido**;
   - o plano sem o `HEAD` dos tamanhos (`planChapter(…, { probeSizes: false })`, opção aditiva — ninguém vê esses
     tamanhos na adoção; o SUB fazia 128 `HEAD`, um por fonte);
   - cada arquivo de nome fixo (o par, as tabelas, o `fonts.css`) vem da rede UMA vez por adoção (`fetchOnce`, com
     `cache: 'no-cache'`; o plano e o download liam as tabelas duas vezes);
   - o tamanho dos pedaços é o do cache (`content-length`, o mesmo que o download de antes contou).
     E `app.ts`: Capítulos mostra LOGO o estado do registro — o capítulo de outro build aparece "Baixado (N MB) ·
     conferindo se há versão nova…" com o Remover enquanto a conferência corre, e a linha é redesenhada quando ela
     termina ("Baixado para jogar sem internet" ou "Há uma versão nova…"). O Remover tocado no meio espera a conferência
     (senão ela regravaria o registro) e a linha fica em "Removendo…" até o fim.
     **Achado no caminho (mesmo arquivo, mesma soma do registro):** `downloadChapter` somava `bytes += await sizeOf(…)`
     com 4 downloads em paralelo — o `bytes` é lido ANTES do `await`, e as somas dos outros se perdiam (na fixture: 86 B
     registrados para 14.769 B baixados). O tamanho agora é lido antes de somar. Era parte do "51,4 → 57,1 MB" que o
     verificador viu (a adoção somava sem `await` e não perdia nada).
     Medido no Edge (build de produção pelo `buildSite`, SUB ep1 baixado no build A, B só com outro `builtAt` na mesma
     URL, Android 800×360, CPU 2×, Slow 3G pelo CDP — o roteiro `r01-slow` do verificador): a linha mostra "Baixado
     (51,4 MB) · conferindo…" em **1.639 ms** e "Baixado para jogar sem internet (51,4 MB)" em **2.150 ms** (1ª rodada:
     18.245 ms em "Jogar sem internet: …", e "57,1 MB"); **13 pedidos em `game/` (1 `HEAD`, o `reachable` da W17 — a
     hospedagem responde?)** contra 145 (128 `HEAD`); cada tabela 1 vez (antes 2); título sem aviso (`edge/ev/r01-slow-final.json`).
4. **(minor) O ❚❚ saía de cima da Mochila para cima do PLACAR do HUD.** Obstáculos de 2ª ORDEM (`pauseSpot(…, soft)`,
   `quickSpot(…, soft)`, parâmetros aditivos; `PauseSpot.covered`/`QuickSpot.covered` opcionais; o gancho
   `pauseSpot()` dos testes ganhou `covered?`): o que fica na tela SEM toque — o que o HUD do capítulo mostra
   (`controlspot.ts` NOVA `hudContentRects`: folhas visíveis agora que desenham algo — texto, preenchimento, contorno,
   imagem, vídeo, controle; não `hotspot` nem forma vazia) e, para o ❚❚, as caixas de fala e vagas do layout do slide
   (`quickObstacles`). Vence o 1º canto livre de TUDO; sem ele, o livre de alvos de toque que tapa menos do resto; sem
   esse, a regra de sempre. O menu rápido (`vn.ts`) usa o HUD como 2ª ordem também.
   **Decisão:** a caixa de fala entra na 2ª ordem do ❚❚ (o verificador pediu só o HUD) porque, só com o HUD, o celtest
   a 640×360 mandaria o ❚❚ para `bl`, por cima da caixa de fala (o placar em `tl`, a Mochila em `tr`). No Edge: celtest
   640×360 → ❚❚ `mr`, `blocked` 0, `covered` 0, o ☰ à esquerda dele; 360×640 (modo leitura) → `mr`, 0/0; invtest →
   `tl` como antes; tocar na Mochila abre a mochila em todos (0 % coberto; `edge/ev/v03-final.json`,
   `v03c-final.json`, `v03d-final.json`, `edge/shots/`). Varredura dos 3 jogos a 640×360 (`sweep/sweep.json`; sem HUD
   de capítulo nem layout): **3 de 4.335 slides** mudam de canto (SUB, uma caixa de fala no canto de cima à direita:
   `tr` → `tl`); o resto igual.
5. **(processo) A/B no worktree.** Desta vez o A/B foi num `git worktree` de `be2f7f2` em
   `local/.cache/w18/old-be2f7f2-pfinal` (os arquivos do grupo como estavam no início desta correção por cima, os
   `node_modules` por junção; junções desfeitas e worktree REMOVIDO no fim) — o repositório principal não foi tocado.

**Testes:** NOVO `test/w18-final.test.ts` (7, happy-dom): adoção sem `HEAD`, com cada arquivo de nome fixo uma vez,
sem mídia/pedaço/fonte e com o mesmo tamanho (e o registro do download = a soma dos arquivos); pedaço mudado = 0
pedido; Capítulos com o registro durante a conferência; Remover no meio; o ❚❚ fora do placar, da Mochila e da caixa
de fala (640×360); `hudContentRects`; `pauseSpot`/`quickSpot` com a 2ª ordem. **A/B no worktree:** com o código do
início desta correção, **7 de 7 VERMELHOS**; com o de agora, `w18-final` + `w18` 25/25 e `core-w18` 5/5 verdes
(`ab/ab-result.json`).

**Portão** `player` (player + player-e2e no Edge; typecheck e o Prettier dos caminhos desta correção): **OK** — 41
arquivos (40 + 1 pulado), 281 testes (275 + 6 pulados), 521 s. Consumidores: typecheck de `editor`, `cli`, `modules`,
`render` e `verify` ok. Privacidade: `tools/privacy` `scan` em cada arquivo desta correção — classe A bloqueando 0.

## W18 — fechamento (arquiteto de plantão; 23/10/2026)

O que os grupos pediram ao grupo player (ou ao arquiteto pelo player) e este plantão aplicou ou decidiu:

- **Docs (pedido 1 do conserto + o da correção final):** `docs/COMO_USAR.md` §5 ("Jogar sem internet"): republicar sem
  mudar o capítulo não pede baixar de novo (e o "Baixado (N MB) · conferindo se há versão nova…" por um instante na 1ª
  visita depois da republicação); o aviso novo do título e o "Baixar de novo" só com o que falta; o download de antes
  da W17 que não abre sem internet depois de uma versão nova (o texto do título); o Voltar do Android em Capítulos
  cancela o download.
- **Os 2 pedidos do grupo pipeline ao grupo player (ABERTOS no conserto e na correção final) — FEITOS aqui:** o ▶ da
  vaga `advance` num slide com minigame (runtime, `syncAdvanceSlots` — `runtime/CONTRACT.md`, W18 — fechamento; no
  Edge com o `celtest` 640×360: o ▶ some enquanto o minigame `tiro` roda) e o `replaceAll('{card}', …)` literal em
  `modules` deck/shop (`modules/CONTRACT.md`, W18 — fechamento).
- **Render (pedido 4 do grupo editor):** `text-indent:0` no `.nv-bu` e nas partes divididas — o player desenha o
  marcador na margem e o texto dividido (máquina de escrever) de um parágrafo com recuo no lugar (`render/CONTRACT.md`).
- **Não feito:** o pedido 2 do conserto (`backpackPlace` longe do ❚❚, opcional) — DESNECESSÁRIO (o ❚❚ já sai de cima da
  Mochila e do placar).

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote: ganchos `window.__vnbobo` (sem o antigo — só testes e roteiros os usam), variáveis CSS
`--vnbobo-touch-min`/`--vnbobo-ui-*`/`--vnbobo-letterbox` (internas ao CSS do player), marcador
`<!--vnbobo:head …-->`, o nome da PWA padrão e os textos. FICAM: o banco `novelo` e as chaves
`novelo:<projeto>:…` (saves, perfil, tamanho baixado), os caches `novelo-game-media`/`novelo-game-data`/
`novelo-offline`/`novelo-offline-pins` e as chaves `../__novelo-offline/…`, o registro `novelo-offline/1` e a
sentinela do histórico `{ novelo: true }`. Medido no Edge: o site VNbobo na mesma origem carrega TODOS os saves
feitos no site Novelo (`local/.cache/w19/RENAME/edge/saves.mjs`, 0 problema).

## W19 — conserto do grupo player: 3ª caça a bugs (dono de player/runtime/render/modules nesta onda, 24/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W19 — conserto do grupo player"; os consertos no motor estão em
`runtime/CONTRACT.md` (PPTX-01, PPTX-02, REG3-02, SES-01) e `render/CONTRACT.md` (PPTX-11), W19. Retomada: não havia
`FIX.player.json` nem trabalho parcial (`local/.cache/w19/FIX/` não existia; 09h20). Nenhum save, perfil, versão do
formato ou nome de cache mudou.

### Feito

- **REG3-02 (minor), lado do player — o toque segurado pelo "Só deixar avançar quando…" não explicava nada.** O
  runtime já esconde o ▶ enquanto a condição segura (`runtime/CONTRACT.md`, W19). O app agora consome o
  `GameEvent 'trigger'` com `kind: 'advance'` e `fired: false` que sai logo depois de um toque simples no palco (até
  `HELD_TAP_WINDOW_MS` = 800 ms — `lastStageTapAt`, gravado em `watchMissedTaps`): os poucos botões VISÍVEIS do slide
  (até `MISS_PULSE_MAX_TARGETS`) PULSAM (`.nvp-pulse`, o mesmo "é aqui" do toque que não acerta nada da W7 — NOVOS
  `pulseIfHeld` e `pulseTargets`, este extraído do `pulseIfMissed`). Num slide de fala (`tapAnywhere`) só os objetos
  `ui` recebem o toque, então só eles pulsam; o aviso que não veio de um toque (o tempo do Avançar acabou; o Auto) não
  pulsa; escolhas, labirinto e minigame ficam de fora. Sem botão no slide nada pulsa (o ▶ escondido já não promete).
- **PPTX-01, PPTX-02, SES-01** (motor): nada muda no app — o motor de áudio é criado uma vez por sessão (como antes) e
  o jogo esvazia o cache de sons dele ao sair para o título (`releaseSounds`).

### Testes

- NOVO `test/w19.test.ts` (2, happy-dom, fixture `minimal` com a fala `demo.s257` em "Só deixar avançar quando…
  money >= 999" e um botão `ui`): o toque no palco com a fala completa não avança e o botão `ui` PULSA (o que não é `ui`
  não); o botão libera e o toque avança sem pulsar; controle sem a condição (o toque avança, 0 pulso). **1 de 2
  vermelho** sem o `pulseIfHeld` (o verde é o controle).
- No Edge (build de PRODUÇÃO, Android 800×360 com toque; a cópia do projeto do confirmador — "Novela visual" com o
  slide 2 em `visited("cap1.s5")`; `local/.cache/w19/FIX/player/reg-check.mjs`): **antes** o ▶ (`layout:fala/4`)
  visível em 664,312 20×17 com a fala presa e 4 toques (2 nele, 2 no palco) sem efeito; **depois** o ▶ `hidden` na
  fala presa (os 4 toques continuam sem avançar, como pede a condição; o slide não tem botão, então nada pulsa).
- Portão `player` (player + player-e2e no Edge; 24/10 ~10h10, 470 s): **OK** — 42 arquivos (41 + 1 pulado), 283 testes
  (277 + 6 pulados); de novo no código final (a guarda da pausa no PPTX-02, só no runtime), 476 s, OK. A 1ª rodada caiu em `e2e-vn` (9 testes, "Target page, context or browser has been closed"): o Edge
  foi fechado POR FORA às 09h57 (a medida de controle do SES-01 que rodava ao mesmo tempo morreu igual); a 2ª, verde.

### Pedidos

- Ao arquiteto (`docs/COMO_USAR.md` §7.3 e FORMATO §5.9.3): o "Só deixar avançar quando…" esconde o ▶ e o toque
  segurado faz os botões do slide pulsarem — texto em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W19 — conserto do grupo
  player" (2 e 5).

## F8.S1 — extração mecânica do player (arquiteto da extração; 25–26/10/2026)

Plano: `docs/PLANO_F8.md` (F8.S1, §2.1 e §3) e `docs/F8_DESENHO.md` (§5). **Sem mudar comportamento**: nenhum teste de
antes foi editado; nenhum rótulo, ação `data-nv-action`, ordem, navegação, regra de CSS, save, perfil ou chave mudou. O
lado do motor (módulos de `runtime/src/{core,dom}`, ganchos do jogo) está em `runtime/CONTRACT.md`, "F8.S1". Evidência
e medidas (privadas): `local/.cache/f8a/S1.impl/`.

### Mapa da extração (um dono por arquivo — PLANO_F8 §3; depois do S1, gancho novo = pedido ao arquiteto de plantão)

| Arquivo (novo)                                  | O que mora nele (de onde veio)                                                                                                                         | Dono depois do S1         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------- |
| `title/title.ts` + `title.css`                  | `showTitle(host: TitleHost)` — o título nativo, a oferta de atualização e a linha da versão baixada (de `app.ts#showTitle`); `StartFrom`               | F8.04                     |
| `title/menus.ts`                                | gancho `onMenu(host: MenusHost, menu)` — os menus pedidos pelo jogo (de `app.ts#onMenu`); `MenusHost.capabilities`                                     | F8.04 (`quit`, `backlog`) |
| `chapters/chapters.ts` + `chapters.css`         | `showChapters(host: ChaptersHost)` e `profileCondition` (de `app.ts`; `app.ts` reexporta `profileCondition`)                                           | F8.09                     |
| `saves/slots.ts`                                | `showSlots` (de `PlayerScreens.slots`)                                                                                                                 | F8.06                     |
| `saves/code.ts`                                 | `showSaveCode`, `showPasteCode` (de `PlayerScreens.saveCode`/`pasteCode`)                                                                              | F8.06                     |
| `saves/file.ts`                                 | `pickSaveFile`, `importSaveFile` (de `PlayerScreens.pickSaveFile`/`importFile`)                                                                        | F8.06                     |
| `saves/import.ts`                               | `loadSlot`, `importSave` (com o "Guardar em qual slot?") (de `PlayerScreens`)                                                                          | F8.06                     |
| `saves/saves.css`                               | as regras de slots, código e erro (de `style.css`)                                                                                                     | F8.06                     |
| `settings/index.ts` + `settings.css`            | `showSettings` — a tela e a ORDEM dos itens (de `PlayerScreens.settings`)                                                                              | F8.07                     |
| `settings/controls.ts` (fora da lista do plano) | `toggleControl`, `rangeControl` (com o `RANGE_SLOP_PX` da W18), `selectControl` (de `PlayerScreens.toggle`/`range`/`select`)                           | F8.07                     |
| `settings/display.ts`                           | `speedSelect`, `vnSettings` (de `PlayerScreens`)                                                                                                       | F8.07                     |
| `settings/options.ts`                           | `storyModeToggle`, `reduceFlashesToggle` (de `PlayerScreens.settings`), `moduleOptionToggles` (de `app.ts`)                                            | F8.07                     |
| `settings/audio.ts`                             | `volumeRanges` — Música e Efeitos (de `PlayerScreens.settings`)                                                                                        | F8.08                     |
| `quickmenu.css`                                 | as cores/tamanhos do menu rápido (`.nvp-quickbtn`, `.nvp-quickmenu`), que moravam no `style.css` (o `quickmenu.ts` só tem posição em `style.left/top`) | F8.05                     |

Modificados: `app.ts` (delegações; o `shell` — um objeto só com o que as telas extraídas usam do app, `TitleHost &
MenusHost & ChaptersHost`, criado na 1ª vez; `PlayerDeps.host`), `screens.ts` (`PlayerScreens` com a MESMA API, que
delega; `readonly toggle`), `main.ts` (importa o CSS de cada módulo DEPOIS do `style.css`), `style.css` (base e
variáveis — dono depois do S1: F8.05). `app.ts` e `screens.ts` → arquiteto de plantão.

### Ganchos e aditivos (barril `src/index.ts` intacto)

| Gancho                                                              | Onde                                                                                                                                   | Hoje                                                                                                       | Para                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `onMenu(host, menu)`                                                | `title/menus.ts`; o app chama em todo `GameEvent 'menu'`                                                                               | `pause` → pausa nativa; `save`/`load` → slots; `settings`; `inventory` → aviso; `dev`; desconhecido → nada | F8.04                                  |
| `PlayerDeps.host?: GameHost` (`{ capabilities: HostCapabilities }`) | `app.ts`: vai para o jogo (`GameOptions.host` → `core/menu.ts#menuEffect`) e para os menus (`MenusHost.capabilities`) — o MESMO objeto | `{ capabilities: {} }` (o site)                                                                            | F8.04 (`quit`), F8.10 (pacote Windows) |

- `@vnbobo/player/screens` (`src/screens.ts`) reexporta `SaveImportError`, `encodeSaveCode`, `parseSaveText` de
  `savecode.ts` — aditivo. Motivo: o teste de antes `screens.test.ts` (não editável) confere que `screens.ts` alcança
  `savecode.ts` por import DIRETO (`./savecode.ts`); com as telas do save em `saves/**`, a reexportação mantém o grafo.

### Decisões (com o motivo)

- **Hospedeiro por interface** (`TitleHost`, `MenusHost`, `ChaptersHost`; `ScreensHost` para saves e
  Configurações): cada módulo recebe só o que usa do app, nunca o `PlayerApp` — o próximo dono vê o que pode tocar. O
  `shell` do app é criado na 1ª vez (o app já carregou o projeto) e lê o estado por funções (`project()`, `storage()`…),
  como o código de antes lia `this.*` na hora.
- **`settings/controls.ts`** (arquivo fora da lista do plano): o interruptor, o deslizante e a seleção são usados por
  todos os módulos das Configurações e por `PlayerScreens.range`/`select`/`toggle` (API pública); morando em
  `index.ts`, `audio.ts` (da F8.08) dependeria do arquivo da F8.07 inteiro.
- **CSS por módulo, importado depois da base**: cada regra MOVIDA mora num lugar só (teste). Mover muda a ordem da
  cascata entre regras de arquivos diferentes: dos 115 pares de regras que trocaram de ordem com propriedade em comum e
  a MESMA especificidade (`css-order2.mjs`, build de HEAD × depois), **0** têm as duas classes no mesmo elemento em
  algum lugar do player (`css-cooccur.mjs`); e o A/B no Edge (abaixo) deu estilo calculado igual em todas as telas.

### Medido (25–26/10/2026; Windows 11, Edge instalado; máquina com outras tarefas da onda 1 rodando)

| Arquivo      | Linhas antes (HEAD `bd4012c`) | Depois |
| ------------ | ----------------------------- | ------ |
| `app.ts`     | 2.481                         | 2.344  |
| `screens.ts` | 804                           | 333    |
| `style.css`  | 1.045                         | 847    |
| `main.ts`    | 47                            | 53     |

- **`git diff --stat` (player + runtime juntos):** removidas 1.257 linhas de código, acrescentadas 1.661 — das quais
  1.022 MOVIDAS iguais, 167 reescritas para o hospedeiro (`this.x` → `host.x()`), 93 declarações dos hospedeiros, 68
  fecha-chaves e 311 de cola (delegações, ligações, ganchos); comentários +566 (cabeçalho de dono e regras em cada
  arquivo novo). Tabela por arquivo: `runtime/CONTRACT.md`, "F8.S1", e `local/.cache/f8a/S1.impl/diffstat2.out.txt`.
- **Bundle do player** (build de produção; HEAD = player/runtime de `bd4012c` com as DEMAIS dependências da árvore,
  para isolar a extração — `bundle-head.mjs`): JS+CSS do app **216.596 → 218.047 B gzip (+0,67 %)**, 716.318 → 719.634
  B cru (+0,46 %); CSS cru IGUAL (13.995 B; gzip 3.387 → 3.390). Dentro do ± 1 %.
- **A/B das telas no Edge** (`screens-ab.mjs`; build de HEAD × build depois; fixtures SINTÉTICAS `minimal` e `vn`;
  Android 800×360 com toque e PC 1280×720; título, Configurações, Carregar, jogo, menu rápido e histórico (VN), pausa,
  Salvar e Configurações da pausa): **36 paradas — estilo calculado (43 propriedades) e caixa de TODO elemento `nvp-*`
  iguais em 36 de 36; pixels iguais em 35 de 36**; a outra (`minimal`, Android, Carregar): 1 pixel de 1.152.000, canal
  azul 145 × 146, dentro do texto "Importar arquivo" (suavização da letra; estilo e caixa iguais). 0 erro de página.

### Testes

- Os 98 arquivos de teste de antes de `player/test` e `runtime/test`: **hash igual antes e depois** (`git
hash-object`; conferido de novo em 26/10 02h40).
- NOVO `test/f8-s1.test.ts` (6, happy-dom): nenhum módulo extraído alcança o boot (`app`/`index`/`main`) e
  `screens.ts` alcança os de saves e Configurações; `PlayerScreens` com a MESMA API; o `main.ts` importa a base e
  DEPOIS o CSS de cada módulo; cada regra movida num lugar só; `onMenu` recebe as capacidades do hospedeiro e o jogo
  recebe o MESMO objeto (`menuEffect`); sem `host`, nenhuma capacidade no player e no jogo.
- e2e do Edge ANTES da extração (25/10 14h44, a árvore antes da 1ª edição do S1): player-e2e + runtime-e2e, 17
  arquivos (15 + 2 pulados), 88 testes (77 + 11 pulados), verdes — a base do "iguais antes e depois".
- Portão `player` (player + player-e2e no Edge): 1ª rodada (25/10 21h56–22h28, 1.936 s, máquina disputada) 1
  vermelho em `e2e-network` ("rede LENTA…": o aviso "imagens/fontes não ficaram prontas em 4000 ms" — o tempo do Edge
  sob carga; o arquivo sozinho às 22h29: 4 de 4 verdes). **2ª rodada (26/10 02h44–03h15, 1.854 s, outras tarefas
  rodando testes ao mesmo tempo): OK** — typecheck (1 configuração); **43 arquivos (42 + 1 pulado), 289 testes (283 + 6
  pulados)** = os 42 arquivos / 283 testes do portão da W19 + o `f8-s1` (1 arquivo, 6 testes); o Prettier dos caminhos
  desta tarefa.
- Portão `runtime`: ver `runtime/CONTRACT.md`, "F8.S1" (OK).
- **Portão GLOBAL** (26/10, 07h43–08h18, a árvore da onda 1 inteira): typecheck **OK (29 configurações)**; testes
  (`--maxWorkers=4`) **524 arquivos / 6.771 testes, 2 vermelhos FORA do S1** (`format/test/f6-close`, validadores sem
  `ENGINE_ACCEPT` nos arquivos da F8.03a em andamento; `editor/test/deploy-app`, 1 caso sob carga — sozinho, 9 de 9
  verdes); lint: 40 arquivos fora do padrão, todos da F8.03a, **0 nos caminhos do S1**. Detalhe:
  `runtime/CONTRACT.md`, "F8.S1".

### Privacidade (PLANO_F8, regra 2 e Anexo B)

- **Varredura** (`node tools/privacy/src/cli.ts scan <alvo>`, com a lista privada de fontes extras da F8.12 — 7 fontes)
  em cada caminho do S1 (player: `title`, `saves`, `settings`, `chapters`, `quickmenu.css`, `app.ts`, `screens.ts`,
  `main.ts`, `style.css`, `test/f8-s1.test.ts`; runtime: `src/core`, `src/dom`, os 2 testes novos; os 2 `CONTRACT.md`):
  **classe A bloqueando 0** em todos; classe B só na chamada de limpeza dos espiões do Vitest nos testes novos
  (identificador da API do Vitest parecido com um nome de VBA dos jogos importados) e numa linha de `core/modules.ts` que o S1 não tocou; as classes A
  "permitidas" são as de antes (lista de permitidos). Registro: `local/.cache/f8a/S1.impl/privacy-scan.log`.
- **Checagem de motivos:** a extração não criou exemplo nem roteiro; os testes novos usam só dados sintéticos (no
  player, a fixture `minimal` do formato com um botão de menu copiado do botão da própria fixture; no runtime, os
  projetos de `test/dom-support.ts`/`test/core-support.ts`; o A/B do Edge, as fixtures `minimal` e `vn`) — nenhuma
  mecânica, objeto, número ou forma de capítulo do jogo. Os comentários de dono citam só o que o PLANO_F8/F8_DESENHO já
  dizem.

### Pedidos

- Nenhum. A "janela do S0" (F8_DESENHO §1) não toca o player.

## F8.05 — tema do player por projeto (onda 2a; 26/10/2026)

**Estado: IMPLEMENTADO no que é da F8.05; FALTA 1 linha do arquiteto de plantão em `app.ts` (Pedido 1) para o tema
de um projeto valer sozinho.** Desenho: F8_DESENHO §5.2. Dono: `player/src/theme/**`, as variáveis de `style.css`,
`quickmenu.css`, `player/test/theme-*.test.ts` (+ `test/e2e-f8-theme.test.ts`, arquivo novo — ver Desvios).

### Feito

- `src/theme/vars.ts` — a TABELA das variáveis (`THEME_VARS`, 52): nome, valor padrão (= a cor de antes) e como o
  tema a deriva dos 8 tokens (`bg`, `surface`, `surfaceRaised`, `text`, `textMuted`, `accent`, `focus`, `danger`), do
  raio e das fontes; `themeCssVars(theme, { highContrast })` devolve o valor FINAL de cada uma. 9 ficam fixas com
  qualquer tema (`themed: null`: cursor de toque, brilho do alvo, sombras, painel dev, fundo da lupa — legibilidade
  no meio do jogo).
- `style.css` / `quickmenu.css` — TODA cor passou para `var(--vnbobo-…)`; os valores moram só no `:root` (na ordem da
  tabela). Regras SÓ do tema no fim do `style.css`, sob `.nvp-themed`: painel com a superfície e o raio, fontes de
  título/leitura, `textMuted` no texto secundário, `accent-color` (caixa de marcar e deslizante nativos), campo de
  texto; e o CONTORNO das 3 cores fixas em folhas de outras tarefas (Pedido 3) e de 2 cores do próprio `style.css` que
  testes de outro dono ainda pedem LITERAIS (o fundo das telas abertas com a pausa, 0,94, e o véu da pausa sobreposta,
  0,5 — Pedido 5): sem tema elas ficam como estão; com tema, uma regra `.nvp-themed.nvp-root …` as troca pela variável.
- `src/theme/apply.ts` — `applyPlayerTheme(root, theme, { imageUrl, highContrast })` → `{ update, vars, dispose }`:
  põe as variáveis no `style` do `#app` + a classe `nvp-themed`; sem tema não toca em nada; imagens do tema numa
  folha `<style data-vnbobo-theme>` própria (painel em 9 fatias, botão por estado — normal/hover/focus/pressed/
  disabled —, moldura do slot, ícone por `data-nv-action` com nome `[a-z0-9-]`; URL escapada; imagem sem arquivo
  publicado = ignorada, vale a cor); `update` troca o tema (versão nova) ou o "Alto contraste" (paleta
  `colors.contrast`); `dispose` tira tudo (não mexe em `--nvp-side`).
- `src/theme/contrast.ts` — o script de contraste: `themeContrastReport(theme)` mede TODOS os pares das duas paletas
  com a `contrastRatio` do formato (regra 8): os 6 do formato (`text`/`textMuted` × `bg`/`surface`/`surfaceRaised`,
  os do aviso `theme.lowContrast`) + `onAccent/accent` (o texto do botão principal — `onAccentColor` escolhe `text` ou
  `bg`, o de maior contraste) + `danger` sobre painel e fundo (≥ 4,5:1) + o anel de foco (≥ 3:1, WCAG 1.4.11).
- `src/theme/example.ts` — `EXAMPLE_THEME`, sintético (cores inventadas, fontes livres Nunito/Chewy/Gelasio).

### Decisões (com o motivo)

- **O JS escreve o valor final de TODAS as variáveis, não só dos tokens:** uma derivada no `:root` (`--a: var(--b)`)
  é resolvida no `:root`; trocar `--b` no `#app` não chegaria a ela. Por isso a derivação (alfa etc.) mora na tabela.
- **Sem tema, o CSS é literalmente o de antes** (cada `var()` cai no mesmo valor; as regras novas só casam com
  `.nvp-themed`; a única linha nova fora delas, `color: var(--vnbobo-on-accent)` no botão principal, vale `#fff` = a
  cor herdada de antes) — medido pixel a pixel abaixo.
- **Véus e fundos com o tema:** os mesmos papéis de antes com um alfa maior (`bg` 0,88 nas telas, 0,96 no histórico
  e na pausa) — com o tema, o painel tem superfície opaca e o contraste medido é o do par texto/superfície.

### Medido (26/10/2026; Windows 11, Edge instalado, build de produção do player; máquina com as outras tarefas da onda 2a rodando)

- **Antes/depois, 10 telas** (toque para jogar, título, configurações, carregar, capítulos, menu rápido, histórico,
  pausa, salvar, código do save; Android emulado 800×360 ×2, toques reais; jogo sintético = fixture `vn` + um 2º
  capítulo): build com o CSS do HEAD × build com o CSS novo, SEM tema: **0 pixel diferente em 9 telas**; no código do
  save, 38.878–44.992 px (3,4–3,9 %, 2 rodadas — a 2ª com o CSS final) TODOS dentro da linha da data e do
  texto do código (caixa x 261–1334, y 208–393 — a hora e o
  código mudam a cada gravação; a moldura da caixa, x 240/1360, igual). Com o tema de exemplo: 99,4–99,9 % dos pixels
  mudam nas 9 telas de painel e 9,4 % no menu rápido (só os botões dele; o palco do jogo não é do tema).
- **0 cor fixa restante:** `theme-css.test.ts` (busca no CSS: fora do `:root`, só as 2 literais do Pedido 5 em `style.css` e 0 em `quickmenu.css`;
  `#hex`, `rgb/hsl/…()`, `white/black`) e, no Edge, `e2e-f8-theme.test.ts` lê a cor COMPUTADA de texto, fundo,
  bordas e contorno de cada elemento visível das 10 telas com o tema ligado: **0 cor que não venha de uma variável do
  tema** (a caixa de marcar e o deslizante são pintura nativa, coloridos pelo `accent-color`; a cor do falante no
  histórico é conteúdo do jogo). Tirar o tema volta ao print de antes, byte a byte, nas 10.
- **Contraste do tema de exemplo:** 22 pares, todos passam; menor par de texto 7,07:1 (`danger/surface`); menor
  `text`/`textMuted` 7,89:1 (`textMuted/surfaceRaised`); botão principal 8,57:1; foco 9,58:1. Tema com `textMuted` e
  `danger` escuros: o relatório aponta os 5 pares e o validador do formato dá 3 avisos `theme.lowContrast` (as mesmas
  razões — teste).
- **Fontes da Microsoft:** a folha publicada do player não cita nenhuma família da Microsoft e o build não traz arquivo
  de fonte (teste no Edge); o tema só nomeia famílias (a integridade já avisa `theme.font` fora de `@vnbobo/fonts`).

### Testes

`theme-css.test.ts` (4), `theme-apply.test.ts` (8, happy-dom), `theme-contrast.test.ts` (3), `e2e-f8-theme.test.ts`
(2, Edge).

**Portão (28/10, `npm run gate -- player --paths <os da F8.05>`, com 9 tarefas em paralelo, 1905 s):** prettier dos
meus arquivos OK; os 4 arquivos de teste da F8.05 verdes (os 3 unitários de novo isolados: 15/15); 47 de 50 arquivos
passam (317 testes). O portão sai FALHOU por 3 pontos FORA dos arquivos da F8.05: (a) typecheck em
`test/saves-f8.test.ts` l. 265 (`Promise<boolean>` → `boolean`, F8.06); (b) `e2e-system.test.ts` "telas com lista em
celular deitado" espera 14 botões e acha 21 (o "Apagar" por slot da F8.06; a asserção é do plantão); (c)
`e2e-audio.test.ts` (tempo da música no carry, `0 > 0,3`) com a máquina carregada — áudio, nada de CSS.

### Correção final (28/10, depois da verificação)

- **Texto herdado com a cor do tema (bloqueante, CONFIRMADO):** a cor e a fonte da interface eram resolvidas no
  `body` (valor do `:root`) e herdadas; o tema põe as variáveis no `#app`, então títulos, rótulos das Configurações,
  nomes dos capítulos e falas do Histórico ficavam `#fff` em qualquer tema (some no tema claro). Agora `#app,
.nvp-root { color: var(--vnbobo-ui-fg); font-family: var(--vnbobo-font-ui) }` — sem tema é o mesmo valor de antes
  (nenhum pixel muda); com tema a herança parte do `#app`. Prova por mutação: sem essa regra o e2e novo acusa 25
  textos com a mesma cor nos dois temas (todas as 11 telas, menos o menu rápido) e os mesmos 25 com contraste < 3:1 no
  tema claro; com a regra, 0 e 0.
- **Teste de cor fixa que não testava o texto (CONFIRMADO):** a sonda usava TODAS as variáveis com tema, inclusive
  raio e fontes; inválidas como cor, caíam no `#fff` herdado e o branco entrava como "do tema". Agora só as variáveis
  cujo valor padrão é uma cor. E o e2e roda DOIS temas de cores todas diferentes (o de exemplo, escuro, e um CLARO
  sintético no próprio teste): cada texto da interface tem de mudar de cor entre eles e, no claro, ter ≥ 3:1 contra o
  fundo efetivo (1º ancestral com fundo de alfa ≥ 0,9; sobre o jogo, sem fundo opaco, fica de fora).
- **Diálogo de confirmação translúcido (CONFIRMADO):** contorno no `style.css` (o `saves.css` é da F8.06):
  `.nvp-root .nvp-confirm-box { background: var(--vnbobo-screen-opaque) }` — opaco com e sem tema (`#000` sem tema;
  `bg` com tema). O diálogo (Apagar slot) entrou no e2e: **11 telas**.
- **`applyPlayerTheme` não chamado (CONFIRMADO, NÃO corrigido aqui):** `app.ts` é do arquiteto de plantão (matriz
  §3); continua o Pedido 1. Até lá o e2e aplica o tema como o gancho aplicará.
- **Portão (28/10, `npm run gate -- player --paths <os da F8.05>`):** typecheck ok; prettier dos meus arquivos ok;
  48/50 arquivos verdes (1 pulado), 318 testes passam; `e2e-f8-theme` verde (2/2, 75 s isolado) e os 3 unitários
  15/15. ÚNICA falha: `e2e-system` (14 × 21 botões, o "Apagar" por slot da F8.06; asserção do plantão) — não é
  arquivo da F8.05 (Pedido 6). O `CONTRACT.md` sai do `--paths` (as linhas que o prettier acusa são de seções
  antigas; o arquivo é do plantão).

### Desvios

- `test/e2e-f8-theme.test.ts` não casa com `theme-*.test.ts` da matriz: o projeto `player-e2e` só roda `e2e-*` (um
  arquivo por vez, depois dos outros). Arquivo NOVO, de ninguém mais; segue o padrão `e2e-f8-*` das outras tarefas.
- O critério "um tema sintético muda todas as telas" foi medido aplicando o tema como o gancho do app aplicará (as
  variáveis de `themeCssVars` + a classe no `#app`), porque a chamada em `app.ts` é do plantão (Pedido 1).

### Pedidos

1. **APLICADO** (plantão, fechamento da 2a — o handle fica em `PlayerApp.theme`; teste `test/e2e-f8-oncall-theme`).
   **Arquiteto de plantão (`app.ts`) — ligar o tema** (o resto já está pronto e testado): em `load()`, logo depois de
   `this.resolver = versionedAssetResolver(…)`:
   `const theme = applyPlayerTheme(this.root, this.project.player.theme, { imageUrl: (id) => this.manifest.images[id] ? this.resolver.imageUrl({ asset: id }) : undefined }); this.cleanups.push(() => theme.dispose());`
   e, no `this.version.listen(…)` (versão nova publicada), `theme.update(p.player.theme)`. Guardar o handle para a
   F8.07 (Pedido 2). Import: `./theme/index.ts`.
2. **F8.07 (onda 2b) — "Alto contraste":** chamar `theme.update(project.player.theme, { highContrast })` ao abrir e
   ao mudar a preferência (sem paleta `contrast` no tema, vale a normal).
3. **Donos das folhas com cor fixa** (contorno já ativo sob `.nvp-themed`; quando trocarem, a linha sai da lista do
   `theme-css.test.ts`): F8.06 — `saves/saves.css` `.nvp-error` `color: #ffb4a8` → `var(--vnbobo-danger)` (e o
   diálogo de confirmação novo usando `.nvp-screen`/`.nvp-panel`/`.nvp-btn` e `--vnbobo-danger` no botão de apagar);
   F8.09 — `chapters/chapters.css` `.nvp-chapter` borda → `var(--vnbobo-divider)`; dono de `version/**` —
   `version.css` `.nvp-version-pill .nvp-btn` fundo → `var(--vnbobo-hint-bg)`. Nenhum muda pixel sem tema.
4. **Build (dono de `assets/src/{build,fonts}.ts`):** publicar as IMAGENS do tema (`playerSettingsAssetIds` do formato
   — hoje o build só publica as dos slides/layouts; sem isso `imageUrl` acha `undefined` e o tema fica só nas cores) e
   as FAMÍLIAS de `theme.fonts` que existem em `@vnbobo/fonts` no `fonts.css` (hoje só as das substituições; sem isso
   a família do tema cai na fonte do sistema — medido: o título do tema de exemplo saiu em `system-ui`).
5. **Dono de `test/player.test.ts` e `test/w7.test.ts` (arquiteto de plantão):** as asserções de TEXTO do CSS
   `background: rgba(0, 0, 0, 0.5)` (véu da pausa sobreposta, `player.test.ts` ~l. 329) e `background: rgba(0, 0, 0,
0.94)` (telas com a pausa aberta, `w7.test.ts` ~l. 149) passam a aceitar `var(--vnbobo-veil)` /
   `var(--vnbobo-screen-paused)` com o valor do `:root` conferido (o computado no Edge não muda: `e2e-system` l. 298
   continua verde). Feito isso, a F8.05 (ou o plantão) troca as 2 linhas por `var()`, apaga as 2 regras de contorno e
   a lista `pinned` de `theme-css.test.ts` vira `[]`.
6. **Arquiteto de plantão / F8.06 — `e2e-system.test.ts`** ("telas com lista em celular deitado"): a contagem de
   botões passa a contar o "Apagar" por slot ocupado (espera 14, acha 21). E a F8.06, ao mexer no `saves.css`, pôr
   fundo opaco na `.nvp-confirm-box` (aí o contorno do `style.css` sai).

## F8.06 — Saves completos (onda 2a; 26/10/2026)

Desenho: F8_DESENHO §5.3. Arquivos: `src/saves/{slots,confirm,wire}.ts` (`confirm.ts` e `wire.ts` novos),
`src/saves/saves.css`, `src/quickmenu.ts`, `src/assets.ts` (só `thumbUrl`), `test/saves-f8.test.ts`,
`test/e2e-f8-saves.test.ts`. Runtime, assets e CLI: as seções "F8.06" dos respectivos `CONTRACT.md`.

### Feito

- **Páginas de slots** (`SLOTS_PER_PAGE` = 12; "‹ Anterior"/"Próxima ›", `page-prev`/`page-next`, "Página N de M"); até
  12 slots a tela é a de antes. `slotList`: no Carregar também aparecem os saves de slots manuais ALÉM de
  `player.saveSlots` (o projeto diminuiu o número) — carregáveis.
- **Apagar** (`delete-<slot>`, todo slot ocupado, inclusive rápido e automáticos) e **sobrescrever** (Salvar num slot
  ocupado) SÓ com confirmação. O "Guardar em qual slot?" do save importado NÃO ganhou 2º diálogo: a própria tela já é a
  confirmação ("o save escolhido será substituído", com Voltar) — e o `g7.test` continua igual.
- **Diálogo de confirmação** (`saves/confirm.ts`, `confirmDialog(doc, parent, spec, { returnFocus })`):
  `role="alertdialog"`, `aria-modal`, título/mensagem ligados; foco inicial em "Voltar"; Tab/Shift+Tab presos nos dois
  botões; Esc cancela (não chega ao jogo); toque fora = Voltar; o foco volta ao controle de origem (ou ao equivalente
  da tela refeita); a tela de origem fechar = "não". Voltar do Android com o diálogo aberto fecha SÓ o diálogo.
  Exportado para a F8.04 (o "Novo jogo" com progresso).
- **Miniatura** no slot: `<img class="nvp-slot-thumb" alt="">` com a variante pequena (`assets.ts#thumbUrl` sobre
  `BuildManifest.thumbs`); sem variante ou arquivo que não carrega = sem miniatura (nunca a imagem grande).
- **Revisita** (`Game.replayState().active`): no Salvar todos os slots desabilitados, com "Revisita: o jogo não grava
  agora."; a gravação rápida também recusa.
- **Ligação num ponto só** (`saves/wire.ts`, `attachSaves(deps)` → `{ wiring, afterLoad(save), dispose() }`): teclas
  F5/F9 (`quickSaveActionFor` do runtime; configuráveis em `input.bindings.quickSave`/`quickLoad`; só com o jogo na tela
  — `canQuick`; `preventDefault` para o F5 não recarregar; nunca num campo de texto), "💾 Gravar rápido"/"⟲ Carregar
  rápido" no menu rápido (o 2º desabilitado sem gravação rápida no índice), `thumbUrl` para as telas e o histórico
  reconstruído (`afterLoad`: `historyBacklog` do runtime sobre o `SaveData.history`, posto com `Backlog.prepend`; não
  põe nada se o leitor foi limpo no meio — `Backlog.epoch`). As telas acham a ligação pelo documento
  (`savesWiring(doc)`); sem ela tudo funciona como antes, sem miniatura e sem os itens rápidos.
- CSS novo só com variáveis do tema (`--vnbobo-radius`, `-btn-border`, `-veil-solid`, `-screen-paused`, `-ui-fg`,
  `-danger`): a varredura de cor fixa da F8.05 não ganha linha.

### Decisões (com o motivo)

- **Registro por documento** em vez de campos novos no `ScreensHost`/`QuickMenuActions`: `screens.ts`, `app.ts` e
  `vn.ts` não são da F8.06; com o registro, a ligação inteira é UMA chamada no `app.ts` (pedido 1).
- **Teclas fora do pipeline de ações do runtime**: as `DEFAULT_BINDINGS` (`core/config.ts`) são do plantão e o F5
  precisa de `preventDefault` mesmo quando o runtime não conhece a ação; a regra "uma tecla = uma ação" vale
  (`quickSaveActionFor` recusa a tecla que é de outra ação do projeto ou padrão).
- O foco depois de apagar no Carregar vai ao "Voltar" (o slot vazio fica desabilitado).

### Medido (26/10/2026; Windows 11, Edge headless, build de produção; máquina com as outras tarefas da onda 2a)

| O quê                                                                                                      | Valor                                                                    |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `Game.save` no Edge, IndexedDB real, 30 gravações (`e2e-f8-saves`)                                         | p50 1,7 ms, p95 23,4 ms (a cauda é do IndexedDB com a máquina disputada) |
| custo novo por gravação: a miniatura (`saveThumbAsset`, slide de 60 objetos, Node, mediana de 3 × 100 mil) | 0,16 µs; o índice é um `Map.set` — o resto da gravação é o de antes      |
| e2e no Edge (teclado, páginas, apagar, fechar/reabrir o navegador com o mesmo perfil)                      | verde                                                                    |

### Testes

- `test/saves-f8.test.ts` (happy-dom, 13): páginas (24 = 2 × 12), slots além de `saveSlots`, sobrescrever/apagar com o
  diálogo por teclado (foco, Tab, Esc, retorno do foco), Voltar do Android, miniatura e a falta dela, revisita, F5/F9
  (com `preventDefault`), pausado/campo de texto, menu rápido, histórico depois de carregar (as 4 falas anteriores, na
  ordem, com o nome).
- `test/e2e-f8-saves.test.ts` (Edge): site de verdade do `buildSite` (24 slots, fundo de ruído 1920×1080) — o fluxo só
  por teclado e o fechar/reabrir o navegador; o 2º caso (F5/F9, `<img>` com 320 px de largura natural, ≤ 30 KB) roda
  quando o `app.ts` chamar `attachSaves` (`it.skipIf`).

### Desvios

- Gravação rápida, miniatura no slot e histórico ao carregar estão PRONTOS e testados com a ligação feita como o app a
  fará (`saves-f8.test.ts`), mas no player publicado só aparecem depois do pedido 1 (o `app.ts` não é da F8.06).
- `git checkout -- src/saves/import.ts` foi usado UMA vez para desfazer a minha própria edição desse arquivo (o 2º
  diálogo do importar) — nenhum arquivo de outro dono foi tocado.

### Pedidos

| Para                                                                                   | Pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Situação                                                                                                            |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| arquiteto de plantão (`app.ts`)                                                        | ligar os saves. No boot, depois do `createGame`: `const saves = attachSaves({ doc: this.doc, project: this.project, game: () => this.game, storage: this.storage, loadSave: (s) => <o mesmo do ScreensHost.loadSave>, thumbUrl: (a) => thumbUrl(this.resolver.manifest, this.gameBase, a), resolved: (id) => source.resolved(id), backlog: () => this.vn?.backlog ?? null, toast: (t) => this.ui.toast(t), canQuick: () => this.screen === 'game' && !!this.game && !this.game.paused && !this.subScreen })` e `this.cleanups.push(() => saves.dispose())`. No `startGame`, depois do `await game.start(from)` com `from.save`: `void saves.afterLoad(from.save)`. Imports: `attachSaves` de `./saves/wire.ts`, `thumbUrl` de `./assets.ts`. O 2º caso do `e2e-f8-saves` passa a rodar sozinho | **APLICADO** (plantão, fechamento da 2a — `e2e-f8-saves` 2/2 sem pulo; o rápido fica na última página com 24 slots) |
| F8.05                                                                                  | `saves.css` `.nvp-error { color: #ffb4a8 }` → `var(--vnbobo-danger)`: troco quando a linha sair da lista do `theme-css.test` (ou a F8.05 troca as duas juntas)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | **APLICADO** (plantão, fechamento da 2a: as duas trocas juntas; o contorno do `style.css` saiu)                     |
| F8.04                                                                                  | o "Novo jogo" com progresso usa `confirmDialog` (`saves/confirm.ts`); o `hasSave()` já responde pelo índice (`SaveStore.hasSave`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | aviso                                                                                                               |
| arquiteto de plantão (`test/e2e-system.test.ts`, "telas com lista em celular deitado") | `expect(m.buttons.length).toBe(14)` → `toBe(21)`: cada linha ocupada ganhou o "Apagar" (slot + Código + Apagar = 3 × 7). Conferido numa cópia temporária com 21 (já apagada): o resto do teste (≥ 44 px, a lista rola com o dedo, "Voltar" à vista em 800×360 e 568×320) passa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | **APLICADO** (plantão, fechamento da 2a)                                                                            |

### Reconferência (28/10/2026)

- `saves-f8.test.ts`: tirada uma linha de espera morta (`until(async () => false)`) que quebrava o typecheck do pacote.
- Portões com `--paths` dos meus arquivos: runtime OK (537 testes), cli OK (313), player: typecheck e Prettier OK,
  `saves-f8` 13/13, `e2e-f8-saves` 1 verde + 1 pulado (espera o pedido 1); vermelhos de fora: `e2e-system` (o pedido
  acima) e `e2e-real` `?still=` (tempo com dados reais e a máquina disputada: 2.950 ms > 2.000 ms, não toca saves).
  assets: `thumb-f8` verde; os 2 de `build.test.ts` (outro dono) estouram 5 s no portão e passam sozinhos (4/4).

### Correção final (28/10/2026, apontamentos do verificador)

- Corrigidos (arquivos da F8.06): teto de 30 KB garantido e altura limitada, paridade com `setImage`, `visibleWhen`
  avaliável e fallback de variante exato — detalhes nas seções F8.06 de `assets/CONTRACT.md` e `runtime/CONTRACT.md`.
- **Não corrigidos aqui, por propriedade (CLAUDE.md regra 6; PLANO_F8 §3)**: o blocker (gravação/carga rápida,
  miniatura no slot e histórico no player publicado) depende do pedido 1 acima (`app.ts`, do plantão); a recusa na
  revisita depende do pedido do `game-runtime.ts` (runtime/CONTRACT, major); o `e2e-system` 14→21 é o pedido acima; o
  import relativo da CLI espera o barril (assets/CONTRACT). O código do lado da F8.06 está pronto e testado; com os
  pedidos aplicados, o 2º caso do `e2e-f8-saves` roda sem skip (critérios "miniatura por e2e" e "carga rápida restaura
  slide, variáveis e música" só fecham aí).

## F8.08 — Volume geral e estado vazio honesto (onda 2b; 28/10/2026)

Dono: `player/src/settings/audio.ts`, `runtime/src/dom/audio.ts` (sem mudança — o motor já tinha mestre × canal desde a
T10) e os testes de áudio da F8 (`player/test/settings-f8-audio.test.ts`, `player/test/e2e-f8-audio.test.ts`).

### Feito

- `settings/audio.ts`: "Volume geral" (`PlayerPrefs.volume.master`, `data-nv-action="volume-master"`) antes de "Música"
  e "Efeitos"; o `app.ts#applyVolumes` já levava `master` ao `setMasterVolume` — nada a mudar no app para o geral.
- `projectAudioChannels(project)` (puro, só `tracks` + `assets`, porque as seções não estão no `project.json`): `music` =
  há faixa OU há mídia de áudio/vídeo fora das faixas (a mídia de slide cai na Música com `loop`/≥ 30 s —
  `GameRuntime.mediaChannel`, só se sabe no slide); `sfx` = há mídia de áudio/vídeo fora das faixas. Sem nenhum asset
  de áudio/vídeo = estado vazio: o aviso `NO_AUDIO_TEXT` ("Este jogo não tem áudio nesta versão", `<p role="note"
data-nv-action="audio-empty" class="nvp-text">`) e NENHUM deslizante (nem o geral). Sem campo novo no formato.
- O host diz os canais pelo gancho opcional `audioChannels()` (`AudioSettingsHost extends ScreensHost`, declarado em
  `audio.ts` porque `screens.ts` não é meu). Host sem o gancho (o `app.ts` de hoje, a prévia do editor) = Música e
  Efeitos sempre + o Volume geral.

### Decisões (com o motivo)

- **Gancho em vez de ler `host.project` direto:** o `ScreensHost` já tem `project`, mas ligar o estado vazio direto
  quebraria testes de outros donos que esperam `volume-music` na fixture `minimal`/`logic` (sem áudio): `g7.test`,
  `w18.test` (2×) e `e2e-w18`. O gancho deixa o plantão ligar junto com o ajuste desses testes (pedido 1).
- **Projeto só com som fora de faixa mostra Música e Efeitos:** a mídia de slide pode cair em qualquer canal; esconder
  a Música deixaria um volume que ainda age sem controle na tela (desonesto ao contrário).
- **Projeto com faixa e sem nenhum outro áudio:** geral + Música (os Efeitos somem — nada toca neles).

### Medido (28/10/2026; Windows 11, Edge headless, build de PRODUÇÃO com o gancho montado por um plugin do Vite no

próprio teste, Android emulado 800×360, autoplay real; portas 6020–6021; máquina com outras 7 tarefas)

- Faixas sintéticas de 1 s (BGM, mídia em `loop`, mídia sem `loop`, `sound`); geral 50 / música 80 / efeitos 40 →
  Web Audio: mestre 0,5 (ligado ao destino), canal da voz da BGM 0,8, canal da fonte do `sound` 0,4 (canais
  distintos); elemento da mídia em loop 0,40 (= 0,5 × 0,8), sem loop 0,20 (= 0,5 × 0,4). Ao vivo (pausa nativa →
  Configurações → geral 100): mestre 1, mídias 0,8 / 0,4. Recarregar: a tela mostra 100/80/40 e o motor nasce com
  mestre 1, música 0,8, efeitos 0,4. Linhas dos deslizantes com 44 px de altura. 0 erro no console, 0 exceção.
- Projeto sem faixas (fixture `minimal`): 0 `[data-nv-action^="volume-"]`, o aviso presente (`role="note"`), Novo jogo
  sem erro: console 0 erro/0 aviso, 0 exceção (captura privada em `local/.cache/f8c/F8.08.impl/`).
- Projetos antigos tocam igual: `e2e-audio` (BGM, carry, pausa) e `e2e-w18` (barra da Música, toque/rolagem) verdes no
  build SEM o gancho; perfil sem `volume` → mestre/música/efeitos = 1 (teste).

### Testes

- `settings-f8-audio.test.ts` (happy-dom, 7): tabela de `projectAudioChannels`; tela sem gancho / com gancho / vazia;
  o deslizante grava `master/music/sfx` e chama `applyVolumes`; no app de verdade (gancho montado no host das telas)
  os ganhos do motor (Web Audio falso que guarda os nós) e a persistência num 2º app sobre o mesmo armazenamento;
  perfil de antes; projeto sem faixas com 0 `console.error`.
- `e2e-f8-audio.test.ts` (Edge, 2): os números acima.

### Desvios

- O estado vazio só aparece no player publicado depois do pedido 1 (o `app.ts` é do plantão); até lá o código e os
  testes provam a parte da F8.08 com o gancho montado localmente (happy-dom e build de produção do e2e).
- **Limite aceito (verificação, 28/10):** uma ação `sound` pode apontar para o MESMO asset de uma faixa
  (`SoundAction.asset` é qualquer `AssetId`). Se esse for o único áudio fora das faixas, `projectAudioChannels` diz
  `sfx = false` e os Efeitos somem, mas esse som toca no canal dos efeitos sem controle na tela. O conserto de verdade
  precisa ler as ações das seções (fora do `project.json`); fica para quando o host tiver as seções (contorno do
  jogador: o Volume geral ainda age sobre ele).
- **Correção final (28/10):** o `param()` do Web Audio falso em `settings-f8-audio.test.ts` tinha a anotação
  `{ value: number } & Record<string, () => void>` (TS2322 no typecheck do pacote); agora é o tipo explícito dos 4
  membros.

### Pedidos

1. **Plantão — ligar o gancho** (`player/src/app.ts`, objeto do `PlayerScreens` em `get screens()`): logo depois de
   `applyVolumes: () => this.applyVolumes(),` acrescentar `audioChannels: () => projectAudioChannels(this.project),`
   (import de `./settings/audio.ts`); em `player/src/screens.ts`, declarar no `ScreensHost` o opcional
   `audioChannels?(): AudioChannels` (tipo de `./settings/audio.ts`; aí o `AudioSettingsHost` pode virar alias). No
   MESMO portão, os testes que hoje esperam a barra da Música num projeto SEM áudio precisam de uma faixa sintética no
   projeto deles (ou passam a esperar o aviso): `player/test/g7.test.ts` (~l. 790), `player/test/w18.test.ts`
   (~l. 449 e 467) e `player/test/e2e-w18.test.ts` (fixture `logic`, celular-05). O `screens.test.ts` monta o próprio
   host (sem o gancho) e não muda. Depois de ligado, o plugin do `e2e-f8-audio` não faz nada (ele confere
   `audioChannels` no `app.ts`).

## F8.09 — Revisita segura e capítulos sem spoiler, a parte do player (onda 2b; 28/10/2026)

Dono: `src/chapters/**`, `test/e2e-f8-revisit*.test.ts` (PLANO_F8 §3); a linha do `chapters.css` no `test/theme-css`.
A parte do runtime (a `RevisitSession`, `at`/`set`, a volta a quem abriu, PE04) está no `runtime/CONTRACT.md` (F8.09).

### Feito

- **Sem spoiler** (`chapters.ts`): capítulo bloqueado mostra `Chapter.lockedTitle` ou "Capítulo N" (N = posição na
  lista de história), sempre com " (bloqueado)" — nunca o título (`lockedChapterLabel`, exportada).
- **Revisitar** (`chapters.ts`): com uma partida gravada (`storage.latest()`) E o jogo sabendo revisitar
  (`ChaptersHost.canReplay?()`, opcional — ligado pelo app junto com os ganchos do runtime), o botão do capítulo vira
  "Revisitar" e pede `startChapter` `mode: 'replay'` (nada gravado, Continuar intacto); sem partida ou sem a ligação, o
  "Começar" de sempre (`chapterStartMode`, exportada). Sem a ligação, o player é IGUAL ao de antes.
- **Salvar desabilitado com aviso na revisita**: já feito pela F8.06 (`saves/slots.ts` lê `Game.replayState()`;
  "Revisita: o jogo não grava agora."); passa a valer de verdade quando o runtime liga a sessão.
- **Tema**: `chapters.css` `.nvp-chapter` borda → `var(--vnbobo-divider)` (pedido 3 da F8.05); a linha saiu do
  `test/theme-css` (lista esperada = `[]`).

### Medido (28/10/2026; Edge instalado, player de PRODUÇÃO pelo `buildSite`, Android emulado 800×360 com toques; porta

6031 da faixa 6030–6039)

- `e2e-f8-revisit` (1): a lista nativa num projeto sintético com 2 capítulos bloqueados (um com `lockedTitle`) — o
  título de NENHUM bloqueado no DOM do player (`body.outerHTML`, texto e atributos); títulos = `[…, "Capítulo
misterioso (bloqueado)", "Capítulo 3 (bloqueado)", "Livre"]`; menor botão ≥ 44 px; 0 erro de página.
- `e2e-f8-revisit` (2) — revisitar até o fim pelo Capítulos e o Continuar igual, Salvar desabilitado com o aviso:
  **pulado até a ligação** (`revisit.intercept(` no `game-runtime.ts` e `canReplay` no `app.ts`); a mesma sequência está
  provada no runtime (`runtime/test/dom-f8-revisit`, ganchos montados no teste).
- `e2e-f8-revisit-chapters` (4, happy-dom): regras puras; bloqueado sem o título no DOM; "Revisitar" → `replay` só com
  partida + ligação; senão "Começar" → `start`.
- Achado: a `<meta name="description">` do site lista os títulos de todos os capítulos (pedido 4 do runtime F8.09).
- Portão do pacote: ver o resultado no relatório da tarefa (o `tsconfig.json` acusa só `test/settings-f8-audio.test.ts`,
  da F8.08 em paralelo; o `theme-css` acusa as cores fixas novas de `settings/settings.css` `.nvp-idle-hint`, da F8.07 em
  paralelo — a minha linha saiu).

### Pedidos (ao arquiteto de plantão — `app.ts`; ligar junto com os ganchos do runtime)

1. No host da tela de capítulos (`this.shell`, ~l. 2008): `canReplay: () => true` (o runtime com a `RevisitSession`
   ligada). Sem ele, "Começar" como antes.
2. `startGame(from)` e o `StartFrom` (`title/title.ts`, F8.04) aceitarem `chapter.mode: 'replay'` (hoje a tela passa
   com `as 'start'`; o valor chega igual ao runtime). Ver o pedido 2 do runtime F8.09.
3. **À F8.07** (dona de `settings/settings.css`): `.nvp-idle-hint` `color`/`text-shadow` fixos fazem o `theme-css`
   falhar (troque pela variável do tema ou registre a regra `.nvp-themed`, como pede o teste).

### Privacidade (Anexo B)

Termos inventados dos testes (`Segredo Zeta Qx`, `Outro Segredo Wy`, `Titulo Oculto Qv`, `Capítulo misterioso`,
`Lacrado Kz`, `nunca_zq`, `nunca_qv`, `revisita-f809`, `cap4`) contados nos arquivos de texto do jogo grande por script
que só imprime contagens: **0** cada. "Mistério" (1ª escolha) tinha contagem > 0 e foi trocado. Checagem de motivos: os
testes usam só a mecânica genérica (capítulo bloqueado por flag que nunca liga, capítulo que termina no 1º toque,
variável `n`/`seen`) — nenhum objeto, número ou forma de capítulo do jogo.

## F8.15 — Conteúdo sensível e avisos de conteúdo, a parte do player (onda 2b; 28/10/2026)

Dono: `src/warnings/**` (novo: `warnings.ts`, `warnings.css`), `test/warnings-f8.test.ts`,
`test/e2e-f8-sensitive.test.ts`. Desenho: F8_DESENHO §5.6. A troca da imagem é do runtime (`core/sensitive.ts`, seção
F8.15 do CONTRACT do runtime).

### Feito

- `attachContentWarnings({ doc, game, layer, project, profile, persistProfile, note? })` → `{ onGameEvent, open,
chapter, shownCount, holding, close, dispose }`. Alimentado pelos eventos do jogo: `slide` num capítulo com `Chapter.contentWarning`,
  com `PlayerPrefs.contentWarnings` ligada (ausente = ligada) e fora de `PlayerProfile.warningsSeen` → abre a caixa;
  `halt` → fecha SEM marcar (aparece de novo na próxima entrada).
- A caixa: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` ("Aviso de conteúdo") e `aria-describedby` (o
  texto do capítulo), FUNDO OPACO (a cena não aparece por trás), foco no "Continuar"; "Não mostrar avisos" desliga a
  preferência. Os dois marcam o capítulo em `warningsSeen` (sem repetição) e gravam o perfil. Botões `.nvp-btn` (≥ 44
  px, foco visível do style.css), cores do tema.
- **A caixa SEGURA o jogo** (correção final, achado do verificador): ao abrir, `game().pause()` — timeline, avanço por
  tempo (`afterMs`), minigame, áudio e mídia congelam no runtime; o Auto/pular do player param no evento `pause`; o
  `canQuick` dos saves (`!game.paused`) já recusa o F5/F9. Sai no Continuar/Esc/"Não mostrar avisos" com `resume()` (a
  pausa do player, aberta por baixo, fecha junto). No evento `pause` aberto a caixa volta a ser a ÚLTIMA da camada (por
  cima da tela da pausa) e o foco volta ao Continuar. Pausa fechada por fora com a caixa aberta (Voltar do Android) =
  pausa de novo; `halt` fecha sem retomar; uma pausa que já estava aberta antes da caixa não é dela (não retoma).
- Teclado com a caixa aberta: NENHUM `keydown` chega ao jogo (captura na janela; Enter/Espaço do botão continuam —
  ação padrão); Esc = Continuar; Tab/Shift+Tab presos na caixa. Toque na caixa não chega ao palco. `dispose()` tira a
  caixa e o ouvinte.
- Auxiliares puros para as Configurações (F8.07): `contentWarningsOn(prefs)`, `setContentWarnings(profile, on)`,
  `warningPending(chapter, profile)`, `markWarningSeen(profile, id)`; `WARNING_ACTIONS` (`warning-continue`,
  `warning-disable`).

### Decisões (com o motivo)

- **Módulo desacoplado, alimentado por eventos** (`slide`/`halt`): o `app.ts` é do plantão; a ligação é um bloco de 10
  linhas (pedido 1) e o teste a monta sem o app.
- **Mostrado no 1º `slide` do capítulo, com fundo opaco e o jogo congelado pela pausa PÚBLICA do runtime**
  (`Game.pause/resume`): não há gancho "antes de entrar" nem um "segurar sem a pausa visual"; a pausa é a trava que já
  congela tudo (timeline, `afterMs`, minigame, áudio, Auto do player) e já é testada, e a tela dela fica coberta pelo
  fundo opaco. Custo: num capítulo com `pauseSlide` a sobreposição de pausa monta por baixo (invisível; um som dela, se
  houver, toca) — o pedido 2 (opcional) troca isso por um `hold` sem tela.
- **Visto = qualquer saída pelos botões/Esc** (inclusive "Não mostrar avisos"); a saída para o título não conta.
- **`warningsSeen` vale para todas as partidas e revisitas** (é do perfil, como pede o desenho).

### Medido (28/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO; Android emulado 800×360 com toques reais; portas 6040/6041; máquina com as outras 7 tarefas rodando)

Os ganchos do app e do runtime ainda não estão ligados: o `e2e-f8-sensitive` faz uma build própria com um plugin do
Vite que aplica no código da build EXATAMENTE a ligação dos pedidos (sem editar arquivos; o relatório lista as 4
trocas aplicadas) e uma 2ª build SEM o plugin (o "hoje"). Projeto sintético (fixture `minimal` + `cap1` com aviso e 5
imagens sensíveis em 2 slides — 3 com `alt`, 2 sem, 2 em grupo —, 1 imagem comum, a caixa de fala; `cap2` com outro
aviso); 9 PNGs gerados com ruído e degradê.

- Aviso na 1ª entrada do `cap1`: 1 caixa, `role="dialog"`, `aria-modal="true"`, rótulo e descrição certos, foco em
  `warning-continue`, fundo `rgb(0, 0, 0)` (opaco), botões 103×44 e 170×44 px; toque no fundo não avança o jogo;
  Continuar por toque → `warningsSeen = ['cap1']`; o 2º slide do capítulo: sem caixa; recarregar a página (perfil do
  IndexedDB) e voltar ao `cap1`: sem caixa (revisita depois de visto).
- Desligada = hoje: diferença de pixels entre a build ligada (opção desligada) e a build de hoje = **[0, 0]** nos 2
  slides; 5 imagens sensíveis visíveis.
- Ligada (flag do perfil): **0** `<img>` sensível visível (`checkVisibility` + caixa > 0) nos 2 slides; 3 `alt`
  visíveis; a imagem comum visível; caixas (`getBoundingClientRect`) de todos os objetos e `innerText` do slide IGUAIS
  aos da desligada; registro do jogo: 5 mensagens "conteúdo sensível", 5 objetos distintos.
- Teclado (1280×720): Tab → "Não mostrar avisos", Tab → "Continuar" (preso); Espaço fecha sem mudar de slide; no
  `cap2`, Esc fecha sem abrir a pausa; `warningsSeen = ['cap1','cap2']`; outro perfil: Enter em "Não mostrar avisos" →
  `prefs.contentWarnings = false` e o `cap2` não avisa. 0 erro de página/console.
- Duração do e2e: ~67 s (2 builds de produção + 2 testes). Prints e `report.json` em `local/.cache/f8c/e2e-f8-sensitive/`
  (privado).
- `warnings-f8` (happy-dom, 9 testes): regras puras; 1× por capítulo; caixa única com vários `slide`; não reaparece;
  visto vale para outra montagem com o mesmo perfil; "Não mostrar avisos"; desligado nas Configurações; teclado (Tab
  preso, Esc, 0 `keydown` no jogo com a caixa aberta, volta depois); toque não chega ao palco; `halt` não marca;
  `dispose`.
- Correção final (trava do jogo): `warnings-f8` agora 13 testes — jogo falso (pausa ao abrir, retoma nos 3 caminhos,
  pausa alheia não retomada, re-pausa após fechamento por fora, `halt` não retoma, foco volta ao Continuar) e o player
  DE VERDADE (happy-dom, módulo ligado como no pedido 1): 1º slide com `afterMs: 150` → depois de 2 s com a caixa
  aberta continua no 1º slide, `paused = true`, a caixa é a última `.nvp-screen` e tem o foco; Continuar → avança, a
  pausa do player some (0 `.nvp-screen`); Auto ligado com `autoDelayMs: 30` → 1,5 s parado; Esc → avança. Inversão:
  sem a trava os 2 testes do player falham (`c.s2` em vez de `c.s1`). No Edge (`e2e-f8-sensitive`, 2/2, ~52 s): com a
  caixa aberta `game.paused = true`; depois do Continuar `false` e 0 `.nvp-screen`; o resto das medições acima igual
  (pixel [0, 0], 0 sensível visível).

### Desvios

- O controle "Avisos de conteúdo" e a opção "Reduzir conteúdo sensível" nas Configurações são da F8.07
  (`settings/**`): ficam com os auxiliares acima (pedido 3). No e2e a opção sensível é ligada pela flag do perfil.

### Pedidos (ao arquiteto de plantão — `app.ts`; ligar com o pedido 1 do runtime)

1. Ligar o módulo logo depois de `this.game.on((e) => this.onGameEvent(e));` no `boot`:
   ```ts
   const warnings = attachContentWarnings({
     doc: this.doc,
     game: () => this.game,
     layer: this.ui.el,
     project: () => this.project,
     profile: () => this.profile,
     persistProfile: () => this.persistProfile(),
     note: (l, m) => this.note(l, m),
   });
   this.cleanups.push(() => warnings.dispose());
   this.game.on((e) => warnings.onGameEvent(e));
   ```
   (exatamente o que o plugin do `e2e-f8-sensitive` aplica; com a ligação feita, o plugin não mexe). `game` é
   OBRIGATÓRIO (a trava do jogo com a caixa aberta).
2. (Opcional, runtime) um `Game.hold(on)` que congele como a pausa SEM emitir `menu`/`pause` (sem a tela da pausa nem a
   sobreposição do `pauseSlide` por baixo da caixa). A trava em si já está feita com `pause/resume`.
3. F8.07 (Configurações): um interruptor "Avisos de conteúdo" com `contentWarningsOn`/`setContentWarnings` e a opção do
   jogo de `role: 'sensitive'` como as outras `GameOption` (flag de perfil).

### Privacidade (Anexo B)

- `node tools/privacy/src/cli.ts tree`: classe A bloqueando 0; 0 ocorrência nos meus arquivos.
- Busca manual (só contagens, script fora do repositório): o 1º rascunho tinha um ID de opção e um objeto que existem
  no jogo de teste — trocados; os termos finais dos testes = 0 nos arquivos do jogo. Checagem de motivos: nenhuma
  mecânica, objeto, número ou forma de capítulo do jogo.

## F8.04 — Título desenhado e saída (onda 2b; 28/10/2026)

Dono: `src/title/**`, `test/e2e-f8-title*.test.ts` (PLANO_F8 §3); NOVOS também `test/title-f8.test.ts` (happy-dom) e
`test/f8-title-fixture.ts` (o título desenhado SINTÉTICO dos dois). Desenho: F8_DESENHO §5.1. A parte do runtime
(fim do capítulo, `hasSave()`, dependência, menus, `quitlessSlide`): `runtime/CONTRACT.md`, F8.04.

### Feito

- **Título desenhado** (`title/title.ts`): com `Project.titleSlide` (existente no projeto — `titleSlideOf`), `showTitle`
  entra no slide do título (`startGame({ slide })`) e NUNCA desenha o nativo. Todo caminho que leva ao título passa por
  ele (abertura, "Sair para o título" da pausa, `halt 'title'` do fim do capítulo, Voltar de Capítulos/Carregar, erro
  de abertura). `titleSlide` que não existe = o nativo (o validador já acusa). Sem `titleSlide`: o nativo de antes.
- **Teclado no título desenhado** (`attachTitleKeys`, captura na janela, uma vez por documento, só com o jogo NO slide
  do título, sem pausa e sem tela do player por cima): **Tab/Shift+Tab** = ↓/↑ nas escolhas do slide (o Enter ativa —
  o runtime; o Continuar desabilitado é pulado pelo runtime); **Esc** não faz nada (não abre a pausa sobre o título).
- **"Sair" no título nativo** só com `capabilities.quit` (o pacote Windows, F8.10): no site nada muda.
- **Menus** (`title/menus.ts`): `backlog` abre o Histórico (`showBacklog`, as falas por `MenusHost.backlogEntries` —
  pedido 1) e, ao fechar, retoma o MESMO slide; `quit` chama `capabilities.quit` (sem a capacidade: registra e retoma;
  falhou: avisa "Não foi possível fechar o jogo." e retoma). Carregar/Salvar abertos do título desenhado: se o índice de
  saves mudou lá dentro, o título entra de novo ao voltar — o Continuar (`enabledWhen: "hasSave()"`) reflete o índice
  sem recarregar (contorno do pedido 3 do runtime).
- `TitleHost` ganhou `capabilities` e `requireGame`; `MenusHost` ganhou `ui`, `project`, `storage`, `showTitle` e os
  opcionais `backlogEntries?`/`note?` — o `shell` do `app.ts` JÁ fornece todos os obrigatórios (nenhuma linha no
  `app.ts`).

### Decisões (com o motivo)

- O título desenhado é um SLIDE do jogo (o `startAt` mantém o estado da partida em memória; o `launcher` não grava
  automático): o Continuar é a ação `load latest` do autor e o "fora do foco" é a regra de escolhas do runtime
  (`choiceEnabled`), não uma tela do player.
- O nativo fica IGUAL a hoje sem `titleSlide` (Continuar some sem save, como os testes antigos prendem): o critério
  "Continuar desabilitado e fora do foco" é do título DESENHADO (§5.1).
- "Novo jogo com progresso pede confirmação" NÃO foi feito: no título desenhado o `newGame` é ação do jogo (precisa de
  gancho no `game-runtime.ts` — pedido 4 do runtime); no nativo mudaria o "projeto sem `titleSlide` igual a hoje" (e os
  e2e antigos que clicam Novo jogo com save). Fora do "Pronto quando".

### Medido (28/10/2026; Windows 11, Edge headless, build de PRODUÇÃO pelo `buildSite`; máquina com as outras 7 tarefas)

- `e2e-f8-title` (2 testes, ~2,3 s de jogo; porta 6001 — a 6000 o Chromium recusa, `ERR_UNSAFE_PORT`):
  - Edge 800×360, teclado e mouse: 0 montagem do título nativo (observador desde o 1º script) em abertura → jogo →
    "Sair para o título" → Carregar → fim do capítulo; Continuar `aria-disabled` e NUNCA selecionado em 9 teclas
    (Tab ×5, Shift+Tab, ↓, ↑ ×2) — Novo jogo, Carregar, Histórico e Sair alcançados; clique no Continuar desabilitado:
    nada; Esc: nenhuma pausa; Histórico abre e volta ao mesmo slide, jogo andando; Tab até Novo jogo + Enter começa;
    gravar + "Sair para o título" → Continuar habilitado e selecionado sem recarregar; Carregar › apagar todos › Voltar →
    desabilitado; 0 erro de página.
  - Android emulado 800×360 (toques reais): 0 nativo; botões do título com 48 px (≥ 44); toque no Continuar
    desabilitado: nada; toque em Novo jogo começa.
  - "O Sair some no site": pulado até o pedido 1 do runtime (o teste confere sozinho quando o `game-runtime.ts` contiver
    `quitlessSlide(`); a regra está provada no runtime (`dom-f8-title`, gancho montado localmente).
- `title-f8` (happy-dom, app de verdade + hospedeiro falso): 9 testes.

### Testes

`test/title-f8.test.ts` (9), `test/e2e-f8-title.test.ts` (2, Edge), `test/f8-title-fixture.ts` (apoio).

### Privacidade

- `node tools/privacy/src/cli.ts scan <arquivo>` (com as 7 fontes extras da lista privada) em cada arquivo da tarefa
  (player, runtime e editor): classe A bloqueando 0, classe B 0.
- Checagem de motivos: o título sintético usa rótulos genéricos de menu (Continuar, Novo jogo, Carregar, Histórico,
  Sair), cores sólidas, a fonte livre Arimo, capítulos `menu`/`cap1`; a fala do teste do Histórico é "ANA: Oi.". Nenhuma
  mecânica, objeto, número ou forma de capítulo do jogo de teste.

### Pedidos (ao arquiteto de plantão — `player/src/app.ts`)

| #   | Pedido                                                                                                                                                                                                                | Por quê / prova da minha parte                                                                                                                                                                        |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | No `shell` (`PlayerApp.shell`): `backlogEntries: () => this.vn?.backlog.entries() ?? []` e `note: (level, m) => this.note(level, m)`                                                                                  | sem a linha, o botão `menu: 'backlog'` abre o Histórico VAZIO ("Nenhuma fala ainda nesta sessão"). Prova: `title-f8` monta o gancho no hospedeiro falso (a fala aparece; fechar retoma o mesmo slide) |
| 2   | (runtime, ver `runtime/CONTRACT.md` F8.04, pedidos 1–4) `quitlessSlide` no `loadResolved`; `hasSave` na `LogicSession`; reavaliar a tela ao retomar de um menu; confirmar `newGame` com progresso no título desenhado | —                                                                                                                                                                                                     |

### Correção final (verificação da F8.04, 28/10/2026)

Achado do verificador conferido: `src/app.ts` tem 0 ocorrências de `backlogEntries`, então no app real o
`menu: 'backlog'` abre o Histórico VAZIO (fechar volta ao mesmo slide, sem pausar). É o pedido 1 acima (do plantão,
`app.ts`); a parte da F8.04 está provada no `title-f8` com o gancho montado no hospedeiro falso. O "Sair" que ainda
aparece no site é o pedido 1 do runtime (`quitlessSlide` no `loadResolved`). Nada a mudar em `src/title/**`.

---

## F8.07 — Leitura, intensidade, teclado e acessibilidade, a parte do player (onda 2b; 28/10/2026)

Dono: `player/src/settings/**` (menos `audio.ts`), `player/src/{vn,vnreader,backlog,reading}.ts` (tocado: `vn.ts`),
`player/test/*f8-reading*.test.ts`. Desenho: F8_DESENHO §5.4. Runtime e render: seções F8.07 dos `CONTRACT.md` deles.

### Feito

- **Configurações** (`settings/index.ts`): grupo "Leitura e acessibilidade" — "Opacidade da caixa de fala" (deslizante
  de `minBoxOpacityOf(player)` a 100 %), "Tela cheia" (onde houver a API), "Alto contraste", "Reduzir movimento",
  "Reduzir tremores", "Vibração nos tremores" (só com `navigator.vibrate` e toque — nada no PC) — e "Ajuste fino do
  tamanho" (texto CONTÍNUO, 100–200 %, ao lado dos 3 níveis de antes). As opções PRÓPRIAS do jogo (`player.options[]`)
  por grupo, gravando a FLAG DE PERFIL `id` (`gameOptionToggles`). Cada mudança grava NA HORA e avisa
  (`PREFS_EVENT` no `document`). Foco: o 1º controle ao abrir; o controle de origem ao fechar. `rangeControl` aceita
  outra faixa (`bounds`).
- **`settings/prefs.ts`** (novo): `PREFS_EVENT`/`announcePrefs`/`onPrefsChange`; `applyRootPrefs` ("Reduzir movimento"
  → `data-nv-motion="reduced"` na raiz: o render monta o Filtro do Slide sem granulação animada e o CSS para a já
  montada); `bindHighContrast(doc, prefs, handle, theme)` — o "Alto contraste" das telas nativas pelo HANDLE do tema
  (`ThemeHandle.update(theme, { highContrast })`); `attachFullscreenPref` — a tela cheia GRAVADA a cada entrada/saída
  (a saída só depois de `FULLSCREEN_OFF_GRACE_MS`: fechar a aba/o navegador também tira a tela cheia) e reaplicada no
  1º clique/tecla depois de abrir; `gameOptionValue`/`seedGameOptions` (o `default` das opções).
- **`vn.ts`:** o ritmo do Auto (`autoStop`: o Auto não avança dali — o toque segue, o Auto continua ligado; o Pular para
  com o motivo "momento de peso"; `autoHoldMs` soma à espera — `AutoSample.holdMs`); o ▶ discreto (`IDLE_HINT_CLASS`)
  depois de `player.idleHintMs` num passo sem fala que espera o toque/clique (some a cada gesto); o teclado da
  apresentação comum (espaço/→/PageDown = `Game.tap()`, ←/PageUp = o "voltar fala"; nunca com uma tela por cima, nem
  com o foco num controle); liga `applyRootPrefs`, `attachFullscreenPref` e a vibração (`attachShakeVibration`).
  `VnState` ganhou `idleHint` e `fullscreenPending`.

### Decisões (com o motivo)

- "Auto PARA no `autoStop`" = não avança daquele slide, mas continua LIGADO (o jogador toca e o Auto segue nos
  próximos): é o "momento de peso" do FORMATO §5.1 sem obrigar a religar.
- Tamanho contínuo AO LADO dos 3 níveis (não no lugar): a caixa `text-size` é usada pelos e2e do editor e do player.
- A comunicação Configurações → app é um EVENTO (`PREFS_EVENT`), não um campo novo no `ScreensHost`: o app (plantão)
  só ouve; nada nas telas depende dele.
- Vibração só aparece com toque (`pointer: coarse`) + `navigator.vibrate`: o Edge do PC tem a função, mas não vibra.

### Medido (28/10/2026; Windows 11, Edge headless, build de PRODUÇÃO do player, 800×360, perfil persistente, portas da faixa 6010–6019; 3 rodadas seguidas verdes, máquina com as outras tarefas da onda rodando)

| Critério                                                                        | Medido (mediana de 3)                                                                                             |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| cada preferência persiste depois de recarregar                                  | opacidade 60 %, alto contraste, reduzir movimento e tremores: iguais depois do `goto` (e a raiz `data-nv-motion`) |
| opacidade nunca abaixo do mínimo do projeto (0,6)                               | 60 setas ← pelo teclado → `60`                                                                                    |
| alto contraste: fala sobre a caixa ≥ 7:1, fundo branco                          | caixa `#000000` opaca, texto `#FFFFFF` → **21,0:1** (cores do DOM)                                                |
| `autoFitSpeech`, fala 50 % mais longa                                           | sem o campo **1,86×** a caixa; com ele **0,87×** (1,0) e **0,84×** (1,5)                                          |
| Auto segura `autoHoldMs` (1500 ± 50)                                            | **1504 ms** (1492, 1505, 1504 — contra a fala igual sem segurar)                                                  |
| Auto para no `autoStop`; Pular passa e para                                     | 3,5 s parado no slide, `lastStop` "momento de peso"; Pular s3→s5 em **429 ms** e para                             |
| ▶ discreto depois de `idleHintMs` (800)                                         | **842 ms** depois da entrada (841–862)                                                                            |
| tela cheia volta depois de fechar e reabrir, no 1º clique                       | `fullscreenPending` ao reabrir; o "Toque para jogar" a reaplica                                                   |
| apresentação comum: espaço/→/PageDown = clique, ←/PageUp voltam, Enter confirma | →: s1→s2; PageDown no s2 = o grupo "Ao Clicar" (fica); espaço s3→s4; ← e PageUp voltam; Enter e F5 não avançam    |
| só teclado nas Configurações, foco visível                                      | Tab percorre todos os controles com contorno/sombra de foco; Voltar devolve o foco a "Configurações"              |
| opção do jogo muda um `visibleWhen` no slide seguinte                           | DOM (`dom-f8-reading`): ligada → visível; desligada → oculto                                                      |
| vibração / contador de efeitos                                                  | runtime (`dom-f8-reading` do runtime): 20 / 0 / 0 chamadas; 0 tremores com "Reduzir tremores"                     |

Testes: `dom-f8-reading` (9, happy-dom), `e2e-f8-reading` (5, Edge). O e2e "todas as telas nativas só por teclado" é
da AC (roteiro 10).

### Desvios

- Os critérios que dependem do app (`app.ts`, plantão) estão provados com o gancho montado NO TESTE: o "Alto contraste"
  das telas nativas (`bindHighContrast` sobre um `applyPlayerTheme` de verdade) e as opções do jogo (o `ScreensHost` do
  teste tem `profile`). Sem os pedidos 1–3, no site: a fala fica com o contraste alto (o slide resolvido), mas as telas
  nativas mantêm a paleta normal; as opções do jogo não aparecem.

### Pedidos (ao arquiteto de plantão — `player/src/app.ts`, `player/src/screens.ts`)

| #   | Pedido                                                                                                                                                                                | Por quê / prova da minha parte                                                                                                                                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Depois de `applyPlayerTheme` no `load()`: `this.cleanups.push(bindHighContrast(this.doc, () => this.profile.prefs, theme, () => this.project.player.theme))` (de `settings/prefs.ts`) | o "Alto contraste" troca a paleta das telas nativas (a `contrast` do tema) na abertura e a cada mudança. Prova: `dom-f8-reading` ("o gancho do app (montado aqui) troca a paleta")                                            |
| 2   | `ScreensHost` ganha `profile?(): PlayerProfile` e o app passa `profile: () => this.profile`                                                                                           | as opções do jogo (`player.options[]`) aparecem nas Configurações e gravam as flags do perfil VIVO (`settings/index.ts` lê `host.profile?.()`). Prova: `dom-f8-reading` ("uma opção muda um `visibleWhen` no slide seguinte") |
| 3   | Depois de carregar o perfil: `if (seedGameOptions(this.project.player, this.profile)) this.persistProfile()`                                                                          | `flag(id)` lê o `default` da opção desde o 1º slide (ou o pedido 5 do runtime, à F8.04)                                                                                                                                       |

### Privacidade (Anexo B)

`tools/privacy scan` em `vn.ts`, `settings/**` e nos testes: classe A 0; classe B igual à de antes (`vn.ts` 2, de
antes da F8.07). Checagem de motivos: os nomes e números dos exemplos contam 0 nos arquivos do jogo de teste (script
que só imprime contagens); as falas do e2e são frases genéricas inventadas.

---

## F8 — fechamento da onda 2b: ganchos ligados no app (arquiteto de plantão; 28/10/2026)

| Pedido | O que mudou em `src/app.ts` / `src/screens.ts` | Testes ajustados ou novos |
| --- | --- | --- |
| F8.04 #1 | `shell`: `backlogEntries: () => this.vn?.backlog.entries() ?? []` e `note` | `title-f8` (no site o "Sair" desenhado nem monta: a asserção espera os 3 botões) |
| F8.07 #1–#3 | depois de carregar o perfil: `seedGameOptions(...)` (grava se mudou) e `bindHighContrast(doc, prefs, theme, () => project.player.theme)`; `ScreensHost.profile?()` e `profile: () => this.profile` | `dom-f8-reading`, `e2e-f8-oncall-2b` |
| F8.08 #1 | `ScreensHost.audioChannels?()` e `audioChannels: () => projectAudioChannels(this.project)` | `g7` e `w18` (celular-05) ganharam uma faixa sintética (`musicFiles()`); `e2e-w18` copia a fixture `logic` para a pasta temporária com uma faixa (a fixture do repositório não muda) |
| F8.09 #1, #2 | `canReplay: () => true` no `shell`; `startGame`/`StartFrom` aceitam `mode: 'replay'`; o `as 'start'` de `chapters.ts` saiu | `e2e-f8-revisit` (2º caso deixa de ser pulado) |
| F8.15 #1 | `attachContentWarnings({ doc, game, layer, project, profile, persistProfile, note })` logo depois do `game.on`, guardado em `PlayerApp.contentWarnings` | `warnings-f8` usa o módulo do app quando existe; `e2e-f8-sensitive` fecha a caixa da 1ª entrada no player "de hoje" antes da foto |
| BUILD #1 | `style.css`: saíram os contornos `.nvp-themed .nvp-version-pill .nvp-btn` e `.nvp-themed .nvp-chapter` (os donos já usam a variável) | `theme-css` verde |

**Teste novo:** `test/e2e-f8-oncall-2b.test.ts` (Edge, `buildSite` + player de produção, projeto SINTÉTICO, portas
6151–6159): título desenhado (nativo nunca; "Sair" ausente; Continuar desabilitado) → Novo jogo → aviso de conteúdo
(foco no Continuar, jogo seguro) → Auto parando no `autoStop` → Pausa › Salvar › espaço 1 → título (Continuar
habilitado) → Capítulos › Revisitar (sem aviso, revisita ativa) → fim da revisita volta ao título → Continuar com o
mesmo slide e as mesmas variáveis → Configurações (alto contraste troca a paleta da raiz, reduzir movimento marca
`data-nv-motion`, volume geral 40 %) → recarregar mantém as três → 0 erro de página/console/HTTP. ~50 s.

**Portão:** `player` (sem e2e) **37 arquivos / 279 testes verdes**; e2e `e2e-f8-*` + `e2e-w18`: **7 arquivos / 23 testes
verdes** (+ o novo).

## F8.10 — o "Sair" de verdade no pacote Windows (onda 3; 28/10/2026)

Dono (troca de dono da 2b): `src/title/**`. O resto do pacote Windows mora na CLI (`cli/src/windows/**`; seção F8.10 do
`cli/CONTRACT.md`).

- **`src/title/package-host.ts` (novo):** o servidor do pacote serve o `index.html` com
  `<meta name="vnbobo-host" content="windows">`. `isPackageHost(doc)`; `packageQuit(doc)` = `POST /__vnbobo/sair` (mesma
  origem, cabeçalho `X-VNbobo-Jogo`, `cache: 'no-store'`; resposta não-ok = rejeita, e o título/menu já avisam "Não foi
  possível fechar o jogo"); `packageHost(doc)` = o `GameHost` (`{ capabilities: { quit } }` no pacote, `{ capabilities: {} }`
  no site); `adoptPackageHost(capabilities, doc)` = o contorno abaixo. Sem a marca (o site), nada muda.
- **Contorno até a ligação no app** (pedido 1): `title.ts#showTitle` (todo caminho que leva ao título passa por ele, ANTES
  do jogo começar) e `menus.ts#quit` acrescentam o `quit` ao objeto de capacidades que o `PlayerApp` já repassa ao jogo
  (`this.gameHost.capabilities`, o MESMO objeto) — o `quitlessSlide` do runtime passa a manter o "Sair" desenhado e o
  título nativo mostra o dele. Com um `quit` já ligado (ou o objeto congelado), não faz nada.
- **Testes:** `test/title-f8-windows.test.ts` (5, happy-dom): as funções (rota, método, cabeçalho, erro 403), o
  `adoptPackageHost` (mesmo objeto; não troca um `quit` ligado; congelado = nada) e o app de verdade sem `deps.host`
  (título nativo com "Sair" → a rota; título desenhado com o "Sair" MONTADO → o clique chama a rota). O fechamento de
  verdade (janela e servidor) é o `cli/test/windows-edge.test.ts`.

### Pedidos (ao arquiteto de plantão)

1. `src/main.ts` (ou `app.ts`): `bootPlayer({ root, params, deps: { host: packageHost(document) } })` — com isso o
   contorno do título vira redundante (pode sair depois).

### Portão

`npm run gate -- player --paths packages/player/src/title packages/player/test/title-f8-windows.test.ts` **verde**:
typecheck, `player` + `player-e2e` **64 arquivos (+1 pulado) / 389 testes (+6 pulados)**, prettier.

## F8 — fechamento da F8: teclado, foco e ligações (arquiteto de plantão; 28/10/2026)

Os 8 defeitos que a aceitação (`test/e2e-f8-ac-roteiros`, roteiros (2) e (10)) mediu foram consertados; o teste roda
com `KNOWN_DEFECTS` VAZIO (= `VNBOBO_AC_STRICT=1`, o critério do PLANO) e passou no Edge. Teste sem o Edge:
`test/f8-close-focus.test.ts` (4 casos).

- **Foco inicial**: Capítulos (`chapters/chapters.ts`: o 1º botão ativo) e Salvar/Carregar (`saves/slots.ts`: o 1º
  slot ativo; nenhum, o Voltar), de qualquer título ou pausa (nativos ou desenhados).
- **Retorno de foco**: o menu rápido (`quickmenu.ts`) fecha a cada escolha e quem escolheu pelo teclado fica no **≡**
  (padrão de botão de menu — a AC passou a esperar `quick-menu` em vez do item, que deixa de existir); o Histórico
  (`backlog.ts`) devolve o foco a quem o abriu; `app.ts#trackSub` guarda a origem da cadeia de telas e a devolve no
  "Voltar". Aberta por um botão DESENHADO (foco no `<body>`), a tela devolve o teclado ao jogo (a seleção da pausa
  desenhada continua no lugar).
- **Esc numa tela por cima do jogo = o "Voltar" dela** (`trackSub`): aberta da pausa desenhada, volta para a pausa
  (antes voltava ao jogo).
- **Pausa desenhada pelo teclado**: ao abrir a sobreposição, um controle do player com foco (≡, ❚❚) perde o foco —
  as setas e o Enter são da pausa (com o conserto do runtime).
- **Continuar com histórico**: o evento `saveLoaded` do runtime → `vn.reset()` + `saves.afterLoad(save)` (antes o
  Continuar do título desenhado trazia 1 fala no Histórico; agora as 60 da AC).
- **Hospedeiro do pacote Windows ligado** (pedido 1 da F8.10): `PlayerApp` usa `deps.host ?? packageHost(doc)`; o
  contorno `adoptPackageHost` do título e do menu `quit` continua inofensivo (com o `quit` ligado, não faz nada).

## Depois da F8 — PE36 e a parte do player do PE31 (trilha PLAYER; 30/10/2026)

Pedidos do jogo de teste (lidos como DADOS; repros reescritos com nomes SINTÉTICOS). Desenho: `docs/CONTRATO_MUDANCAS.md`
§"Depois da F8: pedidos das telas desenhadas e do jogador (PE25–PE37)".

### Feito

- **PE36 — o título desenhado (`Project.titleSlide`) não é lugar de pausa nem de save.** Com o jogo NELE:
  - sem ❚❚ (`app.ts#updatePauseButton`) e sem ≡ (`createVn#inGame` falso no título — o `vn.ts` esconde o menu rápido e
    as teclas de leitura/pular/auto/histórico/lupa, que no título não têm o que fazer); Esc já não pausava
    (`title.ts#attachTitleKeys`), e agora as teclas do título também ficam ligadas para quem CHEGA ao título por um
    `goto` (ligadas em `updatePauseButton`);
  - nenhuma gravação: F5/≡ (`saves/wire.ts#quickSave`), o Salvar das telas (`Game.save` → o runtime recusa com
    `TitleSaveRefusedError`; `saves/slots.ts` mostra a mensagem dela) e a ação `save` de um botão (o runtime ignora com
    um registro `warn`; `saves/wire.ts` o mostra) — aviso **"No título não há o que gravar"**. A guarda mora no runtime
    (`runtime/src/dom/saves.ts#isTitleSlide`: manual, ação e `writeSave` — também o automático, que no `launcher` já não
    era elegível); a sobreposição de pausa não muda `slideId` (o save da pausa desenhada é o slide de BAIXO).
  - Projeto sem `titleSlide` (todo importado) e slides de história: como antes.
- **PE31 (player) — `GameUi.confirm`** (`src/confirm.ts`, novo, ligado no `ui` do jogo em `app.ts`): o diálogo das telas
  nativas (`saves/confirm.ts#confirmDialog`) dentro de `UiLayer.dialog` — `role="alertdialog"`, `aria-modal`, foco no
  **"Não"**, Tab gira entre "Não"/"Sim", **Esc = Não** (a tecla não chega ao jogo: a pausa por baixo continua aberta),
  toque fora = Não, Voltar do Android = Não, `signal` abortado/`clear()` = Não; botões `.nvp-btn` (≥ 44 px), cores do
  tema (F8.05). Textos pelo `kind` no idioma do jogo (`Project.locale`; `pt` e `en`; sem tradução = pt-BR): "Voltar ao
  título?" / "Ir para Capítulos?" / "Começar um jogo novo?" + "O progresso não salvo será perdido.".
- **"Gravação rápida feita"** também para a gravação no slot `quick` que não veio do F5/≡ (a ação `save { slot: 'quick' }`
  de um botão da pausa desenhada): `saves/wire.ts` ouve o `saved` do jogo (depois do ouvinte do app, trocando o "Jogo
  salvo").
- **`offline.ts`**: `assets: project.assets` no contexto do resolvedor (o encaixe `contain`/`cover` da vaga `portrait`,
  PE29, nos planos de download).

### Decisões (com o motivo)

- A guarda do título fica no RUNTIME (`dom/saves.ts`), não só no player: cobre a ação `save` dos botões e qualquer
  outro hospedeiro (a prévia do editor). O aviso da ação vem pelo registro `warn` (o texto `TITLE_SAVE_REFUSED_TEXT`
  é o MESMO do player — `TITLE_SAVE_TEXT`; o teste `pe36-title` confere) porque um evento novo do jogo seria do
  plantão (`dom/game.ts`); ver Pedidos.
- O ≡ some pelo `inGame` da camada de VN (o único ponto do `app.ts` que decide quando o menu rápido vale), sem tocar no
  `vn.ts`.
- `.nvp-confirm` ganhou `pointer-events: auto` (`saves/saves.css`): a confirmação do jogo mora direto na `.nvp-ui`
  (sem toque); sem isto o palco da pausa desenhada interceptava o clique no "Não"/"Sim" (achado do e2e).

### Medido (30/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO pelo `buildSite`; máquina carregada)

- `test/e2e-pe31-pe36.test.ts` (projeto SINTÉTICO: `minimal` + título desenhado + pausa desenhada no `launcher`):
  1280×720 e 800×360 Android (toques): no título, `[data-nv-action]` visíveis de `pause`/`quick-menu` = **0** (antes 2,
  medido no S0); Esc → `paused` false; F5 e a ação `save` de botão → **nenhuma chave nova** no IndexedDB + o aviso; na
  história, `['pause', 'quick-menu']`. Pausa desenhada: `save quick` de botão → slot `quick` = `demo.s257` (o slide de
  BAIXO) + "Gravação rápida feita"; `menu title confirm` → `alertdialog` "Voltar ao título?", foco em `confirm-cancel`,
  botões "Não"/"Sim" ≥ 44 px; Esc e clique no Não → pausa aberta, mesmo slide; Sim → título; `newGame confirm` idem
  (Sim → `demo.s256` sem pausa); `menu title` sem `confirm` → 0 diálogos. 2/2 verdes (≈ 39 s com o build).
- `test/pe36-title.test.ts` (happy-dom, app de verdade): 4 casos; `test/pe31-confirm.test.ts`: 3 casos.

### Desvios

- O e2e se chama `test/e2e-pe31-pe36.test.ts` (não `pe31-*`): o `vitest.e2e.config.ts` só põe no projeto `player-e2e`
  (um arquivo por vez) os `e2e-*`; com o nome `pe31-*` ele rodaria em paralelo no projeto `player`.
- Portas do e2e: **6710–6719** (a faixa PLAYER do `CONTRATO_MUDANCAS.md`); a tarefa citava 6720–6729, que é a faixa
  RUNTIME e já está em uso no `runtime/test/pe37-edge.test.ts`.
- `test/title-f8.test.ts` ("Carregar aberto do título…"): gravava NO título; agora grava num slide de história (o PE36
  muda exatamente isso).
- `saves/saves.css` (`.nvp-confirm { pointer-events: auto }`), dentro de `player/src/saves/**`.

### Correção final (achados do verificador)

- **Voltar do Android, aba escondida e retrato no título desenhado** (major): só o Esc estava bloqueado — o `popstate`
  (o Voltar), o `visibilitychange` (app/aba escondida) e o `pauseIfPortrait` (e a pausa do jogo que começa escondido,
  em `startGame`) ainda chamavam `game.pause()` e a pausa NATIVA abria sobre o título. Agora os quatro pulam a pausa
  quando `onTitleSlide`; no título o Voltar segue a regra da raiz da tela de título nativa: aviso **"Aperte Voltar de
  novo para sair"** e a sentinela do histórico NÃO é recolocada (o próximo Voltar sai do app).
- **Voltar com a confirmação do jogo aberta na pausa desenhada** (minor): fechava a pergunta E a pausa (com o jogo
  pausado o `onPop` pulava o `ui.back()` e caía no `resume()`). Agora, havendo `.nvp-game-confirm`, o Voltar só
  responde "Não" e para ali — a pausa continua aberta no mesmo slide, como o Esc e o "Não".
- **Salvar das telas aberto no título** (minor): `saves/slots.ts#showSlots('save')` no título mostra o aviso "No título
  não há o que gravar" direto e volta (`onBack`), sem a lista e sem o "Substituir o slot?" enganoso.
- Testes: `pe36-title.test.ts` +2 casos (popstate/visibilitychange/Salvar no título → `paused` false, aviso, sem lista
  nem diálogo, nenhuma chave nova; popstate com a confirmação aberta na pausa → `false`, pausa aberta, mesmo slide);
  `e2e-pe31-pe36.test.ts`: `history.back()` no título (1280×720 e 800×360) → `paused` false, 0 `.nvp-pause`, o aviso
  da raiz; `history.back()` com "Voltar ao título?" aberto → diálogo fecha, `paused` true, `demo.s257`. Edge 2/2
  verdes (≈ 25 s).
- Portão da correção: `npm run gate -- player --paths app.ts saves/slots.ts pe36-title e2e-pe31-pe36` **verde** —
  69 arquivos (+1 pulado) / **405** testes (+6 pulados), 1310 s com a máquina carregada; typecheck e prettier ok.
  `runtime/src/dom/saves.ts` não mudou nesta correção.

### Pedidos (ao arquiteto de plantão)

1. Evento próprio do jogo para a gravação recusada (ex.: `{ type: 'saveRefused', slot, reason: 'title' | 'replay' }`
   em `dom/game.ts`, emitido pelo `GameSaves` via `SavesHost`) — hoje o player reconhece o aviso pelo texto do
   registro `warn`.
2. `TITLE_SAVE_REFUSED_TEXT`/`TitleSaveRefusedError` no barril do runtime (hoje o player duplica o texto).

### Portão

`npm run gate -- player --paths <os arquivos acima>` **verde**: typecheck, `player` + `player-e2e` **69 arquivos (+1
pulado) / 403 testes (+6 pulados)**, prettier. `npm run gate -- runtime --paths packages/runtime/src/dom/saves.ts`
**verde**: 64 arquivos (+1 pulado) / 699 testes (+5 pulados). (`auto.test.ts` falhou uma vez por TEMPO com a máquina
carregada e passou sozinho e no portão.)

### Plantão (fechamento dos PE25–PE37, 30/10/2026)

Os pedidos 1 e 2 acima estão FEITOS: `saves/wire.ts` mostra o aviso do título pelo evento `saveRefused`
(`reason: 'title'`) do runtime — não procura mais o texto no registro `warn` — e `TITLE_SAVE_TEXT` é o
`TITLE_SAVE_REFUSED_TEXT` do barril do runtime. O texto da confirmação (`confirm.ts`) passou a "O progresso não salvo
será perdido." (privacidade: a frase anterior coincidia com um texto de jogo da lista privada).

## Depois da F8 — PE40 e PE41, a parte do player (trilha PLAYER; 30/10/2026)

Desenho do S0 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da v0.6 (PE38–PE42)"): a regra do LUGAR que grava é do
formato (`isSaveablePlace`/`isChapterSaveable`); o runtime decide a gravação (`Game.saveBlock()`, `saveRefused`
`reason: 'place'`, `PlaceSaveRefusedError`, `SaveStore.latest({ accept })`); o player desliga, avisa e filtra.

### Feito

- **PE40** (`saves/wire.ts`): `saveBlockOf(project, game)` — `Game.saveBlock()` quando o runtime tem; senão a MESMA
  regra calculada aqui (`replay` > `title` > `place`, o lugar pelo slide). `SavesWiring.saveBlocked()` (novo). F5 e o
  "💾 Gravar rápido" do ≡ olham o motivo: `place` → aviso `PLACE_SAVE_TEXT` (= `PLACE_SAVE_REFUSED_TEXT` do runtime,
  "Nesta tela não há o que gravar") sem gravar; o evento `saveRefused` `'place'` (a ação `save` de um botão) também
  avisa. O ≡ desliga o "Gravar rápido" com qualquer motivo (antes: só na revisita; o título já não tem ≡). Erros de
  recusa (`TitleSaveRefusedError`, `PlaceSaveRefusedError`, `ReplaySaveRefusedError`, por `err.name`) viram o aviso
  puro (`isSaveRefusalError`). Gravação rápida ANTIGA num lugar que não grava não conta: F9/"Carregar rápido" = "Nenhuma
  gravação rápida" e `hasQuick()` falso; ela segue na lista do Carregar (carrega por escolha explícita).
- **PE40** (`saves/slots.ts`): Salvar aberto numa tela de menu (`menu: 'save'`, pausa) mostra a lista com os slots
  desligados e a nota; o título (`'title'`) segue com o aviso direto (PE36); a revisita igual.
- **PE40** (`screens.ts`, só o item Salvar da pausa nativa): desligado com `saveBlockOf === 'place'`.
- **PE40** (`title/title.ts`): o Continuar do título NATIVO usa `latest({ accept: continueAccept(project) })`. O
  Continuar do título DESENHADO é o `load latest` do runtime (trilha RUNTIME).
- **PE41** (`chapters/chapters.ts`): com partida, "Revisitar" ligado só para capítulo em `profile.completedChapters`
  (`canReplayChapter`); liberado e não concluído = desligado, com a nota `REPLAY_LOCKED_NOTE` ("Revisitar abre quando
  o capítulo for concluído", `#chapter-note-<id>`, `aria-describedby` no botão) embaixo da linha; bloqueado segue
  sem nota; sem partida, "Começar" como antes. A partida e o Continuar do capítulo usam `continueAccept` quando o
  hospedeiro dá `ChaptersHost.project` (opcional novo; o `shell` do app já tem `project()` — nada mudou no `app.ts`).

### Decisões (com o motivo)

- O player calcula a mesma regra quando `Game.saveBlock` falta (runtime de antes/prévia): o mesmo resultado da regra do
  formato, sem depender da ordem de chegada das trilhas. Com o runtime de agora, quem decide é o runtime.
- Salvar da pausa desligado só para `place` (a revisita mantém o comportamento da F8.06: abre a lista com o aviso).
- `app.ts` não precisou mudar: F5/F9 passam por `attachSaves` e o `canQuick` de hoje já cobre a tela de menu.

### Medido (30/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO pelo `buildSite`, portas 6830–6839)

`e2e-pe40-pe41.test.ts`, 1280×720 e 800×360 (Android), projeto SINTÉTICO (`pe40-fixture.ts`):
- tela de menu: F5 → "Nesta tela não há o que gravar", saves no IndexedDB iguais antes/depois; "Gravar rápido" do ≡
  desligado; Salvar da pausa nativa desligado (44 px); história: os dois ligados, F5 grava ("Gravação rápida feita");
- quick ANTIGO na tela (build "de antes", mesma origem, `saveable: true`) + save de história mais velho: F9 no título →
  "Nenhuma gravação rápida", fica no título; o Continuar do título desenhado → `demo.s256` (história);
- PE41: sem partida c1/c2 "Começar" ligados; com partida em c2 e c1 concluído: `chapter-start-c1` "Revisitar" ligado,
  `chapter-start-c2` desligado com a nota visível, Continuar de c2 ligado, menor botão 44 px, sem rolagem lateral;
  Revisitar c1 abre a revisita.

### Testes

`pe40-place.test.ts` (5, happy-dom: regras puras, F5/≡/pausa/tela de saves/ação `save` na tela de menu, história,
F9 e quick antigo, Continuar do título nativo com `saveable: false`), `pe41-chapters.test.ts` (4),
`e2e-pe40-pe41.test.ts` (4, Edge).

### Desvios

- PE41 muda o comportamento da F8.09 que três testes de outros donos exercitavam (Revisitar de capítulo NÃO concluído).
  Ajuste mínimo, declarado: `e2e-f8-revisit-chapters.test.ts` (perfil com `cap1` concluído), `e2e-f8-revisit.test.ts`
  e `e2e-f8-oncall-2b.test.ts` (um objeto sintético `…/90` com `completeChapter` conclui o capítulo antes do
  Revisitar). As asserções originais seguem.

### Pedidos

Nenhum.

### Portão

`npm run gate -- player --paths <os arquivos acima>` **verde**: typecheck, `player` + `player-e2e` **72 arquivos (+1
pulado) / 418 testes (+6 pulados)**, prettier (só os arquivos da trilha).

### Plantão (fechamento dos PE38–PE42, 30/10/2026)

- A pausa NATIVA numa tela de menu: além do Salvar desligado, a nota "Nesta tela não há o que gravar." (`role=note`,
  `#pause-save-note`) e o `aria-describedby` no Salvar — o leitor de tela diz o motivo (achado da verificação: o Tab
  pula o botão desligado e nada explicava). `screens.ts`; `pe40-place.test.ts` confere a nota e a falta dela na
  história.
- `test/e2e-oncall-pe38-42.test.ts` (novo, portas 6890–6899): PE38+PE40+PE41+PE42 JUNTOS no Edge, build de produção,
  projeto SINTÉTICO (título desenhado com Opções = `call` de uma tela `launcher`, Capítulos, Começar com
  `on.confirm: 'newGame'`; capítulos `c1`/`c2`), 1280×720 (mouse) e 800×360 (Android, toque): pilha 1 na tela e 0 no
  título nas 3 voltas (`goto`, `menu: 'title'`, `return`); F5 e a ação `save` na tela = aviso e IndexedDB igual; o
  Salvar da pausa desligado com a nota (44 px); a pergunta (Não fica, Sim vai ao aviso); Capítulos aberto do título
  desenhado (Revisitar só do `c1`, nota no `c2`); na revisita `replaying()` verdadeiro, o selo `visibleWhen` à mostra,
  `saveBlock()` = `replay`, concluir o `c2` lá dentro não marca o perfil. 2/2 verdes, 0 `pageerror`.

## Depois da F8 — PE44 e PE45 (trilha BOOT; 31/10/2026)

Desenho do S0 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7 (PE43–PE46)"). Repros SINTÉTICOS (a fixture
`minimal` com uma pausa desenhada e uma seção `extra`; o capítulo de `support/vn.ts`).

### Feito

- **PE44 — 1ª visita** (`src/sw-warm.ts`, novo; `main.ts`; `app.ts#bootUrls`): na 1ª instalação do service worker
  (nenhum controlador ao carregar; `controllerchange` com `clientsClaim`), `warmFirstVisit` busca DE NOVO, agora pelo
  SW, cada URL de `game/` que a página buscou SEM ele — `PerformanceResourceTiming` com `workerStart === 0` e que
  COMEÇOU antes de ele assumir (`controlledAt`) —, mais o par `project.json`/`build.json` (a MESMA URL do boot), o
  `fonts.css` do manifesto e as fontes citadas nele (`cssUrls`), e as imagens do 1º slide do Novo jogo (`project.start`,
  lido pela fonte de slides — o pedaço vem pelo SW; com pacotes de mídia, `resolver.prepare` antes, as `blob:` ficam de
  fora). Pedidos que estavam no ar quando ele assumiu entram pela observação (`PerformanceObserver`, `WARM_WINDOW_MS` =
  20 s); 4 por vez (`WARM_CONCURRENCY`); o buffer de recursos sobe para `WARM_TIMING_BUFFER` (2.000) só nessa visita. As
  regras de runtime do `vite.config.ts` guardam (NetworkFirst/CacheFirst de sempre) — `vite.config.ts` NÃO mudou
  (medido: não precisou).
- **PE44 — sem conexão** (`app.ts`, `OfflineSectionNotice`): `GameEvent loadFailed` com `network: true`, no jogo →
  toast `OFFLINE_SECTION_TEXT` ("Sem conexão: esta parte do jogo ainda não foi baixada. Ela abre quando a internet
  voltar — ou baixe o capítulo em Capítulos.", 6 s) UMA vez por queda; rearma no `online` e numa entrada que deu certo
  (evento `slide`); registro `info` uma vez. O toast "o próximo slide não carregou" que o runtime manda a cada toque
  (`NEXT_SLIDE_OFFLINE_TEXT`/"Não foi possível carregar o próximo slide.") NÃO sai quando a falha é de rede (o
  `ui.message` do app o engole na mesma tarefa do `loadFailed`); falha que não é de rede: como antes. A falha do COMEÇO
  (Novo jogo/Continuar) segue na tela própria (`showStartError`).
- **PE45** (`reading.ts`, `vn.ts`, `app.ts`): `ReadingHost.pauseOverlay?()` / `VnHost.pauseOverlay?()` (aditivos) —
  o `app.ts` guarda `pauseOverlayOpen` (evento `pause` com `open && overlay`; `halt` zera). Com a pausa DESENHADA
  aberta, `ReadingMode.wanted()` é falso e `update()` desmonta a folha; a camada de VN chama `reading.update()` a cada
  `pause` (abrir/fechar). Em pé, a classe `.nvp-reading` sai e o "Gire o celular" de sempre (`::after`, z 20) cobre a
  tela e os botões flutuantes da pausa (z 11); fechar a pausa em pé (Voltar) devolve o modo leitura se o slide for de
  fala; a pausa NATIVA não mudou. `style.css` não mudou.

### Decisões (com o motivo)

- Aquecer pela página, não precache na instalação: o `sw.js` é o mesmo para todo jogo e não conhece a build (desenho do
  S0). Só o que começou ANTES de o SW assumir: o que veio depois já passou por ele — e o "Baixar capítulo" (Cache API)
  não pode ser repetido depois de cancelado (o `e2e-w18` celular-02 pegou isso na 1ª versão: 4 pedidos depois do
  Voltar; com `controlledAt`, 0).
- O 1º slide do Novo jogo entra no aquecimento: no repro, quem só abre o título não buscou o pedaço do começo (medido:
  sem isto o título abria offline mas o Novo jogo não entrava).
- O aviso usa o evento `loadFailed` (não o texto do registro); o toast repetido do runtime é engolido no app (o
  `runtime/**` não é desta trilha) só quando `network` — por texto (`/próximo slide/`) e só na mesma tarefa.

### Medido (31/10/2026; Windows 11, Edge headless instalado, build de PRODUÇÃO pelo `buildSite`, portas 6730–6739; máquina carregada)

`e2e-pe44-pe45.test.ts` (servidor com `cache-control: no-cache`):
- PE44, perfil novo, `?sw=1`, UMA visita até o título → caches com `build.json`, `project.json`, `fonts.css` + 12
  fontes, o pedaço `main.0.<hash>.json` e a imagem do 1º slide (antes do conserto: só o precache da casca, 6 arquivos);
  20 pedidos de `game/` na visita, 3 repetidos (o par e o `fonts.css`, revalidados pelo SW); sem rede → recarregar:
  pronto em ~150–175 ms, título em **~180–235 ms** (≤ 3 s; antes: "Não foi possível abrir o jogo. Failed to fetch"); Novo
  jogo → `demo.s256` com a imagem (`naturalWidth` 4 > 0); a seção nunca baixada sem rede: **5 toques = 1 aviso** e
  nenhum outro toast; a rede volta → o toque seguinte entra em `demo.s261`; 0 `pageerror`.
- 2ª visita (já controlada): 3 pedidos de `game/`, **0 repetidos**; sem rede abre o título.
- Sem service worker: 3 pedidos de `game/`, **0 repetidos** (nenhuma requisição a mais).
- PE45: 800×360 → pausa desenhada → 360×800: `.nvp-reading` **falso**, "↻ Gire o celular" no `::after` (z 20), os 2
  botões do player (`settings-overlay`, `fullscreen-overlay`) **cobertos** (`elementFromPoint` no centro não os acha);
  → 800×360: o mesmo slide (`demo.s257`, a pausa `demo.s260` montada), botão da pausa **200×53 px** (antes, em pé:
  113×30 com o modo leitura por baixo); sem pausa em pé: modo leitura ligado (como hoje).

### Testes

`pe44-offline.test.ts` (6, happy-dom: `warmFirstVisit` — só `game/`, sem repetir, `workerStart`/`controlledAt`, fontes
do CSS, janela observada; falha registrada; `cssUrls`; `OfflineSectionNotice`; no jogo com `fetchOffline`: 1 aviso em
5 toques e a rede volta → entra; 404 com rede: sem aviso), `pe45-pause-portrait.test.ts` (2, happy-dom; os 2 falham
sem o conserto), `e2e-pe44-pe45.test.ts` (4, Edge). `portrait.test.ts`/`dom-f8-reading.test.ts`/`e2e-f8-reading`
(P02) intocados e verdes; `e2e-w17`, `e2e-w18`, `e2e-f7-version` (SW) verdes.

### Desvios

- O e2e chama-se `e2e-pe44-pe45.test.ts` (o prefixo `e2e-` põe o arquivo no projeto `player-e2e`, um por vez).
- `packages/player/dist` NÃO remontado (as trilhas PACK/REVEAL mexem no player ao mesmo tempo; a remontagem é do
  fechamento do plantão).

### Pedidos

Nenhum.

### Portão

`npm run gate -- player --paths <os arquivos acima>` **verde**: typecheck, `player` + `player-e2e` **79 arquivos (+1
pulado) / 448 testes (+6 pulados)**, prettier (só os arquivos da trilha). Numa rodada anterior (máquina carregada, as
outras trilhas rodando Edge) o `e2e-f8-ac-roteiros` (10) falhou por tempo (`capitulos-sem-foco-inicial`) e passou
sozinho; o `e2e-w18` celular-02 falhou de verdade (o aquecimento repetia o download cancelado) — consertado com
`controlledAt` e verde desde então.

## Depois da F8 — PE43, pacotes de mídia (trilha PACK; copiado pelo plantão no fechamento, 31/10/2026)

- `src/media-packs.ts`: `MediaPackStore(manifest, gameBase, { fetch, urls, memoryBytes, log })`. `prepare(assets,
  signal)` baixa o pacote INTEIRO (sem `Range` — o servidor do itch.io não é garantido), uma vez por pacote (pedidos
  iguais juntos), confere o tamanho do `build.json` e cria uma URL `blob:` por arquivo lógico (`blob.slice` com o
  mime), ESTÁVEL enquanto o pacote vive. `urlFor`/`miss`: o miss devolve `MISS_IMAGE_URL` (PNG 1×1 em `data:`), conta
  `stats.misses`, avisa uma vez por arquivo (`console.warn` por padrão) e começa a baixar. Memória: LRU por bytes de
  Blob, `PACK_MEMORY_BYTES` = 48 MiB; os pacotes dos últimos `PACK_PINNED_PREPARES` = 2 `prepare` não saem; sair =
  revogar todas as URLs do pacote. `dispose` revoga tudo. `MEDIA_PACK_READER = 'vnbobo-media-packs/1'` é a marca no
  bundle que o `@vnbobo/deploy` confere antes de agrupar (bundle sem a marca: nada agrupado, a recusa de sempre do
  limite). `bootAssetIds(project)`: as imagens do tema (telas nativas), preparadas no boot.
- `version/assets.ts`: `versionedAssetResolver(manifest, gameBase, packOptions?)` cria a loja só com `manifest.packs`;
  `prepare` é um getter (`undefined` sem pacotes: o runtime nem monta o conjunto); `imageUrl`/`mediaUrl` de um arquivo
  agrupado dão a `blob:` (ou o miss), o resto igual; `swap` revoga a loja velha e cria a nova; `packStats()`.
- `assets.ts`: `builtImageOf(manifest, ref)`, `builtFetchUrl(gameBase, built)`. `offline.ts` ("Baixar capítulo"): com
  `packs` o plano usa `builtFileFetchPath` (o pacote, uma vez, com o tamanho do pacote; vai para `novelo-game-media`,
  `CacheFirst`); sem `packs`, o resolvedor de sempre.
- Testes: `test/pe43-media-packs.test.ts` (happy-dom, inclusive o app de verdade montando a imagem por `blob:` com 0
  misses), `test/e2e-pe43-packs.test.ts` (Edge, portas 6720–6721).

## Depois da F8 — fechamento do plantão PE43–PE46 (31/10/2026)

- As ligações entre as trilhas, conferidas juntas no Edge (`test/e2e-oncall-pe43-46.test.ts`, portas 6790–6799; build
  de produção; projeto SINTÉTICO com 1.060 imagens de ruído exportado para o itch.io e servido descompactado): o pacote
  de mídia passa pelo `CacheFirst` de `game/media/` do service worker (o aquecimento da 1ª visita do PE44 o guarda junto
  — ele aparece no resource timing; o `bootUrls` prepara os pacotes do 1º slide antes de pedir as URLs); a revelação
  do PE46 vale para as `blob:` (o `prepare` termina ANTES de montar, então o `ready()` já decodifica da memória) e para
  a imagem grande solta (> 1 MB não vai para pacote) pelo `holdUndecoded`; o aviso "sem conexão" do PE44 cobre o pacote
  que falta (o `prepare` falha com `TypeError` → `loadFailed` com `network`).
- O aviso de miss do leitor continua no `console.warn` (o pedido da PACK de mandá-lo ao registro do player não foi
  feito: o e2e do PACK conta o miss pelo console; nunca houve miss medido).
- `packages/player/dist` remontado com o leitor (`vnbobo-media-packs/1` no bundle): o `vnbobo export --itch` de um jogo
  com mais de 1.000 arquivos passa a agrupar.

## Depois da F8 — PE47 + R1-06 (trilha LOAD; copiado pelo plantão no fechamento PE47–PE50, 31/10/2026)

- `src/media-packs.ts` (`MediaPackStore`): fila com prioridade — `PACK_FETCH_CONCURRENCY` = 4 buscas ao mesmo tempo; o
  pacote pedido só por `prepare(…, { background: true })` (a pré-carga) espera não haver `prepare` de primeiro plano
  pendente e é PROMOVIDO quando um slide o pede; `pendingUrl`/`pendingImageUrl` = o PNG 1×1 transparente com o nome do
  arquivo no fragmento para o arquivo cujo pacote está A CAMINHO (o slide entrou com o teto vencido) — conta
  `stats.pending`, sem aviso (o miss de verdade continua como no PE43). **R1-06:** `enterSection(key, next)` revoga os
  pacotes que nem a seção atual nem a anterior usaram; ficam também os dos 2 últimos `prepare` e, com o índice
  `MediaPackInfo.sections`, os que citam a atual ou a seguinte (`stats.revokedBySection`, `stats.sections`). O LRU de
  48 MB continua como teto. Galeria/histórico/voltar: toda montagem faz `prepare` → recria a URL sob demanda.
- `src/version/assets.ts`: repassa as opções do `prepare` e expõe `enterSection` (sem pacotes: nada).
- `src/app.ts`: `navigation { active: true }` numa TELA DE MENU — o título desenhado (também com o Carregar/Capítulos
  abertos dele) e, desde o plantão, um `startGame` das telas nativas com um slide na tela (pausa → Carregar) — põe a
  guarda `.nvp-entry-guard` (camada transparente com estilo inline: engole toques e teclas, menos F5/F11/F12) e, depois
  de `BUSY_DELAY_MS` (400 ms), o mesmo `.nvp-busy` "Carregando…" (`role="status"`); saem com `navigation { active:
  false }`, `loadFailed`, `halt`, `destroy` ou o fim do `startGame`. Sem slide na tela (título nativo → jogo): o caminho
  de sempre (o "Carregando…" do 1º slide, a pausa com "Sair para o título"). `noteSection` a cada evento `slide`
  (`"<cap>/<seção>"` e a seguinte na ordem do projeto → `enterSection`).
- `src/title/title.ts`: `TitleHost.entryBusy?()` opcional — as teclas do título não agem durante a entrada.
- `style.css` não mudou.

### Medido / testes

LOAD (`test/pe47-media-packs.test.ts`, `r106-section-memory.test.ts`, `e2e-pe47-entry.test.ts` — portas 6210–6219):
ver `docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção do itch.io (PE47–PE50)". O teto vale do COMEÇO do `prepare`: o
limite medido é **teto + um pacote** (o critério "solto + 3,5 s" do S0 só vale quando o slide frio pede pacotes
pequenos — achado da verificação).

## Depois da F8 — fechamento do plantão PE47–PE50 (31/10/2026)

- `test/e2e-oncall-pe47-50.test.ts` (portas 6290–6299; build de produção; Edge): projeto SINTÉTICO com 1.080 imagens,
  3 capítulos × 2 seções, personagens `ana`/`beto` (layout `fala`), título desenhado com "Capítulos", exportado para o
  itch.io (auto) e servido descompactado SEM Range. Zip ≤ 1.000 arquivos, índice `sections` em todo pacote,
  `retained.json` vazio, poses de fala agrupadas; Continuar FRIO do título desenhado em Slow 4G sem cache ≤ teto + 1
  pacote, "Carregando…" ≤ 1 s sem buraco, toque duplo + 3 toques em outros botões = 1 navegação; R1-06 com o índice;
  "Baixar capítulo" = exatamente os pacotes do índice do capítulo; 0 404 com SW.
- `e2e-pe49-pe50.test.ts` passou para as portas 6220–6229 (a faixa da PACKER; estava na do verificador).
- `packages/player/dist` remontado (o leitor com a fila, a guarda e a memória por seção).

## Depois da F8 — PE52 + R1-04 (trilha VIEW) e PE53 (trilha OFFLINE) (copiado pelo plantão no fechamento PE51–PE53, 31/10/2026)

- `media-packs.ts`: `MISS_IMAGE_URL` é um PNG 1×1 TRANSPARENTE (RGBA 0,0,0,0; até a 90f5214, azul 50 %);
  `pendingImageUrl` = `MISS_IMAGE_URL + '#arquivo'`. O miss segue em `stats.misses` + `warn` (uma vez por arquivo).
  Fila de 1º plano FIFO; o `prepare` que CONTÉM o `prepare` de 1º plano pendente (a entrada: fundo, depois o slide
  inteiro) é `follow` e espera ele acabar; outro slide segue em paralelo (PE47). O 2º `prepare` que contém o 1º toma o
  lugar dele entre os fixos; um `prepare` sem pacote (fundo solto) não entra entre os fixos (fechamento).
- `app.ts`: `BUSY_DELAY_GAME_MS` = 1.000; `navigation` ativa num slide comum mostra o `.nvp-busy` depois dele, que some
  no `reveal`, no fim da navegação, no `loadFailed` e no `halt` (R1-04). O bloco do download chama
  `offline.ts#downloadQuestion`.
- `offline.ts`: `planChapter` com o RETORNO MÍNIMO dos lançadores (desvios em `docs/CONTRATO_MUDANCAS.md`); a conta
  `playAssetIds`; `PlannedFile.part`, `ChapterPlan.chapterBytes`/`returnBytes`/`returnSections`/`skippedChunks`,
  `OfflineRecord.returnSections`/`skippedChunks` (opcionais); a inspeção que falha LANÇA; tamanho lembrado
  `offline-size2`.
- Testes: `pe52-transparent-pending` (6), `r104-nav-busy` (3), `pe53-offline-plan`, `e2e-pe52-view` (3),
  `e2e-pe53-offline` (1); `e2e-pe47-entry` importa `MISS_IMAGE_URL`; `e2e-oncall-pe51-53` (3, portas 6990–6999).
- Pendente: "Baixar extras e galeria" à parte na tela de Capítulos.

## Depois da F8 — R1-03, avisos de teto em rede normal (trilha TETO, plantão f8m; 02/11/2026)

Investigação, **0 mudança de código**: o critério de regressão real do S0 (a e8f44aa com mais avisos/incompletas que a
90f5214 no mesmo repro e máquina em ≥ 2 de 3 rodadas, explicado por uma linha da e8f44aa) **não foi atingido**.

### Repro (sintético, privado em `local/.cache/f8m/teto/r103.mjs`; portas 7040–7043)

- Projeto sintético: 40 slides com fundo 1920×1080 (webp, 1º nível), 4 imagens 400×600 e uma fala em 5 fontes livres
  alternadas; título desenhado. Dois players já montados (e8f44aa e 90f5214), cada um em site comum e itch
  (`packMedia: 'always'`, 55 pacotes). Edge headless (`msedge`), 800×360 celular, Service Worker permitido, servidor
  local (rede NORMAL). Entrada DIRETA por `__vnbobo.goto` saltando de 7 em 7 (nunca o slide pré-carregado); variantes
  em sequência (`SEQ`) e com um `goto` abandonado 40 ms antes do medido (`RAPID`, a fila FIFO/`follow` com navegação
  cortada no meio do `prepare`). Mede por entrada `timing.fetchMs` (resolver + `prepare`), `readyMs`, o orçamento do
  `ready` (4000 − fetchMs) e `<img>` incompletas; avisos pelo console/`errors()`, com retrato do DOM e das fontes no
  instante do aviso.

### Medido (02/11/2026; Windows 11, 12 núcleos, máquina compartilhada com outra sessão, CPU ~15–35 % fora as rodadas)

| Carga (rodadas) | itch e8f44aa | itch 90f5214 | comum e8f44aa | comum 90f5214 |
| --- | --- | --- | --- | --- |
| livre (9 itch / 3 comum) | 1 slide com aviso em 1 de 9 rodadas, 0 incompleta | 0 / 0 | 0 / 0 | 0 / 0 |
| CPU 4× pelo CDP (3) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| ocupada, 12 processos (3) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| livre, `goto` abandonado (8 / 7) | 6 slides com aviso em 1 de 8 rodadas, 0 incompleta | 0 / 0 | — | — |
| livre, em sequência (1) | 0 / 0 | 0 / 0 | 0 / 0 | 0 / 0 |

- Mediana por entrada 322–466 ms nos dois players (1,9–2,0 s com o `goto` abandonado, que espera o 1º acabar); o
  `prepare` (fetchMs) ≤ 793 ms em toda entrada de todas as rodadas (orçamento mínimo do `ready` 3.207 ms); `readyMs`
  com cauda de 1,3–2,8 s nos DOIS players (o fundo 1920×1080 decodificado na hora com o SW baixando em paralelo).
- As 2 rodadas com aviso (as duas da e8f44aa, ambas a 1ª depois de encerrar processos meus): o `prepare` levou ≤ 28 ms
  em todas as entradas (fetchMax 27,5 e 22,8 ms) — o tempo inteiro ficou no `ready()` (render: `decode()` das imagens e
  as fontes), que não mudou na e8f44aa. No retrato do aviso as 5 imagens estavam completas (`blob:`, larguras certas) e
  nenhuma fonte em `loading`; na rodada `RAPID` os avisos vieram espaçados de ~40 s, com um `goto` de 46,8 s e o
  timer de 4000 ms disparando com 235 ms de atraso — o navegador/a máquina parados, não a fila. Nas outras 21 rodadas
  da e8f44aa (e nas 22 da 90f5214), 0.

### Causa medida e decisão

- **Não é regressão da e8f44aa.** As linhas da e8f44aa que mexem na entrada (`backgroundAssetIds`, o `prepare` do
  fundo primeiro, `leadPacks`/`follow` em `media-packs.ts`) só atuam no `prepare`; nas entradas com aviso o `prepare`
  acabou em ≤ 28 ms. No site comum não há `prepare` (o `loadEntry` volta na 1ª linha, caminho idêntico ao da
  90f5214) e o R1-03 também apareceu lá na campanha. A análise da fila não acha bloqueio: o `follow` só espera
  `leadPacks`, que é limpo no `finally` do `prepare` líder, e os pacotes do líder nunca são `follow` (o `load` tira a
  marca); o `goto` abandonado (8 rodadas) não prendeu a fila (fetchMax 165 ms).
- **Causa: carga.** O `ready()` de uma entrada direta (sem pré-carga) decodifica o fundo grande e espera as fontes; com
  a CPU dividida (a campanha da revisão rodou com a máquina carregada, 50–63 min) a cauda de 1,3–2,8 s medida aqui nos
  dois players passa dos 4000 ms em raras entradas. O aviso já é o comportamento declarado (PE46: as imagens ainda não
  decodificadas ficam invisíveis e entram com esmaecer; nenhuma imagem incompleta nas amostras daqui).
- Sem teste novo (sem conserto). Se reaparecer com a máquina LIVRE no jogo, medir `timings()` do slide (fetchMs ×
  readyMs): fetchMs alto = a fila (esta trilha); readyMs alto = render/fontes (pedido ao dono do `render`).

### Pedidos

- Nenhum.

### Portão

- Esta trilha só mudou este arquivo (nenhum código). `npm run gate -- player --paths packages/player/CONTRACT.md`
  (02/11, máquina carregada, 78 min, a STAGE mexendo no runtime ao mesmo tempo): typecheck ok; testes com 9 falhas de
  TEMPO e 46 workers que não subiram. Rodados de novo sozinhos: `pe49-offline-plan` 1/1, `e2e-vn` 12/12,
  `e2e-f8-ac-roteiros` 6/6, `e2e-pe47-entry` 5/6 (outro caso, de tempo, o "Carregar (slot) … ≤ 1 s"; os 3 da rodada
  cheia passaram). `e2e-pe46-reveal` é um dos instáveis sob carga já declarados. O prettier acusa este `.md`, mas
  ele já estava fora do prettier na HEAD (as tabelas compactas da casa). Por isso o arquivo não foi formatado inteiro.

## Depois da F8 — fechamento do plantão PE54 + R1-02 + R1-03 (02/11/2026)

- e2e novo `test/e2e-oncall-pe54.test.ts` (Edge, `vnbobo export --itch --agrupar-midia`, servido sem Range, portas
  7090–7099): pausa › Carregar frio em Slow 4G com cache desligado no slide do grupo palco e no da CG grande → 0
  amostra revelada (fala/▶) antes do fundo/da CG, 0 bloco azul 2×2, "Carregando…" sem buraco, revelação ≤ 16 s; rede
  normal, entrada direta em 13 slides → 0 aviso de teto, 0 imagem incompleta, mediana do `totalMs` ≤ 1.500 ms
  (limite declarado; medido 309–421 ms).
- Nota da verificação da TETO: os 2 avisos da `e8f44aa` caíram no 1º contexto da rodada (Edge frio); com a ordem dos
  sites em rodízio completo ficaram em 0 nos dois players. A mediana de ~2 s da variante RAPID é do retry de 1,5 s do
  próprio script, não espera do player.
- `src/**` sem mudança neste plantão.
