# Publicar a engine (MIT) — checklist e passo a passo

> Tarefa L1 do `docs/PLANO_F7.md` (desenho: `docs/F7_DESENHO.md` §16). Quem publica é **você, o autor**: os agentes
> nunca fazem `git commit`/`push` nem criam o repositório. Este arquivo é público (vai com a engine): aqui só há
> contagens, caminhos e o passo a passo — nunca o texto achado. Os relatórios completos ficam em
> `local/.cache/privacy/` (privado). Medidas de **22/10/2026** (limpeza de privacidade da W15, fechamento da F7; as
> de 18/10 ficam no §3 para comparar). Os números mudam a cada rodada: rode de novo antes de publicar.

## 1. O que vai e o que não vai

- **Vai:** a árvore candidata do repositório (arquivos versionados + novos não ignorados, menos os apagados), um
  `THIRD_PARTY.md` gerado e o `LICENSE` (MIT). Repositório **NOVO**, com **1 commit** — o histórico de hoje tem os
  perfis dos jogos (até o G16, 21/10) e nunca é publicado.
- **Não vai:** `local/` (análise, catálogo `games.json`, perfis dos jogos — em `local/profiles/` desde o G16 —,
  projetos importados, renders, sites construídos, caches), um arquivo `nul` solto na raiz (nome reservado do Windows),
  `tools/privacy/pedidos/` (se um pedido novo for gerado ali: os diffs carregam as linhas antigas), `*.log`,
  `*.tsbuildinfo`. O pedido do L1 (perfis para `local/`) foi APLICADO no G16 e a pasta dele saiu do repositório na
  W15.

## 2. Classes da varredura (`tools/privacy`)

O dicionário é montado de `local/` NA MEMÓRIA (nunca gravado fora de lá), sem acento e sem maiúsculas:

| Classe             | O que é                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Efeito                                                                    |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **A** (conteúdo)   | frases de ≥ 3 palavras dos 3 jogos (e trechos de 6 palavras das falas longas); nomes de falantes/personagens; nomes de arquivo dos originais, da `Data/` e do PowerPoint de artes; AssetIds (16 hex) e sha256 dos 1.327 assets; arquivo com os MESMOS bytes de um asset, de uma mídia dos sites ou de um perfil; `C:\Users\<nome>` e `/home/<nome>`; e-mails; chaves privadas e tokens; perfis, catálogo e `.pptm`; fontes da Microsoft/Monotype (por nome de arquivo e pela assinatura: tabelas `name`/`OS/2` de TTF, OTF, TTC, WOFF, WOFF2, EOT; `.fntdata` sempre) | **bloqueia**                                                              |
| **B** (estrutural) | nomes de macro/forma/variável dos perfis dos jogos, identificadores do VBA importado, tabelas de dados                                                                                                                                                                                                                                                                                                                                                                                                                                                                | relata; bloqueia só se a pergunta 13 do PLANO_F7 for "não" (`--b-blocks`) |
| B × A              | um nome estrutural que também é nome de pessoa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | vira A (`b-person`)                                                       |

Terceiros (`node_modules`, `node.exe`, `package-lock.json`, licenças das fontes livres) passam só pelas regras
"duras" (nome de original, AssetId, caminho de usuário). Lista de permissões: `tools/privacy/allowlist.json` —
explícita e curta; termo privado entra só pelo ID (HMAC com o sal de `local/privacy/salt`), nunca por extenso; uma
entrada `proposta` NÃO tira o bloqueio até você aceitá-la (troque `"accepted": "proposta"` por `"autor"`).

Comandos (só leem; gravam só em `local/.cache/privacy/`):

```
node tools/privacy/src/cli.ts baseline          # linha de base: versionados e árvore candidata, sem permissões
node tools/privacy/src/cli.ts tree              # a árvore que a exportação levaria, com a lista de permissões
node tools/privacy/src/cli.ts dist              # o que é DISTRIBUÍDO: bundles, pacote portátil, Worker, site sintético
node tools/privacy/src/cli.ts sites             # os sites dos jogos (local/dist): nome de arquivo original (x.ext),
                                                #   caminho, e-mail, segredo, perfil embutido
node tools/privacy/src/cli.ts scan <alvo>       # pasta, .zip ou arquivo: um distribuído ou um pedaço do repositório
node tools/privacy/src/cli.ts pendencias        # a tabela por dono do §5 (do último relatório)
node tools/privacy/src/cli.ts profiles-check    # estado da mudança dos perfis (hoje: "depois") e os 3 jogos
node tools/privacy/src/cli.ts third-party       # gera o THIRD_PARTY.md
node tools/privacy/src/export.ts --gate         # exportação + varredura + portão GLOBAL na cópia
```

`--reveal` mostra o trecho achado SÓ no terminal (nada é gravado); `!` marca o que bloqueia e `--reveal
--so-bloqueio` mostra só esses. `--janela 5` é a revisão MANUAL mais fina (trechos de 5 palavras das falas longas —
acusa também frase comum). Código de saída 1 = classe A bloqueando.

**Num site publicado de um jogo** (`sites`, e quem publica pode passar o mesmo `SITE_SCAN` ao `scanFiles`), o texto,
os nomes e as imagens do jogo são esperados: lá o tipo `file` só conta o NOME DE ARQUIVO escrito como nome de arquivo —
com o ponto e a extensão (`Capitulo 1.pptm`, `Tema.mp3`). As mesmas palavras sem essa forma (o título do episódio na
tela, que é o nome do `.pptm` sem a extensão; uma carta com o nome da imagem dela; o id de uma faixa de música; uma
descrição de imagem que diz "PNG") não bloqueiam e ficam contadas à parte no relatório. Na árvore da engine nada muda:
as palavras de um nome de arquivo dos jogos bloqueiam com ou sem o ponto.

## 3. Medidas (22/10/2026 — limpeza da W15)

| Alvo                                                                     | Arquivos | Classe A que bloqueia                                                                                                                                                                  | Classe B |
| ------------------------------------------------------------------------ | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------: |
| Árvore exportável (`tree`) ANTES da limpeza (00h30)                      |    1.687 | 39 em 21 arquivos (nomes 16, nomes de arquivo 11, textos 9, AssetId 2, caminho 1) — todos trocados por exemplos inventados (§5)                                                        |    1.121 |
| Árvore exportável DEPOIS                                                 |    1.688 | **0**                                                                                                                                                                                  |    1.114 |
| Árvore EXPORTADA (a cópia, sem a pasta `pedidos/`)                       |    1.688 | **0**; 0 perfis dos jogos (nem embutidos noutro arquivo)                                                                                                                               |    1.114 |
| Bundle do editor no disco (`packages/editor/dist`, de 16/10, sem `.map`) |        3 | **0**                                                                                                                                                                                  |       67 |
| Editor de AGORA (build de produção na hora, sem `.map`)                  |       36 | **0**                                                                                                                                                                                  |      152 |
| Bundle do player (21/10)                                                 |        8 | **0**                                                                                                                                                                                  |       22 |
| Pacote portátil (`VNbobo-portatil.zip`, de 16/10 — ainda sem a F7)       |      534 | **0**                                                                                                                                                                                  |      113 |
| Worker do importador (produção, 757 KB)                                  |        1 | **0** — nenhum perfil dos jogos no bundle                                                                                                                                              |       69 |
| Site publicado SINTÉTICO (`format/fixtures/vn`)                          |       19 | **0**                                                                                                                                                                                  |       24 |
| Sites dos jogos (`local/dist`, regra do site — §2)                       |    1.672 | **0** (JANTAR 0, Salve 0, SUB 0; em 18/10: 44, 56 e 193 — os nomes dos originais saíram pelo B1/G14); 95 casamentos fora da forma `nome.ext` contados à parte (título, cartas, faixas) |        — |

Classe B por tipo (pergunta 13 = padrão "pode": só relata): profile-name 401 ocorrências em 72 arquivos, vba-name 712 em 180, table-name 1. Em 18/10 a árvore exportada tinha
394 ocorrências da classe A em 84 arquivos (a maioria esperando o seu aceite de 3 entradas — feito em 19/10, DECISOES
#22 — e 19 arquivos de outros donos).

A varredura acha **100 % dos 50 vazamentos plantados** (sintéticos, das duas classes, em 25 disfarces: maiúsculas, sem
acento, escapado em JSON/HTML, quebrado em linhas, trecho de fala longa, camelCase, bundle minificado, UTF-16 dentro de
executável, bytes iguais, dentro de `.zip`), **19/19 disfarces da correção final** (fala longa de palavras comuns
inteira e em trecho, entidade HTML nomeada, UTF-16 LE/BE com e sem BOM, Windows-1252, `data:` URI de
texto/asset/fonte/SVG, zip e `.gz` numa pasta, zip no zip, `.docx`, perfil inlinado num chunk/renomeado/objeto TS/sem
as notas/em `JSON.parse`) e os **3 casos do site** (o nome de arquivo bloqueia, inclusive misturado com o texto na mesma
linha minificada; as palavras dele sem o ponto não), 0 nos 14 controles negativos (`tools/privacy/test/planted.test.ts`).

**Recall medido com o dicionário REAL** (18/10; só contagens): das 2.111 falas com mais de 6 palavras, a fala INTEIRA
copiada casa em **100 %** e o trecho do meio de 6 palavras em **74,8 %** (casa 100 % dos trechos que têm ≥ 2 palavras
de conteúdo); as 1.157 falas de até 6 palavras, 100 %. Perfis REAIS disfarçados (em memória): 12 de 13 achados; o que
escapa é a cópia PARCIAL (metade das regras do SUB) — §8.

## 4. Checklist (cada item medido pela exportação ou por teste)

Exportação de 22/10/2026 (`node tools/privacy/src/export.ts --projetos privacy`, 94 s; resumo em
`local/.cache/publicar-engine/2026-10-22/export.json`): 1.688 arquivos, 676 junções, nenhum pedido a aplicar.
**W16 (23/10/2026, tarefa A — a rodada que vale para publicar):** `npm run publicar-engine -- --com-local` (run6, máquina
livre, 02h40–03h20): **ENGINE PÚBLICA: PRONTA**, saída 0, 40 min 25 s — 1.717 arquivos; `node_modules` da cópia com 660
pacotes por LINKS FÍSICOS (81.842 links, 0 byte copiado) + 15 junções `@vnbobo/*` para os pacotes da CÓPIA; itens 1–4
e 6–9 ok, 5 manual. Resumo: `local/.cache/publicar-engine/2026-10-23/{export.json,relatorio.md}`. Uma verificação
independente (03h25–04h09, espelho montado do zero) deu o mesmo (PRONTA, 44 min). A tabela abaixo é a de 22/10, menos
o item 8.

| #   | Item                                                                                                                                                                                                                 | Resultado (22/10/2026)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | 0 ocorrências da classe A na árvore exportada (classe B conforme a pergunta 13)                                                                                                                                      | **ok**: classe A 0 em 0 arquivos; classe B 1.114 (relatada; pergunta 13 = padrão "pode")                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 2   | Nenhum perfil dos jogos, `games.json`, relatório, render, `.pptm`, mídia dos jogos ou chave na árvore                                                                                                                | **ok**: 0 arquivos proibidos por nome/extensão; 0 achados de perfil/mídia/AssetId/segredo                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 3   | Fixtures só sintéticas (`format/fixtures/{minimal,vn}`, gerador de `.pptx`, perfis `importer/test/fixtures/profiles`)                                                                                                | **ok**: 3 binários de teste/fixture, 0 com os bytes de um arquivo dos jogos                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 4   | Nenhuma fonte da Microsoft/Monotype (nem `.fntdata`) — nome e assinatura                                                                                                                                             | **ok**: 0 arquivos de fonte na árvore (as livres vêm do `@fontsource` no `node_modules`)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 5   | Histórico NOVO (1 commit); `.gitignore` com `local/`; nada de `nul`/cache na raiz                                                                                                                                    | **manual** (seu: §7): a cópia não tem `.git`, o `.gitignore` ignora `local/`, nada solto na raiz                                                                                                                                                                                                                                                                                                                                                                                                                               |
| 6   | `README.md` sem caminho local nem dado pessoal; e-mail do autor só o noreply                                                                                                                                         | **ok**: 0 achados bloqueando no README (o seu nome é permitido — DECISOES #22); 0 e-mail que não seja noreply nos `package.json`                                                                                                                                                                                                                                                                                                                                                                                               |
| 7   | Licenças: `LICENSE` (MIT), `THIRD_PARTY.md`, licenças das fontes (OFL/Apache) citadas                                                                                                                                | **ok**: `LICENSE` MIT; `THIRD_PARTY.md` gerado (com os avisos do GPL do `ffmpeg-static`, só ferramenta de build); fontes OFL citadas                                                                                                                                                                                                                                                                                                                                                                                           |
| 8   | Portão GLOBAL verde NA ÁRVORE EXPORTADA (`node_modules` como o de um `npm ci`: terceiros por LINKS FÍSICOS, `@vnbobo/*` por junção para a cópia; sem `local/` e, com `--com-local`, de novo com o `local/` simulado) | **ok (W16, run6 de 23/10)**: sem `local/` — typecheck 29 s, **5.714 ✓, 0 ✗** (344 pulados: dados reais) em 989 s, lint 76 s; com `local/` — **6.069 ✓, 0 ✗** em 1.293 s; nenhuma repetição. Os 6 da CLI que ficavam vermelhos só na cópia (o `realpath` do `fflate` saía da cópia pelas junções antigas) verdes em todas as rodadas completas desde a W16. Os orçamentos de TEMPO (`fidelity` 60 s, `integration-real` 120 s, `core-import` 300 s) falham com a máquina disputada até no repositório: rode com a máquina LIVRE |
| 9   | O que é distribuído passa na varredura                                                                                                                                                                               | **ok**: classe A 0 no editor (no disco e o de agora), no player, no portátil de 16/10, no Worker do importador e no site sintético; os 3 sites dos jogos 0 (regra do site)                                                                                                                                                                                                                                                                                                                                                     |

## 5. O que a limpeza da W15 trocou (pendências da classe A: nenhuma)

Os 39 achados de 21 arquivos (e mais 2 trechos da revisão manual `--janela 5` e 7 nomes reais de faixa, zona e item
que o dicionário pula por serem de uma palavra só) viraram exemplos INVENTADOS com o mesmo papel — nenhuma entrada nova
na lista de permissões. A tabela com o arquivo, o tipo e o ID (HMAC) de cada um está em `tools/privacy/CONTRACT.md`,
seção "W15 — limpeza de privacidade". Para conferir de novo: `node tools/privacy/src/cli.ts tree` (classe A 0) e
`node tools/privacy/src/cli.ts tree --janela 5 --reveal --so-bloqueio` (revisão manual, só no terminal: os que sobram
são frases feitas de interface).

## 6. Pedidos que destravavam a publicação (situação em 23/10/2026)

1. **Perfis dos jogos para `local/profiles/`**: APLICADO no G16 (21/10, fechamento da F6): `BUILTIN_PROFILES =
{ generic }`, o catálogo com `"profile": "profiles/<jogo>.json"`; `profiles-check` diz `estado: depois`. A pasta
   `tools/privacy/pedidos/` saiu do repositório na W15 (guardada em `local/`).
2. **Junção do `@vnbobo/privacy` e `npm run publicar-engine`**: APLICADOS na W14.
3. **Site publicado sem os nomes dos originais**: APLICADO pelo B1 (origem dos slides) e pelo G14 (`alt` que é nome de
   arquivo); a regra do site (§2) fechou o resto (palavras do conteúdo). A `origin` de importação das
   faixas/tabelas/variáveis também saiu do `project.json` publicado (**W16**, tarefa D: `CLI_CONFIG.publish.catalogOrigin`).
4. **A cópia montada como a de um `npm ci`** (o item 8 vermelho só na cópia): **FEITO na W16** (tarefa A — links
   físicos; §7, passo 1).
5. **Donos do §5**: FEITO na W15 (limpeza de privacidade).
6. **Você**: as 3 entradas da lista foram aceitas em 19/10 (DECISOES #22); as perguntas 7 e 13 seguem no padrão
   ("pode" citar títulos e números de slide; nomes estruturais são identificadores).

## 7. Passo a passo (você)

1. `node tools/privacy/src/cli.ts dist` (distribuídos), `node tools/privacy/src/cli.ts sites` (os sites dos jogos) e,
   com a máquina LIVRE (~40 min), `npm run publicar-engine -- --com-local`
   (= `node tools/privacy/src/export.ts --gate --com-local`). A cópia sai em
   `local/.cache/publicar-engine/<data>/vnbobo/`, com o `THIRD_PARTY.md` e um `node_modules` como o de um `npm ci`,
   sem instalar nem baixar nada (W16): os terceiros em pastas REAIS com os
   arquivos por LINK FÍSICO (o `realpath` de todos fica DENTRO da cópia) e os `@vnbobo/*` por junção para os pacotes da
   CÓPIA (conferido por `import.meta.resolve`); o espelho é reaproveitado entre exportações (2 s; montar do zero, 3–5
   min). O portão roda na cópia sem `local/` e, com `--com-local`, o `npm test` inteiro de novo com o `local/` simulado.
   Saída 0 = **ENGINE PÚBLICA: PRONTA** (classe A 0, pedidos — se houver algum novo — aplicados e portão verde).
2. Leia o veredito no terminal ou em `relatorio.md` (ao lado do `export.json`: o checklist com o resultado de cada
   item e os seus passos). "Não pronta": o relatório diz por quê — volte ao §5/§6 ou rode de novo com a máquina livre.
3. Copie a pasta da cópia exportada no passo 1 (`local/.cache/publicar-engine/<data>/vnbobo/` — não a do repositório,
   que continua `novelo/`) SEM o `node_modules` para fora de `local/` (ex. `Documentos\vnbobo-publico`). Lá:
   `git init`, `git add -A`, `git commit -m "VNbobo: engine (MIT)"` com o e-mail **noreply** do GitHub
   (`<id>+<usuario>@users.noreply.github.com`, COMO_USAR §3.2) — 1 commit só.
4. Crie no GitHub um repositório **novo e vazio** (público), `git remote add origin …` e `git push -u origin main`.
5. Depois: a engine pública e o repositório privado de hoje seguem separados; cada nova versão pública é uma nova
   exportação (a varredura de novo) — nunca um push deste histórico. Para a versão seguinte: exporte de novo (no
   padrão, `local/.cache/…`) e ESPELHE a cópia nova no `Documentos\vnbobo-publico` —
   `robocopy <cópia nova> <Documentos\vnbobo-publico> /MIR /XD node_modules .git` (o `/MIR` apaga o que saiu da
   engine; o `/XD .git` preserva o histórico; W16) — e faça um commit novo.
   **Nunca** aponte o `--out` para a pasta do repositório público: a exportação recusa pasta com `.git`.
   W19 (o nome mudou): se a sua pasta pública é a de antes, `Documentos\novelo-publico`, continue nela — os passos que a
   exportação imprime já sugerem essa (quando a `vnbobo-publico` não existe); as exportações antigas
   (`<data>/novelo/`) continuam servindo para reaproveitar o `node_modules`.

A pasta de saída (`--out`) é conferida ANTES de qualquer coisa ser apagada: a exportação recusa o repositório, uma
pasta acima dele, uma pasta dele fora de `local/.cache/`, a pasta dos jogos originais (e a `Data/`), um arquivo, uma
pasta com `.git` e uma pasta NÃO vazia que não tenha o marcador de uma exportação anterior
(`node_modules/.novelo-export.json`, gravado por toda exportação; fica no `node_modules`, que não vai para o
repositório público). Só uma exportação anterior é esvaziada (sem seguir as junções).

## 8. O que a varredura NÃO garante

- Textos curtos (< 3 palavras, < 10 letras) e nomes com < 4 letras não entram no dicionário (casariam código).
- O RADICAL de um arquivo de mídia com UMA palavra só (uma música chamada como uma palavra) também não entra — o nome
  com a extensão entra sempre. Na W15 uma busca manual à parte (86 radicais desses, 24 na árvore, 18 palavras comuns)
  achou 7 nomes reais nos exemplos e testes, trocados à mão: repita antes de publicar se mexeu em exemplos de faixa.
- Num site publicado, as palavras de um nome de arquivo sem o ponto e a extensão não bloqueiam (§2: são o conteúdo do
  jogo); só o nome escrito como nome de arquivo bloqueia.
- **Trechos de falas longas**: a fala inteira copiada casa sempre (100 % das 2.111 falas com mais de 6 palavras, medido
  com o dicionário real em 18/10), mas um TRECHO só casa se tiver 6 palavras seguidas da fala e pelo menos 2 delas
  "de conteúdo" (fora das palavras comuns) — o trecho do meio de 6 palavras casa em 74,8 % das falas longas; os outros
  25 % são frases feitas ("e eu não sei o que…"), que casariam qualquer texto. Trecho de 5 palavras ou menos de uma
  fala longa não é procurado: `node tools/privacy/src/cli.ts tree --janela 5` faz uma revisão MANUAL mais fina (na
  árvore de 18/10: +1 achado verdadeiro, +2 falsos).
- **Perfil de jogo copiado PELA METADE** (ex. só metade das regras de macro): o perfil embutido é achado quando o
  arquivo leva ≥ 75 % dos valores estruturais do perfil ou ≥ 50 % das notas dele — em qualquer formato (JSON,
  objeto JS/TS, `JSON.parse`, bundle minificado, com outro id, sem as notas); uma cópia parcial fica só nos achados
  da classe B.
- Uma imagem dos jogos RECODIFICADA (outro tamanho/qualidade) tem outro sha256: a varredura pega os bytes iguais, não
  a imagem parecida.
- Codificações: UTF-8, UTF-16 (LE/BE, com ou sem BOM) e Windows-1252 (UTF-8 inválido é lido também assim) são
  lidas como texto; `data:` URIs (base64 e `%XX`) são decodificados; entidades HTML numéricas e as nomeadas do
  português (`&atilde;`, `&ccedil;`…) também. Base64 SOLTO (fora de um `data:`), outras codificações (UTF-32,
  EBCDIC…), compactação que não seja zip/gzip (7z, rar, br) e arquivo cifrado NÃO são abertos — só conferidos pelos
  bytes.
- Compactados DENTRO da árvore (`.zip`, `.gz`, `.docx`/`.xlsx`) são abertos até 2 níveis e 256 MB descompactados; o
  que passar disso fica de fora (contado em `nested.skipped` do relatório).
- Nomes estruturais (classe B) só bloqueiam com `--b-blocks` (pergunta 13).
- O que não está em `local/` (um jogo que nunca foi importado) não está no dicionário.
