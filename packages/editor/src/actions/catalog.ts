/**
 * CATÁLOGO das ações da camada sem código (dono: E11 — docs/EDITOR.md §11.2): para CADA `Action`
 * do formato (`satisfies` o mapa `do` → interface — o compilador obriga a ter interface para toda
 * ação nova), o nome em português, a categoria (as do FORMATO §8), os CAMPOS do formulário (um
 * campo = uma chave da ação, com o tipo de controle), os valores padrão de uma ação nova e a FRASE
 * legível ("Somar 1 em Placar", "Ir para: Cozinha (slide 12)").
 *
 * Também a ida e volta do editor de lista: `splitAction` separa os campos conhecidos (+ `when`/
 * `note`) do resto; `joinAction` junta de novo. Uma ação importada que tivesse uma chave fora do
 * catálogo apareceria em `extra` (o teste com os 3 jogos confere que não há nenhuma).
 *
 * PURO (sem DOM/React).
 */
import {
  checkExpr,
  parseTemplate,
  runValidator,
  schemas,
  type Action,
  type ActionKind,
  type AssetId,
  type ChapterId,
  type ModuleId,
  type ObjectId,
  type ObjectRef,
  type SlideId,
  type TrackId,
  type VariableDef,
} from '@vnbobo/format';

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** Categorias do menu "Adicionar ação" (FORMATO §8). */
export type ActionCategory = 'navigation' | 'media' | 'logic' | 'world' | 'system' | 'profile' | 'scripts' | 'other';

export const CATEGORY_LABELS: Readonly<Record<ActionCategory, string>> = {
  navigation: 'Navegação',
  media: 'Mídia e som',
  logic: 'Variáveis e lógica',
  world: 'Objetos',
  system: 'Jogo e salvamento',
  profile: 'Perfil do jogador',
  scripts: 'Minigames e scripts',
  other: 'Outras',
};

export const CATEGORY_ORDER: readonly ActionCategory[] = [
  'navigation',
  'logic',
  'world',
  'media',
  'system',
  'profile',
  'scripts',
  'other',
];

/** Tipo de controle de um campo. */
export type FieldKind =
  /** Um slide (seletor com miniaturas e busca). */
  | 'slide'
  /** Vários slides (sorteio). */
  | 'slides'
  /** Pesos alinhados com `slides`. */
  | 'weights'
  /** Objeto de QUALQUER slide ou identidade (`ObjectRef`). */
  | 'object'
  | 'objects'
  /** Objeto de mídia (áudio/vídeo). */
  | 'media'
  /** Variável declarada (qualquer tipo) / só listas. */
  | 'variable'
  | 'listVariable'
  /** Expressão (`checkExpr`, contexto `game`). */
  | 'expr'
  /** Texto com `{variável}` (modelo). */
  | 'template'
  | 'text'
  | 'url'
  | 'int'
  | 'number'
  | 'ms'
  /** 0..1 (volume). */
  | 'fraction'
  | 'boolean'
  | 'enum'
  /** Faixa de música ou silêncio (`null`). */
  | 'track'
  /** Arquivo do projeto (imagem/áudio). */
  | 'asset'
  | 'chapter'
  | 'module'
  /** Slot de save (1..9, quick, auto…) / slot ou "latest". */
  | 'slot'
  | 'loadSlot'
  /** JSON (objeto / lista) — parâmetros de módulo e de script. */
  | 'json'
  | 'jsonArray'
  /** Item de uma lista (inventário): o SELETOR DE ITENS da L06 — nunca aspas digitadas (grava a expressão). */
  | 'item'
  /** Função de um script (`runScript.fn`): as exportações do arquivo, quando conhecidas; senão o nome digitado. */
  | 'macroFn'
  /** Argumentos POSICIONAIS de uma macro (`runScript.args`): formulário por tipo; JSON só em "avançado". */
  | 'args'
  /** Sublista de ações (então/senão, resultados). */
  | 'actions'
  /** Resultados com nome (`outcomes`). */
  | 'outcomes';

export interface FieldOption {
  value: string;
  label: string;
  /** Aparece mas não pode ser escolhida (o rótulo diz por quê). */
  disabled?: boolean;
}

export interface FieldDef {
  /** Chave na ação. */
  readonly key: string;
  readonly label: string;
  readonly kind: FieldKind;
  /** Pode ficar sem valor (a chave sai da ação). */
  readonly optional?: boolean;
  readonly options?: readonly FieldOption[];
  readonly assetKind?: 'image' | 'audio';
  readonly hint?: string;
  /** Campo ALTERNATIVO (exatamente um dos dois — `setImage`: arquivo OU expressão): pôr este tira aquele. */
  readonly excludes?: string;
}

/** O que o editor sabe do projeto para criar ações e escrever frases. */
export interface CatalogContext {
  /** Slide atual (o "próximo" dele é o destino padrão). */
  readonly slide: SlideId | null;
  /** Destino padrão de uma navegação nova (o próximo slide, ou o atual). */
  readonly defaultSlide: SlideId | null;
  /** Objetos do slide atual (alvo padrão). */
  readonly objects: readonly ObjectId[];
  readonly mediaObjects: readonly ObjectId[];
  readonly variables: readonly VariableDef[];
  readonly tracks: readonly TrackId[];
  readonly assets: { readonly image: readonly AssetId[]; readonly audio: readonly AssetId[] };
  readonly chapters: readonly ChapterId[];
  readonly modules: readonly ModuleId[];
  /**
   * L11: a variável PADRÃO de um tipo (`actions/default-variable.ts` — a mais recente na história, senão a mais usada,
   * senão a criada por último). Ausente = a 1ª do tipo.
   */
  readonly prefer?: (type: VariableDef['type']) => string | undefined;
}

/** Nomes legíveis para as frases. */
export interface PhraseContext {
  /** "Parque (slide 12)". */
  slide(id: SlideId): string;
  /** Nome do objeto (ou "a identidade X"). */
  object(ref: ObjectRef): string;
  asset(id: AssetId): string;
  track(id: TrackId): string;
  chapter(id: ChapterId): string;
  module(id: ModuleId): string;
  /**
   * F6 (L06): a condição LEGÍVEL ("Placar ≥ 3", "tem o item Chave") — `logic/phrases.ts`. Ausente = o texto da
   * expressão.
   */
  condition?(text: string): string;
  /** F6 (L06): o nome de um item da lista (o da tabela de itens, se houver). Ausente = a chave. */
  item?(list: string, key: string): string;
}

export interface ActionUi<A extends Action = Action> {
  readonly kind: A['do'];
  /** Nome no menu "Adicionar ação" ("Ir para o slide…"). */
  readonly label: string;
  readonly category: ActionCategory;
  /** Explicação curta (dica do menu). */
  readonly tip: string;
  readonly fields: readonly FieldDef[];
  /** Por que não dá para criar agora (sem variável, sem mídia…); `null` = dá. */
  unavailable(ctx: CatalogContext): string | null;
  /** Ação nova com valores padrão válidos (chamada só quando `unavailable` é `null`). */
  create(ctx: CatalogContext): A;
  /** Frase legível (sem o "Quando…"). */
  phrase(a: A, ctx: PhraseContext): string;
  /** Só com a guia Desenvolvedor (scripts — DECISOES #11). */
  readonly developer?: boolean;
  /** Ação de navegação (uma só por lista vale — a última). */
  readonly navigation?: boolean;
}

type CatalogMap = { readonly [K in ActionKind]: ActionUi<Extract<Action, { do: K }>> };

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------

const ok = (): null => null;
const needSlide = (c: CatalogContext): string | null => (c.defaultSlide ? null : 'O projeto não tem slides.');
const needObject = (c: CatalogContext): string | null => (c.objects.length ? null : 'Este slide não tem objetos.');
const needVariable = (c: CatalogContext): string | null =>
  c.variables.length ? null : 'Crie uma variável antes (Jogo › Variáveis).';
const needList = (c: CatalogContext): string | null =>
  c.variables.some((v) => v.type === 'list') ? null : 'Crie uma variável do tipo lista antes (Jogo › Variáveis).';

const firstSlide = (c: CatalogContext): SlideId => c.defaultSlide as SlideId;
const firstObject = (c: CatalogContext): ObjectId => c.objects[0] as ObjectId;
/** A variável padrão do tipo pedido (`prefer` — L11), senão a 1ª do tipo, senão a 1ª. */
function firstVar(c: CatalogContext, type?: VariableDef['type']): string {
  const preferred = type ? c.prefer?.(type) : undefined;
  if (preferred) return preferred;
  return (c.variables.find((v) => v.type === type) ?? c.variables[0])?.name ?? 'x';
}
const firstList = (c: CatalogContext): string =>
  c.prefer?.('list') ?? c.variables.find((v) => v.type === 'list')?.name ?? 'x';

/** Número em pt-BR ("1,5"). */
export function fmtNumber(n: number): string {
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}
/** "1,5 s" / "300 ms". */
export function fmtMs(ms: number): string {
  return ms >= 1000 || ms === 0 ? `${fmtNumber(ms / 1000)} s` : `${fmtNumber(ms)} ms`;
}
/** Texto curto entre aspas. */
function quote(s: string, max = 40): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return `"${one.length > max ? `${one.slice(0, max - 1)}…` : one}"`;
}
/** Lista "A, B e C". */
function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}
/** Expressão para mostrar ("money" → "money"; `"Queijo"` → "Queijo"). */
function exprText(e: string): string {
  const s = e.trim();
  const m = /^"([^"\\]*)"$|^'([^'\\]*)'$/.exec(s);
  return m ? (m[1] ?? m[2] ?? '') : s;
}
/** Item de uma lista na frase: o nome (tabela de itens) quando é um literal; senão a expressão; e a lista. */
function itemText(list: string, item: string, p: PhraseContext): string {
  const key = /^"([^"\\]*)"$/.exec(item.trim())?.[1];
  const name = key !== undefined ? (p.item ? p.item(list, key) : key) : exprText(item);
  return `${name} (${list})`;
}
/** Conta ações de uma sublista ("2 ações"). */
function count(list: readonly Action[] | undefined): string {
  const n = list?.length ?? 0;
  return n === 1 ? '1 ação' : `${n} ações`;
}

const SLOT_LABELS: Readonly<Record<string, string>> = {
  quick: 'salvamento rápido',
  auto: 'salvamento automático',
};
function slotText(slot: string | undefined): string {
  if (slot === undefined) return 'escolher o espaço';
  if (slot === 'latest') return 'o mais recente';
  if (slot.startsWith('auto:')) return `automático do capítulo ${slot.slice(5)}`;
  return SLOT_LABELS[slot] ?? `espaço ${slot}`;
}

export const MEDIA_OPS: readonly FieldOption[] = [
  { value: 'play', label: 'Reproduzir' },
  { value: 'pause', label: 'Pausar' },
  { value: 'toggle', label: 'Reproduzir/Pausar' },
  { value: 'stop', label: 'Parar' },
];
const MENU_OPTIONS: readonly FieldOption[] = [
  { value: 'pause', label: 'Pausa' },
  { value: 'title', label: 'Tela de título' },
  { value: 'save', label: 'Salvar' },
  { value: 'load', label: 'Carregar' },
  { value: 'chapters', label: 'Capítulos' },
  { value: 'settings', label: 'Configurações' },
  { value: 'inventory', label: 'Inventário (slide de pausa)' },
];
const opLabel = (options: readonly FieldOption[], v: string): string => options.find((o) => o.value === v)?.label ?? v;

const WHEN: FieldDef = { key: 'when', label: 'Quando', kind: 'expr', optional: true };

// ---------------------------------------------------------------------------
// O catálogo
// ---------------------------------------------------------------------------

export const ACTION_CATALOG = {
  // --- navegação ------------------------------------------------------------
  goto: {
    kind: 'goto',
    label: 'Ir para o slide…',
    category: 'navigation',
    tip: 'Vai para um slide pelo NOME/ID (inserir slides não muda o destino).',
    navigation: true,
    fields: [{ key: 'slide', label: 'Slide', kind: 'slide' }],
    unavailable: needSlide,
    create: (c) => ({ do: 'goto', slide: firstSlide(c) }),
    phrase: (a, p) => `Ir para: ${p.slide(a.slide)}`,
  },
  next: {
    kind: 'next',
    label: 'Próximo slide',
    category: 'navigation',
    tip: 'O seguinte na ordem (pula os ocultos). RELATIVO: muda se você inserir slides.',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'next' }),
    phrase: () => 'Próximo slide',
  },
  prev: {
    kind: 'prev',
    label: 'Slide anterior',
    category: 'navigation',
    tip: 'O anterior na ordem — RELATIVO. Para voltar ao hub use "Último slide exibido" ou "Ir para o slide…".',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'prev' }),
    phrase: () => 'Slide anterior (relativo)',
  },
  first: {
    kind: 'first',
    label: 'Primeiro slide',
    category: 'navigation',
    tip: 'O primeiro slide visível do capítulo.',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'first' }),
    phrase: () => 'Primeiro slide',
  },
  last: {
    kind: 'last',
    label: 'Último slide',
    category: 'navigation',
    tip: 'O último slide visível do capítulo.',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'last' }),
    phrase: () => 'Último slide',
  },
  lastViewed: {
    kind: 'lastViewed',
    label: 'Último slide exibido',
    category: 'navigation',
    tip: 'Volta para onde o jogador estava (o "voltar" de verdade).',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'lastViewed' }),
    phrase: () => 'Último slide exibido',
  },
  endShow: {
    kind: 'endShow',
    label: 'Finalizar apresentação',
    category: 'navigation',
    tip: 'Fim do capítulo: volta ao menu que o abriu ou à tela de título.',
    navigation: true,
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'endShow' }),
    phrase: () => 'Finalizar apresentação',
  },
  call: {
    kind: 'call',
    label: 'Ir e voltar…',
    category: 'navigation',
    tip: 'Vai a um slide (conversa, ficha) e, no fim dela, "Voltar" traz de volta para cá.',
    navigation: true,
    fields: [{ key: 'slide', label: 'Slide', kind: 'slide' }],
    unavailable: needSlide,
    create: (c) => ({ do: 'call', slide: firstSlide(c) }),
    phrase: (a, p) => `Ir e voltar: ${p.slide(a.slide)}`,
  },
  return: {
    kind: 'return',
    label: 'Voltar (fim do Ir e voltar)',
    category: 'navigation',
    tip: 'Volta para o slide que chamou com "Ir e voltar".',
    navigation: true,
    fields: [
      {
        key: 'fallback',
        label: 'Sem chamada',
        kind: 'enum',
        optional: true,
        options: [
          { value: 'next', label: 'ir para o próximo slide' },
          { value: 'none', label: 'ficar aqui' },
        ],
      },
    ],
    unavailable: ok,
    create: () => ({ do: 'return' }),
    phrase: (a) =>
      a.fallback === 'none' ? 'Voltar ao slide que chamou (sem chamada: ficar)' : 'Voltar ao slide que chamou',
  },
  randomGoto: {
    kind: 'randomGoto',
    label: 'Sortear um slide…',
    category: 'navigation',
    tip: 'Vai para um dos slides, sorteado (com pesos opcionais).',
    navigation: true,
    fields: [
      { key: 'slides', label: 'Slides', kind: 'slides' },
      { key: 'weights', label: 'Pesos', kind: 'weights', optional: true },
    ],
    unavailable: needSlide,
    create: (c) => ({ do: 'randomGoto', slides: [firstSlide(c)] }),
    phrase: (a, p) => `Sortear: ${listOf(a.slides.map((s) => p.slide(s)))}`,
  },

  // --- mídia ------------------------------------------------------------------
  url: {
    kind: 'url',
    label: 'Abrir endereço da web…',
    category: 'media',
    tip: 'Abre um site numa aba nova.',
    fields: [{ key: 'href', label: 'Endereço', kind: 'url' }],
    unavailable: ok,
    create: () => ({ do: 'url', href: 'https://' }),
    phrase: (a) => `Abrir ${a.href}`,
  },
  media: {
    kind: 'media',
    label: 'Ação do objeto (mídia)…',
    category: 'media',
    tip: 'Reproduz, pausa ou para um áudio/vídeo do slide.',
    fields: [
      { key: 'target', label: 'Mídia', kind: 'media' },
      { key: 'op', label: 'Ação', kind: 'enum', options: MEDIA_OPS },
      { key: 'fromMs', label: 'A partir de', kind: 'ms', optional: true },
    ],
    unavailable: (c) => (c.mediaObjects.length ? null : 'Este slide não tem áudio nem vídeo (Inserir › Áudio).'),
    create: (c) => ({ do: 'media', target: c.mediaObjects[0] as ObjectId, op: 'play' }),
    phrase: (a, p) => `${opLabel(MEDIA_OPS, a.op)}: ${p.object(a.target)}`,
  },
  sound: {
    kind: 'sound',
    label: 'Tocar som…',
    category: 'media',
    tip: 'Efeito sonoro (por cima da música). Ou "Parar outros sons".',
    fields: [
      { key: 'asset', label: 'Som', kind: 'asset', assetKind: 'audio', optional: true },
      { key: 'volume', label: 'Volume', kind: 'fraction', optional: true },
      { key: 'stopAll', label: 'Parar outros sons', kind: 'boolean', optional: true },
    ],
    unavailable: ok,
    create: (c) => (c.assets.audio[0] ? { do: 'sound', asset: c.assets.audio[0] } : { do: 'sound', stopAll: true }),
    phrase: (a, p) =>
      a.asset ? `Tocar som: ${p.asset(a.asset)}${a.stopAll ? ' (parando os outros)' : ''}` : 'Parar outros sons',
  },
  music: {
    kind: 'music',
    label: 'Música de fundo…',
    category: 'media',
    tip: 'Troca a música de fundo (ou silencia). A mesma faixa não recomeça.',
    fields: [
      { key: 'track', label: 'Faixa', kind: 'track' },
      { key: 'fadeMs', label: 'Transição', kind: 'ms', optional: true },
      { key: 'volume', label: 'Volume', kind: 'fraction', optional: true },
      { key: 'restart', label: 'Recomeçar se já estiver tocando', kind: 'boolean', optional: true },
    ],
    unavailable: ok,
    create: (c) => ({ do: 'music', track: c.tracks[0] ?? null }),
    phrase: (a, p) => (a.track === null ? 'Silenciar a música' : `Música: ${p.track(a.track)}`),
  },

  // --- lógica -----------------------------------------------------------------
  setVar: {
    kind: 'setVar',
    label: 'Mudar variável…',
    category: 'logic',
    tip: 'Soma (Placar +1) ou define o valor de uma variável.',
    fields: [
      { key: 'name', label: 'Variável', kind: 'variable' },
      {
        key: 'op',
        label: 'Operação',
        kind: 'enum',
        options: [
          { value: 'add', label: 'Somar' },
          { value: 'set', label: 'Definir como' },
        ],
      },
      { key: 'value', label: 'Valor', kind: 'expr' },
    ],
    unavailable: needVariable,
    create: (c) => {
      const name = firstVar(c, 'number');
      const type = c.variables.find((v) => v.name === name)?.type;
      return type === 'number'
        ? { do: 'setVar', name, op: 'add', value: '1' }
        : { do: 'setVar', name, op: 'set', value: type === 'boolean' ? 'true' : type === 'list' ? '[]' : '""' };
    },
    phrase: (a) => {
      const v = exprText(a.value);
      if (a.op === 'set') return `${a.name} = ${v}`;
      const neg = /^-\s*(\d+(?:\.\d+)?)$/.exec(a.value.trim());
      return neg ? `Subtrair ${neg[1]} de ${a.name}` : `Somar ${v} em ${a.name}`;
    },
  },
  if: {
    kind: 'if',
    label: 'Se… senão',
    category: 'logic',
    tip: 'Faz uma lista de ações só se a condição valer (e outra se não valer).',
    fields: [
      { key: 'cond', label: 'Se', kind: 'expr' },
      { key: 'then', label: 'Então', kind: 'actions' },
      { key: 'else', label: 'Senão', kind: 'actions', optional: true },
    ],
    unavailable: ok,
    create: (c) => ({
      do: 'if',
      cond: c.variables.some((v) => v.type === 'number') ? `${firstVar(c, 'number')} >= 1` : 'true',
      then: [],
    }),
    phrase: (a, p) =>
      `Se ${p.condition ? p.condition(a.cond) : a.cond}: ${count(a.then)}${a.else ? `; senão: ${count(a.else)}` : ''}`,
  },
  giveItem: {
    kind: 'giveItem',
    label: 'Dar item…',
    category: 'logic',
    tip: 'Põe um item na mochila (uma lista). Cheia: faz as ações "se estiver cheia".',
    fields: [
      { key: 'list', label: 'Lista', kind: 'listVariable' },
      { key: 'item', label: 'Item', kind: 'item' },
      { key: 'max', label: 'Capacidade', kind: 'int', optional: true },
      { key: 'onFull', label: 'Se estiver cheia', kind: 'actions', optional: true },
    ],
    unavailable: needList,
    create: (c) => ({ do: 'giveItem', list: firstList(c), item: '"item"' }),
    phrase: (a, p) => `Dar item: ${itemText(a.list, a.item, p)}`,
  },
  removeItem: {
    kind: 'removeItem',
    label: 'Tirar item…',
    category: 'logic',
    tip: 'Tira um item da mochila (uma lista).',
    fields: [
      { key: 'list', label: 'Lista', kind: 'listVariable' },
      { key: 'item', label: 'Item', kind: 'item' },
    ],
    unavailable: needList,
    create: (c) => ({ do: 'removeItem', list: firstList(c), item: '"item"' }),
    phrase: (a, p) => `Tirar item: ${itemText(a.list, a.item, p)}`,
  },

  // --- mundo ------------------------------------------------------------------
  show: {
    kind: 'show',
    label: 'Mostrar objetos…',
    category: 'world',
    tip: 'Mostra objetos (de qualquer slide) — fica salvo no jogo.',
    fields: [
      { key: 'targets', label: 'Objetos', kind: 'objects' },
      { key: 'fadeMs', label: 'Esmaecer', kind: 'ms', optional: true },
    ],
    unavailable: needObject,
    create: (c) => ({ do: 'show', targets: [firstObject(c)] }),
    phrase: (a, p) => `Mostrar ${listOf(a.targets.map((t) => p.object(t)))}`,
  },
  hide: {
    kind: 'hide',
    label: 'Ocultar objetos…',
    category: 'world',
    tip: 'Oculta objetos (de qualquer slide) — fica salvo no jogo.',
    fields: [
      { key: 'targets', label: 'Objetos', kind: 'objects' },
      { key: 'fadeMs', label: 'Esmaecer', kind: 'ms', optional: true },
    ],
    unavailable: needObject,
    create: (c) => ({ do: 'hide', targets: [firstObject(c)] }),
    phrase: (a, p) => `Ocultar ${listOf(a.targets.map((t) => p.object(t)))}`,
  },
  setText: {
    kind: 'setText',
    label: 'Trocar texto…',
    category: 'world',
    tip: 'Troca o texto de um objeto (pode usar {variável}).',
    fields: [
      { key: 'target', label: 'Objeto', kind: 'object' },
      { key: 'text', label: 'Texto', kind: 'template' },
    ],
    unavailable: needObject,
    create: (c) => ({ do: 'setText', target: firstObject(c), text: 'Texto' }),
    phrase: (a, p) => `Trocar o texto de ${p.object(a.target)} para ${quote(a.text)}`,
  },
  setImage: {
    kind: 'setImage',
    label: 'Trocar imagem…',
    category: 'world',
    tip: 'Troca a imagem de um objeto (por um arquivo, ou por uma expressão).',
    fields: [
      { key: 'target', label: 'Objeto', kind: 'object' },
      { key: 'asset', label: 'Imagem', kind: 'asset', assetKind: 'image', optional: true, excludes: 'assetExpr' },
      { key: 'assetExpr', label: 'Ou expressão', kind: 'expr', optional: true, excludes: 'asset' },
    ],
    unavailable: needObject,
    create: (c) =>
      c.assets.image[0]
        ? { do: 'setImage', target: firstObject(c), asset: c.assets.image[0] }
        : { do: 'setImage', target: firstObject(c), assetExpr: '""' },
    phrase: (a, p) =>
      `Trocar a imagem de ${p.object(a.target)}${a.asset ? ` por ${p.asset(a.asset)}` : a.assetExpr ? ` por ${a.assetExpr}` : ''}`,
  },
  setPos: {
    kind: 'setPos',
    label: 'Mover objeto…',
    category: 'world',
    tip: 'Põe um objeto numa posição (pt; pode ser expressão).',
    fields: [
      { key: 'target', label: 'Objeto', kind: 'object' },
      { key: 'x', label: 'X', kind: 'expr', optional: true },
      { key: 'y', label: 'Y', kind: 'expr', optional: true },
    ],
    unavailable: needObject,
    create: (c) => ({ do: 'setPos', target: firstObject(c), x: '0', y: '0' }),
    phrase: (a, p) => `Mover ${p.object(a.target)} para (${a.x ?? '—'}, ${a.y ?? '—'})`,
  },

  // --- sistema ----------------------------------------------------------------
  save: {
    kind: 'save',
    label: 'Salvar o jogo',
    category: 'system',
    tip: 'Salva (sem espaço escolhido, o jogador escolhe).',
    fields: [{ key: 'slot', label: 'Espaço', kind: 'slot', optional: true }],
    unavailable: ok,
    create: () => ({ do: 'save' }),
    phrase: (a) => `Salvar (${slotText(a.slot)})`,
  },
  load: {
    kind: 'load',
    label: 'Carregar / Continuar',
    category: 'system',
    navigation: true,
    tip: 'Carrega um save. "O mais recente" = Continuar.',
    fields: [{ key: 'slot', label: 'Espaço', kind: 'loadSlot', optional: true }],
    unavailable: ok,
    create: () => ({ do: 'load', slot: 'latest' }),
    phrase: (a) => (a.slot === 'latest' ? 'Continuar (save mais recente)' : `Carregar (${slotText(a.slot)})`),
  },
  newGame: {
    kind: 'newGame',
    label: 'Novo jogo',
    category: 'system',
    navigation: true,
    tip: 'Recomeça: variáveis no valor inicial, mundo limpo.',
    fields: [{ key: 'chapter', label: 'Capítulo', kind: 'chapter', optional: true }],
    unavailable: ok,
    create: () => ({ do: 'newGame' }),
    phrase: (a, p) => (a.chapter ? `Novo jogo (no capítulo ${p.chapter(a.chapter)})` : 'Novo jogo'),
  },
  startChapter: {
    kind: 'startChapter',
    label: 'Abrir capítulo…',
    category: 'system',
    navigation: true,
    tip: 'Abre outro capítulo (do início ou de onde parou) — o menu de episódios.',
    fields: [
      { key: 'chapter', label: 'Capítulo', kind: 'chapter' },
      {
        key: 'mode',
        label: 'Começar',
        kind: 'enum',
        options: [
          { value: 'start', label: 'do início' },
          { value: 'continue', label: 'de onde parou' },
        ],
      },
    ],
    unavailable: (c) => (c.chapters.length ? null : 'O projeto não tem capítulos.'),
    create: (c) => ({ do: 'startChapter', chapter: c.chapters[0] as ChapterId, mode: 'start' }),
    phrase: (a, p) =>
      `Abrir o capítulo ${p.chapter(a.chapter)} (${a.mode === 'start' ? 'do início' : 'de onde parou'})`,
  },
  pause: {
    kind: 'pause',
    label: 'Pausar',
    category: 'system',
    tip: 'Abre a pausa (o slide congela).',
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'pause' }),
    phrase: () => 'Pausar',
  },
  resume: {
    kind: 'resume',
    label: 'Despausar',
    category: 'system',
    tip: 'Fecha a pausa/menu e continua.',
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'resume' }),
    phrase: () => 'Despausar',
  },
  menu: {
    kind: 'menu',
    label: 'Abrir menu do jogo…',
    category: 'system',
    tip: 'Pausa, salvar, carregar, capítulos, configurações, inventário, tela de título.',
    fields: [{ key: 'menu', label: 'Menu', kind: 'enum', options: MENU_OPTIONS }],
    unavailable: ok,
    create: () => ({ do: 'menu', menu: 'pause' }),
    phrase: (a) => `Abrir o menu: ${opLabel(MENU_OPTIONS, a.menu)}`,
  },
  wait: {
    kind: 'wait',
    label: 'Esperar…',
    category: 'system',
    tip: 'Espera antes das próximas ações.',
    fields: [{ key: 'ms', label: 'Tempo', kind: 'ms' }],
    unavailable: ok,
    create: () => ({ do: 'wait', ms: 1000 }),
    phrase: (a) => `Esperar ${fmtMs(a.ms)}`,
  },
  prompt: {
    kind: 'prompt',
    label: 'Perguntar ao jogador…',
    category: 'system',
    tip: 'O jogador digita (nome, senha) e o valor vai para uma variável.',
    fields: [
      { key: 'variable', label: 'Guardar em', kind: 'variable' },
      { key: 'title', label: 'Pergunta', kind: 'template', optional: true },
      { key: 'placeholder', label: 'Dica no campo', kind: 'text', optional: true },
      { key: 'maxLength', label: 'Máximo de letras', kind: 'int', optional: true },
      { key: 'numeric', label: 'Só números', kind: 'boolean', optional: true },
      { key: 'password', label: 'Esconder o que digita', kind: 'boolean', optional: true },
      { key: 'then', label: 'Depois', kind: 'actions', optional: true },
    ],
    unavailable: needVariable,
    create: (c) => ({ do: 'prompt', variable: firstVar(c, 'string'), title: 'Qual é o seu nome?' }),
    phrase: (a) => `Perguntar${a.title ? ` ${quote(a.title)}` : ''} e guardar em ${a.variable}`,
  },
  message: {
    kind: 'message',
    label: 'Mostrar mensagem…',
    category: 'system',
    tip: 'Aviso rápido (some sozinho) ou janela com OK.',
    fields: [
      { key: 'text', label: 'Texto', kind: 'template' },
      {
        key: 'style',
        label: 'Estilo',
        kind: 'enum',
        optional: true,
        options: [
          { value: 'toast', label: 'aviso rápido' },
          { value: 'modal', label: 'janela com OK' },
        ],
      },
      { key: 'ms', label: 'Duração', kind: 'ms', optional: true },
    ],
    unavailable: ok,
    create: () => ({ do: 'message', text: 'Olá!' }),
    phrase: (a) => `Mensagem${a.style === 'modal' ? ' (janela)' : ''}: ${quote(a.text)}`,
  },
  checkpoint: {
    kind: 'checkpoint',
    label: 'Marcar checkpoint',
    category: 'system',
    tip: 'Ponto de volta do "Tentar de novo".',
    fields: [{ key: 'label', label: 'Nome', kind: 'text', optional: true }],
    unavailable: ok,
    create: () => ({ do: 'checkpoint' }),
    phrase: (a) => `Marcar checkpoint${a.label ? ` ${quote(a.label)}` : ''}`,
  },
  retry: {
    kind: 'retry',
    label: 'Tentar de novo',
    category: 'system',
    navigation: true,
    tip: 'Volta ao último checkpoint (ou ao save mais recente).',
    fields: [],
    unavailable: ok,
    create: () => ({ do: 'retry' }),
    phrase: () => 'Tentar de novo (último checkpoint)',
  },
  gameOver: {
    kind: 'gameOver',
    label: 'Fim de jogo (perdeu)…',
    category: 'system',
    navigation: true,
    tip: 'Game over: a tela do jogo ou um slide seu ("VOCÊ PERDEU").',
    fields: [
      { key: 'slide', label: 'Slide de game over', kind: 'slide', optional: true },
      { key: 'offerRetry', label: 'Oferecer "Tentar de novo"', kind: 'boolean', optional: true },
    ],
    unavailable: ok,
    create: () => ({ do: 'gameOver' }),
    phrase: (a, p) => (a.slide ? `Fim de jogo: ${p.slide(a.slide)}` : 'Fim de jogo'),
  },

  // --- perfil -----------------------------------------------------------------
  completeChapter: {
    kind: 'completeChapter',
    label: 'Marcar capítulo concluído',
    category: 'profile',
    tip: 'Fica no perfil do jogador (libera capítulos com "completed(…)").',
    fields: [{ key: 'chapter', label: 'Capítulo', kind: 'chapter', optional: true }],
    unavailable: ok,
    create: () => ({ do: 'completeChapter' }),
    phrase: (a, p) => `Concluir o capítulo ${a.chapter ? p.chapter(a.chapter) : 'atual'}`,
  },
  setFlag: {
    kind: 'setFlag',
    label: 'Marcar conquista (flag)…',
    category: 'profile',
    tip: 'Valor guardado no perfil do jogador: sobrevive ao Novo Jogo.',
    fields: [
      { key: 'name', label: 'Nome', kind: 'text' },
      { key: 'value', label: 'Valor', kind: 'expr' },
    ],
    unavailable: ok,
    create: () => ({ do: 'setFlag', name: 'conquista', value: 'true' }),
    phrase: (a) => `Conquista ${quote(a.name)} = ${exprText(a.value)}`,
  },

  // --- scripts / minigames ----------------------------------------------------
  runScript: {
    kind: 'runScript',
    // o nome do PowerPoint (Configurações de Ação › "Executar macro"); a macro é uma função de um script do projeto
    label: 'Executar macro…',
    category: 'scripts',
    developer: true,
    tip: 'Chama uma função de um script do projeto (guia Desenvolvedor), como o "Executar macro" do PowerPoint.',
    fields: [
      { key: 'module', label: 'Script', kind: 'module' },
      { key: 'fn', label: 'Macro', kind: 'macroFn' },
      { key: 'args', label: 'Argumentos', kind: 'args', optional: true },
    ],
    unavailable: ok,
    create: (c) => ({ do: 'runScript', module: c.modules[0] ?? 'script', fn: 'main' }),
    phrase: (a, p) =>
      `Executar macro: ${p.module(a.module)}.${a.fn}(${(a.args ?? []).map((x) => JSON.stringify(x)).join(', ')})`,
  },
  startModule: {
    kind: 'startModule',
    label: 'Iniciar minigame…',
    category: 'scripts',
    tip: 'Roda um minigame e faz as ações do resultado (venceu/perdeu).',
    fields: [
      { key: 'module', label: 'Minigame', kind: 'module' },
      { key: 'params', label: 'Parâmetros (JSON)', kind: 'json', optional: true },
      { key: 'onWin', label: 'Se vencer', kind: 'actions', optional: true },
      { key: 'onLose', label: 'Se perder', kind: 'actions', optional: true },
      { key: 'outcomes', label: 'Outros resultados', kind: 'outcomes', optional: true },
      { key: 'checkpoint', label: 'Checkpoint', kind: 'slide', optional: true },
    ],
    unavailable: (c) => (c.modules.length ? null : 'O projeto não declara minigames.'),
    create: (c) => ({ do: 'startModule', module: c.modules[0] as ModuleId }),
    phrase: (a, p) => `Minigame ${p.module(a.module)}`,
  },
  challenge: {
    kind: 'challenge',
    label: 'Desafio (Vencer/Perder/Pular)…',
    category: 'scripts',
    tip: 'Cartão "Vencer / Perder / Pular" (ou o minigame, quando existir).',
    fields: [
      { key: 'title', label: 'Título', kind: 'text' },
      { key: 'description', label: 'Descrição', kind: 'text', optional: true },
      { key: 'module', label: 'Minigame', kind: 'module', optional: true },
      { key: 'params', label: 'Parâmetros (JSON)', kind: 'json', optional: true },
      { key: 'onWin', label: 'Se vencer', kind: 'actions' },
      { key: 'onLose', label: 'Se perder', kind: 'actions' },
      { key: 'onSkip', label: 'Se pular', kind: 'actions', optional: true },
      { key: 'outcomes', label: 'Outros resultados', kind: 'outcomes', optional: true },
      { key: 'checkpoint', label: 'Checkpoint', kind: 'slide', optional: true },
    ],
    unavailable: ok,
    create: () => ({ do: 'challenge', title: 'Desafio', onWin: [], onLose: [] }),
    phrase: (a) => `Desafio ${quote(a.title)}`,
  },

  // --- outras -----------------------------------------------------------------
  unsupported: {
    kind: 'unsupported',
    label: 'Marcador (ignorado pelo jogo)',
    category: 'other',
    developer: true,
    tip: 'Ação que veio do PowerPoint sem equivalente — fica só como anotação.',
    fields: [
      { key: 'macro', label: 'Origem', kind: 'text' },
      { key: 'reason', label: 'Motivo', kind: 'text' },
      { key: 'detail', label: 'Detalhe (JSON)', kind: 'json', optional: true },
    ],
    unavailable: ok,
    create: () => ({ do: 'unsupported', macro: 'nota', reason: 'anotação do autor' }),
    phrase: (a) => `Ignorada pelo jogo: ${a.macro}${a.reason ? ` (${a.reason})` : ''}`,
  },
} as const satisfies CatalogMap;

/** Interface de uma ação (tipada por `do`). */
export function actionUi<K extends ActionKind>(kind: K): ActionUi<Extract<Action, { do: K }>> {
  return (ACTION_CATALOG as CatalogMap)[kind] as unknown as ActionUi<Extract<Action, { do: K }>>;
}

/** Todas as ações do catálogo, na ordem das categorias. */
export function catalogByCategory(developer: boolean): { category: ActionCategory; items: ActionUi[] }[] {
  const all = Object.values(ACTION_CATALOG) as unknown as ActionUi[];
  return CATEGORY_ORDER.map((category) => ({
    category,
    items: all.filter((u) => u.category === category && (developer || !u.developer)),
  })).filter((g) => g.items.length);
}

/** Frase legível de uma ação, com o "Quando…" (docs/EDITOR.md §11.2). */
export function actionPhrase(a: Action, p: PhraseContext): string {
  const ui = actionUi(a.do);
  let text: string;
  try {
    text = (ui.phrase as (x: Action, p: PhraseContext) => string)(a, p);
  } catch {
    text = ui.label;
  }
  return a.when !== undefined ? `Quando ${p.condition ? p.condition(a.when) : a.when}: ${text}` : text;
}

// ---------------------------------------------------------------------------
// Ida e volta do editor de lista
// ---------------------------------------------------------------------------

/** Chaves comuns a toda ação (FORMATO §8). */
export const BASE_KEYS: readonly string[] = ['do', 'when', 'note'];

/** Campos conhecidos de uma ação + o que sobrou (`extra` vazio = o catálogo cobre tudo). */
export interface SplitAction {
  kind: ActionKind;
  when?: string;
  note?: string;
  values: Record<string, unknown>;
  extra: Record<string, unknown>;
}

export function splitAction(a: Action): SplitAction {
  const ui = actionUi(a.do);
  const known = new Set(ui.fields.map((f) => f.key));
  const values: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(a)) {
    if (BASE_KEYS.includes(k)) continue;
    if (known.has(k)) values[k] = v;
    else extra[k] = v;
  }
  return {
    kind: a.do,
    ...(a.when !== undefined ? { when: a.when } : {}),
    ...(a.note !== undefined ? { note: a.note } : {}),
    values,
    extra,
  };
}

export function joinAction(s: SplitAction): Action {
  const out: Record<string, unknown> = { do: s.kind };
  if (s.when !== undefined) out['when'] = s.when;
  if (s.note !== undefined) out['note'] = s.note;
  for (const [k, v] of Object.entries(s.values)) if (v !== undefined) out[k] = v;
  for (const [k, v] of Object.entries(s.extra)) if (v !== undefined) out[k] = v;
  return out as unknown as Action;
}

/**
 * A ação com um campo trocado (`undefined` = tira a chave). Campo alternativo (`excludes`): pôr um
 * valor tira o outro (`setImage`: arquivo OU expressão).
 */
export function withField(a: Action, key: string, value: unknown): Action {
  const out: Record<string, unknown> = { ...a };
  if (value === undefined) delete out[key];
  else {
    out[key] = value;
    const other = actionUi(a.do).fields.find((f) => f.key === key)?.excludes;
    if (other) delete out[other];
  }
  return out as unknown as Action;
}

/** Problemas da ação para o formulário (vermelho ANTES de salvar). */
export function actionProblems(a: Action): string[] {
  const r = runValidator(schemas.actionV, a, 'ação');
  return r.ok ? [] : r.errors.map((e) => e.message);
}

/** Problema de um texto digitado num campo (`null` = serve). */
export function fieldTextProblem(kind: FieldKind, text: string): string | null {
  switch (kind) {
    case 'expr':
      return text.trim() ? checkExpr(text, 'game') : 'Escreva uma expressão.';
    case 'template':
      try {
        for (const p of parseTemplate(text)) {
          if ('expr' in p) {
            const e = checkExpr(p.source, 'game');
            if (e) return e;
          }
        }
        return null;
      } catch (e) {
        return (e as Error).message;
      }
    case 'url':
      return /^(https?:|mailto:)/.test(text.trim()) ? null : 'O endereço começa com https:// (ou mailto:).';
    default:
      return null;
  }
}
