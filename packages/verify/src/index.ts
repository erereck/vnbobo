/**
 * @vnbobo/verify — verificador de FLUXO e checagens estáticas (roda em cada build e na
 * importação; resultado vai para `ImportReport.flow` e para o terminal).
 *
 * PURO (sem DOM/Node): recebe o projeto já carregado. Usa a semântica de navegação do
 * formato (`resolveSequential`, `forEachAction`, `childActionLists`, `forEachReference`) —
 * nunca reimplementa.
 *
 * Grafo: nós = slides; arestas = toda ação de navegação alcançável (cliques, hovers, links
 * de texto, avanço por toque `tapActions`, auto-avanço `afterMs` → `resolveSequential(next)`,
 * `next` no último slide → `endShow` ou `chapter.start` (`Chapter.onEnd`), entrada/saída
 * (navegação no `onExit` é IGNORADA pelo runtime: não gera aresta, gera aviso), input do
 * slide, escolhas, desafios/módulos (`onWin`/`onLose`/`onSkip`/`outcomes` — módulos não
 * navegam sozinhos), `call`/`return` (retorno = volta a quem chamou), `randomGoto` (todas
 * as saídas), `lastViewed` (dinâmico: qualquer predecessor), a sobreposição de pausa
 * (`Chapter.pauseSlide`: navega a partir de qualquer slide do capítulo)).
 * Condições (`when`, `if`) entram como arestas CONDICIONAIS (todas consideradas possíveis).
 * Numa lista de ações vale a ÚLTIMA navegação (FORMATO §8.1): as anteriores anuladas por uma
 * incondicional não geram aresta (`flow.navShadowed`). Detalhes em `graph.ts` e no CONTRACT.md.
 */
export type {
  ChapterFlowStats,
  FlowEdge,
  FlowGraph,
  FlowOptions,
  ModuleOutcomeMode,
  ScriptVars,
  // W17 (erick-08; pedido 2a do pipeline): a causa de uma sequência inalcançável, para o painel do editor
  UnreachableCause,
  VerifyCode,
  VerifyIssue,
  VerifyOptions,
  VerifyReport,
} from './types.ts';
export { VERIFY_CODES, VERIFY_CONFIG, isProprietaryFont } from './config.ts';
export { buildFlowGraph } from './graph.ts';
// W17 (codigo-05): as comparações variável × literal — uma implementação para o verificador e o construtor do editor
export { COMPARE_OPS, exprLiteral, variableComparisons, type ExprLiteral } from './expr.ts';
// F6 (Pedido 1 da L03, W13 onda 1): o grafo do Mapa do Jogo (L09)
export {
  buildMapGraph,
  type MapBadge,
  type MapEdge,
  type MapGraph,
  type MapNode,
  type MapNodeKind,
  type MapOptions,
  type MapSideEdge,
} from './map.ts';
export { defaultMinTouchPt, hasBlockingIssues, verifyProject } from './verify.ts';
export { checkTouchTargets, type TouchCheckOptions } from './touch.ts';
export { checkPrivacy } from './privacy.ts';
