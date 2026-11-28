// @vitest-environment happy-dom
/**
 * W18 — fechamento (arquiteto de plantão): o pedido 1 do grupo pipeline ao runtime (celular-06, o caso do MINIGAME).
 * O ▶ da vaga `advance` do layout promete "toque para continuar"; enquanto o minigame/cartão do slide segura o toque
 * (`moduleBlocks`) ele some, e volta quando o minigame termina sem navegar (o toque volta a avançar — W17). Fixture
 * SINTÉTICA `vn` do formato (layout `fala`, ▶ = `layout:fala/6`; sem o clique próprio da fixture, como o ▶ da Caixa
 * padrão do editor — o ▶ com clique é botão e fica).
 */
import type { ObjectId, Project, SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleContext } from '../src/core/index.ts';
import { defineModule, resolvingSlideSource, type GameModule } from '../src/index.ts';
import { makeGame, memorySource, until, type TestGame } from './dom-support.ts';
import { vnFixture } from './f5-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const ARROW = 'layout:fala/6' as ObjectId;

/**
 * O jogo com `cena.s1` (fala com o layout `fala`) com o minigame `pegaBola`. `module` = os destinos do minigame
 * (sem destino = termina SEM navegar). `tweak` mexe no projeto (configurações) e nos slides antes de montar.
 */
async function minigameGame(
  module: NonNullable<Slide['module']> | null,
  tweak: (p: Project, slides: Slide[]) => void = () => undefined,
): Promise<{ g: TestGame; ctx: () => ModuleContext; arrow: () => string | undefined }> {
  const { project, section } = vnFixture();
  const slides = section.slides;
  const s1 = slides.find((s) => s.id === 'cena.s1') as Slide;
  if (module) s1.module = module;
  project.modules = [{ id: 'pegaBola', entry: 'builtin:pegaBola' }];
  // o ▶ da Caixa padrão: sem clique próprio (o da fixture é botão — `ui` com `next`)
  const arrowObj = project.layouts?.find((l) => l.id === 'fala')?.objects?.find((x) => x.id === ARROW);
  if (!arrowObj) throw new Error('fixture sem o ▶');
  delete arrowObj.on;
  delete arrowObj.ui;
  tweak(project, slides);
  let captured: ModuleContext | null = null;
  const mod: GameModule = defineModule({
    id: 'pegaBola',
    onEnter(c) {
      captured = c;
    },
  });
  const src = resolvingSlideSource(memorySource(slides), project);
  const g = await makeGame({ project, slides, modules: [mod], extra: { slides: src } });
  games.push(g);
  await g.game.start({ slide: 'cena.s1' });
  if (module) await until(g, () => captured !== null);
  return {
    g,
    ctx: () => {
      if (!captured) throw new Error('módulo não começou');
      return captured;
    },
    arrow: () => g.game.view?.get(ARROW)?.el.style.visibility,
  };
}

describe(
  'W18 fechamento — celular-06 (minigame): o ▶ some enquanto o minigame segura o toque',
  { timeout: 30_000 },
  () => {
    it('com o minigame rodando o ▶ fica escondido mesmo depois do fim do texto; o toque não avança', async () => {
      const { g, arrow } = await minigameGame({ module: 'pegaBola', onWin: [{ do: 'goto', slide: 'cena.s3' }] });
      // a fala "Oi, Beto!" termina em ~450 ms; o ▶ aparecia no fim do texto (antes: visível, tocar nele não fazia nada)
      await g.sched.advance(1500, 16);
      expect(g.game.slide?.id).toBe('cena.s1');
      expect(arrow()).toBe('hidden');
      g.game.tap();
      await g.sched.advance(500, 16);
      expect(g.game.slide?.id).toBe('cena.s1');
      expect(arrow()).toBe('hidden');
    });

    it('o minigame termina SEM navegar: o ▶ volta e o toque avança (W17)', async () => {
      // vencer sem destino: o resultado não navega
      const { g, ctx, arrow } = await minigameGame({ module: 'pegaBola' });
      await g.sched.advance(1500, 16);
      expect(arrow()).toBe('hidden');
      ctx().go.win();
      await until(g, () => arrow() === '');
      expect(g.game.slide?.id).toBe('cena.s1');
      g.game.tap();
      await until(g, () => g.game.slide?.id === 'cena.s2');
    });

    it('o resultado que navega leva ao destino (o ▶ não volta no slide que saiu)', async () => {
      const { g, ctx } = await minigameGame({ module: 'pegaBola', onWin: [{ do: 'goto', slide: 'cena.s3' }] });
      await g.sched.advance(600, 16);
      ctx().go.win();
      await until(g, () => g.game.slide?.id === 'cena.s3');
    });

    it('controle: a mesma fala SEM minigame mostra o ▶ no fim do texto', async () => {
      const { g, arrow } = await minigameGame(null);
      await g.sched.advance(32);
      expect(arrow()).toBe('hidden'); // antes do fim do texto (o "aparecer" do layout)
      await g.sched.advance(1500, 16);
      expect(arrow()).toBe('');
    });

    it('o ▶ com clique próprio é botão: fica visível com o minigame rodando', async () => {
      const { g, arrow } = await minigameGame({ module: 'pegaBola' }, (p) => {
        const o = p.layouts?.find((l) => l.id === 'fala')?.objects?.find((x) => x.id === ARROW) as SceneObject;
        o.on = { click: [{ do: 'goto', slide: 'cena.s3' }] };
        o.ui = true;
      });
      await g.sched.advance(1500, 16);
      expect(arrow()).toBe('');
    });

    it('"Tocar na tela avança a fala" desmarcado: o ▶ não volta quando o minigame termina (o toque não avança)', async () => {
      const { g, ctx, arrow } = await minigameGame({ module: 'pegaBola' }, (p) => {
        p.player.dialogueTapAdvance = false;
      });
      await g.sched.advance(1500, 16);
      expect(arrow()).toBe('hidden');
      ctx().go.win();
      await g.sched.advance(1500, 16);
      expect(g.game.slide?.id).toBe('cena.s1');
      expect(arrow()).toBe('hidden');
    });
  },
);
