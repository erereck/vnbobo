# VNbobo

Engine web de visual novel **"tipo PowerPoint"**: importa jogos feitos no PowerPoint (`.pptm` com
VBA), roda no celular e no PC pelo navegador e tem um editor parecido com o PowerPoint para criar e
continuar os jogos (sem a duplicação de slides a partir da F5). Licença **MIT** (só a engine; os jogos e seus
assets ficam fora deste repositório).

> **O nome:** até 24/10/2026 o projeto se chamava **Novelo** (nome provisório); agora é **VNbobo**, como os outros do
> Erick (decisão #23). O que já existia continua funcionando: `npm run novelo -- …` (o nome antigo da CLI), as
> variáveis `NOVELO_*`, os projetos, saves, sites publicados, o cofre de tokens e os pacotes portáteis antigos (que se
> atualizam para o VNbobo). O id técnico do formato continua `novelo/1` (ver [docs/FORMATO.md](docs/FORMATO.md)); a
> lista do que manteve o nome antigo de propósito está em `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Situação (16/10/2026): **F0 a F4 feitas no que dá para conferir no PC** — formato, importador, player
> (celular e PC, offline por capítulo), minigames, CLI e o editor v1 (com a Fala v0). Os 3 jogos
> importados (SUB TESTE(), Salve a Pátria e JANTAR) rodam de ponta a ponta no Edge (PC e Android
> emulado). Falta pôr no ar, testar num Android de verdade e o teste com pessoas
> (`docs/TESTE_COM_PESSOAS.md`). W8: a música sai em AAC (`.m4a`) no build, com o ffmpeg do
> `ffmpeg-static` (o site do SUB caiu de 174 para 140 MB), e a **F5** (slide vinculado) está em
> andamento — o formato já está pronto, o resto nas tarefas de `docs/PLANO_F5.md`. Depois: F6 (lógica e
> scripts), F7 (publicação com 1 clique). Detalhes em [docs/ROADMAP.md](docs/ROADMAP.md).

## Só quero criar um jogo (sem programar)

Baixe o pacote portátil para Windows na página **<https://erereck.github.io/vnbobo/>** (ou direto nas
[Releases](https://github.com/erereck/vnbobo/releases)), extraia e dê dois cliques em `VNbobo.cmd`. O passo a passo
está no guia [docs/COMO_USAR.md](docs/COMO_USAR.md), seção 4.3.

## Começar

Passo a passo para jogar, criar no editor e publicar, sem jargão: **[docs/COMO_USAR.md](docs/COMO_USAR.md)**.
Os comandos rodam no terminal aberto na pasta do VNbobo (nada a instalar além do `npm install` inicial):

- **Jogar um jogo importado no PC:** `npm run vnbobo -- preview <jogo>` (`subteste`, `salve` ou `jantar`) →
  endereço `http://127.0.0.1:5173/` para abrir no Edge/Chrome (`--host` mostra também o do celular).
- **Abrir o editor:** `npm run editor` (o mesmo que `node packages/editor/launcher/vnbobo.ts`) → janela do
  Edge com o editor; projetos em `local/projects/`. Monta o editor de novo sozinho quando o código mudou.
- **Gerar o site de um jogo:** `npm run vnbobo -- build <jogo> --site-url https://<endereço final>/` →
  `local/dist/<jogo>/`, com o `PUBLICAR.md` (GitHub Pages, Vercel, Cloudflare).
- **O editor para quem não tem o repositório:** `npm run portatil` (o mesmo que
  `node packages/editor/launcher/package.ts`) → `local/dist/vnbobo-editor/VNbobo-portatil.zip` (abre com
  dois cliques em `VNbobo.cmd`; o zip leva o guia como `COMO_USAR.txt`, mas mande também a mensagem do
  guia §4.2).
- **Depois de atualizar o código:** `npm run build` (uns 10 s) monta de novo o player e o editor. O
  lançador e o pacote portátil já conferem sozinhos se a montagem está em dia; a prévia com
  `--player-dist packages/player/dist` usa a pasta como está.

## Jogar

Os sites dos 3 jogos já são gerados (`local/dist/<jogo>/`, privado) e falta só pôr no ar (guia §3).
Publicado, cada jogo é um link: abra no celular (Android, Chrome), toque em **"Toque para jogar"** e
gire o celular. No PC funciona com teclado e mouse. Antes de publicar, para jogar no PC:
`npm run vnbobo -- preview <jogo>`.

## Para quem desenvolve

Requisitos: Node 24+ (testado no 26), npm 11, Windows/macOS/Linux. Edge instalado para a ferramenta
de fidelidade.

```bash
npm install          # instala tudo (não há etapa de build dos pacotes)
npm run typecheck    # TypeScript estrito em todos os pacotes
npm test             # vitest
npm run lint         # prettier --check
npm run gate -- runtime   # portão de UMA tarefa (typecheck + testes do pacote + prettier dos seus caminhos)
npm run build        # monta o player (Vite + PWA) e o editor de produção
npm run editor       # lançador do editor (Edge em modo aplicativo)
npm run portatil     # pacote portátil do editor (.zip)
npm run vnbobo -- --help
```

Comandos da CLI:

| Comando                                | O que faz                                                                    |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| `npm run vnbobo -- import <jogo>`      | importa do catálogo privado `local/games.json` para `local/projects/<jogo>/` |
| `npm run vnbobo -- build <projeto>`    | gera o site estático em `local/dist/<projeto>/`                              |
| `npm run vnbobo -- preview <projeto>`  | servidor de prévia (abre no PC; `--host` para o celular)                     |
| `npm run vnbobo -- verify <projeto>`   | verificador de fluxo (links mortos, becos sem saída…)                        |
| `npm run vnbobo -- fidelity <projeto>` | compara cada slide com o render do PowerPoint                                |

## Estrutura

```
packages/
  format     o contrato: formato novelo/1 (tipos, validador, expressões, migrações)
  geometry   formas do PowerPoint → SVG
  fonts      fontes livres que substituem as da Microsoft
  render     desenha slides (DOM/SVG/CSS) — o mesmo no player e no editor
  runtime    o motor do jogo (navegação, ações, animações, saves, áudio, módulos)
  modules    os minigames (batalha de cartas, labirintos, Heli, Bird, cirurgia…)
  player     o app do jogador (Vite + PWA)
  importer   .pptm → projeto
  assets     imagens/mídia/fontes do build (sharp)
  verify     verificador de fluxo
  cli        linha de comando
  editor     o editor "tipo PowerPoint" (Vite + React + Fluent UI), lançador e pacote portátil
tools/fidelity  comparação visual com o PowerPoint (Edge + pixelmatch)
docs/          decisões, arquitetura, formato, direção, verificação, roadmap, planos e o guia de uso
local/         PRIVADO (fora do git): análise, protótipo, renders, projetos e builds dos jogos
```

## Documentação

- `docs/DECISOES.md` — decisões do Erick (obrigatórias)
- `docs/ARQUITETURA.md` — pacotes, fluxos, contratos, decisões técnicas
- `docs/FORMATO.md` — o formato `novelo/1`
- `docs/DIRECAO.md` — regras para preservar
- `docs/VERIFICACAO.md` — como verificar (testes, fidelidade, fluxo, celular)
- `docs/ROADMAP.md` — fases e estado; `docs/PLANO_F0.md`, `docs/PLANO_F2.md`, `docs/PLANO_F4.md` — tarefas
- `docs/EDITOR.md` — especificação do editor; `docs/COMO_USAR.md` — guia de uso
- `docs/DEPENDENCIAS.md` — dependências e licenças
- `CLAUDE.md` — regras para agentes

## Links

- [`docs/COMO_USAR.md`](docs/COMO_USAR.md) — guia de uso (jogar, editor, publicar, pacote portátil, problemas comuns)
- [`packages/editor/README.md`](packages/editor/README.md) — o editor (rodar, usar, verificar)
- [`docs/ROADMAP.md`](docs/ROADMAP.md) — fases e estado atual
- [`docs/DECISOES.md`](docs/DECISOES.md) — decisões do Erick
- [`CHANGELOG.md`](CHANGELOG.md) — o que mudou · [`LICENSE`](LICENSE) — MIT (só a engine)

## Créditos

- **Erick (EriLab)** — criador do VNbobo e dos jogos originais; direção, decisões de produto e testes.
- **Claude (Anthropic)** — escreveu quase todo o código, os testes e a documentação da engine sob a direção do Erick
  (Claude Code, com o Claude Opus 5.5 em fluxos de vários agentes).

A licença MIT está no nome do Erick (EriLab), o autor e responsável pelo projeto.

## Privacidade e direitos

Os jogos usam músicas e imagens de terceiros e fotos/nomes de amigos reais. Por isso **nenhum jogo,
asset ou dado real entra neste repositório**: tudo fica em `local/` (ignorado pelo git) ou num
repositório privado próprio. Fontes da Microsoft nunca são publicadas.
