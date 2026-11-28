# Teste com pessoas — roteiro para o Erick aplicar (F4, tarefa E14)

> Dono: E14 (PLANO_F4, seção E14). Escrito em 16/10/2026, quando nem o Erick nem o amigo do JANTAR estavam disponíveis.
> As 5 tarefas já foram **roteirizadas como novatos** no Edge (`packages/editor/e2e/E14-novice.ts`: só faixa e menus,
> cliques contados). Este documento é o que falta: **pessoas de verdade**, com o mesmo roteiro, e os **registros
> manuais** (aparelho e hospedagem de verdade). Critério da F4 (ROADMAP/PLANO_F4 E14): _cada tarefa concluída sem
> consultar documentação — ou o achado virou tarefa e foi refeito_.
>
> Nada daqui vai para o repositório além deste arquivo: prints, gravações e anotações ficam em
> `local/teste-com-pessoas/<data>/` (privado, fora do git — CLAUDE.md #2).

## 1. Antes de começar (15 min)

| O quê                                        | Erick                                                                                                                                | Amigo do JANTAR                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Como o editor chega                          | do repositório: `node packages/editor/launcher/vnbobo.ts` (constrói o editor de produção na 1ª vez e abre o Edge em modo aplicativo) | o **pacote portátil**: `node packages/editor/launcher/package.ts` gera `local/dist/vnbobo-editor/VNbobo-portatil.zip` (~55 MB); mande o zip, ele descompacta onde quiser e dá **duplo clique em `VNbobo.cmd`** |
| Projetos                                     | `local/projects`                                                                                                                     | `Documentos\VNbobo` do PC dele (fora do zip; atualizar = descompactar um zip novo)                                                                                                                             |
| Celular                                      | um Android na MESMA Wi-Fi do PC                                                                                                      | idem                                                                                                                                                                                                           |
| Gravação (opcional, com permissão da pessoa) | Ferramenta de Captura do Windows › Gravar, ou Win+Alt+R (Xbox Game Bar)                                                              | idem                                                                                                                                                                                                           |
| Arquivos de apoio                            | uma música curta (`.mp3`/`.wav`) e uma imagem de cenário (`.png`/`.jpg`) numa pasta fácil (Área de Trabalho)                         | idem                                                                                                                                                                                                           |

Antes do 1º "Jogar no Celular" no PC dele: **rede deste PC como "Privada"** (Configurações › Rede e Internet › Wi-Fi ›
a rede › Tipo de perfil de rede) e, na 1ª vez que o Windows perguntar, **permitir o Node em redes privadas**. A
janela "Jogar no Celular" avisa sozinha quando a rede é Pública ou o firewall bloqueia.

## 2. Como moderar

1. Leia o enunciado da tarefa **em voz alta, como está abaixo** — sem dizer onde clicar. Peça para a pessoa
   **pensar alto** ("estou procurando…", "achei que fosse aqui…").
2. **Não ajude.** Se a pessoa pedir ajuda, responda primeiro "onde você procuraria?"; se ela travar por mais de
   **2 minutos** (ou pedir de novo), mostre o caminho e marque **1 pedido de ajuda**.
3. Anote na ficha (§4): início/fim (cronômetro), pedidos de ajuda, erros (clicou no lugar errado e teve de voltar,
   desfez algo sem querer, perdeu trabalho), o que ela disse, e o caminho que ela usou (faixa, botão direito, atalho).
4. Uma tarefa "concluída sem documentação" = terminou com **0 pedidos de ajuda**. Se não, o achado vira tarefa (§6) e a
   tarefa é **refeita depois da correção**.

## 3. As 5 tarefas (as mesmas para os dois)

Os números de referência são do roteiro de novato no Edge (16/10/2026, build de produção — `local/.cache/editor/E14/
novice-*.json`): cliques contados de verdade e um **tempo estimado** pelo modelo KLM (1,3 s por clique, 0,28 s por
caractere, 1,35 s de "pensar" por passo). Uma pessoa real leva mais na 1ª vez — o que interessa é **onde ela trava**.

| #   | Enunciado para ler à pessoa                                                                            | Concluída quando                                                     | Caminho mais curto (referência)                                                                                                                                                                                                                   | Referência do roteiro                               |
| --- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| 1   | "Abra o VNbobo e comece um jogo novo de novela visual chamado **Minha Novela**."                       | o editor mostra o projeto novo (título na barra)                     | tela inicial › **Novo** › **Novela visual** › Nome do jogo › **Criar**                                                                                                                                                                            | 4 cliques, ~15 s                                    |
| 2   | "Na primeira cena, escreva uma **fala nova** do **Beto** depois da segunda fala."                      | slide novo depois da "Segunda fala", etiqueta "Beto" e o texto dela  | (a) Jogo › Fala › **Nova Fala**, digitar, Jogo › Fala › **Falante ▾** › Beto; (b) aba **Fala** (embaixo do slide) › Nova Fala, digitar, botão **Beto**                                                                                            | (a) 7 cliques ~28 s · (b) 5 cliques ~24 s           |
| 3   | "Faça uma **escolha** com dois botões: um vai para o **Fim**, o outro volta para a **sua fala nova**." | dois botões, cada um levando a um slide; tocar fora deles não avança | (a) Página Inicial › Novo Slide; Inserir › **Formas** › Retângulo, arrastar, digitar o rótulo; Inserir › **Link** › escolher o slide › OK (×2); (b) no slide "Escolha" do modelo: **botão direito** no botão › **Editar Link…** › slide › OK (×2) | (a) 18 cliques ~43 s · (b) 9 cliques ~20 s          |
| 4   | "Coloque esta **música** tocando do primeiro diálogo até o fim." (entregue o arquivo)                  | a música toca na prévia/no celular do 1º diálogo ao último slide     | miniatura do 1º diálogo › Inserir › **Áudio** › arquivo › aba **Reprodução** › **Reproduzir em Segundo Plano** › último slide › OK                                                                                                                | 7 cliques ~16 s                                     |
| 5   | "Teste o jogo **no celular**."                                                                         | o jogo abre no Android de verdade pelo QR e avança tocando           | Apresentação de Slides › **Jogar no Celular** › apontar a câmera do celular para o QR (antes, se quiser: **Ver como Celular** ou **Do Começo**)                                                                                                   | 8–10 cliques no PC, ~16–20 s (sem contar o celular) |

Depois das 5, peça: "Agora **publique** o jogo" (Arquivo › **Publicar** ou Jogo › Publicar) — e, se quiser ir até o fim,
"coloque na internet" (§5.2). Não conta para o critério, mas mostra se o caminho de publicar é achado sozinho.

## 4. Ficha (copie uma por pessoa para `local/teste-com-pessoas/<data>/<pessoa>.md`)

| #        | Início | Fim | Tempo | Pedidos de ajuda | Erros | Caminho usado | O que a pessoa disse / onde travou |
| -------- | ------ | --- | ----- | ---------------- | ----- | ------------- | ---------------------------------- |
| 1        |        |     |       |                  |       |               |                                    |
| 2        |        |     |       |                  |       |               |                                    |
| 3        |        |     |       |                  |       |               |                                    |
| 4        |        |     |       |                  |       |               |                                    |
| 5        |        |     |       |                  |       |               |                                    |
| Publicar |        |     |       |                  |       |               |                                    |

No fim, 3 perguntas: (1) "O que foi mais difícil?"; (2) "O que você procurou e não achou?"; (3) "Comparado ao
PowerPoint, isto é mais rápido, igual ou mais lento para fazer uma cena?".

## 5. Registros MANUAIS (aparelho e hospedagem de verdade — com print)

Os roteiros no Edge cobrem tudo isto em emulação; estes são os que só uma pessoa/aparelho real confirma
(PLANO_F4 E14, lista de entrada item 6):

### 5.1 QR lido por um Android de VERDADE (E12)

1. Rede "Privada" e Node permitido (§1). Abra um projeto › Apresentação de Slides › **Jogar no Celular**.
2. No Android: câmera › QR › o link abre no Chrome. Espere "Celular conectado ✓" na janela do PC.
3. Edite o texto de uma fala no PC (sem salvar): o celular recarrega sozinho com o texto novo.
4. Print do PC (janela com "Celular conectado") e do celular. **Se uma música/imagem acabou de ser inserida**, a janela
   avisa "… ainda não foi salvo e não aparece no celular" — clique **Salvar agora** (achado do E14, §7).

### 5.2 Subir numa hospedagem de verdade (E13)

1. Jogo › **Publicar** › **Colocar na internet**: siga uma das 4 hospedagens (a janela confere os limites de cada uma).
2. **Netlify Drop** (sem conta para testar) ou **Cloudflare Pages**: arraste a PASTA publicada; depois repita com o
   **.zip** (botão "Exportar .zip").
3. Abra o endereço no Android (dados móveis, fora da Wi-Fi): Toque para jogar › Novo jogo › jogue até a escolha.
4. Print do endereço e do jogo no celular.

### 5.3 PC sem Node / pessoa sem terminal (E02/E13)

No PC do amigo (sem Node instalado): descompactar o zip › duplo clique em `VNbobo.cmd` (o Edge abre em modo aplicativo;
meta: na tela em < 30 s) › Novo › escrever uma fala › Ctrl+B › Arquivo › Publicar. Print da janela do console
("o VNbobo está rodando…") e do resultado do Publicar. Conferido em emulação (sem Node no PATH, pasta fora do
repositório): 1ª abertura 1,6 s, Publicar 2,3 s — `local/.cache/editor/E14/portable-*.json`.

### 5.4 Pasta real do computador no Edge (E02)

No Edge comum (não o do lançador): abrir o editor › **Abrir pasta…** › escolher uma pasta de projeto de verdade ›
**Permitir** › editar › Ctrl+B › fechar e reabrir a pasta (o Edge pergunta a permissão de novo) › o que foi gravado está
lá. Print da pergunta de permissão e do projeto reaberto.

### 5.5 A série no Android de verdade (jogos — PLANO_F2 §4)

Fora do editor, mas no mesmo dia: o SUB TESTE() publicado no Android do Erick (e do amigo), o labirinto de hover do
ep3 com o cursor de toque e uma batalha. Print do fim do ep1.

### 5.6 Música comprimida no celular (W8 — trilha de ÁUDIO, `packages/assets/CONTRACT.md` "W8")

Desde a W8 o Publicar no PC do Erick converte a música para AAC 96 kbps (`.m4a`). No Edge emulado a duração, os
recortes e os laços ficaram iguais aos do original; falta o que só o ouvido e um iPhone confirmam:

1. **Ouvir no Android** (fone de ouvido, volume normal), no site publicado do SUB: a música do menu, uma zona do ep1
   (a mesma faixa atravessando alguns slides) e uma batalha. Compare com o PC tocando o MP3 original
   (`local\projects\subteste\assets\`). Se a perda incomodar, anote a faixa: a troca é uma constante
   (`audioBitrateKbps: 112` em `packages/assets/src/config.ts`; o site do SUB fica uns 16 MB maior e o cache refaz
   sozinho).
2. **iPhone (Safari)**, se houver um à mão: o mesmo link; toque para jogar e escute a música do menu (ela tem recorte:
   começa um pouco depois do início do arquivo e continua ao passar para o slide seguinte) até o laço (volta ao começo
   depois de ~1 min 19 s). Volume Música/Efeitos nas Configurações. Print + anotação do que não tocou.
3. Registre na ficha (§4): aparelho, navegador, faixa, "ok" ou o que ouviu de estranho.

## 6. Depois: achado → tarefa

Para cada pedido de ajuda, erro ou "não achei":

| Gravidade     | Quando                                         | O que fazer                                                                             |
| ------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------- |
| **Bloqueia**  | a pessoa não conclui sem ajuda                 | tarefa nova JÁ (antes de fechar a F4); refazer a tarefa com a pessoa depois da correção |
| **Atrapalha** | concluiu, mas travou > 1 min ou errou e voltou | tarefa nova; refazer na próxima rodada                                                  |
| **Incomoda**  | comentário ("achei estranho…")                 | anotar em "Perguntas abertas" do PLANO_F4                                               |

Registre cada achado na seção E14 do `packages/editor/CONTRACT.md` ("Achados do teste com pessoas") com: pessoa,
tarefa, o que aconteceu, gravidade e a tarefa criada. As tarefas do editor (E03/E11/E15 encerradas) vão ao
arquiteto de plantão ou viram tarefa nova.

## 7. Já conhecidos — observar se aparecem

- **Corrigidos no E14** (conferir que não voltam): o 1º Esc de uma janela com a dica de um botão aberta; Shift+F10 abrindo
  longe do objeto; o foco sumindo depois de fechar um menu com Esc; Ctrl+T nas miniaturas não selecionando os slides;
  Selecionar Tudo da faixa saindo do texto em edição; **digitar o rótulo de um botão e clicar em Inserir › Link não
  ligava o botão** (ia para um trecho vazio); a música/imagem recém-inserida faltando no celular sem aviso; a faixa de
  miniaturas perdendo o slide ativo ao redimensionar a janela; F6 não passando entre as regiões. Na correção final
  (verificador da W7): o **placar** (Rótulo de Variável) nascendo PRETO no slide escuro e a Fonte da faixa desligada
  nele; **Ctrl+B com o texto em edição** (escrevendo uma fala, sem Esc) não salvando; o menu do botão direito de uma
  forma rolando num laptop; o "Nome do jogo" emendando o que se digita no nome sugerido; Recentes com o título velho.
  Se alguém apertar Ctrl+B no meio de uma fala, confira na barra de status que "Alterações não salvas" some.
- **Pendentes, de propósito** (PLANO_F4 E14, lista 7): alvos da aba Fala < 44 px no toque (só importa se alguém editar
  num tablet — pergunta 9); renomear/recolorir um personagem não muda as etiquetas já escritas (o Falante de novo muda);
  link de TRECHO = 2 entradas de desfazer; o Pincel leva também o estilo do texto (como o PowerPoint).
- **Perguntas abertas que o teste responde** (PLANO_F4, "Perguntas abertas"): 6 — Ctrl+N negrito × Ctrl+B salvar no
  PowerPoint de vocês (teste de 10 s: selecione um texto e aperte Ctrl+N; numa apresentação aperte Ctrl+B); 1 — a aba
  "Desenhar"; 3 — o Novo Slide herdando o modo de avanço.

## 8. F5 — camada de visual novel (V08, 18/10/2026)

> Dona desta seção: **V08** (PLANO_F5, "Aceitação da F5"). Critério da fase (ROADMAP): **escrever o Ato III do Salve sem
> duplicar nada**. O que dá para automatizar já roda no Edge (build de produção) e nos testes, com os números de
> referência abaixo (`local/.cache/editor/V08/*.json`, privado): o capítulo de teste escrito no editor
> (`e2e/V08-chapter.ts`), jogado no Android emulado (`e2e/V08-play.ts`), reestilizar 725 falas do JANTAR compactado
> (`e2e/V08-restyle.ts`), o caminho do Erick numa CÓPIA do Salve (`e2e/V08-salve.ts`), o reajuste do texto
> (`e2e/V08-refit.ts`) e o verificador nos 3 jogos (`e2e/V08-verify.ts`). Falta o que só pessoas e um aparelho de verdade
> confirmam: as tarefas abaixo, com o mesmo jeito de moderar do §2 e a ficha do §8.5.

### 8.1 Antes de começar

| O quê   | Erick                                                                                                                                                                         | Amigo do JANTAR                                                                                                                         |
| ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Editor  | do repositório: `npm run editor` (monta o editor de produção quando o código mudou)                                                                                           | o **pacote portátil REFEITO** (`npm run portatil` → `local/dist/vnbobo-editor/VNbobo-portatil.zip`): o zip da F4 não tem a camada de VN |
| Projeto | `local/projects/salve` — **Concluir migração não tem volta pela interface**: se o Salve ainda vai ser reimportado do `.pptm`, faça a cena numa cópia (Arquivo › Salvar como…) | uma cópia do JANTAR importado (`local/projects/jantar`, com `assets/`) em `Documentos\VNbobo\jantar` do PC dele                         |
| Celular | Android na mesma Wi-Fi (Jogar no Celular) ou o site publicado                                                                                                                 | idem                                                                                                                                    |

### 8.2 Erick — o começo do Ato III no projeto do Salve (com os layouts do Salve)

Referência: `e2e/V08-salve.ts` (cópia do Salve, Edge, 18/10/2026). As ações contadas são cliques e teclas de comando (o
texto digitado não conta). Uma pessoa leva mais na 1ª vez — anote ONDE trava.

| #   | Enunciado para ler                                                                              | Concluída quando                                                       | Caminho mais curto (referência)                                                                                                                                                                                         | Referência do roteiro                                                                           |
| --- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1   | "O Salve vai ser editado só aqui a partir de agora: **conclua a migração**."                    | a barra não mostra mais "em migração"                                  | Arquivo › **Concluir migração** › Concluir                                                                                                                                                                              | 3 ações                                                                                         |
| 2   | "Transforme a **caixa de fala do Ato II** num layout de jogo — sem mexer no Ato II."            | o Slide Mestre abre com o layout novo (5 vagas)                        | num slide do Ato II: Exibir › Painel de Seleção, clique na caixa + **Ctrl+clique** no retrato, no nome, na fala e no "Z" › Jogo › Layouts de Jogo › **Criar layout a partir da seleção…** › "Só criar o layout" › Criar | 14 ações (com abrir o Painel de Seleção); a janela diz "Expandir por letra, 25 ms entre letras" |
| 3   | "Crie os **personagens** que mais falam a partir das falas deles."                              | 3 personagens com o retrato e a cor do jogo, sem importar arquivo      | numa fala de cada: Jogo › Personagens › **Criar personagem a partir desta fala** › Fechar                                                                                                                               | 4 ações por personagem                                                                          |
| 4   | "Comece o **Ato III** numa seção nova no fim do capítulo, com o cenário de um slide do Ato II." | o slide no fim, numa seção "Ato III…", com o fundo do Ato II e a caixa | no slide do Ato II: Página Inicial › **Novo Slide ▾** › o layout novo; Ctrl+X na miniatura, clique no último slide, Ctrl+V; botão direito › **Adicionar Seção** › nome                                                  | 19 ações (28 com um sprite colado e posicionado pelo painel Formatar)                           |
| 5   | "Escreva **20 falas** dos 3 personagens e **2 movimentos** de um personagem."                   | 20 falas e 2 passos; nenhuma caixa copiada                             | aba **Fala** (embaixo do slide): Enter = Nova Fala, **Ctrl+1/2/3** = falante; Jogo › Fala › **Novo passo de movimento** + arrastar; Ctrl+Enter continua                                                                 | medido: 1 ação por fala do mesmo falante, 2 na troca; passo = 3 ações; 490–497 bytes por fala   |
| 6   | "**Teste** a cena."                                                                             | a cena toca no PC e no celular                                         | Shift+F5 na 1ª fala (ou Apresentação de Slides › Jogar no Celular)                                                                                                                                                      | —                                                                                               |

Depois das 6, o critério da fase: **o Erick escreve uma cena de verdade do Ato III** (o texto é dele) e diz o que faltou
do jeito do PowerPoint. No fim: "Reestilizar a caixa no Slide Mestre mudou todas as falas — era o que você esperava?" e "O
que você fez no PowerPoint para o Ato II que não achou aqui?".

### 8.3 Amigo do JANTAR — 20 falas pelo Modo Roteiro e "só nesta fala"

O JANTAR não tem layout: as falas vinculadas usam a caixa da Fala v0 (PLANO_F5, regra 8). Na **1ª Nova Fala** o editor
pergunta antes ("Concluir migração e criar a fala") — explique só se ele travar: "o projeto veio do PowerPoint; concluir a
migração quer dizer que ele passa a ser editado aqui e uma nova importação não o regrava mais".

| #   | Enunciado para ler                                                                                                 | Concluída quando                          | Caminho mais curto (referência)                                                                                                 | Referência do roteiro                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1   | "Depois desta fala, escreva **20 falas novas** — pode digitar ou colar de onde quiser (bloco de notas, WhatsApp)." | 20 falas novas, cada uma com o nome certo | Jogo › Fala › **Modo Roteiro**; uma fala por linha ("Nome: texto") ou Ctrl+V do texto; a janela mostra o que vai entrar › Colar | 30 falas coladas = 1 entrada de desfazer, ~0,4–0,5 s (V08-chapter F; V03-script: WhatsApp, Word, Docs, e-mail) |
| 2   | "**Mude um personagem de lugar só nesta fala** (nas outras ele fica onde está)."                                   | o personagem mudou só na fala escolhida   | barra de status › **Aplicar a: Só nesta fala**, arrastar o personagem; a barra diz o que mudou                                  | 3–4 ações (V08-chapter I: "Só nesta fala" + setas)                                                             |
| 3   | "Agora faça o personagem **voltar** a ficar como nas outras falas."                                                | o personagem volta ao lugar herdado       | botão direito no personagem › Formatar… › **Herança › Restaurar** (ou Jogo › Vínculo › Restaurar herança)                       | V08-chapter I                                                                                                  |

Observe: ele vê o seletor "Aplicar a" ANTES de arrastar? Lê a barra depois? (PLANO_F5 regra 7: o alcance nunca é
invisível.)

### 8.4 Aparelho Android de verdade — o player de VN

No site publicado (Jogo › Publicar) ou pelo Jogar no Celular, num capítulo com falas (a cena do Erick, ou o capítulo de
teste guardado em `local/.cache/editor/V08/site`). Emulado no Edge 800×360 com toques (`e2e/V08-play.ts`): histórico com
29 falas aberto em ~31 ms, voltar fala ×3 = o mesmo mundo, Auto a cada 1,88 s, ⏩ pula as falas lidas e PARA na escolha e
no 1º slide não lido, 3 tamanhos de texto sem transbordar, retrato (360×800) em modo leitura com a fala em 19 px, o
capítulo baixado jogado SEM rede (302 imagens, 0 quebrada), save no meio de uma sequência + carregar = o mesmo palco.

1. **Menu rápido** (o botão recolhível de 44 px): histórico (arrastar a lista com o dedo), ⏪ voltar fala, Auto (e a
   velocidade), ⏩ pular lidos, tamanho do texto. Anote o que não acertou com o dedo.
2. **Lupa por toque longo** numa imagem com texto pequeno (as cartas do SUB, um cardápio do JANTAR): amplia a região, nunca
   o fundo; soltar fecha.
3. **Retrato**: girar o celular em pé numa fala — a fala embaixo, grande, sem pedir para girar; deitar de novo volta.
4. **Voltar do Android** com o histórico ou a lupa abertos: fecha a janela, não sai do jogo.
5. Print de cada um em `local/teste-com-pessoas/<data>/`.

### 8.5 Ficha F5 (uma por pessoa, em `local/teste-com-pessoas/<data>/<pessoa>-f5.md`)

| #                       | Início | Fim | Tempo | Pedidos de ajuda | Erros | Caminho usado | O que a pessoa disse / onde travou |
| ----------------------- | ------ | --- | ----- | ---------------- | ----- | ------------- | ---------------------------------- |
| Erick 1–6               |        |     |       |                  |       |               |                                    |
| Cena de verdade (Erick) |        |     |       |                  |       |               |                                    |
| Amigo 1–3               |        |     |       |                  |       |               |                                    |
| Celular 1–4             |        |     |       |                  |       |               |                                    |

### 8.6 Perguntas para registrar (o padrão vale até a resposta — PLANO_F5 §5 e "Entrada da V08", item 10)

1. Num projeto grande compactado, os **blocos de falas** da faixa deveriam vir **recolhidos**? (V09; padrão: abertos)
2. O **Modo Roteiro** deveria ser um modo de exibição (como a Classificação de Slides) em vez de uma janela? (V03, pedido 2)
3. A **Classificação de Slides** precisa dos blocos de falas? (V09, pedido 1; hoje só os selos)
4. A Nova Fala herda da **base da cena** (falas irmãs) ou da **fala de cima** (cadeia)? (§5, 1; padrão: base)
5. O alcance ("Aplicar a") fica **lembrado** por projeto ou volta a "Daqui em diante" a cada slide? (§5, 2)
6. **Voltar fala** deve atravessar escolhas? (§5, 3; padrão: atravessa escolha, não minigame nem entrada de capítulo)
7. **Retrato**: modo leitura só nas falas ou pedir para girar sempre? (§5, 4)
8. Quando o SUB, o Salve e o JANTAR **deixam de ser reimportados** (Concluir migração / compactar)? (§5, 6)

### 8.7 Já conhecidos (F5) — observar se aparecem

- **Corrigidos na V08** (conferir que não voltam): **Recortar/Colar um slide da camada de VN** (com layout ou vinculado)
  impedia o Ctrl+B ("objeto duplicado") e tirava o layout do slide — agora recortar + colar no mesmo projeto = MOVER, com
  as MESMAS regras de arrastar a miniatura: o slide volta com o layout e a herança; recortar a 1ª fala de uma cena (a
  base) e colar leva a cena junto (as outras falas continuam herdando dela, cada uma com a sua pose — nada muda no palco
  delas); uma fala de página NVL/chat colada fora da página começa página nova (a seguinte deixa de mostrar o parágrafo
  dela) e colada no meio de outra página entra nela; colar a base de uma página NVL/chat fora dela é RECUSADO como o
  arrastar ("mova a página inteira"; o slide continua na área de transferência — Ctrl+Z desfaz o recorte). Se a cena
  mudou entre o recortar e o colar, a base volta como uma cena à parte e a barra explica; falas escritas **depois de um passo de movimento** (e as coladas a partir delas) passavam sozinhas,
  sem esperar o toque — e "Escrever fala neste slide" num passo também; a mensagem "Mudou também N slides vinculados…"
  tapava a aba Fala (o Mais ▾, a Nova Fala, o seletor) e, no Slide Mestre, o Tamanho da fonte — agora some sozinha em 10 s
  e não engole o clique; **Formatar Plano de Fundo** com "Daqui em diante" levava só o tipo às falas seguintes (a cor ficava
  na 1ª); depois de mudar a fonte ou o tamanho de um layout, as falas guardavam o ajuste antigo (92 de 725 transbordavam no
  JANTAR com +4 pt) — agora há **Jogo › Layouts de Jogo › Reajustar o texto das falas** (e o botão no Slide Mestre).
- **Pendentes, de propósito** (PLANO_F5, V08 "D"): a Classificação de Slides só com os selos (sem blocos); o Modo Roteiro é
  uma janela; o seletor de alcance no toque (tablet) é o da barra; colar 200+ falas de uma vez leva ~0,7 s; a prévia F5 do
  editor não tem o histórico/menu rápido do player (use Jogar no Celular); **Ctrl+C / Ctrl+V de uma fala** cola uma cópia
  CONGELADA (sem vínculo — "Duplicar fala" mantém o vínculo); um objeto colado no lugar de uma vaga do layout fica
  **embaixo** dela (as vagas ficam por cima — FORMATO §5.3): arrastar ali pega a vaga — selecione pelo Painel de Seleção e
  mova pelo painel Formatar (Tamanho e Propriedades) ou pelas setas; a frase "Layout … criado" aparece com o ícone de aviso
  (é só o resultado do gesto); **Jogar no Celular** com imagens ou sons inseridos e ainda NÃO gravados: a janela avisa e
  oferece "Salvar agora" (o celular só recebe o que está no disco); no celular, **⏩ pular lidos** anda ~3–4 falas por
  segundo (num capítulo com centenas de falas lidas a 2ª passada leva minutos — anote se incomoda) e um **toque duplo**
  rápido na fala de antes do fim pode pular a tela final (o 2º toque cai na troca de slide e vale para o slide novo).

## 9. F6 — lógica sem código e scripts (L11, 21/10/2026)

> Dona desta seção: **L11** (PLANO_F6, "Aceitação da F6"; o rascunho era o Anexo B do plano). Critério da fase
> (ROADMAP): **o amigo faz placar e inventário SEM copiar slide** e **o Erick escreve um minigame em TS no editor e joga
> no celular**. O automatizável já roda no Edge (build de produção) com os números de referência abaixo
> (`local/.cache/editor/L11/*.json`, privado): o placar e a mochila num projeto sintético "parecido com o JANTAR"
> (`e2e/L11-friend.ts` — os caminhos A.1, A.2 e A.6 do PLANO_F6, Anexo A, contados como o E14-novice), o placar no HUD
> numa CÓPIA do JANTAR (`e2e/L11-jantar.ts`), o Heli escrito no Editor de Scripts e jogado no Android emulado
> (`e2e/L11-heli.ts`, e as 100 sementes do `test/l11-heli.test.ts`). **Sem as pessoas, a F6 fecha "no que é
> automatizável" e o critério do amigo continua ABERTO** (como o da F4). Moderar como no §2; ficha no §9.5.

### 9.1 T0 — teste de vocabulário (10 min, ANTES das tarefas; com prints do editor)

Com o amigo (o Erick responde à parte). Pergunte e anote as palavras EXATAS dele — elas viram os nomes e as palavras de
busca (a caixa **Pesquisar comandos**; PLANO_F6 §1.2). Não mostre a resposta.

1. "Onde você poria um placar que aparece em TODAS as telas do capítulo?" (mostre a faixa: Página Inicial, Inserir,
   Design, Transições, Exibir › Slide Mestre, Jogo).
2. "O que você acha que é 'HUD'? E 'HUD do Capítulo (placar, vida, mochila)'?"
3. "O que é um 'Gatilho' aqui?" (aponte o do Painel de Animação) — "e 'Regras do Slide'?"
4. "'Mostrar na sequência só quando…': se um botão leva direto para esse slide, o que acontece?" (pergunta 6 do PLANO_F6)
5. "Onde você faria a mochila? Como você diria 'o jogador pegou a chave'?"
6. "Para um tempo de reação (QTE), o que você usaria hoje?" (esperado: Transições › Avançar após)
7. "'Vale para: Jogo todo / Este capítulo' — o que muda?"
8. "'Converter em Formas' — o que você espera que aconteça?"

### 9.2 Antes de começar

| O quê   | Erick                                                                                       | Amigo do JANTAR                                                                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editor  | do repositório: `npm run editor`                                                            | o **pacote portátil REFEITO** (`npm run portatil`): o zip da F5 não tem a F6                                                                                                 |
| Projeto | um projeto de teste (Novo projeto › Novela visual) e, para o Heli, um slide vazio de FORMAS | uma cópia do JANTAR **já migrada pelo Erick** (Arquivo › Concluir migração — pergunta 12 do PLANO_F6) em `Documentos\VNbobo\jantar`; na falta, um projeto Novela visual novo |
| Celular | Android na mesma Wi-Fi (Jogar no Celular) e o site publicado                                | idem                                                                                                                                                                         |

### 9.3 Tarefas

Os números de referência são do roteiro no Edge (21/10/2026, build de produção): **cliques** (clique, botão direito,
toque), **0 tecla de comando** (só faixa e menus), caracteres à parte e o tempo estimado KLM (1,3 s por clique, 0,28 s
por caractere, 1,35 s por passo). Uma pessoa leva mais na 1ª vez — anote ONDE trava.

| #    | Pessoa | Enunciado para ler                                                                                     | Concluída quando                                           | Caminho mais curto (referência)                                                                                                                                                                               | Referência do roteiro                                                                                                                                                                                                                                                                        |
| ---- | ------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F6-1 | amigo  | "Faça o **placar do basquete** aparecer em todas as telas do capítulo e subir 1 quando acertar o aro." | o placar aparece nos slides do capítulo e sobe na prévia   | **Jogo › Variáveis** (Placar › Adicionar); **Jogo › HUD do Capítulo…** › **Inserir › Componentes ▾ › Contador** › OK › **Fechar HUD**; nos aros: miniatura › aro › **Inserir › Ação** › ☑ **Mudar variável:** | A.1 passos 1–6: **21 cliques**, 6 caracteres                                                                                                                                                                                                                                                 |
| F6-2 | amigo  | "O jogo só termina bem se fizer **3 pontos**; senão vai para a tela de derrota."                       | com 3 pontos vai à Vitória, com menos à Derrota            | slide Resultado › **Jogo › Ao Entrar/Sair do Slide** › Ao entrar: **Adicionar ação… › Se… senão** › valor 3 › Então: Ir para o slide… › **Senão** › Ir para o slide… › Derrota                                | A.1 passo 7: **12 cliques**, 1 caractere                                                                                                                                                                                                                                                     |
| F6-3 | amigo  | "Faça uma **mochila**: o jogador pega a chave, o mapa e a lanterna, e vê os itens dele."               | os 3 itens aparecem na mochila na ordem em que foram pegos | **Inserir › Componentes ▾ › Inventário** (+ Item › nome › Imagem do item… ×3) › OK; nos objetos: Inserir › Ação › ☑ **Dar item:** › o item                                                                    | A.6 passos 1–4: **33 cliques**, 17 caracteres                                                                                                                                                                                                                                                |
| F6-4 | amigo  | "A **porta** só abre com a chave; sem ela, avisa que está trancada."                                   | com a chave abre; sem, mostra a mensagem                   | porta › **Mais ações (lista)** › Adicionar ação… › **Se… senão** › Se: tipo **Tem o item…** › Chave › Então: Ir para o slide… › **Senão** › **Mostrar mensagem…** › "Está trancada"                           | A.6 passo 5: **19 cliques**, 17 caracteres (4 deles para apagar o "Olá!")                                                                                                                                                                                                                    |
| F6-5 | amigo  | "Ponha uma **senha** de 4 números no cofre."                                                           | a senha certa leva ao slide do cofre aberto                | **Inserir › Componentes ▾ › Teclado de senha** › Senha › Ao acertar: ir para › slide › OK                                                                                                                     | A.4 (L07): 8 cliques, 4 caracteres                                                                                                                                                                                                                                                           |
| F6-6 | amigo  | "Quando o tempo acabar (2 s), o jogador **perde**."                                                    | sem tocar, vai à tela de falha em 2 s                      | **Jogo › Regras do Slide…** › Avançar após (segundos) "2" › para: **Slide…** › a tela de falha (ou **Componentes ▾ › Temporizador**)                                                                          | 4–5 cliques (L06: 2.016–2.029 ms na prévia)                                                                                                                                                                                                                                                  |
| F6-7 | Erick  | "Escreva o **Heli** como script, ligue no slide e jogue no **celular de verdade**."                    | vence/perde no Android pelo Jogar no Celular               | **Exibir › Guia Desenvolvedor**; **Desenvolvedor › Novo Script** › Minigame (módulo) › Criar; **Minigame deste Slide…** (Se vencer/Se perder); Jogar (F5); **Apresentação de Slides › Jogar no Celular**      | L11 (d): jogando em ~1 s; salvar com a prévia aberta → o código novo em ≤ 0,6 s (p95 de 5); o erro de digitação em Problemas em ~0,8 s e some ~0,8 s depois; no Android emulado vence em 12 s seguindo a faixa e atirando e perde em ~6–7 s sem atirar; 100/100 sementes no hospedeiro falso |

Totais medidos: o placar (A.1, 8 passos) **36 cliques, 0 tecla de comando, 7 caracteres, ~60 s** contra a
linha de base de HOJE sem o HUD (A.2 — o rótulo copiado nos 10 slides + "Somar 1" pela lista) **67 cliques, ~99
s** (razão **0,54**; o critério é ≤ 0,6); a mochila (A.6) **55 cliques, 34 caracteres, ~89 s**.

Depois das tarefas: "Agora faça o mesmo no **seu** JANTAR: o placar do basquete UMA vez e o 'tablet' UMA vez." — é o
critério (c) do PLANO_F6 (hoje o JANTAR tem 0 variáveis, **3 slides com a grade do tablet** e **143 contadores copiados em
6 cadeias** — placar, "0/3", fichas, "Pontos"; censo `e2e/L11-census.ts`). O roteiro já faz essa reforma numa CÓPIA, pela
interface, a partir de um plano ESTRUTURAL (`node packages/editor/e2e/L11-jantar.ts`: apagar as 25 pílulas do placar,
"Somar 1" nos 3 lugares onde ele subia, Placar = 0 ao entrar no minigame, o HUD só nos 25 slides do minigame; o tablet
ÚNICO com a variável Etapa, "Visível quando" no objetivo e nos itens de cada etapa, "Ir e voltar" em quem abre e
"Voltar" no X, as 2 cópias por "Excluir e Redirecionar…") — **173 cliques + 25 Delete + 22 caracteres, 0 tecla de
comando** no total (~4 min KLM; 10 cliques são o placar no HUD; contadores copiados 143 → 124, grades 3 → 1, 0 achado
novo no Verificar) — e joga a cópia na prévia (o HUD 0 → 1 → 2 → 3, errar recomeça com 0, o tablet de cada etapa). É
a régua para o amigo: ANOTE o que ele faz diferente (ex.: guardar o número da pílula na tela de derrota, usar a mochila
no lugar da grade). Com o projeto reformado por ele: `node packages/editor/e2e/L11-jantar.ts --after <pasta>` mede:
`{Placar}` só no HUD, grades 3 → 1, contadores copiados a menos, verificador sem achado novo.

### 9.4 Aparelho Android de verdade (Erick)

1. **Jogar no Celular** com o Heli de script (F6-7): o QR abre o jogo no slide do minigame; ↑ ↓ | Fogo na tela; vencer por
   tempo leva ao "Venceu", deixar um inimigo passar leva ao "Perdeu". Emulado (800 × 360, toques): vence em ~12 s seguindo
   a faixa e atirando; perde em ~6–7 s sem atirar.
2. O **site publicado** (Jogo › Publicar): o mesmo, e **sem rede** depois de "Baixar capítulo" (o script vem do cache).
3. O **placar no HUD** (F6-1): o "+1" aparece no mesmo instante do toque no aro — **conferir aqui**. (~~No emulado o 1º
   toque de uma sessão nova às vezes não chega ao botão do HUD~~ — **resolvido na W16**, tarefa C: o toque sempre chega e
   conta — 0 perdido em mais de 1.000 toques medidos, 300 no player de verdade; era o prazo fixo do roteiro sob carga.)
4. Print de cada um em `local/teste-com-pessoas/<data>/`.

### 9.5 Ficha F6 (uma por pessoa, em `local/teste-com-pessoas/<data>/<pessoa>-f6.md`)

| #              | Início | Fim | Tempo | Pedidos de ajuda | Erros | Caminho usado | O que a pessoa disse / onde travou |
| -------------- | ------ | --- | ----- | ---------------- | ----- | ------------- | ---------------------------------- |
| T0 (respostas) |        |     |       |                  |       |               |                                    |
| F6-1           |        |     |       |                  |       |               |                                    |
| F6-2           |        |     |       |                  |       |               |                                    |
| F6-3           |        |     |       |                  |       |               |                                    |
| F6-4           |        |     |       |                  |       |               |                                    |
| F6-5           |        |     |       |                  |       |               |                                    |
| F6-6           |        |     |       |                  |       |               |                                    |
| F6-7 (Erick)   |        |     |       |                  |       |               |                                    |
| JANTAR (c)     |        |     |       |                  |       |               |                                    |
| Celular 1–3    |        |     |       |                  |       |               |                                    |

No fim, as perguntas do §4 e: "**O que você procurou e não achou?**" — as palavras que faltaram viram palavras de busca
(PLANO_F6 §1.2) e o achado vira tarefa (§6), **refeita depois da correção**.

### 9.6 Gravidade e refazer

Como no §6: **bloqueia** (não conclui sem ajuda) · **atrasa** (conclui, mas travou > 1 min ou errou e voltou) ·
**incomoda** (comentário). Cada achado de "bloqueia" ou "atrasa" vira tarefa; depois da correção a MESMA tarefa é
refeita com a mesma pessoa (ou com outra que não viu a solução).

### 9.7 Perguntas para registrar (o padrão vale até a resposta — PLANO_F6 §5)

1. O **HUD de exemplo** no modelo "Novela visual" (Contador "{Pontos} pontos" + Barra de Energia): hoje DESLIGADO — a
   L11 ligou, mediu e desligou: fica por cima de TODA fala de uma novela visual (e os roteiros do E14 leem o texto do
   palco). O outro motivo — o "Mudar variável" de quem criou "Placar" somava em "Pontos", a 1ª variável — foi
   CORRIGIDO na correção final da L11: o padrão das caixas e do "Se…" é a variável RECENTE (a criada, ligada ao
   Contador ou escolhida por último), não a 1ª. Ligar num modelo próprio ("Jogo com placar")?
2. **Placar/inventário em todos os slides** pelo HUD do capítulo (padrão) ou nos layouts de fala? (pergunta 2)
3. **"Mostrar na sequência só quando…" e o link** (pergunta 6 — levar ao amigo no T0).
4. **Scripts no pacote portátil do amigo** (pergunta 3): sem o empacotador (padrão: um arquivo, sem `vnbobo/kit`).
5. **Projeto recebido com scripts** (pergunta 4): perguntar 1× por projeto (padrão) — o **Publicar** também pergunta
   (correção final da L11: sem a confiança, nada é empacotado nem publicado; "Não confiar" fica guardado e o Publicar
   para com o motivo).
6. **Carregar um save dispara regras?** (pergunta 5; padrão: não).
7. **Migração do JANTAR antes do amigo** (pergunta 12; padrão: o Erick conclui).

### 9.8 Já conhecidos (F6) — observar se aparecem

- ~~O 1º toque emulado num contexto novo do Edge às vezes não chega ao botão do HUD (`runtime/test/e2e-logic.test.ts`
  (d), ~1 de 7 rodadas, só no Android emulado)~~ — **resolvido na W16** (tarefa C): o toque sempre chega e conta (0
  perdido em mais de 1.000 toques medidos, 300 no player de verdade); era o prazo fixo do roteiro sob carga — no Android
  de verdade o "+1" do placar continua a conferir.
- O Mapa do Jogo: num clique em bloco, o palco esperava as imagens do slide antes de aparecer (5 de 30 cliques > 100 ms
  no JANTAR/Salve — L09 (c)) — **melhorado na W16** (tarefa D: as imagens dos blocos prováveis — o do ponteiro, os
  ligados ao selecionado, os à vista — carregam ANTES do clique; mediana do clique ao slide 24–57 ms nos 3 jogos, era
  155–711 ms). Ainda pode sair um clique lento (0,5–1,5 s) no 1º slide de um capítulo do SUB logo depois de abrir,
  enquanto a faixa de miniaturas carrega — anote se incomodar.
- ~~Dois slides SEGUIDOS com o MESMO minigame de script que falhou sem rede mostram o cartão também no 2º (sair e voltar
  resolve — L04-B)~~ — **corrigido na W16** (tarefa C): o 2º tenta carregar de novo; sem internet mostra o cartão DELE
  (que decide os destinos dele), com a internet de volta joga.
- ~~**Carregar um save e fechar o navegador**~~ — **corrigido na W15** (F7, T1: depois de Carregar, o salvamento
  automático do capítulo passa a ser o ponto carregado; FORMATO §10.1): Pausa › Carregar › Slot 1 e recarregar a página
  logo depois → "Continuar" volta ao ponto CARREGADO. Se voltar ao de antes, é regressão — anote.
- ~~O Teclado de senha só tem "C"~~ — **na W15** (F7, T1) o formulário ganhou "Tecla de apagar": C (limpar tudo, o
  padrão) ou ⌫ (um dígito — a função `left()` do formato). Pergunta ao Erick: ⌫ como padrão dos teclados novos?
- O servidor de DESENVOLVIMENTO do editor (`npm run dev -w @vnbobo/editor`) serve o "Jogar no Celular" com o player de
  `packages/player/dist` (estava de 16/10 e recusava um projeto com layouts da F5): depois de mudar o player,
  `npm run build -w @vnbobo/player`. O `npm run editor` usa o player em dia (`resolvePlayerDist`) e, desde a W16
  (fechamento), os roteiros do Edge também (`e2e/support.ts` `startEditor`).

## 10. F7 — publicar com 1 clique, importar do PowerPoint e o portátil que se atualiza (AC1, 22/10/2026)

> Dona desta seção: **AC1** (`docs/PLANO_F7.md`, "AC1 ACEITAÇÃO DA F7", item (d)). Critério da fase (ROADMAP):
> **abrir → editar → publicar → mandar o link.** O automatizável já roda no Edge, contra hospedagens FALSAS (nenhum
> token real, nada publicado de verdade): o caminho do Erick no SUB (`e2e/F7-AC1-erick.ts`, 3 rodadas seguidas) e o
> caminho do amigo no pacote portátil extraído fora do repositório (`e2e/F7-AC1-friend.ts`); o placar inteiro sai do
> `node packages/editor/e2e/F7-AC1-run.ts` (`local/.cache/editor/F7-AC1/`, privado). **Fica para você** o que só a
> conta de verdade, o aparelho de verdade e as pessoas confirmam — esta seção. Moderar como no §2; ficha no §10.7.
>
> **Regra para qualquer agente** (PLANO_F7 regra 2): nada daqui é feito por agente. Token, repositório, chave de
> assinatura e o "Publicar agora" de verdade são SÓ seus.

### 10.1 Antes de começar

| O quê      | Erick                                                                                                 | Amigo do JANTAR                                                                                                                                                                                                                                         |
| ---------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Editor     | do repositório: `npm run editor`                                                                      | o **1º zip COM o atualizador** (§10.5, `release.ts --release`); sem ele, o `npm run portatil` de 22/10 (`local/dist/vnbobo-editor/VNbobo-portatil.zip`, 56,3 MB, F6 + F7, remontado no fechamento da F7 com o guia final, sem a atualização automática) |
| Conta      | uma conta do GitHub (sugestão: uma ORGANIZAÇÃO gratuita só para os jogos — PLANO_F7 §5, pergunta 1)   | a hospedagem que ele quiser (itch.io, Netlify, Cloudflare…) — nenhuma conta no VNbobo                                                                                                                                                                   |
| Projeto    | o SUB (`local/projects/subteste`)                                                                     | um `.pptm`/`.pptx` DELE (não o JANTAR já convertido)                                                                                                                                                                                                    |
| Celular    | um Android de verdade (fora da Wi-Fi do PC também: o link é da internet)                              | idem                                                                                                                                                                                                                                                    |
| Referência | roteiro no Edge (22/10): configurar 8 ações; Publicar → Publicar agora **2 cliques**; "No ar ✓" ~45 s | roteiro no Edge (22/10): Importar **3 cliques** (sintético 3 s; JANTAR 19 s); Arquivo .zip **4 cliques** na 1ª vez (com a escolha do destino)                                                                                                           |

### 10.2 Erick — o repositório e o token pelos botões do editor (uma vez por jogo)

1. `npm run editor` → abra o SUB → **Jogo › Publicar ▾ › No GitHub Pages**. Escreva o seu usuário (ou a organização).
2. **1. Criar o repositório**: abre o `github.com/new` preenchido (nome, descrição, **Public**). Crie VAZIO (sem
   README) e volte.
3. **2. Criar o token**: abre o formulário de token fine-grained PREENCHIDO (nome "VNbobo - …", validade, **Contents:
   write** e **Pages: write**). Em **Repository access** escolha **Only select repositories** › o repositório do jogo
   (isso o link não preenche). Gere e copie.
4. Cole no campo do token do VNbobo → **Conectar** → "Conta conectada ✓ … vence em N dias" → **Limpar a área de
   transferência** → **Salvar destino**.
5. **CONFIRA e anote — a permissão mínima do GitHub Pages não está confirmada** (F7_DESENHO §4). No 1º Publicar (§10.3),
   com SÓ Contents + Pages (+ Metadata: read, que vem junto):
   - (a) o Pages liga sozinho e o site sobe → o modelo do token é **Contents + Pages**: anote "basta";
   - (b) aparece "ligue o Pages uma vez" → siga o link (Settings › Pages › Branch **main** / **(root)** › Save),
     publique de novo e anote "precisa ligar o Pages à mão";
   - (c) 403 também ali → precisaria de **Administration: write**: NÃO acrescente sem anotar; avise (o modelo do token
     muda em `src/deploy/targets.ts` e no F7_DESENHO §4).

   **Fixe o modelo do token** na ficha (§10.7): as permissões marcadas, a validade escolhida, "só este repositório".

### 10.3 Erick — publicar o SUB de verdade e mandar o link

1. Corrija um texto qualquer do SUB (duplo clique na caixa, digite, Esc).
2. **Publicar** (1 clique) → o resumo: DESTINO (conta e repositório), endereço, "repositório PÚBLICO", "o repositório
   guarda só esta versão", "Esconder dos buscadores: ligado", arquivos e bytes. Confira e clique **Publicar agora**.
3. "No ar ✓" (ou "o GitHub ainda está montando — o link já vale"; o Pages leva alguns minutos). **Copiar link**.
4. Mande o link pelo WhatsApp para um **Android de verdade**: a prévia do link mostra a IMAGEM (og:image) e o título;
   abra, **Toque para jogar › Novo jogo**, jogue alguns slides; feche e reabra o link: **Continuar** volta ao ponto.
5. No PC: `view-source:<endereço>` → tem `<meta name="robots" content="noindex,nofollow">`.
6. Corrija OUTRO texto e publique de novo: o resumo diz poucos arquivos e poucos KB (roteiro: 3 arquivos, ~33 KB); no
   GitHub o repositório continua com **1 commit** (só a versão atual — pergunta 14 do PLANO_F7).
7. Prints: o resumo, o "No ar ✓", a prévia no WhatsApp e o jogo no celular.

### 10.4 Erick — o token não fica em lugar nenhum

1. **`edge://settings/passwords`** (Configurações › Perfis › Senhas): NENHUMA entrada de `localhost`/`127.0.0.1` — o
   Edge não pode ter oferecido salvar o token (o campo não é de senha nem fica num formulário; o roteiro confere no
   código da página, mas a bolha do navegador só se vê aqui).
2. **Win+V** (histórico da área de transferência, se ligado): depois do "Limpar a área de transferência" o token não
   aparece. Se aparecer, apague o item e anote.
3. **Outra conta do Windows**: copie `%LOCALAPPDATA%\VNbobo\credentials\` (os `.dpapi` e o `accounts.json`) para a
   mesma pasta noutra conta do Windows (ou noutro PC) e abra o editor lá: o Publicar tem de pedir para **conectar de
   novo** — nunca publicar com o arquivo copiado. Apague a cópia depois.
4. (Opcional) **Arquivo › Contas de publicação › Esquecer**: a conta some da lista e o arquivo `.dpapi` dela some da
   pasta.

### 10.5 Erick — a chave das atualizações do portátil (uma vez)

1. Num terminal SEU (nunca um agente — F7_DESENHO §12): `node packages/editor/launcher/release.ts --init-key --key-id k1`
   (senha com ≥ 12 caracteres) e `node packages/editor/launcher/release.ts --init-key --key-id k2 --role reserve`.
2. Copie a `k2.pem` (reserva) para um pendrive guardado (ou imprima) e **apague** do PC; o `k2.pub.json` fica. Confira
   `%LOCALAPPDATA%\VNbobo\signing\`: `k1.pem` + `k1.pub.json` + `k2.pub.json`; nada de chave dentro do repositório.
3. `node packages/editor/launcher/release.ts --release 0.9.0 --update-url <endereço do novelo-update.json> --mirror
<endereço das partes>/` gera o **1º zip com o atualizador** (`VNbobo-portatil-0.9.0.zip`) — recusa assinar se a
   varredura de privacidade achar algo. Antes de mandar: `node tools/privacy/src/cli.ts scan <o zip>` (classe A
   bloqueando 0; o de 22/10 deu 0, com as 25 ocorrências permitidas pelas entradas que você aceitou — DECISOES #22).
4. Suba as partes e o manifesto nas Releases (e no endereço reserva) — o push é seu.

### 10.6 Amigo — o 1º zip com o atualizador, importar o PowerPoint dele, publicar num .zip

1. Recebe o 1º zip COM o atualizador → descompacta (por cima da pasta antiga, se tiver — COMO_USAR §4.4) →
   **VNbobo.cmd** ("Desbloquear"/SmartScreen na 1ª vez — COMO_USAR §4.3).
2. **Arquivo › Abrir › Importar do PowerPoint…** → **Escolher arquivos…** → um `.pptm` DELE → **Importar**. Anote o
   tempo e o que o Relatório da importação disse.
3. Edita uma fala (duplo clique, digita, Esc).
4. **Jogo › Publicar ▾ › Arquivo .zip** → **Salvar e gerar** → confere o resumo → **Publicar agora** → "Arquivo .zip
   pronto ✓" → **Mostrar na pasta**.
5. Sobe o `.zip` na hospedagem que ele quiser e abre o link no celular dele. Se for o **itch.io**: **Publicar ▾ › Pacote
   para o itch.io** (o passo a passo aparece na janela) → no itch: o jogo abre no quadro da página, joga, fecha a aba,
   volta: **Continuar** leva ao mesmo ponto. Confira (F12 › Elementos) o `sandbox` do `<iframe>` do itch contra o do
   roteiro (`ITCH_SANDBOX` em `packages/editor/e2e/F7-AC1-lib.ts`) — diferente = anotar.
6. Quando você soltar uma versão nova (§10.5): a barra de status mostra **"Versão nova (0.x)"** → **Atualizar** → o
   VNbobo reabre na versão nova (uns 2,5 MB quando só o editor muda); os projetos dele continuam iguais.

### 10.7 Ficha F7 (uma por pessoa, em `local/teste-com-pessoas/<data>/<pessoa>-f7.md`)

| #                                 | Início | Fim | Tempo | Pedidos de ajuda | Erros | O que a pessoa disse / o que você anotou                       |
| --------------------------------- | ------ | --- | ----- | ---------------- | ----- | -------------------------------------------------------------- |
| 10.2 repositório + token (Erick)  |        |     |       |                  |       | modelo do token: Contents + Pages bastam? (a / b / c)          |
| 10.3 publicar o SUB + link        |        |     |       |                  |       | prévia com imagem? noindex? 2ª publicação: arquivos/KB/commits |
| 10.4 token em lugar nenhum        |        |     |       |                  |       | senhas do Edge · Win+V · outra conta do Windows                |
| 10.5 chave (k1 + reserva offline) |        |     |       |                  |       | onde a reserva ficou guardada (não escreva a senha)            |
| 10.6 amigo: importar              |        |     |       |                  |       | tempo · avisos do relatório                                    |
| 10.6 amigo: .zip + hospedagem     |        |     |       |                  |       | qual hospedagem · abriu no celular?                            |
| 10.6 amigo: atualizar             |        |     |       |                  |       | "Versão nova" apareceu? projetos iguais?                       |

### 10.8 Perguntas para registrar (o padrão vale até a resposta — PLANO_F7 §5)

1. **Onde publicar por padrão** (pergunta 1): GitHub Pages com o aviso "PÚBLICO" (padrão) — e os jogos numa
   organização separada da conta da engine?
2. **Quem cria o repositório** (pergunta 2): você, pelo botão, com o token só daquele repositório (padrão).
3. **Guardar o token neste PC** (pergunta 3): sim, cifrado pelo Windows (padrão).
4. **De onde vêm as atualizações** (pergunta 5): Releases do repositório público da engine + um endereço reserva.
5. **Histórico do repositório do jogo** (pergunta 14): só a versão atual (padrão).
6. **Esconder dos buscadores** (pergunta 15): ligado (padrão).
7. **Meta da atualização do portátil**: "só o editor mudado" baixa ≤ 2,5 MB (decisão menor de 19/10); a parte `app`
   medida no fechamento da F7 está no placar da AC1 (`docs/CONTRATO_MUDANCAS.md`, "W15 — AC1") — rever a meta antes da
   próxima fase que crescer o editor?

### 10.9 Já conhecidos (F7) — observar se aparecem

- O 1º zip descompactado pelo Explorador sem "Desbloquear" deixa a marca `Zone.Identifier` nos arquivos; as partes que
  o atualizador reaproveita por link físico continuam com ela (U1) — o SmartScreen pode perguntar de novo.
- Um jogo importado pelo perfil genérico **repete** no fim do capítulo (o "Próximo" do último slide volta ao 1º, como o
  "repetir até Esc" do PowerPoint, a semântica do JANTAR) — não é falha; dá para mudar depois no editor.
- No quadro do itch.io o console mostra o aviso "Allow attribute will take precedence over 'allowfullscreen'" (do
  próprio itch) — inofensivo.
- Reimportar o SUB inteiro com a máquina muito ocupada ainda mostra quadros longos na conversão (I2 (f), registrado).
- O "Jogar no Celular" da rede local e o QR da **Versão publicada** são coisas diferentes: o 1º some quando a janela
  fecha; o 2º é o link da internet.
- O **Publicar ▾** é o globo do grupo **Verificar e Publicar** (o último da guia Jogo). Desde a correção final da AC1
  (W15) ele mantém o rótulo "Publicar ▾" nas larguras de notebook; se em alguma tela ele ainda aparecer só como ícone,
  anote a largura — o mesmo comando está em **Arquivo › Publicar** e na caixa **Pesquisar comandos**.
- ~~No JANTAR (1.042 slides), o clique em Publicar deixa a página ~4 s sem responder antes de a janela mostrar os passos~~
  — **corrigido na W16** (tarefa B): o clique já mostra "Preparando a publicação… 0 s" com o botão desabilitado. Não era a
  página travada (nenhuma tarefa longa no começo do Publicar): a janela esperava as configurações de publicação, cujo
  pedido ficava na fila do navegador atrás das imagens da abertura do projeto. Logo depois de abrir um projeto grande
  essa espera ainda acontece — agora com a nota "Esperando o servidor do VNbobo responder…" — e o contador já conta
  desde o clique; se o servidor não responder em 2 min, o Publicar para e diz o que fazer (nada gravado nem enviado).
- O **relatório técnico completo** da importação (o link no fim do painel) continua com os nomes técnicos de cada
  aviso; o painel do editor é o que traz o texto para quem não programa.

## 11. F8 — acabamento de VN comercial (AC, onda 3 — 28/10/2026)

O que os agentes já provaram no Edge com o projeto de aceitação (um jogo de teste INVENTADO, feito só para isto:
3 capítulos, ~1.000 falas, 40 imagens geradas por computador; roteiro em
`packages/screenplay/test/fixtures/aceitacao/`) e o que só uma pessoa consegue conferir. Os números medidos ficam no
`docs/CONTRATO_MUDANCAS.md` (entrada da AC, pelo plantão).

### 11.1 Já provado pelos agentes (não precisa refazer)

- Do **Novo jogo aos créditos** (escolhas sorteadas): sem erro, sem imagem quebrada, sem fala saindo da caixa;
  **salvar → fechar → reabrir → carregar** no mesmo ponto; **revisitar** o capítulo 1 sem estragar a campanha;
  todas as **Configurações** voltam depois de recarregar (a tela cheia também); **Reduzir tremores** para o tremor;
  **Reduzir conteúdo sensível** troca as 2 imagens; o roteiro **regenerado** com 50 falas mudadas não perde saves nem
  o "já lido"; a revisão sem jogar (`vnbobo caminhos`, `vnbobo revisao`, `vnbobo roteiro --verificar`).
- **Android EMULADO** (800×360, toques, processador 4× mais lento): o capítulo 1 inteiro, troca de slide em ~45 ms.
- **Pacote Windows** do jogo de aceitação, no MESMO PC, imitando um PC "virgem": sem o Node instalado, navegador com
  perfil novo e sem internet. Abre em 2–4,5 s depois dos dois cliques (até 6 s com o PC ocupado); fechar pelo X encerra tudo em ~1 s; o zip tem
  43 MB. Isso NÃO substitui outro PC de verdade (11.2, item 1).

### 11.2 Erick — o MANUAL que nenhum agente faz

Reserve uma tarde. Para cada item: anote na ficha (11.3) o que fez, o que viu e um print de qualquer coisa estranha.

**1. O pacote Windows noutro PC (ou noutra conta do Windows), SEM internet**

1. No seu PC, gere o pacote do jogo de aceitação. Abra o terminal na pasta do VNbobo e cole:
   `npm run vnbobo -- export --dir local/.cache/f8-aceitacao/projeto --windows --out local/dist/pacote-aceitacao`
   (se a pasta `local/.cache/f8-aceitacao/projeto` não existir, peça a um agente "gere o projeto de aceitação da F8"). No
   fim ele mostra onde ficou o `.zip` (~43 MB). **Não** ponha esse projeto em `local/projects/`: a varredura de
   privacidade lê tudo de lá como jogo privado e passa a bloquear o próprio roteiro sintético do repositório.
2. Leve o `.zip` num pendrive para o outro PC (ou outra conta do Windows: Configurações › Contas › Outros usuários).
   **Desligue o Wi-Fi / tire o cabo** desse PC antes de abrir.
3. Botão direito no `.zip` › Propriedades › marque **Desbloquear** › OK. Depois botão direito › **Extrair tudo**.
4. Na pasta extraída, **dois cliques** no arquivo `.cmd` com o nome do jogo. Cronometre: a janela do jogo deve abrir
   em até ~5 s. Se o Windows mostrar "O Windows protegeu o computador": **Mais informações › Executar assim mesmo**
   (anote que apareceu).
5. Jogue 5 min: Novo jogo, algumas falas, uma escolha. Aperte **F5** (salva rápido).
6. Feche pelo **X** da janela. Abra o Gerenciador de Tarefas (Ctrl+Shift+Esc) › Detalhes: em até 5 s não pode sobrar
   nenhum `node.exe` (o do jogo). Anote se sobrou.
7. Dois cliques de novo, logo em seguida: o jogo abre (pode aparecer "está terminando de fechar. Aguarde" por uns
   segundos — é normal) e o **Continuar** do título volta ao ponto salvo.
8. No título, **Sair**: a janela e a janelinha minimizada do jogo fecham.
9. Com o jogo aberto, dois cliques outra vez: abre só outra janela do mesmo jogo (não um segundo jogo).

**2. Android de verdade, inclusive num celular FRACO**

1. Publique o jogo de aceitação (o mesmo do item 1) do jeito que você publica os seus (Jogo › Publicar, ou
   `npm run vnbobo -- build --dir local/.cache/f8-aceitacao/projeto` e o caminho do 10.3) e abra o link no celular, deitado.
2. Jogue 10 min só com o dedo: avance falas, faça escolhas, toque nos 4 pontos da cena de exploração, abra a pausa
   desenhada, o **Histórico**, **salve** e **carregue**. Gire o celular de pé e volte.
3. Ligue **Reduzir tremores** e **Reduzir conteúdo sensível** nas Configurações e veja se o tremor para e as 2 imagens
   trocam.
4. **Filtro do Slide num celular fraco** (o mais velho/barato que você tiver): no editor, ponha um filtro com
   granulação (ex.: **Filme Antigo** ou **VHS**) numa cena com tremor, publique e jogue essa cena no celular fraco.
   Anote se a cena engasga (a fala demora a aparecer depois do toque), se o celular esquenta e se a caixa de fala
   continua legível. Repita com o filtro **Memória**.
5. Sem internet: no site publicado, abra o jogo uma vez com internet, depois ligue o modo avião e continue jogando o
   capítulo já aberto.

**3. O jogo grande de verdade** (o seu, que fica fora do repositório)

1. Gere pelo `vnbobo roteiro` como de costume e abra no editor: anote quanto tempo leva para abrir (meta: ~3 s).
2. Jogue um capítulo inteiro no PC; revisite um capítulo já concluído e veja se o **Continuar** volta à campanha.
3. Ligue **Reduzir conteúdo sensível** e **Reduzir tremores**; confira o **aviso de conteúdo** antes do capítulo que
   tem um.
4. Faça o pacote Windows dele (item 1, trocando a pasta) e anote o tamanho do zip e o tempo de abrir.

**4. Publicar de verdade, com o SEU token**

1. Siga o 10.2 (uma vez por jogo) e o 10.3 com o jogo de aceitação ou o jogo grande: **Jogo › Publicar ›
   No GitHub Pages**.
2. Abra o link num PC e num celular que nunca abriram o jogo; jogue até o primeiro save; feche e reabra pelo link.
3. Publique de novo depois de mudar uma fala: o celular mostra a fala nova e o save de antes ainda carrega.
4. Confirme que o token não ficou guardado em nenhum arquivo (10.4).

**5. Só teclado** (sem mouse): título desenhado (↑/↓ + Enter), Configurações, Capítulos, aviso de conteúdo, Histórico,
Salvar/Carregar — anote onde o foco "some" (ver 11.4).

### 11.3 Ficha F8 (uma por item, em `local/teste-com-pessoas/<data>/erick-f8.md`)

Item · PC/celular (modelo, Windows/Android) · com ou sem internet · tempo para abrir · o que deu certo · o que deu
errado (com print) · sobrou `node.exe`? (item 1) · engasgou? (item 2.4).

### 11.4 Já conhecidos — observar se aparecem

- A **pausa desenhada** não anda pelo teclado (↑/↓/Enter não percorrem os botões dela): use o mouse/toque ou F5/F9
  e o menu rápido. Pedido ao plantão.
- Abertas pelo título ou pela pausa desenhados, as telas de **Capítulos**, **Salvar** e **Carregar** abrem sem o foco
  dentro (o Tab entra nelas); fechar o **Histórico** pelo menu rápido não devolve o foco ao botão. Pedido ao plantão.
- **Continuar** do título desenhado logo depois de reabrir o jogo carrega o ponto certo, mas o **Histórico** mostra só
  a fala atual; pelo **Carregar** (pausa › Carregar) o histórico volta inteiro. Pedido ao plantão.
- Esc numa tela de Salvar/Carregar aberta pela pausa desenhada volta direto ao jogo (não à pausa).
- No roteiro, o capítulo só fica "concluído" (e o seguinte abre) com um ajuste no editor; a pausa desenhada precisa
  de um ajuste para o "Voltar ao jogo" — o projeto de aceitação faz os dois por `patches/editor.json`. Pedidos à
  03a-fix.
- **Pacote Windows num PC muito ocupado**: reabrir logo depois de fechar pode demorar (o Windows ainda está fechando o
  navegador do jogo). Com o PC a 100 %, um agente viu uma vez os saves não aparecerem nessa reabertura apressada —
  se acontecer com você, feche, espere 1 min e abra de novo; anote.
