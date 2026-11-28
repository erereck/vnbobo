# Plano da F8 — acabamento de VN comercial e produção em escala, tarefas paralelas por agente

> Para disparar os agentes da F8. Mesma linha dos `docs/PLANO_F0.md`…`docs/PLANO_F7.md`: cada tarefa tem DONO
> (caminhos que só ela edita), dependências, critérios de pronto MEDIDOS e testes esperados. Leia antes de qualquer
> tarefa: `CLAUDE.md`, `docs/DECISOES.md` (#6, #19, #21, **#23**, **#24** e as decisões menores da W19),
> `docs/ARQUITETURA.md` (§2, §5, §7), `docs/FORMATO.md` (§3, §4, §5.1–§5.3, §5.9, §7, §8, §9, §10, §11.2),
> `docs/EDITOR.md` (§8.4), **`docs/F8_DESENHO.md`** (o desenho concreto — normativo para as tarefas desta fase), o
> `docs/PLANO_F7.md` §1 (as regras de medida valem aqui) e o `CONTRACT.md` do pacote em que vai trabalhar (a SUA seção).
>
> **Origem.** A decisão #24: o Erick passou um jogo grande (visual novel própria, FORA do repositório) para o Claude
> produzir no VNbobo como TESTE e VITRINE; o que faltar entra na engine como recurso GENÉRICO, testado com dados
> sintéticos. Duas entradas, lidas e triadas por este plano (só leitura, fora do repositório): o **rascunho da F8** feito
> na análise do jogo (estado de partida medido, S0, S1, F8.01–F8.12, AC, matriz, formato, riscos) e o **diário de
> necessidades** escrito pelos agentes que montaram o pipeline e os roteiros dos primeiros capítulos (170 entradas,
> muitas reforçando outras — a fonte do que está "nas entrelinhas"). A triagem do diário, só com temas genéricos, está
> no **Anexo A**. Nada do jogo entra aqui (regra 2; resultado da varredura no Anexo B).

Critério da fase: **escrever um jogo de VN grande em texto, gerar o projeto, revisá-lo sem jogar, jogá-lo com o
acabamento de VN comercial (título desenhado, saves completos, opções de leitura e intensidade, revisita que não toca
na campanha, conteúdo sensível com alternativa) e entregá-lo num pacote Windows que abre com dois cliques, sem
instalar nada.** Medido na AC com um projeto SINTÉTICO de aceitação (§AC).

## 0. Estado de partida (arquiteto da F8, 25/10/2026)

> **Situação em 26/10/2026 — onda 1 FECHADA** (registro: `docs/CONTRATO_MUDANCAS.md`, "F8 — onda 1: fechamento").
> S0 (marcos 0 e 1: campos do formato da §1 do F8_DESENHO + janela de stubs INERTES no runtime), S1 (player e runtime
> em módulos, ganchos vazios), F8.01 (`--dir`/`VNBOBO_PROJECT_DIR`, `engine` no `build.json`), F8.03a (`vnbobo roteiro`,
> IDs estáveis, `--vincular` com o gancho no `build`/`verify`), F8.11 (Gelasio no lugar da Georgia), F8.12 (varredura
> com fontes privadas externas). Portão global verde (6.812 testes; 2 sensíveis a carga verdes sozinhos); classe A = 0.
>
> **Marcos prontos para a onda 2:** formato completo da F8 (sem `novelo/2`); `locateProject`/`locateForCommand` para os
> comandos novos (snapshot, revisao, caminhos — F8.13a/b); `@vnbobo/screenplay` com o compilador e as travas de ID
> (F8.03b/03d escrevem regras e encenação sobre ele); stubs a trocar, cada um no seu arquivo: `core/menu.ts` backlog/quit
> e `hasSave` em `core/eval-functions.ts` → F8.04; `dom/saves.ts#hasSave` → F8.06; `dom/revisit.ts` (replay/at/set) →
> F8.09; `core/passage.ts` (here/times/chosen) e `core/logic.ts#exprDeps` → F8.14; `player/src/settings/controls.ts` →
> F8.07; `settings/audio.ts` → F8.08.
>
> **Abertura da onda 2 (26/10/2026, plantão):** os pedidos do jogo de teste (PE01–PE13) triados na seção "Pedidos do
> jogo de teste" (depois da F8.02), com a tarefa NOVA **F8.03a-fix** na onda 2-pipeline; registro em
> `docs/CONTRATO_MUDANCAS.md`, "F8 — onda 2: abertura".
>
> **Onda 2a e onda 2-pipeline FECHADAS (28/10/2026, plantão)** — registro e números em `docs/CONTRATO_MUDANCAS.md`,
> "F8 — onda 2a e 2-pipeline: fechamento". 2a: F8.05 (tema), F8.06 (saves), F8.14 (passagem); 2-pipeline: F8.02,
> F8.03a-fix (PE10 e os outros PE do núcleo), F8.03b, F8.03d (ligada no registro padrão: `vnbobo roteiro` compila a
> vitrine), F8.13a, F8.13b (fase 1), F8.16. O plantão ligou no `player/src/app.ts` o tema e os saves (F5/F9,
> miniatura, histórico ao carregar), no `dom/game-runtime.ts` a revisita e o `visibleWhen` dos saves, exportou a
> miniatura no barril do `assets`, tirou do `object.underDialogue` o painel NVL e soltou a miniatura `?w=` do editor do
> plano de variantes. **A onda 2b pode começar** (F8.04, F8.07, F8.08, F8.09, F8.15) com as trocas de dono da §2.1 e a
> lista "O que a onda 2b herda" (seção "Fechamento da onda 2a", depois da F8.14).
>
> **Onda 2b e continuação da 2-pipeline FECHADAS (28/10/2026, plantão)** — registro e números em
> `docs/CONTRATO_MUDANCAS.md`, "F8 — onda 2b: fechamento". 2b: F8.04 (título desenhado e saída), F8.07 (leitura,
> intensidade, teclado, acessibilidade), F8.08 (volume geral e estado vazio), F8.09 (revisita e capítulos sem spoiler),
> F8.15 (conteúdo sensível e avisos); 2-pipeline: F8.13b fase 2, F8.03a-fix rodada 3, build do tema e das famílias
> diretas. O plantão ligou TODOS os ganchos pedidos no `player/src/app.ts` e no `runtime/src/dom/game-runtime.ts`, o
> `StageItem.offsetY` do `dy=` e um e2e de integração no Edge (`player/test/e2e-f8-oncall-2b`). **A onda 3 pode
> começar** (F8.10, F8.03c opcional, F8.AC) com a lista "O que a onda 3 herda" (seção "Fechamento da onda 2b", depois
> da F8.15).
>
> **Onda 3 FECHADA e F8 FECHADA no que é automatizável (28/10/2026, plantão)** — registro e números em
> `docs/CONTRATO_MUDANCAS.md`, "F8 — onda 3 e fechamento da F8". F8.10 (pacote Windows: abrir mediana 1,5 s com perfil
> novo, sem `node` no PATH e rede bloqueada; X → 0 `node.exe`; zip ~40 MB) e F8.AC (roteiros (1)–(10) no modo ESTRITO,
> 0 defeito conhecido depois dos consertos do plantão — pausa desenhada no teclado, foco inicial/de volta, Continuar
> com histórico, `completeChapter` no fim do capítulo gerado). Portão global: typecheck 29/29, 8.040 testes (os 12
> vermelhos do portão sob carga verdes sozinhos), lint ok; privacidade classe A = 0. **Aberto:** o
> MANUAL (outro PC, Android de verdade, o jogo grande de verdade — `docs/TESTE_COM_PESSOAS.md`, seção F8); a F9 (§8 e
> os adiamentos registrados no fechamento).
>
> **Depois do fechamento (29/10/2026, plantão): F8.03c FEITA** (Arquivo › Atualizar do roteiro no editor — verificada;
> o plantão ligou a página só em projeto gerado, o comando `file.screenplayUpdate`, o `ProjectSummary.generated` e o
> barril `@vnbobo/cli/screenplay`) e **PE14** (`aoTerminar` no `roteiro.json`; o plantão apagou o automático do
> capítulo concluído por encadeamento). Registro e números: `docs/CONTRATO_MUDANCAS.md`, "F8 — depois do fechamento:
> PE14 e F8.03c".
>
> **Descobertas da onda 1 que mudam a onda 2:** (1) o `@vnbobo/cli/site` não pode alcançar o `@vnbobo/screenplay` nem o
> runtime — código novo de comando entra por import tardio ou fica fora do grafo do site (`cli/test/f8-s0-commands`);
> (2) todo validador chamado fora do formato passa `ENGINE_ACCEPT` (`format/test/f6-close` varre o repositório); (3)
> com várias tarefas ao mesmo tempo, rodar o portão com `VNBOBO_MAX_WORKERS=4`; os testes no Edge precisam de prazo
> próprio (120 s, como a CLI e a F8.11) e o `afterAll` pode deixar Edge órfão; (4) palavras "sintéticas" curtas e
> comuns podem casar com texto dos jogos importados: rodar `tools/privacy` `tree` antes de entregar; (5) num bundle
> minificado, padrões privados com menos de 6 caracteres não são acusados (só no fonte); (6) pendentes do plantão para a
> onda 2: `vnbobo deploy --dir` (dono F7), texto do PUBLICAR_ENGINE §2/Anexo B sobre as fontes extras, folgas de tempo
> pedidas aos donos de `player/test/e2e-network`, `editor/test/deploy-app` e `cli/test/roteiro-tremor-edge`.

Medido em 24/10/2026 na análise do jogo grande com um projeto SINTÉTICO gerado por script, na ordem de grandeza de um
jogo de VN grande (pouco mais de uma dúzia de capítulos, mais de cem seções, 10 mil falas vinculadas com troca de
expressão em cerca de um terço, uma tela cheia a cada 30 falas, dezenas de escolhas, imagens de cor única); Edge
headless, uma rodada, máquina disputada (marcadores privados em `local/.cache/`). Os símbolos foram conferidos no
código em 25/10 (commit `bd4012c` + a `DECISOES.md` da W19 sem commit); as linhas citadas mudam, o símbolo vale mais.

| O que existe | Medido / lido | Onde |
|---|---|---|
| Núcleo de VN | fala vinculada, layouts ADV/NVL/balão/chat/inline com vagas, personagens com expressões, máquina de escrever por grafema, histórico da sessão, Auto, pular só o lido, voltar fala, escolhas com teclado | FORMATO §5.3, `player/src/vn.ts`, `player/src/backlog.ts` |
| Escala do formato | 10 mil slides/falas: `project.json` ~750 KB, seções ~7 MB (~715 B/slide); validar + integridade + resolver ≈ 2,9 s, 0 erro | script sintético (24/10) |
| Verificar Jogo / Mapa | 3,8 s (`verifyProject`) / 2,2 s | `@vnbobo/verify` |
| Player | abrir 233 ms; título 152 ms; 1º slide 578 ms; **fala → fala p50 17 ms, p95 25 ms**; heap 11–16 MB; ~250 nós DOM | Edge headless |
| Saves | perfil 3,7 KB e automático 5,9 KB depois de 300 falas | IndexedDB |
| Editor (portátil) com mais de cem seções | **abre em 11,1 s** (hidratação das seções 9,6 s; custo quadrático no nº de seções); com as mesmas falas em ~15 seções, 2,4 s | `editor/src/io/open.ts` → `doc/model.ts` `hydrateSections` |
| Editor, jogo grande feito NO editor (W19, 1.076 slides em 3 capítulos) | abrir 1,9 s, salvar 0,2–0,7 s, navegar mediana 13 ms, Verificar 1,3 s, Mapa 2,9 s, Publicar 4,9 s | `local/RELATORIO_W19.md` §7 |
| Título | nativo, só com o nome e os botões; sem arte, sem Sair; `Project.titleSlide` não existe | `player/src/app.ts` `showTitle` |
| Saves no player | slots, código, arquivo; **sem** apagar na tela, sem confirmar sobrescrita, sem miniatura, sem gravação rápida no menu; máx. 9 slots | `player/src/screens.ts` `slots`; `format/src/ids.ts` `SAVE_SLOT_RE`; `SaveStore.remove` existe |
| Histórico depois de carregar | some (é da sessão) | `runtime/src/core/reader.ts` |
| Preferências | velocidade, volumes (o geral sem controle na tela), `reduceFlashes` (só troca a transição `flash`), `textScale` (3 níveis), Auto, `skipUnread` | `format/src/types/save.ts` `PlayerPrefs`; `runtime/src/dom/browser.ts` |
| Efeitos | sem marca de intensidade; o alvo é sempre um objeto e o fundo (`Slide.background`) não é objeto: **não há tremor de câmera** | `format/src/types/timeline.ts` `EffectTarget` |
| Menus por ação | `pause`, `title`, `save`, `load`, `chapters`, `settings`, `inventory` — nada abre o Histórico; Auto/Pular só no menu rápido | `format/src/types/actions.ts` `MenuAction` |
| Fala longa gerada fora do editor | o editor mede e grava `line.fit`; o render só reajusta com `textScale ≠ 1`; no tamanho 1 o texto transborda (`.nv-text` `overflow: visible`) | FORMATO §5.3.2; `render/src/index.ts`, `render/src/css.ts` |
| "Já visitado" | `visited()` vale para a partida inteira: menus que voltam a si mesmos, minijogos e ecos mentem ao rejogar a cena na mesma partida | FORMATO §9; `runtime/src/core/logic.ts` |
| Pontos clicáveis | o formato JÁ tem `hotspot` e `choices` posicionáveis; o texto ligado a variáveis JÁ existe (`control label` com template); o medidor também (`control meter`) | FORMATO §5.9.5, §6 |
| Captura do palco | não há rasterizador no render/runtime/player (o palco é DOM/SVG); a ferramenta de fidelidade captura no Edge pelo `?still=` | `tools/fidelity` |
| Áudio | canais `music` e `sfx` | `runtime/src/dom/audio.ts` |
| Capítulos | `unlockWhen`; título bloqueado aparece por extenso ("(bloqueado)"); `startChapter` grava `auto:<capítulo>`, que vira o Continuar | `player/src/app.ts`; `format/src/types/actions.ts` |
| Distribuição | site estático, `.zip`, pacote itch; **o player não abre por `file://`**; o pacote portátil do EDITOR já roda sem Node instalado (`node.exe` + Edge `--app`) | F7_DESENHO §10; `editor/launcher/server.ts` |
| Projetos fora do repositório | o editor portátil aceita `--projects`; **a CLI só acha `local/projects/<id>`** | `editor/launcher/main.ts`; `cli/src/paths.ts` `projectDir` |
| Autoria em escala | Modo Roteiro cola `Nome (expr): fala`, mas não encena e **cria IDs novos a cada colagem** | `editor/src/script/parse.ts` |
| Fontes | substitutas livres com métrica; **nenhuma serifada com a métrica da Georgia** | `fonts/src/index.ts` `DEFAULT_SUBSTITUTIONS` |
| Varredura de privacidade | dicionário montado só de `local/` (os jogos importados): um jogo que mora fora **não entra** | `docs/PUBLICAR_ENGINE.md` §2 |
| Arquivos grandes que várias tarefas querem | `player/src/app.ts` 2.481 linhas, `player/src/screens.ts` 804, `runtime/src/dom/game-runtime.ts` 4.248, `runtime/src/core/actions.ts` 1.018, `core/timeline.ts` 1.418, `core/state.ts` | contado em 25/10 |
| Portão global | verde: 27 configurações de tipos; 501 arquivos / 6.525 testes; lint | `docs/CONTRATO_MUDANCAS.md`, "W19 — fechamento" |

**Conclusão de partida.** O formato e o player aguentam folgados 10 mil falas. Faltam (a) uma forma de ESCREVER e
regenerar um jogo grande em texto com IDs estáveis, encenação expressiva e regras de continuidade verificadas, e de
REVISÁ-LO sem jogar; (b) um estado "desta passagem" para menus, minijogos e ecos que não mentem; (c) o acabamento de VN
comercial nas telas nativas; (d) a distribuição Windows de um jogo.

### Lista de entrada (pedidos adiados que a F8 resolve — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W19 — fechamento")

| Origem | Pedido | Vai para |
|---|---|---|
| W19, editor (correção final) 1 — decisão menor W19 | fim do ÚLTIMO capítulo de um jogo feito no editor volta à tela de título; importados mantêm a regra da F0; vira opção do projeto | **S0** (`lastChapterEnd`) + **F8.04** |
| W19, player 6 — decisão menor W19 | espaço, → e PageDown = clique numa apresentação comum; ← e PageUp voltam; Enter = confirmar | **F8.07** |
| W19, editor (conserto) 2 (opcional) | aviso `chapter.endsAtTitle` — "rever com o jogo grande" | **F8.16** (info) |
| W19, rename — decisão menor W19 | meta da atualização do portátil ≤ 3 MB | vale para quem mexer no editor (F8.02, F8.03c, F8.16): medir a parte `app` no fechamento |
| W19, pipeline 4 — decisão menor W19 | formas do Slide Mestre nos importados | **adiado** (decisão do Erick) — fora da F8 |
| W19, pipeline 5, 6, 9 | apresentação personalizada na ordem; "Após" com Zoom; papéis de fala pela marca | **F9** (importação; nenhum é do jogo grande) |

## 1. Regras para todas as tarefas

As do PLANO_F0 §1 valem integralmente (donos disjuntos, portão por tarefa, pedidos, fixtures sintéticas, nada de
commit). Dependência nova só com registro em `docs/DEPENDENCIAS.md` (permissão permanente, DECISOES #21). Específicas
da F8:

1. **Desenho normativo em `docs/F8_DESENHO.md`.** Mudou o desenho? Pedido ao arquiteto da F8 (com o caso que falha) e
   siga com um contorno.
2. **Nenhum conteúdo do jogo no repositório.** Esta fase nasce de um jogo que mora FORA; nenhum nome de personagem ou
   lugar, fala, texto, ID ou padrão de ID de cena, contagem exata, dimensão de arte ou caminho do PC dele entra em
   código, teste, fixture, comentário, snapshot, doc ou mensagem de commit. Os exemplos usam personagens inventados
   (ANA, CAIO — conferidos contra os dicionários da varredura), cenas `abertura`/`parque`, capítulos `cap1`…, imagens
   geradas por código. Ler os arquivos do jogo para ENTENDER uma necessidade é permitido; copiar, não. A F8.12 faz a
   varredura bloquear esse vazamento; até ela fechar, cada tarefa roda a busca manual do Anexo B nos seus arquivos.
   **Checagem de motivos** (a busca por termos não pega isto — nem a manual, nem a da F8.12): cada exemplo, teste ou
   roteiro sintético inspirado no diário é conferido contra a entrada do diário (ou o trecho do jogo) que o motivou, e
   NENHUM reproduz uma mecânica com o número dela, um figurino ou objeto de continuidade, um evento de item ou a forma de
   um capítulo do jogo. Mantém-se a mecânica genérica e trocam-se o objeto, o nome e o número por outros que não existam
   no jogo (contagem 0 nos arquivos dele, conferida por script que só imprime contagens). O resultado vai para o
   `CONTRACT.md` da tarefa (Anexo B).
3. **Os agentes da F8 não escrevem na pasta do jogo.** O jogo usa a engine pelo `--dir` (F8.01) e pelo `vnbobo roteiro`
   (F8.03a); testes e roteiros usam pastas temporárias e o projeto sintético de aceitação.
4. **Formato aditivo** (F8_DESENHO §1): campo OPCIONAL ou valor novo de enum; um projeto, save ou perfil de antes da F8
   continua válido e igual (a única exceção é a decisão do Erick sobre o fim do último capítulo). Nenhuma migração.
   Quem muda o formato é o S0; as tarefas pedem em "Pedidos" do seu `CONTRACT.md`.
5. **Revisão adversarial:** cada tarefa M ou G passa por um verificador independente (não o autor) que tenta quebrar o
   critério com entrada nova; P basta com o portão e os testes.
6. **Medidas oficiais:** build de produção, mediana de 3 rodadas, máquina e carga anotadas (EDITOR §6); Android = Edge
   emulado 800×360 com toques reais e CPU 4× mais lenta quando o critério pede.
7. **Editor preserva o que não edita:** abrir e gravar um projeto no editor MANTÉM todo campo da F8 (teste de ida e
   volta em toda tarefa que cria campo; a fixture `f8` do S0 é a base).
8. **Semântica compartilhada não se reescreve:** o compilador do roteiro, a prova sem jogar e o Verificar usam
   `resolveSequential`, o avaliador de expressões, `resolveSlide`, `iterationUnits`, `forEachReference` — nunca uma
   cópia. Precisou de algo que só existe dentro do runtime? Pedido ao arquiteto.
9. **Nada de jogo grande nas medidas do repositório:** a medida com a arte real fica com o jogo (fora); aqui só o
   sintético (imagens com ruído e gradiente, não de cor única, quando a decodificação importa).
10. **Commits:** o Erick commita depois de cada onda (S0 + S1 + onda 1; onda 2a; onda 2b; onda 2-pipeline; AC) —
    pontos de reversão. Nenhum agente commita.

## 2. Ondas

```text
S0 marco 0 (esqueleto: pacote @vnbobo/screenplay; comandos e TODAS as opções da F8 na CLI; dependências da CLI;
            projetos de teste) ──► a onda 1 começa a escrever
ONDA 1 (nenhum campo novo do formato até o S0 m1 fechar):
  F8.01 projeto em qualquer pasta (P)           F8.03a roteiro → projeto, núcleo (G; marcos A, B, C)
  F8.11 fonte serifada livre (P)                F8.12 varredura com fontes privadas externas (P)
  S1 extração mecânica do player e do runtime (M) ──► S0 marco 1: os campos do formato (M) — o formato anda junto
      │                                               com o S1; o marco FECHA (com a janela no runtime) depois do
      │                                               portão do S1
      ├─► ONDA 2-PIPELINE (não edita player/runtime; cada uma começa quando a SUA dependência fecha):
      │     F8.03b regras (← 03a marco B; o critério de CLI ← 03a marco C)   F8.03d vitrine (← 03a marco B, S0 m1)
      │     F8.13a snapshot + folha de revisão (← F8.01)
      │     F8.13b caminhos (← F8.01, S0 m1; os roteiros com funções de passagem ← portão da F8.14)
      │     F8.16 avisos novos do Verificar (← S0 m1)          F8.02 abrir projeto grande no editor (P, já)
      │     F8.03a-fix correções do compilador e do comando (PE do jogo de teste; já — dona dos arquivos da 03a)
      │
      └─► (S0 m1 + S1 com portão verde) ONDA 2a: F8.05 tema · F8.06 saves · F8.14 estado de passagem
             └─► ONDA 2b: F8.04 título e saída · F8.07 leitura/intensidade/teclado · F8.08 áudio (P)
                          F8.09 revisita · F8.15 conteúdo sensível e avisos
                    └─► ONDA 3: F8.10 pacote Windows (← F8.04, F8.01) · F8.03c Atualizar do roteiro (opcional) · AC
(arquiteto da F8 de plantão: pedidos, CONTRATO_MUDANCAS, ganchos novos, integração, portão GLOBAL)
```

- A **onda 1** não grava campo novo: a F8.03a gera só o que o formato já tem; quando o S0 marco 1 sai, ela passa a
  emitir `intensity`, `autoStop`, `portrait` etc. (diretivas `@parada`, `@tremor`…; até lá, aviso "ainda sem efeito").
- O **S0** consolida todos os campos numa rodada só (marco 1), para não abrir o formato várias vezes. O **S1** faz a
  extração mecânica e deixa os ganchos; nenhuma tarefa das ondas 2a/2b começa antes do portão verde do S1.
- **S0 marco 1 × S1:** o marco 1 escreve o formato (`packages/format/**`, do S0) junto com o S1, mas só FECHA depois do
  portão do S1. Os valores e funções novos quebram o runtime (o tipo de `startChapter.mode` em `core/actions.ts` e o teste
  de paridade "funções = EXATAMENTE `GAME_FUNCTIONS`"), e o conserto — alargar o tipo e pôr stubs INERTES nos módulos que
  o S1 cria (F8_DESENHO §1, "Janela do S0 no runtime") — é feito pelo S0 como arquiteto de plantão, que passa a ser o
  dono de `core/actions.ts` quando o S1 fecha. Nunca dois donos no mesmo arquivo ao mesmo tempo.
- A **onda 2-pipeline** não EDITA o player nem o runtime (a F8.13b só os USA, como dependência): roda em paralelo com
  a 2a e a 2b.
- A **2a** e a **2b** são separadas para que dois agentes nunca editem o mesmo arquivo ao mesmo tempo (§3: os arquivos
  que passam de uma tarefa da 2a para uma da 2b trocam de dono no portão da 2a).

**Marcos antecipados** (dependências "macias", como na F7): **S0 marco 0** publica o pacote `@vnbobo/screenplay`
vazio (barril com stubs `NotImplementedError`), os comandos `roteiro`, `snapshot`, `revisao` e `caminhos` registrados na
CLI com stubs nos arquivos que serão das tarefas, TODAS as opções da F8 declaradas (o `parseArgs` da CLI é estrito:
opção não declarada é recusada, então cada uma esquecida viraria pedido) e as dependências novas da CLI (a resolução
de `--dir`/`--cache` é da F8.01). **F8.03a marco B** (compilador núcleo + travamento de IDs + contrato de extensão,
verde) libera a 03b e a 03d. **F8.03a marco C** libera o critério de CLI da 03b (`--verificar`). **F8.01** verde libera
a F8.13a/b. **S0 marco 1** (depois do portão do S1) libera F8.03d (`intensity`, `join`), F8.13b, F8.16 e, com o S1, as
ondas 2a/2b. **F8.14** verde libera a parte da F8.13b com funções de passagem.

### 2.1 Arquivos que mudam de dono entre ondas (um dono POR VEZ; a troca é no portão da onda anterior)

| Arquivo | Antes | Depois |
|---|---|---|
| `runtime/src/core/actions.ts` | S1 (onda 1: extração de `core/menu.ts` e `core/eval-functions.ts`) | arquiteto de plantão = S0 (marco 1: tipo de `startChapter.mode`, provedor `saves?` no `GameEvalEnv`); depois, gancho novo = pedido |
| `runtime/src/core/state.ts` | S1 (onda 1: extração de `chapter-start.ts` e `end.ts`) | F8.14 (2a) |
| `runtime/src/core/passage.ts` | S1 (criação, vazio) → S0 (marco 1: stubs inertes de `here`/`times`/`chosen`) | F8.14 (2a: as funções de verdade) |
| `runtime/src/core/eval-functions.ts` | S1 (criação: a tabela de funções de `createEvalContext`/`createProfileEvalContext`) → S0 (marco 1: stub de `hasSave`) | F8.04 (2b: `hasSave()` sobre o provedor do índice de saves da F8.06) |
| `runtime/src/core/reader.ts` | F8.06 (2a: histórico reconstruído ao carregar) | F8.07 (2b: `autoStop`/`autoHoldMs`) |
| `runtime/src/core/input.ts` | F8.06 (2a: F5/F9) | F8.07 (2b: espaço/→/PageDown) |
| `runtime/src/core/logic.ts` (só o rastreio de dependências, `exprDeps`) | F8.14 (2a: dependências de `here`/`times`/`chosen`) | F8.04 (2b: dependência de `hasSave()`) |
| `cli/src/commands/build.ts` | F8.01 (onda 1: `--dir`, `BuildManifest.engine`) → plantão (portão da onda 1: o gancho de `checkLinkedAssets`, F8_DESENHO §3.8) | F8.06 (2a: a etapa da miniatura) |
| `cli/src/commands/verify.ts` | F8.01 (onda 1: `--dir`) | plantão (portão da onda 1: o gancho de `checkLinkedAssets`) |
| `cli/src/commands/export.ts` | F8.01 (onda 1: `--dir`) | F8.10 (onda 3: `--windows`) |
| `cli/src/commands/{roteiro,snapshot,revisao,caminhos}.ts` | S0 (stub do marco 0) | F8.03a / F8.13a / F8.13a / F8.13b |
| `package-lock.json` | S0 (junção do `screenplay` e dependências da CLI, marco 0) | F8.11 (só a instalação da Gelasio) → S0 |
| módulos extraídos (`player/src/{title,saves,settings,chapters}/**`, `runtime/src/dom/{saves,revisit,effect-prefs}.ts`, `runtime/src/core/{menu,end,chapter-start,effect-filter,sensitive}.ts`) | S1 (criação) | a tarefa da §3 |

O `docs/ROTEIRO.md` NÃO muda de dono: é da F8.03a; a vitrine escreve o seu `docs/ROTEIRO_VITRINE.md` (F8.03d).

## 3. Matriz de propriedade

| Caminho | Dono |
|---|---|
| `docs/PLANO_F8.md`, `docs/F8_DESENHO.md`, `docs/CONTRATO_MUDANCAS.md` (entradas da F8), `packages/format/**`, `docs/FORMATO.md`, os barris `src/index.ts` de TODOS os pacotes (inclusive o do `screenplay` e o do `assets`), `packages/screenplay/{package.json,tsconfig*.json,CONTRACT.md (geral)}`, `packages/cli/src/index.ts` (registro dos comandos e de TODAS as opções da F8), `packages/cli/package.json` (dependências da CLI), `vitest.config.ts`, `scripts/gate.ts`, `package.json` da raiz, `package-lock.json` (salvo a janela da F8.11), `node_modules/@vnbobo/screenplay` (junção), no marco 1 a janela do runtime da §2.1 (`core/actions.ts`, a ligação do provedor `saves` em `dom/game-runtime.ts`, stubs em `core/{passage,eval-functions}.ts`), o teste de ida e volta da fixture `f8` no editor (pedido ao arquiteto do editor) | **S0** — arquiteto da F8 (plantão) |
| `player/src/app.ts`, `player/src/screens.ts` (o que sobrar), `runtime/src/dom/game-runtime.ts`, `runtime/src/core/{actions,config,timeline,state}.ts` (na onda 1, para a extração; menos o que a §2.1 e esta tabela dão a uma tarefa), a CRIAÇÃO dos módulos extraídos (inclusive `core/eval-functions.ts` e `core/passage.ts`) e dos ganchos; depois da extração, gancho novo nesses arquivos = pedido ao arquiteto de plantão | **S1** → arquiteto de plantão |
| `packages/cli/src/paths.ts`, `cli/src/project-dir.ts` (novo), a resolução do projeto e de `--out`/`--cache` em `cli/src/commands/{build,verify,export,preview,report,fidelity}.ts`, `cli/src/server-preview.ts` e `cli/src/config.ts` (só a resolução da pasta do projeto: o `preview --dir`, os patches), `BuildManifest.engine` no `build.ts`, `cli/test/dir-*.test.ts` | **F8.01** (onda 1) |
| `packages/screenplay/src/**` (menos `index.ts`, `src/rules/**` e `src/directives/vitrine/**`; inclusive `src/extension.ts`, o contrato de extensão), `packages/screenplay/test/**` (menos `rules-*`, `vitrine-*` e `fixtures/aceitacao/**`), `screenplay/test/fixtures/conformidade/**`, `packages/cli/src/commands/roteiro.ts`, `packages/cli/src/screenplay/**` (novo: arquivos, trava, cópia/link, SHA-256, `--catalogar`, `checkLinkedAssets`, "em migração", a chamada às regras), `cli/test/roteiro-*.test.ts`, `docs/ROTEIRO.md` (novo) | **F8.03a** (onda 1) → **F8.03a-fix** (onda 2-pipeline: PE01, PE03, PE05, PE06, PE09 núcleo, PE10, PE11, PE12 e os ganchos da 03d) |
| `packages/screenplay/src/rules/**`, `screenplay/test/rules-*.test.ts`, `docs/ROTEIRO_REGRAS.md` (novo) | **F8.03b** |
| `packages/screenplay/src/directives/vitrine/**`, `screenplay/test/vitrine-*.test.ts`, `docs/ROTEIRO_VITRINE.md` (novo) | **F8.03d** |
| `packages/editor/src/screenplay/**` (novo), `editor/test/screenplay-*.test.*`; o comando no editor = pedido ao arquiteto do editor | **F8.03c** (opcional) |
| `packages/editor/src/io/open.ts`, `editor/src/doc/model.ts` (hidratação), `editor/test/open-*.test.ts`; para o PE13, `packages/editor/launcher/{vnbobo,main,freshness}.ts` (só `--abrir`/`--medir` e o build no cache do usuário) e `editor/test/launcher-medir*.test.ts` | **F8.02** |
| `packages/cli/src/commands/{snapshot,revisao}.ts`, `packages/cli/src/review/sheet/**` (novo), `cli/test/review-sheet*.test.ts` | **F8.13a** |
| `packages/cli/src/commands/caminhos.ts`, `packages/cli/src/review/paths/**` (novo), `cli/test/review-paths*.test.ts` | **F8.13b** |
| `packages/verify/src/**`, `packages/editor/src/verify/findings.ts` (SÓ as entradas dos códigos novos), `verify/test/f8-*.test.ts`, `editor/test/f8-findings.test.ts` (inclusive `flow.inescapableLoop`, do PE10) | **F8.16** |
| `packages/fonts/**`, `docs/DEPENDENCIAS.md` (a entrada da Gelasio), `THIRD_PARTY.md` (regerado), `package-lock.json` (só a instalação, janela cedida pelo S0) | **F8.11** |
| `tools/privacy/**`, `local/privacy/fontes-extras.json` (privado) | **F8.12** |
| `player/src/theme/**` (novo), `player/src/style.css` (as variáveis), `player/src/quickmenu.css` (criado pelo S1), `player/test/theme-*.test.ts` | **F8.05** (2a) |
| `player/src/saves/**`, `player/src/quickmenu.ts`, `player/src/assets.ts` (só a leitura de `BuildManifest.thumbs`), `runtime/src/dom/{saves,storage}.ts`, `runtime/src/core/{reader,input}.ts` (2a — §2.1), `packages/assets/src/thumb.ts` (novo) e a etapa da miniatura em `cli/src/commands/build.ts` (2a — §2.1), `player/test/saves-*.test.ts`, `runtime/test/*-f8-saves*.test.ts`, `player/test/e2e-f8-saves*.test.ts`, `assets/test/thumb-*.test.ts` | **F8.06** (2a) |
| `runtime/src/core/{passage,state,save}.ts`, `runtime/src/core/logic.ts` (2a — §2.1), `runtime/test/*-f8-passage*.test.ts` | **F8.14** (2a) |
| `player/src/title/**`, `runtime/src/core/{menu,end,eval-functions}.ts`, `runtime/src/core/logic.ts` (2b — §2.1), `runtime/test/*-f8-title*.test.ts`, `player/test/e2e-f8-title*.test.ts` | **F8.04** (2b) |
| `player/src/settings/**` (menos `audio.ts`), `player/src/{vn,vnreader,backlog,reading}.ts`, `runtime/src/dom/{effect-prefs,browser}.ts`, `runtime/src/core/effect-filter.ts`, `runtime/src/core/{reader,input}.ts` (2b — §2.1), `render/src/{index,css}.ts`, `runtime/test/*-f8-reading*.test.ts`, `player/test/*f8-reading*.test.ts` | **F8.07** (2b) |
| `runtime/src/dom/audio.ts`, `player/src/settings/audio.ts`, os testes de áudio da F8 | **F8.08** (2b) |
| `runtime/src/dom/revisit.ts`, `runtime/src/core/chapter-start.ts`, `player/src/chapters/**`, `runtime/test/*-f8-revisit*.test.ts`, `player/test/e2e-f8-revisit*.test.ts` | **F8.09** (2b) |
| `runtime/src/core/sensitive.ts`, `player/src/warnings/**` (novo), os testes da F8.15 | **F8.15** (2b) |
| `packages/cli/src/commands/export.ts` (onda 3 — §2.1), `packages/cli/src/windows/**` (novo), `cli/test/windows-*.test.ts` | **F8.10** |
| `packages/screenplay/test/fixtures/aceitacao/**` (roteiro SINTÉTICO), `player/test/e2e-f8-ac-*.test.ts`, `cli/test/f8-ac-*.test.ts`, `local/.cache/f8-aceitacao/projeto/` (gerado, privado por convenção; NUNCA em `local/projects/`, que a varredura de privacidade lê como jogo privado — fechamento da F8), `docs/TESTE_COM_PESSOAS.md` (seção F8) | **AC** |
| `docs/ARQUITETURA.md`, `docs/EDITOR.md`, `docs/COMO_USAR.md`, `docs/ROADMAP.md`, `CHANGELOG.md`, `packages/editor/src/{app,io,commands-ui,ribbon}/**` (menos `io/open.ts`, da F8.02) | arquiteto (de plantão / do editor): **pedido** (§7) |

---

## F8.S0 — Esqueleto e campos do formato (arquiteto da F8)

- **Fazer — marco 0 (antes de a onda 1 escrever código):** pacote `@vnbobo/screenplay` (puro: `tsconfig.src.json` sem
  tipos do Node, como o `format`; barril com as exportações previstas como stubs `NotImplementedError`; `CONTRACT.md`
  geral), junção `node_modules/@vnbobo/screenplay` e entradas do `package-lock.json` à mão (precedente: arquiteto dos
  minigames, 13/10; F7 S0), projeto `screenplay` no Vitest e no `gate`; na CLI, o registro de `roteiro`, `snapshot`,
  `revisao` e `caminhos` com stubs nos arquivos que serão das tarefas (§2.1) e TODAS as opções da F8_DESENHO §3.1, §4,
  §6 e §7 declaradas no `parseArgs` estrito (`--dir`, `--cache` e `--out` nos 6 comandos de hoje; `--cenas`,
  `--capitulos`, `--proposta`, `--integrar`, `--vincular`, `--verificar`, `--relatorio`, `--force`, `--catalogar`;
  `--slide`, `--slides`, `--t`, `--capitulo`, `--celular`; `--windows`); no `cli/package.json`, `@vnbobo/runtime` e
  `happy-dom` (21.0.1, a mesma versão que a raiz já tem — nada baixado) para a reprodução do `vnbobo caminhos`
  (F8_DESENHO §4), com registro no `docs/DEPENDENCIAS.md` e no `package-lock.json`, fora do grafo do
  `@vnbobo/cli/site`; registro das cessões em `docs/CONTRATO_MUDANCAS.md`.
- **Fazer — marco 1:** os campos do F8_DESENHO §1, com tipos, validadores, integridade, `checkExpr`,
  `forEachReference`/`remapIds`, a embutida `join` implementada e testada em `format/src/expr/eval.ts`
  (`BUILTIN_FUNCTIONS` + `BUILTIN_ARITY`), `FORMATO.md` (§4.1, §5, §7, §8, §9, §10) e a fixture SINTÉTICA
  `packages/format/fixtures/f8/` com TODOS eles. O formato pode andar junto com o S1; o marco **fecha depois do portão
  do S1**, com a janela no runtime da F8_DESENHO §1 (tipo de `startChapter.mode`, provedor `saves?` e stubs inertes de
  `here`/`times`/`chosen`/`hasSave` nos módulos que o S1 criou).
- **Pronto quando:** (a) marco 0: portão global verde com o pacote vazio, `npm ls --workspaces` sem erro, os 4
  comandos novos listados no `vnbobo --help` (respondendo "ainda não implementado", código ≠ 0) e cada opção da lista
  aceita pelo comando dela (teste: nenhuma recusada como desconhecida); (b) a fixture `minimal`
  e todos os projetos de `local/projects` validam sem mudança — contagem por código de aviso antes = depois; (c) a
  fixture `f8` valida com 0 erro; um caso negativo por regra (faixa, slide inexistente em `titleSlide`/`at`, variável de
  seção sem `section`, `set` com tipo errado, função com aridade errada) recusado com a mensagem; (d) saves e perfis de
  fixture de antes carregam; um save com `passage` e `thumb` valida; (e) `forEachReference`/`remapIds` visitam os
  campos que citam ID; (f) ida e volta no editor com a fixture `f8`: 0 campo perdido; (g) teste `f8-format` prende a
  tabela; (h) no runtime, os stubs respondem o valor inerte (`here` falso, `times` 0, `chosen` nulo, `hasSave` falso sem
  provedor) e `startChapter { mode: 'replay' }` vai ao registro e é ignorado; o teste de paridade do runtime
  ("funções = EXATAMENTE `GAME_FUNCTIONS`") e o do formato (embutidas × aridade) verdes SEM editar os testes; portão
  global verde.
- **Esforço:** M (marco 0 em meia rodada; marco 1 em 2).

## F8.S1 — Extração mecânica do player e do runtime (arquiteto da extração)

- **Por quê:** `app.ts`, `screens.ts` e `game-runtime.ts` são grandes e quase todas as tarefas de player precisam
  deles; `reduceFlashes`, a compilação dos efeitos, o ramo `menu` das ações, o `startChapter` e o `endShowDestination`
  moram em arquivos sem dono. A extração dá UM dono por arquivo.
- **Fazer (sem mudar comportamento):**
  - player: `showTitle` e o tratamento da ação `menu` → `player/src/title/{title,menus}.ts`; slots, código, arquivo e
    confirmação → `player/src/saves/**`; configurações → `player/src/settings/{index,display,options}.ts` e
    `settings/audio.ts` (arquivo separado, da F8.08); capítulos → `player/src/chapters/chapters.ts`; CSS de cada
    módulo no seu arquivo (`title.css`, `saves.css`, `settings.css`, `chapters.css`) e as cores/fontes que estavam no
    `quickmenu.ts` → `quickmenu.css`; o `style.css` fica com a base e as variáveis.
  - runtime: de `game-runtime.ts` → `dom/saves.ts` (gravar, carregar, listar), `dom/revisit.ts` (`startChapter` e um
    `replayState()` que hoje responde "inativo"), `dom/effect-prefs.ts` (o `reduceFlashes` de hoje); de `core/state.ts`
    → `core/chapter-start.ts` (`startChapterState`, `continueChapterState`) e `core/end.ts` (`endShowDestination`); de
    `core/actions.ts` → `core/menu.ts` (o ramo `menu`) e `core/eval-functions.ts` (a tabela de funções do jogo de
    `createEvalContext` e de `createProfileEvalContext`, que passa a juntar também as funções de `core/passage.ts`); de
    `core/timeline.ts` → `core/effect-filter.ts` (o filtro por preferência, hoje vazio); novos `core/passage.ts` (exporta
    as funções de passagem — hoje nenhuma) e `core/sensitive.ts` (identidade).
  - Ganchos (vazios, testados): `transformResolvedSlide(slide, prefs, profile)` (F8.07, F8.15), `onSlideEntered(from,
    to, how)` e `onChoiceActivated(slide, item)` (F8.14), `effectAllowed(effect, prefs)` (F8.07), `onMenu(menu)` (F8.04),
    `host.capabilities.quit` (F8.04, F8.10). O dono de cada arquivo registrado nos `CONTRACT.md`.
- **Pronto quando:** (a) **0 mudança de comportamento**: todos os testes e e2e do player e do runtime verdes SEM editar
  teste (lista dos arquivos de teste com hash antes = depois); (b) `git diff --stat` com linhas removidas ≈ adicionadas
  (a diferença explicada por importações e cabeçalhos, tabela no CONTRACT); (c) `app.ts`, `screens.ts` e
  `game-runtime.ts` menores (linhas antes/depois); (d) bundle do player ± 1 % (gzip); (e) os e2e do Edge do player
  (fixture, VN, celular) verdes; (f) portão global verde.
- **Esforço:** M (1–2 rodadas).

## F8.01 — Projeto em qualquer pasta — `cli/src/paths.ts`, `cli/src/project-dir.ts`

- **Problema:** `build|verify|export|preview|report|fidelity` só resolvem `local/projects/<id>` (também o servidor de
  prévia, `cli/src/server-preview.ts`, e a leitura dos patches, `cli/src/config.ts`); um jogo que mora fora do
  repositório (a regra para jogos que não são da engine) não usa a CLI; nada registra com que versão da engine um site
  foi gerado.
- **Desenho:** F8_DESENHO §7.
- **Pronto quando:** (a) uma cópia da fixture `minimal` numa pasta temporária FORA do repositório gera, com `--dir`, um
  site **byte a byte igual** ao gerado a partir de `local/projects` (menos o `BuildManifest.engine`, idêntico nos dois);
  (b) `verify --dir` dá o mesmo relatório e `preview --dir` serve o mesmo jogo (os patches lidos da pasta certa);
  (c) pasta sem `project.json` → mensagem clara e código ≠ 0; (d) o site não
  contém o caminho da pasta (busca por `:\`, `/home/`, `/Users/` = 0); (e) **nenhum arquivo do projeto nem do site é
  gravado fora de `--dir`/`--out`/`--cache`** (lista de arquivos antes/depois; os caches da engine em `local/.cache`
  permitidos e listados); (f) dois builds simultâneos de projetos diferentes, cada um com o seu `--out` e `--cache`, não
  se atrapalham (hashes iguais aos de builds sozinhos); (g) `BuildManifest.engine` com a versão do pacote, o commit (40
  hex) e `dirty` quando há git; sem git, só a versão (teste com `PATH` sem git) — depois do S0 marco 1.
- **Esforço:** P.

## F8.03a — Roteiro → projeto, núcleo — `packages/screenplay/**`, `vnbobo roteiro`

- **Problema:** escrever centenas de cenas clicando é inviável (medido na F4/F5: ≤ 1 ação por fala do mesmo falante e 2
  na troca → 10–20 mil ações, sem a encenação); o Modo Roteiro não encena e troca os IDs a cada colagem, o que apaga o
  "já lido" e quebra saves; vários autores (pessoas ou agentes) precisam gerar ao mesmo tempo.
- **Desenho:** F8_DESENHO §3.1–§3.10 (inclusive o contrato de extensão e os padrões do projeto mínimo, §3.1). A
  especificação `docs/ROTEIRO.md` é **congelada como "ROTEIRO v0"** no marco A, antes do compilador; os exemplos
  sintéticos viram testes de conformidade; mudança de sintaxe depois disso vem com conversor automático.
- **Marcos:** **A** analisador + `ROTEIRO.md` congelado + exemplos de conformidade (erros com arquivo:linha:coluna);
  **B** compilador núcleo (cenas, falas, layouts ADV/NVL/balão/chat/legenda, palco com calibração e camadas, escolhas,
  condicionais, rótulos, variáveis/itens/flags, telas `@objeto`/`@botao`, marcação de vistos, `@tremor` do palco e de um
  personagem, `espelhar`, semântica §3.3) + travamento de IDs + determinismo + **contrato de extensão** com o teste da
  diretiva e do atributo falsos e `CompileResult.frames` (F8_DESENHO §3.1); **C** comando: escopo (com a mescla sobre a
  geração anterior), cena proposta, trava, catálogo com SHA-256, **`--catalogar`** e os padrões sem catálogo/palco/
  elenco/`roteiro.json`, `--vincular` com `checkLinkedAssets`, a chamada às regras da 03b e `--verificar`, "em
  migração" com os patches, relatórios.
- **Pronto quando** (projeto sintético de roteiro gerado por script: ~15 capítulos, ~150 cenas, 10 mil falas, ~1.500
  imagens sintéticas):
  - o compilador PURO (`@vnbobo/screenplay`, sem disco) compila tudo em **≤ 5 s** (Node, mediana de 3) e um capítulo em
    ≤ 1 s; o comando `vnbobo roteiro` completo com o cache quente (SHA-256 das origens já conferido, por tamanho + data,
    em `--cache`) em ≤ 15 s, com a validação + integridade e o `verifyProject` relatados à parte (partida: ≈ 2,9 s e
    3,8 s no projeto de 10 mil falas, §0); recompilar sem mudança = **mesmos bytes** (hash de todos os arquivos);
  - **estabilidade de IDs:** mudar o texto de 500 falas sorteadas mantém **100 %** dos IDs; inserir 50 falas cria
    exatamente 50 IDs novos e mantém os demais; apagar 20 cria 20 `redirects` (e os de gerações anteriores continuam,
    acumulados); um save feito antes de regenerar carrega depois no runtime (Node, `restoreSave` de
    `@vnbobo/runtime/core`, que é puro) e cai no slide certo; a âncora `^k` mantém o ID numa fala movida de lugar;
  - **concorrência:** duas gerações simultâneas sem `--integrar`, com escopos e saídas diferentes, não gravam
    travamento; duas com `--integrar` → a 2ª espera ou sai com mensagem; depois de integrar, **0 entrada de travamento
    perdida** e os IDs provisórios mostrados antes = os gravados; um `.vnr` com erro de sintaxe fora do escopo não
    derruba a geração;
  - **"em migração":** uma posição ajustada no editor (`patches/editor.json`) **sobrevive** a 3 regenerações; um
    projeto `owned` ou alterado fora do gerador faz a regeneração recusar com mensagem (sem `--force`);
  - o projeto gerado valida com 0 erro e o `verifyProject` não acusa link quebrado;
  - imagem com SHA-256 diferente do catálogo → erro, nada copiado; alias fora do catálogo → erro; com `--vincular`, o
    arquivo do projeto é o mesmo da origem (link físico) e o SHA-256 confere; a origem nunca muda (hash + data); depois
    do gancho do plantão, editar NO LUGAR a origem de um asset vinculado faz `vnbobo build --dir` e `vnbobo verify --dir`
    falharem com a mensagem (F8_DESENHO §3.8);
  - **sem pipeline externo:** uma pasta SINTÉTICA com 10 PNGs e um `.vnr`, sem catálogo, palco, elenco nem
    `roteiro.json`, vira projeto válido com `vnbobo roteiro --catalogar <pasta>` + `vnbobo roteiro` e **0 edição à
    mão**; rodar `--catalogar` de novo depois de editar à mão a linha dos olhos, uma região e uma etiqueta e de
    acrescentar um PNG preserva as três edições (diff) e cataloga o novo;
  - **posição pela arte útil:** dois retratos sintéticos com a mesma arte e margens diferentes saem com a arte útil do
    mesmo tamanho e na mesma linha dos olhos (diferença ≤ 1 pt), com a linha dos olhos calibrada E com a padrão;
  - **escopo:** `--capitulos` sobre uma geração anterior mescla e o projeto inteiro valida; sem geração anterior no
    `--dir`, erro com a mensagem; os IDs dos passos sem caixa e dos itens de escolha (F8_DESENHO §3.5) sobrevivem a uma
    edição de texto vizinha;
  - **semântica de palco:** um teste por regra da F8_DESENHO §3.3 (7); `@junta manter` com ramos diferentes = erro com
    as diferenças;
  - **tremor:** num print no pico do tremor (Edge) não há faixa vazia na borda, com e sem tela cheia aberta, e o fundo
    se desloca junto com os personagens (a parte "Reduzir tremores" é da F8.07 e da AC);
  - **cena proposta:** `--proposta` compila e verifica sem gravar no projeto oficial nem no travamento (lista de
    arquivos antes = depois) e o relatório traz o pedido de inclusão;
  - **espelhar:** sem regra, `@entra ANA espelhar` gera `flipH` no objeto e, sem `espelhar`, há 0 `flipH` no projeto
    (busca); a recusa da imagem coberta por `sem_espelhar` é critério da 03b; os exemplos de conformidade compilam
    iguais ao esperado; o projeto, o relatório e as mensagens sem caminho absoluto.
- **Esforço:** G — 6–9 rodadas (A 1, B 3–4, C 2–4: o `--catalogar` e os padrões entraram no marco C). Revisão
  adversarial no fim de cada marco.

## F8.11 — Fonte serifada livre com a métrica da Georgia — `packages/fonts/**`

- **Desenho:** `@fontsource/gelasio` (OFL-1.1, desenhada com a métrica da Georgia), versão FIXA, registro em
  `docs/DEPENDENCIAS.md` e `THIRD_PARTY.md`; `DEFAULT_SUBSTITUTIONS['Georgia'] = Gelasio, metricCompatible`. Reserva sem
  dependência: EB Garamond (já instalada), sem a métrica.
- **Pronto quando:** licença conferida no pacote; cobertura de `Á É Í Ó Ú Â Ê Ô Ã Õ Ç À “ ” — …` = 100 % (teste); um
  texto sintético de 200 palavras em Georgia (a fonte do SISTEMA, só lida no Edge do PC do Erick — nada copiado) e em
  Gelasio quebra nas mesmas linhas numa caixa de 1.600 px a 24 px (diferença de largura ≤ 2 %; teste `skipIf` sem a
  fonte do sistema); a varredura de privacidade e a de fontes da Microsoft não acusam nada.
- **Esforço:** P.

## F8.12 — Varredura de privacidade com fontes privadas externas — `tools/privacy/**`

- **Problema:** o dicionário da varredura sai de `local/`; um jogo que mora fora não é conhecido e um trecho dele
  poderia vazar para código, teste ou doc da engine sem bloqueio — o risco nº 1 desta fase.
- **Desenho:** F8_DESENHO §8.
- **Pronto quando:** 20 termos plantados num arquivo sintético da árvore de exportação, vindos de uma fonte extra
  SINTÉTICA (texto, elenco, catálogo e um padrão de ID) → **20/20 bloqueados**; 0 falso positivo novo na árvore atual
  (contagem antes/depois); a lista ausente = comportamento de hoje (teste); nenhum termo das fontes extras gravado fora
  de `local/` (busca nos relatórios); a varredura da árvore com as fontes extras roda em ≤ 2× o tempo de hoje.
- **Esforço:** P. **Depois de pronta:** o arquiteto escreve a lista privada com as fontes do jogo grande e roda a
  varredura nos documentos da F8 (Anexo B).

---

## F8.03b — Regras de continuidade como dados — `packages/screenplay/src/rules/**`

- **Depende de:** F8.03a marco B (o avaliador sobre `CompileResult.frames`, pelo contrato da F8_DESENHO §3.1); F8.03a
  marco C para o critério de CLI (`--verificar` e o bloqueio da gravação: a leitura do `regras.json` e a chamada no
  comando são da 03a).
- **Desenho:** F8_DESENHO §3.11; especificação em `docs/ROTEIRO_REGRAS.md`.
- **Pronto quando:** num roteiro SINTÉTICO com **40 violações plantadas** (janela, estado, proibição — inclusive no
  retrato da placa e numa mudança de estado no MEIO da cena —, inserto, espelho — imagem coberta por `sem_espelhar`
  pedida com `espelhar` —, termo do texto, momento/luz, sequência, mesma pessoa duas vezes, rosto coberto) o avaliador
  acha **40/40** e dá **0** falso positivo no mesmo roteiro limpo, **que inclui uma cena de memória** com imagens de
  antes da transição e uma imagem FORA de `sem_espelhar` pedida com `espelhar`; trocar a ordem de duas diretivas do
  mesmo passo não muda o veredito (teste nas duas ordens); o relatório da linha do figurino lista a troca sem marca
  entre cenas vizinhas; avaliar o roteiro sintético grande em ≤ 2 s. Depois do marco C da 03a: `--verificar` sai com
  código ≠ 0 com violação de erro e 0 sem, sem gravar nada; uma geração com violação de erro não grava (lista de
  arquivos antes = depois) e 0 `flipH` em imagem coberta por `sem_espelhar` chega ao projeto (busca).
- **Esforço:** M (2). Revisão adversarial.

## F8.03d — Encenação de vitrine no roteiro — `packages/screenplay/src/directives/vitrine/**`

- **Depende de:** F8.03a marco B (o contrato de extensão); S0 marco 1 (`intensity`, `join`).
- **Por quê:** é o que mostra o poder da engine (o "PowerPoint" da VN: Morph, filtros, câmera) e o que o diário mais
  pediu na encenação; tudo compila para primitivas que o formato JÁ tem — nenhum tipo novo no runtime.
- **Desenho:** F8_DESENHO §3.12 (pontos clicáveis e regiões nomeadas primeiro: impacto alto); especificação no
  `docs/ROTEIRO_VITRINE.md` (NOVO, da 03d). A 03d só entra pelo contrato de extensão da F8_DESENHO §3.1 (diretivas e
  atributos registrados, `breakSlide`, `hideBoxFor`): nenhum arquivo da 03a editado; precisou de gancho = pedido à 03a.
- **Pronto quando:** cada diretiva tem exemplo de conformidade compilado igual ao esperado e um print conferido
  (snapshot da F8.13a quando pronta; antes, Edge direto): `@move` anda pelo Morph (0 objeto em esmaecer no plano);
  `@camera` sem borda (amostragem das 4 bordas do quadro sem a cor do palco); `@alvo` com alvo ≥ 44 px no celular
  800×360, alcançável por teclado, volta à cena e contador "N de M" certo depois de cada ponto visto; `@multidao`/
  `@enxame` determinísticos (mesma semente = mesmos bytes; outra = outra disposição); `@lampejo` não muda flag de
  galeria e não para o Auto; `@luz`/`@foco` abaixo dos personagens (ordem dos objetos); `@quadro` atualiza ao mudar a
  variável; todo efeito de tremor, flash ou movimento gerado tem `intensity` (busca); nenhum `flipH` que o roteiro não
  pediu (busca); todo slide gerado valida com o formato do S0 (nenhum campo inventado).
- **Linha de corte** (F8_DESENHO §3.12): passando de 4 rodadas, as diretivas **cortáveis** vão para a F9 com o motivo
  no Anexo A; as **obrigatórias** (`@alvo` + regiões, `@move`, `@camera`, `@luz`/`@foco`, `@quadro`/`@medidor`,
  `@troca`/`@texto`, `@lampejo`, parâmetros de transição/entrada) fecham a tarefa.
- **Esforço:** M–G (3–4). Revisão adversarial.

## F8.13a — Snapshot e folha de revisão — `vnbobo snapshot`, `vnbobo revisao`

- **Depende de:** F8.01.
- **Por quê:** o diário mostrou revisores montando folhas de contato à mão para achar a frase que o quadro desmente
  (gesto, objeto na mão, quem está em cena) — a revisão mais pedida e a mais cara sem ferramenta.
- **Desenho:** F8_DESENHO §4 (reaproveita o servidor de prévia da CLI e o `?still=` do player; precisando, pede ao
  dono da fidelidade que exporte a captura).
- **Pronto quando:** o snapshot de um slide = o player no `?still=` (métrica da fidelidade abaixo do limiar de "igual");
  duas execuções = o mesmo PNG (hash) ou diferença 0 pela métrica; `--celular` 800×360; a folha de um capítulo
  SINTÉTICO de 300 caixas em ≤ 60 s com cache frio e ≤ 5 s quente; cada linha mostra o quadro certo (teste: caixas
  sobre tela cheia mostram a tela; personagem que saiu não aparece; o palco logo depois de a tela cheia fechar); os
  filtros funcionam; o HTML sem caminho absoluto; funciona com `--dir`.
- **Esforço:** M (2).

## F8.13b — Caminhos e cobertura — `vnbobo caminhos`

- **Depende de:** F8.01; S0 marco 0 (as dependências `@vnbobo/runtime` e `happy-dom` na CLI) e marco 1; o **portão
  da F8.14** para os roteiros que usam `here`/`times`/`chosen` (até lá elas são stubs inertes no runtime).
- **Desenho:** F8_DESENHO §4: planejar os caminhos pelo grafo de fluxo do `@vnbobo/verify`; REPRODUZIR cada um no
  runtime de verdade (`createGame` sob o happy-dom em Node, escolhas como entrada gravada); a transcrição é o registro
  do que o runtime apresentou — nenhuma condição avaliada fora dele (regra 8).
- **Pronto quando — fase 1 (antes da F8.14):** num roteiro sintético com 4 menus SEM funções de passagem (um laço de
  ordem livre de 5 opções com variáveis; um par de escolhas que ecoa 2 cenas depois; uma interação sem decisão; um
  menu com 2 opções no mesmo alvo), a transcrição cobre **100 %** das opções (lista conferida), marca os ecos com a
  escolha de origem e as caixas repetidas por laço; **100 %** dos caminhos de `roteiros.json` chegam ao fim sem erro na
  reprodução; um eco plantado errado (condição que lê o ramo errado) aparece na transcrição; os menus com 2 opções no
  mesmo alvo são listados; mais curto e mais longo com caixas e tempo estimado; num capítulo sintético de 1.000 caixas,
  planejar + reproduzir + transcrever em ≤ 60 s (mediana de 3; o tempo por caminho registrado no CONTRACT).
- **Pronto quando — fase 2 (depois do portão da F8.14):** o mesmo roteiro com o laço escrito com `here()` e o eco com
  `escolhido()`/`chosen()`: os mesmos critérios, inclusive a 2ª volta do laço refletindo só a passagem atual; a AC
  repete os dois (roteiro 8).
- **Esforço:** M (2–3).

## F8.16 — Avisos novos do Verificar — `packages/verify/src/**`

- **Depende de:** S0 marco 1.
- **Desenho:** códigos novos (cada um com título e ajuda no painel do editor, `editor/src/verify/findings.ts` — o
  `Record<FindingCode, …>` do editor não compila sem eles, por isso a F8.16 é dona das entradas novas):
  `asset.distorted` (aviso: caixa de imagem com proporção ≠ do arquivo além de 2 %); `object.underDialogue` (aviso:
  instância de efeito/objeto com mais da metade sob a área da caixa de fala resolvida, nos tamanhos de texto 1,0 e
  1,5); `vn.inheritsUnreached` (aviso: o pai da herança não leva ao slide por nenhum caminho); `expr.passageOutside`
  (aviso: `here`/`times`/`chosen` de slide de outra seção; variável de seção lida fora dela); `expr.exclusiveVisited`
  (info: condição que testa dois destinos do mesmo menu por `visited`/`here` sem tratar "os dois"); `content.intensity`
  (info: tremores e flashes por seção e por minuto estimado, marcando os que caem com tela cheia aberta);
  `asset.branchOnly` (info: tela cheia que só aparece em ramos, com a escolha que a libera); `content.sensitive` (info:
  imagens marcadas como sensíveis, com e sem `alt`; aviso quando o projeto marca imagens e não declara a opção
  `role: 'sensitive'`); `chapter.endsAtTitle` (info; pedido adiado da W19).
- **Pronto quando:** cada código com um caso positivo e um negativo SINTÉTICOS; os 3 jogos importados: contagem por
  código antes/depois registrada (os novos listados, 0 erro novo); o painel do editor mostra cada grupo novo (teste);
  o Verificar no projeto sintético de 10 mil falas ≤ +15 % do tempo de hoje; parte `app` da atualização do portátil
  medida (≤ 3 MB).
- **Esforço:** M (1–2).

## F8.02 — Abrir projeto grande no editor — `editor/src/io/open.ts`, `editor/src/doc/model.ts`

- **Por quê já:** o gerador produz uma seção por cena (granularidade `cena`) e a revisão no editor é parte da vitrine;
  com mais de cem seções o editor abre em 11 s.
- **Desenho:** hidratar em lotes (um `hydrateSections` com todas as seções lidas, ou lotes de N com uma notificação por
  lote); leitura das seções em paralelo e a integridade depois.
- **Pronto quando:** ANTES de mexer, a tarefa mede a partida no MESMO projeto sintético de 10 mil falas em ~150 seções
  (mediana de 3, editor de produção, máquina anotada) e registra no `CONTRACT.md` (o 11,1 s do §0 é de outro projeto
  da análise; o custo é quadrático no nº de seções, então não se compara); depois, esse projeto abre em **≤ 3,0 s**
  (meta absoluta, mesma máquina); com ~15 seções não piora (≤ partida medida da mesma forma); o histórico de desfazer não
  ganha passos; os testes do editor e o e2e de abertura verdes; parte `app` ≤ 3 MB.
- **Esforço:** P.
- **Também (PE13, abertura da onda 2):** medir a abertura de um projeto de FORA do repositório sem reconstruir nada
  no repositório — ver "Pedidos do jogo de teste".

## Pedidos do jogo de teste (PE01–PE13) — triagem do plantão (abertura da onda 2, 26/10/2026)

> O jogo de teste (fora do repositório) já gera a campanha inteira com o `vnbobo roteiro` e listou o que falhou ou
> exigiu contorno, com reprodução. Abaixo, cada pedido reescrito de forma GENÉRICA (regra 2: nada do jogo — os exemplos
> são os do plano, com ANA/CAIO, `#menu`, `cap1`…), com o DONO nesta onda. Nenhum bloqueia o jogo (todos têm contorno
> do lado dele); a ordem de prioridade segue a dele. As opções novas da CLI que dois deles pedem (`--com-dependencias`,
> `--json` no `vnbobo roteiro`) já foram declaradas pelo plantão no `cli/src/index.ts` (o arquivo é do S0).

### F8.03a-fix — correções do compilador e do comando `vnbobo roteiro` (NOVA, onda 2-pipeline, P–M, 1–2 rodadas)

- **Dono:** os arquivos que eram da F8.03a (§3) — o núcleo do compilador (`packages/screenplay/src/**` menos `index.ts`,
  `src/rules/**` e `src/directives/vitrine/**`; inclusive `extension.ts` e `directives/index.ts`), os testes da 03a,
  `cli/src/commands/roteiro.ts`, `cli/src/screenplay/**`, `cli/test/roteiro-*.test.ts` e `docs/ROTEIRO.md`. NÃO toca
  nos arquivos da 03b (`rules/**`, `rules-*`, `ROTEIRO_REGRAS.md`) nem nos da 03d (`directives/vitrine/**`,
  `vitrine-*`, `ROTEIRO_VITRINE.md`). Começa já (não depende da 2a); roda em paralelo com a 03b e a 03d, que só entram
  pelo contrato de extensão — o gancho novo que elas pedirem é desta tarefa.
- **PE10 PRIMEIRO (alta) — `@escolha` depois de `@se/@senao/@fim` com uma caixa em cada ramo.** Hoje o menu é preso só
  à caixa do ÚLTIMO ramo; as caixas dos outros ramos ficam sem `choices` e o toque segue para o próximo slide da
  sequência — o destino da 1ª opção. Num menu que volta para si mesmo, a 2ª volta entra num laço sem saída que gera
  com 0 erro e passa no Verificar e no `verify`. Reprodução sintética:

  ```text
  #menu
  @se visto(#a)
  > ANA já conhece o coreto.
  @senao
  > ANA chega ao coreto.
  @fim
  @escolha
    * Olhar o coreto. -> #a
    * Ir embora. -> #fim
  #a
  > O coreto está vazio.
  -> #menu
  #fim
  > Fim.
  ```

  **Esperado:** o menu em TODAS as caixas que podem ser "a caixa anterior" (o fim de cada ramo que termina em caixa,
  recursivamente nos condicionais aninhados; ramo que termina em `->` não recebe), com os mesmos itens e os IDs de item
  estáveis; ou — onde não der para prender o menu à caixa (ramo sem caixa, mistura) — o slide de menu próprio que o
  ROTEIRO §5.1 já descreve para "uma estrutura entre a última caixa e o `@escolha`". O que não couber em nenhum dos dois
  é **erro** de compilação com arquivo:linha ("o menu só abriria no último ramo"), nunca silêncio. Um roteiro que já
  repete o `@escolha` dentro de cada ramo (o contorno do jogo) continua compilando igual (IDs iguais). **Pronto quando:**
  o exemplo acima e 3 variantes (aninhado, ramo terminando em `->`, ramo sem caixa) dão `choices` em toda caixa final
  ou um slide de menu, 0 slide de caixa final de ramo sem saída para o menu (teste que percorre o grafo do projeto
  gerado), IDs de slide de antes mantidos (travamento), ROTEIRO.md §5.1 com o caso escrito. O aviso no Verificar para
  laço sem escolha que não alcança o resto da cena é da **F8.16** (código novo, abaixo).
- **PE01 (baixa) — dados e arte fora da pasta do roteiro.** `roteiro.json > arquivos.*` e as imagens do catálogo
  aceitam caminho relativo com `..` quando DECLARADO no `roteiro.json` (ou uma raiz explícita, ex. `arquivos.raiz`, que
  delimita o que pode ser lido); a gravação continua só dentro de `--dir` (e `--cache`/`--relatorio`). Mensagens sem
  caminho absoluto.
- **PE03 (média-baixa) — geração parcial com referências a cenas fora do escopo.** `--com-dependencias` (declarada) traz
  sozinha as cenas citadas por salto, `visto()` ou função, cada uma no SEU capítulo, como `launcher` (fora da lista
  nativa e do Continuar), sem mudar o ID do capítulo (os IDs de slide são os da geração inteira). Sem a opção, a
  mensagem de erro cita a opção.
- **PE05 (média-baixa) — capítulo `gerar: false` ainda é analisado.** Cumprir o ROTEIRO §9.1: capítulo `gerar: false`
  fica fora da análise (um erro de sintaxe nele não derruba a geração; no máximo um aviso, como fora de `--capitulos`).
- **PE06 (média-baixa) — variável de capítulo ausente.** Uma `VariableDef` de escopo `chapter` (ou `section`) de um
  capítulo que não entra no projeto gerado é OMITIDA com aviso (código próprio), em vez de quebrar a integridade.
- **PE11 (baixa) — resumo legível por máquina.** `--json` (declarada) imprime o resumo em JSON (slides, cenas, arquivos
  gravados, imagens copiadas/vinculadas/sem mudança, IDs provisórios por tipo, tempos por fase, avisos e erros com
  código, arquivo, linha) e, com `--relatorio`, grava também `resumo.json` lá; números sem separador de milhar.
- **PE12 (baixa) — avisos de lógica falsos na geração parcial.** No relatório do `vnbobo roteiro` com escopo parcial,
  os `logic.conditionConstant`/`logic.varNeverWritten` de variáveis escritas por cenas fora do escopo (ou declaradas no
  `roteiro.json`) viram informativos marcados "fora do escopo" — nunca somem calados. O Verificar do editor e o
  `vnbobo verify` (F8.16) ficam como estão: na geração inteira o aviso já some.
- **Ganchos para a 03d (PE07, PE08):** no contrato de extensão, (a) uma operação para posicionar o menu do passo
  (`CompileContext` → caixa/alinhamento das opções do `@escolha` corrente) e (b) os dados extras do personagem do elenco
  (ex. `CastCharacter.estatura`) aplicados pelo NÚCLEO na linha dos olhos da vaga em toda entrada/reposição; o padrão
  legível do texto (PE09, abaixo) também é desta tarefa porque mora no `constants.ts`/`build.ts`.
- **PE09 (média-alta) — parte do núcleo:** `@objeto texto` sem estilo (ou com estilo que o palco não define) sai com um
  estilo PADRÃO legível sobre qualquer fundo (cor clara com contorno ou sombra, ou a cor pelo contraste do fundo
  corrente); o aviso `roteiro.estilo` continua. **Pronto quando:** texto padrão sobre fundo `#101020` e sobre `#F0F0F0`
  com contraste ≥ 4,5:1 (medido pela `contrastRatio` do formato); projeto que define o estilo = igual a hoje.
- **Pronto quando (geral):** cada PE com um teste SINTÉTICO que falhava antes; os testes e a conformidade da 03a
  verdes; recompilar sem mudança = mesmos bytes; portão do `screenplay` e da `cli`; ROTEIRO.md com as mudanças
  (versão v0.2 — só acréscimos e correções declaradas, como a v0.1).

### Os outros pedidos

| PE | Pedido (genérico) | Dono nesta onda | Como |
|---|---|---|---|
| PE07 | posição do menu de escolha: hoje sempre empilhado no meio do palco, na faixa da linha dos olhos (cobre rostos com três personagens ou sobre uma tela cheia) | **F8.03d** | chave `menu` no `palco*.json` (`topo`, `base`, `largura`, `alinhamento`, lida por `resolve.stageData('menu')`) e atributo `@escolha posicao=alto\|baixo\|esquerda\|direita`, pelo gancho (a) da 03a-fix; sem a chave e sem o atributo, igual a hoje |
| PE08 | deslocamento vertical de um personagem na vaga (estatura, abaixar-se, sentar) | **F8.03d** (`dy=`) + **F8.03a-fix** (estatura) | `@entra COD em=<vaga> dy=<pt\|%>` registrado pela 03d (atributo de `entra`, aplicado com `stage.update` na caixa); `estatura` por personagem no `elenco.json`, somada à linha dos olhos da vaga pelo núcleo (gancho (b)); reposição com Morph mantém o deslocamento |
| PE09 | texto de `@objeto texto` sem estilo ilegível sobre fundo escuro | **F8.03a-fix** (padrão legível) + **F8.03d** (`cor=`, `tamanho=` por linha e predefinições de cartão/carimbo) | a biblioteca de estilos com as fontes livres é da 03d (`ROTEIRO_VITRINE.md`); os estilos de um jogo continuam DADO do `palco*.json` dele |
| PE13 | abrir no editor um projeto de fora do repositório sem reconstruir nada no repositório, com o relatório de abertura | **F8.02** | `vnbobo editor --projects <pasta> --abrir <id> --medir` (ou o portátil) imprime o relatório de abertura (ok, erros, integridade, ms) e sai; o build do editor, quando velho, vai para o cache do usuário (`--cache`), não para o repositório. O dist velho (de antes do rename) foi remontado na abertura da onda 2 |
| PE04 | o início do jogo é o 1º slide do 1º capítulo da lista mesmo quando ele é `launcher` | **onda 2b — F8.09** (registrado) | regra: `start` = 1º slide do 1º capítulo `story` (ou o declarado em `roteiro.json`, ex. `inicio`); decidida com a semântica do `launcher` da F8.09; a linha no gerador é feita pelo dono do gerador na época (03a-fix, se aberta; senão pedido). Contorno do jogo estável (capítulos `launcher` no fim da lista) |
| PE02 | importar catálogo/elenco em LISTA de um pipeline que já existe; escala e olho (x, y) calibrados POR IMAGEM | **F9** (decidido) | contorno estável no adaptador do jogo (arte útil sintética que reproduz a calibração); mexer na regra de posição pela arte útil agora arrisca o critério de estabilidade da 03a sem ganho para quem não tem pipeline; na F9, `escala`/`olhos: [x, y]` opcionais por imagem e um `--catalogar --de <lista> --mapa <regras>` |
| PE10 (Verificar) | laço sem escolha que não alcança o resto da seção | **F8.16** | código novo `flow.inescapableLoop` (aviso): ciclo de slides sem escolha/saída que não alcança nenhum slide fora dele; caso positivo = o exemplo do PE10 compilado como hoje |

`docs/ROTEIRO.md` continua da F8.03a (agora 03a-fix); o PE09/PE07/PE08 da vitrine vão para o `ROTEIRO_VITRINE.md`.

---

## F8.05 — Tema do player por projeto (onda 2a)

- **Problema:** as telas nativas (salvar/carregar, configurações, histórico, capítulos, confirmações) e o menu rápido
  têm três variáveis de cor e a cara do VNbobo.
- **Desenho:** F8_DESENHO §5.2.
- **Pronto quando:** um tema sintético muda todas as telas nativas (prints antes/depois de 8 telas; 0 cor fixa
  restante — busca no CSS fora das variáveis); script de contraste: todo par texto/superfície do tema de exemplo ≥ 4,5:1
  e o validador avisa abaixo; a varredura do site não acha fonte da Microsoft; **projeto sem tema = prints iguais aos
  de antes** (pixel).
- **Esforço:** M.

## F8.06 — Saves completos (onda 2a)

- **Problema:** sem apagar, sem confirmar sobrescrita/apagar/novo jogo, sem miniatura, sem gravação rápida no menu, até
  9 slots; o histórico de falas some ao carregar.
- **Desenho:** F8_DESENHO §5.3 (o índice síncrono de saves é a base do `hasSave()` da F8.04; TODA gravação — manual,
  rápida e automática — e a tela de saves consultam o `replayState()` do S1, que a F8.09 implementa na 2b).
- **Pronto quando:** apagar e sobrescrever só com confirmação (e2e); a miniatura mostra a tela cheia ou o fundo do
  momento (e2e), a variante pequena (`BuildManifest.thumbs`) ≤ 30 KB, gerada também pelo Publicar do editor (o mesmo
  `buildSite`: teste), e gravar o slot não fica mais lento que hoje (p95 medido); gravação e carga
  rápidas restauram slide, variáveis e música; 24 slots em 2 páginas; saves antigos (1–9) carregam; depois de carregar,
  o histórico mostra as falas anteriores (até 100); fechar e reabrir o navegador mantém tudo; o diálogo de confirmação
  só por teclado (foco inicial em "Voltar", Esc cancela, o foco volta).
- **Esforço:** M.

## F8.14 — Estado de passagem (onda 2a) — `runtime/src/core/passage.ts`

- **Problema:** o tema mais repetido do diário (F8_DESENHO §2): ecos e contagens que mentem ao rejogar a cena na mesma
  partida; minijogos curtos sem variável própria.
- **Desenho:** F8_DESENHO §2.
- **Desenho (onde mora):** as funções em `core/passage.ts` (sobre os stubs do S0 m1, juntadas por
  `core/eval-functions.ts`); o rastreio de dependências delas em `core/logic.ts` (`exprDeps`).
- **Pronto quando:** (a) num roteiro sintético, um menu de ordem livre de 5 opções rejogado na mesma partida
  (`Capítulos › Começar` — `startChapter` modo `start`; voltar no histórico e escolher a outra; salto de outra cena;
  `call`/`return`; carregar; Novo jogo) — `here` reflete só a passagem atual nos **6/6** casos (o caso da revisita,
  `mode: 'replay'`, é critério da F8.09 e da AC); (b) a contagem de acertos numa variável de seção zera na 2ª passagem;
  (c) `chosen` dá a última opção depois de voltar no histórico e escolher outra; (d) `call` para outra seção e `return`
  mantêm a passagem do chamador; (e) save no meio da passagem → carregar → `here`/`times`/`chosen` iguais; save antigo
  sem `passage` → passagem nova, sem erro; (f) `visibleWhen` reavaliado ao chegar por salto, por `return`, depois de
  carregar e ao sair da pausa (4 testes); (g) entrada de slide p95 não piora mais que 1 ms no projeto sintético de 10 mil
  falas; o save cresce ≤ 2 KB num capítulo grande.
- **Esforço:** M (2). Revisão adversarial.

## Fechamento da onda 2a — trocas de dono e o que a onda 2b herda (plantão, 28/10/2026)

**Trocas de dono no portão da 2a** (§2.1; um dono por vez — as tarefas da 2a estão FECHADAS):

| Arquivo | Dono na 2a | Dono na 2b |
|---|---|---|
| `runtime/src/core/{reader,input}.ts` | F8.06 | **F8.07** |
| `runtime/src/core/logic.ts` (`exprDeps`) | F8.14 | **F8.04** (dependência de `hasSave()`) |
| `runtime/src/core/eval-functions.ts` | S0 (stub de `hasSave`) | **F8.04** (`hasSave()` já responde pelo índice da F8.06; o stub vira a função de verdade) |
| `runtime/src/core/{passage,state,save}.ts` | F8.14 | arquiteto de plantão (gancho novo = pedido) |
| `runtime/src/dom/{saves,storage}.ts`, `player/src/saves/**`, `player/src/quickmenu.ts`, `assets/src/thumb.ts` | F8.06 | arquiteto de plantão (pedido) |
| `cli/src/commands/build.ts` (a etapa da miniatura) | F8.06 | arquiteto de plantão; `export.ts` → F8.10 (onda 3) |
| `player/src/theme/**`, `player/src/style.css` (variáveis), `player/src/quickmenu.css` | F8.05 | arquiteto de plantão; a paleta de alto contraste é chamada pela **F8.07** pelo gancho do app (abaixo) |
| `player/src/app.ts`, `runtime/src/dom/game-runtime.ts` | arquiteto de plantão | o mesmo (cada gancho novo da 2b = pedido) |

**O que cada tarefa da 2b herda** (pedidos em aberto, com o dono):

- **F8.04 (título e saída):** `hasSave()` já é síncrono e verdadeiro depois de gravar (índice da F8.06; o
  `runtime/test/dom-f8-s0-window` fixou o valor); o "Novo jogo" com progresso usa o `confirmDialog` de
  `player/src/saves/confirm.ts`; o fim do último capítulo pela regra normativa (F8_DESENHO §1).
- **F8.07 (leitura, intensidade, teclado, acessibilidade):** o "Alto contraste" chama `update(theme, { highContrast })`
  no handle do tema que o `app.ts` guarda (`PlayerApp.theme`) — a F8.07 pede ao plantão o ponto de chamada (a
  preferência mora nas Configurações, o handle no app); espaço/→/PageDown/←/PageUp e o Enter de confirmar entram em
  `core/input.ts` sem colidir com F5/F9 (`QUICK_SAVE_BINDINGS`).
- **F8.08 (áudio):** nenhum pedido herdado.
- **F8.09 (revisita + PE04):** `RevisitSession.state()` passa a ser a revisita de verdade — o `GameSaves` já a consulta
  (`replaying`, ligado e testado em `runtime/test/dom-f8-oncall-saves`), e o slot e a gravação rápida do player também;
  `chapters/chapters.css` troca a borda fixa por `var(--vnbobo-divider)` (pedido 3 da F8.05; a linha sai do
  `player/test/theme-css`); **PE04**: o início do jogo = 1º slide do 1º capítulo `story` (ou o `inicio` declarado),
  decidido com a semântica do `launcher` — a linha no gerador do roteiro é PEDIDO ao dono do `screenplay` na época;
  e o pedido 1 da F8.14 (reavaliar a visão depois de `onSlideEntered` no `commitEntry`, para o contorno
  `pendingPassage` sair) fica com o plantão junto da revisita, que mexe no mesmo caminho de entrada.
- **F8.15 (conteúdo sensível):** nenhum pedido herdado; o `content.sensitive` do Verificar já existe (F8.16).
- **Plantão / dono do build (`assets/src/{build,fonts}.ts`):** publicar as IMAGENS do tema (`playerSettingsAssetIds`)
  e as FAMÍLIAS de `theme.fonts` e dos estilos do `palco*.json` que existem em `@vnbobo/fonts` (pedido 4 da F8.05 e
  pedido 5 da F8.03d) — sem isso o tema fica só nas cores e a vitrine cai na substituta.
- **Dono de `player/src/version/**`:** `version.css` `.nvp-version-pill .nvp-btn` fundo → `var(--vnbobo-hint-bg)`.
- **Onda 2-pipeline, continuação:** F8.13b fase 2 (`here`/`times`/`chosen` nos caminhos — liberada pelo portão da
  F8.14); compilador do roteiro (F8.03a-fix, nova rodada se aberta): início de capítulo condicional e
  `StageItem.offsetY` para o `dy=` da vitrine (pedido 4 da F8.03d); opcional: `registerFinalizer` dentro do
  `registerVitrine`.
- **AC:** reconferir com a máquina parada a meta de 3,0 s da F8.02 (medido 3,3–3,6 s com o servidor quente e a CPU
  disputada) e a parte `app` do portátil ≤ 3 MB.

## F8.04 — Título desenhado e saída (onda 2b)

- **Problema:** o título nativo vem antes do menu desenhado do jogo; não há "Sair" nem Continuar desabilitado sem save;
  o fim do último capítulo de um jogo do editor não volta ao título (decisão W19).
- **Desenho:** F8_DESENHO §5.1 e §1 ("Fim do capítulo", em `core/end.ts`); `hasSave()` em `core/eval-functions.ts`
  sobre o provedor `saves` do `GameEvalEnv` (o índice de saves da F8.06), com a dependência em `core/logic.ts`.
- **Pronto quando:** com `titleSlide`, o título nativo **nunca** aparece (e2e no Edge e no Android emulado); sem save,
  o Continuar fica desabilitado e não recebe foco; gravar o 1º save e voltar ao título o habilita sem recarregar; apagar
  o último o desabilita; Tab/setas/Enter alcançam todos os botões; Esc no título não faz nada destrutivo; um botão com
  `menu: 'backlog'` abre o Histórico e volta ao mesmo slide; um botão `menu: 'quit'` chama `host.capabilities.quit`
  (hospedeiro FALSO no teste) e some sem a capacidade (site) — fechar o pacote Windows de verdade é critério da F8.10;
  **fim do capítulo** pela regra normativa da F8_DESENHO §1 (os 16 casos no runtime e a frase do editor nos 8 sem
  `returnTo`: sem `import`, qualquer fim sem `returnTo` vai à tela de título; com `import`, a regra de hoje); projeto
  sem `titleSlide` igual a hoje.
- **Esforço:** M.

## F8.07 — Leitura, intensidade, teclado e acessibilidade (onda 2b)

- **Problema:** faltam opacidade da caixa, contraste, tela cheia persistente, texto contínuo, reduzir movimento e
  tremores; "Reduzir flashes" só troca a transição `flash`; não há opções próprias do jogo; o Auto atravessa os momentos
  de peso; fala longa gerada por script transborda no tamanho 1; o teclado de uma apresentação comum não avança.
- **Desenho:** F8_DESENHO §5.4.
- **Pronto quando:** cada preferência persiste depois de recarregar; com `reduceShake`, **0** efeitos `shake`
  executados num capítulo sintético com 20 (contador do runtime); idem `reduceFlashes` → `flash` e `reduceMotion` →
  movimento; a opacidade nunca abaixo do mínimo do projeto; com alto contraste, a fala sobre a caixa ≥ 7:1 sobre fundo
  branco (medido); uma opção do jogo muda um `visibleWhen` no slide seguinte; o Auto para em `autoStop` e segura
  `autoHoldMs` (± 50 ms) enquanto o Pular passa; o ▶ discreto aparece depois de `idleHintMs` num passo sem caixa; com
  `autoFitSpeech`, uma fala sintética 50 % mais longa que a caixa não transborda em 1,0 nem em 1,5 (medido no DOM), e sem
  o campo nada muda; a tela cheia volta depois de fechar e reabrir, no 1º clique; vibração: com `reduceShake` ou sem
  `vibrate`, 0 chamadas a `navigator.vibrate` (espião), com os dois, 1 por efeito `shake`; numa apresentação comum,
  espaço/→/PageDown = clique e ←/PageUp voltam (e2e), Enter confirma; navegação só por teclado nas telas DA F8.07
  (Configurações e leitura, e2e) — o e2e "todas as telas nativas só por teclado" é da AC (roteiro 10), porque as telas
  da F8.04, F8.09 e F8.15 são do mesmo período e de outros donos.
- **Esforço:** M (2–3).

## F8.08 — Volume geral e estado vazio honesto (onda 2b)

- **Desenho:** volume geral na tela; a tela de áudio só mostra os canais que o projeto usa (`music`, `sfx`) e, com 0
  faixas, o aviso "Este jogo não tem áudio nesta versão" sem controle ativo. Sem campo novo. Canais ambiente e voz → F9.
- **Pronto quando:** os volumes geral, música e efeitos persistem e se aplicam ao canal certo (faixas sintéticas de 1
  s); projeto sem faixas → nenhum controle de volume, nenhum erro no console, aviso presente; projetos antigos tocam
  igual.
- **Esforço:** P.

## F8.09 — Revisita segura e capítulos sem spoiler (onda 2b)

- **Problema:** "Capítulos › Começar" grava o automático do capítulo revisitado, que vira o Continuar; o título de um
  capítulo bloqueado aparece por extenso; não há como reabrir uma sequência jogável pelo menu como passagem nova.
- **Desenho:** F8_DESENHO §5.5.
- **Pronto quando:** com um save da campanha no capítulo 3, revisitar o capítulo 1 até o fim e voltar → o Continuar
  abre o capítulo 3 no mesmo slide, com as mesmas variáveis (e2e); nenhum `auto:*` gravado durante a revisita; `at` +
  `set` aplicados antes do 1º `onEnter`; uma sequência jogável reaberta pelo menu começa como passagem nova (`here`
  falso nos pontos da campanha) sem mexer na partida; a lista nativa não mostra o título de nenhum capítulo bloqueado
  (busca no DOM); um capítulo `launcher` aberto por botão desenhado volta a quem abriu e não grava automático; Salvar
  desabilitado com aviso durante a revisita.
- **Esforço:** M.

## F8.15 — Conteúdo sensível e avisos de conteúdo (onda 2b)

- **Por quê:** acessibilidade sem apagar a história (impacto alto e vitrine no diário): o jogador escolhe reduzir uma
  ilustração mais explícita, o texto continua contando o fato.
- **Desenho:** F8_DESENHO §5.6 (a preferência `contentWarnings` e o registro `warningsSeen` no perfil vêm do S0 m1).
- **Pronto quando:** com a opção sensível ligada, **0** `ImageObject.sensitive` visível no DOM num capítulo sintético
  com 5, o `alt` no lugar com a mesma caixa e o texto igual; desligada = igual a hoje (pixel); o aviso de conteúdo
  aparece 1× por capítulo (perfil), é desligável, não reaparece na revisita depois de visto e é anunciado pelo leitor
  de tela (`role="dialog"` com foco); cada troca vai ao registro do runtime (contagem); a lista das imagens marcadas
  (com e sem `alt`) é do Verificar (`content.sensitive`, F8.16).
- **Esforço:** P–M.

---

## Fechamento da onda 2b — trocas de dono e o que a onda 3 herda (plantão, 28/10/2026)

**Trocas de dono no portão da 2b** (as tarefas da 2b estão FECHADAS):

| Arquivo | Dono na 2b | Dono na onda 3 |
|---|---|---|
| `player/src/title/**` (`title.ts`, `menus.ts`), `runtime/src/core/{menu,end,eval-functions,logic}.ts` | F8.04 | **F8.10** (o "Sair" de verdade: `HostCapabilities.quit` do pacote Windows) |
| `player/src/settings/**`, `player/src/vn.ts`, `runtime/src/core/{effect-filter,reader,input}.ts`, `runtime/src/dom/{effect-prefs,browser}.ts` | F8.07 / F8.08 | arquiteto de plantão (gancho novo = pedido); a AC só LÊ |
| `player/src/chapters/**`, `runtime/src/dom/revisit.ts`, `runtime/src/core/chapter-start.ts` | F8.09 | arquiteto de plantão |
| `player/src/warnings/**`, `runtime/src/core/sensitive.ts` | F8.15 | arquiteto de plantão |
| `cli/src/commands/export.ts` (e a etapa de pacote do `build.ts`) | plantão | **F8.10** |
| `editor/src/**` (Atualizar do roteiro) | — | **F8.03c** (opcional, depois da AC) |
| `player/src/app.ts`, `runtime/src/dom/game-runtime.ts` | arquiteto de plantão | o mesmo |

**O que a onda 3 herda:**

- **F8.10 (pacote Windows):** o hospedeiro do pacote informa `capabilities.quit` (o jogo já tira o "Sair" desenhado sem
  ela — `quitlessSlide` ligado — e o título nativo mostra "Sair" com ela); o critério "Sair fecha a janela e o
  servidor" é dele. A `<meta name="description">` gerada já não lista capítulos com `unlockWhen`.
- **F8.03c (opcional):** o `StageItem.offsetY` (o `dy=` sobrevive à troca de expressão) já está no núcleo; o editor
  continua só preservando os campos da F8 (a interface deles é da F9).
- **F8.AC:** o e2e `player/test/e2e-f8-oncall-2b` cobre um caminho curto das telas novas (título desenhado → aviso →
  Auto/`autoStop` → salvar → revisita → Continuar → Configurações); a AC faz os 10 roteiros completos sobre o projeto de
  aceitação. Reconferir com a máquina parada a meta de 3,0 s da F8.02 e a parte `app` do portátil ≤ 3 MB. O roteiro
  `editor/e2e/W19-editor-final.ts` foi ajustado à regra nova do fim do capítulo, mas não rodou no fechamento.
- **Ficam para a F9 (motivo no `runtime/CONTRACT.md`, "fechamento da onda 2b"):** confirmar o Novo jogo com progresso
  no título desenhado (evento novo do jogo); vibração no início real do grupo; `flag(id)` com o `default` da
  `GameOption` no avaliador; refazer o slide atual ao trocar a opção sensível e o `Game.hold`; miniatura do save e mundo
  sem a imagem sensível.

## F8.10 — Pacote Windows do jogo (onda 3)

- **Problema:** dois cliques no `index.html` não funcionam (`file://`); o jogador não tem Node.
- **Desenho:** F8_DESENHO §6.
- **Pronto quando:** com o `node` fora do PATH, um perfil de navegador novo e a rede bloqueada só no navegador
  (`--host-resolver-rules`, exceto 127.0.0.1), o jogo abre em **≤ 5 s** depois do clique; salvar, fechar pelo X e
  reabrir mantém o save; **fechar pelo X → 0 `node.exe` do jogo em 5 s**; reabrir logo em seguida funciona; uma 2ª
  abertura com o jogo aberto não cria outro servidor; porta ocupada por outro programa → mensagem; "Sair" fecha a
  janela e o servidor; o zip contém só o site, o servidor, o Node e as licenças (lista conferida); a varredura de
  privacidade do zip (com as fontes extras da F8.12) dá classe A = 0; tamanho do zip medido. **Fora do alcance de um
  agente** (MANUAL): abrir noutro PC ou noutra conta do Windows, sem internet.
- **Esforço:** M.

## F8.03c — "Arquivo › Atualizar do roteiro" no editor (onda 3, opcional)

- **Desenho:** o mesmo núcleo da 03a, chamado pelo editor sobre a pasta aberta (a reaplicação dos patches já está na
  03a); os textos de "em migração" para projeto com a marca do gerador.
- **Pronto quando:** atualizar do roteiro no editor = gerar pela CLI (bytes iguais); a edição de posição feita antes no
  editor sobrevive; parte `app` ≤ 3 MB. **Esforço:** M (2). **Padrão:** só depois da AC (pergunta 3).

## F8.AC — Aceitação da F8 (onda 3)

- **Projeto sintético de aceitação** (roteiro em `packages/screenplay/test/fixtures/aceitacao/`, conteúdo INVENTADO;
  projeto gerado em `local/.cache/f8-aceitacao/projeto/` — fora de `local/projects/`, que o dicionário da
  varredura de privacidade lê inteiro como jogo privado): 3 capítulos + extras `launcher`, 30 cenas, ~1.000 falas em `.vnr`,
  40 imagens geradas **com ruído e gradiente** (não de cor única), retratos com margens diferentes ao redor da mesma
  arte, uma cena de memória e um lampejo, uma exploração com 4 pontos clicáveis sobre regiões nomeadas, um menu de
  ordem livre com 5 opções, uma contagem com template e uma variável de seção para tentar de novo, um eco de escolha
  duas cenas depois, NVL e balão numa cena, 20 telas cheias com galeria desenhada, as opções
  "Reduzir intensidade" e "Reduzir conteúdo sensível" (2 `alt`), um aviso de conteúdo, 6 tremores e 4 flashes, título
  desenhado com Sair, pausa desenhada com Histórico, sem áudio.
- **Roteiros (e2e, Edge `channel: 'msedge'`, build de produção):** (1) do Novo jogo aos créditos, escolhas sorteadas
  por semente: 0 erro de console, 0 requisição falha, 0 imagem quebrada, 0 fala transbordando; (2) salvar → fechar →
  reabrir → carregar → mesmo slide, variáveis e histórico; (3) revisita do capítulo 1 com a campanha no 3 → Continuar
  intacto, e o menu de ordem livre da revisita começa como passagem nova (`here` só da passagem atual); (4) todas as
  preferências persistem, inclusive a tela cheia; "Reduzir tremores" → 0 deslocamento no pico; a
  opção sensível troca as 2 imagens; (5) regenerar o roteiro com 50 falas mudadas, em duas gerações locais simultâneas e
  uma integração → saves de antes carregam, o "já lido" se mantém e nenhum travamento perde entrada; (6) Android
  emulado 800×360 com toques e CPU 4× mais lenta, com a estimativa de memória da pré-carga anotada; (7) pacote Windows
  com o `node` fora do PATH, perfil de navegador novo e rede bloqueada no navegador; fechar pelo X → 0 `node.exe` em 5 s;
  (8) prova sem jogar: `vnbobo revisao` e `vnbobo caminhos` do capítulo 2 sem erro e com 100 % das opções cobertas,
  inclusive os caminhos com funções de passagem (fase 2 da F8.13b); (9) `vnbobo roteiro --verificar`: 0 violação no
  limpo e as plantadas acusadas; (10) todas as telas nativas (título, saves, Configurações, Histórico, capítulos, aviso
  de conteúdo, confirmações) só por teclado, com foco inicial e retorno de foco.
- **Medidas** (comparadas com o §0, mediana de 3): abrir, 1º slide, fala → fala p50/p95 (nenhuma regressão > 10 %);
  compilar o roteiro; a folha de revisão; o pacote Windows (tempo de abrir, tamanho).
- **Verificação independente** e correção final; portão global; `docs/ROADMAP.md` e `docs/CONTRATO_MUDANCAS.md`
  atualizados; `docs/TESTE_COM_PESSOAS.md` com a seção F8 (o MANUAL: outro PC, Android de verdade, o jogo grande de
  verdade pelo Erick).
- **Esforço:** M (2 rodadas + 1 de verificação).

## 4. Riscos e o que já foi decidido para eles

| # | Risco | Decisão |
|---|---|---|
| 1 | Formato aberto em várias frentes | S0 único (marco 1) e matriz de propriedade; extração mecânica antes da onda 2a |
| 2 | O gerador vira um segundo editor (escopo G) | 03a só com o necessário para um capítulo inteiro, em 3 marcos com revisão; a vitrine (03d) separada e só sobre primitivas que existem; a 03c é opcional |
| 3 | IDs instáveis quebram saves e o "já lido" | critério de estabilidade (100 % com edição de texto; redirects nas apagadas) é BLOQUEANTE; âncora `^k` |
| 4 | Revisita mexendo na campanha por um caminho esquecido (autosave, flags de perfil, histórico, passagem) | e2e dedicado (F8.09, AC 3) e verificação adversarial; passagem nova na revisita (F8.14) |
| 5 | Estado de passagem com semântica sutil (`call`/`return`, voltar fala, pausa, carregar) | desenho escrito antes (F8_DESENHO §2), 6 casos medidos, revisão adversarial; o `visited()` de sempre NÃO muda |
| 6 | A extração do S1 muda comportamento sem querer | "0 teste editado", hashes dos testes antes = depois, e2e do Edge, bundle ± 1 % |
| 7 | Pacote Windows: sem assinatura (SmartScreen, "Desbloquear"), porta ocupada, Edge ausente, processos que sobram | ciclo de vida da F8_DESENHO §6, mensagens claras, LEIA-ME; teste sem `node` no PATH, perfil novo, rede bloqueada; outro PC = manual |
| 8 | **Vazamento de conteúdo do jogo** para a engine durante uma fase motivada por ele — inclusive como MOTIVO (mecânica com o número, figurino de continuidade, evento de item, forma de capítulo), que nenhuma busca por termos pega | regra 2 com a checagem de motivos, F8.12 na onda 1, busca manual (Anexo B) em cada entrega e no fechamento; a 1ª versão deste plano teve 3 motivos pegos só pela revisão de privacidade (Anexo B) |
| 14 | Um recurso desenhado a partir de UM jogo vira regra fixa da engine (ex.: proibir espelhar, exigir o pipeline de catálogo do jogo) | DECISOES #24: o que é do jogo vira DADO (`regras.json`) ou opção; o gerador funciona sem pipeline externo (`--catalogar`, padrões); revisão de genericidade antes de cada onda |
| 9 | Medidas sintéticas subestimam a arte real (o heap não inclui imagens decodificadas) | imagens com ruído/gradiente na AC; a medida com arte real e no Android de verdade fica com o jogo (fora) e com o Erick |
| 10 | Vários autores gerando ao mesmo tempo perdem ou trocam IDs | travamento só com `--integrar` e sob trava; IDs provisórios determinísticos; teste de concorrência (03a, AC 5) |
| 11 | O gerador atrasa e o jogo espera | o jogo pode seguir escrevendo na sintaxe congelada (ROTEIRO v0, marco A); os testes de conformidade garantem a troca |
| 12 | Um código novo do Verificar quebra o editor (`Record<FindingCode, …>`) | a F8.16 é dona das entradas novas do `findings.ts` (W19: o mesmo problema forçou um contorno) |
| 13 | O ROTEIRO v0 da engine diverge da sintaxe que o jogo já usa | o marco A congela a sintaxe com os exemplos SINTÉTICOS de conformidade; diferenças viram conversor, nunca quebra calada |

## 5. Perguntas ao Erick e decisões menores (o padrão vale até ele responder)

O Erick deu liberdade (DECISOES #24). O que deu para decidir foi decidido com o padrão abaixo e fica registrado aqui
como **decisão menor da F8** (proposta para a tabela "Decisões menores" do `docs/DECISOES.md` — só o Erick altera
aquele arquivo); o resto são perguntas com padrão.

**Decisões menores da F8 (25/10/2026, arquiteto da F8):**

1. **Escopo da F8** = este plano: os 12 recursos do rascunho + F8.03d, F8.13a/b, F8.14, F8.15 e F8.16, que a triagem do
   diário mostrou necessários; o resto vai para a F9 (§8, Anexo A).
2. **Gerador permanente:** `@vnbobo/screenplay` + `vnbobo roteiro` são recurso da engine; o roteiro em texto é a fonte da
   verdade de quem escolhe esse caminho e o editor serve para revisar ("em migração", com os ajustes preservados).
3. **Sintaxe em pt-BR** (`@entra`, `@fundo`, `@escolha`), arquivo `.vnr`; apelidos em inglês ficam para uma versão
   futura do ROTEIRO, com conversor.
4. **Gelasio** como substituta da Georgia (dependência nova pela DECISOES #21; reserva: EB Garamond).
5. **Fim do último capítulo:** `lastChapterEnd` ausente = `title` em projeto sem `import` e `start` nos importados (a
   decisão da W19 em forma de dado).
6. **Passagem:** `call`/`return` preservam a passagem do chamador; a pausa não conta; o `visited()` de sempre fica
   igual (as funções novas são outras).
7. **Slots:** o jogo mostra `player.saveSlots` (padrão do projeto: 3, como hoje); até 99, em páginas de 12.
8. **Vibração** desligada por padrão (o jogador liga); nunca com "Reduzir tremores".
9. **Conteúdo sensível** desligado por padrão (mostra tudo); o aviso de conteúdo de capítulo LIGADO por padrão (o
   jogador desliga).
10. **Telas nativas de galeria, codex e histórico de decisões** ficam para a F9: na F8, o gerador as monta como slides
    desenhados com flags de perfil (o caminho que já funciona).
11. **Pacote Windows sem assinatura de código:** o LEIA-ME explica o "Desbloquear"/SmartScreen (certificado pago fora,
    como na F7).
12. **Espelhar personagem** é opção do roteiro, permitida por padrão; quem não pode ser espelhado é declarado como dado
    (`sem_espelhar` no `regras.json`), nunca como regra fixa da engine.
13. **Prova de caminhos** (`vnbobo caminhos`) reproduz cada caminho no runtime DE VERDADE sob o happy-dom em Node (a
    `@vnbobo/runtime` e o `happy-dom` viram dependências da CLI); nenhum condutor "sem DOM" paralelo ao
    `game-runtime.ts`.

**Perguntas (não bloqueiam):**

1. **Ordem:** a onda 1 começa já (a F8 não espera teste manual da W19)? *Padrão: sim — a onda 1 não toca o que a W19
   mudou; os commits por onda (regra 10) dão os pontos de volta.*
2. **Liberação na engine pública:** a F8 sai na engine MIT junto com o resto, quando você publicar? *Padrão: sim.*
3. **"Atualizar do roteiro" no editor (03c):** antes ou depois da AC? *Padrão: depois (a CLI basta para produzir).*
4. **Testes manuais da F8** (outro PC com o pacote Windows, Android de verdade, o jogo grande de verdade): *padrão: com
   você, depois da AC (`docs/TESTE_COM_PESSOAS.md`, seção F8).*

## 6. Decisões e trade-offs

| Tema | Decisão | Trade-off / motivo |
|---|---|---|
| Roteiro → projeto | pacote PURO + comando na CLI | o mesmo núcleo serve à CLI, ao editor (03c) e a testes sem disco; o Node só onde há arquivo, trava e cópia |
| IDs | alinhamento por diferença + âncora explícita | chave só por texto perderia o ID a cada revisão de fala; só por posição trocaria IDs ao inserir |
| Vitrine no roteiro | só primitivas que o formato já tem | nenhuma regra nova no runtime/render: menos risco e o que o editor já entende; o que precisaria de runtime novo (partículas animadas, desfoque, máscara) → F9 |
| Passagem | estado novo no runtime + funções novas | mudar o `visited()` quebraria condições escritas nos 3 jogos e nos projetos do editor |
| Miniatura do save | imagem representativa, sem captura | o palco é DOM/SVG; rasterizar com corte, `colorOps`, grupos, máscaras e texto seria G |
| Pacote Windows | Node do pacote + Edge `--app` com perfil próprio | o player não abre por `file://`; o caminho é o mesmo do portátil do editor, que já funciona sem Node instalado |
| Prova sem jogar | o render do player no Edge (snapshot, folha) + o runtime de verdade sob o happy-dom em Node (caminhos) | um render próprio para miniaturas divergiria do jogo; um condutor próprio sem DOM reescreveria o `game-runtime.ts` (regra 8); o Edge com o Pular (120 ms por caixa) seria lento demais para todos os caminhos |
| Espelhar | opção do roteiro + proibição por dado (`sem_espelhar`) | uma proibição fixa serviria a um jogo só e deixaria a regra de dados sem uso |
| Catálogo | `--catalogar` gera e atualiza; padrões sem calibração e sem palco | sem isso o gerador só serviria a quem já tem um pipeline próprio de manifesto |
| Vitrine × núcleo | contrato de extensão (diretivas, atributos, `breakSlide`) e documento próprio (`ROTEIRO_VITRINE.md`) | a vitrine estende a sintaxe do núcleo sem dois donos nos mesmos arquivos |
| Avisos do Verificar | dono do `findings.ts` só nas entradas novas | evita o contorno da W19 (código novo escondido em grupo genérico) |
| Conteúdo sensível | troca no slide resolvido, antes do render | o render continua sem saber de preferência; o texto do jogo nunca muda |

## 7. Mudanças propostas em outros arquivos (o arquiteto aplica no fechamento — este plano não os edita)

| Arquivo | Mudança proposta | Dono |
|---|---|---|
| `docs/ARQUITETURA.md` | §2: `@vnbobo/screenplay` (puro) e os comandos novos da CLI; §5: gerar → revisar sem jogar → publicar/pacote Windows | arquiteto |
| `docs/EDITOR.md` | §8.4: projeto GERADO pelo roteiro também fica "em migração" (marca do gerador, textos próprios) | arquiteto do editor |
| `docs/COMO_USAR.md` | seções novas: escrever o jogo em texto (`vnbobo roteiro`), revisar sem jogar, o pacote Windows, título desenhado, tema, saves, opções de leitura e conteúdo sensível | arquiteto (guia) |
| `CLAUDE.md` | regra nova (pedir ao Erick): "projetos de jogo que moram fora do repositório: nada deles entra aqui; agentes da engine não escrevem na pasta do jogo" | Erick/arquiteto |
| `docs/DECISOES.md` | as decisões menores da §5 (só o Erick altera) | Erick |
| `docs/DEPENDENCIAS.md` | a Gelasio (F8.11); `happy-dom` (a versão da raiz) e `@vnbobo/runtime` como dependências da CLI, para o `vnbobo caminhos` (S0, marco 0) | F8.11 / S0 |
| `docs/TESTE_COM_PESSOAS.md` | seção F8 (o manual da AC) | AC |
| `packages/editor/src/{io,app}/**` | teste de ida e volta da fixture `f8` (S0); textos de "em migração" do projeto gerado (03c ou plantão) | arquiteto do editor |
| `packages/editor/src/**` (interface) | expor os campos da F8 na interface do editor (§8, F9) | arquiteto do editor (F9) |
| `cli/src/commands/{build,verify}.ts` | o gancho de `checkLinkedAssets` (F8_DESENHO §3.8) no portão da onda 1 | arquiteto de plantão |
| `CHANGELOG.md` | a entrada da F8 | arquiteto |

## 8. Fora da F8 → backlog da F9 (com o motivo; detalhe no Anexo A)

- **Telas nativas por dados:** galeria com "ainda não visto" e dica, codex com estágios e verbete único por entidade,
  histórico de decisões sem placar, conquistas, avisos agrupados de desbloqueio (adiados em trecho sensível), marca de
  eco — na F8, o gerador monta tudo isso como slides desenhados com flags.
- **Componentes de minijogo sem código:** reação com tempo que nunca reprova, classificar em pilhas (arrastar com
  alternativa por toque/teclado), investigação (apresentar prova do inventário, ligar duas pistas), minijogo com tabela
  de regras compartilhada — a F8 entrega as peças (pontos clicáveis, passagem, variáveis de seção, quadro).
- **Editor: interface para os campos da F8** — `titleSlide`, tema, opções do jogo, menu `quit`/`backlog` (hoje a lista
  de menus do editor só tem os 7 valores antigos), `startChapter` `replay`/`at`/`set`, variáveis de seção, `sensitive`,
  `contentWarning`, `autoStop`/`autoHoldMs`, `lastChapterEnd`. Na F8 eles chegam pelo roteiro e pelo JSON, e o editor os
  PRESERVA (regra 7); expor na interface é pedido ao arquiteto do editor (registrado em "Pedidos da F8").
- **Ferramentas de autor no editor:** navegador de assets com miniaturas e etiquetas, marcar âncoras/calibração numa
  família de imagens, painel "escolhas e ecos" com ida e volta, linha do tempo por seção, área da caixa de fala sobre o
  palco, achados de revisão e notas presos ao passo, promessas e retornos, "quem sabe o quê".
- **Runtime/render novos:** emissor de partículas animado, desfoque/dessaturação de camada, máscara de recorte animada,
  virar objeto com troca de imagem, tela dividida, objeto de texto "legível" (histórico, leitor de tela, tempo do Auto —
  depois da F8.06 e da F8.07), estilo de fala por caixa (sussurro/grito), registro ordenado com repetição nas expressões,
  canais de áudio ambiente e voz, ação de slide para Auto e Pular, setas em escolhas em grade, controle de videogame,
  "chamar para a frente" (figurante ↔ retrato com Morph), corte por associação entre seções.
- **Relatórios de texto:** repetição de palavras ao longo do caminho e entre seções, cobertura de glifos das fontes,
  cronologia/marcadores de tempo mostrados ao jogador.
- **Roteiro → Efeitos Artísticos (pedido do fechamento dos Efeitos Artísticos, 28/10/2026):** diretivas GENÉRICAS no
  compilador do roteiro para (a) efeito artístico de imagem — num cenário/retrato/imagem da cena:
  `ColorOp { op: 'artistic', effect, amount?, params?, seed? }` (até 3; IDs em `ARTISTIC_EFFECT_IDS`) — e (b) Filtro
  do Slide — `Slide.filter` com `preset` (`SLIDE_FILTER_PRESET_IDS`) e `intensity`, valendo para um trecho de cena
  (abrir/fechar), útil para flashbacks, sonhos e "personagem misterioso" (silhueta no retrato). O formato e o build já
  aceitam os dois (docs/EFEITOS_ARTISTICOS.md); falta a sintaxe e o teste de ida e volta no `@vnbobo/screenplay`.
- **Pipeline:** corte automático de margem transparente (só se a medida no Android pedir), captura do palco para
  miniatura, limite de 1.000 arquivos do itch/Cloudflare para sites grandes (empacotar pedaços quando alguém publicar
  lá), Verificar mais rápido em 10 mil slides (aceitável hoje), a importação (pipeline 5, 6, 9 da W19).

---

## Anexo A — Triagem do diário de necessidades (só temas genéricos)

O diário tem 170 entradas escritas pelos agentes que montaram o pipeline e os roteiros dos primeiros capítulos; 18 são
"reforços" que repetem pedidos anteriores com um caso novo. Agrupadas e deduplicadas, viram os 67 temas abaixo
(produção em texto 12, palco e encenação 23, lógica e estado 8, continuidade e revisão 18, player 6): **53 entram na
F8** (13 deles com um pedaço na F9), **10 vão inteiros para a F9** e **4 não valem** (um deles porque já existe).

**Impacto** (o do diário, revisto pela frequência e pelo custo do contorno): A alto, M médio, B baixo. **Vitrine**: mostraria
o poder da engine. **Decisão**: a tarefa da F8 (existente ou NOVA), a **F9** (com o motivo) ou **não vale**. Critério da
priorização: primeiro o que DESTRAVA a produção do jogo (escrever, gerar, revisar), depois o que MOSTRA a engine.

### A. Produção em texto

| Tema | Imp. | Vitr. | Decisão |
|---|---|---|---|
| Roteiro em texto como fonte da verdade, com compilador, IDs estáveis, geração por capítulo, "em migração" e conformidade | A | sim | **F8.03a** |
| Vários autores/agentes gerando ao mesmo tempo (trava, IDs provisórios, `--dir/--out/--cache`) | A | não | **F8.01** + **F8.03a** |
| Biblioteca grande de arte por manifesto (hash conferido, ID de produção como alias, origem só leitura) | A | sim | **F8.03a** (catálogo gerado por `--catalogar`, cópia conferida, `--vincular` conferido no build) |
| Cena "proposta" validável antes de entrar na lista oficial | M | não | **F8.03a** (`--proposta`) |
| Variáveis e itens declarados no próprio roteiro (escopo implícito; nomes com ponto) | M | não | **F8.03a** (nomes com ponto viram identificadores por regra fixa) + **F8.14** (escopo de seção) |
| Metadados de cena × trecho, origem do texto, estatísticas por cena com UMA definição de palavra, índice de uso de imagem | B | não | **F8.03a** (relatórios) |
| Semântica de palco do compilador (pendentes antes do menu, ramos de condicional, junção, rótulo por salto, uma transição por slide, um quadro por slide) | M | não | **F8.03a** (normativa, 7 testes) + **F8.16** (`vn.inheritsUnreached`) |
| Layouts NVL, balão (âncora), chat, legenda e impacto escolhidos no roteiro | M | sim | **F8.03a** |
| Pergunta do menu da 1ª vez × da volta; menu que se fecha sozinho; valores do menu (restantes, vistas) | B | não | **F8.03a** (com as funções da F8.14) |
| Fonte única do texto das opções (roteiro × mapa de escolhas) | B | não | **não vale** — no desenho da F8.03 o roteiro já é a fonte única |
| Marcador de pendência que colide com palavra da língua | B | não | **não vale** — a engine não procura marcadores no texto do jogo (comentário `//` próprio) |
| Versão da engine registrada em cada geração e build | M | não | **F8.01** (`BuildManifest.engine`) |

### B. Palco e encenação

| Tema | Imp. | Vitr. | Decisão |
|---|---|---|---|
| Posição e escala pela arte útil e pela linha dos olhos (troca de expressão/figurino sem "pular") | A | sim | **F8.03a** (a caixa da arte útil calculada pelo alfa no `--catalogar`; linha dos olhos padrão sem calibração); marcar a calibração no editor → **F9** (ferramenta de editor) |
| Camadas nomeadas do palco e `camada=` por instância (efeitos/objetos de cenário atrás dos personagens) | M | sim | **F8.03a** |
| Tremor do palco (inclusive com tela cheia aberta), tremor de um só personagem, intensidade marcada | M | sim | **S0** (`intensity`) + **F8.03a** (`@tremor` do palco e de um personagem: um nome, um dono) + **F8.07** (reduzir) |
| Mover personagem com Morph, planos e contracampo, postura (sentado/no chão), ponto de vista, vagas "de longe" | M | sim | **F8.03d** (vagas de longe = vagas declaradas, **F8.03a**) |
| Animar propriedade de uma instância; trocar imagem/texto no lugar (figurante que reage, lista que cresce) | M | sim | **F8.03d** |
| Parâmetros de transição e entradas/saídas do PowerPoint no roteiro (direção, pelo preto, Morph por palavra, filtros, letra a letra) | M | sim | **F8.03d** |
| Câmera sobre ilustração, efeitos sobre a tela cheia, recortar região da ilustração, lampejo de memória com tratamento | M | sim | **F8.03d** |
| Âncoras por sprite (cabeça, mãos) e efeitos presos a elas | M | sim | **F8.03d** |
| **Pontos clicáveis numa cena da história e regiões nomeadas no cenário** | A | sim | **F8.03d** (o formato já tem `hotspot`/`choices`) |
| Multidão contada com perspectiva, enxame de instâncias, decoração reutilizável por lugar e momento | M | sim | **F8.03d** (determinístico, com semente); emissor de partículas animado → **F9** (runtime novo) |
| Luz do palco (anoitecer sem trocar a pintura) e foco (escurecer as camadas de fundo) | M | sim | **F8.03d** (sobreposição de cor); dessaturar/desfocar → **F9** (runtime novo) |
| Fundo de cor sólida, cartão de título com marcador de tempo, carimbo | M | sim | **F8.03a** (cor) + **F8.03d** (cartão, carimbo) |
| Objeto de imagem na proporção do arquivo; aviso de deformação | M | não | **F8.03a** + **F8.16** (`asset.distorted`) |
| Zona da caixa de fala (efeitos escondidos sob a caixa); "passo de impacto" | M | sim | **F8.16** (`object.underDialogue`) + **F8.03d** (`@impacto`, se o resolvedor aceitar; senão **F9**); a área desenhada no editor → **F9** |
| Texto/objetos presos a um pai (grupos), documento em close-up, quadro de objetivo | M | sim | **F8.03d** (grupo, `@quadro`); componente "documento" nativo → **F9** |
| Opções de menu com ícone e posição no palco | B | sim | **F8.03d** |
| Abrir a cena com o palco/quadro da anterior | B | não | **F8.03a** (`@continua`); corte por associação → **F9** |
| Máscara para "sair do chão", virar objeto, tela dividida | B | sim | **F9** (runtime/render novos) |
| Vibração do aparelho junto do tremor | B | sim | **F8.07** (barata, junto do "Reduzir tremores") |
| Unidade da escala, trajetória e rotação documentadas | B | sim | **F8.03d** (`ROTEIRO_VITRINE.md`) |
| Retrato da placa por fala (nenhum, outro), quem fala fora do quadro | M | não | **S0** (`DialogueLine.portrait`) + **F8.03a** |
| Estilo de fala por caixa (sussurro, grito) | B | sim | **F8.03a** (layout por fala, já possível); estilo nativo → **F9** |
| Elenco de apoio (família → indivíduos → expressões; pessoa ↔ modelo de grupo) | M | não | **F8.03a** (um resolvedor) + **F8.03b** (mesma pessoa duas vezes); "chamar para a frente" → **F9** |

### C. Lógica e estado

| Tema | Imp. | Vitr. | Decisão |
|---|---|---|---|
| **"Visto nesta passagem", contador de visitas, última opção escolhida, variáveis locais da seção** (ecos e minijogos que não mentem) | A | não | **NOVA F8.14** |
| Condição de visibilidade reavaliada a cada exibição (salto, carregar) | M | sim | **F8.14** (normativo + testes) |
| Texto ligado a variáveis (contagem com template "N de M", itens de uma lista) | A | sim | **S0** (`join`) + **F8.03d** (`@quadro` sobre `control label`); realce de item novo → **F9** |
| Medidor ligado a constantes do projeto | M | sim | **F8.03d** (`control meter` da F6); aviso de valor impossível → **F9** |
| Itens dados no roteiro, item que desbloqueia lugar/verbete | M | sim | **F8.03a** (Inventário da F6) |
| Lembrança da campanha num extra (perfil × partida) | B | sim | **F8.03a** (documentado; `@flag` = flag de perfil) |
| Menu de interação sem decisão, tentativas, opção nova | M | sim | **F8.03a** (`tipo=interacao` no relatório) + **F8.14** (`times`); realce → **F9** |
| Registro ordenado com repetição (log com `len`, `last`, `count`) | M | não | **F9** (tipo novo nas expressões; listas cobrem a maior parte) |

### D. Continuidade e revisão

| Tema | Imp. | Vitr. | Decisão |
|---|---|---|---|
| Regras de continuidade como dados (janelas, estados, proibições por modo, insertos, imagens que não podem ser espelhadas; por instante, inclusive o retrato da placa) | A | sim | **F8.03b** (espelhar é opção do roteiro, F8.03a; a proibição é dado) |
| Modo da cena (memória, sonho) como dado, por trecho, com tratamento visual | M | sim | **F8.03a** (`@modo`) + **F8.03b** (condições) + **F8.03d** (lampejo) |
| Etiquetas por asset (conteúdo, luz/céu, postura, figurino, objeto seguro) | M | não | **F8.03b** (no catálogo do roteiro); edição no editor → **F9** |
| **Continuidade do TEXTO** (termos com janela por estado) | A | sim | **F8.03b** (`termos`) |
| Tempo da história (momento por cena, luz da arte × hora, cenas simultâneas) | M | não | **F8.03b** (`momento`); cronologia ao jogador → **F9** |
| Linha do figurino por personagem e troca sem explicação | M | não | **F8.03b** |
| Objeto/efeito cobrindo o rosto | M | não | **F8.03b** |
| Ordem entre quadros de uma família; telas que só existem em ramos | B | sim | **F8.03b** (`sequencias`) + **F8.16** (`asset.branchOnly`) |
| **Folha de revisão** (o quadro ativo ao lado de cada caixa) e snapshot de slide em PNG | A | não | **NOVA F8.13a** |
| **Transcrição por caminho**, cobertura de escolhas e ecos, ritmo por caminho, opções que caem no mesmo alvo | A | não | **NOVA F8.13b** |
| Aviso de checagem da engine nos padrões de condição (dois destinos "visitados"), intensidade por seção | M | não | **NOVA F8.16** |
| Painel "escolhas e ecos" no editor, com ida e volta | M | sim | **F9** (editor; os dados saem da F8.13b) |
| Navegador de assets, folhas de contato, linha do tempo por seção | M | sim | **F9** (editor) |
| Achados de revisão e notas de produção presos ao passo | M | não | **F9** (editor, comentários com estado) |
| Promessas e retornos; quem sabe o quê; codex com estágios e verbete único; relações de figurantes | B | sim | **F9** (ferramentas sobre dados que ainda não existem no projeto) |
| Repetição de palavras no caminho e entre seções; cobertura de glifos | B | não | **F9** (relatórios de texto) |
| Legibilidade mínima de texto no celular | M | não | **não vale como tarefa** — já existe (`text.smallOnPhone` do Verificar); o gerador avisa também (F8.03d) |
| Documentos de produção com links verificáveis | B | não | **não vale** — são documentos do projeto do autor, fora da engine |

### E. Acabamento do player

| Tema | Imp. | Vitr. | Decisão |
|---|---|---|---|
| Ritmo do Auto: parada total, parada suave, silêncio respeitado, ▶ discreto em passo sem caixa | M | não | **S0** + **F8.07** |
| Opções do jogo legíveis nas condições; **reduzir conteúdo sensível com alternativa**; aviso de conteúdo por capítulo | A | sim | **F8.07** (opções) + **NOVA F8.15** |
| Reabrir uma sequência jogável pelo menu como passagem nova | M | sim | **F8.09** (com a F8.14) |
| Telas nativas (galeria, codex, decisões, conquistas, avisos de desbloqueio agrupados e adiados em trecho sensível) | M | sim | **F9** (a F8 monta por slides desenhados) |
| Objeto de texto "legível" (histórico, leitor de tela, tempo do Auto) | M | sim | **F9** (toca o histórico da F8.06 e o Auto da F8.07 — entra depois que fecharem) |
| Componentes de minijogo (reação com tempo, pilhas, apresentar prova, ligar pistas, regras compartilhadas) | M | sim | **F9** (componentes; a F8 entrega as peças) |

## Anexo B — Verificação de privacidade deste plano

Rodada pelo arquiteto da F8 em 25/10/2026 sobre `docs/PLANO_F8.md`, `docs/F8_DESENHO.md` e os trechos novos de
`docs/ROADMAP.md` e `docs/CONTRATO_MUDANCAS.md` — na escrita do plano e de novo na correção depois das revisões:

- `node tools/privacy/src/cli.ts tree` (o dicionário dos jogos importados de `local/`): resultado no registro da F8 em
  `docs/CONTRATO_MUDANCAS.md` ("F8 — plano da fase" e "F8 — correção do plano").
- **Busca manual** (a varredura ainda não conhece o jogo grande — a F8.12 resolve): um script no diretório temporário
  da sessão, fora do repositório, leu SÓ PARA COMPARAR os nomes do elenco, os IDs e padrões de cena e de capítulo, os
  aliases do catálogo, os nomes de lugares e as contagens e dimensões medidas da arte do projeto do jogo, e procurou
  cada um nos 4 documentos; o script imprime só contagens (nenhum termo foi gravado). Resultado: no mesmo registro.
- **Checagem de motivos** (regra 2): cada exemplo dos dois documentos foi conferido contra a entrada do diário que o
  motivou. A 1ª versão registrou 0 na busca manual, mas a revisão de privacidade achou 3 exemplos que reproduziam
  MOTIVOS do jogo (uma mecânica com o número dela, um figurino de continuidade, um quadro com o total e um evento de
  item) e uma coincidência de nome de lugar — a busca por termos não os pega, porque são palavras comuns com um número.
  A correção trocou objeto, nome e número de todos (e de mais alguns que a checagem própria do arquiteto achou),
  conferindo cada substituto com contagem 0 nos arquivos do jogo.

A regra para quem vier depois: até a F8.12 fechar, cada tarefa repete a busca manual nos SEUS arquivos e anota o
resultado (contagem) no `CONTRACT.md`; depois dela, a varredura `tree` com a lista privada de fontes extras substitui a
busca manual. A **checagem de motivos continua manual** em toda tarefa (nenhum dicionário a substitui) e o resultado
vai junto, no `CONTRACT.md`.
