# Como usar o VNbobo — jogar, criar e publicar

> Guia para o **Erick** e para o **amigo do JANTAR**. Passo a passo, com os comandos exatos e o que deve
> aparecer na tela. Nomes de botões e menus conferidos no editor e no jogo de verdade (Edge, 22/10/2026; as seções
> 2.10, 2.12–2.14 e 4.4 também no pacote portátil, no fechamento da F7).
> O Erick manda este arquivo para o amigo junto com o pacote portátil (seção 4.2).

**Quem faz o quê**

- **Erick** tem a pasta do VNbobo com tudo instalado. Onde este guia mostra um comando (`npm …`,
  `node …`), é para digitar no **terminal** aberto dentro dessa pasta.
- **O amigo do JANTAR** não digita comando nenhum: ele recebe o **pacote portátil** e **este guia**
  (seção 4.2), lê a seção 4.3 antes de abrir o zip, abre com dois cliques e faz o resto pelo editor
  (seções 2, 3.4 e 5).

**Sumário:** [0. Abrir o terminal](#0-abrir-o-terminal-só-o-erick) ·
[1. Jogar](#1-jogar-os-jogos-importados) · [2. Editor](#2-usar-o-editor) ·
[3. Publicar](#3-publicar-na-internet) · [4. Pacote portátil](#4-pacote-portátil-para-o-amigo) ·
[5. Problemas comuns](#5-problemas-comuns) · [6. O que mudou](#6-o-que-mudou-em-relação-ao-powerpoint) ·
[7. Lógica e scripts (F6)](#7-lógica-sem-código-e-scripts-f6) ·
[8. Jogo em texto e pacote Windows (F8)](#8-jogo-escrito-em-texto-e-pacote-para-windows-f8) ·
[9. Editor no navegador](#9-editor-no-navegador-sem-baixar-nada)

---

## 0. Abrir o terminal (só o Erick)

1. No Explorador de Arquivos, abra a pasta do VNbobo (a que tem o `README.md`).
2. Clique com o botão direito num espaço vazio da pasta › **Abrir no Terminal**.
3. Digite os comandos deste guia e aperte Enter.

- Não precisa instalar nada: tudo já está instalado.
- Alguns comandos **ficam rodando** (a prévia, o editor). Para parar: clique no terminal e aperte **Ctrl+C**.
- Os jogos importados ficam em `local/projects/` e os sites gerados em `local/dist/`. A pasta `local/` é
  **privada**: nunca vai para o GitHub do VNbobo.
- **Depois de atualizar o código do VNbobo**, rode uma vez `npm run build` (uns 10 segundos; monta de
  novo o jogo e o editor). O editor (2.1) e o pacote portátil (4) já conferem sozinhos se a montagem
  está em dia; a prévia no celular pelo terminal com `--player-dist` (1.2) usa a da última vez, sem aviso.

Os três jogos têm um nome curto, usado nos comandos:

| Jogo           | Nome nos comandos |
| -------------- | ----------------- |
| SUB TESTE()    | `subteste`        |
| Salve a Pátria | `salve`           |
| JANTAR         | `jantar`          |

---

## 1. Jogar os jogos importados

### 1.1 No PC

```
npm run vnbobo -- preview subteste
```

**O que esperar** (uns 10 segundos): o terminal mostra `Prévia de subteste: http://127.0.0.1:5173/`.
Abra esse endereço no Edge ou no Chrome. Se a porta 5173 estiver ocupada, ele usa outra (5174…): use o
endereço que aparecer.

- Na tela: **Toque para jogar** → **Novo jogo** (ou **Capítulos**, para escolher o episódio).
- Teclado e mouse como no PowerPoint: clique ou Enter/Espaço avança; **Esc** (ou **P**) pausa.
- Troque `subteste` por `salve` ou `jantar` para os outros jogos.
- **Modo de teste**: abra o endereço com `?dev=1` no fim (ex.: `http://127.0.0.1:5173/?dev=1`) e aperte
  **F2**: painel com ir para um slide, variáveis e **Vencer minigame** (o antigo "U" do PowerPoint).
- Para parar a prévia: **Ctrl+C** no terminal.

### 1.2 No celular (mesma rede Wi-Fi)

Jeito mais fácil: pelo editor, **Apresentação de Slides › Jogar no Celular** (QR code, seção 2.9).

Pelo terminal:

```
npm run vnbobo -- preview subteste --host --player-dist packages/player/dist
```

**O que esperar:** além do endereço do PC, aparece uma linha
`na rede local (celular): http://192.168.x.x:5173/`. Digite esse endereço no Chrome do celular.
(`--player-dist` faz o celular receber o jogo já montado, igual ao publicado. É o jogo montado da última
vez: depois de atualizar o código do VNbobo, rode `npm run build` antes — seção 0.)

Se o celular não abrir: o celular precisa estar na **mesma Wi-Fi**; no Windows a rede tem de ser
**Privada** (Configurações › Rede e Internet › Wi-Fi › propriedades da rede › Tipo de perfil de rede ›
Rede privada); na 1ª vez o Windows pergunta sobre o **Node.js** — permita em redes privadas.

Depois de publicado (seção 3), basta mandar o link: funciona em qualquer lugar, sem o PC ligado.

### 1.3 O que o jogador vê no celular

- **Toque para jogar**: esse primeiro toque libera o **som**, pede tela cheia e deita a tela.
- **↻ Gire o celular**: o jogo é deitado (paisagem). Em pé, o jogo pausa; ao deitar de novo, toque em
  **Continuar**.
- Fala: tocar em qualquer lugar avança; o 1º toque enquanto o texto aparece completa a fala.
- **❚❚** (no canto) pausa; o botão Voltar do Android também abre e fecha a pausa.
- Pausa (**Pausado**): Continuar · Salvar · Carregar · Configurações · Sair para o título · ⛶ (tela cheia).
- **Configurações**: Pular minigames (modo história) · opções de cada minigame · Reduzir flashes ·
  volume de Música e Efeitos · Velocidade do texto (as telas novas da F8 estão na seção 1.4).

### 1.4 As telas novas do jogador (F8, 28/10/2026)

Tudo aqui é do jogador: ele muda quando quiser e o jogo lembra na próxima vez que abrir (no mesmo aparelho).

- **Título desenhado**: quando o jogo tem uma tela de título própria (feita como um slide), ela aparece no lugar da
  tela de título simples. O botão **Continuar** fica apagado até existir um jogo salvo e acende sozinho depois do
  primeiro save. O botão **Sair** só aparece onde dá para fechar o jogo de verdade (o pacote para Windows); no site ele
  some sozinho. **Esc** no título não faz nada perigoso.
- **Aviso de conteúdo**: um capítulo pode avisar antes de começar (por exemplo, "cenas com sustos"). A caixa aparece
  **uma vez por capítulo**, o jogo fica parado enquanto ela está aberta e há dois botões: **Continuar** e **Não mostrar
  avisos** (desliga os próximos; dá para religar nas Configurações). O leitor de tela anuncia a caixa.
- **Configurações › Leitura e acessibilidade**: **Opacidade da caixa de fala** (o jogo não deixa ficar transparente
  demais) · **Tela cheia** (volta sozinha ao abrir de novo, no 1º toque) · **Alto contraste** (cores fortes nas telas do
  jogo e na caixa de fala) · **Reduzir movimento** (transições viram um esmaecer simples, sem granulação animada) ·
  **Reduzir tremores** · **Vibração nos tremores** (só em celular) · **Tamanho do texto da fala** e **Ajuste fino do
  tamanho** · **Opções do jogo** (as que o autor criou, por exemplo "Reduzir conteúdo sensível": troca uma imagem mais
  forte por outra mais leve, sem mudar o texto).
- **Volume**: **Volume geral**, **Música** e **Efeitos** — só aparecem os que o jogo usa. Um jogo sem nenhum som mostra
  "Este jogo não tem áudio nesta versão" em vez das barras.
- **Auto e momentos importantes**: o Auto (no menu rápido, **⋯** no celular) avança sozinho, mas **para** nas falas
  que o autor marcou como importantes; toque para seguir.
- **Teclado** (no PC): numa apresentação comum, espaço, → e PageDown avançam e ← e PageUp voltam; em qualquer jogo,
  Enter confirma e Tab e as setas andam pelos botões.
- **Capítulos**: um capítulo ainda trancado aparece como "Capítulo 3 (bloqueado)" — o nome dele não aparece antes da
  hora. Depois que já existe um jogo salvo, o botão de um capítulo vira **Revisitar**: dá para jogar de novo um
  capítulo antigo **sem estragar o jogo salvo**. Durante a revisita o jogo **não grava** (Salvar mostra "Revisita: o
  jogo não grava agora."); no fim, ele volta para onde a revisita foi aberta e o **Continuar** abre o jogo salvo do
  mesmo jeito que estava.

---

## 2. Usar o editor

### 2.1 Abrir o editor

**Erick** (no terminal):

```
npm run editor
```

(É o mesmo que `node packages/editor/launcher/vnbobo.ts`.)

**O que esperar:** o terminal mostra `VNbobo — editor`, `Endereço: http://localhost:5177/` e
`Projetos: …\local\projects`, e o Edge abre uma **janela própria** do editor. Deixe o terminal aberto
enquanto usa; feche-o (ou Ctrl+C) só depois de salvar e fechar o editor.

- Se o código do VNbobo mudou, ele monta o editor de novo sozinho antes de abrir (o terminal mostra
  `Construindo o editor (produção)…`, poucos segundos). `npm run editor -- --rebuild` força a montagem.
- Se a janela preta de ANTES da atualização ainda estiver aberta, o terminal diz "Já há um VNbobo de OUTRA versão
  aberto em …: a janela preta antiga (de antes de atualizar)" e não abre nada: salve o que estiver aberto nele, feche
  aquela janela preta e rode `npm run editor` de novo. (Com a MESMA versão aberta, ele só abre outra janela.)
- **Amigo:** dois cliques em `VNbobo.cmd` (seção 4.3).

**Tela inicial:** à esquerda **Novo**, **Abrir**, **Opções**. Em **Abrir** aparecem os
**Projetos locais** (SUB TESTE(), Salve a Pátria e JANTAR, marcados "importado, em migração") com o botão
**Abrir** — e, no SUB, um botão por episódio. **Abrir pasta…** abre um projeto de outra pasta do PC.

**Atalhos** (como no PowerPoint em português): **Ctrl+B salva**, Ctrl+N negrito, Ctrl+S sublinhado,
Ctrl+Z desfaz, Ctrl+M novo slide, Ctrl+D duplica. Quem prefere os do PowerPoint em inglês (Ctrl+S salva):
**Arquivo › Opções › Teclado**.

### 2.2 Criar um jogo novo pelo modelo

1. **Novo** › **Novela visual**.
2. Em **Nome do jogo**, escreva o nome (ex.: `Meu Jogo`).
3. Clique em **Criar**. (Ou **Criar numa pasta do computador…** para escolher outra pasta.)

**O que esperar** (menos de 1 segundo): o editor abre com 5 slides prontos — **Abertura** (título e
"Toque para começar"), **Primeira fala** (Ana), **Segunda fala** (Beto), **Escolha** (dois botões) e
**Fim**. Os textos dos slides explicam o que fazer.

- O jogo fica em **Projetos locais**, numa pasta com o nome dele (Erick: `local\projects\meu-jogo`;
  amigo: `Documentos\VNbobo\meu-jogo`).
- **Salvar: Ctrl+B** (ou **Salvar**, no canto de cima). Enquanto há algo sem salvar, o título da janela
  mostra "•" e a barra de baixo diz "Alterações não salvas".

### 2.3 Escrever falas (aba Fala)

1. Clique num slide de fala na lista da esquerda.
2. Embaixo do slide, clique na aba **Fala** (ao lado de **Anotações**) e escreva a fala na caixa.
3. **Enter = próxima fala**: o editor cria o slide seguinte com a caixa vazia e o mesmo personagem; é só
   continuar escrevendo. **Shift+Enter** quebra a linha dentro da mesma fala.
4. **Trocar quem fala:** **Ctrl+1** (1º personagem), **Ctrl+2** (2º)… — ou clique no nome, na aba Fala,
   ou em **Jogo › Falante ▾**. Muda de uma vez o nome na etiqueta, as cores da caixa e do ▶.

- **Personagens:** **Jogo › Personagens** — nome, cor, **Ícone…** e **Novo personagem**. A ordem da lista
  é a dos atalhos Ctrl+1, Ctrl+2…
- Nos jogos importados, a caixa de fala ainda não é reconhecida: clique com o botão direito na caixa ›
  **Marcar como Caixa de Fala** (e na etiqueta do nome › **Marcar como Nome do Falante**).
- Para ver o texto aparecendo letra a letra, teste com F5 (seção 2.8).

### 2.4 Escolhas (botões que levam a lugares diferentes)

1. Selecione o botão (no modelo: "Ir ao parque" no slide **Escolha**).
2. Aperte **Ctrl+K** (ou **Inserir › Link**).
3. Na janela "Colocar neste documento — ao tocar/clicar no objeto, ir para:", escolha o slide de destino
   na lista (com miniatura, número e nome; a caixa "Procurar por texto, nome ou número" filtra) › **OK**.

- O destino fica preso ao slide escolhido: inserir slides no meio não muda para onde o botão leva.
- Quando um slide de fala ganha botões para destinos diferentes, ele vira um **menu** (tocar fora dos
  botões não avança mais). A barra de baixo avisa; Ctrl+Z desfaz.
- Botão novo: **Inserir › Formas** (arraste no slide), escreva o texto e use Ctrl+K.
- "Conversar e voltar para cá": **Jogo › Configurações de Ação** › **Ir e voltar**.

### 2.5 Variáveis sem código (placar, pontos, itens)

> Placar que aparece em TODOS os slides do capítulo, mochila, regras, temporizadores e scripts: **seção 7** (F6).

**Criar a variável:** **Jogo › Variáveis** › **Nome** (ex.: `Pontos`), **Tipo** (Número, Texto, Sim/Não ou Lista
(itens)), **Valor inicial** › **Adicionar**. A grade embaixo lista as variáveis ("Vale para: Jogo todo / Este capítulo").

**Mostrar na tela:** **Inserir › Rótulo de Variável** › escolha a **Variável** e o **Texto do rótulo**
(ex.: `Pontos: {Pontos}` — o `{Pontos}` vira o valor) › **Inserir** › clique ou arraste no slide.

**Somar quando tocar num botão:**

1. Selecione o botão › **Inserir › Ação** (ou Jogo › Configurações de Ação — o painel à direita).
2. Marque **Mudar variável:** — já vem "Somar 1 em" a variável que você criou, ligou a um Contador ou escolheu por
   último (com uma só, ela); troque a variável, a operação ou o valor ali.
3. Mais de uma ação ou ordem diferente: **Mais ações (lista)** › **Adicionar ação…** › **Mudar variável…**.

**Condição:** em cada linha de ação há o campo **Quando** (começa em **Sempre**). Troque para
**Uma variável…** e monte, por exemplo, `Pontos` · **é pelo menos** · `3`: a ação só acontece quando a
condição vale. Também há **Já visitou o slide…**, **Já visitou os slides…** (vários de uma vez — o "visitou A, B e C"
de um hub; **Adicionar slide…** põe mais um) e, na lista de ações, **Se… senão**.

### 2.6 Música de fundo

1. Selecione o slide onde a música começa.
2. **Inserir › Áudio** › escolha o arquivo (mp3, ogg, wav ou m4a).
3. Na aba **Reprodução**, clique em **Reproduzir em Segundo Plano**, escolha **até qual slide** ela toca
   (opção "Parar a música depois do último slide") › **OK**.

**O que esperar:** a barra de baixo diz `Música de fundo "<arquivo>": do slide 2 ao 6 (Ctrl+Z desfaz).`
Todas as músicas do jogo: **Jogo › Músicas**. Música de um slide só: **Transições › Intervalo › Música do
Slide ▾**.

### 2.7 Animações e transições

- **Animação:** selecione o objeto › **Animações › Adicionar Animação ▾** › Entrada (Aparecer, Esmaecer,
  Voar para Dentro, Zoom, Máquina de Escrever…), Ênfase (Girar, Gangorra) ou Saída (Desaparecer,
  Esmaecer, Voar para Fora). Ajuste **Iniciar**, **Duração** e **Atraso**. O **Painel de Animação**
  mostra a ordem (**Reproduzir Tudo**, **Mover Antes**/**Mover Depois**).
- Num slide de fala o toque completa a fala, então animação "Ao Clicar" não dispara com o toque — o
  Painel de Animação avisa (animação nova ali já começa "Após o Anterior").
- **Gatilho** (animação que toca quando o jogador toca num objeto — "o baú abre ao tocar nele"): selecione a
  animação › **Animações › Gatilho ▾ › Ao Clicar em** › escolha o objeto. **Gatilho ▾ › Na Sequência de Cliques**
  volta ao normal. Num slide que avança "Ao tocar em qualquer lugar", o objeto do gatilho ganha **Recebe Toque**
  sozinho (tocar nele dispara a animação e não avança); se alguém tirar, o **Verificar Jogo** avisa.
- **Transição:** aba **Transições** (galeria, **Duração**, **Aplicar a Todos**). Slide que passa sozinho
  depois de um tempo (o antigo "Avançar após" do PowerPoint): no grupo **Intervalo**, marque **Após:** e
  escreva o tempo ao lado (mm:ss,00).
- **Ao clicar com o mouse** (Transições › Intervalo; também na aba Slide das Configurações de Ação): o "Ao clicar
  com o mouse" do PowerPoint — tocar no fundo do slide avança. Só vale num jogo que NÃO é quiosque (uma apresentação
  importada comum); no quiosque (o padrão dos jogos) fica desligado, com o motivo na dica.
- **Apresentação importada que não é quiosque:** cada toque (ou clique) mostra a próxima animação **Ao Clicar**, como
  no PowerPoint; só quando não sobra nenhuma é que o toque troca de slide.

### 2.8 Testar no PC (F5)

- **F5** = do começo do capítulo · **Shift+F5** = do slide atual · **Apresentação de Slides › Do Começo
  do Jogo** = pela tela de título, como o jogador.
- **Ver como Celular** = o jogo numa moldura do tamanho de um celular deitado; avisa se algum texto
  ficou pequeno demais (menos de 12 px).
- Barra de cima da prévia: **Pausa**, **Depuração**, **Ver como celular**, **Fechar (Esc)**. O Esc volta
  ao editor no slide onde a prévia parou.
- A prévia não salva nada e não mexe nos saves dos jogadores.

### 2.9 Testar no celular (QR code)

1. **Apresentação de Slides › Jogar no Celular**.
2. Aponte a câmera do celular para o código (o celular na **mesma Wi-Fi** do PC).
3. Quando o celular abre, a janela mostra **Celular conectado ✓**.

- Pode continuar editando: o celular recarrega sozinho a cada mudança, **sem salvar**. A exceção é
  **imagem ou som novo**: só aparece no celular depois de salvar (**Ctrl+B**, ou **Salvar agora** no
  aviso da janela).
- A prévia na rede fecha quando a janela fecha (**Fechar**; **Recolher** só a esconde).
- As **Anotações** dos slides não vão para o celular (nem para o site publicado): só você as vê no editor.
- O que o site publicado não leva (imagem EMF/WMF, vídeo WMV, som MIDI — o Verificar Jogo avisa) também não vai para o
  celular: lá aparece como no site (o vídeo só com a imagem parada, a imagem vazia).
- Se o Windows estiver com a rede **PÚBLICA**, a janela avisa e ensina a trocar para **Privada**; depois
  feche e abra a janela de novo. Sem conexão em 20 s, ela mostra "O celular não abriu?" com o resto
  (firewall, isolamento de clientes do roteador, outros endereços).

### 2.10 Verificar e publicar o jogo

1. **Jogo › Verificar Jogo**: lista links quebrados, botões pequenos para o dedo, textos que não
   cabem… Clicar num item leva ao objeto. "Tudo certo para publicar." = pronto. O grupo **Imagens, sons ou vídeos
   que o navegador não mostra** lista o que veio do PowerPoint num formato antigo (EMF/WMF, WMV, MIDI): na internet
   eles não aparecem — troque por PNG, MP3 ou MP4.
2. **Jogo › Publicar** (ou **Arquivo › Publicar**): salva e gera o **site** do jogo. Na faixa, o Publicar é o globo
   do grupo **Verificar e Publicar** (o último da guia Jogo), com o rótulo **Publicar ▾**: o globo publica; a setinha
   abre os destinos (**Publicar em**) e as **Contas de publicação**.

**O que esperar:** `Site gerado` com o número de arquivos e o tamanho, a pasta do site e os botões
**Abrir pasta**, **Testar no navegador** (abre o site como se já estivesse na internet), **Exportar .zip**
e, embaixo, **Colocar na internet** (seção 3). Onde o site fica: Erick `local\dist\<jogo>`; amigo
`Documentos\VNbobo - publicados\<jogo>`.

- Imagem no link do WhatsApp/Discord: escolha uma capa em **Jogo › Tela de Título** (e veja a seção 3.6).

**Publicar direto na internet (1 clique + a confirmação).** Enquanto nada foi configurado, o Publicar faz o de
sempre ("Só gerar a pasta"). Para publicar direto no GitHub Pages (ou Cloudflare, Vercel, pacote do itch.io, .zip):

1. Uma vez: na faixa, a seta de **Publicar ▾** (Jogo › Verificar e Publicar) › **No GitHub Pages** — ou, na janela do
   Publicar, **Mudar destino ▾** (ou "Publicar em…" pela caixa **Pesquisar comandos**) › siga os 3 passos (criar o repositório, criar o token — o formulário do GitHub já vem
   preenchido —, colar o token) › **Salvar destino**. O token fica guardado **cifrado pelo Windows** neste PC; a
   página do editor nunca o vê de volta. Depois de colar, use **Limpar a área de transferência**.
2. Daí em diante: **Jogo › Publicar** gera o site e para numa **confirmação** que mostra o DESTINO (conta e
   repositório), o endereço, se o site fica escondido dos buscadores, quantos arquivos mudam e quanto vai pela
   rede. Só **Publicar agora** envia. Salvar, o salvamento automático e reabrir a janela nunca publicam.
3. **No ar ✓** mostra o link, **Copiar link** e o **QR do site**; o **Jogar no Celular** passa a mostrar também a
   "Versão publicada".

**Pacote do itch.io com muitas imagens** (depois da F8, PE43). O itch.io aceita no máximo **1.000 arquivos** num jogo
HTML. Quando o jogo passa disso, o pacote do itch.io (Publicar no itch.io, ou `vnbobo export --itch`) **agrupa as
imagens dos slides em poucos arquivos** ("pacotes" de ~0,5 MB) sozinho — sem perder nem mudar nenhuma imagem: o
resumo diz "Imagens agrupadas: N arquivo(s) em P pacote(s) (X arquivos no pacote)." O site do GitHub/Cloudflare/
Vercel e o .zip comum não mudam. Ficam fora dos pacotes as músicas, sons, vídeos, fontes, as miniaturas dos saves,
imagens maiores que 1 MB e as imagens usadas fora dos slides (tema, tabelas). Se ainda assim passar de 1.000, o
VNbobo recusa ANTES de gravar e diz o que fazer; se algum slide troca a imagem por expressão, a mensagem cita esse
slide (troque por imagens fixas, diminua o jogo ou publique no GitHub Pages/Cloudflare). Pela linha de comando:
`--agrupar-midia` agrupa sempre, `--sem-agrupar` nunca.

Desde os pedidos PE47–PE50 (31/10), o pacote do itch.io também:

- **agrupa por capítulo, na ordem em que as imagens aparecem**: "Baixar capítulo" (tela Capítulos) baixa só os pacotes
  daquele capítulo, sem trazer imagens de outros. Uma imagem usada em vários capítulos vai para um pacote desses
  capítulos (ou fica solta, se for uma só);
- **agrupa as poses e retratos das personagens** que as falas mostram (`sprites` e `icon`). Fica solta só a pose
  que nenhuma fala usa. O resumo do export diz quantas imagens ficaram soltas e por quê, por exemplo "Imagens soltas:
  3 (120 KB) — grande: 1, compartilhada: 1, fora-dos-slides: 1.";
- **em rede lenta** (celular no 3G/4G fraco), o slide não espera todos os pacotes: depois de no máximo ~8 s ele entra
  e cada imagem aparece com o esmaecer quando o pacote dela chega (nunca pela metade). Num menu (o título desenhado,
  Carregar), o toque em Continuar/Carregar mostra "Carregando…" em menos de 1 s e os outros botões da tela ficam
  parados até o jogo entrar (um segundo toque não começa outra carga);
- leva o `retained.json` (vazio): o jogo não mostra mais o erro 404 desse arquivo no console.

Para usar: **exporte de novo** para o itch.io (`vnbobo export --itch` ou Publicar no itch.io) e suba o zip novo.

Desde os pedidos PE51–PE53 (31/10):

- **rede lenta sem retângulo azul**: enquanto o pacote de uma imagem não chega, o lugar dela fica VAZIO (antes era
  um retângulo azul do tamanho da imagem). O FUNDO do slide (a imagem de fundo, ou uma imagem que cobre a tela) baixa
  primeiro e o slide só entra — com a fala e o ▶ — quando ele já está na tela; até lá fica o "Carregando…". As outras
  imagens (personagem etc.) aparecem com o esmaecer quando chegam;
- **"Carregando…" também no meio do jogo**: tocar num botão de um slide comum que leva a uma parte ainda não baixada
  (ex.: o "Começar" de um aviso) mostra "Carregando…" depois de 1 s parado, até o slide seguinte entrar. Em rede
  normal o sinal não aparece;
- **"Baixar capítulo" sem os extras**: baixa o capítulo e só o caminho de volta ao menu (o título e o slide do menu
  que abre o capítulo) — não mais a galeria, as cenas extras e os créditos inteiros. A pergunta diz quanto é de cada
  parte: "Baixar 520 KB para jogar sem internet? (capítulo 425 KB + volta ao menu 95 KB; use o Wi-Fi se puder)" (só
  o capítulo, quando a volta ao menu já está guardada). Sem internet, abrir os extras/galeria que nunca abriram nesse
  celular mostra o aviso "Sem conexão: esta parte do jogo ainda não foi baixada…" (um "Baixar extras e galeria" à parte
  ainda não existe);
- o resumo do export não lista mais o `game/retained.json` em "Fica fora do envio": diz "game/retained.json: vazio
  (nenhum pedaço retido)".

Para usar: **exporte de novo** e suba o zip novo. Capítulos baixados antes continuam valendo.

Desde o pedido PE54 (02/11):

- **fundo dentro de um grupo também segura a fala**: em rede lenta, um slide cujo fundo é uma imagem DENTRO de um
  grupo (ex.: um grupo "palco" do tamanho da tela, ou um pouco maior, com fundo + personagens + efeitos para tremer ou
  aproximar tudo junto) agora espera esse fundo como esperava a imagem de fundo solta: o "Carregando…" fica até o
  fundo estar na tela, e só então entram a fala e o ▶. Vale em qualquer nível de grupo, com a posição, o tamanho, o
  espelho e a rotação do grupo; se há dois fundos no mesmo lugar (um oculto, para trocar depois), conta o visível;
- **CG grande também espera**: uma imagem grande que não é fundo (uma CG que cobre pelo menos 40 % da tela; só a
  maior do slide) também segura a fala em rede lenta, sem passar do mesmo limite de espera (nunca mais que ~16 s);
  personagens e imagens menores continuam aparecendo com o esmaecer quando chegam. Em rede boa nada muda.

Para usar: **exporte de novo** e suba o zip novo. Saves e capítulos baixados antes continuam valendo.

Desde o pedido PE55 (07/11):

- **fundo solto também segura a fala**: em rede lenta, o fundo (ou a CG grande) que NÃO está num pacote — a imagem
  "compartilhada" entre capítulos no zip do itch.io, ou qualquer imagem no site comum (Publicar sem pacotes) — agora
  segura o "Carregando…" como a de pacote: a fala e o ▶ só entram com ela na tela, sem passar do mesmo limite (~16 s).
  A imagem é baixada uma vez só;
- **Carregar e Continuar usam a imagem do save**: se o save trocou o fundo (ação "trocar imagem"), é essa que segura a
  fala, não a do slide original;
- **imagem que entra por efeito num clique não segura mais**: um fundo/CG com efeito de ENTRADA disparado por clique
  (ou com "visível quando" falso no momento) não faz a 1ª fala esperar por ela. Efeitos de entrada que tocam sozinhos
  na abertura do slide continuam contando.

Para usar: **exporte de novo** (o site comum também). O formato dos pacotes não mudou: saves, capítulos baixados e
sites antigos continuam valendo.

- O repositório guarda **só a versão atual** (uma foto retirada sai do histórico). **Esconder dos buscadores** vem
  ligado: o site não aparece no Google, mas quem tem o link joga igual.
- **Contas de publicação** (**Arquivo › Contas de publicação**, a seta de **Publicar ▾**, a Pesquisar comandos ou a
  barra da janela do Publicar): as contas deste PC, com a validade do token e **Esquecer**. Aberta por cima da janela
  do Publicar, **Fechar** (ou Esc) volta para ela.
- Escolher um destino na seta de **Publicar ▾** só abre a janela do Publicar nele — nada é enviado sem **Publicar
  agora**. Para mudar o repositório ou o domínio de um destino já pronto: na janela do Publicar, **Mudar destino ▾** ›
  **Mudar a configuração deste destino…**.
- **Domínio próprio (GitHub Pages):** o VNbobo só **liga** ou **troca** o domínio — nunca o desliga sozinho. Com o
  campo **Domínio próprio** vazio, o domínio que o repositório já tem (ligado no GitHub ou numa publicação de antes)
  **continua**, e a confirmação avisa ("O domínio próprio …, ligado no GitHub, continua"). Para **desligar** o domínio, é no GitHub:
  **Settings › Pages › Custom domain › Remove**.

**Peso do site e música.** A música é o que mais pesa para quem joga pelo celular (dados móveis):

- **No PC do Erick**, o Publicar (e o `npm run vnbobo -- build <jogo>`) converte músicas e efeitos para
  **AAC** (arquivos `.m4a`, que tocam no Android e no iPhone), sem mudar recortes, laços nem volumes. Medido:
  SUB 174 → 140 MB, JANTAR 31 → 27 MB, Salve 12,6 → 12,0 MB; o "Baixar capítulo" do ep2 pede 72 MB (antes 91).
  O 1º Publicar de um jogo com muita música demora mais: no SUB, de 1 a 2 minutos para imagens e músicas,
  conforme o PC (medido: 51 s com o PC livre, 2 min com o PC ocupado). Os seguintes só convertem o que
  mudou (SUB: de 3 a 6 s). Música que já é pequena fica como está.
- **No pacote portátil (amigo)** a música vai **como está**, sem converter: o pacote não leva o conversor
  (o ffmpeg, um programa de 80 MB com outra licença). O jogo funciona igual, só fica mais pesado para
  baixar, e o Publicar avisa: "A música foi publicada sem compressão (…): este computador não tem o
  conversor de áudio — normal no pacote portátil". Para ficar leve:
  prefira **MP3** a WAV nas músicas que inserir (3 minutos de WAV dão uns 30 MB; em MP3, uns 3 MB), ou
  mande o projeto para o Erick publicar (como na seção 4.5, ao contrário).

### 2.11 Continuar os jogos importados (SUB, Salve, JANTAR)

Abra pelo **Projetos locais**. Eles aparecem como **"importado, em migração"**: corrigir textos, links e
posições é seguro (fica guardado mesmo se o jogo for importado de novo do PowerPoint). Criar ou apagar
slides pede **Concluir migração** — depois disso o projeto passa a ser só do editor.

### 2.12 Importar do PowerPoint (sem terminal)

1. **Arquivo › Abrir › Importar do PowerPoint…** (ou arraste a **pasta do jogo** — ou os arquivos `.pptm`/`.pptx`/
   `.ppsm` — para a tela inicial).
2. **Escolher pasta do jogo…** (recomendado: o editor acha os capítulos e a pasta `Data`) ou **Escolher arquivos…**;
   depois, o nome do jogo, as regras de importação (**Genérico — recomendado** serve para jogos novos) e **Onde salvar**
   (o padrão é a pasta de projetos do VNbobo: `Documentos\VNbobo` no pacote). **Importar** mostra o progresso (dá para
   **Cancelar**).
3. O projeto abre **"em migração"** e o **Relatório da importação** mostra os avisos por tipo (clicar leva ao slide).

O que o VNbobo faz com os recursos do PowerPoint que mais aparecem (W19):

- **Zoom de Seção/de Slide** com "Voltar ao Zoom": tocar no Zoom leva à seção e, no fim dela, o toque volta ao slide do
  Zoom (o menu). Se o último slide da seção avança sozinho ("Após"), a volta não cabe: o relatório avisa em **Link do
  PowerPoint convertido em parte** (ponha nele um botão com a ação "Voltar").
- **Apresentação personalizada** (link "Mostrar e retornar"): com os slides em sequência, vai e volta; fora de
  sequência, vai ao 1º slide dela e o relatório avisa (mesmo grupo).
- **Som ao clicar** (Configurações de Ação › Tocar som) e o **Som** das Opções de Efeito de uma animação: tocam no jogo.
  Formatos que o navegador não toca (MIDI, WMA) e vídeos WMV ficam sem som/só com a imagem parada, com aviso.
- **Formas do Slide Mestre e dos layouts** (faixa, logotipo, moldura): ainda não são importadas — o relatório diz o
  nome de cada uma; copie-as para os slides que precisam delas.
- **Rótulo ActiveX** (Label1…): entra com o texto; quando não dá para ler o texto, entra vazio com aviso.

O original **só é lido** — nunca é alterado, e o editor recusa salvar dentro da pasta do jogo. Para trazer de novo as
mudanças feitas no PowerPoint: **Reimportar do PowerPoint** (no Relatório, 1 clique; Arquivo › Reimportar; ou o
ícone de setas na barra de Acesso Rápido, no alto, que aparece enquanto o projeto está "em migração") — as edições
feitas no editor continuam.

### 2.13 Remover o fundo de uma imagem e cor transparente

Botão direito na imagem (ou a guia **Formato da Imagem › Ajustar**, ou o painel Formatar Imagem › Ferramentas de
Imagem) › **Remover Plano de Fundo**: a sugestão aparece sozinha — o que sai fica em xadrez. **Marcar Áreas para
Manter/Remover** com o mouse ou o dedo; a tolerância é automática ou escolhida. **Manter Alterações** cria uma imagem
nova (PNG com transparência) numa entrada de desfazer, mantendo recorte, cores e transparência; **Restaurar Imagem
Original** (Formato da Imagem › Ajustar) volta. **Cor Transparente…**: clique na cor (só a área ligada ao clique, se
quiser). Num projeto "em migração", o editor avisa antes e o Salvar pede Concluir migração.

### 2.14 Trocar as imagens por versões melhores (em lote)

**Trocar por versões melhores…** (botão direito numa imagem, **Jogo › Projeto**, ou pela Pesquisar comandos): **Pasta de
imagens…** ou **Arquivo do PowerPoint…** (só lidos). A janela mostra os pares — vêm marcadas só as versões que deixam a imagem do
jogo MAIOR e são bem parecidas (cor e forma); várias parecidas (expressões) vêm desmarcadas. **Aplicar** troca em todo
o projeto numa entrada de desfazer, mantendo recorte, cores e transparência; as versões antigas sem uso saem do projeto
(ou ficam, com "Manter as versões antigas"). SVG com script ou com links para fora não entra. Num projeto "em
migração", pede Concluir migração ou uma cópia.

### 2.15 Listas com marcadores e numeração

Selecione o texto › **Página Inicial › Parágrafo › Marcadores ▾** (os marcadores e as numerações 1. 2. 3., a) b) c)
e I. II. III.). Como no PowerPoint, o
marcador fica na margem da caixa e as linhas quebradas alinham com o texto (não embaixo do número). **Aumentar Nível
da Lista** / **Diminuir Nível da Lista** (Parágrafo, ou **Alt+Shift+→/←**, ou a Pesquisa: "nível", "recuo") afastam o
item; editando o texto (F2), **Tab** no começo de um item desce um nível e **Shift+Tab** sobe (no meio do texto, Tab
continua sendo tabulação). Nos jogos importados, o recuo que veio do PowerPoint fica como estava.

A **caixa de fala** (e a etiqueta do nome) não tem marcadores nem numeração: ali o grupo Parágrafo fica desligado, com
o motivo na dica. Para uma lista dentro de uma fala, use uma caixa de texto comum (Inserir › Caixa de Texto).

### 2.16 Capítulos (o jogo em partes)

1. **Novo capítulo:** na lista de slides, **Seção ▾ › Novo Capítulo…** › o título › **OK**. Ele entra depois do
   capítulo atual, com um slide em branco. Na janela:
   - **Ao terminar "<capítulo anterior>", seguir para este capítulo** (vem marcado): no fim do anterior, o jogo vai
     direto ao 1º slide deste (e o anterior conta como "concluído").
   - **Na tela Capítulos, liberar só depois de terminar "<anterior>"**: o capítulo aparece travado até o jogador
     terminar o anterior.
2. **Mudar depois:** **Seção ▾ › Renomear Capítulo…** › **Ao terminar este capítulo**: **Seguir para o próximo
   capítulo** ou a saída de sempre. A janela diz para onde o jogo vai de verdade: **Voltar à tela de título** só no
   capítulo do começo do jogo; nos outros, **Voltar ao começo do jogo (slide 1 de "Capítulo 1")**; com "Recomeçar"
   ligado no capítulo, **Recomeçar este capítulo**.

- O "Ao terminar" é do **último slide visível** do capítulo e **acompanha** os slides novos: Novo Slide, Nova Fala,
  Modo Roteiro, colar, mover, ocultar ou excluir — sempre na mesma entrada do Ctrl+Z. Um passo de movimento no fim
  (que avança sozinho) guarda a ligação até a fala seguinte. Se o fim novo for um menu (ou já tiver ações próprias),
  a ligação sai do antigo e a barra de baixo diz o que fazer.
- **Testar:** **Apresentação de Slides › Do Começo do Jogo**. A tela **Capítulos** da prévia mostra o capítulo travado
  como "(bloqueado)"; **Abrir mesmo assim (prévia)** só existe na prévia (o jogador não tem).
- **Achar um slide pelo capítulo:** **Ctrl+L** › o título do capítulo e o número (ex.: `A Travessia 50` — sem acento,
  maiúscula ou com parte do título também acha); Enter vai ao slide.
- **Fim do jogo:** quando um capítulo termina e o jogo volta à tela de título (num jogo de um capítulo só, é o fim do
  jogo), o **Continuar** não leva mais de volta ao slide do fim (antes ficava num laço fim → título → fim): com outros
  saves ele vai ao mais recente; sem nenhum, some.

### 2.17 Efeitos Artísticos e Filtro do Slide

Para deixar uma imagem com cara de desenho, pintura, foto antiga, videogame… e para dar um CLIMA à cena inteira
(lembrança, noite, terror). Tudo sem programar; o celular do jogador não fica mais lento (a imagem já vai pronta).

**Efeito numa imagem (64 efeitos — os 22 do PowerPoint e 42 novos):**

1. Clique na imagem no slide (ou numa forma preenchida com imagem; sem nada selecionado, o efeito vai na imagem de
   fundo do slide).
2. Aba **Efeitos Artísticos** (ou **Alt**, depois **Y**) › **Efeitos Artísticos ▾**. A galeria mostra a SUA imagem
   com cada efeito, por categoria (Desenho e Traço, Pintura, Textura e Material, Foto e Cinema, Desfoque e Distorção,
   Retrô e Digital, Visões Especiais, Quadrinhos e Pôster, Personagem). O "P" no canto marca os que existem no
   PowerPoint.
3. **Passe o mouse** num efeito para ver no slide (não grava nada). **Clique** para aplicar. **Ctrl+Z** desfaz.
4. **Transparência** (0 % = efeito inteiro; 100 % = imagem original) e **Ajustes do Efeito Artístico…** (abre o
   painel Formatar Imagem › Efeitos Artísticos com os controles do efeito: tamanho do pincel, força, cores…).
   Arrastar um controle mostra na hora; soltar grava.
5. **Nova Variação**: nos efeitos com "sorteio" (granulação, pinceladas, vitral…) troca o desenho do acaso.
6. **Camadas ▾**: até 3 efeitos juntos na mesma imagem (ex.: Pixel Art + Tela CRT).
7. **Comparar com o Original**: segure o botão para ver a imagem sem os efeitos (não muda nada).
8. **Redefinir Efeitos**: tira só os efeitos artísticos (brilho, contraste e cor continuam).

Também no **Formato da Imagem › Ajustar › Efeitos Artísticos ▾** (como no PowerPoint). Com várias imagens
selecionadas, o clique vale para todas (um Ctrl+Z só). Para o efeito acompanhar um personagem em todas as falas de uma
cena, use **Aplicar a** (barra de baixo) antes de clicar.

- **Personagem misterioso:** categoria **Personagem › Silhueta (Mistério)** no retrato. **Contorno de Adesivo**,
  **Aura** e **Fantasma** usam o contorno da figura (precisam de imagem com fundo transparente).
- Os pesados (Pintura a Óleo, Aquarela, Vitral, Pinceladas…) levam 1–3 segundos numa imagem grande; o editor continua
  respondendo enquanto isso. No **Publicar**, a imagem sai IGUAL à do editor (conferido pixel a pixel).

**Filtro do Slide (o clima da cena):**

1. Selecione o slide (ou clique fora dos objetos) › **Efeitos Artísticos › Filtro do Slide ▾** › escolha: Memória,
   Flashback, Preto e Branco, Noir, Sonho, Noite, Entardecer, Frio, Tensão, Terror, VHS, Desbotado, Filme Antigo,
   Transe. Passar o mouse mostra a prévia.
2. **Intensidade** (0–100 %) e **Ajustes do Filtro…** (brilho, contraste, cor, vinheta, granulação…).
3. A caixa de fala e os botões ficam de fora do filtro (sempre legíveis); para incluir, marque **Incluir a Caixa de
   Fala**.
4. O filtro é do slide: para a cena inteira, **Aplicar a Todos** (os slides do "Aplicar a"; sem ele, o capítulo).
   **Remover Filtro** tira.

- Flashback: ponha **Memória** ou **Flashback** nos slides da lembrança e nada nos de depois — o Morph faz a passagem
  suave entre os dois.
- No celular fraco (ou com "reduzir movimento" ligado no aparelho) a granulação fica parada; o resto é igual.

---

## 3. Publicar na internet

### 3.0 O que é público e o que é privado

| O quê                                                                        | Quem vê                                                                                |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| O **site publicado** (a pasta gerada pelo Publicar)                          | **Qualquer pessoa com o link** joga e pode baixar as imagens e músicas. Não tem senha. |
| O **repositório do site** no GitHub                                          | Público ou privado — você escolhe ao criar (3.2 × 3.3).                                |
| A **pasta do projeto** (`local\projects\<jogo>`, `Documentos\VNbobo\<jogo>`) | Só você. Tem os arquivos originais: **nunca** suba essa pasta.                         |
| A pasta `local/`                                                             | Privada. Nunca vai para o GitHub do VNbobo (o repositório da engine).                  |
| Os **saves** dos jogadores                                                   | Ficam no navegador de cada jogador. Nada é enviado para você.                          |
| As **Anotações** dos slides (aba Anotações)                                  | Só você, no editor: NÃO vão para o site publicado nem para o "Jogar no Celular".       |

### 3.1 Aviso de direitos autorais

Os jogos importados usam **músicas e imagens de outras pessoas** (com direitos autorais) e **fotos e
nomes de amigos**. Publicar coloca esses arquivos na internet para quem tiver o link.

- Mande o link só para quem vai jogar; não divulgue em rede social.
- Peça licença aos amigos que aparecem no jogo.
- O GitHub, a Vercel e as outras hospedagens tiram o site do ar se o dono de uma música reclamar.
- Nos jogos novos, prefira músicas e imagens suas ou com licença livre (e dê o crédito).

### 3.2 GitHub Pages (o padrão do projeto; Erick, com Git)

O Publicar (e o `vnbobo build`) já coloca na pasta do site o arquivo `.github/workflows/deploy.yml`, que
publica sozinho a cada envio. O GitHub Pages grátis só funciona com **repositório público**.

1. Gere o site com o endereço final (seção 3.6):
   `npm run vnbobo -- build <jogo> --site-url https://<seu-usuário>.github.io/<repositório>/`
2. Crie um repositório **vazio** em github.com/new (Public; não marque "Add a README").
3. No terminal (aberto na pasta do VNbobo, seção 0), entre na pasta do site e envie (troque `<jogo>`,
   ex.: `cd local\dist\subteste`):

   ```
   cd local\dist\<jogo>
   git init -b main
   git config user.name "Seu Nome"
   git config user.email "<id>+<seu-usuário>@users.noreply.github.com"
   git add -A
   git commit -m "Primeira versão"
   git remote add origin https://github.com/<seu-usuário>/<repositório>.git
   git push -u origin main
   ```

   - As duas linhas `git config` valem só para este repositório. Use o e-mail **noreply** do GitHub
     (github.com › **Settings › Emails**, em "Keep my email addresses private"): num repositório público
     o e-mail de cada envio fica à mostra. Se o `git commit` falhou com "Author identity unknown",
     rode as duas linhas `git config` e depois o `git commit` de novo.
   - `-b main` é necessário: o envio automático só publica a partir da `main` (e o Git costuma criar
     `master`).
   - Na 1ª vez o `git push` abre uma janela para entrar no GitHub. Os avisos "LF will be replaced by
     CRLF" do `git add` são normais (o site não muda).

4. No GitHub: **Settings › Pages › Build and deployment › Source: GitHub Actions**.
5. Aba **Actions**: espere o "Publicar no GitHub Pages" ficar verde (se ele rodou antes do passo 4 e
   falhou, clique nele › **Run workflow**). O endereço é `https://<seu-usuário>.github.io/<repositório>/`.

Limites do GitHub Pages: site até 1 GB e arquivos até 100 MB. Os menus do GitHub e da Vercel são em
inglês, como aparecem no site.

### 3.3 Vercel (repositório privado; Erick, com Git)

Para o repositório não ficar público (o site continua aberto para quem tem o link):

1. Faça os passos 1–3 da seção 3.2 com um repositório **Private** (no `--site-url`, use o endereço da
   Vercel: `https://<projeto>.vercel.app/`).
2. Entre em vercel.com com a conta do GitHub › **Add New… › Project** › importe o repositório.
3. **Framework Preset: Other**, sem comando de build, **Output Directory** = `.` › **Deploy**.
4. No GitHub, desligue o fluxo do Pages (não funciona em repositório privado grátis e falharia a cada
   envio): **Actions › Publicar no GitHub Pages › … › Disable workflow**.

Cada `git push` publica de novo na Vercel.

### 3.4 Sem Git: arrastar a pasta ou o .zip

Na tela do Publicar, **Colocar na internet** mostra o passo a passo de cada hospedagem e se o site
**Cabe** nos limites dela (com **Recomendado** na melhor):

- **Cloudflare Pages** (upload direto): até 1.000 arquivos e 25 MiB por arquivo; aceita a pasta ou o .zip.
- **Netlify Drop**: funciona melhor com sites pequenos (até 50 MB); entre na conta ANTES de arrastar.
- **Vercel Drop**: aceita a pasta ou o .zip.
- **GitHub Pages (envio pelo site)**: no máximo 100 arquivos por envio — para jogo grande, use o Git (3.2).

O **.zip** sai de **Exportar .zip** (fica ao lado da pasta do site). Ele serve para **enviar a uma
hospedagem**: abrir o `index.html` com dois cliques mostra uma tela branca (o jogo precisa estar num
endereço `http`); para testar no PC use **Testar no navegador**.

### 3.5 Atualizar um jogo publicado

- **Com Git:** gere o site de novo na MESMA pasta (o `.git` fica) com o **mesmo** comando do passo 1 da
  seção 3.2 (com o `--site-url`) e envie, no terminal dentro da pasta do site (`cd local\dist\<jogo>`;
  o `npm run vnbobo` também funciona de lá):

  ```
  git add -A
  git commit -m "Correções"
  git push
  ```

- **Pelo editor (sem Git):** com um destino configurado (GitHub Pages, Cloudflare ou Vercel — seção 2.10),
  **Jogo › Publicar** › **Publicar agora** envia de novo só o que mudou. O VNbobo **lembra o endereço** do site:
  o link no WhatsApp/Discord continua com imagem. Só no "Só gerar a pasta" (sem destino) o endereço não é
  conhecido — aí vale o comando com `--site-url` (Erick, com Git) ou publicar por um destino.
- **Arrastando:** gere de novo e arraste a pasta nova ("Create deployment" no Cloudflare, "Deploys" no
  Netlify).
- Avise quem estiver jogando para **recarregar a página**; os saves continuam valendo. O GitHub Pages
  pode demorar até ~10 minutos para todo mundo ver a versão nova.

### 3.6 Imagem no link do WhatsApp/Discord

Esses apps só mostram a imagem com o endereço completo do site.

- **Pelo editor (o amigo e o Erick):** publique por um destino — **Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou
  Vercel** (seção 2.10). O VNbobo sabe o endereço e põe a imagem sozinho; a capa é a de **Jogo › Tela de Título**
  (um slide com imagem). Se o Publicar avisar que a capa não tem imagem que sirva, escolha outro slide ou imagem ali.
- **Pelo terminal (só o Erick, com Git):** gere o site sabendo o endereço:

  ```
  npm run vnbobo -- build <jogo> --site-url https://<endereço final>/
  ```

  (O endereço termina com `/`. GitHub Pages: `https://<usuário>.github.io/<repositório>/`; Vercel:
  `https://<projeto>.vercel.app/`; Cloudflare: `https://<projeto>.pages.dev/`.) O `PUBLICAR.md` dentro da pasta de
  cada site traz primeiro o caminho sem programar e, depois, estes passos com o nome do jogo.

---

## 4. Pacote portátil (para o amigo)

### 4.1 Gerar (Erick)

```
npm run portatil
```

(É o mesmo que `node packages/editor/launcher/package.ts`.) O pacote monta o editor de novo e confere
se o jogo (player) está em dia; se não estiver, monta um novo antes (alguns segundos a mais).

**O que esperar** (de 15 segundos a uns 3 minutos, conforme o PC):
`Pacote: …\local\dist\vnbobo-editor\VNbobo-portatil.zip` e `zip 56.3 MB` (muda um pouco a cada versão). Dentro: o
editor pronto, o jogo (player), as fontes livres, o Node (o programa que roda o editor no PC dele), o `VNbobo.cmd`, este
guia (`COMO_USAR.txt`) e os avisos de licença (o `LEIA-ME.txt`, seção LICENÇAS, diz onde está cada um). Os projetos NÃO
vão no zip. Se o Node.js do PC mudou de versão, o pacote **para** com o passo a passo para guardar a licença da versão
nova (`docs/DEPENDENCIAS.md`) — o zip nunca sai sem os avisos.

### 4.2 Mandar

Mande **três coisas juntas**. O zip já traz este guia (`COMO_USAR.txt`, que o `LEIA-ME.txt` cita), mas
a seção 4.3 é para ler ANTES de extrair o zip:

1. **O zip** (uns 56 MB): por um link (Google Drive, OneDrive, WeTransfer) ou pelo WhatsApp como
   **documento**. E-mail costuma recusar anexos acima de 25 MB.
2. **Este guia**: o arquivo `docs\COMO_USAR.md` da pasta do VNbobo (pelo WhatsApp como documento, ou no
   mesmo link). É texto simples: no PC dele, botão direito › **Abrir com** › **Bloco de Notas**. Quando
   o repositório do VNbobo estiver no GitHub, dá para mandar o link deste arquivo (o GitHub mostra o
   guia formatado).
3. **Esta mensagem**, que resume a seção 4.3 para ele ler ANTES de abrir o zip:

> Te mandei o VNbobo (o editor dos jogos) e o guia COMO_USAR.md (abre no Bloco de Notas; leia a
> seção 4.3 antes de abrir o zip). Resumo: (1) botão direito no zip › Propriedades › marque
> Desbloquear › OK; (2) botão direito no zip › Extrair Tudo…; (3) abra a pasta VNbobo e dê dois
> cliques em VNbobo.cmd — se o Windows avisar, "Mais informações" › "Executar assim mesmo"; (4) o
> editor abre numa janela do Edge e uma janela preta "VNbobo" fica minimizada na barra de tarefas: só
> feche ela depois de salvar (Ctrl+B) e fechar o editor. Seus jogos ficam em Documentos\VNbobo. Para
> criar um: Novo › Novela visual (seção 2 do guia).

### 4.3 Abrir (amigo)

Antes de abrir o zip, leia esta seção inteira.

1. Baixe o `VNbobo-portatil.zip`.
2. (Recomendado) Botão direito no zip › **Propriedades** › marque **Desbloquear** › OK — evita avisos do
   Windows nos arquivos de dentro.
3. Botão direito no zip › **Extrair Tudo…** (numa pasta sua, ex.: Downloads ou Área de Trabalho).
4. Abra a pasta **VNbobo** e dê **dois cliques em `VNbobo.cmd`**.

**O que esperar:** o editor abre numa janela do Edge (em poucos segundos) e uma janela preta **"VNbobo"**
fica minimizada na barra de tarefas — é o VNbobo funcionando: **feche-a só depois de salvar e fechar o
editor**. Se o Windows perguntar se quer executar, escolha **Executar** (ou "Mais informações" ›
"Executar assim mesmo").

- Os jogos dele ficam em **Documentos\VNbobo** (uma pasta por jogo) e os sites publicados em
  **Documentos\VNbobo - publicados**.
- Tudo das seções 2 e 3.4 funciona igual no pacote: criar pelo modelo, F5, Jogar no Celular, Publicar e
  Exportar .zip. Na 1ª vez do Jogar no Celular o Windows pergunta sobre o Node.js: permita em redes
  privadas.
- Só uma diferença: no pacote, o Publicar copia a música como está (sem o conversor de áudio) — o site
  fica mais pesado que o do Erick; ver "Peso do site e música" na seção 2.10.

### 4.4 Atualizar o pacote

1. Erick gera um zip novo (4.1) e manda junto com este guia atualizado (4.2).
2. O amigo salva, fecha o editor e fecha a janela "VNbobo".
3. Apaga a pasta **VNbobo** antiga (a do zip — **não** a `Documentos\VNbobo`) e extrai o zip novo.

Os jogos dele continuam em `Documentos\VNbobo`.

O zip do `npm run portatil` (4.1) **não se atualiza sozinho** — é o que **Arquivo › Opções › Atualizações** diz nele.

**Versão nova do VNbobo (pacote com o atualizador).** O 1º zip com o atualizador sai do Erick, uma vez, com a chave
de assinatura dele (`docs/TESTE_COM_PESSOAS.md` §10.5: `--init-key` e `--release`) e vai **por cima** da pasta antiga
(como acima; se a pasta antiga ainda é a do **Novelo**, veja 4.6). Depois dele, quando o Erick soltar uma versão nova, a barra de status mostra "Versão nova (0.9) — O que
mudou · Atualizar". Nada instala sozinho: **Atualizar** baixa só a parte que mudou (uns 2,5 MB quando só muda o
editor; uns 42 MB quando vem um Node.js novo — a janela diz quanto antes de começar), confere a assinatura,
salva o projeto antes e reabre. **Arquivo › Opções › Atualizações** desliga a conferência ou faz **Voltar à versão
anterior**.

### 4.5 Mandar um jogo para o amigo continuar (ex.: o JANTAR)

1. Erick compacta a pasta `local\projects\jantar` (botão direito › **Compactar para… › Arquivo ZIP**) e
   manda (uns 160 MB: use um link).
2. O amigo extrai dentro de `Documentos\VNbobo`, de modo que fique `Documentos\VNbobo\jantar\project.json`.
3. No editor: **Abrir** › **Projetos locais** › JANTAR › **Abrir**.

Daí em diante a cópia dele é a que vale: para devolver, ele compacta a pasta do mesmo jeito.

### 4.6 O nome mudou: Novelo → VNbobo (24/10/2026)

Até 24/10/2026 o VNbobo se chamava **Novelo**. Nada que já existia se perde:

- **Pacote portátil antigo:** a pasta pode continuar se chamando `Novelo` e abrindo pelo `Novelo.cmd` — ele funciona
  igual. Se o pacote tem o atualizador, o **Atualizar** leva para o VNbobo normalmente; depois disso aparece também um
  `VNbobo.cmd` ao lado (os dois abrem o editor; use qualquer um), e o `LEIA-ME.txt` e o `COMO_USAR.txt` da pasta passam
  a ser os do VNbobo. O zip novo já vem como `VNbobo-portatil.zip` / `VNbobo.cmd`.
- **Zip novo no lugar de um Novelo sem o atualizador:** o zip cria uma pasta `VNbobo` (não vai "por cima" da `Novelo`).
  Extraia em qualquer pasta e abra pelo `VNbobo.cmd` — os jogos de `Documentos\Novelo` aparecem sozinhos. Depois, a
  pasta do Novelo antigo (a do `Novelo.cmd`) pode ser apagada; **não** apague a `Documentos\Novelo`: é lá que estão os
  jogos.
- **Jogos:** quem já tinha a pasta `Documentos\Novelo` continua usando ela (nada é movido) — também se criar uma
  `Documentos\VNbobo` vazia. Só quem nunca usou o editor ganha a `Documentos\VNbobo`. A janela preta mostra, em
  "Projetos:", qual das duas é. Se as **duas** tiverem jogos, vale a `Documentos\VNbobo`: a janela preta avisa e a tela
  **Abrir** lista os jogos que ficaram na `Documentos\Novelo` — de lá eles não abrem: mova as pastas deles para a
  `Documentos\VNbobo` e abra o editor de novo.
- **Contas de publicação (GitHub, Cloudflare, Vercel):** os tokens guardados continuam valendo — o VNbobo copia o
  cofre antigo na 1ª vez que publica. Sites no ar, saves dos jogadores, capítulos baixados e o progresso continuam.
- **Erick (terminal):** o comando novo é `npm run vnbobo -- …`; o antigo `npm run novelo -- …` continua funcionando, e
  as variáveis antigas (`NOVELO_SITE_URL`, `NOVELO_GITHUB_TOKEN`…) também valem quando a nova (`VNBOBO_…`) não existe.
  Os scripts dos jogos podem continuar com `import … from 'novelo/kit'`; os novos usam `'vnbobo/kit'`.

---

## 5. Problemas comuns

**Não sai som.** O som só começa depois do **Toque para jogar** (os navegadores exigem um toque). Confira
o volume e o modo silencioso do celular e **Configurações › Música / Efeitos**.

**A tela pede "↻ Gire o celular".** O jogo é deitado. Se não girar, desligue o "bloqueio de rotação" do
Android. Em pé o jogo pausa; ao deitar de novo, toque em **Continuar**.

**Salvar e continuar.** Pausa › **Salvar** › escolha um slot (aparece "Jogo salvo"). O jogo também salva
sozinho; na tela de título, **Continuar** volta ao save mais novo. Os saves ficam **no navegador**: limpar
os dados do navegador ou jogar em aba anônima apaga os saves.

**Código de save (levar o jogo para outro aparelho ou mandar um bug).** Pausa › **Carregar** › **Código**
do slot › **Copiar** (ou **Exportar arquivo**). No outro aparelho: **Carregar** › **Colar código** (ou
**Importar arquivo**). Para relatar um problema, mande o código junto: dá para abrir o jogo no mesmo ponto.

**Ficou a versão velha (cache).** Recarregue a página. Quando há versão nova, a tela de título mostra
"Há uma versão nova do jogo." com **Atualizar**. Capítulo baixado para jogar sem internet: em
**Capítulos** aparece "Há uma versão nova deste capítulo para baixar." › **Baixar de novo**.

**Jogar sem internet.** **Capítulos** › **Baixar capítulo** (só no site publicado). Depois aparece
"Baixado para jogar sem internet" e **Remover**. Publicar de novo SEM mudar o capítulo não pede para baixar de novo:
o capítulo baixado continua valendo (na 1ª visita depois da republicação, **Capítulos** pode mostrar por um instante
"Baixado (N MB) · conferindo se há versão nova…"). Se o capítulo MUDOU, a tela de título avisa ("Há uma versão nova
do jogo: baixe o capítulo de novo em Capítulos. Sem internet, abre a versão baixada.") e o **Baixar de novo** pede só
o que falta; sem internet, o jogo abre a versão BAIXADA ("Sem internet: jogando a versão baixada do jogo.") e
continua jogável. Um capítulo baixado num site publicado com o VNbobo de antes da W17 não abre sem internet depois de uma versão
nova: o título diz "O capítulo baixado é de uma versão anterior do jogo e não abre sem internet: baixe-o de novo em
Capítulos." No celular, o **Voltar** do Android na tela Capítulos cancela um download em andamento (como o botão
Voltar). Com a rede ruim, o capítulo baixado abre do celular sem esperar a rede. Dos capítulos de menu (título,
galeria, extras), o **Baixar capítulo** leva só o caminho de volta ao menu (depois dos pedidos PE51–PE53): os extras e
a galeria abrem sem internet só se já tiverem sido abertos nesse celular.

**Sem internet depois de uma visita só** (depois da F8, PE44). Quem abriu o jogo publicado UMA vez (com internet) já
consegue abrir de novo sem internet: o título, o **Novo jogo** (o começo do jogo) e o **Continuar** no ponto em que
parou, com o que já foi visto nessa visita. Uma parte do jogo que nunca abriu nesse celular não está guardada: sem
internet, tocar para seguir mostra UMA vez "Sem conexão: esta parte do jogo ainda não foi baixada. Ela abre quando a
internet voltar — ou baixe o capítulo em Capítulos." e o jogo fica no slide em que estava; com a internet de volta, o
próximo toque segue. Para garantir um capítulo inteiro sem internet, continue usando **Capítulos › Baixar capítulo**.
Vale no site publicado (GitHub Pages, Cloudflare, Vercel e o jogo no itch.io) — não na prévia nem no `file://`.

**Rede lenta.** O jogo nunca mostra uma imagem pela metade: enquanto as imagens do próximo slide baixam, o slide de
antes fica parado (até ~4 s; ~8 s quando o celular avisa que a rede é lenta); passado esse tempo o slide entra e cada
imagem que ainda falta aparece com um esmaecer curto assim que estiver inteira. No pacote do itch.io (imagens em
pacotes), o fundo do slide vem antes: o slide só entra com ele na tela (espera até mais ~8 s por ele, com
"Carregando…"); nada de retângulo colorido no lugar das imagens a caminho.

**Abri o `index.html` e ficou tudo branco.** Normal: o jogo precisa de um endereço `http`. Use
**Testar no navegador** (no Publicar), a prévia (seção 1.1) ou o link publicado.

**O celular não abre o QR / o endereço da rede.** Mesma Wi-Fi (não a de visitantes, nem dados móveis);
rede do Windows como **Privada**; Node.js permitido no firewall (Segurança do Windows › Firewall ›
Permitir um aplicativo); alguns roteadores isolam os aparelhos — tente outra rede.

**No editor, Ctrl+N abre outra janela do navegador.** O editor foi aberto numa aba comum (a barra de baixo
diz "Ctrl+N e Ctrl+T são do navegador nesta aba"). Abra pelo `vnbobo.ts` (Erick) ou pelo `VNbobo.cmd`
(amigo): na janela própria esses atalhos funcionam.

**Fechei sem salvar / o PC desligou.** Ao abrir o projeto de novo, o editor pergunta **"Recuperar
alterações não salvas?"**.

**O editor abriu "somente leitura".** O mesmo projeto já está aberto em outra janela. Use aquela, ou
feche-a.

**O Publicar recusou.** A janela diz o motivo. Abra **Jogo › Verificar Jogo**, corrija os itens marcados
como erro e publique de novo. Avisos não impedem publicar.

---

## 6. O que mudou em relação ao PowerPoint

| No PowerPoint (macro/VBA)                                      | No VNbobo                                                                      |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Habilitar macros para o jogo funcionar                         | Não existe macro: é só abrir o link                                            |
| Mandar o `.pptm` para os amigos                                | **Publicar** e mandar o link (celular ou PC)                                   |
| Apresentação (F5)                                              | **F5** no editor; no celular, **Jogar no Celular** (QR)                        |
| Salvar o `.pptm`                                               | **Ctrl+B** grava a pasta do projeto                                            |
| "Colocar neste Documento" (hiperlink)                          | **Ctrl+K** (Link), com a lista de slides por nome                              |
| Hiperlink ao passar o mouse                                    | **Configurações de Ação › Ao passar o mouse/arrastar o dedo**                  |
| Slide cronometrado (avançar após X s)                          | **Transições › Intervalo › Após:** (o tempo ao lado)                           |
| Macro de variáveis (dinheiro, cartas, placar)                  | **Jogo › Variáveis** + **Mudar variável…** ("Somar 1 em Pontos") + **Quando…** |
| Placar copiado em vários slides                                | **Jogo › HUD do Capítulo** › Contador (seção 7.1)                              |
| Macro de save (caixa de texto, "lixeira")                      | Pausa › **Salvar/Carregar** (3 slots, automático, **código de save**)          |
| Caixa de texto/senha por macro                                 | **Inserir › Campo de Texto**                                                   |
| Minigames em VBA (batalha, Heli, Bird, labirinto, cirurgia)    | Minigames prontos que rodam no celular; **Pular minigames** nas Configurações  |
| Copiar a caixa de fala de um slide-modelo e trocar cores à mão | **Personagens** + **Ctrl+1…9** + aba **Fala** (Enter = próxima fala)           |
| Música só por macro ou por slide                               | **Reprodução › Reproduzir em Segundo Plano** (até o slide escolhido)           |
| Cheats (U, Shift…)                                             | Só no modo de teste: `?dev=1` + **F2** (**Vencer minigame**)                   |
| Discord, ícone e título da janela por macro                    | Botão de tela cheia (⛶) e imagem no link do WhatsApp/Discord                   |
| Fontes do Windows (Comic Sans, Calibri…)                       | Fontes livres parecidas (no celular não existem as do Windows)                 |

---

## 7. Lógica sem código e scripts (F6)

> Nomes conferidos no editor de verdade (Edge, 21/10/2026) pelos roteiros da aceitação da F6
> (`packages/editor/e2e/L11-*.ts`, que fazem os caminhos abaixo pelos rótulos da tela). Tudo isto vale para projetos
> novos e para os importados depois de **Arquivo › Concluir migração** (o JANTAR: o Erick conclui antes de mandar ao
> amigo — seção 4.5).

### 7.1 Placar, vida e mochila sem copiar slide (HUD do capítulo)

O **HUD do capítulo** é uma camada que aparece por cima de **todos** os slides do capítulo — no jogo, no palco do
editor e nas miniaturas. O placar fica UMA vez nele (nada de copiar o rótulo em cada slide).

1. **Jogo › Variáveis** › campo **Nome** › `Placar` › **Adicionar**.
2. **Jogo › HUD do Capítulo (placar, vida, mochila)…** — abre o **Editar HUD** (a faixa amarela diz "Você está
   editando o HUD do capítulo").
3. **Inserir › Componentes ▾ › Contador** › a variável já vem sugerida › **OK** (o contador vai para um canto livre).
   Vida/energia: **Componentes ▾ › Barra** (o máximo no formulário).
4. **Fechar HUD** (na faixa amarela) — volta ao slide de onde veio.
5. Para somar: selecione o objeto (o aro, a moeda…) › **Inserir › Ação** › marque **Mudar variável:** (já vem
   "Somar 1 em Placar"). Com o painel aberto, clicar noutro objeto e marcar a caixa basta.

- Um slide que não deve mostrar o HUD (um minigame, uma cena cheia): botão direito na miniatura › **Ocultar o HUD do
  capítulo** (também em Design › Formatar Plano de Fundo). Num slide de minigame o HUD já vem oculto.
- Clicar no HUD no palco Normal não seleciona nada: a barra mostra **Editar no HUD do Capítulo**.
- Apagar o HUD: abra Jogo › HUD do Capítulo e apague os objetos dele (ou exclua o slide "HUD do capítulo" — o editor
  pergunta antes).

**Mochila (inventário):** **Inserir › Componentes ▾ › Inventário** › **+ Item** › nome › **Imagem do item…** (uma
imagem do projeto, ou **Do computador…** para trazer o arquivo ali mesmo — num projeto novo, sem imagens, é o caminho)
para cada item › deixe **Abrir pela mochila no HUD** marcado › **OK**. O editor cria a lista de
itens, o slide **Mochila** (oculto na sequência, com **Voltar**) e o botão **Mochila** no HUD. Para "pegar":
selecione o objeto › Inserir › Ação › marque **Dar item:** › escolha o item na lista (com a miniatura — nada de digitar
aspas).

- O nome do item cabe em **2 linhas** embaixo da casa (cerca de 10 letras por palavra): um nome que não cabe, a barra de
  baixo avisa. Se a lista já existia (criada em Jogo › Variáveis), o Inventário liga a tabela de itens nela.

**Porta que só abre com a chave:** selecione a porta › no painel, **Mais ações (lista)** › **Adicionar ação…** › **Se…
senão** › **Se: tipo** = **Tem o item…** › item **Chave** › em **Então**: Adicionar ação… › **Ir para o slide…** ›
**Slide** › escolha › **Usar este slide** › **Senão** › Adicionar ação… › **Mostrar mensagem…** › escreva "Está
trancada" no campo **Texto**. Sem a chave, o toque mostra a mensagem (nunca um toque "morto").

**Placar que decide o fim:** no slide de resultado › **Jogo › Ao Entrar/Sair do Slide** › em **Ao entrar no slide**:
**Adicionar ação…** › **Se… senão** › o valor `3` (o operador já vem "≥ é pelo menos") › **Então** › Ir para o slide…
(Vitória) › **Senão** › Ir para o slide… (Derrota). O **Tentar de novo** da derrota volta ao último ponto JOGÁVEL
antes da decisão (nunca ao slide que decide de novo): ponha a decisão no FIM da cena (ou o checkpoint num slide
jogável antes dela), para o jogador poder refazer a cena e mudar o placar.

### 7.2 Componentes (Inserir › Componentes ▾)

Cada componente é um **formulário** que monta formas, textos e ações COMUNS (você pode mexer nelas como em qualquer
forma). Para reabrir o formulário: selecione › guia **Componente** › **Editar Componente…**; para soltar o componente e
ficar só com as formas: **Converter em Formas**.

| Componente                     | Para quê                                                                                  |
| ------------------------------ | ----------------------------------------------------------------------------------------- |
| **Escolha**                    | 2–4 botões com destinos e "disponível se…" (condição)                                     |
| **Teclado de senha**           | senha de N números; "Ao acertar: ir para…" (e o "Ao errar")                               |
| **Campo de Texto**             | o jogador digita (nome, resposta) numa variável                                           |
| **Contador**                   | o valor de uma variável (pílula, só o número, ícone + número, estrela, coração, moeda)    |
| **Barra**                      | vida/energia/tempo (máximo, cores)                                                        |
| **Temporizador**               | QTE: "Ao esgotar" e "Ao tocar a tempo" (vira o "Avançar após N s para…" do slide)         |
| **Inventário**                 | a mochila (acima)                                                                         |
| **Ponto de save**              | a "lixeira" do JANTAR: o jogador salva num slot com o nome do local                       |
| **Game over / Tentar de novo** | a tela de derrota com "Tentar de novo" (início da cena, último checkpoint ou último save) |
| **Deck de cartas** / **Loja**  | os minigames da engine montados pelo formulário                                           |

A caixa **Pesquisar comandos** (no alto) acha os componentes pelas palavras de todo dia: "placar", "vida", "mochila",
"senha", "salvar o jogo", "game over", "cronômetro", "todas as telas", "esconder slide", "minigame".

### 7.3 Regras do Slide, do Capítulo e temporizadores

- **Avançar após N s para…** (o antigo "Avançar após" do PowerPoint, agora com destino): **Jogo › Regras do Slide…** ›
  **Avançar após (segundos)** › o tempo › **para:** **Slide…** › escolha. É o QTE do JANTAR: sem tocar a tempo, vai para
  a tela de falha. O tempo é o do JOGO (a pausa congela).
- **Regras do Slide** (o que acontece sozinho neste slide): **Quando [condição]** › monte a condição (ex.: `Placar` ≥ 3)
  › **Fazer** › Adicionar ação…. Em **Mais…**: **A cada N segundos** e **Quando variáveis mudarem**.
- **Regras do Capítulo** (valem em TODOS os slides do capítulo — ex.: "Quando Vida ≤ 0 → Game over"): **Jogo › Regras
  do Capítulo…**. No modo Slide do painel, o bloco **Regras do capítulo que valem aqui** mostra as que se aplicam.
- **Mostrar na sequência só quando…** (um slide que o "Próximo" pula enquanto a condição for falsa; um link direto entra
  mesmo assim): no painel Configurações de Ação (modo Slide) ou no menu da miniatura.
- **Só deixar avançar quando…**: segura o toque "em qualquer lugar" e o avanço automático até a condição valer.
  Enquanto ela segura, o ▶ da fala **some** (volta quando a condição vale) e tocar no palco faz os botões do slide
  **pulsarem** — o jogador vê o que tocar.
- **Visível quando… / Habilitado quando…** (um objeto que só aparece ou só funciona com a condição): botão direito no
  objeto › **Formatar Forma…** › **Tamanho e Propriedades** › **Lógica** › **Definir…**. **Trocar imagem conforme…**
  (na mesma seção, numa imagem): a imagem muda com uma variável.
- **Onde ver o que dispara sozinho:** selos na miniatura e na Classificação de Slides (ƒ condição de objeto, ⏱
  temporizador, ↷ "mostrar na sequência", ⛔ "só deixar avançar", ✦ regra), o "ƒ" no palco e no Painel de Seleção, e na
  prévia (F5) o painel **Depuração (F2)** com "disparou…" e "esperando Placar ≥ 3 — agora 2".

### 7.4 Minigame deste slide

Botão direito na miniatura › **Minigame deste Slide…** › **Minigame** (os da engine e os scripts do projeto) › **Se
vencer (e ao pular): ir para** › **Se perder: ir para** (e, se quiser, o **checkpoint**). O minigame NÃO navega
sozinho: os destinos ficam aqui, à vista do Verificar e do Mapa.

### 7.5 Dados (tabelas) e Mapa do Jogo

- **Jogo › Dados**: tabelas como numa planilha (cartas, inimigos, preços). Colar de uma planilha funciona. O jogo LÊ as
  tabelas (o que muda durante o jogo fica em variáveis).
- **Exibir › Mapa do Jogo**: o jogo inteiro em blocos e setas (links, escolhas, regras, minigames), com os achados do
  Verificar. Só para ver: dois cliques num bloco levam ao slide. **Exibir › Normal** volta.

### 7.6 Scripts (para quem programa — Erick)

1. **Exibir › Guia Desenvolvedor** (a guia fica oculta por padrão; o amigo não precisa dela).
2. **Desenvolvedor › Novo Script** › **Minigame (módulo)** (ou **Função para "Executar macro"**, ou **Vazio**) › nome ›
   **Criar**. O arquivo fica em `scripts/<nome>.ts` do projeto e abre no **Editor de Scripts** (também por **Alt+F11**).
3. Escreva em TypeScript com a API `ctx` (a **Ajuda** da janela lista tudo, em português). **Salvar** (Ctrl+S) grava
   o arquivo; os erros aparecem em **Problemas** (os de tipo, pelo TypeScript do VNbobo, em menos de 1 s).
4. Ligue o minigame: **Usar neste slide** (cria as formas que faltam) ou **Minigame deste Slide…** (seção 7.4).
5. **Jogar (F5)**: com a prévia aberta, **Alt+F11** encaixa o Editor de Scripts à direita (a prévia encolhe ao lado);
   **salvar recarrega o jogo com o código novo em menos de 1 s**, no mesmo slide. O **Console** (Desenvolvedor ›
   Console) mostra o `ctx.log(…)` e os erros com o arquivo:linha.
6. **Jogar no Celular** leva os scripts também (com a confiança — abaixo), e o **Publicar** gera `game/scripts/<nome>.js`
   no site.

- **Scripts não navegam**: o minigame termina com `ctx.go.win()` / `ctx.go.lose()` e os destinos ficam no slide; uma
  função de "Executar macro" grava uma variável e a lista de ações decide com **Se… senão**. O editor avisa (com o
  conserto) se você colar `GotoSlide 5` ou `ctx.go.next()`.
- **Confiança**: um projeto RECEBIDO com scripts pergunta uma vez "Este projeto tem scripts" — **Confiar neste
  projeto** ou **Não confiar (só ler)**. Sem a confiança, nada roda nem é empacotado no editor: cada minigame de script
  vira o cartão Vencer/Perder/Pular (também no Jogar no Celular) e o **Publicar** pergunta e, sem a confiança, para sem
  publicar nada. Um projeto em que você mesmo criou o 1º script já é de confiança.
- **VS Code**: abra a pasta `scripts/` do projeto — o editor grava lá o `tsconfig.json` e os tipos da API
  (`vnbobo.d.ts`); salvar no VS Code recarrega a prévia aberta.

**Do VBA para o VNbobo** (a ponte manual — não há tradutor automático):

| No VBA                                         | No VNbobo                                                                                                 |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `ActivePresentation.Slides(n).Shapes("X")`     | `ctx.obj('X')` (pelo NOME do objeto)                                                                      |
| `.Left` / `.Top` / `.Visible`                  | `x` / `y` / `visible` (pt do slide 960 × 540)                                                             |
| `GotoSlide n`                                  | não existe: `ctx.go.win()`/`ctx.go.lose()` e os destinos em "Minigame deste slide"                        |
| `Rnd` / `RandomInt`                            | `ctx.rand.int(min, max)` (com semente — vai no save)                                                      |
| variável global                                | **Jogo › Variáveis** + `ctx.vars.get('Nome')` / `ctx.vars.set('Nome', valor)`                             |
| `Timer` / `DoEvents` em laço                   | `tick(dt)` a cada quadro, `ctx.every(s, …)`, `ctx.after(s, …)`                                            |
| `InCollision`                                  | `ctx.overlaps(a, b)`                                                                                      |
| tecla / clique                                 | `ctx.input.pressed('up')` (`down`, `confirm`…) e `ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' })`  |
| uma macro "Ignorada pelo jogo" de um importado | botão direito na ação › **Reescrever em script…** (abre o Editor de Scripts com o `Sub` original ao lado) |

| No PowerPoint                             | Na F6                                                              |
| ----------------------------------------- | ------------------------------------------------------------------ |
| placar copiado em vários slides           | **HUD do Capítulo** › Contador (7.1)                               |
| "tablet" de inventário em cópias do slide | **Componentes › Inventário** + **Dar item** (7.1)                  |
| slide de falha por tempo                  | **Avançar após N s para…** ou **Componentes › Temporizador** (7.3) |
| slide escondido até "ter feito X"         | **Mostrar na sequência só quando…** (7.3)                          |
| botão que aparece depois                  | **Visível quando…** (7.3)                                          |
| minigame em VBA                           | **Desenvolvedor › Novo Script › Minigame** (7.6)                   |

---

## 8. Jogo escrito em texto e pacote para Windows (F8)

> Fechamento da F8 (28/10/2026). As seções 8.1 e 8.2 são para o **Erick** (usam o terminal); a 8.3 diz o que a
> pessoa que **só vai jogar** faz com o pacote — pode copiar aquele trecho para ela.

### 8.1 Escrever o jogo em texto (`vnbobo roteiro`)

Um jogo grande pode ser escrito em arquivos de texto (`.vnr`, um por cena) em vez de slide a slide no editor. A
sintaxe está em `docs/ROTEIRO.md` (`@cena`, `@fundo`, `@entra`, `@escolha`…). Para gerar o projeto:

```
npm run vnbobo -- roteiro <pasta-do-roteiro> --dir <pasta-do-projeto>
```

- Gerar de novo depois de mudar o texto **mantém** os saves e o "já lido" (os IDs ficam os mesmos); a pasta do
  projeto pode ficar em qualquer lugar do PC.
- `--verificar` só confere as regras de continuidade (nada é gravado); `--integrar` fecha os IDs das cenas novas.
- O fim de cada capítulo de história marca o capítulo como **concluído**: um capítulo com "abrir só depois de
  concluir o anterior" abre sozinho.

**O que acontece no fim de um capítulo.** Sem dizer nada, o fim de cada capítulo volta à **tela de título** (o
jogador escolhe o próximo em Capítulos). Para o jogo **seguir direto** para o capítulo seguinte, escreva no
`roteiro.json`:

- `"aoTerminar": "proximo"` no topo do arquivo — vale para todos os capítulos;
- ou, num capítulo só, `"aoTerminar": "proximo"` (o seguinte da lista), `"aoTerminar": "titulo"` (volta ao título
  mesmo com o padrão "proximo") ou o **ID de outro capítulo** (pula para ele).

O capítulo continua marcado como concluído e o "Continuar" dele some da tela Capítulos (ele já terminou). O último
capítulo sempre volta ao título. Se algo não fizer sentido (um capítulo que não existe, "proximo" no último), o
gerador avisa na hora e usa o título. Detalhes: `docs/ROTEIRO.md` §9.1.

**Mexer no projeto gerado pelo editor (Arquivo › Atualizar do roteiro).** O projeto gerado abre no editor como
**"Gerado do roteiro · em migração"** (aparece na barra de baixo e no cartão do projeto). O roteiro em texto continua
sendo a fonte:

1. No editor, ajuste o que já existe — posição, tamanho, cores, efeitos de personagens e objetos. Esses ajustes ficam
   guardados à parte.
2. Mude o texto das falas e cenas nos arquivos `.vnr`, como sempre.
3. No editor: **Arquivo › Atualizar do roteiro** (ou digite "Atualizar do roteiro" na caixa de pesquisa lá em cima).
   Na primeira vez, escreva a **pasta do roteiro** (se ela estiver ao lado da pasta do projeto, o editor já sugere);
   depois ele lembra. Toque em **Atualizar do roteiro**.
4. O editor salva o que estava pendente, gera o projeto de novo a partir do texto e o reabre: as falas novas aparecem
   e os seus ajustes continuam lá.

O que **não** sobrevive: slides ou objetos **incluídos ou apagados** no editor — faça isso no roteiro. Se você fez
uma mudança assim, a atualização recusa e explica o que mudou (nada é perdido).

**"Há slides ou objetos incluídos ou apagados aqui"** (no terminal: "slides ou objetos foram INCLUÍDOS ou APAGADOS
fora do roteiro"). Quer dizer: desde a última geração, alguém incluiu ou apagou um slide ou um objeto no editor (ou à
mão nos arquivos), e gerar de novo a partir do texto **desfaria** isso. Por isso nada foi gravado — o projeto está
como você deixou. A mensagem lista o que mudou (até 10 linhas, por exemplo "incluído no editor: slide … em
chapters/cap1/…"). O que fazer:

1. Para **manter** a mudança: faça a mesma inclusão ou exclusão no roteiro (`.vnr`), desfaça-a no editor e atualize
   de novo.
2. Para **descartar** a mudança: no terminal, gere com `--force` — o slide ou objeto incluído some (ou o apagado
   volta); os ajustes de posição, cor etc. continuam.
3. Para o projeto passar a ser **só do editor**: Arquivo › Concluir migração (o roteiro não o atualiza mais).

Os ajustes de propriedade (mover, redimensionar, mudar cor) nunca disparam essa recusa.

**Três recursos do roteiro pedidos pelo jogo de teste** (detalhes em `docs/ROTEIRO.md` e `docs/ROTEIRO_VITRINE.md`):

- **Balão apontando para um figurante.** `@layout balao ancora=<nome>` aceita, além do código de um personagem, o
  nome (o `como=`) de um `@objeto imagem`, `@objeto texto` ou `@fx` que está no palco — uma multidão, um
  guarda sem ficha no elenco. A ponta do balão vai ao alto dessa imagem. Se o nome não existir no palco, o gerador
  avisa e a fala sai sem ponta, como antes.
- **Onde fica o menu de escolhas.** `@escolha faixa=10%,40%` põe as opções DAQUELE menu entre 10 % e 40 % da altura
  da tela (mais dois valores opcionais: a largura e o alinhamento, `esquerda`/`centro`/`direita`). Vale só para
  esse menu e vence o `posicao=`. No celular, as opções sempre ficam com altura boa para o dedo (pelo menos 44 px
  na tela do aparelho): o jogo as reempilha sozinho, mantendo a ordem, sem tapar as caixas de texto; no PC em tela
  grande nada muda.
- **Borda de baixo do retrato.** Se a imagem de um personagem termina reta no meio da tela (o "busto" cortado),
  escreva no `palco*.json` `"bustos": { "esfumar": 24 }` (ou `true`): a borda de baixo vira um degradê
  suave; o alto e os lados continuam nítidos. Só vale para imagens com fundo transparente cuja figura chega até a
  borda de baixo; `0` ou `false` desliga.

**Mais três pedidos do jogo de teste (29/10/2026)** (detalhes em `docs/ROTEIRO.md` §9.1 e §11.3):

- **Aviso de conteúdo de um capítulo.** No `roteiro.json`, dentro do capítulo, escreva
  `"contentWarning": "Este capítulo fala de luto."`. Na primeira vez que o jogador entra no capítulo, o jogo mostra a
  caixa "Aviso de conteúdo" com esse texto e um botão "Continuar" (o jogador pode desligar os avisos nas opções; visto
  uma vez, não volta). Texto vazio: o gerador avisa e o capítulo fica sem aviso.
- **"chave desconhecida — quis dizer …?"** O gerador agora confere os nomes escritos no `roteiro.json` (no topo, em
  `projeto`, em `arquivos` e em cada capítulo). Um nome errado — por exemplo `contentWarnig` — antes era ignorado
  calado; agora aparece um aviso com o lugar (`capitulos.c3.contentWarnig`) e, quando dá, o nome certo. O que fazer:
  corrigir o nome e gerar de novo. Para deixar uma anotação sua no arquivo, comece o nome com `_` (por exemplo
  `"_nota": "revisar"`): esses são ignorados sem aviso.
- **Publicar um projeto gerado que tem a pasta `patches/`.** Se você pôs correções próprias em `patches/` (além do
  `patches/editor.json`, que é do editor), o gerador as aplica em toda geração e anota se cada uma deu certo. O
  `verify`, o `build` e o Publicar do editor aceitam quando todas entraram na última geração. Se aparecer **"gere de
  novo"**: você mudou ou acrescentou um patch depois de gerar — rode
  `npm run vnbobo -- roteiro <pasta-do-roteiro> --dir <pasta-do-projeto>` (ou Arquivo › Atualizar do roteiro) e
  publique. Se aparecer **"NÃO aplicado"**: o patch aponta para algo que não existe mais (o motivo vem na mensagem)
  — corrija o arquivo em `patches/` e gere de novo.

**Menu de escolhas sem buracos.** Uma opção que só aparece com uma condição (por exemplo, só se o jogador achou a
pista) não deixa mais um espaço vazio no meio do menu quando está escondida: as opções que aparecem ficam juntas,
na mesma ordem e centradas onde o menu estava. Se a condição mudar com o menu aberto, ele se arruma na hora, sem
repetir o slide. Ao **girar o celular** (ou mudar o tamanho da janela) com o menu aberto, as opções também se
reajustam e continuam com pelo menos 44 px de altura para o dedo. Jogos importados do PowerPoint ficam como o autor
os desenhou.

**Telas desenhadas e o jogador (30/10/2026, ROTEIRO v0.6)** (detalhes em `docs/ROTEIRO.md` §4, §5.3, §9.1 e §9.4;
o que não usar nada disto gera o projeto igual a antes):

- **Título desenhado e o ▶ pelo roteiro.** No `roteiro.json`, `"titulo": "<cena>"` faz o começo dessa cena ser a tela
  de título do jogo (no lugar da nativa); a cena deve ficar num capítulo `"tipo": "launcher"`. Na tela de título
  desenhada não aparecem o ≡ nem o ❚❚, o Voltar do celular segue a regra da tela inicial ("Aperte Voltar de novo para
  sair") e nada é gravado ("No título não há o que gravar"). Para o ▶ discreto que aparece numa tela sem caixa de
  fala esperando o toque, escreva `"jogador": { "idleHintMs": 1500 }` (em milissegundos). Em `jogador` também valem
  `saveSlots`, `autoFitSpeech`, `theme`, `replayUntil`… (lista na §9.1); um nome errado ganha o aviso com o "quis
  dizer".
- **Tela que só sai pelos botões.** `@clique botoes` num passo sem caixa (índice, galeria, pausa): tocar fora dos
  botões não avança. Sem nenhum `@botao` com `acao=` no passo, o gerador avisa (a tela ficaria sem saída).
- **Botões que abrem e fecham telas.** `acao=chamar:<alvo>` abre uma tela (galeria, índice) e
  `acao=retornar` volta exatamente para onde o jogador estava. `acao=retornar:titulo` (ou `retornar:<alvo>`) faz o
  mesmo e, se a tela foi aberta de outro jeito (sem `chamar:`), vai ao título (ou ao alvo). Na tela de **pausa**, o
  botão de continuar é `acao=retomar` (fecha a pausa e volta ao MESMO slide); `acao=voltar` ali voltaria um slide do
  jogo — o gerador avisa.
- **Revisitar só uma cena.** `acao=revisitar:<cena>:cena` revisita só aquela cena e, ao terminá-la, devolve o
  jogador à tela de onde ele veio; `:capitulo` revisita só o capítulo. `revisitar:<cena>` sozinho fica como antes.
  Durante a revisita nada é gravado.
- **Gravação rápida e confirmação.** `acao=menu:salvar_rapido` e `acao=menu:carregar_rapido` gravam e carregam o
  espaço rápido (o mesmo do F5/F9 e do ≡; aparece "Gravação rápida feita"). O atributo `confirmar` num `@botao`
  com `menu:titulo`, `menu:capitulos` ou `novo_jogo` faz o jogo perguntar antes ("Voltar ao título? O progresso não
  salvo será perdido.", com Não e Sim; o Voltar do celular e o Esc são o Não).
- **Texto grande nos estilos do palco.** No `palco*.json`, `"escalaLeitura": true` num estilo
  (ex. `"caderno": { "tamanho": 20, "escalaLeitura": true }`) faz os `@objeto texto` desse estilo seguirem o
  **tamanho do texto** das Configurações, como as falas — a letra cresce e se ajusta dentro da caixa, sem transbordar.
- **Retrato na placa da fala.** No `palco*.json`, `"retrato": { "encaixe": "cobrir" }` (ou `true`) põe o retrato de
  quem fala dentro da caixa de fala, à esquerda, sem distorcer: `cobrir` enche o quadro centrado no rosto (na linha
  dos olhos); `conter` mostra a imagem inteira. `COD [sem-retrato]: …` esconde o retrato daquela fala.
- **Uma pausa para o jogo todo.** `"pausa": "<cena>"` no TOPO do `roteiro.json` vale para todos os capítulos de
  história que não têm `pausa` própria (ponha a cena num capítulo `launcher`); `"pausa": null` num capítulo = a pausa
  nativa do player.
- **Menu de escolhas no alto ou embaixo.** `@escolha pilha=topo|centro|base` (ou `"menu": { "pilha": "topo" }` no
  `palco*.json`): com opções escondidas, as que aparecem encostam no alto, ficam no meio (o padrão) ou encostam no pé.
- **Botões pequenos no celular.** Os botões das telas desenhadas ganham sozinhos uma área de toque de pelo menos
  44 px no celular, sem mudar o desenho e sem cobrir outro botão nem um título desenhado logo acima. Jogos importados
  do PowerPoint ficam como antes.
- **Correção (o que muda ao gerar de novo).** Ações (`@flag`, `@var`…) dentro de um `@se` logo antes de uma caixa de
  fala agora ficam DENTRO do `@se` (até a v0.5 rodavam mesmo com a condição falsa). Se você usava um `@senao` vazio
  para contornar isso, ele pode sair.

**Telas de menu, revisita e IDs (30/10/2026, ROTEIRO v0.7)** (detalhes em `docs/ROTEIRO.md` §4, §7, §8 e §9.1; o
que não usar nada disto gera o projeto igual a antes):

- **Telas de menu não gravam.** Num jogo com título desenhado (`"titulo"` no `roteiro.json`), as telas dos capítulos
  `"tipo": "launcher"` (opções, extras, galerias) não gravam: o F5, o "Gravar rápido" do ≡, o Salvar da pausa e
  um botão `menu:salvar_rapido` mostram "Nesta tela não há o que gravar" (o Salvar aparece desligado, com a mesma
  frase embaixo). A pausa (nativa ou desenhada) olha a tela que está EMBAIXO dela: aberta na história, grava. Um save antigo que caiu numa dessas telas continua na lista do Carregar,
  mas o Continuar do título e o F9 passam por cima dele (vão ao último save da história). Para mudar a regra de um
  capítulo, escreva nele `"gravar": true` (grava) ou `"gravar": false` (não grava — vale também num capítulo de
  história). Não precisa gerar de novo para ganhar a regra: ela já vale no jogo publicado com o player novo.
- **Revisita não conta como concluir.** Revisitar um capítulo (lista de Capítulos ou `acao=revisitar:`) não marca
  capítulo nenhum como concluído no perfil. Na lista nativa de Capítulos, o "Revisitar" só fica ligado para os
  capítulos já concluídos; os outros mostram "Revisitar abre quando o capítulo for concluído". No roteiro, a condição
  `replaying()` diz se o jogador está numa revisita (ex.: `@botao "Voltar" … se replaying()`).
- **O título zera as telas abertas.** Ir ao título (por `ir:`, `menu:titulo` ou "Sair para o título") de dentro de
  uma tela aberta com `chamar:` não deixa mais a tela "presa": o `retornar` do título não volta a ela.
- **Pergunta antes de começar.** `confirmar=novo_jogo` (ou `titulo`, `capitulos`) em QUALQUER `@botao` faz o jogo
  perguntar no toque, antes de tudo — para o botão que começa o jogo por outra cena (ex.: `acao=ir:aviso#inicio
  confirmar=novo_jogo`, um aviso que termina em `novo_jogo`). Não = nada acontece.
- **IDs que não mudam à toa (correção).** Trocar `@espera` por `@clique botoes`, ou acrescentar um `@objeto` a uma
  página, não troca mais o ID do slide ao gerar de novo (o travamento guarda a chave nova com o ID antigo e o gerador
  dá uma nota `roteiro.idHerdado`). Nenhum ID que já existe muda; saves continuam valendo.

Se o roteiro estiver sendo gerado naquele momento pelo terminal, o editor avisa e é só tentar de novo em seguida. "Concluir migração" (Arquivo ›
Informações) faz o projeto passar a ser só do editor: o roteiro não o atualiza mais.

### 8.2 Revisar sem jogar

- `npm run vnbobo -- revisao --dir <pasta-do-projeto> --capitulo <id> --out <pasta>` — uma folha (HTML) com cada fala
  ao lado da imagem do palco naquele momento.
- `npm run vnbobo -- caminhos --dir <pasta-do-projeto> --capitulo <id> --out <pasta>` — o texto de cada caminho das
  escolhas, jogado pelo próprio jogo, e quanto das opções foi coberto (o ideal é 100 %).
- `npm run vnbobo -- snapshot …` — um slide em imagem (PNG), igual ao jogo.

### 8.3 Pacote para Windows (o jogo abre com dois cliques)

**Gerar (Erick):**

```
npm run vnbobo -- export --dir <pasta-do-projeto> --windows --out <pasta-de-saída>
```

Sai um **.zip** (cerca de 40 MB num jogo pequeno: a maior parte é o Node.js que vai dentro) com o jogo, um
programa pequeno que o serve só para o próprio computador, o Node.js e as licenças. Quem recebe **não instala nada**
e **não precisa de internet**.

**Mandar:** o .zip pelo jeito de sempre (Drive, WhatsApp de PC, pendrive). Junto, avise: "descompacte antes de abrir".

**Abrir (quem vai jogar):**

1. Botão direito no .zip › **Propriedades** › marque **Desbloquear** › OK (assim o Windows não reclama de cada
   arquivo).
2. Botão direito › **Extrair tudo**. Não abra o jogo de dentro do zip.
3. Na pasta do jogo, dois cliques no arquivo **`<Nome do jogo>.cmd`**. O jogo abre numa janela própria do Microsoft
   Edge, em poucos segundos.
4. Se aparecer "O Windows protegeu o computador": **Mais informações** › **Executar assim mesmo** (o jogo não tem
   assinatura paga — por isso o aviso).

**Enquanto joga:** uma janela minimizada com o nome do jogo fica na barra de tarefas — é o jogo funcionando; ela
fecha sozinha quando o jogo fecha.

**Fechar:** pelo **X** da janela ou pelo botão **Sair** do título. Tudo fecha junto, sem sobrar nada aberto.

**Saves:** ficam guardados no computador (fora da pasta do jogo). Fechar e abrir de novo mantém o jogo salvo.
**Atualizar o jogo** = apagar a pasta antiga e descompactar o zip novo: os saves continuam.

**Se algo der errado** (o LEIA-ME.txt dentro do pacote repete isto):

- "Outro programa está usando a porta …": feche o programa que usa essa porta, ou reinicie o PC, e abra de novo. O
  jogo não troca de porta sozinho, para não "perder" os saves.
- "… está terminando de fechar. Aguarde": abriu logo depois de fechar; o jogo abre sozinho quando o navegador
  terminar de guardar os saves. Não precisa clicar de novo.
- Dois cliques com o jogo já aberto só abrem outra janela do MESMO jogo (com os mesmos saves).
- Sem o Microsoft Edge no PC, o jogo abre no Google Chrome (ou no navegador padrão).

> Ainda não testado à mão noutro PC nem noutra conta do Windows — fica para o teste com pessoas
> (`docs/TESTE_COM_PESSOAS.md`, seção F8).

---

## 9. Editor no navegador (sem baixar nada)

Para quem só quer testar: o editor do VNbobo também abre como um site, no **Chrome ou no Edge do computador**
(no celular não). O **VNbobo para Windows** (seção 4) continua sendo o modo completo.

1. **Abrir:** entre em <https://erereck.github.io/vnbobo/> e clique em **Abrir o editor no navegador** (ou vá direto
   em <https://erereck.github.io/vnbobo/editor/>). Não precisa instalar nada nem criar conta.
2. **Onde os jogos ficam:** **Arquivo › Novo › Criar neste navegador**. O projeto fica guardado **dentro deste
   navegador, neste computador** (Arquivo › Abrir › **Projetos neste navegador**: Abrir, Renomear, Exportar .zip,
   Excluir). Recarregar a página reabre o mesmo projeto. **Limpar os dados de navegação do site apaga os projetos**;
   outro navegador ou outro computador não vê os projetos daqui. Quem quiser os arquivos à vista usa
   **Numa pasta do computador…**.
3. **Guardar uma cópia / passar para outra pessoa:** **Arquivo › Exportar › Exportar projeto (.zip)**. Para abrir
   o .zip noutro navegador: **Arquivo › Abrir › Importar projeto (.zip)…**. O mesmo .zip, descompactado dentro da
   pasta de projetos do VNbobo para Windows (`Documentos\VNbobo`), aparece nos Projetos locais — e o contrário também.
   Exporte de vez em quando: depois de 7 dias sem exportar o editor lembra, e a página Abrir diz como pedir ao
   navegador para não apagar os projetos (favoritos ou instalar como aplicativo). Importar um .zip de um projeto que já
   está aqui oferece **Criar uma cópia** (o título ganha "(cópia)"); se o .zip não trouxe alguma imagem ou som, o editor avisa.
   No celular o editor mostra "O editor é para o computador" (dá para continuar assim mesmo).
4. **Publicar:** **Jogo › Publicar** gera o site do jogo aqui no navegador e baixa um .zip:
   - **Baixar site (.zip):** descompacte e arraste a pasta para o **Netlify Drop** (<https://app.netlify.com/drop>)
     ou para o **Cloudflare Pages** ("Upload assets"); ou envie ao GitHub (o `PUBLICAR.md` dentro do zip explica);
   - **Baixar para o itch.io (.zip):** envie o zip no itch.io como jogo HTML (o passo a passo aparece na janela).
5. **O que não tem no site** (use o VNbobo para Windows): Jogar no Celular pela rede (publique e abra o link no
   celular), publicar direto numa conta (GitHub/Cloudflare/Vercel), scripts (o Editor de Scripts abre, mas os scripts
   não rodam na prévia nem viram site), Atualizar do roteiro, a imagem da prévia do link (WhatsApp/Discord) e a
   conversão do áudio para AAC (o site publicado pelo navegador fica um pouco mais pesado). Importar do PowerPoint,
   Trocar artes e as ferramentas de imagem funcionam no navegador.
