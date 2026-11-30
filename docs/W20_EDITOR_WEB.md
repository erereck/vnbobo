# W20 — Editor do VNbobo como SITE (GitHub Pages)

Desenho da etapa S0 (30/11/2026). Alvo: `https://erereck.github.io/vnbobo/editor/`, para 2 pessoas criarem jogos no
Chrome/Edge do PC sem baixar nada. O celular não é alvo do editor. O **pacote portátil continua o modo completo** e não
pode regredir: tudo abaixo é ADITIVO e fica atrás de uma checagem única de modo.

Fatos de partida (medidos antes, não refazer): o build `packages/editor/dist` (base `./`) servido como estático puro
carrega e mostra a tela Abrir; F5 roda em processo (`preview/session.ts` + `preview/doc-source.ts`, sem servidor);
"Novo › Criar" dá "Não foi possível criar a pasta do projeto (404)" porque `uiNewProject` vai ao servidor.

O que o código já tem e é reaproveitado: `io/directory-source.ts` (qualquer `FileSystemDirectoryHandle`, inclusive o
OPFS — é assim que os e2e injetam pastas), `io/new-project.ts` (`createProjectInFolder`, `writeNewProject` com o commit
em duas fases), `io/templates.ts` (modelos embutidos no bundle), `io/recents.ts` (handles no IndexedDB, OPFS incluso),
o diário/recuperação (IndexedDB + `localStorage`), a trava entre abas (`navigator.locks`), as cores exatas na pasta
(`image-tools/bake-folder.ts`, Worker com o `applyColorOps` do build), o importador puro I1 num Worker
(`import/import.worker.ts`) com o escritor de pasta (`import/writer.ts` `folderWriter`), a troca de artes (`art-swap/`,
só navegador) e as partes puras de publicação (`publish/sanitize.ts`, `publish/saves.ts`, `publish/version.ts`,
`@vnbobo/deploy/browser`, `@vnbobo/verify`, `@vnbobo/assets/color-ops`).

---

## 1. Modo site: uma checagem só

**Decisão:** o modo é fixado NO BUILD, não descoberto em tempo de execução.

- `editorConfig({ site: true })` (`packages/editor/vite.config.ts`) define `__VNBOBO_SITE__ = true` (`define` do Vite) e
  `sourcemap: false`; o build normal (portátil, `npm run dev`, e2e de sempre) define `false`.
- Módulo NOVO `src/app/host.ts`: `hostMode(): 'server' | 'site'` e `hasServer(): boolean`, lidos do `define`, com
  `setHostModeForTests(mode)` para o Vitest. É o ÚNICO lugar que decide; ninguém mais testa 404 nem `fetch` para saber.
- Motivo: uma sonda (`GET /__vnbobo/api/projects`) no GitHub Pages é um 404 no console a cada abertura (critério "0 erro
  de console/404") e um atraso na 1ª tela; no portátil o `false` vira constante e o código do site sai pelo
  tree-shaking — o bundle do portátil fica igual. Desvantagem aceita: o `packages/editor/dist` servido como estático
  continua sendo o editor "de servidor" (só o build do site é o modo site).
- Filtro central: as contribuições recolhidas por `app/collect.ts` (`*.backstage.tsx`, `*.status.tsx`, controles da
  faixa, comandos, sobreposições) ganham o campo opcional `needsServer?: true`; com `!hasServer()` o `collect` as
  descarta. Cada dono só marca a sua (uma linha) — sem `if` espalhado pela interface.
- O que muda na interface no modo site:
  - Arquivo › Novo: destino padrão **"Neste navegador"** (botão primário) e "Numa pasta do computador…" (secundário).
  - Arquivo › Abrir: **Projetos neste navegador** no lugar de "Projetos locais"; Recentes; "Abrir pasta…";
    "Importar projeto (.zip)…"; "Importar do PowerPoint…". Sem "Exemplos" do servidor.
  - Uma faixa discreta no topo do Arquivo: "Você está usando o VNbobo no navegador. Os projetos ficam guardados neste
    navegador — use Exportar projeto (.zip) para ter uma cópia." (link "Baixar o VNbobo para Windows" = release do
    repositório público).
  - Título da janela/aba: "VNbobo (navegador)".

## 2. Onde ficam os jogos sem servidor

### 2a. "Projetos neste navegador" (OPFS) — o padrão

- Raiz: `navigator.storage.getDirectory()` → pasta `vnbobo-projetos/` → uma subpasta por projeto, nome = ID do projeto
  (`projectSlug(título, ocupados)`, o mesmo do servidor). Dentro, a pasta de projeto novelo/1 de sempre (o mesmo
  `editor.json` `owned`). O nome `vnbobo-projetos/` isola de outros sites do mesmo domínio (`erereck.github.io` é a
  origem de TODOS os Pages do usuário, inclusive jogos publicados lá).
- Módulo NOVO `src/io/browser-projects.ts` (sobre um `DirHandleLike` mínimo, testável com o handle falso dos testes):
  - `listBrowserProjects()` → `{ id, title, slides?, state, modifiedAt, bytes }` lendo `project.json` + `editor.json`;
    pasta sem `project.json` legível aparece como "Projeto danificado" com Excluir (nunca some calada);
  - `createBrowserProject(template, title)` → `createProjectInFolder` na subpasta nova (reusa o caminho da pasta);
  - `openBrowserProject(id)` → `createDirectorySource(handle, { key: 'nav:<id>', label: '<título> (navegador)',
    fontCssBase: './fonts/fonts.css' })` — `createDirectorySource` ganha a opção `key` (hoje a chave `dir:<nome>` de
    duas pastas com o mesmo nome colidiria na trava/diário);
  - `renameBrowserProject(id, título)` = muda o **título** (`project.title` pelo comando de sempre se aberto, senão
    reescreve o `project.json` pelo commit em duas fases). O ID/pasta NÃO muda (IDs estáveis; saves do jogador e
    diário são por ID/`uid`);
  - `deleteBrowserProject(id)` = pergunta antes ("Excluir "<título>"? Ele será apagado deste navegador e não dá para
    desfazer. Exporte um .zip antes se quiser guardar." — Excluir / Cancelar), recusa o projeto ABERTO em outra aba
    (trava do `uid`), `removeEntry(id, { recursive: true })`, tira dos Recentes e apaga o diário do `uid`.
- `navigator.storage.persist()` pedido na 1ª criação/importação (o diário já pede); o resultado aparece na página Abrir
  ("Guardado de forma permanente" ou "O navegador pode apagar se faltar espaço").
- `navigator.storage.estimate()` na página Abrir: "Espaço usado: 12 MB de ~40 GB". Acima de 80 % da cota: aviso em
  amarelo; gravação que falha por cota (`QuotaExceededError`) vira mensagem clara ("Sem espaço neste navegador: exporte
  e exclua projetos antigos").
- Recarregar a página reabre o projeto: ao abrir, a URL vira `?project=nav/<id>` (`history.replaceState`);
  `initialFromUrl` (`main.tsx`) aceita a raiz `nav` além de `local|fixture`. Projeto que não existe mais = tela inicial
  com aviso.
- Aviso fixo na página Abrir: **"Limpar os dados de navegação deste site apaga os projetos guardados no navegador.
  Exporte um .zip de cada projeto de vez em quando."**

### 2b. "Pasta do computador" (já existe)

`showDirectoryPicker({ mode: 'readwrite' })` como hoje (Novo, Abrir pasta, Salvar como, Recentes com
`requestPermission` no clique). Continua a opção para quem quer os arquivos à vista. Sem mudança de código além do
`fontCssBase` do modo site.

### 2c. Exportar / Importar projeto (.zip) — nos DOIS modos

- Módulo NOVO `src/io/project-zip.ts` (puro + `fflate`, que já é dependência do editor):
  - `exportProjectZip(source)`: lista (`sourceList`) e lê (`fs.read`) todos os arquivos do projeto, sem `.tmp`, sem o
    manifesto de gravação; grava o que estiver pendente ANTES (`uiSave`; com mudança não salva pergunta "Salvar antes
    de exportar?"). Zip com UMA pasta na raiz (`<id>/project.json`, …) — descompactado dentro de `Documentos\VNbobo` do
    portátil, o projeto aparece em "Projetos locais". Nome do arquivo: `<id>.zip`. Mídia `store` (sem recompressão),
    JSON deflate. Baixado por `<a download>` com URL `blob:`.
  - `importProjectZip(file, destino)`: aceita `project.json` na raiz do zip ou dentro de UMA pasta; caminhos pelo
    `assertSafePath` (sem `..`, sem absoluto); limites (≤ 2 GB descompactado, ≤ 20.000 arquivos, razão de compressão
    absurda = recusa); `validateProject` + validação das seções ANTES de gravar; grava numa pasta NOVA pelo commit em
    duas fases. Mesmo ID já existente → ID novo (`projectSlug`); mesmo `uid` de um projeto deste navegador → pergunta
    "Substituir" / "Criar uma cópia" (cópia = `uid` novo, como o Salvar como).
- Destinos: modo site → "Projetos neste navegador"; portátil → servidor (`createDevProject` + `fs` do `dev-source`).
  Ida e volta portátil ⇄ site sem perda é critério de aceite.
- Entradas: Arquivo › Abrir › "Importar projeto (.zip)…" e Arquivo › **Exportar** (página nova do Backstage com
  "Exportar projeto (.zip)"; no modo site também na linha do projeto em "Projetos neste navegador").

## 3. Publicar sem servidor: o site do jogo gerado no navegador

**Decisão:** o mesmo player publicado, montado no navegador, baixado como `.zip`. Dois botões na janela Publicar do
modo site: **"Baixar site (.zip)"** (para GitHub Pages/Cloudflare/Netlify) e **"Baixar para o itch.io (.zip)"**.

- Quando: `publishTarget(env) === null` (sem local no servidor — modo site, ou pasta do computador no portátil, que hoje
  só recebe a mensagem "use Salvar como…") → caminho web. No portátil com projeto do servidor nada muda.
- Passos (`src/publish/web/`, NOVO; orquestra num Worker `publish.worker.ts` para não travar a janela):
  1. `flushPending` + `uiSave` (lê o GRAVADO, como o servidor); confiança dos scripts como hoje;
  2. projeto com módulos de script (`scripts/`) → **recusa explicada** neste modo ("Scripts precisam do VNbobo no
     computador para virar site") — o navegador não tem o empacotador/removedor de tipos; os modelos não têm scripts;
  3. `neutralizeDanglingRefs` (`publish/sanitize.ts`) + `verifyProject` (`@vnbobo/verify`, `freeFontFamilies` do índice
     de fontes) — bloqueio = recusa com os motivos (mesmo texto da janela);
  4. versão do conteúdo: `contentIdsOf`/`savesImpact` contra os IDs da ÚLTIMA geração deste projeto neste navegador
     (tabela nova `published` no Dexie, chave `uid`; versão do esquema +1); subir = `raiseContentVersion` + gravar;
  5. núcleo PURO do build (extraído, ver abaixo): `publishedProject`, `publishReplacer`, `chunkSections`,
     `hashedChunkFileName` (com `sha256Hex` puro do `@vnbobo/format`), tabelas, `BuildManifest` validado
     (`validateBuildManifest`), `projectSha256`, `injectHead`/`headTags`, `rewriteWebManifest`, `updateSwRevisions`,
     `withPlayerCsp`/`indexHtmlCspProblems`, `deployKitFiles`;
  6. imagens: o plano PURO (`planImages` + `withThemeImages` + `thumbCandidates`) dá as variantes; cada uma:
     - com `colorOps`/efeito artístico → assada pelo Worker das ferramentas de imagem (o mesmo `applyColorOps`);
     - sem operação: os bytes ORIGINAIS quando já são web (PNG/JPEG/WebP/GIF/SVG seguro) e cabem no tamanho pedido;
       maiores que 1,5× o tamanho exibido (`outputSize`) → reduzidas por `OffscreenCanvas` (`convertToBlob` WebP 0,8; fica
       o menor entre original e reduzida); BMP → `decodeBmp` puro → WebP; WMF/EMF/`.wdp` → fora, com aviso (como o build);
     - nome `media/<chave>.<sha8>.<ext>` como o `@vnbobo/assets`; miniaturas de save (`thumbs`) por canvas 320 px WebP
       (sem caber em 30 KB = sem miniatura, como o build).
     Diferença conhecida para o portátil: sem `sharp` (WebP do Chrome em vez do libvips, sem tirar alfa opaco, JPEG sem
     reprocessar) — os JSON publicados são os MESMOS bytes; a mídia pode pesar diferente.
  7. áudio/vídeo: **como estão** (sem AAC/ffmpeg), com o aviso de peso que o portátil já mostra quando não há ffmpeg
     (WAV grande = aviso com o tamanho);
  8. fontes: as famílias exigidas (`requiredFaces` + citadas direto, regra do `buildFonts`) vêm do índice de fontes do
     site do editor (`./fonts/index.json`: família → faces → arquivo `.woff2` + bloco `@font-face` pronto + licença);
     `game/fonts/fonts.css` = concatenação na ordem do `buildFonts`; fontes próprias do projeto com licença declarada →
     copiadas (formato pelo `sniff`);
  9. player: `./player/files.json` (lista com tamanho e sha256, gerada no build do site) → cada arquivo baixado do
     PRÓPRIO site do editor (`./player/…`) e posto na raiz do site do jogo (`LICENSES.txt` incluso, sem `.map`);
  10. zip (`fflate`, determinístico: ordem dos caminhos, data = `builtAt`): **site comum** = site + kit
      (`.nojekyll`, `_headers`, `vercel.json`, `.github/workflows/deploy.yml`, `PUBLICAR.md` com o texto do modo site:
      "arraste a pasta para Netlify Drop / Cloudflare Pages ou envie ao GitHub") + `game/retained.json` vazio;
      **itch.io** = sem o kit, licenças das fontes juntas em `game/fonts/LICENSES.txt`, conferido contra
      `TARGET_LIMITS['itch-zip']` (`@vnbobo/deploy/browser`). Passou de 1.000 arquivos → recusa explicada (os pacotes de
      mídia do PE43 são Node; portar fica pendente — um jogo feito por 2 pessoas no navegador não chega perto);
  11. resultado na janela: peso total, arquivos, avisos, o `ITCH_GUIDE`/passo a passo e "Baixar de novo".
- **Extração do núcleo puro** (o arquiteto delegou): `packages/cli/src/site-core.ts` (sem `node:`; exportado como
  `@vnbobo/cli/site-core`) recebe de `commands/build.ts` as funções puras acima e as constantes que elas usam
  (`CLI_CONFIG.chunkSlides` etc.); `build.ts` passa a IMPORTAR de lá (uma implementação só). `@vnbobo/assets` ganha
  `./plan` (plan + config + `withThemeImages` + `thumbCandidates`, que saem de `build.ts`/`thumb.ts` para
  `plan.ts`/`thumb-plan.ts`) — `tsconfig.src.json` de cada um passa a checar que esses arquivos não usam Node.
  Prova de fidelidade: o MESMO projeto sintético pelo `vnbobo build` e pelo núcleo web → `game/project.json`, pedaços e
  `data/` byte a byte iguais; `build.json` igual fora de `images/media/thumbs/totalBytes/builtAt/engine`.
- Sem capa de prévia de link (Open Graph) no modo site: ela precisa do endereço final e do `sharp`; o `PUBLICAR.md`
  explica. Sem varredura do catálogo de originais (o catálogo é `local/`, não existe no site; `publishedProject` já tira
  `import`/`origin`/`derivedFrom`).
- **Contas de publicação (GitHub/Cloudflare/Vercel por API) ficam FORA do modo site** (`needsServer`): as APIs de
  Cloudflare/Vercel e o `git` do GitHub não aceitam chamadas do navegador (CORS); a API REST do GitHub aceitaria, mas com
  limite de criações por hora e com o TOKEN guardado no navegador (sem o cofre DPAPI do portátil) — risco que não vale.
  Explicação na janela: "Publicar direto numa conta só no VNbobo para Windows. Aqui: baixe o .zip e envie ao site."

## 4. O que some ou vira explicação no modo site

| Função | Modo site | Motivo |
| --- | --- | --- |
| Jogar no Celular (QR) | **explicação** (o botão abre: "No navegador não dá para abrir o jogo no celular pela rede. Publique (.zip → itch.io/Pages) e abra o link no celular, ou use o VNbobo para Windows.") | o navegador não abre servidor na rede local |
| Contas de publicação | **some** (`needsServer`) + frase na janela Publicar | CORS/tokens (item 3) |
| Atualizar do roteiro | **some** | o compilador do roteiro roda no Node (`dev/screenplay-route.ts`) |
| Scripts TS (tipos, verificação, prévia de scripts) | o Editor de Scripts **continua** (ler/editar/gravar, realce, completar pelo `api.generated.ts`); sem tipos do servidor, sem prévia dos scripts na F5 (cartão Vencer/Perder/Pular, como projeto sem confiança) e Publicar recusa projeto com scripts; faixa no Editor de Scripts: "No navegador os scripts não rodam na prévia nem são publicados." | o empacotador/`stripTypeScriptTypes` é Node; nenhum removedor de tipos para navegador instalado |
| Importar do PowerPoint | **fica** (I1 puro no Worker `import.worker.ts`, gravação pelo `folderWriter` numa pasta NOVA em "Projetos neste navegador"); perfil "O do projeto" (lido no servidor) sai — ficam "Genérico" e "Arquivo de perfil…" | núcleo puro + escritor de pasta já existem; `run.ts` ganha o alvo `{ kind: 'browser' }` |
| Trocar artes em lote | **fica** | já é só navegador (`art-swap/services.ts`) |
| Ferramentas/efeitos de imagem, cores exatas | **ficam** | Workers do navegador |
| Atualizações do portátil | **some** (barra de status, Opções, janela) | não há pacote para atualizar; o site se atualiza sozinho |
| Lista "Projetos locais" / "Exemplos" do servidor | **troca** por "Projetos neste navegador" | — |
| Vigia "VNbobo fechado" (`server-watch`) | **não instala** | sem servidor não há o que vigiar |
| Prévia do site publicado ("abrir o site gerado") | sai; o resultado é o .zip | não há servidor estático local |

O implementador confere com o e2e que NENHUM pedido a `/__vnbobo/` sai da página no modo site (lista dos `fetch` hoje:
`io/dev-source`, `io/server-watch`, `code/client`, `deploy/client`, `publish/client`, `preview/phone`,
`screenplay/client`, `update/client`, `import/run`/`writer` — cada um atrás de `hasServer()` ou da contribuição marcada).

## 5. Build do Pages

- `npm run build:site` → `node scripts/build-site.ts` (NOVO), saída em **`dist/site/`** (já ignorada pelo git e pelo
  Prettier por `dist/`; `site/` fica só com a fonte versionada — nada gerado se mistura a ela):
  1. `vite build` do player (`packages/player`) → `packages/player/dist`;
  2. `vite build` do editor com `editorConfig({ site: true, outDir: 'dist/site/editor' })` (sem sourcemap);
  3. `dist/site/editor/player/` = `packages/player/dist` sem `*.map` + `files.json`;
  4. `dist/site/editor/fonts/` = os `.woff2` (subconjuntos `latin` + `latin-ext`) de TODAS as famílias de `WEB_FONTS`
     (`locateFontFiles`), `fonts.css` com todos os `@font-face` (o navegador só baixa a face que um texto usa) e
     `index.json` (para o Publicar) + as licenças de cada família. Só fontes livres do `@vnbobo/fonts` (regra 4);
  5. `dist/site/` recebe `site/index.html` (e o que mais houver em `site/`).
  O script não lê `local/` (regra 2) e termina conferindo: `index.html` do editor existe, nenhum `.map`, nenhum caminho
  `C:\`/`/Users/` nos textos, tamanhos impressos (MB por pasta).
- `site/index.html` ganha o botão principal **"Abrir o editor no navegador"** (`./editor/`, alvo ≥ 44 px) com a linha
  "Chrome ou Edge no computador. Os projetos ficam no seu navegador; exporte .zip para guardar." O botão de baixar o
  portátil continua.
- `.github/workflows/pages.yml`: guarda `if: github.repository == 'erereck/vnbobo'` MANTIDA; `paths` passa a incluir
  `packages/**`, `scripts/build-site.ts`, `package.json`, `package-lock.json`; passos `actions/checkout@v4` →
  `actions/setup-node@v4` (`node-version: 26`, a versão local; `cache: npm`) → `npm ci` (o `ffmpeg-static` baixando
  no `postinstall` é inofensivo; se falhar, `npm ci --ignore-scripts` — nenhum passo do build do site usa script de
  instalação) → `npm run build:site` → `upload-pages-artifact` com `path: dist/site` → `deploy-pages`. O
  `package-lock.json` já lista os binários linux (`@rolldown/binding-linux-x64-gnu`, `lightningcss-linux-x64-gnu`,
  `@img/sharp-linux-x64`) — conferido.
- `scripts/build-site.ts` e o `pages.yml` entram na exportação pública (`tools/privacy`, lista do que vai) — conferir.
- **PWA/offline do editor: NÃO nesta rodada.** Motivos: (1) um service worker no escopo `/vnbobo/editor/` serviria um
  editor VELHO depois de cada publicação do Pages até a 2ª visita — com diário e trava de abas entre versões diferentes
  do editor, risco de gravação com código desatualizado; (2) o player fica DENTRO de `editor/player/` e o próprio
  player publicado registra service worker — escopos aninhados confusos; (3) as 2 pessoas têm internet; (4) quem quer
  offline tem o portátil. Reavaliar quando houver pedido (o `vite-plugin-pwa` já está instalado).

## 6. Divisão do trabalho (UM implementador, nesta ordem)

1. **Modo** — `packages/editor/vite.config.ts` (`site`, `define`, sourcemap), `src/app/host.ts` (novo),
   `src/vite-env.d.ts` (declaração do `__VNBOBO_SITE__`), `src/app/collect.ts` + tipos das contribuições
   (`needsServer`), testes `test/w20-host.test.ts`.
2. **Projetos no navegador** — `src/io/browser-projects.ts` (novo), `src/io/directory-source.ts` (opção `key`),
   `src/io/recents.ts` (registro `nav:`), `src/main.tsx` (`?project=nav/<id>` e `replaceState` na abertura),
   `src/app/backstage/actions.ts` (`uiNewProject` com `'browser'`, `uiOpenBrowser`, renomear, excluir),
   `src/app/backstage/Forms.tsx` (Novo/Salvar como: "Neste navegador"), `src/app/backstage/Backstage.tsx` (página
   Abrir: Projetos neste navegador, espaço, avisos), `src/io/new-project.ts` (`SaveAsTarget` `browser`), testes com o
   handle falso (`test/w20-browser-projects.test.ts`).
3. **Zip do projeto** — `src/io/project-zip.ts` (novo), entradas no Backstage (Abrir › Importar, página Exportar),
   portátil incluso; testes (`test/w20-project-zip.test.ts`: ida e volta byte a byte, caminho perigoso, zip-bomba,
   `uid` repetido).
4. **Fontes do modo site** — `fontCssBase: './fonts/fonts.css'` nas fontes de pasta/navegador quando `!hasServer()`
   (`io/assets.ts`/`directory-source.ts`).
5. **Cortes do modo site** — marcar `needsServer` em `deploy/accounts.backstage.tsx`, `screenplay/*.backstage.tsx` e
   `*.status.tsx`, `update/*` (status, opções, sobreposição), `preview/phone*` (vira explicação), `io/server-watch`
   (não instala), `code/*` (faixa de aviso; `scriptsStatus` não chama), `import/run.ts`/`state.ts` (alvo `browser`,
   sem perfil do servidor), `publish/flow.ts` (sem `status` do servidor).
6. **Núcleo puro do build** — `packages/cli/src/site-core.ts` (novo) + `commands/build.ts` importando dele +
   `package.json` (`./site-core`) + `tsconfig.src.json`; `packages/assets/src/plan.ts`/`thumb-plan.ts` (+ `./plan`);
   testes de fidelidade (`packages/cli/test/site-core.test.ts`: mesmo projeto → mesmos JSON).
7. **Publicar no navegador** — `src/publish/web/{site.ts,images.ts,fonts.ts,player.ts,zip.ts,publish.worker.ts}`
   (novos), `src/publish/flow.ts` (caminho web quando `publishTarget` é `null`), `src/publish/publish.overlay.tsx`
   (dois botões de download, frase das contas), Dexie `published` (`src/io/idb.ts`, versão +1); testes Node do núcleo
   web com Blobs sintéticos.
8. **Build do site** — `scripts/build-site.ts` (novo), `package.json` raiz (`build:site`), `site/index.html` (botão),
   `.github/workflows/pages.yml`, conferir a lista de exportação pública em `tools/privacy`.
9. **E2E e medidas** — `packages/editor/e2e/W20-site.ts` (novo): `npm run build:site`, `serveStatic` da CLI (ou
   `node:http` simples) servindo `dist/site/` num SUBCAMINHO `/vnbobo/` (como o Pages), Edge headless
   (`playwright-core`, `channel: 'msedge'`), portas 6800–6899, saídas em `local/.cache/w20/`.
10. **Registro** — `packages/editor/CONTRACT.md` (seção W20: o que mudou, decisões, números, mudanças em arquivos de
    arquiteto: `vite.config.ts`, `collect.ts`, `package.json`s, `scripts/`, `pages.yml`), `docs/COMO_USAR.md` (seção
    "Usar no navegador"), `npm run gate -- editor --paths …` e `-- cli`/`-- assets` verdes.

## 7. Critérios de aceite (medíveis)

Todos no Edge headless contra `dist/site/` servido como ESTÁTICO PURO (sem nenhuma rota do VNbobo), em `/vnbobo/editor/`:

1. **Novo no navegador**: Arquivo › Novo › Novela visual › "Neste navegador" → projeto aberto em ≤ 3 s; editar o texto de
   uma fala → Ctrl+B → "Salvo" → **recarregar a página** → o MESMO projeto reabre sozinho (`?project=nav/<id>`) com a
   fala editada; a pasta existe no OPFS em `vnbobo-projetos/<id>/` com `editor.json` `owned`.
2. **F5** roda o jogo (título → Novo jogo → 1ª fala) sem pedido de rede além dos arquivos estáticos do editor.
3. **Projetos neste navegador**: lista o projeto com título; renomear muda o título e mantém o ID; excluir pergunta, e
   depois some do OPFS, dos Recentes e do diário.
4. **Zip do projeto**: Exportar .zip → Importar .zip num CONTEXTO NOVO do Edge (outro perfil) → o mesmo projeto (todos
   os arquivos byte a byte); o mesmo zip descompactado na pasta de projetos do servidor de testes abre no
   modo servidor (ida e volta portátil ⇄ site).
5. **Inserir mídia**: Inserir › Imagens (PNG sintético) e Inserir › Áudio como música de fundo (OGG/MP3 sintético),
   Ctrl+B, recarregar: imagem no palco e áudio no projeto.
6. **Publicar**: "Baixar site (.zip)" → zip baixado (evento `download`) → descompactado em `local/.cache/w20/` → servido
   por estático puro → o player abre, "Novo jogo", avança até a 1ª ESCOLHA, a imagem inserida aparece e a música está
   no `build.json` (`media`) e é pedida com 200; `validateBuildManifest` sem erro; 0 erros de console/HTTP no player.
   "Baixar para o itch.io (.zip)" → sem kit, com `game/fonts/LICENSES.txt`, dentro de `TARGET_LIMITS['itch-zip']`.
7. **Fidelidade**: o projeto do item 1 publicado pelo navegador e pelo `vnbobo build` → `game/project.json`, pedaços e
   `data/` iguais byte a byte (teste Node com o núcleo `site-core`).
8. **Silêncio**: em todo o roteiro, **0 erros de console e 0 respostas ≥ 400** na página do editor, e **0 pedidos a
   `/__vnbobo/`**; nenhum item de Contas, Atualizar do roteiro, Atualizações; "Jogar no Celular" mostra a explicação.
9. **Peso e tempo** (registrados no CONTRACT): tamanho de `dist/site/editor` em MB (meta ≤ 25 MB no disco, sem `.map`;
   separados editor / player / fontes) e transferido na 1ª abertura (meta ≤ 3 MB); **1ª abertura** (cache frio,
   navegação → tela inicial interativa) — meta ≤ 4 s no estático local, mediana de 5.
10. **Portátil não regride**: `npm run gate -- editor` (e `cli`, `assets`) verde; os e2e do servidor já existentes de
    Novo/Salvar/Publicar (`E02-server`, `E13-publish` ou `F7-D2-publish`) verdes; o bundle do build normal não contém
    o código do modo site (busca por um texto exclusivo, ex. "Projetos neste navegador", no `packages/editor/dist`
    deve dar 0 — confirma o tree-shaking).

## 8. Riscos

- **Origem compartilhada**: `erereck.github.io` é a mesma origem de qualquer outro Pages do usuário (inclusive jogos
  publicados lá): OPFS/IndexedDB/`localStorage` são vizinhos. Nomes próprios (`vnbobo-projetos/`, banco do editor) evitam
  colisão; "limpar dados do site" apaga tudo junto — por isso o aviso e o Exportar .zip.
- **Perda de dados**: navegador pode despejar o OPFS sem `persist()` concedido; mitigação = pedir, mostrar o estado,
  lembrar de exportar.
- **Memória no Publicar**: o zip é montado em memória (Blob). Jogos de centenas de MB (importados do PowerPoint) podem
  estourar; acima de 500 MB de mídia o Publicar avisa e recomenda o portátil.
- **Diferença de mídia** web × portátil (WebP do Chrome vs. `sharp`, sem AAC): pesos maiores; avisado.
- **CI**: `npm ci` no Ubuntu com o lock feito no Windows — conferido que os binários linux estão no lock; o `ffmpeg-static`
  baixa no `postinstall` (se o CI falhar aí, `--ignore-scripts`).
- **Extração do núcleo do build** mexe no `vnbobo build` (dono T11): a fidelidade byte a byte do item 7 e os testes da CLI
  protegem.

## 9. Fechamento (30/11/2026)

A verificação adversarial (R1, Edge real, `local/.cache/w20/R1.json`) não achou críticos nem altos; 3 médios e 5 baixos.
Todos os médios e os baixos baratos foram corrigidos, cada um com teste (`packages/editor/test/w20-fixes.test.ts`) e
conferido no Edge (`local/.cache/w20/r1/r2.ts` → `r2.json`).

| Achado | Resolução |
| --- | --- |
| R1-01 (médio) Salvar sem espaço mostrava a frase crua do navegador | `friendlyIoError` reconhece `QuotaExceededError` (`io/errors.ts`, `isQuotaError`/`QUOTA_TEXT`, que `browser-projects.ts` reexporta): "Não foi possível salvar. Sem espaço neste navegador: exporte (.zip) e exclua projetos antigos. Nada foi perdido…". |
| R1-02 (médio) `persist()` negado, projetos despejáveis sem orientação | A página Abrir ensina a pedir ao navegador para não apagar (favoritos/instalar como aplicativo) e um lembrete de cópia aparece após 7 dias sem exportar um .zip (`io/backup-reminder.ts`, `localStorage` só como conveniência; o relógio começa no 1º projeto, exportar zera). |
| R1-03 (médio) Aba aberta durante republicação: Worker/pedaço 404 sem dizer o que fazer | `vite:preloadError` (`installStaleGuard`) e as mensagens de Worker morto (verificador, importador, Mapa do Jogo) dizem para salvar e recarregar (`io/stale.ts`). |
| R1-04 (baixo) "Criar uma cópia" deixava o mesmo `id`/título | `renameCopy`: a cópia ganha o `id` da pasta nova e o título "… (cópia)" (nos dois modos). |
| R1-05 (baixo) Zip com asset faltando abria sem aviso | `readProjectZip` devolve `missingAssets`; a importação avisa ("O .zip não trouxe N arquivos…"); o projeto abre mesmo assim. |
| R1-06 (baixo) Editor no celular sem aviso | `DesktopNotice`: abaixo de 720 px de largura (só no site) aparece "O editor é para o computador", com "Voltar à página do VNbobo" e "Continuar assim mesmo". |
| R1-07 (baixo) "1 slides" e título da janela repetido | singular na lista; `shownLabel` tira o título repetido do rótulo da origem. |
| R1-08 (pré-existente) | e2e E02/E13 e 9 testes de dados reais continuam vermelhos por `local/projects` ter sido esvaziado (12/11) — não é regressão. |

Também: `ZIP_LIMITS` do `readProjectZip` passou a aceitar limites numéricos quaisquer (o teste de zip-bomba não
compilava).

### Medidas finais

- `npm run build:site`: `dist/site` 16,17 MB (editor 6,40 MB, player 0,87 MB, fontes 8,89 MB), `site/` 1 MB; sem `.map`.
- `e2e/W20-site.ts` 32/32 (1ª abertura mediana 468 ms; transferido 1,44 MB com gzip; Criar neste navegador 462 ms).
- Gate do editor: 2.780 testes verdes; as mesmas 9 falhas de dados reais (5 arquivos), todas por `local/projects` vazio.
- Modo com servidor: a suíte do editor (app, publicação, importação) segue verde; o código novo é só de interface e
  de erros, sem tocar nas rotas.

### Ficou para depois

- Firefox e Safari (não testados; o editor pede Chrome/Edge), seletor nativo real de pasta/arquivos e o deploy real
  no GitHub Pages.
- Varredura do restante da faixa Jogo/Exibir no Edge (um comando abre o Slide Master e bloqueia o resto).
- Atualização automática: a aba antiga só é avisada (recarregar); não há service worker.
- `e2e/E02-server.ts` não monta `/__vnbobo/update/status`, `/__novelo/update/status` e `/screenplay/status` (ruído 404).
