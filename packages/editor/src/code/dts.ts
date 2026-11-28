/**
 * Os TIPOS que o editor grava na pasta `scripts/` do projeto (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.3):
 *
 * - `scripts/vnbobo.d.ts` — a API dos scripts (`ModuleContext`, `ObjectApi`, `ScriptApi`…) com a documentação pt-BR,
 *   MONTADA a partir de `api.generated.ts` (a mesma fonte da Ajuda e do autocompletar) + os poucos tipos do formato
 *   que ela usa (`JsonValue`, `JsonObject`, `Rect`, `PlayerPrefs`, `InputActionName`) EMBUTIDOS — o arquivo é
 *   autocontido (o `tsc --emitDeclarationOnly` gerava 3 arquivos que importavam `@vnbobo/format`);
 * - `scripts/vnbobo-kit.d.ts` — o kit dos minigames (`import { createSpawner } from 'vnbobo/kit'`), escrito à mão;
 * - `scripts/tsconfig.json` — `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax` e os `paths` de `vnbobo` e
 *   `vnbobo/kit` (o VS Code e o TS 7 do servidor local usam; o empacotador IGNORA os três — o `vnbobo/kit` de verdade
 *   é o código do kit, que ele põe dentro do script).
 *
 * Conferência: `test/code-dts.test.ts` compila o Heli de aceitação contra estes arquivos GERADOS (0 erro no TS 7) e
 * `test/code-api-types.test.ts` confere que os tipos daqui e os REAIS do runtime/kit são atribuíveis nos dois sentidos.
 * Puro (sem DOM/Node): o servidor (`dev/scripts-route.ts`) e o navegador usam o mesmo texto.
 */
import {
  AUDIO_DOCS,
  CLIP_DOCS,
  CONTEXT_DOCS,
  CONTROLLER_DOCS,
  CONTROLS_OPTIONS_DOCS,
  GO_DOCS,
  INPUT_DOCS,
  MODULE_DOCS,
  OBJECT_DOCS,
  RAND_DOCS,
  SCRIPT_API_KEYS,
  TAP_DOCS,
  TIMER_DOCS,
  UI_DOCS,
  VARS_DOCS,
  type ApiDoc,
} from './api.generated.ts';

import { KIT_TYPES_FILE, SCRIPTS_TSCONFIG_FILE, TYPES_FILE } from './paths.ts';

export {
  isGeneratedTypesFile,
  KIT_TYPES_FILE,
  LEGACY_TYPES_FILES,
  SCRIPTS_TSCONFIG_FILE,
  TYPES_FILE,
} from './paths.ts';

/** Marca do cabeçalho (a linha 2 de cada arquivo gerado carrega a versão). */
export const GENERATED_MARK = 'NÃO EDITE';

function jsdoc(doc: string, indent: string, example?: string): string {
  const lines = doc.split('\n');
  if (example) lines.push('', `Exemplo: \`${example}\``);
  if (lines.length === 1) return `${indent}/** ${lines[0]} */\n`;
  return `${indent}/**\n${lines.map((l) => `${indent} *${l ? ` ${l}` : ''}`).join('\n')}\n${indent} */\n`;
}

function members(docs: Readonly<Record<string, ApiDoc>>, indent = '  '): string {
  return Object.values(docs)
    .map((d) => `${jsdoc(d.doc, indent, d.example)}${indent}${d.decl};\n`)
    .join('');
}

function iface(name: string, doc: string, docs: Readonly<Record<string, ApiDoc>>): string {
  return `${jsdoc(doc, '')}export interface ${name} {\n${members(docs)}}\n`;
}

/** Membros do `ModuleContext` com tipo próprio documentado (o `.d.ts` mostra cada submembro com o seu JSDoc). */
const NESTED: Readonly<Record<string, Readonly<Record<string, ApiDoc>>>> = {
  rand: RAND_DOCS,
  vars: VARS_DOCS,
  audio: AUDIO_DOCS,
  ui: UI_DOCS,
  go: GO_DOCS,
};

function contextInterface(): string {
  let body = '';
  for (const [key, d] of Object.entries(CONTEXT_DOCS)) {
    const nested = NESTED[key];
    body += jsdoc(d.doc, '  ', 'example' in d ? d.example : undefined);
    body += nested ? `  readonly ${key}: {\n${members(nested, '    ')}  };\n` : `  ${d.decl};\n`;
  }
  return (
    `${jsdoc(
      'O `ctx` de um minigame: os objetos do slide, a entrada, o sorteio, as variáveis, sons, mensagens e o resultado.\n' +
        'Coordenadas em pt do palco (960 × 540). Tudo o que o minigame cria (clones, timers, botões) some quando ele termina.',
      '',
    )}` + `export interface ModuleContext {\n${body}}\n`
  );
}

const HEADER_LINE_1 =
  '// Tipos do VNbobo para os scripts deste projeto — gerado pelo editor (Desenvolvedor › Editor de Scripts).';

function header(version: string): string {
  return `${HEADER_LINE_1}\n// ${GENERATED_MARK}: o editor regrava este arquivo quando a versão da engine muda. Versão ${version}.\n`;
}

/** O corpo do `vnbobo.d.ts` (sem o cabeçalho com a versão). */
function vnboboBody(): string {
  return [
    jsdoc('Valor JSON (o que cabe numa variável e no save).', '') +
      'export type JsonPrimitive = string | number | boolean | null;\n' +
      'export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };\n' +
      'export type JsonObject = { [key: string]: JsonValue };\n',
    `${jsdoc('Caixa em pt do palco.', '')}export interface Rect {\n  x: number;\n  y: number;\n  w: number;\n  h: number;\n}\n`,
    jsdoc("Nome de uma ação de entrada: 'up', 'down', 'left', 'right', 'confirm', 'cancel' (e as do projeto).", '') +
      'export type InputActionName = string;\n',
    `${jsdoc('Preferências do jogador (só leitura).', '')}export interface PlayerPrefs {\n` +
      '  typewriterSpeed?: number;\n' +
      '  volume?: { master?: number; music?: number; sfx?: number };\n' +
      '  reduceFlashes?: boolean;\n' +
      '  /** "Pular minigames" (modo história). */\n' +
      '  storyMode?: boolean;\n' +
      '  textScale?: number;\n' +
      '  autoDelayMs?: number;\n' +
      '  autoPerLetterMs?: number;\n' +
      '  skipUnread?: boolean;\n' +
      '  modules?: Record<string, JsonObject>;\n' +
      '}\n',
    jsdoc(
      'O `console` do navegador existe nos scripts, mas o Console do editor mostra o `ctx.log` / `api.log` (com o arquivo).',
      '',
    ) +
      `declare global {
  const console: {
    log(...args: unknown[]): void;
    info(...args: unknown[]): void;
    warn(...args: unknown[]): void;
    error(...args: unknown[]): void;
  };
}
`,
    iface(
      'ClipInset',
      'Recorte por FRAÇÕES da caixa (0..1 em cada lado). Ex. barra de vida: `{ right: 0.4 }`.',
      CLIP_DOCS,
    ),
    iface('TapSample', 'Um toque/clique terminado neste quadro (pt do palco).', TAP_DOCS),
    iface('TimerHandle', 'Um temporizador (`ctx.every`/`ctx.after`).', TIMER_DOCS),
    iface('ControlsOptions', 'Disposição dos botões da tela (`ctx.controls`).', CONTROLS_OPTIONS_DOCS),
    iface(
      'ObjectApi',
      'Um objeto do slide (`ctx.obj("Nome")`). Posição em pt do palco; escrever move o objeto.',
      OBJECT_DOCS,
    ),
    iface('InputApi', 'Entrada por AÇÕES: teclado, botões da tela, toque e mouse.', INPUT_DOCS),
    contextInterface(),
    jsdoc(
      'A API das funções de "Executar macro:" (a ação `runScript`): o `ctx` SEM quadro nem entrada. Scripts NUNCA\n' +
        'navegam: para decidir, grave uma variável e use Se/Senão na lista de ações.',
      '',
    ) + `export type ScriptApi = Pick<ModuleContext, ${SCRIPT_API_KEYS.map((k) => `'${k}'`).join(' | ')}>;\n`,
    iface(
      'ScriptController',
      'O que a FÁBRICA de um minigame devolve (estado novo a cada vez que o slide entra).',
      CONTROLLER_DOCS,
    ),
    jsdoc(
      'Exportação PADRÃO de um minigame: `export default function (ctx: ModuleContext) { … return { tick(dt) { … } }; }`.',
      '',
    ) +
      'export type ScriptFactory = ((ctx: ModuleContext) => ScriptController | void) & { mountBeforeTransition?: boolean };\n',
    jsdoc(
      'Exportação NOMEADA chamada por "Executar macro:": `export function bonus(api: ScriptApi, quanto: number) { … }`.',
      '',
    ) + 'export type ScriptFunction = (api: ScriptApi, ...args: JsonValue[]) => void | Promise<void>;\n',
    iface('GameModule', 'Um minigame como objeto (a forma dos minigames da engine). Prefira a fábrica.', MODULE_DOCS),
  ].join('\n');
}

/** O kit dos minigames (`vnbobo/kit`) — escrito à mão; `test/code-api-types.test.ts` confere contra o kit real. */
const KIT_BODY = `import type { GameModule, JsonObject, ModuleContext, ObjectApi, Rect } from 'vnbobo';

/** Ponto em pt do palco. */
export interface Point {
  x: number;
  y: number;
}
/** As caixas se tocam? */
export declare function overlaps(a: Rect, b: Rect): boolean;
/** O ponto está dentro da caixa? */
export declare function contains(r: Rect, p: Point): boolean;
/** Índice da 1ª caixa que contém o ponto (-1 = nenhuma). */
export declare function indexContaining(rects: readonly Rect[], p: Point): number;
/** Caixa encolhida (dx/dy de cada lado). */
export declare function inset(r: Rect, dx: number, dy?: number): Rect;
/** Caixa de colisão menor (fração 0..1 do tamanho, centrada). */
export declare function hitbox(r: Rect, fraction: number): Rect;
/** Centro da caixa. */
export declare function center(r: Rect): Point;
/** Caixa de tamanho w × h centrada no ponto. */
export declare function centeredAt(p: Point, w: number, h: number): Rect;
/** A caixa saiu do palco (com folga \`margin\`)? \`side\` limita a um lado. */
export declare function offstage(
  r: Rect,
  stage: { w: number; h: number },
  margin?: number,
  side?: 'left' | 'right' | 'top' | 'bottom',
): boolean;
/** Limita v ao intervalo [min, max]. */
export declare function clamp(v: number, min: number, max: number): number;

/** \`fixed\` = com as correções (padrão); \`original\` = balanceamento do PowerPoint. */
export type Variant = 'fixed' | 'original';
export interface ConfigRead<T> {
  config: T;
  variant: Variant;
  warnings: string[];
}
/** Lê a configuração sobre os padrões (cópia; os padrões não mudam). */
export declare function readConfig<T extends JsonObject>(raw: JsonObject, defaults: T): ConfigRead<T>;
/** \`readConfig(ctx.config, defaults)\` registrando os avisos no Console. */
export declare function configFor<T extends JsonObject>(ctx: ModuleContext, defaults: T): ConfigRead<T>;

/** O que roda enquanto o módulo está ativo num slide. */
export interface GameController {
  tick?(dt: number): void;
  exit?(): void;
  devWin?(): void;
}
export interface GameSpec {
  id: string;
  title?: string;
  /** Monta a execução e devolve o controlador (estado novo a cada entrada no slide). */
  create(ctx: ModuleContext): GameController;
}
/** Módulo com um CONTROLADOR por execução (o mesmo da fábrica \`export default (ctx) => ({ tick… })\`). */
export declare function defineGame(spec: GameSpec): GameModule;

/** Sorteador mínimo (\`ctx.rand\` serve). */
export interface RandLike {
  float(): number;
}
/** Inteiro uniforme em [min, max]. */
export declare function uniformInt(r: RandLike, min: number, max: number): number;
/** Arredondamento do VBA (meio para o par). */
export declare function roundHalfEven(x: number): number;
/** O \`RandomInt\` do VBA (com o mesmo arredondamento). */
export declare function vbaRandomInt(r: RandLike, min: number, max: number): number;
/** Verdadeiro com probabilidade p (0..1). */
export declare function chance(r: RandLike, p: number): boolean;
/** Um item sorteado. */
export declare function pick<T>(r: RandLike, items: readonly T[]): T;
/** Um item sorteado pelo peso. */
export declare function pickWeighted<T>(r: RandLike, items: readonly T[], weight: (item: T) => number): T;
/** Cópia embaralhada. */
export declare function shuffle<T>(r: RandLike, items: readonly T[]): T[];
/** Sorteador próprio com semente (testes). */
export declare function seededRand(seed: string | number): RandLike & { int(min: number, max: number): number };

/** Objetos obrigatórios que faltam no slide. */
export declare class MissingObjectsError extends Error {
  readonly missing: readonly string[];
  constructor(module: string, missing: readonly string[]);
}
/** Objetos obrigatórios por nome; lança \`MissingObjectsError\` listando TODOS os que faltam. */
export declare function requireObjects<K extends string>(
  ctx: ModuleContext,
  module: string,
  names: readonly K[],
): Record<K, ObjectApi>;
/** Slots numerados (\`Carta1\`…\`Carta7\`): \`null\` onde o slide não tiver o objeto. */
export declare function slots(
  ctx: ModuleContext,
  prefix: string,
  count: number,
  first?: number,
  suffix?: string,
): (ObjectApi | null)[];
/** Mostra/esconde o objeto e os filhos. */
export declare function setVisibleDeep(o: ObjectApi, visible: boolean): void;
/** Filho (em qualquer nível) pelo nome. */
export declare function findDeep(o: ObjectApi, name: string): ObjectApi | null;
/** Move pela velocidade (pt/s) vezes \`dt\`. */
export declare function moveBy(o: ObjectApi, vx: number, vy: number, dt: number): void;
/** Mantém o objeto dentro da caixa. */
export declare function keepInside(o: ObjectApi, area: Rect): void;
/** Cópias de um molde (inimigos, tiros). */
export interface Spawner {
  spawn(at?: { x?: number; y?: number }): ObjectApi;
  readonly items: readonly ObjectApi[];
  removeWhere(pred: (o: ObjectApi) => boolean): number;
  remove(o: ObjectApi): void;
  clear(): void;
}
/** Cria cópias do molde (objeto ou nome) com a etiqueta \`tag\`. */
export declare function createSpawner(ctx: ModuleContext, template: ObjectApi | string, tag: string): Spawner;

/** Contagem regressiva em segundos (avance com \`update(dt)\`). */
export declare class Countdown {
  constructor(seconds: number);
  update(dt: number): void;
  /** Segundos restantes (≥ 0). */
  get left(): number;
  /** Segundos inteiros para mostrar (arredonda para cima). */
  get wholeLeft(): number;
  /** Fração restante 1 → 0. */
  get fraction(): number;
  get done(): boolean;
  reset(seconds?: number): void;
}
/** Dispara a cada \`period\` s; \`update\` devolve quantas vezes disparou. */
export declare class Interval {
  period: number;
  constructor(period: number, opts?: { fireAtStart?: boolean });
  update(dt: number): number;
  reset(): void;
}
/** Recarga: \`ready\` depois de \`seconds\` desde o último \`trigger\`. */
export declare class Cooldown {
  readonly seconds: number;
  constructor(seconds: number);
  update(dt: number): void;
  get ready(): boolean;
  trigger(): boolean;
}
/** Escreve a contagem no objeto (\`"90s"\`); devolve a função de atualizar. */
export declare function countdownText(obj: ObjectApi, cd: Countdown, format?: (seconds: number) => string): () => void;

/** Nomes das ações usadas pelos minigames. */
export declare const ACTION: {
  readonly up: 'up';
  readonly down: 'down';
  readonly left: 'left';
  readonly right: 'right';
  readonly fire: 'confirm';
  readonly confirm: 'confirm';
  readonly cancel: 'cancel';
};
/** Conjuntos prontos de botões da tela. */
export declare const CONTROL_PRESETS: {
  readonly upDownFire: {
    readonly spec: { readonly up: '↑'; readonly down: '↓'; readonly confirm: 'Fogo' };
    readonly opts: { readonly layout: 'split' };
  };
  readonly dpadConfirm: {
    readonly spec: { readonly up: '↑'; readonly down: '↓'; readonly left: '←'; readonly right: '→'; readonly confirm: 'OK' };
    readonly opts: { readonly layout: 'dpad' };
  };
  readonly fire: { readonly spec: { readonly confirm: 'Fogo' }; readonly opts: { readonly layout: 'row' } };
};
/** Liga um conjunto de botões da tela (some sozinho quando o minigame termina). */
export declare function showControls(
  ctx: ModuleContext,
  preset: keyof typeof CONTROL_PRESETS,
  labels?: Readonly<Record<string, string>>,
): void;
/** Eixo -1..1 (teclado ou botões). */
export declare function axis(ctx: ModuleContext, which: 'horizontal' | 'vertical'): number;
/** O 1º objeto tocado neste quadro, na ordem dada. */
export declare function tappedFirst<T extends ObjectApi | null>(ctx: ModuleContext, objs: readonly T[]): NonNullable<T> | null;
export interface DragState {
  active: boolean;
  started: boolean;
  ended: boolean;
  x: number;
  y: number;
  touch: boolean;
}
export interface DragOptions {
  startIn?: () => Rect | null;
  touchOffset?: { x: number; y: number };
  hover?: boolean;
}
export interface Drag {
  update(): DragState;
  cancel(): void;
}
/** Arrastar com o dedo/mouse (chame \`update()\` a cada quadro). */
export declare function createDrag(ctx: ModuleContext, opts?: DragOptions): Drag;

/** Barra que esvazia por recorte. */
export interface Bar {
  set(fraction: number): void;
  readonly value: number;
}
export declare function createBar(obj: ObjectApi, opts?: { anchor?: 'left' | 'right' | 'top' | 'bottom' }): Bar;
/** Contador escrito no objeto. */
export interface Counter {
  set(n: number): void;
  readonly value: number;
}
export declare function createCounter(obj: ObjectApi, format?: (n: number) => string): Counter;
/** Texto que pisca por alguns segundos. */
export interface Flash {
  show(text?: string, seconds?: number): void;
  hide(): void;
}
export declare function createFlash(ctx: ModuleContext, obj: ObjectApi, defaultSeconds?: number): Flash;
`;

/** O `tsconfig.json` da pasta `scripts/` (o VS Code e o `tsc -p scripts/tsconfig.json --noEmit` do servidor). */
const TSCONFIG_BODY = {
  compilerOptions: {
    target: 'ES2022',
    // sem o DOM: script não mexe na página (o ctx é a API) — e a conferência fica 2× mais rápida (critério (c))
    lib: ['ES2023'],
    module: 'ESNext',
    moduleResolution: 'Bundler',
    strict: true,
    noEmit: true,
    erasableSyntaxOnly: true,
    verbatimModuleSyntax: true,
    allowImportingTsExtensions: true,
    allowJs: true,
    checkJs: false,
    skipLibCheck: true,
    types: [],
    // W19 (rename): os nomes de antes (`novelo`, `novelo/kit` — scripts escritos antes de 24/10/2026) apontam para os
    // MESMOS arquivos
    paths: {
      vnbobo: ['./vnbobo.d.ts'],
      'vnbobo/kit': ['./vnbobo-kit.d.ts'],
      novelo: ['./vnbobo.d.ts'],
      'novelo/kit': ['./vnbobo-kit.d.ts'],
    },
  },
  include: ['./**/*.ts', './**/*.js', './**/*.mjs'],
};

/** FNV-1a 32 bits em hexadecimal (versão curta e estável do texto gerado). */
export function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

let cached: Readonly<Record<string, string>> | null = null;

/**
 * Os 3 arquivos gerados, com o cabeçalho e a versão (a mesma nos 3: o hash dos corpos — muda quando a API muda). O
 * `tsconfig.json` leva a versão numa chave própria (`"//"`), que o TypeScript ignora.
 */
export function generatedTypeFiles(): Readonly<Record<string, string>> {
  if (cached) return cached;
  const vnbobo = vnboboBody();
  const tsconfigBody = JSON.stringify(TSCONFIG_BODY, null, 2);
  const version = fnv1a(`${vnbobo}\u0000${KIT_BODY}\u0000${tsconfigBody}`);
  const tsconfig = JSON.stringify(
    { '//': `${HEADER_LINE_1.slice(3)} ${GENERATED_MARK}. Versão ${version}.`, ...TSCONFIG_BODY },
    null,
    2,
  );
  cached = {
    [TYPES_FILE]: `${header(version)}\n${vnbobo}`,
    [KIT_TYPES_FILE]: `${header(version)}\n${KIT_BODY}`,
    [SCRIPTS_TSCONFIG_FILE]: `${tsconfig}\n`,
  };
  return cached;
}

/** A versão dos tipos gerados (a do cabeçalho). */
export function typesVersion(): string {
  const m = /Versão ([0-9a-f]{8})/.exec(generatedTypeFiles()[TYPES_FILE] ?? '');
  return m?.[1] ?? '';
}

/**
 * O texto é de um arquivo de tipos GERADO pelo editor (o cabeçalho com "NÃO EDITE") — inclusive o de antes do rename
 * (W19: "Tipos do Novelo…"). Só um arquivo assim é apagado ao regravar os tipos.
 */
export function isGeneratedTypesText(text: string): boolean {
  return /^\/\/ Tipos do (?:Novelo|VNbobo) para os scripts deste projeto[^\n]*\r?\n\/\/ NÃO EDITE:/.test(text);
}

/** Os arquivos que precisam ser (re)gravados, dado o que está no disco (`null` = não existe). */
export function staleTypeFiles(onDisk: Readonly<Record<string, string | null>>): string[] {
  const want = generatedTypeFiles();
  return Object.keys(want).filter((p) => onDisk[p] !== want[p]);
}
