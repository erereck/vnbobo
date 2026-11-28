/**
 * Apoio dos testes de PERSONAGENS (V04 — docs/PLANO_F5.md): a fixture SINTÉTICA `vn` do formato com
 * imagens DISTINTAS por personagem (assets sintéticos: só a entrada do manifesto) e kits da FALA v0
 * sintéticos que recriam a FORMA dos kits medidos (moldura com contorno + etiqueta + caixa + retrato
 * 61 × 61 dentro; pílula colorida + ícone) — nada dos jogos (CLAUDE.md #3: nomes, textos e imagens
 * inventados).
 */
import type {
  AssetEntry,
  Character,
  Project,
  SceneObject,
  SectionFile,
  ShapeObject,
  Slide,
  TextBody,
} from '@vnbobo/format';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { vnProject } from './doc-link-support.ts';

/** ID de asset sintético (16 hex). */
export const assetId = (n: number): string => `a0f0${n.toString(16).padStart(12, '0')}`;

/** Entrada de manifesto de uma imagem sintética. */
export function imageEntry(id: string, name = `${id}.png`, w = 64, h = 64): AssetEntry {
  return {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 128,
    w,
    h,
    originalName: name,
    origin: [{ file: name }],
  };
}

/** Imagens da Ana na fixture: ícone + 3 arcos × 2 expressões + uma expressão sem arco. */
export const ANA_IMAGES = {
  icon: assetId(1),
  'ep1/feliz': assetId(2),
  'ep1/triste': assetId(3),
  'ep2/feliz': assetId(4),
  'ep2/bravo': assetId(5),
  surpresa: assetId(6),
} as const;
export const BETO_ICON = assetId(20);
export const BETO_SERIO = assetId(21);

/**
 * A fixture `vn` com imagens DISTINTAS: Ana (ícone + 5 imagens), Beto (ícone + "serio"), e os sprites do palco
 * da base `cena.s1` usando imagens deles (o 1º é a Ana feliz do ep1, o 2º o Beto padrão).
 */
export function vnWithImages(): EditorDoc {
  const { project, sections } = vnProject();
  const assets: Record<string, AssetEntry> = { ...project.assets };
  for (const id of [...Object.values(ANA_IMAGES), BETO_ICON, BETO_SERIO]) assets[id] = imageEntry(id);
  const ana: Character = {
    ...(project.characters[0] as Character),
    icon: ANA_IMAGES.icon,
    sprites: Object.fromEntries(Object.entries(ANA_IMAGES).filter(([k]) => k !== 'icon')),
  };
  const beto: Character = { ...(project.characters[1] as Character), icon: BETO_ICON, sprites: { serio: BETO_SERIO } };
  const p: Project = { ...project, assets, characters: [ana, beto] };
  const files: SectionFile[] = sections.map((f) => ({
    ...f,
    slides: f.slides.map((s) =>
      s.id === 'cena.s1'
        ? {
            ...s,
            objects: s.objects.map((o): SceneObject => {
              if (o.id === 'cena.s1/2' && o.kind === 'image')
                return { ...o, image: { asset: ANA_IMAGES['ep1/feliz'] } };
              if (o.id === 'cena.s1/3' && o.kind === 'image') return { ...o, image: { asset: BETO_ICON } };
              return o;
            }),
          }
        : s,
    ),
  }));
  return createDoc(p, files);
}

/** Imagens da Carla: 3 arcos × 4 expressões, SEM imagem padrão (sem ícone) — como sai de "Importar imagens…". */
export const CARLA_ARCS = ['ato1', 'ato2', 'ato3'] as const;
export const CARLA_EXPRESSIONS = ['bravo', 'feliz', 'surpreso', 'triste'] as const;

/**
 * `vnWithImages` + a Carla (3 × 4, sem ícone) falando em `cena.s3` SEM expressão: a vaga de retrato some do
 * palco (`characterImage` não acha imagem), e a expressão tem de continuar a um clique.
 */
export function vnWithCarla(): { doc: EditorDoc; images: Record<string, string> } {
  const d = vnWithImages();
  const images: Record<string, string> = {};
  let n = 400;
  for (const arc of CARLA_ARCS) for (const e of CARLA_EXPRESSIONS) images[`${arc}/${e}`] = assetId(n++);
  const assets: Record<string, AssetEntry> = { ...d.project.assets };
  for (const [k, id] of Object.entries(images)) assets[id] = imageEntry(id, `${k.replace('/', '_')}.png`);
  const carla: Character = { id: 'carla', name: 'Carla', color: '#3E8E41', sprites: images };
  const project: Project = { ...d.project, assets, characters: [...d.project.characters, carla] };
  const files: SectionFile[] = [];
  for (const ch of project.chapters)
    for (const s of ch.sections) {
      files.push({
        format: 'novelo/1',
        chapter: ch.id,
        section: s.id,
        slides: s.slides.map((id) => {
          const slide = d.slides[id] as Slide;
          if (id !== 'cena.s3' || !slide.line) return slide;
          const { expression: _e, ...line } = slide.line;
          void _e;
          return { ...slide, line: { ...line, speaker: 'carla' } };
        }),
      });
    }
  return { doc: createDoc(project, files), images };
}

const body = (text: string, role?: 'dialogue' | 'speaker', color = '#FFFFFF'): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  ...(role ? { role } : {}),
  paragraphs: [{ runs: [{ text, font: 'Comic Relief', size: 18, color }] }],
});

const rect = (
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject> = {},
): ShapeObject => ({
  id,
  name: id.split('/')[1] ?? id,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'roundRect' },
  fill: { type: 'none' },
  ...extra,
});

/**
 * Kit "moldura" (a forma dos kits medidos de um jogo com retrato): moldura escura com CONTORNO colorido,
 * retrato 61 × 61 (forma com preenchimento de imagem) saindo um pouco por cima da moldura, etiqueta do nome
 * sem preenchimento (texto branco), caixa de texto da fala e um sprite GRANDE do personagem no palco.
 */
export function frameKitSlide(
  id: string,
  who: string,
  said: string,
  portrait: string,
  sprite: string,
  outline: string,
): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#202020' },
    objects: [
      { id: `${id}/4`, name: 'Sprite', kind: 'image', x: 290, y: 115, w: 380, h: 425, image: { asset: sprite } },
      rect(`${id}/3`, 241, 405, 478, 121, {
        fill: { type: 'solid', color: '#000000CC' },
        line: { width: 2, fill: { type: 'solid', color: outline } },
      }),
      rect(`${id}/5`, 262, 375, 61, 61, {
        fill: { type: 'image', image: { asset: portrait }, mode: 'stretch' },
        line: { width: 2, fill: { type: 'solid', color: outline } },
      }),
      rect(`${id}/6`, 328, 411, 304, 27, { geometry: { preset: 'rect' }, text: body(who, 'speaker') }),
      rect(`${id}/7`, 255, 444, 453, 29, { geometry: { preset: 'rect' }, text: body(said, 'dialogue') }),
    ],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  };
}

/** Kit "pílula" (a forma do kit medido de outro jogo): caixa com contorno da cor, aba do nome PINTADA, ícone e ▶. */
export function pillKitSlide(id: string, who: string, said: string, icon: string, color: string): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#406080' },
    objects: [
      rect(`${id}/19`, 221, 50, 518, 112, {
        fill: { type: 'solid', color: '#00000080' },
        line: { width: 3, fill: { type: 'solid', color } },
        text: body(said, 'dialogue'),
      }),
      rect(`${id}/20`, 269, 32, 150, 34, { fill: { type: 'solid', color }, text: body(who, 'speaker') }),
      rect(`${id}/22`, 737, 89, 56, 32, {
        geometry: { preset: 'triangle' },
        fill: { type: 'solid', color },
        tags: ['advance-button'],
      }),
      { id: `${id}/23`, name: 'Ícone', kind: 'image', x: 228, y: 17, w: 78, h: 63, image: { asset: icon } },
      { id: `${id}/9`, name: 'Cenário', kind: 'image', x: 149, y: 156, w: 135, h: 177, image: { asset: assetId(99) } },
    ],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  };
}

/** Projeto da Fala v0 (sem F5) com os slides dados e as imagens que eles usam. */
export function v0Doc(slides: Slide[], characters: Character[] = []): EditorDoc {
  const { project } = vnProject();
  const used = new Set<string>();
  const visit = (os: readonly SceneObject[]): void => {
    for (const o of os) {
      if (o.kind === 'image') used.add(o.image.asset);
      if (o.kind === 'shape' && o.fill.type === 'image') used.add(o.fill.image.asset);
      if (o.kind === 'group') visit(o.children);
    }
  };
  for (const s of slides) visit(s.objects);
  for (const c of characters) if (c.icon) used.add(c.icon);
  const assets: Record<string, AssetEntry> = {};
  for (const id of used) assets[id] = imageEntry(id);
  const { layouts: _l, ...rest } = project;
  void _l;
  const p: Project = {
    ...rest,
    id: 'v0-sintetico',
    assets,
    characters,
    start: slides[0]?.id ?? 'k.s1',
    chapters: [
      {
        id: 'k',
        title: 'K',
        kind: 'story',
        onEnd: 'endShow',
        start: slides[0]?.id ?? 'k.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/k/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  return createDoc(p, [{ format: 'novelo/1', chapter: 'k', section: 'main', slides }]);
}
