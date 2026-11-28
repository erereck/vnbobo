// @vitest-environment happy-dom
/**
 * LABIRINTO DE HOVER contra os slides REAIS (pulado sem `local/`; dono: G5). Os 5 labirintos do SUB ep3
 * (141 Fase 1, 142 Fase 2 com o atalho invisível, 143 Fase 3 com o fantasma que anda, 145/146 as fases do
 * atalho) e os 2 do JANTAR que têm zona de início (215 cobras, 525 intestino), montados pelo `@vnbobo/render`
 * e sondados pelo teste de toque NORMATIVO (`view.hitTest` — o que o runtime usa a cada quadro do arrasto) e
 * pela zona de início do runtime (`pointInStartZone`). Com a regra `hoverGoals` (aplicada aqui em memória até
 * a G8 reimportar; idempotente depois):
 * - os alvos listados são TODOS e SÓ os botões de navegação alcançáveis a partir da zona de início (os de sair
 *   ficam de fora do labirinto);
 * - tocar direto no alvo NÃO passa (sem clique; o gesto não começa na zona → sem hover); sem a regra, passava;
 * - arrastar desde a zona pelo traçado do bot chega ao alvo sem encostar em parede (amostrado a cada 1 pt), e o
 *   alvo navega para o mesmo destino do clique original;
 * - arrastar em linha reta para fora do caminho encosta numa PAREDE, que volta (destino diferente dos alvos).
 * Custo: cada sonda do happy-dom custa 50–250 µs (máquina carregada), então a grade da busca é por labirinto
 * (`step`: 6 pt nos corredores de ~23 pt do SUB, 8 pt nos do JANTAR) com a reta entre células amostrada a 1 pt
 * (nada passa por parede de ≥ 1 pt) e a busca do traçado para ao achar os alvos. Os nomes abaixo são os nomes
 * estruturais do PowerPoint (os mesmos do perfil), não conteúdo.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project, Rect, SectionFile, Slide } from '@vnbobo/format';
import { renderSlide, type SlideView } from '@vnbobo/render';
import { pointInStartZone } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { firstHit, solveHoverMaze, type MazeProbe } from '../src/hovermaze/bot.ts';
import {
  applyHoverGoals,
  clickNavObjects,
  inZone,
  isHoverMazeSlide,
  navDestinations,
  startZoneRects,
} from '../src/hovermaze/index.ts';
import { LOCAL_PROJECTS, hasLocalProject, readLocalProject, readLocalSlide } from './support/real.ts';

interface Maze {
  project: string;
  chapter: string;
  pos: number;
  goals: RegExp[];
  /** Lado da célula da busca (pt) — menor que o corredor mais estreito do labirinto. */
  step: number;
}

/** O que a G8 grava no perfil (`params.slides[cap][n].hoverGoals`). */
const MAZES: Maze[] = [
  { project: 'subteste', chapter: 'ep3', pos: 141, goals: [/^Elipse 31$/], step: 6 },
  { project: 'subteste', chapter: 'ep3', pos: 142, goals: [/^Elipse 52$/, /^Elipse 60$/], step: 6 },
  { project: 'subteste', chapter: 'ep3', pos: 143, goals: [/^Elipse 82$/], step: 6 },
  { project: 'subteste', chapter: 'ep3', pos: 145, goals: [/^Elipse 52$/], step: 6 },
  { project: 'subteste', chapter: 'ep3', pos: 146, goals: [/^Elipse 86$/], step: 6 },
  { project: 'jantar', chapter: 'cap1', pos: 215, goals: [/^Seta para a direita 9$/], step: 8 },
  { project: 'jantar', chapter: 'cap1', pos: 525, goals: [/^Imagem 39$/], step: 8 },
];

/** Amostragem (pt) do traçado e das retas entre células: o que o runtime veria a cada quadro, sem frestas. */
const SAMPLE_PT = 1;
/** Alvo mínimo de toque do player (44 px) em pt, no palco de 640×360 px de um Android 800×360. */
const MIN_TARGET_PT = 44 / (360 / 540);
/** Folga por teste (a máquina do portão roda outros agentes ao mesmo tempo; sozinho, 1–10 s cada). */
const TIMEOUT_MS = 180_000;

const views: SlideView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.dispose();
  document.body.innerHTML = '';
});

const projects = new Map<string, Project>();
function project(id: string): Project {
  let p = projects.get(id);
  if (!p) projects.set(id, (p = readLocalProject(id)));
  return p;
}

function mount(projectId: string, slide: Slide): SlideView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = renderSlide(host, slide, {
    project: project(projectId),
    assets: { imageUrl: (r) => `data:,${r.asset}`, mediaUrl: (a) => `data:,${a}` },
    mode: 'player',
    document,
  });
  views.push(view);
  return view;
}

const hoverProbe =
  (view: SlideView): MazeProbe =>
  (x, y) =>
    view.hitTest(x, y, { interaction: 'hover' })?.target.id ?? null;

function centreOf(view: SlideView, id: string): { x: number; y: number } {
  const b = view.get(id)?.measuredBounds();
  if (!b) throw new Error(`sem objeto ${id}`);
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}

const has = (id: string): boolean => hasLocalProject(id);

describe('labirintos de hover REAIS (SUB ep3 + JANTAR)', () => {
  it.skipIf(!has('subteste') || !has('jantar'))(
    'inventário: os slides com zona de início e paredes de hover são exatamente os 7 da lista',
    () => {
      const listed = new Set<string>();
      const found = new Set<string>();
      for (const id of ['subteste', 'salve', 'jantar']) {
        if (!has(id)) continue;
        for (const c of project(id).chapters)
          for (const s of c.sections) {
            const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, id, s.file), 'utf8')) as SectionFile;
            for (const sl of sec.slides) if (isHoverMazeSlide(sl)) found.add(`${id}:${c.id}:${sl.origin?.index}`);
          }
      }
      for (const m of MAZES) listed.add(`${m.project}:${m.chapter}:${m.pos}`);
      expect(found).toEqual(listed);
    },
    TIMEOUT_MS,
  );

  for (const m of MAZES) {
    it.skipIf(!has(m.project))(
      `${m.project} ${m.chapter} ${m.pos}: toque direto não passa; arrasto desde a zona passa; parede volta`,
      () => {
        const raw = readLocalSlide(m.project, m.chapter, m.pos);
        expect(raw.origin?.index).toBe(m.pos);
        expect(isHoverMazeSlide(raw)).toBe(true);
        const r = applyHoverGoals(raw, m.goals);
        expect(r.unmatched).toEqual([]);
        expect(r.found.length).toBe(m.goals.length);
        const zoneRef = raw.touch?.startZone;
        if (zoneRef === undefined) throw new Error('sem zona');
        const stage = project(m.project).stage;

        // ---- ANTES da regra (dados da F0): os botões de navegação alcançáveis da zona = os alvos
        const before = mount(m.project, raw);
        const beforeZone = startZoneRects(zoneRef, (id) => before.get(id)?.measuredBounds() ?? null);
        const reach = solveHoverMaze({
          stage,
          step: m.step,
          edgeSample: SAMPLE_PT,
          start: beforeZone,
          probe: hoverProbe(before),
          isGoal: () => false,
        });
        expect(reach.startCells).toBeGreaterThan(0);
        // só as células dentro de um botão de navegação por clique precisam do teste de clique
        const buttons: Rect[] = clickNavObjects(raw).flatMap((o) => {
          const b = before.get(o.id)?.measuredBounds();
          return b ? [b] : [];
        });
        const clickGoals = new Set<string>();
        for (const c of reach.cells) {
          if (!inZone(buttons, c.x, c.y)) continue;
          const h = before.hitTest(c.x, c.y, { interaction: 'click' });
          if (h && navDestinations(h.target.object.on?.click).length > 0) clickGoals.add(h.target.id);
        }
        // F0: = os alvos listados; já reimportado com a regra: vazio (o que mudou aqui = o que ainda era clique)
        expect(clickGoals).toEqual(new Set(r.changed));
        // ...e, sem a regra, um TOQUE direto no alvo passava (o defeito da DIRECAO #22)
        for (const g of r.changed) {
          const c = centreOf(before, g);
          const h = before.hitTest(c.x, c.y, { interaction: 'click', touch: true, minTargetPt: MIN_TARGET_PT });
          expect(h?.target.id, `${g}: toque direto antes da regra`).toBe(g);
        }

        // ---- COM a regra
        const view = mount(m.project, r.slide);
        const probe = hoverProbe(view);
        const zone = startZoneRects(zoneRef, (id) => view.get(id)?.measuredBounds() ?? null);
        const goals = new Set(r.found);
        const goalDest = new Set<string>();
        for (const g of r.found) {
          const o = view.get(g)?.object;
          const dest = navDestinations(o?.on?.hover);
          expect(dest.length, `${g}: o alvo navega por hover`).toBeGreaterThan(0);
          expect(o?.on?.click).toBeUndefined();
          expect(o?.on?.hoverTouch).toBe('drag');
          for (const d of dest) goalDest.add(d);
          // o destino é o do clique original
          const rawGoal = before.get(g)?.object;
          if (rawGoal?.on?.click) expect(dest).toEqual(navDestinations(rawGoal.on.click));
        }
        const sol = solveHoverMaze({
          stage,
          step: m.step,
          edgeSample: SAMPLE_PT,
          start: zone,
          probe,
          isGoal: (id) => goals.has(id),
          stopAfter: goals.size,
        });
        for (const g of r.found) {
          // 1) toque DIRETO no alvo: nenhum clique; o gesto começa fora da zona → o hover nem é avaliado
          const c = centreOf(view, g);
          const click = view.hitTest(c.x, c.y, { interaction: 'click', touch: true, minTargetPt: MIN_TARGET_PT });
          expect(navDestinations(click?.target.object.on?.click), `${g}: clique no toque direto`).toEqual([]);
          expect(pointInStartZone(zoneRef, c.x, c.y, view), `${g}: alvo dentro da zona`).toBe(false);
          // 2) arrasto desde a zona pelo traçado: o 1º objeto de hover atingido é o ALVO (nenhuma parede antes)
          const path = sol.paths.get(g);
          expect(path, `${g}: sem caminho desde a zona`).toBeDefined();
          const pts = path?.points ?? [];
          const p0 = pts[0] ?? { x: -1, y: -1 };
          expect(pointInStartZone(zoneRef, p0.x, p0.y, view)).toBe(true);
          expect(firstHit(pts, probe, SAMPLE_PT)?.id).toBe(g);
        }
        // 3) parede: linhas retas desde o início do arrasto — o que encosta é parede que VOLTA (destino ≠ alvos)
        const origin = sol.paths.values().next().value?.points[0];
        if (!origin) throw new Error('sem início');
        let walls = 0;
        for (let k = 0; k < 16; k++) {
          const a = (k * Math.PI) / 8;
          const end = { x: origin.x + Math.cos(a) * 2000, y: origin.y + Math.sin(a) * 2000 };
          const hit = firstHit([origin, end], probe, 2 * SAMPLE_PT);
          if (!hit || goals.has(hit.id)) continue;
          walls++;
          const dest = navDestinations(view.get(hit.id)?.object.on?.hover);
          expect(dest.length).toBeGreaterThan(0);
          for (const d of dest) expect(goalDest.has(d), `parede ${hit.id} vai para ${d}, destino de alvo`).toBe(false);
        }
        expect(walls).toBeGreaterThanOrEqual(4);
        for (const w of sol.walls) expect(goals.has(w)).toBe(false);
      },
      TIMEOUT_MS,
    );
  }
});
