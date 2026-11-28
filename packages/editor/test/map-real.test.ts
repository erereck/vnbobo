// @vitest-environment node
/**
 * Mapa do Jogo (F6, L09) com os 3 JOGOS REAIS (`local/projects`, lidos para a memória — `skipIf` sem eles; nada é
 * gravado): o motor do Worker do mapa (grafo + layout) dentro dos limites, determinístico, 0 caixas sobrepostas,
 * cada slide em exatamente um bloco — e os SELOS de achados = as contagens do painel Verificar, código a código
 * (critério L09 (d)): os achados vêm do MESMO caminho do painel (motor do Verificar → `findingsFrom` + links
 * relativos fora das falas) e o mapa só os conta por bloco.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { createDoc, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { createMapEngine } from '../src/map/engine.ts';
import { DEFAULT_LAYOUT } from '../src/map/layout.ts';
import { findingsByNode, idsForFilter, overlaps, type MapFinding } from '../src/map/model.ts';
import { createVerifyEngine } from '../src/verify/engine.ts';
import { findingsFrom, groupFindings } from '../src/verify/findings.ts';
import { looseRelativeLinks } from '../src/verify/relative.ts';
import { LOCAL_PROJECTS } from './support.ts';
import { cpuMs } from './thumbnails-support.ts';

function loadReal(id: string): EditorDoc | null {
  const dir = join(LOCAL_PROJECTS, id);
  if (!existsSync(join(dir, 'project.json'))) return null;
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, sections);
}

const allSlides = (doc: EditorDoc): Slide[] =>
  doc.project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides.map((id) => doc.slides[id] as Slide)));

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const HAS_ANY = GAMES.some((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));
/** Limites do critério (a): SUB ≤ 320 blocos (o L03 (e) também: ≤ 900 ligações). */
const MAX_NODES: Record<string, number> = { subteste: 320, salve: 320, jantar: 320 };

describe.skipIf(!HAS_ANY)('Mapa do Jogo com os 3 jogos (cópia em memória)', () => {
  for (const id of GAMES) {
    it.skipIf(!existsSync(join(LOCAL_PROJECTS, id, 'project.json')))(
      `${id}: grafo + layout no motor do Worker; 0 sobreposição; determinístico; cada slide em 1 bloco`,
      () => {
        const doc = loadReal(id) as EditorDoc;
        const slides = allSlides(doc);
        const cpu: number[] = [];
        let result = null as ReturnType<ReturnType<typeof createMapEngine>['run']> | null;
        let first: string | null = null;
        // 3 motores novos (como 3 aberturas do mapa): o tempo e o mesmo JSON
        for (let r = 0; r < 3; r++) {
          const e = createMapEngine();
          const c0 = cpuMs();
          e.setProject(doc.project);
          e.putSlides(slides);
          result = e.run(null, null);
          cpu.push(cpuMs() - c0);
          const json = JSON.stringify({ g: result.graph, l: result.layout });
          if (first === null) first = json;
          else expect(json, 'determinístico').toBe(first);
        }
        const res = result!;
        const g = res.graph;
        const sorted = [...cpu].sort((a, b) => a - b);
        console.log(
          `[L09] ${id}: ${slides.length} slides → ${g.nodes.length} blocos, ${g.edges.length} ligações ` +
            `(+${g.sideEdges.length} laterais); camadas ${res.layout.layers.length}, ${res.layout.width}×${res.layout.height} px; ` +
            `motor (grafo + layout) CPU ${sorted.map((x) => x.toFixed(0)).join('/')} ms; ` +
            `dentro do motor: seções ${res.ms.sections.toFixed(0)} + grafo ${res.ms.graph.toFixed(0)} + layout ${res.ms.layout.toFixed(0)} ms`,
        );
        expect(res.missing).toBe(0);
        expect(g.nodes.length).toBeLessThanOrEqual(MAX_NODES[id] as number);
        // cada slide do projeto em exatamente um bloco
        const inBlocks = g.nodes.flatMap((n) => n.slides);
        expect(new Set(inBlocks).size).toBe(inBlocks.length);
        expect(inBlocks.length).toBe(slides.length);
        // 0 caixas sobrepostas, no jogo inteiro e em cada capítulo (o filtro refaz o layout)
        const box = (pos: Record<string, { x: number; y: number }>, ids: readonly string[]) =>
          ids.map((n) => ({
            id: n,
            ...(pos[n] as { x: number; y: number }),
            w: DEFAULT_LAYOUT.nodeW,
            h: DEFAULT_LAYOUT.nodeH,
          }));
        expect(overlaps(box(res.layout.pos, res.ids))).toEqual([]);
        const e = createMapEngine();
        e.setProject(doc.project);
        e.putSlides(slides);
        for (const c of doc.project.chapters) {
          const rc = e.run(c.id, null);
          expect(rc.ids).toEqual(idsForFilter(g, c.id, null));
          expect(overlaps(box(rc.layout.pos, rc.ids)), `${id} › ${c.id}`).toEqual([]);
        }
        // a mediana de CPU do motor cabe folgada no 1º desenho do critério (a) (SUB ≤ 1,5 s no navegador)
        expect(sorted[1]).toBeLessThan(id === 'subteste' ? 1000 : 600);
      },
      300_000,
    );

    it.skipIf(!existsSync(join(LOCAL_PROJECTS, id, 'project.json')))(
      `${id}: selos dos blocos = as contagens do painel Verificar, código a código`,
      () => {
        const doc = loadReal(id) as EditorDoc;
        const slides = allSlides(doc);
        // o painel: o motor do Worker do Verificar → `findingsFrom` → grupos; + os links relativos fora das falas
        const ve = createVerifyEngine();
        ve.setProject(doc.project);
        ve.putSlides(slides);
        const hasSlide = (s: string): boolean => placeOf(doc.project, s) !== null;
        const findings = findingsFrom(ve.run(), hasSlide);
        const loose = looseRelativeLinks(doc);
        const panel: Record<string, number> = {};
        for (const grp of groupFindings(findings)) panel[grp.code] = (panel[grp.code] ?? 0) + grp.items.length;
        if (loose.length) panel['links.relative'] = (panel['links.relative'] ?? 0) + loose.length;
        // o mapa: os MESMOS achados, por bloco (como `MapView` faz com o estado do Verificar)
        const me = createMapEngine();
        me.setProject(doc.project);
        me.putSlides(slides);
        const g = me.run(null, null).graph;
        const asMap: MapFinding[] = [
          ...findings.map((f) => ({ code: f.code, level: f.level, ...(f.slide ? { slide: f.slide } : {}) })),
          ...loose.map((l) => ({ code: 'links.relative', level: 'info' as const, slide: l.slide })),
        ];
        const byNode = findingsByNode(g.nodeOf, asMap);
        const onNodes: Record<string, number> = {};
        for (const n of byNode.byNode.values())
          for (const [c, k] of Object.entries(n.byCode)) onNodes[c] = (onNodes[c] ?? 0) + k;
        const total: Record<string, number> = { ...onNodes };
        for (const [c, k] of Object.entries(byNode.unplaced)) total[c] = (total[c] ?? 0) + k;
        console.log(
          `[L09] ${id}: painel ${JSON.stringify(panel)}; nos blocos ${JSON.stringify(onNodes)}; ` +
            `sem slide (do projeto) ${JSON.stringify(byNode.unplaced)}; blocos com achado ${byNode.byNode.size}/${g.nodes.length}`,
        );
        expect(total).toEqual(panel);
        // só fica "sem lugar" o achado SEM slide (todo slide citado existe e está num bloco)
        const noSlide: Record<string, number> = {};
        for (const f of asMap) if (f.slide === undefined) noSlide[f.code] = (noSlide[f.code] ?? 0) + 1;
        expect(byNode.unplaced).toEqual(noSlide);
      },
      300_000,
    );
  }
});
