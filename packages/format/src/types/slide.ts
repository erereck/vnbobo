/**
 * Slide: a unidade de edição, navegação e save (decisão aprovada, análise §4.3).
 */
import type { Action } from './actions.ts';
import type {
  AssetId,
  CharacterId,
  Color,
  Deg,
  ExprSource,
  Fraction,
  JsonObject,
  LayoutId,
  ModuleId,
  Ms,
  ObjectId,
  Pt,
  Rect,
  SlideId,
  TrackId,
  VariableName,
} from './common.ts';
import type { SceneObject } from './objects.ts';
import type { Fill, ImageRef, Line } from './paint.ts';
import type { RunStyle, TextBody } from './text.ts';
import type { Timeline } from './timeline.ts';

/**
 * Tipo do slide (marcação do importador/editor). INFORMATIVO para o avanço (quem manda é
 * `advance.tapAnywhere`); usado pelo autosave: slides `system` (título, launcher, menus,
 * game over) e `minigame` NUNCA recebem autosave.
 */
export type SlideKind = 'dialogue' | 'exploration' | 'cutscene' | 'minigame' | 'system';

/** Rastro de origem do slide. */
export interface SlideOrigin {
  /** Nome do arquivo de origem (sem caminho), ex. `Capitulo 3.pptm`. */
  file: string;
  /** Posição 1-based no arquivo, CONTANDO ocultos (= número de slide do VBA). */
  index: number;
  /** `p:sldId id` — base do ID estável. */
  sldId: number;
  /** Parte do layout usada, ex. `slideLayout7.xml`. */
  layout?: string;
  /** Nome da seção do PowerPoint. */
  section?: string;
  /**
   * XML original minificado do que foi descartado/aproximado no nível do slide (opções de
   * transição exóticas, `p:bldLst` estranho…), por nome do elemento. Mesmas regras de
   * `ObjectOrigin.raw`.
   */
  raw?: Record<string, string>;
}

export type TransitionType =
  | 'cut'
  | 'fade'
  | 'morph'
  | 'push'
  | 'wipe'
  | 'cover'
  | 'pull'
  | 'split'
  | 'zoom'
  | 'dissolve'
  | 'flash'
  | 'circle'
  /** Transição exótica sem implementação (ver `original`); o runtime usa `fade`. */
  | 'other';

export type TransitionDir = 'l' | 'r' | 'u' | 'd' | 'lu' | 'ru' | 'ld' | 'rd' | 'in' | 'out' | 'horz' | 'vert';

export interface SoundRef {
  asset: AssetId;
  volume?: Fraction;
  loop?: boolean;
}

/**
 * Transição de ENTRADA neste slide (como no PowerPoint). Ausente = corte.
 *
 * DURAÇÃO (normativa; implementada em `transitionDurationMs` do formato):
 * - Precedência no import: `p14:dur` (explícita) > padrão do TIPO para transições novas
 *   (`p14:*`, `p159:morph`; `msSource: 'typeDefault'`) > `spd` (legado, `p:fade` etc.;
 *   `msSource: 'speed'`). `spd` ausente = `fast`.
 * - O "padrão do tipo" é a tabela `TRANSITION_DEFAULT_MS` (vazia desde o fim da onda 1) e,
 *   sem entrada nela, o `spd`: sem `p14:dur` o PowerPoint usa o `spd` em QUALQUER tipo
 *   (evidência dos originais em `TRANSITION_SPEED_MS`; as 185 Morph sem `p14:dur` duram
 *   0,5/0,75/1 s, não 2 s).
 * - `msSource` diz de onde veio `ms`. Quando NÃO é `explicit`, o runtime recalcula pelas
 *   tabelas atuais, de modo que a calibração não exige reimportar nem perde edições da F4.
 *   O editor mostra `transitionDurationMs(t)`, não `t.ms`.
 */
export interface Transition {
  type: TransitionType;
  /** Duração em ms resolvida no import (o editor mostra; o runtime usa se `explicit`). */
  ms: Ms;
  /** Origem de `ms`. Ausente = `explicit`. */
  msSource?: 'explicit' | 'speed' | 'typeDefault';
  /** `spd` bruto do XML, quando havia. */
  speed?: 'slow' | 'med' | 'fast';
  dir?: TransitionDir;
  /** Esmaecer "através do preto" (`thruBlk`). */
  throughBlack?: boolean;
  /** Morph: casar por objeto (padrão), palavra ou caractere. */
  morph?: 'object' | 'word' | 'char';
  sound?: SoundRef;
  /** Nome original quando aproximada (ex. `p14:honeycomb`). */
  original?: string;
}

/**
 * Avanço do slide. Regras normativas:
 * - `onClick` (`advClick`): clique/toque genérico avança. Com `PlayerSettings.kiosk` (o padrão
 *   dos jogos importados) ele é IGNORADO: o quiosque é do player, não do dado (o importador
 *   grava o `advClick` do XML). FORA do quiosque (W19, PPTX-01 — a apresentação comum), o clique/
 *   toque fora de objeto dispara ANTES o próximo grupo `click` pendente de `timeline.main` (um
 *   passo novo, completando o que ainda roda); só sem grupo pendente o slide avança
 *   (`resolveSequential(next)`, valendo `when`) — como no PowerPoint.
 * - `afterMs` (`advTm`): avanço automático em PASSOS. O relógio começa no FIM da transição
 *   de entrada. Cada passo termina no que vier POR ÚLTIMO: `afterMs` desde o início do
 *   passo, ou o fim dos efeitos automáticos do passo (repetição infinita não conta). Ao
 *   terminar, se ainda houver grupo `click` pendente em `timeline.main`, ele dispara e
 *   começa um novo passo (que espera `afterMs` de novo); sem grupos pendentes, o slide
 *   avança para `resolveSequential(next)` — SEMPRE (nunca `tapActions`).
 *   Ex.: slide cujo único grupo é `click` (um som) com `afterMs: 0` → o som toca e só então
 *   o slide sai, como no PowerPoint.
 * - `tapAnywhere`: slide de fala — ÚNICA fonte da verdade (`kind` é informativo). Tocar em
 *   qualquer ponto que não seja objeto `ui` (ver `ObjectBase.ui`), ou a ação de entrada
 *   `confirm`, passa pelo pipeline do toque: 1º toque durante a timeline automática a
 *   COMPLETA (typewriter); toque com tudo completo roda `tapActions` (padrão
 *   `[{do:'next'}]`). Nesses slides `input.confirm` é ignorado (teclado = toque) e o toque
 *   NÃO dispara grupos `click`. `PlayerSettings.dialogueTapAdvance = false` desliga o
 *   `tapAnywhere` de todos os slides (só os botões `ui` avançam).
 * - Enquanto uma transição roda, a entrada do jogador é ignorada (a pausa fica na fila e
 *   abre quando a transição termina).
 */
export interface Advance {
  onClick: boolean;
  afterMs?: Ms;
  tapAnywhere?: boolean;
  tapActions?: Action[];
  /**
   * F6 — "Só deixar avançar quando…" (FORMATO §5.9.3): com ela FALSA, o toque de "qualquer lugar" com
   * tudo completo NÃO roda `tapActions` (W19, REG3-02: o ▶ das vagas `advance` SOME enquanto ela está falsa — o
   * runtime; o toque no palco que ela segurou faz os botões `ui` do slide pulsarem — o player) e o auto-avanço
   * (`afterMs`) espera; reavaliada a
   * cada mudança de variável/mundo/visitados (contexto `trigger`: sem `slideTime()` nem `rand()`).
   * Com `afterMs` e a condição falsa no fim do tempo o runtime registra um `warn` 1×. Botões,
   * escolhas e ações continuam — é só o AVANÇO do slide. Guarda da F6 (`F6_SLIDE_FIELDS`).
   */
  when?: ExprSource;
}

/**
 * Música de fundo do slide. Regras normativas:
 * - `null` = silêncio; AUSENTE = continua o que estiver tocando. Ausente NUNCA herda de um
 *   slide base (nem na F5).
 * - O importador grava `bgm` EXPLÍCITO em TODOS os slides dentro de uma zona de música do
 *   VBA (`null` onde o VBA dá StopAll); ausente só fora das zonas. Assim carregar, `goto`,
 *   `lastViewed`, `return`, `?slide=` ou `retry` no meio de uma zona dão a mesma música.
 * - "Faixa atual" = tocando e NÃO terminada: cue com a mesma faixa não reinicia, a menos que
 *   `restart`; faixa sem `loop` que já terminou recomeça.
 * - Volume efetivo = `TrackDef.volume` × `BgmCue.volume`. Mesma faixa com outro volume faz
 *   rampa (`fadeInMs` ou `RUNTIME_CONFIG.musicFadeMs`), sem reiniciar.
 */
export interface BgmCue {
  track: TrackId;
  volume?: Fraction;
  fadeInMs?: Ms;
  /** Reiniciar mesmo se for a faixa atual. Padrão false (não reinicia, igual ao `PlayMusic`). */
  restart?: boolean;
}

/**
 * Módulo (minigame) que roda enquanto o slide está ativo. Regras normativas:
 * - Roda se estiver declarado em `Project.modules` E registrado no runtime E a preferência
 *   "pular minigames" (`PlayerProfile.prefs.storyMode`) estiver desligada. Senão aparece o
 *   cartão de desafio (`Slide.challenge`, ou um genérico com o título do módulo).
 * - `module` tem precedência sobre `challenge`: o cartão só aparece se o módulo não rodar.
 * - O módulo termina com um RESULTADO (`win`, `lose` ou um nome de `outcomes`) e NUNCA
 *   aplica recompensa: só as ações do resultado aplicam (pular = vencer, igual).
 * - Ao entrar no slide com módulo/desafio, o runtime marca um CHECKPOINT implícito; `retry`
 *   volta a `checkpoint` (ex. a introdução da batalha com a música) ou a este slide.
 */
export interface ModuleRef {
  module: ModuleId;
  params?: JsonObject;
  onWin?: Action[];
  onLose?: Action[];
  /** Resultados extras com nome (`ctx.go.end('fugiu')`). Nome desconhecido = `onLose` + log. */
  outcomes?: Record<string, Action[]>;
  /** Slide de retorno do `retry` (padrão: o próprio slide). */
  checkpoint?: SlideId;
}

/** Desafio pulável na entrada do slide (mesma semântica da ação `challenge`; ver `ModuleRef`). */
export interface Challenge {
  title: string;
  description?: string;
  module?: ModuleId;
  params?: JsonObject;
  onWin: Action[];
  onLose: Action[];
  onSkip?: Action[];
  outcomes?: Record<string, Action[]>;
  checkpoint?: SlideId;
}

/**
 * Zona onde um arrasto de hover precisa começar (labirintos): um objeto, vários objetos ou
 * um retângulo em pt do palco.
 */
export type StartZone = ObjectId | ObjectId[] | Rect;

/**
 * Menu de escolha (Salve: ↑/↓ circular, selecionada em destaque, bloqueada em cinza).
 * Regras: `items` na ORDEM VISUAL (o importador ordena por posição; corrige os bugs de
 * ordem do original); teclado ↑/↓ move a seleção (pulando itens com `enabledWhen` falso),
 * `confirm` ativa o `on.click` do item; mouse em cima seleciona; toque ativa direto.
 * Segurar `skip` NUNCA confirma uma escolha. Num slide com `choices` E `tapAnywhere`, o
 * `confirm` é das ESCOLHAS (se a timeline automática ainda roda, o 1º `confirm` a completa,
 * como o toque; depois ativa o item selecionado) e nunca roda `tapActions`.
 */
export interface ChoiceMenu {
  items: ObjectId[];
  /** ↑ no primeiro vai ao último e vice-versa. Padrão true. */
  wrap?: boolean;
  /** Índice inicialmente selecionado. Padrão 0 (o primeiro habilitado). */
  initial?: number;
  /** Preenchimento do item selecionado (Salve: `#007AE5`). */
  selectedFill?: Fill;
  /** Cor do texto de item bloqueado (Salve: `#646464`). */
  disabledColor?: Color;
  /**
   * Depois da F8 (PE33): onde as opções VISÍVEIS se empilham, no player, quando alguma está escondida pela condição
   * (o reempilhamento do PE23): `top` = a partir do alto da pilha inteira; `bottom` = encostadas no pé dela;
   * `center` = centradas onde a pilha inteira estava. Ausente = `center` (como antes).
   */
  align?: 'top' | 'center' | 'bottom';
}

// ---------------------------------------------------------------------------
// F5 — slide vinculado e camada de visual novel (FORMATO §5.3; resolvedor em `resolve.ts`)
// ---------------------------------------------------------------------------

/**
 * Herança de um slide VINCULADO (F5). Regras normativas (FORMATO §5.3; implementadas UMA vez em
 * `resolveSlide`):
 * - A base é EXPLÍCITA, por ID (`from`) — nunca "o slide de cima": mover/reordenar slides não troca
 *   a base de ninguém. A base pode ser ela mesma vinculada (cadeia), sem ciclos e com no máximo
 *   `INHERITANCE_MAX_DEPTH` saltos (a integridade recusa o resto).
 * - O PALCO de um slide depende só da cadeia de herança (e, no jogo, do estado do mundo) — nunca
 *   do caminho que o jogador fez: save, "voltar fala", saltos para o meio de uma sequência e a
 *   prévia do editor dão o mesmo palco.
 * - Herda da base: o fundo (salvo `ownBackground`), os OBJETOS (o palco resolvido da base, sem os
 *   `removed`, com os `overrides`; os próprios entram por cima) e o layout. NÃO herda (são do
 *   próprio slide): `timeline`, `transition`, `advance`, `bgm` (ausente nunca herda), `onEnter`/
 *   `onExit`, `input`, `module`/`challenge`, `choices`, `touch`, `line`, `hidden`, `kind`, `tags`,
 *   `name`, `notes` e (F6) `timers`, `watches`, `showWhen`, `hud`.
 */
export interface SlideInheritance {
  /** Slide-base (ID estável). */
  from: SlideId;
  /**
   * `true` = o fundo é o deste slide (`Slide.background`). Ausente/`false` = herda o fundo da
   * base, e então `Slide.background` TEM de ser o marcador `{ "type": "none" }` (o validador
   * recusa outro valor: um fundo gravado e ignorado seria uma armadilha para quem lê o JSON).
   */
  ownBackground?: boolean;
}

/**
 * Trecho de uma fala. Só o TEXTO e a ênfase: fonte, tamanho e cor-base vêm do modelo da vaga
 * `dialogue` do layout (reestilizar o layout reestiliza todas as falas). Sem `\r`/`\v`; `\n` =
 * quebra de linha.
 */
export interface LineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: RunStyle['underline'];
  strike?: RunStyle['strike'];
  /** Cor de ênfase deste trecho (vence a tinta do falante). */
  color?: Color;
  highlight?: Color;
}

/**
 * Fala de um slide (F5): DADO do slide; quem a mostra é o layout (`LayoutDef.slots`). O texto
 * gravado no objeto da caixa do layout é só o MODELO de estilo (e o que o Slide Mestre mostra).
 * Slide sem `line` = sem fala: as vagas do layout somem (um "passo" de encenação). Num slide sem
 * layout (ou com layout sem vaga `dialogue`) a fala não aparece no palco (a integridade avisa) —
 * a caixa da Fala v0 (objeto comum com `text.role`) é editada como objeto, por `overrides.text`.
 */
export interface DialogueLine {
  /** Personagem (`Project.characters`). Ausente = narração. */
  speaker?: CharacterId;
  /** Nome mostrado no lugar do nome do personagem (ex. "???"). */
  name?: string;
  /**
   * Expressão/arco do retrato: chave de `Character.sprites` (`"<arco>/<expressão>"`, `"<arco>"` ou
   * `"<expressão>"`; ver `characterImage`). Ausente = o ícone do personagem.
   */
  expression?: string;
  /** Lado desta fala (retrato, nome, chat). Ausente = `Character.side`, senão `left`. */
  side?: 'left' | 'right';
  runs: LineRun[];
  /** NVL/chat: esta fala começa uma página nova (as anteriores da cadeia não aparecem). */
  clear?: boolean;
  /** Balão: o objeto do palco para onde o balão aponta (normalmente o sprite de quem fala). */
  anchor?: ObjectId;
  /**
   * Ajuste desta fala na vaga `dialogue` quando ela não cabe no modelo (o "Reduzir o texto quando
   * houver excesso" do PowerPoint, que o amigo do JANTAR fazia à mão: 24 → 20 → 14 pt): escala de
   * fonte e redução do espaçamento, MEDIDAS pelo editor e gravadas por fala (o render não recalcula).
   * O resto do estilo continua o do layout (reestilizar o layout continua valendo para esta fala).
   * NVL: vale o da fala mais nova da página; chat: o de cada mensagem. Ausente = o ajuste do modelo.
   */
  fit?: LineFit;
  /**
   * F8 (S0 marco 1; o gerador do roteiro emite — F8.03a): o RETRATO da placa nesta fala. `null` = placa SEM retrato (a
   * vaga `portrait` some, mesmo com falante); um asset = este retrato (vence a expressão e o ícone). Ausente = o retrato
   * pela expressão (`characterImage`, FORMATO §5.3.2). Integridade: asset existente e de imagem.
   */
  portrait?: AssetId | null;
}

/** Ajuste de uma fala à vaga (`DialogueLine.fit`): como o `normAutofit` (`TextBody.fontScale`). */
export interface LineFit {
  /** Escala da fonte (0 < f ≤ 1). */
  fontScale: Fraction;
  /** Redução do espaçamento entre linhas (0..1). */
  lineSpaceReduction?: Fraction;
}

// ---------------------------------------------------------------------------
// F6 — lógica sem código: regras e temporizadores (FORMATO §5.9; semântica normativa no runtime)
// ---------------------------------------------------------------------------

/**
 * "Após N segundos" / "A cada N segundos" (na interface: Temporizadores; FORMATO §5.9.1). Regras
 * normativas (implementadas pelo runtime, L02):
 * - Relógio do JOGO (a pausa congela; `?still=` e o modo de fidelidade não contam), começando no FIM
 *   da transição de entrada — o mesmo instante do `advance.afterMs`.
 * - `repeat` reagenda a partir do disparo, mas NÃO dispara de novo enquanto a lista anterior DELE
 *   ainda roda (uma lista que espera não empilha). Sair do slide cancela todos; um módulo rodando
 *   não para os temporizadores do slide.
 * - Cada disparo é uma lista de NÍVEL MAIS ALTO (FORMATO §8.1). Independente de `advance.afterMs`
 *   (os dois coexistem; o que navegar primeiro vence).
 */
export interface SlideTimer {
  /** Estável no slide (ULID curto do editor): log, editor e verificador citam por ele. Único no slide (com os das regras). */
  id: string;
  /** > 0. Contado no relógio do JOGO desde o FIM da transição de entrada. */
  afterMs: Ms;
  /** `true` = repete a cada `afterMs` enquanto o slide estiver na tela. */
  repeat?: boolean;
  /** Avaliada em cada disparo (contexto `game`: `slideTime()` vale); falsa = este disparo não roda. */
  when?: ExprSource;
  actions: Action[];
}

/**
 * Regra ("Quando… ficar verdadeira" / "Quando estas variáveis mudarem"; na interface: Regras do
 * Slide / Regras do Capítulo; FORMATO §5.9.2). Disparo (normativo):
 * - com `vars`: quando QUALQUER uma muda de valor (`valuesEqual` falso) E `when` (se houver) é
 *   verdadeira;
 * - só `when`: na SUBIDA (falsa na última avaliação → verdadeira agora); não repete enquanto continua
 *   verdadeira.
 * Avaliada nos pontos de avaliação do runtime (fim de lista, antes de cada suspensão, no aborto, fim
 * de quadro de módulo, entrada do slide), por DIFERENÇA do estado; ordem capítulo → slide; cascata
 * até `RUNTIME_CONFIG.watchCascadeLimit` rodadas. `when` usa o contexto `trigger` (sem `slideTime()`
 * nem `rand()`: o tempo muda sem "mudança" — use um temporizador).
 */
export interface Watch {
  /** Estável no dono (slide ou capítulo). Único no dono (com os dos temporizadores, no slide). */
  id: string;
  /** Dispara quando QUALQUER uma muda de valor. Variáveis declaradas (integridade). */
  vars?: VariableName[];
  /** Sem `vars`: dispara na SUBIDA. Obrigatório se `vars` estiver ausente. */
  when?: ExprSource;
  actions: Action[];
}

/**
 * Sobrescrita de propriedades de um objeto HERDADO (ou de um objeto do layout) neste slide e nos
 * que herdam dele. Cada chave presente troca o valor INTEIRO da propriedade de mesmo nome do
 * objeto; ausente = a da base. `null` (em `text`/`line`) = tira a propriedade. Chaves que não
 * existem neste tipo (geometria, ações, efeitos, `identity`…) não são sobrescrevíveis: mude a base
 * ou Desvincule (o validador recusa chave desconhecida — nada é ignorado em silêncio). Lista única:
 * `OVERRIDABLE_KEYS`. Uma chave que não se aplica ao tipo do objeto (`text` numa imagem) é ignorada
 * pelo resolvedor e a integridade avisa.
 */
export interface ObjectOverride {
  x?: Pt;
  y?: Pt;
  w?: Pt;
  h?: Pt;
  rot?: Deg;
  flipH?: boolean;
  flipV?: boolean;
  hidden?: boolean;
  /** Formas: corpo de texto inteiro (`null` = sem texto). Marca `raster.stale`. */
  text?: TextBody | null;
  /** Imagens: a imagem (pose/expressão no palco). */
  image?: ImageRef;
  /** Formas (preenchimento) e imagens/mídia (preenchimento por baixo). */
  fill?: Fill;
  /** Contorno de formas/imagens/mídia (`null` = sem contorno). */
  line?: Line | null;
}

export interface Slide {
  /** ID estável e OPACO (ver FORMATO §3): `<capítulo-de-origem>.s<sldId|ULID>`. */
  id: SlideId;
  origin?: SlideOrigin;
  /** Nome amigável (opcional; o editor mostra o índice e a miniatura). */
  name?: string;
  /** Oculto: `next` a partir de um slide visível pula; alcançável por salto. */
  hidden: boolean;
  kind?: SlideKind;
  tags?: string[];
  /** Fundo resolvido (slide → layout → mestre). `none` = preto do palco. */
  background: Fill;
  objects: SceneObject[];
  /** Ausente = sem animações. */
  timeline?: Timeline;
  /** Transição de entrada. Ausente = corte. */
  transition?: Transition;
  advance: Advance;
  /** `null` = silêncio; ausente = continua (ver `BgmCue`). */
  bgm?: BgmCue | null;
  /**
   * Ações ao entrar: depois de montar o palco, da transição e da música, ANTES da timeline.
   * O instantâneo de entrada (autosave) é tirado ANTES do `onEnter`.
   */
  onEnter?: Action[];
  /**
   * Ações ao sair: rodam ANTES de resolver/montar o slide novo (o mundo já mudado vale para
   * ele). Navegação pedida dentro do `onExit` é ignorada (com log).
   */
  onExit?: Action[];
  /**
   * Ações por ação de entrada (`confirm`, `cancel`, `chart`, `up`…) enquanto o slide
   * está ativo. Ex. Salve: `chart` (tecla G) → `call` ficha. Em slides `tapAnywhere`,
   * `confirm` vai para o pipeline do toque e `input.confirm` é ignorado.
   */
  input?: Record<string, Action[]>;
  module?: ModuleRef;
  challenge?: Challenge;
  /** Menu de escolha navegável por teclado. */
  choices?: ChoiceMenu;
  /** Anotações do apresentador. */
  notes?: string;
  /** Toque: zona onde um arrasto de hover precisa começar (labirintos). */
  touch?: { startZone?: StartZone };

  // ---- F5: slide vinculado e camada de VN (opcionais; FORMATO §5.3) ----
  // Quem CONSOME o slide (render, runtime, verificador, editor ao desenhar) usa o slide RESOLVIDO
  // (`resolveSlide`): ele não tem nenhum destes campos — a herança e o layout já estão aplicados.
  /** Herança explícita por ID (nunca "o slide de cima"). Com ela, `objects` = só os PRÓPRIOS. */
  inherits?: SlideInheritance;
  /** Fala deste slide (dado; mostrada pelas vagas do layout). Não herda. */
  line?: DialogueLine;
  /**
   * Sobrescritas por objeto herdado ou do layout (chave = ObjectId; nunca um objeto PRÓPRIO, que
   * se edita direto). Valem também para quem herda deste slide.
   */
  overrides?: Record<ObjectId, ObjectOverride>;
  /**
   * Objetos herdados (ou do layout) removidos AQUI e em quem herda deste slide (para esconder só
   * nesta fala, use `overrides[id].hidden`). Nunca um objeto próprio.
   */
  removed?: ObjectId[];
  /**
   * Layout de jogo (Slide Mestre de VN: caixa, nome, retrato, avanço). Ausente = o da base (ou
   * nenhum, sem base); `null` = nenhum, mesmo que a base tenha.
   */
  layout?: LayoutId | null;

  // ---- F6: lógica sem código (opcionais; FORMATO §5.9). GUARDA: aceitos por padrão desde o fechamento
  // da F6 (`F6_SLIDE_FIELDS`; recusados com `{ f6: 'refuse' }`); quem joga a lógica valida com
  // `ENGINE_ACCEPT`. São do PRÓPRIO
  // slide: um slide vinculado (F5) não os herda da base.
  /** Temporizadores ("Após N s" / "A cada N s"). */
  timers?: SlideTimer[];
  /** Regras do Slide ("Quando…"). */
  watches?: Watch[];
  /**
   * "Mostrar na sequência só quando…": falsa = a navegação SEQUENCIAL (`next`/`prev`, auto-avanço,
   * tocar em qualquer lugar → `next`, `first`/`last`) pula o slide como um oculto; `goto`, `call`,
   * `return`, `lastViewed`, `load`, `retry` e `?slide=` ENTRAM mesmo com ela falsa. Contexto
   * `trigger`. Cópia em `Section.conditional` (como `hidden`), mantida por `syncSectionCopies`.
   * Oculto + `showWhen`: o oculto vence. FORMATO §5.9.3.
   */
  showWhen?: ExprSource;
  /**
   * HUD do capítulo (`Chapter.hud`) neste slide: `'hide'` = não aparece (título, cena, créditos);
   * `'show'` = aparece MESMO num slide com `module` (onde o padrão é oculto — o HUD cobriria as zonas
   * de toque do minigame). Ausente = o padrão (mostra; oculto em slide com `module`). FORMATO §5.9.4.
   */
  hud?: 'hide' | 'show';

  // ---- F8 (S0 marco 1; F8.07 — inertes até lá; FORMATO §5.1). Do PRÓPRIO slide: um slide vinculado não os herda. ----
  /** "Momento de peso": o Auto e o Pular PARAM neste slide (o jogador continua com um toque). Ausente = `false`. */
  autoStop?: boolean;
  /** O Auto SEGURA este slide por `autoHoldMs` a mais antes de seguir (o Pular passa direto). Ausente = 0. */
  autoHoldMs?: Ms;

  // ---- Efeitos Artísticos (arquiteto, 27/10/2026 — docs/EFEITOS_ARTISTICOS.md §2; aditivo e opcional) ----
  /**
   * Filtro do Slide AO VIVO (memória, noite, terror…), desenhado pelo `@vnbobo/render` com CSS sobre o palco.
   * Ausente = sem filtro. Do PRÓPRIO slide (como `hud`/`autoStop`): um slide vinculado NÃO o herda — para a cena
   * inteira o editor grava em cada slide pelo alcance "Aplicar a". Valores efetivos: `resolveSlideFilter`.
   */
  filter?: SlideFilter;
}

/** ID de preset do Filtro do Slide (`SLIDE_FILTER_PRESET_IDS`). */
export type SlideFilterPresetId =
  | 'memory'
  | 'flashback'
  | 'black-white'
  | 'noir'
  | 'dream'
  | 'night'
  | 'sunset'
  | 'cold'
  | 'tension'
  | 'horror'
  | 'vhs'
  | 'faded'
  | 'old-film'
  | 'trance';

/** Mistura da camada de tom (`mix-blend-mode` do CSS). */
export type SlideFilterBlend = 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'color';

/**
 * Filtro do Slide (docs/EFEITOS_ARTISTICOS.md §2). Efetivo = neutro ← `preset` ← campos deste objeto (campo a campo;
 * uma camada — `tint`, `vignette`, `grain`, `scanlines` — do slide substitui a do preset inteira e `null` a desliga),
 * e então `intensity` aproxima tudo do neutro. Regra compartilhada: `resolveSlideFilter` (formato).
 */
export interface SlideFilter {
  /** Ponto de partida (galeria). Ausente = só os ajustes abaixo. */
  preset?: SlideFilterPresetId;
  /** Força geral 0..1 (0 = sem filtro). Padrão 1. */
  intensity?: Fraction;
  /**
   * `stage` (padrão) = fundo + objetos do palco; ficam FORA os objetos `ui` e os do layout de fala (a caixa de fala
   * continua legível). `all` = o slide inteiro.
   */
  scope?: 'stage' | 'all';
  /** CSS `brightness()`: 0..3, neutro 1. */
  brightness?: number;
  /** CSS `contrast()`: 0..3, neutro 1. */
  contrast?: number;
  /** CSS `saturate()`: 0..3, neutro 1. */
  saturate?: number;
  /** CSS `sepia()`: 0..1. */
  sepia?: Fraction;
  /** CSS `grayscale()`: 0..1. */
  grayscale?: Fraction;
  /** CSS `hue-rotate()`: graus −180..180. */
  hueRotate?: Deg;
  /** CSS `invert()`: 0..1. */
  invert?: Fraction;
  /** CSS `blur()`: pt do palco, 0..20. */
  blur?: Pt;
  /** Camada de cor por cima, com mistura. */
  tint?: { color: Color; amount: Fraction; blend?: SlideFilterBlend } | null;
  /** Vinheta: `size` = raio livre (fração da meia-diagonal), `softness` = largura da transição. */
  vignette?: { amount: Fraction; color?: Color; size?: Fraction; softness?: Fraction } | null;
  /**
   * Granulação: `size` 0..1 (fino → grosso). `animated` = ruído que muda (passos de ~12 fps); PARA com
   * `prefers-reduced-motion`/`PlayerPrefs.reduceMotion` e no celular fraco (fica estático).
   */
  grain?: { amount: Fraction; size?: Fraction; animated?: boolean } | null;
  /** Linhas de varredura (CRT/VHS): `spacing` em pt do palco, 1..20. */
  scanlines?: { amount: Fraction; spacing?: Pt } | null;
}
