/**
 * Verificar Jogo e Publicar no APP inteiro (happy-dom; projeto SINTÉTICO com um link quebrado de
 * propósito). (Na janela do Fluent o happy-dom marca a superfície `aria-hidden`: as consultas dentro
 * dela usam `hidden: true`.)
 *
 * - Jogo › Verificar Jogo abre o painel, o link quebrado aparece (como AVISO) e o clique leva ao slide
 *   e seleciona o objeto; a barra de status mostra a contagem; mudar o jogo deixa os achados "velhos";
 *   "Converter em links fixos" troca os `next`/`prev` fora das falas numa entrada só da história.
 * - Jogo › Publicar (rota falsa — `setPublishClient`): grava o que não estava salvo, sobe a versão do
 *   conteúdo quando um save cita o que saiu, mostra os passos, o resultado com "Colocar na internet"
 *   conferindo os limites de cada hospedagem, os links tirados da versão publicada, o .zip; a recusa
 *   leva ao slide do erro; fonte sem servidor diz o que fazer.
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { SectionFile } from '@vnbobo/format';
import { App } from '../src/app/App.tsx';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import type { PublishClient } from '../src/publish/client.ts';
import { publishView, setPublishClient } from '../src/publish/flow.ts';
import type { PublishEvent, PublishResult, SavesResponse } from '../src/publish/protocol.ts';
import { verifyView } from '../src/verify/state.ts';
import { syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
const APP_TEST_TIMEOUT_MS = 120_000;

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

/** Projeto sintético com b.s1 → slide que não existe; como fonte "do servidor" (`dev`) em memória. */
function brokenSource(kind: 'dev' | 'memory' = 'dev') {
  const { project, sections } = syntheticProject();
  const copy = JSON.parse(JSON.stringify(sections)) as SectionFile[];
  const b = copy.find((s) => s.chapter === 'b')!;
  (b.slides[0] as unknown as { objects: { on?: unknown }[] }).objects[0]!.on = {
    click: [{ do: 'goto', slide: 'a.s999' }],
  };
  const files: Record<string, string> = { 'project.json': JSON.stringify(project) };
  for (const s of copy) {
    const sec = project.chapters.find((c) => c.id === s.chapter)!.sections.find((x) => x.id === s.section)!;
    files[sec.file] = JSON.stringify(s);
  }
  const src = createMemorySource({ key: 'sintetico', label: 'sintético', files });
  return kind === 'dev' ? { ...src, kind: 'dev' as const, root: 'local' as const, id: 'sintetico' } : src;
}

async function openApp(source = brokenSource()): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(<App store={store} initial={{ source }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: APP_TEST_TIMEOUT_MS / 2 });
  await screen.findByTestId('editor-shell');
  return store;
}

async function ribbon(label: string): Promise<void> {
  fireEvent.click(screen.getByRole('tab', { name: 'Jogo' }));
  fireEvent.click(await screen.findByRole('button', { name: label }));
}

/**
 * Janelas do Fluent animam ao fechar; desmontar no meio CANCELA a animação — no navegador a promessa
 * `finished` cancelada nasce "tratada", no happy-dom não (o mesmo contorno de `thumbnails-app.test.tsx`).
 */
beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

describe('Verificar Jogo (painel)', () => {
  it(
    'link quebrado aparece como aviso, o clique leva ao objeto, a barra conta; mudar o jogo = achados velhos',
    async () => {
      const store = await openApp();
      await ribbon('Verificar Jogo');
      const pane = await screen.findByTestId('verify-pane');
      await within(pane).findByTestId('verify-summary');
      const v = verifyView(store.getState());
      expect(v.status).toBe('done');
      const group = within(pane).getByTestId('verify-group-flow.deadLink');
      expect(group.textContent).toMatch(/Links quebrados/);
      const item = within(group).getByTestId('verify-item');
      expect(item.getAttribute('data-slide')).toBe('b.s1');
      act(() => void fireEvent.click(item));
      expect(store.getState().selection).toMatchObject({ slide: 'b.s1', objects: ['b.s1/2'] });
      // barra de status: erros + avisos (o clique roda o Verificar de novo)
      const status = screen.getByTestId('status-warnings');
      expect(status.textContent).toContain(String(v.counts.errors + v.counts.warnings));
      // o jogo muda → "velhos"; Verificar de novo limpa
      act(() => void store.getState().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'mudou' }));
      await within(pane).findByTestId('verify-stale');
      fireEvent.click(within(pane).getByTestId('verify-run'));
      await waitFor(() => expect(within(pane).queryByTestId('verify-stale')).toBeNull());
      expect(verifyView(store.getState()).doc).toBe(store.getState().doc);
    },
    APP_TEST_TIMEOUT_MS,
  );

  it(
    'Converter em links fixos: os next/prev de hubs viram "Ir para" numa entrada; sequências comuns ficam; o grupo some',
    async () => {
      const store = await openApp();
      await ribbon('Verificar Jogo');
      const pane = await screen.findByTestId('verify-pane');
      const group = await within(pane).findByTestId('verify-group-links.relative');
      // informação: recolhido por padrão
      fireEvent.click(within(group).getByRole('button', { name: /Próximo\/Anterior/ }));
      const items = within(group).getAllByTestId('verify-item');
      // só o "voltar ao hub" (a.s6 → o hub a.s5); a.s2 → a.s4 é sequência comum aqui (o "Ir para" de b.s1 está
      // quebrado, então a.s4 não tem outra entrada) e a.s8 → a.s7 também
      expect(items.map((i) => i.getAttribute('data-slide'))).toEqual(['a.s6']);
      const past = store.getState().history.past.length;
      fireEvent.click(within(group).getByTestId('verify-pin-links'));
      expect(store.getState().history.past.length).toBe(past + 1);
      expect(store.getState().history.past.at(-1)?.label).toBe('Converter link em fixo');
      await waitFor(() => expect(within(pane).queryByTestId('verify-group-links.relative')).toBeNull());
      act(() => void store.getState().undo());
      expect(JSON.stringify(store.getState().doc!.slides['a.s6'])).toMatch(/"do":"prev"/);
    },
    APP_TEST_TIMEOUT_MS,
  );
});

/** Rota falsa: grava as chamadas e devolve o que o teste manda. */
function fakeClient(opts: {
  build: PublishEvent[];
  needsBump?: boolean;
  /** Resposta de `saves` (padrão: site na versão 1, projeto na 1; com `needsBump`, saíram 2 slides). */
  saves?: () => Partial<SavesResponse>;
}): PublishClient & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async status() {
      calls.push('status');
      return { outDir: 'C:/sites/sintetico', built: false, readOnly: false, building: false };
    },
    async saves() {
      calls.push('saves');
      return {
        published: true,
        publishedVersion: 1,
        currentVersion: 1,
        removedSlides: opts.needsBump ? 2 : 0,
        removedObjects: 0,
        removedVariables: [],
        affectsSaves: !!opts.needsBump,
        targetVersion: opts.needsBump ? 2 : 1,
        needsBump: !!opts.needsBump,
        sample: { slides: [], objects: [] },
        ...opts.saves?.(),
      };
    },
    async build(_t, onEvent) {
      calls.push('build');
      for (const e of opts.build) {
        await new Promise((d) => setTimeout(d, 1));
        onEvent(e);
      }
      return opts.build.at(-1)!;
    },
    async zip() {
      calls.push('zip');
      return { path: 'C:/sites/sintetico.zip', bytes: 1234, files: 1201, ms: 5 };
    },
    zipUrl: () => '/__vnbobo/publish/local/sintetico/zip',
    async open(_t, what) {
      calls.push(`open:${what}`);
    },
    async serve() {
      calls.push('serve');
      return 'http://127.0.0.1:1/sintetico/';
    },
  };
}

const RESULT: PublishResult = {
  outDir: 'C:/sites/sintetico',
  builtAt: '2026-10-15T12:00:00.000Z',
  files: [
    { path: 'index.html', size: 2000 },
    ...Array.from({ length: 1200 }, (_, i) => ({ path: `game/media/${i}.webp`, size: 1000 })),
  ],
  bytes: 1_202_000,
  ms: 1500,
  timings: { total: 1500 },
  notes: ['sem capa para a prévia de link'],
  warnings: [{ code: 'touch.smallTarget', severity: 'warn', message: 'botão pequeno', slideId: 'a.s2' }],
  neutralized: [{ slide: 'b.s1', object: 'b.s1/2', what: 'goto', target: 'a.s999' }],
  allowed: [],
};

describe('Publicar (janela)', () => {
  it(
    'grava, sobe a versão do conteúdo, mostra os passos e o resultado com os limites das hospedagens; .zip',
    async () => {
      const store = await openApp();
      const client = fakeClient({
        needsBump: true,
        build: [
          { t: 'step', step: 'prepare', label: 'Preparando o projeto' },
          { t: 'log', text: 'Projeto sintetico: 13 slides' },
          { t: 'step', step: 'verify', label: 'Verificando o jogo' },
          { t: 'step', step: 'assets', label: 'Imagens, sons e fontes' },
          { t: 'done', result: RESULT },
        ],
      });
      setPublishClient(store, client);
      act(() => void store.getState().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'não salvo' }));
      expect(store.getState().isDirty()).toBe(true);
      const cv = store.getState().doc!.project.contentVersion ?? 0;
      await ribbon('Publicar');
      const dialog = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(dialog.getAttribute('data-phase')).toBe('done'));
      expect(client.calls.slice(0, 3)).toEqual(['saves', 'build', 'status']);
      // gravou (e de novo depois de subir a versão do conteúdo)
      expect(store.getState().isDirty()).toBe(false);
      expect(store.getState().doc!.project.contentVersion).toBe(cv + 1);
      const v = publishView(store.getState());
      expect(v.notes.join(' ')).toMatch(/Projeto salvo/);
      expect(v.notes.join(' ')).toMatch(/Versão do conteúdo 1 → 2/);
      expect(v.done).toEqual(['prepare', 'verify', 'assets']);
      // resultado
      expect(within(dialog).getByTestId('publish-out').textContent).toBe('C:/sites/sintetico');
      const neutral = within(dialog).getByTestId('publish-neutralized');
      expect(neutral.textContent).toMatch(/1 link quebrado ficou fora/);
      const hosts = within(dialog).getByTestId('publish-hosts');
      const status = (id: string) => within(hosts).getByTestId(`publish-host-${id}`).getAttribute('data-status');
      expect(status('cloudflare')).toBe('over'); // 1.201 arquivos > 1.000
      expect(within(hosts).getByTestId('publish-host-cloudflare').textContent).toMatch(
        /1\.201 arquivos — o limite é 1\.000/,
      );
      expect(status('github')).toBe('warn');
      expect(status('vercel')).toBe('ok');
      // Exportar .zip
      fireEvent.click(within(dialog).getByTestId('publish-zip'));
      await within(dialog).findByTestId('publish-zip-done');
      expect(client.calls).toContain('zip');
      // modal no store enquanto aberta; fechar mantém o resultado
      expect(store.getState().view.modals.some((m) => m.startsWith('publish.dialog'))).toBe(true);
      fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar', hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      expect(store.getState().view.modals.some((m) => m.startsWith('publish.dialog'))).toBe(false);
      expect(publishView(store.getState()).result).toBe(RESULT);
    },
    APP_TEST_TIMEOUT_MS,
  );

  it(
    'recusa: mostra o motivo e o clique no erro leva ao slide (fechando a janela)',
    async () => {
      const store = await openApp();
      setPublishClient(
        store,
        fakeClient({
          build: [
            { t: 'step', step: 'prepare', label: 'Preparando o projeto' },
            {
              t: 'refused',
              refusal: {
                kind: 'verify',
                message: 'O jogo tem erros que impedem publicar (nada foi publicado).',
                reasons: [],
                details: ['Build recusado: o verificador encontrou ERROS (nada foi publicado)'],
                issues: [
                  {
                    code: 'font.unlicensed',
                    severity: 'error',
                    message: 'face própria "Comic Sans MS" é fonte proprietária (Microsoft/Monotype): nunca publicar',
                    slideId: 'a.s4',
                  },
                ],
              },
            },
          ],
        }),
      );
      await ribbon('Publicar');
      const dialog = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(dialog.getAttribute('data-phase')).toBe('refused'));
      const refused = within(dialog).getByTestId('publish-refused');
      expect(refused.textContent).toMatch(/Não foi possível publicar/);
      // o erro do verificador do build com o MESMO texto do painel Verificar Jogo
      fireEvent.click(
        within(refused).getByRole('button', {
          name: /A fonte "Comic Sans MS" incluída no projeto é da Microsoft\/Monotype e não pode ser publicada\.$/,
          hidden: true,
        }),
      );
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      expect(store.getState().selection.slide).toBe('a.s4');
    },
    APP_TEST_TIMEOUT_MS,
  );

  it(
    'recusa por patch do original: frase para o usuário; o texto da CLI fica recolhido em "Detalhes técnicos"',
    async () => {
      const store = await openApp();
      setPublishClient(
        store,
        fakeClient({
          build: [
            {
              t: 'refused',
              refusal: {
                kind: 'blocked',
                message: 'O jogo não pode ir para a internet como está (nada foi publicado).',
                reasons: [
                  '42 de 52 correções do jogo original ainda não estão neste projeto: o jogo iria ao ar com os erros que elas corrigem. Elas entram quando o jogo for importado de novo.',
                ],
                details: [
                  'Build recusado: 42 de 52 patch(es) obrigatório(s) NÃO aplicado(s) (DECISOES #10) (nada foi publicado)',
                  '  corrija patches/*.json (alvo, test, sourceHash) e reimporte: npm run vnbobo -- import subteste',
                ],
                issues: [],
              },
            },
          ],
        }),
      );
      await ribbon('Publicar');
      const dialog = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(dialog.getAttribute('data-phase')).toBe('refused'));
      const refused = within(dialog).getByTestId('publish-refused');
      expect(within(refused).getByTestId('publish-reasons').textContent).toMatch(/42 de 52 correções do jogo original/);
      const details = within(refused).getByTestId('publish-details') as HTMLDetailsElement;
      expect(details.open).toBe(false); // recolhido
      expect(details.textContent).toMatch(/Detalhes técnicos/);
      // o que aparece sem abrir os detalhes não tem jargão
      const visible = [...refused.querySelectorAll('*')]
        .filter((el) => !el.closest('details') && el.children.length === 0)
        .map((el) => el.textContent)
        .join(' ');
      expect(visible).not.toMatch(/DECISOES|npm run|patches\/|sourceHash/);
      expect(store.getState().history.past).toHaveLength(0);
    },
    APP_TEST_TIMEOUT_MS,
  );

  it(
    'publicar com a versão do conteúdo subindo: o 1º Ctrl+Z desfaz a edição do usuário, NÃO a versão',
    async () => {
      const store = await openApp();
      let published = 1;
      const client = fakeClient({
        build: [{ t: 'done', result: RESULT }],
        // o "site" lembra a última versão publicada; na 1ª publicação, um objeto do site tinha saído
        saves: () => {
          const cur = store.getState().doc!.project.contentVersion ?? 0;
          const affects = published === 1;
          const targetVersion = affects && cur <= published ? published + 1 : Math.max(cur, published);
          return {
            publishedVersion: published,
            currentVersion: cur,
            affectsSaves: affects,
            removedObjects: affects ? 1 : 0,
            removedSlides: 0,
            targetVersion,
            needsBump: targetVersion > cur,
          };
        },
      });
      const build = client.build.bind(client);
      client.build = async (t, onEvent) => {
        const last = await build(t, onEvent);
        published = store.getState().doc!.project.contentVersion ?? 0;
        return last;
      };
      setPublishClient(store, client);
      act(() => void store.getState().dispatch(setSlideNotes, { slide: 'a.s2', notes: 'editado' }));
      await ribbon('Publicar');
      const dialog = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(dialog.getAttribute('data-phase')).toBe('done'));
      const st = () => store.getState();
      expect(st().doc!.project.contentVersion).toBe(2);
      expect(st().isDirty()).toBe(false);
      expect(published).toBe(2);
      // a subida não é uma entrada da história: o Desfazer é o da edição do usuário
      expect(st().history.past.map((e) => e.label)).not.toContain('Nova versão do conteúdo');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Fechar', hidden: true }));
      await waitFor(() => expect(screen.queryByTestId('publish-dialog')).toBeNull());
      act(() => void st().undo());
      expect(st().doc!.slides['a.s2']!.notes ?? '').not.toBe('editado');
      expect(st().doc!.project.contentVersion).toBe(2); // a versão NÃO volta
      act(() => void st().redo());
      expect(st().doc!.slides['a.s2']!.notes).toBe('editado');
      expect(st().doc!.project.contentVersion).toBe(2);
      // publicar de novo sem mudança: a versão fica em 2 (nunca 1)
      await ribbon('Publicar');
      const again = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(again.getAttribute('data-phase')).toBe('done'));
      expect(st().doc!.project.contentVersion).toBe(2);
      expect(published).toBe(2);
    },
    APP_TEST_TIMEOUT_MS,
  );

  it(
    'projeto sem o servidor do VNbobo (pasta do computador): diz o que fazer, nada é chamado',
    async () => {
      const store = await openApp(brokenSource('memory'));
      const client = fakeClient({ build: [] });
      setPublishClient(store, client);
      await ribbon('Publicar');
      const dialog = await screen.findByTestId('publish-dialog');
      await waitFor(() => expect(dialog.getAttribute('data-phase')).toBe('failed'));
      expect(within(dialog).getByTestId('publish-failed').textContent).toMatch(/Salvar como/);
      expect(client.calls).toEqual([]);
    },
    APP_TEST_TIMEOUT_MS,
  );
});
