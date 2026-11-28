# Roadmap

> **Até 24/10/2026 o projeto se chamava Novelo** (nome provisório); desde a W19 é **VNbobo** (decisão #23). As
> entradas abaixo usam o nome de hoje; o histórico de cada semana (CHANGELOG, `docs/CONTRATO_MUDANCAS.md`, relatórios
> em `local/`) fica com o nome de então. O que manteve o nome antigo de propósito: `docs/CONTRATO_MUDANCAS.md`,
> "W19 — rename".

> Aprovado pelo Erick (DECISOES, "Ordem de trabalho"). Sem prazo: avança quando o critério de pronto for
> verificado. Detalhes de cada fase: seção 6 de `local/analise/analise-engine-vn.md`.

| Fase | Entrega | Pronto quando |
|---|---|---|
| **F0 Fundação** | formato v1 (com campos F5 reservados), importador TS, renderer, runtime básico, pipeline de assets, verificador, fidelidade, CLI | os 6 arquivos (launcher, ep1, ep2, ep3, Salve, JANTAR) importam sem erro e validam; prévia no PC de qualquer jogo (links simples); relatório de fidelidade de todos os slides com média registrada; verificador roda em todos |
| **F1 Piloto ep3 no celular** | player mobile (toque, áudio, PWA, saves, pausa, pré-carga), regras do SUB, zonas de música, launcher, teclado de senha, campo de texto, hover por arrasto, template de deploy | ep3 completo + launcher num link (GitHub Pages ou Vercel), testado no Android do Erick e do amigo |
| **F2a Série em modo história** | Novo Jogo/macros com parâmetro/estado do mundo, ocultos, histórico, overlays, desafios puláveis | ep1 → ep3 do começo ao fim no celular |
| **F2b Minigames de verdade** | batalha de cartas (deck, loja, game over) → Heli → labirinto (RandomLab) → Bird → dungeon → labirinto de hover (+ cirurgia do Salve, adiantada da F3) — módulos em `@vnbobo/modules`, tarefas em `docs/PLANO_F2.md` | SUB TESTE() completo no celular |
| **F3 Salve + JANTAR + acabamento** | perfil de convenções do Salve + módulo Cirurgia; JANTAR; jogo offline por capítulo; reduzir flashes; APK opcional | 5 jogos online |
| **F4 Editor v1** | editor tipo PowerPoint (slide a slide) no PC: alças, texto rico, Formatar/Seleção/Animação/Transições/Ações, desfazer, pasta do projeto, F5, publicar — especificação em `docs/EDITOR.md`, tarefas em `docs/PLANO_F4.md` | corrigir e republicar sem PowerPoint; com a **Fala v0** (padrão até o Erick responder a pergunta 8 do PLANO_F4): 20 falas seguidas escritas com ≤ 1 ação por fala do mesmo falante (EDITOR §12.0) |
| **F5 Camada de VN** | formato do slide vinculado (V01: herança por ID, sobrescritas, layouts de jogo ADV/NVL/chat/balão/inline, personagens com expressões — FEITO), Nova Fala (slide vinculado), Painel de Fala, Modo Roteiro, Personagens, Layouts (Slide Mestre), zonas de música, compactação opcional dos importados; no player: histórico, pular lidos, auto, voltar fala, caixa em retrato — tarefas em `docs/PLANO_F5.md` | escrever o Ato III do Salve sem duplicar nada (automatizável: V08 — 50+ falas sem duplicar, reestilizar 800 caixas = 1 edição, jogar no Android emulado) |
| **F6 Lógica e scripts no editor** | variáveis, dados em grade, componentes por formulário, regras e temporizadores, "Visível quando", HUD do capítulo, mapa do jogo, Verificar jogo, scripts no player, guia Desenvolvedor (editor de código — CodeMirror 6 por padrão, pergunta 1 do PLANO_F6) — tarefas em `docs/PLANO_F6.md` | o amigo faz placar/inventário sem copiar slide **e o Erick escreve um minigame em TS no editor e joga no celular** (L11); o critério do amigo só fecha com o teste com pessoas |
| **F7 Publicação e extras** | importar .pptm no editor, publicar com 1 clique, editor sem instalação (como o amigo recebe o editor ANTES disso: pergunta 7 do PLANO_F4), artes melhores do PowerPoint de artes do SUB, ferramentas de imagem | abrir → editar → publicar → mandar o link |
| **F8 Acabamento de VN comercial e produção em escala** (DECISOES #24) | projeto em qualquer pasta; roteiro em texto → projeto (`@vnbobo/screenplay`, `vnbobo roteiro`) com IDs estáveis, encenação de vitrine e regras de continuidade como dados; prova sem jogar (snapshot, folha de revisão, caminhos); estado "desta passagem"; título desenhado, tema, saves completos, leitura/intensidade/teclado, áudio honesto, revisita segura, conteúdo sensível; avisos novos do Verificar; fonte serifada livre; varredura com fontes privadas externas; pacote Windows de um jogo — tarefas em `docs/PLANO_F8.md`, desenho em `docs/F8_DESENHO.md` | escrever um jogo de VN grande em texto, gerar o projeto, revisá-lo sem jogar, jogá-lo com acabamento de VN comercial e entregá-lo num pacote Windows de dois cliques — medido na AC com um projeto SINTÉTICO |

**Estado (13/10/2026): F0 FEITA e ACEITA** — os 4 critérios conferidos um a um na integração (T13; números em
`docs/VERIFICACAO.md` §8 e `docs/PLANO_F0.md` §3) e reproduzidos por um revisor de aceitação independente; o achado
maior dele (tela preta sem saída quando o 1º slide não carrega) foi corrigido na rodada final (ARQUITETURA §13). A
trilha do editor (F4) já começou (esqueleto E00 pronto, `docs/PLANO_F4.md`); a próxima fase do player é a F1 (lista
de entrada em `docs/PLANO_F0.md` §3.2).

**W4 (13/10/2026):** em paralelo com a trilha do editor, a trilha dos MINIGAMES (F2b + acabamento F1 no celular)
começou: esqueleto do arquiteto pronto (pacote `@vnbobo/modules`, API de módulos ampliada, registro no runtime e no
player; nada muda para o jogador até um módulo ficar `ready`); tarefas G1–G8 em `docs/PLANO_F2.md`.

**W5 (15/10/2026):** ONDA A do editor FEITA (E01–E05, E07, E09 — `docs/PLANO_F4.md` §0) e minigames G1–G7 FEITOS
(deck, loja, Heli, Bird e cirurgia `ready`; batalha e labirinto `beta` até o perfil — `docs/PLANO_F2.md` §0), com o
portão global verde. Próximo: a ONDA B do editor (E06, E08, E10, E11, E12, E13, E15) e, nos jogos, a G8 (perfis,
reimportação e a série inteira) com a G7b (cursor de toque e 2º dedo no runtime).

**W6 (16/10/2026):** ONDA B do editor FEITA (E06, E08, E10, E11, E12, E13, E15 — `docs/PLANO_F4.md` §0, "Fim da ONDA
B"): falta só a ONDA C, o **E14** (integração, roteiros, medidas, teste com pessoas), que pode começar já com a lista
de entrada da seção E14. Nos jogos, **G7b e G8 FEITAS** (`docs/PLANO_F2.md` §0, "Estado no fim da W6"): cursor de toque
e 2º dedo no runtime, perfis dos minigames, os 3 jogos reimportados e construídos, e TODOS os minigames do SUB e do
Salve `ready` no player publicado (a batalha desde 16/10). O critério da **F2b** ("SUB TESTE() completo no celular")
está conferido no Edge emulado (Android 800×360 com toques reais + PC) — a série inteira e as batalhas no site
publicado sem parâmetro; falta o teste no Android DE VERDADE (Erick). Boa parte da F3 já entrou pela F2b (cirurgia e
Salve de ponta a ponta, JANTAR de ponta a ponta, capítulo offline da G7); "5 jogos online" virou 3 (DECISOES #17) e pôr
no ar é com o Erick (GitHub Pages, `PUBLICAR.md` de cada site). Portão global verde.

**W7 (16/10/2026):** ONDA C do editor FEITA (**E14**: suíte de aceitação no Edge verde 3× seguidas, metas de
desempenho cumpridas, pendências da onda A fechadas — `docs/PLANO_F4.md` §0, "Fim da ONDA C"), **guia de uso** em
pt-BR para o Erick e o amigo (`docs/COMO_USAR.md`) e **aceitação final dos jogos** pelos sites construídos, jogados como
um jogador (4 majors e 8/9 minors corrigidos — `docs/PLANO_F2.md` §0, "Estado no fim da W7"). Portão global verde
(16/10, 08h40–08h45: 23 configurações de tipos, 192 arquivos / 3.127 testes, Prettier). Relatório ao Erick: `local/RELATORIO_W7.md`.

**W8 (16/10/2026) — F5:** o arquiteto da F5 implementou a **V01** no formato (FORMATO §5.3.1–§5.3.7: slide vinculado
resolvido de forma pura e determinística, nunca pelo caminho do jogador; projetos atuais continuam válidos sem
migração) e escreveu o **`docs/PLANO_F5.md`** (tarefas de dono disjunto em 3 ondas, critérios medidos). Em paralelo, a
trilha de áudio usa o ffmpeg (DECISOES #20). Portão global verde na entrega da V01 (16/10, 12h36–12h42: 23 configurações
de tipos, 196 arquivos / 3.362 testes + 3 pulados; Prettier 12h51). **Revisão adversarial da V01 aplicada no mesmo dia**
(2 revisores, 23 majors + 12 minors): guarda da F5 nos validadores (quem ainda não resolve RECUSA os campos), linhagem
`aliases` das cópias desvinculadas, desvincular com os descendentes indiretos, `revived`/`pickHeir` ao excluir a base,
emendas `fit` (fala longa), `custom`/`entrances` (animações dos estilos) e preferências do Auto/pular; o plano ganhou a
I01 (importador marca os papéis de fala) e a V09 (faixa com blocos), alcances sempre à vista e o caminho sem layout
(FORMATO §5.3.8, PLANO_F5 §6). Portão global verde depois da revisão (23 configurações de tipos; 197 arquivos / 3.396
testes + 3 pulados; Prettier).

**W8 (16/10/2026) — música mais leve (FEITA) e fechamento:** a trilha de áudio converte música e efeitos para **AAC-LC
96 kbps `.m4a`** no build com o ffmpeg do `ffmpeg-static` (DECISOES #20; formato escolhido por medição nas 65 faixas,
`packages/assets/CONTRACT.md` "W8"): SUB 174,33 → **140,14 MB**, Salve 12,57 → 12,02, JANTAR 30,60 → 27,00; o "Baixar
capítulo" do ep2 pede 72,0 MB (90,9 na W7). Duração, recortes, laços, volumes, música atravessando slides e capítulo
baixado tocando sem internet conferidos no Edge (Android emulado e PC), com verificação independente. Sem o ffmpeg
(pacote portátil do amigo) a música vai como está, com nota no Publicar — o build nunca quebra. No fechamento, o
arquiteto de plantão decidiu os pedidos cruzados (`docs/CONTRATO_MUDANCAS.md`, "W8 — trilha de ÁUDIO e fechamento"), a
trilha de áudio liberou `assets`/`cli` (a **P04** da F5 está pronta) e o portão global ficou verde (16/10, 14h17–14h27: 23 configurações de tipos; 198 arquivos / 3.401 testes + 3 pulados em 555 s; Prettier).
Relatório ao Erick: `local/RELATORIO_W8.md`. Próximo: disparar a **ONDA 1 da F5** (PLANO_F5 §2).

**W9 (16–17/10/2026) — F5, ONDA 1 FEITA:** o player e a prévia do editor RESOLVEM o slide vinculado (P01, com os ganchos
do player de VN), o verificador/build/report/capa/fidelidade conferem o RESOLVIDO (P03, P04 — os 3 jogos iguais byte a
byte), o importador marca os papéis de fala nos 3 jogos (I01, reimportados), e o editor ganhou a Nova Fala vinculada com
o alcance sempre à vista (V02), Personagens com imagens por arco/expressão (V04), Layouts de Jogo e o Slide Mestre (V05),
zonas de música (V06) e a detecção da compactação (V07a) — cada tarefa com verificação independente e correção final. No
fim, o arquiteto da F5 de plantão decidiu os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fim da onda 1"): emendas
pequenas do formato (sem versão nova), o critério (d) da P01 relido (a emulação de CPU 4× mede a si mesma), `noteEntry`
no store, faixa com Vínculo/Personagens/Layouts de Jogo, e a camada de VN nos projetos novos ENCAMINHADA à V03. Portão
global verde (17/10, 06h56–07h04: 23 configurações de tipos; 233 arquivos — 232 verdes + 1 pulado (o `e2e-f5`, opt-in) — / 3.874 testes + 6 pulados em 309 s; Prettier verde; logs em `local/.cache/w9/ONCALL/gate-{typecheck,test,lint}.log`). Próximo: a **ONDA 2** (V03, P02, V09, V07 — PLANO_F5 §0).

**W9 (17/10/2026) — F5, ONDA 2 FEITA:** o Painel de Fala grava a fala (com o ajuste da fala longa medido e refeito no mesmo
gesto), o Modo Roteiro e o colar do Word/Docs/WhatsApp viram falas vinculadas numa entrada e a **camada de VN está ligada
nos projetos novos** (V03); o player ganhou histórico, pular lidos, Auto, voltar fala, 3 tamanhos de texto, leitura em
retrato, lupa e menu rápido (P02); a faixa mostra selos e blocos recolhíveis de falas (V09); e os importados podem ser
compactados por seção, com conferência contra o original antes de aplicar (V07) — cada tarefa com verificação
independente e correção final. No fim, o arquiteto da F5 de plantão decidiu os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W9 —
F5: fim da onda 2"): o piso do tamanho do texto no render ("Grande" nunca deixa a fala menor que no Normal), o leitor de
VN no barril do runtime, a regra do alvo de toque oculto no verificador (com a exceção dos minigames), a fila das
miniaturas segura durante a rolagem, e o portão consertado (verde em tudo o que é da F5; o vermelho de 17/10 23h26 é só da trilha da F7 construindo `@vnbobo/deploy` e refatorando o importador ao mesmo tempo); o formato não mudou. Próximo: a **ONDA 3 — V08, aceitação
da F5** (a entrada exata no PLANO_F5, seção V08).

**W9 (18/10/2026) — F5 FECHADA no que é automatizável:** a **V08** (aceitação) mediu os 6 critérios no Edge com o build
de produção — o capítulo de teste escrito no editor com 61 falas e **0 objetos copiados** (1 ação por fala do mesmo
falante, 2 na troca), reestilizar o JANTAR compactado com **1 edição** (725 falas, só o `project.json` gravado), o
capítulo jogado no Android emulado (histórico, pular lidos, Auto, voltar fala, 3 tamanhos, retrato, sem rede) e o caminho
do Erick numa cópia do Salve (20 falas do "Ato III" com a mesma caixa do Ato II, 0 objetos copiados). A verificação
independente achou 2 majors no Recortar/Colar de slides da VN, corrigidos com teste (recortar + colar no mesmo projeto =
arrastar). No fechamento, o arquiteto da F5 de plantão **tirou a guarda da F5** (os validadores aceitam os campos do
slide vinculado por padrão), registrou os pedidos com dono (`docs/CONTRATO_MUDANCAS.md`, "W9 — F5: fechamento") e rodou
o portão global (18/10, 17h24–18h35: 26 configurações de tipos ok; 330 arquivos / 4.892 testes — os 15 vermelhos com a máquina disputada são 4 da trilha da F7 escrevendo ao mesmo tempo e 11 por tempo, todos verdes sozinhos; Prettier só com 2 arquivos da F7). Nenhum save, perfil ou versão do formato mudou. Relatório ao Erick:
`local/RELATORIO_W9.md`. Próximo: o **teste com pessoas da F5** (`docs/TESTE_COM_PESSOAS.md` §8 — a cena de verdade do
Ato III é do Erick) e a **F6** (`docs/PLANO_F6.md`), que pode disparar.

**W13 (18–21/10/2026) — F6 FECHADA no que é automatizável:** as 4 ondas — L00 (formato da lógica, FORMATO §5.9), L01
(esqueleto do editor); L02 (runtime/render: regras, temporizadores, HUD, barras, scripts), L03 (verificador e grafo do
mapa), L04-A (empacotador seguro + CSP), L05 (Variáveis e Dados em grade), L06 (condições e regras na interface); L04-B
(scripts no site publicado), L07/L08 (componentes por formulário e HUD do Capítulo), L09 (Mapa do Jogo), L10 (guia
Desenvolvedor com o CodeMirror 6); e a **L11 (aceitação)** — cada tarefa com verificação independente e correção final.
A L11 mediu no Edge (build de produção) o placar SEM copiar slide em **36 cliques** (a linha de base de antes: 67), a
mochila em 55, a reforma de uma CÓPIA do JANTAR pela interface (placar 1× no HUD, tablet 3 → 1) e o **Heli escrito como
script no editor e jogado no Android emulado** (vence e perde; 0 erro; 100/100 sementes). No fechamento, o arquiteto da
F6 de plantão conferiu a **saída da guarda da F6** (os validadores aceitam a lógica por padrão; um teste novo varre o
repositório atrás de quem valida sem a constante), decidiu os pedidos (`docs/CONTRATO_MUDANCAS.md`, "W13 — F6:
fechamento") e rodou o portão global — verde, 0 vermelho (21/10, 19h04–19h28: 27/27 configurações de tipos; 416 arquivos + 3 pulados / 5.900 testes; Prettier). Nenhum save, perfil ou versão do formato mudou. Relatório ao Erick:
`local/RELATORIO_F6.md`. Próximo: o **T0 e o teste com pessoas da F6** (`docs/TESTE_COM_PESSOAS.md` §9 — o critério do
amigo só fecha com eles), o Android de verdade, e a **F7** (W12 e B1/D2 em andamento — `docs/PLANO_F7.md`).

**W10–W15 (17–22/10/2026) — F7 FECHADA no que é automatizável:** o plano revisado (W10), o esqueleto S0 (W11), a onda 1
— D1 (publicação: cofre do token cifrado pelo Windows, envio ao GitHub num pacote só, Cloudflare, Vercel, itch.io,
.zip), B1 (build que lembra o endereço, pedaços com o conteúdo no nome, `noindex`, `vnbobo export`/`vnbobo deploy`), R1
(republicar sem misturar versões), I1 (importador no navegador), U1 (portátil que se atualiza, assinado), M1 (Remover
Plano de Fundo), L1 (privacidade e engine pública) e A1 (artes melhores) — e a onda 2 — D2 (Publicar ▾ no editor), I2
(Importar do PowerPoint no editor); os ganchos na F6 (W14); o fechamento das pendências (W15: formato/runtime/player/CLI,
editor/deploy/importador, limpeza de privacidade) e a **AC1 (aceitação)** com 3 revisões independentes e correção
final. A AC1 mediu no Edge, contra hospedagens de TESTE (nenhum token real, nada publicado de verdade): o **SUB
corrigido e publicado no GitHub com 2 cliques** do Publicar ao envio, 3 rodadas seguidas, a 2ª publicação só com o que
mudou; o **amigo** com o pacote portátil extraído num PC sem Node importando o `.pptx` e o JANTAR original (intacto),
editando uma fala e publicando num `.zip` jogado do começo ao fim no Android emulado (e no quadro do itch.io). No
fechamento, o arquiteto da F7 de plantão conferiu a **saída das guardas** (a F7 não criou guarda de campo: tudo o que
ela pôs no formato é aceito por padrão — um teste novo prende isso; as varreduras de guarda estão vazias), aplicou os
pedidos que eram dele (o ffmpeg com ambiente mínimo, o projeto `importer-e2e`, a entrada da F7 no CHANGELOG), conferiu
o `docs/COMO_USAR.md` botão a botão no pacote portátil, remontou o pacote com o guia final e rodou o portão global
(`docs/CONTRATO_MUDANCAS.md`, "W15 — fechamento da F7"). Nenhum save, perfil ou versão do formato mudou. Relatório ao
Erick: `local/RELATORIO_F7.md`. Próximo: o **MANUAL da F7** (`docs/TESTE_COM_PESSOAS.md` §10 — o repositório e o token
de verdade, publicar o SUB e abrir o link num Android, a chave das atualizações com a reserva offline, o amigo com o 1º
zip com o atualizador), os testes com pessoas da F4–F6 e a publicação da engine (MIT) quando o Erick quiser.

**W16 (22–23/10/2026) — as pendências pós-F7 com dono:** 4 tarefas em paralelo com verificação independente e o
fechamento do arquiteto de plantão. A **engine pública está PRONTA** para quando o Erick quiser publicar (a cópia
montada como a de um `npm ci`, sem baixar nada; os testes inteiros verdes nela com e sem `local/`; 40 min com a máquina
livre — `docs/PUBLICAR_ENGINE.md`); o **Publicar responde no clique** num projeto grande (o "~4 s sem responder" era a
janela esperando o servidor, não a página travada; agora mostra a espera e desiste em 2 min); o **Mapa do Jogo**
pré-carrega as imagens dos blocos prováveis (mediana do clique 24–57 ms nos 3 jogos); o **1º toque** no Android
emulado está explicado (o toque sempre chega — era o prazo fixo do roteiro sob carga) e o **2º slide seguido** com o
mesmo minigame de script tenta carregar de novo; a reimportação do PowerPoint não reenvia o que o projeto já tem; o
`project.json` publicado sem a origem das músicas/tabelas/variáveis; e as peças de forma (`@vnbobo/assets/notices`,
`@vnbobo/deploy/browser`, roteiros com o player em dia). Portão global verde; nenhum save, perfil ou versão do formato
mudou (`docs/CONTRATO_MUDANCAS.md`, "W16 — fechamento"; relatório ao Erick: `local/RELATORIO_F7.md`, apêndice W16).
Próximo: o mesmo de antes — o **MANUAL da F7** (`docs/TESTE_COM_PESSOAS.md` §10), os testes com pessoas da F4–F6 e a
publicação da engine, que agora só depende do Erick.

**W17 (23/10/2026) — caça a bugs pelo uso real:** cinco personas usaram o VNbobo como de verdade (o Erick criando e
continuando os jogos, o amigo com o pacote portátil, o jogador no celular, quem programa scripts e lógica, e quem força
quedas e casos de borda) e acharam **48 bugs — os 48 reproduzidos** por um confirmador independente (3 bloqueadores:
o minigame de script pulado com UM toque no palco, a derrota decidida no "Ao entrar" que prendia o jogador, e a
condição "visitou os slides…" sempre falsa depois de excluir um deles; 15 sérios; 30 menores). Três grupos
consertaram os 48 (pipeline 3, player 16, editor 29), cada um preso por teste que falha sem o conserto e conferido por
um verificador independente com o build de produção no Edge; o fechamento do arquiteto aplicou os pedidos entre os
grupos (o Verificar acusa `visited` de slide que não existe, comparação com valor de outro tipo e script que grava
variável não declarada; o service worker não espera a rede pelos pedaços imutáveis; o Publicar avisa a troca de tipo
de variável; o formato e o guia com as regras novas) e rodou o portão global. Nenhum save, perfil ou versão do
formato mudou (`docs/CONTRATO_MUDANCAS.md`, "W17 — fechamento"; relatório ao Erick: `local/RELATORIO_W17.md`).
Ficaram, com motivo e dono, 2 avisos novos do Verificar, 2 melhorias do render, o "Arrumar o nome da pasta" e o domínio
do GitHub no formulário do destino ("Pedidos da W17 — fechamento"). Próximo: o Erick testar à mão o que a W17 mudou
(`local/RELATORIO_W17.md`, "O que testar primeiro"), depois o MANUAL da F7 e os testes com pessoas.

**W18 (23/10/2026) — 2ª rodada da caça a bugs pelo uso real:** cinco lentes novas (o autor avançado no editor, o
jogador no celular, quem tenta quebrar com dados maliciosos, a regressão do que a W17 mudou e a troca de versões) acharam
**22 bugs — os 22 reproduzidos** (0 bloqueador, 8 sérios, 14 menores — contra 48 / 3 / 15 / 30 da W17): as Anotações
do slide iam para o site publicado; um título com `$'` publicava um site que nunca carregava; toda republicação mandava
baixar de novo os capítulos baixados; o jogo começava sem pausa (e com som) se o app saía da frente enquanto carregava;
o Voltar do Android não cancelava o "Baixar capítulo"; o ❚❚ cobria a Mochila no celular; Trazer para a Frente não
funcionava em slide com layout; o Home num item numerado engolia o que se digitava. Três grupos consertaram os 22
(pipeline 3, editor 11, player 8), com teste que falha sem o conserto e verificador independente no Edge (os 3
`needs_fixes` → correção final). O fechamento aplicou os pedidos entre os grupos (o ▶ some enquanto o minigame segura o
toque; o "Jogar no Celular" sem as Anotações; o nome da carta com `$` literal; o render com o marcador na margem e o
texto dividido no lugar em parágrafos com recuo — achado do plantão —, e a lista do editor com o recuo deslocado do
PowerPoint; o aviso do Verificar para o gatilho sem "Recebe Toque"; o formato e os guias) e rodou o portão global.
Nenhum save, perfil ou versão do formato mudou (`docs/CONTRATO_MUDANCAS.md`, "W18 — fechamento"; relatório ao Erick:
`local/RELATORIO_W18.md`). Ficou para o Erick a linha da meta do portátil na `DECISOES.md`. Próximo: o Erick testar à
mão o que a W18 mudou (`local/RELATORIO_W18.md`, "O que testar primeiro"); uma 3ª rodada só depois dos testes com
pessoas (o relatório explica).

**W19 (24/10/2026) — o projeto agora se chama VNbobo** (decisão #23): o rename de tudo o que se vê e do que o
desenvolvedor usa (editor, site, pacote portátil, CLI `vnbobo`, pacotes `@vnbobo/*`, variáveis `VNBOBO_*`, rotas e
ganchos, guias), com o que já existia continuando a funcionar — `npm run novelo` e `NOVELO_*` como nomes antigos, a
pasta `Documentos\Novelo` de quem já a tinha, o cofre de tokens copiado da pasta antiga, as chaves de assinatura onde
estavam, o pacote portátil "Novelo" que se atualiza para o VNbobo, a página aberta antes de atualizar falando com o
servidor novo, os scripts com `novelo/kit`. O formato continua `novelo/1` e as chaves gravadas no navegador e nos sites
também (inventário e motivos: `docs/CONTRATO_MUDANCAS.md`, "W19 — rename"; FORMATO.md explica o id). Em seguida (pedido
do Erick): a 3ª rodada da caça a bugs e, depois dela, um jogo grande produzido como teste.

**W19 (24–25/10/2026) — 3ª rodada da caça a bugs pelo uso real:** quatro lentes (um jogo grande feito do zero no
editor — 1.076 slides em 3 capítulos —, um PowerPoint novo que não é dos 3 jogos, a regressão da W18 e uma sessão longa
jogando) relataram **29 achados — 28 reproduzidos** (1 bloqueador, 12 sérios, 15 menores — contra 22 / 0 / 8 / 14 da
W18 e 48 / 3 / 15 / 30 da W17). A alta veio do terreno novo (o PowerPoint comum, que não é quiosque, e o jogo grande
escrito no editor); a regressão da W18 achou só 4 e a sessão longa, 1. O bloqueador: num PowerPoint comum as animações
"Ao Clicar" nunca apareciam. Os sérios: a música "Tocar entre slides" empilhada, sons/WMV/Zoom/relatório da importação,
as Configurações de Ação travadas e o "Ao clicar com o mouse" invisível, o Inventário com lista existente, os capítulos
sem caminho entre eles, a Mochila estilhaçando o Mapa, o "Já visitou os slides…" e a memória dos sons. Três grupos
consertaram (editor 14, importação 9, jogo 5) com teste que falha sem o conserto e verificador independente no Edge (o
jogo passou de primeira; importação e editor `needs_fixes` → correção final, cada um com uma regressão séria criada
pelo próprio conserto e pega a tempo). O fechamento aplicou os pedidos entre os grupos (o "Jogar no Celular" sem o que
não é publicado, o aviso `asset.unsupportedFormat` do Verificar, o código `action.approx` da importação, o "Continuar"
que não volta ao fim do jogo, o formato e os guias), montou o pacote portátil novo e rodou o portão global. Nenhum save,
perfil ou versão do formato mudou (`docs/CONTRATO_MUDANCAS.md`, "W19 — fechamento"; relatório ao Erick:
`local/RELATORIO_W19.md`). Ficaram 4 perguntas ao Erick (o fim do último capítulo, o teclado numa apresentação comum,
as formas do Slide Mestre, a meta de 2,5 MB) e 4 adiamentos com motivo. Próximo: o Erick testar à mão o que a W19 mudou
(`local/RELATORIO_W19.md`, "O que testar à mão primeiro") e o jogo grande de teste (DECISOES #24), com os recursos
genéricos que ele pedir (F8).

**F8 (25/10/2026) — EM ANDAMENTO: plano escrito.** O jogo grande de teste (DECISOES #24) mora FORA do repositório; a
análise dele deixou um rascunho da F8 e um diário de necessidades (170 entradas dos agentes que montaram o pipeline e
os roteiros dos primeiros capítulos). O arquiteto da F8 triou o diário em 67 temas genéricos (53 entram na F8, 10 vão
para a F9, 4 não valem — `docs/PLANO_F8.md`, Anexo A) e escreveu o plano com o desenho normativo
(`docs/F8_DESENHO.md`): **onda 1** — S0 (esqueleto do pacote `@vnbobo/screenplay` e os campos do formato, todos
aditivos e opcionais, sem `novelo/2`), S1 (extração mecânica do player e do runtime, sem mudar comportamento), F8.01
(projeto em qualquer pasta), F8.03a (roteiro → projeto, núcleo), F8.11 (Gelasio no lugar da Georgia), F8.12 (varredura
com fontes privadas externas); **onda 2-pipeline** — F8.03b (regras de continuidade), F8.03d (encenação de vitrine),
F8.13a/b (prova sem jogar), F8.16 (avisos do Verificar), F8.02 (abrir projeto grande no editor); **ondas 2a/2b** — tema,
saves, estado de passagem; título e saída, leitura/intensidade/teclado, áudio, revisita, conteúdo sensível; **onda 3**
— pacote Windows, "Atualizar do roteiro" (opcional) e a aceitação com um projeto SINTÉTICO. Matriz de propriedade sem
dois donos no mesmo arquivo ao mesmo tempo; nada do jogo no repositório (Anexo B do plano). Decisões menores da F8
registradas no plano (§5) para o Erick passar à `docs/DECISOES.md`. No mesmo dia, o plano foi revisto por duas revisões
independentes (viabilidade e privacidade/genericidade: 19 achados, todos tratados — `docs/CONTRATO_MUDANCAS.md`, "F8 —
correção do plano"). **Onda 1 FECHADA em 26/10** (S0, S1, F8.01, F8.03a, F8.11, F8.12; portão global verde com 6.812
testes, classe A = 0 — "F8 — onda 1: fechamento"; situação e marcos para a onda 2 no `docs/PLANO_F8.md` §0). **Ondas 2a e 2-pipeline FECHADAS em 28/10** (tema, saves completos,
estado de passagem; roteiro com PE10 e os outros pedidos do jogo de teste, regras de continuidade, vitrine ligada no
`vnbobo roteiro`, snapshot/folha de revisão, caminhos, avisos novos do Verificar, abrir projeto grande no editor —
"F8 — onda 2a e 2-pipeline: fechamento"; trocas de dono e herança da 2b no `docs/PLANO_F8.md`). **Onda 2b e continuação da 2-pipeline FECHADAS em
28/10** (título desenhado e Sair só onde o hospedeiro sabe sair, leitura/intensidade/teclado/acessibilidade, volume geral e
estado vazio honesto, revisita segura e capítulos sem spoiler, conteúdo sensível e avisos de conteúdo; caminhos com
funções de passagem, `dy=` que sobrevive à troca de expressão; todos os ganchos ligados no player e no runtime e um e2e
de integração no Edge — "F8 — onda 2b: fechamento"; herança da onda 3 no `docs/PLANO_F8.md`). **Onda 3 FECHADA e
F8 CONCLUÍDA em 28/10** no que é automatizável: pacote Windows do jogo (`vnbobo export --windows`, abre em ~1,5 s sem
instalar nada) e a aceitação com o projeto sintético nos 10 roteiros, no modo estrito (os defeitos de teclado/foco e o
histórico do Continuar consertados no fechamento) — "F8 — onda 3 e fechamento da F8". **Depois do fechamento (29/10):**
a **F8.03c** (Arquivo › Atualizar do roteiro no editor: ajustes do editor sobrevivem, as falas novas chegam) e o
**PE14** (`aoTerminar` no `roteiro.json`: o fim do capítulo segue para o próximo sem passar pelo título) — "F8 —
depois do fechamento: PE14 e F8.03c". Ainda em 29/10: a **guarda de estrutura** do gerador (a regeneração recusa
desfazer slide/objeto incluído ou apagado no editor junto de um ajuste; a marca guarda os IDs; bytes do projeto
iguais) e os pedidos **PE15–PE21** do jogo de teste (ROTEIRO v0.4: balão ancorado em figurante, toque ≥ 44 px no
menu de escolha no celular, `@escolha faixa=`, erro na redeclaração condicional ambígua, aviso de `camada=`
tardia, borda esfumada dos bustos, sem respiro vazio antes do `@junta`) — "Depois da F8: guarda de estrutura e
pedidos do jogo de teste (PE15–PE21)". Ainda em 29/10, o lote B: **PE22** (ROTEIRO v0.5: `contentWarning` no
capítulo do `roteiro.json` — o aviso de conteúdo da F8.15 passa a aparecer num jogo feito pelo roteiro — e o aviso
de chave desconhecida com "quis dizer"), **PE24** (publicar um projeto gerado com `patches/` próprios: a marca
registra a situação de cada patch; "gere de novo" quando mudou) e **PE23** no player (menu de escolha sem buracos das
opções escondidas, refeito com o menu aberto e ao girar o celular, com as alturas pelo `setSize` novo do render;
correção do PE16 para os importados no jogo publicado) — "Depois da F8: pedidos do lote B do jogo de teste
(PE22–PE24) e o menu de escolha". Em 30/10, os pedidos **PE25–PE37** (ROTEIRO v0.6: correção declarada das ações
antes de uma caixa dentro de um `@se`; `@clique botoes`; botões `retomar`, `chamar:`/`retornar`, `revisitar:<cena>:cena`,
`menu:salvar_rapido`/`carregar_rapido` e `confirmar`; no `roteiro.json`, `titulo`, `jogador` e a `pausa` do topo; no
palco, `retrato` com encaixe e `escalaLeitura`; `@escolha pilha=`) e, no jogador, o título desenhado sem ≡/❚❚ e sem
gravar, a confirmação nativa, a revisita com alcance e o toque ≥ 44 px nos botões das telas desenhadas — "Depois da F8:
pedidos das telas desenhadas e do jogador (PE25–PE37)". Ainda em 30/10, os pedidos **PE38–PE42** da adoção da v0.6
(ROTEIRO v0.7: `gravar` no capítulo, `confirmar=<tipo>` em qualquer `@botao`, `replaying()` e a correção declarada
dos IDs de passos — PE39) e, no jogo, as telas de menu (`launcher` de um jogo com título desenhado) sem gravar, a
revisita sem concluir capítulo no perfil, "Revisitar" só para o capítulo concluído e o título zerando a pilha de
chamadas — "Pedidos da adoção da v0.6 (PE38–PE42)". Em 31/10, os pedidos **PE43–PE46** da validação D7 (distribuição
web/celular e ritmo): o pacote do itch.io agrupa as imagens dos slides em pacotes de mídia quando o jogo passaria de
1.000 arquivos (sem perda; lidas por `blob:`), offline depois de UMA visita (o aquecimento do service worker) com o
aviso "sem conexão" uma vez por queda, a pausa desenhada pedindo para girar em pé e nenhuma imagem pela metade na
entrada fria em rede lenta (visão nova invisível até o `ready`, `holdUndecoded` depois do teto; teto de 8 s em rede
lenta) — "Pedidos da validação D7 (PE43–PE46)". Ainda em 31/10, os pedidos **PE47–PE50** da adoção do pacote do
itch.io: a entrada fria com pacotes dentro do teto (o slide entra com o teto vencido e cada imagem aparece com o
esmaecer quando o pacote dela chega; a pré-carga espera), o "Carregando…" e a guarda nas telas de menu (título
desenhado, Carregar), a memória dos pacotes por seção (R1-06), as poses de personagem dentro dos pacotes, pacotes por
capítulo ("Baixar capítulo" sem sobra) e o `retained.json` vazio no export (0 404) — "Pedidos da adoção do itch.io
(PE47–PE50)". Ainda em 31/10, os pedidos **PE51–PE53** da adoção da `90f5214`: a imagem provisória/miss
transparente (antes azul 50 %), o fundo do slide baixando primeiro e a revelação (fala, ▶) só com ele, o "Carregando…"
numa navegação comum que demora (R1-04), o "Baixar capítulo" com só o retorno mínimo dos lançadores (sem extras/
galeria) e a pergunta com as duas partes, a conta única de imagens (`playAssetIds`) no offline e no índice dos pacotes,
e o resumo do export sem o `retained.json` em "Fica fora do envio" — "Pedidos da adoção da 90f5214 (PE51–PE53)".
Em 02/11, o pedido **PE54** da adoção da `e8f44aa`: o fundo que segura a revelação também quando é uma imagem dentro
de grupos (com a transformação dos grupos, cobertura ≥ 95 %), a maior imagem grande (CG ≥ 40 % do palco) segurando
também, no mesmo teto extra (R1-02), e o R1-03 (avisos de teto em rede normal) medido como CARGA da máquina, não
regressão — "Pedido da adoção da e8f44aa (PE54)".
Em 03–07/11, o pedido **PE55** da adoção da `dcde9df`: o fundo e a CG grande SOLTOS (fora de pacote: a imagem
"compartilhada" do itch.io e todo fundo do site comum) também seguram a 1ª fala em rede lenta — pré-carga da mesma URL
(`Image` + `decode()`, 1 requisição) no mesmo teto extra do PE52; Carregar/Continuar usam o mundo do SAVE; o "visível
na entrada" do fundo/`hold` passa a aplicar `visibleWhen` e a tirar os alvos de efeito de entrada de clique; R1-04
medido sem buraco (sem conserto) — "Pedido da adoção da dcde9df (PE55)".
Pendente: "Baixar extras e galeria" à parte. Próximo: o teste com pessoas da F8 (outro PC, Android de verdade, o jogo
grande de verdade — `docs/TESTE_COM_PESSOAS.md`) e a **F9** (`docs/PLANO_F8.md` §8).

### Situação por fase (conferida critério a critério no fim da W7; F3 atualizada no fim da W8; F5 no fechamento, W9 18/10; F6 no fechamento, W13 21/10; F7 no fechamento, W15 22/10; pendências pós-F7 na W16, 23/10; caça a bugs pelo uso real na W17 e na W18, 23/10, e na W19, 24–25/10; F8 aberta com o plano em 25/10; onda 1 da F8 fechada em 26/10; ondas 2a e 2-pipeline em 28/10; onda 2b em 28/10; F8 concluída em 28/10)

| Fase | Situação | Critério "pronto quando" | O que falta |
|---|---|---|---|
| **F0** | **FEITA e ACEITA** (13/10) | 6 arquivos importam e validam; prévia no PC; fidelidade de todos os slides com média; verificador em todos — conferido na T13 e por revisor independente (`docs/VERIFICACAO.md` §8) | — |
| **F1** | **entregas FEITAS**; critério depende do Erick | player mobile (toque, áudio, PWA, saves, pausa, pré-carga), regras do SUB, zonas de música, launcher, teclado de senha, campo de texto, hover por arrasto, kit de deploy (GitHub Pages/Vercel/Cloudflare): tudo no site construído do SUB, ep3 + launcher jogados no Edge (Android emulado e PC) | **pôr num link** (GitHub Pages/Vercel — passos no guia §3) e **testar no Android do Erick e do amigo** |
| **F2a** | **FEITA no Edge emulado** | "ep1 → ep3 do começo ao fim no celular": a série inteira num save (Android 800×360 com toques reais, 1.669 passos, 0 erro; PC 1.676) | o mesmo num Android de verdade |
| **F2b** | **FEITA no Edge emulado** | "SUB TESTE() completo no celular": todos os minigames `ready` no publicado sem parâmetro (batalha, deck, loja, Heli, Bird, labirinto, cirurgia) e a dungeon e os labirintos de hover pela conversão + cursor de toque; W7: tutoriais para o toque, dica do cursor, música depois de queda de rede | o mesmo num Android de verdade |
| **F3** | **FEITA no que cabe ao código** | "5 jogos online" virou **3** (DECISOES #17): Salve (13 cirurgias) e JANTAR (labirintos obrigatórios) jogados inteiros; jogo offline por capítulo (com o tamanho antes de baixar); "reduzir flashes" nas Configurações; APK opcional não feito (DECISOES #1); W8: música em AAC (SUB 140 MB, ep2 offline 72 MB) | **pôr os 3 no ar** (Erick); ouvir a música comprimida no Android e, se houver, no iPhone (`docs/TESTE_COM_PESSOAS.md` §5.6) |
| **F4** | **FEITA no que é automatizável** | "corrigir e republicar sem PowerPoint" (o ep3 do SUB aberto, corrigido e gravado pelo roteiro de engenharia; o SUB publicado pelo editor: Publicar 6,5 s, 963 arquivos); Fala v0: 20 falas com **1 ação** do mesmo falante e **2** na troca, contadas; E14 verde 3× | **teste com pessoas** (Erick e amigo, 5 tarefas) e registros com aparelho real (QR, hospedagem, PC sem Node) — `docs/TESTE_COM_PESSOAS.md` |
| **F5** Camada de VN | **FEITA no que é automatizável (W9, 18/10)**: as 3 ondas — P01, P03, P04, I01, V02, V04, V05, V06, V07a; V03, P02, V09, V07; **V08 aceitação** com verificação independente e correção final (PLANO_F5 §0); a guarda da F5 saiu (os validadores aceitam por padrão); antes, na W8, V01 (formato) FEITA e REVISADA; plano das tarefas em `docs/PLANO_F5.md` | escrever o Ato III do Salve sem duplicar nada — automatizável medido na V08: 61 falas no capítulo de teste e 20 numa cópia do Salve com **0 objetos copiados**, reestilizar 725 falas do JANTAR = 1 edição, o capítulo jogado no Android emulado | **MANUAL**: o Erick escrever uma cena de verdade do Ato III, o amigo do JANTAR (Modo Roteiro, "só nesta fala"), o Android de verdade (`docs/TESTE_COM_PESSOAS.md` §8); pós-F5 com dono: toque na transição de entrada, ⏩ mais rápido, `line.fit` ao compactar, o `refuse` do importador (I1 da F7) |
| **F6** Lógica e scripts | **FEITA no que é automatizável (W13, 21/10)**: as 4 ondas — L00 formato (FORMATO §5.9), L01 esqueleto do editor; L02 runtime/render da lógica, L03 verificador + grafo do mapa, L04-A empacotador seguro + CSP, L05 Variáveis e Dados, L06 condições e regras; L04-B scripts no site publicado, L07 componentes, L08 HUD do Capítulo, L09 Mapa do Jogo, L10 guia Desenvolvedor (CodeMirror 6); **L11 aceitação** com verificação independente e correção final; a guarda da F6 saiu (os validadores aceitam por padrão) — `docs/PLANO_F6.md` §0 "FECHAMENTO" | o amigo faz placar/inventário sem copiar slide e o Erick escreve um minigame em TS no editor — automatizável medido na L11: placar em 36 cliques (base 67, razão 0,54), mochila em 55, 0 slide copiado, a reforma de uma CÓPIA do JANTAR pela interface (placar 1× no HUD, tablet 3 → 1), o Heli de script (98 linhas) jogado no Android emulado (vence/perde, 0 CSP, 100/100 sementes) | **MANUAL**: o T0 e o teste com pessoas (`docs/TESTE_COM_PESSOAS.md` §9 — **o critério do amigo continua ABERTO** até lá), o Android de verdade (o Heli e o "+1" do placar), o roteiro do VS Code, a migração do JANTAR do Erick (pergunta 12); pós-F6 com dono na F7: `ENGINE_ACCEPT` na I2/R1, o "Continuar" depois de Carregar (player), `ModuleDecl.id`/`left()` no formato (AC1) — **todos FEITOS na W15** |
| **F7** Publicação e extras | **FEITA no que é automatizável (W15, 22/10)**: S0; D1, B1, R1, I1, U1, M1, L1; D2, I2, A1; os ganchos (W14); o fechamento (W15: formato/runtime/player/CLI, editor/deploy/importador, privacidade); **AC1 aceitação** com 3 revisões independentes e correção final; o **fechamento do arquiteto** (nenhuma guarda de campo da F7 — teste `format/test/f7-close.test.ts`; os pedidos dele; o guia conferido no pacote portátil; portão global) — `docs/PLANO_F7.md` §0 "FECHAMENTO" | abrir → editar → publicar → mandar o link — automatizável medido na AC1: o SUB publicado no GitHub FALSO com **2 cliques** (3 rodadas seguidas; o 2º envio só com o que mudou, 1 commit; canário 0 em toda saída), o amigo importa o `.pptx` (e o JANTAR original) no pacote portátil extraído, edita e publica num `.zip` jogado do começo ao fim no Android emulado (e no iframe do itch) | **MANUAL**: o repositório e o token de verdade (Contents + Pages bastam?), o SUB publicado e o link num Android, `edge://settings/passwords`/Win+V, o cofre noutra conta do Windows, a chave de assinatura (`--init-key` + reserva offline), o amigo com o 1º zip atualizável (`docs/TESTE_COM_PESSOAS.md` §10); as regras da F7 no `CLAUDE.md`/`DIRECAO.md` (pergunta ao Erick); as perguntas do PLANO_F7 §5 seguem com o padrão. Pós-F7 com dono: **FEITAS na W16** (o começo do Publicar responde no clique, a engine pública PRONTA, `@vnbobo/assets/notices`, o `startEditor` com o player em dia, `start.have`, a origem do catálogo fora do site); ficam para a próxima fase do editor a fila da abertura no servidor, a cauda do clique no Mapa, o Mapa no celular deitado e acabamentos do Publicar (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da W16 — fechamento") |
| **F8** Acabamento de VN comercial e produção em escala | **CONCLUÍDA no que é automatizável (28/10)**: todas as ondas e a AC (modo estrito, 10 roteiros) fechadas; **F8.03c (opcional) ainda aberta** | escrever um jogo grande em texto, gerar, revisar sem jogar, jogar com acabamento comercial e entregar num pacote Windows de dois cliques — a medir na AC com o projeto sintético de aceitação | o MANUAL: o pacote Windows noutro PC, o Android de verdade e o jogo grande de verdade com o Erick; a F8.03c (opcional); depois, a **F9** |

## O que é F0 e o que é F1 (fronteira)

**F0 (feita em 13/10/2026)** — fundação verificável no PC:
- `@vnbobo/format` completo (feito); revisão adversarial aplicada e formato CONGELADO para a onda 1
  (12/10/2026 — ARQUITETURA §10, `docs/CONTRATO_MUDANCAS.md`).
- Importador: os 6 arquivos convertidos, com perfis SEMENTE (navegação SUB, convenções Salve, JANTAR),
  VBA extraído, relatório, patches.
- Geometria (todos os presets dos jogos + custGeom), renderer completo (formas, texto, imagens,
  efeitos), runtime com navegação, ações, timeline, transições (corte/esmaecer/Morph), saves básicos.
- Player mínimo (sem acabamento mobile) + `vnbobo preview` + `?still=` para fidelidade.
- Pipeline de assets e `vnbobo build` (site estático funcional, ainda sem template de deploy).
- Verificador de fluxo e ferramenta de fidelidade (checagem de sanidade, DECISOES #19) com relatório dos 4.335
  slides importados (4.340 nos originais menos 5 rascunhos ocultos inalcançáveis removidos com aviso).

**F1 (depois)** — tudo que é "celular de verdade" e "SUB jogável": toque para jogar, gire o celular,
áudio destravado, PWA offline, pausa/slots/código de save no player, regras completas do SUB (músicas,
`DarCartaMaisIr`, `Assassinar`…), teclado de senha/campo de texto do ep3, hover por arrasto com zona de
início, template de deploy (GitHub Actions / Vercel), teste no Android, ferramenta de RASTERIZAÇÃO
(Edge local com as fontes instaladas no PC do autor) para os títulos decorativos, fontes de símbolos e
3D (`raster` do formato), pausa do SUB como sobreposição (`Chapter.pauseSlide`).

O plano de execução da F0 (tarefas paralelas por agente) está em `docs/PLANO_F0.md`.
