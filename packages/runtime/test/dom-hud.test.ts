// @vitest-environment happy-dom
/**
 * L02 (F6, marco 1b) — o HUD do capítulo (`Chapter.hud`, FORMATO §5.9.4) no jogo do navegador (happy-dom: o palco
 * converte 1:1, o toque de verdade passa pelo `attachInput`): camada por cima dos slides e por baixo da pausa,
 * toque só nos objetos do HUD com interação (num slide de fala o botão do HUD não avança; fora dele, avança),
 * navegação a partir do slide de BAIXO, `hud: 'hide'` esconde sem desmontar, oculto por padrão em slide de módulo,
 * reavaliação na hora (o contador muda sem esperar quadro), fora da transição/Morph, remontado depois de carregar.
 * Critério (d) da L02 (o mesmo roteiro roda no Edge: `e2e-logic.test.ts`). Projetos SINTÉTICOS.
 */
import type { Action, Chapter, Project, Slide, VariableDef } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/index.ts';
import { makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const VARS: VariableDef[] = [{ name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
const add = (name: string, value: string): Action => ({ do: 'setVar', name, op: 'add', value });

const rect = (id: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#336699' },
    ...extra,
  }) as Slide['objects'][number];

/** O slide do HUD: contador `{Placar}`, botão "+1", painel decorativo (sem interação) e um botão "próximo". */
function hudSlide(): Slide {
  return simpleSlide('demo.s9', {
    hidden: true,
    kind: 'system',
    objects: [
      {
        id: 'demo.s9/1',
        name: 'Contador',
        kind: 'control',
        x: 700,
        y: 0,
        w: 100,
        h: 40,
        control: { type: 'label', text: '{Placar}' },
      },
      rect('demo.s9/2', 850, 0, 100, 60, { on: { click: [add('Placar', '1')] } }),
      rect('demo.s9/3', 0, 440, 960, 100),
      rect('demo.s9/4', 0, 0, 100, 60, { on: { click: [{ do: 'next' }] } }),
      rect('demo.s9/5', 300, 0, 60, 60, { hidden: true, name: 'aceso' }),
    ],
    onEnter: [{ do: 'show', targets: ['demo.s9/5'] }],
  });
}

function hudProject(slides: Slide[], chapter: Partial<Chapter> = {}): Project {
  const p = syntheticProject(slides);
  p.variables = [...p.variables, ...VARS];
  const ch = p.chapters[0] as Chapter;
  ch.hud = { slide: 'demo.s9' };
  Object.assign(ch, chapter);
  return p;
}

async function hudGame(
  slides: Slide[],
  extra: Parameters<typeof makeGame>[0] = {},
  chapter: Partial<Chapter> = {},
  hudExtra: Slide['objects'] = [],
): Promise<TestGame> {
  const hud = hudSlide();
  hud.objects.push(...hudExtra);
  const all = [...slides, hud];
  const g = await makeGame({ project: hudProject(all, chapter), slides: all, attachInput: true, ...extra });
  games.push(g);
  return g;
}

const tap = (g: TestGame, x: number, y: number, pointerType: 'touch' | 'mouse' = 'touch'): void => {
  for (const type of ['pointerdown', 'pointerup'])
    g.host.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType, bubbles: true, button: 0 }),
    );
};

/** Mouse SEM botão andando até (x, y); o hover é avaliado no quadro do navegador (rAF do happy-dom). */
const mouseTo = async (g: TestGame, x: number, y: number): Promise<void> => {
  g.host.dispatchEvent(
    new PointerEvent('pointermove', { clientX: x, clientY: y, pointerType: 'mouse', bubbles: true }),
  );
  await new Promise((r) => setTimeout(r, 40));
  await g.sched.advance(32);
};

const hudRoot = (g: TestGame): HTMLElement | null => g.host.querySelector<HTMLElement>('[data-nv-slide="demo.s9"]');

const dialogue = (id: string, extra: Partial<Slide> = {}): Slide =>
  simpleSlide(id, { kind: 'dialogue', advance: { onClick: false, tapAnywhere: true }, ...extra });

describe('L02 m1b (d) — HUD do capítulo', { timeout: 30_000 }, () => {
  it('toque no botão do HUD num slide de fala roda a ação e NÃO avança; fora dos botões (no painel sem ação) avança', async () => {
    const g = await hudGame([dialogue('demo.s1'), dialogue('demo.s2')]);
    await g.game.start();
    await g.sched.advance(32);
    expect(hudRoot(g)).not.toBeNull();
    tap(g, 900, 30);
    await g.sched.advance(32);
    expect(g.game.state.vars['Placar']).toBe(1);
    expect(g.game.slide?.id).toBe('demo.s1');
    tap(g, 480, 500); // no painel decorativo do HUD: passa para o slide = "qualquer lugar"
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('objeto do HUD só com "passar o mouse": o MOUSE dispara o hover (1× — parado nele, trocar de slide não repete) e o clique nele NÃO avança; o toque também; botão do HUD cobre o hover do slide', async () => {
    // HUD: "Dica" (500, 100) só com hover (+100); slide de baixo: objeto com hover (+1000) SOB o botão "+1" do HUD
    // (850, 0) e outro descoberto (200, 200)
    const dica = rect('demo.s9/6', 500, 100, 80, 60, { name: 'Dica', on: { hover: [add('Placar', '100')] } });
    const under = (id: string): Slide['objects'] => [
      rect(`${id}/1`, 850, 0, 100, 60, { on: { hover: [add('Placar', '1000')] } }),
      rect(`${id}/2`, 200, 200, 100, 60, { on: { hover: [add('Placar', '10000')] } }),
    ];
    const g = await hudGame(
      [dialogue('demo.s1', { objects: under('demo.s1') }), dialogue('demo.s2', { objects: under('demo.s2') })],
      {},
      {},
      [dica],
    );
    await g.game.start();
    await g.sched.advance(32);
    const placar = (): unknown => g.game.state.vars['Placar'];
    await mouseTo(g, 540, 130); // em cima da Dica do HUD
    expect(placar()).toBe(100);
    tap(g, 540, 130, 'mouse'); // clique do mouse na Dica: é do HUD (não é "qualquer lugar" da fala)
    await g.sched.advance(64);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(placar()).toBe(100); // o clique não repetiu o hover
    await g.game.goto('demo.s2'); // o mouse parado na Dica: o HUD fica entre os slides — não dispara de novo
    await mouseTo(g, 540, 130);
    expect(placar()).toBe(100);
    await mouseTo(g, 900, 30); // botão "+1" do HUD por cima do objeto de hover do slide: o slide NÃO recebe o hover
    expect(placar()).toBe(100);
    await mouseTo(g, 250, 230); // objeto de hover do slide descoberto: dispara (o HUD é transparente ali)
    expect(placar()).toBe(10100);
    // toque na Dica (o mouse saiu do palco antes): dispara o hover dela 1× e não avança
    g.host.dispatchEvent(new PointerEvent('pointerleave', { clientX: 250, clientY: 230, pointerType: 'mouse' }));
    tap(g, 540, 130);
    await g.sched.advance(64);
    expect(placar()).toBe(10200);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(g.game.errors()).toEqual([]);
  });

  it('o contador do HUD muda NA HORA do `setVar` (0 quadro); o HUD é UM só entre os slides do capítulo', async () => {
    const g = await hudGame([simpleSlide('demo.s1'), simpleSlide('demo.s2')]);
    await g.game.start();
    await g.sched.advance(16);
    const root = hudRoot(g);
    const label = () => root?.querySelector('[data-nv-id="demo.s9/1"]')?.textContent;
    expect(label()).toBe('0');
    g.game.setVar('Placar', 7);
    expect(label()).toBe('7');
    await g.game.goto('demo.s2');
    expect(hudRoot(g)).toBe(root);
    expect(g.host.querySelectorAll('[data-nv-slide="demo.s9"]')).toHaveLength(1);
  });

  it('`hud: "hide"` esconde SEM desmontar; slide com módulo: oculto sem `hud: "show"`, visível com', async () => {
    const g = await hudGame([
      simpleSlide('demo.s1'),
      simpleSlide('demo.s2', { hud: 'hide' }),
      simpleSlide('demo.s3', { module: { module: 'nada' } }),
      simpleSlide('demo.s4', { module: { module: 'nada' }, hud: 'show' }),
    ]);
    await g.game.start();
    await g.sched.advance(16);
    const root = hudRoot(g) as HTMLElement;
    expect(root.style.visibility).toBe('');
    await g.game.goto('demo.s2');
    expect(hudRoot(g)).toBe(root);
    expect(root.style.visibility).toBe('hidden');
    tap(g, 900, 30); // escondido: não recebe toque
    await g.sched.advance(32);
    expect(g.game.state.vars['Placar']).toBe(0);
    await g.game.goto('demo.s3');
    expect(root.style.visibility).toBe('hidden');
    await g.game.goto('demo.s4');
    expect(root.style.visibility).toBe('');
    await g.game.goto('demo.s1');
    expect(root.style.visibility).toBe('');
    expect(hudRoot(g)).toBe(root);
  });

  it('a navegação de um botão do HUD parte do slide de BAIXO', async () => {
    const g = await hudGame([simpleSlide('demo.s1'), simpleSlide('demo.s2'), simpleSlide('demo.s3')]);
    await g.game.start();
    await g.game.goto('demo.s2');
    tap(g, 50, 30); // "próximo" do HUD
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });

  it('camadas: HUD por cima dos slides e por BAIXO da pausa; com a pausa aberta o HUD não recebe toque', async () => {
    const pause = simpleSlide('demo.s8', { hidden: true, kind: 'system' });
    const g = await hudGame([simpleSlide('demo.s1'), pause], {}, { pauseSlide: 'demo.s8' });
    await g.game.start();
    await g.sched.advance(16);
    expect(hudRoot(g)?.style.zIndex).toBe(String(RUNTIME_CONFIG.hudZIndex));
    // W13 onda 2 (Pedido 1 da L08): a raiz do HUD é marcada (o véu da pausa do player não vale para ela); a da pausa não
    expect(hudRoot(g)?.hasAttribute('data-nv-hud')).toBe(true);
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'demo.s8');
    const pauseRoot = g.host.querySelector<HTMLElement>('[data-nv-slide="demo.s8"]');
    expect(pauseRoot?.style.zIndex).toBe(String(RUNTIME_CONFIG.pauseZIndex));
    expect(pauseRoot?.hasAttribute('data-nv-hud')).toBe(false);
    tap(g, 900, 30);
    await g.sched.advance(32);
    expect(g.game.state.vars['Placar']).toBe(0);
  });

  it('o `onEnter` do HUD roda a CADA montagem; carregar um save REMONTA o HUD', async () => {
    const g = await hudGame([simpleSlide('demo.s1')]);
    await g.game.start();
    await g.sched.advance(32);
    const first = hudRoot(g) as HTMLElement;
    expect(first.querySelector<HTMLElement>('[data-nv-id="demo.s9/5"]')?.style.visibility).toBe('');
    const save = await g.game.save('1');
    await g.game.start({ save });
    await g.sched.advance(32);
    const second = hudRoot(g);
    expect(second).not.toBe(first);
    expect(first.isConnected).toBe(false);
    expect(g.host.querySelectorAll('[data-nv-slide="demo.s9"]')).toHaveLength(1);
  });

  it('o HUD NÃO entra na transição nem no Morph (a raiz dele não é mexida; os objetos dele ficam nele)', async () => {
    const a = simpleSlide('demo.s1', { objects: [rect('demo.s1/1', 100, 100, 100, 100)] });
    const b = simpleSlide('demo.s2', {
      objects: [rect('demo.s1/1', 400, 100, 100, 100)],
      transition: { type: 'morph', ms: 200, msSource: 'explicit' },
    });
    const g = await hudGame([a, b], { extra: { skipTransitions: false } });
    await g.game.start();
    await g.sched.advance(16);
    const root = hudRoot(g) as HTMLElement;
    const seen = new Set<string>();
    const watch = setInterval(() => {
      seen.add(`${root.style.transform}|${root.style.opacity}|${root.style.clipPath}`);
      for (const el of root.querySelectorAll<HTMLElement>('[data-nv-id]'))
        if (!el.closest('[data-nv-slide="demo.s9"]')) seen.add('saiu');
    }, 5);
    // a transição anda no relógio REAL da janela (`requestAnimationFrame`), não no agendador do teste
    await g.game.goto('demo.s2');
    expect(g.game.slide?.id).toBe('demo.s2');
    clearInterval(watch);
    expect([...seen]).toEqual(['||']);
    expect(hudRoot(g)).toBe(root);
  });

  it('`goto` para o PRÓPRIO slide do HUD: ele vira um slide comum (sem a camada por cima)', async () => {
    const g = await hudGame([simpleSlide('demo.s1')]);
    await g.game.start();
    await g.game.goto('demo.s9');
    expect(g.host.querySelectorAll('[data-nv-slide="demo.s9"]')).toHaveLength(1);
    expect(g.game.stats().mountedViews).toBe(1);
  });
});
