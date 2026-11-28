# @vnbobo/cli — contrato

**Responsabilidade:** a linha de comando que liga tudo: `vnbobo import | build | preview | verify |
fidelity | report`. Rodar com `npm run vnbobo -- <comando>` (Node executa o `.ts` direto).

**Donos:** despachante (`index.ts`, com `main(argv, io, commands)` injetável), `types.ts`, `paths.ts`,
`catalog.ts`, `test/cli.test.ts` — arquiteto (PRONTOS). `commands/{import,build,preview,verify,report}.ts`
e `test/commands*.test.ts` — T11 CLI. `commands/fidelity.ts` — T12 FIDELITY (testes em `tools/fidelity`).

## Convenções

- Códigos de saída: 0 ok; 1 erro; 2 uso errado; 3 não implementado.
- Caminhos (`paths.ts`): `local/games.json` (catálogo), `local/projects/<id>/`, `local/dist/<id>/`,
  `local/renders/<key>/`, `local/fidelity/<id>/`, `local/.cache/`.
- Catálogo (`catalog.ts`): `{ "<jogo>": { title, profile, dataDir?, sources: [{ chapter, title?, file, renders? }] } }`.
  `profile` = perfil embutido (`subteste`, `salve`, `generic`) ou caminho de JSON.
- Mensagens em pt-BR; nunca imprimir conteúdo privado em excesso (logs resumidos).

## Comandos

| Comando                                                        | Faz                                                                                                                                                                                                                                                                                                        | Depende de                        |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `import <jogo> [--only ep3:1-40] [--no-write] [--keep-drafts]` | catálogo → `importProject` → `local/projects/<jogo>/` + relatório; imprime resumo (avisos por código, macros resolvidas, tempo)                                                                                                                                                                            | importer                          |
| `build <projeto> [--out]`                                      | valida → verify (erros bloqueiam) → `buildAssets` → copia `packages/player/dist` → escreve `game/` (seções em pedaços de `SECTION_CHUNK_SLIDES` slides com `chunkSlides` no manifesto; `scripts/` empacotados; `project.json` sem campos privados) + `build.json` → injeta `<!--vnbobo:head-->` e manifest | assets, verify, player (buildado) |
| `preview <projeto> [--port] [--host]`                          | Vite dev server do player + middleware: `/game/project.json`, seções, dados, `build.json` SINTETIZADO (imagens → `variant/<key>`), `/game/variant/<key>` via `variantOnDemand`, mídia bruta                                                                                                                | player, assets                    |
| `verify <projeto> [--json]`                                    | `verifyProject`; saída legível ou JSON; código 1 se houver erro                                                                                                                                                                                                                                            | verify                            |
| `fidelity <projeto> [--chapter] [--slides] [--mode] [--build]` | serve o build (ou prévia) e chama `runFidelity`                                                                                                                                                                                                                                                            | fidelity                          |
| `report <projeto>`                                             | junta `import/report.json` + fluxo + `fidelity.json` → `import/report.html`                                                                                                                                                                                                                                | importer (render do HTML)         |
| `export <projeto> --zip\|--itch [--out] [--no-build]` (F7 B1)  | build + o pacote LOCAL do `@vnbobo/deploy` (`.zip` ou itch.io, sem os retidos, determinístico; mostra o sha256) — registro no despachante PEDIDO (seção B1)                                                                                                                                                | deploy                            |
| `deploy <projeto> [--target <id>] [--yes]` (F7 B1)             | build do alvo do `publish.json` → plano (DESTINO) → s/N só com TTY (ou `--yes` com `VNBOBO_<HOST>_TOKEN`) → envio → `last` no `publish.json` — registro no despachante PEDIDO (seção B1)                                                                                                                   | deploy                            |

## T11 CLI — feito (onda 2, 12/10/2026; duas rodadas de correção de revisão adversarial, 12–13/10)

**Arquivos (dono T11):** `src/commands/{import,build,preview,verify,report}.ts`, `src/config.ts`
(constantes `CLI_CONFIG`, catálogo → importação, `loadProjectDir`, marcador da importação,
`checkPublishable`, privacidade, formatação pt-BR), `src/cover.ts` (capa da prévia de link),
`src/server.ts` (servidor estático genérico + `sendFile` com `Range`), `src/server-preview.ts`
(prévia), `test/commands.test.ts`, `test/commands-server.test.ts`, `test/commands-real.test.ts` (60
testes no projeto `cli`; 5 com os dados reais via `skipIf` — 2 importam dos originais para pasta
temporária, 3 só LEEM `local/dist/<id>`). Portão da tarefa verde.

### API para outras ferramentas (por caminho relativo dentro do pacote; o barril é do arquiteto)

| Função                                                                                                                                                                           | Onde                 | Para quê                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------- |
| `importGame(id, { paths?, only?, write?, keepDrafts?, force?, log?, now? })` → `{ folder, partial, marker, … }`                                                                  | `commands/import.ts` | importação do catálogo (o comando é `importCommand`)                    |
| `buildSite(id, { paths?, out?, playerDist?, cacheDir?, siteUrl?, allow?, log?, now? })` → `BuildResult` (manifesto, tempos, pesos, `publish`, `siteUrl`, `reportUpdated`, notas) | `commands/build.ts`  | build (T12 `--build`, T13, editor E13)                                  |
| `checkPublishable(dir, pasta, project, paths)` → `{ game, marker?, blockers }`                                                                                                   | `config.ts`          | o que impede publicar (parcial, rascunhos, patches)                     |
| `readImportMarker(dir)`, `catalogGameOf(pasta, marker)`                                                                                                                          | `config.ts`          | jogo do catálogo de uma pasta `<jogo>.parcial` (renders da fidelidade)  |
| `verifyLoaded(loadProjectDir(dir))` / `verifyCommand`                                                                                                                            | `commands/verify.ts` | verificador com as opções do build (`files`, `freeFontFamilies`)        |
| `regenerateReport`, `renderCliReportHtml`, `writeReportFiles`, `readBuildInfo(dist, raiz)`                                                                                       | `commands/report.ts` | relatório HTML (`WARNING_CODES` + `VERIFY_CODES`)                       |
| `serveStatic(pasta, { port?, host?, base? })` → `{ url, port, lanUrls, close }`                                                                                                  | `server.ts`          | servir `local/dist/<id>` (inclusive em subcaminho, como o GitHub Pages) |
| `findCover(project, sections, images, gameDir)` (só lê) / `buildCover(…)` (grava `cover.<hash>.jpg`) → `{ cover?, slides, examined }`                                            | `cover.ts`           | capa da prévia de link (editor: mostrar/escolher a capa)                |
| `startPreviewServer(id, { port?, host?, player?: 'vite' \| { static } \| 'none', playerRoot? })` → `{ …, fsAllow? }`                                                             | `server-preview.ts`  | prévia ao vivo (T12 pode usar `player: { static: <dist> }` + `port: 0`) |

**Entrada `@vnbobo/cli/site` (W6, arquiteto de plantão — pedidos 1 e 2 do E13):** `src/site.ts` exporta SÓ o gerador
de sites — `buildSite`, `serveStatic`, `vnboboPaths`/`projectDir`/`distDir`/`REPO_ROOT`, `checkPublishable`,
`ENGINE_VERSION` e os erros (`CliError`, `PublishRefusedError`, `BuildBlockedError`). O grafo estático dela não tem
`commands/{import,preview,fidelity}.ts`, `server-preview.ts`, `vite`, `@vnbobo/fidelity` nem `playwright-core`
(`test/site-entry.test.ts`); o `vite` só é carregado sob demanda (player desatualizado no repositório, `scripts/` do
projeto). É por ela que o Publicar do editor importa — e o pacote portátil a embute no `server.mjs` (com `vite` de
fora e o player pronto em `app/player`). O barril principal (`@vnbobo/cli`) não mudou.

**W7 (arquiteto de plantão, 16/10 — pedidos do GUIDE):** `@vnbobo/cli/site` exporta também `resolvePlayerDist` (e o
tipo `PlayerDist`), para o lançador do editor e o pacote portátil escolherem o player EM DIA como o `vnbobo build`
(`test/site-entry.test.ts`). O `PUBLICAR.md` do kit (`publishGuide`) manda servir a pasta com
`py -m http.server -d <esta pasta> --bind 127.0.0.1` (sem o `--bind` o site ficava aberto na rede local), explica o 1º
push antes de ligar o Pages (Run workflow) e o fluxo desligado em repositório privado (Disable workflow)
(`test/commands.test.ts`). Registro: `docs/CONTRATO_MUDANCAS.md`, "W7".

### Comportamento (decisões, com o porquê)

- **import**: perfil embutido OU arquivo (relativo a `local/`), sempre validado; `dataDir` do catálogo;
  `local/projects/<jogo>/patches/*.json` em ordem de nome, cada arquivo validado e o erro cita o ARQUIVO
  e o caminho; ID de patch repetido entre arquivos = erro. `--only ep3:1-40,45;menu` (vírgula, `;` ou
  espaço; capítulo sem faixa = inteiro; erro de uso = código 2). Depois de gravar, o verificador roda
  sobre o projeto GRAVADO (`files` do disco) e `report.summary` vai para `ImportReport.flow`;
  `import/report.html` é o do importador + a parte da CLI. Projeto inválido: nada é gravado, código 1.
- **importação PARCIAL** (`--only` que não pede todos os capítulos do catálogo inteiros) vai para
  **`local/projects/<jogo>.parcial/`** com os patches da pasta canônica: a importação completa (prévia,
  build, testes com dados reais de render/verify/runtime) nunca é trocada por uma parcial. `--only` com
  todos os capítulos inteiros = completa. Toda importação gravada deixa o marcador
  **`import/cli.json`** (`{ format: 'novelo-cli-import/1', game, importedAt, only?, selection?,
keepDrafts?, patchFiles }`, fora do formato; o `import/` é regravado a cada importação, então uma
  completa apaga o marcador da parcial). O terminal diz a pasta e o próximo passo
  (`preview <jogo>.parcial`).
- **pasta do editor** (`editorStateOf`, EDITOR §8.4): `import` RECUSA gravar numa pasta com `editor.json` em
  `state: "owned"` (migração concluída — ou sem estado legível) sem `force`/`--force`; em `"migrating"` REIMPORTA
  (o importador só regrava `project.json`, `chapters/` e `import/`: `editor.json` e `patches/` ficam e as edições do
  editor em `patches/editor.json` são reaplicadas como os outros patches) e avisa no terminal (W5, arquiteto de
  plantão — pedido 2 do E02; antes recusava qualquer `editor.json`).
- **o que impede publicar** (`checkPublishable`, fora o verificador): importação parcial (marcador com
  `only`; ou, em projeto importado de um jogo do catálogo, capítulo do catálogo ausente do projeto —
  pega também importações feitas sem a CLI); `--keep-drafts` (rascunhos ocultos inalcançáveis —
  DIRECAO #27); patch obrigatório (DECISOES #10) de `patches/` que não está `applied` no
  `import/report.json` (perdido, pulado, ou adicionado depois da importação). O `build` RECUSA (código 1,
  antes de tocar a saída) salvo liberação explícita: `BuildOptions.allow` / variável
  **`VNBOBO_BUILD_ALLOW=partial,drafts,patches`** (aceita `parcial`, `rascunhos`; `partial` libera
  também os patches, cujos alvos podem estar fora da faixa) — o liberado vira nota `PUBLICADO MESMO
ASSIM`. `verify` e `report` mostram no TOPO (`ATENÇÃO: o build RECUSA publicar — …`, alerta no HTML,
  `publish` no JSON do `verify`); o código de saída do `verify` continua sendo o do fluxo/integridade.
- **build** (ordem e motivos no topo de `build.ts`): integridade com erro (referência pendente, ID
  repetido) e erro do verificador RECUSAM antes de tocar a saída; `buildAssets` UMA vez com todas as
  seções; JSON publicado **minificado** e **sem `origin` de objeto nem `origin.raw` de slide**
  (`CLI_CONFIG.publish`; player, render e runtime não leem `origin`; SUB: seções 45,6 MB indentadas →
  16,95 MB minificadas → 14,25 MB sem `origin`, −16 %); `project.json` com `import.sources` só nome de
  arquivo e **sem a origem dos assets** (`origin: []`, `originalName: ''` — o validador e o
  `assertValidProject` do player exigem os campos; SUB 276 → 215 KB); pedaços
  `chapters/<cap>/<seção>.<n>.json` = posições [k·50, (k+1)·50) de `Section.slides` (testado contra
  `sectionChunkIndex`); scripts `scripts/…` empacotados pelo Vite/rolldown (ES, minificado).
- **montagem à parte + troca**: o site é montado numa pasta IRMÃ `.<nome>.vnbobo-tmp-<pid>` (mesmo
  disco); `game/media` e `game/fonts` do site anterior entram por **link físico** (o `@vnbobo/assets`
  só copia o que mudou e poda o resto sem mexer no site anterior; `fonts.css` é copiado); só no fim a
  saída perde o que não é preservado e recebe o novo por `rename`. Qualquer falha antes (assets, player,
  privacidade) deixa o site anterior **intacto** (testado byte a byte); falha na troca (arquivo em uso
  no Windows) mantém a pasta temporária e diz onde está; sobras de builds interrompidos (pid morto) são
  apagadas no build seguinte.
- **player**: `packages/player/dist` quando o `index.html` dele é mais novo que TODAS as fontes de
  player/runtime/render/format/geometry/fonts; senão `vite build --outDir local/.cache/player/<impressão
digital>` (nunca escreve em `packages/player`; uma pasta por versão: builds paralelos não se atropelam;
  ficam as 3 mais novas); se falhar e houver `dist/` velho, usa com aviso. **Mapas `*.map` NÃO são
  publicados** e o `sourceMappingURL` é removido: o `sw.js.map` do Workbox traz caminhos absolutos da
  máquina (`C:/Users/<usuário>/…/node_modules/workbox-*`).
- **capa da prévia de link** (`cover.ts`, `CLI_CONFIG.cover`): o slide inicial dos jogos importados
  costuma ser uma vinheta PRETA, então a capa é a primeira imagem COM CONTEÚDO na ordem em que o
  jogador vê os slides — busca em largura no grafo do verificador (`buildFlowGraph`) a partir de
  `project.start`, sem pausa/arestas passivas, até 40 slides; candidatas = imagens publicadas ≥ 600×315
  e horizontais (≥ 1,2), no mesmo slide as de MAIS bytes primeiro; conteúdo pelos pixels (sharp
  `stats`, até 24 decodificações): opaca, entropia ≥ 5 bits e desvio-padrão ≥ 20 (preto 0/0, degradê
  3,75/12, logotipo sobre branco 4,73/28 — recusados; cenas 6,8–7,7/35–80). A escolhida vira
  **`game/cover.<hash>.jpg`** (JPEG 1200×630, recorte central, sem ampliar, ≤ 300 KB: WebP não aparece
  em todo app); nenhuma = sem `og:image` (`twitter:card` `summary`) e nota no build. O sharp recebe os
  BYTES, nunca o caminho: no Windows o libvips segura o arquivo aberto e a troca do site falhava.
- **head/PWA**: `<title>`, descrição, Open Graph (`og:image` = a capa, com tipo, tamanho e `alt`),
  `lang`; endereço público = `siteUrl` / **`VNBOBO_SITE_URL`** / `https://<domínio>/` do `CNAME` da
  saída → `og:url` e `og:image` absolutos (prévia de link com imagem no WhatsApp/Discord — DECISOES #16);
  sem endereço, nota no terminal ensinando a variável. `manifest.webmanifest` com nome, nome curto ≤ 12
  sem cortar palavra ("Salve a Pátria" → "Salve"), descrição, orientação; **revisão do precache do
  `sw.js` atualizada** (md5) para `index.html` e o manifesto.
- **kit de publicação** na raiz do site, escrito direto na saída depois da troca, só onde falta ou onde
  está um **padrão de versão anterior** (md5 conhecidos em `KIT_PREVIOUS_DEFAULTS`; o personalizado pelo
  autor fica, com nota): `.nojekyll`, `.github/workflows/deploy.yml` (GitHub Pages por Actions; o
  GitHub só roda fluxos da RAIZ do repositório — vários jogos num repositório: copiar para a raiz com
  `SITE_DIR: .` e uma pasta por jogo, ou `SITE_DIR: <jogo>` para publicar só um), `vercel.json` e
  `_headers` (imutável para `assets/` e `game/media/`; 1 dia para `game/fonts/*.woff2`; **`fonts.css`
  `no-cache`** — nome fixo, muda com o conjunto de fontes; `no-cache` no `sw.js`), `PUBLICAR.md`
  (sempre regerado: prévia de link e `VNBOBO_SITE_URL` por hospedagem, GitHub Pages com um ou vários
  jogos, Vercel, Cloudflare/Netlify; "Atualizar" diz a verdade sobre versões misturadas: `index.html`,
  `project.json`, `build.json` e os pedaços têm nome FIXO — quem está jogando durante a troca deve
  recarregar; o GitHub Pages deixa o navegador guardar até 10 min).
- **pasta de saída**: recusa raiz de disco, a raiz do repositório (ou acima), o repositório fora de
  `local/dist|.cache`, a pasta do projeto, pastas de originais/`Data`, e pasta não vazia que não seja
  build anterior do VNbobo. A troca mantém `.git`, `CNAME`, `.vercel` e o kit.
- **privacidade**: varredura de TODO texto do site montado (pasta de usuário, pasta pessoal desta
  máquina, caminhos dos originais/`Data` do catálogo) e do kit; se achar algo, o build é recusado e a
  saída não muda.
- **build.json** por último, validado; `totalBytes` = `game/` inteiro, contando o próprio `build.json`.
  O `import/report.{json,html}` do projeto ganha `weight.builtBytes` (site sem `.git`), o fluxo e o
  build **só quando a saída é a padrão** `local/dist/<projeto>` (um `--out` de teste não muda o
  relatório; nota no terminal).
- **verify**: resumo, capítulos (launcher marcado), achados por código com exemplos (mais graves
  primeiro; códigos com severidades misturadas mostram a divisão), erros de integridade como
  `project.integrity`, recusas de publicação no topo; `--json` (com `publish`); código 1 se o fluxo ou a
  integridade bloquearem o build.
- **report**: regrava `report.json` (`flow` atual, `fidelity` de `local/fidelity/<id>/fidelity.json`
  validado, `weight.builtBytes` do último build medido sem `.git`) e `report.html`: alertas no TOPO
  (recusas de publicação, `flow.incomplete`, build bloqueado), verificador por capítulo e por código
  (`VERIFY_CODES`), build (caminho RELATIVO à raiz do repositório), link da fidelidade.
- **preview**: Vite (raiz `packages/player`, cache em `local/.cache/vite-preview`, `configLoader:
'runner'` — nada escrito na pasta do player) com **`server.fs.allow` restrito** a player,
  `packages/`, `node_modules/` e o cache do Vite (o padrão do Vite é a raiz do monorepo, que servia
  `local/` inteiro por `/@fs/` — inclusive na rede com `--host`) + guarda na frente do Vite (`/@fs/`
  fora da lista → 403 curto, sem a lista de caminhos da página do Vite; `/__open-in-editor` só da
  própria máquina) + middleware `/game/*` ao vivo: `project.json`, `build.json` sintetizado (imagens →
  `variant/<chave>` com o MESMO plano do build; áudio/vídeo → `asset/<id>` com `Range`; fontes copiadas
  para `local/.cache/preview/<id>`), pedaços com as mesmas funções do build, variantes por
  `variantOnDemand` (até 4 conversões simultâneas; cache compartilhado com o build). `<title>`/OG
  injetados como no build. Relido quando `project.json`/seções mudam.

### Revisão adversarial 1 (needs_fixes) → correções

| #   | Achado                                                                                 | Situação                                                                | Evidência depois da correção                                                                                                                                                                                                                                                                                                  |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | maior: `--only` publicado sem aviso; sobrescrevia `local/projects/<id>`                | **corrigido** (pasta `.parcial`, marcador, `checkPublishable`, `allow`) | teste real `import subteste --only ep3:1-20` → `subteste.parcial`, 0 erros de integridade e build código 1 sem tocar a saída; com `allow: ['partial']` publica com nota. Sintéticos: marcador, capítulo do catálogo ausente, `--keep-drafts`. JANTAR `cap1:1-30` de ponta a ponta: import → verify (ATENÇÃO) → build recusado |
| 2   | maior: prévia servia `local/` por `/@fs/` (e na rede com `--host`)                     | **corrigido** (`fs.allow` + guarda)                                     | `local/games.json`, `IMPORT_STATUS.md`, `report.json`, `local/analise/`, `package.json` da raiz: 200 → **403** na máquina e pela LAN; 19 variações de URL (`?raw`, `?import`, `%2e%2e`, `/@id/`, maiúsculas…) sem vazamento; player inteiro 200 no Edge (SUB e Salve, 0 falhas, 0 erros de console); teste com o Vite         |
| 3   | menor: `og:image` relativa sem aviso; `VNBOBO_SITE_URL` escondida                      | **corrigido**                                                           | nota no build; `PUBLICAR.md` com a variável por hospedagem; `deploy.yml` cita; `CNAME` vira o endereço; `--site-url` segue Pedido                                                                                                                                                                                             |
| 4   | menor: orientação errada do `SITE_DIR`                                                 | **corrigido**                                                           | `deploy.yml`/`PUBLICAR.md`: fluxo só na raiz; `SITE_DIR: .` (pasta por jogo) ou `SITE_DIR: <jogo>`; kits antigos atualizados (md5)                                                                                                                                                                                            |
| 5   | menor: `report` com caminho absoluto, `.git` contado, `--out` sobrescrevia o relatório | **corrigido**                                                           | `readBuildInfo` com `displayPath` e `dirSize` sem `.git` (testes com `.git` de 50 KB); relatório só para a saída padrão                                                                                                                                                                                                       |
| 6   | menor: build ignorava `report.patches`                                                 | **corrigido** (recusa, `allow patches`)                                 | teste: perdido + não aplicado → código 1 listando cada um; todos aplicados → 0. SUB 10/10 e Salve 2/2 publicam                                                                                                                                                                                                                |
| 7   | menor: saída limpa antes de assets/player/privacidade                                  | **corrigido** (montagem à parte + troca)                                | teste: falha de privacidade depois de um build bom deixa o site idêntico byte a byte; sobras de pid morto apagadas                                                                                                                                                                                                            |
| 8   | menor: `fonts.css` com 1 dia + SW CacheFirst                                           | **corrigido no kit**; SW é Pedido ao T10/T06                            | `_headers`/`vercel.json`: `fonts.css` `no-cache`, só `*.woff2` com 1 dia                                                                                                                                                                                                                                                      |
| 9   | menor: `project.json` com origem dos assets                                            | **corrigido**                                                           | SUB 276.230 → 214.799 B (−22 %; os campos vazios ficam porque o validador exige); 1ª carga 904 → 846 KB (gzip 192 → 185 KB); player real aceita (Edge, 0 erros)                                                                                                                                                               |
| 10  | menor: `CONTRACT.md` reprovava no prettier                                             | **corrigido**                                                           | `prettier --check packages/cli/CONTRACT.md` ok (só a seção T11 mudou)                                                                                                                                                                                                                                                         |

### Revisão adversarial 2 (needs_fixes, 13/10) → correções

| #   | Achado                                                                          | Situação                                                                          | Evidência depois da correção                                                                                                                                                                                                                                                                                                                                                                                              |
| --- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | maior: `og:image` preto (SUB, Salve): maior imagem do slide inicial = vinheta   | **corrigido** (`cover.ts`)                                                        | confirmado antes: SUB `menu.s257` fundo 1920×1080 entropia 0/desvio 0; Salve `salve.s256` 0,06/0,4. Depois: SUB `menu.s258` (fundo do menu, 6,86/43), Salve `salve.s269` (1ª cena, 7,71/80), JANTAR `cap1.s256` (igual à de antes) — JPEG 1200×630 de 76/157/75 KB; Edge: `og:image` 200 `image/jpeg` na raiz e em subpasta. Testes: preto + cena sintéticos, só preto → sem `og:image`, valores medidos, real (`skipIf`) |
| 2   | menor: linhas de patch com `lost`/`skipped` em inglês                           | **corrigido** (`patchStatusLabel`, usado também no `checkPublishable`)            | `  PERDIDO: p2 — alvo inexistente`, `  pulado: p3 — …`; teste sem `lost/skipped/applied` na saída                                                                                                                                                                                                                                                                                                                         |
| 3   | menor: `PUBLICAR.md` prometia "nunca misturam versões"; pedaços com nome fixo   | **texto corrigido**; nomes com hash = Pedido 8 (formato) + recuperação = Pedido 9 | "Atualizar" explica o que tem nome pelo conteúdo e o que é FIXO, a janela de 10 min do GitHub Pages e "recarregar a página"; teste do guia                                                                                                                                                                                                                                                                                |
| —   | achado nosso: com o sharp lendo pelo CAMINHO, a troca do site falhava (Windows) | **corrigido** (sharp recebe os bytes)                                             | os 4 builds sintéticos falharam com "arquivo em uso" na 1ª versão da capa; com `readFile` → 0 falhas, rebuild na mesma pasta ok                                                                                                                                                                                                                                                                                           |

### Medições (12/10/2026, máquina compartilhada com os outros agentes da onda)

| Passo                                                         | subteste                                                                                                                         | salve                                                                      | jantar                                                                                                                  |
| ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `import` (importação + verificador)                           | 13,1 s + 0,8 s (16,0 s de parede)                                                                                                | 3,3 s + 0,2 s; reimportado na correção: idêntico (md5) + `import/cli.json` | 3,3 s + 0,2 s                                                                                                           |
| resultado do import                                           | 2.473 slides, 786 assets, 7.426 avisos, 10/10 patches, verificador 0 erros                                                       | 820 slides, 2/2 patches, 0 erros                                           | 1.042 slides, 0 erros                                                                                                   |
| `build` frio (assets convertidos)                             | 105,8 s (716 variantes em 95,7 s)                                                                                                | 61,5 s (100 em 14,9 s; player gerado em 45 s)                              | 47,6 s (435 em 46,6 s)                                                                                                  |
| `build` quente (com montagem à parte)                         | 11,4 s (antes 13,6 s; 718 do cache; mídia/fontes por link)                                                                       | 9,9 s (player regerado em 8,1 s)                                           | 2,2 s (494 arquivos por link)                                                                                           |
| site                                                          | 174,1 MB, 978 arquivos (imagens 26,7 MB, mídia 128,7 MB, fontes 3,42 MB, JSON 14,9 MB → gzip 842 KB)                             | 12,3 MB, 173 arq. (JSON 4,10 MB → gzip 172 KB)                             | 30,4 MB, 531 arq. (JSON 3,86 MB → gzip 243 KB)                                                                          |
| pedaços (maior)                                               | 58 (844 KB, gzip 80 KB)                                                                                                          | 24 (440 KB, gzip 13 KB)                                                    | 21 (308 KB, gzip 13 KB)                                                                                                 |
| 1ª carga (HTML+JS+CSS+project+build+fonts.css+pedaço inicial) | 846 KB, gzip 185 KB (player real, 454 KB)                                                                                        | 495 KB, gzip 132 KB                                                        | 748 KB, gzip 160 KB                                                                                                     |
| `verify`                                                      | leitura 0,94 s + verificação 0,75 s (3,8 s de parede com o `npm run`)                                                            | 0,24 s + 0,20 s                                                            | —                                                                                                                       |
| `report`                                                      | 4,0 s de parede                                                                                                                  | 0,2 s de verificador                                                       | —                                                                                                                       |
| capa (13/10): busca + JPEG                                    | 0,50 s (40 slides, 2 imagens decodificadas) + 0,15 s → 76 KB                                                                     | 0,67 s (7 decodificadas) + 0,38 s → 157 KB                                 | 0,14 s (1) + 0,18 s → 75 KB                                                                                             |
| `build` quente com a capa (13/10)                             | 10,5 s; 174,2 MB, 979 arquivos; 1ª carga 851 KB (gzip 187 KB)                                                                    | 1,9 s; 12,4 MB, 174 arq.                                                   | 2,7 s; 30,5 MB, 532 arq. (rebuild: 528 de 531 arquivos idênticos — os 3 outros são do player regerado pelo T10 no meio) |
| `preview` (SUB)                                               | 1º pedido 2,1 s (lê 45 MB de seções + plano), depois 4–10 ms; variante do cache 12 ms; no Edge `?still=` de ep3/ep1 com 0 falhas | Edge: 0 falhas, 0 erros                                                    | —                                                                                                                       |

**Prova no Edge** (`local/.cache/T11/edge-proof.mjs`, `edge-tap.mjs`, `edge-preview.mjs`,
`fs-allow-check.mjs`, `fs-allow-variants.mjs`, `partial-e2e.mjs`, privados): `local/dist/<id>` servido
pelo `py -m http.server` (nada do VNbobo), Edge 155 headless via `playwright-core` (`channel:
'msedge'`), na RAIZ e em SUBPASTA (`/subteste/`, como o GitHub Pages), desktop 1280×720 e Android
emulado 800×360 @2,75 com toque. Depois da correção: carga 78–84 ms, 0 requisições com erro, 0 erros de
console com o player real do T10, `__vnbobo.ready` em 7–16 ms; "Toque para jogar" → 1º slide em 142 ms
(SUB `menu.s257`, 30 requisições), 143 ms (Salve), 1,2 s (JANTAR) — todas 200. Depois da 2ª correção
(13/10, os 3 jogos, raiz/subpasta/Android): 0 requisições com erro, 0 erros de console, `ready` em
6–16 ms, `og:image` → `game/cover.<hash>.jpg` 200 `image/jpeg`, `twitter:card` `summary_large_image`.

### Desvios do contrato

- `build` não copia `packages/player/dist` cegamente: confere se está em dia e, se não, gera em
  `local/.cache/player/<impressão digital>` (o contrato supunha um `dist/` atualizado).
- `report` também regrava `report.json` (com `flow`, `fidelity`, `weight.builtBytes`), não só o HTML.
- Na prévia a mídia bruta fica em `/game/asset/<AssetId>` (caminho do manifesto sintetizado).
- `import --only` grava em `local/projects/<jogo>.parcial/` (o contrato dizia `local/projects/<jogo>/`).
- `build` também recusa importação parcial, `--keep-drafts` e patch obrigatório não aplicado
  (liberação por `VNBOBO_BUILD_ALLOW` enquanto não houver `--allow`).
- O site publicado ganha `game/cover.<hash>.jpg` (capa da prévia de link), fora do `BuildManifest` (só o
  `index.html` a referencia; conta no `totalBytes`, que é `game/` inteiro). FORMATO §12 não lista o
  arquivo (Pedido 5).

### Pendências

- QR code para `preview --host` (VERIFICACAO §6, F1): não há dependência instalada; hoje só imprime as
  URLs da rede local.
- Capa do Open Graph: hoje é UMA imagem (a primeira com conteúdo, em JPEG 1200×630), sem os textos do
  slide — no SUB o fundo do menu (mar) em vez da tela-título "Sub Teste()", no Salve a 1ª cena em vez
  da tela-título. Melhor: escolha do autor (`Project.cover`, Pedido 1; o editor marca) e captura do
  slide RENDERIZADO no Edge (F1, quando o render do T10 estiver estável). Ícones PNG 192/512 para
  instalar no Android (o manifesto usa o `icon.svg` do player): F1.
- ~~WAV publicado sem conversão (sem ffmpeg — T06)~~ — **W8 (16/10/2026):** o `@vnbobo/assets` converte música e
  efeitos para AAC `.m4a` com o ffmpeg do `ffmpeg-static` (DECISOES #20; `packages/assets/CONTRACT.md` "W8"). Sem
  ffmpeg (pacote portátil) ou com conversão que falhou, o áudio vai como está e as `report.audio.notices` entram nas
  notas do build (`buildSite`, logo depois do `buildAssets`) — o Publicar do editor mostra essas notas, em pt-BR sem
  jargão (`userNotes`) —; o terminal (`buildCommand`) imprime as notas do assets e do build SEM repetir (`new Set`).
  Correção mínima da trilha de ÁUDIO em `commands/build.ts`, registrada pelo arquiteto (CONTRATO_MUDANCAS, W8). A P04
  da F5 (`commands/build.ts`, `config.ts`, `server-preview.ts`: guarda `{ f5: 'accept' }` + build sobre o resolvido)
  parte daqui — **FEITA (W9): seção "P04" no fim deste arquivo**.
- Falha na troca final por arquivo travado no Windows não tem teste automático (difícil de simular:
  o Node abre arquivos com `FILE_SHARE_DELETE`); a mensagem e a pasta temporária mantida foram revisadas.

### Pedidos

**Decisões da T13 (13/10/2026; `docs/CONTRATO_MUDANCAS.md`, "Pedidos da onda 2"):** 1 **ACEITO** (formato:
`Project.description`/`Project.cover`; a T13 aplicou aqui `gameDescription` com a descrição do autor e
`authorCover` em `cover.ts`, que vence a heurística); 2 **ACEITO** (`import --force`, `build --site-url/--allow`,
`preview --player-dist`, barril com `importGame`/`buildSite`/`startPreviewServer`/`serveStatic`/`checkPublishable`;
as variáveis de ambiente continuam como padrão); 3 **ACEITO** (`vite.config.ts`); 4 informativo; 5 **ACEITO**
(docs); 6 **ACEITO** (log do `buildAssets` com vírgula); 7 **DESNECESSÁRIO** com o 3; 8 e 9 **ADIADOS para a F1,
juntos** (com nome por hash e sem a recuperação de versão, o `build.json` velho na memória pede um pedaço
apagado: 404 em vez da mistura silenciosa); 10 **ACEITO** (`sharp` 0.35.5 declarado; `loadSharp` continua
pelo `@vnbobo/assets`, mesma instância). Testes novos da T13: `cli.test.ts` (opções chegam aos comandos) e
`commands.test.ts` (`authorCover`).

1. **Arquiteto (formato, aditivo):** `Project.description?` e **`Project.cover?: { slide?: SlideId;
image?: AssetId }`** para o Open Graph e o manifesto do PWA; hoje a descrição é gerada ("<título>: N
   capítulos (…). Jogue no navegador…") e a capa é a heurística de `cover.ts` (que passa a ser só o
   padrão quando o autor não escolheu).
2. **Arquiteto (`cli/src/index.ts`):** opções `build --site-url <url>` (hoje `VNBOBO_SITE_URL`),
   `build --allow partial,drafts,patches` (hoje `VNBOBO_BUILD_ALLOW`), `import --force` (pasta com
   `editor.json`; hoje só `importGame({ force })`) e `preview --player-dist` (hoje só pela API); no
   `usage`/`--help` do build, citar `VNBOBO_SITE_URL` e `VNBOBO_BUILD_ALLOW`; exportar no barril
   `importGame`, `buildSite`, `startPreviewServer`, `serveStatic`, `checkPublishable` (editor/T13).
3. **T10:** `vite.config.ts` com `sourcemap: true` gera `sw.js.map` com caminhos absolutos da máquina; o
   build já não publica `.map`, mas sugerimos `sourcemap: 'hidden'` (ou sem mapa no SW). **Novo:** o SW
   põe `game/fonts/` em CacheFirst sem expiração — `fonts.css` (nome fixo) deveria ser
   StaleWhileRevalidate/NetworkFirst (ou ter hash no nome, item 7), senão quem volta ao jogo depois de
   um rebuild com outras fontes perde as regras `@font-face` novas.
4. **T12:** usar `serveStatic(local/dist/<id>, { port: 0 })` no `fidelity --build` e
   `startPreviewServer(id, { player: { static: … } | 'vite', port: 0 })` na prévia. Pasta
   `<jogo>.parcial` (importação `--only`): o jogo do catálogo (renders) é
   `catalogGameOf(pasta, readImportMarker(dir))`; build de conferência: `buildSite(id, { allow: ['partial'] })`.
5. **Arquiteto (docs):** ARQUITETURA §5 diz "Template de GitHub Actions: F1": ele já sai no kit do build;
   VERIFICACAO §5: `import subteste --only ep3:1-40` grava em `local/projects/subteste.parcial/` (prévia
   e fidelidade com esse nome) e o build recusa projeto parcial. FORMATO §12 (layout publicado): incluir
   `game/cover.<hash>.jpg` (capa da prévia de link, fora do `BuildManifest`).
6. **T06 (cosmético):** o log do `buildAssets` usa ponto decimal ("26.7 MB"); a CLI usa pt-BR.
7. **T06 (opcional):** `fonts.css` com hash no nome (`fonts.<hash>.css`, já referenciado por
   `BuildManifest.fontsCss`) resolveria o cache do SW sem depender do T10.
8. **Arquiteto (FORMATO §12 + comentário de `types/build.ts`):** pedaços com hash no nome,
   `chapters/<cap>/<seção>.<n>.<hash8>.json` (hash do conteúdo publicado), listados em
   `BuildManifest.sections` como hoje. O runtime já lê o nome do manifesto (`createFetchSlideSource`,
   `files[k]`) e o validador aceita qualquer caminho relativo — a mudança é do build (`chunkSections`
   nomeia pelo hash do JSON publicado; a prévia usa a mesma função) e do documento, que hoje fixa
   `<seção>.<n>.json`. Ganho: um jogador com o `build.json` velho na memória nunca recebe um pedaço
   NOVO com o mesmo nome (pede o velho: cache do SW ou 404 claro), e os pedaços podem ter cache
   imutável em `_headers`/`vercel.json` (14,9 MB de JSON no SUB). Aguardo o "sim" para trocar no build
   (+ testes); até lá o `PUBLICAR.md` explica a janela e manda recarregar.
9. **T10 (player):** recuperação de versão: ao falhar um pedaço (404) ou não achar um slide no pedaço,
   reler `game/build.json` (sem cache); se `builtAt` mudou, autosave e recarregar (ou aviso "versão nova —
   recarregar"). Com o Pedido 8 isso cobre a janela de republicação inteira.
10. **Arquiteto (`cli/package.json`):** declarar `sharp` (mesma versão do `@vnbobo/assets`) — a capa usa
    o sharp do `@vnbobo/assets` (`loadSharp`: `createRequire` a partir dele, nunca do `node_modules` da
    raiz por acaso); ou o T06 exporta `imageStats(bytes)`/`encodeJpeg` no `@vnbobo/assets` e a CLI usa
    esses.

## P04 (F5) — build, CLI e fidelidade sobre o slide RESOLVIDO (W9, 16/10/2026) — FEITA

**Anúncio:** a CLI ACEITA e RESOLVE os campos da F5 (`inherits`/`line`/`overrides`/`removed`/`layout`) — é uma das 4
condições do item de saída "padrão da guarda → `accept`" (PLANO_F5 §7; faltam P01, P03, V02). Dono (PLANO_F5 §3):
`assets/src/plan.ts` (+ `assets/test/plan*.test.ts`), `cli/src/commands/{build,report}.ts`,
`cli/src/{config,server-preview,cover}.ts` (só a guarda e o resolvido), `cli/test/*f5*`, `tools/fidelity/**`. O que a
trilha de áudio fez (`assets/src/audio.ts`, `buildMedia`, as notas do áudio no build) ficou como estava.

### Feito

| Onde                        | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.ts`                 | `loadProjectDir(dir, { f5? })`: valida as seções com `{ f5: 'accept' }` (era `config.ts:416`); `f5: 'refuse'` = a guarda (o comportamento de antes). **`resolveProject(project, sections)`** → `{ sections, stats, ms }`: UM `createSlideResolver`; slide sem campos da F5 não passa pelo resolvedor (a MESMA seção, o MESMO slide); herança que não fecha → `CliError` com cada slide. **`VnStats`** (slides, vinculados, bases, cadeia máx., falas, passos sem fala, sobrescritas, remoções, layouts por comportamento e em uso pelo resolvido, personagens), `hasVnLayer`, `vnStatsLine` |
| `commands/build.ts`         | depois da integridade, `resolveProject`; `buildAssets` e a capa recebem as seções RESOLVIDAS (plano de imagens, mídia/sons dos objetos do layout, imagens não publicáveis); os pedaços publicados continuam CRUS (`chunkSections` das seções lidas). Log `Camada de VN: …` só quando há F5. `BuildResult.vn` e `timings.resolve` (aditivos). `publishedProject` tira `origin` também dos objetos dos LAYOUTS (o `project.json` não passa pelo `publishReplacer`)                                                                                                                            |
| `server-preview.ts`         | `readSection` com `{ f5: 'accept' }` (era `server-preview.ts:189`); o manifesto sintetizado usa o plano resolvido (o `planImages` resolve sozinho); os pedaços servidos são os CRUS (o mesmo que o build publica); slide com herança que não fecha → linha no log da prévia (`plan.unresolved`)                                                                                                                                                                                                                                                                                             |
| `cover.ts`                  | ordem (grafo do verificador) e candidatas sobre o RESOLVIDO: o fundo/sprite que um vinculado HERDA é candidato; `Project.cover.slide` num vinculado acha a imagem herdada. Resolver seções já resolvidas não custa nada                                                                                                                                                                                                                                                                                                                                                                     |
| `commands/report.ts`        | `vnbobo report` imprime `vnStatsLine` e o HTML ganha a seção "Camada de visual novel (slide vinculado)" (`vnHtml`; `ReportContext.vn`, também gravada pelo build); só terminal/HTML — o `ImportReport` é do formato, congelado                                                                                                                                                                                                                                                                                                                                                              |
| `assets/src/plan.ts`        | plano sobre o resolvido + imagens dos personagens + `ImagePlan.unresolved` (`packages/assets/CONTRACT.md`, "P04")                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `tools/fidelity/src/run.ts` | `resolveSections` + `loadProjectFolder` com `accept`; tudo sobre o resolvido, inclusive a chave do cache (`tools/fidelity/CONTRACT.md`, "P04")                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### Medido (16/10/2026, máquina compartilhada com P01/P03/I01/V0x rodando)

- **Os 3 jogos byte a byte iguais antes/depois.** Instantâneo dos 3 projetos (JSON copiado, assets por link físico,
  15h17 — antes da reimportação da I01 às 15h35) e do player (`packages/player/dist`), em `local/.cache/w9/p04-snap`;
  `buildSite` ANTES (código da W8) e DEPOIS (P04) com o mesmo instantâneo, o mesmo player e o mesmo cache de assets
  (`local/.cache/w9/p04-{build,compare}.mts`, logs `p04-{before,after,compare}.log`): **0 diferença** em TODOS os
  arquivos de `game/` (SUB 950 arquivos / 58 pedaços, Salve 161 / 24, JANTAR 519 / 21), manifesto igual (fora o
  `builtAt`); `diff -r` dos sites inteiros: só o `build.json` (`builtAt`). O ANTES também saiu idêntico ao site da
  linha de base da W8 (`local/dist/<id>`, 0 diferença). Pesos iguais aos da W8 (`game/` 139.542.372 / 11.419.559 /
  26.404.716 B); variantes 701 / 100 / 442, todas do cache. Tempo quente ANTES → DEPOIS: SUB 11,9 → 9,1 s, Salve 4,7 →
  2,9 s, JANTAR 5,3 → 3,3 s (ruído do cache/máquina); passo `resolve` 12 / 1 / 1 ms.
- **0 cópias nos 3 jogos** (teste, dados reais com `skipIf`): `resolveProject` devolve as MESMAS seções, o resolvedor
  devolve o próprio slide nos 2.473 / 820 / 1.042 slides e fica com `size` 0; `resolveProject` 1,4 / 0,4 / 0,7 ms;
  plano de imagens 70 / 15 / 23 ms (701 / 100 / 442 variantes). Antes da reimportação da I01, o mesmo teste conferiu
  os 58 / 24 / 21 pedaços BYTE A BYTE contra o site da W8 e as chaves do plano = as do manifesto; essa parte agora fica
  pulada até os sites serem refeitos (o projeto mudou depois da linha de base — só `text.role`).
- **Fixture `vn` enriquecida** (teste): manifesto com TODAS as imagens de personagem (ícones, sprites — inclusive o
  sem uso) e do palco; sprite com `w/h` dobrados no passo de movimento → variante 640×1200 (o cru pediria 320×600);
  Pose ▾ (`overrides.image`) 320×600; retratos na vaga 160×160 pela fala/expressão; sprite sem uso 512×512 (teto do
  palco, sem ampliar); pedaço publicado = os slides crus (`toEqual`).
- **Projeto sintético de 1.000 falas** (semente fixa; 10 bases de 20 objetos, 690 falas ADV irmãs com poses e 10
  páginas NVL de 30 encadeadas; 300 bases, cadeia máx. 30): constrói (integridade 0 erro, verificador sem erro) em
  ~1 s com o player falso, `resolve` 79–106 ms; **pedaços publicados 350 KB × 7.971 KB com os slides copiados (o
  resolvido gravado como slide comum) = 22,7×** (maior pedaço 20,4 KB × 442,4 KB = 21,7×).
- **Fidelidade sem achado novo** (amostra no Edge: SUB ep3 1–40, Salve 200–239, JANTAR cap1 300–339, prévia da CLI
  com o player do instantâneo): ANTES 120 capturados (0 erro / 0 aviso; 11 / 1 / 0 info); DEPOIS **120 de 120 do
  cache** (mesmas chaves) e os mesmos achados um a um (`local/.cache/w9/p04-fid-{before,after}.log`).
- **Guarda** (teste): o validador padrão (o `config.ts:416` de antes) recusa a fixture `vn` com a mensagem "este
  programa ainda não resolve slides vinculados…"; `loadProjectDir(dir, { f5: 'refuse' })` reproduz a recusa; com a P04
  aceita, íntegro. **No Edge** (`local/.cache/w9/p04-edge.mts`, `p04-edge.json`, capturas `p04-edge-*.png`): o site da
  `vn` construído pela P04 com o player da W8 (formato da V01, runtime SEM a P01) — desktop 1280×720 e Android emulado
  800×360 com toque — mostra "Não foi possível carregar · Tentar de novo · Voltar ao título" com a mensagem da guarda
  no console/`__vnbobo.errors()` (nunca só os objetos próprios, nunca tela preta); os 3 sites DEPOIS: 1º slide
  (`menu.s257`, `salve.s256`, `cap1.s256`) nos dois aparelhos, 0 erro de console, 0 pedido com erro.
- Portões: `npm run gate -- assets` (9 arquivos / 72 testes), `-- cli` (6 / 76 + 3 pulados — a parte da linha de base
  da W8, ver acima), `-- fidelity` (7 / 48, com os 2 do Edge) verdes; logs
  `local/.cache/w9/P04.{assets,cli,fidelity}.gate.log`. Com a máquina carregada (uma rodada do portão da CLI levou
  161 s contra 9–24 s), dois testes de OUTROS donos, sem `timeout` próprio, estouraram os 5 s padrão uma vez cada e
  passaram na rodada seguinte: `assets/test/build.test.ts` "buildImageVariant… variantOnDemand…" (2,6–3,0 s sozinho) e
  `cli/test/commands-server.test.ts` "sem Vite: /game/* ao vivo…" (2,2 s sozinho) — Pedido 7.
- Editor sem regressão pelo `buildSite` (o Publicar usa a mesma função): `publish-route`, `w8-publish-notes`,
  `publish-core` e `preview-route` verdes (4 arquivos / 43 testes); typecheck do editor verde.

### Testes

`cli/test/build-f5.test.ts` (16: guarda antes/depois; herança quebrada recusa o build sem tocar a saída; build da `vn`
enriquecida; o que um consumidor que não resolve planejaria; 1.000 falas e a razão ≥ 5×; prévia; capa com imagem
herdada; report no terminal e no HTML; "também em N slides" (`alsoIn`); `origin` dos layouts; os 3 jogos — 0 cópias
e, com a linha de base válida, pedaços byte a byte) com os mundos de `cli/test/f5-world.ts`;
`assets/test/plan-f5.test.ts` (6); `tools/fidelity/test/f5.test.ts` (4).

**Pedido da P03 atendido** (`report.ts`): o achado de objeto herdado/do layout que o verificador lista UMA vez, no
slide que o define, sai com `alsoInText` — "(também em 5 slide(s) que herdam: a, b, c, …)" — no terminal
(`verifyTextLines`: `vnbobo verify`, `report`, `import`, build bloqueado) e no HTML (até 8 IDs); `IssueGroup.items[].alsoIn`.

### Desvios

- `loadProjectDir` aceita a F5 por padrão: vale também para `verify`, `report`, `fidelity` e `import` (o verificador
  recebe o CRU e resolve sozinho — P03, FEITA na mesma onda).
- `buildAssets` (`assets/src/build.ts`, não é da P04) recebe as seções RESOLVIDAS do `buildSite` — contorno para a
  mídia/sons dos objetos do layout e as imagens não publicáveis contarem; o plano de imagens resolve sozinho (prévia,
  editor). Seções já resolvidas resolvem para elas mesmas.
- O critério "build ANTES desta tarefa recusa" é provado com o validador padrão (a chamada antiga), com
  `loadProjectDir(dir, { f5: 'refuse' })` e no Edge com o player sem a P01 — não com o código antigo da CLI.

### Pendências

- Com a P01: o mesmo cenário no Edge com o player que resolve (palco = o resolvido) e `vnbobo fidelity` na `vn`.
- Os sites `local/dist/<id>` são da W8; depois da reimportação da I01 (só `text.role`) precisam ser refeitos para a
  parte "linha de base" do teste voltar a rodar (quem reimporta/publica).

### Pedidos

1. **Arquiteto da F5** (`docs/CONTRATO_MUDANCAS.md`, W9): registrar as mudanças da tabela acima e a P04 como 1 das 4
   aceitações do item de saída da guarda.
2. **P03** (`@vnbobo/verify`) — **ATENDIDO pela P03** (resultado em `local/.cache/w9/P03.impl.json`: o `buildModel`
   resolve): `verify`, `report` e o passo do verificador no `build` passam a `verifyLoaded` as seções CRUAS de
   `loadProjectDir` (`cli/src/commands/verify.ts` não é da P04) e o verificador resolve. A capa chama `buildFlowGraph`
   com as seções já resolvidas (idempotente com a resolução da P03).
3. **Dono de `assets/src/build.ts`** (arquiteto): `planFingerprint` do `variantOnDemand` sem `project.characters`
   (trocar o sprite de um personagem sem mexer nas seções deixa o plano velho na prévia); opcional:
   `referencedMedia`/`unpublishableImages` resolverem sozinhos (hoje dependem do `buildSite` passar o resolvido).
4. **P01** (informativo): os pedaços publicados são CRUS, cortados por posição; a base de um vinculado pode estar em
   outro pedaço, seção ou capítulo (`inheritanceChain(...).missing`) — a prévia serve os mesmos pedaços.
5. **V02 / arquiteto do editor** (informativo): `editor/dev/preview-route.ts` usa `planImages` (agora resolve
   sozinho); `editor/dev/project-write.ts:121` e `dev/preview-route.ts:871` ainda validam com a guarda padrão.
6. **Arquiteto** (barril `cli/src/index.ts`, opcional): exportar `resolveProject`, `vnStatsLine` e `VnStats` se o
   editor quiser mostrar as contagens no Publicar (`BuildResult.vn` já vem no `buildSite`).
7. **Arquiteto de plantão** (testes de outros donos, instáveis sob carga): `assets/test/build.test.ts:258`
   ("buildImageVariant publica uma variante; variantOnDemand…", 2,6–3,0 s sozinho) e `cli/test/commands-server.test.ts:105`
   ("sem Vite: /game/* ao vivo…", 2,2 s sozinho) não têm `timeout` próprio e estouram os 5 s padrão com a máquina
   carregada — dar `{ timeout: 30_000 }` como os outros testes com conversão do sharp.

### Respostas do arquiteto (W9, fim da onda 1 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W9 onda 1")

1. **ACEITO** (registrado; a P04 é 1 das 4 aceitações — as 4 aceitam). 3. **ACEITO** (`planFingerprint` com
   `project.characters`); o opcional (`referencedMedia`/`unpublishableImages` resolverem sozinhos) **ADIADO**.
2. **ACEITO** (`preview-route.ts` aceita a F5; o `project-write.ts` já aceitava). 6. **ADIADO** (sem consumidor).
3. **ACEITO** (30 s). Pedido 2 da P03: `alsoInText` NEUTRO ("(também em N slide(s): …)"), testes do `build-f5` ajustados.

## B1 (F7) — build e CLI da publicação com 1 clique (W13, 18/10/2026) — MARCO 1 e MARCO 2 FEITOS

**Anúncios (para quem espera — PLANO_F7 §2):**

- **MARCO 1 PRONTO** (D2, R1, F6/L04/L11): `publish.json` lido pelo build (endereço lembrado e "Esconder dos
  buscadores"), pedaços com HASH no nome + RETENÇÃO ancorada na versão PUBLICADA (`game/retained.json`), `noindex`,
  `import` fora do site publicado (e a origem dos slides também — Decisão 1), `BuildOptions.danglingRefs: 'warning'` e
  `checkPublishable` com `patches/editor.json`. **A NOVA linha de base dos 3 sites está em
  `local/dist/{salve,jantar,subteste}`** (construída em 18/10, 22h22, com este código, pelo `vnbobo build` de sempre;
  sha256 de cada arquivo em `local/.cache/w13/b1/baseline.json`).
- **MARCO 2 PRONTO**: `vnbobo export <projeto> --zip|--itch` e `vnbobo deploy <projeto> [--target <id>] [--yes]` pelo
  `@vnbobo/deploy` (D1); o leitor mínimo do `publish.json` deu lugar ao `validatePublishFile` do D1. O registro dos 2
  comandos no despachante é PEDIDO (1); até lá: `node packages/cli/src/commands/{export,deploy}.ts <projeto> …`.

**Dono (PLANO_F7 §3):** `cli/src/commands/{build,export,deploy}.ts` (no `build.ts`, os trechos de §2.1),
`cli/src/config.ts` (só `publish.json`, `danglingRefs`, `checkPublishable`), `cli/test/*f7*` (+ `f7-world.ts`).
Ajustei 4 asserções do `test/commands.test.ts` (T11, encerrada) que fixavam o nome sem hash, o `import` e a origem do
slide no publicado.

### Feito

| Onde                        | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.ts`                 | `PUBLISH_CONFIG` (nomes = contrato com o `@vnbobo/deploy`, conferido em teste; `slideOrigin: false`; poda de 1 dia), `CACHE_NAME_RE`; **`readPublishSettings(dir, alvo?)`** pelo `validatePublishFile` (marco 2): `siteUrl` do alvo pedido ou do `default`, `hideFromSearch` e o arquivo validado (`file`); arquivo ausente, grande, ilegível ou INVÁLIDO (inclusive com cara de token) = padrão seguro (sem endereço, ESCONDIDO) + nota que nunca ecoa valor; **`neutralizeDanglingRefs`** + `describeNeutralized` (o critério do `danglingSeverity` da integridade: `goto`/`call`/`gameOver`/`randomGoto`/`show`/`hide`/`set*`/`media`, `checkpoint`, redirecionamentos, capa e, da F6, as Regras do Capítulo `chapters[].watches` e o HUD `chapters[].hud`; objetos de layout e `aliases` contam como existentes; devolve CÓPIAS só do que mudou); `checkPublishable`: `patches/editor.json` nunca bloqueia (`editorPatches` conta)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `commands/build.ts`         | `BuildOptions.{publishTarget, hideFromSearch, danglingRefs}`; `BuildResult.{siteUrlFrom, hideFromSearch, publishSettings, cacheDir, retained, neutralized}`; endereço: `--site-url` > `VNBOBO_SITE_URL` > **publish.json** > `CNAME`; pedaços `chapters/<cap>/<seção>.<n>.<hash8>.json` (8 hex do sha256 do JSON publicado — `hashedChunkFileName`, `HASHED_CHUNK_RE`, `chunkHash`; a prévia ao vivo continua sem hash, `chunkFileName`); cache por conteúdo `<cacheDir>/sections/<projeto>/…`; retenção pelas cópias `<cacheDir>/published/<projeto>/<alvo>.build.json` (do alvo pedido, ou de TODOS sem alvo), cada pedaço conferido pelo hash do nome; `game/retained.json` = `{ "files": [...] }` SEMPRE gravado; poda (o que ninguém cita e tem > 1 dia); `publishedProject` sem `import`; `publishReplacer` sem a ORIGEM do slide; meta `robots` + `X-Robots-Tag` (`_headers`, `vercel.json`) com "Esconder dos buscadores" (padrão LIGADO); kit: cache imutável em `game/chapters/*`, `no-cache` em `build.json`/`project.json`/`retained.json`, os padrões de antes da F7 reconhecidos (md5) e trocados, ligar/desligar troca o kit; `PUBLICAR.md` com o endereço lembrado, os buscadores e o "republicar sem misturar versões"; varredura de privacidade também com os NOMES dos originais (`originalFileNames`: `.ppt[mx]`/`.pps[mx]`, ≥ 8 caracteres, no texto e no nome de qualquer arquivo → recusa); piso da `contentVersion` pelo site da pasta de saída (`publishedContentVersion` — o que a sombra do editor fazia); `playerBuildEnv` (ambiente EXPLÍCITO e mínimo do `vite build`); `printBuildError` (comum a build/export/deploy) |
| `commands/export.ts` (novo) | `exportCommand` / `EXPORT_COMMAND`: build (ou `--no-build`) + o pacote do D1 (`driverFor('zip' \| 'itch-zip')`, sem os retidos), resumo, guia do itch, sha256 do arquivo; contexto LOCAL, sem transporte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `commands/deploy.ts` (novo) | `deployCommand` / `DEPLOY_COMMAND`: `takeTokensFromEnv` (`VNBOBO_{GITHUB,CLOUDFLARE,VERCEL}_TOKEN` e qualquer `VNBOBO_*_TOKEN` lidos UMA vez e APAGADOS antes de tudo, no redator na hora); guardas ANTES de construir (sem TTY e sem `--yes` → recusa; `--yes` sem a variável → recusa e o cofre não abre); build do alvo; credencial: variável → cofre na memória + `connect` (a conta conferida contra a do `publish.json`); sem variável e interativo → cofre do Windows (`createCredentialStore`); plano → `planSummaryLines` (DESTINO primeiro, endereço, visibilidade, buscadores, histórico, arquivos, bytes, "de fora", avisos, excluídos) → pergunta s/N (`isYes`) ou o NOME digitado se o destino tem conteúdo de fora (`--yes` recusa esse caso) → `commit` com os eventos → `last` gravado no `publish.json` (relido e validado, gravação atômica); toda linha pelo redator (`redactedIO`); nenhuma rede aqui (o contrato "sem rede" do D1 confere os 2 arquivos — verde)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `test/`                     | `build-f7.test.ts` (25), `deploy-f7.test.ts` (16, hospedagens FALSAS GitHub + Cloudflare, canário), `export-f7.test.ts` (5), `f7-world.ts` (mundos sintéticos)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

### Decisões (com o motivo)

1. **A origem do SLIDE sai dos pedaços publicados** (`PUBLISH_CONFIG.slideOrigin: false` — além da lista do plano):
   medido nos 3 sites, TODO pedaço levava `origin.file` = o nome do `.pptm` original (Salve 50, JANTAR 44, SUB 124
   ocorrências com extensão). O player, o render e o runtime não leem; o verificador e a fidelidade leem o projeto.
   Sem isso o critério (a) "0 nomes de arquivo dos originais" não fecha. Bônus: pedaços −2 a −3 % (SUB 14,64 → 14,35 MB).
2. **Varredura dos NOMES dos originais** no build (recusa, como os caminhos do catálogo): só o nome COM a extensão do
   PowerPoint e ≥ 8 caracteres — o nome sem a extensão costuma ser o título do jogo (ex.: um "Meu Jogo(1).pptm" mostra "Meu Jogo(1)" na tela).
3. **`retained.json` sempre gravado** (`{ "files": [] }` sem versão publicada): o player (R1) lê sem cache e não leva
   404; formato `{ "files": [<caminho relativo a game/>] }` (atende o pedido 6 do D1).
4. **Retenção sem `publishTarget` = a de TODOS os alvos** publicados neste PC ("Testar no navegador" e `vnbobo build`
   nunca tiram do ar o que está no ar em nenhum alvo); com o alvo = só a dele (o que o `deploy` daquele alvo precisa).
5. **Poda do cache de pedaços só depois de 1 dia** sem ninguém citar: um "Testar" entre o `plan` e o `commit` não
   apaga os pedaços do plano.
6. **`publish.json` inválido = padrão seguro** (marco 2, `validatePublishFile`): um alvo errado invalida o arquivo
   inteiro → sem endereço e ESCONDIDO dos buscadores, com a nota (o leitor mínimo do marco 1 aproveitava o que dava).
7. **`danglingRefs` padrão `error`** no `vnbobo build`/`deploy` (estrito como antes); `warning` é do Publicar do editor.
   O neutralizador segue o critério do `editor/src/publish/sanitize.ts` (paridade medida: 9 = 9 achados na fixture
   com todos os tipos + F6; 0 = 0 nos 3 jogos — `local/.cache/w13/b1/parity.mts`).
8. **Piso da `contentVersion`** no build (de quem publica da mesma pasta): era a reescrita do `project.json` na sombra.
9. **`deploy --yes` com destino "de fora"** (`needsTypedConfirm`) RECUSA: em CI não há quem digite o nome; confirme uma
   vez sem `--yes`. Cancelar (n, Enter, outra coisa) = código 1, "nada foi enviado".
10. **Comandos novos como descritores** (`EXPORT_COMMAND`, `DEPLOY_COMMAND`) + `import.meta.main` com `import()`
    dinâmico do despachante (sem ciclo de módulos quando o arquiteto registrar).

### Medido (18/10/2026; máquina COMPARTILHADA: CPU 31–60 %, 2–3,4 GB livres, 8–15 processos node; brutos em `local/.cache/w13/b1/*.json`)

- **(a) os 3 sites antes (código de HEAD) × depois, mesmo player** (`compare-before-after.json`): Salve 174 → 175
  arquivos (143 iguais byte a byte), JANTAR 532 → 533 (504), SUB 963 → 964 (898). Diferem SÓ: `PUBLICAR.md`
  (regerado), `_headers`, `vercel.json`, `index.html` (só a linha da meta `robots`), `sw.js` (só a revisão do
  `index.html`), `game/build.json` (igual menos os nomes dos pedaços, `builtAt` e `totalBytes`), `game/project.json`
  (= o de antes SEM `import`, igualdade profunda), `game/retained.json` (novo, vazio) e os pedaços: 24/21/58 com nome
  novo, conteúdo = o de antes sem a origem do slide (todos), hash do nome = sha256 do conteúdo (todos). **Nomes dos
  originais com extensão** (`scan-{before,after}.json`): antes 50/44/124 ocorrências → **0/0/0**.
- **(b)** sintético (`build-f7.test.ts`) e numa CÓPIA do Salve (`real-bc.json`): mudar 1 slide → mudam SÓ
  `game/build.json`, 1 pedaço (nome novo) e `game/retained.json`, 0 removido, o retido = o pedaço velho; 3
  reconstruções sem publicar: 25 pedaços no site = os da atual + o da publicada (exato); nova publicada → 0 retido.
- **(c)** `buildCommand('salve')` numa cópia com um `publish.json` de teste: `og:image`
  `https://fulano-teste.github.io/salve/game/cover.9fb9e114.jpg`, `og:url`, `robots noindex,nofollow`, `X-Robots-Tag`
  no `_headers` e no `vercel.json`, terminal "(lembrado no publish.json)", o `publish.json` fora do site; o projeto de
  `local/` só lido (sha256 de todos os arquivos antes = depois).
- **(d) Publicar do SUB com × sem a pasta-sombra** (`measure-shadow.json`, mediana de 3 alternadas, cache quente): com a
  sombra (o caminho do editor quando ela entra: ler + tirar links + 878 links físicos + 1 JSON) 1,67 s + build 8,50 s
  = **10,17 s** (+ 0,28 s apagando a sombra); sem ela (`buildSite({ danglingRefs: 'warning' })`) **9,14 s**
  (9,14/9,19/8,82) — −1,0 s (≈ 10 %). Quem tira a sombra do editor é a D2 (Pedido 6).
- **(e) marco 2** (`real-e.json`): `vnbobo export subteste --itch` = o pacote do D1 na mesma pasta, **sha256 igual**
  (939 arquivos, 125.793.230 B); `--zip` igual (963 arquivos = o site menos o `retained.json`, 125.835.418 B); 47–71 s
  com a máquina carregada (o D1 mediu 5–8 s sozinho; as duas vias levaram o mesmo tempo). `vnbobo deploy` contra o
  GitHub e o Cloudflare FALSOS: `--yes` + variável publica; sem `--yes` com TTY falso a pergunta aparece e "n", Enter e
  "talvez" não enviam nada (0 push, o Pages nem é ligado), "s" publica; sem TTY recusa antes de construir (0 chamada
  REST); `--yes` sem a variável recusa e o cofre não abre; o cofre abre só no interativo sem a variável (1×); 2ª
  publicação depois de 1 slide: "1 novo, 2 alterados, 0 removidos", o pedaço da versão no ar continua na árvore,
  commit sem pai; Cloudflare 2ª sem mudança = 0 arquivos. **Canário: 0** no terminal, `publish.json`, pastas do
  projeto/site/cache, logs e eventos do contexto, objetos git DESCOMPRIMIDOS, `jwt` do Cloudflare, `process.env` depois
  da leitura e o ambiente do `vite build` (`playerBuildEnv` com o canário no ambiente).
- **`vite build` do player com o ambiente mínimo**: ok em 12,2 s, `sw.js` presente (22 variáveis).
- **Edge, Android emulado 800×360, toques reais** (`e2e-retention.json`): quem joga a v1 e avança para um pedaço que
  mudou na v2 DEPOIS da troca do site — com a versão publicada registrada: 0 erro HTTP/página/player, o pedaço velho
  servido (200), o slide aparece com o texto da v1; controle sem registro: 404 no pedaço velho e "slide não carregou"
  (o caso que a recuperação do R1 cobre). Fumaça dos 3 sites da nova linha de base (`e2e-baseline.json`): carregam,
  "Toque para jogar", Novo jogo, pedaços com hash (200), meta `robots`, 0 erro.
- **Custo**: `chunkSections` do SUB (JSON + sha256 dos 58 pedaços) 1.185 × 1.133 ms de HEAD (mediana de 5, +52 ms); o
  build inteiro alternado HEAD × B1 ficou no ruído da máquina (SUB 50–135 s por rodada; `timing.json`).

### Desvios do plano

- Os pedaços publicados também mudam de CONTEÚDO (sem a origem do slide — Decisão 1) e o `PUBLICAR.md` também muda: o
  critério (a) listava só nomes, `build.json`, `retained.json`, `robots`, kit e `import`.
- `--target` do `build` já é lido pelo `run`, mas a opção não está registrada no despachante (Pedido 1); pela API
  (`buildSite({ publishTarget })`) funciona.
- A sombra do editor também servia ao caso "pasta de assets à parte" (só nos roteiros do Edge): o build não ganhou
  `assetDir` (Pedido 6).

### Pendências

- **MANUAL (AC1 d — nenhum agente faz)**: `vnbobo deploy` com o token do Erick no GitHub de verdade.
- O itch "depois de uma reconstrução com retenção de verdade" (pendência do D1): os sites de `local/dist` ainda não têm
  versão publicada registrada (`retained.json` vazio); a exclusão dos retidos está provada no sintético.
- `cli/src/server.ts` (T11) serve `game/chapters/*` com `no-cache` (no ar o kit já os marca imutáveis): opcional.

### Pedidos

1. **Arquiteto (`cli/src/index.ts`, barril)**: em `COMMANDS`, `EXPORT_COMMAND` (de `./commands/export.ts`) e
   `DEPLOY_COMMAND` (de `./commands/deploy.ts`) — 1 linha cada; no `build`, `target: { type: 'string' }` nas opções e
   `[--target <id>]` no `usage`. Opcional no barril: `exportCommand`, `deployCommand`, `readPublishSettings`,
   `neutralizeDanglingRefs`, `describeNeutralized`, `PUBLISH_CONFIG`.
2. **Arquiteto (`cli/package.json` + lock)**: `"@vnbobo/deploy": "*"` (a CLI já importa; resolve pelo workspace).
3. **Arquiteto do formato (FORMATO §12, comentário de `types/build.ts`; §4)**: pedaço `<seção>.<n>.<hash8>.json`
   (sha256 do JSON publicado); `game/retained.json` = `{ "files": [...] }` (fora do manifesto); o `project.json`
   publicado sem `import`; os pedaços publicados sem a origem do slide; `publish.json` na pasta do projeto, fora do
   formato.
4. **D1 / arquiteto da F7 (`packages/deploy/test/**`)**: com a nova linha de base os testes com sites REAIS precisam
   contar o `game/retained.json`: `github-real.test.ts:68–69` (`962 + cover` → `+ 1`; `959 + cover` → `+ 1`: ele vai
   ao GitHub), `packages.test.ts:170` (o itch exclui o `retained.json`: `expected` − 1) e `:176` (o `.zip` também:
   `all.length − 1`) — 4 vermelhos medidos em 18/10, 22h25 (Salve, JANTAR e SUB no itch; SUB no GitHub). O `todo` do
   canário do B1 em `test/canary.test.ts` está coberto em `cli/test/deploy-f7.test.ts`. Cosmético: o aviso do
   Cloudflare "O token d Cloudflare vale…" (falta o "a").
5. **Dono do `@vnbobo/assets` (`assets/src/audio.ts:73`)**: `spawn` do ffmpeg com `env` explícito e mínimo (como o
   `playerBuildEnv`); hoje herda o ambiente (o `deploy` já tirou a variável antes do build, mas a regra pede explícito).
6. **D2 (`dev/publish-route.ts`, `src/publish/**`)**: publicar com `buildSite({ danglingRefs: 'warning', publishTarget
})` — sem `buildShadow`, `sanitize.ts`, `editorPatchesOnly`/`allow: ['patches']` e a reescrita da `contentVersion`
   (o build faz as três); `BuildResult.neutralized` + `describeNeutralized` para a lista "links quebrados";
   `BuildResult.cacheDir` → `PlanInput.cacheDir`. Só o caso de teste "pasta de assets à parte" ainda precisaria da
   sombra (ou de um `BuildOptions.assetDir`, que faço se pedirem).
7. **Arquiteto da F6 / L04 / L11**: a linha de base nova está em `local/dist` (+ `local/.cache/w13/b1/baseline.json`);
   com o nome = hash do conteúdo, a comparação "`game/**` byte a byte" vale direto (sem normalizar nomes); o
   `build-f5.test.ts` (P04) volta a passar com ela.
8. **R1 (informativo)**: formato do `retained.json` fixado (`{ "files": [...] }`); o cenário B do Edge mostra o 404 que
   a recuperação de vocês cobre quando não há registro.
9. **Arquiteto (`docs/CONTRATO_MUDANCAS.md`)**: registrar o B1 (tabela "Feito", Decisões 1–3 e 6, Pedidos 1–3).

#### Respostas do arquiteto da F7 (W14, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7")

1. **APLICADO** no barril: `EXPORT_COMMAND` e `DEPLOY_COMMAND` em `COMMANDS` (logo depois de `build`: a ajuda lista
   `export` e `deploy`); `target: { type: 'string' }` nas opções do `build` e `[--target <id>]` no uso; opcionais
   exportados: `exportCommand`, `deployCommand`, `readPublishSettings`, `neutralizeDanglingRefs`, `describeNeutralized`,
   `PUBLISH_CONFIG`. Ciclo de módulos: só `import type` do `index.ts` nos dois comandos (conferido).
2. **APLICADO**: `"@vnbobo/deploy": "*"` nas `dependencies` (+ lock).
3. **ADIADO**: o formato está congelado na onda 1 da F6 (o FORMATO §12 é do arquiteto do formato).
4. **APLICADO** (o D1 está fechado; o pedido era "D1 / arquiteto da F7"): as contagens com o `retained.json` →
   `github-real` e `packages` 11/11 verdes.
5. **Pendência** (dono do `@vnbobo/assets`) — `docs/PLANO_F7.md` §2.2.
   6.–8. Feitos/informativos.
6. **REGISTRADO** no CONTRATO_MUDANCAS ("W14").

### Portão

`npm run gate -- cli --paths packages/cli/src/commands/{build,export,deploy}.ts packages/cli/src/config.ts
packages/cli/test/{build-f7,deploy-f7,export-f7}.test.ts packages/cli/test/f7-world.ts packages/cli/test/commands.test.ts`
(o `CONTRACT.md` fica fora do `--paths`: ele já não passava no Prettier no HEAD). **18/10, 23h28: VERDE** —
typecheck ok, 10 arquivos / 128 testes do projeto `cli` em 25 s (2 min 57 s na rodada anterior, com a máquina
carregada), Prettier dos caminhos ok. Fora do portão, conferidos: `deploy/test/no-network.test.ts` (o contrato "sem
rede" já varre `export.ts`/`deploy.ts`: verde), `editor/test/publish-{core,route}.test.ts` (27 verdes) e
`player/test/version-real.test.ts` (3 verdes) contra a nova linha de base.

## L04-A (F6) — empacotador SEGURO dos scripts, CSP do site, guarda da CLI, contagens do `report` (W13, 19/10/2026) — FEITA

**Anúncio — MARCO "L04-A (empacotar)" PRONTO** (a L10 espera por ele — PLANO_F6 §2): `bundleScript(projectDir, { id,
entry }, outDir, { bundler? })` em `cli/src/scripts.ts` → `ScriptBundle { file, bytes, bundler: 'vite' | 'strip',
warnings, ms }` (avisos pt-BR de `eval`/`new Function`); `ScriptNeedsBundlerError` (via sem o Vite, script com import);
`bundleScriptModule(…)` (`commands/build.ts`) continua com a mesma assinatura (+ `opts` opcional) e devolve o caminho;
`scanModuleSyntax`, `importMetaUses`, `unsafeCodeWarnings`, `kitEntry`; da correção final: `checkScriptModuleIds`,
`astFacts`, `astFactsOf`, `embeddedFileInOutput`, `SCRIPT_BUNDLE_LIMITS`. CSP: `PLAYER_CSP`, `PLAYER_CSP_META`,
`withPlayerCsp(html)`, `indexHtmlCspProblems(html)` em `cli/src/csp.ts`. Pela entrada `@vnbobo/cli/site` depois do
Pedido 1 (até lá: import relativo do fonte, como os testes).

**Dono (PLANO_F6 §3, linha L04):** `cli/src/commands/build.ts` (SÓ `bundleScriptModule`/`bundleScripts`, o campo
`BuildOptions.scriptBundler`, o bloco da CSP do `index.html`, os imports e o parágrafo "F6" do cabeçalho — trechos
disjuntos dos do B1), `cli/src/server-preview.ts` (scripts, guarda e a CSP da prévia), `cli/src/config.ts` (só a
guarda), `cli/src/commands/report.ts` (contagens da F6) e os arquivos NOVOS da L04-A: `cli/src/scripts.ts`,
`cli/src/csp.ts`, `cli/test/{script-world.ts, bundle-security.test.ts, build-scripts.test.ts,
build-scripts-edge.test.ts, report-scripts.test.ts}`. Os dois `src` novos tiram o empacotador e a CSP de dentro do
`build.ts`, que é dividido com o B1; o `build-security.test.ts` do arquiteto continua verde sem mudança.

### Feito

| Onde                                    | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `scripts.ts` (novo) — via do Vite       | `configFile: false`; `root`, `envDir`, `cacheDir` e a SAÍDA numa pasta TEMPORÁRIA vazia (nada do projeto é lido como config: `.env*`, `postcss.config.*`, `vite.config.*`); `css.postcss: {}`; `publicDir: false`; um arquivo só (`codeSplitting: false`, `modulePreload: false`), conferido (outro arquivo gerado = erro); plugin `vnbobo:scripts-confinados`: do PROJETO só relativo `./`/`../` SEM `?`/`#` que resolva DENTRO de `scripts/` com `.ts`/`.js`/`.mjs`, ou exatamente `vnbobo/kit`; recusa com mensagem pt-BR (cita o arquivo de `scripts/` que importou): pacote npm, `node:`, endereço, caminho absoluto, query (`?raw`, `?url`, `?worker`, `?inline`), CSS/JSON/imagem/texto, sair da pasta (pelo CAMINHO antes de resolver e pelo resolvido — links simbólicos incluídos), `"vnbobo"` como valor ("só tem TIPOS"), `\0…` escrito no script; `import.meta` (menos `.env`, que sai só com BASE_URL/MODE/DEV/PROD/SSR — `envPrefix` impossível) pela ÁRVORE INTEIRA lida no worker da conferência (correção final, abaixo) e de novo pelo lexer; o `load` recusa o que estiver fora de `scripts/` e da engine; saída minificada por completo e SEM comentários |
| `scripts.ts` — `vnbobo/kit`             | o kit dos minigames PRÉ-EMPACOTADO (`kitBundle`: o kit + o pedaço do `runtime/core` que ele usa, um arquivo sem imports, gerado 1× por processo e por carimbo das fontes de `modules/src/kit`, `runtime/src/core`, `format/src`; só arquivos da engine entram) servido como módulo virtual; a entrada é o FONTE do kit (`kitEntry`, contorno do pedido `exports["./kit"]`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scripts.ts` — via sem o Vite (`strip`) | `auto` cai nela quando `import('vite')` dá `ERR_MODULE_NOT_FOUND` (pacote portátil); `stripTypeScriptTypes` do Node (modo `strip`) de UM arquivo, sem minificar (as linhas ficam no lugar); `scanModuleSyntax` (lexer que pula comentários, strings, modelos com `${}` aninhado e regex) acha `import`/`export … from`/`import()`: o resto vazio de `import { type X } from 'vnbobo'` é apagado, o resto = `ScriptNeedsBundlerError` com as linhas; `enum`/`namespace` = mensagem pt-BR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `scripts.ts` — entrada                  | ID do módulo de script = nome de arquivo (`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`: o formato só pede `nonEmpty`, e `game/scripts/<id>.js` com `../` sairia da pasta; nomes reservados do Windows — `CON`, `NUL`, `AUX`, `PRN`, `COM0-9`, `LPT0-9` — recusados); entrada em `scripts/`, `.ts/.js/.mjs`, existente, real (`realpath`) dentro de `scripts/`; `scripts/` que é atalho (link/junção) = recusa; `checkScriptModuleIds`: IDs de script repetidos ou iguais ignorando maiúsculas/minúsculas = recusa (build e prévia)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `scripts.ts` — avisos                   | `unsafeCodeWarnings`: `eval(`, `new Function(`/`Function(`, `setTimeout/setInterval("…")` no JS GERADO → aviso pt-BR ("o site publicado BLOQUEIA (CSP sem unsafe-eval)")                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `build.ts`                              | `bundleScripts` pelo `bundleScript` (avisos → `notes`; `ScriptNeedsBundlerError` → nota e o módulo fica fora do `BuildManifest.scripts`, o build segue); `BuildOptions.scriptBundler`; `index.html` publicado = `withPlayerCsp(injectHead(…))`, e `indexHtmlCspProblems` RECUSA (antes de tocar na saída) script embutido, `on…=`, `javascript:`, CSP ausente/repetida/diferente/depois de um `<script>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `csp.ts` (novo)                         | `PLAYER_CSP` = `script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'`; a meta entra logo depois do `<meta charset>`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `server-preview.ts`                     | `ENGINE_ACCEPT` nas 3 validações; `/game/scripts/<id>.js` pelo `bundleScript` (avisos no log; recusa = 500 com a mensagem) e reempacota quando QUALQUER arquivo de `scripts/` muda (antes: só a entrada); `transformIndexHtml` com a MESMA CSP do site                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `config.ts`                             | `loadProjectDir` valida com `ENGINE_ACCEPT` (a constante); `{ f5: 'refuse' }` liga as duas guardas (o de antes)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `report.ts`                             | `logicStats`/`hasLogic`/`logicStatsLine`/`logicHtml`: scripts, "Executar macro" (`runScript` em slides, layouts e Regras do Capítulo), Regras do Slide/do Capítulo, temporizadores, HUD (capítulos; slides com o HUD oculto/à mostra), componentes (raízes, por tipo), "mostrar só quando", "só avançar quando", barras (`meter`), "trocar imagem conforme" (`imageExpr`); no terminal e no `report.html` (`ReportContext.logic`, `ReportRunResult.logic`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Correção final (19/10, depois da verificação independente — `needs_fixes`: 1 blocker, 1 major, 3 minors)

| Achado                                                                                                                                                                                                                                                                                                                                                                                                    | Conserto                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **BLOCKER** — a conferência de `import.meta` era FAIL-OPEN: a varredura recursiva da árvore desistia em 2.000 níveis e tratava o resto como limpo; `!!!…(2.100×) new URL('../segredo.txt', import.meta.url)` (idem `{a:` ×700, `f(` ×1.000) passava e o plugin de assets do Vite EMBUTIA o arquivo em base64 — pelo `vnbobo build`, um arquivo 4 pastas ACIMA do projeto ia para `game/scripts/placar.js` | `astFacts` (exportada): percorre a árvore INTEIRA com pilha explícita, sem limite (100.000 níveis no teste). A árvore vem de `astFactsOf`: o leitor do PRÓPRIO Vite (`rolldown/parseAst`, resolvido a partir do `vite`, `preserveParens`) num `worker_thread` com pilha de 1 GiB (`SCRIPT_BUNDLE_LIMITS.gateStackMb`), persistente e `unref` (só segura o processo com pedido pendente). **Falha fechada**: erro de leitura = recusa com a linha ("erro de sintaxe em scripts/x.ts (linha N): …"), worker que cai = recusa ("não foi possível conferir…"). Defesa extra 1: o lexer (`scanModuleSyntax`, iterativo) confere `import.meta` de novo (na dúvida acha a mais). Defesa extra 2: `embeddedFileInOutput` — a SAÍDA não pode ter `data:` que não esteja escrito no código dos scripts/do kit, nem `__VITE_ASSET__`/`__VITE_PUBLIC_ASSET__` |
| **MAJOR** — `import.meta.env` liberado com a premissa "vazio", mas o Vite também lê as `VITE_*` do AMBIENTE do processo: um `VITE_TOKEN_DO_CI` do shell/CI ia para o site                                                                                                                                                                                                                                 | `envPrefix` impossível (`VNBOBO_SEM_AMBIENTE_<uuid>_`, sorteado por processo) no build do script E no do kit: `import.meta.env` sai só com `BASE_URL`/`MODE`/`DEV`/`PROD`/`SSR` (inteiro, `.X`, `['X']`, `Object.keys` e espalhado — sonda 5 refeita). Mantido liberado (não recusado): o `build-security.test.ts` do arquiteto usa `import.meta.env.VITE_SEGREDO ?? 'nada'` e `import.meta.env.DEV` é idioma comum e inofensivo                                                                                                                                                                                                                                                                                                                                                                                                                  |
| minor — `//#region <caminho da pasta do projeto>` no JS publicado (o modo lib `es` do Vite não tira espaços/comentários)                                                                                                                                                                                                                                                                                  | `rolldownOptions.output: { minify: true, comments: false }`: nenhum comentário; o Heli de 150 linhas caiu de 6.448 B para **4.077 B**; teste: nenhum `#region` nem pedaço do caminho do projeto/engine (`AppData`, `3D Objects`, `local/projects`, `scripts/`, `packages/`, `kit/index`, a pasta temporária)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| minor — IDs "Heli" e "heli" (ou repetidos) viram o MESMO arquivo no Windows/macOS                                                                                                                                                                                                                                                                                                                         | `checkScriptModuleIds(modules)` no `bundleScripts` (build) e no GET da prévia: recusa pt-BR ("os IDs só diferem em maiúsculas/minúsculas e viram o MESMO arquivo game/scripts/heli.js no Windows/macOS — renomeie um deles"). De passagem: nome reservado do Windows como ID = recusa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| minor — aninhamento fundo DERRUBAVA o processo (estouro de pilha 0xC00000FD no empacotador nativo; `vnbobo build` morria sem mensagem, a prévia caía no GET)                                                                                                                                                                                                                                              | a profundidade da árvore (em nós, `ParenthesizedExpression` incluído) é medida no worker e acima de `SCRIPT_BUNDLE_LIMITS.maxDepth` = 300 o arquivo é RECUSADO antes do empacotador nativo ver o código ("tem código aninhado demais (1104 níveis; máximo 300) — divida em funções…"); arquivo acima de 1 MiB (`maxChars`, o mesmo limite de gravação do editor) = recusa. O conserto pedido (contar `( [ {` no lexer) NÃO bastaria: ternários/setas/`if` encadeados também derrubavam, e o lexer é enganável (`x = {} / [/'/][0], [[[…` engana um lexer com regex e um sem) — a árvore exata no worker não                                                                                                                                                                                                                                       |

### Decisões (com o motivo)

1. **A CSP entra pelo BUILD (e pela prévia da CLI), não no `packages/player/index.html`** (desvio do "CSP no
   `player/index.html`" do plano): o "Jogar no Celular" do editor serve o `index.html` do player com um script de
   recarga EMBUTIDO (`editor/src/preview/phone-protocol.ts` `liveReloadScript`, injetado pelo `sendIndex` de
   `dev/preview-route.ts`) — com a meta no fonte, a recarga do celular pararia (Pedido 3). O site publicado (o risco do
   F6_DESENHO §D7.6) e a prévia da CLI saem com a CSP; o build confere o `index.html` FINAL, qualquer que seja o player
   (até um bundle velho do cache). Quando o editor externalizar o script, a meta pode morar no fonte (1 linha, L04-B).
2. **Raiz, `.env`, cache do Vite e saída numa pasta temporária** (o plano pedia só o `envDir`): nada do projeto vira
   config, e a saída temporária deixa conferir "um arquivo só" antes de copiar para o site.
3. **`import.meta` recusado (menos `.env`)** — achado da sonda do começo da tarefa contra o conserto mínimo de 18/10:
   `new URL('../segredo.txt', import.meta.url)` COPIAVA o arquivo de fora para a saída (o plugin de assets do Vite lê o
   disco sem passar pela resolução); `new Worker(new URL('./w.ts', import.meta.url))` empacotava o worker SEM o plugin
   (o `'../segredo.txt?raw'` dele vazava); `./a.css`, `./dados.json`, `./util.ts?raw` e caminho absoluto passavam.
   Todos recusados agora (um teste por caso). Correção final: a recusa vale em QUALQUER profundidade (a árvore inteira,
   sem limite) e `.env` sai sem as variáveis do ambiente (tabela acima).
4. **Sair da pasta é conferido PELO CAMINHO antes da query**: `'../x?raw'` diz "fica fora da pasta scripts/" (o que
   importa ao usuário — e mantém o `build-security.test.ts` do arquiteto verde sem edição).
5. **`vnbobo/kit` pré-empacotado**: resolver o kit direto relia e reanalisava o `runtime/core` + o `format` a cada
   script (medido: ~360 ms por script de 150 linhas); pré-empacotado, 1 build do kit por processo.
6. **Via sem o Vite: o script com import fica de FORA, com a nota, e o Publicar segue** (critério (g) "sem quebrar o
   Publicar"). Lexer próprio (sem dependência nova) só nessa via; na do Vite, a árvore EXATA do rolldown (desde a
   correção final, lida no worker de pilha grande — `astFactsOf` — e não pelo `this.parse` na linha principal) — sem o
   `stripTypeScriptTypes`, cujo `ExperimentalWarning` sujaria a saída do `vnbobo build`. A via sem o Vite não tem leitor
   nativo no processo: aninhamento fundo lá dá `RangeError` capturável (medido: 200.000 `[` → "erro de sintaxe
   (Maximum call stack size exceeded)", sem derrubar nada).
7. **`index.html` com script embutido = RECUSA** (não nota): a CSP o quebraria no ar. `eval` num SCRIPT = aviso (o
   resto do jogo funciona; o script falha naquele ponto).
8. **ID do módulo de script validado como nome de arquivo** (achado: o formato só pede `nonEmpty`).
9. **Conferência num `worker_thread` com pilha grande, não num processo filho nem só no lexer** (correção final): o
   leitor nativo na linha principal estourava com 10.000 colchetes (e o empacotador com ~1.200), e um estouro de pilha
   nativo MATA o processo (não vira exceção). O worker com 1 GiB leu 1 MiB de aninhamento puro nas 13 formas medidas
   (colchetes, parênteses, objetos, chamadas, `!`, `+`, ternário, `=`, setas, modelos, `new`, genéricos, `if`) em ≤ 4 s;
   é persistente (o 1º pedido custa ~120 ms; os seguintes ~1 ms) — um processo filho por script furaria o critério (e).
   Lexer sozinho: enganável (ver a tabela). A árvore (com parênteses) é a do MESMO leitor que o empacotador usa.
10. **`maxDepth` = 300 nós**: o código real do repositório (1.334 arquivos de `packages/`) chega a 58; com 290 todas as
    formas medidas EMPACOTAM (colchetes, parênteses, modelos, chamadas, ternários, setas, `!`, `new`, `=`, membros,
    blocos, `if`/`else if`, genéricos); o empacotador caía a partir de ~1.200 (colchetes) e ~3.000 (ternários/setas).
11. **A saída é conferida contra o código** (`embeddedFileInOutput`): um `data:` só passa se estiver ESCRITO num arquivo
    de `scripts/` (ou no kit) — o jeito do Vite embutir um arquivo do disco nunca está. Falso positivo possível (e
    aceito: recusa com a mensagem): o minificador juntar dois textos constantes num `data:` novo.

### Medido (19/10/2026; máquina COMPARTILHADA: 27–29 processos node dos outros agentes, 0,6–1,8 GB livres; brutos em `local/.cache/w13/L04-A/`)

- **(h) segurança** (`bundle-security.test.ts`, 24 testes): projeto sintético com `postcss.config.{mjs,js}` e
  `vite.config.mjs` que gravam um MARCADOR (na raiz e em `scripts/`), `.env`/`.env.production` com `VITE_SEGREDO=…`
  (na raiz e em `scripts/`), `segredo.txt`, `x` e `../fora.ts` com um segredo. Pelo **empacotador** (18 ataques:
  `../x?raw`, `../segredo.txt?raw`, `./a.css`, `../../fora.ts`, `lodash`, `node:fs`, URL, `.json`,
  `./util.ts?raw|?url|?worker`, `vnbobo` como valor, `new URL(…, import.meta.url)`, `import.meta.glob`,
  `new Worker(new URL(…))`, `import('../segredo.txt')`, ``import(`../${n}.txt`)``, `'\0foo'`), pelo **`vnbobo build`**
  (5 deles: build RECUSADO, a saída nem é criada) e pela **prévia da CLI** (GET `/game/scripts/<id>.js` num servidor
  HTTP de verdade: 500 com a mensagem pt-BR): **marcador AUSENTE em todos; `VITE_SEGREDO` e os segredos ausentes de
  toda saída**; nada novo na pasta do projeto (nem `node_modules/.vite`); o Heli sintético (kit + import relativo) e um
  script com `.ts` + `.mjs` de subpasta saem autocontidos (nenhum import no JS gerado); `import.meta.env.VITE_SEGREDO`
  sai vazio — do `.env` E do ambiente do processo (correção final). A parte "pela rota da L10" é o (n) da L10.
- **Correção final (19/10, 09h30–10h20; máquina compartilhada, ~21 processos node; brutos em
  `local/.cache/w13/L04-A-finalfix/`)**: as sondas da verificação refeitas contra o código novo — `probe6b` (`!` ×2.100,
  `{a:` ×700, `f(` ×1.000, `[` ×1.100, `[` ×20.000, `(` ×5.000, `!` ×200.000, todos com `import.meta.url`): RECUSADOS,
  nenhum processo caiu; `deep-build` (arquivo 4 pastas acima do projeto, pelo `buildSite`): build RECUSADO com
  "import.meta.url … (linha 2) não é permitido"; `envleak-build` (`VITE_TOKEN_DO_CI` no ambiente): `placar.js` =
  `({BASE_URL:'/',DEV:!1,MODE:'production',PROD:!0,SSR:!1})`, 0 achados; `probe.mts` (59 casos, via do Vite + via sem
  o Vite): **0 mudança de resultado** contra a rodada do verificador; `probe2/3/5/7` sem vazamento (o `caseCollision`
  do `probe3` chama o `bundleScript` direto — a conferência é no build/prévia); `probe4` (build numa pasta do
  repositório): `function e(e,t){return e+t}var t=()=>({v:e(1,2)});export{t as default};` (sem `//#region`).
  Profundidade (`depth-case.mts`, um processo por caso): ANTES, o empacotador CAÍA com `[`/`(`/modelos ×1.200 e
  ternário/setas/chamadas ×3.000, o leitor na linha principal com `[` ×10.000 e ternário/`=`/`new`/setas ×20.000;
  DEPOIS, todos RECUSADOS com "aninhado demais" (até 1 MiB: `(` ×524.000 em 3,0 s, `!` ×1.048.000 em 4,4 s; acima de
  1 MiB recusa pelo tamanho em 0,7 s) e as 13 formas com 280–290 níveis EMPACOTAM. **(e)** refeito (`perf2.mts`): Heli
  de 150 linhas **4.077 B**; 1º 508 ms (kit + worker), depois parede mediana **55 ms** (máx. 65), CPU mediana 63 ms.
- **(d)** `import _ from 'lodash'` → `Módulo lodash: "lodash" (em scripts/lodash.ts) é um pacote (npm) — um script só
importa arquivos .ts, .js ou .mjs de dentro da pasta scripts/ (ou "vnbobo/kit")`.
- **(c)** Edge, Android emulado 800×360, toques (`build-scripts-edge.test.ts`): site do `buildSite` com o player DE
  VERDADE (`resolvePlayerDist`) e 2 scripts; o build AVISOU (`O script "mau" … usa eval(…), new Function(…): o site
publicado BLOQUEIA`); o `game/scripts/mau.js` carrega (mesma origem) e o `eval` e o `new Function` DENTRO dele dão
  `EvalError`; `setTimeout("…")`, `<script>` embutido e `onclick=` criados pela página = bloqueados; violações
  `script-src`: 3 `eval` + 2 `inline` (exatas). Medido de passagem: código avaliado PELO PROTOCOLO (o `page.evaluate`)
  é isento da CSP, e o `page.waitForFunction('texto')` do Playwright FALHA (`EvalError`) num site com a CSP (Pedido 6).
- **(e)** Heli sintético de **150 linhas** (kit + import relativo): **6.447–6.468 B** (≤ 8 KB). Máquina calma (rodada do
  teste, 03h33): 1º 454 ms (com o kit), depois **44/44/49/53/55/64/89 ms (mediana 53)**. Máquina carregada
  (03h49–03h51; 27–29 processos node, 0,6 GB livres): parede mediana 284–788 ms, mas **tempo de CPU mediana 63 ms
  (p95 94)** — a parede ali é fila do sistema; o teste confere a CPU (regra 15). Script pequeno sem kit: 167 B, CPU
  mediana 31 ms. Via sem o Vite: 5,8–8 ms (calma). `perf.mts` + `perf-*.json`.
- **(g)** o `@vnbobo/cli/site` EMPACOTADO como no pacote portátil (rolldown SSR, `sharp`/`vite` externos, numa pasta
  temporária FORA do repositório com `node_modules/` só com o `sharp` e as fontes livres — `portable.mts`):
  `import('vite')` = `ERR_MODULE_NOT_FOUND`; o Publicar (`buildSite`) de um projeto com 2 scripts terminou em 315 ms —
  o de arquivo único publicado (`game/scripts/unico.js`, tipos tirados), o com import FORA, com a nota (`Script
"composto" (scripts/composto.ts) não publicado: ele importa outros arquivos (linha 1: "./util.ts") …`). Também no
  Vitest, com um gancho do Node que esconde o `vite` (`build-scripts.test.ts`). "Joga" o script = L04-B.
- **(b)** os 3 sites RECONSTRUÍDOS (`sites.mts`; saída em `local/.cache/w13/L04-A/sites/<jogo>`, `local/dist` intocado) ×
  a linha de base do B1 (`local/dist`, 18/10 22h22): **Salve 175/175, JANTAR 533/533, SUB 964/964 arquivos; `game/**`
  byte a byte igual (o `build.json` só no `builtAt`); mudaram SÓ `index.html`, `sw.js` e `assets/*` (JS/CSS do
  player)**; CSP antes do script, 0 script embutido, o aviso do `file://` da R1 presente. Edge com a CSP (`walk.mts`,
  Android 800×360, toques — substitui os roteiros privados da W7, que servem `local/dist` SEM a CSP): passeio por
  toques de **60 entradas de slide** em cada jogo (Salve 60 distintas, JANTAR 20 — o hub em laço —, SUB 60), **slides
  parados 118/141/362 montados com 431/854/2.239 imagens**, o **service worker** de verdade (`?sw=1`) registrado e
  controlando a página: **0 violação de CSP, 0 erro de página/console, 0 resposta ≥ 400, 0 erro do jogo** nos 3 (Salve
  191 s, JANTAR 21 s, SUB 170 s). O ❚❚ foi tocado, mas o menu de pausa não foi conferido (sem o seletor nos 3 — L04-B).
- **Prévia da CLI com a CSP** (Vite de desenvolvimento, player do fonte): título → 1º slide da fixture, o script servido
  e importado, 0 violação, 0 erro (`build-scripts-edge.test.ts`; verde em 5 rodadas — a 1ª sem a nova tentativa caiu
  numa recarga do Vite ao otimizar dependências, agora tolerada).
- **Guarda**: a fixture `logic` (HUD, regras, temporizadores, barras, `imageExpr`, script) carrega, CONSTRÓI (com
  `game/scripts/heli.js`) e publica `chapters[].watches`/`hud`; com `{ f5: 'refuse' }` recusa com "este projeto usa a
  lógica da F6 (…) — atualize o VNbobo".
- **`vnbobo report`** na fixture `logic`: `Lógica (F6): 1 script(s) (1 "Executar macro"), 3 regra(s) (1 do capítulo),
2 temporizador(es), HUD em 1 capítulo(s) (oculto em 2, à mostra em 1 slide(s)), 1 componente(s) (counter ×1),
"mostrar só quando" 1, "só avançar quando" 1, barras 2, "trocar imagem conforme" 3` (campo a campo); a `minimal`: nada.

### Testes

`bundle-security.test.ts` (37 depois da correção final: + `import.meta` aninhado fundo nas 3 formas da verificação
— também pelo build e pela prévia —, 4 aninhamentos que derrubavam o processo, `astFacts` com 100.000 níveis,
`astFactsOf` no worker, `embeddedFileInOutput`, `VITE_*` do ambiente pelo empacotador/build/prévia, saída sem
comentários nem caminhos, IDs só diferentes na caixa pelo build/prévia, nomes reservados), `build-scripts.test.ts` (16: lexer, via sem o Vite + pacote portátil simulado, avisos,
CSP, guarda, desempenho), `build-scripts-edge.test.ts` (4, Edge; pulado sem o Edge), `report-scripts.test.ts` (3);
apoio `script-world.ts`.

### Desvios do plano

- CSP pelo build/prévia, não no fonte do player (Decisão 1).
- (a), (f) e a parte "joga" do (g) são da L04-B (o player carregar os scripts); o (n) é da L10.
- (e) com a máquina carregada: o limite foi conferido em tempo de CPU (a parede com a máquina calma está acima).
- Os roteiros privados da W7 não foram refeitos: `walk.mts` é o substituto com a CSP (eles servem `local/dist`).
- Arquivos novos fora da linha da matriz (`scripts.ts`, `csp.ts` — ver "Dono").

### Pendências

- **L04-B**: o player carrega `game/scripts/<id>.js` (o `import()` medido aqui é o que o carregador fará); a guarda
  `ENGINE_ACCEPT` no `player/src/app.ts` (marco da L02 m1b); "Baixar capítulo" com os scripts e
  `collectDynamicAssetIds`; `assets/src/plan.ts` (`imageExpr` e os `setImage` das Regras do Capítulo — pedido da L00);
  o gancho 1 da R1 no `app.ts` (espera o barril do runtime exportar `createVersionedSlideSource`); o menu de pausa no
  passeio com a CSP.
- **MANUAL**: Android de verdade com um site com a CSP (o Erick).
- Correção final: o worker da conferência com pilha de 1 GiB só foi medido no Windows; se um sistema não criar a
  thread, o empacotador RECUSA os scripts ("não foi possível conferir…" — falha fechada) e `gateStackMb` pode baixar
  junto com `maxChars` (512 MiB aguentaram 260.000 colchetes). A via sem o Vite não muda.
- `packages/player/dist` não foi regerado (o `resolvePlayerDist` usa o bundle em dia de `local/.cache/player`).

### Pedidos

1. **Arquiteto (`cli/src/site.ts`)**: exportar `bundleScript`, `bundleScriptModule`, `ScriptNeedsBundlerError`,
   `unsafeCodeWarnings`, `kitEntry` e os tipos `ScriptBundle`/`ScriptBundleOptions`/`ScriptBundler` (de
   `./scripts.ts`/`./commands/build.ts`) e `PLAYER_CSP`, `withPlayerCsp`, `indexHtmlCspProblems` (de `./csp.ts`) — a
   rota da L10 e o editor importam por `@vnbobo/cli/site` (nenhum dos dois puxa o `vite` estático: o
   `site-entry.test.ts` continua verde).
2. **Arquiteto dos minigames (`@vnbobo/modules/package.json`)**: `exports["./kit"]: "./src/kit/index.ts"`. Contorno em
   uso: `kitEntry()` = o fonte em `packages/modules/src/kit/index.ts`.
3. **Arquiteto do editor (L01; `src/preview/phone-protocol.ts` + `dev/preview-route.ts`)**: o script de recarga do
   "Jogar no Celular" como ARQUIVO (`./__live.js`, servido pela rota) em vez de embutido, e o `index.html` servido por
   `withPlayerCsp(html)` — o celular passa a jogar sob a MESMA CSP do site (um `eval` num script falha na prévia como
   falharia no ar). Depois disso a meta pode ir para o `player/index.html` (L04-B).
4. **Arquiteto (`docs/CONTRATO_MUDANCAS.md`; FORMATO §5.9/§12)**: registrar a L04-A (arquivos novos, regras de import,
   `import.meta` recusado, `index.html` com script embutido recusado, `ENGINE_ACCEPT` na CLI, contagens do `report`,
   ganchos 2 e 3 da R1 aplicados no player — `player/CONTRACT.md`, seção L04-A). Proposta ao formato: `ModuleDecl.id`
   de um módulo `scripts/…` com o padrão de nome de arquivo (`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`), sem nome reservado
   do Windows e ÚNICO ignorando maiúsculas/minúsculas — a CLI já recusa (`checkScriptModuleIds`); no formato o editor
   avisaria antes do build. Registrar também a correção final (conferência no worker, `maxDepth`, `envPrefix`).
5. **L10**: empacotar SÓ projeto com confiança e pelo `bundleScript` (a regra de imports, o `import.meta`, a
   profundidade e o `envPrefix` vêm dele) e chamar `checkScriptModuleIds(project.modules)` antes (como o build); o
   (n) pode reaproveitar a tabela `ATTACKS` de `cli/test/bundle-security.test.ts`; o lint do `eval` pode usar o mesmo
   `unsafeCodeWarnings`; `import type { … } from 'vnbobo'` e `vnbobo/kit` são as únicas entradas fora de `scripts/`.
6. **Quem testa no Edge contra um site com a CSP (L11, AC1, R1, os roteiros da W7)**: `page.waitForFunction('texto')`
   falha (`EvalError` — o Playwright avalia o texto com `eval` dentro da página); use predicado FUNÇÃO. O
   `page.evaluate` é isento: para provar a CSP, use código da página (um `import()` de script, `setTimeout("…")`, um
   `<script>` criado).
7. **B1 (informativo)**: no `build.ts` mexi só em `bundleScriptModule`/`bundleScripts`, `BuildOptions.scriptBundler`, o
   bloco do `index.html`, os imports (`mkdtemp`/`tmpdir` saíram — eram só do empacotador velho) e o cabeçalho; os
   testes do B1 (`build-f7`, `deploy-f7`, `export-f7`) continuam verdes.

### Portão

`npm run gate -- cli --paths packages/cli/src/{scripts,csp,server-preview,config}.ts
packages/cli/src/commands/{build,report}.ts packages/cli/test/{script-world.ts,bundle-security.test.ts,build-scripts.test.ts,build-scripts-edge.test.ts,report-scripts.test.ts}`:
**19/10, 04h00: VERDE** (2ª rodada, com o código final; a 1ª, 03h52, também) — typecheck ok, 14 arquivos / 175 testes
do projeto `cli` em 20 s, Prettier dos caminhos ok (log em `local/.cache/w13/L04-A/gate-cli.log`). Fora do portão, conferidos
verdes: `editor/test/{publish-route,deploy-route,publish-core}.test.ts` (40 — usam o `buildSite`).
**Correção final — mesmo comando: 19/10, 10h30: VERDE** — typecheck ok, **14 arquivos / 188 testes** do projeto `cli`
(Edge incluído, 0 pulado) em 267 s com 30–41 processos node na máquina, Prettier dos caminhos ok
(`local/.cache/w13/L04-A-finalfix/gate-cli-4.log`; a 1ª rodada, 09h56, também verde em 116 s — `gate-cli.log`). Entre
as duas, 2 rodadas com a máquina no pico (43 processos node; 383–540 s) caíram SÓ por tempo, com os 188 testes
passando ou só o tempo estourado: o `afterAll` (apagar as pastas temporárias > 10 s) do `commands.test.ts` e do meu
`build-scripts.test.ts`, e o teste do B1 em `build-f7.test.ts` que roda um `buildSite` no limite padrão de 5 s (5,2 s;
o projeto dele não tem script). Nos meus 3 arquivos de teste o `afterAll` da limpeza passou a ter 120 s.

### Respostas do arquiteto da F6 de plantão (W13 onda 1, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 1")

1. **APLICADO**: `src/site.ts` exporta `bundleScript`, `bundleScriptModule`, `checkScriptModuleIds`, `kitEntry`,
   `ScriptNeedsBundlerError`, `SCRIPT_BUNDLE_LIMITS`, `SCRIPT_MODULE_ID_RE`, `unsafeCodeWarnings` (+ `ScriptBundle`,
   `ScriptBundleOptions`, `ScriptBundler`) e `PLAYER_CSP`, `withPlayerCsp`, `indexHtmlCspProblems` (`site-entry.test.ts`
   verde: o `vite` continua só sob demanda).
2. **APLICADO**: `@vnbobo/modules` com `exports["./kit"]` (o `kitEntry()` continua valendo).
3. **ENCAMINHADO à L04-B** (o "Jogar no Celular" com o script de recarga em arquivo e a CSP; depois a meta no
   `player/index.html`).
4. Registro **FEITO**; a proposta do `ModuleDecl.id` de script no FORMATO **ADIADA** (L11): no validador ela recusaria
   antes, com outra frase, o que a CLI já recusa — a regra fica uma só (`checkScriptModuleIds`).
5. **ENCAMINHADO à L10**. 6 e 7 **REGISTRADOS** (o prazo explícito do `build-f7.test.ts` é do B1, na próxima passada da
   F7).

Também do plantão (Pedido 3 da L03): `src/commands/verify.ts` — `projectTables(loaded)` lê `data/<id>.json` e o
`verifyLoaded` (o `vnbobo verify` e o `build`) passa `tables` ao `verifyProject` (`logic.itemUnknown`/`logic.tableType`);
sem `scriptVars` (o `'any'` é o certo para a CLI). Os 3 jogos com os MESMOS achados (SUB 721, Salve 606, JANTAR 175).

## L04-B (F6) — o site publicado JOGA os scripts (W13 onda 2, 19–21/10/2026) — FEITA

O grosso da L04-B é do player (`player/CONTRACT.md`, seção "L04-B": o carregador, o "Baixar capítulo" com os scripts e
as imagens por expressão, o G3 da R1, a CSP no fonte, a decisão da V08 (4)). Aqui, a parte da CLI:

- **`test/build-scripts-play-edge.test.ts` (NOVO, Edge — pulado sem o Edge, 5 testes)**: a fixture `logic` com 2
  scripts SINTÉTICOS (minigame-fábrica com `vnbobo/kit` + import relativo; a função do "Executar macro:" com import
  relativo), 3 imagens sintéticas de cor pura na tabela de itens, CONSTRUÍDA pelo `buildSite` com o player de verdade e
  servida num subcaminho — os critérios (a) (Android 800×360 com toques E PC com mouse, do título ao fim: pré-carga do
  script, o minigame, o "Executar macro", 0 violação de CSP/erro/≥ 400), (f) ("Baixar capítulo" → sem rede e sem o
  cache HTTP → até o fim com as imagens certas pelo pixel) e a parte "joga" do (g) (`scriptBundler: 'strip'`, a via do
  pacote portátil: os de arquivo único jogados, o com import fora com a nota, o painel dev "não publicado"). Números no
  `player/CONTRACT.md`, L04-B, "Medido". O mundo do teste (`prepareLogic`) é a base sugerida para o Heli da L11.
  **Correção final (21/10, 6 testes)**: o (f) RECARREGA a página sem rede depois do roteiro e segue o `sw.js`
  publicado — com a regra do Pedido 1 do player o minigame tem de rodar; sem ela, o cartão com "Não deu para carregar
  este minigame agora" (nunca "ainda não chegou"); o (f2) NOVO: a 1ª busca do `heli.js` cai (`connectionreset`, rede
  ligada) → a nova tentativa sozinha (`&r=1`) e o minigame roda, sem cartão; sem rede → o cartão "não deu para
  carregar"; a rede volta COM o cartão na tela → ele fica; sair e voltar = o minigame. `VNBOBO_L04B_PLAYER_DIST=<pasta>`
  joga com outro bundle do player (a sonda do Pedido 1: `player/CONTRACT.md`, L04-B, Pedido 1).
- **`src/csp.ts`**: o cabeçalho — desde a L04-B a meta mora também no `packages/player/index.html` (o "Jogar no
  Celular" serve o script de recarga como ARQUIVO, `__live.js`); `withPlayerCsp` não muda um HTML que já tem a CSP e a
  conferência do build (`indexHtmlCspProblems`) continua valendo para qualquer player. **NOVO `withPlayerCspFirst(html)`**:
  a meta como o PRIMEIRO elemento do `<head>`, tirando as que já existiam (uma só).
- **`src/server-preview.ts`** (a CSP da prévia, linha da L04): o `transformIndexHtml` da prévia usa o
  `withPlayerCspFirst`. Achado no portão desta tarefa: o Vite de desenvolvimento põe o cliente dele
  (`<script type="module" src="/@vite/client">`) LOGO depois do `<head>`, antes do `<meta charset>`; com a meta no
  fonte do player o `withPlayerCsp` não mexia e a meta ficava DEPOIS desse `<script>` — o caso da prévia do
  `build-scripts-edge.test.ts` caiu com "a meta … vem DEPOIS de um <script>". Conferido também com o `index.html` SEM a
  meta (cópia numa pasta temporária): o mesmo vermelho com o código de hoje — a prévia precisava do "primeiro no
  `<head>`" de qualquer jeito. Teste novo em `build-scripts.test.ts` (o HTML como o Vite entrega: cliente antes do
  charset + a meta do fonte em várias linhas → uma meta só, antes do cliente, idempotente).
- **`test/build-scripts-edge.test.ts`** (da L04-A): o `index.html` publicado é conferido pela `indexHtmlCspProblems`
  (a mesma do build) em vez da meta numa linha só — a do fonte vem quebrada em linhas pelo Prettier. Verde.
- **Pendências da L04-A fechadas**: "o player carrega `game/scripts/<id>.js`" (a), (f) e o "joga" do (g); `ENGINE_ACCEPT`
  no player (W13 onda 1); "Baixar capítulo" com os scripts e `collectDynamicAssetIds`; `assets/src/plan.ts`; o gancho 1
  da R1 (G3); o menu de pausa no passeio com a CSP (refeito: nativa no Salve/JANTAR, sobreposta com ⚙ → Configurações →
  Voltar no SUB — 0 violação); a meta da CSP no `player/index.html` (depois do Pedido 3).
- **(b) refeito com o player da L04-B**: os 3 sites reconstruídos × `local/dist` — `game/**` byte a byte igual; mudam só
  `index.html`, `sw.js` e `assets/*`; 0 violação de CSP no passeio do Edge (detalhe no `player/CONTRACT.md`).

### Portão

`npm run gate -- cli --paths packages/cli/src/{csp,server-preview}.ts packages/cli/test/{build-scripts,build-scripts-edge,build-scripts-play-edge}.test.ts`:
**21/10, 07h39: VERDE** — typecheck ok, **15 arquivos / 194 testes** do projeto `cli` (Edge incluído, 0 pulado) em 27 s,
Prettier dos caminhos ok (`local/.cache/w13/L04-B/gate-cli-2.log`). O resto da L04-B (player, assets, editor) e os portões
deles: `player/CONTRACT.md`, seção L04-B, "Portão".

### Respostas do arquiteto da F6 de plantão (W13 onda 2, 21/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13 onda 2")

- **G14 da F7 APLICADO** (trecho F do PLANO_F7 §2.2; a L04-A, dona do `build.ts` dividido, está encerrada):
  `PUBLISH_CONFIG.altFileName` (`config.ts`) e o `alt` que é só NOME de arquivo de mídia fora dos pedaços
  (`publishReplacer`) e dos objetos dos layouts (`publishedProject`); teste NOVO `test/publish-alt.test.ts`. A NOVA linha
  de base dos 3 sites (`vnbobo build`, sem `--site-url`) está em `local/dist` — `game/**` igual à do B1 menos os pedaços
  com `alt` de arquivo (JANTAR 21, SUB 17, Salve 0) e o `build.json`; sha256 de cada arquivo em
  `local/.cache/w13/ONCALL2/baseline.json`. `alt` de nome de arquivo publicado: 1.551 → 0. `test/build-f5.test.ts` (P04
  dos 3 jogos) verde contra ela.
- **(f) de `test/build-scripts-play-edge.test.ts`**: EXIGE o minigame ao reabrir sem rede (a regra do service worker
  entrou — Pedido 1 da L04-B); só com `VNBOBO_L04B_PLAYER_DIST` aceita o cartão. Projeto `cli`: 16 arquivos / 198 testes
  verdes (Edge incluído, 21/10, 12h15).

## W15 — T1, arquiteto do formato e dono da CLI nesta onda (fechamento da F7, 21/10/2026)

Registro geral: `docs/CONTRATO_MUDANCAS.md`, "W15 — T1". Evidência (privada): `local/.cache/w15/T1/`.

### Feito

1. **G4 — `BuildManifest.projectSha256`** (`commands/build.ts`, `buildSite`): o `game/project.json` é gravado como o
   TEXTO `JSON.stringify(published)` (os mesmos bytes de antes — conferido nos 3 jogos) e o `build.json` leva o sha256
   desses bytes, no FIM do manifesto (o `totalBytes`, que conta o próprio `build.json`, cresce 83 B).
2. **G13 — `publishedProject`** tira `AssetEntry.derivedFrom` de todo asset (o build IGNORA o campo — FORMATO §6.3), como
   o `import` e a origem.
3. **L04-A 4 — o nome dos módulos de script pelo formato** (`scripts.ts`): `checkEntry` usa `scriptModuleIdProblem` e
   `checkScriptModuleIds` usa `scriptModuleIdIssues` (os repetidos) — as MESMAS frases de antes, agora no
   `@vnbobo/format` (a integridade do projeto avisa antes, com elas); `SCRIPT_MODULE_ID_RE` continua exportado daqui
   (reexport do formato).

### Medido (21/10/2026, 21h16; `local/.cache/w15/T1/compare-sites.json`, `probe-sites.json`)

- Os 3 jogos construídos com o código da W15 (`vnbobo build <jogo> --out local/.cache/w15/T1/dist/<jogo>`) contra a
  linha de base do B1/G14 (`local/.cache/w13/ONCALL2/baseline.json`) E contra o `local/dist` de agora: em `game/**`
  **só o `build.json` muda** (Salve 161/162 arquivos iguais, JANTAR 519/520, SUB 950/951; nada a mais nem a menos) e o
  `build.json` NORMALIZADO (sem `builtAt`, sem `projectSha256`, `totalBytes − 83`) é IGUAL; fora de `game/`, o player
  (`index.html`, `sw.js`, `assets/index-*.js`). `projectSha256` = sha256 dos bytes do `project.json` nos 3; sem BOM;
  nenhum `derivedFrom` publicado.
- No Edge (Android emulado), os 3 sites novos abrem com UMA leitura do `project.json`/`build.json` e nenhum aviso de
  versão (o sha256 do player no navegador = o do build); com o `project.json` trocado no servidor (par misturado): 2
  leituras de cada (a 2ª sem cache), o aviso "outra publicação" e a abertura segue — 0 erro de página.
- Originais: 147 arquivos com sha256 e data de modificação iguais antes/depois (`originals-{antes,depois}.json`).

### Testes

`test/build-w15.test.ts` (NOVO, 3): o `projectSha256` = sha256 dos bytes gravados, valida e muda com o projeto; o
`project.json` publicado sem `derivedFrom` (o projeto continua com ele); `checkScriptModuleIds` = os repetidos de
`scriptModuleIdIssues`. Os de antes (`bundle-security`, `build-f7`, `publish-alt`, `build-scripts`) verdes sem mudança.

### Pedidos

Nenhum à CLI. Este arquivo NÃO passa pelo `prettier --write` (já estava fora do estilo dele antes desta onda).

## W15 — correção final da AC1 (achados de privacidade e produto; 22/10/2026)

Registro na tabela "W15 — AC1: correção final" do `docs/CONTRATO_MUDANCAS.md`.

- `src/config.ts`: `playerSources` + `tools/privacy/src/notices.ts` e `LICENSE` — o `LICENSES.txt` do player é gerado
  no build por eles; mudou = bundle novo do player (`resolvePlayerDist`).
- Todo site sai com o `LICENSES.txt` do player NA RAIZ (MIT do VNbobo + fflate + Workbox) — o `copyPlayer` copia o
  player inteiro; nenhum destino o exclui (`@vnbobo/deploy`, `exclusionReason`).
- `src/commands/build.ts` (`publishGuide`): o `PUBLICAR.md` abre com "Sem programar (pelo editor do VNbobo)" (Publicar ▾
  › destino, o endereço lembrado, Netlify/Cloudflare arrastando a pasta, itch, o `LICENSES.txt`) e só depois "Pelo
  terminal"; sem "DECISOES #2".
- `src/commands/report.ts`: o HTML do `report` sem `vnbobo verify … --json` ("todos em Jogo › Verificar Jogo, no editor").
- Testes: NOVO `test/licenses-w15.test.ts` (3: o `LICENSES.txt` do player de verdade com TODO módulo do Workbox das
  marcas `workbox:<módulo>:`; o site montado com ele na raiz; o `PUBLICAR.md` começando por quem não programa).

## W16 — D, pequenos de forma e acabamento (dono da CLI nesta onda; 22/10/2026)

Registro: `docs/CONTRATO_MUDANCAS.md`, "W16 — D". Evidência (privada): `local/.cache/w16/D/` (`compare-sites.json`,
`build-{antes,depois}.log`, `originals-{antes,depois}.json`).

### Feito

1. **A origem do CATÁLOGO fora do `project.json` publicado** (pedido da limpeza de privacidade da W15, "Pedidos da W15 —
   privacidade"): `src/config.ts` ganha `CLI_CONFIG.publish.catalogOrigin` (`false`) e o `publishedProject`
   (`src/commands/build.ts`) apaga a `origin` das FAIXAS (`Data/Musicas/<faixa>`), TABELAS (`Data/<arquivo>.lab`) e
   VARIÁVEIS (`Data/Stats.lab#…`, `<rótulo>.Caption`) — campo opcional no formato (`TrackDef`/`TableDef`/`VariableDef`),
   o player não lê. Vale também para a prévia (`server-preview.ts` usa a mesma função). O projeto em `local/projects`
   continua com o campo (o editor e a reimportação usam).

### Medido (22/10, 10h00–10h04; os 3 jogos construídos ANTES e DEPOIS da mudança, mesmo código no resto)

`vnbobo build <jogo> --out local/.cache/w16/D/dist-{antes,depois}/<jogo>`, comparação `compare-sites.mjs`:

| Jogo   | `game/**` iguais                           | `project.json`                                                                                                                                            | `build.json` normalizado* | fora de `game/` |
| ------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | --------------- |
| Salve  | 161 de 162 (só o `build.json`: `builtAt`)  | IGUAL byte a byte (37.369 B; não tinha origem de catálogo)                                                                                                | igual                     | igual           |
| JANTAR | 519 de 520 (idem)                          | IGUAL byte a byte (117.927 B)                                                                                                                             | igual                     | igual           |
| SUB    | 949 de 951 (`project.json` e `build.json`) | 215.339 → **213.496 B (−1.843 B)**: = o de antes SEM 46 `origin` de faixa, 4 de tabela e 7 de variável (bytes = `JSON.stringify` do de antes normalizado) | igual                     | igual           |

\* sem `builtAt`, sem `projectSha256` (confere com os bytes do `project.json` novo nos 3) e `totalBytes` − a diferença do
`project.json`. Depois da mudança, `origin`/`originalName` só aparecem nos `assets` — vazios, como antes (o validador
exige os campos). A linha de base em `local/dist` NÃO foi regravada (outras tarefas usam a pasta nesta onda): o próximo
`npm run vnbobo -- build <jogo>` (ou o Publicar do editor) já sai sem o campo.

### Testes

`test/build-w16.test.ts` (NOVO, 3): a configuração padrão não publica; `publishedProject` sem `origin` nas faixas,
tabelas e variáveis, o resto de cada item IGUAL (inclusive a ordem das chaves), valida, o projeto de entrada intacto; o
site montado (faixa WAV sintética, tabela, variáveis) sem as origens no `game/project.json` e a pasta do projeto com
elas. Controle: com `catalogOrigin: true` os 3 ficam vermelhos.

### Portão e o `@vnbobo/assets` novo

`npm run gate -- cli` (22/10, 17h44–17h46): **OK** — typecheck, **19 arquivos / 207 testes**, Prettier dos caminhos desta tarefa
(o `CONTRACT.md` tem trechos de antes fora do estilo — não reformatados; a seção W16 está no estilo). Os 3 sites
construídos de novo depois da mudança do `@vnbobo/assets` desta onda (a variante quente — `assets/CONTRACT.md`):
`game/**` IDÊNTICO arquivo a arquivo aos de 10h03 nos 3 (`compare-dist2.mjs`; só o app do player mudou — `index-*.js`,
`index.html`, `sw.js` —, pelas mudanças da tarefa C no player).

### Pendências / pedidos

- Item 3 da W16 (avisos de licença por entrada própria): quando o módulo `tools/privacy/src/notices.ts` mudar de lugar
  (desenho em "W16 — D" do `CONTRATO_MUDANCAS`, proposta `@vnbobo/assets/notices`), o `CLI_CONFIG.playerSources` troca o
  caminho `tools/privacy/src/notices.ts` pelo novo (é a lista que decide quando o bundle do player está velho) — 1 linha
  aqui, do dono da CLI na mesma onda da mudança.

## W16 — fechamento (arquiteto de plantão; 23/10/2026)

`src/config.ts`: o `CLI_CONFIG.playerSources` troca `tools/privacy/src/notices.ts` por `packages/assets/src/notices.ts`
(os avisos de licença moram no `@vnbobo/assets/notices` — `packages/assets/CONTRACT.md`, "W16 — fechamento"). 1 bundle
novo do player (esperado): `local/.cache/player/e503ebffc7718c70`, com o `LICENSES.txt` igual ao de antes. Portões:
`docs/CONTRATO_MUDANCAS.md`, "W16 — fechamento".

## W18 — conserto do grupo pipeline (2ª caça a bugs pelo uso real; dono da CLI nesta onda; 23/10/2026)

Registro: `docs/CONTRATO_MUDANCAS.md`, "W18 — conserto do grupo pipeline". Evidência (privada, só nomes de arquivo e
contagens): `local/.cache/w18/FIX/pipeline/`.

### Feito

1. **MAL-01 (sério) — `$'`, `` $` ``, `$&`, `$$` no título/descrição corrompiam o `index.html` publicado.** O
   `injectHead` trocava `<title>`, o marcador `<!--vnbobo:head-->`, o `</head>` e o `lang` com `String.replace` e TEXTO
   de substituição montado do `escAttr(project.title/description/locale)` — que não escapa `$` (nem deve: `$` não é
   especial no HTML). O `replace` interpreta: `$'` = o resto do documento (o `<title>` engolia a página, o build saía
   OK e o site ficava em "Carregando…" para sempre), `` $` `` = o começo (12 metas CSP → build recusado), `$&` aninhava
   o marcador, `$$` sumia um cifrão. **Raiz:** módulo NOVO `src/html.ts` com `replaceLiteral(s, padrão, texto)` (função
   de substituição — o texto entra como está); as 5 trocas do `injectHead` e as 4 do `renderCliReportHtml`
   (`src/commands/report.ts` — as partes levam mensagens do verificador com nomes do projeto e o endereço da
   fidelidade) passam por ele. Varredura de TODO `replace`/`replaceAll` com texto de substituição não-literal nos meus
   caminhos (`cli`, `deploy`, `assets`, `importer`, `verify`, `format`, `geometry`, `fonts`, `tools`;
   `mal01/scan-replace.mjs`, `@babel/parser`): sobram só textos sem dado do autor (`redact.ts` com constantes, `safe()`
   do importador que tira `$`, número no `export.ts` da privacidade, globs fixos do `owners.ts`). Nos caminhos dos
   outros grupos: pedido (abaixo).
2. **avancado-01 (sério) — as Anotações do slide iam em texto aberto para o site.** `PUBLISH_CONFIG.slideNotes`
   (`false`) e o `publishReplacer` tira o `notes` do SLIDE (o teste do slide do `origin`: `id` + `objects` — um `notes`
   no `params` livre de um módulo fica). Vale para os pedaços do build E da prévia (`server-preview.ts` usa o mesmo
   replacer). **E a retenção:** um pedaço da versão PUBLICADA que ainda leve anotações (publicado antes do conserto)
   não é retido no site (`chunkHasSlideNotes`; contado em `BuildResult.retained.withNotes`, campo opcional NOVO, e nota
   "N pedaço(s) da versão publicada tinham anotações de slide: não ficam no site") — sem isso a anotação já publicada
   ficaria no ar por mais uma publicação; quem estiver jogando a versão anterior relê a nova (a recuperação do player,
   como no `missing`).

### Medido

- MAL-01 (`mal01/e2e.mjs` → `e2e-result.json`; build de produção do player, Edge, Android emulado 412×915, toque): os 5
  títulos do achado (`O Tesouro $' do Pirata`, ``Jogo $` fim``, `Jogo $& fim`, `Ca$$h Quest` com descrição cheia de
  `$`, e o controle) → build OK nos 5 (antes `` $` `` era recusado), `<title>`/`og:title`/`og:description` EXATOS,
  `indexHtmlCspProblems` vazio, `index.html` de **2.633 B** com `$'` (antes 15.017 B), "Toque para jogar" visível, o
  toque abre a tela de título com "Novo jogo", 0 erro de página/HTTP, `document.title` igual ao título.
- avancado-01: projeto sintético com anotação (`v-notas`): **0** arquivo do site com o texto ou com a chave `"notes"`,
  o projeto continua com ela. Cópia migrada do Salve em que o confirmador escreveu a anotação
  (`notes-real/result.json`, 67 s, 190 arquivos): **0** arquivo com o texto (antes: `inicio.0.ac0b3d25.json`); o
  pedaço com a anotação mudou de nome e só o slide dela difere (só `notes`); o outro pedaço diferente vem dos 5 slides
  que o confirmador criou depois de publicar. Os 3 jogos importados têm **0** anotações: nenhum pedaço deles muda de
  bytes nem de nome (nada a reenviar).

### Testes

`test/build-w18.test.ts` (NOVO, 8): `replaceLiteral` com os 6 padrões (`$'`, `` $` ``, `$&`, `$$`, `$1`, `$<x>`);
`injectHead` com cada padrão no título e na descrição (1 `<title>` exato, metas exatas, 1 `<script>`, o fim do
documento intacto); `buildSite` com título e descrição cheios de `$` (CSP única, `index.html` íntegro, manifesto do
PWA); relatório HTML com `$` no endereço da fidelidade (1 `<main>`); `publishReplacer` (o `notes` do slide sai, o do
`params` fica); `buildSite` sem a anotação em nenhum arquivo; a versão publicada com pedaço anotado NÃO retida
(`withNotes` 1, nota) e o controle (pedaço limpo continua retido). **A/B** no worktree de HEAD com os arquivos desta
tarefa (`ab/ab-result.json`): `replaceLiteral` → `String.replace` com texto: **4 de 4 VERMELHOS**; `slideNotes: true`:
**3 de 4 VERMELHOS** (o 4º é o controle da retenção); restaurados com sha256 igual.

### Portão

`npm run gate -- cli --paths <os 5 arquivos desta tarefa>` (23/10, 18h50–18h52): **OK** — typecheck, **20 arquivos /
215 testes**, Prettier dos caminhos. Antes, 2 testes NOVOS estouraram os 5 s padrão com a máquina cheia (2 builds de
120 slides): prazos de `describe` como os do `build-f7.test.ts` (60 s / 180 s).

### Pendências

- O que JÁ foi publicado com anotações sai do site na próxima publicação (a retenção não o mantém); num destino GitHub
  Pages com `history: 'keep'` o HISTÓRICO do repositório continua com os pedaços antigos (o padrão `current-only`
  publica um commit sem pai) — apagar de lá é no GitHub.
- `ActionBase.note` (nota livre das ações) continua publicado: o runtime a lê (`runtime/src/core/actions.ts`, dados do
  registro de depuração) — não é anotação do apresentador; fica como está.

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote:

- Comando `vnbobo` (`bin` e `npm run vnbobo`); `novelo` continua como `bin` e `npm run novelo` (nome antigo).
- Variáveis: `VNBOBO_BUILD_ALLOW`, `VNBOBO_SITE_URL`, `VNBOBO_FIDELITY_*` lidas por `brandEnv` (a antiga
  `NOVELO_*` vale quando a nova não existe); tokens: `VNBOBO_<HOST>_TOKEN` ou o antigo `NOVELO_<HOST>_TOKEN`
  (`LEGACY_TOKEN_ENV`) — os dois SAEM do ambiente antes de qualquer trabalho.
- Scripts (`scripts.ts`): `vnbobo/kit` e `vnbobo` (tipos) + os nomes de antes `novelo/kit` e `novelo`
  (`LEGACY_*_SPECIFIER`, `isKitSpecifier`, `isTypesSpecifier`) — scripts já escritos publicam igual (teste: o Heli
  com os nomes antigos sai IGUAL ao com os novos; `bundle-security`: `novelo` como valor = "só tem TIPOS").
- Build: a pasta temporária é `.<nome>.vnbobo-tmp-<pid>` e a faxina também apaga a `.novelo-tmp-` de um build de
  antes; o marcador do `index.html` é `<!--vnbobo:head-->` e `<!--novelo:head-->` (player de antes) também vale; o
  carimbo do player é `.vnbobo-player.json` e o `.novelo-player.json` também nunca vai ao site.
- Os 3 sites gerados de novo são iguais aos de antes a menos da marca (o JS do player é o mesmo byte a byte depois
  de trocar o nome de volta — medido em `local/.cache/w19/RENAME/logs/compare-sites.log`).
- Correção final da W19: `parseBuildAllow(valor, origem = 'VNBOBO_BUILD_ALLOW')` — o erro cita de onde veio o valor:
  `NOVELO_BUILD_ALLOW` quando só a antiga existe (`brandEnvName` do `@vnbobo/deploy`) e `--allow` quando veio da opção
  (antes dizia `VNBOBO_BUILD_ALLOW` nos três casos). Teste: `commands.test.ts`.

## W19 — conserto do grupo pipeline (3ª caça a bugs pelo uso real; 24/10/2026)

**PPTX-03/12 — a versão publicada não cita arquivo que não foi publicado.** O `@vnbobo/assets` deixava de fora o
ARQUIVO (EMF/WMF, WMV/ASF, MIDI… — `report.skipped`), mas os pedaços publicados continuavam com a REFERÊNCIA: o player
pedia `game/media/<id>` (404) — ícone de imagem quebrada com moldura cinza no lugar do EMF, vídeo parado que nunca
tocava ("no supported sources" só no console) no lugar do WMV.

- NOVO `src/unpublishable.ts`: `unpublishedAssetIds(assets)` (o asset INTEIRO fora: `skipped` sem `key`, sem arquivo
  em `media` nem variante em `images`) e `withoutUnpublishedAssets(project, sections, ids)` — na CÓPIA publicada: mídia
  sem o som/vídeo → `image` com o pôster (a imagem parada que já aparecia) ou forma vazia; imagem → forma vazia na mesma
  caixa (contorno, efeitos, ações e animações ficam; com `imageExpr` o objeto fica); preenchimento de imagem (forma,
  fundo, trecho) → nenhum; ações `sound`/`setImage` com o asset → saem (o `stopAll` fica); `media` num objeto que deixou
  de ser mídia → sai; som de transição, sobrescritas de imagem (F5), objetos dos layouts e ícone/poses dos personagens
  também. Só o que muda é copiado; o projeto não muda. `describeUnpublished` = a frase da nota.
- `src/commands/build.ts` (`buildSite`): depois do `buildAssets`, `project.json` e pedaços saem de
  `withoutUnpublishedAssets`; NOVA nota "N referência(s) a arquivo(s) que o navegador não mostra/toca fora da versão
  publicada (o projeto não muda; troque o arquivo no editor — Jogo › Verificar Jogo mostra onde): vídeo «filme antigo»
  (slide …): …" — o Publicar do editor mostra as notas.
- `src/server-preview.ts` (`vnbobo preview`): os mesmos (assets `kind: 'other'`) saem do `project.json` e dos pedaços
  servidos — "a prévia mostra o que vai ser publicado".
- Teste NOVO `test/build-w19.test.ts` (5: o build com EMF/WMV/MIDI e as ações; nada a tirar = os mesmos objetos;
  preenchimentos, transição, layouts e personagens; `unpublishedAssetIds`; a prévia). **A/B**: sem a chamada no build,
  **1 de 4** vermelho (os outros 3 testam a função nova); sem a da prévia, **1 de 5**. Portão `cli` **OK** (21 arquivos
  / 223 testes).
- Medido: o site do arquivo do achado (import 268 ms + build 833 ms com o player de produção em `local/.cache/player`)
  — 2 referências fora, `build.json` sem os 2 assets, 0 resposta ≥ 400 no Edge (Android emulado; o `<video>` do WMV
  sumiu, o pôster aparece; no lugar do EMF, nada). Nos 3 jogos: nenhum asset `other` citado (a nota não aparece).

## W19 — fechamento (arquiteto de plantão; 24–25/10/2026)

- **`src/site.ts`** (entrada `@vnbobo/cli/site`; pedido 8 do grupo pipeline): exporta `withoutUnpublishedAssets`,
  `unpublishedAssetIds`, `describeUnpublished` e `UnpublishedRef` de `unpublishable.ts` (puros — só `@vnbobo/format`;
  o grafo do `test/site-entry.test.ts` continua sem nada proibido). Quem usa: o "Jogar no Celular" do editor
  (`editor/dev/preview-route.ts`), como a prévia da CLI (`server-preview.ts`).
- **Pacote portátil** (`npm run portatil`, 25/10): `local/dist/vnbobo-editor/VNbobo-portatil.zip`, 56,3 MB, 606
  arquivos, conferido 10/10 (`docs/CONTRATO_MUDANCAS.md`, "W19 — fechamento").

## F8.01 — projeto em qualquer pasta (`--dir`, `--out`, `--cache`) e `BuildManifest.engine` (onda 1 da F8; 25/10/2026) — FEITA

Desenho: `docs/F8_DESENHO.md` §7 (e §1, a linha de `BuildManifest.engine`). Dono (PLANO_F8 §3): `src/paths.ts`,
`src/project-dir.ts` (novo), a resolução do projeto e de `--out`/`--cache` nos `run` de
`src/commands/{build,verify,export,preview,report,fidelity}.ts`, `src/server-preview.ts` e `src/config.ts` (só a pasta
do projeto: o cache do Vite da prévia, os patches), `BuildManifest.engine` no `build.ts`, `test/dir-*.test.ts`. As
opções (`--dir`, `--cache`, `--out` nos 6 comandos) foram declaradas no `src/index.ts` pelo S0 (marco 0).

### Feito

- **NOVO `src/project-dir.ts`** — `locateProject({ positionals, values }, { paths?, env?, cwd?, requireProject? })` →
  `ProjectLocation { id, dir, from: 'local'|'dir'|'env', external, paths, out?, commandArg }`:
  - `vnbobo <comando> <projeto>` = `local/projects/<projeto>` (como sempre); `--dir <pasta>` = qualquer pasta com
    `project.json`; sem os dois, `VNBOBO_PROJECT_DIR` (o nome antigo `NOVELO_PROJECT_DIR` também, por `brandEnv`);
  - o resultado é um `VnboboPaths` em que **`projectDir(id, paths)` É a pasta pedida** (`projects` = a pasta de cima,
    `id` = o nome da pasta): os comandos continuam com as mesmas funções, sem um segundo caminho de código;
  - padrões com `--dir` FORA do repositório: site em `<pasta>/../dist/<nome-da-pasta>`, relatório de fidelidade em
    `<pasta>/../fidelity/<nome>`, cache do pipeline em `<pasta>/../.cache` (nunca dentro do repositório); `--dir` em
    outro lugar DENTRO do repositório (ex. uma fixture): saída e cache nos padrões de `local/` (CLAUDE.md #2);
    `--dir local/projects/<id>` = o projeto local (mesmos padrões); `--out`/`--cache` mandam nos dois modos;
  - caminhos relativos contam da pasta de quem chamou (`cliCwd`: o `INIT_CWD` do npm só quando o script é o da CLI —
    `npm run vnbobo` roda na raiz —, senão a pasta atual);
  - uso errado (`<projeto>` E `--dir`, argumento a mais, nada, valor vazio) → `UsageError`; pasta que não existe, que é
    um arquivo, raiz de disco ou sem `project.json` (com a dica das subpastas que têm projeto) → `CliError`;
    `requireProject: false` para quem CRIA o projeto (o `vnbobo roteiro` da F8.03a).
- `locateForCommand(positionals, values, io, usage, { unsupported?, command?, json? })` — o `run` dos comandos: uso
  errado = mensagem + uso, código 2; pasta errada = `Erro: …`, código 1 (no `verify --json`, o objeto
  `{ ok: false, error, issues }` na saída padrão); opção que não se aplica (`--out` no `verify`/`preview`/`report`) →
  `--out não se aplica a "verify"`, código 2.
- **`engineStamp({ root?, env?, version? })`** → `EngineStamp` (= `BuildEngineInfo` do formato): versão do pacote; com
  git, `commit` (40 hex, o HEAD) e `dirty` (`git status --porcelain` não vazio). O git só vale se a raiz do repositório
  achado for a RAIZ da engine (um pacote descompactado dentro do repositório de outra pessoa não herda o commit dela);
  sem git no PATH, sem repositório ou com qualquer falha: só a versão. `GIT_OPTIONAL_LOCKS=0` (o `status` não grava o
  índice). `describeEngineStamp` = a linha do terminal.
- `src/paths.ts`: `VnboboPaths.engineCache?` (cache da PRÓPRIA engine: o bundle do player gerado quando as fontes estão
  mais novas que `packages/player/dist`, o cache do Vite da prévia) + `engineCacheDir(paths)`; ausente = o `cache` de
  sempre (o editor monta os seus `VnboboPaths` sem ele).
- `build.ts`: `run` por `locateForCommand`; `BuildOptions.projectArg` (o `PUBLICAR.md` cita `--dir <pasta-do-projeto>`,
  nunca o caminho) e `BuildOptions.engine`; `BuildResult.engine`; o `game/build.json` grava `engine` ANTES do
  `projectSha256` (que continua o último campo — W15); o `resolvePlayerDist` usa o cache da engine; o terminal mostra
  `engine: 0.0.0 · commit <12 hex> (árvore com mudanças não commitadas) (em game/build.json)`.
- `export.ts`: `<projeto>` ou `--dir`; o site vai para a saída padrão da localização e o `.zip` ao lado dele; `--out`
  continua sendo o ARQUIVO do pacote. `verify.ts`, `report.ts`, `preview.ts`: `<projeto>` ou `--dir` (o relatório do
  `report` fica dentro do projeto, como sempre). `fidelity.ts`: `--out` = a pasta do relatório
  (`FidelityCommandOptions.out`; com outra pasta, o índice de todos os projetos não é tocado) e `projectArg` no build.
- `server-preview.ts`: o cache do Vite (`vite-preview`) é da engine (`engineCacheDir`) — o mesmo player para todo
  projeto; as variantes e os pedaços da prévia vão para o cache do projeto (`<cache>/preview/<id>`, `<cache>/assets`).
- `config.ts` (`checkPublishable`): os patches obrigatórios são os da PASTA do projeto (`<pasta>/patches`); só a
  importação PARCIAL (`<jogo>.parcial` / marcador com `only`) lê os da pasta canônica do jogo, ao lado. Antes era sempre
  `projects/<jogo do marcador>/patches` — um projeto copiado para outra pasta com outro nome lia os patches de uma pasta
  que não era a dele (ou de nenhuma). No modo local nada muda (`projects/<jogo>` = a própria pasta).

### Decisões (com o motivo)

1. **Um `VnboboPaths` por localização** em vez de um parâmetro "pasta" atravessando os comandos: `buildSite`,
   `verifyCommand`, `startPreviewServer`, `regenerateReport`, `fidelityCommand` e `exportCommand` já recebiam `paths`
   e chamavam `projectDir(id, paths)`; com `projects` = a pasta de cima e `id` = o nome da pasta, o MESMO código lê a
   pasta nova — a igualdade byte a byte do critério (a) sai de graça e não há um 2º caminho para divergir.
2. **O `PUBLICAR.md` difere no comando de exemplo** (`npm run vnbobo -- build --dir <pasta-do-projeto>` em vez de
   `… build minimal`): é o único arquivo do site que difere do build local, e de propósito — o comando com o `<projeto>`
   não acharia um jogo que mora fora, e o caminho de verdade não pode ir para o site (critério d). Trocado o marcador
   pelo `<projeto>`, o texto é idêntico (teste e medida). Desvio declarado do "byte a byte" do critério (a).
3. **Os caches da engine ficam em `local/.cache`** (`engineCache`; o desenho §7 os permite): o bundle do player e o
   cache do Vite são do player, não do projeto — compartilhá-los evita um build do player (~30–50 s) por jogo.
4. **`--dir` dentro do repositório usa os padrões de `local/`**: o padrão "irmão" gravaria `dist/` e `.cache/` ao lado
   de uma fixture versionada (`packages/format/fixtures/dist`…).
5. **`--out` recusado (código 2) onde não há saída** (`verify`, `preview`, `report`) em vez de ignorado: o `parseArgs`
   aceita a opção nos 6 comandos (S0), mas ignorá-la em silêncio esconderia um erro de digitação ou de comando.
6. **A marca da engine só com versão, commit e "árvore suja"** (nada de caminho, nome de ramo, autor ou data) e o git
   só na RAIZ da engine — o `build.json` vai para o site público.
7. **`engine` sempre gravado**: na 1ª versão o build conferia se o validador já conhecia o campo (a onda 1 começou
   antes do S0 marco 1); com o campo no formato (`BuildEngineInfo`, `types/build.ts` + `schemas.ts`), a checagem saiu
   e o manifesto gravado é validado como sempre (marca malformada = "BuildManifest inválido (bug do build)").

### Medido (25/10/2026, 21h54–21h56)

CLI DE VERDADE (`node packages/cli/src/bin.ts`), player de PRODUÇÃO de `local/.cache/player`, Edge headless; máquina
compartilhada com os outros agentes da onda 1; uma rodada (nenhum critério da F8.01 tem limite de tempo); brutos
privados em `local/.cache/f8a/F8.01.impl/medidas-{c,d}.json`. Projeto: a fixture `minimal` copiada para uma pasta
temporária FORA do repositório; "local" = o mesmo layout de `local/projects` (transplantado para outra pasta
temporária, com o mesmo cache da engine).

| Critério                                                              | Resultado                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) `build --dir` × `local/projects`                                  | 34 arquivos, mesma lista; **1** difere: `PUBLICAR.md` (só o comando: trocado o marcador, igual); `game/build.json` igual (normalizado o `builtAt`), `engine` igual; CLI 1,9 s (player do cache)                                                                                                                                                   |
| (b) `verify --dir`                                                    | texto e `--json` iguais ao local (normalizados os ms), código 0 nos dois; 1,2 s                                                                                                                                                                                                                                                                   |
| (b) `preview --dir`                                                   | o servidor sobe; `game/project.json` servido = o do build (sha256); a linha "dados lidos ao vivo de <pasta>"; no Edge, o título e "Toque para jogar", 0 erro de console (prévia 3,6 s; o site do build 2,0 s); variantes no `.cache` ao lado do projeto                                                                                           |
| (c) pasta sem `project.json` / que não existe                         | código 1: "--dir: <pasta>\vazia não tem project.json — não é a pasta de um projeto VNbobo" / "--dir: a pasta do projeto não existe: …" (os 6 comandos no teste)                                                                                                                                                                                   |
| (d) caminho no site                                                   | 21 arquivos de texto: caminho da pasta temporária **0**; `/home/` **0**; `/Users/` **0**; `:\` = 5 ocorrências, TODAS `(?:\d…` de expressões regulares do código do PLAYER (as mesmas no site local); padrão de unidade de disco (`X:\`, `X:/`) **0**                                                                                             |
| (e) gravado fora de `--dir`/`--out`/`--cache`                         | projeto intocado (hashes antes = depois); fora de `dist/minimal` e `.cache/`: **0** arquivo; 34 no site, 3 no cache; `local/.cache/assets/sections/*` não tocado (data antes = depois); caches da engine: 0 bundle novo do player nesta rodada (na rodada da tarde, 2: o S1 mudava as fontes do player), `local/.cache/vite-preview` (já existia) |
| (f) dois builds simultâneos (2 processos, `--out`/`--cache` próprios) | códigos 0; cada um = os mesmos bytes de quando rodou sozinho (A e B); A ≠ B; caches separados (3 arquivos cada); sozinhos 1,7 s / 1,8 s, juntos 1,8 s                                                                                                                                                                                             |
| (g) `BuildManifest.engine`                                            | `{ version: "0.0.0", commit: <40 hex = HEAD>, dirty: true }`; com o `PATH` sem git: `{ version: "0.0.0" }`; o `engineStamp` custa ~150 ms por build (2 chamadas ao git; 3 rodadas: 187/148/138 ms)                                                                                                                                                |

### Testes (26 novos, `test/dir-*.test.ts`; sintéticos: a fixture `minimal` em pastas temporárias, player falso da F7)

- `dir-locate.test.ts` (9): os padrões dos dois modos, relativo, dentro/fora do repositório, `VNBOBO_PROJECT_DIR` (e
  `NOVELO_`), erros de uso × de pasta, `requireProject: false`, `cliCwd`, os códigos do `locateForCommand`.
- `dir-build.test.ts` (10): (a) byte a byte (o mesmo nome de pasta e outro nome); (d) sem caminho nem nome da pasta;
  (e) listas antes/depois com e sem `--out`/`--cache`; (f) dois PROCESSOS ao mesmo tempo (projeto B com 3 pedaços);
  `export --dir`; (b) `verify --dir` pelo despachante (e `VNBOBO_PROJECT_DIR`); (c) os 6 comandos com pasta vazia,
  pasta inexistente, `<projeto>` + `--dir`, `--out` no `verify`; (b) `preview --dir` (os mesmos arquivos servidos, o
  cache ao lado do projeto); os patches da pasta (cópia com outro nome; importação parcial); `verify --dir` com o
  bloqueio dos patches da pasta.
- `dir-engine.test.ts` (7): com git (commit = HEAD, `dirty` = `git status`), sem git no PATH, raiz que não é a do
  repositório, a linha do terminal, a marca gravada no `build.json` (validada sem aviso, antes do `projectSha256`), a
  linha "engine:" sem marca injetada, marca malformada recusada pelo validador.

### Desvios do plano

- (a) o `PUBLICAR.md` difere no comando de exemplo (decisão 2) — o resto do site é byte a byte igual.
- (d) a busca literal por `:\` acha 5 `(?:\d` de expressões regulares do player (código da engine, igual em qualquer
  build); medido também por padrão de unidade de disco: 0. O teste (d) usa o player falso: 0 nas três buscas.

### Pendências (para quem é dono)

- Os comandos novos da F8 (`roteiro`, `snapshot`, `revisao`, `caminhos`) devem achar o projeto por `locateProject` /
  `locateForCommand` (`requireProject: false` no `roteiro`, que cria a pasta) — F8.03a, F8.13a, F8.13b.
- `vnbobo deploy` não tem `--dir` (não estava entre os 6 comandos do plano): um jogo que mora fora gera o site e o
  `.zip`, mas não publica pela CLI. Fica para o arquiteto da F8 decidir (opção no `index.ts` + `deploy.ts`, dono F7).
- O cache de pedaços e as cópias publicadas (F7) são por `project.id` dentro do cache: dois projetos com o MESMO
  `project.id` e o mesmo cache (ex. duas cópias lado a lado, com o cache irmão padrão) compartilham a retenção da
  versão publicada. Era assim no `local/.cache` também; com `--cache` próprio não acontece.

### Pedidos

- Nenhum: as opções já estavam declaradas pelo S0 (marco 0) e o campo `BuildManifest.engine` entrou no formato no
  marco 1.

### Privacidade (PLANO_F8 regra 2 e Anexo B)

- **Busca manual** (script no diretório temporário da sessão, fora do repositório; leu os arquivos do jogo SÓ PARA
  COMPARAR e imprimiu só contagens e arquivo:linha): as palavras dos textos do jogo que não existem no vocabulário
  versionado do repositório, os nomes dos arquivos dele, os padrões de ID de cena, os números e as dimensões (nenhuma
  contagem do jogo anotada aqui), contra as linhas da F8.01 (os arquivos novos inteiros + as linhas acrescentadas nos
  mudados, este `CONTRACT.md` incluído):
  termos só do jogo **0** (uma coincidência com um verbo comum num comentário de teste foi reescrita), nomes de arquivo
  **0**, padrão de ID de cena **0**, dimensões **0**, caminho do jogo **0**; números: 14 coincidências, todas genéricas
  (o ano, os tempos e as contagens de teste medidos nesta seção, o status HTTP 200 e os 120 slides do `bigSection` da
  F7).
- **Varredura** `node tools/privacy/src/cli.ts scan` (com a lista privada de fontes extras da F8.12, 7 fontes) sobre os
  arquivos novos e as linhas acrescentadas: classe A **0**, classe B **0**.
- **Checagem de motivos:** os testes usam só a fixture `minimal`, um 2º projeto "Outro jogo sintético" (pasta
  `outro`, 3 pedaços do `bigSection` da F7), as pastas `pasta-externa-f801`, `vazia`, `nao-existe` e o jogo `jogo-x`
  dos patches; nenhuma mecânica, objeto, número ou forma de capítulo vem do jogo (a F8.01 não tem conteúdo de jogo).

### Portão

`npm run gate -- cli --paths <os 13 arquivos de código e teste acima>`: **OK** — typecheck do pacote, **25 arquivos /
254 testes** (antes da F8.01: 22 / 228), prettier dos arquivos (25/10, 21h59, 111 s). Este `CONTRACT.md` fica fora do
`--paths`, como nas seções anteriores: as tabelas compactas (que o prettier alargaria) são a convenção do arquivo.

## F8.03a — `vnbobo roteiro` (marco C; onda 1 da F8; 25–26/10/2026) — FEITA

Desenho: `docs/F8_DESENHO.md` §3.1, §3.5–§3.9; especificação `docs/ROTEIRO.md` §11. O compilador (puro) está no
`@vnbobo/screenplay` (seção F8.03a do `packages/screenplay/CONTRACT.md`). Dono (PLANO_F8 §3):
`src/commands/roteiro.ts`, `src/screenplay/**` (novo), `test/roteiro-*.test.ts` + `test/roteiro-mundo.ts`. O comando,
as opções e o texto de uso foram registrados pelo S0 (marco 0) no `src/index.ts`.

### Feito

- `src/commands/roteiro.ts` — `vnbobo roteiro <pasta> --dir <projeto> [--cenas|--capitulos] [--integrar] [--vincular]
[--relatorio <pasta>] [--force] [--cache <pasta>]`, `--verificar` (nada gravado), `--proposta <cena.vnr>` (nada
  gravado no projeto nem no travamento; o relatório traz o pedido de inclusão) e `--catalogar <pasta-de-imagens>`. O
  projeto por `locateProject(…, { requireProject: false })` (F8.01). Código 0 ok, 1 erro (compilação, dados, validação,
  regra de severidade "erro", Verificar com erro no projeto gravado), 2 uso errado. A linha do tempo no resumo
  (`ler`, `compilar`, `regras`, `validar`, `verificar`, `gravar`, `total`).
- `src/screenplay/read.ts` — a pasta do roteiro (só leitura): `roteiro.json` (+ `arquivos`), elenco, catálogo,
  `palco*.json`, `regras.json`, os `.vnr` (os do `roteiro.json` na ordem dele, ou a pasta em ordem de nome) e os
  travamentos `<cena>.ids.json`; nomes RELATIVOS nas mensagens; dados fora da pasta = erro.
- `src/screenplay/catalog.ts` — `--catalogar`: PNG/JPEG/WebP decodificados com o `sharp` da CLI (SHA-256, tamanho,
  alfa, arte útil pelo alfa), áudio com SHA-256 e bytes; a mescla do `@vnbobo/screenplay` (preserva o de mão; relata
  novos, mudados, sumidos — "ausente", nunca apagados; nomes repetidos renomeados com aviso); cache por tamanho + data.
- `src/screenplay/assets.ts` — `ShaCache` (SHA-256 por tamanho + data no `--cache`, da origem e do projeto),
  `placeAssets`: `assets/<id>.<ext>` copiado por arquivo temporário + renomeação, conferido antes e depois (diferente =
  erro, nada copiado); `--vincular` = link físico no mesmo volume (conferido; um vínculo antigo nunca é sobrescrito no
  lugar, porque escreveria na origem); "sem mudança" quando o arquivo do projeto já confere.
- `src/screenplay/lock.ts` — a trava `.roteiro.lock` (agente, PID, hora; nunca caminho): a 2ª integração espera até 30 s
  e sai com mensagem; trava de PID morto é retomada com aviso.
- `src/screenplay/mark.ts` — a marca `.vnbobo-roteiro.json` (gerador, roteiro, SHA-256 de cada arquivo gravado, dos
  patches e dos assets vinculados; sem data), `checkOverwrite` (recusa sem `--force` um projeto `owned` do editor, de
  outro roteiro, ou com arquivo mudado FORA do gerador e dos patches), `checkLinkedAssets(dir)` (a arte de origem de um
  asset vinculado mudou → mensagem "regenere com `vnbobo roteiro`").
- `src/screenplay/generate.ts` — a geração: escopo (`--cenas`/`--capitulos` compilam o escopo e os destinos dos saltos;
  erro de sintaxe fora do escopo vira aviso; o resultado é o projeto INTEIRO: o `project.json` regravado e as seções do
  escopo MESCLADAS sobre as da geração anterior conferida pela marca; sem geração anterior = erro "gere o projeto
  inteiro primeiro"), as regras da 03b (com o stub: aviso `regras.pendente`), validação + integridade, os patches
  reaplicados (`applyPatches` do importador — contorno do Pedido 1), `editor.json` "em migração" (`state:
'migrating'`), o Verificar sobre o que foi GRAVADO, os travamentos (só `--integrar`, sob a trava) e os relatórios.
  Erro = NADA gravado. Regravação sem mudança = 0 arquivo gravado.

### Decisões (com o motivo)

1. **Nada gravado com erro** (compilação, dados, validação, regra "erro"): a validação inteira roda ANTES de tocar o
   `--dir`; o projeto na pasta é sempre o da última geração boa.
2. **Escopo sempre dá o projeto inteiro** (mescla pela marca): um `--capitulos` nunca deixa um projeto parcial que o
   editor ou o build abririam como se fosse o jogo.
3. **Os patches dos slides MANTIDOS no escopo não são reaplicados** (já estão no arquivo; um `append` repetido
   duplicaria).
4. **Cópia por arquivo temporário + renomeação**, conferida antes e depois: uma geração interrompida nunca deixa meia
   imagem com o nome certo. O mesmo vale, desde a correção final, para os `<cena>.ids.json` (`writeAtomic`): uma
   geração SEM `--integrar` (que não pega a trava) lê os travamentos ao mesmo tempo que uma integração os grava.
5. **Catálogo sem SHA-256** (correção final, F8_DESENHO §3.1 "conferido quando existe"): `fillCatalogSha` calcula o
   SHA-256 da origem (pelo cache por tamanho + data) para a entrada escrita à mão sem ele, ANTES do compilador (que é
   puro e tira o ID do asset do SHA-256); uma nota `dados.catalogoSha` conta quantas. Um `sha256` escrito nunca é
   trocado: é ele que se confere (errado = erro, nada copiado). Gerar não grava o catálogo (só o `--catalogar`).
6. **"Gravar" sem reler** (correção final): o arquivo do projeto que já confere pelo SHA-256 (tamanho + data no
   `--cache`) não é relido nem regravado; o `ShaCache` guarda o `stat` de cada arquivo NA EXECUÇÃO (1 chamada ao disco
   por arquivo, em vez de ~9 — existe?, stat, stat de novo, `mkdir` por imagem…) e quem grava atualiza (`remember`/
   `forget`).

### Correção final (26/10, tarde — os achados do verificador que tocam a CLI)

| #   | Achado                                                                                      | Feito                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | **bloqueador:** a varredura `format/test/f6-close.test.ts` reprovava chamadas a `validate*` | `generate.ts` `formatErrors` já passava `ENGINE_ACCEPT` numa linha; as 4 de várias linhas eram do `screenplay/src/features.ts` (seção do screenplay); `f6-close` 8/8                                                                                                                                                                                                                                                                       |
| 2   | tremor + tela cheia sem `@fundo`                                                            | `roteiro-tremor-edge.test.ts`: 2ª cena (`b.vnr`: tela cheia sem fundo, tremor) e o detector da TELA (sementes de faixas de azul disjuntas: fundo 111–150, personagem 151–190, tela 191–230); o caso "tela com fundo atrás" também exige SÓ tela na borda; o `close` do navegador com prazo (como nos outros testes do Edge). Controle negativo: com a sangria da tela desligada no compilador, os 2 testes da tela FALHAM; ligada, **6/6** |
| 4   | o `build`/`verify` ainda saem 0 com a origem vinculada editada                              | gancho do plantão (Pedido 2, mantido abaixo); o teste PELOS COMANDOS está em `roteiro-gerar.test.ts` e liga sozinho (`it.skipIf`) quando `build.ts` e `verify.ts` chamarem o `…LinkedAssets`                                                                                                                                                                                                                                               |
| 6   | escala: melhor das 3; "gravar" de 4–13 s sem mudança                                        | decisão 6; o teste afirma a MEDIANA do comando (≤ 15 s) e a do "gravar" (≤ 6 s)                                                                                                                                                                                                                                                                                                                                                            |
| 8   | catálogo escrito à mão sem SHA-256                                                          | decisão 5; teste em `roteiro-gerar.test.ts` (o MESMO `assets` e os mesmos bytes que com o `--catalogar`; o catálogo não é regravado; `--verificar` ok; um SHA-256 escrito errado = erro e nada gravado)                                                                                                                                                                                                                                    |
| 9   | `<cena>.ids.json` no lugar                                                                  | decisão 4; teste em `roteiro-integrar.test.ts` (outro PROCESSO lendo sem parar enquanto 40 versões de ~1,2 MB são gravadas: **0** JSON pela metade, **0** arquivo sumido, nenhum temporário sobrando). Medido à parte, com o mesmo leitor: gravando NO LUGAR, **9** de 55 leituras viram JSON truncado; com temporário + renomeação, **0** de 193                                                                                          |
| 10  | sobras da fumaça com junções para as pastas reais do jogo                                   | TODAS as junções desfeitas (só o link: os alvos conferidos intactos por impressão de nomes + tamanhos + datas antes/depois; 0 link restante); os arquivos gerados que sobraram (fora do repositório) ficam para o Erick apagar com `local/.cache/f8a/F8.03a.finalfix/limpar-fumaca.mjs`, que RECUSA se achar link; a próxima fumaça copia em vez de juntar                                                                                 |

### Medido (26/10/2026; máquina: i5-12450H, 12 threads, 17 GB, compartilhada com os outros agentes da onda 1)

| Critério                                                                                                                                                                             | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| comando completo, roteiro sintético grande (10.366 caixas, 1.480 imagens GERADAS — gradiente + ruído —, catalogadas de verdade; `test/roteiro-escala.test.ts`)                       | `--catalogar` frio 44,3 s; 1ª geração 21,4 s; **cache quente 10,1 / 9,8 / 9,5 s — mediana 9,8 s ≤ 15 s**; etapas da mediana: ler 0,46 s, compilar 1,69 s, validar 1,31 s (à parte), verificar 2,38 s (à parte), gravar 3,93 s; **0 arquivo regravado e os mesmos hashes** nas 3                                                                                                                                                                                                                                                                                                                                                                                                 |
| fumaça MANUAL com os roteiros reais do jogo grande (fora do repositório; saída na pasta temporária de validação dele; números só em `local/.cache/f8a/F8.03a.impl/fumaca-real.json`) | análise: 0 erro de sintaxe em todos os `.vnr`; compilação: só erros de AUTORIA do mesmo tipo (um `@sai` depois de um `@se` cujos dois ramos põem a mesma instância), que a v0.1 resolve com `@fim manter` (ajuste numa CÓPIA, nunca no roteiro do jogo); depois **0 erro** de compilação, validação e integridade e 0 erro do Verificar; `--verificar` ~1,7 s; 1ª geração ~17 s (quase tudo é a cópia das imagens); regeneração quente ~5 s com 0 arquivo gravado; `vnbobo build --dir` do projeto gerado ok; no Edge (PC 1280×720 e celular 800×360 com toque), 300 toques cada: o jogo anda pelos slides e menus com **0 erro** de página, console, jogo e rede, heap ≤ 23 MB |

### Testes (22 da F8.03a; sintéticos: o roteiro de conformidade do `@vnbobo/screenplay` com imagens geradas)

- `roteiro-gerar.test.ts` (12): `--catalogar`; geração válida (Verificar sem erro, imagens conferidas, em migração,
  marca, sem caminho do PC); regenerar = mesmos bytes; SHA-256/alias; patches sobrevivem a 3 regenerações (objeto do
  slide-base e sobrescrita F5); recusas sem `--force`; `--verificar`; `--proposta`; escopo; erro fora do escopo;
  `--vincular` + `checkLinkedAssets`; 10 PNGs + um `.vnr` sem nenhum dado → projeto válido.
- `roteiro-integrar.test.ts` (4): duas gerações simultâneas sem `--integrar`; a trava (processo de verdade, prazo, PID
  morto); duas integrações simultâneas (0 entrada perdida; gravados = provisórios); save de antes → `restoreSave` cai no
  slide certo.
- `roteiro-escala.test.ts` (1): o comando em escala (acima).
- `roteiro-tremor-edge.test.ts` (5, Edge instalado; pulado sem ele): o tremor no site de produção (seção do
  screenplay).
- `roteiro-mundo.ts`: apoio (o mundo sintético, PNG com semente, listas de arquivos com hash).

### Desvios do plano

- O gancho do `checkLinkedAssets` no `build`/`verify` é do plantão (Pedido 2): até ele, o critério "build/verify
  falham com a origem editada no lugar" é provado pela função (teste) — não pelos comandos.
- As regras da 03b ainda não existem: `--verificar` e a geração avisam `regras.pendente` e seguem; o "violação de erro
  bloqueia a gravação" já está no caminho (lista de violações → `ok: false`), sem teste com regra de verdade até a 03b.

### Pedidos

- **Pedido 1 — ao dono do `@vnbobo/importer`:** `applyPatches` aceitar, por opção, a guarda da ENGINE (os campos da F5
  — `line`, `inherits`, `overrides`, `layout`… — permitidos) em vez da guarda da importação (`IMPORT_GUARD`, que os
  recusa). Contorno em `src/screenplay/generate.ts` (`stashF5`): os campos da F5 viajam com outro nome durante a
  aplicação e voltam depois; o projeto inteiro é validado em seguida, antes de gravar.
- **Pedido 2 — ao arquiteto de plantão (portão da onda 1, F8_DESENHO §3.8):** chamar `checkLinkedAssets(dir)` (de
  `src/screenplay/mark.ts`) no `run` do `build` e do `verify`, antes de ler o projeto, e sair com código 1 e as
  mensagens quando a lista não vier vazia.

### Privacidade

Na seção F8.03a do `packages/screenplay/CONTRACT.md` (varredura com as fontes extras: classe A 0; checagem de
motivos; a fumaça sem nenhum dado do jogo no repositório).

### Portão

`npm run gate -- cli --paths src/screenplay src/commands/roteiro.ts test/roteiro-*.ts` (os 7 caminhos da F8.03a):
**OK** — typecheck do pacote, **29 arquivos / 276 testes** (antes da F8.03a, com a F8.01: 25 / 254), prettier dos
arquivos (26/10). Na 1ª rodada, `build-f5.test.ts` ("herança que não fecha", de outro dono) estourou o prazo de 5 s
com a máquina disputada; sozinho, 16/16 verdes, e verde na 2ª rodada inteira. Este `CONTRACT.md` fora do `--paths`, como
nas seções anteriores.

## F8.06 — a etapa da miniatura no `buildSite` (onda 2a; 26/10/2026)

`src/commands/build.ts`: depois da capa, `buildThumbs(thumbCandidates(pubProject, resolved.sections), assets.images)` e
`BuildManifest.thumbs` (só quando há alguma; antes do `engine` — o `projectSha256` continua o último campo). Falha de uma
miniatura = nota do build (o slot fica sem). O Publicar do editor ganha o mesmo pelo `@vnbobo/cli/site`. CONTORNO: o
import é relativo (`../../../assets/src/thumb.ts`) até o barril do `@vnbobo/assets` exportar o `thumb.ts` (pedido em
`assets/CONTRACT.md`). Testes: `assets/test/thumb-f8.test.ts` e `player/test/e2e-f8-saves.test.ts` (site de verdade).

## F8.03a-fix — `vnbobo roteiro`: pedidos do jogo de teste (onda 2-pipeline da F8; 26/10/2026) — FEITA

O núcleo (PE10, PE09, ganchos, PE05/PE06 no compilador) e a privacidade estão na seção F8.03a-fix do
`packages/screenplay/CONTRACT.md`. Aqui, a parte do comando (`src/commands/roteiro.ts`, `src/screenplay/{generate,
read,assets,catalog}.ts`, `test/roteiro-fix.test.ts`); as opções `--com-dependencias` e `--json` foram declaradas pelo
plantão no `index.ts`.

### Feito

- **PE01 — dados e arte fora da pasta do roteiro** (`read.ts`: `readable()`, `ScreenplayFolder.readRoot`;
  `assets.ts`, `catalog.ts`, `generate.ts > fillCatalogSha`): os arquivos declarados em `roteiro.json > arquivos.*`
  aceitam `..`; `arquivos.raiz` (relativa; absoluta = erro) delimita tudo o que pode ser lido — com ela, as imagens do
  catálogo e o `--catalogar` podem ficar fora da pasta do roteiro. Sem a raiz, imagem de fora = erro que cita
  `arquivos.raiz`. Nada é gravado fora do `--dir` (a pasta de origem inteira, antes = depois, por SHA-256 + data).
- **PE03 — `--com-dependencias`** (`generate.ts > withDependencies`): o escopo (ou os capítulos `gerar` ≠ false) mais
  o fecho das cenas citadas (`sceneReferences` do núcleo), cada uma no seu capítulo; capítulo só de dependências =
  `launcher`; sem mescla (o projeto do `--dir` é o do escopo; não exige geração anterior). Sem a opção: o erro
  `roteiro.alvo`/`roteiro.expressao` que cita uma cena do roteiro fora da geração ganha "use --com-dependencias", e o
  erro "sem geração anterior" também cita a opção. `RoteiroOutcome.dependencies` e `.outside`.
- **PE05** (`read.ts`, `generate.ts`): `.vnr` de capítulo `gerar: false` — erro de sintaxe ou arquivo ausente = aviso
  "(fora do escopo)"/"fora da geração" (`ScreenplayFolder.notGenerated`).
- **PE11 — `--json`** (`roteiro.ts > roteiroSummary`): `roteiro-resumo/1` no stdout (andamento no stderr), números
  crus; com `--relatorio`, o mesmo em `resumo.json`. Código de saída igual ao do texto. O texto ganha a linha
  "Dependências (--com-dependencias): N cena(s)…".
- **PE12** (`generate.ts > reclassifyOutside`, `writesOf`): com cenas do roteiro fora do projeto gerado, o Verificar
  roda de novo contando como escritas as variáveis das cenas de fora (`@var`, atribuições das opções) e as declaradas
  no `roteiro.json` (`scriptVars.writes`); os `logic.conditionConstant`/`logic.varNeverWritten` que somem na 2ª rodada
  viram `info` com "(fora do escopo) " no começo da mensagem. Na geração inteira (e na mescla de `--capitulos`, que
  tem o projeto inteiro) nada muda.

### Decisões (com o motivo)

- **`--com-dependencias` não mescla** — a mescla exige a geração inteira anterior, que é justamente o que o pedido quer
  evitar; o projeto do escopo é completo e válido sozinho (as dependências entram como `launcher`).
- **PE12 por duas rodadas do Verificar, não por expressão regular nas mensagens** — o que muda de classe é exatamente o
  que o Verificar deixa de acusar quando as variáveis contam como escritas; nada some calado (vira `info`). Custa uma
  rodada a mais só na geração parcial que tem esses avisos.
- **`resumo.json` só com `--json`** — sem `--json` a lista de relatórios fica a de antes (nenhum arquivo novo
  inesperado na pasta do `--relatorio`).

### Testes (6, `test/roteiro-fix.test.ts`; roteiros sintéticos em pasta temporária)

PE01 (sem raiz = erro com `arquivos.raiz`; com raiz: catálogo `../imagens/…`, projeto válido, origem intacta, raiz
que não contém o declarado = erro, sem caminho absoluto); PE05 + PE06 (capítulo `gerar: false` com sintaxe ruim e
variável dele → código 0, avisos, variável omitida); PE03 sem a opção (2 mensagens) e com ela (capítulo `a` launcher,
`b` story; `--capitulos b --com-dependencias` sem geração anterior; IDs de slide = os da geração inteira; `dependencias`
= `["a1"]`, `foraDoProjeto` = `["a2"]`); PE12 (`logic.conditionConstant` → `info` "(fora do escopo)"); PE11 (1.003
slides: `slides: 1003` no JSON, nenhum "1.003" no JSON e "1.003" no texto; `resumo.json` = stdout). Os 5 arquivos
`roteiro-*` anteriores continuam verdes (32 testes).

### Portão

`npm run gate -- cli --paths <os 6 arquivos>`: o typecheck do pacote para em erros de arquivos de OUTRAS tarefas em
edição (`src/review/paths/*` — tipos do DOM —, `test/review-sheet.test.ts`, e o `render/src` puxado por eles); nenhum
erro em arquivo da 03a-fix (`tsc` filtrado). Os testes `roteiro-*` (6 arquivos / 38 testes) verdes à parte; prettier
dos meus arquivos OK.

### Rodada 2 (28/10/2026) — pedidos 1, 2 e 4 da F8.03b e a vitrine no comando

- **Regras com o 5º argumento** (`screenplay/generate.ts`, `read.ts`): `evaluateContinuity(frames, regras, catálogo,
elenco, { scenes: result.scenes, sceneOrder: <todas as cenas do roteiro.json>, rulesFile: <nome do regras.json>,
layers: normalizeStage(palco).layers })`. `ScreenplayFolder.rulesFile` novo. Com escopo, os problemas do próprio
  `regras.json` (sem cena) não são mais descartados pelo filtro do escopo.
- **`figurino.txt`** com `--relatorio` (a `formatCostumeLine`), nos três caminhos que gravam relatório.
- **`violationLine`** omite `(cena …)` quando a violação não tem cena (as `regras.dados`).
- **Vitrine:** o comando passa a compilar as diretivas da vitrine (o `engineRegistry()` agora a traz — seção F8.03a-fix,
  rodada 2, do `packages/screenplay/CONTRACT.md`).
- **Medido:** roteiro sintético com a troca de figurino MARCADA (`@meta troca=ANA`): **0** aviso de figurino (com
  `scenes: []` — o comportamento de antes — o mesmo teste falha: o aviso falso volta); sem a marca, **1** aviso com
  `(cena b)`; `figurino.txt` = `ANA: a[casa] → b[rua]`, sem caminho absoluto. `@alvo` pelo `vnbobo roteiro`: código 0,
  sem "diretiva desconhecida", o ponto no projeto gravado.
- **Testes novos** (`test/roteiro-fix.test.ts`, +3): figurino marcado/sem marca + relatório; linha de `regras.dados`
  sem "(cena )"; vitrine pelo comando.
- **Portão** `npm run gate -- cli --paths generate.ts read.ts roteiro-fix.test.ts`: typecheck ok, **33 arquivos / 316
  testes verdes (1 pulado)**, prettier ok (252 s).

## F8.13b — `vnbobo caminhos`: caminhos e cobertura (onda 2-pipeline da F8; 26–28/10/2026) — FASE 1 e FASE 2 FEITAS

Desenho: `docs/F8_DESENHO.md` §4; critérios: `docs/PLANO_F8.md`, F8.13b. Dono (PLANO_F8 §3): `src/commands/caminhos.ts`,
`src/review/paths/**` (novo), `test/review-paths*.test.ts`. As opções e o uso foram registrados pelo S0 em `src/index.ts`.

### Feito

- `src/review/paths/plan.ts` — PLANEJAR (estático): `buildFlowGraph` do `@vnbobo/verify` dá os menus do capítulo
  (`Slide.choices`; e, como "menu de clique", um slide sem toque, escolhas nem auto que só sai por clique em objeto),
  as opções com os destinos (arestas do objeto), os grupos de opções com o MESMO alvo, predecessores e sucessores, e as
  CONDIÇÕES de navegação de cada slide (ramos de `if` — o `else` vira `não (…)` —, `when`, `showWhen`) com as variáveis
  lidas (`tryParseExpr` + `freeIdentifiers` do formato; `flag("x")` e `chosen`/`here`/`times`/`visited("slide")`
  literais). Nada é avaliado aqui (regra 8).
- `src/review/paths/dom-env.ts` — a janela do happy-dom (scripts, CSS e iframes desligados) instalada em `globalThis`
  só onde o Node não tem o global; `dispose` devolve tudo como estava.
- `src/review/paths/drive.ts` — REPRODUZIR um caminho: `createGame` + `createStage` de verdade, relógio CONDUZIDO
  (agendador manual), transições puladas, áudio mudo, `ui` que responde (mensagem ok, prompt cancelado, cartão de
  desafio = vencer). O condutor toca (`Game.advance`, o mesmo pipeline do toque) e, num menu, clica (`Game.input` com
  `click` no item; a gravação sai como `InputRecording`) numa opção que o RUNTIME mostrou (visível no palco montado;
  `enabledWhen` pelo `Game.evaluate`). A transcrição é o evento `slide` (fala resolvida). Fim: `endShow`, saída para
  outro capítulo, título. Corte: "laço" quando um slide aparece mais de `2 + maior menu` vezes no caminho; "parou" com
  120 s de JOGO sem sair do slide, ou menu em que nenhuma opção sai.
- `src/review/paths/explore.ts` — `explorePaths(project, sections, capitulo, { tables?, recorded? })`: explora até
  cobrir cada opção (no menu: uma opção ainda não coberta entre as mostradas → a que leva, pelo grafo, a menu com opção
  não coberta → a menos escolhida neste caminho); um caminho que não cobre nada novo encerra a exploração. Depois
  REPRODUZ cada caminho do zero pela sequência gravada (`roteiros.json`) e confere a mesma sequência de slides e o mesmo
  fim. `annotate`: ramo (a última escolha), condição de chegada (o trecho condicional vai até a JUNÇÃO — o
  pós-dominador imediato, `postDominators`, do slide que decidiu — e enquanto o slide só tem o anterior como
  predecessor; uma escolha o reinicia; `showWhen` vale só para o próprio slide; o ramo que cai direto na junção — o
  `não (…)` de um `@se` sem `@senao`, a saída de um laço — fica anotado mas NÃO é eco), ECO = caixa (não menu) que chegou por condição que lê variável
  gravada por opção de menu (ou cita um menu ou o alvo de uma opção), com a escolha de ORIGEM no caminho (a última que
  grava ou leva ao que a condição lê; `null` = nenhuma — também é achado); caixas repetidas por laço (`visit`).
  Cobertura por opção (`neverShown` = nunca apareceu visível), mais curto e mais longo (caixas, escolhas, palavras,
  leitura estimada — `config.ts`: 200 palavras/min + 700 ms por caixa + 4 s por escolha), tempos.
- `src/review/paths/write.ts` — `transcricao.md` (como o jogador lê: ecos com a origem, "repetida, volta N", menus com
  as opções mostradas e a escolhida, não cobertas, mesmos alvos), `caminhos.json` (tudo; a fonte do painel da F9) e
  `roteiros.json` (escolhas + gravação de cada caminho). Nenhum caminho do PC.
- `src/commands/caminhos.ts` — `vnbobo caminhos <projeto> | --dir … --capitulo <id> --out <pasta>` (`locateForCommand`
  da F8.01). Sem `--capitulo` com 1 capítulo só, usa ele. Código 0 = todos os caminhos chegaram ao fim e a reprodução
  deu igual (opção não coberta é ACHADO listado, não falha); 1 = caminho parado, reprodução divergente, projeto que não
  abre ou com erro de integridade; 2 = uso (falta `--out`, capítulo inexistente). `--cache` aceito e sem uso.

### Medido (26/10/2026; máquina MUITO disputada: ~9 agentes em paralelo, ~0,5 GB de RAM livre, 19 processos node)

- Roteiro do critério (4 menus em 3 cenas, 10 opções): 2 caminhos, **10/10 opções (100 %)**, 2/2 chegaram ao fim e a
  reprodução deu igual; 2 ecos com a origem certa; o eco plantado errado aparece com a origem contraditória; o menu de
  2 opções no mesmo alvo listado; o laço de ordem livre com 5 voltas (5 → 1 opções mostradas). Explorar ~0,3 s,
  reproduzir ~0,2 s.
- Escala: capítulo sintético de **1.020 caixas** (10 cenas, 10 menus, 20 ecos), 2 caminhos de 910 caixas, explorados e
  reproduzidos de novo (4 corridas de ~900 entradas): **CPU da thread 26,2 / 28,3 / 28,7 s (mediana 28,3 s ≤ 60 s)** por execução completa
  (~7 ms por entrada de slide; uma corrida isolada de 900 entradas: ~5 s de CPU); parede: 62 s (mediana de 3) na 1ª
  medida, 131 / 161 / 168 s (mediana 161 s) com a máquina no pior momento (parede/CPU de 2–6×). O teste assere a mediana de CPU da thread ≤ 60 s e registra a parede (ver o comentário nele);
  **a medida oficial de parede numa máquina sem disputa fica pendente** (registrar aqui).
- O custo é do runtime + render no happy-dom (montar ~45 elementos por slide, `applySample`, `cloneJson` do estado); o
  condutor faz 1 quadro só em menu e nenhum quadro extra entre o toque e a entrada seguinte. Observado: no mesmo
  processo, corridas seguidas ficam mais lentas (0,8 → 1,5–5 s por 200 entradas) com o MESMO número de operações de DOM
  e heap estável; janela nova ou worker novo por caminho não mudaram isso de forma clara sob a disputa — investigar numa
  máquina livre (se persistir, é estado de módulo no runtime/render/happy-dom: pedido ao dono).

### Testes

`test/review-paths.test.ts` (10): cobertura 100 % com a lista conferida + fim + reprodução igual + as voltas do laço;
ecos com a origem e a guarda do laço que NÃO é eco; mesmos alvos + mais curto/mais longo; `roteiros.json` reproduz do
zero (mesma sequência); eco plantado errado; laço sem saída cortado (código 1 na CLI); a CLI grava os 3 arquivos sem
caminho do PC + erros de uso (2); escala 1.000 caixas; eco só dentro do bloco (`@se` sem `@senao`, saída de laço numa
caixa) e slide com vídeo.

### Desvios do desenho

1. **Planejar com o runtime na mão.** O desenho planeja só pelo grafo e reproduz depois; aqui o plano é GUIADO pelo
   grafo (metas = opções não cobertas, busca de alcance), mas a opção é escolhida entre as que o runtime MOSTROU — sem
   avaliar condição fora do runtime não há como saber, estaticamente, quais opções aparecem. Os caminhos saem em
   `roteiros.json` e SÃO reproduzidos do zero (a prova de reprodutibilidade).
2. **Eco** = caixa que chega por navegação condicional ou `showWhen` que lê o que uma escolha grava. Texto condicional
   por `visibleWhen` de um objeto dentro da caixa ainda não é marcado.
3. `--cache` não tem uso (nada é guardado entre execuções).
4. **Tipos DOM:** o `tsconfig` da CLI não tem a lib DOM, que o runtime/render exigem; contorno:
   `/// <reference lib="dom" />` em `drive.ts` e `dom-env.ts` (vale para a compilação inteira da CLI). Ver Pedido 1.

### Correção final (28/10/2026, depois da verificação — `needs_fixes`: 2 major, 2 minor)

| Achado                                                                                                                                                                                                                                               | Conserto                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| major — o ECO vazava além do bloco: o ramo `não (…)` de um `@se` sem `@senao` e a saída de laço numa caixa comum abriam um trecho que seguia por toda caixa com 1 predecessor, até em cenas seguintes (escala de 1.025 caixas: 361 ecos em vez de 5) | o trecho termina na junção (pós-dominador imediato do slide da condição; Cooper–Harvey–Kennedy no grafo invertido, com saída virtual nos slides sem sucessor e nos ramos sem destino estático); cair direto na junção não é eco (só quando o slide de origem tem 2+ sucessores — num `@se` no fim do capítulo o outro ramo sai do grafo). Teste novo com `@se` sem `@senao` + outra cena e laço que sai numa caixa: lista exata de ecos = 1 |
| major — o happy-dom não punha `HTMLVideoElement` em `globalThis` (o render usa `instanceof`): projeto com vídeo não começava                                                                                                                         | `DOM_GLOBALS` + `HTMLMediaElement`, `HTMLVideoElement`, `HTMLAudioElement` (e `HTMLDivElement`, `HTMLSpanElement`, `HTMLButtonElement`, `SVGSVGElement`, `CustomEvent`, por precaução; o grep de `instanceof` no render/runtime só acha o de vídeo). Teste novo com um objeto de vídeo num slide — falha sem o conserto, passa com ele                                                                                                      |
| minor — projeto importado em hub de cliques: todo caminho cortado como laço, cobertura baixa                                                                                                                                                         | **limite conhecido** (abaixo); não mexido nesta correção                                                                                                                                                                                                                                                                                                                                                                                    |
| minor — portão com 5 timeouts alheios                                                                                                                                                                                                                | repetido (ver Portão)                                                                                                                                                                                                                                                                                                                                                                                                                       |

Medido depois (máquina ainda disputada): repro do vazamento → só "Eco dois." no caminho Dois; entrada `fresh` do
verificador → 3 ecos, um por caminho, sem os falsos da saída do laço; escala de 1.025 caixas → **4 ecos** (o 5º, o
`@se` no fim do capítulo, conferido num recorte menor: 5/5), parede 42,3 / 57,5 / 53,2 s (mediana 53,2 s ≤ 60 s).
Projetos importados (só leitura, saída em `local/`): o que parava por vídeo agora começa (4 caminhos, 69 % das opções,
2 cortados por laço); o de hub segue cortado (4,3 %).

### Limites conhecidos

- **Hub de cliques (projeto importado):** o corte de laço é `2 + maior menu` aparições de um slide; num hub navegável
  (voltar ao menu principal é o fluxo normal) todo caminho é cortado como "laço" e a cobertura fica baixa — o comando não
  distingue hub de laço real. Melhoria possível: num menu de clique, sair do hub quando todas as opções mostradas já
  foram cobertas, em vez de repetir.

### Fase 2 — com `here`/`times`/`chosen` da F8.14 (28/10/2026, F8.C)

**Feito** (só nos arquivos da F8.13b):

- `drive.ts` — cada entrada ganha `pass` (a N-ésima vez que o caminho ENTROU na seção vindo de fora) e `passVisit`
  (aparições do slide NESTA passagem). O corte de laço passou a ser por PASSAGEM (`passVisit > 2 + maior menu`):
  rejogar a cena na mesma partida (a 2ª passagem, que recomeça `aqui`/`vezes`/`escolhido`) é fluxo normal, não laço.
  Teto novo contra o laço ENTRE seções (A → B → A …, cada volta uma passagem nova):
  `visit > (2 + maior menu) × maxPassagesPerSlide` (`config.ts`, 4). `visit` (no caminho inteiro) continua igual.
- `explore.ts` — no explorador, entre as opções não cobertas, vem antes a que ESTE caminho ainda não escolheu naquele
  menu: na 2ª passagem pela cena o caminho cobre a outra opção (e prova que `escolhido` acompanha a escolha nova). Os
  10 testes da fase 1 seguem verdes com as mesmas listas. Correção final (verificador): a opção que ESTE caminho já
  escolheu conta como coberta dentro dele (o conjunto de não cobertas só baixa no fim do caminho, e antes a 2ª e a 3ª
  passagem repetiam a mesma opção ainda “não coberta”), e a mesma preferência vale entre as opções que LEVAM a uma não
  coberta. Assim as passagens seguintes alternam a escolha; a cobertura não muda (teste novo: menu de 3 opções, 3
  passagens pela cena, 3 escolhas diferentes no caminho mais longo, eco com `escolhido` certo em cada passagem,
  reprodução igual; os 10 da fase 1 e os 9 da fase 2 seguem verdes com as mesmas listas).
- `write.ts` — a transcrição marca `passagem N pela seção` na entrada que começa a passagem e `repetida, volta N` pela
  volta NA passagem (`passVisit`).
- Nada é avaliado fora do runtime: `here`/`chosen` são lidos pelo jogo (visibilidade das opções no palco, navegação
  condicional); o planejador já lia `chosen`/`here`/`times("slide")` como origem de eco (fase 1).

**Medido** (máquina disputada, 7 tarefas em paralelo; `test/review-paths-passagem.test.ts`, 9 testes):

- Roteiro do critério reescrito (o laço em `aqui(#…)`: guarda `aqui(#a) and … ` e opções `se not aqui(#x)`; eco com
  `escolhido(#fora)` 2 caixas depois do menu; o eco "2 cenas depois" segue pela variável; + um menu de volta ao bazar
  para a 2ª passagem): 5 menus, **12/12 opções (100 %)**, 1 caminho (cobre tudo, 18 escolhas), fim + reprodução igual.
  Laço: opções mostradas **[5,4,3,2,1] na 1ª passagem e [5,4,3,2,1] na 2ª** (`pass` 1/2, `passVisit` 1–5 em cada);
  o eco com `escolhido` diz caminhão na 1ª passagem e veleiro na 2ª, cada um com a origem certa; 4 ecos distintos;
  "Acenar." = "Assobiar." listado; `roteiros.json` reproduz do zero (mesma sequência).
- Eco plantado errado com `escolhido` (compara com a opção errada) → as 2 falas com a origem contraditória. E o engano
  típico de passagem: `escolhido(abertura#fora)` lido na represa (outra seção, vale `null`) → quem levou o caminhão
  ouve a fala do veleiro, e a transcrição mostra.
- Escala (1.020 caixas, 10 cenas, eco de cada cena por `escolhido(#lado)`, 2 caminhos de 910 caixas, explorados e
  reproduzidos): **CPU 19,5 / 18,6 / 19,6 s (mediana 19,5 s ≤ 60 s)**; parede 31,0 / 23,7 / 27,2 s (mediana 27,2 s);
  por caminho (parede) ~6,8 s; 20/20 ecos com a origem certa.

**Desvios / limites da fase 2:**

1. **`escolhido` só vale na mesma seção** (FORMATO §10.5: é da passagem). Por isso o eco "2 cenas depois" do critério
   continua pela variável; o eco com `escolhido` está na mesma cena. Usar `escolhido(CENA#menu)` de outra cena é o
   engano que o teste mostra (sempre `null`) — um aviso do Verificar/compilador para isso seria útil (Pedido 3).
2. **Rótulo da opção:** `escolhido(#menu) == "…"` compara com o ID OPACO do item; o roteiro não traduz o rótulo. Os
   testes escrevem um marcador e trocam pelo ID compilado (Pedido 4).
3. **Passagem estrutural** na transcrição (`pass`/`passVisit`): conta a troca de seção entre entradas seguidas; um
   `call` para outra seção e o `return` contam como passagem nova na transcrição, embora o runtime devolva a passagem
   do chamador. Só afeta a marcação e o corte de laço (que fica mais folgado), nunca o que o jogo mostrou.

### Pendências

- Medida oficial de parede (escala) numa máquina sem disputa; a lentidão progressiva entre corridas no mesmo processo.
- Revisão adversarial (PLANO_F8 regra 5; tarefa M).

### Pedidos

1. **Ao arquiteto de plantão (configs):** `packages/cli/tsconfig.json` com `"lib": ["ES2023", "DOM", "DOM.Iterable"]`
   (ou um tsconfig só para `src/review/paths/**`), para tirar as referências `/// <reference lib="dom" />`.
2. **Ao S0 (`src/index.ts`):** tirar `[--cache <pasta>]` do uso do `caminhos` (não tem efeito), ou mantê-lo para um
   cache futuro.
3. **Ao dono do `screenplay` / F8.16 (fase 2):** avisar `escolhido(…)`/`aqui(…)`/`vezes(…)` cujo alvo está em OUTRA
   cena (seção) que a da condição — vale sempre `null`/`false`/`0` pela regra da passagem (o teste
   `review-paths-passagem` "escolhido() de um menu de OUTRA cena" mostra o efeito).
4. **Ao dono do `screenplay` (F8.03a-fix):** `escolhido(#menu) == "Rótulo da opção."` (ou uma forma como
   `escolhido(#menu) == opcao(2)`) traduzida para o ID do item — hoje o autor do roteiro não tem como escrever o ID.

### Privacidade

Roteiros só sintéticos (ANA, CAIO; um bazar, um parque, uma represa; peteca, bilboquê, ioiô, carrinho, dominó, caminhão,
veleiro, baú, zelador; "trecho N"). Checagem de motivos: nenhuma mecânica com número, objeto ou forma de capítulo do
jogo; as palavras-objeto conferidas na pasta do jogo por script que só imprime contagens (4.027 arquivos de texto):
**0** para todas as dos testes (as primeiras candidatas com contagem > 0 foram trocadas). Palavras comuns (verbos,
"esquerda"/"direita", "cedo") existem lá e ficam por serem genéricas. Nenhum dado do jogo lido além das contagens.
Fase 2: as frases novas (sacola, "Qual trilha?", "Voltamos ao bazar?", "Ir para casa.", "A rua estava cheia.") conferidas
no mesmo script de contagens (6.755 arquivos de texto): **0**; as primeiras candidatas com contagem > 0 (bolso, "pesa na",
"cabe no", "para que lado") foram trocadas.

### Portão

`npm run gate -- cli --paths src/review/paths src/commands/caminhos.ts test/review-paths.test.ts` (26/10, VNBOBO_MAX_WORKERS=4,
máquina disputada): **typecheck OK, prettier OK**, vitest do cli **302 verdes / 5 vermelhos / 7 pulados (33 arquivos)** —
**os 8 da F8.13b verdes** (inclusive a escala) e o `f8-s0-commands` verde; os 5 vermelhos são testes de TEMPO de outros
donos estourando sob a carga (`roteiro-escala` ≤ 15 s, `review-sheet-edge` ≤ 60 s, `build-f7` × 2 e `commands` por prazo de
5 s/60 s). Na 1ª rodada, o `f8-s0-commands` ("os 4 comandos novos…", prazo de 5 s) estourou sob carga: o `caminhos.ts`
agora carrega o runtime/render/happy-dom só depois de achar o projeto (uso e pasta errados respondem em ~4 ms); sozinho,
5/5 verdes duas vezes. Este CONTRACT.md fora do `--paths`, como nas seções anteriores.

Fase 2 (28/10, máquina disputada, 7 tarefas em paralelo): `npm run gate -- cli --paths packages/cli/src/review/paths packages/cli/src/commands/caminhos.ts packages/cli/test/review-paths.test.ts packages/cli/test/review-paths-passagem.test.ts` (caminhos relativos à RAIZ — o prettier do portão roda nela) → **typecheck OK, prettier OK**, vitest do cli **332 verdes / 1 vermelho / 1 pulado (35 arquivos)** — os **19 da F8.13b verdes** (10 da fase 1 + 9 da fase 2, inclusive as duas escalas); o vermelho é de TEMPO da F8.13a (`review-sheet-edge`, `tailMs` 8,4 s com teto de 6 s sob a carga). Na rodada anterior também estourou o `roteiro-escala` (15,07 s com teto de 15 s).

Correção final (28/10, máquina disputada): **typecheck OK, prettier OK**, vitest do cli **316 verdes / 2 vermelhos / 1 pulado
(33 arquivos)** — **os 10 da F8.13b verdes**; os 2 vermelhos são de TEMPO de outros donos (`build-f7` "só patches do editor…"
5,27 s com prazo de 5 s — sozinho, verde; `roteiro-escala` 411 s com prazo de 15 s, sob a carga). O portão sai FALHOU só
por eles; repetir com a máquina livre (pendente, fora do alcance desta tarefa).

## F8.13a — `vnbobo snapshot` e `vnbobo revisao`: snapshot e folha de revisão (onda 2-pipeline da F8; 26–28/10/2026) — FEITA

Dono: `src/commands/{snapshot,revisao}.ts`, `src/review/sheet/**`, `test/review-sheet*.test.ts` (PLANO_F8 §3). Desenho:
F8_DESENHO §4. Comandos e opções declarados pelo S0 no `src/index.ts` (marco 0); nada fora da matriz foi editado.

### Feito

- **`vnbobo snapshot <projeto> | --dir <pasta> --slide <id> [--t <ms>] --out <arquivo.png>`** (ou `--slides <lista>` /
  `--capitulo <id>` com `--out <pasta>`, um `<slide>.png` cada) `[--celular] [--cache <pasta>]`: o slide em PNG pelo
  MESMO render do player — o servidor de prévia da CLI (`startPreviewServer`, dados ao vivo da pasta) com o player
  CONSTRUÍDO (`resolvePlayerDist`, o mesmo da fidelidade) e o Edge instalado (`channel: 'msedge'`, perfil temporário,
  porta livre; tudo fechado no fim, só os processos desta execução). 1280×720; `--celular` 800×360. Sem `--t`: a
  entrada assentada (`__vnbobo.still(id, 'end')`); com `--t`: o instante da entrada amostrado pelo próprio runtime
  (`prepareTimeline` + `applySample` do `stillRun`, os membros que a fidelidade já usa). Sem cache: é a prova.
- **`vnbobo revisao <projeto> | --dir <pasta> --capitulo <id> --out <pasta> [--cache <pasta>]`**: a folha do capítulo —
  `index.html` (uma linha por caixa: nº, seção/arquivo, falante, texto, origem, notas, miniatura do quadro ativo e o
  resumo "o que está no palco": fundo, tela cheia, personagens com expressão e vaga, coberto/fora do palco, outros
  objetos), `revisao.json` (`formato: 'vnbobo-revisao/1'`, as mesmas linhas para ferramentas) e `miniaturas/`
  (`<chave>.jpg`, relativas). Filtros no HTML: "só caixas sobre tela cheia", "só falas fora do palco", falante, busca
  (contador "N de M"). HTML autocontido, sem data (mesma entrada = mesmos bytes), sem caminho absoluto.
- **Cache** em `<cache>/revisao/` (o `--cache` da F8.01): miniatura por CHAVE do slide RESOLVIDO (`createSlideResolver`
  do formato): palco do slide resolvido sem a fala e o layout (`stageView`), hash do `project.json`, tamanho+data de cada
  asset citado, identidade do player construído (hash do `index.html`), tamanho, instante e `SHEET_CONFIG.version`.
  Caixas seguidas no mesmo palco = UMA captura. Índice único `sondas.json` (a sonda de cada chave), gravado uma vez por
  execução; com tudo no cache, nem servidor nem Edge abrem. Miniaturas na folha por link físico (cópia se não der);
  as que a folha não usa mais são removidas (só os nomes `<32 hex>.jpg`).
- **Resumo do palco** (`stage.ts`) a partir do que o player DESENHOU (`pageProbe`: objetos visíveis com caixa em pt e
  ordem de pintura), nunca deduzido do formato: personagem pela identidade `pers:` do gerador, por sprite/ícone de
  `characters[]` ou pela etiqueta `personagem`; tela cheia pela identidade `tela:` ou imagem cobrindo ≥ 90 % acima de
  outra; personagem pintado abaixo da tela cheia = coberto; falante não visível = "fora do palco".

### Decisões (com o motivo)

- **Captura pelo `?still=` do player construído, não por um render próprio** — o critério é "= o player"; reaproveita o
  servidor de prévia e o hook de fidelidade, sem pedido ao dono da fidelidade (a comparação usa `compareImages` do
  `@vnbobo/fidelity`, já exportado).
- **Miniatura em JPEG 640×360 codificada pelo próprio Edge** (`page.screenshot({type:'jpeg'})`) — sem decodificar e
  recodificar em Node; a folha de 300 caixas fica em poucos MB.
- **Uma página por 25 capturas, até 4** (`jobsPerPage`, `concurrency`): cada página paga a partida do player; com poucos
  palcos distintos, abrir 4 páginas era mais lento que usar 1–2. Recarrega a cada 150 slides e depois de uma falha.
- **Layout da fala escondido na miniatura** (`hide`) — o texto já está na linha; a chave ignora a fala, então caixas no
  mesmo palco compartilham a imagem.
- Constantes em `review/sheet/config.ts` (`SHEET_CONFIG`), inclusive o limiar de "igual" (`equalDiff` 0,5 % de pixels
  diferentes na métrica oficial da fidelidade, pixelmatch 0,1).

### Medido (28/10/2026; i5-12450H, 12 threads; máquina MUITO disputada: CPU 93 %, 2,6 GB livres, 20 processos node de outros agentes; brutos em `local/.cache/f8b/F8.13a.impl/`)

Projeto sintético de 300 caixas no `cap1` (gerado pelo `vnbobo roteiro`, imagens geradas), tempo da folha sem o bundle
do player (da engine). Mediana de 3 rodadas:

| Caso                                           | Fria (3 rodadas)     | **Mediana fria** | Quente (3 rodadas)   | **Mediana quente** | Limite         |
| ---------------------------------------------- | -------------------- | ---------------- | -------------------- | ------------------ | -------------- |
| 300 caixas, 11 palcos distintos                | 13,3 / 8,2 / 26,9 s  | **13,3 s**       | 0,11 / 0,63 / 0,43 s | **0,43 s**         | ≤ 60 s / ≤ 5 s |
| pior caso: 300 palcos distintos (300 capturas) | 16,4 / 32,4 / 56,4 s | **32,4 s**       | 0,25 / 0,64 / 0,60 s | **0,60 s**         | ≤ 60 s / ≤ 5 s |

Na rodada mais limpa do pior caso: abrir servidor+Edge 518 ms, capturar 15,2 s (soma por slide: still 26,2 s, shot
11,5 s, sonda 1,7 s, em paralelo), folha 568 ms. Um `vnbobo snapshot` de 1 slide: ~15–20 s sob esta carga (partida do
Edge e do player dominam). O snapshot ficou ≤ 0,5 % de pixels diferentes do site PUBLICADO (`vnbobo build`) no
`?still=` em 3 caixas, e duas execuções deram o mesmo PNG.

### Testes (23, sintéticos — 20 + 3 da correção final)

- `test/review-sheet.test.ts` (14, Node): caixas do capítulo na ordem com falante/texto/posição; capítulo inexistente;
  a chave estável e sensível a slide resolvido, asset, player, tamanho e instante; resumo do palco (fundo, sprite com
  expressão e vaga, layout de fora, tela cheia cobrindo, sem identidade, identidades do gerador, falante ausente, nome
  legível do asset); HTML escapado, autocontido, sem caminho absoluto, determinístico; erros de uso dos dois comandos.
- `test/review-sheet-edge.test.ts` (6, Edge; pulado sem ele): snapshot = site publicado no `?still=` (métrica oficial)
  e duas execuções = mesmo PNG, 1280×720; `--celular` 800×360, `--slides` em pasta, `--t 0` ≠ assentada e `--t 60000` =
  assentada; folha de 300 caixas fria/quente com CADA miniatura conferida em pixels contra o modelo do roteiro (tela
  cheia mostra a tela, personagem que saiu não aparece, o palco logo depois de a tela fechar) e o resumo do palco
  batendo; sem caminho absoluto; filtros clicados no Edge; pior caso opt-in (`VNBOBO_F813A_PIOR=1`). Tudo com
  `--dir`/`--cache`/`--out` em pasta temporária. Folga de tempo 3× no portão comum; `VNBOBO_F813A_TEMPO=1` = limite seco.

### Desvios do plano

- Nenhum no critério. O `?still=` usa membros internos do runtime já usados pela fidelidade (`stillRun`); se mudarem,
  a sonda acusa "sem slide montado".

### Pendências

- `docs/COMO_USAR.md` (do arquiteto): uma seção curta com os dois comandos (§7 do plano) — pedido abaixo.

### Pedidos

- Ao arquiteto de plantão: documentar `vnbobo snapshot` e `vnbobo revisao` no `docs/COMO_USAR.md` (uso acima).

### Privacidade

Testes só sintéticos (ANA, CAIO; cenas `abertura`/`parque`; imagens `cenario_q`, `cenario_w`, `quadro_z` geradas por
código; expressões `exq`/`exw`; falas "Linha sintetica N."). Checagem de motivos: nenhuma mecânica, objeto, figurino ou
forma de capítulo do jogo — o roteiro de teste só alterna fundo, entra/sai e uma tela cheia por padrão fixo. Contagem na
pasta do jogo por script que só imprime números (4.173 arquivos de texto): **0** para os nomes de imagem, os códigos de
expressão como palavra, "linha sintetica" e as falas próprias; ocorrências só de palavra/expressão comum ("riso" como
parte de palavras, "tudo certo") e de `exq`/`exw` como pedaço de dados aleatórios (0 como palavra) — mantidas por serem
genéricas. Varredura `node tools/privacy/src/cli.ts tree` (28/10): classe A bloqueando **0**.

### Correção final (28/10/2026, depois da verificação — `needs_fixes`: 1 major, 1 minor; os 2 confirmados)

- **major — o processo ficava pendurado ~15 s depois do resumo** (confirmado): o teto de 15 s do `StillSession.close`
  (`review/sheet/capture.ts`) era um `setTimeout` nunca limpo; como o `bin.ts` termina por `process.exitCode`, o Node
  esperava o timer. Agora o timer é guardado, recebe `unref()` e é limpo no `finally` do `race`; o teto virou
  `SHEET_CONFIG.closeCapMs`. As medidas anteriores (`main()` no processo) não viam a espera. **Pela linha de comando**
  (`node packages/cli/src/bin.ts` em processo filho, parede até o processo sair; projeto sintético de 300 caixas, cache
  novo; 28/10, máquina disputada): `snapshot` de 1 slide **4,5 s** (sai 41 ms depois do resumo); `revisao` fria
  **6,3 s** (sai 42 ms depois), quente **1,7 s** (sai 24 ms depois — quase tudo é a partida do Node com a transformação
  do TypeScript). Antes: fria 27,5 s e snapshot 33–44 s de parede, dos quais 15 s de espera. Teste novo no
  `review-sheet-edge.test.ts`: o bin em processo filho (snapshot, revisao fria e quente) com código 0 e saída < 2 s
  depois do último texto impresso (folga 3× no portão comum).
- **minor — folha vazia sem aviso** (confirmado): a folha lista as caixas de fala (`Slide.line`); os projetos
  importados do PowerPoint guardam a fala em caixas de texto e não têm `line`, então a folha saía com 0 caixas, código 0
  e calada. Agora, se o capítulo tem slides mas nenhuma caixa, sai `aviso: …` no stderr e no topo do `index.html`
  (`emptySheetWarning` em `review/sheet/sheet.ts`; `ReviewResult.warnings`; `SheetHeader.warnings`), sugerindo
  `vnbobo snapshot --capitulo <id>`. O código continua 0 (a folha foi gerada; é aviso, não erro). Conferido à mão num
  projeto sintético (a fixture `vn` sem `line`): aviso no terminal e na folha, 1,6 s de parede. 2 testes novos no
  `review-sheet.test.ts`.

### Limites conhecidos

- **A folha só enxerga `Slide.line`.** Projeto importado do PowerPoint (fala em caixa de texto): a folha sai vazia com
  aviso; para revisar os quadros desses projetos, `vnbobo snapshot --capitulo <id>` (funciona e é determinístico).
  Ler a fala das caixas de texto importadas fica para uma próxima tarefa, se o Erick quiser.

### Portão

`npm run gate -- cli --paths src/commands/snapshot.ts src/commands/revisao.ts src/review/sheet test/review-sheet.test.ts
test/review-sheet-edge.test.ts` (28/10, máquina disputada): **typecheck OK, prettier OK**, vitest do cli **316 verdes / 2
vermelhos / 1 pulado (33 arquivos)** — **os 20 da F8.13a verdes** (19 + o pior caso opt-in, verde à parte); os 2
vermelhos são de TEMPO/carga de outros donos (`build-f7` "só patches do editor…" prazo de 5 s; `roteiro-integrar`
"o travamento é gravado de uma vez" — o leitor concorrente fez 15 leituras e o teste pede > 40); os dois arquivos sozinhos:
**30/30 verdes**. O portão sai FALHOU só por eles. Este CONTRACT.md fora do `--paths`, como nas seções anteriores.

**Correção final (28/10):** `npm run gate -- cli --paths packages/cli/src/commands/snapshot.ts
packages/cli/src/commands/revisao.ts packages/cli/src/review/sheet packages/cli/test/review-sheet.test.ts
packages/cli/test/review-sheet-edge.test.ts` — **typecheck OK; 33 arquivos, 321 verdes, 1 pulado (o pior caso opt-in);
prettier OK; EXIT 0 ("Portão da tarefa OK")**.

---

## F8 — fechamento da onda 2b (arquiteto de plantão; 28/10/2026)

- `src/commands/build.ts#gameDescription`: capítulo com `unlockWhen` fica fora da descrição gerada (o `<head>` do site
  não entrega o título de um capítulo bloqueado) — pedido 4 da F8.09; teste em `test/commands.test.ts`.
- `src/server-preview.ts`: `buildFonts(..., { sections })` — a prévia publica também as famílias citadas no texto das
  seções (pedido 3 do BUILD da F8-C).

## F8.10 — Pacote Windows do jogo (onda 3 da F8; 28/10/2026) — FEITA

F8_DESENHO §6; PLANO_F8 "F8.10". Dono: `src/commands/export.ts` (`--windows`), `src/windows/**` (novo),
`test/windows-*.test.ts` e `test/windows-world.ts`; no player, `player/src/title/**` (o "Sair" de verdade — seção F8.10 do
`player/CONTRACT.md`). Nenhum arquivo do runtime mudou.

### Comando

```text
npm run vnbobo -- export --dir <pasta-do-projeto> --windows [--out <pasta> | <arquivo.zip>] [--no-build]
(= node packages/cli/src/bin.ts export --dir <pasta-do-projeto> --windows …)
```

Constrói o site (o mesmo `buildSite`; `--no-build` usa o já construído) e monta `<saída>\<Jogo>\` + `<saída>\<Jogo>.zip`
(a pasta na raiz do zip). Saída padrão: `<pasta do site>-windows` (com `--dir`: `<pasta-do-projeto>/../dist/<id>-windows`).
`--windows` junto de `--zip`/`--itch` = erro de uso (2). O terminal mostra a pasta, o zip (arquivos, tamanho, sha256), as
partes descompactadas e a porta fixa.

```text
<Jogo>\
  <Jogo>.cmd        start "<Jogo>" /min node\node.exe app\jogo.mjs %*   (ASCII, CRLF; o nome vem do título sem acentos)
  node\node.exe     o Node DESTA máquina (process.execPath — o mesmo do portátil; nada é baixado)
  node\LICENSE      o LICENSE oficial do Node.js da MESMA versão (o do lado do node.exe ou a cópia do portátil)
  app\jogo.mjs      windows/jogo.ts SEM os tipos (module.stripTypeScriptTypes): o MESMO código que os testes rodam
  app\jogo.json     { id, title, port, build }
  jogo\             o site (os arquivos do build.json atual; sem o kit de publicação, os pedaços retidos e os .map)
  LEIA-ME.txt       pt-BR, CRLF: abrir, "Desbloquear"/SmartScreen, saves, porta ocupada, sem Edge, licenças
  LICENCAS\         VNbobo-LICENSE.txt (MIT) e THIRD_PARTY.txt (o THIRD_PARTY.md da raiz)
```

### O programa (`src/windows/jogo.ts`)

- **Servidor estático SÓ LEITURA** (GET/HEAD, faixas `Range`, os MESMOS tipos MIME de `server.ts`; `..` e `\` recusados)
  só em `127.0.0.1`, na **porta fixa** `gamePort(id)` = FNV-1a do ID na faixa 20000–28999 (fora da dinâmica do Windows):
  a origem é a chave dos saves. O `index.html` sai com `<meta name="vnbobo-host" content="windows">` (o player sabe sair).
- Rotas (só com `Host` local): `GET /__vnbobo/id` → `{ vnbobo: 'jogo', id, build }`; `POST /__vnbobo/sair` e
  `POST /__vnbobo/janela` exigem o cabeçalho `X-VNbobo-Jogo` e origem local (outra origem nem passa da pré-checagem do
  CORS) → 202.
- **Abrir**: porta livre → servidor + janela. Porta com ESTE jogo → `POST /janela` e sai com 0 (nenhum servidor novo).
  Este jogo de OUTRO build → "Outra versão … já está aberta" (1). Outro programa → "outro programa está usando a porta N
  … O jogo não troca de porta sozinho" (1), numa caixa de mensagem do Windows (`--sem-caixa` = só o texto) e NENHUMA
  outra porta.
- **Janela**: Edge (senão Chrome; senão o navegador padrão com aviso) `--app=http://127.0.0.1:<porta>/
--user-data-dir=%LOCALAPPDATA%\VNbobo\jogos\<id>\navegador` + `GAME_WINDOW_FLAGS` (`--no-first-run
--no-default-browser-check --disable-sync --disable-features=msForceBrowserSignIn,msImplicitSignin
--disable-component-extensions-with-background-pages --disable-default-apps --disable-search-engine-choice-screen
--edge-skip-compat-layer-relaunch --disable-breakpad`) + `--remote-debugging-pipe` (só este processo fala com o
  navegador), sem `detached`.
- **Fechar**: pelo pipe (`Target.setDiscoverTargets`, `pageTracker`) o servidor sabe quando a ÚLTIMA página do navegador
  some (X ou Sair) e sai na hora; sem o pipe, quando o processo principal sai e o `lockfile` do perfil some. **Sair**:
  `Browser.close` pelo pipe (fecha com educação; 4 s depois, à força). **Reabrir logo** (`waitProfileFree`, antes de
  TODA abertura acompanhada): espera o perfil ficar livre — sem `lockfile` e **nenhum banco preso** (`storageHeld`: ler
  1 byte do `LOCK` do LevelDB de cada `IndexedDB\*.leveldb` e do `Local Storage\leveldb` dá `EBUSY` enquanto algum
  processo o segura; só leitura). Com a marca `…\jogos\<id>\fechando.json` recente (< 2 min), também 0 processos do
  navegador no perfil (PowerShell/CIM no máximo a cada 2,5 s), ou os arquivos livres há 8 s. Prazo: 3 min. Passou de
  1,5 s → aviso "… está terminando de fechar. Aguarde" (caixa do Windows que NÃO prende o programa e some quando a
  janela abre; `--sem-caixa` = só o texto). Enquanto espera, `POST /janela` responde `{ aguarde: true }` e NÃO abre
  janela (a 2ª abertura mostra o mesmo aviso). Janela entregue a um navegador que estava saindo (a página nunca foi
  pedida) = espera de novo e abre, uma vez.
- Opções (LEIA-ME e testes): `--porta N`, `--navegador <exe|padrao>`, `--arg-navegador <a>` (repetível), `--sem-caixa`;
  `VNBOBO_JOGO_NAVEGADOR_ARGS` = lista JSON de opções a mais para o navegador (diagnóstico; sem as aspas do `cmd`);
  `VNBOBO_JOGO_REGISTRO` = arquivo onde o programa acrescenta o que escreve na janela minimizada (diagnóstico; o e2e
  o lê quando a reabertura demora ou falha).

### Decisões (com o motivo)

- **Edge sem sincronização** (`--disable-sync` e cia.): medido com perfil NOVO — o Edge entrava sozinho com a conta do
  Windows e abria "Agora estamos sincronizando seus dados…" (`edge://sync-confirmation-dialog/`); essa janela segurava o
  navegador depois do X (o servidor nunca fechava) e mandaria o perfil do jogo para a conta. Com as opções, o navegador
  do jogo tem SÓ a página do jogo (conferido no e2e).
- **O servidor sai quando a janela fecha**, não quando o Edge termina: numa máquina carregada o processo principal do
  Edge levou 8–60 s para terminar depois do X e o serviço de armazenamento ainda mais (medido) — esperar por ele
  quebrava "0 `node.exe` em 5 s". O custo vai para a reabertura imediata (a marca `fechando.json`): sem esperar, o
  navegador novo abria mas não lia os saves (IndexedDB "Internal error", medido no portão).
- **`app/jogo.mjs` = `jogo.ts` sem tipos** (`stripTypeScriptTypes` do próprio Node, o aviso "experimental" silenciado no
  empacotador): um arquivo só, só `node:*`, nenhum empacotador; o teste confere `--check` e os imports.
- **Licença do Node em `node\LICENSE`** (não em `LICENCAS\`): é onde o portátil a põe e onde a varredura de privacidade a
  reconhece como texto de terceiros (em `LICENCAS\Node.js-LICENSE.txt` ela dava classe A — e-mails e nomes de autores de
  terceiros do texto oficial).
- **Nome da pasta** = título sem acentos e só com `A-Za-z0-9 _.()-` (o `cmd` e o `start` sem susto); vazio/reservado = o ID.
- **A abertura usa o hospedeiro pela marca no HTML** (não por parâmetro de URL): sobrevive ao `pushState`, ao recarregar e
  ao service worker (o `index.html` em cache também veio do servidor do pacote).

### Medido (28/10/2026; i5-12450H, Windows 11, Edge 141; projeto SINTÉTICO = a fixture `f8` do formato com o `start` no 1º capítulo de história)

| Medida                                                                                              | Máquina parada¹                                                                                                                        | Portão carregado²                                                |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| abrir depois do clique (node fora do PATH, perfil novo, rede bloqueada no navegador) — mediana de 3 | **2,4–2,8 s** (rodadas: 2,7/2,3/2,8 s; pacote extraído pelo `Expand-Archive` numa pasta com espaço: 2,3 s)                             | 2,8 s (CPU 94 %)                                                 |
| fechar pelo X → 0 `node.exe` do pacote                                                              | **0,4–1,4 s** (inclui o PowerShell que manda o X)                                                                                      | 2,3 s                                                            |
| reabrir logo depois do X                                                                            | 1,6–3,1 s                                                                                                                              | 12,8–70,1 s (esperando o banco dos saves soltar; correção final) |
| "Sair" (desenhado / nativo) → servidor fechado                                                      | 0,3–0,7 s / 0,1–1,0 s                                                                                                                  | 0,75 / 0,17 s                                                    |
| tamanho do zip                                                                                      | **40.188.527 bytes (40,2 MB)**, 49 arquivos; descompactado: site 1,24 MB · node 103,3 MB · app 37 KB · LICENCAS 31 KB · LEIA-ME 2,9 KB | —                                                                |
| `vnbobo export --windows` (site pronto)                                                             | 7–11 s (cópia do node.exe + zip)                                                                                                       | —                                                                |

¹ `windows-edge.test.ts` sozinho e o script de medida sobre o pacote extraído (CPU 60–85 % de outros agentes). ² `npm run
gate -- cli` (38 arquivos em paralelo, outros Edge). Pacote da medida: `local/.cache/f8d/F8.10.impl/pacote/` (privado).

**Varredura de privacidade do zip extraído** (`node tools/privacy/src/cli.ts scan
local/.cache/f8d/F8.10.impl/extraido --name pacote-windows`, com as 7 fontes extras da F8.12): **classe A que bloqueia
= 0**; 1 classe A permitida (o nome do autor no LICENSE do VNbobo); classe B 24 no bundle do player (os mesmos de
qualquer site publicado).

### Testes

- `test/windows-package.test.ts` (19, sem navegador; portas 6105–6106 e 6109; +3 da correção final: espera do perfil,
  banco preso com trava sintética, 2º clique durante a espera): nome da pasta, porta fixa, MIME = `server.ts`,
  `findEdge` = o do lançador do editor (rodado à parte, sem importar o editor), marca no `<head>`, caminhos recusados,
  `windowArgs`/`GAME_WINDOW_FLAGS`, `pageTracker` (mensagens partidas, 2ª janela), perfil/marca/contagem, opções, o
  programa (`--check`, só `node:*`), licença do Node = a cópia oficial, **o conteúdo exato da pasta e do zip** (player e
  Node falsos), saída dentro do site recusada, o servidor no processo (identidade, marca, 405/404/400, faixa, `Host`,
  cabeçalho, origem, 2ª abertura, outra versão, porta ocupada, Sair → 0) e o comando de verdade (Node desta máquina,
  lista do zip conferida).
- `test/windows-edge.test.ts` (3, Edge de verdade, portas 6100–6104 e 6107–6108; ~70 s): o "Pronto quando" inteiro —
  PATH sem node (`where node` falha), perfil novo, `--host-resolver-rules` (fetch para fora falha), só a página do jogo no
  navegador, título desenhado COM "Sair", Novo jogo → aviso → F5 grava; X (WM_SYSCOMMAND/SC_CLOSE) → 0 `node.exe` em
  5 s; reabrir → as MESMAS chaves no IndexedDB; 2ª abertura → 2 janelas e 1 `node.exe`; "Sair" desenhado → servidor
  fechado em 5 s e o navegador termina; porta ocupada → mensagem e código 1; 3ª abertura com perfil novo; "Sair" do
  título NATIVO. Mediana das 3 aberturas ≤ 5 s com a máquina parada (≤ 10 s com CPU ≥ 50 %, anotada).
- Só processos DO TESTE são encerrados (o `node.exe` cujo executável é o do pacote do teste; o `msedge.exe` com o perfil
  temporário do teste na linha de comando).

### Desvios do desenho

- §6 lista `LICENCAS\` com as licenças: a do Node fica em `node\LICENSE` (motivo acima); `LICENCAS\` tem o MIT do VNbobo e
  o THIRD_PARTY.
- §6 "o servidor encerra quando o processo principal do navegador do perfil termina": encerra quando a última JANELA
  fecha (motivo acima); o término do processo segue como rede de segurança.
- `--out` aceita também um `.zip` (a pasta montada fica ao lado).

### Pedidos

1. **Arquiteto de plantão (`player/src/main.ts`/`app.ts`)**: ligar `deps.host = packageHost(document)`
   (`player/src/title/package-host.ts`) no `bootPlayer` da entrada. Contorno até lá: `title.ts#showTitle` (roda antes do
   jogo começar) e `menus.ts#quit` acrescentam o `quit` ao objeto de capacidades que o app já repassa ao jogo
   (`adoptPackageHost`) — provado em `player/test/title-f8-windows.test.ts` e no e2e acima.
2. **Arquiteto (`cli/package.json`)**: declarar `fflate` (0.8.3, já instalado — o zip do pacote o importa; hoje resolve
   pela raiz do `node_modules`).
3. **Arquiteto (licenças)**: as cópias do LICENSE do Node moram em `packages/editor/launcher/licenses/` (a CLI só LÊ o
   arquivo, sem importar o editor); mudar para um lugar comum (ex. `packages/assets/licenses/`) quando convier.
4. **Docs (`docs/COMO_USAR.md`, `CHANGELOG.md`, `docs/ROADMAP.md`)**: a seção "Pacote Windows do jogo" (o comando, o que
   mandar para o amigo — o zip —, o LEIA-ME).
5. **Runtime (`runtime/src/dom/storage.ts#createIndexedDbBackend`, dono do runtime/dom)**: em `UnknownError` ao abrir o
   banco, tentar de novo algumas vezes com espera curta (ex. 5 × 500 ms) antes de desistir — hoje o `dbp` já é zerado
   na falha (o próximo uso reabre), mas a 1ª leitura do título falha. Com a espera do pacote o caso não apareceu mais
   (0 novas tentativas no portão); é a rede de segurança pedida na verificação. Contorno: nenhum necessário no pacote.

### Correção final (28/10/2026, depois da verificação — `needs_fixes`: 1 major, 2 minor; os 3 confirmados)

1. **(major) Reabrir logo depois do X falhava no portão** (IndexedDB "UnknownError: Internal error"). Reproduzido no
   portão (2 de 2 rodadas). Diagnóstico pelo registro do programa (`VNBOBO_JOGO_REGISTRO`) e pela lista dos Edge do
   perfil na hora de reabrir: com a CPU a 87–98 %, o navegador anterior (principal + 8 auxiliares, inclusive
   `storage.mojom.StorageService`) seguia listado **mais de 60 s** depois do X; o `LOCK` do banco dos saves seguia
   travado; o `taskkill /F` respondia "não há tarefa em execução" para o principal e, nos auxiliares que encerrou, o
   PID continuava listado e o banco continuava preso — o Windows ainda estava acabando de fechar esses processos.
   Encerrar à força NÃO adianta (tirado do código). A causa da falha era a espera antiga: prazo de 60 s e o banco não
   era conferido — abria com o banco preso. **Conserto**: a espera agora confere o banco direto (`storageHeld`: ler 1
   byte do `LOCK` = `EBUSY` enquanto preso — provado no Edge: aberto `EBUSY`, 1 ms depois do fim livre — e no teste
   com uma trava sintética `LockFileEx`), roda antes de TODA abertura (inclusive a de novo após janela perdida), o
   prazo vai a 3 min, a contagem por CIM fica limitada a 1 a cada 2,5 s e falha de contagem não libera sozinha.
   **Resultado**: 5 portões completos depois do conserto, o e2e do pacote verde nos 5 (reabrir = 12,8–70,1 s com a
   CPU a 94–100 %, esperando o banco soltar; as MESMAS chaves; **0 novas tentativas** de leitura nos 5); 3 portões
   seguidos inteiramente verdes (o 1º dos 4 finais caiu só em `roteiro-tremor-edge.test.ts`, que não é desta tarefa —
   ver Pendências). Máquina parada: reabrir 2,9–3,1 s. O e2e tenta ler o IndexedDB de novo por até 5 s em "Internal error" e CONTA
   as tentativas nas medidas (esperado 0) e confere `errors()` do runtime vazio depois de reabrir.
2. **(minor) 2º clique durante a espera contornava a proteção.** Agora, enquanto espera o perfil, `POST /janela`
   responde `{ aguarde: true }` sem abrir janela (a janela que vem é a do jogador); a 2ª abertura escreve o aviso. O
   jogador vê a caixa "… está terminando de fechar. Aguarde: o jogo abre sozinho assim que terminar…" depois de
   1,5 s (some quando a janela abre); o LEIA-ME explica. Teste: `windows-package.test.ts` "perfil ainda fechando".
3. **(minor) literal `'C:\perfil'`** com uma barra só no teste de `windowArgs`: dobrada.

### Para a AC (parte 2)

O pacote da medida: `local/.cache/f8d/F8.10.impl/pacote/Projeto F8 (fixture sintetica).zip` (e a pasta montada ao lado;
extraído em `…/extraido/`). Para o projeto de aceitação: `npm run vnbobo -- export --dir local/.cache/f8-aceitacao/projeto
--windows --out <pasta>`. Clique de teste: `windows-world.ts#clickCmd`/`playerEnv` (PATH limpo, `%LOCALAPPDATA%`
próprio, `VNBOBO_JOGO_NAVEGADOR_ARGS` com a porta de depuração e `--host-resolver-rules`).

### MANUAL (fora do alcance de um agente)

Abrir noutro PC e noutra conta do Windows, sem internet: baixar o zip (marca "da internet"), "Desbloquear", extrair,
dois cliques; SmartScreen; Edge ausente (Chrome / navegador padrão); antivírus com o `node.exe`; a caixa de mensagem da
porta ocupada (aqui só o texto, `--sem-caixa`).

### Privacidade (Anexo B)

Varredura dos arquivos novos/alterados: classe A = 0 (um exemplo de nome que batia no dicionário foi trocado por
"Teste & Exemplo"). Fixtures só sintéticas (`minimal`, `f8` do formato); nenhum conteúdo, ID, contagem ou caminho do jogo
grande; nenhuma mecânica do diário reproduzida (o pacote é genérico).

### Portão

`npm run gate -- cli --paths packages/cli/src/windows packages/cli/src/commands/export.ts packages/cli/test/windows-world.ts
packages/cli/test/windows-package.test.ts packages/cli/test/windows-edge.test.ts` **verde**: typecheck, **38 arquivos /
361 testes** (+1 pulado), prettier — 3 vezes seguidas na correção final (logs em `local/.cache/f8d/F8.10.finalfix/`).

### Pendências (correção final)

- `test/roteiro-tremor-edge.test.ts` (não é da F8.10) é instável sob a carga do portão: "faixa vazia" de 1 px no topo
  (`t=8 … top: 1`) em 2 de 7 portões rodados hoje; passa nos demais. Para o dono do `vnbobo roteiro`/plantão.

## F8.AC — aceitação da F8 (onda 3; 28/10/2026) — partes 1 e 2

Dono (PLANO_F8 "F8.AC"): `packages/screenplay/test/fixtures/aceitacao/**` (roteiro SINTÉTICO, conteúdo inventado),
`player/test/e2e-f8-ac-*.test.ts`, `cli/test/f8-ac-*.test.ts`, `local/.cache/f8-aceitacao/projeto/` (gerado, privado),
`docs/TESTE_COM_PESSOAS.md` (seção 11). Nenhum arquivo de código da engine mudou.

### Testes da AC neste pacote

- `test/f8-ac-prova.test.ts` (parte 1): forma do projeto de aceitação, retratos, (8) `vnbobo caminhos` dos 3 capítulos
  e `vnbobo revisao` do cap2, (9) `vnbobo roteiro --verificar` (limpo e plantadas).
- `test/f8-ac-pacote.test.ts` (parte 2) — roteiro (7): o projeto de aceitação gerado pelo `vnbobo roteiro` → `buildSite`
  → `buildWindowsPackage`; 3 aberturas pelo `<Jogo>.cmd` com o `node` FORA do PATH, perfil de navegador NOVO e a rede
  bloqueada só no navegador; título desenhado com o "Sair" do hospedeiro → Novo jogo → 12 falas → 0 imagem quebrada,
  0 erro do jogo; F5 grava (na 1ª); fechar pelo X → 0 `node.exe` DO PACOTE em 5 s. A mediana de 3 aberturas ≤ 5 s
  (com a CPU ≥ 50 % antes, anotada, a tolerância da F8.10: 10 s). Apoio: `windows-world.ts` da F8.10 (só leitura).
  Portas 6122 (jogo), 6124/6126/6127 (depuração). **Fila com o `windows-edge.test.ts`**: rodando JUNTOS no portão os
  dois estouraram os prazos (medido: abrir 16,7 s no da F8.10; "Internal error" do IndexedDB na reabertura do meu);
  este espera o da F8.10 ficar inativo 10 s seguidos (pasta `vnbobo-win-*` com menos de 3 min ou processo que cita uma
  delas; no máximo 4 min). O "save sobrevive ao X e à reabertura" ficou só no e2e da F8.10 (fixture `f8`). Os avisos
  `warn: … não ficaram prontas em 4000 ms` (só com a CPU a 100 %) são contados, não reprovam.

### Medidas (parte 2, 28/10/2026, 11h–12h)

Máquina: o PC do Erick (12 núcleos lógicos), sem outra tarefa da onda, MAS com outros programas dele ativos (outro
projeto com `next dev`/eslint, Discord, Edge): CPU 38–60 % ocupada parada; 63–82 % durante os benches (o próprio Edge
sem janela). Roteiros e dados em `local/.cache/f8d/AC.2/` (privado).

**Player — mesmo projeto e mesmo bench do §0** (o sintético de 10 mil falas da análise de 24/10 e o
`player-bench.mjs` dela; Edge sem janela 1920×1080, 300 falas; site feito AGORA pelo `buildSite` com o player de
produção atual). Mediana de 3; e, ALTERNADO na mesma hora, o site de 24/10 (player de antes da F8):

| medida                     | §0 (24/10) | agora, rodada A | agora, rodada B (A/B) | player de 24/10 hoje (A/B) |
| -------------------------- | ---------- | --------------- | --------------------- | -------------------------- |
| abrir (até `ready`)        | 233 ms     | 362             | 466                   | 443                        |
| título                     | 152 ms     | 209             | 316                   | 280                        |
| 1º slide                   | 578 ms     | 617             | 565                   | 583                        |
| fala → fala p50 / p95      | 17 / 25 ms | 23 / 36         | 21 / 33               | 22 / 32                    |
| slide (trabalho) p50 / p95 | 7 / 10 ms  | 10 / 17         | 9 / 15                | 10 / 15                    |

- **Regressão > 10 %: nenhuma** no A/B (mesma máquina, mesma hora): abrir +5 %, 1º slide −3 %, fala → fala p50 −5 % /
  p95 +3 %; o título +13 % na mediana de 3, mas varia 128–409 ms nos DOIS players (as 6 rodadas do atual: mediana
  262 ms × 280 do de antes). Contra o número absoluto do §0 tudo está ~30–50 % acima — o player de 24/10 medido hoje
  também (22/32 × 17/25): é a máquina, não o código. DOM 250–264 nós (era ~250), heap 13–25 MB (11–16), 0 erro.
- **Projeto de aceitação** (título desenhado, 40 imagens com ruído): abrir 435 ms, título 238 ms, 1º slide 720 ms,
  fala → fala p50 15 / p95 23 ms, heap 8–15 MB, ~160 nós, 0 erro (mediana de 3).

**Roteiro e revisão** (processo novo do `vnbobo`, mediana de 3): compilar o roteiro de aceitação (1.055 slides,
patches 12/12 reaplicados, 0 arquivo regravado) **1,97 s** de processo (total interno 669 ms: ler 81, compilar 156,
regras 21, validar 91, verificar 252, gravar 35); `--verificar` 1,71 s; folha de revisão do cap2 (350 caixas,
24 miniaturas capturadas no Edge) **8,6 s** fria / **1,42 s** com as miniaturas no cache.

**Pacote Windows do projeto de aceitação**: zip **43,1 MB** (45.197.650 B, 139 arquivos; site 6,4 MB + Node 98,5 MB
descompactados); site 5,3–12,4 s e pacote 9,2–13,0 s (com a CPU a 53–66 %); **abrir** (clique → 1ª tela, perfil novo,
sem rede): 3,59 / 2,74 / 2,96 s (mediana **2,96 s**, CPU 53 %) e 4,61 / 3,19 / 4,36 s (mediana 4,36 s, CPU 66 %);
**X → 0 `node.exe`**: 1,03–1,89 s; reabrir no mesmo perfil 3,79 s com o save (F5) intacto (1ª versão do teste). No
portão (CPU 51 % antes, 4 workers): abrir 6,06 / 4,23 / 2,06 s (mediana 4,23 s), X → 0 `node.exe` 0,87–2,50 s.

**Editor (F8.02, reconferida)** — o projeto SINTÉTICO de 150 seções da F8.02 (`local/.cache/f8b/F8.02.impl/projects`),
editor de produção atual: `--abrir --medir` (servidor FRIO) 5,08 / 4,16 / 3,76 s (mediana **4,16 s**); servidor
AQUECIDO (a miniatura pedida antes, como a F8.02 mediu) 4,25 / 3,50 / 2,73 s (mediana **3,50 s**; fase das seções
2,76 / 1,57 / 1,42 s); 15 seções aquecido 3,68 / 2,89 / 2,52 s. **A meta de 3,0 s NÃO foi conferida** nesta máquina:
só a 3ª rodada aquecida ficou abaixo; com a CPU a 38–60 % ocupada por outros programas não houve "máquina parada" de
verdade. Fica para o Erick (TESTE_COM_PESSOAS 11.2, item 3.1) ou para uma janela ociosa.

**Parte `app` do portátil do editor**: **2,77 MB** (2.767.485 B, 91 arquivos; `stageUpdatable` → `partsFromStage` →
o zip determinístico) ≤ 3 MB (meta da F8). Era 2,48 MB na W19: +0,29 MB na F8 (web 6,26 MB descompactado, player
0,82 MB, servidor 0,24 MB). Passa da meta antiga de 2,5 MB da `DECISOES.md` ("Decisões menores") — a da F8 é 3 MB.

**Os 9 roteiros da parte 1, de novo (uma vez, sem outra tarefa da onda)** — todos verdes: (1) 1.056 slides até os
créditos em 96 s, 2.994 imagens, 0 quebrada, 0 transbordo; (2) 12,7 s, histórico 60 = 60 pelo Carregar; (3) 25,3 s,
ordem livre [5, 4]; (4) 9,6 s, tremor no pico 0 px; (5) 26,1 s, 50 falas, 3 gerações simultâneas em 3,4 s, já lido
66 = 66, 30 travamentos; (6) 376 slides em 82,6 s, p50 49 / p95 83 ms, alvos 50 px, heap 21,8 MB; (8) caminhos 13/13,
3/3, 3/3, revisão 350 caixas em 11,2 s; (9) limpo 0 violação, 5 plantadas acusadas; (10) as 9 telas por teclado (os
mesmos defeitos anotados na parte 1).

### Pedidos (parte 2)

- **Plantão / F8.10 (`windows/jogo.ts`) + runtime (`dom/storage.ts`)**: com a CPU a 100 % (o portão inteiro rodando),
  a REabertura do pacote no mesmo perfil, 55 s depois do X, ainda deu `UnknownError: Internal error` ao abrir o
  IndexedDB (18 tentativas em 5 s) — a espera do perfil (`storageHeld`/`waitProfileFree`) liberou a janela com o
  banco ainda inacessível. Repro: `npm run gate -- cli` com `f8-ac-pacote` + `windows-edge` juntos e a máquina
  ocupada (log `local/.cache/f8d/AC.2/gate-cli.txt`). Reforça o pedido da F8.10 de tentar de novo dentro do runtime.
- **`windows-edge.test.ts` (F8.10)**: falha no portão do cli quando a máquina está ocupada por outros programas, mesmo
  sem o teste da AC rodando junto (abrir 16,6 s > 15 s; um `node.exe` de pacote que sobrou de uma rodada que falhou
  derruba o "porta ocupada"). `roteiro-escala` (23,6 s > 15 s) e `build-f7` (timeout de 5 s) também caíram na mesma
  rodada: é carga. Sugestão: o portão do cli com `VNBOBO_MAX_WORKERS` baixo, ou os e2e no Edge num projeto à parte.
- **F8.02 / plantão**: reconferir a meta de 3,0 s numa janela ociosa de verdade (aqui 3,5 s aquecido, 4,2 s frio).
- **`DECISOES.md` (só o Erick/arquiteto)**: a parte `app` (2,77 MB) passou da meta antiga de 2,5 MB; a da F8 é 3 MB —
  registrar qual vale.

### Portão

`VNBOBO_MAX_WORKERS=4 npm run gate -- cli --paths packages/cli/test/f8-ac-pacote.test.ts`: typecheck OK, prettier OK,
**38 de 39 arquivos / 361 testes verdes** (+1 pulado), `f8-ac-pacote` e `windows-edge` verdes JUNTOS; 1 falha alheia:
`review-sheet-edge.test.ts` (F8.13a) "saem logo depois do resumo" (`tailMs` 72 s > 6 s com a máquina ocupada) —
**verde sozinho logo depois** (6 passaram, 1 pulado). Na rodada com 12 workers caíram também `windows-edge`,
`roteiro-escala` e `build-f7` (carga: outros programas do Erick ativos). A fila deste teste esperou o prazo (4 min)
nas 2 rodadas do portão (o da F8.10 rodou mais de 4 min sob carga). Logs: `local/.cache/f8d/AC.2/gate-cli*.txt`.

### Privacidade

`tools/privacy scan`: `f8-ac-pacote.test.ts` classe A 0 (B 1: `vba-name`, nome genérico); `docs/TESTE_COM_PESSOAS.md`
classe A bloqueando 0. Nada do jogo grande (nem nome, contagem, caminho ou motivo); o jogo grande não foi usado.

### Correção final (verificação de 28/10, 13h)

- **Privacidade (bloqueio)**: o projeto de aceitação gerado à mão estava em `local/projects/f8-aceitacao/`, que o
  dicionário (`tools/privacy/src/local-dictionary.ts`) lê inteiro como jogo privado → o roteiro SINTÉTICO do
  repositório casava consigo mesmo (5.885 classe A bloqueando em 106 arquivos). Movido para
  `local/.cache/f8-aceitacao/projeto/` (e o site de `local/dist/f8-aceitacao/` para `local/.cache/f8-aceitacao/site/`);
  os testes da AC sempre geram numa pasta temporária. `node tools/privacy/src/cli.ts tree`: **2.118 arquivos, classe A
  bloqueando 0**, código 0 (57 s). Desvio do PLANO_F8 §3 (a matriz diz `local/projects/f8-aceitacao/`): pedido abaixo.
- **(10) e (2) afirmam**: os 7 defeitos de teclado/foco do (10) e o histórico do Continuar do (2) deixaram de ser só
  anotados. Cada item é medido e a lista do que falha tem de ser EXATAMENTE `KNOWN_DEFECTS` (no topo de
  `player/test/e2e-f8-ac-roteiros.test.ts`): defeito novo = vermelho; defeito consertado = vermelho também (tirar da
  lista). `VNBOBO_AC_STRICT=1` exige a lista vazia — é o critério do PLANO e o modo de rodar no fechamento da F8.
  **O roteiro (10) do PLANO continua NÃO cumprido** até o plantão consertar (pedidos abaixo).
- **(6) memória**: o "150 MB" era uma constante do teste; agora o relatório diz `tetoConfiguradoDaPreCargaMB` (lido de
  `player.preload.maxDecodedMB` do projeto, ou o padrão 150 do runtime, com a origem) — é o TETO, não uma medida.
  Medidos de fato: imagens decodificadas montadas (máx.) e heap.
- **(7) abertura**: o relatório agora diz o limite aplicado e se os 5 s foram cumpridos; com a CPU ≥ 50 % o teste
  tolera 10 s e escreve "critério de 5 s NÃO conferido". `VNBOBO_AC_STRICT=1` exige 5 s sempre.
- **Medidas sem máquina parada** (F8.02 3,50 s > 3,0 s; pacote; A/B): **pendência do Erick** — a máquina dele tinha
  sempre outros programas (CPU 38–66 %). O A/B na mesma hora sustenta "nenhuma regressão > 10 %"; os absolutos não.

### Pedidos (correção final)

1. **Plantão — teclado/foco (bloqueia o (10))**. Repro: `VNBOBO_AC_STRICT=1 npx vitest run
packages/player/test/e2e-f8-ac-roteiros.test.ts -t "(10)"` → lista de defeitos: (a) `pausa-desenhada-sem-teclado`:
   pausa desenhada (sobreposição com `choices`) aberta com Esc; ↓ não move `data-nv-selected` (suspeita do
   verificador: `onAction` do game-runtime com sobreposição — não conferida); por isso Salvar/Carregar dela só abrem com clique;
   (b) `capitulos-sem-foco-inicial`: título desenhado › Capítulos (↓ + Enter) → `document.activeElement` = `<body>`;
   (c)/(d) `salvar-sem-foco-inicial`/`carregar-sem-foco-inicial`: telas de saves abertas pelo botão desenhado da pausa
   → foco no `<body>`; (e) `gravacao-rapida-sem-retorno-de-foco`: menu rápido › Gravar (Enter) → foco `null`;
   (f) `historico-sem-retorno-de-foco`: menu rápido › Histórico, Esc → foco `null` (esperado `quick-backlog`);
   (g) `carregar-sem-retorno-de-foco`: Carregar, Esc → foco `null`. Depois: tirar de `KNOWN_DEFECTS`.
2. **Plantão — Continuar sem histórico (F8.04)**: salvar no espaço 1 com 60 falas no Histórico, fechar, reabrir,
   título › Continuar → mesmo slide e variáveis, Histórico com 1 entrada (pelo Carregar: 60). Repro: o (2) com
   `VNBOBO_AC_STRICT=1`.
3. **Plantão — ganchos**: expor a ocupação do cache de pré-carga (`preloader.decodedMB`) em `window.__vnbobo` para o
   (6) medir em vez de citar o teto.
4. **Arquiteto — PLANO_F8 §3/§F8.AC**: trocar `local/projects/f8-aceitacao/` por `local/.cache/f8-aceitacao/projeto/`
   (ou `tools/privacy` pular projetos marcados como sintéticos). Sem isso, quem seguir o PLANO recria o bloqueio.
5. **F8.03a-fix (gerador, inalterado)**: completeChapter no fim do capítulo story; ação `resume` para a pausa desenhada;
   tela de menu (sem tocar-em-qualquer-lugar, com `choices`); campos de roteiro para título, aviso e sensível; opção do
   `@escolha` ≥ 66 pt (hoje 52; o Verificar acusa `touch.smallTarget`). Hoje a aceitação aplica tudo isso por
   `patches/editor.json` (`mundo.ts`), então os roteiros (1)/(3)/(4)/(10) provam o PLAYER, não o gerador; depois do
   conserto, tirar os patches de `acceptancePatches` e rodar de novo.
6. **Plantão — fechamento**: entrada da AC em `docs/CONTRATO_MUDANCAS.md`, `docs/ROADMAP.md` e portão global verde.

### Portão (correção final)

- `e2e-f8-ac-roteiros` no Edge: **6/6 em 369 s**, lista de defeitos achada = `KNOWN_DEFECTS` ((2): 1; (10): 7);
  (6) teto configurado 150 MB (origem `project.json`), imagens montadas 7,5 MB, heap 13,5 MB.
- `VNBOBO_MAX_WORKERS=4 npm run gate -- player --paths packages/player/test/e2e-f8-ac-roteiros.test.ts`: **OK**
  (64 arquivos, 389 testes, +1/6 pulados).
- `VNBOBO_MAX_WORKERS=4 npm run gate -- cli --paths packages/cli/test/f8-ac-pacote.test.ts packages/cli/CONTRACT.md
docs/TESTE_COM_PESSOAS.md`: typecheck e prettier OK, 38/39 arquivos, 361 testes; `f8-ac-pacote` verde com o
  **critério de 5 s cumprido** (mediana 2,05 s, limite aplicado 5.000 ms); 1 falha alheia por carga:
  `roteiro-escala.test.ts` (212 s > 15 s com o portão inteiro) — **verde sozinho logo depois**.
- `tools/privacy tree`: 2.118 arquivos, classe A bloqueando 0 (código 0); `scan` dos arquivos tocados: classe A 0.

## F8 — fechamento da F8 (arquiteto de plantão; 28/10/2026)

- `package.json`: `fflate` 0.8.3 declarado (o `windows/package.ts` já o usava pela raiz; mesma versão do lock).
- Pedidos da F8.10 atendidos: o player liga `packageHost(document)` sozinho; o IndexedDB tenta de novo em
  `UnknownError` (runtime). Pedidos da AC atendidos: os 8 defeitos de teclado/foco/histórico (player/runtime), o
  `completeChapter` no fim do capítulo gerado (screenplay), o caminho do projeto de aceitação no PLANO_F8.
- **Ficam (com motivo):** `test/roteiro-tremor-edge.test.ts` instável sob carga (faixa de 1 px no topo; verde sozinho)
  — dívida do dono do `vnbobo roteiro`, folga de captura; licenças do Node num lugar comum — o pacote já leva as 3
  licenças conferidas; `flow.tapAnywhereMenu` com falsos positivos nos slides que herdam de um trecho com `@alvo` → F9
  (verify).

## Guarda de estrutura do gerador (pedido 4 da F8.03c ao núcleo da F8.03a; 29/10/2026) — FEITA

**Problema.** O `checkOverwrite` (`src/screenplay/mark.ts`) só conferia os arquivos gravados pelo gerador quando o
digest dos patches NÃO tinha mudado. Slide/objeto incluído ou apagado no editor (que avisa "não sobrevive") + um
ajuste de propriedade = patches mudados → conferência pulada → a regeneração apagava a estrutura nova (ou
ressuscitava a apagada) SEM AVISO.

### Feito

- `src/screenplay/structure.ts` (novo): IDs de slide e de objeto (com os filhos de grupo, `forEachObject`) por arquivo
  de seção; forma na marca; comparação; a recusa (`CliError`).
- Marca (`.vnbobo-roteiro.json`, mesmo `formato: "vnbobo-roteiro/1"`): campo novo **`estrutura`** no FIM —
  `{ "<arquivo de seção>": { "slides": "id id …", "objetos": "id id …" } }`, IDs ordenados e separados por espaço (os
  IDs do formato nunca têm espaço), arquivos ordenados: determinístico, uma linha por arquivo. Lista (e não digest)
  porque a recusa precisa DIZER quais IDs.
- `checkOverwrite(dir, roteiro, patches, force, shas?, next?)`: com `next` (os IDs que a geração de AGORA grava, já com
  os patches reaplicados — `sectionStructure(draft.project, draft.sections)`), marca com `estrutura`, patches MUDADOS e
  sem `--force`, confere só os arquivos de seção da marca cujo SHA-256 difere do da marca (os outros têm exatamente os
  IDs dela). Por arquivo:
  - **incluído no editor** = no disco, fora da marca E fora da geração nova (a regeneração o apagaria);
  - **apagado no editor** = na marca E na geração nova, fora do disco (a regeneração o ressuscitaria).
    Assim um patch que CRIE/apague (ou o roteiro que já tenha feito a mesma mudança) não é perda e não recusa — a
    pergunta é "a regeneração desfaz algo?", respondida contra o resultado real. Arquivo de seção apagado no disco = sem
    IDs (os dele contam como apagados).
- Recusa (código 1, nada gravado): `slides ou objetos foram INCLUÍDOS ou APAGADOS fora do roteiro (no editor ou à mão)
— gerar de novo desfaria essas mudanças, então nada foi gravado`, até 10 linhas (slides primeiro, depois objetos;
  `… e mais N`) `incluído no editor: slide <id> em chapters/…` / `apagado no editor: objeto <id> em chapters/…`, e o
  que fazer: `para manter: faça a mesma inclusão (ou exclusão) no roteiro (.vnr) e gere de novo` e `rode com --force
para regravar mesmo assim (essas inclusões e exclusões SE PERDEM)`.
- Patches IGUAIS: a conferência de antes (SHA-256 → "mudaram FORA do gerador", `mudou: …`) continua igual, inclusive
  para mudança de estrutura sem ajuste (escolha: não mudar a mensagem nem o código que o editor já trata).
- **Marca antiga** (sem `estrutura`): a guarda é pulada (o comportamento de antes) e a próxima gravação escreve a lista.
- `generate.ts`: 2 edições (calcula `sectionStructure` antes da guarda e passa para `checkOverwrite` e `newMark`).
- Editor (F8.03c, mesmos donos): código de recusa **`structure-changed`** em `src/screenplay/protocol.ts` (com título e
  texto para quem não programa, sem jargão) e a classificação em `dev/screenplay-route.ts` (`classifyCliError`, pelo
  trecho `INCLUÍDOS ou APAGADOS fora do roteiro`); os detalhes são as linhas da CLI sem a do `--force`.

### Medido (29/10/2026, máquina carregada por outra frente)

- Bytes: o roteiro SINTÉTICO de conformidade gerado pela CLI de `b1e03f2` (extraída com `git archive` em
  `local/.cache/f8f/head/`) × pela CLI de agora (`local/.cache/f8f/compare.mts`): 36 arquivos, **34 iguais byte a
  byte**; diferem só a marca (que SEM o campo `estrutura` é idêntica à de antes) e o `editor.json` (o `uid` é aleatório
  a cada 1ª geração — igual antes). IDs iguais (os capítulos são iguais).
- Peso da marca: 3.708 → 8.875 bytes (10 arquivos de seção, 53 slides, 43 objetos ≈ 54 bytes por ID).
- Tempo: gerar 572 ms (HEAD) × 306 ms (agora); regenerar sem mudança 139 × 114 ms — ruído da máquina; a guarda só lê
  (JSON) os arquivos de seção que mudaram desde a marca, e só quando os patches mudaram.

### Testes (sintéticos)

- `test/roteiro-estrutura.test.ts` (8; roteiro inventado BIA e LEO): núcleo puro (incluído/apagado, patch que cria
  não recusa, até 10 linhas com slides primeiro); a marca lista os IDs da seção gravada; **(a)** só ajuste → atualiza e
  o ajuste sobrevive a 2 regenerações; **(b)** slide incluído + ajuste → recusa, `snapshot` (bytes E datas) igual antes
  e depois; **(d)** `--force` → regrava (o slide sai, o ajuste fica) e a seguinte passa; **(c)** objeto apagado +
  ajuste → recusa; slide incluído SEM ajuste → a recusa de antes; **(e)** marca antiga → regenerar sem mudança muda só
  a marca (que fica igual à de uma geração nova) e, com slide incluído + ajuste, passa como antes e grava a lista;
  determinismo da marca com a lista.
- `packages/editor/test/screenplay-route.test.ts` (+1, e `structure-changed` na lista "sem jargão"): **(f)** slide
  incluído + ajuste → a CLI recusa (árvore igual) e o editor dá `structure-changed` com as MESMAS linhas, sem `--force`;
  ANA ajustada e apagada → `structure-changed` ("apagado no editor: objeto …"); só ajuste → atualiza.

### Texto para o ROTEIRO.md §11.3 (Pedido ao plantão — não editei o ROTEIRO.md, que tem outro dono agora)

Trocar a frase "Recusa sobrescrever, sem `--force`, …" por:

> Recusa sobrescrever, sem `--force`: um projeto `owned` (migração concluída no editor); um projeto alterado fora do
> gerador e fora dos patches (arquivo com SHA-256 diferente da marca sem que os `patches/*.json` tenham mudado); e,
> quando os patches mudaram, um slide ou objeto **incluído ou apagado fora do roteiro** que a geração nova desfaria — a
> marca guarda, por arquivo de seção, os IDs de slide e de objeto gravados (`estrutura`), e a regeneração recusa
> quando o disco tem um ID que não está na marca nem na geração nova (incluído) ou não tem um ID que está na marca e na
> geração nova (apagado). A recusa lista até 10 ("incluído no editor: slide … em chapters/…") e diz o que fazer: a
> mesma inclusão/exclusão no roteiro, ou `--force`, que a PERDE. Marca antiga (sem `estrutura`): a guarda é
> pulada uma vez e a lista passa a ser gravada.

E uma linha no histórico de versões do ROTEIRO.md: "guarda de estrutura do gerador (marca com `estrutura`); bytes do
projeto inalterados, só a marca ganha o campo".

### Pedidos

1. **Plantão:** o texto acima no ROTEIRO.md §11.3 + histórico de versões.
2. **Plantão (opcional):** exportar `STRUCTURE_REFUSAL` no barril `src/screenplay/index.ts`, para o editor classificar
   pela constante em vez do trecho da mensagem (hoje: regex em `dev/screenplay-route.ts`, coberto pelo teste (f)).

**Situação (plantão, 29/10/2026):** os dois FEITOS — §11.3 e a linha "v0.4 + guarda de estrutura e PE16" do histórico
no ROTEIRO.md; `STRUCTURE_REFUSAL` exportado no barril e usado pela rota do editor (`m.includes(STRUCTURE_REFUSAL)`).

### Limites conhecidos

- Só arquivos de SEÇÃO (slides e objetos). Objetos do slide-base/layout no `project.json` e seções inteiras criadas no
  editor fora da marca não entram (o pedido era slides e objetos por seção).
- Com patches iguais, a mudança de estrutura cai na recusa de antes ("mudou: …"), sem a lista de IDs.

### Portão

`npm run gate -- cli --paths packages/cli/src/screenplay packages/cli/test/roteiro-estrutura.test.ts
packages/cli/CONTRACT.md`: typecheck + 41 arquivos / 372 testes verdes (1 pulado) + prettier. Editor (`npm run gate -- editor
--paths packages/editor/src/screenplay packages/editor/dev/screenplay-route.ts packages/editor/test/screenplay-route.test.ts`):
typecheck verde; 2.755 de 2.757 testes verdes — os 2 vermelhos (`deploy-app` e `selection-pane`, fora dos meus caminhos)
foram por TEMPO com a máquina carregada e passaram sozinhos (28/28); prettier verde.

## PE24 — publicação de projeto GERADO com patches próprios (pedido do jogo de teste, lote B; 29/10/2026) — FEITA

Problema: um projeto gerado pelo `vnbobo roteiro` com um patch próprio em `patches/` (fora o `patches/editor.json`)
saía do `verify` com `publish.blocked` ("N patch(es) em patches/ e nenhum import/report.json válido…") e o `build`
recusava ("reimporte…") — mas quem reaplica os patches de um projeto gerado é o gerador, em toda geração (ROTEIRO §11.3).

### Feito

- `src/screenplay/patch-status.ts` (NOVO, módulo folha — só `node:` e tipos; o `config.ts` o importa sem puxar o
  gerador): `generatedPatchStatuses` (a situação de cada patch OBRIGATÓRIO na geração, com o SHA-256 do patch —
  `JSON.stringify` do objeto validado por `loadPatchDir`), `readPatchStatuses`, `checkGeneratedPatches` (a conferência
  de publicação) e `regenerateHint`.
- Marca (`mark.ts`): campo opcional `situacaoPatches` (logo depois de `patches`): `[{ arquivo, id, sha, status,
  detalhe? }]`, na ordem dos arquivos e das listas, com o vocabulário dos importados (`applied`/`lost`/`skipped`).
  **Só existe com patch obrigatório** — projeto sem patches ou só com `patches/editor.json`: marca com os mesmos bytes
  de antes. `readMark` valida o campo (inválido = ausente).
- Gerador (`generate.ts`): `reapplyPatches` devolve também a pasta lida e os IDs dos patches de seções mantidas pelo
  escopo; a marca recebe a situação. Patch mantido pelo escopo (`--cenas`/`--capitulos`) herda a situação da marca
  anterior quando é o MESMO patch (mesmo SHA-256); senão fica `skipped` ("na seção mantida pelo escopo… gere o projeto
  inteiro"). Patch obrigatório que não aplicou: a geração continua (como já fazia) e AVISA: "Aviso: N patch(es) de
  patches/ NÃO aplicado(s) — a publicação (build/verify) fica bloqueada até corrigir e gerar de novo:" + uma linha por
  patch (`id: PERDIDO — alvo inexistente`).
- Publicação (`config.ts`, `checkPublishable`): pasta com a marca do gerador e SEM marcador de importação → os patches
  são os da pasta (`<dir>/patches`) e a conferência é `checkGeneratedPatches`: cada patch obrigatório de agora tem de
  estar na marca com o mesmo SHA-256 (novo/alterado depois da geração → bloqueio "N de M patch(es) de patches/ mudaram
  depois da última geração do roteiro: ainda não estão no projeto" + `gere de novo: vnbobo roteiro <pasta-do-roteiro>
  --dir <pasta>`) E `applied` (senão "N de M patch(es) obrigatório(s) NÃO aplicado(s) na última geração do roteiro…" com
  o motivo de cada um e "corrija patches/*.json (alvo, test) e gere de novo: …"). Marca anterior ao PE24 (sem o campo):
  "sem registro na marca" → gere de novo (uma vez). Marca ilegível com patches → bloqueia ("gere de novo"). Os
  importados (com `.vnbobo-import.json` ou sem a marca do gerador) seguem o caminho de antes, sem mudança.
- Decisão (com o motivo): a conferência é **por patch** (SHA-256 de cada obrigatório), não pelo digest inteiro de
  `patches/` — equivalente para os obrigatórios, mas o `patches/editor.json` mudar (o editor grava a cada Salvar) não
  bloqueia a publicação: as correções do editor já estão nas seções e nunca bloqueiam (F7 B1). O digest da marca
  (`patches`) continua o mesmo e a regeneração o usa como antes.

### Medido (29/10/2026, máquina carregada; repro SINTÉTICO: 1 capítulo, 1 cena de narração, `patches/x.json` com
`set /title`)

- Antes: `verify --json` → `publish.blocked: true` ("…nenhum import/report.json…"); `build` recusa ("reimporte").
- Depois (a): gerar de novo → marca com `situacaoPatches: [{ x.json, titulo, applied }]`; `verify` →
  `{"blocked":false,"blockers":[]}`; `build --dir p --out s` → código 0.
- (b) patch editado depois → `verify` bloqueia ("titulo (patches/x.json): alterado depois da última geração do
  roteiro", "gere de novo: vnbobo roteiro <pasta-do-roteiro> --dir …"); `build` recusa com o mesmo texto (sem
  "reimporte"); gerar de novo libera.
- (c) patch com alvo de slide inexistente → a geração avisa ("sumido: PERDIDO — alvo inexistente") e a publicação
  bloqueia ("1 de 2 patch(es) obrigatório(s) NÃO aplicado(s)…", detalhe "sumido (patches/x.json): PERDIDO — alvo
  inexistente").
- (e) sem patches: chaves da marca = as de antes (`formato, gerador, roteiro, arquivos, patches, vinculados,
  estrutura`) e a 2ª geração dá os mesmos bytes do projeto (snapshot igual); só com `patches/editor.json`: sem o campo.
- Custo: um `JSON.stringify` + SHA-256 por patch na geração e na conferência (desprezível; a geração do repro: 0,3 s).

### Testes

`test/roteiro-publicar-patches.test.ts` (NOVO, 5 testes, roteiro sintético numa pasta temporária): (a), (b), (c), (e) e
marca antiga/ilegível. (d) — os importados — pelos testes existentes do pacote (portão abaixo).

### Texto para o ROTEIRO.md §11.3 (Pedido ao plantão — não editei o ROTEIRO.md)

Acrescentar ao fim do §11.3:

> **Publicação de um projeto gerado com patches próprios** (PE24): além do `patches/editor.json`, o gerador reaplica
> os outros `patches/*.json` da pasta em toda geração e registra na marca (`situacaoPatches`) a situação de cada um
> (`applied`/`lost`/`skipped`, o vocabulário da importação) com o SHA-256 do patch. O `vnbobo verify`/`build` (e a
> publicação do editor, que usa a mesma conferência) aceitam quando cada um desses patches é o da marca e está
> aplicado; patch novo ou alterado depois da geração bloqueia com "gere de novo: vnbobo roteiro …", e patch que não
> aplicou (alvo inexistente, `test` que falhou) é avisado na geração e bloqueia a publicação com o motivo. O
> `patches/editor.json` nunca bloqueia (as correções do editor já estão nas seções).

E no §11.2, na linha da marca: "…e, com patch próprio em `patches/` (PE24), `situacaoPatches`". Histórico de versões:
"PE24 — a marca ganha `situacaoPatches` só quando há patch próprio em `patches/`; os bytes e os IDs do projeto não
mudam; projeto sem patch (ou só com `patches/editor.json`): marca igual".

### Pedidos

1. **Plantão:** o texto acima no ROTEIRO.md §11.2/§11.3 + histórico de versões.
2. **Dono do editor (`packages/editor/dev/publish-route.ts`, `friendlyBlocker`, ramo `b.kind === 'patches'`, ~linha
   624):** o editor HERDA o bloqueio (publica pelo `build` → `checkPublishable`), mas o texto amigável fala só de
   importação: a regex `^([\d.]+) de ([\d.]+) patch` casa as duas mensagens novas e diz "…entram quando o jogo for
   importado de novo". Pedido: quando o motivo tiver "última geração do roteiro", dizer "…entram quando o projeto for
   gerado de novo a partir do roteiro (Arquivo › Atualizar do roteiro)". Contorno até lá: os "Detalhes técnicos" já
   trazem o texto certo da CLI.

### Limites conhecidos

- A pasta do roteiro não está na marca: a dica diz `vnbobo roteiro <pasta-do-roteiro> --dir <pasta>`.
- Um projeto gerado ANTES do PE24 com patch próprio precisa de uma geração para ganhar o registro (bloqueia até lá,
  com "sem registro na marca… gere de novo").

### Portão (29/10/2026)

`npm run gate -- cli --paths packages/cli/src/config.ts packages/cli/src/screenplay packages/cli/test/roteiro-publicar-patches.test.ts`:
typecheck verde; 42 arquivos / 377 testes verdes (1 pulado) — inclui os dos importados (d), sem mudança; prettier
verde nos arquivos de código. O `CONTRACT.md` não passa pelo prettier (o lint não cobre `.md`; não formatei o arquivo
inteiro). `roteiro-publicar-patches.test.ts` sozinho: 5/5 em 10 s.

### Resposta do plantão (29/10/2026)

1. **ATENDIDO:** ROTEIRO.md §11.2 (`situacaoPatches` na marca), §11.3 ("Publicação de um projeto gerado com patches
   próprios") e o histórico v0.5.
2. **ATENDIDO:** `packages/editor/dev/publish-route.ts` `friendlyBlocker`, ramo `patches`: com "geração do roteiro"
   (ou a marca ilegível, "foram aplicados na geração") diz "…entram quando o projeto for gerado de novo a partir do
   roteiro (Arquivo › Atualizar do roteiro)" — nunca "importado de novo". Teste em `publish-route.test.ts`.

### Fechamento do plantão PE47–PE50 (31/10/2026)

- `src/commands/export.ts#looseLine` passa a usar `mediaPacksLooseLine` do barril do `@vnbobo/deploy` (uma cópia só do
  texto "Imagens soltas: N (X) — motivo: n"); a forma lida de `driverData.mediaPacks` continua a mesma.

## OFFLINE — PE51 (o resumo do `vnbobo export --zip|--itch` e o `retained.json`; 31/10/2026)

- `src/commands/export.ts`: depois do resumo do plano, a linha `game/retained.json: vazio (nenhum pedaço retido)`
  (`RETAINED_EMPTY_LINE`); o `game/retained.json` sai de "Fica fora do envio:" (o `@vnbobo/deploy` já não o põe no
  `summary.excluded` dos pacotes locais). O `vnbobo deploy` (alvos de hospedagem) e o `cli/src/commands/deploy.ts`:
  iguais.
- Testes: `test/pe51-export-summary.test.ts` (zip e itch: a linha nova, nenhum caminho dito "fora" está no zip; o
  resumo do deploy igual). Ajuste DECLARADO: `test/export-f7.test.ts` ("sem os pedaços RETIDOS…") esperava o
  `retained.json` em "Fica fora do envio" — agora espera o pedaço retido lá, o `retained.json` fora dela e a linha nova.
- Detalhes do PE53 (offline e pacotes) em `packages/deploy/CONTRACT.md`, seção "OFFLINE — PE53 e PE51".
