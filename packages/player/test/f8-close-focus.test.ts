// @vitest-environment happy-dom
/**
 * F8 — fechamento (plantão, 28/10/2026): foco inicial e retorno de foco das telas nativas (roteiro (10) da F8.AC) sem
 * o Edge — o e2e da aceitação (`e2e-f8-ac-roteiros`, modo estrito) cobre o caminho inteiro no navegador. Hospedeiros
 * FALSOS; dados SINTÉTICOS.
 *
 * - Capítulos: o 1º botão ativo recebe o foco ao abrir (de qualquer título);
 * - Salvar/Carregar: o 1º slot ativo (nenhum: o Voltar);
 * - menu rápido: a coluna fecha a cada escolha e quem escolheu pelo teclado fica no ≡;
 * - Histórico: ao fechar, o foco volta para quem abriu.
 */
import { emptyPlayerProfile, type Chapter, type Project } from '@vnbobo/format';
import type { Game, SaveStore } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { showBacklog } from '../src/backlog.ts';
import { showChapters, type ChaptersHost } from '../src/chapters/chapters.ts';
import { QuickMenu } from '../src/quickmenu.ts';
import type { ScreensHost } from '../src/screens.ts';
import { showSlots } from '../src/saves/slots.ts';
import { UiLayer, button } from '../src/ui.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

const action = (): string | null => document.activeElement?.getAttribute('data-nv-action') ?? null;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));

describe('F8 fechamento — foco das telas nativas (AC 10)', () => {
  it('Capítulos: foco inicial no 1º botão ativo', async () => {
    const ui = new UiLayer(document.body);
    const chapters = [
      { id: 'capa', title: 'A', start: 'capa.s1', sections: [], unlockWhen: 'false' },
      { id: 'capb', title: 'B', start: 'capb.s1', sections: [] },
    ] as Chapter[];
    const host: ChaptersHost = {
      doc: document,
      ui: () => ui,
      storage: () => ({ latest: () => Promise.resolve(null) }) as unknown as SaveStore,
      profile: () => emptyPlayerProfile('sintetico'),
      enterChaptersScreen: () => undefined,
      clearScreens: () => undefined,
      armHistory: () => undefined,
      storyChapters: () => chapters,
      offlineContext: () => null,
      offlineRow: () => document.createElement('div'),
      startGame: () => Promise.resolve(),
      leaveChapters: () => undefined,
    };
    await showChapters(host);
    // o capítulo bloqueado (desabilitado) não recebe o foco
    expect(action()).toBe('chapter-start-capb');
  });

  it('Salvar/Carregar: foco inicial no 1º slot ativo; sem nenhum, no Voltar', async () => {
    const ui = new UiLayer(document.body);
    const host = {
      doc: document,
      ui,
      project: { player: { saveSlots: 3 }, chapters: [] } as unknown as Project,
      storage: { list: () => Promise.resolve([]) } as unknown as SaveStore,
      game: () => ({}) as Game,
      track: (s: { close(): void }, onBack: () => void) => ({
        close: () => s.close(),
        back: () => {
          s.close();
          onBack();
        },
      }),
    } as unknown as ScreensHost;
    await showSlots(host, 'save', () => undefined);
    expect(action()).toBe('slot-1');
    ui.clear();
    document.body.querySelectorAll('.nvp-screen').forEach((e) => e.remove());
    await showSlots(host, 'load', () => undefined);
    // nada gravado: os slots do Carregar estão desabilitados
    expect(action()).toBe('back');
  });

  it('menu rápido: escolher pelo teclado deixa o foco no ≡; o Histórico devolve o foco a quem abriu', async () => {
    const ui = new UiLayer(document.body);
    let opened = 0;
    const q = new QuickMenu(document.body, {
      skip: () => undefined,
      auto: () => undefined,
      back: () => undefined,
      backlog: () => {
        opened++;
        const s = showBacklog(ui, [], () => undefined);
        s.close();
      },
    });
    q.expand();
    const item = document.querySelector<HTMLButtonElement>('[data-nv-action="quick-backlog"]');
    item?.focus();
    // o Histórico abre e fecha (Esc): a coluna já fechou; o foco fica/volta no ≡
    item?.click();
    expect(opened).toBe(1);
    expect(q.expanded).toBe(false);
    await tick();
    expect(action()).toBe('quick-menu');
    // pelo mouse (o foco não estava na coluna): nada muda no foco
    (document.activeElement as HTMLElement | null)?.blur();
    q.expand();
    document.querySelector<HTMLButtonElement>('[data-nv-action="quick-skip"]')?.click();
    expect(action()).toBeNull();
  });

  it('Histórico: Esc fecha e o foco volta para o botão de origem', async () => {
    const ui = new UiLayer(document.body);
    const origin = button(document, { label: 'Abrir', id: 'abrir', onClick: () => undefined });
    document.body.appendChild(origin);
    origin.focus();
    const s = showBacklog(
      ui,
      [{ seq: 1, slide: 'x.s1', name: 'Fulano Qz', text: 'Linha inventada.', source: 'box' }],
      () => undefined,
    );
    expect(s.el.contains(document.activeElement)).toBe(true);
    s.list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await tick();
    expect(action()).toBe('abrir');
  });
});
