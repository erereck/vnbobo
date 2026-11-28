# @vnbobo/fonts — contrato

**Responsabilidade:** decidir qual fonte LIVRE substitui cada fonte autorada (DECISOES #7) e localizar os
arquivos `.woff2` (Fontsource) para o build. Nunca publica fontes da Microsoft/Monotype.

**Dono:** arquiteto (pequeno ajuste de tabela por T13/T08 com registro em `docs/CONTRATO_MUDANCAS.md`). Na F8, o
pacote inteiro é da **F8.11** (PLANO_F8 §3).

**Estado:** COMPLETO (F0) + F8.11 (Gelasio e cobertura de glifos, 25/10/2026; correção final 26/10/2026). 28 testes
(3 arquivos; 5 no `f8-georgia-edge`, pulados sem a Georgia do sistema — 4 deles abrem o Edge e pulam sem ele).

## API

- `.` (puro, seguro no navegador): `DEFAULT_SUBSTITUTIONS`, `WEB_FONTS`, `findSubstitution`,
  `cssFontStack(family, substitutions, generic)` (substituta → autorada → genérica), `substitutionsFor`
  (o que o importador grava em `project.fonts`), `requiredFaces`, `nearestWeight`.
- `./node`: `locateFontFiles(face, subsets)` (caminhos absolutos + `unicode-range` + licença),
  `fontFaceCss(files, urlOf)`, `DEFAULT_SUBSETS` (`latin`, `latin-ext`).
- `./node` (F8.11): `glyphCoverage(face, text, subsets?)` → `{ total, covered, missing, ratio, files }` — a cobertura
  de um texto por uma face livre COMO O NAVEGADOR A USA (para cada caractere, os arquivos publicados cujo
  `unicode-range` o contém; coberto se algum tem o glifo); `glyphChars(text)` (caracteres distintos que pedem glifo:
  controles, ZWJ/ZWNJ, marcas de direção, seletores de variação e BOM não pedem); a leitura da `cmap`
  `fontTable(bytes, tag)` (TTF/OTF, WOFF com zlib por tabela, WOFF2 com Brotli num bloco só), `cmapCodepoints`
  (formatos 0, 4, 6 e 12; glifo 0 = sem desenho; só subtabelas Unicode), `fontCodepoints`; `parseUnicodeRange`
  (intervalos, pontos e curingas `U+1E??`) e `inUnicodeRanges`. Só LEEM bytes (`src/glyphs.ts`; Node: `node:zlib`).

## Regras

- Toda substituta precisa estar em `WEB_FONTS` (pacote instalado) — testado.
- Fontes decorativas (`decorative: true`) são candidatas a virar imagem (pendente F1; ver ROADMAP).
- O build copia o `LICENSE` de cada pacote de fonte junto com os `.woff2`.
- `metricCompatible: true` só com MEDIDA (F8.11: a Gelasio contra a Georgia do sistema no Edge, mesmas linhas). Não quer
  dizer avanços idênticos em TODO glifo: quer dizer o critério do PLANO_F8 (mesmas linhas a 1.600 px/24 px, Δ ≤ 2 %)
  nas condições do player (ligaduras desligadas).
- Fonte do sistema da Microsoft em teste: só pelo NOME no navegador (`font-family: Georgia`) e a EXISTÊNCIA do arquivo
  para o `skipIf`; nunca lida, copiada ou embutida (CLAUDE.md #4).

## F8.11 — Gelasio, a serifada livre com a métrica da Georgia (25/10/2026)

**Feito.** `@fontsource/gelasio` **5.3.0** (versão FIXA; OFL-1.1; pesos 400–700 com itálicos) em `package.json`,
`WEB_FONTS.Gelasio` (= o `metadata.json` do pacote, testado) e `DEFAULT_SUBSTITUTIONS.Georgia = Gelasio,
metricCompatible`. Com isso, sem nenhuma outra mudança: o importador grava a substituição da Georgia; o editor lista
"Georgia" e "Gelasio" no seletor de fontes e grava a substituição ao escolher a Georgia; o build publica as 4 faces
(latin + latin-ext, 8 arquivos, 181 KB) com `LICENSE-gelasio.txt`; o Verificar deixa de acusar a Georgia como
desconhecida; uma face própria chamada "Georgia" passa a ser recusada no build (a família é da Microsoft); o pacote
portátil leva a Gelasio (+16 arquivos, 370 KB, na parte `fonts` da atualização). Registro em `docs/DEPENDENCIAS.md`;
`THIRD_PARTY.md` regerado (OFL-1.1 22 → 23). Reserva sem dependência, se um dia precisar: EB Garamond (sem a métrica).

**Medido (critérios do PLANO_F8, F8.11):**

| Critério                                                                                                  | Medida                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Onde                                                                                           |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| licença conferida no pacote                                                                               | `package.json` OFL-1.1; `LICENSE` = SIL OFL 1.1 ("The Gelasio Project Authors"); `metadata.json` OFL-1.1; tabela `name` da própria fonte: família "Gelasio", licença `openfontlicense.org`, nada de Microsoft/Monotype/Georgia; fornecedor `STC`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `f8-gelasio.test.ts`                                                                           |
| cobertura `Á É Í Ó Ú Â Ê Ô Ã Õ Ç À “ ” — …` = 100 %                                                       | 16/16 nas 4 faces publicadas (e as minúsculas, `‘ ’ – « » ª º °`, `Ü ü`); conferido também no Edge: o CDP (`CSS.getPlatformFontsForNode`) mostra a caixa da Gelasio desenhada INTEIRA com a Gelasio (nenhuma letra na reserva)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `f8-gelasio.test.ts`, `f8-georgia-edge.test.ts`                                                |
| 200 palavras sintéticas, 1.600 px a 24 px: mesmas linhas, Δ largura ≤ 2 %                                 | nas condições do PLAYER (ligaduras desligadas, `font-kerning` `none` e `normal`), texto com `fi`/`fl` em toda semente. Neste texto (semente padrão): **mesmas linhas** nos 4 estilos (10 = 10 regular e itálico, 11 = 11 negrito e negrito itálico); Δ largura total 0 % (regular, negrito), 0,007 % (itálico), 0,003 % (negrito itálico). Varredura (11 sementes × 8 caixas de 300 a 1.600 px e 12 a 40 px × 4 estilos × 2 kerning = 704): 1.600/24 sempre as mesmas linhas (88/88); 700/704 com as mesmas linhas — os 4 restantes são o itálico da semente padrão em 800/24 e 600/18, uma linha que encosta no limite (a mesma linha medida na outra fonte passa por 0,17 px: Ó no itálico); Δ total ≤ 0,012 %; pior linha (os mesmos tokens nas duas) 0,17 %; o kerning não mudou nenhum número | `f8-georgia-edge.test.ts` (Edge 156 headless; `local/.cache/f8a/F8.11.finalfix/measure2.json`) |
| o teste distingue                                                                                         | controle negativo no mesmo critério: EB Garamond Δ 12,4–12,6 % (10 → 9 linhas), Tinos 7,1 %, Caladea 8,5–9,1 % — todas quebram em outras linhas, e a medida cruzada passa de 66 px (Gelasio: ≤ 0,17 px). Com as ligaduras padrão do navegador (que o player desliga), a Gelasio fica 0,09–0,18 % mais estreita e 190/704 configurações quebram em outro lugar (pior linha 1,9 %): o teste das ligaduras confere que a medida enxerga isso                                                                                                                                                                                                                                                                                                                                                          | idem                                                                                           |
| larguras glifo a glifo (1.000 px, diferença > 0,5 milésimo de em; Latin-1 + Latin Extended-A + pontuação) | iguais, exceto: em TODOS os estilos `µ ¸ ‡ ‰` (o `¸` avulso, não o `ç`) e `Ĳ Ŀ ŀ ŉ` (`ĳ` em todos menos o itálico; `Ŋ ľ` no regular e no negrito; `ď` nos outros 3); no itálico também `¼ ½ ¾` e `Ó Ö Ø` (−13,7 milésimos de em); no negrito itálico também `¢`, `Ì Í Î` (+4,9) e `¼ ½ ¾`; com as ligaduras LIGADAS, `fi fl ff ffi ffl` (de −11 a −103 milésimos de em; desligadas no player)                                                                                                                                                                                                                                                                                                                                                                                                      | `local/.cache/f8a/F8.11.finalfix/glyphdiff-{none,normal}.json` (medida, não teste)             |
| varredura de privacidade e de fontes da Microsoft                                                         | `scan node_modules/@fontsource/gelasio`: 48 fontes, todas "livre", 0 achado; `scan packages/fonts`: 0 bloqueio (1 ocorrência já permitida); o vocabulário sintético NÃO tem nomes próprios (a 1ª versão tinha um que batia no dicionário dos jogos e foi trocado)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `tools/privacy` (`local/.cache/privacy/scan-*.md`)                                             |
| ponta a ponta (medida, não teste)                                                                         | fixture `minimal` com as falas em Georgia → `buildSite` de produção → `?still=` no Edge: `font-family` calculado "Gelasio, Georgia, sans-serif", fonte usada (CDP) `Gelasio-Regular` (personalizada), só 2 `.woff2` pedidos (latin 400/700), 0 erro                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `local/.cache/f8a/F8.11.impl/e2e.ts`                                                           |

**Decisões.** (1) A instalação foi o tarball OFICIAL do registro (sha512 conferido = `integrity` do lock) extraído em
`node_modules` + a entrada do lock à mão: um `npm install` com 5 outras tarefas da onda 1 rodando reescreveria a
árvore delas; `npm ls --workspaces` sem erro. (2) O teste da métrica compara a quebra REAL do Edge (posição de cada
palavra), não tabelas `hmtx`: é o que o jogador vê, e não exige ler o arquivo da Georgia. (3) `playwright-core`
1.64.0 virou `devDependency` do pacote (a mesma versão da raiz, nada baixado), como no importer/player. (4) O teste
do Edge fica no projeto `fonts` comum (como o `build-scripts-edge` da CLI), com prazo PRÓPRIO em cada `it` que abre
página (120 s; correção final): um `fonts-e2e` exigiria mexer no `vitest.config.ts` da raiz (do arquiteto).
(5) `glyphCoverage` em `./node` (e não no barril `.`): lê arquivo e usa `node:zlib`. (6) `src/index.ts` aqui não é só
barril: guarda as tabelas — a F8.11 mexeu SÓ nos dados (`WEB_FONTS`, `DEFAULT_SUBSTITUTIONS`; na correção final, só o
comentário da Georgia), nenhuma exportação nova.

**Correção final (26/10/2026, achados do verificador).**

1. **Prazo dos testes no Edge** (major): os `it` que abrem página não tinham prazo e valiam os 5 s padrão do Vitest —
   estouravam (5.023 ms) com os outros projetos rodando juntos no portão global. Agora cada um tem 120 s
   (`EDGE_TIMEOUT`, no próprio teste; o `vitest.config` é do arquiteto — o Pedido 1 continua).
2. **Medir o que o jogador vê** (minor): as caixas da medida usam `font-variant-ligatures: none` (a `BASE_CSS` do
   render) e o `font-kerning` do run (`none` sem `kern`, o padrão do player, e `normal` com `kern`; antes era `auto`,
   que o player não usa) — o teste confere o estilo CALCULADO das caixas. O texto sintético traz `fi`/`fl` em QUALQUER
   semente (abertura fixa + 12 palavras comuns no vocabulário; ≥ 19 ocorrências nas sementes 1–10), e um teste novo
   prova que, com as ligaduras padrão do navegador, a Gelasio encolhe (Δ > 0,05 %) e, desligadas, não (Δ < 0,02 %).
3. **Sem depender da sorte do texto**: com as ligaduras desligadas, o novo texto expôs um empate no limite (itálico,
   800 px/24 px: uma linha da Gelasio cabe com 0,03 px de sobra e a mesma linha na Georgia passa por 0,17 px — o Ó do
   itálico é 13,7 milésimos de em mais estreito). A igualdade EXATA de linhas ficou só no critério do PLANO_F8
   (1.600 px/24 px); em toda caixa vale a medida CRUZADA (`breakMismatch` em `edge-metrics.ts`: cada linha de uma
   fonte medida, com os mesmos tokens, na outra; ≤ 1 px; medido ≤ 0,17 px na varredura e > 66 px nos controles) e a
   pior linha passou a comparar os MESMOS tokens nas duas fontes (vale mesmo se as quebras diferirem). O modelo é
   conferido contra o próprio Edge (`selfMismatch` ≤ 0,5 px; medido ≤ 0,07).
4. **Textos sem exagero** (minor): o comentário de `DEFAULT_SUBSTITUTIONS.Georgia`, esta tabela e o
   `docs/DEPENDENCIAS.md` diziam "mesmas larguras de avanço" e "Δ 0 %". Agora: larguras praticamente iguais, com a
   lista dos glifos que diferem (tabela acima) e o Δ medido em vários textos e caixas.

**Pedidos (ao arquiteto de plantão).**

1. Se preferir os testes no Edge em grupo à parte: um `packages/fonts/vitest.e2e.config.ts` (`fonts-e2e`) na lista de
   projetos do `vitest.config.ts` da raiz; o arquivo é `f8-georgia-edge.test.ts` (desde a correção final cada `it`
   com o navegador tem o seu prazo de 120 s, então o projeto comum também é seguro; o arquivo leva ~10 s de testes
   sob carga + até 15 s do fechamento do Edge).
2. O `THIRD_PARTY.md` traz o hash do `package-lock.json` (`1f7ef2d8bcb2df7c` agora, já com o marco 0 do S0): qualquer
   mudança posterior no lock pede regerar (`node tools/privacy/src/cli.ts third-party`).

**O que a F8.11 descobriu que a engine ainda precisa** (com medida; nada disso foi feito aqui):

- **Subconjuntos além de latin/latin-ext:** o build publica só `latin` + `latin-ext` de TODA fonte livre, e o
  `latin` do Google Fonts não inclui `→ ← ♥ ★ ♪` (U+2192 fica de fora; U+2191/2193 entram). Medido com o
  `glyphCoverage`: as 24 famílias livres cobrem 10/15 de `→←♥★♪…“”—–•°ªº€` — inclusive a **Noto Sans Symbols 2**,
  a substituta da Segoe UI Symbol/Webdings, cujos símbolos estão no subconjunto `symbols`, que nunca é publicado. Esses
  caracteres saem com a fonte do aparelho. Proposta: subconjuntos extras por família em `WEB_FONTS` (ex.
  `symbols` para a Noto Sans Symbols 2), usados pelo build e pelo pacote portátil.
- **Aviso de cobertura no Verificar/build:** `glyphCoverage` existe; falta o Verificar (ou o build, que roda em Node)
  avisar "N caracteres do jogo saem com a fonte de reserva" por família (o "relatório de cobertura de glifos" do
  backlog da F9). No editor (navegador) precisaria de uma tabela de cobertura gerada no build.
- **Genérica da substituta:** sem `generic` na fala (texto feito no editor), a pilha é "Gelasio, Georgia,
  sans-serif": se a web font falhar num Android (sem Georgia), cai numa SEM serifa. `FontSubstitution`/`WEB_FONTS`
  poderiam dizer a categoria (o `metadata.json` do Fontsource já traz `category: serif`).
- **Texto dentro de imagens SVG:** um `<text font-family="Georgia, serif">` num asset SVG (mapa, diagrama) é desenhado
  pelo `<img>`, que NÃO enxerga as web fonts da página: sai na Georgia do Windows e na reserva do Android, e a
  substituição do projeto não vale ali. Falta o Verificar avisar SVG com `<text>` em família proprietária/sem
  substituta (ou o build trocar a família pela substituta e embutir a face), ou o autor montar o texto como objeto.
- **Um leitor de tabelas de fonte só:** `tools/privacy/src/fonts.ts` tem outro leitor de WOFF/WOFF2 (para `name` e
  `OS/2`); poderia usar o `fontTable` daqui.
