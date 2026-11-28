/**
 * BOT de playthrough (T10): joga um capítulo de um projeto importado no Edge com TOQUES de
 * verdade (`touchscreen`), como um jogador no celular. O caminho é planejado no grafo de fluxo
 * do `@vnbobo/verify` (Node); cada passo é executado pela interface:
 * - fala (`advance.tap`): toca num ponto "qualquer lugar" (1º toque completa o typewriter,
 *   o seguinte avança);
 * - auto-avanço (`afterMs`): só espera;
 * - botão (`object.click`): toca no objeto pelo ponto que o teste de toque confirma; condições
 *   simples são RESOLVIDAS como um jogador faria: senha num campo de texto (toca no campo e
 *   digita) e teclado numérico `textOf(A) == textOf(B)` (toca os dígitos de B);
 * - desafio/módulo: toca em "Pular" no cartão (desafios são pulados);
 * - hover (labirinto) e arestas da sobreposição de pausa não são usados no planejamento.
 * Mede o tempo de cada troca (ganchos `timings` do player), erros de console/página, travas
 * (nenhuma troca dentro do limite) e memória do Chromium ao longo do caminho.
 */
import type { Action, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { forEachObject } from '@vnbobo/format';
import type { FlowEdge, FlowGraph } from '@vnbobo/verify';
import type { CDPSession, Page } from 'playwright-core';
import { currentSlide, leakMetrics, tapObject, type LeakMetrics } from './edge.ts';

export interface BotStep {
  from: string;
  to: string;
  kind: string;
  objectId?: string;
  /** ms do gesto até o slide novo aparecer (inclui a transição e o typewriter não completado). */
  ms: number;
  taps: number;
  forced?: boolean;
  note?: string;
}

export interface BotStall {
  slide: string;
  edge: string;
  waitedMs: number;
  screen: string | null;
  recovered: 'retry' | 'forced' | 'none';
}

export interface BotReport {
  steps: BotStep[];
  stalls: BotStall[];
  memory: { afterSteps: number; metrics: LeakMetrics }[];
  visited: string[];
  notes: string[];
}

type Plan = { edges: FlowEdge[] };

const EXCLUDED_SITES = new Set(['object.hover', 'run.link.hover', 'slide.onEnter']);

function usable(e: FlowEdge): boolean {
  if (e.overlay || e.passive) return false;
  if (e.to === 'dynamic') return false;
  if (e.site && EXCLUDED_SITES.has(e.site)) return false;
  if (e.via === 'lastViewed' || e.via === 'return' || e.via === 'retry' || e.via === 'load' || e.via === 'gameOver')
    return false;
  if (e.site?.startsWith('challenge.onLose') || e.site?.startsWith('module.onLose')) return false;
  return true;
}

export class FlowBot {
  readonly report: BotReport = { steps: [], stalls: [], memory: [], visited: [], notes: [] };
  private readonly out = new Map<string, FlowEdge[]>();
  private readonly slides = new Map<string, Slide>();
  private readonly stepTimeoutMs: number;
  private readonly page: Page;

  constructor(page: Page, graph: FlowGraph, sections: readonly SectionFile[], opts: { stepTimeoutMs?: number } = {}) {
    this.page = page;
    for (const e of graph.edges) {
      if (!usable(e)) continue;
      const list = this.out.get(e.from) ?? [];
      list.push(e);
      this.out.set(e.from, list);
    }
    for (const sf of sections) for (const s of sf.slides) this.slides.set(s.id, s);
    this.stepTimeoutMs = opts.stepTimeoutMs ?? 20_000;
  }

  /** Caminho mais curto (em arestas) de `from` até um destino que satisfaça `goal`. */
  plan(from: string, goal: (e: FlowEdge) => boolean): Plan | null {
    const prev = new Map<string, FlowEdge | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const cur = queue.shift() as string;
      const edges = [...(this.out.get(cur) ?? [])].sort((a, b) => cost(a) - cost(b));
      for (const e of edges) {
        if (goal(e)) {
          const path: FlowEdge[] = [e];
          let p = prev.get(cur) ?? null;
          while (p) {
            path.unshift(p);
            p = prev.get(p.from) ?? null;
          }
          return { edges: path };
        }
        if (e.to === 'endShow' || prev.has(e.to)) continue;
        prev.set(e.to, e);
        queue.push(e.to);
      }
    }
    return null;
  }

  /** Executa o caminho até a meta; replaneja do slide em que estiver. */
  async goTo(goal: (e: FlowEdge) => boolean, label: string, cdp?: CDPSession): Promise<boolean> {
    const tries = new Map<string, number>();
    for (let guard = 0; guard < 2000; guard++) {
      const cur = await currentSlide(this.page);
      if (!cur) throw new Error('sem slide atual');
      const plan = this.plan(cur, goal);
      if (!plan) {
        this.report.notes.push(`sem caminho de ${cur} até ${label}`);
        return false;
      }
      const e = plan.edges[0] as FlowEdge;
      const done = plan.edges.length === 1;
      // a mesma aresta de novo e de novo = o jogo não foi para onde o grafo diz: desiste da meta
      const key = `${e.from}>${e.to}:${e.objectId ?? e.site ?? ''}`;
      const n = (tries.get(key) ?? 0) + 1;
      tries.set(key, n);
      if (n > 3) {
        this.report.notes.push(`desisti de ${label}: ${key} repetida (o jogo foi para outro lugar)`);
        return false;
      }
      await this.perform(e);
      if (cdp && this.report.steps.length % 25 === 0) {
        // espera a página assentar (cargas e decodificações em andamento contam como nós vivos)
        await this.page.waitForTimeout(2500);
        this.report.memory.push({ afterSteps: this.report.steps.length, metrics: await leakMetrics(this.page, cdp) });
      }
      if (done) return true;
    }
    return false;
  }

  private slideObject(slide: string, id: string): SceneObject | null {
    const s = this.slides.get(slide);
    let found: SceneObject | null = null;
    if (s)
      forEachObject(s.objects, (o) => {
        if (o.id === id) found = o;
      });
    return found;
  }

  /** Trecho com link cuja ação leva ao destino da aresta (um objeto pode ter vários links). */
  private linkFor(e: FlowEdge): { paragraph: number; run: number } | undefined {
    const o = e.objectId ? this.slideObject(e.from, e.objectId) : null;
    if (o?.kind !== 'shape' || !o.text) return undefined;
    for (const [pi, p] of o.text.paragraphs.entries())
      for (const [ri, r] of p.runs.entries()) {
        const nav = r.link?.click?.find((a) => a.do === e.via);
        if (!nav) continue;
        if (nav.do === 'goto' && nav.slide !== e.to) continue;
        return { paragraph: pi, run: ri };
      }
    return undefined;
  }

  /** Resolve a condição do `if` que leva ao destino (senha, teclado numérico). */
  private async solveCondition(e: FlowEdge): Promise<string | null> {
    const o = e.objectId ? this.slideObject(e.from, e.objectId) : null;
    const list: Action[] = o?.on?.click ?? [];
    const cond = list.find((a): a is Extract<Action, { do: 'if' }> => a.do === 'if')?.cond;
    if (!cond) return null;
    const slide = this.slides.get(e.from) as Slide;
    let m = /^(?:lower\(trim\((\w+)\)\)|(\w+))\s*==\s*"([^"]*)"$/.exec(cond.trim());
    if (m) {
      const variable = (m[1] ?? m[2]) as string;
      const value = m[3] as string;
      let inputId: string | null = null;
      forEachObject(slide.objects, (x) => {
        if (x.kind === 'control' && x.control.type === 'textInput' && x.control.variable === variable) inputId = x.id;
      });
      if (!inputId) return `condição sem campo: ${cond}`;
      const box = await this.page.locator(`[data-nv-id="${inputId}"] input`).boundingBox();
      if (!box) return `campo invisível: ${inputId}`;
      await this.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await this.page.keyboard.type(value, { delay: 30 });
      return `digitou "${value}" em ${inputId}`;
    }
    m = /^textOf\("([^"]+)"\)\s*==\s*textOf\("([^"]+)"\)$/.exec(cond.trim());
    if (m) {
      const target = m[1] as string;
      const codeObj = this.slideObject(e.from, m[2] as string);
      const code =
        codeObj?.kind === 'shape'
          ? (codeObj.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('') ?? '')
          : '';
      const keys = new Map<string, string>();
      forEachObject(slide.objects, (x) => {
        const a = x.on?.click?.[0];
        if (a?.do === 'setText' && a.target === target) {
          const km = /\}(.)$/.exec(a.text);
          if (km) keys.set(km[1] as string, x.id);
        }
      });
      for (const ch of code) {
        const k = keys.get(ch);
        if (!k) return `tecla "${ch}" não encontrada`;
        await tapObject(this.page, k);
        await this.page.waitForTimeout(120);
      }
      return `teclou ${code}`;
    }
    return `condição não resolvida: ${cond}`;
  }

  private async tapFree(): Promise<boolean> {
    const p = await this.page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    if (!p) return false;
    await this.page.touchscreen.tap(p.x, p.y);
    return true;
  }

  private async waitChange(from: string, ms: number): Promise<string | null> {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const s = await currentSlide(this.page);
      if (s && s !== from) return s;
      const screen = await this.page.evaluate(() => window.__vnbobo?.screen?.() ?? null);
      if (screen && screen !== 'game') return `screen:${screen}`;
      await this.page.waitForTimeout(40);
    }
    return null;
  }

  async perform(e: FlowEdge): Promise<void> {
    const from = e.from;
    const kind = `${e.via}:${e.site ?? ''}`;
    // o slide acabou de aparecer: um quadro para o relógio começar
    await this.page.waitForTimeout(60);
    const t0 = Date.now();
    let taps = 0;
    let note: string | undefined;
    let to: string | null = null;
    const deadline = this.stepTimeoutMs;
    if (e.via === 'auto') {
      to = await this.waitChange(from, deadline);
    } else if (e.site === 'advance.tap') {
      while (!to && Date.now() - t0 < deadline) {
        if (await this.tapFree()) taps++;
        to = await this.waitChange(from, 900);
      }
    } else if (e.site?.startsWith('challenge.') || e.site?.startsWith('module.')) {
      // cartão do modo história ("Pular") OU, com o minigame PRONTO rodando no lugar dele (F2b), o "Vencer
      // minigame" do modo dev (`devWinModule`, só com `?dev=1`; pular = vencer). Sem nenhum dos dois: trava
      // registrada (jogue o minigame com o bot da tarefa dele ou ligue "Pular minigames").
      while (!note && Date.now() - t0 < deadline) {
        const skip = this.page.locator('[data-nv-action="skip"]');
        if (await skip.count()) {
          const box = await skip.first().boundingBox();
          if (box) {
            await this.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
            taps++;
            note = 'desafio pulado';
            break;
          }
        }
        if (await this.page.evaluate(() => window.__vnbobo?.game?.()?.devWinModule() === true)) {
          note = 'minigame vencido (modo dev)';
          break;
        }
        await this.page.waitForTimeout(150);
      }
      if (note) to = await this.waitChange(from, deadline);
    } else if (e.objectId) {
      if (e.conditional) note = (await this.solveCondition(e)) ?? undefined;
      while (!to && Date.now() - t0 < deadline) {
        const link = e.site === 'run.link.click' ? this.linkFor(e) : undefined;
        const p = await this.page.evaluate(([oid, l]) => window.__vnbobo?.objectPoint?.(oid, l ?? undefined) ?? null, [
          e.objectId,
          link ?? null,
        ] as const);
        if (!p?.exact) {
          // sem ponto que o teste de toque confirme: não chuta (tocaria noutro objeto)
          note = `${note ? `${note}; ` : ''}objeto sem ponto tocável`;
          await this.page.waitForTimeout(300);
          continue;
        }
        await this.page.touchscreen.tap(p.x, p.y);
        taps++;
        to = await this.waitChange(from, 2500);
      }
    } else to = await this.waitChange(from, deadline);
    const ms = Date.now() - t0;
    if (!to) {
      const screen = await this.page.evaluate(() => window.__vnbobo?.screen?.() ?? null);
      const stall: BotStall = { slide: from, edge: `${kind} → ${e.to}`, waitedMs: ms, screen, recovered: 'none' };
      this.report.stalls.push(stall);
      if (e.to !== 'endShow') {
        await this.page.evaluate((id) => window.__vnbobo?.goto(id), e.to);
        stall.recovered = 'forced';
        this.report.steps.push({ from, to: e.to, kind, ms, taps, forced: true, note: 'travou: forçado com goto' });
      }
      return;
    }
    const step: BotStep = { from, to, kind, ms, taps };
    if (e.objectId) step.objectId = e.objectId;
    if (note) step.note = note;
    if (to !== e.to && !to.startsWith('screen:')) step.note = `${step.note ? `${step.note}; ` : ''}esperado ${e.to}`;
    this.report.steps.push(step);
    if (!this.report.visited.includes(to)) this.report.visited.push(to);
  }
}

/** Preferência entre arestas para o mesmo destino: esperar < tocar em qualquer lugar < botão < condição. */
function cost(e: FlowEdge): number {
  if (e.via === 'auto') return 0;
  if (e.site === 'advance.tap') return 1;
  if (e.site?.startsWith('challenge.') || e.site?.startsWith('module.')) return 3;
  return e.conditional ? 4 : 2;
}
