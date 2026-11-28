// @vitest-environment happy-dom
/**
 * W17 — conserto do grupo editor, partes de INTERFACE (projetos SINTÉTICOS):
 * - AMIGO-05: o botão Mochila vai para o canto do HUD que não cobre o conteúdo dos slides do capítulo (e avisa quando
 *   não há canto livre);
 * - AMIGO-06: os modelos das partes de componente (`{Teclado_digitado}`, as casas da Mochila) são desenhados como o
 *   jogo mostra ao começar; os do autor (`{Placar}`) continuam crus; o seletor de slides não mostra o código;
 * - AMIGO-08: a miniatura do projeto anterior que ficou na fila não é desenhada depois que outro projeto começou a abrir;
 * - AMIGO-09: o relatório da importação mostra cada caso em português ("o botão chama a macro Avancar ao clicar…");
 * - ROB-05: o desenho descartado solta as imagens (`src` sai — o vazamento pelo ouvinte de viewport do Chromium);
 * - ROB-06: o servidor do VNbobo fora do ar com o projeto aberto: aviso na barra; quando volta, o aviso sai, as
 *   imagens quebradas são pedidas de novo e o cache de miniaturas é esvaziado.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { SceneObject, Slide } from '@vnbobo/format';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { componentPreview } from '../src/components/preview.ts';
import { backpackPlace } from '../src/components/inventory/model.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { layItemText, reportGroups } from '../src/import/report.ts';
import { SERVER_DOWN_TEXT } from '../src/io/errors.ts';
import { installServerWatch, retryBrokenImages } from '../src/io/server-watch.ts';
import { objectText } from '../src/thumbnails/names.ts';
import { SlideThumb } from '../src/thumbnails/SlideThumb.tsx';
import { disposeView, thumbCache } from '../src/thumbnails/thumb-cache.ts';
import { syntheticProject } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';

afterEach(() => cleanup());
const tick = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms));

describe('W17 AMIGO-05 — botão Mochila fora do conteúdo dos slides', () => {
  it('título no canto de cima à direita: o botão vai para outro canto (nenhum slide coberto)', () => {
    const { project, sections } = syntheticProject();
    const slides = sections.flatMap((s) => s.slides);
    const W = project.stage.w;
    for (const s of slides) {
      s.objects.push({
        id: `${s.id}/titulo`,
        name: 'Título',
        kind: 'shape',
        x: W - 300,
        y: 8,
        w: 290,
        h: 60,
        geometry: { preset: 'rect' },
      } as SceneObject);
    }
    const doc = createDoc(project, sections);
    const p = backpackPlace({ doc, slide: 'a.s1', stage: stageOf(doc), selected: [], root: null });
    expect(p.covers).toBe(0);
    // não é o canto de cima à direita (onde está o título de todos os slides)
    const apart = p.box.y >= 68 || p.box.x + p.box.w <= W - 300;
    expect(apart).toBe(true);
    expect(p.box).not.toEqual(expect.objectContaining({ y: 12, x: W - p.box.w - 16 }));
  });
});

describe('W17 AMIGO-06 — modelos das partes de componente no palco', () => {
  it('o visor do teclado `{Teclado_digitado}` desenha vazio (o começo do jogo); o rótulo do autor `{Placar}` fica cru', () => {
    const base = fixtureDoc();
    const doc: EditorDoc = {
      ...base,
      project: {
        ...base.project,
        variables: [
          ...base.project.variables,
          { name: 'Teclado_digitado', type: 'string', initial: '', scope: 'series' },
          { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
        ],
      },
    };
    const id = Object.keys(doc.slides)[0]!;
    const label = (oid: string, text: string, part?: string): SceneObject =>
      ({
        id: `${id}/${oid}`,
        name: oid,
        kind: 'control',
        x: 0,
        y: 0,
        w: 100,
        h: 30,
        control: { type: 'label', text },
        ...(part ? { component: { type: 'keypad', version: 1, part } } : {}),
      }) as SceneObject;
    const slide: Slide = {
      ...doc.slides[id]!,
      objects: [label('display', '{Teclado_digitado}', 'display'), label('placar', 'Pontos: {Placar}')],
    };
    const drawn = componentPreview(doc, slide);
    const texts = drawn.objects.map((o) => (o.kind === 'control' && o.control.type === 'label' ? o.control.text : ''));
    expect(texts).toEqual(['', 'Pontos: {Placar}']);
    expect(componentPreview(doc, slide)).toBe(drawn); // memória (a miniatura não remonta)
    expect(objectText(slide.objects[0] as never)).toBe('');
    expect(objectText(slide.objects[1] as never)).toBe('Pontos: {Placar}');
  });
});

describe('W17 AMIGO-08 — miniatura velha na fila depois de trocar de projeto', () => {
  it('outro projeto começou a abrir: a miniatura da fila não desenha (as URLs já seriam do projeto novo)', async () => {
    const urls: string[] = [];
    const assets = {
      imageUrl: (ref: { asset: string }) => (urls.push(ref.asset), `/__vnbobo/local/novo/image/${ref.asset}`),
      mediaUrl: () => '',
    };
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(fixtureDoc(), 'x');
    const doc = store.getState().doc!;
    const slide = Object.values(doc.slides)[0]!;
    const env: EditorEnv = { store, source: null, assets: assets as never };
    const mount = () =>
      render(
        <FluentProvider theme={vnboboTheme}>
          <EditorEnvProvider env={env}>
            <SlideThumb slide={slide} stage={doc.project.stage} fonts={doc.project.fonts} width={160} />
          </EditorEnvProvider>
        </FluentProvider>,
      );
    const r = mount();
    act(() => void store.getState().beginOpen());
    await tick(80);
    expect(r.container.querySelector('[data-thumb] *')).toBeNull();
    r.unmount();
    thumbCache.clear();
    // sem troca: desenha
    const r2 = mount();
    await tick(80);
    expect(r2.container.querySelector('[data-thumb] *')).not.toBeNull();
  });
});

describe('W17 AMIGO-09 — relatório da importação em português', () => {
  it('"macro Avancar (click) sem regra no perfil generic" vira a frase leiga; o técnico vai na dica', () => {
    expect(layItemText('action.macroUnresolved', 'macro Avancar (click) sem regra no perfil generic')).toBe(
      'o botão chama a macro Avancar ao clicar, que o VNbobo ainda não sabe fazer',
    );
    const groups = reportGroups({
      warnings: [
        {
          code: 'action.macroUnresolved',
          severity: 'warn',
          message: 'macro Avancar (click) sem regra no perfil generic',
          slideId: 'a.s1',
        },
      ],
    } as never);
    expect(groups[0]?.items[0]).toMatchObject({
      message: 'o botão chama a macro Avancar ao clicar, que o VNbobo ainda não sabe fazer',
      technical: 'macro Avancar (click) sem regra no perfil generic',
    });
    expect(groups[0]?.items[0]?.message).not.toMatch(/perfil|generic|click/);
  });
});

describe('W17 ROB-05 — o desenho descartado solta as imagens', () => {
  it('disposeView tira o src das <img> antes do dispose', () => {
    const root = document.createElement('div');
    const img = document.createElement('img');
    img.setAttribute('src', '/__vnbobo/local/x/image/abc?w=160');
    root.appendChild(img);
    let disposed = false;
    disposeView({ root, dispose: () => void (disposed = true) } as never);
    expect(img.hasAttribute('src')).toBe(false);
    expect(disposed).toBe(true);
  });
});

describe('W17 ROB-06 — servidor do VNbobo fora do ar', () => {
  it('imagem que falha → aviso; o servidor volta → aviso sai, "voltou", imagens pedidas de novo, cache vazio', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(fixtureDoc(), 'x');
    let up = false;
    const fetcher = (async () => {
      if (!up) throw new TypeError('Failed to fetch');
      return new Response('[]', { status: 200 });
    }) as unknown as typeof fetch;
    const w = installServerWatch(store, { fetcher, pollMs: 20, doc: document });
    const img = document.createElement('img');
    img.setAttribute('src', '/__vnbobo/local/x/image/abc');
    document.body.appendChild(img);
    img.dispatchEvent(new Event('error'));
    await tick(10);
    expect(w.down).toBe(true);
    expect(store.getState().messages.some((m) => m.level === 'warning' && m.text === SERVER_DOWN_TEXT)).toBe(true);
    // outra falha enquanto fora: nenhum aviso a mais
    img.dispatchEvent(new Event('error'));
    await tick(10);
    expect(store.getState().messages.filter((m) => m.text === SERVER_DOWN_TEXT).length).toBe(1);
    up = true;
    await tick(80);
    expect(w.down).toBe(false);
    expect(store.getState().messages.some((m) => m.text === SERVER_DOWN_TEXT)).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toMatch(/O VNbobo voltou/);
    expect(thumbCache.size).toBe(0);
    w.dispose();
    img.remove();
  });

  it('retryBrokenImages: só as do servidor que falharam', () => {
    const a = document.createElement('img');
    a.setAttribute('src', '/__vnbobo/local/x/image/a');
    const b = document.createElement('img');
    b.setAttribute('src', 'https://exemplo.invalid/b.png');
    document.body.append(a, b);
    Object.defineProperty(a, 'complete', { value: true });
    Object.defineProperty(a, 'naturalWidth', { value: 0 });
    Object.defineProperty(b, 'complete', { value: true });
    Object.defineProperty(b, 'naturalWidth', { value: 0 });
    expect(retryBrokenImages(document)).toBe(1);
    expect(a.getAttribute('src')).toBe('/__vnbobo/local/x/image/a');
    a.remove();
    b.remove();
  });
});
