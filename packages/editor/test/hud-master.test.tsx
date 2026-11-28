/**
 * L08 — (k) o Slide Mestre (onde um usuário de PowerPoint procura "algo em TODOS os slides"), no APP INTEIRO (happy-dom,
 * fixture SINTÉTICA `vn` do formato — layouts de jogo; nada dos jogos):
 *
 * - a entrada **HUD do Capítulo (aparece em TODOS os slides)** na faixa da janela do Slide Mestre (contorno até o ponto
 *   de extensão pedido ao arquiteto do editor: um portal na faixa da janela) — clicar fecha o Slide Mestre e abre o
 *   Editar HUD do capítulo (o HUD é criado na hora);
 * - um Contador que ENTRA num layout (aqui pelo comando do Slide Mestre, como "Criar layout a partir da seleção…" faria)
 *   mostra DENTRO da janela a mensagem "isto só aparece nos slides com este layout" com o botão **Mover para o HUD**; o
 *   botão deixa o contador só no HUD.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ControlObject, Project, SceneObject } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import { defineCommand } from '../src/doc/command.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { HUD_MASTER_LABEL, HUD_MOVE_LABEL } from '../src/hud/model.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { openMaster } from '../src/layouts/state.ts';
import { savedProblems } from './logic-support.ts';
import { REPO_ROOT, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 180_000 });

const VN = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn');
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});

afterEach(() => cleanup());

function vnSource() {
  const project = JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')) as Project;
  project.variables = [...project.variables, { name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
  const files: Record<string, string> = { 'project.json': JSON.stringify(project, null, 2) };
  for (const c of project.chapters) for (const s of c.sections) files[s.file] = readFileSync(join(VN, s.file), 'utf8');
  const binary = new Map<string, Uint8Array>([
    ['assets/b0bddbff73a4d537.png', new Uint8Array(readFileSync(join(VN, 'assets', 'b0bddbff73a4d537.png')))],
  ]);
  return createMemorySource({ key: 'vn', label: 'vn (teste)', files, binary });
}

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(<App store={store} initial={{ source: vnSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

/** Um objeto entra num layout (o efeito de "Criar layout a partir da seleção…" com um Contador). */
const addToLayout = defineCommand<{ layout: string; object: SceneObject }>({
  id: 'test.addToLayout',
  label: 'Inserir no layout',
  apply(draft, args) {
    const l = draft.project.layouts!.find((x) => x.id === args.layout)!;
    l.objects = [...(l.objects ?? []), args.object];
  },
});

describe('L08 — (k) o HUD no Slide Mestre', () => {
  it('um Contador que entra num layout oferece "Mover para o HUD" DENTRO do Slide Mestre; a entrada do HUD na faixa', async () => {
    const store = await openApp();
    const first = store.getState().doc!.project.chapters[0]!.sections[0]!.slides[0]!;
    act(() => {
      store.getState().select({ slide: first, slides: [first], objects: [] });
      openMaster(store, { layout: 'fala' });
    });
    const win = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-master-window]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    // a entrada do HUD na faixa do Slide Mestre (o portal)
    const toolbar = within(win).getByRole('toolbar', { name: 'Slide Mestre' });
    const entry = await within(toolbar).findByRole('button', { name: HUD_MASTER_LABEL });
    // um Contador entra no layout (o gesto do Slide Mestre — uma entrada da história)
    const counter: ControlObject = {
      id: 'layout:fala/900',
      name: 'Placar',
      kind: 'control',
      x: 20,
      y: 16,
      w: 180,
      h: 40,
      control: { type: 'label', text: '{Placar} pts' },
      component: { type: 'counter', version: 1 },
    };
    act(() => {
      expect(store.getState().dispatch(addToLayout, { layout: 'fala', object: counter })).toBe(true);
    });
    // a mensagem do MESMO gesto, dentro da janela, com o botão
    const move = await waitFor(() => {
      const b = win.querySelector<HTMLButtonElement>('[data-master-message-action]');
      expect(b?.textContent).toBe(HUD_MOVE_LABEL);
      return b as HTMLButtonElement;
    });
    act(() => void fireEvent.click(move));
    const doc = store.getState().doc!;
    const inLayouts = (doc.project.layouts ?? []).flatMap((l) => l.objects ?? []).filter((o) => o.name === 'Placar');
    const hud = doc.project.chapters[0]!.hud!.slide;
    const inHud = doc.slides[hud]!.objects.filter((o) => o.name === 'Placar');
    expect(inLayouts).toHaveLength(0);
    expect(inHud).toHaveLength(1);
    expect(savedProblems(doc)).toEqual([]);
    // a entrada: fecha o Slide Mestre e abre o Editar HUD
    act(() => void fireEvent.click(entry));
    await waitFor(() => expect(document.querySelector('[data-master-window]')).toBeNull());
    expect(store.getState().selection.slide).toBe(hud);
  });
});
