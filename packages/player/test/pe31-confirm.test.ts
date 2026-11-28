// @vitest-environment happy-dom
/**
 * Depois da F8 (PE31, parte do player) — `GameUi.confirm` (`confirm.ts`): o diálogo nativo `alertdialog` com o texto
 * pelo `kind` no idioma do jogo; foco no "Não"; Esc = Não (e a tecla não passa para o jogo); "Sim" = `true`; o
 * `signal` abortado, o `clear()` das telas e o Voltar do Android = `false`; botões do player (`.nvp-btn`, ≥ 44 px no
 * CSS — `--vnbobo-touch-min`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CONFIRM_TEXTS, confirmSpec, gameConfirm } from '../src/confirm.ts';
import { UiLayer } from '../src/ui.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

function setup(): { ui: UiLayer; root: HTMLElement } {
  const root = document.createElement('div');
  document.body.appendChild(root);
  return { ui: new UiLayer(root), root };
}

const dialog = (root: HTMLElement): HTMLElement | null => root.querySelector('[role="alertdialog"]');
const btn = (root: HTMLElement, a: string): HTMLButtonElement | null =>
  root.querySelector<HTMLButtonElement>(`[data-nv-action="${a}"]`);

describe('PE31 — GameUi.confirm no player', () => {
  it('textos pt-BR por kind (e en); idioma sem tradução = pt-BR', () => {
    expect(confirmSpec('title', 'pt-BR')).toEqual({
      title: 'Voltar ao título?',
      message: 'O progresso não salvo será perdido.',
      confirmLabel: 'Sim',
      cancelLabel: 'Não',
    });
    expect(confirmSpec('chapters').title).toBe('Ir para Capítulos?');
    expect(confirmSpec('newGame', 'pt').title).toBe('Começar um jogo novo?');
    expect(confirmSpec('title', 'en-US').confirmLabel).toBe('Yes');
    expect(confirmSpec('title', 'xx')).toEqual(confirmSpec('title', 'pt-BR'));
    for (const t of Object.values(CONFIRM_TEXTS))
      expect(Object.keys(t.kinds).sort()).toEqual(['chapters', 'newGame', 'title']);
  });

  it('alertdialog com foco no Não; Esc = Não e não chega ao jogo; Sim = true', async () => {
    const { ui, root } = setup();
    let gameKeys = 0;
    window.addEventListener('keydown', () => gameKeys++);
    const p1 = gameConfirm(ui, { kind: 'title' }, 'pt-BR');
    const d = dialog(root);
    expect(d).not.toBeNull();
    expect(d?.getAttribute('aria-modal')).toBe('true');
    expect(d?.dataset['confirmKind']).toBe('title');
    const labelled = d?.getAttribute('aria-labelledby') ?? '';
    expect(root.querySelector(`#${labelled}`)?.textContent).toBe('Voltar ao título?');
    expect(document.activeElement).toBe(btn(root, 'confirm-cancel'));
    expect(btn(root, 'confirm-cancel')?.textContent).toBe('Não');
    expect(btn(root, 'confirm-ok')?.textContent).toBe('Sim');
    expect(btn(root, 'confirm-ok')?.classList.contains('nvp-btn')).toBe(true);
    expect(ui.pendingDialogs).toBe(1);
    btn(root, 'confirm-cancel')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await p1).toBe(false);
    expect(gameKeys).toBe(0);
    expect(dialog(root)).toBeNull();
    expect(ui.pendingDialogs).toBe(0);
    const p2 = gameConfirm(ui, { kind: 'newGame' }, 'pt-BR');
    btn(root, 'confirm-ok')?.click();
    expect(await p2).toBe(true);
  });

  it('signal abortado, clear() e Voltar do Android = false (a caixa fecha)', async () => {
    const { ui, root } = setup();
    const ac = new AbortController();
    const p1 = gameConfirm(ui, { kind: 'chapters' }, undefined, ac.signal);
    ac.abort();
    expect(await p1).toBe(false);
    expect(dialog(root)).toBeNull();
    const p2 = gameConfirm(ui, { kind: 'title' }, undefined);
    ui.clear();
    expect(await p2).toBe(false);
    expect(dialog(root)).toBeNull();
    const p3 = gameConfirm(ui, { kind: 'title' }, undefined);
    expect(ui.back()).toBe(true);
    expect(await p3).toBe(false);
    expect(dialog(root)).toBeNull();
  });
});
