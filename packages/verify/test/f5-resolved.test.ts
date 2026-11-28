/**
 * P03 — o verificador sobre o slide RESOLVIDO (FORMATO §5.3.7): o modelo guarda o resolvido e o cru;
 * fluxo, toque, transbordo e expressões olham o palco resolvido (herdados + layout); assets e
 * privacidade, o que está gravado; o achado de um objeto herdado/de layout sai UMA vez, no slide que
 * o define (`alsoIn` com os outros). Projetos SINTÉTICOS (`f5-build.ts`) e a fixture `vn` do formato.
 */
import { readFileSync } from 'node:fs';
import {
  assertValidProject,
  assertValidSectionFile,
  checkProjectIntegrity,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { buildFlowGraph, verifyProject, type VerifyIssue } from '../src/index.ts';
import { buildModel } from '../src/model.ts';
import { ASSET, button, build, go, shape, slide } from './build.ts';
import {
  advLayout,
  ANA,
  buildVn,
  image,
  line,
  linked,
  smallButtonWithBlocker,
  talk,
  textBody,
  vnKitchenSink,
} from './f5-build.ts';

const fixture = new URL('../../format/fixtures/vn/', import.meta.url);

function loadVnFixture(): { project: Project; sections: SectionFile[] } {
  const project = assertValidProject(JSON.parse(readFileSync(new URL('project.json', fixture), 'utf8')));
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) =>
      // o verificador RESOLVE: aceita os campos da F5 (a guarda — FORMATO §5.3.7)
      assertValidSectionFile(JSON.parse(readFileSync(new URL(s.file, fixture), 'utf8')), { f5: 'accept' }),
    ),
  );
  return { project, sections };
}

const at = (issues: readonly VerifyIssue[], code: string): VerifyIssue[] => issues.filter((i) => i.code === code);

/** Base `a.s1` com palco próprio + `n` falas irmãs vinculadas (`a.s2…`). */
function family(baseObjects: Slide['objects'], n: number, baseExtra: Partial<Slide> = {}): Slide[] {
  return [
    talk('a.s1', { objects: baseObjects, layout: 'fala', line: line('ana', 'Começo.'), ...baseExtra }),
    ...Array.from({ length: n }, (_, i) => linked(`a.s${i + 2}`, 'a.s1', { line: line('ana', `Fala ${i + 2}.`) })),
    slide(`a.s${n + 2}`, { objects: [button(`a.s${n + 2}/2`, [{ do: 'endShow' }])] }),
  ];
}

describe('modelo: resolvido × cru', () => {
  it('guarda o slide RESOLVIDO (herdados + layout) e o cru, com UM resolvedor', () => {
    const b = buildVn([{ id: 'a', slides: family([image('a.s1/2')], 3) }]);
    const m = buildModel(b.project, b.sections);
    const raw = m.raw.get('a.s3') as Slide;
    const resolved = m.slides.get('a.s3') as Slide;
    expect(raw.objects).toEqual([]);
    expect(resolved.objects.map((o) => o.id)).toEqual(['a.s1/2', ...(advLayout().objects ?? []).map((o) => o.id)]);
    expect(resolved.inherits).toBeUndefined();
    expect(m.resolutions.get('a.s3')?.chain).toEqual(['a.s3', 'a.s1']);
    expect(m.shared.has('a.s1/2')).toBe(true);
    expect(m.shared.get('layout:fala/2')).toBe('fala');
    // as definições: o objeto herdado é do slide que o define; o do layout é do layout
    expect(m.objects.get('a.s1/2')?.slide).toBe('a.s1');
    expect(m.objects.get('layout:fala/2')?.layout?.id).toBe('fala');
  });

  it('sem nada da F5: os slides são as MESMAS referências do cru (nada é copiado nem resolvido)', () => {
    const b = build([
      { id: 'a', slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }), slide('a.s2')] },
    ]);
    const m = buildModel(b.project, b.sections);
    expect(m.slides).toBe(m.raw);
    for (const s of b.sections[0]?.slides ?? []) expect(m.slides.get(s.id)).toBe(s);
    expect(m.resolutions.size).toBe(0);
    expect(m.shared.size).toBe(0);
    expect(m.resolver.size).toBe(0);
  });

  it('cadeia que não resolve (base inexistente) fica com o que é dela; a integridade acusa, o verificador não repete', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
          linked('a.s2', 'a.s99', { objects: [button('a.s2/2', [{ do: 'endShow' }])] }),
        ],
      },
    ]);
    const m = buildModel(b.project, b.sections);
    expect([...m.unresolved]).toEqual(['a.s2']);
    expect(m.slides.get('a.s2')?.objects.map((o) => o.id)).toEqual(['a.s2/2']);
    expect(m.slides.get('a.s2')?.inherits).toBeUndefined();
    expect(
      checkProjectIntegrity(b.project, b.sections).some((i) => /slide-base inexistente: a\.s99/.test(i.message)),
    ).toBe(true);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'flow.deadLink')).toEqual([]); // o `inherits.from` é da integridade
    expect(r.summary.deadEnds).toEqual([]);
  });

  it('não muta o projeto vinculado e é determinístico (mesma entrada → mesmo relatório)', () => {
    const b = vnKitchenSink();
    const before = JSON.stringify(b);
    const r1 = JSON.stringify(verifyProject(b.project, b.sections, { now: () => new Date(0) }));
    const r2 = JSON.stringify(verifyProject(b.project, b.sections, { now: () => new Date(0) }));
    expect(JSON.stringify(b)).toBe(before);
    expect(r1).toBe(r2);
  });

  it('buildFlowGraph devolve os slides resolvidos', () => {
    const b = buildVn([{ id: 'a', slides: family([image('a.s1/2')], 1) }]);
    const g = buildFlowGraph(b.project, b.sections);
    expect(g.slides.get('a.s2')?.objects.some((o) => o.id === 'a.s1/2')).toBe(true);
  });
});

describe('fluxo sobre o resolvido', () => {
  it('ação de objeto HERDADO existe em cada slide da cadeia (arestas de todos); do layout, em todo slide que o usa', () => {
    const b = buildVn([{ id: 'a', slides: family([button('a.s1/2', [go('a.s4')], { x: 700, y: 20 })], 2) }], {
      layouts: [
        advLayout('fala', {
          objects: [
            ...(advLayout().objects ?? []).slice(0, 5),
            shape('layout:fala/6', { x: 860, y: 470, w: 80, h: 70, ui: true, on: { click: [{ do: 'next' }] } }),
          ],
        }),
      ],
    });
    const g = buildFlowGraph(b.project, b.sections);
    const via = (objectId: string): string[] =>
      g.edges.filter((e) => e.objectId === objectId).map((e) => `${e.from}→${e.to}`);
    expect(via('a.s1/2')).toEqual(['a.s1→a.s4', 'a.s2→a.s4', 'a.s3→a.s4']);
    expect(via('layout:fala/6')).toEqual(['a.s1→a.s2', 'a.s2→a.s3', 'a.s3→a.s4']);
  });

  it('fixture `vn`: o hotspot herdado leva ao fim também no passo de encenação (cena.s4); 0 achado vn.*', () => {
    const { project, sections } = loadVnFixture();
    expect(checkProjectIntegrity(project, sections)).toEqual([]);
    const r = verifyProject(project, sections, { now: () => new Date(0) });
    expect(r.issues.filter((i) => i.code.startsWith('vn.'))).toEqual([]);
    expect(r.issues.some((i) => i.severity === 'error')).toBe(false);
    const g = buildFlowGraph(project, sections);
    expect(g.edges.some((e) => e.from === 'cena.s4' && e.to === 'cena.s12' && e.objectId === 'cena.s1/4')).toBe(true);
    // o clique sem `ui` do hotspot nos slides de fala: UM achado, no slide que o define
    const inert = at(r.issues, 'flow.inertNav');
    expect(inert.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['cena.s1', 'cena.s1/4', ['cena.s2', 'cena.s3', 'cena.s5', 'cena.s6']],
    ]);
    expect(r.summary.reachable).toBe(12);
  });
});

describe('achado de objeto herdado/de layout: UMA vez, no slide que o define', () => {
  it('botão pequeno herdado → 1 touch.smallTarget na base, os outros em alsoIn', () => {
    const b = buildVn([{ id: 'a', slides: family(smallButtonWithBlocker('a.s1', { click: [go('a.s5')] }), 3) }]);
    const r = verifyProject(b.project, b.sections);
    const small = at(r.issues, 'touch.smallTarget');
    expect(small.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['a.s1', 'a.s1/80', ['a.s2', 'a.s3', 'a.s4']],
    ]);
  });

  it('link quebrado num objeto herdado → 1 flow.deadLink e 1 link morto no resumo', () => {
    const b = buildVn([{ id: 'a', slides: family([button('a.s1/2', [go('a.s99')], { x: 700, y: 20 })], 4) }]);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'flow.deadLink').map((i) => [i.slideId, i.alsoIn?.length])).toEqual([['a.s1', 4]]);
    expect(r.summary.deadLinks).toEqual([{ from: 'a.s1', objectId: 'a.s1/2', target: 'a.s99' }]);
  });

  it('o achado que MUDA de um slide para outro (pose própria encosta noutro objeto) fica separado', () => {
    const slides = family(
      [shape('a.s1/80', { x: 600, y: 200, w: 20, h: 12, ui: true, on: { click: [go('a.s4')] } })],
      2,
    );
    // na a.s3 o botão vai para baixo de um objeto próprio: só ali ele fica sem espaço para ampliar
    slides[2] = linked('a.s3', 'a.s1', {
      line: line('ana', 'Fala 3.'),
      overrides: { 'a.s1/80': { x: 300 } },
      objects: [shape('a.s3/2', { x: 325, y: 195, w: 30, h: 30 })],
    });
    const b = buildVn([{ id: 'a', slides }]);
    const small = at(verifyProject(b.project, b.sections).issues, 'touch.smallTarget');
    expect(small.map((i) => [i.slideId, i.alsoIn])).toEqual([['a.s3', undefined]]);
  });

  it('objeto do LAYOUT: 1 achado no 1º slide que o usa, com o caminho do layout', () => {
    const layout = advLayout('fala', {
      objects: [
        ...(advLayout().objects ?? []).slice(0, 5),
        shape('layout:fala/6', { x: 300, y: 200, w: 20, h: 12, ui: true, on: { click: [{ do: 'next' }] } }),
        shape('layout:fala/7', { x: 325, y: 195, w: 30, h: 30 }),
      ],
    });
    const b = buildVn([{ id: 'a', slides: family([image('a.s1/2')], 3) }], { layouts: [layout] });
    const small = at(verifyProject(b.project, b.sections).issues, 'touch.smallTarget');
    expect(small.map((i) => [i.slideId, i.objectId, i.alsoIn, i.path])).toEqual([
      ['a.s1', 'layout:fala/6', ['a.s2', 'a.s3', 'a.s4'], 'project.json#$.layouts[0]'],
    ]);
  });

  // revisão da P03: a mensagem igual NÃO basta — cada slide com a SUA causa precisa da SUA correção
  const fonts = { fonts: { substitutions: { 'Trebuchet MS': { family: 'Fira Sans', metricCompatible: false } } } };
  const longA = 'abcdefghij'.repeat(5) + 'abcdefgh';
  const longB = 'zyxwvutsrq'.repeat(5) + 'zyxwvuts'; // outro texto, mesma altura estimada

  it('irmãs com a SUA sobrescrita e a mesma mensagem ficam separadas (texto e tamanho)', () => {
    const plate = shape('a.s1/5', {
      x: 60,
      y: 100,
      w: 840,
      h: 48,
      fill: { type: 'none' },
      text: textBody('Placa', {}, 'Trebuchet MS', 28),
    });
    const small = (w: number, h: number) => ({ w, h });
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', {
              objects: [
                plate,
                shape('a.s1/2', { x: 300, y: 200, w: 120, h: 80, ui: true, on: { click: [go('a.s9')] } }),
                shape('a.s1/3', { x: 325, y: 195, w: 30, h: 30 }),
              ],
            }),
            linked('a.s2', 'a.s1', {
              overrides: { 'a.s1/5': { text: textBody(longA, {}, 'Trebuchet MS', 28) }, 'a.s1/2': small(20, 12) },
            }),
            linked('a.s3', 'a.s1', {}),
            linked('a.s4', 'a.s1', {
              overrides: { 'a.s1/5': { text: textBody(longB, {}, 'Trebuchet MS', 28) }, 'a.s1/2': small(20, 12) },
            }),
            slide('a.s9', { objects: [shape('a.s9/2')] }),
          ],
        },
      ],
      { layouts: [], extra: fonts },
    );
    const r = verifyProject(b.project, b.sections);
    const rows = (code: string): unknown[] => at(r.issues, code).map((i) => [i.slideId, i.objectId, i.alsoIn]);
    expect(rows('text.overflowRisk')).toEqual([
      ['a.s2', 'a.s1/5', undefined],
      ['a.s4', 'a.s1/5', undefined],
    ]);
    expect(rows('touch.smallTarget')).toEqual([
      ['a.s2', 'a.s1/2', undefined],
      ['a.s4', 'a.s1/2', undefined],
    ]);
    // a mensagem é mesmo a mesma (senão o teste não provaria nada)
    const [x, y] = at(r.issues, 'text.overflowRisk');
    expect(x?.message).toBe(y?.message);
  });

  it('a sobrescrita HERDADA agrupa no slide que a grava; a irmã com a mesma sobrescrita fica à parte', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', {
              objects: [
                shape('a.s1/2', { x: 300, y: 200, w: 120, h: 80, ui: true, on: { click: [go('a.s9')] } }),
                shape('a.s1/3', { x: 325, y: 195, w: 30, h: 30 }),
              ],
            }),
            linked('a.s2', 'a.s1', { overrides: { 'a.s1/2': { w: 20, h: 12 } } }),
            linked('a.s3', 'a.s2', {}), // herda a sobrescrita da a.s2
            linked('a.s4', 'a.s3', { overrides: { 'a.s1/3': { x: 326 } } }), // muda o OUTRO objeto (ainda encosta)
            linked('a.s5', 'a.s1', { overrides: { 'a.s1/2': { w: 20, h: 12 } } }), // irmã: a SUA sobrescrita
            slide('a.s9', { objects: [shape('a.s9/2')] }),
          ],
        },
      ],
      { layouts: [] },
    );
    const small = at(verifyProject(b.project, b.sections).issues, 'touch.smallTarget');
    expect(small.map((i) => [i.slideId, i.alsoIn])).toEqual([
      ['a.s2', ['a.s3', 'a.s4']],
      ['a.s5', undefined],
    ]);
  });

  it('irmãs que tiram cada uma o objeto lido por uma condição herdada: um achado por slide', () => {
    const when = 'visible("a.s1/3")';
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', {
              objects: [
                button('a.s1/2', [{ do: 'if', cond: when, then: [go('a.s9')] }], { x: 700, y: 20 }),
                image('a.s1/3', { hidden: true }),
              ],
            }),
            linked('a.s2', 'a.s1', { removed: ['a.s1/3'] }),
            linked('a.s3', 'a.s2', {}),
            linked('a.s4', 'a.s1', { removed: ['a.s1/3'] }),
            slide('a.s9', { objects: [shape('a.s9/2')] }),
          ],
        },
      ],
      { layouts: [] },
    );
    const cross = at(verifyProject(b.project, b.sections).issues, 'expr.crossSlideBase');
    expect(cross.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['a.s2', 'a.s1/2', ['a.s3']],
      ['a.s4', 'a.s1/2', undefined],
    ]);
  });

  it('vaga da FALA do layout: falas diferentes com a mesma altura estimada = um achado por slide', () => {
    const layout = advLayout('fala');
    const objs = (layout.objects ?? []).map((o) =>
      o.id === 'layout:fala/2' && o.kind === 'shape' ? { ...o, h: 48, text: textBody('M', {}, 'Trebuchet MS', 28) } : o,
    );
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', { layout: 'fala', line: line('ana', 'Curta.'), objects: [image('a.s1/2')] }),
            linked('a.s2', 'a.s1', { line: line('ana', longA) }),
            linked('a.s3', 'a.s1', { line: line('beto', 'Curta também.') }),
            linked('a.s4', 'a.s1', { line: line('ana', longB) }),
            linked('a.s5', 'a.s1', { line: line('ana', longA) }), // a MESMA fala da a.s2: outra fala, outra correção
          ],
        },
      ],
      { layouts: [{ ...layout, objects: objs }], extra: fonts },
    );
    const over = at(verifyProject(b.project, b.sections).issues, 'text.overflowRisk');
    expect(over.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['a.s2', 'layout:fala/2', undefined],
      ['a.s4', 'layout:fala/2', undefined],
      ['a.s5', 'layout:fala/2', undefined],
    ]);
  });

  it('objeto do layout com a SUA sobrescrita em cada irmã: separado; a sobrescrita herdada agrupa', () => {
    const layout = advLayout('fala', {
      objects: [
        ...(advLayout().objects ?? []).slice(0, 5),
        shape('layout:fala/6', { x: 300, y: 200, w: 120, h: 80, ui: true, on: { click: [{ do: 'next' }] } }),
        shape('layout:fala/7', { x: 325, y: 195, w: 30, h: 30 }),
      ],
    });
    const tiny = { 'layout:fala/6': { w: 20, h: 12 } };
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', { layout: 'fala', line: line('ana', 'Oi.'), objects: [image('a.s1/2')] }),
            linked('a.s2', 'a.s1', { line: line('ana', 'Um.'), overrides: tiny }),
            linked('a.s3', 'a.s2', { line: line('beto', 'Dois.') }), // herda a sobrescrita da a.s2
            linked('a.s4', 'a.s1', { line: line('ana', 'Três.'), overrides: tiny }), // a SUA
            slide('a.s9', { objects: [shape('a.s9/2')] }),
          ],
        },
      ],
      { layouts: [layout] },
    );
    const small = at(verifyProject(b.project, b.sections).issues, 'touch.smallTarget');
    expect(small.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['a.s2', 'layout:fala/6', ['a.s3']],
      ['a.s4', 'layout:fala/6', undefined],
    ]);
  });

  it('projeto sem F5: nenhum achado ganha alsoIn (o relatório é o de antes)', () => {
    const b = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [...smallButtonWithBlocker('a.s1', { click: [go('a.s2')] })] }),
          slide('a.s2', { objects: [...smallButtonWithBlocker('a.s2', { click: [go('a.s1')] })] }),
        ],
      },
    ]);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'touch.smallTarget')).toHaveLength(2);
    expect(r.issues.some((i) => i.alsoIn !== undefined)).toBe(false);
  });
});

describe('expressões, assets, privacidade e fontes com F5', () => {
  it('visible() de objeto herdado no próprio palco não é "outro slide"; com o objeto REMOVIDO, é', () => {
    const when = 'visible("a.s1/3")';
    const b = buildVn([
      {
        id: 'a',
        slides: [
          talk('a.s1', {
            layout: 'fala',
            line: line('ana', 'x'),
            objects: [image('a.s1/2'), image('a.s1/3', { hidden: true })],
          }),
          linked('a.s2', 'a.s1', {
            line: line('ana', 'y'),
            onEnter: [{ do: 'setVar', name: 'n', op: 'set', value: '1', when }],
          }),
          linked('a.s3', 'a.s1', {
            line: line('ana', 'z'),
            removed: ['a.s1/3'],
            onEnter: [{ do: 'setVar', name: 'n', op: 'set', value: '2', when }],
          }),
        ],
      },
    ]);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'expr.crossSlideBase').map((i) => i.slideId)).toEqual(['a.s3']);
  });

  it('o ID da LINHAGEM (aliases) de uma cópia desvinculada continua sendo um objeto conhecido', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          talk('a.s1', {
            objects: [image('a.s1/2', { aliases: ['a.s9/2'] })],
            onEnter: [{ do: 'setVar', name: 'n', op: 'set', value: '1', when: 'visible("a.s9/2")' }],
          }),
        ],
      },
    ]);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'expr.unknownRef')).toEqual([]);
  });

  it('asset ausente: do objeto herdado, 1 vez na base; do layout, 1 vez no layout; do personagem, 1 vez', () => {
    const missing = 'ffffffffffffffff';
    const layout = advLayout('fala', {
      objects: [...(advLayout().objects ?? []), image('layout:fala/7', { image: { asset: missing } })],
    });
    const b = buildVn([{ id: 'a', slides: family([image('a.s1/2', { image: { asset: missing } })], 3) }], {
      layouts: [layout],
      characters: [{ ...ANA, sprites: { feliz: missing } }],
    });
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'asset.missing').map((i) => [i.slideId, i.path, /\(([^)]*)\)$/.exec(i.message)?.[1]])).toEqual([
      [undefined, undefined, 'personagem ana'],
      [undefined, 'project.json#$.layouts[0]', 'layout fala'],
      ['a.s1', undefined, 'slide'],
    ]);
  });

  it('privacidade olha o que está GRAVADO: um e-mail num objeto herdado sai 1 vez', () => {
    const b = buildVn([{ id: 'a', slides: family([image('a.s1/2', { alt: 'fulano@exemplo.com' })], 5) }]);
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'privacy.metadata')).toHaveLength(1);
  });

  it('transbordo na VAGA da fala: cada fala é medida com o estilo do layout', () => {
    const tpl = textBody('Modelo', {}, 'Trebuchet MS', 28);
    const layout = advLayout('fala');
    const objs = (layout.objects ?? []).map((o) =>
      o.id === 'layout:fala/2' && o.kind === 'shape' ? { ...o, h: 48, text: tpl } : o,
    );
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            talk('a.s1', { layout: 'fala', line: line('ana', 'Curta.'), objects: [image('a.s1/2')] }),
            // 58 letras: 1 linha com a autorada, 2 com a substituta (mais larga) numa caixa de 1 linha
            linked('a.s2', 'a.s1', { line: line('ana', 'abcdefghij'.repeat(5) + 'abcdefgh') }),
          ],
        },
      ],
      {
        layouts: [{ ...layout, objects: objs }],
        extra: {
          fonts: { substitutions: { 'Trebuchet MS': { family: 'Fira Sans', metricCompatible: false } } },
        },
      },
    );
    const r = verifyProject(b.project, b.sections);
    expect(at(r.issues, 'text.overflowRisk').map((i) => [i.slideId, i.objectId])).toEqual([['a.s2', 'layout:fala/2']]);
  });

  it('o kitchen sink da F5 é íntegro e só tem os achados vn.* esperados (sem erro)', () => {
    const b = vnKitchenSink();
    expect(checkProjectIntegrity(b.project, b.sections).filter((i) => i.severity === 'error')).toEqual([]);
    const r = verifyProject(b.project, b.sections);
    expect(r.issues.some((i) => i.severity === 'error')).toBe(false);
    expect(ASSET).toHaveLength(16);
  });
});
