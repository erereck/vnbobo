/**
 * Efeitos do layout no Slide Mestre (V05): o efeito POR LETRA da máquina de escrever (`custom`) e o das
 * ENTRADAS são escolhidos na MESMA biblioteca do Painel de Animação (`animation/presets.ts`) — o que o
 * resolvedor sintetiza é o mesmo efeito que o autor poria à mão (FORMATO §5.3.3). PURO.
 */
import type { Effect, LayoutEffect, LayoutTypewriter } from '@vnbobo/format';
import { galleryItem, matchPreset, presetByKey } from '../animation/presets.ts';
import { galleryEffect } from '../../templates/layouts.ts';

export interface EffectChoice {
  /** Item da galeria (`entr.fade`…). */
  readonly item: string;
  readonly label: string;
}

/** As entradas da biblioteca que fazem sentido num layout (por letra ou no objeto). */
export const ENTRANCE_CHOICES: readonly EffectChoice[] = [
  'entr.appear',
  'entr.fade',
  'entr.flyIn',
  'entr.zoom',
  'entr.expand',
  'entr.wipe',
  'entr.spinner',
  'entr.ascend',
  'entr.descend',
  'entr.compress',
].map((item) => ({ item, label: galleryItem(item)?.label ?? item }));

/** O que um efeito de layout é na biblioteca (`null` = efeito que a biblioteca não reconhece). */
export interface EffectReading {
  readonly item: string;
  readonly dur: number;
  readonly subtype?: number;
}

const full = (e: LayoutEffect): Effect => ({ ...e, target: { object: 'x' }, start: 'with', delay: 0 });

export function readEffect(e: LayoutEffect | undefined): EffectReading | null {
  if (!e) return null;
  const m = matchPreset(full(e));
  if (!m) return null;
  return {
    item: m.preset.key,
    dur: m.preset.fixedDur ? 0 : m.params.dur,
    ...(m.params.subtype !== undefined ? { subtype: m.params.subtype } : {}),
  };
}

/** Nome do efeito ("Expandir (250 ms)"; "Personalizada" fora da biblioteca). */
export function effectName(e: LayoutEffect | undefined): string {
  const r = readEffect(e);
  if (!r) return 'Personalizada';
  const label = galleryItem(r.item)?.label ?? r.item;
  return presetByKey(r.item)?.fixedDur ? label : `${label} (${r.dur} ms)`;
}

/** Direções (Opções de Efeito) do item, se houver. */
export function directionsOf(item: string) {
  return presetByKey(item)?.directions ?? [];
}

/** Duração padrão de um efeito novo do item. */
export function defaultDurOf(item: string): number {
  return presetByKey(item)?.defaultDur ?? 500;
}

/** Efeito de layout do item com a duração e a direção. */
export function effectFor(item: string, dur: number, subtype?: number): LayoutEffect {
  const p = presetByKey(item);
  const sub = subtype ?? p?.defaultSubtype;
  return galleryEffect(item, p?.fixedDur ? 0 : dur, sub);
}

/** Modo da máquina de escrever na interface: Aparecer, Esmaecer ou um efeito da biblioteca. */
export type LetterMode = 'appear' | 'fade' | { readonly item: string; readonly dur: number; readonly subtype?: number };

export function letterModeOf(tw: LayoutTypewriter): LetterMode {
  if (tw.custom) {
    const r = readEffect(tw.custom);
    return r
      ? { item: r.item, dur: r.dur, ...(r.subtype !== undefined ? { subtype: r.subtype } : {}) }
      : { item: 'entr.appear', dur: 0 };
  }
  return tw.effect === 'fade' ? 'fade' : 'appear';
}

/** A máquina de escrever com o modo trocado (mantém velocidade e atraso). */
export function withLetterMode(tw: LayoutTypewriter, mode: LetterMode): LayoutTypewriter {
  const base: LayoutTypewriter = { letterMs: tw.letterMs, ...(tw.delayMs ? { delayMs: tw.delayMs } : {}) };
  if (mode === 'appear') return base;
  if (mode === 'fade') return { ...base, effect: 'fade', ...(tw.fadeMs ? { fadeMs: tw.fadeMs } : {}) };
  return { ...base, custom: effectFor(mode.item, mode.dur, mode.subtype) };
}
