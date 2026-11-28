/**
 * **Publicar ▾** na faixa e **Arquivo › Contas de publicação** (F7, G6 do PLANO_F7 §2.2 — W15, arquiteto do editor da
 * F7), no APP inteiro (happy-dom; projeto SINTÉTICO; rotas FALSAS — `setDeployClient`/`setPublishClient`):
 *
 * - o botão dividido: o BOTÃO é o `game.publish` (nome "Publicar" — o que os roteiros clicam); a SETA abre "Publicar
 *   em" com os 6 destinos (o atual marcado) e "Contas de publicação…"; escolher um destino abre a janela do Publicar
 *   NELE (configurado = vira o lembrado; sem configuração = a configuração) — e NUNCA gera resumo nem envia;
 * - as janelas EMPILHADAS: Publicar → "Contas de publicação…" → Esc / Fechar → volta ao Publicar (aberto, o foco no
 *   link que abriu as contas); o Esc fecha só a de cima (o `aria-hidden` da de baixo é conferido no Edge —
 *   `e2e/F7-D2-publish.ts`: o happy-dom marca a superfície do Fluent sempre);
 * - o ponto `*.backstage.tsx` (`app/backstage/pages.ts`): Arquivo › Contas de publicação com projeto aberto e na tela
 *   inicial; ID repetido = erro; a ordem;
 * - a Pesquisar comandos: os comandos do "Publicar ▾" moram em Jogo › Verificar e Publicar e o controle não aparece
 *   como um 2º "Publicar"; o tamanho pequeno (faixa apertada) é o `SplitButton` com o mesmo botão;
 * - G10: Reimportar do PowerPoint no Acesso Rápido, só "em migração" (correção final da W15: na faixa ele abria uma
 *   coluna nova em Jogo › Projeto);
 * - o foco (correção final da W15): destino sem configuração pelo menu, "Mudar destino ▾ › …" e o "pronto" da pasta
 *   deixam o foco DENTRO da janela (o Esc fecha); as Contas abertas pelo menu devolvem o foco à seta ao fechar.
 *
 * (Na janela do Fluent o happy-dom marca a superfície `aria-hidden`: as consultas dentro dela usam `hidden: true`.)
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SectionFile } from '@vnbobo/format';
import { App } from '../src/app/App.tsx';
import { collectBackstagePages, type BackstagePageDef } from '../src/app/backstage/pages.ts';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { accountsView } from '../src/deploy/accounts.overlay.tsx';
import type { DeployClient } from '../src/deploy/client.ts';
import { setDeployClient } from '../src/deploy/flow.ts';
import type { CredentialMeta, DeploySettings, PublishFile } from '../src/deploy/protocol.ts';
import { PUBLISH_MENU_CONTROL, RIBBON_CONTROLS } from '../src/deploy/publish.ribbon.tsx';
import { DESTINATIONS } from '../src/deploy/targets.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { PublishClient } from '../src/publish/client.ts';
import { publishView, setPublishClient } from '../src/publish/flow.ts';
import type { PublishEvent, PublishResult } from '../src/publish/protocol.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { QUICK_ACCESS, QUICK_ACCESS_WHEN, ribbonItemIds, RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { patchIoView } from '../src/io/view.ts';
import { syntheticProject } from './doc-fixture.ts';
import { fixtureStore, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
const T = 180_000;
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

const META: CredentialMeta = {
  account: 'github:fulano-teste/jogo-teste',
  host: 'github',
  login: 'fulano-teste',
  repo: 'fulano-teste/jogo-teste',
  last4: 'WXYZ',
  expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  scopesOk: true,
  problems: [],
  savedAt: '2026-10-19T00:00:00Z',
};

const FILE: PublishFile = {
  version: 1,
  default: 'gh',
  hideFromSearch: true,
  targets: [
    {
      id: 'gh',
      kind: 'github-pages',
      account: META.account,
      owner: 'fulano-teste',
      repo: 'jogo-teste',
      branch: 'main',
      mode: 'branch',
      history: 'current-only',
      siteUrl: 'https://fulano-teste.github.io/jogo-teste/',
      cname: null,
    },
  ],
};

/** A rota da publicação FALSA: tudo o que chega é anotado; gerar resumo ou enviar daqui é erro do teste. */
function fakeDeploy(): DeployClient & { calls: string[] } {
  const calls: string[] = [];
  let settings: DeploySettings = {
    file: FILE,
    invalid: false,
    problems: [],
    accounts: [META],
    vault: 'dpapi',
    readOnly: false,
  };
  return {
    calls,
    async settings() {
      calls.push('settings');
      return settings;
    },
    async saveSettings(_at, file) {
      calls.push('saveSettings');
      settings = { ...settings, file };
      return settings;
    },
    async accounts() {
      calls.push('accounts');
      return [...settings.accounts];
    },
    async connect() {
      throw new Error('connect não esperado');
    },
    async forget(account) {
      calls.push(`forget:${account}`);
    },
    async plan(_at, targetId) {
      calls.push(`plan:${targetId}`);
      throw new Error('o menu da faixa NÃO gera resumo');
    },
    async commit(_at, planId) {
      calls.push(`commit:${planId}`);
      throw new Error('o menu da faixa NUNCA envia');
    },
    async status() {
      return { busy: null };
    },
  };
}

/** O site gerado (sintético) do build FALSO da pasta. */
const RESULT: PublishResult = {
  outDir: 'C:/sites/sintetico',
  builtAt: '2026-10-21T12:00:00.000Z',
  files: [{ path: 'index.html', size: 2000 }],
  bytes: 2000,
  ms: 10,
  timings: { total: 10 },
  notes: [],
  warnings: [],
  neutralized: [],
  allowed: [],
};

/** A rota do build FALSA: por padrão gerar é erro do teste; `folder` = "Só gerar a pasta" gera o site sintético. */
function fakePublish(opts: { folder?: boolean } = {}): PublishClient {
  return {
    async status() {
      return { outDir: 'C:/sites/sintetico', built: false, readOnly: false, building: false };
    },
    async saves() {
      if (!opts.folder) throw new Error('não');
      return {
        published: false,
        publishedVersion: 1,
        currentVersion: 1,
        removedSlides: 0,
        removedObjects: 0,
        removedVariables: [],
        affectsSaves: false,
        targetVersion: 1,
        sample: { slides: [], objects: [] },
      };
    },
    async build(_t: unknown, onEvent: (e: PublishEvent) => void) {
      if (!opts.folder) throw new Error('build não esperado neste teste');
      const events: PublishEvent[] = [
        { t: 'step', step: 'prepare', label: 'Preparando o projeto' },
        { t: 'done', result: RESULT },
      ];
      for (const e of events) {
        await new Promise((d) => setTimeout(d, 5));
        onEvent(e);
      }
      return events.at(-1)!;
    },
    async zip() {
      throw new Error('não');
    },
    zipUrl: () => '',
    async open() {},
    async serve() {
      return '';
    },
  } as unknown as PublishClient;
}

function devSource() {
  const { project, sections } = syntheticProject();
  const files: Record<string, string> = { 'project.json': JSON.stringify(project) };
  for (const s of JSON.parse(JSON.stringify(sections)) as SectionFile[]) {
    const sec = project.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  const src = createMemorySource({ key: 'sintetico', label: 'sintético', files });
  return { ...src, kind: 'dev' as const, root: 'local' as const, id: 'sintetico' };
}

async function openApp(
  withDoc = true,
  publish: { folder?: boolean } = {},
): Promise<{ store: EditorStore; deploy: ReturnType<typeof fakeDeploy> }> {
  const store = createEditorStore({ newUlid: seqUlid() });
  const deploy = fakeDeploy();
  setDeployClient(store, deploy);
  setPublishClient(store, fakePublish(publish));
  if (!withDoc) {
    render(<App store={store} fetcher={noProjects} />);
    await screen.findByTestId('start-screen');
    return { store, deploy };
  }
  let opened = false;
  render(<App store={store} initial={{ source: devSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: T / 2 });
  await screen.findByTestId('editor-shell');
  return { store, deploy };
}

const phaseOf = (): string | null => screen.queryByTestId('publish-dialog')?.getAttribute('data-phase') ?? null;

/** Jogo › Publicar ▾ (a seta): o menu aberto. */
async function openPublishMenu(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mais opções de Publicar' }));
  return screen.findByRole('menu');
}

beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

describe('Publicar ▾ na faixa (G6)', () => {
  it(
    'o botão é o Publicar de 1 clique; a seta lista os 6 destinos (o atual marcado) e Contas de publicação…',
    async () => {
      await openApp();
      fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
      const ribbonEl = screen.getByTestId('ribbon');
      // o botão de verdade (fora das cópias de medida): `game.publish`, nome "Publicar"
      const main = within(ribbonEl).getByRole('button', { name: 'Publicar' });
      expect(main.getAttribute('data-command')).toBe('game.publish');
      expect(main.closest(`[data-control-slot="${PUBLISH_MENU_CONTROL}"]`)).toBeTruthy();
      const menu = await openPublishMenu();
      const items = within(menu).getAllByRole('menuitem');
      const labels = items.map((i) => i.querySelector('div > div')?.textContent ?? i.textContent);
      expect(labels).toEqual([...DESTINATIONS.map((d) => d.label), 'Contas de publicação…']);
      // o destino lembrado (`publish.json` → `default: gh` = GitHub Pages) está marcado
      await waitFor(() =>
        expect(
          within(menu)
            .getAllByRole('menuitem')
            .find((i) => i.getAttribute('data-destination') === 'github-pages')
            ?.querySelector('svg'),
        ).toBeTruthy(),
      );
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.getAttribute('data-destination') === 'vercel')
          ?.querySelector('svg'),
      ).toBeFalsy();
    },
    T,
  );

  it(
    'escolher um destino abre a janela NELE (configurado = lembrado; sem configuração = a configuração) e nunca envia',
    async () => {
      const { store, deploy } = await openApp();
      // Na Vercel: não configurada → a janela abre na configuração da Vercel
      let menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'vercel')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('setup'));
      expect(publishView(store.getState())).toMatchObject({ open: true, setup: 'vercel' });
      fireEvent.click(
        within(screen.getByTestId('publish-dialog')).getByRole('button', { name: 'Fechar', hidden: true }),
      );
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      // No GitHub Pages: configurado e com a conta deste PC → a janela abre NELE, parada (nada gerado)
      menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'github-pages')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      expect(publishView(store.getState())).toMatchObject({ open: true, destination: 'gh' });
      expect(screen.getByTestId('deploy-destination').getAttribute('data-destination')).toBe('gh');
      expect(deploy.calls.filter((c) => c.startsWith('plan') || c.startsWith('commit'))).toEqual([]);
    },
    T,
  );

  it(
    'Contas de publicação… (menu) e as janelas EMPILHADAS: Publicar → Contas → Esc/Fechar → volta ao Publicar',
    async () => {
      const { store } = await openApp();
      // pelo menu da faixa: a janela das contas sozinha
      let menu = await openPublishMenu();
      fireEvent.click(within(menu).getByRole('menuitem', { name: 'Contas de publicação…' }));
      const alone = await screen.findByTestId('deploy-accounts-dialog');
      expect(await within(alone).findByTestId('deploy-account')).toBeTruthy();
      fireEvent.click(within(alone).getByRole('button', { name: 'Fechar', hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('deploy-accounts-dialog')).toBeNull());

      // empilhadas: a janela do Publicar (num destino) → o link "Contas de publicação…" da barra
      menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'github-pages')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      for (const how of ['Escape', 'Fechar'] as const) {
        const link = screen.getByTestId('deploy-accounts-link');
        act(() => link.focus());
        fireEvent.click(link);
        const top = await screen.findByTestId('deploy-accounts-dialog');
        expect(accountsView(store.getState()).open).toBe(true);
        // as duas janelas na tela; as duas modais no store (os atalhos do documento param)
        expect(screen.getByTestId('publish-dialog')).toBeTruthy();
        expect(store.getState().view.modals).toEqual(
          expect.arrayContaining([
            expect.stringMatching(/^publish\.dialog/),
            expect.stringMatching(/^deploy\.accounts/),
          ]),
        );
        if (how === 'Escape') act(() => void fireEvent.keyDown(top, { key: 'Escape' }));
        else fireEvent.click(within(top).getByRole('button', { name: 'Fechar', hidden: true }));
        await waitFor(() => expect(screen.queryByTestId('deploy-accounts-dialog')).toBeNull());
        // só a de cima fechou: o Publicar continua aberto, no mesmo destino, e volta a ser a janela da vez
        expect(publishView(store.getState())).toMatchObject({ open: true, destination: 'gh' });
        expect(phaseOf()).toBe('idle');
        expect(store.getState().view.modals.some((m) => m.startsWith('deploy.accounts'))).toBe(false);
        expect(store.getState().view.modals.some((m) => m.startsWith('publish.dialog'))).toBe(true);
        // o foco volta ao link que abriu as contas (dentro do Publicar)
        await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('deploy-accounts-link')), {
          timeout: 5_000,
        });
      }
      // o Esc seguinte fecha o Publicar (Cancelar/Fechar da janela de baixo continuam valendo)
      act(() => void fireEvent.keyDown(screen.getByTestId('publish-dialog'), { key: 'Escape' }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
    },
    T,
  );
});

describe('Arquivo › Contas de publicação (ponto *.backstage.tsx)', () => {
  it(
    'com projeto aberto: a página no bloco de baixo da coluna (antes de Opções) com as contas deste PC',
    async () => {
      await openApp();
      fireEvent.click(screen.getByTestId('file-tab'));
      const nav = await screen.findByTestId('backstage-page-deploy.accounts');
      const column = nav.closest('nav')!;
      const order = [...column.querySelectorAll('[data-testid]')].map((e) => e.getAttribute('data-testid'));
      expect(order.indexOf('backstage-page-deploy.accounts')).toBeGreaterThan(order.indexOf('backstage-close'));
      expect(order.indexOf('backstage-page-deploy.accounts')).toBeLessThan(order.indexOf('backstage-options'));
      fireEvent.click(nav);
      expect(nav.getAttribute('aria-current')).toBe('page');
      const page = await screen.findByTestId('backstage-content-deploy.accounts');
      expect(within(page).getByRole('heading', { name: 'Contas de publicação' })).toBeTruthy();
      const line = await within(page).findByTestId('deploy-account');
      expect(line.getAttribute('data-account')).toBe(META.account);
      expect(within(page).getByRole('tab', { name: 'Cloudflare' })).toBeTruthy();
      // NÃO é campo de senha (o mesmo painel da janela)
      expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);
    },
    T,
  );

  it(
    'na tela inicial (sem projeto) a página também está lá — as contas são deste computador',
    async () => {
      await openApp(false);
      fireEvent.click(await screen.findByTestId('backstage-page-deploy.accounts'));
      expect(await screen.findByTestId('deploy-accounts-page')).toBeTruthy();
      expect(await screen.findByTestId('deploy-account')).toBeTruthy();
    },
    T,
  );

  it('o ponto: ordem pela `order`, ID repetido é erro, módulo sem a exportação é ignorado', () => {
    const page = (id: string, order: number): BackstagePageDef => ({ id, label: id, order, component: () => null });
    const defs = collectBackstagePages({
      '../../b/b.backstage.tsx': { BACKSTAGE_PAGES: [page('b.dois', 20)] },
      '../../a/a.backstage.tsx': { BACKSTAGE_PAGES: [page('a.um', 10)] },
      '../../c/c.backstage.tsx': {},
    });
    expect(defs.map((d) => d.id)).toEqual(['a.um', 'b.dois']);
    expect(() =>
      collectBackstagePages({
        '../../a/a.backstage.tsx': { BACKSTAGE_PAGES: [page('x', 1)] },
        '../../b/b.backstage.tsx': { BACKSTAGE_PAGES: [page('x', 2)] },
      }),
    ).toThrow(/ID repetido "x"/);
  });
});

/** O foco está DENTRO da janela do Publicar (a superfície ou um controle dela)? */
const focusInPublish = (): boolean => !!document.activeElement?.closest('[data-testid="publish-dialog"]');

/** Esc no elemento com foco (como o teclado de verdade: o evento sobe dele até a superfície da janela). */
function pressEscape(): void {
  act(() => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }));
}

describe('Foco nas janelas (W15, correção final da T2 — achados do verificador)', () => {
  it(
    'Publicar ▾ › destino SEM configuração: a janela abre na configuração com o foco DENTRO e o Esc fecha',
    async () => {
      await openApp();
      for (const dest of ['vercel', 'cloudflare-workers'] as const) {
        const menu = await openPublishMenu();
        fireEvent.click(
          within(menu)
            .getAllByRole('menuitem')
            .find((i) => i.dataset['destination'] === dest)!,
        );
        await waitFor(() => expect(phaseOf()).toBe('setup'));
        // a barra do destino (onde o Fluent pôs o foco ao abrir) saiu: o foco volta à janela, nunca ao <body>
        await waitFor(() => expect(focusInPublish()).toBe(true), { timeout: 5_000 });
        pressEscape();
        await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      }
    },
    T,
  );

  it(
    'dentro da janela: Mudar destino ▾ › No Cloudflare (configuração) mantém o foco na janela e o Esc fecha',
    async () => {
      await openApp();
      const menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'github-pages')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      const change = within(screen.getByTestId('deploy-destination')).getByRole('button', {
        name: 'Mudar destino',
        hidden: true,
      });
      act(() => change.focus());
      fireEvent.click(change);
      fireEvent.click(await screen.findByTestId('deploy-choose-cloudflare-workers'));
      await waitFor(() => expect(phaseOf()).toBe('setup'));
      await waitFor(() => expect(focusInPublish()).toBe(true), { timeout: 5_000 });
      pressEscape();
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
    },
    T,
  );

  it(
    'W17 (pedido 3 do grupo pipeline): Mudar destino ▾ › Mudar a configuração deste destino… abre a do GitHub PRONTO',
    async () => {
      await openApp();
      const menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'github-pages')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      fireEvent.click(
        within(screen.getByTestId('deploy-destination')).getByRole('button', { name: 'Mudar destino', hidden: true }),
      );
      fireEvent.click(await screen.findByTestId('deploy-edit-destination'));
      await waitFor(() => expect(phaseOf()).toBe('setup'));
      expect((screen.getByTestId('deploy-gh-repo') as HTMLInputElement).value).toBe('jogo-teste');
      pressEscape();
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
    },
    T,
  );

  it(
    'só a pasta: "Gerar o site" pelo teclado → pronto com o foco DENTRO (o botão ficou desabilitado no caminho)',
    async () => {
      const { store } = await openApp(true, { folder: true });
      const menu = await openPublishMenu();
      fireEvent.click(
        within(menu)
          .getAllByRole('menuitem')
          .find((i) => i.dataset['destination'] === 'folder')!,
      );
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      const again = screen.getByTestId('publish-again');
      act(() => again.focus());
      fireEvent.click(again);
      await waitFor(() => expect(phaseOf()).toBe('done'));
      expect(publishView(store.getState()).result?.outDir).toBe(RESULT.outDir);
      await waitFor(() => expect(focusInPublish()).toBe(true), { timeout: 5_000 });
      pressEscape();
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
    },
    T,
  );

  it(
    'Publicar ▾ › Contas de publicação…: ao fechar, o foco volta à SETA (o item do menu sumiu), como no Office',
    async () => {
      await openApp();
      const menu = await openPublishMenu();
      const arrow = within(screen.getByTestId('ribbon')).getByRole('button', { name: 'Mais opções de Publicar' });
      const item = within(menu).getByRole('menuitem', { name: 'Contas de publicação…' });
      act(() => item.focus());
      fireEvent.click(item);
      const acc = await screen.findByTestId('deploy-accounts-dialog');
      fireEvent.click(within(acc).getByRole('button', { name: 'Fechar', hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('deploy-accounts-dialog')).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(arrow), { timeout: 5_000 });
    },
    T,
  );
});

describe('Reimportar do PowerPoint no Acesso Rápido (G10 — W15, correção final da T2)', () => {
  it(
    'só num projeto "em migração", só o ícone, na barra de título — e não abre coluna na faixa',
    async () => {
      const { store } = await openApp();
      const title = screen.getByTestId('window-title').parentElement!;
      const reimport = (): HTMLElement | null => title.querySelector('[data-command="import.reimport"]');
      expect(reimport()).toBeNull();
      act(() => patchIoView(store, { migrating: true }));
      await waitFor(() => expect(reimport()).toBeTruthy());
      expect(reimport()!.getAttribute('aria-label')).toBe('Reimportar do PowerPoint');
      expect(reimport()!.getAttribute('data-keytip-id')).toBe('qat:import.reimport');
      expect((reimport()!.textContent ?? '').trim()).toBe('');
      // os 4 de sempre continuam na frente (as KeyTips 1–4 não mudam)
      const order = [...title.querySelectorAll('[data-keytip-id^="qat:"]')].map((b) => b.getAttribute('data-command'));
      expect(order).toEqual([...QUICK_ACCESS]);
      act(() => patchIoView(store, { migrating: false }));
      await waitFor(() => expect(reimport()).toBeNull());
      // a faixa: Jogo › Projeto sem a coluna nova
      fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
      expect(screen.getByTestId('ribbon').querySelector('[data-command="import.reimport"]')).toBeNull();
    },
    T,
  );
});

describe('Publicar ▾ — faixa, Pesquisar e o tamanho pequeno', () => {
  it('na faixa: o controle no lugar do botão; Reimportar do PowerPoint fora da faixa (Acesso Rápido — G10)', () => {
    const game = RIBBON_TABS.find((t) => t.id === 'game')!;
    const check = game.groups.find((g) => g.id === 'check')!;
    // W15 (correção final da AC1): os dois guardam o rótulo quando a faixa encolhe (`keepLabel`)
    expect(check.items).toEqual([
      { command: 'game.verify', size: 'large', keepLabel: true },
      { control: PUBLISH_MENU_CONTROL, size: 'large', keepLabel: true },
    ]);
    expect(game.groups.flatMap((g) => g.items).some((i) => 'command' in i && i.command === 'import.reimport')).toBe(
      false,
    );
    expect(QUICK_ACCESS).toContain('import.reimport');
    expect(QUICK_ACCESS_WHEN['import.reimport']).toBeTypeOf('function');
    const ids = ribbonItemIds();
    expect(ids.controls).toContain(PUBLISH_MENU_CONTROL);
    expect(ids.commands).toContain('import.reimport');
    expect(createControlRegistry().get(PUBLISH_MENU_CONTROL)?.component).toBeTruthy();
  });

  it('Pesquisar: "publicar" acha o comando (que roda) em Jogo › Verificar e Publicar — sem um 2º "Publicar"', () => {
    const index = buildSearchIndex(createRegistry(), createControlRegistry());
    const hits = searchEntries(index, 'publicar', 12);
    expect(hits[0]).toMatchObject({ kind: 'command', id: 'game.publish' });
    expect(hits[0]?.location).toMatchObject({ tab: 'game', group: 'check' });
    expect(hits.filter((h) => h.label === 'Publicar')).toHaveLength(1);
    expect(index.some((e) => e.kind === 'control' && e.id === PUBLISH_MENU_CONTROL)).toBe(false);
    const where = (id: string) => index.find((e) => e.id === id)?.location?.groupLabel;
    expect(where('deploy.publish')).toBe('Verificar e Publicar');
    expect(where('deploy.accounts')).toBe('Verificar e Publicar');
    expect(searchEntries(index, 'contas', 3).map((e) => e.id)).toContain('deploy.accounts');
  });

  it('pequeno (faixa apertada): o SplitButton com o MESMO botão e a seta; só ícone sem o rótulo', () => {
    const def = RIBBON_CONTROLS.find((c) => c.id === PUBLISH_MENU_CONTROL)!;
    const Split = def.component!;
    const { store } = fixtureStore();
    const env: EditorEnv = { store, source: null, assets: null };
    for (const iconOnly of [false, true]) {
      const { unmount } = render(
        <FluentProvider theme={vnboboTheme}>
          <EditorEnvProvider env={env}>
            <Split env={env} size="small" iconOnly={iconOnly} />
          </EditorEnvProvider>
        </FluentProvider>,
      );
      const main = screen.getByRole('button', { name: 'Publicar' });
      expect(main.getAttribute('data-command')).toBe('game.publish');
      expect(screen.getByRole('button', { name: 'Mais opções de Publicar' })).toBeTruthy();
      expect(document.querySelector(`[data-control="${PUBLISH_MENU_CONTROL}"]`)).toBeTruthy();
      expect(main.textContent ?? '').toBe(iconOnly ? '' : 'Publicar');
      unmount();
    }
  });
});
