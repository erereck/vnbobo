/**
 * Depois da F8 (PE40) — o projeto SINTÉTICO dos testes do player (`pe40-place.test.ts` no happy-dom e
 * `e2e-pe40-pe41.test.ts` no Edge): o título desenhado de `f8-title-fixture.ts` e, no MESMO capítulo `launcher`
 * (`menu`), uma TELA DE MENU (`menu.s2`, "Opções") com um botão "Voltar" (`goto` do título) e um botão "Gravar" (a
 * ação `save` com slot — o runtime recusa com `saveRefused` `reason: 'place'`). Nada de conteúdo de jogo: rótulos
 * genéricos, cores sólidas, a fonte livre Arimo.
 */
import type { Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { TITLE, titleSection, withDesignedTitle } from './f8-title-fixture.ts';

/** A tela de menu (capítulo `launcher` num projeto com `titleSlide`: não grava — PE40). */
export const MENU_SCREEN = 'menu.s2';
export const MENU_BUTTONS = { back: 'menu.s2/1', save: 'menu.s2/2' } as const;

function label(id: string, text: string, y: number, click: SceneObject['on']): SceneObject {
  return {
    id,
    name: text,
    kind: 'shape',
    x: 330,
    y,
    w: 300,
    h: 72,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#3A5A2E' },
    text: {
      insets: { l: 7, t: 3, r: 7, b: 3 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text, font: 'Arimo', size: 22, bold: true, color: '#FFFFFF' }] }],
    },
    on: click,
    ui: true,
  } as SceneObject;
}

/** O slide da tela de menu. */
export function menuScreenSlide(): Slide {
  return {
    id: MENU_SCREEN,
    name: 'Opções',
    hidden: false,
    background: { type: 'solid', color: '#1E2A1A' },
    objects: [
      label(MENU_BUTTONS.back, 'Voltar', 130, { click: [{ do: 'goto', slide: TITLE }] }),
      label(MENU_BUTTONS.save, 'Gravar', 230, { click: [{ do: 'save', slot: '2' }] }),
    ],
    choices: { items: [MENU_BUTTONS.back, MENU_BUTTONS.save] },
    advance: { onClick: false },
  } as Slide;
}

/** A seção do capítulo `menu` com o título e a tela de menu. */
export function menuSection(): SectionFile {
  const s = titleSection();
  s.slides.push(menuScreenSlide());
  return s;
}

/**
 * O projeto com título desenhado E a tela de menu (sobre uma cópia da fixture `minimal`; muta e devolve).
 * `designed: false` = SEM `titleSlide` (o título nativo) e o `launcher` com `saveable: false` escrito.
 */
export function withMenuScreen(project: Project, opts: { designed?: boolean } = {}): Project {
  withDesignedTitle(project);
  const menu = project.chapters[0];
  if (!menu) throw new Error('sem capítulo menu');
  const sec = menu.sections[0];
  if (sec) sec.slides = [TITLE, MENU_SCREEN];
  if (opts.designed === false) {
    delete project.titleSlide;
    (menu as { saveable?: boolean }).saveable = false;
  }
  return project;
}
