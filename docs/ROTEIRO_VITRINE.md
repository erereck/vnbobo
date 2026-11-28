# ROTEIRO — encenação de vitrine (F8.03d)

> Especificação da **vitrine** do roteiro (`.vnr`): as diretivas e os atributos que mostram o "PowerPoint da VN" —
> pontos clicáveis, Morph, câmera, luz, foco, quadros, troca de imagem e texto, lembrança, cartões, multidão — e os
> pedidos do jogo de teste que o plantão deu à vitrine (PE07 posição do menu, PE08 `dy=`, PE09 cor/tamanho e a
> biblioteca de estilos). A sintaxe do núcleo (cenas, falas, `@entra`, `@escolha`…) é a do `docs/ROTEIRO.md` (F8.03a);
> o desenho é o da F8_DESENHO §3.12. Dono: F8.03d. Versão: **vitrine v1** (26/10/2026).

## 1. Princípios

- **Tudo compila para primitivas que o formato JÁ tem** (objetos `shape`/`image`/`hotspot`/`control`, efeitos da
  timeline, transições, `choices`): nenhum tipo novo no runtime, nenhum campo inventado — todo slide gerado valida com o
  formato do S0 (teste).
- **Entra só pelo contrato de extensão** (ROTEIRO.md §12): as diretivas e os atributos são registrados por
  `registerVitrine(reg)`; nenhum arquivo do núcleo é editado.
- **Determinístico:** mesma entrada = mesmos bytes; o que é sorteado (`@multidao`, `@enxame`) usa RNG com `semente=`.
- **Acessível:** todo efeito de tremor, flash ou movimento gerado pela vitrine sai com `Effect.intensity` (as
  preferências "Reduzir…" do jogador o pulam); ponto clicável tem alvo de toque ≥ 44 px no celular deitado e entra
  no menu de teclado (`choices`); a vitrine nunca espelha (`flipH`) sem pedido.
- **Sem vitrine, igual:** um roteiro que não usa nada daqui compila com os MESMOS bytes do núcleo (teste).

## 2. Como funciona (pós-passo)

O palco do núcleo conhece personagens, imagens, textos e botões. O que ele não sabe dizer — hotspot, controle,
sobreposição de cor, operações de cor, recorte, parâmetros extras da transição, iteração por letra —
a vitrine anota numa **sessão da compilação** (pela identidade do item ou pela posição da diretiva no arquivo) e o
**pós-passo** `finalizeVitrine(result)` aplica no projeto compilado. O slide de uma diretiva é achado pelos quadros
(`CompileResult.frames`, um por slide com arquivo:linha): o pendente de uma diretiva vai para o 1º slide emitido depois
dela. A posição do menu (PE07) e a estatura (PE08) usam os ganchos (a) e (b) que a F8.03a-fix pôs no contrato.

**Estado de 28/10 (ligada):** a F8.03a-fix ligou a vitrine no registro da engine (`src/directives/index.ts`,
`PLUGINS = [vitrinePlugin]`, com o finalizador do pós-passo). O `compileScreenplay` padrão — e portanto o
`vnbobo roteiro` — já entende as diretivas daqui; `compileVitrine(input)` (`src/directives/vitrine/compile.ts`)
fica como atalho equivalente. Um roteiro SEM diretiva da vitrine sai com os mesmos bytes que no núcleo puro (registro
novo, `createRegistry()`, sem plugin — onde uma diretiva da vitrine dá "diretiva desconhecida", nunca silêncio).

## 3. Pontos clicáveis — `@alvo`

```text
@alvo <região> -> <alvo> [rotulo="…"] [aro=sim|nao]
@alvo sair -> <alvo> [rotulo="Sair"] [em=x%,y%,l%,a%]
@alvo contador [em=x%,y%,l%,a%]
```

- `<região>`: `alias:nome` (região nomeada do `catalogo.json > regioes`, em px da imagem; a imagem precisa estar no
  palco — como item ou como o fundo de `@fundo`) ou `x%,y%,l%,a%` do palco. Em `%`: largura e altura de pelo
  menos 1 %, nada negativo e `x+l`/`y+a` até 100 % — fora disso é **erro** com a posição (nunca recorte calado).
- Os `@alvo` antes de uma fala (ou passo) põem os pontos NESSE slide, que vira um menu: `choices` com os pontos na
  ordem do roteiro e a saída por último; o toque fora deles não avança (nem o Auto); ↑/↓ e Enter percorrem e ativam
  (o realce da seleção aparece no aro). Fora desse slide os pontos ficam escondidos.
- Cada ponto é um `shape` sem preenchimento com um **aro** tracejado discreto (`hit: bounds`: o toque vale na área
  toda) e o salto do núcleo (`goto` com as ações do caminho). `aro=nao` = `hotspot` puro (invisível; a seleção por
  teclado não aparece — use só em telas que não precisam de teclado).
- **Alvo de toque:** ponto menor que **66 pt** (44 px CSS no celular deitado 800×360, palco de 540 pt na altura de
  360 px) cresce em volta do centro, sem sair do palco. Dois alvos do mesmo menu (pontos e saída) que se sobrepõem
  depois disso dão o aviso `vitrine.alvo` (o toque cairia num só).
- **Volta à cena:** o alvo é um rótulo comum; termine o trecho dele com `-> #menu` (o rótulo antes dos `@alvo`).
- `@alvo sair` é um botão VISÍVEL (o do `@botao`; padrão no canto de cima à esquerda, fora da caixa de fala) que entra no mesmo menu. `@alvo contador` mostra "N de M": quantos
  destinos de ponto (sem a saída) já foram visitados — `visited()` do formato, atualizado a cada volta.

```vnr
// exemplo: alvo
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda
#menu
@alvo fundo_parque:chafariz -> #chafariz rotulo="Chafariz"
@alvo 70%,40%,10%,15% -> #balanco rotulo="Balanço"
@alvo sair -> #fim rotulo="Ir embora"
@alvo contador
> Onde procurar?
#chafariz
> A água do chafariz brilha.
-> #menu
#balanco
> O balanço range.
-> #menu
#fim
> Hora de ir.
```

## 4. Palco em movimento

### 4.1 `@move <COD|instância> <vaga|x%,y%> [ms]` — anda pelo Morph

O slide seguinte (`breakSlide`) tem a posição nova e a transição **Morph** (`ms`, padrão 800): o objeto casa pela
identidade e anda; nenhum objeto esmaece no plano. Personagem vai para uma vaga (a posição pela arte útil e a linha
dos olhos, como o `@entra`, mantendo o `dy=` da entrada); outro item vai para `x%,y%` (o canto de cima à esquerda).

```vnr
// exemplo: move
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda
@entra CAIO expr=neutra em=direita
ANA: Vem cá.
@move CAIO centro 900
CAIO: Cheguei.
```

### 4.2 `@camera <imagem> ate=x%,y%,l%,a% [ms] [curva=…]` / `@camera <imagem> volta [ms]`

Zoom e passeio dentro de uma imagem que cobre o palco (uma `@tela`, um `@objeto imagem` do tamanho do palco): a
região (em frações da IMAGEM) enche o palco, e a imagem continua cobrindo o palco o tempo todo — **sem borda**
(conferido analiticamente em 101 tempos e no Edge). Compila para `animScale` + `animMotion` no mesmo tempo, marcados
`intensity: 'motion'`, num passo próprio que segue sozinho; depois dele a imagem FICA no enquadramento novo. `volta`
devolve o enquadramento de antes da 1ª `@camera`. A região precisa de largura e altura de pelo menos 1 % e de caber
na imagem (nada negativo, `x+l`/`y+a` até 100 %): fora disso é **erro** com a posição (antes, região 0 virava escala
gigante e região além de 100 % era recortada sem aviso). O fundo de `@fundo` não é item: use `@tela`. `curva=` (`linear`,
`suave`, `entrar`, `sair`) dá aceleração/desaceleração.

```vnr
// exemplo: camera
@cena mapa
@tela tela_aquarela
> A aquarela inteira.
@camera tela_aquarela ate=40%,30%,30%,20% 3000 curva=suave
> Aqui, o centro da pintura.
@camera tela_aquarela volta 1500
> E de volta.
```

### 4.3 `@anima <COD|instância|grupo> [rotacao=°] [escala=f] [desloca=dx%,dy%] [opacidade=f] [ms] [curva=] [repetir=n|sempre] [vaivem=sim]`

Ênfase num objeto que já está no palco (`animRot`/`animScale`/`animMotion`/opacidade, um efeito por objeto; o que
move, gira ou escala sai com `intensity: 'motion'`). Num grupo (`@multidao … como=`), anima cada figurante.

```vnr
// exemplo: anima
@cena parque
@fundo fundo_parque
@objeto imagem catavento_a em=60%,10% como=catavento
> Vento.
@anima catavento rotacao=15 desloca=2%,-3% 800 vaivem=sim repetir=3
> O catavento gira.
```

## 5. Luz, foco e lembrança

### 5.1 `@luz <nome|#RRGGBB> [opacidade=f] [ms] [camada=]` / `@luz fim [ms]`

Véu de cor animado sobre o fundo e o cenário e **abaixo dos personagens** (camada `multidao`, entre o cenário e os
personagens — ROTEIRO.md §10.2; `hit: none`, não pega toque). A 1ª luz esmaece ao entrar com a próxima fala; trocar
de luz (ou `fim`) é um passo próprio em que a velha esmaece e a nova entra. Luzes embutidas: `noite`, `entardecer`,
`amanhecer`, `nublado`, `lembranca`, `alerta`, `escuro` (§9; o `palco*.json > luzes` acrescenta).

### 5.2 `@foco [COD|instância] [forca=f] [cor=#RRGGBB] [ms]` / `@foco fim [ms]`

Vinheta radial (transparente no foco, escura nas bordas) na mesma camada da luz: o foco fica sobre o item (a altura
do rosto: 30 % da caixa a partir do topo) ou no centro do palco.

```vnr
// exemplo: luz
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda
@luz entardecer 1200
> O sol baixa.
@luz noite
> Escureceu.
@foco ANA forca=0.7
ANA: Quem está aí?
@foco fim
@luz fim
> Amanheceu.
```

### 5.3 `@lampejo <alias> [ms] [tom=sepia|cinza]`

Tela cheia de lembrança: a imagem com operação de cor assada pelo build (`duotone` sépia, ou `grayscale`) e uma
vinheta, entrada e saída próprias (esmaecer de 250 ms; total `ms`, padrão 1500) marcadas `intensity: 'flash'`
("Reduzir flashes" pula), num passo que segue sozinho — **não para o Auto** e **não marca a galeria** (ao contrário
de `@tela` com `marcarVistos`). Depois do passo, some.

```vnr
// exemplo: lampejo
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda
ANA: Eu já estive aqui.
@lampejo ilustracao_praia 1800
ANA: Foi num verão.
```

## 6. Quadros, medidores, troca e texto

### 6.1 `@quadro <nome> "texto com {expressões}" [em=x%,y%,l%,a%] [modelo=…]` / `@quadro <nome> fim`

Rótulo da F6 (`control: label`) com template: as `{expressões}` usam os nomes do roteiro (ponto vira `__`, as
funções do formato valem — `len()`, `join(lista, ", ")` do S0…); `visto()` não vale aqui (erro). O runtime reavalia
a cada mudança de variável. Padrão: canto de cima à direita, modelo `datilografado`.

### 6.2 `@medidor <expressão> max=<expr> [min=] [segmentos=n] [rotulo="{…}"] [cor=] [fundo=] [direcao=] [em=]` / `@medidor <expressão> fim`

Barra/contador da F6 (`control: meter`). `segmentos=` faz pílulas/corações; `rotulo=` é um template por cima.

```vnr
// exemplo: quadro
@cena praia
@var pinhas = 0
@fundo fundo_praia
@quadro pinhas "Pinhas: {pinhas} de 5"
@medidor pinhas max=5 segmentos=5 em=3%,3%,25%,5%
> Vamos procurar.
@var pinhas += 1
> Achei uma!
@quadro pinhas fim
@medidor pinhas fim
> Chega por hoje.
```

### 6.3 `@troca <instância> <alias> [transição] [ms]` / `@texto <instância> "texto" [transição] [ms]`

Troca a imagem (ou o texto) da MESMA instância — sobrescrita no slide, sem recriar o objeto; a transição padrão da
troca de imagem é Morph 600 ms (o Morph esmaece a imagem velha na nova). Personagem troca pela `@expr`.

```vnr
// exemplo: troca
@cena rua
@fundo fundo_rua
@objeto imagem tabuleta_vermelha em=70%,20% como=tabuleta
@objeto texto "Aguarde" em=10%,10%,30%,10% como=cupom
> Esperando.
@troca tabuleta tabuleta_verde dissolver 500
@texto cupom "Entre"
> Pode passar.
```

## 7. Parâmetros de transição e de entrada (atributos)

| Atributo                                                                     | Em                                   | Faz                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `direcao=esquerda\|direita\|cima\|baixo\|dentro\|fora\|horizontal\|vertical` | `@fundo`, `@tela` (com `transicao=`) | `Transition.dir`                                                                                                                                                                                                   |
| `pelo-preto=sim\|nao`                                                        | `@fundo`, `@tela`                    | `Transition.throughBlack`                                                                                                                                                                                          |
| `morph=objeto\|palavra\|letra`                                               | `@fundo`, `@tela`                    | `Transition.morph`                                                                                                                                                                                                 |
| `entra=<filtro>[:<direção>][:<ms>]`                                          | `@entra`, `@objeto`, `@fx`           | entrada com `animEffect` (`esmaecer`; `apagar:esquerda\|direita\|cima\|baixo`; `circulo\|caixa\|losango:dentro\|fora`; `barras:horizontal\|vertical`) — os filtros que o runtime desenha (`RENDERED_ANIM_FILTERS`) |
| `letra=<ms>` / `palavra=<ms>`                                                | `@objeto texto`                      | a entrada do texto anda por letra/palavra (`Effect.iterate`); sem `entra=`/`anim=`, ganha um esmaecer                                                                                                              |

Parâmetro de transição numa diretiva sem `transicao=` = aviso `vitrine.transicao` (não há transição a completar).

```vnr
// exemplo: transicao
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda entra=apagar:esquerda:700
> De manhã.
@fundo fundo_praia transicao=empurrar 700 direcao=esquerda
@objeto texto "Praia" em=10%,10%,30%,10% letra=40
> Na praia.
@tela ilustracao_praia transicao=esmaecer pelo-preto=sim
> Lembrança.
```

## 8. Texto, vaga e menu (pedidos do jogo de teste)

### 8.1 PE09 — `cor=`, `tamanho=`, `modelo=` em `@objeto texto` e `@botao`

`cor=#RRGGBB` e `tamanho=<pt>` valem para a linha (o estilo do `palco*.json` continua sendo o dado do jogo); `modelo=`
aplica um estilo da biblioteca da vitrine (§9: `diario`, `cupom`, `mural`, `quadrinho`, `datilografado`, `jornal` —
fonte livre, cor, fundo e contorno), legível sobre fundo claro e escuro pelo próprio fundo da caixa (≥ 4,5:1,
`contrastRatio` do formato, teste). O padrão legível de `@objeto texto` SEM estilo é do núcleo (F8.03a-fix).
`@texto` depois mantém a cor/tamanho.

### 8.2 PE08 — `dy=<pt|%>` em `@entra`

Desloca o personagem na vaga (sentar, abaixar-se): positivo = para baixo; `%` = da altura da imagem dele. O `@move`
mantém o deslocamento. A **estatura** por personagem (`elenco.json`) é do núcleo (F8.03a-fix, gancho (b)).
Limite de hoje: uma `@expr` ou um novo `@entra` sem `dy=` recolocam o personagem na linha dos olhos da vaga (o núcleo
recalcula a caixa) — repita o `dy=` no `@entra` (pedido de gancho à 03a-fix: o deslocamento no item).

### 8.3 PE07 — `@escolha posicao=alto|baixo|esquerda|direita` e a chave `menu` do `palco*.json`

Usa o **gancho (a) da F8.03a-fix** (`CompileContext.placeMenu`): a pilha de opções se centra numa FAIXA vertical,
com a largura e o alinhamento pedidos (margem de 4 % nas bordas). `alto` = faixa 3 %–42 % da altura; `baixo` =
36 %–70 % (acima da caixa de fala); `esquerda`/`direita` = faixa 8 %–66 %, coluna de 42 % da largura. A chave `menu`
do `palco*.json` — `{ "topo", "base", "largura", "alinhamento": "esquerda|centro|direita" }`, valores ≤ 1 = fração do
palco, > 1 = pt — vale para TODO `@escolha` (um gancho de escolha da vitrine, `registerChoiceHook`); `posicao=` na
linha vence. Sem a chave e sem o atributo, o menu sai igual a hoje (mesmos bytes, teste). Vale também para o menu
com slide próprio (`pergunta=`).

**`faixa=topo,base[,largura][,alinhamento]`** (ROTEIRO v0.4, PE18): os mesmos campos da chave `menu`, só para
ESTE `@escolha` — ex. `@escolha faixa=8%,40%,45%,direita`. Número com `%` = fração do palco; sem `%`, ≤ 1 = fração
e > 1 = pt (como a chave `menu`). `topo` e `base` são obrigatórios (base abaixo do topo, dentro de 0–100 %); a
largura e o alinhamento (`esquerda|centro|direita`, sempre o último) são opcionais — o campo omitido fica o da chave
`menu` do palco, senão o padrão do núcleo. Vence a chave `menu` e `posicao=` (em qualquer ordem na linha; o
`posicao=` sai com aviso "sem efeito"). Valor inválido = erro na linha. Usa o mesmo gancho (`placeMenu`): nenhum
campo novo no formato.

**`pilha=topo|centro|base`** (ROTEIRO v0.6, PE33): onde a pilha de opções fica DENTRO da faixa — `topo` = a pilha
inteira encostada no alto da faixa, `base` = no pé, `centro` = centrada (o de sempre) — e, no jogo, onde as opções
VISÍVEIS se reempilham quando alguma está escondida pela condição (`ChoiceMenu.align`: `top`/`bottom`/`center`; sem
ele, centradas onde a pilha inteira estava, PE23). Um menu "no alto, longe dos rostos" fica no alto também com
opções escondidas: ex. `@escolha faixa=0%,46% pilha=topo`. A chave `menu` do `palco*.json` aceita o mesmo campo
(`"pilha": "topo"`) para todo `@escolha`; o `pilha=` da linha vence. Combina com `posicao=` e `faixa=`. Valor
desconhecido = erro na linha; no `menu.pilha` do `palco*.json`, é ignorado (pilha centrada), como os outros campos
de `menu` (`alinhamento`…). Sem o atributo e sem o campo: os mesmos bytes (sem `align` no projeto).

```vnr
// exemplo: menu
@cena parque
@fundo fundo_parque
@entra ANA expr=neutra em=esquerda
@entra CAIO expr=neutra em=centro
@entra LIA expr=neutra em=direita dy=8%
ANA: Para onde?
@escolha posicao=alto
  * Praia -> #praia
  * Canoa -> #canoa
#praia
> Praia.
-> #fim
#canoa
> Canoa.
#fim
> Fim.
```

## 9. Predefinições e o `palco*.json`

Todas usam SÓ fontes livres de `@vnbobo/fonts` (nunca as da Microsoft/Monotype). O `palco*.json` acrescenta ou
substitui pelo nome — os estilos de um jogo continuam DADO do jogo:

| Chave do `palco*.json` | Forma                                                                                                        | Usada por            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------- |
| `luzes`                | `{ "<nome>": { "cor": "#RRGGBB", "opacidade": 0.4 } }`                                                       | `@luz`               |
| `estilosVitrine`       | `{ "<nome>": { "fonte", "tamanho", "cor", "negrito", "italico", "fundo", "borda", "larguraBorda", "rot" } }` | `modelo=`, `@quadro` |
| `cartoes`              | `{ "<nome>": { "titulo": estilo, "sub": estilo, "faixa": { "cor", "altura" } } }`                            | `@cartao`            |
| `carimbos`             | `{ "<nome>": estilo }`                                                                                       | `@carimbo`           |
| `menu`                 | §8.3                                                                                                         | todo `@escolha`      |

Embutidos: luzes `noite`, `entardecer`, `amanhecer`, `nublado`, `lembranca`, `alerta`, `escuro`; estilos
`diario` (Comic Relief), `cupom` (Barlow Condensed), `mural` (Archivo Black), `quadrinho` (Anton), `datilografado`
(Cascadia Mono), `jornal` (EB Garamond); cartões `padrao`, `claro`; carimbos `padrao`, `verde`.

## 10. Também feitas (da lista "cortável")

- **`@cartao "título" [sub="…"] [modelo=] [ms]`** — faixa + título + subtítulo num passo próprio (entra, fica, sai).
- **`@carimbo "texto" [em=] [modelo=] [como=]`** / `@carimbo <como> fim` — texto girado com contorno e entrada de
  "batida" (`intensity: 'motion'`).
- **`@multidao a,b,c area=x%,y%,l%,a% n=8 semente=42 [como=] [altura=]`** / `@multidao <como> fim` — N figurantes
  sorteados com semente (mesma semente = mesmos bytes; sem `semente=` vale a semente 1), perspectiva pela altura (mais embaixo = maior), de trás para
  a frente, camada `multidao`; o nome do grupo vale em `@anima`. **`@enxame <alias> … [tamanho=]`** — o mesmo na
  camada `efeitos`, com tamanho e giro sorteados. (Sem curinga de alias: o contrato de extensão não lista o catálogo.)
- **`@recorte <alias> regiao=<nome>|x%,y%,l%,a% como=<nome> [em=]`** — objeto imagem com `image.crop`.
- **`@impacto <ms>`** — a caixa de fala aparece `ms` depois (`hideBoxFor`).

```vnr
// exemplo: extras
@cena praia
@fundo fundo_praia
@cartao "Capitulo 2" sub="Domingo de manha" 2000
@multidao catavento_a,catavento_b area=0%,10%,100%,30% n=6 semente=42 como=cataventos
@enxame vagalume_a area=0%,0%,100%,20% n=12 semente=7
@carimbo "OK" como=ok
@recorte fundo_parque regiao=chafariz como=recorte1 em=60%,10%,30%,20%
@impacto 500
> Um domingo.
@multidao cataventos fim
> Fim.
```

## 11. Para a F9 (cortáveis não feitas, com o motivo)

| Item                                                                              | Motivo                                                                                                                     |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `@decoracao` (conjunto declarado no palco)                                        | precisa listar instâncias de uma predefinição com camadas; sem pedido do jogo de teste                                     |
| `@plano` (conjuntos de vagas, contracampo)                                        | troca de vagas em bloco com `breakSlide` funciona com vários `@move`; o atalho fica para quando houver uso                 |
| âncoras por sprite (`em=ANA:cabeca`) e postura (`desloca=`/`escala=` no `@entra`) | o item do personagem é recolocado pelo núcleo a cada `@expr`; precisa do gancho do deslocamento no item (pedido)           |
| `icone=` e `em=` nas linhas de opção                                              | a opção é montada pelo núcleo depois dos atributos; precisa do gancho (a) da 03a-fix (posição do menu) estendido por opção |
| curinga de alias na `@multidao` (`figurante_*`)                                   | o contrato de extensão não lista o catálogo                                                                                |
| emissor contínuo, desfoque/dessaturação de camada, máscara animada, tela dividida | F8_DESENHO §3.12 (já eram da F9)                                                                                           |

## 12. Constantes (`VITRINE_CONFIG`)

`moveMs` 800 · `cameraMs` 2000 · `animaMs` 600 · `veuMs` 800 · `lampejoMs` 1500 (entrada/saída 250) · `cartaoMs`
2500 (entrada/saída 400) · `entradaMs` 500 · `minTargetPt` 66 · aro `#FFFFFFB3` 2 pt tracejado · `@luz` com cor solta
0,35 · `@foco` 0,6 · sépia `#2B1D10` → `#F3E6C8`, vinheta `#1A1208` 0,55 · multidão: escala 0,55–1, altura 260 pt;
enxame: escala 0,5–1,1, giro ±25°.

## 13. Registro de versões

- **vitrine v1 (26/10/2026)** — primeira versão: §3–§10.
- **vitrine v1.1 (28/10/2026)** — correção: regiões em `%` de `@alvo` e `ate=` da `@camera` validadas (mínimo 1 %,
  dentro de 0–100 %); aviso `vitrine.alvo` para alvos sobrepostos; §2 no estado ligado; semente padrão documentada.
- **vitrine v1.2 (29/10/2026; ROTEIRO v0.4)** — acréscimo: `@escolha faixa=` (§8.3, PE18); sem usar, os mesmos bytes.
- **vitrine v1.3 (30/10/2026; ROTEIRO v0.6)** — acréscimo: `@escolha pilha=` e `menu.pilha` (§8.3, PE33); sem usar,
  os mesmos bytes.
