// @vitest-environment happy-dom
/**
 * Acabamento F1 no celular (G7 — `docs/PLANO_F2.md`) sobre o player de verdade (happy-dom, fixture
 * `minimal`): controles dos minigames (disposição, multitoque, pausa, fim do módulo), opções dos módulos
 * nas Configurações + "Vencer minigame" no painel dev, folha de texto do celular, código de save (mostrar,
 * copiar, exportar arquivo, colar/importar — ida e volta com o armazenamento apagado; outro jogo
 * recusado), tela cheia (escondida sem a API), baixar capítulo (Cache API em memória) e o texto do
 * cartão de desafio. No Edge: `e2e-mobile.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BuildManifest, PlayerProfile, Project, SaveData, SectionFile, Slide } from '@vnbobo/format';
import { projectModules } from '@vnbobo/modules';
import {
  createMemoryBackend,
  createSaveStore,
  defineModule,
  encodeSaveCode,
  newGameState,
  snapshotSave,
  type ModuleContext,
} from '@vnbobo/runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATA_CACHE, MEDIA_CACHE, OFFLINE_CACHE } from '../src/offline.ts';
import {
  MemoryCaches,
  boot,
  fixtureProject,
  click,
  defaultFiles,
  destroyApps,
  fakeFetch,
  pointer,
  until,
  type FakeFiles,
} from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

const btn = (root: HTMLElement, action: string): HTMLElement | null =>
  root.querySelector(`[data-nv-action="${action}"]`);

// ---------------------------------------------------------------------------
// Controles dos minigames
// ---------------------------------------------------------------------------

/** Módulo de teste no lugar do `battle` da fixture: pede ↑ ↓ | Fogo em `split` e registra a entrada. */
function heliLike(trace: { up: boolean[]; fire: number }, layout: 'split' | 'dpad' = 'split') {
  return defineModule({
    id: 'battle',
    onEnter(ctx: ModuleContext) {
      ctx.controls(
        layout === 'split'
          ? { up: '↑', down: '↓', confirm: 'Fogo' }
          : { up: '↑', down: '↓', left: '←', right: '→', confirm: 'OK' },
        { layout },
      );
    },
    onTick(ctx: ModuleContext) {
      trace.up.push(ctx.input.held('up'));
      if (ctx.input.pressed('confirm')) trace.fire++;
      if (trace.fire >= 2) ctx.go.win();
    },
    devWin(ctx: ModuleContext) {
      ctx.go.win();
    },
  });
}

describe('controles de toque dos minigames no player', () => {
  it('split: ↑ segurado + Fogo tocado ao mesmo tempo chegam ao módulo; a pausa esconde e solta; o fim do módulo tira', async () => {
    const trace = { up: [] as boolean[], fire: 0 };
    const { app, root } = await boot('?slide=demo.s258', {
      deps: { modules: [heliLike(trace)], touch: () => true },
    });
    await until(() => root.querySelector('.nvp-controls-split') !== null);
    expect(app.hooks.touchControls?.()).toEqual({ layout: 'split', held: [] });
    // cartão do modo história NÃO aparece (o módulo roda)
    expect(btn(root, 'win')).toBeNull();
    const up = btn(root, 'touch-up') as HTMLElement;
    const fire = btn(root, 'touch-confirm') as HTMLElement;
    pointer(up, 'pointerdown', 1);
    await until(() => trace.up.at(-1) === true);
    pointer(fire, 'pointerdown', 2);
    pointer(fire, 'pointerup', 2);
    await until(() => trace.fire === 1);
    expect(app.hooks.touchControls?.()?.held).toEqual(['up']);
    // pausa: controles escondidos (classe) e o ↑ solto
    click(root, 'pause');
    await until(() => app.hooks.game?.()?.paused === true);
    expect(root.classList.contains('nvp-paused')).toBe(true);
    expect(app.hooks.touchControls?.()?.held).toEqual([]);
    click(root, 'resume');
    await until(() => app.hooks.game?.()?.paused === false);
    expect(root.classList.contains('nvp-paused')).toBe(false);
    await until(() => trace.up.at(-1) === false);
    // 2º tiro: o módulo vence → controles somem, o jogo segue para o onWin
    pointer(fire, 'pointerdown', 3);
    pointer(fire, 'pointerup', 3);
    await until(() => app.hooks.slide() === 'demo.s259');
    expect(root.querySelector('.nvp-controls')).toBeNull();
    expect(app.hooks.touchControls?.()).toBeNull();
    expect(app.hooks.game?.()?.state.vars['money']).toBe(250);
  });

  it('❚❚ com um 2º DEDO enquanto o 1º segura ↑ pausa (sem `click` do navegador); o primário segue pelo click (pedido 5 da G3)', async () => {
    const trace = { up: [] as boolean[], fire: 0 };
    const { app, root } = await boot('?dev=1&slide=demo.s258', {
      deps: { modules: [heliLike(trace)], touch: () => true },
    });
    await until(() => root.querySelector('.nvp-controls-split') !== null);
    const up = btn(root, 'touch-up') as HTMLElement;
    const pause = btn(root, 'pause') as HTMLElement;
    const ptr = (el: Element, type: string, id: number, isPrimary: boolean): void => {
      el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary, bubbles: true }));
    };
    ptr(up, 'pointerdown', 1, true);
    await until(() => trace.up.at(-1) === true);
    // o PRIMÁRIO no ❚❚ não age no pointerup (o click dele é que pausa — nunca duas vezes)
    ptr(pause, 'pointerdown', 9, true);
    ptr(pause, 'pointerup', 9, true);
    await new Promise((r) => setTimeout(r, 30));
    expect(app.hooks.game?.()?.paused).toBe(false);
    // 2º dedo (não primário): o navegador não gera click — o ❚❚ age no pointerup dele
    ptr(pause, 'pointerdown', 2, false);
    ptr(pause, 'pointerup', 2, false);
    await until(() => app.hooks.game?.()?.paused === true);
    expect(app.hooks.touchControls?.()?.held).toEqual([]);
    click(root, 'resume');
    await until(() => app.hooks.game?.()?.paused === false);
    // cancelado (gesto do sistema) não pausa; o "dev" também responde ao 2º dedo
    const pause2 = btn(root, 'pause') as HTMLElement;
    ptr(pause2, 'pointerdown', 3, false);
    ptr(pause2, 'pointercancel', 3, false);
    ptr(pause2, 'pointerup', 3, false);
    await new Promise((r) => setTimeout(r, 30));
    expect(app.hooks.game?.()?.paused).toBe(false);
    const dev = btn(root, 'dev-panel') as HTMLElement;
    ptr(dev, 'pointerdown', 4, false);
    ptr(dev, 'pointerup', 4, false);
    await until(() => btn(root, 'dev-win-module') !== null);
  });

  it('dpad: cruz à esquerda + OK; no PC (sem toque) nenhum controle aparece', async () => {
    const trace = { up: [] as boolean[], fire: 0 };
    const { root } = await boot('?slide=demo.s258', {
      deps: { modules: [heliLike(trace, 'dpad')], touch: () => true },
    });
    await until(() => root.querySelector('.nvp-controls-dpad .nvp-dpad') !== null);
    expect(root.querySelector('.nvp-ctl-right [data-nv-action="touch-confirm"]')?.textContent).toBe('OK');
    // nada para ler embaixo à esquerda: o direcional fica no canto de sempre
    expect(btn(root, 'touch-dpad')?.parentElement?.style.left).toBe('10px');
    destroyApps();
    const pc = await boot('?slide=demo.s258', { deps: { modules: [heliLike(trace, 'dpad')], touch: () => false } });
    await until(() => (pc.app.hooks.game?.()?.stats().frames ?? 0) > 3);
    expect(pc.root.querySelector('.nvp-controls')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Configurações: opções dos módulos; painel dev
// ---------------------------------------------------------------------------

describe('direcional fora do texto (W7, aceitação dos jogos)', () => {
  it('dpad: uma resposta embaixo à esquerda faz o direcional sair de cima dela (livre); a caixa escondida não conta', async () => {
    const files = defaultFiles();
    const sec = files['chapters/demo/main.0.json'] as SectionFile;
    const answer = (id: string, hidden: boolean) => ({
      id,
      name: 'resposta',
      kind: 'shape' as const,
      x: 10,
      y: 480,
      w: 300,
      h: 50,
      hidden,
      geometry: { preset: 'rect' as const },
      fill: { type: 'none' as const },
      text: {
        insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
        anchor: 'ctr' as const,
        wrap: true,
        autofit: 'none' as const,
        paragraphs: [
          { align: 'ctr' as const, runs: [{ text: 'Resposta de baixo', font: 'Calibri', size: 20, color: '#FFFFFF' }] },
        ],
      },
    });
    const withAnswer = (hidden: boolean): FakeFiles => {
      const f = JSON.parse(JSON.stringify(files)) as FakeFiles;
      const s = f['chapters/demo/main.0.json'] as SectionFile;
      s.slides = sec.slides.map((sl) =>
        sl.id === 'demo.s258' ? ({ ...sl, objects: [answer('demo.s258/90', hidden)] } as Slide) : sl,
      );
      return f;
    };
    const trace = { up: [] as boolean[], fire: 0 };
    const { app, root } = await boot('?slide=demo.s258', {
      files: withAnswer(false),
      deps: { modules: [heliLike(trace, 'dpad')], touch: () => true },
    });
    await until(() => root.querySelector('.nvp-controls-dpad .nvp-dpad') !== null);
    const spot = app.hooks.touchControls?.()?.dpad;
    expect(spot?.standard).toBe(false);
    expect(spot?.blocked).toBe(0);
    // a caixa (pt → px pelo encaixe) e o direcional não se encostam
    const fit = { scale: Math.min(window.innerWidth / 960, window.innerHeight / 540) };
    const offY = (window.innerHeight - 540 * fit.scale) / 2;
    const offX = (window.innerWidth - 960 * fit.scale) / 2;
    expect(spot?.left).toBeGreaterThanOrEqual(offX + (10 + 300) * fit.scale);
    expect(offY + 480 * fit.scale).toBeLessThan((spot?.top ?? 0) + (spot?.size ?? 0));
    expect(btn(root, 'touch-dpad')?.parentElement?.style.left).toBe(`${spot?.left}px`);
    destroyApps();
    // a mesma caixa ESCONDIDA: o direcional volta ao canto de sempre
    const quiet = await boot('?slide=demo.s258', {
      files: withAnswer(true),
      deps: { modules: [heliLike(trace, 'dpad')], touch: () => true },
    });
    await until(() => quiet.root.querySelector('.nvp-controls-dpad .nvp-dpad') !== null);
    expect(quiet.app.hooks.touchControls?.()?.dpad?.standard).toBe(true);
  });
});

describe('opções dos módulos e "Vencer minigame"', () => {
  it('Configurações: um interruptor por opção dos módulos registrados (grava prefs.modules[id][key])', async () => {
    const { app, root, backend } = await boot('?dev=1&modules=all', { tap: true });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'settings');
    await until(() => root.querySelector('.nvp-settings-screen') !== null);
    const infos = projectModules(defaultFiles()['project.json'] as Project, 'all').filter((m) => m.registered);
    const options = infos.flatMap((m) => m.options.map((o) => ({ id: m.id, ...o })));
    // o registro tem opções (battle: balanceamento original) — sem elas este teste não diria nada
    expect(options.length).toBeGreaterThan(0);
    for (const o of options) {
      const input = root.querySelector(`[data-nv-action="module-${o.id}-${o.key}"]`) as HTMLInputElement;
      expect(input, `interruptor de ${o.id}.${o.key}`).not.toBeNull();
      expect(input.checked).toBe(false);
      input.checked = true;
      input.dispatchEvent(new Event('change'));
    }
    click(root, 'back');
    const store = createSaveStore('minimal', backend);
    await until(() => false === false);
    const prof = await store.profile();
    for (const o of options) expect(prof.prefs.modules?.[o.id]?.[o.key]).toEqual(o.on);
    // desligar tira a chave
    click(root, 'settings');
    await until(() => root.querySelector('.nvp-settings-screen') !== null);
    const first = options[0] as (typeof options)[number];
    const input = root.querySelector(`[data-nv-action="module-${first.id}-${first.key}"]`) as HTMLInputElement;
    expect(input.checked).toBe(true);
    input.checked = false;
    input.dispatchEvent(new Event('change'));
    click(root, 'back');
    expect((await store.profile()).prefs.modules?.[first.id]?.[first.key]).toBeUndefined();
  });

  it('sem ?dev=1 só os módulos PRONTOS mostram opção (os em teste viram cartão e não têm o que ajustar)', async () => {
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'settings');
    await until(() => root.querySelector('.nvp-settings-screen') !== null);
    const ready = projectModules(defaultFiles()['project.json'] as Project).filter((m) => m.registered);
    const shown = root.querySelectorAll('[data-nv-action^="module-"]').length;
    expect(shown).toBe(ready.reduce((n, m) => n + m.options.length, 0));
    expect(btn(root, 'story-mode')).not.toBeNull();
  });

  it('painel dev (?dev=1, botão "dev" no celular): "Vencer minigame" termina o módulo com vitória', async () => {
    const trace = { up: [] as boolean[], fire: 0 };
    const { app, root } = await boot('?dev=1&slide=demo.s258', {
      deps: { modules: [heliLike(trace)], touch: () => true },
    });
    await until(() => root.querySelector('.nvp-controls') !== null);
    click(root, 'dev-panel');
    await until(() => btn(root, 'dev-win-module') !== null);
    click(root, 'dev-win-module');
    await until(() => app.hooks.slide() === 'demo.s259');
    expect(app.hooks.game?.()?.state.vars['money']).toBe(250);
    // sem módulo rodando: avisa
    click(root, 'dev-win-module');
    await until(() => root.querySelector('.nvp-toast')?.textContent === 'Nenhum minigame rodando');
  });
});

// ---------------------------------------------------------------------------
// Folha de texto do celular (campo do slide coberto pelo teclado)
// ---------------------------------------------------------------------------

function filesWithField(): FakeFiles {
  const files = defaultFiles();
  const p = files['project.json'] as Project;
  const sec = files['chapters/demo/main.0.json'] as SectionFile;
  p.variables.push({ name: 'senha', type: 'string', initial: '', scope: 'series' });
  (p.chapters[0] as Project['chapters'][number]).sections[0]?.slides.push('demo.s260');
  sec.slides.push({
    id: 'demo.s260',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    advance: { onClick: false },
    objects: [
      {
        id: 'demo.s260/2',
        name: 'Senha',
        kind: 'control',
        x: 300,
        y: 470, // terço de baixo, pequeno (como a chave mestra do ep3)
        w: 200,
        h: 25,
        control: { type: 'textInput', variable: 'senha', password: true, maxLength: 12 },
      },
    ],
  } as unknown as Slide);
  return files;
}

describe('folha de texto (celular): o campo do slide não fica embaixo do teclado', () => {
  it('tocar no campo abre a folha no topo (campo grande); OK escreve a variável; Esc cancela; tocar fora confirma', async () => {
    const { app, root } = await boot('?slide=demo.s260', { files: filesWithField(), deps: { touch: () => true } });
    await until(() => app.hooks.slide() === 'demo.s260');
    const field = root.querySelector('.nv-input') as HTMLInputElement;
    field.focus();
    await until(() => root.querySelector('.nvp-sheet') !== null);
    const sheetInput = root.querySelector('.nvp-sheet-input') as HTMLInputElement;
    expect(sheetInput.type).toBe('password');
    expect(sheetInput.maxLength).toBe(12);
    expect(document.activeElement).toBe(sheetInput);
    sheetInput.value = 'abc';
    click(root, 'sheet-ok');
    await until(() => app.hooks.game?.()?.state.vars['senha'] === 'abc');
    expect(root.querySelector('.nvp-sheet')).toBeNull();
    expect(field.value).toBe('abc');
    // Esc: nada muda
    field.focus();
    await until(() => root.querySelector('.nvp-sheet') !== null);
    const s2 = root.querySelector('.nvp-sheet-input') as HTMLInputElement;
    expect(s2.value).toBe('abc');
    s2.value = 'zzz';
    s2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => root.querySelector('.nvp-sheet') === null);
    expect(app.hooks.game?.()?.state.vars['senha']).toBe('abc');
    // tocar fora (no palco) confirma ANTES do toque
    field.focus();
    await until(() => root.querySelector('.nvp-sheet') !== null);
    (root.querySelector('.nvp-sheet-input') as HTMLInputElement).value = 'xyz';
    pointer(root.querySelector('.nvp-host') as HTMLElement, 'pointerdown', 5, 10, 10);
    await until(() => app.hooks.game?.()?.state.vars['senha'] === 'xyz');
    expect(root.querySelector('.nvp-sheet')).toBeNull();
  });

  it('no PC (mouse) o campo do slide é usado direto (sem folha)', async () => {
    const { app, root } = await boot('?slide=demo.s260', { files: filesWithField(), deps: { touch: () => false } });
    await until(() => app.hooks.slide() === 'demo.s260');
    (root.querySelector('.nv-input') as HTMLInputElement).focus();
    await new Promise((r) => setTimeout(r, 50));
    expect(root.querySelector('.nvp-sheet')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Código de save e arquivo
// ---------------------------------------------------------------------------

/** Save VÁLIDO da fixture (estado novo), com mudanças. */
function validSave(over: Partial<SaveData> = {}): SaveData {
  const p = fixtureProject();
  const st = newGameState(p, { seed: 't' });
  return { ...snapshotSave(st, p, '1', new Date('2026-10-13T00:00:00Z'), 'current'), ...over };
}

async function saveSlot1(root: HTMLElement, app: Awaited<ReturnType<typeof boot>>['app']): Promise<void> {
  click(root, 'pause');
  await until(() => btn(root, 'save') !== null);
  click(root, 'save');
  await until(() => btn(root, 'slot-1') !== null);
  click(root, 'slot-1');
  await until(() => root.querySelector('.nvp-toast')?.textContent === 'Jogo salvo');
  click(root, 'quit');
  await until(() => app.hooks.screen?.() === 'title' && btn(root, 'load') !== null);
}

describe('código de save na interface', () => {
  it('slot 1 → código (copiar, exportar) → armazenamento apagado → colar → mesmo slide e variáveis; arquivo idem', async () => {
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (t: string) => (written.push(t), Promise.resolve()) },
    });
    const a = await boot('?slide=demo.s257');
    await until(() => a.app.hooks.slide() === 'demo.s257');
    a.app.hooks.game?.()?.setVar('money', 777);
    await saveSlot1(a.root, a.app);
    click(a.root, 'load');
    await until(() => btn(a.root, 'code-1') !== null);
    expect(btn(a.root, 'code-2')).toBeNull(); // slot vazio não tem código
    click(a.root, 'code-1');
    await until(() => a.root.querySelector('.nvp-code') !== null);
    const code = (a.root.querySelector('.nvp-code') as HTMLTextAreaElement).value;
    expect(code.startsWith('NV1.')).toBe(true);
    click(a.root, 'copy-code');
    await until(() => written.length === 1);
    expect(written[0]).toBe(code);
    // exportar arquivo: o Blob do download
    let blob: Blob | null = null;
    let fileName = '';
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x'));
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      fileName = this.download;
    });
    click(a.root, 'export-file');
    expect(fileName).toBe('minimal-slot1.txt');
    const fileText = await (blob as unknown as Blob).text();
    expect(fileText).toContain(code);
    destroyApps();

    // armazenamento APAGADO (backend novo) → Carregar → Colar código
    const b = await boot('');
    await until(() => b.app.hooks.screen?.() === 'title');
    expect(btn(b.root, 'continue')).toBeNull();
    click(b.root, 'load');
    await until(() => btn(b.root, 'paste-code') !== null);
    click(b.root, 'paste-code');
    await until(() => b.root.querySelector('.nvp-paste-screen') !== null);
    const area = b.root.querySelector('[data-nv-action="paste-text"]') as HTMLTextAreaElement;
    // quebrado em linhas e com texto em volta (mensageiro): ainda vale
    area.value = `meu save:\n${code.slice(0, 40)}\n${code.slice(40)}\nvaleu`;
    click(b.root, 'paste-load');
    await until(() => b.app.hooks.slide() === 'demo.s257' && b.app.hooks.screen?.() === 'game');
    expect(b.app.hooks.game?.()?.state.vars['money']).toBe(777);
    // ficou guardado: Sair → Continuar = o mesmo
    click(b.root, 'pause');
    await until(() => btn(b.root, 'quit') !== null);
    click(b.root, 'quit');
    await until(() => btn(b.root, 'continue') !== null);
    click(b.root, 'continue');
    await until(() => b.app.hooks.slide() === 'demo.s257' && b.app.hooks.screen?.() === 'game');
    expect(b.app.hooks.game?.()?.state.vars['money']).toBe(777);
    destroyApps();

    // arquivo num armazenamento apagado
    const c = await boot('');
    await until(() => c.app.hooks.screen?.() === 'title');
    await c.app.importFile(new Blob([fileText], { type: 'text/plain' }));
    await until(() => c.app.hooks.slide() === 'demo.s257' && c.app.hooks.screen?.() === 'game');
    expect(c.app.hooks.game?.()?.state.vars['money']).toBe(777);
  });

  it('código de OUTRO jogo e lixo: recusados com mensagem clara (nada carrega)', async () => {
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'load');
    await until(() => btn(root, 'paste-code') !== null);
    click(root, 'paste-code');
    await until(() => root.querySelector('.nvp-paste-screen') !== null);
    const area = root.querySelector('[data-nv-action="paste-text"]') as HTMLTextAreaElement;
    area.value = encodeSaveCode(validSave({ projectId: 'outro-jogo' }));
    click(root, 'paste-load');
    const err = (): string => root.querySelector('.nvp-error')?.textContent ?? '';
    await until(() => err() !== '');
    expect(err()).toContain('outro jogo');
    area.value = 'olá, tudo bem?';
    click(root, 'paste-load');
    await until(() => err().includes('não parece'));
    area.value = 'NV1.abcdefgh';
    click(root, 'paste-load');
    await until(() => err().includes('incompleto'));
    expect(app.hooks.screen?.()).toBe('title');
  });

  it('slots cheios: o save importado pede o slot a substituir', async () => {
    const backend = createMemoryBackend();
    const store = createSaveStore('minimal', backend);
    for (const slotId of ['1', '2', '3'])
      await store.write(validSave({ slotId, vars: { ...validSave().vars, money: 1 } }));
    const { app, root } = await boot('', { backend });
    await until(() => app.hooks.screen?.() === 'title');
    click(root, 'load');
    await until(() => btn(root, 'paste-code') !== null);
    click(root, 'paste-code');
    await until(() => root.querySelector('.nvp-paste-screen') !== null);
    (root.querySelector('[data-nv-action="paste-text"]') as HTMLTextAreaElement).value = encodeSaveCode(
      validSave({ slideId: 'demo.s257', history: ['demo.s257'], vars: { ...validSave().vars, money: 42 } }),
    );
    click(root, 'paste-load');
    await until(() => btn(root, 'import-slot-2') !== null);
    click(root, 'import-slot-2');
    await until(() => app.hooks.slide() === 'demo.s257');
    expect((await store.read('2'))?.vars['money']).toBe(42);
    expect((await store.read('1'))?.vars['money']).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Tela cheia
// ---------------------------------------------------------------------------

describe('tela cheia (título e pausa)', () => {
  it('sem a Fullscreen API: nenhum botão', async () => {
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    expect(root.querySelector('.nvp-fsbtn')).toBeNull();
  });

  it('com a API: ícone no título liga/desliga; "Tela cheia" na pausa nativa', async () => {
    let fsEl: Element | null = null;
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
    const req = vi.fn(() => {
      fsEl = document.documentElement;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    });
    (document.documentElement as unknown as { requestFullscreen: unknown }).requestFullscreen = req;
    (document as unknown as { exitFullscreen: unknown }).exitFullscreen = () => {
      fsEl = null;
      document.dispatchEvent(new Event('fullscreenchange'));
      return Promise.resolve();
    };
    try {
      const { app, root } = await boot('');
      await until(() => app.hooks.screen?.() === 'title');
      const fs = root.querySelector('[data-nv-action="fullscreen"]') as HTMLElement;
      expect(fs).not.toBeNull();
      expect(fs.getAttribute('aria-label')).toBe('Tela cheia');
      fs.click();
      await until(() => fs.getAttribute('aria-label') === 'Sair da tela cheia');
      expect(req).toHaveBeenCalled();
      fs.click();
      await until(() => fs.getAttribute('aria-label') === 'Tela cheia');
      click(root, 'new-game');
      await until(() => app.hooks.slide() === 'demo.s256');
      click(root, 'pause');
      await until(() => btn(root, 'fullscreen-pause') !== null);
      // ícone no canto da pausa nativa (não um item da lista)
      expect(btn(root, 'fullscreen-pause')?.getAttribute('aria-label')).toBe('Tela cheia');
      expect(btn(root, 'fullscreen-pause')?.closest('.nvp-col')).toBeNull();
    } finally {
      delete (document as unknown as Record<string, unknown>)['fullscreenEnabled'];
      delete (document as unknown as Record<string, unknown>)['fullscreenElement'];
      delete (document.documentElement as unknown as Record<string, unknown>)['requestFullscreen'];
    }
  });
});

// ---------------------------------------------------------------------------
// Baixar capítulo (Cache API em memória)
// ---------------------------------------------------------------------------

describe('baixar capítulo para jogar sem internet', () => {
  it('os nomes de cache são os do service worker (vite.config.ts)', () => {
    const cfg = readFileSync(resolve(import.meta.dirname, '../vite.config.ts'), 'utf8');
    expect(cfg).toContain(`cacheName: '${MEDIA_CACHE}'`);
    expect(cfg).toContain(`cacheName: '${DATA_CACHE}'`);
    expect(cfg).toMatch(/rangeRequests:\s*true/);
    expect(cfg).toMatch(/clientsClaim:\s*true/);
  });

  it('Capítulos → Baixar: tudo do capítulo no cache (pedaços, imagens, fontes, project/build) → offline acha tudo; Remover limpa', async () => {
    const caches = new MemoryCaches();
    const files = defaultFiles();
    const net = fakeFetch(files);
    const mem = new Map<string, string>();
    const estimates = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    const { app, root } = await boot('', { files, deps: { offline: { caches, fetch: net }, estimates } });
    await until(() => app.hooks.screen?.() === 'title');
    // um capítulo só: "Capítulos" aparece porque dá para baixar
    click(root, 'chapters');
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(btn(root, 'offline-download-demo')?.textContent).toBe('Baixar capítulo');
    click(root, 'offline-download-demo');
    // W7: o TAMANHO antes de baixar (só os pedaços JSON foram lidos; nenhuma imagem/fonte no cache ainda)
    await until(() => btn(root, 'offline-confirm-demo') !== null);
    expect(root.querySelector('.nvp-offline-status')?.textContent).toMatch(/^Baixar \d+ KB para jogar sem internet\?/);
    expect(caches.keys(MEDIA_CACHE)).toEqual([]);
    click(root, 'offline-confirm-demo');
    await until(() => (root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    const media = caches
      .keys(MEDIA_CACHE)
      .map((u) => u.replace(/^.*\/game\//, ''))
      .sort();
    const data = caches
      .keys(DATA_CACHE)
      .map((u) => u.replace(/^.*\/game\//, ''))
      .sort();
    expect(media).toEqual(['fonts/x.woff2', 'media/b0bddbff73a4d537.webp']);
    expect(data).toEqual(['build.json', 'chapters/demo/main.0.json', 'fonts/fonts.css', 'project.json']);
    expect(caches.keys(OFFLINE_CACHE)).toHaveLength(1);
    // reabrir a tela: continua "Baixado"
    click(root, 'back');
    await until(() => btn(root, 'chapters') !== null);
    click(root, 'chapters');
    await until(() => (root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    // Remover
    click(root, 'offline-remove-demo');
    await until(() => btn(root, 'offline-download-demo') !== null);
    expect(caches.keys(MEDIA_CACHE)).toEqual([]);
    expect(caches.keys(DATA_CACHE)).toEqual([]);
    expect(caches.keys(OFFLINE_CACHE)).toEqual([]);
    // o tamanho ficou lembrado (este build): o botão já o mostra e baixa sem perguntar de novo
    expect(btn(root, 'offline-download-demo')?.textContent).toMatch(/^Baixar capítulo \(\d+ KB\)$/);
    click(root, 'offline-download-demo');
    await until(() => (root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    expect(btn(root, 'offline-confirm-demo')).toBeNull();
  });

  it('build novo com CONTEÚDO novo = "versão nova para baixar"; falha de rede no meio = não marca como baixado', async () => {
    const caches = new MemoryCaches();
    const files = defaultFiles();
    const net = fakeFetch(files);
    const first = await boot('', { files, deps: { offline: { caches, fetch: net } } });
    await until(() => first.app.hooks.screen?.() === 'title');
    click(first.root, 'chapters');
    await until(() => btn(first.root, 'offline-download-demo') !== null);
    click(first.root, 'offline-download-demo');
    // "Agora não" volta ao botão (com o tamanho no rótulo quando o aparelho lembra); depois baixa de verdade
    await until(() => btn(first.root, 'offline-later-demo') !== null);
    click(first.root, 'offline-later-demo');
    await until(() => btn(first.root, 'offline-download-demo') !== null);
    expect(caches.keys(OFFLINE_CACHE)).toEqual([]);
    click(first.root, 'offline-download-demo');
    await until(
      () =>
        btn(first.root, 'offline-confirm-demo') !== null ||
        (first.root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
    );
    if (btn(first.root, 'offline-confirm-demo')) click(first.root, 'offline-confirm-demo');
    await until(() => (first.root.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'));
    destroyApps();
    const files2 = defaultFiles();
    (files2['build.json'] as { builtAt: string }).builtAt = '2026-10-14T00:00:00.000Z';
    // W18 (REG-01): só o `builtAt` trocado é o MESMO conteúdo (adotado sem aviso — `w18.test.ts`); aqui a imagem mudou
    // (outro arquivo, nome com outro hash): o capítulo baixado é de verdade de uma versão anterior
    const img = (files2['build.json'] as BuildManifest).images['b0bddbff73a4d537'];
    if (img) img.file = 'media/b0bddbff73a4d537.v2.webp';
    files2['media/b0bddbff73a4d537.v2.webp'] = 'RIFFWEBP2';
    const second = await boot('', { files: files2, deps: { offline: { caches, fetch: fakeFetch(files2) } } });
    await until(() => second.app.hooks.screen?.() === 'title');
    click(second.root, 'chapters');
    await until(() => (second.root.querySelector('.nvp-offline-status')?.textContent ?? '').includes('versão nova'));
    destroyApps();
    // rede falhando num arquivo: toast e o capítulo NÃO fica baixado
    const caches3 = new MemoryCaches();
    const files3 = defaultFiles();
    delete files3['media/b0bddbff73a4d537.webp'];
    const third = await boot('', { files: files3, deps: { offline: { caches: caches3, fetch: fakeFetch(files3) } } });
    await until(() => third.app.hooks.screen?.() === 'title');
    click(third.root, 'chapters');
    await until(() => btn(third.root, 'offline-download-demo') !== null);
    click(third.root, 'offline-download-demo');
    await until(
      () =>
        btn(third.root, 'offline-confirm-demo') !== null ||
        (third.root.querySelector('.nvp-toast')?.textContent ?? '').includes('Não deu para baixar tudo'),
    );
    if (btn(third.root, 'offline-confirm-demo')) click(third.root, 'offline-confirm-demo');
    await until(() => (third.root.querySelector('.nvp-toast')?.textContent ?? '').includes('Não deu para baixar tudo'));
    await until(() => btn(third.root, 'offline-download-demo') !== null);
    expect(caches3.keys(OFFLINE_CACHE)).toEqual([]);
  });

  it('sem service worker (dev, testes) não há botão de baixar (e o título de 1 capítulo não ganha "Capítulos")', async () => {
    const { app, root } = await boot('');
    await until(() => app.hooks.screen?.() === 'title');
    expect(btn(root, 'chapters')).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Cartão de desafio e ❚❚
// ---------------------------------------------------------------------------

describe('cartão de desafio e botão de pausa', () => {
  it('o cartão diz por que apareceu: minigame que não chegou × "pular minigames" ligado', async () => {
    // o cartão do fixture (`builtin:battle` sem `params.enemy`): SEM módulo registrado — com a batalha `ready` (W6), o
    // registro padrão a rodaria no lugar do cartão (e ela falharia sem inimigo)
    const a = await boot('?slide=demo.s258', { deps: { modules: [] } });
    await until(() => btn(a.root, 'win') !== null);
    expect(a.root.querySelector('.nvp-challenge')?.textContent).toContain('ainda não chegou');
    destroyApps();
    const backend = createMemoryBackend();
    const store = createSaveStore('minimal', backend);
    const prof = await store.profile();
    prof.prefs.storyMode = true;
    await store.saveProfile(prof);
    const b = await boot('?slide=demo.s258', { backend, deps: { modules: [] } });
    await until(() => btn(b.root, 'win') !== null);
    expect(b.root.querySelector('.nvp-challenge')?.textContent).toContain('pular os minigames');
  });

  it('o ❚❚ sabe onde está (gancho pauseSpot) e não cobre objetos com toque do slide', async () => {
    const { app } = await boot('?slide=demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    const spot = app.hooks.pauseSpot?.();
    expect(spot).not.toBeNull();
    expect(spot?.blocked).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Configurações dentro do episódio + gravação na hora (notas 7 e 8 da G3, retomada de 14/10 18h)
// ---------------------------------------------------------------------------

/** Fixture + slide de pausa do capítulo (oculto) com "Despausar" e "Salvar" no canto de cima à DIREITA. */
function filesWithPauseSlide(): FakeFiles {
  const files = defaultFiles();
  const p = files['project.json'] as Project;
  const sec = files['chapters/demo/main.0.json'] as SectionFile;
  const obj = (id: string, y: number, onClick: Slide['onEnter']): Slide['objects'][number] =>
    ({
      id,
      name: id,
      kind: 'shape',
      x: 820,
      y,
      w: 130,
      h: 70,
      ui: true,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#334455' },
      on: { click: onClick ?? [] },
    }) as Slide['objects'][number];
  sec.slides.push({
    id: 'demo.s260',
    hidden: true,
    background: { type: 'solid', color: '#000000' },
    objects: [obj('demo.s260/1', 10, [{ do: 'resume' }]), obj('demo.s260/2', 90, [{ do: 'save' }])],
    advance: { onClick: false },
  } as Slide);
  const ch = p.chapters[0] as Project['chapters'][number];
  const main = ch.sections[0] as Project['chapters'][number]['sections'][number];
  main.slides.push('demo.s260');
  main.hidden = [...(main.hidden ?? []), 'demo.s260'];
  ch.pauseSlide = 'demo.s260';
  return files;
}

/** Fullscreen API falsa (o happy-dom não tem); devolve a limpeza. */
function fakeFullscreenApi(): () => void {
  let fsEl: Element | null = null;
  Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, get: () => true });
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsEl });
  (document.documentElement as unknown as { requestFullscreen: unknown }).requestFullscreen = () => {
    fsEl = document.documentElement;
    document.dispatchEvent(new Event('fullscreenchange'));
    return Promise.resolve();
  };
  return () => {
    delete (document as unknown as Record<string, unknown>)['fullscreenEnabled'];
    delete (document as unknown as Record<string, unknown>)['fullscreenElement'];
    delete (document.documentElement as unknown as Record<string, unknown>)['requestFullscreen'];
  };
}

/** Espera o perfil GRAVADO no armazenamento satisfazer `pred`. */
async function profileSaved(
  backend: Parameters<typeof createSaveStore>[1],
  pred: (p: PlayerProfile) => boolean,
): Promise<void> {
  const store = createSaveStore('minimal', backend);
  const t0 = Date.now();
  while (!pred(await store.profile())) {
    if (Date.now() - t0 > 3000) throw new Error('o perfil não foi gravado');
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * Plantão (fechamento da 2b — pedido 1 da F8.08): com `audioChannels` ligado, projeto SEM áudio mostra o aviso e
 * nenhuma barra; estes testes da barra da Música ganham uma faixa sintética (o arquivo nunca é tocado aqui).
 */
function musicFiles(): FakeFiles {
  const files = defaultFiles();
  const p = files['project.json'] as Project;
  const id = 'ab'.repeat(8);
  p.assets[id] = {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${id}.wav`,
    bytes: 44,
    durationMs: 1000,
    originalName: 'tema.wav',
    origin: [{ file: 'sintetico', part: 'tema.wav' }],
  } as Project['assets'][string];
  p.tracks = [{ id: 'Tema', asset: id, loop: true }];
  return files;
}

describe('Configurações dentro do episódio e gravação na hora', () => {
  it('cada mudança é gravada NA HORA (sem "Voltar"): recarregar a página mantém a escolha (nota 8 da G3)', async () => {
    const backend = createMemoryBackend();
    const a = await boot('', { backend, files: musicFiles() });
    await until(() => a.app.hooks.screen?.() === 'title');
    click(a.root, 'settings');
    await until(() => a.root.querySelector('.nvp-settings-screen') !== null);
    const story = btn(a.root, 'story-mode') as HTMLInputElement;
    expect(story.checked).toBe(false);
    story.checked = true;
    story.dispatchEvent(new Event('change'));
    await profileSaved(backend, (p) => p.prefs.storyMode === true);
    const speed = btn(a.root, 'text-speed') as HTMLSelectElement;
    speed.value = '2.5';
    speed.dispatchEvent(new Event('change'));
    await profileSaved(backend, (p) => p.prefs.typewriterSpeed === 2.5);
    // deslizante: grava DURANTE o arrasto (só `input`, sem o `change` do fim)
    const music = btn(a.root, 'volume-music') as HTMLInputElement;
    music.value = '30';
    music.dispatchEvent(new Event('input'));
    await profileSaved(backend, (p) => p.prefs.volume?.music === 0.3);
    // a tela continua ABERTA: "recarregar" = outro player no mesmo armazenamento
    expect(a.root.querySelector('.nvp-settings-screen')).not.toBeNull();
    destroyApps();
    const b = await boot('', { backend, files: musicFiles() });
    await until(() => b.app.hooks.screen?.() === 'title');
    click(b.root, 'settings');
    await until(() => b.root.querySelector('.nvp-settings-screen') !== null);
    expect((btn(b.root, 'story-mode') as HTMLInputElement).checked).toBe(true);
    expect((btn(b.root, 'text-speed') as HTMLSelectElement).value).toBe('2.5');
    expect((btn(b.root, 'volume-music') as HTMLInputElement).value).toBe('30');
  });

  it('pausa SOBREPOSTA: ⚙ + ⛶ empilhados num canto livre; ⚙ abre as Configurações e a pausa continua; somem com slots/configurações abertos (nota 7 da G3)', async () => {
    const restore = fakeFullscreenApi();
    try {
      const { app, root, backend } = await boot('?slide=demo.s256', { files: filesWithPauseSlide() });
      await until(() => app.hooks.slide() === 'demo.s256');
      const game = () => app.hooks.game?.();
      const bar = (): HTMLElement | null => root.querySelector('.nvp-floatbar');
      const settingsOpen = (): boolean => root.querySelector('.nvp-settings-screen') !== null;
      // sem pausa: nada flutuando
      expect(bar()).toBeNull();
      click(root, 'pause');
      await until(() => bar() !== null);
      expect(game()?.view?.slide.id).toBe('demo.s260');
      const b0 = bar() as HTMLElement;
      expect([...b0.children].map((c) => c.getAttribute('data-nv-action'))).toEqual([
        'settings-overlay',
        'fullscreen-overlay',
      ]);
      expect(btn(root, 'settings-overlay')?.getAttribute('aria-label')).toBe('Configurações');
      // a coluna (2 × 44 + 8 px) não encosta nos botões da pausa (canto de cima à direita do slide)
      const col = { x: Number.parseFloat(b0.style.left), y: Number.parseFloat(b0.style.top), w: 44, h: 96 };
      expect(b0.dataset['corner']).toBeDefined();
      for (const o of [
        { x: 820, y: 10 },
        { x: 820, y: 90 },
      ]) {
        const p0 = app.hooks.toClient?.(o.x, o.y) as { x: number; y: number };
        const p1 = app.hooks.toClient?.(o.x + 130, o.y + 70) as { x: number; y: number };
        const hit = col.x < p1.x && p0.x < col.x + col.w && col.y < p1.y && p0.y < col.y + col.h;
        expect(hit, `coluna ${JSON.stringify(col)} × objeto ${JSON.stringify([p0, p1])}`).toBe(false);
      }
      // ⚙ → Configurações por cima da pausa (os flutuantes saem: ficavam por cima da tela)
      click(root, 'settings-overlay');
      await until(settingsOpen);
      expect(bar()).toBeNull();
      expect(game()?.paused).toBe(true);
      const story = btn(root, 'story-mode') as HTMLInputElement;
      story.checked = true;
      story.dispatchEvent(new Event('change'));
      click(root, 'back');
      await until(() => !settingsOpen() && bar() !== null);
      expect(game()?.paused).toBe(true);
      expect(game()?.view?.slide.id).toBe('demo.s260');
      // "Salvar" do próprio slide da pausa → slots: os flutuantes saem; Voltar do Android fecha os slots
      game()?.input({ type: 'click', object: 'demo.s260/2', t: 0 });
      await until(() => btn(root, 'slot-1') !== null);
      expect(bar()).toBeNull();
      window.dispatchEvent(new PopStateEvent('popstate'));
      await until(() => btn(root, 'slot-1') === null && bar() !== null);
      // ⚙ de novo + Voltar do Android: fecha só as Configurações
      click(root, 'settings-overlay');
      await until(settingsOpen);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await until(() => !settingsOpen() && bar() !== null);
      expect(game()?.paused).toBe(true);
      // despausar pelo slide da pausa: os flutuantes somem; a escolha ficou no perfil
      game()?.input({ type: 'click', object: 'demo.s260/1', t: 0 });
      await until(() => game()?.paused === false);
      expect(bar()).toBeNull();
      await profileSaved(backend, (p) => p.prefs.storyMode === true);
    } finally {
      restore();
    }
  });

  it('pausa NATIVA (sem pauseSlide) não ganha os flutuantes (já tem Configurações na lista)', async () => {
    const { app, root } = await boot('?slide=demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    click(root, 'pause');
    await until(() => btn(root, 'resume') !== null);
    await new Promise((r) => setTimeout(r, 100));
    expect(root.querySelector('.nvp-floatbar')).toBeNull();
    expect(btn(root, 'settings')).not.toBeNull();
  });
});
