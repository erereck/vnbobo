/**
 * Comandos da LÓGICA SEM CÓDIGO da F6 (dono: L06 — docs/PLANO_F6.md L06; F6_DESENHO §D2.1–§D2.4, §D5.3, §D5.4):
 *
 * - **Formatar › Lógica** de objetos: Visível quando, Habilitado quando, Trocar imagem conforme… — em VÁRIOS objetos
 *   (inclusive os de "Selecionar Semelhantes em Todos os Slides") numa entrada só (`setObjectConditions`);
 * - do SLIDE: **Mostrar na sequência só quando…** (`showWhen`, com a cópia `Section.conditional` em dia pela
 *   `syncSectionCopiesAt` do esqueleto) e **Só deixar avançar quando…** (`advance.when`) — `setSlideConditions`;
 * - **Avançar após N s para: [Próximo slide | Slide… | Fazer ações…]** — `setAdvanceTarget`: "Próximo slide" grava o
 *   `advance.afterMs` de hoje; "Slide…"/"Fazer ações…" gravam o 1º temporizador sem `repeat` nem `when` (o que o
 *   controle mostra — `advanceTimerOf`; o "Após" das Regras do Slide grava `repeat: false` e nunca é ele); os dois
 *   formatos jogam igual (FORMATO §5.9.1);
 * - **Regras do Slide** (`timers`/`watches` — `setSlideRules`) e **Regras do Capítulo** (`Chapter.watches` —
 *   `setChapterRules`), listas trocadas por inteiro (como as listas de ações do E11);
 * - **Minigame deste slide** (`Slide.module` — `setSlideModule`): módulo, Se vencer/Se perder, outros resultados e
 *   checkpoint, sem o JSON do Objeto.
 *
 * Cada comando valida o que grava ANTES (o vermelho da interface é o mesmo texto): expressões pelo `checkExpr` com o
 * contexto do campo (`trigger` nas regras e nas condições de sequência/avanço — sem `slideTime()` nem `rand()`) e as
 * variáveis declaradas; IDs de regra/temporizador únicos no dono (`LOGIC_ID_RE`). Campos de SLIDE da F6 não são
 * herdados (FORMATO §5.3): o comando lê e grava o slide CRU (`draft.slides[id]`); o pseudo-slide de um layout
 * (Slide Mestre) recusa. Gravar em disco continua com o esqueleto (`F6_ON_DISK`, regra 4).
 *
 * PURO (`src/doc/`): sem DOM. Objetos só pelas operações do slide visto.
 */
import type { Draft } from 'immer';
import {
  LOGIC_ID_RE,
  type Action,
  type ModuleRef,
  type ObjectId,
  type Slide,
  type SlideId,
  type SlideTimer,
  type Watch,
} from '@vnbobo/format';
import { exprProblem } from '../../actions/condition.ts';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { locateSlide, placeOf, type EditorDoc } from '../model.ts';
import { layoutOfSlide, patchObject, requireObject } from '../slide-view.ts';
import { syncSectionCopiesAt } from './slides.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------------------------

/**
 * O temporizador que o controle "Avançar após N s para" mostra: o 1º da lista, SEM a chave `repeat` nem `when`, e só
 * quando o slide não tem `advance.afterMs`. Separação de verdade entre o controle e as Regras do Slide (correção da
 * L06):
 * - o "Após N s" criado nas Regras do Slide grava `repeat: false` EXPLÍCITO (o jogo trata igual à ausência — FORMATO
 *   §5.9.1): ele nunca vira o temporizador do controle, mesmo sendo o 1º da lista (`keepAsRules`);
 * - com `afterMs` E um temporizador ao mesmo tempo (Transições › Após, JSON escrito à mão), o controle mostra o
 *   `afterMs` ("Próximo slide") e o temporizador fica nas Regras do Slide — os dois jogam (o que navegar primeiro
 *   vence) e nenhum some da tela; mudar os segundos do controle nunca apaga o outro.
 */
export function advanceTimerOf(slide: Pick<Slide, 'timers' | 'advance'> | null | undefined): SlideTimer | null {
  if (!slide || slide.advance?.afterMs !== undefined) return null;
  const t = slide.timers?.[0];
  return t && t.repeat === undefined && t.when === undefined ? t : null;
}

/**
 * A lista de temporizadores das REGRAS de um slide que fica sem o temporizador do controle: se o 1º seria lido como o
 * do "Avançar após" (sem `repeat` nem `when`), ganha `repeat: false` (mesmo jogo, continua regra — não "pula" para o
 * controle de cima nem some da lista).
 */
export function keepAsRules(list: readonly SlideTimer[]): SlideTimer[] {
  const [first, ...rest] = list;
  if (!first || first.repeat !== undefined || first.when !== undefined) return [...list];
  return [{ ...first, repeat: false }, ...rest];
}

// ---------------------------------------------------------------------------------------------
// Validação
// ---------------------------------------------------------------------------------------------

/** Recusa a expressão (texto do problema na mensagem). */
function checkCondition(draft: DraftDoc, text: string, what: string, context: 'game' | 'trigger'): void {
  const problem = exprProblem(text, baseDoc(draft).project.variables, context);
  if (problem) throw new CommandError(`${what}: ${problem}`);
}

/** Slide CRU do rascunho (campos de slide da F6 não são herdados); o Slide Mestre recusa. */
function rawDraft(draft: DraftDoc, id: SlideId): Draft<Slide> {
  if (layoutOfSlide(id) !== null) throw new CommandError('No Slide Mestre não há regras de slide: escolha um slide.');
  requireLoaded(draft, id);
  return draft.slides[id] as Draft<Slide>;
}

/** ID novo de regra/temporizador, curto e único no dono (`LOGIC_ID_RE`). */
export function newLogicId(prefix: 't' | 'w', taken: ReadonlySet<string>, newUlid: () => string): string {
  for (let i = 0; i < 100; i++) {
    const id = `${prefix}${newUlid().slice(-8).toLowerCase()}`;
    if (!taken.has(id)) return id;
  }
  let n = taken.size + 1;
  while (taken.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

/** A lista com ID nos itens novos (`id: ''`), únicos entre si e com `taken` (que ganha os novos). */
function withIds<T extends { id: string }>(
  list: readonly T[],
  prefix: 't' | 'w',
  taken: Set<string>,
  newUlid: () => string,
): T[] {
  return list.map((x) => {
    if (x.id) return x;
    const id = newLogicId(prefix, taken, newUlid);
    taken.add(id);
    return { ...x, id };
  });
}

/** Confere uma lista de ações gravável (objetos, para o formato: listas não vazias são checadas pelo validador). */
function checkActions(list: readonly Action[] | undefined, what: string): void {
  if (!Array.isArray(list)) throw new CommandError(`${what}: lista de ações inválida.`);
}

/** Confere temporizadores e regras de um dono (IDs únicos — temporizadores E regras juntos no slide). */
function checkRules(
  draft: DraftDoc,
  timers: readonly SlideTimer[],
  watches: readonly Watch[],
  owner: 'slide' | 'capítulo',
): void {
  const ids = new Set<string>();
  const vars = new Set(baseDoc(draft).project.variables.map((v) => v.name));
  for (const t of timers) {
    if (!LOGIC_ID_RE.test(t.id)) throw new CommandError(`Temporizador com ID inválido (${t.id}).`);
    if (ids.has(t.id)) throw new CommandError(`ID repetido no ${owner}: ${t.id}.`);
    ids.add(t.id);
    if (!(Number.isFinite(t.afterMs) && t.afterMs > 0)) throw new CommandError('O tempo precisa ser maior que zero.');
    if (t.when !== undefined) checkCondition(draft, t.when, 'Condição do temporizador', 'game');
    checkActions(t.actions, 'Temporizador');
  }
  for (const w of watches) {
    if (!LOGIC_ID_RE.test(w.id)) throw new CommandError(`Regra com ID inválido (${w.id}).`);
    if (ids.has(w.id)) throw new CommandError(`ID repetido no ${owner}: ${w.id}.`);
    ids.add(w.id);
    if (!w.vars?.length && w.when === undefined)
      throw new CommandError('A regra precisa de uma condição ("Quando…") ou de variáveis ("Quando … mudarem").');
    for (const v of w.vars ?? []) if (!vars.has(v)) throw new CommandError(`A variável "${v}" não existe.`);
    if (w.when !== undefined) checkCondition(draft, w.when, 'Condição da regra', 'trigger');
    checkActions(w.actions, 'Regra');
  }
}

/** Grava uma lista opcional do slide (vazia = sai). */
function setList<K extends 'timers' | 'watches'>(s: Draft<Slide>, key: K, list: readonly unknown[] | null): void {
  const cur = s[key] as unknown;
  if (!list || !list.length) {
    if (cur !== undefined) delete s[key];
    return;
  }
  if (deepEqual(cur ?? null, list)) return;
  (s as unknown as Record<string, unknown>)[key] = [...list];
}

// ---------------------------------------------------------------------------------------------
// Formatar › Lógica (objetos)
// ---------------------------------------------------------------------------------------------

export interface ObjectTargets {
  readonly slide: SlideId;
  readonly ids: readonly ObjectId[];
}

export interface SetObjectConditionsArgs {
  /** Os objetos (de um ou vários slides — "Selecionar Semelhantes em Todos os Slides"). */
  targets: readonly ObjectTargets[];
  /** "Visível quando…" (`undefined` = mantém; `null` = sempre visível). */
  visibleWhen?: string | null;
  /** "Habilitado quando…". */
  enabledWhen?: string | null;
  /** "Trocar imagem conforme…" (só imagens). */
  imageExpr?: string | null;
}

/**
 * Formatar › **Lógica**: Visível quando / Habilitado quando / Trocar imagem conforme… em todos os objetos dos alvos —
 * UMA entrada (50 objetos de "Selecionar Semelhantes" = 1 desfazer). A expressão é conferida antes (contexto `game`:
 * `slideTime()` vale; variáveis declaradas). Objeto que não é imagem fica fora do "Trocar imagem conforme…".
 */
export const setObjectConditions = defineCommand<SetObjectConditionsArgs>({
  id: 'logic.setObjectConditions',
  label: (a) =>
    a.imageExpr !== undefined
      ? 'Trocar Imagem Conforme'
      : a.enabledWhen !== undefined
        ? 'Habilitado Quando'
        : 'Visível Quando',
  apply(draft, args, ctx) {
    if (!args.targets.some((t) => t.ids.length)) throw new CommandError('Selecione um objeto.');
    if (args.visibleWhen) checkCondition(draft, args.visibleWhen, 'Visível quando', 'game');
    if (args.enabledWhen) checkCondition(draft, args.enabledWhen, 'Habilitado quando', 'game');
    if (args.imageExpr) checkCondition(draft, args.imageExpr, 'Trocar imagem conforme', 'game');
    let images = 0;
    let skipped = 0;
    for (const t of args.targets) {
      requireLoaded(draft, t.slide);
      for (const id of t.ids) {
        const o = requireObject(draft, t.slide, id);
        const patch: Record<string, string | undefined> = {};
        if (args.visibleWhen !== undefined) patch['visibleWhen'] = args.visibleWhen ?? undefined;
        if (args.enabledWhen !== undefined) patch['enabledWhen'] = args.enabledWhen ?? undefined;
        if (args.imageExpr !== undefined) {
          if (o.kind === 'image') {
            images++;
            patch['imageExpr'] = args.imageExpr ?? undefined;
          } else skipped++;
        }
        const cur = o as unknown as Record<string, unknown>;
        const changed = Object.entries(patch).some(([k, v]) => cur[k] !== v);
        if (changed) patchObject(draft, t.slide, id, patch);
      }
    }
    if (args.imageExpr !== undefined && !images)
      throw new CommandError('"Trocar imagem conforme…" vale só para imagens.');
    if (skipped)
      ctx.warn(
        `${skipped === 1 ? '1 objeto não é imagem' : `${skipped} objetos não são imagens`}: a troca de imagem vale só nas imagens.`,
      );
  },
});

// ---------------------------------------------------------------------------------------------
// Mostrar na sequência só quando… / Só deixar avançar quando…
// ---------------------------------------------------------------------------------------------

export interface SetSlideConditionsArgs {
  slides: readonly SlideId[];
  /** "Mostrar na sequência só quando…" (`null` = sempre). */
  showWhen?: string | null;
  /** "Só deixar avançar quando…" (`advance.when`; `null` = sempre). */
  advanceWhen?: string | null;
}

/**
 * Do slide: **Mostrar na sequência só quando…** (`showWhen` — a navegação SEQUENCIAL pula o slide enquanto for
 * falsa; um link para ele entra mesmo assim) e **Só deixar avançar quando…** (`advance.when`). Contexto `trigger`
 * (sem `slideTime()` nem `rand()` — "use um temporizador"). A cópia da seção (`Section.conditional`) fica em dia no
 * MESMO comando (`syncSectionCopiesAt`).
 */
export const setSlideConditions = defineCommand<SetSlideConditionsArgs>({
  id: 'logic.setSlideConditions',
  label: (a) => (a.advanceWhen !== undefined ? 'Só Deixar Avançar Quando' : 'Mostrar na Sequência Só Quando'),
  apply(draft, args) {
    if (!args.slides.length) throw new CommandError('Escolha um slide.');
    if (args.showWhen) checkCondition(draft, args.showWhen, 'Mostrar na sequência só quando', 'trigger');
    if (args.advanceWhen) checkCondition(draft, args.advanceWhen, 'Só deixar avançar quando', 'trigger');
    const sections = new Set<string>();
    for (const id of args.slides) {
      const s = rawDraft(draft, id);
      if (args.showWhen !== undefined && (s.showWhen ?? null) !== args.showWhen) {
        if (args.showWhen === null) delete s.showWhen;
        else s.showWhen = args.showWhen;
        const place = locateSlide(draft.project as EditorDoc['project'], id);
        if (place) sections.add(`${place.ci}:${place.si}`);
      }
      if (args.advanceWhen !== undefined && (s.advance.when ?? null) !== args.advanceWhen) {
        const advance = { ...(s.advance as Slide['advance']) };
        if (args.advanceWhen === null) delete advance.when;
        else advance.when = args.advanceWhen;
        s.advance = advance as Draft<Slide['advance']>;
      }
    }
    for (const k of sections) {
      const [ci, si] = k.split(':').map(Number) as [number, number];
      syncSectionCopiesAt(draft, ci, si);
    }
  },
});

// ---------------------------------------------------------------------------------------------
// Avançar após N s para: [Próximo slide | Slide… | Fazer ações…]
// ---------------------------------------------------------------------------------------------

export type AdvanceTargetArg =
  | { kind: 'none' }
  | { kind: 'next'; ms: number }
  | { kind: 'slide'; ms: number; slide: SlideId }
  | { kind: 'actions'; ms: number; actions: readonly Action[] };

export interface SetAdvanceTargetArgs {
  slide: SlideId;
  target: AdvanceTargetArg;
}

/**
 * **Avançar após N s para:** — "Próximo slide" = `advance.afterMs` (o "Após" das Transições, como hoje); "Slide…" e
 * "Fazer ações…" = o 1º temporizador sem `repeat` nem `when` (`ID` mantido ao trocar de um para o outro); "sem tempo"
 * = nenhum dos dois. Trocar de um formato para o outro tira o anterior no MESMO comando (os dois jogam igual —
 * FORMATO §5.9.1 —, mas só um aparece no controle). Os temporizadores das Regras do Slide nunca são tocados: com
 * `afterMs` eles já são regras (`advanceTimerOf`), e "sem tempo" mantém o 1º deles como regra (`keepAsRules`).
 */
export const setAdvanceTarget = defineCommand<SetAdvanceTargetArgs>({
  id: 'logic.setAdvanceTarget',
  label: 'Avançar Após',
  apply(draft, args, ctx) {
    const s = rawDraft(draft, args.slide);
    const t = args.target;
    // "Próximo slide" é o `afterMs` de sempre (0 = avança logo — os importados têm); temporizador precisa de > 0
    if (t.kind === 'next' && !(Number.isFinite(t.ms) && t.ms >= 0)) throw new CommandError('Tempo inválido.');
    if ((t.kind === 'slide' || t.kind === 'actions') && !(Number.isFinite(t.ms) && t.ms > 0))
      throw new CommandError('O tempo precisa ser maior que zero.');
    if (t.kind === 'slide' && !placeOf(baseDoc(draft).project, t.slide))
      throw new CommandError('O slide de destino não existe.');
    const adv = advanceTimerOf(s as Slide);
    const others = (s.timers ?? []).filter((x) => x !== adv) as SlideTimer[];
    const advance = { ...(s.advance as Slide['advance']) };
    let timer: SlideTimer | null = null;
    if (t.kind === 'next') advance.afterMs = Math.round(t.ms);
    else delete advance.afterMs;
    if (t.kind === 'slide' || t.kind === 'actions') {
      const taken = new Set([...others.map((x) => x.id), ...(s.watches ?? []).map((w) => w.id)]);
      const id = adv?.id ?? newLogicId('t', taken, ctx.newUlid);
      const actions = t.kind === 'slide' ? [{ do: 'goto', slide: t.slide } as Action] : [...t.actions];
      timer = { id, afterMs: Math.round(t.ms), actions };
      checkRules(draft, [timer, ...others], (s.watches ?? []) as Watch[], 'slide');
    }
    if (!deepEqual(advance, s.advance)) s.advance = advance as Draft<Slide['advance']>;
    // "sem tempo": as regras que sobram continuam regras (o 1º não vira o do controle — `keepAsRules`)
    const timers = timer ? [timer, ...others] : t.kind === 'none' ? keepAsRules(others) : others;
    setList(s, 'timers', timers);
  },
});

// ---------------------------------------------------------------------------------------------
// Regras do Slide / Regras do Capítulo
// ---------------------------------------------------------------------------------------------

export interface SetSlideRulesArgs {
  slide: SlideId;
  /** Lista INTEIRA (`undefined` = mantém; `null`/`[]` = nenhuma). */
  watches?: readonly Watch[] | null;
  timers?: readonly SlideTimer[] | null;
  label?: string;
}

/** **Regras do Slide** (regras e temporizadores, listas inteiras — o "Avançar após… para" é o 1º temporizador). */
export const setSlideRules = defineCommand<SetSlideRulesArgs>({
  id: 'logic.setSlideRules',
  label: (a) => a.label ?? 'Regras do Slide',
  apply(draft, args, ctx) {
    const s = rawDraft(draft, args.slide);
    let timers = (args.timers === undefined ? (s.timers ?? []) : (args.timers ?? [])) as SlideTimer[];
    let watches = (args.watches === undefined ? (s.watches ?? []) : (args.watches ?? [])) as Watch[];
    // regra/temporizador NOVO chega com `id: ''` (a interface não inventa ID): o comando dá um único no slide
    const taken = new Set([...timers, ...watches].map((x) => x.id).filter(Boolean));
    timers = withIds(timers, 't', taken, ctx.newUlid);
    watches = withIds(watches, 'w', taken, ctx.newUlid);
    checkRules(draft, timers, watches, 'slide');
    if (args.timers !== undefined) setList(s, 'timers', timers);
    if (args.watches !== undefined) setList(s, 'watches', watches);
  },
});

export interface SetChapterRulesArgs {
  chapter: string;
  watches: readonly Watch[] | null;
}

/**
 * **Regras do Capítulo** (`Chapter.watches`): valem em todos os slides do capítulo (ex.: "Quando Vida ≤ 0 → Fim de
 * jogo"). O formato não tem temporizador de capítulo — "Após N segundos" é das Regras do Slide.
 */
export const setChapterRules = defineCommand<SetChapterRulesArgs>({
  id: 'logic.setChapterRules',
  label: 'Regras do Capítulo',
  apply(draft, args, ctx) {
    const ch = draft.project.chapters.find((c) => c.id === args.chapter);
    if (!ch) throw new CommandError(`O capítulo ${args.chapter} não existe.`);
    const given = (args.watches ?? []) as Watch[];
    const watches = withIds(given, 'w', new Set(given.map((w) => w.id).filter(Boolean)), ctx.newUlid);
    checkRules(draft, [], watches, 'capítulo');
    for (const w of watches)
      for (const a of w.actions)
        if (a.do === 'goto' && !placeOf(baseDoc(draft).project, a.slide))
          throw new CommandError('O slide de destino da regra não existe.');
    if (!watches.length) {
      if (ch.watches !== undefined) delete ch.watches;
      return;
    }
    if (deepEqual(ch.watches ?? null, watches)) return;
    ch.watches = [...watches] as Draft<Watch>[];
  },
});

// ---------------------------------------------------------------------------------------------
// Minigame deste slide
// ---------------------------------------------------------------------------------------------

export interface SetSlideModuleArgs {
  slide: SlideId;
  /** O minigame do slide inteiro (`null` = nenhum). */
  module: ModuleRef | null;
}

/**
 * **Minigame deste slide** (`Slide.module`): o módulo (um dos `ModuleDecl` do projeto), Se vencer (e ao pular), Se
 * perder, outros resultados e o checkpoint — o `ModuleRef` de hoje, sem o JSON do Objeto.
 */
export const setSlideModule = defineCommand<SetSlideModuleArgs>({
  id: 'logic.setSlideModule',
  label: (a) => (a.module ? 'Minigame deste Slide' : 'Remover Minigame do Slide'),
  apply(draft, args) {
    const s = rawDraft(draft, args.slide);
    const m = args.module;
    if (!m) {
      if (s.module) delete s.module;
      return;
    }
    const project = baseDoc(draft).project;
    if (!(project.modules ?? []).some((d) => d.id === m.module))
      throw new CommandError(`O minigame "${m.module}" não está no projeto.`);
    if (m.checkpoint !== undefined && !placeOf(project, m.checkpoint))
      throw new CommandError('O slide do checkpoint não existe.');
    const next: ModuleRef = { module: m.module };
    if (m.params !== undefined) next.params = m.params;
    if (m.onWin?.length) next.onWin = [...m.onWin];
    if (m.onLose?.length) next.onLose = [...m.onLose];
    if (m.outcomes && Object.keys(m.outcomes).length) next.outcomes = { ...m.outcomes };
    if (m.checkpoint !== undefined) next.checkpoint = m.checkpoint;
    if (deepEqual(s.module ?? null, next)) return;
    s.module = next as Draft<ModuleRef>;
  },
});

// ---------------------------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------------------------

/**
 * Os comandos da lógica rodam no contrato geral desde que o `docProblems` valida com `ENGINE_ACCEPT` (W13 onda 1,
 * Pedido 1 da L06): `showWhen` (com a cópia `Section.conditional`), `advance.when`, o "Avançar após… para", regras e
 * temporizadores do slide e as Regras do Capítulo. `logic.setSlideModule` fica `'skip'`: o projeto sintético do
 * contrato não declara minigame (`Project.modules`), e ligar um que não existe é recusa — coberto com a MESMA checagem
 * (patches, validade com `ENGINE_ACCEPT`, integridade, desfazer) em `test/logic-commands.test.ts`.
 */
export const CONTRACT_SAMPLES: ContractSamples = {
  'logic.setObjectConditions': (f) => [
    { targets: [{ slide: f.slide, ids: [f.shape, f.nestedChild] }], visibleWhen: 'money >= 3' },
    { targets: [{ slide: f.slide, ids: [f.image] }], enabledWhen: 'money > 0' },
  ],
  'logic.setSlideConditions': (f) => [
    { slides: [f.otherSlide], showWhen: 'money >= 3' },
    { slides: [f.slide], advanceWhen: 'money > 0' },
  ],
  'logic.setAdvanceTarget': (f) => [
    { slide: f.slide, target: { kind: 'slide', ms: 2000, slide: f.otherSlide } },
    { slide: f.slide, target: { kind: 'next', ms: 1500 } },
  ],
  'logic.setSlideRules': (f) => [
    {
      slide: f.slide,
      watches: [{ id: '', when: 'money >= 3', actions: [{ do: 'goto', slide: f.otherSlide }] }],
      timers: [
        { id: '', afterMs: 1000, repeat: true, actions: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }] },
      ],
    },
  ],
  'logic.setChapterRules': (f) => [
    { chapter: f.chapter, watches: [{ id: '', when: 'money >= 10', actions: [{ do: 'goto', slide: f.otherSlide }] }] },
  ],
  'logic.setSlideModule': 'skip',
};
