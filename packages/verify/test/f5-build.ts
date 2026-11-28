/**
 * Construtores SINTÉTICOS da F5 para os testes do verificador (P03): layouts, personagens, slides
 * vinculados, o gerador com semente de um projeto de 1.000 falas e o "equivalente sem vínculo" (os
 * mesmos palcos copiados slide a slide, como faria quem não tem o slide vinculado). Nada de
 * conteúdo real: nomes, textos e imagens inventados. Todo projeto passa pelo validador estrutural
 * (`build`, com `{ f5: 'accept' }`) — o que o editor da F5 poderia gravar.
 */
import {
  createSlideResolver,
  forEachObject,
  remapIds,
  type Character,
  type DialogueLine,
  type ImageObject,
  type LayoutDef,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { ASSET, build, shape, slide, type Built, type ChapterSpec } from './build.ts';

/** Segunda imagem do manifesto (sprites/ícones que não aparecem no palco). */
export const ASSET2 = 'c1ceeffd00a4d538';

export function textBody(text: string, extra: Partial<TextBody> = {}, font = 'Comic Relief', size = 20): TextBody {
  return {
    insets: { l: 7, t: 4, r: 7, b: 4 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ runs: [{ text, font, size, color: '#FFFFFF' }] }],
    ...extra,
  };
}

export function image(id: ObjectId, extra: Partial<ImageObject> = {}): ImageObject {
  return {
    id,
    name: id.split('/')[1] ?? id,
    kind: 'image',
    x: 200,
    y: 150,
    w: 160,
    h: 300,
    image: { asset: ASSET },
    ...extra,
  };
}

/**
 * Layout ADV com caixa (tinta no contorno), fala, nome (tinta no preenchimento), dois retratos
 * (esquerdo e direito) e ▶ — e máquina de escrever. IDs `layout:<id>/1..6`.
 */
export function advLayout(id = 'fala', extra: Partial<LayoutDef> = {}): LayoutDef {
  const L = (n: number): ObjectId => `layout:${id}/${n}`;
  const objects: SceneObject[] = [
    shape(L(1), {
      x: 40,
      y: 380,
      w: 880,
      h: 140,
      fill: { type: 'solid', color: '#202020' },
      line: { fill: { type: 'solid', color: '#FFFFFF' }, width: 2 },
    }),
    shape(L(2), { x: 60, y: 400, w: 840, h: 100, fill: { type: 'none' }, text: textBody('Modelo da fala') }),
    shape(L(3), { x: 60, y: 340, w: 200, h: 40, text: textBody('Nome') }),
    image(L(4), { x: 0, y: 290, w: 80, h: 80 }),
    image(L(5), { x: 880, y: 290, w: 80, h: 80 }),
    shape(L(6), { x: 860, y: 470, w: 80, h: 60, fill: { type: 'solid', color: '#FFFFFF' } }),
  ];
  return {
    id,
    name: `Layout ${id}`,
    behavior: 'adv',
    objects,
    slots: [
      { role: 'dialogue', object: L(2) },
      { role: 'box', object: L(1), tint: 'line' },
      { role: 'speaker', object: L(3), tint: 'fill' },
      { role: 'portrait', object: L(4), side: 'left' },
      { role: 'portrait', object: L(5), side: 'right' },
      { role: 'advance', object: L(6) },
    ],
    typewriter: { letterMs: 25 },
    ...extra,
  };
}

/** Layout NVL de uma caixa (`layout:<id>/1`). */
export function nvlLayout(id = 'nvl'): LayoutDef {
  return {
    id,
    name: `Narração ${id}`,
    behavior: 'nvl',
    objects: [
      shape(`layout:${id}/1`, { x: 60, y: 40, w: 840, h: 460, fill: { type: 'none' }, text: textBody('Modelo') }),
    ],
    slots: [{ role: 'dialogue', object: `layout:${id}/1` }],
    typewriter: { letterMs: 20 },
  };
}

/** Layout de balão (`layout:<id>/1`, com rabicho). */
export function balloonLayout(id = 'balao'): LayoutDef {
  return {
    id,
    name: `Balão ${id}`,
    behavior: 'balloon',
    objects: [
      shape(`layout:${id}/1`, {
        x: 300,
        y: 60,
        w: 300,
        h: 90,
        geometry: { preset: 'wedgeRoundRectCallout' },
        text: textBody('Modelo'),
      }),
    ],
    slots: [{ role: 'dialogue', object: `layout:${id}/1` }],
  };
}

export const ANA: Character = { id: 'ana', name: 'Ana', color: '#D2486C', icon: ASSET, sprites: { feliz: ASSET } };
export const BETO: Character = { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: ASSET, side: 'right' };
/** Sem imagem nenhuma (o retrato fica vazio). */
export const CAIO: Character = { id: 'caio', name: 'Caio', color: '#3A9D5D' };

export function line(speaker: string | undefined, text: string, extra: Partial<DialogueLine> = {}): DialogueLine {
  return { ...(speaker !== undefined ? { speaker } : {}), runs: [{ text }], ...extra };
}

const TAP = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' as const }] };

/** Slide de fala (avança pelo toque). */
export function talk(id: SlideId, extra: Partial<Slide> = {}): Slide {
  return slide(id, { advance: TAP, ...extra });
}

/** Slide vinculado (fundo herdado = o marcador `none`; avança pelo toque). */
export function linked(id: SlideId, from: SlideId, extra: Partial<Slide> = {}): Slide {
  return slide(id, { inherits: { from }, background: { type: 'none' }, advance: TAP, ...extra });
}

/** Projeto F5 sintético: personagens, layouts e o 2º asset no manifesto. */
export function buildVn(
  chapters: ChapterSpec[],
  opts: { layouts?: LayoutDef[]; characters?: Character[]; extra?: Partial<Project> } = {},
): Built {
  const base = build([{ id: 'x', slides: [slide('x.s1')] }]);
  const assets = {
    ...base.project.assets,
    [ASSET2]: { ...(base.project.assets[ASSET] as Project['assets'][string]), file: `assets/${ASSET2}.png` },
  };
  return build(chapters, {
    characters: opts.characters ?? [ANA, BETO],
    layouts: opts.layouts ?? [advLayout()],
    assets,
    ...opts.extra,
  });
}

// ---------------------------------------------------------------------------
// Gerador com semente: 1.000 falas
// ---------------------------------------------------------------------------

/** PRNG pequeno e determinístico (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SyntheticVnOptions {
  /** Cenas (cada uma com uma base). Padrão 10. */
  scenes?: number;
  /** Falas ADV por cena (a base conta). Padrão 70. */
  adv?: number;
  /** Falas da página NVL por cena (uma cadeia). Padrão 30. */
  nvl?: number;
  /** Objetos de palco da base. Padrão 20. */
  stageObjects?: number;
  /**
   * Põe na base de cada cena objetos com PROBLEMA (botão pequeno com outro por cima, clique sem `ui`
   * num slide de fala, link quebrado, placa com a fonte substituta); falas sorteadas removem o objeto
   * de cima (`removed`) ou movem o botão (`overrides.x`) — o achado some nelas — ou gravam a SUA
   * sobrescrita que mantém o achado com a MESMA mensagem nas irmãs (o botão com 19 pt de largura; a
   * placa com um de dois textos longos diferentes, de altura estimada igual): cada irmã tem a sua
   * causa e o achado dela não pode ser agrupado com o de outra. Para a propriedade "o agrupamento não
   * perde nada, não inventa nada e só junta o que tem a mesma causa".
   */
  problems?: boolean;
}

/**
 * Projeto SINTÉTICO de falas vinculadas (padrão: 10 cenas × (70 falas ADV irmãs + 1 página NVL de
 * 30 encadeadas) = 1.000 falas): cada base tem um palco de 20 objetos (fundo, 3 sprites, cenário,
 * textos e um botão de menu `ui`); as falas ADV herdam da base com sobrescritas de pose (~20 %) e de
 * expressão (~20 %), 3 falantes; a página NVL é uma cadeia de 30 com o layout `nvl`.
 */
export function syntheticVn(seed: number, opts: SyntheticVnOptions = {}): Built {
  const random = rng(seed);
  const scenes = opts.scenes ?? 10;
  const adv = opts.adv ?? 70;
  const nvl = opts.nvl ?? 30;
  const stageObjects = opts.stageObjects ?? 20;
  const speakers = ['ana', 'beto', 'caio'];
  const slides: Slide[] = [];
  let n = 256;
  const nextId = (): SlideId => `v.s${n++}`;
  const sayings = ['Bom dia!', 'Você viu aquilo?', 'Acho que sim.', 'Vamos embora daqui.', 'Espere um pouco…'];
  const say = (): string =>
    `${sayings[Math.floor(random() * sayings.length)]} ${'lá '.repeat(Math.floor(random() * 12))}`;
  for (let c = 0; c < scenes; c++) {
    const baseId = nextId();
    const objects: SceneObject[] = [image(`${baseId}/2`, { x: 0, y: 0, w: 960, h: 540 })];
    for (let k = 0; k < 3; k++) objects.push(image(`${baseId}/${3 + k}`, { x: 120 + k * 260, y: 120, w: 160, h: 300 }));
    for (let k = objects.length; k < stageObjects - 1; k++)
      objects.push(
        shape(`${baseId}/${10 + k}`, {
          x: (k * 47) % 880,
          y: (k * 31) % 300,
          w: 60,
          h: 40,
          ...(k % 3 === 0 ? { text: textBody(`placa ${k}`) } : {}),
        }),
      );
    objects.push(
      shape(`${baseId}/9`, {
        x: 860,
        y: 10,
        w: 90,
        h: 70,
        ui: true,
        text: textBody('Menu'),
        on: { click: [{ do: 'menu', menu: 'pause' }] },
      }),
    );
    const small = `${baseId}/80`;
    const plate = `${baseId}/84`;
    const blocker = `${baseId}/81`;
    if (opts.problems)
      objects.push(
        ...smallButtonWithBlocker(baseId, { click: [{ do: 'menu', menu: 'pause' }] }),
        shape(`${baseId}/82`, {
          x: 500,
          y: 300,
          w: 100,
          h: 100,
          on: { click: [{ do: 'goto', slide: `v.s${n + 2}` }] },
        }),
        shape(`${baseId}/83`, {
          x: 650,
          y: 300,
          w: 100,
          h: 100,
          ui: true,
          on: { click: [{ do: 'goto', slide: 'v.s9' }] },
        }),
        shape(plate, { x: 60, y: 100, w: 840, h: 48, fill: { type: 'none' }, text: plateText('Placa') }),
      );
    const problemPatch = (): Partial<Slide> => {
      if (!opts.problems) return {};
      const p = random();
      if (p < 0.2) return { removed: [blocker] };
      if (p < 0.4) return { overrides: { [small]: { x: 101 } } };
      if (p < 0.55) return { overrides: { [small]: { w: 19 } } };
      if (p < 0.7) return { overrides: { [plate]: { text: plateText(random() < 0.5 ? LONG_A : LONG_B) } } };
      return {};
    };
    slides.push(
      talk(baseId, {
        objects,
        layout: 'fala',
        line: line(speakers[c % 3], say()),
        background: { type: 'solid', color: '#000000' },
      }),
    );
    for (let i = 1; i < adv; i++) {
      const id = nextId();
      const overrides: Slide['overrides'] = {};
      // pose nova (x ímpar: nunca igual à da base, que é par — sem `vn.overrideNoop` por acaso)
      if (random() < 0.2)
        overrides[`${baseId}/${3 + Math.floor(random() * 3)}`] = { x: 2 * Math.round(random() * 350) + 1 };
      const who = speakers[Math.floor(random() * 3)] as string;
      const patch = problemPatch();
      Object.assign(overrides, patch.overrides ?? {});
      slides.push(
        linked(id, baseId, {
          line: line(who, say(), random() < 0.2 ? { expression: 'feliz' } : {}),
          ...(Object.keys(overrides).length ? { overrides } : {}),
          ...(patch.removed ? { removed: patch.removed } : {}),
        }),
      );
    }
    let prev = baseId;
    for (let i = 0; i < nvl; i++) {
      const id = nextId();
      const patch = i === 0 ? {} : problemPatch();
      slides.push(
        linked(id, prev, {
          ...(i === 0 ? { layout: 'nvl' } : {}),
          line: line(random() < 0.3 ? undefined : (speakers[Math.floor(random() * 3)] as string), say()),
          ...patch,
        }),
      );
      prev = id;
    }
  }
  slides.push(slide(nextId(), { objects: [shape(`v.s${n - 1}/2`, { text: textBody('Fim') })] }));
  return buildVn([{ id: 'v', slides }], {
    layouts: [advLayout('fala'), nvlLayout('nvl')],
    characters: [ANA, BETO, { ...CAIO, icon: ASSET }],
    ...(opts.problems ? { extra: { fonts: PLATE_FONTS } } : {}),
  });
}

/** Fonte da placa do gerador: substituída por uma de métricas diferentes (o transbordo é estimado). */
const PLATE_FONTS: Project['fonts'] = {
  substitutions: { 'Trebuchet MS': { family: 'Fira Sans', metricCompatible: false } },
};
/** Dois textos DIFERENTES de mesmo tamanho: na placa, a mesma altura estimada (a mesma mensagem). */
export const LONG_A = `${'abcdefghij'.repeat(5)}abcdefgh`;
export const LONG_B = `${'zyxwvutsrq'.repeat(5)}zyxwvuts`;

/** Texto de placa (28 pt, fonte que o projeto substitui). */
export function plateText(text: string): TextBody {
  return textBody(text, {}, 'Trebuchet MS', 28);
}

/**
 * O MESMO jogo sem slide vinculado: cada slide é o seu palco resolvido copiado (o que se faria com
 * Ctrl+D), com IDs de objeto novos por slide (como a cópia do editor) e sem layouts.
 */
export function flatten(b: Built): Built {
  const all = new Map(b.sections.flatMap((f) => f.slides).map((s) => [s.id, s] as const));
  const resolver = createSlideResolver((id) => all.get(id));
  const sections: SectionFile[] = b.sections.map((f) => ({
    ...f,
    slides: f.slides.map((s) => {
      const r = resolver.resolve(b.project, s.id).slide;
      const objects = new Map<string, string>();
      let k = 2;
      forEachObject(r.objects, (o) => objects.set(o.id, `${s.id}/${k++}`));
      return remapIds(r, { objects });
    }),
  }));
  const { layouts: _l, ...project } = b.project;
  return { project: { ...project }, sections };
}

export const DUDA: Character = { id: 'duda', name: 'Duda', icon: ASSET2 };

/** Cadeia de `hops` slides vinculados sem fala a partir de `root` (`<ch>.s<from+1>`…): passos de encenação. */
export function chain(ch: string, root: SlideId, from: number, hops: number): Slide[] {
  const out: Slide[] = [];
  let prev = root;
  for (let i = 1; i <= hops; i++) {
    const id = `${ch}.s${from + i}`;
    out.push(linked(id, prev, { advance: { onClick: false, afterMs: 0 } }));
    prev = id;
  }
  return out;
}

/** Um projeto que dispara CADA código `vn.*` (um caso de cada; os casos isolados estão em `f5-rules.test.ts`). */
export function vnKitchenSink(): Built {
  const slides: Slide[] = [
    talk('k.s1', {
      layout: 'fala',
      line: line('ana', 'Oi!'),
      objects: [
        image('k.s1/2'),
        // vn.worldOnLayoutSlot: ocultar o ▶ do layout pelo MUNDO
        shape('k.s1/3', {
          x: 700,
          y: 20,
          w: 120,
          h: 80,
          ui: true,
          on: { click: [{ do: 'hide', targets: ['layout:fala/6'] }] },
        }),
      ],
      // vn.worldPoseVsOverride: o k.s3 tem pose própria do k.s1/2
      onEnter: [{ do: 'setPos', target: 'k.s1/2', x: '300' }],
    }),
    linked('k.s2', 'k.s1', { line: line('caio', 'Sem retrato.') }), // vn.portraitMissing
    linked('k.s3', 'k.s1', { line: line('beto', 'Andei.'), overrides: { 'k.s1/2': { x: 500 } } }),
    linked('k.s4', 'k.s1', { line: line('ana', 'Igual.'), overrides: { 'k.s1/2': { x: 200 } } }), // vn.overrideNoop
    linked('k.s5', 'k.s1', { layout: 'balao', line: line('ana', 'Psiu!') }), // vn.balloonNoAnchor
    slide('k.s10', { objects: [shape('k.s10/2')], advance: { onClick: false, afterMs: 0 } }),
    ...chain('k', 'k.s10', 10, 57), // vn.chainNearLimit (no k.s67)
  ];
  return buildVn([{ id: 'k', slides }], {
    layouts: [advLayout('fala'), balloonLayout('balao'), nvlLayout('sobra')], // vn.layoutUnused: sobra
    characters: [ANA, BETO, CAIO, DUDA], // vn.characterUnused: duda
  });
}

/** Atalho: um botão `ui` pequeno (20×12 pt) com outro objeto pintado POR CIMA (sem espaço para ampliar). */
export function smallButtonWithBlocker(owner: SlideId, click: ShapeObject['on']): ShapeObject[] {
  return [
    shape(`${owner}/80`, { x: 300, y: 200, w: 20, h: 12, ui: true, on: click ?? {} }),
    shape(`${owner}/81`, { x: 325, y: 195, w: 30, h: 30 }),
  ];
}
