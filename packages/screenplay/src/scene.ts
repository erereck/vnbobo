/**
 * Compilador de UMA cena, fase 1 (ROTEIRO.md §5–§7): percorre a árvore com o palco ESTÁTICO (a ordem do arquivo, com
 * os ramos começando do palco do ponto de partida e a junção voltando a ele — F8_DESENHO §3.3) e produz os quadros
 * (`SlideSpec`, um por slide) e as instruções de fluxo (`Instr`) que a fase 2 (`build.ts`) transforma em slides,
 * ações e saltos. Puro. Dono: F8.03a.
 */
import type { Action, BgmCue, LineRun, Transition, VariableDef, VariableType } from '@vnbobo/format';
import type { AnimRole } from './anim.ts';
import { BUTTON_CONFIRM_ATTR, BUTTON_CONFIRM_FLAG, BUTTON_CONFIRM_KINDS, parseConfirmKind } from './button-actions.ts';
import { suggestKey } from './config-keys.ts';
import { namedArgs, parsePercentBox, positionalArgs, type ArgToken } from './args.ts';
import { DEFAULT_ANIMS, INTENSITIES, SCREENPLAY_CONFIG, SHAKES, TRANSITIONS } from './constants.ts';
import type { CastResolver, CatalogAccess, NormalizedChapter, NormalizedConfig, NormalizedStage } from './data.ts';
import type { CompileContext, DirectiveRegistry, EffectRequest, MenuPlacement, StageItem } from './extension.ts';
import { CORE_ATTRIBUTES } from './extension.ts';
import type { FormatFeatures } from './features.ts';
import { DEFAULT_LAYOUT_IDS } from './layouts.ts';
import {
  SCRIPT_VAR_RE,
  type ChoiceBranch,
  type DirectiveNode,
  type JumpTarget,
  type NarrationNode,
  type OptionNode,
  type ParsedScene,
  type SpeechNode,
  type Stmt,
} from './parse.ts';
import { boxFromFractions, placeCharacter, placeImage } from './stage.ts';
import { keyText } from './text.ts';
import type { ScreenplayDiagnostic, SourceLocation, StageSlotConfig } from './types.ts';
import { varName } from './expr.ts';

// ---------------------------------------------------------------------------------------------
// Tipos da fase 1
// ---------------------------------------------------------------------------------------------

export type Background =
  { readonly kind: 'image'; readonly alias: string } | { readonly kind: 'color'; readonly color: string };

export interface LineSpec {
  readonly speaker?: string;
  readonly name?: string;
  readonly spriteKey?: string;
  readonly runs: readonly LineRun[];
  readonly plain: string;
  /** Identidade no palco do personagem do balão (`@layout balao ancora=COD`). */
  readonly anchorIdentity?: string;
  readonly noPortrait?: boolean;
  readonly clear?: boolean;
}

export interface ShakeRequest {
  /** `null` = o palco inteiro. */
  readonly identity: string | null;
  readonly strength: string;
  readonly at: SourceLocation;
}

export interface OptionSpec {
  readonly node: OptionNode;
  readonly key: string;
}

export interface ChoiceSpec {
  readonly node: DirectiveNode;
  readonly options: readonly OptionSpec[];
  readonly fechaVazio?: JumpTarget;
  readonly pergunta?: string;
  readonly volta?: string;
  readonly rotulo?: string;
  readonly tipo?: string;
  /** Posição do menu pedida pela extensão (gancho (a), PE07); ausente = o padrão do núcleo. */
  readonly placement?: MenuPlacement;
}

export interface SlideSpec {
  readonly index: number;
  readonly kind: 'box' | 'step' | 'menu';
  readonly step?: 'espera' | 'clique' | 'respiro' | 'quebra' | 'menu';
  readonly ms?: number;
  readonly node?: SpeechNode | NarrationNode;
  readonly at: SourceLocation;
  /** Chave do passo (passos e menus — §8); caixas usam o alinhamento. */
  readonly stepKey?: string;
  readonly segment: number;
  /** O palco deste quadro (o que é desenhado), na ordem de entrada. */
  readonly stage: ReadonlyMap<string, StageItem>;
  /** Itens saindo com animação neste slide (desenhados, mas fora do quadro das regras). */
  readonly exiting: ReadonlySet<string>;
  readonly background: Background | null;
  /** Nome do layout (resolvido na fase 2); `null` = nenhum. */
  readonly layout: string | null;
  readonly line?: LineSpec;
  readonly transition?: Transition;
  readonly effects: readonly EffectRequest[];
  readonly shakes: readonly ShakeRequest[];
  /** `undefined` = continua a música; `null` = silêncio. */
  readonly bgm?: BgmCue | null;
  readonly autoStop?: boolean;
  readonly autoHoldMs?: number;
  readonly hideBoxMs?: number;
  readonly mode: string;
  readonly state: Readonly<Record<string, string>>;
  readonly meta: Readonly<Record<string, string>>;
  /** Página NVL/chat: índice do slide anterior da página (herda dele). */
  readonly pageParent?: number;
  choice?: ChoiceSpec;
  /** PE26 (v0.6): `@clique botoes` — o passo só sai pelos `@botao` (`advance: { onClick: false }`). */
  buttonsOnly?: true;
}

/** Contexto que as ações recebem na fase 2. */
export interface ActEnv {
  translate(src: string, at: SourceLocation, ctx?: 'game' | 'trigger' | 'profile'): string;
  variable(name: string): VariableDef | undefined;
  asset(alias: string, at: SourceLocation): string | undefined;
  diag(d: ScreenplayDiagnostic): void;
  readonly features: FormatFeatures;
}

export type Instr =
  | { readonly op: 'slide'; readonly slide: number }
  | { readonly op: 'act'; readonly make: (env: ActEnv) => Action[]; readonly at: SourceLocation }
  | { readonly op: 'label'; readonly name: string }
  | { readonly op: 'goto'; readonly target: JumpTarget }
  | { op: 'if'; readonly cond: string; readonly at: SourceLocation; elseAt: number }
  /** `join`: salto para a junção de uma escolha (`@junta`, fim de ramo) — não é "a caixa anterior" de um menu. */
  | { op: 'jmp'; to: number; readonly join?: true }
  | { readonly op: 'end' };

export interface MenuSummary {
  readonly slide: number;
  readonly pergunta: string;
  readonly opcoes: readonly { readonly texto: string; readonly alvo: string; readonly condicao?: string }[];
  readonly tipo?: string;
  readonly rotulo?: string;
}

export interface SceneDraft {
  readonly scene: ParsedScene;
  readonly chapter: NormalizedChapter;
  readonly slides: SlideSpec[];
  readonly instrs: Instr[];
  readonly labels: Map<string, number>;
  /** Trechos de palco: chave (`''` = começo da cena; senão o rótulo `palco=limpo`) e o 1º slide (a base). */
  readonly segments: { readonly key: string; base: number }[];
  readonly hasShake: boolean;
  readonly ponto?: string;
  readonly depois?: string;
  readonly continua: boolean;
  readonly meta: Readonly<Record<string, string>>;
  readonly menus: MenuSummary[];
  /** Palco do fim da cena (para o `@continua` da seguinte). */
  readonly finalState: WalkState;
  /** Faixas de música e sons usados (aliases). */
  readonly tracks: Set<string>;
}

interface Pending {
  transition?: Transition;
  transitionCount: number;
  effects: EffectRequest[];
  shakes: ShakeRequest[];
  autoStop?: boolean;
  autoHoldMs?: number;
  hideBoxMs?: number;
  clear?: boolean;
  exiting: StageItem[];
  /** Mostra ou muda algo (gera respiro sem caixa depois). */
  visible: boolean;
  /** Qualquer mudança de palco (inclusive só saídas). */
  any: boolean;
  /** Assinatura das diretivas (chave dos passos). */
  sig: string[];
  /** Posição da última diretiva de palco (para o respiro). */
  lastAt?: SourceLocation;
  /** Quantas entradas de `sig` vieram de ANTES do ramo de `@se` corrente (não são do ramo). */
  inherited?: number;
}

export interface WalkState {
  items: Map<string, StageItem>;
  bg: Background | null;
  layout: string | null;
  anchor?: string;
  names: Map<string, string>;
  arcs: Map<string, string>;
  music: BgmCue | null | undefined;
  mode: string;
  state: Record<string, string>;
  meta: Record<string, string>;
  pend: Pending;
  segment: number;
  page: { layout: string; last: number; count: number } | null;
  pageBreak: boolean;
}

const newPending = (): Pending => ({
  transitionCount: 0,
  effects: [],
  shakes: [],
  exiting: [],
  visible: false,
  any: false,
  sig: [],
});

function cloneState(s: WalkState): WalkState {
  return {
    ...s,
    items: new Map(s.items),
    names: new Map(s.names),
    arcs: new Map(s.arcs),
    state: { ...s.state },
    meta: { ...s.meta },
    pend: {
      ...s.pend,
      effects: [...s.pend.effects],
      shakes: [...s.pend.shakes],
      exiting: [...s.pend.exiting],
      sig: [...s.pend.sig],
    },
    page: s.page ? { ...s.page } : null,
  };
}

export function emptyWalkState(): WalkState {
  return {
    items: new Map(),
    bg: null,
    layout: null,
    names: new Map(),
    arcs: new Map(),
    music: undefined,
    mode: 'presente',
    state: {},
    meta: {},
    pend: newPending(),
    segment: 0,
    page: null,
    pageBreak: false,
  };
}

/** O que a fase 1 precisa do projeto. */
export interface SceneEnv {
  readonly config: NormalizedConfig;
  readonly stage: NormalizedStage;
  readonly catalog: CatalogAccess;
  readonly cast: CastResolver;
  readonly registry: DirectiveRegistry;
  readonly features: FormatFeatures;
  readonly data: Readonly<Record<string, unknown>>;
  /** Variáveis declaradas + as que nasceram nos `.vnr` (o compilador acrescenta). */
  readonly variables: Map<string, VariableDef>;
  /** Variáveis implícitas (para o relatório). */
  readonly implicitVars: Set<string>;
  readonly layouts: ReadonlySet<string>;
  readonly diag: (d: ScreenplayDiagnostic) => void;
}

const HEADER_ONLY = new Set(['continua', 'depois']);

// ---------------------------------------------------------------------------------------------
// O compilador de cena
// ---------------------------------------------------------------------------------------------

export class SceneCompiler {
  readonly slides: SlideSpec[] = [];
  readonly instrs: Instr[] = [];
  readonly labels = new Map<string, number>();
  readonly segments: { key: string; base: number }[] = [{ key: '', base: -1 }];
  readonly menus: MenuSummary[] = [];
  readonly tracks = new Set<string>();
  st: WalkState;
  hasShake = false;
  ponto?: string;
  depois?: string;
  continua = false;
  readonly meta: Record<string, string> = {};
  private labelAbove = '';
  private readonly stepOrdinals = new Map<string, number>();
  private readonly joinStack: { jmps: number[] }[] = [];
  private readonly optionKeys = new Map<string, number>();
  private seenFirstSlide = false;
  /** Posição do menu do `@escolha` corrente (gancho (a) da extensão, `CompileContext.placeMenu`). */
  private menuPlacement: MenuPlacement | undefined;
  /** Fim do último `@se/@fim`: a instrução e quantas pendências de palco havia (as de ANTES do bloco — PE10). */
  private afterIf: { pc: number; sig: number } | undefined;
  private warnedNoStage = false;

  readonly scene: ParsedScene;
  readonly chapter: NormalizedChapter;
  readonly env: SceneEnv;

  constructor(scene: ParsedScene, chapter: NormalizedChapter, env: SceneEnv, previous: WalkState | undefined) {
    this.scene = scene;
    this.chapter = chapter;
    this.env = env;
    this.continua = scene.body.some((s) => s.kind === 'directive' && s.node.name === 'continua');
    const start = this.continua && previous ? cloneState(previous) : emptyWalkState();
    start.pend = newPending();
    start.segment = 0;
    start.page = null;
    start.pageBreak = true;
    start.arcs = new Map();
    start.names = new Map();
    start.layout = null;
    start.mode = 'presente';
    start.state = this.continua && previous ? { ...previous.state } : {};
    start.meta = {};
    const base = scene.file
      .replace(/\\/g, '/')
      .split('/')
      .pop()
      ?.replace(/\.vnr$/i, '');
    if (base && base !== scene.id && base.toLowerCase() !== scene.id.toLowerCase())
      this.info(
        'roteiro.cenaArquivo',
        `o arquivo ${scene.file} declara "@cena ${scene.id}" (nome do arquivo diferente do ID)`,
        scene.at,
      );
    if (this.continua && !previous)
      this.info('roteiro.continua', '@continua na 1ª cena do capítulo: o palco começa vazio', scene.at);
    this.st = start;
  }

  // -------------------------------------------------------------------------------------------
  // diagnósticos
  // -------------------------------------------------------------------------------------------
  error(code: string, message: string, at?: SourceLocation): void {
    this.env.diag({ severity: 'error', code, message, ...(at ? { at } : {}) });
  }
  warn(code: string, message: string, at?: SourceLocation): void {
    this.env.diag({ severity: 'warning', code, message, ...(at ? { at } : {}) });
  }
  info(code: string, message: string, at?: SourceLocation): void {
    this.env.diag({ severity: 'info', code, message, ...(at ? { at } : {}) });
  }

  // -------------------------------------------------------------------------------------------
  // percurso
  // -------------------------------------------------------------------------------------------
  run(): SceneDraft {
    this.walk(this.scene.body);
    this.endOfFlow('cena');
    this.instrs.push({ op: 'end' });
    if (this.slides.length === 0)
      this.error('roteiro.cenaVazia', `a cena ${this.scene.id} não tem nenhuma caixa nem passo`, this.scene.at);
    return {
      scene: this.scene,
      chapter: this.chapter,
      slides: this.slides,
      instrs: this.instrs,
      labels: this.labels,
      segments: this.segments,
      hasShake: this.hasShake,
      ...(this.ponto !== undefined ? { ponto: this.ponto } : {}),
      ...(this.depois !== undefined ? { depois: this.depois } : {}),
      continua: this.continua,
      meta: this.meta,
      menus: this.menus,
      finalState: this.st,
      tracks: this.tracks,
    };
  }

  walk(stmts: readonly Stmt[]): void {
    for (const s of stmts) {
      switch (s.kind) {
        case 'box':
          this.box(s.node);
          break;
        case 'directive':
          this.directive(s.node);
          break;
        case 'label':
          this.label(s.node.name, s.node.attrs, s.node.at);
          break;
        case 'jump':
          this.endOfFlow('salto');
          this.instrs.push({ op: 'goto', target: s.node.target });
          break;
        case 'choice':
          this.choice(s.node, s.options, s.branches);
          break;
        case 'if':
          this.ifBlock(s);
          break;
        case 'junta': {
          const top = this.joinStack[this.joinStack.length - 1];
          if (!top) {
            this.error('roteiro.junta', '@junta fora de um ramo', s.node.at);
            break;
          }
          if (s.manter) this.warn('roteiro.junta', '"@junta manter" dentro de um @se vale como @junta', s.node.at);
          this.endOfFlow('ramo', true);
          top.jmps.push(this.instrs.length);
          this.instrs.push({ op: 'jmp', to: -1, join: true });
          break;
        }
      }
    }
  }

  /**
   * Fim de um trecho linear (salto, fim de ramo, fim da cena): respiro se há algo a mostrar. `join` = o ramo segue
   * para a junção de uma escolha (`@junta` sem `manter`), onde o palco volta ao de antes do menu.
   */
  endOfFlow(where: 'salto' | 'ramo' | 'cena', join = false): void {
    const p = this.st.pend;
    if ((p.inherited ?? 0) > 0 && p.sig.length <= (p.inherited ?? 0)) {
      // só pendências de antes do @se: valem no caminho que segue sem saltar (o palco não depende do caminho)
      this.st.pend = newPending();
      return;
    }
    // PE21 (v0.4, correção declarada): só trocas de expressão (`@expr`) entre a última caixa do ramo e o `@junta` —
    // o palco do ramo não atravessa a junção, então o respiro seria um toque no vazio: aviso e nenhum slide
    const own = p.sig.slice(p.inherited ?? 0);
    if (
      join &&
      own.length > 0 &&
      own.every((s) => s.startsWith('expr:')) &&
      !p.transition &&
      p.effects.length === 0 &&
      p.shakes.length === 0
    ) {
      this.warn(
        'roteiro.semEfeito',
        '@expr sem caixa depois dela até o @junta: o palco do ramo não atravessa a junção — sem efeito, nenhum slide (ponha a @expr antes da última caixa do ramo, ou use @junta manter)',
        p.lastAt ?? this.scene.at,
      );
      this.st.pend = newPending();
      return;
    }
    if (p.visible) this.emitStep('respiro', p.lastAt ?? this.scene.at);
    else if (p.any)
      this.info(
        'roteiro.semEfeito',
        `saídas sem caixa depois delas até o fim d${where === 'cena' ? 'a cena' : where === 'ramo' ? 'o ramo' : 'o trecho (salto)'}: sem efeito no palco`,
        p.lastAt ?? this.scene.at,
      );
    this.st.pend = newPending();
  }

  /**
   * PE10 (F8.03a-fix): os slides que chegam ao ponto corrente SEM passar por outro slide ("a caixa anterior" de um
   * `@escolha`), andando para trás nas instruções. `clean` = todo caminho até aqui sai de um desses slides e só passa
   * por saltos de `@se/@senao/@fim` (nenhum `@se` que decide no meio, rótulo — alvo de salto —, ação, junção de escolha
   * nem o começo da cena). Slides com menu não seguem adiante (o toque é das opções): não contam.
   */
  menuPredecessors(): { slides: number[]; clean: boolean } {
    const n = this.instrs.length;
    const reach: boolean[] = new Array<boolean>(n + 1).fill(false);
    reach[n] = true;
    let clean = true;
    const slides: number[] = [];
    for (let pc = n - 1; pc >= 0; pc--) {
      const ins = this.instrs[pc] as Instr;
      let r = false;
      switch (ins.op) {
        case 'slide':
          if (reach[pc + 1] && !this.slides[ins.slide]?.choice) slides.push(ins.slide);
          break;
        case 'jmp':
          r = ins.to === n || (ins.to > pc && ins.to < n && reach[ins.to] === true);
          if (r && ins.join) clean = false;
          break;
        case 'if':
          r = reach[pc + 1] === true || (ins.elseAt > pc && ins.elseAt <= n && reach[ins.elseAt] === true);
          if (r) clean = false;
          break;
        case 'label':
        case 'act':
          r = reach[pc + 1] === true;
          if (r) clean = false;
          break;
        default:
          r = false;
      }
      reach[pc] = r;
    }
    if (reach[0]) clean = false;
    return { slides: slides.reverse(), clean };
  }

  label(name: string, attrs: readonly ArgToken[], at: SourceLocation): void {
    this.labels.set(name, this.instrs.length);
    this.instrs.push({ op: 'label', name });
    this.labelAbove = name;
    this.st.pageBreak = true;
    for (const a of attrs) {
      if (a.kind === 'named' && a.key === 'palco' && a.value === 'limpo') {
        // corta a herança: palco vazio e um trecho novo (slide-base novo)
        this.st.items = new Map();
        this.st.bg = null;
        this.st.pend = newPending();
        this.st.segment = this.segments.length;
        this.segments.push({ key: name, base: -1 });
      } else
        this.error(
          'roteiro.rotulo',
          `atributo desconhecido no rótulo: ${a.key ?? a.value} (conhecido: palco=limpo)`,
          a.at,
        );
    }
  }

  // -------------------------------------------------------------------------------------------
  // slides
  // -------------------------------------------------------------------------------------------
  private pushSlide(
    spec: Omit<
      SlideSpec,
      | 'index'
      | 'segment'
      | 'stage'
      | 'exiting'
      | 'background'
      | 'effects'
      | 'shakes'
      | 'mode'
      | 'state'
      | 'meta'
      | 'bgm'
      | 'transition'
    >,
  ): number {
    const st = this.st;
    const p = st.pend;
    const idx = this.slides.length;
    const stage = new Map(st.items);
    const exiting = new Set<string>();
    for (const it of p.exiting)
      if (!stage.has(it.identity)) {
        stage.set(it.identity, it);
        exiting.add(it.identity);
      }
    const slide: SlideSpec = {
      ...spec,
      index: idx,
      segment: st.segment,
      stage,
      exiting,
      background: st.bg,
      effects: p.effects,
      shakes: p.shakes,
      mode: st.mode,
      state: { ...st.state },
      meta: { ...st.meta },
      ...(st.music !== undefined ? { bgm: st.music } : {}),
      ...(p.transition ? { transition: p.transition } : {}),
      ...(p.autoStop ? { autoStop: true } : {}),
      ...(p.autoHoldMs !== undefined ? { autoHoldMs: p.autoHoldMs } : {}),
      ...(p.hideBoxMs !== undefined ? { hideBoxMs: p.hideBoxMs } : {}),
    };
    this.slides.push(slide);
    this.instrs.push({ op: 'slide', slide: idx });
    this.recordShown(st.segment, stage);
    const seg = this.segments[st.segment] as { key: string; base: number };
    if (seg.base < 0) seg.base = idx;
    st.pend = newPending();
    this.seenFirstSlide = true;
    return idx;
  }

  private stepKey(kind: string): string {
    const sig = [...this.st.pend.sig, kind].join(',');
    const base = `${this.labelAbove}|${sig}`;
    const n = (this.stepOrdinals.get(base) ?? 0) + 1;
    this.stepOrdinals.set(base, n);
    return `${base}|${n}`;
  }

  emitStep(
    step: 'espera' | 'clique' | 'respiro' | 'quebra' | 'menu',
    at: SourceLocation,
    ms?: number,
    line?: LineSpec,
  ): number {
    const key = this.stepKey(step);
    const layout = line ? this.layoutFor('narracao') : this.currentLayoutForStep();
    this.st.pageBreak = true;
    return this.pushSlide({
      kind: step === 'menu' ? 'menu' : 'step',
      step,
      ...(ms !== undefined ? { ms } : {}),
      at,
      stepKey: key,
      layout,
      ...(line ? { line } : {}),
    });
  }

  private currentLayoutForStep(): string | null {
    return this.layoutFor('fala');
  }

  /** Layout de uma caixa do tipo dado (o `@layout` corrente, ou o padrão do tipo). */
  layoutFor(type: 'fala' | 'narracao'): string {
    if (this.st.layout) return this.st.layout;
    const custom = this.env.stage.layouts[type];
    if (typeof custom === 'string') return custom;
    if (custom && typeof custom === 'object') return type;
    return SCREENPLAY_CONFIG.defaultLayoutOf[type];
  }

  box(node: SpeechNode | NarrationNode): void {
    const st = this.st;
    const isSpeech = node.kind === 'speech';
    const layout = this.layoutFor(isSpeech ? 'fala' : 'narracao');
    if (this.env.config.boxLimit && node.plain.length > this.env.config.boxLimit)
      this.warn(
        'roteiro.limiteCaixa',
        `caixa com ${node.plain.length} caracteres (limite do projeto: ${this.env.config.boxLimit})`,
        node.at,
      );
    let spriteKey: string | undefined;
    let speaker: string | undefined;
    let noPortrait = false;
    if (isSpeech) {
      speaker = node.speaker;
      const c = this.env.cast.character(speaker);
      if (!c) this.error('roteiro.elenco', `falante desconhecido: ${speaker}`, node.at);
      if (node.expr) {
        const sp = this.env.cast.sprite(speaker, node.expr, st.arcs.get(speaker));
        if (!sp)
          this.error(
            'roteiro.expressao',
            `expressão "${node.expr}" de ${speaker} não está no elenco/catálogo`,
            node.at,
          );
        else {
          spriteKey = sp.key;
          if (sp.arc) st.arcs.set(speaker, sp.arc);
          // a expressão vale também no palco daqui em diante
          const id = this.charIdentity(speaker);
          const item = st.items.get(id);
          if (item && item.alias !== sp.alias) this.setCharacterSprite(item, sp, node.at);
        }
      } else {
        const item = st.items.get(this.charIdentity(speaker));
        if (item?.spriteKey !== undefined) spriteKey = item.spriteKey;
      }
      if (node.flags.includes('sem-retrato')) {
        noPortrait = true;
        if (!this.env.features.portrait)
          this.warn(
            'roteiro.f8',
            '[sem-retrato] ainda sem efeito: o formato não tem DialogueLine.portrait (S0 marco 1)',
            node.at,
          );
      }
    }
    // página NVL/chat
    const behaviorChain = this.isPagedLayout(layout);
    let pageParent: number | undefined;
    let clear = st.pend.clear === true;
    if (behaviorChain) {
      const pg = st.page;
      if (pg && pg.layout === layout && !st.pageBreak && !clear && pg.count < SCREENPLAY_CONFIG.maxPageChain) {
        pageParent = pg.last;
      } else {
        if (pg && pg.layout === layout && pg.count >= SCREENPLAY_CONFIG.maxPageChain && !st.pageBreak && !clear)
          this.info('roteiro.pagina', `página ${layout} com ${pg.count} caixas: página nova automática`, node.at);
        clear = true;
      }
    }
    if (!st.bg && !this.warnedNoStage && ![...st.items.values()].some((i) => i.kind === 'fullscreen')) {
      this.warnedNoStage = true;
      this.info(
        'roteiro.semFundo',
        'caixa sem palco (nem @fundo nem @tela antes dela): o fundo fica preto — use @fundo cor=#000000 se for de propósito',
        node.at,
      );
    }
    const name = speaker ? st.names.get(speaker) : undefined;
    const anchorIdentity = layout === 'balao' && st.anchor ? this.balloonAnchor(st.anchor) : undefined;
    if (anchorIdentity && !st.items.has(anchorIdentity))
      this.warn('roteiro.balao', `o balão aponta para ${st.anchor}, que não está no palco`, node.at);
    const line: LineSpec = {
      ...(speaker ? { speaker } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(spriteKey !== undefined ? { spriteKey } : {}),
      runs: node.runs,
      plain: node.plain,
      ...(anchorIdentity ? { anchorIdentity } : {}),
      ...(noPortrait ? { noPortrait } : {}),
      ...(clear ? { clear: true } : {}),
    };
    const idx = this.pushSlide({
      kind: 'box',
      node,
      at: node.at,
      layout,
      line,
      ...(pageParent !== undefined ? { pageParent } : {}),
    });
    st.pageBreak = false;
    st.page = behaviorChain
      ? { layout, last: idx, count: pageParent !== undefined ? (st.page?.count ?? 0) + 1 : 1 }
      : null;
  }

  private isPagedLayout(layout: string): boolean {
    if (layout === 'nvl' || layout === 'chat') return true;
    const custom = this.env.stage.layouts[layout];
    if (custom && typeof custom === 'object') {
      const b = (custom as { behavior?: string }).behavior;
      return b === 'nvl' || b === 'chat';
    }
    if (typeof custom === 'string') return custom === 'nvl' || custom === 'chat';
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // estrutura
  // -------------------------------------------------------------------------------------------
  choice(node: DirectiveNode, options: readonly OptionNode[], branches: readonly ChoiceBranch[]): void {
    const named = namedArgs(node.args);
    const pos = positionalArgs(node.args);
    const known = CORE_ATTRIBUTES['escolha'] as readonly string[];
    let fechaVazio: JumpTarget | undefined;
    for (let k = 0; k < pos.length; k++) {
      const t = pos[k] as ArgToken;
      if (t.value === 'fecha-vazio' && pos[k + 1]?.value === '->' && pos[k + 2]) {
        const raw = (pos[k + 2] as ArgToken).value;
        const target = raw.startsWith('#')
          ? { label: raw.slice(1), raw, at: (pos[k + 2] as ArgToken).at }
          : raw.includes('#')
            ? {
                scene: raw.split('#')[0] as string,
                label: raw.split('#')[1] as string,
                raw,
                at: (pos[k + 2] as ArgToken).at,
              }
            : { scene: raw, raw, at: (pos[k + 2] as ArgToken).at };
        fechaVazio = target;
        k += 2;
      } else this.error('roteiro.escolha', `argumento desconhecido em @escolha: "${t.value}"`, t.at);
    }
    for (const [k, t] of named)
      if (!known.includes(k) && !this.env.registry.attribute('escolha', k))
        this.error(
          'roteiro.atributo',
          `atributo desconhecido em @escolha: ${k}= (conhecidos: ${this.env.registry.knownAttributes('escolha').join(', ')})`,
          t.at,
        );
    const pergunta = named.get('pergunta')?.value;
    const volta = named.get('volta')?.value;
    if (volta !== undefined && !this.env.features.functions.has('here'))
      this.warn(
        'roteiro.f8',
        'volta="…" ainda sem efeito: precisa de here() (F8.14) — vale a pergunta',
        named.get('volta')?.at,
      );
    // o menu fica sobre a(s) caixa(s) anterior(es), ou ganha slide próprio (ROTEIRO.md §5.1; PE10 da F8.03a-fix):
    // depois de um `@se/@senao/@fim`, "a caixa anterior" é a caixa final de CADA ramo que chega aqui — o menu vai em
    // todas (senão o toque numa delas seguiria em silêncio para o destino da 1ª opção); se algum caminho chega sem
    // caixa (ramo sem caixa, `@se` sem `@senao`, rótulo, ação, junção de escolha), o menu ganha slide próprio.
    const p = this.st.pend;
    const preds = this.menuPredecessors();
    // logo depois de um `@fim`, as pendências que sobraram são as de ANTES do `@se`: já valeram na 1ª caixa de cada
    // ramo (todas as caixas anteriores vêm de dentro dos ramos) — não pedem slide próprio
    const pendingFromBefore = this.afterIf?.pc === this.instrs.length && p.sig.length === this.afterIf.sig;
    const attach =
      preds.clean &&
      preds.slides.length > 0 &&
      preds.slides.every((i) => this.slides[i]?.kind === 'box') &&
      (pendingFromBefore || (!p.any && !p.transition && p.effects.length === 0 && p.shakes.length === 0)) &&
      pergunta === undefined;
    if (attach && pendingFromBefore) this.st.pend = newPending(); // já valeram nas caixas dos ramos
    const menuIdxs = attach
      ? preds.slides
      : [
          this.emitStep(
            'menu',
            node.at,
            undefined,
            pergunta !== undefined ? { runs: [{ text: pergunta }], plain: pergunta } : undefined,
          ),
        ];
    // o slide "principal" é o último (o de antes da correção: as chaves das opções dele não mudam); as cópias nas
    // caixas dos outros ramos ganham chaves próprias (`~2`, `~3`… — IDs de objeto únicos no projeto)
    const primary = menuIdxs[menuIdxs.length - 1] as number;
    const copies = menuIdxs.slice(0, -1);
    const optionKeys = this.optionKeys;
    const keysFor = (): OptionSpec[] =>
      options.map((o, k) => {
        const base = o.anchor
          ? `^${o.anchor}`
          : o.target.label && !o.target.scene
            ? `->#${o.target.label}`
            : `txt:${keyText(o.plain)}#${k + 1}`;
        const n = (optionKeys.get(base) ?? 0) + 1;
        optionKeys.set(base, n);
        return { node: o, key: n > 1 ? `${base}~${n}` : base };
      });
    const opts = keysFor();
    const copyOpts = copies.map(() => keysFor());
    // as atribuições das opções também declaram a variável na 1ª vez (ROTEIRO.md §7)
    for (const o of options)
      for (const a of o.assigns) this.ensureVar(a.name, implicitValue(a.op, a.value), a.at, false);
    for (const o of options)
      for (const a of o.attrs) {
        const def = this.env.registry.attribute('opcao', a.key as string);
        if (!def)
          this.error(
            'roteiro.atributo',
            `atributo desconhecido na opção: ${a.key as string}= (conhecidos: ${this.env.registry.knownAttributes('opcao').join(', ') || 'nenhum'})`,
            a.at,
          );
        else def.compile(this.context(a.at), a.value, o);
      }
    // gancho (a) da extensão (PE07): a posição do menu — os ganchos de toda escolha primeiro (o padrão do palco), os
    // atributos depois (o pedido da linha vence)
    this.menuPlacement = undefined;
    for (const hook of this.env.registry.choiceHooks) hook.compile(this.context(node.at), node);
    for (const [k, t] of named) {
      if (known.includes(k)) continue;
      const def = this.env.registry.attribute('escolha', k);
      if (def) def.compile(this.context(t.at), t.value, node);
    }
    const placement = this.menuPlacement as MenuPlacement | undefined;
    this.menuPlacement = undefined;
    const specOf = (o: readonly OptionSpec[]): ChoiceSpec => ({
      node,
      options: o,
      ...(fechaVazio ? { fechaVazio } : {}),
      ...(pergunta !== undefined ? { pergunta } : {}),
      ...(volta !== undefined ? { volta } : {}),
      ...(named.get('rotulo') ? { rotulo: (named.get('rotulo') as ArgToken).value } : {}),
      ...(named.get('tipo') ? { tipo: (named.get('tipo') as ArgToken).value } : {}),
      ...(placement ? { placement } : {}),
    });
    const placed: [number, ChoiceSpec][] = [
      ...copies.map((idx, j): [number, ChoiceSpec] => [idx, specOf(copyOpts[j] as OptionSpec[])]),
      [primary, specOf(opts)],
    ];
    for (const [idx, spec] of placed) {
      (this.slides[idx] as SlideSpec).choice = spec;
      this.menus.push({
        slide: idx,
        pergunta: pergunta ?? this.slides[idx]?.line?.plain ?? '',
        opcoes: options.map((o) => ({
          texto: o.plain,
          alvo: o.target.raw,
          ...(o.cond ? { condicao: o.cond.source } : {}),
        })),
        ...(spec.tipo !== undefined ? { tipo: spec.tipo } : {}),
        ...(spec.rotulo !== undefined ? { rotulo: spec.rotulo } : {}),
      });
    }
    // ramos
    const atChoice = cloneState(this.st);
    const join = { jmps: [] as number[] };
    this.joinStack.push(join);
    const manterStates: { label: string; st: WalkState }[] = [];
    let anyPlain = false;
    for (const b of branches) {
      this.st = cloneState(atChoice);
      this.label(b.label.name, b.label.attrs, b.label.at);
      this.walk(b.body);
      if (b.end === 'junta' || b.end === 'fallthrough') {
        if (b.manter) manterStates.push({ label: b.label.name, st: cloneState(this.st) });
        else {
          anyPlain = true;
          this.endOfFlow('ramo', b.end === 'junta');
        }
        join.jmps.push(this.instrs.length);
        this.instrs.push({ op: 'jmp', to: -1, join: true });
      }
    }
    this.joinStack.pop();
    const joinPc = this.instrs.length;
    for (const pc of join.jmps) (this.instrs[pc] as { op: 'jmp'; to: number }).to = joinPc;
    if (manterStates.length) {
      if (anyPlain)
        this.error('roteiro.junta', '"@junta manter" precisa estar em todos os ramos que chegam à junção', node.at);
      const ref = manterStates[0] as { label: string; st: WalkState };
      const ids = (s: WalkState): string[] => [...s.items.keys()].sort();
      for (const other of manterStates.slice(1)) {
        const a = ids(ref.st);
        const b = ids(other.st);
        const onlyA = a.filter((x) => !b.includes(x));
        const onlyB = b.filter((x) => !a.includes(x));
        if (onlyA.length || onlyB.length)
          this.error(
            'roteiro.junta',
            `"@junta manter" com palcos diferentes: #${ref.label} tem ${onlyA.map(shortId).join(', ') || '—'} que #${other.label} não tem; #${other.label} tem ${onlyB.map(shortId).join(', ') || '—'} que #${ref.label} não tem`,
            node.at,
          );
      }
      // as identidades conferem; o RESTO (expressão, vaga) vem do 1º ramo — o palco não depende do caminho
      for (const other of manterStates.slice(1))
        for (const [identity, a] of ref.st.items) {
          const b = other.st.items.get(identity);
          if (b && (a.alias !== b.alias || a.slot !== b.slot))
            this.info(
              'roteiro.juntaManter',
              `"@junta manter": ${shortId(identity)} chega diferente de #${other.label} (imagem ou vaga); depois da junção vale o de #${ref.label}`,
              node.at,
            );
        }
      this.st = cloneState(ref.st);
    } else this.st = cloneState(atChoice);
    this.st.pageBreak = true;
  }

  ifBlock(s: Extract<Stmt, { kind: 'if' }>): void {
    const before = cloneState(this.st);
    const cond = s.node.rest.trim();
    if (!cond) this.error('roteiro.se', '@se sem condição', s.node.at);
    const ifPc = this.instrs.length;
    this.instrs.push({ op: 'if', cond, at: s.node.restAt, elseAt: -1 });
    // `@fim manter` (v0.1): o palco do fim de cada ramo (o "senão" ausente = o palco de antes do bloco)
    const kept: { what: string; st: WalkState }[] = [];
    const branch = (stmts: readonly Stmt[], what: string): void => {
      this.st.pageBreak = true;
      this.st.pend.inherited = this.st.pend.sig.length;
      const n0 = this.slides.length;
      this.walk(stmts);
      if (s.manter) {
        kept.push({ what, st: cloneState(this.st) });
        return;
      }
      if (
        this.slides.length === n0 &&
        this.st.pend.visible &&
        this.st.pend.sig.length > (this.st.pend.inherited ?? 0)
      ) {
        this.warn(
          'roteiro.ramoSoPalco',
          `o ramo ${what} do @se só muda o palco (sem caixa nem passo): o palco não depende do caminho — ponha uma caixa dentro do ramo`,
          s.node.at,
        );
        this.st.pend = newPending();
      } else if (this.st.pend.visible) this.endOfFlow('ramo');
    };
    branch(s.then, 'então');
    let jmpPc = -1;
    if (s.else) {
      jmpPc = this.instrs.length;
      this.instrs.push({ op: 'jmp', to: -1 });
    }
    (this.instrs[ifPc] as { op: 'if'; elseAt: number }).elseAt = this.instrs.length;
    if (s.else) {
      this.st = cloneState(before);
      branch(s.else, 'senão');
      (this.instrs[jmpPc] as { op: 'jmp'; to: number }).to = this.instrs.length;
    } else if (s.manter) kept.push({ what: 'senão (ausente: o palco de antes do @se)', st: cloneState(before) });
    if (s.manter && kept.length === 2) {
      // como o `@junta manter`: as identidades conferem; o RESTO vem do ramo "então" — o palco não depende do caminho
      const [a, b] = kept as [{ what: string; st: WalkState }, { what: string; st: WalkState }];
      const ids = (x: WalkState): string[] => [...x.items.keys()].sort();
      const onlyA = ids(a.st).filter((x) => !b.st.items.has(x));
      const onlyB = ids(b.st).filter((x) => !a.st.items.has(x));
      if (onlyA.length || onlyB.length)
        this.error(
          'roteiro.fimManter',
          `"@fim manter" com palcos diferentes: o ramo ${a.what} tem ${onlyA.map(shortId).join(', ') || '—'} que o ramo ${b.what} não tem; o ramo ${b.what} tem ${onlyB.map(shortId).join(', ') || '—'} que o ramo ${a.what} não tem`,
          s.endAt,
        );
      for (const [identity, x] of a.st.items) {
        const y = b.st.items.get(identity);
        if (y && (x.alias !== y.alias || x.slot !== y.slot || JSON.stringify(x.box) !== JSON.stringify(y.box)))
          this.info(
            'roteiro.fimManter',
            `"@fim manter": ${shortId(identity)} chega diferente do ramo ${b.what} (imagem, vaga ou posição); depois do @fim vale o do ramo ${a.what}`,
            s.endAt,
          );
      }
      this.st = cloneState(a.st);
    } else this.st = cloneState(before);
    this.st.pageBreak = true;
    this.afterIf = { pc: this.instrs.length, sig: this.st.pend.sig.length };
  }

  // -------------------------------------------------------------------------------------------
  // palco
  // -------------------------------------------------------------------------------------------
  charIdentity(code: string): string {
    return `pers:${code}`;
  }

  /**
   * v0.4 (PE15): `@layout balao ancora=<nome>` — o personagem no palco com esse código; senão a instância (`como=`, ou o
   * alias) de um `@objeto imagem`/`@objeto texto`/`@fx` no palco (o formato põe a ponta no alto da caixa dela); sem
   * nenhum, a identidade do personagem (como na v0.3: aviso `roteiro.balao`, fala sem âncora).
   */
  private balloonAnchor(name: string): string {
    const pers = this.charIdentity(name);
    if (this.st.items.has(pers)) return pers;
    for (const prefix of ['img:', 'fx:', 'texto:'])
      if (this.st.items.has(`${prefix}${name}`)) return `${prefix}${name}`;
    return pers;
  }

  /** Gancho (b) da F8.03a-fix (PE08): a `estatura` do personagem (pt) somada à linha dos olhos da vaga. */
  statureSlot(slot: StageSlotConfig, code: string | undefined): StageSlotConfig {
    const dy = code ? this.env.cast.character(code)?.stature : undefined;
    return dy ? { ...slot, olhos: slot.olhos + dy } : slot;
  }

  private setCharacterSprite(
    item: StageItem,
    sp: { alias: string; key: string; arc?: string },
    at: SourceLocation,
  ): void {
    const img = this.env.catalog.get(sp.alias);
    if (!img) {
      this.error('roteiro.catalogo', `alias fora do catálogo: ${sp.alias}`, at);
      return;
    }
    const slot = item.slot ? this.env.stage.slots[item.slot] : undefined;
    const placed = slot ? placeCharacter(img, this.statureSlot(slot, item.code)) : item.box;
    // `StageItem.offsetY` (o `dy=` da vitrine): a troca de expressão na vaga mantém o deslocamento
    const box = slot && item.offsetY ? { ...placed, y: placed.y + item.offsetY } : placed;
    this.st.items.set(item.identity, {
      ...item,
      alias: sp.alias,
      spriteKey: sp.key,
      ...(sp.arc ? { arc: sp.arc } : {}),
      box,
    });
    this.touch(true, `expr:${item.code ?? item.identity}`);
  }

  private touch(visible: boolean, sig: string): void {
    const p = this.st.pend;
    p.any = true;
    if (visible) p.visible = true;
    p.sig.push(sig);
    if (this.currentAt) p.lastAt = this.currentAt;
  }

  /** Posição da diretiva em compilação (para o respiro e as mensagens). */
  private currentAt: SourceLocation | undefined;

  private setTransition(t: Transition, at: SourceLocation): void {
    const p = this.st.pend;
    if (p.transitionCount > 0) this.warn('roteiro.transicao', 'duas transições no mesmo slide: vale a última', at);
    p.transition = t;
    p.transitionCount++;
  }

  /** `transicao=<tipo> [ms]` (o posicional numérico logo depois). */
  private transitionArg(node: DirectiveNode): Transition | undefined {
    const idx = node.args.findIndex((t) => t.kind === 'named' && t.key === 'transicao');
    if (idx < 0) return undefined;
    const tok = node.args[idx] as ArgToken;
    const tr = TRANSITIONS[tok.value];
    if (!tr) {
      this.error(
        'roteiro.transicao',
        `transição desconhecida "${tok.value}" (conhecidas: ${Object.keys(TRANSITIONS).join(', ')})`,
        tok.at,
      );
      return undefined;
    }
    const next = node.args[idx + 1];
    let ms: number = tr.type === 'morph' ? SCREENPLAY_CONFIG.morphMs : SCREENPLAY_CONFIG.transitionMs;
    if (next && next.kind === 'word' && /^\d+$/.test(next.value)) ms = Number(next.value);
    return { type: tr.type, ms, msSource: 'explicit', ...(tr.throughBlack ? { throughBlack: true } : {}) };
  }

  /** Números posicionais que são a duração da transição (não contam como posicionais soltos). */
  private transitionMsToken(node: DirectiveNode): ArgToken | undefined {
    const idx = node.args.findIndex((t) => t.kind === 'named' && t.key === 'transicao');
    const next = idx >= 0 ? node.args[idx + 1] : undefined;
    return next && next.kind === 'word' && /^\d+$/.test(next.value) ? next : undefined;
  }

  /** Confere os atributos de uma diretiva do núcleo; devolve os da extensão para chamar depois. */
  private checkAttrs(
    node: DirectiveNode,
    on: string,
    allowedExtra: readonly string[] = [],
  ): { key: string; tok: ArgToken }[] {
    const known = [...(CORE_ATTRIBUTES[on] ?? []), ...allowedExtra];
    const ext: { key: string; tok: ArgToken }[] = [];
    for (const t of node.args) {
      if (t.kind !== 'named') continue;
      const key = t.key as string;
      if (known.includes(key)) continue;
      if (this.env.registry.attribute(on, key)) ext.push({ key, tok: t });
      else
        this.error(
          'roteiro.atributo',
          `atributo desconhecido em @${node.name}: ${key}= (conhecidos: ${this.env.registry.knownAttributes(on).join(', ')})`,
          t.at,
        );
    }
    return ext;
  }

  private runExtAttrs(on: string, ext: { key: string; tok: ArgToken }[], node: DirectiveNode, target?: string): void {
    for (const { key, tok } of ext)
      this.env.registry.attribute(on, key)?.compile(this.context(tok.at, target), tok.value, node);
  }

  /** `anim=`: o papel (`chegada` nas diretivas que PÕEM o objeto, `saida` no `@sai`) decide o deslocamento (ROTEIRO.md §9.4). */
  private animArg(node: DirectiveNode, identity: string, role: AnimRole): void {
    const tok = namedArgs(node.args).get('anim');
    if (!tok) return;
    const prims = this.env.stage.anims[tok.value] ?? DEFAULT_ANIMS[tok.value];
    if (!prims) {
      this.error(
        'roteiro.anim',
        `animação desconhecida "${tok.value}" (conhecidas: ${Object.keys(this.env.stage.anims).join(', ')})`,
        tok.at,
      );
      return;
    }
    const inten = namedArgs(node.args).get('intensidade');
    const intensity = inten ? INTENSITIES[inten.value] : undefined;
    this.st.pend.effects.push({ identity, primitives: prims, role, ...(intensity ? { intensity } : {}), at: tok.at });
  }

  private intensityArg(node: DirectiveNode): void {
    const tok = namedArgs(node.args).get('intensidade');
    if (!tok) return;
    if (!INTENSITIES[tok.value])
      this.error(
        'roteiro.intensidade',
        `intensidade desconhecida "${tok.value}" (conhecidas: ${Object.keys(INTENSITIES).join(', ')})`,
        tok.at,
      );
    else if (!this.env.features.intensity)
      this.warn('roteiro.f8', 'intensidade= ainda sem efeito: o formato não tem Effect.intensity (S0 marco 1)', tok.at);
  }

  private num(tok: ArgToken | undefined, what: string, min = -Infinity, max = Infinity): number | undefined {
    if (!tok) return undefined;
    const v = Number(tok.value.replace(',', '.').replace(/%$/, ''));
    if (!Number.isFinite(v) || v < min || v > max) {
      this.error('roteiro.numero', `${what}: número inválido "${tok.value}"`, tok.at);
      return undefined;
    }
    return v;
  }

  private layerArg(node: DirectiveNode, role: keyof NormalizedStage['roleLayer']): string {
    const tok = namedArgs(node.args).get('camada');
    if (!tok) return this.env.stage.roleLayer[role];
    if (!this.env.stage.layers.includes(tok.value)) {
      this.error(
        'roteiro.camada',
        `camada desconhecida "${tok.value}" (conhecidas: ${this.env.stage.layers.join(', ')})`,
        tok.at,
      );
      return this.env.stage.roleLayer[role];
    }
    return tok.value;
  }

  /**
   * PE17/PE19 (v0.4): cada identidade é UM objeto no trecho e o slide-base guarda o estado dela no 1º SLIDE do trecho
   * que a mostra (build.ts segItems — §6), então a condição (`se …` → `visibleWhen`) e a camada valem no trecho
   * INTEIRO a partir daí. A "1ª declaração" é registrada quando a identidade aparece num slide (`recordShown`), não na
   * diretiva nem no item herdado do `@continua`: antes disso, redeclarar troca o item de verdade (como na v0.3).
   * Depois de mostrada: outra condição = erro `roteiro.instancia` (sairia calada com a da 1ª; use outro `como=`);
   * `camada=` diferente = aviso `roteiro.camada` (ignorado). Antes de mostrada, duas DIRETIVAS da mesma instância com
   * condições diferentes também são erro (o slide só teria a última; a v0.3 resolvia calada).
   */
  private readonly declared = new Map<string, { layer: string; cond: string }>();
  /** Condição das diretivas de cada identidade ainda não mostrada (zera a cada slide). */
  private pendingDecl = new Map<string, string>();

  private recordShown(segment: number, stage: ReadonlyMap<string, StageItem>): void {
    for (const [identity, it] of stage) {
      const key = `${segment}|${identity}`;
      if (!this.declared.has(key)) this.declared.set(key, { layer: it.layer, cond: it.cond?.source.trim() ?? '' });
    }
    this.pendingDecl = new Map();
  }

  private checkRedeclaration(node: DirectiveNode, item: StageItem, what: string): void {
    const key = `${this.st.segment}|${item.identity}`;
    const cond = item.cond?.source.trim() ?? '';
    const shown = this.declared.get(key);
    const pending = this.st.items.has(item.identity) ? this.pendingDecl.get(key) : undefined;
    this.pendingDecl.set(key, cond);
    const firstCond = shown ? shown.cond : pending;
    if (firstCond !== undefined && cond !== firstCond)
      this.error(
        'roteiro.instancia',
        `${what} já foi declarad${item.kind === 'character' ? 'o' : 'a'} neste trecho ${firstCond ? `com "se ${firstCond}"` : 'sem condição'}: a condição de uma instância vale no trecho inteiro (um objeto só) — ${cond ? `"se ${cond}"` : 'a falta dela'} numa redeclaração seria ignorada; use outro como= para cada variante`,
        node.cond?.at ?? node.at,
      );
    if (!shown) return;
    const layerTok = namedArgs(node.args).get('camada');
    if (layerTok && item.layer !== shown.layer)
      this.warn(
        'roteiro.camada',
        `camada=${item.layer} em ${what}: a camada vale no trecho inteiro e fica "${shown.layer}", a da 1ª declaração — declare-a na 1ª entrada (ou num rótulo palco=limpo)`,
        layerTok.at,
      );
  }

  /** Põe uma instância (`@fx`, `@objeto`) no palco; o nome (`como=`, senão o alias) deve ser único no palco. */
  private placeInstance(item: StageItem): void {
    const same = this.findInstance(item.name);
    if (same)
      this.warn(
        'roteiro.instancia',
        same.identity === item.identity
          ? `a instância "${item.name}" já está no palco: foi substituída (use como= para ter duas)`
          : `já há "${item.name}" no palco (outro tipo): use outro como= — o @sai pega o primeiro`,
        item.at,
      );
    this.st.items.set(item.identity, item);
  }

  private findInstance(name: string): StageItem | undefined {
    for (const prefix of ['pers:', 'img:', 'fx:', 'texto:', 'botao:', 'tela:'])
      if (this.st.items.has(`${prefix}${name}`)) return this.st.items.get(`${prefix}${name}`);
    return undefined;
  }

  // -------------------------------------------------------------------------------------------
  // diretivas
  // -------------------------------------------------------------------------------------------
  directive(node: DirectiveNode): void {
    const n = node.name;
    this.currentAt = node.at;
    if (HEADER_ONLY.has(n) && this.seenFirstSlide)
      this.warn('roteiro.cabecalho', `@${n} vale só no cabeçalho (antes da 1ª caixa)`, node.at);
    switch (n) {
      case 'meta':
        return this.meta_(node);
      case 'modo': {
        const m = positionalArgs(node.args)[0]?.value;
        if (!m) this.error('roteiro.modo', '@modo sem valor', node.at);
        else this.st.mode = m;
        return;
      }
      case 'estado':
        return this.estado(node);
      case 'continua':
        return;
      case 'depois': {
        const c = positionalArgs(node.args)[0]?.value;
        if (!c) this.error('roteiro.depois', '@depois sem cena', node.at);
        else this.depois = c;
        return;
      }
      case 'ponto': {
        const t = positionalArgs(node.args)[0]?.value;
        if (!t) this.error('roteiro.ponto', '@ponto sem nome', node.at);
        else if (this.ponto === undefined) this.ponto = t;
        else this.info('roteiro.ponto', 'só o 1º @ponto da cena vira o nome do lugar no save (um por seção)', node.at);
        return;
      }
      case 'fundo':
        return this.fundo(node);
      case 'tela':
        return this.tela(node);
      case 'entra':
        return this.entra(node);
      case 'expr':
        return this.expr(node);
      case 'sai':
        return this.sai(node);
      case 'fx':
        return this.fx(node);
      case 'objeto':
        return this.objeto(node);
      case 'botao':
        return this.botao(node);
      case 'tremor':
        return this.tremor(node);
      case 'musica':
        return this.musica(node);
      case 'som':
        return this.som(node);
      case 'ambiente':
        this.warn('roteiro.ambiente', '@ambiente é reservada (o canal ambiente é da F9): sem efeito', node.at);
        return;
      case 'layout':
        return this.layout(node);
      case 'limpa':
        this.st.pend.clear = true;
        return;
      case 'nome':
        return this.nome(node);
      case 'var':
        return this.var_(node);
      case 'flag':
        return this.flag(node);
      case 'item':
        return this.item(node);
      case 'desbloqueia':
        return this.desbloqueia(node);
      case 'parada':
        this.st.pend.autoStop = true;
        if (!this.env.features.autoStop)
          this.warn('roteiro.f8', '@parada ainda sem efeito: o formato não tem Slide.autoStop (S0 marco 1)', node.at);
        return;
      case 'segura': {
        const ms = this.num(positionalArgs(node.args)[0], '@segura', 0);
        if (ms === undefined) {
          if (!positionalArgs(node.args)[0]) this.error('roteiro.segura', '@segura sem duração (ms)', node.at);
          return;
        }
        this.st.pend.autoHoldMs = ms;
        if (!this.env.features.autoHoldMs)
          this.warn('roteiro.f8', '@segura ainda sem efeito: o formato não tem Slide.autoHoldMs (S0 marco 1)', node.at);
        return;
      }
      case 'espera': {
        const tok = positionalArgs(node.args)[0];
        const ms = this.num(tok, '@espera', 1);
        if (!tok) this.error('roteiro.espera', '@espera sem duração (ms)', node.at);
        this.emitStep('espera', node.at, ms ?? 1000);
        return;
      }
      case 'clique': {
        const idx = this.emitStep('clique', node.at);
        // PE26 (v0.6): `@clique botoes` = o passo só sai pelos botões (sem "tocar em qualquer lugar"); a chave do
        // passo é a mesma do `@clique` (os IDs não mudam ao acrescentar o argumento)
        const arg = positionalArgs(node.args)[0];
        if (arg && !arg.quoted && arg.value === 'botoes') (this.slides[idx] as SlideSpec).buttonsOnly = true;
        else if (arg)
          this.warn(
            'roteiro.clique',
            arg.quoted && arg.value === 'botoes'
              ? '@clique: botoes vai SEM aspas (@clique botoes) — o passo segue como @clique'
              : `@clique: argumento desconhecido "${arg.value}" (conhecido: botoes)`,
            arg.at,
          );
        return;
      }
      default: {
        const def = this.env.registry.directives.get(n);
        if (!def) {
          this.error(
            'roteiro.diretiva',
            `diretiva desconhecida @${n} (conhecidas: ${this.env.registry.knownDirectives().join(', ')})`,
            node.at,
          );
          return;
        }
        const parsed = def.parse(node.rest, node.restAt);
        def.compile(this.context(node.at), parsed);
      }
    }
  }

  private meta_(node: DirectiveNode): void {
    for (const t of node.args) {
      if (t.kind !== 'named') {
        this.error('roteiro.meta', `@meta espera chave=valor (veio "${t.value}")`, t.at);
        continue;
      }
      const key = t.key as string;
      if (!this.seenFirstSlide) this.meta[key] = t.value;
      if (key === 'origem' || key === 'escolha') this.st.meta[key] = t.value;
      else if (this.seenFirstSlide) this.meta[`${key}@${t.at.line}`] = t.value;
    }
  }

  private estado(node: DirectiveNode): void {
    for (const t of node.args) {
      if (t.kind !== 'named') {
        this.error('roteiro.estado', `@estado espera var=valor (veio "${t.value}")`, t.at);
        continue;
      }
      const key = t.key as string;
      this.st.state[key] = t.value;
      const v = this.env.variables.get(varName(key));
      if (v) {
        const value = t.value;
        const literal =
          (v.type === 'number' && /^-?\d+(\.\d+)?$/.test(value)) ||
          (v.type === 'boolean' && /^(true|false)$/.test(value))
            ? value
            : JSON.stringify(value);
        this.act(node.at, () => [{ do: 'setVar', name: varName(key), op: 'set', value: literal }]);
      }
    }
  }

  private fundo(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'fundo');
    const tr = this.transitionArg(node);
    const msTok = this.transitionMsToken(node);
    const pos = positionalArgs(node.args).filter((t) => t !== msTok);
    const cor = namedArgs(node.args).get('cor');
    if (cor) {
      if (!/^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/.test(cor.value))
        this.error('roteiro.fundo', `cor inválida "${cor.value}" (#RRGGBB)`, cor.at);
      else this.st.bg = { kind: 'color', color: cor.value.toUpperCase() };
    } else {
      const alias = pos[0]?.value;
      if (!alias) {
        this.error('roteiro.fundo', '@fundo sem imagem (ou cor=#RRGGBB)', node.at);
        return;
      }
      const img = this.env.catalog.get(alias);
      if (!img) this.error('roteiro.catalogo', `alias fora do catálogo: ${alias}`, pos[0]?.at);
      else this.st.bg = { kind: 'image', alias };
    }
    for (const t of pos.slice(cor ? 0 : 1))
      this.error('roteiro.argumento', `argumento solto em @fundo: "${t.value}"`, t.at);
    if (tr) this.setTransition(tr, node.at);
    this.touch(true, `fundo:${this.st.bg?.kind === 'image' ? this.st.bg.alias : 'cor'}`);
    this.runExtAttrs('fundo', ext, node);
  }

  private tela(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'tela');
    const tr = this.transitionArg(node);
    const msTok = this.transitionMsToken(node);
    const pos = positionalArgs(node.args).filter((t) => t !== msTok);
    const alias = pos[0]?.value;
    if (!alias) {
      this.error('roteiro.tela', '@tela sem imagem (ou "@tela fim")', node.at);
      return;
    }
    for (const id of [...this.st.items.keys()]) if (id.startsWith('tela:')) this.st.items.delete(id);
    if (alias === 'fim') {
      if (tr) this.setTransition(tr, node.at);
      this.touch(false, 'tela:fim');
      this.runExtAttrs('tela', ext, node);
      return;
    }
    const img = this.env.catalog.get(alias);
    if (!img) {
      this.error('roteiro.catalogo', `alias fora do catálogo: ${alias}`, pos[0]?.at);
      return;
    }
    const identity = `tela:${alias}`;
    const W = this.env.stage.w;
    const H = this.env.stage.h;
    this.st.items.set(identity, {
      identity,
      kind: 'fullscreen',
      layer: this.env.stage.roleLayer.tela,
      name: `Tela ${alias}`,
      alias,
      box: { x: 0, y: 0, w: W, h: H },
      at: node.at,
    });
    if (tr) this.setTransition(tr, node.at);
    this.touch(true, `tela:${alias}`);
    const pattern = this.env.config.seen['tela'];
    if (pattern) {
      const flag = pattern.replace('{alias}', alias).replace('{id}', alias);
      this.act(node.at, () => [{ do: 'setFlag', name: flag, value: 'true' }]);
    }
    this.runExtAttrs('tela', ext, node, identity);
  }

  private entra(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'entra');
    const pos = positionalArgs(node.args);
    const code = pos[0]?.value;
    if (!code || !/^[A-Z][A-Z0-9_]*$/.test(code)) {
      this.error(
        'roteiro.entra',
        '@entra espera o código do personagem (ex.: @entra ANA expr=sorriso em=esquerda)',
        node.at,
      );
      return;
    }
    let espelhar = false;
    for (const t of pos.slice(1)) {
      if (t.value === 'espelhar') espelhar = true;
      else this.error('roteiro.argumento', `argumento solto em @entra: "${t.value}" (conhecido: espelhar)`, t.at);
    }
    const c = this.env.cast.character(code);
    if (!c) {
      this.error('roteiro.elenco', `personagem desconhecido: ${code}`, node.at);
      return;
    }
    const named = namedArgs(node.args);
    const identity = this.charIdentity(code);
    const current = this.st.items.get(identity);
    let sp: { alias: string; key: string; arc?: string } | null = null;
    const exprTok = named.get('expr');
    if (exprTok) {
      sp = this.env.cast.sprite(code, exprTok.value, this.st.arcs.get(code));
      if (!sp)
        this.error(
          'roteiro.expressao',
          `expressão "${exprTok.value}" de ${code} não está no elenco/catálogo`,
          exprTok.at,
        );
    } else if (current?.alias && current.spriteKey !== undefined)
      sp = { alias: current.alias, key: current.spriteKey, ...(current.arc ? { arc: current.arc } : {}) };
    else {
      const keys = Object.keys(c.sprites);
      if (keys.length === 1) sp = { alias: c.sprites[keys[0] as string] as string, key: keys[0] as string };
      else this.error('roteiro.entra', `a 1ª entrada de ${code} precisa de expr=`, node.at);
    }
    if (!sp) return;
    if (sp.arc) this.st.arcs.set(code, sp.arc);
    const slotTok = named.get('em');
    const slotName = slotTok?.value ?? current?.slot;
    if (!slotName) {
      this.error(
        'roteiro.entra',
        `@entra ${code} sem vaga (em=${Object.keys(this.env.stage.slots).join('|')})`,
        node.at,
      );
      return;
    }
    const slot = this.env.stage.slots[slotName];
    if (!slot) {
      this.error(
        'roteiro.vaga',
        `vaga desconhecida "${slotName}" (conhecidas: ${Object.keys(this.env.stage.slots).join(', ')})`,
        slotTok?.at ?? node.at,
      );
      return;
    }
    const img = this.env.catalog.get(sp.alias);
    if (!img) {
      this.error('roteiro.catalogo', `alias fora do catálogo: ${sp.alias}`, exprTok?.at ?? node.at);
      return;
    }
    for (const other of this.st.items.values())
      if (other.kind === 'character' && other.identity !== identity && other.slot === slotName)
        this.warn(
          'roteiro.vaga',
          `a vaga "${slotName}" já tem ${other.code ?? other.name}: os dois ficam um sobre o outro`,
          slotTok?.at ?? node.at,
        );
    const flip = espelhar || slot.espelhar === true;
    const charItem: StageItem = {
      identity,
      kind: 'character',
      layer: this.layerArg(node, 'personagens'),
      name: c.name,
      alias: sp.alias,
      code,
      spriteKey: sp.key,
      ...(sp.arc ? { arc: sp.arc } : {}),
      slot: slotName,
      box: placeCharacter(img, this.statureSlot(slot, code)),
      ...(flip ? { flipH: true } : {}),
      at: node.at,
    };
    this.checkRedeclaration(node, charItem, `@entra ${code}`);
    this.st.items.set(identity, charItem);
    this.touch(true, `entra:${code}`);
    this.animArg(node, identity, 'chegada');
    this.runExtAttrs('entra', ext, node, identity);
  }

  private expr(node: DirectiveNode): void {
    const pos = positionalArgs(node.args);
    const code = pos[0]?.value;
    const e = pos[1]?.value;
    if (!code || !e) {
      this.error('roteiro.expr', '@expr espera COD e a expressão (ex.: @expr ANA triste)', node.at);
      return;
    }
    for (const t of node.args)
      if (t.kind === 'named')
        this.error('roteiro.atributo', `@expr não tem atributos (veio ${t.key as string}=)`, t.at);
    const item = this.st.items.get(this.charIdentity(code));
    if (!item) {
      this.error('roteiro.expr', `@expr ${code}: o personagem não está no palco`, node.at);
      return;
    }
    const sp = this.env.cast.sprite(code, e, this.st.arcs.get(code));
    if (!sp) {
      this.error('roteiro.expressao', `expressão "${e}" de ${code} não está no elenco/catálogo`, pos[1]?.at);
      return;
    }
    if (sp.arc) this.st.arcs.set(code, sp.arc);
    this.setCharacterSprite(item, sp, node.at);
  }

  private sai(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'sai');
    const pos = positionalArgs(node.args);
    const name = pos[0]?.value;
    if (!name) {
      this.error('roteiro.sai', '@sai sem personagem ou instância', node.at);
      return;
    }
    const item = /^[A-Z][A-Z0-9_]*$/.test(name)
      ? (this.st.items.get(this.charIdentity(name)) ?? this.findInstance(name))
      : this.findInstance(name);
    if (!item) {
      this.error('roteiro.sai', `@sai ${name}: não está no palco`, pos[0]?.at);
      return;
    }
    this.st.items.delete(item.identity);
    const animTok = namedArgs(node.args).get('anim');
    if (animTok) {
      this.st.pend.exiting.push(item);
      this.animArg(node, item.identity, 'saida');
      this.touch(true, `sai:${name}`);
    } else this.touch(false, `sai:${name}`);
    this.runExtAttrs('sai', ext, node, item.identity);
  }

  private imageItem(
    node: DirectiveNode,
    alias: string,
    aliasAt: SourceLocation,
    role: 'efeitos' | 'insertos',
    prefix: 'fx' | 'img',
  ): StageItem | undefined {
    const named = namedArgs(node.args);
    const img = this.env.catalog.get(alias);
    if (!img) {
      this.error('roteiro.catalogo', `alias fora do catálogo: ${alias}`, aliasAt);
      return undefined;
    }
    const emTok = named.get('em');
    const em = emTok ? parsePercentBox(emTok.value) : undefined;
    if (emTok && !em) this.error('roteiro.posicao', `em= inválido "${emTok.value}" (x%,y% ou x%,y%,l%,a%)`, emTok.at);
    if (!emTok) this.error('roteiro.posicao', `@${node.name} sem posição (em=x%,y%)`, node.at);
    const scale = this.num(named.get('escala'), 'escala', 0.001);
    const larg = this.num(named.get('larg'), 'larg', 0);
    const alt = this.num(named.get('alt'), 'alt', 0);
    const placed = placeImage(img, {
      stageW: this.env.stage.w,
      stageH: this.env.stage.h,
      ...(em ? { em } : {}),
      ...(scale !== undefined ? { scale } : {}),
      ...(larg !== undefined ? { width: larg / 100 } : {}),
      ...(alt !== undefined ? { height: alt / 100 } : {}),
    });
    if (placed.distortion !== undefined)
      this.warn(
        'roteiro.proporcao',
        `${alias}: a caixa deforma a imagem em ${(placed.distortion * 100).toFixed(1)} % (use só larg= ou alt=)`,
        emTok?.at ?? node.at,
      );
    const como = named.get('como')?.value ?? alias;
    const rot = this.num(named.get('rot'), 'rot');
    const alpha = this.num(named.get('opacidade'), 'opacidade', 0, 1);
    const de = named.get('de')?.value;
    if (de && !this.env.cast.character(de))
      this.error('roteiro.elenco', `de=${de}: personagem desconhecido`, named.get('de')?.at);
    return {
      identity: `${prefix}:${como}`,
      kind: prefix === 'fx' ? 'fx' : 'image',
      layer: this.layerArg(node, role),
      name: como,
      alias,
      box: placed.box,
      ...(rot !== undefined && rot !== 0 ? { rot } : {}),
      ...(alpha !== undefined && alpha < 1 ? { alpha } : {}),
      ...(de ? { owner: de } : {}),
      ...(node.cond ? { cond: node.cond } : {}),
      at: node.at,
    };
  }

  private fx(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'fx');
    const pos = positionalArgs(node.args);
    const alias = pos[0]?.value;
    if (!alias) {
      this.error('roteiro.fx', '@fx sem imagem', node.at);
      return;
    }
    for (const t of pos.slice(1)) this.error('roteiro.argumento', `argumento solto em @fx: "${t.value}"`, t.at);
    const item = this.imageItem(node, alias, pos[0]?.at as SourceLocation, 'efeitos', 'fx');
    if (!item) return;
    this.checkRedeclaration(node, item, `@fx ${item.name}`);
    this.placeInstance(item);
    this.touch(true, `fx:${item.name}`);
    this.intensityArg(node);
    this.animArg(node, item.identity, 'chegada');
    this.runExtAttrs('fx', ext, node, item.identity);
  }

  private objeto(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'objeto');
    const pos = positionalArgs(node.args);
    const tipo = pos[0]?.value;
    if (tipo === 'imagem') {
      const alias = pos[1]?.value;
      if (!alias) {
        this.error('roteiro.objeto', '@objeto imagem sem alias', node.at);
        return;
      }
      for (const t of pos.slice(2)) this.error('roteiro.argumento', `argumento solto em @objeto: "${t.value}"`, t.at);
      const item = this.imageItem(node, alias, pos[1]?.at as SourceLocation, 'insertos', 'img');
      if (!item) return;
      this.checkRedeclaration(node, item, `@objeto imagem ${item.name}`);
      this.placeInstance(item);
      this.touch(true, `objeto:${item.name}`);
      this.animArg(node, item.identity, 'chegada');
      this.runExtAttrs('objeto', ext, node, item.identity);
      return;
    }
    if (tipo === 'texto') {
      const textTok = pos[1];
      if (!textTok?.quoted) {
        this.error('roteiro.objeto', '@objeto texto espera o texto entre aspas', node.at);
        return;
      }
      const named = namedArgs(node.args);
      const emTok = named.get('em');
      const em = emTok ? parsePercentBox(emTok.value) : undefined;
      if (!em || em.w === undefined || em.h === undefined) {
        this.error('roteiro.posicao', '@objeto texto precisa de em=x%,y%,l%,a%', emTok?.at ?? node.at);
        return;
      }
      const como = named.get('como')?.value ?? keyText(textTok.value).slice(0, 24);
      const estilo = named.get('estilo')?.value;
      if (estilo && !this.env.stage.styles[estilo] && !BUILTIN_STYLES.includes(estilo))
        this.warn('roteiro.estilo', `estilo desconhecido "${estilo}": vale o padrão`, named.get('estilo')?.at);
      const identity = `texto:${como}`;
      const textItem: StageItem = {
        identity,
        kind: 'text',
        layer: this.layerArg(node, 'insertos'),
        name: como,
        text: textTok.value,
        ...(estilo ? { style: estilo } : {}),
        box: boxFromFractions(em as { x: number; y: number; w: number; h: number }, this.env.stage.w, this.env.stage.h),
        ...(node.cond ? { cond: node.cond } : {}),
        at: node.at,
      };
      this.checkRedeclaration(node, textItem, `@objeto texto ${como}`);
      this.st.items.set(identity, textItem);
      this.touch(true, `texto:${como}`);
      this.animArg(node, identity, 'chegada');
      this.runExtAttrs('objeto', ext, node, identity);
      return;
    }
    this.error('roteiro.objeto', '@objeto espera "imagem <alias>" ou "texto \\"…\\""', node.at);
  }

  private botao(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'botao');
    const pos = positionalArgs(node.args);
    const label = pos[0];
    if (!label?.quoted) {
      this.error('roteiro.botao', '@botao espera o rótulo entre aspas', node.at);
      return;
    }
    const named = namedArgs(node.args);
    const emTok = named.get('em');
    const em = emTok ? parsePercentBox(emTok.value) : undefined;
    if (!em) {
      this.error('roteiro.posicao', '@botao precisa de em=x%,y% (ou x%,y%,l%,a%)', emTok?.at ?? node.at);
      return;
    }
    const acao = named.get('acao')?.value;
    if (!acao) this.error('roteiro.botao', '@botao sem acao=', node.at);
    const box =
      em.w !== undefined && em.h !== undefined
        ? boxFromFractions(em as { x: number; y: number; w: number; h: number }, this.env.stage.w, this.env.stage.h)
        : boxFromFractions(
            { x: em.x, y: em.y, w: SCREENPLAY_CONFIG.button.w / 960, h: SCREENPLAY_CONFIG.button.h / 540 },
            this.env.stage.w,
            this.env.stage.h,
          );
    const como = named.get('como')?.value ?? keyText(label.value).slice(0, 24);
    const identity = `botao:${como}`;
    const estilo = named.get('estilo')?.value;
    // ROTEIRO v0.7 (PE38): `confirmar=novo_jogo|titulo|capitulos` — a pergunta nativa antes de qualquer ação do clique
    const positionalConfirm = pos.slice(1).some((t) => !t.quoted && t.value === BUTTON_CONFIRM_FLAG);
    const confirmTok = named.get(BUTTON_CONFIRM_ATTR);
    let confirmKind: ReturnType<typeof parseConfirmKind> = null;
    if (confirmTok) {
      confirmKind = parseConfirmKind(confirmTok.value);
      if (!confirmKind) {
        const known = Object.keys(BUTTON_CONFIRM_KINDS);
        const near = suggestKey(confirmTok.value, known);
        this.error(
          'roteiro.botao',
          `confirmar=${confirmTok.value} desconhecido${near ? ` — quis dizer ${near}?` : ''} (use ${known.join(', ')})`,
          confirmTok.at,
        );
      } else if (positionalConfirm)
        this.warn(
          'roteiro.botao',
          `"confirmar" e "confirmar=${confirmTok.value}" juntos: vale o confirmar=${confirmTok.value} (uma pergunta só)`,
          confirmTok.at,
        );
    }
    const buttonItem: StageItem = {
      identity,
      kind: 'button',
      layer: this.env.stage.roleLayer.interface,
      name: como,
      text: label.value,
      ...(estilo ? { style: estilo } : {}),
      ...(acao ? { action: acao } : {}),
      ...(positionalConfirm ? { confirm: true as const } : {}),
      ...(confirmKind ? { confirmKind } : {}),
      box,
      ...(node.cond ? { cond: node.cond } : {}),
      at: node.at,
    };
    this.checkRedeclaration(node, buttonItem, `@botao ${como}`);
    this.st.items.set(identity, buttonItem);
    this.touch(true, `botao:${como}`);
    this.runExtAttrs('botao', ext, node, identity);
  }

  private tremor(node: DirectiveNode): void {
    const pos = positionalArgs(node.args);
    let code: string | undefined;
    let strength = 'medio';
    for (const t of pos) {
      if (SHAKES[t.value]) strength = t.value;
      else if (/^[A-Z][A-Z0-9_]*$/.test(t.value)) code = t.value;
      else
        this.error(
          'roteiro.tremor',
          `@tremor: "${t.value}" (use leve, medio ou forte, e o personagem, se for só ele)`,
          t.at,
        );
    }
    for (const t of node.args)
      if (t.kind === 'named')
        this.error('roteiro.atributo', `@tremor não tem atributos (veio ${t.key as string}=)`, t.at);
    if (!this.env.features.intensity)
      this.info(
        'roteiro.f8',
        '@tremor sai sem Effect.intensity até o S0 marco 1 ("Reduzir tremores" ainda não o pula)',
        node.at,
      );
    if (code) {
      const identity = this.charIdentity(code);
      if (!this.st.items.has(identity)) {
        this.error('roteiro.tremor', `@tremor ${code}: o personagem não está no palco`, node.at);
        return;
      }
      this.st.pend.shakes.push({ identity, strength, at: node.at });
    } else {
      this.st.pend.shakes.push({ identity: null, strength, at: node.at });
      this.hasShake = true;
    }
    this.touch(true, `tremor${code ? `:${code}` : ''}`);
  }

  private musica(node: DirectiveNode): void {
    const v = positionalArgs(node.args)[0]?.value;
    if (!v) {
      this.error('roteiro.musica', '@musica sem faixa (ou "parar")', node.at);
      return;
    }
    if (v === 'parar') {
      this.st.music = null;
      return;
    }
    const img = this.env.catalog.get(v);
    if (!img || img.kind !== 'audio') {
      this.error('roteiro.catalogo', `faixa fora do catálogo (áudio): ${v}`, node.at);
      return;
    }
    this.tracks.add(v);
    this.st.music = { track: v };
  }

  private som(node: DirectiveNode): void {
    const v = positionalArgs(node.args)[0]?.value;
    if (!v) {
      this.error('roteiro.som', '@som sem efeito sonoro', node.at);
      return;
    }
    const img = this.env.catalog.get(v);
    if (!img || img.kind !== 'audio') {
      this.error('roteiro.catalogo', `som fora do catálogo (áudio): ${v}`, node.at);
      return;
    }
    this.act(node.at, (env) => {
      const asset = env.asset(v, node.at);
      return asset ? [{ do: 'sound', asset }] : [];
    });
  }

  private layout(node: DirectiveNode): void {
    const ext = this.checkAttrs(node, 'layout');
    const name = positionalArgs(node.args)[0]?.value;
    if (!name) {
      this.error('roteiro.layout', '@layout sem nome', node.at);
      return;
    }
    if (name === 'padrao') {
      this.st.layout = null;
      delete this.st.anchor;
    } else if (!this.env.layouts.has(name)) {
      this.error(
        'roteiro.layout',
        `layout desconhecido "${name}" (conhecidos: ${[...this.env.layouts].sort().join(', ')})`,
        node.at,
      );
      return;
    } else this.st.layout = name;
    const anc = namedArgs(node.args).get('ancora');
    if (anc) this.st.anchor = anc.value;
    else delete this.st.anchor;
    this.runExtAttrs('layout', ext, node);
  }

  private nome(node: DirectiveNode): void {
    const pos = positionalArgs(node.args);
    const code = pos[0]?.value;
    const v = pos[1];
    if (!code || !v) {
      this.error('roteiro.nome', '@nome espera COD e "Nome" (ou padrao)', node.at);
      return;
    }
    if (v.value === 'padrao' && !v.quoted) this.st.names.delete(code);
    else this.st.names.set(code, v.value);
  }

  // -------------------------------------------------------------------------------------------
  // ações
  // -------------------------------------------------------------------------------------------
  act(at: SourceLocation, make: (env: ActEnv) => Action[]): void {
    this.instrs.push({ op: 'act', make, at });
  }

  /** Declara (se preciso) a variável pela 1ª atribuição com valor literal. */
  private ensureVar(name: string, value: string, at: SourceLocation, local: boolean): void {
    const v = varName(name);
    if (this.env.variables.has(v)) return;
    const literal = literalType(value);
    if (!literal) {
      this.error(
        'roteiro.variavel',
        `variável "${name}" não declarada: declare no roteiro.json (ou atribua um valor literal na 1ª vez)`,
        at,
      );
      return;
    }
    const scope = local ? (this.env.features.sectionScope ? 'section' : 'chapter') : 'series';
    if (local && !this.env.features.sectionScope)
      this.warn('roteiro.f8', '@var local ainda sem escopo de seção (F8.14): vale como variável do capítulo', at);
    const def: VariableDef = {
      name: v,
      type: literal.type,
      initial: literal.empty,
      scope: scope as VariableDef['scope'],
      ...(scope !== 'series' ? { chapter: this.chapter.id } : {}),
      ...(scope === 'section' ? ({ section: this.scene.id.toLowerCase() } as object) : {}),
    } as VariableDef;
    this.env.variables.set(v, def);
    this.env.implicitVars.add(v);
    this.info('roteiro.variavelImplicita', `variável "${v}" (${literal.type}) declarada pela 1ª atribuição`, at);
  }

  private var_(node: DirectiveNode): void {
    let text = node.rest.trim();
    let local = false;
    if (/^local\s/.test(text)) {
      local = true;
      text = text.slice(5).trim();
    }
    const m = /^([A-Za-z_][A-Za-z0-9_.]*)\s*(\+=|-=|=)(?!=)\s*(.+)$/.exec(text);
    if (!m || !SCRIPT_VAR_RE.test(m[1] as string)) {
      this.error('roteiro.var', '@var espera "nome = valor", "nome += valor" ou "nome -= valor"', node.at);
      return;
    }
    const name = m[1] as string;
    const op = m[2] as '=' | '+=' | '-=';
    const value = (m[3] as string).trim();
    this.ensureVar(name, implicitValue(op, value), node.at, local);
    this.assign(name, op, value, node.restAt);
  }

  /** Uma atribuição (de `@var` ou de uma opção) como ação. */
  assign(name: string, op: '=' | '+=' | '-=', value: string, at: SourceLocation): void {
    this.act(at, (env) => assignActions(env, name, op, value, at));
  }

  private flag(node: DirectiveNode): void {
    const m = /^([a-z0-9][a-z0-9_.]*)\s*(?:=\s*(.+))?$/.exec(node.rest.trim());
    if (!m) {
      this.error('roteiro.flag', '@flag espera "nome" ou "nome = valor" (nome em minúsculas, números, _ e .)', node.at);
      return;
    }
    const name = m[1] as string;
    const value = m[2];
    this.act(node.at, (env) => [{ do: 'setFlag', name, value: value ? env.translate(value, node.restAt) : 'true' }]);
  }

  private item(node: DirectiveNode): void {
    const pos = positionalArgs(node.args);
    const verb = pos[0]?.value;
    const what = pos[1]?.value;
    if ((verb !== 'dar' && verb !== 'tirar') || !what) {
      this.error('roteiro.item', '@item espera "dar <item>" ou "tirar <item>"', node.at);
      return;
    }
    const list = varName(this.env.config.inventory);
    if (!this.env.variables.has(list)) {
      this.env.variables.set(list, {
        name: list,
        type: 'list',
        initial: [],
        scope: 'series',
        description: 'inventário (@item)',
      });
      this.env.implicitVars.add(list);
    }
    this.act(node.at, () => [
      verb === 'dar'
        ? { do: 'giveItem', list, item: JSON.stringify(what) }
        : { do: 'removeItem', list, item: JSON.stringify(what) },
    ]);
  }

  private desbloqueia(node: DirectiveNode): void {
    const flags: string[] = [];
    for (const t of node.args) {
      const m = /^([a-z0-9_]+):([A-Za-z0-9_.-]+)$/.exec(t.value);
      if (t.kind === 'named' || !m) {
        this.error('roteiro.desbloqueia', `@desbloqueia espera tipo:id (veio "${t.value}")`, t.at);
        continue;
      }
      const pattern = this.env.config.unlocks[m[1] as string] ?? `${m[1] as string}.{id}`;
      flags.push(pattern.replace('{id}', m[2] as string).replace('{alias}', m[2] as string));
    }
    if (flags.length) this.act(node.at, () => flags.map((name) => ({ do: 'setFlag' as const, name, value: 'true' })));
  }

  // -------------------------------------------------------------------------------------------
  // contexto da extensão
  // -------------------------------------------------------------------------------------------
  context(at: SourceLocation, target?: string): CompileContext {
    const self = this;
    const env = this.env;
    return {
      scene: this.scene.id,
      at,
      ...(target ? { target } : {}),
      stage: {
        get: (identity) => self.st.items.get(identity),
        list: () => [...self.st.items.values()],
        add(item) {
          self.st.items.set(item.identity, item);
          self.touch(true, `ext:${item.identity}`);
        },
        update(identity, patch) {
          const cur = self.st.items.get(identity);
          if (!cur) {
            self.error('roteiro.extensao', `item "${identity}" não está no palco`, at);
            return;
          }
          self.st.items.set(identity, { ...cur, ...patch, identity });
          self.touch(true, `ext:${identity}`);
        },
        remove(identity) {
          if (self.st.items.delete(identity)) self.touch(false, `ext-sai:${identity}`);
        },
        characterIdentity: (code) => self.charIdentity(code),
      },
      resolve: {
        asset: (alias) => env.catalog.get(alias),
        cast: (code) => env.cast.character(code),
        slot: (name) => env.stage.slots[name],
        region(alias, name) {
          const img = env.catalog.get(alias);
          const r = img?.regions[name];
          if (!img || !r) return undefined;
          const placed =
            [...self.st.items.values()].find((i) => i.alias === alias) ??
            (self.st.bg?.kind === 'image' && self.st.bg.alias === alias
              ? { box: { x: 0, y: 0, w: env.stage.w, h: env.stage.h } }
              : undefined);
          if (!placed) return { ...r };
          const sx = placed.box.w / img.w;
          const sy = placed.box.h / img.h;
          return { x: placed.box.x + r.x * sx, y: placed.box.y + r.y * sy, w: r.w * sx, h: r.h * sy };
        },
        anchor: (alias, name) => env.catalog.get(alias)?.anchors[name],
        anim: (name) => env.stage.anims[name],
        style: (name) => env.stage.styles[name],
        stageData: (key) => env.stage.extra[key],
        data: (key) => env.data[key],
        stageSize: { w: env.stage.w, h: env.stage.h },
      },
      addEffect(effect) {
        self.st.pend.effects.push(effect);
        self.touch(true, `efeito:${effect.identity}`);
      },
      setTransition: (t) => self.setTransition(t, at),
      addAction: (a) => self.act(at, () => [a]),
      breakSlide(options) {
        const p = self.st.pend;
        if (p.any || p.transition || p.effects.length || p.shakes.length) self.emitStep('quebra', at);
        if (options?.transition) self.setTransition(options.transition, at);
      },
      hideBoxFor(ms) {
        self.st.pend.hideBoxMs = ms;
      },
      placeMenu(placement) {
        self.menuPlacement = { ...(self.menuPlacement ?? {}), ...placement };
      },
      error: (m, a) => self.error('roteiro.extensao', m, a ?? at),
      warn: (m, a) => self.warn('roteiro.extensao', m, a ?? at),
      info: (m, a) => self.info('roteiro.extensao', m, a ?? at),
    };
  }
}

/** Estilos de texto que o gerador conhece sem `palco*.json`. */
export const BUILTIN_STYLES: readonly string[] = ['documento', 'cartaz', 'giz', 'padrao'];

const shortId = (identity: string): string => identity.replace(/^[a-z]+:/, '');

/**
 * O literal que declara uma variável NÃO declarada na 1ª atribuição: `=` usa o próprio valor; `+=`/`-=` com número
 * declaram um número, com outra coisa, uma lista (o item entra/sai dela).
 */
export function implicitValue(op: '=' | '+=' | '-=', value: string): string {
  if (op === '=') return value;
  return /^-?\d+(\.\d+)?$/.test(value.trim()) ? '0' : '[]';
}

/** Tipo e valor "vazio" de um literal (`3`, `"x"`, `true`, `[]`). */
export function literalType(src: string): { type: VariableType; empty: number | string | boolean | [] } | null {
  const s = src.trim();
  if (/^-?\d+(\.\d+)?$/.test(s)) return { type: 'number', empty: 0 };
  if (/^"([^"\\]|\\.)*"$/.test(s) || /^'([^'\\]|\\.)*'$/.test(s)) return { type: 'string', empty: '' };
  if (s === 'true' || s === 'false') return { type: 'boolean', empty: false };
  if (/^\[.*\]$/.test(s)) return { type: 'list', empty: [] };
  return null;
}

/** `nome op valor` → ações do formato (`setVar`, `giveItem`, `removeItem`) pelo tipo da variável. */
export function assignActions(
  env: ActEnv,
  name: string,
  op: '=' | '+=' | '-=',
  value: string,
  at: SourceLocation,
): Action[] {
  const v = varName(name);
  const def = env.variable(v);
  if (!def) return []; // o erro ("declare no roteiro.json") já saiu na fase 1 (`ensureVar`)
  const expr = env.translate(value, at);
  if (op === '=') return [{ do: 'setVar', name: v, op: 'set', value: expr }];
  if (def.type === 'number') return [{ do: 'setVar', name: v, op: 'add', value: op === '+=' ? expr : `-(${expr})` }];
  if (def.type === 'list')
    return [op === '+=' ? { do: 'giveItem', list: v, item: expr } : { do: 'removeItem', list: v, item: expr }];
  env.diag({ severity: 'error', code: 'roteiro.variavel', message: `"${op}" não vale para ${def.type} (só "=")`, at });
  return [];
}
