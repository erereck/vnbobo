# Decisões do projeto (respostas do Erick, 12/10/2026)

Este arquivo registra as decisões de produto tomadas depois da análise
(`local/analise/analise-engine-vn.md`). Toda mudança de rumo deve ser anotada aqui.

| # | Tema | Decisão |
|---|---|---|
| 1 | Celulares | Os jogadores-alvo usam **Android**. Testar sempre em Android/Chromium móvel. APK não é prioridade (pode existir depois, sem esforço especial). iPhone continua suportado "de graça" quando possível, mas não guia decisões. |
| 2 | Hospedagem | **GitHub** (GitHub Pages). O export precisa funcionar também em Vercel/Cloudflare (site estático genérico), para quem preferir repositório privado. |
| 3 | PowerPoint | Migração **só de ida**. O Erick não vai editar esses jogos no PowerPoint enquanto a engine é feita. **Não** há export de volta para .pptx. O Salve a Pátria será continuado (Ato III) **no editor novo** quando ele estiver pronto. |
| 4 | Escopo do lançamento | SUB TESTE() = launcher + ep1 + ep2 + ep3 **como estão** (272 slides no ep3). **Ignorar** o arquivo da "Antiga Desktop". |
| 5 | Modo história | Pode liberar a série com minigames ainda não portados como desafio "Vencer / Perder / Pular", com aviso de versão história. Save continua valendo depois. |
| 6 | Modelo do editor | Slide como unidade + **slide vinculado** (Nova Fala), Painel de Fala, Modo Roteiro. Editor roda no **PC** (Chrome/Edge); celular é para jogar/testar (QR). |
| 7 | Fontes | Substitutas livres (mesma métrica quando existir: Comic Relief, Carlito, Caladea, Arimo/Tinos, Selawik…), títulos decorativos viram imagem, relatório de textos que transbordam. Nunca hospedar fontes da Microsoft. |
| 8 | Controles no celular | Diálogo: tocar em qualquer lugar avança; 1º toque durante o typewriter completa a fala; pausa funciona em todo lugar. Minigames: labirinto com avatar arrastado (volta ao início se sair do caminho), Heli com ↑ ↓ Fogo na tela, Bird com o dedo controlando a altura, cirurgia do Salve com direcional virtual. No PC, teclado e mouse como antes. |
| 9 | Saves | SUB TESTE vira **um projeto, 3 capítulos, um save da série** (dinheiro e cartas atravessam). Carregar restaura tudo; Novo Jogo zera tudo. 3 slots + autosave + Continuar + código de save (texto comprimido) + export de arquivo. |
| 10 | Bugs do original | **Corrigir tudo** (saves, links mortos, 705/706, 243→284, 821→822, cirurgia índice -1, menus por ordem visual, passar a vez 1,25× + cura +5, RandomInt uniforme, nomes de cartas…). Interruptor "original" opcional só para balanceamento. |
| 11 | Scripts | JS/TS com API tipada (nomes em inglês, docs em pt-BR) + camada sem código. Guia Desenvolvedor oculta por padrão. |
| 12 | JANTAR | O amigo **autoriza** converter e publicar, e **quer criar no editor** → a camada sem código e o editor são requisitos reais, não extras. |
| 13 | Trabalho anterior | Pode reaproveitar tudo (MMM Creator do mmmweb, port web do CÃO, convenções do futbobo/woodventure/gamebobo). |
| 14 | Prazo | Sem prazo. **O importante é funcionar.** Qualidade e verificação acima de velocidade. |
| 15 | Licença | Engine **MIT**. Jogos e assets em repositório/pasta **privada separada** (aqui: `local/`, fora do git da engine). |
| 16 | Discord / janela / cheats | Descartar Discord RPC e WinLib (título, ícone, botão de tela cheia, prévia Open Graph no lugar). Cheats (U, Shift, U+Z) só no **modo dev**. |
| 17 | Portfólio | Só importam **SUB TESTE(), Salve a Pátria e JANTAR**. Ignorar NSDX, Juninho e os outros. Jogos de ação ficam fora do núcleo. |
| 18 | Verificações | Padrões: (a) erro no início do ep3 = bug, corrigir; (b) a partir de slide oculto, "Próximo" vai para o seguinte; (c) clicar no submarino reiniciar o Bird foi acidental; (d) manter encontros do labirinto do ep2 com opção de reduzir; (e) pode usar as artes melhores do `Sprites.pptx`. |
| 19 | Fidelidade × foco (12/10/2026) | Os jogos recriados **não precisam ficar 1:1** com o PowerPoint. Basta que as animações não sejam trocadas (a mesma animação no mesmo objeto, no mesmo momento) e que cada coisa tenha a **mesma finalidade**. Diferenças de pixel, fonte substituta, transição exótica aproximada etc. são aceitáveis. A ferramenta de fidelidade vira **checagem de sanidade** (detectar objeto faltando, posição/tamanho grosseiramente errados, animação/transição trocada, texto cortado), não meta de pixel. **O foco do projeto é: criar jogos novos, jogar os atuais e continuar produzindo-os na web** → o editor sobe de prioridade e pode começar em paralelo assim que o formato, o renderizador e o runtime estiverem estáveis. |
| 20 | ffmpeg e F5 (16/10/2026) | O Erick autorizou instalar o **ffmpeg** (pacote `ffmpeg-static` 5.3.0, GPL-3.0, só como ferramenta de build: roda como programa separado e nunca entra no site publicado nem no pacote portátil sem aviso de licença) para deixar a música mais leve (MP3/WAV → formato que toque no Android e no iPhone). E mandou seguir para a **F5** (slide vinculado / camada de visual novel). |
| 21 | Dependências (19/10/2026) | **Permissão permanente** para instalar/baixar pacotes e ferramentas que melhorem o projeto quando forem úteis (ex.: CodeMirror 6 autorizado para a guia Desenvolvedor da F6). Regras: preferir licenças permissivas (MIT/Apache/BSD; GPL só como ferramenta de build que não vai para o site), versão fixa, registro em `docs/DEPENDENCIAS.md`. |
| 22 | Nome na licença (19/10/2026) | A licença MIT da engine sai como **"Erick (EriLab)"**; o nome "Erick" pode aparecer nos docs públicos (entrada `nome-do-autor` da varredura de privacidade aceita pelo autor). Também liberadas pelo Erick as entradas `frases-genericas-de-interface` (4 frases de botão/regra que também aparecem num slide) e `rotulos-que-sao-palavras-comuns` (3 palavras comuns que são rótulos de falante, usadas como exemplo genérico). O Claude pode ser creditado pela contribuição (seção "Créditos" do README); o titular da licença continua sendo o Erick. |
| 23 | Nome do projeto (24/10/2026) | O projeto passa a se chamar **VNbobo** (no lugar do nome provisório "Novelo"), como os outros do Erick (futbobo, gamebobo). Tudo o que se vê muda (editor, player, pacote portátil, CLI, pacotes npm, docs); o que já está salvo no disco, no navegador ou num site publicado continua funcionando (saves, projetos, cofre, atualizações, sites antigos). Depois do rename: a 3ª rodada da caça a bugs; em seguida o Erick passa um jogo grande para o Claude produzir como teste. |
| 24 | Jogo grande de teste (24/10/2026) | O Erick passou um jogo grande (visual novel própria, fora do repositório) para o Claude produzir **no VNbobo** como **teste e vitrine** da engine: liberdade total para adaptar a história ao formato de visual novel; o foco é descobrir, produzindo, tudo o que a engine precisa ter (inclusive o que está "nas entrelinhas") e mostrar para outras pessoas o poder dela. Os recursos que faltarem entram na engine como recursos GENÉRICOS (fase F8 em diante), testados com dados sintéticos; nada do jogo entra no repositório. |

## Decisões menores tomadas pelo Claude com os padrões (revisáveis pelo Erick)

Perguntas que surgiram durante a F0 (PLANO_F0 §3). O Erick pediu para seguir com os padrões; se discordar de
alguma, é só dizer.

| Pergunta | Decisão adotada |
|---|---|
| Duração das 185 transições Morph sem `p14:dur` | Usar o `spd` do PowerPoint (0,5/0,75/1 s), não 2 s fixos. Reversível sem reimportar. |
| Perfis `subteste.json`/`salve.json` têm nomes estruturais dos jogos | Ficam no repositório durante a F0/F1; antes de publicar a engine, vão para `local/` (o catálogo já aceita caminho de perfil). |
| "Voltar ao menu inicial" do ep2/ep3 (firstslide com slide 1 oculto) | Vai para o launcher (endShow). |
| Enter/Espaço em slide de fala | Completam o typewriter antes de avançar (igual ao toque). |
| Minigames "desvie" do JANTAR no toque | Zona de início obrigatória (arrastar o dedo a partir dela). |
| Slides inalcançáveis do original (Salve 283/637, JANTAR 453/458) | 283 passa a ser alcançável pela correção do 243→284; 637/453/458 continuam fora do fluxo (eram cópias órfãs). |
| Tempo da cirurgia do Salve (tutorial 10 s × código 5 s) | Decidir na F3 com o módulo da cirurgia; padrão: manter 5 s (a barra animada também é 5 s) e corrigir o texto do tutorial. |
| 9 botões travados pelo `Dial` no ep1 | Mantidos inertes nos slides de fala (mesmo comportamento do original). |
| Meta da atualização do editor portátil (F7 U1 (a), 19/10/2026) | "Só o editor mudado" baixa **≤ 2,5 MB** (era 2 MB; com os ganchos da F7 ligados chegou a 2,21 MB) e o servidor do portátil sai sem JSDoc (licenças mantidas) → **2,10 MB** medidos no Edge, com folga para o CodeMirror da F6. Atualização (W18, 23/10): com a F6+F7 inteiras o servidor do portátil sai também sem espaços → **2.477.658 B** (quase no limite: a próxima mudança grande do editor revê a meta ou divide o pacote do editor). |
| Fim do último capítulo de um jogo feito no editor (W19, 25/10/2026) | Volta à **tela de título** (com o Continuar apagado como na W19). Projetos importados mantêm a regra antiga (slide 1 do capítulo 1, que nos jogos de PowerPoint é o menu). Vira opção do projeto na F8.04. |
| Teclado numa apresentação comum (W19, 25/10/2026) | **Espaço, → e PageDown fazem o mesmo que o clique/toque** (próxima animação "Ao Clicar" ou próximo slide), como no PowerPoint; ← e PageUp voltam; **Enter** continua sendo o "confirmar" do slide. Nos slides de fala, Enter/Espaço seguem completando o typewriter antes de avançar. Entra na F8.07. |
| Formas do Slide Mestre nos PowerPoints importados (W19, 25/10/2026) | **Adiado.** Trazê-las exige tornar todo slide importado "vinculado" a um slide-base (muda a edição dos importados); nenhum dos jogos atuais precisa; hoje saem com aviso e os nomes. |
| Meta da atualização do portátil, revisão (W19, 25/10/2026) | Sobe para **≤ 3 MB** "só o editor mudado" (2,49 MB sem o guia; ~2,6 MB com o COMO_USAR.txt acompanhando cada versão). |
| 37 slides de labirinto inalcançáveis no SUB | Esperado até o módulo de labirinto (F2b); por ora o labirinto é um desafio pulável. |

## Ordem de trabalho (roadmap aprovado)

F0 Fundação → F1 Piloto ep3 no celular → F2a Série em modo história → F2b Minigames de verdade →
F3 Salve + JANTAR + acabamento → F4 Editor v1 (slide a slide) → F5 Camada de VN (slide vinculado) →
F6 Lógica sem código + scripts no editor → F7 Publicação e extras.

Detalhes de cada fase: seção 6 de `local/analise/analise-engine-vn.md`.

**Ajuste pela decisão #19:** a trilha do editor (F4 → F5 → F6) começa em paralelo com F1/F2 assim que
`format`, `render` e `runtime` estiverem estáveis (fim da F0), em vez de esperar o fim da F3. A F1/F2
seguem para o SUB TESTE() ficar jogável, mas sem caçar pixel: a régua é "mesma animação, mesma finalidade".
