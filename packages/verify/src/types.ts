/**
 * Tipos públicos do verificador. Os nomes e campos do esqueleto original (`FlowEdge`,
 * `FlowGraph`, `VerifyCode`, `VerifyIssue`, `VerifyOptions`, `VerifyReport`) continuam
 * iguais; o que entrou depois é OPCIONAL (aditivo).
 */
import type {
  ActionKind,
  ChapterId,
  FlowSummary,
  JsonValue,
  ObjectId,
  ProjectIndex,
  Severity,
  Slide,
  SlideId,
  TableId,
  VariableName,
} from '@vnbobo/format';

export interface FlowEdge {
  from: SlideId;
  /** Destino; `endShow` = volta ao título; `dynamic` = depende do histórico (lastViewed/return). */
  to: SlideId | 'endShow' | 'dynamic';
  /**
   * A ação que navega (`goto`, `next`…) ou: `auto` (auto-avanço `afterMs`), `tap` (`advance.onClick`) e,
   * F6, `hud` (a MONTAGEM do HUD do capítulo sobre o slide de baixo — aresta passiva, como abrir a pausa).
   * A navegação de um temporizador ou de uma regra usa a AÇÃO (`via` = `goto`…); o `site` diz de onde veio
   * (`slide.timer:<id>`, `slide.watch:<id>`, `chapter.watch:<id>`).
   */
  via: ActionKind | 'auto' | 'tap' | 'hud';
  objectId?: ObjectId;
  /** Depende de condição (`when`/`if`) ou de resultado de módulo/desafio. */
  conditional: boolean;
  /** Onde a ação está (`ActionSite.where` do formato: `object.click`, `advance.tap`, `module.onWin`…). */
  site?: string;
  /**
   * Aresta da SOBREPOSIÇÃO de pausa: o ID do `Chapter.pauseSlide` cuja ação a gerou. `from` é o
   * slide de BAIXO (a navegação feita na pausa parte dele — FORMATO §5.6).
   */
  overlay?: SlideId;
  /**
   * Aresta que não é "saída de jogo": abrir a pausa, `retry` implícito para o checkpoint de um
   * módulo/desafio, `lastViewed`/`return` sem destino possível. Conta para alcançabilidade, mas
   * NÃO livra o slide de ser beco sem saída. (Os menus do player `title`/`chapters`/`load` são
   * saídas: `endShow`/`dynamic`, não passivas.)
   */
  passive?: boolean;
  /**
   * F6 (L03): aresta de uma REGRA DO CAPÍTULO (`Chapter.watches`) — o capítulo dono. A regra vale em todo
   * slide do capítulo, então a aresta sai de CADA slide dele (`from` = o slide em que ela dispara), é
   * condicional e PASSIVA (não livra o slide de beco sem saída). Campo próprio porque `overlay` é o
   * `SlideId` da sobreposição (pausa/HUD).
   */
  rule?: ChapterId;
}

export interface FlowGraph {
  /** Slides RESOLVIDOS (F5: herança, layout e fala aplicados; sem F5 = o próprio cru), na ordem do projeto. */
  slides: ReadonlyMap<SlideId, Slide>;
  edges: readonly FlowEdge[];
  /** Pontos de entrada: `project.start`, inícios de capítulo. */
  entries: readonly SlideId[];
  /** Slides alcançáveis a partir das entradas (todas as arestas, condições assumidas possíveis). */
  reachable: ReadonlySet<SlideId>;
  /** Índice de navegação usado (`buildProjectIndex`). */
  index: ProjectIndex;
}

export type VerifyCode =
  | 'flow.unreachable'
  | 'flow.deadEnd'
  | 'flow.deadLink'
  /** Slide oculto alcançado SÓ por navegação sequencial a partir de outro oculto (regra DECISOES #18b). */
  | 'flow.hiddenOnlyByNext'
  /** Região alcançada por `call` que pode sair sem `return` (deixa quadro velho na pilha). */
  | 'flow.callWithoutReturn'
  /** Navegação dentro de `onExit` (o runtime ignora). */
  | 'flow.navInOnExit'
  /** Navegação que nunca vale: uma navegação incondicional posterior na MESMA lista vence (FORMATO §8.1). */
  | 'flow.navShadowed'
  /**
   * Navegação de um clique (ou `input.confirm`) que o `tapAnywhere` torna inerte e que iria para um
   * destino DIFERENTE do toque do slide (ex. botão "Voltar" sem `ui` num slide de fala).
   */
  | 'flow.inertNav'
  /** O ponto fixo do grafo não convergiu no limite: alcançáveis/becos podem estar INCOMPLETOS. */
  | 'flow.incomplete'
  /**
   * `visible()`/`textOf()` de ObjectId (ou identidade) de OUTRO slide com base oculta, condicional
   * (`visibleWhen` nele ou num grupo ancestral) ou com texto (o runtime não vê a base).
   */
  | 'expr.crossSlideBase'
  /**
   * `visible()`/`textOf()` com um ID que não é objeto nem identidade do projeto; W17 (codigo-01): `visited()` (o
   * parâmetro `slideId` do `GAME_FUNCTIONS`) de slide que não existe — sempre falso.
   */
  | 'expr.unknownRef'
  /**
   * W17 (codigo-05): comparação de variável com literal de OUTRO tipo (`pontos == "10"` com `pontos` Número): `==`
   * nunca é verdadeira, `!=` sempre, `<`/`>` param a ação.
   */
  | 'expr.typeMismatch'
  | 'touch.smallTarget'
  | 'privacy.localPath'
  | 'privacy.metadata'
  | 'font.unlicensed'
  | 'text.overflowRisk'
  | 'asset.missing'
  /**
   * W19 (fechamento; pedido 1 do grupo pipeline): objeto ou ação ("Tocar som…", "Trocar imagem…") que cita um asset que
   * EXISTE mas que o navegador não mostra/toca (WMF/EMF, WMV, MIDI… — `kind: 'other'`): o build não o publica e a
   * versão publicada tira a referência (o vídeo vira a imagem parada, a imagem some, o som fica mudo). Antes era aviso
   * da integridade.
   */
  | 'asset.unsupportedFormat'
  // --- F5 (slide vinculado / camada de VN — P03). O que já é da INTEGRIDADE (base inexistente,
  // ciclo, cadeia > 64, sobrescrita órfã, fala sem lugar, âncora fora do palco) não se repete aqui.
  /** Cadeia de herança com ≥ `VERIFY_CONFIG.chainNearLimitHops` de `INHERITANCE_MAX_DEPTH` saltos (no fim da cadeia). */
  | 'vn.chainNearLimit'
  /** Layout de jogo que nenhum slide usa. */
  | 'vn.layoutUnused'
  /** Personagem sem fala, sem etiqueta (Fala v0) com o nome dele e sem imagem em nenhum slide (só com a camada de fala). */
  | 'vn.characterUnused'
  /** Fala com vaga de retrato no layout e personagem sem imagem para a expressão (a vaga fica vazia). */
  | 'vn.portraitMissing'
  /** Fala num layout `balloon` sem `line.anchor` (o balão fica no lugar do modelo). */
  | 'vn.balloonNoAnchor'
  /** Sobrescrita igual ao valor herdado (não muda nada; "Restaurar herança" limpa). */
  | 'vn.overrideNoop'
  /**
   * Ação de MUNDO que ESCREVE (mostrar/ocultar/texto/imagem/posição) num objeto de LAYOUT: o mesmo
   * ID em todo slide do layout, o estado passa por cima da fala em todas as falas seguintes
   * (FORMATO §5.3.3).
   */
  | 'vn.worldOnLayoutSlot'
  /** `setPos` do mundo num objeto que também tem pose por sobrescrita (`x`/`y`): o mundo anula os passos de movimento. */
  | 'vn.worldPoseVsOverride'
  // --- F6 (L03): regras adiadas da F4 e as da lógica e dos scripts (F6_DESENHO §D4.2) -----------------
  /** Slide "tocar em qualquer lugar" com `choices` ou 2+ objetos navegando para 2+ destinos (tocar fora avança). */
  | 'flow.tapAnywhereMenu'
  /** Grupo "Ao Clicar" da timeline num slide `tapAnywhere` sem `afterMs` (o toque não dispara grupos `click`). */
  | 'anim.clickGroupInDialogue'
  /**
   * W18 (fechamento): gatilho de sequência interativa SEM "Recebe Toque" (`ui`) num slide `tapAnywhere` — o toque nele
   * avança o slide e a animação nunca toca.
   */
  | 'anim.triggerNotUi'
  /** Texto com menos de 12 px CSS no celular de referência (800×360) — um achado por slide. */
  | 'text.smallOnPhone'
  /** Expressão, modelo ou controle cita variável não declarada. */
  | 'logic.varUndeclared'
  /** Variável lida e nunca escrita (vale sempre o valor inicial). */
  | 'logic.varNeverWritten'
  /** Variável escrita e nunca lida. */
  | 'logic.varNeverRead'
  /** Condição que só depende de literais e de variáveis nunca escritas: sempre verdadeira/falsa. */
  | 'logic.conditionConstant'
  /** Regra que escreve, sem condição, uma variável de que ela mesma depende (cascata). */
  | 'logic.watchSelfTrigger'
  /** Objeto do HUD com toque cobrindo um objeto que recebe toque (ou um objeto de um minigame com `hud: 'show'`). */
  | 'logic.hudCoversUi'
  /** Slide do HUD com campos que não valem no HUD (avanço, módulo, desafio, escolhas, temporizadores, regras). */
  | 'logic.hudIgnoredField'
  /** `onEnter` do slide do HUD que muda estado (roda a cada montagem). */
  | 'logic.hudOnEnterWrites'
  /** Item literal que não é chave da `itemTable` da lista. */
  | 'logic.itemUnknown'
  /** Link explícito (`goto`/`call`/`randomGoto`) para um slide com "Mostrar na sequência só quando…". */
  | 'logic.linkIntoConditional'
  /** `imageExpr` cujas imagens possíveis não dá para saber (o build leva todas). */
  | 'logic.imageExprAssets'
  /** Barra (`meter`) com `max ≤ min` constante. */
  | 'logic.meterRange'
  /** Célula de tabela fora do tipo da coluna (`TableDef.columns`). */
  | 'logic.tableType'
  /** Módulo/função de script: o verificador não enxerga o que ele lê/escreve. */
  | 'script.opaque'
  /**
   * W17 (codigo-06): script que GRAVA (`ctx.vars.set('X', …)`, pelos literais de `VerifyOptions.scriptVars`) uma
   * variável que não está declarada: vale na partida, mas some ao carregar um save (o carregar descarta variável não declarada).
   */
  | 'script.varUndeclared'
  // --- F8.16: avisos novos do Verificar (PLANO_F8, F8.16; `flow.inescapableLoop` é o lado do Verificar do PE10) -----
  /** Ciclo de slides alcançável que, depois de uma volta, não leva a nenhum slide fora dele (sem escolha/saída). */
  | 'flow.inescapableLoop'
  /** Caixa de imagem com proporção ≠ da do arquivo (recortado) além de `VERIFY_CONFIG.distortionTolerance`. */
  | 'asset.distorted'
  /** Objeto do palco com mais da metade sob a caixa de fala resolvida (vagas `box`/`dialogue` do layout). */
  | 'object.underDialogue'
  /** O pai da herança não leva ao slide por nenhum caminho do grafo. */
  | 'vn.inheritsUnreached'
  /** `here`/`times`/`chosen` de slide de outra seção; variável `scope: 'section'` lida fora da seção. */
  | 'expr.passageOutside'
  /** (info) Condições que testam dois destinos do mesmo menu por `visited`/`here` sem tratar "os dois". */
  | 'expr.exclusiveVisited'
  /** (info) Tremores e flashes por seção e por minuto estimado; os que caem com tela cheia aberta. */
  | 'content.intensity'
  /** (info) Tela cheia que só aparece em ramos, com a escolha que a libera. */
  | 'asset.branchOnly'
  /** (info) Imagens marcadas como sensíveis, com e sem `alt`; aviso sem a opção `role: 'sensitive'`. */
  | 'content.sensitive'
  /** (info) Capítulo de história que termina na tela de título tendo um próximo capítulo de história. */
  | 'chapter.endsAtTitle';

export interface VerifyIssue {
  code: VerifyCode;
  severity: Severity;
  message: string;
  slideId?: SlideId;
  objectId?: ObjectId;
  /** Caminho JSON do valor (privacidade, fontes, assets), ex. `slides[3].objects[0].alt`. */
  path?: string;
  /**
   * F5: o MESMO achado (código, severidade, objeto e mensagem) com a MESMA causa nestes outros
   * slides — uma correção só, na definição, resolve todos. Um objeto herdado (ou de layout) aparece em
   * cada slide da cadeia; o relatório cita o achado UMA vez, no slide onde o objeto é DEFINIDO (o mais
   * perto da raiz da cadeia; empate = ordem do projeto), e lista aqui os outros, na ordem do projeto:
   * slides que HERDAM o objeto dele sem mudança (palco) ou que usam o mesmo objeto do layout. Uma
   * sobrescrita própria, a fala do slide na vaga `dialogue` = achado separado (`collapse.ts`).
   * Ausente = o achado é só deste slide.
   */
  alsoIn?: SlideId[];
  /**
   * W17 (erick-08), só em `flow.unreachable` de slide VISÍVEL: POR QUE ele é inalcançável, quando dá para apontar o
   * LUGAR da correção — o slide alcançável logo antes da sequência de inalcançáveis (o "Próximo" dele levaria a ela)
   * nunca segue. Todos os slides da mesma sequência levam a MESMA causa (o mesmo objeto): quem mostra pode agrupar
   * por `cause.slideId` e apontar para ele. Ausente = sem causa que se aponte.
   */
  cause?: UnreachableCause;
}

/** Por que uma sequência de slides visíveis é inalcançável (`VerifyIssue.cause`, W17 — erick-08). */
export interface UnreachableCause {
  /**
   * `endsGame`: toda saída do slide anterior termina o jogo (`endShow` — Finalizar apresentação, menu do título —,
   * `gameOver` sem slide, Carregar…); `jumpsAway`: ele sempre vai para outros slides (`to`), nunca para o seguinte
   * (pode ter também saídas `dynamic` que continuam o jogo — `exits`); `jumpsDynamic` (W17, correção final): ele só
   * vai para um lugar que o jogo decide na hora — "Tentar de novo" (`retry`, volta ao checkpoint), "Continuar" do
   * `startChapter` (onde o save parou) — e/ou termina o jogo, sem slide fixo; `deadEnd`: ele não tem saída
   * (`flow.deadEnd`). Quem mostra trata um `kind` desconhecido como "não segue para ele" (verificador mais novo).
   */
  readonly kind: 'endsGame' | 'jumpsAway' | 'jumpsDynamic' | 'deadEnd';
  /** O slide ALCANÇÁVEL logo antes da sequência (na ordem do capítulo, sem os ocultos): o lugar da correção. */
  readonly slideId: SlideId;
  readonly chapter: ChapterId;
  /** A sequência inteira de slides visíveis inalcançáveis (este incluído), na ordem do capítulo. */
  readonly run: readonly SlideId[];
  /** As saídas do slide anterior (a ação e onde ela está — `FlowEdge.via`/`site`), na ordem do grafo. */
  readonly exits: readonly { readonly via: FlowEdge['via']; readonly site?: string; readonly to: FlowEdge['to'] }[];
  /** `jumpsAway`: os slides para onde ele vai, na ordem do projeto. */
  readonly to?: readonly SlideId[];
}

/** Resultados de módulo/desafio considerados no grafo. */
export type ModuleOutcomeMode =
  /** Todos (`onWin`, `onLose`, `onSkip`, `outcomes`) — padrão. */
  | 'all'
  /** Só vitória (`onWin`, `onSkip`): "módulos não portados como desafio = sempre vence". */
  | 'win'
  /** Nenhum: só navegação (reproduz os 11/39/54 % da análise — o jogador trava no minigame). */
  | 'none';

/** Opções do grafo de fluxo. */
export interface FlowOptions {
  /** Padrão `all`. `modulesAlwaysWin: true` (de `VerifyOptions`) equivale a `win`. */
  moduleOutcomes?: ModuleOutcomeMode;
  /**
   * Limite de iterações do ponto fixo (`lastViewed` e volta do `return` a chamadores). Padrão
   * `VERIFY_CONFIG.maxFixedPointIterations`; sem convergir no limite → `flow.incomplete`.
   */
  maxFixedPointIterations?: number;
}

export interface VerifyOptions {
  /** Tamanho mínimo de alvo de toque em pt no palco (padrão: 44 px num palco de 640 px de largura ≈ 66 pt). */
  minTouchPt?: number;
  /**
   * Quem impede a ampliação automática do toque (`touch.smallTarget`). `aboveOrInteractive`
   * (padrão) = só objetos pintados POR CIMA do alvo ou com clique próprio — a interpretação que
   * `render/src/hit.ts` (o player) implementa; `any` = modo ESTRITO, a leitura literal de
   * FORMATO §6 (qualquer outro objeto pintado no ponto, inclusive o cenário por baixo). Ver o
   * Pedido 2 no CONTRACT.md.
   */
  touchBlockers?: 'any' | 'aboveOrInteractive';
  /** Considerar mecânicas ligadas/desligadas (ex. módulos não portados como desafio = sempre vence). */
  modulesAlwaysWin?: boolean;
  /** Resultados de módulo/desafio considerados (precede `modulesAlwaysWin`). Padrão `all`. */
  moduleOutcomes?: ModuleOutcomeMode;
  /** Limite do ponto fixo do grafo (`FlowOptions.maxFixedPointIterations`). */
  maxFixedPointIterations?: number;
  /** Relógio para `FlowSummary.generatedAt` (testes determinísticos). Padrão: agora. */
  now?: () => Date;
  /**
   * Arquivos que EXISTEM na pasta do projeto (caminhos relativos, `/`), para conferir
   * `AssetEntry.file` (`asset.missing`). Ausente = não confere arquivos (o verificador é puro).
   */
  files?: ReadonlySet<string>;
  /**
   * Famílias com arquivo LIVRE disponível (ex. `Object.keys(WEB_FONTS)` de `@vnbobo/fonts`).
   * Quando presente, substituta fora da lista e sem `fonts.faces` vira `font.unlicensed` (aviso).
   */
  freeFontFamilies?: Iterable<string>;
  /**
   * F6 (L03): variáveis que os SCRIPTS do projeto leem/escrevem (os literais de `ctx.vars.get/set('…')` que o
   * editor extrai de `scripts/` — o verificador é puro e não lê arquivos). `'any'` = desconhecido: DESLIGA
   * `logic.varNeverWritten`/`logic.varNeverRead`/`logic.conditionConstant` para as variáveis. Padrão:
   * `'any'` quando o projeto declara algum módulo de script (`ModuleDecl.entry` fora de `builtin:`) — o caso
   * da CLI —, senão nenhum.
   */
  scriptVars?: ScriptVars;
  /**
   * F6 (L03): os DADOS das tabelas (`data/<id>.json`, por `TableId`), para `logic.itemUnknown` (chaves da
   * `itemTable`) e `logic.tableType` (tipos das colunas). Ausente = essas duas conferências não rodam (o
   * verificador não lê arquivos; o editor carrega as tabelas sob demanda).
   */
  tables?: Readonly<Record<TableId, JsonValue>>;
}

/** Variáveis lidas/escritas pelos scripts do projeto (`VerifyOptions.scriptVars`). */
export type ScriptVars = { reads: readonly VariableName[]; writes: readonly VariableName[] } | 'any';

/** Números do fluxo por capítulo (para o relatório da T13). */
export interface ChapterFlowStats {
  id: ChapterId;
  slides: number;
  hidden: number;
  reachable: number;
  unreachable: number;
  deadEnds: number;
  /**
   * O FIM do capítulo é alcançável (análise §4.6, "do início até CAPÍTULO CONCLUÍDO"; o `final
   * reachable` do critic_paths): algum slide alcançável executa `completeChapter` deste capítulo ou
   * sai pelo fim sequencial (`next`/auto-avanço no último slide → `Chapter.onEnd`). Com
   * `moduleOutcomes: 'none'` dá o "trava antes do fim?" da análise. Sempre preenchido por
   * `verifyProject` (opcional só por compatibilidade).
   */
  endReachable?: boolean;
}

export interface VerifyReport {
  summary: FlowSummary;
  issues: VerifyIssue[];
  /** Números por capítulo, na ordem de `project.chapters`. */
  chapters?: ChapterFlowStats[];
  /** Contagem de issues por código. */
  counts?: Partial<Record<VerifyCode, number>>;
}
