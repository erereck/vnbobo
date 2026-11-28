# Plano da F4 — editor v1, tarefas paralelas por agente

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Para disparar os agentes da trilha do editor (antecipada pela DECISOES #19). Mesma linha do
> `docs/PLANO_F0.md`: cada tarefa tem DONO (pastas que só ela edita), dependências, critérios de pronto
> MEDIDOS e testes esperados. Leia antes de qualquer tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#3, #6, #11,
> #12, **#19**), `docs/ARQUITETURA.md`, `docs/FORMATO.md`, `docs/DIRECAO.md`, `docs/VERIFICACAO.md`,
> **`docs/EDITOR.md`** (a especificação; §16 e §17 = o que mudou nas duas revisões adversariais) e
> `packages/editor/CONTRACT.md` (a SUA seção).

## 0. Estado de partida (E00, arquiteto do editor — FEITO e REVISADO em DUAS rodadas, 12–13/10/2026) e ondas feitas

- `packages/editor`: app Vite + React 19 + Fluent UI v9 (`npm run dev -w @novelo/editor` →
  http://localhost:5175/?project=local/subteste&chapter=ep3), `tsconfig.json` + `tsconfig.src.json`
  (pureza), projeto `editor` do Vitest (happy-dom), dependências JÁ instaladas (`docs/DEPENDENCIAS.md`).
- **Documento + comandos + desfazer/refazer REAIS** (`src/doc/`): `EditorDoc` normalizado e congelado,
  comandos Immer com patches e AVISOS (`ctx.warn`), história com coalescência e PISO (`floorId`),
  seleção, hidratação de seções, gravação incremental (`changedSince` com `removed`), **slide visto
  com API de OPERAÇÕES** (`slide-view.ts`: `readObject` congelado, `patchObject` de chaves de topo,
  listas trocadas por inteiro — preparo da F5, com teste de contrato), **índice de referências**
  (`refs.ts`), **protocolos** de época, edição pendente e gravação por instantâneo (EDITOR §4.7).
  Comandos: novo (herda fundo, música, avanço e `kind`)/duplicar/excluir (redireciona saves só dos
  slides já gravados e, pela interface, links — sem laço; avisa a Pausa)/mover/ocultar slide,
  anotações, transformar/excluir/reordenar/renomear/ocultar/travar/duplicar objeto (cópia sem
  `identity`), texto (com `h` medido).
- **Abrir projeto** (`src/io/`): fonte do servidor local e em memória, abertura progressiva validada e
  CANCELÁVEL (a mais nova vence).
- **Servidor local** (`dev/project-server.ts`, plugin do Vite, SOMENTE LEITURA, só o próprio PC:
  loopback + `Host` local; `isTrustedWrite` pronto para o PUT do E02).
- **Janela**: faixa de opções ADAPTATIVA com o mapa COMPLETO do v1 (botões, controles ricos
  planejados, abas contextuais; Fonte e Parágrafo em linhas só com ícone — N/I/S; recolhe por
  prioridade), registros por arquivo de tarefa (`*.commands.ts`, `*.ribbon.tsx`, `*.menu.ts`,
  `*.overlay.tsx`, `*.bottom.tsx`, `panes/*/pane.tsx`, `canvas/layers/*`, `canvas/tools/*`), atalhos
  com PERFIL de teclado (PowerPoint em português — padrão — ou em inglês), escopo e roteamento por
  foco, janelas modais pelo store (`openModal`), teclas do navegador seguradas, aviso de saída,
  Backstage modal, miniaturas virtualizadas com seções, palco com `@novelo/render` (buffer duplo,
  camadas e ferramentas), Painel de Seleção, Anotações (protocolo de edição pendente), barra de status
  com zoom.
- **Portão** verde (`npm run gate -- editor --paths packages/editor`): 11 arquivos, 119 testes (com o
  SUB real copiado para pasta temporária). **Fumaça no Edge** (`npm run e2e -w @novelo/editor`, sobre o
  BUILD DE PRODUÇÃO e uma CÓPIA do projeto; mediana de 3, carga 20–39 %): abre o ep3 importado (1º slide
  em 1,67 s, tudo em 3,8 s), Ctrl+D medido dentro da página (store 13 ms, palco 41 ms, miniatura 50
  ms), PageDown 23 ms, Ctrl+Z, F5/Ctrl+R/Ctrl+S/Ctrl+B/Ctrl+P/F12/Alt+← segurados, a 1280 × 650 e a
  1366 × 768 nenhuma aba rola e a Página Inicial recolhe só Organizar e Edição, 0 textos internos no
  JS e na tela do build, aviso de saída armado, 0 erros de console/HTTP.

### Fim da ONDA A (W4 → W5, 13–15/10/2026; consolidada pelo arquiteto de plantão em 15/10)

**E01, E02, E03, E04, E05, E07 e E09 FEITOS**: implementação (W4), revisão adversarial, consolidação W5 e correção final
com verificação independente (relatórios em `local/.cache/w5/` e `local/.cache/w4state/`; o detalhe está na seção de
cada tarefa no `packages/editor/CONTRACT.md`). Portão do pacote: 47 arquivos / 645 testes; portão GLOBAL verde (`npm test`: 150 arquivos / 2.660 testes).

| Tarefa | Entregue (resumo) | Fica em aberto (dono) |
|---|---|---|
| E01 núcleo | transação, seções, assets, projeto, reparentar com matriz de mundo, `deleteLinkPlan`, regra "uma mensagem por gesto"; teste de propriedade no SUB (851 comandos; modo estrito verde) | `rebaseProject(id)` no store (pedido 8 do E02) — adiado, o contorno do E02 fica |
| E02 persistência | salvar incremental (só seção + patch), diário/recuperação (com reserva síncrona no `pagehide`), trava entre abas, em migração × `owned`, Salvar como sem entrada na história, pasta do computador (OPFS/handle), modelos, lançador e pacote portátil (zip 54,7 MB; editor na tela em 6–21 s sem Node no PATH) | registros MANUAIS (PC sem Node, pessoa sem terminal, pasta real no Edge) e a re-medida do Salvar do SUB com a máquina ociosa → E14 |
| E03 janela | faixa adaptativa medida (etapas reais, 1280/1366 sem rolar), KeyTips (inclusive grupo recolhido e espiada da faixa recolhida), Opções (seções de outras tarefas recebem o OK), Acesso Rápido, código Alt (numpad) livre, celular 800×360 sem cortar | tabela de atalhos pt e letras das KeyTips (pergunta 6); menu de contexto pelo teclado nas outras regiões, foco de volta depois do Esc, dica que engole o 1º Esc (pedidos do E04) → pendências abaixo |
| E04 miniaturas | faixa e Classificação virtualizadas (p95 18,8 ms no SUB), seções, arrastar com ocultos, Localizar/Substituir, SlidePicker, menu de contexto pelo teclado nas duas listas | p95 da Classificação = 88 ms (pendência registrada); "Selecionar todos os slides" (pedido do E05) → pendências abaixo |
| E05 palco | seleção/transformação exatas (erro ≤ 0,0005 pt), arrastar a 18,2 ms (p95) num slide de 173 objetos, alças com rotação/espelho/grupo, Cortar, toque (alvo de 44 px, objeto fino), guarda de teclado do palco | `presetAdjustHandles`/`paintedAt` nos pacotes de baixo (contornos locais conferidos) |
| E07 Painel de Seleção | lista em < 100 ms (p95 77,7 ms) no slide de 173 objetos, reordenar = palco, renomear/ocultar/travar, grupos, recusa que mudaria o Transformar, toque longo | `morphContentKey` × ordem dos filhos → E10 |
| E09 texto rico | mapeamento `TextBody` ⇄ editor (23.242 corpos dos 3 jogos, 0 diferenças), edição no lugar (uma pilha de desfazer, rebase com troca de fora), atalhos dos 2 perfis, autoajuste medido, digitar p95 40 ms | Selecionar Tudo da faixa selecionar o TEXTO em edição → E14 |

Pedidos pendentes de todas as tarefas: decididos em `docs/CONTRATO_MUDANCAS.md` ("Pedidos da W5"). Aplicados pelo
arquiteto na W5: `novelo import` reimporta pasta "em migração" (preserva `editor.json`/`patches/`),
`@novelo/assets/color-ops` (puro), `@novelo/{modules,verify}` + `@novelo/cli` (dev) declarados no editor, `launcher`/
`templates` no typecheck, `testTimeout` 60 s, `INTERNAL_TEXT` com o modelo `tarefa ${…}`, `flushPending` antes do
Substituir/Substituir Fonte, KeyTips × "começar a digitar", EDITOR §3.6 com a medida do Ctrl+N/T/W.

**Pendências da onda A** (W6: passaram à **lista de entrada do E14**, seção E14 — o arquiteto de plantão não as pegou
na onda B; cada uma com o pedido de origem no CONTRACT): menu de contexto pelo TECLADO no palco e no Painel de Seleção reconhecido pela
tecla (modelo: `thumbnails/keyboard-menu.ts`); foco de volta ao elemento depois de fechar o menu com Esc; a dica do
botão que engole o 1º Esc; "Selecionar todos os slides" (Ctrl+T/Ctrl+A) com o foco nas miniaturas; Selecionar Tudo
da faixa com texto em edição (conferir o foco que o menu do Fluent devolve); assinantes largos do store nos controles
da faixa (`canvas.ribbon.tsx`, `font/paragraph.ribbon.tsx`, `thumbnails.ribbon.tsx`); a fumaça (`e2e/smoke.ts`)
fechar as janelas depois do F12.

### Fim da ONDA B (W6, 15–16/10/2026; consolidada pelo arquiteto de plantão em 16/10)

**E06, E08, E10, E11, E12, E13 e E15 FEITOS**: implementação, verificação independente e correção final (relatórios em
`local/.cache/w6/`; o detalhe — feito, medido, desvios, pendências — está na seção de cada tarefa no
`packages/editor/CONTRACT.md`). Os pedidos de todas foram decididos pelo arquiteto de plantão em
`docs/CONTRATO_MUDANCAS.md` ("Pedidos da W6") e os que destravavam critério foram APLICADOS (tabela "W6" lá). Portão do
pacote: 80 arquivos / 1.029 testes, todos verdes (rodada global de 16/10, 04h20); portão GLOBAL verde (16/10, 04h20: `npm run typecheck` 23 configurações ok, `npm test` 186 arquivos / 3.077 testes + 3 pulados em 258 s, `npm run lint` ok; logs em `local/.cache/w6/oncall/`).

| Tarefa | Entregue (resumo) | Fica em aberto (dono) |
|---|---|---|
| E06 guias/organizar/área de transferência | "semelhante" (as 798 caixas do JANTAR a partir de uma, 1 desfazer), Agrupar/Desagrupar (mundo < 1e-6), Alinhar/Distribuir, copiar/recortar/colar objetos e slides com assets (inclusive em OUTRO projeto, com variáveis, faixas, fontes e minigames quando dá), recortar+colar slide = MOVER (links de entrada, início/Pausa e capa voltam), Colar Especial, Pincel de Formatação, guias fixas e réguas; **guias inteligentes encaixando no produto** (W6: ativação aplicada pelo arquiteto) | guias de desenho no projeto (formato, F5); colar objeto com a animação dele (E10/F5); menu do palco vazio conferir no E14 |
| E08 inserir/formatar/música | Formas (galeria por categoria, desenhar arrastando), Caixa de Texto, Imagens (hash, colar, arrastar), Áudio, Forma Livre, Formatar Forma/Imagem/Plano de Fundo (preenchimentos, contorno, efeitos, tamanho em cm, texto alternativo), Cor/Correções/Cor Transparente (`colorOps`, assadas no navegador até o servidor ter a variante), Definir como Plano de Fundo, Reproduzir em Segundo Plano/Músicas; W6: Formatar em TODOS os semelhantes só com a propriedade mexida | `useBgFill` no "Aplicar a Todos" (formato, F5/V01); cores do disco numa PASTA do computador "aproximadas" (F7) |
| E10 transições/animações | aba Transições (galeria, Opções, Duração, Avançar Slide com a regra do toque, Aplicar a Todos, Visualizar), Painel de Animação (Iniciar/Duração/Atraso relativos, reordenar — alça de 44 px no toque —, Reproduzir pelo amostrador do runtime), Pincel de Animação (inclusive nos semelhantes), 13 presets da contagem + Linhas = importados (485/485 recriados pelos comandos); W6: Esc desarma o pincel, `morphContentKey` sem a ordem dos filhos | Trajetória personalizada (`path:0`, 27 efeitos — "Personalizada" só tempo/ordem); controle Som da faixa; rolagem automática do painel |
| E11 camada sem código | Link (Ctrl+K), Configurações de Ação, lista de ações com o catálogo inteiro, "Quando…", Ao Entrar/Sair, Recebe Toque, regras do `ui` e do menu (inclusive link de TRECHO), Variáveis (renomear com aliases, correções de saves antigos), Área de Toque, Rótulo de Variável, Campo de Texto; `e2e/E11-jantar-patterns.ts` 13/13 em 4 execuções | link de trecho = 2 entradas (sessão de texto, F5); `flow.tapAnywhereMenu` no `@novelo/verify` (F6; o editor avisa pela regra local) |
| E12 prévia e celular | F5 (início do capítulo)/Shift+F5/Do Começo do Jogo numa prévia em memória (sem gravar), Esc volta ao slide e ao foco de antes, "Ver como celular" 800 × 360, Jogar no Celular (QR, token, SSE, edição sem gravar no celular em < 1 s, aviso de rede Pública/firewall já na abertura); 100 aberturas sem vazar; W6: "Ver como Celular" na faixa | QR lido por um Android de VERDADE (manual, E14); `novelo preview --host` na CLI (F7) |
| E13 verificar e publicar | Verificar Jogo num Worker (SUB em 758 ms, textos de jogador sem jargão, clique leva ao objeto), Converter links relativos dos HUBS, Publicar (pasta de trabalho por build, versão do conteúdo fora do desfazer, recusa com texto de jogador), Colocar na internet (4 hospedagens com limites conferidos) + .zip; W6: Arquivo › Publicar e **Publicar no pacote portátil** (`e2e/E02-portable.ts`: zip de 55,1 MB, o servidor com o Node do pacote e SEM o do sistema no PATH, Arquivo › Publicar `done` em 2,75 s — 32 arquivos, 1,1 MB) | subir de verdade numa hospedagem com a pasta e com o .zip (manual, E14); `danglingRefs`/`patches/editor.json` no build da CLI (contorno medido) |
| E15 Fala v0 | Personagens, Falante (Ctrl+1..9 e Jogo › Fala), aba Fala ao lado das Anotações (Enter = Nova Fala), Marcar como Caixa de Fala/Nome do Falante para os importados; 20 falas com 1 ação (mesmo falante) e 2 (troca) medidas no Edge; Ctrl+Enter dentro do texto em edição; W6: Ctrl+1..9 nunca chegam ao navegador | alvos da aba Fala < 44 px no toque (pergunta 9: o editor é do PC); renomear personagem não muda etiquetas já escritas; o roteiro do E14 reaproveita `e2e/E15-speech.ts` |

Aplicados pelo arquiteto na W6 (registro: `docs/CONTRATO_MUDANCAS.md`, "W6"): guias inteligentes ativadas
(`tools/select.ts` + `canvas/snap.ts`), testes do E03 que seguravam o portão de todas as tarefas (`app.test.tsx`,
`commands-ui.test.ts`), servidor local sem lembrar a variante de cor desconhecida e com o original em `no-store`,
"Recuperar…?" que não aparece só com bytes sem uso, Formatar em todos os semelhantes, Ctrl+1..9 segurados, "Ver como
Celular" na faixa, Arquivo › Publicar, Esc do Pincel de Animação, `morphContentKey` sem a ordem dos filhos (runtime),
`@novelo/cli/site` + o Publicar no pacote portátil, `fflate` declarado, `launchEdge({ args })`.

### Fim da ONDA C (W7, 16/10/2026; consolidada pelo arquiteto de plantão em 16/10) — F4 FEITA no que é automatizável

**E14 FEITO** (implementação, verificação independente `needs_fixes` com 2 majors + 5 minors e correção final, todos
corrigidos; relatórios em `local/.cache/w7/E14.*.json`, saída dos roteiros em `local/.cache/editor/E14/` e
`E14-finalfix/`; o detalhe — feito, medido, desvios, pendências — está na seção E14 do `packages/editor/CONTRACT.md`).
Com ele **todas as tarefas do editor v1 (E00–E15) estão ENCERRADAS**. Portão do pacote: **84 arquivos / 1.060 testes**
(83 / 1.056 do E14 + o teste do lançador do arquiteto); portão GLOBAL verde (16/10, 08h40–08h45: `npm run typecheck`
23 configurações ok, `npm test` 192 arquivos / 3.127 testes + 3 pulados em 278 s, `npm run lint` ok; logs em
`local/.cache/w7/oncall/`). A 1ª rodada do portão global estava VERMELHA em 2 pontos, corrigidos pelo arquiteto
(`docs/CONTRATO_MUDANCAS.md`, "W7"): o `logic-real` do importador com as 249 caixas das cartas da W7 e o `lint` com a
pasta `editor-cache/` que o teste do Publicar do JANTAR real passara a deixar na raiz do repositório.

| Critério do E14 ("Pronto quando") | Situação |
|---|---|
| roteiros verdes 3 vezes seguidas | **cumprido**: `node packages/editor/e2e/run-all.ts --rounds 3 --perf` = 19/19 (fumaça; engenharia 10/10; jogo do zero 20/20; teclado 15/15; novatos 11/11; pacote portátil 12/12; desempenho 14/14), depois da correção final (16/10, ~08h05–08h17, carga 14–37 %) |
| 20 falas: ≤ 1 ação por fala do MESMO falante, ≤ 2 na troca | **cumprido**: 1 (Enter) e 2 (Enter + Ctrl+1/2), contadas DENTRO da página, 3× (no PowerPoint: ~3 e ~15) |
| 1ª fala em < 1 min a partir do modelo | **cumprido no roteiro** (4 ações; o novato roteirizado escreve uma fala nova em 5–7 cliques, ~24–28 s pelo KLM); falta o relógio de uma PESSOA (`docs/TESTE_COM_PESSOAS.md`) |
| cada tarefa do teste com pessoas sem consultar documentação | **MANUAL, não feito**: o Erick e o amigo não estavam disponíveis; as 5 tarefas de cada um foram roteirizadas como NOVATOS (só faixa e menus, 0 atalhos) — o caminho existe e tem 4–18 cliques; o roteiro para pessoas está em `docs/TESTE_COM_PESSOAS.md` |
| metas da §6 | **cumpridas** (EDITOR §6, "Medido no fim da F4"): 1º slide 1,02–1,04 s, Verificar o SUB 745–984 ms, Salvar o SUB 149–182 ms, Edge 1,31–1,32 GB |
| portão GLOBAL verde; CHANGELOG e docs | **cumprido** (W7) |

Correção final (achados do verificador independente): o placar (Rótulo de Variável) nasce legível pelo contraste com
o fundo e a Página Inicial › Fonte formata o rótulo; **Ctrl+B (Salvar do perfil português) com o texto EM EDIÇÃO salva**
(no disco em 114–214 ms); o menu do botão direito de uma forma cabe num laptop (16–17 itens, ≤ 670 px, sem itens que não
valem); "Nome do jogo" seleciona o sugerido e Recentes acompanha o título; o Publicar do pacote respeita o `--cache`;
setas ▾ de Fonte/Tamanho com nome pt-BR. Pendências da onda A (lista de entrada, item 2): TODAS fechadas.

Aplicados pelo arquiteto na W7 (registro: `docs/CONTRATO_MUDANCAS.md`, "W7"; pedidos do GUIDE): lançador do repositório
que monta o editor de novo quando o código mudou e dá ao "Jogar no Celular" o player EM DIA (`launcher/freshness.ts`,
`novelo.ts`); pacote portátil com o player em dia e o guia `COMO_USAR.txt` dentro (`package.ts`); `npm run editor` e
`npm run portatil`; o `PUBLICAR.md` do kit com `--bind 127.0.0.1` e os avisos do Pages.

**O que falta para a F4 inteira (MANUAL — Erick):** o teste moderado com pessoas (as 5 tarefas, ele e o amigo) e os
registros com aparelho/hospedagem de verdade — QR lido por um Android de verdade, subir numa hospedagem (pasta e
.zip), PC sem Node pelo `Novelo.cmd`, pasta real do computador no Edge (`docs/TESTE_COM_PESSOAS.md`). Os achados viram
tarefas novas (as E01–E15 estão encerradas: pedido ao arquiteto de plantão).

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos, fixtures
sintéticas, nada de `npm install`, nada de commit). Específicas do editor:

1. **Toda mudança do projeto é um comando do documento** (`DocCommand`, EDITOR §4.2) num arquivo
   `src/doc/commands/<área>.ts` da SUA tarefa (quem usa importa DIRETO dele — não há barril). Nada de
   mutar `doc` fora de comando; nada de estado editável fora do store. Listas grandes do rascunho:
   troque por inteiro (`x = [...]`), não `splice` (um patch por índice); lugares de slide pelo
   documento ORIGINAL (`placeOf(baseDoc(draft).project)`). Efeito colateral que o usuário precisa
   saber: `ctx.warn('…')` (a barra mostra só se o comando foi aplicado).
2. **Botões e atalhos**: entregue `UiCommand`s num arquivo SEU `src/commands-ui/<área>.commands.ts`
   (exporta `COMMANDS`; o registro recolhe sozinho). Use o MESMO ID do comando planejado
   (`PLANNED_COMMANDS` em `builtin.ts`) — com os MESMOS `keys`/`keysByProfile` (perfis português e
   inglês, EDITOR §3.6) — para o botão da faixa passar a funcionar sem editar `tabs.ts` nem
   `builtin.ts`. Atalho repetido: `scope` (prioridade) + `keyWhen(env, tecla)` (foco) — nunca dependa
   da ordem de arquivo; o teste "nenhum par (tecla, escopo) repetido sem `keyWhen`" roda nos dois
   perfis. Escopo `textEdit` só com `keyWhen` em `view.editingText`. Item NOVO na faixa = pedido ao E03.
3. **Controles ricos da faixa** (combo, galeria, botão dividido, menu, caixa numérica, caixa de
   seleção): `src/<área>/<nome>.ribbon.tsx` exportando `RIBBON_CONTROLS` com o ID planejado de
   `PLANNED_CONTROLS` (`ribbon/controls.ts`). **Menus de contexto**: `src/<área>/<nome>.menu.ts`
   exportando `MENU_ITEMS` (`app/menus/contrib.ts`).
4. **Painéis**: `src/panes/<nome>/pane.tsx` exporta `PANE` (recolhido por `TaskPane.tsx`; os IDs do v1
   já existem em `TaskPaneId`). **Janelas e sobreposições** (Localizar, Link, Configurações de Ação,
   Salvar como, prévia, QR): `src/<área>/<nome>.overlay.tsx` exportando `OVERLAYS`; enquanto modal,
   `store.openModal(id)` (o "fechar" no cleanup) — os atalhos do documento param sozinhos. **Abas da
   área inferior** (ao lado das Anotações): `src/<área>/<nome>.bottom.tsx` exportando `BOTTOM_PANES`.
   Nada disso edita `App.tsx`, `Shell.tsx` ou `shortcuts.ts`.
5. **Palco**: desenhe por uma CAMADA (`src/canvas/layers/<área>.tsx` → `LAYER`) e trate o ponteiro por
   uma FERRAMENTA (`src/canvas/tools/<área>.ts` → `TOOL`); use `useCanvas()` (`view()`,
   `suspendRerender()`, `screenToSlide()`) — EDITOR §5.7. Não edite `SlideCanvas.tsx`.
6. Ícones: importe o átomo direto (`@fluentui/react-icons/svg/<nome>`) no seu arquivo; `icons.ts` é do E03.
7. Depois de CADA comando os testes conferem `validateProject` + `validateSectionFile` +
   `checkProjectIntegrity` sobre o que seria gravado (`sectionFiles(doc)`), e desfazer devolve o
   documento igual (`toEqual`).
8. Testes de React: `test/<área>*.test.tsx` (happy-dom; importar o Fluent custa ~5 s — junte os casos
   num arquivo por área). Testes puros com `// @vitest-environment node` na 1ª linha. Dados reais:
   COPIE para uma pasta temporária (outros agentes reimportam `local/projects`; ver `io-open.test.ts`).
9. **Cenário no Edge**: `e2e/<tarefa>-<nome>.ts` usando `e2e/support.ts` (`startEditor` em porta livre
   — `{ build: true }` para TODO critério de desempenho; o servidor de desenvolvimento mede 3–5× pior
   e fica para cenários funcionais —, `copyLocalProject(id)` para dados reais, `launchEdge`,
   `watchProblems`, `waitOpened`, `measureInPage`, `scanBuild`, `outDirFor('<tarefa>')` →
   `local/.cache/editor/<tarefa>/`). Pastas do computador entram por handle do OPFS injetado (E02).
10. **Slide visto** (EDITOR §4.6): fora de `src/doc/` ninguém lê `slide.objects` CRU para desenhar,
    selecionar ou editar — use `viewSlide`; comandos acham, editam, inserem, reordenam e removem objeto
    SÓ pelas OPERAÇÕES `readObject`/`placeOfObject`/`childrenOf` (leitura congelada), `patchObject`
    (chaves de TOPO, valor inteiro — nunca `o.fill.color = …`), `insertObjects`/`insertObjectsAfter`/
    `reorderObjectsIn`/`removeObjectsIn` (listas inteiras). `test/doc-contract.test.ts` varre o fonte.
11. **Edição pendente** (EDITOR §4.7): todo campo que guarda texto digitado fora do documento registra
    `registerFlush` e despacha com coalescência após ~500 ms sem digitar + no flush. Gravar = sempre
    `saveSnapshot()` → … → `markSaved(snapshot)`.
12. **Estado de visão**: campos do v1 já existem em `ViewState`; o resto em `view.ext[<área>]` com
    acessor tipado no seu arquivo (`setViewExt`). Não peça campo ao E01.
13. **Desempenho**: medir no BUILD DE PRODUÇÃO, dentro da página (`measureInPage`; Long Tasks/Event
    Timing), p95, mediana de 3 execuções, registrando a carga da máquina (EDITOR §6). Limites do portão
    são folgados; as metas valem para máquina ociosa.
14. Interface em pt-BR com os nomes do PowerPoint; medidas em cm na interface; nada de número de tarefa
    ou caminho de documento no build do usuário (`pendingNote`/`import.meta.env.DEV`; a fumaça varre o
    JS e a tela do build); DECISOES #19: não gastar esforço com paridade de pixel.
15. Portão da tarefa: `npm run gate -- editor --paths <seus caminhos>`.

## 2. Ondas

```
E00 ESQUELETO (feito e revisado) ─┬─► ONDA A (já pode começar, em paralelo)
                                  │    E01 NÚCLEO DO DOCUMENTO      E02 PERSISTÊNCIA        E03 JANELA E FAIXA
                                  │    E04 MINIATURAS E SEÇÕES*     E05 PALCO: TRANSFORMAR  E07 PAINEL DE SELEÇÃO*
                                  │    E09 TEXTO RICO (mapeamento + faixa Fonte/Parágrafo; edição no lugar após E05)
                                  │
                                  ├─► ONDA B (depois das dependências)
                                  │    E06 GUIAS/ORGANIZAR/ÁREA DE TRANSF./SEMELHANTES (E05)
                                  │    E08 INSERIR, FORMATAR E MÚSICA (E05, E03, E01 assets, E02 PendingAssets)
                                  │    E10 TRANSIÇÕES E ANIMAÇÕES (E05; "semelhante" do E06)
                                  │    E11 CAMADA SEM CÓDIGO: LINK, AÇÃO (E03, E04, E08)
                                  │    E12 PRÉVIA F5 E CELULAR (T10, T11, E02)     E13 VERIFICAR E PUBLICAR (T11 CLI, E02)
                                  │    E15 FALA V0 (E09 mapeamento, E01 projeto, E06 "semelhante", E02 modelo)
                                  │
                                  └─► ONDA C: E14 INTEGRAÇÃO E ACEITAÇÃO DA F4 (Edge, desempenho, pessoas reais)
(arquiteto do editor de plantão: pedidos, CONTRACT, integração, portão do pacote)
```

Dependências DENTRO da onda A (marcadas `*`): **E04 ← E01** (seções: `commands/sections.ts`; até lá o
menu de seção fica planejado), **E04 ← E02** só para a rota `?w=` (miniaturas reduzidas; o resto do
E04 não espera) e **E07 ← E01** (reparentar preservando a matriz de mundo: `commands/objects.ts`;
antes ficava no E06, onda B). Na onda B: **E08 ← E01** (comandos de asset) e **E02** (`PendingAssets`,
EDITOR §8.6); **E10 ← E06** (`doc/similar.ts` para o Pincel de Animação). Dependências "macias": E05
entrega arrastar com `dispatch` no fim do gesto mesmo antes da transação do E01; E09 começa pelo
mapeamento puro e pelos botões (sobre a forma selecionada) e só depois monta o editor no lugar (camada
`html` + gancho de duplo clique da ferramenta `select` do E05); E11 usa o `SlidePicker` do E04 — até
lá, uma lista simples — e a ferramenta de inserir do E08 para as áreas de toque; E15 usa o
`SlidePicker`/miniaturas como estão e o "semelhante" do E06 (até lá, só o `role` do modelo).

**W5 (15/10/2026): ONDA A FEITA — a ONDA B pode começar já, as 7 em paralelo.** O que cada uma pede da onda A e
das tarefas da F0 está no código (conferido pelo arquiteto de plantão):

| Tarefa | Depende de | Situação |
|---|---|---|
| E06 | E05 | pronto: `canvas/api.ts` (camadas/ferramentas), `transformOnCanvas`, `fitGroupBoxes`/`tightGroups`/`groupsAbove`/`parentsOf` e `placementFromMatrix` do E01 (manter as assinaturas — pedido do E05); trazer também os ÍCONES dos comandos de Organizar (pedido 2 do E03) |
| E08 | E05, E03, E01 assets, E02 `PendingAssets` | pronto: `doc/commands/assets.ts` (E01), `io/pending-assets.ts` (E02, carrega no Node), `@novelo/assets/color-ops` puro (W5), pontos de extensão do palco para as SUAS ferramentas `insert`/`draw`, controles planejados da faixa |
| E10 | E05, E06 (`doc/similar.ts`) | começa pelo painel/comandos; o Pincel de Animação espera o "semelhante" do E06; decidir o `morphContentKey` × ordem dos filhos (pedido 6 do E07, medindo nos 3 jogos) |
| E11 | E03, E04 (`SlidePicker`), E08 (ferramenta de inserir) | pronto pelo E03/E04 (`SlidePicker`, `slideLabel`); áreas de toque esperam a ferramenta do E08 |
| E12 | T10, T11, E02 | pronto: `createGame` com fonte em memória e início de capítulo (T10), `startPreviewServer`/`serveStatic` (T11), `@novelo/modules` declarado no editor (W5: `modulesForProject(project, { include: 'beta' })`); `dev/preview-route.ts` é do E12, montado pelo E02 como o `publish-route` |
| E13 | T11 (`buildSite` por função), E02 | pronto: `@novelo/verify` (Worker) e `@novelo/cli` (dev, para `dev/publish-route.ts`) declarados no editor (W5); o build recusa projeto com patch obrigatório não aplicado (`checkPublishable`) — o SUB e o Salve importados só publicam depois da reimportação da G8 |
| E15 | E09, E01, E06, E02 (modelo) | pronto: mapeamento `TextBody`/autoajuste do E09, personagens em `commands/project.ts`, modelo "Novela visual" com `role` `dialogue`/`speaker` marcado; o "semelhante" entra quando o E06 entregar |

Pedidos a tarefas ENCERRADAS (E01–E05, E07, E09) vão ao arquiteto do editor de plantão (que aplica ou encaminha);
mudança de interface nos contratos compartilhados continua sendo anunciada no CONTRACT antes.

**W6 (16/10/2026): ONDA B FEITA (E06, E08, E10, E11, E12, E13, E15 — §0, "Fim da ONDA B") — a ONDA C (E14) pode
começar já**, com a lista de entrada da seção E14. Todas as tarefas da onda A e da onda B estão ENCERRADAS: pedidos a
qualquer uma delas vão ao arquiteto de plantão.

**W7 (16/10/2026): ONDA C FEITA (E14 — §0, "Fim da ONDA C")** no que é automatizável. Todas as tarefas do editor v1
estão ENCERRADAS; o que falta da F4 é MANUAL (teste com pessoas e aparelho real — `docs/TESTE_COM_PESSOAS.md`). A
próxima trilha do editor é a F5 ("Depois do v1", abaixo), detalhada quando o Erick der a volta do teste com pessoas.

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `src/doc/{model,command,history,store,selection,ids,refs,slide-view,transaction}.ts`, `src/doc/commands/{slides,objects,sections,assets,project}.ts`, `test/doc-*.test.ts` | E01 |
| `src/io/**` (inclusive `pending-assets.ts`), `dev/**` (menos `dev/publish-route.ts` e `dev/preview-route.ts`), `launcher/**` (lançador e pacote portátil), `templates/**` (modelos sintéticos do Novo projeto), `src/app/StartScreen.tsx`, `src/app/backstage/**`, `src/commands-ui/file.commands.ts`, `test/io-*.test.ts`, `test/dev-server*.test.ts` | E02 |
| `src/main.tsx`, `src/app/{App,Shell,env,theme,extensions,preferences}.*`, `src/app/menus/**`, `src/ribbon/**`, `src/status/**`, `src/panes/TaskPane.tsx`, `src/commands-ui/{registry,shortcuts,icons,builtin,helpers}.ts`, `src/commands-ui/glyphs.tsx`, `src/commands-ui/shell.commands.ts`, `test/app*.test.tsx`, `test/commands-ui*.test.ts` | E03 |
| `src/thumbnails/**`, `src/commands-ui/{thumbnails,find}.commands.ts`, `test/thumbnails*.test.*`, `test/find*.test.*` | E04 |
| `src/canvas/**` (menos `snap*`, `guides/**` e as camadas/ferramentas de outras áreas abaixo), `src/canvas/layers/selection.tsx`, `src/canvas/tools/{select,crop}.ts`, `src/doc/commands/canvas.ts`, `src/commands-ui/canvas.commands.ts`, `test/canvas-*.test.*` (menos `canvas-snap*`) | E05 |
| `src/canvas/snap*.ts`, `src/canvas/guides/**`, `src/canvas/layers/guides.tsx`, `src/clipboard/**`, `src/doc/similar.ts`, `src/doc/commands/arrange.ts`, `src/commands-ui/{clipboard,arrange}.commands.ts`, `test/{canvas-snap,clipboard,arrange,similar}*.test.*` | E06 |
| `src/panes/selection/**`, `src/commands-ui/selection.commands.ts`, `test/selection-pane*.test.*` | E07 |
| `src/panes/{format,music}/**`, `src/insert/**`, `src/music/**`, `src/canvas/tools/{insert,draw}.ts`, `src/canvas/layers/insert.tsx` (W6, pedido 2 do E08), `src/doc/commands/{format,insert,music}.ts`, `src/commands-ui/{insert,format,music}.commands.ts`, `test/{format,insert,music}*.test.*` | E08 |
| `src/text/**`, `src/canvas/layers/text.tsx`, `src/doc/commands/text.ts`, `src/commands-ui/text.commands.ts`, `test/text*.test.*` | E09 |
| `src/panes/animation/**`, `src/animation/**`, `src/transitions/**`, `src/canvas/layers/motion.tsx`, `src/doc/commands/{animation,transition}.ts`, `src/commands-ui/{animation,transition}.commands.ts`, `test/{anim,transition}*.test.*` | E10 |
| `src/panes/{actions,variables}/**`, `src/actions/**`, `src/canvas/layers/actions.tsx`, `src/doc/commands/{actions,variables}.ts`, `src/commands-ui/game.commands.ts`, `test/{actions,variables}*.test.*` | E11 |
| `src/preview/**`, `dev/preview-route.ts` (montado pelo E02 como o publish-route), `src/commands-ui/show.commands.ts`, `test/preview*.test.*` | E12 |
| `src/publish/**`, `src/verify/**`, `src/panes/verify/**`, `dev/publish-route.ts`, `src/doc/commands/verify.ts` (W6, pedidos 4 e 7 do E13), `src/commands-ui/publish.commands.ts`, `test/{publish,verify}*.test.*` | E13 |
| `src/speech/**` (inclusive `speech.bottom.tsx`, a aba Fala), `src/panes/characters/**`, `src/doc/commands/speech.ts`, `src/commands-ui/speech.commands.ts`, `test/speech*.test.*` | E15 |
| `e2e/smoke.ts`, `e2e/run-all.ts`, `test/perf-*.test.ts` | E14 |
| `e2e/support.ts` | arquiteto do editor (pedido para mudar; acrescentar função nova é livre) |
| `e2e/<tarefa>-*.ts` | a tarefa do prefixo |
| `docs/EDITOR.md`, `docs/PLANO_F4.md`, `packages/editor/{package.json,tsconfig*.json,vite.config.ts,vitest.config.ts,index.html,README.md}`, seção geral do `packages/editor/CONTRACT.md` | arquiteto do editor |

`src/<área>/<nome>.{ribbon,overlay,bottom}.tsx` e `src/<área>/<nome>.menu.ts` são do dono da pasta.
CONTRATOS compartilhados com dono de tarefa — `src/canvas/api.ts` (E05), `src/ribbon/{controls,tabs}.ts`,
`src/app/menus/contrib.ts` e `src/app/extensions.tsx` (E03), `src/doc/{store,slide-view,refs,command}.ts`
(E01): mudança de INTERFACE é
anunciada no CONTRACT.md antes (outras tarefas dependem); acrescentar é livre. Arquivos fora de
`packages/editor` (formato, render, runtime, geometria, assets, CLI, verify, configs da raiz):
**pedido**, nunca edição.

---

## E01 NÚCLEO DO DOCUMENTO — `src/doc/**` (núcleo)

- **Ler:** EDITOR §4.1–4.8, §8.7; FORMATO §3, §4, §10.4.
- **Fazer:**
  - **Transação** (`transaction.ts`): `begin(label)` → `preview(cmd, args)` (aplica sem história,
    devolve o documento de prévia) → `commit()` (UMA entrada com os patches somados) / `cancel()`; para
    gestos longos e diálogos (Formatar com "Cancelar").
  - Comandos de **seção/capítulo** (`commands/sections.ts` — o E04 depende disto): adicionar seção (slug
    único, arquivo `chapters/<cap>/<seção>.json`), renomear (título; o ID/arquivo só muda com "Salvar
    como"), mover, excluir (os slides vão para a seção anterior); capítulo: título, `start`,
    `pauseSlide`, `onEnd`, `kind`.
  - Comandos de **asset** (`commands/assets.ts`): acrescentar `AssetEntry` (hash já calculado), trocar
    imagem de um objeto, listar/limpar sem uso.
  - Comandos de **projeto** (`commands/project.ts`): título/versão/autores/capa, `player`
    (PlayerSettings), `fonts.substitutions`, `contentVersion` (+1 na publicação), **`characters`**
    (criar/editar/excluir personagem: nome, cor, ícone — a Fala v0 do E15 usa) — usados pelo
    Arquivo › Informações (E02) e por Jogo › Personagens (E15).
  - **Reparentar preservando a matriz de mundo** (`commands/objects.ts`: entrar/sair de grupo,
    recalcular a caixa do grupo) — usado por E05, E06 e E07.
  - **Links relativos** (EDITOR §8.7): depois de `newSlide`/`moveSlides`/`deleteSlides`, função pura que
    lista os `prev`/`next` EXPLÍCITOS cujo destino `resolveSequential` mudou na vizinhança + comando
    "Fixar destino antigo" (converte em `goto`, uma entrada).
  - **Índice de referências aquecido** em fatias ociosas depois da abertura (`refs.ts`; o 1º índice do
    SUB custa 250–650 ms de uma vez).
  - `deleteSlides` com destino escolhido ("redirecionar para…"); `duplicateSlides` entre capítulos.
  - **Teste de contrato do slide visto** (o E00 já criou `test/doc-contract.test.ts`: leitura
    congelada, 1 patch por lista, varredura dos comandos e de fora de `src/doc/`): ampliar a varredura
    a TODO `src/` (nenhum `.objects`/`.children` lido para editar fora de `slide-view.ts`) e a cada
    comando novo das tarefas (um teste gerado que roda cada comando de objeto num objeto de grupo e
    confere que só chaves de topo/listas inteiras mudaram).
  - **Teste de propriedade**: sequência aleatória (semente fixa) de 1.000 comandos sobre a fixture e
    sobre o SUB real (`skipIf`, cópia) → cada passo válido + integridade; desfazer até `canUndo()`
    falso = documento original (`toEqual`) com `historyLimit ≥ 1000` — ou, com o limite padrão (500),
    = o documento do PISO (`floorId`); refazer tudo = o final; `isDirty()` verdadeiro sempre que o
    documento ≠ o gravado.
- **Pronto quando:** propriedade passa nos dois; comando comum ≤ 50 ms e desfazer ≤ 50 ms no SUB (p95 em
  200 comandos; transformar 50 objetos hoje 1,8 ms); 1.000 slides: ocultar/excluir < 100 ms (hoje
  11–34/20–31 ms); 1ª exclusão com links < 100 ms depois do aquecimento; transação com 300 prévias +
  `commit` = 1 entrada, `cancel` = documento intacto; `changedSince` = exatamente as seções tocadas (e
  `removed` = os arquivos que saíram) em 20 cenários; inserir um slide antes de um hub com `prev`
  mostra o aviso e "Fixar" converte com um desfazer.
- **Testes:** `test/doc-*.test.ts` (acrescente `doc-transaction`, `doc-sections`, `doc-property`,
  `doc-contract`).

## E02 PERSISTÊNCIA — `src/io/**`, `dev/**`, `launcher/**`, Backstage

- **Ler:** EDITOR §8 inteiro, §4.7, §11.7, §0 (quem roda a F4); FORMATO §4.3, §11.2; ARQUITETURA §4.
- **Fazer:**
  - **Salvar** (`file.save`: Ctrl+B no perfil português, Ctrl+S no inglês; `file.commands.ts`) pelo
    protocolo `saveSnapshot` → fila única → `markSaved(snapshot)`: `changedSince` (com `removed`) →
    `serializeDocument` (arquivo com bytes iguais ao lido não é regravado — comparação por VALOR) →
    validação com `danglingSeverity: 'warning'` (só erro estrutural bloqueia) → **commit em duas
    fases** (EDITOR §8.3: todos os `.tmp` → manifesto `committed` com sha256 → trocas → apagar os
    `removed` → apaga o manifesto; ao abrir, manifesto `committed` termina as trocas, sem `committed`
    apaga os `.tmp`).
  - **`PendingAssets`** (`io/pending-assets.ts`, EDITOR §8.6): bytes de imagem/áudio inseridos e ainda
    não gravados num mapa `AssetId → Blob` no IndexedDB, no diário e no `AssetResolver` (cai em
    `blob:`); gravados ANTES das seções. O E08 depende disto.
  - **Gancho `beforeSwitch`** no store (abrir outro projeto/fechar com alteração não gravada pergunta
    "Salvar alterações?") — a pergunta é do E02, não do `App.open` (E03).
  - **Concorrência**: hash de cada arquivo lido (na fonte); reconferir antes de gravar e perguntar se
    mudou; `navigator.locks` + `BroadcastChannel` contra a 2ª aba (abre somente leitura).
  - **Hidratação tolerante** (EDITOR §8.2): seção que não bate abre ("Recuperados" + aviso); seção com
    erro ganha "Tentar de novo"; manifesto pendente oferece recuperar.
  - **Pasta do computador** (`directory-source.ts`): `showDirectoryPicker({ mode: 'readwrite' })` OU
    handle injetado (gancho `__noveloEditor.openDirectory(handle)` para o e2e com OPFS), imagens por
    `createObjectURL` com cache e liberação; miniaturas reduzidas (`createImageBitmap`); operações de
    cor no navegador quando o pedido 5 (T06) chegar (até lá, original + aviso "cores aproximadas").
  - **Servidor local com gravação**: `PUT /__novelo/<raiz>/<id>/<arquivo>` (só `project.json`,
    `chapters/**`, `data/**`, `assets/<hash>.<ext>`, `editor.json`, `patches/editor.json`) com
    `isTrustedWrite` (já pronto), validação no servidor e guarda de caminhos; rota de imagem com `?w=`
    (variante reduzida para miniaturas, cache — E04). Monta `dev/publish-route.ts` (E13) no plugin.
  - **Estado "em migração"** dos importados (EDITOR §8.4): `editor.json { uid, state: "migrating" |
    "owned" }` gravado JÁ na 1ª gravação (antes dela, chave `source.key + project.id`); em `migrating`,
    gravar a seção E o patch `patches/editor.json` (propriedades de slides/objetos existentes;
    compactado; operações comparadas por VALOR); mudança estrutural pede **Concluir migração**
    (`state: "owned"`); pedido ao T11 (import recusa `owned` sem `--force`).
  - **Autosave e recuperação** (Dexie): diário por `uid` e por SLIDE com hash-base + os bytes pendentes;
    grava a 3 s ocioso, a cada ≤ 30 s com mudanças e em `visibilitychange: hidden`/`pagehide`; recuperar
    ao abrir (hash bate), limpar ao gravar, `navigator.storage.persist()`. **Recentes** (handles no
    IndexedDB, `requestPermission`).
  - **Novo projeto** com dois modelos: **Em branco** (`emptyProject` + 1 capítulo + 1 seção + 1 slide)
    e **Novela visual** (`templates/novela-visual/`, SINTÉTICO e MIT: tela de título com Novo
    Jogo/Continuar, um slide de fala com caixa + etiqueta + ▶ + typewriter e `role` marcado — caixa com
    "Reduzir o texto quando houver excesso" —, um hub de exemplo e 2 personagens); pelo servidor cria na
    pasta de projetos. **Salvar como** (copiar a pasta inteira, inclusive assets).
  - **Backstage** (Arquivo): Novo, Abrir pasta, Recentes, Projetos locais, **Informações** (comandos de
    projeto do E01), Salvar como, Concluir migração, Opções (perfil de teclado — controle do E03),
    Fechar (pergunta se grava, com `flushPending` antes). Abre por `openModal('backstage')` como hoje.
    **Tela de Título** (Jogo): título/capa até o pedido `Project.titleSlide` chegar.
  - **Lançador e pacote portátil** (`launcher/`, EDITOR §0; pergunta 7 ao Erick): o servidor sobe o
    BUILD de produção do editor (`vite preview` ou um servidor Node mínimo com o mesmo middleware —
    NUNCA o Vite de desenvolvimento) e abre o Edge em modo aplicativo (`msedge --app=<url>`); script
    que gera o **`.zip` portátil** (o `node.exe` desta máquina — nada baixado —, editor construído,
    servidor, `player/dist`, fontes livres, `Novelo.cmd`; projetos FORA do zip; atualizar = zip novo);
    tela inicial sem instruções de terminal (o E00 já esconde o texto de desenvolvimento no build).
- **Pronto quando:** abrir → editar → salvar → reabrir dá documento IGUAL e bytes iguais aos de
  `serializeDocument` (fixture e o ep3 copiado para pasta temporária); salvar depois de editar 1 slide do
  SUB grava 1 seção + nada mais (medido; < 300 ms); desfazer até o ponto gravado → Salvar grava NADA;
  edição feita DURANTE a gravação continua suja (teste); gravação com falha injetada em CADA passo k =
  0..n (wrapper de handle) reabre com o documento antigo inteiro ou o novo inteiro, nunca a mistura —
  inclusive sem o diário (IndexedDB limpo); arquivo mudado por fora antes do Salvar → pergunta; 2ª aba
  abre somente leitura; o 1º Salvar de um importado NÃO encerra a migração (`state` continua
  `migrating`); Edge: recarregar a página sem salvar oferece recuperar e recupera — inclusive uma imagem
  inserida e não gravada; servidor recusa caminhos fora da pasta, cliente fora do PC e escrita sem
  `isTrustedWrite` (testes); importado "em migração": editar o texto de um botão do ep3 (cópia) → Salvar
  → reimportar a cópia → a edição continua lá; um projeto novo criado no editor (os dois modelos) abre
  no player (`novelo verify` sem erro); pacote portátil: tamanho do zip registrado e 1ª abertura < 30 s
  num PC sem Node (registro manual); pessoa sem terminal: duplo clique → Novo projeto (registro manual).
- **Testes:** `test/io-*.test.ts` (fonte de diretório com handles falsos em memória e o wrapper com
  falha injetada), `dev-server*`, `e2e/E02-save-recover.ts` (OPFS) + roteiro manual com uma pasta real no
  Edge (o OPFS não prova `move()`, `.crswap` nem permissões).

## E03 JANELA, FAIXA DE OPÇÕES E COMANDOS DE INTERFACE

- **Ler:** EDITOR §3.1–3.2, §3.6–3.7, §4.4.
- **Fazer:** **perfis de teclado** (o E00 já tem `keysByProfile`, `view.keyboardProfile` e
  `chooseKeyboardProfile`): controle em Arquivo › Opções ("Atalhos do PowerPoint em português / em
  inglês"); CONFIRMAR a tabela pt com o Erick e o amigo (teste de 10 s: Ctrl+N num texto; Ctrl+B numa
  apresentação; print do PowerPoint com Alt pressionado) e completar o que falta (alinhar à esquerda,
  Agrupar); MEDIR no Edge quais de Ctrl+N/T/W chegam à página numa janela `--app=` (e com Keyboard
  Lock em tela cheia) e, para o que não chegar, UMA dica na barra; **KeyTips** LOCALIZADAS (Alt mostra
  as letras do Office em português, tiradas do print — não da documentação em inglês); **faixa
  adaptativa v2** (sobre a do arquiteto, que já tem linhas só com ícone e `collapseFirst`: recolher em
  ETAPAS — grandes viram pequenos, pequenos viram só ícone — antes de o grupo inteiro recolher; ícone
  do grupo recolhido); cores das abas contextuais; **menus de contexto** (desenho dos menus a partir de
  `menuItems()` — palco, miniaturas, seção, Painel de Seleção); atalhos com `KeyboardEvent.code` para
  `[ ] < >` (ABNT2); layout dos painéis lembrado (`localStorage`); Pesquisar com lista suspensa de
  resultados (comandos E controles; planejados como "em breve"); "Desfazer <rótulo>" na dica; Opções
  (guia Desenvolvedor, unidades, perfil de teclado); inspetor **JSON do Objeto** (`dev.inspector`,
  somente leitura); barra de status com contagem de avisos (clicável → Verificar, E13) e botão ▶ (Do
  Começo, E12).
- **Pronto quando (onda A):** todos os botões, controles, itens de menu e o Acesso Rápido apontam para
  entradas registradas (teste — já existe para faixa e menus); teste da tabela pt-BR COMPLETA (negrito,
  sublinhado, salvar, selecionar tudo, localizar, substituir — já existe para o que está confirmado) e
  "nenhum par (tecla, escopo) repetido sem `keyWhen`" nos dois perfis; medido no Edge (build de
  produção, a fumaça já mede): a 1280 × 650 e a 1366 × 768 a Página Inicial mostra Área de
  Transferência, Slides, Fonte e Parágrafo abertos — só Edição e Organizar podem recolher — e nenhuma
  aba rola; KeyTips navegam a faixa só com o teclado (happy-dom + print no Edge); trocar de aba,
  recolher (Ctrl+F1) e reabrir a janela preservam o layout; nenhum seletor do zustand devolve objeto
  novo — teste que conta renderizações da faixa ao trocar de slide (≤ 1); nenhuma tarefa pendente
  visível no build de produção (a fumaça já varre o JS, o texto RENDERIZADO e as dicas da tela
  inicial e da janela: nada de "tarefa E0x"/"PLANO_F4" — o E03 estende aos menus e janelas).
- **Verificado no E14 (não bloqueia o E03):** a mesma medida da faixa DEPOIS das entregas do
  E08/E09/E10 (controles reais com larguras próprias).
- **Testes:** `test/app*.test.tsx`, `test/commands-ui*.test.ts`.

## E04 MINIATURAS, SEÇÕES E LOCALIZAR — `src/thumbnails/**`

- **Depende de:** E01 (`commands/sections.ts`); E02 só para a rota `?w=` (miniaturas reduzidas).
- **Ler:** EDITOR §3.3, §6, §8.7.
- **Fazer:** arrastar para reordenar (dnd-kit; vários; entre seções e capítulos → `moveSlides`),
  indicador de soltar, rolagem automática; Ctrl+↑/↓; menu de contexto (`thumbnails.menu.ts`, já com os
  itens); **Renomear Slide…** (menu e F2 com o foco nas miniaturas → `Slide.name`; o nome aparece sob o
  número da miniatura; sem nome, seção + 1º texto) e dica "(era 705 no .pptm)" quando a posição atual
  difere de `origin.index`; seções (adicionar/renomear/mover/excluir via comandos do E01;
  `section.menu`); **Classificação de Slides** (grade virtualizada); `SlidePicker` reutilizável (para
  Link/Ações, E11: miniaturas + NOME + busca por texto do slide + "Próximo/Anterior…"); **Localizar**
  (`find.find`: Ctrl+L no perfil português, Ctrl+F; texto, nome de objeto, anotações, nome de slide,
  "ep2 705" como capítulo + número ATUAL e "ep2 #705"/"original 705" pela posição no .pptm; F3/Shift+F3;
  painel `find` como sobreposição/painel) e **Substituir** (Ctrl+U/Ctrl+H, em todos os slides como UM
  comando) e **Substituir Fontes**, reaproveitando o índice de texto do `SlidePicker` (num Worker se
  passar de 100 ms); aviso de links relativos depois de inserir/mover (função do E01); "Redirecionar
  para…" ao excluir; cache LRU de miniaturas montadas; miniatura com imagem REDUZIDA pela largura
  (servidor `?w=` do E02; pasta: `createImageBitmap`), montagem fora do quadro de rolagem.
- **Pronto quando:** no SUB (2.473), rolar do início ao fim no Edge (build de produção) com p95 de
  quadro ≤ 50 ms (Long Tasks dentro da página, mediana de 3) e ≤ 30 miniaturas montadas; arrastar 10
  slides de uma seção para outra = ordem certa, ocultos sincronizados, 1 desfazer; `SlidePicker` e
  Localizar acham um texto no SUB em < 100 ms (< 200 ms com o índice frio); "ep2 #705" acha o slide de
  `origin.index` 705 mesmo depois de inserir 3 slides antes dele; inserir 3 slides antes do destino
  mantém a frase "Ir para: Parque" (nome); Substituir em 800 slides = 1 entrada na história.
- **Testes:** `test/thumbnails*.test.*` (o E00 deixou `thumbnails-virtual.test.ts`), `test/find*.test.*`,
  `e2e/E04-scroll-drag.ts`.

## E05 PALCO: SELEÇÃO E TRANSFORMAÇÃO — `src/canvas/**`

- **Ler:** EDITOR §3.4, §5 (inclusive §5.7, os pontos de extensão que o E00 já criou); FORMATO §2.2
  (grupos e matrizes), §6 (teste de toque — para NÃO confundir).
- **Fazer:** na camada `layers/selection.tsx` e na ferramenta `tools/select.ts`: alças (8 + rotação;
  Shift = proporção/15°, Ctrl = do centro), mover (arrastar, setas 2 pt, Ctrl+setas 0,5 pt, Shift = eixo,
  Ctrl+arrastar = cópia, Alt = sem encaixe), girar (Alt+←/→ 15° — já planejados), espelhar
  (`arrange.rotate`), laço, Tab/Shift+Tab, Selecionar Tudo, 2º clique entra no grupo e Esc sai, **caixa
  do grupo recalculada** quando um filho sai dela (comando do E01), **losango de ajuste** (depende do
  pedido 3 à geometria), modo **Cortar** de imagem (`tools/crop.ts`, `doc/commands/canvas.ts`), zoom com
  Ctrl+roda centrado no mouse, "Mostrar Objetos Ocultos" (esmaecidos), objeto travado não se move;
  prévia por `setVisual` com `suspendRerender` e UM comando no fim; duplo clique/F2 → `view.editingText`
  (gancho do E09); API `useCanvas()` estável para as camadas das outras tarefas.
- **Pronto quando:** Edge, no ep3: mover/girar/redimensionar um objeto e um filho de grupo girado →
  valores no JSON conferem com a conta das matrizes (tolerância 0,01 pt), Ctrl+Z volta exato; arrastar
  num slide de 173 objetos a ≥ 50 fps (p95 de quadro ≤ 20 ms dentro da página); seleção por clique
  acerta o objeto de cima em 20 pontos de teste do ep3 (contra a geometria pintada quando o pedido 4
  chegar; até lá, caixa).
- **Testes:** `test/canvas-*.test.*` (contas de matriz puras: arrastar no referencial do pai, alças com
  rotação/espelho, recálculo da caixa do grupo), `e2e/E05-transform.ts`.

## E06 GUIAS, ORGANIZAR E ÁREA DE TRANSFERÊNCIA

- **Depende de:** E05; reparentar do E01.
- **Ler:** EDITOR §3.4, §4.3, §5.7.
- **Fazer:** guias inteligentes (`snap.ts` PURO: bordas/centros do slide e dos irmãos, espaçamento
  igual, limiar em px de tela) desenhadas na camada `layers/guides.tsx`; Réguas e Guias fixas;
  **Agrupar/Desagrupar** (`arrange.ts`: caixa do grupo = união das caixas giradas; filhos convertidos
  para o referencial do grupo; desagrupar devolve ao do slide com a matriz composta — a aparência não
  muda); **Alinhar/Distribuir** (`arrange.align`, ao slide ou à seleção); Copiar/Recortar/Colar objetos
  e slides (pacote com assets; clipboard do sistema `web application/x-novelo+json` + `text/plain`;
  colar imagem/texto de fora; colar tira a `identity`, recortar+colar mantém); Colar Especial;
  **Pincel de Formatação** (Ctrl+Shift+C/V: preenchimento, contorno, efeitos, estilo de texto);
  **"semelhante"** (`doc/similar.ts`, PURO, EDITOR §10: mesmo `role`, OU mesma forma/preset com a
  caixa a ±1 pt, OU mesmo nome — usado também pelo Pincel de Animação do E10 e pelo Falante do E15) +
  **Página Inicial › Selecionar ▾ › "Selecionar Semelhantes em Todos os Slides"** (o conjunto fica em
  `view.ext.similar`; o controle `select.menu` é do E05 — item novo no menu = contribuição sua por
  `*.menu.ts`/comando) + Formatar e Pincel de Formatação aplicando em TODOS os semelhantes numa entrada.
- **Pronto quando:** agrupar+desagrupar 50 objetos aleatórios (girados/espelhados, em grupos aninhados)
  deixa a matriz de mundo de cada um igual (1e-6); colar slides do ep1 num projeto novo traz os assets e
  o projeto novo passa na integridade; guias encaixam em 6 pt de tela nos testes puros; no JANTAR
  (cópia, `skipIf`): achar as 798 caixas de fala a partir de uma e trocar o contorno de todas = 1
  desfazer, < 2 s.
- **Testes:** `test/{canvas-snap,clipboard,arrange,similar}*.test.*`.

## E07 PAINEL DE SELEÇÃO — `src/panes/selection/**`

- **Depende de:** reparentar do E01 (não mais do E06).
- **Ler:** EDITOR §3.5, §4.6; o painel do E00 (lista + olho, já pelo `viewSlide`).
- **Fazer:** renomear (duplo clique/F2), arrastar para reordenar (dnd-kit, dentro do pai e entre grupos
  sem mudar a aparência — reparentar do E01), cadeado (`locked`), Mostrar Tudo/Ocultar Tudo, ícones de
  interação (clique, hover, **☝ recebe toque** `ui`, alvo de animação), filtro por nome, seleção
  múltipla sincronizada com o palco, menu de contexto (`selection.menu.ts`); gancho F5 (ícone de
  herança).
- **Pronto quando:** num slide de 173 objetos do SUB a lista abre em < 100 ms; reordenar pelo painel =
  mesma ordem de desenho no palco; renomear/ocultar/travar desfazem.
- **Testes:** `test/selection-pane*.test.tsx`.

## E08 INSERIR, FORMATAR E MÚSICA — `src/panes/format/**`, `src/insert/**`, `src/music/**`

- **Depende de:** E05 (ferramentas/camadas), E03, E01 (comandos de asset), E02 (`PendingAssets` — a
  imagem inserida e ainda não gravada aparece pelo `blob:`).
- **Ler:** EDITOR §3.2 (Inserir, Design, contextuais), §3.5 (Formatar), §8.6, §11.3, §11.6; FORMATO §5.4, §6, §6.1.
- **Fazer:** Formas (galeria `insert.shapes` por categoria dos presets de `@novelo/geometry`
  `listPresets`, incluindo Linhas › Forma Livre; desenhar arrastando — `tools/insert.ts`; padrões do
  Office: preenchimento azul, contorno), Caixa de Texto, Imagens (arquivo, arrastar, colar; hash no
  navegador; `AssetEntry`; tamanho natural limitado ao slide), Áudio (`media`), Desenhar Forma Livre
  (`tools/draw.ts`, `custom` geometry), **Formatar** Forma/Imagem/Plano de Fundo (preenchimento
  sólido/gradiente/imagem/padrão/nenhum com transparência; contorno; efeitos sombra/brilho/bordas
  suaves/reflexo; 3D somente leitura; Tamanho e Propriedades em cm; texto alternativo) com o protocolo
  de edição pendente nas caixas numéricas, abas contextuais Formato da Forma/Imagem (conteúdo:
  `shape.*`, `picture.*` — **Cor** e **Correções** gravando `colorOps`; Remover Plano de Fundo fica F7
  com a dica do Paint), "Formatar Plano de Fundo › Aplicar a todos" (inclusive as formas com
  `useBgFill` quando o pedido 8 chegar), **música** (aba Reprodução: Reproduzir em Segundo Plano =
  `TrackDef` + `bgm` explícito do slide até o slide escolhido; `slide.music` em Transições;
  Jogo › Músicas, painel `music`); **"Definir como Plano de Fundo"** (menu da imagem e Formatar
  Imagem): a imagem de baixo do tamanho do slide vira `slide.background` (um desfazer; EDITOR §11.3 —
  o cenário dos jogos importados é objeto, e o Novo Slide só herda o FUNDO); Preenchimento/Contorno
  da Página Inicial são só ícone (o E00 já reservou os ícones).
- **Pronto quando:** cada controle do painel grava o campo certo do formato (teste por campo) e o
  render mostra a mudança (happy-dom: DOM/atributos; Edge: print); inserir a mesma imagem duas vezes =
  um asset; imagem inserida e NÃO gravada aparece no palco (sem 404) e volta pelo "Recuperar" depois de
  recarregar; uma imagem inserida aparece no player após publicar (E13/E14); "Definir como Plano de
  Fundo" num slide do JANTAR (cópia) + Ctrl+M = o slide novo com o mesmo cenário; Reproduzir em Segundo Plano
  do slide 3 ao 9 grava `bgm` em 3..9 e `goto` para o 6 toca a faixa (teste com o runtime); trocar o
  fundo com "Aplicar a todos" atualiza as formas `useBgFill` (depois do pedido 8).
- **Testes:** `test/{format,insert,music}*.test.*`, `e2e/E08-insert-format.ts`.

## E09 TEXTO RICO — `src/text/**`

- **Ler:** EDITOR §7 (as 11 regras e a 5b); FORMATO §6.2, §7.3 (typewriter conta grafemas).
- **Fazer:** mapeamento `TextBody` ↔ documento Tiptap (nó `nvParagraph` com atributos inteiros, marca
  `nvRun` com UM atributo `style`, nó atômico `nvField`, `hardBreak`, `\t`, `endStyle` como atributo +
  plugin de `storedMarks`), `normalizeRuns`; extensões MÍNIMAS (sem StarterKit completo, **sem o
  `history` do ProseMirror**, sem `TextStyle`/`TextAlign`); **Ctrl+Z/Ctrl+Y durante a edição** =
  `flushPending` + `store.undo/redo` + recarregar do `TextBody` (ou a transação do E01 — escolha com
  teste; UMA pilha de desfazer); **ressincronizar** quando o objeto muda por fora (desfazer, Substituir,
  Pincel, Falante); colar como texto puro com o estilo do cursor; atalhos do PowerPoint pelo PERFIL
  (negrito/sublinhado = Ctrl+N/Ctrl+S no português; escopo `textEdit` com `keyWhen`; sem `Mod-Enter`,
  sem `Mod-e` = código); grupos Fonte e Parágrafo da faixa (`font.*`, `paragraph.*`, `text.*` — já em
  linhas só com ícone e glifos N/I/S no E00: entregue os comandos/controles com os MESMOS IDs) aplicados
  à seleção de texto OU à forma inteira; edição NO LUGAR (camada `layers/text.tsx`, `view.editingText`,
  `suspendRerender`, texto do objeto com `opacity: 0`); `setTextBody` pelo protocolo de edição pendente
  (coalescência `text:<id>`) com **`h` medido na interface** quando `autofit: 'shape'` e
  **`fontScale`/`lineSpaceReduction` medidos** em Formatar › Caixa de Texto › "Reduzir o texto quando
  houver excesso" (`autofit: 'normal'`, regra 5b; medir pela camada `html` até o pedido 13 ao T08) e
  remapeando alvos por parágrafo/caractere no mesmo comando.
- **Pronto quando:** ida e volta = `normalizeRuns(original)` em TODOS os corpos de texto dos 3 jogos
  (`skipIf`, cópia; contar corpos e cobrir `autofit shape`, efeitos por faixa, `endStyle` vazio) e em 30
  casos sintéticos (efeitos de trecho, tabulação, quebra, parágrafo vazio com `endStyle`, link de
  trecho, campo, RTL, colar HTML); teste dedicado dos atalhos nos DOIS perfis (Ctrl+E centraliza,
  Ctrl+N negrita no português, Ctrl+Enter não quebra); desfazer durante a edição: digitar, Ctrl+Z,
  Ctrl+Y e o botão Desfazer da barra dão o MESMO texto que o documento (uma pilha só); Substituir com o
  texto em edição mostra a troca; 240 caracteres numa caixa de fala com "Reduzir…" cabem sem
  transbordar; Edge: editar uma fala do ep3, Esc, Ctrl+Z devolve o texto; digitar 200 caracteres com
  p95 de latência de entrada ≤ 50 ms (build de produção; Event Timing dentro da página, mediana de 3).
- **Testes:** `test/text*.test.*`, `e2e/E09-text.ts`.

## E10 TRANSIÇÕES E ANIMAÇÕES

- **Ler:** EDITOR §10; FORMATO §5.1, §5.8, §7; `runtime/CONTRACT.md` (amostrador, `effectNaturalDuration`).
- **Fazer:** aba Transições (galeria, Opções de Efeito, Duração por `transitionDurationMs`, Avançar
  Slide = `advance.onTap`/`advance.after` — ligar "tocar em qualquer lugar" com objetos clicáveis
  pergunta pelo `ui` —, Aplicar a Todos, Visualizar); aba Animações + **Painel de Animação** (lista por
  passo, Iniciar/Duração/Atraso RELATIVO ↔ `delay` absoluto via `relayoutGroup`, reordenar, "Animar
  texto por letra/palavra" = `iterate`, Reproduzir no palco com o amostrador do runtime via
  `useCanvas().api.view()` e `suspendRerender`); início padrão "Após o Anterior" num slide de fala (e
  aviso ao escolher "Ao Clicar"); **Pincel de Animação** (Alt+Shift+C; para outro objeto ou para os
  objetos SEMELHANTES — `doc/similar.ts` do E06 — nos slides selecionados, 1 desfazer); biblioteca de presets como modelos
  de comportamentos (os 14 que cobrem 97,6 % dos efeitos dos jogos); efeito importado sem modelo =
  "Personalizada" (só tempo/ordem); trajetórias na camada `layers/motion.tsx`.
- **Pronto quando:** para os 14 presets, efeito criado no editor = estado amostrado igual ao de um
  efeito importado do mesmo preset em 5 instantes (teste com o amostrador); `relayoutGroup` reproduz os
  `delay` gravados pelo PowerPoint em todos os grupos do ep3 (`skipIf`); Pincel de Animação em 50
  slides selecionados = 1 entrada e typewriter igual em todos — inclusive no JANTAR (cópia), onde as
  caixas de fala têm 8 nomes diferentes (acha pelas 798 semelhantes); Reproduzir no palco do ep3 sem
  erro de console.
- **Testes:** `test/{anim,transition}*.test.*`, `e2e/E10-animations.ts`.

## E11 CAMADA SEM CÓDIGO — Link, Configurações de Ação, lista de ações, variáveis, inserir jogo

- **Depende de:** E03, E04 (`SlidePicker`), E08 (ferramenta de inserir).
- **Ler:** EDITOR §11 inteiro (inclusive §11.1 Link, §11.4 regras 1–6 e §11.5); FORMATO §5.1, §6, §8, §9;
  `jantar.md` §1, §5 e §8 (privado).
- **Fazer:** janela **Link** (`insert.link`, Ctrl+K — como "Inserir Hiperlink › Colocar neste
  Documento": Primeiro/Último/Próximo/Anterior + lista de slides com miniatura, número e NOME; grava a
  MESMA `on.click` da 1ª aba da Ação, com a regra do `ui`) como sobreposição modal (`*.overlay.tsx` +
  `openModal`), também no menu de contexto do objeto e do texto ("Link…", "Editar Link…", "Remover
  Link" — `link.edit`/`link.remove` já planejados; contribuição em `src/actions/*.menu.ts`); janela
  Configurações de Ação (as duas abas, opções do PowerPoint → ações, §11.1; "Slide anterior/Próximo"
  marcados RELATIVOS; caixa "Recebe o toque"; sem atalho, como no PowerPoint), **lista de ações** com
  `ACTION_CATALOG` (`satisfies Record<Action['do'], ActionUi>` — todas as ações do formato),
  formulários por campo, frase legível com o NOME do slide ("Ir para: Parque (hub)" — `Slide.name`
  do E04; sem nome, seção + 1º texto), "Quando…" com construtor + expressão validada por `checkExpr`;
  link de trecho de texto; Ao Entrar/Ao Sair do slide; **Recebe Toque** (`game.uiElement`); **regra do
  `ui`** (§11.4: ação de clique num slide de fala marca `ui` no MESMO comando, com aviso); **regra do
  menu** (§11.4 regra 6: o 2º objeto com navegação para destino DIFERENTE — ou `choices` — num slide
  `tapAnywhere` desliga o `tapAnywhere` no mesmo comando, com o aviso "Este slide virou um menu…"); Escolhas
  (`choices`, ordem visual); zona de início do hover (`touch.startZone`); **Variáveis** v1 (painel
  `variables`: criar/renomear com `aliases`/excluir sem uso); **Inserir › Jogo**: Área de Toque
  (`hotspot`, contorno tracejado na camada `layers/actions.tsx`), Rótulo de Variável (`control label`
  com seletor de variável), Campo de Texto (`control textInput`).
- **Pronto quando:** cada uma das ações do formato pode ser criada e editada pela interface e grava JSON
  válido (teste gerado a partir do catálogo); TODAS as listas de ações dos 3 jogos importados abrem no
  editor de lista e, salvas sem mudança, ficam idênticas (`skipIf`); Ctrl+M depois de uma fala → forma →
  Ação › Slide… → `hitTest({ uiOnly })` acha a forma e o Verificar dá 0 `flow.inertNav`; **Ctrl+K numa
  forma → escolher o slide 12 → Verificar dá 0 `flow.inertNav`**; **Ctrl+D numa fala → 2 setas com
  Ctrl+K para slides diferentes → `advance.tapAnywhere` falso, Verificar sem `flow.tapAnywhereMenu`**;
  Ctrl+D/Delete com a janela Link aberta não mudam o documento; um projeto sintético novo refeito pela
  interface no Edge com o "▶ próximo", o hub com setas (Ctrl+K, não relativo), o QTE por tempo, a área
  de toque por hover e o placar com Rótulo de Variável passa no `@novelo/verify`
  (`e2e/E11-jantar-patterns.ts`) — e o mesmo roteiro entra no teste com pessoas do E14.
- **Testes:** `test/{actions,variables}*.test.*`.

## E12 PRÉVIA F5/Shift+F5 E CELULAR — `src/preview/**`

- **Depende de:** T10 (`createGame`, início de capítulo), T11 (`novelo preview --host` com player
  empacotado e token — pedido 6), E02 (monta o seu `dev/preview-route.ts` no plugin).
- **Ler:** EDITOR §9; `runtime/CONTRACT.md` (T10), `player/CONTRACT.md`.
- **Fazer:** sobreposição de prévia (`src/preview/*.overlay.tsx`; `view.preview` — os atalhos passam a
  valer só no escopo `preview`: Esc fecha) com `createGame` + `SlideSource` em memória lendo o
  `EditorDoc` (com `flushPending` antes), `SaveStore` de memória, perfil novo, `devMode`; **F5 = do
  começo do CAPÍTULO**, Do Começo do Jogo, Shift+F5 = do slide atual, Esc volta ao slide onde parou;
  **"Ver como celular (paisagem)"** (o player numa moldura de 800 × 360 px CSS, com o aviso de texto
  < 12 px); botão ▶ na barra de status (pedido ao E03 ou controle próprio); **Jogar no Celular**:
  `dev/preview-route.ts` (SEU: sobe o `novelo preview --host` com `player: { static:
  packages/player/dist }`, token aleatório, e empurra as seções não gravadas para a sobreposição em
  memória), janela com QR do IP do adaptador com gateway padrão (os outros listados embaixo), só
  enquanto a janela estiver aberta, `?slide=` atual, recarga automática por SSE, **"Celular conectado
  ✓"** (conexões SSE) e, sem conexão em 20 s, o passo a passo (mesma Wi-Fi, rede "Privada", firewall,
  isolamento de clientes do roteador).
- **Pronto quando:** a fixture joga do título ao fim dentro do editor (Edge); F5 no ep2 do SUB começa no
  início do ep2 (não no launcher); Shift+F5 no ep3 começa no slide atual e um toque avança a fala;
  Ctrl+D/Delete com a prévia aberta não mudam o documento; fechar a prévia não deixa listeners/áudio
  (100 aberturas, memória estável); "Ver como celular" mostra o slide atual a 800 × 360; editar um
  texto e ver a mudança no celular SEM gravar e sem escanear de novo; o teste acessa a prévia pelo IP
  de rede COM token (sem token = 403) e mede o carregamento do pacote estático; QR abre no Android do
  Erick (registro manual com print); o servidor do editor continua recusando clientes de fora durante
  o QR (teste).
- **Testes:** `test/preview*.test.*`, `e2e/E12-preview.ts`.

## E13 VERIFICAR E PUBLICAR — `src/verify/**`, `src/publish/**`

- **Depende de:** T11 (`build` chamável), E02 (salvar).
- **Ler:** EDITOR §8.7, §1; VERIFICACAO §4; `verify/CONTRACT.md`.
- **Fazer:** **Verificar Jogo** (`verifyProject` num Worker sobre o documento em memória; painel
  `verify` com os achados por código, clique leva ao slide/objeto; contagem na barra de status; links
  quebrados criados pelo usuário como aviso; "Converter links relativos de hubs" com um clique);
  **Publicar**: salva, incrementa `contentVersion` se houve mudança que afeta saves, chama o build da CLI
  pelo servidor local (`dev/publish-route.ts`, progresso em streaming), mostra o resultado
  (`local/dist/<id>`), abre a pasta; **"Colocar na internet"** na tela de resultado: passo a passo de
  um host que aceita ARRASTAR a pasta (Cloudflare Pages "upload direto", Netlify Drop — DECISOES #2:
  site estático genérico) + **"Exportar .zip"** (o upload pelo site do GitHub aceita poucos arquivos
  de cada vez; medido em 13/10: `local/dist/jantar` = 532 arquivos/31 MB, `subteste` = 979/169 MB, `salve` =
  174/13 MB).
- **Pronto quando:** Verificar no SUB inteiro < 3 s sem travar a interface (Worker); um link morto
  criado de propósito aparece e o clique leva ao objeto; Publicar a fixture gera um site que abre no Edge
  servido por servidor estático; publicar com link quebrado avisa e não bloqueia; o resultado confere o
  número de arquivos e o tamanho por arquivo contra os limites do host do passo a passo (e avisa
  quando passar); o `.zip` exportado abre igual.
- **Testes:** `test/{publish,verify}*.test.*`, `e2e/E13-publish.ts`.

## E14 INTEGRAÇÃO E ACEITAÇÃO DA F4

**Estado (W7, 16/10/2026): FEITO** no que é automatizável — critério a critério no §0, "Fim da ONDA C"; detalhe e números
na seção E14 do `packages/editor/CONTRACT.md`. Falta o MANUAL (teste com pessoas, QR num Android real, hospedagem real,
PC sem Node, pasta real): `docs/TESTE_COM_PESSOAS.md`.

- **Depende de:** todas.
- **Fazer:**
  - suíte Playwright no Edge (`e2e/run-all.ts`, sobre `e2e/support.ts`) com o **roteiro de engenharia** —
    abrir o ep3 importado (cópia em pasta temporária), editar o texto de uma fala, mover/girar/
    redimensionar um objeto, duplicar um slide, desfazer, salvar, reabrir e conferir o JSON, F5 e jogar
    até o próximo slide;
  - **jogo do zero roteirizado** (o que a pessoa vai fazer de verdade), a partir do modelo "Novela
    visual": slide de título (Tela de Título), **20 falas de 2 personagens** pela Fala v0 (Painel de
    Fala + Enter, Falante Ctrl+1/2) com typewriter, **CONTANDO as ações de interface por fala**, 1
    escolha com 2 destinos (Ctrl+K), 1 variável com placar visível (Rótulo de Variável) e uma
    condição, música de fundo (Reproduzir em Segundo Plano), F5, "Ver como celular", QR no Android
    (manual), Publicar e abrir o site no Edge — com `@novelo/verify` sem erro;
  - **teste moderado com pessoas**: o Erick e o amigo do JANTAR, 5 tarefas cada (criar o projeto pelo
    lançador/pacote portátil, uma fala nova, uma escolha, a música, testar no celular), registrando
    tempo, pedidos de ajuda e erros; os achados voltam para E03/E11/E15 como tarefas;
  - medições de desempenho da EDITOR §6 (metas) num relatório — no BUILD DE PRODUÇÃO (mediana de 3,
    carga registrada) — e a faixa a 1280/1366 depois dos controles reais do E08/E09/E10;
  - revisão adversarial (correção, privacidade — nada de `local/` no repositório —, licenças,
    DIRECAO, acessibilidade básica por teclado, nenhuma tarefa pendente visível no build v1).
- **Lista de entrada (W6, 16/10/2026 — arquiteto de plantão; a ONDA B está FEITA, o E14 pode começar já).** Tudo o
  que ficou para a integração, com a origem (pedido/pendência no `packages/editor/CONTRACT.md`) — o E14 é DONO de
  `e2e/smoke.ts`, `e2e/run-all.ts`, `test/perf-*.test.ts` e dos `e2e/E14-*.ts`; o resto, pelas regras de sempre
  (arquivo de tarefa encerrada = pedido ao arquiteto de plantão, ou o próprio E14 com o registro no CONTRACT):
  1. **Fumaça** (`e2e/smoke.ts`, seu): o F5 sintético do bloco "teclas seguradas" agora ABRE a prévia (e o F12 o
     Salvar como) — apertar Esc (ou conferir `view.preview`/`view.modals`) antes do PageDown; CONFIRMADO que hoje ela
     para na linha 188 ("tempo esgotado esperando o palco/miniatura") — pedidos 1 do E03, 5 do E08 e 2 do E12.
  2. **Pendências da onda A** (tarefas encerradas; modelo e contornos indicados): menu de contexto pelo TECLADO no palco
     e no Painel de Seleção reconhecido pela tecla (modelo `thumbnails/keyboard-menu.ts`); foco de volta ao elemento
     depois de fechar o menu com Esc; **a dica do Fluent que engole o 1º Esc** de qualquer janela modal — correção geral
     ao abrir uma janela modal (`openModal`), as do E11 já têm `closeOnEscape` (pedido 5 do E11); "Selecionar todos os
     slides" (Ctrl+T/Ctrl+A) com o foco nas miniaturas; Selecionar Tudo da faixa com texto em edição (conferir o foco
     que o menu do Fluent devolve); assinantes largos do store nos controles da faixa (`canvas.ribbon.tsx`,
     `font/paragraph.ribbon.tsx`, `thumbnails.ribbon.tsx`) — medir antes de mexer.
  3. **Conferir no Edge** (achados das tarefas, sem dono hoje): o menu do palco VAZIO (Colar, Réguas, Guias, Adicionar
     Guia — E06); a faixa a 1280 × 650 e 1366 × 768 com TODOS os controles reais (E08, E09, E10, E11, E12 — a
     Apresentação de Slides ganhou "Ver como Celular" na W6); as guias inteligentes no arrasto do produto (W6: ativadas;
     o cenário `snap` do E06 mede o produto).
  4. **Medidas** (EDITOR §6) no build de produção, mediana de 3, carga registrada, com o Edge em PRIMEIRO plano:
     `launchEdge({ args: FOREGROUND_ARGS })` (pedido 8 do E13 — sem isso as medidas saem até 5× piores); remedir o
     Verificar do SUB (E13) e o Salvar do SUB com a máquina ociosa (E02).
  5. **Roteiros** (o "Fazer" acima): o de engenharia; o jogo do zero reaproveita `e2e/E15-speech.ts` (partes A–D: 20
     falas com as ações contadas), `e2e/E11-jantar-patterns.ts` (escolha com Ctrl+K, placar, condição), `e2e/E08-insert-
     format.ts` (Reproduzir em Segundo Plano), `e2e/E12-preview.ts` (F5, "Ver como celular") e `e2e/E13-publish.ts`
     (Publicar + abrir o site); o do pacote portátil (`e2e/E02-portable.ts`, que na W6 ganhou o passo Arquivo › Publicar).
  6. **Registros MANUAIS** (pessoa/aparelho real; com print): QR lido por um Android de VERDADE na mesma Wi-Fi (antes:
     rede deste PC como Privada e permitir o Node em redes privadas — a janela avisa; E12); subir numa hospedagem de
     verdade (Cloudflare Pages / Netlify Drop) com a pasta e com o .zip (E13); PC sem Node / pessoa sem terminal pelo
     pacote portátil: criar → escrever → Publicar (E02/E13 — o Publicar no pacote funciona desde a W6); pasta real do
     computador no Edge (E02).
  7. **Teste com pessoas** (o Erick e o amigo do JANTAR, as 5 tarefas): achados viram tarefas (E03/E11/E15 encerrados →
     arquiteto de plantão ou tarefa nova). Já conhecidos, para observar: alvos da aba Fala < 44 px no toque (pergunta 9
     — só se alguém editar no tablet); renomear/recolorir personagem não muda as etiquetas já escritas (E15); link de
     TRECHO = 2 entradas de desfazer (E11); o Pincel leva também o estilo do texto (como o PowerPoint) e o Formatar com
     os semelhantes selecionados muda só a propriedade (E06/W6).
  8. **Revisão adversarial final** (correção, privacidade — nada de `local/` no repositório —, licenças, DIRECAO,
     acessibilidade por teclado, nenhuma tarefa pendente visível no build v1) e o portão GLOBAL.
  - **Fica FORA do E14** (ADIADO com motivo em `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W6"): `useBgFill` e guias no
    formato (F5/V01), `role` nos importados (F5/V04), sessão de texto com passos extras e Ctrl+Enter roteado (F5/V02–V03),
    ação do store fora da história (F5/V02), regras novas do `@novelo/verify` (F6), `novelo preview --host` (F7), telas do
    player reaproveitáveis (F5), Trajetória personalizada (F6), `danglingRefs` na CLI.
- **Pronto quando:** roteiros verdes 3 vezes seguidas; nas 20 falas, ≤ 1 ação por fala do MESMO
  falante e ≤ 2 na troca de falante (hoje, no PowerPoint, ~3 e ~15), contadas; 1ª fala escrita em
  < 1 min a partir do modelo; cada tarefa do teste com pessoas concluída sem consultar documentação (ou
  o achado virou tarefa e foi refeito); metas de §6 cumpridas ou com desvio justificado; portão GLOBAL
  verde; CHANGELOG e docs atualizados.

## E15 FALA V0 — `src/speech/**` (Personagens, Falante, aba Fala; sem mudar o formato)

- **Depende de:** E09 (mapeamento `TextBody` e "Reduzir o texto quando houver excesso"), E01
  (`commands/project.ts`: personagens), E06 (`doc/similar.ts`, para achar caixa/etiqueta sem `role`),
  E02 (modelo "Novela visual" com `role` marcado). Começa pelos comandos puros e pela aba Fala sobre o
  `role` do modelo; o "semelhante" entra quando o E06 entregar.
- **Ler:** EDITOR §12.0 (o desenho inteiro), §12 (o que a F5 reaproveita), §4.4 (`*.bottom.tsx`), §7
  regras 5b e 9; `jantar.md` §4 e §6 (privado: slide-paleta 1044, contagem de ações).
- **Fazer:** **Jogo › Personagens** (painel `src/panes/characters/` ou sobreposição: nome, cor, ícone →
  `Project.characters` pelos comandos do E01); **Falante** (`speech.speaker` no Jogo › Fala e
  `speech.speaker1..9` = Ctrl+1..9 — IDs já planejados): `doc/commands/speech.ts` `setSpeaker({ slides,
  character })` aplica em UMA entrada o texto e a cor da etiqueta (`role: 'speaker'`), o contorno da
  caixa (`role: 'dialogue'`), a cor do ▶ e o ícone, achando caixa/etiqueta pelo `role` (senão pelo
  "semelhante" a partir do modelo); **aba Fala** (`src/speech/speech.bottom.tsx`, ao lado das
  Anotações): edita o texto da caixa de fala do slide pelo protocolo de edição pendente (`setTextBody`,
  coalescência `text:<id>`), mostra o falante; **Nova Fala** (`speech.newLine`: Enter na aba Fala e
  Ctrl+Enter) = `newLine({ after })` duplica o slide, esvazia a fala e mantém o falante numa entrada
  (na F5, o MESMO ID passa a criar o slide vinculado). Nada de campo novo no formato.
- **Pronto quando:** num projeto do modelo "Novela visual": 20 falas de 2 personagens com ≤ 1 ação
  por fala do mesmo falante e ≤ 2 na troca (teste de componente contando eventos de teclado/clique +
  roteiro no Edge do E14); Falante em 10 slides selecionados = 1 entrada e todos com etiqueta/cores/
  ícone certos; a aba Fala não perde texto ao trocar de slide, desfazer ou gravar (protocolo de
  edição pendente); `validateProject` + integridade depois de cada comando; nada gravado fora do
  `novelo/1` atual.
- **Testes:** `test/speech*.test.*`, `e2e/E15-speech.ts`.

---

## Depois do v1 (esboço, detalhado quando a F4 fechar)

**F5 — camada de VN:** V01 formato (arquiteto: liberar `inherits/line/overrides/removed/layout`,
`resolveSlide`, integridade resolvida) · V02 Nova Fala e herança no editor (trocar a implementação de
`doc/slide-view.ts`: `patchObject` com alcance → `overrides`, corrente, desvincular; o `speech.newLine`
da Fala v0 passa a criar o vinculado) · V03 Painel de Fala (a aba Fala da v0 gravando `line`) e Modo
Roteiro · V04 Personagens (sprites/lado sobre os da v0) · V05 Layouts de jogo (Novo Slide ▾, Layout ▾, Exibir ›
Slide Mestre) · V06 zonas de música como visão dos `bgm` · V07 compactação opcional dos jogos
importados. Critério da fase (ROADMAP): escrever o Ato III do Salve sem duplicar nada.

**F6 — lógica e scripts:** L01 Variáveis e Dados em grade · L02 Visível/Habilitado quando e gatilhos
(campos novos: pedido ao formato) · L03 componentes por formulário · L04 Mapa do jogo (`@xyflow/react`) ·
L05 guia Desenvolvedor (editor de código — dependência nova, pedido) e scripts `scripts/*.ts`. Critério:
o amigo faz placar e inventário sem copiar slide.

## Perguntas abertas ao Erick (não bloqueiam; o padrão escrito vale até ele responder)

Esta lista é a FONTE do relatório ao Erick (revisão 2: o relatório anterior repetia perguntas já
superadas). Estado em 13/10/2026, revisto no fim da onda A (15/10; itens 9 e 10 novos — a 6 continua aberta), no fim
da onda B (16/10; nada novo: os alvos da aba Fala no toque são a 9, o resto da onda B seguiu os padrões) e no fim da
onda C (W7, 16/10; nada novo — o E14 seguiu os padrões; a 6 continua aberta e ficou mais barata de responder: com o
perfil português o Ctrl+B agora salva também com o texto em edição, e o Ctrl+N continua o negrito):

1. **Aba "Desenhar"**: o pedido listava "Desenho", mas no PowerPoint em português a aba Draw se chama
   "Desenhar" — e "Desenho" é também o nome de um grupo da Página Inicial (os dois apareciam lado a
   lado). Padrão agora: **"Desenhar"** (aba) e **"Desenho"** (grupo), como no PowerPoint. Trocar é uma
   linha (`tabs.ts`).
2. **Projetos importados**: a partir de quando SUB, Salve e JANTAR deixam de ser reimportados? Até lá
   ficam "em migração" (`editor.json` com `state: "migrating"`, gravado já no 1º Salvar): correções de
   propriedades (texto, links, posições) gravam também `patches/editor.json` e sobrevivem ao reimport;
   slides novos/excluídos pedem "Concluir migração" (o importador para de regravar aquele projeto).
   Padrão: em migração até você dizer (EDITOR §8.4).
3. **Novo Slide herda o modo de avanço do slide de cima** (depois de uma fala nasce "Ao tocar em
   qualquer lugar"; depois de um hub/menu nasce quiosque; sem slide de cima, fala) — e herda fundo e
   música, mas NÃO objetos (no JANTAR o cenário é objeto: Ctrl+D ou "Definir como Plano de Fundo").
   Efeitos: num slide de fala só objetos que "recebem toque" respondem ao toque, e animações "Ao Clicar"
   não tocam com o toque — por isso dar um Link/Ação a um objeto ali já o marca "recebe toque", o 2º
   destino diferente transforma o slide em menu (deixa de avançar tocando fora), e animação nova ali
   começa "Após o Anterior". Padrão: assim (EDITOR §11.3–§11.4).
4. **F5 = início do CAPÍTULO atual** (como o PowerPoint começa ESTE arquivo), com "Do Começo do Jogo"
   (tela de título) como botão separado. Padrão: assim (EDITOR §9).
5. **Lançador para o Erick**: o editor sobe pelo build de produção com um servidor local; o Erick, que
   tem o repositório, usa `npm run dev -w @novelo/editor` ou o mesmo lançador. Padrão: assim (EDITOR §0).
6. **Atalhos do PowerPoint em português** (nova): o seu PowerPoint e o do amigo usam Ctrl+N para
   negrito e Ctrl+B para salvar (como diz a página de atalhos da Microsoft em português), ou Ctrl+B/
   Ctrl+S (como a tabela "usados com frequência" da mesma página)? Teste de 10 s: selecione um texto e
   aperte Ctrl+N; numa apresentação, aperte Ctrl+B. Um print do PowerPoint com Alt pressionado também
   serve (letras das KeyTips). Padrão: **perfil "português"** (Ctrl+N negrito, Ctrl+S sublinhado,
   Ctrl+B salvar, Ctrl+T selecionar tudo, Ctrl+L localizar); o perfil "inglês" fica em Arquivo ›
   Opções (EDITOR §3.6).
7. **Como o amigo do JANTAR recebe e atualiza o editor durante a F4** (nova): ele não tem o
   repositório. Padrão proposto: (a) um **pacote portátil `.zip`** gerado por script (Node portátil +
   editor pronto + servidor + player + fontes livres + `Novelo.cmd`, que abre o Edge em modo
   aplicativo; atualizar = mandar um zip novo; os projetos dele ficam fora do zip). Alternativas: (b) o
   editor só no navegador para ele (abre uma pasta do computador), com "Baixar jogo (.zip)" no lugar
   de QR/Publicar; (c) você instala o Node e o repositório à distância. Padrão: (a) (EDITOR §0).
8. **Fala v0 já na F4** (nova): Personagens, "Falante" (Ctrl+1..9 troca nome, cores da caixa, ▶ e
   ícone de uma vez) e uma aba "Fala" ao lado das Anotações em que Enter cria a próxima fala
   (duplica o slide e esvazia a fala), sem mudar o formato — na F5 o mesmo botão passa a criar o slide
   vinculado. Custa uma tarefa a mais (E15) na onda B. Padrão: entra na F4 (EDITOR §12.0).
9. **"Modo toque" da faixa** (nova, W5 — E03): no tablet/celular 24 de 29 alvos medidos da faixa ficam abaixo de
   44 px. O editor é do PC (DECISOES #6), então nada muda por padrão; se você quiser editar no tablet, um "modo toque"
   (faixa com alvos maiores, como o do Office) vira tarefa nova. Padrão: não fazer na F4.
10. **Atalho de Abrir no perfil português** (nova, W5 — E02/E03; ligada à 6): até onde sabemos, o Office pt-BR usa
    Ctrl+A = Abrir e Ctrl+O = Novo, mas no perfil pt o Ctrl+A é a reserva do Selecionar Tudo (o Ctrl+T abre outra aba
    no navegador comum). Padrão: Ctrl+O/Ctrl+F12 = Abrir nos dois perfis até o print do item 6.
