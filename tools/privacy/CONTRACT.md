# `@vnbobo/privacy` — CONTRACT

Varredura de privacidade ("nada dos jogos na engine"), conferência do que é DISTRIBUÍDO, exportação pública da
engine (MIT) e o `THIRD_PARTY.md`. Node (só `tools/`, nunca vai para o site nem para o pacote portátil). Desenho:
`docs/F7_DESENHO.md` §16; plano: `docs/PLANO_F7.md` L1; passo a passo do autor: `docs/PUBLICAR_ENGINE.md`.

## Geral (S0 — arquiteto da F7)

O S0 desta rodada foi reduzido e não criou o pacote: `package.json`, `tsconfig.json`, `vitest.config.ts` (projeto
`privacy`, recolhido por `tools/*` do `vitest.config.ts` da raiz) e o barril `src/index.ts` saíram com o L1, como
arquivos NOVOS. São do arquiteto pela matriz (PLANO_F7 §3): ele pode reescrevê-los. Faltam do S0 (pedidos abaixo,
seção L1): a junção `node_modules/@vnbobo/privacy` e as entradas no `package-lock.json`.

API estável (quem distribui chama antes de soltar os bytes):

- `scanFiles(files: Map<caminho, bytes>, { root, name?, onlyKinds? }) → { result, blocking }` e
  `scanPath(pasta | .zip, { root, … })` (`src/api.ts`) — a U1 já usa `scanFiles` antes de assinar
  (`editor/launcher/update/privacy-l1.ts`); `blocking` = classe A sem permissão aceita. O dicionário é montado de
  `local/` uma vez por processo (sem `local/`, só as regras fixas: caminho de usuário, e-mail, segredo, fonte,
  perfil/catálogo/`.pptm`).
- Relatório (`ScanResult`): só contagens, caminhos, linhas e IDs (HMAC com o sal privado `local/privacy/salt`) —
  nunca o trecho achado; `--reveal` mostra o trecho SÓ no terminal.

## L1 — Privacidade e publicação da engine (F7, W12)

### Feito

- **Varredura** (`src/`): dicionário de `local/` na memória (`local-dictionary.ts` → `dictionary.ts`, puro, com os
  filtros de qualidade: frase ≥ 3 palavras / ≥ 2 de conteúdo / ≥ 10 letras, janela de 6 palavras para falas longas,
  nome ≥ 4 letras e fora das palavras comuns, nome de arquivo distintivo, B "distintivo" fora do vocabulário de API
  do TypeScript/Node instalado); casamento por palavras e por subpalavras (camelCase), regras fixas (`C:\Users\…`,
  `/home/…`, e-mail, PEM, `github_pat_`/`gh?_`/`AKIA`), sha256 dos bytes contra assets, mídia dos sites, renders
  (`--deep`) e perfis; executáveis em latin1 e UTF-16LE; fontes por assinatura (`fonts.ts`: TTF/OTF/TTC/WOFF/WOFF2/
  EOT/`.fntdata`); alvos = árvore (`git ls-files`, só leitura), pasta, `.zip`, memória; lista de permissões
  (`allowlist.json`: `autor` | `padrao` | `regra` | `proposta` — `proposta` não desbloqueia); dono de cada caminho
  (`owners.ts`) e a tabela de pendências (`cli.ts pendencias`).
- **Distribuídos** (`distributed.ts`): bundle do editor e do player (sem `.map`), pacote portátil, bundle de
  PRODUÇÃO do Worker do importador (montado na hora com o `vite` instalado) e um site publicado SINTÉTICO (fixture
  `format/fixtures/vn` pelo `buildSite` da CLI). Os sites dos jogos (`cli.ts sites`) só pelas regras que valem num
  site (o texto do jogo é esperado ali).
- **Perfis dos jogos por caminho**: `local/profiles/{subteste,salve}.json` criados (cópias byte a byte dos
  embutidos); `profiles-check` prova que importar com o catálogo trocado dá os MESMOS projetos. Perfis SINTÉTICOS
  `packages/importer/test/fixtures/profiles/{serie,aventura}.json` + o carregador por caminho
  (`fixtures/profiles/index.ts`: `loadProfile`/`hasProfile`, a regra do `resolveImportProfile` da CLI + o id de um
  jogo → `local/profiles/<id>.json`) + `synthetic.test.ts` (um caso por regra de macro e de shape dos sintéticos,
  cobertura conferida; parâmetros do passo de projeto; `moduleControlled`; `textRoles`; os perfis reais por caminho
  com `skipIf`). A MUDANÇA nos arquivos existentes é o pedido 1 (diff pronto).
- **Exportação** (`export.ts`): cópia da árvore permitida em `local/.cache/publicar-engine/<data>/vnbobo/`, pedidos
  aplicados NA CÓPIA (`patch.ts`, sem fuzz, por arquivo), `THIRD_PARTY.md` gerado, `node_modules` NOVO por junções
  (terceiros → o do repositório; `@vnbobo/*` → os pacotes da cópia; conferido por `import.meta.resolve`/`realpath`),
  `--projetos` (Vitest na cópia), `--com-local` (um `local/` SIMULADO na cópia: junções + o `games.json` do pedido),
  `--gate` (portão GLOBAL na cópia), checklist (`checklist.ts`) no `export.json`. A limpeza desfaz junções sem
  seguir (testado).
- `THIRD_PARTY.md` (raiz, gerado do `package-lock.json`) e `docs/PUBLICAR_ENGINE.md` (checklist + passo a passo).
- **Retomada (18/10, 12h)**: o pedido 1 foi REGERADO (a versão das 06:51 levava um erro de tipo no `roles.test.ts` —
  medido no typecheck da cópia — e um comentário com o nome do autor); antes de regerar, provei que a base não mudou:
  o pedido antigo aplicado sobre os arquivos de AGORA = as versões propostas, menos a correção pretendida (nenhuma
  mudança da F5 é desfeita pelo diff novo); `git apply --check` limpo. O editor de AGORA entrou nos distribuídos
  (build de produção na hora, pasta temporária — o `packages/editor/dist` e o zip portátil são de 16/10 e não têm a
  importação nem a atualização da F7); os alvos no disco levam a data do build no nome. Donos das pastas novas da F7
  (I2, A1, M1, U1, D2) no `owners.ts`. Prettier nos meus caminhos.
- **Correção final (18/10, 19h — achados da verificação):**
  1. _Recall do texto_ (`matcher.ts`): a frase do jogo entra INTEIRA no casamento (antes, uma fala com mais de 6
     palavras só casava por janelas, e a fala sem nenhuma janela "de conteúdo" nunca casava, nem copiada literalmente);
     as janelas de 6 palavras passam pelo MESMO filtro de uma frase (`isPhrase`: ≥ 2 de conteúdo, ≥ 10 letras — antes
     ≥ 3 de conteúdo); a frase e as janelas dela são a mesma entrada (um trecho casado conta uma vez).
     `cli.ts … --janela N` (revisão manual mais fina). Medido com o dicionário real (Medido, abaixo).
  2. _Exportação_ (`export.ts`): a pasta de saída é conferida ANTES de qualquer coisa ser apagada
     (`checkExportOut`/`prepareExportOut`, padrão e `--out`): recusa o repositório, um ancestral dele (também por
     junção), uma pasta dele fora de `local/.cache/`, a pasta dos originais/`Data/` do catálogo, um arquivo, uma pasta
     com `.git` e uma pasta NÃO vazia sem o marcador `node_modules/.novelo-export.json` (gravado por toda exportação;
     mora no `node_modules`, que nunca vai para o repositório público). `test/guards.test.ts`: um caso por regra,
     inclusive a SENTINELA da verificação (recusa e não apaga).
  3. _Perfil de jogo EMBUTIDO_ (`dictionary.ts` `profileSignature`, `matcher.ts` `matchProfiles`): a assinatura de
     cada perfil (os valores de texto distintos dele) procurada no fluxo de palavras de QUALQUER arquivo de texto —
     também nos de terceiros e nos `data:` decodificados: ≥ 75 % dos valores estruturais (ids, macros, nomes,
     padrões) ou ≥ 50 % das notas = `game-file` (classe A). Pega o JSON inlinado num chunk (como o Vite/Rolldown faz),
     o `JSON.parse('…')`, outro id, reformatado, objeto TS e sem as notas. Vale para a `scanFiles` da U1 (o
     `--release`) sem mudar nada lá — desde que o `local/` com os perfis exista na máquina que assina.
  4. _Pedido 1_ (`profiles-move.ts`): `assessProfiles` diz o ESTADO (`antes` | `depois` | `misto`); `profiles-sync`
     (PASSO 0: recopia os embutidos para `local/profiles` se diferirem e grava o registro dos sha256 em
     `local/.cache/privacy/perfis-embutidos.json`); `profiles-check` FALHA em `misto` e, em `depois`, compara
     `local/profiles` com o registro (ou com `git show HEAD:`) em vez da comparação vazia de antes; `--bytes` só os
     arquivos. Pedidos 1 e 2 reescritos (abaixo).
  5. _Disfarces_ (`scan.ts`, `sources.ts`, `normalize.ts`): texto em UTF-16 (BOM LE/BE e LE sem BOM) e em
     Windows-1252 (UTF-8 inválido é lido também assim); entidades HTML nomeadas do pt-BR; `data:` URIs (base64 e
     `%XX`: bytes contra os hashes, fonte pela assinatura, texto contra o dicionário); compactados DENTRO de uma pasta
     (`.zip`, `.gz`, `.docx`/`.xlsx`, zip no zip — até 2 níveis e 256 MB, caminho `x.zip!/dentro`). 19 disfarces
     novos plantados (`planted.test.ts`, "disfarces da correção final") + 5 controles negativos.
  6. `package.json`: as dependências que o código usa (`@vnbobo/cli`, `fflate`; dev `vite`, `vitest`).
  7. Desvio do `logic-rules` registrado (Desvios), com a pergunta ao autor.
  8. _`cli.ts scan <alvo>`_ (retomada, 18/10 22h): aceita UM arquivo (antes, todo alvo que não era pasta era lido
     como zip — `scan docs/PUBLICAR_ENGINE.md` quebrava com "invalid zip data") e, dentro do repositório (fora de
     `local/`), usa os caminhos da RAIZ no relatório e na lista de permissões (`scanArgTarget` + `prefix` do
     `scanTarget`): `scan tools/privacy` dava 13 bloqueios que a árvore não dá (as entradas por caminho não casavam);
     agora dá o mesmo da árvore (1: o nome do autor na própria lista, `proposta`). Teste em `tools.test.ts`.

### Medido (18/10/2026, máquina compartilhada com a F5)

Máquina de 12 núcleos COMPARTILHADA (a F5 em aceitação final, com Edge e Vitest de outras tarefas rodando; carga
33–40 % medida às 12h): os tempos variam muito entre rodadas (ex. `profiles-check` 86 s às 03h × 280 s às 13h).

| O quê                                                                                                            | Resultado                                                                                                                                                                                                                                                                                                                                                               | Onde (`local/`, privado)                        |
| ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Linha de base — versionados (`git ls-files`, 06:52)                                                              | 906 arquivos; classe A **365 em 88** (name 259, file 65, text 35, **game-file 4 = os 2 perfis dos jogos**, asset-id 1, user-path 1); classe B 1.060; 10,2 s                                                                                                                                                                                                             | `.cache/privacy/baseline-2026-10-18.*`          |
| Linha de base — árvore candidata (versionados + novos)                                                           | 1.373 arquivos; classe A 496 em 122; classe B 1.168; 9,6 s                                                                                                                                                                                                                                                                                                              | idem                                            |
| Árvore EXPORTADA (pedido 1 aplicado na cópia, 13:22)                                                             | 1.376 arquivos (19,1 MiB); classe A **389 em 88**: 247 ocorrências (até 74 arquivos) só aguardam o aceite das 3 `proposta` (nome do autor 223 em 63; frases de interface 6 em 4; rótulos-palavra-comum 18 em 7), o resto em **17 arquivos de outros donos** (Pendências); **0 perfis dos jogos**; classe B 1.021 (profile-name 393 em 67 arquivos, vba-name 627 em 147) | `.cache/privacy/exportacao-2026-10-18.*`        |
| Distribuídos (13:16)                                                                                             | editor no disco (16/10) A 1 e editor de AGORA (3,53 MB, 7 arquivos) A 1 — o mesmo rótulo `proposta`; player 0; portátil (16/10, 534 arquivos) A 16 em 3 (nome do autor em `COMO_USAR.txt`/`LICENSE`/`server.mjs` + o rótulo — todos `proposta`); **Worker do importador (738.411 B) A 0 e 0 perfis**; site SINTÉTICO A 0                                                | `.cache/privacy/distribuidos-2026-10-18.*`      |
| Sites dos jogos (`local/dist`, só as regras de site, 13:18)                                                      | JANTAR 44 em 22, Salve 56 em 25, SUB 193 em 64 — todos `file` (nome do ORIGINAL em `origin.file` de cada slide e `alt`): pedido 4 ao B1; os e-mails das licenças OFL deixaram de acusar (terceiros)                                                                                                                                                                     | `.cache/privacy/sites-2026-10-18.*`             |
| 50 vazamentos plantados (sintéticos, A e B, 25 disfarces)                                                        | **50/50 achados**, 0 nos controles negativos                                                                                                                                                                                                                                                                                                                            | `test/planted.test.ts`                          |
| Perfis por caminho × embutidos (`profiles-check`, 13:24)                                                         | SUB **879/879**, Salve **140/140**, JANTAR 461/461 arquivos IGUAIS; `--no-write` ok nos 3; `local/profiles` = embutidos byte a byte; 280 s                                                                                                                                                                                                                              | `.cache/l1/profiles-check-final.log`            |
| Exportação (cópia + pedido + junções)                                                                            | 1.376 arquivos; pedido 1: 17 alterados + 2 apagados, 0 falhas; **660 junções**; `import.meta.resolve` dos **15/15** `@vnbobo/*` DENTRO da cópia (o editor, sem entrada `.`, pela junção); 7,1 s                                                                                                                                                                         | `.cache/publicar-engine/2026-10-18/export.json` |
| Vitest na cópia SEM `local/` (importer + modules + privacy)                                                      | **673 ✓, 0 ✗**, 173 pulados (dados reais), 18 s                                                                                                                                                                                                                                                                                                                         | `…/vitest-sem-local.log`                        |
| Vitest na cópia COM `local/` simulado (pedido 1 + catálogo trocado)                                              | **846 ✓, 0 ✗**, 8 pulados, 265 s                                                                                                                                                                                                                                                                                                                                        | `…/vitest-com-local.log`                        |
| Portão GLOBAL na cópia, sem `local/` (13:27–14:02)                                                               | typecheck **26/26**; testes **4.518 ✓, 1 ✗**, 318 pulados, 2 todo em 20,2 min; lint 1 arquivo ✗ (ver abaixo)                                                                                                                                                                                                                                                            | `…/gate-sem-local/`                             |
| Portão da tarefa (`npm run gate -- privacy --paths …`)                                                           | typecheck 1/1, **3 arquivos / 78 testes**, Prettier ok                                                                                                                                                                                                                                                                                                                  | —                                               |
| Portão do importador (`npm run gate -- importer --paths packages/importer/test/fixtures/profiles`, com `local/`) | 14:40: typecheck ok, **26 arquivos / 461 ✓, 8 pulados** (inclui os 67 do `synthetic.test.ts`), Prettier ok, 2 min 48 s. Às 14:25, com a máquina carregada: 4 ✗ só de TEMPO (SUB inteiro 266 s > 120 s; censo dos 6 > 300 s — 81 s repetido sozinho)                                                                                                                     | `.cache/l1/gate-importer.log`                   |

**Portão na árvore exportada (critério d), o que sobrou**: o ✗ dos testes é de TEMPO no Edge (`player-e2e`,
`e2e-audio`: a posição do áudio não andou 0,3 s) e passou ao repetir na MESMA cópia (1/1, 151 s); o ✗ do lint é
`editor/test/launcher-updatable.test.ts` (U1), editado às 13:42 — depois da cópia das 13:22 — e já formatado no
repositório. Rodada anterior (12:09–13:14, com a máquina mais carregada): 4.451 ✓ e 9 ✗ — 7 de tempo (Edge, M1, U1,
runtime, verify, importer), 1 corrida (o `import-hooks` da I2 mudou 1 min depois da cópia) e **1 MEU**: o
`profiles.test.ts` lia `local/profiles` no corpo do `describe.skipIf` (o Vitest roda o corpo para coletar os casos
mesmo pulado) — corrigido e medido verde sem `local/` na rodada final. Nada do pedido 1 falhou em nenhuma rodada.

#### Medido na correção final (18/10, 18h50–19h40; a tabela acima é das 13–14h)

Máquina compartilhada (F5 em fechamento, verificador e outras tarefas com Vitest/Edge). Contagens apenas; os
scripts de medida ficaram fora do repositório.

| O quê                                                          | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recall do texto com o dicionário REAL (3.268 frases)           | falas com > 6 palavras (2.111): **inteira literal 2.111/2.111 = 100 %** (antes 67,3 %), em MAIÚSCULAS 2.110/2.111; trecho do meio de 6 palavras **1.580/2.111 = 74,8 %** (antes 34,6 %) — 1.580/1.580 dos trechos que passam no filtro de frase; 96,9 % das falas longas têm ≥ 1 janela procurada; falas ≤ 6: 1.157/1.157                                                                                                 |
| Janela 6 × 5 (árvore exportada das 13h22)                      | 6: +2 arquivos com `text` (os 2 testes do player — verdadeiros); 5: +5 (os mesmos 2, `modules/src/heli/config.ts` verdadeiro, e 2 frases comuns de comentário — falsos) → padrão 6; `--janela 5` só para revisão manual (acha também a linha 1047 do CONTRACT dos minigames)                                                                                                                                              |
| Perfis REAIS disfarçados (`scanFiles` em memória)              | **12/13** `game-file` bloqueando — SUB e Salve: chunk inlinado (como o Vite), `JSON.parse('…')`, outro id + 4 espaços, objeto TS com aspas simples, só as notas; sem as notas (minificado): SUB e Salve. Escapa: metade das macros do SUB (cópia parcial — PUBLICAR_ENGINE §8)                                                                                                                                            |
| Arquivo legítimo mais parecido com um perfil                   | 63 % dos valores estruturais (`importer/CONTRACT.md` × Salve), 59 % (`logic-rules.test.ts` × SUB), 7 % das notas (`modules/CONTRACT.md`); limiar 75 % / 50 % → **0 `game-file` na árvore exportada**                                                                                                                                                                                                                      |
| Árvore EXPORTADA (19h10, pedido 1 aplicado na cópia)           | 1.378 arquivos (os 2 perfis e os 2 arquivos de `pedidos/` fora; o `nul` sumiu da raiz); classe A **394 em 84**: 243 ocorrências em 65 arquivos só aguardam as 3 `proposta` (nome do autor 218 em 56; frases de interface 7 em 5; rótulos 18 em 7); **19 arquivos de outros donos** (38 ocorrências próprias: name 16, file 10, text 9, asset-id 2, user-path 1); 0 perfis; classe B 1.022; 0 texto em UTF-16/Windows-1252 |
| Exportação                                                     | pedido 1: 19 mudanças (17 + 2 apagados), 0 falhas; 660 junções; 90 s de cópia                                                                                                                                                                                                                                                                                                                                             |
| Vitest na cópia SEM `local/` (importer + modules + privacy)    | 705 ✓, 1 ✗, 173 pulados, 123 s — o ✗ é de TEMPO (`core-import`, "arquivo sem seções", 5.096 ms > 5.000 ms); sozinho na mesma cópia: 1/1 ✓ (2 s)                                                                                                                                                                                                                                                                           |
| Vitest na cópia COM `local/` simulado (pedido 1 + catálogo)    | 875 ✓, 4 ✗, 8 pulados, 479 s — os 4 ✗ são de TEMPO nos testes de dados reais (o mesmo de 5 s acima; `timing-real` 120 s; `core-import` censo dos 6 300 s; `integration-real` SUB 248 s > 120 s — o mesmo que o verificador mediu no repositório às 17h, 143 s); às 13h27, com menos carga: 846/0                                                                                                                          |
| Distribuídos (19h20)                                           | editor no disco A 1 e editor de AGORA (3.562.887 B, 10 arquivos) A 1 — o rótulo `proposta`; player 0; portátil (16/10) A 16 em 3 (nome do autor em `COMO_USAR.txt`/`LICENSE` + o rótulo — `proposta`); **Worker do importador (741.408 B) A 0, `game-file` 0** (a assinatura não acha perfil inlinado); site sintético 0                                                                                                  |
| Estado da mudança dos perfis (`profiles-check --bytes`, 19h08) | `antes`; `local/profiles` = embutidos `{subteste: true, salve: true}`; registro gravado em `local/.cache/privacy/perfis-embutidos.json`; `git apply --check` do pedido 1 limpo (19h)                                                                                                                                                                                                                                      |
| Vazamentos plantados                                           | **50/50** + **19/19** disfarces da correção final; 0 nos 14 controles negativos                                                                                                                                                                                                                                                                                                                                           |
| Retomada (22h05): árvore EXPORTADA de novo                     | 1.385 arquivos (+7 de outras tarefas desde 19h10); classe A **394 em 84**, classe B 1.028; tabela de pendências **igual** à de 19h10 (diff vazio); 0 perfis; pedido 1: 19 mudanças, 0 falhas; Vitest `privacy` na cópia sem `local/` 109 ✓ / 0 ✗ / 4 pulados; 37 s                                                                                                                                                        |
| Retomada: estado dos perfis (22h05)                            | `antes`; `local/profiles` = embutidos (sha256 iguais); `git apply --check` do pedido 1 limpo                                                                                                                                                                                                                                                                                                                              |
| Portões da tarefa (22h10)                                      | privacy: typecheck 1/1, **4 arquivos / 113 testes**, Prettier ok; importer: typecheck ok, **26 arquivos / 461 ✓**, 8 pulados, Prettier ok, 91 s (às 19h28 o Prettier do importador saiu com erro e sem mensagem, com a máquina carregada; repetido: ok)                                                                                                                                                                   |

### Decisões (com motivo)

- **Perfis sintéticos com os nomes de macro que o motor conhece.** O importador tem tratadores e travas por NOME
  (`NAV_MACROS = passarsld/passarsldpc`, `advanceLock`), e os testes de mecanismo citam essas macros: os sintéticos as
  mantêm (classe B, pergunta 13 = "pode"), e TUDO o que é do jogo é inventado — números de slide (0 chaves por slide
  em comum, medido), faixas, tabelas, títulos, variáveis, cores, rótulos. 25 regras ficaram iguais às dos jogos e são
  só mecânica genérica sem conteúdo (lista fechada no `profiles.test.ts`: copiar uma regra com conteúdo faz o teste
  falhar).
- **A tabela por regra do `logic-rules` continua sobre os perfis REAIS** (lidos de `local/profiles`, `skipIf`), e os
  mecanismos ganharam a tabela SINTÉTICA própria: reescrever as ~90 linhas da tabela com nomes inventados
  reproduziria o mapa renomeado, sem ganho de cobertura. É um DESVIO do plano (ver Desvios, com a pergunta ao autor).
- **O pedido é um diff contextual, não um "faça assim".** Gerado das versões propostas (`local/.cache/l1/novo/`) com
  `git diff --no-index` (leitura), conferido com `git apply --check` (leitura) e aplicado NA CÓPIA pela exportação.
  O catálogo (`local/games.json`) muda JUNTO (`catalogAfterMove`): só um dos dois quebra o `vnbobo import`.
- **Sem mexer em `local/games.json` nesta rodada** (só com o pedido 1, no MESMO momento): trocar o catálogo sozinho
  QUEBRARIA os testes `*-real` de hoje, que fazem `loadBuiltinProfile(game.profile)` com o que o catálogo diz
  (`core-import`, `integration-real`, `logic-real`, `e2e/node-import`, `io-reimport` do editor — conferido no código);
  a CLI e a rota de importação do editor (I2) já resolvem caminho relativo à pasta do catálogo. O `profiles-check`
  prova a troca numa CÓPIA do catálogo, e a exportação monta o `local/` simulado com o catálogo do pedido.
- **Autor sem nome nos arquivos do L1**: "o autor" em vez do nome (o nome dele é uma `proposta` da lista).
- **O editor de AGORA entra nos distribuídos** (build de produção na hora, numa pasta temporária, pela mesma
  `editorConfig` do editor): o `packages/editor/dist` e o zip portátil desta máquina são de 16/10 e não têm o que a F7
  pôs no editor; varrer só o que está no disco provaria pouco. Não reconstruí o zip (é da U1, em verificação) nem o
  `dist` (a F5 usa nos roteiros).
- **O `local/` que os testes criam na cópia sai antes do checklist**: o portão grava caches em `local/.cache/…` da
  raiz em que roda (medido: `local/.cache/player`); ele nunca é exportado (`.gitignore`), e deixá-lo acusaria o item
  5 à toa.
- **Pendências por dono das tarefas da F7**: as pastas novas do editor (I2, A1, M1, U1, D2) respondem pelos próprios
  achados (`owners.ts`), em vez de tudo cair no arquiteto do editor.
- **Janela de 6 palavras, não 5** (correção final): medido na árvore exportada, a janela 5 acha 1 trecho verdadeiro a
  mais e 2 frases comuns de comentário (falsos que bloqueariam); a 6 com o filtro de frase acha os 2 trechos que a
  verificação achou. A 5 fica como `--janela 5` (revisão manual), e os 2 trechos de 5 palavras estão nas pendências.
- **Assinatura do perfil por VALORES, não só por ids de regra**: os ids sozinhos dão 85 % no `logic-rules.test.ts`
  (que cita toda regra) — indistinguível de uma cópia. Os valores estruturais (ids + macros + nomes + padrões +
  ações) separam: cópia ~100 %, o legítimo mais parecido 63 %; as notas (texto livre do perfil) pegam a cópia que
  trocou a estrutura. Cópia PARCIAL fica de fora (documentado).
- **Marcador da exportação no `node_modules` da cópia**: na raiz, ele iria para o 1º commit do repositório público;
  no `node_modules` (ignorado e não copiado no passo 3 do §7) ele só existe na pasta de trabalho. As cópias de
  ANTES do marcador (só as do L1, em `local/.cache/publicar-engine/`) são recusadas: apaguei a minha com o
  `removeTree` antes de exportar de novo.
- **`profiles-check` com estado**: a comparação "embutido × caminho" só faz sentido ANTES; depois, o que pode dar
  errado é perder a versão mais nova do perfil (a F5 mexe neles) — daí o passo 0 (`profiles-sync` + registro) e a
  conferência do `depois` contra o registro.

### Desvios

- O pacote `@vnbobo/privacy` (arquivos gerais) foi criado pelo L1 (S0 reduzido), sem a junção nem o lock.
- O portão GLOBAL na árvore exportada (critério d) não fechou 100 % verde: 1 teste de tempo no Edge (passa ao repetir)
  e 1 arquivo de outra tarefa sem formatação na hora da cópia — nenhum dos dois é do L1 nem do pedido 1.
- **Commit do autor no meio da tarefa** (`a89e8e8`, 18/10 19h00): levou `docs/PUBLICAR_ENGINE.md`, `THIRD_PARTY.md` e
  `packages/importer/test/fixtures/profiles/**` (versões de antes da correção final), mas NÃO `tools/privacy/**` (segue
  não rastreado). As edições da correção final no `PUBLICAR_ENGINE.md` (arquivo do L1) aparecem como modificação. No
  próximo commit: incluir `tools/privacy/**` — sem ele, o `PUBLICAR_ENGINE.md` versionado cita comandos que não
  existem no repositório.
- `synthetic.test.ts` mora em `importer/test/fixtures/profiles/` (pasta nova do L1, regra W12); o arquiteto pode
  movê-lo para `importer/test/profiles-synthetic.test.ts` (o `include` do importador já pega os dois).
- **`importer/test/logic-rules.test.ts`: a tabela por regra (os casos do SUB e do Salve) continua sobre os perfis
  REAIS** — desvio do PLANO_F7 L1 ("os testes que CARREGAM os perfis dos jogos passam a perfis SINTÉTICOS"). O
  pedido 1 só faz esses casos lerem `local/profiles` com `skipIf`; a TABELA em si (ids de regra, nomes de macro e de
  forma, números de slide reais — ex. a lista de salas sorteadas do ep2) segue no repositório público. Medido (18/10):
  ela leva 59 % dos valores estruturais do perfil do SUB e 54 % dos do Salve e 1 % das notas — abaixo do limiar do
  perfil embutido (75 %) — e só classe B nos achados (pergunta 13 = "pode"), por isso nada bloqueia. **Pergunta ao
  autor** (completa a 7, que fala de números de slide nos DOCS): o mapa por regra e os números de slide dos jogos
  podem ficar nos TESTES públicos? Se "não", pedido novo (L1 + I1): os casos do SUB/Salve saem da tabela para um
  arquivo privado (`local/profiles/logic-rules.cases.json`, lido com `skipIf`) e a tabela pública fica com o
  `generic` (os mecanismos já têm a tabela sintética do `synthetic.test.ts`).

### Pendências

> **Superadas pela W15** (seção "W15 — limpeza de privacidade", no fim): pedido 1 aplicado no G16, sites pelo G14 +
> a regra do site da W15, classe A da árvore 0, a pasta `pedidos/` fora. O texto abaixo é o registro de 18/10.

- **Pedido 1 não aplicado** (W12): os perfis dos jogos seguem em `packages/importer/src/profiles/` e no
  `BUILTIN_PROFILES` — e nos 2 commits do histórico de hoje, que por isso NUNCA é publicado (a exportação é a saída).
- **Classe A na árvore exportada**: 19 arquivos de outros donos (tabela abaixo; +2 do player desde as 13h22, que só a
  varredura nova acha) + as 3 `proposta` que só o autor aceita (perguntas 7 e 13 do PLANO_F7 §5) + os 2 trechos da
  revisão manual (`--janela 5`, minigames). Até lá, o `--release` da U1 recusa assinar (os 3 achados das partes são
  `proposta`) — é o comportamento certo (falha fechada).
- **Perfil embutido × pacote portátil**: a assinatura já está na varredura (correção final) e vale na `scanFiles` da
  U1, mas só numa máquina COM `local/` (sem ele o dicionário é vazio e só vale a regra do JSON com o id do perfil). E
  o pedido 1 (`BUILTIN_PROFILES = { generic }`) tem de entrar ANTES de o S0 levar a rota de importação
  (`editor/dev/import-route.ts`, com o `@vnbobo/importer`) para o servidor do portátil — senão o servidor carrega os
  2 perfis e o `--release` recusa assinar (falha fechada, mas sem portátil novo).
- **Sites publicados**: o nome dos originais em cada pedaço (`origin.file`, `alt`) — pedido 4 ao B1.
- **Portão GLOBAL na árvore exportada**: repetir com a árvore parada (depois de a F5 fechar e com os pedidos
  aplicados): `node tools/privacy/src/export.ts --gate` (ou `npm run publicar-engine`, pedido 3).
- **Distribuídos de verdade**: o próximo zip portátil (o 1º com o atualizador da U1) e as partes de cada versão passam
  pela varredura antes de sair (`cli.ts scan <zip>`; a U1 já chama `scanFiles` no `--release`).
- **Manual (autor)**: o 1º commit/push do repositório NOVO (checklist 5, `docs/PUBLICAR_ENGINE.md` §7).

Classe A por dono (árvore exportada de 18/10, 19h10, varredura da correção final; `node tools/privacy/src/cli.ts
pendencias` — só caminhos, tipos e contagens; `--reveal` mostra o trecho no terminal):

Arquivos cujo ÚNICO bloqueio aguarda o aceite de uma entrada da lista de permissões:

- `nome-do-autor`: 56 arquivo(s), 218 ocorrência(s)
- `frases-genericas-de-interface`: 5 arquivo(s), 7 ocorrência(s)
- `rotulos-que-sao-palavras-comuns`: 7 arquivo(s), 18 ocorrência(s)

**arquiteto do editor (L01 da F6)** — 5 arquivo(s); pedido: trocar por genérico

| Arquivo                                            | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões           |
| -------------------------------------------------- | ------------------------------------------ | ----------------------------- |
| `packages/editor/CONTRACT.md`                      | name × 31 · text × 1                       | também aguarda: nome-do-autor |
| `packages/editor/src/doc/commands/assets.ts`       | asset-id × 1                               | —                             |
| `packages/editor/test/characters-commands.test.ts` | name × 8                                   | —                             |
| `packages/editor/test/script-parse.test.ts`        | name × 2                                   | —                             |
| `packages/editor/test/verify-engine.test.ts`       | user-path × 1                              | —                             |

**arquiteto de plantão (docs)** — 4 arquivo(s); pedido: trocar por genérico ou aceitar na lista (pergunta 7)

| Arquivo                     | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões                                          |
| --------------------------- | ------------------------------------------ | ------------------------------------------------------------ |
| `docs/CONTRATO_MUDANCAS.md` | name × 28 · text × 2                       | também aguarda: nome-do-autor, frases-genericas-de-interface |
| `docs/PLANO_F2.md`          | name × 9 · text × 1                        | também aguarda: nome-do-autor                                |
| `docs/PLANO_F5.md`          | name × 13                                  | também aguarda: nome-do-autor                                |
| `docs/TESTE_COM_PESSOAS.md` | name × 14 · text × 1                       | também aguarda: nome-do-autor, frases-genericas-de-interface |

**arquiteto do formato (F6)** — 3 arquivo(s); pedido: trocar os exemplos por nomes genéricos

| Arquivo                                | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões           |
| -------------------------------------- | ------------------------------------------ | ----------------------------- |
| `docs/FORMATO.md`                      | file × 2 · name × 1                        | também aguarda: nome-do-autor |
| `packages/format/src/types/project.ts` | file × 3                                   | —                             |
| `packages/format/src/types/slide.ts`   | file × 2                                   | —                             |

**arquiteto do player (L04 da F6)** — 3 arquivo(s); pedido: trocar por genérico

| Arquivo                               | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões           |
| ------------------------------------- | ------------------------------------------ | ----------------------------- |
| `packages/player/CONTRACT.md`         | name × 5 · text × 2                        | também aguarda: nome-do-autor |
| `packages/player/test/e2e-vn.test.ts` | text × 1                                   | —                             |
| `packages/player/test/zoom.test.ts`   | text × 1                                   | —                             |

**arquiteto (@vnbobo/verify)** — 1 arquivo(s); pedido: trocar por genérico

| Arquivo                               | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões |
| ------------------------------------- | ------------------------------------------ | ------------------- |
| `packages/verify/test/checks.test.ts` | file × 1                                   | —                   |

**arquiteto de plantão** — 1 arquivo(s); pedido: trocar por genérico

| Arquivo        | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões           |
| -------------- | ------------------------------------------ | ----------------------------- |
| `CHANGELOG.md` | name × 2 · text × 1                        | também aguarda: nome-do-autor |

**arquiteto dos minigames (@vnbobo/modules)** — 1 arquivo(s); pedido: trocar por genérico (os nomes estruturais, classe B, seguem a pergunta 13)

| Arquivo                        | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões                                          |
| ------------------------------ | ------------------------------------------ | ------------------------------------------------------------ |
| `packages/modules/CONTRACT.md` | file × 2 · name × 13 · text × 2            | também aguarda: nome-do-autor, frases-genericas-de-interface |

**D1 (publicação)** — 1 arquivo(s); pedido: trocar por genérico

| Arquivo                               | Classe A que bloqueia (tipo × ocorrências) | Lista de permissões |
| ------------------------------------- | ------------------------------------------ | ------------------- |
| `packages/deploy/test/redact.test.ts` | asset-id × 1                               | —                   |

**Revisão manual (`node tools/privacy/src/cli.ts tree --janela 5`; NÃO bloqueia a varredura padrão)** — trechos de 5
palavras de falas longas, achados pela busca independente da verificação: o dono confere e troca por genérico.

| Arquivo                               | Linha                                     | Dono                                      |
| ------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| `packages/modules/src/heli/config.ts` | 2 (frase de instrução do minigame citada) | arquiteto dos minigames (@vnbobo/modules) |
| `packages/modules/CONTRACT.md`        | 1047 (fala citada com o número do slide)  | arquiteto dos minigames (@vnbobo/modules) |

### Pedidos (trecho exato)

Nenhum foi aplicado pelo L1 (W12: só arquivos novos). Cada um vem com o teste que o confere.

1. **Perfis dos jogos para `local/profiles/`** (arquiteto de plantão aplica, depois de a F5 fechar; donos dos
   testes tocados: importador — I1/L1 —, CLI — B1 —, editor — `io-reimport` —, minigames — `registry`):
   - **PASSO 0 (na hora, logo ANTES do `git apply`)** — `local/profiles/{subteste,salve}.json` são cópias de 16/10
     15:33 e a F5 mexe nos embutidos; apagá-los sem recopiar perderia trabalho:
     `node tools/privacy/src/cli.ts profiles-sync` (recopia os embutidos para `local/profiles` se diferirem e grava
     o registro dos sha256 em `local/.cache/privacy/perfis-embutidos.json`) e
     `node tools/privacy/src/cli.ts profiles-check` — tem de dizer `estado: antes`, os dois perfis iguais
     (`{"subteste":true,"salve":true}`) e `OK` (os 3 jogos byte a byte). Qualquer outra coisa: PARE.
   - `git apply tools/privacy/pedidos/L1-perfis-para-local.patch` (17 arquivos, 56 trechos; conferido com
     `git apply --check` em 18/10 19h) e apagar os 2 de `tools/privacy/pedidos/L1-perfis-para-local.apagar`
     (`packages/importer/src/profiles/{subteste,salve}.json`). O trecho central (`importer/src/profiles/index.ts`):

     ```ts
     import generic from './generic.json' with { type: 'json' };

     export const BUILTIN_PROFILES = { generic } as const;
     ```

     (saem os `import salve/subteste … with { type: 'json' }`); os testes que carregavam os perfis dos jogos passam
     aos SINTÉTICOS (`importer/test/fixtures/profiles/{serie,aventura}.json`, por `loadProfile`) ou leem
     `local/profiles` com `skipIf` (os `*-real`, o `cli/test/commands.test.ts` e o `modules/test/registry.test.ts`).

   - NO MESMO MOMENTO, `local/games.json` (privado): `"profile": "subteste"` → `"profile": "profiles/subteste.json"` e
     `"profile": "salve"` → `"profile": "profiles/salve.json"` (o JANTAR fica `"generic"`); é a função
     `catalogAfterMove` (`src/pedidos.ts`, testada).
   - Conferir DEPOIS: `node tools/privacy/src/cli.ts profiles-check` tem de dizer `estado: depois` e
     `perfis local/profiles = último embutido (registro): {"subteste":true,"salve":true}` (compara com o registro do
     passo 0 — não é mais a comparação vazia de antes: com o catálogo trocado os dois lados liam `local/profiles`) e o
     `--no-write` ok nos 3; `estado: misto` (só metade aplicada) FALHA e diz o que falta. Depois:
     `npm run gate -- importer`, `npx vitest run --project modules --project cli`,
     `npx vitest run --project editor test/io-reimport.test.ts` e `npm run vnbobo -- import subteste --no-write`.
     Sem `local/`: os mesmos projetos pulam só os `*-real`.
   - Depois de aplicado: o `synthetic.test.ts` pode ir para `importer/test/profiles-synthetic.test.ts` (opcional) e
     a pasta `local/.cache/l1/novo/` pode ser apagada.
2. **S0 (arquiteto da F7) — junção e lock do `@vnbobo/privacy`** (como o `@vnbobo/deploy`): junção
   `node_modules/@vnbobo/privacy` → `tools/privacy` e, no `package-lock.json`:

   ```json
   "node_modules/@vnbobo/privacy": { "resolved": "tools/privacy", "link": true },
   "tools/privacy": {
     "name": "@vnbobo/privacy",
     "version": "0.0.0",
     "license": "MIT",
     "dependencies": { "@vnbobo/cli": "*", "fflate": "0.8.3" },
     "devDependencies": { "vite": "8.3.4", "vitest": "5.0.3" }
   },
   ```

   (é o que o código importa: `@vnbobo/cli` em `profiles-move.ts`/`distributed.ts`, `vite` em `distributed.ts`,
   `fflate` em `sources.ts`/testes, `vitest` nos testes; corrigido em 18/10 19h — a versão anterior deste pedido
   declarava `@vnbobo/format`/`@vnbobo/importer`, que o código não usa.)

   Conferir: `npm ls --workspaces` sem erro e `node -e "import('@vnbobo/privacy').then(m => console.log(typeof m.scanFiles))"`
   → `function`. Com isso o `release.ts` da U1 acha o L1 pelo nome (pedido 4 da U1: `"@vnbobo/privacy": "*"` nas
   `devDependencies` do editor).

3. **S0 — `package.json` da raiz** (PLANO_F7 §7): `"publicar-engine": "node tools/privacy/src/export.ts --gate"` em
   `scripts`. Conferir: `npm run publicar-engine` grava `local/.cache/publicar-engine/<data>/export.json`.
4. **B1 (site publicado)**: além de tirar o `import` do `project.json` publicado (já planejado), tirar o `origin` dos
   SLIDES publicados (ou só `origin.file`) no replacer do `cli/src/commands/build.ts` (hoje ele tira o dos objetos e o
   `origin.raw` dos slides) e não publicar `alt` que é nome de arquivo de mídia. Medido nos sites de 18/10: cada pedaço
   de seção leva o nome do ORIGINAL (`"origin":{"file"…}` 50× por pedaço no JANTAR; 1.087 `alt` terminados em
   extensão de imagem). Conferir: `node tools/privacy/src/cli.ts sites` → classe A `file` 0 nos 3 sites.
5. **Donos da tabela de pendências** (abaixo): trocar o trecho por um genérico (`--reveal` mostra qual é, só no
   terminal) ou pedir a entrada na lista de permissões com motivo.
6. **Autor**: aceitar (`"accepted": "autor"`) ou recusar as 3 entradas `proposta` de `tools/privacy/allowlist.json`
   (`nome-do-autor`, `frases-genericas-de-interface`, `rotulos-que-sao-palavras-comuns`) e responder as perguntas 7
   e 13 do PLANO_F7 §5. É isso que destrava o `--release` da U1 (os 3 achados das partes são `nome-do-autor` e
   `rotulos-que-sao-palavras-comuns`).
7. ~~**Quem criou o `nul` na raiz**: apagar~~ — **resolvido**: em 18/10 às 19h o `nul` não existe mais (a exportação
   o deixava de fora de qualquer jeito; a regra continua no `EXPORT_EXCLUDE`).

#### Respostas do arquiteto da F7 (W14, 19/10/2026 — `docs/CONTRATO_MUDANCAS.md`, "W14 — ganchos da F7")

1. **ADIADO para o fechamento da W13** (G16 do `docs/PLANO_F7.md` §2.2): o patch mexe em testes de 4 pacotes
   (importador, CLI, editor, minigames) enquanto os portões da W13 rodam, e o PASSO 0 (`profiles-sync` →
   `profiles-check`) tem de ser feito NA HORA do `git apply`. Nada foi aplicado (nem o `local/games.json`).
2. **APLICADO**: a junção `node_modules/@vnbobo/privacy` → `tools/privacy` (por `npm install --offline`; as entradas do
   lock já existiam iguais ao pedido); `npm ls --workspaces` sem erro; `import('@vnbobo/privacy')` → `scanFiles` é
   `function`. O editor tem `"@vnbobo/privacy": "*"` nas `devDependencies` (pedido 4 da U1).
3. **APLICADO**: `"publicar-engine": "node tools/privacy/src/export.ts --gate"` no `package.json` da raiz. NÃO rodado
   na W14 (o `--gate` roda o portão GLOBAL numa cópia — a máquina está com os portões da W13).
4. **ADIADO** (G14): o `cli/src/commands/build.ts` está dividido com a L04-A (ativa). **3ª passada da W14 (19/10)**: a
   metade "origem dos slides" já está FEITA pelo B1 (`PUBLISH_CONFIG.slideOrigin: false`); a do `alt` que é nome de
   arquivo de mídia tem agora o trecho EXATO no `docs/PLANO_F7.md` §2.2 (trecho F: `PUBLISH_CONFIG.altFileName` + o
   `publishReplacer` + os objetos dos layouts no `publishedProject`; compila e faz o que diz —
   `local/.cache/w14/snippet-check/`).
5. Dos donos de cada linha (sem mudança na W14).
6. **PERGUNTA ao Erick** (registrada no PLANO_F7 §2.2): só o autor aceita as entradas `proposta`; nenhum agente aceita
   por ele.

## W15 — limpeza de privacidade (fechamento da F7, 22/10/2026)

Dono da LIMPEZA DE PRIVACIDADE (L1, checklist da engine pública) no fechamento da F7, com licença para editar qualquer
arquivo do repositório SÓ para isto (as outras tarefas da W15 tinham terminado). **Nenhuma entrada nova na lista de
permissões** — todo conteúdo real saiu do código. Os valores trocados aparecem aqui só pelo ID (HMAC com o sal de
`local/privacy/salt`) do relatório; `--reveal` só no terminal. Evidência (privada): `local/.cache/w15/PRIV/`.

### Feito

1. **Classe A da árvore exportável: 39 ocorrências em 21 arquivos → 0.** Cada conteúdo REAL dos jogos virou um
   exemplo INVENTADO com o mesmo papel (o teste continua testando a mesma coisa); cada candidato foi conferido contra
   o dicionário REAL antes de ser escrito (casador em memória, saída só no terminal):

   | Arquivo(s)                                                                                      | Era (tipo · ID × ocorrências)                                                 | Virou                                                                                                                                                    |
   | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
   | `CHANGELOG.md`, `docs/CONTRATO_MUDANCAS.md`, `docs/PLANO_F2.md`, `packages/modules/CONTRACT.md` | text `cadcf85779ef` × 4 (frase de um slide citada)                            | "a senha errada (PC do ep3)"                                                                                                                             |
   | `docs/PLANO_F5.md`, `docs/TESTE_COM_PESSOAS.md`, `packages/editor/CONTRACT.md`                  | name `1a5eaa6b681b` × 6 (personagem na tarefa do teste com pessoas)           | "um personagem" / "o personagem"                                                                                                                         |
   | `packages/editor/test/script-parse.test.ts`                                                     | name `1a5eaa6b681b` × 2 (a mesma palavra, item de uma lista)                  | "arroz"                                                                                                                                                  |
   | `packages/editor/test/characters-commands.test.ts`                                              | name `3f28b53c372f` × 8 (falante real)                                        | "Teodoro" (e o id `teodoro`)                                                                                                                             |
   | `packages/editor/CONTRACT.md`                                                                   | text `307c5a47372e` × 1 (título de bloco = uma fala citada)                   | "a 1ª fala na ordem, com o falante"                                                                                                                      |
   | `packages/player/CONTRACT.md`                                                                   | text `4960e5d4a6be` × 2 (título de batalha de um patch)                       | "o título com o nome do lugar"                                                                                                                           |
   | `packages/player/test/{e2e-vn,zoom}.test.ts`                                                    | text `21dd355b9341` × 2 (descrição de uma carta)                              | descrições inventadas com o MESMO número de caracteres (56 e 53: o encaixe não muda)                                                                     |
   | `docs/FORMATO.md`, `packages/cli/CONTRACT.md`                                                   | file `d22a5bf80733` × 1 e `120ba2138073` × 2 (o `.pptm` original e o radical) | `Meu Jogo(1).pptm` / "Meu Jogo(1)"                                                                                                                       |
   | `packages/editor/e2e/L05-data.ts`, `packages/editor/test/data-commands.test.ts`                 | file `495961412f28` × 3 (item com o nome da imagem dele)                      | "Açaí gelado" (os acentos digitados continuam)                                                                                                           |
   | `packages/editor/test/data-model.test.ts`                                                       | file `8de09c920d29` × 2                                                       | "Lanterna, azul" (a vírgula entre aspas do CSV continua)                                                                                                 |
   | `packages/modules/CONTRACT.md`                                                                  | file `9dcb9abdb0c7` × 2 (faixa de música)                                     | "a música de batalha"                                                                                                                                    |
   | `packages/verify/test/checks.test.ts`                                                           | file `f21887066020` × 1 (`.mp3` da `Data/`)                                   | `Musicas/Trilha7.mp3`                                                                                                                                    |
   | `packages/deploy/test/redact.test.ts`, `packages/editor/src/doc/commands/assets.ts`             | asset-id `fef26318f89f` e `8f07c34a04bc` (AssetIds reais)                     | hex inventados (fora do dicionário)                                                                                                                      |
   | `packages/editor/test/verify-engine.test.ts`                                                    | user-path `C:\Users\<nome>` × 1 (vazamento PLANTADO com um nome)              | `C:\Users\fulano\…` — o marcador de exemplo que a regra fixa já ignora; o verificador da engine continua acusando (a regra dele vale para qualquer nome) |

2. **Revisão manual além do bloqueio** (o padrão não bloqueia, mas era conteúdo real):
   - `--janela 5`: os 2 trechos verdadeiros que a L1 deixou aos donos (`packages/modules/src/heli/config.ts` linha 2
     e `packages/modules/CONTRACT.md` linha 1047) viraram descrição genérica; os 4 que sobram (4 arquivos) são frases
     feitas de interface/comentário — falsos, como medido em 18/10.
   - **Radicais de UMA palavra da mídia da `Data/`** (o dicionário os pula de propósito: casariam palavras comuns):
     86 com ≥ 4 letras fora das palavras comuns, 24 aparecem na árvore — 18 são palavras comuns (tipos de carta,
     "normal", "terminal"…) e **6 eram nomes reais**: 3 faixas de música (exemplos do `docs/FORMATO.md`, de
     `format/src/types/{common,save}.ts`, do `docs/PLANO_F0.md`, de uma linha do `docs/CONTRATO_MUDANCAS.md` e dos
     testes do runtime e do editor), 1 zona de música do ep1 (`editor/CONTRACT.md`, `runtime/CONTRACT.md`) e 2 itens
     de tabela nos testes do editor → `TemaDoMenu`, `FimDeJogo`, "a faixa final", "uma zona de música", `Figurinha`,
     `Corda`. Mais 1 faixa citada no `modules/CONTRACT.md` ao lado de um achado → "a faixa do mapa do ep2". Depois:
     18 de 18 restantes são palavras comuns. A busca virou comando para repetir: `node tools/privacy/src/cli.ts
radicais [--reveal]` (`src/review.ts`: `oneWordStems`, `findStems` — mesmas fronteiras de palavra da varredura;
     não grava nada, não bloqueia; sem `--reveal` mostra só número e arquivos; 2 testes em `test/tools.test.ts`).
3. **Sites dos jogos: classe A `file` 0 nos 3** (`node tools/privacy/src/cli.ts sites`, sem rebuild: o `local/dist` é
   o da linha de base do G14). Os 80 que sobravam do G14 (Salve 6, SUB 74) NÃO eram nomes de arquivo: o título do
   episódio na tela (= o `.pptm` sem a extensão), cartas/itens com o nome da imagem deles, ids de faixa, uma descrição
   de imagem copiada da web que diz "PNG". A regra do SITE (`SITE_SCAN` em `config.ts`: os tipos de antes +
   `fileNamesOnly`) conta só o NOME DE ARQUIVO escrito como nome de arquivo: a entrada tem a extensão
   (`DictEntry.fileExt`) e, no texto, a extensão vem logo depois de um ponto (`WordStream.dots` → `Match.fileName`); o
   resto fica contado à parte (`ScanResult.fileStems`), sem bloquear. Numa linha minificada com as duas formas, o
   casamento conta como nome (o `dedupe` promove). Na árvore da engine nada muda (as palavras de um nome de arquivo
   bloqueiam com ou sem o ponto). 3 casos novos em `test/planted.test.ts` ("site PUBLICADO de um jogo"):
   título/faixa/descrição não bloqueiam e ficam contados; o `.pptm`, a mídia da `Data/` e a linha minificada mista
   bloqueiam; fora do site as palavras sem o ponto continuam bloqueando. `api.ts`: `fileNamesOnly` no
   `scanFiles`/`scanPath` (quem publica um site passa `SITE_SCAN`).
4. **`tools/privacy/pedidos/` saiu do repositório** (obsoleta com o G16: o patch já foi aplicado). Ela não era
   versionada e o diff carrega linhas dos perfis dos jogos: foi MOVIDA para
   `local/.cache/w15/PRIV/pedidos-L1-obsoleto/` (privado) em vez de apagada — o autor apaga quando quiser. A
   exportação funciona sem ela (Medido); o aplicador de pedidos continua para um pedido NOVO, e `cli.ts pedidos-diff`
   passou a exigir o nome (o padrão era o do L1).
5. **`--reveal`**: `!` marca o que bloqueia e `--reveal --so-bloqueio` mostra só esses (`RevealItem.blocking`).

### Medido (22/10/2026, 00h30–02h; só esta tarefa rodando)

| O quê                                                               | Antes (00h30)                                                                                      | Depois                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Árvore exportável (`tree`, 1.687 arquivos)                          | classe A **39 em 21 arquivos** (name 16, file 11, text 9, asset-id 2, user-path 1); classe B 1.121 | classe A **0**; classe B **1.114** (1.688 arquivos: + o `review.ts`)                                                                                                                                                                                                                                                           |
| Classe B por tipo (pergunta 13 = "pode": só relata)                 | profile-name 408 em 75 arquivos (41 entradas), vba-name 712 em 180 (94), table-name 1              | profile-name 401 em 72 arquivos (39 entradas), vba-name 712 em 180 (94), table-name 1 — os 7 a menos saíram com os exemplos trocados                                                                                                                                                                                           |
| Revisão manual `--janela 5`                                         | 7 em 6 arquivos (2 verdadeiros)                                                                    | 4 em 4 arquivos, todos frases feitas (falsos)                                                                                                                                                                                                                                                                                  |
| Sites (`sites`, `local/dist`)                                       | classe A `file`: JANTAR 0, Salve 6, SUB 74                                                         | **JANTAR 0, Salve 0, SUB 0**; fora da forma `nome.ext` (contados, não bloqueiam): Salve 6 em 3 arquivos, SUB 89 em 30                                                                                                                                                                                                          |
| Distribuídos (`dist`)                                               | —                                                                                                  | classe A **0** em todos: editor no disco (16/10) B 67; player (21/10) B 22; editor de AGORA (5.633.952 B, 36 arquivos) B 152; portátil (16/10, 534 arquivos) B 113; Worker do importador (757.503 B) B 69; site sintético B 24                                                                                                 |
| Exportação (`export.ts --projetos privacy`, sem a pasta `pedidos/`) | —                                                                                                  | 1.687 arquivos copiados (01h; de novo no fim, 01h35: **1.688**), 0 excluídos, 0 pedidos, **676 junções**; classe A **0**, classe B 1.114; Vitest `privacy` na cópia SEM `local/` **112 ✓ / 0 ✗ / 4 pulados** (no fim: **114 ✓** / 0 ✗ / 4 pulados); checklist 1–4, 6, 7, 9 **ok**, 5 manual, 8 não medido (sem `--gate`); 94 s |
| Radicais de uma palavra (`radicais`)                                | 86 da mídia; 24 na árvore (6 nomes reais)                                                          | 86; **18 na árvore, todos palavras comuns**                                                                                                                                                                                                                                                                                    |
| Testes da varredura                                                 | 113                                                                                                | **118** (+3 do site, +2 da revisão dos radicais)                                                                                                                                                                                                                                                                               |

Portões (logs em `local/.cache/w15/PRIV/gate-*.log`): `privacy` **OK** (typecheck, 4 arquivos / **118 testes**, Prettier de `tools/privacy` e `docs/PUBLICAR_ENGINE.md` ok); `format` **OK** (18 / 464); `verify` **OK** (16 / 241 + 2 pulados); `deploy` **OK** (20 / 216 + 2 todo); `modules` **OK** (25 / 308); `runtime` + `runtime-e2e` **OK** (26 + 1 pulado / 382 + 5 pulados); `player` + `player-e2e` no Edge **OK** (34 + 1 pulado / 223 + 6 pulados, 475 s); `editor` **OK** (typecheck, 212 / 2.473, Prettier dos 8 caminhos ok, 622 s); `cli`: typecheck e 17 / 201 **verdes**, o passo do Prettier acusa SÓ o `cli/CONTRACT.md` (fora do estilo desde o HEAD: 78 linhas no HEAD e agora — o Prettier renumeraria listas de respostas e mexeria em código inline; Desvios). Em sequência, um por vez (22/10, 00h56–01h22). Roteiro `e2e/L05-data.ts` no Edge (`--skip-sub`, 2 rodadas): o passo trocado ((f) acentos digitados + Esc) **ok** nas duas; 1 item fora nas duas, ANTERIOR e independente desta tarefa — (c) CPU por quadro rolando a tabela de 1.000 linhas p95 16,2 / 17,9 ms (≤ 16; o laço de controle 1,2 ms), medido ANTES do passo trocado; a W13 onda 1 já registrou 17,2 ms. Originais: 147 arquivos com sha256 + data de modificação IGUAIS ao registro do fim da T1 (21/10) — nada desta tarefa os tocou.

### Decisões (com motivo)

- **Trocar, não permitir**: nenhuma entrada nova na lista. O `C:\Users\<nome>` do teste do verificador é um vazamento
  PLANTADO (caso "regra" óbvio), mas o marcador `fulano` (que a regra fixa já ignora e o verificador da engine continua
  acusando) resolve sem lista — o teste continua provando a mesma coisa.
- **A regra do site é a forma `nome.ext`, não a lista de permissões**: o G14 deixou as duas saídas (regra ou entradas
  aceitas pelo autor). Os 80 achados eram ~30 termos de CONTEÚDO (o jogo publicado é o conteúdo); aceitar um a um
  pediria ~30 entradas privadas e o aceite do autor a cada jogo novo. O que o site não pode levar é o NOME DE ARQUIVO
  (o original, a mídia da `Data/`) — e esse continua bloqueando, inclusive misturado com o texto na mesma linha.
- **Descrições de carta do mesmo tamanho** nos testes do player (encaixe/zoom do texto) e **"Açaí gelado"** no L05
  (o teste é de acentos digitados).
- **Radicais de uma palavra: revisão manual, não regra nova**: o dicionário os pula de propósito (18 de 24 eram
  palavras comuns); os 6 reais foram trocados à mão.
- **Mover a pasta `pedidos/`, não apagar**: era não versionada (apagar seria perder o arquivo de vez); em `local/`
  ela é privada e nunca é exportada.
- **Os `.md` fora do estilo do Prettier desde o HEAD não foram reformatados** (o `npm run lint` não olha `.md`): o
  Prettier renumera as listas de pedidos/respostas — mudaria o sentido. As minhas linhas não aumentam o desvio (a
  linha da tabela do `player/CONTRACT.md` foi alinhada como o Prettier quer).
- **O site publicado não muda nesta tarefa** (sem rebuild): a `origin` das faixas/tabelas/variáveis no `project.json`
  publicado fica como pedido (abaixo) — os 3 sites seguem iguais à linha de base que a T1 conferiu.

### Desvios

- Prettier: os `.md` tocados que já estavam fora do estilo no HEAD (`docs/{CONTRATO_MUDANCAS,FORMATO,PLANO_F0,
PLANO_F2,PLANO_F5,TESTE_COM_PESSOAS}.md`, `packages/{cli,editor,modules,player,runtime}/CONTRACT.md`) ficaram fora
  dos `--paths` dos portões (como na T1), menos o da CLI, cujo portão só tem ele (o passo do Prettier acusa o desvio de
  antes). Linhas que o Prettier mudaria: as mesmas do HEAD, ou com a diferença vinda das tarefas da W15 de antes desta.

### Pendências e pedidos

- **Pedido (dono da CLI — B1/T1), opcional**: o `project.json` publicado leva a `origin` de importação das faixas
  (`"Data/Musicas/<faixa>"`), das tabelas e das variáveis (`Data/<tabela>.lab#<campo>`, `TextBox1.Text`). O player não
  lê; o id da faixa já é o mesmo nome (nada novo), mas a estrutura da `Data/` do original vai junto. Trecho no
  `publishedProject` (`cli/src/commands/build.ts`, junto do `delete p.import`):
  `for (const t of p.tracks) delete t.origin; for (const t of p.tables) delete t.origin; for (const v of p.variables) delete v.origin;`
  (atrás de um `PUBLISH_CONFIG` se quiser). Muda o `project.json` dos 3 sites (nova linha de base em `local/dist` e o
  P04/`build-f5` comparando de novo) — por isso fica com o dono. Conferir: `cli.ts sites` (continua 0) e nenhum
  `"origin":"Data/` nos `game/project.json` de `local/dist`.
- **Portão GLOBAL na árvore exportada** (checklist 8): `npm run publicar-engine` (= `export.ts --gate`) com a máquina
  livre — do arquiteto de plantão/AC1.
- **Distribuídos de verdade**: o próximo zip portátil (o de 16/10 não tem a F7) passa pelo `cli.ts scan <zip>`.
- **Manual (autor)**: o 1º commit/push do repositório NOVO (`docs/PUBLICAR_ENGINE.md` §7).

## W15 — correção final da AC1 (achados de privacidade da revisão; 22/10/2026)

Registro na tabela "W15 — AC1: correção final" do `docs/CONTRATO_MUDANCAS.md`.

- NOVO `src/notices.ts` — AVISOS DE LICENÇA do que o VNbobo distribui, lidos do `node_modules` no build: `noticesPlugin`
  (Vite; os Workers pelo `worker.plugins`) grava `LICENSES.txt` (player → raiz de todo site) e `THIRD_PARTY.txt`
  (editor); `collectModulesPlugin` + `packageNotices` + `renderNotices` montam os do pacote portátil
  (`packages/editor/launcher/package.ts`). Arquivos de licença (`LICENSE*`, `LICENCE*`, `COPYING*`, `NOTICE*`,
  `COPYRIGHT*`) e, quando cita terceiros/LGPL, a seção de licença do README (a tabela da libvips); textos iguais a menos
  da 1ª linha com o nome do pacote (os `@fluentui/*`) saem UMA vez. Determinístico, sem data. Fora do barril (o barril
  carrega o dicionário de `local/`): importado por caminho relativo — pedido ao arquiteto.
- `src/sources.ts` (`isThirdParty`): os avisos gerados (`LICENSES.txt`, `THIRD_PARTY.txt`), o `node/LICENSE` do
  portátil e `launcher/licenses/*.txt` contam como TERCEIROS (copyright e e-mail de autores de pacotes).
- `src/distributed.ts` (`distributedStamps`, `staleStamps`, `stampLabel`) + `src/export.ts` + `src/checklist.ts`: o item 9
  do `npm run publicar-engine` só reaproveita o relatório de distribuídos do dia se NENHUM alvo do disco (builds do
  editor/player, o zip portátil) mudou depois dele — senão varre de novo e grava o relatório; o item leva o sha256 e a
  data de cada alvo (`distributedNote`).
- `src/third-party.ts` → `THIRD_PARTY.md` regerado: onde está cada aviso no pacote e nos sites.
- Testes: NOVOS `test/notices.test.ts` (7) e `test/distributed-w15.test.ts` (1).

## W16 — A: a engine pública pronta para quando o Erick quiser publicar (dono da exportação; 22/10/2026)

Pendência da F7 (AC1 → dono da exportação, "Pedidos da W15 — AC1"): o item 8 do `npm run publicar-engine` (portão
GLOBAL na CÓPIA exportada) ficava vermelho só na cópia — 6 testes da CLI — e verde no repositório. Registro na seção
"W16" do `docs/CONTRATO_MUDANCAS.md`. Evidência (privada): `local/.cache/w16/A/`.

### Causa (medida)

A cópia montava o `node_modules` por JUNÇÕES: cada pacote de terceiros era uma junção para o pacote do `node_modules`
do REPOSITÓRIO, e o `realpath` de todo arquivo dele saía da cópia. O empacotador de scripts da CLI
(`packages/cli/src/scripts.ts`) confina o kit dos minigames à engine: `engineDirs()` = o `realpath` de
`<raiz>/packages` e de `<raiz>/node_modules` — na cópia, as pastas DELA — e o plugin `vnbobo:kit-so-engine` recusa o
que resolve fora. O Vite/rolldown resolve links para o caminho real, então o `fflate` (importado por
`runtime/src/core/save.ts`, que o kit puxa) virava `<repositório>/node_modules/fflate/esm/browser.js` → "o kit importou
"fflate", que não é da engine" → `Build failed` em todo script com `vnbobo/kit`. Sonda (`local/.cache/w16/A/probe-kit.mjs`,
o mesmo build do kit com um registro de cada resolução): no repositório tudo "ok"; na cópia de junções, só o `fflate`
FORA. Os 6 vermelhos: `bundle-security` 4, `build-scripts` 1 (o Heli com o kit), a suíte `build-scripts-play-edge`
(não carregou: o mesmo erro no `beforeAll`) e o `build-scripts-edge` (a prévia da CLI no Vite de desenvolvimento; verde
com a montagem nova — ver Medido). Na cópia de junções de 22/10 (09h26) o caso do Heli continua falhando hoje (1 ✗); na
cópia nova passa. Nada a mudar no teste nem na CLI: num clone de verdade (`npm ci`) o `node_modules` é REAL e a regra
da CLI está certa.

### Feito

- `src/export.ts` — `mountNodeModules`: o `node_modules` da cópia como o de um `npm ci`, sem instalar nem baixar
  nada: os TERCEIROS viram pastas REAIS cujos arquivos são LINKS FÍSICOS dos do repositório (nenhum byte copiado; o
  `realpath` fica dentro da cópia; outro volume/limite de links → cópia do arquivo, contada), `@vnbobo/*` → junção para
  os pacotes EXPORTADOS (como o npm faz com os workspaces), os `node_modules` aninhados dos pacotes idem, caches do
  Vite fora. Retorno com contagens (`NodeModulesMount`: pacotes, links, cópias, junções, tempo).
  `thirdPartyOutside(out)`: terceiro com `realpath` fora da cópia (deveria ser nenhum) → aviso, saída ≠ 0 e "não
  pronta".
- **Reuso do espelho** (`nodeModulesStamp`, `recordMirror`, `takeMirror`): o espelho COMPLETO com o mesmo carimbo (o
  sha256 do lockfile escondido do npm, `node_modules/.package-lock.json`) — na mesma saída, noutra exportação de
  `local/.cache/publicar-engine/` ou numa pasta em trânsito que sobrou de uma exportação interrompida — é MOVIDO
  (renomear) para a exportação nova; a de onde saiu fica com o marcador (reconhecível, sem espelho). Só existe UM
  espelho por vez (o de 82 mil links não se acumula a cada dia). `--sem-reuso` monta do zero. **Conserto (19h30):** o
  registro somava os `node_modules` ANINHADOS dos pacotes (`packages/editor/node_modules`, montados de novo a cada
  exportação) e, no reuso, somava de novo — medido: 660 pacotes/81.842 links na montagem, 661/81.850 no 1º reuso.
  Agora o marcador registra SÓ a raiz (`MirrorRecord.scope: 'raiz'`, `NodeModulesMount.rootMirror`) e o total = raiz +
  aninhados de agora; registro sem `scope` (os da W16 antes do conserto) não é reaproveitado (monta do zero).
- `runGate` apaga os `gate-*.log` velhos da pasta de logs antes de rodar (a repetição de uma exportação anterior não
  fica ao lado de uma rodada que não precisou dela).
- **A árvore de trabalho é VIVA** (`treeDrift`, `driftLabel`, `ExportResult.snapshot`/`copyStartedAt`): a cópia
  guarda a data e o tamanho de cada arquivo ANTES de copiá-lo; no fim, o que mudou, apareceu ou sumiu no repositório
  depois do retrato vai para o terminal ("ATENÇÃO: o repositório mudou DURANTE a exportação…"), para o `export.json`
  (`drift`) e para o veredito como NOTA (não bloqueia: o resultado vale para a cópia, que é o que se publica; com o
  portão vermelho, a nota diz que a falha pode ser só a edição em andamento de outra tarefa). Medido na run3 (19h24):
  a cópia pegou `packages/editor/e2e/F7-D2-lib.ts` da tarefa B no meio da edição (ela o formatou às 19h25) e o `lint`
  da cópia ficou vermelho — no repositório, verde.
- `removeTree`: o tipo vem da listagem (`Dirent`, sem um `lstat` por arquivo) e uma JUNÇÃO passada como raiz é só
  desfeita (antes, a varredura descia nela).
- **Portão na cópia** (`runGate`): quando o `npm test` falha em até `GATE_RETRY_MAX_FILES` (10) arquivos, SÓ esses
  rodam de novo, uma vez e **cada um sozinho** (`parseVitestFailures` + `retryOneByOne`: um `vitest` por arquivo,
  com o projeto dele, um depois do outro; o log junta as saídas com um cabeçalho por arquivo, as contagens somam);
  o passo vale pela repetição, a 1ª rodada fica registrada (`firstCode`, `retry`) e o item 8 LISTA os arquivos
  repetidos. Uma falha de verdade (como a do `fflate`) falha de novo. Motivo: ~430 arquivos com o Edge numa máquina
  disputada — os intermitentes de TEMPO já conhecidos (a transição de 100 ms amostrada como corte no `fidelity-e2e`, o
  Desfazer do Painel de Seleção, o áudio do `player-e2e`) passavam sozinhos na mesma cópia (medido em 18/10 e hoje).
  Até a run3 (21h) os arquivos repetidos rodavam JUNTOS num `vitest` só: o `f6-close` (varredura de texto, < 1 s
  sozinho) estourou os 5 s de novo disputando a CPU com o `integration-real` (importa o SUB inteiro).
- **A máquina sem recursos não é falha de teste — e não vira verde falso** (retomada, 16h): a 1ª rodada inteira com a
  montagem nova (10h40–10h56, `local/.cache/w16/A/run1.log`) deu vermelho por causa ALHEIA à cópia: código
  `3221225794` = **0xC0000142** (`STATUS_DLL_INIT_FAILED`: o Windows criou o processo e não conseguiu iniciá-lo —
  memória/heap de desktop esgotados com 4 tarefas na máquina). Os workers do Vitest morreram "during starting state"
  (**426 erros não tratados; só 22 de ~430 arquivos rodaram**), os 3 da CLI que "falharam" morreram ao lançar o
  `node`/`vite` deles, e o `npm run lint` seguinte morreu em 35 ms. Pior: a repetição por arquivo (3 ≤ 10) teria
  aceitado um VERDE FALSO se os 3 passassem sozinhos — a contagem da rodada mentia. Agora: `isStarved(code, saída)`
  (0xC0000142 no código do comando ou de um filho/worker, com ou sem sinal; `spawn` EAGAIN/ENOMEM) → o passo roda de
  novo INTEIRO depois de `GATE_STARVED_WAIT_MS` (60 s), até `GATE_STARVED_RETRIES` (2) vezes, com o log de cada rodada
  perdida ao lado (`gate-<passo>-sem-recursos-N.log`) e registrada no passo (`starved`); `parseVitestErrors`: rodada
  com erros NÃO tratados do Vitest = INCOMPLETA → nunca a repetição por arquivo (vermelho). O item 8 diz as rodadas
  perdidas e os erros não tratados (`gateSummary`, `codeLabel`: "3221225794 = 0xC0000142: a máquina não iniciou
  processos"). `runGate(…, opts)` aceita `GateOptions` (os testes encurtam a espera).
- **`--com-local` com `--gate`**: o `npm test` INTEIRO roda de novo com o `local/` simulado (`mountLocalOverlay`) —
  `gateWithLocal`; o item 8 do checklist mostra as duas rodadas e só fica ok com as duas verdes. Sem `--gate`, o de
  antes (os projetos pedidos, padrão o importador).
- **Veredito e relatório para ler** (`exportVerdict`, `renderExportReport`): o `export.json` ganha `verdict`
  ("pronta"/"não pronta", o porquê e os passos do autor), `timing` (por fase) e `startedAt`; `relatorio.md` ao lado
  (privado, em `local/.cache`) com o veredito, o checklist, os tempos e — quando pronta — o que o Erick faz: copiar a
  cópia SEM `node_modules` para uma pasta NOVA (`robocopy … /E /XD node_modules`), `git init -b main`, 1 commit com o
  e-mail noreply, repositório NOVO e VAZIO no GitHub, o push dele. O terminal mostra o mesmo no fim.
- `src/checklist.ts`: `GateRun.retry`/`firstCode`/`starved` (`StarvedRun`), `VitestCounts.errors`, `gateWithLocal`,
  `gateSummary`, `codeLabel`; título do item 8 com a montagem nova (e "de novo, o npm test COM o local/ simulado"
  quando essa rodada houve).
- `package.json` (só a descrição). Testes: `test/tools.test.ts` (a montagem: pasta real, mesmo arquivo — `ino`/`nlink`
  —, `realpath` e `import.meta.resolve` DENTRO da cópia, arquivo novo não vaza para o repositório, apagar solta os
  links; junção para o repositório acusada; `removeTree` numa junção) e NOVO `test/export-gate.test.ts` (falhas do
  Vitest; a repetição com `npm test`/`vitest` de mentira — verde sozinho, falha de novo, acima do limite sem
  repetição; item 8 com as duas rodadas; veredito e relatório; reuso do espelho de outro dia, da mesma pasta e em
  trânsito; a máquina sem recursos — `isStarved`/`parseVitestErrors`/`codeLabel`, a rodada perdida refeita inteira e
  verde, a máquina que continua sem recursos fica vermelha sem repetição por arquivo, erros não tratados sem falta de
  recursos = incompleta e vermelha; o `node_modules` aninhado contado UMA vez no reuso e o registro que não cresce; o
  registro antigo sem `scope` não reaproveitado; os logs velhos do portão apagados; o repositório que muda durante a
  exportação — mudou por tamanho e só pela data, novo, apagado, `local/` fora — e a nota do veredito, verde e vermelho;
  o título do item 8 com e sem a rodada COM `local/`).

### Medido (22/10 10h – 23/10 03h20; a máquina dividida com as tarefas B, C e D e, à noite, com um lote de outro projeto)

**Resultado: run6 (23/10, 02h40–03h20, máquina livre) — `ENGINE PÚBLICA: PRONTA`, checklist 1–4 e 6–9 ok, 5 manual,
saída 0, 40 min 25 s.** Sem `local/`: typecheck 29 s, `npm test` 989 s (5.714 ✓, 0 ✗, 344 pulados — dados reais), lint
76 s; COM `local/`: `npm test` 1.293 s (6.069 ✓, 0 ✗, 21 pulados); nenhuma repetição; nada mudou no repositório durante
a rodada (`drift` vazio); 0 processos de fora nas 47 amostras (`local/.cache/w16/A/probe/run6-load.log`). O relatório
(`local/.cache/publicar-engine/2026-10-23/relatorio.md`) lista os 4 passos do Erick.

Exportações com `npm run publicar-engine -- --com-local` (= `--gate --com-local`), sempre numa cópia NOVA em
`local/.cache/publicar-engine/<data UTC>/vnbobo` (o repositório não muda; nada de rede). Logs: `local/.cache/w16/A/run*.log`.

| Rodada       | Montagem do `node_modules`                                 | Sem `local/` (typecheck · test · lint)                                                                                                                                  | COM `local/` (`npm test`)                                                                                                                                                                                                                       | Total   | Veredito                                          |
| ------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------- |
| run1 (10h40) | links físicos do zero                                      | **perdida**: 0xC0000142 (426 erros não tratados, 22 de ~430 arquivos rodaram; lint morreu em 35 ms)                                                                     | —                                                                                                                                                                                                                                               | —       | (rodada sem valor: deu o conserto 2)              |
| run2 (16h05) | do zero: 660 pacotes / 81.842 links em 232 s               | 87 s · 2.145 s, 4 arq. → repetição 2 ✗ (`assets/build` 5 s; `editor/import-route` 60 s — os dois vermelhos no repositório também: obra da D, corrigida por ela) · 608 s | 3.708 s: 21 ✗ + 2 erros não tratados (C com 8 queimadores de CPU)                                                                                                                                                                               | 117 min | não pronta                                        |
| run3 (19h24) | REAPROVEITADO em 2 s                                       | 43 s · 2.185 s, 3 arq. → repetição VERDE (30/30, 41 s) · **lint ✗** (arquivo da B pego no meio da edição)                                                               | 2.781 s: 4 arq. → repetição juntos ✗ (`f6-close` 6–9 s com o `integration-real` ao lado; `fidelity` 171 s)                                                                                                                                      | 96 min  | não pronta                                        |
| run4 (21h27) | do zero (registro sem `scope`): 660 / 81.842 em 160 s      | 31 s · 797 s, 1 arq. (`selection-pane`, o Desfazer conhecido) → repetição VERDE (19/19, 30 s) · 271 s — **VERDE**                                                       | 4.496 s: 8 arq. (todos de TEMPO) → repetição um de cada vez 1.706 s: 4 verdes, 4 ✗ de TEMPO                                                                                                                                                     | 128 min | não pronta                                        |
| run5 (23h42) | REAPROVEITADO em 2 s (660 / 81.842: raiz 659 + aninhado 1) | 36 s · 918 s, **0 ✗ de primeira** (5.714 ✓, 344 pulados) · 75 s — **VERDE**                                                                                             | 3.974 s: 6.067 ✓, 2 ✗ (`fidelity/e2e-fixture` 226 s > 60 s; `editor/launcher-updatable` EPERM ao apagar a pasta temporária) → repetição sozinho 518 s: o launcher VERDE, o `fidelity` 170 s ✗ — o lote de fora voltou às 00h12 (6–15 processos) | 93 min  | não pronta (só o orçamento de 60 s do `fidelity`) |
| run6 (02h40) | REAPROVEITADO em 2 s                                       | 29 s · 989 s, **0 ✗** · 76 s — **VERDE**                                                                                                                                | 1.293 s: **6.069 ✓, 0 ✗** — **VERDE**                                                                                                                                                                                                           | 40 min  | **PRONTA**                                        |

- **Os 6 da CLI (o pedido da AC1): VERDES na cópia nova em todas as rodadas completas** (run2–run6: nenhum arquivo da
  CLI entre os que falharam sem `local/`). Na cópia de junções (22/10, 09h26) o caso do Heli falhava; sonda
  `local/.cache/w16/A/probe-kit.mjs`: no repositório e na cópia nova, todas as resoluções do kit DENTRO da engine; na
  de junções, só o `fflate` FORA. `resolveCheck` 15/15 `@vnbobo/*` dentro da cópia; `thirdPartyOutside` = [].
- **A carga de fora** (run3 21h, run4): 4–12 processos `node` de cálculo pesado de fora da engine (nomes, horários e a
  máquina em `local/.cache/w16/A/probe/`), cada um ~1 núcleo — a máquina de 12 threads sem folga de CPU nem de memória
  (generalizado no fechamento da W16: detalhe da máquina não vai para a árvore pública).
  O que falhou COM `local/` na run4, mesmo sozinho, foram orçamentos de TEMPO: `fidelity/e2e-fixture` "comando inteiro
  < 60 s" (83 s), `format/f6-close` (timeout padrão de 5 s: 9,7 s), `importer/core-import` (> 300 s) e
  `importer/integration-real` "SUB < 120 s" (128 s). A/B no MESMO momento: o `f6-close` no REPOSITÓRIO levou 5,9 s e
  13,7 s (falha igual); na cópia 1,3 s e 8,6 s. Com a máquina livre (21h14) o mesmo teste leva 0,7 s no repositório.
  Na run5 (máquina livre das 23h40 às 00h12, `local/.cache/w16/A/probe/run5-load.log`) a rodada sem `local/` passou
  INTEIRA de primeira; com o lote de volta, só o `fidelity/e2e-fixture` ficou: A/B às 01h15, o mesmo arquivo no
  REPOSITÓRIO — 184 s para o orçamento de 60 s (falha igual; 9–10 processos de fora).
  Não mexi na prioridade dos processos: os do outro projeto rodam com orçamento de tempo e perderiam CPU.
- Montar o espelho do zero: 160–232 s (82 mil links físicos, 0 byte copiado); reaproveitar: 2 s; apagar uma cópia
  com o espelho: 62 s (a de 22/10, com a máquina calma) a 164 s (a da run1, com carga).
- `treeDrift` na run4: pegou a MINHA edição do `export.ts` durante a rodada (nota no veredito: "1 mudaram —
  tools/privacy/src/export.ts").

### Decisões (com motivo)

- **Links físicos, não junção nem cópia**: junção dá `realpath` fora da cópia (a causa); copiar 82 mil arquivos custa
  centenas de MB e minutos; o link físico tem o `realpath` dentro da cópia e 0 byte. Outro volume ou limite de links →
  cópia do arquivo (contada em `copied`).
- **Nada muda na CLI nem nos testes dela** (a D é a dona): num clone de verdade (`npm ci`) o `node_modules` é real e a
  confinação `vnbobo:kit-so-engine` está certa — o erro era da montagem da cópia.
- **Repetição: ≤ 10 arquivos, uma vez, cada um sozinho** — nunca uma 2ª repetição (um defeito intermitente de verdade
  ainda precisa falhar 1 vez em 2) e nunca com a rodada INCOMPLETA (erros não tratados) nem com a máquina sem recursos.
- **A árvore viva é NOTA, não bloqueio**: o que se publica é a CÓPIA, e o portão vale para ela; a nota diz que o
  repositório andou depois do retrato.
- **Prioridade de processo NÃO** (ver Medido): o lote do outro projeto mede com orçamento de tempo.

### Desvios

- Fechar o "checklist INTEIRO verde" pediu esperar uma janela com a máquina LIVRE: da run3 à run5 o que sobrava eram
  orçamentos de TEMPO com o lote de outro projeto na máquina (o `fidelity/e2e-fixture` "< 60 s", que nem usa `local/`,
  falhou IGUAL no repositório no mesmo momento: 184 s às 01h15). Na janela livre (run6) tudo passou de primeira, em
  40 min. Recomendação ao Erick: rodar `npm run publicar-engine -- --com-local` com a máquina livre.
- A cópia PRONTA (run6) tem os registros desta tarefa de ANTES do resultado da run6 (este `CONTRACT.md` e o
  `docs/CONTRATO_MUDANCAS.md` ganharam a run6 depois); a exportação que o Erick fizer na hora de publicar já leva tudo.
- A pasta da exportação usa a data **UTC** (`toISOString`): a run4 das 21h27 (Brasília) foi para `2026-10-23/`.
  Comportamento anterior à W16 (o mesmo dia dos relatórios `distribuidos-<dia>`); não mudei para não separar os dois.

### Pendências e pedidos

| Para                                                     | Pedido                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Situação          |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| arquiteto (dono de `docs/`)                              | `docs/PUBLICAR_ENGINE.md`, item 8 da tabela (~l. 107) e o §7: o `node_modules` da cópia agora é por LINKS FÍSICOS (terceiros) + junções `@vnbobo/*` (não "por junções"); `npm run publicar-engine -- --com-local` roda o `npm test` de novo com o `local/` simulado; o veredito "pronta"/"não pronta" e os passos do autor saem no terminal e em `relatorio.md` ao lado do `export.json`; rode com a máquina LIVRE (os testes de orçamento de tempo — `fidelity` 60 s, `integration-real` 120 s, `core-import` 300 s — falham sob carga mesmo no repositório). Medida para a tabela: run6 (23/10, 02h40), PRONTA em 40 min — sem `local/` 18 min (typecheck 29 s, 5.714 testes em 989 s, lint 76 s), com `local/` 22 min (6.069 testes) | ABERTO            |
| arquiteto                                                | `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W15 — AC1" (as duas linhas para o "dono da exportação": o `fflate` por cópia e o `build-scripts-edge`) → **RESOLVIDO na W16 (tarefa A)**: a montagem por links físicos resolve os dois, sem cópia especial de pacote                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | ABERTO            |
| dono de `packages/format` (arquiteto; formato congelado) | `test/f6-close.test.ts`, os dois casos da "varredura do repositório": um timeout explícito (ex. 30 s) — são varreduras de texto de ~900 arquivos/10 MB sem semântica de tempo, e o padrão de 5 s estoura com a CPU disputada (medido: 9,7–31,9 s sob carga, 0,7 s livre)                                                                                                                                                                                                                                                                                                                                                                                                                                                                | ABERTO (opcional) |
| arquiteto + dono do editor                               | o pedido da D ("avisos de licença por entrada própria": mover `tools/privacy/src/notices.ts` para `@vnbobo/assets/notices`) toca este pacote — fica para uma onda em que o arquiteto mexa nos `vite.config.ts`/barris junto; nada feito aqui                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | registrado        |
| o Erick                                                  | publicar quando quiser: `npm run publicar-engine -- --com-local` com a máquina livre (~40 min) e, com "ENGINE PÚBLICA: PRONTA", os 4 passos do relatório (pasta NOVA sem `node_modules`, `git init -b main`, 1 commit com o e-mail noreply, repositório NOVO e VAZIO no GitHub, o push é dele); a cópia da run6 já está pronta em `local/.cache/publicar-engine/2026-10-23/vnbobo`                                                                                                                                                                                                                                                                                                                                                      | **MANUAL**        |

## W16 — fechamento (arquiteto de plantão; 23/10/2026)

- `src/notices.ts` virou `export * from '@vnbobo/assets/notices'` (o módulo mora no `@vnbobo/assets` — pedido da tarefa
  D, desenho em `packages/assets/CONTRACT.md`); `@vnbobo/assets` nas `dependencies` (e no `package-lock.json`). O
  `test/notices.test.ts` continua igual, pelo reexporto.
- `src/export.ts` (`exportVerdict`, passo 4) e `test/export-gate.test.ts` (+2 asserções): a versão SEGUINTE da engine
  pública é um ESPELHO — `robocopy <cópia nova> <pasta pública> /MIR /XD node_modules .git` (verificador da A, achado
  2: o `/E` só acrescenta e sobrescreve; o que saísse da engine continuaria na pasta e no commit). O passo 1 (pasta
  NOVA) continua `/E`. `docs/PUBLICAR_ENGINE.md` §7 com o mesmo texto.
- A seção "W16 — A" (acima) deixou de citar o modelo da CPU, a memória e o outro projeto que rodava na máquina
  (verificador da A, achado 1: detalhe da máquina não vai para a árvore pública); fica em `local/.cache/w16/A/probe/`.
- Os pedidos da A — situação em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W16 — tarefa A".

## W19 — rename "Novelo" → "VNbobo" (arquiteto do rename; 24/10/2026)

Decisão #23 do Erick. Codemod em todo o repositório (escopo `@vnbobo/*`, textos, identificadores, rotas, variáveis) com
os identificadores PERSISTIDOS protegidos; inventário completo e motivos em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".
Neste pacote: a varredura dos distribuídos acha o zip novo (`local/dist/vnbobo-editor/VNbobo-portatil.zip`) ou, sem
ele, o de antes (`portableZipRel`); a exportação vai para `<data>/vnbobo/`, reaproveita o `node_modules` das
exportações de antes (`<data>/novelo/`) e sugere `Documentos\vnbobo-publico` ou, sem ela, a `novelo-publico` de
antes (`defaultPublicDir`, onde o `.git` público já está); o marcador `node_modules/.novelo-export.json` +
`novelo-export/1` e o formato `novelo-privacy-allowlist/1` ficam (as cópias já exportadas têm o marcador). O token do
canário passou a `VNBOBOCANARIO` (o termo da lista de permissões junto).

## F8.12 — varredura com fontes privadas EXTERNAS (onda 1 da F8; 25/10/2026)

Desenho: `docs/F8_DESENHO.md` §8; plano: `docs/PLANO_F8.md` F8.12 e Anexo B. Problema: o dicionário saía só de
`local/`; um jogo feito no VNbobo que mora FORA do repositório não era conhecido, e um trecho dele podia vazar para
código, teste ou doc da engine sem bloqueio.

### Feito

- **Lista privada** `local/privacy/fontes-extras.json` (fora do git: `local/`), lida por `src/extra-sources.ts` (novo):
  `{ "fontes": [{ "nome", "tipo": "texto" | "nomes" | "catalogo" | "padroes", "pasta" | "arquivo", … }] }`. Chaves
  OPCIONAIS além do desenho (aditivas): `extensoes`, `ignorar` (globs), `campos` (chaves ou caminhos `a.*.b` de um
  JSON), `coluna` (tabela Markdown/CSV), `padroes` (expressões direto na lista), `opcional`; chaves `$…`/`_…` são
  comentário. Caminho relativo = relativo à pasta da lista. Validação com erro claro (a fonte citada pelo número e
  pelo rótulo, NUNCA pelo conteúdo nem pelo caminho): chave desconhecida, tipo, `pasta` E `arquivo`, nome repetido,
  padrão inválido / com flag estranha / que casa o vazio, fonte DENTRO do repositório (fora de `local/`) ou que o
  contém, e a própria lista dentro da árvore.
- **Extração (só leitura das fontes; os termos ficam só na memória):**
  - `texto`: roteiro `.vnr` (só o EXIBIDO: falas, narração, opções, textos entre aspas das diretivas — comentários,
    `@meta`, rótulos, saltos, âncoras e a sintaxe ficam de fora), Markdown (prosa e células; blocos de código e
    separadores fora), JSON (todas as cadeias), CSV/TSV, HTML, texto. Candidatos: a linha inteira e cada trecho entre
    pontuações e travessões (uma fala copiada pela metade também vaza); a janela de 6 palavras é a do casador.
  - `nomes`: JSON pelos `campos` (chave em qualquer lugar, mapa guardado numa chave, ou caminho com `*`), coluna de
    tabela (sem o cabeçalho), uma linha por nome; o valor inteiro e o nome antes da descrição; até 4 palavras.
  - `catalogo`: SHA-256 (procurado nos BYTES de cada arquivo e como texto), AssetIds, nomes de mídia e os aliases
    (`campos`); dado por PASTA, o SHA-256 e o nome de cada arquivo de mídia (cache em
    `local/.cache/privacy/hashes-extras.json` com a CHAVE = HMAC do caminho: nenhum caminho nem nome de arquivo
    gravado).
  - `padroes`: expressões regulares (arquivo de linhas com `#` comentando, JSON, ou `padroes` na lista) → tipo NOVO
    `pattern` (classe A, bloqueia), procurado no texto cru E no CAMINHO de cada arquivo (linha 0 = o caminho).
- **Filtros só das fontes extras** (os termos de `local/` passam pelos mesmos filtros de antes): frase curta
  (< 5 palavras) só com 3 palavras de conteúdo (`isExtraPhrase`); nome/alias de catálogo feito só de vocabulário de
  interface/API é genérico; nome do elenco feito só de palavras comuns — da lista fixa ou PELO USO nos textos das
  fontes (`CaseStats`: em minúsculas ≥ 2 vezes e não menos que metade das vezes com maiúscula) — não entra; nome de
  UMA palavra que os textos escrevem em minúsculas e nunca com maiúscula também não (categoria de tabela); o que os
  textos nunca escrevem (o falante que o roteiro marca por um código) fica.
- **Casador** (`matcher.ts`): índice em dois níveis (1ª palavra para os termos de uma palavra; 1ª + 2ª para os de 2+)
  — as fontes extras trazem muitas frases que começam por "o", "e", "que", e o índice só pela 1ª palavra deixava a
  varredura proporcional ao nº de frases; os padrões (`pattern`, `matchPath`); e um 2º passe das palavras SEM as marcas
  de HTML de texto (`normalize.ts` `stripTextTags`, lista fechada: `<b>`, `<p>`, `<span …>`…; um genérico do
  TypeScript não é marca) — a fala quebrada por `<b>…</b>` no meio também casa; o mesmo achado na mesma linha conta
  uma vez.
- **Linha de comando** (`cli.ts`): as fontes extras entram POR PADRÃO em `baseline`, `tree`, `scan`, `dist`, `sites`,
  na exportação (`export.ts`) e na API de quem distribui (`scanFiles`/`scanPath` — a U1); `--sem-fontes-extras` (a
  comparação antes × depois), `--fontes-extras <lista>` (outra lista, em `local/` ou fora do repositório) e o comando
  `fontes-extras` (confere a lista e mostra SÓ contagens por fonte; o rótulo só no terminal). Lista quebrada ou fonte
  ausente = código 2 com a mensagem (a varredura nunca roda mais fraca em silêncio); `"opcional": true` = aviso.
- **Relatórios** (`report.ts`): uma linha por fonte com o tipo e contagens; nos ARQUIVOS o rótulo vira "fonte nº N"
  (`reportableExtra` — o autor pode ter dado à fonte o nome do projeto ou de um personagem); nunca caminho nem termo.
- `hashes.ts`: `HashCache` com `keyOf` (a chave gravada). `config.ts`: o tipo `pattern`, `PRIVACY_PATHS.extraSources` e
  `extraHashCache`, `EXTRA_SOURCE_TYPES`, `EXTRA_SOURCE_DEFAULTS`, os limiares `extra*`. `scan.ts`: os padrões no
  caminho. `local-dictionary.ts`: o passo 7 (fontes extras) e as opções `extraSources`/`extraList`.
- **Testes** `test/extra-sources.test.ts` (22): extração pura, validação da lista, a varredura com um projeto
  SINTÉTICO de fora (inventado), falha fechada, a lista ausente, o índice de dois níveis e o 2º passe sem marcas.
  Pacote: 8 arquivos / 167 testes. (Depois da correção final de 26/10: 25 testes; pacote 8 arquivos / 170.)
- **A lista privada de verdade** (`local/privacy/fontes-extras.json`; a F8.12 é a dona pela matriz) foi escrita com as
  fontes do jogo grande: os textos (roteiro e história), o elenco, os lugares, o catálogo, a arte importada e os
  padrões de ID das cenas. O arquiteto da F8 confere e completa (Anexo B do PLANO_F8).

### Medido (25/10/2026, à noite; 12 núcleos, 15,7 GiB; as outras 5 tarefas da onda 1 rodando ao mesmo tempo)

| Critério (PLANO_F8, F8.12)                                                                                                            | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 20 termos plantados num arquivo da árvore de exportação, de uma fonte extra SINTÉTICA (texto 8, elenco 5, catálogo 4, padrão de ID 3) | **20/20 bloqueados**, cada um com o tipo certo (teste); os 10 controles negativos (palavra comum pelo uso, frase curta, alias de interface, ID parecido, descrição de estado, `@meta`, comentário, bloco de código, categoria de tabela, radical comum) e o código limpo: 0 achado                                                                                                                                                                                                                                                                                             |
| 0 falso positivo novo na árvore atual (contagem antes/depois)                                                                         | retrato da árvore exportável (1.907 arquivos, lidos uma vez, na memória) varrido pelo código de ANTES (cópia de `bd4012c`), pelo novo SEM a lista e pelo novo COM a lista: classe A 1 / 1 / 1 e classe B 1.146 / 1.146 / 1.146; diferenças de achados (caminho × tipo × ID × contagem) antes→sem **0**, sem→com **0**. A classe A que restava era uma frase do cabeçalho do teste NOVO desta tarefa que coincidia com um texto de um jogo de `local/` (o dicionário de antes já acusava): reescrita; `cli.ts tree` com a lista e `scan tools/privacy`: 0 classe A deste pacote |
| a lista ausente = comportamento de hoje                                                                                               | teste: sem a lista, a ENTRADA do dicionário, o dicionário e os achados são iguais aos com as fontes desligadas, e sem `pattern`; na árvore real, antes→sem = 0 diferença (acima)                                                                                                                                                                                                                                                                                                                                                                                               |
| nenhum termo das fontes extras gravado fora de `local/`                                                                               | teste (raiz sintética): nada muda fora de `local/` nem na pasta das fontes; relatórios, saída e erros sem nenhum termo, caminho de fora ou rótulo; `--reveal` só no terminal. Real: um script privado montou o dicionário SÓ das fontes extras (na memória) e procurou nos **1.144 arquivos de relatório** de `local/.cache/privacy/` (e nas medidas privadas desta tarefa) os termos, os SHA-256/AssetIds e os caminhos de fora: **0**                                                                                                                                        |
| a varredura da árvore com as fontes extras em ≤ 2× o tempo de hoje                                                                    | mediana de 3 rodadas intercaladas (a ordem gira), mesmo retrato: antes **46,7 s** (dicionário 8,7 + varredura 28,9), sem a lista 56,1 s, com a lista **64,2 s** (dicionário 27,8 + varredura 28,6) → **1,37×** (≤ 2×). A varredura em si empata (28,6 × 28,9 s: o índice de dois níveis pagou as frases a mais); o que cresce é a montagem do dicionário (ler os textos e os SHA-256 da arte, do cache). Na rodada menos disputada: 30,0 s × 33,1 s. Uma medida anterior, da mesma tarde, com outra carga: 0,85×                                                               |

Medidas e scripts privados em `local/.cache/f8a/F8.12.impl/` (só contagens, caminhos do repositório, linhas e IDs).

### Decisões (com motivo)

- **As fontes extras entram POR PADRÃO em tudo** (comandos, exportação e a API da U1): a varredura de quem distribui
  também protege; desligar é explícito (`--sem-fontes-extras`), só para medir.
- **Falha fechada.** Lista quebrada ou fonte ausente = erro (código 2), não "varredura sem a fonte": o autor pediu
  aquela proteção. `"opcional": true` existe para uma fonte que às vezes não está (um disco externo).
- **Filtros a mais SÓ para os termos de fonte extra.** Medido na 1ª passada, sem eles: 134 ocorrências de classe A
  novas em 36 arquivos da árvore, TODAS falsas (conferidas com `--reveal` no terminal): papéis e categorias do elenco
  e dos lugares que são palavras do dicionário, trechos curtos de 3 palavras iguais a mensagens de interface, aliases
  de interface e um padrão de ID que casava um nome de variável genérico num teste do runtime (a lista
  privada estreitou o padrão). Os filtros novos não tocam nos termos de `local/` — o comportamento sem a lista não muda.
- **O nome de uma palavra só sai pelo USO** (minúsculas e nunca maiúscula nos textos das fontes), não por "nunca visto
  com maiúscula": o falante que o roteiro marca por um código nunca aparece escrito e tem de bloquear (plantado no
  teste).
- **Trechos com a pontuação** ("…no sol?") e o 2º passe sem marcas de HTML valem para TODO o dicionário: mais
  vazamentos achados, nenhum achado novo na árvore (medido: antes→sem = 0).
- **Rótulo da fonte só no terminal**; o arquivo leva "fonte nº N".
- **Cache dos SHA-256 da arte externa em `local/.cache/`** (como o `hashes.json` dos jogos de `local/`), com a chave
  HMAC do caminho; sem ele, cada varredura releria a arte inteira.
- **Lista e fontes dentro do repositório são recusadas** (fora de `local/`): uma fonte na árvore viraria dicionário
  dela mesma e acusaria tudo; a lista na árvore iria para o git.

### Desvios

- O formato da lista ganhou chaves OPCIONAIS (`extensoes`, `ignorar`, `campos`, `coluna`, `padroes`, `opcional`) e o
  `catalogo` aceita uma PASTA de mídia (o desenho só cita `nome`, `pasta`/`arquivo`, `tipo`): aditivo; sem elas, os
  padrões por tipo. Pedido 2.
- Tipo de achado novo `pattern` (classe A), além dos de antes (`KIND_LABEL` com o rótulo pt-BR).
- O 2º passe sem marcas de HTML e o índice de dois níveis mudam o casador para TODOS os termos (não só os das fontes
  extras) — medido sem diferença na árvore.

### Checagem de privacidade (regra 2 e Anexo B do PLANO_F8)

- Varredura `tree` com a lista privada (substitui a busca manual a partir desta tarefa): 0 classe A nos arquivos deste
  pacote.
- Busca manual (script no diretório temporário da sessão; só contagens): os termos do projeto SINTÉTICO do teste
  (nomes, lugares, palavras das falas, IDs `QZ…`/`RUA-…`, alias, AssetId) contados nos arquivos do jogo grande → 0.
- **Checagem de motivos:** as palavras dos arquivos desta tarefa foram contadas nos do jogo. Trocados (contagem > 0 lá):
  os aliases de interface do teste e do comentário (trocados por um com contagem 0), um
  estado/figurino de exemplo do elenco sintético, a palavra do título do caderno sintético, um exemplo de nome de
  papel, e — achado nesta checagem, no 1º rascunho desta tarefa — dois exemplos de comentário tirados da tabela de
  lugares do jogo e dois de palavras do texto dele (removidos; agora os exemplos são os do projeto sintético).
  **Corrigido na correção final (26/10):** a frase que estava aqui ("ficaram só palavras comuns e o vocabulário da
  sintaxe já pública") NÃO conferia — a fixture reproduzia a ESTRUTURA dos arquivos privados do jogo (as chaves do
  elenco, a chave de catálogo, o cabeçalho da tabela de lugares e 3 dos caminhos relativos da lista real). Refeita no
  esquema PÚBLICO (`docs/ROTEIRO.md` §1 e §9: `personagens.*.nome`; `catalogo.json` com `imagens.<alias>`, `arquivo`
  e `sha256`) e, onde o público não tem a forma, com chaves, títulos e pastas INVENTADOS, conferidos com contagem 0
  nos arquivos do jogo (detalhe na seção da correção final, abaixo).

### Correção final (26/10/2026 — os 4 achados do verificador, todos confirmados)

1. **(maior) Padrão de ID × token de biblioteca empacotada.** Com a lista privada, um padrão curto casava um token de
   plataforma que a biblioteca do editor de código escreve no bundle minificado do editor; dentro do bundle ela não é
   "terceiros" → `pattern` BLOQUEANDO falso no `dist`, no zip portátil (item 9 da exportação) e na API da U1. Corrigido
   nos dois lados:
   - **Código** (`matcher.ts`; `PRIVACY_CONFIG.minifiedPatternMinChars: 6`): num pedaço MINIFICADO (o mesmo critério do
     nome curto de uma palavra: linha média > `minifiedLineLength`; o `.map` de uma linha só também), o casamento de
     padrão com menos de 6 caracteres não conta. O longo conta; o fonte não minificado (a árvore, de onde um ID viria)
     continua varrido com o padrão inteiro; o caminho (`matchPath`) não muda. Custo aceito: um ID CURTO só dentro de um
     bundle minificado não é mais acusado ali (o fonte dele, sim).
   - **Lista privada** (`local/`, fora do git): o padrão foi estreitado — as duas siglas curtas que colidem com
     vocabulário genérico (um nome de variável de teste; a sigla do token acima) só entram nas formas qualificadas que
     só o projeto usa; o motivo ficou num `_leia` da própria lista.
   - **Teste** (bundle SINTÉTICO): uma biblioteca inventada cuja detecção de plataforma escreve um token no formato do
     padrão curto da lista do teste, mais o `.map` com o código original → 0 achado; o padrão longo no mesmo bundle e o
     fonte não minificado → bloqueiam; `scanFiles` (U1) com o bundle → não bloqueia.
2. **(menor) A caixa das palavras contava pedaços de ID.** `CaseStats.add` só conta palavra de PROSA: cadeia sem espaço
   (valor de ID, etiqueta, alias de um JSON/CSV) não conta, nem a palavra colada num identificador (`_` ou dígito
   encostado; `-` `.` `/` `\` `:` `=` `@` `#` entre ela e outra letra/dígito) — o ponto final e os dois-pontos de uma
   fala continuam contando. `fontes-extras --reveal` lista, SÓ no terminal, quais nomes caíram (sem `--reveal`, só a
   contagem; `CollectExtraOptions.onGenericName`, `buildLocalDictionary({ extraOnGenericName })`). Testes: os retratos
   `snake_case`/`kebab-case` do falante na fonte `texto` JSON da fixture (o nome plantado volta a bloquear) e um teste
   da prosa × IDs; com o `add` de antes (troca temporária, restaurada byte a byte), 4 testes falham.
3. **(menor) A fixture espelhava a estrutura dos arquivos privados.** Refeita no esquema público e com o inventado
   (acima, "Checagem de motivos"): elenco `personagens.*.nome` + `alcunha` e o mapa `vulgos` (inventados) nos `campos`
   configuráveis; catálogo `imagens.<alias>` com `arquivo`/`sha256` e o AssetId numa `etiqueta`; a tabela de nomes com
   cabeçalho inventado e o nome na coluna 2; pastas `projeto/`, `contos/`, `acervo/`; rótulos das fontes diferentes
   dos da lista real. O alias do catálogo público é a CHAVE de `imagens`: `JsonFields` lê a chave do objeto num
   caminho terminado em `*`, e `EXTRA_SOURCE_DEFAULTS.catalogFields` inclui `imagens.*`.
4. **(menor) A mensagem citava sempre a lista padrão.** `extraListLabel`: a lista efetiva pelo caminho relativo à raiz
   quando está dentro dela (em `local/`), senão "a lista de --fontes-extras" (um caminho de fora nunca vai para a
   mensagem) — no JSON inválido, na fonte ausente e no padrão inválido. Teste com as duas formas.

**Medido (26/10, 07h40–08h20; a máquina com outras tarefas):**

| O quê                                                                                                     | Resultado                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portão `npm run gate -- privacy --paths tools/privacy/src tools/privacy/test tools/privacy/CONTRACT.md`   | VERDE: typecheck 1 configuração; 8 arquivos / **170 testes** (`extra-sources.test.ts`: 25); prettier ok. `packages/editor/test/update-release.test.ts` (consome a API): 15/15                                                                                                                                                                                                                                                                                                                                                                  |
| 0 falso positivo novo nos DISTRIBUÍDOS (antes = cópia de `bd4012c`; sem; com a lista), retrato na memória | 12 alvos: os do `cli.ts dist` (dist do editor e do player sem `.map`, editor de agora, zip portátil, worker do importador, site sintético), os dist do editor e do player COM os `.map`, os 3 sites de `local/dist` (`SITE_SCAN`) e os 34 chunks `.js` do editor como partes da U1 → diferenças antes→sem **0**, sem→com **0**, antes→com **0**; `scanFiles` (a API da U1) com a lista sobre os 34 chunks: **não bloqueia** (antes da correção: bloqueava). A classe A 1 do zip e dos dist com `.map` já existia antes (igual nas 3 variantes) |
| 0 falso positivo novo na ÁRVORE (o mesmo retrato, 3 rodadas, a ordem girando)                             | árvore exportável de agora (1.922 arquivos): diferenças antes→sem **0**, sem→com **0**, antes→com **0** nas 3 rodadas; classe A bloqueando 0 e classe B 1.147 iguais nas 3 variantes. Tempo (antes / sem / com, s): 29,3 / 43,2 / 39,2; 33,6 / 35,9 / 34,6; 45,8 / 50,1 / 28,8 → com ÷ antes pela mediana **1,03×**, pior caso (com mais lento ÷ antes mais rápido) 1,34× (critério ≤ 2×)                                                                                                                                                      |
| Plantas independentes (projeto sintético do verificador, 24 plantas)                                      | **24/24** com o tipo certo (antes da correção: 23/24 — a que faltava era o nome com retratos minúsculos); a variante do nome com 4 IDs minúsculos num JSON de texto: bloqueia                                                                                                                                                                                                                                                                                                                                                                  |
| Nomes da lista real que caem como palavra comum (só contagens)                                            | 41 de 127 (antes: 42); se a pasta de dados JSON do jogo entrasse como `texto`, cairiam mais 9 (antes: 11) — conferidos SÓ no terminal: todos papéis, categorias, lugares descritivos e um substantivo comum, por uso em PROSA (cadeias com espaço), nenhum por pedaço de ID                                                                                                                                                                                                                                                                    |
| Estrutura da fixture × arquivos do jogo (só contagens)                                                    | 0 de 9 caminhos relativos do teste iguais aos da lista real (os 2 segmentos em comum são os nomes públicos `elenco.json` e `catalogo.json`); as chaves, o cabeçalho, as pastas, os nomes e os IDs inventados: contagem 0; só as chaves PÚBLICAS do `docs/ROTEIRO.md` §9 aparecem lá. Um idiomatismo da narração sintética com contagem > 0 foi trocado                                                                                                                                                                                         |
| Varredura do pacote com a lista (`cli.ts scan tools/privacy`)                                             | classe A bloqueando **0**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

Scripts e medidas privados em `local/.cache/f8a/F8.12.finalfix/` (só contagens, caminhos do repositório, tipos e IDs).

### Pendências e pedidos

1. **Ao arquiteto (dono de `docs/PUBLICAR_ENGINE.md`)** — no §2, depois de "O dicionário é montado de `local/` NA
   MEMÓRIA…", acrescentar: "**Fontes extras (F8.12).** Um projeto que mora FORA do repositório (um jogo feito no
   VNbobo noutra pasta) entra pela lista PRIVADA `local/privacy/fontes-extras.json` (`{ "fontes": [{ "nome", "tipo":
"texto" | "nomes" | "catalogo" | "padroes", "pasta" | "arquivo" }] }` — formato em `tools/privacy/CONTRACT.md`,
   F8.12): frases dos textos, nomes do elenco, SHA-256/AssetIds/nomes do catálogo e os padrões de ID declarados
   (tipo `pattern`) bloqueiam como a classe A. `node tools/privacy/src/cli.ts fontes-extras` confere a lista (só
   contagens); `--sem-fontes-extras` a deixa de fora. Lista quebrada ou fonte ausente = código 2." E na tabela dos
   comandos: `fontes-extras`.
2. **Ao arquiteto da F8 (`docs/F8_DESENHO.md` §8)** — registrar as chaves opcionais da lista (`extensoes`, `ignorar`,
   `campos`, `coluna`, `padroes`, `opcional`), o `catalogo` por pasta, o tipo `pattern` e a falha fechada (código 2).
   E, no Anexo B do PLANO_F8, que a busca manual está substituída por `node tools/privacy/src/cli.ts scan <seus
caminhos>` (a lista entra sozinha); a checagem de motivos continua manual.
3. **Ao arquiteto da F8 (Anexo B)** — conferir e completar a lista privada: hoje ela tem as fontes de texto do roteiro
   e da história, o elenco, os lugares, o catálogo, a arte importada e os padrões de ID; as notas de produção do jogo
   (inclusive o diário) ficaram de FORA de propósito (texto de ferramenta, com o vocabulário da própria engine:
   acusaria a árvore). Se entrarem, rodar `node tools/privacy/src/cli.ts tree` e conferir 0 classe A nova.
4. Barril `src/index.ts` (do arquiteto): não precisa mudar — a CLI e a API usam as fontes extras por dentro; exportar
   `./extra-sources.ts` só se um pacote quiser validar a lista por conta própria.
