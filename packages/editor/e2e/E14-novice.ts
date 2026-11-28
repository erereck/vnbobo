/**
 * As 5 TAREFAS DO TESTE COM PESSOAS (PLANO_F4 E14) ROTEIRIZADAS COMO NOVATOS — o Erick e o amigo do JANTAR não estão
 * disponíveis nesta rodada, então o roteiro faz o que um novato faria SÓ PELA FAIXA E PELOS MENUS (mouse; teclado só
 * para DIGITAR texto — nenhum atalho), no BUILD DE PRODUÇÃO, num projeto novo numa pasta temporária, CONTANDO os cliques
 * (contador dentro da página — `E14-lib.ts`) e o tempo:
 *
 * | # | Tarefa | Amigo do JANTAR (mouse, faixa) | Erick (mouse, menus de contexto e aba Fala) |
 * |---|---|---|---|
 * | 1 | criar o projeto | tela inicial › Novo › Novela visual › nome › Criar | idem (o lançador/pacote abre a MESMA tela — `E14-portable.ts`) |
 * | 2 | uma fala nova | Jogo › Fala › Nova Fala, digitar, Jogo › Fala › Falante ▾ › Beto | aba Fala › botão Nova Fala, digitar, botão "Beto" da aba |
 * | 3 | uma escolha | Página Inicial › Novo Slide; Inserir › Formas › Retângulo ×2 (digitar o rótulo); Inserir › Link › slide › OK ×2 | no slide de escolha do modelo: botão direito no botão › Link… › slide › OK (×2) |
 * | 4 | a música | Inserir › Áudio (arquivo) → Reprodução › Reproduzir em Segundo Plano › último slide › OK | idem |
 * | 5 | testar no celular | Apresentação de Slides › Ver como Celular (fechar pelo ✕) e › Jogar no Celular (o "celular" abre o endereço do QR) | Apresentação de Slides › Do Começo (cliques no palco, fechar pelo ✕) e › Jogar no Celular |
 *
 * Para cada tarefa: cliques, teclas de comando (tem de ser 0 — "só faixa e menus"), caracteres digitados, tempo do
 * roteiro e um TEMPO ESTIMADO DE NOVATO pelo modelo KLM (Card, Moran & Newell: 1,1 s apontar + 0,2 s clicar por
 * clique, 0,28 s por caractere de um digitador médio, 1,35 s de "pensar" por passo de interface) — não substitui a
 * pessoa: o teste de verdade fica para o Erick aplicar (`docs/TESTE_COM_PESSOAS.md`), com o mesmo roteiro.
 *
 * Uso: `node packages/editor/e2e/E14-novice.ts [--headed] [--run <n>]`. Saída `local/.cache/editor/E14/novice-<n>.json`.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  actionCount,
  clickThumb,
  dragOnStage,
  E14_OUT,
  installCounter,
  makeWav,
  OPTIONAL_404,
  pickInLinkDialog,
  projectJson,
  Report,
  ribbonCommand,
  ribbonTab,
  slideIds,
  slideJson,
  st,
  visible,
  waitStage,
  type Json,
} from './E14-lib.ts';
import { ANDROID } from './E14-lib.ts';
import { FOREGROUND_ARGS, launchEdge, REPO_ROOT, startEditor, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUN = args.indexOf('--run') >= 0 ? (args[args.indexOf('--run') + 1] ?? '1') : '1';
const NAME = `novice-${RUN}`;
const report = new Report(NAME);

type Persona = 'amigo' | 'erick';
interface TaskResult {
  task: string;
  path: string;
  clicks: number;
  commandKeys: string[];
  chars: number;
  steps: number;
  ms: number;
  klmSeconds: number;
  ok: boolean;
  detail?: unknown;
}

/** KLM: 1,3 s por clique (apontar + clicar), 0,28 s por caractere, 1,35 s de preparo mental por passo. */
const klm = (clicks: number, chars: number, steps: number): number =>
  Math.round((clicks * 1.3 + chars * 0.28 + steps * 1.35) * 10) / 10;

async function measure(
  page: Page,
  task: string,
  path: string,
  steps: number,
  fn: () => Promise<{ ok: boolean; chars: number; detail?: unknown }>,
): Promise<TaskResult> {
  const a = await actionCount(page);
  const t0 = performance.now();
  let res: { ok: boolean; chars: number; detail?: unknown };
  try {
    res = await fn();
  } catch (e) {
    res = { ok: false, chars: 0, detail: (e as Error).message.split('\n')[0] };
    await page
      .screenshot({ path: join(E14_OUT, `${NAME}-falha-${task.replace(/\W+/g, '-')}.png`) })
      .catch(() => undefined);
  }
  const ms = Math.round(performance.now() - t0);
  const b = await actionCount(page);
  const log = b.log.slice(a.log.length);
  const clicks = log.filter((k) => k === 'clique' || k === 'botão direito' || k === 'toque').length;
  const commandKeys = log.filter((k) => k !== 'clique' && k !== 'botão direito' && k !== 'toque');
  return {
    task,
    path,
    clicks,
    commandKeys,
    chars: res.chars,
    steps,
    ms,
    klmSeconds: klm(clicks, res.chars, steps),
    ok: res.ok,
    ...(res.detail !== undefined ? { detail: res.detail } : {}),
  };
}

/** Janela de um laptop de 1366 × 768 (a área útil do Edge, medida pelo verificador da W7) e a de mesa do roteiro. */
/**
 * A FALA de um slide como a pessoa vê: na camada de VN (V03 — o "Novela visual" do Novo projeto) o texto é `line.runs`
 * e o nome é o do personagem (ou `line.name`); na Fala v0, o texto da caixa e da etiqueta (`role`).
 */
async function speechOf(page: Page, slide: string): Promise<{ label: string; text: string }> {
  return st(
    page,
    `(s, id) => {
      const x = s.doc.slides[id];
      if (x?.line) {
        const c = s.doc.project.characters.find((k) => k.id === x.line.speaker);
        return { label: x.line.name ?? c?.name ?? '', text: x.line.runs.map((r) => r.text).join('') };
      }
      const plain = (o) => (o?.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('');
      const objs = x?.objects ?? [];
      return {
        label: plain(objs.find((o) => o.text?.role === 'speaker')),
        text: plain(objs.find((o) => o.text?.role === 'dialogue')),
      };
    }`,
    slide,
  );
}

/** A caixa de fala do slide no palco: a da Fala v0 (`role`) ou a vaga `dialogue` do layout (camada de VN). */
async function dialogueBox(page: Page, slide: string): Promise<string | null> {
  return st(
    page,
    `(s, id) => {
      const x = s.doc.slides[id];
      const own = (x?.objects ?? []).find((o) => o.text?.role === 'dialogue');
      if (own) return own.id;
      for (const l of s.doc.project.layouts ?? []) {
        const slot = (l.slots ?? []).find((k) => k.role === 'dialogue');
        if (slot) return slot.object;
      }
      return null;
    }`,
    slide,
  );
}

const LAPTOP = { width: 1340, height: 675 };
const DESKTOP = { width: 1366, height: 768 };

interface MenuFit {
  items: number;
  /** Itens esmaecidos (o que não vale para o objeto deveria SUMIR, como no PowerPoint). */
  disabled: string[];
  scrollHeight: number;
  clientHeight: number;
  viewportHeight: number;
  /** Topo e base do menu na tela (px). */
  top: number;
  bottom: number;
  /** O menu inteiro cabe sem rolar (e dentro da janela). */
  fits: boolean;
  /** O item procurado está inteiro na tela sem rolar. */
  targetVisible: boolean;
}

/** Mede o menu de contexto aberto (cabe sem rolar? o item `target` está à vista?). */
async function menuFit(page: Page, target: string): Promise<MenuFit> {
  await page.locator('[data-context-menu="object"] [role="menuitem"]').first().waitFor();
  await page.waitForTimeout(150);
  return page.evaluate((want) => {
    const pop = document.querySelector<HTMLElement>('[data-context-menu="object"]')!;
    const items = [...pop.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    // só conta quem ROLA de verdade (overflow auto/scroll): um rótulo com reticências também tem scrollHeight maior
    const scroller = [pop, ...pop.querySelectorAll<HTMLElement>('*')].find(
      (e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1,
    );
    const box = pop.getBoundingClientRect();
    const it = items.find((i) => (i.textContent ?? '').startsWith(want));
    const r = it?.getBoundingClientRect();
    return {
      items: items.length,
      disabled: items
        .filter((i) => i.getAttribute('aria-disabled') === 'true')
        .map((i) => i.getAttribute('data-command') ?? i.textContent ?? ''),
      scrollHeight: pop.scrollHeight,
      clientHeight: pop.clientHeight,
      viewportHeight: window.innerHeight,
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      fits: !scroller && box.top >= 0 && box.bottom <= window.innerHeight,
      targetVisible: !!r && r.top >= 0 && r.bottom <= window.innerHeight,
    };
  }, target);
}

/** Digita como uma pessoa (o contador não conta texto). */
async function type(page: Page, text: string): Promise<number> {
  await page.keyboard.type(text, { delay: 5 });
  return text.length;
}

/** Fecha a prévia pelo ✕ (sem Esc) e espera o editor voltar. */
async function closePreviewByMouse(page: Page): Promise<void> {
  await page.locator('[data-testid="preview-close"]').click();
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
}

/** Jogar no Celular: abre o painel pela faixa, o "celular" (Android emulado) abre o endereço do QR. */
async function phoneTest(browser: Browser, page: Page): Promise<{ ok: boolean; detail: unknown }> {
  await ribbonCommand(page, 'Apresentação de Slides', 'show.phone');
  const urlText = await page.locator('[data-testid="phone-url"]').textContent({ timeout: 60_000 });
  const qr = await page.locator('[data-testid="phone-qr"]').count();
  // a música recém-inserida ainda não foi gravada: a janela avisa e o novato clica em "Salvar agora"
  const notice = page.locator('[data-testid="phone-unsaved-media"]');
  const unsavedNotice = (await notice.count()) > 0;
  if (unsavedNotice) {
    await notice.getByRole('button', { name: 'Salvar agora' }).click();
    await page.waitForFunction(
      () =>
        !(
          window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } }
        ).__vnboboEditor.store
          .getState()
          .isDirty(),
      null,
      { timeout: 60_000 },
    );
    await notice.waitFor({ state: 'detached', timeout: 10_000 });
  }
  const phone = await browser.newContext(ANDROID);
  const p2 = await phone.newPage();
  const probs = watchProblems(p2);
  await p2.goto(urlText ?? 'about:blank');
  await p2.waitForFunction(() => (window as unknown as { __vnbobo?: unknown }).__vnbobo !== undefined, null, {
    timeout: 30_000,
  });
  await p2.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
  await p2.touchscreen.tap(400, 180); // "Toque para jogar"
  await p2.waitForTimeout(1200);
  const slide = await p2.evaluate(() =>
    (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide(),
  );
  const connected = await page
    .waitForSelector('[data-testid="phone-status"][data-phones="1"]', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  await p2.screenshot({ path: join(E14_OUT, `${NAME}-celular.png`) });
  await phone.close();
  await page.locator('[data-testid="phone-close"]').click();
  return {
    ok: !!urlText && qr > 0 && !!slide && connected && probs.length === 0,
    detail: { qr, unsavedNotice, slide, connected, problems: probs.slice(0, 4) },
  };
}

async function persona(browser: Browser, base: string, who: Persona, wavPath: string): Promise<TaskResult[]> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await installCounter(page);
  const out: TaskResult[] = [];
  const projectName = who === 'amigo' ? 'Novela do Amigo' : 'Novela do Erick';

  // 1. criar o projeto
  out.push(
    await measure(
      page,
      '1 criar o projeto',
      'tela inicial › Novo › Novela visual › Nome do jogo › Criar',
      4,
      async () => {
        await page.getByTestId('backstage-new').click();
        await page.getByTestId('template-novela-visual').click();
        await page.getByLabel('Nome do jogo').click();
        const chars = await type(page, projectName);
        await page.getByTestId('create-project').click();
        const opened = await waitOpened(page);
        // o nome digitado TROCA o sugerido (antes emendava: "Minha novelaNovela do Amigo" — verificador da W7)
        const title = await st<string>(page, '(s) => s.doc.project.title');
        return { ok: opened.ok && title === projectName, chars, detail: { title } };
      },
    ),
  );

  // 2. uma fala nova (depois da "Segunda fala")
  out.push(
    await measure(
      page,
      '2 uma fala nova',
      who === 'amigo'
        ? 'miniatura › Jogo › Fala › Nova Fala › digitar › Jogo › Fala › Falante ▾ › Beto'
        : 'miniatura › aba Fala › Nova Fala › digitar › botão "Beto" da aba',
      who === 'amigo' ? 5 : 4,
      async () => {
        await clickThumb(page, 'cap1.s3');
        const before = (await slideIds(page)).length;
        if (who === 'amigo') {
          await ribbonCommand(page, 'Jogo', 'speech.newLine');
        } else {
          await page.getByRole('tab', { name: 'Fala' }).click();
          await page.getByTestId('speech-new-line').click();
        }
        await page.getByTestId('speech-text').waitFor();
        await page.getByTestId('speech-text').click();
        const chars = await type(page, 'Beto: e se a gente fizer uma escolha agora?');
        if (who === 'amigo') {
          await ribbonTab(page, 'Jogo');
          await visible(page, '[data-control="speech.speaker"]').click();
          await page.getByRole('menuitem', { name: /^Beto/ }).click();
        } else {
          await page.getByTestId('speech-speaker-2').click();
        }
        await page.waitForTimeout(700);
        const created = await st<string>(page, '(s) => s.selection.slide');
        const { label, text } = await speechOf(page, created);
        return {
          ok: (await slideIds(page)).length === before + 1 && label === 'Beto' && text.startsWith('Beto: e se'),
          chars,
          detail: { label, text: text.slice(0, 40) },
        };
      },
    ),
  );

  // 3. uma escolha
  out.push(
    await measure(
      page,
      '3 uma escolha',
      who === 'amigo'
        ? 'Página Inicial › Novo Slide; Inserir › Formas › Retângulo (arrastar, digitar) › Inserir › Link › slide › OK; idem'
        : 'slide de escolha › botão direito no botão › Link… › slide › OK; idem no outro',
      who === 'amigo' ? 10 : 6,
      async () => {
        let chars = 0;
        if (who === 'amigo') {
          const fala = await st<string>(page, '(s) => s.selection.slide');
          await ribbonCommand(page, 'Página Inicial', 'slide.new');
          const slide = await st<string>(page, '(s) => s.selection.slide');
          await waitStage(page, slide);
          const shapes: string[] = [];
          for (const [a, b, label, dest] of [
            [[180, 220], [430, 300], 'Ir à praia', 'cap1.s5'],
            [[530, 220], [780, 300], 'Ficar em casa', fala],
          ] as const) {
            await ribbonTab(page, 'Inserir');
            await visible(page, '[data-control="insert.shapes"]').click();
            await page.locator('[data-shape="rect"]').first().click();
            await dragOnStage(page, a as unknown as [number, number], b as unknown as [number, number]);
            const id = await st<string>(page, '(s) => s.selection.objects[0]');
            shapes.push(id);
            chars += await type(page, label);
            await page.waitForTimeout(600);
            // sair do texto clicando na forma de novo (sem Esc) não é preciso: o Link da faixa age na forma/no texto
            await ribbonCommand(page, 'Inserir', 'insert.link');
            await pickInLinkDialog(page, { slide: dest });
          }
          const sj = await slideJson(page, slide);
          const objs = sj['objects'] as Json[];
          const navs = shapes.map(
            (id) =>
              JSON.stringify((objs.find((o) => o['id'] === id)?.['on'] as Json | undefined)?.['click'] ?? null) ||
              JSON.stringify(
                ((objs.find((o) => o['id'] === id)?.['text'] as Json | undefined)?.['paragraphs'] as unknown[]) ?? null,
              ),
          );
          const linked = JSON.stringify(sj).includes('"cap1.s5"') && JSON.stringify(sj).includes(`"${fala}"`);
          return {
            ok: linked && !(sj['advance'] as Json | undefined)?.['tapAnywhere'],
            chars,
            detail: { slide, navs, advance: sj['advance'] },
          };
        }
        await clickThumb(page, 'cap1.s4');
        const objs = (await slideJson(page, 'cap1.s4'))['objects'] as Json[];
        const park = objs.find((o) => o['name'] === 'Ir ao parque')?.['id'] as string;
        const again = objs.find((o) => o['name'] === 'Ouvir de novo')?.['id'] as string;
        const fala = (await slideIds(page))[(await slideIds(page)).indexOf('cap1.s3') + 1] as string;
        // a área útil de um laptop de 1366 × 768 (o Edge com a barra de tarefas): o menu de uma forma tem de CABER —
        // tinha 24 itens e rolava, com o Editar Link… abaixo da dobra (verificador da W7)
        await page.setViewportSize(LAPTOP);
        await page.waitForTimeout(300);
        const menus: MenuFit[] = [];
        for (const [id, dest, item] of [
          [again, fala, /^Editar Link/],
          [park, 'cap1.s5', /^Editar Link/],
        ] as const) {
          const box = await page
            .locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`)
            .first()
            .boundingBox();
          await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2, { button: 'right' });
          menus.push(await menuFit(page, 'Editar Link…'));
          await page.getByRole('menuitem', { name: item }).click();
          await pickInLinkDialog(page, { slide: dest });
        }
        await page.setViewportSize(DESKTOP);
        // esmaecido só o Colar sem nada copiado (como no PowerPoint); o resto que não vale para a forma SOME
        const fits = menus.every((m) => m.fits && m.targetVisible && m.disabled.every((c) => c === 'clipboard.paste'));
        const after = (await slideJson(page, 'cap1.s4'))['objects'] as Json[];
        const nav = (id: string): string =>
          JSON.stringify((after.find((o) => o['id'] === id)?.['on'] as Json)['click']);
        return {
          ok:
            nav(again) === JSON.stringify([{ do: 'goto', slide: fala }]) &&
            nav(park) === JSON.stringify([{ do: 'goto', slide: 'cap1.s5' }]) &&
            fits,
          chars,
          detail: { again: nav(again), park: nav(park), menus },
        };
      },
    ),
  );

  // 3'. (conferência, fora das tarefas contadas) o menu do botão direito da CAIXA DE FALA — a forma de texto com mais
  // itens (Editar Texto, ajuste do texto, Marcar como Caixa de Fala/Nome do Falante, Link…) — cabe no laptop
  if (who === 'erick') {
    await page.setViewportSize(LAPTOP);
    await clickThumb(page, 'cap1.s2');
    const caixa = (await dialogueBox(page, 'cap1.s2')) as string;
    const b = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${caixa}"]`).first().boundingBox();
    await page.mouse.click(b!.x + b!.width / 2, b!.y + b!.height / 2, { button: 'right' });
    const fit = await menuFit(page, 'Formatar Forma');
    await page.keyboard.press('Escape');
    await page.setViewportSize(DESKTOP);
    report.set('menuFit-caixa-de-fala', fit);
    report.check(
      fit.fits && fit.targetVisible && fit.disabled.every((c) => c === 'clipboard.paste'),
      `menu do botão direito da caixa de fala a ${LAPTOP.width} × ${LAPTOP.height}: ${fit.items} itens, ${fit.scrollHeight} px, sem rolar (antes 24 itens, 964 px)`,
      fit,
    );
  }

  // 4. a música
  out.push(
    await measure(
      page,
      '4 a música',
      'miniatura › Inserir › Áudio › arquivo › Reprodução › Reproduzir em Segundo Plano › último slide › OK',
      5,
      async () => {
        await clickThumb(page, 'cap1.s2');
        await ribbonTab(page, 'Inserir');
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'),
          visible(page, '[data-command="insert.audio"]').click(),
        ]);
        await chooser.setFiles(wavPath);
        await page
          .locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Reprodução' })
          .first()
          .waitFor({ timeout: 30_000 });
        await ribbonCommand(page, 'Reprodução', 'playback.background');
        const dialog = page.getByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
        await dialog.waitFor();
        const all = await slideIds(page);
        await dialog.locator(`[role="option"][data-slide="${all[all.length - 1]}"]`).click();
        await dialog.getByRole('button', { name: 'OK' }).click();
        await dialog.waitFor({ state: 'detached' });
        const tracks = (await projectJson(page))['tracks'] as Json[];
        const last = await slideJson(page, all[all.length - 1] as string);
        return {
          ok: tracks.length === 1 && !!last['bgm'],
          chars: 0,
          detail: { tracks: tracks.length, bgm: last['bgm'] },
        };
      },
    ),
  );

  // 5. testar no celular
  out.push(
    await measure(
      page,
      '5 testar no celular',
      who === 'amigo'
        ? 'Apresentação de Slides › Ver como Celular › ✕; Apresentação de Slides › Jogar no Celular (QR) › ✕'
        : 'Apresentação de Slides › Do Começo › cliques no palco › ✕; Apresentação de Slides › Jogar no Celular (QR) › ✕',
      who === 'amigo' ? 4 : 5,
      async () => {
        let local: unknown;
        if (who === 'amigo') {
          await clickThumb(page, 'cap1.s4');
          await ribbonCommand(page, 'Apresentação de Slides', 'show.asPhone');
          await page.waitForSelector('[data-testid="preview"][data-phone="1"]', { timeout: 20_000 });
          await page.waitForTimeout(300);
          const w = await page.evaluate(
            () => document.querySelector<HTMLElement>('[data-testid="preview-frame"]')?.clientWidth ?? 0,
          );
          await closePreviewByMouse(page);
          local = { phoneFrameW: w };
        } else {
          await ribbonCommand(page, 'Apresentação de Slides', 'show.fromStart');
          await page.waitForSelector('[data-testid="preview-stage"] .nv-slide', { timeout: 20_000 });
          const b = (await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
          // clica no palco até sair da abertura (o 1º clique pode só completar a animação de entrada do título)
          const at = (): Promise<string | null> =>
            st<string | null>(page, '(s) => (s.view.ext["preview"] && s.view.ext["preview"].at) || null');
          // a prévia já mostra o 1º slide (sem isso o "antes" era null e qualquer slide contava como avanço)
          for (let i = 0; i < 100 && (await at()) === null; i++) await page.waitForTimeout(100);
          const first = await at();
          let clicksToNext = 0;
          while ((await at()) === first && clicksToNext < 6) {
            await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.4);
            clicksToNext++;
            await page.waitForTimeout(500);
          }
          const reached = await at();
          await closePreviewByMouse(page);
          local = { first, reached, clicksToNext };
          if (!first || reached === first) return { ok: false, chars: 0, detail: { local } };
        }
        const phone = await phoneTest(browser, page);
        return { ok: phone.ok, chars: 0, detail: { local, phone: phone.detail } };
      },
    ),
  );
  const problems = seen.filter((p) => !OPTIONAL_404.test(p));
  if (problems.length)
    out.push({
      task: 'erros',
      path: '',
      clicks: 0,
      commandKeys: [],
      chars: 0,
      steps: 0,
      ms: 0,
      klmSeconds: 0,
      ok: false,
      detail: problems.slice(0, 6),
    });
  await page.screenshot({ path: join(E14_OUT, `${NAME}-${who}-fim.png`) });
  await ctx.close();
  return out;
}

const projectsRoot = mkdtempSync(join(tmpdir(), 'vnbobo-e14-novatos-'));
const files = mkdtempSync(join(tmpdir(), 'vnbobo-e14-novatos-files-'));
const wavPath = join(files, 'Música do Capítulo.wav');
writeFileSync(wavPath, makeWav(1200));
// o "Jogar no Celular" com o player EM DIA (o do lançador: `resolvePlayerDist` da CLI — o `packages/player/dist` pode ser
// mais velho que as fontes; desde a V03 o projeto do modelo tem layouts de jogo, que um player antigo recusa)
const { vnboboPaths, resolvePlayerDist } = await import('@vnbobo/cli/site');
const player = await resolvePlayerDist(vnboboPaths(REPO_ROOT), (m) => console.log(m.trim()));
const editor = await startEditor({
  build: true,
  server: { roots: { local: projectsRoot }, playerDist: player.dir },
});
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  for (const who of ['amigo', 'erick'] as const) {
    const results = await persona(browser, editor.base, who, wavPath);
    report.set(who, results);
    for (const r of results) {
      report.check(
        r.ok && r.commandKeys.length === 0,
        `${who} · ${r.task}: ${r.clicks} cliques, ${r.chars} caracteres, ${r.commandKeys.length} atalhos — estimado ${r.klmSeconds} s (roteiro ${r.ms} ms)`,
        r.detail ?? r.commandKeys,
      );
    }
    const total = results.reduce((n, r) => n + r.klmSeconds, 0);
    report.set(`${who}-totalKlmSeconds`, Math.round(total));
  }
} catch (err) {
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  rmSync(projectsRoot, { recursive: true, force: true });
  rmSync(files, { recursive: true, force: true });
}
const out = report.write();
console.log(`\nE14 novatos (${NAME}): ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
