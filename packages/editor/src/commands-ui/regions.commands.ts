/**
 * **F6 / Shift+F6** — o foco do teclado passa para a PRÓXIMA / ANTERIOR região da janela, como no PowerPoint:
 * miniaturas → slide (palco) → área de baixo (Anotações/Fala) → painel de tarefas (se aberto) → barra de status →
 * faixa de opções → miniaturas… A tecla já era SEGURADA (não chega ao navegador — `RESERVED_BROWSER_KEYS`), mas não
 * fazia nada: quem usa só o teclado não tinha como sair do palco para as miniaturas sem passar por toda a faixa com
 * Tab (achado da revisão de acessibilidade do E14).
 *
 * Vale também com o foco num campo de texto (Anotações, aba Fala) — é `global` —, menos com uma janela modal ou a
 * prévia abertas. Com texto em edição no palco, a edição termina antes (o digitado já foi para o documento).
 */
import type { EditorEnv } from '../app/env.tsx';
import { activeTextSession } from '../text/active.ts';
import { st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

interface Region {
  id: 'thumbnails' | 'canvas' | 'bottom' | 'task' | 'status' | 'ribbon';
  root(doc: Document): Element | null;
  /** O elemento que recebe o foco ao entrar na região. */
  target(root: Element): HTMLElement | null;
}

/** Na tela? (as regiões escondidas saem da árvore; aqui só o que está oculto por atributo ou `display: none`) */
const visibleEl = (el: Element | null): el is HTMLElement => {
  if (!el || el.closest('[hidden], [aria-hidden="true"]')) return false;
  const view = el.ownerDocument.defaultView;
  return !view || view.getComputedStyle(el).display !== 'none';
};

function first(root: Element, selector = FOCUSABLE): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>(selector)) if (visibleEl(el)) return el;
  return null;
}

/** As regiões, na ordem do F6. */
export const REGIONS: readonly Region[] = [
  {
    id: 'thumbnails',
    root: (d) => d.querySelector('[data-testid="thumbnails"]'),
    target: (r) => r as HTMLElement,
  },
  {
    id: 'canvas',
    root: (d) => d.querySelector('[data-testid="slide-canvas"]'),
    target: (r) => r as HTMLElement,
  },
  {
    id: 'bottom',
    root: (d) =>
      d.querySelector('[role="tablist"][aria-label="Área abaixo do slide"]')?.parentElement ??
      d.querySelector('textarea[aria-label="Anotações"]')?.parentElement ??
      null,
    target: (r) => first(r, 'textarea:not([disabled]), input:not([disabled]), [contenteditable="true"]') ?? first(r),
  },
  {
    id: 'task',
    root: (d) => d.querySelector('[data-testid^="task-pane-"]'),
    target: (r) => first(r),
  },
  {
    id: 'status',
    root: (d) => d.querySelector('[data-testid="status-bar"]'),
    target: (r) => first(r),
  },
  {
    id: 'ribbon',
    root: (d) => d.querySelector('[data-testid="ribbon"]'),
    target: (r) => r.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? first(r),
  },
];

/** A região que contém o foco (`null` = nenhuma: corpo da página, título…). */
export function regionOfFocus(doc: Document = document): Region['id'] | null {
  const active = doc.activeElement;
  if (!active || active === doc.body) return null;
  for (const r of REGIONS) if (r.root(doc)?.contains(active)) return r.id;
  return null;
}

/**
 * Move o foco para a região seguinte (`dir` 1) ou anterior (−1) que existe na tela. Devolve a região que recebeu o
 * foco (`null` = nenhuma). Sem foco em região nenhuma, F6 vai para o palco (o PowerPoint começa pelo slide).
 */
export function cycleRegion(dir: 1 | -1, doc: Document = document): Region['id'] | null {
  const here = regionOfFocus(doc);
  const start = here ? REGIONS.findIndex((r) => r.id === here) : REGIONS.findIndex((r) => r.id === 'canvas') - dir;
  for (let k = 1; k <= REGIONS.length; k++) {
    const r = REGIONS[(start + dir * k + REGIONS.length * 2) % REGIONS.length] as Region;
    const root = r.root(doc);
    if (!root || !visibleEl(root)) continue;
    const el = r.target(root);
    if (!el) continue;
    el.focus({ preventScroll: true });
    if (doc.activeElement === el || root.contains(doc.activeElement)) return r.id;
  }
  return null;
}

const canCycle = (env: EditorEnv): boolean => {
  const v = st(env).view;
  return v.modals.length === 0 && v.preview === null;
};

function run(env: EditorEnv, dir: 1 | -1): void {
  // texto em edição no palco: termina a edição (descarrega o digitado) antes de sair do palco
  if (st(env).view.editingText) activeTextSession(env.store)?.close();
  const to = cycleRegion(dir);
  if (to === 'thumbnails') st(env).setView({ focus: 'slides' });
  else if (to === 'canvas') st(env).setView({ focus: 'canvas' });
}

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'view.nextRegion',
    label: 'Próxima região',
    tip: 'Leva o foco do teclado à próxima região da janela: miniaturas, slide, anotações, painel, barra de status, faixa (F6).',
    keys: ['F6'],
    global: true,
    enabled: canCycle,
    run: (env) => run(env, 1),
  },
  {
    id: 'view.prevRegion',
    label: 'Região anterior',
    tip: 'Leva o foco do teclado à região anterior da janela (Shift+F6).',
    keys: ['Shift+F6'],
    global: true,
    enabled: canCycle,
    run: (env) => run(env, -1),
  },
];
