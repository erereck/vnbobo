# @vnbobo/editor

Editor web do VNbobo, "tipo PowerPoint", para criar e continuar os jogos no PC (Edge/Chrome).
Especificação: [`docs/EDITOR.md`](../../docs/EDITOR.md) · plano: [`docs/PLANO_F4.md`](../../docs/PLANO_F4.md) ·
contrato e estado: [`CONTRACT.md`](./CONTRACT.md).

## Usar

Passo a passo completo, para quem cria jogos (Erick e o amigo do JANTAR): [`docs/COMO_USAR.md`](../../docs/COMO_USAR.md)
§2 (e §4 para o pacote portátil). Resumo, com os nomes que aparecem no editor:

- **Abrir:** no repositório, `npm run editor` (= `node packages/editor/launcher/vnbobo.ts`; monta o editor de
  novo sozinho quando o código mudou, `--rebuild` força); sem o repositório, dois cliques em `VNbobo.cmd` do
  pacote portátil (`npm run portatil` gera `local/dist/vnbobo-editor/VNbobo-portatil.zip`, com o player em dia e o
  guia `COMO_USAR.txt` dentro; mande junto a mensagem do `docs/COMO_USAR.md` §4.2).
- **Criar um jogo:** **Novo › Novela visual** › **Nome do jogo** › **Criar**.
- **Salvar:** **Ctrl+B** (atalhos do PowerPoint em português; **Arquivo › Opções › Teclado** troca para Ctrl+S).
- **Falas:** aba **Fala** (embaixo, ao lado de Anotações): **Enter** = próxima fala, **Shift+Enter** = quebra
  de linha, **Ctrl+1…9** = falante; **Jogo › Personagens**.
- **Escolhas:** selecione o botão › **Ctrl+K** › slide de destino › **OK**.
- **Variáveis:** **Jogo › Variáveis**; **Inserir › Rótulo de Variável** (`{Pontos}`); **Jogo › Configurações
  de Ação › Lista de ações (avançado) › Adicionar ação… › Mudar variável…**; condição no campo **Quando**.
- **Música:** **Inserir › Áudio** › aba **Reprodução › Reproduzir em Segundo Plano**.
- **Animações:** **Animações › Adicionar Animação ▾**; **Painel de Animação**.
- **Testar:** **F5** (capítulo) · **Shift+F5** (slide atual) · **Apresentação de Slides › Ver como Celular /
  Jogar no Celular** (QR; mesma Wi-Fi, rede do Windows como Privada; imagem ou som novo só aparece no
  celular depois de salvar).
- **Slide que passa sozinho:** **Transições › Intervalo › Após:** (o antigo "Avançar após").
- **Publicar:** **Jogo › Verificar Jogo**, depois **Jogo › Publicar** (ou **Arquivo › Publicar**) ›
  **Testar no navegador** · **Exportar .zip** · **Colocar na internet**.

## Rodar

```bash
npm run dev -w @vnbobo/editor
# abra no Edge:
#   http://localhost:5175/?project=local/subteste&chapter=ep3   (SUB importado em local/projects)
#   http://localhost:5175/?project=fixture/minimal              (fixture sintética do formato)
#   http://localhost:5175/                                      (tela inicial com os projetos)
```

O servidor local (`dev/project-server.ts`) só lê `local/projects/<id>/` e as fixtures e só atende o
próprio PC (endereço de loopback e `Host` local); as imagens saem do mesmo pipeline do `vnbobo build`
(cache em `local/.cache/editor/assets`). O servidor de desenvolvimento é para quem programa: quem não
usa terminal abrirá pelo lançador/pacote portátil (tarefa E02), que serve o BUILD de produção.

Atalhos: perfil "PowerPoint em português" por padrão (Ctrl+N negrito, Ctrl+S sublinhado, Ctrl+B
salvar…); o perfil "em inglês" fica em Arquivo › Opções (E03) — `docs/EDITOR.md` §3.6.

## Verificar

```bash
npm run gate -- editor --paths packages/editor   # typecheck + testes + prettier
npm run e2e -w @vnbobo/editor                     # fumaça no Edge sobre o BUILD DE PRODUÇÃO e uma cópia
                                                  # do projeto (ep3: Ctrl+D/Ctrl+Z medidos na página,
                                                  # teclas seguradas, faixa a 1280/1366, nada de texto
                                                  # interno no build; prints em local/.cache/editor/smoke/)
node packages/editor/e2e/smoke.ts --dev           # a mesma fumaça no servidor de desenvolvimento
node packages/editor/e2e/run-all.ts --rounds 3 --perf
                                                  # ACEITAÇÃO da F4 (E14): fumaça + roteiro de engenharia no ep3
                                                  # + jogo do zero + teclado/acessibilidade + as 5 tarefas
                                                  # dos novatos + pacote portátil, 3 rodadas, e as medidas de
                                                  # EDITOR §6 (mediana de 3); placar em local/.cache/editor/E14/
```

O teste com PESSOAS (o Erick e o amigo do JANTAR) e os registros manuais (QR num Android de verdade, hospedagem de
verdade, PC sem Node, pasta real do computador): [`docs/TESTE_COM_PESSOAS.md`](../../docs/TESTE_COM_PESSOAS.md).
