/**
 * Funções que rodam DENTRO da página do player (Edge, `?still=<slide>`), passadas ao `page.evaluate` (F8.13a). Cada
 * uma é autocontida — o Playwright serializa o TEXTO da função: nada de importar nem de fechar sobre variáveis do
 * módulo. A CLI compila sem a lib DOM, então os pedaços do navegador usados aqui têm tipos locais.
 *
 * - `pageStill`: o slide parado pelo `__vnbobo.still` do player (o MESMO render do jogo). Sem `t`: a entrada assentada
 *   (`mode: 'end'`, o fim da parte automática da timeline). Com `t`: o instante `t` ms da entrada, amostrado pelo
 *   próprio runtime (`prepareTimeline` + `applySample`, os membros que a ferramenta de fidelidade já usa).
 *   `hide`: objetos escondidos depois de montar (a miniatura da folha esconde o layout da fala).
 * - `pageProbe`: o que está DESENHADO no palco (visível, opaco, com área), com a caixa em pt e a ordem de pintura —
 *   a base do resumo "o que está no palco nesta caixa" da folha de revisão.
 */

/** Um objeto desenhado no slide montado. */
export interface ProbeItem {
  id: string;
  kind: string;
  name?: string;
  identity?: string;
  tags?: string[];
  /** Asset da imagem (objetos de imagem). */
  asset?: string;
  /** Caixa no palco (pt). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ordem de pintura (maior = por cima). */
  z: number;
}

export interface PageProbe {
  ok: boolean;
  error?: string;
  items: ProbeItem[];
}

export function pageHasHooks(): boolean {
  return !!(globalThis as unknown as { __vnbobo?: unknown }).__vnbobo;
}

/** Espera `__vnbobo.ready` (com prazo). */
export function pageReady(ms: number): Promise<void> {
  const nv = (globalThis as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo;
  return Promise.race([
    nv.ready,
    new Promise<void>((_, rej) => setTimeout(() => rej(new Error(`player não ficou pronto em ${ms} ms`)), ms)),
  ]);
}

/** Monta o slide parado: a entrada assentada (`t: null`) ou o instante `t` ms da entrada. */
export async function pageStill(a: { id: string; t: number | null; ms: number; hide: string[] }): Promise<void> {
  type Run = { clock?: { update(t: number): void } | null };
  type Game = {
    stillRun?: Run | null;
    prepareTimeline?: (run: Run, state: unknown) => void;
    applySample?: (run: Run, t: number, state: unknown) => void;
  };
  type Hooks = { still(id: string, mode: 'static' | 'end'): Promise<void>; game?(): unknown };
  const w = globalThis as unknown as { __vnbobo: Hooks; requestAnimationFrame(cb: () => void): number };
  const nv = w.__vnbobo;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      nv.still(a.id, a.t === null ? 'end' : 'static'),
      new Promise<void>((_, rej) => {
        timer = setTimeout(() => rej(new Error(`slide parado > ${a.ms} ms`)), a.ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  if (a.t !== null) {
    const g = nv.game?.() as Game | null | undefined;
    const run = g?.stillRun;
    if (!g || !run) throw new Error('sem slide montado (stillRun)');
    if (typeof g.prepareTimeline !== 'function' || typeof g.applySample !== 'function')
      throw new Error('o player não expõe a amostragem da timeline (prepareTimeline/applySample) — --t indisponível');
    // o mesmo estado mínimo da sonda de timeline da fidelidade: nenhum objeto mexido pelo mundo
    const state = { world: { objects: {}, identities: {} }, vars: {} };
    g.prepareTimeline(run, state);
    run.clock?.update(a.t);
    g.applySample(run, a.t, state);
  }
  if (a.hide.length) {
    type View = { objects: ReadonlyMap<string, { el: { style: { visibility: string } } }> };
    const view = (nv.game?.() as { view?: View | null } | null | undefined)?.view;
    for (const id of a.hide) {
      const h = view?.objects.get(id);
      if (h) h.el.style.visibility = 'hidden';
    }
  }
  // dois quadros: o navegador pinta antes da captura
  await new Promise<void>((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(() => r())));
}

/** O que está desenhado no palco do slide montado (`stage` = o palco do projeto em pt). */
export function pageProbe(stage: { w: number; h: number }): PageProbe {
  type Rect = { left: number; top: number; width: number; height: number };
  type El = { parentElement: El | null; getBoundingClientRect(): Rect };
  type Handle = {
    id: string;
    object: {
      id?: string;
      kind: string;
      name?: string;
      identity?: string;
      tags?: string[];
      image?: { asset?: string };
    };
    el: El;
  };
  type Style = { display: string; visibility: string; opacity: string; contentVisibility?: string };
  const w = globalThis as unknown as {
    __vnbobo?: { game?(): unknown };
    getComputedStyle(e: El): Style;
  };
  const g = w.__vnbobo?.game?.() as { view?: { root: El; objects: ReadonlyMap<string, Handle> } | null } | null;
  const view = g?.view;
  if (!view) return { ok: false, error: 'sem slide montado', items: [] };
  const root = view.root.getBoundingClientRect();
  const sx = root.width > 0 ? stage.w / root.width : 1;
  const sy = root.height > 0 ? stage.h / root.height : 1;
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  const items: ProbeItem[] = [];
  let z = 0;
  for (const h of view.objects.values()) {
    z++;
    let drawn = true;
    let opacity = 1;
    for (let e: El | null = h.el; e && e !== view.root; e = e.parentElement) {
      const s = w.getComputedStyle(e);
      opacity *= Number(s.opacity) || 0;
      if (s.display === 'none' || s.contentVisibility === 'hidden') drawn = false;
      if (e === h.el && s.visibility === 'hidden') drawn = false;
    }
    if (!drawn || opacity < 0.02) continue;
    const r = h.el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const o = h.object;
    items.push({
      id: h.id ?? o.id ?? '',
      kind: o.kind,
      ...(o.name ? { name: o.name } : {}),
      ...(o.identity ? { identity: o.identity } : {}),
      ...(o.tags?.length ? { tags: [...o.tags] } : {}),
      ...(o.image?.asset ? { asset: o.image.asset } : {}),
      x: r1((r.left - root.left) * sx),
      y: r1((r.top - root.top) * sy),
      w: r1(r.width * sx),
      h: r1(r.height * sy),
      z,
    });
  }
  return { ok: true, items };
}

export function pageErrors(): string[] {
  return (globalThis as unknown as { __vnbobo?: { errors(): string[] } }).__vnbobo?.errors() ?? [];
}
