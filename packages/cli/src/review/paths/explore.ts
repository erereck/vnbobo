/**
 * `vnbobo caminhos` — explorar, reproduzir e transcrever um capítulo (F8.13b; F8_DESENHO §4). Dono: F8.13b.
 *
 * 1. **Planejar** (`plan.ts`): menus, opções, destinos, condições — do grafo de fluxo do `@vnbobo/verify`.
 * 2. **Explorar**: caminhos jogados no runtime de verdade (`drive.ts`) até cada opção de cada menu ter sido escolhida
 *    ao menos uma vez. Num menu, o condutor prefere uma opção AINDA NÃO coberta entre as que o jogo mostrou; sem
 *    nenhuma, a que leva (pelo grafo estático) a um menu com opção não coberta; senão a primeira que ainda não escolheu
 *    nesta visita. Um caminho que não cobre nada novo encerra a exploração (o que sobrou é listado como não coberto).
 * 3. **Reproduzir**: cada caminho de `roteiros.json` (a sequência gravada de escolhas) é rodado DE NOVO, do zero, e
 *    tem de chegar ao mesmo fim pela mesma sequência de slides — é a prova de que a transcrição é reproduzível.
 * 4. **Transcrever** (`annotate`): cada caixa com o ramo (a última escolha do caminho) e a condição por que veio; os
 *    ECOS (caixas que chegaram por uma condição que lê variáveis gravadas por escolhas, ou por `chosen`/`here`/
 *    `times`/`visited` de um menu) com a escolha de ORIGEM no caminho; as caixas repetidas por laço; o mais curto e o
 *    mais longo; os menus com opções no mesmo alvo.
 */
import type { ChapterId, Project, SectionFile, Slide, SlideId } from '@vnbobo/format';
import { resolvingSlideSource, type SlideSource } from '@vnbobo/runtime';
import { PATHS_CONFIG } from './config.ts';
import { installDom } from './dom-env.ts';
import { drivePath, type ChoiceRef, type Chooser, type PathEntry, type PathRun, type PathStatus } from './drive.ts';
import { optionKey, planChapter, type ChapterPlan, type NavCondition, type PlannedOption } from './plan.ts';

/** Uma caixa da transcrição, anotada. */
export interface TranscriptEntry extends PathEntry {
  /** O ramo: a última escolha feita no caminho antes desta caixa. */
  branch?: ChoiceRef;
  /** A condição por que o jogo chegou aqui (um ramo de `if`/`when`, ou o `showWhen` do slide). */
  cond?: string;
  /** Eco: a caixa veio por uma condição que lê o que uma escolha gravou. `origin` = a escolha de origem neste caminho. */
  echo?: { cond: string; origin: ChoiceRef | null };
}

export interface PathSummary {
  boxes: number;
  choices: number;
  words: number;
  /** Leitura estimada (ms): palavras/ritmo + custo por caixa + custo por escolha (`PATHS_CONFIG`). */
  readingMs: number;
}

export interface PathReport {
  id: string;
  status: PathStatus;
  end?: PathRun['end'];
  reason?: string;
  errors: string[];
  summary: PathSummary;
  choices: ChoiceRef[];
  /** A entrada gravada do caminho (`InputRecording` do runtime: os cliques nas opções). */
  recording: PathRun['recording'];
  entries: TranscriptEntry[];
  /** Tempo real da exploração deste caminho e da reprodução (ms). */
  ms: number;
  replay: { ok: boolean; ms: number; reason?: string };
}

export interface OptionCoverage {
  menu: SlideId;
  item: string;
  index: number;
  label: string;
  covered: boolean;
  /** Caminhos em que a opção foi escolhida. */
  paths: string[];
  /** Opção com condição própria que nunca apareceu visível em nenhum caminho. */
  neverShown?: boolean;
}

export interface EchoReport {
  slide: SlideId;
  text: string;
  cond: string;
  /** Por caminho: a escolha de origem (`null` = a condição valeu sem nenhuma escolha que a grava neste caminho). */
  occurrences: { path: string; origin: ChoiceRef | null }[];
}

export interface PathsReport {
  chapter: ChapterId;
  menus: {
    slide: SlideId;
    kind: 'choices' | 'clique';
    question: string;
    options: { item: string; label: string; targets: string[] }[];
    sameTarget: { items: string[]; labels: string[]; targets: string[] }[];
  }[];
  coverage: { total: number; covered: number; percent: number; options: OptionCoverage[] };
  paths: PathReport[];
  echoes: EchoReport[];
  shortest?: { path: string } & PathSummary;
  longest?: { path: string } & PathSummary;
  /** Tempos (ms reais): planejar, explorar, reproduzir, total. */
  timings: { plan: number; explore: number; replay: number; total: number };
}

export interface RecordedPath {
  path: string;
  choices: { menu: SlideId; item: string; label: string }[];
  /** A gravação de entrada do runtime (opcional na leitura; a reprodução segue `choices`). */
  recording?: PathRun['recording'];
}

export interface ExploreOptions {
  /** Tabelas do projeto (`data/<id>.json`), para `table()`. */
  tables?: Readonly<Record<string, unknown>>;
  /** Caminhos já gravados a reproduzir (sem explorar): `roteiros.json` de uma execução anterior. */
  recorded?: readonly RecordedPath[];
}

const countWordsIn = (s: string): number => s.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function summarize(entries: readonly PathEntry[], choices: number): PathSummary {
  let boxes = 0;
  let words = 0;
  for (const e of entries)
    if (e.kind !== 'passo' && e.text) {
      boxes++;
      words += countWordsIn(e.text);
    }
  const readingMs = Math.round(
    (words / PATHS_CONFIG.readingWordsPerMinute) * 60_000 +
      boxes * PATHS_CONFIG.boxOverheadMs +
      choices * PATHS_CONFIG.choiceMs,
  );
  return { boxes, choices, words, readingMs };
}

/** A condição de `from` que leva a `to` (a 1ª; `showWhen` do destino vem à parte). */
function conditionTo(plan: ChapterPlan, from: SlideId, to: SlideId): NavCondition | undefined {
  return plan.conditions.get(from)?.find((c) => c.to === to);
}

/** A condição é um eco (lê o que uma escolha gravou, ou cita um menu/ramo de escolha)? */
function isEcho(plan: ChapterPlan, c: NavCondition): boolean {
  if (c.reads.some((v) => plan.choiceWrites.has(v))) return true;
  return c.slideArgs.some((s) => plan.menus.has(s) || optionTargetsSlide(plan, s));
}

function optionTargetsSlide(plan: ChapterPlan, slide: string): boolean {
  for (const m of plan.menus.values()) if (m.options.some((o) => o.targets.includes(slide))) return true;
  return false;
}

/** A escolha de ORIGEM de um eco no caminho: a última (antes da caixa) que grava, ou leva a, o que a condição lê. */
function echoOrigin(plan: ChapterPlan, c: NavCondition, before: readonly ChoiceRef[]): ChoiceRef | null {
  for (let i = before.length - 1; i >= 0; i--) {
    const ch = before[i] as ChoiceRef;
    const op = plan.menus.get(ch.menu)?.options[ch.index];
    if (!op) continue;
    if (c.reads.some((v) => op.writes.includes(v))) return ch;
    if (c.slideArgs.includes(ch.menu) || c.slideArgs.some((s) => op.targets.includes(s))) return ch;
  }
  return null;
}

/**
 * Pós-dominador imediato de cada slide no grafo estático (`succs`): o 1º slide por onde TODO caminho a partir dele
 * passa — a junção de um `@se`/`@escolha`, a saída de um laço. Cooper–Harvey–Kennedy sobre o grafo invertido, com
 * uma saída virtual ligada aos slides sem sucessor. Slide que não alcança nenhuma saída não tem pós-dominador.
 */
export function postDominators(plan: ChapterPlan): Map<SlideId, SlideId> {
  const EXIT = '#saida';
  const nodes = new Set<string>(plan.slides);
  for (const [a, bs] of plan.succs) {
    nodes.add(a);
    for (const b of bs) nodes.add(b);
  }
  // um ramo sem destino estático (fim do show, navegação dinâmica) também sai do grafo
  const outs = (n: string): string[] => {
    const s = [...(plan.succs.get(n) ?? [])];
    if (!s.length || plan.conditions.get(n)?.some((c) => c.to === null)) s.push(EXIT);
    return s;
  };
  const ins = new Map<string, string[]>();
  for (const n of nodes)
    for (const o of outs(n)) {
      let l = ins.get(o);
      if (!l) ins.set(o, (l = []));
      l.push(n);
    }
  // pós-ordem da busca em profundidade (iterativa) a partir da saída no grafo invertido
  const order: string[] = [];
  const seen = new Set<string>([EXIT]);
  const stack: { n: string; i: number }[] = [{ n: EXIT, i: 0 }];
  while (stack.length) {
    const top = stack[stack.length - 1] as { n: string; i: number };
    const next = ins.get(top.n)?.[top.i++];
    if (next === undefined) {
      order.push(top.n);
      stack.pop();
    } else if (!seen.has(next)) {
      seen.add(next);
      stack.push({ n: next, i: 0 });
    }
  }
  const rank = new Map<string, number>(order.map((n, i) => [n, i]));
  const idom = new Map<string, string>([[EXIT, EXIT]]);
  const intersect = (a: string, b: string): string => {
    while (a !== b) {
      while ((rank.get(a) as number) < (rank.get(b) as number)) a = idom.get(a) as string;
      while ((rank.get(b) as number) < (rank.get(a) as number)) b = idom.get(b) as string;
    }
    return a;
  };
  const rpo = [...order].reverse().filter((n) => n !== EXIT);
  for (let changed = true; changed;) {
    changed = false;
    for (const n of rpo) {
      let d: string | undefined;
      for (const p of outs(n)) if (idom.has(p)) d = d === undefined ? p : intersect(p, d);
      if (d !== undefined && idom.get(n) !== d) (idom.set(n, d), (changed = true));
    }
  }
  const out = new Map<SlideId, SlideId>();
  for (const [n, d] of idom) if (n !== EXIT && d !== EXIT) out.set(n, d);
  return out;
}

/** Anota a transcrição de um caminho: ramo, condição, ecos (com a origem). `ipdom` = `postDominators(plan)`. */
export function annotate(
  plan: ChapterPlan,
  run: PathRun,
  ipdom: ReadonlyMap<SlideId, SlideId> = postDominators(plan),
): TranscriptEntry[] {
  const out: TranscriptEntry[] = [];
  const made: ChoiceRef[] = [];
  // o trecho condicional vai até a JUNÇÃO (`end`, o pós-dominador do slide que decidiu); `end === null` = só esta caixa
  let region: { cond: string; echo: boolean; origin: ChoiceRef | null; end: SlideId | null | undefined } | null = null;
  let prev: PathEntry | undefined;
  for (const e of run.entries) {
    const t: TranscriptEntry = { ...e };
    if (made.length) t.branch = made[made.length - 1] as ChoiceRef;
    // a condição por que veio: a navegação condicional de `prev` até aqui, ou o `showWhen` deste slide
    // depois de uma escolha começa um ramo novo: a condição de antes do menu não vale para o ramo
    if (prev?.chosen?.length) region = null;
    const c = prev && !prev.chosen?.length ? conditionTo(plan, prev.slide, e.slide) : undefined;
    const sw = plan.showWhen.get(e.slide);
    if (c || sw) {
      // o ramo que só PULA o bloco (cai na junção: o fim de um `@se` sem `@senao`, a saída de um laço) não é eco
      const skip = c !== undefined && ipdom.get(c.from) === e.slide && (plan.succs.get(c.from)?.size ?? 0) > 1;
      const parts = [c, sw].filter((x): x is NavCondition => x !== undefined);
      // um menu que aparece por condição (a guarda de um laço) não é eco: o eco é a CAIXA que conta o que se escolheu
      const echoC = e.kind === 'menu' ? undefined : parts.find((p) => isEcho(plan, p) && !(skip && p === c));
      region = {
        cond: parts.map((p) => p.cond).join(' · '),
        echo: echoC !== undefined,
        origin: echoC ? echoOrigin(plan, echoC, made) : null,
        // `showWhen` vale só para o próprio slide; o ramo de `c` vai até a junção de `c.from`
        end: skip || !c ? null : ipdom.get(c.from),
      };
    } else if (region && prev) {
      // o trecho continua até a junção e enquanto o slide só pode ser alcançado pelo anterior
      const preds = plan.preds.get(e.slide);
      if (region.end === null || region.end === e.slide || !preds || preds.size !== 1 || !preds.has(prev.slide))
        region = null;
    } else region = null;
    if (region) {
      t.cond = region.cond;
      if (region.echo && e.kind !== 'menu') t.echo = { cond: region.cond, origin: region.origin };
    }
    out.push(t);
    for (const ch of e.chosen ?? []) made.push(ch);
    prev = e;
  }
  return out;
}

/** Escolhedor da exploração (cobre as opções que faltam; ver o topo). */
function explorer(plan: ChapterPlan, uncovered: Set<string>): Chooser {
  // menus com opção ainda não coberta, alcançáveis a partir de cada slide (busca no grafo estático, sob demanda)
  const reachesUncovered = (start: string): boolean => {
    const seen = new Set<string>([start]);
    const queue = [start];
    while (queue.length) {
      const s = queue.shift() as string;
      const m = plan.menus.get(s);
      if (m && m.options.some((o) => uncovered.has(optionKey(m.slide, o.item)))) return true;
      for (const n of plan.succs.get(s) ?? []) if (!seen.has(n)) (seen.add(n), queue.push(n));
    }
    return false;
  };
  return (menu, shown, ctx) => {
    const fresh = shown.filter((o) => !ctx.pickedThisVisit.has(o.item));
    const pool = fresh.length ? fresh : [...shown];
    // fase 2 (passagem): o mesmo menu pode voltar no MESMO caminho (outra passagem pela cena) — ali, a opção que este
    // caminho ainda não escolheu vem antes (a 2ª passagem cobre a outra opção e prova que `escolhido` acompanha)
    const pickedInPath = (o: PlannedOption): boolean =>
      ctx.choices.some((c) => c.menu === menu.slide && c.item === o.item);
    // (o conjunto `uncovered` só baixa no fim do caminho: a opção que ESTE caminho já escolheu conta como coberta aqui)
    const notCovered = pool.find((o) => uncovered.has(optionKey(menu.slide, o.item)) && !pickedInPath(o));
    if (notCovered) return notCovered;
    // entre as que levam a opção não coberta, também vem antes a que este caminho ainda não escolheu (só muda QUAL,
    // não SE leva: a cobertura é a mesma, e as passagens seguintes exercitam `escolhido` com a escolha nova)
    const leads = pool.filter((o) => o.targets.some((t) => t !== menu.slide && reachesUncovered(t)));
    const lead = leads.find((o) => !pickedInPath(o)) ?? leads[0];
    if (lead) return lead;
    // laço de ordem livre: entre as que restam, a que este caminho escolheu menos vezes neste menu
    const times = (o: PlannedOption): number =>
      ctx.choices.filter((c) => c.menu === menu.slide && c.item === o.item).length;
    return [...pool].sort((a, b) => times(a) - times(b) || a.index - b.index)[0] ?? null;
  };
}

/** Escolhedor da reprodução: a k-ésima escolha gravada, que tem de estar entre as mostradas. */
function replayer(recorded: RecordedPath): Chooser {
  let k = 0;
  return (menu, shown) => {
    const want = recorded.choices[k];
    if (!want) return { error: `o roteiro gravado acabou antes do menu ${menu.slide}` };
    if (want.menu !== menu.slide)
      return { error: `escolha ${k + 1}: o roteiro esperava o menu ${want.menu}, o jogo mostrou ${menu.slide}` };
    const op = shown.find((o) => o.item === want.item);
    if (!op)
      return { error: `escolha ${k + 1}: a opção gravada "${want.label}" não está visível no menu ${menu.slide}` };
    k++;
    return op;
  };
}

/** Fonte de slides em memória (crus) → a fonte que devolve os RESOLVIDOS (`resolvingSlideSource`, a do runtime). */
function memorySource(
  project: Project,
  sections: readonly SectionFile[],
  tables: Readonly<Record<string, unknown>>,
): SlideSource {
  const map = new Map<SlideId, Slide>();
  for (const s of sections) for (const sl of s.slides) map.set(sl.id, sl);
  return resolvingSlideSource(
    {
      get: (id) =>
        map.has(id) ? Promise.resolve(map.get(id) as Slide) : Promise.reject(new Error(`slide ${id} inexistente`)),
      prefetch: () => Promise.resolve(),
      table: (id) =>
        id in tables ? Promise.resolve(tables[id]) : Promise.reject(new Error(`tabela ${id} inexistente`)),
    },
    project,
  );
}

const sameSequence = (a: PathRun, b: PathRun): boolean =>
  a.entries.length === b.entries.length && a.entries.every((e, i) => e.slide === b.entries[i]?.slide);

/**
 * Explora, reproduz e transcreve um capítulo. Roda sob o happy-dom (instalado aqui e retirado no fim).
 * `recorded` = só reproduzir os caminhos dados (sem explorar).
 */
export async function explorePaths(
  project: Project,
  sections: readonly SectionFile[],
  chapter: ChapterId,
  opts: ExploreOptions = {},
): Promise<PathsReport> {
  const t0 = performance.now();
  const plan = planChapter(project, sections, chapter);
  const tPlan = performance.now() - t0;
  const index = plan.graph.index;
  const dom = installDom();
  const runs: { id: string; run: PathRun; replay: PathReport['replay'] }[] = [];
  let tExplore = 0;
  let tReplay = 0;
  try {
    const source = memorySource(project, sections, opts.tables ?? {});
    const ctx = {
      project,
      plan,
      source,
      sectionOf: (s: SlideId) => index.location.get(s)?.section ?? '',
      chapterOf: (s: SlideId) => index.location.get(s)?.chapter,
    };
    const t1 = performance.now();
    if (opts.recorded) {
      for (const r of opts.recorded)
        runs.push({ id: r.path, run: await drivePath(ctx, replayer(r)), replay: { ok: true, ms: 0 } });
    } else {
      const uncovered = new Set<string>();
      for (const m of plan.menus.values()) for (const o of m.options) uncovered.add(optionKey(m.slide, o.item));
      const choose = explorer(plan, uncovered);
      for (let i = 0; i < PATHS_CONFIG.maxPaths; i++) {
        const before = uncovered.size;
        const run = await drivePath(ctx, choose);
        for (const c of run.choices) uncovered.delete(optionKey(c.menu, c.item));
        // um caminho que não cobre nada novo só entra se for o 1º (capítulo sem menus, ou nada coberto)
        if (i > 0 && uncovered.size === before) break;
        runs.push({ id: `caminho-${i + 1}`, run, replay: { ok: false, ms: 0 } });
        if (!uncovered.size) break;
      }
    }
    tExplore = performance.now() - t1;
    // reproduzir cada caminho gravado do zero: mesma sequência de slides, mesmo fim
    const t2 = performance.now();
    if (!opts.recorded)
      for (const r of runs) {
        const rec: RecordedPath = {
          path: r.id,
          choices: r.run.choices.map((c) => ({ menu: c.menu, item: c.item, label: c.label })),
        };
        const again = await drivePath(ctx, replayer(rec));
        const ok = again.status === r.run.status && again.end === r.run.end && sameSequence(again, r.run);
        r.replay = {
          ok: ok && r.run.status === 'fim',
          ms: Math.round(again.ms),
          ...(ok ? {} : { reason: again.reason ?? 'a reprodução apresentou outra sequência de slides' }),
        };
      }
    tReplay = performance.now() - t2;
  } finally {
    dom.dispose();
  }
  // relatório
  const ipdom = postDominators(plan);
  const paths: PathReport[] = runs.map(({ id, run, replay }) => ({
    id,
    status: run.status,
    ...(run.end ? { end: run.end } : {}),
    ...(run.reason ? { reason: run.reason } : {}),
    errors: run.errors,
    summary: summarize(run.entries, run.choices.length),
    choices: run.choices,
    recording: run.recording,
    entries: annotate(plan, run, ipdom),
    ms: Math.round(run.ms),
    replay: opts.recorded
      ? { ok: run.status === 'fim', ms: Math.round(run.ms), ...(run.reason ? { reason: run.reason } : {}) }
      : replay,
  }));
  const options: OptionCoverage[] = [];
  for (const m of plan.menus.values())
    for (const o of m.options) {
      const used = paths.filter((p) => p.choices.some((c) => c.menu === m.slide && c.item === o.item)).map((p) => p.id);
      const shownSomewhere = paths.some((p) =>
        p.entries.some((e) => e.slide === m.slide && e.shown?.some((s) => s.item === o.item)),
      );
      options.push({
        menu: m.slide,
        item: o.item,
        index: o.index,
        label: o.label,
        covered: used.length > 0,
        paths: used,
        ...(!shownSomewhere && used.length === 0 ? { neverShown: true } : {}),
      });
    }
  const covered = options.filter((o) => o.covered).length;
  const echoes = new Map<string, EchoReport>();
  for (const p of paths)
    for (const e of p.entries)
      if (e.echo && e.kind !== 'passo') {
        const k = e.slide;
        let r = echoes.get(k);
        if (!r) echoes.set(k, (r = { slide: e.slide, text: e.text, cond: e.echo.cond, occurrences: [] }));
        if (!r.occurrences.some((o) => o.path === p.id && o.origin?.item === e.echo?.origin?.item))
          r.occurrences.push({ path: p.id, origin: e.echo.origin });
      }
  const finished = paths.filter((p) => p.status === 'fim');
  const pick = (cmp: (a: PathReport, b: PathReport) => number): ({ path: string } & PathSummary) | undefined => {
    const best = [...finished].sort(cmp)[0];
    return best ? { path: best.id, ...best.summary } : undefined;
  };
  const shortest = pick((a, b) => a.summary.boxes - b.summary.boxes || a.summary.readingMs - b.summary.readingMs);
  const longest = pick((a, b) => b.summary.boxes - a.summary.boxes || b.summary.readingMs - a.summary.readingMs);
  return {
    chapter,
    menus: [...plan.menus.values()].map((m) => ({
      slide: m.slide,
      kind: m.kind,
      question: m.question,
      options: m.options.map((o) => ({ item: o.item, label: o.label, targets: o.targets })),
      sameTarget: m.sameTarget.map((g) => {
        const ops = g.map((id) => m.options.find((o) => o.item === id) as PlannedOption);
        return { items: g, labels: ops.map((o) => o.label), targets: ops[0]?.targets ?? [] };
      }),
    })),
    coverage: {
      total: options.length,
      covered,
      percent: options.length ? (covered / options.length) * 100 : 100,
      options,
    },
    paths,
    echoes: [...echoes.values()],
    ...(shortest ? { shortest } : {}),
    ...(longest ? { longest } : {}),
    timings: {
      plan: Math.round(tPlan),
      explore: Math.round(tExplore),
      replay: Math.round(tReplay),
      total: Math.round(performance.now() - t0),
    },
  };
}

/** `roteiros.json`: as sequências de escolhas de cada caminho (com a gravação de entrada do runtime). */
export function recordedPaths(report: PathsReport): RecordedPath[] {
  return report.paths.map((p) => ({
    path: p.id,
    choices: p.choices.map((c) => ({ menu: c.menu, item: c.item, label: c.label })),
    recording: p.recording,
  }));
}
