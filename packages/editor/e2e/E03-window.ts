/**
 * Cenário do E03 (janela, faixa de opções, KeyTips, menus, Pesquisar, Opções, layout) no MICROSOFT
 * EDGE, sobre o BUILD DE PRODUÇÃO e uma CÓPIA do SUB no ep3 (`e2e/support.ts`; sem `local/`, a
 * fixture):
 *
 * 1. **faixa** a 1280 × 650 e 1366 × 768 em TODAS as abas (inclusive Desenvolvedor e as
 *    contextuais Formato da Forma/Imagem/Reprodução): nenhuma rola; na Página Inicial só Edição e
 *    Organizar podem recolher; a etapa de cada grupo (0 desenhado, 1 pequenos, 2 só ícone, 3
 *    recolhido); prints `ribbon-<largura>-<aba>.png`;
 * 2. **KeyTips só pelo teclado** (Alt → letras das abas; C → itens da Página Inicial; a letra de
 *    "Ocultar Slide" roda; "Z…" abre um grupo recolhido e a letra de um item dele roda; Esc volta um
 *    nível; Alt+C segurando o Alt; com uma FORMA selecionada no palco, Alt, C vai à faixa e a letra
 *    não entra na forma; cada letra DENTRO do grupo do seu alvo — a 1280, no grupo recolhido e a
 *    1600 com todos os controles reais à vista): prints `keytips-*.png`;
 * 3. **layout lembrado**: arrastar as divisórias (miniaturas, Anotações, painel de tarefas) →
 *    trocar de aba, recolher/expandir a faixa (Ctrl+F1), fechar/abrir o painel e RECARREGAR a
 *    página → os mesmos tamanhos (±1 px); faixa recolhida também lembrada;
 * 4. **renderizações da faixa** ao trocar de slide (20 × PageDown, 5 cliques em miniaturas): ≤ 1;
 * 5. **nada de texto interno** ("tarefa E0x", PLANO_F4, docs/EDITOR.md) nos MENUS de contexto
 *    (miniaturas, seção, palco, objeto, Painel de Seleção), nas DICAS de todos os botões e
 *    controles de todas as abas, nos grupos recolhidos, na lista da Pesquisar, em Arquivo › Opções,
 *    no Backstage, nos painéis ainda planejados, no JSON do Objeto e nas mensagens "em breve";
 * 5a. **custo de uma mudança do estado de visão** na Página Inicial a 1600 e a 1280 × faixa
 *    recolhida (as cópias de medida da faixa não redesenham: leem um estado congelado);
 * 5b. **botão da mensagem** (Pedido 1 do E01): ocultar pela faixa o slide de antes de um "Slide
 *    anterior" → aviso com "Fixar destino antigo" → clique converte (1 entrada) → Ctrl+Z devolve;
 *    print `message-action.png`;
 * 5c. **trocar de projeto** pela janela (duas cópias da fixture no OPFS, `__vnboboEditor.openDirectory`):
 *    as cópias de medida da faixa passam ao documento NOVO (sem segurar o anterior) e a URL `blob:`
 *    de uma imagem da pasta A para de responder depois de abrir a B (fonte anterior descartada);
 *    o JS do build também não leva o MODELO "tarefa ${…}";
 * 5d. **revisão de 14/10 (17h)**, a 1280 × 650: o grupo recolhido (Edição) abre, um COMANDO de dentro
 *    roda e o FECHA, clique fora fecha, alargar a janela fecha e estreitar não reabre; com a faixa
 *    RECOLHIDA (Ctrl+F1), clicar numa aba mostra a aba POR CIMA (o palco não se move; a faixa e a
 *    preferência continuam recolhidas), um comando de dentro roda e fecha, clique fora fecha, Alt, C
 *    também vem por cima; código Alt do Windows (Alt+0233/Alt+0199 pelo teclado NUMÉRICO, por CDP) nas
 *    Anotações não roda Salvar/Desfazer/Refazer nem consome os dígitos; pedidos do E05 (W5): Alt usado
 *    com o MOUSE (botão apertado nas miniaturas) não abre as KeyTips e a faixa não muda de altura quando
 *    a aba contextual aparece; prints `group-pc.png`, `peek-pc.png`;
 * 6. `--os-keys` (janelas VISÍVEIS; tira o foco do que estiver na tela por ~1 min): teclas do
 *    SISTEMA (`keybd_event`, mandadas SÓ quando a janela do teste está em primeiro plano — conferido
 *    antes de cada tecla) numa ABA comum e numa janela de APLICATIVO (`--app=`, como o lançador
 *    abre): quais de Ctrl+N/T/W chegam à página; F5/Ctrl+R/Ctrl+S/Alt+← seguradas; Alt solto abre
 *    as KeyTips sem o navegador tomar o foco; `display-mode: standalone` e a dica da barra; Ctrl+W
 *    com alteração não gravada → aviso de saída; e Ctrl+N/T numa aba em TELA CHEIA com Keyboard
 *    Lock (só registrado). (As teclas do Playwright vão por CDP e nunca passam pelos atalhos do
 *    navegador — por isso as do sistema.)
 * 7. **"celular"** (Android emulado: 800 × 360, toque, `isMobile`): a página não rola, as abas cabem,
 *    nenhuma aba rola, TOQUE numa aba e num botão funcionam, o grupo recolhido e a faixa recolhida
 *    se comportam como no PC (5d) pelo toque; tamanho dos alvos de toque registrado (informativo —
 *    o editor é do PC, DECISOES #1/#6); prints `phone-800x360.png`, `group-celular.png`,
 *    `peek-celular.png`.
 *
 * Uso: `node packages/editor/e2e/E03-window.ts [--headed] [--os-keys] [--project fixture/minimal]`
 * Saída (prints e `E03.json`): `local/.cache/editor/E03/` (privado) ou a pasta temporária.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import {
  copyLocalProject,
  INTERNAL_TEXT,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const project = arg('project') ?? (hasLocal ? 'local/subteste' : 'fixture/minimal');
const chapter = arg('chapter') ?? (project === 'local/subteste' ? 'ep3' : undefined);
const osKeys = args.includes('--os-keys');
const outDir = outDirFor('E03');

/** Grupos da Página Inicial que NÃO podem recolher a 1280/1366 (só Edição e Organizar podem). */
const HOME_MAY_COLLAPSE = new Set(['editing', 'arrange']);

interface Obj {
  id: string;
  kind: string;
  media?: { type: string };
}
interface HookState {
  doc: {
    project: { chapters: { id: string; sections: { slides: string[] }[] }[] };
    slides: Record<string, { objects: Obj[]; hidden?: boolean }>;
  } | null;
  selection: { slide: string | null; slides: string[]; objects: string[] };
  view: {
    ribbonTab: string;
    ribbonCollapsed: boolean;
    keyTips: boolean;
    taskPane: string | null;
    zoom: number | 'fit';
    ext: Record<string, unknown>;
    keyboardProfile: string;
  };
  messages: { text: string }[];
  history: { past: unknown[] };
  undoLabel(): string | null;
  select(sel: Partial<{ slide: string; slides: string[]; objects: string[] }>): void;
  setView(v: Record<string, unknown>): void;
  setViewExt(key: string, value: unknown): void;
  isDirty(): boolean;
}
type Hooked = Window & {
  __vnboboEditor: { store: { getState(): HookState }; ribbonRenders: { count: number } };
};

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

const summary: Record<string, unknown> = { project, chapter };
const problems: string[] = [];
const fail = (msg: string): void => void problems.push(msg);
/** Caixa de cada menu de contexto aberto (px da janela) — tem de caber na janela. */
const menuFits: Record<string, unknown> = {};

const state = (page: Page): Promise<HookState> =>
  page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    // só o que serializa (sem os slides inteiros)
    return {
      doc: null,
      selection: s.selection,
      view: s.view,
      messages: s.messages,
    } as unknown as HookState;
  });

/** Procura texto interno no que está NA TELA agora (texto + dicas/rótulos). */
async function scanScreen(page: Page, where: string): Promise<number> {
  const found = await page.evaluate((source) => {
    const re = new RegExp(source);
    const out: string[] = [];
    if (re.test(document.body.innerText)) out.push('texto');
    for (const el of document.querySelectorAll<HTMLElement>(
      '[title], [aria-label], [aria-description], [placeholder]',
    )) {
      for (const a of ['title', 'aria-label', 'aria-description', 'placeholder']) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) out.push(`${a}: ${v}`);
      }
    }
    return out;
  }, INTERNAL_TEXT.source);
  for (const f of found) fail(`texto interno (${where}): ${f}`);
  return found.length;
}

const tabSel = (id: string): string => `[data-testid="ribbon"] [data-keytip-id="tab:${id}"]`;

async function clickTab(page: Page, id: string): Promise<boolean> {
  const tab = page.locator(tabSel(id));
  if (!(await tab.count())) return false;
  await tab.click();
  await page.waitForTimeout(150);
  return true;
}

/** Seleciona (pelo store) um objeto de topo de um tipo, para a aba contextual aparecer. */
async function selectKind(page: Page, kind: 'shape' | 'image' | 'audio'): Promise<string | null> {
  return page.evaluate((k) => {
    const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const doc = st.doc;
    if (!doc) return null;
    const ok = (o: Obj): boolean => (k === 'audio' ? o.kind === 'media' && o.media?.type === 'audio' : o.kind === k);
    const cur = st.selection.slide;
    const order = [cur, ...Object.keys(doc.slides)].filter((x): x is string => !!x);
    for (const sid of order) {
      const o = doc.slides[sid]?.objects.find(ok);
      if (o) {
        st.select({ slide: sid, slides: [sid], objects: [o.id] });
        return o.id;
      }
    }
    return null;
  }, kind);
}

interface TabMeasure {
  scroll: number;
  client: number;
  collapsed: string[];
  stages: Record<string, string>;
}

async function measureTab(page: Page): Promise<TabMeasure> {
  return page.evaluate(() => {
    const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement | null;
    if (!body) return { scroll: 0, client: 0, collapsed: [], stages: {} };
    const groups = [...body.querySelectorAll<HTMLElement>(':scope > [data-group]')];
    return {
      scroll: body.scrollWidth,
      client: body.clientWidth,
      collapsed: groups.filter((g) => g.dataset['collapsed'] === 'true').map((g) => g.dataset['group'] ?? '?'),
      stages: Object.fromEntries(
        groups.map((g) => [
          g.dataset['group'] ?? '?',
          g.dataset['collapsed'] === 'true' ? '3' : (g.dataset['stage'] ?? '?'),
        ]),
      ),
    };
  });
}

/** Todas as abas (com Desenvolvedor e as contextuais) a uma largura. */
async function ribbonAt(page: Page, width: number, height: number): Promise<Record<string, TabMeasure>> {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(300);
  const out: Record<string, TabMeasure> = {};
  const plain = [
    'home',
    'insert',
    'draw',
    'design',
    'transitions',
    'animations',
    'slideshow',
    'game',
    'view',
    'developer',
  ];
  for (const id of plain) {
    if (!(await clickTab(page, id))) {
      fail(`aba ${id} não apareceu`);
      continue;
    }
    await page.waitForTimeout(200);
    out[id] = await measureTab(page);
    if (id === 'home')
      await page.locator('[data-testid="ribbon"]').screenshot({ path: join(outDir, `ribbon-${width}-home.png`) });
  }
  const contextual: [string, 'shape' | 'image' | 'audio'][] = [
    ['shapeFormat', 'shape'],
    ['pictureFormat', 'image'],
    ['playback', 'audio'],
  ];
  for (const [id, kind] of contextual) {
    const obj = await selectKind(page, kind);
    if (!obj) {
      out[id] = { scroll: 0, client: 0, collapsed: ['(sem objeto para mostrar a aba)'], stages: {} };
      continue;
    }
    await page.waitForTimeout(300);
    if (!(await clickTab(page, id))) {
      fail(`aba contextual ${id} não apareceu com ${obj} selecionado`);
      continue;
    }
    await page.waitForTimeout(200);
    out[id] = await measureTab(page);
  }
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [] }));
  await clickTab(page, 'home');
  return out;
}

async function badges(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('[data-testid="keytips"] [data-keytip-for]')].map((b) => [
        b.dataset['keytipFor'] ?? '?',
        b.textContent ?? '',
      ]),
    ),
  );
}

/**
 * Onde as letras ficaram: cada uma DENTRO da janela e, as dos itens, dentro do retângulo do GRUPO do
 * seu alvo (a vaga `display: contents` de um controle real não tem caixa — a letra ia para 0,0).
 */
async function badgePlacement(page: Page): Promise<{ count: number; outside: string[] }> {
  return page.evaluate(() => {
    const outside: string[] = [];
    const list = [...document.querySelectorAll<HTMLElement>('[data-testid="keytips"] [data-keytip-for]')];
    for (const b of list) {
      const id = b.dataset['keytipFor'] ?? '?';
      const r = b.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) {
        outside.push(`${id} fora da janela (${Math.round(r.left)}, ${Math.round(r.top)})`);
        continue;
      }
      // o alvo na faixa VISÍVEL (as cópias de medida têm os mesmos alvos)
      const target = [...document.querySelectorAll<HTMLElement>(`[data-keytip-id="${id}"]`)].find(
        (el) => el.closest('[data-keytip-scope]')?.getAttribute('data-keytip-scope') !== 'measure',
      );
      const group = target?.closest<HTMLElement>('[data-group]');
      if (!group) continue; // abas, Arquivo, Acesso Rápido, Pesquisar: dentro da janela basta
      const g = group.getBoundingClientRect();
      if (cx < g.left || cx > g.right || cy < g.top || cy > g.bottom + 8)
        outside.push(
          `${id} fora do grupo ${group.dataset['group'] ?? '?'} (letra ${Math.round(cx)}, ${Math.round(cy)}; ` +
            `grupo ${Math.round(g.left)}–${Math.round(g.right)} × ${Math.round(g.top)}–${Math.round(g.bottom)})`,
        );
    }
    return { count: list.length, outside };
  });
}

async function checkPlacement(page: Page, where: string): Promise<{ count: number; outside: string[] }> {
  const p = await badgePlacement(page);
  for (const o of p.outside) fail(`KeyTip mal posicionada (${where}): ${o}`);
  return p;
}

async function typeTip(page: Page, tip: string): Promise<void> {
  for (const ch of tip) await page.keyboard.press(ch.toLowerCase());
  await page.waitForTimeout(150);
}

interface PanelSizes {
  thumbnails: number;
  notes: number;
  task: number | null;
}

async function panelSizes(page: Page): Promise<PanelSizes> {
  return page.evaluate(() => {
    const w = (id: string): number | null => {
      const el = document.getElementById(id);
      return el ? Math.round(el.getBoundingClientRect().width) : null;
    };
    const h = (id: string): number | null => {
      const el = document.getElementById(id);
      return el ? Math.round(el.getBoundingClientRect().height) : null;
    };
    return { thumbnails: w('panel-thumbnails') ?? -1, notes: h('panel-notes') ?? -1, task: w('panel-task') };
  });
}

/**
 * Um cabeçalho de seção VISÍVEL na faixa de miniaturas (a lista é virtualizada): vai ao 1º slide
 * (Home) e rola até um cabeçalho montado; "visível" = o ponto do clique cai nele.
 */
async function visibleSection(page: Page): Promise<{ x: number; y: number; width: number; height: number } | null> {
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  await page.keyboard.press('Home');
  await page.waitForTimeout(500);
  for (let attempt = 0; attempt < 3; attempt++) {
    const box = await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [data-menu="section"]')) {
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + 20, r.top + r.height / 2);
        if (hit && el.contains(hit)) return { x: r.left, y: r.top, width: r.width, height: r.height };
      }
      return null;
    });
    if (box) return box;
    await page.waitForTimeout(400);
  }
  return null;
}

async function dragSeparator(page: Page, id: string, dx: number, dy: number): Promise<void> {
  const box = await page.locator(`#${id}`).boundingBox();
  if (!box) {
    fail(`divisória ${id} não encontrada`);
    return;
  }
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}

const sameSizes = (a: PanelSizes, b: PanelSizes): boolean =>
  Math.abs(a.thumbnails - b.thumbnails) <= 1 &&
  Math.abs(a.notes - b.notes) <= 1 &&
  (a.task === null || b.task === null || Math.abs(a.task - b.task) <= 1);

async function setSelectionPane(page: Page, open: boolean): Promise<void> {
  const cur = (await state(page)).view.taskPane === 'selection';
  if (cur !== open) await page.keyboard.press('Alt+F10');
  await page.waitForTimeout(300);
}

/** Abre o menu de contexto num ponto; devolve os itens (texto) e fecha. */
async function contextMenuAt(
  page: Page,
  x: number,
  y: number,
  name: string,
  opts: { optional?: boolean } = {},
): Promise<string[] | null> {
  await page.mouse.click(x, y, { button: 'right' });
  const menu = page.locator('[data-context-menu]');
  try {
    await menu.first().waitFor({ timeout: 3000 });
  } catch {
    if (!opts.optional) fail(`menu de contexto (${name}) não abriu`);
    return null;
  }
  const items = await page.locator('[data-context-menu] [role="menuitem"]').allInnerTexts();
  // o menu CABE na janela (vira/desliza como no Office; janela baixa = rola)
  await page.waitForTimeout(200);
  const fit = await page.evaluate(() => {
    const el = document.querySelector('[data-context-menu]');
    const r = el?.getBoundingClientRect();
    return r
      ? {
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          left: Math.round(r.left),
          right: Math.round(r.right),
          h: innerHeight,
          w: innerWidth,
        }
      : null;
  });
  menuFits[name] = fit ? { ...fit, at: { x: Math.round(x), y: Math.round(y) } } : null;
  if (fit && (fit.top < 0 || fit.left < 0 || fit.bottom > fit.h + 0.5 || fit.right > fit.w + 0.5))
    fail(`menu de contexto (${name}) fora da janela: ${JSON.stringify(fit)}`);
  await page.screenshot({ path: join(outDir, `menu-${name}.png`) });
  await scanScreen(page, `menu ${name}`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  return items.map((t) => t.replace(/\s+/g, ' ').trim());
}

// --------------------------------------------------------------------------------------------

interface ShapeProbe {
  obj: string | null;
  past: number;
  dirty: boolean;
  editing: string | null;
  keyTips: string | null;
  tab: string;
  title: string;
}

/**
 * KeyTips com uma FORMA selecionada no palco (o estado mais comum da edição): clique REAL na forma
 * (sem forma clicável, seleção pelo store + foco no palco) → Alt, C chega às letras da Página
 * Inicial; a letra NÃO entra na forma ("começar a digitar substitui o texto", E09); Esc, Esc fecha
 * sem nada no documento (texto, história, "alterado" e título iguais). Print `keytips-shape.png`.
 */
async function keyTipsOverShape(page: Page): Promise<Record<string, unknown>> {
  const id = await selectKind(page, 'shape');
  if (!id) return { skipped: 'nenhuma forma no projeto' };
  await page.waitForTimeout(500);
  const center = await page.evaluate((oid) => {
    const el = document.querySelector(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${CSS.escape(oid)}"]`);
    const r = el?.getBoundingClientRect();
    return r && r.width > 6 && r.height > 6 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }, id);
  if (center) {
    await page.mouse.click(center.x, center.y);
    await page.waitForTimeout(300);
  }
  // a forma selecionada agora (o clique escolhe o que está por cima do ponto — pode ser outra)
  const find = (oid: string | null): Promise<string | null> =>
    page.evaluate((o) => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      const sel = o ?? (s.selection.objects.length === 1 ? (s.selection.objects[0] ?? null) : null);
      const slide = s.doc?.slides[s.selection.slide ?? ''];
      type Node = Obj & { children?: Node[] };
      const walk = (xs: readonly Node[] | undefined): Node | null => {
        for (const x of xs ?? []) {
          if (x.id === sel) return x;
          const c = walk(x.children);
          if (c) return c;
        }
        return null;
      };
      const hit = sel ? walk(slide?.objects as Node[] | undefined) : null;
      return hit?.kind === 'shape' ? hit.id : null;
    }, oid);
  let shape = center ? await find(null) : null;
  const how = shape ? 'clique' : 'store';
  if (!shape) {
    await page.evaluate((oid) => {
      const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
      st.select({ objects: [oid] });
      st.setView({ focus: 'canvas' });
      document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')?.focus({ preventScroll: true });
    }, id);
    shape = await find(id);
  }
  if (!shape) {
    fail(`KeyTips sobre a forma: a forma ${id} não ficou selecionada`);
    return { id, how };
  }
  const probe = (oid: string): Promise<ShapeProbe> =>
    page.evaluate((o) => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      const v = s.view as HookState['view'] & { editingText: string | null };
      type Node = Obj & { children?: Node[] };
      const walk = (xs: readonly Node[] | undefined): Node | null => {
        for (const x of xs ?? []) {
          if (x.id === o) return x;
          const c = walk(x.children);
          if (c) return c;
        }
        return null;
      };
      const obj = walk(s.doc?.slides[s.selection.slide ?? '']?.objects as Node[] | undefined);
      return {
        obj: obj ? JSON.stringify(obj) : null,
        past: s.history.past.length,
        dirty: s.isDirty(),
        editing: v.editingText,
        keyTips: v.keyTips ? ((v.ext['keyTips'] as { level?: string } | undefined)?.level ?? 'root') : null,
        tab: v.ribbonTab,
        title: document.title,
      };
    }, oid);
  const before = await probe(shape);
  await page.keyboard.press('Alt');
  await page.waitForTimeout(200);
  await page.keyboard.press('c');
  await page.waitForTimeout(300);
  const afterC = await probe(shape);
  await page.screenshot({ path: join(outDir, 'keytips-shape.png') });
  const placement = await checkPlacement(page, 'Página Inicial com forma selecionada');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const after = await probe(shape);
  if (afterC.keyTips !== 'tab' || afterC.tab !== 'home')
    fail(`forma selecionada: Alt, C não chegou às letras da Página Inicial (${JSON.stringify(afterC)})`);
  if (afterC.editing || after.editing) fail(`forma selecionada: Alt, C começou a editar o texto de ${shape}`);
  if (after.obj !== before.obj) fail(`forma selecionada: Alt, C, Esc mudou a forma ${shape}`);
  if (after.past !== before.past || after.dirty !== before.dirty || after.title !== before.title)
    fail(`forma selecionada: Alt, C, Esc mexeu no documento (${JSON.stringify({ before, after })})`);
  if (after.keyTips) fail('forma selecionada: Esc, Esc não fechou as letras');
  return {
    id: shape,
    how,
    afterC: { keyTips: afterC.keyTips, tab: afterC.tab, editing: afterC.editing },
    unchanged: after.obj === before.obj && after.past === before.past && after.dirty === before.dirty,
    badges: placement.count,
  };
}

/**
 * A janela troca de projeto (Abrir pasta… pelo gancho `__vnboboEditor.openDirectory`, duas cópias da
 * fixture no OPFS): (1) as cópias de MEDIDA da faixa passam a ler o projeto NOVO inteiro (lido pela
 * fibra do React — o provedor do ambiente dentro de `[data-keytip-scope="measure"]`), não seguram o
 * anterior; (2) a fonte ANTERIOR é descartada: a URL `blob:` de uma imagem da pasta A para de
 * responder depois de abrir a pasta B.
 */
async function projectSwitchCheck(page: Page): Promise<Record<string, unknown>> {
  type W = Window & {
    __vnboboEditor: Hooked['__vnboboEditor'] & {
      openDirectory?: (h: FileSystemDirectoryHandle) => Promise<boolean>;
      opened: unknown;
    };
  };
  const out: Record<string, unknown> = {};
  const stamp = Date.now();
  const names = [`e03-a-${stamp}`, `e03-b-${stamp}`];
  out['copied'] = await page.evaluate(async (ns) => {
    const list = (await (await fetch('/__vnbobo/fixture/minimal/fs/?list=1')).json()) as string[];
    const root = await navigator.storage.getDirectory();
    for (const n of ns) {
      const dir = await root.getDirectoryHandle(n, { create: true });
      for (const path of list) {
        const data = new Uint8Array(await (await fetch(`/__vnbobo/fixture/minimal/fs/${path}`)).arrayBuffer());
        const parts = path.split('/');
        let d = dir;
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const w = await (await d.getFileHandle(parts.at(-1) as string, { create: true })).createWritable();
        await w.write(data);
        await w.close();
      }
    }
    return list.length;
  }, names);
  /** O que as cópias de medida e o store veem agora. */
  const frozen = (): Promise<Record<string, unknown>> =>
    page.evaluate(() => {
      const live = (window as unknown as W).__vnboboEditor.store.getState();
      const m = document.querySelector('[data-keytip-scope="measure"]') as (Element & Record<string, unknown>) | null;
      const key = m ? Object.keys(m).find((k) => k.startsWith('__reactFiber$')) : undefined;
      const propsKey = m ? Object.keys(m).find((k) => k.startsWith('__reactProps$')) : undefined;
      type Fiber = {
        child: Fiber | null;
        sibling: Fiber | null;
        alternate: Fiber | null;
        memoizedProps?: Record<string, unknown> | null;
      };
      // a fibra guardada no nó é a da CRIAÇÃO — pode ser a alternativa velha (buffer duplo do React):
      // a atual é a que tem as props do último commit (`__reactProps$`)
      let div = key ? (m![key] as Fiber) : null;
      if (div && propsKey && div.memoizedProps !== m![propsKey] && div.alternate?.memoizedProps === m![propsKey])
        div = div.alternate;
      let env: { store?: { getState(): HookState } } | null = null;
      const queue: Fiber[] = div ? [div] : [];
      for (let n = 0; queue.length && n < 50 && !env; n++) {
        const f = queue.shift()!;
        const p = f.memoizedProps ?? {};
        const cand = (p['env'] ?? p['value']) as { store?: { getState(): HookState } } | undefined;
        if (cand?.store?.getState) env = cand;
        for (let c = f.child; c; c = c.sibling) queue.push(c);
      }
      const doc = (d: HookState['doc']): { title: string; slides: number } | null =>
        d
          ? {
              title: (d.project as unknown as { title: string }).title,
              slides: Object.keys(d.slides).length,
            }
          : null;
      const fz = env?.store?.getState().doc ?? null;
      return { live: doc(live.doc), frozen: doc(fz), same: fz === live.doc, found: !!env };
    });
  out['before'] = await frozen();
  const openFolder = async (n: string): Promise<void> => {
    await page.evaluate(() => void ((window as unknown as W).__vnboboEditor.opened = null));
    await page.evaluate(async (name) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(name);
      void (window as unknown as W).__vnboboEditor.openDirectory!(dir);
    }, n);
    // "Salvar alterações?" (alteração do roteiro): Não Salvar
    const discard = page.locator('[data-testid="switch-discard"]');
    try {
      await discard.waitFor({ timeout: 2500 });
      await discard.click();
    } catch {
      // nada a perguntar
    }
    const r = await waitOpened(page);
    if (!r.ok) fail(`abrir a pasta ${n}: ${JSON.stringify(r.errors)}`);
    await page.waitForTimeout(800);
  };
  if (!(await page.evaluate(() => typeof (window as unknown as W).__vnboboEditor.openDirectory === 'function'))) {
    fail('troca de projeto: gancho openDirectory ausente');
    return out;
  }
  await openFolder(names[0] as string);
  const afterA = await frozen();
  out['afterA'] = afterA;
  if (!afterA['found']) fail('troca de projeto: não achei o ambiente das cópias de medida');
  else if (!afterA['same'])
    fail(`troca de projeto: as cópias de medida seguram outro documento ${JSON.stringify(afterA)}`);
  // uma URL blob: da pasta A (miniatura reduzida ou a imagem no palco)
  await page
    .waitForFunction(() => !!document.querySelector('[src^="blob:"], [href^="blob:"]'), null, { timeout: 15_000 })
    .catch(() => undefined);
  const blob = await page.evaluate(() => {
    const el = document.querySelector('[src^="blob:"], [href^="blob:"]');
    return el?.getAttribute('src') ?? el?.getAttribute('href') ?? null;
  });
  out['blobA'] = blob ? 'sim' : 'não';
  const alive = (u: string): Promise<boolean> =>
    page.evaluate(async (x) => {
      try {
        return (await fetch(x)).ok;
      } catch {
        return false;
      }
    }, u);
  if (!blob) fail('troca de projeto: nenhuma URL blob: da pasta A na tela');
  else out['blobAliveBefore'] = await alive(blob);
  await openFolder(names[1] as string);
  const afterB = await frozen();
  out['afterB'] = afterB;
  if (!afterB['same']) fail(`troca de projeto: as cópias de medida seguram outro documento ${JSON.stringify(afterB)}`);
  if (blob) {
    const still = await alive(blob);
    out['blobAliveAfter'] = still;
    if (out['blobAliveBefore'] !== true) fail('troca de projeto: a URL blob: da pasta A não respondia nem antes');
    if (still) fail('troca de projeto: a URL blob: da pasta A continua viva depois de abrir a pasta B');
  }
  await page.evaluate(async (ns) => {
    const root = await navigator.storage.getDirectory();
    for (const n of ns) await root.removeEntry(n, { recursive: true }).catch(() => undefined);
  }, names);
  return out;
}

/**
 * Mensagem com AÇÃO no Edge: acha um slide com "Slide anterior" (`prev`) explícito cujo slide de
 * antes não está oculto (e há outro antes dele), oculta esse slide pelo BOTÃO da faixa, espera o
 * aviso com o botão, clica e confere: o aviso fecha, a história ganha "Fixar destino do link" e o
 * `prev` virou `goto` para o destino antigo; Ctrl+Z ×2 devolve tudo.
 */
async function messageActionCheck(page: Page): Promise<Record<string, unknown>> {
  const target = await page.evaluate(() => {
    const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const doc = st.doc;
    if (!doc) return null;
    const hasPrev = (v: unknown): boolean => JSON.stringify(v ?? null).includes('"do":"prev"');
    const visit = (objs: readonly Obj[]): boolean =>
      objs.some((o) => hasPrev((o as { on?: unknown }).on) || visit((o as { children?: Obj[] }).children ?? []));
    for (const ch of doc.project.chapters) {
      const order = ch.sections.flatMap((s) => s.slides);
      for (let i = 2; i < order.length; i++) {
        const y = order[i] as string;
        const slide = doc.slides[y] as { objects: Obj[]; onEnter?: unknown } | undefined;
        if (!slide || !(visit(slide.objects) || hasPrev(slide.onEnter))) continue;
        // o slide visível de antes (X) e outro visível antes dele (W)
        const before = order.slice(0, i).filter((id) => !doc.slides[id]?.hidden);
        const x = before.at(-1);
        if (x && before.length >= 2) return { y, x, w: before.at(-2) as string };
      }
    }
    return null;
  });
  if (!target) return { skipped: 'nenhum "Slide anterior" explícito no projeto' };
  await clickTab(page, 'home');
  await page.evaluate((x) => {
    (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: x, slides: [x], objects: [] });
  }, target.x);
  await page.waitForTimeout(300);
  const entries = (): Promise<number> =>
    page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().history.past.length);
  const entries0 = await entries();
  await page.click('[data-testid="ribbon"] [data-command="slide.toggleHidden"]');
  const out: Record<string, unknown> = { ...target };
  try {
    const btn = page.locator('[data-testid="message-action"]');
    await btn.waitFor({ timeout: 10_000 });
    out['label'] = await btn.innerText();
    out['text'] = (await state(page)).messages.at(-1)?.text;
    await page.screenshot({ path: join(outDir, 'message-action.png') });
    await scanScreen(page, 'mensagem com ação');
    await btn.click();
    await page.waitForTimeout(300);
    const after = await page.evaluate(
      ({ y, x }) => {
        const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
        const json = JSON.stringify(st.doc?.slides[y] ?? null);
        return {
          undoLabel: st.undoLabel(),
          // "Fixar destino antigo" = `goto` para o destino de ANTES (o slide agora oculto)
          gotoOld: json.includes(`"do":"goto","slide":"${x}"`),
          buttonGone: document.querySelector('[data-testid="message-action"]') === null,
        };
      },
      { y: target.y, x: target.x },
    );
    Object.assign(out, after);
    if (after.undoLabel !== 'Fixar destino do link') fail(`botão da mensagem: história "${after.undoLabel}"`);
    if (!after.gotoOld) fail('botão da mensagem: o "Slide anterior" não virou "ir para" o destino antigo');
    if (!after.buttonGone) fail('botão da mensagem: a mensagem não fechou');
  } catch (e) {
    fail(`ocultar o slide antes de um "Slide anterior" não mostrou o botão "Fixar destino antigo": ${String(e)}`);
  }
  // desfaz o que o teste empilhou (ocultar e, se houve, o "Fixar"): o slide X volta visível
  const added = (await entries()) - entries0;
  out['entries'] = added;
  for (let i = 0; i < added; i++) {
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
  }
  out['restored'] = await page.evaluate(
    (x) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[x]?.hidden !== true,
    target.x,
  );
  if (!out['restored']) fail('Ctrl+Z não devolveu o slide oculto pelo teste da mensagem');
  return out;
}

/**
 * Custo à página de UMA mudança do estado de visão (`setViewExt` de uma chave que ninguém lê): os
 * seletores + o que o React redesenha (o de produção desenha num microtask, antes do nosso `await`).
 * Mediana de 9 por rodada, 3 rodadas ALTERNANDO Página Inicial a 1600 × 900, a 1280 × 650 (a aba não
 * cabe: cópias de medida das etapas 1 e 2 montadas) e faixa recolhida (referência: nada da faixa).
 */
async function viewChangeCost(page: Page): Promise<Record<string, unknown>> {
  const conds = [
    ['home1600', 1600, 900, false],
    ['home1280', 1280, 650, false],
    ['collapsed', 1600, 900, true],
  ] as const;
  const runs: Record<string, number[]> = {};
  for (let round = 0; round < 3; round++) {
    for (const [name, width, height, collapsed] of conds) {
      await page.setViewportSize({ width, height });
      await page.evaluate(
        (c) =>
          (window as unknown as Hooked).__vnboboEditor.store
            .getState()
            .setView({ ribbonTab: 'home', ribbonCollapsed: c }),
        collapsed,
      );
      await page.waitForTimeout(500);
      const ms = await page.evaluate(async () => {
        const store = (window as unknown as Hooked).__vnboboEditor.store;
        const xs: number[] = [];
        for (let i = 0; i < 9; i++) {
          await new Promise((r) => setTimeout(r, 30));
          const t0 = performance.now();
          store.getState().setViewExt('e03.probe', i);
          await Promise.resolve();
          xs.push(performance.now() - t0);
        }
        return xs.sort((a, b) => a - b)[4] as number;
      });
      (runs[name] ??= []).push(Math.round(ms * 10) / 10);
    }
  }
  await page.evaluate(() => {
    const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
    st.setViewExt('e03.probe', undefined);
    st.setView({ ribbonCollapsed: false });
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  const med = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
  return {
    medianMs: Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, med(v)])),
    rounds: runs,
  };
}

// --------------------------------------------------------------------------------------------
// 5d/7. revisão de 14/10 (17h): grupo recolhido e faixa recolhida que FECHAM como no Office, código
// Alt do Windows; e o mesmo no "celular" (Android emulado, 800 × 360, toque)

type Pointer = 'mouse' | 'touch';

const slideTotal = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc;
    return doc ? doc.project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)).length : 0;
  });

const undoOnce = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const st = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as { undo(): boolean };
    st.undo();
  });

const canvasTop = async (page: Page): Promise<number> =>
  Math.round(((await page.locator('[data-testid="slide-canvas"]').boundingBox())?.y ?? -1) * 10) / 10;

/** A aba está POR CIMA (faixa recolhida, espiada ou KeyTips)? */
const peekVisible = (page: Page): Promise<boolean> =>
  page.evaluate(() => !!document.querySelector('[data-testid="ribbon"][data-overlay="true"] [role="toolbar"]'));

const groupOpen = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((g) => {
    const el = document.querySelector<HTMLElement>(`[data-keytip-scope="group:${g}"]`);
    return !!el && el.getBoundingClientRect().height > 0;
  }, id);

const viewExt = (page: Page, key: string): Promise<unknown> =>
  page.evaluate((k) => (window as unknown as Hooked).__vnboboEditor.store.getState().view.ext[k] ?? null, key);

const storedCollapsed = (page: Page): Promise<unknown> =>
  page.evaluate(() => {
    try {
      return (JSON.parse(localStorage.getItem('novelo.editor.prefs') ?? '{}') as { ribbonCollapsed?: boolean })
        .ribbonCollapsed;
    } catch {
      return null;
    }
  });

/** Clique (mouse) ou toque num seletor / num ponto. */
const press = (page: Page, how: Pointer, sel: string): Promise<void> =>
  how === 'touch' ? page.tap(sel) : page.click(sel);
const pressAt = (page: Page, how: Pointer, x: number, y: number): Promise<void> =>
  how === 'touch' ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);

/** Um ponto VAZIO da área do palco (canto de baixo à direita, fora do slide). */
async function stageCorner(page: Page): Promise<{ x: number; y: number } | null> {
  const box = await page.locator('[data-testid="slide-canvas"]').boundingBox();
  return box ? { x: box.x + box.width - 4, y: box.y + box.height - 4 } : null;
}

/**
 * Grupo RECOLHIDO (Edição): abre; um COMANDO de dentro (Painel de Seleção) roda e o grupo FECHA;
 * clique/toque fora fecha; com `resize`, alargar a janela (o grupo deixa de estar recolhido) fecha e
 * estreitar de novo NÃO reabre sozinho.
 */
async function collapsedGroupCheck(
  page: Page,
  how: Pointer,
  where: string,
  resize?: { wide: [number, number]; narrow: [number, number] },
): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  out['collapsed'] = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>('[data-testid="ribbon"] [role="toolbar"] > [data-collapsed="true"]'),
    ].map((g) => g.dataset['group'] ?? '?'),
  );
  if (!(out['collapsed'] as string[]).includes('editing')) {
    fail(`${where}: a Edição não está recolhida (${JSON.stringify(out['collapsed'])}) — o teste do grupo não roda`);
    return out;
  }
  const trigger = '[data-keytip-id="group:editing"]';
  await press(page, how, trigger);
  await page.waitForTimeout(400);
  out['opens'] = await groupOpen(page, 'editing');
  if (!out['opens']) fail(`${where}: o grupo recolhido Edição não abriu`);
  await page.screenshot({ path: join(outDir, `group-${where}.png`) });
  await press(page, how, '[data-keytip-scope="group:editing"] [data-command="view.selectionPane"]');
  await page.waitForTimeout(400);
  const afterCommand = {
    taskPane: (await state(page)).view.taskPane,
    open: await groupOpen(page, 'editing'),
    ext: await viewExt(page, 'ribbon.openGroup'),
  };
  out['afterCommand'] = afterCommand;
  if (afterCommand.taskPane !== 'selection') fail(`${where}: o Painel de Seleção do grupo recolhido não abriu`);
  if (afterCommand.open || afterCommand.ext !== null)
    fail(`${where}: o grupo recolhido ficou aberto depois do comando`);
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ taskPane: null }));
  await page.waitForTimeout(300);
  // fora (palco) fecha
  await press(page, how, trigger);
  await page.waitForTimeout(400);
  const corner = await stageCorner(page);
  if (corner) await pressAt(page, how, corner.x, corner.y);
  await page.waitForTimeout(400);
  out['outside'] = { open: await groupOpen(page, 'editing'), ext: await viewExt(page, 'ribbon.openGroup') };
  if ((out['outside'] as { open: boolean }).open) fail(`${where}: clique/toque fora não fechou o grupo recolhido`);
  if (resize) {
    await press(page, how, trigger);
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: resize.wide[0], height: resize.wide[1] });
    await page.waitForTimeout(700);
    const wide = await viewExt(page, 'ribbon.openGroup');
    await page.setViewportSize({ width: resize.narrow[0], height: resize.narrow[1] });
    await page.waitForTimeout(900);
    const back = { open: await groupOpen(page, 'editing'), ext: await viewExt(page, 'ribbon.openGroup') };
    out['resize'] = { wide, back };
    if (wide !== null) fail(`${where}: o grupo continuou "aberto" depois de a janela alargar`);
    if (back.open || back.ext !== null) fail(`${where}: o grupo recolhido reabriu sozinho ao estreitar a janela`);
    if (back.open) await page.keyboard.press('Escape');
  }
  return out;
}

/**
 * Faixa RECOLHIDA: clicar/tocar numa aba mostra a aba POR CIMA (o palco não se move), sem desrecolher
 * a faixa nem a preferência guardada; um comando de dentro roda e fecha; clique/toque fora fecha; no
 * PC as KeyTips (Alt, C) também mostram a aba por cima.
 */
async function peekCheck(page: Page, how: Pointer, where: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const setCollapsed = (v: boolean): Promise<void> =>
    page.evaluate(
      (c) => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ ribbonCollapsed: c }),
      v,
    );
  // PC: Ctrl+F1 (o caminho de verdade); tela de toque: pelo store (o duplo toque numa aba também serve)
  if (how === 'mouse') await page.keyboard.press('Control+F1');
  else await setCollapsed(true);
  await page.waitForTimeout(500);
  const top0 = await canvasTop(page);
  out['collapsed'] = { top: top0, stored: await storedCollapsed(page) };
  await press(page, how, tabSel('insert'));
  await page.waitForTimeout(500);
  const tabClick = {
    peek: await peekVisible(page),
    top: await canvasTop(page),
    collapsed: (await state(page)).view.ribbonCollapsed,
    stored: await storedCollapsed(page),
  };
  out['tabClick'] = tabClick;
  await page.screenshot({ path: join(outDir, `peek-${where}.png`) });
  if (!tabClick.peek) fail(`${where}: com a faixa recolhida, a aba clicada não apareceu por cima`);
  if (Math.abs(tabClick.top - top0) > 0.5)
    fail(`${where}: a aba por cima empurrou o palco (${top0} → ${tabClick.top})`);
  if (!tabClick.collapsed || tabClick.stored === false) fail(`${where}: clicar numa aba desrecolheu a faixa`);
  // um comando de dentro: roda e a aba some (a faixa continua recolhida)
  const n0 = await slideTotal(page);
  await press(page, how, '[data-testid="ribbon"] [role="toolbar"] > [data-group] [data-command="slide.new"]');
  await page.waitForTimeout(500);
  const n1 = await slideTotal(page);
  const command = {
    added: n1 - n0,
    peek: await peekVisible(page),
    collapsed: (await state(page)).view.ribbonCollapsed,
  };
  out['command'] = command;
  if (command.added !== 1) fail(`${where}: Novo Slide na aba por cima não rodou (${command.added})`);
  if (command.peek) fail(`${where}: a aba por cima não fechou depois do comando`);
  if (!command.collapsed) fail(`${where}: o comando na aba por cima desrecolheu a faixa`);
  if (command.added > 0) await undoOnce(page);
  // clique/toque fora (palco) fecha
  await press(page, how, tabSel('home'));
  await page.waitForTimeout(400);
  const opened = await peekVisible(page);
  const corner = await stageCorner(page);
  if (corner) await pressAt(page, how, corner.x, corner.y);
  await page.waitForTimeout(400);
  const outside = { opened, after: await peekVisible(page), collapsed: (await state(page)).view.ribbonCollapsed };
  out['outside'] = outside;
  if (!outside.opened || outside.after) fail(`${where}: clique/toque fora não fechou a aba por cima`);
  if (!outside.collapsed) fail(`${where}: clicar no palco desrecolheu a faixa`);
  if (how === 'mouse') {
    await page.keyboard.press('Alt');
    await page.keyboard.press('c');
    await page.waitForTimeout(400);
    const kt = { peek: await peekVisible(page), top: await canvasTop(page) };
    out['keyTips'] = kt;
    if (!kt.peek) fail(`${where}: KeyTips com a faixa recolhida não mostraram a aba por cima`);
    if (Math.abs(kt.top - top0) > 0.5)
      fail(`${where}: KeyTips com a faixa recolhida empurraram o palco (${top0} → ${kt.top})`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    await page.keyboard.press('Control+F1');
  } else await setCollapsed(false);
  await page.waitForTimeout(400);
  out['expandedAgain'] = !(await state(page)).view.ribbonCollapsed;
  return out;
}

/**
 * Código Alt do Windows (Alt + teclado NUMÉRICO: Alt+0233 = é, Alt+0199 = Ç) com o foco nas
 * Anotações, por CDP como o Windows manda (NumLock ligado: `key` dígito, `code` NumpadN): nenhuma letra
 * do Acesso Rápido roda (1 Salvar, 2 Desfazer, 3 Refazer) e nenhum dígito é consumido.
 */
async function altCodeCheck(page: Page): Promise<Record<string, unknown>> {
  await clickTab(page, 'home');
  // uma alteração (o Desfazer, "2" do Acesso Rápido, tem o que desfazer)
  await page.click('[data-testid="ribbon"] [role="toolbar"] > [data-group] [data-command="slide.toggleHidden"]');
  await page.waitForTimeout(300);
  // foco pelo teclado (`focus`): um aviso de link da barra de mensagens pode cobrir as Anotações
  await page.locator('textarea[aria-label="Anotações"]').focus();
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? null);
  if (focused !== 'Anotações') fail(`código Alt: o foco não ficou nas Anotações (${String(focused)})`);
  const hist = (): Promise<number[]> =>
    page.evaluate(() => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
        history: { past: unknown[]; future: unknown[] };
      };
      return [s.history.past.length, s.history.future.length];
    });
  const before = await hist();
  await page.evaluate(() => {
    const w = window as unknown as { __e03keys: string[] };
    w.__e03keys = [];
    window.addEventListener('keydown', (e) => w.__e03keys.push(`${e.code}|${e.defaultPrevented ? 1 : 0}`));
  });
  const cdp = await page.context().newCDPSession(page);
  const altCode = async (digits: string): Promise<void> => {
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Alt',
      code: 'AltLeft',
      windowsVirtualKeyCode: 18,
      modifiers: 1,
    });
    for (const d of digits) {
      const k = { key: d, code: `Numpad${d}`, windowsVirtualKeyCode: 96 + Number(d), modifiers: 1, location: 3 };
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k });
    }
    await cdp.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Alt',
      code: 'AltLeft',
      windowsVirtualKeyCode: 18,
      modifiers: 0,
    });
  };
  await altCode('0233');
  await altCode('0199');
  await page.waitForTimeout(500);
  await cdp.detach();
  const after = await hist();
  const keys = await page.evaluate(() => (window as unknown as { __e03keys: string[] }).__e03keys);
  const digits = keys.filter((k) => k.startsWith('Numpad'));
  const out = { before, after, keyTips: (await state(page)).view.keyTips, digits };
  if (after[0] !== before[0] || after[1] !== before[1])
    fail(
      `código Alt rodou um comando do Acesso Rápido (história ${JSON.stringify(before)} → ${JSON.stringify(after)})`,
    );
  if (out.keyTips) fail('código Alt abriu as KeyTips');
  if (digits.length !== 8 || digits.some((k) => k.endsWith('|1')))
    fail(`código Alt: dígitos consumidos (${JSON.stringify(digits)})`);
  // desfaz o Ocultar Slide (pelo store: o foco continua nas Anotações)
  await undoOnce(page);
  return out;
}

/**
 * Alt usado com o MOUSE (pedido do E05, W5): botão apertado nas miniaturas (fora do palco — o contorno
 * do E05 é só do palco), Alt apertado e solto no meio; e Alt apertado no gesto e solto depois do botão:
 * as KeyTips não abrem. Controle: Alt sozinho abre.
 */
async function altMouseCheck(page: Page): Promise<Record<string, unknown>> {
  const box = await page.locator('[data-testid="thumbnails"]').boundingBox();
  if (!box) return { skipped: 'sem miniaturas' };
  const x = box.x + box.width / 2;
  const y = box.y + 40;
  const open = async (): Promise<boolean> => (await state(page)).view.keyTips;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 2);
  await page.keyboard.down('Alt');
  await page.keyboard.up('Alt');
  await page.waitForTimeout(150);
  const midGesture = await open();
  await page.mouse.up();
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.waitForTimeout(150);
  const releasedAfter = await open();
  await page.keyboard.press('Alt');
  await page.waitForTimeout(150);
  const aloneOpens = await open();
  if (aloneOpens) await page.keyboard.press('Escape');
  const out = { midGesture, releasedAfter, aloneOpens };
  if (midGesture || releasedAfter) fail(`Alt usado com o mouse abriu as KeyTips (${JSON.stringify(out)})`);
  if (!aloneOpens) fail('Alt sozinho depois de um arrasto não abriu as KeyTips');
  return out;
}

/**
 * Altura da faixa com e sem aba CONTEXTUAL (pedido do E05, W5): selecionar uma forma/imagem faz a aba
 * colorida aparecer — a faixa e o palco não podem se mover (antes: 129 → 132 px).
 */
async function contextualHeightCheck(page: Page): Promise<Record<string, unknown>> {
  const ribbonH = async (): Promise<number> =>
    Math.round(((await page.locator('[data-testid="ribbon"]').boundingBox())?.height ?? -1) * 10) / 10;
  const before = { ribbon: await ribbonH(), stage: await canvasTop(page) };
  const out: Record<string, unknown> = { before };
  for (const kind of ['shape', 'image'] as const) {
    const obj = await selectKind(page, kind);
    if (!obj) continue;
    await page.waitForTimeout(400);
    const contextual = await page.locator('[data-testid="ribbon"] [data-contextual="true"]').count();
    const now = { ribbon: await ribbonH(), stage: await canvasTop(page), contextual };
    out[kind] = now;
    if (contextual === 0) fail(`aba contextual não apareceu com ${kind} selecionado`);
    if (Math.abs(now.ribbon - before.ribbon) > 0.5 || Math.abs(now.stage - before.stage) > 0.5)
      fail(
        `a faixa mudou de altura com a aba contextual (${kind}): ${JSON.stringify(before)} → ${JSON.stringify(now)}`,
      );
  }
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [] }));
  await page.waitForTimeout(300);
  return out;
}

/** 404 de arquivos opcionais da persistência (E02) — registrados à parte, não são do E03. */
const foreignProblem = (p: string): boolean =>
  /^HTTP 404 .*\/fs\/(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(p);

/** Os problemas da página que são do E03 (cada 404 de fora também vira um "Failed to load resource"). */
function ownProblems(list: readonly string[]): { ours: string[]; others: string[] } {
  const others = list.filter(foreignProblem);
  let skip = others.length;
  const ours: string[] = [];
  for (const p of list.filter((x) => !foreignProblem(x))) {
    if (skip > 0 && p.startsWith('console: Failed to load resource') && p.includes('404')) {
      skip--;
      continue;
    }
    ours.push(p);
  }
  return { ours, others };
}

const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

/**
 * "Celular": Android emulado (800 × 360 CSS, paisagem, toque, `isMobile`). O editor é do PC
 * (DECISOES #1/#6), mas a janela não pode quebrar numa tela pequena de toque: sem rolagem lateral da
 * página, nenhuma aba rola, as abas e os grupos recolhidos respondem ao TOQUE e fecham como no PC, a
 * faixa recolhida mostra a aba por cima. Tamanho dos alvos de toque: registrado (informativo).
 */
async function phoneCheck(browserUrl: string, browser: Awaited<ReturnType<typeof launchEdge>>) {
  const out: Record<string, unknown> = {};
  const ctx = await browser.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
  });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  try {
    await page.goto(browserUrl);
    const opened = await waitOpened(page);
    if (!opened.ok) fail(`celular: abertura com erros: ${JSON.stringify(opened.errors)}`);
    await page.waitForTimeout(1500);
    const geo = await page.evaluate(() => {
      const de = document.documentElement;
      const row = document.querySelector<HTMLElement>('[data-testid="ribbon"] [data-keytip-scope="tabs"]');
      const tabs = [...document.querySelectorAll<HTMLElement>('[data-testid="ribbon"] [role="tab"]')].map((t) =>
        Math.round(t.getBoundingClientRect().right),
      );
      const canvas = document.querySelector('[data-testid="slide-canvas"]')?.getBoundingClientRect();
      return {
        inner: [innerWidth, innerHeight],
        touchPoints: navigator.maxTouchPoints,
        coarse: matchMedia('(pointer: coarse)').matches,
        pageScrollX: de.scrollWidth - de.clientWidth,
        pageScrollY: de.scrollHeight - de.clientHeight,
        tabsRow: row ? { scroll: row.scrollWidth, client: row.clientWidth } : null,
        lastTabRight: Math.max(...tabs),
        canvas: canvas ? { top: Math.round(canvas.top), height: Math.round(canvas.height) } : null,
      };
    });
    out['geometry'] = geo;
    if (geo.pageScrollX > 0) fail(`celular: a página rola na horizontal (${geo.pageScrollX} px)`);
    if (geo.pageScrollY > 0) fail(`celular: a página rola na vertical (${geo.pageScrollY} px)`);
    if (geo.lastTabRight > 800) fail(`celular: a última aba passa da tela (${geo.lastTabRight} px)`);
    await page.screenshot({ path: join(outDir, 'phone-800x360.png') });
    // toque numa aba troca; a Página Inicial não rola
    await page.tap(tabSel('view'));
    await page.waitForTimeout(300);
    out['tapTab'] = (await state(page)).view.ribbonTab;
    if (out['tapTab'] !== 'view') fail('celular: tocar na aba Exibir não trocou de aba');
    await page.tap(tabSel('home'));
    await page.waitForTimeout(400);
    const home = await measureTab(page);
    out['home'] = home;
    if (home.scroll > home.client + 1) fail(`celular: a Página Inicial rola (${home.scroll} > ${home.client})`);
    // toque num botão da faixa (Inserir › Novo Slide: na Página Inicial a 800 px os Slides recolhem):
    // 1 entrada na história, desfeita depois
    await page.tap(tabSel('insert'));
    await page.waitForTimeout(400);
    out['insert'] = await measureTab(page);
    const n0 = await slideTotal(page);
    await page.tap('[data-testid="ribbon"] [role="toolbar"] > [data-group] [data-command="slide.new"]');
    await page.waitForTimeout(400);
    out['tapButton'] = (await slideTotal(page)) - n0;
    if (out['tapButton'] !== 1) fail(`celular: tocar em Novo Slide não rodou (${String(out['tapButton'])})`);
    else await undoOnce(page);
    await page.tap(tabSel('home'));
    await page.waitForTimeout(400);
    out['group'] = await collapsedGroupCheck(page, 'touch', 'celular');
    out['peek'] = await peekCheck(page, 'touch', 'celular');
    out['targets'] = await page.evaluate(() => {
      const els = [
        ...document.querySelectorAll<HTMLElement>(
          '[data-testid="ribbon"] [role="toolbar"] > [data-group] button, [data-testid="ribbon"] [role="tab"], [data-testid="file-tab"]',
        ),
      ];
      const rs = els.map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      return {
        count: rs.length,
        minHeight: Math.round(Math.min(...rs.map((r) => r.height))),
        under44: rs.filter((r) => r.height < 44 || r.width < 44).length,
      };
    });
    const { ours, others } = ownProblems(seen);
    out['foreignProblems'] = others;
    for (const p of ours) fail(`celular: ${p}`);
  } finally {
    await ctx.close();
  }
  return out;
}

const copy = project.startsWith('local/') ? copyLocalProject(project.slice('local/'.length)) : null;
const editor = await startEditor({ build: true, ...(copy ? { server: copy.server } : {}) });
const url = `${editor.base}?project=${project}${chapter ? `&chapter=${chapter}` : ''}`;
summary['url'] = url;
summary['buildMs'] = editor.buildMs ? Math.round(editor.buildMs) : undefined;
summary['loadBefore'] = await machineLoad();
const browser = await launchEdge({ headed: args.includes('--headed') });

try {
  if (editor.outDir) {
    const leaks = scanBuild(editor.outDir);
    for (const l of leaks) fail(`texto interno no JS do build: ${l}`);
    // o MODELO do texto de desenvolvimento ("em breve (tarefa ${…})") também não vai para o build —
    // a varredura comum só pega o texto pronto (`INTERNAL_TEXT`)
    const assets = join(editor.outDir, 'assets');
    for (const f of existsSync(assets) ? readdirSync(assets) : []) {
      if (!f.endsWith('.js')) continue;
      const m = readFileSync(join(assets, f), 'utf8').match(/tarefa \$\{|\(tarefa /g);
      if (m) fail(`modelo de texto interno no JS do build: ${f}: ${[...new Set(m)].join(', ')}`);
    }
  }
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const pageProblems = watchProblems(page);
  page.on('dialog', (d) => void d.accept()); // recarregar com alteração não gravada (beforeunload)
  await page.goto(url);
  const opened = await waitOpened(page);
  if (!opened.ok) fail(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  await page.waitForTimeout(1200);
  summary['panelsAtOpen'] = await panelSizes(page);
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');

  // 1. faixa a 1280 × 650 e 1366 × 768 ---------------------------------------------------
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ developer: true }));
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    const ribbon = await ribbonAt(page, w, h);
    summary[`ribbon${w}`] = ribbon;
    for (const [tab, m] of Object.entries(ribbon)) {
      if (m.scroll > m.client + 1) fail(`a aba ${tab} rola a ${w} px (${m.scroll} > ${m.client})`);
    }
    const home = ribbon['home'];
    const bad = home ? home.collapsed.filter((g) => !HOME_MAY_COLLAPSE.has(g)) : ['(sem Página Inicial)'];
    if (bad.length) fail(`a ${w} px a Página Inicial recolheu ${bad.join(', ')} (só Edição e Organizar podem)`);
  }

  summary['panelsAfterRibbon'] = await panelSizes(page);

  // 2. KeyTips só com o teclado (a 1280 × 650: o grupo recolhido entra no roteiro) --------
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.waitForTimeout(400);
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  const kt: Record<string, unknown> = {};
  await page.keyboard.press('Alt');
  await page.waitForSelector('[data-testid="keytips"] [data-keytip-for]', { timeout: 5000 });
  const root = await badges(page);
  kt['root'] = root;
  await page.screenshot({ path: join(outDir, 'keytips-root.png') });
  if (root['tab:home'] !== 'C' || root['file'] !== 'A')
    fail(`KeyTips do nível de cima inesperadas: ${JSON.stringify(root)}`);
  await page.keyboard.press('c');
  await page.waitForTimeout(250);
  const home = await badges(page);
  kt['homeCount'] = Object.keys(home).length;
  await page.screenshot({ path: join(outDir, 'keytips-home.png') });
  kt['placementHome1280'] = await checkPlacement(page, 'Página Inicial a 1280');
  const hideTip = home['command:slide.toggleHidden'];
  const before = await page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return { slide: s.selection.slide, hidden: !!s.doc?.slides[s.selection.slide ?? '']?.hidden };
  });
  if (!hideTip) fail('Ocultar Slide sem KeyTip na Página Inicial');
  else {
    await typeTip(page, hideTip);
    const after = await page.evaluate(
      (id) => !!(window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[id ?? '']?.hidden,
      before.slide,
    );
    kt['toggleHidden'] = { tip: hideTip, before: before.hidden, after };
    if (after === before.hidden) fail('a KeyTip de Ocultar Slide não rodou o comando');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
  }
  // grupo recolhido a 1280 (se houver): "Z…" abre; a letra de um item dele roda
  const collapsed = Object.entries(home).filter(([id]) => id.startsWith('group:'));
  kt['collapsedGroups'] = collapsed;
  await page.keyboard.press('Alt');
  await page.keyboard.press('c');
  await page.waitForTimeout(200);
  const editing = collapsed.find(([id]) => id === 'group:editing') ?? collapsed[0];
  if (editing) {
    await typeTip(page, editing[1]);
    await page.waitForTimeout(400);
    const inGroup = await badges(page);
    kt['groupItems'] = Object.keys(inGroup).length;
    await page.screenshot({ path: join(outDir, 'keytips-group.png') });
    kt['placementGroup'] = await checkPlacement(page, `grupo recolhido ${editing[0]}`);
    await scanScreen(page, `grupo recolhido ${editing[0]}`);
    const paneTip = inGroup['command:view.selectionPane'];
    if (paneTip) {
      await typeTip(page, paneTip);
      await page.waitForTimeout(300);
      const pane = (await state(page)).view.taskPane;
      kt['selectionPaneFromGroup'] = pane;
      if (pane !== 'selection') fail('a KeyTip do Painel de Seleção (grupo recolhido) não abriu o painel');
      await setSelectionPane(page, false);
    } else {
      // o grupo recolhido não é a Edição: só confere que abriu e fecha
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  }
  // Esc volta um nível; Alt+C segurando o Alt; Exibir (X) → 100%
  await page.keyboard.press('Alt');
  await page.keyboard.press('c');
  await page.keyboard.press('Escape');
  const lvl1 = ((await state(page)).view.ext['keyTips'] as { level?: string } | undefined)?.level;
  await page.keyboard.press('Escape');
  const closedAfterEsc = !(await state(page)).view.keyTips;
  kt['escape'] = { afterOne: lvl1, closedAfterTwo: closedAfterEsc };
  if (lvl1 !== 'root' || !closedAfterEsc) fail(`Esc não voltou um nível por vez (${lvl1}, ${closedAfterEsc})`);
  await page.keyboard.down('Alt');
  await page.keyboard.press('x');
  await page.keyboard.up('Alt');
  await page.waitForTimeout(250);
  const chord = await state(page);
  kt['chordAltX'] = {
    tab: chord.view.ribbonTab,
    level: (chord.view.ext['keyTips'] as { level?: string } | undefined)?.level,
  };
  if (chord.view.ribbonTab !== 'view' || !chord.view.keyTips)
    fail('Alt+X (segurando o Alt) não abriu as letras de Exibir');
  const viewTips = await badges(page);
  await page.screenshot({ path: join(outDir, 'keytips-view.png') });
  const z100 = viewTips['command:view.zoom100'];
  if (z100) {
    await typeTip(page, z100);
    const z = (await state(page)).view.zoom;
    kt['zoom100'] = z;
    if (z !== 1) fail(`KeyTip de 100% não mudou o zoom (${String(z)})`);
    await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ zoom: 'fit' }));
  }
  // um comando planejado pela KeyTip: "em breve" (sem número de tarefa no build)
  await clickTab(page, 'home');
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  await page.keyboard.press('Alt');
  await page.keyboard.press('c');
  await page.waitForTimeout(200);
  const homeAgain = await badges(page);
  const plannedTip = Object.entries(homeAgain).find(([id]) =>
    ['command:clipboard.paste', 'command:clipboard.copy', 'command:text.bold', 'command:find.find'].includes(id),
  );
  if (plannedTip) {
    await typeTip(page, plannedTip[1]);
    const msg = (await state(page)).messages.at(-1)?.text ?? '';
    kt['plannedMessage'] = { target: plannedTip[0], msg };
    await scanScreen(page, 'mensagem de KeyTip');
  }
  if ((await state(page)).view.keyTips) await page.keyboard.press('Escape');
  // com uma FORMA selecionada no palco (o estado mais comum da edição)
  kt['overShape'] = await keyTipsOverShape(page);
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [] }));
  // a 1600 nada recolhe: TODOS os controles reais à vista — cada letra no grupo do seu alvo
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(400);
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  await page.keyboard.press('Alt');
  await page.keyboard.press('c');
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(outDir, 'keytips-home-1600.png') });
  kt['placementHome1600'] = await checkPlacement(page, 'Página Inicial a 1600');
  kt['controlTips1600'] = Object.entries(await badges(page))
    .filter(([id]) => id.startsWith('control:'))
    .map(([id, tip]) => `${tip} ${id.slice('control:'.length)}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  summary['keyTips'] = kt;
  summary['panelsAfterKeyTips'] = await panelSizes(page);

  // 3. layout lembrado ---------------------------------------------------------------------
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(400);
  const layout: Record<string, unknown> = { initial: await panelSizes(page) };
  await dragSeparator(page, 'separator-thumbnails', 90, 0);
  await dragSeparator(page, 'separator-notes', 0, -60);
  await setSelectionPane(page, true);
  await dragSeparator(page, 'separator-task', -70, 0);
  const dragged = await panelSizes(page);
  layout['dragged'] = dragged;
  const init = layout['initial'] as PanelSizes;
  const atOpen = summary['panelsAtOpen'] as PanelSizes;
  if (!sameSizes(init, atOpen))
    fail(`os painéis mudaram de tamanho sem ninguém arrastar: ${JSON.stringify(atOpen)} → ${JSON.stringify(init)}`);
  if (Math.abs(dragged.thumbnails - init.thumbnails - 90) > 3)
    fail(`arrastar a divisória das miniaturas não mudou 90 px (${init.thumbnails} → ${dragged.thumbnails})`);
  for (const t of ['insert', 'view', 'home']) await clickTab(page, t);
  layout['afterTabs'] = await panelSizes(page);
  await page.keyboard.press('Control+F1');
  await page.waitForTimeout(300);
  layout['ribbonCollapsed'] = await panelSizes(page);
  const collapsedNow = (await state(page)).view.ribbonCollapsed;
  await page.keyboard.press('Control+F1');
  await page.waitForTimeout(300);
  layout['ribbonExpanded'] = await panelSizes(page);
  await setSelectionPane(page, false);
  await setSelectionPane(page, true);
  layout['paneReopened'] = await panelSizes(page);
  // janela mais estreita com o painel e as Anotações sumindo e voltando, e de volta à largura:
  // os tamanhos em px voltam (a biblioteca reaplicava o layout antigo em porcentagem)
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.waitForTimeout(300);
  await setSelectionPane(page, false);
  const setNotes = (v: boolean): Promise<void> =>
    page.evaluate(
      (on) => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ notesVisible: on }),
      v,
    );
  await setNotes(false);
  await page.waitForTimeout(200);
  await setNotes(true);
  await setSelectionPane(page, true);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(400);
  layout['narrowAndBack'] = await panelSizes(page);
  // recolhida + recarregar: a faixa volta recolhida; os painéis com os tamanhos arrastados
  await page.keyboard.press('Control+F1');
  await page.waitForTimeout(200);
  await page.reload();
  await waitOpened(page);
  await page.waitForTimeout(800);
  const reloadedCollapsed = (await state(page)).view.ribbonCollapsed;
  await page.keyboard.press('Control+F1');
  await setSelectionPane(page, true);
  layout['reloaded'] = await panelSizes(page);
  layout['ribbonCollapsedKept'] = { beforeReload: collapsedNow, afterReload: reloadedCollapsed };
  for (const k of [
    'afterTabs',
    'ribbonCollapsed',
    'ribbonExpanded',
    'paneReopened',
    'narrowAndBack',
    'reloaded',
  ] as const) {
    if (!sameSizes(dragged, layout[k] as PanelSizes))
      fail(`layout mudou em "${k}": ${JSON.stringify(layout[k])} × ${JSON.stringify(dragged)}`);
  }
  if (!collapsedNow || !reloadedCollapsed) fail('a faixa recolhida (Ctrl+F1) não ficou lembrada ao recarregar');
  await setSelectionPane(page, false);
  summary['layout'] = layout;

  // 4. renderizações da faixa ao trocar de slide ------------------------------------------
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  const renders: number[] = [];
  for (let i = 0; i < 20; i++) {
    const r0 = await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.ribbonRenders.count);
    const s0 = (await state(page)).selection.slide;
    await page.keyboard.press('PageDown');
    await page.waitForFunction(
      (prev) => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.slide !== prev,
      s0,
      { timeout: 5000 },
    );
    await page.waitForTimeout(120);
    renders.push((await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.ribbonRenders.count)) - r0);
  }
  const options = page.locator('[data-testid="thumbnails"] [role="option"]');
  for (let i = 0; i < Math.min(5, await options.count()); i++) {
    const r0 = await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.ribbonRenders.count);
    await options.nth(i).click();
    await page.waitForTimeout(150);
    renders.push((await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.ribbonRenders.count)) - r0);
  }
  summary['ribbonRendersPerSlideChange'] = { max: Math.max(...renders), all: renders };
  if (Math.max(...renders) > 1) fail(`a faixa re-renderizou ${Math.max(...renders)} vezes numa troca de slide`);

  // 5. texto interno em menus, dicas e janelas --------------------------------------------
  const menus: Record<string, string[] | null> = {};
  const thumb = await page
    .locator('[data-testid="thumbnails"] [role="option"][aria-selected="true"]')
    .first()
    .boundingBox();
  if (thumb)
    menus['thumbnails'] = await contextMenuAt(
      page,
      thumb.x + thumb.width / 2,
      thumb.y + thumb.height / 2,
      'thumbnails',
    );
  const section = await visibleSection(page);
  if (section) menus['section'] = await contextMenuAt(page, section.x + 20, section.y + section.height / 2, 'section');
  else fail('nenhum cabeçalho de seção visível nas miniaturas');
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [] }));
  const canvas = await page.locator('[data-testid="slide-canvas"]').boundingBox();
  // o menu do palco vazio só existe quando alguma tarefa contribui itens (`canvas`): sem itens, o
  // editor só segura o menu do navegador
  if (canvas) menus['canvas'] = await contextMenuAt(page, canvas.x + 6, canvas.y + 6, 'canvas', { optional: true });
  const objId = await selectKind(page, 'shape');
  await page.waitForTimeout(300);
  const objBox = objId
    ? await page
        .locator(`[data-testid="slide-canvas"] [data-nv-id="${objId}"]`)
        .first()
        .boundingBox()
        .catch(() => null)
    : null;
  if (objBox && canvas)
    menus['object'] = await contextMenuAt(page, objBox.x + objBox.width / 2, objBox.y + objBox.height / 2, 'object');
  else if (canvas)
    menus['object'] = await contextMenuAt(page, canvas.x + canvas.width / 2, canvas.y + canvas.height / 2, 'object');
  await setSelectionPane(page, true);
  const row = await page.locator('[data-testid="selection-pane"] [role="treeitem"]').first().boundingBox();
  if (row)
    menus['selectionPane'] = await contextMenuAt(page, row.x + row.width / 2, row.y + row.height / 2, 'selectionPane');
  // perto do PÉ da janela (o E07 mediu o menu do painel passando 117 px da janela de 900): o menu
  // tem de virar/deslizar para caber — num ponto baixo do Painel de Seleção e das miniaturas, e numa
  // janela de 1366 × 600 (mais baixa que o menu mais longo)
  const vh = page.viewportSize()?.height ?? 900;
  // (o corpo inteiro do painel é a região do menu: um ponto perto do pé dele, mesmo sem linha)
  const pane = await page.locator('[data-menu="selectionPane"]').boundingBox();
  if (pane) {
    const y = Math.min(pane.y + pane.height - 30, vh - 40);
    await contextMenuAt(page, pane.x + pane.width / 2, y, 'selectionPane-low');
  }
  await setSelectionPane(page, false);
  const thumbsBox = await page.locator('[data-testid="thumbnails"]').boundingBox();
  if (thumbsBox) await contextMenuAt(page, thumbsBox.x + thumbsBox.width / 2, vh - 60, 'thumbnails-low');
  await page.setViewportSize({ width: 1366, height: 600 });
  await page.waitForTimeout(400);
  const thumbsShort = await page.locator('[data-testid="thumbnails"]').boundingBox();
  if (thumbsShort) await contextMenuAt(page, thumbsShort.x + thumbsShort.width / 2, 560, 'thumbnails-600');
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(400);
  summary['contextMenus'] = menus;
  summary['contextMenuFits'] = menuFits;

  // dicas de TODOS os botões e controles de TODAS as abas (1600 px: nada recolhido)
  let tooltips = 0;
  const tooltipLeaks: string[] = [];
  const tabsToScan: [string, 'shape' | 'image' | 'audio' | null][] = [
    ['home', null],
    ['insert', null],
    ['draw', null],
    ['design', null],
    ['transitions', null],
    ['animations', null],
    ['slideshow', null],
    ['game', null],
    ['view', null],
    ['developer', null],
    ['shapeFormat', 'shape'],
    ['pictureFormat', 'image'],
    ['playback', 'audio'],
  ];
  for (const [tab, kind] of tabsToScan) {
    if (kind && !(await selectKind(page, kind))) continue;
    await page.waitForTimeout(200);
    if (!(await clickTab(page, tab))) continue;
    const items = page.locator(
      '[data-testid="ribbon"] [role="toolbar"] > [data-group] [data-command], [data-testid="ribbon"] [role="toolbar"] > [data-group] [data-control], [data-testid="ribbon"] [role="toolbar"] > [data-group] [data-control-slot]',
    );
    const n = await items.count();
    for (let i = 0; i < n; i++) {
      const it = items.nth(i);
      if (!(await it.isVisible())) continue;
      await it.hover({ force: true }).catch(() => undefined);
      const tip = page.locator('[role="tooltip"]:visible');
      try {
        await tip.first().waitFor({ timeout: 1200 });
        const text = (await tip.allInnerTexts()).join(' | ');
        tooltips++;
        if (INTERNAL_TEXT.test(text)) tooltipLeaks.push(`${tab}: ${text}`);
      } catch {
        // controle real sem dica (de outra tarefa): nada a varrer
      }
    }
    await page.mouse.move(800, 600);
  }
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ objects: [] }));
  await clickTab(page, 'home');
  summary['tooltipsScanned'] = tooltips;
  for (const l of tooltipLeaks) fail(`texto interno numa dica: ${l}`);
  if (tooltips < 50) fail(`poucas dicas lidas (${tooltips}) — a varredura não pegou a faixa`);

  // grupos recolhidos (1280): abrir cada um e varrer
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.waitForTimeout(400);
  const groupButtons = page.locator('[data-testid="ribbon"] [role="toolbar"] > [data-collapsed="true"] button');
  const nGroups = await groupButtons.count();
  for (let i = 0; i < nGroups; i++) {
    await groupButtons.nth(i).click();
    await page.waitForTimeout(400);
    await scanScreen(page, `grupo recolhido ${i}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
  summary['collapsedGroupsScanned'] = nGroups;
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(300);

  // Pesquisar: lista com planejados ("em breve")
  const search = page.locator('[data-testid="command-search"] input');
  const searchCounts: Record<string, number> = {};
  for (const q of ['a', 'fala', 'slide', 'cor']) {
    await search.click();
    await search.fill(q);
    await page.waitForTimeout(250);
    searchCounts[q] = await page
      .locator('[role="listbox"][aria-label="Resultados da pesquisa"] [role="option"]')
      .count();
    await scanScreen(page, `Pesquisar "${q}"`);
  }
  await page.screenshot({ path: join(outDir, 'search.png') });
  summary['searchResults'] = searchCounts;
  // Enter roda: "opções" → Arquivo › Opções (janela modal)
  await search.fill('opções');
  await page.waitForTimeout(200);
  await search.press('Enter');
  try {
    await page.waitForSelector('[data-testid="options-dialog"]', { timeout: 5000 });
    await page.screenshot({ path: join(outDir, 'options.png') });
    await scanScreen(page, 'Arquivo › Opções');
    summary['optionsModal'] = (await state(page)).view.ext['options.open'] === true;
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.waitForTimeout(300);
  } catch {
    fail('Pesquisar "opções" + Enter não abriu Arquivo › Opções');
  }
  // Backstage
  await page.click('[data-testid="file-tab"]');
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(outDir, 'backstage.png') });
  await scanScreen(page, 'Backstage');
  const back = page.getByRole('button', { name: 'Voltar ao projeto' });
  if (await back.count()) await back.first().click();
  await page.waitForSelector('[data-testid="editor-shell"]', { timeout: 10_000 });
  // painéis de tarefas (planejados e o JSON do Objeto)
  const panes = ['format', 'animation', 'actions', 'variables', 'music', 'find', 'verify', 'inspector'];
  const paneText: Record<string, string> = {};
  // abrir/trocar de painel: tempo dentro da página até o quadro seguinte pintado e renderizações da
  // faixa (o E07 mediu ~37 ms com a faixa trabalhando a cada troca de painel)
  const paneOpen: { pane: string; ms: number; ribbonRenders: number }[] = [];
  for (const p of panes) {
    paneOpen.push(
      await page.evaluate(async (id) => {
        const hook = (window as unknown as Hooked).__vnboboEditor;
        const r0 = hook.ribbonRenders.count;
        const t0 = performance.now();
        hook.store.getState().setView({ taskPane: id });
        await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 0)));
        return { pane: id, ms: Math.round(performance.now() - t0), ribbonRenders: hook.ribbonRenders.count - r0 };
      }, p),
    );
    await page.waitForTimeout(300);
    paneText[p] = (
      (await page
        .locator(`[data-testid="task-pane-${p}"]`)
        .innerText()
        .catch(() => '')) || ''
    ).slice(0, 80);
    await scanScreen(page, `painel ${p}`);
  }
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ taskPane: null }));
  summary['panes'] = paneText;
  const paneMs = paneOpen.map((p) => p.ms).sort((a, b) => a - b);
  summary['paneOpen'] = {
    medianMs: paneMs[Math.floor(paneMs.length / 2)],
    maxRibbonRenders: Math.max(...paneOpen.map((p) => p.ribbonRenders)),
    all: paneOpen,
  };
  if (paneOpen.some((p) => p.ribbonRenders > 0))
    fail(`abrir um painel redesenhou a faixa: ${JSON.stringify(paneOpen)}`);

  // 5a. custo de UMA mudança do estado de visão (Pedido 5 do E02, informativo): as cópias de MEDIDA
  // da faixa leem um estado congelado — a 1280 (3 cópias) custa o mesmo que a 1600 (1 cópia)
  summary['viewChange'] = await viewChangeCost(page);

  // 5b. botão da AÇÃO na barra de mensagens (Pedido 1 do E01): ocultar o slide de antes de um
  // "Slide anterior" muda o destino → aviso com "Fixar destino antigo" → o botão converte (1 entrada)
  summary['messageAction'] = await messageActionCheck(page);
  await scanScreen(page, 'janela');
  await page.screenshot({ path: join(outDir, 'window.png') });

  // 5d. revisão de 14/10 (17h), no PC a 1280 × 650 (a Edição recolhe): grupo recolhido fecha depois
  // de um comando e quando a janela alarga (e não reabre ao estreitar); faixa recolhida mostra a aba
  // POR CIMA sem desrecolher; código Alt do Windows não roda as letras do Acesso Rápido
  await page.setViewportSize({ width: 1280, height: 650 });
  await page.waitForTimeout(500);
  await clickTab(page, 'home');
  await page.waitForTimeout(300);
  summary['reviewFixes'] = {
    group: await collapsedGroupCheck(page, 'mouse', 'pc', { wide: [1600, 900], narrow: [1280, 650] }),
    peek: await peekCheck(page, 'mouse', 'pc'),
    altCode: await altCodeCheck(page),
    altMouse: await altMouseCheck(page),
    contextualHeight: await contextualHeightCheck(page),
  };
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(300);

  // 5c. trocar de projeto pela janela: cópias de medida com o projeto NOVO; fonte anterior descartada
  const nProblems = pageProblems.length;
  summary['projectSwitch'] = await projectSwitchCheck(page);
  // buscar a URL revogada (de propósito) aparece no console como ERR_FILE_NOT_FOUND: esperado
  const unexpected = pageProblems.splice(nProblems).filter((p) => !/ERR_FILE_NOT_FOUND/.test(p));
  pageProblems.push(...unexpected);
  // sondagens de arquivos opcionais da persistência (E02: `editor.json`, `.novelo-save.json`…)
  // respondem 404 quando o arquivo ainda não existe — registradas à parte, não são do E03
  const { ours, others } = ownProblems(pageProblems);
  summary['foreignProblems'] = others;
  for (const p of ours) fail(p);
  await context.close();

  // 7. "celular": Android emulado 800 × 360 com TOQUE (contexto novo, mesma cópia do projeto)
  summary['phone'] = await phoneCheck(url, browser);
} finally {
  await browser.close();
}

// 6. teclas do SISTEMA (opcional) ----------------------------------------------------------

/** Ajudante do Windows: foco na janela com `Token` no título e teclas por `keybd_event`. */
const OS_KEYS_PS1 = String.raw`param([string]$Token, [string]$Keys)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class NvKeys {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  public static IntPtr Find(string token) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { if (IsWindowVisible(h) && Title(h).Contains(token)) { found = h; return false; } return true; }, IntPtr.Zero);
    return found;
  }
  public static bool Focus(IntPtr h) {
    if (GetForegroundWindow() == h) return true;
    if (IsIconic(h)) ShowWindow(h, 9);
    uint fg = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    uint me = GetCurrentThreadId();
    AttachThreadInput(me, fg, true);
    BringWindowToTop(h);
    SetForegroundWindow(h);
    AttachThreadInput(me, fg, false);
    return GetForegroundWindow() == h;
  }
}
"@
$h = [NvKeys]::Find($Token)
if ($h -eq [IntPtr]::Zero) { Write-Output "NOWINDOW"; exit 0 }
$ok = [NvKeys]::Focus($h)
Start-Sleep -Milliseconds 150
if (-not $ok -or [NvKeys]::GetForegroundWindow() -ne $h) { Write-Output "NOFOCUS"; exit 0 }
$vk = @{ ctrl = 0x11; shift = 0x10; alt = 0x12; n = 0x4E; t = 0x54; w = 0x57; r = 0x52; s = 0x53; c = 0x43; x = 0x58; esc = 0x1B; f5 = 0x74; left = 0x25 }
foreach ($combo in $Keys.Split(',')) {
  # confere o primeiro plano ANTES de cada combinação: nunca manda tecla para outra janela
  if ([NvKeys]::GetForegroundWindow() -ne $h) { Write-Output "LOSTFOCUS $combo"; exit 0 }
  $parts = $combo.Split('+')
  foreach ($p in $parts) { [NvKeys]::keybd_event([byte]$vk[$p], 0, 0, [UIntPtr]::Zero) }
  [Array]::Reverse($parts)
  foreach ($p in $parts) { [NvKeys]::keybd_event([byte]$vk[$p], 0, 2, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 450
  $fg = [NvKeys]::GetForegroundWindow()
  Write-Output ("SENT " + $combo + " -> " + $(if ($fg -eq $h) { "same" } else { "other" }))
}
`;

interface KeyRecord {
  key: string;
  prevented: boolean;
}

/**
 * `tab` = aba comum; `app` = janela `--app=` (lançador); `lock` = aba comum em TELA CHEIA com
 * Keyboard Lock (`navigator.keyboard.lock()` depois de um clique — a alternativa da EDITOR §3.6).
 */
async function osKeysRun(mode: 'tab' | 'app' | 'lock', ps1: string): Promise<Record<string, unknown>> {
  const token = `NVE03${Math.random().toString(36).slice(2, 8)}`;
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-e03-edge-'));
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: 'msedge',
    headless: false,
    viewport: null,
    args: [...(mode === 'app' ? [`--app=${url}`] : []), '--window-size=1440,900'],
  });
  const out: Record<string, unknown> = { mode };
  const steps: Record<string, unknown>[] = [];
  try {
    const page =
      mode === 'app' ? (ctx.pages()[0] ?? (await ctx.waitForEvent('page'))) : (ctx.pages()[0] ?? (await ctx.newPage()));
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.type());
      void d.dismiss(); // "Sair do site?" → ficar
    });
    if (mode !== 'app') await page.goto(url);
    await waitOpened(page);
    await page.waitForTimeout(1000);
    out['standalone'] = await page.evaluate(() => matchMedia('(display-mode: standalone)').matches);
    out['keysHint'] = await page.evaluate(() => !!document.querySelector('[data-testid="browser-keys-hint"]'));
    await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
    await page.keyboard.press('Control+m'); // alteração não gravada (Ctrl+W → aviso de saída)
    await page.waitForTimeout(300);
    out['dirty'] = await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().isDirty());
    await page.evaluate((t) => {
      document.title = t;
      const w = window as unknown as { __e03?: { marker: string; keys: KeyRecord[] } };
      w.__e03 = { marker: t, keys: [] };
      const rec = (e: KeyboardEvent, up: boolean): void => {
        if (!up && ['Control', 'Alt', 'Shift'].includes(e.key)) return;
        if (up && e.key !== 'Alt') return;
        const r = {
          key: `${e.ctrlKey ? 'Ctrl+' : ''}${e.altKey && !up ? 'Alt+' : ''}${e.key}${up ? '(solto)' : ''}`,
          prevented: false,
        };
        w.__e03?.keys.push(r);
        setTimeout(() => (r.prevented = e.defaultPrevented), 0);
      };
      window.addEventListener('keydown', (e) => rec(e, false), true);
      window.addEventListener('keyup', (e) => rec(e, true), true);
    }, token);
    await page.waitForTimeout(300);
    if (mode === 'lock') {
      // um botão de teste (só nesta aba) pede a tela cheia e o Keyboard Lock no clique do usuário
      await page.evaluate(() => {
        const w = window as unknown as { __e03lock?: string };
        const b = document.createElement('button');
        b.id = 'e03-lock';
        b.textContent = 'tela cheia';
        b.style.cssText = 'position:fixed;left:0;bottom:0;z-index:2147483647';
        b.onclick = async () => {
          try {
            await document.documentElement.requestFullscreen();
            const kb = (navigator as unknown as { keyboard?: { lock(): Promise<void> } }).keyboard;
            w.__e03lock = kb
              ? await kb.lock().then(
                  () => 'ok',
                  (e: unknown) => String(e),
                )
              : 'sem navigator.keyboard';
          } catch (e) {
            w.__e03lock = `erro: ${String(e)}`;
          }
        };
        document.body.append(b);
      });
      await page.click('#e03-lock');
      await page.waitForFunction(() => (window as unknown as { __e03lock?: string }).__e03lock !== undefined);
      out['keyboardLock'] = await page.evaluate(() => (window as unknown as { __e03lock?: string }).__e03lock);
      out['fullscreen'] = await page.evaluate(() => document.fullscreenElement !== null);
    }
    const send = (keys: string): string =>
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1, '-Token', token, '-Keys', keys],
        {
          encoding: 'utf8',
        },
      ).trim();
    const snapshot = async (): Promise<Record<string, unknown>> => {
      if (page.isClosed()) return { closed: true };
      return page.evaluate((t) => {
        const w = window as unknown as { __e03?: { marker: string; keys: KeyRecord[] } } & Hooked;
        const s = w.__vnboboEditor.store.getState();
        return {
          sameDocument: w.__e03?.marker === t, // recarregar/navegar apagaria o marcador
          keys: w.__e03?.keys ?? [],
          keyTips: s.view.keyTips ? ((s.view.ext['keyTips'] as { level?: string } | undefined)?.level ?? 'root') : null,
          ribbonTab: s.view.ribbonTab,
          message: s.messages.at(-1)?.text ?? null,
          focus: document.hasFocus(),
        };
      }, token);
    };
    const keyTests =
      mode === 'lock'
        ? ['ctrl+n', 'ctrl+t']
        : ['alt', 'c', 'esc', 'esc', 'f5', 'ctrl+r', 'ctrl+s', 'alt+left', 'ctrl+n', 'ctrl+t', 'ctrl+w'];
    for (const k of keyTests) {
      if (page.isClosed()) {
        steps.push({ key: k, skipped: 'janela fechada' });
        continue;
      }
      await page.bringToFront();
      await page.evaluate(() => {
        const w = window as unknown as { __e03?: { keys: unknown[] } };
        if (w.__e03) w.__e03.keys = [];
      });
      const ps = send(k);
      await page.waitForTimeout(700);
      steps.push({ key: k, ps, dialogs: [...dialogs], ...(await snapshot()) });
      if (/NOFOCUS|NOWINDOW|LOSTFOCUS/.test(ps)) break; // sem o primeiro plano: não insiste
    }
    out['steps'] = steps;
    out['closedAtEnd'] = page.isClosed();
  } finally {
    await ctx.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

interface OsStep {
  key: string;
  ps?: string;
  keys?: KeyRecord[];
  keyTips?: string | null;
  sameDocument?: boolean;
  dialogs?: string[];
}

/** Confere o que as teclas do sistema mediram (só os passos em que a janela tinha o foco). */
function checkOsKeys(mode: 'tab' | 'app', run: Record<string, unknown>): void {
  const steps = (run['steps'] as OsStep[] | undefined) ?? [];
  if (steps.some((st) => /NOFOCUS|NOWINDOW|LOSTFOCUS/.test(st.ps ?? ''))) {
    problems.push(`teclas do sistema (${mode}): a janela do teste não ficou em primeiro plano — medida incompleta`);
  }
  const step = (k: string, nth = 0): OsStep | undefined => steps.filter((st) => st.key === k)[nth];
  const got = (st: OsStep | undefined, key: string): KeyRecord | undefined => st?.keys?.find((r) => r.key === key);
  if (run['standalone'] !== (mode === 'app')) fail(`display-mode standalone = ${String(run['standalone'])} na ${mode}`);
  if (run['keysHint'] !== (mode === 'tab'))
    fail(`dica de Ctrl+N/Ctrl+T ${run['keysHint'] ? 'aparece' : 'falta'} na ${mode}`);
  if (step('alt')?.keyTips !== 'root') fail(`${mode}: Alt (sistema) não abriu as KeyTips`);
  if (step('c')?.keyTips !== 'tab') fail(`${mode}: Alt, C (sistema) não chegou às letras da Página Inicial`);
  for (const [k, key] of [
    ['f5', 'F5'],
    ['ctrl+r', 'Ctrl+r'],
    ['ctrl+s', 'Ctrl+s'],
    ['alt+left', 'Alt+ArrowLeft'],
  ] as const) {
    const st = step(k);
    if (!st) continue;
    if (!got(st, key)?.prevented || st.sameDocument !== true) fail(`${mode}: ${key} chegou ao navegador`);
  }
  for (const [k, key] of [
    ['ctrl+n', 'Ctrl+n'],
    ['ctrl+t', 'Ctrl+t'],
  ] as const) {
    const st = step(k);
    if (!st) continue;
    const r = got(st, key);
    if (mode === 'app' && !r?.prevented) fail(`janela --app: ${key} não chegou à página (ou não foi segurado)`);
    if (mode === 'tab' && r) fail(`aba comum: ${key} chegou à página (a dica da barra estaria errada)`);
  }
  const w = step('ctrl+w');
  if (w && !w.dialogs?.includes('beforeunload'))
    fail(`${mode}: Ctrl+W com alteração não gravada fechou sem o aviso de saída`);
}

if (osKeys && process.platform === 'win32') {
  const psDir = mkdtempSync(join(tmpdir(), 'vnbobo-e03-ps-'));
  const ps1 = join(psDir, 'oskeys.ps1');
  writeFileSync(ps1, OS_KEYS_PS1);
  try {
    const tab = await osKeysRun('tab', ps1);
    const app = await osKeysRun('app', ps1);
    const lock = await osKeysRun('lock', ps1);
    summary['osKeys'] = { tab, app, lock };
    checkOsKeys('tab', tab);
    checkOsKeys('app', app);
  } finally {
    rmSync(psDir, { recursive: true, force: true });
  }
}

await editor.close();
copy?.cleanup();
summary['loadAfter'] = await machineLoad();
summary['problems'] = problems;
writeFileSync(join(outDir, 'E03.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE03 FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE03 OK. Prints em ${outDir}`);
