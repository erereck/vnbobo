/**
 * P03 — as regras `vn.*` (camada de VN): cada uma DISPARA no seu caso sintético e NÃO dispara no
 * vizinho que parece com ele, nem na fixture `vn` do formato (`f5-resolved.test.ts`). Nada do que é
 * da integridade (base inexistente, ciclo, órfãs, fala sem lugar) se repete aqui.
 */
import { checkProjectIntegrity, INHERITANCE_MAX_DEPTH, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, VERIFY_CONFIG, verifyProject, type VerifyIssue } from '../src/index.ts';
import { ASSET, shape, slide } from './build.ts';
import {
  ANA,
  advLayout,
  ASSET2,
  balloonLayout,
  BETO,
  buildVn,
  CAIO,
  chain,
  DUDA,
  image,
  line,
  linked,
  nvlLayout,
  talk,
  textBody,
  vnKitchenSink,
} from './f5-build.ts';
import type { Built } from './build.ts';

function vn(b: Built, code: string): VerifyIssue[] {
  // todo caso sintético daqui é íntegro (o verificador não repete a integridade)
  expect(checkProjectIntegrity(b.project, b.sections).filter((i) => i.severity === 'error')).toEqual([]);
  return verifyProject(b.project, b.sections, { now: () => new Date(0) }).issues.filter((i) => i.code === code);
}

const base = (extra: Partial<Slide> = {}): Slide =>
  talk('a.s1', { layout: 'fala', line: line('ana', 'Oi.'), objects: [image('a.s1/2')], ...extra });

describe('catálogo', () => {
  it('severidades padrão dos códigos novos', () => {
    expect(VERIFY_CONFIG.chainNearLimitHops).toBe(56);
    const sev = Object.fromEntries(
      Object.entries(VERIFY_CODES)
        .filter(([c]) => c.startsWith('vn.'))
        .map(([c, v]) => [c, v.severity]),
    );
    expect(sev).toEqual({
      'vn.chainNearLimit': 'warn',
      'vn.layoutUnused': 'info',
      'vn.characterUnused': 'info',
      'vn.portraitMissing': 'warn',
      'vn.balloonNoAnchor': 'warn',
      'vn.overrideNoop': 'info',
      'vn.worldOnLayoutSlot': 'warn',
      'vn.worldPoseVsOverride': 'warn',
      'vn.inheritsUnreached': 'warn', // F8.16
    });
  });

  it('o kitchen sink da F5 dispara cada código vn.* exatamente uma vez', () => {
    const b = vnKitchenSink();
    const r = verifyProject(b.project, b.sections);
    const counts = Object.fromEntries(Object.entries(r.counts ?? {}).filter(([c]) => c.startsWith('vn.')));
    expect(counts).toEqual({
      'vn.chainNearLimit': 1,
      'vn.layoutUnused': 1,
      'vn.characterUnused': 1,
      'vn.portraitMissing': 1,
      'vn.balloonNoAnchor': 1,
      'vn.overrideNoop': 1,
      'vn.worldOnLayoutSlot': 1,
      'vn.worldPoseVsOverride': 1,
    });
  });
});

describe('vn.chainNearLimit', () => {
  const project = (hops: number, extra: Slide[] = []): Built =>
    buildVn([
      { id: 'a', slides: [slide('a.s1', { objects: [shape('a.s1/2')] }), ...chain('a', 'a.s1', 1, hops), ...extra] },
    ]);

  it(`dispara no FIM de uma cadeia com ≥ 56 saltos (uma vez, não em cada slide)`, () => {
    const issues = vn(project(57), 'vn.chainNearLimit');
    expect(issues.map((i) => i.slideId)).toEqual(['a.s58']);
    expect(issues[0]?.message).toMatch(new RegExp(`57 de ${INHERITANCE_MAX_DEPTH} saltos \\(a partir de a\\.s1\\)`));
    expect(vn(project(56), 'vn.chainNearLimit').map((i) => i.slideId)).toEqual(['a.s57']);
  });

  it('o conselho é desvincular (a fala com clear zera a página, não os saltos)', () => {
    const msg = vn(project(57), 'vn.chainNearLimit')[0]?.message ?? '';
    expect(msg).toMatch(/desvincule um slide do meio/);
    expect(msg).not.toMatch(/página nova|\(clear\)/);
  });

  it('não dispara com 55 saltos nem no limite exato de uma cadeia que se ramifica antes', () => {
    expect(vn(project(55), 'vn.chainNearLimit')).toEqual([]);
    // um ramo curto saindo do meio: só o fim da cadeia longa avisa
    const b = project(57, [linked('a.s90', 'a.s10', { advance: { onClick: false } })]);
    expect(vn(b, 'vn.chainNearLimit').map((i) => i.slideId)).toEqual(['a.s58']);
  });
});

describe('vn.layoutUnused', () => {
  it('dispara para o layout que nenhum slide usa (com o caminho dele), não para os usados por herança', () => {
    const b = buildVn([{ id: 'a', slides: [base(), linked('a.s2', 'a.s1', { line: line('beto', 'Oi.') })] }], {
      layouts: [nvlLayout('sobra'), advLayout('fala')],
    });
    const issues = vn(b, 'vn.layoutUnused');
    expect(issues.map((i) => [i.path, i.severity])).toEqual([['project.json#$.layouts[0]', 'info']]);
    expect(issues[0]?.message).toMatch(/«Narração sobra» \(sobra\)/);
  });
});

describe('vn.characterUnused', () => {
  it('dispara para quem não fala, não tem etiqueta com o nome e cujas imagens não estão no palco', () => {
    const fala0 = shape('a.s2/2', { x: 60, y: 340, w: 200, h: 40, text: textBody('  CAIO ') }); // etiqueta da Fala v0
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base(),
            talk('a.s2', { objects: [fala0] }),
            talk('a.s3', { objects: [image('a.s3/2', { image: { asset: ASSET2 } })] }), // a imagem da Duda
          ],
        },
      ],
      {
        characters: [
          ANA, // fala
          { ...CAIO }, // etiqueta (sem acento/caixa)
          { ...DUDA }, // a imagem dela está no palco
          { id: 'eva', name: 'Eva', icon: 'c1ceeffd00a4d538' }, // a mesma imagem da Duda: também aparece
          { id: 'fabio', name: 'Fábio' }, // nada
        ],
      },
    );
    const issues = vn(b, 'vn.characterUnused');
    expect(issues.map((i) => i.path)).toEqual(['project.json#$.characters[4]']);
    expect(issues[0]?.message).toMatch(/«Fábio» \(fabio\)/);
  });

  it('projeto sem personagens: nada', () => {
    expect(
      vn(buildVn([{ id: 'a', slides: [slide('a.s1')] }], { characters: [], layouts: [] }), 'vn.characterUnused'),
    ).toEqual([]);
  });

  it('projeto da F4 (sem layouts nem falas) com personagens: nada — o relatório é o de antes', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [shape('a.s1/2', { text: textBody('Lia: oi, tudo bem?') })] }),
            // vínculo sem fala (passo de movimento) não liga a regra: ela é da camada de FALA
            linked('a.s2', 'a.s1', { advance: { onClick: true } }),
          ],
        },
      ],
      {
        characters: [
          { id: 'zeca', name: 'Zeca' },
          { id: 'lia', name: 'Lia' },
        ],
        layouts: [],
      },
    );
    expect(vn(b, 'vn.characterUnused')).toEqual([]);
  });

  it('Fala v0 num projeto com F5: o prefixo "Nome: fala" e a cor do personagem na caixa contam (o critério do editor)', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base(),
            talk('a.s2', { objects: [shape('a.s2/2', { text: textBody('Lia: oi, tudo bem?') })] }),
            talk('a.s3', {
              objects: [
                shape('a.s3/2', {
                  fill: { type: 'none' },
                  line: { fill: { type: 'solid', color: '#3A9D5D80' }, width: 2 },
                  text: textBody('Uma fala sem nome.'),
                }),
              ],
            }),
          ],
        },
      ],
      {
        characters: [
          ANA,
          { id: 'lia', name: 'Lia' }, // prefixo
          { ...CAIO }, // a cor dele no contorno da caixa (#3A9D5D, com transparência)
          { id: 'rui', name: 'Rui', color: '#123456' }, // nada
        ],
      },
    );
    expect(vn(b, 'vn.characterUnused').map((i) => i.path)).toEqual(['project.json#$.characters[3]']);
  });
});

describe('vn.portraitMissing', () => {
  it('dispara quando o falante não tem imagem para a vaga do lado dele; agrupa as falas iguais', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base({ line: line('caio', 'Sem rosto.') }),
            linked('a.s2', 'a.s1', { line: line('caio', 'De novo.') }),
            linked('a.s3', 'a.s1', { line: line('caio', 'E de novo.') }),
            linked('a.s4', 'a.s1', { line: line('caio', 'Bravo!', { expression: 'bravo' }) }),
          ],
        },
      ],
      { characters: [ANA, CAIO] },
    );
    const issues = vn(b, 'vn.portraitMissing');
    expect(issues.map((i) => [i.slideId, i.objectId, i.alsoIn])).toEqual([
      ['a.s1', 'layout:fala/4', ['a.s2', 'a.s3']],
      ['a.s4', 'layout:fala/4', undefined],
    ]);
    expect(issues[1]?.message).toMatch(/«Caio» \(caio\) \(expressão «bravo»\) sem imagem/);
  });

  it('não dispara: com ícone (a expressão cai no ícone), no lado sem vaga, retrato removido/oculto de propósito, narração', () => {
    const onlyLeft = advLayout('fala', {
      objects: (advLayout().objects ?? []).filter((o) => o.id !== 'layout:fala/5'),
      slots: (advLayout().slots ?? []).filter((s) => s.object !== 'layout:fala/5'),
    });
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base({ line: line('ana', 'Com ícone', { expression: 'triste' }) }),
            linked('a.s2', 'a.s1', { line: line('caio', 'À direita.', { side: 'right' }) }),
            linked('a.s3', 'a.s1', { line: line('caio', 'Sem retrato.'), removed: ['layout:fala/4'] }),
            linked('a.s4', 'a.s1', { line: line('caio', 'Oculto.'), overrides: { 'layout:fala/4': { hidden: true } } }),
            linked('a.s5', 'a.s4', { line: line('caio', 'Oculto herdado.') }),
            linked('a.s6', 'a.s1', { line: line(undefined, 'Narração.') }),
          ],
        },
      ],
      { characters: [ANA, CAIO], layouts: [onlyLeft] },
    );
    expect(vn(b, 'vn.portraitMissing')).toEqual([]);
  });
});

describe('vn.balloonNoAnchor', () => {
  it('dispara na fala de balão sem âncora; não com âncora nem em layout que não é balão', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base(),
            linked('a.s2', 'a.s1', { layout: 'balao', line: line('ana', 'Psiu!') }),
            linked('a.s3', 'a.s1', { layout: 'balao', line: line('ana', 'Aqui!', { anchor: 'a.s1/2' }) }),
            linked('a.s4', 'a.s1', { line: line('ana', 'Normal.') }),
          ],
        },
      ],
      { layouts: [advLayout(), balloonLayout()] },
    );
    expect(vn(b, 'vn.balloonNoAnchor').map((i) => [i.slideId, i.objectId])).toEqual([['a.s2', undefined]]);
  });
});

describe('vn.overrideNoop', () => {
  it('dispara para chaves iguais ao herdado (com os padrões do formato); não para as que mudam', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base({
            objects: [
              image('a.s1/2', { x: 200 }),
              shape('a.s1/3', { text: textBody('Placa') }),
              shape('a.s1/4', { x: 10, y: 10, w: 40, h: 40 }),
            ],
          }),
          linked('a.s2', 'a.s1', {
            line: line('ana', 'x'),
            overrides: {
              'a.s1/2': { x: 200, y: 300, hidden: false, flipH: false, rot: 0 }, // x/hidden/flipH/rot iguais; y muda
              'a.s1/3': { text: textBody('Placa') }, // igual (cópia profunda)
              'a.s1/4': { text: null, line: null }, // não tinha texto nem contorno
            },
          }),
          linked('a.s3', 'a.s2', {
            line: line('ana', 'y'),
            overrides: { 'a.s1/2': { y: 300 } }, // igual ao que a a.s2 (a base dela) já põe
          }),
          linked('a.s4', 'a.s1', { line: line('ana', 'z'), overrides: { 'a.s1/3': { text: textBody('Outra') } } }),
        ],
      },
    ]);
    const issues = vn(b, 'vn.overrideNoop');
    expect(issues.map((i) => [i.slideId, i.objectId, /\(([^)]*)\)/.exec(i.message)?.[1]])).toEqual([
      ['a.s2', 'a.s1/2', 'x, flipH, hidden, rot'.split(', ').sort(byKeys).join(', ')],
      ['a.s2', 'a.s1/3', 'text'],
      ['a.s2', 'a.s1/4', 'text, line'],
      ['a.s3', 'a.s1/2', 'y'],
    ]);
  });

  it('objeto do LAYOUT: compara com o layout quando ninguém acima o sobrescreve', () => {
    const box = advLayout().objects?.[0];
    const fill = box?.kind === 'shape' ? box.fill : undefined;
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base(),
          linked('a.s2', 'a.s1', {
            line: line('ana', 'x'),
            overrides: { 'layout:fala/1': { fill: fill ?? { type: 'none' } } },
          }),
          linked('a.s3', 'a.s1', {
            line: line('ana', 'y'),
            overrides: { 'layout:fala/1': { fill: { type: 'solid', color: '#FF0000' } } },
          }),
          linked('a.s4', 'a.s3', {
            line: line('ana', 'z'),
            overrides: { 'layout:fala/1': { fill: fill ?? { type: 'none' } } }, // volta ao do layout: NÃO é igual ao herdado
          }),
        ],
      },
    ]);
    expect(vn(b, 'vn.overrideNoop').map((i) => [i.slideId, i.objectId])).toEqual([['a.s2', 'layout:fala/1']]);
  });
});

/** Ordem das chaves em `OVERRIDABLE_KEYS` (a da mensagem). */
function byKeys(a: string, b: string): number {
  const order = ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'hidden', 'text', 'image', 'fill', 'line'];
  return order.indexOf(a) - order.indexOf(b);
}

describe('vn.worldOnLayoutSlot', () => {
  it('ação de mundo que ESCREVE num objeto de layout (por ID ou identidade), uma vez no slide que a grava', () => {
    const layout = advLayout('fala', {
      objects: (advLayout().objects ?? []).map((o) => (o.id === 'layout:fala/6' ? { ...o, identity: 'seta' } : o)),
    });
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base({
              objects: [
                image('a.s1/2'),
                shape('a.s1/3', {
                  x: 700,
                  y: 20,
                  w: 120,
                  h: 80,
                  ui: true,
                  on: { click: [{ do: 'hide', targets: ['layout:fala/6'] }] },
                }),
              ],
              onEnter: [{ do: 'setText', target: 'layout:fala/2', text: 'trocado' }],
            }),
            linked('a.s2', 'a.s1', {
              line: line('ana', 'x'),
              onEnter: [{ do: 'show', targets: [{ identity: 'seta' }] }],
            }),
            linked('a.s3', 'a.s1', { line: line('ana', 'y') }),
          ],
        },
      ],
      { layouts: [layout] },
    );
    const issues = vn(b, 'vn.worldOnLayoutSlot');
    expect(issues.map((i) => [i.slideId, i.objectId, /«(\w+)» em (\S+)/.exec(i.message)?.slice(1).join(' ')])).toEqual([
      ['a.s1', 'a.s1/3', 'hide layout:fala/6'],
      ['a.s1', undefined, 'setText layout:fala/2'],
      ['a.s2', undefined, 'show identidade'],
    ]);
  });

  it('ação DO PRÓPRIO layout (o ▶ que se esconde) → no layout (caminho), sem slide', () => {
    const layout = advLayout('fala', {
      objects: (advLayout().objects ?? []).map((o) =>
        o.id === 'layout:fala/6' ? { ...o, ui: true, on: { click: [{ do: 'hide', targets: ['layout:fala/6'] }] } } : o,
      ),
    });
    const b = buildVn([{ id: 'a', slides: [base()] }], { layouts: [layout] });
    expect(vn(b, 'vn.worldOnLayoutSlot').map((i) => [i.slideId, i.path, i.objectId])).toEqual([
      [undefined, 'project.json#$.layouts[0]', 'layout:fala/6'],
    ]);
  });

  it('não dispara: só LER o objeto do layout (visible/textOf), ou mundo num objeto do palco', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base({
            onEnter: [
              { do: 'setVar', name: 'n', op: 'set', value: '1', when: 'visible("layout:fala/6")' },
              { do: 'hide', targets: ['a.s1/2'] },
            ],
          }),
        ],
      },
    ]);
    expect(vn(b, 'vn.worldOnLayoutSlot')).toEqual([]);
  });
});

describe('vn.worldPoseVsOverride', () => {
  it('setPos do mundo num objeto com passo de movimento (overrides x/y) — por ID, identidade e linhagem', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base({
            objects: [image('a.s1/2'), image('a.s1/3', { identity: 'heroi' })],
            onEnter: [
              { do: 'setPos', target: 'a.s1/2', x: '300' },
              { do: 'setPos', target: { identity: 'heroi' }, y: '10' },
            ],
          }),
          linked('a.s2', 'a.s1', { line: line('ana', 'x'), overrides: { 'a.s1/2': { x: 401 } } }),
          linked('a.s3', 'a.s1', { line: line('ana', 'y'), overrides: { 'a.s1/3': { y: 99 } } }),
          // cópia desvinculada do a.s9/2 (que não existe mais) com pose num dependente
          talk('a.s4', {
            objects: [image('a.s4/2', { aliases: ['a.s9/2'] })],
            onEnter: [{ do: 'setPos', target: 'a.s9/2', x: '5' }],
          }),
          linked('a.s5', 'a.s4', { overrides: { 'a.s4/2': { x: 7 } } }),
        ],
      },
    ]);
    const issues = vn(b, 'vn.worldPoseVsOverride');
    expect(
      issues.map((i) => [
        i.slideId,
        /em (\S+(?: "[^"]+")?) e pose/.exec(i.message)?.[1],
        /\(x\/y\) em ([^:]+):/.exec(i.message)?.[1],
      ]),
    ).toEqual([
      ['a.s1', 'a.s1/2', 'a.s2'],
      ['a.s1', 'identidade "heroi"', 'a.s3'],
      ['a.s4', 'a.s9/2', 'a.s5'],
    ]);
    // ação de "Ao Entrar" (sem objeto dono): o achado aponta o objeto MOVIDO quando ele está no slide
    // pelo ID; pela identidade ou pela linhagem, não há um objeto só para apontar
    expect(issues.map((i) => i.objectId)).toEqual(['a.s1/2', undefined, undefined]);
  });

  it('ação de um BOTÃO: o achado aponta o botão (onde a ação está); a mensagem diz quem é movido', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base({
            objects: [
              image('a.s1/2'),
              shape('a.s1/3', {
                x: 700,
                y: 20,
                w: 120,
                h: 80,
                ui: true,
                on: { click: [{ do: 'setPos', target: 'a.s1/2', x: '1' }] },
              }),
            ],
          }),
          linked('a.s2', 'a.s1', { line: line('ana', 'x'), overrides: { 'a.s1/2': { x: 401 } } }),
        ],
      },
    ]);
    const issues = vn(b, 'vn.worldPoseVsOverride');
    expect(issues.map((i) => [i.slideId, i.objectId])).toEqual([['a.s1', 'a.s1/3']]);
    expect(issues[0]?.message).toMatch(/^setPos do mundo em a\.s1\/2 e pose/);
  });

  it('não dispara: eixo diferente (setPos só y × pose só x), sem pose, ou pose sem setPos', () => {
    const b = buildVn([
      {
        id: 'a',
        slides: [
          base({
            objects: [image('a.s1/2'), image('a.s1/3')],
            onEnter: [
              { do: 'setPos', target: 'a.s1/2', y: '300' },
              { do: 'setPos', target: 'a.s1/3', x: '300' },
            ],
          }),
          linked('a.s2', 'a.s1', { line: line('ana', 'x'), overrides: { 'a.s1/2': { x: 401 } } }),
        ],
      },
    ]);
    expect(vn(b, 'vn.worldPoseVsOverride')).toEqual([]);
  });
});

describe('o que é da integridade não se repete', () => {
  it('sobrescrita órfã, fala sem lugar e âncora fora do palco: a integridade avisa, o verificador não', () => {
    const b = buildVn(
      [
        {
          id: 'a',
          slides: [
            base(),
            linked('a.s2', 'a.s1', { line: line('ana', 'x'), overrides: { 'a.s7/2': { x: 1 } } }),
            linked('a.s3', 'a.s1', { layout: null, line: line('ana', 'sem layout') }),
            linked('a.s4', 'a.s1', { layout: 'balao', line: line('ana', 'âncora ruim', { anchor: 'a.s8/2' }) }),
          ],
        },
      ],
      { layouts: [advLayout(), balloonLayout()], characters: [ANA, BETO] },
    );
    const integrity = checkProjectIntegrity(b.project, b.sections).map((i) => i.message);
    expect(integrity.some((m) => /órf|não está na base/.test(m))).toBe(true);
    expect(integrity.some((m) => /a fala não aparece/.test(m))).toBe(true);
    expect(integrity.some((m) => /âncora/.test(m))).toBe(true);
    const r = verifyProject(b.project, b.sections);
    expect(r.issues.filter((i) => i.code.startsWith('vn.')).map((i) => i.code)).toEqual([]);
    expect(ASSET).toBeDefined();
  });
});
