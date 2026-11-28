/**
 * Comando do FILTRO DO SLIDE (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2): grava `Slide.filter` no slide CRU
 * de cada alvo (o filtro não é herdado — o alcance "Aplicar a" já virou a lista de slides em `model.ts`), numa
 * entrada do Desfazer. PURO (sem DOM).
 *
 * - `filter`: o filtro inteiro (`null` = Remover Filtro) — a galeria (preset novo zera os ajustes finos, mantendo
 *   o escopo e a intensidade de cada slide) e o "Aplicar a Todos" (cópia do filtro do slide atual);
 * - `patch`/`clear`: campos por cima do filtro de cada slide (Intensidade, Incluir a Caixa de Fala, ajustes finos);
 *   `clear` tira o campo (volta ao do preset).
 *
 * Normalização: valores fora da faixa são presos à faixa do formato; `intensity` 1 e `scope` `stage` (os padrões)
 * não são gravados; um filtro vazio some.
 */
import type { Draft } from 'immer';
import type { Slide, SlideFilter, SlideId } from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded } from '../doc/command.ts';
import { FILTER_NUMBER_FIELDS } from './model.ts';

export interface SetSlideFilterArgs {
  slides: readonly SlideId[];
  /** Filtro inteiro (`null` = remover). */
  filter?: SlideFilter | null;
  /** Preset novo mantendo `scope`/`intensity` de cada slide (a galeria). */
  preset?: SlideFilter['preset'];
  /** Campos por cima do filtro de cada slide. */
  patch?: Partial<SlideFilter>;
  /** Campos removidos (voltam ao do preset). */
  clear?: readonly (keyof SlideFilter)[];
  /** Rótulo da entrada do Desfazer. */
  label?: string;
}

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const frac = (v: number): number => clamp(Number.isFinite(v) ? v : 0, 0, 1);

/** Prende cada valor à faixa do formato e tira os padrões. `null` = sem filtro. */
export function normalizeSlideFilter(f: SlideFilter | null | undefined): SlideFilter | null {
  if (!f) return null;
  const out: SlideFilter = { ...f };
  for (const fd of FILTER_NUMBER_FIELDS) {
    const v = out[fd.key];
    if (v === undefined) continue;
    out[fd.key] = clamp(Number.isFinite(v) ? v : 0, fd.min, fd.max);
  }
  if (out.intensity !== undefined) {
    out.intensity = frac(out.intensity);
    if (out.intensity === 1) delete out.intensity;
  }
  if (out.scope === 'stage') delete out.scope;
  if (out.tint) out.tint = { ...out.tint, amount: frac(out.tint.amount) };
  if (out.vignette) {
    const v = { ...out.vignette, amount: frac(out.vignette.amount) };
    if (v.size !== undefined) v.size = frac(v.size);
    if (v.softness !== undefined) v.softness = frac(v.softness);
    out.vignette = v;
  }
  if (out.grain) {
    const g = { ...out.grain, amount: frac(out.grain.amount) };
    if (g.size !== undefined) g.size = frac(g.size);
    out.grain = g;
  }
  if (out.scanlines) {
    const s = { ...out.scanlines, amount: frac(out.scanlines.amount) };
    if (s.spacing !== undefined) s.spacing = clamp(s.spacing, 1, 20);
    out.scanlines = s;
  }
  for (const k of Object.keys(out) as (keyof SlideFilter)[]) if (out[k] === undefined) delete out[k];
  return Object.keys(out).length ? out : null;
}

/** O filtro novo de UM slide a partir do atual e dos argumentos. */
export function nextSlideFilter(cur: SlideFilter | undefined, a: SetSlideFilterArgs): SlideFilter | null {
  let f: SlideFilter | null;
  if (a.filter !== undefined) f = a.filter ? structuredClone(a.filter) : null;
  else if (a.preset !== undefined) {
    f = { preset: a.preset };
    if (cur?.scope !== undefined) f.scope = cur.scope;
    if (cur?.intensity !== undefined) f.intensity = cur.intensity;
  } else f = cur ? structuredClone(cur) : {};
  if (f && a.patch) Object.assign(f, structuredClone(a.patch));
  if (f && a.clear) for (const k of a.clear) delete f[k];
  return normalizeSlideFilter(f);
}

export const setSlideFilter = defineCommand<SetSlideFilterArgs>({
  id: 'slideFilter.set',
  label: (a) => a.label ?? (a.filter === null ? 'Remover Filtro do Slide' : 'Filtro do Slide'),
  apply(draft, args) {
    const ids = [...new Set(args.slides)];
    if (!ids.length) throw new CommandError('Escolha um slide.');
    for (const id of ids) {
      if (id.startsWith('layout:'))
        throw new CommandError('O Filtro do Slide é de cada slide: escolha slides, não um layout.');
      requireLoaded(draft, id);
    }
    for (const id of ids) {
      const ds = draft.slides[id] as Draft<Slide>;
      const cur = baseDoc(draft).slides[id]?.filter;
      const next = nextSlideFilter(cur, args);
      const before = JSON.stringify(cur ?? null);
      if (JSON.stringify(next) === before) continue;
      if (next) ds.filter = next as Draft<SlideFilter>;
      else delete ds.filter;
    }
  },
});
