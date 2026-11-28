// @vitest-environment happy-dom
/**
 * F5 (P02) — histórico de falas (backlog): o modelo puro do leitor (`runtime/src/core/reader.ts`: `slideLines`,
 * `Backlog`, cores e nomes da Fala v0, sem repetir) e a tela no jogo (fixture `vn` do formato — falas F5 com nome e cor
 * do personagem, NVL/chat sem repetir a página —, e um capítulo sintético na Fala v0 — nome da etiqueta mais perto,
 * na cor dela). Abre pelo menu rápido, pela roda do mouse e pelo `swipe` para baixo; tocar numa fala não navega; fecha
 * pelo Fechar, Esc e o Voltar do Android.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ResolvedLine, Slide } from '@vnbobo/format';
import { Backlog, READER_CONFIG, opaqueColor, slideLines, speakerColor, type BacklogEntry } from '../src/vnreader.ts';
import { BACKLOG_CHUNK_ITEMS, BACKLOG_FIRST_ITEMS, nameInk, showBacklog } from '../src/backlog.ts';
import { UiLayer } from '../src/ui.ts';
import { boot, click, destroyApps, until } from './support/boot.ts';
import { synthChapter, vnFiles, warpScheduler } from './support/vn.ts';

afterEach(() => destroyApps());

const box = (
  id: string,
  role: 'dialogue' | 'speaker',
  t: string,
  x: number,
  y: number,
  extra: object = {},
): object => ({
  id,
  kind: 'shape',
  x,
  y,
  w: role === 'dialogue' ? 600 : 160,
  h: role === 'dialogue' ? 100 : 36,
  geometry: { preset: 'rect' },
  ...extra,
  text: {
    insets: { l: 7, t: 3, r: 7, b: 3 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    role,
    paragraphs: [{ runs: [{ text: t, font: 'Carlito', size: 20, color: '#FFFFFF' }] }],
  },
});

const slideOf = (id: string, objects: object[]): Slide =>
  ({
    id,
    kind: 'dialogue',
    background: { type: 'none' },
    objects,
    advance: { onClick: false, tapAnywhere: true },
  }) as unknown as Slide;

describe('leitor puro: falas de um slide (slideLines)', () => {
  it('fala F5: o nome e a cor do personagem, com os trechos', () => {
    const line = {
      slide: 's1',
      speaker: 'ana',
      name: 'Ana',
      color: '#D2486C',
      side: 'left',
      runs: [{ text: 'Oi ' }, { text: 'Beto', bold: true }],
      text: 'Oi Beto',
      clear: false,
    } as ResolvedLine;
    const r = slideLines({ slide: slideOf('s1', []), line });
    expect(r.lines).toEqual([{ name: 'Ana', color: '#D2486C', text: 'Oi Beto', runs: line.runs, source: 'line' }]);
    expect([...r.texts]).toEqual(['Oi Beto']);
  });

  it('Fala v0: a etiqueta MAIS PERTO dá o nome e a cor (preenchimento opaco), longe demais = narração', () => {
    const s = slideOf('s1', [
      box('s1/1', 'dialogue', 'Fala da Ana', 100, 400),
      box('s1/2', 'speaker', 'Ana', 110, 360, { fill: { type: 'solid', color: '#0070C0CC' } }),
      box('s1/3', 'speaker', 'Beto', 700, 10, { fill: { type: 'solid', color: '#00B0F0CC' } }),
      box('s1/4', 'dialogue', 'Narração no alto', 100, 10 + 2 * READER_CONFIG.speakerGapPt + 400),
    ]);
    const r = slideLines({ slide: s });
    expect(r.lines.map((l) => [l.name, l.color, l.text, l.object, l.speakerObject])).toEqual([
      ['Ana', '#0070C0', 'Fala da Ana', 's1/1', 's1/2'],
      [undefined, undefined, 'Narração no alto', 's1/4', undefined],
    ]);
  });

  it('sem repetir: o mesmo texto 2× no slide (estilo B) e o que continua na tela desde o slide anterior (Salve)', () => {
    const a = slideOf('a', [box('a/1', 'dialogue', 'Frase 1', 100, 100), box('a/2', 'dialogue', 'Frase 1', 102, 102)]);
    const ra = slideLines({ slide: a });
    expect(ra.lines.map((l) => l.text)).toEqual(['Frase 1']);
    const b = slideOf('b', [box('b/1', 'dialogue', 'Frase 1', 100, 100), box('b/2', 'dialogue', 'Frase 2', 100, 220)]);
    const rb = slideLines({ slide: b, previous: ra.texts });
    expect(rb.lines.map((l) => l.text)).toEqual(['Frase 2']);
    expect([...rb.texts].sort()).toEqual(['Frase 1', 'Frase 2']);
  });

  it('o mundo vale: caixa oculta (no slide ou por `hide`) não entra; texto trocado por `setText` entra trocado', () => {
    const s = slideOf('s', [
      box('s/1', 'dialogue', 'Escondida', 100, 100, { hidden: true }),
      box('s/2', 'dialogue', 'Original', 100, 220),
      box('s/3', 'dialogue', 'Some', 100, 340),
    ]);
    const world = { objects: { 's/2': { text: 'Trocada' }, 's/3': { visible: false } }, identities: {} };
    expect(slideLines({ slide: s, world }).lines.map((l) => l.text)).toEqual(['Trocada']);
    const shown = { objects: { 's/1': { visible: true } }, identities: {} };
    expect(slideLines({ slide: s, world: shown }).lines.map((l) => l.text)).toEqual(['Escondida', 'Original', 'Some']);
  });

  it('cor: alfa 00 não é cor; sem preenchimento usa o contorno da etiqueta e depois o da caixa (JANTAR)', () => {
    expect(opaqueColor('#11223300')).toBeUndefined();
    expect(opaqueColor('#112233')).toBe('#112233');
    expect(opaqueColor('#aabbccdd')).toBe('#AABBCC');
    const speaker = {
      kind: 'shape',
      fill: { type: 'none' },
      line: { width: 1, fill: { type: 'solid', color: '#385723' } },
    };
    const dlg = { kind: 'shape', line: { width: 1, fill: { type: 'solid', color: '#3366FF' } } };
    expect(speakerColor(speaker as never, dlg as never)).toBe('#385723');
    expect(speakerColor({ kind: 'shape' } as never, dlg as never)).toBe('#3366FF');
    expect(nameInk('#FFFF00')).toBe('#111111');
    expect(nameInk('#002060')).toBe('#FFFFFF');
  });

  it('Backlog: ordem, corte do "voltar fala" (seq) e o máximo', () => {
    const b = new Backlog(5);
    for (let i = 1; i <= 4; i++) b.push(i, `s${i}`, [{ text: `t${i}`, source: 'box' }]);
    b.truncateFrom(3);
    expect(b.entries().map((e) => e.text)).toEqual(['t1', 't2']);
    for (let i = 5; i <= 12; i++) b.push(i, `s${i}`, [{ text: `t${i}`, source: 'box' }]);
    expect(b.size).toBe(5);
    expect(b.entries()[0]?.text).toBe('t8');
  });
});

describe('histórico no jogo', () => {
  it('fixture `vn`: falas F5 com nome/cor do personagem; NVL e chat não repetem a página; abre pelo menu rápido', async () => {
    const { app, root } = await boot('?slide=cena.s1', { files: vnFiles(), deps: { scheduler: warpScheduler(20) } });
    const game = app.hooks.game?.();
    await until(() => app.hooks.slide() === 'cena.s1');
    // joga até o último slide de fala (o 1º toque completa, o 2º avança)
    for (let guard = 0; guard < 200 && app.hooks.slide() !== 'cena.s12'; guard++) {
      game?.advance();
      await new Promise((r) => setTimeout(r, 15));
    }
    expect(app.hooks.slide()).toBe('cena.s12');
    const vn = app.hooks.vn?.();
    expect(vn?.backlog.entries.map((e) => [e.slide, e.name ?? '', e.text])).toEqual([
      ['cena.s1', 'Ana', 'Oi, Beto!'],
      ['cena.s2', 'Beto', 'Oi, Ana.'],
      ['cena.s3', 'Ana', 'Que bom te ver!'],
      ['cena.s5', 'Beto', 'Você andou!'],
      ['cena.s6', 'Ana', 'Psiu!'],
      ['cena.s7', '', 'Era uma vez uma cidade.'],
      ['cena.s8', 'Ana', 'Eu lembro.'],
      ['cena.s9', '', 'Anos depois…'],
      ['cena.s10', 'Ana', 'Cadê você?'],
      ['cena.s11', 'Beto', 'Chegando!'],
    ]);
    expect(vn?.backlog.entries.find((e) => e.name === 'Ana')?.color).toBe('#D2486C');
    expect(vn?.backlog.entries.find((e) => e.name === 'Beto')?.color).toBe('#2F6FDB');
    // volta ao começo para abrir por cima de um slide de fala
    await app.hooks.goto('cena.s3');
    await until(() => app.hooks.slide() === 'cena.s3');
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    click(root, 'quick-menu');
    click(root, 'quick-backlog');
    await until(() => app.hooks.vn?.()?.backlog.open === true);
    const items = [...root.querySelectorAll('.nvp-backlog-item')];
    expect(items.length).toBe(11);
    const last = items[items.length - 1] as HTMLElement;
    expect(last.querySelector('.nvp-backlog-name')?.textContent).toBe('Ana');
    expect((last.querySelector('.nvp-backlog-name') as HTMLElement).style.backgroundColor).toMatch(
      /d2486c|210, 72, 108/i,
    );
    // tocar numa fala NÃO navega
    (items[0] as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 50));
    expect(app.hooks.slide()).toBe('cena.s3');
    // Esc fecha (e não abre a pausa)
    root
      .querySelector('.nvp-backlog-screen')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => app.hooks.vn?.()?.backlog.open === false);
    expect(game?.paused).toBe(false);
  });

  it('Fala v0 (jogos importados): o texto das caixas `dialogue` e o nome da etiqueta mais perto, na cor dela', async () => {
    const s = synthChapter({ lines: 6, mode: 'v0' });
    const { app } = await boot('?slide=c.s1', { files: s.files, deps: { scheduler: warpScheduler(20) } });
    const game = app.hooks.game?.();
    await until(() => app.hooks.slide() === 'c.s1');
    for (let guard = 0; guard < 100 && app.hooks.slide() !== s.lineIds[5]; guard++) {
      game?.advance();
      await new Promise((r) => setTimeout(r, 15));
    }
    await until(() => (app.hooks.vn?.()?.backlog.size ?? 0) >= 6);
    const entries = app.hooks.vn?.()?.backlog.entries ?? [];
    expect(entries.map((e) => [e.name, e.color])).toEqual([
      ['Beto', '#2F6FDB'],
      ['Ana', '#D2486C'],
      ['Beto', '#2F6FDB'],
      ['Ana', '#D2486C'],
      ['Beto', '#2F6FDB'],
      ['Ana', '#D2486C'],
    ]);
    expect(entries[0]?.text).toBe('Fala 1: uma frase sintética de teste para ler.');
  });

  it('roda do mouse para cima e arrasto para baixo (swipe) abrem; o Voltar do Android fecha (e não sai do jogo)', async () => {
    const { app, root } = await boot('?slide=cena.s2', { files: vnFiles() });
    await until(() => app.hooks.slide() === 'cena.s2');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    host.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
    await until(() => app.hooks.vn?.()?.backlog.open === true);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    await until(() => app.hooks.vn?.()?.backlog.open === false);
    expect(app.hooks.game?.()?.paused).toBe(false);
    expect(app.hooks.screen?.()).toBe('game');
    // o `swipe` do runtime (arrasto vertical além do limiar) para BAIXO abre; para cima não
    const vnLayer = (app as unknown as { vn: { onEvent(e: object): void } }).vn;
    vnLayer.onEvent({ type: 'swipe', direction: 'up', distance: 120, slide: 'cena.s2' });
    expect(app.hooks.vn?.()?.backlog.open).toBe(false);
    vnLayer.onEvent({ type: 'swipe', direction: 'down', distance: 120, slide: 'cena.s2' });
    expect(app.hooks.vn?.()?.backlog.open).toBe(true);
    click(root, 'backlog-close');
    expect(app.hooks.vn?.()?.backlog.open).toBe(false);
  });
});

describe('tela do histórico (montagem)', () => {
  it('300 falas: as mais novas na hora, as antigas POR CIMA em fatias; a ordem fica certa e a mais nova por último', async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const ui = new UiLayer(parent);
    const entries: BacklogEntry[] = Array.from({ length: 300 }, (_, i) => ({
      seq: i,
      slide: `s${i}`,
      text: `Fala ${i}`,
      source: 'line',
    }));
    let closed = 0;
    const s = showBacklog(ui, entries, () => closed++);
    const items = (): HTMLElement[] => [...s.list.querySelectorAll<HTMLElement>('.nvp-backlog-item')];
    // na abertura: só as mais novas, sem `content-visibility` (as que ficam à vista)
    expect(items()).toHaveLength(BACKLOG_FIRST_ITEMS);
    expect(items().some((el) => el.classList.contains('nvp-backlog-old'))).toBe(false);
    expect(items().at(-1)?.textContent).toBe('Fala 299');
    const inserts: number[] = [];
    // cada chamada do observador = uma tarefa (as fatias entram em tarefas separadas)
    new MutationObserver((rs) => {
      const n = rs.reduce((k, r) => k + r.addedNodes.length, 0);
      if (n) inserts.push(n);
    }).observe(s.list, { childList: true });
    await until(() => items().length === 300, 5000);
    // em fatias (nenhuma tarefa com as 284 de uma vez)
    expect(inserts.length).toBe(Math.ceil((300 - BACKLOG_FIRST_ITEMS) / BACKLOG_CHUNK_ITEMS));
    expect(Math.max(...inserts)).toBeLessThanOrEqual(BACKLOG_CHUNK_ITEMS);
    expect(items().map((el) => el.textContent)).toEqual(entries.map((e) => e.text));
    expect(items().filter((el) => el.classList.contains('nvp-backlog-old'))).toHaveLength(300 - BACKLOG_FIRST_ITEMS);
    s.close();
    s.close();
    expect(closed).toBe(1);
    // fechado no meio: as fatias que faltavam não entram
    const t = showBacklog(ui, entries, () => {});
    t.close();
    await new Promise((r) => setTimeout(r, 100));
    expect(t.list.querySelectorAll('.nvp-backlog-item')).toHaveLength(BACKLOG_FIRST_ITEMS);
  });

  it('CSS: nenhum item encolhe na coluna; `content-visibility` só nas antigas (a lista abria longe da mais nova)', () => {
    const css = readFileSync(resolve(import.meta.dirname, '..', 'src', 'style.css'), 'utf8');
    const rule = (sel: string): string => {
      const i = css.indexOf(`${sel} {`);
      return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
    };
    expect(rule('.nvp-backlog-item')).toMatch(/flex: none;/);
    expect(rule('.nvp-backlog-item')).not.toMatch(/content-visibility/);
    expect(rule('.nvp-backlog-item.nvp-backlog-old')).toMatch(/content-visibility: auto;/);
  });
});
