/**
 * Mundos SINTÉTICOS da F5 para os testes da P04 (build, prévia, relatório, capa): a fixture `vn` do
 * formato enriquecida com imagens sintéticas por personagem e poses sobrescritas, e um projeto de
 * 1.000 falas gerado com semente (10 bases, cadeias NVL de 30). Nada dos jogos (CLAUDE.md, inegociável 3).
 */
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type {
  AssetEntry,
  AssetId,
  Character,
  DialogueLine,
  LayoutDef,
  Project,
  SceneObject,
  SectionFile,
  Slide,
  TextBody,
} from '@vnbobo/format';
import { REPO_ROOT } from '../src/index.ts';
import { loadSharp } from '../src/cover.ts';

export const VN_FIXTURE = resolve(REPO_ROOT, 'packages/format/fixtures/vn');
/** O único asset da fixture `vn` (4×4; modelo das vagas de retrato). */
export const VN_FIXTURE_ASSET = 'b0bddbff73a4d537';

/** Imagens sintéticas do mundo `vn` enriquecido (IDs fixos, cores distintas: nenhum conteúdo repetido). */
export const VN_IMAGES = {
  spriteA: { id: 'f5a0000000000001', w: 800, h: 1500, color: '#C04040' },
  spriteB: { id: 'f5a0000000000002', w: 800, h: 1500, color: '#4040C0' },
  pose: { id: 'f5a0000000000003', w: 800, h: 1500, color: '#40A040' },
  iconA: { id: 'f5a0000000000004', w: 512, h: 512, color: '#D2486C' },
  feliz: { id: 'f5a0000000000005', w: 512, h: 512, color: '#E0A020' },
  bravo: { id: 'f5a0000000000006', w: 512, h: 512, color: '#802020' },
  iconB: { id: 'f5a0000000000007', w: 512, h: 512, color: '#2F6FDB' },
} as const;

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

export function imageEntry(id: AssetId, w: number, h: number, bytes: number): AssetEntry {
  return {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes,
    w,
    h,
    hasAlpha: false,
    originalName: `${id}.png`,
    origin: [],
  };
}

/** PNG liso sintético (sharp). */
export async function solidPng(w: number, h: number, color: string): Promise<Buffer> {
  return loadSharp()({ create: { width: w, height: h, channels: 3, background: color } })
    .png()
    .toBuffer();
}

async function writeImages(
  dir: string,
  project: Project,
  images: readonly { id: AssetId; w: number; h: number; color: string }[],
): Promise<void> {
  mkdirSync(join(dir, 'assets'), { recursive: true });
  for (const im of images) {
    const png = await solidPng(im.w, im.h, im.color);
    writeFileSync(join(dir, 'assets', `${im.id}.png`), png);
    project.assets[im.id] = imageEntry(im.id, im.w, im.h, png.length);
  }
}

/**
 * Enriquecimento da fixture `vn` (em memória): personagens com ícone e sprites próprios, sprites do
 * palco com imagens próprias, POSE sobrescrita (`overrides.image`) na fala 2 e TAMANHO sobrescrito
 * (`overrides.w/h`, o dobro) no passo de movimento 4 — que a fala 5 herda.
 */
export function enrichVn(project: Project, section: SectionFile): void {
  const I = VN_IMAGES;
  const chars = project.characters as Character[];
  const ana = chars.find((c) => c.id === 'ana') as Character;
  const beto = chars.find((c) => c.id === 'beto') as Character;
  ana.icon = I.iconA.id;
  ana.sprites = { feliz: I.feliz.id, 'ep2/bravo': I.bravo.id };
  beto.icon = I.iconB.id;
  const byId = new Map(section.slides.map((s) => [s.id, s]));
  const s1 = byId.get('cena.s1') as Slide;
  for (const o of s1.objects)
    if (o.kind === 'image') o.image = { asset: o.id === 'cena.s1/2' ? I.spriteA.id : I.spriteB.id };
  const s2 = byId.get('cena.s2') as Slide;
  s2.overrides = { 'cena.s1/2': { flipH: true, image: { asset: I.pose.id } } };
  const s4 = byId.get('cena.s4') as Slide;
  s4.overrides = { 'cena.s1/2': { x: 320, w: 320, h: 600 } };
}

/** Copia a fixture `vn` para `dir`, enriquece (`enrichVn`) e grava as imagens sintéticas. */
export async function writeVnProject(dir: string): Promise<{ project: Project; section: SectionFile }> {
  cpSync(VN_FIXTURE, dir, { recursive: true });
  const project = readJson<Project>(join(dir, 'project.json'));
  const section = readJson<SectionFile>(join(dir, 'chapters/cena/main.json'));
  enrichVn(project, section);
  await writeImages(dir, project, Object.values(VN_IMAGES));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project, null, 1));
  writeFileSync(join(dir, 'chapters/cena/main.json'), JSON.stringify(section, null, 1));
  return { project, section };
}

// ---------------------------------------------------------------------------
// Projeto de 1.000 falas (semente fixa)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['casa', 'porta', 'mar', 'tarde', 'trem', 'livro', 'chave', 'ponte', 'rua', 'janela', 'café', 'noite'];

export interface ThousandWorld {
  project: Project;
  section: SectionFile;
  images: { id: AssetId; w: number; h: number; color: string }[];
  /** Quantas falas (slides com `line`), bases e vinculados. */
  counts: { lines: number; bases: number; linked: number; nvl: number };
}

const textBody = (text: string, size: number): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text, font: 'Comic Relief', size, color: '#FFFFFF' }] }],
});

/**
 * 10 cenas × (1 base com 20 objetos + 69 falas ADV irmãs + 1 página NVL de 30 falas encadeadas) =
 * 1.000 slides, todos com fala. As falas ADV herdam da base (1 salto) com poses sobrescritas em ~30 %;
 * a página NVL troca de layout e encadeia (cada fala herda da anterior: 30 saltos). Layouts e
 * personagens copiados da fixture `vn` (ADV com retratos e NVL).
 */
export function thousandLines(seed = 20261016): ThousandWorld {
  const rnd = mulberry32(seed);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const fixture = readJson<Project>(join(VN_FIXTURE, 'project.json'));
  const layouts = (fixture.layouts ?? []).filter((l) => l.id === 'fala' || l.id === 'nvl') as LayoutDef[];
  const images = [
    { id: 'f5b0000000000001', w: 64, h: 36, color: '#335577' },
    { id: 'f5b0000000000002', w: 32, h: 64, color: '#C04040' },
    { id: 'f5b0000000000003', w: 32, h: 64, color: '#4040C0' },
    { id: 'f5b0000000000004', w: 32, h: 64, color: '#40A040' },
    { id: 'f5b0000000000005', w: 16, h: 16, color: '#D2486C' },
    { id: 'f5b0000000000006', w: 16, h: 16, color: '#2F6FDB' },
    { id: 'f5b0000000000007', w: 16, h: 16, color: '#E0A020' },
  ];
  const [bg, s1, s2, s3, i1, i2, i3] = images.map((x) => x.id) as AssetId[] as [
    AssetId,
    AssetId,
    AssetId,
    AssetId,
    AssetId,
    AssetId,
    AssetId,
  ];
  // o modelo das vagas de retrato da fixture aponta para a imagem dela: aqui, o ícone sintético
  for (const l of layouts)
    for (const o of l.objects ?? [])
      if (o.kind === 'image' && o.image.asset === VN_FIXTURE_ASSET) o.image = { asset: i1 };
  const characters: Character[] = [
    { id: 'ana', name: 'Ana', color: '#D2486C', icon: i1, sprites: { feliz: s1 }, side: 'left' },
    { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: i2, side: 'right' },
    { id: 'caio', name: 'Caio', color: '#E0A020', icon: i3, sprites: { feliz: s3 }, side: 'left' },
  ];
  const advance: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
  const line = (): DialogueLine => {
    const n = 3 + Math.floor(rnd() * 10);
    const text = Array.from({ length: n }, () => pick(WORDS)).join(' ');
    const r = rnd();
    const speaker = r < 0.1 ? undefined : pick(['ana', 'beto', 'caio']);
    return {
      ...(speaker ? { speaker } : {}),
      ...(speaker && rnd() < 0.2 ? { expression: 'feliz' } : {}),
      runs: [{ text: `${text.charAt(0).toUpperCase()}${text.slice(1)}.` }],
    };
  };
  const slides: Slide[] = [];
  let n = 0;
  const counts = { lines: 0, bases: 0, linked: 0, nvl: 0 };
  const nextId = (): string => `cap.s${++n}`;
  for (let scene = 0; scene < 10; scene++) {
    const baseId = nextId();
    const objects: SceneObject[] = [
      { id: `${baseId}/1`, name: 'Fundo', kind: 'image', x: 0, y: 0, w: 960, h: 540, image: { asset: bg } },
    ];
    const sprites = [s1, s2, s3];
    for (let k = 0; k < 3; k++)
      objects.push({
        id: `${baseId}/${k + 2}`,
        name: `Sprite ${k + 1}`,
        kind: 'image',
        x: 120 + k * 260,
        y: 150,
        w: 160,
        h: 300,
        image: { asset: sprites[k] as AssetId },
      });
    for (let k = 0; k < 16; k++)
      objects.push({
        id: `${baseId}/${k + 5}`,
        name: `Cenário ${k + 1}`,
        kind: 'shape',
        x: (k % 8) * 120,
        y: k < 8 ? 10 : 470,
        w: 110,
        h: 50,
        geometry: { preset: k % 2 ? 'roundRect' : 'rect' },
        fill: { type: 'solid', color: k % 3 ? '#556677' : '#775544' },
        line: { width: 1, fill: { type: 'solid', color: '#FFFFFF' } },
        ...(k % 4 === 0 ? { text: textBody(`Placa ${scene + 1}.${k + 1}`, 14) } : {}),
      } as SceneObject);
    slides.push({
      id: baseId,
      name: `Cena ${scene + 1}`,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: '#000000' },
      objects,
      advance,
      bgm: null,
      layout: 'fala',
      line: line(),
    });
    counts.bases++;
    counts.lines++;
    const spriteIds = [2, 3, 4].map((k) => `${baseId}/${k}`);
    for (let k = 0; k < 69; k++) {
      const id = nextId();
      const overrides: NonNullable<Slide['overrides']> = {};
      if (rnd() < 0.3) overrides[pick(spriteIds)] = { x: 80 + Math.floor(rnd() * 700) };
      if (rnd() < 0.1) overrides[pick(spriteIds)] = { hidden: true };
      slides.push({
        id,
        hidden: false,
        kind: 'dialogue',
        inherits: { from: baseId },
        background: { type: 'none' },
        objects: [],
        advance,
        ...(Object.keys(overrides).length ? { overrides } : {}),
        line: line(),
      });
      counts.lines++;
      counts.linked++;
    }
    let prev = baseId;
    for (let k = 0; k < 30; k++) {
      const id = nextId();
      slides.push({
        id,
        hidden: false,
        kind: 'dialogue',
        inherits: { from: prev },
        background: { type: 'none' },
        objects: [],
        advance,
        ...(k === 0 ? { layout: 'nvl' } : {}),
        line: line(),
      });
      prev = id;
      counts.lines++;
      counts.linked++;
      counts.nvl++;
    }
  }
  const project = {
    ...fixture,
    id: 'mil',
    title: 'Mil falas (sintético)',
    start: 'cap.s1',
    chapters: [
      {
        id: 'cap',
        title: 'Capítulo',
        start: 'cap.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap/main.json', slides: slides.map((s) => s.id) }],
        kind: 'story',
        onEnd: 'endShow',
      },
    ],
    characters,
    layouts,
    assets: {},
  } as Project;
  const section: SectionFile = { format: 'novelo/1', chapter: 'cap', section: 'main', slides };
  return { project, section, images, counts };
}

/** Grava um mundo (projeto + 1 seção + imagens sintéticas) numa pasta de projeto. */
export async function writeWorld(
  dir: string,
  project: Project,
  section: SectionFile,
  images: readonly { id: AssetId; w: number; h: number; color: string }[],
): Promise<void> {
  const file = project.chapters[0]?.sections[0]?.file ?? 'chapters/main.json';
  mkdirSync(join(dir, file, '..'), { recursive: true });
  await writeImages(dir, project, images);
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  writeFileSync(join(dir, file), JSON.stringify(section));
}
