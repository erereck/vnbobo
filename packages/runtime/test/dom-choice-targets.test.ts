// @vitest-environment happy-dom
/**
 * PE16 — toque no menu de escolha (`src/dom/choice-targets.ts`): itens de `Slide.choices` com ≥ `minTouchPx` px CSS
 * na tela, menu dentro do palco, ordem e centro mantidos; nada muda no PC, nos importados e fora da regra. E no JOGO
 * (`GameRuntime#mount`): o elemento montado já sai com a altura nova. Projetos SINTÉTICOS.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHOICE_TARGETS,
  ChoiceRefit,
  choiceFitApplies,
  choiceTargetScale,
  choiceTargetSlide,
  fitChoiceTargets,
  type ChoiceHandle,
} from '../src/dom/choice-targets.ts';
import { makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const STAGE = { w: 960, h: 540 };

function option(id: string, y: number, h = 52, extra: Partial<SceneObject> = {}): SceneObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x: 192,
    y,
    w: 576,
    h,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#1E1E2E' },
    tags: ['choice'],
    ui: true,
    on: { click: [] },
    ...extra,
  } as SceneObject;
}

/** Menu como o do gerador: `n` opções de 52 pt com vão de 12 pt a partir de `top`. */
function menu(n: number, top = 40, h = 52, gap = 12): Slide {
  const objects = Array.from({ length: n }, (_, i) =>
    option(`c.s01J0000000000000000000001/o${i + 1}`, top + i * (h + gap), h),
  );
  const box = option('c.s01J0000000000000000000001/caixa', 400, 120, { tags: [] });
  return simpleSlide('c.s01J0000000000000000000001', {
    objects: [box, ...objects],
    choices: { items: objects.map((o) => o.id), wrap: true },
  });
}

const items = (s: Slide): SceneObject[] =>
  (s.choices?.items ?? []).map((id) => s.objects.find((o) => o.id === id) as SceneObject);

/** Altura em px CSS e as invariantes de um menu ajustado. */
function check(s: Slide, scale: number, minPx = 44): void {
  const list = items(s);
  for (const o of list) {
    expect(o.h * scale).toBeGreaterThanOrEqual(minPx);
    expect(o.y).toBeGreaterThanOrEqual(0);
    expect(o.y + o.h).toBeLessThanOrEqual(STAGE.h);
  }
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1] as SceneObject;
    const b = list[i] as SceneObject;
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.h - 1e-6); // ordem mantida, sem sobrepor
  }
}

describe('fitChoiceTargets (puro)', () => {
  it('celular deitado 800×360 (escala 2/3): 2, 3 e 4 opções de 52 pt passam a ≥ 44 px, dentro do palco', () => {
    const scale = 360 / 540;
    for (const n of [2, 3, 4]) {
      const before = menu(n);
      expect((items(before)[0] as SceneObject).h * scale).toBeLessThan(44); // 34,7 px: o defeito medido
      const after = fitChoiceTargets(before, { scale, minPx: 44, stage: STAGE });
      check(after, scale);
      // o centro do menu fica (o menu não foge do lugar que o autor pediu)
      const ob = items(before);
      const nb = items(after);
      const c0 = ((ob[0] as SceneObject).y + ((ob.at(-1) as SceneObject).y + (ob.at(-1) as SceneObject).h)) / 2;
      const c1 = ((nb[0] as SceneObject).y + ((nb.at(-1) as SceneObject).y + (nb.at(-1) as SceneObject).h)) / 2;
      expect(Math.abs(c1 - c0)).toBeLessThan(0.01);
      // a largura, o x e os outros objetos ficam
      for (const o of nb) expect([o.x, o.w]).toEqual([192, 576]);
      expect(after.objects[0]).toBe(before.objects[0]);
    }
  });

  it('retrato 360×640 (escala 0,375): 4 opções ≥ 44 px cabem no palco (vãos encolhidos)', () => {
    const scale = 360 / 960;
    const after = fitChoiceTargets(menu(4), { scale, minPx: 44, stage: STAGE });
    check(after, scale);
    const nb = items(after);
    expect((nb[0] as SceneObject).y).toBeGreaterThanOrEqual(CHOICE_TARGETS.marginPt - 1e-6);
  });

  it('menu no ALTO preso à margem de cima; menu embaixo preso à de baixo', () => {
    const scale = 360 / 960;
    const high = fitChoiceTargets(menu(3, 0), { scale, minPx: 44, stage: STAGE });
    check(high, scale);
    const low = fitChoiceTargets(menu(3, 380), { scale, minPx: 44, stage: STAGE });
    check(low, scale);
    expect(((items(low).at(-1) as SceneObject).y + (items(low).at(-1) as SceneObject).h) | 0).toBeLessThanOrEqual(
      STAGE.h - CHOICE_TARGETS.marginPt,
    );
  });

  it('PC 1280×720 (escala 4/3) e itens já altos: o MESMO slide (nenhum byte muda)', () => {
    const s = menu(4);
    expect(fitChoiceTargets(s, { scale: 1280 / 960, minPx: 44, stage: STAGE })).toBe(s);
    const tall = menu(3, 40, 70);
    expect(fitChoiceTargets(tall, { scale: 360 / 540, minPx: 44, stage: STAGE })).toBe(tall);
    const plain = simpleSlide('c.s01J0000000000000000000002', {
      objects: [option('c.s01J0000000000000000000002/a', 10)],
    });
    expect(fitChoiceTargets(plain, { scale: 0.5, minPx: 44, stage: STAGE })).toBe(plain);
  });

  it('imagem, objeto girado e item dentro de grupo ficam como estão (o hit test amplia o alvo deles)', () => {
    const s = menu(3);
    const objs = s.objects.map((o, i) =>
      i === 1
        ? ({ ...o, kind: 'image', image: { asset: '0000000000000000' } } as unknown as SceneObject)
        : i === 2
          ? { ...o, rot: 15 }
          : o,
    );
    const after = fitChoiceTargets({ ...s, objects: objs }, { scale: 2 / 3, minPx: 44, stage: STAGE });
    expect(after.objects[1]).toBe(objs[1]);
    expect(after.objects[2]).toBe(objs[2]);
    expect((after.objects[3] as SceneObject).h * (2 / 3)).toBeGreaterThanOrEqual(44);
  });

  /** O menu com uma caixa de fala COM TEXTO desenhada depois (por cima), como a vaga do layout. */
  function withSpeech(s: Slide): Slide {
    const speech = option('c.s01J0000000000000000000001/fala', 400, 120, {
      x: 60,
      w: 840,
      tags: [],
      text: { paragraphs: [{ runs: [{ text: 'A pergunta.' }] }] },
    } as Partial<SceneObject>);
    return { ...s, objects: [...s.objects, speech] };
  }

  it('menu "baixo" a 360 px: cresce para CIMA e não entra na caixa de fala', () => {
    const scale = 2 / 3;
    const after = fitChoiceTargets(withSpeech(menu(4, 140)), { scale, minPx: 44, stage: STAGE });
    check(after, scale);
    const last = items(after).at(-1) as SceneObject;
    expect(last.y + last.h).toBeLessThanOrEqual(400 - CHOICE_TARGETS.marginPt + 1e-6);
    expect(after.objects.at(-1)?.id).toBe('c.s01J0000000000000000000001/fala'); // a ordem de desenho fica
  });

  it('não cabe entre as caixas de texto (retrato, 4 opções): o palco todo e as opções POR CIMA da caixa', () => {
    const scale = 360 / 960;
    const after = fitChoiceTargets(withSpeech(menu(4)), { scale, minPx: 44, stage: STAGE });
    check(after, scale);
    const order = after.objects.map((o) => o.id);
    expect(order.slice(-4)).toEqual([
      'c.s01J0000000000000000000001/o1',
      'c.s01J0000000000000000000001/o2',
      'c.s01J0000000000000000000001/o3',
      'c.s01J0000000000000000000001/o4',
    ]);
    expect(order.indexOf('c.s01J0000000000000000000001/fala')).toBeLessThan(
      order.indexOf('c.s01J0000000000000000000001/o1'),
    );
  });

  it('a vaga do layout (`avoid`) conta como caixa mesmo sem texto; o autor que pôs o menu SOBRE a caixa decide', () => {
    const scale = 2 / 3;
    const s = menu(4, 140); // a "caixa" sem texto em y 400
    const free = fitChoiceTargets(s, { scale, minPx: 44, stage: STAGE });
    const freeLast = items(free).at(-1) as SceneObject;
    expect(freeLast.y + freeLast.h).toBeGreaterThan(400); // sem `avoid`, entra na área da caixa
    const avoided = fitChoiceTargets(s, {
      scale,
      minPx: 44,
      stage: STAGE,
      avoid: new Set(['c.s01J0000000000000000000001/caixa']),
    });
    const last = items(avoided).at(-1) as SceneObject;
    expect(last.y + last.h).toBeLessThanOrEqual(400 - CHOICE_TARGETS.marginPt + 1e-6);
    // menu desenhado já sobre a caixa (y 380..): a caixa não limita
    const over = fitChoiceTargets(menu(2, 380), {
      scale,
      minPx: 44,
      stage: STAGE,
      avoid: new Set(['c.s01J0000000000000000000001/caixa']),
    });
    check(over, scale);
  });

  it('grade 2×2 (itens lado a lado): cada linha cresce, as colunas ficam', () => {
    const a = option('g/a', 100, 40, { x: 100, w: 300 });
    const b = option('g/b', 100, 40, { x: 500, w: 300 });
    const c = option('g/c', 150, 40, { x: 100, w: 300 });
    const d = option('g/d', 150, 40, { x: 500, w: 300 });
    const s = simpleSlide('g', { objects: [a, b, c, d], choices: { items: ['g/a', 'g/b', 'g/c', 'g/d'] } });
    const after = fitChoiceTargets(s, { scale: 2 / 3, minPx: 44, stage: STAGE });
    const [na, nb, nc, nd] = after.objects as SceneObject[];
    expect(na?.y).toBe(nb?.y);
    expect(nc?.y).toBe(nd?.y);
    expect((nc?.y ?? 0) - ((na?.y ?? 0) + (na?.h ?? 0))).toBeCloseTo(10, 3);
    for (const o of after.objects) expect(o.h * (2 / 3)).toBeGreaterThanOrEqual(44);
  });

  it('palco minúsculo: a maior altura que cabe, sem sair do palco', () => {
    const after = fitChoiceTargets(menu(4), { scale: 0.1, minPx: 44, stage: STAGE });
    for (const o of items(after)) {
      expect(o.y).toBeGreaterThanOrEqual(0);
      expect(o.y + o.h).toBeLessThanOrEqual(STAGE.h + 1e-6);
      expect(o.h).toBeGreaterThan(52);
    }
  });
});

describe('escala e regra do projeto', () => {
  const project = syntheticProject([simpleSlide('c.s01J0000000000000000000001')]);
  const portrait = { matchMedia: (q: string) => ({ matches: q.includes('portrait') }) };
  const landscape = { matchMedia: () => ({ matches: false }) };

  it('escala do host; celular em pé com jogo de paisagem = a escala do aparelho deitado', () => {
    project.player.orientation = 'landscape';
    expect(choiceTargetScale({ clientWidth: 800, clientHeight: 360 }, project, landscape)).toBeCloseTo(2 / 3, 6);
    expect(choiceTargetScale({ clientWidth: 360, clientHeight: 640 }, project, landscape)).toBeCloseTo(0.375, 6);
    expect(choiceTargetScale({ clientWidth: 360, clientHeight: 800 }, project, portrait)).toBeCloseTo(2 / 3, 6);
    project.player.orientation = 'any';
    expect(choiceTargetScale({ clientWidth: 360, clientHeight: 800 }, project, portrait)).toBeCloseTo(0.375, 6);
    project.player.orientation = 'landscape';
  });

  it('projeto IMPORTADO: o menu fica como o autor desenhou', () => {
    const s = menu(3);
    const host = { clientWidth: 800, clientHeight: 360 };
    expect(choiceTargetSlide(s, { ...project, import: {} as never }, host, landscape)).toBe(s);
    expect(choiceTargetSlide(s, project, host, landscape)).not.toBe(s);
  });
});

describe('no jogo (GameRuntime#mount)', () => {
  const games: TestGame[] = [];
  afterEach(() => {
    for (const g of games.splice(0)) g.dispose();
  });

  async function shown(w: number, h: number): Promise<number[]> {
    const slide = menu(3);
    const g = await makeGame({ project: syntheticProject([slide]), slides: [slide] });
    games.push(g);
    Object.defineProperty(g.host, 'clientWidth', { configurable: true, get: () => w });
    Object.defineProperty(g.host, 'clientHeight', { configurable: true, get: () => h });
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'c.s01J0000000000000000000001');
    return [1, 2, 3].map((k) => {
      const el = g.stage.layer.querySelector<HTMLElement>(`[data-nv-id="c.s01J0000000000000000000001/o${k}"]`);
      return parseFloat(el?.style.height ?? 'NaN');
    });
  }

  it('800×360: os botões montados com ≥ 66 pt (44 px na escala 2/3)', async () => {
    const hs = await shown(800, 360);
    for (const v of hs) expect(v * (360 / 540)).toBeGreaterThanOrEqual(44);
  });

  it('1280×720: os botões do autor (52 pt)', async () => {
    expect(await shown(1280, 720)).toEqual([52, 52, 52]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// PE23 — só as opções VISÍVEIS na pilha; o reajuste com o menu aberto (`ChoiceRefit`)
// ---------------------------------------------------------------------------------------------------------------

/** Menu de interrogatório: 5 opções; a 2ª, a 3ª e a 4ª com condição. */
function interrogation(top = 60): Slide {
  const s = menu(5, top);
  const cond: Record<string, string> = {
    'c.s01J0000000000000000000001/o2': 'a',
    'c.s01J0000000000000000000001/o3': '!a',
    'c.s01J0000000000000000000001/o4': 'b',
  };
  return {
    ...s,
    objects: s.objects.map((o): SceneObject => {
      const c = cond[o.id];
      return c ? ({ ...o, visibleWhen: c } as SceneObject) : o;
    }),
  };
}

/** Visibilidade de teste: `a` e `b` são flags; sem condição = visível. */
const vis =
  (flags: Record<string, boolean>) =>
  (o: SceneObject): boolean =>
    o.visibleWhen === undefined
      ? true
      : o.visibleWhen.startsWith('!')
        ? !flags[o.visibleWhen.slice(1)]
        : !!flags[o.visibleWhen];

/** Centro, vãos e ordem das visíveis (pt). */
function stackOf(s: Slide, visible: (o: SceneObject) => boolean): { ids: string[]; gaps: number[]; center: number } {
  const list = items(s).filter(visible);
  const gaps = list.slice(1).map((o, i) => o.y - ((list[i] as SceneObject).y + (list[i] as SceneObject).h));
  const first = list[0] as SceneObject;
  const last = list.at(-1) as SceneObject;
  return { ids: list.map((o) => o.id), gaps, center: (first.y + last.y + last.h) / 2 };
}

describe('PE23 — só as opções visíveis empilhadas (puro)', () => {
  const full = interrogation();
  const fullCenter = (60 + (60 + 5 * 52 + 4 * 12)) / 2;

  it('PC 1280×720: sem buraco (vão do autor 12 pt), mesma ordem, centrada onde a pilha inteira estava, 52 pt', () => {
    for (const flags of [
      { a: false, b: false },
      { a: true, b: false },
      { a: true, b: true },
    ]) {
      const v = vis(flags);
      const after = fitChoiceTargets(full, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: v });
      const st = stackOf(after, v);
      for (const g of st.gaps) expect(g).toBeCloseTo(12, 3);
      expect(Math.abs(st.center - fullCenter)).toBeLessThan(0.01);
      expect(st.ids).toEqual(
        items(full)
          .filter(v)
          .map((o) => o.id),
      );
      for (const o of items(after)) expect(o.h).toBe(52);
    }
  });

  it('todas visíveis no PC = o MESMO slide; uma só visível fica no centro da pilha inteira', () => {
    const all = (): boolean => true;
    expect(fitChoiceTargets(full, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: all })).toBe(full);
    const only = (o: SceneObject): boolean => o.id === 'c.s01J0000000000000000000001/o4';
    const after = fitChoiceTargets(full, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: only });
    expect(stackOf(after, only).center).toBeCloseTo(fullCenter, 3);
  });

  it('celular 800×360, 640×360 e 360×640: ≥ 44 px (3–4 visíveis cabem onde as 5 não), sem buraco, ordem', () => {
    // as 5 visíveis a 360×640 não cabem com 44 px (5 × 117 pt > 528 pt): o piso vem das VISÍVEIS
    expect(5 * (44 / 0.375)).toBeGreaterThan(STAGE.h - 12);
    for (const scale of [2 / 3, 0.5625, 0.375]) {
      for (const flags of [
        { a: false, b: false },
        { a: true, b: true },
      ]) {
        const v = vis(flags);
        const after = fitChoiceTargets(full, { scale, minPx: 44, stage: STAGE, visible: v });
        const list = items(after).filter(v);
        for (const o of list) {
          expect(o.h * scale).toBeGreaterThanOrEqual(44);
        }
        const st = stackOf(after, v);
        const g0 = st.gaps[0] as number;
        for (const g of st.gaps) expect(g).toBeCloseTo(g0, 2); // vãos iguais entre si (sem buraco)
        expect(g0).toBeLessThanOrEqual(12 + 0.01);
        expect(st.ids).toEqual(
          items(full)
            .filter(v)
            .map((o) => o.id),
        );
        const first = list[0] as SceneObject;
        const last = list.at(-1) as SceneObject;
        expect(first.y).toBeGreaterThanOrEqual(0);
        expect(last.y + last.h).toBeLessThanOrEqual(STAGE.h);
      }
    }
  });

  it('grade 2×2 com uma linha inteira escondida: a outra vai para o centro; meia linha escondida não mexe', () => {
    const a = option('g/a', 100, 52, { x: 100, w: 300, visibleWhen: 'a' });
    const b = option('g/b', 100, 52, { x: 500, w: 300, visibleWhen: 'a' });
    const c = option('g/c', 170, 52, { x: 100, w: 300 });
    const d = option('g/d', 170, 52, { x: 500, w: 300, visibleWhen: 'b' });
    const s = simpleSlide('g', { objects: [a, b, c, d], choices: { items: ['g/a', 'g/b', 'g/c', 'g/d'] } });
    const after = fitChoiceTargets(s, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: vis({ a: false, b: false }) });
    const [, , nc, nd] = after.objects as SceneObject[];
    expect(nc?.y).toBeCloseTo((100 + 222) / 2 - 26, 3);
    expect(nd?.y).toBe(nc?.y);
    const half = fitChoiceTargets(s, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: vis({ a: true, b: false }) });
    expect(half).toBe(s);
  });

  it('build PUBLICADO (sem `Project.import`): slide que nasceu no PowerPoint (ID = sldId) fica intacto', () => {
    const host = { clientWidth: 800, clientHeight: 360 };
    const p = syntheticProject([simpleSlide('c.s1')]);
    const win = { matchMedia: () => ({ matches: false }) };
    // o mesmo menu com o ID de slide de PowerPoint (sldId em dígitos)
    const ppt = JSON.parse(JSON.stringify(full).replaceAll('c.s01J0000000000000000000001', 'c.s1873')) as Slide;
    expect(choiceFitApplies(ppt, p)).toBe(false);
    expect(choiceTargetSlide(ppt, p, host, win, undefined, vis({}))).toBe(ppt);
    expect(choiceFitApplies(full, p)).toBe(true);
    expect(choiceTargetSlide(full, p, host, win, undefined, vis({}))).not.toBe(full);
  });

  it('IMPORTADO: nada muda mesmo com opções escondidas', () => {
    const host = { clientWidth: 800, clientHeight: 360 };
    const p = syntheticProject([simpleSlide('c.s01J0000000000000000000001')]);
    const win = { matchMedia: () => ({ matches: false }) };
    expect(choiceTargetSlide(full, { ...p, import: {} as never }, host, win, undefined, vis({}))).toBe(full);
  });
});

type FakeHandle = ChoiceHandle & { size: number };

describe('ChoiceRefit (o menu montado, sem remontar)', () => {
  const project = syntheticProject([simpleSlide('c.s01J0000000000000000000001')]);
  const win = { matchMedia: () => ({ matches: false }) };

  function fakeHandles(s: Slide, withSize: boolean): Map<string, FakeHandle> {
    const out = new Map<string, FakeHandle>();
    for (const o0 of s.objects) {
      let o = o0;
      let y = o0.y;
      const h: FakeHandle = {
        get object() {
          return o;
        },
        size: 0,
        baseBounds: () => ({ x: o.x, y, w: o.w, h: o.h }),
        setPosition(_x: number, ny: number) {
          y = ny;
        },
      };
      if (withSize)
        h.setSize = (w: number, nh: number): void => {
          o = { ...o, w, h: nh } as SceneObject;
          h.size++;
        };
      out.set(o0.id, h);
    }
    return out;
  }

  it('variável trocada com o menu aberto: só as visíveis reempilhadas; nada mudou = nada feito', () => {
    const base = interrogation();
    let flags = { a: false, b: false };
    const host = { clientWidth: 1280, clientHeight: 720 };
    const mounted = choiceTargetSlide(base, project, host, win, undefined, vis(flags));
    const hs = fakeHandles(mounted, false);
    const refit = new ChoiceRefit(base, undefined, choiceTargetScale(host, project, win), vis(flags));
    expect(refit.update(project, host, win, vis(flags), (id) => hs.get(id))).toEqual([]);
    flags = { a: true, b: true };
    expect(refit.update(project, host, win, vis(flags), (id) => hs.get(id)).length).toBeGreaterThan(0);
    const expected = fitChoiceTargets(base, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: vis(flags) });
    for (const o of items(expected).filter(vis(flags))) expect(hs.get(o.id)?.baseBounds().y).toBeCloseTo(o.y, 3);
  });

  it('redimensionar com o menu aberto: sem `setSize` no render só posições; com ele, alturas também', () => {
    const base = interrogation();
    const v = vis({ a: true, b: false });
    for (const withSize of [false, true]) {
      let host = { clientWidth: 1280, clientHeight: 720 };
      const mounted = choiceTargetSlide(base, project, host, win, undefined, v);
      const hs = fakeHandles(mounted, withSize);
      const refit = new ChoiceRefit(base, undefined, choiceTargetScale(host, project, win), v);
      host = { clientWidth: 800, clientHeight: 360 };
      refit.update(project, host, win, v, (id) => hs.get(id));
      const list = [...hs.values()].filter((h) => base.choices?.items.includes(h.object.id) && v(h.object));
      for (const h of list) {
        if (withSize) expect(h.baseBounds().h * (2 / 3)).toBeGreaterThanOrEqual(44);
        else expect(h.size).toBe(0);
      }
      const bs = list.map((h) => h.baseBounds()).sort((p, q) => p.y - q.y);
      for (let i = 1; i < bs.length; i++) {
        const prev = bs[i - 1] as { y: number; h: number };
        expect((bs[i] as { y: number }).y).toBeGreaterThanOrEqual(prev.y + prev.h - 1e-6);
        // o alvo ampliado (o mais próximo vence) de cada opção dá ≥ 44 px: centros a ≥ 66 pt na escala 2/3
        const cur = bs[i] as { y: number; h: number };
        expect((cur.y + cur.h / 2 - (prev.y + prev.h / 2)) * (2 / 3)).toBeGreaterThanOrEqual(44 - 1e-3);
      }
    }
  });
});

describe('no jogo — PE23 e o reajuste com o menu aberto', () => {
  const games: TestGame[] = [];
  afterEach(() => {
    for (const g of games.splice(0)) g.dispose();
  });

  it('opções com condição: sem buraco; o jogo troca a flag com o menu aberto e o menu se refaz sem reentrar', async () => {
    const s0 = interrogation();
    const toggle = option('c.s01J0000000000000000000001/troca', 470, 50, {
      x: 10,
      w: 100,
      tags: [],
      on: { click: [{ do: 'setVar', name: 'a', op: 'set', value: 'true' }] },
    } as Partial<SceneObject>);
    const slide: Slide = {
      ...s0,
      objects: [...s0.objects, toggle],
      onEnter: [{ do: 'setVar', name: 'entradas', op: 'add', value: '1' }],
    };
    const p = syntheticProject([slide], {
      variables: [
        { name: 'a', type: 'boolean', initial: false },
        { name: 'b', type: 'boolean', initial: false },
        { name: 'entradas', type: 'number', initial: 0 },
      ],
    } as never);
    const g = await makeGame({ project: p, slides: [slide] });
    games.push(g);
    let w = 1280;
    let h = 720;
    Object.defineProperty(g.host, 'clientWidth', { configurable: true, get: () => w });
    Object.defineProperty(g.host, 'clientHeight', { configurable: true, get: () => h });
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'c.s01J0000000000000000000001');
    await g.sched.advance(100);
    const el = (k: number): HTMLElement =>
      g.stage.layer.querySelector<HTMLElement>(`[data-nv-id="c.s01J0000000000000000000001/o${k}"]`) as HTMLElement;
    const noHole = (ks: number[]): void => {
      const b = ks.map((k) => ({ y: parseFloat(el(k).style.top), h: parseFloat(el(k).style.height) }));
      for (let i = 1; i < b.length; i++) {
        const prev = b[i - 1] as { y: number; h: number };
        expect((b[i] as { y: number }).y - (prev.y + prev.h)).toBeCloseTo(12, 2);
      }
    };
    noHole([1, 3, 5]); // a = falso: o1, o3, o5
    const nodes = [1, 2, 3, 4, 5].map(el);
    g.game.input({ type: 'click', object: 'c.s01J0000000000000000000001/troca', t: 0 });
    await g.sched.advance(50);
    expect(g.game.state.vars['a']).toBe(true);
    noHole([1, 2, 5]); // a = verdadeiro: o1, o2, o5
    // os MESMOS elementos (nada remontado) e a entrada do slide não se repetiu
    expect([1, 2, 3, 4, 5].map(el)).toEqual(nodes);
    expect(g.game.state.vars['entradas']).toBe(1);
    // redimensionar com o menu aberto (800×360): refaz sem remontar e sem buraco
    w = 800;
    h = 360;
    window.dispatchEvent(new Event('resize'));
    await g.sched.advance(16);
    // com o `setSize` do render as ALTURAS crescem até 44 px na tela (66,05 pt na escala 2/3) e o vão do autor fica
    const b = [1, 2, 5].map((k) => ({ y: parseFloat(el(k).style.top), h: parseFloat(el(k).style.height) }));
    for (const r of b) expect(r.h * (2 / 3)).toBeGreaterThanOrEqual(44 - 1e-3);
    noHole([1, 2, 5]);
    expect([1, 2, 3, 4, 5].map(el)).toEqual(nodes);
    expect(g.game.state.vars['entradas']).toBe(1);
  });
});
