# ROTEIRO v0 — o jogo escrito em texto (`.vnr`) → projeto VNbobo

> Especificação da sintaxe e da semântica do gerador `@vnbobo/screenplay` + `vnbobo roteiro` (F8.03a; desenho
> normativo em `docs/F8_DESENHO.md` §3). **CONGELADA como "ROTEIRO v0" em 25/10/2026** (marco A da F8.03a), antes do
> compilador. Os exemplos são inventados (ANA, CAIO, cenas `abertura`/`parque`) e viram os testes de conformidade
> (`packages/screenplay/test/fixtures/conformidade/`).
>
> **Regra de mudança.** Um acréscimo que não muda o significado de nenhum arquivo válido (diretiva nova, atributo
> novo, valor novo de vocabulário) entra como **v0.x**, registrado no fim deste documento. Qualquer mudança ou remoção
> vira **v1** e vem com um **conversor automático** dos `.vnr` existentes — nunca uma quebra calada.
>
> A encenação de vitrine (`@move`, `@camera`, `@alvo`…) é da F8.03d e se especifica em `docs/ROTEIRO_VITRINE.md`; as
> regras de continuidade (`regras.json`), na F8.03b, em `docs/ROTEIRO_REGRAS.md`. As duas entram pelo **contrato de
> extensão** (§12): nada delas está aqui.

## 1. Arquivos do roteiro

O roteiro é uma PASTA do usuário (fora do repositório da engine). Só o `.vnr` é obrigatório: sem os outros, valem os
**padrões** (§10).

| Arquivo | Conteúdo |
|---|---|
| `*.vnr` | uma cena por arquivo, UTF-8 (BOM aceito e ignorado), fim de linha LF ou CRLF |
| `roteiro.json` | projeto, capítulos e a lista ordenada das cenas, granularidade, variáveis, opções, marcações (§9.1) |
| `elenco.json` | personagens: nome exibido, cor, lado, imagens por expressão; famílias de apoio (§9.2) |
| `catalogo.json` | alias → arquivo, SHA-256, tamanho, alfa, calibração, regiões, etiquetas (§9.3); gerado e atualizado por `vnbobo roteiro --catalogar` |
| `palco*.json` | vagas, camadas, layouts, animações, estilos (§9.4); vários arquivos são juntados (chave repetida = erro) |
| `regras.json` | regras de continuidade como dados (F8.03b, `docs/ROTEIRO_REGRAS.md`) |
| `<cena>.ids.json` | travamento dos IDs da cena (§8), gravado SÓ com `--integrar`; versione junto do `.vnr` |
| `.roteiro.lock` | trava da integração (§8.4); some sozinha |

Na pasta do PROJETO gerado, o gerador grava também `.vnbobo-roteiro.json` (a marca do gerador, §11.2) e
`editor.json` (`state: "migrating"`, §11.3).

## 2. Linhas

A linha é classificada pelo primeiro caractere depois do recuo (espaço ou tabulação no começo da linha são livres;
recuo serve só para ler):

| Começa com | Linha | Forma |
|---|---|---|
| (vazia) | nada | — |
| `//` | comentário | até o fim da linha (o texto do jogo nunca é lido como marcador de pendência) |
| `@` | diretiva | `@nome argumentos…` (§3, §4) |
| `>` | narração (caixa sem falante) | `> texto [^âncora]` |
| `*` | opção de escolha (só logo depois de `@escolha` ou de outra opção) | `* texto -> alvo [atributos] [se condição] [{atribuições}] [^âncora]` |
| `#` | rótulo | `#nome [palco=limpo]` — `nome` = `[a-z0-9_][a-z0-9_-]*` |
| `->` | salto | `-> alvo` |
| `COD:` | fala | `COD: texto` · `COD (expressão): texto` · `COD [sem-retrato]: texto` · `COD (expressão) [sem-retrato]: texto` |

`COD` = `[A-Z][A-Z0-9_]*` (o código do personagem). Qualquer outra linha é **erro**, com `arquivo:linha:coluna`.

**Comentário no fim da linha** vale em diretiva, rótulo, salto e opção (depois de um espaço, fora de aspas). Dentro
do texto de fala e de narração, `//` é texto.

### 2.1 Texto das caixas

- **Uma linha = uma caixa** (um slide com fala). Não há continuação de linha nem quebra manual.
- Ênfase: `**negrito**` e `*itálico*`. Escapes: `\*`, `\^`, `\\`. HTML não é aceito (é texto). Marcador sem par vira
  texto, com aviso.
- **Âncora de ID** no fim de uma fala, narração ou opção: um espaço + `^chave` (`[a-z0-9][a-z0-9_-]{0,31}`), única
  na cena. Fixa a chave estável (§8): reordenar a caixa não perde o "já lido" nem os saves.
- `roteiro.json > convencoes.limiteCaixa` (opcional): caixa mais longa que o limite = aviso.

## 3. Argumentos das diretivas

- Posicionais e `chave=valor`, separados por espaço. Valor com espaço vai entre aspas duplas (`"…"`, escape `\"`).
  Chave repetida na mesma diretiva = erro.
- `transicao=<tipo>` aceita a duração logo depois, como posicional: `transicao=esmaecer 600` (ms).
- Nas diretivas que aceitam condição, `se <expressão>` é a **última** parte e vai até o fim da linha.
- **Posições** em `%` do palco: `em=x%,y%` é o **centro** do objeto; `em=x%,y%,l%,a%` é centro, largura e altura.
  Tamanho em pixels de imagem: a largura do palco vale **1920 px** (uma imagem de 960 px ocupa meio palco); `escala=`
  multiplica.

### 3.1 Transições (`transicao=`)

| Valor | Transição | Valor | Transição |
|---|---|---|---|
| `corte` | `cut` | `varrer` | `wipe` |
| `esmaecer` | `fade` | `cobrir` | `cover` |
| `esmaecer-preto` | `fade` pelo preto | `puxar` | `pull` |
| `dissolver` | `dissolve` | `dividir` | `split` |
| `empurrar` | `push` | `zoom` | `zoom` |
| `circulo` | `circle` | `clarao` | `flash` (vira esmaecer com "Reduzir flashes") |
| `morph` | `morph` | | |

Sem duração: 500 ms (`morph`: 1.000 ms). Duas transições pedidas para o MESMO slide: vale a última, com aviso (§6).

## 4. Diretivas do núcleo

| Diretiva | Efeito | Onde |
|---|---|---|
| `@cena ID [titulo="…"]` | abre a cena; `ID` = `[A-Za-z0-9][A-Za-z0-9_-]*` (a seção é o ID em minúsculas); `titulo` é interno (relatórios) | 1ª linha útil, uma vez |
| `@meta chave=valor …` | metadados → relatórios (`fonte`, `adaptacao`, `origem`, `escolha`, `extra`, `estado`, `nota`; outras chaves vão ao relatório sem efeito). No meio da cena, `origem=` e `escolha=` valem para as caixas seguintes | qualquer lugar |
| `@modo <modo>` | modo do trecho: `presente` (padrão), `memoria`, `sonho`… — disponível nas regras (`CompileResult.frames`) | qualquer lugar; vale do slide seguinte em diante |
| `@estado var=valor …` | estado narrativo (base das regras e da revisita); no cabeçalho é o estado de partida, no meio é uma transição naquele instante. Variável DECLARADA com esse nome recebe o valor (texto) também no jogo | qualquer lugar |
| `@continua` | a cena abre com o palco do fim da cena anterior da lista do capítulo | cabeçalho |
| `@depois <cena>` | posição de uma cena PROPOSTA (`--proposta`, §11.4); fora da proposta, ignorada com nota | cabeçalho |
| `@ponto "nome"` | nome do lugar no slot de save: o 1º `@ponto` da cena vira o título da seção (é o rótulo do save, FORMATO §10); os seguintes = nota | qualquer lugar |
| `@fundo <alias> [transicao=… ms]` · `@fundo cor=#RRGGBB` | troca o fundo do palco (imagem ou cor sólida) | qualquer lugar |
| `@tela <alias> [transicao=… ms]` · `@tela fim [transicao=…]` | imagem em tela cheia por cima do palco (camada `tela`); marca vista (`marcarVistos`) / tira | qualquer lugar |
| `@entra COD [expr=<expr>] em=<vaga> [camada=…] [anim=…] [espelhar]` | põe o personagem na vaga (de novo = muda de vaga); a 1ª entrada diz `expr=` (salvo personagem de uma imagem só) | qualquer lugar |
| `@expr COD <expr>` | troca a imagem do personagem NO PALCO daqui em diante | personagem no palco |
| `@sai <COD ou instância> [anim=…]` | tira personagem, efeito ou objeto (pelo `como=`, senão pelo alias) | no palco |
| `@fx <alias> [como=nome] em=x%,y% [escala=f] [rot=graus] [opacidade=f] [anim=…] [intensidade=flash\|tremor\|movimento] [camada=…]` | instância de uma imagem de efeito (camada `efeitos`) | qualquer lugar |
| `@objeto imagem <alias> em=… [como=…] [de=COD] [camada=…] [escala=…] [rot=…] [opacidade=…] [anim=…] [se cond]` | objeto de imagem (inserto, multidão, moldura) — camada `insertos`; `de=` = dono do inserto (regras) | qualquer lugar |
| `@objeto texto "…" em=x%,y%,l%,a% [estilo=…] [como=…] [camada=…] [se cond]` | texto editável (documento, cartaz, pista) | qualquer lugar |
| `@botao "rótulo" em=… acao=<ação> [confirmar] [confirmar=<tipo>] [estilo=…] [como=…] [se cond]` | botão de tela desenhada (menus, galerias) — camada `interface`; `confirmar` (v0.6, PE31): o jogo pergunta antes de sair (só com `menu:titulo`, `menu:capitulos`, `novo_jogo`); `confirmar=novo_jogo\|titulo\|capitulos` (v0.7, PE38): a pergunta no toque, com qualquer ação | qualquer lugar |
| `@tremor leve\|medio\|forte` · `@tremor COD leve\|medio\|forte` | tremor do palco inteiro (fundo, personagens, objetos e a tela cheia aberta; nunca a caixa de fala) / de um só personagem | qualquer lugar |
| `@musica <faixa>` · `@musica parar` · `@som <alias>` | música de fundo dos slides seguintes / silêncio / efeito sonoro no slide seguinte | qualquer lugar |
| `@ambiente <faixa>` | **reservada** (o canal ambiente é da F9): aviso, sem efeito | — |
| `@layout <nome> [ancora=COD\|instância]` · `@layout padrao` | layout das caixas seguintes (`fala`, `narracao`, `pensamento`, `nvl`, `balao`, `chat`, `legenda` ou um do `palco*.json`); `ancora=` = para quem o balão aponta: o personagem no palco com esse código ou (v0.4, PE15) a instância — o `como=`, senão o alias — de um `@objeto imagem`/`@objeto texto`/`@fx` no palco (um figurante, uma multidão): a ponta vai ao alto da caixa dela; o personagem vence se os dois existem; nenhum dos dois = aviso `roteiro.balao`, fala sem âncora; `padrao` = cada caixa no layout do seu tipo | qualquer lugar |
| `@limpa` | página nova (NVL/chat) na próxima caixa | qualquer lugar |
| `@nome COD "Nome"` · `@nome COD padrao` | nome exibido do falante nas caixas seguintes (`DialogueLine.name`, ex. `"???"`) | qualquer lugar |
| `@escolha [pergunta="…"] [volta="…"] [rotulo="…"] [tipo=interacao] [fecha-vazio -> alvo]` + linhas `*` | menu de escolha (§5) | qualquer lugar |
| `@junta [manter]` | fecha o ramo da escolha: continua na junção (§5) | dentro de ramo |
| `@se <cond>` · `@senao` · `@fim [manter]` | bloco condicional (aninhável, §5.3); `manter` (v0.1): o palco dos ramos fica depois do bloco (§6, regra 5) | qualquer lugar |
| `@var nome = expr` · `@var nome += expr` · `@var nome -= expr` · `@var local nome = expr` | atribuição (§7); `local` = variável da seção (F8.14) | qualquer lugar |
| `@flag nome [= expr]` | flag de PERFIL (padrão `true`; atravessa partidas); nome `[a-z0-9][a-z0-9_.]*` | qualquer lugar |
| `@item dar <item>` · `@item tirar <item>` | põe/tira um item da lista do inventário (`roteiro.json > inventario`, padrão `itens`) | qualquer lugar |
| `@desbloqueia tipo:id …` | grava as flags de desbloqueio (padrões em `roteiro.json > desbloqueios`; sem padrão, `tipo.id`) | qualquer lugar |
| `@parada` | a próxima caixa para o Auto e o Pular (`Slide.autoStop`) | antes da caixa |
| `@segura <ms>` | o Auto segura a próxima caixa por `ms` e segue; o Pular passa (`Slide.autoHoldMs`) | antes da caixa |
| `@espera <ms>` | passo sem caixa que avança sozinho | qualquer lugar |
| `@clique` | passo sem caixa que espera o toque (silêncio) | qualquer lugar |
| `@clique botoes` | v0.6 (PE26): passo sem caixa que só sai pelos `@botao` (sem "tocar em qualquer lugar"; `advance: { onClick: false }`) — tela desenhada (índice, galeria, pausa). Sem nenhum `@botao` com `acao=` no passo: aviso `roteiro.semSaida`. `botoes` vai sem aspas; outro argumento = aviso `roteiro.clique` (o passo fica como `@clique`) | qualquer lugar |

**Ações de botão** (`acao=`): `voltar` (o último slide visto), `ir:<alvo>`, `menu:pausa|salvar|carregar|opcoes|
historico|titulo|sair|capitulos`, `revisitar:<cena>`, `carregar:ultimo`, `novo_jogo`. **v0.6** (depois da F8):

| `acao=` | Efeito |
|---|---|
| `retomar` | (PE28) fecha a pausa e volta ao MESMO slide do jogo (`resume`). Aviso `roteiro.voltarNaPausa`: `acao=voltar` num `@botao` de uma cena usada como pausa (do capítulo ou do topo, §9.1) volta um slide do JOGO — use `retomar` |
| `chamar:<alvo>` | (PE34) abre a tela como CHAMADA (`call`; volta-se com `retornar`): o mesmo fluxo do `ir:<alvo>` (ações e `@se` entre o rótulo e a 1ª caixa continuam valendo), com o salto final de cada caminho trocado por `call`; caminho que não chega a um slide = erro `roteiro.botao`; alvo desconhecido = `roteiro.alvo`, como no `ir:` |
| `retornar` | (PE34) volta a quem chamou (`return`; com a pilha vazia, nada acontece) |
| `retornar:titulo` · `retornar:<alvo>` | (PE34) idem e, com a pilha VAZIA (a tela aberta sem `chamar:`), vai à tela de título / ao alvo (`return.else`) |
| `revisitar:<cena>:cena` · `revisitar:<cena>:capitulo` | (PE30) revisita só a cena (a seção) / só o capítulo e, ao sair dela, devolve o jogador a quem abriu (`startChapter { until }`). Com `granularidade: "capitulo"`, `:cena` vale como `:capitulo`, com aviso `roteiro.revisita`; outro alcance = erro `roteiro.botao`. `revisitar:<cena>` sozinho: como antes (o padrão do projeto, `jogador.replayUntil`, §9.1) |
| `menu:salvar_rapido` · `menu:carregar_rapido` | (PE31) grava / carrega o slot rápido (`save`/`load` `slot: "quick"`) |

Atributo posicional **`confirmar`** (v0.6, PE31) no `@botao` com `menu:titulo`, `menu:capitulos` ou `novo_jogo`:
o jogo pergunta antes de sair ("O progresso não salvo será perdido."; `confirm: true`, o diálogo nativo do player). Com
outra ação: aviso `roteiro.botao` "confirmar sem efeito" e a ação sem a pergunta.

Atributo **`confirmar=<tipo>`** (v0.7, PE38) em QUALQUER `@botao`: `novo_jogo`, `titulo` ou `capitulos` (o texto da
pergunta nativa: "Começar um jogo novo?", "Voltar ao título?", "Ir para Capítulos?") → `Interactions.confirm`
(`newGame`/`title`/`chapters`). O jogo pergunta NO TOQUE, antes de qualquer ação do botão; Não = o toque não faz nada.
Serve ao botão que começa o jogo por OUTRA cena (ex.: `acao=ir:aviso#inicio confirmar=novo_jogo`, um aviso que termina
em `novo_jogo` — pedir no fim inverteria a ordem). Com `confirmar=`, a ação fica sem a sua pergunta (uma só). Valor
desconhecido = erro `roteiro.botao` com o "quis dizer"; o `confirmar` posicional junto = aviso `roteiro.botao` e vale o
`confirmar=`. O `confirmar` posicional sozinho continua como na v0.6.

**Expressão de personagem** (`expr=`, `@expr`, `COD (…)`): `[<arco>/]<nome>`, em que `nome` é a expressão do arco, a
pose do arco ou o alias inteiro da imagem. Com arco, ele passa a ser o arco corrente do personagem na cena; sem arco,
vale o corrente, depois o padrão do elenco (o `arcoPadrao`, o único arco, ou o arco `BASE`). `COD (expr): fala` troca o
retrato da fala E, se o personagem está no palco, a imagem dele no palco daqui em diante.

**Diretiva desconhecida** = erro com a lista das conhecidas (as do núcleo e as registradas pela extensão, §12).
**Atributo desconhecido** numa diretiva do núcleo = erro com a lista dos conhecidos.

### 4.1 Diretivas que dependem do formato da F8

Estas compilam para campos que o formato ganha no S0 marco 1 (F8_DESENHO §1). O gerador confere o formato na hora:
com o campo disponível, emite; sem ele, **aviso "ainda sem efeito"** e o resto da compilação segue igual.

| Roteiro | Campo |
|---|---|
| `@parada` · `@segura ms` | `Slide.autoStop` · `Slide.autoHoldMs` |
| `COD [sem-retrato]: …` | `DialogueLine.portrait = null` |
| `intensidade=…` em `@fx`, `@tremor` | `Effect.intensity` (`flash`, `shake`, `motion`) |
| `@var local …` | `VariableDef.scope = 'section'` (sem ele: variável do capítulo, com aviso) |
| `aqui(…)`, `vezes(…)`, `escolhido(…)` nas expressões | `here`/`times`/`chosen` (F8.14; sem elas, `null`/`false`/`0`, com aviso) |
| `acao=menu:historico` · `acao=menu:sair` · `acao=revisitar:…` | `menu: 'backlog'` · `menu: 'quit'` · `startChapter { mode: 'replay' }` (sem eles, o botão fica sem ação, com aviso) |
| `capitulos[].tituloBloqueado`, `opcoes` | `Chapter.lockedTitle`, `PlayerSettings.options` |

Os campos que a v0.6 emite (`return.else`, `startChapter.until`, `confirm`, `ChoiceMenu.align`,
`TextBody.readingScale`, `LayoutSlot.fit`, `AssetEntry.focus`, `PlayerSettings.replayUntil`; os de `titulo`/`jogador`
já eram da F8) não têm esta conferência: o formato do VNbobo que acompanha o gerador já os tem, e um formato anterior
os recusaria na validação do projeto gerado (nunca em silêncio).

## 5. Escolhas, rótulos, saltos e condicionais

```text
CAIO: Vamos por onde?                       ← a pergunta: o menu aparece sobre a última caixa
@escolha rotulo="Muda o passeio da tarde."
  * Pelo parque. -> #parque {passeio = "parque"}
  * Pela praia. -> #praia {passeio = "praia"; simpatia += 1}
  * Ficar em casa. -> casa se visto(#parque) ^casa      ← salto para outra cena; âncora da opção
#parque
ANA: O parque está cheio hoje.
@junta
#praia
ANA (sorriso): A praia, então.
@junta
> A tarde passou depressa.                   ← junção: aqui continuam os ramos que terminaram com @junta
```

### 5.1 Escolha

- **Opção:** `* <texto> -> <alvo> [atributos] [se <condição>] [{<atribuição>; <atribuição>…}] [^âncora]`. Alvo:
  `#rotulo`, `CENA` ou `CENA#rotulo`. Opção com condição falsa não aparece. Auto e Pular param no menu. Os atributos
  da opção são da extensão (`icone=`, `em=` da vitrine): sem dono = erro.
- **Bloco de escolha** = as opções + os **ramos** seguidos: cada ramo começa num rótulo que é alvo de uma opção deste
  menu e termina em `@junta` (vai para a junção) ou num salto `->`. Um ramo não pode cair dentro do seguinte (erro). A
  **junção** é a primeira linha depois do último ramo. O ramo que chega ao fim do arquivo termina a cena.
- Escolhas **aninhadas** num ramo valem; `@junta` fecha sempre o ramo mais interno aberto (dentro de um `@se` do ramo,
  `@junta` é um salto para a junção).
- **A pergunta:** o menu aparece sobre a última caixa antes da `@escolha`. Ganha um **slide próprio** (sem caixa, ou
  com a caixa de `pergunta="…"`) quando entre essa caixa e a `@escolha` há um rótulo, uma diretiva de palco, uma
  atribuição, uma estrutura, ou quando não há caixa antes na cena.
- **Depois de um `@se/@senao/@fim`** (v0.2, correção declarada — PE10): "a caixa anterior" é a caixa final de CADA
  ramo que chega ao `@escolha`, recursivamente nos condicionais aninhados. O menu vai em **todas** elas (os mesmos
  itens; cada cópia com IDs de opção próprios); o ramo que termina num salto `->` não chega ao menu e não o recebe.
  Se algum caminho chega ao `@escolha` SEM caixa — ramo sem caixa (só atribuição ou palco), `@se` sem `@senao`
  (o caminho da condição falsa vem de antes do bloco), um rótulo, uma junção de escolha (`@junta`) ou uma diretiva de
  palco depois do `@fim` — o menu ganha o **slide próprio** acima, alcançado por todo caminho. Nunca mais o menu só no
  último ramo: na v0.1 ele ficava preso só à caixa do último ramo e o toque nas outras seguia em silêncio para o
  destino da 1ª opção (num menu que volta para si mesmo, um laço sem saída). Um roteiro que repete o `@escolha` no
  fim de cada ramo (o contorno da v0.1) compila igual (as mesmas caixas, os mesmos IDs de slide).

  ```text
  #menu
  @se visto(#a)
  > ANA já conhece o coreto.      // menu aqui
  @senao
  > ANA chega ao coreto.          // e aqui
  @fim
  @escolha
    * Olhar o coreto. -> #a
    * Ir embora. -> #fim
  ```
- `pergunta="…"` = a caixa (narração) do slide do menu. `volta="…"` = o texto da pergunta quando se volta ao menu na
  mesma passagem (precisa da F8.14: até lá, aviso e vale a `pergunta`). `rotulo="…"` e `tipo=interacao` vão ao
  relatório (`menus.json`). `fecha-vazio -> alvo`: com TODAS as opções escondidas pelas condições, o menu segue para
  o alvo sozinho.

### 5.2 Rótulo e salto

- `#nome` marca um ponto de chegada. `#nome palco=limpo` corta a herança do palco: o slide seguinte começa com o palco
  VAZIO (§6, regra 6).
- **Salto:** `-> #rotulo`, `-> CENA`, `-> CENA#rotulo`. Sem salto, a cena acaba e segue a próxima cena da lista do
  capítulo (a última cena do capítulo termina o capítulo).

### 5.3 Condicional

`@se <cond>` … `[@senao` …`]` `@fim`, aninhável. As linhas de dentro só existem quando a condição vale — avaliada
UMA vez, no ponto em que o jogo chega ao bloco (uma atribuição dentro do bloco não muda o ramo escolhido).
`@fim manter` (v0.1) deixa depois do bloco o palco com que os ramos chegam ao `@fim` (§6, regra 5); outro argumento
no `@fim` é ignorado com **aviso** `sintaxe.argumento` (a v0 o ignorava em silêncio; recusá-lo seria quebrar um
arquivo que a v0 aceitava — vira erro só numa v1, com o conversor).

**Começo condicional** (v0.3): a cena que COMEÇA um capítulo (ou é o `inicio` do `roteiro.json`, §9.1) e tem `@se`
(ou `->`) antes da 1ª caixa ganha um slide de **entrada** invisível — sem objetos, sem toque, nome `<cena> (entrada)`,
ID travado em `passos["@entrada"]` — cujo "Ao entrar" faz as ações de antes do bloco e decide o ramo; ele é o `start`
do capítulo. Assim "Novo jogo", "Capítulos › Começar" e o `startChapter` passam pela condição. Quem SALTA para a cena
continua decidindo no próprio salto (não passa pela entrada); cena do meio do capítulo não ganha entrada. A entrada não
vira automático (o runtime só grava o automático quando a entrada assenta — FORMATO §10.1). Pôr uma caixa antes do
`@se` depois tira a entrada: o ID dela vira redirect para o novo começo (um save nela não se perde).

```text
@cena abertura
@se visto(gruta)
> ANA volta ao mirante.
@senao
> ANA chega ao mirante.
@fim
```

**Ações antes de uma caixa** (v0.6, correção declarada — PE25): as ações (`@flag`, `@var`, `@item`…) logo antes de
uma caixa viram a entrada (`onEnter`) dela SÓ até o começo de um bloco que outro caminho alcança — o fim de um `@se`,
um `@senao`, um rótulo: as ações de dentro de um `@se` ficam sob a condição dele (no toque da caixa anterior, ou no
salto que chega ali). Quando a própria caixa é alvo (um `@se … @fim` colado nela), ela não tem entrada: cada caminho
faz as suas ações antes de chegar. Até a v0.5 as ações de um `@se` SEM `@senao` (ou do último ramo de um
`@se/@senao`) logo antes de uma caixa iam para a entrada dela e rodavam SEM a condição.

```text
> antes
#r
@se flag("a")
@flag b          // v0.6: só com flag("a") (no toque de "antes"); na v0.5 ia SEM condição para a entrada de "texto"
@fim
@flag c          // entrada de "texto" (alcançada por todos)
> texto
```

## 6. Semântica do palco (normativa — teste uma por regra)

1. **Um quadro por slide.** As diretivas entre duas caixas valem JUNTAS no slide da caixa seguinte, na ordem escrita;
   a ordem dentro do mesmo passo não muda o resultado das regras (as regras avaliam o quadro final). Duas transições
   no mesmo slide: vale a última, com aviso.
2. **Passo sem caixa.** `@espera`/`@clique` viram um slide sem fala com o palco do momento (as vagas do layout somem).
   Diretivas que MOSTRAM ou MUDAM algo (`@fundo`, `@tela`, `@entra`, `@expr`, `@fx`, `@objeto`, `@botao`, `@tremor`)
   sem caixa depois delas até o fim do ramo, da cena ou de um salto viram um passo que espera o toque (o "respiro");
   as que só tiram (`@sai`, `@tela fim`) nesse ponto não geram slide (nota). Só `@expr` entre a última caixa de um
   ramo de escolha e o `@junta` (sem `manter`) também não gera slide (v0.4, PE21): o palco do ramo não atravessa a
   junção (regra 5), e o respiro seria um toque no vazio — **aviso** `roteiro.semEfeito`; ponha a `@expr` antes da
   última caixa do ramo, ou use `@junta manter`.
3. **Escolha.** O slide da pergunta tem o palco de antes do menu; cada ramo começa com esse palco; as diretivas
   pendentes ANTES do menu valem no slide da pergunta (que então ganha slide próprio, §5.1).
4. **Condicional.** Cada ramo de `@se/@senao` começa com o palco de antes do bloco. Um ramo que só muda o palco (sem
   caixa nem passo dentro) não tem onde mostrar a mudança: **aviso**, e a mudança não vale fora do ramo (o palco não
   depende do caminho).
5. **Junção.** Depois de `@junta`/`@fim` o palco volta ao de antes do bloco — com `@junta manter`, fica o do ramo, e o
   compilador CONFERE que todos os ramos que chegam à junção trazem o mesmo conjunto de identidades (senão erro com as
   diferenças). Do mesmo jeito, `@fim manter` (v0.1) deixa o palco dos ramos do `@se` — um `@se` sem `@senao` conta o
   palco de antes do bloco como o do "senão" — e confere as identidades (erro `roteiro.fimManter` com as diferenças, na
   linha do `@fim`); o resto (imagem, vaga, posição) vem do ramo "então", com aviso informativo quando difere.
6. **Rótulo alcançado por salto.** `#rotulo palco=limpo` corta a herança: o palco recomeça vazio e os slides seguintes
   herdam de um slide-base novo. Sem isso, o slide herda o palco do anterior na ordem do arquivo; o Verificar avisa
   quando o pai da herança não leva ao slide por nenhum caminho (F8.16, `vn.inheritsUnreached`).
7. **Herança × caminho.** O palco nunca depende do caminho do jogador (FORMATO §5.3): o compilador escolhe o
   `inherits.from` de cada slide pela regra acima e nunca usa estado do jogo para montar o palco.

**Como o palco vira slides.** Cada trecho de palco (a cena, e cada `#rotulo palco=limpo`) tem um **slide-base**: o
seu 1º slide, que guarda TODOS os objetos que aparecem no trecho (cada identidade uma vez, na ordem das camadas; os
que não estão no 1º quadro, ocultos). Os outros slides do trecho herdam dele (`inherits.from`, 1 salto) com
`overrides` (`hidden`, `image`, `x`/`y`/`w`/`h`, `flipH`) e, quando o fundo muda, `ownBackground`. Assim cada
personagem é UM objeto no trecho (o Morph casa pelo ID e o mundo vale no trecho inteiro). Por isso a **condição**
(`se …` de `@objeto`/`@fx`/`@botao` → `visibleWhen`) e a **camada** (`camada=`) de uma identidade valem no trecho
INTEIRO, as que ela tinha no **1º slide do trecho que a mostra** (v0.4): depois disso, redeclarar a MESMA instância (o mesmo `como=`) com outra condição
— ou sem a que ela tinha — é **erro** `roteiro.instancia` (PE17: use um `como=` por variante, cada um com o seu `se`);
`camada=` diferente numa redeclaração (uma nova `@entra` de quem já está no trecho, um `@objeto` de novo) é
ignorado com **aviso** `roteiro.camada` (PE19: declare a camada na 1ª entrada, ou abra um trecho novo com
`#rotulo palco=limpo`). Antes de a identidade aparecer num slide do trecho (inclusive o que veio do `@continua`),
redeclarar troca o item de verdade, sem erro nem aviso (como na v0.3) — salvo duas diretivas da MESMA instância com
condições diferentes antes do slide, que também são erro `roteiro.instancia` (o slide só teria a última). Páginas NVL e chat
encadeiam (cada caixa herda da anterior da página; página nova em `@limpa`, num rótulo, num ramo, e a cada 60 caixas).
O palco de uma cena começa vazio (salvo `@continua`).

## 7. Expressões e variáveis

- Condições e valores usam a **linguagem de expressões do VNbobo** (FORMATO §9), com estes açúcares do roteiro:

| Roteiro | Vira |
|---|---|
| `visto(#rotulo)` · `visto(CENA)` · `visto(CENA#rotulo)` | `visited("<slide>")` — o 1º slide depois do ponto citado |
| `flag(nome)` (nome sem aspas, pode ter ponto) | `flag("nome")` |
| `aqui(#…)` · `vezes(#…)` · `escolhido(#…)` | `here`/`times`/`chosen` (F8.14; §4.1) |
| `nome.com.ponto` (variável) | `nome__com__ponto` (regra fixa: ponto → dois sublinhados) |

- As funções do jogo do formato (FORMATO §9) valem como estão: `completed("cap")`, `hasSave()`… e (v0.7, PE41)
  **`replaying()`** — verdadeiro só durante uma REVISITA (`revisitar:`, a lista nativa de Capítulos; nada é gravado e o
  perfil não ganha capítulo concluído). Ex.: `@se replaying()`, `@botao … se !replaying()`.

- Comparar é `==`; `=` numa condição é erro.
- **Atribuição:** `nome = expr` (`setVar`); `nome += expr` e `nome -= expr` em **número** viram `setVar` com
  `op: "add"`; em **lista**, `+=` põe o item (`giveItem`: item repetido é ignorado) e `-=` tira (`removeItem`). Em
  texto e booleano, só `=`.
- **Declaração:** a variável declarada em `roteiro.json > variaveis` (um `VariableDef` do formato) vale como está. A
  NÃO declarada nasce na 1ª atribuição com valor literal (número, texto, booleano ou lista): tipo pelo valor, escopo
  `series`, inicial "vazio" do tipo (`0`, `""`, `false`, `[]`) — com nota no relatório. Sem valor literal = erro
  ("declare a variável no roteiro.json").
- Ações ficam no **ponto** em que estão: as que vêm logo antes de um slide (sem rótulo nem estrutura no meio) vão para
  o `onEnter` dele; as outras viajam com o caminho (nas ações do toque, da opção ou do salto). Assim um `+=` roda uma
  vez por passagem, venha o jogador de onde vier.

## 8. IDs estáveis

- **Slides:** `<capítulo>.s<ULID>`; **objetos:** `<slide>/<ULID>`. Nunca posição.
- **Chave estável** de cada caixa: a âncora `^k` ou a posição ALINHADA. Na regeneração, a sequência nova de caixas é
  alinhada à do travamento por diferença (LCS sobre falante + texto normalizado): caixa igual mantém o ID; caixa
  EDITADA no mesmo lugar (substituição 1:1 dentro de um trecho alterado do MESMO tamanho dos dois lados, com o mesmo
  falante) mantém o ID; caixa inserida ganha ID novo; num trecho alterado de tamanhos DIFERENTES (inserção ou remoção
  junto de uma edição) NENHUMA herda — a editada ganha ID novo também (o travamento só guarda o hash do texto, então
  não dá para saber qual nova é a editada; herdar errado faria o Pular passar por texto não lido). Caixa apagada vira
  `Project.redirects.slides[velho] = …`: a nova que a substitui no mesmo trecho alterado (a da mesma posição num
  trecho do mesmo tamanho; a 1ª do trecho nos outros), senão a vizinha que ficou — o save feito ali retoma no começo
  da mudança. Os redirects são ACUMULADOS (a→b, b→c vira a→c) e voltam inteiros ao projeto em toda geração.
- **Passos sem caixa:** chave = o rótulo mais próximo acima (ou o começo da cena) + a assinatura das diretivas do
  passo (tipos e alvos, sem números) + o ordinal entre os passos daquele trecho com a mesma assinatura. v0.7 (PE39):
  depois da busca pela chave exata, os passos sem chave no travamento HERDAM o ID das chaves ÓRFÃS (travadas e não
  usadas nesta geração) do MESMO rótulo, 1:1 na ordem, só quando as contagens são iguais (nota `roteiro.idHerdado`);
  o travamento grava a chave nova com o ID herdado, sem redirect. Assim trocar `@espera` por `@clique botoes`, ou
  acrescentar um objeto à página, mantém o ID do slide. Contagens diferentes (ex.: um passo virou dois) = ninguém herda
  (ID novo e redirect, como antes). Nenhum ID que casa pela chave exata muda.
- **Itens de escolha:** chave = a âncora da opção, senão o rótulo de destino, senão o texto normalizado + o ordinal no
  menu.
- **Objetos do palco:** chave = cena + trecho + identidade (personagem; alias ou `como=`).
- **ID provisório:** sem `--integrar`, uma chave nova recebe um ID determinístico (SHA-256 de cena + chave → ULID, o
  mesmo alfabeto) — o MESMO que a próxima integração grava, salvo colisão (relatada e resolvida com um sufixo).

### 8.1 `<cena>.ids.json`

```jsonc
{ "versao": 1, "cena": "abertura",
  "caixas": [{ "chave": "^chegada", "falante": "ANA", "hashTexto": "…", "id": "cap1.s01J…" }],  // na ordem da cena
  "passos": { "<chave>": "<id>" }, "objetos": { "<chave>": "<id>" }, "opcoes": { "<chave>": "<id>" },
  "redirects": { "<id velho>": "<id novo>" } }
```

### 8.2 Integração e trava

- **Só `--integrar` grava travamentos**, sob a trava `.roteiro.lock` da pasta do roteiro (`agente`, `pid`, `hora`):
  uma 2ª integração espera até 30 s e sai com mensagem; trava de PID morto é retomada com aviso. Sem `--integrar` o
  travamento é SÓ LEITURA. Vários autores (pessoas ou agentes) geram ao mesmo tempo, cada um na sua saída.

## 9. Dados

### 9.1 `roteiro.json`

| Chave | Conteúdo |
|---|---|
| `formato`, `sintaxe` | `"roteiro/0"`, `"ROTEIRO v0"` (opcionais) |
| `projeto` | `{ "id", "titulo" }` (padrão: o nome da pasta) |
| `granularidade` | `"cena"` (uma seção por cena, padrão) ou `"capitulo"` (uma seção por capítulo) |
| `arquivos` | `elenco`, `catalogo`, `palco` (texto ou lista), `regras` — caminhos relativos a esta pasta; v0.2 (PE01): os declarados aqui aceitam `..` (dados numa pasta irmã), e `raiz` (relativa, pode subir com `..`) delimita TUDO o que pode ser lido — com ela, os arquivos declarados e as imagens do catálogo podem ficar fora da pasta do roteiro, desde que dentro da raiz. Caminho absoluto = erro. Nada é gravado fora do `--dir` (e do `--cache`/`--relatorio`) |
| `marcarVistos` | ex. `{ "tela": "galeria.{alias}" }` — a flag de perfil gravada quando uma `@tela` aparece |
| `desbloqueios` | tipo → padrão da flag do `@desbloqueia` (ex. `{ "tela": "galeria.{id}" }`) |
| `inventario` | nome da variável lista do `@item` (padrão `itens`) |
| `variaveis` | lista de `VariableDef` do formato; v0.2 (PE06): uma variável de escopo `chapter`/`section` de um capítulo que não entra no projeto gerado (`gerar: false`, fora do `--com-dependencias`) é OMITIDA com o aviso `roteiro.variavelForaDoProjeto` |
| `opcoes` | opções do jogo (`PlayerSettings.options`, F8.07 — §4.1) |
| `capitulos` | `{ id, titulo, tituloBloqueado?, tipo: "story"\|"launcher", gerar?, unlockWhen?, pausa?, aoTerminar?, contentWarning?, gravar?, cenas: ["pasta/ID.vnr", …] }` na ordem; `pausa` = a cena cujo 1º slide é a pausa do capítulo (v0.6, PE35: sem a chave, um `story` fica com a `pausa` do topo; `"pausa": null` = a pausa nativa, sem a do topo; um `launcher` nunca herda); `gerar: false` = fora da geração (v0.2, PE05: um erro de sintaxe ou um arquivo ausente num capítulo `gerar: false` vira AVISO, como fora de `--capitulos`; as cenas dele só entram trazidas pelo `--com-dependencias`) |
| `aoTerminar` | PE14: o que acontece quando um capítulo de HISTÓRIA termina (a última caixa ou passo da última cena dele). No capítulo: `"titulo"` (volta à tela de título — o fim de sempre), `"proximo"` (segue para o começo do próximo capítulo `story` do projeto gerado, pulando os `launcher`) ou o ID de um capítulo gerado (segue para o começo dele). No TOPO do `roteiro.json`: o padrão do projeto para os capítulos que não dizem o seu — só `"titulo"` ou `"proximo"`. Sem a chave em lugar nenhum: `"titulo"`, o padrão da engine (nenhum projeto gerado muda sem pedir). O fim de todo capítulo `story` CONCLUI o capítulo (`completeChapter` — o `unlockWhen: completed("…")` do seguinte abre); com `"proximo"`/ID, depois dele vem o `goto` ao começo do destino (o slide de entrada, §5.3, quando houver) — o mesmo "Ao terminar este capítulo › Seguir para o próximo capítulo" do editor: o `goto` e não o `startChapter`, que gravaria `returnTo` e faria o fim do último capítulo voltar ao fim do anterior. Na revisita (F8.09) o encadeamento continua COMO revisita (nada gravado) até um fim que volta ao título, e aí devolve a partida a quem abriu. Avisos `roteiro.aoTerminar`: `"proximo"` declarado no último capítulo `story` (nota, quando vem do padrão do topo), destino que não é capítulo do projeto gerado, `aoTerminar` num `launcher` (ignorado), ID de capítulo no topo, valor que não é texto; nota quando o `"proximo"` pula um capítulo `story` fora do projeto gerado; nota (v0.4) quando o ID aponta para o PRÓPRIO capítulo (o fim recomeça o capítulo — um laço sem volta ao título) ou para um `launcher` (a história termina nele; o fim dele não segue adiante) — valem como estão, só não em silêncio. Nenhum ID de slide/objeto muda ao ligar ou trocar a chave |
| `inicio` | v0.3 (PE04): onde o jogo começa (`Project.start`, o "Novo jogo") — o ID de um capítulo (o começo dele, com a entrada condicional, §5.3) ou de uma cena (o começo dela; uma cena com `@se` no começo ganha a entrada). Sem a chave: o começo do 1º capítulo `story` da lista — um `launcher` na frente (galeria, extra, capítulo trazido por `--com-dependencias`) nunca é o início implícito. Aviso `roteiro.inicio` quando o `inicio` não está no projeto gerado (vale a regra sem a chave), fica num `launcher`, é inválido, ou quando não há nenhum capítulo `story` (vale o 1º da lista) |
| `convencoes` | vocabulário do projeto para lints próprios (o compilador só lê `limiteCaixa`) |
| `gravar` | v0.7 (PE40), **no capítulo**: `true`/`false` → `Chapter.saveable` — o jogo grava com o jogo neste capítulo? (save manual, gravação rápida F5/≡, ação `save`, Salvar da pausa nativa). `false` = nada é gravado ali e um save antigo que caiu ali não é alvo do Continuar. Sem a chave: a regra do formato — um `launcher` num jogo com `titulo` (título desenhado) NÃO grava, o resto grava (o jogo ganha o conserto sem a chave). `true` num `launcher` = grava. Não booleano = aviso `roteiro.chave` com o caminho e nada no projeto. Sem a chave: os bytes de antes |
| `titulo` | v0.6 (PE27): o ID da cena cujo começo (o 1º slide, ou a entrada da §5.3) é o **título desenhado** do jogo (`Project.titleSlide`: a tela que o player mostra no lugar da tela de título nativa). Não confundir com `projeto.titulo` (o nome do jogo). A cena deve ficar num capítulo `"tipo": "launcher"`. Aviso `roteiro.titulo`: cena fora do projeto gerado (inexistente, `gerar: false`, fora do escopo — sem título desenhado, vale a tela nativa), valor que não é texto (ignorado), cena num capítulo `story` (vale como escrito — o autosave e o Continuar a tratariam como história). Sem a chave: sem título desenhado (os bytes de antes) |
| `jogador` | v0.6 (PE27): configurações do player SEM efeito de história, com os nomes do formato (`PlayerSettings`, FORMATO §4.4): `idleHintMs` (ms até o ▶ discreto num passo sem caixa que espera o toque), `autoFitSpeech` (a fala que não cabe encolhe), `minBoxOpacity` (0..1), `saveSlots` (0..99), `theme` (`PlayerTheme`), `letterboxColor` (`#RRGGBB`), `lastChapterEnd` (`"title"`/`"start"`), `replayUntil` (`"section"`/`"chapter"`: o alcance padrão da revisita, §4). Ex. `"jogador": { "idleHintMs": 1500, "saveSlots": 12 }`. Chave fora da lista = aviso `roteiro.chave` (com o "quis dizer"); valor que o validador do formato recusa = aviso `roteiro.jogador` com a mensagem dele (`jogador.saveSlots: saveSlots: …`), e o campo fica com o padrão; não-objeto = aviso e ignorado. As outras configurações (`kiosk`, `autosave`…) ficam com o padrão do gerador; `opcoes` tem chave própria. Sem a chave (ou `{}`): os bytes de antes |
| `pausa` | v0.6 (PE35), **no topo**: a cena da pausa desenhada PADRÃO dos capítulos `story` sem `pausa` própria (uma tela de pausa comum, num `launcher`, para o jogo todo — sem repetir a cena em cada capítulo). A integridade do formato aceita a pausa de um `launcher` sem o aviso "está em outro capítulo" (que continua quando a pausa é de outro capítulo `story`). Cena fora do projeto gerado ou valor que não é texto = aviso `roteiro.pausa` (uma vez; os capítulos ficam com a nativa) — no capítulo, a cena desconhecida continua erro `dados.capitulo`. O aviso `roteiro.voltarNaPausa` (§4) vale também para ela. Sem a chave: os bytes de antes |
| `contentWarning` | v0.5 (PE22), **no capítulo**: o aviso de conteúdo (texto) → `Chapter.contentWarning` — a caixa "Aviso de conteúdo" que o player mostra na 1ª entrada do capítulo (F8.15: segura o jogo até o "Continuar"; o jogador pode desligar os avisos; visto uma vez, não volta). Texto aparado. Vazio ou outro tipo = aviso `roteiro.contentWarning` com o caminho (`capitulos.c3.contentWarning: texto vazio — ignorado, …`) e o capítulo fica sem aviso; `null` = sem aviso, calado. Vale também num `launcher`: o player mostra o aviso na 1ª entrada em QUALQUER slide do capítulo, sem olhar o tipo — num `launcher` com a tela de título ou a pausa, ele aparece ali (é o que foi escrito; nada é filtrado). Formato sem o campo: nota `roteiro.f8` "ainda sem efeito". Sem a chave, os bytes são os de antes |

**Chave desconhecida** (v0.5, PE22): no topo do `roteiro.json`, em `projeto` (`id`, `titulo`), em `arquivos` (`raiz`,
`elenco`, `catalogo`, `palco`, `regras`), em cada capítulo (as chaves da linha `capitulos`) e (v0.6) em `jogador` (as
da linha `jogador`), uma chave fora das desta
tabela = **aviso `roteiro.chave`** com o caminho e, quando há uma conhecida perto (sem diferenciar maiúsculas; até 1
letra trocada/faltando/sobrando numa chave curta, 2 numa de 6+ letras; troca de vizinhas conta 1), a sugestão:
`capitulos.c3.contentWarnig: chave desconhecida — quis dizer contentWarning?`. Capítulo sem ID de texto aparece pelo
índice (`capitulos[1].cena`). A chave continua ignorada (nada muda no projeto); até a v0.4 era ignorada CALADA.
**Comentário** = chave começando com `_` (ex. `"_leia"`) ou `$` (ex. `"$schema"`): nunca avisada. Os mapas livres
(`marcarVistos`, `desbloqueios`, `convencoes`) e os objetos do formato (`variaveis`, `opcoes` — conferidos pelo
validador do formato) não passam por esta conferência. Os códigos moram em `packages/screenplay/src/config-keys.ts`
(`CONFIG_UNKNOWN_KEY`, `CONFIG_CONTENT_WARNING`, reexportados pelo `compile.ts`).

### 9.2 `elenco.json`

```jsonc
{ "personagens": {
    "ANA":  { "nome": "Ana", "cor": "#C8A2C8", "lado": "left", "arcoPadrao": "casual",
              "sprites": { "casual/neutra": "ana_neutra", "casual/sorriso": "ana_sorriso" } },
    "CAIO": { "nome": "Caio", "cor": "#8FB3D9", "lado": "right", "sprites": { "serio": "caio_serio" } } },
  "familias": { "turma": { "modelo": "turma_grupo", "individuos": ["DUDA", "LIA"] } } }
```

`lado`: `left`/`right` (ou `esquerda`/`direita`). As famílias ligam pessoas a um modelo de grupo (multidão): o MESMO
resolvedor de elenco serve ao compilador, às regras e aos relatórios.

**`estatura`** (v0.2, PE08): pt do palco somados à linha dos olhos da vaga em TODA entrada e troca de imagem do
personagem (positivo desce — alguém mais baixo —, negativo sobe; ausente = 0). Ex. `"CAIO": { …, "estatura": 40 }`.
Valor que não é número = aviso `dados.estatura` e ignorado. O deslocamento pontual (`@entra … dy=`, abaixar-se,
sentar) é da vitrine (`docs/ROTEIRO_VITRINE.md`).

### 9.3 `catalogo.json`

```jsonc
{ "formato": "catalogo/0",
  "imagens": {
    "ana_sorriso": { "arquivo": "imagens/ana_sorriso.png", "sha256": "…", "largura": 800, "altura": 1000,
                     "alfa": true, "arteUtil": [120, 40, 560, 940],          // x, y, l, a em px (pelo alfa)
                     "olhos": 210,                                           // linha dos olhos, px do topo (opcional)
                     "ancoras": { "cabeca": [400, 120] }, "regioes": { "rosto": [300, 80, 200, 200] },
                     "etiquetas": { "figurino": "cachecol" } } } }
```

- `arquivo` é relativo à pasta do roteiro. O `--catalogar` grava `arquivo`, `sha256`, `largura`, `altura`, `alfa`,
  `bytes` e `arteUtil`; PRESERVA o que foi editado à mão (`olhos`, `ancoras`, `regioes`, `etiquetas` e qualquer chave
  que ele não calcula); relata os aliases novos, os que mudaram e os que sumiram (marcados `"ausente": true`, nunca
  apagados). Chaves de texto fora das conhecidas (ex. `"segura": "guarda-chuva"`) também valem como etiquetas.
- **Alias** = o nome do arquivo sem a extensão, em minúsculas, sem acento, com `[^a-z0-9_]` → `_`.
- Áudio (`.mp3`, `.ogg`, `.wav`, `.m4a`) entra no catálogo com `arquivo`, `sha256` e `bytes`.

### 9.4 `palco*.json`

```jsonc
{ "palco": { "w": 960, "h": 540 },
  "vagas": { "esquerda": { "x": 240, "olhos": 150, "alturaUtil": 400 }, "longe": { "x": 480, "olhos": 220, "alturaUtil": 160 } },
  "camadas": ["fundo", "cenario", "multidao", "personagens", "insertos", "efeitos", "tela", "interface"],
  "layouts": { "fala": "fala", "narracao": "narracao", "pensamento": "pensamento" },
  "anim": { "pulsar": [{ "primitiva": "escala", "de": 1, "para": 1.08, "ms": 900, "repetir": "sempre", "vaiEVolta": true }] },
  "estilos": { "documento": { "fonte": "Caladea", "tamanho": 16, "cor": "#2B2B2B" } } }
```

- Medidas em pt do palco. Vaga: `x` (centro), `olhos` (linha dos olhos, do topo), `alturaUtil` (altura da arte útil),
  `espelhar` (opcional). Vaga "de longe" = vaga com altura útil menor.
- `layouts`: nome → ID de um layout padrão (§10.3) ou um `LayoutDef` inteiro do formato.
- `anim`: nome → lista de primitivas: `fade` (`de`, `para`), `escala` (`de`, `para`), `move` (`dx`, `dy` em pt),
  `gira` (`graus`); comuns: `ms`, `atraso`, `repetir` (número ou `"sempre"`), `vaiEVolta`.
  **Deslocamento** (v0.1): um `move` com `"deslocamento": true` depende da diretiva — nas que PÕEM o objeto
  (`@entra`, `@fx`, `@objeto`), se roda uma vez só (sem `repetir` nem `vaiEVolta`), é uma **chegada**: o objeto vem
  de −(`dx`, `dy`) até o lugar dele, que é o do palco estático (o efeito é de entrada: o objeto aparece quando o
  movimento começa); no `@sai` é uma **partida** a partir do lugar, e a saída **termina escondida** (sem esmaecer
  próprio, ela esmaece junto, do começo ao fim da animação). Sem a marca, o `move` é ênfase relativa ao lugar, como na
  v0 (anda e volta).
- `estilos`: nome → `fonte`, `tamanho`, `cor`, `negrito`, `italico`, `alinhamento` (`esquerda|centro|direita`),
  `fundo` (cor), `borda` (cor) — para `@objeto texto` e `@botao`. Embutidos: `documento`, `cartaz`, `giz` e
  `padrao`. **`padrao`** (v0.2, PE09) = o de um `@objeto texto` sem `estilo=` ou com um estilo que nem o palco nem os
  embutidos definem (o aviso `roteiro.estilo` continua): letra branca numa faixa escura translúcida (`#101828B3`),
  legível sobre qualquer fundo (contraste ≥ 4,5:1 sobre `#101020` e sobre `#F0F0F0`, medido pela `contrastRatio` do
  formato). Na v0.1 era cinza-escuro sem faixa (ilegível num fundo escuro). Um estilo definido no `palco*.json` sai
  igual. **`escalaLeitura`** (v0.6, PE32): `true` num estilo do `palco*.json` faz o texto dos `@objeto texto` com ele
  seguir o **tamanho do texto** do jogador (Configurações), como a fala: `TextBody.readingScale` — o player aumenta a
  letra e a reajusta dentro da caixa (encolhe até caber, sem transbordar). Ex. `"caderno": { "tamanho": 20,
  "escalaLeitura": true }`. Sem efeito no `@botao` (interface). Ausente/`false` = tamanho fixo (os bytes de antes); só o
  booleano `true` liga (`"sim"`, `1`… = tamanho fixo, sem aviso, como os outros campos dos estilos).
- **`retrato`** (v0.6, PE29): `{ "encaixe": "cobrir" }` (ou `true`) / `{ "encaixe": "conter" }` põe a **vaga do
  retrato** de quem fala nos layouts padrão `fala` e `pensamento` (§10.3): à esquerda, dentro da caixa (120 × 120 pt
  num palco de 960 × 540, na escala do palco), com o texto da fala começando à direita dela. A imagem é a da expressão
  da fala (`COD (expr): …`; sem expressão, o ícone do elenco) e ENCAIXA sem distorcer (`LayoutSlot.fit`): `cobrir` =
  cobre a vaga e corta o que sobra, centrado no rosto — o gerador grava o foco da imagem (`AssetEntry.focus`: x = o
  centro da arte útil, y = a linha dos olhos do catálogo, §9.3, ou a padrão de 20 %) só nos retratos mostrados numa
  vaga `cobrir`; `conter` = a imagem inteira dentro da vaga (sobra transparente). `COD [sem-retrato]: …` continua
  escondendo a vaga; a narração (`narracao`) não tem vaga. `false` = desligado; objeto sem `encaixe` = cobrir; chave desconhecida
  dentro de `retrato` = aviso `dados.palco` com "quis dizer" (ignorada); outro valor = aviso `dados.palco`, sem vaga. Sem a chave: os layouts de antes (os bytes de antes). Um layout próprio (`layouts`) com vaga `portrait`
  pode dizer o `fit` dele (FORMATO).
- **`bustos`** (v0.4, PE20): `{ "esfumar": <pt> }` (ou `true` = 24 pt num palco de 540 de altura, na escala do
  palco; `false` ou `0` = desligado) esfuma a borda dos **bustos** — a imagem de personagem com alfa cuja arte útil chega à
  borda de baixo do PNG (o retrato cortado) — com `effects.softEdge { radius }` no objeto do personagem. Num busto de
  fundo transparente só a borda cortada aparece esfumada: nos passos SEM caixa (`@espera`, `@clique`, balão,
  legenda) a borda reta deixa de ficar à vista no meio do chão. O formato não tem efeito por slide
  (`ObjectOverride` não tem `effects`): vale no objeto do trecho, decidido pela imagem da 1ª aparição do personagem
  no trecho; nos passos COM caixa a borda fica embaixo da caixa (o que se vê muda só nos passos sem caixa). Corpo
  inteiro (margem transparente embaixo), imagem sem alfa, `@objeto` e `@fx` não mudam. Sem a chave, os bytes são os
  de antes; valor inválido = aviso `dados.palco`, sem efeito.
- Chaves de topo desconhecidas ficam disponíveis para a extensão (§12).

## 10. Padrões (projeto mínimo, sem edição à mão)

- **Sem `roteiro.json`:** um capítulo `cap1` (`story`) com os `.vnr` da pasta em ordem de nome, granularidade `cena`,
  sem variáveis além das que nascem nos `.vnr`; o projeto tem o nome da pasta.
- **Sem `elenco.json`:** cada código de falante é um personagem com o próprio código como nome exibido; expressão `e`
  de `ANA` = o alias `ana_e` do catálogo (`a/b` → `ana_a_b`).
- **Sem catálogo:** erro — rode `vnbobo roteiro <pasta> --catalogar <pasta-de-imagens>`.
- **Sem linha dos olhos:** ela fica a **20 %** da altura da arte útil, a partir do topo dela; sem alfa, a arte útil é a
  borda do PNG.

### 10.1 Palco padrão

| Constante | Valor |
|---|---|
| palco | 960 × 540 pt |
| vagas | `esquerda` x 240, `centro` x 480, `direita` x 720 — todas com `olhos` 150 e `alturaUtil` 400 |
| camadas | `fundo`, `cenario`, `multidao`, `personagens`, `insertos`, `efeitos`, `tela`, `interface` |
| tremor (amplitude da largura do palco, duração) | `leve` 0,6 % 400 ms · `medio` 1,2 % 600 ms · `forte` 2,4 % 800 ms; o fundo ganha 3 % de sangria de cada lado |
| animações | `surgir` (esmaecer 0→1, 300 ms) · `sumir` (1→0, 300 ms) · `pulsar` (escala 1→1,08, 900 ms, vai e volta, sempre) · `flutuar` (sobe 12 pt, 1.600 ms, vai e volta, sempre); v0.1: `piscar` (opacidade 1→0,25, 180 ms, vai e volta, 3×) · `tremular` (gira 4°, 90 ms, vai e volta, 6×) · `girar` (360°, 900 ms) · `subir`/`descer` (40 pt, 500 ms) · `deslizar-esquerda`/`deslizar-direita` (160 pt, 500 ms) — os quatro últimos são `move` com `deslocamento`: chegada ou partida (§9.4) |
| opções do menu | botões empilhados no meio do palco, 60 % da largura, 52 pt de altura, 12 pt entre eles (a extensão pode mudar a faixa, a largura e o alinhamento — §12, `placeMenu`; a vitrine traz `@escolha posicao=`, `@escolha faixa=` (v0.4, PE18), `@escolha pilha=topo\|centro\|base` (v0.6, PE33) e a chave `menu` do `palco*.json` — ROTEIRO_VITRINE §8.3) |

Um `palco*.json` com outras camadas recebe as que faltam logo depois da camada padrão anterior presente.

### 10.2 Camadas por diretiva

`@fundo` → `fundo` (só vira objeto numa cena com `@tremor`; senão é o fundo do slide) · `@entra` → `personagens` ·
`@objeto` → `insertos` · `@fx` → `efeitos` · `@tela` → `tela` · `@botao` → `interface`. `camada=` troca.

### 10.3 Layouts padrão

`fala` (caixa embaixo com o nome do falante na cor dele e ▶), `narracao` (a mesma caixa, sem nome), `pensamento`
(caixa clara, texto em itálico), `nvl` (página de texto sobre o palco escurecido), `balao` (balão sobre quem fala:
`@layout balao ancora=COD`, ou `ancora=<como>` de um figurante/efeito — §4), `chat` (mensagens no celular), `legenda` (texto no alto, sem caixa). Fonte: Arimo (livre,
`@vnbobo/fonts`). Só os usados entram no projeto. Com `palco*.json > retrato` (v0.6, PE29, §9.4), `fala` e
`pensamento` ganham a vaga do retrato à esquerda da caixa.

## 11. O comando `vnbobo roteiro`

```text
vnbobo roteiro <pasta-do-roteiro> --dir <pasta-do-projeto> [--cenas <ids> | --capitulos <ids>] [--proposta <arquivo>]
               [--integrar] [--vincular] [--verificar] [--relatorio <pasta>] [--force] [--cache <pasta>]
               [--com-dependencias] [--json]
vnbobo roteiro <pasta-do-roteiro> --catalogar <pasta-de-imagens>
```

### 11.1 Imagens

`assets/<id>.<ext>` é COPIADO da origem do catálogo, conferindo o SHA-256 antes e depois (diferente do catálogo =
erro, nada copiado; alias fora do catálogo = erro). O SHA-256 de cada origem fica em cache por tamanho + data de
modificação no `--cache` (padrão: `<pasta-do-projeto>/../.cache`), e uma regeneração sem mudança na arte não relê as
imagens. **`--vincular`**: link físico quando a origem está no mesmo volume (senão cópia, com aviso). O link divide o
MESMO arquivo: uma edição no lugar da arte de origem mudaria o projeto sem mudar o ID — por isso a marca lista os
vinculados com o SHA-256 e `vnbobo build`/`verify` os conferem antes de ler (`checkLinkedAssets`); se não baterem: "a
arte de origem mudou: regenere com `vnbobo roteiro`". O gerador NUNCA escreve na origem.

### 11.2 Escopo e marca

- `--cenas a,b` / `--capitulos cap1` compilam o escopo (e leem as cenas de destino dos saltos dele); um erro de
  sintaxe fora do escopo vira aviso. O resultado é sempre um projeto INTEIRO e válido: o `project.json` é regravado e
  as seções do escopo são MESCLADAS sobre as da geração anterior do `--dir` (as de fora ficam como estão). Sem geração
  anterior no `--dir` (ou com a marca de outro roteiro): erro "gere o projeto inteiro primeiro" (que cita o
  `--com-dependencias`).
- **`--com-dependencias`** (v0.2, PE03): o projeto gerado é o escopo (ou, sem `--cenas`/`--capitulos`, os capítulos
  com `gerar` ≠ false) MAIS as cenas que ele cita — alvos de salto e de opção, `fecha-vazio`, `acao=ir:` de botão e
  `visto/aqui/vezes/escolhido(CENA…)` nas condições —, recursivamente, cada uma no SEU capítulo; um capítulo que só
  tem dependências entra como `launcher` (fora da lista nativa e do Continuar). O ID do capítulo não muda: os IDs de
  slide são os da geração inteira. NÃO mescla com a geração anterior (o projeto do `--dir` é substituído pelo do
  escopo). Sem a opção, um alvo numa cena que existe no roteiro mas fica fora da geração dá o erro de sempre com
  "use --com-dependencias".
- **Geração parcial e o Verificar** (v0.2, PE12): quando cenas do roteiro ficam fora do projeto gerado (`gerar: false`,
  `--com-dependencias`), os avisos `logic.conditionConstant`/`logic.varNeverWritten` de variáveis escritas por essas
  cenas (`@var`, atribuições das opções) ou declaradas no `roteiro.json` viram **informativos** marcados
  "(fora do escopo)" no resumo do comando — nunca somem calados. O Verificar do editor e o `vnbobo verify` não mudam.
- **`.vnbobo-roteiro.json`** (na pasta do projeto): versão do gerador, ID do roteiro, SHA-256 de cada arquivo gravado
  e os assets vinculados com o SHA-256; desde a guarda de estrutura (29/10/2026), no fim, `estrutura`: por arquivo de
  seção, os IDs de slide e de objeto gravados (ordenados, separados por espaço — §11.3); e, com patch próprio em
  `patches/` (v0.5, PE24), `situacaoPatches`: `[{ arquivo, id, sha, status, detalhe? }]` — a situação de cada patch
  obrigatório na geração (`applied`/`lost`/`skipped`, o vocabulário da importação) com o SHA-256 do patch (§11.3). Sem
  patch próprio (ou só com `patches/editor.json`) o campo não existe e a marca tem os mesmos bytes de antes. O formato
  continua `vnbobo-roteiro/1`.

### 11.3 Projeto "em migração"

O gerador grava `editor.json` com `state: "migrating"` (EDITOR §8.4) na 1ª geração e, depois de compilar, **reaplica
`patches/editor.json`** (FORMATO §11.2): uma posição ajustada no editor sobrevive às regenerações. Recusa sobrescrever,
sem `--force`: um projeto `owned` (migração concluída no editor); um projeto alterado fora do gerador e fora dos
patches (arquivo com SHA-256 diferente da marca sem que o `patches/editor.json` tenha mudado); e, quando os patches
mudaram, um slide ou objeto **incluído ou apagado fora do roteiro** que a geração nova desfaria — a marca guarda, por
arquivo de seção, os IDs de slide e de objeto gravados (`estrutura`), e a regeneração recusa quando o disco tem um ID
que não está na marca nem na geração nova (incluído) ou não tem um ID que está na marca e na geração nova (apagado).
Um patch que crie ou apague algo (ou o roteiro que já faça a mesma mudança) não é perda e não recusa. A recusa (código
1, nada gravado) lista até 10 ("incluído no editor: slide … em chapters/…", slides primeiro, depois "… e mais N") e
diz o que fazer: a mesma inclusão/exclusão no roteiro, ou `--force`, que a PERDE. No editor (Arquivo › Atualizar do
roteiro) a mesma recusa aparece como `structure-changed` (EDITOR §8.4), com as mesmas linhas, sem a do `--force`.
Marca antiga (sem `estrutura`): a guarda é pulada uma vez e a lista passa a ser gravada. Limites: só os arquivos de
seção (não os objetos do slide-base/layout no `project.json` nem seções inteiras criadas no editor); com patches
iguais, a mudança de estrutura cai na recusa anterior ("mudou: …"), sem a lista de IDs. O projeto gerado não tem
`Project.import`.

**Publicação de um projeto gerado com patches próprios** (v0.5, PE24): além do `patches/editor.json`, o gerador
reaplica os outros `patches/*.json` da pasta em toda geração e registra na marca (`situacaoPatches`, §11.2) a situação
de cada um (`applied`/`lost`/`skipped`, o vocabulário da importação) com o SHA-256 do patch. O `vnbobo verify`/`build`
(e a publicação do editor, que usa a mesma conferência) aceitam quando cada um desses patches é o da marca e está
aplicado; patch novo ou alterado depois da geração bloqueia com "gere de novo: vnbobo roteiro <pasta-do-roteiro> --dir
<pasta>", e patch que não aplicou (alvo inexistente, `test` que falhou) é avisado na geração e bloqueia a publicação
com o motivo. O `patches/editor.json` nunca bloqueia (as correções do editor já estão nas seções). Patch de uma seção
mantida pelo escopo (`--cenas`/`--capitulos`) herda a situação da marca anterior se for o MESMO patch; senão fica
`skipped` ("gere o projeto inteiro"). Marca anterior ao PE24 com patch próprio: bloqueia até uma geração ("sem
registro na marca"). No editor, o motivo amigável diz que as correções entram quando o projeto for gerado de novo
(Arquivo › Atualizar do roteiro). Projeto importado (com `.vnbobo-import.json`): a conferência de sempre (FORMATO
§11.2, `import/report.json`).

### 11.4 Cena proposta, verificação e relatórios

- `--proposta <arquivo.vnr>` compila e verifica uma cena que AINDA NÃO está na lista, na posição do `@depois <cena>`
  dela, com as regras de continuidade; nunca grava no projeto nem no travamento; com `--relatorio` grava ali os
  relatórios e o `pedido-de-inclusao.md` para quem é dono do `roteiro.json`.
- `--verificar` compila, avalia as regras (`regras.json`), valida e roda o Verificar SEM gravar nada; sai com código ≠
  0 se houver erro de compilação ou violação de erro.
- `--relatorio <pasta>`: `cenas.csv` (cena, capítulo, ordem, seção, 1º e último slide, caixas por tipo, palavras — a
  definição de palavra é a de `iterationUnits` —, maior sequência sem interação, imagens, `@meta`), `imagens.json`
  (alias → asset, arquivo, SHA-256, cenas que usam, caixas sobre cada tela cheia) e `menus.json` (cena, pergunta,
  opções, alvo, condição, `tipo`).
- **`--json`** (v0.2, PE11): o resumo em JSON no stdout (`formato: "roteiro-resumo/1"`: `ok`, `modo`, `slides`,
  `cenas`, `capitulos`, `arquivosGravados`, `imagens` {`copiadas`, `vinculadas`, `semMudanca`}, `idsProvisorios` por
  tipo, `travamentosGravados`, `relatorios`, `dependencias`, `foraDoProjeto`, `tempos` por fase em ms, `verificar`
  {`erros`, `avisos`, `informativos`}, `erros`, `avisos`, `diagnosticos` [{`severidade`, `codigo`, `mensagem`,
  `arquivo`, `linha`, `coluna`}], `violacoes`, `achadosDoVerificar`); números crus, sem separador de milhar. As linhas
  de andamento vão para o stderr. Com `--relatorio`, o mesmo JSON também em `resumo.json` lá. O código de saída é o
  mesmo do modo texto.
- **Início de capítulo:** o capítulo começa no 1º slide da 1ª cena; com `@se`/`->` ANTES da 1ª caixa dessa cena, no
  slide de entrada que decide (v0.3, §5.3 — na v0.2 o começo era sempre o 1º slide, com o aviso
  `roteiro.inicioCondicional`, que saiu). Na geração parcial, se a seção do começo ficou a da geração anterior (fora
  do escopo, sem a entrada), o capítulo e o início do jogo ficam no começo anterior até a seção ser gerada de novo.
- **Início do jogo:** `Project.start` pela regra do `roteiro.json > inicio` (§9.1, PE04).
- **Determinismo:** mesma entrada → mesmos bytes (sem data, sem sorteio, `serializeDocument`, ordem estável). Erros
  com `arquivo:linha:coluna` e o nome do arquivo do usuário (nunca o caminho absoluto no projeto, no relatório ou no
  site).

## 12. Contrato de extensão (para a F8.03b e a F8.03d)

`@vnbobo/screenplay` exporta (`src/extension.ts`):

- `registerDirective({ name, parse, compile })` — cada nome tem UM dono; nome repetido = erro no registro;
- `registerAttribute({ on, key, compile })` — `on` é uma diretiva do núcleo (`entra`, `fundo`, `tela`, `fx`, `sai`,
  `objeto`, `botao`, `layout`) ou `opcao` (a linha `* …`);
- o **contexto** (`CompileContext`): o palco do quadro corrente (`stage.get/list/add/update/remove`), os resolvedores
  (`asset`, `cast`, `slot`, `region`, `anchor`, `anim`, `data`), `addEffect`, `setTransition`, `addAction`,
  **`breakSlide({ transition? })`** (fecha o quadro corrente num slide e abre outro), `hideBoxFor(ms)` e
  `error`/`warn`/`info` com arquivo:linha:coluna;
- **ganchos da v0.2** (F8.03a-fix, para a vitrine): `registerChoiceHook({ compile(ctx, node) })` roda em TODO
  `@escolha` antes dos atributos da linha, e `ctx.placeMenu({ top?, bottom?, width?, align? })` (frações do palco;
  `align`: `esquerda|centro|direita`, com margem de 4 %) posiciona as opções do `@escolha` corrente — nos ganchos de
  escolha e nos atributos de `escolha` (o atributo da linha vence o gancho); sem nada, o padrão de §10.1. A
  `estatura` do elenco (§9.2) chega à extensão em `ctx.resolve.cast(COD).stature` e o NÚCLEO já a aplica na linha
  dos olhos da vaga;
- a saída para as regras: `CompileResult.frames` — um quadro por slide (imagens visíveis com camada, identidade,
  caixa e espelhamento; retrato da placa; modo; estado narrativo; texto das caixas; arquivo:linha).

`src/directives/index.ts` junta o núcleo e a vitrine (a F8.03d registra pela API; nenhum arquivo do núcleo é editado
por ela).

## 13. Registro de versões

| Versão | Data | Mudança |
|---|---|---|
| v0 | 25/10/2026 | congelada (marco A da F8.03a) |
| v0.1 | 26/10/2026 | acréscimos (nenhum arquivo válido muda de significado) e UMA correção declarada (o `@fim manter`, abaixo): a marca `"deslocamento": true` do `move` — chegada nas diretivas que põem o objeto, partida que termina escondida no `@sai` (§9.4; o `move` sem a marca continua a ênfase da v0) — e 7 animações padrão (`piscar`, `tremular`, `girar`, `subir`, `descer`, `deslizar-esquerda`, `deslizar-direita`, §10.1); nomes que um `palco*.json` já define continuam valendo o do arquivo; **`@fim manter`** (§5.3, §6 regra 5). **Correção declarada** (não um acréscimo puro): a v0 escrita não previa argumento no `@fim` (§4: `@fim`), mas o analisador da v0 aceitava qualquer um e o ignorava em silêncio — então um `.vnr` com `@fim manter` que a v0 aceitava (sem efeito) passa a manter o palco dos ramos; quem escreveu `manter` ali pediu exatamente isso, e o ramo incompatível sai como erro `roteiro.fimManter` com as diferenças, nunca calado. Qualquer OUTRO argumento no `@fim` continua aceito, agora com aviso `sintaxe.argumento` (nenhum arquivo que a v0 aceitava passa a dar erro de sintaxe). A marca `.vnbobo-roteiro.json` passa a dizer `"versao": 2`, `"sintaxe": "ROTEIRO v0.1"` |
| v0.2 | 26/10/2026 | F8.03a-fix (pedidos do jogo de teste). **Correções declaradas** (nenhum arquivo válido passa a dar erro): o menu depois de `@se/@senao/@fim` vai em toda caixa final de ramo ou ganha slide próprio (§5.1 — na v0.1 só o último ramo o abria; um `@se` sem `@senao` antes do `@escolha` deixava o caminho da condição falsa sem menu); o estilo `padrao` de `@objeto texto` passa a ser legível sobre qualquer fundo (§9.4); capítulo `gerar: false` com erro vira aviso (§9.1, como já dizia a v0). **Acréscimos:** `arquivos.raiz` e `..` nos arquivos declarados (§9.1), variável de capítulo fora do projeto omitida com aviso (§9.1), `estatura` no elenco (§9.2), `--com-dependencias` e `--json` (§11), avisos de lógica "(fora do escopo)" na geração parcial (§11.2), aviso `roteiro.inicioCondicional`, ganchos `registerChoiceHook`/`placeMenu` (§12). A marca passa a dizer `"versao": 3`, `"sintaxe": "ROTEIRO v0.2"` |
| v0.3 | 28/10/2026 | F8.03a-fix, rodada 3. **Correções declaradas** (nenhum arquivo válido passa a dar erro): o `@se`/`->` antes da 1ª caixa da cena que começa um capítulo passa a DECIDIR o começo dele, por um slide de entrada (§5.3; na v0.2 o começo era sempre o 1º slide e só havia o aviso `roteiro.inicioCondicional`, que sai) — o projeto gerado de um roteiro assim ganha 1 slide por capítulo afetado, os outros IDs ficam; sem `inicio`, o início do jogo é o 1º capítulo `story`, não mais o 1º da lista (PE04 — um `launcher` na frente deixa de ser o "Novo jogo"). **Acréscimo:** `roteiro.json > inicio` (§9.1) e o aviso `roteiro.inicio`. A marca passa a dizer `"versao": 4`, `"sintaxe": "ROTEIRO v0.3"` |
| v0.3 + PE14 | 28/10/2026 | **Acréscimo** (nenhum arquivo válido muda de significado; a marca continua `"versao": 4`): `roteiro.json > aoTerminar`, no capítulo e no topo (§9.1), e o aviso `roteiro.aoTerminar`. Declarado também o fim de capítulo `story` que conclui o capítulo (`completeChapter`, fechamento da F8) |
| v0.4 (lote A, 1ª metade) | 29/10/2026 | Pedidos do jogo de teste. **Correções declaradas:** (PE17) redeclarar a mesma instância com outra condição `se` é **erro** `roteiro.instancia` (§6, "Como o palco vira slides") — na v0.3 a condição da redeclaração era descartada em silêncio (o objeto, um só no trecho, ficava com a condição da 1ª declaração e a posição da última, em todo caminho): o arquivo nunca teve o significado escrito, e o erro diz o contorno (um `como=` por variante); (PE21) só `@expr` entre a última caixa de um ramo e o `@junta` não gera mais o respiro (o slide sem caixa que esperava o toque), com aviso `roteiro.semEfeito` (§6, regra 2) — o projeto de um roteiro assim perde esse slide; os outros IDs ficam. **Acréscimos** (avisos/notas, nenhum byte do projeto muda): (PE19) aviso `roteiro.camada` para `camada=` numa redeclaração de quem já apareceu num slide do trecho (§6; antes disso a camada nova vale, como na v0.3 — correção final: a "1ª declaração" é a do 1º slide que mostra a identidade, não a diretiva nem o item herdado do `@continua`); (PE14) nota `roteiro.aoTerminar` para o fim que aponta para o próprio capítulo ou para um `launcher` (§9.1). Medido: o roteiro de conformidade, o de aceitação e um roteiro de jogo real de 124 cenas (fora do repositório) geram os MESMOS bytes (projeto, seções e travas) e nenhum diagnóstico novo. A marca passa a dizer `"versao": 5`, `"sintaxe": "ROTEIRO v0.4"` (a 2ª metade do lote A entra na mesma v0.4) |
| v0.4 (lote A, 2ª metade) | 29/10/2026 | Pedidos do jogo de teste, na mesma v0.4 (a marca continua `"versao": 5`). **Correção declarada:** (PE15) `@layout balao ancora=<nome>` sem personagem com esse código no palco passa a procurar a instância (`como=`, senão o alias) de um `@objeto imagem`/`@objeto texto`/`@fx` no palco (§4) — na v0.3 o balão saía sem âncora, com aviso `roteiro.balao` e `vn.balloonNoAnchor`; o projeto de um roteiro assim ganha `line.anchor` nessas falas (o balão sobe para o alto da caixa da instância), os IDs ficam. **Acréscimos** (sem usar, os mesmos bytes): (PE18) `@escolha faixa=topo,base[,largura][,alinhamento]` da vitrine, só para aquele menu, vencendo `posicao=` (com aviso) e a chave `menu` (ROTEIRO_VITRINE §8.3; usa a posição que o gerador já tinha, `placeMenu` — nenhum campo novo no formato); (PE20) `palco*.json > bustos > esfumar` (§9.4): `effects.softEdge` nos bustos. Medido: conformidade, aceitação e as pastas adaptadas do jogo de teste (fora do repositório, com o catálogo real) geram os MESMOS bytes, salvo a única fala de balão ancorada numa multidão (`line.anchor` novo, o pedido) |
| v0.4 + guarda de estrutura e PE16 | 29/10/2026 | **Acréscimo do gerador** (nenhum arquivo `.vnr` muda de significado; a marca continua `"versao": 5`, `"sintaxe": "ROTEIRO v0.4"`, formato `vnbobo-roteiro/1`): a marca `.vnbobo-roteiro.json` ganha, no fim, o campo `estrutura` (os IDs de slide e de objeto por arquivo de seção — §11.2) e a regeneração recusa, sem `--force`, desfazer slide/objeto incluído ou apagado fora do roteiro quando os patches mudaram (§11.3; no editor, `structure-changed`). Os bytes do projeto e os IDs NÃO mudam — só a marca ganha o campo (medido: 34 de 36 arquivos iguais byte a byte à CLI de `b1e03f2`; diferem a marca e o `uid` aleatório do `editor.json`, como antes); marca antiga sem o campo: a guarda é pulada uma vez. **No player (não no gerador)**, PE16: as opções do menu de escolha de um projeto não importado ganham, na montagem do slide, altura de toque ≥ 44 px na tela do aparelho (reempilhadas mantendo ordem, vãos e centro, dentro do palco e fora das caixas de texto) — os bytes do projeto gerado não mudam; no PC em tela grande nada muda (RUNTIME, `choice-targets.ts`) |
| v0.5 | 29/10/2026 | Pedido do jogo de teste PE22 (bug calado). **Acréscimos** (nenhum arquivo válido muda de significado; sem usar, os MESMOS bytes do projeto e os MESMOS IDs): `capitulos[].contentWarning` → `Chapter.contentWarning` (§9.1; até a v0.4 a chave era ignorada calada e o aviso de conteúdo da F8.15 nunca aparecia num jogo feito pelo roteiro), com o aviso `roteiro.contentWarning` (vazio ou tipo errado) e valendo também num `launcher`; aviso **`roteiro.chave`** de chave desconhecida no `roteiro.json` (topo, `projeto`, `arquivos` e cada capítulo — com o caminho e o "quis dizer"; comentário = chave começando com `_` ou `$`, §9.1). **Diagnóstico novo** (nenhum byte do projeto): um `roteiro.json` com chave fora da §9.1 passa a dar aviso onde antes não dava nada. Medido: o roteiro de conformidade e o de aceitação da F8 geram os MESMOS bytes (SHA-256 do projeto, de cada uma das seções e dos quadros iguais antes/depois) e os MESMOS diagnósticos (0 aviso novo). A marca passa a dizer `"versao": 6`, `"sintaxe": "ROTEIRO v0.5"` |
| v0.5 + PE24 e PE23 | 29/10/2026 | Mesma v0.5 (a marca continua `"versao": 6`, `"sintaxe": "ROTEIRO v0.5"`, formato `vnbobo-roteiro/1`). **Acréscimo do gerador** (PE24): a marca ganha `situacaoPatches` SÓ quando há patch próprio em `patches/` (§11.2); os bytes e os IDs do projeto não mudam; projeto sem patch (ou só com `patches/editor.json`): marca igual. **Correção declarada da publicação** (§11.3): um projeto gerado com patch próprio era recusado pelo `verify`/`build` ("nenhum import/report.json… reimporte") embora o gerador reaplique os patches; agora a conferência é a da marca (patch igual e aplicado = publica; novo/alterado/não aplicado = bloqueia com "gere de novo"). Marca anterior com patch próprio: uma geração para ganhar o registro. **No player (não no gerador)**, PE23: o menu de escolha empilha só as opções VISÍVEIS (sem buraco da opção com condição falsa; mesma ordem e vãos, centrado onde a pilha inteira estava) e se refaz com o menu aberto quando uma variável muda, em `show`/`hide` e ao girar o celular/redimensionar (agora com as ALTURAS pelo `setSize` do render); **correção declarada do PE16:** no jogo PUBLICADO (o `build` tira `Project.import`) os menus de projetos importados eram ajustados — agora um slide com ID do PowerPoint fica intacto, como no editor. Os bytes do projeto gerado não mudam |
| v0.6 | 30/10/2026 | Pedidos das telas desenhadas e do jogador (PE25–PE35; depois da F8). **Correção declarada (PE25):** até a v0.5, as ações (`@flag`, `@var`…) dentro de um `@se` SEM `@senao` (ou no último ramo de um `@se/@senao`) logo antes de uma caixa iam para a entrada (`onEnter`) da caixa e rodavam SEM a condição; na v0.6 o prelúdio da caixa para no alvo de um desvio (o fim do `@se`, o `@senao`, um rótulo) e essas ações ficam no ramo (§5.3, "Ações antes de uma caixa"). Regenerar um roteiro com esse padrão muda os slides dele (o `onEnter` da caixa e o toque da anterior, ou o salto que chega); os IDs não mudam. **Acréscimos** (sem usar, os MESMOS bytes do projeto e os MESMOS IDs): `@clique botoes` (PE26, aviso `roteiro.semSaida`); no `@botao`, `acao=retomar` (PE28, aviso `roteiro.voltarNaPausa`), `chamar:<alvo>`, `retornar[:titulo\|:<alvo>]` (PE34), `revisitar:<cena>:cena\|:capitulo` (PE30, aviso `roteiro.revisita`), `menu:salvar_rapido\|carregar_rapido` e o atributo `confirmar` (PE31) — §4; no `roteiro.json`, `titulo` e `jogador` (PE27, avisos `roteiro.titulo`/`roteiro.jogador`) e `pausa` no topo (PE35, aviso `roteiro.pausa`; `"pausa": null` no capítulo = a nativa) — §9.1; no `palco*.json`, `retrato` (PE29: a vaga do retrato em `fala`/`pensamento`, com o encaixe sem distorcer e o foco nos olhos) e `estilos.<n>.escalaLeitura` (PE32) — §9.4; na vitrine, `@escolha pilha=topo\|centro\|base` e `menu.pilha` (PE33, ROTEIRO_VITRINE §8.3). **Diagnóstico novo** (nenhum byte do projeto): `titulo`, `jogador` ou `pausa` no topo davam `roteiro.chave` e nada no projeto — agora valem; `acao=voltar` numa cena de pausa passa a dar `roteiro.voltarNaPausa`; `@clique "botoes"` (com aspas) diz que vai sem aspas. Também (sem byte de projeto válido mudar): `acao=menu:<nome>` e `revisitar:<cena>:<alcance>` com nome herdado do protótipo do JavaScript (`toString`, `constructor`…) passam a dar o erro de nome desconhecido (antes saíam como ação inválida ou revisita sem alcance). Medido: o roteiro de conformidade (53 slides), o de aceitação (1.055) e o de escala (10.366) geram os MESMOS bytes (SHA-256 do projeto, de cada seção, de cada slide e das travas) e os mesmos diagnósticos que a v0.5, salvo 1 aviso `roteiro.voltarNaPausa` na aceitação (a pausa desenhada dela usa `acao=voltar` — o defeito que o aviso aponta). A marca passa a dizer `"versao": 7`, `"sintaxe": "ROTEIRO v0.6"` |
| v0.7 | 30/10/2026 | Pedidos da adoção da v0.6 (PE38–PE41; depois da F8). **Correção declarada (PE39, IDs):** a chave de um passo sem caixa leva a assinatura inteira (tipo do passo e diretivas), então trocar `@espera` por `@clique botoes` ou acrescentar um objeto à página dava ID NOVO ao slide (e um redirect do antigo); na v0.7, depois da busca exata no travamento, os passos sem chave herdam o ID das chaves órfãs do mesmo rótulo, 1:1 na ordem e só com contagens iguais (§8; nota `roteiro.idHerdado`), sem redirect. Nenhum ID de projeto existente muda: só os slides que, na v0.6, ganhariam um ID novo numa regeneração com travamento passam a manter o antigo; regenerar sem mudança = os mesmos bytes e o mesmo travamento. **Acréscimos** (sem usar, os MESMOS bytes do projeto e os MESMOS IDs): `capitulos[].gravar` → `Chapter.saveable` (PE40, §9.1; não booleano = aviso `roteiro.chave`); `confirmar=novo_jogo\|titulo\|capitulos` em qualquer `@botao` → `Interactions.confirm` (PE38, §4; valor desconhecido = erro `roteiro.botao`, junto do posicional = aviso); a função `replaying()` nas condições (PE41, §7, do formato). **Diagnóstico novo:** `gravar` no capítulo dava `roteiro.chave` e nada no projeto — agora vale. Medido: conformidade (53 slides), aceitação (1.055) e escala (10.366), gerados sem e com o próprio travamento, dão os MESMOS bytes (SHA-256 do projeto, de cada seção, de cada slide e das travas) e os mesmos diagnósticos que a v0.6. A marca passa a dizer `"versao": 8`, `"sintaxe": "ROTEIRO v0.7"` |
