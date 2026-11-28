/**
 * Contrato de extensão (F8_DESENHO §3.1; ROTEIRO.md §12): a vitrine (03d) e as regras (03b) entram SÓ por aqui, sem
 * editar arquivo da 03a. Dono: F8.03a (marco B, com o teste da diretiva e do atributo falsos — `test/extension.test.ts`).
 *
 * - `registerDirective({ name, parse, compile })`: cada nome tem UM dono; repetido = erro no registro.
 * - `registerAttribute({ on, key, compile })`: atributo novo numa diretiva do núcleo ou na linha de opção (`opcao`).
 * - `CompileContext`: o palco do quadro corrente, resolvedores, efeitos, transição, ações, `breakSlide`, `hideBoxFor`
 *   e erros/avisos com arquivo:linha:coluna.
 * - F8.03a-fix (ganchos pedidos pela 03d): `registerChoiceHook` + `CompileContext.placeMenu` (a posição do menu, PE07);
 *   `CastCharacter.stature` (`estatura` do `elenco.json`, PE08) aplicada pelo núcleo na linha dos olhos da vaga.
 *
 * Os registros vão para o registro PADRÃO (`defaultRegistry()`); um compilador também aceita um registro próprio
 * (`createRegistry()`, `CompileInput.registry`) — é o que os testes usam para não sujar o padrão.
 */
import type { Action, Behavior, ConfirmKind, Effect, Ms, Rect, Transition } from '@vnbobo/format';
import type { AnimRole } from './anim.ts';
import type { ArgToken } from './args.ts';
import type { CastCharacter, CatalogImage } from './data.ts';
import type { DirectiveNode, OptionNode } from './parse.ts';
import type { AnimPrimitiveConfig, SourceLocation, StageConfig, StageSlotConfig, TextStyleConfig } from './types.ts';
import type { CompileResult } from './compile.ts';

export {
  parseArgs,
  namedArgs,
  positionalArgs,
  parsePercentBox,
  stripTrailingComment,
  type ArgToken,
  type ParsedArgs,
} from './args.ts';

/** Tipo de um item do palco. */
export type StageItemKind = 'character' | 'image' | 'fx' | 'fullscreen' | 'text' | 'button' | 'background';

/** Um item do palco do quadro corrente (um objeto do slide; pt, coordenadas do palco). */
export interface StageItem {
  /** Identidade estável no trecho (`pers:ANA`, `img:moldura`, `fx:brilho`, `tela:ilustracao_07`…). */
  readonly identity: string;
  readonly kind: StageItemKind;
  readonly layer: string;
  readonly name: string;
  readonly box: Rect;
  /** Alias da imagem corrente (imagens). */
  readonly alias?: string;
  /** Código do personagem. */
  readonly code?: string;
  /** Chave de `Character.sprites` da imagem corrente. */
  readonly spriteKey?: string;
  readonly arc?: string;
  /** Vaga do personagem. */
  readonly slot?: string;
  /**
   * Deslocamento vertical (pt) na vaga — o `dy=` da vitrine (PE08). O núcleo SOMA na caixa em toda reposição do
   * personagem na vaga (`@expr`), por cima da `estatura`; um `@entra` novo começa sem ele. Plantão, fechamento da 2b.
   */
  readonly offsetY?: number;
  readonly flipH?: boolean;
  readonly rot?: number;
  /** Opacidade (0..1). */
  readonly alpha?: number;
  /** `de=COD` (dono do inserto, para as regras). */
  readonly owner?: string;
  /** Texto (objeto de texto/botão). */
  readonly text?: string;
  readonly style?: string;
  /** Ação do botão (`acao=`), resolvida na montagem. */
  readonly action?: string;
  /** PE31 (v0.6): o atributo posicional `confirmar` do `@botao` (pergunta antes de sair; `confirm: true`). */
  readonly confirm?: true;
  /**
   * ROTEIRO v0.7 (PE38): `confirmar=novo_jogo|titulo|capitulos` no `@botao` → `Interactions.confirm` (a pergunta
   * nativa ANTES de qualquer ação do clique). Vence o `confirmar` posicional (os dois juntos = aviso).
   */
  readonly confirmKind?: ConfirmKind;
  /** `se <cond>` → `visibleWhen`. */
  readonly cond?: { readonly source: string; readonly at: SourceLocation };
  readonly at: SourceLocation;
}

/** O palco do quadro corrente (as operações valem a partir do próximo slide). */
export interface StageApi {
  get(identity: string): StageItem | undefined;
  list(): readonly StageItem[];
  /** Põe (ou troca) o item pela identidade. */
  add(item: StageItem): void;
  update(identity: string, patch: Partial<Omit<StageItem, 'identity'>>): void;
  remove(identity: string): void;
  /** Identidade do personagem `COD` no palco (`pers:COD`). */
  characterIdentity(code: string): string;
}

/** Resolvedores (elenco, catálogo, vagas, regiões, âncoras, animações, estilos e dados do `palco*.json`). */
export interface ResolveApi {
  asset(alias: string): CatalogImage | undefined;
  cast(code: string): CastCharacter | undefined;
  slot(name: string): StageSlotConfig | undefined;
  /** Região nomeada de uma imagem (pt do palco, se a imagem está no palco; senão px da imagem). */
  region(alias: string, name: string): Rect | undefined;
  /** Âncora calibrada de uma imagem (px da imagem). */
  anchor(alias: string, name: string): { readonly x: number; readonly y: number } | undefined;
  anim(name: string): readonly AnimPrimitiveConfig[] | undefined;
  style(name: string): TextStyleConfig | undefined;
  /** Chave de topo do `palco*.json` que o núcleo não conhece (cartões, decorações…). */
  stageData(key: string): unknown;
  /** Dados extras do `CompileInput.data`. */
  data(key: string): unknown;
  /** Tamanho do palco (pt). */
  readonly stageSize: { readonly w: number; readonly h: number };
}

export type { AnimRole } from './anim.ts';

/** Efeito pedido para o próximo slide: por primitivas (como `anim=`) ou comportamentos prontos. */
export interface EffectRequest {
  /** Identidade do item alvo (no palco do próximo slide). */
  readonly identity: string;
  readonly primitives?: readonly AnimPrimitiveConfig[];
  readonly behaviors?: readonly Behavior[];
  readonly effectClass?: Effect['class'];
  /** Papel de `primitives` (`chegada`/`saida`, ROTEIRO.md §9.4); ausente = ênfase. */
  readonly role?: AnimRole;
  readonly intensity?: 'shake' | 'flash' | 'motion';
  readonly at?: SourceLocation;
}

/** O que uma diretiva/atributo recebe para compilar: o palco do quadro corrente, resolvedores e operações. */
export interface CompileContext {
  /** A cena e a posição da diretiva. */
  readonly scene: string;
  readonly at: SourceLocation;
  readonly stage: StageApi;
  readonly resolve: ResolveApi;
  /** Para atributos: a identidade do item em que a diretiva do núcleo acabou de mexer (se houver). */
  readonly target?: string;
  addEffect(effect: EffectRequest): void;
  setTransition(transition: Transition): void;
  /** Ação no ponto da diretiva (vai para o `onEnter` do próximo slide ou viaja com o caminho — ROTEIRO.md §7). */
  addAction(action: Action): void;
  /** Fecha o quadro corrente num slide e abre outro (`@move`, `@plano`). */
  breakSlide(options?: { readonly transition?: Transition }): void;
  /** A caixa de fala aparece `ms` depois (`@impacto`). */
  hideBoxFor(ms: Ms): void;
  /**
   * Gancho (a) da F8.03a-fix (PE07): a posição das opções do `@escolha` CORRENTE. Vale nos atributos de `escolha`
   * e nos ganchos de escolha (`registerChoiceHook`); fora deles, sem efeito. Chamadas seguidas se somam (a última
   * de cada campo vence).
   */
  placeMenu(placement: MenuPlacement): void;
  error(message: string, at?: SourceLocation): void;
  warn(message: string, at?: SourceLocation): void;
  info(message: string, at?: SourceLocation): void;
}

/**
 * Posição das opções de um menu (gancho (a), PE07). Frações do palco (0..1); ausente = o padrão do núcleo
 * (`SCREENPLAY_CONFIG.options`: a faixa do meio, 60 % da largura, centrada).
 */
export interface MenuPlacement {
  /** Topo e base da faixa vertical em que as opções se centram (fração da altura do palco). */
  readonly top?: number;
  readonly bottom?: number;
  /** Largura dos botões (fração da largura do palco). */
  readonly width?: number;
  /** Alinhamento horizontal da coluna (com margem de 4 % do palco nas bordas). */
  readonly align?: 'esquerda' | 'centro' | 'direita';
  /**
   * v0.6 (PE33): onde a pilha se encosta na faixa — `top` (no alto), `bottom` (no pé) ou `center` (centrada, o
   * padrão) — e, no player, onde as opções VISÍVEIS se reempilham quando há escondidas (`ChoiceMenu.align`). Ausente =
   * centrada, sem o campo no projeto (como antes).
   */
  readonly stack?: 'top' | 'center' | 'bottom';
}

/** Gancho chamado em TODO `@escolha` (antes dos atributos da linha): o padrão do palco, por exemplo. */
export interface ChoiceHookDef {
  compile(ctx: CompileContext, node: DirectiveNode): void;
  readonly owner?: string;
}

/**
 * Gancho de pós-compilação (F8.03a-fix, pedido 2 da F8.03d): antes de compilar, `data[key] ??= create()` (a sessão
 * da extensão, lida pelas diretivas com `ctx.resolve.data(key)`); depois, `result = finalize(result, …)`, na ordem
 * do registro. Sem finalizador registrado, os bytes são os de antes.
 */
export interface FinalizerDef {
  readonly owner?: string;
  /** Chave de `CompileInput.data` com a sessão da extensão. */
  readonly key: string;
  /** Sessão nova (quando quem chamou não passou uma em `data[key]`). */
  create(): unknown;
  finalize(result: CompileResult, ctx: FinalizeContext): CompileResult;
}

export interface FinalizeContext {
  /** O `data[key]` da compilação (a sessão criada por `create` ou a de quem chamou). */
  readonly session: unknown;
  /** Os `palco*.json` da entrada (crus). */
  readonly stage: readonly StageConfig[];
}

export interface DirectiveDef {
  /** Sem o `@` (ex.: `move`). Cada nome tem UM dono; repetido = erro no registro. */
  readonly name: string;
  /** `args` = o texto depois do nome (sem comentário); `at` = a posição dele. Use `parseArgs` para o padrão. */
  parse(args: string, at: SourceLocation): unknown;
  compile(ctx: CompileContext, node: unknown): void;
  /** Quem registrou (mensagens). */
  readonly owner?: string;
}

export interface AttributeDef {
  /** Diretiva do núcleo (`entra`, `fundo`, `tela`, `fx`, `sai`, `objeto`, `botao`, `layout`) ou `opcao` (a linha `* …`). */
  readonly on: string;
  readonly key: string;
  /** `node`: o `DirectiveNode` (ou o `OptionNode`, em `opcao`) em que o atributo apareceu. */
  compile(ctx: CompileContext, value: string, node: unknown): void;
  readonly owner?: string;
}

/** Diretivas do NÚCLEO (03a) — nomes reservados no registro. */
export const CORE_DIRECTIVES: readonly string[] = [
  'cena',
  'meta',
  'modo',
  'estado',
  'continua',
  'depois',
  'ponto',
  'fundo',
  'tela',
  'entra',
  'expr',
  'sai',
  'fx',
  'objeto',
  'botao',
  'tremor',
  'musica',
  'som',
  'ambiente',
  'layout',
  'limpa',
  'nome',
  'escolha',
  'junta',
  'se',
  'senao',
  'fim',
  'var',
  'flag',
  'item',
  'desbloqueia',
  'parada',
  'segura',
  'espera',
  'clique',
];

/** Atributos que o núcleo conhece em cada diretiva (o resto precisa de dono pela extensão). */
export const CORE_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  fundo: ['transicao', 'cor'],
  tela: ['transicao'],
  entra: ['expr', 'em', 'camada', 'anim'],
  sai: ['anim'],
  fx: ['como', 'em', 'escala', 'rot', 'opacidade', 'anim', 'intensidade', 'camada', 'larg', 'alt'],
  objeto: ['em', 'como', 'de', 'camada', 'escala', 'rot', 'opacidade', 'anim', 'estilo', 'larg', 'alt'],
  botao: ['em', 'acao', 'estilo', 'como', 'confirmar'],
  layout: ['ancora'],
  escolha: ['pergunta', 'volta', 'rotulo', 'tipo'],
  opcao: [],
});

export class ExtensionError extends Error {
  override readonly name = 'ExtensionError';
}

/** Registro de diretivas e atributos. */
export class DirectiveRegistry {
  readonly directives = new Map<string, DirectiveDef>();
  readonly attributes = new Map<string, AttributeDef>();
  /** Ganchos de escolha, na ordem do registro (F8.03a-fix, gancho (a)). */
  readonly choiceHooks: ChoiceHookDef[] = [];

  registerChoiceHook(def: ChoiceHookDef): void {
    this.choiceHooks.push(def);
  }

  /** Finalizadores de pós-compilação, na ordem do registro (F8.03a-fix). Chave repetida = erro (um dono só). */
  readonly finalizers: FinalizerDef[] = [];

  registerFinalizer(def: FinalizerDef): void {
    if (!def.key) throw new ExtensionError('finalizador sem chave de dados');
    const prev = this.finalizers.find((f) => f.key === def.key);
    if (prev)
      throw new ExtensionError(
        `o finalizador da chave "${def.key}" já foi registrado${prev.owner ? ` por ${prev.owner}` : ''}`,
      );
    this.finalizers.push(def);
  }

  registerDirective(def: DirectiveDef): void {
    if (!/^[a-z][a-z0-9_-]*$/.test(def.name)) throw new ExtensionError(`nome de diretiva inválido: "${def.name}"`);
    if (CORE_DIRECTIVES.includes(def.name))
      throw new ExtensionError(`a diretiva @${def.name} é do núcleo (F8.03a): cada nome tem um dono só`);
    const prev = this.directives.get(def.name);
    if (prev)
      throw new ExtensionError(
        `a diretiva @${def.name} já foi registrada${prev.owner ? ` por ${prev.owner}` : ''}: cada nome tem um dono só`,
      );
    this.directives.set(def.name, def);
  }

  registerAttribute(def: AttributeDef): void {
    const known = CORE_ATTRIBUTES[def.on];
    if (!known)
      throw new ExtensionError(
        `atributo em diretiva que não aceita extensão: @${def.on} (aceitam: ${Object.keys(CORE_ATTRIBUTES).join(', ')})`,
      );
    if (!/^[a-z][a-z0-9_-]*$/.test(def.key)) throw new ExtensionError(`nome de atributo inválido: "${def.key}"`);
    if (known.includes(def.key)) throw new ExtensionError(`o atributo ${def.key}= de @${def.on} é do núcleo (F8.03a)`);
    const k = `${def.on}:${def.key}`;
    const prev = this.attributes.get(k);
    if (prev)
      throw new ExtensionError(
        `o atributo ${def.key}= de @${def.on} já foi registrado${prev.owner ? ` por ${prev.owner}` : ''}`,
      );
    this.attributes.set(k, def);
  }

  attribute(on: string, key: string): AttributeDef | undefined {
    return this.attributes.get(`${on}:${key}`);
  }

  /** Nomes conhecidos (núcleo + registrados), para as mensagens. */
  knownDirectives(): string[] {
    return [...CORE_DIRECTIVES, ...[...this.directives.keys()].sort()];
  }

  knownAttributes(on: string): string[] {
    return [
      ...(CORE_ATTRIBUTES[on] ?? []),
      ...[...this.attributes.values()]
        .filter((a) => a.on === on)
        .map((a) => a.key)
        .sort(),
    ];
  }
}

/** Registro novo, vazio de extensões (o núcleo é sempre conhecido). */
export function createRegistry(): DirectiveRegistry {
  return new DirectiveRegistry();
}

let defaultReg: DirectiveRegistry | undefined;

/** O registro PADRÃO, onde `registerDirective`/`registerAttribute` gravam. */
export function defaultRegistry(): DirectiveRegistry {
  return (defaultReg ??= new DirectiveRegistry());
}

export function registerDirective(def: DirectiveDef): void {
  defaultRegistry().registerDirective(def);
}

export function registerAttribute(def: AttributeDef): void {
  defaultRegistry().registerAttribute(def);
}

export function registerChoiceHook(def: ChoiceHookDef): void {
  defaultRegistry().registerChoiceHook(def);
}

export function registerFinalizer(def: FinalizerDef): void {
  defaultRegistry().registerFinalizer(def);
}

/** Nó de uma linha de opção (para atributos `on: 'opcao'`). */
export type OptionAttributeNode = OptionNode;
/** Nó de uma diretiva do núcleo (para atributos). */
export type CoreDirectiveNode = DirectiveNode;
/** Um argumento `chave=valor` (para quem lê atributos crus). */
export type AttributeToken = ArgToken;
