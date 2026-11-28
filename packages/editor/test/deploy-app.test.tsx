/**
 * Publicar com 1 clique no APP inteiro (happy-dom; projeto SINTÉTICO; rotas FALSAS — `setDeployClient` e
 * `setPublishClient`). PLANO_F7 D2:
 *
 * - (a/b) Jogo › Publicar (1º clique) com o destino lembrado → o RESUMO com o DESTINO; o foco começa em **Cancelar**
 *   (Enter = cancelar); Ctrl+B, salvar, fechar e reabrir a janela NÃO publicam; **Publicar agora** (2º clique) → envio →
 *   **No ar ✓** com o link, Copiar link, QR do site (o endereço exato) e Abrir;
 * - destino "de fora": "Publicar agora" só habilita depois de digitar o nome;
 * - (g) `publish.json` de outro PC (conta fora do cofre daqui) → volta a "configurar" e não gera nada;
 * - (c) o campo do token NÃO é de senha (nenhum `input[type=password]`, nenhum `<form>` em volta, sem preenchimento
 *   automático, máscara só por CSS); o valor vai UMA vez e some do DOM e do `localStorage`;
 * - Contas de publicação ("vence em N dias", aviso a 14 dias, Esquecer) e a "Versão publicada" no Jogar no Celular.
 *
 * (Na janela do Fluent o happy-dom marca a superfície `aria-hidden`: as consultas dentro dela usam `hidden: true`.)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as QRCode from 'qrcode';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SectionFile } from '@vnbobo/format';
import { CANARY_TOKEN, findCanary } from '@vnbobo/deploy/testing';
import { App } from '../src/app/App.tsx';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { DeployClient } from '../src/deploy/client.ts';
import { setDeployClient } from '../src/deploy/flow.ts';
import type {
  CommitStreamEvent,
  CredentialMeta,
  DeploySettings,
  PlanStreamEvent,
  PlanSummary,
  PublishFile,
} from '../src/deploy/protocol.ts';
import type { PublishClient } from '../src/publish/client.ts';
import { publishView, setPublishClient } from '../src/publish/flow.ts';
import { patchPreviewExt } from '../src/preview/view.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
const T = 180_000;
const SITE = 'https://fulano-teste.github.io/jogo-teste/';
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

const META: CredentialMeta = {
  account: 'github:fulano-teste/jogo-teste',
  host: 'github',
  login: 'fulano-teste',
  repo: 'fulano-teste/jogo-teste',
  last4: 'WXYZ',
  expiresAt: new Date(Date.now() + 10 * 86_400_000).toISOString(),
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
      siteUrl: SITE,
      cname: null,
    },
  ],
};

const SUMMARY: PlanSummary = {
  destination: {
    kind: 'github-pages',
    host: 'github',
    account: META.account,
    login: 'fulano-teste',
    owner: 'fulano-teste',
    repo: 'jogo-teste',
    branch: 'main',
  },
  siteUrl: SITE,
  visibility: 'public',
  hideFromSearch: true,
  history: 'current-only',
  files: { new: 3, changed: 2, removed: 0, kept: 40 },
  bytesOnWire: 12_345,
  bytesTotal: 2_000_000,
  foreign: { files: 0, needsTypedConfirm: false },
  warnings: [
    { code: 'public', message: 'Repositório PÚBLICO: qualquer pessoa pode ver e baixar as músicas e imagens do jogo.' },
    { code: 'history', message: 'O repositório guarda só esta versão.' },
  ],
  excluded: ['PUBLICAR.md'],
};

interface FakeDeploy extends DeployClient {
  calls: string[];
  tokens: string[];
  saved: PublishFile[];
  settingsNow: DeploySettings;
}

function fakeDeploy(
  opts: { file?: PublishFile | null; accounts?: CredentialMeta[]; summary?: PlanSummary } = {},
): FakeDeploy {
  const calls: string[] = [];
  const tokens: string[] = [];
  const saved: PublishFile[] = [];
  let planN = 0;
  const me: FakeDeploy = {
    calls,
    tokens,
    saved,
    settingsNow: {
      file: opts.file === undefined ? FILE : opts.file,
      invalid: false,
      problems: [],
      accounts: opts.accounts ?? [META],
      vault: 'dpapi',
      readOnly: false,
    },
    async settings() {
      calls.push('settings');
      return me.settingsNow;
    },
    async saveSettings(_at, file) {
      calls.push('saveSettings');
      saved.push(file);
      me.settingsNow = { ...me.settingsNow, file };
      return me.settingsNow;
    },
    async accounts() {
      calls.push('accounts');
      return [...me.settingsNow.accounts];
    },
    async connect(req) {
      calls.push(`connect:${req.host}`);
      tokens.push(req.token);
      const meta: CredentialMeta = {
        ...META,
        account: `github:${req.owner}/${req.repo}`,
        repo: `${req.owner}/${req.repo}`,
        login: req.owner ?? 'x',
        last4: req.token.slice(-4),
      };
      me.settingsNow = { ...me.settingsNow, accounts: [...me.settingsNow.accounts, meta] };
      return meta;
    },
    async forget(account) {
      calls.push(`forget:${account}`);
      me.settingsNow = { ...me.settingsNow, accounts: me.settingsNow.accounts.filter((a) => a.account !== account) };
    },
    async plan(_at, targetId, onEvent) {
      calls.push(`plan:${targetId}`);
      planN++;
      const events: PlanStreamEvent[] = [
        { t: 'step', step: 'prepare', label: 'Preparando o projeto' },
        { t: 'step', step: 'verify', label: 'Verificando o jogo' },
        { t: 'plan', label: 'Conferindo o destino' },
        {
          t: 'planned',
          planId: `${String(planN).padStart(2, '0')}${'a'.repeat(30)}`,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          targetId,
          summary: opts.summary ?? SUMMARY,
          result: {
            outDir: 'C:/sites/sintetico',
            builtAt: '2026-10-19T12:00:00.000Z',
            files: [{ path: 'index.html', size: 100 }],
            bytes: 100,
            ms: 10,
            timings: {},
            notes: [],
            warnings: [],
            neutralized: [],
            allowed: [],
          },
        },
      ];
      for (const e of events) {
        await new Promise((d) => setTimeout(d, 1));
        onEvent(e);
      }
      return events.at(-1)!;
    },
    async commit(_at, planId, confirmName, onEvent) {
      calls.push(`commit:${planId}:${confirmName ?? ''}`);
      const events: CommitStreamEvent[] = [
        { type: 'step', step: 'upload', message: 'Enviando o site…' },
        { type: 'progress', sent: 5, total: 10 },
        { type: 'progress', sent: 10, total: 10 },
        { type: 'done', siteUrl: SITE, live: true },
        {
          type: 'recorded',
          targetId: 'gh',
          last: {
            at: '2026-10-19T12:01:00Z',
            commit: 'c'.repeat(40),
            files: 45,
            bytes: 2_000_000,
            buildJson: 'd'.repeat(64),
          },
          siteUrl: SITE,
          live: true,
        },
      ];
      for (const e of events) {
        await new Promise((d) => setTimeout(d, 1));
        onEvent(e);
      }
      return { ok: true, targetId: 'gh', siteUrl: SITE, live: true, at: '2026-10-19T12:01:00Z' };
    },
    async status() {
      return { busy: null };
    },
  };
  return me;
}

/** A rota do Publicar falsa (só o que a publicação com 1 clique usa: `saves`, `status`). */
function fakePublish(): PublishClient & { builds: number } {
  const me = {
    builds: 0,
    async status() {
      return { outDir: 'C:/sites/sintetico', built: false, readOnly: false, building: false };
    },
    async saves() {
      return {
        published: true,
        publishedVersion: 1,
        currentVersion: 1,
        removedSlides: 0,
        removedObjects: 0,
        removedVariables: [],
        affectsSaves: false,
        targetVersion: 1,
        needsBump: false,
        sample: { slides: [], objects: [] },
      };
    },
    async build(_t: unknown, onEvent: (e: never) => void) {
      me.builds++;
      void onEvent;
      throw new Error('build não esperado neste teste');
    },
    async zip() {
      throw new Error('não');
    },
    zipUrl: () => '',
    async open() {},
    async serve() {
      return '';
    },
  };
  return me as unknown as PublishClient & { builds: number };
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

async function openApp(deploy: FakeDeploy): Promise<{ store: EditorStore; publish: ReturnType<typeof fakePublish> }> {
  const store = createEditorStore({ newUlid: seqUlid() });
  const publish = fakePublish();
  setDeployClient(store, deploy);
  setPublishClient(store, publish);
  let opened = false;
  render(<App store={store} initial={{ source: devSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: T / 2 });
  await screen.findByTestId('editor-shell');
  return { store, publish };
}

async function ribbon(label: string): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

const phaseOf = (): string | null => screen.queryByTestId('publish-dialog')?.getAttribute('data-phase') ?? null;
const btn = (testId: string): HTMLButtonElement => screen.getByTestId(testId) as HTMLButtonElement;

beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

describe('Publicar com 1 clique (nunca sem confirmação)', () => {
  it(
    'Publicar → resumo com o DESTINO, foco em Cancelar; Enter/Ctrl+B/salvar/fechar e reabrir não publicam; Publicar agora → No ar ✓',
    async () => {
      const deploy = fakeDeploy();
      const { store } = await openApp(deploy);
      act(() => void store.getState().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'não salvo' }));
      // 1º clique
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      expect(deploy.calls).toContain('plan:gh');
      expect(store.getState().isDirty()).toBe(false); // gravou antes de gerar o site
      const summary = screen.getByTestId('deploy-summary');
      expect(summary.textContent).toContain('GitHub Pages · conta fulano-teste · repositório fulano-teste/jogo-teste');
      // sem jargão: a branch padrão não aparece; o que fica fora do envio em palavras (os nomes só nos Detalhes)
      expect(summary.querySelector('[data-label="Destino"]')?.textContent).not.toMatch(/branch/);
      expect(summary.querySelector('[data-label="Fica fora do envio"]')?.firstChild?.textContent).toBe(
        '1 arquivo de instruções e configuração que o GitHub Pages não usa',
      );
      expect(summary.textContent).toContain(SITE);
      expect(screen.getByTestId('deploy-warnings').textContent).toMatch(/Repositório PÚBLICO/);
      // o foco começa em Cancelar (Enter = o clique no botão com foco = cancelar)
      await waitFor(() => expect(document.activeElement).toBe(btn('deploy-cancel')));
      act(() => void fireEvent.keyDown(document.activeElement!, { key: 'Enter' }));
      act(() => void fireEvent.click(document.activeElement!));
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toEqual([]);
      expect(screen.getByTestId('publish-notes').textContent).toMatch(/nada foi enviado/);

      // de novo até o resumo; Ctrl+B (Salvar) e salvar de novo NÃO publicam
      fireEvent.click(btn('publish-again'));
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      act(() => void fireEvent.keyDown(window, { key: 'b', ctrlKey: true }));
      act(() => void store.getState().dispatch(setSlideNotes, { slide: 'a.s3', notes: 'outra' }));
      await act(async () => {
        await (await import('../src/app/backstage/actions.ts')).uiSave({ store, source: devSource() });
      });
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toEqual([]);
      // fechar (Esc) e reabrir: o resumo foi DESCARTADO
      act(() => void fireEvent.keyDown(screen.getByTestId('publish-dialog'), { key: 'Escape' }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      expect(publishView(store.getState()).plan).toBeNull();
      await act(async () => {
        await (await import('../src/publish/flow.ts')).openPublishWindow({ store, source: devSource() });
      });
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      expect(screen.queryByTestId('deploy-commit')).toBeNull();
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toEqual([]);

      // Publicar (1) → Publicar agora (2): o envio
      fireEvent.click(btn('publish-again'));
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      const plans = deploy.calls.filter((c) => c.startsWith('plan')).length;
      fireEvent.click(btn('deploy-commit'));
      await waitFor(() => expect(phaseOf()).toBe('live'));
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toEqual([
        `commit:${String(plans).padStart(2, '0')}${'a'.repeat(30)}:`,
      ]);
      const live = screen.getByTestId('deploy-live');
      expect(live.textContent).toMatch(/No ar ✓/);
      expect(screen.getByTestId('deploy-link').getAttribute('href')).toBe(SITE);
      expect(within(live).getByRole('button', { name: 'Copiar link', hidden: true })).toBeTruthy();
      expect(within(live).getByRole('button', { name: 'Abrir', hidden: true })).toBeTruthy();
      fireEvent.click(btn('deploy-qr-button'));
      const qr = await screen.findByTestId('deploy-qr');
      expect(qr.getAttribute('data-url')).toBe(SITE);
      const src = decodeURIComponent(qr.getAttribute('src')!.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
      expect(src).toBe(await QRCode.toString(SITE, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }));
    },
    T,
  );

  it(
    'DUPLO clique em "Publicar agora": a janela fica aberta, 1 envio só e o "No ar ✓" aparece',
    async () => {
      const deploy = fakeDeploy();
      await openApp(deploy);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      const commitBtn = btn('deploy-commit');
      const actions = commitBtn.parentElement!;
      expect(actions.lastElementChild).toBe(commitBtn);
      // 1º clique do duplo clique: o envio começa
      act(() => void fireEvent.click(commitBtn, { detail: 1 }));
      expect(phaseOf()).toBe('sending');
      // no MESMO lugar (o mesmo botão, o último da linha) fica "Enviando…", desabilitado; "Continuar em segundo plano"
      // está à esquerda
      expect(btn('deploy-commit')).toBe(commitBtn);
      expect(actions.lastElementChild).toBe(commitBtn);
      expect(commitBtn.disabled).toBe(true);
      expect(commitBtn.textContent).toBe('Enviando…');
      const background = within(actions).getByRole('button', { name: 'Continuar em segundo plano', hidden: true });
      expect(background.compareDocumentPosition(commitBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // 2º clique: no mesmo lugar (desabilitado = nada); mesmo que caísse no vizinho ou no fundo, é o 2º de um duplo
      // clique (`detail` 2) e não fecha a janela
      act(() => void fireEvent.click(commitBtn, { detail: 2 }));
      act(() => void fireEvent.click(background, { detail: 2 }));
      await waitFor(() => expect(phaseOf()).toBe('live'));
      expect(screen.getByTestId('publish-dialog')).toBeTruthy();
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toHaveLength(1);
      expect(screen.getByTestId('deploy-live').textContent).toMatch(/No ar ✓/);
      expect(screen.getByTestId('deploy-link').getAttribute('href')).toBe(SITE);
    },
    T,
  );

  it(
    '"Continuar em segundo plano": a barra avisa quando termina (com o link) e o Publicar reabre no "No ar ✓"',
    async () => {
      const deploy = fakeDeploy();
      const { store } = await openApp(deploy);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      act(() => void fireEvent.click(btn('deploy-commit'), { detail: 1 }));
      const background = within(screen.getByTestId('publish-dialog')).getByRole('button', {
        name: 'Continuar em segundo plano',
        hidden: true,
      });
      act(() => void fireEvent.click(background, { detail: 1 }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      // terminou com a janela fechada: a mensagem na barra com o link, e o resultado guardado para o próximo Publicar
      await waitFor(() => expect(publishView(store.getState()).phase).toBe('live'));
      expect(publishView(store.getState()).unseen).toBe(true);
      const msg = store.getState().messages.at(-1);
      expect(msg?.level).toBe('info');
      expect(msg?.text).toContain('No ar ✓');
      expect(msg?.text).toContain(SITE);
      // Publicar (1 clique) mostra ESSE resultado: nenhum resumo novo, nada enviado de novo
      const plans = deploy.calls.filter((c) => c.startsWith('plan')).length;
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('live'));
      expect(screen.getByTestId('deploy-live').textContent).toMatch(/No ar ✓/);
      expect(deploy.calls.filter((c) => c.startsWith('plan'))).toHaveLength(plans);
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toHaveLength(1);
      expect(publishView(store.getState()).unseen).toBe(false);
      // visto: o próximo Publicar é uma publicação nova (resumo novo, à espera do "Publicar agora")
      act(() => void fireEvent.keyDown(screen.getByTestId('publish-dialog'), { key: 'Escape' }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      expect(deploy.calls.filter((c) => c.startsWith('plan'))).toHaveLength(plans + 1);
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toHaveLength(1);
    },
    T,
  );

  it(
    'envio que FALHA em segundo plano: a barra avisa com o que fazer e o Publicar reabre na falha',
    async () => {
      const deploy = fakeDeploy();
      deploy.commit = async (_at, planId) => {
        deploy.calls.push(`commit:${planId}:`);
        await new Promise((d) => setTimeout(d, 5));
        return {
          ok: false,
          targetId: 'gh',
          siteUrl: null,
          live: false,
          at: null,
          failure: { code: 'token.expired', message: 'O token venceu.', whatToDo: 'Crie um token novo.' },
        };
      };
      const { store } = await openApp(deploy);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      act(() => void fireEvent.click(btn('deploy-commit')));
      act(() => store.getState().setViewExt('publish', { ...publishView(store.getState()), open: false }));
      await waitFor(() => expect(publishView(store.getState()).phase).toBe('failed'));
      const msg = store.getState().messages.at(-1);
      expect(msg?.level).toBe('error');
      expect(msg?.text).toMatch(/A publicação parou: O token venceu\. O que fazer: Crie um token novo\./);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('failed'));
      expect(screen.getByTestId('deploy-failed').textContent).toMatch(/O token venceu/);
    },
    T,
  );

  it(
    'destino "de fora": Publicar agora só habilita depois de digitar o nome; o nome vai junto',
    async () => {
      const deploy = fakeDeploy({
        summary: { ...SUMMARY, foreign: { files: 3, needsTypedConfirm: true, confirmName: 'jogo-teste' } },
      });
      await openApp(deploy);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      expect(btn('deploy-commit').disabled).toBe(true);
      const typed = screen.getByTestId('deploy-typed').querySelector('input') ?? screen.getByTestId('deploy-typed');
      fireEvent.change(typed, { target: { value: 'jogo-test' } });
      expect(btn('deploy-commit').disabled).toBe(true);
      // Enter no campo não publica (não há <form>)
      act(() => void fireEvent.keyDown(typed, { key: 'Enter' }));
      fireEvent.change(typed, { target: { value: 'jogo-teste' } });
      expect(btn('deploy-commit').disabled).toBe(false);
      expect(deploy.calls.filter((c) => c.startsWith('commit'))).toEqual([]);
      fireEvent.click(btn('deploy-commit'));
      await waitFor(() => expect(phaseOf()).toBe('live'));
      expect(deploy.calls.find((c) => c.startsWith('commit'))).toMatch(/:jogo-teste$/);
    },
    T,
  );

  it(
    'publish.json de OUTRO PC (conta fora do cofre daqui): Publicar volta a "configurar" e não gera nada',
    async () => {
      const deploy = fakeDeploy({ accounts: [] });
      const { publish } = await openApp(deploy);
      await ribbon('Publicar');
      await waitFor(() => expect(phaseOf()).toBe('setup'));
      expect(screen.getByTestId('deploy-setup-missing').textContent).toMatch(/não está conectada neste computador/);
      expect(deploy.calls.some((c) => c.startsWith('plan'))).toBe(false);
      expect(publish.builds).toBe(0);
      // a configuração mostra os passos da conta (com o repositório do arquivo)
      expect(screen.getByTestId('deploy-connect-github')).toBeTruthy();
      expect((screen.getByTestId('deploy-save-publish') as HTMLButtonElement).disabled).toBe(true);
    },
    T,
  );
});

describe('configurar o GitHub: o campo do token não é de senha', () => {
  it(
    'sem publish.json → Publicar em… › No GitHub Pages; o token vai UMA vez e some; Salvar e publicar → resumo',
    async () => {
      const deploy = fakeDeploy({ file: null, accounts: [] });
      const { store } = await openApp(deploy);
      await act(
        async () =>
          void (await (
            await import('../src/deploy/flow.ts')
          ).chooseDestination({ store, source: devSource() }, 'github-pages')),
      );
      await waitFor(() => expect(phaseOf()).toBe('setup'));
      const owner =
        screen.getByTestId('deploy-gh-owner').querySelector('input') ?? screen.getByTestId('deploy-gh-owner');
      fireEvent.change(owner, { target: { value: 'fulano-teste' } });
      const repoIn =
        screen.getByTestId('deploy-gh-repo').querySelector('input') ?? screen.getByTestId('deploy-gh-repo');
      fireEvent.change(repoIn, { target: { value: 'jogo-teste' } });
      expect(screen.getByTestId('deploy-site-url').textContent).toContain(SITE);
      // contrato do campo: texto com máscara CSS, fora de <form>, sem preenchimento automático nem corretor
      expect(document.querySelectorAll('input[type="password"]')).toHaveLength(0);
      const field = screen.getByTestId('deploy-token') as HTMLInputElement;
      expect(field.type).toBe('text');
      expect(field.closest('form')).toBeNull();
      expect(document.querySelectorAll('form').length).toBe(0);
      expect(field.getAttribute('autocomplete')).toBe('off');
      expect(field.getAttribute('spellcheck')).toBe('false');
      expect(field.getAttribute('autocorrect')).toBe('off');
      expect(field.getAttribute('style') ?? '').toMatch(/-webkit-text-security:\s*disc/);
      expect(field.name).not.toMatch(/token|senha|pass/i);
      expect(field.id).not.toMatch(/token|senha|pass/i);
      fireEvent.change(field, { target: { value: CANARY_TOKEN } });
      fireEvent.click(btn('deploy-connect'));
      await screen.findByTestId('deploy-connected');
      expect(deploy.tokens).toEqual([CANARY_TOKEN]);
      // o valor saiu do DOM (campo limpo e desmontado) e não foi para o armazenamento do navegador
      expect(findCanary(document.documentElement.outerHTML)).toEqual([]);
      for (const i of document.querySelectorAll('input')) expect(findCanary(i.value)).toEqual([]);
      const ls: string[] = [];
      for (let k = 0; k < localStorage.length; k++)
        ls.push(`${localStorage.key(k)}=${localStorage.getItem(localStorage.key(k)!)}`);
      expect(findCanary(ls.join('\n'))).toEqual([]);
      expect(findCanary(JSON.stringify(store.getState().view.ext))).toEqual([]);
      expect(screen.getByTestId('deploy-clear-clipboard')).toBeTruthy();
      expect(screen.getByTestId('deploy-connected').textContent).toMatch(/Win\+V/);
      // salvar e publicar: o destino vira o lembrado e o resumo aparece
      await waitFor(() =>
        expect((screen.getByTestId('deploy-save-publish') as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(btn('deploy-save-publish'));
      await waitFor(() => expect(phaseOf()).toBe('confirm'));
      expect(deploy.saved.at(-1)).toMatchObject({ default: 'gh', hideFromSearch: true });
      expect(deploy.saved.at(-1)?.targets[0]).toMatchObject({
        kind: 'github-pages',
        owner: 'fulano-teste',
        repo: 'jogo-teste',
        siteUrl: SITE,
      });
      expect(findCanary(JSON.stringify(deploy.saved))).toEqual([]);
    },
    T,
  );
});

describe('Contas de publicação e a Versão publicada', () => {
  it(
    'a janela lista as contas com "vence em N dias" (aviso a 14) e Esquecer; o celular mostra o QR do site publicado',
    async () => {
      const file: PublishFile = {
        ...FILE,
        targets: [
          {
            ...FILE.targets[0]!,
            last: { at: '2026-10-18T12:00:00Z', commit: 'c'.repeat(40), files: 3, bytes: 3, buildJson: 'e'.repeat(64) },
          },
        ],
      };
      const deploy = fakeDeploy({ file });
      const { store } = await openApp(deploy);
      const { openAccounts } = await import('../src/deploy/accounts.overlay.tsx');
      act(() => openAccounts(store));
      const dialog = await screen.findByTestId('deploy-accounts-dialog');
      const line = await within(dialog).findByTestId('deploy-account');
      expect(line.getAttribute('data-account')).toBe(META.account);
      expect(within(line).getByTestId('deploy-expiry').textContent).toMatch(/^vence em 10 dias/);
      expect(line.textContent).toContain('token …WXYZ');
      fireEvent.click(within(line).getByRole('button', { name: 'Esquecer', hidden: true }));
      await waitFor(() => expect(deploy.calls).toContain(`forget:${META.account}`));
      fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar', hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('deploy-accounts-dialog')).toBeNull());
      // Jogar no Celular → Versão publicada
      act(() => patchPreviewExt(store, { phone: true }));
      const pub = await screen.findByTestId('phone-published');
      expect(pub.getAttribute('data-url')).toBe(SITE);
      expect(pub.textContent).toMatch(/Versão publicada \(de \d\d\/\d\d\/2026\)/);
      fireEvent.click(within(pub).getByTestId('phone-published-toggle'));
      const img = await within(pub).findByTestId('phone-published-qr');
      expect(img.getAttribute('alt')).toBe(`QR code: ${SITE}`);
    },
    T,
  );
});

describe('contrato: só o "Publicar agora" envia', () => {
  it('o commit da rota só é chamado por confirmPublish, e confirmPublish só pelo botão "Publicar agora"', () => {
    const src = join(import.meta.dirname, '..', 'src');
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(d, e.name));
        else if (/\.tsx?$/.test(e.name)) files.push(join(d, e.name));
      }
    };
    walk(src);
    // quem tem o cliente da rota de publicação (e chama `.commit(`)
    const callers = files.filter((f) => {
      const t = readFileSync(f, 'utf8');
      return /deployClientOf\(|createDeployClient\(|DeployClient\b/.test(t) && /\.commit\(/.test(t);
    });
    expect(callers.map((f) => f.slice(src.length + 1).replace(/\\/g, '/'))).toEqual(['deploy/flow.ts']);
    const flow = readFileSync(join(src, 'deploy', 'flow.ts'), 'utf8');
    expect([...flow.matchAll(/\.commit\(/g)]).toHaveLength(1);
    const commitAt = flow.indexOf('.commit(');
    expect(flow.lastIndexOf('export async function confirmPublish', commitAt)).toBeGreaterThan(
      flow.lastIndexOf('export ', commitAt - 1) - 1,
    );
    const confirmUsers = files.filter(
      (f) => !f.endsWith('flow.ts') && /confirmPublish\(/.test(readFileSync(f, 'utf8')),
    );
    expect(confirmUsers.map((f) => f.slice(src.length + 1).replace(/\\/g, '/'))).toEqual([
      'publish/publish.overlay.tsx',
    ]);
    const overlay = readFileSync(join(src, 'publish', 'publish.overlay.tsx'), 'utf8');
    const uses = [...overlay.matchAll(/confirmPublish\(/g)];
    expect(uses).toHaveLength(1);
    const around = overlay.slice(Math.max(0, uses[0]!.index! - 400), uses[0]!.index! + 200);
    expect(around).toMatch(/onClick=\{\(\) => void confirmPublish\(/);
    expect(around).toMatch(/data-testid="deploy-commit"/);
    expect(around).toMatch(/Publicar agora/);
  });
});
