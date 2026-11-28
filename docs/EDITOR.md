# Editor do VNbobo — especificação (F4, com o caminho para F5 e F6)

> Leia antes: `docs/DECISOES.md` (#3, #6, #11, #12 e **#19**), `docs/FORMATO.md`, `docs/DIRECAO.md`,
> `docs/ARQUITETURA.md` §7/§11. Análise de origem (privada): `local/analise/analise-engine-vn.md` §4.3,
> §4.5, §6 e os relatórios `jantar.md`, `sub_ep1_patterns.md`, `salve.md`.
> Plano de execução (tarefas paralelas, donos, critérios): `docs/PLANO_F4.md`.
> Código: `packages/editor/` (contrato e estado por tarefa em `packages/editor/CONTRACT.md`).
>
> **Estado (13/10/2026):** esqueleto (E00) FEITO e revisado em DUAS rodadas adversariais (§16 e
> §17): store de documento + comandos + desfazer/refazer reais e testados (com piso da história e
> avisos de comando), abertura com CANCELAMENTO por época, protocolo de edição pendente e de gravação
> por instantâneo, **slide visto com API de operações** (preparo da F5, §4.6), abrir projeto (fixture
> e `local/projects/subteste`), palco com o `@vnbobo/render` e pontos de extensão (camadas,
> ferramentas, janelas modais, abas da área inferior), miniaturas virtualizadas, faixa de opções
> ADAPTATIVA com o mapa COMPLETO do v1 (Fonte/Parágrafo só com ícone, N/I/S), atalhos do PowerPoint
> em PORTUGUÊS ou inglês que nunca chegam ao navegador, aviso de saída, Painel de Seleção, Anotações,
> servidor local (somente leitura, só o próprio PC), fumaça no Edge sobre o BUILD DE PRODUÇÃO abrindo
> o ep3 importado (cópia). Números em §6.

## 0. O que é, para quem, e as regras

O editor é **o PowerPoint que eles já sabem usar, sem o PowerPoint**: mesmos lugares, mesmos nomes em
português, mesmos atalhos — mas gravando o formato `novelo/1`, desenhando com o MESMO renderizador do
celular e com a lógica de jogo como dado (ações tipadas), não como macro.

| Quem | O que precisa | Evidência |
|---|---|---|
| **Amigo do JANTAR** (sem código, DECISOES #12) | criar capítulos novos sozinho: título, fundo, personagens, caixa de fala, "próximo", escolhas, links por hover/tempo, placar, música, save; testar no celular | 1.046 slides feitos só com hyperlinks, `advTm` e animações; ~7.000 ações de interface para as falas (`jantar.md` §6–8) |
| **Erick** — continuar o Salve (Ato III, DECISOES #3) e manter o SUB | escrever cenas de VN rápido (F5), achar e corrigir sem PowerPoint, republicar, scripts quando quiser (F6, guia Desenvolvedor) | 98 % das falas do ep1 repetem o palco; 712 slides de fala no Salve; 2.463 linhas de BetterVB |
| Jogadores | nada no editor — mas tudo o que ele grava precisa rodar no Android | DECISOES #1, #6 (editor no PC; celular para jogar/testar por QR) |

**Quem roda a F4 (§16, revisto em §17 — pergunta 7 ao Erick):** o editor da F4 roda com um servidor
local (Node) que serve o BUILD de produção do editor, os projetos, as imagens e a prévia. O Erick roda
do repositório (`npm run dev -w @vnbobo/editor` para desenvolver). O amigo do JANTAR NÃO tem o
repositório (sem commit nem remoto; `node_modules` = 443 MB/372 pacotes com o `sharp` nativo), então
o padrão proposto é um **pacote portátil** gerado por script (E02, `launcher/`): um `.zip` com Node
portátil (o `node.exe` desta máquina, sem baixar nada), o editor JÁ construído, o servidor mínimo, o
`player/dist`, as fontes livres e `VNbobo.cmd` — duplo clique sobe o servidor e abre o Edge em modo
aplicativo (`--app=`, onde Ctrl+N/T/W chegam à página — §3.6); atualizar = novo zip (os projetos
ficam numa pasta fora dele). Alternativas: (b) o editor só no navegador para o amigo (fonte
`directory` do E02) com "Baixar jogo (.zip)" no lugar do QR/Publicar; (c) o Erick instala à
distância. "Novo projeto" cria na pasta de projetos do servidor (QR, Verificar e Publicar enxergam).
Editor sem instalação para todos e Publicar com 1 clique: F7 (ROADMAP). Critérios medidos no E02/E14:
tamanho do zip; 1ª abertura < 30 s num PC limpo sem Node; uma pessoa sem terminal faz criar → F5 → QR
→ Publicar.

Regras (não negociáveis sem pedido ao Erick):

1. **Parece PowerPoint em pt-BR.** Faixa de opções com as abas e grupos do PowerPoint, miniaturas com
   seções, alças, losango amarelo, guias inteligentes, Painel de Seleção, Formatar, Painel de Animação,
   Configurações de Ação, F5/Shift+F5, Ctrl+D, cm na interface. Novidades (aba **Jogo**, Nova Fala)
   ficam nos lugares onde um usuário de PowerPoint procuraria.
2. **Um formato só.** O editor lê e grava `novelo/1` (FORMATO.md) com `serializeDocument`. Não existe
   "formato do editor". Estado de interface fica fora do projeto (navegador) ou num arquivo à parte
   (`editor.json`, §8.4), nunca dentro do `project.json`.
3. **O mesmo renderizador** (`@vnbobo/render`) no palco, nas miniaturas e no jogo: "o que você vê no
   editor é o que o celular mostra" (DIRECAO #23). F6: o **HUD do capítulo** (placar, vida, mochila) aparece no
   palco e nas miniaturas, desenhado pelo mesmo render (como os objetos herdados do layout — F6_DESENHO §D5.6).
4. **Tudo é comando.** Toda mudança no projeto passa por um comando do documento (Immer, §4.2): desfazer,
   autosave, gravação incremental e testes funcionam igual para faixa, atalho, menu, painel e arrasto.
5. **IDs estáveis** (FORMATO §3): o que o editor cria ganha ULID (`<capítulo>.s<ULID>`,
   `<slide>/<ULID>`); IDs nunca mudam; copiar = IDs novos + referências internas acompanhando
   (`remapIds`). Apagar slide grava `project.redirects` (saves antigos continuam abrindo).
6. **Sem código primeiro** (DECISOES #11, #12): Configurações de Ação viram uma LISTA de ações tipadas
   com formulários; expressões só onde não dá para evitar; guia Desenvolvedor oculta por padrão.
7. **Rápido com 1.000+ slides** (o SUB tem 2.473): documento normalizado e imutável, miniaturas
   virtualizadas, render sob demanda, gravação só do que mudou (§6).
8. **DECISOES #19:** o objetivo é criar jogos novos e continuar os atuais — não reproduzir o PowerPoint
   pixel a pixel. Esforço vai para funcionar bem (edição, celular), não para paridade de efeitos raros.
9. **Nada se perde em silêncio.** Texto digitado entra no documento antes de qualquer comando global
   (§4.7); tecla do PowerPoint que no navegador recarrega/sai da página nunca chega a ele (§3.6); sair
   com alteração não gravada avisa; gravação é atômica e detecta mudança externa (§8.3).

## 1. Escopo por fase

| Fase | Entra | Fica para depois |
|---|---|---|
| **F4 — Editor v1** (este documento) | abrir/salvar pasta de projeto (estado "em migração" para os importados, §8.4), autosave e recuperação, pacote portátil com lançador de duplo clique; Novo projeto "Em branco" ou "Novela visual" (modelo); Arquivo › Informações (título, autores, capa, configurações do jogador) e Tela de Título; miniaturas com seções e **nome de slide**; **Localizar/Substituir** e "ir para o slide N"; palco com alças, rotação, losango de ajuste, guias, agrupar/alinhar; **Selecionar Semelhantes em todos os slides**; texto rico (com "Reduzir o texto quando houver excesso"); inserir formas/imagens/caixas de texto/áudio; **áreas de toque, rótulos de variável e campos de texto**; **música de fundo** (Reproduzir em Segundo Plano, Música do Slide, Jogo › Músicas); Formatar (preenchimento, contorno, efeitos, tamanho e posição; imagem: Cor e Correções; Definir como Plano de Fundo); Transições e Animações (presets que os jogos usam + Painel de Animação + Pincel de Animação); **Link (Ctrl+K)** + Configurações de Ação + lista de ações (camada sem código v1) + variáveis simples; **Fala v0** (Personagens, Falante: X, Painel de Fala v0 — §12.0, sem mudar o formato); Painel de Seleção; F5/Shift+F5 com o player (e "Ver como celular"); Jogar no Celular (QR); Verificar e Publicar (mesmo build da CLI; "Colocar na internet") | slide vinculado, layouts, Modo Roteiro (F5); gatilhos, componentes, mapa, scripts (F6); editor sem instalação, importar .pptm no navegador, publicar com 1 clique, Remover Plano de Fundo (F7) |
| **F5 — Camada de VN** | Nova Fala (Ctrl+Enter = slide VINCULADO — o mesmo comando da Fala v0), Painel de Fala completo (`line`), Modo Roteiro (colar "Nome: fala"), Personagens com sprites/lado (sobre os da Fala v0), Layouts de jogo (Caixa de Fala/Nome/Retrato/Avançar) em Novo Slide ▾/Layout ▾/Slide Mestre, zonas de música como VISÃO dos mesmos dados `bgm`, compactação opcional dos jogos importados | — |
| **F6 — Lógica e scripts** (`docs/PLANO_F6.md`) | Variáveis (grade), Dados (tabelas em grade), "Visível quando"/"Habilitado quando"/"Trocar imagem conforme…", **Regras do Slide** (Quando…, A cada N segundos, Quando variáveis mudarem) e **Regras do Capítulo**, "Avançar após N s para…", "Mostrar na sequência só quando…", "Só deixar avançar quando…", **HUD do Capítulo** (placar, vida, mochila — por cima de todos os slides do capítulo, no palco e nas miniaturas), **Minigame deste slide**, componentes por formulário (Escolha, Teclado de senha, Contador/Barra, Temporizador/QTE, Inventário, Ponto de save…), **Mapa do Jogo** (só visão), guia Desenvolvedor (**Editor de Scripts**, Alt+F11; módulos `scripts/`; **Console**) | editar ligações arrastando no Mapa (F7 ou depois) |

## 2. Fluxos que o v1 precisa resolver (e como)

1. **"Fiz um jogo novo" (amigo do JANTAR, sem código, sem terminal):** duplo clique no **VNbobo** →
   Arquivo › Novo projeto › **Novela visual** (modelo com tela de título, um slide de fala pronto —
   caixa, etiqueta, ▶ e typewriter —, um hub de exemplo e 2 personagens; §12.0) → Arquivo ›
   Informações (título, autores) → Jogo › **Personagens** (nomes, cores, ícones) → no slide de fala:
   Inserir › Imagens (cenário; "Definir como Plano de Fundo") e os personagens (PNG) → escreve no
   **Painel de Fala** e tecla **Enter** = próxima fala (duplica o slide, esvazia a fala, mantém o
   falante); **Ctrl+2** troca o falante (nome, cores da caixa, ▶ e ícone de uma vez) → num slide de
   escolha: duas formas + **Ctrl+K** (Link) › escolhe o slide pela miniatura e pelo NOME (cada forma
   já recebe o toque e o slide vira menu sozinho, §11.4) → Inserir › Áudio › Reprodução ›
   **Reproduzir em Segundo Plano** até o último slide da cena → Jogo › Variáveis (Placar) + Inserir ›
   Rótulo de Variável ("{Placar}") → **F5** para jogar o capítulo → **Jogar no Celular** (QR) ou "Ver
   como celular" → **Publicar** ("Colocar na internet").
2. **"Achei um bug no ep2" (Erick):** abre `local/projects/subteste` (estado "em migração", §8.4) →
   **Localizar** (Ctrl+L no perfil português, Ctrl+F no inglês) "ep2 #705" (a posição ORIGINAL no
   .pptm, que é a que a análise e a DECISOES #10 citam) ou o texto do botão → seleciona o botão →
   Link/Configurações de Ação mostram o destino ("Ir para: Parque (hub)") → troca pelo seletor de
   miniaturas → Salvar (grava a seção E o patch `patches/editor.json`, que sobrevive ao reimport) →
   Verificar Jogo (sem erros) → Publicar.
3. **"Ato III do Salve" (F5):** Nova Fala (Ctrl+Enter) herda o palco do slide-base; o Painel de Fala tem
   falante + texto; Modo Roteiro cola o roteiro do Word/Docs; mover um personagem pergunta "daqui em
   diante / só nesta fala / sequência toda".

## 3. Interface

### 3.1 Janela

```
┌ [Salvar][Desfazer][Refazer][▶ Do Começo]      SUB TESTE() • — VNbobo        [🔍 Pesquisar comandos ] ┐  barra de título
├ [Arquivo] Página Inicial | Inserir | Desenhar | Design | Transições | Animações | Apresentação de Slides |
│           Jogo | Exibir | (Desenvolvedor) | contextuais: Formato da Forma / Formato da Imagem / Reprodução │  abas
├ ┌Área de Transf.┐┌Slides────────┐┌Fonte──┐┌Parágrafo┐┌Desenho┐┌Organizar ▾┐┌Edição ▾┐  (recolhe ▾)     │  faixa (grupos)
├──────────────┬────────────────────────────────────────────────────────────┬────────────────────────────┤
│ Episódio 3   │                                                            │ Seleção            ✕       │
│ ▾ Secreto (4)│              PALCO 16:9 (o MESMO @vnbobo/render)           │  Forma livre  forma  👁    │
│  1 [mini]    │        alças · rotação · losango · guias inteligentes      │  Next  ☝      grupo  👁    │
│  2 [mini] ★  │                                                            │    Seta       forma  👁    │
│ ▾ Ch 3 - P1  │                                                            │ (ou Formatar / Animação /  │
│  5 [mini]    ├────────────────────────────────────────────────────────────┤  Configurações de Ação)    │
│  6 [mini] ★  │ Anotações (F5: Painel de Fala)                             │                            │
├──────────────┴────────────────────────────────────────────────────────────┴────────────────────────────┤
│ Slide 6 de 272 · Episódio 3 · Alterações não salvas · 3 avisos  [Anotações] [▶] ──●── 109% [Ajustar]   │  status
└─────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Painéis redimensionáveis (`react-resizable-panels`, tamanhos em px, lembrados no navegador); um painel
de tarefas por vez à direita, como no PowerPoint. Tela mínima: 1280 × 650 de área útil (laptop
1366 × 768 sem a moldura do navegador; editor é de PC — DECISOES #6).

### 3.2 Faixa de opções (abas, grupos e itens)

A faixa é DADO (`src/ribbon/tabs.ts`) e já tem TODOS os itens do v1. Um item é um **botão** (um
`UiCommand`, §4.4) ou um **controle rico** (`src/ribbon/controls.ts`: caixa de combinação, galeria,
botão dividido, menu, caixa numérica, caixa de seleção). Itens ainda não entregues aparecem
**desabilitados**; a dica diz "em breve" (no build de desenvolvimento, também a tarefa — nunca número de
tarefa ou caminho de documento no build do usuário; a fumaça varre o JS e a tela do build). **Fonte e
Parágrafo como no Office**: LINHAS de botões só com ícone (rótulo e atalho na dica) — caixas de Fonte
e Tamanho, Aumentar/Diminuir e Limpar em cima; **N I S** (glifos do Office em português), Tachado,
Cor e Realce embaixo; Marcadores/Espaçamento em cima e os 4 alinhamentos embaixo. **Faixa adaptativa**
(`adaptive.ts`, como no Office): sem largura, os grupos recolhem num botão "Grupo ▾" que abre o grupo
inteiro, por PRIORIDADE (`collapseFirst`): na Página Inicial, Edição → Organizar → Desenho antes de
Fonte e Parágrafo, que são o que mais se usa ao escrever falas. Medido no Edge (build de produção): a
1280 × 650 recolhem só Desenho, Organizar e Edição; a 1366 × 768, só Organizar e Edição; nenhuma aba
rola.

| Aba | Grupos → itens | Tarefa |
|---|---|---|
| **Arquivo** (Backstage) | Novo projeto, Abrir pasta… (Ctrl+O), Recentes, Projetos locais (servidor), **Informações** (título, autores, versão, capa/OG, configurações do jogador: velocidade do texto, slots, toque avança fala, modo história), Salvar (Ctrl+S), Salvar como… (F12), Concluir migração (importados, §8.4), Atualizar do roteiro (projetos gerados do roteiro, §8.4 — F8.03c), Exportar/Publicar, Opções (guia Desenvolvedor, autosave, unidades), Fechar | E02, E03, E13 |
| **Página Inicial** | Área de Transferência: Colar, Recortar, Copiar, Pincel de Formatação · Slides: Novo Slide, Novo Slide ▾ (layouts e Nova Fala — F5), Layout ▾ (F5), Duplicar, Excluir, Ocultar, Seção ▾ · Fonte (linhas, só ícone): família ("(na web: …)"), tamanho, Aumentar/Diminuir, Limpar formatação, **N/I/S**/Tachado, Cor da Fonte ▾, Realce ▾ · Parágrafo (linhas, só ícone): Marcadores ▾, Espaçamento ▾, alinhar (4) · Desenho: Formas (galeria), Preenchimento ▾, Contorno ▾ · Organizar: frente/trás/avançar/recuar, Alinhar ▾, Girar ▾, Agrupar/Desagrupar · **Edição**: **Localizar**, **Substituir ▾** (Substituir…, Substituir Fontes…), **Selecionar ▾** (Selecionar Tudo, **Selecionar Semelhantes em Todos os Slides** — §10), Duplicar, Excluir, Painel de Seleção | E00, E04, E05, E06, E08, E09 |
| **Inserir** | Slides · Imagens (arquivo, colar, arrastar) · Ilustrações: Formas (galeria; Linhas › **Forma Livre**) · Links: **Link** (Ctrl+K — "Colocar neste Documento", §11.1) e **Ação** (sem atalho, como no PowerPoint) · Texto: Caixa de Texto · **Jogo: Área de Toque, Rótulo de Variável, Campo de Texto, Componentes ▾** (galeria, F6) · Mídia: Áudio | E08, E11, F6 |
| **Desenhar** | Desenhar Forma Livre (vira `custom` geometry; também em Inserir › Formas › Linhas). A aba existe porque foi pedida; canetas ficam para depois | E08 |
| **Design** | Personalizar: Formatar Plano de Fundo (sólido/gradiente/imagem; "Aplicar a todos"), **Ocultar o HUD do capítulo** (F6 — o análogo do "Ocultar gráficos de fundo"). Layouts de jogo NÃO ficam aqui (F5: Novo Slide ▾ / Layout ▾ / Exibir › Slide Mestre) | E08, F6 |
| **Transições** | Visualizar · Transição para este Slide (galeria: Nenhuma, Esmaecer, Morph, Empurrar, Revelar, Cortina…; Opções de Efeito) · Intervalo: **Música do Slide ▾** (continuar / faixa / silêncio = `bgm`), Duração (mostra `transitionDurationMs`), Aplicar a Todos, **Avançar Slide**: "Ao tocar em qualquer lugar" (`tapAnywhere`) e "Após: mm:ss,00" (`afterMs`) | E10, E08 |
| **Animações** | Visualizar · Animação (galeria dos presets dos jogos, §10) · Opções de Efeito (direção, por letra/palavra) · Animação Avançada: Adicionar Animação, Painel de Animação, **Pincel de Animação** (Alt+Shift+C) · Intervalo: Iniciar (Ao Clicar / Com o Anterior / Após o Anterior), Duração, Atraso, Mover Antes/Depois | E10 |
| **Apresentação de Slides** | **Do Começo** (F5 = início do CAPÍTULO atual, estado inicial), Do Slide Atual (Shift+F5), Do Começo do Jogo (tela de título), **Jogar no Celular** (QR) · Configurar: Ocultar Slide, **Mostrar na sequência só quando…** (F6) | E12, F6 |
| **Jogo** (nova) | Interação: **Configurações de Ação**, Ao Entrar/Sair do Slide, **Recebe Toque** (`ui`), Escolhas, **Regras do Slide…** (F6) · Variáveis e Dados: Variáveis (v1 simples; grade na F6), **Dados** (F6) · Projeto: **Tela de Título**, **Músicas**, **HUD do Capítulo (placar, vida, mochila)…** e **Regras do Capítulo…** (F6 — sem grupo novo: a aba já tem 8; medido sem recolher a 1280 × 650 e 1366 × 768) · Fala: **Nova Fala**, Novo passo de movimento (F5), **Falante ▾**, Modo Roteiro (F5), "Aplicar a" (alcance, F5) · Vínculo (F5, W9): Desvincular, Restaurar herança, Excluir base de falas… · Personagens: **Personagens** (Fala v0, F4 — §12.0), Falante…, Expressão da fala…, Criar personagem a partir desta fala (F5, W9) · Layouts de Jogo (F5, W9): Slide Mestre, Criar layout a partir da seleção…, Compactar falas… (V07), Reajustar o texto das falas (V08) · Verificar e Publicar: Verificar Jogo, Publicar | E11, E02, E08, E13, E15, F5 |
| **Exibir** | Modos: Normal, Classificação de Slides, **Mapa do Jogo** (F6 — um modo de exibição de tarefa, `VIEW_MODES`) · Mestres: Slide Mestre (Layouts de Jogo, F5) · Mostrar: Anotações, Réguas, Guias, **Mostrar Objetos Ocultos** (só no editor), Guia Desenvolvedor · Zoom: Ajustar à Janela, Ampliar, Reduzir, 100% · Janela: Painel de Seleção, Formatar | E00, E04, E05, E06, F5 |
| **Desenvolvedor** (oculta) | Inspecionar: JSON do Objeto (inspetor somente leitura) · Código (F6): **Editor de Scripts** (Alt+F11, como o Visual Basic do PowerPoint), **Novo Script**, **Console** | E03, F6 |
| contextual **Componente** (F6) | quando a seleção é a raiz ou parte de um componente (como o SmartArt): **Editar Componente…**, **Converter em Formas** · Organizar | F6 |
| contextual **Formato da Forma** | Inserir Formas (galeria, Editar Forma ▾) · Estilos de Forma: Preenchimento ▾, Contorno ▾, Efeitos ▾ · Organizar · Tamanho (cm) | E08 |
| contextual **Formato da Imagem** | Ajustar: **Remover Plano de Fundo** (F7; a dica manda usar o "Remover tela de fundo" do Paint e colar o PNG — a transparência é preservada), **Correções ▾** (brilho/contraste), **Cor ▾** (Recolorir, Definir Cor Transparente), Transparência ▾, Redefinir Imagem — todos gravam `colorOps` · Organizar · Tamanho: Cortar, cm | E08, E05 |
| contextual **Reprodução** (áudio) | Visualizar: Reproduzir · Opções de Áudio: Volume ▾, Iniciar (Automaticamente/Ao Clicar), Tocar entre slides (`playAcrossSlides`) · **Reproduzir em Segundo Plano** (vira música de fundo: §11.6) | E08 |

Barra de Acesso Rápido: Salvar, Desfazer, Refazer, Do Começo — e, num projeto importado "em migração", o ícone
de **Reimportar do PowerPoint** (F7, G10; `QUICK_ACCESS_WHEN` em `ribbon/tabs.ts` — W15). Caixa **Pesquisar comandos** (o "Diga-me" do
Office): procura rótulo, dica e (F6) as **palavras do usuário** de cada comando (`keywords`: "placar", "mochila",
"QTE", "VBA" — PLANO_F6 §1.2) sem acento/caixa, lista também os planejados ("(em breve)") e roda o 1º
habilitado (Enter). KeyTips (Alt mostra letras nas abas/botões) e recolher a faixa (Ctrl+F1): E03 — as
letras das KeyTips também são LOCALIZADAS no Office em português: tiradas de um print do PowerPoint
do Erick com Alt pressionado, não da documentação em inglês.

### 3.3 Faixa de miniaturas

- Capítulos (cada `.pptm` importado é um capítulo) e **seções** recolhíveis com contagem; número do slide
  DENTRO do capítulo contando ocultos (= o "slide N" do PowerPoint/VBA); número riscado e miniatura
  esmaecida para slide oculto; ★ quando há transição ou animação. Quando a posição atual difere da
  ORIGINAL no .pptm (`origin.index`), a dica diz "(era 705 no .pptm)".
- **Renomear Slide…** (menu das miniaturas; F2 com o foco nelas) grava `Slide.name` (o formato já
  tem; 0 slides com nome nos 3 importados). O nome aparece sob o número da miniatura, no
  `SlidePicker`, nas frases da lista de ações ("Ir para: Parque (hub)"), no Localizar e no Verificar.
  Sem nome: seção + 1º texto do slide. Número de slide MUDA ao inserir; nome e ID, não (E04).
- Clique, Ctrl+clique (alternar), Shift+clique (intervalo); setas/PageUp/PageDown/Home/End navegam;
  **Enter = Novo Slide, Delete/Backspace = Excluir Slide, Ctrl+↑/↓ = mover** (como no PowerPoint).
- **Arrastar para reordenar** (inclusive para outra seção/capítulo), menu de contexto (contribuições
  por tarefa, §4.4: Recortar/Copiar/Colar, Novo Slide, Nova Fala (F5), Duplicar, Excluir, Seção,
  Ocultar), Classificação de Slides (grade) — E04.
- **Localizar** acha texto, nome de objeto, anotação, nome de slide ou "ep2 705" (capítulo + número
  ATUAL) no projeto inteiro; "ep2 #705" (ou "original 705") compara com a posição no .pptm
  (`origin.index`/`sldId`) — as listas de bugs da análise e da DECISOES #10 usam a posição original,
  que deixa de bater com a atual na 1ª inserção. A busca do navegador não serve porque as miniaturas
  são virtualizadas (E04).
- F5: blocos de falas vinculadas compactados ("as ~660 falas do ep1 viram 89 blocos") e zonas de música.

### 3.4 Palco

- Área cinza do Office, slide centralizado; **Ajustar à janela** ou zoom fixo (controle deslizante e
  Ctrl+roda); medidas na interface em **cm** (internamente pt — FORMATO §2).
- **Seleção** (E00 → E05): clique pega o objeto de nível mais alto (grupo); 2º clique dentro do grupo
  selecionado pega o filho; Shift/Ctrl soma; arrastar no vazio = laço; Tab/Shift+Tab percorrem;
  Esc limpa. Objetos ocultos não são clicáveis (exceto com "Mostrar Objetos Ocultos").
- **Alças** (E05): 8 de tamanho (Shift = proporção, Ctrl = a partir do centro), alça de **rotação**
  (Shift = passos de 15°; Alt+←/→ gira 15°), **losango amarelo** de ajuste dos presets (`adjust`,
  depende de pedido à geometria — §15), alças de corte no modo Cortar (imagens). Mover: arrastar
  (Shift = eixo, Ctrl = cópia, Alt = sem encaixe), setas (2 pt) e Ctrl+setas (0,5 pt).
- **Guias inteligentes** (E06): bordas e centros do slide e dos irmãos, espaçamento igual (as linhas
  vermelhas tracejadas do PowerPoint); Réguas e Guias fixas (Exibir).
- **Texto** (E09): duplo clique (ou F2, ou começar a digitar com a forma selecionada) edita no lugar.
- **Áreas de toque** (`hotspot`) aparecem com contorno tracejado SÓ no editor (camada do E11).
- Grupos: a caixa do grupo é recalculada quando um filho sai dela (como o PowerPoint), mantendo a
  convenção do FORMATO §2.2 (filhos no referencial do grupo).

### 3.5 Painéis

| Painel | Conteúdo | Tarefa |
|---|---|---|
| **Seleção** (Alt+F10) | objetos do slide, o de cima primeiro; grupos expansíveis; 👁 = `hidden` (o mesmo campo do jogo); renomear (duplo clique); arrastar = ordem de desenho; cadeado = `locked`; ícones de interação (clique, hover, **☝ recebe toque** = `ui`); F5: corrente de herança | E00 → E07 |
| **Formatar** (Forma / Imagem / Texto / Plano de Fundo) | Preenchimento e Linha (sólido/gradiente/imagem/padrão/nenhum, transparência, contorno com traço/pontas), Efeitos (sombra, brilho, bordas suaves, reflexo; 3D só leitura), Tamanho e Propriedades (cm, rotação, bloquear proporção, texto alternativo), Caixa de Texto (margens, ancoragem, autoajuste, quebra); Imagem (corte, transparência, operações de cor) | E08 |
| **Animação** | lista do `timeline.main` por passo (Ao Clicar / Com / Após), ícone por classe (entrada/ênfase/saída/trajetória), tempos, "por letra", reordenar, Reproduzir a partir de | E10 |
| **Configurações de Ação** | as duas abas do PowerPoint + lista de ações (§11) | E11 |
| **Variáveis**, **Músicas**, **Localizar**, **Verificar**, **JSON do Objeto** | §11.2, §11.6, §3.3, E13, guia Desenvolvedor | E11, E08, E04, E13, E03 |
| **Anotações** + aba **Fala** (Fala v0) → **Painel de Fala** (F5) | `slide.notes` (despacha após ~500 ms sem digitar, ao sair do campo e em todo `flushPending` — §4.7); a aba Fala edita a caixa de fala do slide (§12.0) — abas da área inferior por registro (`*.bottom.tsx`, §4.4) | E00, E15 → F5 |

### 3.6 Atalhos (os do PowerPoint para Windows — perfil em PORTUGUÊS ou em inglês)

O PowerPoint em português LOCALIZA os atalhos de formatação e de arquivo (página de atalhos da
Microsoft em pt-BR: "Aplicar negrito. Ctrl+N", "Aplicar sublinhado. Ctrl+S", "Selecionar todos os
objetos… Ctrl+T") — mas a MESMA página traz Ctrl+B/Ctrl+S na tabela "usados com frequência", então
só o PowerPoint do Erick e do amigo decide (pergunta 6: selecionar um texto e apertar Ctrl+N; numa
apresentação, apertar Ctrl+B — negrito ou salvar?). O editor tem os DOIS perfis
(`UiCommand.keysByProfile`, `view.keyboardProfile`, Arquivo › Opções — E03; guardado no navegador):
padrão **português** até a resposta. Quem aperta Ctrl+S esperando salvar e ganha sublinhado tem
Ctrl+Z e o autosave; quem aperta Ctrl+N esperando negrito e abre uma janela nova perde a confiança —
por isso o padrão segue o público (amigo do JANTAR e Erick usam o PowerPoint em português).

| Ação | Perfil português | Perfil inglês | Tarefa |
|---|---|---|---|
| Salvar / Salvar como / Abrir | **Ctrl+B** (Shift+F12) / F12 / Ctrl+O (Ctrl+F12) | Ctrl+S (Shift+F12) / F12 / Ctrl+O | E02 |
| Negrito / Itálico / Sublinhado | **Ctrl+N** / Ctrl+I / **Ctrl+S** | Ctrl+B / Ctrl+I / Ctrl+U | E09 |
| Selecionar tudo | **Ctrl+T** (e Ctrl+A de reserva: numa aba comum o Ctrl+T abre outra aba) | Ctrl+A | E05 |
| Localizar / Substituir | **Ctrl+L** (e Ctrl+F) / **Ctrl+U** (e Ctrl+H) | Ctrl+F / Ctrl+H | E04 |
| Alinhar à esquerda / centro / direita / justificar | — (a confirmar no print: Ctrl+L é o Localizar) / Ctrl+E / Ctrl+R / Ctrl+J | Ctrl+L / Ctrl+E / Ctrl+R / Ctrl+J | E09 |

Iguais nos dois perfis:

| Atalho | Ação | Tarefa |
|---|---|---|
| Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) | Desfazer / Refazer | E00 |
| Ctrl+M; Enter (miniaturas) | Novo Slide | E00 |
| Ctrl+D | Duplicar (slide com foco nas miniaturas; objeto com foco no palco) | E00 |
| Delete / Backspace | Excluir (objeto no palco; slide nas miniaturas) | E00 |
| PageUp/PageDown, Home/End, ↑/↓ (miniaturas) | navegar | E00 |
| Ctrl+↑ / Ctrl+↓ (miniaturas) | mover slide | E04 |
| Esc | limpar seleção / sair da edição de texto / fechar janela / sair da apresentação (prioridade por escopo, §4.4) | E00, E09, E12 |
| Alt+F10 | Painel de Seleção | E00 |
| Ctrl+F1 | Recolher a faixa | E00 |
| F3 / Shift+F3 | Localizar próxima/anterior | E04 |
| Ctrl+C / Ctrl+X / Ctrl+V, Ctrl+Alt+V | Copiar, Recortar, Colar, Colar Especial | E06 |
| Ctrl+Shift+C / Ctrl+Shift+V | copiar/colar FORMATAÇÃO (pincel) | E06 |
| Ctrl+G / Ctrl+Shift+G | Agrupar / Desagrupar | E06 |
| Tab/Shift+Tab | percorrer objetos | E05 |
| setas, Ctrl+setas, Alt+←/→ | mover, mover fino, girar 15° | E05 |
| F2 | editar o texto do objeto (miniaturas: Renomear Slide) | E09, E04 |
| Ctrl+Shift+>/<, Ctrl+Espaço; Shift+Enter | fonte maior/menor, limpar formatação; quebra de linha | E09 |
| **Ctrl+K** | **Link** (Inserir Hiperlink › "Colocar neste Documento", §11.1) — a Ação fica sem atalho, como no PowerPoint | E11 |
| Alt+Shift+C | Pincel de Animação | E10 |
| F5 / Shift+F5 | Do Começo (do capítulo) / Do Slide Atual | E12 |
| Ctrl+roda, Ctrl+= / Ctrl+- | zoom | E00, E05 |
| Ctrl+Enter; Enter no Painel de Fala | **Nova Fala** (Fala v0: duplica e esvazia a fala; F5: slide vinculado) | E15 → F5 |
| Ctrl+1 … Ctrl+9 | **Falante** 1…9 (nome, cores da caixa, ▶ e ícone de uma vez) | E15 |

- Atalhos são DADOS dos comandos (`UiCommand.keys` + `keysByProfile`, forma canônica
  `Ctrl+Alt+Shift+Tecla`; a dica mostra o do perfil). Num campo de texto só valem os `global`
  (Salvar, F5, Localizar) e os de escopo `textEdit` (com `keyWhen`); com uma janela modal aberta
  (`view.modals`), só os `global` e os de escopo `modal`; com a prévia aberta, só os de escopo
  `preview`. Nenhum par (tecla, escopo) repetido sem `keyWhen` nos dois perfis (teste). Teclado
  ABNT2: atalhos com `[`, `]`, `<`, `>` usam `KeyboardEvent.code` (posição física), não `key` (E03).
- **Nenhuma tecla do editor chega ao navegador** (`commands-ui/shortcuts.ts`): se a tecla é de um
  comando registrado — mesmo planejado ou desabilitado — ela é segurada (`preventDefault`); planejado
  mostra "Do Começo: em breve" na barra de mensagens. Além disso, a lista `RESERVED_BROWSER_KEYS`
  (F1, F3, F5, Shift+F5, F6, F7, F12, Ctrl+R/S/O/P/F/H/E/L/K/J/G/D/M/B/I/U, Ctrl+Shift+C/G/O/B,
  Alt+←/→, Alt+Home…) é segurada SEMPRE, até dentro de um campo de texto: F5/Ctrl+R recarregariam a
  página, Ctrl+S/P abririam "Salvar página"/imprimir, Alt+← voltaria a página. (Ferramentas do
  desenvolvedor do navegador: Ctrl+Shift+I — F12 é o "Salvar como" do PowerPoint.)
- **Ctrl+N, Ctrl+W e Ctrl+T numa ABA comum o Chromium não entrega à página** (abre janela/aba ou
  fecha a aba; o aviso de saída cobre o Ctrl+W). Numa janela de APLICATIVO (`msedge --app=<url>`,
  como o lançador abre) o Chromium não reserva teclas e elas chegam ao editor. **Medido pelo E03 no
  Edge (W4/W5, CONTRACT do editor › E03):** na aba comum Ctrl+N/T/W NÃO chegam, nem em tela cheia com
  Keyboard Lock (`lock()` aceito) — não serve de alternativa; na janela `--app` os três chegam, Ctrl+N
  e Ctrl+T são segurados pelo editor e Ctrl+W (sem atalho no editor) fecha a janela, com o aviso de
  saída se houver alteração não gravada. Fora do modo aplicativo a barra mostra UMA dica ("Ctrl+N abre
  outra janela do navegador: use o botão N ou abra pelo VNbobo"); em `display-mode: standalone` ela
  some.
- Teclas sem Ctrl/Alt (Enter, Espaço, Delete, setas) num CONTROLE focado pelo teclado (botão, aba, menu,
  controle deslizante) são do controle: Enter num botão da faixa não cria slide. Clicar na faixa com o
  mouse NÃO tira o foco do palco/miniaturas (como no Office): Delete depois de "Novo Slide" continua
  sendo do slide.

### 3.7 Textos e unidades

Toda a interface em pt-BR, com os nomes do PowerPoint em português (Página Inicial, Área de
Transferência, Trazer para a Frente, Configurações de Ação…). Tamanho/posição em **cm** com 2 casas
(`ptToCm`/`cmToPt` do formato), fonte em pt, ângulo em graus, tempo em segundos com vírgula
("00:01,50") como no PowerPoint. Fontes: o editor mostra a família AUTORADA (ex. "Comic Sans MS") e,
ao lado, "(na web: Comic Relief)" — a substituta livre que o jogo usa (DECISOES #7).

## 4. Arquitetura

```
              ┌──────────────── packages/editor (navegador, React) ────────────────┐
              │  app/ (janela, tema, menus) · ribbon/ (abas, controles, adaptativa)│
  usuário ──► │  commands-ui/ (registro, atalhos) · thumbnails/ · canvas/ (palco + │
              │  camadas + ferramentas) · panes/ · text/ · insert/ · actions/ …    │
              │            │ só lê o store; só muda por dispatch(comando)          │
              │            ▼                                                       │
              │  doc/ (PURO): EditorDoc imutável · comandos Immer · história ·     │
              │       seleção · ids (ULID, remapIds) · slide-view · refs           │
              │            ▲ hidratar (com época) / gravar (instantâneo)           │
              │  io/: fontes de projeto (servidor local · pasta FS Access · memória)│
              │       autosave (Dexie) · AssetResolver · fontes livres             │
              └────────────┼───────────────────────────────┬───────────────────────┘
                           │                               │ prévia F5
         @vnbobo/format (tipos, validação, walk, rules)    │ @vnbobo/runtime (dom: createGame)
         @vnbobo/render (palco e miniaturas)               │ (o MESMO player, em sobreposição)
                           │
   servidor local (dev/project-server.ts, Node; SÓ o próprio PC): local/projects + fixtures,
   variantes de imagem (@vnbobo/assets), fontes (@vnbobo/fonts) · F4: gravar (E02), publicar (E13)
```

### 4.1 Documento (`src/doc/model.ts`)

```ts
interface EditorDoc {
  readonly project: Project; // o project.json inteiro (ordem = Section.slides)
  readonly slides: Readonly<Record<SlideId, Slide>>; // slides CARREGADOS, por ID estável
  readonly loaded: Readonly<Record<SectionKey, true>>; // seções já lidas ("<capítulo>/<seção>")
}
```

- **Normalizado**: os `SectionFile` não existem na memória; são DERIVADOS na gravação
  (`sectionFileOf`). Não há duas cópias para sincronizar.
- **Imutável e congelado** (Immer `freeze`): mutação acidental vira erro. Igualdade por REFERÊNCIA é
  significativa: miniatura refeita só se o slide visto mudou; gravação só das seções cujo arquivo
  derivado mudou (`changedSince(gravado, atual)`).
- **Hidratação** (`hydrateSections`): abrir mostra a estrutura e o primeiro slide antes de ler as 19
  seções do SUB; seções chegam em segundo plano e entram FORA da história. Na F4 o arquivo de seção
  precisa bater com o `project.json` (mesmos IDs, mesma ordem); a hidratação TOLERANTE (gravação
  interrompida, conflito) é do E02 (§8.2).
- **Invariantes** mantidas pelos comandos (e conferidas nos testes com `validateProject` +
  `validateSectionFile` + `checkProjectIntegrity` depois de cada comando): `Section.hidden` = ocultos da
  seção na ordem; capítulo nunca vazio; `start`/`pauseSlide` apontam para slides existentes; IDs únicos;
  referências internas do slide (timeline, gatilhos, `build`, escolhas, zona de toque) apontam para
  objetos dele.
- Lugar de um slide: `placeOf` (memoizado por referência do `project`). Dentro de comandos, os lugares
  vêm do documento ORIGINAL (`original(draft)`), lidos ANTES de mexer na estrutura — procurar no
  rascunho atravessa os proxies do Immer a cada slide (O(k·n)).

### 4.2 Comandos e história (`src/doc/command.ts`, `history.ts`, `store.ts`)

```ts
interface DocCommand<A> {
  id: string; // 'slide.duplicate'
  label: string | ((args: A) => string); // "Duplicar slide" → "Desfazer Duplicar slide"
  apply(draft: Draft<EditorDoc>, args: A, ctx: ApplyContext): Selection | void;
}
interface CommandContext {
  selection: Selection;
  newUlid(): string;
  now: number;
}
interface ApplyContext extends CommandContext {
  warn(text: string): void; // aviso pt-BR na barra — só se o comando for aplicado
}
```

- `runCommand` = `produceWithPatches` do Immer: documento novo + patches (refazer) + inversos
  (desfazer). **A história guarda patches, não cópias**: uma entrada custa o tamanho da mudança.
- Regras de um comando: puro e determinístico (ULID e relógio injetados — testes reprodutíveis);
  recusa com `CommandError` (mensagem pt-BR → barra de mensagens; nada aplicado); não toca seção não
  carregada (`requireLoaded` olha `doc.slides` e o lugar no documento ORIGINAL — nunca varre o
  rascunho); sem efeito = sem patch = sem entrada na história; devolve a seleção; listas (de seção e
  de objetos) são TROCADAS por inteiro (`sec.slides = …`, 1 patch) — `splice` num array do rascunho
  gera um patch por índice deslocado; objetos SÓ pelas operações do slide visto (§4.6); efeito
  colateral que o usuário precisa saber (a tela de Pausa saiu, um link ficou quebrado) vai por
  `ctx.warn` — a interface não precisa adivinhar.
- **Store** (zustand): `dispatch(cmd, args, { coalesceKey })`, `undo`, `redo`, `select`, `hydrate`,
  `saveSnapshot`/`markSaved`, `registerFlush`/`flushPending`, `isDirty`, `openModal`. Cada entrada
  guarda a seleção antes/depois (Ctrl+Z desfaz a seleção, como o PowerPoint). Limite de 500 entradas;
  as descartadas viram o PISO (`History.floorId`): desfazer tudo depois do limite não volta ao
  documento aberto, e o `topId` diz isso — senão um projeto nunca gravado ficaria "limpo" com
  mudanças aplicadas. Desfazer/refazer que cai EXATAMENTE no ponto gravado devolve o documento
  gravado (mesmas referências: `changedSince` vazio, miniaturas e índices não refeitos — o
  `applyPatches` do Immer copia os valores).
- **Coalescência**: mesma `coalesceKey` em até 1 s vira uma entrada (digitar nas Anotações/no painel
  Formatar, setas movendo um objeto). Coalescer depois de gravar dá ID novo ao topo (o documento volta a
  ficar "sujo").
- **Arrastar não coalesce**: durante o gesto o palco mostra a PRÉVIA (`ObjectHandle.setVisual` do
  render, com `suspendRerender` — §5.7) e só no fim despacha UM comando (`transformObjects`). API de
  transação (`begin/preview/commit/cancel`) para gestos e diálogos longos: E01.
- Catálogo atual: `newSlide` (herda fundo, `bgm` explícito, `tapAnywhere` e `kind` do slide de
  referência — §11.3), `duplicateSlides`, `deleteSlides` (redirecionamento SÓ para slides que algum
  save pode conhecer — `unsaved` = criados nesta sessão; `references: keep | retarget` sem laço para
  o próprio slide; aviso quando a tela de Pausa sai), `moveSlides` (inclusive entre capítulos; início
  e Pausa não saem do capítulo), `setSlidesHidden`, `setSlideNotes`, `transformObjects`,
  `deleteObjects` (leva animações/gatilhos/escolhas/zona junto), `reorderObjects`, `renameObject`,
  `setObjectsHidden`, `setObjectsLocked`, `duplicateObjects` (cópia sem `identity`), `setTextBody`
  (marca `raster.stale`; `h` medido pela interface no autoajuste). Cada tarefa acrescenta os seus num
  arquivo próprio `doc/commands/<área>.ts` (PLANO_F4) e quem usa importa DIRETO desse arquivo (não
  há barril compartilhado).

### 4.3 Seleção, foco e área de transferência

- `Selection { slide, slides[], objects[] }` FORA do documento; normalizada depois de cada mudança
  (some o que não existe — no slide VISTO; slide apagado → o vizinho que ficou no lugar).
- **Foco** (`view.focus`: `slides` | `canvas`) decide o que Ctrl+D/Delete/Enter fazem, como no
  PowerPoint (`UiCommand.keyWhen`, §4.4).
- **Área de transferência** (E06): copiar gera um "pacote" (objetos ou slides + as `AssetEntry` que
  eles usam + o nome do projeto); grava no clipboard do sistema como `text/plain` (JSON) e o tipo
  personalizado `web application/x-novelo+json` (Chromium); colar = IDs novos (`duplicateObjects`/
  `duplicateSlide`), referências internas acompanham, assets de outro projeto são copiados para
  `assets/` (mesmo hash = mesmo arquivo). Colar/duplicar OBJETO tira a `identity` (cópia independente);
  recortar+colar (mover) a mantém (`keepIdentity`). Colar imagem/texto de fora vira objeto novo (E08). SLIDES da camada
  de VN (F5, V08): recortar + colar no mesmo projeto = ARRASTAR para depois do slide ativo (pelo cru: layout, herança e
  IDs ficam); copiar + colar = cópia congelada — §12.2.

### 4.4 Interface sobre o store: comandos, controles, menus e abas como dados

- Componentes só LEEM o store (seletores do zustand que devolvem valores estáveis) e só MUDAM o
  documento por `dispatch`. Estado de visão também mora no store (§4.8), nunca na história.
- **`UiCommand`** (`src/commands-ui/registry.ts`): `{ id, label, tip, icon, keys, keysByProfile,
global, scope, keyWhen, enabled, checked, run, pending }` — a faixa, os menus de contexto, os atalhos e
  a pesquisa usam a MESMA definição; o registro indexa as teclas POR PERFIL de teclado (`setProfile`,
  `keysOf` — a dica mostra o atalho do perfil em uso).
  - `scope` (`preview > modal > textEdit > canvas > slides > app`) decide quem vence um atalho repetido
    (Esc da prévia vence "limpar seleção") — independente da ordem de registro/nome de arquivo.
  - `keyWhen(env, tecla)` roteia a TECLA por foco sem desabilitar o BOTÃO ("Excluir Slide" fica
    habilitado com o foco no palco; a tecla Delete ali é do objeto).
  - `run` sempre passa por `flushPending` (§4.7).
- Cada tarefa entrega os seus `UiCommand`s em `commands-ui/<área>.commands.ts` (recolhido por
  `import.meta.glob`); `PLANNED_COMMANDS` (em `builtin.ts`) reserva os do v1 e o real SUBSTITUI o
  planejado de mesmo ID. Já distribuídos: `thumbnails.commands.ts` (E04: slides e navegação),
  `canvas.commands.ts` (E05: objetos, Esc), `arrange.commands.ts` (E06: Organizar).
- **Controles ricos** (`src/ribbon/controls.ts`): `PLANNED_CONTROLS` reserva os do v1; a tarefa entrega
  o real em `src/<área>/<nome>.ribbon.tsx` exportando `RIBBON_CONTROLS` (`{ id, label, kind:
combo|gallery|split|menu|spin|check|custom, component }`).
- **Menus de contexto** (`src/app/menus/contrib.ts`): itens = `{ menu, command, group, order }` em
  `src/<área>/<nome>.menu.ts` exportando `MENU_ITEMS` (recolhidos); o E03 desenha os menus.
- **Abas contextuais**: `RibbonTabDef.contextual.when(env)` (Formato da Forma com forma/grupo/área
  selecionada, Formato da Imagem com imagem, Reprodução com áudio).
- Painéis de tarefas: `panes/<nome>/pane.tsx` exporta `PANE` (recolhido do mesmo jeito).
- **Janelas e sobreposições** (`src/<área>/<nome>.overlay.tsx` exportando `OVERLAYS`, montadas pelo
  App — `app/extensions.tsx`): Localizar/Substituir, Link e Configurações de Ação, Salvar como, prévia
  F5, QR. Enquanto é MODAL, a janela chama `store.openModal(id)` (devolve o "fechar") e os atalhos do
  documento param sozinhos (`view.modals` → `handleShortcut`): Ctrl+D/Delete com o foco num elemento
  não interativo da janela não agem no slide escondido (teste).
- **Abas da área inferior** (`src/<área>/<nome>.bottom.tsx` exportando `BOTTOM_PANES`): ao lado das
  Anotações — a aba Fala (Fala v0, E15).
- **Páginas do Arquivo** (F7, W15 — `src/<área>/<nome>.backstage.tsx` exportando `BACKSTAGE_PAGES`
  `{ id, label, order, needsDoc?, component }`, recolhidas por `app/backstage/pages.ts`; ID repetido = erro): entram no
  bloco de baixo da coluna, antes de Opções. Hoje: **Contas de publicação** (`deploy/accounts.backstage.tsx`).
- Um controle rico que MOSTRA comandos (o botão dividido "Publicar ▾") declara `commands` no `RibbonControlDef`: a
  Pesquisar comandos diz que eles moram onde o controle mora e não lista o controle como um 2º "Publicar" (W15).
- Resultado: **nenhuma tarefa edita `tabs.ts`, `builtin.ts`, `Ribbon.tsx`, `App.tsx`, `Shell.tsx`,
  `shortcuts.ts` ou o registro central** para entregar botão, controle, item de menu, painel, janela ou
  aba; item NOVO na faixa = pedido ao E03.
- Fluent UI v9 (não tem Ribbon: faixa feita à mão com `TabList` + botões + `Popover` dos grupos
  recolhidos). Tema com a cor do PowerPoint (#C43E1C). Atenção: o tamanho do `FluentProvider` vai por
  `style` — o Fluent copia o `className` do provedor para os nós dos portais (dicas, menus); com
  `height: 100%` eles cobriam a janela de branco (achado na fumaça do Edge).

### 4.5 Pastas e dependências internas

| Pasta | Ambiente | Pode importar |
|---|---|---|
| `src/doc/` | PURO (sem DOM, sem React, sem Node) | `@vnbobo/format`, `immer`, `zustand/vanilla` |
| `src/io/` | navegador | `doc/`, `@vnbobo/format`, `@vnbobo/render` (tipos/fontes), `dexie` |
| `src/canvas/`, `src/thumbnails/` | navegador (DOM) | `doc/`, `io/`, `@vnbobo/render`, `@vnbobo/format`; `pick.ts`/`virtual.ts`/`fit.ts` são puros |
| `src/app/`, `ribbon/`, `panes/`, `status/`, `text/`… | React | tudo acima |
| `dev/` | Node (plugin do Vite) | `@vnbobo/assets`, `@vnbobo/fonts/node`, `node:*` |
| `e2e/` | Node (playwright-core + Edge) | `vite`, `playwright-core` (sempre via `e2e/support.ts`) |

`tsconfig.src.json` checa `src/` sem tipos do Node. Nada do navegador importa `sharp`, `@vnbobo/importer`
ou `@vnbobo/assets` (ARQUITETURA §2).

### 4.6 Slide visto (`src/doc/slide-view.ts`) — preparo da F5

Na F5 (FORMATO §5.3) slides vinculados herdam objetos da base COMPARTILHANDO os IDs. Para isso não
virar uma reescrita, desde a F4:

- `viewSlide(doc, id)` é o slide como o editor o MOSTRA/SELECIONA (F4: o próprio slide; F5:
  `resolveSlide` memoizado pelas referências cru + bases — continua estável para os seletores).
  Palco, miniaturas, Painel de Seleção, abas contextuais e `normalizeSelection` já usam.
- **Comandos acham, editam e removem objetos SÓ por OPERAÇÕES** (revisão 2, §17 — um rascunho
  mutável do objeto inteiro não deixaria a F5 mandar a escrita para `overrides`, que é PARCIAL):
  - leitura: `readObject(doc|rascunho, slide, id)` (CONGELADO: escrita aninhada como
    `o.fill.color = …` lança erro em vez de mudar a base em silêncio), `requireObject`,
    `placeOfObject` (pai, posição, grupos acima), `childrenOf(slide, pai)`;
  - escrita: `patchObject(rascunho, slide, id, { chave: valorInteiro }, tipo?)` troca só chaves de
    TOPO (`undefined` = tirar) — na F5 a mesma chamada vai para o `overrides` do dependente quando
    a chave é `overridable` (as 10 de `ObjectOverride`) ou para a base/Desvincular conforme o alcance;
  - listas: `insertObjects`, `insertObjectsAfter` (cópias do Ctrl+D), `reorderObjectsIn` (os mesmos
    IDs em outra ordem), `removeObjectsIn` — sempre trocando a lista INTEIRA (1 patch; antes,
    "Trazer para a frente" num slide de 50 objetos gerava 50 patches).
  - lugar pelo índice memoizado do slide ORIGINAL (`WeakMap` por slide congelado): só o caminho do
    objeto é visitado no rascunho (antes, cada `editableObject` varria os proxies do Immer de todos
    os slides — 50 objetos no SUB custavam 28–61 ms; agora 1.500 slides × 50 objetos, ver §6).
- `overridable(chave)`: o painel Formatar pergunta o alcance (chave sobrescrevível) ou exige
  Desvincular (preenchimento, contorno, ações…) — na F4 tudo é "da base".
- `dependentsOf(doc, id)` (F4: vazio): excluir/mudar a base olha os dependentes (miniaturas,
  `removed`/`overrides` órfãos).
- Regra (PLANO_F4 §1.10) com TESTE DE CONTRATO (`test/doc-contract.test.ts`): nenhum comando faz
  `splice`, atribui `.objects`/`.children` ou usa a API antiga; fora de `src/doc/` ninguém escreve
  em `.objects`/`.children`; leitura devolvida congelada (escrita aninhada lança `TypeError`).

### 4.7 Protocolos do store (abertura, edição pendente, gravação)

1. **Abertura com época.** `openProjectInto` começa com `beginOpen()` (nova época JÁ); `hydrate`,
   `setLoading`, mensagens e a integridade só entram se a época ainda for a atual e o `signal` não foi
   abortado; o App aborta a abertura anterior. Assim, abrir outro projeto (ou reabrir o mesmo, ou a
   cópia com os mesmos IDs) enquanto o SUB ainda carrega (~5 s) nunca mistura seções — antes, a
   seção atrasada do projeto ANTIGO entrava no documento E no "gravado" do novo (teste de corrida em
   `io-open.test.ts`). A fonte de imagens troca junto com o documento (`beforeOpen`): falha ao ler o
   `project.json` novo não mexe no projeto aberto.
2. **Edição pendente.** Todo campo que guarda texto digitado fora do documento (Anotações, Tiptap do
   E09, caixas do Formatar do E08, Painel de Fala da F5) registra `registerFlush(fn)` e despacha com
   coalescência após ~500 ms sem digitar + no `flush`. O store chama `flushPending()` antes de
   desfazer/refazer, trocar de slide, rodar qualquer `UiCommand` (botão ou atalho), `saveSnapshot`,
   abrir outro projeto, prévia e no `beforeunload`. Despachar a cada tecla re-renderizaria o slide
   (14–35 ms) a cada caractere — por isso o atraso.
3. **Gravação por instantâneo.** `saveSnapshot()` descarrega o pendente e devolve `{ doc, saved,
historyId, epoch }`; a gravação (assíncrona: `createWritable` por arquivo, ~77 ms só para serializar
   a maior seção do SUB) escreve `changedSince(saved, doc)` e então chama `markSaved(snapshot)`: o
   gravado passa a ser o INSTANTÂNEO (mais as seções hidratadas durante a gravação), não o documento
   atual — o que foi editado no meio continua sujo (antes, sumia do próximo `changedSince`). Uma fila
   única de gravação (E02) impede duas gravações concorrentes; instantâneo de outra época é ignorado.
   `changedSince` devolve também `removed` (arquivos de seção que saíram: seção excluída/movida ou
   arquivo renomeado) — a gravação apaga DEPOIS do `project.json` novo. Referência diferente com
   conteúdo igual conta como mudada: o E02 compara por VALOR antes de escrever um arquivo ou uma
   operação de `patches/editor.json`.
4. **Trocar de projeto com alteração não gravada**: o gancho fica no store (`beforeSwitch`, E02), não
   no `App.open` (arquivo do E03): a pergunta "Salvar alterações?" é do E02.

### 4.8 Estado de visão (`ViewState`)

Declarado de uma vez para o v1 (cada tarefa não precisa pedir campo ao E01): aba (inclusive as
contextuais), faixa recolhida, KeyTips, modo (Normal/Classificação), zoom, painel de tarefas
(`selection | format | animation | actions | variables | music | find | verify | inspector`),
Anotações, foco, seções recolhidas, guia Desenvolvedor, Mostrar Objetos Ocultos, Guias, Réguas,
ferramenta do palco (`tool`), objeto em Cortar (`cropping`), objeto com texto em edição
(`editingText`), prévia aberta (`preview`), janelas modais abertas (`modals`, por `openModal`),
perfil de teclado (`keyboardProfile`). O resto vai em `view.ext[<área>]` (com acessor tipado no
arquivo da tarefa) via `setViewExt` — ex. a aba ativa da área inferior (`ext.bottom`).

## 5. Palco: render + camada de edição

1. **Montagem** (`canvas/host.ts`): `renderSlide(camada, slide, { mode: 'editor' })` — o MESMO
   renderizador do player. "Buffer duplo": o slide novo é montado transparente, espera `ready()`
   (imagens e fontes, até 1,5 s) e então substitui o antigo (sem piscar preto); um pedido mais novo
   cancela o anterior. Esconder por `opacity`, nunca `visibility` (um filho `visible` furaria o pai).
2. **Escala**: camada 960 × 540 com `transform: scale(z)`; zoom "Ajustar" = `fitScale` com 24 px de margem.
3. **Camada de edição**: SVG por cima da página, `viewBox` = palco em pt (traço sem escala), montada das
   CAMADAS registradas (§5.7). Conversões tela ↔ palco ↔ referencial do pai pelas matrizes do formato
   (`objectMatrix`, `worldMatrix`, `invert` — FORMATO §2.2): um filho de grupo girado anda na direção
   do mouse.
4. **Seleção por clique** (ferramenta `select`, `canvas/pick.ts`, puro): NÃO é o `hitTest` do jogo (ele
   procura interação e devolve null sem ela). Área = caixa transformada (com tolerância de 2 pt); o
   refinamento pela geometria pintada (formas sem preenchimento, imagens recortadas) é E05, de
   preferência com um `paintedAt(x, y)` do render (pedido §15).
5. **Edição = re-render do slide** depois do comando (14–35 ms para o maior slide do SUB, medido pelo
   T08). Durante arrastos: `setVisual` nos handles (translação/rotação/escala, só transform) com o
   re-render suspenso e um comando no fim. Se a re-montagem pesar no futuro: `updateObject` incremental
   no render (pedido).
6. **Objetos ocultos**: invisíveis como no jogo; "Mostrar Objetos Ocultos" (só editor) os desenha
   esmaecidos sem mudar o dado (E05).
7. **Pontos de extensão** (`canvas/api.ts`) — várias tarefas desenham e tratam o mouse no palco sem
   editar arquivos do E05:
   - **Camadas** `canvas/layers/<área>.tsx` exportando `LAYER { id, order, kind: 'svg'|'html',
component }`: `svg` dentro do SVG (pt, traço sem escala — seleção/alças do E05, guias do E06,
     tracejado das áreas de toque do E11, trajetórias do E10); `html` numa `div` do tamanho do palco já
     escalada (o editor de texto no lugar do E09).
   - **Ferramentas** `canvas/tools/<área>.ts` exportando `TOOL { id, cursor, onPointerDown/Move/Up }`;
     a ativa é `view.tool` (`select` do E05; `insert:*`/`draw` do E08; `crop` do E05).
   - **API** (`useCanvas()` e o 2º argumento das ferramentas): `view()` (o `SlideView` montado: handles
     do render para a prévia de arrasto e para o Painel de Animação tocar a timeline),
     `suspendRerender()` (gesto/edição de texto não remontam o slide a cada comando),
     `screenToSlide()`. Cada arquivo de camada/ferramenta tem o dono do NOME (PLANO_F4 §3).

## 6. Desempenho (medido; metas para as tarefas)

| Medida | Resultado | Meta para fechar a F4 |
|---|---|---|
| Abrir o SUB (2.473 slides, 19 seções, ~44 MB JSON) com validação e integridade — Node | **0,87–1,22 s** (project 21 ms, seções 0,69–1,08 s, integridade 71–110 ms) | — |
| Abrir o SUB no Edge, `?chapter=ep3` — **build de produção** (mediana de 3; carga 20–39 %) | **1º slide no palco em 1,67 s** (1,33–1,84); tudo carregado e verificado em 3,8 s (2,8–5,3) | 1º slide < 2 s; tudo < 6 s |
| … o mesmo no servidor de DESENVOLVIMENTO (só referência) | 3,6 s / 7,2 s (1ª partida a frio: 7,7 s e 14 erros 504 "Outdated Optimize Dep" do Vite) | — (dev não mede metas) |
| Ctrl+D no SUB inteiro (comando) / desfazer — Node | **5–12,6 ms / 0,1–4,9 ms** (desfazer que volta ao ponto gravado reaproveita o documento gravado) | p95 < 50 ms / < 50 ms |
| Ctrl+D no Edge, medido DENTRO da página (`keydown` → store / palco / miniatura), produção | **13 / 41 / 50 ms** (dev: 11 / 157 / 165) | palco < 150 ms; miniatura < 200 ms |
| Trocar de slide (PageDown) no Edge, dentro da página (→ palco), produção | **23 ms** (dev: 130) | < 150 ms |
| Transformar os 50 objetos de topo do slide `ep1.s1085` do SUB (Node) | **1,8 ms**, "Trazer para a frente"/Duplicar = 1 patch (antes da revisão 2: 28–61 ms e 50 patches) | comando comum ≤ 50 ms |
| 1.000 slides selecionados no SUB (Node): Ocultar / Excluir / Duplicar | **11–34 / 20–31 / 710–803 ms** (antes da revisão 1: 1.351 / 1.253 / 748); desfazer 0–5 / 0–770 / 0–11 ms (0 quando volta ao ponto gravado) | ocultar/excluir < 100 ms; duplicar/desfazer exclusão < 2 s (copiam e congelam 1.000 slides inteiros) |
| Excluir 1 slide com links redirecionados (SUB) | **6–7 ms** com o índice de referências pronto; o 1º índice custa 250–650 ms | E01: aquecer o índice em fatias ociosas depois de abrir; 1ª exclusão < 100 ms |
| Miniaturas montadas com 2.473 slides | **13** (virtualização; fila de 12 ms por quadro) | ≤ 30; rolar o SUB inteiro com p95 de quadro ≤ 50 ms |
| Imagens do palco/miniaturas | variantes do pipeline (`variantOnDemand`, cache em `local/.cache/editor/assets`): nada de PNG 2.500² decodificado numa miniatura | memória < 1,5 GB com o SUB aberto; miniatura recebe variante REDUZIDA pela largura (E04 + rota `?w=` do servidor, E02) |

**Medido no fim da F4 (E14, W7, 16/10/2026)** — `e2e/E14-perf.ts` no BUILD DE PRODUÇÃO, SUB inteiro numa cópia, Edge em
primeiro plano (`FOREGROUND_ARGS`), mediana de 3; 1ª coluna = rodada do E14 (carga 32–64 %), 2ª = rodada da correção
final (carga 14–37 %). Todas as metas cumpridas.

| Medida | E14 | Correção final | Meta |
|---|---|---|---|
| 1º slide no palco / tudo carregado | 1,02 s / 1,81 s | 1,04 s / 1,79 s | < 2 s / < 6 s |
| Miniaturas montadas / rolar a faixa do SUB inteira (p95 de quadro) | 13 / 33,3 ms | — / 33,2 ms | ≤ 30 / ≤ 50 ms |
| Ctrl+D dentro da página (store / palco / miniatura) | 8,2 / 24,5 / 32,7 ms | 13,4 / 28 / 33,6 ms | palco < 150; miniatura < 200 ms |
| Ctrl+Z | 1,7 ms | — | < 50 ms |
| PageDown (p95, 10 seguidos no ep3, com imagens) | 84,5 ms | 109,6 ms | < 150 ms |
| Excluir 1 slide (índice aquecido) | 6,1 ms | — | < 100 ms |
| Memória (Edge inteiro, conjunto de trabalho) / heap JS | 1,32 GB / 52 MB | 1,31 GB | < 1,5 GB |
| Verificar Jogo no SUB (Worker) | 984 ms (motor 600–650 ms, 0 tarefas longas) | 745 ms | < 3 s (E13) |
| Salvar o SUB | 149 ms (118–149) | 182 ms | < 300 ms (E02) |
| Nova Fala (p95: documento / palco / miniatura), jogo do zero | 1,1–1,3 / 11,1–13,2 / 27,2–29 ms | — | comando ≤ 50 ms |
| Arrastar no slide de 173 objetos com as guias inteligentes (p95) | 16,8 ms | — | ≤ 50 ms |
| Faixa a 1280 × 650 e 1366 × 768 com TODOS os controles reais (inclusive as abas contextuais) | nenhuma aba rola | nenhuma aba rola | sem rolar |
| Ctrl+B com o texto EM EDIÇÃO (perfil português) → no disco | — (não salvava: achado do verificador) | 114–117 ms (jogo do zero), 195–214 ms (ep3) | < 300 ms |

**Como medir (vale para todos os critérios de desempenho):** no **BUILD DE PRODUÇÃO**
(`startEditor({ build: true })`: `vite build` numa pasta temporária + `vite preview` com o mesmo
servidor de projetos — o servidor de desenvolvimento tem React dev, StrictMode e transformação sob
demanda e mede 3–5× pior; ele fica só para cenários FUNCIONAIS), dentro da página
(`performance.now()` no `keydown` → store → palco/miniatura, `e2e/support.ts` `measureInPage`; Long
Tasks/Event Timing para rolagem e digitação), **p95** dos eventos e **mediana de 3 execuções**,
registrando a carga da máquina (outros agentes rodando em paralelo pioram até 3×). Dados reais sempre
numa CÓPIA (`copyLocalProject`). Medir do Playwright soma a ida e volta do protocolo. Metas valem para
máquina ociosa; o portão de testes usa limites folgados. O lançador do amigo também serve o BUILD,
nunca o Vite de desenvolvimento (partida a frio com otimização de dependências).

Técnicas: documento normalizado + Immer (patch ~ tamanho da mudança; congelamento ~140 ms espalhado na
hidratação); listas de seção e de objetos trocadas por inteiro; lugares de slide e de objeto lidos do
documento original (memoizados por referência); índice de referências memoizado por slide (o 1º do
SUB custa ~200 ms, 75 % no clone JSON do `forEachReference` — pedido de um visitante só de leitura
ao formato, §15); miniaturas virtualizadas, montadas pela fila com orçamento por quadro
e refeitas só quando o slide visto muda; gravação só das seções mudadas; Verificar e busca num Worker
(F6) com o mesmo `@vnbobo/verify`.

## 7. Texto rico (Tiptap ↔ `TextBody`, tarefa E09)

O PowerPoint guarda texto em parágrafos → trechos com estilo efetivo; o formato também
(FORMATO §6.2). O editor NÃO pode perder trechos nem propriedades que ele não mostra (contorno, sombra,
brilho, preenchimento de texto, realce, `baseline`, `caps`, `spacing`, `kern`, `lang`, `fontEa`…).
Números dos jogos importados que o mapeamento precisa aguentar: 3.372 corpos com `autofit: 'shape'`
(SUB 1.247, Salve 1.855, JANTAR 270), 68 efeitos com alvo por parágrafo/caractere (SUB), 2.084
typewriters (`iterate`), 13.012 parágrafos vazios com `endStyle` (SUB 10.171).

| `TextBody` | ProseMirror/Tiptap |
|---|---|
| `TextBody` (insets, anchor, wrap, autofit, vert, rot, columns, role, scene3d…) | atributos do nó `doc` (só leitura no editor de texto; editados no painel Formatar › Caixa de Texto) |
| `Paragraph` (align, level, margens, espaçamentos, bullet, rtl, tabSize, tabs, **endStyle**) | nó `nvParagraph` com TODOS esses atributos guardados INTEIROS (padrões omitidos como no import) |
| `Run` (texto + `RunStyle` + `link`) | texto com UMA marca `nvRun` com UM atributo `style` = o `RunStyle` + `link` INTEIROS (nunca campo a campo: campos futuros do `RunStyle` não podem cair) |
| `Run.field` | nó INLINE ATÔMICO `nvField` (não dá para digitar dentro do campo) |
| `\n` (`a:br`) | nó `hardBreak` (Shift+Enter, como no PowerPoint) |
| `\t` | caractere de tabulação no texto (Tab digita `\t`) |
| parágrafo vazio | `nvParagraph` sem conteúdo; o `endStyle` é ATRIBUTO do parágrafo e um plugin aplica as `storedMarks` ao entrar nele |

Regras (todas com teste no E09):

1. **Extensões**: do StarterKit só `doc`, `text` e `hardBreak` — **SEM o `history`** do ProseMirror
   (revisão 2: duas pilhas de desfazer brigam — o Ctrl+Z desfaria no ProseMirror e despacharia um
   `setTextBody` novo, e o Ctrl+Z global "refaria" a digitação; desfazer pela barra de Acesso Rápido
   deixaria o Tiptap com um texto que o próximo flush regravaria); desligar `bold`, `italic`, `code`,
   `codeBlock`, `blockquote`, `heading`, listas, `strike` (o Ctrl+B do Tiptap criaria uma marca `bold`
   paralela, fora do `nvRun`); NÃO usar `TextStyle`/`TextAlign` (instalados, mas criam marcas e
   atributos paralelos). Negrito/alinhar são comandos próprios que mudam o `style`/o parágrafo.
2. **Atalhos**: tirar `Mod-Enter` do `HardBreak` (Ctrl+Enter é a Nova Fala; quebra = Shift+Enter),
   nada de `Mod-e` = código; negrito/itálico/sublinhado/alinhar pelo PERFIL de teclado (§3.6 — no
   português Ctrl+N/I/S), Ctrl+Shift+>/<, Ctrl+Espaço ligados aos comandos do E09 (escopo `textEdit`
   com `keyWhen` em `view.editingText`). **Ctrl+Z/Ctrl+Y durante a edição** = `flushPending` +
   `store.undo/redo` e o Tiptap RECARREGA o conteúdo do `TextBody` resultante (preservando a seleção
   quando o texto continua lá) — uma pilha só. Alternativa equivalente (escolha do E09, com teste): a
   transação do E01 aberta ao entrar na edição e com commit ao sair (1 entrada por edição).
3. **Colar**: `transformPasted`/`handlePaste` convertem para texto puro com o estilo do cursor (um
   trecho sem `font`/`size`/`color` violaria o `RunStyle` obrigatório).
4. **Sem perda**: ida e volta = identidade a menos da fusão de trechos ADJACENTES com estilo idêntico
   (`normalizeRuns`; renderização, typewriter — que conta grafemas, não trechos — não mudam). Teste de
   propriedade sobre TODOS os corpos de texto dos 3 jogos importados (`skipIf` sem `local/`, contando
   os corpos e cobrindo os casos acima) + casos sintéticos.
5. **Autoajuste `shape`** ("Redimensionar forma para ajustar o texto"): a INTERFACE mede a altura com
   o texto novo ANTES do despacho e manda `setTextBody({ …, h })` — o MESMO comando grava texto e
   altura (`src/doc` é puro e não mede texto; o render não tem API de medida e mantém a altura
   gravada, então sem isso o balão fica menor que o texto). Pedido ao T08:
   `measureTextHeight(body, w, ctx)` com a MESMA pilha de fontes do render; até lá o E09 mede com a
   camada `html` do palco (mesmo CSS do render).
5b. **"Reduzir o texto quando houver excesso"** (`autofit: 'normal'`, Formatar › Caixa de Texto):
   `fontScale`/`lineSpaceReduction` MEDIDOS do mesmo jeito e gravados no mesmo `setTextBody` (o render
   usa o `fontScale` gravado; sem recalcular, o texto transborda). Vira o PADRÃO da caixa de fala do
   modelo "Novela visual" e da Fala v0 — a dor "fala longa → diminuir a fonte na mão" (JANTAR: 24 → 20
   → 14 pt). 0 corpos `normal` nos importados: só afeta conteúdo novo.
6. **Alvos por parágrafo/caractere** (`target.paragraphs`/`chars` dos efeitos): remapear pelo `Mapping`
   do ProseMirror no mesmo comando; quando não der (parágrafo apagado), limitar ao intervalo que
   sobrou e avisar.
7. Botões (Negrito, cor, tamanho, fonte, alinhar) mudam só os atributos tocados do `style`/parágrafo.
8. **Edição NO LUGAR**: camada `html` do palco (§5.7), na caixa de texto da forma (mesma transformação),
   com o CSS do render (pilha de fontes `cssFontStack`, px = pt); o texto renderizado daquele objeto
   fica com `opacity: 0` enquanto edita e o re-render do slide fica suspenso. Igualdade de quebra de
   linha não é exigida (DECISOES #19), mas tamanho/fonte/cor têm que bater.
9. **Despacho**: protocolo de edição pendente (§4.7): `setTextBody` com coalescência `text:<id>` após
   ~500 ms sem digitar, no `flushPending` e ao sair (Esc, clique fora). Sem mudança = sem comando.
   `raster` vira `stale` (FORMATO §6).
10. Link de trecho (`Run.link`): selecionar texto → Ctrl+K (Link) ou Configurações de Ação editam o
    `link` do trecho.
11. **Ressincronizar**: o editor de texto ASSINA o objeto no store e recarrega quando a referência
    muda SEM ter sido um flush dele (desfazer, Substituir do E04, Pincel de Formatação, Falante da
    Fala v0) — como as Anotações já fazem. Teste: editar, Substituir em todos os slides, o texto em
    edição mostra a troca.
12. **Listas** (W18, avancado-07; `ParagraphChange.listIndent`/`listHang`, `doc/commands/text.ts`): ligar
    Marcadores/Numeração num parágrafo SEM recuo próprio grava o recuo deslocado padrão (`DEFAULT_LIST_HANG_PT` =
    `LIST_HANG_PT` = 27 pt: `marginLeft` 27, `indent` −27 — o marcador na margem, a linha quebrada alinhada com o
    texto, como no PowerPoint); desligar tira o recuo PADRÃO (o próprio/importado fica). **Aumentar/Diminuir Nível
    da Lista** (`text.listIndent`/`text.listOutdent`, Alt+Shift+→/←, faixa Parágrafo, Pesquisa "recuo"/"nível"):
    `level` 0..8, a margem anda `LIST_LEVEL_PT` (31,5 pt) por nível com o recuo deslocado; recuo importado: a margem
    anda um passo e o recuo da 1ª linha fica. **Tab/Shift+Tab** no COMEÇO de um item com marcador = nível (no meio,
    tabulação); Home/Shift+Home vão ao começo do TEXTO (nunca para dentro do número — avancado-03). O marcador do F2
    (`.nv-ebu`) e o do render (`.nv-bu`) zeram o `text-indent` herdado (o glifo na margem — correção final e
    fechamento da W18); até o fechamento o padrão ficou 0 (o render desenhava o número 27 pt fora da caixa).

## 8. Persistência

### 8.1 Fontes de projeto (`src/io/source.ts`)

`ProjectSource { kind, label, key, readJson(path), imageUrl(ref, displayPt), mediaUrl(asset),
fontCssUrl(), writer }` com três implementações:

| Fonte | Quando | Imagens | Gravação |
|---|---|---|---|
| `dev` (servidor local) | desenvolvimento, lançador e "com servidor": `local/projects/<id>` e fixtures | variante do pipeline (`variantOnDemand`, operações de cor assadas, tamanho do palco; `?w=` reduzida para miniaturas — E02/E04); falha → original | E02 (rota PUT com `isTrustedWrite`, validação e estado do projeto §8.4) |
| `directory` (File System Access, Edge/Chrome) | Abrir pasta… / Recentes (handle guardado no IndexedDB). Aceita um `FileSystemDirectoryHandle` INJETADO (OPFS nos testes; o seletor nativo não é automatizável) | `URL.createObjectURL` do arquivo; operações de cor assadas no navegador (canvas + função pura do `@vnbobo/assets` — pedido §15); miniaturas reduzidas com `createImageBitmap` | `.tmp` + `move()` por arquivo (§8.3) |
| `memory` | testes, exemplos, projeto novo antes da 1ª gravação | URL fornecida | no próprio mapa |

### 8.2 Abrir

`openProjectInto(store, source, { focusSlide | focusChapter, signal, beforeOpen })`: `beginOpen` (época)
→ `project.json` (validado) → documento vazio aberto (a interface já aparece) → seções em segundo plano
(a do slide pedido primeiro, depois a do `start`, depois o resto; 3 leituras simultâneas; cada uma
validada) → `checkProjectIntegrity` no fim. Erros viram mensagens; uma seção ruim não impede as outras;
abertura cancelada (outra começou, `signal` abortado) não toca mais no store. URL:
`?project=local/subteste&chapter=ep3` (ou `&slide=<id>`).

**Hidratação tolerante (E02):** arquivo de seção que não bate com o `project.json` (gravação
interrompida, edição externa) abre assim mesmo — o `project.json` manda na ORDEM; slides do arquivo que
faltam nele entram numa seção "Recuperados" (o projeto fica sujo e a barra avisa); IDs do
`project.json` sem slide no arquivo saem da lista com aviso. Seção ilegível ganha "Tentar de novo" (na
faixa de miniaturas) em vez do "Tente de novo em instantes" eterno. Manifesto de gravação pendente
(§8.3) oferece recuperar pelo diário antes de tudo.

### 8.3 Salvar (E02)

1. `saveSnapshot()` (descarrega o pendente, §4.7) → conjunto = `changedSince(snapshot.saved,
snapshot.doc)` (seções cujo arquivo derivado mudou + `project.json` se mudou + `removed`) + assets
   PENDENTES (§8.6). Fila ÚNICA de gravação.
2. Cada arquivo por `serializeDocument` (bytes canônicos: diffs limpos no git; reabrir = mesmo
   documento). Seção com referência diferente mas bytes IGUAIS ao lido não é regravada (comparação
   por valor — desfazer/refazer recria objetos).
3. Validar ANTES (`validateProject` + `validateSectionFile` + `checkProjectIntegrity` com
   **`danglingSeverity: 'warning'`**): só erros ESTRUTURAIS bloqueiam (IDs duplicados, seção × arquivo,
   ocultos dessincronizados, arquivo inválido). Link para slide/objeto inexistente que o usuário criou
   é AVISO (aparece no Verificar e na barra de status), nunca impede o Ctrl+S.
4. **Concorrência otimista**: a fonte guarda o hash de cada arquivo LIDO; antes de gravar, confere de
   novo — mudou fora (outro `vnbobo import`, outra aba, OneDrive, git) → pergunta ("Recarregar /
   Sobrescrever / Salvar como…"). `navigator.locks.request('novelo:' + uid)` + `BroadcastChannel`
   impedem a 2ª aba de editar o mesmo projeto (ela abre somente leitura com aviso).
5. **Atomicidade — commit em DUAS FASES, recuperável SÓ pelo disco** (revisão 2: o diário no
   IndexedDB pode ter sido despejado ou limpo; o manifesto não):
   1. todos os arquivos novos em `<nome>.tmp` (assets pendentes primeiro, depois seções, por último o
      `project.json.tmp`);
   2. `.novelo-save.json` com `state: "committed"`, a lista (`tmp → destino`, apagar) e o sha256 de
      cada `.tmp`;
   3. cada troca (`move()` do `.tmp` para o destino; sem `move`, cópia por `createWritable`, que é
      idempotente) e os apagados de `removed`;
   4. apaga o manifesto.
   Ao ABRIR: manifesto `committed` → termina as trocas que faltam (conferindo o sha256) e só então
   lê; manifesto sem `committed` ou `.tmp` soltos → apaga os `.tmp` (a gravação não chegou a
   valer; o diário, se existir, oferece o resto). Teste com falha INJETADA em CADA passo k = 0..n
   (wrapper de handle que lança na k-ésima operação), não em um só: reabrir dá o documento antigo
   inteiro ou o novo inteiro, nunca a mistura.
6. `markSaved(snapshot)`; o título perde o "•".

### 8.4 Projetos importados: estado "em migração" (E02 + pedido ao T11)

`vnbobo import` REGERA `chapters/` e `import/` (apaga e regrava — IMPORT_STATUS) e o importador continua
evoluindo durante F1–F3 em paralelo (DECISOES #19). Uma cópia não recebe as correções do importador e
duplica pastas grandes (subteste 620 MB, jantar 158 MB, salve 67 MB). Por isso o projeto importado tem
um ESTADO, em vez de perguntar "cópia / aqui":

- **Identidade × estado (revisão 2)**: `editor.json` = `{ "editedBy": "novelo-editor", "version": 1,
  "uid": "<ULID>", "state": "migrating" | "owned", "migratedAt"? }`, fora do formato, GRAVADO JÁ NA 1ª
  gravação (em `migrating` para importados, `owned` para projetos novos). Antes, a AUSÊNCIA do
  arquivo definia "em migração" e o `uid` morava nele — o 1º Ctrl+S de um importado encerraria a
  migração sem querer, e antes dele não havia `uid` (sem diário nem trava na janela mais exposta).
  Antes da 1ª gravação, a chave do diário e da trava é `source.key + project.id`; ao gravar o
  `editor.json`, o diário migra para o `uid`.
- **Em migração** (`state: "migrating"`, padrão de todo projeto com `import/report.json`): Salvar grava
  as seções (para reabrir igual) E grava cada edição de PROPRIEDADE de slide/objeto existente em
  `patches/editor.json` (`PatchFile`, alvo por ID estável, `set`/`remove` dos campos alterados, com
  `hash` do JSON convertido para avisar `patch.convertedChanged`) — o `vnbobo import` já reaplica
  `patches/*.json` (FORMATO §11.2), então a edição sobrevive ao reimport sem copiar nada. O E02
  compacta: mesma chave de alvo + caminho = só a última operação.
- **Mudança estrutural** (slide novo/excluído/movido, objeto novo/excluído, reordenar, agrupar) não
  cabe num patch estável: o editor pede **"Concluir migração"** ("o importador deixa de regravar este
  projeto; correções futuras do importador não chegam mais") → `editor.json` passa a `state: "owned"`
  (com `migratedAt`) e a partir daí o projeto é do editor. **Pedido ao T11**: `import` recusa
  sobrescrever pasta com `editor.json` em `owned` sem `--force` (em `migrating`, reimporta e o
  `patches/editor.json` é reaplicado).
- `uid` é a chave estável do diário, dos Recentes e da trava entre abas (§8.5) — não `dir:<nome>`, que
  colide entre pastas de mesmo nome e entre cópia e original.
- Pergunta ao Erick (PLANO_F4): **a partir de quando SUB, Salve e JANTAR deixam de ser reimportados?**
  (até lá ficam "em migração").
- **Projeto GERADO pelo roteiro (F8.03c, feita em 29/10/2026; ligada pelo plantão):** o projeto com a marca do
  gerador (`.vnbobo-roteiro.json`) fica "em migração" como um importado: o `vnbobo roteiro` grava o `editor.json` em
  `migrating`, regera as seções a cada geração e reaplica `patches/editor.json` (FORMATO §11.2) — as edições de
  PROPRIEDADE feitas no editor (o mesmo patch dos importados) sobrevivem; slide/objeto novo ou excluído não: a geração
  recusa sem gravar — `changed-outside` quando só a estrutura mudou, e `structure-changed` (a guarda de estrutura,
  ROTEIRO §11.3, 29/10/2026) quando houve também um ajuste: "Há slides ou objetos incluídos ou apagados aqui", com a
  lista ("incluído no editor: slide … em …", até 10) e o que fazer — a mesma inclusão/exclusão no roteiro e desfazer
  aqui, ou concluir a migração. A rota classifica pela constante `STRUCTURE_REFUSAL` do núcleo da CLI. Textos próprios ("o roteiro em texto é a fonte" —
  `src/screenplay/protocol.ts`): barra de status **"Gerado do roteiro · em migração"**, cartão do projeto ("gerado do
  roteiro, em migração" — `ProjectSummary.generated`) e Arquivo › Informações.
  - **Publicar com `patches/` próprios** (PE24, 29/10/2026, ROTEIRO §11.3): o Publicar herda a conferência da CLI
    (`checkPublishable` → a situação dos patches na marca); o motivo amigável (`dev/publish-route.ts`
    `friendlyBlocker`) diz que as correções próprias "entram quando o projeto for gerado de novo a partir do roteiro
    (Arquivo › Atualizar do roteiro)" — nunca "importado de novo"; o texto da CLI fica nos "Detalhes técnicos".
  - **Arquivo › Atualizar do roteiro** (página `screenplay.update` pelo ponto `*.backstage.tsx`, visível só em projeto
    gerado — `BackstagePageDef.when`; comando `file.screenplayUpdate` na Pesquisar comandos e no Acesso Rápido, que
    abre a página por `requestBackstagePage`): pede a pasta do roteiro (lembrada no CACHE do computador, nunca no
    projeto; uma pasta irmã com o mesmo ID é sugerida), salva o pendente, chama a rota do servidor
    `/__vnbobo/screenplay/update/<raiz>/<id>` (`dev/screenplay-route.ts`) e RECARREGA o projeto.
  - A rota usa o MESMO núcleo da CLI (`@vnbobo/cli/screenplay` → `generateFromScreenplay`, = `vnbobo roteiro <pasta>
    --dir <projeto>`, com `--vincular` se já era vinculado; nunca `--force`/`--integrar`): os bytes são os da CLI. Uma
    atualização por projeto/pasta no servidor + a trava `.roteiro.lock` da CLI → `busy` com quem está gerando. O
    compilador fica no SERVIDOR (0 bytes dele no navegador; a parte app do portátil continua ≤ 3 MB).
  - O editor já PRESERVA os campos da F8 (título desenhado, tema, opções do jogo, `sensitive`, `contentWarning`,
    `autoStop`…; a interface deles é da F9).

### 8.5 Autosave e recuperação (Dexie, E02)

- Diário por projeto (chave `uid`; antes da 1ª gravação, `source.key + project.id` — §8.4) e **por
  SLIDE**: grava no IndexedDB os slides mudados desde a última gravação (+ o `project.json` se mudou)
  com o hash do arquivo-base de onde vieram — não seções inteiras de até 5,4 MB (serializar a maior
  leva ~77 ms) — e os BYTES dos assets pendentes (§8.6). **Quando**: 3 s ocioso com mudanças, E no
  máximo a cada 30 s com mudanças (edição contínua — arrastos, digitação — não fica sem diário), E em
  `visibilitychange: hidden`/`pagehide`. `navigator.storage.persist()` pedido na 1ª gravação (o
  IndexedDB não persistido pode ser despejado).
- Recuperar: abrir um projeto com diário cujo hash-base BATE com o arquivo atual → "Recuperar
  alterações não salvas?" (como o AutoRecuperação do Office); hash diferente → o arquivo mudou fora
  depois do diário: mostra os dois e não aplica sozinho (comparar datas é frágil). Gravar limpa.
- Recentes: handles de pasta (estruturalmente clonáveis) no IndexedDB; ao reabrir, `requestPermission`.
- Nada do diário vai para o projeto nem para o jogador.

### 8.6 Assets novos

Inserir imagem/áudio: bytes → SHA-256 (Web Crypto) → `AssetId` (16 hex) → `assets/<id>.<ext>`;
`AssetEntry` (MIME pelos bytes — `@vnbobo/assets/sniff` é puro —, `w/h`, `hasAlpha`, `originalName`,
`origin: [{ file: <nome sem caminho> }]`) por comando. Mesmo hash = mesmo arquivo. Assets sem
referência ficam até "Limpar mídia não usada" (a poda do build já não os publica).

**Bytes ainda não gravados (`io/pending-assets.ts`, E02 — revisão 2):** a `AssetEntry` entra no
documento pelo comando, mas o ARQUIVO só existe no disco depois do Salvar. Até lá os bytes ficam no
`PendingAssets` (mapa `AssetId → Blob` no IndexedDB, incluído no diário): o `AssetResolver` do editor
cai em `blob:` para `AssetId` que o servidor/pasta ainda não tem (antes: a fonte `dev` pedia a imagem
ao servidor, que procurava no `project.json` do DISCO e respondia 404 — imagem quebrada no palco até
gravar e bytes perdidos num travamento); a gravação escreve os assets pendentes ANTES das seções
(§8.3) e limpa o mapa no `markSaved`. Critério do E08/E02: inserir uma imagem, recarregar a página
sem salvar → "Recuperar" traz a imagem; inserir → Salvar → o servidor serve o arquivo.

### 8.7 Excluir com referências e saves dos jogadores

- **Excluir Slide** (interface): com o projeto carregado, conta os links de OUTROS slides para os
  excluídos (`incomingSlideRefs`, índice memoizado por slide). Havendo links, eles passam a apontar
  para o slide que ficou no lugar (o mesmo do redirecionamento de saves: o seguinte VISÍVEL, senão o
  anterior) na MESMA entrada da história, e a barra diz "3 links que levavam ao slide excluído agora
  levam ao slide 15 (Ctrl+Z desfaz)". Quando o substituto é o PRÓPRIO slide de origem (o "voltar" do
  slide seguinte), o link vai para o ANTERIOR visível; sem anterior, fica quebrado e o comando avisa
  ("1 link ficou quebrado") — antes virava um laço para si mesmo, sem aviso. Ainda carregando: exclui
  mantendo os links e avisa que podem ter ficado quebrados (aviso no Verificar; não bloqueia o Salvar).
  "Redirecionar para outro slide…" pelo `SlidePicker`: E04. Excluir a tela de Pausa de um capítulo
  avisa ("a pausa volta a ser a padrão do jogo"); mover a Pausa (ou o início) para outro capítulo é
  recusado.
- **Excluir objeto**: ações de outros objetos/slides que o citam (mostrar, ocultar, trocar texto) ficam;
  a barra diz quantas (`incomingObjectRefs`) — Verificar lista; Ctrl+Z desfaz.
- **Links relativos** (`prev`/`next` explícitos — JANTAR: 54 `prev` de "voltar ao hub", 923 `next`):
  inserir/mover/excluir muda o destino deles sem aviso. E01/E04: depois desses comandos, recalcular
  `resolveSequential` dos `prev`/`next` explícitos na vizinhança (não o avanço de fala); destino mudou →
  barra "2 links 'Slide anterior' agora levam a outro slide — [Fixar destino antigo]" (converte em
  `goto`, uma entrada). O Verificar ganha "Converter links relativos de hubs" com um clique (E13).
- Saves: apagar slide grava `redirects.slides`; renomear variável grava `aliases`; Publicar incrementa
  `contentVersion` quando houve mudança que afeta saves (slides/objetos apagados, variáveis);
  `saveFixups` pelo painel de variáveis (F6). FORMATO §10.4. O runtime aplica `redirects` só ao
  restaurar save — um `goto` em jogo NÃO segue redirecionamento (por isso o editor redireciona os
  links ao excluir; ver §16 e pedido 9).

### 8.8 Segurança do servidor local

- Escuta só em `localhost` E recusa (403) quem não vem do próprio PC (`isLoopbackAddress`) ou chega com
  outro nome no `Host` (`isLocalHostHeader` — fecha o DNS rebinding: um site que aponta o nome dele
  para 127.0.0.1). Testado em `dev-server.test.ts`.
- Gravação (E02) exige ainda `isTrustedWrite`: `Origin` igual ao `Host`, `Sec-Fetch-Site`
  `same-origin` e o cabeçalho `X-VNbobo-Editor: 1` (outra página aberta no mesmo PC não consegue
  CSRF com um POST simples).
- A prévia no celular NUNCA expõe este servidor na rede (§9).
- **Rotas das tarefas e "nega por padrão"** (F7, S0 — ligado na W14; F7_DESENHO §18): o despachante recolhe pelo nome
  todo `dev/*-route.ts` (`ROUTE_FILE`, `routeFileNames`) — `publish` (E13/D2), `preview` (E12), `scripts` (F6),
  `deploy` (D2: `GET/POST/DELETE accounts`, `GET/POST <raiz>/<id>/settings`, `POST plan`, `POST commit` com `Origin`
  obrigatório e `planId` de uso único; o cofre do token fica no servidor, nunca no navegador), `import` (I2: `GET
  profile/<nome>`, `POST begin`, `PUT file`, `POST finish/abort`) e `update` (U1: `GET status`, `POST
  check/apply/rollback/settings`) —, a MESMA lista na entrada do pacote portátil (`launcher/package.ts` →
  `updatableEntrySource`). Todo pedido que não é GET/HEAD numa rota só chega a ela com `isTrustedWrite` (senão 403 sem
  chamar a rota); exceção só com `ROUTE.untrustedWrites` declarado e revisado (nenhuma). O `log` compartilhado e o
  `catch` genérico passam pelo `redact` do `@vnbobo/deploy`. Contrato: `test/f7-server-guard.test.ts` (4 jeitos de não
  ser confiável × 4 métodos × todas as rotas, com espião; canário no log).
- SVG do projeto (imagem e mídia) sai com `Content-Security-Policy: sandbox; default-src 'none'; img-src data:;
  style-src 'unsafe-inline'` (aberto como documento não roda script; num `<img>` desenha igual).

## 9. Prévia: F5 / Shift+F5 / celular (E12)

- **O mesmo player**: `createGame` do `@vnbobo/runtime/dom` (T10) montado numa sobreposição de tela
  cheia sobre o editor, com: `SlideSource` em MEMÓRIA lendo o `EditorDoc` atual (nada de gravar antes;
  `flushPending` primeiro); o `AssetResolver` do editor; `SaveStore` sobre o backend de memória (a
  prévia não suja os saves do jogador); perfil novo; `devMode: true` (painel F2: pular para slide,
  variáveis, vencer minigame).
- **F5 = Do Começo do CAPÍTULO atual** (como o PowerPoint começa ESTE arquivo; com o estado de início de
  capítulo); **Do Começo do Jogo** (tela de título → Novo Jogo, como o jogador) separado;
  **Shift+F5** = do slide atual; **Esc** fecha e volta ao editor NO slide onde a prévia parou. Botão
  ▶ de apresentação na barra de status (o atalho de mouse do PowerPoint).
- **Jogar no Celular**: o QR aponta para o `vnbobo preview --host` do T11 — SOMENTE LEITURA, só o
  player, um TOKEN aleatório no caminho (sem token = 403), só do projeto aberto e só enquanto a janela
  do QR estiver aberta (nunca o servidor do editor inteiro). Revisão 2:
  - o celular recebe o **player EMPACOTADO** (`player: { static: packages/player/dist }`, o mesmo
    pacote que é publicado), não o Vite de desenvolvimento (hoje o padrão do `server-preview.ts` é
    `'vite'`: módulos sem empacotar no Android);
  - a parte do SERVIDOR do editor que sobe a prévia e empurra as seções não gravadas é
    `dev/preview-route.ts`, com DONO (E12), montada pelo E02 como o `publish-route`;
  - as seções alteradas e NÃO gravadas vão para uma sobreposição em memória da prévia (nada é gravado
    no projeto, nem copiado: importado "em migração" também testa no celular); a URL leva
    `?slide=<atual>` e o celular recarrega sozinho a cada mudança (SSE);
  - o QR usa o IP do adaptador com **gateway padrão** (Wi-Fi/Ethernet) e lista os outros por baixo
    (hoje `lanUrls` = todos os adaptadores — no Windows entram vEthernet/WSL/Hyper-V);
  - a janela mostra **"Celular conectado ✓"** (contagem de conexões SSE); sem conexão em 20 s, mostra
    o passo a passo: mesma Wi-Fi, rede do Windows como "Privada", firewall ("permitir em rede
    privada"), isolamento de clientes do roteador.
- **Ver como celular (paisagem)** na sobreposição da prévia: o player numa moldura de 800 × 360 px
  CSS (o mesmo `createGame`) — confere a legibilidade sem celular e sem rede, e mostra ali o aviso
  "texto menor que 12 px no celular" (pedido 10).
- **Versão publicada (de <data>)** (F7, D2): no Jogar no Celular, o QR do endereço da publicação mais recente na
  internet (o mesmo gerador de QR; texto = o endereço exato), além do QR da rede local.
- Critério: a fixture joga do título ao fim dentro do editor; o ep3 joga a partir do slide atual; o
  teste do E12 acessa a prévia pelo IP de rede COM token (sem token = 403) e mede o carregamento do
  pacote estático.

## 10. Transições e animações (E10)

- **Transições**: galeria com os tipos do formato (`cut`, `fade`, `morph`, `push`, `wipe`, `cover`,
  `pull`, `split`, `zoom`, `dissolve`, `flash`, `circle`; exóticas importadas aparecem como "Outra
  (aproximada por Esmaecer)"); Opções de Efeito (`dir`, através do preto, Morph por objeto/palavra/
  caractere); Duração mostra e edita `transitionDurationMs(t)` (editar grava `msSource: 'explicit'`).
- **Avançar Slide**: "Ao tocar em qualquer lugar" = `advance.tapAnywhere` (no modo quiosque `onClick` não
  vale — FORMATO §5.1); "Após" = `afterMs`. LIGAR "tocar em qualquer lugar" num slide que já tem objetos
  com clique pergunta se eles continuam recebendo o toque (marca `ui`, §11.4). **Ao clicar com o mouse** (W19,
  PPTX-08; `setAdvance.onClick`) = `advance.onClick`, o `advClick` do PowerPoint: só fora do quiosque (no quiosque o
  controle fica desligado, com o motivo); também na aba Slide das Configurações de Ação. Fora do quiosque o clique
  genérico mostra antes o próximo grupo "Ao Clicar" (FORMATO §5.1, W19 — vale no F5).
- **Animações**: biblioteca dos presets que os jogos usam (4 cobrem 87,6 %, 14 cobrem 97,6 %: Aparecer,
  Esmaecer, Zoom/Expandir **por letra** (o typewriter), Voar, Girar, Gangorra, Trajetórias, Saltar…)
  como MODELOS de comportamentos (`set`/`anim`/`animEffect`/`animMotion`/`animScale`/`animRot`), com
  `presetId/presetSubtype/class` para o nome na interface. Efeitos importados que não casam com um
  modelo aparecem como "Personalizada" e só têm tempo/ordem editáveis (nada se perde).
- **Início padrão num slide de fala**: num slide `tapAnywhere` o toque NÃO dispara grupos "Ao Clicar"
  (FORMATO §5.1); animação nova ali começa "Após o Anterior" (ou "Com o Anterior" se for a 1ª) e a
  dica explica; escolher "Ao Clicar" mostra o aviso.
- **Pincel de Animação** (Alt+Shift+C): copia o efeito para outro objeto ou, com vários slides
  selecionados nas miniaturas, para o objeto SEMELHANTE em cada um — UMA entrada (a dor dos 2.084
  typewriters feitos à mão).
- **Semelhante** (revisão 2; função pura `doc/similar.ts`, E06, usada pelo Pincel de Animação, pelo
  Pincel de Formatação e por **Página Inicial › Selecionar ▾ › Selecionar Semelhantes em Todos os
  Slides**): mesmo PAPEL (`TextBody.role` `dialogue`/`speaker`), OU mesma forma/preset com a caixa a
  ±1 pt, OU mesmo nome. Só o nome não basta: no JANTAR (contado em `local/projects`) as 798 caixas de fala
  estão na MESMA geometria (x 220,8 · y 49,7 · w 518,4 pt) com 8 nomes diferentes — o maior grupo de
  nome tem 297 (37 %) — e `role` é 0 nos 3 importados (pedido ao importador, §15). Com os semelhantes
  selecionados em todos os slides, Formatar e o Pincel de Formatação aplicam em todos NUMA entrada
  (critério E06: no JANTAR copiado, achar as 798 caixas e trocar o contorno de todas = 1 desfazer,
  < 2 s). É o "reestilizar 800 caixas" da F4, antes do Slide Mestre da F5.
- **Tempos**: o formato guarda `delay` ABSOLUTO no grupo (FORMATO §7); o painel mostra o "Atraso"
  relativo do PowerPoint e, ao editar duração/início/ordem, `relayoutGroup` recalcula os absolutos com
  `effectNaturalDuration` (referência do runtime — não reescrever).
- **Reproduzir**: o painel toca a timeline NO PALCO com o amostrador do runtime (`compileTimeline` +
  `sampleTimeline` sobre os handles do render, `useCanvas().api.view()`) com o re-render suspenso — a
  mesma semântica do jogo.
- **Gatilho** (W18, avancado-08; `animation.trigger`, controle **Animações › Gatilho ▾**): **Ao Clicar em
  <objeto>** move as animações selecionadas para a sequência interativa do objeto (`timeline.interactive`, grupos
  `click` — o toque nele dispara; FORMATO §7); **Na Sequência de Cliques** as devolve à sequência principal. Num slide
  "Ao tocar em qualquer lugar" o objeto do gatilho ganha "Recebe Toque" (`ui`) no mesmo comando (senão o toque nele
  avançaria o slide) e a barra diz isso; sem ele, o Verificar acusa `anim.triggerNotUi` (W18, fechamento). O
  "Gatilho › Ao Marcador" (mídia) precisa de campo no formato — próxima fase.

## 11. Camada sem código v1 — Configurações de Ação (E11)

### 11.1 As janelas: Link (Ctrl+K) e Configurações de Ação

**Link** (Inserir › Links › Link, **Ctrl+K**, e no botão direito do objeto e do texto: "Link…",
"Editar Link…", "Remover Link") — revisão 2: foi assim que o amigo fez o JANTAR inteiro (931
`nextslide`, 56 `previousslide`, 61 `hlinksldjump` por clique, 50 por hover — `jantar.md` §1), pelo
"Inserir Hiperlink › Colocar neste Documento" do PowerPoint, NÃO pela Ação. A janela imita essa:
Primeiro / Último / Próximo / Anterior + a LISTA de slides com miniatura, número e NOME (§3.3). Grava a
MESMA `on.click` (`goto`/`next`/`prev`/`first`/`last`) da 1ª aba da Ação, com a mesma regra do `ui`
(§11.4) e a regra do menu (§11.4, regra 6). A **Ação** fica sem atalho, como no PowerPoint. Critério
(E11): Ctrl+K numa forma → escolher o slide 12 → Verificar dá 0 `flow.inertNav`.

**Configurações de Ação**: como a do PowerPoint, com as duas abas renomeadas para o toque: **"Ao clicar/tocar"** (`on.click`) e
**"Ao passar o mouse/arrastar o dedo"** (`on.hover`, com "no toque: arrastar / tocar / ignorar" =
`hoverTouch`). Opções:

| Opção (PowerPoint) | Vira |
|---|---|
| Nenhuma | lista vazia |
| Hiperlink para: Próximo slide / Slide anterior (marcados **RELATIVOS**, com a dica "para voltar ao hub use 'Último slide exibido' ou 'Slide…'") / Primeiro / Último / Último slide exibido / Finalizar apresentação | `next` / `prev` / `first` / `last` / `lastViewed` / `endShow` |
| Hiperlink para: Slide… (seletor com miniaturas e busca por texto) | `goto { slide }` (ID estável: inserir slides não muda o destino) |
| (novo) Ir e voltar (conversar e voltar ao hub) | `call { slide }` + `return` no fim da conversa |
| Tocar som | `sound { asset, volume }` / "Parar outros sons" = `sound { stopAll }` |
| Ação do objeto (mídia) | `media { target, op }` |
| Executar macro / programa | não existe: **"Lista de ações (avançado)"** |

Caixa **"Recebe o toque mesmo com 'Ao tocar em qualquer lugar'"** (`ui`), já marcada quando o slide é
de fala (§11.4).

### 11.2 Lista de ações

- Cada linha = uma `Action` do formato com formulário próprio e frase legível ("Somar 1 em Placar",
  "Mostrar o personagem em todos os slides", "Ir para: Cozinha (slide 12)" — o NOME vem de
  `Slide.name`, §3.3; sem nome, seção + 1º texto do slide; o número muda ao inserir slides, o nome
  não); reordenar arrastando; "Quando…" opcional por linha (`when`).
- **Catálogo** `ACTION_CATALOG` tipado `satisfies Record<Action['do'], ActionUi>`: o compilador obriga a
  ter interface para TODA ação do formato (as 42); campos por tipo — slide (miniaturas), objeto de
  qualquer slide ou identidade, variável, valor/expressão, ms, faixa, asset, texto, sublista (`if`,
  `onFull`, resultados de desafio). Categorias = as do FORMATO §8 (navegação, mídia, lógica, mundo,
  sistema, perfil; scripts só na guia Desenvolvedor).
- **Condições**: construtor simples (variável · operador · valor; "visitou o slide…"; "tem o item…")
  que gera o texto da expressão + caixa de expressão livre; validação com `checkExpr` (contexto `game`)
  e com a integridade (variável declarada, slide/objeto existente). Erros ficam vermelhos ANTES de
  salvar.
- **Variáveis (v1)**: Jogo › Variáveis — criar número/texto/sim-não/lista, escopo série/capítulo, valor
  inicial; renomear grava `aliases`; excluir só sem uso (lista os usos). A grade completa é F6.
- **Do slide**: Ao Entrar / Ao Sair (`onEnter`/`onExit`, com o aviso "navegação no Ao Sair é ignorada"),
  Avançar (§10), **Recebe Toque** (`ui`: num slide de fala, só eles recebem toque), Escolhas
  (`choices`, ordem visual).

### 11.3 O que o amigo do JANTAR faz com isso (mapeamento dos padrões do `jantar.md`)

| Padrão do JANTAR | No editor |
|---|---|
| triângulo "▶" com `nextslide` (764) | nada: o slide novo HERDA "Ao tocar em qualquer lugar" da fala de cima (Ctrl+M/Ctrl+D numa fala); ou Ctrl+K › Próximo (a forma já recebe o toque, §11.4) |
| hubs com setas `previousslide`/slide N | **Ctrl+K** › slide da lista (por miniatura e NOME: ID estável, inserir slides não muda o destino) ou Ir e voltar; "Anterior" aparece como RELATIVO com o aviso (§8.7); o slide vira menu sozinho (§11.4, regra 6) |
| labirintos/latas por HOVER (51 links) | aba "Ao passar o mouse/arrastar o dedo" + zona de início (`touch.startZone`); Inserir › **Área de Toque** para o retângulo invisível |
| QTE com `advTm` | Transições › Avançar › Após 2 s + o alvo com Ação › Slide… |
| placar/fichas/inventário copiados em slides | Jogo › Variáveis + Inserir › **Rótulo de Variável** (`{Placar}`, `control label`) + Somar 1 |
| save "lixeira" com `Label1.Caption` | Ação › Salvar / Carregar (`save`/`load`; slots do player) |
| nome digitado pelo jogador | Inserir › **Campo de Texto** (`control textInput` numa variável) |
| caixa de fala copiada do slide-paleta 1044; troca de falante à mão (etiqueta, cor, contorno, ▶, ícone ≈ 15 ações) | **Fala v0** (§12.0): Personagens + Falante (Ctrl+1..9) = 1 ação; Painel de Fala com Enter = próxima fala; o modelo "Novela visual" traz a caixa pronta; na F5, Layout de fala |
| música só nos créditos via `numSld` | Inserir › Áudio › Reprodução › **Reproduzir em Segundo Plano** (§11.6) |
| "título" nos slides 1–2 | Jogo › **Tela de Título** (§11.7) |

**Novo Slide herda o modo de avanço** (como o PowerPoint herda o layout): depois de uma fala, nasce
fala ("Ao tocar em qualquer lugar"); depois de um hub/menu/quiosque, nasce quiosque; herda também o
fundo, a música explícita (`bgm`) e o `kind` (menos `system`/`minigame`); não herda `afterMs`,
`tapActions`, transição, animações nem objetos. Sem slide de referência (início de seção, projeto novo):
fala.

**Cenário dos jogos importados (revisão 2):** muitas vezes o cenário NÃO é o `slide.background` — é
um OBJETO de imagem do tamanho do slide. Contado em `local/projects`: JANTAR 1.013 de 1.042 slides com
a imagem de slide inteiro como 1º objeto e 0 com fundo de imagem; no SUB e no Salve os dois convivem
(fundo de imagem em 1.326 e 386 slides; imagem-objeto em ~810 e 236). Então "herda o fundo" não vale
para o JANTAR: Ctrl+M depois de uma fala dele cria um slide branco (como o Ctrl+M do PowerPoint faria
com o layout em branco). O caminho é o do PowerPoint: Ctrl+D (ou a Nova Fala da Fala
v0, que duplica) para continuar a cena; e **Formatar › "Definir como Plano de Fundo"** (E08) converte
a imagem de baixo do tamanho do slide em `slide.background` (um desfazer) — daí em diante o Ctrl+M
herda. O `newSlide` NÃO copia objetos (ficaria diferente do PowerPoint e deixaria cópias que a pessoa
não pediu).

### 11.4 Quem recebe o toque num slide de fala (`ui`)

Num slide `tapAnywhere` só objetos `ui: true` recebem clique (FORMATO §5.1) — e quem vem do PowerPoint
espera que a forma com hiperlink sempre ganhe o clique. A armadilha pegou até o importador (9
`flow.inertNav` no ep1; 780 objetos clicáveis marcados `ui` no JANTAR, 36 inertes; 126 no SUB). Regras:

1. Dar uma ação `on.click` (ou link de trecho) a um objeto num slide `tapAnywhere` marca `ui: true` NO
   MESMO comando (um desfazer só) e a barra diz "Este objeto recebe o toque mesmo com 'Ao tocar em
   qualquer lugar'".
2. Ligar "Ao tocar em qualquer lugar" num slide que já tem objetos com clique pergunta se eles continuam
   recebendo o toque (padrão: sim → `ui` no mesmo comando).
3. A janela Configurações de Ação mostra a caixa "Recebe o toque…" (marcada) e o Painel de Seleção mostra
   ☝ nos objetos `ui`.
4. Verificar: `flow.inertNav` (já existe no `@vnbobo/verify`) + pedidos de regras novas "grupo Ao
   Clicar que nunca toca num slide de fala" e `flow.tapAnywhereMenu` (§15).
5. Critério (E11): Ctrl+M → forma → Ctrl+K/Ação › Slide… → `hitTest({ uiOnly })` acha a forma;
   Verificar dá 0 `flow.inertNav`.
6. **O slide virou menu (revisão 2)**: um hub feito a partir de uma fala (Ctrl+D/Ctrl+M — 64,4 % dos
   slides do JANTAR nasceram de "Ctrl+D e editar"; 12 faixas de hubs, 70 slides com 2+ destinos)
   continuaria "Ao tocar em qualquer lugar": as setas recebem `ui`, mas tocar FORA delas levaria ao
   próximo slide em silêncio. Regra: quando um slide `tapAnywhere` ganha o 2º objeto com navegação
   para um destino DIFERENTE (ou ganha `choices`), o MESMO comando desliga o `tapAnywhere` (vira
   quiosque) e a barra diz "Este slide virou um menu: tocar fora dos botões não avança mais (Ctrl+Z
   desfaz)". Pedido ao dono do verify: aviso `flow.tapAnywhereMenu` (slide `tapAnywhere` com 2+
   destinos de clique diferentes). Critério (E11): Ctrl+D numa fala → 2 setas com Ctrl+K para slides
   diferentes → `advance.tapAnywhere` falso e Verificar sem o aviso.

### 11.5 Inserir › Jogo (E11)

**Área de Toque** (`hotspot`: retângulo invisível que recebe toque/hover, com contorno tracejado só no
editor — camada `canvas/layers/actions.tsx`), **Rótulo de Variável** (`control label` com template e
seletor de variável) e **Campo de Texto** (`control textInput`). Criados pelo E11 em
`doc/commands/actions.ts`, com a ferramenta de inserir arrastando do E08 (`view.tool = 'insert:hotspot'`).

### 11.6 Música de fundo (E08)

- Inserir › Áudio cria o objeto `media`; a aba contextual **Reprodução** tem **Reproduzir em Segundo
  Plano**: cria/reaproveita o `TrackDef` (pelo nome do arquivo) e grava `bgm` deste slide até um slide
  escolhido no `SlidePicker`, EXPLÍCITO em toda a faixa (FORMATO §5.4: chegar no meio por `goto` toca a
  música certa); o objeto `media` sai (ou fica só como "tocar uma vez").
- Transições › Intervalo › **Música do Slide ▾**: continuar (ausente) / faixa / silêncio (`null`).
- Jogo › **Músicas** (painel `music`): faixas do projeto, volume, loop, e onde cada uma toca (intervalos
  de slides) — a mesma coisa que as "zonas de música" da F5, que viram só uma VISÃO destes dados.
- Novo Slide copia o `bgm` explícito do slide de referência (§11.3).

### 11.7 Projeto e Tela de Título (E02)

Arquivo › **Informações** edita o projeto pelos comandos de projeto do E01 (título, autores, versão,
capa/OG, `player`: velocidade do texto, slots, toque avança fala, modo história). Jogo › **Tela de
Título**: hoje a tela de título do player é nativa (só `project.title` + botões). **Pedido ao
arquiteto/T10** (§15): `Project.titleSlide?: SlideId` — um slide desenhado no editor que serve de fundo
da tela de título nativa, ou a substitui quando tiver botões `newGame`/`load`; o importador mapeia o
título do JANTAR e o launcher do SUB. Até lá, o botão edita título/capa.

## 12.0 Fala v0 — na F4, sem mudar o formato (E15; revisão 2)

A maior dor medida — uma fala = um slide, troca de falante à mão — só seria atacada na F5, que começa
depois do E14: durante toda a F4 criar falas custaria o mesmo que no PowerPoint (JANTAR: 801 × 3 +
384 × 12 ≈ 7.000 ações; 43,8 % das transições mudam SÓ o bloco da fala; o autor mantinha o slide-paleta
1044 para copiar). DECISOES #19 põe "criar jogos novos" no centro, então a F4 entrega uma Fala v0 com
os MESMOS IDs de comando que a F5 reaproveita:

1. **Jogo › Personagens** grava `Project.characters` (nome, cor, ícone — o formato já valida; o
   player ignora): uma lista com cor e ícone, como o slide-paleta do JANTAR virando painel.
2. **Falante** (Jogo › Fala › Falante ▾ e **Ctrl+1..9** = 1º…9º personagem) aplica no slide atual ou
   nos selecionados, NUMA entrada: o texto e a cor da ETIQUETA (`role: 'speaker'`), o contorno da
   CAIXA (`role: 'dialogue'`), a cor do ▶ e troca o ícone. A caixa e a etiqueta são achadas pelo
   `role`, senão pela regra de "semelhante" (§10) a partir do slide de referência do modelo.
3. **Painel de Fala v0** (aba "Fala" ao lado das Anotações, `*.bottom.tsx`): edita o texto da caixa de
   fala do slide (protocolo de edição pendente, `setTextBody` com "Reduzir o texto quando houver
   excesso" — §7 regra 5b) e mostra o falante; **Enter** (`speech.newLine`, também Ctrl+Enter) =
   duplicar o slide + esvaziar a fala + manter o falante, numa entrada. **Na F5, o MESMO comando
   passa a criar o slide VINCULADO** (o painel e os atalhos não mudam).
4. **Modelo "Novela visual"** (Novo projeto, E02; fixture SINTÉTICA, MIT, em `packages/editor/templates/`):
   tela de título (Novo Jogo/Continuar), um slide de fala com caixa + etiqueta + ▶ + typewriter e
   `role` marcado, um hub de exemplo e 2 personagens. Critério do E14: 1ª fala escrita em < 1 min.
5. **Critério medido (E14)**: 20 falas de 2 personagens com ≤ 1 ação por fala do MESMO falante e ≤ 2
   na troca de falante (hoje ~3 e ~15), contadas no roteiro do Edge.

Alternativa considerada: antecipar o V01 da F5 (campos de vínculo + `resolveSlide`) em paralelo com a
onda A — fica como opção do arquiteto do formato; a Fala v0 não depende dela e não grava nada que a F5
precise migrar (slides continuam independentes; a compactação opcional da F5 converte depois).

## 12. F5 — Camada de VN (W8: formato FEITO e REVISADO; F5 FECHADA na W9, 18/10/2026; tarefas em `docs/PLANO_F5.md`)

**O contrato existe** (V01, 16/10/2026, com a revisão adversarial aplicada no mesmo dia): os campos `inherits`, `line`,
`overrides`, `removed`, `layout` existem e a semântica está implementada UMA vez em `@vnbobo/format` (`resolve.ts`; normas
em FORMATO §5.3.1–§5.3.8). O editor **não reimplementa nada disso**: desenha o RESOLVIDO e grava o CRU. As tarefas
(V02–V09 no editor, P01–P04 e I01 nos outros pacotes), as ondas, os critérios medidos e a matriz de propriedade estão em
`docs/PLANO_F5.md`. Ordem obrigatória: o editor só GRAVA campo da F5 depois que a P01 (runtime resolvendo) entrar — o F5
e o celular precisam mostrar o mesmo palco. **Guarda**: até a V02, os validadores RECUSAVAM um projeto com campos da F5
(mensagem clara, FORMATO §5.3.7); a V02 passa `{ f5: 'accept' }` em `io/{open,save,fs}.ts` e `preview/doc-source.ts`
junto com o slide visto resolvido. **Desde o fechamento da F5 (W9, 18/10) o padrão dos validadores é `accept`** (a
guarda só liga com `{ f5: 'refuse' }` explícito): os `accept` explícitos do editor ficam (são documentação do lugar que
resolve) e nada muda para ele.

**Estado (W9, 18/10/2026, fechamento da F5): V02–V09 FEITAS** — o que segue é o que o editor faz hoje; a camada de VN
está LIGADA nos projetos novos (o "Novela visual" do Novo projeto sai com o layout "Caixa padrão" e a Nova Fala grava
falas vinculadas). Diferenças do desenho abaixo, decididas (PLANO_F5 §6.2 e §6.3): o Modo Roteiro é uma SOBREPOSIÇÃO sobre
a área do palco (não um modo de exibição); a Classificação de Slides mostra os selos, não os blocos; a compactação fica em
Jogo › Layouts de Jogo › Compactar falas…; os blocos do ep1 compactado são 83 (por cena, com a junção da compactação), não
~89. A aceitação (V08) mediu os critérios no Edge (build de produção) e achou/corrigiu o que está em §12.2 (recortar +
colar, a Nova Fala depois de um passo) e §12.3 (Reajustar o texto das falas). O que falta é MANUAL
(`docs/TESTE_COM_PESSOAS.md` §8).

### 12.1 Slide visto na F5 (V02 — troca a implementação do §4.6, sem mudar a API)

- `viewSlide(doc, id)` = `ResolvedSlide.slide` de um `createSlideResolver` por documento (cache por referência dos crus
  da cadeia + `layouts`/`characters` — o Immer invalida sozinho; continua estável para os seletores); `resolvedOf(doc,
  id)` dá a corrente (`inherited`), os objetos do layout, as falas e os avisos; **`rawSlide(doc, id)`** dá os campos do
  slide CRU para quem GRAVA campos de slide (timeline, transição, avanço…). `inheritanceOf` e `dependentsOf` passam a
  responder (o Painel de Seleção já desenha a corrente quando `inheritanceOf` responde). `OVERRIDABLE_KEYS` do editor
  passa a ser o do formato (12 chaves: ganha `fill` e `line`).
- **Quem lê `viewSlide` e GRAVA** (auditoria dos 44 consumidores no marco 1 da V02): os comandos de animação leem o cru
  (`rawSlide`) — lendo o resolvido, assariam no cru a máquina de escrever e as entradas sintetizadas pelo layout; a
  edição no lugar da vaga `dialogue`, de um parágrafo NVL ou de uma mensagem do chat grava `line.runs` do slide de ORIGEM
  da fala (`ResolvedLine.slide`) — nunca `overrides.text` da vaga, que o resolvedor descarta.
- `patchObject(…, { scope })` com o **seletor de alcance SEMPRE à vista** (barra de status e Painel de Fala, com o valor
  atual — lembrado por projeto, nunca escondido) e a barra dizendo, a cada edição que muda mais de um slide, onde mudou
  ("mudou também 11 falas que herdam deste slide — Ctrl+Z desfaz"; "aplicado aos slides 10–14 e 230–236; o 15 tem
  posição própria"):

| Objeto | Só nesta fala | Daqui em diante | Sequência toda | Todas as falas com o layout X |
|---|---|---|---|---|
| **herdado** (chave sobrescrevível) | sobrescrita aqui + COMPENSAÇÃO nos dependentes diretos deste slide (numa cadeia NVL/chat é o que separa de "Daqui em diante"; entre irmãs ADV não há compensação) | sobrescrita aqui e no TRECHO CONTÍGUO da faixa formado pela família de quem define o objeto, parando no 1º slide de fora; numa cadeia, só aqui (desce sozinho) | muda no slide que DEFINE o objeto e limpa, no trecho, as sobrescritas iguais ao valor de antes (as cópias da Nova Fala); as diferentes ficam e a barra lista | — |
| **próprio** de um slide com dependentes (a base) | muda aqui + compensação nos dependentes diretos | muda aqui + compensação nos que vêm ANTES na faixa | muda aqui: todos os que herdam veem | — |
| do **layout** | sobrescrita aqui (+ compensação) | como o herdado | sobrescrita na RAIZ da cena (o 1º slide da cadeia que usa o layout) | muda no layout (Slide Mestre): todas as falas do jogo |

- A ordem da faixa vale só para ESCOLHER onde gravar; a resolução nunca olha ordem. Chave não sobrescrevível (geometria,
  ações, efeitos, nome) → "Sequência toda" (no definidor) ou Desvincular — o seletor diz qual. Objeto próprio de slide
  SEM dependentes: direto, como na F4. Propriedade sobrescrita ganha o ponto **Restaurar herança** (tira a chave; no
  Formatar é pedido ao arquiteto do editor, até lá menu de contexto).
- Listas num objeto herdado (inserir/reordenar filhos, reordenar herdados) só na base ou com Desvincular; excluir objeto
  herdado = `removed` (aqui/daqui em diante) ou na base, limpando as sobrescritas que ficariam órfãs em TODOS os
  descendentes no mesmo comando.
- O Slide Mestre edita os objetos de um layout pelo pseudo-slide `layout:<id>` (mesmas operações, mesma seleção).
- O Painel de Animação mostra e edita a timeline CRUA do slide (a dele): a máquina de escrever e as entradas do layout,
  que o resolvedor ACRESCENTA ao resolvido, aparecem como uma linha fixa ("Máquina de escrever do layout"), não editável
  ali — mudam-se no Slide Mestre. Animações da base não aparecem nos vinculados (não herdam).

### 12.2 Nova Fala, passo de movimento, Desvincular, excluir a base

- **Nova Fala** (`speech.newLine` da Fala v0 — mesmo ID, mesmo Ctrl+Enter; também Novo Slide ▾ e o menu das
  miniaturas) = **"o que você vê em cima"**: cria o vinculado logo depois do atual, com `inherits.from` = a BASE da
  sequência (nunca "o de cima" por posição): fala ADV vinculada → a mesma base dela (irmãs, 1 salto), COPIANDO as
  sobrescritas e remoções do atual (inclusive as dos objetos do layout) e o falante/nome mostrado ("???")/expressão/lado;
  slide sem fala (base ou passo de encenação) → ele mesmo; layout NVL/chat → o atual (a página é a cadeia) e, se havia
  uma fala seguinte na página, ela passa a herdar da nova no MESMO comando (inserir no meio nunca tira fala da página).
  Copia `bgm` explícito, `transition` e `advance` (não herdam) — menos a Transformação (Morph) e a transição do
  slide-BASE de uma cena com layout (a entrada da cena: cada fala nova ficava ~2 s parada antes de escrever — W18,
  avancado-04, `copiesTransition`) e **menos depois de um PASSO de movimento** (V08,
  `isMotionStep`: com layout, o slide sem `line` que avança sozinho; na Fala v0, o vinculado `cutscene` com Morph que o
  "Novo passo de movimento" cria): aí a fala nova ESPERA o toque, com o avanço e a transição da fala de cima (ou o padrão
  da fala) — senão as falas escritas ou coladas depois de um passo passavam sozinhas, sem o jogador ler. "Escrever fala
  neste slide" num passo idem (o Morph do passo fica). A Fala v0 dos importados (fade, botão ▶) continua copiando avanço
  e transição. **Sem layout (Fala v0: JANTAR importado, projetos da
  F4)**: a "fala" do atual é a caixa da v0 (pelo `role` ou pelo "semelhante") — a nova nasce IRMÃ da mesma base, com a
  caixa vazia por `overrides.text` e os efeitos do kit de fala (caixa, nome, ▶) copiados da timeline. No limite de 64
  saltos a fala nasce CONGELADA (vinculada e congelada no mesmo comando, `unlinkSlide` modo `inheritance` — vira a base
  das seguintes; em NVL/chat, com página nova) e a barra avisa. Num projeto "em migração", o editor pede **Concluir
  migração** antes (§8.4). **Nova Fala na cena…** (Novo Slide ▾) escolhe a base pelo SlidePicker, sugerindo a última cena
  antes do corte (os cortes A-B-A do JANTAR).
- **Novo passo de movimento**: vinculado sem fala do ATUAL (as vagas do layout somem sozinhas), com Morph e "após as
  animações"; arrastar os sprites grava `overrides.x/y`; um fantasma mostra a pose anterior. Animações da base NÃO herdam
  (o palco herdado é o estado gravado — FORMATO §5.3.1): depois de uma base em que algo SAI, a Nova Fala oferece removê-lo.
- **Mover/reordenar**: mover para dentro ou para fora de uma página NVL/chat re-encadeia no mesmo comando (ou recusa,
  explicando); mover uma fala ADV não muda a base dela.
- **Recortar + Colar no MESMO projeto = ARRASTAR para depois do slide ativo** (V08; a régua: "recortar + colar depois
  de X" dá o MESMO documento que "arrastar para depois de X", ou os dois recusam com a mesma frase). O pacote do recorte
  leva também o CRU de cada slide da F5 (`ClipPackage.raw`) e o slide volta com o layout, a herança e os MESMOS IDs.
  Recortar a BASE de uma cena promove um herdeiro (como o Excluir); o colar DESFAZ essa promoção (`ClipMemory.restores`,
  `pasteSlides.restores`): a base volta com os mesmos IDs dos objetos (mundo, saves e Morph continuam casando) e o herdeiro
  e as irmãs voltam a ser como eram, com as poses e remoções delas — nenhum palco muda. No lugar novo valem as regras do
  arrastar (`rechainMoved`): a fala de uma página NVL/chat colada fora começa página nova e colada no meio de outra página
  entra nela; colar fora a base de uma página é RECUSADO com a frase do arrastar e "o slide recortado continua na área de
  transferência" (Ctrl+Z desfaz o recorte). Se a cena mudou ENTRE o recortar e o colar (algum slide da promoção já não
  está como o recorte deixou), a promoção fica: a base volta como uma cena à parte (objetos com IDs novos), as falas
  continuam no herdeiro (nenhuma sobrescrita órfã) e a barra explica e sugere Ctrl+Z + arrastar. **Copiar + Colar** (sem
  recortar) continua colando uma cópia CONGELADA (o resolvido, sem vínculo; colar a família pelo cru é ADIADO — PLANO_F5
  §6.3); "Duplicar fala" é o gesto que mantém o vínculo.
- **Desvincular** = `unlinkSlide` com o documento inteiro (`slides`: TODOS os descendentes, netos inclusive, recebem os IDs
  novos no mesmo comando); as cópias têm ID `<slide>/<ULID>` e a LINHAGEM `aliases` (o mundo gravado no original e o
  Morph continuam casando; a `identity` do importador fica). "Desvincular só a herança" mantém o layout e a fala.
- **Duplicar fala** (Ctrl+D de um vinculado) = irmã com a mesma base, que CONTINUA vinculada (mudar a base muda as duas —
  o nome no menu diz isso); **Duplicar como slide comum** = Ctrl+D + Desvincular (modo `all`); de uma base, Ctrl+D é a
  cópia comum de sempre. Copiar objetos para fora (cópia independente) tira `identity` e `aliases`.
- **Excluir uma base** com dependentes = `pickHeir` → `promoteDependent` + `redirects.slides[base] = herdeiro` (§8.7), uma
  entrada de desfazer; quando o herdeiro tinha removido objetos (`revived`: eles voltam OCULTOS nele) e algum é alvo do
  mundo (`collectWorldTargets`), a janela avisa e oferece outro herdeiro ou cancelar. **Copiar uma sequência** = `remapIds`
  com UM mapa para a família; colar SOZINHO um vinculado em outro capítulo pergunta "trazer a base junto / congelar".

### 12.3 Fala, roteiro, personagens, layouts, música, faixa, compactação (V03–V07, V09)

- **Painel de Fala** (V03): a aba Fala da v0 grava `line` (falante, trechos só com ênfase, "???", expressão, lado,
  página nova, âncora — padrão: o sprite do falante) quando a cadeia tem layout com vaga `dialogue`; sem layout continua a
  Fala v0 sobre o vinculado (`overrides.text` da caixa). Fala que não cabe na vaga ganha `line.fit` medido (o "Reduzir o
  texto" da v0, por fala — o estilo continua o do layout). **Modo Roteiro** (`speech.script`): a seção como lista "Nome:
  fala" (falas com `line` e caixas da Fala v0); colar do Word, do Docs ou do WhatsApp (Android, iPhone, Web/Desktop,
  várias linhas, linhas de sistema descartadas, travessão, "(expressão)", negrito/itálico do HTML — tabela no PLANO_F5)
  vira N falas vinculadas numa entrada, com "não é nome — narração" na lista de nomes desconhecidos.
- **Personagens** (V04): a janela Personagens ganha lado padrão, imagens por arco/expressão (`characterImage`), "usar
  imagem do projeto" e "criar personagem a partir da fala selecionada"; Pose ▾ de um sprite do palco (`overrides.image`);
  trocar o falante troca nome/cor/retrato/lado sozinho.
- **Layouts de jogo** (V05): Exibir › **Slide Mestre** (`view.master`), Página Inicial › **Novo Slide ▾**
  (`slide.newMenu`, com "Nova Fala na cena…") e **Layout ▾** (`slide.layout`), "Criar layout a partir da seleção" (vagas
  pelo papel e as animações da timeline viram máquina de escrever/entradas), 10 modelos sintéticos com os estilos E as
  animações medidas nos jogos (efeito por letra `custom`, entradas em cascata). Reestilizar 800 caixas = 1 edição (só o
  `project.json` muda; V08: 725 das 735 falas do JANTAR compactado numa edição — as outras 10 estão em 2 variantes de
  cor, "fundir variantes" é ADIADO).
- **Reajustar o texto das falas** (V08, `speech.refitLines` — Jogo › Layouts de Jogo e o botão no Slide Mestre): reestilizar
  o layout NÃO refaz o `line.fit` gravado (regravaria as seções — o critério pede só o `project.json`); depois de mudar a
  fonte ou o tamanho do texto modelo, este gesto EXPLÍCITO mede as falas do layout em fatias (com progresso e Cancelar),
  grava só as que mudaram numa entrada de desfazer e diz quantas ("103 falas reajustadas de 725 medidas"). Também vale
  rodar logo depois de **Compactar falas…** (V08: 25 falas do JANTAR já transbordavam com o ajuste da compactação — medir
  ao compactar é pedido à compactação, ADIADO).
- **Zonas de música** (V06): visão dos `bgm` na faixa de miniaturas, editável pelas bordas (nada de dado novo).
- **Faixa com blocos** (V09): selo "vinculada a N"/"base de N", realce da família, blocos recolhíveis por família/cena
  (§3.3: "as ~660 falas do ep1 viram ~89 blocos").
- **Compactação opcional** (V07): só em projeto `owned`; por seção, com relatório, desfazer e sanidade automática
  (palco resolvido = original E o mesmo estado efetivo com um mundo sorteado, slide a slide) antes de aplicar; objeto que o
  mundo alcança nunca é fundido.

O desenho de comandos (patches), seleção, miniaturas por referência e prévia não muda: comandos novos gravam
`overrides` através do `slide-view`; a miniatura de um vinculado depende da base (`viewSlide` memoizado pelas
referências da corrente).

## 13. F6 — Lógica e scripts

O plano e o desenho moram em `docs/PLANO_F6.md` (tarefas L00–L11, donos, critérios) e `docs/F6_DESENHO.md` (§D2 formato,
§D3 semântica, §D5 interface — nomes e lugares na faixa —, §D6 componentes, §D7 guia Desenvolvedor). O que o editor
ganhou no ESQUELETO (L01; detalhe no `packages/editor/CONTRACT.md`, "Estado W13" e seção L01):

- **Documento**: `EditorDoc.data` (tabelas `data/<arquivo>.json`) e `EditorDoc.files` (texto de `scripts/**`), lidos
  SOB DEMANDA (`io/doc-files.ts`), com comandos, história, `changedSince`, gravação (tabela pela `serializeDocument`,
  script como texto LF ≤ 1 MB) e o diário de autosave/recuperação (§8.5) cobrindo os dois.
- **Guarda**: todo lugar que valida usa `ENGINE_ACCEPT` do formato (§8.3, §8.8); até a engine inteira jogar a lógica
  nova (L02, L03, L04-A no portão global), o editor não gravava campo da F6 (`F6_ON_DISK = false` — a gravação recusava
  com mensagem). **Desde o fim da onda 1 da F6 (W13, 19/10/2026) a chave está LIGADA: o Salvar grava a lógica da F6.**
  Num importado em migração (§8.4): `timers`/`watches`/`advance` de um slide que já existe e as condições de objeto
  (`visibleWhen`/`enabledWhen`/`imageExpr`) viram PATCH (o importador aceita — `F6_PATCHABLE`, PLANO_F6 regra 7); o
  resto da F6 (Mostrar na sequência, HUD, Regras do Capítulo, componentes, barras), tabela ou script é mudança
  estrutural (Concluir migração).
- **Prévia**: as tabelas LIDAS no documento (com o que ainda não foi gravado e as novas) vencem as do disco (L05 (d)).
- **Pontos de extensão**: modos de exibição (`*.view.tsx` → `VIEW_MODES`: o Mapa do Jogo), ganchos da prévia
  (`*.preview.ts` → `PREVIEW_HOOKS`: módulos de script, ouvintes de evento, linhas do painel F2), `usePreviewGame()`,
  `keywords` na Pesquisar comandos, os IDs planejados da faixa (§3.2) e a guia contextual Componente.
- **Comandos estruturais**: as cópias da seção (`hidden` e `conditional`) pela `syncSectionCopies` do formato; as
  referências de capítulo (Regras do Capítulo, HUD) pelo `forEachProjectReference` no excluir/redirecionar/recortar e
  no Publicar; o slide do HUD protegido (excluir pergunta; Ctrl+D, mover e recortar desabilitados com a dica).
- **Servidor local**: a rota `fs/` aceita `scripts/**` (texto, nunca executado) e a rota `scripts-route.ts` (L10)
  já é montada no servidor e no pacote portátil.

**Onda 2 da F6 FEITA (W13, 21/10/2026; detalhe e medidas no `packages/editor/CONTRACT.md`, seções L07–L10):**
Inserir › Componentes ▾ (Escolha, Teclado de senha, Campo de Texto, Contador, Ponto de save, Game over / Tentar de
novo — reabertos pela guia contextual Componente: Editar Componente…, Converter em Formas; L07); **HUD do Capítulo**
(placar, vida, mochila), desenhado no palco e nas miniaturas como objeto herdado, o modo Editar HUD, "Ocultar o HUD do
capítulo" e os componentes de estado — Barra, Temporizador/QTE, Inventário (itens criados no formulário), Deck, Loja
(L08); **Exibir › Mapa do Jogo** (só visão, num Worker, com os selos do Verificar; L09); **Desenvolvedor › Editor de
Scripts** (Alt+F11, CodeMirror 6, Console, confiança por projeto, "Reescrever em script…", "Do VBA para o VNbobo";
L10). No fim da onda 2 (plantão): "Escolhas" sem nada selecionado num slide sem escolhas abre "Criar escolha…"; o Novo
Slide (Ctrl+M) com o HUD no palco entra no fim da história (nunca na seção oculta do HUD); num modo de exibição de
TAREFA (o Mapa) os atalhos do palco e das miniaturas não rodam (`shortcuts.ts`, `isTaskViewMode`) e a área do Normal por
baixo dele não é pintada (continua em dia no DOM).

**F6 FECHADA no que é automatizável (L11 + fechamento, W13, 21/10/2026; detalhe no `packages/editor/CONTRACT.md`, seção
L11):** os caminhos do amigo e do Erick medidos no Edge por RÓTULO visível (placar no HUD em 36 cliques, mochila em 55, a
reforma de uma cópia do JANTAR, o Heli de script jogado no Android emulado). O que a aceitação mudou no editor: a
**variável padrão** das caixas "☑ Mudar variável"/"☑ Dar item", do "Se…"/"Quando…", das regras e dos componentes é a
mais RECENTE na história de desfazer (a criada, ligada ao HUD ou escolhida por último), não a 1ª da lista
(`actions/default-variable.ts`); o **Publicar pergunta pela confiança** num projeto recebido com scripts e, sem ela, não
grava nem empacota nada (passo 0 do `preparePublish`); o **Jogar no Celular leva os scripts** do projeto (o texto do
documento, só com a confiança, empacotado pela `@vnbobo/cli/site` no servidor); a prévia encolhe com o Editor de
Scripts encaixado. A guarda saiu do formato (padrão `accept`); o editor continua validando com `ENGINE_ACCEPT` em todo
lugar (varreduras `test/f6-guard-sweep.test.ts` e `format/test/f6-close.test.ts`). O HUD de exemplo do "Novela visual"
continua DESLIGADO (pergunta ao Erick). Fica MANUAL: o T0 e o teste com pessoas (TESTE_COM_PESSOAS §9).

**W19 (3ª caça a bugs pelo uso real; 24–25/10/2026 — detalhe no `packages/editor/CONTRACT.md`, seções W19):**

- **Capítulos** (`doc/commands/chapter-flow.ts`, `doc/chapter-ends.ts`): **Novo Capítulo…** tem "Ao terminar
  "<anterior>", seguir para este capítulo" (marcado) e "Na tela Capítulos, liberar só depois de terminar "<anterior>""
  (`unlockWhen = completed(<anterior>)`); **Renomear Capítulo…** tem "Ao terminar este capítulo" (seguir para o próximo
  = `[completeChapter, goto <início do próximo>]`, ou a saída de sempre). O "fim" é o ÚLTIMO slide VISÍVEL do capítulo
  e a ligação o ACOMPANHA depois de qualquer comando (`followChapterEnds` no `runCommand`, na mesma entrada de
  desfazer); um passo de movimento no fim (avança sozinho) guarda a ligação até a fala seguinte; o fim de menu ou com
  ações próprias não a recebe (a barra explica). Só se move a ligação com a forma que o editor grava. A janela diz
  para onde o jogo vai de verdade (`chapterExitOf` usa o `endShowDestination` do runtime): "Voltar à tela de título" só
  no capítulo do começo do jogo; nos outros, "Voltar ao começo do jogo (slide 1 de "Capítulo 1")". A tela Capítulos da
  PRÉVIA avalia `unlockWhen` no perfil da prévia: o travado aparece "(bloqueado)", com "Abrir mesmo assim (prévia)".
- **Inventário**: a lista que já existia ganha a tabela do componente; **Imagem do item…** com **Do computador…**; o
  nome do item com 2 linhas de 19 pt (cerca de 10 letras por palavra) e o aviso do nome que não cabe.
- **Localizar (Ctrl+L)** pelo título do capítulo e o número ("A Travessia 50"); **Já visitou os slides…** (vários,
  "Adicionar slide…") fica escolhido no construtor; a **caixa de fala** (vaga `dialogue`/`speaker`) não tem marcadores
  nem numeração (o grupo Parágrafo desliga com o motivo — `DialogueLine` não tem parágrafo).
- **Configurações de Ação**: o rádio substitui a lista com a macro "Ignorada pelo jogo" (a barra diz o que saiu).
- **Jogar no Celular** (W19, fechamento): o que o build não publica (assets `kind: 'other'` — EMF, WMV…) sai do
  `project.json` e dos pedaços como na versão publicada (`withoutUnpublishedAssets` da `@vnbobo/cli/site`).
- **Verificar Jogo** (W19, fechamento): o grupo "Imagens, sons ou vídeos que o navegador não mostra"
  (`asset.unsupportedFormat` do verificador — antes ia para "Outros avisos do projeto"); o relatório da importação
  ganha "Link do PowerPoint convertido em parte" (`action.approx`).

## 13.1 F7 — publicar, importar, atualizar e imagens (ganchos ligados na W14, 19/10/2026)

Plano e desenho: `docs/PLANO_F7.md` (o que ainda espera a F6: §2.2) e `docs/F7_DESENHO.md`. Ligado por arquivos de
registro NOVOS (pontos de extensão de §4.4) e pelo despachante de rotas (§8.8):

- **Publicar com destino** (D2): Jogo › Publicar = 1 clique + a confirmação no destino lembrado (`publish.json`);
  "Publicar em…" e "Contas de publicação" pela Pesquisar comandos e pela barra da janela; "Versão publicada" no Jogar
  no Celular (§9). Desde a W15 (G6): **Publicar ▾** em Jogo › Verificar e Publicar (botão dividido: o botão = Publicar;
  a seta = "Publicar em" com os 6 destinos, o lembrado marcado, e "Contas de publicação…" — escolher um destino abre a
  janela do Publicar NELE, nunca envia) e a página **Arquivo › Contas de publicação** (o mesmo painel da janela). A
  janela das contas por cima da do Publicar devolve o foco ao link que a abriu (`app/return-focus.ts`): a de baixo
  continua acessível (conferido no Edge, `e2e/F7-D2-publish.ts` 4b); aberta pelo "Publicar ▾", o foco volta à seta. A
  janela do Publicar que troca de fase sem fechar (parada → configuração, publicando → pronto, "Mudar destino ▾ › …")
  devolve à própria janela o foco que sumiu com o botão de antes (`useKeepFocusInside`): o Esc continua fechando. Os limites das hospedagens de ARRASTAR a pasta
  (E13) moram em `@vnbobo/deploy/limits` com os dos alvos (G8).
- **Importar do PowerPoint** (I2): Arquivo › Abrir › **Importar do PowerPoint…** ao lado de "Abrir pasta…" (e arrastar
  a pasta do jogo/arquivos para a tela inicial); a janela (pasta do jogo × arquivos, perfil, onde salvar,
  progresso/Cancelar), o projeto "em migração" e o **Relatório da importação**; com projeto importado, a coluna do
  Arquivo ganha **Reimportar do PowerPoint** (só "em migração"; desde a W15 também no Acesso Rápido — G10) e
  **Relatório da importação**. Comandos `import.pptx`,
  `import.reimport`, `import.report`. A importação roda num Worker (o núcleo puro do importador, `@vnbobo/importer/core`)
  e grava pela rota `import` (§8.8); o original só é lido; o IndexedDB `novelo-import` lembra os originais por origem.
- **Versão nova do VNbobo** (U1, só no pacote portátil com o atualizador): item na barra de status, a janela (o que
  mudou, Atualizar), Arquivo › Opções › Atualizações (desligar, Voltar à versão anterior); comando `app.update`. No
  repositório a rota responde `mode: 'repo'` e a página não mostra nada.
- **Ferramentas de imagem** (M1): `picture.removeBackground` deixa de ser planejado (o real vence no registro) —
  Remover Plano de Fundo, Marcar Áreas para Manter/Remover, Cor Transparente…, Restaurar Imagem Original, Cortar para
  Proporção; no menu da imagem, no Formatar Imagem (seção Ferramentas de Imagem) e o controle Proporção ▾
  (`picture.cropRatio`, registrado — os itens na guia Formato da Imagem esperam: §2.2 G5).
- **Trocar por versões melhores…** (A1): `picture.betterVersions` (projeto) e `picture.betterVersionsOfImage` (menu da
  imagem), comando de documento `asset.swapArt`; de uma pasta de imagens ou de um arquivo do PowerPoint, só lidos.

## 14. Testes e verificação

| Nível | Onde | O que |
|---|---|---|
| Unidade (Node) | `test/doc-*.test.ts` (inclusive `doc-contract`), `io-open`, `dev-server`, `canvas-pick`, `commands-ui` | comandos (cada um: válido + integridade depois), história (com piso), coalescência, seleção, hidratação, corrida de abertura e cancelamento, instantâneo de gravação, edição pendente, avisos de comando, índice de referências, herança do Novo Slide, desempenho em massa, contrato do slide visto (leitura congelada, 1 patch por lista, varredura do fonte), guardas do servidor, atalhos (teclas seguradas, escopo, modal do store, prévia, `textEdit`, perfis pt/en, nenhum atalho ambíguo), registro de comandos/controles/menus |
| Componente (happy-dom) | `test/app.test.tsx`, `canvas-host.test.ts` | app inteiro com a fixture: faixa (abas contextuais), miniaturas, palco, atalhos, painéis, anotações pendentes, aviso de saída, Backstage modal |
| Dados reais (`skipIf`) | `io-open` (SUB) | CÓPIA dos JSON numa pasta temporária (outros agentes reimportam `local/projects`): abrir 2.473 slides validados, tempos, gravação só da seção tocada, 1.000 slides de uma vez |
| **Edge** (playwright-core, `channel: 'msedge'`) | `e2e/support.ts` + `e2e/smoke.ts` (`npm run e2e -w @vnbobo/editor`; `--dev` = servidor de desenvolvimento) | BUILD DE PRODUÇÃO (`startEditor({ build: true })`), CÓPIA do projeto (`copyLocalProject`), porta livre, erros de console/HTTP, tempos DENTRO da página; abre o ep3, Ctrl+D/Ctrl+Z, teclas seguradas, faixa a 1280 × 650 e 1366 × 768 (sem rolagem; Fonte e Parágrafo abertos), nada de "tarefa E0x" no JS nem na tela do build, aviso de saída; prints em `local/.cache/editor/<tarefa>/` |
| Aceitação da F4 (E14) | `e2e/*.ts` + teste com pessoas | roteiro de engenharia (abrir o ep3, editar texto, mover/girar/redimensionar, duplicar, desfazer, salvar, F5 e jogar), **jogo do zero** a partir do modelo "Novela visual" (título, 20 falas de 2 personagens medindo ações por fala, escolha com 2 destinos por Ctrl+K, variável com placar e condição, música, F5, QR no Android, Publicar) e **teste moderado** com o Erick e o amigo do JANTAR (PLANO_F4 E14) |

Fixtures do repositório são SINTÉTICAS (a `minimal` do formato); dados dos jogos só em `local/`.
Diálogos nativos (`showDirectoryPicker`, `requestPermission`) não são automatizáveis: o e2e injeta um
`FileSystemDirectoryHandle` do OPFS pelo gancho de teste (`__vnboboEditor.openDirectory`, E02); o
seletor real fica como teste manual registrado. O OPFS não prova o disco real (`move()`, arquivos
`.crswap` e permissões diferem): o E02 testa a gravação com um WRAPPER de handle com falha injetada
em cada operação e registra um roteiro manual com uma pasta real no Edge.

## 15. Decisões, riscos e pedidos

| Tema | Decisão | Por quê |
|---|---|---|
| Documento | normalizado (`project` + `slides` por ID) e congelado | comparação por referência barata (miniaturas, gravação); medido: produzir ~1–3 ms no SUB |
| História | patches do Immer, 500 entradas (as descartadas viram o piso), coalescência por chave | memória proporcional à mudança; refazer reaplica os MESMOS IDs |
| Objetos nos comandos | operações do slide visto (ler congelado, trocar chaves de topo, listas inteiras) | a F5 manda a escrita para `overrides` sem reescrever comandos; 1 patch por lista |
| Abertura | época + `AbortController`; a mais nova vence | seção atrasada de outro projeto entrava em silêncio no documento e no "gravado" |
| Gravação | instantâneo + `markSaved(snapshot)`; fila única; manifesto + `.tmp`/`move`; hash dos lidos | edição durante a gravação sumia; gravação interrompida deixava seções que não abriam; última gravação vencia mudança externa |
| Gestos | prévia fora da história + 1 comando | 60 passos de arrasto não viram 60 desfazer |
| Novo slide | herda fundo, `bgm`, modo de avanço e `kind` do de referência; não copia objetos | VN: o cenário (quando é fundo) e a música continuam; fala gera fala, hub gera quiosque; cenário-objeto: Ctrl+D ou "Definir como Plano de Fundo" (§11.3) |
| Excluir slide | redireciona saves e LINKS para o seguinte VISÍVEL, com aviso e um desfazer | save e `goto` não devem cair num slide inexistente nem num minigame oculto |
| Ctrl+D slide / objeto | IDs novos, nomes copiados; slide mantém `identity`, objeto perde; `origin` do slide removida | igual ao PowerPoint (Morph casa por nome+conteúdo); cópia de objeto é independente |
| Seleção no palco | caixa transformada (pick próprio) | o `hitTest` do jogo procura interação |
| Faixa | à mão sobre Fluent v9; comandos, controles, menus e abas como dados; adaptativa | Fluent v9 não tem Ribbon; tarefas paralelas sem conflito de arquivo; sem rolagem a 1280 px |
| Atalhos | perfis português/inglês; escopo + `keyWhen`; modal/prévia pelo store; tecla do editor/navegador nunca vaza | o PowerPoint em português localiza N/S/B/T; F5/Ctrl+R recarregavam a página e perdiam tudo |
| Servidor local | só o próprio PC (loopback + `Host`); gravação com `isTrustedWrite`; prévia de celular é outro servidor | projetos privados (DIRECAO #25/#27) não podem ficar legíveis/graváveis pelo Wi-Fi |
| Projetos importados | estado "em migração" com `patches/editor.json`; "Concluir migração" para mudança estrutural | o importador continua evoluindo; cópia de 620 MB não recebe as correções |
| Imagens no editor | variantes do pipeline (sharp no servidor) | mesma imagem do jogo + memória baixa; sem servidor, canvas no navegador |
| Testes com Fluent | importar o Fluent custa ~5 s (Windows) | aceito: 1 arquivo de teste de app; o resto é puro |

**Pedidos a outros donos** (registrados em `packages/editor/CONTRACT.md` › Pedidos; o editor segue
com contorno):

> **Decididos na T13 (13/10/2026;** `docs/CONTRATO_MUDANCAS.md`, "Pedidos da onda 2"**):** 1, 2, 11 e 14 aceitos e
> aplicados; 9 decidido (`goto` NÃO segue `redirects`); 6 em parte já atendido (recusa sem `--force`, `buildSite`
> por função) e a prévia `--host` com token/SSE encaminhada ao E12; 7 já atendido no runtime; 3, 4, 5, 8, 10, 12 e 13
> encaminhados às tarefas da F4 que os usam.

1. **Arquiteto (configs)**: incluir `tsx` no `lint`/`format` da raiz (`"**/*.{ts,tsx,json,css,html}"`) —
   hoje só o portão do editor confere os `.tsx`.
2. **Arquiteto (dependências)**: declarar `@vnbobo/format`, `@vnbobo/render`, `@vnbobo/runtime`,
   `@vnbobo/geometry`, `@vnbobo/fonts` (deps) e `@vnbobo/assets` (dev) no `package.json` do editor e
   atualizar o `package-lock.json` (links do workspace, nada a baixar).
3. **T01 (geometria)**: alças de ajuste — `ahLst` nos presets gerados + `presetAdjustHandles(preset, w, h,
adjust)` e o inverso (posição → valor de `adjust`), para o losango amarelo (E05).
4. **T08 (render)**: `SlideView.paintedAt(x, y)` (folhas PINTADAS no ponto, de cima para baixo, sem
   olhar interação) para a seleção precisa; opcional `updateObject(obj)` incremental.
5. **T06 (assets)**: entrada pura `@vnbobo/assets/color-ops` (`applyColorOps` sobre RGBA, sem sharp)
   para assar operações de cor no navegador; `variantOnDemand` com largura máxima (miniaturas, E04).
6. **T11 (CLI)**: `import` recusa sobrescrever pasta com `editor.json` em `state: "owned"` sem
   `--force` (em `migrating` reimporta e reaplica `patches/editor.json`); `build` chamável por função
   (Publicar do editor, E13); **`vnbobo preview <projeto> --host`** somente leitura, só o player, com
   token aleatório no caminho (sem token = 403), **player empacotado** (`player: { static:
   packages/player/dist }`, não o Vite de desenvolvimento — hoje o padrão do `server-preview.ts` é
   `'vite'`), sobreposição de seções em memória empurradas pelo editor, contagem de conexões SSE (para
   o "Celular conectado ✓") e o IP do adaptador com gateway padrão primeiro no `lanUrls` (E12).
7. **T10 (player/runtime dom)**: confirmar que `createGame` aceita `SlideSource` em memória e
   `createMemoryBackend` (prévia do editor) e emitir o slide atual ao sair (para o Esc voltar nele);
   começar no início de um CAPÍTULO com o estado de início de capítulo (F5).
8. **Arquiteto (formato) + T10**: `Project.titleSlide?: SlideId` (tela de título desenhada no editor —
   §11.7); `Fill { type: 'background' }` para o `useBgFill` (83 casos emulados; CONTRATO_MUDANCAS
   "adiado para a F4") com migração a partir de `origin.raw['p:sp@useBgFill']` e suporte no render —
   critério do E08: trocar o fundo atualiza essas formas.
9. **Arquiteto (runtime/formato) — confirmar**: um `goto` em jogo NÃO deve seguir `redirects` (o editor
   redireciona os links ao excluir; seguir em silêncio esconderia link quebrado). Recomendação: não.
10. **Dono do `@vnbobo/verify`** (encaminhado à F6: L03 — `flow.tapAnywhereMenu`, `anim.clickGroupInDialogue`,
    `text.smallOnPhone`; PLANO_F6, lista de entrada): regras novas — `on.click` sem `ui` em slide `tapAnywhere` já é
    `flow.inertNav`; acrescentar "grupo Ao Clicar que nunca toca num slide de fala", **`flow.tapAnywhereMenu`**
    (aviso: slide `tapAnywhere` com 2+ objetos de navegação para destinos DIFERENTES ou com `choices`
    — tocar fora dos botões avança em silêncio; §11.4 regra 6) e o lint "texto menor que 12 px no
    celular" (palco 540 pt → ~360 px de altura num celular em paisagem: 14 pt ≈ 9 px, tamanho usado
    nas falas longas do JANTAR).
11. **Arquiteto (docs)**: ARQUITETURA §1/§2 ("editor ainda não existe") e ROADMAP apontarem para este
    documento e para o PLANO_F4; ROADMAP F7 = editor sem instalação; o "pronto quando" da F4 no ROADMAP
    ganha a Fala v0 (§12.0: 20 falas com ≤ 1 ação por fala do mesmo falante).
12. **T03/T05 (importador)**: gravar `TextBody.role` `'dialogue'`/`'speaker'` nas caixas de fala e
    etiquetas pelo MODELO detectado (a análise já mediu 795/801 caixas do JANTAR em coordenadas
    idênticas; contado agora: 798 caixas a ±1 pt com 8 nomes; `role` de fala = 0 nos 3 importados) —
    o "semelhante" (§10), o Falante (§12.0) e a F5 dependem disto; até lá o editor cai na geometria.
13. **T08 (render)**: `measureTextHeight(body, w, ctx)` (altura do texto com a MESMA pilha de fontes do
    render) e, para o "Reduzir o texto quando houver excesso", o `fontScale` que cabe — §7 regras 5 e
    5b. Até lá o E09 mede pela camada `html` do palco.
14. **Arquiteto (formato)**: um visitante SÓ DE LEITURA para `forEachReference` (sem `cloneJson`; o
    `remapIds` continua clonando) — o clone é ~75 % do índice de referências frio do SUB (196 ms → ~50).

## 16. Decisões e trade-offs da revisão adversarial (12/10/2026)

Dois revisores apontaram 1 bloqueador, 26 problemas maiores e 13 menores. Aplicado no código agora
(E00) ou atribuído com critério medido a uma tarefa (PLANO_F4). Onde a solução DIFERE da proposta:

| Achado | O que foi feito | Diferença e motivo |
|---|---|---|
| **Bloqueador**: abertura sem cancelamento misturava seções de projetos | época (`beginOpen`) + `AbortController` + `beforeOpen`; teste de corrida | `beginOpen` dá a época ANTES de ler o `project.json`: a abertura mais nova vence mesmo que a velha termine de ler depois (a proposta conferia só depois do `open`) |
| `markSaved` marcava o atual | `saveSnapshot()` + `markSaved(snapshot)` (+ seções hidratadas no meio, + época) | objeto em vez de `(doc, historyId)` posicional, para carregar a época |
| Atalhos vazavam ao navegador; sem aviso de saída; Backstage editava o documento escondido | tecla de comando (mesmo pendente/desabilitado) + `RESERVED_BROWSER_KEYS` sempre segurados; `beforeunload`; modal só com globais | a lista reservada cresceu (F1, F6, F7, Ctrl+U, Alt+Home…); Ctrl+N/W/T documentados como não interceptáveis |
| Edições pendentes fora do documento | `registerFlush`/`flushPending` no store; Anotações com 500 ms + flush | — |
| Slide visto para a F5 | `doc/slide-view.ts`; comandos de objeto/texto, seleção, palco, miniaturas e Seleção já passam por ele | — |
| `ViewState` fechado | todos os campos do v1 declarados + `view.ext[área]` | os dois (a proposta pedia um OU outro) |
| Faixa só com botões | controles ricos (`controls.ts` + `*.ribbon.tsx`), menus (`*.menu.ts`), abas contextuais; `tabs.ts` com TODOS os itens do v1 | `kind` no CONTROLE (registro próprio), não no `RibbonItemDef`: a aba só diz ONDE, o controle diz O QUÊ |
| Palco sem extensão | `canvas/api.ts`: camadas, ferramentas, `view()`, `suspendRerender`, `screenToSlide`; `doc/commands/canvas.ts` ao E05; reparentar ao E01 | — |
| Faixa transborda a 1280 | faixa ADAPTATIVA v1 já entregue (grupos recolhem em "Grupo ▾"); fumaça confere todas as abas | entregue pelo arquiteto em vez de esperar o E03 (o mapa completo do v1 deixou a faixa ainda mais larga); o E03 refina (etapas grande→pequeno→ícone, KeyTips) |
| Novo Slide sempre `tapAnywhere` (dois revisores, propostas diferentes) | HERDA o modo de avanço, `kind`, fundo e `bgm` do de referência; fallback fala; E11 marca `ui` no mesmo comando; E10 muda o início padrão | combina as duas propostas: herança (2º revisor) + regra do `ui` (1º); a pergunta 3 ao Erick foi reescrita |
| Excluir slide referenciado | interface redireciona os links por padrão (1 desfazer) e diz quantos; carregando = mantém e avisa; gravação: link quebrado é aviso | sem janela de confirmação a cada exclusão (atrito no fluxo comum; Ctrl+Z desfaz tudo); "Redirecionar para outro…" fica no menu do E04 |
| Excluir objeto citado por ações | aviso com a contagem (não pergunta) | ações `show/hide` de outros objetos são comuns; perguntar a cada Delete atrapalha; Verificar lista |
| Desempenho em massa | lugares do original, listas trocadas por inteiro, índice de referências por slide: ocultar 1.000 1.351 → 11 ms, excluir 1.253 → 20 ms, retarget (2ª vez) 249 → 6 ms | duplicar 1.000 (~710 ms) e desfazer a exclusão de 1.000 (~700 ms) NÃO foram otimizados: o custo é copiar e congelar 1.000 slides inteiros; raro e com um desfazer |
| Identidade na cópia de objeto | tirada (objeto e filhos); `keepIdentity` para recortar+colar | — |
| Projetos importados ("cópia / aqui") | estado "em migração" com `patches/editor.json`; "Concluir migração" | patch só para PROPRIEDADE de slide/objeto existente; objeto novo/excluído e reordenar também pedem concluir (a proposta só citava slides) — índice de lista em patch exige `test` frágil |
| O amigo não roda a F4 | lançador `VNbobo.cmd` (E02) + "Novo projeto" em `local/projects`; editor sem instalação na F7 | escolhida a opção (b) da proposta; critério com pessoa sem terminal no E14 |
| QR expunha o servidor | guardas JÁ no servidor (loopback, `Host`, `isTrustedWrite`); prévia de celular pelo `vnbobo preview --host` com token e sobreposição em memória | — |
| Aba "Desenho" | **"Desenhar"** (como no PowerPoint pt-BR) e grupo "Edição" | o pedido original listava "Desenho", mas também "o mais parecida possível com o PowerPoint em português" e a colisão com o grupo Desenho confunde; reversível em uma linha |
| F5 = `project.start` | F5 = início do CAPÍTULO; "Do Começo do Jogo" separado; botão ▶ na barra de status (E12) | — |
| Números de tarefa na interface | "em breve" no build do usuário; tarefa só no de desenvolvimento; pesquisa lista os planejados | — |
| Testes no Edge inviáveis/instáveis | `e2e/support.ts` (porta livre, saída por tarefa, medição dentro da página); dados reais copiados para pasta temporária; OPFS injetado (E02) | — |
| `goto` deve seguir `redirects`? | NÃO (recomendação; pedido 9 ao arquiteto) | seguir em silêncio esconde link quebrado; o editor redireciona os links ao excluir e o Verificar acusa o resto |

## 17. Decisões e trade-offs da 2ª revisão adversarial (13/10/2026)

Dois revisores apontaram 19 problemas maiores e 14 menores (produto/UX e arquitetura). Aplicado no
esqueleto (E00) o que é BASE de todas as tarefas (núcleo do documento, atalhos, faixa, pontos de
extensão, medição no Edge); o resto virou fazer + critério medido na tarefa dona (PLANO_F4). Medido
depois: portão do editor com 11 arquivos / 119 testes; fumaça no Edge sobre o build de produção (§6).

| Achado | O que foi feito | Diferença e motivo |
|---|---|---|
| Relatório ao Erick descrevia o estado ANTES da 1ª revisão (3 perguntas desatualizadas) | as perguntas abertas saem do PLANO_F4 (8, com as novas: atalhos, como o amigo recebe o editor, Fala v0); o relatório passa a sair do CONTRACT/PLANO | — |
| Atalhos eram os do PowerPoint em INGLÊS (Ctrl+N abriria janela, Ctrl+S gravaria em vez de sublinhar) | perfis `pt`/`en` no `UiCommand` (`keysByProfile`), registro por perfil, `view.keyboardProfile` + preferência no navegador; tabela pt (N/S/B/T/L/U); teste de colisão nos dois perfis; padrão **pt** | o padrão é DECIDIDO agora (pt) em vez de esperar a resposta, porque o público usa o PowerPoint em português; alinhar à esquerda no pt fica sem atalho até o print (Ctrl+L é o Localizar); Ctrl+A fica de reserva do Ctrl+T numa aba comum; a medição do modo `--app` e as KeyTips localizadas ficam no E03 |
| Ctrl+K era a Ação; o amigo fez tudo por "Inserir Hiperlink › Colocar neste Documento" | `insert.link` "Link" (Ctrl+K) na faixa (Links: Link + Ação), `link.edit`/`link.remove` planejados; Ação sem atalho; janela e critério no E11 (§11.1) | — |
| Fala só na F5: a F4 inteira com o custo do PowerPoint | **Fala v0** (§12.0, nova tarefa E15): Personagens, Falante (Ctrl+1..9), aba Fala com Enter = próxima fala, modelo "Novela visual"; comandos e lugares já planejados (`speech.*`, `speech.speaker`, área inferior com abas) | a alternativa (antecipar o V01 da F5) fica com o arquiteto do formato; a v0 não grava nada que a F5 precise migrar |
| "Mesmo nome/papel" não acha as caixas de fala importadas | "semelhante" = papel OU forma/preset com caixa ±1 pt OU nome (`doc/similar.ts`, E06) + Selecionar Semelhantes em Todos os Slides + Formatar/Pincel em todos; pedido 12 ao importador (`role`) | conferido em `local/projects/jantar`: 798 caixas, 8 nomes, maior grupo 297 |
| Faixa a 1280 recolhia Fonte e Parágrafo (texto por extenso, B/U) | Fonte/Parágrafo em LINHAS só com ícone (glifos N/I/S), Desenho com Preenchimento/Contorno só ícone, `collapseFirst` (Edição → Organizar → Desenho); a fumaça mede 1280 × 650 e 1366 × 768 | medido: nas duas larguras só Organizar e Edição recolhem (o critério pedia isso) |
| Hub feito de uma fala continuava "tocar em qualquer lugar" | regra 6 do §11.4 (o mesmo comando desliga o `tapAnywhere` quando o slide ganha o 2º destino diferente) + pedido `flow.tapAnywhereMenu` | — |
| "Jogar no Celular" sem dono no servidor; prévia em Vite dev, sem token, IP errado | `dev/preview-route.ts` com dono E12; pedido 6 ao T11 detalhado (player empacotado, token/403, SSE, IP com gateway); "Celular conectado ✓" + passo a passo; "Ver como celular" | — |
| Como o amigo recebe e atualiza o editor | pergunta 7 com padrão proposto: pacote portátil `.zip` (Node portátil + build + servidor + player + fontes livres + `VNbobo.cmd` em modo app); critérios de tamanho e 1ª abertura < 30 s | é PROPOSTA (não decisão): muda o que o E02 entrega; alternativas (b) só navegador e (c) instalação à distância registradas |
| Links por número, sem nome de slide | Renomear Slide (F2 nas miniaturas) grava `Slide.name`; nome na miniatura, `SlidePicker`, frases, Localizar e Verificar; sem nome: seção + 1º texto | — |
| Localizar "705" acha a posição ATUAL | "ep2 #705" compara com `origin.index`; dica "(era 705 no .pptm)" | — |
| Sem "Reduzir o texto quando houver excesso" | regra 5b do §7 (`fontScale` medido no mesmo `setTextBody`); padrão da caixa de fala do modelo e da Fala v0; pedido 13 ao T08 | — |
| Jogo novo começava num slide branco | Novo projeto "Em branco" ou "Novela visual" (modelo sintético, MIT) — E02 | — |
| Publicar termina numa pasta que o amigo não sabe pôr na internet | E13: "Colocar na internet" (host de arrastar a pasta) + "Exportar .zip", conferindo número e tamanho de arquivos contra os limites do host | — |
| Não dá para ver a legibilidade no celular sem celular | "Ver como celular (paisagem)" 800 × 360 na prévia (E12) | — |
| Número de tarefa no build do usuário (tela inicial, painel) | `pendingNote`/`import.meta.env.DEV` nos dois; a fumaça varre o JS e a TELA do build (0 achados) | a varredura entrou já na fumaça do arquiteto (não espera o E03) |
| **API do slide visto não aguentava a F5** (rascunho mutável, `slot.list` com `splice`) | troca ANTES da onda A: `readObject` (congelado) / `patchObject` (chaves de topo) / `insertObjects`/`insertObjectsAfter`/`reorderObjectsIn`/`removeObjectsIn` (listas inteiras) / `overridable`; `editableObject`, `objectSlotIn` e `find.ts` REMOVIDOS; teste de contrato com varredura do fonte | a guarda contra escrita aninhada é o CONGELAMENTO (o `current` do Immer devolve o original congelado; cópias são congeladas), não um Proxy só de teste — vale também em produção e custa zero no caso comum |
| Limite da história: desfazer tudo = "limpo" com mudanças | `History.floorId` + `topId` = piso; teste de regressão (limite 2) | o teste de propriedade do E01 usa `historyLimit ≥ 1000` ou compara com o documento do piso |
| Tiptap: duas pilhas de desfazer, sem ressincronizar, medida impossível em `doc/` | §7 regras 1, 2, 5, 11: sem `history` do ProseMirror (Ctrl+Z = flush + desfazer global + recarregar), ressincronizar por referência, `setTextBody({ h })` medido na interface (código já aceita `h`), pedido 13 ao T08 | a transação do E01 fica como alternativa equivalente, escolha do E09 com teste |
| Persistência: `uid` no arquivo cuja ausência define o estado; bytes pendentes sem dono; recuperação dependia do IndexedDB | `editor.json { uid, state }` gravado na 1ª gravação; chave pré-gravação `source.key + project.id`; `PendingAssets` (§8.6); commit em duas fases recuperável pelo disco, falha injetada em CADA passo (§8.3) | — |
| Metas medidas no servidor de DESENVOLVIMENTO | `startEditor({ build: true })` (build + `vite preview` com o mesmo servidor); a fumaça usa produção por padrão (`--dev` para o resto); metas de §6 valem em produção; lançador nunca usa o Vite dev | medido: 1º slide 1,67 s × 3,6 s; Ctrl+D palco 41 × 157 ms; a 1ª partida a frio do dev deu 14 erros 504 de otimização de dependências |
| Sem ponto de extensão para janelas modais | `view.modals` + `openModal(id)` no store; `handleShortcut` lê modal/prévia do store; `*.overlay.tsx` (`OVERLAYS`) e `*.bottom.tsx` (`BOTTOM_PANES`) recolhidos (`app/extensions.tsx`); Backstage usa o mesmo caminho | também a área inferior ganhou registro (a aba Fala do E15 não edita o Shell) |
| `retarget` criava laço para o próprio slide | o "voltar" do slide seguinte vai para o ANTERIOR; sem anterior, fica quebrado e o comando avisa (`ctx.warn`) | — |
| Excluir a Pausa apagava em silêncio; mover a Pausa quebrava a integridade | aviso pelo novo canal `ctx.warn`; `moveSlides` recusa tirar a Pausa do capítulo | o canal de avisos vale para todos os comandos (antes só a interface avisava) |
| Toda exclusão gravava `redirects` | `deleteSlides({ unsaved })` — a interface passa os slides que não estão no documento gravado; nada de objeto `redirects` vazio | o manifesto publicado (E13) refina "conhecido" depois |
| `requireLoaded` varria o rascunho; splice = 1 patch por índice | `requireLoaded` olha `doc.slides` + lugar no ORIGINAL; objetos pelo índice memoizado do slide original; listas inteiras | medido no SUB `ep1.s1085`: 28–61 ms → 1,8 ms; 50 patches → 1 |
| `applyPatches` copia: desfazer suja `changedSince` | desfazer/refazer que cai no ponto gravado devolve o documento GRAVADO; fora dele, o E02 compara por valor | a otimização "opcional" foi feita (custo zero; desfazer a exclusão de 1.000 slides de volta ao gravado caiu de ~700 ms para ~0) |
| `forEachReference` clona o slide para ler | pedido 14 ao formato (visitante só de leitura) | — |
| Escopo `textEdit` nunca vencia | com alvo digitável valem `global`, `textEdit` (com `keyWhen`) e, numa janela, `modal`; teste | — |
| `changedSince` não via seções removidas/renomeadas | devolve `removed: { key, file }[]`; arquivo renomeado = seção mudada + arquivo velho removido | — |
| Dependências e donos não declarados; barril compartilhado; atalho ambíguo sem teste | E04 ← E02 (`?w=`), E08 ← E01 (assets) + E02 (`PendingAssets`); critério do E03 dividido (onda A × E14); pergunta de gravação no gancho `beforeSwitch` do store (E02); `doc/commands/index.ts` REMOVIDO (cada um importa do arquivo da área); teste "nenhum par (tecla, escopo) repetido sem `keyWhen`" | — |
| Novo Slide não herda o cenário dos importados (é objeto) | §11.3: "Definir como Plano de Fundo" (E08); o `newSlide` NÃO copia objetos | escolhida a 1ª opção da proposta (a 2ª — copiar o objeto — fugiria do Ctrl+M do PowerPoint e deixaria cópias não pedidas); conferido: no SUB/Salve fundo de imagem e imagem-objeto convivem |
| Fumaça lia `local/projects` direto; diário só "3 s ocioso"; OPFS não prova o disco | `copyLocalProject` (JSON copiados; imagens do original por `assetRoots`, sem link que uma limpeza recursiva atravessaria); diário também a cada ≤ 30 s e em `pagehide`; wrapper com falha injetada + roteiro manual | as imagens NÃO são copiadas (600 MB) nem ligadas por junção: o servidor ganhou `assetRoots` |
