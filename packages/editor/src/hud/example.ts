/**
 * O HUD DE EXEMPLO do modelo "Novela visual" (dono: L08 — PLANO_F6 L08; regra 4): um HUD do capítulo com o Contador
 * `{Pontos}` (o da L07) e a Barra de Energia (a da L08), gerados pelos MESMOS geradores dos formulários (IDs estáveis
 * em vez dos marcadores). PURO (sem DOM).
 *
 * **DESLIGADO** (`NOVELA_VISUAL_HUD = false`). A guarda do FORMATO virou `accept` no fechamento da F6 (L11,
 * 21/10/2026) — o motivo de antes (um player/CLI sem a F6 recusaria o projeto novo) acabou —, mas a L11 ligou, mediu e
 * DESLIGOU de novo: num modelo de NOVELA VISUAL o placar e a barra ficam por cima de TODA fala, e a variável "Pontos"
 * do exemplo vira a 1ª da lista — o "Mudar variável" de quem acabou de criar "Placar" passava a somar em "Pontos" (o
 * roteiro do novato `e2e/E14-from-scratch.ts` quebrou exatamente aí). O HUD continua a 1 clique (Jogo › HUD do
 * Capítulo). Ligar = trocar a constante e rodar `node packages/editor/templates/generate.ts` (o gerador aplica
 * `withExampleHud` ao "Novela visual") — decisão do Erick (registrada no CONTRACT, seção L11).
 */
import type { Project, SceneObject, SectionFile, Slide, SlideId } from '@vnbobo/format';
import { createCounter, generateCounter } from '../components/counter/model.ts';
import type { ComponentContext } from '../components/form/def.ts';
import { createMeter, generateMeter } from '../components/meter/model.ts';
import { createDoc } from '../doc/model.ts';
import { HUD_SECTION_TITLE, HUD_SLIDE_NAME } from './model.ts';

/** Liga o HUD de exemplo no "Novela visual" (desligado: ver o cabeçalho — L11). */
export const NOVELA_VISUAL_HUD = false;

/** Troca os marcadores do gerador (`#root`, `#part:<nome>`) por IDs estáveis do slide do HUD. */
function stableIds(root: SceneObject, hud: SlideId, first: number): { object: SceneObject; next: number } {
  const map = new Map<string, string>();
  let n = first;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (v !== '#root' && !v.startsWith('#part:')) return v;
      let id = map.get(v);
      if (!id) map.set(v, (id = `${hud}/${n++}`));
      return id;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return { object: walk(root) as SceneObject, next: n };
}

/**
 * O modelo com o HUD de exemplo: as variáveis `Pontos` (0) e `Energia` (cheia), a seção "HUD" no fim do 1º capítulo
 * com o slide do HUD (oculto, `system`, sem fundo) e o `Chapter.hud`. Os outros arquivos não mudam.
 */
export function withExampleHud(t: { project: Project; sections: SectionFile[] }): {
  project: Project;
  sections: SectionFile[];
} {
  const project = structuredClone(t.project);
  const sections = structuredClone(t.sections);
  const chapter = project.chapters[0];
  if (!chapter) return { project, sections };
  const taken = new Set(sections.flatMap((s) => s.slides.map((x) => x.id)));
  let k = 1;
  while (taken.has(`${chapter.id}.s${k}`)) k++;
  const hud = `${chapter.id}.s${k}` as SlideId;
  // o documento CONGELA o que recebe: o gerador lê uma cópia
  const doc = createDoc(structuredClone(project), structuredClone(sections));
  const ctx: ComponentContext = { doc, slide: chapter.start, stage: project.stage, selected: [], root: null };
  const counter = { ...createCounter(ctx), variable: { name: 'Pontos', create: true }, template: '{Pontos} pontos' };
  const meter = {
    ...createMeter(ctx),
    variable: { name: 'Energia', create: true },
    max: '10',
    fill: '#70AD47' as const,
  };
  const c = generateCounter(ctx, counter, null);
  const m = generateMeter(ctx, meter, null);
  const a = stableIds(c.root, hud, 1);
  const b = stableIds(m.root, hud, a.next);
  for (const v of [...(c.variables ?? []), ...(m.variables ?? [])])
    if (!project.variables.some((x) => x.name === v.name))
      project.variables.push({
        name: v.name,
        type: v.type,
        initial: v.initial ?? 0,
        scope: v.scope ?? 'series',
        ...(v.description ? { description: v.description } : {}),
      });
  const slide: Slide = {
    id: hud,
    name: HUD_SLIDE_NAME,
    kind: 'system',
    hidden: true,
    background: { type: 'none' },
    advance: { onClick: false },
    objects: [a.object, b.object],
  };
  const sectionId = 'hud';
  chapter.sections.push({
    id: sectionId,
    title: HUD_SECTION_TITLE,
    file: `chapters/${chapter.id}/${sectionId}.json`,
    slides: [hud],
    hidden: [hud],
  });
  chapter.hud = { slide: hud };
  sections.push({ format: 'novelo/1', chapter: chapter.id, section: sectionId, slides: [slide] } as SectionFile);
  return { project, sections };
}
