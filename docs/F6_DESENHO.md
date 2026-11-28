# F6 — desenho: lógica sem código e scripts (proposta normativa)

> **Nota do rename (W19, 24/10/2026):** documento HISTÓRICO, escrito quando o projeto se chamava **Novelo** — o texto
> fica como estava. Hoje é **VNbobo** (decisão #23): `@novelo/*` → `@vnbobo/*`, `npm run novelo` → `npm run vnbobo`
> (o antigo continua), `Novelo.cmd` → `VNbobo.cmd`, `NOVELO_*` → `VNBOBO_*` (as antigas ainda valem), `/__novelo/` →
> `/__vnbobo/`, `window.__novelo*` → `window.__vnbobo*`. O que manteve o nome de propósito (o formato `novelo/1`, as
> chaves gravadas no navegador, o canal da atualização…): `docs/CONTRATO_MUDANCAS.md`, "W19 — rename".

> Par do `docs/PLANO_F6.md` (as tarefas). Este arquivo é o CONTRATO proposto da F6: tipos, semântica, interface e
> segurança. Ele NÃO muda o formato sozinho — o formato está congelado pela F5 até o fechamento dela. A L00 (arquiteto
> da F6) copia o §D2 para `packages/format` e para o `docs/FORMATO.md` (seção nova, §5.9), com testes, e registra no
> `docs/CONTRATO_MUDANCAS.md`. Divergência entre este texto e o código depois da L00 = vale o FORMATO (como sempre).
>
> Leia antes: `docs/DECISOES.md` (#11 JS/TS com API tipada + camada sem código; Guia Desenvolvedor oculta por padrão;
> #12 o amigo do JANTAR CRIA no editor; #19 o foco é criar jogos novos e continuar os atuais), `docs/FORMATO.md` §4.2,
> §5.1, §5.5–§5.7, §6, §8, §9, §10; `docs/EDITOR.md` §11 (Configurações de Ação, E11) e §13; a análise (privada)
> `local/analise/analise-engine-vn.md` §4.5 ("três camadas, um motor") e `local/analise/relatorios/jantar.md` §5.6,
> §5.13 e as recomendações 7–9.
>
> **Revisão W10** (engenharia + usuários) aplicada: pontos de avaliação também nas suspensões e no aborto, mudanças por
> diferença (§D3.1); contexto de expressão `trigger` (§D2.7); `ENGINE_ACCEPT` e os 13 lugares que validam (§D2.9 e
> PLANO_F6 §1.1); percursos de projeto e de expressões (§D2.1); `Slide.hud: 'show'` e HUD sem escrita de estado
> (§D2.3); `imageExpr` pela norma do `setImage {assetExpr}` (§D2.4); `VariableDef.itemTable` (§D2.6); `args`
> posicionais (§D2.8); aresta `rule` (§D4.1); nomes da interface (§D5 — "Gatilho" só para animação); HUD no palco e nas
> miniaturas (§D5.6); visibilidade da lógica (§D5.7); empacotar sem executar nada do projeto (§D7.6); ponte VBA (§D7.9).
> **Vocabulário:** neste arquivo "regra" (`Watch`) e "temporizador" (`SlideTimer`) são os nomes da interface; "gatilho"
> aparece só quando fala do gatilho de ANIMAÇÃO que já existe.

## D1. Princípios

1. **Três camadas, um motor** (análise §4.5): (1) ações e condições sem código, (2) componentes por formulário, (3)
   JS/TS para o Erick. As três gravam a MESMA coisa: dados do formato que o runtime executa e o verificador enxerga. Um
   componente é um gerador de objetos + ações comuns (não um tipo novo de motor); um script é um `GameModule` como os
   da engine (`@novelo/modules` é a prova de que a API basta).
2. **Evoluir, não reinventar.** Já existem e continuam a fonte da verdade: `visibleWhen`/`enabledWhen` (objetos),
   `if`/`when` em toda ação, `setVar`/`giveItem`/`removeItem`, `choices` com `enabledWhen`, `control label`/`textInput`,
   `prompt`, `save`/`load`/`checkpoint`/`retry`/`gameOver`, `Chapter.pauseSlide`, tabelas (`TableDef`, `table()`),
   módulos (`ModuleDecl`, `ModuleContext`), o `ACTION_CATALOG` e o construtor de condição do E11, o verificador em
   Worker do E13. A F6 acrescenta só o que falta (§D2), sempre como campo OPCIONAL.
3. **Sem `eval`.** Expressões continuam no interpretador do formato (`packages/format/src/expr`). Nada que o JOGADOR
   digita vira código. Scripts são código do AUTOR, empacotados no Publicar; o site publicado proíbe `eval`/`new
   Function` por CSP (§D7.6).
4. **Tudo que navega é visível.** Regras, temporizadores, HUD e "mostrar na sequência" geram arestas no grafo do
   verificador e selos na faixa de miniaturas (§D5.7). Scripts nunca navegam (mesma regra dos módulos: o resultado vai
   para `onWin`/`onLose`/`outcomes`, ligados no "Minigame deste slide").
5. **Palco nunca depende do caminho** (regra da F5): nenhum campo novo cria estado de palco escondido. Estado de jogo
   continua em variáveis e no mundo, no save.
6. **Saves não mudam.** `SAVE_FORMAT_VERSION` continua 1; nada da F6 entra no `SaveData` (decisão e custo em §D3.6).
7. **Mesma regra de entrega da F5:** guarda nos validadores (quem ainda não implementa RECUSA os campos novos com
   mensagem clara) + ordem das ondas (consumidores aceitam antes de qualquer produtor gravar).

## D2. Formato — campos novos (todos opcionais; nada de `novelo/2`)

### D2.1 Regras e temporizadores do slide e do capítulo (`Watch`, `SlideTimer`)

```ts
// packages/format/src/types/slide.ts (aditivo)
/** "Após N segundos" / "A cada N segundos" (FORMATO §5.9.1). */
export interface SlideTimer {
  /** Estável no slide (ULID curto do editor): log, editor e verificador citam por ele. */
  id: string;
  /** > 0. Contado no relógio do JOGO desde o FIM da transição de entrada (o mesmo início do `afterMs`). */
  afterMs: Ms;
  /** `true` = repete a cada `afterMs` enquanto o slide estiver na tela. */
  repeat?: boolean;
  /** Avaliada em cada disparo; falsa = este disparo não roda (o próximo, se `repeat`, continua contando). */
  when?: ExprSource;
  actions: Action[];
}

/** "Quando… ficar verdadeira" / "Quando estas variáveis mudarem" (FORMATO §5.9.2). */
export interface Watch {
  id: string;
  /** Dispara quando QUALQUER uma muda de valor (`valuesEqual` falso). Com `when`, só se `when` for verdadeira. */
  vars?: VariableName[];
  /** Sem `vars`: dispara na SUBIDA (falsa → verdadeira). Obrigatório se `vars` estiver ausente. */
  when?: ExprSource;
  actions: Action[];
}

export interface Slide {
  // …campos de hoje…
  timers?: SlideTimer[];
  watches?: Watch[];
  /** "Mostrar na sequência só quando…": falsa = a navegação SEQUENCIAL pula o slide (como um oculto). §D2.2 */
  showWhen?: ExprSource;
  /**
   * `'hide'` = o HUD do capítulo não aparece neste slide (título, cena, créditos). `'show'` = aparece MESMO num
   * slide com `module` (onde o padrão é oculto — o HUD cobriria as zonas de toque do minigame). §D2.3
   */
  hud?: 'hide' | 'show';
}

export interface Advance {
  // …onClick, afterMs, tapAnywhere, tapActions…
  /** "Só deixar avançar quando…" (o "Habilitado quando" do slide). §D2.2 */
  when?: ExprSource;
}

// packages/format/src/types/project.ts (aditivo)
export interface Chapter {
  // …campos de hoje…
  /** Regras do Capítulo: valem em TODOS os slides dele (ex.: "quando Vida ≤ 0 → Game over"). */
  watches?: Watch[];
  /** HUD do capítulo (§D2.3). */
  hud?: { slide: SlideId };
}
export interface Section {
  // …slides, hidden…
  /** CÓPIA de `Slide.showWhen` (como `hidden`): a navegação sequencial decide sem carregar o pedaço. */
  conditional?: Record<SlideId, ExprSource>;
}
```

Validação (`schemas.ts`) e integridade (`checkProjectIntegrity`):
- `afterMs` > 0 e finito; `timers`/`watches` com `id` único NO slide (capítulo: no capítulo); `Watch` com `vars` OU
  `when` (os dois valem juntos); `vars` declaradas (integridade: erro, como variável inexistente num `setVar`).
- Expressões novas: `Watch.when`, `showWhen` e `Advance.when` por `checkExpr(…, 'trigger')` (sem `slideTime()` nem
  `rand()` — §D2.7); `SlideTimer.when`, `meter`, `imageExpr` por `checkExpr(…, 'game')`.
- `Section.conditional` = exatamente os `showWhen` dos slides da seção (integridade confere, como `hidden`). O formato
  exporta `syncSectionCopies(section, slidesById)` (deriva `hidden` E `conditional`); o editor troca o `syncHidden`
  por ela nas 12 chamadas (PLANO_F6 L01) — senão Ctrl+D, mover entre seções, recortar/colar ou excluir um slide com
  `showWhen` deixam a cópia divergente e a integridade recusa gravar.
- Percursos de SLIDE: `forEachAction`/`childActionLists` visitam `timers[].actions`, `watches[].actions` — site
  `slide.timer:<id>`, `slide.watch:<id>`; `forEachReference`/`remapIds` cobrem as ações deles; `collectWorldTargets`
  vê `visible()`/`textOf()` em `showWhen`, `Advance.when`, `Watch.when`, `SlideTimer.when`.
- Percursos de PROJETO (novos — `forEachReference(slide)` não vê o capítulo): `forEachProjectReference(project, fn)` e
  `remapProjectIds(project, map)` cobrem `start`, `pauseSlide`, `hud.slide`, `onEnd` e as ações de `Chapter.watches`
  (site `chapter.watch:<id>`); o editor usa no excluir/mover/redirecionar slide e no `sanitize` do Publicar (hoje as
  referências de capítulo são tratadas à mão e o `sanitize` só vê os slides).
- Percurso de EXPRESSÕES (novo): `forEachExprSite(project | slide, fn(source, kind: 'expr' | 'template' | 'varName',
  where))` visita TODO `ExprSource`/`TemplateString`/`VariableName` — os de hoje e os novos (`Watch.vars`,
  `Watch.when`, `SlideTimer.when`, `showWhen`, `Advance.when`, `meter.*`, `imageExpr`, `Chapter.watches`). Usos,
  renomear e excluir variável (editor), `logic.*` (verificador) e `exprTargets` (`walk.ts`) passam a usá-lo — hoje cada
  um tem a SUA lista escrita à mão.
- Quem usa os helpers (verificador, editor, importador) ganha tudo sem código novo; ninguém reescreve um percurso.

### D2.2 Condições do slide

- **`Slide.showWhen`** ("Mostrar na sequência só quando…" — o nome diz o alcance): avaliada no momento da navegação
  SEQUENCIAL (`next`/`prev`, auto-avanço, "tocar em qualquer lugar" → `next`, `first`/`last`). Falsa = o slide é
  pulado exatamente como um oculto (`resolveSequential` ganha um predicado opcional `skip(slideId)`; a função continua
  PURA — o runtime passa a avaliação). `goto`, `call`, `return`, `lastViewed`, `load`, `retry` e `?slide=` ENTRAM no
  slide mesmo com a condição falsa (a navegação explícita é intenção do autor — pergunta 6 do plano); por isso a janela
  Link (Ctrl+K) marca esses slides e o verificador informa `logic.linkIntoConditional`. Oculto + `showWhen`: o oculto
  vence. Todos pulados até o fim: `Chapter.onEnd`, como hoje. **`showWhen` falso NÃO muda a regra "`next` a partir de
  oculto = o seguinte, mesmo oculto"** (`project-index.ts:62–80`): um slide com `showWhen` falso em que se entrou por
  `goto` NÃO conta como oculto — só `Section.hidden` conta.
- **`Advance.when`** ("Só deixar avançar quando…"): com ela falsa, o toque de "qualquer lugar" com tudo completo NÃO
  roda `tapActions` (o ▶ pulsa, o mesmo retorno visual do JANTAR 214 da W7) e o auto-avanço espera (reavaliada a cada
  mudança de variável/mundo/visitados — por isso NÃO aceita `slideTime()` nem `rand()`, que mudam sem "mudança"; o
  validador recusa com "use um temporizador"). Com `afterMs` e a condição falsa no fim do tempo, o runtime registra um
  `warn` 1× (o jogo não trava em silêncio). Botões, escolhas e ações continuam funcionando — é só o AVANÇO do slide.
  Uso típico: "o hub só deixa seguir depois de visitar os 3 lugares" (`visited(a) and visited(b) and visited(c)`).
- Objetos: nada muda (`visibleWhen`/`enabledWhen` já existem e já são avaliados pelo runtime e pelo render — o que
  falta é a INTERFACE, §D5.3).

### D2.3 HUD do capítulo (placar, dinheiro, vida, mochila — sem copiar slide)

`Chapter.hud = { slide }` aponta um slide comum (normalmente oculto, numa seção "HUD"; `kind: 'system'`) que o player
monta como **camada fixa por cima de todos os slides do capítulo**, menos os que têm `Slide.hud = 'hide'` e os slides
com `module` (padrão oculto: o HUD cobriria as zonas de toque do minigame — `controls(…, { layout: 'split' })` ocupa a
tela) que não tenham `Slide.hud = 'show'`.

- É a mesma máquina da pausa sobreposta (`Chapter.pauseSlide`, FORMATO §5.6), com outra regra de toque: o HUD fica
  POR CIMA do slide e POR BAIXO da pausa/menus/cartões do player.
- **Toque**: só objetos do HUD com interação (`on.click`/`on.hover`) recebem toque; o resto do HUD é transparente (o
  toque passa para o slide de baixo). Num slide `tapAnywhere`, tocar num botão do HUD NÃO conta como "qualquer lugar".
- **Navegação** pedida por uma ação do HUD parte do slide de BAIXO (como na pausa); `call`/`return` seguem a pilha.
- **Ciclo**: montado na 1ª entrada de um slide do capítulo que o mostra (e depois de `load`/`retry`/`startChapter`),
  mantido entre slides (não é desmontado a cada troca, não entra na transição nem no Morph); `onEnter` do slide do HUD
  roda a CADA montagem — logo é reaplicado a cada carregamento: **ali só vale o que não muda estado** (animação,
  som, `show`/`hide` de objetos do próprio HUD); `setVar`/`giveItem`/`removeItem`/`save`/`load`/`checkpoint`/navegação
  no `onEnter` do HUD = `logic.hudOnEnterWrites` (ERRO no verificador — a inicialização vai para o valor inicial da
  variável); a timeline dele roda na montagem; `advance`, `module`, `challenge`, `choices`, `timers` e `watches` do
  slide do HUD não valem (o verificador avisa `logic.hudIgnoredField`). `Slide.hud = 'hide'` esconde (sem desmontar).
- **No editor** (§D5.6): o HUD é desenhado no palco Normal e nas miniaturas com o MESMO render, como os objetos
  herdados do layout (não selecionáveis), para que "o que você vê no editor é o que o celular mostra" (EDITOR §0 regra
  3) continue verdade.
- **Atualização**: rótulos (`{Placar}`), barras (`meter`), `visibleWhen`, `enabledWhen` e `imageExpr` do HUD são
  reavaliados quando variáveis ou mundo mudam (o mesmo `refreshViews` de hoje).
- Saves: nada (o HUD é derivado das variáveis). Offline por capítulo: o pedaço do slide do HUD entra no download.
- Por que não um layout da F5: o layout é da caixa de fala (vagas, falas), só existe em slide com `layout` e não cobre
  os slides da Fala v0, do JANTAR importado nem os criados pelo Ctrl+M; o HUD vale para qualquer slide do capítulo e
  reaproveita a sobreposição que o runtime, o render e o verificador já têm (trade-off em PLANO_F6 §6).

### D2.4 Controles ligados a variáveis

```ts
// packages/format/src/types/objects.ts (aditivo)
export type ControlSpec =
  | { type: 'textInput'; /* …igual… */ }
  | { type: 'label'; text: TemplateString; style?: RunStyle }
  /** Contador/Barra (vida, tempo, progresso). */
  | {
      type: 'meter';
      value: ExprSource;
      max: ExprSource;
      /** Padrão 0. */
      min?: ExprSource;
      /** Para onde a barra cresce. Padrão `right`. */
      direction?: 'right' | 'left' | 'up' | 'down';
      fill: Fill;
      track?: Fill;
      /** Raio dos cantos (pt). */
      radius?: Pt;
      /** N segmentos (corações, pílulas); ausente = contínua. */
      segments?: number;
      /** Texto por cima (`"{Vida}/{VidaMax}"`). */
      label?: TemplateString;
      style?: RunStyle;
    };

export interface ImageObject {
  // …image, geometry…
  /** "Trocar imagem conforme…": expressão que dá um `AssetId` (16 hex). `null`/`""`/inválido = a `image` base (+ log 1×). */
  imageExpr?: ExprSource;
}
```

- `meter`: fração = `clamp((value − min) / (max − min), 0, 1)` (`max ≤ min` = 0 e aviso `logic.meterRange`); o render
  desenha `track` + `fill` recortado (o mesmo `inset()` de `clipInsetCss` do runtime) + `label`; `segments` arredonda
  para baixo por segmento. Reavaliado como o `label`; se a expressão chama `slideTime()` (§D2.7), a cada quadro.
- `imageExpr`: o BUILD precisa saber quais imagens podem aparecer. **Norma: a MESMA que o `packages/assets/src/plan.ts`
  já aplica ao `setImage { assetExpr }`** (imagem calculada em runtime → todas as imagens do projeto na maior caixa de
  alvo; imagens só de tabela = palco inteiro), com o próprio objeto como alvo. Hoje, sem código novo, as imagens SÓ de
  tabela já saem no tamanho do palco (corretas, só mais pesadas); para a caixa certa e para a imagem que também aparece
  pequena noutro lugar, a L04 acrescenta o objeto com `imageExpr` à 2ª passada do `plan.ts` (a lista `setImages`) —
  uma mudança pequena, com dono.
  O formato exporta `collectDynamicAssetIds(slide, project)` (as imagens possíveis de um slide por essa norma;
  `collectAssetIds(slide)` não muda de assinatura) e o player usa no "Baixar capítulo" (`player/src/offline.ts:296`
  hoje só baixa `collectAssetIds`) — senão o Inventário aparece com a imagem base sem rede. **Refinamento OPCIONAL**
  (dono: L04, em `assets/src/plan.ts`): restringir às IDs literais da expressão e às colunas `asset` (§D2.6) das
  tabelas citadas por `table(<id literal>, …, <campo literal>)`; expressão da qual não dá para saber = aviso
  `logic.imageExprAssets` e a norma geral.
- A F6 resolve também a pendência do E14 no render: Campo de Texto com itálico/sublinhado do `style`.

### D2.5 Componentes (metadado do formulário, inerte no jogo)

```ts
export interface ObjectBase {
  // …
  /** Componente do editor (§D6). O RUNTIME IGNORA: joga os objetos/ações gerados como quaisquer outros. */
  component?: { type: string; version: number; params?: JsonObject; part?: string };
}
```

- **L00 (18/10):** `params` ficou PLANO no formato (`ComponentParams`: primitivos JSON ou listas deles) — um tipo
  recursivo dentro de `SceneObject` estourava o `Immutable<SceneObject>` do editor (TS2589); vale o FORMATO §5.9.6.
- Na raiz do componente (um grupo): `type` (`choice`, `keypad`, `meter`, `inventory`…), `version` do gerador e `params`
  (SÓ o que não dá para ler das partes: quantidades, disposição, escolhas do formulário sem objeto visível). Nos
  filhos: `part` (`key-1`, `display`, `ok`…), para regenerar mantendo o estilo que o autor mexeu parte a parte —
  **e `type`/`version` repetidos da raiz** (correção final da L00: o validador exige os dois em TODA marca; ex.
  `{ type: 'counter', version: 1, part: 'value' }`; vale o FORMATO §5.9.6).
- **Toda referência** (slide, objeto, variável, tabela, asset, faixa) mora nos DADOS gerados (ações, expressões,
  controles); **os TEXTOS e as CORES também** (o texto de um botão é o texto da forma). O formulário RELÊ tudo isso das
  partes ao reabrir: o autor que muda o texto de uma opção direto no palco (o natural) vê o texto novo no formulário, e
  "OK" sem mexer não muda nada. Assim `forEachReference`, `remapIds`, renomear variável, excluir slide com
  redirecionamento, colar e editar no palco continuam corretos sem caso especial. Sem guarda: um player antigo ignora o
  campo e joga igual.
- Reabrir é como o SmartArt/Gráfico do PowerPoint: guia contextual **Componente** (Editar Componente…, Converter em
  Formas) e o menu do botão direito; o duplo clique CONTINUA editando o texto da forma (o gesto que o editor já tem,
  inclusive dentro de grupo — `canvas/tools/select.ts`, `canvas/pick.ts`). "Converter em Formas" tira o `component` e
  deixa os objetos comuns.

### D2.6 Tabelas com colunas tipadas

```ts
export interface TableColumn {
  name: string;
  type: 'number' | 'string' | 'boolean' | 'list' | 'asset' | 'slide' | 'track';
  description?: string;
}
export interface TableDef {
  // …id, file, key?, description?, origin?
  columns?: TableColumn[];
}
```

- Formas normativas do arquivo (as duas existem no SUB): objeto por chave (`{ "<chave>": { "<campo>": valor } }`) ou
  lista de objetos com `key`. O editor preserva a forma do arquivo que abriu.
- Tabelas continuam SOMENTE LEITURA no jogo (estado mutável = variáveis; trade-off em PLANO_F6 §6). `columns` é
  inerte para o runtime; o verificador confere tipos (`logic.tableType`) e referências (`slide`, `asset`, `track`).

```ts
// packages/format/src/types/project.ts (aditivo, inerte — sem guarda)
export interface VariableDef {
  // …name, type, initial, scope, max, aliases, description…
  /** Só em lista: "os itens desta lista são as CHAVES da tabela X" (o Inventário grava; a grade mostra "Itens de"). */
  itemTable?: TableId;
}
```

- `itemTable` é o que deixa o amigo NÃO digitar código: "Dar item"/"Tirar item"/"tem o item" viram um seletor dos
  itens da tabela (com miniatura) em vez de uma expressão entre aspas; sem `itemTable`, o seletor mostra os itens já
  usados no projeto para aquela lista. O verificador acusa `logic.itemUnknown` (literal de item que não é chave da
  `itemTable` da lista) — hoje um erro de digitação faz a imagem do inventário sumir em silêncio. Renomear a tabela
  troca o `itemTable` (L05); integridade: tabela existente e só em variável do tipo lista.

### D2.7 Funções e ações

- `GAME_FUNCTIONS` + `slideTime()`: ms desde o FIM da transição de entrada do slide, no relógio do JOGO (0 durante a
  transição; a pausa congela). Serve à barra de tempo do QTE (`meter value: max(0, 5000 − slideTime())`).
- **Onde vale** (contextos do `checkExpr`): `game` (como hoje) aceita `slideTime()` — `meter`, rótulos `{…}`,
  `visibleWhen`/`enabledWhen`, `imageExpr`, `SlideTimer.when` (esses entram na lista "a cada quadro" do §D3.3). O
  contexto novo **`trigger`** = `game` SEM `slideTime()` nem `rand()`, usado por `Watch.when`, `Slide.showWhen` e
  `Advance.when`: as regras dependem de MUDANÇAS (variáveis/mundo/visitados) e o tempo muda sem "mudança" — `Watch.when
  'slideTime() > 3000'` nunca dispararia e `Advance.when 'slideTime() > 2000'` num slide com auto-avanço TRAVARIA o
  jogo. Mensagem: "use um temporizador (Após/A cada N segundos)".
- **Guarda**: `slideTime` entra em `F6_FUNCTIONS` — sem `ENGINE_ACCEPT` o validador recusa a chamada com a mensagem da
  F6. (Só "função desconhecida" não bastaria: dentro do repositório, entre a L00 e a L02, o validador já conheceria a
  função e o runtime não.)
- `SaveAction.label?: TemplateString`: o nome do slot ("Parque", "Cassino") — o "nome do local" do ponto de save do
  JANTAR (`jantar.md` §5.6). Sem `label`, o de hoje (capítulo · seção).
- `runScript { module, fn, args? }` (existe e hoje só registra "scripts ainda não existem") passa a ser normativo
  (§D2.8).

### D2.8 Scripts do projeto (contrato do arquivo)

- `ModuleDecl.entry = "scripts/<arquivo>.ts"` (ou `.js`) — já validado; o `novelo build` JÁ empacota cada um em
  `game/scripts/<id>.js` (`bundleScriptModule`, rolldown do Vite) e lista em `BuildManifest.scripts`; a prévia da CLI
  também (`server-preview.ts`). Falta o player carregar (L04) e o runtime chamar (L02).
- **Exportação padrão** = um `GameModule` (`onEnter`/`onTick`/`onExit`/`devWin`, `title`) OU uma FÁBRICA `(ctx) =>
  { tick?(dt), exit?(), devWin?() }` — o mesmo `defineGame` do kit: estado novo a cada execução (variável de módulo
  vazaria de uma entrada para a outra — `modules/src/kit/define.ts`).
- **Exportações nomeadas** = funções para a ação `runScript` (na interface: **"Executar macro:"**, o nome do
  PowerPoint): `(api: ScriptApi, ...args: JsonValue[]) => void | Promise<void>` — os `args` são POSICIONAIS, como o
  formato já grava (`RunScriptAction.args?: JsonValue[]`, `types/actions.ts:357`); a versão anterior deste desenho
  dizia `JsonObject` e estava errada. O editor lista `arquivo.função` das exportações e monta um formulário de
  argumentos pelos TIPOS dos parâmetros (JSON só em "avançado"). `ScriptApi` = o subconjunto de `ModuleContext` sem
  quadro nem entrada: `vars`, `table`, `rand`, `audio`, `ui` (`message`/`prompt`/`toast`), `log`, `obj`/`find`/`all`
  do slide atual (mesmos limites do hospedeiro: posição na VISÃO). A lista de ações espera a promessa (`runScript` já é
  ponto de suspensão — §D3.1).
- **Ligar o módulo ao jogo** é interface, não JSON: o modo Slide das Configurações de Ação ganha **Minigame deste
  slide** (módulo, Se vencer (e ao pular), Se perder, Outros resultados — os literais de `ctx.go.end('…')` que o
  editor extrai do script —, Checkpoint), gravando o `ModuleRef` de hoje.
- **Nunca navega** (nem módulo, nem função): resultado de módulo = `ctx.go.end(…)`; função que precisa decidir grava
  uma variável e a lista segue com `if`. Erro: registrado (com arquivo:linha) e ignorado; `onEnter` que lança = módulo
  PULADO (regra do kit, DIRECAO #20) — e o log DIZ por quê: `ctx.obj('X')` sem o objeto vira `objeto "X" não existe
  neste slide` em pt-BR (o 1º contato do Erick não pode ser um minigame que some calado).
- **Imports**: `import type { … } from 'novelo'` (apagado no build; tipos do §D7.3); valor só de `'novelo/kit'` (o kit
  puro dos minigames, empacotado junto) e de arquivos RELATIVOS `.ts/.js/.mjs` resolvidos DENTRO da pasta `scripts/`
  (sem `../` para fora, sem query `?raw/?url/?worker/?inline`, sem `.css`). Qualquer outro import (pacote do npm,
  `@novelo/runtime`, URL) = erro do build em pt-BR. Sorteio só por `ctx.rand` (o `Math.random` quebra replay e save:
  aviso `script.mathRandom` no editor).

### D2.9 Guarda da F6

`validateSlide`/`validateSectionFile`/`validateProject`/`assertValid*` RECUSAM por padrão os campos com efeito no jogo
(`Slide.timers`, `watches`, `showWhen`, `hud`; `Advance.when`; `Chapter.watches`, `hud`; `Section.conditional`;
`ImageObject.imageExpr`; `control.type: 'meter'`) e as chamadas a `slideTime()` (`F6_FUNCTIONS`), com a mensagem "este
projeto usa a lógica da F6 (…) — atualize o Novelo". `validateProject` ganha opções (hoje não tem — e o projeto passa
a ter campos da F6). O formato exporta **`ENGINE_ACCEPT` (`{ f5: 'accept', f6: 'accept' }`)** e TODO lugar que valida
usa a constante, nunca um literal: são 13 lugares (runtime, player, CLI ×2, editor ×7 — inclusive o PUT da rota `fs/`
e o "Jogar no Celular" do editor — e o importador ×2), com dono e marco em PLANO_F6 §1.1. O verificador não valida.
Inertes sem guarda: `component`, `TableDef.columns`, `VariableDef.itemTable`, `SaveAction.label`. Padrão da guarda →
`accept` no fechamento da F6 (L11), como a da F5.

### D2.10 O que NÃO entra (e por quê)

| Ideia | Por que não |
|---|---|
| Tabelas que mudam em jogo | estado do jogo = variáveis (save simples e migrável); listas + `table()` cobrem deck/inventário/loja |
| "Ao clicar" novo | já existe (`on.click`/`on.hover`, link de trecho) |
| `once` nas regras | a subida (falsa → verdadeira) já não repete enquanto a condição continua verdadeira; "uma vez por partida" = uma variável (o estado iria para o save) |
| "Quando desabilitado, ao tocar: mensagem" no objeto | a porta trancada se faz com Se/Senão + Mensagem (sem toque morto); a seção Lógica avisa "desabilitado = tocar não faz nada"; volta se o teste com pessoas pedir |
| Variáveis locais de slide | complica save/carga e o verificador; os componentes criam variáveis de capítulo com descrição ("do teclado da porta") |
| Linguagem visual de blocos (Scratch) | a lista de ações com "Se/Senão" em blocos (§D5.4) é a mesma coisa no vocabulário do PowerPoint; um 2º editor visual seria uma 4ª camada |
| Tipo `map`/objeto em variável | listas + tabelas bastam aos 3 jogos e aos padrões do JANTAR; volta com um caso real |

## D3. Runtime — semântica (normativa depois da L00)

### D3.1 Quando as regras rodam (`Watch`; na interface "Regras do Slide" / "Regras do Capítulo")

1. **Mudanças por DIFERENÇA, não por instrumentação.** Em cada ponto de avaliação o núcleo compara um instantâneo raso
   de `state.vars` com o do ponto anterior (os valores são TROCADOS, nunca mutados — `giveItem`/`removeItem` criam
   lista nova; no modo dev os valores são congelados para provar) e dois contadores de versão: o do MUNDO
   (`show`/`hide`/`setText`/`setImage`/`setPos` incrementam) e o dos VISITADOS. Hoje há 13 escritas diretas
   `state.vars[…] =` em 3 arquivos (`core/actions.ts`, `core/save.ts`, `dom/game-runtime.ts`: ações, campo de texto,
   `ctx.vars.set`, `setVar` do modo dev, correções de save); instrumentar cada uma faria uma escrita nova esquecida
   virar regra que não dispara, sem erro. Custo: 11 variáveis no SUB — desprezível (200 condições = 0,09 ms p95).
2. **Pontos de avaliação**: (i) FIM de cada lista de ações de nível mais alto (inclusive as das regras e dos
   temporizadores); (ii) **ANTES de cada suspensão** da lista (`wait`, `message` modal, `prompt`, `save`,
   `runScript`, `startModule`, `challenge`); (iii) quando a lista é **ABORTADA** (o slide saiu — hoje a navegação
   acumulada é descartada); (iv) fim de cada quadro de módulo que mudou variável; (v) a entrada do slide (depois da
   linha de base). O trecho SÍNCRONO entre suspensões continua atômico: "Somar 1; Somar 1" com "Quando Placar = 2"
   dispara UMA vez; "Vida −10; mensagem modal 'Ai!'" dispara "Vida ≤ 0 → Game over" ANTES da mensagem; "…; esperar 5
   s" não atrasa a regra 5 s.
3. **O conjunto de mudanças é GLOBAL** (um por partida) e consumido pelo 1º ponto de avaliação que vier, de qualquer
   lista: com duas listas em paralelo (Ao Entrar com espera + um clique), as mudanças de uma não se perdem nem disparam
   duas vezes.
4. Candidatas: as regras cujas DEPENDÊNCIAS cruzam as mudanças (`vars` listadas; senão `freeIdentifiers(when)`;
   `visible()`/`textOf()` dependem do mundo, `visited()` dos visitados — `calledFunctions`). Ordem: as do CAPÍTULO
   (na ordem do array), depois as do SLIDE.
5. Disparo: `vars` = algum valor mudou (`valuesEqual` falso) E `when` verdadeira (se houver); só `when` = SUBIDA
   (falsa na última avaliação, verdadeira agora).
6. **Acumulador de navegação**: no ponto (i), as ações da regra rodam como se acrescentadas ao FIM da lista que
   terminou — MESMO acumulador ("vale a última", com aviso no log), então a navegação acumulada só acontece depois das
   regras. Nos pontos (ii)–(iv), a regra roda como uma lista de nível mais alto PRÓPRIA (seu acumulador); se ela
   navegar, a lista suspensa é ABORTADA (como um temporizador que navega faz hoje).
7. Cascata: as mudanças feitas por uma regra são reavaliadas, até `RUNTIME_CONFIG.watchCascadeLimit` (8) rodadas;
   cada regra dispara no máximo 1× por cascata; estourou = para e registra erro (o verificador avisa antes:
   `logic.watchSelfTrigger`).
8. Linha de base (sem disparo): regras do SLIDE na entrada (antes do `onEnter`, então o `onEnter` PODE disparar); do
   CAPÍTULO em `startChapter`, `newGame`, `load`, `retry` e no 1º slide do capítulo. Carregar um save NÃO dispara
   (pergunta 5 do plano). Consequência registrada: uma regra do capítulo "Quando Placar ≥ 3" com o Placar JÁ ≥ 3 vindo
   da série nunca dispara no capítulo — por isso o "venceu com 3 pontos" do amigo é LOCAL (Se/Senão no slide de
   resultado), e as Regras do Capítulo ficam para condições que começam falsas ("Vida ≤ 0 → Game over").
9. Na sobreposição de pausa (loja, deck) as mudanças valem e as regras rodam; navegação de uma regra ali fecha a pausa
   (FORMATO §5.6). Durante uma transição, a avaliação espera a entrada.
10. O runtime emite `GameEvent 'trigger'` a cada disparo e, para cada regra/`Advance.when` avaliada falsa, o que ela
    espera (`{ id, waiting: "Placar ≥ 3", now: { Placar: 2 } }`) — o painel F2 da prévia mostra (§D5.7).

### D3.2 Temporizadores

Relógio do JOGO (a pausa congela; `?still=` e o modo de fidelidade não contam), começando no fim da transição de
entrada (o mesmo instante do `afterMs`); `repeat` reagenda a partir do disparo, mas **não dispara de novo enquanto a
lista anterior DELE ainda roda** (um `afterMs` de 16 ms com uma lista que espera não empilha listas); saída do slide
cancela todos; um módulo rodando não para os temporizadores do slide. Cada disparo é uma lista de nível mais alto
(§D3.1). Independente do `afterMs` (os dois podem coexistir; o que navegar primeiro vence, como hoje).

Na interface os dois aparecem num controle SÓ, o que o amigo já usa (E11: "QTE com advTm → Transições › Avançar › Após
2 s"): **"Avançar após N s para: [Próximo slide ▾ | Slide… | Fazer ações…]"** — "Próximo slide" é o `advance.afterMs`
de hoje; "Slide…"/"Fazer ações…" gravam o 1º temporizador sem `repeat` nem `when` (é ele que o controle mostra). Os
demais temporizadores ficam em "Regras do Slide › Mais…". Os 13 QTE do JANTAR (`afterMs` → slide de falha logo a
seguir, dependente da ORDEM dos slides) abrem como "Avançar após 2 s para: Próximo slide (<título do seguinte>)".

### D3.3 `showWhen`, `Advance.when`, HUD, `meter`, `imageExpr`

- `showWhen`: `resolveSequential(index, from, dir, { skip })`, com `skip(id)` = `Section.conditional[id]` avaliada no
  estado ATUAL (síncrono — por isso a cópia na seção). Pré-carga: os candidatos seguintes são pedidos em ordem até o
  1º que não pula (`preload.slidesAhead` conta só os que vão aparecer).
- `Advance.when`: consultada no pipeline do toque/confirmar (o mesmo do "1º toque completa") e no fim de cada passo do
  `afterMs`; falsa = espera; reavaliada nas mudanças (§D3.1).
- HUD: §D2.3; o render recebe uma camada `hud` (como `overlay`), o teste de toque do jogo consulta a camada do HUD
  antes do slide, só por objetos com interação.
- `meter`/`imageExpr`/rótulos/`visibleWhen`/`enabledWhen`: reavaliados no `refreshViews` (já existe para
  `visibleWhen`); os que usam `slideTime()` (só nos contextos do §D2.7) entram numa lista "a cada quadro" (o resto, só
  quando algo muda).

### D3.4 Scripts no player e na prévia

- O player importa `game/scripts/<id>.js` (do `BuildManifest.scripts`, mesma origem, `import()` dinâmico) antes do
  1º slide que usa o módulo (pré-carga junto com os pedaços) e registra o `GameModule` com o ID do projeto — o mesmo
  caminho dos módulos da engine (`GameOptions.modules`). Nunca carrega script por parâmetro de URL (`?modules=` só
  escolhe builtins).
- A prévia do editor recebe os módulos de script de um carregador injetado (rota do servidor local, §D7.5).
- `runScript`: o host chama a exportação `fn` com `(ScriptApi, ...args)`; espera a promessa; erro = log + segue.
- Pendência G6 (8) da W5 entra aqui: o módulo pode ser montado ANTES da transição de entrada (o objeto que o
  `onEnter` mexe não "pula" no 1º quadro) — opção por módulo (`GameModule.mountBeforeTransition?: boolean`, aditivo na
  API; padrão `false` = o comportamento de hoje).

### D3.5 Erros e console

Toda falha (expressão inválida, asset inexistente no `imageExpr`, script que lança, cascata estourada) segue a regra
de hoje: registrada e ignorada (DIRECAO #20). Para o console do editor (§D7.4) o runtime emite `GameEvent { type:
'log', level, message, source? }` com `source` = `{ slide, site }` (ação/regra/temporizador) ou `{ script, line, column }`
(pilha do erro mapeada pelo mapa de código da prévia), e `{ type: 'trigger', id, slide|chapter, waiting?, now? }`
(disparos e o que está esperando — o painel F2 da prévia e o Console).

### D3.6 Saves e replay

Nada da F6 vai para o save: temporizadores recomeçam do zero ao carregar; a "última avaliação" das regras é
recalculada (linha de base) — por isso carregar não dispara. Custo aceito: um save feito 4 s dentro de um QTE de 5 s
recomeça os 5 s (o mesmo que acontece hoje com o `afterMs` e com módulos). Replay (`InputEvent` gravados) continua
determinístico: regras e temporizadores derivam do estado e do relógio do jogo; sorteios só pelo RNG com semente (e
`rand()` não entra em condição de regra — contexto `trigger`, §D2.7).

## D4. Verificador — regras novas, grafo e mapa

### D4.1 Arestas novas no grafo de fluxo (`buildFlowGraph`)

| Origem | Aresta | `via` / `site` |
|---|---|---|
| temporizador | navegação das ações | `timer` (condicional se `when` ou `repeat` com `if`); site `slide.timer:<id>` |
| regra do slide | idem | `watch`, sempre condicional |
| regra do capítulo | de TODO slide do capítulo, `passive`, com o campo PRÓPRIO `rule: ChapterId` (o `FlowEdge.overlay` é `SlideId` e o código o trata como o slide da sobreposição — `graph.ts:64`, `:556–588`; não reaproveitar) | `watch` |
| HUD | de todo slide do capítulo que mostra o HUD (`overlay` = slide do HUD, `passive`) | via da ação |
| `showWhen` | quem chega por sequência ganha arestas para o slide E para o seguinte que não pula (condicionais) | `next`/`auto`/`tap` |
| `Advance.when` | as arestas de toque/auto ficam condicionais | — |
| script | `startModule`/`runScript`: o grafo assume TODOS os resultados declarados (como hoje com `moduleOutcomes: 'all'`) | — |

### D4.2 Regras (códigos de `VERIFY_CODES` + título/explicação no `FINDING_TEXT` do editor)

| Código | Sev. | Quando | Origem |
|---|---|---|---|
| `flow.tapAnywhereMenu` | aviso | slide `tapAnywhere` com `choices` ou com 2+ objetos navegando por clique para 2+ destinos diferentes (tocar fora dos botões avança em silêncio) | ADIADO da F4 (E11 (1)); modelo `editor/src/actions/lint.ts` |
| `anim.clickGroupInDialogue` | aviso | grupo "Ao Clicar" da timeline num slide `tapAnywhere` (o toque não dispara grupos `click` — FORMATO §5.1) e sem `afterMs` que o alcance | ADIADO da F4 (editor (10)) |
| `text.smallOnPhone` | info, 1 por slide | texto com altura < 12 px CSS no celular de referência 800 × 360 (palco 960 × 540 → ×0,667) | ADIADO da F4 (editor (10), E12 (6)); a prévia já confere o slide da tela (`preview/legibility.ts`) |
| `logic.varUndeclared` | erro | expressão/modelo/controle cita variável não declarada (hoje só o editor recusa, `exprProblem`) | novo |
| `logic.varNeverWritten` | info | variável lida (condição, rótulo, barra) e nunca escrita (ação, campo, `prompt`, módulo — pelos `reads/writes` RESOLVIDOS com os padrões da config, `BuiltinModule.vars(config)`, pedido aos minigames —, correção de save) e com valor inicial constante | novo |
| `logic.varNeverRead` | info | variável escrita e nunca lida (idem, módulos pelos padrões) | novo |
| `logic.conditionConstant` | aviso | condição que só depende de literais/variáveis nunca escritas: sempre verdadeira/falsa (ex. `showWhen` sempre falsa = slide que a sequência nunca mostra; `Advance.when` constante falsa = slide que trava) | novo |
| `logic.watchSelfTrigger` | aviso | regra cujas ações escrevem uma variável de que ela mesma depende sem condição que a desligue (cascata) | novo |
| `logic.hudCoversUi` | aviso | objeto do HUD com interação cobrindo um objeto `ui`/escolha de um slide do capítulo, ou as zonas de toque de um módulo num slide com `hud: 'show'` (o HUD rouba o toque) — pelas caixas no palco | novo |
| `logic.hudIgnoredField` | info | slide do HUD com `advance`/`module`/`challenge`/`choices`/`timers`/`watches` (não valem no HUD) | novo |
| `logic.hudOnEnterWrites` | erro | `onEnter` do slide do HUD com ação que muda estado (`setVar`, `giveItem`, `removeItem`, `save`, `load`, `checkpoint`, navegação) — roda a cada montagem e seria reaplicada a cada carregamento (§D2.3) | novo (revisão) |
| `logic.itemUnknown` | aviso | literal de item em `giveItem`/`removeItem`/`has(L, "…")` que não é chave da `itemTable` da lista `L` (a imagem do inventário sumiria em silêncio) | novo (revisão) |
| `logic.linkIntoConditional` | info | link explícito (`goto`/`call`) para um slide com `showWhen`: o link ENTRA mesmo com a condição falsa (§D2.2) | novo (revisão) |
| `logic.imageExprAssets` | aviso | `imageExpr` cujos assets possíveis não dá para saber (§D2.4) | novo |
| `logic.meterRange` | aviso | `meter` com `max ≤ min` constante | novo |
| `logic.tableType` | aviso | célula fora do tipo da coluna; `slide`/`asset`/`track` inexistente | novo |
| `script.opaque` | info, 1 por módulo | módulo/função de script: o verificador não enxerga o que ele lê/escreve (o mapa marca o nó) | novo |

Regras de TEXTO de script (`eval`, `new Function`, `Math.random`, import proibido, navegação vinda do VBA) moram no
editor (§D7.3): o verificador é puro e não lê `scripts/`. Por isso ele recebe a opção `scriptVars`: `{ reads, writes }`
(os literais de `ctx.vars.get/set('…')` que o editor extrai dos scripts) ou `'any'` (padrão quando há script e ninguém
informou — a CLI), que DESLIGA `varNever*`/`conditionConstant` para as variáveis. Todos os percursos das regras
`logic.*` usam `forEachExprSite`/`forEachProjectReference` (§D2.1). Medida de tempo das regras novas: isolada e por
pares intercalados (PLANO_F6 regra 15 — o Verificar do SUB variou 356–1.049 ms em 9 rodadas).

### D4.3 Grafo do mapa (`buildMapGraph`, puro, no `@novelo/verify`)

Condensa o grafo de fluxo em BLOCOS: cadeias lineares (um slide com 1 entrada cujo anterior tem 1 saída) viram um nó;
arestas de pausa/HUD/regra do capítulo (`overlay`/`rule`/`passive`) ficam FORA do desenho (selos no nó: "abre a
pausa", "regra do capítulo"). Cada nó: `{ id (1º slide), slides[], chapter, section, kind (fala/menu/minigame/fim/oculto),
title (nome do slide ou 1º texto), findings: por código }`; cada aresta: `{ from, to, vias[], conditional, count,
label? (resultado de módulo, texto do botão) }`. Determinístico (mesma entrada = mesmo JSON). Medido no esboço desta
fase (heurística de cadeia linear sobre o `buildFlowGraph` real, sem pausa/passivas): **SUB 2.473 slides → 304 blocos /
840 arestas; Salve 820 → 164 / 396; JANTAR 1.042 → 139 / 233** (§D9).

## D5. Editor — interface (pt-BR, lugares onde um usuário do PowerPoint procuraria)

### D5.1 Mapa da faixa

| Onde | O quê | Comando (ID) |
|---|---|---|
| Jogo › Variáveis e Dados | **Variáveis** (grade, já existe o painel v1), **Dados** (tabelas em grade) | `game.variables`, `game.data` |
| Jogo › Interação | Configurações de Ação (modo Slide com Avançar após… para, Mostrar na sequência só quando, Só deixar avançar quando, **Regras do Slide**, Minigame deste slide), Ao Entrar/Sair, Recebe Toque, Escolhas (num slide sem botões: "Criar escolha…") | os de hoje + `game.slideRules` |
| Jogo › Projeto | Tela de Título, Músicas, **HUD do Capítulo (placar, vida, mochila)…** (dica "aparece por cima de todos os slides do capítulo"), **Regras do Capítulo…** | `game.hud`, `game.chapterRules` |
| Inserir › Jogo | Área de Toque, Rótulo de Variável, Campo de Texto + **Componentes ▾** (galeria) | `insert.component` (controle `galeria`) |
| guia contextual **Componente** (seleção num componente) | **Editar Componente…**, **Converter em Formas** (também no botão direito) | `component.edit`, `component.convert` |
| Transições › Ocultar Slide (botão ▾) e menu da miniatura | Ocultar Slide (existe), **Mostrar na sequência só quando…**, **Ocultar o HUD do capítulo** | `slide.showWhen`, `slide.hideHud` |
| Design › Formatar Plano de Fundo | caixa **Ocultar o HUD do capítulo** (o análogo do "Ocultar gráficos de fundo" do PowerPoint, que o editor não tem) | `slide.hideHud` |
| Exibir › Modos de Exibição | Normal, Classificação de Slides, **Mapa do Jogo**; Slide Mestre ganha a entrada **HUD do Capítulo (aparece em TODOS os slides)** | `view.map` |
| Formatar (painel) | seção **Lógica**: "Visível quando…", "Habilitado quando…" (com o aviso "desabilitado = tocar não faz nada"), "Trocar imagem conforme…" (imagem) | `FORMAT_SECTIONS` |
| Desenvolvedor (oculta; Exibir › Mostrar › Guia Desenvolvedor) | Código: **Editor de Scripts** (Alt+F11, o atalho do Visual Basic do PowerPoint), Novo Script ▾, Console; Inspecionar: JSON do Objeto (existe) | `dev.scripts`, `dev.newScript`, `dev.console`, `dev.rewriteMacro` |

Nomes: **"Gatilho" continua SÓ o gatilho de animação** (Painel de Animação "Gatilho: <objeto>", Painel de Seleção
"Gatilho de animação"); as regras usam "Regras do Slide/do Capítulo" e ícone próprio. Cada comando novo tem
`keywords` com as palavras do usuário (PLANO_F6 §1.2), conferidas no teste de vocabulário (PLANO_F6 Anexo B).

A aba Jogo já tem 8 grupos: o arquiteto do editor confere a 1280 × 650 e a 1366 × 768 sem rolagem (fumaça do E03)
antes de aceitar grupos novos; o padrão é pôr o novo em menus dos grupos existentes ("Projeto ▾").

### D5.2 Variáveis e Dados em grade

- **Variáveis** (o painel do E11 vira grade, sem perder nada dele): colunas Nome · Tipo · Valor inicial · **Vale para**
  (Jogo todo / Este capítulo ▾ com o nome do capítulo — o `scope`; "Escopo" é jargão) · Capacidade (listas) · **Itens
  de** (listas: a tabela de itens, `itemTable`) · Descrição · Usos (número clicável → lista de lugares, pelo
  `forEachExprSite` — inclusive `Watch.vars`, barras do HUD e Regras do Capítulo) · **Valor agora** (só com a prévia
  aberta: o valor do jogo, editável — o `Game.setVar` do modo dev). Teclado de planilha (setas, Tab, Enter, F2, Esc, Ctrl+Z dentro da história), ordenar,
  filtrar ("sem uso", "do capítulo X"), colar várias linhas do Excel/Sheets (TSV) = várias variáveis numa entrada.
  Renomear grava `aliases` e troca os usos (comando do E11, já completo).
- **Dados** (Jogo › Dados): lista de tabelas + a tabela aberta. Colunas tipadas (§D2.6): número, texto, sim/não, lista
  (fichas), **imagem** (miniatura + seletor dos assets do projeto, ou importar), **slide** (`SlidePicker`), **música**.
  A coluna-chave fica fixa à esquerda. Inserir/excluir/reordenar linhas e colunas; colar TSV/CSV; importar `.csv`.
  "Usos da tabela" (expressões `table("id", …)` e configs de módulo que citam a tabela, ex. `cardTable`). Renomear a
  tabela/coluna troca os usos LITERAIS (primeiro/terceiro argumento de `table()`, chaves conhecidas das configs) e
  lista os que não dá para trocar (expressão montada). Gravação: `data/<id>.json` pela serialização canônica, na
  forma do arquivo (objeto por chave ou lista com `key`).
- Exemplo real (SUB, cópia): as 4 tabelas vindas dos `.lab` — `cartas` 66 linhas × 4 campos, `inimigos` 17 × 3, `loja`
  5 × 2 (lista com `key: name`), `tipos` 10 × 1 — abrem e gravam iguais byte a byte sem edição.

### D5.3 "Visível quando" / "Habilitado quando" / "Trocar imagem conforme"

Seção **Lógica** no Formatar (ponto de extensão `FORMAT_SECTIONS`, guias de forma, imagem, controle): três campos com o
construtor do E11 (`actions/condition.ts`: variável · operador · valor; "tem o item" com o seletor de itens — §D2.6,
nunca aspas; "visitou o slide"; expressão livre) + "Testar agora" (avalia com os valores iniciais, ou com os da prévia
aberta). "Habilitado quando" traz o aviso fixo "desabilitado = tocar não faz nada — para avisar o jogador, use Se/Senão
com uma mensagem" (a porta trancada não pode ser um toque morto). No palco, uma camada mostra um selo "ƒ" nos objetos
com condição (contorno tracejado quando a condição está falsa com os valores atuais); o Painel de Seleção ganha o
ícone (selo pelo `SELECTION_ROLES`, arquivo `panes/selection/roles-logic.tsx`, ícone diferente do "Gatilho de
animação"). Com vários objetos selecionados, a condição vai para todos numa entrada (inclusive "Selecionar Semelhantes
em Todos os Slides" do E06). Caminho de referência: 9 cliques e só o "3" digitado (PLANO_F6 Anexo A.3).

### D5.4 Regras, temporizadores e "Se/Senão" (Configurações de Ação — evolução do E11)

- Modo **Objeto** (o caminho mais comum do amigo — "Somar 1" num botão que JÁ tem link): abaixo de "Hiperlink para" e
  das outras opções, duas CAIXAS independentes que combinam com a opção escolhida sem virar lista: **☑ Mudar variável:
  [Somar ▾] [1] em [Placar ▾]** e **☑ Dar item: [▾]** (padrões: a 1ª variável/lista; o item pelo seletor do §D2.6). O
  modo simples reconhece a lista "[`setVar`?] [`giveItem`?] [a ação da opção]"; o resto vai para **"Mais ações
  (lista)"** (o antigo "Lista de ações (avançado)" — o critério da fase não passa mais por uma opção chamada
  "avançado"). "Tocar som" continua uma opção, como o E11 fez (PLANO_F6 §6.1).
- Modo **Slide**, abaixo de Ao Entrar/Ao Sair:
  - **Avançar após N s para: [Próximo slide ▾ | Slide… | Fazer ações…]** — o controle que o amigo já conhece (§D3.2);
    dica fixa "para o tempo de um desafio (QTE) use 'Slide…'".
  - **Mostrar na sequência só quando…** (nota "um link para este slide entra mesmo assim") e **Só deixar avançar
    quando…**.
  - **Regras do Slide**: à vista só "+ Quando [condição]"; em **Mais…** (divulgação progressiva): "+ A cada N
    segundos", "+ Quando [variáveis] mudarem", "+ Outro temporizador (Após N segundos)" — cada uma com a MESMA lista de
    ações do E11.
  - **Regras do capítulo que valem aqui** — bloco só leitura com as frases e "Editar Regras do Capítulo…".
  - **Minigame deste slide**: módulo [▾], **Se vencer (e ao pular)**, **Se perder**, **Outros resultados** (nomes
    extraídos do script ou os `outcomes` do builtin), **Checkpoint** — grava o `ModuleRef` de hoje (fim do JSON do
    Objeto para ligar minigame).
- **Regras do Capítulo…** (Jogo › Projeto): a mesma lista para o capítulo; à vista "+ Após N segundos" e "+ Quando
  [condição]", o resto em Mais…. Uso típico: "Quando Vida ≤ 0 → Game over" (condição que começa falsa — §D3.1 item 8);
  "venceu com 3 pontos" é LOCAL (Se/Senão no slide de resultado), não regra do capítulo.
- **Executar macro:** (a ação `runScript`): lista `arquivo.função` das exportações e um formulário dos argumentos pelos
  tipos dos parâmetros; JSON só em "avançado" (§D2.8). Uma linha "Ignorada pelo jogo: <macro>" ganha o item
  **Reescrever em script…** (§D7.9).
- **Se/Senão em blocos**: a ação `if` (hoje uma linha com sublistas recuadas) aparece como bloco "Se [condição] …
  Senão …" com "+ Senão" e "Senão, se…" (um `if` dentro do `else`, desenhado plano); arrastar ações para dentro/fora do
  bloco; recolher. O JSON gravado é o MESMO `if` de hoje — os 249 `if` do SUB abrem e gravam iguais.
- Frases legíveis no estilo do E11: "Avançar após 5 s para: Falhou (slide 12)", "Quando Placar ≥ 3: Ir para:
  Vitória", "A cada 1 s: Somar −1 em Tempo".

### D5.5 Mapa do Jogo (`@xyflow/react` 12.12.0, MIT, já instalado — 59,7 KB gzip no UMD)

- Exibir › **Mapa do Jogo**: o `buildMapGraph` (§D4.3) e o layout em camadas próprio (condensação de ciclos +
  camadas pelo caminho mais longo + ordem por baricentro; sem dependência nova) num Worker SÓ, o do mapa
  (`src/map/map.worker.ts`, L09), que recebe os ACHADOS do Worker do Verificar já existente (E13, 22 KB gzip) em vez de
  rodar o verificador de novo.
- Nó = bloco (miniatura do 1º slide ao passar o mouse, título, nº de slides, selo do tipo); arestas com o rótulo do
  botão/resultado; condicionais tracejadas; cores dos achados do Verificar (beco sem saída, inalcançável, link quebrado,
  `flow.tapAnywhereMenu`…) com o MESMO texto do painel Verificar (`friendlyMessage`). Clicar = vai ao slide (a faixa e o
  palco seguem); duplo clique = abre o bloco (os slides dele em fila). Filtros: capítulo, seção, "só o que tem achado",
  "mostrar pausa/HUD/regras". Teclado: setas entre nós, Enter abre, leitura "Bloco: Parque, 12 slides, 3 saídas".
- O mapa é só VISÃO na F6 (editar ligações arrastando = F7 ou depois — pergunta 11 do plano).

### D5.6 HUD do Capítulo

Jogo › Projeto › **HUD do Capítulo (placar, vida, mochila)…**: cria (ou abre) o slide do HUD — numa seção "HUD"
oculta do capítulo, `kind: 'system'` — e grava `Chapter.hud`; o palco entra em **Editar HUD** (faixa amarela "Você está
editando o HUD do capítulo — ele aparece por cima de todos os slides", botão Fechar HUD), com o slide de baixo
desbotado como referência. Os componentes do §D6 vão ali como em qualquer slide.

- **WYSIWYG** (EDITOR §0 regra 3): fora do Editar HUD, o HUD aparece no **palco Normal e nas miniaturas**, desenhado
  pelo MESMO render (a camada que a L02 exporta), como os objetos herdados do layout da F5 — não selecionáveis; clicar
  num deles mostra "Isto é do HUD do capítulo — **Editar no HUD do Capítulo**" (o precedente é o "Este objeto vem do
  layout de jogo… Editar no Slide Mestre" de `layouts.commands.ts`). Respeita `hud: 'hide'`/`'show'` e o padrão dos
  slides de módulo. Sem isso o amigo põe objetos embaixo do placar sem saber.
- **Slide Mestre** (onde um usuário de PowerPoint procura "algo em todos os slides"): o modo Slide Mestre ganha a
  entrada **HUD do Capítulo (aparece em TODOS os slides)**; inserir Rótulo de Variável ou Contador num LAYOUT mostra a
  dica "isto só aparece nos slides com este layout — **Mover para o HUD**" (o layout não vale nos hubs nem nos
  minigames — §D2.3).
- **Ocultar** em cada slide: caixa **Ocultar o HUD do capítulo** em Design › Formatar Plano de Fundo (onde o
  PowerPoint tem "Ocultar gráficos de fundo") e no menu da miniatura (`slide.hideHud`); num slide de módulo, **Mostrar
  o HUD neste slide** (`hud: 'show'`). (A versão anterior punha isso em "Transições › Opções do Slide", grupo que não
  existe.)
- **Proteção**: a seção "HUD" aparece na faixa de miniaturas com o selo do HUD; excluir o slide do HUD pergunta "Isto
  apaga o HUD do capítulo" e limpa `Chapter.hud` na mesma entrada; Ctrl+D/mover/recortar nele ficam desabilitados com a
  dica.
- A prévia (F5) mostra o HUD. Projeto em migração: criar o HUD é mudança estrutural → pede **Concluir migração** com a
  explicação (EDITOR §8.4).

### D5.7 Ver a lógica sem a guia Desenvolvedor ("nada de mágica" para o amigo)

| Onde | O que aparece |
|---|---|
| Faixa de miniaturas e Classificação de Slides (`*.strip.tsx` — o ponto de extensão que a V06/V09 já usam) | selos por slide: ƒ (objeto com condição), ⏱ (temporizador / Avançar após… para), ↷ (Mostrar na sequência só quando…), ⛔ (Só deixar avançar quando…), ✦ (Regras do Slide), HUD (o slide do HUD); a frase no `title` e no leitor de tela |
| Palco e Painel de Seleção | o "ƒ" dos objetos (§D5.3); o HUD desenhado (§D5.6) |
| Configurações de Ação (modo Slide) | as frases de cada regra e o bloco só leitura "Regras do capítulo que valem aqui" |
| Janela Link (Ctrl+K) | os slides com "Mostrar na sequência só quando…" marcados ("o link entra mesmo assim") |
| Prévia — painel **F2** (Depuração, já existe e é para qualquer um) | os últimos disparos ("Após 5 s → Falhou") e o que está esperando ("esperando Placar ≥ 3 — agora 2"), pelo `GameEvent 'trigger'` (§D3.1 item 10) |
| Mapa do Jogo | selos "regra do capítulo", "abre a pausa/HUD"; arestas condicionais tracejadas |
| Console (modo dev, Erick) | tudo acima + `ctx.log` e erros de script |

## D6. Componentes por formulário

Inserir › Jogo › **Componentes ▾** abre a galeria; cada componente é uma janela de formulário que GERA dados comuns
(objetos, ações, `choices`, variáveis, slides de modelo), marca a raiz com `component` (§D2.5) e pode ser reaberta
pela guia contextual **Componente › Editar Componente…** ou pelo botão direito (o duplo clique edita o TEXTO, como no
PowerPoint). Reabrir relê referências, textos e cores das partes; regenerar mantém o estilo mexido parte a parte;
**Converter em Formas** deixa só os objetos comuns. Todos nascem com alvos ≥ 44 px no 800 × 360 (66 pt) e `ui` certo
num slide de fala (regra do E11). Caminhos de referência e orçamentos: PLANO_F6 Anexo A.

| Componente | Formulário (campos) | Gera (só o que o formato e o player JÁ têm, mais o §D2) |
|---|---|---|
| **Escolha** | opções (texto, destino ou ações, "disponível se", "mostrar se"), disposição (lista/grade), estilo, circular. O comando "Escolhas" de hoje (Jogo › Interação, que só ORDENA), num slide sem botões, oferece "Criar escolha…" (abre este formulário) | formas com `on.click` + `ui`, `Slide.choices` na ordem visual (`setChoices` do E11), `enabledWhen`/`visibleWhen`, `disabledColor` |
| **Teclado de senha** | nº de dígitos, senha certa (ou variável/tabela), **Ao acertar: ir para [slide ▾]** (uma escolha de slide; "mais ações…" opcional), **Ao errar: [mostrar "Senha errada" e limpar ▾]**, "mostrar dígitos" ou "•" | grupo com 0–9, ⌫, OK; variável de capítulo `<nome>_digitado` (texto, com descrição); ações `if len(v) < N: setVar v = v + "1"`; visor = `label "{v}"` ou N pontos com `visibleWhen len(v) ≥ k`; OK = `if v == senha …` + limpar. Alternativa "teclado do celular": `prompt { numeric, password }` (existe) |
| **Campo de Texto** | variável, dica, máx., número, senha, ao confirmar | `control textInput` (existe) + estilo completo (pendência do E14: itálico/sublinhado no render, cor no menu, duplo clique no rótulo) |
| **Contador** | variável ou expressão, modelo ("{Placar} pts"), estilo (pílula, só número, ícone + número) | `control label` (existe) dentro de um grupo com fundo |
| **Barra** | valor, máximo, mínimo, direção, cores, segmentos (corações), texto | `control meter` (novo, §D2.4) |
| **Temporizador / QTE** | duração, "ao esgotar" (ir para [slide] ou ações), alvo(s) que precisam ser tocados antes (ações de sucesso), barra de tempo visível | `Slide.timers` (novo — o mesmo temporizador que o "Avançar após N s para…" mostra, §D3.2) + `meter` com `max(0, D − slideTime())` (novo) ou a animação "Barra de tempo" (escala/limpar de D ms, já existe) + `on.click` nos alvos |
| **Inventário (grade)** | variável lista (ou criar, nome sugerido), **itens criados AQUI** ("+ Item: nome, imagem" — a tabela de itens embutida; Dados fica para quem quer), nº de casas, colunas, "ao tocar num item", **Abrir pela mochila no HUD** (marcado por padrão) | a tabela `data/<itens>.json` + `VariableDef.itemTable`; N casas; em cada uma `image` com `imageExpr: table("itens", at(Itens, k), "imagem")` + `visibleWhen: len(Itens) > k` + rótulo do nome. Modo "lugar fixo" (sem `imageExpr`): um objeto por item com `visibleWhen: has(Itens, "<item>")`. Com "Abrir pela mochila no HUD": o slide Mochila (com Voltar = `return`) e o botão no HUD (`call`) como PARTES do componente. "Dar/Tirar item" = `giveItem`/`removeItem` (existem, com `max`/`onFull`) escolhidos pelo seletor de itens — nunca aspas |
| **Deck / Loja** | tabela (com o editor de Dados), variável de dinheiro e da lista, máximo, textos | `ModuleDecl` `builtin:deck`/`builtin:shop` com `config` + o slide de modelo com os objetos pelos NOMES que o módulo lê (`names` da config — pedido ao arquiteto dos minigames: esquema `BuiltinModule.form`) |
| **Ponto de save** | o objeto (a "lixeira" do JANTAR), "abrir a tela de salvar" ou "salvar direto + aviso", nome do local, resumo | `on.click` = `menu save` ou `save { slot: quick, label }` (`label` novo, §D2.7) + `message`; opcional `checkpoint` |
| **Game over / Tentar de novo** | tela (nativa ou slide desenhado a partir do modelo), "Tentar de novo volta para" (último checkpoint / início da cena / último save), botão Menu | `gameOver { slide?, offerRetry }`, `checkpoint` no começo da cena, slide de modelo com `retry` e `menu title` (existem). O JANTAR tem 12 telas de derrota copiadas: viram 1 |
| **HUD do capítulo** | (§D5.6) | `Chapter.hud` + `Slide.hud` (novos) |

Fora da F6 (registrado): **Labirinto montado por papéis** (EDITOR §13; o módulo `maze` e o labirinto de hover por
dados já existem — o formulário fica para quando um jogo novo pedir).

## D7. Guia Desenvolvedor

### D7.1 Editor de código: Monaco × CodeMirror 6 (medido em 17/10/2026)

| | **Monaco** `monaco-editor` 0.57.0 | **CodeMirror 6** (`codemirror` 6.0.2 + `@codemirror/lang-javascript` 6.2.5) |
|---|---|---|
| Licença | MIT (deps `marked` 14.0.0, `dompurify` 3.4.15) | MIT (`codemirror` + 8 `@codemirror/*` + 4 `@lezer/*` + 4 utilitários = 17 pacotes, todos MIT) |
| No `node_modules` (`npm view … dist.unpackedSize`) | **101,7 MB** em 1.918 arquivos | **3,71 MB** somando os 17 pacotes |
| No site do editor (o que o navegador baixa) | `min/vs` (listagem do unpkg): núcleo 2,47 MB + bloco de 1,29 MB + CSS 391 KB + worker do editor 276 KB + **worker do TypeScript 7,03 MB** (um TypeScript 5 próprio, embutido) ≈ 11,5 MB minificados | `basicSetup` + JavaScript/TypeScript: **384 KB minificado / 128,7 KB gzip** (bundlephobia de `@codemirror/lang-javascript@6.2.5`; `codemirror@6.0.2` sozinho 373 KB / 118,8 KB) |
| Comparação com o editor de hoje | o JS principal do editor tem 2,91 MB (862,6 KB gzip, build de 16/10): Monaco ≈ 4× ele | ≈ 15 % dele (gzip), num bloco preguiçoso que só carrega com a guia Desenvolvedor |
| Autocomplete e erros | IntelliSense completo no navegador (o TS 5 do worker) — mas é OUTRO TypeScript (o repositório usa o TS 7 nativo) e precisa receber os tipos da API e as regras (`erasableSyntaxOnly`) à mão | sem serviço de linguagem no navegador: completar pela API tipada gerada (§D7.3) + nomes do projeto; erros de tipo pelo **TS 7 do repositório no servidor local** (`tsc --noEmit` de um script parecido com o Heli contra o `ModuleContext` real: **360–465 ms** por verificação, saída `arquivo(linha,coluna): error TS…` fácil de ler) |
| Tempo de carga | estimado 0,3–1 s para o núcleo + início do worker do TS (a medir pela L10 no build de produção) | estimado < 50 ms (a medir pela L10) |
| Celular/toque, leitor de tela | fraco no toque | bom (CM6 foi feito para toque e acessibilidade) |
| Pacote portátil do amigo (57,8 MB hoje) | +~3 MB zipado | +~0,13 MB |

**Padrão: CodeMirror 6** (pergunta 1 ao Erick). Motivos: ~27× menor no `node_modules` e ~30× menor no navegador
(minificado); um
TypeScript só (o TS 7 do portão — as mesmas regras do repositório); o Erick pode abrir a mesma pasta `scripts/` no VS
Code com IntelliSense completo (o editor gera o `tsconfig.json` e os tipos — §D7.3 — e recarrega quando o arquivo muda
no disco). Monaco seria a escolha se o editor de scripts precisasse funcionar SEM o servidor local (editor só no
navegador = F7): aí o TypeScript embutido compensa o peso. Até a dependência ser aprovada, a L10 entrega com o contorno
(§D7.8).

Pacotes do pedido (versões publicadas há ≥ 14 dias em 17/10/2026, `npm view … time`): `codemirror` 6.0.2,
`@codemirror/view` 6.43.13, `@codemirror/state` 6.7.6, `@codemirror/language` 6.12.4, `@codemirror/commands` 6.11.1,
`@codemirror/search` 6.7.2, `@codemirror/autocomplete` 6.20.3, `@codemirror/lint` 6.9.7, `@codemirror/lang-javascript`
6.2.5, `@lezer/javascript` 1.5.5, `@lezer/common` 1.5.3, `@lezer/lr` 1.4.10, `@lezer/highlight` 1.2.5 (+ `style-mod`,
`w3c-keyname`, `crelt`, `@marijn/find-cluster-break`, transitivas). Só no EDITOR; nada vai para o player.

### D7.2 A janela Editor de Scripts (Alt+F11)

Como o Editor do Visual Basic do PowerPoint (o Erick escreveu 2.463 linhas de BetterVB nele): sobreposição de tela
inteira com **Arquivos** (a pasta `scripts/` do projeto + "Módulos do projeto" = os `ModuleDecl` de script + **Referência
VBA** = `import/vba/` do projeto importado, SÓ LEITURA, como o Projeto VBA do VBE), o **editor** (abas por arquivo),
**Problemas** e **Console** embaixo e **Ajuda da API** à direita (a documentação pt-BR dos membros, a mesma do
autocomplete, com a seção "Do VBA para o Novelo" — §D7.9). Novo Script ▾: **Minigame (módulo)** (molde com a fábrica +
`onTick` que **roda num slide VAZIO**: usa `ctx.find` e cria o que falta por `clone` de uma forma padrão, mostra ↑ ↓ |
Fogo e termina em `win`/`lose` por toque/tempo — o 1º F5 do Erick nunca é um módulo pulado em silêncio), **Função para
"Executar macro"**, **Vazio**. Criar um módulo pergunta o nome e grava o `ModuleDecl` (`scripts/<nome>.ts`) numa
entrada de desfazer; "Usar neste slide" abre o **Minigame deste slide** (§D5.4) já com o módulo escolhido. Salvar (Ctrl+B/Ctrl+S do perfil) grava o arquivo pelo
`fs/` do servidor local (a rota já existe e é protegida — EDITOR §8.8). F5 dentro da janela = a prévia do slide que usa
o módulo.

### D7.3 API tipada, tipos no projeto e autocomplete

- Fonte da verdade: `runtime/src/core/modules.ts` (`ModuleContext`, `ObjectApi`, `InputApi`, `GameModule`) + o
  `ScriptApi` (§D2.8) + o kit (`novelo/kit`). `editor/src/code/api.generated.ts` (nomes, assinaturas e a documentação
  pt-BR de cada membro) pode ser DADO escrito à mão — o TS 7.0.2 do repositório só tem API `unstable` e não há
  empacotador de `.d.ts` instalado; um teste de tipos (`satisfies Record<keyof ModuleContext, …>`) quebra o portão se
  alguém mudar a API sem atualizar.
- No projeto, o editor grava (e regrava quando a versão da engine muda) `scripts/novelo.d.ts` e
  `scripts/novelo-kit.d.ts` (cabeçalho "gerado — não edite") e `scripts/tsconfig.json` (`strict`, `erasableSyntaxOnly`,
  `verbatimModuleSyntax`, `paths: { "novelo": ["./novelo.d.ts"], "novelo/kit": ["./novelo-kit.d.ts"] }`). **Como, sem
  dependência nova:** `tsc --declaration --emitDeclarationOnly` sobre `modules.ts` funciona (0,46 s, medido na revisão)
  mas gera 3 arquivos que importam `@novelo/format` (`JsonObject`, `JsonValue`, `PlayerPrefs`, `Rect`, `ObjectId`,
  `InputBinding`) — então um ACHATADOR próprio embute esses poucos tipos num `novelo.d.ts` autocontido (ou o arquivo é
  escrito à mão); o kit importa VALOR de `@novelo/runtime/core` (`createRng`), que o `.d.ts` declara como tipo. Nos dois
  casos um teste compila o Heli de aceitação contra o `.d.ts` GERADO (a medida do §D9 foi contra o FONTE). O build
  ignora os três (o `novelo/kit` de VERDADE é o código do kit, que o empacotador põe dentro do script); o VS Code os
  usa. Sem o empacotador (pacote portátil, §D9): scripts de UM arquivo, sem `novelo/kit` nem imports relativos — o
  Publicar diz isso em pt-BR em vez de falhar calado (pergunta 3).
- Autocomplete (CodeMirror `autocompletion`): membros de `ctx.`/`api.`/`ObjectApi`/`input.` pelo gerado; dentro de
  `ctx.obj('…')`/`find`/`all` os NOMES dos objetos dos slides que usam o módulo; `ctx.vars.get('…')` as variáveis
  declaradas; `ctx.table('…')` as tabelas (e os campos de `columns`); `ctx.audio.music('…')` as faixas; ações de
  entrada (`'up'|'down'|'confirm'…`); **sinônimos do VBA** (digitar `GotoSlide`, `Shapes(`, `.Visible`, `Wait`,
  `GetKeyPressed` sugere o membro certo com a nota da §D7.9). Meta: lista em ≤ 50 ms.
- Erros: ao parar de digitar (500 ms) e ao salvar, o servidor roda o TS 7 (`tsc -p scripts/tsconfig.json --noEmit
  --pretty false`) sobre a cópia em memória e devolve os diagnósticos → sublinhado + Problemas. Sem o TS 7 (pacote
  portátil, que não leva o binário nativo de 28 MB): só erros de SINTAXE pelo `module.stripTypeScriptTypes` do Node 26
  (0,57 ms por arquivo de ~25 linhas). Lints do editor sobre o texto, em pt-BR: `eval`/`new Function` (erro),
  `Math.random` (aviso), import proibido (erro, o mesmo do build) e **navegação** — `go.to`, `go.next`, `GotoSlide`,
  `SlideShowWindow`, `ActivePresentation` (erro: "scripts não navegam: termine com `ctx.go.end("saida")` e ligue
  "saida" a um slide em Minigame deste slide"). Sem esse lint o retorno seria o `TS2339` em inglês sobre um tipo
  anônimo (`Property 'next' does not exist on type '{ end…; win…; lose… }'`) — exatamente nas chamadas que o Erick
  MAIS usa no VBA (`GoToSlide` 76, `CurrentSlide` 74, `GoToNext` 12 — `vba_libs.md` F1).

### D7.4 Console

Aba **Console** (embaixo, no Editor de Scripts e na prévia): o `ctx.log` dos módulos/scripts, os erros do jogo
(`GameEvent 'log'`, com o slide/ação ou o arquivo:linha clicáveis — o mapa de código da prévia), os disparos de
regras e temporizadores, e uma linha de **expressão** que avalia na partida da prévia uma expressão da LINGUAGEM DO
FORMATO (`Placar + 1`, `has(Itens, "chave")`, `table("loja", "x", "price")`) e permite `Placar = 5` (vira `setVar` do
modo dev). Nada de JavaScript livre no console (seria `eval` na página do editor).

### D7.5 F5 com recarga do script

Salvar um script com a prévia aberta: o servidor empacota o módulo (o mesmo `bundleScriptModule` da CLI, rolldown do
Vite 8: **27–88 ms** e 769 bytes para um script de ~25 linhas parecido com o Heli; `transformWithOxc` 0,18 ms por
arquivo), a prévia importa a versão nova (`?v=<hash>`), troca o registro do módulo e **reentra o slide atual pelo
instantâneo de entrada** (o mesmo do autosave — variáveis e mundo de antes do `onEnter`); slide sem o módulo = só troca
o registro. Meta: salvar → jogando com o código novo em ≤ 1 s. Erro de sintaxe/tipo = a prévia continua com a versão
anterior e o Console mostra o erro. "Jogar no Celular" recebe o script pelo servidor da prévia da CLI (já empacota).
A rota do editor (`dev/scripts-route.ts`, montada nas listas de rotas do servidor e do pacote portátil) **não empacota
projeto sem confiança** (§D7.6) — nenhuma chamada ao Vite.

### D7.6 Segurança

| Risco | Decisão |
|---|---|
| Texto do jogador virar código | nunca: `prompt`/campo de texto só gravam variáveis; modelos (`{…}`) viram TEXTO; expressões pelo interpretador; o console só avalia a linguagem do formato |
| Script publicado com `eval` | CSP no `index.html` publicado: `script-src 'self'; object-src 'none'; base-uri 'self'` (hoje o site não tem script embutido — conferido no `local/dist/jantar/index.html`) → `eval`/`new Function` falham; o editor avisa antes (lint) |
| Script carregado de fora | só os do `BuildManifest.scripts`, mesma origem; nunca por parâmetro de URL; imports só relativos dentro de `scripts/` + `novelo/kit` (o build recusa o resto) |
| **Empacotar roda no Node** (projeto RECEBIDO; `novelo build`, Publicar do editor, prévia da CLI ao receber um GET de `/game/scripts/<id>.js`, rota da L10) | o Vite 8.3.4 resolve o PostCSS de forma ansiosa a partir de `root` e EXECUTA `postcss.config.*` do projeto (reproduzido na revisão); `root` = projeto também lê `.env*` (`VITE_*` vão para o bundle). Decisão: `css: { postcss: {} }`; `envDir` numa pasta temporária vazia; plugin `resolveId` que só aceita relativo `.ts/.js/.mjs` dentro de `scripts/` (sem query `?raw/?url/?worker/?inline`, sem `.css`) ou `novelo/kit`; o editor não empacota projeto sem confiança. Pedido URGENTE (PLANO_F6 §0), critério L04 (h), item da revisão adversarial L11 (f) |
| Script de um projeto RECEBIDO rodando no editor (mesma origem do servidor local, que aceita gravação com `X-Novelo-Editor`) | **confiança por projeto**: projeto com scripts que não foi criado neste PC pergunta uma vez "Este projeto tem scripts…" (lembrado no navegador, nunca no projeto); sem confiança, os módulos de script viram o cartão Vencer/Perder/Pular na prévia e o Editor de Scripts abre só para LER (pergunta 4). Endurecimento futuro: prévia num `iframe sandbox` (registrado em PLANO_F6 §8) |
| Saves de outros jogos | todos os jogos de `<usuário>.github.io` dividem a origem (FORMATO §10.2); um script pode ler o armazenamento deles. Aceito (o autor é o dono do site) e escrito no guia |
| Replay/determinismo | `ctx.rand` (com semente, no save); `Math.random` avisado |

### D7.7 O Heli como script (o roteiro do Erick)

O exemplo da análise §4.5 (~20 linhas) foi conferido CONTRA A API REAL nesta fase: com 3 ajustes (`ctx.` explícito,
`go.lose()` em vez de `go.to(...)` — módulos não navegam —, `h.child('Saida')!`) o arquivo passa no TS 7 estrito contra
`runtime/src/core/modules.ts` sem erro; `ctx.go.next()` dá `TS2339` — correto, mas em inglês e sobre um tipo anônimo,
por isso o lint pt-BR da §D7.3 vem antes. A versão de aceitação (L11) usa a fábrica (estado por execução),
`controls(…, { layout: 'split' })` (↑ ↓ | Fogo, DECISOES #8) e `novelo/kit` quando quiser (`createSpawner`,
`countdownText`), é ligada pelo **Minigame deste slide** (sem JSON do Objeto), é conferida contra o `.d.ts` GERADO e
pelo hospedeiro falso de `@novelo/modules/testing` com semente fixa.

### D7.8 Contorno sem a dependência nova

Enquanto o Erick não aprovar o CodeMirror: o Editor de Scripts usa uma caixa de texto monoespaçada com números de
linha, Tab/Shift+Tab, Problemas (do TS 7 no servidor) e a Ajuda da API como lista lateral clicável (insere o membro no
cursor) — tudo que não depende do CodeMirror (servidor, tipos, recarga, console, confiança) é entregue igual. Trocar a
caixa pelo CodeMirror depois é um arquivo (`code/surface.tsx`).

### D7.9 Do VBA para o Novelo (a ponte para o Erick)

As chamadas que o Erick MAIS usa no VBA são justamente as que um script não faz (navegar); sem ponte, o 1º retorno
seria um erro de tipo em inglês. A Ajuda da API ganha a seção abaixo (contagens = chamadas no código dos jogos,
`local/analise/relatorios/vba_libs.md` §4), o autocomplete usa a 1ª coluna como sinônimo e os lints do §D7.3 citam a
linha certa.

| VBA (uso) | No Novelo | Nota |
|---|---|---|
| `GoToSlide n` (76), `GoToNext` (12), `GoToPrev` (3) | no script, NÃO: `ctx.go.end('saida')` e ligar "saida" no Minigame deste slide; numa ação: Ir para / Próximo | scripts não navegam (o verificador e o Mapa veem todo destino) |
| `CurrentSlide` (74) | desnecessário: o script só vê o slide atual (`ctx.obj`/`find`/`all`); "onde estou" = uma variável | IDs estáveis, não números |
| `LastViewedSlide` | a ação Voltar (`return`) / Último exibido | — |
| `RefreshSld` (18), `GetSlideShow` (17) | desnecessário: o desenho é automático a cada quadro | — |
| `DeltaTime` (34) | o `dt` de `onTick(ctx, dt)` / `tick(dt)` (segundos) | relógio do jogo: a pausa congela |
| `Wait` (12), `ClearInterval(s)` (6) | `ctx.after(s, fn)` / `ctx.every(s, fn)` → `handle.cancel()`; numa ação: Esperar, temporizador | atrelados ao módulo, cancelados na saída |
| `GetKeyPressed` (34), `GetKey` (18) | `ctx.input.pressed('confirm')` / `ctx.input.held('up')` — por AÇÃO, não por tecla; toque por `ctx.controls({…})` | o celular não tem teclado |
| atalho de dev `vbKeyU` (7) | `devWin(ctx)` (o "vencer" do modo dev) | — |
| `GetCursorX/Y` (9/8), `CursorOnShape` (16) | `ctx.input.pointer()`, `ctx.input.tapped(obj)` | coordenadas do palco |
| `SetCursorPosition` (8) | não existe na web: mova o OBJETO (`obj.x`/`obj.y`, `obj.moveTo`) | — |
| `InCollision` (5) | `ctx.overlaps(a, b)` | — |
| `ShapeExists`/`ShapeExists2` (38) | `ctx.find('Nome')` (`null` se não existir) | `ctx.obj` lança, com a mensagem pt-BR |
| `Shapes("X").Visible`, `.Left`/`.Top`, `.TextFrame.TextRange.Text` | `ctx.obj('X').visible`, `.x`/`.y`, `.text` | posição na VISÃO |
| `CSS`/`ChangeText` (19/3) | `obj.text = …` | — |
| `RandomInt` (18), `Choice` (4), `Rnd` | `ctx.rand.int(a, b)`, `ctx.rand.pick([…])` | com semente (save e replay); `Math.random` = aviso |
| `LoadJson`/`SaveJSON` (24/24), `ReadFile`/`WriteFile` | `ctx.vars.get/set` (vai no save) e `ctx.table('id')` (dados fixos) | sem arquivos |
| `RunMacro` (13) | chamar a função (import relativo em `scripts/`) ou a ação Executar macro | — |
| `MsgBox` / `Avisar` | `await ctx.ui.message(t)` / `ctx.ui.toast(t)` | — |
| `InputBox` | `await ctx.ui.prompt(t, { numeric })` | — |
| música e sons | `ctx.audio.music(id)`, `ctx.audio.sfx(id)` | — |

**Reescrever em script…** (`dev.rewriteMacro`): numa linha "Ignorada pelo jogo: <macro>" (o `unsupported` que o
importador gera — 327 no SUB), cria em `scripts/` o esboço `export function <macro>(api) { … }` com o VBA da macro
(achado em `import/vba/` do projeto) como COMENTÁRIO, troca a ação por `runScript` e abre a Referência VBA (só
leitura) ao lado. Sem tradutor automático (DIRECAO #16). O VBA fica no projeto do Erick (`local/`), nunca em
`packages/`.

## D8. Migração: como os 3 jogos e os projetos novos ganham a F6 sem quebrar

| Camada | O que muda | Prova (critério nas tarefas) |
|---|---|---|
| Formato | só campos opcionais + guarda; nenhum projeto, save ou build gravado muda; nada de `novelo/2` | 3 jogos validam e gravam byte a byte iguais; `SAVE_FORMAT_VERSION` = 1 |
| Runtime | sem campo da F6 = mesmo caminho de hoje (regras e temporizadores vazios não custam nada) | e2e do player e os roteiros da W7 dos 3 jogos verdes; tempos de troca de slide dentro do ruído |
| Verificador | regras novas | contagem ANTES/DEPOIS nos 3 jogos, código a código; os achados de hoje (SUB 280, Salve 6, JANTAR 63 — §D9) continuam idênticos; os novos vêm listados (esperado: `flow.tapAnywhereMenu` SUB 12, Salve 0, JANTAR 2 — a regra local do E11 mediu esses 14 slides) |
| Build | só projeto com script/`imageExpr` muda | manifesto e pedaços dos 3 jogos byte a byte iguais (linha de base: os sites da W8/W9) |
| Editor | painéis novos leem o que já existe | SUB: 11 variáveis e 4 tabelas na grade; 249 `if` em blocos; mapa dos 3. Projeto **em migração**: enquanto o importador não validar com `ENGINE_ACCEPT`, TODO campo da F6 num importado é mudança ESTRUTURAL → **Concluir migração** (um patch com campo da F6 faria a reimportação lançar `ImportValidationError`: o importador valida DEPOIS de aplicar os patches, sem opções). Depois: `timers`/`watches`/`advance.when` do slide e condições de objeto = patch de propriedade (`patches/editor.json`, chaves de topo — sobrevive à reimportação); `showWhen` continua ESTRUTURAL (a cópia `Section.conditional` é da seção, como `hidden`, que já é estrutural; `SECTION_PATCHABLE = {'title'}`); variável, tabela, HUD, regras do capítulo e componente com slide novo = ESTRUTURAL (EDITOR §8.4). **O JANTAR é migrado pelo ERICK antes de ir para o amigo** (pergunta 12 do plano): o amigo nunca vê a pergunta de migração no roteiro dele |
| Importador | só validar com `ENGINE_ACCEPT` (`import.ts:1078/1081`, `patches.ts:182/285` — pedido ao dono); sem tradutor de VBA (DIRECAO #16 — a ponte é manual, §D7.9); os jogos ganham a F6 pelo EDITOR | reimportar um projeto em migração com patch de regra = sem erro (L06 (e)) |
| Projetos novos | o modelo "Novela visual" ganha um HUD de exemplo DESLIGADO (marco da L08) e a Ajuda do Editor de Scripts | `io-templates` sem campos da F6 até a guarda virar `accept` |

## D9. Medições desta fase (17/10/2026, máquina com outros agentes rodando; fontes)

| Medida | Valor | Como |
|---|---|---|
| Censo da lógica nos 3 jogos (`local/projects`, só leitura) | **SUB**: 11 variáveis, 4 tabelas, 6 módulos, 3 pausas, 249 `if`, 66 `setVar`, 10 `giveItem`, 327 `unsupported`, 582 slides com `afterMs`, 23 slides de módulo + 39 desafios, 2 campos de texto, 0 `visibleWhen`/`enabledWhen`/rótulos; **Salve**: 1 variável, 5 `enabledWhen`, 10 escolhas, 13 desafios, 86 `afterMs`; **JANTAR**: 0 variáveis, 148 `afterMs`, 6 `save` + 1 `load`, 0 lógica | script de censo sobre os JSON das seções |
| Tabelas do SUB | `cartas` 66 × 4, `inimigos` 17 × 3, `loja` 5 × 2 (lista, `key: name`), `tipos` 10 × 1 | idem |
| Grafo de fluxo (`buildFlowGraph`, Node 26) | SUB 2.473 slides / 10.930 arestas em 157 ms; Salve 820 / 1.066 em 19–25 ms; JANTAR 1.042 / 1.980 em 24–32 ms | script sobre `@novelo/verify` |
| Mapa condensado (sem pausa/passivas) | SUB **304 blocos / 840 arestas** (215 slides com 2+ saídas); Salve 164 / 396; JANTAR 139 / 233 | heurística de cadeia linear |
| Verificar hoje (Node, 3 rodadas) | SUB 476–640 ms, 280 achados (157 `touch.smallTarget`, 68 `text.overflowRisk`, 30 `flow.hiddenOnlyByNext`, 15 `flow.unreachable`, 9 `flow.inertNav`, 1 `expr.crossSlideBase`); Salve 93–119 ms, 6; JANTAR 616–673 ms, 63 | `verifyProject` |
| TS 7 nativo (`tsc --noEmit`) num script estilo Heli contra o `ModuleContext` real | 360–465 ms por processo (3 rodadas), 0 erro; com `ctx.go.next()` → `TS2339` em 382 ms | `node_modules/typescript/bin/tsc` |
| Empacotar 1 script (`vite.build` lib ES minificada) | 88 / 30 / 27 ms → 769 bytes | `vite` 8 do repositório |
| `transformWithOxc` / `stripTypeScriptTypes` | 0,18 ms / 0,57 ms por arquivo | idem / Node 26 |
| Editor (build de 16/10) | JS principal 2.905.867 B (862.627 gzip); Worker do Verificar 66.113 B (22.096 gzip) | `packages/editor/dist` |
| Player (build atual) | 544.771 B (160.247 gzip) | `packages/player/dist` |
| `@xyflow/react` 12.12.0 (instalado) | UMD 188.484 B (59.677 gzip) + `@xyflow/system` 100.323 B (34.843 gzip) | `node_modules` |
| Pacote portátil | 57.810.330 B; não leva Vite/rolldown (o binário do rolldown tem 21 MB) nem o TS 7 nativo (28 MB) | `local/dist/novelo-editor`, `node_modules` |
| Monaco × CodeMirror | §D7.1 | `npm view`, unpkg `?meta`, bundlephobia |
| Verificar do SUB, 9 rodadas no mesmo processo (revisão) | 491, 438, 356, 364, 922, 908, 1.049, 893, 947 ms (mediana 893); 280 achados | `verifyProject`, script no scratchpad da revisão |
| Empacotador × PostCSS (revisão) | Vite 8.3.4 com as opções do `bundleScriptModule`: `postcss.config.mjs` do projeto EXECUTADO (marcador criado); com `css: { postcss: {} }`, não | projeto falso no scratchpad; `node.js:29836` (`resolvePostcssConfig` ansioso) conferido nesta revisão |
| Vite morno (revisão) | importar 180 ms + 1º build 80–100 ms; depois 17–21 ms por script | idem |
| `tsc --declaration --emitDeclarationOnly` em `modules.ts` (revisão) | 0,46 s; 3 `.d.ts` que importam `@novelo/format` (não autocontidos) | TS 7.0.2 |
| 200 condições compiladas (revisão) | mediana 0,027 ms, p95 0,09 ms (Node 26) | cache de expressões de `core/actions.ts` |
| Variáveis do SUB (revisão) | 0 identificadores não declarados; `Vida`, `maze_keys`, `maze_used` só passam por módulos (padrões da config); `maze_spawn`/`maze_return` escritos e nunca lidos em expressão | censo sobre `local/projects/subteste` |
| JS do player publicado × CSP (revisão) | sem `eval`/`new Function`/WebAssembly/worker de blob (só `createObjectURL` de download); `sw.js` pré-cacheia `index.html` com `revision` | `local/dist/jantar` |
| Lugares que validam (revisão + esta) | 13 (§D2.9; PLANO_F6 §1.1); `syncHidden` com 12 chamadas em 5 arquivos; `import.meta.glob` dos pontos de extensão; rotas fixas em 2 listas | grep no repositório |
