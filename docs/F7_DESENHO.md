# F7 — desenho concreto (publicação com 1 clique, importação no editor, portátil que se atualiza, imagens)

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Normativo para as tarefas do `docs/PLANO_F7.md` (regra 1 de lá). Mudou algo? Pedido ao arquiteto da F7 com o caso
> que falha. Números medidos em 17/10/2026 (fontes no fim). Nada aqui muda o formato `novelo/1`: os campos opcionais
> propostos estão no PLANO_F7 §7. Revisado em 17/10 depois das revisões de segurança e de viabilidade (PLANO_F7 §6.1):
> §5 (cofre) foi reescrito — a versão anterior VAZAVA o token —, §18 (guardas do servidor) e §19 (modelo de ameaça) são
> novos.

## 1. Visão geral

```
EDITOR (navegador)                         SERVIDOR LOCAL (Node: repositório ou pacote portátil; só 127.0.0.1)
                                           despachante: GET/HEAD livres; o resto só com isTrustedWrite (§18)
  Publicar ▾ ──── POST plan ────────────►  dev/deploy-route.ts ── buildSite (CLI, com siteUrl/noindex do publish.json)
     │  ◄──── DeployPlan + planId ──────        │                └── @novelo/deploy: planDeploy(local × remoto × publicado)
  [confirmação: DESTINO, endereço, PÚBLICO,     │
   só a versão atual, buscadores, arquivos, MB] │   cofre (DPAPI por -EncodedCommand, %LOCALAPPDATA%\Novelo\credentials)
     │ "Publicar agora"                         │   transporte com hosts fixos (o único módulo com rede)
     └──── POST commit {planId} ────────►      ├── GitHub: git-receive-pack (pack, commit sem pai) + REST do Pages
          ◄── NDJSON (redigido) ───────         ├── Cloudflare: Workers com estáticos (só o que falta)
  No ar ✓ · Copiar link · QR do site            ├── Vercel: /v2/files (só o que falta) + /v13/deployments
                                                └── itch.io / .zip: pacote local conferido (sem os retidos)
  Importar do PowerPoint…
     Worker (núcleo puro do importador) ── sink de mídia ──► dev/import-route.ts (pasta temporária → troca atômica)
     lê o .pptm por fatias de Blob (só leitura)              ou a pasta do computador (handle)
  Versão nova do Novelo ◄── dev/update-route.ts ◄── manifesto assinado (Ed25519, keyId) nas Releases + reserva
```

O token NUNCA vai do servidor para a página; a página só vê metadados (conta, repositório, validade, últimos 4
caracteres).

## 2. `publish.json` (pasta do projeto, fora do formato)

Gravado pelo editor (D2) e lido pelo build (B1: leitor mínimo de `siteUrl`/`hideFromSearch` no marco 1;
`validatePublishFile` no marco 2) e pela CLI (`novelo deploy`). Nunca publicado, nunca com segredo. Validação própria em
`@novelo/deploy` (`validatePublishFile`). Serialização canônica (chaves em ordem fixa).

```jsonc
{
  "version": 1,
  "default": "gh",                       // alvo do clique "Publicar"
  "hideFromSearch": true,                // "Esconder dos buscadores" (padrão true): meta robots + X-Robots-Tag
  "targets": [
    {
      "id": "gh", "kind": "github-pages",
      "account": "github:<usuário>/subteste",   // chave do cofre (não é o token): um token por repositório
      "owner": "<usuário>", "repo": "subteste", "branch": "main",
      "mode": "branch",                  // "branch" (legacy, raiz) | "workflow" (repositório que já usa o Actions)
      "history": "current-only",         // padrão: commit SEM pai a cada publicação | "keep" (pergunta 14)
      "visibility": "public",            // lido da API a cada plano; aqui só para a tela
      "siteUrl": "https://<usuário>.github.io/subteste/",
      "cname": null,                     // domínio próprio: "jogos.exemplo.com" → siteUrl https://jogos.exemplo.com/
      "last": { "at": "2026-10-20T18:02:11Z", "commit": "<sha>", "files": 959, "bytes": 140378221,
                "buildJson": "<sha256 do game/build.json publicado>" }
    },
    { "id": "cf", "kind": "cloudflare-workers", "account": "cloudflare:<id da conta>", "script": "subteste",
      "siteUrl": "https://subteste.<subdomínio>.workers.dev/" },
    { "id": "vc", "kind": "vercel", "account": "vercel:<usuário>", "project": "jantar",
      "siteUrl": "https://jantar.vercel.app/" },
    { "id": "itch", "kind": "itch-zip", "page": "https://<usuário>.itch.io/<jogo>" },   // só o endereço, para o link
    { "id": "zip", "kind": "zip" }
  ]
}
```

- `siteUrl` sempre termina com `/`. O build usa o do alvo publicado (ou o do `default`) para o Open Graph.
- `account` validada por regex FIXA: `^(github:[A-Za-z0-9-]{1,39}/[A-Za-z0-9._-]{1,100}|cloudflare:[0-9a-f]{32}|
  vercel:[A-Za-z0-9_-]{1,64})$`; o nome do arquivo do cofre é derivado por hash (§5), nunca do texto.
- `last` é escrito SÓ depois do "No ar ✓", junto com a CÓPIA do `build.json` publicado no cache do build (§10); a
  próxima publicação compara com o remoto (se o remoto mudou por fora — outro PC, git à mão —, o plano mostra "o site
  foi alterado fora do Novelo" e lista o que será sobrescrito).
- **Dado NÃO confiável.** O `publish.json` viaja com a pasta (o guia manda zipar o projeto para o amigo e de volta):
  (a) alvo cuja `account` não está no cofre DESTE PC → "configurar" de novo, e a 1ª publicação de cada alvo em cada PC
  mostra e confirma o destino; (b) as bases de API NUNCA vêm daqui (só do código — §5); (c) o resumo sempre traz o
  DESTINO real lido da hospedagem (§3).

## 3. Rota de publicação em duas fases (`dev/deploy-route.ts`)

Prefixo `/__novelo/deploy/<raiz>/<id>/…`. Guardas do servidor (loopback, `Host` local) + o despachante que nega por
padrão (§18): todo pedido que não é GET/HEAD chega à rota só se `isTrustedWrite`.

| Pedido | Guarda | O que faz |
|---|---|---|
| `GET accounts` | leitura local | metadados das contas do cofre: `{ account, host, login, repo?, last4, expiresAt?, scopesOk, problems[] }` |
| `POST accounts` `{ host, token }` | despachante | confere o token na hospedagem (GitHub: `GET /user`, prefixo `github_pat_` — clássico `ghp_` recusado com explicação; `GET /repos/{o}/{r}`), grava no cofre, devolve os metadados. O corpo do pedido nunca é registrado; o valor entra no redator na hora |
| `DELETE accounts/<account>` | despachante + `account` pela regex do §2 | apaga do cofre |
| `POST plan` `{ target }` | despachante | gera/reaproveita o site (o MESMO `buildSite`, com `siteUrl` e `hideFromSearch`), lê o remoto E o `build.json` publicado, monta o `DeployPlan`; devolve `{ planId, expiresAt, summary }` — `planId` = 128 bits aleatórios, uso único, 5 min, amarrado a (projeto, alvo, hash da lista local, cabeça remota) |
| `POST commit` `{ planId }` | despachante + `Origin` presente e igual ao `Host` | confere o `planId` (inexistente/vencido/usado/site ou remoto mudou → 409 com o motivo) e executa; resposta em NDJSON redigido: `step`, `progress {sent, total}`, `log`, `done {siteUrl, live}`, `failed {message, what_to_do}` |
| `GET status` | leitura local | publicação em andamento (outra janela), último resultado |

`summary`: `{ destination: { host, account, owner?, repo?, branch?, accountId?, script?, project? }, siteUrl,
visibility, hideFromSearch, history, files: { new, changed, removed, kept }, bytesOnWire, bytesTotal, foreign: { files,
needsTypedConfirm }, warnings[] (limites, "PÚBLICO", histórico, direitos, "alterado fora", "token vale para a conta
inteira", "site público mesmo com repositório privado", e `publishedCopies` — "N arquivo(s) da versão publicada serão
copiados de <endereço que a hospedagem informou>", Cloudflare/Vercel, §10), excluded[] }`. `bytesOnWire` = o que vai NA
REDE para o alvo (pack comprimido no GitHub; arquivos crus no Cloudflare/Vercel). A janela de confirmação mostra TODOS os campos; com
`needsTypedConfirm` o botão "Publicar agora" só habilita depois de digitar o nome do repositório/script/projeto. O
botão "Publicar agora" só existe nela. Um `commit` por site de cada vez (409).

## 4. GitHub Pages

**Configuração (uma vez por jogo, guiada pela página "Contas de publicação"):**
1. **Repositório**: o editor abre `https://github.com/new?name=<id>&visibility=public&description=<título>` (o usuário
   cria; vazio, sem README). Repositório já existente também serve — mas se tiver arquivos que não são de um site
   Novelo (sem `game/build.json` do Novelo na raiz), o plano marca `foreign` e pede o nome digitado.
2. **Token fine-grained** do próprio usuário: o editor abre o formulário PREENCHIDO por URL
   (`https://github.com/settings/personal-access-tokens/new?name=Novelo%20-%20<id>&description=…&expires_in=<dias>&contents=write&pages=write`;
   parâmetros conferidos na implementação contra a documentação de "pre-filling" — changelog de 26/08/2025). A escolha
   do repositório NÃO é preenchível: o passo diz "Repository access › Only select repositories › <id>" (ou "acrescente
   este repositório ao token que você já tem" — então a mesma conta do cofre serve aos dois). Permissões: **Contents:
   write** (push), **Pages: write** (criar/ajustar o site); **Metadata: read** vem junto. A permissão mínima do `POST
   …/pages` NÃO está confirmada pela documentação (PLANO_F7 §0): 403 nele → frase "ligue o Pages uma vez: Settings ›
   Pages › Branch main / (root)" com o link direto `https://github.com/<o>/<r>/settings/pages`; o AC1 (d) confere à mão.
3. **Colar o token** → `POST accounts`. O servidor confere: `GET /repos/{o}/{r}` (existe, `permissions.push`),
   `GET /repos/{o}/{r}/pages` (404 = ainda não ligado) e lê `github-authentication-token-expiration`. Aviso quando o
   token alcança repositórios além do alvo (o que a API permitir ver — conferir na implementação).

**Plano**: estado remoto = `GET /repos/{o}/{r}/git/ref/heads/<branch>` + `GET /repos/{o}/{r}/git/trees/<sha>?recursive=1`
(Contents: read; um pedido; truncada acima de 100.000 entradas — longe dos 962). Hash de cada arquivo local = SHA-1 de
`blob <n>\0<bytes>` (SUB: 962 arquivos em 0,6 s). O `build.json` publicado: o blob de `game/build.json` da árvore
remota; se o SHA-1 for o da cópia publicada no cache (§10), nada a ler; senão `GET …/git/blobs/<sha>` (1 leitura).
Excluídos no modo `branch`: `.github/` (empurrar workflow exige a permissão Workflows), `PUBLICAR.md`, `vercel.json`
(SUB: 962 → **959**). Mantidos: `.nojekyll` (obrigatório no modo branch), `_headers` (inofensivo; o Pages não lê),
`CNAME` (quando há domínio — inclusive o que o GitHub gravou e o destino não cita: W17, regra do domínio abaixo). Contagem REST, sem a espera: ≤ 6 no 1º envio (`/user`, repo, `pages` 404, ref 409 vazio,
`POST pages`, …), ≤ 4 nos seguintes (repo, `pages`, ref, árvore) + 1 quando o `build.json` remoto não é o publicado.

**Envio (git HTTP inteligente, sem a API de blobs):**
1. `GET https://github.com/{o}/{r}.git/info/refs?service=git-receive-pack` com `Authorization: Basic base64("x-access-token:" + token)`
   (nunca token na URL; o valor do cabeçalho entra no redator) → refs e capacidades (`report-status`, `side-band-64k`,
   `ofs-delta`, `atomic`).
2. Montar os objetos novos: blobs que o remoto não tem, as árvores do caminho de cada arquivo mudado (as outras
   entradas reaproveitam os hashes remotos), 1 commit — **SEM `parent`** no padrão `history: "current-only"` (com
   `"keep"`, `parent` = cabeça remota); autor/committer = o login e o e-mail noreply `<id>+<login>@users.noreply.github.com`
   lido de `GET /user`; mensagem "Novelo: <título> (<data>)". O pack continua só com os objetos novos: a checagem de
   conectividade do `receive-pack` exclui o que já é alcançável pelas refs atuais, e a ref antiga ainda existe nesse
   momento.
3. Pack v2: cabeçalho `PACK`, versão 2, contagem; cada objeto com cabeçalho tipo+tamanho e `zlib` (nível 1 para
   binários já comprimidos — SUB inteiro 118 MiB em 5,7 s; nível 6 para texto); fim = SHA-1 do pack. Sem deltas na v1.
4. `POST …/git-receive-pack` com `<velho> <novo> refs/heads/<branch>\0report-status side-band-64k agent=novelo/<versão>`
   (`<velho>` = a cabeça lida NO PLANO: se outro mudou o remoto, o servidor recusa — vale como "force-with-lease"),
   `0000`, o pack (transmitido em fluxo, progresso por bytes); ler `unpack ok` e `ok refs/heads/<branch>`; `ng` = falha
   com o motivo (a cabeça mudou → refazer o plano; branch protegida contra force-push → frase "desligue a proteção da
   branch ou use `history: keep`").
5. Limites: arquivo ≤ 100 MB (recusa antes), push ≤ 2 GB, site ≤ 1 GB (aviso do `./limits` a 90 %).

**Histórico** (pergunta 14): com `current-only`, a publicação nova SUBSTITUI a anterior no histórico visível; o GitHub
pode guardar os objetos soltos por um tempo (e quem já clonou tem a cópia) — a tela diz "para apagar de vez, apague o
repositório". Com `keep`, a confirmação diz "o que já foi publicado continua no histórico".

**Pages**: primeira vez `POST /repos/{o}/{r}/pages` `{ build_type: "legacy", source: { branch, path: "/" } }`; domínio
`PUT …/pages` `{ cname, https_enforced: true }` (+ o arquivo `CNAME` no site e o passo do DNS: CNAME → `<owner>.github.io`).

**Regra do domínio (W17, codigo-04 — normativa para o `@novelo/deploy`):** o Novelo só **LIGA** ou **TROCA** o domínio
próprio; nunca o desliga sozinho. `GitHubPagesTarget.cname` ausente ou `null` (o "Domínio próprio" vazio do editor) =
**não mexe**: o `CNAME` do repositório FICA (entra no `preserve` quando o site local não traz um), nenhum `PUT …/pages`, e
o plano INFORMA, no 1º aviso (`domainKept`), que o domínio continua e como desligar — no GitHub, **Settings › Pages ›
Custom domain › Remove** (com o link). `cname` em texto = esse domínio: diferente do que o GitHub tem → `PUT …/pages`;
trocar, ou ligar com o site já no ar, avisa antes (`domainChange`); o `CNAME` do SITE vazio também (com o caminho
para manter). Motivo: o campo nasce vazio no editor e o `null` quase sempre é "não preenchi" — antes, publicar pelo
editor desligava sem aviso o domínio ligado pelo GitHub (o `CNAME` saía do repositório e o `PUT {cname:null}` o
desligava).
Repositório privado sem plano pago → a API recusa: frase "o GitHub Pages grátis só publica repositório público; torne-o
público ou use o Cloudflare"; com plano pago: aviso "o SITE continua público para quem tiver o link". Repositório que já
está em `build_type: "workflow"`: `mode: "workflow"`, o `deploy.yml` fica IGUAL ao remoto (mesmo blob) e a espera é
pelo Actions.

**No ar**: `GET …/pages/builds/latest` a cada 10 s até `built` (ou `errored` → mensagem), no máximo 60 consultas e 10
min (o Pages estoura em 10); depois `GET <siteUrl>game/build.json?v=<aleatório>` por um cliente SEM credencial (o
`siteUrl` pode ser qualquer domínio) e comparar o sha256 com o local → "No ar ✓" + gravar `last` e a cópia publicada.
Demorou: "o GitHub ainda está montando; o link já vale — atualiza sozinho em alguns minutos".

## 5. Cofre de credenciais, transporte e redator

**Gravar e ler** (Windows, PowerShell 5.1 da máquina):

- Processo: `powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand <base64 UTF-16LE do script FIXO>`. O
  script é constante do pacote (não contém segredo nem dado do usuário); **NUNCA `-Command -`**: nesse modo a
  PowerShell interpreta CADA linha da entrada como comando — `[Console]::In.ReadLine()` devolve vazio e a linha do
  segredo é EXECUTADA, saindo inteira no stderr ("O termo … não é reconhecido"), passando pelo AMSI e pelo Script Block
  Logging, e o cofre cifra vazio (medido em 17/10 com valor sintético). Alternativa equivalente: `-File` de um `.ps1`
  fixo do pacote.
- A entrada padrão leva SÓ dados: o segredo (gravar) ou o blob hex (ler), uma linha, lida por `[Console]::In.ReadLine()`.
- Script de gravar (esboço): `$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; $s =
  [Console]::In.ReadLine(); if ([string]::IsNullOrEmpty($s)) { exit 3 }; $x = ConvertTo-SecureString -String $s
  -AsPlainText -Force; [Console]::Out.Write((ConvertFrom-SecureString -SecureString $x))` → blob DPAPI da conta atual
  (hex; cabeçalho fixo `01000000d08c9ddf0115d1118c7a00c04fc297eb`; 588–780 hex medidos). Ler: `ConvertTo-SecureString
  -String <blob>` → `SecureStringToBSTR` → `PtrToStringBSTR` → `ZeroFreeBSTR` no `finally`.
- `spawn` com `env` EXPLÍCITO e mínimo (`SystemRoot`, `windir`, `TEMP`/`TMP`, `USERPROFILE`, `LOCALAPPDATA`, `APPDATA`,
  `PATH` do sistema — conferido na implementação), `windowsHide`, tempo-limite 15 s. stdout de leitura vai SÓ para a
  memória; stderr (que na 5.1 traz CLIXML de progresso, `#< CLIXML`) passa pelo redator e é descartado — só o código de
  saída vira mensagem. Nenhuma saída de filho volta crua para log, NDJSON ou `Error.message`.
- Segredo vazio ou com < 20 caracteres depois de decifrar = erro ("o token guardado está estragado — conecte de novo").
- Custo: ~0,7 s por chamada; o valor decifrado fica na memória do servidor só durante uma publicação (não entre elas).
- Arquivo: `%LOCALAPPDATA%\Novelo\credentials\<32 hex do sha256 de account>.dpapi`; metadados em `…\accounts.json`
  (sem segredo: `account`, host, login, repo, `last4`, validade, permissões conferidas).
- Em teste (`VITEST` ou `NOVELO_TEST` definidos): o `CredentialStore` RECUSA a pasta real (exige uma temporária) —
  teste de contrato; `memoryStore` para os testes de unidade.
- Fora do Windows (ou sem a PowerShell): sem cofre — o token é pedido a cada publicação e só vive na memória.

**Onde o token NUNCA vai:** projeto, `publish.json`, `editor.json`, IndexedDB/`localStorage`, gerenciador de senhas do
navegador (o campo do D2 não é `type=password` nem fica num `<form>`), argumento de processo, AMBIENTE de processo filho
(a CLI lê `NOVELO_<HOST>_TOKEN` uma vez e faz `delete process.env[...]` antes de qualquer trabalho; todo filho do
caminho de publicação recebe `env` explícito), saída de filho, URL, mensagem de commit, log.

**CLI**: nunca `--token`; `novelo deploy` sem TTY e sem `--yes` recusa; o cofre só abre no modo interativo (TTY +
resposta digitada); com `--yes` o token tem de vir da variável (CI) e o cofre não é aberto.

**Transporte** (`@novelo/deploy/src/transport.ts`, o ÚNICO módulo com rede — contrato "sem rede" por varredura de
imports: nada mais importa `node:http(s)`, `node:net`, `node:tls`, `undici` nem chama o `fetch` global):
- hosts FIXOS por alvo, no código: GitHub `api.github.com` e `github.com`; Cloudflare `api.cloudflare.com`; Vercel
  `api.vercel.com`. Nunca de `publish.json` nem de variável de ambiente. Em teste, só `127.0.0.1` (o `testing` injeta;
  o transporte real recusa ser criado com `VITEST`/`NOVELO_TEST`).
- `redirect: 'manual'`: segue só no mesmo host e esquema; outro host = erro.
- A conferência "no ar" (`siteUrl`, qualquer domínio) usa um cliente SEM credencial.

**Redator** (`redact(text)`): troca por `[token]` (a) os formatos conhecidos (`github_pat_[A-Za-z0-9_]{20,}`,
`gh[pousr]_[A-Za-z0-9]{20,}`, `Authorization: …`, `Basic …`, `Bearer …`, `x-access-token:…`) e (b) TODO valor de
credencial obtido no fluxo, registrado NA HORA em que aparece — o token, o cabeçalho `Basic` montado, o `jwt` de sessão
do Cloudflare (1 h) e o de conclusão — com as variantes base64 (as 3 fases de alinhamento), hex e URL-encoding. Todo
texto que sai do servidor (NDJSON, `log` compartilhado, `catch` genérico do despachante, `Error.message`, relatório,
saída de filho) passa por ele.

**Canário** (teste de cada tarefa que toca rede): token sintético `github_pat_NOVELOCANARIO…` + o fluxo inteiro contra
as hospedagens falsas; varrer arquivos do projeto, do site, do cofre (o `.dpapi` não pode conter o valor), logs,
respostas, objetos git, argv E ambiente de cada filho e o stdout/stderr deles (registrados pelo teste), inclusive num
caso de "script quebrado" (a PowerShell falha) → 0 ocorrências em texto, base64, hex e URL-encoding. "Outra conta do
Windows não abre o arquivo" é item MANUAL (não há como trocar de usuário dentro do teste sem criar conta).

## 6. Cloudflare (Workers com arquivos estáticos)

Token do usuário com **Workers Scripts: Edit** (vale para a CONTA inteira — dito na tela). Conta: `GET /accounts`;
subdomínio: `GET /accounts/{id}/workers/subdomain` (ausente → "crie o subdomínio workers.dev uma vez no painel").
Script que já existe e não foi criado pelo Novelo (sem a marca — etiqueta do script ou o Worker mínimo do Novelo;
conferir na implementação o que a API expõe) → `foreign`, confirmação digitando o nome. Envio:
1. `POST /accounts/{id}/workers/scripts/{nome}/assets-upload-session` com o manifesto `{ "/caminho": { hash, size } }`
   (hash = 32 hex; o do exemplo da documentação — os 32 primeiros do SHA-256 hex de `base64(conteúdo) + extensão sem o
   ponto`, conferido) → `jwt` (1 h, entra no redator) + `buckets` (só o que falta; "recém-enviados sem mudança são
   omitidos" — não é permanente).
2. Cada bucket: `POST /accounts/{id}/workers/assets/upload?base64=true` (multipart, `Authorization: Bearer <jwt>`).
3. `PUT /accounts/{id}/workers/scripts/{nome}` com os metadados `assets.jwt` (o de conclusão, no redator) e
   `assets.config { html_handling: "auto-trailing-slash" }` (o `not_found_handling`: conferir na implementação); sem
   código de Worker — e, se a API recusar (todos os exemplos levam `main_module`), o Worker MÍNIMO de reserva
   `export default { fetch: (r, env) => env.ASSETS.fetch(r) }`; `keep_assets: true` quando o plano não tem mudança.
Limites: 20.000 arquivos, 25 MiB por arquivo (recusa antes). `_headers` vale nos estáticos (o `X-Robots-Tag` do
`noindex` também). Endereço `https://<nome>.<subdomínio>.workers.dev/`. **Versão publicada** (o `build.json` no ar e as
cópias dos pedaços que ele cita — §10): SÓ de `https://<script>.<subdomínio que a API informou>.workers.dev/`, nunca do
`siteUrl` do `publish.json` (que pode apontar para outro servidor — o que ele citasse entraria na implantação do
usuário); o `siteUrl` fica só para o link mostrado e a conferência "no ar" (D1, decisão 11; aviso `publishedCopies`).

## 7. Vercel

Token do usuário (Account Settings › Tokens) — vale para a CONTA inteira (dito na tela). Projeto que já existe e não é
do Novelo (framework definido, ligado a um repositório git) → `foreign`, confirmação digitando o nome. Para cada
arquivo que falta: `POST /v2/files` com `x-vercel-digest: <sha1>` e `Content-Length`; depois `POST /v13/deployments`
`{ name, files: [{ file, sha, size }], projectSettings: { framework: null }, target: "production" }`; o erro
`missing_files` lista o que reenviar. Hobby: **≤ 100 MB** de arquivos por implantação (recusa ANTES), 15.000 arquivos,
100 implantações e 5.000 envios por dia. `vercel.json` do kit vai junto (com o `X-Robots-Tag` quando `hideFromSearch`).
**Versão publicada** (§10): SÓ de um domínio de produção que a API informou (`targets.production.alias`/`alias[].domain`
do `GET /v9/projects/{nome}`: o do `siteUrl` se for um deles, senão `<projeto>.vercel.app` se for um deles, senão o 1º
`*.vercel.app`) — nunca do `siteUrl` sozinho; sem domínio informado não baixa nada (`<projeto>.vercel.app` pode ser de
OUTRA conta) e o que faltar vira o aviso `publishedMissing` (D1, decisão 11; aviso `publishedCopies` com quantos e de
onde).

## 8. itch.io (pacote para enviar pelo site)

Zip com a pasta do site na RAIZ, montado SÓ com os arquivos do `build.json` ATUAL (sem `game/retained.json` nem os
pedaços retidos — num envio que substitui tudo eles não servem), conferido contra as regras do itch (≤ 1.000 arquivos,
≤ 500 MB descompactado, ≤ 200 MB por arquivo, caminho ≤ 240 caracteres, sem dois nomes iguais a menos de maiúsculas,
`index.html` na raiz). Sai do zip: o kit (`.github/`, `vercel.json`, `_headers`, `.nojekyll`, `PUBLICAR.md`). Licenças
das fontes (20 arquivos no SUB) → um `game/fonts/LICENSES.txt` (nome ÚNICO em todo o desenho; o `fonts.css` não muda).
SUB: 962 − 5 − 20 + 1 = **938** (≤ 940, medido depois de uma reconstrução com retenção). Passo a passo mostrado: "Kind of
project: HTML · Uploads: o zip, marcar 'This file will be played in the browser' · Viewport 960 × 540 · Mobile friendly ·
Orientation: Landscape · Fullscreen button · Automatically start on page load: não". Aviso: dentro do itch o jogo roda num
iframe de outra origem — instalar como app (PWA) não vale lá; os saves ficam no navegador, sob o itch.

## 9. `.zip` e "só a pasta"

O `.zip` de hoje (pasta na raiz, `fflate` em fluxo, mídia sem recompressão) muda de casa (`@novelo/deploy`), igual, e
também sem os retidos. "Só gerar a pasta" = o Publicar de hoje.

## 10. Republicar sem misturar versões

- **Pedaços com hash**: `game/chapters/<cap>/<seção>.<n>.<hash8>.json` (`hash8` = 8 hex do sha256 do conteúdo
  publicado); o `BuildManifest.sections` já lista os nomes (o tipo não muda; a norma do FORMATO §12 muda).
- **Cache de pedaços** (B1): todo pedaço gerado vai para `<cacheDir>/sections/<projeto>/<nome com hash>` (por conteúdo;
  o `cacheDir` é o do build, o mesmo do áudio); poda: fica só o que o build atual ou alguma cópia publicada cita.
- **Cópia publicada** (D1): no "No ar ✓", o `build.json` publicado é copiado para
  `<cacheDir>/published/<projeto>/<alvo>.build.json` (e o sha256 vai para `publish.json.last.buildJson`).
- **Retenção da versão PUBLICADA** (B1): a pasta de saída leva os pedaços da versão nova + os que a cópia publicada do
  alvo cita e a nova não tem (tirados do cache), listados em `game/retained.json`. Assim N reconstruções locais
  ("Testar no navegador", `plan` cancelado, `novelo build`) NÃO perdem os pedaços que estão no ar — e os alvos que
  publicam o CONJUNTO inteiro (Cloudflare, Vercel) continuam servindo-os. Sem versão publicada (ou noutro PC, sem o
  cache) não há retenção: o R1 recupera.
- **Defesa no plano** (D1): `planDeploy` nunca remove do remoto um arquivo citado pelo `build.json` PUBLICADO (lido da
  árvore no GitHub; nos outros, do endereço que a HOSPEDAGEM informa — Cloudflare
  `<script>.<subdomínio da API>.workers.dev`, Vercel o domínio de produção do `GET /v9/projects`, §6/§7 —, nunca do
  `siteUrl`, que fica só para o link e a conferência "no ar"; aviso `publishedCopies` no resumo, §3) — só os que nem a
  nova nem a publicada citam.
- **Player (R1)**: 404 de pedaço ou slide ausente → `build.json` com `cache: 'no-store'` uma vez por troca, manifesto
  trocado, repetir; mesmo slide, mesmo estado, toast "Jogo atualizado"; slide apagado → `redirects` ou a tela de falha
  com "Voltar ao título". Caches: na troca de versão e ao "Baixar capítulo" de novo, sair do `novelo-game-data` e do
  cache offline os pedaços que nem o `build.json` novo, nem o `retained.json`, nem outro capítulo baixado citam.
- **`file://`** (R1, bloco no `player/index.html` — pedido à L04 da F6 enquanto aberta): o módulo do player é bloqueado
  em `file://` (origem null), então a mensagem é HTML ESTÁTICO: um elemento com o texto em pt-BR, invisível no começo e
  revelado por animação CSS com atraso (~1,5 s, `animation: … 1.5s forwards`); o módulo o REMOVE ao iniciar. Nenhum
  script embutido (a CSP da F6 é `script-src 'self'`); alternativa aceita: script CLÁSSICO externo
  `./assets/file-check.js`.

## 11. Importar no navegador

- **Núcleo** (`@novelo/importer/core`, puro): `importProject(options)` com `sources: [{ chapter, title, bytes:
  ByteSource, name }]`, `dataDir?: DataDirSource`, `profile: MacroRuleProfile` (dado — o Worker não importa
  `BUILTIN_PROFILES`; "O do projeto" vem do servidor pelo caminho do catálogo), `patches?`, `sink: AssetSink`,
  `signal?`, `onProgress?`. `blobByteSource(blob)` lê `blob.slice(a, b).arrayBuffer()` (o ZIP tem acesso aleatório —
  nunca o arquivo inteiro).
- **SHA-256**: `crypto.subtle.digest('SHA-256', bytes)` no ponto de leitura assíncrono (global no Node ≥ 19 e no Worker
  em contexto seguro — `localhost`/`127.0.0.1` são; o `ZipReader.read` já é assíncrono), com o hash passado ao
  `registry.add` (ou digest injetável). Reserva pura em JS (~107 MiB/s medidos: +3,2 s no ep2, +5,3 s no SUB inteiro) só
  quando `crypto.subtle` faltar. Teste cruzado: mesmos `AssetId` pelas três vias.
- **Sink**: `put(assetId, ext, bytes)` chamado assim que o asset é registrado (bytes TRANSFERIDOS ao escritor);
  contador de bytes retidos ≤ 64 MiB (o Worker espera o escritor quando passa — contrapressão). Tipos no `context.ts`
  (S0), que fica CEDIDO à I1 na F7.
- **Worker** (`importer/src/worker.ts`): mensagens `start` (com `have?` — W16: `<id>.<ext>` → bytes do que o DESTINO já
  tem; esses assets não vão ao `sink` nem são relidos da pasta de dados — numa reimportação do JANTAR, 460 mensagens /
  149 MiB a menos), `progress {chapter, slide, of}`, `asset` (transferível), `file {path, bytes}` (bytes UTF-8
  TRANSFERIDOS desde a W15; seções, `project.json`, `import/report.*`, `import/vba/**`), `done {report}`, `error`;
  `cancel` → para no próximo slide (≤ 1 s) e o hospedeiro descarta a pasta temporária. Sem o leitor de CFB no
  empacotamento, a importação PARA com a mensagem do ambiente (`VbaReaderMissingError`, W16) em vez de um aviso por
  arquivo.
- **Escritores** (I2): servidor — `POST /__novelo/import/<raiz>/begin {id}` → `<id>.importando-<ULID>`; `PUT …/file`
  (caminhos de projeto apenas; ≤ 512 MiB por arquivo); `POST …/finish` → troca atômica (pasta nova: renomear;
  reimportação "em migração": trocar `project.json`, `chapters/`, `import/`, acrescentar `assets/`, manter `editor.json`
  e `patches/`); `POST …/abort`. **Todos passam pela guarda do despachante** (§18). Pasta do computador — o mesmo sobre o
  handle (`move()`), com a guarda `destino.resolve(original) === null`.
- **Guardas** (os originais são só leitura): o seletor abre o arquivo ou a PASTA DO JOGO sem `readwrite`; destino
  recusado se contém `.ppt*`/`.pps*` ou `Data/`; teste com dados reais: sha256 + `lastModified` antes = depois.
- **Entrada preferida para jogos com vários arquivos**: UM handle da pasta do jogo (uma permissão; `Data/` e os
  capítulos descobertos dentro dela). O SUB são 5 entradas (menu `.ppsm` + 3 `.pptm` + `Data/` com 141 arquivos /
  146 MB): com handles soltos, 5 pedidos de permissão por sessão.
- **Reimportar**: handles guardados por `uid` no IndexedDB (`requestPermission({ mode: 'read' })` ao reabrir, com gesto
  do usuário). O IndexedDB é POR ORIGEM: se o lançador cair noutra porta (5177 ocupada → até 10 tentativas), os handles
  somem e o editor pede de novo, conferindo nome + tamanho com `project.import.sources`.
- **Medida de referência** (Node, 17/10, sem gravar, com a `Data/`, máquina compartilhada): **SUB inteiro** importar
  26,6 s (+ verificar 1,2 s), 2.473 slides, 786 assets / 570,7 MiB, `maxRSS` 606 MiB, heap 354 MiB; **ep2** importar
  10,6–11,6 s, `maxRSS` 412 MiB (pico amostrado 428 MiB); JANTAR 5,2–6,2 s / 257–261 MiB; ep3 1,7 s / 282 MiB. Bundle do
  núcleo para o navegador: 727 KB (170 KB gzip, com os 3 perfis).
- **Go/no-go** (I1 marco 1): tempo = só a importação, mediana de 3, Node e Edge na mesma rodada; memória do Edge =
  `PrivateMemorySize64` do processo renderizador da aba (pid pelo CDP `SystemInfo.getProcessInfo`), amostrado a cada
  250 ms, menos a linha de base (o `Performance.getMetrics`/`JSHeapUsedSize` dos ajudantes de e2e de hoje não enxerga o
  Worker dedicado nem os `ArrayBuffer`s); Node = `process.resourceUsage().maxRSS`. Tetos: ep2 ≤ 2× e ≤ 1 GiB; SUB
  inteiro ≤ 2× e ≤ 1,25 GiB; JANTAR ≤ 2×. Um limiar só: passou em todos → Worker; reprovou em qualquer um → plano B
  (servidor local).

## 12. Atualização do pacote portátil

```jsonc
// novelo-update.json (+ novelo-update.json.sig = Ed25519 dos bytes exatos, base64)
{ "format": "novelo-update/1", "keyId": "k1", "version": "0.9.0", "minFrom": "0.7.0", "date": "2026-11-02",
  "notes": ["Publicar no GitHub Pages com 1 clique", "Importar do PowerPoint"],
  "mirrors": ["https://github.com/<usuário>/novelo/releases/download/v0.9.0/", "https://<endereço reserva>/novelo/0.9.0/"],
  "parts": {
    "app":   { "file": "app-0.9.0.zip",    "bytes": 1310720,  "sha256": "…" },
    "fonts": { "file": "fonts-sharp-5.zip", "bytes": 16700000, "sha256": "…" },
    "node":  { "file": "node-26.7.0.zip",  "bytes": 39500000, "sha256": "…" } },
  "revoke": [] }                          // só num manifesto assinado pela RESERVA: ids de chave revogados
```

- **Chaves**: o pacote embute DUAS chaves públicas (`k1` ativa, `k2` reserva offline). O cliente aceita manifesto
  assinado por qualquer chave embutida e não revogada; um manifesto assinado pela reserva pode trazer `revoke: ["k1"]`
  (o cliente guarda a revogação) — troca de chave sem zip novo; o pacote seguinte embute o par novo (ativa + reserva).
- **Chave privada**: só o Erick cria, com comando explícito (`node packages/editor/launcher/package.ts --init-key`),
  em PKCS#8 cifrado com SENHA (`generateKeyPairSync('ed25519', { privateKeyEncoding: { type: 'pkcs8', format: 'pem',
  cipher: 'aes-256-cbc', passphrase } })`), gravada FORA do repositório (`%LOCALAPPDATA%\Novelo\signing\<keyId>.pem`);
  a reserva vai para um meio offline. O script RECUSA gravar chave sob a raiz do repositório (teste). `--release
  <versão>` nunca cria chave, pede a senha só com TTY e RECUSA assinar se a varredura de privacidade (L1, §16) achar
  algo nas partes. Testes: par EFÊMERO em pasta temporária (`launcher/testing/`).
- Pacote = `Novelo.cmd` + `atual.txt` + `versoes/<versão>/{node,app,…}`; `Novelo.cmd` lê `atual.txt`. O pacote de hoje
  (`Novelo/{node,app}`) não sabe se atualizar: o amigo recebe UM zip novo (o 1º com o atualizador).
- Conferir ao abrir (≤ 1× por dia, desligável; só um GET com `User-Agent: Novelo/<versão>`, transporte próprio SEM
  credencial — segue redirecionamento, porque o download das Releases redireciona e tudo é conferido por assinatura e
  sha256); `mirrors` na ordem; versão nova → aviso.
- "Atualizar agora": baixar as partes cujo sha256 difere do instalado → conferir assinatura e sha256 → extrair em
  `versoes/<nova>`; as partes iguais por LINK FÍSICO (`fs.link`, mesmo volume NTFS; cópia se falhar) → `atual.txt` →
  reiniciar. Fica só a atual e a anterior (as mais velhas são apagadas). "Voltar à versão anterior" troca o `atual.txt`
  para a anterior (só ela, só se a assinatura dela ainda confere). Recusas: assinatura inválida, chave revogada, sha256
  diferente, versão ≤ atual, `minFrom` maior.
- Todo pedido de escrita de `dev/update-route.ts` (Atualizar, Voltar, desligar nas Opções) passa pela guarda do
  despachante (§18) — uma página de outro site não rebaixa o editor.
- Hoje: `node.exe` 39,5 MB no zip (68 %), fontes + `sharp` 16,1 MiB, `app/` ≈ 1,25 MiB no zip.

## 13. Editor sem instalar: PWA × portátil × instalador (avaliação)

| | PWA do editor | **Portátil + atualização (escolhido)** | Instalador (MSI/NSIS) |
|---|---|---|---|
| Para começar | abrir um endereço (e "Instalar app", opcional) | extrair o zip (57,7 MB) + 2 cliques | executar o instalador |
| 1ª abertura | ~0,9 MB gzip do editor + fontes | 6–21 s (E02); ~2 s (W7) | como o portátil |
| Atualizar | sozinho (service worker) | **aviso + 1 clique; só a parte mudada (`app` ≈ 1,25 MiB)** | atualizador próprio |
| QR na rede local (Jogar no Celular) | **impossível** (o navegador não abre servidor) | sim | sim |
| Imagens (`sharp`) | canvas | `sharp` | `sharp` |
| Publicar no GitHub com 1 clique | só a API REST (CORS): 500 criações/h → **SUB e JANTAR não cabem no 1º envio**; `github.com` (git) sem CORS | git (1 requisição) | idem |
| Cloudflare/Vercel por API | sem CORS para o navegador | sim | sim |
| Avisos do Windows | nenhum | só no 1º zip ("Desbloquear"); atualizações gravadas pelo Node não têm a marca da internet | SmartScreen sem certificado pago |
| Ferramentas para gerar | `vite-plugin-pwa` (já instalado) | já existe | WiX/NSIS (download) + certificado |

Conclusão: o portátil resolve o "sem instalar" de hoje; o que doía era atualizar (mandar 57,7 MB de novo) — resolvido
pela atualização por partes. A PWA fica registrada como "fora da F7" (PLANO_F7 §8): o núcleo puro do importador (I1)
e os limites puros (`@novelo/deploy/limits`) já deixam o caminho aberto.

## 14. Ferramentas de imagem (M1)

- **Remover Plano de Fundo**: imagem → `ImageData` no Worker (`OffscreenCanvas`, `createImageBitmap`); sugestão =
  crescimento de região a partir da BORDA (pixels de borda com cor próxima da mediana da borda), distância ΔE em Lab
  com tolerância ajustável (padrão 12), conectividade 8; o Lab é calculado só nos pixels VISITADOS (ou por tabela de
  RGB quantizado) — a sonda ingênua gastou 707 ms só no Lab da imagem inteira de 2500×2496; marcas do usuário = sementes
  "manter"/"remover" (vencem a sugestão); limpeza: abrir/fechar morfológico de 1 px, ilhas < 0,05 % removidas; borda
  suavizada (alfa por distância, 1–2 px). Saída: PNG (`convertToBlob`), SHA-256 → asset novo pelo `PendingAssets`;
  `ImageRef.asset` trocado numa entrada; prévia ao vivo no palco (camada da ferramenta) com o "xadrez" no transparente.
- **Projeto "em migração"**: asset novo é mudança ESTRUTURAL (EDITOR §8.4, `io/migration.ts`): a ferramenta avisa antes
  de aplicar e o Salvar pede Concluir migração, como o "Alterar Imagem…" de hoje.
- **Cor Transparente com tolerância**: o mesmo critério ΔE, como `colorOps` (se o formato aceitar `tolerance`) — assada
  no build pelo `@novelo/assets`.
- **Cortar para Proporção**: só `crop` (o formato já tem).
- **Pasta do computador**: `applyColorOps` puro do `@novelo/assets/color-ops` sobre o canvas (o mesmo código do build),
  em `src/image-tools/bake-folder.ts` (a chamada em `io/assets.ts` é pedida à L01). Comparação com o servidor:
  decodificar com `createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })` (o canvas
  pré-multiplica o alfa e converte cor por padrão) e informar o erro dos pixels semitransparentes à parte.

## 15. Troca de artes em lote (A1)

- Origem: pasta (só imagens) ou `.pptx/.pptm` (o `ZipReader` do núcleo do importador lê `ppt/media/*`, inclusive
  `.svg`; nada é gravado na origem).
- Assinatura: **dHash 64 bits** (redimensionar para 9×8 em cinza, comparar vizinhos), proporção, `w×h`, sha256.
  Mesmo sha256 = "já é esta" (fora da lista). Par: |proporção| ≤ 3 % e distância ≤ 5; MARCADO só se a candidata é maior
  que o `displayMax` da atual (ou vetorial) e a distância ≤ 3.
- Aplicar: assets novos; troca em `collectImageRefs` (todas as referências, inclusive fundo de slide e preenchimento de
  forma); mantém `crop`/`colorOps`/`stretchInsets`; `svg` quando o par tem vetor; `derivedFrom: { op: 'replace' }` (se o
  formato aceitar).
- **Projeto "em migração" — padrão (pergunta 10): só depois de "Concluir migração"** (ou numa cópia do projeto). Motivo:
  o importador de hoje aplica os patches e LOGO DEPOIS faz `draft.project.assets = registro` (`import.ts` ~l. 991 ×
  ~l. 1001) — uma entrada de asset posta por patch some — e o `writeProject` lança para asset sem bytes do registro; o
  editor classifica "assets" como mudança estrutural.
- **Alternativa (só se o Erick escolher)**: (1) a I1 ganha o passo "assets do editor": depois de montar
  `project.assets` pelo registro, reincorporar as entradas declaradas por `patches/editor.json` (alvo projeto, `set
  /assets/<id>`) cujo arquivo `assets/<id>.<ext>` já existe na pasta do projeto, mantê-las na poda se referenciadas, e o
  `writeProject`/escritor da I2 pular os bytes delas (já estão no disco); (2) pedido ao dono de `io/migration.ts`
  (L01 durante a F6) para aceitar "asset novo + troca de `asset` em objeto/fundo existente" como patch de propriedade;
  (3) A1 (d) e M1 passam a "sobrevive à reimportação".
- Referência (análise, PowerPoint de artes do SUB): 91 raster + 13 SVG; 10 originais maiores das artes de batalha do ep1
  (fundos 2500×2496 contra 508–1628 px usados; inimigos 476×1000 × 159×334, 716×866 × 228×275, 708×714 × 266×268,
  205×308 × 195×294); 9 iguais recomprimidas; 4 menores que as atuais.

## 16. Privacidade e exportação pública da engine (L1)

- **Dicionário** (montado de `local/`, nunca gravado fora dele), normalizado (sem acento/maiúscula), em CLASSES:
  - **A — conteúdo (bloqueia)**: textos de ≥ 3 palavras de todos os slides dos 3 projetos; nomes de personagens/
    falantes/etiquetas; nomes de arquivos dos originais, da `Data/` e do PowerPoint de artes; AssetIds (16 hex) e
    sha256 de todos os assets (1.327 em `local/projects`); `C:\Users\…`; e-mails.
  - **B — estrutural (relata; bloqueia só se a pergunta 13 for "não")**: nomes de macro/forma/variável dos perfis;
    identificadores de `import/vba/**`. Um nome B que também é nome de pessoa (classe A) bloqueia.
- **Linha de base** (1º passo do L1): relatório POR CLASSE sobre `git ls-files` (contagens e caminhos, nunca o texto
  achado), em `local/.cache/privacy/`. Medido pela revisão em 17/10: classe B — 59 dos 70 nomes do perfil do SUB fora de
  `profiles/`, 48 distintivos em ~46 arquivos (modules, format, importer, testes, 9 docs); classe A — nomes de arquivo dos
  originais em 4 arquivos versionados, o do PowerPoint de artes em DECISOES/ROADMAP, 1 AssetId real no editor. Cada
  achado A vai para o `docs/PUBLICAR_ENGINE.md` com dono e pedido, ou para a lista de permissões aceita pelo Erick.
- **Alvos da varredura**: a árvore candidata (versionados menos `local/` + o que a exportação levaria) E o que é
  distribuído: `packages/editor/dist`, o zip portátil, cada parte da atualização (a U1 chama antes de assinar), o
  bundle do Worker do importador (0 perfis dos jogos) e um site publicado sintético.
- **Lista de permissões** curta e explícita (títulos dos jogos e números de slide nos docs, se o Erick aceitar —
  pergunta 7).
- **Exportação**: pasta `local/.cache/publicar-engine/<data>/novelo/` (ou zip) com a árvore permitida + `THIRD_PARTY.md`
  gerado; o Erick cria o repositório novo e faz o 1º commit/push (agentes não fazem git).
- **Portão na árvore exportada** sem `npm install`: `node_modules` NOVO nela, com junções dos pacotes de TERCEIROS para o
  `node_modules` do repositório e de `@novelo/*` para os pacotes EXPORTADOS (as junções de hoje — `node_modules/@novelo/*`
  — apontam por caminho absoluto para os pacotes originais: copiar daria verde falso); sanidade:
  `import.meta.resolve('@novelo/format')` dentro da árvore exportada; registrar os pulados.

## 17. Hospedagens falsas para os testes

| Falsa | Onde | O que imita | Como |
|---|---|---|---|
| `fakeGitHub()` | `@novelo/deploy/testing` (D1) | REST: `/user`, `/repos/{o}/{r}`, `git/ref(s)`, `git/trees`, `git/blobs` (leitura), `pages` (POST/PUT/GET, `builds/latest`), cabeçalhos de validade e de limite; erros 401/403/404/409/422/429; limite secundário simulado; contador de chamadas | servidor HTTP em `127.0.0.1` |
| `fakeGitRemote()` | idem | `info/refs` + `git-receive-pack` (com e sem fast-forward; branch protegida) | `git http-backend` do Git instalado (CGI) sobre um repositório nu temporário (`skipIf` sem Git) + um receptor mínimo em JS (desempacota e confere o SHA-1 do pack) |
| `fakeCloudflare()` / `fakeVercel()` | idem | os pedidos do §6/§7, com "o que falta", recursos `foreign` | servidor HTTP |
| site falso "no ar" | idem | o `siteUrl` servindo a árvore empurrada | servidor estático sobre o repositório nu |
| `fakeUpdateServer()` | `editor/launcher/testing` (U1) | manifesto + partes + `mirrors` (um fora do ar) | servidor HTTP estático, assinatura com par efêmero |

## 18. Guardas do servidor local (todas as rotas)

- **Despachante** (`dev/project-server.ts`, S0): GET/HEAD seguem para a rota; QUALQUER outro método só chega à rota se
  `isTrustedWrite(req)` (loopback, `Host` local, `Sec-Fetch-Site` ausente ou `same-origin`, `Origin` igual ao `Host`
  quando houver, `X-Novelo-Editor: 1`) — senão 403 sem chamar a rota. Exceção só com `ROUTE.untrustedWrites` declarado
  e revisado (nenhuma na F7; o lado do celular da prévia é só leitura). **Situação:** ligado desde a W14 — o despachante
  já nega por padrão em todas as rotas, inclusive as recolhidas (import, update, scripts); conferido em execução pela
  revisão de segurança da AC1 (W15). As rotas que conferem `ctx.trusted` de novo ficam com a guarda nos dois lugares.
- Exceção de leitura (W15, AC1): `GET scripts/watch/…` (a espera longa, que abre um `fs.watch` e segura a conexão)
  também exige `isTrustedWrite` e tem teto de 16 esperas abertas por processo (429 acima disso).
- Rotas recolhidas por nome (`dev/*-route.ts`) e embutidas no portátil; o teste de contrato do S0 percorre TODAS.
- `log` compartilhado e `catch` genérico (`erro em <url>: <mensagem>`) passam pelo `redact`.

| Rota | Pedidos de escrita | Guarda extra |
|---|---|---|
| `deploy-route.ts` (D2) | `POST accounts`, `DELETE accounts/<account>`, `POST plan`, `POST commit` | `account` pela regex; `commit` exige `Origin`; `planId` de uso único |
| `import-route.ts` (I2) | `POST begin`, `PUT file`, `POST finish`, `POST abort` | caminhos de projeto apenas; ≤ 512 MiB por arquivo; destino sem `.ppt*`/`.pps*`/`Data/` |
| `update-route.ts` (U1) | `POST update`, `POST rollback`, `POST settings` | assinatura conferida antes de trocar; volta só para a anterior |
| `publish-route.ts` (E13/D2) | as de hoje | já conferia por conta própria; passa a ter também a guarda do despachante |
| `preview-route.ts` (E12) | as de hoje | idem |
| `scripts-route.ts` (L10 da F6) | as dela | a guarda por padrão (recolhida); `GET watch` também com a guarda + teto (W15) |

`isTrustedWrite` aceita cliente local que não é navegador (sem `Origin`/`Sec-Fetch-Site`, com o cabeçalho): é proteção
contra OUTRO SITE (CSRF), não contra programa da própria conta (§19).

## 19. Modelo de ameaça (o que protege de quê)

| Ameaça | Protege | NÃO protege |
|---|---|---|
| Outra conta do Windows / cópia do arquivo do cofre para outro PC | DPAPI (escopo do usuário) | — |
| Página de outro site no navegador (CSRF, DNS rebinding) | despachante (§18): loopback + `Host` + `Origin`/`Sec-Fetch-Site` + cabeçalho | — |
| Teste ou roteiro que esquece de injetar a hospedagem falsa | `VITEST`/`NOVELO_TEST` → cofre real e transporte real recusados; contrato "sem rede" | um processo iniciado SEM essas variáveis |
| Agente (ou outro programa) rodando na conta do Erick | regra do CLAUDE.md; CLI só abre o cofre com TTY + resposta digitada; `--yes` não abre o cofre; `commit` exige `Origin` (barreira contra engano) | um programa determinado da própria conta consegue ler o cofre (a PowerShell decifra para qualquer processo do usuário) e falsificar cabeçalhos — o DPAPI não separa programas da mesma conta |
| `publish.json` adulterado / de outro PC | conta fora do cofre deste PC = configurar de novo; DESTINO no resumo; `foreign` com nome digitado; bases de API só no código | — |
| Token com poder demais (Cloudflare/Vercel = conta inteira) | aviso na tela; `foreign` antes de sobrescrever recurso que não é do Novelo | o token em si continua amplo (limite das hospedagens) |
| Atualização adulterada / chave vazada ou perdida | Ed25519 + sha256 por parte + versão nunca menor; `keyId` + reserva offline com revogação; chave cifrada com senha fora do repositório | perda das DUAS chaves = o amigo baixa um zip novo à mão |
| Conteúdo de terceiros exposto | `noindex`, commit sem pai, aviso "PÚBLICO", conta separada sugerida | quem já baixou ou clonou tem a cópia |

## Fontes (consultadas em 17/10/2026)

- GitHub — limites da API REST: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
- GitHub — permissões dos tokens fine-grained: https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens
- GitHub — API do Pages: https://docs.github.com/en/rest/pages/pages
- GitHub — limites do Pages: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
- GitHub — URLs-modelo de tokens fine-grained: https://github.blog/changelog/2025-08-26-template-urls-for-fine-grained-pats-and-updated-permissions-ui
- Cloudflare — limites do Pages: https://developers.cloudflare.com/pages/platform/limits/ ; Direct Upload: https://developers.cloudflare.com/pages/get-started/direct-upload/
- Cloudflare — Workers, envio direto de estáticos: https://developers.cloudflare.com/workers/static-assets/direct-upload/
- Vercel — limites: https://vercel.com/docs/limits ; criar implantação: https://vercel.com/docs/rest-api/reference/endpoints/deployments/create-a-new-deployment
- itch.io — HTML5: https://itch.io/docs/creators/html5
- Medidas locais (17/10): scripts no scratchpad da sessão W10 (`measure-import.ts`, `gitpack-measure.ts`, bundle do
  importador com `vite build`) e da revisão (`w10rev/measure-full.ts`, `dpapi-probe*.mjs`, `sha-bench.mjs`,
  `edge-probe.mjs`), `local/dist/*`, `local/dist/novelo-editor/Novelo-portatil.zip`, `packages/{editor,player}/dist`.
