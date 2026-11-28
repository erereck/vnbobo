# Plano da F7 — publicação com 1 clique e extras, tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes da F7. Mesma linha do `docs/PLANO_F0.md`, do `docs/PLANO_F4.md` e do `docs/PLANO_F5.md`:
> cada tarefa tem DONO (caminhos que só ela edita), dependências, critérios de pronto MEDIDOS e testes esperados. Leia
> antes de qualquer tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#1, #2, **#6**, #11, **#12**, #15, **#18e**, **#19**, #20),
> `docs/ARQUITETURA.md` (§5, §7, §11 #13), `docs/FORMATO.md` (§4, §6.1, §11, **§12**), `docs/EDITOR.md` (§0, §8, §8.4,
> §8.8, §9), `docs/PLANO_F4.md` §1 (as regras do editor valem aqui), **`docs/F7_DESENHO.md`** (o desenho concreto:
> protocolos, arquivos, segurança, modelo de ameaça — normativo para as tarefas desta fase), o **`docs/PLANO_F6.md` §3**
> (a F6 roda ao mesmo tempo: arquivos em comum em §2.1 abaixo) e o `CONTRACT.md` do pacote em que vai trabalhar (a SUA
> seção). Origem na análise (privada): `local/analise/analise-engine-vn.md` §4.8 (publicação), §4.10, §4.11 e §6 (F7
> = "importar .pptm dentro do editor, publicar com 1 clique (com token seu), itch.io, artes melhores, ferramentas de
> imagem"); `local/analise/fase2/critica_lacunas_designs_juizes.md` §6 (as artes do PowerPoint de artes do SUB).
>
> **Revisado em 17/10/2026** (W10) depois de duas revisões adversariais (segurança e viabilidade): cofre por
> `-EncodedCommand` (o desenho anterior VAZAVA o token — medido), servidor local que nega por padrão, chave de assinatura
> só do Erick e fora do repositório, histórico do repositório só com a versão atual, `publish.json` tratado como dado não
> confiável, retenção ancorada na versão PUBLICADA, go/no-go do Worker com o SUB inteiro, troca de artes só depois de
> "Concluir migração", arquivos em comum com a F6. O que foi aceito, adaptado ou recusado está em §6.1.
>
> **FECHADA em 22/10/2026 (W15) no que é automatizável** — §0, "FECHAMENTO da F7"; o que falta é MANUAL, do Erick
> (`docs/TESTE_COM_PESSOAS.md` §10).
>
> **W16 (22–23/10/2026) — as pendências pós-F7 com dono FEITAS** (`docs/CONTRATO_MUDANCAS.md`, "W16 — fechamento"): o
> começo do Publicar responde no clique (o "~4 s sem responder"), a cópia da engine pública PRONTA (item 8 do
> `npm run publicar-engine` verde na cópia), `@novelo/assets/notices` (os avisos de licença sem caminho relativo nem
> ciclo), o `startEditor` com o player em dia, `start.have` e o I2 7, a `origin` do catálogo fora do `project.json`
> publicado e a entrada `@novelo/deploy/browser`.

Critério da fase (ROADMAP): **abrir → editar → publicar → mandar o link.** Medido em dois roteiros (AC1): (a) o Erick
abre o SUB no editor e publica no GitHub Pages com 1 clique (+ a confirmação) e manda o link; (b) o amigo do JANTAR
importa um `.pptm` novo pelo editor PORTÁTIL, edita e publica num `.zip`. A parte automatizável roda contra
hospedagens FALSAS locais; o push de verdade, com o token do Erick, e o PC do amigo são MANUAIS (nenhum agente usa token
real nem publica nada de verdade — regra 2).

## 0. Estado de partida (arquiteto da F7, W10, 17/10/2026 — medido nesta data)

A F7 parte do que a F4 (E02, E12, E13) e a W7/W8 deixaram. Medido em 17/10 nesta máquina (12 núcleos, 15,7 GB, com a
trilha da F5 rodando ao mesmo tempo — os tempos são de máquina COMPARTILHADA e variam ~10 % entre rodadas):

| O que existe | Situação medida | Fonte |
|---|---|---|
| **Publicar** do editor | o MESMO build da CLI (`buildSite`) pela rota `dev/publish-route.ts`, progresso em NDJSON, sites em `local/dist/<id>` (repositório) ou `Documentos\Novelo - publicados\<id>` (pacote) — UMA pasta de saída por jogo, usada pelo Publicar, pelo "Testar no navegador" e pelo .zip; **Exportar .zip** (SUB 159,7 MB em 2,9 s na W7), **Colocar na internet** (passo a passo de 4 hospedagens com os limites conferidos — `src/publish/limits.ts`) | PLANO_F4 §0 (E13), `dev/publish-route.ts` |
| Kit de publicação no site | `.nojekyll`, `.github/workflows/deploy.yml` (Pages por Actions), `vercel.json`, `_headers` (só `Cache-Control`), `PUBLICAR.md`; `CNAME` e `.git` preservados entre builds; caminhos RELATIVOS (`base: './'`) | `cli/src/commands/build.ts` (passo 9) |
| O que o site publicado revela | `game/project.json` leva `import.sources[].file` = nome do arquivo ORIGINAL de cada capítulo + tamanho + `import.profile` (SUB 4 fontes, JANTAR 1, Salve 1 — o do Salve com 65 caracteres); os assets já saem sem `originalName`/`origin`; nenhum caminho de usuário nos 3 sites; **sem `noindex`** (o site sai indexável) | `local/dist/*/game/project.json`, `index.html` (revisão de 17/10) |
| Endereço do site | **não é lembrado**: `--site-url`/`NOVELO_SITE_URL`/`CNAME`; o Publicar do editor não sabe o endereço e o link do WhatsApp sai sem imagem (COMO_USAR §3.5) | CONTRATO_MUDANCAS "Pedidos da W7", GUIDE (5) |
| Sites construídos | **SUB 962 arquivos / 133,9 MiB** (682 `.webp`, 120 `.woff2`, 65 `.json`, 56 `.m4a`, 20 licenças `.txt`; 58 pedaços de seção; **866 binários**); **JANTAR 531 / 26,0 MiB** (488 binários); **Salve 173 / 11,7 MiB** (131 binários). Maior pedaço do SUB 852.128 B (80.951 B em deflate 6); `build.json` 90.972 B; `project.json` 215.659 B | contado em `local/dist/*` (scratchpad `gitpack-measure.ts`) |
| Pedaços de seção | nome FIXO (`<seção>.<n>.json`): quem está jogando durante uma republicação pode baixar um pedaço novo com o `build.json` velho na memória; o cache `novelo-game-data` do service worker (NetworkFirst, sem expiração) acumula os pedaços; a recuperação de versão (404 → reler) e os nomes por hash estão ADIADOS desde a F0 | FORMATO §12, ARQUITETURA §12 #5, `player/src/offline.ts`, `sw.js` |
| `index.html` aberto por `file://` | o player é `<script type="module" crossorigin>`: o Edge BLOQUEIA módulo em `file://` (origem null) — tela branca; uma mensagem só funciona no HTML, não no código do player | sonda no Edge (revisão de 17/10) |
| Servidor do editor | rotas numa lista FIXA (`publish-route.ts`, `preview-route.ts`); o despachante só PASSA `trusted: isTrustedWrite(req)` e cada rota confere por conta própria; o `catch` genérico registra `err.message` sem redação; `isTrustedWrite` aceita cliente local sem `Origin`/`Sec-Fetch-Site` que mande `X-Novelo-Editor: 1` (não é navegador) | `dev/project-server.ts` (l. 180–192, 224–228, 523–528, 589–590) |
| **Jogar no Celular** | QR da rede local com token, só enquanto a janela está aberta, edição sem gravar em < 1 s; não sabe do site publicado; o lado do celular é só leitura | EDITOR §9, `dev/preview-route.ts` |
| **Pacote portátil** | zip **57,7 MB** (136,3 MB descompactado, 534 arquivos): `node.exe` 39,5 MB no zip (103,2 MB solto — **68 % do zip**), `app/node_modules` 16,1 MiB (`sharp` 8,1 + fontes 7,8), **`app/` ≈ 1,25 MiB no zip** (editor 0,88 + player 0,17 + chunks 0,15); layout `Novelo/{node,app}`; porta 5177 com até 10 tentativas (`LAUNCHER_PORT`, `PORT_TRIES`); 1ª abertura passa por "Desbloquear"/SmartScreen | `local/dist/novelo-editor/Novelo-portatil.zip` (listado), `launcher/server.ts`, COMO_USAR §4 |
| Bundles | editor: 1 JS de **2,9 MB (860 KB gzip)** + Worker do Verificar 66 KB (22 KB gzip); player: **545 KB (161 KB gzip)** | `packages/{editor,player}/dist` |
| **Importador** | só Node. Bloqueios para um Worker: `import.ts` (`fs`/`path`: pasta `Data/`, gravação), `media/media.ts` (`createHash` síncrono), `pkg/zip.ts` (`fileByteSource`), e `context.ts` (`ImportOptions`, `AssetRegistry.bytesOf` — arquivo do arquiteto, CLAUDE.md #6); `bufferByteSource` já existe; `saxes`, `fflate`, `cfb` servem no navegador. **Bundle de navegador** (com `node:*` de fora): **727 KB / 170 KB gzip** (inclui os 3 perfis, 53 KB). Os patches de projeto são aplicados ANTES de `draft.project.assets = registro` (~l. 991 × ~l. 1001): uma entrada de asset posta por patch some, e o `writeProject` lança para asset sem bytes do registro | `packages/importer/CONTRACT.md`, `src/import.ts`, bundle no scratchpad |
| Importar (Node, sem gravar, dados reais, 17/10) | **SUB inteiro (menu + 3 capítulos + `Data/`): 27,9 s** (importar 26,6 s + verificar 1,2 s), 2.473 slides, 786 assets / 570,7 MiB, pico de RSS amostrado 511 MiB, **`maxRSS` 606 MiB**, heap 354 MiB; **ep2 (293 MB, 1.125 slides, 463 assets / 345,9 MiB) 10,6–11,6 s de importação** (12,5 s com o verificar numa rodada), `maxRSS` 412 MiB; JANTAR (170 MB, 1.042 slides) 5,2–6,2 s / 257–261 MiB; ep3 (47 MB) 1,7 s / 282 MiB. Gravando, o registro GUARDA os bytes de mídia até o fim (~600 MB no SUB inteiro) | scratchpad `measure-import.ts`, `measure-full.ts` (revisão); CONTRACT do importador ("Pendências") |
| SHA-256 | JS puro ~107 MiB/s (64 MiB em 587–608 ms) × `node:crypto` 54–59 ms: em JS puro seriam +3,2 s no ep2 e +5,3 s no SUB inteiro | scratchpad `sha-bench.mjs` (revisão) |
| Perfis de regras | `subteste.json` (41 KB) e `salve.json` (7,7 KB) **embutidos no repositório**; `generic.json` (3,9 KB) é o do JANTAR e dos jogos novos. **8 arquivos de teste fora dos `*-real` CARREGAM os perfis dos jogos** (`core-import`, `core-shapes`, `infra`, `logic-actions`, `logic-modules`, `logic-rules`, `roles` e o `io-reimport` do editor; mais `test/support/context.ts`) e a CLI os usa em `config.ts`. **Os NOMES do perfil vão além dos perfis**: dos 70 nomes de macro/forma/variável do `subteste.json`, 59 aparecem fora de `profiles/`; 48 distintivos em ~46 arquivos versionados (`modules/src/{battle,bird,deck,maze,shop}/**`, `format/src/game-functions.ts`, `importer/src/actions/{macros,maze,params}.ts`, testes de runtime/modules/format, 9 docs); 50 arquivos de teste fora dos `*-real` citam algum. Os 2 commits do repositório JÁ contêm os dois perfis | `importer/src/profiles/`, `git ls-files` (contagens da revisão, sem imprimir nomes) |
| Outros vazamentos medidos | nomes de arquivo dos originais (`local/games.json`) em 4 arquivos versionados (`docs/FORMATO.md`, `format/src/types/{project,slide}.ts`, `importer/src/pkg/package.ts`); o nome do PowerPoint de artes do SUB em DECISOES e ROADMAP; 1 AssetId real (dos 1.327 de `local/projects`) em `editor/src/doc/commands/assets.ts` | revisão de 17/10 |
| **Cofre (DPAPI) — sonda** | `powershell.exe … -Command -` com o segredo na entrada: a PowerShell EXECUTA a linha do segredo como comando — o token sai INTEIRO no stderr e o cofre cifra vazio. `-EncodedCommand <script>` + segredo SÓ como dado na entrada: funciona, blob DPAPI de 588–780 hex sem o texto, ida e volta exata, **~0,7 s por chamada**; cabeçalho fixo `01000000d08c9ddf0115d1118c7a00c04fc297eb`; a PowerShell 5.1 escreve CLIXML de progresso no stderr | sondas `dpapi-probe*.mjs` (revisão, valor sintético) |
| Imagens no editor | Cortar (E05), Alterar Imagem…, Cor (Recolorir, Definir Cor Transparente), Correções, Transparência, Redefinir — todos gravam `colorOps` (assadas no build); **Remover Plano de Fundo** é botão planejado (`picture.removeBackground`, "F7"); numa PASTA do computador as cores ficam "aproximadas" (pendência do E08); num projeto "em migração", asset novo é mudança ESTRUTURAL (`io/migration.ts`: o Salvar pede **Concluir migração**) | EDITOR §3.2, §8.4, `commands-ui/builtin.ts`, `io/migration.ts` |
| Remover fundo — sonda | Edge, Worker, 2500×2496: Lab 707 ms + preenchimento da borda 238 ms + PNG 131 ms ≈ 1,1 s ANTES da morfologia e da borda suave | scratchpad (revisão) |
| PowerPoint de artes do SUB | 105 partes de mídia, 47,8 MB: 91 raster + 13 SVG; **10 originais maiores das artes de batalha do ep1** (dHash 0–5, proporção ±3 %; fundos de 2500×2496 usados a 508–1628 px, inimigos 476×1000 × 159×334 etc.), fundos com SVG; 4 imagens MENORES que as atuais; ~32 sem par | crítica fase 2 §6 |

**Limites externos conferidos em 17/10/2026** (mudam com o tempo — cada tarefa confere de novo e grava a data):

| Hospedagem | Limite que muda o desenho | Fonte |
|---|---|---|
| GitHub (API REST) | **80 requisições que criam conteúdo por minuto e 500 por hora** (limite secundário); 5.000 requisições/hora com token pessoal | docs.github.com, "Rate limits for the REST API" |
| GitHub (token fine-grained) | `git/blobs`, `git/trees`, `git/commits`: **Contents: write**; atualizar ref: Contents ou Workflows; criar/alterar o site do Pages (`POST`/`PUT …/pages`): aparece sob **Pages: write** E sob Administration: write, ambos com "Additional permissions ✓" — a página diz que o ✓ pode ser "mais de uma" OU "qualquer uma de um conjunto": **a permissão mínima NÃO está confirmada** (D1 trata o 403; AC1 (d) confere à mão); criar repositório: Administration OU Repository creation; ler o build do Pages: Pages: read. Formulário do token PREENCHÍVEL por URL (2025), mas a escolha do repositório não | docs.github.com ("Permissions required for fine-grained PATs"; "REST API — Pages"); github.blog changelog 26/08/2025 |
| GitHub Pages | site ≤ 1 GB; implantação estoura em 10 min; banda 100 GB/mês (suave); **10 builds/hora (suave) no modo "a partir de branch"**; repositório recomendado ≤ 1 GB | docs.github.com, "GitHub Pages limits" |
| GitHub Pages (plano) | Pages grátis só em repositório PÚBLICO (privado exige plano pago — e o SITE continua público para quem tiver o link) | docs.github.com, "About GitHub Pages"; COMO_USAR §3.2 |
| Cloudflare | Pages: 20.000 arquivos (wrangler) / **1.000 arrastando**, 25 MiB por arquivo; o "Direct Upload" do Pages só é documentado pelo `wrangler`. **Workers com arquivos estáticos**: protocolo de envio direto DOCUMENTADO (manifesto caminho → hash de 32 hex + tamanho; a resposta diz só o que FALTA); todos os exemplos levam `main_module`; "arquivos recém-enviados sem mudança são omitidos" (não é permanente); `keep_assets: true` existe | developers.cloudflare.com (Pages limits, Direct Upload, Workers static assets direct upload) |
| Vercel (Hobby) | **arquivos enviados ≤ 100 MB por implantação** (o SUB, 134 MiB, NÃO cabe), 15.000 arquivos, 100 implantações/dia, 5.000 envios de arquivo/dia; envio por SHA-1 (só o que falta); o token vale para a CONTA inteira | vercel.com/docs/limits, REST `POST /v13/deployments` |
| itch.io (HTML5) | zip com **≤ 1.000 arquivos**, **≤ 500 MB** descompactado, **≤ 200 MB por arquivo**, caminho ≤ 240 caracteres, nomes com maiúsculas distintas, `index.html` na raiz; envio automático só pelo `butler` (programa à parte) | itch.io/docs/creators/html5 |

### FECHAMENTO da F7 (W15, arquiteto da F7 de plantão, 22/10/2026) — FEITA no que é automatizável

**Todas as tarefas FEITAS** (tabela do §2): o S0 (W11); a onda 1 — D1, B1 (marcos 1 e 2), R1, I1, U1, M1, L1, A1 e a I2
antecipada (W11–W13, 18/10) —; a onda 2 — D2 (W13, 19/10); os ganchos na F6 (W14, G1–G16 — todos aplicados, o último na
W15); o fechamento das pendências (W15: T1 formato/runtime/player/CLI, T2 editor/deploy/importador, a limpeza de
privacidade) e a **AC1** com 3 revisões independentes (segurança, privacidade, produto: 1 major + 13 minors) e a
correção final. O que a AC1 provou no Edge, contra hospedagens FALSAS (nenhum token real, nada publicado de verdade):
(a) o SUB corrigido e publicado no GitHub com **2 cliques** do Publicar ao envio, 3 rodadas seguidas (27/27 ×3; "No ar
✓" em 38–44 s; o 2º envio com 33 KB e o repositório com 1 commit; canário 0 em 12 lugares); (b) o amigo com o pacote
portátil extraído num PC sem Node importando o `.pptx` sintético e o JANTAR original (sha256 igual), editando uma fala
e publicando num `.zip` jogado do começo ao fim no Android emulado e no quadro do itch.io (30/30); (c) E14, V08, L11 e
os 10 roteiros da W7 verdes; (d) as escritas "de fora" no servidor do pacote = 403, originais só leitura no navegador,
o atualizador verde (parte `app` 2,47 MB ≤ 2,5). Números: "AC1" (abaixo) e `docs/CONTRATO_MUDANCAS.md`, "W15 — AC1".

O plantão do fechamento:

- **Saída das guardas da F7**: a F7 **não criou guarda de campo** — o que ela pôs no formato (G4 `projectSha256`, G13
  `derivedFrom`, `clrChange.tolerance`, `left`/`slice`, os avisos do nome dos módulos de script) é aditivo, opcional e
  aceito por padrão desde que entrou; `ENGINE_ACCEPT` continua `{ f5, f6 }`. A guarda do SERVIDOR do editor (nega por
  padrão — regra 12) é de segurança, não de campo: FICA (contrato `editor/test/f7-server-guard.test.ts`). Teste NOVO
  `format/test/f7-close.test.ts` (8): a constante e as listas das guardas sem nada da F7; a fixture `minimal` com todo
  campo da F7 aceita igual sem opção, com `ENGINE_ACCEPT` e com F5 e F6 recusadas (o importador nos patches e a CLI com
  a recusa leem um projeto da F7); o manifesto sem opção de guarda; o `PENDING` das duas varreduras (`f6-close`,
  `editor/test/f6-guard-sweep`) VAZIO; nenhuma guarda de campo da F7 no código de produção.
- **Pedidos que eram do arquiteto**: APLICADOS — a entrada da F7 no `CHANGELOG.md`; o projeto opt-in `importer-e2e`
  (o `e2e-worker-real` saiu do projeto `importer`); o ambiente MÍNIMO do ffmpeg (B1 5: `ffmpegEnv` no
  `assets/src/audio.ts`). ADIADOS com motivo — `@novelo/privacy/notices` (o subcaminho pediria o `@novelo/privacy` no
  player e fecharia o ciclo player → privacy → cli → player; o certo é um pacote de build sem dependência da engine, na
  próxima abertura das configs; o import relativo funciona e está testado); o "~4 s sem responder" no começo do
  Publicar de projeto grande (dono do editor, próxima fase; já conhecido no TESTE_COM_PESSOAS §10.9); a montagem da cópia
  da engine pública (item 8 do `npm run publicar-engine`: o `fflate` por CÓPIA e o `build-scripts-edge` — dono da
  exportação, antes de o Erick publicar a engine); o `startEditor` com o player em dia (L11 4: pede rodar E12/E14/V08 de
  novo); `start.have` e o I2 7 (otimizações do Worker de importação); tirar a `origin` das faixas/tabelas/variáveis do
  `project.json` publicado (muda a linha de base dos 3 sites; a varredura já dá 0); a entrada `@novelo/deploy/browser`
  (sem consumidor). PERGUNTAS ao Erick (padrão até a resposta): as regras da F7 no `CLAUDE.md`/`DIRECAO.md`; o ⌫ como
  padrão dos teclados novos (fica C); as 15 do §5 (todas com o padrão). Tabela: `docs/CONTRATO_MUDANCAS.md`, "Pedidos
  da W15 — fechamento da F7".
- **Guia conferido na interface REAL do pacote portátil** (o zip extraído, o servidor do próprio pacote, `NOVELO_TEST=1`,
  cópia da fixture sintética): sonda de 54 conferências, **54/54** — Publicar ▾ (os 6 destinos e as Contas), o Publicar
  sem destino ("Site gerado", Abrir pasta, Testar no navegador, Exportar .zip, Colocar na internet, Mudar destino ▾ › os
  passos do GitHub), Arquivo › Abrir › Importar do PowerPoint… (Escolher pasta do jogo…/Escolher arquivos…, perfil,
  Onde salvar, Importar), Arquivo › Contas de publicação, Opções › Atualizações ("não se atualiza sozinho" no pacote
  sem atualizador), o botão direito na imagem (Remover Plano de Fundo, Cor Transparente…, Trocar por versões
  melhores…), Formato da Imagem › Ajustar, a janela do Remover Plano de Fundo, a da troca (Pasta de imagens…/Arquivo do
  PowerPoint…) e a Pesquisar comandos; 0 erro de console/HTTP. `docs/COMO_USAR.md` ajustado onde a interface dizia mais
  (§2.12–2.14, §4.1, §4.2, §4.4).
- **Pacote portátil remontado** com o guia final (`npm run portatil`, 22/10 09h21): `local/dist/novelo-editor/
  Novelo-portatil.zip`, **56,3 MB, 603 arquivos**, sha256 `b02af82d…`; em relação ao da AC1 (`574331a2…`, guardado em
  `local/.cache/w15/CLOSE/`) só mudaram o servidor (o ambiente do ffmpeg) e o `COMO_USAR.txt`; varredura de privacidade
  classe A bloqueando 0 (B 239); parte `app` da atualização 2.474.428 B (≤ 2,5 MB); a mesma sonda no pacote novo: 54/54.
- **Portão GLOBAL**: **VERDE, 0 vermelho** (22/10, 09h25–09h51): `npm run typecheck` 27 configurações; `npm test` 437
  arquivos + 3 pulados / 6.006 testes (+21 pulados, 2 `todo`); `npm run lint` ok. Portões das tarefas: `format` (19 / 472),
  `assets` (10 / 80), `importer` (27 + 1 pulado / 464 + 8 pulados). Originais: 147 arquivos com sha256 + data iguais
  no começo e no fim. Registro e o incidente desta rodada (uma exportação da engine disparada sem querer e parada em
  ~4 min, sem dano): `docs/CONTRATO_MUDANCAS.md`, "W15 — fechamento da F7".

**Fica ABERTO (MANUAL, com o Erick — `docs/TESTE_COM_PESSOAS.md` §10):** criar o repositório e o token pelos botões
(conferir se Contents + Pages bastam), publicar o SUB de verdade e abrir o link num Android, `edge://settings/passwords`
e Win+V, o cofre noutra conta do Windows, a chave de assinatura (`--init-key` + reserva offline) e o 1º zip com o
atualizador para o amigo, que importa um `.pptm` dele e publica num `.zip`. **Nenhum save, perfil ou versão do formato
mudou** (`novelo/1`, `SAVE_FORMAT_VERSION` 1, `PROFILE_FORMAT_VERSION` igual).

### Lista de entrada (pedidos ADIADOS para a F7 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W6/W7/W8")

| Origem | Pedido | Vai para |
|---|---|---|
| GUIDE (5) | o build lembrar o `--site-url` (campo "Endereço do site") | **B1** (`publish.json`) + **D2** |
| GUIDE (5) | comando de zip para jogos grandes | **B1** (`novelo export --zip/--itch`, marco 2) |
| GUIDE (5) | mensagem no `index.html` aberto por `file://` | **R1** (bloco ESTÁTICO no `player/index.html`, pedido à L04 da F6 enquanto ela estiver aberta — §2.1) |
| W8 (verificação do áudio, minor 2) | aviso "convertendo músicas (só na 1ª vez)" no Publicar | **D2** |
| E13 (3) | `BuildOptions.danglingRefs: 'warning'` e `checkPublishable` reconhecer `patches/editor.json` (hoje: pasta-sombra de links) | **B1** (+ D2 tira o contorno) |
| E12 (4), editor (6) | `novelo preview --host` com token/SSE na CLI | **ADIADO de novo** (sem consumidor: o QR do editor e o do site publicado — D2 — cobrem) |
| E08 (1c) | assar `colorOps` exatas na PASTA do computador (`io/assets.ts`) | **M1** (arquivo novo dela + 1 chamada pedida à L01 — §2.1) |
| ARQUITETURA §11 #13, T06 (3) | leitores ZIP/XML num lugar comum "quando o editor importar no navegador" | **I1** — decidido: SEM pacote novo; o importador ganha a entrada pura `./core` (§6) |
| importador ("Pendências") | gravação em FLUXO dos bytes de mídia | **I1** (com `context.ts` CEDIDO — §3) |
| importador (pedido 7 do T03) | podar corpos de texto vazios ("decidir com o editor, F7") | **RECUSADO** na F7: o editor quer as caixas (estilo do PowerPoint); ~5 KB gzip por capítulo; reavaliar só com medida no Android |
| ARQUITETURA §12 #5, T11 (8, 9) | pedaços com hash no nome + recuperação de versão (404 → reler `build.json`) | **B1** (nomes, retenção ancorada na versão publicada) + **R1** (recuperação) |
| DECISOES ("menores") | perfis `subteste`/`salve` para `local/` antes de publicar a engine | **L1** |
| EDITOR §1, §3.2 | Remover Plano de Fundo | **M1** |
| DECISOES #18e | artes melhores do PowerPoint de artes do SUB | **A1** |
| EDITOR §0, PLANO_F4 pergunta 7 | editor sem instalação para todos; atualizar sozinho | **U1** |

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos, fixtures sintéticas, nada de
`npm install`, nada de commit). As do PLANO_F4 §1 valem para TODA tarefa do editor. Específicas da F7:

1. **Desenho normativo em `docs/F7_DESENHO.md`.** Protocolos (rota de publicação em duas fases, `publish.json`, cofre
   de credenciais, push do git, manifesto de atualização, importação no Worker, guardas do servidor, modelo de ameaça)
   estão lá. Mudou o desenho? Pedido ao arquiteto da F7 (com o caso que falha) e siga com um contorno.
2. **Nenhum agente publica de verdade nem usa token real.** Testes e roteiros usam as hospedagens FALSAS de
   `@novelo/deploy/testing` (GitHub REST + `git http-backend` num repositório nu local, Cloudflare, Vercel) e o servidor
   de atualização falso da U1, em `127.0.0.1`. O push no GitHub de verdade é MANUAL, do Erick. Guardas que tornam isso
   automático (não só texto — F7_DESENHO §19): (a) com `VITEST` ou `NOVELO_TEST` definidos, o `CredentialStore` RECUSA
   o cofre real (pasta temporária obrigatória) e o transporte real recusa ser criado (só `127.0.0.1`, por injeção);
   (b) **contrato "sem rede"**: nenhum módulo fora do transporte de `@novelo/deploy` (e do transporte da U1) importa
   `node:http`, `node:https`, `node:net`, `node:tls`, `undici` nem chama o `fetch` global (teste de contrato por
   varredura dos imports); (c) a CLI só abre o cofre com TTY e a resposta digitada — `--yes` exige token por variável e
   nunca abre o cofre; (d) agente nunca clica "Publicar agora" num editor que não foi iniciado em modo de teste (regra
   nova do CLAUDE.md, §7).
3. **Token nunca vaza.** O token fica SÓ no servidor local (nunca volta à página), cifrado pelo Windows (DPAPI, conta do
   usuário) em `%LOCALAPPDATA%\Novelo\credentials\` — nunca no projeto, no site, no `publish.json`, no `editor.json`, em
   log, em mensagem de erro, no NDJSON do progresso, na linha de comando OU no ambiente de um processo filho, na saída de
   um filho que volte crua, em URL, em commit, no IndexedDB, no gerenciador de senhas do navegador. Teste "canário" em
   CADA tarefa que toca rede: um token sintético conhecido passa pelo fluxo inteiro e uma varredura de TODAS as saídas
   (arquivos, logs, respostas HTTP, objetos git, argv, ambiente, stdout e stderr de cada filho — inclusive num caso de
   "script quebrado") acha 0 ocorrências em texto, base64 (as 3 fases), hex e URL-encoding. Todo valor de credencial
   obtido no fluxo (token, `jwt` de sessão, cabeçalho `Basic`) entra no redator na hora.
4. **O editor nunca publica sem confirmação explícita.** Publicar = `plan` (calcula e MOSTRA o que vai acontecer:
   DESTINO — conta e repositório/script/projeto —, endereço, visibilidade, "esconder dos buscadores", arquivos
   novos/alterados/removidos, bytes na rede, aviso de direitos e de histórico) → clique em "Publicar agora" → `commit`
   com o `planId` (uso único, vale 5 min, amarrado ao hash do site e à cabeça remota). Nada de publicar ao Salvar, no
   autosave, por atalho sozinho, por reabrir a janela ou "da última vez"; teste para cada um. A CLI sem TTY e sem
   `--yes` recusa (nunca assume "sim").
5. **Originais continuam SOMENTE LEITURA** (CLAUDE.md #1), inclusive no navegador: o seletor de arquivo abre SÓ para
   leitura (nunca `requestPermission({ mode: 'readwrite' })` num original), a pasta de destino nunca contém o original
   nem a `Data/` (a guarda do `assertOutDirSafe`, também no Worker e no servidor), e os testes com dados reais conferem
   sha256 + data de modificação do original antes = depois.
6. **Um caminho por função.** A importação roda no Worker do navegador (o MESMO núcleo em Node na CLI); a publicação
   roda no servidor local (o MESMO `@novelo/deploy` na CLI e no editor). Plano B só se a medida do marco 1 reprovar
   (I1: um limiar só, sem zona cinzenta; D1), registrado no CONTRACT.
7. **Privacidade**: fixtures sintéticas (`.pptx` gerado por código, imagens geradas, perfis sintéticos); dados reais
   só lendo `local/` com `it.skipIf(!existsSync(...))` e copiados para pasta temporária; nada de `local/` (perfis dos
   jogos, `art-sources.json`) entra em `packages/`, `tools/` ou `docs/`. Chave de assinatura nunca dentro do
   repositório (nem em `local/`). O que é DISTRIBUÍDO (site publicado, bundles, pacote portátil, partes da atualização)
   também passa pela varredura do L1.
8. **Sem dependência nova** (CLAUDE.md #5): git por HTTP inteligente, DPAPI, Ed25519, dHash e remoção de fundo são
   escritos aqui (Node `crypto`/`zlib`, `fflate`, canvas, `crypto.subtle`). Avaliados e não instalados: §6.
9. **Medir** como nas fases anteriores: build de produção, dentro da página (`measureInPage`), p95, mediana de 3, carga
   da máquina registrada, Node e Edge NA MESMA RODADA quando um é a referência do outro; Android = Edge emulado 800×360
   com toques reais (DECISOES #1).
10. **Nomes na interface** (pt-BR, sem jargão e sem número de tarefa): Publicar ▾ (No GitHub Pages / No Cloudflare / Na
    Vercel / Pacote para o itch.io / Arquivo .zip), Contas de publicação, Endereço do site, Esconder dos buscadores,
    Publicar agora, No ar ✓, Importar do PowerPoint…, Reimportar do PowerPoint, Remover Plano de Fundo, Marcar Áreas
    para Manter/Remover, Trocar por versões melhores…, Versão nova do Novelo, Voltar à versão anterior.
11. Portão da tarefa: `npm run gate -- <pacote> --paths <seus caminhos>`; o GLOBAL é do arquiteto de plantão e da AC1.
12. **O servidor local nega por padrão.** Todo pedido que não seja GET/HEAD numa rota do servidor do editor (publicação,
    importação, atualização, e as da F6) passa pela guarda `isTrustedWrite` NO DESPACHANTE, antes de a rota ser chamada
    (403); exceção só declarada na rota e revisada pelo arquiteto. O `log` compartilhado e o `catch` genérico passam pelo
    redator. Ver F7_DESENHO §18 (a guarda de cada pedido).

## 2. Ondas

```
S0 ESQUELETO DO ARQUITETO DA F7 (pacotes novos, tipos, guardas, pontos de extensão) ─┬─► ONDA 1 (em paralelo)
                                                                                     │    D1 PUBLICAÇÃO — NÚCLEO (@novelo/deploy)
                                                                                     │    B1 BUILD E CLI — marco 1 (endereço, pedaços com hash, retenção, noindex)
                                                                                     │    R1 REPUBLICAR SEM MISTURAR VERSÕES (player; ganchos pedidos à F6)
                                                                                     │    I1 IMPORTADOR NO NAVEGADOR (núcleo puro)
                                                                                     │    U1 EDITOR SEM INSTALAR (portátil que se atualiza)
                                                                                     │    M1 FERRAMENTAS DE IMAGEM      L1 PRIVACIDADE E PUBLICAÇÃO DA ENGINE
                                                                                     │
                                                                                     ├─► ONDA 2 (depois das dependências)
                                                                                     │    B1 marco 2 (novelo export/deploy: D1 marcos 1–2)
                                                                                     │    D2 PUBLICAR NO EDITOR (D1 marcos 1–2, B1 marco 1)
                                                                                     │    I2 IMPORTAR NO EDITOR (I1 marco 1)
                                                                                     │    A1 ARTES MELHORES — TROCA EM LOTE (I1 marco 1 para ler .pptx; M1 macia)
                                                                                     │
                                                                                     └─► ONDA 3: AC1 ACEITAÇÃO DA F7 (todas)
(arquiteto da F7 de plantão: pedidos, CONTRATO_MUDANCAS, integração, portão GLOBAL, linha de base dos sites)
```

**Quando começa.** Depois de a F5 fechar (V08). Padrão (pergunta 11): as ondas da F7 rodam EM PARALELO com as da F6,
com as regras de §2.1 para os arquivos em comum (a F7 NÃO é disjunta da F6: a L01, a L02 e a L04 são donas de arquivos
que o S0, o B1, o R1 e a M1 precisam tocar).

**Marcos antecipados** (dependências "macias", como na F4/F5):
- **S0** publica os TIPOS e as assinaturas (stubs com `NotImplementedError`) de `DeployPlan`, `DeployTarget`,
  `PublishFile`, `validatePublishFile`, `CredentialStore` e `redact` em `@novelo/deploy`, e os tipos `AssetSink`,
  `ImportOptions.sink`, `DataDirSource` no `importer/src/context.ts` — ninguém da onda 1 espera outra tarefa para
  compilar.
- **D1 marco 1**: `planDeploy` (puro), cofre de credenciais (`CredentialStore`: Windows DPAPI por `-EncodedCommand` +
  memória) com o redator, transporte com hosts fixos, push git por HTTP inteligente e o alvo **GitHub Pages** verdes
  contra as hospedagens falsas; `@novelo/deploy/testing` publicado (B1 marco 2, D2 e AC1 usam).
- **D1 marco 2**: alvos Cloudflare (Workers com estáticos), Vercel, pacote itch.io e `.zip`.
- **B1 marco 1**: `publish.json` lido pelo build (leitor MÍNIMO próprio: `siteUrl` e `hideFromSearch` do alvo),
  pedaços com hash no nome + retenção da versão PUBLICADA, `noindex`, `import` fora do site publicado,
  `danglingRefs: 'warning'` — o D2 publica sem a pasta-sombra. **Publica a NOVA linha de base dos 3 sites** (§2.1).
- **B1 marco 2** (depende de D1 marcos 1–2): `novelo export` e `novelo deploy`; o leitor mínimo dá lugar ao
  `validatePublishFile`.
- **I1 marco 1**: `importProject` pelo núcleo puro num Worker (fonte `Blob`, pasta do jogo por handle, perfil como
  dado, mídia em FLUXO para um `sink`), com a MEDIDA do ep2 E do SUB inteiro no Edge (go/no-go do caminho do Worker).

| Tarefa | Depende de | Situação (FECHAMENTO — W15, 22/10/2026; a onda 1 fechou em 18/10, a onda 2 em 19/10, a onda 3 em 22/10) |
|---|---|---|
| S0 | — (coordena com a L01 da F6: §2.1) | **FEITA** (W11; restante na W14 e na W15 — `deploy/CONTRACT.md`, `docs/CONTRATO_MUDANCAS.md` "W14") |
| D1 | S0 | **FEITA** (W11, 18/10; marcos 1–2 — `packages/deploy/CONTRACT.md`, D1) |
| B1 | S0 (marco 1); **D1 marcos 1–2 (marco 2)** | **FEITA** (marcos 1 e 2 — `packages/cli/CONTRACT.md`, B1) |
| R1 | S0; B1 marco 1 só para o caso "pedaço com hash" (a recuperação no 404 não espera); ganchos pedidos à L02/L04 da F6 | **FEITA** (W12; ganchos G1–G4 aplicados até a W15 — `runtime`/`player` CONTRACT, R1) |
| I1 | S0 | **FEITA** (W11–W12; go/no-go = Worker — `packages/importer/CONTRACT.md`, I1) |
| U1 | S0 (o servidor de atualização falso é DELA); L1 macia (a varredura antes de assinar) | **FEITA** (W12; meta da parte `app` ≤ 2,5 MB — `packages/editor/CONTRACT.md`, U1) |
| M1 | S0 | **FEITA** (W12 — `packages/editor/CONTRACT.md`, M1) |
| L1 | S0 | **FEITA** (W12; limpeza da W15: classe A 0 — `tools/privacy/CONTRACT.md`) |
| D2 | D1 marcos 1–2, B1 marco 1 | **FEITA** (W13; G6/G8 na W15 — `packages/editor/CONTRACT.md`, D2 e W15) |
| I2 | I1 marco 1 | **FEITA** (antecipada na W12 — `packages/editor/CONTRACT.md`, I2) |
| A1 | I1 marco 1 (ler mídia de `.pptx`); M1 macia (Redefinir Imagem com `derivedFrom`) | **FEITA** (W12 — `packages/editor/CONTRACT.md`, A1) |
| AC1 | todas | **FEITA no automatizável** (W15, 22/10, com 3 revisões e correção final — "AC1" abaixo; o MANUAL: `docs/TESTE_COM_PESSOAS.md` §10) |

### 2.1 Arquivos em comum com a F6 (as duas fases rodam ao mesmo tempo)

Regra geral: **enquanto a tarefa da F6 dona do arquivo estiver aberta, ela é a dona**; a tarefa da F7 escreve o que
puder em arquivo NOVO dela e pede o gancho (≤ 5 linhas, com o teste) — "Pedidos" na sua seção do CONTRACT e no
`docs/CONTRATO_MUDANCAS.md` (arquiteto). Depois que a tarefa da F6 fechar, a tarefa da F7 edita o trecho listado.
Trechos disjuntos do mesmo arquivo: quem chegar depois refaz em cima do outro e roda os testes dos dois.

| Tarefa da F7 | Arquivo | Dono na F6 | Como fica |
|---|---|---|---|
| S0 | `editor/dev/project-server.ts` (despachante: recolher `dev/*-route.ts`, negar por padrão, redator no `log`/`catch`) | L01 (só a rota `fs/` com `scripts/`) | trechos disjuntos; os dois arquitetos combinam a ordem; o S0 entra ANTES da L10 (a `dev/scripts-route.ts` dela passa a ser recolhida sozinha e ganha a guarda por padrão) |
| S0 | `editor/src/app/backstage/**` (ponto `*.backstage.tsx` → `BACKSTAGE_PAGES`) | L01 (`src/app/**`) | pedido à L01 (entra no esqueleto dela, com o exemplo testado) ou o S0 depois do marco 1 da L01 |
| S0 | `editor/package.json` (dependência de workspace `@novelo/deploy`, para o redator e os limites) | L01 (configs do pacote) | pedido (1 linha) |
| B1 | `cli/src/commands/build.ts`, `cli/src/config.ts` | L04 (só `bundleScripts`/CSP; só a guarda) | trechos disjuntos (B1: `publish.json`, nomes com hash, retenção, kit, `noindex`, `import` fora, `danglingRefs`) |
| B1 | linha de base "byte a byte" dos sites (F6_DESENHO §D8: "manifesto e pedaços dos 3 jogos byte a byte iguais") | arquiteto da F6 / L11 | o **B1 marco 1 entra primeiro** e o arquiteto de plantão publica a NOVA linha de base (os 3 sites com nomes por hash) em `local/`; a comparação da F6 passa a normalizar os nomes pelo `build.json` (conteúdo dos pedaços igual) — pedido ao arquiteto da F6 (§7) |
| R1 | `runtime/src/dom/game.ts` (fonte de slides) | L02 (`runtime/src/**`) | R1 escreve `runtime/src/dom/version-recovery.ts` (novo) e pede o gancho na fonte de slides |
| R1 | `player/src/{app,offline}.ts`, `player/index.html` | L04 (`player/src/**`, `index.html`) | R1 escreve `player/src/version/**` (novo) e pede os ganchos; o bloco `file://` (estático, sem script embutido — compatível com a CSP `script-src 'self'` da L04) é pedido à L04 |
| M1 | `editor/src/io/assets.ts` (assar `colorOps` na pasta do computador) | L01 (`src/io/**`) | M1 escreve `src/image-tools/bake-folder.ts` e pede a chamada (1 linha) |
| D2 | `editor/src/preview/PhonePanel.tsx` (seção "Versão publicada") | — (a L01 só tem `preview/{doc-source,session}.ts`) | da D2 |
| D2, I2, U1, M1, A1 | `src/ribbon/**`, `src/commands-ui/{builtin,registry,shortcuts}.ts` | L01 | pedido (como sempre — item NOVO na faixa); contorno: menu de contexto, Backstage, a janela do Publicar |
| todas | `docs/COMO_USAR.md`, `docs/EDITOR.md`, `docs/ROADMAP.md`, `docs/FORMATO.md` | L11 (seções da F6), L01 (§13), arquiteto da F6 | propostas em §7 — o arquiteto aplica |

### 2.2 Ganchos da F7 que esperam a F6 (W14, arquiteto de plantão da F7, 19/10/2026)

**O que a W14 já LIGOU** (detalhe e números em `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7"): o despachante do
`dev/project-server.ts` recolhe todo `dev/*-route.ts` (publicar, prévia, scripts, `deploy`, `import`, `update`), NEGA POR
PADRÃO (escrita sem `isTrustedWrite` = 403 antes da rota; `ROUTE.untrustedWrites` = exceção revisada, nenhuma) e passa
o `log`/`catch` pelo `redact`; SVG do projeto com CSP `sandbox` (A1 6); o pacote portátil com a entrada que se atualiza
(`updatableEntrySource`, a MESMA lista de rotas) e o `--init-key/--release` (U1 2); os registros por arquivo NOVO da
U1 (status/sobreposição/opções/comandos), I2 (sobreposição/comandos), M1 (sobreposição, Formatar Imagem, menu da imagem,
controle Proporção ▾, comandos) e A1 (sobreposição, menu, comandos); o Arquivo › Abrir › **Importar do PowerPoint…** e os
itens da coluna (I2 4 — o trecho exato no `Backstage.tsx`, pela cessão do `src/app/backstage/**` ao S0, §2.1); o export
da R1 no barril do runtime; `@novelo/{deploy,importer}` + `@novelo/privacy` (dev) no editor, `@novelo/deploy` na CLI,
junção + lock; `./core`/`./worker` e o `tsconfig.src.json` de pureza do importador; o barril e a pureza do
`@novelo/deploy` (D1 1, 3); `novelo export`/`novelo deploy` no despachante da CLI (B1 1); as contagens do `retained.json` nos testes reais
do `deploy` (B1 4); `npm run publicar-engine` (L1 3); o teste de contrato `editor/test/f7-server-guard.test.ts`.
Na 2ª passada (19/10, 13h–14h): a ligação da U1 (`src/update/update.overlay.tsx`) só MONTA a janela das notas aberta
(o `Dialog` fechado sempre montado deixava a janela Personagens reaberta com `aria-hidden` no happy-dom — o vermelho do
`characters-ui` que a L06 achou; no Edge não acontecia) e G1, G2 e G7 já foram aplicados pelos donos (marcados abaixo).
Na 3ª passada (19/10, 15h–16h, correção do verificador): o `e2e/F7-U1-update.ts` passou ao build COMUM (os ganchos de
verdade) e mediu a parte `app` em 2,21 MB, acima da meta da U1 (pergunta ao Erick no fim desta seção); G14 e G15
ganharam o trecho exato (F e G) e os itens só descritivos ficaram marcados **desenho — o dono escreve**.

**Esperam o dono da F6/D2/L04-B fechar** (a W13 aplica quando o dono fechar). Os **trechos A–G** abaixo estão escritos
(pelo autor do pedido ou pela W14) e conferidos contra o arquivo de 19/10 — se a âncora mudou, o pedido volta ao autor;
G9 e G12 são exatos na própria linha. As linhas marcadas **desenho — o dono escreve** (G4, G6, G8, G10 e a regra de USO
do G13) NÃO são trechos prontos: descrevem o que fazer; quem aplicar escreve o código e o teste citado confere:

| # | Pedido (origem) | Arquivo | Dono que precisa fechar | Teste que confere |
|---|---|---|---|---|
| G1 | **FEITO pela L02** (19/10 09h40; conferido na 2ª passada da W14: `dom-f7-version` 28/28) — R1 runtime 2 — `Game.adoptProject?(project)` (trecho A abaixo) | `runtime/src/dom/game.ts` | **L02** | `runtime/test/dom-f7-version.test.ts` (o `loadHookedRuntime` acha os marcadores; lista como dados: `R1_RUNTIME_HOOKS`) |
| G2 | **FEITO pela L02** (idem G1) — R1 runtime 3 (a)–(f) — slide apagado não é falha, sem o toast; `adoptProject` (trecho B) | `runtime/src/dom/game-runtime.ts` | **L02** | o mesmo |
| G3 | **FEITO pela L04-B** (19–21/10; o trecho C inteiro; `version.test.ts` e `e2e-f7-version.test.ts` verdes no `player`/`player-e2e` — `player/CONTRACT.md`, R1 "Resposta da L04-B") — R1 player 1 — a fonte com versões no app (trecho C) | `player/src/app.ts` | **L04-B** | `player/test/e2e-f7-version.test.ts`, `player/test/version.test.ts` (`R1_PLAYER_HOOKS`) — depende de G1/G2 só para o `adoptProject` (sem eles joga, avisa 1× no log) |
| G4 | **FEITO pela W15** (T1, arquiteto do formato, 21/10: `BuildManifest.projectSha256` + `sha256Hex` puro no formato; o build grava; o runtime confere no `versionMismatch` — `projectFileMismatch` — e o player na ABERTURA, relendo sem cache uma vez; `runtime/test/dom-w15-version.test.ts` (o par incoerente com o MESMO nº de pedaços), `player/test/version-w15.test.ts`, `cli/test/build-w15.test.ts`; os 3 sites = linha de base a menos do `build.json` normalizado — `docs/CONTRATO_MUDANCAS.md`, "W15 — T1") · antes: **ENCAMINHADO pela W13 onda 2 ao AC1 da F7** (o formato continua congelado enquanto a F7 roda) · **desenho — o dono escreve** · R1 4 — `BuildManifest.projectSha256` (64 hex do `project.json` publicado) e a conferência no `versionMismatch` | `format/src/types/build.ts` + `cli/src/commands/build.ts` | arquiteto do **formato** (congelado na onda 1) e **L04-A** (o `build.ts` dividido) | `dom-f7-version.test.ts`, caso "par INCOERENTE" com o mesmo nº de pedaços |
| G5 | **APLICADO pela W13 onda 1** (19/10, plantão da F6; `commands-ui`, `image-tools-ui`, `art-swap-ui`, `e14-integration` verdes) — M1 3 + A1 2 — itens da faixa (trecho D) | `editor/src/ribbon/tabs.ts` | arquiteto do **editor** (F6) | `test/commands-ui.test.ts` ("todo botão e todo controle da faixa estão registrados"), `test/image-tools-ui.test.tsx` ("faixa › Proporção ▾"); o controle `picture.cropRatio` e os comandos já estão registrados (W14) |
| G6 | **FEITO pela W15** (T2, arquiteto do editor da F7, 21/10: `src/deploy/publish.ribbon.tsx` — controle `game.publishMenu` no lugar do `L('game.publish')`; ponto `*.backstage.tsx` em `app/backstage/pages.ts` + `deploy/accounts.backstage.tsx`; janelas empilhadas com o foco de volta, `app/return-focus.ts`; `test/deploy-ribbon.test.tsx` e `e2e/F7-D2-publish.ts` 4b) · antes: **desenho — o dono escreve** · D2 2 — "Publicar ▾" (botão dividido: clique = `game.publish`; seta = `DESTINATIONS` de `src/deploy/targets.ts` → `chooseDestination(env, id)` + "Contas de publicação…" `deploy.accounts`) em Jogo › Verificar e Publicar; Arquivo › **Contas de publicação** como página do Backstage | `ribbon/tabs.ts`, `ribbon/*.ribbon.tsx` da D2, ponto `*.backstage.tsx` | arquiteto do **editor** + **D2** (ativa) | os da D2 (`test/deploy-app.test.tsx`) |
| G7 | **FEITO pela D2** (correção final; `deploy-route.test.ts` verde na 2ª passada da W14) — D2 1a — trocar `DEPLOY_API` para `${DEV_API}/deploy` e tirar o repasse `deploy/…` do `dev/publish-route.ts` (a rota já é recolhida em `/__novelo/deploy/`) | `src/deploy/protocol.ts`, `dev/publish-route.ts` | **D2** (ativa) | `test/deploy-route.test.ts`, `e2e/F7-D2-publish.ts` |
| G8 | **FEITO pela W15** (T2: os limites do E13 em `deploy/src/limits.ts` com `DRAG_HOSTS_CHECKED_AT`; `editor/src/publish/limits.ts` apagado; `deploy` e `importer` em `EDITOR_SOURCE_PACKAGES` + caso no `launcher-freshness`) · antes: **desenho — o dono escreve** (só o `'deploy'` na lista é exato: 1 palavra) · S0 2 — limites do E13 (`src/publish/limits.ts`) para `@novelo/deploy/limits` + `'deploy'` em `EDITOR_SOURCE_PACKAGES` (`launcher/freshness.ts`) | `src/publish/**`, `launcher/freshness.ts` | **D2** (ativa) | `test/publish-{core,route}.test.ts` |
| G9 | **APLICADO pela W13 onda 1** (`import-worker-bundle` verde; o `worker-env.ts` pode sair — I2) — I2 5 — `worker: { format: 'es' },` em `editorConfig()`, ao lado de `build` (depois a I2 apaga `src/import/worker-env.ts`) | `editor/vite.config.ts` | arquiteto do **editor** (configs do pacote, F6) | `test/import-worker-bundle.test.ts` |
| G10 | **FEITO pela W15** (T2, correção final: no **Acesso Rápido**, só o ícone e só num projeto "em migração" — `QUICK_ACCESS` + `QUICK_ACCESS_WHEN`, `app/Shell.tsx`; a 1ª versão, `S('import.reimport')` em Jogo › Projeto, abria uma coluna nova e a aba Jogo encolhia mais — medido pelo verificador) · antes: **ADIADO pela W13 onda 2** (opcional; a I2 não pediu com o caso — a Reimportação segue pelo Backstage) · **desenho — o dono escreve** · I2 9 (opcional) — `import.reimport` na faixa (Jogo) ou no Acesso Rápido | `ribbon/tabs.ts`, `app/Shell.tsx` | arquiteto do **editor** | `test/deploy-ribbon.test.tsx` |
| G11 | **APLICADO pela W13 onda 1** (+1 caso em `test/format-commands.test.ts`: derivada → original com o SVG; original apagada → fica a derivada) — M1 7 — Redefinir Imagem numa imagem DERIVADA volta à original (trecho E) | `editor/src/doc/commands/format.ts` | arquiteto do **editor** (dono do E08) | um caso no teste do E08 (derivada → Redefinir → `asset` = origem, `svg` de volta, sem `colorOps`) |
| G12 | **APLICADO pela W13 onda 1** (`image-tools-bake` verde) — M1 8 — `useEffect(() => () => disposeFolderColorBake(env.assets), [env.assets]);` + `import { disposeFolderColorBake } from '../image-tools/bake-folder.ts';` | `editor/src/app/App.tsx` | arquiteto do **editor** | `test/image-tools-bake.test.ts` ("disposeFolderColorBake solta as do resolvedor largado") |
| G13 | **FEITO pela W15 no formato e nas pastas da T1** (T1, 21/10: o tipo exato `AssetDerivation`, `withDerivationSources` (regra de USO), `derivationIssues` (avisos), o build ignora; `clrChange.tolerance`; o editor grava `derivedFrom` no "Manter Alterações" e na troca com "Manter as antigas" e MIGRA a origem-contorno ao abrir — `editor/test/w15-derived.test.ts`, `format/test/w15.test.ts`). a regra de USO no `unusedAssets` e o `derivationOf` lendo o campo FEITOS pela T2 (`editor/test/derivation-use.test.ts`; a troca `replace` não é derivação para o Redefinir). o `@novelo/assets` honrar `clrChange.tolerance` (pedido 3 da T1) **FEITO pela AC1** (W15, 22/10: a fração do projeto vale mais que a do formato de origem; `assets/test/color-ops.test.ts`; nenhum produtor grava o campo hoje) · antes: **ENCAMINHADO pela W13 onda 2 ao AC1 da F7** (formato congelado; junto do G4) · o TIPO é exato; a regra de USO é **desenho — o dono escreve** · M1 4 + A1 4 — `AssetEntry.derivedFrom?: { asset: AssetId; op: 'removeBackground' \| 'transparentColor' \| 'replace'; at?: string }` + a regra de USO (`projectAssets`/`unusedAssets` contam a origem; integridade avisa de órfão; o build ignora); M1 5 — `clrChange.tolerance?` | `format/**`, `editor/src/doc/commands/assets.ts` | arquiteto do **formato** (congelado) + editor | `image-tools-commands`, `art-swap-commands`, `doc-contract` |
| G14 | **APLICADO pela W13 onda 2** (21/10, plantão da F6: trecho F inteiro + `cli/test/publish-alt.test.ts`; a NOVA linha de base dos 3 sites em `local/dist` — `local/.cache/w13/ONCALL2/baseline.json`; `alt` de nome de arquivo publicado 1.551 → 0; varredura dos sites: classe A JANTAR 0, Salve 6, SUB 74 — o que fica são palavras do conteúdo que coincidem com radicais de arquivo, ENCAMINHADO à L1/AC1; `docs/CONTRATO_MUDANCAS.md`, "W13 onda 2"). **Fechado na W15 (privacidade, 22/10)**: a regra do SITE (`SITE_SCAN` — conta só o nome escrito como `nome.ext`) → classe A `file` **0 nos 3 sites**, sem rebuild (`tools/privacy/CONTRACT.md`, W15). Antes: ADIADO pela W13 onda 1 (aplicado e desfeito: muda os pedaços publicados dos 3 jogos — o `build-f5.test.ts` (P04) compara byte a byte com a linha de base de `local/dist`) — L1 4 — a metade "o replacer do build tira o `origin` dos SLIDES" já está **FEITA pelo B1** (`PUBLISH_CONFIG.slideOrigin: false` no `cli/src/config.ts`; o `publishReplacer` tira o `origin` com `sldId`); falta não publicar o `alt` que é nome de arquivo de mídia (trecho F) | `cli/src/config.ts` + `cli/src/commands/build.ts` (trechos do B1) | **L04-A** (o `build.ts` é dividido) | `node tools/privacy/src/cli.ts sites` → classe A `file` 0 nos 3 sites; + 1 caso no teste da CLI da F7 (`publishReplacer`: `alt: 'imagem3.png'` sai, `alt: 'Porta do quarto'` fica; o mesmo no objeto de um layout pelo `publishedProject`) |
| G15 | **APLICADO pela W13 onda 1** (19/10, `cli/src/cover.ts`; projeto `cli` 188/188) — D2 3 (trecho G) — `loadSharp()` tenta `createRequire(import.meta.url)('sharp')` antes do caminho do `@novelo/assets` (no pacote o `@novelo/assets` está empacotado → a capa nunca sai e o site vai sem `og:image`) | `cli/src/cover.ts` | CLI (com a **L04-A** ativa no pacote) | `e2e/F7-D2-portable.ts` passa a exigir o `og:image` |
| G16 | **APLICADO pela L11 no fechamento da W13** (21/10: PASSO 0 na hora — `profiles-check` "estado: antes" → "estado: depois", os 3 jogos iguais; o patch da L1 tal como foi escrito, os 2 perfis embutidos apagados — cópias em `local/.cache/w13/L11/*.antes-G16` —, `local/games.json` pela `catalogAfterMove`; `npm run gate -- importer` 27/463, `modules`+`cli` 41/506, `io-reimport` verde — `editor/CONTRACT.md` seção L11, "G16"; `docs/CONTRATO_MUDANCAS.md`, "W13 — F6: fechamento"). Antes: ENCAMINHADO pela W13 onda 2 ao fechamento da W13 (L11) · L1 1 — perfis dos jogos para `local/profiles/` (PASSO 0 `profiles-sync`/`profiles-check`, `git apply tools/privacy/pedidos/L1-perfis-para-local.patch`, apagar os 2 embutidos, `local/games.json` pela `catalogAfterMove`) | 17 arquivos em `importer`, `cli/test`, `editor/test/io-reimport`, `modules/test` | **W13 no fechamento** (o patch mexe em testes de 4 pacotes enquanto os portões da W13 rodam e o PASSO 0 tem de ser feito NA HORA) | `profiles-check` "estado: depois", `npm run gate -- importer`, `npx vitest run --project modules --project cli`, `io-reimport` |

Trecho A (G1, `runtime/src/dom/game.ts`, na interface `Game`, depois de `setTextScale(scale: number): void;`):

```ts
  /**
   * R1 (F7, aditivo): versão nova publicada no meio do jogo (`version-recovery.ts`) — o jogo passa a navegar pelo
   * projeto novo (índice, variáveis); o estado vivo é reconciliado NO LUGAR como num carregar (`adoptVersionState`),
   * sem trocar o slide que está na tela.
   */
  adoptProject?(project: Project): void;
```

Trecho B (G2, `runtime/src/dom/game-runtime.ts`): (a) `import { SlideRemovedError, adoptVersionState } from
'./version-recovery.ts';` logo depois de `import type { SlideSource } from './source.ts';`; (b) sem `readonly` em
`project`, `index` e `varDefs`; (c) `private lastFailure: { slide: SlideId | null; why: string; removed?: true } | null =
null;`; (d) no `enter`, no `catch` do `loadResolved`:

```ts
      this.lastFailure = { slide: e.target, why: `slide ${e.target} não carregou: ${errorText(err)}` };
      // R1 (F7): slide apagado na versão nova não é falha — o player vai ao destino (`redirects`) ou à tela
      if (err instanceof SlideRemovedError) this.lastFailure.removed = true;
      this.log(this.lastFailure.removed ? 'info' : 'error', this.lastFailure.why);
```

(e) no `navigateInner`, o toast da navegação que falhou:

```ts
        const text = offline ? NEXT_SLIDE_OFFLINE_TEXT : 'Não foi possível carregar o próximo slide.';
        // R1 (F7): slide apagado na versão nova — sem o toast de falha (o player cuida)
        if (!this.lastFailure?.removed) {
          this.emit({ type: 'message', text, style: 'toast' });
          void this.ui.message?.(text, 'toast');
        }
```

(f) antes de `setTextScale(scale: number): void {`:

```ts
  /** R1 (F7): versão nova publicada — navega pelo projeto novo; o estado vivo é reconciliado no lugar. */
  adoptProject(project: Project): void {
    const index = buildProjectIndex(project);
    if (this.gameState) adoptVersionState(this.gameState, this.project, project, index);
    this.project = project;
    this.index = index;
    this.varDefs = new Map(project.variables.map((d) => [d.name, d]));
  }
```

Trecho C (G3, `player/src/app.ts`; o `createVersionedSlideSource` JÁ sai do barril do runtime desde a W14):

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

Trecho D (G5, `editor/src/ribbon/tabs.ts`, guia Formato da Imagem; os itens novos marcados em comentário — o resto é o
de 19/10):

```ts
      { id: 'adjust', label: 'Ajustar', icon: PictureAdjustIcon, items: [
          L('picture.removeBackground'),
          S('picture.transparentColor'), //   M1 3 (novo)
          CS('picture.corrections'),
          CS('picture.color'),
          CS('picture.transparency'),
          S('picture.reset'),
          S('picture.restoreOriginal'), //    M1 3 (novo)
          S('picture.betterVersions'), //     A1 2 (novo)
        ] },
      ARRANGE,
      { id: 'size', label: 'Tamanho', icon: SizeIcon, items: [L('picture.crop'), CS('picture.cropRatio'), CS('object.size')] },
```

e, A1 2, em Jogo › Projeto: `S('picture.betterVersions')` no fim de `items` (hoje `[L('game.titleScreen'),
L('game.music'), S('game.hud'), S('game.chapterRules')]` — a largura do grupo é decisão do arquiteto do editor).

Trecho E (G11, `editor/src/doc/commands/format.ts`, `resetPicture`, no laço, no lugar da montagem de `image`; + `import
{ derivationOf } from './image-tools.ts';`):

```ts
      const d = derivationOf(draft.project.assets[o.image.asset]);
      const back = d && draft.project.assets[d.source] ? d : null;
      const image: ImageRef = { asset: back ? back.source : o.image.asset, ...(o.image.crop ? { crop: { ...o.image.crop } } : {}) };
      const svg = back ? (back.svg && draft.project.assets[back.svg] ? back.svg : undefined) : o.image.svg;
      if (svg) image.svg = svg;
```

Trecho F (G14 — só a metade que falta, o `alt`; W14, 3ª passada, conferido contra os arquivos de 19/10 15h —
`forEachObject` e `PUBLISH_CONFIG` já são importados no `build.ts`; os trechos F e G compilam com o `tsconfig.base` e
fazem o que dizem — `local/.cache/w14/snippet-check/`). (1) `cli/src/config.ts`, no `PUBLISH_CONFIG`, depois
de `slideOrigin: false,`:

```ts
  /**
   * `alt` que é só o NOME de um arquivo de mídia (o PowerPoint grava o nome da imagem inserida como descrição): não vai
   * para o site publicado (F7 L1 4 — 1.087 nos 3 sites de 18/10). O player desenha igual: o `alt` só vira `aria-label`.
   */
  altFileName: /\.(?:png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp|ico|mp3|wav|m4a|aac|ogg|wma|mid|mp4|m4v|wmv|avi|mov|webm)$/i,
```

(2) `cli/src/commands/build.ts`, no `publishReplacer`, logo antes do `return value;` final:

```ts
  // F7 L1 4: `alt` que é só nome de arquivo de mídia levaria o nome do arquivo do jogo para a internet
  if (key === 'alt' && typeof value === 'string' && isRecord(this) && 'kind' in this)
    if (PUBLISH_CONFIG.altFileName.test(value.trim())) return undefined;
```

(3) no `publishedProject`, logo antes do `return p;` (os objetos dos LAYOUTS moram no `project.json` e não passam pelo
replacer):

```ts
  // F7 L1 4: o mesmo do `publishReplacer` para o `alt` que é nome de arquivo de mídia
  for (const l of p.layouts ?? [])
    forEachObject(l.objects ?? [], (o) => {
      if (o.alt !== undefined && PUBLISH_CONFIG.altFileName.test(o.alt.trim())) delete o.alt;
    });
```

Trecho G (G15, `cli/src/cover.ts` — a função `loadSharp` inteira e o comentário dela, no lugar dos de hoje; conferido
em 19/10: `createRequire(import.meta.url).resolve('sharp')` e o caminho pelo `@novelo/assets` dão o MESMO arquivo no
repositório — `node_modules/sharp/dist/index.cjs`, a CLI e o `@novelo/assets` declaram `sharp` 0.35.5 —, então a ordem
nova não muda nada fora do pacote):

```ts
/**
 * O sharp: primeiro o resolvido a partir da própria CLI — no pacote portátil o `@novelo/assets` está EMPACOTADO no
 * `server.mjs` e só o `sharp` existe em `app/node_modules` (sem isto a capa nunca saía no pacote e o site ia sem
 * `og:image`: D2 3 / G15) —; senão, o resolvido a partir do `@novelo/assets`. No repositório os dois são o MESMO
 * arquivo (mesma versão, Pedido 10 do T11): a mesma instância do pipeline de assets (um só cache do libvips).
 */
export function loadSharp(): Sharp {
  if (!sharpFn) {
    const req = createRequire(import.meta.url);
    try {
      sharpFn = req('sharp') as Sharp;
    } catch (direct) {
      try {
        sharpFn = createRequire(req.resolve('@novelo/assets'))('sharp') as Sharp;
      } catch {
        throw direct; // o erro que importa é o do `sharp` (ausente ou binário quebrado), não o do caminho alternativo
      }
    }
  }
  return sharpFn;
}
```

**Pendências da F7 sem dono ativo** (não esperam a F6; ficam para a próxima passada do arquiteto da F7 ou para a
tarefa dona quando reabrir — registradas também no CONTRATO_MUDANCAS):

- I2 6 + A1 3 — com o `@novelo/importer` nas dependências do editor e o `./core`/`./worker` no `exports` (W14), trocar
  os imports relativos de `src/import/{importer.ts,import.worker.ts}` (I2) e de `src/art-swap/zip-core.ts`
  (`import { blobByteSource, ZipReader } from '@novelo/importer/core';`, A1) — arquivos das donas. **W15: a parte da
  I2 FEITA** (T2; + `sideEffects` no `package.json` do importador — sem ele o bundle principal crescia 71 KB); a da A1
  (`src/art-swap/**`, da T1 nesta onda) **FEITA pela T1** (o pedaço `zip-core-*.js` do build saiu igual, mesmo hash).
- L01 1 — `dev/import-route.ts:294/295` validar com `ENGINE_ACCEPT` (a varredura `f6-guard-sweep` conhece o arquivo) — I2.
  **W15: FEITO** (T2; o `PENDING` da varredura do editor ficou vazio).
- L01 8 — `test/import-app.test.tsx`: `server.keepAliveTimeout` maior (ou `Connection: close`) no servidor do teste
  (`read ECONNRESET` intermitente sob carga) — I2. **W15: FEITO** (T2: os dois — `agent: false` + `Connection: close` no
  `nodeFetcher` e `keepAliveTimeout` 60 s; `test/import-support.test.ts`).
- I2 7 e I2 10 — `importer/src/vba/vba.ts` falhar alto sem o leitor de CFB; `file` como bytes UTF-8 transferidos e
  `start.have` no protocolo do Worker — I1. **W15**: `file` como bytes transferidos FEITO (T2); `start.have` e o I2 7
  continuam pendências (otimização; o `cfb` sempre carrega desde o G9). **W16: os dois FEITOS** (tarefa D:
  `start.have` — 0 mensagens de asset numa reimportação do JANTAR, eram 460 / 149 MiB; `VbaReaderMissingError`).
- B1 5 — `assets/src/audio.ts:73`: `spawn` do ffmpeg com `env` explícito e mínimo — arquiteto (dono do `@novelo/assets`). **W15 (fechamento): FEITO**
  (`ffmpegEnv` em `assets/src/audio.ts`, +3 casos no `audio.test.ts`; a conversão de verdade continua verde).
- D2 4 — `deploy/testing/fake-live.ts`: `Content-Type` por extensão no "no ar" falso — D1. **W15: FEITO** (T2).
- D1 10 — PLANO_F7 (D1) e F7_DESENHO §3/§6/§7/§10: "a versão publicada vem do endereço que a hospedagem informa
  (Cloudflare: `<script>.<subdomínio>.workers.dev`; Vercel: domínio de produção de `GET /v9/projects`); o `siteUrl` só
  para o link e a conferência no ar" e o aviso `publishedCopies` no resumo — arquiteto da F7 (fora do que a W14 edita).
  **W15: FEITO** (T2: seção D1 deste plano e F7_DESENHO §3, §6, §7, §10).
- I1 1 (c)(d) — `vite`/`playwright-core` nas `devDependencies` do importador e o projeto opt-in `importer-e2e` (o
  `e2e-worker-real` hoje fica no projeto `importer` e se pula sem `NOVELO_E2E_I1=1`) — S0. **W15**: as `devDependencies`
  FEITAS (T2); o projeto `importer-e2e` é PEDIDO ao arquiteto de plantão (1 linha no `vitest.config.ts` da raiz junto
  do arquivo do pacote — `importer/CONTRACT.md`, W15). **Fechamento (W15): o `importer-e2e` FEITO** (as 3 partes juntas).
- S0 — o ponto `*.backstage.tsx` → `BACKSTAGE_PAGES` (o único consumidor, a página "Contas de publicação", é da D2 ativa:
  G6); a entrada pura `@novelo/deploy/browser` (D2 1b, opcional — a D2 importa os módulos puros por caminho relativo).
  **W15: o ponto FEITO** (T2, com a página); a entrada `./browser` continua opcional e não feita — **ADIADA no fechamento** (sem consumidor).
  **W16 (fechamento): `@novelo/deploy/browser` FEITA** (`src/browser.ts`, no `tsconfig.src.json`; os 4 imports relativos
  de `editor/src/deploy/{protocol,targets}.ts` trocados).
- D1 4 (opcional) — `testTimeout` maior no `packages/deploy/vitest.config.ts`. **W15: FEITO** (T2: 90 s, e o `hookTimeout`).

**Perguntas ao Erick** (o padrão vale até ele responder — §5): U1 5 / L1 6 — os 2 achados classe A das partes do
pacote portátil (`app/LICENSE`: o nome do autor na licença MIT; o bundle do editor: rótulos que são palavras comuns)
dependem das 3 entradas `proposta` de `tools/privacy/allowlist.json` (`nome-do-autor`, `frases-genericas-de-interface`,
`rotulos-que-sao-palavras-comuns`), que SÓ o autor aceita (`"accepted": "autor"`) — nenhum agente aceita por ele. **`nome-do-autor` ACEITA pelo Erick em
19/10/2026** (DECISOES #22: LICENSE "Erick (EriLab)" + créditos no README); as outras 2 (`frases-genericas-de-interface`, `rotulos-que-sao-palavras-comuns`) também ACEITAS por ele no mesmo dia; até
lá o `--release` (só do Erick) recusa assinar, como manda o desenho. Perguntas 7 e 13 (§5) seguem com o padrão "sim".
**U1 (a) — meta da parte `app`** — **RESOLVIDA em 19/10** (decisão menor do Claude, `docs/DECISOES.md`): meta ≤ 2,5 MB +
servidor do portátil sem JSDoc (`output.comments.jsdoc: false` no `launcher/package.ts` e no `launcher/release.ts`) →
**2,10 MB**; `e2e/F7-U1-update.ts` TODO VERDE no Edge (`local/.cache/w14/e2e-U1-update-meta25.log`). Histórico (W14, 3ª passada): com os ganchos ligados, "Atualizar com só o editor mudado" baixa
**2,21 MB** (meta da U1: ≤ 2 MB; 18/10, sem os ganchos: 1,72 MB) — a W14 soma ~240 KB (Worker de importação, interface
I2/M1/A1, rotas novas no servidor) e a F6 o resto. Cortar só o servidor não chega lá (minificado inteiro: 2,003 MB) e o
CodeMirror da L10 ainda vem (~129 KB). Rever a meta (proposta: ≤ 2,5 MB) e/ou tirar o JSDoc do servidor do portátil
(−118 KB → 2,10 MB)? Padrão até a resposta: a meta de 2 MB — o `e2e/F7-U1-update.ts` (agora com o build comum) fica
vermelho nesses 2 itens. Números: `docs/CONTRATO_MUDANCAS.md`, "W14 — 3ª passada".

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `docs/PLANO_F7.md`, `docs/F7_DESENHO.md`, `docs/CONTRATO_MUDANCAS.md` (entradas da F7), `packages/deploy/{package.json,tsconfig*.json,CONTRACT.md (geral),src/index.ts,src/types.ts (primeira versão)}`, `tools/privacy/{package.json,tsconfig*.json,CONTRACT.md (geral),src/index.ts}`, `node_modules/@novelo/{deploy,privacy}` (junções do workspace) e `package-lock.json` (as entradas, à mão — precedente do arquiteto dos minigames em 13/10), `packages/importer/{package.json (entrada ./core),tsconfig.src.json,src/core.ts (primeira versão)}`, os TIPOS novos de `importer/src/context.ts` (antes de cedê-lo), `vitest.config.ts` (projetos `deploy`, `privacy`, `importer-e2e`), `scripts/gate.ts` (os pacotes novos), editor: o despachante de rotas de `dev/project-server.ts` (recolher `dev/*-route.ts`, negar por padrão, redator — §2.1), o empacotamento das rotas novas no portátil (`launcher/package.ts`, ANTES da U1 começar), `test/f7-server-guard.test.ts` (contrato das guardas) | **S0** — arquiteto da F7 (plantão) |
| `packages/deploy/src/**` (menos `index.ts`; `types.ts` depois do S0), `packages/deploy/testing/**` (hospedagens falsas: GitHub, git, Cloudflare, Vercel), `packages/deploy/test/**`, seção D1 do CONTRACT do deploy | **D1** |
| editor: `src/publish/**` (E13, encerrada), `src/deploy/**` (novo), `dev/publish-route.ts`, `dev/deploy-route.ts` (novo), `src/commands-ui/publish.commands.ts`, `src/preview/PhonePanel.tsx` (só a seção "Versão publicada"), `test/{publish,deploy}*.test.*`, `e2e/F7-D2-*.ts` | **D2** |
| `packages/cli/src/commands/{build,export,deploy}.ts` (`export`/`deploy` novos; no `build.ts`, os trechos de §2.1), `packages/cli/src/config.ts` (só `publish.json`, `danglingRefs`, `checkPublishable`), `cli/test/*f7*.test.ts`; o registro dos comandos novos no `cli/src/index.ts` é PEDIDO ao arquiteto (1 linha cada) | **B1** |
| `packages/runtime/src/dom/version-recovery.ts` (novo), `packages/player/src/version/**` (novo: aviso "jogo atualizado", troca de versão, limpeza dos caches), os GANCHOS em `runtime/src/dom/game.ts`, `player/src/{app,offline}.ts` e o bloco `file://` do `player/index.html` (pedidos enquanto a L02/L04 estiverem abertas — §2.1), `runtime/test/dom-f7-version*.test.ts`, `player/test/version*.test.ts`, `player/test/e2e-f7-*.test.ts` (projeto `player-e2e`) | **R1** |
| `packages/importer/src/**` (menos `profiles/**` e `index.ts`), `packages/importer/src/core.ts` (depois do S0), `importer/src/pkg/zip.ts` e **`importer/src/context.ts`** (CEDIDOS pelo arquiteto à I1 nesta fase — a F6 não tem ninguém no importador), `importer/test/{core-pure,stream,sha256,datadir,gen}*.test.ts`, `importer/test/gen/**` (gerador de `.pptx` SINTÉTICO), `importer/test/e2e-*.test.ts` (Worker no Edge; projeto opt-in `importer-e2e`), seção I1 do CONTRACT do importador | **I1** |
| editor: `src/import/**` (novo: Worker, janela, relatório), `dev/import-route.ts` (novo), `src/commands-ui/import.commands.ts`, `src/import/*.backstage.tsx`, `test/import*.test.*`, `e2e/F7-I2-*.ts` | **I2** |
| editor: `launcher/**` (E02, encerrada — depois do S0), `launcher/testing/**` (novo: **servidor de atualização FALSO**, chave de teste efêmera), `dev/update-route.ts` (novo), `src/update/**` (novo), `test/{launcher,update}*.test.ts`, `e2e/E02-portable.ts` e `e2e/F7-U1-*.ts`. **Nenhuma chave real**: a chave privada é criada SÓ pelo Erick (`--init-key`) e mora fora do repositório (F7_DESENHO §12) | **U1** |
| editor: `src/image-tools/**` (novo, inclusive `bake-folder.ts`), `src/doc/commands/image-tools.ts` (novo), `src/commands-ui/image-tools.commands.ts` (com `picture.removeBackground`), a chamada em `src/io/assets.ts` (pedido à L01 — §2.1), `test/image-tools*.test.*`, `e2e/F7-M1-*.ts` | **M1** |
| editor: `src/art-swap/**` (novo), `src/doc/commands/art-swap.ts` (novo), `src/commands-ui/art-swap.commands.ts`, `test/art-swap*.test.*`, `e2e/F7-A1-*.ts`; `local/art-sources.json` (privado: onde está o PowerPoint de artes do SUB) | **A1** |
| `packages/importer/src/profiles/**`, os casos de teste que CARREGAM os perfis dos jogos (`importer/test/{core-import,core-shapes,infra,logic-actions,logic-modules,logic-rules,roles}.test.ts`, os `*-real` que passam a ler `local/profiles`, `importer/test/support/context.ts` — pedido ao arquiteto, 1 linha —, `editor/test/io-reimport.test.ts`, só esses casos; a CLI NÃO muda — o `resolveImportProfile` já aceita caminho de arquivo), `packages/importer/test/fixtures/profiles/**` (perfis SINTÉTICOS), `tools/privacy/src/**` + `test/**`, `docs/PUBLICAR_ENGINE.md` (novo), `local/profiles/**`, `local/games.json` (só o campo `profile`), `THIRD_PARTY.md` (novo, gerado) | **L1** |
| editor: `e2e/F7-AC1-*.ts`, `test/f7-*.test.ts` (menos o do S0); `docs/TESTE_COM_PESSOAS.md` (seção nova da F7) | **AC1** |
| `src/ribbon/{tabs,controls}.ts`, `src/commands-ui/{builtin,registry,shortcuts}.ts`, `src/app/**`, `src/io/**`, `e2e/support.ts`, `docs/EDITOR.md`, configs do editor | arquiteto do editor (L01 da F6 enquanto aberta): **pedido** |
| `packages/format/**`, `docs/FORMATO.md` | arquiteto do formato de plantão (F6): **pedido** (§7) |
| `packages/assets/src/audio.ts` (ambiente explícito do ffmpeg) | arquiteto (dono do `@novelo/assets`): **pedido** do B1 |

IDs de comando JÁ planejados (use o MESMO ID): `picture.removeBackground` (M1). IDs NOVOS desta fase (item de faixa
novo = pedido ao arquiteto do editor, contorno: menu de contexto, Backstage e a janela do Publicar): `deploy.publish`
(Publicar ▾ → abre a janela no destino lembrado), `deploy.accounts` (Contas de publicação), `import.pptx` (Importar do
PowerPoint…), `import.reimport` (Reimportar do PowerPoint), `picture.markKeep`/`picture.markRemove` (M1),
`picture.betterVersions` (Trocar por versões melhores…, A1), `app.update` (Versão nova do Novelo, U1).

---

## S0 ESQUELETO DO ARQUITETO DA F7

- **Fazer:**
  - Pacote `@novelo/deploy` (Node; entradas `.`, `./testing` e `./limits` PURA — os limites das hospedagens saem de
    `editor/src/publish/limits.ts` para cá, com o editor importando de `@novelo/deploy/limits`), com `src/types.ts`
    (`DeployPlan`, `DeployTarget`, `PublishFile`, `PlanSummary` com `destination`) e os stubs de `validatePublishFile`,
    `CredentialStore`, `redact`; pacote `tools/privacy` (Node; `@novelo/privacy`). **Junções** `node_modules/@novelo/
    {deploy,privacy}` (como o npm faz — nada baixado) e as entradas no `package-lock.json` à mão, conferidas por
    `npm ls --workspaces` sem erro (precedente: `CONTRATO_MUDANCAS`, 13/10, arquiteto dos minigames).
  - Projetos do Vitest (`deploy`, `privacy` e o opt-in `importer-e2e`, como o `runtime-e2e`) e do `gate`; entrada
    `./core` do importador com um `tsconfig` de pureza cuja ÚNICA entrada é `src/core.ts` (sem tipos do Node; o
    compilador confere tudo o que ela importa); os tipos `AssetSink`, `ImportOptions.sink`, `DataDirSource` em
    `context.ts`; registro em `CONTRATO_MUDANCAS` da CESSÃO de `context.ts` e `pkg/zip.ts` à I1.
  - Editor: rotas do servidor recolhidas por `dev/*-route.ts` (hoje a lista é fixa) e embutidas no pacote portátil;
    **despachante que nega por padrão** (regra 12): todo método que não seja GET/HEAD sem `isTrustedWrite` → 403 ANTES
    de chamar a rota (exceção só com `ROUTE.untrustedWrites` declarado e revisado — nenhuma na F7); o `log` compartilhado
    e o `catch` genérico passam pelo `redact`; ponto de extensão `*.backstage.tsx` → `BACKSTAGE_PAGES` (pela L01 — §2.1).
  - Seção geral dos CONTRACT novos; regras 2, 3 e 4 como testes de contrato ESQUELETO (o canário, "sem rede" por
    varredura de imports, cofre real recusado em teste) que as tarefas preenchem.
- **Pronto quando:** (a) portão GLOBAL verde com os pacotes novos vazios (stubs com `NotImplementedError`) e
  `npm ls --workspaces` sem erro; (b) **teste de contrato das guardas** (`test/f7-server-guard.test.ts`): percorre TODAS
  as rotas recolhidas e manda POST/PUT/DELETE/PATCH (i) sem `X-Novelo-Editor`, (ii) com `Origin` de outro site, (iii)
  com `Sec-Fetch-Site: cross-site`, (iv) de endereço que não é loopback → 403 em todos, e a rota não é chamada (espião);
  (c) um erro cuja mensagem contém o token canário sai no log como `[token]`; (d) o exemplo de página de Backstage e de
  rota aparecem no build de produção e no pacote portátil (fumaça no Edge).

## D1 PUBLICAÇÃO — NÚCLEO (`@novelo/deploy`) — `packages/deploy/src/**`, `packages/deploy/testing/**`

- **Ler:** F7_DESENHO §2–§10, §17–§19; `cli/src/commands/build.ts` (kit, troca da saída); `editor/src/publish/limits.ts`;
  `dev/publish-route.ts` (o .zip em fluxo, a ser movido para cá).
- **Fazer (marco 1 primeiro):**
  - `planDeploy(local, remote, target)` PURO: lista do site com tamanho e o hash que o alvo usa (SHA-1 de blob git,
    SHA-256 truncado do Cloudflare, SHA-1 da Vercel), contra o estado remoto → `DeployPlan` (novos, alterados,
    removidos, mantidos, bytes NA REDE para o alvo, avisos de limite pelo `./limits`, arquivos que NÃO são de um site
    Novelo, destino), arquivos EXCLUÍDOS por alvo (`.github/` no modo branch, `PUBLICAR.md`, `vercel.json` fora da
    Vercel…). **Nunca remove do remoto um arquivo citado pelo `build.json` PUBLICADO** (lido da árvore/blob no GitHub;
    nos outros, do endereço que a HOSPEDAGEM informa — Cloudflare: `<script>.<subdomínio que a API informou>.workers.dev`;
    Vercel: o domínio de produção de `GET /v9/projects/{nome}` —, NUNCA do `siteUrl` do `publish.json`, que fica só para
    o link e a conferência "no ar"; o que vem de lá aparece no aviso `publishedCopies` do resumo — decisão 11 do D1,
    registrada na W15) — só os que nem a versão nova nem a publicada citam (F7_DESENHO §10).
  - **Cofre de credenciais** (`CredentialStore`, F7_DESENHO §5): Windows DPAPI pela PowerShell 5.1 com o script FIXO
    por **`-EncodedCommand`** (NUNCA `-Command -`, que executa a linha do segredo e o despeja no stderr — medido); a
    entrada padrão leva SÓ dados (o segredo), `$ProgressPreference='SilentlyContinue'`, ambiente mínimo explícito;
    stdout/stderr do filho passam pelo redator e nunca voltam crus; segredo vazio ou curto (< 20) depois de decifrar =
    erro; ~0,7 s por chamada (o valor decifrado fica na memória só durante a publicação). Chave do cofre por
    **repositório/recurso** (`github:<login>/<repo>`, `cloudflare:<conta>`, `vercel:<usuário>`), validada por regex
    fixa; nome do arquivo derivado por hash. Metadados à parte (conta, últimos 4 caracteres, validade lida do cabeçalho
    `github-authentication-token-expiration`, permissões conferidas). `memoryStore` para testes; com `VITEST`/
    `NOVELO_TEST` o cofre real é RECUSADO. **Redator** (`redact`) por onde passa TODO texto que sai (log, NDJSON, erro,
    saída de filho), com os formatos conhecidos E todo valor de credencial em uso (token, `jwt`, `Basic`, e o
    base64/hex/URL-encoding deles).
  - **Transporte** (`src/transport.ts`, o ÚNICO módulo com rede): lista FIXA de hosts por alvo (`api.github.com`,
    `github.com`; `api.cloudflare.com`; `api.vercel.com`) definida no código — nunca por `publish.json` nem ambiente; em
    teste, só `127.0.0.1` por injeção; `redirect: 'manual'` (seguir só no mesmo host e esquema); a conferência "no ar"
    usa um cliente SEM credencial.
  - **GitHub Pages** (F7_DESENHO §4): conferir o token (`GET /user`, `GET /repos/{o}/{r}`, `GET …/pages`), recusar
    token clássico (`ghp_…`) com explicação; montar o commit — **SEM pai** por padrão ("o repositório guarda só a versão
    atual", pergunta 14), com a árvore reaproveitando os hashes remotos e o pack só com os objetos novos — e enviar por
    **git HTTP inteligente** (`info/refs?service=git-receive-pack` + `git-receive-pack`, `<velho>` = cabeça lida no
    plano, que vale como "force-with-lease"; `report-status`), autenticação por cabeçalho (nunca na URL);
    criar/ajustar o Pages (`POST/PUT …/pages`, modo "a partir de branch", `cname`, `https_enforced`) — **403 no `POST
    …/pages` → "ligue o Pages uma vez: Settings › Pages › Branch main / (root)" com o link direto**; esperar o build
    (`GET …/pages/builds/latest`, ≤ 1 consulta a cada 10 s, ≤ 60, ≤ 10 min) e conferir no ar. Repositório que já usa o
    Actions (`build_type: workflow`): manter o `deploy.yml` IGUAL. Repositório com arquivos que não são de um site
    Novelo (sem `game/build.json` do Novelo na raiz): o plano marca "confirmação digitando o nome".
  - **Hospedagens falsas** (`testing/`): GitHub REST (só as rotas usadas, com 401/403/404/409/422/429 e o limite
    secundário simulado) + `git http-backend` do Git instalado sobre um repositório nu (teste `skipIf` sem Git; um
    receptor mínimo em JS para quando não há Git), build do Pages simulado; Cloudflare; Vercel; site "no ar". Tudo em
    `127.0.0.1`, porta livre. (O servidor de atualização falso é da U1.)
  - **Marco 2**: **Cloudflare** — Workers com arquivos estáticos (sessão de envio com manifesto; envia só os
    `buckets` pedidos; `keep_assets` quando o plano não tem mudança; Worker MÍNIMO de reserva `export default { fetch:
    (r, env) => env.ASSETS.fetch(r) }` se o envio sem código for recusado; script que já existe e não foi criado pelo
    Novelo → confirmação digitando o nome); **Vercel** — `POST /v2/files` (`x-vercel-digest`) só do que falta + `POST
    /v13/deployments` (sem framework, produção); recusa ANTES de enviar quando passa de 100 MB no Hobby; projeto que já
    existe de outro tipo → confirmação digitando; **itch.io** — zip SÓ com os arquivos do `build.json` atual (sem
    `retained.json` nem os retidos) e as regras (≤ 1.000 arquivos, ≤ 500 MB, ≤ 200 MB por arquivo, caminho ≤ 240, nomes
    distintos sem diferenciar maiúsculas, `index.html` na raiz, kit fora, licenças das fontes juntadas em
    `game/fonts/LICENSES.txt`) + o passo a passo do itch; **.zip** (o de hoje, movido para cá, também sem os retidos).
  - Erros de cada hospedagem em pt-BR sem jargão (token vencido, sem permissão X, repositório não existe, Pages em
    repositório privado sem plano, limite de requisições — com "tente às hh:mm"); queda de rede no meio = refazer o
    plano e enviar só o que falta.
- **Pronto quando:** (a) **push do SUB** (CÓPIA de `local/dist/subteste`, skipIf) num repositório nu local por `git
  http-backend`: `git fsck` limpo e `git ls-tree -r` = os arquivos do site MENOS os excluídos do alvo (**959** no SUB de
  hoje: sem `.github/workflows/deploy.yml`, `PUBLICAR.md`, `vercel.json` — lista conferida) com os MESMOS hashes de
  blob; pack ≤ 125 MiB (medido: 118 MiB com zlib nível 1, em 5,7 s; hashes em 0,6 s); 2º push depois de trocar 1
  pedaço e o `build.json`: pack ≤ 200 KB, objetos = os blobs mudados + as árvores do caminho + 1 commit (contados), o
  commit novo SEM pai e `git log` com 1 commit; (b) a mesma rodada contra o GitHub FALSO, SEM contar a espera do
  Pages: ≤ 6 chamadas REST no 1º envio e ≤ 4 no seguinte (+1 quando o `build.json` remoto não é o da cópia publicada),
  0 chamadas à API de blobs; a espera ≤ 1 consulta/10 s e ≤ 60 (contada à parte); (c) **canário** (regra 3) verde em
  todos os alvos, incluindo argv + ambiente + stdout/stderr da PowerShell e um caso de "script quebrado" (o filho
  falha) sem o segredo em saída nenhuma; **cofre, critério automático**: o arquivo começa pelo cabeçalho DPAPI
  `01000000d08c9ddf0115d1118c7a00c04fc297eb`, não contém o valor (texto/base64/hex), ida e volta na mesma conta
  devolve o valor exato, arquivo adulterado falha com frase clara, e com `NOVELO_TEST` o cofre real é recusado ("outra
  conta do Windows não abre" é item MANUAL do AC1 (d)); (d) Cloudflare e Vercel FALSOS: 2ª implantação sem mudança
  envia 0 arquivos (o comportamento real — "omitidos se recentes" — fica registrado); com 1 pedaço mudado, 2 arquivos
  (pedaço + `build.json`, + `retained.json`); a Vercel recusa o SUB (134 MiB) antes de enviar, com a frase da
  hospedagem; (e) **itch**: zip do SUB ≤ 940 arquivos MEDIDO DEPOIS de uma reconstrução com retenção (hoje: 962 − 5 do
  kit − 20 licenças + 1 = 938), passa nas 6 regras, e um site sintético de 1.001 arquivos é recusado explicando; JANTAR e
  Salve passam; (f) cada código HTTP mapeado tem uma frase testada; contrato "sem rede" verde (regra 2b); transporte
  recusa host fora da lista e redirecionamento para outro host (testes); (g) recurso que já existe e não é do Novelo →
  `summary.foreign.needsTypedConfirm` (testes para GitHub, Cloudflare, Vercel); (h) o plano nunca remove arquivo citado
  pelo `build.json` publicado (teste: duas reconstruções locais sem publicar).
- **Testes:** `deploy/test/{plan,pack,push,github,cloudflare,vercel,itch,zip,credentials,redact,transport,canary,no-network}*.test.ts`.

## D2 PUBLICAR NO EDITOR — `src/publish/**`, `src/deploy/**`, `dev/{publish,deploy}-route.ts`

- **Depende de:** D1 marcos 1–2; B1 marco 1 (endereço, `noindex`, `danglingRefs`).
- **Ler:** F7_DESENHO §1–§5, §18–§19; EDITOR §8.8, §9; PLANO_F4 E13; `src/publish/*`; `src/preview/phone*.ts`.
- **Fazer:**
  - **Publicar ▾** (`deploy.publish`; Arquivo › Publicar e Jogo › Publicar como hoje): a janela do Publicar ganha o
    DESTINO (GitHub Pages / Cloudflare / Vercel / Pacote para o itch.io / Arquivo .zip / Só gerar a pasta) e lembra o
    último por projeto (`publish.json`, F7_DESENHO §2). Fluxo depois da 1ª configuração: **1 clique** (Publicar) → janela
    de confirmação com o resumo (**destino**: conta + repositório/script/projeto; endereço; **"repositório PÚBLICO:
    qualquer pessoa pode ver e baixar as músicas e imagens"**; "o repositório guarda só esta versão" — ou, no modo de
    histórico, "o que já foi publicado continua no histórico; para apagar de vez, apague o repositório"; "Esconder dos
    buscadores: ligado"; novos/alterados/removidos; MB na rede; o aviso de direitos da COMO_USAR §3.1; com repositório
    privado + Pages pago: "o SITE continua público para quem tiver o link") → **Publicar agora** → progresso (gerar o
    site, enviar, a hospedagem montando) → **No ar ✓** com o link, **Copiar link**, **QR do site** e "Abrir".
  - **`publish.json` é dado NÃO confiável** (viaja com a pasta do projeto): alvo cuja conta não está no cofre DESTE PC
    volta a "configurar" e a 1ª publicação em cada PC confirma o destino; recurso que existe e não é do Novelo →
    confirmação digitando o nome (do D1).
  - **Contas de publicação** (`deploy.accounts`, página do Backstage pelo ponto de extensão do S0): conectar/esquecer
    por hospedagem; GitHub: "1. Criar o repositório" (abre `github.com/new` com nome e "Public" preenchidos), "2. Criar o
    token" (abre o formulário do token fine-grained PREENCHIDO por URL — nome, descrição, validade, Contents e Pages:
    write — com o passo "Only select repositories › o repositório"; ou "acrescentar este repositório ao token que você já
    tem"), "3. Colar o token": **campo que o navegador NÃO trata como senha** (texto com máscara CSS
    `-webkit-text-security`, fora de `<form>` com envio, nome/ID neutros, `autocomplete="off"`, sem corretor), limpo e
    desmontado depois do envio; o valor vai uma vez ao servidor e nunca volta; depois de colar: botão "Limpar a área de
    transferência" (sobrescreve o item atual) e a frase "se o histórico da área de transferência (Win+V) estiver ligado,
    apague o token de lá". Mostra conta, repositório, validade e "vence em N dias" (aviso a 14 dias); Vercel: "este token
    vale para a sua conta inteira na Vercel"; Cloudflare: a permissão pedida (Workers Scripts: Edit, conta inteira).
  - **Rota `dev/deploy-route.ts`** (F7_DESENHO §3 e §18): `accounts` (GET metadados, POST conectar, DELETE esquecer),
    `plan` (gera/usa o site e devolve o `DeployPlan` + `planId`), `commit` (com o `planId`; exige `Origin` do próprio
    editor — barreira contra engano, não contra programa), progresso em NDJSON redigido, `status`; a guarda de escrita
    vem do despachante (S0); um `commit` por site de cada vez (409).
  - **Endereço do site** lembrado: o build do Publicar recebe o `siteUrl` do alvo (B1) — o link no WhatsApp sai com
    imagem desde a 1ª publicação; domínio próprio opcional (campo "Domínio próprio", grava `CNAME` e o `cname` do
    Pages, com o passo do DNS); **Esconder dos buscadores** (ligado por padrão — pergunta 15).
  - **Testar no celular com o site publicado**: a janela Jogar no Celular ganha "Versão publicada (de <data>)" com o QR
    do endereço; a tela "No ar ✓" mostra o mesmo QR.
  - Tirar o contorno da pasta-sombra (`sanitize.ts`) quando o B1 marco 1 entrar; aviso **"convertendo músicas (só na
    1ª vez)"** quando o cache de áudio está frio (pedido da W8); `spawn` da rota com `env` explícito e mínimo.
  - No PACOTE PORTÁTIL: tudo igual (o cofre fica em `%LOCALAPPDATA%`, fora do pacote e dos projetos); sem Git
    instalado.
- **Pronto quando:** (a) roteiro no Edge (build de produção, servidor com `NOVELO_TEST=1`) com o GitHub FALSO: abrir a
  cópia do SUB → configurar a conta (contado à parte) → **Publicar** → **Publicar agora** = **2 cliques** até começar e
  "No ar ✓" no fim; tempo do clique ao "No ar ✓" com o cache do build quente ≤ 3 min nesta máquina (registrado, com a
  carga); (b) **nunca sem confirmação**: `commit` sem `plan` = 409, `planId` reusado/vencido = 409, site ou cabeça
  remota alterados entre `plan` e `commit` = 409, `commit` sem `Origin` = 403; Ctrl+B, autosave, fechar e reabrir a
  janela e o Enter na janela de confirmação NÃO publicam (o foco começa em Cancelar); (c) **canário** (regra 3) no
  editor inteiro: IndexedDB, `localStorage`, DOM, respostas da rota, `publish.json`, `editor.json`, pasta do site e do
  projeto, logs do servidor — 0 ocorrências; teste de contrato: nenhum `input[type=password]` e nenhum `<form>` com
  envio em volta do campo do token; a bolha "Salvar senha?" do Edge e o histórico da área de transferência são itens
  MANUAIS do AC1 (d); (d) 2ª publicação depois de editar 1 texto: o resumo diz ≤ 5 arquivos alterados e **bytes na rede
  ≤ (pedaço mudado + `build.json` + `retained.json`, no tamanho que o alvo envia — pack comprimido no GitHub, cru no
  Cloudflare/Vercel) + 10 KB** (medido, com o slide editado registrado); (e) `index.html` publicado com `og:image`
  absoluto = o endereço lembrado e `noindex` quando ligado; (f) erros do D1 aparecem com a frase em pt-BR e "o que fazer"
  (token vencido, sem permissão, Pages em privado, Pages não ligado); (g) `publish.json` copiado de "outro PC" (conta
  ausente do cofre) → a janela volta a "configurar" e não publica (teste); o resumo mostra o DESTINO (teste); (h) o
  mesmo roteiro no pacote portátil montado (sem Node no PATH, sem Git) verde; (i) QR do site publicado codifica
  exatamente o endereço (conferido pela API do `qrcode`); (j) nada de número de tarefa nem caminho de documento no build
  (fumaça).
- **Testes:** `test/deploy*.test.tsx`, `test/publish*.test.*` (ampliados), `e2e/F7-D2-publish.ts`,
  `e2e/F7-D2-portable.ts`.

## B1 BUILD E CLI — `cli/src/commands/{build,export,deploy}.ts`, `cli/src/config.ts`

- **Ler:** FORMATO §12; F7_DESENHO §2, §10; `cli/CONTRACT.md` (T11, P04 da F5); CONTRATO_MUDANCAS (GUIDE, E13);
  PLANO_F6 L04 (os trechos dela no `build.ts`/`config.ts` — §2.1).
- **Fazer — marco 1 (onda 1):**
  - `publish.json` (F7_DESENHO §2) lido pelo build com um leitor MÍNIMO próprio (só `siteUrl` e `hideFromSearch` do alvo
    pedido ou do `default`; o resto ignorado): `siteUrl` quando não há `--site-url`/`NOVELO_SITE_URL` (o `CNAME`
    continua valendo); o `PUBLICAR.md` regerado diz o endereço lembrado.
  - **Pedaços com hash no nome** (`<seção>.<n>.<hash8>.json`, listados no `BuildManifest.sections` como hoje —
    emenda de norma no FORMATO §12, §7) e **retenção ancorada na versão PUBLICADA** (F7_DESENHO §10): todo pedaço gerado
    vai para o cache de pedaços do projeto (por conteúdo, no `cacheDir` do build); a pasta de saída leva os pedaços da
    versão nova + os do `build.json` da última versão PUBLICADA do alvo (cópia gravada pelo D1 no "No ar ✓" em
    `<cacheDir>/published/<projeto>/<alvo>.build.json`), listados em `game/retained.json`; sem versão publicada (ou sem
    cache, noutro PC) não há retenção — a recuperação do R1 cobre. `project.json`/`build.json` continuam com nome fixo
    e `no-cache`.
  - **Esconder dos buscadores** (`hideFromSearch`, padrão LIGADO): `<meta name="robots" content="noindex,nofollow">` no
    `index.html` + `X-Robots-Tag: noindex, nofollow` no `_headers` e no `vercel.json` (no GitHub Pages só a meta vale).
  - **`import` fora do site publicado**: o `game/project.json` publicado sai sem `import` (campo OPCIONAL no formato; o
    player não lê) — os nomes dos arquivos originais deixam de ir para a internet.
  - `BuildOptions.danglingRefs: 'warning'` e `checkPublishable` reconhecendo `patches/editor.json` (pedido E13 (3)).
  - Ao terminar o marco 1: os 3 sites construídos de novo viram a NOVA linha de base da F6 (§2.1; o arquiteto de
    plantão grava em `local/` e avisa a F6).
- **Fazer — marco 2 (onda 2; depende de D1 marcos 1–2):**
  - `novelo export <projeto> --zip|--itch [--out]` (o zip e o pacote itch do D1, sem os retidos) e `novelo deploy
    <projeto> [--target <id>] [--yes]` (o `@novelo/deploy`): sem `--yes`, mostra o resumo (com o DESTINO) e pergunta
    s/N **só com TTY** (sem TTY e sem `--yes` → recusa); o cofre só abre nesse modo interativo; com `--yes` o token TEM
    de vir de `NOVELO_<HOST>_TOKEN` (uso em CI) e o cofre não é aberto. **Nunca `--token` na linha de comando.** A CLI
    lê `NOVELO_<HOST>_TOKEN` uma vez e faz `delete process.env[...]` ANTES de qualquer trabalho; todo filho do caminho de
    publicação (o `vite build` do player, a PowerShell do cofre) recebe `env` explícito e mínimo (o do ffmpeg em
    `assets/src/audio.ts`: pedido ao dono, §3).
  - O leitor mínimo do `publish.json` dá lugar ao `validatePublishFile` do D1.
- **Pronto quando:** (a) os 3 jogos construídos de novo: tudo byte a byte igual menos os NOMES dos pedaços, o
  `build.json`, o `retained.json`, a meta `robots`, o `_headers`/`vercel.json` e o `import` ausente do `project.json`
  (diferença listada); 0 nomes de arquivo dos originais no site (varredura); (b) reconstruir depois de mudar 1 slide
  muda SÓ 1 pedaço (nome novo), o `build.json` e o `retained.json`; **com uma versão publicada registrada, N
  reconstruções seguidas SEM publicar mantêm os pedaços dela (retidos) e só eles**; depois de registrar uma nova
  publicada, os retidos da anterior saem na reconstrução seguinte; (c) `novelo build salve` com um `publish.json` de
  teste sai com o `og:image` absoluto e o `noindex`; (d) publicar pelo editor sem a pasta-sombra: tempo do Publicar do
  SUB antes/depois registrado (a sombra custava os links físicos de 963 arquivos); (e) marco 2: `novelo export subteste
  --itch` = o mesmo zip do D1 (hash); `novelo deploy` contra o GitHub falso com `--yes` + variável e sem (a pergunta
  aparece com TTY falso; "n" não envia nada; sem TTY recusa); canário com argv E ambiente de cada filho (0 ocorrências);
  `process.env` sem a variável depois da leitura (teste).
- **Testes:** `cli/test/{build-f7,export,deploy}*.test.ts`.

## R1 REPUBLICAR SEM MISTURAR VERSÕES — `runtime/src/dom/version-recovery.ts`, `player/src/version/**`

- **Por quê:** com 1 clique o autor republica muito mais; hoje um jogador no meio da partida pode receber o pedaço
  novo com o `build.json` velho (slide faltando) — o `PUBLICAR.md` pede para avisar todos e esperar 10 min.
- **Arquivos em comum com a F6** (§2.1): a fonte de slides (`game.ts`) é da L02 e o player (`src/**`, `index.html`) da
  L04 enquanto estiverem abertas — a R1 escreve nos arquivos NOVOS dela e pede os ganchos.
- **Fazer:** na fonte de slides, 404 de um pedaço ou slide ausente no pedaço → reler `build.json` SEM cache (uma vez
  por troca), trocar o manifesto e repetir; o jogo continua NO MESMO slide com o MESMO estado e um toast "Jogo
  atualizado"; slide que não existe mais → `redirects` (como no save) ou a tela de falha com "Voltar ao título" (nunca
  tela preta, ARQUITETURA §13). O service worker passa a ver a versão nova no próximo carregamento e oferece
  "Atualizar" fora de um slide de fala. **Caches**: na troca de versão e ao "Baixar capítulo" de novo (`offline.ts`),
  sair do `novelo-game-data` e do cache offline os pedaços que nem o `build.json` novo, nem o `retained.json`, nem outro
  capítulo baixado citam. **`index.html` aberto por `file://`**: bloco ESTÁTICO no HTML (sem script embutido —
  compatível com a CSP `script-src 'self'` da L04) com a mensagem em pt-BR ("este jogo precisa de um endereço da
  internet — use o Testar no navegador ou publique"), invisível no começo e mostrado por uma animação CSS com atraso
  (~1,5 s); o módulo do player o REMOVE ao iniciar (sem módulo = mensagem aparece; com módulo = nunca pisca).
- **Pronto quando:** (a) e2e do player (Edge, Android emulado): sessão aberta na versão A; o site troca para B
  (servidor estático do teste); navegar até um slide de pedaço mudado → mostra o slide de B, 0 erros, estado `toEqual`
  ao de antes da troca; com a retenção (B1) o pedaço de A ainda serve e nada é relido; sem retenção, a recuperação
  acontece em ≤ 1 releitura; (b) os 3 jogos jogados de novo nos roteiros da W7 sem regressão; (c) `file://` mostra a
  mensagem (Edge) com a CSP da F6 ligada e nenhum erro de console além do bloqueio do módulo; por `http://` a mensagem
  nunca aparece (captura aos 0, 500 e 2.000 ms); (d) happy-dom com duas versões: depois de "Baixar capítulo" de novo,
  o cache só tem os pedaços citados (contados).
- **Testes:** `runtime/test/dom-f7-version.test.ts` (happy-dom), `player/test/version*.test.ts`,
  `player/test/e2e-f7-version.test.ts` (Edge, Android emulado).

## I1 IMPORTADOR NO NAVEGADOR (núcleo puro) — `importer/src/**` (menos `profiles/**`)

- **Ler:** ARQUITETURA §4, §9; `importer/CONTRACT.md` (núcleo, `pkg/zip.ts`, "Pendências"); F7_DESENHO §11.
- **Fazer (marco 1 primeiro):**
  - **Núcleo puro** (`./core`, conferido pelo `tsconfig.src.json`): `blobByteSource(blob)` (fatias, sem carregar o
    arquivo) ao lado do `fileByteSource` (que fica na entrada Node); **SHA-256 pelo `crypto.subtle.digest`** no ponto de
    leitura assíncrono (o `ZipReader.read` já é assíncrono; global no Node ≥ 19 e no Worker em contexto seguro —
    `localhost`/`127.0.0.1` são), o hash passado ao `registry.add` (ou digest injetável); a implementação pura fica só
    como reserva (teste cruzado: mesmos `AssetId`); `DataDirSource` (`list`/`read`) no lugar do `readdirSync`/
    `readFileSync` (Node: pasta; navegador: `FileSystemDirectoryHandle` só leitura); perfil como DADO
    (`MacroRuleProfile` já validado — o Worker NÃO importa `BUILTIN_PROFILES`); **mídia em FLUXO**: `ImportOptions.sink`
    recebe cada asset (bytes transferíveis) assim que é registrado, sem o registro guardar os bytes; `writeProject`
    continua na entrada Node usando o mesmo `sink`. `context.ts` é CEDIDO à I1 (§3).
  - **Worker** de referência (`importer/src/worker.ts`, módulo de Worker puro) com progresso por slide (`{capítulo,
    slide, de}`), cancelamento (sinal + `terminate`) e o relatório no fim; o editor (I2) só hospeda.
  - **Gerador de `.pptx` SINTÉTICO** (`test/gen/`): N slides, imagens geradas, hyperlinks, ações, transições, animações,
    mídia, um perfil sintético — para os testes de todas as tarefas da F7 e para o roteiro do amigo (AC1).
  - Pedido do L1 (é arquivo da I1): trocar em `pkg/package.ts` o nome de arquivo original citado por um genérico.
  - Medida do **marco 1 = go/no-go do Worker** (regra 6), com a métrica DEFINIDA: tempo = só a importação (sem o
    verificar), mediana de 3, Node e Edge NA MESMA RODADA; memória do Edge = `PrivateMemorySize64` do processo
    RENDERIZADOR da aba (pid pelo CDP `SystemInfo.getProcessInfo`), amostrado a cada 250 ms, menos a linha de base antes
    de escolher o arquivo (o `JSHeapUsedSize` da página não enxerga o Worker dedicado nem os `ArrayBuffer`s); Node =
    `process.resourceUsage().maxRSS`. Casos: **ep2** (293 MB) e o **SUB inteiro** (menu + 3 capítulos + `Data/`, pelo
    handle da pasta do jogo), ambos LIDOS por `File`/handle (skipIf). **Um limiar só**: passou em TODOS os tetos do (b)
    → Worker; reprovou em qualquer um → plano B registrado: a mesma importação no servidor local (Node) com o arquivo
    enviado em fluxo para uma pasta temporária (custo: 1 cópia do original no cache).
- **Pronto quando:** (a) CLI `novelo import` dos 3 jogos com o núcleo novo: projeto, seções e relatório (menos a data)
  byte a byte iguais aos de antes; (b) Worker no Edge (build de produção): **ep2 ≤ 2× o Node da mesma rodada e
  memória ≤ 1 GiB** (Node 17/10: 10,6–11,6 s, `maxRSS` 412 MiB); **SUB inteiro ≤ 2× o Node da mesma rodada e memória ≤
  1,25 GiB** (Node: 26,6 s, `maxRSS` 606 MiB); JANTAR ≤ 2×; (c) bytes de mídia retidos pelo importador a qualquer momento
  ≤ 64 MiB (contador do `sink`; hoje ~346 MiB no ep2 quando grava); (d) cancelar responde em ≤ 1 s; (e) original
  intacto: sha256 + data de modificação antes = depois; (f) Worker com bundle ≤ 250 KB gzip (medido hoje: 170 KB COM os
  3 perfis — sem eles, menos) e 0 perfis dos jogos no bundle (varredura do L1); (g) 0 `node:*` no núcleo (typecheck de
  pureza); (h) `AssetId` iguais pelo `crypto.subtle`, pelo `node:crypto` e pela reserva pura (teste cruzado).
- **Testes:** `importer/test/{core-pure,stream,sha256,datadir}*.test.ts`, `importer/test/gen-*.test.ts`,
  `importer/test/e2e-worker-real.test.ts` (opt-in, projeto `importer-e2e`).

## I2 IMPORTAR NO EDITOR — `src/import/**`, `dev/import-route.ts`

- **Depende de:** I1 marco 1. **Ler:** EDITOR §8.2–§8.4; F7_DESENHO §11, §18; `io/{open,new-project,migration}.ts`.
- **Fazer:**
  - **Arquivo › Abrir › Importar do PowerPoint…** (`import.pptx`; também arrastar um `.pptm/.pptx/.ppsm` para a tela
    inicial): um ou mais arquivos (um por capítulo, na ordem escolhida) OU — preferido para jogos com vários arquivos —
    **UM handle da pasta do jogo** (uma permissão só leitura; `Data/` e os capítulos descobertos dentro dela), perfil
    (**Genérico — recomendado**; "O do projeto" ao reimportar, que vem do SERVIDOR pelo caminho do catálogo, nunca
    embutido no bundle; "Arquivo de perfil…"), nome do jogo → importa no Worker com progresso e Cancelar → abre o projeto
    **"em migração"** com o **Relatório da importação** (painel: avisos por código de `WARNING_CODES` com o texto
    pt-BR, contagens, clique leva ao slide) e o `import/report.html` gravado.
  - **Gravar**: no servidor (pacote/repositório) pela rota `dev/import-route.ts` (todo `begin`/`file`/`finish`/`abort`
    passa pela guarda do despachante) — pasta TEMPORÁRIA `<id>.importando-<ULID>` e troca ATÔMICA no fim (falha em
    qualquer passo = nada pela metade); numa pasta do computador (`directory`), o mesmo com o handle. Guardas: destino
    nunca contém `.ppt*`/`.pps*` nem `Data/`; no `directory`, `destino.resolve(original)` tem de ser `null`; caminhos
    permitidos = os de um projeto (`project.json`, `chapters/**`, `data/**`, `assets/<hash>.<ext>`, `import/**`,
    `editor.json`).
  - **Reimportar do PowerPoint** (`import.reimport`) num projeto "em migração": reabre os arquivos pelos handles
    guardados (IndexedDB, por `uid`; o IndexedDB é POR ORIGEM — se o lançador cair noutra porta, os handles somem e o
    editor pede de novo conferindo nome e tamanho com `import.sources`), mantém `editor.json` e `patches/`, reaplica
    `patches/editor.json` (como a CLI desde a W5); em `owned` recusa e oferece "Importar como cópia".
- **Pronto quando:** (a) roteiro no Edge (build de produção): `.pptx` sintético do gerador (I1) → projeto aberto em
  migração com o relatório em ≤ **6 cliques** (contados) e válido (`novelo verify` sem erro); **contados também** (skipIf):
  a importação do JANTAR e a REIMPORTAÇÃO do SUB pela pasta do jogo (cliques + pedidos de permissão registrados; meta:
  Reimportar = 1 clique + 1 permissão por sessão); (b) cópia do JANTAR (skipIf): importado pelo editor = importado pela
  CLI (mesmo `project.json`/seções, menos a data); (c) falha injetada em cada passo da gravação → nenhuma pasta de
  projeto parcial visível; (d) editar um texto → Salvar → Reimportar → a edição continua; projeto `owned` → recusa com
  "Importar como cópia"; (e) a guarda recusa uma pasta de destino com um `.pptm` dentro (teste) e o original continua
  intacto (sha256); (f) a interface não trava: nenhuma tarefa longa > 100 ms na thread principal durante a importação
  do ep2 (Long Tasks); (g) no pacote portátil, o mesmo roteiro verde; (h) troca de porta simulada → o editor pede de
  novo e confere nome + tamanho (teste).
- **Testes:** `test/import*.test.*`, `e2e/F7-I2-import.ts`, `e2e/F7-I2-portable.ts`.

## U1 EDITOR SEM INSTALAR — o portátil que se atualiza — `launcher/**`, `dev/update-route.ts`, `src/update/**`

- **Decisão de partida** (§6, pergunta 4): o editor continua sendo o **pacote portátil** (sem instalar nada: extrair e
  dois cliques), agora com **atualização automática assinada**; a PWA do editor e um instalador foram avaliados e NÃO
  entram na F7 (tabela em F7_DESENHO §13).
- **Fazer:**
  - **Manifesto de atualização** (F7_DESENHO §12): `novelo-update.json` com versão, `keyId`, notas em pt-BR, as
    PARTES do pacote (`node`, `fonts+sharp`, `app`) com tamanho e sha256 e `mirrors` (endereço principal + reserva),
    assinado com **Ed25519** (`node:crypto`); **duas chaves públicas embutidas** (a ativa e uma RESERVA guardada
    offline pelo Erick) — um manifesto assinado pela reserva pode revogar a ativa, sem zip novo.
  - **Chave privada**: criada SÓ pelo Erick com comando explícito (`node packages/editor/launcher/package.ts
    --init-key`), cifrada (PKCS#8 com senha pelo `node:crypto`) e guardada FORA do repositório (`%LOCALAPPDATA%\Novelo\
    signing\`); `--release <versão>` nunca cria chave, pede a senha só com TTY e RECUSA assinar se a varredura de
    privacidade (L1) achar algo nas partes; os testes usam um par EFÊMERO em pasta temporária e um teste confere que o
    script recusa gravar chave sob a raiz do repositório.
  - **Servidor de atualização FALSO** (`launcher/testing/`, da U1): estático + assinatura com a chave efêmera.
  - **Aviso "Versão nova do Novelo"** (`app.update`): conferido ao abrir (no máximo 1× por dia; desligável em Opções;
    só um GET, sem dados do usuário, transporte próprio sem credencial); a barra de status mostra "Versão nova (0.9) — O
    que mudou · Atualizar"; NUNCA instala sozinho.
  - **Atualizar agora**: baixa SÓ as partes que mudaram (editor sozinho ≈ 1,25 MiB; com Node novo ≈ 40 MB), confere
    assinatura e sha256, extrai numa pasta irmã (`versoes/<versão>`) — as partes iguais por **link físico** (`fs.link`,
    NTFS; cópia se falhar) —, troca o `atual.txt` e reinicia; mantém só a versão atual e a anterior (as mais velhas são
    apagadas); a anterior fica para **Voltar à versão anterior** (só para ela, e só se a assinatura dela ainda confere);
    os projetos (`Documentos\Novelo`) não são tocados. Todo pedido de escrita da rota (Atualizar, Voltar, desligar nas
    Opções) passa pela guarda do despachante.
  - Arquivos gravados pelo próprio Node não ganham a marca da internet: só o 1º zip pede "Desbloquear". **O amigo
    recebe UM zip novo** (o 1º com o atualizador, layout `Novelo.cmd` + `atual.txt` + `versoes/`) antes de a "Versão nova
    do Novelo" valer para ele.
- **Pronto quando:** (a) servidor de atualização FALSO: o aviso aparece em ≤ 5 s depois de abrir; "Atualizar" com só
  o editor mudado baixa ≤ 2,5 MB (meta revista em 19/10; era 2 MB) e reabre na versão nova em ≤ 30 s; com Node mudado, o pacote inteiro; espaço em disco
  depois de 3 atualizações ≤ pacote + 2 × `app` (links físicos, medido); (b) manifesto adulterado, assinatura de outra
  chave, chave revogada, parte com sha256 diferente, versão MENOR → recusados com frase clara e nada muda (testes); (c)
  sem rede / sem endereço: silêncio, 0 erros; desligado nas Opções: nenhum GET (teste); principal fora do ar → usa o
  `mirror` (teste); (d) hash da pasta de projetos antes = depois de atualizar e de voltar; (e) os arquivos novos não têm
  `Zone.Identifier` (conferido pela PowerShell `Get-Item -Stream`); (f) zip ≤ 60 MB (hoje 57,7); (g)
  `e2e/E02-portable.ts` verde; (h) Atualizar/Voltar pedidos sem a guarda → 403 (contrato do S0 cobre a rota).
- **Testes:** `test/update*.test.ts`, `test/launcher*.test.ts`, `e2e/F7-U1-update.ts`.

## M1 FERRAMENTAS DE IMAGEM — `src/image-tools/**`, `src/doc/commands/image-tools.ts`

- **Ler:** EDITOR §3.2 (Formato da Imagem), §8.4 (migração), §8.6 (assets novos); FORMATO §6.1 (`ImageRef`,
  `ColorOp`); F7_DESENHO §14.
- **Fazer:** **Remover Plano de Fundo** (`picture.removeBackground` — já planejado na faixa): como no PowerPoint —
  sugestão automática (preenchimento a partir da BORDA com tolerância de cor em Lab, calculado só nos pixels VISITADOS
  ou por tabela, borda suavizada de 1–2 px) + **Marcar Áreas para Manter / Remover** (traços que viram sementes) +
  Manter Alterações / Descartar; roda num Worker sobre `ImageData` (`OffscreenCanvas`); o resultado é um ASSET NOVO (PNG
  com alfa, por hash, pelos `PendingAssets`), o objeto passa a apontar para ele numa entrada de desfazer; **Redefinir
  Imagem** volta ao original (pelo `derivedFrom` proposto ao formato — §7; contorno: guardar a origem em `editor.json` e
  Ctrl+Z). **Num projeto "em migração"** o asset novo é mudança ESTRUTURAL (EDITOR §8.4, `io/migration.ts`): o Salvar
  pede **Concluir migração**, como o "Alterar Imagem…" de hoje — a ferramenta avisa ANTES de aplicar ("para guardar,
  este projeto vai deixar de ser reimportado do PowerPoint"). **Cor Transparente com tolerância** (se o formato aceitar
  o campo — §7; senão continua a exata de hoje). **Cortar para Proporção** (1:1, 4:3, 16:9, 9:16) no Cortar existente.
  **Pasta do computador**: `colorOps` assadas EXATAS no navegador (`src/image-tools/bake-folder.ts`: canvas + a função
  pura `@novelo/assets/color-ops`; a chamada em `io/assets.ts` é pedida à L01 — §2.1), fim do "cores aproximadas" (E08).
- **Pronto quando:** (a) 20 imagens SINTÉTICAS (fundo liso, gradiente, ruído; formas com borda suavizada, buracos,
  cor parecida com o fundo) com a máscara verdadeira: IoU ≥ 0,97 só com a sugestão e ≥ 0,99 com ≤ 3 marcas (medido);
  (b) imagem de 2500×2496 em ≤ 1,5 s no Worker (Edge, produção), medida com uma sintética E com um fundo real do SUB
  (skipIf, lido de `local/`), e nenhuma tarefa longa > 50 ms na thread principal; (c) asset novo com `hasAlpha: true`,
  1 entrada de desfazer, sobrevive a Salvar/reabrir e ao Publicar (WebP com alfa no site); Redefinir volta ao original;
  num projeto em migração, o aviso aparece antes e o Salvar pede Concluir migração (teste); (d) pasta do computador:
  decodificando com `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })`, diferença
  média ≤ 2/255 contra a variante do servidor nas 4 famílias de `colorOps` dos jogos, com o erro dos pixels
  semitransparentes informado à parte; (e) bundle do editor + ≤ 30 KB gzip; nenhuma dependência nova.
- **Testes:** `test/image-tools*.test.ts` (máscaras sintéticas, puro), `e2e/F7-M1-remove-bg.ts`.

## A1 ARTES MELHORES — TROCA EM LOTE — `src/art-swap/**`, `src/doc/commands/art-swap.ts`

- **Por quê:** DECISOES #18e autorizou usar as artes melhores do PowerPoint de artes do SUB; a análise achou os pares
  por dHash. O mesmo fluxo serve a qualquer autor que refez as artes ("troquei os desenhos — põe os novos no jogo todo").
- **Depende de:** I1 marco 1 (ler `ppt/media/*` de um `.pptx` com o `ZipReader` do núcleo, só leitura); a parte de
  PASTA de imagens começa já. M1 macia (Redefinir Imagem com `derivedFrom`).
- **Projeto "em migração"** (pergunta 10, padrão REVISTO): assets novos são mudança ESTRUTURAL (EDITOR §8.4) e o
  importador de hoje sobrescreve `project.assets` com o registro DEPOIS de aplicar os patches — uma troca gravada como
  patch NÃO sobreviveria à reimportação. Padrão: **a troca só é gravada depois de "Concluir migração"** (a janela
  oferece "Concluir migração e trocar" ou "Trocar numa cópia do projeto"). A alternativa (a troca sobreviver à
  reimportação) custa um passo novo na I1 e um pedido ao dono de `io/migration.ts` (F7_DESENHO §15) — só se o Erick
  escolher.
- **Fazer:** **Trocar por versões melhores…** (`picture.betterVersions`; Formato da Imagem › Alterar Imagem ▾ e menu
  da imagem; Jogo, por pedido): origem = pasta de imagens OU um `.pptx/.pptm` (só leitura) → para cada imagem do
  projeto e cada candidata: **dHash 64 bits** (9×8 em cinza) + proporção + tamanho; par quando a proporção difere ≤ 3 %
  e a distância ≤ 5 (os números da análise); proposta MARCADA por padrão só quando a candidata é MAIOR que o
  `displayMax` atual (ou vetorial) e a distância ≤ 3; **grade de revisão** (atual × candidata, onde é usada — N objetos
  em M slides —, resolução, "vetor"), marcar/desmarcar; **Aplicar** = 1 entrada de desfazer: assets novos (hash),
  troca do `asset` em TODAS as referências (`collectImageRefs`), mantém `crop`, `colorOps`, `stretchInsets`, e grava
  `svg` quando há o vetorial.
- **Pronto quando:** (a) puro, imagens SINTÉTICAS (redimensionadas, recomprimidas, levemente cortadas × imagens
  diferentes): precisão 100 % e revocação ≥ 95 % no limiar padrão; (b) cópia do SUB (com a migração concluída NA CÓPIA)
  + o PowerPoint de artes (skipIf, `local/art-sources.json`): propõe MARCADOS os ≥ 10 pares maiores da análise (fundos
  2500×2496 e inimigos), 0 pares menores ou iguais marcados (os 4 menores e os 9 recomprimidos ficam desmarcados ou
  fora); (c) depois de aplicar: integridade sem erro, fidelidade (checagem de sanidade) sem achado novo nos slides
  tocados (caixas iguais), build com as variantes refeitas (contadas) e o peso publicado registrado; (d) num projeto em
  migração, Aplicar não grava nada sem a escolha (Concluir migração / cópia) — teste; depois, a troca sobrevive a
  Salvar/reabrir e ao Publicar; desfazer devolve o documento igual (`toEqual`).
- **Testes:** `test/art-swap*.test.ts`, `e2e/F7-A1-swap.ts`.

## L1 PRIVACIDADE E PUBLICAÇÃO DA ENGINE (MIT) — perfis, varredura, checklist

- **Ler:** DECISOES #15 e "menores"; DIRECAO #25–#28; CLAUDE.md (inegociáveis 2–4); F7_DESENHO §16.
- **O que o L1 resolve e o que não resolve:** mover os perfis tira do repositório o MAPA completo das regras por slide
  dos jogos, NÃO todos os nomes: o código portado do VBA (`packages/modules`, `format/src/game-functions.ts`, as ações
  do importador) usa nomes estruturais dos jogos (§0). Se eles podem ir para o repositório público é a pergunta 13
  (padrão: sim, são identificadores — menos os que forem nome de pessoa).
- **Fazer:**
  - **Linha de base JÁ** (1º passo): a varredura roda sobre `git ls-files` e grava o relatório POR CLASSE (só contagens
    e caminhos, nunca o texto achado) em `local/.cache/privacy/`; o `docs/PUBLICAR_ENGINE.md` lista cada arquivo com
    achado da classe A, o DONO e o pedido (formato — arquiteto da F6; `importer/src/pkg/package.ts` — I1;
    `editor/src/doc/commands/assets.ts` — arquiteto do editor; docs — arquiteto; `DECISOES.md` — só o Erick) ou a
    entrada explícita na lista de permissões.
  - **Perfis dos jogos para `local/profiles/`** (`subteste.json`, `salve.json`); `BUILTIN_PROFILES` = `{ generic }`;
    `local/games.json` passa a `"profile": "profiles/<jogo>.json"` (relativo à pasta do catálogo, `local/` — o
    `resolveImportProfile` resolve contra ela; `local/profiles/…` viraria `local/local/…`); os 8 arquivos de teste que
    CARREGAM os perfis dos jogos (§0) passam a perfis SINTÉTICOS (`test/fixtures/profiles/*.json`, nomes inventados que
    exercitam as mesmas regras: números de slide no nome, `advance`, `handler`, `textRoles`, `moduleControlled`); os
    `*-real` leem `local/profiles` com skipIf.
  - **Varredura de privacidade** (`tools/privacy`): dicionário montado de `local/` com CLASSES —
    **A (bloqueia)**: textos com ≥ 3 palavras dos 3 projetos, nomes de personagens/falantes/etiquetas, nomes de arquivo
    dos originais, da `Data/` e do PowerPoint de artes, AssetIds (16 hex) e sha256 dos assets, caminhos `C:\Users\…`,
    e-mails; **B (relata; bloqueia só se a pergunta 13 for "não")**: nomes de macro/forma/variável dos perfis,
    identificadores de `import/vba/**`; cruzamento B × nomes de pessoa (classe A) bloqueia. Alvos: a árvore candidata
    (versionados + o que a exportação levaria) E o que é DISTRIBUÍDO — `packages/editor/dist`, o zip portátil, cada
    parte da atualização (a U1 chama antes de assinar), o bundle do Worker do importador, um site publicado de exemplo
    (sintético). Relatório por classe e por ocorrência; lista de permissões explícita e curta (títulos dos jogos e
    números de slide nos docs — pergunta 7).
  - **Exportação pública** (`node tools/privacy/src/export.ts`): uma PASTA (ou zip) com a árvore permitida, pronta
    para o Erick criar um repositório NOVO com 1 commit (o histórico atual tem os perfis — nunca é publicado); o agente
    não faz `git` nenhum. Para rodar o portão na árvore exportada SEM `npm install`: montar um `node_modules` NOVO
    nela — junções dos pacotes de TERCEIROS para o `node_modules` do repositório e `@novelo/*` para os pacotes
    EXPORTADOS (as junções de hoje apontam por caminho ABSOLUTO para os pacotes originais e dariam verde falso); teste de
    sanidade: `import.meta.resolve('@novelo/format')` cai dentro da árvore exportada.
  - `docs/PUBLICAR_ENGINE.md`: o checklist (abaixo) com o passo a passo do Erick; `THIRD_PARTY.md` gerado do
    `package-lock.json` (licença de cada dependência; o `ffmpeg-static` GPL só como ferramenta de desenvolvimento, nunca
    distribuído — DEPENDENCIAS); `LICENSE` MIT já existe.
- **Checklist da publicação pública** (cada item medido/conferido pelo `tools/privacy` ou por teste):
  1. 0 ocorrências da classe A na árvore exportada (inclusive fixtures, snapshots, comentários, docs); classe B
     conforme a pergunta 13.
  2. Nenhum perfil dos jogos, `games.json`, relatório, render, `.pptm`, mídia dos jogos ou chave na árvore.
  3. Fixtures só sintéticas (`format/fixtures/{minimal,vn}`, gerador de `.pptx`), imagens geradas.
  4. Nenhuma fonte da Microsoft/Monotype (nem `.fntdata`) — varredura por nome e por assinatura de arquivo.
  5. Histórico NOVO (1 commit); `.gitignore` com `local/`; nada de arquivo `nul` ou de cache na raiz (hoje há um `nul`
     solto, não versionado, de 17/10 — avisar o dono).
  6. `README.md` sem caminho local nem dado pessoal; e-mail do autor só o noreply (COMO_USAR §3.2).
  7. Licenças: `LICENSE` (MIT), `THIRD_PARTY.md`, licenças das fontes (OFL/Apache) citadas.
  8. Portão GLOBAL verde NA ÁRVORE EXPORTADA, com o `node_modules` montado como acima, sem `local/` (os testes com
     dados reais pulam — contados).
  9. O que é distribuído (bundles, portátil, partes da atualização) passa na varredura.
- **Pronto quando:** (a) `novelo import` dos 3 jogos com os perfis de `local/profiles`: projetos byte a byte iguais
  aos de antes (e `novelo import <jogo> --no-write` verde depois da troca no catálogo); (b) portão do importador verde
  sem `local/` (pasta renomeada numa cópia) e com ele; (c) linha de base gravada e, na árvore exportada, 0 ocorrências da
  classe A com os pedidos aplicados ou as entradas de permissão aceitas pelo Erick (o que faltar fica LISTADO com dono —
  o L1 não edita arquivo dos outros); a varredura acha 100 % de uma lista de 50 "vazamentos plantados" sintéticos (das
  duas classes) numa árvore de teste; (d) portão GLOBAL verde na árvore exportada (contagem de pulados registrada;
  `import.meta.resolve` conferido); (e) o checklist completo em `docs/PUBLICAR_ENGINE.md`, com o resultado de cada item.
- **Testes:** `tools/privacy/test/*.test.ts`, os testes do importador reescritos.

## AC1 ACEITAÇÃO DA F7 — `e2e/F7-AC1-*.ts`

- **Depende de:** todas.
- **Fazer / pronto quando (medido):**
  - **(a) O caminho do Erick** (automatizado contra o GitHub FALSO, servidor com `NOVELO_TEST=1`; build de produção do
    editor, cópia do SUB): abrir → corrigir um texto → Publicar › GitHub Pages → Publicar agora → No ar ✓ → Copiar link;
    contando: **≤ 2 cliques** do Publicar ao envio (depois da conta configurada), site no repositório falso = o site
    local menos os excluídos (hashes), `og:image` absoluto e `noindex`, link do QR = o endereço; o 2º envio só com o que
    mudou e o repositório com 1 commit; 3 rodadas verdes seguidas.
  - **(b) O caminho do amigo** (pacote portátil montado e extraído fora do repositório, sem Node no PATH): Importar do
    PowerPoint (o `.pptx` sintético do gerador E, skipIf, o original do JANTAR pelo caminho do catálogo, SÓ LEITURA, com
    sha256 antes = depois) → editar uma fala → Publicar › Arquivo .zip (e Pacote para o itch.io) → o zip servido por um
    servidor estático abre e joga no Edge emulado (Android 800×360, toques reais) do começo ao fim do capítulo
    sintético, 0 erro de console/HTTP; o mesmo zip num iframe de outra origem com o `sandbox` do itch (saves voltam
    depois de recarregar).
  - **(c) Sem regressão**: roteiros do E14 e a aceitação da F5 (V08) verdes; os 3 jogos nos roteiros da W7; portão
    GLOBAL verde; contrato das guardas (S0) e "sem rede" verdes.
  - **(d) Revisão adversarial** (segurança do token e da confirmação, guardas do servidor, originais somente leitura no
    navegador, privacidade, licenças, DIRECAO) e a seção F7 do `docs/TESTE_COM_PESSOAS.md` — MANUAL: o Erick cria o
    repositório e o token pelos botões do editor (conferindo se **Contents + Pages** bastam para ligar o Pages — senão,
    o passo "ligue o Pages uma vez" ou Administration —, e fixa o modelo do token); publica o SUB de verdade e manda o
    link para um Android de verdade (código-fonte com `noindex`); confere `edge://settings/passwords` SEM entrada de
    localhost e o histórico da área de transferência; numa OUTRA conta do Windows, o arquivo do cofre não abre; cria a
    chave de assinatura (`--init-key`) e guarda a reserva offline; o amigo recebe o 1º zip com o atualizador, importa um
    `.pptm` dele, publica num `.zip` e sobe na hospedagem que quiser; depois, atualiza pela "Versão nova do Novelo".
- **Situação (W15, 22/10/2026 — AC1): FEITA no que é automatizável.** (a) `e2e/F7-AC1-erick.ts`: **3 rodadas verdes
  SEGUIDAS** (27/27 ×3, processos novos; 2 cliques do Publicar ao envio; "No ar ✓" em 39–43 s contra o GitHub falso; o
  2º envio com 3 arquivos / 33 KB e o repositório com 1 commit); (b) `e2e/F7-AC1-friend.ts`: **28/28** (o zip do `npm
  run portatil` extraído fora do repositório, sem Node/Git; o `.pptx` sintético e o ORIGINAL do JANTAR com sha256
  igual; o zip jogado do começo ao fim no Android emulado; o pacote do itch num iframe de outra origem com os saves de
  volta); (c) E14 6/6, V08 (6 roteiros), L11 (3 roteiros), os 3 jogos nos 10 roteiros da W7, guardas + "sem rede",
  portão GLOBAL VERDE (428 arquivos / 5.965 testes); (d) canário 0 em 12 lugares (inclusive os processos filhos), a confirmação que não se pula,
  117 escritas "de fora" = 403 no servidor do pacote, originais somente leitura no navegador (I2 A/G/H 18/18), o
  atualizador verde (parte `app` 2,46 MB) — o MANUAL em `docs/TESTE_COM_PESSOAS.md` §10. Placar: `node
  packages/editor/e2e/F7-AC1-run.ts`; registro: `docs/CONTRATO_MUDANCAS.md`, "W15 — AC1"; detalhe: `packages/editor/CONTRACT.md`, "AC1".
- **Correção final (W15, 22/10/2026):** as 3 revisões independentes (segurança, privacidade, produto) acharam 1 major
  (o pacote portátil distribuído SEM os avisos de licença — Node.js, libvips/LGPL, o código do editor) e 13 minors;
  todos corrigidos (o "~4 s" no começo do Publicar do JANTAR fica registrado como já conhecido). Avisos agora no
  portátil (`node/LICENSE` oficial da mesma versão, `THIRD_PARTY.txt` ×3, `LICENSES.txt` do player; o empacotador falha
  sem eles) e em todo site (`LICENSES.txt`). Os roteiros afetados de novo: (a) 3 rodadas verdes seguidas (27/27 ×3), (b) 30/30, D2-portable, U1 (parte `app` 2,47 MB), guardas e E14 6/6 verdes; portão GLOBAL VERDE (436 arquivos / 5.995 testes) — `docs/CONTRATO_MUDANCAS.md`,
  "W15 — AC1: correção final".

## 4. Riscos e o que já foi decidido para eles

| # | Risco | Decisão |
|---|---|---|
| 1 | Token vazando (log, site, projeto, commit, IndexedDB, processo filho, gerenciador de senhas, área de transferência) | token só no servidor, cifrado por DPAPI via `-EncodedCommand` (o `-Command -` vazava — medido), nunca volta à página; redator em toda saída e na saída dos filhos; ambiente limpo; campo que não é "senha"; canário em cada tarefa (regra 3) |
| 2 | Publicar sem querer (autosave, Enter, clique duplo, agente, teste esquecido) | duas fases com `planId` de uso único amarrado ao hash do site e à cabeça remota; foco em Cancelar; cofre real recusado em teste; CLI sem TTY recusa e `--yes` não abre o cofre; regra nova do CLAUDE.md (regras 2 e 4) |
| 3 | 1º envio do SUB bater no limite secundário do GitHub (866 binários > 500 criações/hora) | git por HTTP inteligente: 1 requisição com o pack; a API REST só para conferir e ajustar o Pages |
| 4 | Repositório público expõe músicas/imagens de terceiros — e PARA SEMPRE no histórico; derrubada (DMCA/suspensão) na mesma conta da engine derruba as atualizações do portátil | commit SEM pai por padrão (o repositório guarda só a versão atual; o GitHub ainda pode guardar objetos soltos por um tempo — apagar de vez = apagar o repositório); aviso "PÚBLICO" e de histórico na confirmação; `noindex`; Cloudflare no mesmo menu; conta/organização separada para os jogos (pergunta 1); `mirrors` assinados na atualização (pergunta 5) |
| 5 | F6 e F7 ao mesmo tempo nos mesmos arquivos (`project-server.ts`, `src/app`, `src/io`, `game.ts`, `player/**`, `build.ts`) e na linha de base "byte a byte" dos sites | tabela §2.1: a dona da F6 manda enquanto aberta; F7 em arquivo novo + gancho pedido; B1 marco 1 publica a NOVA linha de base antes e a F6 compara normalizando pelo `build.json` |
| 6 | Formato: os campos propostos (§7) dependem do arquiteto do formato de plantão | todos opcionais (sem `novelo/2`); cada tarefa tem o contorno escrito (M1: origem em `editor.json`; B1: a emenda de norma dos nomes não muda tipo; o `import` fora do site é campo já opcional) |
| 7 | Importar 293 MB (ou o SUB inteiro, 570 MiB de mídia) no navegador estoura memória | mídia em fluxo (≤ 64 MiB retidos), fonte `Blob` por fatias, `crypto.subtle`; go/no-go medido no marco 1 da I1 com o SUB inteiro e métrica definida; plano B no servidor |
| 8 | Original modificado pelo navegador | arquivo/pasta só leitura, guarda do destino (`resolve`), sha256 + data antes/depois nos testes reais |
| 9 | Hospedagens mudam APIs e limites | limites num lugar só (`@novelo/deploy/limits`) com a data da conferência; hospedagens falsas versionadas; o Cloudflare pela API DOCUMENTADA (Workers com estáticos) com o Worker mínimo de reserva |
| 10 | Cloudflare exige subdomínio `workers.dev` criado no painel e a Vercel Hobby não aceita > 100 MB | o assistente detecta e explica antes de enviar; o SUB vai para GitHub Pages ou Cloudflare |
| 11 | Atualização do portátil adulterada, chave vazada ou perdida | Ed25519 + sha256 por parte, versão nunca menor, `keyId` + chave de RESERVA offline com revogação, chave privada só do Erick, cifrada e fora do repositório; pasta irmã com volta à anterior |
| 12 | itch.io: iframe de outra origem (armazenamento particionado, service worker) | teste com iframe `sandbox` de outra origem (AC1 b); saves no IndexedDB da origem do itch; PWA não se aplica lá (aviso no passo a passo) |
| 13 | Jogador no meio de uma partida durante a republicação | pedaços com hash + retenção da versão PUBLICADA (B1) + o plano nunca remove o que o `build.json` publicado cita (D1) + recuperação de versão (R1) |
| 14 | Perfis/conteúdo dos jogos no repositório público | L1: perfis em `local/`, varredura com classes e linha de base, repositório NOVO sem o histórico; os nomes estruturais do código portado são a pergunta 13 |
| 15 | Remover fundo "sem IA" decepcionar em fotos | sugestão + marcas como no PowerPoint; IA (modelos de 40–170 MB) avaliada e fora (pergunta 9) |
| 16 | `publish.json` adulterado ou de outro PC manda os bytes para o lugar errado; token amplo (Cloudflare/Vercel) sobrescreve um Worker/projeto que não é do jogo | `publish.json` não confiável: conta fora do cofre deste PC = configurar de novo; DESTINO no resumo; recurso que não é do Novelo = confirmação digitando o nome; `account` por regex, arquivo do cofre por hash |
| 17 | Página de outro site (CSRF) grava, importa, publica ou rebaixa o editor pelo servidor local | servidor nega por padrão no despachante (regra 12), teste de contrato sobre TODAS as rotas recolhidas (S0) |
| 18 | Programa da própria conta do Windows (inclusive agentes) usa o token guardado | modelo de ameaça escrito (F7_DESENHO §19): o DPAPI protege de outra conta e de cópia do arquivo, não da própria conta; as guardas da regra 2 reduzem o engano; o resto é regra (CLAUDE.md) e a confirmação na tela |

## 5. Perguntas ao Erick (não bloqueiam; o padrão vale até ele responder)

> **No fechamento (W15, 22/10/2026):** nenhuma das 15 foi respondida ainda — **todas seguem com o padrão** abaixo, e é
> o padrão que está no código (GitHub Pages com o aviso "PÚBLICO", você cria o repositório, o token guardado cifrado,
> portátil com atualizador, Releases + reserva, engine num repositório NOVO, docs podem citar títulos, itch só pelo
> `.zip`, Remover Plano de Fundo sem IA, troca de artes só depois de "Concluir migração", domínio próprio vazio, nomes
> estruturais "pode", só a versão atual no repositório do jogo, escondido dos buscadores). Respondidas FORA desta lista:
> o nome na licença e as 3 entradas da varredura (DECISOES #22) e a meta da atualização ≤ 2,5 MB (decisão menor de
> 19/10). Novas, do fechamento: as regras da F7 no `CLAUDE.md`/`DIRECAO.md` (§7) e o ⌫ como padrão dos teclados novos
> (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W15 — fechamento da F7").

1. **Onde publicar por padrão?** GitHub Pages (DECISOES #2; o repositório fica PÚBLICO — quem achar vê e baixa as
   músicas e imagens) ou Cloudflare (sem repositório; o link continua aberto para quem o tiver)? Padrão: **GitHub
   Pages**, com o aviso "PÚBLICO" na confirmação; Cloudflare no mesmo menu. **Sugestão**: os jogos numa
   **organização gratuita separada** da conta que terá a engine pública e as atualizações do portátil (uma reclamação
   de música derruba só o repositório do jogo, não as atualizações) — ou o SUB, que tem mais músicas de terceiros, no
   Cloudflare.
2. **Quem cria o repositório?** Padrão: **você cria** (o editor abre o `github.com/new` preenchido) e o token vale **só
   para aquele repositório** (Contents e Pages: write) — o menor poder possível; o cofre guarda um token POR repositório
   (ou um só, se você acrescentar os repositórios ao mesmo token). Alternativa: o editor cria (o token precisa de
   "Repository creation" em todos os repositórios).
3. **Guardar o token neste PC** (cifrado pelo Windows, só a sua conta abre — mas qualquer programa rodando na sua conta
   também conseguiria; com "Esquecer" e a validade à vista) ou pedir a cada publicação? Padrão: **guardar**.
4. **Editor sem instalar:** manter o **pacote portátil com atualização automática** (padrão), passar a uma PWA do
   editor (sem QR na rede local, sem push no GitHub para jogos grandes — F7_DESENHO §13) ou fazer um instalador (precisa
   de certificado pago para não assustar o Windows)?
5. **De onde vêm as atualizações do pacote?** Padrão: das **Releases do repositório público da engine** (depois do
   checklist L1) com um endereço RESERVA seu nos `mirrors` (assinado igual); até lá, só o endereço seu
   (`--update-url`). A chave de assinatura é criada por você (`--init-key`, com senha) e a RESERVA fica offline (pendrive
   ou papel).
6. **Publicar a engine (MIT)** num repositório público **NOVO**, com 1 commit inicial (o histórico atual tem os perfis
   dos jogos)? Padrão: sim, quando o checklist L1 passar; o push é seu.
7. **Docs no repositório público** podem citar os títulos dos jogos e números de slide (padrão: sim — não é conteúdo),
   mas nunca textos, nomes de personagens/amigos ou imagens (a varredura bloqueia)?
8. **itch.io:** só o pacote `.zip` para você subir pelo site (padrão) ou instalar o `butler` (programa do itch, baixado)
   para enviar sozinho?
9. **Remover Plano de Fundo** sem IA (cor + marcas, como o PowerPoint — padrão) ou com um modelo de IA (40–170 MB,
   dependência nova)?
10. **Artes melhores no SUB "em migração"**: padrão REVISTO — **só depois de "Concluir migração"** (ou numa cópia): o
    importador de hoje apaga assets que vieram de patch ao reimportar. Quer que a troca sobreviva à reimportação (o SUB
    continua vindo do PowerPoint)? Custa um passo novo no importador e uma mudança na migração do editor (F7_DESENHO §15).
11. **F7 em paralelo com a F6?** Padrão: sim, depois que a F5 fechar, com as regras de §2.1 para os arquivos em comum
    (a F7 não é disjunta da F6: algumas partes esperam ganchos pedidos).
12. **Domínio próprio** (ex. `jogos.seudominio.com`)? Padrão: campo opcional, vazio.
13. **Nomes estruturais dos jogos no código público**: o código portado do VBA (`packages/modules`, funções de jogo do
    formato, ações do importador) usa nomes de macros, formas e variáveis dos jogos. Podem ir para o repositório público?
    Padrão: **sim** (são identificadores, não conteúdo) — menos os que forem nome de pessoa (a varredura bloqueia). Se
    "não", o L1 cresce para renomear em modules/format/runtime (outra tarefa, com os donos).
14. **Histórico do repositório do jogo**: padrão **só a versão atual** (cada publicação substitui a anterior — uma foto
    retirada a pedido sai do histórico) ou guardar o histórico de todas as publicações (o que já saiu fica baixável)?
15. **Esconder dos buscadores** (o site não aparece no Google; quem tem o link joga igual)? Padrão: **ligado**, com a
    opção no Publicar.

## 6. Decisões e trade-offs

| Tema | Decisão | Trade-off / motivo (com a medida) |
|---|---|---|
| Envio ao GitHub | **git por HTTP inteligente** (pack próprio sobre `zlib`/`fflate`), não a API de blobs | a API de blobs gasta 1 requisição "que cria conteúdo" por arquivo: SUB 866 binários, JANTAR 488, Salve 131 contra 80/min e 500/h — o 1º envio do SUB levaria > 1 h e cairia no limite; o pack vai numa requisição (118 MiB medidos). Custo: escrever e testar o protocolo (contra o `git http-backend` real). `isomorphic-git` (MIT) faria o mesmo, mas é dependência nova |
| Histórico do repositório | **commit SEM pai** a cada publicação, enviado com `<velho>` = cabeça do plano (vale como force-with-lease) | uma foto/música retirada sai do histórico visível e o repositório não cresce a cada troca; o pack continua só com os blobs novos (o remoto já tem os outros e a checagem de conectividade do git os enxerga pela ref antiga). Custo: sem "voltar à publicação de ontem" pelo git (o Publicar reconstrói); o GitHub pode guardar objetos soltos por um tempo — dito na tela |
| Modo do Pages | **"a partir de branch"** (`build_type: legacy`, raiz, `.nojekyll`) no repositório novo; repositório que já usa o Actions continua no Actions (o `deploy.yml` igual) | o push de arquivo de workflow exige a permissão Workflows; o modo branch tem o limite suave de 10 builds/hora (sobra) |
| Cloudflare | **Workers com arquivos estáticos** (protocolo documentado), Worker mínimo de reserva | o do Pages só é documentado pelo `wrangler` (dependência grande); o de Workers diz o que falta enviar. Custo: endereço `<nome>.<subdomínio>.workers.dev` e o subdomínio criado uma vez no painel |
| Vercel | só para sites ≤ 100 MB no Hobby (JANTAR, Salve, jogos novos) | limite documentado; o SUB vai para GitHub/Cloudflare; a recusa vem ANTES do envio; token da conta inteira dito na tela |
| itch.io | pacote `.zip` conferido + passo a passo; sem `butler`; sem os retidos | o `butler` é um binário baixado (regra 5 do CLAUDE.md, pergunta 8); o SUB cabe (938 de 1.000 arquivos) |
| Onde guardar o token | DPAPI pela PowerShell 5.1 (já no Windows) por **`-EncodedCommand`**, arquivo em `%LOCALAPPDATA%`, um por repositório/recurso | `keytar`/Credential Manager por módulo nativo = dependência; guardar no navegador exporia ao JS da página; só Windows (o editor é do PC — DECISOES #6; outro sistema = pedir a cada vez). Custo medido: ~0,7 s por chamada à PowerShell |
| Confirmação | duas fases (`plan` → `commit` com `planId`) + DESTINO no resumo | um clique a mais que "publicar direto", de propósito (pedido do Erick: nunca sem confirmação) |
| Endereço do site | `publish.json` na pasta do projeto, FORA do formato (como o `editor.json`), tratado como dado não confiável | não vai para o site nem precisa de versão do formato; vai junto quando a pasta é copiada (só nomes de conta e endereço — nunca segredo); por viajar, nunca decide sozinho para onde os bytes vão |
| Versões misturadas | pedaços com hash + retenção ancorada na versão PUBLICADA (cópia do `build.json` publicado + cache de pedaços) + o plano nunca remove o que a publicada cita + recuperação no player | o site cresce o tamanho dos pedaços mudados da versão anterior (< 2 MB no SUB); noutro PC sem o cache não há retenção e a recuperação do R1 cobre; fecha um adiamento da F0 |
| Importar | Worker no navegador com o núcleo puro, gravando pelo servidor ou pela pasta | um caminho só para portátil, repositório e (no futuro) PWA; plano B no servidor só se o marco 1 reprovar (um limiar só) |
| SHA-256 no núcleo | `crypto.subtle` no ponto assíncrono; JS puro só reserva | JS puro custaria +3,2 s no ep2 e +5,3 s no SUB inteiro (medido ~107 MiB/s) |
| Pacote `ooxml` comum (ARQUITETURA §11 #13) | **não** — o importador ganha `./core` | ninguém além do importador e da A1 lê ZIP/XML; a A1 usa o `ZipReader` do núcleo |
| Editor sem instalar | **portátil + atualização assinada**; PWA e instalador fora da F7 | medido: 68 % do zip é o `node.exe` (39,5 MB) e o `app/` é ~1,25 MiB — atualizar só o `app` resolve o "mandar zip novo"; a PWA perderia o QR da rede local, o `sharp` e o push no GitHub para jogos grandes (sem CORS no `github.com`, REST no limite); instalador sem certificado assusta mais que o zip |
| Assinatura da atualização | Ed25519 do `node:crypto`, `keyId` + reserva offline, chave do Erick cifrada fora do repositório | sem dependência; nenhum agente cria ou lê a chave; a reserva troca de chave sem zip novo |
| Remover fundo | preenchimento por cor + marcas, num Worker | modelos de IA (40–170 MB) e ONNX seriam dependência e peso; o PowerPoint também pede marcas |
| Troca de artes | dHash + proporção, limiares da análise (≤ 5, ±3 %), marcado só se for MAIOR; em migração, só depois de Concluir | o mesmo método já achou os 10 pares; marcar só o maior evita "trocar" pelos 4 menores; a troca "em migração" não sobreviveria ao importador de hoje |
| Perfis dos jogos | `local/profiles/`, só o `generic` embutido | os testes de regra passam a perfis sintéticos (mais claros); tira do repositório o MAPA das regras dos jogos — os nomes estruturais do código portado são outra decisão (pergunta 13) |
| Servidor local | nega por padrão no despachante | uma rota nova que esqueça a guarda não abre gravação a outro site; custo: exceção precisa ser declarada |

**Avaliados e NÃO instalados** (registrar em `docs/DEPENDENCIAS.md`, §7): `isomorphic-git` (MIT — o pack próprio
basta), `wrangler` e a CLI da Vercel (grandes; as APIs documentadas bastam), `butler` (binário do itch), `keytar`/
módulos nativos de credencial (DPAPI pela PowerShell), modelos de remoção de fundo (`rembg`/ONNX, 40–170 MB), WiX/NSIS
e certificado de código (instalador), BLAKE3 (não precisa: o exemplo oficial do envio de estáticos do Workers usa SHA-256
truncado em 32 hex).

### 6.1 Revisão de 17/10 — o que foi aceito, adaptado ou recusado

| Achado da revisão | Como ficou | Discordância / motivo |
|---|---|---|
| Cofre por `-Command -` vaza o token (duas revisões, bloqueador) | aceito: `-EncodedCommand`, entrada só com dados, redator na saída do filho, canário com stdout/stderr e "script quebrado" | — |
| Servidor sem guarda por padrão (CSRF) | aceito: regra 12, despachante do S0, teste de contrato | — |
| Chave de assinatura em `local/keys` criada por agente | aceito, e mais: PKCS#8 com SENHA (não DPAPI) fora do repositório | escolhi senha em vez do cofre DPAPI para a U1 não depender do D1 e para um programa da conta não conseguir assinar sem a senha |
| Gerenciador de senhas / área de transferência | aceito; a "bolha não aparece" virou item MANUAL | um e2e não enxerga a interface do navegador; o automatizável é "não há `type=password` nem `<form>`" |
| Token por variável herdado pelos filhos | aceito: `delete process.env`, `env` explícito, canário com ambiente | o ffmpeg (`assets/src/audio.ts`) é de outro dono: pedido; a deleção cedo já cobre a herança |
| Agente/teste publicando de verdade com o cofre | aceito: cofre real recusado em teste, "sem rede" ampliado, CLI sem TTY recusa — e mais: `--yes` NUNCA abre o cofre | `Origin` obrigatório no `commit` é barreira contra engano, não segurança (está escrito no modelo de ameaça) |
| L1 não alcança "nunca leva os nomes" | aceito: classes A/B, linha de base, donos listados, pergunta 13; justificativa reescrita | o L1 não edita arquivo dos outros: o Pronto (c) aceita "listado com dono" em vez de prometer 0 sozinho |
| Histórico eterno + acoplamento de conta | aceito: commit sem pai por padrão (pergunta 14), conta separada sugerida, `mirrors` | o GitHub pode guardar objetos soltos; "apagar de vez" continua sendo apagar o repositório |
| `publish.json` confiável / destino ausente | aceito | — |
| Cofre por login × token por repositório | aceito: chave do cofre por repositório | — |
| Nome do original no `project.json` publicado | aceito: `import` sai do site (campo opcional — sem pedido ao formato) | mais simples que zerar `file` |
| Site indexável | aceito: `noindex` ligado por padrão (pergunta 15) | no GitHub Pages só a meta vale (`_headers` não) |
| "Usuário falso" do DPAPI | aceito: critério automático + item manual | — |
| Redator só com formatos do GitHub; hosts e redirecionamento | aceito: valores obtidos entram no redator, hosts fixos, `redirect: 'manual'`, "no ar" sem credencial | — |
| Distribuídos fora da varredura; perfis no bundle | aceito | — |
| Login concreto no exemplo do `publish.json` | aceito: `<usuário>` | — |
| A1 "em migração" inalcançável (bloqueador) | adaptado: caminho (b) — só depois de Concluir migração; o (a) descrito com o custo (F7_DESENHO §15) | o (a) mexe em `io/migration.ts`, que é da L01 durante a F6; escolhi não criar dependência cruzada sem o Erick pedir |
| Retenção ancorada no build local | adaptado: retenção ancorada na versão PUBLICADA (cópia do `build.json` publicado + cache de pedaços) E o plano nunca remove o que ela cita | a revisão sugeria "o build pode deixar de reter"; mantive a retenção no build porque Cloudflare e Vercel publicam o CONJUNTO inteiro — sem os pedaços na pasta, eles sairiam do ar |
| Go/no-go do Worker | aceito: SUB inteiro, métrica definida, mesma rodada; um limiar só | escolhi um limiar único (sem zona cinzenta): o plano B é barato e evita uma pergunta a mais |
| `file://` pelo código do player | aceito: bloco estático no `index.html` com atraso por CSS, sem script embutido | o `index.html` é da L04 durante a F6: pedido em vez de cessão |
| Dependências escondidas na onda 1 | aceito: servidor de atualização falso é da U1; B1 em 2 marcos; tipos no S0 | — |
| `context.ts` do arquiteto | aceito: cedido à I1 (e os tipos já no S0) | — |
| Linha de base da F6 × nomes com hash | aceito: B1 marco 1 publica a nova linha de base; F6 normaliza | pedido ao arquiteto da F6 (§7) |
| itch com os retidos; nome das licenças | aceito: só o `build.json` atual; `game/fonts/LICENSES.txt` | — |
| Portão da árvore exportada sem `npm install` | aceito: `node_modules` montado com junções | — |
| 962 × 959; contagem REST × espera; permissão do Pages; bytes "a enviar"; SHA-256 puro; cliques do SUB; junções do workspace; `--yes`; links físicos; Cloudflare `main_module`/`keep_assets`; tempo do remover fundo; caminho do perfil no catálogo; cache offline | aceitos (critérios reescritos) | a contagem do 2º envio passou de ≤ 3 para ≤ 4 (o `GET …/pages` é preciso para conferir modo e domínio a cada plano) |

## 7. Mudanças propostas em outros arquivos (o arquiteto aplica depois — este plano não os edita)

| Arquivo | Mudança proposta | Por quê / dono |
|---|---|---|
| `docs/ROADMAP.md` | linha F7: "Pronto quando" = os dois roteiros da AC1 (Erick: SUB no GitHub Pages com 1 clique + link; amigo: importar `.pptm` no portátil + `.zip`); "Situação por fase": F7 **planejada** (`docs/PLANO_F7.md`), com a ordem "depois da F5, em paralelo com a F6 (arquivos em comum no PLANO_F7 §2.1)"; trocar o nome do arquivo de artes do SUB por "PowerPoint de artes do SUB" | arquiteto (docs) |
| `docs/FORMATO.md` §12 | pedaço com hash no nome (`<seção>.<n>.<hash8>.json`), listado no `BuildManifest.sections` (sem mudar o tipo); `game/retained.json` (pedaços da versão publicada anterior, fora do manifesto); o player relê o `build.json` sem cache no 404; o `project.json` PUBLICADO sai sem `import` | arquiteto do formato; B1/R1 |
| `docs/FORMATO.md` §4 | `publish.json` e `editor.json` na pasta do projeto, FORA do formato (não validados pelo `@novelo/format`, nunca publicados); trocar os nomes de arquivo dos originais dos exemplos por genéricos | idem; L1 |
| `packages/format/src/types/{project,slide}.ts` | comentários com nome de arquivo original → exemplo genérico | arquiteto do formato; achado do L1 |
| `packages/format` (opcional) | `AssetEntry.derivedFrom?: { asset: AssetId; op: 'removeBackground' \| 'replace'; at?: string }` (a integridade avisa se `asset` não existir; o build ignora) | M1 (Redefinir Imagem), A1 (origem da troca); contorno: `editor.json` |
| `packages/format` (opcional) | `ColorOp` `clrChange` com `tolerance?: number` (0–1, distância em RGB; ausente = exata, como hoje) e o assar no `@novelo/assets` | M1 (Cor Transparente com tolerância); contorno: Remover Plano de Fundo |
| `docs/PLANO_F6.md` / `docs/F6_DESENHO.md` §D8 | a comparação "manifesto e pedaços byte a byte iguais" passa a normalizar os nomes dos pedaços pelo `build.json` (conteúdo igual), com a linha de base nova do B1 marco 1 | arquiteto da F6 |
| `packages/editor/dev/project-server.ts`, `src/app/backstage/**`, `src/io/assets.ts`, `editor/package.json` | despachante que nega por padrão + redator; ponto `*.backstage.tsx`; a chamada do `bake-folder`; dependência `@novelo/deploy` | S0 com a L01 (§2.1) |
| `packages/runtime/src/dom/game.ts`; `packages/player/src/{app,offline}.ts`, `player/index.html` | ganchos da recuperação de versão e da limpeza de caches; bloco `file://` estático | R1 pede à L02/L04 (§2.1) |
| `packages/editor/src/io/migration.ts` | SÓ se a pergunta 10 mudar: aceitar "asset novo + troca de `asset` em objeto existente" como patch de propriedade | arquiteto do editor (L01) |
| `packages/editor/src/doc/commands/assets.ts` | trocar o AssetId real citado por um sintético | arquiteto do editor; achado do L1 |
| `packages/assets/src/audio.ts` | `spawn` do ffmpeg com `env` explícito e mínimo | dono do `@novelo/assets`; pedido do B1 |
| `docs/ARQUITETURA.md` | §2: `@novelo/deploy` (Node; `./limits` puro; `./testing`), `@novelo/privacy` (`tools/`), importador com `./core` puro; §5: "Publicar com 1 clique" (plano → confirmação → envio → no ar), a retenção e o commit sem pai; §7: contratos `DeployTarget`/`DeployPlan`, `publish.json`, manifesto de atualização; §8: o servidor local nega por padrão e o modelo de ameaça (F7_DESENHO §19); §11 #13: resolvido sem pacote novo | arquiteto |
| `docs/EDITOR.md` | §1 (F7 entra: lista desta fase), §3.2 (Remover Plano de Fundo, Trocar por versões melhores, e o que acontece "em migração"), §8.8 (rotas de publicação/importação/atualização, negar por padrão, cofre fora do navegador), §9 (QR do site publicado), §0 (portátil que se atualiza) | arquiteto do editor |
| `docs/DEPENDENCIAS.md` | "Avaliados e NÃO instalados" da §6; nota de que a PowerShell 5.1 (DPAPI) e o Git (só nos testes, `skipIf`) são ferramentas externas usadas | arquiteto |
| `CLAUDE.md` | regra nova: "Nunca publicar de verdade nem usar token real: testes e roteiros usam `@novelo/deploy/testing` com `NOVELO_TEST=1`; nunca rodar `novelo deploy` nem clicar 'Publicar agora' num editor fora do modo de teste; nunca criar, ler ou usar a chave de assinatura (`--init-key`/`--release` são do Erick); token nunca em log, projeto, site, argumento ou ambiente de processo" | Erick/arquiteto |
| `docs/DIRECAO.md` | regra nova (pedir ao Erick): "Publicar só com confirmação explícita mostrando o destino; tokens só do próprio usuário, guardados cifrados no PC dele; o site sai escondido dos buscadores por padrão" | Erick |
| `docs/DECISOES.md` | quando o Erick responder §5 (só ele altera); o nome do arquivo de artes do SUB em #18e é achado da varredura (lista de permissões ou troca — decisão dele) | Erick |
| `docs/COMO_USAR.md` | §2.10/§3 reescritos para o Publicar ▾ com destino e contas (campo do token, área de transferência, "só a versão atual", esconder dos buscadores); §3.5 sem "avise todos e espere 10 min" (R1); §4.4 "Versão nova do Novelo" no lugar do zip novo, com "o 1º zip com o atualizador"; §2.x Importar do PowerPoint, Remover Plano de Fundo, Trocar por versões melhores ("em migração → Concluir migração") | arquiteto (guia) |
| `docs/TESTE_COM_PESSOAS.md` | seção F7 (manual do AC1 d) | AC1 |
| `docs/CONTRATO_MUDANCAS.md` | registro do S0, das cessões (`context.ts`, `zip.ts`) e das decisões da F7 | arquiteto da F7 |
| `vitest.config.ts`, `scripts/gate.ts`, `package.json` da raiz | projetos `deploy`/`privacy`/`importer-e2e`; script `npm run publicar-engine` (exportação do L1) | S0 |
| `packages/editor/src/commands-ui/builtin.ts`, `src/ribbon/tabs.ts` | `picture.removeBackground` deixa de ser "F7"; itens novos na faixa: Publicar ▾ com destino (Jogo), Contas de publicação (Arquivo), Importar do PowerPoint (Arquivo › Abrir), Trocar por versões melhores (Formato da Imagem) | arquiteto do editor |
| `packages/cli/src/index.ts` | registrar `novelo export` e `novelo deploy` | arquiteto (barril) |
| `local/games.json` (privado) | `"profile": "profiles/<jogo>.json"` (relativo a `local/`), conferido com `novelo import <jogo> --no-write` | L1 |

## 8. Fora da F7 (registrado para não se perder)

- **PWA do editor** ("editor na web", sem pacote): reavaliar se o amigo precisar editar em outro PC; o núcleo do
  importador e do build no navegador (I1) já deixam o caminho aberto (F7_DESENHO §13).
- **APK Android** (DECISOES #1: não é prioridade) e `novelo preview --host` na CLI.
- Podar corpos de texto vazios no build (pedido 7 do T03) — só com medida no Android.
- Login/senha no site publicado (Cloudflare Access) — a análise citou; ninguém pediu.
- Troca de artes que SOBREVIVE à reimportação de um projeto "em migração" (pergunta 10, alternativa — F7_DESENHO §15).
- Modo "guardar o histórico de todas as publicações" no repositório do jogo (pergunta 14, alternativa).
