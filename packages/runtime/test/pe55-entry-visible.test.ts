// @vitest-environment happy-dom
/**
 * Depois da F8 — PE55 (trilha WAIT do plantão f8n), a pendência do PE54: o predicado ÚNICO de "visível na entrada" do
 * fundo e do `hold` (`entryHoldAssetIds`).
 * - efeito de ENTRADA (`entr`) que só toca depois de um PASSO (grupos de `timeline.main` a partir do 1º `click`, toda
 *   `timeline.interactive`): o alvo — o objeto ou um grupo acima — fica fora; o `entr` da abertura automática conta;
 * - `visibleWhen` com avaliador (`opts.evaluate`): `baseVisible` (falso vence até o mundo mostrando; verdadeiro conta);
 *   sem avaliador, a regra de antes; expressão que falha = não conta;
 * - o avaliador da entrada NÃO consome o RNG do jogo.
 * Tudo SINTÉTICO; os importados (`skipIf`) só dão números.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Project, SceneObject, SectionFile, Slide, Timeline, WorldState } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { entryHoldAssetIds } from '../src/dom/game-runtime.ts';
import { makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BG = 'b0b0b0b0b0b0b0b0';
const CG = 'c9c9c9c9c9c9c9c9';
const STAGE = { w: 960, h: 540 };

function image(id: string, asset: string, x: number, y: number, w: number, h: number, extra: object = {}): SceneObject {
  return { id, name: id, kind: 'image', x, y, w, h, image: { asset }, ...extra } as unknown as SceneObject;
}
const bg = (extra: object = {}) => image('cap1.s1/fundo', BG, 0, 0, 960, 540, extra);
const cg = (extra: object = {}) => image('cap1.s1/cg', CG, 100, 65, 760, 410, extra);
const group = (children: SceneObject[], extra: object = {}): SceneObject =>
  ({ id: 'cap1.s1/palco', name: 'palco', kind: 'group', x: 0, y: 0, w: 960, h: 540, children, ...extra }) as never;
const slide = (objects: SceneObject[], timeline?: Timeline): Slide =>
  ({ ...simpleSlide('cap1.s1', { objects }), ...(timeline ? { timeline } : {}) }) as unknown as Slide;
const entr = (object: string, cls = 'entr') => ({
  target: { object },
  class: cls,
  start: 'click',
  delay: 0,
  behaviors: [],
});
const tl = (main: { trigger: 'auto' | 'click'; targets: string[]; cls?: string }[], interactive?: string[]): Timeline =>
  ({
    main: main.map((g) => ({ trigger: g.trigger, effects: g.targets.map((t) => entr(t, g.cls)) })),
    ...(interactive
      ? {
          interactive: [
            { trigger: 'cap1.s1/botao', groups: [{ trigger: 'click', effects: interactive.map((t) => entr(t)) }] },
          ],
        }
      : {}),
  }) as unknown as Timeline;
const ids = (s: Slide, world?: WorldState | null, opts?: Parameters<typeof entryHoldAssetIds>[3]) => {
  const r = entryHoldAssetIds(s, STAGE, world, opts);
  return { background: [...r.background].sort(), hold: r.hold };
};
const world = (objects: Record<string, object>): WorldState => ({ objects, identities: {} }) as unknown as WorldState;

describe('PE55 — efeito de entrada', () => {
  it('sem linha do tempo: como antes (fundo e CG)', () => {
    expect(ids(slide([bg(), cg()]))).toEqual({ background: [BG], hold: CG });
  });

  it('entr num grupo de CLIQUE: o objeto fica fora (fundo e hold)', () => {
    const t = tl([{ trigger: 'click', targets: ['cap1.s1/fundo', 'cap1.s1/cg'] }]);
    expect(ids(slide([bg(), cg()], t))).toEqual({ background: [], hold: null });
  });

  it('entr de clique num GRUPO acima: o que está dentro fica fora', () => {
    const t = tl([{ trigger: 'click', targets: ['cap1.s1/palco'] }]);
    const kids = [image('cap1.s1/palco/fundo', BG, 0, 0, 960, 540), image('cap1.s1/palco/cg', CG, 100, 65, 760, 410)];
    expect(ids(slide([group(kids)], t))).toEqual({ background: [], hold: null });
    // sem o efeito, os dois contam
    expect(ids(slide([group(kids)]))).toEqual({ background: [BG], hold: CG });
  });

  it('entr na ABERTURA automática: continua contando', () => {
    const t = tl([{ trigger: 'auto', targets: ['cap1.s1/fundo', 'cap1.s1/cg'] }]);
    expect(ids(slide([bg(), cg()], t))).toEqual({ background: [BG], hold: CG });
  });

  it('grupo auto DEPOIS de um clique: depois de um passo, fora; o da abertura vence o de depois', () => {
    const t = tl([
      { trigger: 'auto', targets: ['cap1.s1/fundo'] },
      { trigger: 'click', targets: [] },
      { trigger: 'auto', targets: ['cap1.s1/fundo', 'cap1.s1/cg'] },
    ]);
    expect(ids(slide([bg(), cg()], t))).toEqual({ background: [BG], hold: null });
  });

  it('entr numa sequência INTERATIVA: fora', () => {
    const t = tl([], ['cap1.s1/cg']);
    expect(ids(slide([bg(), cg()], t))).toEqual({ background: [BG], hold: null });
  });

  it('efeito de clique que não é entr (ênfase/saída): conta', () => {
    const t = tl([{ trigger: 'click', targets: ['cap1.s1/fundo', 'cap1.s1/cg'], cls: 'emph' }]);
    expect(ids(slide([bg(), cg()], t))).toEqual({ background: [BG], hold: CG });
  });
});

describe('PE55 — visibleWhen com avaliador', () => {
  const yes = { evaluate: () => true };
  const no = { evaluate: () => false };

  it('sem avaliador: como hoje (sem mundo não conta; o mundo mostrando conta)', () => {
    const s = slide([cg({ visibleWhen: 'x > 1' })]);
    expect(ids(s).hold).toBeNull();
    expect(ids(s, world({ 'cap1.s1/cg': { visible: true } })).hold).toBe(CG);
  });

  it('verdadeiro conta; falso fica fora até com o mundo mostrando', () => {
    const s = slide([cg({ visibleWhen: 'x > 1' })]);
    expect(ids(s, null, yes).hold).toBe(CG);
    expect(ids(s, null, no).hold).toBeNull();
    expect(ids(s, world({ 'cap1.s1/cg': { visible: true } }), no).hold).toBeNull();
    expect(ids(s, world({ 'cap1.s1/cg': { visible: true } }), yes).hold).toBe(CG);
  });

  it('o fundo de 1º nível (laço do PE52) e o grupo acima seguem o mesmo predicado', () => {
    expect(ids(slide([bg({ visibleWhen: 'x > 1' })]), null, no).background).toEqual([]);
    expect(ids(slide([bg({ visibleWhen: 'x > 1' })]), null, yes).background).toEqual([BG]);
    const kids = [image('cap1.s1/palco/fundo', BG, 0, 0, 960, 540)];
    expect(ids(slide([group(kids, { visibleWhen: 'x > 1' })]), null, no).background).toEqual([]);
    expect(ids(slide([group(kids, { visibleWhen: 'x > 1' })]), null, yes).background).toEqual([BG]);
  });

  it('o avaliador só é chamado para quem tem visibleWhen; expressão que falha = não conta', () => {
    const asked: string[] = [];
    const evaluate = (e: string): boolean => {
      asked.push(e);
      if (e === 'quebra') throw new Error('x');
      return true;
    };
    const s = slide([bg(), cg({ visibleWhen: 'quebra' })]);
    expect(ids(s, null, { evaluate })).toEqual({ background: [BG], hold: null });
    expect([...new Set(asked)]).toEqual(['quebra']);
  });

  it('hidden sem mundo continua fora com avaliador', () => {
    expect(ids(slide([cg({ hidden: true })]), null, yes).hold).toBeNull();
    expect(ids(slide([cg({ hidden: true })]), world({ 'cap1.s1/cg': { visible: true } }), yes).hold).toBe(CG);
  });
});

// ---------------------------------------------------------------------------
// O avaliador da entrada e o RNG do jogo
// ---------------------------------------------------------------------------

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

interface Internals {
  rng: { state(): string };
  entryEvaluator(e: { state: unknown; target: string }, s: Slide): (expr: string) => boolean;
}

describe('PE55 — o avaliador da entrada não consome o RNG do jogo', () => {
  it('random() no visibleWhen: o RNG do jogo e o do estado ficam iguais; a mesma semente dá o mesmo valor', async () => {
    const list = [simpleSlide('cap1.s1'), simpleSlide('cap1.s2')];
    const project = syntheticProject(list);
    const g = await makeGame({ project, slides: list });
    games.push(g);
    await g.game.start({ slide: 'cap1.s1' });
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    const inner = g.game as unknown as Internals;
    const before = inner.rng.state();
    const stateRng = g.game.state.rng;
    const e = { state: g.game.state, target: 'cap1.s2', via: 'goto' };
    const ev = inner.entryEvaluator(e, list[1] as Slide);
    const a = [ev('random() < 0.5'), ev('random() < 0.5'), ev('random() < 0.5')];
    expect(inner.rng.state()).toBe(before);
    expect(g.game.state.rng).toBe(stateRng);
    // outro avaliador da mesma entrada: a mesma sequência (cópia do RNG do estado)
    const ev2 = inner.entryEvaluator(e, list[1] as Slide);
    expect([ev2('random() < 0.5'), ev2('random() < 0.5'), ev2('random() < 0.5')]).toEqual(a);
    // inválida / erro = falso
    expect(ev('(((')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Importados (só leitura; `skipIf` sem eles; mensagens só com IDs e números)
// ---------------------------------------------------------------------------

const PROJECTS = process.env['VNBOBO_PROJECTS_DIR'] ?? resolve(import.meta.dirname, '../../../local/projects');
const GAME_IDS = ['subteste', 'salve', 'jantar'].filter((id) => existsSync(join(PROJECTS, id, 'project.json')));

describe.skipIf(GAME_IDS.length === 0)('PE55 — importados (local/projects): quantos mudam de fundo/hold', () => {
  for (const id of GAME_IDS) {
    it(`${id}: conta os slides que perdem fundo/hold por entr depois de um passo`, () => {
      const dir = join(PROJECTS, id);
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      let n = 0;
      let lostBg = 0;
      let lostHold = 0;
      let withWhen = 0;
      let opening = 0;
      for (const ch of project.chapters)
        for (const sec of ch.sections) {
          const file = JSON.parse(readFileSync(join(dir, sec.file), 'utf8')) as SectionFile;
          for (const s of file.slides) {
            const now = entryHoldAssetIds(s, project.stage, null);
            const { timeline: _t, ...rest } = s;
            void _t;
            const before = entryHoldAssetIds(rest as Slide, project.stage, null);
            for (const a of now.background) expect(before.background.has(a), s.id).toBe(true);
            if (now.background.size < before.background.size) lostBg++;
            if (now.hold !== before.hold) lostHold++;
            // os alvos de entr da ABERTURA (contam): quantos sairiam se todo grupo fosse de clique
            if (s.timeline) {
              const allClick = {
                ...s.timeline,
                main: s.timeline.main.map((g) => ({ ...g, trigger: 'click' as const })),
              };
              const c = entryHoldAssetIds({ ...s, timeline: allClick }, project.stage, null);
              if (c.background.size < now.background.size || c.hold !== now.hold) opening++;
            }
            const yes = entryHoldAssetIds(s, project.stage, null, { evaluate: () => true });
            if (yes.hold !== now.hold || yes.background.size !== now.background.size) withWhen++;
            n++;
          }
        }
      expect(n).toBeGreaterThan(0);
      console.log(
        `[PE55] ${id}: ${n} slides, ${lostBg} perdem fundo e ${lostHold} mudam de hold por entr depois de um passo, ` +
          `${withWhen} mudam com visibleWhen verdadeiro; ${opening} têm alvo de entr da abertura (continuam)`,
      );
    }, 120_000);
  }
});
