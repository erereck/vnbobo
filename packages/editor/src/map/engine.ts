/**
 * Motor do MAPA DO JOGO (F6, L09) — PURO (sem DOM): roda DENTRO do Worker do mapa (`map.worker.ts`) e, sem Worker
 * (testes, navegador sem Worker de módulo), na própria página (`runner.ts`). O molde é o motor do Verificar (E13,
 * `verify/engine.ts`): projeto + slides por ID recebidos em lotes; no `run`, as seções na ordem do `project.json`.
 *
 * - **Grafo**: o `buildMapGraph` do `@vnbobo/verify` (L03), com as opções padrão do verificador (todos os
 *   resultados de minigame). Em cache até chegar projeto ou slide novo.
 * - **Layout**: `layoutMap` (`layout.ts`) dos blocos do capítulo/seção pedidos, com as ligações do desenho entre
 *   eles. Em cache por (capítulo, seção) — trocar o filtro e voltar não recalcula.
 */
import {
  FORMAT_ID,
  type ChapterId,
  type Project,
  type SectionFile,
  type SectionId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { buildMapGraph, type MapGraph } from '@vnbobo/verify';
import { layoutMap, type LayoutEdge, type LayoutOptions, type MapLayout } from './layout.ts';
import { idsForFilter, type MapResult } from './model.ts';
import type { FromMapWorker, ToMapWorker } from './protocol.ts';

export interface MapEngine {
  reset(): void;
  setProject(project: Project): void;
  putSlides(slides: readonly Slide[]): void;
  /** Slides guardados agora (diagnóstico). */
  size(): number;
  run(chapter: ChapterId | null, section: SectionId | null): MapResult;
  /** Trata uma mensagem do protocolo (`null` = não há resposta). */
  handle(msg: ToMapWorker): FromMapWorker | null;
}

/** As ligações do desenho entre os blocos `ids` (para o layout). */
export function layoutEdges(graph: Pick<MapGraph, 'edges'>, ids: ReadonlySet<SlideId>): LayoutEdge[] {
  const out: LayoutEdge[] = [];
  for (const e of graph.edges)
    if (e.to !== 'endShow' && e.to !== 'dynamic' && ids.has(e.from) && ids.has(e.to))
      out.push({ from: e.from, to: e.to });
  return out;
}

/** Os blocos onde o jogo ou um capítulo começa (selo `entry`): a raiz preferida do ciclo no layout. */
export function entryBlocks(graph: Pick<MapGraph, 'nodes'>): Set<SlideId> {
  return new Set(graph.nodes.filter((n) => n.badges.includes('entry')).map((n) => n.id));
}

export function createMapEngine(layoutOptions: Partial<LayoutOptions> = {}): MapEngine {
  let project: Project | null = null;
  const slides = new Map<SlideId, Slide>();
  let graph: { graph: MapGraph; slides: number; missing: number; ms: { sections: number; graph: number } } | null =
    null;
  const layouts = new Map<string, { ids: SlideId[]; layout: MapLayout; ms: number }>();
  const dirty = (): void => {
    graph = null;
    layouts.clear();
  };

  const engine: MapEngine = {
    reset() {
      project = null;
      slides.clear();
      dirty();
    },
    setProject(p) {
      project = p;
      dirty();
    },
    putSlides(list) {
      for (const s of list) slides.set(s.id, s);
      if (list.length) dirty();
    },
    size: () => slides.size,
    run(chapter, section) {
      if (!project) throw new Error('Mapa do Jogo: o projeto ainda não chegou.');
      let graphFresh = false;
      let layoutFresh = false;
      if (!graph) {
        graphFresh = true;
        const t0 = performance.now();
        const sections: SectionFile[] = [];
        const used = new Set<SlideId>();
        let missing = 0;
        for (const c of project.chapters)
          for (const sec of c.sections) {
            const list: Slide[] = [];
            for (const id of sec.slides) {
              const s = slides.get(id);
              if (s) {
                list.push(s);
                used.add(id);
              } else missing++;
            }
            sections.push({ format: FORMAT_ID, chapter: c.id, section: sec.id, slides: list });
          }
        // slides que saíram do projeto não ficam ocupando memória
        if (used.size !== slides.size) for (const id of [...slides.keys()]) if (!used.has(id)) slides.delete(id);
        const t1 = performance.now();
        const g = buildMapGraph(project, sections);
        const t2 = performance.now();
        graph = { graph: g, slides: used.size, missing, ms: { sections: t1 - t0, graph: t2 - t1 } };
      }
      const key = `${chapter ?? ''}\u0000${section ?? ''}`;
      let lay = layouts.get(key);
      if (!lay) {
        const t0 = performance.now();
        const ids = idsForFilter(graph.graph, chapter, section);
        const layout = layoutMap(ids, layoutEdges(graph.graph, new Set(ids)), layoutOptions, entryBlocks(graph.graph));
        lay = { ids, layout, ms: performance.now() - t0 };
        layouts.set(key, lay);
        layoutFresh = true;
      }
      return {
        graph: graph.graph,
        ids: lay.ids,
        layout: lay.layout,
        chapter,
        section,
        slides: graph.slides,
        missing: graph.missing,
        ms: {
          sections: graphFresh ? graph.ms.sections : 0,
          graph: graphFresh ? graph.ms.graph : 0,
          layout: layoutFresh ? lay.ms : 0,
        },
      };
    },
    handle(msg) {
      switch (msg.type) {
        case 'reset':
          engine.reset();
          return null;
        case 'project':
          engine.setProject(msg.project);
          return null;
        case 'slides':
          engine.putSlides(msg.slides);
          return null;
        case 'run':
          try {
            return { type: 'result', id: msg.id, result: engine.run(msg.chapter, msg.section) };
          } catch (e) {
            return { type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) };
          }
      }
    },
  };
  return engine;
}
