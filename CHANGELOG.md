# Changelog

Versão semântica para a engine; o formato do projeto (`novelo/N`), o formato de save
(`SAVE_FORMAT_VERSION`) e o perfil do jogador (`PROFILE_FORMAT_VERSION`) têm versões próprias, sempre
com migração.

## [Não lançado]

### F8 — Acabamento de VN comercial e produção em escala (25–28/10/2026; FECHADA no que é automatizável)

Um jogo de VN grande agora pode ser escrito em texto, gerado, revisado sem jogar, jogado com acabamento de VN comercial
e entregue num pacote Windows de dois cliques. Tudo aditivo: nenhum projeto, save ou perfil antigo precisa de
migração (`novelo/1`). Medido na aceitação com um projeto SINTÉTICO (3 capítulos, ~1.000 falas, 40 imagens com ruído).

- **Produção em texto:** `vnbobo roteiro` (pacote novo `@vnbobo/screenplay`) gera o projeto a partir de arquivos
  `.vnr` com IDs estáveis (regenerar mantém saves e "já lido"), encenação de vitrine, regras de continuidade como
  dados (`--verificar`), catálogo de imagens (`--catalogar`) e o fim do capítulo que conclui o capítulo; o projeto
  pode morar em qualquer pasta (`--dir`).
- **Revisar sem jogar:** `vnbobo snapshot` (um slide em PNG), `vnbobo revisao` (folha com cada fala ao lado do quadro)
  e `vnbobo caminhos` (texto de cada caminho e cobertura das escolhas, no jogo de verdade).
- **Jogador:** título desenhado (com "Sair" só onde dá para sair), tema do player por projeto, saves completos
  (páginas, apagar e substituir com confirmação, miniatura, gravação/carga rápida, histórico de falas que volta ao
  carregar — também pelo Continuar do título desenhado), opções de leitura e acessibilidade (opacidade da caixa, alto
  contraste, reduzir movimento/tremores, vibração, tela cheia lembrada), volume geral e aviso honesto de jogo sem som,
  revisita de capítulo que não mexe no jogo salvo, capítulos sem spoiler, avisos de conteúdo e opção de conteúdo
  sensível, estado "desta passagem" para menus e minijogos; todas as telas nativas só pelo teclado, com foco inicial e
  foco de volta (a pausa desenhada também anda pelas setas).
- **Pacote Windows do jogo:** `vnbobo export --windows` — o jogo, um servidor só leitura em 127.0.0.1, o Node e as
  licenças num .zip; abre no Edge com perfil próprio, sem instalar nada e sem internet; fechar pelo X ou pelo "Sair"
  encerra tudo; reabrir espera o navegador anterior soltar os saves.
- **Editor e ferramentas:** abrir projeto grande bem mais rápido; avisos novos no Verificar; Gelasio no lugar da Georgia;
  varredura de privacidade com fontes privadas fora do repositório.
- **Ainda manual / depois:** o pacote noutro PC, o Android de verdade e o jogo grande de verdade (`docs/TESTE_COM_PESSOAS.md`,
  seção F8); "Atualizar do roteiro" no editor (F8.03c, opcional); o que foi para a F9 está no `docs/PLANO_F8.md` §8.

### W19 — 3ª rodada da caça a bugs pelo uso real (24–25/10/2026)

Quatro lentes (um jogo grande feito do zero no editor, um PowerPoint novo que não é dos 3 jogos, a regressão da W18 e
uma sessão longa jogando) relataram 29 achados; 28 foram reproduzidos (1 bloqueador, 12 sérios) e os 28 consertados,
cada um com um teste que falha sem o conserto.

- **Jogo (player):** numa apresentação do PowerPoint que **não** é quiosque, cada toque mostra a próxima animação "Ao
  Clicar" e só depois troca de slide (antes o 1º toque pulava o slide e o conteúdo "Ao Clicar" nunca aparecia); a
  música "Tocar entre slides" não se empilha mais ao voltar ao slide que a começa (uma cópia por arquivo); o áudio com
  "Ocultar durante a apresentação" não aparece no jogo (nem pausa a música se tocado); com "Só deixar avançar
  quando…" falso, o ▶ some e o toque faz os botões do slide pulsarem; os sons do "Tocar som…" ficam num cache com teto
  de 16 MB, liberado na tela de título (antes cada som diferente somava ~2 MB para sempre: 257 MB → 80 MB numa sessão
  de 100 falas com voz); terminar o jogo (o fim do capítulo que volta à tela de título) não deixa mais o "Continuar"
  levando de volta ao fim.
- **Importar do PowerPoint:** o "Tocar som" das Configurações de Ação e o Som de uma animação tocam (antes eram
  descartados com o relatório dizendo "convertido"); vídeo WMV e imagem EMF/WMF são avisados na importação e no
  Verificar, e o site publicado (e o "Jogar no Celular") não pede mais o arquivo — o vídeo vira a imagem parada, a
  imagem vira uma forma vazia; o Zoom de Seção com "Voltar ao Zoom" volta no fim da seção; o link para uma
  Apresentação Personalizada vai ao 1º slide dela; o relatório diz só as perdas reais do Slide Mestre/layout, com os
  nomes (antes 47 avisos falsos de espaço reservado), e ganhou "Link do PowerPoint convertido em parte"; as regras do
  JANTAR no perfil Genérico só valem no JANTAR, reconhecido pelo VBA dele (num PowerPoint novo, o "Ao clicar"
  desligado e o rótulo ActiveX ficam como o autor fez); o texto do rótulo ActiveX é importado.
- **Editor:** o **Novo Capítulo** liga o fim do anterior a ele (e pode travá-lo até o anterior terminar); **Renomear
  Capítulo › "Ao terminar este capítulo"** diz para onde o jogo vai, e a ligação acompanha o último slide em qualquer
  edição; a tela Capítulos da prévia mostra o capítulo travado; o **Inventário** liga os itens a uma lista que já
  existia, aceita a imagem do item **"Do computador…"** e dá 2 linhas de 19 pt ao nome do item; "Escrever fala neste
  slide" põe o cursor na fala; a frase do Substituir Tudo certa (e 74–100 ms → 1–3 ms em 1.060 falas); Ctrl+L pelo
  título do capítulo ("A Travessia 50"); o Contador do HUD sugere a variável do capítulo certo; o Novo Personagem não
  repete cores a cada 8; as Configurações de Ação respondem num botão com macro importada; Transições › **"Ao clicar
  com o mouse"** (fora do quiosque); a condição "Já visitou os slides…" fica escolhida e o Excluir Slide não repete um
  slide nela; Marcadores/Numeração ficam desligados na caixa de fala, com a explicação.
- **Mapa e Verificar:** a Mochila no HUD não estilhaça mais o Mapa do Jogo (17 blocos → 5 num capítulo pequeno); o
  Verificar Jogo tem o grupo "Imagens, sons ou vídeos que o navegador não mostra" (`asset.unsupportedFormat`).
- Nenhum save, perfil ou versão do formato mudou (`novelo/1`).

### W19 — o projeto agora se chama VNbobo (24/10/2026)

O nome provisório "Novelo" virou **VNbobo** (decisão #23 do Erick), como os outros projetos dele. Tudo o que se vê e o
que o desenvolvedor usa mudou; tudo o que já estava salvo continua funcionando. As entradas abaixo desta (W18 para
trás) são o histórico e continuam com o nome de então.

- **O que mudou de nome:** o editor (título da janela, tela inicial, Opções, mensagens), o site publicado (o nome da
  engine no aviso de arquivo aberto direto, no `PUBLICAR.md` e no `LICENSES.txt`; o nome e o título do jogo são os do
  jogo, como sempre), o pacote portátil
  (`VNbobo-portatil.zip`, `VNbobo.cmd`, `LEIA-ME.txt`, a janela preta), a CLI (`npm run vnbobo -- …`), os pacotes npm
  (`@novelo/*` → `@vnbobo/*`), as variáveis de ambiente (`NOVELO_*` → `VNBOBO_*`), as rotas e os ganchos de teste
  (`/__vnbobo/…`, `window.__vnbobo*`), a pasta padrão dos projetos (`Documentos\VNbobo`), do cofre de tokens
  (`%LOCALAPPDATA%\VNbobo\credentials`), das chaves de assinatura e do cache, os scripts dos jogos
  (`import … from 'vnbobo/kit'`; tipos em `scripts/vnbobo.d.ts`) e os guias.
- **O que continua funcionando (nada antigo para de funcionar):** `npm run novelo` (nome antigo da CLI) e as variáveis
  `NOVELO_*` (lidas quando a nova não existe); `Documentos\Novelo` continua sendo a pasta dos jogos de quem já a tinha;
  os tokens do cofre antigo (`%LOCALAPPDATA%\Novelo\credentials`) são copiados para o novo na 1ª publicação; as chaves
  de assinatura ficam em `%LOCALAPPDATA%\Novelo\signing` enquanto a pasta nova não existir; o pacote portátil antigo se
  atualiza para o VNbobo pelo atualizador de sempre (ganha um `VNbobo.cmd` ao lado do `Novelo.cmd`); a página do editor
  aberta antes de atualizar continua falando com o servidor novo (rotas `/__novelo/…` e cabeçalho antigos aceitos); os
  scripts com `'novelo'`/`'novelo/kit'` continuam publicando; os Workers da Cloudflare publicados antes continuam
  reconhecidos.
- **Quem vem do Novelo (correção final, depois das verificações):** o pacote atualizado troca o `LEIA-ME.txt` da pasta
  pelo do VNbobo e o `COMO_USAR.txt` antigo ganha uma nota sobre o nome novo; se `Documentos\VNbobo` foi criada vazia,
  os jogos de `Documentos\Novelo` continuam aparecendo; se as duas pastas têm jogos, a janela preta e a tela Abrir avisam
  quais ficaram na antiga (e o que fazer); o LEIA-ME e as janelas da atualização não mandam mais descompactar "por cima"
  de uma pasta Novelo nem citam `Documentos\VNbobo` para quem usa a `Documentos\Novelo`; os erros das variáveis citam a
  que a pessoa definiu (`NOVELO_BUILD_ALLOW`, `NOVELO_FFMPEG`).
- **O que ficou com o nome antigo DE PROPÓSITO** (ids técnicos gravados em disco, no navegador e nos sites): o id do
  formato `novelo/1` e os outros ids de esquema (`novelo-build/1`, `novelo-save/1`, `novelo-update/1`…), as chaves dos
  saves e do editor no navegador (`novelo:<projeto>:…`, `novelo.editor.*`), os caches do jogar sem internet, o canal da
  atualização (`novelo-update.json`), a etiqueta `novelo` dos Workers. Lista completa e motivos:
  `docs/CONTRATO_MUDANCAS.md`, "W19 — rename"; o porquê do formato: `docs/FORMATO.md`.

### W18 — 2ª rodada da caça a bugs pelo uso real (23/10/2026)

Cinco lentes novas (o autor avançado, o jogador no celular, dados maliciosos, a regressão da W17 e a troca de versões)
acharam 22 bugs (nenhum bloqueador, 8 sérios); os 22 foram reproduzidos e consertados, cada um com um teste que falha
sem o conserto.

- **Publicar:** as **Anotações** dos slides não vão mais para o site publicado (nem para o "Jogar no Celular"); título,
  descrição e idioma com `$'`, `` $` ``, `$&` ou `$$` publicam certo (antes um `$'` publicava um site que nunca
  carregava).
- **Jogo (player):** republicar sem mudar o capítulo não manda mais baixar de novo o que já foi baixado (e, quando
  mudou, o "Baixar de novo" pega só o que falta e o aviso diz a verdade); o jogo que carregava com o app em segundo
  plano começa pausado (sem som); o **Voltar** do Android cancela o "Baixar capítulo" e fecha a caixa de texto do slide;
  o ❚❚ e o menu rápido saem de cima da Mochila e do placar do HUD; rolar as Configurações com o dedo na barra de volume
  não muda o volume; o ▶ "toque para continuar" some onde tocar não avança (Escolha, minigame em andamento, "Tocar na
  tela avança a fala" desligado, quiosque); um código de save gigante (bomba de compressão) é recusado sem travar; o
  nome de carta com `$` sai certo nos avisos do Deck e da Loja.
- **Editor:** Trazer para a Frente/Enviar para Trás funcionam em slide com layout e dizem por que não mudam quando o
  objeto já encosta nas vagas; Home num item numerado vai ao começo do texto; listas com o **recuo deslocado** do
  PowerPoint (o marcador na margem, a linha quebrada alinhada com o texto), **Aumentar/Diminuir Nível da Lista** e
  Tab/Shift+Tab no item; **Animações › Gatilho › Ao Clicar em** (a animação toca ao tocar no objeto); a Nova Fala não
  copia mais a Transformação de 2 s da entrada da cena; a fonte nova de um modelo de layout aparece na hora; as frases
  do alcance ("Só nesta fala…") certas; o botão da aba Fala inteiro acima da barra de status.
- **Texto (render):** o marcador de uma lista com recuo deslocado fica dentro da caixa (antes saía à esquerda) e o texto
  animado letra a letra de um parágrafo com recuo fica no lugar.
- **Verificar Jogo:** avisa o gatilho de animação sem "Recebe Toque" num slide que avança ao tocar em qualquer lugar.
- **Pacote portátil:** a 1ª atualização apaga as pastas antigas `node\` e `app\` (~140 MB); a atualização "só o editor"
  voltou para baixo de 2,5 MB; `npm run editor` avisa quando a janela preta aberta é de OUTRA versão.
- Nenhum save, perfil ou versão do formato mudou.

### W17 — Caça a bugs pelo uso real (23/10/2026)

Cinco personas usaram o Novelo como de verdade e acharam 48 bugs; os 48 foram reproduzidos e consertados (cada um com
um teste que falha sem o conserto).

- **Jogo (player):** um toque no palco (ou o "Fogo") não pula mais o minigame de script de um slide de fala — só o
  resultado do minigame navega; a derrota decidida no "Ao entrar" não prende mais: "Tentar de novo", "O último save" e
  "Continuar" voltam ao último ponto jogável; o save num slide que o autor apagou continua no trecho mais perto (com
  aviso), não no começo do jogo; a variável que mudou de tipo converte o valor do save; capítulo baixado joga sem
  internet mesmo depois de uma visita online à versão nova (o título avisa) e não espera a rede ruim; a música "tocar
  entre slides" volta depois de Carregar; "Pular minigames" ligado no meio vale na hora; "Carregando…" aparece já no 1º
  segundo com a rede lenta; o "Atualizar" da versão nova guarda o que o jogador acabou de fazer; a porcentagem do
  "Baixar capítulo" conta os MB.
- **Editor:** **Novo Capítulo…** e **Renomear Capítulo…**; no Modo Roteiro, "Nome: fala" troca o falante e o Backspace
  na linha vazia apaga a fala; a Nova Fala depois de uma Escolha não copia os botões; o áudio inserido aparece no palco;
  Ctrl+A no Slide Mestre seleciona os objetos; o código do Editor de Scripts entra na recuperação depois de uma queda;
  reabrir o mesmo projeto não fica mais "somente leitura"; com o Novelo (a janela preta) fechado, Salvar e Publicar
  dizem o que fazer; o aviso vermelho de "não salvou" sai quando a gravação seguinte dá certo; pastas com nome que não
  serve aparecem na tela Abrir com o nome certo; o servidor fora do ar é avisado e as miniaturas voltam; abrir e fechar
  projetos não vaza mais memória; confirmações aparecem como informação (não como alerta); excluir um slide leva a
  condição "visitou o slide…" junto; trocar o tipo de uma variável ajusta as condições; "1.500" é mil e quinhentos.
- **Verificar Jogo:** os slides que ninguém alcança apontam o slide que causa (ex.: "Aqui o jogo termina… e nunca segue
  para os 12 slides seguintes"); acusa a condição "visitou o slide" de um slide que não existe, a comparação de uma
  variável com um valor de outro tipo e o script que grava variável que não existe.
- **Publicar:** com o "Domínio próprio" vazio, o domínio ligado no GitHub **continua** (o Novelo só liga ou troca o
  domínio; desligar é no GitHub); "Mudar a configuração deste destino…" no **Mudar destino ▾**; a troca de tipo de uma
  variável conta como mudança que afeta os saves.
- Números grandes (9876543210) aparecem sem casas decimais falsas.
- Nenhum save, perfil ou versão do formato mudou.

### W16 — Depois da F7: acabamento (22–23/10/2026)

- **Publicar responde no clique:** num projeto grande (o JANTAR), o clique em **Publicar** já mostra "Preparando a
  publicação… 0 s" com o botão desabilitado — antes a janela ficava parada uns segundos. Logo depois de abrir o projeto,
  enquanto o editor ainda carrega as imagens, a janela diz que está esperando o servidor do Novelo; se ele não responder
  em 2 minutos, o Publicar para e diz o que fazer (nada é gravado, gerado nem enviado).
- **Mapa do Jogo sem espera:** as imagens dos blocos que você provavelmente vai abrir (o bloco embaixo do ponteiro, os
  ligados ao selecionado, os que estão à vista) carregam antes do clique — o slide aparece em ~30–60 ms (era 0,2–0,7 s).
- **Minigame de script sem internet:** com dois slides seguidos usando o mesmo minigame de script, o 2º tenta carregar
  de novo — sem internet mostra o cartão Vencer/Perder/Pular dele; com a internet de volta, joga.
- **Reimportar do PowerPoint mais leve:** o que o projeto já tem não volta pela página (numa reimportação do JANTAR,
  149 MiB a menos passando pelo navegador); um pacote sem o leitor de macros para a importação com uma mensagem clara
  (antes importava em silêncio sem macros nem músicas).
- **Site publicado mais discreto:** o `project.json` publicado não diz mais de que arquivo do PowerPoint saiu cada
  música, tabela e variável.
- **Engine pública pronta para publicar:** `npm run publicar-engine -- --com-local` monta a cópia da engine como a de
  um `npm ci` (sem baixar nada), roda todos os testes nela com e sem `local/` e termina com **ENGINE PÚBLICA: PRONTA** e
  os seus passos (pasta nova, 1 commit, repositório novo e vazio, o push é seu); a versão seguinte é um espelho
  (`robocopy … /MIR`). A rodada de 23/10 ficou pronta em 40 min.
- Por dentro: os avisos de licença numa entrada própria (`@novelo/assets/notices`), a entrada pura
  `@novelo/deploy/browser`, os roteiros do Edge com o player em dia, testes mais firmes com a máquina carregada (o 1º
  toque no Android emulado, a varredura do formato, o servidor de teste da importação, o diálogo de confiança).
- Nenhum save, perfil ou versão do formato mudou.

### F7 — Publicação com 1 clique e extras (17–22/10/2026; FECHADA no que é automatizável)

- **Publicar com 1 clique (D1, B1, D2):** **Jogo › Publicar ▾** escolhe o destino — **No GitHub Pages**, **No
  Cloudflare**, **Na Vercel**, **Pacote para o itch.io**, **Arquivo .zip** ou **Só gerar a pasta** — e **Contas de
  publicação** guarda a conta. O editor abre o GitHub com o formulário do repositório e o do token já preenchidos; o
  token fica **cifrado pelo Windows** neste PC (nunca volta à página, nunca vai para o projeto, o site, um log ou um
  commit). Antes de enviar, uma **confirmação** mostra o destino, o endereço, se o site fica escondido dos buscadores,
  quantos arquivos mudam e quanto vai pela rede; só **Publicar agora** envia (salvar, o salvamento automático, um atalho
  ou reabrir a janela nunca publicam). Depois, **No ar ✓** com **Copiar link** e o QR do site. O GitHub recebe tudo num
  envio só (sem esbarrar no limite de pedidos), o repositório guarda **só a versão atual** e a 2ª publicação manda só o
  que mudou. O Novelo **lembra o endereço** do site: o link no WhatsApp/Discord sai com a imagem da capa. O site sai
  **escondido dos buscadores** por padrão e com os avisos de licença (`LICENSES.txt`). Na linha de comando:
  `novelo export --zip/--itch` e `novelo deploy` (só com a resposta digitada; `--yes` exige o token por variável).
- **Republicar sem misturar versões (B1, R1):** os pedaços do jogo publicado têm o conteúdo no nome e a versão anterior
  fica no ar enquanto alguém joga; quem está no meio da partida recebe "Jogo atualizado" e continua (o slide apagado
  leva ao destino certo), e o par "projeto + manifesto" é conferido pela impressão digital do arquivo (G4). Aberto com
  dois cliques no `index.html`, o site explica que precisa de um endereço `http`.
- **Importar do PowerPoint no editor (I1, I2):** **Arquivo › Abrir › Importar do PowerPoint…** (ou arrastar a pasta do
  jogo): o importador roda dentro do navegador (o mesmo da linha de comando), com a mídia em fluxo — o SUB inteiro cabe
  —, o original **só é lido** e o projeto abre "em migração" com o **Relatório da importação** em texto simples (os 63
  avisos explicados para quem não programa). **Reimportar do PowerPoint** traz as mudanças de novo sem perder as
  edições.
- **Editor sem instalar que se atualiza (U1):** o pacote portátil ganhou o atualizador assinado — "Versão nova do
  Novelo" na barra de status, **Atualizar** baixa só a parte que mudou (uns 2,5 MB quando só o editor muda), confere a
  assinatura, salva antes e reabre; **Voltar à versão anterior** em Arquivo › Opções › Atualizações. O 1º zip com o
  atualizador sai do Erick, com a chave dele. O pacote leva os avisos de licença do Node.js, da libvips (LGPL) e de todo
  o código de terceiros — o empacotador **para** se faltar algum.
- **Ferramentas de imagem (M1):** **Remover Plano de Fundo** (sugestão automática, **Marcar Áreas para Manter/Remover**,
  tolerância; sem IA), **Cor Transparente…** (só a área ligada ao clique, se quiser), **Restaurar Imagem Original** e
  **Proporção ▾** ao lado do Cortar. A imagem nova lembra de qual saiu (`derivedFrom`, G13): "Limpar mídia não usada"
  não apaga a original.
- **Artes melhores (A1):** **Trocar por versões melhores…** compara as imagens do jogo com uma pasta ou um arquivo do
  PowerPoint (só lidos) e marca só as versões MAIORES e bem parecidas; **Aplicar** troca em todo o projeto numa entrada
  de desfazer.
- **Segurança e privacidade (S0, L1):** o servidor local do editor **nega por padrão** toda gravação que não venha do
  próprio editor; nenhum token em saída nenhuma (conferido com um token "canário" em 12 lugares, inclusive os processos
  filhos). Os perfis dos jogos saíram do repositório; a varredura de privacidade dá **0** achado bloqueante na árvore da
  engine, nos sites dos 3 jogos e em tudo o que é distribuído; `npm run publicar-engine` prepara a engine pública (MIT,
  "Erick (EriLab)") com o `THIRD_PARTY.md`.
- **Formato (T1, tudo opcional — `novelo/1` continua, nenhum save muda):** `projectSha256` no manifesto, `derivedFrom`
  nas imagens, a tolerância da troca de cor (`clrChange`), as funções `left()`/`slice()` (o ⌫ do Teclado de senha) e o
  nome dos módulos de script conferido num lugar só. "Continuar" depois de Carregar volta ao ponto carregado.
- **Aceitação (AC1, 22/10/2026), com 3 revisões independentes (segurança, privacidade, produto):** o caminho do Erick —
  o SUB corrigido e publicado no GitHub de TESTE com **2 cliques** do Publicar ao envio, 3 rodadas seguidas, "No ar ✓"
  em ~40 s, a 2ª publicação com 33 KB — e o do amigo — o pacote portátil extraído num PC sem Node, o `.pptx` e o JANTAR
  original importados (o original intacto), uma fala editada, o `.zip` jogado do começo ao fim no celular emulado e o
  pacote do itch.io num quadro de outra origem com os saves de volta. O que as revisões acharam foi corrigido (o
  principal: o pacote portátil sem os avisos de licença).
- **Fechamento (arquiteto de plantão, 22/10):** a F7 não deixou guarda de campo no formato (tudo o que ela pôs é aceito
  por padrão; um teste novo prende isso e as varreduras de guarda estão vazias); o ffmpeg roda com um ambiente mínimo; o
  teste do importador no Edge virou um projeto opt-in; o guia (`docs/COMO_USAR.md`) conferido botão a botão no pacote
  portátil; o pacote portátil remontado com o guia final. A conferência do portão na cópia da engine pública (item 8 do
  `npm run publicar-engine`) ainda acusa a montagem por junções — pedido aberto ao dono da exportação. Portão global
  verde (22/10: 27 configurações de tipos, 437 arquivos / 6.006 testes, formatação). Fica para o Erick
  (`docs/TESTE_COM_PESSOAS.md` §10): o repositório e o token de verdade, publicar o SUB e abrir o link num Android, a
  chave das atualizações com a reserva offline e o amigo com o 1º zip com o atualizador.

### F6 — Lógica sem código e scripts (18–21/10/2026; FECHADA no que é automatizável)

- **Aceitação (L11, 21/10/2026), com verificação independente:** medido no editor de verdade (Edge, build de produção),
  contando cliques como uma pessoa: o **placar que aparece em todas as telas** sem copiar slide em 36 cliques (a forma de
  antes, copiando o rótulo em cada slide, levava 67), a **mochila** com chave/mapa/lanterna e a porta que só abre com a
  chave em 55, o placar e o "tablet" de uma **cópia do JANTAR** refeitos UMA vez cada pela interface (e o jogo jogado
  depois), e o **Heli escrito como script** no Editor de Scripts e jogado no celular emulado (vence e perde). O que a
  aceitação achou foi corrigido: o **Publicar pergunta se você confia** num projeto recebido com scripts (sem a
  confiança, nada é empacotado nem publicado); as caixas **"Mudar variável"/"Dar item"**, o **"Se…"** e o **Contador**
  usam a variável que você criou, ligou ao HUD ou escolheu por último (antes caíam na 1ª da lista — com "Vida" e
  "Placar", somavam em "Vida"); a prévia **encolhe** quando o Editor de Scripts fica encaixado ao lado; o **"Jogar no
  Celular" leva os scripts** do projeto (só com a confiança); "esconder slide", "pular slide", "QTE" e "contagem" acham
  o comando certo na Pesquisar comandos. Guias novos: `docs/COMO_USAR.md` §7 (placar e mochila, componentes, regras,
  minigame deste slide, dados, mapa, scripts e "Do VBA para o Novelo") e o roteiro do teste com pessoas da F6
  (`docs/TESTE_COM_PESSOAS.md` §9). De passagem (F7): os perfis dos jogos saíram do repositório para `local/profiles/`.
- **Fechamento (arquiteto de plantão, 21/10):** a guarda da F6 saiu — o formato aceita a lógica nova por padrão (só quem
  pede explicitamente recusa); um teste novo varre o repositório e cobra a constante única em todo lugar que valida
  (achou e corrigiu a ferramenta de fidelidade). Nenhum save, perfil ou versão do formato mudou. Fica para o Erick: o
  teste de vocabulário e o teste com pessoas (o critério do amigo continua aberto até lá), o Android de verdade e a
  migração do JANTAR dele. O modelo "Novela visual" continua sem o HUD de exemplo (pergunta ao Erick).

- **Formato (L00):** regras do slide e do capítulo, temporizadores, "Mostrar na sequência só quando…", "Só deixar
  avançar quando…", HUD do capítulo, Contador/Barra (`meter`), "Trocar imagem conforme…", componentes, colunas tipadas
  nas tabelas, itens da mochila e a função `slideTime()` — tudo OPCIONAL (`novelo/1` continua; nenhum save muda). Um
  Novelo antigo que abre um projeto com a lógica nova recusa com uma frase clara ("este projeto usa a lógica da F6 (…) —
  atualize o Novelo").
- **Jogo (L02):** o player e a prévia jogam a lógica nova — regras que disparam por mudança (sem perder nem repetir
  disparo), temporizadores no relógio do jogo, o HUD do capítulo por cima de todos os slides (com toque só nos botões
  dele), barras, imagens que mudam conforme uma variável e os scripts do projeto (minigame em JS/TS e "Executar
  macro:"), com a animação do script andando e parando quando o slide sai.
- **Verificar Jogo (L03):** 17 avisos novos em pt-BR (variável que não existe, regra que se redispara, HUD que cobre um
  botão, link para slide com condição de sequência, texto pequeno no celular, menu num slide "tocar em qualquer lugar"…)
  e o grafo do Mapa do Jogo.
- **Build (L04-A):** os scripts do projeto são empacotados SEM executar nada do projeto no computador (sem `postcss`,
  `.env` nem imports para fora de `scripts/`; a conferência falha fechada) e o site publicado sai com CSP (sem `eval`).
- **Editor:** Variáveis e Dados em grade de planilha (colar do Excel/Planilhas, importar .csv do Excel em português,
  renomear trocando os usos — inclusive a configuração dos minigames; L05); condições, Regras do Slide e do Capítulo,
  "Avançar após N s para…", "Minigame deste slide", Se/Senão em blocos, selos na faixa e o "esperando…" no F2 da prévia
  (L06); o esqueleto da F6 (tabelas e scripts no documento, HUD protegido, Pesquisar comandos com palavras do usuário;
  L01).
- **Fim da onda 1 (arquiteto de plantão, 19/10):** o editor passa a GRAVAR a lógica nova (antes ela funcionava só na
  prévia); num projeto importado ainda "em migração", temporizadores, regras e condições de objeto viram ajustes que
  sobrevivem à reimportação; a prévia mostra a mudança nos Dados sem salvar; o player publicado aceita a lógica nova; o
  link morto de uma Regra do Capítulo aparece uma vez só no Verificar. De passagem (ganchos da F7): Redefinir Imagem numa
  imagem sem fundo volta à original, e a faixa ganhou Cor Transparente, Restaurar a Original, Versões melhores e
  Proporção ▾. Falta a onda 2 (componentes, HUD no editor, Mapa, Editor de Scripts) e o teste com pessoas.
- **Scripts no site publicado (L04-B):** o player carrega os minigames e as macros de script do projeto (com uma nova
  tentativa sozinha numa queda de rede e um cartão claro quando não dá); "Baixar capítulo" leva os scripts e as imagens
  que mudam conforme uma variável; a CSP vem no próprio player.
- **Componentes (L07):** Inserir › Componentes ▾ — Escolha, Teclado de senha, Campo de Texto, Contador, Ponto de save e
  Game over / Tentar de novo, por formulário, reabertos como o SmartArt (Editar Componente…, Converter em Formas).
- **HUD do Capítulo (L08):** placar, vida e mochila UMA vez por capítulo, por cima de todos os slides — no jogo, no palco
  e nas miniaturas; Barra, Temporizador/QTE, Inventário (com os itens criados no próprio formulário), Deck e Loja.
- **Mapa do Jogo (L09):** Exibir › Mapa do Jogo — o fluxo do jogo inteiro em blocos, com os achados do Verificar, num
  Worker; clicar leva ao slide.
- **Guia Desenvolvedor (L10):** Editor de Scripts (Alt+F11) com o CodeMirror 6 — erros de tipo, autocomplete com os
  nomes do projeto, dicas em pt-BR para quem vem do VBA, Console, confiança por projeto e "Reescrever em script…".
- **Fim da onda 2 (arquiteto de plantão, 21/10):** o HUD não escurece mais o jogo por baixo no player; reabrir sem
  internet um capítulo baixado joga também os minigames de script; o Ponto de save mostra o nome do local na lista de
  jogos salvos; um toque durante a transição completa a transição e não conta para o slide seguinte (o toque duplo no
  fim não pula mais a tela final); "Escolhas" sem nada selecionado abre "Criar escolha…"; Ctrl+M no Editar HUD cria o
  slide no fim da história; com o Mapa aberto, Delete/Ctrl+D não mexem no palco escondido. Privacidade (F7): o site
  publicado não leva mais o nome de arquivo que o PowerPoint gravava como descrição das imagens (1.551 nos sites do SUB e
  do JANTAR). Faltava a L11 (aceitação, guarda → aceitar, Heli como script — feita: acima) e o teste com pessoas.

### F5 — Camada de visual novel (16–18/10/2026; FECHADA no que é automatizável)

- **Onda 3 — aceitação (V08, W9, 17–18/10/2026), com verificação independente:** o capítulo de teste escrito no editor
  (61 falas, 0 objetos copiados entre slides), o JANTAR compactado reestilizado numa edição (725 falas), o capítulo jogado
  no Android emulado e o começo de um "Ato III" numa cópia do Salve com a caixa do Ato II, medidos no Edge. O que a
  aceitação achou foi corrigido: **Recortar + Colar** de um slide da camada de VN no mesmo projeto agora é o mesmo que
  arrastar a miniatura (o slide fica com o layout e a herança; recortar a 1ª fala de uma cena não muda o palco das
  outras; página NVL/chat re-encadeada ou recusada com a frase do arrastar) — antes impedia gravar ("objeto duplicado");
  as falas escritas **depois de um passo de movimento** esperam o toque (passavam sozinhas); "Daqui em diante" no Formatar
  Plano de Fundo leva a cor também; a mensagem "Mudou também N slides…" some em 10 s e não engole o clique; o menu
  Inserir modelo ▾ do Slide Mestre rola em telas de 768 px; e o gesto novo **Jogo › Layouts de Jogo › Reajustar o texto
  das falas** (depois de mudar a fonte de um layout ou de compactar).
- **Fechamento (arquiteto de plantão, 18/10):** os validadores do formato **aceitam por padrão** os campos do slide
  vinculado (a "guarda da F5" só liga com `{ f5: 'refuse' }` explícito — a CLI passa `refuse` quando pedido); todo
  programa da engine já resolvia o slide vinculado. Nenhum save, perfil ou versão do formato mudou na F5 (`novelo/1`,
  `SAVE_FORMAT_VERSION` 1). Falta o teste com pessoas (`docs/TESTE_COM_PESSOAS.md` §8).
- **Onda 2 (W9, 17/10/2026), cada tarefa com verificação independente:** no editor, o **Painel de Fala** grava a fala
  (falante, ênfases, "???", expressão, lado, página nova, balão no sprite de quem fala) e mede a fala longa — o ajuste é
  refeito no mesmo gesto quando o texto mostrado muda sem digitar; o **Modo Roteiro** lista a seção como "Nome: fala" e
  **colar** do Word, do Docs, de uma página web ou do WhatsApp (Android, iPhone, Web) vira N falas vinculadas numa entrada
  de desfazer; Ctrl+1..9 troca o falante também nas falas com layout; **a camada de VN está ligada nos projetos novos** (o
  "Novela visual" sai com layout); num importado "em migração" a Nova Fala pede "Concluir migração" antes. A faixa de
  miniaturas mostra os selos "vinculada a N"/"base de N" e **blocos de falas recolhíveis** (o ep1 compactado do SUB: 1.071
  linhas → 278). **Compactar falas…** (Jogo › Layouts de Jogo) transforma um importado em falas vinculadas com layout, por
  seção, conferindo cada slide contra o original antes de aplicar. No player: **histórico**, **pular só o lido**,
  **Auto**, **voltar fala**, **3 tamanhos de texto**, **leitura em retrato** no celular em pé, **lupa** por toque longo nas
  cartas, menu rápido de um toque e o capítulo baixado com a família das falas.
- Fim da onda 2 (arquiteto de plantão): "Grande"/"Muito grande" nunca deixam a fala menor que no tamanho Normal (o Salve
  ficava com as caixas até 11 % menores); o verificador não conta como alvo de toque um botão oculto que nada no jogo
  mostra (os minigames continuam contando); as miniaturas esperam a faixa parar de rolar; os selos entram no nome que o
  leitor de tela lê; Falante… e renomear um personagem refazem o ajuste da fala. Nenhum save, perfil ou versão do formato
  mudou.
- **Onda 1 (W9, 16–17/10/2026), cada tarefa com verificação independente:** o player e a prévia RESOLVEM o slide
  vinculado (fonte com cache por pedaço; ganchos para o histórico, pular lidos, Auto, voltar fala, arrasto e tamanho do
  texto de fala); o verificador, o `novelo build`/`report`, a capa e a fidelidade conferem o slide RESOLVIDO (os 3 jogos
  com o mesmo relatório e os mesmos pedaços, byte a byte); o importador marca as caixas de fala e as etiquetas de nome
  (`text.role`) nos 3 jogos; no editor: Nova Fala vinculada, alcance da edição sempre à vista ("Só nesta fala / Daqui em
  diante / Sequência toda / Todas as falas com o layout"), Desvincular, excluir a base sem perder o palco, Personagens com
  imagens por arco e expressão (Pose ▾), Layouts de Jogo com o Slide Mestre e 11 modelos (ainda fora do Novo projeto),
  zonas de música na faixa de miniaturas e a detecção da compactação dos importados.
- Fim da onda 1 (arquiteto de plantão): o formato reaproveita o segmentador de letras (resolver 1/3 mais barato no
  navegador), ganha o aviso `text.roleAmbiguous`, o Duplicar layout leva as entradas da caixa e o retrato da vaga mantém
  o quadro do modelo (com o nome como texto alternativo); no editor, o "semelhante" separa os kits de fala, a frase do
  alcance de uma edição do layout sai depois do quadro (`noteEntry`), o painel Verificar diz em quantos slides o achado
  aparece, a faixa ganhou Vínculo/Personagens/Layouts de Jogo, o Delete de uma base que traria de volta um objeto do
  jogo pede a herdeira, e a calha das zonas de música só aparece com música. Nenhum save, perfil ou versão do formato
  mudou.
- Formato (V01, W8; aditivo, continua `novelo/1`, sem migração; `SAVE_FORMAT_VERSION` e `PROFILE_FORMAT_VERSION`
  iguais): os campos do slide vinculado que eram recusados desde a F0 passam a valer — `inherits` (herança por ID, com
  `ownBackground`), `line` (fala: falante, nome, expressão, lado, trechos, página nova, âncora, ajuste `fit` da fala
  longa), `overrides`/`removed` (sobrescritas e remoções do herdado), `layout` (`LayoutId | null`); layouts de jogo ADV,
  NVL, chat, balão e inline com vagas (fala, nome, retrato, caixa, ▶), tinta do falante, máquina de escrever
  (`appear`/`fade`/`custom`) e entradas das caixas; personagens com lado; preferências do jogador para Auto e pular lidos.
- `resolveSlide`/`createSlideResolver` (puro, determinístico, com cache por versão e `forget`): a semântica UMA vez no
  formato (FORMATO §5.3); integridade sobre o slide resolvido; Desvincular (`unlinkSlide`, com a linhagem `aliases` e
  todos os descendentes) e excluir a base sem perder palco (`promoteDependent`, `revived`, `pickHeir`); percursos que
  enxergam o que vem por sobrescrita e o que o mundo alcança (`collectWorldTargets`).
- **Guarda da F5:** `validateSlide`/`validateSectionFile` recusam os campos novos por padrão, com mensagem clara — player,
  build e editor continuam iguais até resolverem (`{ f5: 'accept' }`). Os 3 jogos importados não mudam.
- Revisão adversarial aplicada no mesmo dia (2 revisores, 23 majors + 12 minors). Testes de propriedade com mundos
  sorteados (rodada longa: 6.673 casos verdes). Tarefas das 3 ondas: `docs/PLANO_F5.md`.

### Build — música mais leve (W8, 16/10/2026)

- `@novelo/assets` converte música e efeitos para **AAC-LC 96 kbps `.m4a`** com o ffmpeg do `ffmpeg-static` 5.3.0
  (devDependency de build, GPL-3.0, roda como programa separado e nunca vai para o site; DECISOES #20). Escolhido por
  medição: duração a ≤ 1 ms e busca do recorte a ≤ 3 ms em 13 de 16 casos no Edge (MP3 VBR errava até 278 ms; Opus fora
  pelo iPhone). Música pequena fica como está (quando o AAC não economiza 10 %); mono sai mono; sem metadados; saída
  determinística com cache.
- Peso dos sites: SUB 174,33 → 140,14 MB (música 127,94 → 93,75 MB), Salve 12,57 → 12,02 MB, JANTAR 30,60 → 27,00 MB;
  o "Baixar capítulo" do ep2 pede 72,0 MB (antes 90,9).
- Sem ffmpeg (pacote portátil do editor, instalação sem devDependencies) a música vai como está e o Publicar avisa em
  português simples; o build nunca quebra. A nota não leva caminho local.

### F4 — Editor v1 (concluída no que é automatizável em 16/10/2026; falta o teste com pessoas e aparelho real)

- `@novelo/editor` (Vite + React 19 + Fluent UI v9), "tipo PowerPoint", grava o próprio `novelo/1`; onda A (E01–E05,
  E07, E09) feita, cada tarefa com revisão adversarial e verificação independente. Tarefas: `docs/PLANO_F4.md`.
- Documento e desfazer: comandos com patches e avisos, transação (prévias + 1 entrada), seções, assets, projeto e
  personagens, reparentar preservando a posição na tela, plano de links ao excluir; teste de propriedade no SUB
  (2.473 slides).
- Persistência: abrir/salvar incremental (só o que mudou), diário com "Recuperar…" (inclusive ao recarregar antes do
  autosave), trava entre abas, projetos importados "em migração" (edições viram `patches/editor.json` e sobrevivem ao
  `novelo import`), Salvar como, pasta do computador, modelos "Em branco" e "Novela visual", lançador e pacote
  portátil para quem não tem Node.
- Janela: faixa de opções adaptativa (1280/1366 sem rolar), KeyTips, Opções, Acesso Rápido, menus de contexto,
  perfis de teclado português (padrão) e inglês.
- Miniaturas e Classificação de Slides virtualizadas (SUB inteiro a ~19 ms por quadro), seções, arrastar com slides
  ocultos, Localizar/Substituir.
- Palco: seleção e transformação exatas (mover/girar/redimensionar/espelhar, grupos girados, Cortar), arrastar a ~18 ms
  por quadro num slide de 173 objetos, toque.
- Painel de Seleção (renomear/ocultar/travar/reordenar, grupos, proteção do Transformar) e texto rico (edição no
  lugar com uma pilha de desfazer, Fonte/Parágrafo, autoajuste medido; ida e volta sem perda nos 23.242 textos dos 3
  jogos).
- CLI: `novelo import` reimporta pasta "em migração" do editor (preserva `editor.json` e `patches/`). Assets: entrada
  pura `@novelo/assets/color-ops`.
- Onda B (E06, E08, E10, E11, E12, E13, E15 — W6, 15–16/10/2026), cada tarefa com verificação independente:
  - Organizar e área de transferência: Agrupar/Desagrupar sem mudar a aparência, Alinhar/Distribuir, guias fixas,
    réguas e guias inteligentes no arrasto; copiar/recortar/colar objetos e slides (também para OUTRO projeto, com as
    imagens, variáveis, músicas, fontes e minigames); recortar e colar um slide o MOVE (os links que levavam a ele
    voltam); Colar Especial; Pincel de Formatação; "Selecionar Semelhantes em Todos os Slides" (as 798 caixas de fala do
    JANTAR a partir de uma) — o Formatar com os semelhantes selecionados muda só o que foi mexido em todos, num desfazer.
  - Inserir e Formatar: formas, caixa de texto, imagens, áudio e forma livre; preenchimento, contorno, efeitos, tamanho
    em cm e texto alternativo; Cor/Correções/Cor Transparente das imagens (aparecem no palco antes e depois de gravar);
    Formatar Plano de Fundo com "Aplicar a Todos"; Definir como Plano de Fundo; música de fundo (Reproduzir em Segundo
    Plano) e Jogo › Músicas.
  - Transições e animações: galeria, opções, duração, "Avançar Slide" com a regra do toque, Visualizar; Painel de
    Animação (Iniciar/Duração/Atraso, reordenar, Reproduzir no palco), Pincel de Animação (também nos semelhantes); os
    efeitos criados no editor tocam igual aos importados dos mesmos modelos.
  - Camada sem código: Link (Ctrl+K), Configurações de Ação, lista de ações com todas as ações do formato, "Quando…",
    Variáveis, Recebe Toque, Área de Toque, Rótulo de Variável e Campo de Texto; dar um link num slide de fala marca o
    objeto como interface e o 2º destino diferente transforma o slide em menu (com aviso).
  - Prévia: F5 (do começo do capítulo), Shift+F5 (do slide atual) e Do Começo do Jogo sem gravar; "Ver como Celular"
    (800 × 360); Jogar no Celular por QR, com o celular recarregando a cada mudança e o aviso de rede Pública/firewall.
  - Verificar Jogo (num Worker; o SUB inteiro em < 1 s, textos para quem joga) e Publicar (Jogo › Publicar e Arquivo ›
    Publicar): site estático, "Colocar na internet" (passo a passo de 4 hospedagens com os limites conferidos) e .zip;
    o Publicar funciona também no pacote portátil (sem Node instalado).
  - Fala v0: Personagens, Falante (Ctrl+1..9), aba Fala ao lado das Anotações com Enter = Nova Fala (20 falas com 1
    ação por fala do mesmo falante e 2 na troca).
- Runtime: o Transformar (Morph) compara o conteúdo de um grupo sem a ordem dos filhos (nada muda nos 3 jogos
  importados). CLI: entrada `@novelo/cli/site` só com o gerador de sites.
- Onda C — integração e aceitação (E14, W7, 16/10/2026), com verificação independente e correção final:
  - Suíte de aceitação no Edge (`e2e/run-all.ts`): fumaça, roteiro de engenharia no ep3, jogo do zero pelo modelo
    "Novela visual" (20 falas, escolha, placar, condição, música, F5, celular, publicar e jogar o site), teclado e
    acessibilidade, as 5 tarefas de novato do Erick e do amigo, pacote portátil e desempenho — 19/19 verdes 3 vezes
    seguidas, todas as metas de desempenho cumpridas (1º slide ~1 s, Verificar o SUB < 1 s, Salvar o SUB < 0,2 s).
  - Menu de contexto pelo teclado em todas as regiões, com o foco voltando ao fechar; a dica aberta não engole mais o
    1º Esc das janelas; Ctrl+T/Ctrl+A seleciona todos os slides com o foco nas miniaturas; Selecionar Tudo da faixa
    seleciona o texto em edição; F6/Shift+F6 passam entre as regiões da janela.
  - Ctrl+B (Salvar, perfil português) funciona também com o texto em edição no palco (sem negrito e sem fechar a edição).
  - Placar legível: o Rótulo de Variável nasce preto ou branco, o que contrastar mais com o fundo, e a Página Inicial ›
    Fonte (fonte, tamanho, cor, negrito…) formata o rótulo; "Ver como Celular" avisa rótulo com pouco contraste.
  - Menu do botão direito sem os itens que não valem para o objeto (cabe num laptop sem rolar); "Nome do jogo" seleciona
    o nome sugerido; Recentes acompanha o título; Link sem texto selecionado liga a forma; "Jogar no Celular" avisa a
    imagem/som ainda não salvo (com "Salvar agora"); a faixa de miniaturas mantém o slide ativo ao redimensionar.
  - O Publicar do pacote portátil usa a pasta de cache do lançador. Roteiro do teste com pessoas:
    `docs/TESTE_COM_PESSOAS.md`.
- Guia de uso em pt-BR para o Erick e o amigo do JANTAR (`docs/COMO_USAR.md`, W7): jogar no PC e no celular, editor,
  publicar (GitHub Pages, Vercel, .zip), pacote portátil e problemas comuns.
- Lançador e pacote portátil (W7, arquiteto): `npm run editor` monta o editor de novo sozinho quando o código mudou e
  dá ao "Jogar no Celular" o jogo montado em dia; `npm run portatil` leva o jogo em dia e o guia (`COMO_USAR.txt`,
  para o Bloco de Notas) dentro do zip. CLI: o `PUBLICAR.md` de cada site manda servir só no próprio PC
  (`--bind 127.0.0.1`) e explica o 1º envio antes de ligar o Pages e o fluxo desligado em repositório privado.

### F2b — Minigames de verdade (em andamento; G1–G8 e G7b concluídas em 15–16/10/2026)

- Correções da aceitação final dos jogos (W7, 16/10/2026), medidas no site construído (Android emulado e PC):
  - Player: o direcional da cirurgia desvia das respostas (anda pela faixa de baixo e encolhe ao alvo mínimo de 44 px;
    0 % de resposta coberta nas 13 cirurgias, antes até 38 %); dica de 1ª vez nos labirintos de hover no toque
    ("Arraste o dedo em qualquer lugar…"); "Baixar capítulo" mostra o tamanho antes de baixar; sem internet, aviso
    que fala da internet e do "Baixar capítulo" e as imagens do slide voltam sozinhas com a rede; num slide que só
    avança pelos botões, tocar fora faz o botão pulsar (JANTAR, antes do labirinto das cobras); painel de saves opaco
    sobre a pausa do SUB; ⚙/⛶ da pausa sobreposta fora do HUD de dinheiro no PC; saves com o episódio ("Episódio 1 ·
    Prólogo").
  - Runtime: a música que começa durante uma queda de rede é tentada de novo (na volta da internet, na troca de
    slide e por tempo) em vez de sumir até a próxima faixa; o som curto que não baixou baixa de novo.
  - Jogos (patches privados): tutoriais do Heli, do Bird, da cirurgia e a tela da morte ensinam o toque e o teclado;
    digitar a senha errada no PC do ep3 avisa; as descrições das cartas do SUB cabem nas cartas (linhas mais juntas, mesma
    letra).

- Perfis dos jogos ligados aos minigames (G8, W6): as 20 salas dos labirintos do SUB viram slides do módulo do
  labirinto (portais, chaves, encontros e a porta da sala sorteada como resultados; entrada da rede e setas da prisão
  gravando o estado; variáveis do labirinto declaradas no save); deck + loja na pausa dos 3 episódios; os overlays de
  vitória/morte que o minigame controla perdem a navegação própria (a recompensa da batalha não some mais) e a vitória
  segue o "pegador" do original (a casa assombrada do ep1 termina, também no modo história); acelerador do Bird no
  Shift; alvos dos labirintos de hover só por arrasto (com o cursor de toque); cirurgia sem a variante que travava.
  Importador: parâmetros de perfil `params.slides[…].module`/`hoverGoals`/`challenge.description`,
  `params.moduleControlled`, `params.mazes` (passo de projeto `applyMazeStructure`). Patches do estado salvo nos
  arquivos (retrato/barra das batalhas, explosão do Heli, cirurgias e menus do Salve). Labirinto `ready` no player.
- Integração dos minigames (G8, passo 3): SUB, Salve e JANTAR reimportados (0 erro, patches 65/65 e 38/38 aplicados, 0
  aviso de integridade) e construídos com o player novo; inalcançáveis do SUB 52 → 15 (todos ocultos). A série SUB
  TESTE() inteira jogada no Edge pelo site construído — Android emulado (toque) e PC —, um save da série com dinheiro e
  deck conferidos na entrada de cada episódio e depois de fechar e reabrir, cada minigame jogado de verdade (batalhas,
  Heli, Bird, labirinto da rede e da prisão, casa assombrada, teclado, deck e loja na pausa, labirinto de hover), 0
  erro — com a batalha em modo de teste (`?dev=1&modules=battle`), o mesmo módulo que o site publicado roda desde
  16/10 (depois da batalha pronta, tutorial, casa assombrada, encontro do labirinto e chefe do ep2 foram jogados no site
  PUBLICADO sem parâmetro, Android e PC, 0 erro). Salve com as 13
  cirurgias e JANTAR com os labirintos de hover obrigatórios (cursor de toque e mouse) de ponta a ponta; modo história
  com o cartão nos 52 slides de minigame.
- JANTAR: a fala antes do labirinto das cobras só avança pela seta, como no original (a seta fica em cima da entrada
  do labirinto). No PC, clicar em qualquer outro ponto entrava no labirinto e voltava na hora, ou pulava o labirinto.

- Módulos prontos no player publicado: deck, loja, Heli, Bird, cirurgia do Salve, labirinto e batalha de cartas (desde
  16/10/2026) — todos os minigames do SUB e do Salve. Labirinto de hover do ep3/JANTAR como regra de dados (sem módulo),
  com o cursor de toque do runtime.
- Entrada de toque no runtime (G7b, W6): nos labirintos de hover, no toque, um cursor que nasce na entrada e anda
  relativo ao dedo (um quarto do movimento, desenhado pelo player, ≥ 44 px) — tocar direto no alvo não vale; com o
  mouse, o ponto fica preso no palco (sair da janela não atalha mais o labirinto); nos minigames, um 2º dedo não tira o
  controle do 1º (o submarino do Bird não salta); o ❚❚ some com o mouse num minigame rodando (Esc continua pausando).
- Acabamento F1 no celular (G7): controles de toque por disposição (fileira, dividido, direcional), opções dos
  minigames nas Configurações, ❚❚ fora dos alvos, campo de texto acima do teclado virtual, código de save (mostrar,
  copiar, colar, arquivo), capítulo offline, tela cheia, textos de jogador nos cartões dos desafios (patches).
- Runtime: o toque que FECHA a pausa não chega mais ao minigame do slide.

- `@novelo/modules` (novo): registro `builtin:<nome>` com maturidade (`stub`/`beta`/`ready`) e opções do jogador
  por módulo, kit comum (controlador por execução, config com variante `original`, sorteio uniforme × `RandomInt`
  do VBA, colisão AABB, sprites/cópias, relógios, controles de toque e arrasto com zona de início, HUD), hospedeiro
  falso de testes com conformidade medida contra o do navegador, esqueletos dos 8 minigames. Tarefas:
  `docs/PLANO_F2.md`.
- API de módulos (aditiva): `find`, `all`, `elapsed`, filhos de clone, `brightness`, `highlight`, `setClip`,
  `taps`/`tapped`, `pointer().touch`, `ui.toast`, disposição dos controles; `Game.devWinModule()` (modo dev).
- Runtime: `Slide.challenge.module` roda o módulo quando registrado; módulo do `pauseSlide` na sobreposição;
  toque na interface do minigame vai para o módulo; falha de módulo vira erro do jogo e conta como pular;
  `fadeOut`/`moveTo` no relógio do jogo; clone de molde movido nasce no lugar certo.
- Player: registra os módulos prontos; `?dev=1&modules=…` para testar os outros. Nada muda para o jogador até um
  módulo ficar pronto.

### F0 — Fundação (concluída em 13/10/2026)

- Monorepo (npm workspaces, TypeScript 7 estrito, Vitest 5, Vite 8 + PWA), regras para agentes.
- `@novelo/format` **novelo/1**: tipos, validador tipado, IDs estáveis, unidades, cores, transformações,
  linguagem de expressões segura, templates, migrações (projeto e save), helpers de percurso e
  navegação sequencial, relatório de importação, perfis de regras, patches, manifesto de build.
  Formato de save: versão 1.
- `@novelo/fonts`: substituições livres das fontes dos jogos e localização dos `.woff2`.
- Infraestrutura do importador: ZIP com acesso aleatório e XML com namespaces (testado no ep3 real).
- Esqueletos com contrato: geometry, render, runtime, player, importer, assets, verify, cli, fidelity.
- **Revisão adversarial do formato (T14) aplicada e formato congelado para a onda 1** (12/10/2026):
  - fidelidade: preenchimento próprio de imagens, ladrilhos em pt com DPI, câmera 3D (`scene3d`),
    `origin.raw` (XML original do que não tem campo), imagem pronta (`raster`), origem da duração das
    transições, `tmFilter`, tabulação, `tileRect`; semântica certa do `$` nas fórmulas
    (`keyframeValue`, o protótipo errava), regras do typewriter (`iterationUnits`), mídia "entre slides"
    por canal carry;
  - runtime/editor: semântica normativa de listas de ações, instantâneo de entrada + autosave
    elegível, slots por capítulo, série × capítulo, estado do mundo legível (`visible()`, `textOf()`),
    pausa como sobreposição (`pauseSlide`/`resume`), toque avança fala só fora de objetos `ui`, teste de
    toque normativo, contrato de módulos (resultados, checkpoint, config), música por caminho, entrada
    com teclas únicas e eventos semânticos, menus de escolha, IDs opacos (`forEachReference`,
    `remapIds`), migração de CONTEÚDO de saves (`redirects`, `aliases`, `saveFixups`), patches por ID
    estável com `test` e `sourceHash`, campos da F5 recusados até a F5, perfil do jogador
    (`PlayerProfile`), histórico/visitados/pilha com quadros, seções em pedaços, serialização canônica;
  - processo: portão por tarefa (`npm run gate`), testes separados por dono, barris completos,
    contratos com seções por tarefa, só o arquiteto muda o formato durante as ondas.
- **Onda 1 concluída** (12/10/2026; 9 tarefas, cada uma com duas revisões adversariais; portão global
  verde — 1 421 testes, inclusive os dos originais):
  - `@novelo/geometry`: 187 presets do ECMA-376 gerados, motor de fórmulas, `custGeom`, arcos OOXML,
    retângulo de texto; os 24 presets e os 4.084 `custGeom` dos jogos conferidos contra o censo.
  - `@novelo/importer`: pacote/tema/cores/formas/imagens/mídia/fundo (inclusive `useBgFill`, ladrilhos em
    pt, `p:pic` com preenchimento, ActiveX), texto com herança completa (caixa de fala branca, texto-dado,
    tabulação, fontes de símbolos, links), timeline e transições (4.220 efeitos), ações/macros/perfis
    (3.884 cliques com macro classificados), VBA (MS-OVBA), zonas de música, tabelas `.lab`, patches por
    ID estável, relatório JSON/HTML; contagens = censo nos 6 originais; SUB inteiro em menos de 2 min.
  - `@novelo/assets`: sniff/cabeçalhos puros, variantes WebP/JPEG com `colorOps` assadas, GIF → WebP
    animado, cache, fontes livres + `fonts.css`, limpeza de `game/media|fonts`; série SUB 26,7 MB.
  - `@novelo/runtime` (núcleo): ações (FORMATO §8.1), estado/saves/checkpoint/pilha, timeline
    amostrada (sanduíche SMIL, canal de movimento), typewriter, Morph, entrada gravável.
  - `@novelo/render`: formas, texto, imagens, efeitos, 3D por câmera, contorno composto, sombra interna,
    teste de toque normativo com ampliação e links de trecho; ep3 com 3,2 % de diferença média.
  - `@novelo/verify`: grafo de fluxo (call/return por regiões, pausa, `lastViewed`), becos, links
    mortos, alvos pequenos, privacidade, fontes, `endReachable` por capítulo.
- **Emendas do formato no fim da onda 1** (pedidos dos agentes, com evidência dos originais; nenhum dado
  gravado fica inválido — `docs/CONTRATO_MUDANCAS.md`, ARQUITETURA §11):
  - transição sem `p14:dur` dura o `spd` em qualquer tipo (o Morph sem duração deixa de ter 2 s);
  - `fill` ausente de comportamento = congelado até o fim do efeito; `ppt_*` sem `#` = valor atual do
    canal (Bounce contínuo); LETRA do typewriter continua o grafema (desvio do PowerPoint registrado);
  - ampliação do toque relaxada, campo de texto nativo, pilha em `retry`/`load`, pausa, quiosque e
    escolhas escritos no formato;
  - aditivos: `effectiveOverride` no formato, `NUMERIC_ANIM_ATTRS`/`RENDERED_ANIM_FILTERS`,
    `origin.rasterCandidate`, `MacroUsage.byRule`, códigos `project.integrity`, `anim.targetMissing`,
    `anim.approx`, `action.dropped`, `data.imageApprox`, `data.file`, `data.ignored`,
    `fill.backgroundApprox`; `RenderContext.overlay`, `HitResult.link`, `InputEvent.link`,
    `FontCollector.has`, `planImages` no barril de assets.
- **Onda 2 concluída** (13/10/2026; cada tarefa com duas revisões adversariais):
  - `@novelo/runtime` (navegador) e `@novelo/player`: ciclo do jogo (`createGame`), transições, entrada com
    toque/teclado/hover por quadro, áudio Web Audio com canal carry e volumes Música/Efeitos, saves em
    IndexedDB (3 slots + automático por capítulo + Continuar), pausa como sobreposição (`pauseSlide`) ou nativa,
    título/capítulos/slots/configurações, Voltar do Android, "Gire o celular" com pausa, `?slide=`/`?still=`/
    `?dev=1`, PWA; bot de playthrough que planeja no grafo do verificador.
  - `@novelo/cli`: `import` (catálogo, patches, `--only` parcial), `build` (site estático com pedaços de seção,
    capa da prévia de link, kit de publicação GitHub Pages/Vercel/Cloudflare, bloqueio por erro do verificador),
    `preview` (Vite ou player pronto, variantes sob demanda, `Range`), `verify`, `report`.
  - `tools/fidelity`: checagem de SANIDADE (DECISOES #19) de todos os slides — objeto faltando/sobrando, caixa,
    animação executada pelo player × importada, transições observadas no Edge, texto cortado; pixel só ordena.
  - `@novelo/editor`: esqueleto da F4 (documento + comandos com desfazer, faixa de opções do PowerPoint em
    português, miniaturas, palco com o mesmo render, servidor local) — `docs/EDITOR.md`, `docs/PLANO_F4.md`.
- **Integração da F0 (T13, 13/10/2026)** — critérios do ROADMAP conferidos (VERIFICACAO §8; estado por
  capítulo em `local/F0_STATUS.md`, privado):
  - formato (aditivo): `Project.description` e `Project.cover` (descrição e capa da prévia de link escolhidas
    pelo autor); `forEachReference` sem cópia (slides congelados do editor); `redirects` só nos saves (escrito);
    subcaminho `@novelo/runtime/core`;
  - importador: `satMod`/`satOff` sem limitar a saturação, como o PowerPoint (duotons: no SUB, os 81 slides com
    duotom foram de 18,8 % para 4,0 % de diferença de pixels; os outros ficaram iguais);
  - player/runtime: cópia de molde oculto nos módulos volta a desenhar; `fonts.css` revalidado pelo service
    worker; mapas de fonte `hidden`;
  - CLI: opções `import --force`, `build --site-url/--allow`, `preview --player-dist`,
    `fidelity --concurrency/--no-cache/--no-transitions`; API por função no barril;
  - dependências que o código já usava declaradas nos `package.json` (sem baixar nada); `lint` inclui `.tsx`;
  - portão global estável sob carga (tempo de CPU nas asserções de desempenho, prazos dos testes no Edge).
- **Aceitação da F0** (revisor independente, 13/10/2026): **F0 ACEITA** — critérios do ROADMAP e portão global
  reproduzidos; 1 achado maior e 8 menores. **Rodada final de correção (T13)** — ARQUITETURA §13:
  - **o 1º slide que não carrega não deixa mais tela preta sem saída** (rede instável ou offline em Novo jogo,
    Começar, Continuar ou Carregar): `Game.start`/`request` rejeitam com `GameStartError` (novo no barril) e o jogo
    volta a ficar parado; o player mostra "Sem conexão"/"Não foi possível carregar" com **Tentar de novo** e
    **Voltar ao título**; "Carregando…" quando demora; o ❚❚, Esc/P e o Voltar do Android abrem a pausa nativa
    mesmo sem slide, e "Sair para o título" abandona o carregamento; um novo começo substitui o anterior;
    erro ao abrir o jogo com "Tentar de novo";
  - rede instável: pedaço de seção e tabela com 2 novas tentativas (0,5 s e 1,5 s) em falha de rede, corpo cortado
    e HTTP transitório (`FetchSlideSourceOptions.retryDelaysMs`, `RUNTIME_CONFIG.fetchRetryDelaysMs`); tabela que
    falhou é buscada de novo no próximo começo (antes o jogo seguia sem ela depois de a rede voltar);
  - pausa sobreposta legível: véu escuro + desfoque entre o slide congelado e o `pauseSlide`; o desfoque das telas
    do player passa a chegar ao site publicado (o minificador ficava só com o `-webkit-backdrop-filter`);
  - toque num botão de recurso de fase posterior (ações todas `unsupported`) mostra "Disponível numa próxima versão.";
  - `local/F0_STATUS.md`: o peso por capítulo soma a música (SUB: ep1 +46 MiB, ep2 +71 MiB, ep3 +18,5 MiB) e ganhou
    a seção da aceitação; testes novos (`dom-*`, `player.test.ts`, `e2e-network.test.ts` com `route.abort` uma vez,
    offline e rede lenta; CSS publicado no `e2e-system.test.ts`);
  - os 3 sites refeitos e os 6 playthroughs no Edge refeitos com o player novo (todas as fases ok, 0 erros); portão
    global verde: 21 configurações, 83/83 arquivos (1.749 testes, 3 pulados), lint, `npm ls --workspaces`.
