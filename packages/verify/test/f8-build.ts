/**
 * F8.16 — projetos SINTÉTICOS que disparam cada aviso novo do Verificar (e as variantes que NÃO devem disparar).
 * Personagens e cenas inventados (ANA, menu do coreto, parque); nada de jogo. Usado por `f8-codes.test.ts` e pela
 * cobertura do catálogo em `verify.test.ts` ("cada código do catálogo é produzido").
 */
import type { Action, Effect, ImageObject, Project, Slide, SlideId } from '@vnbobo/format';
import { ASSET, build, button, go, shape, slide, type Built, type ChapterSpec } from './build.ts';
import { ASSET2, buildVn, image, line, linked, talk } from './f5-build.ts';

const TAP = (tapActions: Action[] = [{ do: 'next' }]): Slide['advance'] => ({
  onClick: false,
  tapAnywhere: true,
  tapActions,
});

/** Slide de menu com `choices` (um item por destino). */
export function menu(id: SlideId, targets: readonly SlideId[]): Slide {
  const items = targets.map((t, i) => button(`${id}/${i + 1}`, [go(t)], { y: 100 + 120 * i, w: 300, h: 100 }));
  return slide(id, { objects: items, choices: { items: items.map((o) => o.id) }, advance: { onClick: false } });
}

/**
 * O laço do PE10 como o compilador do roteiro gerava antes da correção: o menu só no ÚLTIMO ramo de um `@se/@senao`;
 * a caixa do outro ramo segue para o destino da 1ª opção, que volta ao começo e, já visitado, cai no mesmo ramo.
 * `fixed` = o ramo leva ao menu (a correção da 03a-fix): sem laço.
 */
export function pe10Loop(fixed = false): Built {
  const a = (n: number): SlideId => `l.s${n}`;
  return build([
    {
      id: 'l',
      slides: [
        slide(a(1), {
          advance: TAP([{ do: 'if', cond: `visited("${a(4)}")`, then: [{ do: 'next' }], else: [go(a(3))] }]),
        }),
        slide(a(2), { advance: TAP([go(fixed ? a(3) : a(4))]) }),
        menu(a(3), [a(4), a(5)]),
        slide(a(4), { advance: TAP([{ do: 'if', cond: `visited("${a(4)}")`, then: [go(a(2))], else: [go(a(3))] }]) }),
        slide(a(5), { advance: TAP() }),
      ],
    },
  ]);
}

/** Dois slides que só levam um ao outro, sem condição. */
export function plainLoop(): Built {
  return build([
    { id: 'p', slides: [slide('p.s1', { advance: TAP([go('p.s2')]) }), slide('p.s2', { advance: TAP([go('p.s1')]) })] },
  ]);
}

/** Laço com saída por contador (`n < 3`): a saída depende de variável — não é laço sem saída. */
export function counterLoop(): Built {
  return build([
    {
      id: 'c',
      slides: [
        slide('c.s1', { advance: TAP([{ do: 'setVar', name: 'n', op: 'add', value: '1' }, go('c.s2')]) }),
        slide('c.s2', { advance: TAP([{ do: 'if', cond: 'n < 3', then: [go('c.s1')], else: [go('c.s3')] }]) }),
        slide('c.s3', { advance: TAP() }),
      ],
    },
  ]);
}

/** Imagem 4×4 numa caixa `w`×`h` (o arquivo é quadrado). */
export function distorted(w: number, h: number, extra: Partial<Project> = {}): Built {
  return build([{ id: 'd', slides: [slide('d.s1', { objects: [image('d.s1/2', { w, h })] })] }], extra);
}

/** Slide de fala com o layout `fala` (caixa em y 380..520) e um objeto do palco em `y`..`y + h`. */
export function underDialogue(y: number, h: number): Built {
  return buildVn([
    {
      id: 'v',
      slides: [
        talk('v.s1', {
          layout: 'fala',
          line: line('ana', 'Olha o coreto.'),
          objects: [shape('v.s1/2', { x: 300, y, w: 200, h })],
        }),
      ],
    },
  ]);
}

/** Menu → ramo A (v.s2) e ramo B (v.s3); `v.s3` herda o palco de `parent`. */
export function inheritsFrom(parent: SlideId): Built {
  return buildVn([
    {
      id: 'v',
      slides: [
        menu('v.s1', ['v.s2', 'v.s3']),
        talk('v.s2', { line: line('ana', 'Ramo A.'), advance: TAP([go('v.s4')]) }),
        linked('v.s3', parent, { line: line('ana', 'Ramo B.') }),
        talk('v.s4', { line: line('ana', 'Fim.') }),
      ],
    },
  ]);
}

/**
 * Passagem: `a.s1` testa `expr` (num objeto com `visibleWhen`); o capítulo `b` tem a variável de seção `tentativas`.
 */
export function passage(expr: string): Built {
  return build(
    [
      { id: 'a', slides: [slide('a.s1', { objects: [shape('a.s1/2', { visibleWhen: expr })] }), slide('a.s2')] },
      { id: 'b', slides: [slide('b.s1', { objects: [shape('b.s1/2', { visibleWhen: 'tentativas > 0' })] })] },
    ],
    {
      variables: [
        { name: 'n', type: 'number', initial: 0, scope: 'series' },
        { name: 'tentativas', type: 'number', initial: 0, scope: 'section', chapter: 'b', section: 'main' },
      ],
    },
  );
}

/** Menu com dois destinos que voltam a um eco; o eco testa `conds` (um objeto por condição). */
export function echo(conds: readonly string[]): Built {
  return build([
    {
      id: 'm',
      slides: [
        menu('m.s1', ['m.s2', 'm.s3']),
        slide('m.s2', { advance: TAP([go('m.s4')]) }),
        slide('m.s3', { advance: TAP([go('m.s4')]) }),
        slide('m.s4', { objects: conds.map((c, i) => shape(`m.s4/${i + 2}`, { visibleWhen: c })) }),
      ],
    },
  ]);
}

const effect = (object: string, intensity?: Effect['intensity']): Effect => ({
  target: { object },
  class: 'emph',
  start: 'with',
  delay: 0,
  behaviors: [],
  ...(intensity ? { intensity } : {}),
});

const fullscreen = (id: string, extra: Partial<ImageObject> = {}): ImageObject =>
  image(id, { x: -10, y: -10, w: 980, h: 560, image: { asset: ASSET }, ...extra });

/** Seção com um tremor e um flash (o flash com tela cheia aberta) — ou sem marca nenhuma. */
export function intensity(marked: boolean): Built {
  return build([
    {
      id: 'i',
      slides: [
        slide('i.s1', {
          objects: [shape('i.s1/2')],
          timeline: { main: [{ trigger: 'auto', effects: [effect('i.s1/2', marked ? 'shake' : undefined)] }] },
        }),
        slide('i.s2', {
          objects: [fullscreen('i.s2/2'), shape('i.s2/3')],
          timeline: { main: [{ trigger: 'auto', effects: [effect('i.s2/3', marked ? 'flash' : undefined)] }] },
        }),
      ],
    },
  ]);
}

/** Menu → ramo com tela cheia (`b.s2`) ou outro (`b.s3`); os dois juntam em `b.s4`. `onJoin` põe a tela na junção. */
export function branchFullscreen(onJoin: boolean): Built {
  const ch: ChapterSpec = {
    id: 'b',
    slides: [
      menu('b.s1', ['b.s2', 'b.s3']),
      slide('b.s2', { objects: onJoin ? [] : [fullscreen('b.s2/2')], advance: TAP([go('b.s4')]) }),
      slide('b.s3', { advance: TAP([go('b.s4')]) }),
      slide('b.s4', { objects: onJoin ? [fullscreen('b.s4/2')] : [], advance: TAP() }),
    ],
  };
  return build([ch]);
}

/** Duas imagens sensíveis (uma com alternativa); `option` declara "Reduzir conteúdo sensível". */
export function sensitive(option: boolean): Built {
  const b = buildVn([
    {
      id: 's',
      slides: [
        slide('s.s1', {
          objects: [
            image('s.s1/2', { w: 200, h: 200, sensitive: { alt: ASSET2 } }),
            image('s.s1/3', { w: 200, h: 200, sensitive: {} }),
          ],
        }),
      ],
    },
  ]);
  if (option)
    b.project.player.options = [
      { id: 'reduzir', label: 'Reduzir conteúdo sensível', default: false, role: 'sensitive' },
    ];
  return b;
}

/** Dois capítulos de história; `linkedEnd` = o fim do 1º segue para o 2º (`goto`). */
export function chapters(linkedEnd: boolean): Built {
  return build([
    {
      id: 'c1',
      slides: [
        slide('c1.s1', { advance: TAP() }),
        slide('c1.s2', { advance: TAP(linkedEnd ? [go('c2.s1')] : undefined) }),
      ],
    },
    { id: 'c2', slides: [slide('c2.s1', { advance: TAP() })] },
  ]);
}

/** Um projeto por código novo, cada um disparando o seu (a cobertura do catálogo em `verify.test.ts`). */
export function f8Positives(): Built[] {
  return [
    pe10Loop(),
    distorted(200, 100),
    underDialogue(400, 100),
    inheritsFrom('v.s2'),
    passage('here("b.s1")'),
    echo(['visited("m.s2")', 'visited("m.s3")']),
    intensity(true),
    branchFullscreen(false),
    sensitive(false),
    chapters(false),
  ];
}
