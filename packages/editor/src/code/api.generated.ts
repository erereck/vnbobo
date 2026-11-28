/**
 * A API dos SCRIPTS como DADO (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.3): o nome, a declaração TypeScript e a
 * documentação pt-BR de CADA membro de `ModuleContext`, `ObjectApi`, `InputApi`, `GameModule`, do controlador da
 * fábrica e da `ScriptApi` ("Executar macro:"). É a MESMA fonte para:
 *
 * - o `scripts/vnbobo.d.ts` que o editor grava no projeto (`dts.ts` monta o texto a partir daqui — o VS Code e o TS 7
 *   do servidor usam);
 * - a Ajuda da API e o autocompletar do Editor de Scripts (`help.ts`, `complete.ts`).
 *
 * Escrito À MÃO (o TS 7.0.2 do repositório só tem API `unstable` e não há empacotador de `.d.ts` instalado — §D7.3),
 * mas AMARRADO à API real: cada tabela é `satisfies Docs<Interface>` (todas as chaves, nenhuma a mais — mudar a API
 * do runtime sem atualizar aqui quebra o typecheck do editor) e `test/code-api-types.test.ts` compila o `.d.ts`
 * gerado contra os tipos REAIS do `@vnbobo/runtime/core` (atribuível nos dois sentidos).
 *
 * Nada aqui roda código: são textos. O nome do arquivo segue o PLANO ("api.generated.ts"), mas o conteúdo é escrito
 * à mão e conferido por teste.
 */
import type {
  ClipInset,
  ControlsOptions,
  GameModule,
  InputApi,
  ModuleContext,
  ObjectApi,
  ScriptApi,
  ScriptController,
  TapSample,
  TimerHandle,
} from '@vnbobo/runtime/core';

/** Um membro documentado. */
export interface ApiDoc {
  /** Declaração TypeScript do membro como vai no `.d.ts` (sem `;`), ex. `obj(nameOrId: string): ObjectApi`. */
  readonly decl: string;
  /** Documentação pt-BR (vai no JSDoc do `.d.ts`, na Ajuda e na dica do autocompletar). */
  readonly doc: string;
  /** Exemplo curto (uma linha). */
  readonly example?: string;
  /** Palavras do VBA que levam a este membro no autocompletar (`GotoSlide`, `Shapes(`…) — F6_DESENHO §D7.9. */
  readonly vba?: readonly string[];
}

/** Uma tabela por interface: TODAS as chaves (o `-?` exige até as opcionais), nenhuma a mais (`satisfies`). */
export type Docs<T> = { readonly [K in keyof T]-?: ApiDoc };

// ---------------------------------------------------------------------------------------------------------------
// ObjectApi — um objeto do slide (`ctx.obj('Nome')`)
// ---------------------------------------------------------------------------------------------------------------

export const OBJECT_DOCS = {
  id: { decl: 'readonly id: string', doc: 'ID do objeto (num clone, o ID do molde).' },
  name: { decl: 'readonly name: string', doc: 'Nome do objeto (o do Painel de Seleção).' },
  x: {
    decl: 'x: number',
    doc: 'Posição horizontal em pt do palco (960 × 540). Escrever MOVE o objeto (na visão, não no mundo salvo).',
    example: 'heli.x += 120 * dt;',
    vba: ['.Left'],
  },
  y: {
    decl: 'y: number',
    doc: 'Posição vertical em pt do palco (0 = em cima). Escrever move o objeto.',
    example: 'heli.y = Math.min(heli.y, ctx.stage.h - heli.h);',
    vba: ['.Top'],
  },
  w: { decl: 'readonly w: number', doc: 'Largura em pt.', vba: ['.Width'] },
  h: { decl: 'readonly h: number', doc: 'Altura em pt.', vba: ['.Height'] },
  rot: { decl: 'rot: number', doc: 'Rotação em graus (sentido horário).', vba: ['.Rotation'] },
  opacity: { decl: 'opacity: number', doc: 'Opacidade 0..1.', vba: ['.Transparency'] },
  visible: {
    decl: 'visible: boolean',
    doc: 'Visível? Esconder um objeto do slide não o apaga (ele volta na próxima entrada no slide).',
    example: "ctx.obj('Placa').visible = false;",
    vba: ['.Visible'],
  },
  text: {
    decl: 'text: string',
    doc: 'Texto do objeto (forma ou caixa de texto).',
    example: "ctx.obj('Pontos').text = `Pontos: ${pontos}`;",
    vba: ['.TextFrame.TextRange.Text', 'ChangeText', 'CSS'],
  },
  brightness: {
    decl: 'brightness: number',
    doc: 'Brilho multiplicador (1 = normal, 0 = preto, > 1 clareia).',
    vba: ['PictureFormat.Brightness'],
  },
  setImage: {
    decl: 'setImage(asset: string): void',
    doc: 'Troca a imagem por um asset do projeto (imagem ou forma com preenchimento de imagem; não em clones).',
    vba: ['UserPicture'],
  },
  bounds: { decl: 'bounds(): Rect', doc: 'Caixa atual (pt do palco, alinhada aos eixos, sem rotação).' },
  child: {
    decl: 'child(name: string): ObjectApi | null',
    doc: 'Filho de um grupo pelo nome (o primeiro); num clone, o filho da CÓPIA. `null` se não existir.',
    vba: ['GroupItems('],
  },
  children: { decl: 'children(): ObjectApi[]', doc: 'Filhos diretos (vazio se não for grupo).', vba: ['GroupItems'] },
  clone: {
    decl: 'clone(opts?: { tag?: string; x?: number; y?: number }): ObjectApi',
    doc: 'Cópia do objeto (some quando o slide sai ou o minigame termina). A cópia nasce com o estado do molde.',
    example: "const tiro = molde.clone({ tag: 'tiro', x: heli.x + heli.w, y: heli.y });",
    vba: ['Duplicate'],
  },
  destroy: { decl: 'destroy(): void', doc: 'Clone: remove. Objeto do slide: esconde.', vba: ['Delete'] },
  highlight: {
    decl: 'highlight(color: string | null): void',
    doc: 'Destaque (brilho colorido em volta, cor `#RRGGBB`) ou `null` para tirar.',
  },
  setClip: {
    decl: 'setClip(inset: ClipInset | null): void',
    doc: 'Recorte por frações da caixa (barras de vida/tempo), ou `null` para tirar.',
    example: 'barra.setClip({ right: 1 - vida / 100 });',
  },
  fadeOut: {
    decl: 'fadeOut(seconds: number): Promise<void>',
    doc: 'Some aos poucos em `seconds` segundos (a promessa termina no fim).',
  },
  moveTo: {
    decl: 'moveTo(target: ObjectApi | { x: number; y: number }, seconds?: number): Promise<void>',
    doc: 'Anda até outro objeto ou até um ponto (pt do palco) em `seconds` segundos.',
    vba: ['IncrementLeft', 'IncrementTop'],
  },
} as const satisfies Docs<ObjectApi>;

// ---------------------------------------------------------------------------------------------------------------
// InputApi — teclado, toque e mouse por AÇÕES
// ---------------------------------------------------------------------------------------------------------------

export const INPUT_DOCS = {
  pressed: {
    decl: 'pressed(action: InputActionName): boolean',
    doc: "A ação foi APERTADA neste quadro? Ações: 'up', 'down', 'left', 'right', 'confirm' (Enter/Espaço/Z/E e o botão Fogo), 'cancel'.",
    example: "if (ctx.input.pressed('confirm')) atirar();",
    vba: ['GetKeyPressed', 'GetKey', 'GetAsyncKeyState'],
  },
  held: {
    decl: 'held(action: InputActionName): boolean',
    doc: 'A ação está SEGURADA agora (tecla ou botão da tela)?',
    example: "if (ctx.input.held('up')) heli.y -= 200 * dt;",
    vba: ['GetKeyState'],
  },
  axis: {
    decl: "axis(axis: 'horizontal' | 'vertical'): number",
    doc: "-1..1: `horizontal` = esquerda/direita, `vertical` = cima (-1)/baixo (+1). Teclado ou botões da tela.",
    example: "heli.y += ctx.input.axis('vertical') * 200 * dt;",
  },
  pointer: {
    decl: 'pointer(): { x: number; y: number; down: boolean; touch: boolean } | null',
    doc: 'Ponteiro/dedo em pt do palco (ou `null`). `touch` = dedo.',
    vba: ['GetCursorX', 'GetCursorY', 'GetCursorPos'],
  },
  taps: {
    decl: 'taps(): readonly TapSample[]',
    doc: 'Toques/cliques TERMINADOS neste quadro sem arrasto, com a posição em pt do palco.',
  },
  tapped: {
    decl: 'tapped(target: ObjectApi): boolean',
    doc: 'Algum toque deste quadro caiu no objeto (visível)?',
    example: "if (ctx.input.tapped(ctx.obj('Botao'))) ctx.go.win();",
    vba: ['CursorOnShape'],
  },
} as const satisfies Docs<InputApi>;

// ---------------------------------------------------------------------------------------------------------------
// ModuleContext — o `ctx` de um minigame
// ---------------------------------------------------------------------------------------------------------------

export const RAND_DOCS = {
  int: {
    decl: 'int(min: number, max: number): number',
    doc: 'Inteiro sorteado entre `min` e `max` (inclusive), pelo sorteador do JOGO (com semente: save e replay).',
    example: 'const faixa = ctx.rand.int(0, 3);',
    vba: ['RandomInt', 'Rnd', 'Randomize'],
  },
  float: { decl: 'float(): number', doc: 'Número sorteado em [0, 1).', vba: ['Rnd'] },
  pick: {
    decl: 'pick<T>(items: readonly T[]): T',
    doc: 'Um item sorteado da lista.',
    example: "ctx.rand.pick(['a', 'b', 'c'])",
    vba: ['Choice'],
  },
} as const satisfies Docs<ModuleContext['rand']>;

export const VARS_DOCS = {
  get: {
    decl: 'get(name: string): JsonValue',
    doc: 'Valor de uma variável do projeto (Jogo › Variáveis) — `null` se não existir.',
    example: "const vida = Number(ctx.vars.get('Vida'));",
    vba: ['LoadJson', 'ReadFile'],
  },
  set: {
    decl: 'set(name: string, value: JsonValue): void',
    doc: 'Muda uma variável do projeto (vai no save). As Regras do Slide/do Capítulo veem a mudança.',
    example: "ctx.vars.set('Placar', Number(ctx.vars.get('Placar')) + 1);",
    vba: ['SaveJSON', 'WriteFile'],
  },
} as const satisfies Docs<ModuleContext['vars']>;

export const AUDIO_DOCS = {
  music: {
    decl: 'music(track: string | null): void',
    doc: 'Toca a faixa de música (ID de Jogo › Músicas) ou para (`null`).',
    vba: ['PlayMusic', 'SoundManager'],
  },
  sfx: {
    decl: 'sfx(asset: string, volume?: number): void',
    doc: 'Toca um som curto (asset de áudio do projeto), volume 0..1.',
    vba: ['PlaySound', 'SoundAPI'],
  },
} as const satisfies Docs<ModuleContext['audio']>;

export const UI_DOCS = {
  message: {
    decl: 'message(text: string): Promise<void>',
    doc: 'Mensagem que espera o jogador fechar (use `await`).',
    example: "await ctx.ui.message('Você achou a chave!');",
    vba: ['MsgBox'],
  },
  prompt: {
    decl: 'prompt(title: string, opts?: { numeric?: boolean; maxLength?: number }): Promise<string | null>',
    doc: 'Pergunta um texto ao jogador (`null` = cancelou).',
    example: "const senha = await ctx.ui.prompt('Senha?', { numeric: true });",
    vba: ['InputBox'],
  },
  toast: {
    decl: 'toast(text: string, ms?: number): void',
    doc: 'Aviso curto que não espera resposta.',
    vba: ['Avisar'],
  },
} as const satisfies Docs<ModuleContext['ui']>;

export const GO_DOCS = {
  end: {
    decl: 'end(outcome: string): void',
    doc:
      'Termina o minigame com um RESULTADO (`win`, `lose`, `skip` ou um nome seu). O que acontece depois (ir para um ' +
      'slide…) é ligado em Configurações de Ação › Minigame deste slide — scripts NÃO navegam.',
    example: "ctx.go.end('saida');",
    vba: ['GotoSlide', 'GoToSlide', 'GoToNext', 'GoToPrev', 'SlideShowWindow'],
  },
  win: { decl: 'win(): void', doc: 'Termina com vitória (= `end("win")`).', example: 'ctx.go.win();' },
  lose: { decl: 'lose(): void', doc: 'Termina com derrota (= `end("lose")`).', example: 'ctx.go.lose();' },
} as const satisfies Docs<ModuleContext['go']>;

export const CONTEXT_DOCS = {
  params: {
    decl: 'readonly params: JsonObject',
    doc: 'Parâmetros do minigame neste slide (`ModuleRef.params`).',
  },
  config: {
    decl: 'readonly config: JsonObject',
    doc: 'Configuração do minigame (`ModuleDecl.config`) com as preferências do jogador por cima.',
  },
  prefs: { decl: 'readonly prefs: Readonly<PlayerPrefs>', doc: 'Preferências do jogador (só leitura).' },
  stage: {
    decl: 'readonly stage: { w: number; h: number }',
    doc: 'Tamanho do palco em pt (960 × 540 por padrão).',
    example: 'heli.y = Math.max(0, Math.min(heli.y, ctx.stage.h - heli.h));',
  },
  obj: {
    decl: 'obj(nameOrId: string): ObjectApi',
    doc:
      'Objeto do slide atual pelo NOME (ou ID). Se não existir, LANÇA — o Console mostra ' +
      '`objeto "Nome" não existe neste slide`. Para algo opcional, use `find`.',
    example: "const heli = ctx.obj('Heli');",
    vba: ['Shapes(', 'ActivePresentation.Slides(', 'CurrentSlide'],
  },
  find: {
    decl: 'find(nameOrId: string): ObjectApi | null',
    doc: 'Como `obj`, mas devolve `null` se o objeto não existir.',
    example: "const placa = ctx.find('Placa');",
    vba: ['ShapeExists', 'ShapeExists2'],
  },
  all: {
    decl: 'all(name?: string | RegExp): ObjectApi[]',
    doc: 'Todos os objetos do slide cujo nome casa (texto exato ou RegExp), com os filhos de grupos e os clones vivos.',
    example: 'const moedas = ctx.all(/^Moeda/);',
    vba: ['ListaDeShapes', 'For Each shp In'],
  },
  tagged: { decl: 'tagged(tag: string): ObjectApi[]', doc: 'Objetos com a etiqueta (inclui clones).' },
  input: {
    decl: 'readonly input: InputApi',
    doc: 'Entrada por AÇÕES (teclado, botões da tela, toque e mouse).',
    vba: ['GetKeyPressed', 'GetKey'],
  },
  rand: {
    decl: 'readonly rand: { int(min: number, max: number): number; float(): number; pick<T>(items: readonly T[]): T }',
    doc: 'Sorteios pelo sorteador do JOGO (com semente — vai no save). Não use `Math.random`.',
    vba: ['RandomInt', 'Rnd', 'Choice'],
  },
  vars: {
    decl: 'readonly vars: { get(name: string): JsonValue; set(name: string, value: JsonValue): void }',
    doc: 'Variáveis do projeto (Jogo › Variáveis): o estado que vai no save.',
    vba: ['LoadJson', 'SaveJSON'],
  },
  table: {
    decl: 'table(id: string): JsonValue',
    doc: 'Os dados de uma tabela (Jogo › Dados) — só leitura.',
    example: "const loja = ctx.table('loja');",
  },
  audio: {
    decl: 'readonly audio: { music(track: string | null): void; sfx(asset: string, volume?: number): void }',
    doc: 'Música e sons.',
    vba: ['SoundManager', 'SoundAPI'],
  },
  ui: {
    decl:
      'readonly ui: {\n    message(text: string): Promise<void>;\n    prompt(title: string, opts?: { numeric?: boolean; ' +
      'maxLength?: number }): Promise<string | null>;\n    toast(text: string, ms?: number): void;\n  }',
    doc: 'Mensagens e perguntas ao jogador.',
    vba: ['MsgBox', 'InputBox'],
  },
  go: {
    decl: 'readonly go: { end(outcome: string): void; win(): void; lose(): void }',
    doc: 'Termina o minigame com um resultado. Scripts NÃO navegam: o destino é ligado no Minigame deste slide.',
    vba: ['GotoSlide', 'GoToNext'],
  },
  elapsed: {
    decl: 'elapsed(): number',
    doc: 'Segundos de jogo desde o início do minigame (a pausa congela).',
    example: 'if (ctx.elapsed() > 30) ctx.go.win();',
    vba: ['Timer', 'Timerzao'],
  },
  every: {
    decl: 'every(seconds: number, fn: () => void): TimerHandle',
    doc: 'Repete `fn` a cada `seconds` segundos (some sozinho quando o minigame termina).',
    example: 'ctx.every(1.5, () => criarInimigo());',
    vba: ['SetInterval', 'ClearInterval', 'ClearIntervals'],
  },
  after: {
    decl: 'after(seconds: number, fn: () => void): TimerHandle',
    doc: 'Roda `fn` uma vez depois de `seconds` segundos.',
    example: 'ctx.after(3, () => ctx.go.win());',
    vba: ['Wait', 'Sleep', 'SetTimeout'],
  },
  overlaps: {
    decl: 'overlaps(a: ObjectApi, b: ObjectApi): boolean',
    doc: 'As caixas dos dois objetos se tocam? (alinhadas aos eixos, sem rotação).',
    example: 'if (ctx.overlaps(heli, inimigo)) ctx.go.lose();',
    vba: ['InCollision', 'Colidiu'],
  },
  controls: {
    decl: 'controls(spec: Readonly<Record<InputActionName, string>>, opts?: ControlsOptions): void',
    doc: "Botões na tela (no celular), ex. `{ up: '↑', down: '↓', confirm: 'Fogo' }` com `{ layout: 'split' }`. Apertar = a ação.",
    example: "ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });",
  },
  log: {
    decl: 'log(...args: unknown[]): void',
    doc: 'Escreve no Console (Desenvolvedor › Console e o painel F2 da prévia).',
    example: "ctx.log('vida', vida);",
    vba: ['Debug.Print'],
  },
} as const satisfies Docs<ModuleContext>;

// ---------------------------------------------------------------------------------------------------------------
// GameModule, a fábrica e a ScriptApi ("Executar macro:")
// ---------------------------------------------------------------------------------------------------------------

export const MODULE_DOCS = {
  id: { decl: 'id: string', doc: 'ID do módulo (o editor troca pelo do projeto).' },
  title: { decl: 'title?: string', doc: 'Título para o cartão Vencer/Perder/Pular.' },
  onEnter: {
    decl: 'onEnter?(ctx: ModuleContext): void | Promise<void>',
    doc: 'O minigame começou (o slide entrou). Se lançar, o minigame é PULADO e o Console diz por quê.',
  },
  onTick: { decl: 'onTick?(ctx: ModuleContext, dt: number): void', doc: 'Um quadro; `dt` em segundos.' },
  onExit: { decl: 'onExit?(ctx: ModuleContext): void', doc: 'Saída (resultado ou o slide saiu).' },
  devWin: { decl: 'devWin?(ctx: ModuleContext): void', doc: 'Modo dev: "Vencer minigame" (o atalho U do VBA).' },
  mountBeforeTransition: {
    decl: 'mountBeforeTransition?: boolean',
    doc: 'Monta o minigame ANTES da transição de entrada (o objeto que o `onEnter` move já está no lugar).',
  },
} as const satisfies Docs<GameModule>;

export const CONTROLLER_DOCS = {
  tick: {
    decl: 'tick?(dt: number): void',
    doc: 'Um quadro (`dt` em segundos, a pausa congela). É o laço do minigame.',
    vba: ['DeltaTime', 'Do While', 'DoEvents'],
  },
  exit: { decl: 'exit?(): void', doc: 'Saída: limpe o que não é do jogo (clones, timers e controles saem sozinhos).' },
  devWin: { decl: 'devWin?(): void', doc: 'Modo dev: "Vencer minigame" (o atalho U).', vba: ['vbKeyU'] },
} as const satisfies Docs<ScriptController>;

export const TIMER_DOCS = {
  cancel: { decl: 'cancel(): void', doc: 'Cancela o temporizador.', vba: ['ClearInterval'] },
} as const satisfies Docs<TimerHandle>;

export const CLIP_DOCS = {
  top: { decl: 'top?: number', doc: 'Fração cortada em cima (0..1).' },
  right: { decl: 'right?: number', doc: 'Fração cortada à direita (0..1).' },
  bottom: { decl: 'bottom?: number', doc: 'Fração cortada embaixo (0..1).' },
  left: { decl: 'left?: number', doc: 'Fração cortada à esquerda (0..1).' },
} as const satisfies Docs<ClipInset>;

export const TAP_DOCS = {
  x: { decl: 'x: number', doc: 'Posição horizontal do toque (pt do palco).' },
  y: { decl: 'y: number', doc: 'Posição vertical do toque (pt do palco).' },
} as const satisfies Docs<TapSample>;

export const CONTROLS_OPTIONS_DOCS = {
  layout: {
    decl: "layout?: 'row' | 'split' | 'dpad'",
    doc: '`row` (fileira), `split` (↑ ↓ à esquerda e o resto à direita — o Heli) ou `dpad` (direcional em cruz).',
  },
} as const satisfies Docs<ControlsOptions>;

/**
 * Os membros do `ModuleContext` que a `ScriptApi` ("Executar macro:") tem — sem quadro nem entrada. Conferido nos dois
 * sentidos contra o tipo real (`ScriptApiKeysAreExact` abaixo).
 */
export const SCRIPT_API_KEYS = [
  'stage',
  'prefs',
  'obj',
  'find',
  'all',
  'tagged',
  'rand',
  'vars',
  'table',
  'audio',
  'ui',
  'log',
] as const satisfies readonly (keyof ScriptApi)[];

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** `true` só se a lista acima = `keyof ScriptApi` (sem faltar nem sobrar): senão o typecheck do editor quebra. */
export const SCRIPT_API_KEYS_ARE_EXACT: Same<(typeof SCRIPT_API_KEYS)[number], keyof ScriptApi> = true;

// ---------------------------------------------------------------------------------------------------------------
// Grupos (para a Ajuda e o autocompletar)
// ---------------------------------------------------------------------------------------------------------------

/** Um grupo de membros da Ajuda ("ctx", "objeto", "entrada"…). */
export interface ApiGroup {
  readonly id: string;
  /** Título na Ajuda. */
  readonly title: string;
  /** Prefixo mostrado antes do nome (`ctx.`, `obj.`, `ctx.input.`). */
  readonly prefix: string;
  readonly members: Readonly<Record<string, ApiDoc>>;
}

export const API_GROUPS: readonly ApiGroup[] = [
  { id: 'ctx', title: 'Minigame (ctx)', prefix: 'ctx.', members: CONTEXT_DOCS },
  { id: 'object', title: 'Objeto do slide', prefix: 'obj.', members: OBJECT_DOCS },
  { id: 'input', title: 'Entrada (ctx.input)', prefix: 'ctx.input.', members: INPUT_DOCS },
  { id: 'rand', title: 'Sorteio (ctx.rand)', prefix: 'ctx.rand.', members: RAND_DOCS },
  { id: 'vars', title: 'Variáveis (ctx.vars)', prefix: 'ctx.vars.', members: VARS_DOCS },
  { id: 'ui', title: 'Mensagens (ctx.ui)', prefix: 'ctx.ui.', members: UI_DOCS },
  { id: 'audio', title: 'Som (ctx.audio)', prefix: 'ctx.audio.', members: AUDIO_DOCS },
  { id: 'go', title: 'Resultado (ctx.go)', prefix: 'ctx.go.', members: GO_DOCS },
  { id: 'controller', title: 'Controlador da fábrica', prefix: '', members: CONTROLLER_DOCS },
];
