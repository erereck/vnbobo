# @vnbobo/deploy — contrato

**Responsabilidade:** publicar o site construído com 1 clique + a confirmação (F7): o `publish.json` (fora do formato,
dado NÃO confiável), o PLANO (o que vai acontecer, com o DESTINO real) e o ENVIO para GitHub Pages (git HTTP
inteligente, commit sem pai), Cloudflare (Workers com arquivos estáticos), Vercel, pacote do itch.io e `.zip`; o cofre
de credenciais (DPAPI por `-EncodedCommand`), o transporte (o ÚNICO módulo com rede, hosts fixos) e o redator. Node.
Entradas: `.` (`src/index.ts`), `./limits` (PURA — `tsconfig.src.json`) e `./testing` (hospedagens FALSAS em
`127.0.0.1` e o canário). Desenho normativo: `docs/F7_DESENHO.md`; plano: `docs/PLANO_F7.md` (S0, D1).

**Estado (17/10/2026, W11 — S0 REDUZIDO do arquiteto da F7, rodando junto com o fim da F5):** esqueleto FEITO — pacote
ligado ao workspace, tipos e assinaturas, stubs (`NotImplementedError`), constantes do desenho, limites das hospedagens,
o canário (infraestrutura de teste, já valendo), o contrato "sem rede" (já valendo) e o esqueleto das hospedagens
falsas. No importador, os tipos `AssetSink`, `ImportOptions.sink` e `DataDirSource` (`importer/src/context.ts`), sem
mudar comportamento. **Fora desta rodada** (colidiria com a F5 — "Pendências do S0" abaixo): tudo no editor
(despachante que nega por padrão, rotas recolhidas, `BACKSTAGE_PAGES`, `test/f7-server-guard.test.ts`, portátil), a
mudança dos limites do editor para cá, `tools/privacy`, a entrada `./core` do importador e o registro em
`docs/CONTRATO_MUDANCAS.md`.

## Donos

| Caminho                                                                                                                                                                     | Dono                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `package.json`, `tsconfig*.json`, `vitest.config.ts`, `README.md`, `src/index.ts` (barril), seção geral deste CONTRACT, `node_modules/@vnbobo/deploy` e as entradas no lock | arquiteto da F7 (S0)           |
| `src/**` (menos `index.ts`; `types.ts`, `config.ts`, `limits.ts` depois da 1ª versão do S0), `testing/**`, `test/**`, seção D1                                              | D1 (publicação — núcleo)       |
| Consumidores: `cli/src/commands/{export,deploy}.ts` (B1 marco 2), `editor/dev/deploy-route.ts` + `editor/src/deploy/**` (D2), AC1                                           | pedem aqui o que faltar na API |

API pública nova (export no barril) = pedido ao arquiteto da F7 em "Pedidos". Mudança de tipo que afeta D2/B1 = aviso
em "Pedidos" e no relatório.

## API (S0, 17/10/2026)

`src/index.ts` (barril) — Node:

| Módulo            | O que tem                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Situação                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `types.ts`        | `TargetKind` (+ `TARGET_KINDS`), `HostId`, `AccountKey`, `PublishedRecord` (`last`), `DeployTarget` = `GitHubPagesTarget` \| `CloudflareWorkersTarget` \| `VercelTarget` \| `ItchZipTarget` \| `ZipTarget` (uma ENTRADA do `publish.json`), `PublishFile`, `SiteFile`, `HashedFile`, `ExcludedFile`, `PlanDestination`, `PlanWarning(Code)`, `PlanSummary` (com `destination`), `DeployPlan`, `DeployStep`, `DeployEvent` (NDJSON), `DeployResult`, `CredentialMeta`, `CredentialStore(Kind)`, `Redactor` | tipos (puro)                   |
| `config.ts`       | `PUBLISH_FILE_NAME`, `PUBLISH_FILE_VERSION`, `RETAINED_FILE`, `BUILD_MANIFEST_FILE`, `ITCH_FONT_LICENSES_FILE`, `CACHE_SECTIONS_DIR`, `CACHE_PUBLISHED_DIR`, `publishedCopyRelPath(projeto, alvo)`, `ACCOUNT_RE`, `REDACTED`, `DEPLOY_CONFIG` (`planId` 5 min/128 bits, segredo ≥ 20, PowerShell 15 s, cabeçalho DPAPI, aviso de validade 14 dias, espera do Pages 10 s × 60 ≤ 10 min, zlib 1/6)                                                                                                          | valendo (puro)                 |
| `publish-file.ts` | `validatePublishFile(json) → ValidationResult<PublishFile>`, `serializePublishFile(file)`; `isAccountKey`, `hostOfAccount`                                                                                                                                                                                                                                                                                                                                                                                | stubs; os dois últimos valendo |
| `redact.ts`       | `createRedactor()`, `registerSecret(valor)` e `redact(texto)` (redator do PROCESSO)                                                                                                                                                                                                                                                                                                                                                                                                                       | stubs                          |
| `credentials.ts`  | `createCredentialStore({ redactor, dir?, env? })`, `memoryStore(redactor?)`, `CredentialStoreOptions`                                                                                                                                                                                                                                                                                                                                                                                                     | stubs                          |
| `transport.ts`    | `TRANSPORT_HOSTS` (fixos), `createTransport(host, { redactor, loopbackBase?, env?, userAgent? })`, `createLiveClient()` (sem credencial), `TransportRequest/Response`, `Transport`, `LiveClient`                                                                                                                                                                                                                                                                                                          | stubs; hosts valendo           |
| `driver.ts`       | `DeployContext`, `PlanInput`, `DeployDriver` (`plan` → `DeployPlan`; `commit(plan, …, onEvent)` → `DeployResult`), `driverFor(kind)`                                                                                                                                                                                                                                                                                                                                                                      | tipos + stub                   |
| `errors.ts`       | `DeployError(code, message, whatToDo, { httpStatus?, retryAt? })` — a mensagem já sai redigida                                                                                                                                                                                                                                                                                                                                                                                                            | valendo                        |
| `guards.ts`       | `TEST_ENV_VARS`, `isTestEnvironment(env?)` (VITEST ou VNBOBO_TEST DEFINIDOS, qualquer valor)                                                                                                                                                                                                                                                                                                                                                                                                              | valendo                        |

`./limits` (`src/limits.ts`, PURO): `TARGET_LIMITS` por tipo de alvo (arquivos, bytes por arquivo, total, push,
caminho, maiúsculas, `index.html` na raiz, notas pt-BR, fontes, data), `RATE_LIMITS` (GitHub 80/min e 500/h que criam
conteúdo, 5.000/h; Pages 10 builds/h; Vercel 100 implantações e 5.000 envios por dia; `jwt` do Cloudflare 1 h),
`LIMIT_WARN_FRACTION` (0,9), `LIMITS_CHECKED_AT` (`2026-10-17`), `MB`/`MIB`/`GB`, `SiteFile`. Na dúvida MB × MiB, base
1000 (recusa antes, nunca depois).

`./redact` (`src/redact.ts`, W14): o MESMO módulo do redator que o barril reexporta (o mesmo redator do processo), sem
carregar o resto do barril — o despachante do servidor do editor usa esta entrada.

`./testing` (`testing/index.ts`): **canário** (valendo) — `CANARY_TOKEN` (formato fine-grained, sintético),
`CANARY_OPAQUE` (sem prefixo conhecido: só o registro no redator o pega), `CANARY_SECRETS`, `canaryForms(segredo)`
(texto, hex nas duas caixas, URL, UTF-16LE e base64 nas 3 fases — comum, de URL e de UTF-16LE, que é o
`-EncodedCommand` da PowerShell), `findCanary(texto | bytes)`, `scanTreeForCanary(pasta)`, `scanChildForCanary({ argv,
env, stdout, stderr })`; **hospedagens falsas** (stubs): `fakeGitHub`, `fakeGitRemote`, `fakeCloudflare`, `fakeVercel`,
`fakeLiveSite` com `FakeHost { url, calls, close }` e as opções de cada uma (token aceito, erros forçados, limite
secundário, `foreign`, branch protegida, contadores `restCalls`/`pagesPolls`/`blobCreates`/`uploadedFiles`).

Fora do pacote, também do S0 (só tipos, comportamento igual): `importer/src/context.ts` — `DataDirSource { name,
list(), read(path) }` (assíncrona: serve ao `FileSystemDirectoryHandle` do Worker), `AssetSink { put(id, ext, bytes)
}` (bytes passam ao escritor; `Promise` = contrapressão; recebe também o que a poda tira no fim) e
`ImportOptions.sink?` (AINDA NÃO LIGADO — nenhum chamador passa; a I1 liga). `ImportOptions.dataDir` continua `string`.

## Regras do pacote (PLANO_F7 §1, F7_DESENHO §5, §19)

1. **Nada de rede de verdade nem token de verdade** em teste ou roteiro: só `@vnbobo/deploy/testing` em `127.0.0.1`.
   Com `isTestEnvironment()` o cofre real e o transporte real RECUSAM (D1 implementa; testes `todo` em
   `test/credentials-guard.test.ts`).
2. **Contrato "sem rede"** (`test/no-network.test.ts`, já valendo): em `src/**` só `src/transport.ts` importa
   `node:http(s)`/`net`/`tls`/`http2`/`dgram`/`undici` ou chama o `fetch` global (`import type` pode). A varredura
   também confere, quando existirem, `cli/src/commands/{deploy,export}.ts` (B1) e `editor/dev/deploy-route.ts` (D2).
   `testing/**` fica fora (as falsas são servidores).
3. **Token nunca vaza**: só no servidor local, cifrado; todo valor de credencial obtido (token, `Basic` montado, `jwt`)
   entra no redator NA HORA; tudo que sai passa por `redact`; filhos com `env` explícito e mínimo. Cada tarefa que toca
   rede tem o SEU teste de canário (os `todo` de `test/canary.test.ts`); objetos git e saídas comprimidas são varridos
   DEPOIS de descomprimir.
4. **Nunca publicar sem confirmação**: `plan` (mostra TUDO, com o destino real) → "Publicar agora" → `commit` com o
   `planId` (uso único, 5 min, amarrado a `localDigest` + `remoteHead`) — o `planId` é da rota (D2) e da CLI (B1).
5. **`publish.json` não confiável**: bases de API só do código (`TRANSPORT_HOSTS`), `account` pela `ACCOUNT_RE`, conta
   fora do cofre deste PC = configurar de novo, recurso que não é do VNbobo = confirmação digitando o nome.

## Testes (S0)

`test/skeleton.test.ts` (constantes, chave do cofre, hosts, erro, barril; cada stub lança `NotImplementedError` — ao
implementar, troque o teste do stub pelo de verdade), `test/no-network.test.ts` (contrato, com controle positivo de
cada forma proibida), `test/canary.test.ts` (o canário + 6 `todo` de fluxo: D1, B1, D2), `test/credentials-guard.test.ts`
(`isTestEnvironment` + 5 `todo` do D1), `test/limits.test.ts` (números de 17/10 + pureza das entradas do navegador).

**Medido (17/10/2026, máquina compartilhada com a F5):** `npm install --no-audit --no-fund --prefer-offline` (uma vez,
depois de um `--dry-run` que só listava `add @vnbobo/deploy`): "added 1 package in 2s", nada baixado; o
`package-lock.json` mudou SÓ nas entradas `node_modules/@vnbobo/deploy` (link) e `packages/deploy`; `npm ls
--workspaces` sem erro (`fflate` 0.8.3 único, içado). `vitest.config.ts`, `scripts/typecheck.ts` e `scripts/gate.ts`
NÃO precisaram de edição (o `packages/*` e a varredura de `tsconfig*.json` acham o pacote, como no `@vnbobo/modules`).
Portão do deploy: ver "Portão" abaixo. Portão do importador (`--paths packages/importer/src/context.ts`): 19 arquivos,
362 testes, 149 s — verde.

## D1 PUBLICAÇÃO — NÚCLEO

_Seção do D1 (PLANO_F7, "D1"): estado, decisões, medidas, desvios, pedidos._

**Estado (18/10/2026, W11 — D1 marcos 1 e 2 FEITOS, rodando junto com o fim da F5, sem tocar em nada fora de
`packages/deploy/**`).** Nenhum stub sobrou. Tudo provado contra as hospedagens FALSAS (`127.0.0.1`, token
SINTÉTICO) — nenhuma rede de verdade, nenhum token de verdade; o cofre REAL (DPAPI) só nos testes marcados, com o
segredo sintético, numa pasta temporária. As notas do S0 para o D1 foram todas atendidas (ordem dos stubs, repo
`.`/`..` recusado, `whatToDo`, `protectedByPublished` à parte, `checkTargetLimits`).

**Correção final (18/10/2026, depois do verificador — 1 major + 3 minor, todos corrigidos):** (1) texto de FORA
(mensagem da hospedagem, erro de rede, `report-status` do git, erro do Pages, erro inesperado) é redigido INTEIRO e só
depois cortado (`externalText`), e `deployError` redige também com o redator do PROCESSO (`null` não é mais "sem
redação"); (2) a validação do `publish.json` não ecoa VALOR nenhum e acusa token também em CHAVE; (3) Cloudflare e
Vercel leem a versão no ar e as cópias SÓ de um endereço que a HOSPEDAGEM informa (nunca do `siteUrl` do
`publish.json`), com o aviso `publishedCopies` (quantos e de onde); (4) a afirmação sobre a máscara da PowerShell foi
corrigida (decisão 1) e o segredo deixou de ser parâmetro de cmdlet (`AppendChar`), provado com `Trace-Command`.

### O que existe (D1)

| Módulo                       | O quê                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redact.ts`                  | redator do PROCESSO + instâncias (`createRedactor()` registra no dela E no do processo; `{ isolated: true }` só em teste); formatos conhecidos (`github_pat_`, `gh[pousr]_`, valor de `Authorization`, `Basic`/`Bearer`, `x-access-token:`, `jwt`) + valores registrados em texto, URL, hex (2 caixas), UTF-16LE cru e base64 nas 3 fases (comum/URL, de UTF-8 e de UTF-16LE); valores < 8 caracteres ignorados                                                                                                                                                                                                                                             |
| `credentials.ts`             | `createCredentialStore` (DPAPI pela PowerShell 5.1 por `-EncodedCommand`, executável pelo caminho ABSOLUTO, `env` mínimo explícito, 15 s; entrada padrão nunca registrada, stderr DESCARTADO, entrada/saída mascaradas só como reforço — ver decisão 1; o segredo nunca é parâmetro de cmdlet: SecureString por `AppendChar`; arquivo `<32 hex do sha256 da conta>.dpapi` + `accounts.json` sem segredo, gravação atômica, fila), `memoryStore`, `session` fora do Windows; guardas de teste (pasta temporária obrigatória, fora de `%LOCALAPPDATA%\VNbobo`; `testScripts`/`observeChild` só em teste)                                                      |
| `transport.ts`               | `createTransport` (hosts fixos, só `https:` porta padrão, sem usuário na URL; em teste só `loopbackBase` `http://127.0.0.1:<porta>` — uma para a hospedagem ou uma POR HOST; `redirect: 'manual'` só mesmo host/esquema; `authorization` registrado na hora; corpo em fluxo com progresso; GET/HEAD tentam 1× de novo numa conexão caída), `createLiveClient` (sem credencial; em teste só `127.0.0.1`; fora, só `https:`)                                                                                                                                                                                                                                  |
| `publish-file.ts`            | `validatePublishFile` (regex fixas, padrões, `account` = `github:<owner>/<repo>`, repo `.`/`..`/`*.git` recusado, `siteUrl` `https://…/` puro, ids únicos, `default` existente, campo desconhecido = aviso, tipo de alvo desconhecido = aviso e fora, TEXTO COM CARA DE TOKEN = ERRO em valor OU chave; mensagens SEM valor do arquivo — nome de campo/tipo só se curto e de identificador), `serializePublishFile` (ordem fixa), `siteUrlProblem` (puro, sem `URL`)                                                                                                                                                                                        |
| `rules.ts` (PURO)            | excluídos por alvo (`exclusionReason`, `partitionForTarget`), `citedPaths`/`parseBuildManifest` (o que o `build.json` cita), `retainedPaths` (leitor tolerante do `retained.json`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `plan.ts` (PURO)             | `planDeploy` (local × remoto × `build.json` PUBLICADO → `DeployPlan`; nunca remove o que a publicada cita; `preserve`; `upload` por caminho × `transfer` por conteúdo; limites), `limitRefusals`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `site.ts`                    | lista do site (sem `.git`/`.vercel`, sem seguir atalho), hashes de cada alvo (blob do git, Cloudflare `sha256(base64+ext)[:32]`, SHA-1, SHA-256), `filesDigest`, citações locais                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `git.ts`                     | objetos (blob/árvore/commit), árvores na ordem do git, pack v2 em FLUXO (confere o conteúdo contra o plano), pkt-line, anúncio, `report-status` com `side-band-64k`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `github.ts`                  | `githubPagesDriver` (connect / plan / commit — F7_DESENHO §4), `defaultPagesUrl`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `cloudflare.ts`, `vercel.ts` | marco 2 (F7_DESENHO §6 e §7); a versão no ar e as cópias SÓ de endereço da hospedagem: `workersDevUrl(script, subdomínio da API)`; `vercelProductionDomains`/`vercelCopiesOrigin` (domínio de produção que a API informa; nenhum = não baixa)                                                                                                                                                                                                                                                                                                                                                                                                               |
| `packages.ts`                | `.zip` e pacote do itch.io (F7_DESENHO §8, §9), determinísticos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `common.ts`                  | eventos REDIGIDOS, `guardCommit` (todo erro vira `DeployError` redigido + evento `failed`), segredo do cofre (`account.missing` = "configurar de novo"), pedidos JSON com a frase de erro, conferência no ar, cópias da versão publicada (de `origin` da hospedagem), `WARN.publishedCopies`, `writePublishedCopy`                                                                                                                                                                                                                                                                                                                                          |
| `errors.ts`                  | `httpError` (400/401/402/403/404/409/413/422/429/5xx/outros, por hospedagem, limite de requisições com "tente às hh:mm"), `deployError` (redator do fluxo + o do PROCESSO), `externalText` (redige INTEIRO → junta espaços → corta), `HOST_MESSAGE_MAX` (160), `NETWORK_MESSAGE_MAX` (120), `networkError`, `retryAtFrom`, `clockTime`                                                                                                                                                                                                                                                                                                                      |
| `limits.ts`                  | + `checkTargetLimits` (arquivos, bytes por arquivo, total, envio, caminho, maiúsculas, `index.html`; aviso a 90 %), `formatSize`, `ITCH_GUIDE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `testing/`                   | `fakeGitHub` (REST, 401/403/404/409/422/429, limite secundário, eco da credencial, build do Pages simulado, contadores), `fakeGitRemote` (`git http-backend` REAL sobre repositório nu, ou receptor em JS; branch protegida; queda), `fakeLiveSite`, `fakeCloudflare` (sessão/buckets/jwt, reserva com código, `foreign`, queda, `subdomain`, `resolveLive`), `fakeVercel` (`missing_files`, 100 MB, `foreign`, queda, `targets.production.alias`, `resolveLive`), `testDeployContext` (endereços públicos `*.workers.dev`/`*.vercel.app` → a falsa), `findCanaryFragments` (pedaço de 12 caracteres = vazamento), leitores de pack/árvore/commit, `hasGit` |

**Como a rota (D2) e a CLI (B1) usam:** `const d = driverFor(kind)`; conectar = `d.connect({ token, owner, repo })`
(guarda no cofre, devolve `CredentialMeta`); publicar = `d.plan(input, ctx)` → mostrar SÓ `plan.summary` (o objeto
inteiro fica no servidor com o `planId`, amarrado a `plan.localDigest` + `plan.remoteHead`) → `d.commit(plan, input,
ctx, onEvent)` (eventos já redigidos = as linhas do NDJSON) → `DeployResult` (`last` para o `publish.json`; com
`input.cacheDir` a cópia do `build.json` publicado é gravada no "No ar ✓"). Testes e roteiros: `testDeployContext({
github, git, cloudflare, vercel })` de `@vnbobo/deploy/testing`.

### Critérios de pronto — medidos (18/10, máquina COMPARTILHADA com a F5: CPU ~14 %, 3,7 GB livres)

Medidas brutas: `local/.cache/w11/D1-medidas.ndjson` (privado). Sites = CÓPIAS de `local/dist` em `%TEMP%` (o
original conferido intacto).

- **(a) push do SUB pelo `git http-backend` REAL**: 962 arquivos → **959** enviados (fora `.github/workflows/deploy.yml`,
  `PUBLICAR.md`, `vercel.json`); `git fsck --full` limpo; `git ls-tree -r` = os 959 com os MESMOS hashes de blob; pack
  **125.682.480 B = 119,9 MiB** (≤ 125 MiB) = 971 objetos (959 blobs + 11 árvores + 1 commit); estimativa do plano
  125.724.841 B (≥ o real); plano 3,6 s, envio 8,1 s (pack + HTTP local + `index-pack` do git + Pages + no ar). Pack
  sozinho: 4,1 s; hashes de blob: 0,4 s no original (leitura 0,31 s + SHA-1 0,09 s) e 3,3 s na cópia recém-gravada
  (o antivírus lê cada arquivo novo). **2º push** (1 pedaço + `build.json`): pack **29.133 B** (≤ 200 KB), objetos =
  **2 blobs + 4 árvores (raiz, game, chapters, o capítulo) + 1 commit**, commit SEM pai, `git log` = 1 commit, fsck
  limpo; plano 2,2 s, envio 0,9 s. JANTAR: 531 → 528, pack 23,0 MB, 2º 23.024 B. Salve: 173 → 170, pack 7,7 MB, 2º
  6.853 B.
- **(b) GitHub FALSO na mesma rodada**: **6 chamadas REST** no 1º envio (conectar `/user` + repo; plano repo + `pages`
  404 + ref 409; envio `POST pages`) e **4** no seguinte (repo, `pages`, ref, árvore; +1 blob quando o `build.json`
  remoto não é a cópia publicada — testado), **0 na API de blobs**; espera do Pages contada à parte: 2 consultas
  (build simulado), espera de 10 s entre elas, teto de 60 testado (`buildPolls: 500` → 60 consultas, `live: false`
  com a frase "ainda está montando").
- **(c) canário**: verde em GitHub (cofre DPAPI REAL), Cloudflare (com os `jwt` da sessão e de conclusão), Vercel,
  itch e .zip — eventos, logs, erros (com as falsas ECOANDO a credencial), o plano inteiro, metadados, pastas do site,
  do cofre e dos pacotes, objetos do git DESCOMPRIMIDOS, argv + ambiente + stdout + stderr de cada PowerShell;
  **script quebrado** (ecoa a entrada no stderr e falha): o stderr é descartado e nada dele volta na mensagem (a
  garantia); o cru não tem o TEXTO do segredo só porque a entrada vai mascarada (reforço contra varredura literal —
  quem lesse o canal inteiro desfaria o XOR; ver decisão 1). **Sem parâmetro de cmdlet com o segredo**: com
  `Trace-Command -Name ParameterBinding` (o que o Module Logging, evento 4103, gravaria) nos dois scripts reais, 0
  ocorrências e 0 pedaços de 12 caracteres dos 2 segredos; controle positivo: o `-String … -AsPlainText` antigo
  APARECE no mesmo rastro. **Pedaços**: `findCanaryFragments` (qualquer trecho de 12 caracteres = falha) nas frases
  com o segredo cruzando o corte em toda posição de 100 a 175 (`httpError`, 3 hospedagens) e de 90 a 135
  (`networkError`), com redator do fluxo e com `null` (o do processo), e pelo caminho de verdade (Vercel falsa
  respondendo 401 com o token depois de 140 caracteres); no `publish.json` com a credencial (2 sintéticas + uma opaca
  de 41) em 15 lugares — valor, chave, tipo, versão, id, conta, projeto, branch, `last`, página. **Cofre
  automático**: o arquivo começa por `01000000d08c9ddf0115d1118c7a00c04fc297eb` (780 hex), não contém o valor
  (texto/base64/hex/UTF-16), ida e volta exata, adulterado → "o arquivo do cofre foi alterado ou é de outra conta do
  Windows", não-hex → "estragado"; recusado com `VITEST` E com só `VNBOBO_TEST=1` (processo filho). Gravar 2,1 s, ler
  1,2 s (máquina carregada; o desenho mediu ~0,7 s). "Outra conta do Windows não abre" = MANUAL (AC1 d).
- **(d) Cloudflare e Vercel FALSOS** (sites reais): 2ª implantação sem mudança = **0 arquivos** nos dois; 1 pedaço +
  `build.json` = **2 arquivos** (+ `retained.json` = 3, sintético). SUB no Cloudflare: 958 arquivos, 140,4 MB,
  12,7 s; 2ª 0; 3ª 2 (161 KB). JANTAR: 527 / 27,2 MB / 4,1 s (CF) e 4,0 s (Vercel). Salve: 169 / 12,3 MB / 1,8 s.
  **A Vercel recusa o SUB ANTES de enviar**: "O site tem 140 MB e a Vercel (plano grátis) aceita até 100 MB." (0
  envios, 0 implantações). O comportamento real do Cloudflare ("recém-enviados sem mudança são omitidos" — não
  permanente) fica registrado; a falsa guarda por hash entre implantações.
- **(e) itch**: SUB **938** arquivos (962 − 5 do kit − 20 licenças + 1 `LICENSES.txt`; ≤ 940), 125,85 MB, 7,6 s —
  **com retenção SIMULADA** (2 pedaços retidos + `retained.json`) continua 938; passa nas 6 regras; site sintético de
  1.001 arquivos recusado ("O site tem 1… arquivos e o itch.io aceita até 1000."), caminho > 240 e falta de
  `index.html` também; maiúsculas conferidas na lista (no disco do Windows os dois nomes são o mesmo arquivo). JANTAR
  519, Salve 165 — passam. `.zip`: SUB 962 arquivos / 125,9 MB / 5,3 s; mesma pasta = mesmo hash.
- **(f)** cada código HTTP mapeado tem frase testada (12 códigos × 3 hospedagens + limite secundário com "tente às
  hh:mm" + 401 com eco); contrato "sem rede" verde; transporte recusa host fora da lista (sem fazer o pedido) e
  redirecionamento para outro host/para `http` (testes).
- **(g)** `foreign.needsTypedConfirm` com o nome: GitHub (repositório sem o `build.json` do VNbobo — inclusive só
  README ou só `.github/`), Cloudflare (script sem a etiqueta `novelo` — W19: a etiqueta gravada continua `novelo`; `vnbobo` também é reconhecida), Vercel (projeto com framework ou repositório).
- **(h)** duas reconstruções locais sem publicar: o pedaço da versão no ar fica (`protectedByPublished`), só sai o que
  nenhuma cita (`plan.test.ts`); Cloudflare e Vercel mantêm os pedaços da publicada baixando-os do site no ar — SÓ do
  endereço que a hospedagem informa, com o aviso `publishedCopies` ("N arquivo(s) … serão copiados de
  https://jogo-teste.fulano-teste.workers.dev/"). Ataque do verificador refeito nos dois: 1º envio bom, depois o MESMO
  alvo com `siteUrl` num outro servidor local que serve um `build.json` citando `pagina-falsa.html` → plano sem
  protegidos, a página fora do `finalFiles` e da implantação, 0 pedidos à página no outro servidor (só a conferência
  "no ar" do `build.json`, sem credencial).

Testes: `test/{redact,credentials,credentials-guard,transport,publish-file,plan,pack,github,github-real,cloudflare,
vercel,hosts-real,packages,errors,canary,canary-flow,no-network,limits,skeleton}.test.ts` (o "push" está em
`github(-real)`; itch e .zip em `packages`). **Portão do D1 (18/10, 00:02): verde — typecheck das 2 configurações, 19 arquivos de teste, 201 testes + 2 `todo` (os do canário do B1 e do D2), 58 s** com os sites reais; prettier dos caminhos do D1 ok. **Depois da correção final (18/10, 00:51):
verde — typecheck das 2 configurações, 19 arquivos, 213 testes + 2 `todo`, ~80 s** (máquina compartilhada com a F5);
+12 testes: pedaços de credencial nas frases (corte em toda posição, `null`, caminho de verdade pela Vercel falsa),
`externalText`, `publish.json` sem eco (chave com token, credencial opaca em 15 lugares, nome curto ainda aparece),
injeção pelo `siteUrl` no Cloudflare e na Vercel, `vercelCopiesOrigin`, rastro `Trace-Command` do cofre real.
**Reconferido em 18/10, 01:15: verde — 19 arquivos, 213 testes + 2 `todo`, 48 s; prettier ok** (caminhos
`packages/deploy/{src,testing,test,CONTRACT.md}` — o `--paths` do portão é relativo à RAIZ do repositório). Entre as
duas rodadas o build da F5 (W9, 18/10 00:51) passou a gravar a capa `game/cover.<hash8>.jpg` nos 3 sites de
`local/dist` (SUB 962 → 963, JANTAR 531 → 532, Salve 173 → 174): os testes com dados reais contam a capa à parte
(`962 + capa` → `959 + capa` no push; `938 + capa` no itch, ainda ≤ 940); os números do censo acima são os do D1.
Varredura depois do portão: canário inteiro 0 em `packages/deploy` (fora `testing/canary.ts`) e em
`local/.cache/w11`; pedaços de 12 só em 2 testes antigos e de propósito (`'VNBOBOCANARIO'` no teste do S0 e o
alfabeto `abcdefghijkl…` de um caso "Bearer"); nenhuma sobra `vnbobo-deploy`/`vnbobo-rastro`/`vnbobo-cofre`/
`vnbobo-canario` no `%TEMP%`.

### Decisões (com o motivo)

1. **Canais da PowerShell** (além do `-EncodedCommand`). A GARANTIA de que o segredo não sai do filho é: a entrada
   padrão nunca é registrada em lugar nenhum, a saída padrão só vai para a memória deste processo e o stderr é
   DESCARTADO (só o código de saída vira mensagem). A MÁSCARA (`hex(segredo XOR máscara)` + a máscara aleatória na
   MESMA entrada; a leitura volta `hex(segredo XOR outra máscara)`) é só um reforço contra varredura e eco LITERAIS:
   quem lesse o canal inteiro desfaria o XOR — corrigido em 18/10 (antes este item dizia que "nenhum canal carrega o
   segredo", o que era verdade só para a varredura literal). Dentro da PowerShell o segredo NUNCA é parâmetro de
   cmdlet ou função (o Module Logging, evento 4103 `ParameterBinding`, grava parâmetros se uma política o ligar): o hex
   vira bytes por métodos do .NET num laço, a SecureString é montada com `AppendChar` (antes:
   `ConvertTo-SecureString -String <segredo> -AsPlainText`), e só a SecureString (objeto) ou o blob cifrado passam
   por cmdlet — provado com `Trace-Command` (critério (c)). Sem função PowerShell no script: `H`/`h` é atalho do
   `Get-History` (medido em 17/10 — o script falhava).
2. **Pack com a mídia GUARDADA (zlib 0)**, texto nível 6 (`DEPLOY_CONFIG.packZlibLevelBinary` 1 → 0): SUB 5,0 s → 0,3 s
   de CPU por +1,8 % de bytes (117,7 → 119,9 MiB, ainda ≤ 125 MiB); o servidor do editor não fica parado.
3. Leitura **síncrona** dos arquivos do site: 0,3 s × 2,0 s (assíncrona, 1 por vez) no SUB.
4. GitHub: `.github/**` do repositório é SEMPRE mantido igual (nos dois modos) — empurrar ou apagar workflow exige a
   permissão Workflows; **nada mudou = sem push** (mas a cabeça é conferida e o no ar também); a 1ª conexão faz só
   `/user` + repo (o `pages` vai no plano) para o 1º envio caber em 6 chamadas.
5. Vercel: o fluxo dela — pede a implantação com a lista inteira, envia SÓ o que `missing_files` lista (até 3
   rodadas): uma queda no meio não reenviará o que já chegou (testado).
6. Cloudflare: **sem `keep_assets`** — a API não lista o que está no ar; a sessão com 0 buckets já devolve o `jwt` de
   conclusão (0 arquivos) com o manifesto EXATO. A "cabeça remota" do plano é o sha256 do `build.json` no ar.
7. Erro de qualquer tipo no `commit` vira `DeployError` REDIGIDO + evento `failed`; todo texto de fora (frase da
   hospedagem, causa da queda de rede, `report-status` do git, erro do Pages, erro inesperado) passa por
   `externalText`: redigido INTEIRO, espaços juntados, redigido de novo e SÓ ENTÃO cortado (160 / 120 caracteres,
   com "…"). Motivo (verificador, 18/10): o redator troca agulhas inteiras — cortar antes deixava até 40 caracteres de
   um token ecoado perto do corte. `deployError` redige com o redator do fluxo E com o do processo (um `null`, como o
   do cliente "no ar", não fica sem redação).
8. GET/HEAD tentam 1× de novo numa conexão caída (conexão reaproveitada já fechada pelo servidor — visto na suíte
   inteira em paralelo); POST nunca é repetido sozinho.
9. Zips determinísticos (ordem dos caminhos, data = `builtAt`): o `vnbobo export --itch` do B1 compara pelo hash.
10. `retained.json` lido de forma tolerante (`{ "files": [...] }`, `{ "sections": {...} }` ou lista; caminhos de
    `game/`) até o B1 fixar o formato (pedido 6).
11. **Versão no ar (Cloudflare/Vercel) só de endereço da HOSPEDAGEM** (18/10, verificador): o `build.json` publicado e
    as cópias dos pedaços citados vêm de `https://<script>.<subdomínio que a API informou>.workers.dev/` (Cloudflare)
    ou de um domínio de produção que a API informou (`targets.production.alias`/`alias[].domain` do
    `GET /v9/projects/{nome}`: o do `siteUrl` se for um deles, senão `<projeto>.vercel.app` se for um deles, senão o
    1º `*.vercel.app`); NUNCA do `siteUrl` do `publish.json`. Motivo: o hash das cópias é calculado sobre o conteúdo
    baixado e o que o `build.json` daquele endereço citar entra na implantação do usuário — um `siteUrl` apontando
    para outro servidor injetava páginas dele (provado pelo verificador). O `siteUrl` continua sendo o link mostrado e
    o endereço da conferência "no ar" (que só compara o sha256 do `build.json` local e não traz nada para a
    implantação). Vercel sem domínio informado = não baixa nada (`<projeto>.vercel.app` pode ser de OUTRA conta quando o
    nome já estava tomado): a proteção fica com a listagem da implantação + a cópia local do `build.json` publicado, e
    o que faltar vira o aviso `publishedMissing`. Transparência: aviso `publishedCopies` com quantos arquivos e de onde.
12. **`publish.json`: mensagens sem valor** (18/10, verificador): nenhum erro/aviso ecoa valor do arquivo (antes: até
    80 caracteres do valor recusado e a chave desconhecida inteira); nome de campo ou tipo desconhecido só aparece se
    casar `^[A-Za-z][A-Za-z0-9_-]{0,15}$` (uma credencial, ≥ 20, não cabe), senão `(campo sem nome legível)`; chave com
    cara de token = ERRO (antes passava com `ok: true`). Token opaco (sem prefixo) continua sem ser reconhecido como
    token — mas não sai em mensagem nenhuma.

### Desvios do contrato/desenho

- `DEPLOY_CONFIG.packZlibLevelBinary` 0 (decisão 2); `keep_assets` não usado (decisão 6).
- **Ajuste de desenho (decisão 11)**: o PLANO_F7 D1 diz que a versão publicada vem "do `siteUrl`, sem credencial";
  agora, em Cloudflare e Vercel, vem do endereço que a HOSPEDAGEM informa (o `siteUrl` só para o link e a conferência
  "no ar"). Pedido 10 ao arquiteto da F7.
- Tipos (aditivos; avisar D2/B1): `DeployPlan.finalFiles`/`transfer`/`driverData`; `DeployResult.output`;
  `CredentialMeta.userId`; `PlanWarningCode` + `publishedMissing`/`workflowMode`/`targetMismatch`/`publishedCopies`;
  `DeployDriver.connect`; `DeployContext.sleep`/`live`; `PlanInput.outFile`/`cacheDir`; `ConnectInput`;
  `TransportOptions.loopbackBase` aceita um mapa host → base; `createRedactor({ isolated })`.
- Não feito: o aviso "o token alcança outros repositórios além do alvo" (custaria 1 chamada fora da conta do 1º
  envio; o passo guiado do D2 pede "Only select repositories").
- O receptor em JS das falsas não aceita deltas (o VNbobo não manda).

### Pedidos do D1 (ao arquiteto da F7 — com o caso)

1. **Barril** (`src/index.ts`): exportar `planDeploy`, `limitRefusals` e os tipos `PlanDeployInput`/`RemoteState`/
   `PublishedState` (`./plan.ts`); `exclusionReason`, `partitionForTarget`, `citedPaths`, `parseBuildManifest`,
   `retainedPaths`, `KIT_FILES` (`./rules.ts`); `targetHash`, `gitBlobSha`, `cloudflareAssetHash`, `listSiteFiles`
   (`./site.ts`); `defaultPagesUrl` (`./github.ts`). Caso: o B1 (retenção) e o D2 (tela "o que fica de fora") precisam
   das regras sem passar pelo motorista; hoje só os testes as alcançam.
2. **Ratificar** os exports aditivos que já saem pelos `export *` do S0: `MIN_SECRET`, `secretVariants`,
   `processRedactor`, `RedactorOptions` (redact); `MAX_SECRET_BYTES`, `DPAPI_PROTECT_SCRIPT`, `DPAPI_UNPROTECT_SCRIPT`,
   `ChildRecord`, `powershellEnv`, `powershellExe` (credentials); `HOST_LABEL`, `deployError`, `httpError`,
   `networkError`, `retryAtFrom`, `clockTime`, `HttpErrorContext` (errors); `DEFAULT_USER_AGENT` (transport);
   `ConnectInput` (driver); `HOST_OF_KIND`, `siteUrlProblem` e as regex (`TARGET_ID_RE`, `GITHUB_OWNER_RE`,
   `GITHUB_REPO_RE`, `GIT_BRANCH_RE`, `CLOUDFLARE_SCRIPT_RE`, `VERCEL_PROJECT_RE`, `DOMAIN_RE`) (publish-file).
3. **`tsconfig.src.json`**: incluir `src/plan.ts` e `src/rules.ts` (puros; `test/plan.test.ts` já confere os imports).
4. **`packages/deploy/vitest.config.ts`** (opcional): `testTimeout` maior no projeto — hoje cada arquivo pesado usa
   `vi.setConfig({ testTimeout: 90_000 })` (git, PowerShell e servidores de verdade numa máquina compartilhada).
5. **`docs/CONTRATO_MUDANCAS.md`** (quando a F5 fechar): entrada do D1 (W11) — os tipos aditivos acima, o nível 0 da
   mídia no pack, `keep_assets` não usado, o fluxo da Vercel.
6. **B1 / FORMATO §12**: fixar o `game/retained.json` como `{ "files": ["chapters/<cap>/<seção>.<n>.<hash8>.json",
…] }` (caminhos de `game/`, como o `build.json`) — o D1 já lê isso (e as outras formas).
7. **D2** (onda 2): usar o motorista como em "Como a rota usa"; mandar à página SÓ o `summary` (o `driverData` fica
   no servidor); passar `cacheDir`; gravar `last` do `DeployResult` no `publish.json`; o "Exportar .zip" do editor
   (`dev/publish-route.ts` `zipDirectory`) passa a `driverFor('zip')` (mesmo layout, agora sem os retidos e
   determinístico).
8. **B1 marco 2**: `vnbobo export --zip|--itch` = `driverFor('zip'|'itch-zip')` com `outFile`; `vnbobo deploy --yes`
   com o token da variável: `memoryStore` + `driver.connect({ token, … })` (confere e guarda só na memória).
9. **S0-editor** (depois da F5): `redact`/`registerSecret` já são de verdade — pode ligar o `log`/`catch` do
   despachante. ATENÇÃO (lição do verificador): redigir o texto INTEIRO e só depois encurtar — o redator troca
   agulhas inteiras; um `slice` antes dele deixa pedaço de credencial (`externalText` de `errors.ts` faz certo).
10. **Arquiteto da F7 → `docs/PLANO_F7.md` (D1) e `docs/F7_DESENHO.md` §6/§7/§10** (quando a F5 fechar): trocar "a
    versão publicada vem do `siteUrl`, sem credencial" por "do endereço que a hospedagem informa (Cloudflare:
    `<script>.<subdomínio da API>.workers.dev`; Vercel: domínio de produção de `GET /v9/projects`); o `siteUrl` só
    para o link e a conferência no ar" (decisão 11), e registrar o aviso `publishedCopies` no §3 (resumo).
11. **Ratificar** os exports novos que saem pelo `export * from './errors.ts'`: `externalText`, `HOST_MESSAGE_MAX`,
    `NETWORK_MESSAGE_MAX`. (Fora do barril, só para os testes: `workersDevUrl` em `cloudflare.ts`,
    `vercelProductionDomains`/`vercelCopiesOrigin` em `vercel.ts`.) D2/B1: `PlanWarningCode` ganhou `publishedCopies`
    (aditivo; a tela mostra a mensagem como os outros avisos).

### Respostas do arquiteto da F7 (W14, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7")

1. **APLICADO** (exports NOMEADOS, só os pedidos — nenhum `export *` novo): `planDeploy`, `limitRefusals`,
   `PlanDeployInput`, `RemoteState`, `PublishedState`; `exclusionReason`, `partitionForTarget`, `citedPaths`,
   `parseBuildManifest`, `retainedPaths`, `KIT_FILES`; `targetHash`, `gitBlobSha`, `cloudflareAssetHash`,
   `listSiteFiles`; `defaultPagesUrl`.
2. e 11. **RATIFICADOS** (registrados no CONTRATO_MUDANCAS).
3. **APLICADO**: `src/plan.ts` e `src/rules.ts` no `tsconfig.src.json` (verde: são puros).
4. Não aplicado (opcional) — pendência. **W15: FEITO** (abaixo).
5. **REGISTRADO** no CONTRATO_MUDANCAS ("W14").
6. Feito pelo B1 (o `retained.json` = `{ "files": [...] }`).
7. Feito pela D2.
8. Feito pelo B1 (marco 2).
9. **APLICADO**: o `log` compartilhado e o `catch` genérico do despachante do editor passam pelo `redact` — por uma
   entrada NOVA e leve, `@vnbobo/deploy/redact` (`src/redact.ts`: o MESMO módulo que o barril reexporta, logo o mesmo
   redator do processo), para o servidor do editor não carregar o barril inteiro na partida (~145 ms medidos). O
   redator recebe o texto INTEIRO (nada é encurtado antes). Teste: `editor/test/f7-server-guard.test.ts` (canário de
   formato conhecido e valor registrado → `[token]`).
10. **PENDENTE** (o `docs/F7_DESENHO.md` e a seção D1 do PLANO_F7 ficaram fora do que a W14 edita) — `docs/PLANO_F7.md`
    §2.2. **W15: FEITO** (abaixo).

(A numeração acima é a dos pedidos do D1; na W15 o Prettier tinha renumerado "6.–8./9./10." para "6./7." — refeito.)

### Respostas do arquiteto do editor da F7 (W15, 21/10/2026 — T2; `docs/CONTRATO_MUDANCAS.md`, "W15")

- **D1 4 — FEITO**: `testTimeout` e `hookTimeout` de 90 s no `vitest.config.ts` do projeto (o que os arquivos
  pesados já usavam com `vi.setConfig`; um arquivo novo não esquece).
- **D1 10 — FEITO**: `docs/PLANO_F7.md` (D1, o `planDeploy`) e `docs/F7_DESENHO.md` §3 (o aviso `publishedCopies` no
  resumo), §6 (Cloudflare), §7 (Vercel) e §10 (defesa no plano): a versão publicada vem do endereço que a HOSPEDAGEM
  informa, nunca do `siteUrl` (decisão 11).
- **D2 4 — FEITO**: o "no ar" falso (`testing/fake-live.ts`) manda `Content-Type` pela extensão (`siteContentType` e
  `SITE_CONTENT_TYPES` em `testing/http.ts`, desconhecido = `application/octet-stream`); teste NOVO
  `test/fake-live.test.ts` (servindo uma pasta: `.html`/`.js`/`.json`/`.webp`/`.m4a`/desconhecido, 404 fora da
  pasta; a árvore do remoto git usa o MESMO `siteContentType`).
- **B1 3 (cosmético) — FEITO**: "O token **da** Cloudflare…"/"…**da** Vercel…" (`src/common.ts`, `WARN.accountWide`),
  com uma asserção no `test/cloudflare.test.ts`.
- **S0 2 / G8 — FEITO**: o passo a passo "Colocar na internet" ARRASTANDO a pasta (E13: `HOSTS`, `HostInfo`,
  `checkHosts`, `recommendedHost`, `siteStats`, `SiteStats`, `HostCheck`, `HostStatus`, `formatBytes`) mora em
  `src/limits.ts` (`@vnbobo/deploy/limits`, puro), com a data da conferência (`DRAG_HOSTS_CHECKED_AT` =
  `2026-10-15`, em cada `HostInfo.checkedAt`) ao lado da dos alvos (`LIMITS_CHECKED_AT`); o "perto do limite" passou
  a ser o `LIMIT_WARN_FRACTION` (0,9 — o mesmo número que o E13 usava à parte). O `editor/src/publish/limits.ts`
  SAIU (cópia em `local/.cache/w15/T2/limits.editor.antes.ts`); o editor importa de `@vnbobo/deploy/limits`.
  Testes: `test/limits.test.ts` (+2 casos) e os do editor (`publish-core`, `publish-route`).

Do B1 ao D1: (1) **APLICADO** pelo arquiteto da F7 (o D1 está fechado) — `test/github-real.test.ts` e
`test/packages.test.ts` contam o `game/retained.json` pelo arquivo presente (vai ao GitHub; o itch e o `.zip` o
excluem): os 4 vermelhos previstos (964 × 963, 939 × 940, 520 × 521, 166 × 167) → 11/11 verdes. (2) coberto pelo B1.
(3) cosmético "O token d Cloudflare": **pendência do D1** (texto em `src/`, fora do que a W14 edita) — **W15: FEITO**.

### Pendências (depois da F5 ou manuais)

- **AC1 (d), MANUAL, contra as hospedagens de verdade** (nenhum agente faz): GitHub — permissão mínima do `POST
…/pages` (Contents + Pages bastam?), o commit SEM pai num repositório que já tem `.github/workflows` (o GitHub
  aceita sem a permissão Workflows quando a árvore `.github` é a mesma?), o formato do cabeçalho de validade;
  Cloudflare — `PUT` do script SEM `main_module` (senão a reserva entra sozinha), `GET …/scripts/{nome}/settings`
  com `tags`, `POST …/subdomain`; Vercel — `GET /v6/deployments/{id}/files` (`uid` = SHA-1) e o tamanho, e que
  `GET /v9/projects/{nome}` traz o domínio de produção em `targets.production.alias` (ou `alias[].domain`) — sem ele
  o VNbobo não baixa a versão no ar da Vercel (decisão 11); DPAPI em OUTRA conta do Windows.
- Medir de novo o itch "depois de uma reconstrução com retenção" quando o B1 marco 1 gravar o `retained.json` de
  verdade (hoje: retenção simulada, 938).
- Integração no editor (D2) e na CLI (B1, marco 2); o passo a passo do E13 vem para `./limits` (S0-editor) — **FEITO
  na W15** (G8).
- Portão GLOBAL com a F5 fechada (arquiteto).

## Pedidos

_Pedidos das tarefas ao arquiteto da F7 (API nova, mudança de tipo, configs), com o caso que falha._

### Do S0 (arquiteto da F7) a outros donos — registrar quando a F5 fechar

1. **Arquiteto da F7 → `docs/CONTRATO_MUDANCAS.md`** (o S0 não editou docs gerais nesta rodada). Entradas prontas:
   - (a) data 2026-10-17, autor "arquiteto da F7 (S0, W11)"; arquivos: `packages/deploy/**` (NOVO: `package.json`
     com `@vnbobo/format` + `fflate` 0.8.3 já içado, `tsconfig.json` + `tsconfig.src.json` puro, `vitest.config.ts` —
     projeto `deploy`, achado pelo `packages/*`), `node_modules/@vnbobo/deploy` (link pelo npm), `package-lock.json`
     (2 entradas, por `npm install --prefer-offline`: nada baixado), `importer/src/context.ts` (tipos `DataDirSource`,
     `AssetSink`, `ImportOptions.sink`); o quê: esqueleto da F7 (tipos, stubs, limites, canário, contrato "sem rede",
     hospedagens falsas em stub); por quê: PLANO_F7 S0; impacto: aditivo (`sink` ainda não ligado).
   - (b) a CESSÃO de `importer/src/context.ts` e `importer/src/pkg/zip.ts` à I1 durante a F7 (PLANO_F7 §3).
2. **Arquiteto (docs) → `docs/ARQUITETURA.md` §2/§7** (PLANO_F7 §7): linha `@vnbobo/deploy` (Node; `./limits` puro;
   `./testing`), contratos `DeployTarget`/`DeployPlan`/`publish.json` em `deploy/src/types.ts`.
3. **Arquiteto (docs) → `docs/DEPENDENCIAS.md`**: `@vnbobo/deploy` usa `fflate` 0.8.3 (já instalado); PowerShell 5.1
   (DPAPI) e Git (só nos testes, `skipIf`) como ferramentas externas.

### Do B1 (W13, 18/10/2026 — `packages/cli/CONTRACT.md`, seção "B1")

1. **D1 (`test/github-real.test.ts:68–69`, `test/packages.test.ts:170` e `:176`)**: a NOVA linha de base dos sites
   (`local/dist`, B1 marco 1) traz `game/retained.json` (sempre gravado, `{ "files": [...] }` — o pedido 6 acima,
   atendido): o GitHub recebe o arquivo (`962 + cover` → `963 + cover`; `959 + cover` → `960 + cover`) e o itch e o
   `.zip` o excluem (`expected` e `all.length` − 1). Medido em 18/10, 22h25: 4 vermelhos só por essa contagem (itch de
   Salve, JANTAR e SUB; push do SUB). Os pedaços agora têm hash no nome e o `retained.json` é o formato acima.
2. **D1 (`test/canary.test.ts`)**: o `todo` do canário do B1 está coberto em `cli/test/deploy-f7.test.ts` (variável
   lida e apagada do ambiente, terminal, `publish.json`, pastas, objetos git descomprimidos, `jwt` do Cloudflare,
   ambiente do `vite build`).
3. **D1 (cosmético)**: o aviso de token da conta inteira do Cloudflare sai "O token d Cloudflare vale…" (falta o "a").

## Pendências do S0 (para depois da F5 — não feitas nesta rodada por colidirem com ela)

1. **Editor** (`packages/editor/**`, com a L01 da F6 — PLANO_F7 §2.1): despachante de `dev/project-server.ts` que
   recolhe `dev/*-route.ts` e NEGA POR PADRÃO (todo método fora de GET/HEAD sem `isTrustedWrite` → 403 antes da rota;
   exceção só com `ROUTE.untrustedWrites`), `log`/`catch` genérico pelo `redact` (depende do D1 marco 1 — até lá, o
   stub lança: ligar só depois); ponto `*.backstage.tsx` → `BACKSTAGE_PAGES`; `test/f7-server-guard.test.ts` (POST/PUT/
   DELETE/PATCH sem `X-VNbobo-Editor`, com `Origin` de outro site, com `Sec-Fetch-Site: cross-site`, de fora do
   loopback → 403 e a rota não é chamada; erro com o canário sai como `[token]`); rotas no pacote portátil
   (`launcher/package.ts`, ANTES da U1); `editor/package.json` com `@vnbobo/deploy` (+ entrada no lock, à mão).
2. **Limites do E13** (`editor/src/publish/limits.ts`: `HOSTS`, `checkHosts`, `siteStats`, `formatBytes`) mudam para
   `deploy/src/limits.ts` e o editor (`dev/publish-route.ts`, `test/publish-{core,route}.test.ts`) importa de
   `@vnbobo/deploy/limits`. Junto: `'deploy'` em `EDITOR_SOURCE_PACKAGES` de `editor/launcher/freshness.ts` (a
   lista FIXA dos pacotes cujo `src/` entra no build do editor — sem isso o lançador não percebe mudança nos limites).
3. **`tools/privacy`** (`@vnbobo/privacy`): pacote, junção, lock, projeto `privacy` do Vitest (L1 depende).
4. **Importador**: entrada `./core` (`package.json`), `tsconfig.src.json` cuja ÚNICA entrada é `src/core.ts`,
   `src/core.ts` (1ª versão) e o projeto opt-in `importer-e2e` (como o `runtime-e2e`; o `vitest.config.ts` da raiz está
   com mudanças da F5 em andamento — entrar depois).
5. Script `npm run publicar-engine` (exportação do L1) no `package.json` da raiz.
6. Portão GLOBAL com os pacotes novos (critério (a) do S0) — rodar quando a F5 fechar a V08.

**Situação na W14 (19/10/2026, arquiteto de plantão da F7):** 1 FEITO (despachante que recolhe `dev/*-route.ts` e nega
por padrão, `log`/`catch` pelo `redact`, `test/f7-server-guard.test.ts`, rotas no portátil, `@vnbobo/deploy` no
editor e no lock) menos o ponto `*.backstage.tsx` (sem consumidor fora da D2 ativa); 2 com a D2 (G8 do PLANO_F7
§2.2); 3 FEITO (junção + lock); 4 FEITO em parte (`exports` `./core`/`./worker` e o `tsconfig.src.json`; o projeto
`importer-e2e` não); 5 FEITO (`npm run publicar-engine`); 6 do fechamento da W13.

**Situação na W15 (21/10/2026, arquiteto do editor da F7 — T2):** 1 FEITO por inteiro (o ponto `*.backstage.tsx` →
`BACKSTAGE_PAGES` em `editor/src/app/backstage/pages.ts`, com a página Arquivo › Contas de publicação); 2 FEITO (G8:
acima, "Respostas … W15"; `'deploy'` e também `'importer'` em `EDITOR_SOURCE_PACKAGES`); 4: as `devDependencies` do
importador (`vite` 8.3.4, `playwright-core` 1.64.0 — os que o `e2e-worker-real` usa, já içados: nada baixado; a
entrada do lock à mão) FEITAS; o projeto opt-in `importer-e2e` é **PEDIDO ao arquiteto de plantão** (precisa de uma
linha no `vitest.config.ts` da RAIZ junto do arquivo do pacote — `packages/importer/CONTRACT.md`, seção W15).

## Portão

`npm run gate -- deploy` (typecheck de `tsconfig.json` + `tsconfig.src.json`, projeto `deploy`, prettier da pasta).

Medido no fim do S0 (17/10/2026): verde em 3,6 s — 2 configurações, 5 arquivos, 44 testes + 11 `todo`. Typecheck
GLOBAL (`node scripts/typecheck.ts`): 25 configurações, verde, 15 s. `prettier --check` global: o único aviso é um
arquivo da F5 em andamento (`editor/src/app/backstage/persistence.overlay.tsx`), fora do S0. O `npm test` global não
foi rodado nesta rodada (F5 rodando ao mesmo tempo, com testes no Edge): o que o S0 muda fora do pacote é só TIPO
(`context.ts`), coberto pelo typecheck global e pelo portão do importador.

W15 (21/10/2026, T2 — `npm run gate -- deploy --paths <os 9 caminhos da T2>`, `local/.cache/w15/T2/gate-deploy.log`):
**VERDE** — typecheck 2/2, 20 arquivos / 216 testes + 2 `todo` (o `fake-live.test.ts` novo e os casos novos de
`limits`/`cloudflare` dentro), Prettier OK, 72 s (máquina compartilhada com a T1 e o roteiro da D2 no Edge).

## W15 — correção final da AC1 (achado de produto: falhas sem inglês cru; 22/10/2026)

Registro na tabela "W15 — AC1: correção final" do `docs/CONTRATO_MUDANCAS.md`.

- `src/errors.ts`: `networkError` usa `networkCause` — o genérico `fetch failed` do Node some; os códigos de rede do
  `cause` (`ENOTFOUND`/`EAI_AGAIN`, `ECONNREFUSED`, `ECONNRESET`/`socket hang up`, `ETIMEDOUT`/`UND_ERR_*_TIMEOUT`,
  certificado) viram pt-BR; o resto vai como "(detalhe técnico: …)", redigido e curto como antes. `httpError`: a
  resposta da hospedagem vai como "(detalhe técnico: "…")" e SOME quando só repete a frase padrão do código
  (`isReasonPhrase`: "Not Found" no 404 etc.). Códigos dos erros iguais.
- `src/github.ts`: "(resposta: …)" → "(detalhe técnico: …)" na branch protegida e no envio recusado; a linha "Enviado:"
  com os bytes formatados (`formatSize`) e o número exato entre parênteses (o editor mostra o log em "Detalhes técnicos").
- Testes: NOVO `test/errors-w15.test.ts` (2); os de redação (`errors.test.ts`, `redact.test.ts`) verdes sem mudança.

## W16 — fechamento (arquiteto de plantão; 23/10/2026): a entrada pura `@vnbobo/deploy/browser`

O que a página do editor importa, sem caminho relativo até `src/` (pedido D2 1b / S0; desenho da tarefa D da W16):
NOVO `src/browser.ts` reexportando `types.ts`, `config.ts`, `publish-file.ts`, `limits.ts`, o `planDeploy`/
`limitRefusals` de `plan.ts` e as regras de `rules.ts` (o `redact.ts` fica fora: usa `Buffer`); `"./browser"` no
`exports`; `src/browser.ts` no `tsconfig.src.json` (a checagem sem os tipos do Node). `editor/src/deploy/protocol.ts`
e `targets.ts` trocaram os 4 imports relativos por `@vnbobo/deploy/browser`. Teste: `test/limits.test.ts` +1 (a entrada
no `exports`, no `tsconfig.src.json` e tudo o que ela reexporta lá; a pureza dos imports já era conferida arquivo a
arquivo). Entrada do ARQUITETO, como o barril: API nova = pedido aqui.

## W17 — conserto do grupo pipeline (caça a bugs pelo uso real; 23/10/2026)

**codigo-04 (maior) — CONSERTADO** ("Publicar no GitHub desliga, sem aviso, o domínio próprio ligado pelo GitHub").
Causa: (A) o plano só preservava `.github/**` do repositório — com o alvo SEM `cname` (CLI, `publish.json` de antes) e
o site local sem `CNAME`, o arquivo que o GitHub grava ao ligar o domínio em Settings › Pages saía (`plan.remove =
["CNAME"]`) e o build "a partir de branch" desligava o domínio; (B) com `cname: null` (o editor grava `null` com o
"Domínio próprio" vazio) o `commit` fazia `PUT …/pages { cname: null }` sem NENHUM aviso no plano (só
public/history/rights). Agora (`src/github.ts`, `planDomain` + `domainChangeWarning`, exportados do módulo, fora do
barril):

- `target.cname` AUSENTE = o VNbobo não mexe no domínio: o `CNAME` do repositório FICA quando o site local não tem o
  arquivo (o `preserve` do plano), sem `PUT`; o `CNAME` do site local manda (só no modo branch — no `workflow` o GitHub
  ignora o arquivo e vale o `pages.cname`);
- (1º conserto; a correção final abaixo trocou) `cname: null` = sem domínio (a semântica documentada desde a F7 — `editor/dev/deploy-route.ts` `syncCname`): o arquivo
  sai e o `commit` desliga no Pages, mas o PLANO AVISA antes de confirmar — aviso NOVO `domainChange` (o PRIMEIRO da
  lista), com o domínio, o endereço que fica (`<owner>.github.io/<repo>/`), o efeito nos saves dos jogadores (outra
  origem) e o que fazer para manter ("cancele e escreva <domínio> no Domínio próprio deste destino");
- `cname` = texto: o `CNAME` remoto fica se já for esse domínio (comparado pelo SHA-1 de blob com e sem `\n`/`\r\n`;
  antes saía e o build desligava o domínio que o `PUT` tinha acabado de ligar); outro domínio → sai e o plano avisa a
  TROCA; ligar o domínio num site do VNbobo que já está no ar avisa a mudança de endereço (no 1º envio, não);
- `siteUrl` sem o do alvo = `defaultPagesUrl(owner, repo, <domínio DEPOIS da publicação>)` (antes `target.cname ??
pages.cname`: com `null` dava o domínio que ia ser desligado);
- o domínio que vem do GitHub entra no aviso só se for um domínio (`DOMAIN_RE`); senão pelo `externalText` (redigido,
  curto).

Decisão (com motivo; **SUBSTITUÍDA na correção final, abaixo** — `null` agora preserva): o `null` explícito continua DESLIGANDO (com aviso) em vez de preservar — o achado aceita as duas
saídas ("preservado OU o plano avisa claramente"), e preservar quebraria quem limpa o campo para deixar de usar o
domínio. O verificador independente (`local/.cache/w17/confirm-codigo/c04-cname.test.ts`) cobrava a preservação no
caso do editor; rodado sobre o conserto (cópia em `local/.cache/w17/FIX/pipeline/c04/out-c04-after.json`): editor-null =
o aviso `domainChange` em 1º e o domínio desligado como avisado; cli-undefined = o `CNAME` fica, o domínio continua e
nenhum aviso. Pedido ao editor abaixo (sugerir o domínio que o GitHub já tem).

Tipos: `PlanWarningCode` + `'domainChange'` (aditivo; o editor mostra os avisos genericamente, `data-code`);
comentário normativo de `GitHubPagesTarget.cname` (ausente × `null` × texto). `testing/fake-github.ts`: opção NOVA
`cnameFromBranch` (padrão desligada = o de antes) — o build "a partir de branch" relê o domínio do `CNAME` da branch,
como o GitHub real. Teste NOVO `test/github-cname-w17.test.ts` (10 casos: A, B, mesmo domínio, troca, ligar, regras
puras, aviso redigido); rodados os 8 de integração com o `github.ts` de ANTES: **6 VERMELHOS** (os 2 verdes: endereço
com o domínio no caso A e `null` sem domínio — o que já funcionava). O teste do achado
(`local/.cache/w17/codigo/deploy-cname.test.ts`, 2 que FALHAVAM) passa. Portão `npm run gate -- deploy --paths …`
VERDE: typecheck 2/2, 22 arquivos / 229 testes + 2 `todo`, Prettier OK.

### W17 — correção final: `cname: null` não desliga mais o domínio (o verificador independente achou o beco)

O 1º conserto avisava e DESLIGAVA com `null` ("cancele e escreva <domínio> no Domínio próprio deste destino"), mas o
editor NÃO tem como escrever o domínio num destino já configurado ("Mudar destino › No GitHub Pages" só seleciona, a
busca de comandos não acha nada, a janela só tem Mudar destino / Contas de publicação… / Publicar / Fechar): para quem
publica pelo editor — o caso comum, o campo nasce vazio — o aviso mandava fazer o impossível, e o único caminho real
(Esquecer a conta, configurar de novo, colar o token outra vez) ficava escondido. O teste do confirmador que cobrava a
PRESERVAÇÃO no caso do editor continuava vermelho.

**Decisão nova (com motivo):** o VNbobo **só LIGA ou TROCA** o domínio; **nunca o desliga sozinho**. `cname: null` (o
"Domínio próprio" vazio — quase sempre "não preenchi", não "desligue") passa a valer como AUSENTE: o `CNAME` do
repositório FICA (o site local não o tem: `syncCname` do editor tira o arquivo da pasta com `null`), nenhum `PUT
…/pages`, e o plano INFORMA — código NOVO **`domainKept`** (o primeiro da lista): "O domínio próprio <x>, ligado no
GitHub, continua: o site fica em https://<x>/ (o endereço <owner>.github.io/<repo>/ leva a ele). Para desligar o
domínio, remova-o no GitHub: Settings › Pages › Custom domain › Remove (https://github.com/<owner>/<repo>/settings/pages)."
— um caminho que EXISTE. Quem limpa o campo para deixar de usar o domínio perde só a conveniência (desliga no GitHub,
onde a própria documentação do GitHub manda); quem nunca tocou no campo não perde mais o domínio nem o progresso dos
jogadores (outra origem). O aviso `domainChange` fica para: TROCA (texto diferente), LIGAR com o site no ar e — único
jeito de o plano desligar — o arquivo `CNAME` do site VAZIO no modo branch ("…o DESLIGA (o arquivo CNAME da pasta do
site está vazio) … Para manter o domínio, cancele e escreva <x> nesse arquivo CNAME (ou apague o arquivo)").

Código (`src/github.ts`): `planDomain` (ausente e `null` pelo mesmo caminho), `domainKeptNotice` (NOVA, exportada do
módulo, fora do barril), `commit` só faz `PUT …/pages` com um domínio em texto diferente do do GitHub (antes: também
`{cname: null}`). `src/types.ts`: `PlanWarningCode` + `'domainKept'` (aditivo — o editor e a CLI mostram os avisos
genericamente; nenhum `Record<PlanWarningCode, …>` no repositório); comentário normativo de `GitHubPagesTarget.cname`.
Teste `test/github-cname-w17.test.ts` (12): o caso (B) reescrito — o domínio continua no 1º E no 2º Publicar, o
`CNAME` fica na branch, 0 `PUT …/pages`, `domainKept` em 1º com o caminho do GitHub e SEM "Domínio próprio"; `null`
sem `siteUrl` = o endereço do domínio; `null` sem domínio no GitHub = nada; o `CNAME` do site vazio = `domainChange`
com o caminho; regras puras. Com o `github.ts` do 1º conserto: **6 dos 12 VERMELHOS** (3 de integração;
`local/.cache/w17/FIX/pipeline-final/ab/out-deploy-prev.txt`). Os testes do achado e do confirmador (cópias em
`local/.cache/w17/FIX/pipeline-final/confirm/`) **5/5 verdes**, inclusive o c04 `editor-null` (domínio preservado).
Edge + build de PRODUÇÃO do editor, VNBOBO_TEST=1, hospedagens FALSAS, **SÓ PELA INTERFACE** (configurar com o campo
vazio → Publicar → Publicar agora → Publicar de novo; `local/.cache/w17/FIX/pipeline-final/c04/e04-ui.ts`,
`out-e04-ui.json`): `domainKept` em 1º, `pages.cname` e o `CNAME` na branch mantidos nas 2 publicações, 0 `PUT
…/pages`, 0 pedido para fora do PC, 0 problema na página — VERDE. Regressão do Publicar no Edge (`editor/e2e/F7-D2-publish.ts`, sem domínio): VERDE 46/46. Portão `npm run gate -- deploy --paths …` VERDE (22
arquivos / 231 testes + 2 `todo`).

### Pedidos da W17 (pipeline)

0. **Correção final — os pedidos 1a/1b abaixo deixaram de ser necessários para o domínio não cair** (o plano preserva
   e informa). Continuam úteis como melhoria: (a) um "Configurar…" na barra do destino (`openSetup`); (b) mostrar no
   campo o domínio que o GitHub tem. E a dica do campo (`editor/src/deploy/panels.tsx`, "deixe vazio para usar o
   endereço do GitHub") deve dizer a regra nova: "deixe vazio para não mexer no domínio (sem domínio, o endereço do
   GitHub)"; o comentário de `syncCname` (`editor/dev/deploy-route.ts`, "sem domínio") vale para a PASTA do site — o
   Pages não é mais desligado.
1. **Ao dono do Publicar no editor** (`editor/src/deploy/**`, `editor/dev/deploy-route.ts`) — dois, achados no roteiro
   do Edge desta tarefa (`local/.cache/w17/FIX/pipeline/c04/e04-edge.ts`):
   a. **não há como reabrir a configuração de um destino já pronto** na janela do Publicar: "Mudar destino › No GitHub
   Pages" só o seleciona (`chooseDestination` com `targetReady`), e `openSetup` (`editor/src/deploy/flow.ts`) não tem
   quem chame — o aviso `domainChange` diz "cancele e escreva <x> no Domínio próprio deste destino", e hoje a pessoa
   não acha onde (o roteiro reabre pelo estado da janela). Pedido: um "Configurar…" (ou "Mudar o domínio…") na barra
   do destino que chame `openSetup(store, kind)`;
   b. quando o GitHub já tem um domínio ligado (`driverData.pagesCname` do plano, no servidor) e o "Domínio próprio"
   está vazio, SUGERIR o domínio (ou um botão "Manter o domínio <x>" ao lado do aviso `data-code="domainChange"`).
   Caso: `test/github-cname-w17.test.ts` "(B) … o plano AVISA".

## W17 — fechamento (arquiteto de plantão; 23/10/2026)

Pedido 2b do pipeline APLICADO: a regra NOVA do domínio (o VNbobo só liga ou troca; `cname` ausente ou `null` = não
mexe — o `CNAME` do repositório fica, aviso `domainKept`; desligar é no GitHub, Settings › Pages › Custom domain ›
Remove) está em `docs/F7_DESENHO.md` §4 (normativa) e no `docs/COMO_USAR.md` §2.10; a dica do campo no editor
(`editor/src/deploy/panels.tsx`, pedido 3c) diz "deixe vazio para não mexer no domínio". Nenhuma linha do
`@vnbobo/deploy` mudou neste plantão. Melhoria que ficou (próxima fase do Publicar): mostrar no formulário do destino o
domínio que o GitHub tem (`driverData.pagesCname`, pedido 3b).

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote:

- `guards.ts`: `TEST_ENV_VARS = [VITEST, VNBOBO_TEST, NOVELO_TEST]` (o nome antigo continua marcando teste — o
  VNbobo aberto pelo `Novelo.cmd` de um pacote antigo herda só ele); `brandEnv(nome, env)` = `VNBOBO_<nome>` com a
  antiga `NOVELO_<nome>` de reserva (a CLI e o editor usam). Testes: `credentials-guard.test.ts`.
- `credentials.ts` (cofre): pasta `%LOCALAPPDATA%\VNbobo\credentials` (`VAULT_ROOT`); `legacyDir` (padrão
  `%LOCALAPPDATA%\Novelo\credentials`, `LEGACY_VAULT_ROOT`): enquanto o cofre novo não tem `accounts.json`, as
  contas do antigo são COPIADAS na 1ª operação (o DPAPI é da conta do Windows, sem entropia: o token abre igual);
  a antiga nunca muda. Em teste as duas pastas reais são recusadas. Teste com o DPAPI de verdade:
  `credentials.test.ts` ("W19: as contas do cofre ANTIGO…").
- `cloudflare.ts`: a etiqueta GRAVADA continua `novelo` (`SCRIPT_TAG` — os Workers publicados antes a têm);
  `OWN_SCRIPT_TAGS` reconhece `novelo` e `vnbobo`. `testing/fake-cloudflare.ts`: `taggedScripts` e `scriptTags()`.
  Teste: `cloudflare.test.ts` (3 casos).
- Textos (User-Agent `VNbobo/…`, mensagens, commit `VNbobo: …`, nome do Worker de reserva `vnbobo-worker.js`)
  renomeados; o `build.json` reconhecido continua `novelo-build/1`.
- Correção final da W19: `brandEnvName(nome, env)` — o NOME da variável que o `brandEnv` leu (`NOVELO_<nome>` só quando
  a nova não existe e a antiga sim; senão `VNBOBO_<nome>`), para as mensagens citarem a que a pessoa definiu (a CLI no
  `VNBOBO_BUILD_ALLOW`). Teste: `credentials-guard.test.ts`.

## PE43 — pacote do itch.io com a mídia agrupada (trilha PACK; 31/10/2026)

Pedido PE43 do jogo de teste (validação D7): o itch.io recusa sites com mais de 1.000 arquivos e um jogo com ~1.000
imagens não cabia. Desenho normativo: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7 (PE43–PE46)"; formato:
FORMATO §12 ("Pacotes de mídia": `BuiltFile.pack`, `BuildManifest.packs`, `mediaPackIssues` — do S0).

**O que existe:**

- `src/media-packs.ts` (novo, Node): `planMediaPacks(siteDir, manifest, sizes)` → `MediaPackLayout` (pacotes com
  caminho, bytes, sha256 e os arquivos na ordem; arquivos agrupados; maior pacote); `mediaPackBytes` (a concatenação
  crua, lida do disco); `packedBuildJson`/`packedBuildJsonFile` (o `build.json` DO PACOTE: o mesmo JSON com `packs` e
  `BuiltFile.pack`, compacto como o build grava); `assetOfImageKey`/`imageKeysByAsset`.
- O que entra: SÓ imagens de `images` de assets citados por slides pela conta do runtime (`collectAssetIds` de cada slide
  cru dos pedaços — a mesma do `AssetResolver.prepare`), raster (`PACK_IMAGE_MIMES`), menores que
  `PACK_MAX_FILE_BYTES` (1 MB). Ficam SOLTAS: áudio, vídeo, fontes, JSON, miniaturas, SVG e toda imagem citada FORA da
  conta — qualquer string do `project.json` fora do mapa `assets` (tema, personagens, layouts…), das tabelas, dos
  scripts (texto com o id) e as strings de um slide que são imagem mas não entram no `collectAssetIds` (parâmetros de
  módulo/desafio); um arquivo dividido por duas chaves só vai se as duas puderem. Slide com imagem por EXPRESSÃO
  (`collectDynamicAssetIds`): todas as imagens soltas (o player só serve do pacote o que um `prepare` pediu).
- Ordem do 1º uso (capítulos → seções → pedaços → slides → assets → variantes). O pacote fecha na troca de capítulo e
  ANTES de um slide que não cabe inteiro em `PACK_TARGET_BYTES` (512 KB): um slide pede UM pacote (o slide que sozinho
  passa do alvo se divide arquivo a arquivo). Nome `game/media/packs/<n>.<hash8>.bin` (n desde 1; hash8 do sha256 do
  pacote) — imutável, no `CacheFirst` de `/game/media/` do service worker.
- `packages.ts` (itch): `ItchZipTarget.packMedia` (`auto` padrão | `always` | `never`); `auto` agrupa só quando a lista
  final (com o `LICENSES.txt`) passaria de `TARGET_LIMITS['itch-zip'].maxFiles`. O plano troca os arquivos agrupados
  pelos pacotes e o `build.json` pelo reescrito (`generated` com o sha256 deles; `driverData.mediaPacks` com o desenho
  para o `commit` remontar do disco — o hash do plano confere, mudou = `site.changed`). Ainda acima do limite = RECUSA
  `limit.over` antes de gravar: "Mesmo com as imagens agrupadas em N pacote(s), o site tem X arquivos e o itch.io aceita
  até 1000." + o que fica solto e o que fazer. Sem nada agrupável = a recusa de SEMPRE do limite ("O site tem X
  arquivos e o itch.io aceita até 1000." + "O itch.io não aceita este pacote. Diminua o jogo…"), salvo quando o motivo
  é imagem por expressão: `MediaPackLayout.dynamicSlide` (o 1º slide com `collectDynamicAssetIds` não vazio) e a recusa
  diz "As imagens não puderam ser agrupadas em pacotes porque o slide "<id>" (capítulo "<id>") troca imagem por
  expressão…" + trocar por imagens fixas, diminuir ou publicar em outro lugar. O registro do `commit` diz "Imagens agrupadas: A arquivo(s) em N pacote(s) (X arquivos no pacote)."
  (`mediaPacksLine`); `planMediaPacksData(plan)` lê o resumo.
- `site.ts`: `isCompressedPath` também para `game/media/packs/*.bin` (no zip, GUARDADO, sem deflate).
- `config.ts`: `PACK_TARGET_BYTES`, `PACK_MAX_FILE_BYTES`, `PACK_IMAGE_MIMES`. `types.ts`: `ItchZipTarget.packMedia`.
- O site comum, o `.zip`, GitHub/Cloudflare/Vercel e o `vnbobo build`: IGUAIS (nada aqui roda fora do itch).

- Guarda do player: só agrupa se algum `.js` do site (fora de `game/`) contém `PACK_READER_MARKER`
  (`'vnbobo-media-packs/1'` = `MEDIA_PACK_READER` do `@vnbobo/player`, conferido por teste): um site gerado com um player
  de ANTES leria os arquivos agrupados como 404. Sem a marca = sem pacotes: acima do limite, a recusa de SEMPRE do
  limite (correção final 31/10: a recusa "player de antes / gere o site de novo" saiu — com o `packages/player/dist`
  ainda sem o leitor, gerar de novo não resolvia e o usuário ficava num laço; e quebrava o teste de 1.001 JSON do
  `packages.test.ts`); abaixo = o zip de antes. Até o `packages/player/dist` ser remontado com o leitor (plantão, no
  fechamento), a CLI recusa como antes — nunca grava um jogo quebrado.

**Medido (31/10, máquina compartilhada):**

| Critério | Medida |
|---|---|
| ≤ 1.000 arquivos → o zip de HOJE | sha256 do zip do itch com o `packages.ts` do HEAD × o novo (padrão `auto`) em 5 sites locais (39, 166, 520, 939 e 23 arquivos): **iguais nos 5**; teste: `auto` = `never` byte a byte e o `build.json` do zip = o do disco |
| sintético 1.100 imagens (deploy) | 1.112 arquivos no site → **19 no zip**, 8 pacotes, maior 523.500 B, 1.101 arquivos agrupados (+ a variante de cor), ~5 s; `mediaPackIssues` = []; sha256 de CADA recorte = o do arquivo solto; 2 rodadas = mesmo sha256; pacotes GUARDADOS (método 0) no zip; nenhum pacote mistura capítulos; tema/parâmetro de módulo/imagem ≥ 1 MB soltos |
| sintético 1.100 imagens (build de verdade + Edge) | `vnbobo build` (48 s) → zip com **252 arquivos**, 221 pacotes (slide de ~600 KB = 2 pacotes), maior 505.192 B, 70,3 MB |
| 1.100 áudios | recusa `limit.over` "Mesmo com as imagens agrupadas em 1 pacote(s), o site tem 1111 arquivos…" e nenhum `.zip`/`.tmp` gravado (só áudios, nada agrupável: a recusa de sempre) |
| `always` em sites locais (só medida, privado) | 520 → 121 arquivos (41 pacotes); 939 → 386 (59); 166 → 75 (7); `mediaPackIssues` = [] nos 3 |

Testes: `test/pe43-media-packs.test.ts` (6). Portão `npm run gate -- deploy --paths …` verde (23 arquivos, 244 testes).

**Pedidos (ao plantão):** (1) barril: exportar `mediaPacksLine`, `planMediaPacksData` e o tipo `MediaPacksPlanData`
(`src/packages.ts`) — a CLI lê `driverData.mediaPacks` por forma até lá, e o Publicar do editor (itch) pode mostrar a
linha; (2) `publish-file.ts`: aceitar `packMedia` no alvo `itch-zip` do `publish.json` (hoje o validador o descarta;
a CLI tem `--agrupar-midia`/`--sem-agrupar` e o padrão `auto` vale para todos); (3) FORMATO §12 diz "as imagens e
miniaturas agrupadas" — pelo desenho as miniaturas ficam SOLTAS (`thumbUrl` é síncrono e fora dos slides): corrigir a
frase.

### Fechamento do plantão PE43–PE46 (31/10/2026)

- Barril (pedido da PACK): `mediaPacksLine`, `planMediaPacksData` e `MediaPacksPlanData` saem de `src/index.ts` (a CLI
  continua lendo `driverData.mediaPacks` pela forma; funciona igual).
- `publish.json` (pedido da PACK): o alvo `itch-zip` aceita `packMedia: "auto" | "always" | "never"` (validado; valor
  errado = erro em `$.targets[i].packMedia`; ausente = `auto`, como antes) e a serialização canônica o mantém (depois
  de `page`). Teste: `test/oncall-pe43-publish-file.test.ts`.
- `packages/player/dist` remontado com a marca do leitor: o `export --itch` acima de 1.000 arquivos agrupa.

## PACKER — PE48, PE49, PE50 (pacotes do itch.io por capítulo, poses de personagem, `retained.json`; 31/10/2026)

Pedidos do jogo de teste na adoção do pacote do itch.io (`ed26260`). Desenho normativo: `docs/CONTRATO_MUDANCAS.md`,
"Pedidos da adoção do itch.io (PE47–PE50)" (S0); formato: FORMATO §12 (`MediaPackInfo.sections`, opcional — do S0).
Repros SINTÉTICOS (personagens `ana`/`beto`, capítulos `cap1`…, bytes/PNG de ruído); nada de jogo real.

**O que mudou:**

- `src/media-packs.ts#planMediaPacks` — **PE48:** conta o slide RESOLVIDO (`createSlideResolver` com o projeto como
  contexto — personagens, layouts, assets; todos os pedaços lidos antes): o conjunto de cada slide =
  `collectAssetIds(resolvido)`, o `mountAssetIds` do runtime menos o mundo. O retrato/pose de personagem que uma fala
  mostra e os objetos de layout entram; a varredura "fora dos slides" do `project.json` deixa de olhar `characters` e
  `layouts`. `MediaPackLayout.loose` = `{ reason, files, bytes }[]` (arquivos distintos de `images`, só os motivos com
  arquivo, na ordem de `LOOSE_REASONS`): `formato` · `grande` · `expressao` · `tema` · `tabela` · `script` ·
  `parametro` · `nao-resolvido` · `compartilhada` · `fora-dos-slides` (a ordem também é a prioridade quando um arquivo
  tem dois motivos). Slide que não resolve (ou fora da forma): as imagens dele soltas (`nao-resolvido`). Um site sem
  `stage`/`characters` (fora da forma) resolve com 960×540 e `[]` — não quebra.
- **PE49:** grupo de cada arquivo = o CONJUNTO DE CAPÍTULOS que o usa: `ch:<id>` ou `set:<ids ordenados>`; dentro de um
  capítulo, a imagem REUSADA (volta depois de mais de `PACK_REUSE_GAP_SLIDES` = 4 slides sem ela) vai para o grupo
  `ch:<id>+r` (PE47: o slide frio que junta imagens de vários pontos pede poucos pacotes — o repro do S0 caiu de 8 para
  2). Pacotes por grupo na ordem do 1º uso, fechando em `PACK_TARGET_BYTES` (o slide não se divide DENTRO do grupo);
  grupo `set:` com 1 arquivo = solto (`compartilhada`). Com `maxFiles` (o `packages.ts` passa o limite do itch), se a
  lista final (`sizes` − agrupados + pacotes) passaria do limite, os grupos `set:` voltam ao grupo do 1º capítulo que
  os usa (o PE43), do menor para o maior (bytes; empate pelo nome), em lotes, até caber — `MediaPackLayout.demoted =
  { groups, files }`. Pacotes numerados na ordem de ABERTURA. `PlannedMediaPack.sections` (as seções que citam algum
  arquivo do pacote, ordem do projeto) → `MediaPackInfo.sections` no `build.json` do pacote (`packedBuildJson`, só
  seções que o manifesto tem); `PlannedMediaPack.group` (diagnóstico).
- `src/packages.ts` — **PE50:** o `.zip` e o itch gravam `game/retained.json` com os bytes exatos `{"files":[]}`
  (`RETAINED_EMPTY`; `generated` com o sha256; o do site e os pedaços retidos continuam fora — `exclusionReason` igual).
  Conta no limite (+1 arquivo). `MediaPacksPlanData.loose`/`.demoted` (opcionais) e `mediaPacksLooseLine(m)`:
  "Imagens soltas: N (X) — motivo: n, …." + "K imagem(ns) de vários capítulos foram para o pacote do 1º capítulo que as
  usa (para caber no limite)." — no registro do `commit`, depois de "Imagens agrupadas: …".
- `src/config.ts`: `PACK_REUSE_GAP_SLIDES = 4`.
- `cli/src/commands/export.ts`: a linha "Imagens soltas: …" depois de "Imagens agrupadas: …" (`looseLine`, lendo
  `driverData.mediaPacks.loose`/`demoted` pela forma, como já fazia com o resto).
- `player/src/offline.ts`: **sem mudança** — a medida mandou não mexer (o plano por asset → `builtFileFetchPath` já pede
  só os pacotes do capítulo: +0,0 %).

**Compatibilidade:** marca do leitor continua `vnbobo-media-packs/1` (nada muda em como se lê um pacote; o player de
`ed26260` ignora `sections` e já prepara o slide resolvido); o player novo lê os pacotes do PE43 (sem `sections`);
`vnbobo build` e o site comum: iguais; o `.zip`/itch abaixo do limite: iguais + o `retained.json` vazio; projetos
importados: o agrupamento só roda no itch (acima do limite ou `always`); imagens: bytes iguais (concatenação crua);
saves: nada muda; sem dependência nova.

**Medido (31/10, máquina compartilhada — outra trilha e um jogo de teste rodando):**

| Critério | Antes (`ed26260`) | Depois |
|---|---|---|
| PE48 — pose/retrato citados por fala | soltos | **agrupados** (deploy, CLI e Edge); pose só em `characters` solta com `fora-dos-slides` |
| PE48 — Edge, fala fria (`?slide=`) em 3 slides (zip do itch servido) | — | retrato por `blob:` nos 3, **0 misses**, 0 aviso de miss, 0 imagem incompleta |
| PE48 — resumo do export | só "Imagens agrupadas" | + "Imagens soltas: N (X) — motivo: n" (teste da CLI) |
| PE49 — "Baixar capítulo", repro do S0 (3 cap × 2 seções, 30 compartilhadas), plano REAL do player (`planChapter`) | +56,5 % (cap2/cap3; 6 de 10 pacotes com imagem de outro capítulo) | **+0,0 %** nos 3 capítulos, **0** pacote com imagem de outro capítulo |
| PE49 — slide frio do repro PE47 (8 imagens reusadas de 8 slides) | 8 pacotes | **2** (880 KB) |
| PE49 — slide frio do repro S0 (`cap3.b5`) | 2 | 2 |
| PE49 — sintético de 1.060 imagens (deploy) | 106 pacotes, 115 arquivos no zip | 106 pacotes, 116 (+1 = o `retained.json`) |
| PE49 — o e2e do plantão PE43–46 (1.060 PNG, build de verdade, Edge) | 17 pacotes, 50 arquivos | 17 pacotes, **51** (+2 %: o `retained.json`); os 3 cenários dele verdes |
| PE49 — acima do limite com 11 imagens "compartilhadas" | — | 6 grupos voltam ao 1º capítulo, zip com 1.000 arquivos, dito no resumo |
| PE49 — Edge, SW: "Baixar capítulo" de `cap1` → sem rede | — | pacotes no cache só os de `cap1` (índice `sections`), `cap1` inteiro com **0 requisição falha**, 0 imagem ruim |
| PE50 — `.zip` e itch | sem `game/retained.json` | `{"files":[]}` nos dois; 2 rodadas = mesmo sha256 |
| PE50 — Edge com SW (título → Capítulos → Baixar → Começar → 3 slides → recarregar) | **1 × 404** `/game/retained.json` + 1 "Failed to load resource" (mesmo fluxo com o arquivo apagado do servidor) | **0 × 404**, 0 "Failed to load resource" |
| `mediaPackIssues` | — | [] em todos os zips dos testes |

Testes: `deploy/test/pe48-character-packs.test.ts` (2), `pe49-chapter-packs.test.ts` (4), `pe50-retained.test.ts` (4),
apoio `pe49-site.ts`; `cli/test/pe48-export-loose.test.ts` (2), `pe50-export-retained.test.ts` (2);
`player/test/pe49-offline-plan.test.ts` (1), `e2e-pe49-pe50.test.ts` (4, Edge, portas 6240–6249; medidas em
`local/.cache/f8k/packer-e2e.ndjson`). Portões: `deploy` verde (27 arquivos, 259 testes); `cli` verde (45 arquivos,
383 testes; typecheck refeito depois de um ajuste de tipo num teste novo); `player` (unitários + e2e): 85 de 86 arquivos
verdes, 465 testes — o único vermelho é `e2e-pe47-entry.test.ts`, arquivo NOVO da trilha LOAD (em andamento ao mesmo
tempo; o `beforeAll` dele passou de 900 s com a máquina carregada), fora destes caminhos; `e2e-pe43-packs`,
`e2e-oncall-pe43-46` e `e2e-w18` verdes.

**Desvios:** (1) dois testes de OUTROS donos afirmavam o oposto do desenho do PE50 ("o zip sai sem `retained.json`") —
ajustados no mínimo, com comentário: `deploy/test/packages.test.ts` (3 asserções: o vazio no `.zip`, no itch e +1 na
contagem dos sites reais) e `cli/test/export-f7.test.ts` (1 asserção). (2) O critério "sintético de 1.060 imagens do
plantão" foi medido num equivalente no deploy (mesma forma: 2 capítulos, 10 imagens por slide, sem imagem de dois
capítulos) com o agrupamento de `ed26260` lado a lado; o e2e do plantão (`e2e-oncall-pe43-46`) roda no portão do player.
(3) Portas: 6240–6249 (a instrução da tarefa; o S0 listava 6220–6229).

**Pedidos (ao plantão):** (1) barril: exportar `mediaPacksLooseLine`, `RETAINED_EMPTY` e os tipos `LooseReason`/
`LooseImages` (o Publicar do editor pode mostrar a linha das soltas; a CLI lê a forma até lá); (2) FORMATO §12: dizer
que a imagem REUSADA dentro do capítulo vai para os pacotes de reuso do capítulo (`PACK_REUSE_GAP_SLIDES`) e que um
grupo de vários capítulos com 1 arquivo fica solto (`compartilhada`); (3) `packages/player/dist` não precisa ser
remontado por esta trilha (nada do player mudou).

### Fechamento do plantão PE47–PE50 (31/10/2026)

- Barril (`src/index.ts`): exporta `mediaPacksLooseLine`, `RETAINED_EMPTY`, `LOOSE_REASONS` e os tipos `LooseReason`/
  `LooseImages` (pedido 1 da PACKER). A CLI usa a linha do deploy (a cópia dela saiu).
- FORMATO §12 descreve os pacotes de reuso (`PACK_REUSE_GAP_SLIDES`) e o solto `compartilhada` (pedido 2).
- Conferido de ponta a ponta no Edge: `player/test/e2e-oncall-pe47-50.test.ts` (1.080 imagens, 3 capítulos,
  personagens; 62 arquivos no zip, 17 pacotes, 2 soltas: a pose sem fala e o retrato-padrão do layout usado também pela
  `demo`).

## OFFLINE — PE53 e PE51 (Baixar capítulo sem os lançadores inteiros; a conta única; o resumo do export; 31/10/2026)

Desenho: `docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da 90f5214 (PE51–PE53)" (S0 do plantão f8l). Repros
SINTÉTICOS (`menu`/`bonus`/`cap1`/`cap2`/`ana`); nada de jogo de verdade. Portas 6920–6929 (o e2e).

**Feito.**

- `src/media-packs.ts` (PE53, a conta única): o passo 2 usa `playAssetIds(resolvido, projeto)` do formato — `shown`
  (o resolvido + o retrato de cada fala, inclusive a pose citada só por `line.expression` sem vaga no layout) para o
  uso por capítulo/seção/slide e o `MediaPackInfo.sections`; `dynamic` segue solto como `expressao`. Consequência
  DECLARADA: a pose citada só pela fala entra no uso do capítulo dela — o agrupamento (`set:`) de projetos com poses
  assim pode mudar; imagens com os mesmos bytes; marca `vnbobo-media-packs/1`; pacotes antigos seguem válidos (o
  "Baixar capítulo" planeja por arquivo; o R1-06 recria sob demanda).
- `src/packages.ts` (PE51): nos pacotes `.zip` e itch o `game/retained.json` sai do `summary.excluded`/`plan.excluded`
  (o pacote leva o vazio do PE50); o pedaço retido continua "fora do envio". Alvos de hospedagem: não passam aqui
  (`rules.ts` intocado; o `retained.json` do site vai).
- `player/src/offline.ts` (PE53; o resumo do player vai no relatório): `planChapter` leva do launcher só o RETORNO
  MÍNIMO — as seções FIXAS (`fixedReturnSections`: as que contêm `project.start`, `project.titleSlide`,
  `project.cover.slide` e as referências do `project.json` do PRÓPRIO capítulo — pausa, HUD, Regras do Capítulo), as
  seções de launcher aonde um slide do capítulo leva (`forEachReference`) e as com slide cujo `startChapter` (modo
  `start`/`continue`) abre o capítulo (`leadsToChapter`; lidas para inspecionar e só então postas no plano); a conta
  de imagens é `playAssetIds` (saiu o `characterImage` solto) + as variantes pelo `collectImageRefs` do resolvido; TODO
  slide é resolvido (antes só os com campo da F5). Aditivos: `PlannedFile.part`, `ChapterPlan.chapterBytes`/
  `returnBytes`/`returnSections`, `fixedReturnSections`, `leadsToChapter`. `downloadQuestion`: "Baixar N para jogar sem
  internet? (capítulo X + volta ao menu Y; use o Wi-Fi se puder)" (uma parte só = o texto de sempre). A adoção
  (`chunksAllCached`) exige do launcher só as seções fixas. O tamanho lembrado passa a `offline-size2` (o de antes,
  com os launchers inteiros, não vale). Registros de antes (launchers inteiros) continuam `done`.
- `cli/src/commands/export.ts` (PE51): a linha `game/retained.json: vazio (nenhum pedaço retido)` (`RETAINED_EMPTY_LINE`).
- **Correção final (achados do verificador, 31/10/2026).** (1) Adoção W18: o plano tomava "pedaço fora do cache"
  por "não leva ao capítulo" e ADOTAVA um build em que só a seção do menu com o `startChapter` mudou (sem rede, o fim
  do capítulo voltava a um pedaço nunca baixado — regressão). Agora o registro guarda (aditivo) `returnSections` e
  `skippedChunks` (os pedaços de launcher inspecionados que não levam ao capítulo); o `chunksAllCached` exige as
  fixas + as `returnSections` do registro (recusa sem rede); na adoção o pedaço com hash fora do cache é lido DA REDE
  (só o JSON) e inspecionado — se leva ao capítulo, o `missingFromCache` o acusa e não adota; os de
  `skippedChunks` com o mesmo nome não são relidos (`planChapter(..., { knownSkipped })`). Registro sem os campos
  (anterior): a seção mudada é lida da rede (correto, alguns KB de JSON a mais). (2) A falha de leitura na inspeção
  não é mais engolida: no plano online o "Baixar capítulo" acusa (antes saía `done` sem a seção do retorno); na
  adoção o capítulo fica como estava. (3) DECLARADO (sem mudança): o retorno mínimo é por SEÇÃO, mas o download é por
  PACOTE — um pacote que junta imagens de uma seção do retorno com as de outra seção do mesmo launcher (`sections`
  [extras/cenas, extras/creditos] no repro do verificador) traz essas imagens a mais (+350 KB num capítulo sintético).
  Separar seção de retorno no agrupamento fica pendente (mudaria o agrupamento de projetos existentes).
  Testes: `player/test/pe53-offline-plan.test.ts` +4 (menu que abre o capítulo mudou → não adota; idem com registro
  antigo; só a galeria mudou → adota lendo só o JSON novo, 0 mídia; falha na inspeção → o plano lança).

**Desvios do desenho do S0 (declarados).** (1) O `start` PRÓPRIO de cada launcher NÃO entra no retorno: não é destino
do fim do capítulo (`endShowDestination`: `returnTo`, título, `project.start`) e o critério (0 pacote só do `bonus`)
não fecha com ele — o `bonus` do repro começa na galeria. Entram no lugar o `project.start` e o `cover.slide`. (2) A
ação que "leva ao capítulo" é só o `startChapter` `start`/`continue` (o único que grava `returnTo`): o `replay` (a
galeria de cenas dos extras revê capítulos) e o `goto` para um slide do capítulo não puxam a seção. (3) Entram também as
seções de launcher aonde um slide do capítulo LEVA (ex. o último slide vai aos créditos do menu) e as do `project.json`
do capítulo (pausa/HUD/regras que moram no launcher) — antes vinham de graça com o launcher inteiro. (4) No repro do
S0 a pose citada só pela fala vira `compartilhada` (solta: o grupo `set:cap1,cap2` tem 1 arquivo) — o critério
"`sections` ⊇ [cap1/a, cap2/a]" é provado no repro da trilha (`test/pe53-site.ts`, o grupo tem 2 arquivos).

**Medido.**

| Critério | Antes (S0) | Depois |
|---|---|---|
| node (repro do S0): "Baixar capítulo" do `cap1` | 12,52 MB de mídia, 31 pacotes só dos lançadores | **0,52 MB** (523.168 B no total), 1 pacote só de lançador (o `menu`, 60 KB), **0 do `bonus`**; `cap2` 0,49 MB |
| `player/test/pe53-offline-plan.test.ts` (repro da trilha) | — | `cap1` mídia 610.000 B ≤ 640.500 (cap1 + menu + 5 %), `returnSections` = [menu/m, menu/ep] (a galeria com `replay` fora), 0 pacote só do bonus, pacotes do plano = os do índice por capítulo; `cap2` 580.000 ≤ 609.000, [menu/m] |
| pose citada só pela fala | `sections` = [cap1/a] | `sections` ⊇ [cap1/a, cap2/a] (`test/pe53-sections.test.ts`) |
| 0 imagem de `playAssetIds(resolvido).shown` fora do `sections` da seção do slide | — | 0 (repro da trilha e sintético do PE49); `mediaPackIssues` = [] |
| pergunta | o texto de sempre | duas partes (teste do texto; e2e: o título já trouxe o `start` do menu → uma parte, como desenhado) |
| registro antigo (launchers inteiros) | — | `done`; adoção de build novo sem mudança: 0 pedido de mídia/pedaço |
| Edge + SW (`player/test/e2e-pe53-offline.test.ts`) | — | baixa o `cap1` (registro: 19 arquivos, 0 do bonus; 2 pacotes no cache, 0 só do bonus); sem rede: Novo jogo → `menu.s1` → `cap1` inteiro → de volta a `menu.s1`; **0 requisição falha**, 10 imagens, 0 ruim, 0 erro de página. Medido também: os 2 pedaços JSON do `bonus` que o plano LÊ para inspecionar ficam no cache de dados do service worker (NetworkFirst; fora do registro) |
| PE51 (`test/pe51-excluded.test.ts`, `cli/test/pe51-export-summary.test.ts`) | `excluded` = [game/retained.json] com o arquivo no zip | 0 caminho de "Fica fora do envio" no zip (zip e itch); linha nova no export; o resumo do `deploy` igual |

**Testes.** Novos: `test/pe53-site.ts`, `test/pe53-sections.test.ts` (2), `test/pe51-excluded.test.ts` (3),
`player/test/pe53-offline-plan.test.ts` (3), `player/test/e2e-pe53-offline.test.ts` (1, Edge),
`cli/test/pe51-export-summary.test.ts` (3). Ajuste DECLARADO fora dos caminhos listados: `cli/test/export-f7.test.ts`
(1 asserção esperava o `retained.json` em "Fica fora do envio" — o que o PE51 muda de propósito). PE48/PE49 (deploy e
player) verdes sem ajuste.

**Pendências.** "Baixar extras e galeria" à parte (precisa de linha nova na tela de Capítulos = `app.ts`); sem rede,
abrir uma parte do launcher não baixada dá o aviso do PE44. A inspeção do retorno lê os pedaços JSON de todos os
launchers (como antes, quando entravam inteiros; agora só para ler).

**Portão (31/10/2026, máquina CARREGADA: ~79 processos do Edge de outra sessão).** `npm run gate -- deploy --paths …`:
typecheck ok, 28/29 arquivos (263 testes) + `pe50-retained` "conta no limite do itch" por TEMPO (120 s; o `fill` lista
o site ~1.000 vezes) — sozinho, 4/4 verde (55 s). `npm run gate -- cli --paths …`: typecheck ok; o `export-f7` (a
asserção que o PE51 muda — ajustada) e os 3 do pacote Windows no Edge por TEMPO — sozinhos verdes (`export-f7` 5/5,
`windows-edge` 3/3, `f8-ac-pacote` 1/1). `npm run gate -- player --paths …`: typecheck ok, 85/92 arquivos (480
testes); os que falharam por TEMPO (`w18` ×2, `backlog`, `f8-s1`, ganchos de `e2e-f8-ac-roteiros`/`e2e-pe47-entry`,
fps do `e2e-slide-filter`) sozinhos verdes (35/35, 6/6, 6/6, 5/5). Prettier dos arquivos da trilha ok.
