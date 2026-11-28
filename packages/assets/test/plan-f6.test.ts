/**
 * L04-B (F6) — o plano de imagens com a lógica da F6 (FORMATO §5.9.5; F6_DESENHO §D2.4: "a MESMA norma do `setImage
 * {assetExpr}`"): o objeto com "Trocar imagem conforme…" (`ImageObject.imageExpr`) e os `setImage` das Regras do
 * Capítulo (`Chapter.watches`) entram na 2ª passada — qualquer imagem do projeto pode aparecer na caixa do alvo, e a
 * variante sai grande o bastante para ela. Projetos SINTÉTICOS (helpers) e a fixture `logic` do formato (lida e
 * enriquecida EM MEMÓRIA com imagens sintéticas) — nada dos jogos. pt → px = ×2 (palco 960 → 1920).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type Chapter,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { planImages, planImageVariants } from '../src/plan.ts';
import { assetEntry, slide, syntheticProject } from './helpers.ts';

const LOGIC = join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'logic');

const img = (id: string, asset: string, x: Record<string, unknown> = {}) =>
  ({ id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 50, image: { asset }, ...x }) as never;

const sizes = (project: Project, sections: SectionFile[]): Record<string, { w: number; h: number }> =>
  Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));

/** A fixture `logic` como o build a lê (com a guarda da engine), com imagens sintéticas a mais. */
function loadLogic(): { project: Project; sections: SectionFile[] } {
  const pv = validateProject(JSON.parse(readFileSync(join(LOGIC, 'project.json'), 'utf8')), ENGINE_ACCEPT);
  if (!pv.ok) throw new Error(`fixture logic: project.json inválido: ${pv.errors[0]?.message}`);
  const sections: SectionFile[] = [];
  for (const ch of pv.value.chapters)
    for (const s of ch.sections) {
      const sv = validateSectionFile(JSON.parse(readFileSync(join(LOGIC, s.file), 'utf8')), ENGINE_ACCEPT);
      if (!sv.ok) throw new Error(`fixture logic: ${s.file} inválido: ${sv.errors[0]?.message}`);
      sections.push(sv.value);
    }
  return { project: pv.value, sections };
}

describe('plano de imagens com a lógica da F6 (L04-B)', () => {
  it('objeto com imageExpr: TODAS as imagens com pelo menos a caixa dele (como o alvo de setImage {assetExpr})', () => {
    const assets = {
      a: assetEntry('a', { w: 4000, h: 4000 }),
      b: assetEntry('b', { w: 4000, h: 4000 }),
      c: assetEntry('c', { w: 4000, h: 4000 }),
    };
    const casa = img('c.s1/1', 'a', { w: 300, h: 200, imageExpr: 'table("itens", at(Itens, 0), "imagem")' });
    const s1 = slide('c.s1', [casa, img('c.s1/2', 'b', { w: 10, h: 10 })] as never);
    const { project, sections } = syntheticProject(assets, [s1]);
    // b aparece pequena (10 × 10) no slide, mas pode aparecer na casa (300 × 200 pt → 600 × 400 px); c só por expressão
    expect(sizes(project, sections)).toEqual({
      a: { w: 600, h: 400 },
      b: { w: 600, h: 400 },
      c: { w: 1920, h: 1080 }, // sem uso em slide: o palco inteiro (maior que a casa)
    });
    // a MESMA caixa que um setImage {assetExpr} com a casa de alvo daria (a norma é uma só)
    const viaSet = slide('c.s1', [
      img('c.s1/1', 'a', { w: 300, h: 200, on: { click: [{ do: 'setImage', target: 'c.s1/1', assetExpr: '"b"' }] } }),
      img('c.s1/2', 'b', { w: 10, h: 10 }),
    ] as never);
    const set = syntheticProject(assets, [viaSet]);
    expect(sizes(set.project, set.sections)).toEqual(sizes(project, sections));
  });

  it('imageExpr num objeto do LAYOUT também vale; sem imageExpr nada muda', () => {
    const assets = { a: assetEntry('a', { w: 4000, h: 4000 }), b: assetEntry('b', { w: 4000, h: 4000 }) };
    const s1 = slide('c.s1', [img('c.s1/1', 'a', { w: 100, h: 50 })] as never);
    const base = syntheticProject(assets, [s1]);
    const before = sizes(base.project, base.sections);
    // sem F6: a não-usada sai com o palco inteiro, a usada com a sua caixa
    expect(before).toEqual({ a: { w: 200, h: 100 }, b: { w: 1920, h: 1080 } });
    // um objeto de layout com imageExpr (a vaga de um retrato calculado): a caixa dele vale para todas
    const withLayout = structuredClone(base.project);
    withLayout.layouts = [
      { id: 'l1', name: 'L', objects: [img('l1/1', 'a', { w: 400, h: 300, imageExpr: '"b"' })] } as never,
    ];
    expect(sizes(withLayout, base.sections)).toEqual({ a: { w: 800, h: 600 }, b: { w: 1920, h: 1080 } });
  });

  it('fixture logic: as casas do Inventário (imageExpr) e a Regra do Capítulo com setImage {assetExpr} (o caso da L00)', () => {
    const { project, sections } = loadLogic();
    const main = sections[0] as SectionFile;
    // duas imagens SINTÉTICAS a mais, usadas PEQUENAS (10 × 10 pt → 20 × 20 px) num slide sem expressão
    const extra = ['f6a0000000000001', 'f6a0000000000002'];
    for (const id of extra) project.assets[id] = assetEntry(id, { w: 4000, h: 4000 });
    main.slides
      .find((s) => s.id === 'jogo.s5')!
      .objects.push(...extra.map((id, i) => img(`jogo.s5/${90 + i}`, id, { w: 10, h: 10 })));
    const px = (p: ReturnType<typeof planImages>, key: string) => p.requests.find((r) => r.key === key)?.maxPx;
    // como está: as 3 casas da Mochila (200 × 200 pt, "Trocar imagem conforme…") → toda imagem cabe nelas
    const asIs = planImages(project, sections);
    for (const id of extra) expect(px(asIs, id)).toEqual({ w: 400, h: 400 });
    // sem as casas (sem imageExpr): só o uso pequeno
    const plain = structuredClone(sections);
    for (const o of plain[0]!.slides.find((s) => s.id === 'jogo.s9')!.objects)
      if (o.kind === 'image') delete o.imageExpr;
    for (const id of extra) expect(px(planImages(project, plain), id)).toEqual({ w: 20, h: 20 });
    // + a Regra do Capítulo da L00: setImage {target jogo.s3/1 (o Mapa, 120 × 120 pt), assetExpr 'str(Placar)'}
    const ch = project.chapters[0] as Chapter;
    ch.watches = [
      ...(ch.watches ?? []),
      {
        id: 'cw-img',
        when: 'Placar >= 1',
        actions: [{ do: 'setImage', target: 'jogo.s3/1', assetExpr: 'str(Placar)' }],
      },
    ];
    const withRule = planImages(project, plain);
    for (const id of extra) expect(px(withRule, id)).toEqual({ w: 240, h: 240 });
    // a regra com asset LITERAL: a caixa do alvo só para aquele asset
    ch.watches = [
      { id: 'cw-lit', when: 'Placar >= 1', actions: [{ do: 'setImage', target: 'jogo.s3/1', asset: extra[0]! }] },
    ];
    const lit = planImages(project, plain);
    expect(px(lit, extra[0]!)).toEqual({ w: 240, h: 240 });
    expect(px(lit, extra[1]!)).toEqual({ w: 20, h: 20 });
  });

  it('projeto sem nada da F6 = o MESMO plano (o caminho dos 3 jogos)', () => {
    const assets = { a: assetEntry('a', { w: 4000, h: 4000 }), b: assetEntry('b', { w: 4000, h: 4000 }) };
    const s1 = slide('c.s1', [
      img('c.s1/1', 'a', { w: 300, h: 200, on: { click: [{ do: 'setImage', target: 'c.s1/1', asset: 'b' }] } }),
    ] as never);
    const { project, sections } = syntheticProject(assets, [s1]);
    const plain = planImages(project, sections);
    // capítulo com Regras SEM setImage: nada muda
    const withRules = structuredClone(project);
    (withRules.chapters[0] as Chapter).watches = [{ id: 'w', when: 'x > 1', actions: [{ do: 'next' }] }];
    expect(planImages(withRules, sections)).toEqual(plain);
  });
});
