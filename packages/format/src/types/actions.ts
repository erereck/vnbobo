/**
 * Ações tipadas (camada "sem código"). União discriminada pelo campo `do`.
 *
 * SEMÂNTICA DE UMA LISTA DE AÇÕES (`Action[]`) — normativa, implementada pelo runtime
 * (`runActions`) e documentada em FORMATO §8.1:
 * 1. As ações rodam em ordem. Cada uma pode ter `when` (condição); se falsa, é pulada.
 * 2. PONTOS DE SUSPENSÃO (a lista espera e só então continua): `wait`, `prompt`,
 *    `message` com `style: 'modal'`, `challenge`, `startModule` e `runScript`
 *    (`SUSPENDING_ACTIONS`). Toast não suspende.
 * 3. NAVEGAÇÃO (`NAVIGATION_ACTIONS`) NUNCA interrompe a lista: o pedido vai para um
 *    ACUMULADOR e é executado quando a lista de NÍVEL MAIS ALTO termina — inclusive depois
 *    de suspensões (um `wait` NÃO dispara a navegação). Se houver vários pedidos, vale o
 *    ÚLTIMO (aviso no log). Listas aninhadas (`if`, `onFull`, `prompt.then`, resultados de
 *    desafio/módulo) usam o MESMO acumulador. (Igual ao VBA: o código depois do
 *    `GoToSlide` roda, e o slide só troca quando a macro termina.)
 * 4. O slide só "sai" quando a navegação acumulada é executada (ou por outra navegação
 *    externa: toque do jogador, auto-avanço). Ao sair, o sinal de cancelamento da lista é
 *    abortado: as ações restantes são puladas e a navegação acumulada é DESCARTADA.
 * 5. Uma ação que falha (alvo inexistente, expressão inválida) é registrada no log e
 *    ignorada; a lista continua — o equivalente seguro do `BreakOnAllErrors=0`.
 * 6. `unsupported` é sempre ignorada em runtime (fica para o relatório/editor).
 * 7. `onExit` roda ANTES de o slide novo ser resolvido e montado; navegação pedida dentro
 *    dele é ignorada (com log). Durante uma transição a entrada do jogador é ignorada.
 * 8. Dentro da SOBREPOSIÇÃO de pausa (`Chapter.pauseSlide`), uma navegação fecha a pausa e
 *    navega a partir do slide de baixo (que roda o seu `onExit`); `resume` só fecha.
 */
import type {
  AssetId,
  ChapterId,
  ExprSource,
  Fraction,
  JsonObject,
  JsonValue,
  ModuleId,
  Ms,
  ObjectId,
  SaveSlotId,
  SlideId,
  TemplateString,
  TrackId,
  VariableName,
} from './common.ts';

/** Campos comuns a todas as ações. */
export interface ActionBase {
  /** Condição opcional; a ação só roda se avaliar verdadeiro. */
  when?: ExprSource;
  /** Nota livre (editor/importador). Ignorada pelo runtime. */
  note?: string;
}

/**
 * Alvo de ação sobre objeto: um ObjectId exato (em QUALQUER slide) ou uma identidade
 * (`identity`), que atinge todos os objetos com aquela identidade em todos os slides.
 */
export type ObjectRef = ObjectId | { identity: string };

// --- Navegação --------------------------------------------------------------

/** Ir para um slide pelo ID estável (alcança slides ocultos). */
export interface GotoAction extends ActionBase {
  do: 'goto';
  slide: SlideId;
}
/** Próximo slide na ordem do projeto. A partir de um slide visível pula os ocultos; a partir de um oculto vai para o seguinte (DECISOES #18b). */
export interface NextAction extends ActionBase {
  do: 'next';
}
/** Slide anterior (mesma regra de ocultos que `next`). */
export interface PrevAction extends ActionBase {
  do: 'prev';
}
/**
 * Primeiro slide VISÍVEL do capítulo atual (`resolveSequential 'first'`). Pergunta aberta ao
 * Erick: no PowerPoint, "primeiro slide" com o slide 1 oculto (ep2/ep3) — o perfil pode
 * gravar `goto` explícito quando a intenção for outra (ex. "Voltar ao menu" = `endShow`).
 */
export interface FirstAction extends ActionBase {
  do: 'first';
}
/** Último slide VISÍVEL do capítulo atual. */
export interface LastAction extends ActionBase {
  do: 'last';
}
/**
 * Último slide visto: `history[-2]` (o atual é o último do histórico). Entra no histórico
 * como qualquer navegação, então repetir vai e volta entre dois slides, como no PowerPoint.
 */
export interface LastViewedAction extends ActionBase {
  do: 'lastViewed';
}
/**
 * Fim da apresentação: volta ao slide que abriu o capítulo (`GameState.returnTo`, ex. o
 * launcher) ou, sem ele, a `Project.start`. No capítulo de `Project.start`, volta à tela de
 * título do player.
 */
export interface EndShowAction extends ActionBase {
  do: 'endShow';
}
/**
 * Chamar: empilha `{ returnTo: atual, callee: slide }` e vai para `slide` (ficha do
 * paciente, "conversar e voltar ao hub"). Pilha cheia (`CALL_STACK_LIMIT`): descarta o
 * quadro mais antigo, com aviso.
 */
export interface CallAction extends ActionBase {
  do: 'call';
  slide: SlideId;
}
/**
 * Voltar da chamada: desempilha e REENTRA em `returnTo` (onEnter e timeline recomeçam).
 * Pilha vazia → `fallback` (padrão `next`), resolvido como uma navegação normal a partir deste
 * slide. A pilha ATUAL não sobrevive a newGame, startChapter e gameOver (fica vazia) nem a load
 * e retry (substituída pela do save / do checkpoint).
 */
export interface ReturnAction extends ActionBase {
  do: 'return';
  fallback?: 'next' | 'none';
  /**
   * Depois da F8 (PE34): com a pilha VAZIA, roda estas ações NO LUGAR do `fallback` (ex. ir ao título, ou a um
   * índice) — a "reserva" de uma tela de consulta aberta sem `call`. Com quadro na pilha, é ignorada. Ausente = o
   * `fallback` (como antes). Um consumidor de antes recusa o campo.
   */
  else?: Action[];
}
/** Sorteia um destino (RNG com semente do runtime). `weights` alinhado com `slides`. */
export interface RandomGotoAction extends ActionBase {
  do: 'randomGoto';
  slides: SlideId[];
  weights?: number[];
}

// --- Externo / mídia / áudio -------------------------------------------------

/** Abre URL externa (nova aba). */
export interface UrlAction extends ActionBase {
  do: 'url';
  href: string;
}
/** Controla um objeto de mídia (áudio/vídeo) do slide. */
export interface MediaAction extends ActionBase {
  do: 'media';
  target: ObjectId;
  op: 'play' | 'pause' | 'toggle' | 'stop';
  /** Para `play`: posição inicial (ms, relativa ao início do recorte). */
  fromMs?: Ms;
}
/** Efeito sonoro (canal SFX). `stopAll` para todos os SFX. */
export interface SoundAction extends ActionBase {
  do: 'sound';
  asset?: AssetId;
  volume?: Fraction;
  stopAll?: boolean;
}
/** Música de fundo (canal BGM). `track: null` = silêncio. Mesma faixa não reinicia (a menos que `restart`). */
export interface MusicAction extends ActionBase {
  do: 'music';
  track: TrackId | null;
  fadeMs?: Ms;
  volume?: Fraction;
  restart?: boolean;
}

// --- Variáveis e lógica -------------------------------------------------------

/** Define (`set`) ou soma (`add`) o resultado de uma expressão a uma variável declarada. */
export interface SetVarAction extends ActionBase {
  do: 'setVar';
  name: VariableName;
  op: 'set' | 'add';
  value: ExprSource;
}
/** Se/Senão. */
export interface IfAction extends ActionBase {
  do: 'if';
  cond: ExprSource;
  then: Action[];
  else?: Action[];
}
/** Adiciona item a uma variável-lista (inventário). `max` = capacidade; se cheia, roda `onFull`. Duplicatas são ignoradas. */
export interface GiveItemAction extends ActionBase {
  do: 'giveItem';
  list: VariableName;
  item: ExprSource;
  max?: number;
  onFull?: Action[];
}
/** Remove item de uma variável-lista. */
export interface RemoveItemAction extends ActionBase {
  do: 'removeItem';
  list: VariableName;
  item: ExprSource;
}

// --- Estado do mundo (persistente, vai para o save) ---------------------------

/** Mostra objetos (em qualquer slide; persiste no estado do mundo). */
export interface ShowAction extends ActionBase {
  do: 'show';
  targets: ObjectRef[];
  fadeMs?: Ms;
}
/** Oculta objetos (em qualquer slide; persiste no estado do mundo). Ex.: `Assassinar`. */
export interface HideAction extends ActionBase {
  do: 'hide';
  targets: ObjectRef[];
  fadeMs?: Ms;
}
/** Troca o texto de um objeto (substitui todos os trechos, mantendo o estilo do primeiro). */
export interface SetTextAction extends ActionBase {
  do: 'setText';
  target: ObjectRef;
  text: TemplateString;
}
/**
 * Troca a imagem de um objeto. Use `asset` (literal) OU `assetExpr` (expressão que
 * resulta num AssetId, ex. `table("cartas", carta, "img")`) — exatamente um dos dois.
 */
export interface SetImageAction extends ActionBase {
  do: 'setImage';
  target: ObjectRef;
  asset?: AssetId;
  assetExpr?: ExprSource;
}
/** Move um objeto (posição em pt no referencial do pai). */
export interface SetPosAction extends ActionBase {
  do: 'setPos';
  target: ObjectRef;
  x?: ExprSource;
  y?: ExprSource;
}

// --- Sistema: save, menus, fluxo de jogo --------------------------------------

/**
 * Salvar. `slot` ausente = abre o seletor de slots. Um save MANUAL grava o estado ATUAL
 * (`onEnterApplied: true`; dentro da pausa, o slide de baixo). `auto` = o slot
 * `auto:<capítulo atual>` com o instantâneo de ENTRADA do slide.
 */
export interface SaveAction extends ActionBase {
  do: 'save';
  slot?: SaveSlotId;
  /**
   * F6 (sem guarda: um player antigo mostra o nome padrão) — nome do local no slot ("Parque",
   * "Cassino": o "nome do local" do ponto de save do JANTAR). Ausente = o de hoje (capítulo · seção).
   */
  label?: TemplateString;
}
/**
 * Carregar (restaura TUDO — DECISOES #9). `slot` ausente = abre o seletor; `latest` =
 * "Continuar": o save mais recente entre os slots manuais, `quick` e `auto:*` (autosaves
 * nunca são de slides não elegíveis, então nunca caem em game over/menu).
 */
export interface LoadAction extends ActionBase {
  do: 'load';
  slot?: SaveSlotId | 'latest';
}
/**
 * Novo jogo: variáveis no `initial`, mundo vazio, histórico/visitados/pilha/checkpoint
 * limpos, semente NOVA, tempo de jogo 0; vai para `Project.start` (ou início do capítulo).
 * O perfil do jogador (lidos, capítulos concluídos, preferências) é preservado.
 */
export interface NewGameAction extends ActionBase {
  do: 'newGame';
  chapter?: ChapterId;
  /**
   * Depois da F8 (PE31): antes de começar, o player pergunta (diálogo NATIVO no idioma do jogo, `GameUi.confirm`)
   * "Começar um jogo novo?"; Não = nada acontece. Sem interface que pergunte (`confirm` ausente no `GameUi`) = segue
   * sem perguntar. Ausente/false = sem pergunta (como antes).
   */
  confirm?: boolean;
}
/**
 * Abre um capítulo (launcher). Variáveis `series` vêm do jogo em andamento nesta sessão,
 * senão do save mais recente do PROJETO (qualquer capítulo), senão `initial`.
 * - `start`: vai a `chapter.start`; zera as variáveis `scope: 'chapter'` DESTE capítulo,
 *   desfaz as mudanças de mundo feitas nele (`WorldOverride.chapter`), limpa pilha e
 *   histórico e tira dos visitados os slides do capítulo.
 * - `continue`: posição, mundo e variáveis do capítulo vêm do save mais recente DESTE
 *   capítulo (`SaveStore.latest({ chapter })`); as `series` seguem a regra acima. Sem save
 *   do capítulo = `start`.
 * Em ambos, `GameState.returnTo` = o slide que pediu (o `endShow` volta para ele).
 * - `replay` (F8 — S0 marco 1; runtime da F8.09, até lá registrada e ignorada; FORMATO §4.2): a REVISITA — sessão
 *   separada da campanha (sem autosave, fora do `latest()`, passagem nova, Salvar desabilitado), `at` + `set`
 *   aplicados antes do 1º `onEnter`; ao terminar volta a quem abriu. Um consumidor de antes da F8 recusa o valor.
 */
export interface StartChapterAction extends ActionBase {
  do: 'startChapter';
  chapter: ChapterId;
  mode: 'start' | 'continue' | 'replay';
  /** F8 — só com `replay`: slide DO capítulo onde a revisita começa (integridade). Ausente = `chapter.start`. */
  at?: SlideId;
  /** F8 — só com `replay`: variáveis aplicadas antes do 1º `onEnter` (declaradas; valor do tipo — integridade). */
  set?: Record<VariableName, JsonValue>;
  /**
   * Depois da F8 (PE30) — só com `replay`: o ALCANCE da revisita. `'section'` = a revisita termina quando o jogo
   * entraria num slide FORA da seção do slide em que ela começou (`at`, senão `chapter.start`); `'chapter'` = fora do
   * capítulo revisitado (o encadeamento do fim do capítulo, um `goto`/`call` para outro capítulo). Ao terminar, faz o
   * mesmo que o `endShow` da revisita: devolve a partida a quem abriu. A sobreposição de pausa (`pauseSlide`) NÃO
   * conta como entrada. Ausente = `PlayerSettings.replayUntil`, senão o de antes (F8.09: segue até um fim que volta ao
   * título).
   */
  until?: 'section' | 'chapter';
}
/**
 * Abre a pausa: o slide congela (timeline, módulo, áudio) e não reinicia ao voltar. Monta
 * `Chapter.pauseSlide` como sobreposição, ou a pausa nativa do player.
 */
export interface PauseAction extends ActionBase {
  do: 'pause';
}
/** Fecha a pausa/menu aberto e retoma o slide congelado (o `Despausar` do SUB). */
export interface ResumeAction extends ActionBase {
  do: 'resume';
}
/**
 * Abre um menu do player (`inventory` = o `pauseSlide` do capítulo, se houver). `pause`,
 * `save`, `settings` e `inventory` são sobreposições (o slide congela e volta); `title`,
 * `chapters` e `load` são telas do player que tiram o jogador do slide (para o verificador,
 * saídas de jogo, não navegação para um slide).
 * F8 (S0 marco 1; F8.04 — até lá registrados e ignorados pelo runtime; FORMATO §8): `backlog` abre o Histórico de
 * falas por cima e volta ao MESMO slide (sobreposição); `quit` sai do jogo pelo hospedeiro
 * (`host.capabilities.quit`) — sem a capacidade (site), o botão com `quit` some. Um consumidor de antes da F8 recusa.
 */
export interface MenuAction extends ActionBase {
  do: 'menu';
  menu: MenuKind;
  /**
   * Depois da F8 (PE31) — só com `title` e `chapters` (as saídas que perdem o que não foi salvo; nos outros menus é
   * ignorado): antes de sair, o player pergunta (diálogo NATIVO no idioma do jogo, `GameUi.confirm`); Não = fica onde
   * está (dentro da pausa, a pausa continua aberta). Sem interface que pergunte = sai sem perguntar. Ausente/false =
   * sem pergunta (como antes).
   */
  confirm?: boolean;
}

/**
 * Depois da F8 (PE38): o TIPO de uma pergunta nativa de confirmação — escolhe o texto do diálogo do player (no idioma
 * do jogo): `title` "Voltar ao título?…", `chapters` "Ir para Capítulos?…", `newGame` "Começar um jogo novo?…". Usado
 * por `Interactions.confirm` (a pergunta antes do clique de um objeto); o mesmo conjunto do `ConfirmRequest` do runtime.
 */
export type ConfirmKind = 'title' | 'chapters' | 'newGame';

/** Os menus do player que a ação `menu` abre (F8: + `backlog`, `quit`). */
export type MenuKind = 'pause' | 'title' | 'save' | 'load' | 'chapters' | 'settings' | 'inventory' | 'backlog' | 'quit';
/** Marca o capítulo como concluído no PERFIL do jogador (desbloqueios: `completed(id)`). Ausente = o atual. */
export interface CompleteChapterAction extends ActionBase {
  do: 'completeChapter';
  chapter?: ChapterId;
}
/** Grava uma flag GLOBAL no perfil do jogador (sobrevive a Novo Jogo; lida por `flag(nome)`). */
export interface SetFlagAction extends ActionBase {
  do: 'setFlag';
  name: string;
  value: ExprSource;
}
/** Espera (suspende o resto da lista). */
export interface WaitAction extends ActionBase {
  do: 'wait';
  ms: Ms;
}
/** Pede texto ao jogador (campo nativo) e grava na variável; depois roda `then`. */
export interface PromptAction extends ActionBase {
  do: 'prompt';
  variable: VariableName;
  title?: TemplateString;
  placeholder?: string;
  maxLength?: number;
  numeric?: boolean;
  password?: boolean;
  then?: Action[];
}
/** Mensagem: `toast` (padrão, some sozinha) ou `modal` (precisa confirmar). */
export interface MessageAction extends ActionBase {
  do: 'message';
  text: TemplateString;
  style?: 'toast' | 'modal';
  ms?: Ms;
}
/** Marca um checkpoint (estado completo + música) para `retry`. */
export interface CheckpointAction extends ActionBase {
  do: 'checkpoint';
  label?: string;
}
/**
 * Volta ao último checkpoint (os implícitos de módulo/desafio inclusive) — com o estado, a
 * música e a PILHA de chamadas dele (a atual é descartada); sem checkpoint, ao save mais
 * recente (`load latest`); sem save, ao início do capítulo.
 */
export interface RetryAction extends ActionBase {
  do: 'retry';
}
/**
 * Game over. Com `slide`: vai a esse slide (que tem os próprios botões — o do SUB tem
 * "Retornar ao último save"), sem autosave. Sem `slide`: tela nativa de game over.
 * `offerRetry` = mostrar "Tentar de novo" (checkpoint); padrão true SEM `slide`, false COM.
 */
export interface GameOverAction extends ActionBase {
  do: 'gameOver';
  slide?: SlideId;
  offerRetry?: boolean;
}

// --- Scripts e módulos ------------------------------------------------------

/**
 * Chama uma função EXPORTADA (nomeada) de um módulo de script do projeto (`ModuleDecl.entry =
 * "scripts/…"`; na interface: "Executar macro:"). Normativo (F6, FORMATO §5.9.8): o host chama
 * `fn(api, ...args)` com o `ScriptApi` e os `args` POSICIONAIS; a lista ESPERA a promessa (ponto de
 * suspensão); erro = registrado (arquivo:linha) e a lista segue; a função NUNCA navega (decide gravando
 * uma variável e a lista segue com `if`).
 */
export interface RunScriptAction extends ActionBase {
  do: 'runScript';
  module: ModuleId;
  fn: string;
  args?: JsonValue[];
}
/**
 * Inicia um módulo (minigame) e roda o resultado ao terminar (mesmas regras de
 * `Slide.module`: checkpoint implícito, módulo nunca aplica recompensa).
 */
export interface StartModuleAction extends ActionBase {
  do: 'startModule';
  module: ModuleId;
  params?: JsonObject;
  onWin?: Action[];
  onLose?: Action[];
  outcomes?: Record<string, Action[]>;
  checkpoint?: SlideId;
}
/**
 * Desafio pulável ("Vencer / Perder / Pular"): placeholder para minigame ainda não
 * portado (DECISOES #5). Se `module` estiver declarado E registrado no runtime E a
 * preferência "pular minigames" estiver desligada, o módulo roda no lugar do cartão.
 * `onSkip` ausente = `onWin`. Recompensas são SÓ ações dos resultados (ex.:
 * `setVar money add 200` em `onWin`) — o módulo nunca as aplica, então pular = vencer.
 */
export interface ChallengeAction extends ActionBase {
  do: 'challenge';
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

/** Macro/ação original sem equivalente. Registrada e ignorada em runtime. */
export interface UnsupportedAction extends ActionBase {
  do: 'unsupported';
  /** Nome original (macro VBA, `ppaction://…`). */
  macro: string;
  reason: string;
  detail?: JsonObject;
}

export type Action =
  | GotoAction
  | NextAction
  | PrevAction
  | FirstAction
  | LastAction
  | LastViewedAction
  | EndShowAction
  | CallAction
  | ReturnAction
  | RandomGotoAction
  | UrlAction
  | MediaAction
  | SoundAction
  | MusicAction
  | SetVarAction
  | IfAction
  | GiveItemAction
  | RemoveItemAction
  | ShowAction
  | HideAction
  | SetTextAction
  | SetImageAction
  | SetPosAction
  | SaveAction
  | LoadAction
  | NewGameAction
  | StartChapterAction
  | PauseAction
  | ResumeAction
  | MenuAction
  | CompleteChapterAction
  | SetFlagAction
  | WaitAction
  | PromptAction
  | MessageAction
  | CheckpointAction
  | RetryAction
  | GameOverAction
  | RunScriptAction
  | StartModuleAction
  | ChallengeAction
  | UnsupportedAction;

export type ActionKind = Action['do'];

/** Ações que SUSPENDEM a lista até terminarem (regra 2 no topo do arquivo). `message` só se `modal`. */
export const SUSPENDING_ACTIONS: readonly ActionKind[] = [
  'wait',
  'prompt',
  'message',
  'challenge',
  'startModule',
  'runScript',
];

/** A ação suspende a lista? (`message` só quando `modal`.) */
export function isSuspendingAction(a: Action): boolean {
  if (a.do === 'message') return a.style === 'modal';
  return SUSPENDING_ACTIONS.includes(a.do);
}

/** Ações que agendam navegação (ver regra 3 no topo do arquivo). */
export const NAVIGATION_ACTIONS: readonly ActionKind[] = [
  'goto',
  'next',
  'prev',
  'first',
  'last',
  'lastViewed',
  'endShow',
  'call',
  'return',
  'randomGoto',
  'gameOver',
  'retry',
  'load',
  'newGame',
  'startChapter',
];

export function isNavigationAction(a: Action): boolean {
  return NAVIGATION_ACTIONS.includes(a.do);
}
