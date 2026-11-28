// @vitest-environment node
/**
 * "Arquivo › Atualizar do roteiro" (F8.03c) de ponta a ponta no MICROSOFT EDGE (`channel: 'msedge'`) com o BUILD DE
 * PRODUÇÃO do editor numa pasta temporária e o servidor do lançador na porta própria da tarefa (6410). Roteiro
 * SINTÉTICO (inventado), projeto gerado pela CLI com `--integrar` (os travamentos de IDs, como o autor faz):
 *
 *   abrir o projeto gerado → a barra de status diz "Gerado do roteiro · em migração" → mexer na posição da ANA (setas,
 *   SEM salvar) → editar a fala no `.vnr` no disco → Arquivo › Atualizar do roteiro (a pasta escrita no campo) → o
 *   editor salva, o servidor gera, o editor RECARREGA: a fala nova aparece e a posição ficou; a CLI depois não regrava
 *   nada (mesmos bytes); com uma integração da CLI segurando a trava → a mensagem "O roteiro está sendo gerado agora";
 *   campo e botão ≥ 44 px; 0 erro de console/página/HTTP.
 *
 * Demora (build ~1–2 min): só roda com `VNBOBO_E2E_EDGE=1` (`npx vitest run --project editor
 * test/screenplay-edge.test.ts`). Grava o relatório em `local/.cache/f8e/F8.03c/edge.json` quando há `local/`.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Page } from 'playwright-core';
import sharp from 'sharp';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { main } from '@vnbobo/cli';
import { acquireFolderLock } from '@vnbobo/cli/screenplay';
import { launchEdge, REPO_ROOT, waitOpened, watchProblems } from '../e2e/support.ts';
import { startLauncher } from '../launcher/server.ts';
import { editorConfig } from '../vite.config.ts';

const RUN = process.env['VNBOBO_E2E_EDGE'] === '1';
const PORT = 6410;
const EDITOR_DIR = join(import.meta.dirname, '..');
const quiet = { out: (): void => undefined, err: (): void => undefined };
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');
const SCENE =
  '@cena sala\n@fundo fundo_sala\n@entra ANA expr=neutra em=esquerda\nANA: Bom dia.\nANA: Tudo certo por aqui.\n';

async function png(path: string, w: number, h: number, seed: number, alpha: boolean): Promise<void> {
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    px[i * 4] = (i * seed) % 251;
    px[i * 4 + 1] = (i >> 3) % 253;
    px[i * 4 + 2] = (seed * 40) % 256;
    px[i * 4 + 3] = alpha && i % w < w / 4 ? 0 : 255;
  }
  mkdirSync(join(path, '..'), { recursive: true });
  await sharp(px, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toFile(path);
}

function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[relative(dir, p).split('\\').join('/')] = sha(readFileSync(p));
    }
  };
  walk(dir);
  return out;
}

const st = <T>(page: Page, fn: string, arg?: unknown): Promise<T> =>
  page.evaluate(
    ({ f, a }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return JSON.parse(JSON.stringify(new Function('s', 'a', `return (${f})(s, a);`)(s, a) ?? null)) as unknown;
    },
    { f: fn, a: arg },
  ) as Promise<T>;

/** A ANA no 1º slide do documento aberto (id, x) e os textos de todas as falas. */
const docView = (page: Page) =>
  st<{ ana: { id: string; x: number; slide: string } | null; texts: string }>(
    page,
    `(s) => {
      const slides = Object.values(s.doc.slides);
      const owner = slides.find((sl) => sl.objects.some((x) => x.name === 'Ana'));
      const o = owner ? owner.objects.find((x) => x.name === 'Ana') : null;
      return { ana: o ? { id: o.id, x: o.x, slide: owner.id } : null, texts: JSON.stringify(slides) };
    }`,
  );

describe.skipIf(!RUN)('Atualizar do roteiro no Edge (build de produção)', () => {
  it(
    'abrir gerado → mexer na posição → editar o .vnr → Atualizar do roteiro → fala nova e posição mantida; trava → mensagem',
    { timeout: 900_000 },
    async () => {
      const report: Record<string, unknown> = {};
      const root = mkdtempSync(join(tmpdir(), 'vnbobo-f803c-edge-'));
      const folder = join(root, 'roteiro');
      const projects = join(root, 'projetos');
      const cache = join(root, 'cache');
      const dist = join(root, 'dist');
      try {
        // --- o roteiro sintético e o projeto gerado pela CLI (com os travamentos) ---------------------------------
        await png(join(folder, 'imagens', 'fundo_sala.png'), 192, 108, 3, false);
        await png(join(folder, 'imagens', 'ana_neutra.png'), 80, 160, 5, true);
        const img = (f: string): string => sha(readFileSync(join(folder, f)));
        writeFileSync(
          join(folder, 'roteiro.json'),
          JSON.stringify({
            projeto: { id: 'teste-editor', titulo: 'Teste do editor' },
            capitulos: [{ id: 'cap1', titulo: 'Um', cenas: ['cap1/sala.vnr'] }],
          }),
        );
        writeFileSync(
          join(folder, 'elenco.json'),
          JSON.stringify({
            personagens: { ANA: { nome: 'Ana', cor: '#C8A2C8', lado: 'left', sprites: { neutra: 'ana_neutra' } } },
          }),
        );
        writeFileSync(
          join(folder, 'catalogo.json'),
          JSON.stringify({
            formato: 'catalogo/0',
            imagens: {
              fundo_sala: {
                arquivo: 'imagens/fundo_sala.png',
                largura: 192,
                altura: 108,
                alfa: false,
                sha256: img('imagens/fundo_sala.png'),
              },
              ana_neutra: {
                arquivo: 'imagens/ana_neutra.png',
                largura: 80,
                altura: 160,
                alfa: true,
                sha256: img('imagens/ana_neutra.png'),
              },
            },
          }),
        );
        mkdirSync(join(folder, 'cap1'), { recursive: true });
        writeFileSync(join(folder, 'cap1', 'sala.vnr'), SCENE);
        const project = join(projects, 'gerado');
        expect(await main(['roteiro', folder, '--dir', project, '--cache', cache, '--integrar'], quiet)).toBe(0);

        // --- o editor de produção + o servidor do lançador na porta da tarefa ----------------------------------------
        const t0 = performance.now();
        const cfg = editorConfig({ outDir: dist });
        await build({
          ...cfg,
          build: { ...cfg.build, sourcemap: false },
          configFile: false,
          root: EDITOR_DIR,
          logLevel: 'warn',
        });
        report['buildMs'] = Math.round(performance.now() - t0);
        // o compilador do roteiro NÃO vai para o navegador
        const js = readdirSync(join(dist, 'assets')).filter((f) => f.endsWith('.js'));
        const leaks = js.filter((f) =>
          /compileScreenplay|ROTEIRO v0|roteiro\.catalogo/.test(readFileSync(join(dist, 'assets', f), 'utf8')),
        );
        expect(leaks).toEqual([]);
        const launcher = await startLauncher({
          dist,
          projectsDir: projects,
          cacheDir: join(root, 'cache-servidor'),
          port: PORT,
          log: () => undefined,
          // as rotas recolhidas de dev/*-route.ts, como no repositório (inclusive esta)
          routeFiles: true,
        });
        const browser = await launchEdge();
        try {
          const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
          const problems = watchProblems(page);
          await page.goto(launcher.url);
          await page.getByTestId('backstage-open').click();
          const card = page.getByTestId('project-local-gerado');
          await card.waitFor({ timeout: 60_000 });
          // plantão (pedido 2): o cartão diz que o projeto é GERADO do roteiro (não "importado")
          report['cardText'] = await card.textContent();
          expect(report['cardText']).toContain('gerado do roteiro, em migração');
          await card.getByRole('button', { name: 'Abrir' }).first().click();
          await waitOpened(page);
          await page.getByTestId('screenplay-status').waitFor({ timeout: 30_000 });
          report['statusText'] = await page.getByTestId('screenplay-status').textContent();
          // plantão (pedidos 2 e 3): Arquivo › Informações com o texto do GERADO; a página do roteiro na coluna (when)
          await page.getByTestId('file-tab').click();
          await page.getByText('gerado a partir de um roteiro em texto', { exact: false }).first().waitFor();
          await page.getByTestId('backstage-page-screenplay.update').waitFor({ timeout: 30_000 });
          await page.keyboard.press('Escape');
          await page.getByTestId('screenplay-status').waitFor({ timeout: 30_000 });

          // --- mexer na posição da ANA (setas: 5 × 2 pt), sem salvar ------------------------------------------------
          const before = await docView(page);
          expect(before.ana).not.toBeNull();
          await st(
            page,
            `(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: [a.id] }); s.setView({ focus: 'canvas' }); }`,
            before.ana,
          );
          await page.waitForTimeout(500);
          await page.evaluate(() =>
            document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')?.focus({ preventScroll: true }),
          );
          for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
          await page.waitForTimeout(300);
          const moved = await docView(page);
          expect(moved.ana!.x).toBeCloseTo(before.ana!.x + 10, 5);
          report['x'] = { before: before.ana!.x, moved: moved.ana!.x };

          // --- editar a fala no disco ----------------------------------------------------------------------------------
          writeFileSync(
            join(folder, 'cap1', 'sala.vnr'),
            SCENE.replace('ANA: Bom dia.', 'ANA: Boa noite, que surpresa!'),
          );

          // --- Atualizar do roteiro pela Pesquisar comandos (file.screenplayUpdate abre a página do Arquivo) ------------
          await page.locator('[data-testid="command-search"] input').click();
          await page.keyboard.type('Atualizar do roteiro');
          await page.waitForTimeout(300);
          await page.keyboard.press('Enter');
          const input = page.getByTestId('screenplay-folder');
          await input.waitFor({ timeout: 30_000 });
          await page.getByTestId('screenplay-dirty-note').waitFor({ timeout: 10_000 });
          await input.fill(folder);
          const button = page.getByTestId('screenplay-update');
          const sizes = {
            input: (await input.boundingBox())?.height ?? 0,
            button: (await button.boundingBox())?.height ?? 0,
          };
          report['touchPx'] = sizes;
          expect(sizes.input).toBeGreaterThanOrEqual(44);
          expect(sizes.button).toBeGreaterThanOrEqual(44);
          const t1 = performance.now();
          await page.evaluate(() => {
            (window as unknown as { __vnboboEditor: { opened: unknown } }).__vnboboEditor.opened = null;
          });
          await button.click();
          // a atualização que deu certo RECARREGA o projeto (o Arquivo fecha): espera o relatório de abertura novo
          await waitOpened(page);
          report['updateMs'] = Math.round(performance.now() - t1);
          const messages = await st<string[]>(page, '(s) => s.messages.map((m) => m.level + ": " + m.text)');
          report['messages'] = messages;
          expect(messages.some((m) => m.startsWith('info: Projeto atualizado do roteiro'))).toBe(true);
          expect(messages.join('\n')).toContain('Seus ajustes feitos aqui foram mantidos (1)');
          const after = await docView(page);
          expect(after.texts).toContain('Boa noite, que surpresa!');
          expect(after.texts).not.toContain('Bom dia.');
          expect(after.ana?.id).toBe(before.ana!.id);
          expect(after.ana?.x).toBeCloseTo(moved.ana!.x, 5);
          expect(await st<boolean>(page, '(s) => s.isDirty()')).toBe(false);
          await page
            .screenshot({ path: join(REPO_ROOT, 'local', '.cache', 'f8e', 'F8.03c', 'depois.png') })
            .catch(() => undefined);
          // voltando ao Arquivo › Atualizar do roteiro, o resultado está lá (e a pasta, lembrada pelo servidor)
          await page.getByTestId('file-tab').click();
          await page.getByTestId('backstage-page-screenplay.update').click();
          const result = page.getByTestId('screenplay-result');
          await result.waitFor({ timeout: 30_000 });
          report['resultText'] = await result.textContent();
          expect((await result.textContent()) ?? '').toContain('Projeto atualizado');
          await page.waitForFunction(
            (f) =>
              (document.querySelector('[data-testid="screenplay-folder"]') as HTMLInputElement | null)?.value === f,
            folder,
            { timeout: 30_000 },
          );

          // --- = CLI: gerar pela CLI agora não muda nenhum byte --------------------------------------------------------
          const snap = tree(project);
          const copy = join(root, 'copia-cli');
          cpSync(project, copy, { recursive: true });
          expect(await main(['roteiro', folder, '--dir', copy, '--cache', cache], quiet)).toBe(0);
          expect(tree(copy)).toEqual(snap);
          report['files'] = Object.keys(snap).length;

          // --- a trava: uma integração da CLI segurando .roteiro.lock → mensagem --------------------------------------
          const release = await acquireFolderLock(folder, { agent: 'outra-integracao', waitMs: 0 });
          try {
            const t2 = performance.now();
            await page.getByTestId('screenplay-update').click();
            await page.getByText('O roteiro está sendo gerado agora').waitFor({ timeout: 60_000 });
            report['busyMs'] = Math.round(performance.now() - t2);
            expect((await page.getByTestId('screenplay-result').textContent()) ?? '').toContain('outra-integracao');
          } finally {
            release();
          }
          expect(tree(project)).toEqual(snap);
          report['problems'] = problems;
          expect(problems).toEqual([]);
        } finally {
          await browser.close();
          await launcher.close();
        }
      } finally {
        const out = join(REPO_ROOT, 'local', '.cache', 'f8e', 'F8.03c');
        if (existsSync(join(REPO_ROOT, 'local'))) {
          mkdirSync(out, { recursive: true });
          writeFileSync(join(out, 'edge.json'), `${JSON.stringify(report, null, 2)}\n`);
        }
        console.log(`F8.03c Edge: ${JSON.stringify(report)}`);
        rmSync(root, { recursive: true, force: true });
      }
    },
  );
});
