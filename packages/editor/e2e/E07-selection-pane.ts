/**
 * Cenário do E07 (Painel de Seleção) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO e uma CÓPIA do
 * SUB (`e2e/support.ts`): abre `ep3.s2229` — o slide de 173 objetos (36 de topo, 21 grupos) — e
 *
 * 1. mede ABRIR o painel (Alt+F10) DENTRO da página: `keydown` → as linhas que cabem no painel no
 *    DOM → quadro pintado (`paintMs`) e → as 173 linhas no DOM (`fullMs`) (7 aberturas por
 *    execução, 3 execuções; Long Tasks junto); 1b. com o painel ABERTO, PageDown do slide anterior
 *    para o de 173 objetos → a lista dele pintada; 1c. custo FIXO de abrir QUALQUER painel (um planejado,
 *    vazio) × o Painel de Seleção, pelo store e alternados na mesma página (o que é do E07 e o que é da
 *    janela); carga de CPU e RAM livre registradas (pouca RAM = coletor de lixo dominando: inconclusivo);
 * 2. seleção sincronizada: o palco seleciona o objeto da última linha → a linha fica marcada e
 *    visível (o painel rola até ela); clique na linha → seleção no store; 2b. Ctrl+clique e
 *    Shift+clique numa linha LONGE da 1ª selecionada → a lista não pula (a clicada continua à vista);
 *    o palco seleciona uma linha que já está à vista → a lista não rola;
 * 3. arrasta uma linha de topo para o alto da lista (mouse de verdade) → a ordem de DESENHO no palco
 *    (ordem do DOM do render) é a mesma que o painel mostra; mede os quadros durante o arrasto;
 * 4. arrasta um FILHO de grupo COMUM (sem traço: `moveBlock` do painel) para fora do grupo → a caixa
 *    e a VISIBILIDADE CALCULADA de cada objeto no palco não mudam, Ctrl+Z volta o documento igual;
 *    4b. o grupo sobre o próprio filho → linha tracejada + cursor "proibido", nada muda; 4c. um filho
 *    VISÍVEL de um grupo OCULTO para fora dele → recusado (linha tracejada, cursor "proibido", motivo na
 *    sombra e na barra), nada muda: nem o documento nem a visibilidade calculada no palco;
 * 5. renomear (duplo clique + Enter), ocultar (olho) e bloquear (cadeado) → Ctrl+Z desfaz cada um;
 *    5c. no campo de renomear, teclas do navegador (Ctrl+R, Ctrl+P, Alt+←…) seguem SEGURADAS e o campo
 *    fica aberto com o texto; 5d. Desfazer da barra de acesso rápido com o campo aberto → o nome
 *    original volta, o campo fecha e o Refazer guarda o nome (mesmo depois de clicar fora);
 * 6. nenhum erro de console/HTTP; nada de texto interno no JS do build;
 * 7. (revisão de 14/10) TRANSFORMAR: um filho de grupo casado com o vizinho (escolhido no Node pelo plano
 *    do painel, `morphLinks` + `moveBlock`; no SUB, o `ep1.s1029`) arrastado para fora → recusado
 *    (cursor proibido, motivo na sombra e na barra, nada muda), e um que só esmaece → aceito (1 entrada,
 *    Ctrl+Z igual); "Renomear" pela Pesquisa com o filtro escondendo a linha e o grupo dela recolhido →
 *    o filtro sai, o grupo abre, o campo aparece com o foco e à vista; TOQUE (notebook com tela de toque
 *    1366×768 e Android emulado 800×360): medidas da linha/botões (≥ 44 px), tocar seleciona, o dedo que
 *    sai andando não arrasta, toque longo + arrastar reordena (1 entrada; palco = painel; sem menu).
 *
 * Uso: `node packages/editor/e2e/E07-selection-pane.ts [--headed] [--runs 3] [--only-w5]`
 * (sem `local/`, roda na fixture só a parte funcional). Saída: `local/.cache/editor/E07/`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, freemem } from 'node:os';
import { join } from 'node:path';
import type { GroupObject, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import type { Page } from 'playwright-core';
import { createDoc } from '../src/doc/model.ts';
import { moveBlock, paneTree, planMove, type MoveBlock } from '../src/panes/selection/model.ts';
import { morphLinks } from '../src/panes/selection/morph.ts';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
/** Só a parte da revisão de 14/10 (W5: Transformar, Renomear com filtro, toque) — sem as medidas de abrir. */
const ONLY_W5 = args.includes('--only-w5');
const RUNS = ONLY_W5 ? 0 : runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const OPENS_PER_RUN = 7;
/** Meta do PLANO_F4 (E07): a lista abre em < 100 ms — vale para a máquina OCIOSA (EDITOR §6). */
const META_MS = 100;
/**
 * Limite FOLGADO do portão (PLANO_F4 §1.13) quando a máquina está carregada (outros agentes rodando
 * builds/testes em paralelo pioram até 3×): acima da meta e abaixo dele = "inconclusivo" (registrado com
 * a carga), não reprovação; acima dele, reprova sempre.
 */
const GATE_MS = 150;
/** Carga mediana (%) a partir da qual a meta não é conclusiva. */
const BUSY_PCT = 70;
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const SLIDE = hasLocal ? 'ep3.s2229' : 'demo.s257';
const project = hasLocal ? 'local/subteste' : 'fixture/minimal';
const outDir = outDirFor('E07');

interface Store {
  getState(): {
    doc: { slides: Record<string, { objects: Obj[] }> } | null;
    selection: { slide: string | null; objects: string[] };
    history: { past: { label: string }[]; future: { label: string }[] };
    messages: { text: string }[];
    select(sel: { slide?: string; objects?: string[] }): void;
    view: { taskPane: string | null };
  };
}
interface Obj {
  id: string;
  name: string;
  kind: string;
  hidden?: boolean;
  locked?: boolean;
  children?: Obj[];
}
type Hooked = Window & { __vnboboEditor: { store: Store } };

/** Carga da CPU da máquina (%), amostrada em 1 s (outros agentes rodam em paralelo). */
async function machineLoad(): Promise<number> {
  const a = cpus().map((c) => c.times);
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpus().map((c) => c.times);
  let idle = 0;
  let total = 0;
  b.forEach((t, i) => {
    const s = a[i] as typeof t;
    const sum = (x: typeof t): number => x.user + x.nice + x.sys + x.idle + x.irq;
    idle += t.idle - s.idle;
    total += sum(t) - sum(s);
  });
  return Math.round((1 - idle / total) * 100);
}

/**
 * Memória livre da máquina (GB). Com pouca RAM (outros agentes com vários Vitest/Edge abertos) o coletor de
 * lixo e a paginação dominam o tempo de qualquer quadro — medido em 13/10: com 0,2–0,4 GB livres, MinorGC
 * de 40–67 ms dentro de UMA abertura de painel (trace do Edge).
 */
const freeRamGb = (): number => Math.round((freemem() / 2 ** 30) * 10) / 10;
/** RAM livre (GB) abaixo da qual a meta não é conclusiva (como a carga de CPU ≥ `BUSY_PCT`). */
const BUSY_FREE_GB = 1;

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? NaN;
};
const median = (xs: number[]): number => pct(xs, 50);
const round = (x: number): number => Math.round(x * 10) / 10;

interface OpenTiming {
  /** keydown → o painel PINTADO com as linhas que cabem nele (o que a pessoa vê). */
  paintMs: number;
  /** keydown → as N linhas no DOM (o resto da lista entra no quadro seguinte). */
  fullMs: number;
  longTaskMs: number;
}

/**
 * Alt+F10 medido dentro da página: `keydown` do F10 → o quadro em que o painel aparece com as linhas
 * que cabem na altura dele (`paintMs`, o próximo quadro depois de elas estarem no DOM) e → as N linhas
 * no DOM (`fullMs`); Long Tasks no intervalo. O relógio parte do F10 (a tecla que dispara o comando),
 * não do Alt: o Playwright manda as duas teclas em chamadas separadas, e com a máquina carregada o
 * intervalo entre elas (que numa pessoa é tempo humano, com o Alt já apertado) entrava na medida.
 */
async function measureOpen(page: Page, rows: number): Promise<OpenTiming> {
  await page.evaluate((n) => {
    const w = window as unknown as { __e07?: Promise<unknown> };
    w.__e07 = new Promise((done, fail) => {
      let t0 = 0;
      let longest = 0;
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (t0 && e.startTime >= t0 - 1) longest = Math.max(longest, e.duration);
      });
      try {
        obs.observe({ type: 'longtask', buffered: false });
      } catch {
        /* sem Long Tasks */
      }
      const onKey = (e: KeyboardEvent): void => {
        if (e.key !== 'F10') return;
        t0 = performance.now();
        window.removeEventListener('keydown', onKey, true);
      };
      window.addEventListener('keydown', onKey, true);
      const limit = setTimeout(() => fail(new Error('o painel não abriu')), 15_000);
      let paintMs = -1;
      const tick = (): void => {
        const list = document.querySelector('[data-testid="selection-pane"]');
        const pane = document.querySelector<HTMLElement>('[data-testid="task-pane-selection"]');
        const count = list ? list.querySelectorAll('li').length : 0;
        const fits = pane ? Math.ceil(pane.clientHeight / 26) : n;
        if (t0 && list && paintMs < 0 && count >= Math.min(n, fits)) {
          // no DOM agora; pintado no próximo quadro
          requestAnimationFrame(() => {
            if (paintMs < 0) paintMs = performance.now() - t0;
          });
        }
        if (t0 && list && count === n) {
          const fullMs = performance.now() - t0;
          requestAnimationFrame(() => {
            if (paintMs < 0) paintMs = performance.now() - t0;
            clearTimeout(limit);
            setTimeout(() => {
              obs.disconnect();
              done({ paintMs, fullMs, longTaskMs: longest });
            }, 50);
          });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, rows);
  await page.keyboard.press('Alt+F10');
  return (await page.evaluate(() => (window as unknown as { __e07: Promise<unknown> }).__e07)) as OpenTiming;
}

/**
 * Com o painel ABERTO, PageDown do slide anterior para o de 173 objetos: keydown → a lista do slide
 * novo pintada com as linhas que cabem no painel (o outro jeito de "abrir a lista" num slide).
 */
async function measureSwitch(page: Page, slide: string, rows: number): Promise<number> {
  await page.evaluate(
    ({ id, n }) => {
      const w = window as unknown as { __e07s?: Promise<unknown> };
      w.__e07s = new Promise((done, fail) => {
        let t0 = 0;
        window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
        const limit = setTimeout(() => fail(new Error('a lista do slide novo não apareceu')), 15_000);
        const tick = (): void => {
          const lis = document.querySelectorAll<HTMLElement>('[data-testid="selection-pane"] li');
          const pane = document.querySelector<HTMLElement>('[data-testid="task-pane-selection"]');
          const fits = pane ? Math.ceil(pane.clientHeight / 26) : n;
          const ours = lis.length > 0 && (lis[0]?.dataset['object'] ?? '').startsWith(`${id}/`);
          if (t0 && ours && lis.length >= Math.min(n, fits)) {
            requestAnimationFrame(() => {
              clearTimeout(limit);
              done(performance.now() - t0);
            });
          } else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    },
    { id: slide, n: rows },
  );
  await page.keyboard.press('PageDown');
  return (await page.evaluate(() => (window as unknown as { __e07s: Promise<unknown> }).__e07s)) as number;
}

/**
 * Abre o painel `pane` pelo store (`setView`, sem teclado) e mede até o quadro em que ele aparece — para
 * o Painel de Seleção, com as linhas que cabem nele. Fecha depois. Serve para separar o custo FIXO de
 * abrir QUALQUER painel (a janela reagindo a `view.taskPane`: faixa, barra de status, divisórias) do
 * custo do Painel de Seleção.
 */
async function measureByView(page: Page, pane: string, rows: number): Promise<number> {
  return page.evaluate(
    async ({ id, n }) => {
      const st = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
        setView(v: { taskPane: string | null }): void;
      };
      await new Promise((r) => setTimeout(r, 250));
      const t0 = performance.now();
      st.setView({ taskPane: id });
      const ms = await new Promise<number>((done, fail) => {
        const limit = setTimeout(() => fail(new Error(`o painel ${id} não abriu`)), 15_000);
        const tick = (): void => {
          const el = document.querySelector<HTMLElement>(`[data-testid="task-pane-${id}"]`);
          const count = document.querySelectorAll('[data-testid="selection-pane"] li').length;
          const ready = !!el && (id !== 'selection' || count >= Math.min(n, Math.ceil(el.clientHeight / 26)));
          if (ready)
            requestAnimationFrame(() => {
              clearTimeout(limit);
              done(performance.now() - t0);
            });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await new Promise((r) => setTimeout(r, 250));
      st.setView({ taskPane: null });
      return ms;
    },
    { id: pane, n: rows },
  );
}

/** Um painel PLANEJADO (só o aviso "em construção", sem conteúdo de tarefa) para medir o custo fixo. */
async function emptyPaneId(page: Page): Promise<string | null> {
  for (const id of ['verify', 'variables', 'music', 'actions', 'animation', 'format']) {
    await page.evaluate(
      (x) =>
        (
          (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
            setView(v: { taskPane: string | null }): void;
          }
        ).setView({ taskPane: x }),
      id,
    );
    await page.waitForTimeout(150);
    const nodes = await page.evaluate(
      (x) => document.querySelector(`[data-testid="task-pane-${x}"]`)?.querySelectorAll('*').length ?? 999,
      id,
    );
    await page.evaluate(() =>
      (
        (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
          setView(v: { taskPane: string | null }): void;
        }
      ).setView({ taskPane: null }),
    );
    await page.waitForTimeout(150);
    if (nodes <= 12) return id;
  }
  return null;
}

/** Recorte do painel de tarefas (prints só do painel, legíveis no relatório). */
async function shotPane(page: Page, file: string): Promise<void> {
  const box = await page.locator('[data-testid="task-pane-selection"]').boundingBox();
  if (box) await page.screenshot({ path: join(outDir, file), clip: box });
}

/** Ordem do painel (data-object das linhas, de cima para baixo). */
const paneOrder = (page: Page): Promise<string[]> =>
  page.$$eval('[data-testid="selection-pane"] li', (lis) => lis.map((li) => li.getAttribute('data-object') ?? ''));

/**
 * Ordem que o PALCO desenha, na forma do painel: do DOM do render (`data-nv-id`, ordem do documento =
 * ordem de pintura), cada nível do de cima para baixo e os filhos logo abaixo do grupo.
 */
const canvasOrder = (page: Page, slide: string): Promise<string[]> =>
  page.evaluate((id) => {
    const roots = [
      ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    ];
    const root = roots.find((r) => r.style.opacity === '') ?? roots[roots.length - 1];
    if (!root) return [];
    const all = [...root.querySelectorAll<HTMLElement>('[data-nv-id]')];
    const kids = new Map<string | null, string[]>();
    for (const el of all) {
      const parent = el.parentElement?.closest<HTMLElement>('[data-nv-id]');
      const key = parent && root.contains(parent) ? (parent.dataset['nvId'] ?? null) : null;
      kids.set(key, [...(kids.get(key) ?? []), el.dataset['nvId'] ?? '']);
    }
    const out: string[] = [];
    const walk = (p: string | null): void => {
      for (const c of [...(kids.get(p) ?? [])].reverse()) {
        out.push(c);
        walk(c);
      }
    };
    walk(null);
    return out;
  }, slide);

/** Caixa na TELA de cada objeto-folha do slide no palco. */
const canvasBoxes = (page: Page, slide: string): Promise<Record<string, [number, number, number, number]>> =>
  page.evaluate((id) => {
    const roots = [
      ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    ];
    const root = roots.find((r) => r.style.opacity === '') ?? roots[roots.length - 1];
    const out: Record<string, [number, number, number, number]> = {};
    for (const el of root?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? []) {
      if (el.dataset['nvKind'] === 'group') continue;
      const r = el.getBoundingClientRect();
      out[el.dataset['nvId'] ?? ''] = [r.x, r.y, r.width, r.height];
    }
    return out;
  }, slide);

/**
 * VISIBILIDADE CALCULADA de cada objeto-folha no palco (`visibility` é herdada do grupo: é o que se
 * vê) — a caixa não basta: tirar um filho de um grupo oculto mantém a caixa e o faz aparecer.
 */
const canvasVisibility = (page: Page, slide: string): Promise<Record<string, boolean>> =>
  page.evaluate((id) => {
    const roots = [
      ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    ];
    const root = roots.find((r) => r.style.opacity === '') ?? roots[roots.length - 1];
    const out: Record<string, boolean> = {};
    for (const el of root?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? []) {
      if (el.dataset['nvKind'] === 'group') continue;
      out[el.dataset['nvId'] ?? ''] = getComputedStyle(el).visibility !== 'hidden';
    }
    return out;
  }, slide);

const changedKeys = (a: Record<string, boolean>, b: Record<string, boolean>): string[] =>
  Object.keys(a).filter((k) => a[k] !== b[k]);

/** O slide inteiro do store (com a timeline): o plano do painel (`planMove`/`moveBlock`) roda aqui. */
const slideJson = (page: Page): Promise<Slide> =>
  page.evaluate(
    (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[id] as unknown,
    SLIDE,
  ) as Promise<Slide>;

/** Rolagem do corpo do painel de tarefas (onde a lista rola). */
const paneScrollTop = (page: Page): Promise<number> =>
  page.evaluate(() => document.querySelector('[data-testid="task-pane-selection"]')?.lastElementChild?.scrollTop ?? -1);

/** A linha está inteira à vista no painel (abaixo do topo fixo com os botões e o filtro)? */
const rowVisible = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((oid) => {
    const li = document.querySelector<HTMLElement>(`[data-testid="selection-pane"] li[data-object="${oid}"]`);
    const body = document.querySelector('[data-testid="task-pane-selection"]')?.lastElementChild;
    const head = document.querySelector('[data-pane-head]');
    if (!li || !body) return false;
    const r = li.getBoundingClientRect();
    const b = body.getBoundingClientRect();
    const top = Math.max(b.top, head?.getBoundingClientRect().bottom ?? b.top);
    return r.top >= top - 1 && r.bottom <= b.bottom + 1;
  }, id);

/** Põe a linha no meio do painel (as vizinhas também ficam à vista). */
const centerRow = (page: Page, id: string): Promise<void> =>
  page.evaluate((oid) => {
    document
      .querySelector<HTMLElement>(`[data-testid="selection-pane"] li[data-object="${oid}"]`)
      ?.scrollIntoView({ block: 'center' });
  }, id);

const storeState = (page: Page) =>
  page.evaluate((id) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return {
      objects: s.doc?.slides[id]?.objects ?? [],
      selection: s.selection.objects,
      entries: s.history.past.length,
      past: s.history.past.map((e) => e.label),
      future: s.history.future.map((e) => e.label),
      message: s.messages.at(-1)?.text ?? '',
    };
  }, SLIDE);

const waitCanvasMatches = async (page: Page): Promise<boolean> => {
  for (let i = 0; i < 60; i++) {
    const [a, b] = await Promise.all([paneOrder(page), canvasOrder(page, SLIDE)]);
    if (a.length && a.join() === b.join()) return true;
    await page.waitForTimeout(100);
  }
  return false;
};

/** Rola a lista do painel para o começo (a 1ª linha logo abaixo do cabeçalho fixo). */
const scrollPaneTop = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const body = document.querySelector('[data-testid="task-pane-selection"]')?.lastElementChild;
    if (body) body.scrollTop = 0;
  });

/** Arrasta a linha `from` até a metade de CIMA da linha `to` (mouse do Playwright, em passos). */
async function dragRowAbove(
  page: Page,
  from: string,
  to: string,
  shot?: string,
): Promise<{ frames: number[]; cursor: string; ghost: string }> {
  const src = await page.locator(`[data-testid="selection-pane"] li[data-object="${from}"]`).boundingBox();
  const dst = await page.locator(`[data-testid="selection-pane"] li[data-object="${to}"]`).boundingBox();
  if (!src || !dst) throw new Error('linha fora da tela');
  // quadros durante o arrasto (rAF), medidos dentro da página
  await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __framesOn: boolean };
    w.__frames = [];
    w.__framesOn = true;
    let last = performance.now();
    const tick = (t: number): void => {
      w.__frames.push(t - last);
      last = t;
      if (w.__framesOn) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const x = src.x + Math.min(60, src.width / 3);
  await page.mouse.move(x, src.y + src.height / 2);
  await page.mouse.down();
  const y1 = dst.y + 4;
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x, src.y + src.height / 2 + ((y1 - (src.y + src.height / 2)) * i) / steps);
  }
  await page.waitForTimeout(80);
  // linha de inserção + a linha arrastada (`*-pane.png` = só o painel)
  if (shot?.endsWith('-pane.png')) await shotPane(page, shot);
  else if (shot) await page.screenshot({ path: join(outDir, shot) });
  // ainda apertado: cursor da janela e o texto da sombra (o motivo de um soltar recusado)
  const cursor = await page.evaluate(() => document.body.style.cursor);
  const ghost = await page.evaluate(() => document.querySelector('[data-testid="drag-ghost"]')?.textContent ?? '');
  await page.mouse.up();
  await page.waitForTimeout(150);
  const frames = await page.evaluate(() => {
    const w = window as unknown as { __frames: number[]; __framesOn: boolean };
    w.__framesOn = false;
    return w.__frames.slice(1);
  });
  return { frames, cursor, ghost };
}

/**
 * Um filho de grupo de TOPO e o plano de arrastá-lo para logo acima do próprio grupo (metade de cima
 * da linha do grupo), escolhido pelo plano do PAINEL (`planMove` + `moveBlock`, aqui no Node):
 * `blocked` = recusado (grupo com traço: oculto, animado…); `visibleChild` = só filhos não ocultos.
 */
function pickChild(
  slide: Slide,
  want: { blocked: boolean; visibleChild: boolean },
): { group: GroupObject; child: string; block: MoveBlock | null } | null {
  const tree = paneTree(slide);
  for (const r of tree.rows) {
    const o = r.object;
    if (r.parent !== null || o.kind !== 'group' || o.children.length < 2) continue;
    // o filho de CIMA primeiro: é a linha logo abaixo da do grupo
    for (const c of [...o.children].reverse()) {
      if (want.visibleChild && c.hidden === true) continue;
      const plan = planMove(tree, slide, [c.id], { parent: null, index: r.index + 1, depth: 0 });
      if (!plan) continue;
      const block = moveBlock(tree, slide, plan);
      if ((block !== null) === want.blocked) return { group: o, child: c.id, block };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 7. Revisão de 14/10 (W5): Transformar, Renomear com o filtro escondendo a linha, toque
// ---------------------------------------------------------------------------

interface MorphCase {
  slide: string;
  group: string;
  groupName: string;
  child: string;
  childName: string;
  partner: string | null;
}

/**
 * Casos do TRANSFORMAR escolhidos pelo plano do PAINEL aqui no Node, na cópia do SUB (`morphLinks` +
 * `moveBlock`): o filho de cima de um grupo de topo arrastado para logo acima do grupo, num slide que
 * troca Transformar com um vizinho — `blocked` (mudaria a transição) e `allowed` (só esmaece).
 */
function pickMorphCases(dir: string): { blocked: MorphCase | null; allowed: MorphCase | null } {
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = p.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const doc = createDoc(p, files);
  const order = ['ep1.s1029', ...p.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides))];
  const out: { blocked: MorphCase | null; allowed: MorphCase | null } = { blocked: null, allowed: null };
  for (const id of order) {
    const slide = doc.slides[id];
    if (!slide) continue;
    const links = morphLinks(doc, id);
    if (!links.length) continue;
    const tree = paneTree(slide);
    for (const r of tree.rows) {
      const o = r.object;
      if (r.parent !== null || o.kind !== 'group' || o.children.length < 2) continue;
      const c = o.children[o.children.length - 1] as SceneObject; // o de cima: a linha logo abaixo do grupo
      const plan = planMove(tree, slide, [c.id], { parent: null, index: r.index + 1, depth: 0 });
      if (!plan) continue;
      const block = moveBlock(tree, slide, plan, links);
      const one: MorphCase = {
        slide: id,
        group: o.id,
        groupName: o.name,
        child: c.id,
        childName: c.name,
        partner: block?.morph?.slide ?? links[0]?.slide ?? null,
      };
      if (block?.trait === 'morph') out.blocked ??= one;
      else if (!block) out.allowed ??= one;
      if (out.blocked && out.allowed) return out;
    }
  }
  return out;
}

/** O slide `id` no store: objetos, entradas na história e a última mensagem. */
const slideState = (page: Page, id: string) =>
  page.evaluate((sid) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return {
      objects: s.doc?.slides[sid]?.objects ?? [],
      entries: s.history.past.length,
      message: s.messages.at(-1)?.text ?? '',
      selection: s.selection.objects,
    };
  }, id);

/** Abre o editor no slide `id` numa página nova (contexto dado) e o Painel de Seleção. */
async function openAt(ctx: { newPage(): Promise<Page> }, id: string): Promise<{ page: Page; seen: string[] }> {
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  await page.goto(`${editor.base}?project=${project}&slide=${id}`);
  const opened = await waitOpened(page);
  if (!opened.ok) problems.push(`abertura (${id}) com erros: ${JSON.stringify(opened.errors)}`);
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`, { timeout: 60_000 });
  await page.waitForTimeout(800);
  await page.click('[data-testid="slide-canvas"]', { position: { x: 5, y: 5 } }).catch(() => undefined);
  await page.keyboard.press('Alt+F10');
  await page.waitForSelector('[data-testid="selection-pane"] li');
  await page.waitForTimeout(300);
  return { page, seen };
}

/** Toque longo + arrastar com o DEDO (CDP): segura `holdMs` parado e leva o dedo até `toY`. */
async function touchDrag(
  page: Page,
  cdp: { send(method: string, params?: Record<string, unknown>): Promise<unknown> },
  x: number,
  fromY: number,
  toY: number,
  holdMs: number,
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: fromY }] });
  if (holdMs > 0) await page.waitForTimeout(holdMs);
  // sem segurar = um "peteleco" de quem rola a lista: o dedo já sai 20 px no 1º movimento (uma pessoa
  // anda isso em poucos ms; com a máquina carregada, passos pequenos do CDP somariam o tempo do toque longo)
  else
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: fromY + Math.sign(toY - fromY) * 20 }],
    });
  const steps = 15;
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: fromY + ((toY - fromY) * i) / steps }],
    });
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(300);
}

/** Medidas de toque do painel: linha, botões do olho/cadeado e do topo, e `(pointer: coarse)`. */
const touchMetrics = (page: Page) =>
  page.evaluate(() => {
    const li = document.querySelector<HTMLElement>('[data-testid="selection-pane"] li');
    const btn = li?.querySelector<HTMLElement>('button[aria-label^="Ocultar"], button[aria-label^="Mostrar"]');
    const head = document.querySelector<HTMLElement>('[data-pane-head] button');
    const filter = document.querySelector<HTMLElement>('[data-pane-head] label');
    const pane = document.querySelector<HTMLElement>('[data-testid="task-pane-selection"]');
    const r = (el: HTMLElement | null | undefined) => {
      const b = el?.getBoundingClientRect();
      return b ? { w: Math.round(b.width), h: Math.round(b.height) } : null;
    };
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      row: r(li),
      eye: r(btn),
      headButton: r(head),
      filter: r(filter),
      pane: r(pane),
      touchAction: li ? getComputedStyle(li).touchAction : null,
      viewport: { w: innerWidth, h: innerHeight },
    };
  });

async function reviewW5(): Promise<void> {
  const w5: Record<string, unknown> = {};
  summary['w5'] = w5;
  // 7a. Transformar (só com a cópia do SUB)
  const cases = copy ? pickMorphCases(copy.dir) : { blocked: null, allowed: null };
  w5['morphCases'] = cases;
  if (cases.blocked) {
    const c = cases.blocked;
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const { page, seen } = await openAt(ctx, c.slide);
    await centerRow(page, c.group);
    await page.waitForTimeout(150);
    const s0 = await slideState(page, c.slide);
    const { cursor, ghost, frames } = await dragRowAbove(page, c.child, c.group, 'morph-refused-pane.png');
    await page.waitForTimeout(300);
    const s1 = await slideState(page, c.slide);
    // o mesmo arrasto de novo: o 1º de uma página nova paga a montagem da sombra (DragOverlay) e o que
    // a página ainda carrega; o 2º mostra o custo do arrastar em si (com o plano do Transformar)
    const again = await dragRowAbove(page, c.child, c.group);
    await page.waitForTimeout(300);
    const s1b = await slideState(page, c.slide);
    const unchanged =
      JSON.stringify(s1.objects) === JSON.stringify(s0.objects) &&
      s1.entries === s0.entries &&
      JSON.stringify(s1b.objects) === JSON.stringify(s0.objects) &&
      s1b.entries === s0.entries;
    w5['morphRefused'] = {
      ...c,
      unchanged,
      cursor,
      ghost,
      message: s1.message,
      dragFramesP95Ms: round(pct(frames, 95)),
      dragFramesMaxMs: round(Math.max(...frames)),
      secondDragFramesP95Ms: round(pct(again.frames, 95)),
      secondDragFramesMaxMs: round(Math.max(...again.frames)),
      secondCursor: again.cursor,
    };
    if (!unchanged) problems.push('Transformar: o soltar recusado mudou o slide');
    if (cursor !== 'not-allowed') problems.push(`Transformar: soltar recusado sem o cursor proibido ("${cursor}")`);
    if (!ghost.includes('(Transformar)')) problems.push(`Transformar: a sombra não disse o motivo ("${ghost}")`);
    if (!/^Não dá para tirar .*Transformar/.test(s1.message))
      problems.push(`Transformar: a barra não disse o motivo ("${s1.message}")`);
    // 7a''. REORDENAR dentro do mesmo grupo é aceito (é a ordem de desenho pedida). Desde a W6 a ordem dos filhos
    // NÃO entra no conteúdo do grupo que o Morph compara (`morphContentKey`): os pares não mudam e a barra não
    // avisa nada (W18, fechamento: o roteiro ainda esperava o aviso "A nova ordem muda quem se transforma")
    const kids = await page.evaluate(
      ({ sid, gid }) => {
        const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
        const g = (s.doc?.slides[sid]?.objects ?? []).find((o) => o.id === gid);
        return (g?.children ?? []).map((o) => o.id);
      },
      { sid: c.slide, gid: c.group },
    );
    if (kids.length >= 2) {
      const r0 = await slideState(page, c.slide);
      await dragRowAbove(page, kids[0] as string, kids[kids.length - 1] as string);
      await page.waitForTimeout(300);
      const r1 = await slideState(page, c.slide);
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
      const r2 = await slideState(page, c.slide);
      w5['morphReorderNotice'] = {
        moved: kids[0],
        entries: r1.entries - r0.entries,
        message: r1.message,
        undoEqual: JSON.stringify(r2.objects) === JSON.stringify(r0.objects),
      };
      if (r1.entries - r0.entries !== 1) problems.push('Transformar: reordenar no mesmo grupo não foi aceito');
      // (a barra ainda mostra a recusa do passo anterior: só o aviso do reordenar conta)
      if (r1.message.startsWith('A nova ordem muda quem se transforma'))
        problems.push(`Transformar: reordenar no grupo casado avisou sem mudar os pares ("${r1.message}")`);
      if (JSON.stringify(r2.objects) !== JSON.stringify(r0.objects))
        problems.push('Transformar: Ctrl+Z do reordenar não devolveu o slide igual');
    }
    // 7a'. o que só ESMAECE pode sair do grupo (1 entrada; Ctrl+Z volta igual)
    if (cases.allowed) {
      const a = cases.allowed;
      if (a.slide !== c.slide) {
        await page.evaluate(
          (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, objects: [] }),
          a.slide,
        );
        await page.waitForSelector(`[data-testid="selection-pane"] li[data-object="${a.group}"]`);
        await page.waitForTimeout(400);
      }
      await centerRow(page, a.group);
      await page.waitForTimeout(150);
      const a0 = await slideState(page, a.slide);
      await dragRowAbove(page, a.child, a.group);
      const a1 = await slideState(page, a.slide);
      const at = a1.objects.findIndex((o) => o.id === a.group);
      const out = at >= 0 && a1.objects[at + 1]?.id === a.child;
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
      const a2 = await slideState(page, a.slide);
      w5['morphAllowed'] = {
        ...a,
        movedOut: out,
        entries: a1.entries - a0.entries,
        undoEqual: JSON.stringify(a2.objects) === JSON.stringify(a0.objects),
      };
      if (!out || a1.entries - a0.entries !== 1) problems.push('Transformar: o soltar que só esmaece não foi aceito');
      if (JSON.stringify(a2.objects) !== JSON.stringify(a0.objects))
        problems.push('Transformar: Ctrl+Z do soltar aceito não devolveu o slide igual');
    }
    problems.push(...classify(seen).own.map((p) => `Transformar: ${p}`));
    await ctx.close();
  } else w5['morphRefused'] = { skipped: hasLocal ? 'nenhum caso no SUB' : 'sem local/ (fixture)' };

  // 7b. "Renomear" pela Pesquisa com o filtro escondendo a linha e o grupo dela recolhido
  {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const { page, seen } = await openAt(ctx, SLIDE);
    const slide = (await page.evaluate(
      (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[id] as unknown,
      SLIDE,
    )) as Slide;
    const g = [...slide.objects].reverse().find((o) => o.kind === 'group' && o.children.length > 0) as
      GroupObject | undefined;
    if (!g) w5['renameWithFilter'] = { skipped: 'slide sem grupo' };
    else {
      const child = g.children[0] as SceneObject;
      await centerRow(page, g.id);
      await page.click(`[data-testid="selection-pane"] li[data-object="${g.id}"] button[aria-label^="Recolher"]`);
      await page.fill('[aria-label="Filtrar objetos por nome"]', 'zzz-nao-existe');
      await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [id] }),
        child.id,
      );
      const st0 = await slideState(page, SLIDE);
      await page.locator('[data-testid="command-search"] input').click();
      await page.keyboard.type('Renomear');
      const opt = page.locator('[data-search-result="command:selectionPane.rename"]');
      const found = await opt
        .first()
        .waitFor({ timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (found) await opt.first().click();
      await page.waitForTimeout(400);
      const field = await page.evaluate(() => {
        const i = document.querySelector<HTMLInputElement>('input[aria-label="Nome do objeto"]');
        const f = document.querySelector<HTMLInputElement>('[aria-label="Filtrar objetos por nome"]');
        const body = document.querySelector('[data-testid="task-pane-selection"]')?.lastElementChild;
        const r = i?.getBoundingClientRect();
        const b = body?.getBoundingClientRect();
        return {
          shown: !!i,
          focused: !!i && document.activeElement === i,
          inView: !!r && !!b && r.top >= b.top - 1 && r.bottom <= b.bottom + 1,
          filter: f?.value ?? null,
        };
      });
      if (field.shown) {
        await page.keyboard.press('Control+a');
        await page.keyboard.type('Pela Pesquisa');
        await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(200);
      const st1 = await slideState(page, SLIDE);
      const find = (l: Obj[]): Obj | undefined => {
        for (const o of l) {
          if (o.id === child.id) return o;
          const x = o.children ? find(o.children) : undefined;
          if (x) return x;
        }
        return undefined;
      };
      const renamed = find(st1.objects)?.name === 'Pela Pesquisa';
      await page.keyboard.press('Control+z');
      w5['renameWithFilter'] = {
        group: g.id,
        child: child.id,
        searchOption: found,
        field,
        renamed,
        entries: st1.entries - st0.entries,
      };
      if (!found) foreign.push('Pesquisar (E03) não ofereceu "Renomear" (selectionPane.rename)');
      else if (!field.shown || !field.focused || !field.inView || field.filter !== '' || !renamed)
        problems.push(`Renomear com o filtro escondendo a linha: ${JSON.stringify(field)} renomeou=${renamed}`);
    }
    problems.push(...classify(seen).own.map((p) => `Renomear com filtro: ${p}`));
    await ctx.close();
  }

  // 7c/7d. Toque: notebook com tela de toque (o ponteiro principal é o mouse) e Android emulado 800×360
  const touchCases: { name: string; opts: Parameters<typeof browser.newContext>[0] }[] = [
    { name: 'touchLaptop', opts: { viewport: { width: 1366, height: 768 }, hasTouch: true } },
    {
      name: 'android800x360',
      opts: {
        viewport: { width: 800, height: 360 },
        hasTouch: true,
        isMobile: true,
        deviceScaleFactor: 2,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      },
    },
  ];
  for (const tc of touchCases) {
    const ctx = await browser.newContext(tc.opts);
    const r: Record<string, unknown> = {};
    w5[tc.name] = r;
    try {
      const { page, seen } = await openAt(ctx, SLIDE);
      // 360 px de altura: a faixa recolhida (Ctrl+F1) deixa lugar para as linhas do painel
      if (tc.name === 'android800x360') {
        await page.keyboard.press('Control+F1');
        await page.waitForTimeout(400);
      }
      await scrollPaneTop(page);
      await page.waitForTimeout(200);
      r['metrics'] = await touchMetrics(page);
      // faixa da tela onde as linhas aparecem (abaixo do topo fixo do painel, acima do pé da área que rola)
      const band = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="task-pane-selection"]')?.lastElementChild;
        const head = document.querySelector('[data-pane-head]');
        const b = body?.getBoundingClientRect();
        return b ? { top: Math.max(b.top, head?.getBoundingClientRect().bottom ?? b.top), bottom: b.bottom } : null;
      });
      r['rowsBand'] = band;
      const yIn = (box: { y: number; height: number }): number =>
        band ? Math.min(box.y + box.height / 2, band.bottom - 6) : box.y + box.height / 2;
      const cdp = await ctx.newCDPSession(page);
      const order = await paneOrder(page);
      const topIds = new Set((await slideState(page, SLIDE)).objects.map((o) => o.id));
      // tocar numa linha = selecionar
      const tapId = order[0] as string;
      const tapBox = await page.locator(`[data-testid="selection-pane"] li[data-object="${tapId}"]`).boundingBox();
      if (tapBox) await page.touchscreen.tap(tapBox.x + Math.min(60, tapBox.width / 3), yIn(tapBox));
      await page.waitForTimeout(200);
      r['tapSelects'] = (await slideState(page, SLIDE)).selection.join() === tapId;
      if (!r['tapSelects']) problems.push(`${tc.name}: tocar na linha não selecionou`);
      // arrastar o dedo SEM segurar: rola (nada muda)
      // a 2ª linha (de topo) vai para cima da 1ª: as duas à vista mesmo na tela de 360 px
      const moving = order[1] && topIds.has(order[1]) ? order[1] : undefined;
      if (!moving) r['drag'] = { skipped: 'a 2ª linha não é de topo' };
      const first = order[0] as string;
      if (moving) {
        const src = await page.locator(`[data-testid="selection-pane"] li[data-object="${moving}"]`).boundingBox();
        const dst = await page.locator(`[data-testid="selection-pane"] li[data-object="${first}"]`).boundingBox();
        if (src && dst) {
          const x = src.x + Math.min(60, src.width / 3);
          const s0 = await slideState(page, SLIDE);
          await touchDrag(page, cdp, x, yIn(src), dst.y + 4, 0);
          const s1 = await slideState(page, SLIDE);
          r['swipeNoHold'] = { entries: s1.entries - s0.entries };
          if (s1.entries !== s0.entries) problems.push(`${tc.name}: arrastar o dedo sem segurar mudou o slide`);
          // toque LONGO e arrastar: reordena (1 entrada), palco = painel
          await scrollPaneTop(page);
          await page.waitForTimeout(200);
          const src2 = await page.locator(`[data-testid="selection-pane"] li[data-object="${moving}"]`).boundingBox();
          const dst2 = await page.locator(`[data-testid="selection-pane"] li[data-object="${first}"]`).boundingBox();
          if (src2 && dst2) {
            await touchDrag(page, cdp, x, yIn(src2), dst2.y + 4, 450);
            const s2 = await slideState(page, SLIDE);
            const onTop = s2.objects[s2.objects.length - 1]?.id === moving;
            const menuOpen = (await page.locator('[data-testid="context-menu-selectionPane"]').count()) > 0;
            const same = await waitCanvasMatches(page);
            await page.screenshot({ path: join(outDir, `${tc.name}.png`) });
            r['longPressDrag'] = {
              moved: moving,
              onTop,
              entries: s2.entries - s1.entries,
              canvasMatches: same,
              menuOpen,
            };
            if (!onTop || s2.entries - s1.entries !== 1)
              problems.push(`${tc.name}: toque longo + arrastar não reordenou (${JSON.stringify(r['longPressDrag'])})`);
            if (!same) problems.push(`${tc.name}: depois do arrasto com o dedo, palco ≠ painel`);
            if (menuOpen) problems.push(`${tc.name}: o menu de contexto abriu durante o arrasto com o dedo`);
            await page.keyboard.press('Escape');
            await page.keyboard.press('Control+z');
            await page.waitForTimeout(200);
          }
        }
      }
      const { own, foreign: f } = classify(seen);
      problems.push(...own.map((p) => `${tc.name}: ${p}`));
      foreign.push(...f);
    } catch (err) {
      problems.push(`${tc.name}: ${(err as Error).message}`);
    } finally {
      await ctx.close();
    }
  }
}

const copy = hasLocal ? copyLocalProject('subteste') : null;
const editor = await startEditor({ build: true, ...(copy ? { server: copy.server } : {}) });
const url = `${editor.base}?project=${project}&slide=${SLIDE}`;
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = {
  url,
  slide: SLIDE,
  mode: editor.mode,
  buildMs: Math.round(editor.buildMs ?? 0),
};
const problems: string[] = [];
/** Problemas de OUTRAS tarefas em andamento na mesma árvore (registrados, não reprovam o E07). */
const foreign: string[] = [];
const loads: number[] = [];
const freeRam: number[] = [];
/** Custo FIXO × Painel de Seleção, abrindo pelo store (`setView`) na MESMA página, alternados. */
const fixed: { empty: number[]; selection: number[] } = { empty: [], selection: [] };
let emptyPane: string | null = null;

/**
 * A persistência (E02) procura arquivos OPCIONAIS do projeto ao abrir (manifesto de gravação,
 * `editor.json`, `patches/editor.json`): 404 neles é esperado na cópia de um importado. O Chromium
 * repete cada falha de recurso no console sem a URL — a URL já está na linha HTTP.
 */
function classify(seen: readonly string[]): { own: string[]; foreign: string[] } {
  const optional = /HTTP 404 .*\/fs\/(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
  const own: string[] = [];
  const other: string[] = [];
  for (const p of seen) {
    if (optional.test(p)) other.push(p);
    else if (/^console: Failed to load resource: the server responded with a status of 404/.test(p)) continue;
    else own.push(p);
  }
  return { own, foreign: [...new Set(other)] };
}

try {
  if (editor.outDir) for (const l of scanBuild(editor.outDir)) problems.push(`texto interno no JS do build: ${l}`);
  // ---- 1. abrir o painel (3 execuções × 7 aberturas; a 1ª de cada execução é a frio)
  const runs: { cold: number; warm: number[]; full: number[]; longTask: number }[] = [];
  const switches: number[][] = [];
  let rowsCount = 0;
  for (let run = 0; run < RUNS; run++) {
    loads.push(await machineLoad());
    freeRam.push(freeRamGb());
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const seen = watchProblems(page);
    await page.goto(url);
    const opened = await waitOpened(page);
    if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors)}`);
    await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${SLIDE}"]`, { timeout: 60_000 });
    rowsCount = await page.evaluate((id) => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      let n = 0;
      const walk = (l: Obj[]): void => {
        for (const o of l) {
          n++;
          if (o.children) walk(o.children);
        }
      };
      walk(s.doc?.slides[id]?.objects ?? []);
      return n;
    }, SLIDE);
    await page.waitForTimeout(1200); // miniaturas e fontes assentam
    await page.click('[data-testid="slide-canvas"]', { position: { x: 5, y: 5 } }).catch(() => undefined);
    const times: OpenTiming[] = [];
    for (let k = 0; k < OPENS_PER_RUN; k++) {
      times.push(await measureOpen(page, rowsCount));
      await page.waitForTimeout(250);
      await page.keyboard.press('Alt+F10'); // fecha
      await page.waitForTimeout(250);
    }
    runs.push({
      cold: round(times[0]!.paintMs),
      warm: times.slice(1).map((t) => round(t.paintMs)),
      full: times.map((t) => round(t.fullMs)),
      longTask: round(Math.max(...times.map((t) => t.longTaskMs))),
    });
    // 1b. com o painel ABERTO: PageDown do slide anterior (na ordem do capítulo) para o de 173 objetos
    const prev = await page.evaluate((id) => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
        doc: { project: { chapters: { sections: { slides: string[] }[] }[] } };
      };
      for (const c of s.doc.project.chapters) {
        const all = c.sections.flatMap((x) => x.slides);
        const at = all.indexOf(id);
        if (at > 0) return all[at - 1] as string;
      }
      return null;
    }, SLIDE);
    if (prev) {
      await page.keyboard.press('Alt+F10');
      await page.waitForSelector('[data-testid="selection-pane"] li');
      const times2: number[] = [];
      for (let k = 0; k < 5; k++) {
        await page.evaluate(
          (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, objects: [] }),
          prev,
        );
        await page.waitForTimeout(500);
        await page.click('[data-testid="slide-canvas"]', { position: { x: 5, y: 5 } }).catch(() => undefined);
        try {
          times2.push(round(await measureSwitch(page, SLIDE, rowsCount)));
        } catch (err) {
          problems.push(`PageDown com o painel aberto: ${(err as Error).message}`);
          break;
        }
        await page.waitForTimeout(300);
      }
      switches.push(times2);
      await page.keyboard.press('Alt+F10'); // fecha
      await page.waitForTimeout(250);
    }
    // 1c. custo FIXO de abrir um painel (planejado, vazio) × o Painel de Seleção, alternados (setView)
    emptyPane ??= await emptyPaneId(page);
    if (emptyPane) {
      for (let k = 0; k < 4; k++) {
        fixed.empty.push(round(await measureByView(page, emptyPane, rowsCount)));
        fixed.selection.push(round(await measureByView(page, 'selection', rowsCount)));
      }
    }
    if (run < RUNS - 1) {
      const { own, foreign: f } = classify(seen);
      problems.push(...own.map((p) => `execução ${run + 1}: ${p}`));
      foreign.push(...f);
    }
    if (run < RUNS - 1) await page.close();
    else {
      // ---- 2..5 na última página
      await page.keyboard.press('Alt+F10');
      await page.waitForSelector('[data-testid="selection-pane"] li');
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, 'pane-open.png') });
      await shotPane(page, 'pane-only.png');

      // 2. palco → painel: o objeto da ÚLTIMA linha selecionado pelo store aparece marcado e visível
      const order0 = await paneOrder(page);
      const last = order0[order0.length - 1] as string;
      await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [id] }),
        last,
      );
      await page.waitForTimeout(200);
      const lastVisible = await page.evaluate((id) => {
        const li = document.querySelector<HTMLElement>(`[data-testid="selection-pane"] li[data-object="${id}"]`);
        const pane = document.querySelector<HTMLElement>('[data-testid="task-pane-selection"]');
        if (!li || !pane) return { selected: false, visible: false };
        const r = li.getBoundingClientRect();
        const p = pane.getBoundingClientRect();
        return {
          selected: li.getAttribute('aria-selected') === 'true',
          visible: r.top >= p.top && r.bottom <= p.bottom + 1,
        };
      }, last);
      summary['canvasToPane'] = lastVisible;
      if (!lastVisible.selected || !lastVisible.visible)
        problems.push(`seleção do palco não apareceu no painel: ${JSON.stringify(lastVisible)}`);
      // painel → palco: clique numa linha
      await scrollPaneTop(page);
      const second = order0[1] as string;
      await page.click(`[data-testid="selection-pane"] li[data-object="${second}"]`);
      const sel = (await storeState(page)).selection;
      summary['paneToCanvas'] = sel;
      if (sel.join() !== second) problems.push(`clique na linha selecionou ${sel.join()} (esperava ${second})`);
      const outlined = await page.evaluate(
        (id) => !!document.querySelector(`[data-testid="selection-overlay"] [data-object="${id}"]`),
        second,
      );
      if (!outlined) problems.push('o palco não contornou o objeto selecionado pelo painel');
      // seleção MÚLTIPLA: Ctrl+clique em outra linha de topo → as duas no store e contornadas no palco
      const topIds = new Set((await storeState(page)).objects.map((o) => o.id));
      const third = order0.slice(2).find((id) => topIds.has(id)) as string;
      await page.click(`[data-testid="selection-pane"] li[data-object="${third}"]`, { modifiers: ['Control'] });
      const multi = (await storeState(page)).selection;
      const outlinedBoth = await page.evaluate(
        (ids) => ids.every((id) => !!document.querySelector(`[data-testid="selection-overlay"] [data-object="${id}"]`)),
        [second, third],
      );
      summary['multiSelect'] = { selection: multi, outlinedBoth };
      if (multi.join() !== [second, third].join()) problems.push(`Ctrl+clique selecionou ${multi.join()}`);
      if (!outlinedBoth) problems.push('o palco não contornou os dois objetos da seleção múltipla');
      await shotPane(page, 'multi-select-pane.png');

      // 2b. Ctrl+clique / Shift+clique numa linha LONGE da 1ª selecionada: a lista não pula (antes
      // rolava de volta até a 1ª e a linha clicada saía da tela); o palco selecionando uma linha que
      // já está à vista também não rola
      if (order0.length > 40) {
        await scrollPaneTop(page);
        await page.click(`[data-testid="selection-pane"] li[data-object="${second}"]`);
        const far = order0[order0.length - 3] as string;
        const farther = order0[order0.length - 6] as string;
        await centerRow(page, far);
        await page.waitForTimeout(150);
        const s0 = await paneScrollTop(page);
        await page.click(`[data-testid="selection-pane"] li[data-object="${far}"]`, { modifiers: ['Control'] });
        await page.waitForTimeout(200);
        const s1 = await paneScrollTop(page);
        const ctrlVisible = await rowVisible(page, far);
        await page.click(`[data-testid="selection-pane"] li[data-object="${farther}"]`, { modifiers: ['Shift'] });
        await page.waitForTimeout(200);
        const s2 = await paneScrollTop(page);
        const shiftVisible = await rowVisible(page, farther);
        const selCount = (await storeState(page)).selection.length;
        // palco → painel com a linha JÁ à vista: não rola
        await page.evaluate(
          (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [id] }),
          far,
        );
        await page.waitForTimeout(200);
        const s3 = await paneScrollTop(page);
        summary['farClicks'] = {
          scrollBefore: s0,
          afterCtrlClick: s1,
          ctrlClickedRowVisible: ctrlVisible,
          afterShiftClick: s2,
          shiftClickedRowVisible: shiftVisible,
          selectedAfterShift: selCount,
          afterStageSelectsVisibleRow: s3,
        };
        if (Math.abs(s1 - s0) > 1 || !ctrlVisible)
          problems.push(`Ctrl+clique numa linha longe rolou a lista (${s0} → ${s1})`);
        if (Math.abs(s2 - s0) > 1 || !shiftVisible)
          problems.push(`Shift+clique numa linha longe rolou a lista (${s0} → ${s2})`);
        if (Math.abs(s3 - s0) > 1)
          problems.push(`o palco selecionou uma linha já à vista e a lista rolou (${s0} → ${s3})`);
      }

      // 3. reordenar arrastando: uma linha de topo (a 4ª linha de topo) para o alto da lista
      await scrollPaneTop(page);
      if (!(await waitCanvasMatches(page))) problems.push('ordem do painel ≠ ordem do palco ANTES de arrastar');
      const top = (await storeState(page)).objects.map((o) => o.id).reverse(); // de cima para baixo
      const moving = top[3] as string;
      const entries0 = (await storeState(page)).entries;
      const { frames, cursor: dragCursor } = await dragRowAbove(page, moving, order0[0] as string, 'dragging.png');
      const afterDrag = await storeState(page);
      summary['reorder'] = {
        moved: moving,
        nowOnTop: afterDrag.objects[afterDrag.objects.length - 1]?.id === moving,
        entries: afterDrag.entries - entries0,
        framesP95Ms: round(pct(frames, 95)),
        framesMaxMs: round(Math.max(...frames)),
        frames: frames.length,
        cursor: dragCursor,
      };
      if (afterDrag.objects[afterDrag.objects.length - 1]?.id !== moving)
        problems.push('arrastar não levou o objeto para o topo');
      if (afterDrag.entries - entries0 !== 1)
        problems.push(`arrastar gerou ${afterDrag.entries - entries0} entradas na história`);
      const same = await waitCanvasMatches(page);
      summary['reorderCanvasMatches'] = same;
      if (!same) problems.push('depois de arrastar, a ordem do palco ≠ a ordem do painel');
      await page.screenshot({ path: join(outDir, 'reordered.png') });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);

      // 4. filho de um grupo COMUM (sem traço: o painel deixa sair) para logo acima do próprio grupo
      const before = await storeState(page);
      const slide0 = await slideJson(page);
      const neutral = pickChild(slide0, { blocked: false, visibleChild: false });
      if (!neutral) summary['reparent'] = { skipped: 'nenhum grupo comum com 2+ filhos neste slide' };
      if (neutral) {
        const { group, child } = neutral;
        await centerRow(page, group.id);
        await page.waitForTimeout(150);
        const boxes0 = await canvasBoxes(page, SLIDE);
        const vis0 = await canvasVisibility(page, SLIDE);
        await dragRowAbove(page, child, group.id);
        const after = await storeState(page);
        const at = after.objects.findIndex((o) => o.id === group.id);
        const nowAbove = at >= 0 && after.objects[at + 1]?.id === child;
        await page.waitForTimeout(400);
        const boxes1 = await canvasBoxes(page, SLIDE);
        const vis1 = await canvasVisibility(page, SLIDE);
        let maxDiff = 0;
        for (const [id, b] of Object.entries(boxes0)) {
          const c = boxes1[id];
          if (!c) continue;
          for (let k = 0; k < 4; k++) maxDiff = Math.max(maxDiff, Math.abs((b[k] as number) - (c[k] as number)));
        }
        const visChanged = changedKeys(vis0, vis1);
        summary['reparent'] = {
          group: group.id,
          child,
          nowAboveGroup: nowAbove,
          entries: after.entries - before.entries,
          maxScreenDiffPx: round(maxDiff * 100) / 100,
          leaves: Object.keys(vis0).length,
          visibilityChanged: visChanged,
        };
        if (!nowAbove) problems.push('o filho não saiu do grupo para logo acima dele');
        if (after.entries - before.entries !== 1) problems.push('tirar do grupo não gerou 1 entrada na história');
        if (maxDiff > 0.5) problems.push(`a aparência mudou ao tirar do grupo (${maxDiff.toFixed(2)} px)`);
        if (visChanged.length)
          problems.push(`a visibilidade no palco mudou ao tirar do grupo: ${visChanged.join(', ')}`);
        if (!(await waitCanvasMatches(page))) problems.push('depois de reparentar, a ordem do palco ≠ a do painel');
        await page.screenshot({ path: join(outDir, 'reparented.png') });
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(300);
        const back = await storeState(page);
        if (JSON.stringify(back.objects) !== JSON.stringify(before.objects))
          problems.push('Ctrl+Z não devolveu o slide igual');
        // 4b. o grupo para dentro do PRÓPRIO filho: linha tracejada, cursor "proibido", nada muda
        const kids = group.children.map((c) => c.id).reverse(); // como o painel: o de cima primeiro
        const into = (kids[1] ?? kids[0]) as string;
        await centerRow(page, group.id);
        await page.waitForTimeout(150);
        const { cursor } = await dragRowAbove(page, group.id, into, 'invalid-drop-pane.png');
        const still = await storeState(page);
        const unchanged = JSON.stringify(still.objects) === JSON.stringify(before.objects);
        summary['invalidDrop'] = {
          group: group.id,
          into,
          unchanged,
          entries: still.entries - back.entries,
          cursor,
        };
        if (!unchanged || still.entries !== back.entries)
          problems.push('soltar um grupo dentro dele mesmo mudou o slide');
        if (cursor !== 'not-allowed') problems.push(`soltar impossível sem o cursor proibido (veio "${cursor}")`);
      }

      // 4c. um filho VISÍVEL de um grupo com TRAÇO (no SUB: as cartas e lojas ocultas) para fora dele:
      // no jogo ele apareceria desde o início — o painel recusa (e diz por quê); nada muda no palco
      const refusable = pickChild(await slideJson(page), { blocked: true, visibleChild: true });
      if (!refusable) summary['refusedDrop'] = { skipped: 'nenhum grupo com traço e filho visível neste slide' };
      if (refusable) {
        const { group, child, block } = refusable;
        await centerRow(page, group.id);
        await page.waitForTimeout(150);
        const st0 = await storeState(page);
        const vis0 = await canvasVisibility(page, SLIDE);
        const { cursor, ghost } = await dragRowAbove(page, child, group.id, 'refused-drop-pane.png');
        await page.waitForTimeout(300);
        const st1 = await storeState(page);
        const vis1 = await canvasVisibility(page, SLIDE);
        const visChanged = changedKeys(vis0, vis1);
        summary['refusedDrop'] = {
          group: group.id,
          groupName: group.name,
          child,
          trait: block?.trait,
          groupHidden: group.hidden === true,
          childVisibleOnStage: { before: vis0[child], after: vis1[child] },
          visibilityChanged: visChanged,
          unchanged: JSON.stringify(st1.objects) === JSON.stringify(st0.objects),
          entries: st1.entries - st0.entries,
          cursor,
          ghost,
          message: st1.message,
        };
        if (JSON.stringify(st1.objects) !== JSON.stringify(st0.objects) || st1.entries !== st0.entries)
          problems.push('soltar recusado (grupo com traço) mudou o slide');
        if (visChanged.length) problems.push(`soltar recusado mudou a visibilidade no palco: ${visChanged.join(', ')}`);
        if (cursor !== 'not-allowed') problems.push(`soltar recusado sem o cursor proibido (veio "${cursor}")`);
        if (!ghost.includes(`não sai de “${group.name}”`)) problems.push(`a sombra não disse o motivo: "${ghost}"`);
        if (!st1.message.startsWith('Não dá para tirar')) problems.push(`a barra não disse o motivo: "${st1.message}"`);
      }

      // 5. renomear, ocultar e bloquear — cada um desfaz com Ctrl+Z
      const target = (await paneOrder(page))[2] as string;
      const nameOf = async (id: string): Promise<Obj | undefined> => {
        const s = await storeState(page);
        const find = (l: Obj[]): Obj | undefined => {
          for (const o of l) {
            if (o.id === id) return o;
            const c = o.children ? find(o.children) : undefined;
            if (c) return c;
          }
          return undefined;
        };
        return find(s.objects);
      };
      const original = (await nameOf(target))!;
      await page.dblclick(`[data-testid="selection-pane"] li[data-object="${target}"] span`);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Renomeado no painel');
      await page.keyboard.press('Enter');
      const renamed = (await nameOf(target))?.name;
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(150);
      const restored = (await nameOf(target))?.name;
      // F2 com o foco numa linha (o F2 global é Editar Texto/Renomear Slide: a lista fica com ele)
      await page.click(`[data-testid="selection-pane"] li[data-object="${target}"] span`);
      await page.keyboard.press('F2');
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Pelo F2');
      await page.keyboard.press('Enter');
      const viaF2 = (await nameOf(target))?.name;
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(150);
      const f2Undone = (await nameOf(target))?.name === original.name;
      await page.click(
        `[data-testid="selection-pane"] li[data-object="${target}"] button[aria-label^="${original.hidden ? 'Mostrar' : 'Ocultar'}"]`,
      );
      const hid = (await nameOf(target))?.hidden === true;
      await page.screenshot({ path: join(outDir, 'hidden.png') });
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(150);
      const unhid =
        (await nameOf(target))?.hidden === original.hidden ||
        ((await nameOf(target))?.hidden === undefined && !original.hidden);
      await page.click(`[data-testid="selection-pane"] li[data-object="${target}"] button[aria-label^="Bloquear"]`);
      const locked = (await nameOf(target))?.locked === true;
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(150);
      const unlocked = (await nameOf(target))?.locked !== true;
      summary['renameHideLock'] = {
        target,
        renamed: renamed === 'Renomeado no painel',
        renameUndone: restored === original.name,
        renamedByF2: viaF2 === 'Pelo F2',
        f2Undone,
        hid: hid !== !!original.hidden,
        hideUndone: unhid,
        locked,
        lockUndone: unlocked,
      };
      for (const [k, v] of Object.entries(summary['renameHideLock'] as Record<string, unknown>)) {
        if (v === false) problems.push(`renomear/ocultar/bloquear: ${k} falhou`);
      }

      // 5b. menu de contexto (desenhado pelo E03 a partir de selection.menu.ts): botão direito → Renomear
      const menuTarget = (await paneOrder(page))[1] as string;
      await page.click(`[data-testid="selection-pane"] li[data-object="${menuTarget}"] span`, { button: 'right' });
      const menu = page.locator('[data-testid="context-menu-selectionPane"]');
      const menuShown = await menu
        .waitFor({ timeout: 3000 })
        .then(() => true)
        .catch(() => false);
      summary['contextMenu'] = { shown: menuShown };
      if (menuShown) {
        const labels = await menu
          .locator('[data-command]')
          .evaluateAll((els) => els.map((e) => e.getAttribute('data-command')));
        await page.waitForTimeout(400); // fim da animação de entrada do menu
        await page.screenshot({ path: join(outDir, 'context-menu.png') });
        // cabe na janela? (o posicionamento do menu é do E03: só registra)
        const box = await menu.boundingBox();
        const vp = page.viewportSize();
        const fits = !!box && !!vp && box.y >= 0 && box.y + box.height <= vp.height + 1;
        if (!fits)
          foreign.push(`menu de contexto (E03) passa da janela: ${JSON.stringify(box)} em ${JSON.stringify(vp)}`);
        await menu.locator('[data-command="selectionPane.rename"]').click();
        await page.waitForTimeout(200);
        await page.keyboard.press('Control+a');
        await page.keyboard.type('Pelo menu');
        await page.keyboard.press('Enter');
        const viaMenu = (await nameOf(menuTarget))?.name;
        summary['contextMenu'] = { shown: true, items: labels.length, renamed: viaMenu === 'Pelo menu' };
        if (viaMenu !== 'Pelo menu') problems.push(`Renomear pelo menu de contexto não gravou (veio "${viaMenu}")`);
        await page.keyboard.press('Control+z');
      } else {
        // o desenho do menu é do E03: sem ele, só registra (não é critério do E07)
        summary['contextMenu'] = { shown: false, note: 'menu de contexto do E03 ainda não montado nesta árvore' };
      }

      // 5c. no campo de renomear, as teclas do NAVEGADOR seguem seguradas (EDITOR §3.6: "até dentro de um
      // campo de texto") e o campo fica aberto com o texto. Sem os globais que AGEM (Salvar, Abrir,
      // Salvar como, F5): esses descarregam o nome e fecham o campo, como devem (testes do happy-dom)
      await page.waitForTimeout(300);
      await scrollPaneTop(page);
      const keysTarget = (await paneOrder(page))[3] as string;
      const keysName = (await nameOf(keysTarget))?.name;
      await page.dblclick(`[data-testid="selection-pane"] li[data-object="${keysTarget}"] span`);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Teclas');
      const keys0 = await storeState(page);
      await page.evaluate(() => {
        const w = window as unknown as { __keys: KeyboardEvent[]; __keysOn: (e: KeyboardEvent) => void };
        w.__keys = [];
        w.__keysOn = (e) => void w.__keys.push(e);
        window.addEventListener('keydown', w.__keysOn, true);
      });
      const url0 = page.url();
      // Ctrl+R e Alt+← por último: se escapassem, recarregariam/sairiam da página
      for (const k of [
        'Control+p',
        'Control+j',
        'Control+e',
        'Control+d',
        'F7',
        'Alt+ArrowRight',
        'Control+r',
        'Alt+ArrowLeft',
      ])
        await page.keyboard.press(k).catch((e: Error) => problems.push(`tecla ${k} no campo: ${e.message}`));
      await page.waitForTimeout(300);
      const keysSeen = await page
        .evaluate(() => {
          const w = window as unknown as { __keys: KeyboardEvent[]; __keysOn: (e: KeyboardEvent) => void };
          window.removeEventListener('keydown', w.__keysOn, true);
          return w.__keys
            .filter((e) => !['Control', 'Alt', 'Shift'].includes(e.key))
            .map((e) => ({
              key: `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.key}`,
              prevented: e.defaultPrevented,
            }));
        })
        .catch(() => [] as { key: string; prevented: boolean }[]);
      const field = await page.evaluate(() => {
        const i = document.querySelector<HTMLInputElement>('input[aria-label="Nome do objeto"]');
        return i ? { value: i.value, focused: document.activeElement === i } : null;
      });
      const keys1 = await storeState(page);
      summary['renameFieldKeys'] = {
        keys: keysSeen,
        field,
        samePage: page.url() === url0,
        docUnchanged: JSON.stringify(keys1.objects) === JSON.stringify(keys0.objects),
        entries: keys1.entries - keys0.entries,
      };
      if (keysSeen.length !== 8 || keysSeen.some((k) => !k.prevented))
        problems.push(`teclas do navegador não seguradas no campo de renomear: ${JSON.stringify(keysSeen)}`);
      if (field?.value !== 'Teclas' || !field.focused)
        problems.push(`o campo de renomear não ficou aberto: ${JSON.stringify(field)}`);
      if (
        page.url() !== url0 ||
        keys1.entries !== keys0.entries ||
        JSON.stringify(keys1.objects) !== JSON.stringify(keys0.objects)
      )
        problems.push('teclas no campo de renomear mudaram a página ou o documento');
      await page.keyboard.press('Escape'); // cancela
      await page.waitForTimeout(150);
      if ((await nameOf(keysTarget))?.name !== keysName) problems.push('Esc no campo de renomear gravou o nome');
      // Ctrl+B (Salvar no perfil português) DENTRO do campo: o atalho global age — descarrega o nome
      // digitado (o campo fecha) e grava (a cópia do projeto; gravar é do E02)
      await page.dblclick(`[data-testid="selection-pane"] li[data-object="${keysTarget}"] span`);
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Gravado pelo campo');
      await page.keyboard.press('Control+b');
      await page.waitForTimeout(2000);
      const ctrlB = await page.evaluate(() => {
        const st = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
          isDirty(): boolean;
          view: { keyboardProfile?: string };
        };
        return {
          profile: st.view.keyboardProfile,
          dirtyAfter: st.isDirty(),
          fieldOpen: !!document.querySelector('input[aria-label="Nome do objeto"]'),
        };
      });
      const ctrlBName = (await nameOf(keysTarget))?.name;
      summary['renameFieldCtrlB'] = { ...ctrlB, name: ctrlBName };
      if (ctrlB.profile === 'pt' && (ctrlBName !== 'Gravado pelo campo' || ctrlB.fieldOpen))
        problems.push(`Ctrl+B no campo de renomear não gravou o nome: ${JSON.stringify(summary['renameFieldCtrlB'])}`);
      if (ctrlB.profile === 'pt' && ctrlB.dirtyAfter)
        foreign.push('Ctrl+B no campo de renomear: o documento continuou com alteração não gravada (gravar é do E02)');
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(150);

      // 5d. Desfazer (barra de acesso rápido) com o campo de renomear ABERTO: o nome original volta, o
      // campo fecha e o Refazer guarda o nome — mesmo depois de clicar fora (antes, o campo continuava
      // aberto e o blur gravava de novo, perdendo o Refazer)
      const undoBtn = page.locator('[data-command="edit.undo"]').first();
      if ((await undoBtn.count()) > 0) {
        await scrollPaneTop(page);
        const order5 = await paneOrder(page);
        const ra = order5[4] as string;
        const rb = order5[5] as string;
        const raName = (await nameOf(ra))?.name;
        await page.click(`[data-testid="selection-pane"] li[data-object="${rb}"] button[aria-label^="Bloquear"]`);
        const lockedB = (await storeState(page)).past.at(-1);
        await page.dblclick(`[data-testid="selection-pane"] li[data-object="${ra}"] span`);
        await page.keyboard.press('Control+a');
        await page.keyboard.type('Digitado');
        await undoBtn.click();
        await page.waitForTimeout(250);
        const u1 = await storeState(page);
        const afterUndo = {
          name: (await nameOf(ra))?.name,
          past: u1.past.slice(-2),
          future: u1.future,
          fieldOpen: (await page.locator('input[aria-label="Nome do objeto"]').count()) > 0,
        };
        await page.click('[data-testid="slide-canvas"]', { position: { x: 5, y: 5 } });
        await page.waitForTimeout(250);
        const u2 = await storeState(page);
        const afterClickOut = { name: (await nameOf(ra))?.name, future: u2.future };
        summary['undoWhileRenaming'] = { lockedB, afterUndo, afterClickOut };
        if (
          afterUndo.name !== raName ||
          afterUndo.fieldOpen ||
          afterUndo.future.at(-1) !== 'Renomear objeto' ||
          afterUndo.past.at(-1) !== lockedB ||
          afterClickOut.name !== raName ||
          afterClickOut.future.at(-1) !== 'Renomear objeto'
        )
          problems.push(`Desfazer com o campo de renomear aberto: ${JSON.stringify({ afterUndo, afterClickOut })}`);
        await page.keyboard.press('Control+z'); // desfaz o cadeado
        await page.waitForTimeout(150);
      } else summary['undoWhileRenaming'] = { skipped: 'botão Desfazer da barra de acesso rápido não encontrado' };

      const { own, foreign: f } = classify(seen);
      problems.push(...own);
      foreign.push(...f);
      await page.close();
    }
  }
  // ---- 7. revisão de 14/10 (W5)
  await reviewW5();
  if (runs.length) {
    const allWarm = runs.flatMap((r) => r.warm);
    summary['openPane'] = {
      rows: rowsCount,
      runs,
      medianOfRunMedians: round(median(runs.map((r) => median([r.cold, ...r.warm])))),
      medianOfRunP95: round(median(runs.map((r) => pct([r.cold, ...r.warm], 95)))),
      warmP95: round(pct(allWarm, 95)),
      coldMedian: round(median(runs.map((r) => r.cold))),
      fullMedian: round(median(runs.flatMap((r) => r.full))),
    };
    summary['switchToSlide'] = {
      note: 'painel aberto; PageDown do slide anterior → lista do slide de 173 objetos pintada',
      runs: switches,
      medianOfRunMedians: round(median(switches.filter((s) => s.length).map((s) => median(s)))),
      medianOfRunP95: round(median(switches.filter((s) => s.length).map((s) => pct(s, 95)))),
    };
    if (emptyPane) {
      const e = median(fixed.empty);
      const sp = median(fixed.selection);
      summary['fixedCost'] = {
        note: `abrir pelo store (setView) na mesma página, alternados: painel planejado vazio (${emptyPane}) × Seleção (linhas que cabem pintadas)`,
        emptyMedian: e,
        selectionMedian: sp,
        selectionOverEmpty: round(sp - e),
        empty: fixed.empty,
        selection: fixed.selection,
      };
    }
    summary['machineLoadPct'] = loads;
    summary['freeRamGb'] = freeRam;
    const p95 = (summary['openPane'] as { medianOfRunP95: number }).medianOfRunP95;
    const load = median(loads);
    const ram = median(freeRam);
    const busy = load >= BUSY_PCT || ram < BUSY_FREE_GB;
    const cond = `carga mediana ${load} %, RAM livre ${ram} GB`;
    summary['openVerdict'] =
      p95 < META_MS
        ? `meta cumprida: p95 ${p95} ms < ${META_MS} ms (${cond})`
        : busy && p95 < GATE_MS
          ? `INCONCLUSIVO: p95 ${p95} ms com a máquina ocupada (${cond}; meta < ${META_MS} ms vale ociosa; limite folgado ${GATE_MS} ms)`
          : `meta NÃO cumprida: p95 ${p95} ms (${cond})`;
    if (hasLocal && p95 >= META_MS && !(busy && p95 < GATE_MS))
      problems.push(`abrir o painel (p95, mediana de ${RUNS}) = ${p95} ms (meta < ${META_MS} ms; ${cond})`);
  }
} finally {
  await browser.close();
  await editor.close();
  copy?.cleanup();
}
summary['problems'] = problems;
summary['foreignProblems'] = [...new Set(foreign)];
writeFileSync(join(outDir, 'E07.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE07 FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE07 OK. Prints em ${outDir}`);
