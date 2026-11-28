/**
 * P04 (F5 — slide vinculado): o plano de imagens sobre o slide RESOLVIDO (FORMATO §5.3.7). Fixture
 * SINTÉTICA `vn` do formato (lida e enriquecida EM MEMÓRIA com imagens sintéticas por personagem e
 * poses sobrescritas) — nada dos jogos. pt → px = ×2 (palco 960 → 1920; `zoomFactor` 1).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  validateProject,
  validateSectionFile,
  type AssetEntry,
  type Character,
  type LayoutEffect,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { planImageVariants, planImages } from '../src/index.ts';

const VN = join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'vn');
const FIXTURE_ASSET = 'b0bddbff73a4d537';

function loadVn(): { project: Project; sections: SectionFile[] } {
  const pv = validateProject(JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')));
  if (!pv.ok) throw new Error('fixture vn: project.json inválido');
  const sv = validateSectionFile(JSON.parse(readFileSync(join(VN, 'chapters/cena/main.json'), 'utf8')), {
    f5: 'accept',
  });
  if (!sv.ok) throw new Error('fixture vn: seção inválida');
  return { project: pv.value, sections: [sv.value] };
}

const entry = (w: number, h: number): AssetEntry => ({
  kind: 'image',
  mime: 'image/png',
  file: 'assets/x.png',
  bytes: 100,
  w,
  h,
  hasAlpha: false,
  originalName: 'x.png',
  origin: [],
});

const A = {
  spriteA: 'f5a0000000000001',
  spriteB: 'f5a0000000000002',
  pose: 'f5a0000000000003',
  iconA: 'f5a0000000000004',
  feliz: 'f5a0000000000005',
  bravo: 'f5a0000000000006',
  iconB: 'f5a0000000000007',
} as const;

/** A fixture `vn` com imagens próprias: sprites do palco, Pose ▾ na fala 2, w/h dobrados no passo 4. */
function enriched(): { project: Project; sections: SectionFile[] } {
  const { project, sections } = loadVn();
  for (const [k, id] of Object.entries(A))
    project.assets[id] = k.startsWith('sprite') || k === 'pose' ? entry(800, 1500) : entry(512, 512);
  const chars = project.characters as Character[];
  const ana = chars.find((c) => c.id === 'ana') as Character;
  ana.icon = A.iconA;
  ana.sprites = { feliz: A.feliz, 'ep2/bravo': A.bravo };
  (chars.find((c) => c.id === 'beto') as Character).icon = A.iconB;
  const byId = new Map(sections[0]!.slides.map((s) => [s.id, s]));
  for (const o of (byId.get('cena.s1') as Slide).objects)
    if (o.kind === 'image') o.image = { asset: o.id === 'cena.s1/2' ? A.spriteA : A.spriteB };
  (byId.get('cena.s2') as Slide).overrides = { 'cena.s1/2': { flipH: true, image: { asset: A.pose } } };
  (byId.get('cena.s4') as Slide).overrides = { 'cena.s1/2': { x: 320, w: 320, h: 600 } };
  return { project, sections };
}

const sizes = (p: ReturnType<typeof planImages>): Record<string, { w: number; h: number }> =>
  Object.fromEntries(p.requests.map((r) => [r.key, r.maxPx]));

describe('plano de imagens sobre o RESOLVIDO (P04)', () => {
  it('fixture vn como está: o único asset (sprites do palco e modelo das vagas) planejado, nada sem resolver', () => {
    const { project, sections } = loadVn();
    const plan = planImages(project, sections);
    expect(plan.unresolved).toEqual([]);
    expect(plan.unplaced).toEqual([]);
    // sprites do palco 160×300 pt (herdados em 8 slides) → 320×600 px
    expect(sizes(plan)).toEqual({ [FIXTURE_ASSET]: { w: 320, h: 600 } });
  });

  it('pose sobrescrita muda o tamanho pedido; Pose ▾ na caixa do sprite; retrato na vaga pela fala; personagem sem uso = palco', () => {
    const { project, sections } = enriched();
    const plan = planImages(project, sections);
    expect(plan.unresolved).toEqual([]);
    expect(sizes(plan)).toEqual({
      [FIXTURE_ASSET]: { w: 160, h: 160 }, // modelo das vagas de retrato (80×80 pt)
      [A.spriteA]: { w: 640, h: 1200 }, // w/h 320×600 no passo 4 (e na fala 5, que herda dele)
      [A.spriteB]: { w: 320, h: 600 },
      [A.pose]: { w: 320, h: 600 }, // `overrides.image` na fala 2, caixa do sprite herdado
      [A.iconA]: { w: 160, h: 160 }, // retrato da Ana (fala 1, sem expressão → ícone)
      [A.feliz]: { w: 160, h: 160 }, // expressão "feliz" (fala 3)
      [A.iconB]: { w: 160, h: 160 }, // retrato à direita do Beto (falas 2 e 5)
      [A.bravo]: { w: 1920, h: 1080 }, // sprite sem fala que o use: sem uso em slide → o palco inteiro
    });
    expect(plan.unplaced).toEqual([A.bravo]);
    // `planImageVariants` = os mesmos pedidos
    expect(planImageVariants(project, sections)).toEqual(plan.requests);
  });

  it('entrada do layout com "Zoom" (animScale) aumenta o retrato da vaga — a timeline SINTETIZADA conta', () => {
    const { project, sections } = enriched();
    const zoom: LayoutEffect = {
      class: 'entr',
      presetId: 23,
      behaviors: [
        { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
        { type: 'animScale', from: [0.5, 0.5], to: [1.5, 1.5], delay: 0, dur: 300 },
      ],
    };
    const fala = project.layouts?.find((l) => l.id === 'fala');
    if (!fala) throw new Error('layout fala');
    fala.entrances = [{ object: 'layout:fala/4', effect: zoom }];
    const s = sizes(planImages(project, sections));
    expect(s[A.iconA]).toEqual({ w: 240, h: 240 }); // 80 pt × 1,5 × 2
    expect(s[A.feliz]).toEqual({ w: 240, h: 240 });
    expect(s[A.iconB]).toEqual({ w: 160, h: 160 }); // a vaga da direita não tem a entrada
  });

  it('imagem de personagem nunca é "só alternativa SVG" (o resolvedor pode pô-la na vaga)', () => {
    const { project, sections } = enriched();
    const s1 = sections[0]!.slides[0]!;
    for (const o of s1.objects)
      if (o.id === 'cena.s1/3' && o.kind === 'image') o.image = { asset: A.spriteB, svg: A.bravo };
    const plan = planImages(project, sections);
    expect(plan.svgOnly).toEqual([]);
    expect(plan.unplaced).toEqual([A.bravo]);
    // um asset qualquer (não de personagem) só como SVG continua fora
    project.assets['f5a00000000000ff'] = entry(64, 64);
    for (const o of s1.objects)
      if (o.id === 'cena.s1/3' && o.kind === 'image') o.image = { asset: A.spriteB, svg: 'f5a00000000000ff' };
    expect(planImages(project, sections).svgOnly).toEqual(['f5a00000000000ff']);
  });

  it('cadeia que não fecha: o slide entra CRU (só os próprios) e vai para `unresolved` — nada some em silêncio', () => {
    const { project, sections } = enriched();
    (sections[0]!.slides.find((s) => s.id === 'cena.s4') as Slide).inherits = { from: 'cena.s99' };
    const plan = planImages(project, sections);
    expect(plan.unresolved.map((u) => u.slide)).toEqual(['cena.s4', 'cena.s5']);
    expect(plan.unresolved[0]?.message).toContain('cena.s99');
    // sem o passo 4 resolvido, o sprite da Ana fica no tamanho da base
    expect(sizes(plan)[A.spriteA]).toEqual({ w: 320, h: 600 });
  });

  it('determinístico e independente da ordem das seções (o resolvedor não depende do caminho)', () => {
    const a = enriched();
    const b = enriched();
    b.sections[0]!.slides.reverse();
    expect(planImages(b.project, b.sections)).toEqual(planImages(a.project, a.sections));
  });
});
