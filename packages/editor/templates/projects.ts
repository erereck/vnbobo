/**
 * Os PROJETOS dos modelos do "Novo projeto" (docs/EDITOR.md §12.0 item 4; PLANO_F4 E02; PLANO_F5 V05): conteúdo
 * SINTÉTICO, licença MIT (nada dos jogos importados). PURO — `templates/generate.ts` grava; os testes conferem.
 *
 * - `emBranco`: 1 capítulo, 1 seção, 1 slide de fala vazio (fundo branco, "Ao tocar em qualquer lugar").
 * - `novelaVisual`: a Fala v0 da F4 — abertura, duas falas com caixa/etiqueta/▶ e typewriter na timeline, um
 *   hub de escolha e o fim; 2 personagens (Ana e Beto, com cor).
 * - `novelaVisualVn` (V05, marco 2): o MESMO jogo na camada de visual novel — o layout ADV "Caixa padrão"
 *   (`templates/layouts.ts`) com a caixa, o nome e o ▶ na cor de quem fala, e as falas como slides
 *   VINCULADOS (`line`): a 2ª fala herda da 1ª (a base). Vai para o Novo projeto quando a P01 entrar no
 *   portão global (`LINKED_BY_DEFAULT` da V02 — ver `generate.ts`).
 */
import {
  DEFAULT_PLAYER_SETTINGS,
  emptyProject,
  type Effect,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
  type TextBody,
} from '@vnbobo/format';
import { BASIC_LAYOUT_MODEL } from './layouts.ts';

const FONT = 'Comic Sans MS';
const UI_FONT = 'Calibri';
const SUBSTITUTIONS = {
  'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true },
  Calibri: { family: 'Carlito', metricCompatible: true },
} as const;

const ANA = { id: 'ana', name: 'Ana', color: '#D2486C' };
const BETO = { id: 'beto', name: 'Beto', color: '#2F78BE' };

function text(
  t: string,
  o: Partial<{ size: number; color: string; bold: boolean; font: string; align: 'l' | 'ctr' | 'r' }> = {},
): TextBody['paragraphs'] {
  return t.split('\n\n').map((p) => ({
    ...(o.align && o.align !== 'l' ? { align: o.align } : {}),
    runs: [
      {
        text: p,
        font: o.font ?? FONT,
        size: o.size ?? 24,
        color: o.color ?? '#222222',
        ...(o.bold ? { bold: true } : {}),
      },
    ],
  }));
}

function body(paragraphs: TextBody['paragraphs'], extra: Partial<TextBody> = {}): TextBody {
  return { insets: { l: 14, t: 10, r: 14, b: 10 }, anchor: 't', wrap: true, autofit: 'none', paragraphs, ...extra };
}

/** Typewriter "Aparecer por letra" (o efeito que os jogos usam nas falas), começando sozinho. */
function typewriter(target: string): Effect {
  return {
    target: { object: target },
    class: 'entr',
    presetId: 1,
    presetSubtype: 0,
    start: 'with',
    delay: 0,
    iterate: { type: 'letter', interval: { ms: 35 } },
    behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
  };
}

/** Os objetos de uma FALA (caixa + etiqueta + ▶) de `who`. */
function speech(slide: string, who: typeof ANA, line: string): SceneObject[] {
  return [
    {
      id: `${slide}/2`,
      name: 'Caixa de fala',
      kind: 'shape',
      x: 40,
      y: 360,
      w: 880,
      h: 150,
      geometry: { preset: 'roundRect', adjust: { adj: 10000 } },
      fill: { type: 'solid', color: '#FFFFFFEB' },
      line: { width: 3, fill: { type: 'solid', color: who.color } },
      text: body(text(line, { size: 24 }), {
        role: 'dialogue',
        autofit: 'normal',
        insets: { l: 22, t: 26, r: 50, b: 14 },
      }),
    },
    {
      id: `${slide}/3`,
      name: 'Nome',
      kind: 'shape',
      x: 64,
      y: 336,
      w: 190,
      h: 44,
      geometry: { preset: 'roundRect', adjust: { adj: 30000 } },
      fill: { type: 'solid', color: who.color },
      text: body(text(who.name, { size: 22, bold: true, color: '#FFFFFF', align: 'ctr' }), {
        role: 'speaker',
        anchor: 'ctr',
        insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      }),
    },
    {
      id: `${slide}/4`,
      name: 'Avançar',
      kind: 'shape',
      x: 878,
      y: 466,
      w: 26,
      h: 30,
      rot: 90,
      geometry: { preset: 'triangle' },
      fill: { type: 'solid', color: who.color },
      on: { click: [{ do: 'next' }] },
      ui: true,
      tags: ['advance-button'],
    },
  ];
}

function sceneBackground(color: string): Slide['background'] {
  return {
    type: 'gradient',
    kind: 'linear',
    angle: 90,
    stops: [
      { pos: 0, color },
      { pos: 1, color: '#FFFFFF' },
    ],
  };
}

function dialogueSlide(id: string, name: string, who: typeof ANA, line: string, bg: string): Slide {
  return {
    id,
    name,
    hidden: false,
    kind: 'dialogue',
    background: sceneBackground(bg),
    objects: speech(id, who, line),
    timeline: { main: [{ trigger: 'auto', effects: [typewriter(`${id}/2`)] }] },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  };
}

function choiceButton(id: string, name: string, y: number, label: string, goto: string): SceneObject {
  return {
    id,
    name,
    kind: 'shape',
    x: 300,
    y,
    w: 360,
    h: 64,
    geometry: { preset: 'roundRect', adjust: { adj: 30000 } },
    fill: { type: 'solid', color: '#4472C4' },
    line: { width: 2, fill: { type: 'solid', color: '#FFFFFF' } },
    text: body(text(label, { size: 24, bold: true, color: '#FFFFFF', align: 'ctr', font: UI_FONT }), { anchor: 'ctr' }),
    on: { click: [{ do: 'goto', slide: goto }] },
    ui: true,
  };
}

export function novelaVisual(): { project: Project; sections: SectionFile[] } {
  const p = emptyProject('novela', 'Minha novela', 'cap1', 'cap1.s1');
  p.version = '0.1.0';
  p.description = 'Uma novela visual feita no VNbobo.';
  p.cover = { slide: 'cap1.s1' };
  p.fonts = { substitutions: { ...SUBSTITUTIONS } };
  p.player = { ...DEFAULT_PLAYER_SETTINGS };
  p.characters = [ANA, BETO];
  const abertura: Slide = {
    id: 'cap1.s1',
    name: 'Abertura',
    hidden: false,
    kind: 'cutscene',
    background: {
      type: 'gradient',
      kind: 'linear',
      angle: 90,
      stops: [
        { pos: 0, color: '#2B2D5C' },
        { pos: 1, color: '#7A4F9A' },
      ],
    },
    objects: [
      {
        id: 'cap1.s1/2',
        name: 'Título',
        kind: 'shape',
        x: 80,
        y: 150,
        w: 800,
        h: 120,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: body(text('Minha novela', { size: 60, bold: true, color: '#FFFFFF', align: 'ctr' }), { anchor: 'ctr' }),
      },
      {
        id: 'cap1.s1/3',
        name: 'Toque para começar',
        kind: 'shape',
        x: 230,
        y: 380,
        w: 500,
        h: 50,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: body(text('Toque para começar', { size: 24, color: '#FFFFFFCC', align: 'ctr', font: UI_FONT }), {
          anchor: 'ctr',
        }),
      },
    ],
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            {
              target: { object: 'cap1.s1/3' },
              class: 'entr',
              presetId: 10,
              presetSubtype: 0,
              start: 'after',
              delay: 600,
              behaviors: [
                { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
                { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 800 },
              ],
            },
          ],
        },
      ],
    },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    transition: { type: 'fade', ms: 700 },
  } as Slide;
  const fala1 = dialogueSlide(
    'cap1.s2',
    'Primeira fala',
    ANA,
    'Oi! Esta é a primeira fala. Escreva a sua aqui — use a aba Fala, embaixo, e Enter para a próxima.',
    '#F3D9B1',
  );
  const fala2 = dialogueSlide(
    'cap1.s3',
    'Segunda fala',
    BETO,
    'E eu sou o Beto. Para trocar quem fala, use Jogo › Falante (Ctrl+1, Ctrl+2…).',
    '#F3D9B1',
  );
  const escolha: Slide = {
    id: 'cap1.s4',
    name: 'Escolha',
    hidden: false,
    kind: 'exploration',
    background: sceneBackground('#BFD9EA'),
    objects: [
      {
        id: 'cap1.s4/2',
        name: 'Pergunta',
        kind: 'shape',
        x: 120,
        y: 70,
        w: 720,
        h: 90,
        geometry: { preset: 'roundRect', adjust: { adj: 20000 } },
        fill: { type: 'solid', color: '#FFFFFFE6' },
        text: body(text('E agora, para onde vamos?', { size: 30, bold: true, align: 'ctr' }), {
          anchor: 'ctr',
          role: 'ui',
        }),
      },
      choiceButton('cap1.s4/3', 'Ir ao parque', 220, 'Ir ao parque', 'cap1.s5'),
      choiceButton('cap1.s4/4', 'Ouvir de novo', 310, 'Ouvir de novo', 'cap1.s2'),
    ],
    advance: { onClick: false },
  };
  const fim: Slide = {
    id: 'cap1.s5',
    name: 'Fim',
    hidden: false,
    kind: 'cutscene',
    background: { type: 'solid', color: '#1E1E1E' },
    objects: [
      {
        id: 'cap1.s5/2',
        name: 'Fim',
        kind: 'shape',
        x: 180,
        y: 200,
        w: 600,
        h: 140,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: body(text('Fim do capítulo 1', { size: 48, bold: true, color: '#FFFFFF', align: 'ctr' }), {
          anchor: 'ctr',
        }),
      },
    ],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    transition: { type: 'fade', ms: 700 },
  } as Slide;
  const sections: SectionFile[] = [
    { format: 'novelo/1', chapter: 'cap1', section: 'abertura', slides: [abertura] },
    { format: 'novelo/1', chapter: 'cap1', section: 'cenas', slides: [fala1, fala2, escolha, fim] },
  ];
  p.chapters = [
    {
      id: 'cap1',
      title: 'Capítulo 1',
      start: 'cap1.s1',
      kind: 'story',
      onEnd: 'endShow',
      sections: sections.map((s) => ({
        id: s.section,
        title: s.section === 'abertura' ? 'Abertura' : 'Cenas',
        file: `chapters/cap1/${s.section}.json`,
        slides: s.slides.map((x) => x.id),
      })),
    },
  ];
  return { project: p, sections };
}

export function emBranco(): { project: Project; sections: SectionFile[] } {
  const p = emptyProject('projeto', 'Novo projeto', 'cap1', 'cap1.s1');
  p.fonts = { substitutions: { ...SUBSTITUTIONS } };
  p.chapters[0]!.title = 'Capítulo 1';
  const slide: Slide = {
    id: 'cap1.s1',
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
  };
  const section: SectionFile = { format: 'novelo/1', chapter: 'cap1', section: 'principal', slides: [slide] };
  p.chapters[0]!.sections = [
    { id: 'principal', title: 'Principal', file: 'chapters/cap1/principal.json', slides: ['cap1.s1'] },
  ];
  return { project: p, sections: [section] };
}

/** Fala do modelo VN: só o texto (o layout desenha a caixa, o nome e o ▶). */
function vnLine(id: string, name: string, who: typeof ANA, line: string, bg: string, base?: string): Slide {
  const slide: Slide = {
    id,
    name,
    hidden: false,
    kind: 'dialogue',
    background: base ? { type: 'none' } : sceneBackground(bg),
    objects: [],
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    line: { speaker: who.id, runs: [{ text: line }] },
  };
  if (base) slide.inherits = { from: base };
  else slide.layout = 'fala';
  return slide;
}

/**
 * O "Novela visual" na camada de VN (marco 2 da V05): a abertura, a escolha e o fim são os mesmos; as duas
 * falas viram uma BASE com o layout "Caixa padrão" e uma fala VINCULADA a ela (irmã, 1 salto) — o que a
 * Nova Fala da V02 faz a cada Enter. O texto letra a letra vem do layout (35 ms por letra, como antes).
 */
export function novelaVisualVn(): { project: Project; sections: SectionFile[] } {
  const v0 = novelaVisual();
  const p = v0.project;
  p.layouts = [BASIC_LAYOUT_MODEL.build('fala')];
  p.fonts = {
    substitutions: { ...p.fonts.substitutions, 'Comic Relief': { family: 'Comic Relief', metricCompatible: true } },
  };
  const fala1 = vnLine(
    'cap1.s2',
    'Primeira fala',
    ANA,
    'Oi! Esta é a primeira fala. Escreva a sua aqui — use a aba Fala, embaixo, e Enter para a próxima.',
    '#F3D9B1',
  );
  const fala2 = vnLine(
    'cap1.s3',
    'Segunda fala',
    BETO,
    'E eu sou o Beto. Para trocar quem fala, use Jogo › Falante (Ctrl+1, Ctrl+2…).',
    '#F3D9B1',
    'cap1.s2',
  );
  const sections = v0.sections.map((s) => ({
    ...s,
    slides: s.slides.map((x) => (x.id === 'cap1.s2' ? fala1 : x.id === 'cap1.s3' ? fala2 : x)),
  }));
  return { project: p, sections };
}
