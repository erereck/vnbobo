/**
 * W16 (tarefa B) — o COMEÇO do Publicar responde NA HORA (o "~4 s sem responder" do JANTAR, revisão de produto da
 * AC1). Medido no Edge (build de produção, cópia do JANTAR): o thread principal não travava — o 1º passo esperava as
 * configurações de publicação do servidor e esse pedido ficava na fila do navegador atrás da abertura do projeto, com a
 * janela parada em "Gerar o site". Aqui (happy-dom, projeto SINTÉTICO, rotas FALSAS com o pedido das configurações
 * SEGURADO de propósito):
 *
 * - o clique já mostra o progresso (fase `saving`, botão desabilitado, "Preparando a publicação… 0 s") ANTES de as
 *   configurações chegarem; 1 pedido só (a janela não pede de novo enquanto o Publicar pede); o relógio conta do CLIQUE
 *   e nunca fica negativo ("Publicando… -5 s" não volta — também pelo "Gerar o site" numa janela aberta há tempo);
 * - o resto não muda: destino sem a conta daqui = configurar sem gravar nem gerar; outro projeto aberto durante a
 *   espera = nada gravado nem gerado; um começo velho não sequestra outro Publicar; o plano mede a espera
 *   (`clientMs.start`);
 * - W16 (fechamento; achado do verificador da B): as configurações que NUNCA chegam — o Publicar desiste no prazo
 *   (`PUBLISH_WAIT.giveUpMs`) com o que fazer, nada gravado nem gerado; o clique seguinte tenta de novo; com a janela
 *   fechada na espera, a barra avisa e o próximo Publicar abre na falha.
 *
 * (Na janela do Fluent o happy-dom marca a superfície `aria-hidden`: as consultas dentro dela usam `hidden: true`.)
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Project, SectionFile } from '@vnbobo/format';
import { App } from '../src/app/App.tsx';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import type { DeployClient } from '../src/deploy/client.ts';
import {
  PUBLISH_WAIT,
  PUBLISH_WAITING_NOTE,
  SETTINGS_TIMEOUT_FAILURE,
  setDeployClient,
  startPublish,
} from '../src/deploy/flow.ts';
import type { CredentialMeta, DeploySettings, PlanStreamEvent, PublishFile } from '../src/deploy/protocol.ts';
import { beginSession } from '../src/io/session.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { ProjectSource } from '../src/io/source.ts';
import type { PublishClient } from '../src/publish/client.ts';
import {
  beginPublish,
  busy,
  closePublishWindow,
  openPublishWindow,
  publishProject,
  publishView,
  setPublishClient,
} from '../src/publish/flow.ts';
import type { PublishEvent, PublishResult } from '../src/publish/protocol.ts';
import { syntheticProject } from './doc-fixture.ts';
import { fixtureProject, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
const T = 120_000;
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

const RESULT: PublishResult = {
  outDir: 'C:/sites/sintetico',
  builtAt: '2026-10-22T12:00:00.000Z',
  files: [{ path: 'index.html', size: 100 }],
  bytes: 100,
  ms: 10,
  timings: { total: 10 },
  notes: [],
  warnings: [],
  neutralized: [],
  allowed: [],
};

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

const GH_FILE: PublishFile = {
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

/** Promessa resolvida de fora (o pedido das configurações "na fila do navegador"). */
function deferred<T>(): { promise: Promise<T>; resolve(v: T): void } {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const settingsOf = (file: PublishFile | null, accounts: CredentialMeta[] = [META]): DeploySettings => ({
  file,
  invalid: false,
  problems: [],
  accounts,
  vault: 'dpapi',
  readOnly: false,
});

interface Fakes {
  calls: string[];
  /** O próximo pedido das configurações fica SEGURADO até `release` (os seguintes respondem na hora). */
  hold(): (s: DeploySettings) => void;
  deploy: DeployClient;
  publish: PublishClient;
}

function fakes(initial: DeploySettings = settingsOf(null)): Fakes {
  const calls: string[] = [];
  let held: ReturnType<typeof deferred<DeploySettings>> | null = null;
  const deploy = {
    async settings() {
      calls.push('settings');
      if (held) {
        const h = held;
        held = null;
        return h.promise;
      }
      return initial;
    },
    async plan(_at: unknown, targetId: string, onEvent: (e: PlanStreamEvent) => void) {
      calls.push(`plan:${targetId}`);
      const planned: PlanStreamEvent = {
        t: 'planned',
        planId: 'a'.repeat(32),
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
        targetId,
        summary: {
          destination: { kind: 'github-pages', host: 'github', account: META.account, owner: 'fulano-teste' },
          siteUrl: 'https://fulano-teste.github.io/jogo-teste/',
          visibility: 'public',
          hideFromSearch: true,
          history: 'current-only',
          files: { new: 1, changed: 0, removed: 0, kept: 0 },
          bytesOnWire: 100,
          bytesTotal: 100,
          foreign: { files: 0, needsTypedConfirm: false },
          warnings: [],
          excluded: [],
        },
        result: RESULT,
      } as PlanStreamEvent;
      onEvent({ t: 'plan', label: 'Conferindo o destino' });
      onEvent(planned);
      return planned;
    },
    async commit() {
      calls.push('commit');
      throw new Error('envio não esperado neste teste');
    },
    async status() {
      return { busy: null };
    },
  } as unknown as DeployClient;
  const publish: PublishClient = {
    async status() {
      calls.push('status');
      return { outDir: 'C:/sites/sintetico', built: false, readOnly: false, building: false };
    },
    async saves() {
      calls.push('saves');
      return {
        published: false,
        publishedVersion: 0,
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
    async build(_t, onEvent) {
      calls.push('build');
      const done: PublishEvent = { t: 'done', result: RESULT };
      onEvent({ t: 'step', step: 'prepare', label: 'Preparando o projeto' });
      onEvent(done);
      return done;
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
  return {
    calls,
    deploy,
    publish,
    hold() {
      const d = deferred<DeploySettings>();
      held = d;
      return d.resolve;
    },
  };
}

/** Projeto "do servidor local" (`dev`) sem App — o fluxo puro. */
function openFlow(f: Fakes): { env: { store: EditorStore; source: ProjectSource } } {
  const { project, sections } = fixtureProject();
  const p = project as Project;
  const files: Record<string, string> = { 'project.json': JSON.stringify(p) };
  for (const s of sections as SectionFile[]) {
    const sec = p.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  const src = createMemorySource({ key: 'w16', label: 'w16', files });
  const source = { ...src, kind: 'dev' as const, root: 'local' as const, id: 'w16' } as ProjectSource;
  const store = createEditorStore({ newUlid: seqUlid() });
  const epoch = store.getState().beginOpen();
  beginSession(store, source, epoch);
  store.getState().open(createDoc(p, sections as SectionFile[]), 'w16', epoch);
  setPublishClient(store, f.publish);
  setDeployClient(store, f.deploy);
  return { env: { store, source } };
}

const tick = (ms = 5): Promise<void> => new Promise((r) => setTimeout(r, ms));

afterEach(() => cleanup());

describe('o começo do Publicar responde na hora (fluxo)', () => {
  it('o clique já está em progresso ANTES das configurações; o relógio conta do clique; pasta → site gerado', async () => {
    const f = fakes();
    const { env } = openFlow(f);
    const release = f.hold();
    const before = Date.now();
    const running = startPublish(env);
    // SÍNCRONO: nada esperou o servidor
    const v0 = publishView(env.store.getState());
    expect(v0).toMatchObject({ open: true, phase: 'saving', unseen: false });
    expect(v0.startedAt).not.toBeNull();
    expect(v0.startedAt!).toBeGreaterThanOrEqual(before);
    expect(v0.startedAt!).toBeLessThanOrEqual(Date.now());
    await tick(30);
    expect(f.calls).toEqual(['settings']);
    expect(publishView(env.store.getState()).phase, 'continua em progresso enquanto espera').toBe('saving');
    expect(publishView(env.store.getState()).notes, 'espera curta: sem nota').toEqual([]);
    // espera LONGA: a janela diz o motivo
    await tick(1600);
    expect(publishView(env.store.getState()).notes).toEqual([PUBLISH_WAITING_NOTE]);
    release(settingsOf(null));
    const v = await running;
    expect(v.phase).toBe('done');
    // o MESMO começo (o relógio é o do clique, não o de quando as configurações chegaram); a nota da espera saiu
    expect(v.startedAt).toBe(v0.startedAt);
    expect(v.endedAt! - v.startedAt!).toBeGreaterThanOrEqual(1500);
    expect(v.notes).not.toContain(PUBLISH_WAITING_NOTE);
    expect(f.calls).toEqual(['settings', 'saves', 'build', 'status']);
  });

  it('destino com a conta fora deste PC: progresso → configurar, sem gravar nem gerar (como antes)', async () => {
    const f = fakes();
    const { env } = openFlow(f);
    env.store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'não salvo' });
    const release = f.hold();
    const running = startPublish(env);
    expect(publishView(env.store.getState()).phase).toBe('saving');
    await tick(1600);
    expect(publishView(env.store.getState()).notes).toEqual([PUBLISH_WAITING_NOTE]);
    release(settingsOf(GH_FILE, []));
    const v = await running;
    // (a nota da espera não fica para a janela parada depois da configuração)
    expect(v).toMatchObject({ phase: 'setup', setup: 'github-pages', destination: 'gh', startedAt: null, notes: [] });
    expect(v.failure?.code).toBe('account.missing');
    expect(f.calls).toEqual(['settings']);
    expect(env.store.getState().isDirty(), 'nem gravou').toBe(true);
  });

  it('outro projeto aberto enquanto as configurações chegavam: nada gravado nem gerado', async () => {
    const f = fakes();
    const { env } = openFlow(f);
    const release = f.hold();
    const running = startPublish(env);
    env.store.getState().beginOpen();
    release(settingsOf(null));
    await running;
    expect(f.calls).toEqual(['settings']);
  });

  it('destino pronto: o plano CONTINUA o começo do clique e mede a espera (clientMs.start)', async () => {
    const f = fakes();
    const { env } = openFlow(f);
    const release = f.hold();
    const running = startPublish(env);
    const startedAt = publishView(env.store.getState()).startedAt;
    await tick(40);
    release(settingsOf(GH_FILE));
    const v = await running;
    expect(v.phase).toBe('confirm');
    expect(v.startedAt).toBe(startedAt);
    expect(v.plan?.clientMs?.start ?? 0).toBeGreaterThanOrEqual(30);
    expect(f.calls).toEqual(['settings', 'saves', 'plan:gh']);
    expect(f.calls).not.toContain('commit');
  });

  it('um começo velho não sequestra: sem o começo, ocupado = recusa; com um começo de antes, também', async () => {
    const f = fakes();
    const { env } = openFlow(f);
    const old = beginPublish(env.store);
    await tick(2);
    const cur = beginPublish(env.store);
    expect(cur.startedAt).toBeGreaterThan(old.startedAt);
    // ocupado e sem o começo certo: não começa outro (só reabre a janela)
    const a = await publishProject(env);
    const b = await publishProject(env, old);
    expect(a.phase).toBe('saving');
    expect(b.phase).toBe('saving');
    expect(f.calls).toEqual([]);
    // o começo ATUAL segue
    const c = await publishProject(env, cur);
    expect(c.phase).toBe('done');
    expect(c.startedAt).toBe(cur.startedAt);
    expect(f.calls).toEqual(['saves', 'build', 'status']);
  });

  describe('W16 (fechamento): as configurações que nunca chegam', () => {
    const saved = { ...PUBLISH_WAIT };
    afterEach(() => void Object.assign(PUBLISH_WAIT, saved));

    it('desiste no prazo com o que fazer (nada gravado nem gerado); o clique seguinte tenta de novo', async () => {
      Object.assign(PUBLISH_WAIT, { slowMs: 10, giveUpMs: 80 });
      const f = fakes();
      const { env } = openFlow(f);
      env.store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'não salvo' });
      f.hold(); // nunca respondido
      const v = await startPublish(env);
      expect(v).toMatchObject({ open: true, phase: 'failed', notes: [], unseen: false });
      expect(v.failure).toEqual(SETTINGS_TIMEOUT_FAILURE);
      expect(busy(v), 'a janela não fica presa').toBe(false);
      expect(f.calls).toEqual(['settings']);
      expect(env.store.getState().isDirty(), 'nem gravou').toBe(true);
    });

    it('depois da desistência, o clique seguinte tenta de novo (o servidor voltou: publica a pasta)', async () => {
      Object.assign(PUBLISH_WAIT, { slowMs: 10, giveUpMs: 80 });
      const f = fakes();
      const { env } = openFlow(f);
      f.hold();
      expect((await startPublish(env)).phase).toBe('failed');
      const again = await startPublish(env);
      expect(again.phase).toBe('done');
      expect(f.calls).toEqual(['settings', 'settings', 'saves', 'build', 'status']);
    });

    it('janela fechada na espera: a barra avisa e o próximo Publicar abre NA falha (não começa outro)', async () => {
      Object.assign(PUBLISH_WAIT, { slowMs: 10, giveUpMs: 80 });
      const f = fakes();
      const { env } = openFlow(f);
      f.hold();
      const running = startPublish(env);
      closePublishWindow(env.store); // "Continuar em segundo plano"
      const v = await running;
      expect(v).toMatchObject({ open: false, phase: 'failed', unseen: true });
      const notes = env.store.getState().messages.map((m) => m.text);
      expect(notes.some((t) => t.includes(SETTINGS_TIMEOUT_FAILURE.message))).toBe(true);
      const shown = await startPublish(env);
      expect(shown).toMatchObject({ open: true, phase: 'failed', unseen: false });
      expect(f.calls).toEqual(['settings']);
    });

    it('a resposta que chega DENTRO do prazo segue normal (o prazo não corta a fila medida)', async () => {
      Object.assign(PUBLISH_WAIT, { slowMs: 10, giveUpMs: 400 });
      const f = fakes();
      const { env } = openFlow(f);
      const release = f.hold();
      const running = startPublish(env);
      await tick(60);
      release(settingsOf(null));
      const v = await running;
      expect(v.phase).toBe('done');
      await tick(450); // o prazo vencido depois não mexe em nada
      expect(publishView(env.store.getState()).phase).toBe('done');
    });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// No APP inteiro (o que a pessoa vê)
// ---------------------------------------------------------------------------------------------------------------------

function devSource(): ProjectSource {
  const { project, sections } = syntheticProject();
  const files: Record<string, string> = { 'project.json': JSON.stringify(project) };
  for (const s of JSON.parse(JSON.stringify(sections)) as SectionFile[]) {
    const sec = project.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  const src = createMemorySource({ key: 'sintetico', label: 'sintético', files });
  return { ...src, kind: 'dev' as const, root: 'local' as const, id: 'sintetico' } as ProjectSource;
}

async function openApp(f: Fakes): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  setDeployClient(store, f.deploy);
  setPublishClient(store, f.publish);
  let opened = false;
  render(<App store={store} initial={{ source: devSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: T / 2 });
  await screen.findByTestId('editor-shell');
  return store;
}

/**
 * Todo texto do relógio da janela que já apareceu (um observador no documento: nenhum render escapa), com a hora
 * (`Date.now()`) em que apareceu.
 */
function watchElapsed(): { texts: string[]; at: number[]; stop(): void } {
  const texts: string[] = [];
  const at: number[] = [];
  const look = (): void => {
    const t = document.querySelector('[data-testid="publish-elapsed"]')?.textContent;
    if (t && texts.at(-1) !== t) {
      texts.push(t);
      at.push(Date.now());
    }
  };
  const obs = new MutationObserver(look);
  obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  return { texts, at, stop: () => obs.disconnect() };
}

/** Os segundos que o relógio mostra ("… 3 s (projetos…"). */
const secondsOf = (text: string | null | undefined): number => Number(/…\s*(-?\d+)\s*s/.exec(text ?? '')?.[1] ?? NaN);

/**
 * O relógio conta do CLIQUE: o 1º texto mostrado tem de 0 s até os segundos INTEIROS que passaram do clique até ele
 * aparecer (com a máquina cheia o 1º render pode vir > 1 s depois do clique — o portão da W16 viu "1 s"; o que não
 * pode é negativo nem mais do que passou).
 */
function expectClockFromClick(seen: { texts: string[]; at: number[] }, clickAt: number, label: RegExp): void {
  expect(seen.texts[0]).toMatch(label);
  const shown = secondsOf(seen.texts[0]);
  expect(shown).toBeGreaterThanOrEqual(0);
  expect(shown).toBeLessThanOrEqual(Math.floor((seen.at[0]! - clickAt) / 1000));
}

const phaseOf = (): string | null => screen.queryByTestId('publish-dialog')?.getAttribute('data-phase') ?? null;
const againButton = (): HTMLButtonElement => screen.getByTestId('publish-again') as HTMLButtonElement;

describe('o começo do Publicar responde na hora (app)', () => {
  it(
    'Jogo › Publicar: a janela abre JÁ no progresso (0 s, botão desabilitado) com as configurações na fila; 1 pedido só',
    async () => {
      const f = fakes();
      await openApp(f);
      f.calls.length = 0;
      const release = f.hold();
      const seen = watchElapsed();
      fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
      const publish = await screen.findByRole('button', { name: 'Publicar' });
      const clickAt = Date.now();
      fireEvent.click(publish);
      await waitFor(() => expect(phaseOf()).toBe('saving'));
      expect(againButton().disabled).toBe(true);
      // o 1º texto do relógio: "Preparando…" (o destino ainda não é conhecido) a partir do CLIQUE
      expectClockFromClick(seen, clickAt, /^Preparando a publicação… \d+ s/);
      // a espera continua visível (o relógio anda) e a janela não pede as configurações de novo
      const before = secondsOf(screen.getByTestId('publish-elapsed').textContent);
      await act(() => tick(1150));
      expect(secondsOf(screen.getByTestId('publish-elapsed').textContent)).toBeGreaterThanOrEqual(Math.max(1, before));
      expect(f.calls.filter((c) => c === 'settings')).toHaveLength(1);
      // espera longa: o motivo na janela
      await act(() => tick(500));
      expect(screen.getByTestId('publish-live-notes').textContent).toMatch(/Esperando o servidor do VNbobo/);
      release(settingsOf(null));
      await waitFor(() => expect(phaseOf()).toBe('done'));
      seen.stop();
      expect(seen.texts.length).toBeGreaterThanOrEqual(2);
      expect(
        seen.texts.filter((t) => /-\s*\d/.test(t)),
        'relógio negativo',
      ).toEqual([]);
      expect(f.calls).toEqual(['settings', 'saves', 'build', 'status']);
    },
    T,
  );

  it(
    '"Publicando… -5 s" não volta: janela aberta há tempo (Publicar em…) e "Gerar o site" → 0 s',
    async () => {
      const f = fakes();
      const store = await openApp(f);
      await act(async () => {
        await openPublishWindow({ store, source: devSource() });
      });
      await waitFor(() => expect(phaseOf()).toBe('idle'));
      // a janela montada há mais de 1 s (o `now` da montagem ficava velho — W15, achado da AC1)
      await act(() => tick(1300));
      const seen = watchElapsed();
      // o build segura um pouco para o relógio aparecer
      const slow = f.publish.saves;
      f.publish.saves = async (t) => {
        await tick(300);
        return slow(t);
      };
      const clickAt = Date.now();
      fireEvent.click(againButton());
      await waitFor(() => expect(phaseOf()).toBe('done'));
      seen.stop();
      expect(seen.texts.length).toBeGreaterThanOrEqual(1);
      // o `now` velho da montagem (1,3 s antes) daria "-1 s"; do clique em diante: 0 s (ou o que passou de verdade)
      expectClockFromClick(seen, clickAt, /^Publicando… \d+ s/);
      expect(
        seen.texts.filter((t) => /-\s*\d/.test(t)),
        'relógio negativo',
      ).toEqual([]);
    },
    T,
  );
});
