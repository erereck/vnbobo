# Direção: regras para preservar

> O que não pode se perder, mesmo quando "seria mais fácil fazer diferente".
> Cada regra tem a origem (DECISOES = `docs/DECISOES.md`; análise = `local/analise/analise-engine-vn.md`).
> Quer quebrar uma regra? Registre a proposta e peça ao Erick — não decida sozinho.

## Produto

1. **O importante é funcionar.** Qualidade e verificação acima de velocidade (DECISOES #14).
2. **Jogar no celular Android é o alvo.** Testar sempre em Chromium móvel; paisagem obrigatória nos
   slides importados ("Gire o celular"); iPhone suportado quando sair de graça (DECISOES #1).
3. **Só três jogos importam:** SUB TESTE() (launcher + ep1–ep3 como estão), Salve a Pátria e JANTAR.
   Ignorar a "Antiga Desktop", NSDX, Juninho e jogos de ação (DECISOES #4, #17).
4. **Migração só de ida.** Nada de exportar de volta para .pptx (DECISOES #3).
5. **Modo história** é permitido: minigame não portado vira "Vencer / Perder / Pular", e o save
   continua valendo quando o minigame chegar (DECISOES #5).
6. **Corrigir os bugs do original** (saves, links mortos, 705/706, 243→284, 821→822, cirurgia índice −1,
   menus pela ordem visual, passar a vez 1,25× + cura +5, RandomInt uniforme, nomes de cartas). Um
   interruptor "original" só para balanceamento (DECISOES #10).
7. **Um projeto SUB TESTE, três capítulos, um save da série**; Carregar restaura tudo, Novo Jogo zera
   tudo; 3 slots + autosave + Continuar + código de save + arquivo (DECISOES #9).
8. **O amigo do JANTAR vai criar no editor**: a camada sem código é requisito real (DECISOES #12).
9. **Cheats só no modo dev**; Discord e WinLib descartados (DECISOES #16).

## Modelo e formato

10. **O slide é a unidade** de edição, navegação e save. Slide vinculado (F5) é opcional e explícito
    por ID (`inherits.from`), nunca "o slide de cima" (DECISOES #6; análise §4.3).
11. **IDs estáveis, nunca posição.** `ep1.s<sldId>`, `<slide>/<shapeId>`, assets por hash.
12. **Formato único e versionado** para importador, player e editor; mudanças incompatíveis só com
    migração. Saves antigos sempre abrem.
13. **Só coisas editáveis no formato** (texto estruturado, preset + ajustes, ações tipadas). O que não
    dá para editar vira imagem MARCADA como tal.
14. **Estado de jogo nunca vai para o projeto.**
15. **Nada é descartado em silêncio** na importação: vira aviso com código, `unsupported` ou
    `UnresolvedRef`, e aparece no relatório.
16. **Sem tradutor automático de VBA.** O VBA vai junto como referência; cada sistema é reescrito uma
    vez com a API pública (análise §4.5).

## Player

17. **Modo quiosque** por padrão: clique no fundo não avança; só botões, ações e tempo.
18. **Diálogo: tocar em qualquer lugar avança; 1º toque durante o typewriter completa a fala**; pausa em
    todo lugar (DECISOES #8). Em slide de fala, cliques no cenário herdado são ignorados.
19. **Pausa é sobreposição**: o slide congela e não reinicia ao voltar (a pausa do SUB é um slide do capítulo montado por cima — `Chapter.pauseSlide`).
20. **Erro numa ação é registrado e ignorado** — o jogo nunca trava por causa de uma macro quebrada.
21. **Semântica do PowerPoint preservada**: `next` pula ocultos a partir de visível e vai ao seguinte a
    partir de oculto; auto-avanço no que vier por último; overlays reiniciados na entrada; `lastViewed`
    pelo histórico; mesma faixa de música não reinicia.
22. **Alvos de toque ≥ 44 px** (o player amplia alvos de CLIQUE sem mudar o visual; hover nunca é ampliado). "Passar o mouse" = arrastar o
    dedo, com zona de início nos labirintos.
23. **Player pequeno e legível**, sem framework (TS + DOM/SVG/CSS). O renderer é o MESMO do editor.
24. **Controles dos minigames no celular** conforme DECISOES #8 (labirinto com avatar arrastado, Heli com
    ↑ ↓ Fogo, Bird com o dedo, cirurgia com direcional virtual). No PC, teclado e mouse como antes.

## Licença, privacidade e direitos

25. **Engine MIT; jogos e assets em `local/`** (privado, fora do git) (DECISOES #15).
26. **Nunca hospedar fontes da Microsoft/Monotype** — nem as embutidas no JANTAR. Só substitutas livres
    (DECISOES #7).
27. **Privacidade por padrão**: sem caminhos locais nos dados publicados, rascunhos ocultos inalcançáveis
    ficam de fora, fixtures de teste no repositório são sintéticas (nada de conteúdo dos jogos, fotos ou
    nomes de amigos).
28. **Originais são somente leitura.** Nenhuma ferramenta escreve na pasta dos jogos originais
    (caminhos no catálogo privado `local/games.json`).
29. **Hospedagem genérica**: o build roda em GitHub Pages, Vercel ou Cloudflare (DECISOES #2).
