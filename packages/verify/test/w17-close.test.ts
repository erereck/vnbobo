/**
 * W17 — fechamento (arquiteto de plantão): os pedidos do grupo editor ao verificador.
 *
 * - codigo-01: `visited("<slide que não existe>")` — o parâmetro `slideId` do `GAME_FUNCTIONS` — escrito à mão
 *   (o Excluir do editor já leva a condição ao destino dos saves) → `expr.unknownRef`: o runtime procura o ID nos
 *   visitados como está, então a condição é SEMPRE falsa e o hub trava sem aviso.
 * - codigo-05: comparação de variável com literal de OUTRO tipo (`pontos == "10"` com `pontos` Número) →
 *   `expr.typeMismatch` (o construtor do editor já acusava; a expressão escrita à mão, não).
 * - codigo-06: script que GRAVA (`ctx.vars.set`) uma variável não declarada → `script.varUndeclared`: vale na
 *   partida, mas o save não a leva (some ao carregar).
 *
 * Projetos sintéticos (nada de conteúdo real).
 */
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, verifyProject, type VerifyIssue, type VerifyOptions } from '../src/index.ts';
import { build, button, go, shape, slide, type Built } from './build.ts';

const NONE = { reads: [], writes: [] };

function issues(b: Built, code: VerifyIssue['code'], opts: VerifyOptions = {}): VerifyIssue[] {
  return verifyProject(b.project, b.sections, { scriptVars: NONE, ...opts }).issues.filter((i) => i.code === code);
}

describe('W17 codigo-01 — visited() de slide que não existe', () => {
  const hub = (when: string) =>
    build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [button('a.s1/2', [go('a.s2', { when })]), button('a.s1/3', [go('a.s3')], { y: 0 })],
          }),
          slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
          slide('a.s3', { objects: [button('a.s3/2', [go('a.s1')])] }),
        ],
      },
    ]);

  it('slide que não existe → expr.unknownRef no slide e no objeto da condição (aviso), uma vez por slide citado', () => {
    const r = issues(hub('visited("a.s2") and visited("a.s9") and visited("a.s9")'), 'expr.unknownRef');
    expect(r).toEqual([
      expect.objectContaining({
        code: 'expr.unknownRef',
        severity: VERIFY_CODES['expr.unknownRef'].severity,
        slideId: 'a.s1',
        objectId: 'a.s1/2',
      }),
    ]);
    expect(r[0]?.message).toBe(
      'visited("a.s9") em object.click > goto.when: não é slide do projeto — visited() é sempre falso',
    );
  });

  it('slides que existem (inclusive de outro capítulo) e o nome calculado: nada', () => {
    const b = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [button('a.s1/2', [go('a.s2', { when: 'visited("b.s1") or visited(slide())' })])],
          }),
          slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
        ],
      },
      { id: 'b', slides: [slide('b.s1', { objects: [button('b.s1/2', [go('a.s1')])] })] },
    ]);
    expect(issues(b, 'expr.unknownRef')).toEqual([]);
  });

  it('slide excluído com redirecionamento dos saves: a mensagem cita o destino (é lá que o visitado do save está)', () => {
    const b = hub('visited("a.s9")');
    b.project.redirects = { slides: { 'a.s9': 'a.s3' } };
    const r = issues(b, 'expr.unknownRef');
    expect(r.map((i) => i.message)).toEqual([
      'visited("a.s9") em object.click > goto.when: não é slide do projeto (excluído; os saves vão para a.s3) — visited() é sempre falso',
    ]);
  });

  it('na condição de aparecer, num modelo de texto e numa Regra do Capítulo (sem slide: o capítulo pelo nome)', () => {
    const b = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [
              button('a.s1/2', [go('a.s2')]),
              shape('a.s1/3', {
                y: 300,
                visibleWhen: 'visited("a.s7")',
              }),
              button('a.s1/4', [{ do: 'message', text: 'Já foi: {visited("a.s6")}' }], { y: 0 }),
            ],
          }),
          slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
        ],
        watches: [
          { id: 'cw1', when: 'visited("a.s8")', actions: [{ do: 'setVar', name: 'n', op: 'set', value: '1' }] },
        ],
      },
    ]);
    const r = issues(b, 'expr.unknownRef');
    expect(r.map((i) => [i.slideId, i.objectId, i.message])).toEqual([
      [
        undefined,
        undefined,
        'visited("a.s8") em chapter.watch[cw1].when do capítulo a «a»: não é slide do projeto — visited() é sempre falso',
      ],
      ['a.s1', 'a.s1/3', 'visited("a.s7") em visibleWhen: não é slide do projeto — visited() é sempre falso'],
      [
        'a.s1',
        'a.s1/4',
        'visited("a.s6") em object.click > message.text: não é slide do projeto — visited() é sempre falso',
      ],
    ]);
  });
});

describe('W17 codigo-06 — script que grava variável não declarada', () => {
  const b = build([{ id: 'a', slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s1')])] })] }]);

  it('nome literal de vars.set fora de project.variables → script.varUndeclared (aviso), um por nome, em ordem', () => {
    const r = issues(b, 'script.varUndeclared', { scriptVars: { reads: ['n'], writes: ['Recorde', 'n', 'Moedas'] } });
    expect(r.map((i) => [i.severity, i.message])).toEqual([
      [
        'warn',
        'variável "Moedas" gravada por script (vars.set) não está declarada: vale na partida, mas some ao carregar um save',
      ],
      [
        'warn',
        'variável "Recorde" gravada por script (vars.set) não está declarada: vale na partida, mas some ao carregar um save',
      ],
    ]);
    expect(VERIFY_CODES['script.varUndeclared'].severity).toBe('warn');
  });

  it('declarada, só lida, ou scripts desconhecidos (`any`, o padrão da CLI): nada', () => {
    expect(issues(b, 'script.varUndeclared', { scriptVars: { reads: ['Fantasma'], writes: ['n'] } })).toEqual([]);
    expect(issues(b, 'script.varUndeclared', { scriptVars: 'any' })).toEqual([]);
  });
});

describe('W17 codigo-05 — comparação de variável com literal de outro tipo', () => {
  const vars = [
    { name: 'pontos', type: 'number' as const, initial: 0, scope: 'series' as const },
    { name: 'nome', type: 'string' as const, initial: '', scope: 'series' as const },
    { name: 'vivo', type: 'boolean' as const, initial: true, scope: 'series' as const },
    { name: 'Itens', type: 'list' as const, initial: [], scope: 'series' as const },
  ];
  const at = (when: string, more: Partial<Parameters<typeof build>[1]> = {}) =>
    build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when })])] }),
            slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
          ],
        },
      ],
      { variables: vars, ...more },
    );

  it('== nunca vale, != sempre, < não compara; literal à esquerda também; uma vez por comparação no lugar', () => {
    const r = issues(
      at('pontos == "10" or pontos != "3" or nome < 3 or true == vivo or vivo == 1 or pontos == "10"'),
      'expr.typeMismatch',
    );
    expect(r.map((i) => [i.slideId, i.objectId, i.severity])).toEqual(
      Array.from({ length: 4 }, () => ['a.s1', 'a.s1/2', 'warn']),
    );
    expect(r.map((i) => i.message)).toEqual([
      'comparação pontos == "10" em object.click > goto.when: "pontos" é número e "10" é texto — nunca é verdadeira',
      'comparação pontos != "3" em object.click > goto.when: "pontos" é número e "3" é texto — é sempre verdadeira',
      'comparação nome < 3 em object.click > goto.when: "nome" é texto e 3 é número — o jogo não consegue comparar e a ação não roda',
      'comparação vivo == 1 em object.click > goto.when: "vivo" é sim/não e 1 é número — nunca é verdadeira',
    ]);
  });

  it('mesmos tipos, listas, variável com variável e número negativo: nada', () => {
    const ok = at('pontos >= -3 and nome == "Ana" and vivo == true and pontos == n and has(Itens, "chave")', {
      variables: [...vars, { name: 'n', type: 'number', initial: 0, scope: 'series' }],
    });
    expect(issues(ok, 'expr.typeMismatch')).toEqual([]);
  });
});
