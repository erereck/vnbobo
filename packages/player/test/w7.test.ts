// @vitest-environment happy-dom
/**
 * W7 — correções da aceitação dos jogos no player (happy-dom, fixture `minimal`): rótulo dos saves com o capítulo,
 * imagens do slide sem internet (aviso + nova tentativa no `online`), toque que não acerta nada num slide que só
 * avança pelos botões (os alvos pulsam), painel de slots quase opaco com o jogo pausado. Direcional fora do texto:
 * `controlspot.test.ts` e `g7.test.ts`; dica do cursor de toque: `touchcursor.test.ts`; "Baixar capítulo" com o
 * tamanho antes: `g7.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_IMAGES_TEXT } from '../src/app.ts';
import { saveLabel, slotTitle, type LabelProject } from '../src/ui.ts';
import { boot, destroyApps, pointer, until } from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.restoreAllMocks();
});

describe('rótulo dos saves (W7)', () => {
  const series: LabelProject = {
    chapters: [
      { id: 'menu', title: 'Menu', kind: 'launcher', sections: [{ title: 'Parte 1', slides: ['m.1'] }] },
      {
        id: 'ep1',
        title: 'Episódio 1',
        sections: [
          { title: 'Prólogo', slides: ['a.1', 'a.2'] },
          { title: 'Ch 1 - Parte 2', slides: ['a.3'] },
        ],
      },
      { id: 'ep2', title: 'Episódio 2', sections: [{ title: 'Episódio 2', slides: ['b.1'] }, { slides: ['b.2'] }] },
    ],
  };
  it('série (vários capítulos): o capítulo antes da seção; seção igual ao capítulo ou sem nome = só o capítulo', () => {
    expect(saveLabel(series, { slideId: 'a.3', label: 'Ch 1 - Parte 2' })).toBe('Episódio 1 · Ch 1 - Parte 2');
    expect(saveLabel(series, { slideId: 'a.1' })).toBe('Episódio 1 · Prólogo');
    expect(saveLabel(series, { slideId: 'b.1' })).toBe('Episódio 2');
    expect(saveLabel(series, { slideId: 'b.2' })).toBe('Episódio 2');
    // launcher: a seção, como antes
    expect(saveLabel(series, { slideId: 'm.1' })).toBe('Parte 1');
    // slide que não existe mais (save antigo): o capítulo do save, depois o rótulo gravado
    expect(saveLabel(series, { slideId: 'x.9', chapterId: 'ep2', label: 'Velho' })).toBe('Episódio 2 · Velho');
    expect(saveLabel(series, { slideId: 'x.9', label: 'Velho' })).toBe('Velho');
  });
  it('nome do slot: o automático do capítulo não repete o capítulo que o rótulo já traz', () => {
    const chs = series.chapters;
    expect(slotTitle('auto:ep1', chs, 'Episódio 1 · Prólogo')).toBe('Automático');
    expect(slotTitle('auto:ep1', chs, 'Prólogo')).toBe('Automático — Episódio 1');
    expect(slotTitle('auto:ep1', chs)).toBe('Automático — Episódio 1');
    expect(slotTitle('auto:velho', chs, 'Ato II')).toBe('Automático — velho');
    expect(slotTitle('auto', chs, 'Ato II')).toBe('Automático');
    expect(slotTitle('quick', chs)).toBe('Rápido');
    expect(slotTitle('2', chs, 'Episódio 1 · Prólogo')).toBe('Slot 2');
  });
  it('jogo de um capítulo: a seção, como antes', () => {
    const one: LabelProject = {
      chapters: [{ id: 'c', title: 'Capítulo 1', sections: [{ title: 'Ato II', slides: ['s'] }] }],
    };
    expect(saveLabel(one, { slideId: 's', label: 'Ato II' })).toBe('Ato II');
  });
});

describe('imagens do slide sem internet (W7)', () => {
  it('falha de imagem offline: um aviso que fala da internet e do "Baixar capítulo"; no `online` a imagem é pedida de novo', async () => {
    const { app, root } = await boot('?slide=demo.s256');
    await until(() => app.hooks.slide() === 'demo.s256');
    const img = root.querySelector('.nvp-host img') as HTMLImageElement;
    expect(img).not.toBeNull();
    const src = img.getAttribute('src');
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    img.dispatchEvent(new Event('error'));
    await until(() => root.querySelector('.nvp-toast')?.textContent === OFFLINE_IMAGES_TEXT);
    // a 2ª falha na mesma queda não repete o aviso
    root.querySelector('.nvp-toast')?.remove();
    img.dispatchEvent(new Event('error'));
    await new Promise((r) => setTimeout(r, 20));
    expect(root.querySelector('.nvp-toast')).toBeNull();
    // a rede voltou: o atributo é posto de novo (o navegador pede a imagem outra vez)
    online.mockReturnValue(true);
    const seen: string[] = [];
    new MutationObserver((ms) => {
      for (const m of ms) if (m.attributeName === 'src') seen.push(String((m.target as Element).getAttribute('src')));
    }).observe(img, { attributes: true });
    window.dispatchEvent(new Event('online'));
    await until(() => seen.length >= 2);
    expect(img.getAttribute('src')).toBe(src);
    // com internet a falha não avisa
    img.dispatchEvent(new Event('error'));
    await new Promise((r) => setTimeout(r, 20));
    expect(root.querySelector('.nvp-toast')).toBeNull();
  });
});

describe('toque que não acerta nada (W7 — JANTAR 214 só avança pelo ▶)', () => {
  it('slide que só avança pelo botão: tocar fora PULSA o botão; tocar nele navega (sem pulsar)', async () => {
    const { app, root } = await boot('?slide=demo.s256', { deps: { touch: () => true } });
    await until(() => app.hooks.slide() === 'demo.s256');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    // pt do palco → px pelo encaixe (o happy-dom não mede o palco: o mesmo cálculo do `stage.toStage`)
    const scale = Math.min(window.innerWidth / 960, window.innerHeight / 540);
    const px = (x: number, y: number) => ({
      x: (window.innerWidth - 960 * scale) / 2 + x * scale,
      y: (window.innerHeight - 540 * scale) / 2 + y * scale,
    });
    const away = px(100, 100);
    pointer(host, 'pointerdown', 1, away.x, away.y);
    pointer(host, 'pointerup', 1, away.x, away.y);
    await until(() => (app.hooks.missPulses?.() ?? 0) === 1);
    const btnEl = app.hooks.game?.()?.view?.get('demo.s256/3')?.el as HTMLElement;
    expect(btnEl.classList.contains('nvp-pulse')).toBe(true);
    // arrastar (não é toque) e dois dedos juntos não pulsam
    pointer(host, 'pointerdown', 2, away.x, away.y);
    pointer(host, 'pointerup', 2, away.x + 40, away.y);
    pointer(host, 'pointerdown', 3, away.x, away.y);
    pointer(host, 'pointerdown', 4, away.x + 5, away.y);
    pointer(host, 'pointerup', 3, away.x, away.y);
    pointer(host, 'pointerup', 4, away.x + 5, away.y);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.hooks.missPulses?.()).toBe(1);
    // no botão: navega
    const on = px(480, 350);
    pointer(host, 'pointerdown', 5, on.x, on.y);
    pointer(host, 'pointerup', 5, on.x, on.y);
    await until(() => app.hooks.slide() === 'demo.s257');
    expect(app.hooks.missPulses?.()).toBe(1);
    // slide de fala (tocar em qualquer lugar avança): nada pulsa
    pointer(host, 'pointerdown', 6, away.x, away.y);
    pointer(host, 'pointerup', 6, away.x, away.y);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.hooks.missPulses?.()).toBe(1);
  });

  it('CSS: o pulso usa `scale` (não mexe no transform do objeto) e respeita "reduzir movimento"', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    expect(css).toMatch(/\.nvp-root \.nvp-pulse \{\s*animation: nvp-pulse/);
    expect(css).toMatch(/@keyframes nvp-pulse \{\s*50% \{\s*scale:/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.nvp-root \.nvp-pulse/);
  });
});

describe('painel de slots com o jogo pausado (W7)', () => {
  it('slots/configurações/código abertos com a pausa aberta: fundo quase opaco (os botões da pausa do SUB não aparecem através)', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    const m = css.match(/\.nvp-root\.nvp-paused \.nvp-slots-screen,[^{]*\{([^}]*)\}/);
    expect(m?.[0]).toMatch(/\.nvp-settings-screen/);
    expect(m?.[0]).toMatch(/\.nvp-savecode-screen/);
    expect(m?.[1]).toMatch(/background: rgba\(0, 0, 0, 0\.9\d\)/);
  });
});
