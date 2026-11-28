// @vitest-environment happy-dom
/**
 * F8.15 — conteúdo sensível no JOGO de verdade (`createGame` + render no DOM), com o gancho `transformResolvedSlide`
 * MONTADO AQUI: o `sensitiveSlide` recebe o contexto do projeto (`sensitiveContextOf(project.player, …)`) como o
 * arquiteto de plantão vai ligar no `game-runtime.ts` (pedido 1 da F8.15 no CONTRACT do runtime). Capítulo SINTÉTICO
 * com 5 imagens sensíveis em 2 slides (3 com `alt`, 2 sem), uma imagem comum e um texto.
 *
 * - ligada: 0 imagem sensível VISÍVEL no DOM (nenhum `<img>` visível com o asset sensível), o `alt` na mesma caixa e o
 *   texto igual; cada troca registrada (5 objetos distintos);
 * - desligada: o DOM é IGUAL ao de um jogo sem o gancho (o "igual a hoje" — o pixel é o e2e no Edge).
 */
import type { ImageObject, PlayerProfile, Project, SceneObject, Slide } from '@vnbobo/format';
import { emptyPlayerProfile } from '@vnbobo/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sensitiveContextOf, type SensitiveSwap } from '../src/core/sensitive.ts';
import {
  FIXTURE_SECTION,
  clone,
  makeGame,
  simpleSlide,
  syntheticProject,
  until,
  type TestGame,
} from './dom-support.ts';

/** O contexto que o teste liga (null = o jogo de hoje, sem contexto). */
const hook: { project: Project | null; swaps: SensitiveSwap[] } = { project: null, swaps: [] };

vi.mock('../src/core/sensitive.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/sensitive.ts')>();
  return {
    ...real,
    sensitiveSlide: (...args: Parameters<typeof real.sensitiveSlide>) =>
      real.sensitiveSlide(
        args[0],
        args[1],
        args[2],
        hook.project ? real.sensitiveContextOf(hook.project.player, (s) => hook.swaps.push(s)) : undefined,
      ),
  };
});

const OPTION = {
  id: 'opcao_suave',
  label: 'Reduzir conteúdo sensível',
  default: false,
  role: 'sensitive' as const,
};
const asset = (n: number): string => n.toString(16).padStart(16, 'b');
const SENSITIVE = [1, 2, 3, 4, 5].map(asset);
const ALTS: Record<string, string> = { [asset(1)]: asset(101), [asset(2)]: asset(102), [asset(4)]: asset(104) };

function img(id: string, n: number, x: number, sensitive?: ImageObject['sensitive']): ImageObject {
  return {
    id,
    name: `Figura ${n}`,
    kind: 'image',
    x,
    y: 40,
    w: 120 + n,
    h: 90 + n,
    image: { asset: asset(n) },
    ...(sensitive ? { sensitive } : {}),
  };
}

function slides(): Slide[] {
  const text = clone(FIXTURE_SECTION.slides[1]!.objects[0]!) as SceneObject;
  const t2 = { ...clone(text), id: 'demo.s2/8' } as SceneObject;
  return [
    simpleSlide('demo.s1', {
      objects: [
        img('demo.s1/1', 1, 10, { alt: asset(101) }),
        img('demo.s1/2', 2, 150, { alt: asset(102) }),
        img('demo.s1/3', 3, 300, {}),
        img('demo.s1/9', 9, 450),
        { ...text, id: 'demo.s1/8' } as SceneObject,
      ],
      advance: { onClick: true },
    }),
    simpleSlide('demo.s2', {
      objects: [
        {
          id: 'demo.s2/7',
          name: 'Grupo',
          kind: 'group',
          x: 0,
          y: 0,
          w: 600,
          h: 300,
          children: [img('demo.s2/4', 4, 20, { alt: asset(104) }), img('demo.s2/5', 5, 200, {})],
        } as SceneObject,
        t2,
      ],
    }),
  ];
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  hook.project = null;
  hook.swaps = [];
});

function visible(el: Element, host: Element): boolean {
  for (let n: Element | null = el; n && n !== host; n = n.parentElement) {
    const s = (n as HTMLElement).style;
    if (s?.visibility === 'hidden' || s?.display === 'none') return false;
  }
  return true;
}

interface Shot {
  html: string[];
  text: string[];
  /** src → visível? (todas as `<img>` do palco) */
  imgs: { src: string; visible: boolean }[];
  /** id → caixa (estilo do elemento do objeto) */
  boxes: Map<string, string>;
}

async function playChapter(reduced: boolean | null): Promise<Shot> {
  const s = slides();
  const project = syntheticProject(s);
  project.player = { ...project.player, options: [OPTION] };
  const profile: PlayerProfile = {
    ...emptyPlayerProfile(project.id),
    flags: reduced ? { opcao_suave: true } : {},
  };
  hook.project = reduced === null ? null : project;
  const g = await makeGame({ project, slides: s, extra: { profile } });
  games.push(g);
  const shot: Shot = { html: [], text: [], imgs: [], boxes: new Map() };
  const take = (): void => {
    const view = g.game.view!;
    shot.html.push(view.root.outerHTML);
    shot.text.push(view.root.textContent ?? '');
    for (const im of view.root.querySelectorAll('img'))
      shot.imgs.push({ src: im.getAttribute('src') ?? '', visible: visible(im, g.host) });
    for (const [id, h] of view.objects) {
      const st = h.el.style;
      shot.boxes.set(id, `${st.left} ${st.top} ${st.width} ${st.height}`);
    }
  };
  await g.game.start();
  await until(g, () => g.game.slide?.id === 'demo.s1');
  take();
  await g.game.goto('demo.s2');
  await until(g, () => g.game.slide?.id === 'demo.s2');
  take();
  return shot;
}

describe('F8.15 — conteúdo sensível no jogo (gancho montado no teste)', () => {
  it('ligada: 0 das 5 imagens sensíveis visível; o alt na mesma caixa; texto igual; 5 trocas registradas', async () => {
    const off = await playChapter(false);
    const on = await playChapter(true);
    const swaps = hook.swaps;

    const sensitiveVisible = on.imgs.filter((i) => i.visible && SENSITIVE.some((a) => i.src.includes(a)));
    expect(sensitiveVisible).toHaveLength(0);
    // desligada: as 5 aparecem
    expect(off.imgs.filter((i) => i.visible && SENSITIVE.some((a) => i.src.includes(a)))).toHaveLength(5);
    // os 3 alt aparecem, cada um na caixa da imagem que substitui
    for (const [orig, alt] of Object.entries(ALTS)) {
      expect(on.imgs.some((i) => i.visible && i.src.includes(alt))).toBe(true);
      expect(off.imgs.some((i) => i.src.includes(orig))).toBe(true);
    }
    for (const id of ['demo.s1/1', 'demo.s1/2', 'demo.s1/3', 'demo.s2/4', 'demo.s2/5', 'demo.s1/9'])
      expect(on.boxes.get(id)).toBe(off.boxes.get(id));
    // a imagem comum continua
    expect(on.imgs.some((i) => i.visible && i.src.includes(asset(9)))).toBe(true);
    // o texto do jogo não muda
    expect(on.text).toEqual(off.text);
    expect(on.text.join('').length).toBeGreaterThan(0);
    // cada troca foi ao registro: as 5 imagens marcadas (2 sem alt)
    const ids = new Set(swaps.map((x) => x.object));
    expect([...ids].sort()).toEqual(['demo.s1/1', 'demo.s1/2', 'demo.s1/3', 'demo.s2/4', 'demo.s2/5']);
    expect(new Set(swaps.filter((x) => x.alt === undefined).map((x) => x.object)).size).toBe(2);
  });

  it('desligada = igual a hoje: o DOM do palco é idêntico ao do jogo sem o gancho; nada registrado', async () => {
    const today = await playChapter(null);
    const off = await playChapter(false);
    expect(off.html).toEqual(today.html);
    expect(hook.swaps).toHaveLength(0);
  });
});
