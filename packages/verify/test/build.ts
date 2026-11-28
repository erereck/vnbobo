/**
 * Construtores de projetos SINTÉTICOS para os testes do verificador (nada de conteúdo real).
 * Todo projeto montado aqui passa pelo validador ESTRUTURAL do formato (`assertValid*`), para
 * que os testes exercitem dados que o importador/editor realmente poderiam gravar.
 */
import {
  DEFAULT_PLAYER_SETTINGS,
  ENGINE_ACCEPT,
  FORMAT_ID,
  assertValidProject,
  assertValidSectionFile,
  emptySlide,
  type Action,
  type Chapter,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type Watch,
} from '@vnbobo/format';

export const ASSET = 'b0bddbff73a4d537';

/** Slide vazio + campos extras. */
export function slide(id: SlideId, extra: Partial<Slide> = {}): Slide {
  return { ...emptySlide(id), ...extra };
}

/** Forma retangular 100×100 (sem ações). */
export function shape(id: ObjectId, extra: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id,
    name: id.split('/')[1] ?? id,
    kind: 'shape',
    x: 0,
    y: 0,
    w: 100,
    h: 100,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FFFFFF' },
    ...extra,
  };
}

/** Botão `ui` grande (120×80, longe das bordas) com ações de clique. */
export function button(id: ObjectId, click: Action[], extra: Partial<ShapeObject> = {}): ShapeObject {
  return shape(id, { x: 400, y: 200, w: 120, h: 80, ui: true, on: { click }, ...extra });
}

export interface ChapterSpec {
  id: string;
  slides: Slide[];
  start?: SlideId;
  pauseSlide?: SlideId;
  onEnd?: Chapter['onEnd'];
  kind?: Chapter['kind'];
  unlockWhen?: string;
  /** F6: Regras do Capítulo. */
  watches?: Watch[];
  /** F6: slide do HUD do capítulo. */
  hud?: SlideId;
}

export interface Built {
  project: Project;
  sections: SectionFile[];
}

/** Projeto com um arquivo de seção `main` por capítulo. `start` padrão = 1º slide do 1º capítulo. */
export function build(chapters: ChapterSpec[], extra: Partial<Project> = {}): Built {
  const first = chapters[0]?.slides[0]?.id ?? 'a.s1';
  const project: Project = {
    format: FORMAT_ID,
    id: 'sintetico',
    title: 'Projeto sintético',
    stage: { w: 960, h: 540 },
    start: first,
    chapters: chapters.map((c) => ({
      id: c.id,
      title: c.id,
      start: c.start ?? c.slides[0]?.id ?? first,
      sections: [
        {
          id: 'main',
          title: 'Principal',
          file: `chapters/${c.id}/main.json`,
          slides: c.slides.map((s) => s.id),
          ...(c.slides.some((s) => s.hidden) ? { hidden: c.slides.filter((s) => s.hidden).map((s) => s.id) } : {}),
          // F6: a cópia de "Mostrar na sequência só quando…" (`syncSectionCopies`)
          ...(c.slides.some((s) => s.showWhen !== undefined)
            ? {
                conditional: Object.fromEntries(
                  c.slides.filter((s) => s.showWhen !== undefined).map((s) => [s.id, s.showWhen as string]),
                ),
              }
            : {}),
        },
      ],
      ...(c.watches ? { watches: c.watches } : {}),
      ...(c.hud ? { hud: { slide: c.hud } } : {}),
      ...(c.pauseSlide ? { pauseSlide: c.pauseSlide } : {}),
      ...(c.onEnd ? { onEnd: c.onEnd } : {}),
      ...(c.kind ? { kind: c.kind } : {}),
      ...(c.unlockWhen ? { unlockWhen: c.unlockWhen } : {}),
    })),
    variables: [{ name: 'n', type: 'number', initial: 0, scope: 'series' }],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: { ...DEFAULT_PLAYER_SETTINGS },
    modules: [{ id: 'battle', entry: 'builtin:battle' }],
    assets: {
      [ASSET]: {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${ASSET}.png`,
        bytes: 118,
        w: 4,
        h: 4,
        originalName: 'image1.png',
        origin: [{ file: 'sintetico.pptx', part: 'ppt/media/image1.png' }],
      },
    },
    ...extra,
  };
  const sections: SectionFile[] = chapters.map((c) => ({
    format: FORMAT_ID,
    chapter: c.id,
    section: 'main',
    slides: c.slides,
  }));
  // validação estrutural (cópias: o validador não muta, mas o teste pode mutar depois). O verificador
  // RESOLVE os slides vinculados (P03) e lê a lógica da F6 (L03): aceita os campos das duas guardas
  // (FORMATO §5.3.7, §5.9.9 — `ENGINE_ACCEPT`)
  assertValidProject(JSON.parse(JSON.stringify(project)), ENGINE_ACCEPT);
  for (const s of sections) assertValidSectionFile(JSON.parse(JSON.stringify(s)), ENGINE_ACCEPT);
  return { project, sections };
}

/** Atalhos de ações. */
export const go = (slide: SlideId, extra: Partial<Action> = {}): Action => ({ do: 'goto', slide, ...extra }) as Action;
export const next: Action = { do: 'next' };

/** Objetos achatados de um slide (para buscar por id nos testes). */
export function allObjects(objects: readonly SceneObject[]): SceneObject[] {
  return objects.flatMap((o) => (o.kind === 'group' ? [o, ...allObjects(o.children)] : [o]));
}

/**
 * Perfil do capítulo sintético:
 * - `realistic`: como os episódios do SUB (fala com seta, cenário sem ação, menus a cada 10
 *   slides com saltos locais, "voltar" raro, ficha chamada a cada 100 slides, desafios);
 * - `stress`: TODO objeto extra navega (saltos espalhados, `call` e `lastViewed` em massa) —
 *   o pior caso das arestas dinâmicas.
 */
export type SyntheticProfile = 'realistic' | 'stress';

/** Capítulo sintético (IDs `<ch>.s256…`; o slide `<ch>.s258` serve de pausa). */
export function syntheticChapter(ch: string, n: number, objectsPerSlide: number, profile: SyntheticProfile): Slide[] {
  const id = (i: number): string => `${ch}.s${(((i % n) + n) % n) + 256}`;
  return Array.from({ length: n }, (_, i): Slide => {
    const sid = id(i);
    const objects: SceneObject[] = [
      shape(`${sid}/2`, { x: 0, y: 0, w: 960, h: 540 }),
      shape(`${sid}/3`, {
        x: 40,
        y: 380,
        w: 880,
        h: 130,
        text: {
          insets: { l: 14, t: 10, r: 14, b: 10 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          role: 'dialogue',
          paragraphs: [
            { runs: [{ text: `Fala ${i}: ${'blá '.repeat(20)}`, font: 'Comic Sans MS', size: 20, color: '#FFFFFF' }] },
          ],
        },
      }),
      {
        id: `${sid}/4`,
        name: 'Next',
        kind: 'group',
        x: 850,
        y: 20,
        w: 94,
        h: 67,
        children: [
          shape(`${sid}/5`, { x: 0, y: 0, w: 94, h: 67, ui: true, tags: ['advance-button'], on: { click: [next] } }),
        ],
      },
    ];
    const menu = profile === 'realistic' && i % 10 === 9;
    for (let k = objects.length; k < objectsPerSlide; k++) {
      let click: Action[] | undefined;
      if (profile === 'stress')
        click =
          k % 5 === 0
            ? [{ do: 'call', slide: id(i + 1) }]
            : k % 3 === 0
              ? [{ do: 'lastViewed' }]
              : [go(id(i * 7 + k * 13))];
      else if (menu && k < 6) click = [go(id(i + k * 3 - 5))];
      else if (k === 6 && i % 40 === 20) click = [{ do: 'lastViewed' }];
      else if (k === 6 && i % 100 === 50) click = [{ do: 'call', slide: id(i + 1) }];
      objects.push(
        shape(`${sid}/${k + 10}`, {
          x: (k * 37) % 900,
          y: (k * 53) % 300,
          w: 70,
          h: 90,
          ...(click ? { on: { click }, ui: true } : {}),
          ...(k % 4 === 0 ? { visibleWhen: `visible("${sid}/3")` } : {}),
        }),
      );
    }
    const returns = profile === 'stress' ? i % 10 === 5 : i % 100 === 51;
    return slide(sid, {
      hidden: i % 50 === 49 || (profile === 'realistic' && i % 100 === 51),
      advance: { onClick: false, tapAnywhere: profile === 'stress' ? i % 3 !== 0 : !menu },
      objects,
      ...(returns ? { onEnter: [{ do: 'if', cond: 'n > 1', then: [{ do: 'return' }] }] as Action[] } : {}),
      ...(i % 17 === 3 ? { challenge: { title: 'x', onWin: [go(id(i + 2))], onLose: [{ do: 'gameOver' }] } } : {}),
    });
  });
}

/**
 * Cadeia "volta do return → lastViewed → fallback" (`links` elos + um slide final): cada elo custa
 * ~2 iterações do ponto fixo — `c_k` chama `x_k`; o `return` de `x_k` volta a `c_k`; o `lastViewed`
 * de `c_k` vê `x_k` no histórico e o leva ao fluxo principal (pilha vazia), onde o `fallback` de
 * `x_k` alcança `c_{k+1}`. Sem o `lastViewed`, `c_{k+1}` é inalcançável.
 */
export function lastViewedChain(links: number): Built {
  const slides: Slide[] = [];
  for (let k = 0; k < links; k++) {
    const c = `a.s${2 * k + 1}`;
    const x = `a.s${2 * k + 2}`;
    slides.push(
      slide(c, {
        objects: [button(`${c}/2`, [{ do: 'call', slide: x }]), button(`${c}/3`, [{ do: 'lastViewed' }], { y: 0 })],
      }),
      slide(x, { hidden: true, objects: [button(`${x}/2`, [{ do: 'return' }])] }),
    );
  }
  const last = `a.s${2 * links + 1}`;
  slides.push(slide(last, { objects: [button(`${last}/2`, [{ do: 'endShow' }])] }));
  return build([{ id: 'a', slides }]);
}
