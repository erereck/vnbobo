/**
 * Sondas que rodam DENTRO da página do player (Edge, `?still=<slide>`), passadas ao
 * `page.evaluate`. Cada função é autocontida (o Playwright serializa o texto da função): nada
 * de importar, nada de fechamento sobre variáveis do módulo.
 *
 * O que medem (o que o player EXECUTA, não o que o formato promete):
 * - `pageStaticProbe`: cada objeto do slide montado — desenhado ou não (visibilidade computada,
 *   `content-visibility`, opacidade acumulada), caixa no DOM (pt), caixa do formato, `visibleWhen`
 *   avaliado, imagens carregadas, texto (caixa × conteúdo, para transbordo), fontes que falharam.
 * - `pageTimelineProbe`: a timeline COMPILADA pelo runtime do player, amostrada pelo próprio
 *   `applySample` dele numa grade de tempos (todos os grupos disparados em sequência, inclusive
 *   os `click` e as sequências interativas) e lida do DOM a cada instante (visível, opacidade,
 *   centro, tamanho, rotação, recorte, partes de texto visíveis).
 *
 * A timeline usa membros internos do jogo (`stillRun`, `prepareTimeline`, `applySample`), porque
 * `window.__vnbobo` não expõe amostragem: Pedido ao T10 (`tools/fidelity/CONTRACT.md`, Pedidos) por um gancho
 * público. Sem eles a sonda devolve `ok: false` e a análise registra a falta (não inventa nada).
 */

import type { ProbeObject, StaticProbe, TimelineArgs, TimelineProbe, Trace, TransitionFrame } from './probe-types.ts';

/**
 * Congela GIF/WebP animado no 1º quadro (`ImageDecoder`) para a captura ser determinística
 * (o `?still=` do player ainda não congela: Pedido ao T10/T08). Só as imagens dos objetos
 * cujos assets estão na lista.
 */
export async function pageFreezeAnimated(assets: string[]): Promise<{ frozen: number; failed: number }> {
  const w = window as unknown as { __vnbobo?: { game?: () => unknown }; ImageDecoder?: unknown };
  const g = w.__vnbobo?.game?.() as {
    view?: { objects: Map<string, { object: { kind: string; image?: { asset: string } }; el: HTMLElement }> };
  } | null;
  const view = g?.view;
  let frozen = 0;
  let failed = 0;
  if (!view || !assets.length) return { frozen, failed };
  const want = new Set(assets);
  const Decoder = w.ImageDecoder as
    | (new (init: { data: ArrayBuffer; type: string }) => {
        decode(o: {
          frameIndex: number;
        }): Promise<{ image: CanvasImageSource & { displayWidth: number; displayHeight: number; close(): void } }>;
        close(): void;
      })
    | undefined;
  for (const h of view.objects.values()) {
    if (h.object.kind !== 'image' || !h.object.image || !want.has(h.object.image.asset)) continue;
    const imgs = Array.from(h.el.querySelectorAll('img')).filter((i) => i.closest('.nv-o') === h.el);
    for (const img of imgs) {
      try {
        if (!Decoder) throw new Error('sem ImageDecoder');
        const res = await fetch(img.currentSrc || img.src);
        const type = res.headers.get('content-type') ?? 'image/webp';
        const data = await res.arrayBuffer();
        const dec = new Decoder({ data, type });
        const { image } = await dec.decode({ frameIndex: 0 });
        const canvas = document.createElement('canvas');
        canvas.width = image.displayWidth;
        canvas.height = image.displayHeight;
        canvas.getContext('2d')?.drawImage(image, 0, 0);
        image.close();
        dec.close();
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
        if (!blob) throw new Error('toBlob');
        img.src = URL.createObjectURL(blob);
        await img.decode();
        frozen++;
      } catch {
        failed++;
      }
    }
  }
  await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
  return { frozen, failed };
}

/** Estado de repouso de todos os objetos do slide montado (`?still=`). */
export function pageStaticProbe(stage: { w: number; h: number }): StaticProbe {
  type Handle = {
    id: string;
    object: { kind: string; visibleWhen?: string; text?: unknown };
    el: HTMLElement;
    baseBounds(): { x: number; y: number; w: number; h: number };
  };
  const nv = (window as unknown as { __vnbobo?: { game?: () => unknown; errors(): string[] } }).__vnbobo;
  const g = nv?.game?.() as
    | {
        view?: { root: HTMLElement; objects: Map<string, Handle> };
        stillRun?: unknown;
        evalBool?: (run: unknown, expr: string) => boolean;
      }
    | null
    | undefined;
  const empty: StaticProbe = { ok: false, scale: 1, objects: [], extraDom: [], fontsFailed: [], errorsCount: 0 };
  if (!g?.view) return { ...empty, error: 'sem visão montada' };
  const view = g.view;
  const rootRect = view.root.getBoundingClientRect();
  const scale = rootRect.width > 0 ? stage.w / rootRect.width : 1;
  const toPt = (r: DOMRect): [number, number, number, number] => [
    Math.round((r.left - rootRect.left) * scale * 10) / 10,
    Math.round((r.top - rootRect.top) * scale * 10) / 10,
    Math.round(r.width * scale * 10) / 10,
    Math.round(r.height * scale * 10) / 10,
  ];
  const edges = (r: { left: number; top: number; right: number; bottom: number }): [number, number, number, number] => [
    Math.round((r.left - rootRect.left) * scale * 10) / 10,
    Math.round((r.top - rootRect.top) * scale * 10) / 10,
    Math.round((r.right - rootRect.left) * scale * 10) / 10,
    Math.round((r.bottom - rootRect.top) * scale * 10) / 10,
  ];
  const objects: ProbeObject[] = [];
  const known = new Set<string>();
  for (const h of view.objects.values()) {
    known.add(h.id);
    const cs = getComputedStyle(h.el);
    let op = 1;
    let cvHidden = false;
    for (let e: HTMLElement | null = h.el; e && e !== view.root; e = e.parentElement) {
      const s = getComputedStyle(e);
      op *= Number(s.opacity) || 0;
      if (s.contentVisibility === 'hidden' || s.display === 'none') cvHidden = true;
    }
    const drawn = cs.visibility === 'visible' && !cvHidden && op > 0.02;
    const b = h.baseBounds();
    const po: ProbeObject = {
      id: h.id,
      drawn,
      op: Math.round(op * 1000) / 1000,
      rect: toPt(h.el.getBoundingClientRect()),
      base: [b.x, b.y, b.w, b.h].map((v) => Math.round(v * 10) / 10) as [number, number, number, number],
    };
    if (h.object.visibleWhen !== undefined && typeof g.evalBool === 'function') {
      try {
        po.when = !!g.evalBool(g.stillRun ?? null, h.object.visibleWhen);
      } catch {
        // expressão que falha: fica sem `when`
      }
    }
    const imgs = Array.from(h.el.querySelectorAll('img')).filter((i) => i.closest('.nv-o') === h.el);
    if (imgs.length) {
      let ok = 0;
      let broken = 0;
      for (const i of imgs) {
        if (i.complete && i.naturalWidth > 0) ok++;
        else broken++;
      }
      po.img = { ok, broken };
    }
    const tb = Array.from(h.el.querySelectorAll('.nv-text')).find((t) => t.closest('.nv-o') === h.el) as
      HTMLElement | undefined;
    if (tb && drawn && (tb.textContent ?? '').trim() !== '') {
      const box = tb.getBoundingClientRect();
      // extensão das LETRAS: retângulos de cada nó de texto (área de conteúdo da fonte, sem a
      // entrelinha nem o espaço entre parágrafos — os blocos `.nv-p` inflavam o transbordo
      // vertical); `Range` sobre o elemento inteiro devolveria também as caixas dos blocos
      let top = Infinity;
      let bottom = -Infinity;
      let left = Infinity;
      let right = -Infinity;
      const heights: number[] = [];
      const range = document.createRange();
      const walker = document.createTreeWalker(tb, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!(n.textContent ?? '').trim()) continue;
        range.selectNodeContents(n);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width <= 0.5 || r.height <= 0.5) continue;
          left = Math.min(left, r.left);
          right = Math.max(right, r.right);
          top = Math.min(top, r.top);
          bottom = Math.max(bottom, r.bottom);
          heights.push(r.height);
        }
      }
      heights.sort((a, c) => a - c);
      const first = tb.querySelector('.nv-r') as HTMLElement | null;
      po.text = {
        box: edges(box),
        content: Number.isFinite(top) && Number.isFinite(left) ? edges({ left, top, right, bottom }) : null,
        lineH: Math.round((heights[Math.floor(heights.length / 2)] ?? 0) * scale * 10) / 10,
        nowrap: tb.classList.contains('nv-nowrap'),
        family: first ? (getComputedStyle(first).fontFamily.split(',')[0]?.replace(/["']/g, '').trim() ?? '') : '',
      };
    }
    objects.push(po);
  }
  const extraDom: string[] = [];
  for (const el of Array.from(view.root.querySelectorAll('.nv-o')) as HTMLElement[]) {
    const id = el.dataset['nvId'];
    if (id && !known.has(id)) extraDom.push(id);
  }
  const fontsFailed: string[] = [];
  document.fonts.forEach((f) => {
    if (f.status === 'error') fontsFailed.push(f.family.replace(/["']/g, ''));
  });
  return {
    ok: true,
    scale,
    objects,
    extraDom,
    fontsFailed: [...new Set(fontsFailed)],
    errorsCount: nv?.errors().length ?? 0,
  };
}

/** Amostra a timeline compilada pelo player (todos os grupos disparados em sequência). */
export function pageTimelineProbe(args: TimelineArgs): TimelineProbe {
  type Handle = { el: HTMLElement; setVisible?(visible: boolean): void };
  type Group = { key: string; trigger: string; end: number };
  type Run = {
    tl?: { main: Group[]; interactive: { groups: Group[] }[]; warnings: string[] };
    clock?: unknown;
    view: { root: HTMLElement; get(id: string): Handle | undefined };
  };
  const nv = (window as unknown as { __vnbobo?: { game?: () => unknown } }).__vnbobo;
  const g = nv?.game?.() as
    | {
        stillRun?: Run | null;
        prepareTimeline?: (run: Run, state: unknown) => void;
        applySample?: (run: Run, t: number, state: unknown) => void;
      }
    | null
    | undefined;
  const fail = (error: string): TimelineProbe => ({
    ok: false,
    error,
    groups: [],
    times: [],
    traces: {},
    clips: [''],
    warnings: [],
  });
  const run = g?.stillRun;
  if (!g || !run) return fail('sem slide montado (stillRun)');
  if (typeof g.prepareTimeline !== 'function' || typeof g.applySample !== 'function')
    return fail('o player não expõe prepareTimeline/applySample (interno mudou)');
  // ocultos no início: mostrados pelo MUNDO (como a ação do jogo que os revela) — o runtime deixa
  // de tratá-los como ocultos e o render os desenha; a captura em repouso já foi feita antes
  const objects: Record<string, { visible: boolean }> = {};
  for (const id of args.reveal) {
    objects[id] = { visible: true };
    run.view.get(id)?.setVisible?.(true);
  }
  const state = { world: { objects, identities: {} }, vars: {} };
  g.prepareTimeline(run, state);
  const tl = run.tl;
  if (!tl) return fail('timeline não compilada');
  // agenda: grupos principais em sequência, depois cada grupo das sequências interativas
  const order: Group[] = [...tl.main, ...tl.interactive.flatMap((q) => q.groups)];
  const groups: TimelineProbe['groups'] = [];
  const started = new Map<string, number>();
  let at = 0;
  for (const gr of order) {
    const win = Math.min(args.maxGroupMs, Math.max(gr.end, args.windows[gr.key] ?? 0));
    started.set(gr.key, at);
    groups.push({ key: gr.key, start: at, end: gr.end, window: win, trigger: gr.trigger });
    at += win + args.gapMs;
  }
  run.clock = { triggers: { started } };
  // grade de tempos
  const times: number[] = [-1];
  let budget = args.maxSamples;
  for (const gr of groups) {
    const span = gr.window + 300;
    const step = Math.min(args.maxStepMs, Math.max(args.minStepMs, gr.window / args.samplesPerGroup));
    const n = Math.min(Math.ceil(span / step), Math.max(4, Math.floor(budget / Math.max(1, groups.length))));
    const realStep = span / Math.max(1, n);
    times.push(gr.start - 1);
    for (let i = 0; i <= n; i++) times.push(Math.round((gr.start + i * realStep) * 10) / 10);
    budget = Math.max(0, budget - n);
  }
  const uniq = [...new Set(times)].sort((a, b) => a - b);
  const rootRect = run.view.root.getBoundingClientRect();
  const scale = rootRect.width > 0 ? args.stageW / rootRect.width : 1;
  const clips = [''];
  const clipIndex = new Map<string, number>([['', 0]]);
  const traces: Record<string, Trace> = {};
  const partKind = new Map(args.parts.map((p) => [p.id, p.kind] as const));
  const handles = new Map<string, Handle>();
  for (const id of args.targets) {
    const h = run.view.get(id);
    if (!h) continue;
    handles.set(id, h);
    traces[id] = { v: [], op: [], cx: [], cy: [], w: [], h: [], rot: [], sx: [], sy: [], clip: [] };
  }
  const r1 = (v: number): number => Math.round(v * 10) / 10;
  for (const t of uniq) {
    g.applySample(run, t, state);
    for (const [id, h] of handles) {
      const tr = traces[id] as Trace;
      const cs = getComputedStyle(h.el);
      let op = 1;
      let hidden = false;
      for (let e: HTMLElement | null = h.el; e && e !== run.view.root; e = e.parentElement) {
        const s = getComputedStyle(e);
        op *= Number(s.opacity) || 0;
        if (s.display === 'none' || (e !== h.el && s.contentVisibility === 'hidden')) hidden = true;
      }
      const kind = partKind.get(id);
      let partsVisible = 0;
      if (kind) {
        const list = Array.from(h.el.querySelectorAll(kind === 'letters' ? '.nv-ch' : '.nv-p')) as HTMLElement[];
        for (const p of list) {
          const ps = getComputedStyle(p);
          if (ps.visibility === 'visible' && Number(ps.opacity) > 0.02) partsVisible++;
        }
        tr.parts ??= [];
        tr.parts.push(partsVisible);
        tr.partsTotal = list.length;
      }
      const selfCv = cs.contentVisibility === 'hidden';
      const drawn = !hidden && op > 0.02 && ((cs.visibility === 'visible' && !selfCv) || partsVisible > 0);
      const r = h.el.getBoundingClientRect();
      let rot = 0;
      let sx = 1;
      let sy = 1;
      const m = /matrix(3d)?\(([^)]+)\)/.exec(cs.transform);
      if (m && m[2]) {
        const v = m[2].split(',').map(Number);
        const a = v[0] ?? 1;
        const b = v[1] ?? 0;
        const c = m[1] ? (v[4] ?? 0) : (v[2] ?? 0);
        const d = m[1] ? (v[5] ?? 1) : (v[3] ?? 1);
        rot = (Math.atan2(b, a) * 180) / Math.PI;
        sx = Math.hypot(a, b);
        sy = Math.hypot(c, d);
      }
      const clip = cs.clipPath && cs.clipPath !== 'none' ? cs.clipPath : '';
      let ci = clipIndex.get(clip);
      if (ci === undefined) {
        ci = clips.length;
        clips.push(clip);
        clipIndex.set(clip, ci);
      }
      tr.v.push(drawn ? 1 : 0);
      tr.op.push(Math.round(op * 1000) / 1000);
      tr.cx.push(r1((r.left + r.width / 2 - rootRect.left) * scale));
      tr.cy.push(r1((r.top + r.height / 2 - rootRect.top) * scale));
      tr.w.push(r1(r.width * scale));
      tr.h.push(r1(r.height * scale));
      tr.rot.push(r1(rot));
      tr.sx.push(Math.round(sx * 1000) / 1000);
      tr.sy.push(Math.round(sy * 1000) / 1000);
      tr.clip.push(ci);
    }
  }
  return { ok: true, groups, times: uniq, traces, clips, warnings: [...tl.warnings] };
}

// ---------------------------------------------------------------------------
// Ganchos curtos (contrato `window.__vnbobo` do player, `PlayerTestHooks`)
// ---------------------------------------------------------------------------

type Hooks = {
  ready: Promise<void>;
  still(slide: string, mode: 'static' | 'end'): Promise<void>;
  errors(): string[];
  slide(): string | null;
  goto(id: string): Promise<void>;
  game?(): unknown;
  tapToPlay?(): Promise<void>;
  timings?(): { slide: string; timing: { transitionMs: number } }[];
};

/** `window.__vnbobo` já existe (o player o põe antes de carregar). */
export function pageHasHooks(): boolean {
  return !!(window as unknown as { __vnbobo?: Hooks }).__vnbobo;
}

/** Espera `__vnbobo.ready` (com prazo). */
export function pageReady(ms: number): Promise<void> {
  const nv = (window as unknown as { __vnbobo: Hooks }).__vnbobo;
  return Promise.race([
    nv.ready,
    new Promise<void>((_, rej) => setTimeout(() => rej(new Error(`ready > ${ms} ms`)), ms)),
  ]);
}

/** `__vnbobo.still(id, mode)` com prazo. */
export function pageStill(args: { id: string; mode: 'static' | 'end'; ms: number }): Promise<void> {
  const nv = (window as unknown as { __vnbobo: Hooks }).__vnbobo;
  return Promise.race([
    nv.still(args.id, args.mode),
    new Promise<void>((_, rej) => setTimeout(() => rej(new Error(`still > ${args.ms} ms`)), args.ms)),
  ]);
}

export function pageErrors(): string[] {
  return (window as unknown as { __vnbobo?: Hooks }).__vnbobo?.errors() ?? [];
}

/** Caixa do slide montado (px do cliente) — o recorte da captura. */
export function pageSlideRect(): { x: number; y: number; width: number; height: number } | null {
  const g = (window as unknown as { __vnbobo?: Hooks }).__vnbobo?.game?.() as { view?: { root: HTMLElement } } | null;
  const r = g?.view?.root.getBoundingClientRect();
  return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
}

/**
 * Grava, a cada quadro, o estilo de tudo que está no palco (`.nv-stage`): raízes de slide
 * (`data-nv-slide`), a camada do Morph (`.nv-slide` sem ID) e os véus (preto/branco) — o que a
 * transição desenha. `pageStopRecorder` para e devolve os quadros.
 */
export function pageStartRecorder(): void {
  const w = window as unknown as { __nvRec?: { on: boolean; frames: TransitionFrame[] }; __vnbobo?: Hooks };
  const rec = { on: true, frames: [] as TransitionFrame[] };
  w.__nvRec = rec;
  const snap = (): void => {
    const layer = document.querySelector('.nv-stage');
    if (layer) {
      const kids: TransitionFrame['kids'] = [];
      for (const el of Array.from(layer.children) as HTMLElement[]) {
        const cs = getComputedStyle(el);
        kids.push({
          id: el.dataset['nvSlide'] ?? null,
          slide: el.classList.contains('nv-slide'),
          op: Number(cs.opacity),
          tf: cs.transform,
          clip: cs.clipPath,
          vis: cs.visibility,
          bg: cs.backgroundColor,
        });
      }
      rec.frames.push({ t: performance.now(), current: w.__vnbobo?.slide() ?? null, kids });
    }
    if (rec.on) requestAnimationFrame(snap);
  };
  requestAnimationFrame(snap);
}

export function pageStopRecorder(): TransitionFrame[] {
  const w = window as unknown as { __nvRec?: { on: boolean; frames: TransitionFrame[] } };
  if (!w.__nvRec) return [];
  w.__nvRec.on = false;
  return w.__nvRec.frames;
}

export async function pageTapToPlay(): Promise<void> {
  const nv = (window as unknown as { __vnbobo: Hooks }).__vnbobo;
  await nv.ready;
  await nv.tapToPlay?.();
}

/** Slide atual e as trocas registradas (`timings()`). */
export function pageGameState(): { slide: string | null; timings: { slide: string; transitionMs: number }[] } {
  const nv = (window as unknown as { __vnbobo?: Hooks }).__vnbobo;
  return {
    slide: nv?.slide() ?? null,
    timings: (nv?.timings?.() ?? []).map((t) => ({ slide: t.slide, transitionMs: t.timing.transitionMs })),
  };
}

export function pageGoto(id: string): Promise<void> {
  return (window as unknown as { __vnbobo: Hooks }).__vnbobo.goto(id);
}
