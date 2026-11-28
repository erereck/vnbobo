/**
 * V08 (f) — o que o teste (`test/v08-salve.test.ts`) e o roteiro do Edge (`e2e/V08-salve.ts`) conferem IGUAL numa cópia
 * do Salve: achar o kit da caixa padrão num slide (o que a pessoa seleciona) e comparar o palco RESOLVIDO de cada fala
 * nova com o do slide do Ato II, objeto a objeto, a menos do texto (DECISOES #19: lugar, tamanho, cores, fontes e a
 * animação pela biblioteca de efeitos — nada de pixel). Nada do jogo aqui: o kit é DESCOBERTO pelos papéis do texto
 * (`text.role`, I01) e pela animação (Expandir por letra + o "Z" esmaecendo depois).
 */
import type { Effect, LayoutDef, SceneObject, ShapeObject, Slide, SlideId } from '@vnbobo/format';
import { matchPreset } from '../src/animation/presets.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { resolvedOf, viewSlide } from '../src/doc/slide-view.ts';

export const effectsOf = (s: Slide): Effect[] => s.timeline?.main.flatMap((g) => g.effects) ?? [];
const textOf = (o: SceneObject | undefined): string =>
  o?.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';
const isImageFill = (o: SceneObject): boolean => o.kind === 'shape' && o.fill.type === 'image';

export interface SalveKit {
  /** Caixa, retrato, nome, fala e o "Z" (nesta ordem). */
  readonly ids: readonly string[];
  readonly box: string;
  readonly portrait: string;
  readonly dialogue: string;
  readonly speaker: string;
  readonly z: string;
}

/** O kit da caixa padrão do Salve num slide (o que a pessoa seleciona): caixa, retrato, nome, fala e o "Z". */
export function salveKit(s: Slide): SalveKit | null {
  if (s.inherits) return null;
  const top = s.objects;
  const dialogue = top.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
  const speaker = top.find((o) => o.kind === 'shape' && o.text?.role === 'speaker');
  const portrait = top.find(isImageFill);
  if (!dialogue || !speaker || !portrait) return null;
  const fx = effectsOf(s);
  const tw = fx.find((e) => e.target.object === dialogue.id && e.iterate?.type === 'letter' && e.presetId === 55);
  const z = tw ? fx[fx.indexOf(tw) + 1] : undefined;
  if (!tw || !z || z.start !== 'after' || z.presetId !== 10) return null;
  const cx = dialogue.x + dialogue.w / 2;
  const cy = dialogue.y + dialogue.h / 2;
  const box = top.find(
    (o) =>
      o.kind === 'shape' &&
      !textOf(o) &&
      !isImageFill(o) &&
      o.x <= cx &&
      o.x + o.w >= cx &&
      o.y <= cy &&
      o.y + o.h >= cy,
  );
  if (!box || !top.some((o) => o.id === z.target.object)) return null;
  return {
    ids: [box.id, portrait.id, speaker.id, dialogue.id, z.target.object],
    box: box.id,
    portrait: portrait.id,
    dialogue: dialogue.id,
    speaker: speaker.id,
    z: z.target.object,
  };
}

/** A "assinatura" visual de uma peça: lugar, tamanho, preenchimento, contorno, fonte/tamanho/cor/negrito do texto. */
export function look(o: SceneObject, opts: { height?: boolean } = {}): unknown {
  const s = o as ShapeObject;
  const run0 = s.text?.paragraphs[0]?.runs[0];
  return {
    kind: o.kind,
    x: Math.round(o.x),
    y: Math.round(o.y),
    w: Math.round(o.w),
    ...(opts.height === false ? {} : { h: Math.round(o.h) }),
    fill: s.fill?.type === 'image' ? 'image' : (s.fill ?? null),
    line: s.line ?? null,
    font: run0 ? { font: run0.font, size: run0.size, bold: !!run0.bold } : null,
    geometry: s.geometry ?? null,
  };
}

/** Efeito → (efeito da biblioteca, duração, por letra, intervalo) — a animação sem pixel (DECISOES #19). */
export function anim(e: Effect | undefined): unknown {
  if (!e) return null;
  const m = matchPreset({ ...e, target: { object: 'x' } });
  const dur = m?.params.dur ?? null;
  // o intervalo por letra em ms (o PowerPoint grava "10 % da duração"; o layout grava os ms — o MESMO tempo)
  const it = e.iterate;
  const every =
    it?.interval && 'fraction' in it.interval
      ? Math.round(it.interval.fraction * (dur ?? 0))
      : (it?.interval as { ms?: number } | undefined)?.ms;
  return {
    preset: m?.preset.key ?? `${e.presetId}/${e.presetSubtype}`,
    dur,
    letter: it ? { type: it.type, everyMs: every ?? null } : null,
  };
}

export interface KitComparison {
  /** Diferenças (vaga, lugar, cores, fonte, animação) entre o palco de cada fala e o do modelo. */
  readonly mismatches: string[];
  /** Falas (fora a 1ª, a base da cena) com objetos de palco PRÓPRIOS (= copiados). */
  readonly copied: SlideId[];
  /** Falas sem falante no resolvido. */
  readonly noSpeaker: SlideId[];
}

/**
 * Compara o palco RESOLVIDO de cada fala com o do slide do Ato II (`model`), vaga a vaga, a menos do texto: a caixa de
 * TEXTO cresce com o texto no PowerPoint (só a largura conta); o nome e o retrato dependem do falante (cor da tinta,
 * imagem) — o resto é igual; a animação = Expandir por letra na fala e o "Z" esmaecendo depois (efeito, duração,
 * letra). `base` = a 1ª fala da cena (pode ter objetos próprios: o sprite).
 */
export function compareWithModel(
  doc: EditorDoc,
  model: Slide,
  kit: SalveKit,
  layout: LayoutDef,
  lines: readonly SlideId[],
  base: SlideId,
): KitComparison {
  const roleObj = (role: string): string => layout.slots?.find((s) => s.role === role)?.object as string;
  const fromKit: Record<string, string> = {
    box: kit.box,
    portrait: kit.portrait,
    speaker: kit.speaker,
    dialogue: kit.dialogue,
    advance: kit.z,
  };
  const modelObj = (id: string) => model.objects.find((o) => o.id === id) as SceneObject;
  const modelFx = effectsOf(model);
  const want = JSON.stringify([
    anim(modelFx.find((e) => e.target.object === kit.dialogue && e.iterate?.type === 'letter')),
    anim(modelFx.find((e) => e.target.object === kit.z)),
  ]);
  const mismatches: string[] = [];
  const copied: SlideId[] = [];
  const noSpeaker: SlideId[] = [];
  for (const id of lines) {
    const raw = doc.slides[id] as Slide;
    if (id !== base && raw.objects.length) copied.push(id);
    const r = resolvedOf(doc, id);
    const seen = viewSlide(doc, id);
    if (!r || !seen) {
      mismatches.push(`${id}: não resolve`);
      continue;
    }
    if (!r.line?.speaker) noSpeaker.push(id);
    for (const [role, src] of Object.entries(fromKit)) {
      const mine = seen.objects.find((o) => o.id === roleObj(role));
      if (!mine) {
        mismatches.push(`${id}: sem a vaga ${role}`);
        continue;
      }
      const a = look(modelObj(src), { height: role !== 'dialogue' });
      const b = look(mine, { height: role !== 'dialogue' });
      const strip = (x: unknown): unknown =>
        role === 'speaker' || role === 'portrait' ? { ...(x as object), fill: null, line: null } : x;
      if (JSON.stringify(strip(a)) !== JSON.stringify(strip(b)))
        mismatches.push(`${id} ${role}: ${JSON.stringify(b)} ≠ ${JSON.stringify(a)}`);
    }
    const fx = effectsOf(seen);
    const tw = fx.find((e) => e.target.object === roleObj('dialogue') && e.iterate?.type === 'letter');
    const z = fx.find((e) => e.target.object === roleObj('advance'));
    const got = JSON.stringify([anim(tw), anim(z)]);
    if (got !== want) mismatches.push(`${id} animação: ${got} ≠ ${want}`);
  }
  return { mismatches, copied, noSpeaker };
}
