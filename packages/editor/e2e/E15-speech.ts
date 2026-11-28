/**
 * Cenário do E15 (Fala v0) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO (`e2e/support.ts`; PLANO_F4
 * §1.9 e §1.13), num projeto da FALA V0 (o "Novela visual" da F4 — `templates/projects.ts` `novelaVisual`,
 * sintético; desde a V03 o Novo projeto sai na camada de VN, coberta por `e2e/V03-speech.ts`), numa pasta temporária.
 * A Nova Fala grava a fala VINCULADA (a Fala v0 irmã: a caixa herdada com o texto por sobrescrita — V03): o estado e o
 * disco são conferidos pelo slide VISTO/resolvido.
 *
 * A. **Projeto da Fala v0** aberto (o caminho de quem continua um jogo da F4).
 * B. **1ª fala** a partir do modelo (clique na miniatura da fala, aba Fala, clique no texto, Ctrl+T/Ctrl+A,
 *    digitar): ações e tempo registrados.
 * C. **20 falas de 2 personagens com teclado de verdade, CONTANDO as ações** (um contador DENTRO da página,
 *    na captura: tecla de comando — Enter, Ctrl+… — ou clique; o texto digitado não conta): critério do
 *    PLANO_F4 E15 — ≤ 1 ação por fala do MESMO falante, ≤ 2 na TROCA. Medido dentro da página
 *    (`measureInPage`): Enter → documento, palco e miniatura da fala nova; Ctrl+1/2 → documento.
 * D. **Gravar** (Ctrl+B com o cursor na aba Fala) e conferir o DISCO: formato, integridade e o
 *    verificador do `vnbobo verify` sem erro; as 20 falas na ordem, com o texto, o nome e as cores certos.
 * E. **Digitar na aba Fala**: 200 caracteres, latência `keydown` → quadro seguinte (p95), mediana de 3,
 *    com a carga da máquina registrada.
 * J. **Ctrl+Enter DENTRO do texto em edição no palco** (duplo clique na caixa de fala, digitar, Ctrl+Enter
 *    com o teclado de verdade): o digitado entra na fala, a Nova Fala nasce logo depois e o cursor vai
 *    para a aba Fala (o ProseMirror engolia a tecla — achado da verificação).
 * F. **As falas jogam**: Shift+F5 na 1ª fala nova → toques no palco da prévia (o 1º completa o
 *    typewriter, o 2º avança) passam pelas falas 1 → 2 → 3, com o texto digitado na tela.
 * I. **A aba Fala na área baixa** (altura padrão, 47 px) a 1366 × 768 e 1280 × 650, com e sem painel
 *    lateral, com 2, 4, 6 e 9 personagens: Nova Fala, Personagens… e cada personagem (rolando a faixa
 *    deles) DENTRO da aba — medido pela geometria, nada numa linha escondida.
 * G. **Android emulado 800 × 360 com toque**: o mesmo projeto (gravado) aberto num "celular"; os botões
 *    da aba Fala DENTRO da aba (medidos sem rolar — o `tap()` do Playwright rolava o botão até a vista e
 *    escondia o corte), da altura da aba até 44 px (`pointer: coarse`); tocar (nas coordenadas medidas)
 *    no Beto troca o falante, em Nova Fala cria a fala.
 * H. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência) e nada de texto interno no
 *    JS do build.
 *
 * Uso: `node packages/editor/e2e/E15-speech.ts [--headed] [--runs 3]`.
 * Saída: `local/.cache/editor/E15/` (prints + `E15.json`).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  createSlideResolver,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject } from '@vnbobo/verify';
import { novelaVisual } from '../templates/projects.ts';
import {
  launchEdge,
  measureInPage,
  outDirFor,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type InPageTiming,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const outDir = outDirFor('E15');

/** Metas: ações por fala (PLANO_F4 E15); latência de digitar na aba (mesma meta do E09: p95 ≤ 50 ms). */
const SAME_SPEAKER_MAX = 1;
const SWAP_MAX = 2;
const TYPING_P95_GOAL_MS = 50;
/** Arquivos opcionais da persistência (404 esperado num projeto novo). */
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const problems: string[] = [];
const check = (ok: boolean, what: string): boolean => {
  if (!ok) problems.push(what);
  console.log(`${ok ? 'OK ' : 'FALHOU'} ${what}`);
  return ok;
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

const p95 = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] ?? 0;
};
const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

// ---------------------------------------------------------------------------
// Ganchos da página
// ---------------------------------------------------------------------------

interface DocState {
  order: string[];
  selection: string | null;
  speaker: Record<string, string | null>;
  text: Record<string, string>;
  entries: number;
  dirty: boolean;
  saving: boolean;
}

/** Estado do documento pela página (ordem dos slides, falante/texto de cada fala pelo `role`). */
const docState = (page: Page): Promise<DocState> =>
  page.evaluate(() => {
    type Obj = {
      id: string;
      kind: string;
      text?: { role?: string; paragraphs: { runs: { text: string }[] }[] };
      children?: Obj[];
    };
    type Doc = {
      project: { chapters: { sections: { slides: string[] }[] }[] };
      slides: Record<string, { objects: Obj[] }>;
    };
    type St = {
      doc: Doc;
      selection: { slide: string | null };
      history: { past: unknown[] };
      isDirty(): boolean;
      view: { ext: Record<string, unknown> };
    };
    const st = (window as unknown as { __vnboboEditor: { store: { getState(): St } } }).__vnboboEditor.store.getState();
    const order = st.doc.project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
    const plain = (o: Obj): string =>
      (o.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
    const speaker: Record<string, string | null> = {};
    const text: Record<string, string> = {};
    for (const id of order) {
      const walk = (list: Obj[]): void => {
        for (const o of list) {
          if (o.text?.role === 'speaker') speaker[id] ??= plain(o);
          if (o.text?.role === 'dialogue') text[id] ??= plain(o);
          if (o.children) walk(o.children);
        }
      };
      const hooks = (window as unknown as { __vnboboEditor: { speech?: { viewObjects(s: string): Obj[] } } })
        .__vnboboEditor.speech;
      walk(hooks ? hooks.viewObjects(id) : (st.doc.slides[id]?.objects ?? []));
    }
    const io = st.view.ext['io'] as { saving?: boolean } | undefined;
    return {
      order,
      selection: st.selection.slide,
      speaker,
      text,
      entries: st.history.past.length,
      dirty: st.isDirty(),
      saving: io?.saving === true,
    };
  });

/** Contador de AÇÕES de interface na captura da janela (tecla de comando ou clique/toque). */
async function installCounter(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __e15: { n: number; log: string[] } };
    if (w.__e15) return;
    w.__e15 = { n: 0, log: [] };
    const mods = new Set(['Control', 'Shift', 'Alt', 'Meta']);
    window.addEventListener(
      'keydown',
      (e) => {
        if (mods.has(e.key)) return;
        const command = e.ctrlKey || e.altKey || e.metaKey || e.key.length > 1;
        if (!command || e.key === 'Backspace' || e.key === 'Delete' || e.key.startsWith('Arrow')) return;
        w.__e15.n++;
        w.__e15.log.push([e.ctrlKey ? 'Ctrl+' : '', e.altKey ? 'Alt+' : '', e.key].join(''));
      },
      { capture: true },
    );
    window.addEventListener(
      'click',
      () => {
        w.__e15.n++;
        w.__e15.log.push('clique');
      },
      { capture: true },
    );
  });
}
const actions = (page: Page): Promise<{ n: number; log: string[] }> =>
  page.evaluate(() => {
    const w = window as unknown as { __e15: { n: number; log: string[] } };
    return { n: w.__e15.n, log: [...w.__e15.log] };
  });

/** Descarrega a edição pendente (gancho de teste; não é ação da pessoa). */
const flush = (page: Page): Promise<void> =>
  page.evaluate(() =>
    (window as unknown as { __vnboboEditor: { store: { getState(): { flushPending(): void } } } }).__vnboboEditor.store
      .getState()
      .flushPending(),
  );

/** Espera a gravação terminar (documento limpo e nada gravando). */
async function waitSaved(page: Page, timeoutMs = 60_000): Promise<boolean> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const s = await docState(page);
    if (!s.dirty && !s.saving) return true;
    await page.waitForTimeout(150);
  }
  return false;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SpeechLayout {
  compact: boolean;
  pane: Box | null;
  /** O campo da fala (o `textarea`). */
  text: Box | null;
  /** Cada botão da aba (personagens, Nova Fala, Personagens…) com a caixa medida. */
  buttons: { id: string; box: Box; center: { x: number; y: number } }[];
  /** Botões FORA da aba (cada personagem medido com a faixa rolada até ele; tolerância de 1 px). */
  outside: string[];
}

/**
 * Geometria da aba Fala, SEM o Playwright rolar nada: cada botão tem de estar dentro da aba (os
 * personagens, com a faixa deles rolada até o botão — é o que a pessoa faz). Os centros são medidos com
 * a faixa de volta ao começo (para tocar nas coordenadas).
 */
const speechLayout = (page: Page): Promise<SpeechLayout> =>
  page.evaluate(() => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) };
    };
    const pane = document.querySelector('[data-testid="speech-pane"]');
    const scroller = document.querySelector<HTMLElement>('[data-testid="speech-speakers"]');
    const buttons = [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="speech-pane"] [data-testid^="speech-speaker-"], [data-testid="speech-new-line"], [data-testid="speech-characters"]',
      ),
    ];
    const outside: string[] = [];
    const pb = pane?.getBoundingClientRect();
    for (const b of buttons) {
      if (scroller?.contains(b)) scroller.scrollLeft = b.offsetLeft - scroller.offsetLeft - 4;
      const r = b.getBoundingClientRect();
      const sr = scroller?.contains(b) ? scroller.getBoundingClientRect() : pb;
      const ok =
        !!pb &&
        !!sr &&
        r.top >= pb.top - 1 &&
        r.bottom <= pb.bottom + 1 &&
        r.left >= Math.max(pb.left, sr.left) - 1 &&
        r.right <= Math.min(pb.right, sr.right) + 1;
      if (!ok) outside.push(b.getAttribute('data-testid') ?? '?');
    }
    if (scroller) scroller.scrollLeft = 0;
    return {
      compact: pane?.getAttribute('data-compact') === '1',
      pane: box(pane),
      text: box(document.querySelector('[data-testid="speech-pane"] textarea')),
      buttons: buttons.map((b) => {
        const r = b.getBoundingClientRect();
        return {
          id: b.getAttribute('data-testid') ?? '?',
          box: box(b) as Box,
          center: { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) },
        };
      }),
      outside,
    };
  });

/** A faixa dos personagens transborda? E a borda do lado que continua esmaece (`data-more`)? */
const fadeState = (page: Page): Promise<{ overflow: boolean; more: string | null }> =>
  page.evaluate(() => {
    const sc = document.querySelector<HTMLElement>('[data-testid="speech-speakers"]');
    return { overflow: !!sc && sc.scrollWidth > sc.clientWidth + 1, more: sc?.getAttribute('data-more') ?? null };
  });

/** O elemento no ponto é (ou está dentro de) o botão `testId`? (o toque cai nele, não em outra coisa) */
const hitIs = (page: Page, p: { x: number; y: number }, testId: string): Promise<boolean> =>
  page.evaluate(
    ([x, y, id]) => !!document.elementFromPoint(x as number, y as number)?.closest(`[data-testid="${id as string}"]`),
    [p.x, p.y, testId] as const,
  );

/** Personagens do projeto (pela página). */
const characterCount = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { doc: { project: { characters: unknown[] } } } } };
        }
      ).__vnboboEditor.store.getState().doc.project.characters.length,
  );

// ---------------------------------------------------------------------------
// Roteiro das 20 falas
// ---------------------------------------------------------------------------

type Who = 'Ana' | 'Beto';
/** Quem fala em cada uma das 20 falas novas (a anterior a elas é da Ana). */
const SCRIPT: readonly Who[] = [
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Beto',
  'Ana',
  'Beto',
  'Ana',
];
const lineText = (i: number, who: Who): string => `Fala ${i + 1} de ${who}: vamos ver se tudo funciona.`;

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

const projectsRoot = mkdtempSync(join(tmpdir(), 'vnbobo-e15-projects-'));
const editor = await startEditor({ build: true, server: { roots: { local: projectsRoot } } });
report['buildMs'] = Math.round(editor.buildMs ?? 0);
const browser = await launchEdge({ headed: HEADED });
try {
  report['loadBefore'] = await machineLoad();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());

  // A. Novo projeto pela interface
  {
    const v0 = novelaVisual();
    const root = join(projectsRoot, 'novela-e15');
    const project = { ...v0.project, id: 'novela-e15', title: 'Novela E15' };
    for (const c of project.chapters)
      for (const sec of c.sections) {
        const file = join(root, ...sec.file.split('/'));
        mkdirSync(join(file, '..'), { recursive: true });
        writeFileSync(file, serializeDocument(v0.sections.find((x) => x.chapter === c.id && x.section === sec.id)));
      }
    writeFileSync(join(root, 'project.json'), serializeDocument(project));
  }
  const tCreate = performance.now();
  await page.goto(`${editor.base}?project=local/novela-e15`);
  const opened = await waitOpened(page);
  await page.waitForFunction(
    () => !!(window as unknown as { __vnboboEditor: { speech?: unknown } }).__vnboboEditor.speech,
    null,
    { timeout: 30_000 },
  );
  const id = await page.evaluate(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { id: string } } } } } }
      ).__vnboboEditor.store.getState().doc.project.id,
  );
  check(opened.ok && opened.errors.length === 0, `A: projeto "${id}" da Fala v0 (o Novela visual da F4) aberto`);
  report['A'] = { id, openMs: Math.round(performance.now() - tCreate) };

  // B. 1ª fala a partir do modelo
  await installCounter(page);
  const tFirst = performance.now();
  const a0 = (await actions(page)).n;
  await page.locator('[data-testid="thumbnails"] [data-slide="cap1.s2"]').first().click();
  await page.getByRole('tab', { name: 'Fala' }).click();
  const field = page.getByTestId('speech-text');
  await field.click();
  await page.keyboard.press('Control+t'); // Selecionar Tudo (perfil português) — no campo, o do navegador
  await page.keyboard.type('Oi, Beto! Vamos fazer um jogo novo hoje?');
  const firstMs = performance.now() - tFirst;
  const b = await actions(page);
  const s0 = await docState(page);
  check(
    s0.text['cap1.s2'] === 'Oi, Beto! Vamos fazer um jogo novo hoje?' ||
      (await field.inputValue()) === 'Oi, Beto! Vamos fazer um jogo novo hoje?',
    'B: 1ª fala escrita na aba Fala',
  );
  report['B_firstLine'] = { actions: b.n - a0, log: b.log.slice(a0), ms: Math.round(firstMs) };
  check(firstMs < 60_000, `B: 1ª fala em ${(firstMs / 1000).toFixed(1)} s (< 1 min)`);

  // C. 20 falas
  const perLine: {
    who: Who;
    swap: boolean;
    actions: number;
    keys: string[];
    enter: InPageTiming;
    speakerMs?: number;
  }[] = [];
  let previous: Who = 'Ana';
  for (const [i, who] of SCRIPT.entries()) {
    const before = await actions(page);
    // o digitado da fala anterior entra no documento ANTES da medida (o Enter também descarrega, mas
    // `measureInPage` mede a 1ª mudança do documento — seria o texto, não a fala nova)
    await flush(page);
    const enter = await measureInPage(page, 'Enter');
    let speakerMs: number | undefined;
    if (who !== previous) speakerMs = (await measureInPage(page, who === 'Ana' ? 'Control+1' : 'Control+2')).storeMs;
    await page.keyboard.type(lineText(i, who));
    const after = await actions(page);
    perLine.push({
      who,
      swap: who !== previous,
      actions: after.n - before.n,
      keys: after.log.slice(before.log.length),
      enter,
      ...(speakerMs !== undefined ? { speakerMs } : {}),
    });
    previous = who;
  }
  const same = perLine.filter((l) => !l.swap);
  const swaps = perLine.filter((l) => l.swap);
  const enterStore = perLine.map((l) => l.enter.storeMs);
  const enterStage = perLine.map((l) => l.enter.stageMs);
  const enterThumb = perLine.flatMap((l) =>
    l.enter.thumbMs !== null && l.enter.thumbMs >= 0 ? [l.enter.thumbMs] : [],
  );
  const speakerMs = swaps.flatMap((l) => (l.speakerMs !== undefined ? [l.speakerMs] : []));
  report['C_lines'] = {
    actionsPerLine: perLine.map((l) => l.actions),
    keysPerLine: perLine.map((l) => l.keys.join(' ')),
    sameSpeaker: same.length,
    swaps: swaps.length,
    maxSame: Math.max(...same.map((l) => l.actions)),
    maxSwap: Math.max(...swaps.map((l) => l.actions)),
    newLineMs: { storeP95: p95(enterStore), stageP95: p95(enterStage), thumbP95: p95(enterThumb) },
    speakerStoreMsP95: p95(speakerMs),
  };
  check(
    same.every((l) => l.actions <= SAME_SPEAKER_MAX),
    `C: ${same.length} falas do mesmo falante com ≤ ${SAME_SPEAKER_MAX} ação (${same.map((l) => l.actions).join(' ')})`,
  );
  check(
    swaps.every((l) => l.actions <= SWAP_MAX),
    `C: ${swaps.length} trocas de falante com ≤ ${SWAP_MAX} ações (${swaps.map((l) => l.actions).join(' ')})`,
  );
  await page.screenshot({ path: join(outDir, 'C-20-falas.png') });

  // D. gravar e conferir o disco
  await page.waitForTimeout(600);
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'D: Ctrl+B com o cursor na aba Fala gravou (documento limpo)');
  const dir = join(projectsRoot, id);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const fileList = (d: string): string[] =>
    readdirSync(d).flatMap((n) => {
      const p = join(d, n);
      return statSync(p).isDirectory() ? fileList(p) : [relative(dir, p).replaceAll('\\', '/')];
    });
  const errors: string[] = [];
  const pr = validateProject(project);
  if (!pr.ok) errors.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sections) {
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) errors.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(project, sections)) if (i.severity === 'error') errors.push(i.message);
  const verify = verifyProject(project, sections, {
    files: new Set(fileList(dir)),
    freeFontFamilies: Object.keys(WEB_FONTS),
  });
  errors.push(...verify.issues.filter((i) => i.severity === 'error').map((i) => `${i.code}: ${i.message}`));
  check(errors.length === 0 && !hasBlockingIssues(verify), `D: no disco, formato/integridade/verificador sem erro`);
  const bySlide = new Map(sections.flatMap((f) => f.slides).map((s) => [s.id, s] as const));
  // (a fala vinculada da Fala v0 tem a caixa HERDADA: o disco é conferido pelo resolvido)
  const resolver = createSlideResolver((x) => bySlide.get(x));
  const order = project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides));
  const lines = order.slice(order.indexOf('cap1.s2') + 1, order.indexOf('cap1.s2') + 1 + SCRIPT.length);
  const colors = new Map(project.characters.map((c) => [c.name, c.color] as const));
  const bad: string[] = [];
  lines.forEach((sid, i) => {
    const who = SCRIPT[i] as Who;
    const slide = resolver.resolve(project, sid).slide as Slide;
    const shapes: ShapeObject[] = [];
    const walk = (list: Slide['objects']): void => {
      for (const o of list) {
        if (o.kind === 'shape') shapes.push(o);
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(slide.objects);
    const box = shapes.find((o) => o.text?.role === 'dialogue');
    const label = shapes.find((o) => o.text?.role === 'speaker');
    const advance = shapes.find((o) => o.tags?.includes('advance-button'));
    const text = (o: ShapeObject | undefined): string =>
      (o?.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
    const color = colors.get(who);
    if (text(box) !== lineText(i, who)) bad.push(`${i + 1}: texto "${text(box)}"`);
    if (text(label) !== who) bad.push(`${i + 1}: etiqueta "${text(label)}"`);
    if (label?.fill.type !== 'solid' || label.fill.color !== color) bad.push(`${i + 1}: cor da etiqueta`);
    if (box?.line?.fill.type !== 'solid' || box.line.fill.color !== color) bad.push(`${i + 1}: contorno da caixa`);
    if (advance?.fill.type !== 'solid' || advance.fill.color !== color) bad.push(`${i + 1}: cor do ▶`);
  });
  report['D_disk'] = { errors, lines: lines.length, bad };
  check(
    lines.length === SCRIPT.length && bad.length === 0,
    `D: as 20 falas no disco na ordem, com texto/nome/cores certos`,
  );

  // J. Ctrl+Enter DENTRO do texto em edição no palco (teclado de verdade): a fala nova nasce logo depois
  const last = lines.at(-1) as string;
  const stateJ = await page.evaluate((slide) => {
    type Obj = { id: string; text?: { role?: string }; children?: Obj[] };
    const st = (
      window as unknown as {
        __vnboboEditor: {
          store: {
            getState(): {
              doc: { slides: Record<string, { objects: Obj[] }> };
              select(s: unknown): void;
              setView(v: unknown): void;
            };
          };
        };
      }
    ).__vnboboEditor.store.getState();
    st.select({ slide, slides: [slide], objects: [] });
    st.setView({ focus: 'canvas' });
    const boxes: string[] = [];
    const walk = (list: Obj[]): void => {
      for (const o of list) {
        if (o.text?.role === 'dialogue') boxes.push(o.id);
        if (o.children) walk(o.children);
      }
    };
    const hooks = (window as unknown as { __vnboboEditor: { speech?: { viewObjects(s: string): Obj[] } } })
      .__vnboboEditor.speech;
    walk(hooks ? hooks.viewObjects(slide) : (st.doc.slides[slide]?.objects ?? []));
    return boxes[0] ?? null;
  }, last);
  const editing = (): Promise<string | null> =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            __vnboboEditor: { store: { getState(): { view: { editingText: string | null } } } };
          }
        ).__vnboboEditor.store.getState().view.editingText,
    );
  const boxJ = stateJ
    ? await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${stateJ}"]`).first().boundingBox()
    : null;
  const j: Record<string, unknown> = { box: stateJ };
  if (boxJ) {
    await page.mouse.dblclick(boxJ.x + boxJ.width / 2, boxJ.y + boxJ.height / 2);
    const t0 = Date.now();
    while ((await editing()) === null && Date.now() - t0 < 5_000) await page.waitForTimeout(50);
    j['editing'] = await editing();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' (no palco)');
    const beforeJ = await docState(page);
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(400);
    const afterJ = await docState(page);
    const active = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="speech-text"]') !== null && document.activeElement?.tagName,
    );
    j['slides'] = [beforeJ.order.length, afterJ.order.length];
    j['typed'] = afterJ.text[last];
    j['newLine'] = afterJ.selection;
    j['editingAfter'] = await editing();
    j['cursorInSpeechPane'] = active;
    check(
      j['editing'] === stateJ &&
        afterJ.order.length === beforeJ.order.length + 1 &&
        afterJ.order.indexOf(afterJ.selection ?? '') === afterJ.order.indexOf(last) + 1 &&
        afterJ.text[last] === `${lineText(SCRIPT.length - 1, SCRIPT.at(-1) as Who)} (no palco)` &&
        afterJ.text[afterJ.selection ?? ''] === '' &&
        j['editingAfter'] === null &&
        active === 'TEXTAREA',
      `J: Ctrl+Enter dentro do texto em edição no palco grava o digitado e cria a fala logo depois (${JSON.stringify(j)})`,
    );
  } else {
    check(false, 'J: caixa de fala da última fala no palco');
  }
  report['J_stageCtrlEnter'] = j;

  // E. latência de digitar na aba Fala (200 caracteres, mediana de 3)
  const typing: { p95: number; max: number; load: number }[] = [];
  for (let run = 0; run < RUNS; run++) {
    await page.keyboard.press('Enter');
    const load = await machineLoad();
    await page.evaluate(() => {
      const w = window as unknown as { __e15t: number[] };
      w.__e15t = [];
      const field = document.querySelector('[data-testid="speech-text"]');
      field?.addEventListener(
        'keydown',
        () => {
          const t0 = performance.now();
          requestAnimationFrame(() => w.__e15t.push(performance.now() - t0));
        },
        { capture: true },
      );
    });
    await page.keyboard.type('abcdefghij klmnopqrs tuvwxyz '.repeat(7).slice(0, 200));
    await page.waitForTimeout(300);
    const t = await page.evaluate(() => (window as unknown as { __e15t: number[] }).__e15t);
    typing.push({ p95: Math.round(p95(t) * 10) / 10, max: Math.round(Math.max(...t)), load });
  }
  const typingMedian = median(typing.map((t) => t.p95));
  report['E_typing'] = { runs: typing, medianP95: typingMedian };
  check(
    typingMedian <= TYPING_P95_GOAL_MS,
    `E: digitar na aba Fala p95 ${typingMedian} ms (mediana de ${RUNS}; meta ${TYPING_P95_GOAL_MS})`,
  );

  // F. as falas jogam: Shift+F5 na 1ª fala nova, toques avançam 1 → 2 → 3
  await page.evaluate((slide) => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { select(s: unknown): void; setView(v: unknown): void } } };
    };
    w.__vnboboEditor.store.getState().select({ slide, slides: [slide], objects: [] });
    w.__vnboboEditor.store.getState().setView({ focus: 'canvas' });
  }, lines[0] as string);
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F5');
  await page.waitForSelector('[data-testid="preview"]', { timeout: 30_000 });
  const at = (): Promise<string | null> =>
    page.evaluate(
      () =>
        (
          (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } };
            }
          ).__vnboboEditor.store.getState().view.ext['preview'] as { at?: string } | undefined
        )?.at ?? null,
    );
  const played: { slide: string; taps: number; shown: string }[] = [];
  for (let k = 0; k < 3; k++) {
    const target = lines[k] as string;
    const t0 = Date.now();
    while ((await at()) !== target && Date.now() - t0 < 15_000) await page.waitForTimeout(100);
    await page.waitForTimeout(400);
    const shown = ((await page.locator('[data-testid="preview-stage"]').textContent({ timeout: 5_000 })) ?? '').replace(
      /\s+/g,
      ' ',
    );
    let taps = 0;
    const box = await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox();
    if (box && k < 2) {
      const next = lines[k + 1] as string;
      while ((await at()) !== next && taps < 4) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
        taps++;
        await page.waitForTimeout(500);
      }
    }
    played.push({ slide: target, taps, shown: shown.slice(0, 120) });
  }
  await page.screenshot({ path: join(outDir, 'F-preview.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  report['F_preview'] = played;
  check(
    played.every((p, k) => p.shown.includes(lineText(k, SCRIPT[k] as Who))) && played[0]!.taps <= 2,
    `F: Shift+F5 + toques passam pelas falas 1 → 2 → 3 com o texto digitado (toques: ${played.map((p) => p.taps).join(', ')})`,
  );

  // I. a aba Fala na área baixa: 2, 4, 6 e 9 personagens, 1366 × 768 e 1280 × 650, com e sem painel lateral
  const layouts: Record<string, unknown>[] = [];
  await page.getByRole('tab', { name: 'Fala' }).click();
  for (const n of [2, 4, 6, 9]) {
    const have = await characterCount(page);
    if (have < n) {
      await page.getByTestId('speech-characters').click();
      await page.getByTestId('characters-dialog').waitFor();
      for (let k = have; k < n; k++) {
        await page.getByTestId('character-add').click();
        await page.waitForTimeout(80);
      }
      await page.getByTestId('characters-close').click();
      await page.getByTestId('characters-dialog').waitFor({ state: 'detached' });
    }
    for (const [w, h, task] of [
      [1366, 768, false],
      [1280, 650, false],
      [1280, 650, true],
    ] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.evaluate(
        (open) =>
          (
            window as unknown as { __vnboboEditor: { store: { getState(): { setView(v: unknown): void } } } }
          ).__vnboboEditor.store
            .getState()
            .setView({ taskPane: open ? 'format' : null }),
        task,
      );
      await page.waitForTimeout(300);
      const l = await speechLayout(page);
      await page.waitForTimeout(150); // o `scroll` da faixa (de volta ao começo) chega no quadro seguinte
      const fade = await fadeState(page);
      layouts.push({
        size: `${w}x${h}${task ? '+painel' : ''}`,
        characters: n,
        compact: l.compact,
        paneH: l.pane?.h,
        textH: l.text?.h,
        textW: l.text?.w,
        outside: l.outside,
        overflow: fade.overflow,
        more: fade.more,
      });
      if (n === 9 && w === 1280)
        await page.screenshot({ path: join(outDir, `I-${w}x${h}${task ? '-painel' : ''}-9.png`) });
    }
  }
  report['I_layout'] = layouts;
  check(
    layouts.every((l) => l['compact'] === true),
    `I: na altura padrão da área baixa a aba Fala fica numa linha só (${layouts.map((l) => l['paneH']).join('/')} px)`,
  );
  check(
    layouts.every((l) => !l['overflow'] || l['more'] === 'right'),
    `I: quando os personagens não cabem, a borda direita da faixa esmaece (${layouts
      .filter((l) => l['overflow'])
      .map((l) => `${l['size']}/${l['characters']}: ${l['more']}`)
      .join(' | ')})`,
  );
  check(
    layouts.every((l) => (l['outside'] as string[]).length === 0 && ((l['textH'] as number) ?? 0) >= 20),
    `I: aba Fala (${layouts.length} medidas: 2/4/6/9 personagens × 1366/1280 × painel): todos os botões dentro da aba, campo ≥ 1 linha (${layouts
      .filter((l) => (l['outside'] as string[]).length)
      .map((l) => `${l['size']}/${l['characters']}: ${(l['outside'] as string[]).join(',')}`)
      .join(' | ')})`,
  );

  const editorProblems = seen.filter((p) => !OPTIONAL.test(p));
  report['problems'] = editorProblems;
  check(editorProblems.length === 0, `H: 0 erros de console/HTTP no editor (${editorProblems.join(' | ')})`);
  await ctx.close();

  // G. Android emulado 800 × 360 com toque
  const phone = await browser.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2.75,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  });
  const p2 = await phone.newPage();
  const seen2 = watchProblems(p2);
  await p2.goto(`${editor.base}?project=local/${id}&chapter=cap1`);
  const opened2 = await waitOpened(p2);
  const g: Record<string, unknown> = { opened: opened2.ok };
  await p2.evaluate((slide) => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { select(s: unknown): void; setView(v: unknown): void } } };
    };
    w.__vnboboEditor.store.getState().select({ slide, slides: [slide], objects: [] });
  }, lines[0] as string);
  await p2.getByRole('tab', { name: 'Fala' }).tap();
  await p2.getByTestId('speech-speaker-2').waitFor({ timeout: 15_000 });
  await p2.waitForTimeout(300);
  g['coarse'] = await p2.evaluate(() => matchMedia('(pointer: coarse)').matches);
  // medido SEM rolar (o `tap()` do Playwright rola o botão até a vista e esconderia um corte)
  const lp = await speechLayout(p2);
  const paneH = lp.pane?.h ?? 0;
  const btnH = lp.buttons.map((b) => b.box.h);
  // a aba é a área baixa do editor (altura padrão; quem a aumenta é a pessoa, arrastando a divisória):
  // o alvo vai até 44 px, sem passar da aba
  const want = Math.min(44, paneH - 2);
  g['paneH'] = paneH;
  g['textH'] = lp.text?.h;
  g['buttonsPx'] = lp.buttons.map((b) => `${b.id} ${b.box.w}×${b.box.h}`);
  g['outside'] = lp.outside;
  check(
    lp.outside.length === 0 && btnH.every((h) => h >= want) && (lp.text?.h ?? 0) >= 18,
    `G: no "celular" (aba de ${paneH} px) todos os botões DENTRO da aba, altura ${btnH.join('/')} px (≥ ${want}: ` +
      `até 44, sem passar da aba), campo com 1 linha (${lp.text?.h ?? '?'} px)${lp.outside.length ? ` — fora: ${lp.outside.join(', ')}` : ''}`,
  );
  const at2 = lp.buttons.find((b) => b.id === 'speech-speaker-2');
  const atLine = lp.buttons.find((b) => b.id === 'speech-new-line');
  const before2 = await docState(p2);
  // toque nas coordenadas medidas (sem rolar nada) — e o ponto é mesmo o botão
  const chipHit = at2 ? await hitIs(p2, at2.center, 'speech-speaker-2') : false;
  if (at2) await p2.touchscreen.tap(at2.center.x, at2.center.y);
  await p2.waitForTimeout(300);
  const afterChip = await docState(p2);
  g['speakerAfterTap'] = afterChip.speaker[lines[0] as string];
  check(chipHit && afterChip.speaker[lines[0] as string] === 'Beto', 'G: tocar no Beto troca o falante da fala');
  const lineHit = atLine ? await hitIs(p2, atLine.center, 'speech-new-line') : false;
  if (atLine) await p2.touchscreen.tap(atLine.center.x, atLine.center.y);
  await p2.waitForTimeout(400);
  const afterLine = await docState(p2);
  g['slidesBefore'] = before2.order.length;
  g['slidesAfter'] = afterLine.order.length;
  check(
    lineHit &&
      afterLine.order.length === before2.order.length + 1 &&
      afterLine.order.indexOf(afterLine.selection ?? '') === afterLine.order.indexOf(lines[0] as string) + 1,
    'G: tocar em Nova Fala cria a fala logo depois',
  );
  await p2.screenshot({ path: join(outDir, 'G-phone-800x360.png') });
  const phoneProblems = seen2.filter((p) => !OPTIONAL.test(p));
  g['problems'] = phoneProblems;
  check(phoneProblems.length === 0, `G/H: 0 erros de console/HTTP no "celular" (${phoneProblems.join(' | ')})`);
  report['G_phone'] = g;
  await phone.close();

  // H. texto interno no build
  const internal = editor.outDir ? scanBuild(editor.outDir) : [];
  report['internalText'] = internal;
  check(internal.length === 0, `H: nada de texto interno no JS do build (${internal.join(' | ')})`);
  report['loadAfter'] = await machineLoad();
} finally {
  await browser.close();
  await editor.close();
  rmSync(projectsRoot, { recursive: true, force: true });
}

report['problems_all'] = problems;
report['ok'] = problems.length === 0;
writeFileSync(join(outDir, 'E15.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log(problems.length ? `\nE15: ${problems.length} problema(s).` : '\nE15: tudo certo.');
process.exit(problems.length ? 1 : 0);
