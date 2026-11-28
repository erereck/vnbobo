/**
 * Painel de Animação — a linha FIXA "Máquina de escrever do layout" (V02 — EDITOR §12.1, ponto de
 * extensão do arquiteto do editor em `ext.ts`): num slide com layout de jogo, o resolvedor ACRESCENTA ao
 * slide visto a máquina de escrever da vaga da fala, as entradas do layout e o "aparecer" do ▶. Elas
 * aparecem aqui numa seção fixa (com cadeado: não se selecionam, arrastam nem apagam) com o botão
 * "Editar no Slide Mestre" (`view.master`, V05); a lista EDITÁVEL é a timeline CRUA do slide
 * (`timelineSlide`: objetos vistos + timeline do próprio slide). Animações da base não aparecem nos
 * vinculados (não herdam — FORMATO §5.3.1).
 */
import type { Effect, Slide } from '@vnbobo/format';
import { rawSlide, resolvedOf, timelineSlide } from '../../doc/slide-view.ts';
import type { AnimationFixedRow, AnimationFixedSection, AnimationPaneExtension, AnimationRowsContext } from './ext.ts';
import { animationSections } from './model.ts';

/** Os efeitos que o resolvedor sintetizou (o começo do 1º grupo automático do visto). */
export function synthesizedEffects(viewed: Slide, raw: Slide | null): Effect[] {
  const first = viewed.timeline?.main[0];
  if (!first || viewed.timeline === raw?.timeline) return [];
  const rawFirst = raw?.timeline?.main[0];
  const n = rawFirst?.trigger === 'auto' ? first.effects.length - rawFirst.effects.length : first.effects.length;
  return first.effects.slice(0, Math.max(0, n));
}

function fixed(ctx: AnimationRowsContext): AnimationFixedSection | null {
  const r = resolvedOf(ctx.doc, ctx.slideId);
  if (!r?.layout) return null;
  const effects = synthesizedEffects(ctx.viewed, rawSlide(ctx.doc, ctx.slideId));
  if (!effects.length) return null;
  const layout = r.layout;
  const dialogue = layout.slots?.find((s) => s.role === 'dialogue')?.object;
  // as linhas com o MESMO desenho das outras: um slide de mentira só com os efeitos sintetizados
  const probe: Slide = { ...ctx.viewed, timeline: { main: [{ trigger: 'auto', effects }] } };
  const rows = animationSections(probe)[0]?.rows ?? [];
  const tip = `Do layout "${layout.name}" — muda-se no Slide Mestre (vale para todas as falas com ele).`;
  const out: AnimationFixedRow[] = rows.map((row, i) => {
    const e = effects[i] as Effect;
    const typewriter =
      !!e.iterate &&
      (e.target.object === dialogue || r.layoutObjects.has(e.target.object)) &&
      i === firstTypewriter(effects);
    return {
      key: typewriter ? 'typewriter' : `layout:${i}:${e.target.object}`,
      family: row.family,
      objectName: row.objectName,
      label: typewriter ? `Máquina de escrever (por letra, ${layout.typewriter?.letterMs ?? '?'} ms)` : row.label,
      start: row.start,
      end: row.end,
      tip,
    };
  });
  return {
    title: `Do layout: ${layout.name}`,
    rows: out,
    placement: 'start',
    command: { id: 'view.master', label: 'Editar no Slide Mestre' },
  };
}

function firstTypewriter(effects: readonly Effect[]): number {
  return effects.findIndex((e) => !!e.iterate);
}

export const ANIMATION_EXTENSIONS: readonly AnimationPaneExtension[] = [
  {
    id: 'layout.typewriter',
    order: 10,
    fixed,
    // a lista EDITÁVEL é a timeline do próprio slide (a sintetizada fica só na seção fixa)
    timelineSlide: (doc, slideId) => timelineSlide(doc, slideId),
  },
];
