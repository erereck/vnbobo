/**
 * Filtro do Slide no editor (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2 e §3): o que a aba Efeitos
 * Artísticos › Filtro do Slide e a seção "Filtro do Slide" do Formatar Plano de Fundo mostram e onde gravam. PURO.
 *
 * - **Alvos** (`filterTargets`): os slides selecionados na faixa (ou o atual); num slide VINCULADO (F5) o alcance
 *   "Aplicar a" estende — Só nesta fala = ele; Daqui em diante = ele e os seguintes contíguos da mesma sequência;
 *   Sequência toda = o trecho da sequência em volta; Todas as falas com o layout = todos os slides com o layout. O
 *   filtro é DO PRÓPRIO slide (não é herdado): por isso o editor grava em cada slide do alcance.
 * - **Aplicar a Todos** (`applyToAllTargets`): o alcance do "Aplicar a" num vinculado (menos "Só nesta fala"); sem
 *   alcance, o capítulo inteiro (como a Transição).
 * - **Valores mostrados** (`shownValue`): o do slide, senão o do preset, senão o neutro — a mesma precedência de
 *   `resolveSlideFilter` (formato), sem a intensidade.
 */
import {
  hasF5Fields,
  NEUTRAL_SLIDE_FILTER,
  slideFilterPreset,
  SLIDE_FILTER_PRESETS,
  type Slide,
  type SlideFilter,
  type SlideFilterPresetId,
  type SlideId,
} from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import { locateSlide, orderedSlideIds } from '../doc/model.ts';
import type { Selection } from '../doc/selection.ts';
import { dependentsOf, editScope, rawSlide, resolvedOf, type EditScope } from '../doc/slide-view.ts';

/** Ajuste fino numérico do filtro (painel e testes). */
export interface FilterNumberField {
  readonly key: 'brightness' | 'contrast' | 'saturate' | 'sepia' | 'grayscale' | 'hueRotate' | 'invert' | 'blur';
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Mostrado em % (fator × 100) ou na unidade. */
  readonly unit: '%' | '°' | 'pt';
}

/** Os 8 ajustes do CSS `filter`, na ordem do render. Faixas = as do validador do formato. */
export const FILTER_NUMBER_FIELDS: readonly FilterNumberField[] = [
  { key: 'brightness', label: 'Brilho', min: 0, max: 3, step: 0.01, unit: '%' },
  { key: 'contrast', label: 'Contraste', min: 0, max: 3, step: 0.01, unit: '%' },
  { key: 'saturate', label: 'Saturação', min: 0, max: 3, step: 0.01, unit: '%' },
  { key: 'sepia', label: 'Sépia', min: 0, max: 1, step: 0.01, unit: '%' },
  { key: 'grayscale', label: 'Tons de Cinza', min: 0, max: 1, step: 0.01, unit: '%' },
  { key: 'hueRotate', label: 'Girar Matiz', min: -180, max: 180, step: 1, unit: '°' },
  { key: 'invert', label: 'Inverter', min: 0, max: 1, step: 0.01, unit: '%' },
  { key: 'blur', label: 'Desfoque', min: 0, max: 20, step: 0.1, unit: 'pt' },
];

/** Os slides que a faixa/painel atinge antes do alcance: a seleção da faixa (ou o atual), sem layouts/HUD. */
export function selectedFilterSlides(doc: EditorDoc | null, selection: Pick<Selection, 'slide' | 'slides'>): SlideId[] {
  if (!doc) return [];
  const ids = selection.slides.length ? selection.slides : selection.slide ? [selection.slide] : [];
  return ids.filter(
    (id, i) =>
      ids.indexOf(id) === i &&
      !id.startsWith('layout:') &&
      !!doc.slides[id] &&
      !doc.project.chapters.some((c) => c.hud?.slide === id),
  );
}

/** O slide é vinculado (F5) ou alguém herda dele: o alcance "Aplicar a" vale. */
export function isLinked(doc: EditorDoc, id: SlideId): boolean {
  const raw = rawSlide(doc, id);
  return (!!raw && hasF5Fields(raw)) || dependentsOf(doc, id).length > 0;
}

/** A base (topo) da sequência de um slide vinculado. */
function familyRoot(doc: EditorDoc, id: SlideId): SlideId {
  // a cadeia do slide visto: `[id, base, base da base, …]` (sem ler os campos crus da F5)
  const chain = resolvedOf(doc, id)?.chain ?? [id];
  for (let i = chain.length - 1; i >= 0; i--) if (doc.slides[chain[i] as SlideId]) return chain[i] as SlideId;
  return id;
}

/** Trecho contíguo da faixa com membros de `members`: só para a frente (`forward`) ou em volta. */
function run(doc: EditorDoc, id: SlideId, members: ReadonlySet<SlideId>, forward: boolean): SlideId[] {
  const order = orderedSlideIds(doc.project);
  const at = order.indexOf(id);
  if (at < 0) return [id];
  let a = at;
  if (!forward) while (a > 0 && members.has(order[a - 1] as SlideId)) a--;
  let b = at;
  while (b + 1 < order.length && members.has(order[b + 1] as SlideId)) b++;
  return order.slice(a, b + 1);
}

/** Slides do alcance a partir de um slide (só os carregados). */
export function scopeSlides(doc: EditorDoc, id: SlideId, scope: EditScope): SlideId[] {
  if (scope === 'here' || !isLinked(doc, id)) return [id];
  if (scope === 'layout') {
    const layout = resolvedOf(doc, id)?.layout?.id;
    if (layout) {
      const out = orderedSlideIds(doc.project).filter(
        (t) => !!doc.slides[t] && resolvedOf(doc, t)?.layout?.id === layout,
      );
      if (out.length) return out;
    }
  }
  const root = familyRoot(doc, id);
  const family = new Set<SlideId>([root, ...dependentsOf(doc, root)]);
  return run(doc, id, family, scope === 'forward').filter((t) => !!doc.slides[t]);
}

/** Alvos de uma mudança no filtro: a seleção estendida pelo alcance "Aplicar a" (sem repetir). */
export function filterTargets(
  doc: EditorDoc | null,
  selection: Pick<Selection, 'slide' | 'slides'>,
  scope: EditScope = editScope(),
): SlideId[] {
  if (!doc) return [];
  const out = new Set<SlideId>();
  for (const id of selectedFilterSlides(doc, selection)) for (const t of scopeSlides(doc, id, scope)) out.add(t);
  return [...out];
}

/** "Aplicar a Todos": o alcance num vinculado (menos "Só nesta fala"); senão o capítulo inteiro (sem o HUD). */
export function applyToAllTargets(
  doc: EditorDoc | null,
  id: SlideId | null,
  scope: EditScope = editScope(),
): SlideId[] {
  if (!doc || !id || !doc.slides[id]) return [];
  if (scope !== 'here' && isLinked(doc, id)) return scopeSlides(doc, id, scope);
  const place = locateSlide(doc.project, id);
  const chapter = place ? doc.project.chapters[place.ci] : null;
  if (!chapter) return [id];
  return chapter.sections.flatMap((s) => s.slides).filter((t) => !!doc.slides[t] && t !== chapter.hud?.slide);
}

/** Filtro gravado no slide (CRU: o filtro é do próprio slide). */
export function slideFilterOf(doc: EditorDoc | null, id: SlideId): SlideFilter | undefined {
  return rawSlide(doc, id)?.filter;
}

/** Valor de um campo como o painel mostra: o do slide, senão o do preset, senão o neutro (sem intensidade). */
export function shownValue<K extends keyof Omit<SlideFilter, 'preset' | 'intensity' | 'scope'>>(
  f: SlideFilter | undefined,
  key: K,
): SlideFilter[K] | (typeof NEUTRAL_SLIDE_FILTER)[K] {
  if (f && f[key] !== undefined) return f[key];
  const p = f?.preset ? slideFilterPreset(f.preset)?.values[key] : undefined;
  if (p !== undefined) return p as SlideFilter[K];
  return NEUTRAL_SLIDE_FILTER[key];
}

/** Rótulo do preset atual ("Memória", "Personalizado", "Nenhum"). */
export function filterLabel(f: SlideFilter | undefined): string {
  if (!f) return 'Nenhum';
  if (f.preset) return slideFilterPreset(f.preset)?.label ?? f.preset;
  return 'Personalizado';
}

/** Entradas da galeria: "Nenhum" + os 14 presets (ordem do formato). */
export const GALLERY: readonly { id: SlideFilterPresetId | null; label: string; hint: string }[] = [
  { id: null, label: 'Nenhum', hint: 'Sem filtro: o slide como foi desenhado.' },
  ...SLIDE_FILTER_PRESETS.map((p) => ({ id: p.id, label: p.label, hint: p.hint })),
];

/** O slide com outro filtro (prévia da galeria, sem tocar no documento). */
export function withFilter(slide: Slide, filter: SlideFilter | null): Slide {
  const { filter: _old, ...rest } = slide;
  return filter ? { ...rest, filter } : rest;
}

/** Valores iguais nos alvos? (controle com valor misto vazio quando diferem) */
export function common<T>(values: readonly T[]): T | undefined {
  if (!values.length) return undefined;
  const first = JSON.stringify(values[0]);
  return values.every((v) => JSON.stringify(v) === first) ? values[0] : undefined;
}
