/**
 * Apoio dos testes da F5 no runtime (P01): a fixture SINTÉTICA `vn` do formato e um GERADOR com
 * semente de projetos de N falas — bases com palco próprio (fundo, sprites com e sem `identity`, grupo),
 * falas ADV IRMÃS (1 salto) com sobrescritas (pose, expressão por `overrides.image`, ocultar), passos de
 * movimento (sem fala, Morph), balões ancorados no sprite, páginas NVL ENCADEADAS (`nvlChain` falas),
 * chat encadeado, layout com máquina de escrever `custom` e entradas, cópias DESVINCULADAS
 * (`unlinkSlide`, com `aliases`) e cópia de cópia. As famílias atravessam seções e pedaços (a base mora
 * noutro pedaço). Nada de conteúdo real: nomes, textos e imagens são sintéticos.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  FORMAT_ID,
  SECTION_CHUNK_SLIDES,
  createSlideResolver,
  forEachObject,
  serializeDocument,
  unlinkSlide,
  type AssetId,
  type BuildManifest,
  type Character,
  type DialogueLine,
  type LayoutDef,
  type LayoutEffect,
  type ObjectId,
  type ObjectOverride,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import type { SlideView } from '@vnbobo/render';
import vnProjectJson from '../../format/fixtures/vn/project.json' with { type: 'json' };
import vnSectionJson from '../../format/fixtures/vn/chapters/cena/main.json' with { type: 'json' };

export const VN_FIXTURE_DIR = resolve(import.meta.dirname, '..', '..', 'format', 'fixtures', 'vn');
export const VN_PROJECT = vnProjectJson as unknown as Project;
export const VN_SECTION = vnSectionJson as unknown as SectionFile;
/** A única imagem da fixture (4×4 px, sintética). */
export const VN_IMAGE = 'b0bddbff73a4d537' as AssetId;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function vnFixture(): { project: Project; section: SectionFile } {
  return { project: clone(VN_PROJECT), section: clone(VN_SECTION) };
}

// ---------------------------------------------------------------------------
// Gerador com semente
// ---------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface VnGenOptions {
  /** Falas (slides com `line`) a gerar; padrão 1.000. */
  lines?: number;
  /** Cenas (bases com palco próprio); padrão 10. */
  bases?: number;
  /** Falas de cada página NVL encadeada; padrão 30. */
  nvlChain?: number;
  /** Slides por seção; padrão 100. */
  sectionSlides?: number;
  /** Falas ADV desvinculadas (cópias com `aliases`); padrão 6 (+ 2 cópias de cópia). */
  unlinked?: number;
}

export interface VnGen {
  project: Project;
  sections: SectionFile[];
  slides: Slide[];
  byId: Map<SlideId, Slide>;
  /** Ordem da faixa (todas as seções). */
  order: SlideId[];
  /** As bases (palco próprio). */
  bases: SlideId[];
  /** Falas ADV desvinculadas (e as cópias de cópia, em `copyOfCopy`). */
  unlinked: SlideId[];
  copyOfCopy: SlideId[];
  /** Passos de movimento (sem fala, Morph). */
  steps: SlideId[];
  /** Contagens. */
  count: { lines: number; nvl: number; chat: number; balloon: number; steps: number };
}

/** Assets SINTÉTICOS do gerador (todos com os bytes da imagem da fixture). */
export const GEN_IMAGES: readonly AssetId[] = [
  'a0a0a0a0a0a0a0a1',
  'a0a0a0a0a0a0a0a2',
  'a0a0a0a0a0a0a0a3',
  'a0a0a0a0a0a0a0a4',
  'a0a0a0a0a0a0a0a5',
  'a0a0a0a0a0a0a0a6',
] as AssetId[];

const FADE: LayoutEffect = {
  class: 'entr',
  presetId: 10,
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 250 },
  ],
};
/** "Expandir" por letra (como o Salve: escala 10 % → 100 % em 250 ms) — o `custom` da máquina de escrever. */
export const GROW: LayoutEffect = {
  class: 'entr',
  presetId: 55,
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    { type: 'animScale', delay: 0, dur: 250, from: [0.1, 0.1], to: [1, 1] },
  ],
};

const text = (t: string, size: number, color = '#FFFFFF', extra: Partial<TextBody> = {}): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text: t, font: 'Comic Relief', size, color }] }],
  ...extra,
});

function shape(
  id: ObjectId,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject> = {},
): ShapeObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#202020' },
    ...extra,
  } as ShapeObject;
}

/** Layout "RPG" sintético: máquina de escrever `custom` (Expandir) + entradas (retrato no começo, ▶ depois do texto). */
export const RPG_LAYOUT: LayoutDef = {
  id: 'rpg',
  name: 'RPG (sintético)',
  behavior: 'adv',
  objects: [
    shape('layout:rpg/1', 40, 360, 880, 160, {
      geometry: { preset: 'roundRect' },
      line: { width: 3, fill: { type: 'solid', color: '#FFFFFF' } },
    }),
    shape('layout:rpg/2', 200, 380, 700, 120, {
      fill: { type: 'none' },
      text: text('Modelo', 22, '#FFFFFF', { role: 'dialogue' }),
    }),
    shape('layout:rpg/3', 60, 320, 180, 36, { text: text('Nome', 18, '#FFFFFF', { role: 'speaker' }) }),
    { id: 'layout:rpg/4', name: 'Retrato', kind: 'image', x: 60, y: 380, w: 120, h: 120, image: { asset: VN_IMAGE } },
    shape('layout:rpg/5', 880, 480, 24, 24, { geometry: { preset: 'triangle' }, rot: 90 }),
  ],
  slots: [
    { role: 'box', object: 'layout:rpg/1', tint: 'line' },
    { role: 'dialogue', object: 'layout:rpg/2' },
    { role: 'speaker', object: 'layout:rpg/3', tint: 'fill' },
    { role: 'portrait', object: 'layout:rpg/4' },
    { role: 'advance', object: 'layout:rpg/5' },
  ],
  typewriter: { letterMs: 20, custom: GROW },
  entrances: [
    { object: 'layout:rpg/4', effect: FADE, after: 'start', delayMs: 250 },
    { object: 'layout:rpg/5', effect: FADE, after: 'text', delayMs: 100 },
  ],
};

export const GEN_CHARACTERS: Character[] = [
  {
    id: 'ana',
    name: 'Ana',
    color: '#D2486C',
    icon: GEN_IMAGES[0] as AssetId,
    sprites: {
      feliz: GEN_IMAGES[1] as AssetId,
      bravo: GEN_IMAGES[2] as AssetId,
      'ep2/triste': GEN_IMAGES[3] as AssetId,
    },
    side: 'left',
  },
  { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: GEN_IMAGES[4] as AssetId, side: 'right' },
  { id: 'caio', name: 'Caio', color: '#3BAA5C', icon: GEN_IMAGES[5] as AssetId, side: 'left' },
];

const TAP = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' as const }] };
const WORDS = ['olá', 'sim', 'não', 'talvez', 'agora', 'depois', 'aqui', 'lá', 'vamos', 'espera', 'nunca', 'sempre'];

/** Gera o projeto sintético (determinístico pela semente). */
export function genVnProject(seed: number, opts: VnGenOptions = {}): VnGen {
  const r = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
  const chance = (p: number): boolean => r() < p;
  const totalLines = opts.lines ?? 1000;
  const nBases = opts.bases ?? 10;
  const nvlChain = opts.nvlChain ?? 30;
  const perSection = opts.sectionSlides ?? 100;
  const nUnlink = opts.unlinked ?? 6;
  const slides: Slide[] = [];
  const bases: SlideId[] = [];
  const steps: SlideId[] = [];
  const count = { lines: 0, nvl: 0, chat: 0, balloon: 0, steps: 0 };
  let n = 0;
  const nextId = (): SlideId => `vn.s${++n}` as SlideId;
  const sentence = (): string => {
    const k = 2 + Math.floor(r() * 9);
    const ws: string[] = [];
    for (let i = 0; i < k; i++) ws.push(pick(WORDS));
    const s = ws.join(' ');
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}${pick(['.', '!', '?', '…'])}`;
  };
  const genLine = (speakers = true): DialogueLine => {
    // a cada 25 falas, uma LONGA (~300 caracteres: a fala longa do JANTAR, que pede o reajuste do texto)
    let t = sentence();
    if (count.lines % 25 === 24) while (t.length < 280) t += ` ${sentence()}`;
    const line: DialogueLine = { runs: [{ text: t }] };
    if (chance(0.2)) line.runs.push({ text: ` ${pick(WORDS)}`, bold: true });
    if (speakers && chance(0.85)) line.speaker = pick(['ana', 'beto', 'caio']);
    if (line.speaker && chance(0.1)) line.name = '???';
    if (line.speaker === 'ana' && chance(0.4)) line.expression = pick(['feliz', 'bravo', 'ep2/triste', 'ep2/outra']);
    count.lines++;
    return line;
  };
  const familyQuota = Math.ceil(totalLines / nBases);

  for (let b = 0; b < nBases && count.lines < totalLines; b++) {
    const baseId = nextId();
    const sA = `${baseId}/2` as ObjectId;
    const sB = `${baseId}/3` as ObjectId;
    const grp = `${baseId}/4` as ObjectId;
    const layout = b % 5 === 4 ? 'rpg' : 'fala';
    const base: Slide = {
      id: baseId,
      name: `Cena ${b + 1}`,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: pick(['#335577', '#553377', '#775533', '#337755']) },
      objects: [
        shape(`${baseId}/1` as ObjectId, 0, 0, 960, 300, { fill: { type: 'solid', color: '#88AACC' } }),
        {
          id: sA,
          name: 'Sprite A',
          kind: 'image',
          x: 160 + Math.floor(r() * 80),
          y: 140,
          w: 160,
          h: 300,
          image: { asset: GEN_IMAGES[0] as AssetId },
          ...(b % 2 === 0 ? { identity: `vn:a${b}` } : {}),
        },
        {
          id: sB,
          name: 'Sprite B',
          kind: 'image',
          x: 620,
          y: 140,
          w: 160,
          h: 300,
          flipH: true,
          image: { asset: GEN_IMAGES[4] as AssetId },
        },
        {
          id: grp,
          name: 'Mesa',
          kind: 'group',
          x: 380,
          y: 260,
          w: 200,
          h: 100,
          children: [
            shape(`${baseId}/5` as ObjectId, 380, 260, 200, 60, { fill: { type: 'solid', color: '#6B4F2A' } }),
            shape(`${baseId}/6` as ObjectId, 400, 320, 160, 40, {
              fill: { type: 'none' },
              text: text(`placa ${b + 1}`, 14),
            }),
          ],
        },
      ],
      transition: { type: 'fade', ms: 200 },
      advance: TAP,
      bgm: null,
      layout,
      line: genLine(),
    };
    slides.push(base);
    bases.push(baseId);
    // falas ADV irmãs (1 salto), passos e balões
    let quota = Math.max(1, familyQuota - nvlChain - 7); // a base, a página NVL e o chat contam
    let prev: Slide = base;
    let poseX = (base.objects[1] as SceneObject).x;
    while (quota > 0 && count.lines < totalLines) {
      const id = nextId();
      const s: Slide = {
        id,
        hidden: false,
        kind: 'dialogue',
        background: { type: 'none' },
        objects: [],
        advance: TAP,
        inherits: { from: baseId },
        line: genLine(),
      };
      const ov: Record<ObjectId, ObjectOverride> = {};
      if (poseX !== (base.objects[1] as SceneObject).x) ov[sA] = { x: poseX };
      if (chance(0.15)) ov[sB] = { hidden: true };
      if (chance(0.12)) ov[sA] = { ...ov[sA], image: { asset: pick(GEN_IMAGES.slice(1, 4)) } };
      if (chance(0.06)) s.removed = [`${baseId}/6` as ObjectId];
      if (chance(0.1)) {
        s.layout = 'balao';
        (s.line as DialogueLine).anchor = sA;
        count.balloon++;
      }
      if (Object.keys(ov).length) s.overrides = ov;
      slides.push(s);
      quota--;
      prev = s;
      // passo de movimento depois de algumas falas (sem fala; Morph; herda da fala de cima)
      if (chance(0.08)) {
        poseX = 100 + Math.floor(r() * 400);
        const st: Slide = {
          id: nextId(),
          hidden: false,
          kind: 'cutscene',
          background: { type: 'none' },
          objects: [],
          transition: { type: 'morph', ms: 300, msSource: 'explicit' },
          advance: TAP,
          inherits: { from: prev.id },
          overrides: { [sA]: { x: poseX } },
        };
        slides.push(st);
        steps.push(st.id);
        count.steps++;
        prev = st;
      }
    }
    // página NVL encadeada (cada fala herda da anterior)
    let from: SlideId = baseId;
    for (let k = 0; k < nvlChain && count.lines < totalLines; k++) {
      const s: Slide = {
        id: nextId(),
        hidden: false,
        kind: 'dialogue',
        background: { type: 'none' },
        objects: [],
        advance: TAP,
        inherits: { from },
        line: genLine(k % 3 !== 0),
      };
      if (k === 0) {
        s.layout = 'nvl';
        (s.line as DialogueLine).clear = true;
      }
      slides.push(s);
      count.nvl++;
      from = s.id;
    }
    // conversa de celular (chat encadeado)
    from = baseId;
    for (let k = 0; k < 6 && count.lines < totalLines; k++) {
      const s: Slide = {
        id: nextId(),
        hidden: false,
        kind: 'dialogue',
        background: { type: 'none' },
        objects: [],
        advance: TAP,
        inherits: { from },
        line: genLine(),
      };
      if (k === 0) {
        s.layout = 'chat';
        (s.line as DialogueLine).clear = true;
      }
      slides.push(s);
      count.chat++;
      from = s.id;
    }
  }

  const project = clone(VN_PROJECT);
  project.id = 'vnsint';
  project.title = 'VN sintética (gerador do P01)';
  project.characters = clone(GEN_CHARACTERS);
  project.layouts = [...clone(VN_PROJECT.layouts ?? []), clone(RPG_LAYOUT)];
  for (const a of GEN_IMAGES)
    project.assets[a] = {
      ...clone(VN_PROJECT.assets[VN_IMAGE] as Project['assets'][string]),
      file: `assets/${a}.png`,
      originalName: `${a}.png`,
    };

  // cópias desvinculadas (`unlinkSlide`, modo `all`) e cópia de cópia
  const byId = new Map(slides.map((s) => [s.id, s] as const));
  const lookup = (id: SlideId): Slide | undefined => byId.get(id);
  const dependents = new Map<SlideId, number>();
  for (const s of slides) if (s.inherits) dependents.set(s.inherits.from, (dependents.get(s.inherits.from) ?? 0) + 1);
  const candidates = slides.filter(
    (s) => s.inherits && bases.includes(s.inherits.from) && s.layout === undefined && !dependents.has(s.id),
  );
  const unlinked: SlideId[] = [];
  const copyOfCopy: SlideId[] = [];
  const unlink = (id: SlideId): void => {
    let k = 100;
    const res = unlinkSlide(project, id, lookup, {
      newObjectId: () => `${id}/${k++}` as ObjectId,
      slides: byId.values(),
    });
    byId.set(id, res.slide);
    for (const d of res.dependents) byId.set(d.id, d);
  };
  const stride = Math.max(1, Math.floor(candidates.length / Math.max(1, nUnlink)));
  for (let i = 0; i < nUnlink && i * stride < candidates.length; i++) {
    const c = candidates[i * stride] as Slide;
    unlink(c.id);
    unlinked.push(c.id);
  }
  // cópia de cópia: uma fala NOVA que herda da cópia (fica logo depois dela) e é desvinculada também
  const order = slides.map((s) => s.id);
  for (const u of unlinked.slice(0, 2)) {
    const src = byId.get(u) as Slide;
    const sprite = src.objects.find((o) => o.kind === 'image' && (o.aliases?.length ?? 0) > 0);
    const id = nextId();
    const s: Slide = {
      id,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'none' },
      objects: [],
      advance: TAP,
      inherits: { from: u },
      line: genLine(),
      ...(sprite ? { overrides: { [sprite.id]: { x: sprite.x + 40 } } } : {}),
    };
    byId.set(id, s);
    order.splice(order.indexOf(u) + 1, 0, id);
    unlink(id);
    copyOfCopy.push(id);
  }

  // seções de `perSection` slides (as famílias atravessam seções e pedaços)
  const sections: SectionFile[] = [];
  const chapterSections: Project['chapters'][number]['sections'] = [];
  for (let i = 0, k = 0; i < order.length; i += perSection, k++) {
    const ids = order.slice(i, i + perSection);
    const file = `chapters/vn/p${k}.json`;
    sections.push({
      format: FORMAT_ID,
      chapter: 'vn',
      section: `p${k}`,
      slides: ids.map((id) => byId.get(id) as Slide),
    });
    chapterSections.push({ id: `p${k}`, title: `Parte ${k + 1}`, file, slides: ids });
  }
  project.start = order[0] as SlideId;
  project.chapters = [
    { id: 'vn', title: 'VN', start: project.start, sections: chapterSections, kind: 'story', onEnd: 'endShow' },
  ];
  const all = order.map((id) => byId.get(id) as Slide);
  return {
    project,
    sections,
    slides: all,
    byId,
    order,
    bases,
    unlinked,
    copyOfCopy,
    steps,
    count,
  };
}

/** Grava o projeto gerado numa pasta (project.json, seções, assets com os bytes da imagem da fixture). */
export function writeVnProject(dir: string, gen: VnGen): void {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'project.json'), serializeDocument(gen.project));
  for (const [i, sec] of gen.sections.entries()) {
    const file = join(dir, gen.project.chapters[0]?.sections[i]?.file as string);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, serializeDocument(sec));
  }
  for (const a of [VN_IMAGE, ...GEN_IMAGES])
    copyFileSync(join(VN_FIXTURE_DIR, 'assets', `${VN_IMAGE}.png`), join(dir, 'assets', `${a}.png`));
}

// ---------------------------------------------------------------------------
// Pedaços publicados em memória (como o build: `sectionChunkIndex`)
// ---------------------------------------------------------------------------

export interface ChunkedFiles {
  manifest: Pick<BuildManifest, 'sections' | 'chunkSlides' | 'tables'>;
  /** URL relativa à base → JSON. */
  files: Map<string, unknown>;
  /** URLs pedidas (na ordem). */
  requests: string[];
  fetch: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
}

export function chunkedFiles(
  project: Project,
  sections: readonly SectionFile[],
  chunkSlides = SECTION_CHUNK_SLIDES,
  base = '/g/',
): ChunkedFiles {
  const files = new Map<string, unknown>();
  const manifest: ChunkedFiles['manifest'] = { sections: {}, chunkSlides, tables: {} };
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const sf = sections.find((s) => s.chapter === ch.id && s.section === sec.id);
      if (!sf) continue;
      const list: string[] = [];
      for (let i = 0, k = 0; i < sec.slides.length; i += chunkSlides, k++) {
        const f = sec.file.replace(/\.json$/, `.${k}.json`);
        list.push(f);
        const ids = new Set(sec.slides.slice(i, i + chunkSlides));
        files.set(base + f, { ...sf, slides: sf.slides.filter((s) => ids.has(s.id)) });
      }
      manifest.sections[`${ch.id}/${sec.id}`] = list;
    }
  const requests: string[] = [];
  return {
    manifest,
    files,
    requests,
    fetch: (url) => {
      requests.push(url);
      const body = files.get(url);
      return Promise.resolve({
        ok: body !== undefined,
        status: body !== undefined ? 200 : 404,
        json: () => Promise.resolve(clone(body)),
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Comparação palco montado × resolvido
// ---------------------------------------------------------------------------

/** O resolvido INDEPENDENTE (um resolvedor novo, sem o cache da fonte) de um slide. */
export function independentResolve(project: Project, byId: ReadonlyMap<SlideId, Slide>, id: SlideId): Slide {
  return createSlideResolver((x) => byId.get(x)).resolve(project, id).slide;
}

export interface MountedObject {
  id: ObjectId;
  kind: string;
  left: string;
  top: string;
  width: string;
  height: string;
  transform: string;
  hidden: boolean;
  image: string | null;
  text: string;
}

/** O que a VISÃO montada mostra de cada objeto (DOM: caixa, transformação, oculto, imagem, texto). */
export function mountedStage(view: SlideView): MountedObject[] {
  const out: MountedObject[] = [];
  for (const h of view.objects.values()) {
    const el = h.el;
    const img = el.querySelector(':scope > .nv-c > .nv-paint img, :scope > .nv-c > .nv-paint image');
    out.push({
      id: h.id,
      kind: h.object.kind,
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height,
      transform: el.style.transform,
      hidden: el.style.visibility === 'hidden',
      image: img ? (img.getAttribute('src') ?? img.getAttribute('href')) : null,
      text: h.object.kind === 'shape' ? (el.querySelector(':scope > .nv-c > .nv-text')?.textContent ?? '') : '',
    });
  }
  return out;
}

/** Os objetos do slide (DFS: pai antes dos filhos) — a ordem das handles. */
export function dfsObjects(slide: Slide): SceneObject[] {
  const out: SceneObject[] = [];
  forEachObject(slide.objects, (o) => out.push(o));
  return out;
}

/** Texto puro de um objeto (parágrafos sem separador — como o `textContent` da visão). */
export function objectText(o: SceneObject): string {
  if (o.kind !== 'shape' || !o.text) return '';
  return o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('');
}
