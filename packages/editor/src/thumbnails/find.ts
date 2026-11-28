/**
 * LOCALIZAR/SUBSTITUIR sobre o índice de texto (docs/EDITOR.md §3.3): Localizar Próxima/Anterior
 * (F3/Shift+F3) a partir da ocorrência atual (ou do slide selecionado), dando a volta no projeto;
 * ir até uma ocorrência (seleciona o slide e o objeto); Substituir (a ocorrência atual) e
 * Substituir Tudo (um comando só). O estado (busca, opções, ocorrência atual) mora em
 * `view.ext.find` (`view.ts`).
 *
 * Autoajuste (docs/EDITOR.md §7 regras 5/5b): antes do despacho, os corpos `shape`/`normal` que a
 * substituição muda são MEDIDOS com o texto novo (`createTextMeasurer` do E09, a mesma pilha de
 * fontes do render) e a altura/escala vão no MESMO `replaceText` — sem isso a caixa fica menor que
 * o texto (`shape`) ou o texto transborda (`normal`). Sem layout (happy-dom/Node) não há medida e o
 * comando mantém a altura/escala gravadas.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import {
  autofitTargets,
  findInText,
  replaceText,
  type ReplaceFit,
  type ReplaceTextArgs,
} from '../doc/commands/find.ts';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { createTextMeasurer } from '../text/measure.ts';
import {
  hitsInSlide,
  REPLACEABLE_KINDS,
  searchTextOf,
  slideTextEntry,
  type FindOptions,
  type TextHit,
} from './text-index.ts';
import { findState, setFindState, type FindCursor, type FindState } from './view.ts';

export function optionsOf(state: Pick<FindState, 'matchCase' | 'wholeWord' | 'ignoreAccents'>): FindOptions {
  return {
    ...(state.matchCase ? { matchCase: true } : {}),
    ...(state.wholeWord ? { wholeWord: true } : {}),
    // com "Diferenciar maiúsculas" a comparação é exata (o acento conta)
    ...(state.ignoreAccents && !state.matchCase ? { ignoreAccents: true } : {}),
  };
}

/** Diferença mínima (pt) para gravar a altura medida (a mesma folga da edição de texto do E09). */
const MIN_H_DELTA = 0.25;

/**
 * Mede os corpos com autoajuste que `args` muda (com o texto novo) e devolve os ajustes para
 * `ReplaceTextArgs.fits`. Sem navegador com layout, ou sem resolvedor de imagens: nada (`[]`).
 */
export function measureReplaceFits(
  env: EditorEnv,
  doc: EditorDoc,
  args: ReplaceTextArgs,
): { fits: ReplaceFit[]; measured: number; ms: number } {
  const t0 = performance.now();
  const targets = autofitTargets(doc, args);
  const fits: ReplaceFit[] = [];
  if (!targets.length || !env.assets || typeof document === 'undefined') return { fits, measured: 0, ms: 0 };
  const m = createTextMeasurer({ project: doc.project, assets: env.assets });
  let measured = 0;
  try {
    for (const t of targets) {
      const fit = m.fit(t.object, t.body);
      if (!fit) continue;
      measured++;
      if (t.body.autofit === 'shape' && fit.h !== undefined && Math.abs(fit.h - t.object.h) >= MIN_H_DELTA) {
        fits.push({ slide: t.slide, object: t.object.id, h: fit.h });
      } else if (t.body.autofit === 'normal' && fit.fontScale !== undefined) {
        fits.push({
          slide: t.slide,
          object: t.object.id,
          fontScale: fit.fontScale,
          lineSpaceReduction: fit.lineSpaceReduction ?? 0,
        });
      }
    }
  } finally {
    m.dispose();
  }
  return { fits, measured, ms: performance.now() - t0 };
}

/** Os argumentos com os ajustes medidos (quando há o que medir). */
function withFits(env: EditorEnv, doc: EditorDoc, args: ReplaceTextArgs): ReplaceTextArgs {
  const { fits } = measureReplaceFits(env, doc, args);
  return fits.length ? { ...args, fits } : args;
}

const after = (h: TextHit, c: FindCursor): boolean => h.part > c.part || (h.part === c.part && h.start > c.start);
const before = (h: TextHit, c: FindCursor): boolean => h.part < c.part || (h.part === c.part && h.start < c.start);

/**
 * Próxima (`dir` 1) ou anterior (−1) ocorrência a partir do cursor (ou do INÍCIO/fim do slide
 * `from`), dando a volta no projeto. `null` = nenhuma.
 */
export function stepHit(
  doc: EditorDoc,
  query: string,
  opts: FindOptions,
  from: { slide: SlideId | null; cursor: FindCursor | null },
  dir: 1 | -1,
): TextHit | null {
  if (!query) return null;
  const ids = orderedSlideIds(doc.project);
  if (!ids.length) return null;
  const cursor = from.cursor && from.cursor.slide === from.slide ? from.cursor : null;
  const startAt = Math.max(0, from.slide ? ids.indexOf(from.slide) : 0);
  for (let k = 0; k <= ids.length; k++) {
    const i = (((startAt + dir * k) % ids.length) + ids.length) % ids.length;
    const id = ids[i] as SlideId;
    const hits = hitsInSlide(doc, id, query, opts);
    if (!hits.length) continue;
    if (k === 0 && cursor) {
      const pick = dir > 0 ? hits.find((h) => after(h, cursor)) : [...hits].reverse().find((h) => before(h, cursor));
      if (pick) return pick;
      continue;
    }
    if (k === ids.length && !cursor) continue; // já visto (volta completa sem cursor)
    return dir > 0 ? (hits[0] as TextHit) : (hits[hits.length - 1] as TextHit);
  }
  return null;
}

/** Vai até a ocorrência: slide ativo, objeto selecionado (quando é de um objeto), anotações. */
export function goToHit(env: EditorEnv, hit: TextHit): void {
  const s = env.store.getState();
  const slide = viewSlide(s.doc, hit.slide);
  const objects = hit.object && slide ? [hit.object] : [];
  s.select({ slide: hit.slide, slides: [hit.slide], objects });
  if (hit.kind === 'notes' && !s.view.notesVisible) s.setView({ notesVisible: true });
  setFindState(env.store, { current: { slide: hit.slide, part: hit.part, start: hit.start } });
}

/** Localizar Próxima/Anterior pelo estado atual. `false` = nada achado (a barra avisa). */
export function findNext(env: EditorEnv, dir: 1 | -1): boolean {
  const s = env.store.getState();
  const doc = s.doc;
  const state = findState(s.view);
  if (!doc || !state.query) return false;
  // segue da ocorrência atual; se a pessoa foi para outro slide, recomeça de lá
  const slide = s.selection.slide ?? state.current?.slide ?? null;
  const cursor = state.current && state.current.slide === slide ? state.current : null;
  const hit = stepHit(doc, state.query, optionsOf(state), { slide, cursor }, dir);
  if (!hit) {
    s.notify('info', `Não foi encontrado "${state.query}".`);
    return false;
  }
  goToHit(env, hit);
  return true;
}

/** Índice da ocorrência `hit` entre as do MESMO objeto/parte (o que o comando Substituir pede). */
export function occurrenceOf(doc: EditorDoc, hit: TextHit, query: string, opts: FindOptions): number {
  const e = slideTextEntry(doc, hit.slide);
  const part = e?.parts[hit.part];
  if (!part) return -1;
  return findInText(searchTextOf(part), query, opts).findIndex((m) => m.start === hit.start);
}

/** A ocorrência atual (cursor) ainda existe e é substituível? */
export function currentHit(doc: EditorDoc, state: FindState): TextHit | null {
  const c = state.current;
  if (!c || !state.query) return null;
  const h = hitsInSlide(doc, c.slide, state.query, optionsOf(state)).find(
    (x) => x.part === c.part && x.start === c.start,
  );
  return h ?? null;
}

/**
 * Substituir (como no PowerPoint): se a ocorrência atual é substituível, troca SÓ ela e vai para
 * a próxima; senão só localiza a próxima.
 */
export function replaceCurrent(env: EditorEnv): boolean {
  // a digitação pendente de qualquer campo entra ANTES da troca (EDITOR §4.7; o que todo `UiCommand` faz pelo
  // registro — os botões do painel despacham direto; pedido do E09, W5)
  env.store.getState().flushPending();
  const s = env.store.getState();
  const doc = s.doc;
  const state = findState(s.view);
  if (!doc || !state.query) return false;
  const opts = optionsOf(state);
  const hit = currentHit(doc, state);
  if (!hit || !hit.object || !REPLACEABLE_KINDS.includes(hit.kind)) return findNext(env, 1);
  const occurrence = occurrenceOf(doc, hit, state.query, opts);
  const args: ReplaceTextArgs = {
    query: state.query,
    replacement: state.replacement,
    ...opts,
    only: { slide: hit.slide, object: hit.object, occurrence },
  };
  const ok = s.dispatch(replaceText, withFits(env, doc, args));
  if (!ok) return false;
  // a próxima depois do texto novo (no mesmo objeto, as posições depois da troca andaram)
  const shift = state.replacement.length - (hit.end - hit.start);
  setFindState(env.store, { current: { slide: hit.slide, part: hit.part, start: hit.start + Math.max(0, shift) } });
  findNext(env, 1);
  return true;
}

/** Substituir Tudo: um comando (uma entrada na história). Devolve quantas trocou. */
export function replaceAll(env: EditorEnv): number {
  env.store.getState().flushPending(); // ver `replaceCurrent`
  const s = env.store.getState();
  const doc = s.doc;
  const state = findState(s.view);
  if (!doc || !state.query) return 0;
  const opts = optionsOf(state);
  const report = { replaced: 0, slides: 0 };
  const args: ReplaceTextArgs = { query: state.query, replacement: state.replacement, ...opts, report };
  if (!s.dispatch(replaceText, withFits(env, doc, args))) return 0;
  s.notify(
    'info',
    `${report.replaced} ${report.replaced === 1 ? 'ocorrência substituída' : 'ocorrências substituídas'} em ${report.slides} ${report.slides === 1 ? 'slide' : 'slides'} — Ctrl+Z desfaz tudo.`,
  );
  setFindState(env.store, { current: null });
  return report.replaced;
}
