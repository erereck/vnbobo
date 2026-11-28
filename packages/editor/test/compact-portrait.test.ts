// @vitest-environment node
/**
 * V07 — a VAGA DE RETRATO com o quadro do modelo (`src/compact/detect.ts` `portraitAsset`): desde a W9 o resolvedor
 * troca SÓ a imagem da vaga e mantém o quadro do modelo (`mode`, `stretchInsets`, `tile`, `rotateWithShape`; `alpha`/
 * `colorOps` da imagem — FORMATO §5.3.3, pedido 1 da V07a). Um ícone com o MESMO quadro do retrato modelo vira vaga;
 * recortado, ou com outro quadro, fica no palco do slide. Projeto SINTÉTICO (nada dos jogos): o retrato é uma FORMA
 * com preenchimento de imagem e deslocamentos do esticar inventados.
 */
import { createSlideResolver, forEachObject, type SceneObject, type ShapeObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { detectCompaction, mergedWorldTargets, verifyProposal } from '../src/compact/detect.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { CHAPTER, SPEAKERS, vnDoc, type SlideSpec } from './compact-detect-support.ts';
import { expectDocSound } from './compact-support.ts';

const INSETS = { l: -0.07, t: -0.07, r: -0.07, b: 0 };

const SPECS: SlideSpec[] = [
  { kind: 'beat' },
  { speaker: 'Ana', text: 'Um.', icon: true },
  { speaker: 'Beto', text: 'Dois.', icon: true },
  { speaker: 'Ana', text: 'Três.', icon: true },
  { speaker: 'Beto', text: 'Quatro.', icon: true },
  { speaker: 'Ana', text: 'Cinco.', icon: true },
];

/** Os ícones do kit (`…/13`) como FORMA com a imagem esticada e deslocamentos (o retrato do jogo de origem). */
function framedIcons(doc: EditorDoc, insets: (n: number) => typeof INSETS | undefined): EditorDoc {
  const slides: Record<string, Slide> = { ...doc.slides };
  let n = 0;
  for (const [id, s] of Object.entries(doc.slides)) {
    const objects = s.objects.map((o): SceneObject => {
      if (o.kind !== 'image' || !o.id.endsWith('/13')) return o;
      const ins = insets(n++);
      const shape: ShapeObject = {
        id: o.id,
        name: o.name,
        kind: 'shape',
        x: o.x,
        y: o.y,
        w: o.w,
        h: o.h,
        geometry: { preset: 'ellipse' },
        fill: {
          type: 'image',
          image: { asset: o.image.asset },
          mode: 'stretch',
          ...(ins ? { stretchInsets: ins } : {}),
        },
        ...(o.origin ? { origin: o.origin } : {}),
      };
      return shape;
    });
    slides[id] = { ...s, objects };
  }
  return createDoc(doc.project, sectionFiles({ ...doc, slides }));
}

const portraitOf = (s: Slide): ShapeObject | undefined => {
  let out: ShapeObject | undefined;
  forEachObject(s.objects, (o) => {
    if (o.kind === 'shape' && o.fill.type === 'image' && o.id.startsWith('layout:')) out = o;
  });
  return out;
};

describe('V07 — vaga de retrato com o quadro do modelo', () => {
  it('ícones com o MESMO quadro (deslocamentos do esticar) viram a vaga; o resolvido mantém o quadro e troca a imagem', () => {
    const doc = framedIcons(vnDoc(SPECS), () => INSETS);
    const p = detectCompaction(doc);
    const layout = p.layouts[0]?.layout;
    expect(layout?.slots?.map((s) => s.role)).toContain('portrait');
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(mergedWorldTargets(doc, p)).toEqual([]);
    const slides: Record<string, Slide> = { ...doc.slides };
    for (const s of p.slides) slides[s.id] = s.slide;
    const after: EditorDoc = { ...doc, project: p.project, slides };
    expectDocSound(after, 'retrato');
    const ctx = { stage: p.project.stage, characters: p.project.characters, layouts: p.project.layouts };
    const r = createSlideResolver((id) => after.slides[id]);
    const ana = portraitOf(r.resolve(ctx, `${CHAPTER}.s4`).slide);
    const beto = portraitOf(r.resolve(ctx, `${CHAPTER}.s5`).slide);
    expect(ana?.fill).toEqual({
      type: 'image',
      image: { asset: SPEAKERS.Ana.icon },
      mode: 'stretch',
      stretchInsets: INSETS,
    });
    expect(beto?.fill).toEqual({
      type: 'image',
      image: { asset: SPEAKERS.Beto.icon },
      mode: 'stretch',
      stretchInsets: INSETS,
    });
    // os personagens ganharam o retrato (trocar o falante troca o retrato sozinho)
    expect(p.characters.find((c) => c.character.name === 'Ana')?.character.icon).toBe(SPEAKERS.Ana.icon);
  });

  it('um ícone com OUTRO quadro fica no palco do slide (a vaga não o reproduz); o palco continua igual', () => {
    // 1 ícone em 11 com outro quadro: a vaga continua (≥ 90 % reproduzidos), ele fica no palco
    const more: SlideSpec[] = [6, 7, 8, 9, 10, 11].map((k) => ({
      speaker: k % 2 ? 'Ana' : 'Beto',
      text: `Fala ${k}.`,
      icon: true,
    }));
    const doc = framedIcons(vnDoc([...SPECS, ...more]), (n) => (n === 5 ? { l: -0.2, t: 0, r: 0, b: 0 } : INSETS));
    const p = detectCompaction(doc);
    expect(p.layouts[0]?.layout.slots?.map((s) => s.role)).toContain('portrait');
    expect(verifyProposal(doc, p)).toEqual([]);
    const six = p.slides.find((s) => s.id === `${CHAPTER}.s7`);
    if (six) expect(Object.keys(six.merged)).not.toContain(`${CHAPTER}.s7/13`);
  });

  it('quadros diferentes na maioria: sem vaga de retrato (os ícones ficam no palco)', () => {
    const doc = framedIcons(vnDoc(SPECS), (n) => ({ l: -0.01 * (n + 1), t: 0, r: 0, b: 0 }));
    const p = detectCompaction(doc);
    for (const l of p.layouts) expect(l.layout.slots?.map((s) => s.role)).not.toContain('portrait');
    expect(verifyProposal(doc, p)).toEqual([]);
  });
});
