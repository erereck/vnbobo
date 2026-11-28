/**
 * F8.04 — o TÍTULO DESENHADO sintético dos testes do player (`title-f8.test.ts` no happy-dom e
 * `e2e-f8-title.test.ts` no Edge): a fixture `minimal` do formato + um capítulo `launcher` (`menu`) com um slide de
 * título (`Project.titleSlide`) que tem Continuar (`load latest`, `enabledWhen: "hasSave()"`), Novo jogo, Carregar,
 * Histórico e Sair, todos nas escolhas do teclado. Nada de conteúdo de jogo: rótulos genéricos, cores sólidas, a
 * fonte livre Arimo (`@vnbobo/fonts`).
 */
import type { Action, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';

export const TITLE = 'menu.s1';
export const TITLE_BUTTONS = {
  cont: 'menu.s1/1',
  newGame: 'menu.s1/2',
  load: 'menu.s1/3',
  backlog: 'menu.s1/4',
  quit: 'menu.s1/5',
} as const;

function button(id: string, label: string, y: number, click: Action[], extra: Partial<SceneObject> = {}): SceneObject {
  return {
    id,
    name: label,
    kind: 'shape',
    x: 330,
    y,
    w: 300,
    h: 72,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#2E4A7A' },
    text: {
      insets: { l: 7, t: 3, r: 7, b: 3 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text: label, font: 'Arimo', size: 22, bold: true, color: '#FFFFFF' }] }],
    },
    on: { click },
    ui: true,
    ...extra,
  } as SceneObject;
}

/** O slide do título desenhado. */
export function titleSlide(): Slide {
  const b = TITLE_BUTTONS;
  return {
    id: TITLE,
    name: 'Título',
    hidden: false,
    background: { type: 'solid', color: '#141A26' },
    objects: [
      button(b.cont, 'Continuar', 30, [{ do: 'load', slot: 'latest' }], { enabledWhen: 'hasSave()' }),
      button(b.newGame, 'Novo jogo', 130, [{ do: 'newGame' }]),
      button(b.load, 'Carregar', 230, [{ do: 'menu', menu: 'load' }]),
      button(b.backlog, 'Histórico', 330, [{ do: 'menu', menu: 'backlog' }]),
      button(b.quit, 'Sair', 430, [{ do: 'menu', menu: 'quit' }]),
    ],
    choices: { items: [b.cont, b.newGame, b.load, b.backlog, b.quit] },
    advance: { onClick: false },
  } as Slide;
}

/** A seção do capítulo `menu`. */
export function titleSection(): SectionFile {
  return { format: 'novelo/1', chapter: 'menu', section: 'm', slides: [titleSlide()] } as SectionFile;
}

/** O projeto com o título desenhado (sobre uma cópia da fixture `minimal`; muta e devolve). */
export function withDesignedTitle(project: Project): Project {
  project.chapters = [
    {
      id: 'menu',
      title: 'Menu',
      start: TITLE,
      kind: 'launcher',
      sections: [{ id: 'm', title: 'Menu', file: 'chapters/menu/m.json', slides: [TITLE] }],
    },
    ...project.chapters,
  ];
  project.titleSlide = TITLE;
  project.player = { ...project.player, saveSlots: 3 };
  return project;
}
