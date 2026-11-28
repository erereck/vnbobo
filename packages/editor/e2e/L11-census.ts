/**
 * L11 (c) — o CENSO do "estado por cópia de slide" num projeto (PURO, Node) e o PLANO da reforma: quanto do placar, dos
 * contadores e do "tablet" de inventário é feito copiando slide, quanto já é lógica da F6 — e, para a reforma
 * roteirizada pelo `e2e/L11-jantar.ts` numa CÓPIA do JANTAR (privado, `local/`), ONDE mexer. As regras são ESTRUTURAIS
 * (posição, tamanho, texto que só muda nos dígitos, links) — nada do conteúdo de um jogo aparece aqui.
 *
 * - **contador copiado** ("pílula de placar"): o MESMO lugar (caixa igual, ±2 pt) em slides diferentes com um texto
 *   que só muda nos DÍGITOS ("0 x 1" → "1 x 1"). Cada objeto de uma cadeia dessas conta (as cópias que a F6 tira);
 * - **grade de inventário**: um slide com ≥ 8 caixas de MESMO tamanho em ≥ 2 linhas × ≥ 2 colunas (as casas);
 * - **rótulos de variável**: objetos `control label` que citam `{Variável}` (o HUD do capítulo conta à parte).
 *
 * O plano da reforma (`reformPlan`):
 *
 * - **o placar** = a ÚNICA cadeia só de números inteiros que SOBE de 1 em 1 a partir de 0 (≥ 3 valores): apagar as
 *   pílulas dela (e as do MESMO lugar com outro número — a pílula da derrota — nos slides do intervalo); "Somar 1" no
 *   objeto cujo clique leva ao 1º slide de cada valor novo (num slide com o valor de antes); o placar volta a 0 ao
 *   entrar no 1º slide; o HUD só nos slides do intervalo;
 * - **o tablet** = as grades: fica a 1ª; quem abre cada uma (o objeto do slide de antes cujo clique leva a ela, passando
 *   pelos slides de fala que só avançam) vira "Ir e voltar"; o que fecha a que fica vira "Voltar (fim do Ir e voltar)";
 *   o que só existe em algumas cópias (o objetivo, os itens) vai para a que fica com "Visível quando Etapa…", e quem
 *   abre a cópia k define Etapa = k; as cópias saem por "Excluir e Redirecionar…" para a que fica.
 */
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';

type Loose = Record<string, unknown>;

/** Texto visível de um objeto (runs dos parágrafos; o texto de um `control label`). */
export function textOf(o: SceneObject): string {
  const c = (o as unknown as Loose)['control'] as Loose | undefined;
  if (c && typeof c['text'] === 'string') return c['text'];
  const t = (o as unknown as Loose)['text'] as { paragraphs?: { runs?: { text?: string }[] }[] } | undefined;
  return (t?.paragraphs ?? []).map((p) => (p.runs ?? []).map((r) => r.text ?? '').join('')).join('\n');
}

/** Um objeto com caixa e texto (filho de grupo com a caixa dele — o formato guarda em pt do palco). */
export interface Placed {
  slide: string;
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

/** Objetos com caixa e texto, achatados. */
function placed(slide: Slide): Placed[] {
  const out: Placed[] = [];
  const walk = (list: readonly SceneObject[]): void => {
    for (const o of list) {
      const text = textOf(o).trim();
      if (text) out.push({ slide: slide.id, id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, text });
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return out;
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2;
const digitsMask = (s: string): string => s.replace(/\d+/g, '#');
const boxKey = (p: { x: number; y: number; w: number; h: number }): string =>
  `${Math.round(p.x / 4)}|${Math.round(p.y / 4)}|${Math.round(p.w / 4)}|${Math.round(p.h / 4)}`;

/** Uma cadeia de contador copiado: o mesmo molde de texto no mesmo lugar, um objeto por slide (na ordem do jogo). */
export interface CounterChain {
  mask: string;
  objects: Placed[];
}

/** As cadeias de contador copiado (ver o cabeçalho), na ordem dos slides. */
export function counterChains(slides: readonly Slide[]): CounterChain[] {
  const groups = new Map<string, Placed[]>();
  for (const s of slides)
    for (const p of placed(s)) {
      if (!/\d/.test(p.text) || p.text.length > 24) continue;
      // a chave: o molde do texto + a caixa arredondada (as cópias do PowerPoint ficam no mesmo lugar)
      const key = `${digitsMask(p.text)}|${boxKey(p)}`;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
  const out: CounterChain[] = [];
  for (const [key, g] of groups) {
    const bySlide = new Map(g.map((p) => [p.slide, p] as const));
    if (bySlide.size < 2) continue;
    const texts = new Set([...bySlide.values()].map((p) => p.text));
    if (texts.size < 2) continue; // o mesmo texto em todos = decoração, não contador
    const ps = [...bySlide.values()];
    if (!ps.every((p) => near(p.x, ps[0]!.x) && near(p.y, ps[0]!.y))) continue;
    out.push({ mask: key.slice(0, key.indexOf('|')), objects: ps });
  }
  return out;
}

export interface CensusCopiedCounters {
  /** Cadeias (o mesmo lugar e o mesmo "molde" de texto em ≥ 2 slides, com dígitos DIFERENTES). */
  chains: number;
  /** Objetos nessas cadeias (as cópias que viram UM contador no HUD). */
  objects: number;
  /** Slides que têm um desses objetos. */
  slides: number;
}

/** Contadores feitos por cópia de slide (ver o cabeçalho). */
export function copiedCounters(slides: readonly Slide[]): CensusCopiedCounters {
  const chains = counterChains(slides);
  const inSlides = new Set(chains.flatMap((c) => c.objects.map((p) => p.slide)));
  return {
    chains: chains.length,
    objects: chains.reduce((n, c) => n + c.objects.length, 0),
    slides: inSlides.size,
  };
}

/** Slides com uma GRADE de casas (inventário): ≥ 8 caixas do mesmo tamanho em ≥ 2 linhas e ≥ 2 colunas. */
export function gridSlides(slides: readonly Slide[]): string[] {
  const out: string[] = [];
  for (const s of slides) {
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const walk = (list: readonly SceneObject[]): void => {
      for (const o of list) {
        if (o.kind === 'group') walk(o.children);
        else if (o.w >= 20 && o.h >= 20 && o.w <= 300 && o.h <= 300) boxes.push({ x: o.x, y: o.y, w: o.w, h: o.h });
      }
    };
    walk(s.objects);
    const bySize = new Map<string, typeof boxes>();
    for (const b of boxes) {
      const k = `${Math.round(b.w / 3)}x${Math.round(b.h / 3)}`;
      bySize.set(k, [...(bySize.get(k) ?? []), b]);
    }
    const grid = [...bySize.values()].some((g) => {
      if (g.length < 8) return false;
      const rows = new Set(g.map((b) => Math.round(b.y / 6)));
      const cols = new Set(g.map((b) => Math.round(b.x / 6)));
      return rows.size >= 2 && cols.size >= 2 && rows.size * cols.size <= g.length * 2;
    });
    if (grid) out.push(s.id);
  }
  return out;
}

/** Rótulos de variável (`control label` com `{…}`) — por variável; os do HUD do capítulo à parte. */
export function variableLabels(project: Project, slides: readonly Slide[]): { inHud: number; elsewhere: number } {
  const huds = new Set(project.chapters.flatMap((c) => (c.hud ? [c.hud.slide] : [])));
  let inHud = 0;
  let elsewhere = 0;
  const walk = (list: readonly SceneObject[], hud: boolean): void => {
    for (const o of list) {
      const c = (o as unknown as Loose)['control'] as Loose | undefined;
      if (c?.['type'] === 'label' && /\{[^}]+\}/.test(String(c['text'] ?? ''))) {
        if (hud) inHud++;
        else elsewhere++;
      }
      if (o.kind === 'group') walk(o.children, hud);
    }
  };
  for (const s of slides) walk(s.objects, huds.has(s.id));
  return { inHud, elsewhere };
}

export interface Census {
  slides: number;
  variables: number;
  copiedCounters: CensusCopiedCounters;
  gridSlides: number;
  labels: { inHud: number; elsewhere: number };
  hud: boolean;
  /** Slides do capítulo com o HUD oculto (`Slide.hud = 'hide'`). */
  hudHidden: number;
}

/** O censo de um projeto (as seções inteiras). */
export function census(project: Project, sections: readonly SectionFile[]): Census {
  const slides = sections.flatMap((f) => f.slides);
  return {
    slides: slides.length,
    variables: project.variables.length,
    copiedCounters: copiedCounters(slides),
    gridSlides: gridSlides(slides).length,
    labels: variableLabels(project, slides),
    hud: project.chapters.some((c) => !!c.hud),
    hudHidden: slides.filter((s) => s.hud === 'hide').length,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// o PLANO da reforma (ver o cabeçalho)
// ---------------------------------------------------------------------------------------------------------------

/** Todos os objetos de um slide (filhos de grupo também). */
function flat(list: readonly SceneObject[], out: SceneObject[] = []): SceneObject[] {
  for (const o of list) {
    out.push(o);
    if (o.kind === 'group') flat(o.children, out);
  }
  return out;
}

const clickOf = (o: SceneObject): readonly Action[] => (o.on?.click ?? []) as readonly Action[];

/** O slide que o "Próximo" de `i` alcança (de um visível pula os ocultos; de um oculto, o seguinte — DECISOES #18b). */
function nextIndex(slides: readonly Slide[], i: number): number {
  if (slides[i]?.hidden) return i + 1 < slides.length ? i + 1 : -1;
  for (let j = i + 1; j < slides.length; j++) if (!slides[j]!.hidden) return j;
  return -1;
}

/** O clique do objeto (no slide `i`) leva ao slide `to`? (`goto to`, ou `next` quando o próximo de `i` é `to`.) */
function clickLeadsTo(slides: readonly Slide[], i: number, o: SceneObject, to: string): boolean {
  const next = nextIndex(slides, i);
  return clickOf(o).some((a) => (a.do === 'goto' && a.slide === to) || (a.do === 'next' && slides[next]?.id === to));
}

export interface ScoreReform {
  /** A cadeia do placar (as pílulas que só sobem). */
  chain: CounterChain;
  /** As pílulas a apagar: as da cadeia + as do MESMO lugar com outro número nos slides do intervalo. */
  pills: Placed[];
  /** Os slides do minigame (do 1º ao último com pílula), na ordem — onde o HUD aparece. */
  range: string[];
  /** Onde o placar SOBE: o objeto cujo clique leva ao 1º slide de cada valor novo. */
  increments: { slide: string; object: string; to: string; value: number }[];
  /** O 1º slide: o placar volta a 0 ao entrar. */
  start: string;
  /** Valor da pílula por slide da cadeia (para conferir o jogo depois). */
  values: Record<string, number>;
}

/** O placar copiado (ver o cabeçalho) — `null` sem uma cadeia ÚNICA que sobe de 1 em 1. */
export function scoreReform(slides: readonly Slide[]): ScoreReform | null {
  const index = new Map(slides.map((s, i) => [s.id, i] as const));
  const climbing = counterChains(slides).filter((c) => {
    if (!c.objects.every((p) => /^\d+$/.test(p.text))) return false;
    const vs = [...c.objects].sort((a, b) => index.get(a.slide)! - index.get(b.slide)!).map((p) => Number(p.text));
    if (vs[0] !== 0 || new Set(vs).size < 3) return false;
    return vs.every((v, k) => k === 0 || v - vs[k - 1]! === 0 || v - vs[k - 1]! === 1);
  });
  if (climbing.length !== 1) return null;
  const chain = climbing[0]!;
  const ordered = [...chain.objects].sort((a, b) => index.get(a.slide)! - index.get(b.slide)!);
  const first = index.get(ordered[0]!.slide)!;
  const last = index.get(ordered[ordered.length - 1]!.slide)!;
  const range = slides.slice(first, last + 1).map((s) => s.id);
  const box = ordered[0]!;
  const inChain = new Set(ordered.map((p) => `${p.slide}:${p.id}`));
  const extra: Placed[] = [];
  for (const s of slides.slice(first, last + 1))
    for (const p of placed(s))
      if (
        !inChain.has(`${p.slide}:${p.id}`) &&
        /^-?\d+$/.test(p.text) &&
        near(p.x, box.x) &&
        near(p.y, box.y) &&
        near(p.w, box.w) &&
        near(p.h, box.h)
      )
        extra.push(p);
  const values: Record<string, number> = {};
  for (const p of ordered) values[p.slide] = Number(p.text);
  const max = Math.max(...Object.values(values));
  const increments: ScoreReform['increments'] = [];
  for (let v = 1; v <= max; v++) {
    const to = ordered.find((p) => values[p.slide] === v)?.slide;
    if (!to) return null;
    for (const p of ordered) {
      if (values[p.slide] !== v - 1) continue;
      const i = index.get(p.slide)!;
      for (const o of flat(slides[i]!.objects))
        if (clickLeadsTo(slides, i, o, to)) increments.push({ slide: p.slide, object: o.id, to, value: v });
    }
    if (!increments.some((x) => x.value === v)) return null;
  }
  return { chain, pills: [...ordered, ...extra], range, increments, start: ordered[0]!.slide, values };
}

/** "Visível quando Etapa …" de um objeto que só existe em algumas cópias (etapas = posições das grades, 1 = a que fica). */
export interface EraCondition {
  op: '<' | '>=' | '==';
  value: number;
}

/** A condição das etapas `eras` (contíguas) entre `n`; `null` = em todas (nada a fazer) ou um intervalo do meio. */
export function eraCondition(eras: readonly number[], n: number): EraCondition | null | 'unsupported' {
  const e = [...new Set(eras)].sort((a, b) => a - b);
  if (!e.length || e.length === n) return null;
  if (!e.every((v, k) => k === 0 || v === e[k - 1]! + 1)) return 'unsupported';
  const lo = e[0]!;
  const hi = e[e.length - 1]!;
  if (lo === 1) return { op: '<', value: hi + 1 };
  if (hi === n) return { op: '>=', value: lo };
  if (lo === hi) return { op: '==', value: lo };
  return 'unsupported';
}

/** Assinatura de um objeto para comparar as cópias (tipo, caixa, imagem, tamanho do texto). */
function signature(o: SceneObject): string {
  const asset = (o as unknown as Loose)['asset'] ?? ((o as unknown as Loose)['image'] as Loose | undefined)?.['asset'];
  return `${o.kind}|${Math.round(o.x)},${Math.round(o.y)},${Math.round(o.w)}x${Math.round(o.h)}|${String(asset ?? '')}|${textOf(o).length}`;
}

export interface GridReform {
  /** A grade que fica (a 1ª). */
  keep: string;
  /** As cópias que saem (na ordem: etapa 2, 3…). */
  copies: string[];
  /** Quem abre cada grade (etapa = posição + 1): o objeto, o slide dele e o slide aonde o clique leva (`via`). */
  openers: { era: number; grid: string; slide: string; object: string; via: string }[];
  /** O objeto que fecha a grade que fica (vira "Voltar (fim do Ir e voltar)"). */
  closer: string;
  /** O que muda entre as cópias: o objeto de ORIGEM (na grade da etapa mais nova que o tem) e a condição. */
  variants: { slide: string; object: string; eras: number[]; cond: EraCondition }[];
}

/** O "tablet" copiado (ver o cabeçalho) — `null` sem ≥ 2 grades com quem abre e quem fecha bem definidos. */
export function gridReform(slides: readonly Slide[]): GridReform | null {
  const grids = gridSlides(slides);
  if (grids.length < 2) return null;
  const index = new Map(slides.map((s, i) => [s.id, i] as const));
  const n = grids.length;
  /** Slide de fala que só avança (toque em qualquer lugar e nada além de "Próximo" nos cliques). */
  const passage = (s: Slide): boolean =>
    s.advance?.tapAnywhere === true &&
    flat(s.objects).every((o) => clickOf(o).every((a) => a.do === 'next' || a.do === 'sound' || a.do === 'wait'));
  const openers: GridReform['openers'] = [];
  for (const [k, grid] of grids.entries()) {
    let via = grid;
    let i = index.get(grid)! - 1;
    while (i >= 0 && passage(slides[i]!) && nextIndex(slides, i) === index.get(via)) {
      via = slides[i]!.id;
      i--;
    }
    const from = slides[i];
    if (!from) return null;
    const hits = flat(from.objects).filter((o) => clickLeadsTo(slides, i, o, via));
    // e quem leva DIRETO à grade de outro lugar (um "Ir para" explícito)
    const direct = slides.flatMap((s, j) =>
      j === i ? [] : flat(s.objects).filter((o) => clickOf(o).some((a) => a.do === 'goto' && a.slide === grid)),
    );
    if (hits.length !== 1 || direct.length) return null;
    openers.push({ era: k + 1, grid, slide: from.id, object: hits[0]!.id, via });
  }
  const keepSlide = slides[index.get(grids[0]!)!]!;
  const closers = keepSlide.objects.filter((o) =>
    clickOf(o).some((a) => ['goto', 'prev', 'next', 'lastViewed', 'return'].includes(a.do)),
  );
  if (closers.length !== 1) return null;
  // o que muda entre as cópias (só objetos de cima — os filhos de grupo vão com o grupo)
  const sigs = grids.map((g) => new Map(slides[index.get(g)!]!.objects.map((o) => [signature(o), o.id] as const)));
  const all = new Set(sigs.flatMap((m) => [...m.keys()]));
  const variants: GridReform['variants'] = [];
  for (const sig of all) {
    const eras = sigs.flatMap((m, k) => (m.has(sig) ? [k + 1] : []));
    const cond = eraCondition(eras, n);
    if (cond === null) continue;
    if (cond === 'unsupported') return null;
    const era = eras[eras.length - 1]!;
    variants.push({ slide: grids[era - 1]!, object: sigs[era - 1]!.get(sig)!, eras, cond });
  }
  return { keep: grids[0]!, copies: grids.slice(1), openers, closer: closers[0]!.id, variants };
}

export interface ReformPlan {
  score: ScoreReform | null;
  grid: GridReform | null;
}

/** O plano inteiro (as seções na ordem do jogo). */
export function reformPlan(sections: readonly SectionFile[]): ReformPlan {
  const slides = sections.flatMap((f) => f.slides);
  return { score: scoreReform(slides), grid: gridReform(slides) };
}
