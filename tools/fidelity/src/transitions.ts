/**
 * Transições EXECUTADAS pelo player, observadas no Edge: para cada tipo distinto do projeto
 * (tipo + direção + via preto), amostras reais — o jogo começa no slide anterior (`?slide=` +
 * "Toque para jogar") e chega ao slide com a transição pelo próprio auto-avanço (quando o
 * anterior sai sozinho) ou por `__vnbobo.goto`, gravando a cada quadro o estilo das raízes de
 * slide e das camadas por cima (opacidade, transformação, recorte, véu preto/branco, camada do
 * Morph). A transição de um tipo é determinística no `runTransition`, então amostrar o tipo
 * confere todos os slides dele; o desenho esperado de cada tipo é `transitionKind` (expect.ts).
 */
import { transitionDurationMs, type Project, type SectionFile, type Slide, type Transition } from '@vnbobo/format';
import { launchEdge, newCaptureContext } from './capture.ts';
import { FALLBACK_TRANSITION_MS, SANITY_CONFIG } from './config.ts';
import { transitionKind } from './expect.ts';
import { loadPageFns, type TransitionFrame } from './probe-types.ts';
import type { TransitionAudit } from './types.ts';

export function transitionKey(t: {
  type: string;
  dir?: string | undefined;
  throughBlack?: boolean | undefined;
}): string {
  return `${t.type}|${t.dir ?? ''}|${t.throughBlack ? 'preto' : ''}`;
}

const matrixOf = (tf: string): number[] | null => {
  const m = /matrix\(([^)]+)\)/.exec(tf);
  return m && m[1] ? m[1].split(',').map(Number) : null;
};

/** `inset(t r b l)` → os quatro valores (px ou %), na ordem do CSS. */
export function parseInset(clip: string): [number, number, number, number] | null {
  const m = /inset\(([^)]+)\)/.exec(clip);
  if (!m || !m[1]) return null;
  const v = m[1]
    .trim()
    .split(/\s+/)
    .map((x) => parseFloat(x));
  if (v.some((x) => !Number.isFinite(x))) return null;
  const [t = 0, r = t, b = t, l = r] = v;
  return [t, r, b, l];
}

function symmetricInset(clip: string): boolean {
  const v = parseInset(clip);
  if (!v) return false;
  const [t, r, b, l] = v;
  return (Math.abs(t - b) < 0.5 && t > 0.5) || (Math.abs(l - r) < 0.5 && l > 0.5);
}

/** Sentido dominante de um deslocamento (`l`/`r`/`u`/`d`). */
const dirOf = (dx: number, dy: number): string | null =>
  Math.max(Math.abs(dx), Math.abs(dy)) < 0.5
    ? null
    : Math.abs(dx) >= Math.abs(dy)
      ? dx < 0
        ? 'l'
        : 'r'
      : dy < 0
        ? 'u'
        : 'd';

/**
 * Sentido do MOVIMENTO visto nos quadros: o slide novo anda do deslocamento inicial até 0
 * (empurrar/cobrir), o antigo sai (descobrir), a borda do recorte anda para o lado cujo
 * `inset` encolhe (wipe) ou a abertura cresce do centro (`split` `out`).
 */
function observedDirection(frames: readonly TransitionFrame[], to: string, from: string, kind: string): string | null {
  const mine = frames.flatMap((f) => f.kids.filter((k) => k.slide && k.id === (kind === 'pull' ? from : to)));
  if (!mine.length) return null;
  if (kind === 'push' || kind === 'cover') {
    // maior deslocamento do novo (o 1º quadro pode já ter andado um pouco)
    let best: number[] | null = null;
    for (const k of mine) {
      const m = matrixOf(k.tf);
      if (m && (!best || Math.hypot(m[4] ?? 0, m[5] ?? 0) > Math.hypot(best[4] ?? 0, best[5] ?? 0))) best = m;
    }
    return best ? dirOf(-(best[4] ?? 0), -(best[5] ?? 0)) : null;
  }
  if (kind === 'pull') {
    let best: number[] | null = null;
    for (const k of mine) {
      const m = matrixOf(k.tf);
      if (m && (!best || Math.hypot(m[4] ?? 0, m[5] ?? 0) > Math.hypot(best[4] ?? 0, best[5] ?? 0))) best = m;
    }
    return best ? dirOf(best[4] ?? 0, best[5] ?? 0) : null;
  }
  if (kind === 'wipe' || kind === 'split') {
    const insets = mine.map((k) => parseInset(k.clip)).filter((v): v is [number, number, number, number] => !!v);
    if (insets.length < 2) return null;
    const a = insets[0] as [number, number, number, number];
    const b = insets[insets.length - 1] as [number, number, number, number];
    const shrink = [a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]];
    if (kind === 'split') return shrink.some((s) => s > 0.5) ? 'out' : shrink.some((s) => s < -0.5) ? 'in' : null;
    // o lado cujo inset mais encolhe é para onde a borda anda: topo → sobe ('u'), direita → 'r'…
    const order = ['u', 'r', 'd', 'l'];
    let k = 0;
    for (let i = 1; i < 4; i++) if ((shrink[i] as number) > (shrink[k] as number)) k = i;
    return (shrink[k] as number) > 0.5 ? (order[k] as string) : null;
  }
  return null;
}

/** Sentido esperado: `dir` do formato = sentido do MOVIMENTO (FORMATO §5.8, runtime `dirOffset`). */
export function expectedDirection(t: { type: string; dir?: string | undefined }): string | undefined {
  if (t.type === 'push' || t.type === 'cover' || t.type === 'pull' || t.type === 'wipe')
    return t.dir && ['l', 'r', 'u', 'd'].includes(t.dir) ? t.dir : t.dir ? undefined : 'l';
  if (t.type === 'split') return t.dir === 'in' ? 'in' : 'out';
  return undefined;
}

/**
 * Classifica o que se viu nos quadros (o DESENHO, não o nome) — só os quadros em que a raiz do
 * slide de destino já está no palco (a transição de entrada do slide de partida fica de fora).
 */
export function classifyFrames(
  frames: readonly TransitionFrame[],
  to: string,
  from: string,
): { kind: string; ms: number | null; dir: string | null } {
  const active: number[] = [];
  const kinds = new Set<string>();
  const used: TransitionFrame[] = [];
  for (const f of frames) {
    if (!f.kids.some((k) => k.slide && k.id === to)) continue;
    // um 3º slide no palco = o destino já está saindo (auto-avanço dele): fora da amostra
    if (f.kids.some((k) => k.slide && k.id !== null && k.id !== to && k.id !== from)) continue;
    let any = false;
    for (const k of f.kids) {
      if (k.slide && k.id === to) {
        const m = matrixOf(k.tf);
        if (k.op > 0.02 && k.op < 0.98) {
          kinds.add('fade');
          any = true;
        }
        if (m && Math.abs((m[0] ?? 1) - 1) > 0.01) {
          kinds.add('scale');
          any = true;
        } else if (m && (Math.abs(m[4] ?? 0) > 0.5 || Math.abs(m[5] ?? 0) > 0.5)) {
          kinds.add('moveNew');
          any = true;
        }
        if (k.clip && k.clip !== 'none') {
          kinds.add(k.clip.startsWith('circle') ? 'circle' : symmetricInset(k.clip) ? 'split' : 'wipe');
          any = true;
        }
      } else if (k.slide && k.id === from) {
        const m = matrixOf(k.tf);
        if (m && (Math.abs(m[4] ?? 0) > 0.5 || Math.abs(m[5] ?? 0) > 0.5)) {
          kinds.add('moveOld');
          any = true;
        }
      } else if (k.slide && k.id === null) {
        kinds.add('morphLayer');
        any = true;
      } else if (!k.slide && k.op > 0.02 && k.vis !== 'hidden') {
        if (/rgba?\(0, 0, 0(, 1)?\)/.test(k.bg)) {
          kinds.add('black');
          any = true;
        } else if (/rgba?\(255, 255, 255(, 1)?\)/.test(k.bg)) {
          kinds.add('white');
          any = true;
        }
      }
    }
    if (any) {
      active.push(f.t);
      used.push(f);
    }
  }
  let kind = 'cut';
  if (kinds.has('morphLayer')) kind = 'morph';
  else if (kinds.has('white')) kind = 'flash';
  else if (kinds.has('black')) kind = 'fadeBlack';
  else if (kinds.has('scale')) kind = 'zoom';
  else if (kinds.has('moveNew') && kinds.has('moveOld')) kind = 'push';
  else if (kinds.has('moveOld')) kind = 'pull';
  else if (kinds.has('moveNew')) kind = 'cover';
  else if (kinds.has('circle')) kind = 'circle';
  else if (kinds.has('split')) kind = 'split';
  else if (kinds.has('wipe')) kind = 'wipe';
  else if (kinds.has('fade')) kind = 'fade';
  const ms = active.length >= 2 ? (active[active.length - 1] as number) - (active[0] as number) + 16.7 : null;
  return { kind, ms, dir: observedDirection(used, to, from, kind) };
}

/** Pares (anterior → com transição) para amostrar, por tipo distinto. */
export function transitionSamples(
  sections: readonly SectionFile[],
  perType: number = SANITY_CONFIG.transitions.perType,
): { key: string; transition: Transition; from: Slide; to: Slide }[] {
  const out: { key: string; transition: Transition; from: Slide; to: Slide }[] = [];
  const count = new Map<string, number>();
  // destino sem módulo/desafio (a tela do desafio cobriria a transição)
  for (const sec of sections)
    sec.slides.forEach((to, i) => {
      const t = to.transition;
      if (!t || t.type === 'cut' || i === 0 || to.module || to.challenge) return;
      const from = sec.slides[i - 1] as Slide;
      if (from.module || from.challenge) return;
      const key = transitionKey(t);
      const n = count.get(key) ?? 0;
      if (n >= perType) return;
      count.set(key, n + 1);
      out.push({ key, transition: t, from, to });
    });
  return out;
}

/** Observa no Edge amostras de cada tipo de transição do projeto. */
export async function auditTransitions(
  baseUrl: string,
  project: Project,
  sections: readonly SectionFile[],
  opts: { log?: (m: string) => void } = {},
): Promise<TransitionAudit[]> {
  void project; // reservado (o jogo usa o projeto servido)
  const samples = transitionSamples(sections);
  if (!samples.length) return [];
  const f = await loadPageFns();
  const browser = await launchEdge();
  const out: TransitionAudit[] = [];
  const tol = SANITY_CONFIG.transitions;
  try {
    for (const s of samples) {
      const exp = transitionKind(s.transition);
      if (!exp) continue;
      let expectedMs = transitionDurationMs(s.transition);
      if (s.transition.type === 'other') expectedMs = Math.max(expectedMs, FALLBACK_TRANSITION_MS);
      const a: TransitionAudit = {
        type: s.transition.type,
        ...(s.transition.dir !== undefined ? { dir: s.transition.dir } : {}),
        ...(s.transition.throughBlack ? { throughBlack: true } : {}),
        from: s.from.id,
        to: s.to.id,
        expectedKind: exp.kind,
        observedKind: '?',
        expectedMs,
        observedMs: null,
        ok: false,
      };
      const context = await newCaptureContext(browser);
      const page = await context.newPage();
      try {
        await page.goto(`${baseUrl}index.html?slide=${encodeURIComponent(s.from.id)}&seed=fidelidade`, {
          waitUntil: 'load',
          timeout: 60_000,
        });
        await page.waitForFunction(f.pageHasHooks, null, { timeout: 30_000 });
        await page.evaluate(f.pageReady, 30_000);
        // grava desde ANTES do jogo começar: o anterior pode sair sozinho logo depois de entrar
        await page.evaluate(f.pageStartRecorder);
        await page.evaluate(f.pageTapToPlay);
        const reached = async (): Promise<boolean> =>
          (await page.evaluate(f.pageGameState)).timings.some((x) => x.slide === s.to.id);
        // auto-avanço do anterior (o caminho natural); senão `goto`
        const autoMs = s.from.advance.afterMs !== undefined ? 15_000 : 0;
        const t0 = Date.now();
        while (!(await reached()) && Date.now() - t0 < autoMs) await page.waitForTimeout(100);
        let via = 'auto-avanço';
        if (!(await reached())) {
          via = 'goto';
          await page.evaluate(f.pageGoto, s.to.id);
        }
        const t1 = Date.now();
        while (!(await reached()) && Date.now() - t1 < 15_000) await page.waitForTimeout(50);
        await page.waitForTimeout(150);
        const frames = await page.evaluate(f.pageStopRecorder);
        const state = await page.evaluate(f.pageGameState);
        const timing = state.timings.find((x) => x.slide === s.to.id);
        const seen = classifyFrames(frames, s.to.id, s.from.id);
        a.observedKind = timing ? seen.kind : 'erro';
        a.observedMs = timing ? timing.transitionMs : seen.ms;
        const wantDir = expectedDirection(s.transition);
        if (wantDir !== undefined) {
          a.expectedDir = wantDir;
          a.observedDir = seen.dir;
        }
        const durOk =
          a.observedMs !== null &&
          Math.abs(a.observedMs - expectedMs) <= Math.max(tol.durationTolMs, tol.durationTolFrac * expectedMs);
        // sentido: obrigatório nos tipos exatos; nos aproximados vira só nota (DECISOES #19)
        const dirOk = wantDir === undefined || seen.dir === wantDir;
        a.ok = !!timing && seen.kind === exp.kind && durOk && (dirOk || exp.fidelity !== 'exata');
        if (!timing) a.note = `o jogo não chegou ao destino (${via})`;
        else if (seen.kind !== exp.kind) a.note = `desenho ${seen.kind} (esperado ${exp.kind}; ${via})`;
        else if (!durOk) a.note = `duração ${Math.round(a.observedMs ?? 0)} ms (esperado ${expectedMs} ms; ${via})`;
        else if (!dirOk)
          a.note = `sentido ${seen.dir ?? '?'} (esperado ${wantDir ?? '?'}${exp.fidelity !== 'exata' ? ', aproximada' : ''}; ${via})`;
        else a.note = wantDir !== undefined ? `${via}; sentido ${seen.dir ?? '?'}` : via;
      } catch (e) {
        a.note = `não observada: ${(e instanceof Error ? e.message : String(e)).split('\n')[0] ?? '?'}`;
        a.observedKind = 'erro';
      } finally {
        await context.close().catch(() => undefined);
      }
      out.push(a);
      opts.log?.(
        `  transição ${a.type}${a.dir ? ` ${a.dir}` : ''}${a.throughBlack ? ' (preto)' : ''}: ${
          a.ok ? 'igual' : a.observedKind === 'erro' ? `não observada — ${a.note ?? ''}` : `DIFERENTE — ${a.note ?? ''}`
        } (${a.from} → ${a.to})`,
      );
    }
  } finally {
    await browser.close();
  }
  return out;
}
