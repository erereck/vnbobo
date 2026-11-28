/**
 * PE29 (ROTEIRO v0.6): `palco*.json > retrato` (`{ "encaixe": "cobrir" | "conter" }`, `true` = cobrir) → a vaga
 * `portrait` com `fit` nos layouts padrão `fala` e `pensamento` (o texto passa para a direita dela) e
 * `AssetEntry.focus` (x = centro da arte útil, y = a linha dos olhos) SÓ nos retratos mostrados numa vaga `cover`.
 * O resolvedor do formato encaixa a imagem sem distorcer; `[sem-retrato]` continua escondendo. Roteiro SINTÉTICO.
 */
import { resolveSlide, type Project, type SceneObject, type SectionFile, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type StageConfig } from '../src/index.ts';
import { portraitFitOf, portraitFocus } from '../src/screens-config.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENE =
  '@cena um\n@fundo fundo_a\nANA (neutra): Oi, tudo bem?\n@layout pensamento\nANA (sorriso): Penso, logo existo.\n@layout padrao\nANA [sem-retrato]: Sem retrato aqui.\n> Narração sem falante.\n';
const ALIASES = ['fundo_a', 'ana_neutra', 'ana_sorriso'];

const compile = (stage?: StageConfig): CompileResult =>
  compileScreenplay(miniInput({ 'um.vnr': SCENE }, { aliases: ALIASES, extra: stage ? { stage: [stage] } : {} }));

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides) as Slide[];
const assetOf = (r: CompileResult, alias: string): string =>
  Object.entries(r.project.assets).find(([, a]) => a.originalName === `${alias}.png`)?.[0] as string;

/** O retrato resolvido do slide (`ctx` = o próprio projeto, como no runtime). */
function portraitOf(project: Project, sections: readonly SectionFile[], slide: Slide): SceneObject | undefined {
  const all = new Map(sections.flatMap((s) => s.slides).map((s) => [s.id, s as Slide]));
  const res = resolveSlide(project, slide.id, (id) => all.get(id));
  return res.slide.objects.find((o) => o.name === 'Retrato');
}

/** Proporção VISÍVEL da imagem dentro da caixa (largura/altura do pedaço da imagem que aparece). */
function visibleRatio(o: SceneObject, img: { w: number; h: number }): number {
  const fill = (o as { fill?: { type: string; image?: { crop?: { l: number; t: number; r: number; b: number } } } })
    .fill;
  const c = fill?.image?.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  return (img.w * (1 - c.l - c.r)) / (img.h * (1 - c.t - c.b));
}

describe('PE29 — retrato na placa sem distorcer', () => {
  it('cobrir: vaga portrait cover em fala e pensamento (não na narração); 0 erro; formato válido', () => {
    const r = compile({ retrato: { encaixe: 'cobrir' } });
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const slots = Object.fromEntries(
      (r.project.layouts ?? []).map((l) => [l.id, l.slots?.filter((s) => s.role === 'portrait') ?? []]),
    );
    expect(slots['fala']).toEqual([{ role: 'portrait', object: 'layout:fala/5', fit: 'cover' }]);
    expect(slots['pensamento']).toEqual([{ role: 'portrait', object: 'layout:pensamento/5', fit: 'cover' }]);
    expect(slots['narracao']).toEqual([]);
    // o texto da fala começa depois do retrato
    const fala = (r.project.layouts ?? []).find((l) => l.id === 'fala');
    const text = fala?.objects?.find((o) => o.id === 'layout:fala/2');
    const portrait = fala?.objects?.find((o) => o.id === 'layout:fala/5');
    expect((text?.x ?? 0) >= (portrait?.x ?? 0) + (portrait?.w ?? 0)).toBe(true);
  });

  it('focus só nos retratos mostrados numa vaga cover: x = centro da arte útil, y = olhos/altura', () => {
    const r = compile({ retrato: true });
    // miniInput: 800 × 1000, arte útil [200, 100, 400, 900], olhos padrão = 100 + 900 × 0,2 = 280
    expect(r.project.assets[assetOf(r, 'ana_neutra')]?.focus).toEqual({ x: 0.5, y: 0.28 });
    expect(r.project.assets[assetOf(r, 'ana_sorriso')]?.focus).toEqual({ x: 0.5, y: 0.28 });
    expect(r.project.assets[assetOf(r, 'fundo_a')]?.focus).toBeUndefined();
    expect(portraitFocus({ w: 1000, h: 2000, art: { x: 100, w: 300 }, eyes: 500 })).toEqual({ x: 0.25, y: 0.25 });
  });

  it('resolveSlide: crop com a proporção visível = a da caixa (±1 %) em cobrir e conter; [sem-retrato] esconde', () => {
    for (const encaixe of ['cobrir', 'conter'] as const) {
      const r = compile({ retrato: { encaixe } });
      const [s1, s2, s3] = slidesOf(r);
      for (const s of [s1, s2] as Slide[]) {
        const o = portraitOf(r.project, r.sections, s) as SceneObject;
        expect(o.hidden).not.toBe(true);
        const crop = (o as unknown as { fill: { image: { crop: Record<string, number> } } }).fill.image.crop;
        expect(crop).toBeDefined();
        if (encaixe === 'conter') expect(Math.min(crop.l!, crop.t!, crop.r!, crop.b!)).toBeLessThan(0);
        else expect(Math.min(crop.l!, crop.t!, crop.r!, crop.b!)).toBeGreaterThanOrEqual(0);
        const ratio = visibleRatio(o, { w: 800, h: 1000 });
        expect(Math.abs(ratio / (o.w / o.h) - 1)).toBeLessThan(0.01);
      }
      expect(portraitOf(r.project, r.sections, s3 as Slide)?.hidden).toBe(true);
    }
  });

  it('cobrir: o recorte vertical se centra nos olhos (o topo da imagem corta menos que o pé)', () => {
    const r = compile({ retrato: { encaixe: 'cobrir' } });
    const o = portraitOf(r.project, r.sections, slidesOf(r)[0] as Slide) as SceneObject;
    const crop = (o as unknown as { fill: { image: { crop: { t: number; b: number } } } }).fill.image.crop;
    // caixa quadrada sobre 800 × 1000: vê-se 80 % da altura; o centro em 0,28 → t = 0, b = 0,2
    expect(crop.t).toBeCloseTo(0, 6);
    expect(crop.b).toBeCloseTo(0.2, 6);
  });

  it('sem a chave (e com false): os layouts de antes, sem vaga e sem focus — os mesmos bytes', () => {
    const base = compile();
    const off = compile({ retrato: false });
    expect(JSON.stringify(off.project)).toBe(JSON.stringify(base.project));
    expect((base.project.layouts ?? []).every((l) => !l.slots?.some((s) => s.role === 'portrait'))).toBe(true);
    expect(Object.values(base.project.assets).every((a) => a.focus === undefined)).toBe(true);
  });

  it('valor inválido: aviso dados.palco e sem retrato', () => {
    const warns: string[] = [];
    expect(portraitFitOf({ encaixe: 'esticar' }, (m) => warns.push(m))).toBeUndefined();
    expect(portraitFitOf('sim', (m) => warns.push(m))).toBeUndefined();
    expect(warns).toHaveLength(2);
    expect(portraitFitOf({}, () => undefined)).toBe('cover');
    // chave errada dentro de retrato: aviso com "quis dizer" (não some calada); comentário `_x` calado
    const typo: string[] = [];
    expect(portraitFitOf({ encaixar: 'conter', _nota: 1 }, (m) => typo.push(m))).toBe('cover');
    expect(typo).toEqual([expect.stringMatching(/retrato\.encaixar.*quis dizer "encaixe"/)]);
    expect(portraitFitOf({ encaixe: 'conter', _nota: 1 }, (m) => typo.push(m))).toBe('contain');
    expect(typo).toHaveLength(1);
    const r = compile({ retrato: { encaixe: 'esticar' } });
    expect(r.diagnostics.filter((d) => d.code === 'dados.palco').map((d) => d.severity)).toEqual(['warning']);
    expect((r.project.layouts ?? []).every((l) => !l.slots?.some((s) => s.role === 'portrait'))).toBe(true);
  });
});
