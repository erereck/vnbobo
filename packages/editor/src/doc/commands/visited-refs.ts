/**
 * IDs de slide ESCRITOS em expressões (`visited("a.s6")` — o "visitou o slide…" do construtor), para o Excluir slide
 * (W17, codigo-01): os links e os saves já iam para o slide que ficou no lugar, mas a condição continuava citando o
 * excluído e ficava sempre falsa, sem aviso (o hub travava). Aqui a expressão passa ao MESMO destino do
 * redirecionamento; sem destino, a barra avisa. PURO.
 *
 * As funções do jogo com parâmetro `slideId` vêm do catálogo do formato (`GAME_FUNCTIONS`): uma função nova com ID de
 * slide entra sozinha.
 */
import { current, isDraft, type Draft } from 'immer';
import {
  forEachExprSite,
  GAME_FUNCTIONS,
  rewriteExprSites,
  tryParseExpr,
  type ExprAst,
  type ExprSiteVisitor,
  type Project,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { EditorDoc } from '../model.ts';

/** Função → índices dos argumentos que são ID de slide. */
const SLIDE_ARGS: ReadonlyMap<string, readonly number[]> = new Map(
  GAME_FUNCTIONS.flatMap((f) => {
    const at = f.params.flatMap((p, i) => (p.type === 'slideId' ? [i] : []));
    return at.length ? [[f.name, at] as const] : [];
  }),
);

/** Os literais de ID de slide de uma expressão (valor e posição da aspa de abertura). */
function slideLiterals(ast: ExprAst, out: { id: string; pos: number }[] = []): { id: string; pos: number }[] {
  switch (ast.k) {
    case 'call': {
      const at = SLIDE_ARGS.get(ast.name);
      ast.args.forEach((a, i) => {
        if (at?.includes(i) && a.k === 'str') out.push({ id: a.v, pos: a.pos });
        else slideLiterals(a, out);
      });
      return out;
    }
    case 'list':
      ast.items.forEach((a) => slideLiterals(a, out));
      return out;
    case 'un':
      return slideLiterals(ast.arg, out);
    case 'bin':
    case 'and':
    case 'or':
      slideLiterals(ast.l, out);
      return slideLiterals(ast.r, out);
    case 'cond':
      slideLiterals(ast.c, out);
      slideLiterals(ast.t, out);
      return slideLiterals(ast.f, out);
    default:
      return out;
  }
}

/** Fim (exclusivo) da string literal que abre em `pos`. */
function stringEnd(src: string, pos: number): number {
  const q = src[pos];
  for (let i = pos + 1; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === q) return i + 1;
  }
  return src.length;
}

/** Os IDs de slide citados por uma expressão (vazio se nenhum, ou se ela não lê). */
export function slideIdsInExpr(src: string): string[] {
  if (![...SLIDE_ARGS.keys()].some((f) => src.includes(f))) return [];
  const r = tryParseExpr(src);
  return r.ok ? slideLiterals(r.ast).map((l) => l.id) : [];
}

/**
 * Troca, numa expressão, os IDs de slide de `map` (`null` = sem destino: fica e conta como quebrado). Devolve o texto
 * e as contagens.
 */
export function retargetSlideLiterals(
  src: string,
  map: ReadonlyMap<SlideId, SlideId | null>,
): { text: string; changed: number; broken: number } {
  if (![...SLIDE_ARGS.keys()].some((f) => src.includes(f))) return { text: src, changed: 0, broken: 0 };
  const r = tryParseExpr(src);
  if (!r.ok) return { text: src, changed: 0, broken: 0 };
  const edits: { start: number; end: number; to: string }[] = [];
  let broken = 0;
  for (const l of slideLiterals(r.ast)) {
    if (!map.has(l.id)) continue;
    const to = map.get(l.id) ?? null;
    if (to === null) broken++;
    else edits.push({ start: l.pos, end: stringEnd(src, l.pos), to: JSON.stringify(to) });
  }
  let text = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.to + text.slice(e.end);
  if (edits.length) text = dedupeVisitedChain(text);
  return { text, changed: edits.length, broken };
}

/**
 * W19 (REG3-04): o "visitou os slides A, B e C" do construtor (`visited("a") and visited("b") …`) depois de levar um
 * slide ao que ficou no lugar pode citar o MESMO slide duas vezes ("…, Escolha e Escolha") — a mesma verdade, mas
 * confunde. A cadeia que é SÓ de `visited("…")` volta sem o repetido (na ordem da 1ª vez); outra expressão fica como
 * está.
 */
function dedupeVisitedChain(src: string): string {
  const r = tryParseExpr(src);
  if (!r.ok || r.ast.k !== 'and') return src;
  const slides: string[] = [];
  const walk = (n: ExprAst): boolean => {
    if (n.k === 'and') return walk(n.l) && walk(n.r);
    if (n.k === 'call' && n.name === 'visited' && n.args.length === 1 && n.args[0]?.k === 'str') {
      slides.push(n.args[0].v);
      return true;
    }
    return false;
  };
  if (!walk(r.ast)) return src;
  const unique = [...new Set(slides)];
  return unique.length === slides.length ? src : unique.map((s) => `visited(${JSON.stringify(s)})`).join(' and ');
}

const CITES = new WeakMap<object, ReadonlySet<string>>();

/** Os IDs de slide escritos nas expressões de um slide CRU (memória pela referência — o documento é congelado). */
export function slideIdsCitedBy(slide: Slide): ReadonlySet<string> {
  let hit = CITES.get(slide);
  if (!hit) {
    const out = new Set<string>();
    forEachExprSite(slide, (src, kind) => {
      if (kind === 'expr') for (const id of slideIdsInExpr(src)) out.add(id);
    });
    CITES.set(slide, (hit = out));
  }
  return hit;
}

const cloneJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Leva os IDs de slide escritos em expressões (slides que FICAM e o `project.json`: Regras do Capítulo, layouts,
 * "libera quando") para o destino de `map`. Escreve o slide inteiro de quem mudou (como o redirecionamento dos links do
 * Excluir). Devolve quantas citações mudaram e quantas ficaram sem destino.
 */
export function retargetSlideIdsInDoc(
  draft: Draft<EditorDoc>,
  base: EditorDoc,
  map: ReadonlyMap<SlideId, SlideId | null>,
  skip: ReadonlySet<SlideId>,
): { changed: number; broken: number } {
  let changed = 0;
  let broken = 0;
  const visit: ExprSiteVisitor = (src, kind, site) => {
    if (kind !== 'expr') return undefined;
    const r = retargetSlideLiterals(src, map);
    if (!site.copy) {
      changed += r.changed;
      broken += r.broken;
    }
    return r.changed ? r.text : undefined;
  };
  for (const [id, raw] of Object.entries(base.slides)) {
    if (skip.has(id) || ![...slideIdsCitedBy(raw)].some((x) => map.has(x))) continue;
    const d = draft.slides[id];
    const now = (isDraft(d) ? current(d) : d) as Slide;
    const copy = cloneJson(now);
    if (rewriteExprSites(copy, visit)) draft.slides[id] = copy;
  }
  // project.json: um capítulo/layout por vez (só o que muda é trocado)
  const empty = { variables: [], chapters: [], layouts: [], saveFixups: [] };
  const p = draft.project;
  p.chapters.forEach((ch, i) => {
    const now = (isDraft(ch) ? current(ch) : ch) as Project['chapters'][number];
    const holder = { ...empty, chapters: [cloneJson(now)] } as unknown as Project;
    if (rewriteExprSites(holder, visit)) p.chapters[i] = holder.chapters[0] as never;
  });
  (p.layouts ?? []).forEach((l, i) => {
    const now = (isDraft(l) ? current(l) : l) as NonNullable<Project['layouts']>[number];
    const holder = { ...empty, layouts: [cloneJson(now)] } as unknown as Project;
    if (rewriteExprSites(holder, visit)) (p.layouts as unknown[])[i] = holder.layouts![0] as never;
  });
  return { changed, broken };
}
