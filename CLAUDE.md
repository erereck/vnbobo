# Regras para agentes (Claude e afins)

Leia na ordem antes de mexer em qualquer coisa: `docs/DECISOES.md` → `docs/ARQUITETURA.md` →
`docs/FORMATO.md` → `docs/DIRECAO.md` → `docs/PLANO_F0.md` → `CONTRACT.md` do pacote em que você vai trabalhar.

## Inegociáveis

1. **Originais são SOMENTE LEITURA.** Nunca escreva, mova, renomeie ou "salve como" nada na pasta
   dos jogos originais (`.pptm`, `.ppsm`, pasta `Data`) — os caminhos estão em `local/games.json`.
   Abra só para leitura. Não abra o PowerPoint nem use COM/automação do Office.
2. **`local/` é privado** e fora do git: análise, protótipo, renders, catálogo `games.json`, projetos
   importados (`local/projects/<id>/`), builds (`local/dist/<id>/`), caches. Nada de lá vai para o
   repositório — nem em fixture de teste, nem em comentário, nem em snapshot.
3. **Fixtures de teste são sintéticas.** Nada de conteúdo real dos jogos (textos, nomes de amigos,
   imagens, músicas) dentro de `packages/` ou `tools/`. Testes com dados reais leem `local/` e usam
   `it.skipIf(!existsSync(...))`.
4. **Nunca hospedar/copiar/embutir fontes da Microsoft/Monotype** (Comic Sans, Arial Rounded, Calibri,
   Segoe, Trebuchet… nem as `.fntdata` embutidas no JANTAR). Só as livres de `@vnbobo/fonts`.
5. **Não instale dependências.** Tudo da F0/F1 já está instalado (`docs/DEPENDENCIAS.md`). Precisou?
   Registre em "Pedidos pendentes" e contorne. Nada de baixar navegadores (Playwright usa o Edge
   instalado: `channel: 'msedge'`) nem arquivos soltos da internet.
6. **Edite só o que é seu** (matriz de propriedade em `docs/PLANO_F0.md`). O formato
   (`packages/format/**`, CONGELADO para a onda 1), os barris (`src/index.ts`), `importer/src/context.ts`,
   `pkg/{zip,xml}.ts`, `test/support`, configs e `scripts/` são do **arquiteto de plantão**: precisou
   mudar? Escreva em "Pedidos" na SUA seção do `CONTRACT.md` e siga com um contorno. Só o arquiteto
   escreve em `docs/CONTRATO_MUDANCAS.md`.
7. **Não faça commit nem push** a menos que o Erick peça. Não altere `docs/DECISOES.md`.
8. **Antes de terminar (agente de tarefa):** `npm run gate -- <pacote> --paths <seus caminhos>` verde
   (typecheck do pacote + testes do pacote + prettier só dos seus arquivos). O portão GLOBAL
   (`npm run typecheck && npm test && npm run lint`) é do arquiteto e da T13. Formate só os seus
   arquivos (`npx prettier --write <seus caminhos>`), não o repositório todo.

## Convenções

- Docs e comentários em **pt-BR**; identificadores de código em **inglês**.
- TypeScript estrito, ESM, imports relativos com extensão `.ts`, sem `enum`/`namespace`/parameter
  properties (o Node executa o `.ts` removendo tipos). Pacotes consumidos pelo fonte (`exports` → `src`).
- Unidades do formato: pt, graus, ms; cores `#RRGGBB[AA]`; IDs estáveis (nunca posição de slide).
- Regras de arquitetura do Erick: simulação separada da renderização; constantes em config; RNG com
  semente (`createRng`); entrada como ações gravaveis; debug no F2; ciclo de vida de cena com limpeza
  total (`dispose()`); saves versionados com migrações.
- Erros: stubs lançam `NotImplementedError`; ações que falham em runtime são registradas e ignoradas.
- IDs são opacos (o prefixo é a origem, não a localização); referências a IDs: `forEachReference`.
- Semântica compartilhada mora no formato ou em referências implementadas do runtime
  (`resolveSequential`, `transitionDurationMs`, `iterationUnits`, `keyframeValue`…): use, não reescreva.
- Testes de `runtime/src/dom` começam com `// @vitest-environment happy-dom` (o padrão do pacote é Node).
- Código puro (format, geometry, verify, `runtime/src/core`, `render/src`) não usa Node; os
  `tsconfig.src.json` checam isso.
- Mobile-first: alvos de toque ≥ 44 px; testar pensando em Android/Chromium.
- Nada é descartado em silêncio na importação: aviso com código de `WARNING_CODES`.

## Onde estão as coisas

- Análise completa e relatórios: `local/analise/` (privado). Protótipo de referência:
  `local/prototipo/pptx2web.py` e `player_template.html`. Dumps: `local/extract/<key>/`. Renders do
  PowerPoint: `local/renders/<key>/sNNNN.png` (640×360; NNNN = posição 1-based contando ocultos).
- Catálogo dos jogos (caminhos dos originais): `local/games.json`.
- Fixture válida do formato: `packages/format/fixtures/minimal/`.
- Apoio de testes do importador (XML sintético → contextos): `packages/importer/test/support/context.ts`.

## Ao terminar uma tarefa, relate

O que foi feito, decisões tomadas (com motivo), números medidos (contagens vs. censo, tempos, pesos,
fidelidade), desvios do contrato e pendências — e atualize o `CONTRACT.md` do pacote.
