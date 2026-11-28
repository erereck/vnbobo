/**
 * Catálogo das funções que as EXPRESSÕES podem chamar, por contexto. Usado pelo validador
 * (função desconhecida ou aridade errada = erro), pelo verificador e pelo editor; o runtime
 * implementa exatamente estas (`createEvalContext`).
 *
 * Contextos:
 * - `game`: condições e valores do jogo (`when`, `cond`, `setVar.value`, `visibleWhen`,
 *   `enabledWhen`, templates de texto; F6: `imageExpr`, `meter`, `SlideTimer.when`) — embutidas +
 *   TODAS as funções do jogo (inclusive `slideTime()`).
 * - `trigger` (F6): condições que dependem de MUDANÇAS (`Watch.when`, `Slide.showWhen`,
 *   `Advance.when`) — o `game` SEM `slideTime()` nem `rand()`: o tempo e o sorteio mudam sem
 *   "mudança" (uma regra com `slideTime() > 3000` nunca dispararia; um `Advance.when` com ela num
 *   slide com auto-avanço travaria o jogo). Mensagem: "use um temporizador (Após/A cada N segundos)".
 * - `profile`: `Chapter.unlockWhen` (tela de título, sem jogo carregado) — embutidas +
 *   `completed`, `flag` e (F8) `hasSave`.
 * - `anim`: fórmulas de animação (`#ppt_x`, `$`) — só as embutidas.
 */
import type { ExprAst } from './expr/ast.ts';
import { BUILTIN_FUNCTIONS } from './expr/eval.ts';
import { tryParseExpr } from './expr/parser.ts';

export type ExprContextKind = 'game' | 'trigger' | 'profile' | 'anim';

export type GameParamType = 'slideId' | 'objectRef' | 'chapterId' | 'tableId' | 'string' | 'any';

export interface GameFunctionSpec {
  name: string;
  params: readonly { name: string; type: GameParamType }[];
  returns: 'boolean' | 'string' | 'number' | 'any';
  /**
   * Onde pode ser chamada (`game` sempre inclui as de `profile`; `trigger` = as de `game` menos
   * `TRIGGER_FORBIDDEN_FUNCTIONS`).
   */
  contexts: readonly ExprContextKind[];
  description: string;
}

/** Funções do jogo (implementadas pelo runtime). Nome novo? Entra AQUI primeiro. */
export const GAME_FUNCTIONS: readonly GameFunctionSpec[] = [
  {
    name: 'visited',
    params: [{ name: 'slide', type: 'slideId' }],
    returns: 'boolean',
    contexts: ['game'],
    description: 'O slide já foi visitado nesta partida (conjunto sem limite, não o histórico).',
  },
  {
    name: 'table',
    params: [
      { name: 'id', type: 'tableId' },
      { name: 'key', type: 'any' },
      { name: 'field', type: 'string' },
    ],
    returns: 'any',
    contexts: ['game'],
    description: 'Campo de uma linha de tabela de dados (`null` se não existir).',
  },
  { name: 'chapter', params: [], returns: 'string', contexts: ['game'], description: 'ID do capítulo atual.' },
  { name: 'slide', params: [], returns: 'string', contexts: ['game'], description: 'ID do slide atual.' },
  {
    name: 'visible',
    params: [{ name: 'ref', type: 'objectRef' }],
    returns: 'boolean',
    contexts: ['game'],
    description:
      'Visibilidade EFETIVA: estado do mundo (ObjectId > identidade); sem estado, a base do objeto se ele estiver no slide atual, senão true (ex. ChecarSeMorreu).',
  },
  {
    name: 'textOf',
    params: [{ name: 'ref', type: 'objectRef' }],
    returns: 'string',
    contexts: ['game'],
    description: 'Texto efetivo: estado do mundo; sem estado, o texto do objeto no slide atual, senão "".',
  },
  {
    name: 'completed',
    params: [{ name: 'chapter', type: 'chapterId' }],
    returns: 'boolean',
    contexts: ['game', 'profile'],
    description: 'O capítulo foi concluído (`completeChapter`) — perfil do jogador.',
  },
  {
    name: 'flag',
    params: [{ name: 'name', type: 'string' }],
    returns: 'any',
    contexts: ['game', 'profile'],
    description: 'Flag global do perfil do jogador (`setFlag`); `null` se não existir.',
  },
  {
    name: 'slideTime',
    params: [],
    returns: 'number',
    contexts: ['game'],
    description:
      'F6: ms desde o FIM da transição de entrada do slide, no relógio do JOGO (0 durante a transição; a pausa congela). Ex.: a barra do QTE `max(0, 5000 - slideTime())`. Fora do contexto `trigger` (use um temporizador).',
  },
  // F8 (S0 marco 1; FORMATO §9, §10.5): a PASSAGEM (runtime da F8.14 — até lá stubs inertes) e o índice de saves (F8.04)
  {
    name: 'here',
    params: [{ name: 'slide', type: 'slideId' }],
    returns: 'boolean',
    contexts: ['game'],
    description:
      'F8: o slide foi visitado NESTA PASSAGEM pela seção atual (FORMATO §10.5); slide de outra seção = false. O visited() de sempre não muda.',
  },
  {
    name: 'times',
    params: [{ name: 'slide', type: 'slideId' }],
    returns: 'number',
    contexts: ['game'],
    description: 'F8: quantas vezes o jogo ENTROU no slide nesta passagem pela seção atual (0 fora dela).',
  },
  {
    name: 'chosen',
    params: [{ name: 'slide', type: 'slideId' }],
    returns: 'any',
    contexts: ['game'],
    description: 'F8: o ObjectId do item de `choices` escolhido por último no menu do slide nesta passagem, ou null.',
  },
  {
    name: 'hasSave',
    params: [],
    returns: 'boolean',
    contexts: ['game', 'profile'],
    description:
      'F8: há algum save (manual, quick ou automático) — o Continuar do título desenhado (`enabledWhen`). Síncrono, sobre o índice de saves. Depois da F8 (PE40): num projeto com `titleSlide` ou `saveable: false`, só conta save num lugar que grava (`isSaveablePlace`).',
  },
  // Depois da F8 (PE41)
  {
    name: 'replaying',
    params: [],
    returns: 'boolean',
    contexts: ['game'],
    description:
      'Depois da F8 (PE41): uma REVISITA está rodando (`startChapter` `mode: replay`; nada é gravado e o perfil não ganha capítulo concluído). Fora dela = false.',
  },
];

/**
 * Funções da F6 (GUARDA, FORMATO §5.9.9): com `{ f6: 'refuse' }` (quem não joga a lógica — o padrão é
 * `accept` desde o fechamento da F6) os validadores RECUSAM a chamada com a mensagem da F6 — só "função
 * desconhecida" não bastaria, porque o validador conhece a função.
 */
export const F6_FUNCTIONS: readonly string[] = ['slideTime'];

/**
 * Funções RECUSADAS no contexto `trigger` (regras, `showWhen`, `Advance.when`): mudam sem "mudança"
 * de variável/mundo/visitados. Embutidas (`rand`) inclusive.
 */
export const TRIGGER_FORBIDDEN_FUNCTIONS: readonly string[] = ['slideTime', 'rand'];

/** Mensagem do contexto `trigger` para `slideTime()`/`rand()`. */
export const TRIGGER_FORBIDDEN_MESSAGE = 'use um temporizador (Após/A cada N segundos)';

/** Aridade das funções EMBUTIDAS (`[mín, máx]`; máx `Infinity` = variádica). */
export const BUILTIN_ARITY: Readonly<Record<string, readonly [number, number]>> = {
  abs: [1, 1],
  ceil: [1, 1],
  floor: [1, 1],
  round: [1, 1],
  trunc: [1, 1],
  sign: [1, 1],
  sqrt: [1, 1],
  exp: [1, 1],
  ln: [1, 1],
  log10: [1, 1],
  sin: [1, 1],
  cos: [1, 1],
  tan: [1, 1],
  asin: [1, 1],
  acos: [1, 1],
  atan: [1, 1],
  sinh: [1, 1],
  cosh: [1, 1],
  tanh: [1, 1],
  deg: [1, 1],
  rad: [1, 1],
  atan2: [2, 2],
  min: [1, Infinity],
  max: [1, Infinity],
  clamp: [3, 3],
  rand: [1, 2],
  int: [1, 1],
  num: [1, 1],
  str: [1, 1],
  bool: [1, 1],
  len: [1, 1],
  lower: [1, 1],
  upper: [1, 1],
  trim: [1, 1],
  contains: [2, 2],
  startsWith: [2, 2],
  endsWith: [2, 2],
  has: [2, 2],
  count: [1, 1],
  indexOf: [2, 2],
  at: [2, 2],
  // F7 (W15): texto/lista — o ⌫ do Teclado de senha
  left: [2, 2],
  slice: [2, 3],
  // F8 (S0 marco 1): lista → texto ("Conchas: {join(conchas, ", ")}")
  join: [2, 2],
};

function gameFunction(name: string, ctx: ExprContextKind): GameFunctionSpec | undefined {
  const where = ctx === 'trigger' ? 'game' : ctx;
  return GAME_FUNCTIONS.find((f) => f.name === name && f.contexts.includes(where));
}

/** Problemas de funções numa AST já analisada (nome desconhecido no contexto, aridade). */
export function functionIssues(ast: ExprAst, ctx: ExprContextKind): string[] {
  const out: string[] = [];
  const walk = (n: ExprAst): void => {
    switch (n.k) {
      case 'call': {
        const builtin = BUILTIN_ARITY[n.name];
        if (ctx === 'trigger' && TRIGGER_FORBIDDEN_FUNCTIONS.includes(n.name)) {
          out.push(`${n.name}() não vale numa regra nem em "mostrar/avançar só quando": ${TRIGGER_FORBIDDEN_MESSAGE}`);
        } else if (builtin && Object.hasOwn(BUILTIN_FUNCTIONS, n.name)) {
          const [min, max] = builtin;
          if (n.args.length < min || n.args.length > max)
            out.push(
              `${n.name}: esperado ${min === max ? min : `${min}..${max === Infinity ? 'n' : max}`} argumento(s), veio ${n.args.length}`,
            );
        } else {
          const spec = gameFunction(n.name, ctx);
          if (!spec) out.push(`função desconhecida neste contexto (${ctx}): ${n.name}`);
          else if (n.args.length !== spec.params.length)
            out.push(`${n.name}: esperado ${spec.params.length} argumento(s), veio ${n.args.length}`);
        }
        n.args.forEach(walk);
        return;
      }
      case 'list':
        n.items.forEach(walk);
        return;
      case 'un':
        walk(n.arg);
        return;
      case 'bin':
      case 'and':
      case 'or':
        walk(n.l);
        walk(n.r);
        return;
      case 'cond':
        walk(n.c);
        walk(n.t);
        walk(n.f);
        return;
      default:
        return;
    }
  };
  walk(ast);
  return out;
}

/** Erro de sintaxe ou de função de uma expressão-fonte (null = ok). */
export function checkExpr(source: string, ctx: ExprContextKind): string | null {
  const r = tryParseExpr(source);
  if (!r.ok) return `expressão inválida: ${r.error.message}`;
  const issues = functionIssues(r.ast, ctx);
  return issues.length ? issues.join('; ') : null;
}
