// @vitest-environment node
/**
 * W17 — fechamento (arquiteto de plantão): as frases do painel Verificar Jogo para os achados novos do verificador
 * pedidos pelo grupo editor — codigo-01 (`visited("<slide que não existe>")` escrito à mão → `expr.unknownRef`),
 * codigo-05 (comparação com literal de outro tipo → `expr.typeMismatch`) e codigo-06 (script que grava variável não
 * declarada → `script.varUndeclared`). Pelo verificador de verdade
 * (`verifyProject` → `findingsFrom`), sem jargão e sem o texto cru.
 */
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity } from '@vnbobo/format';
import { verifyProject, type VerifyOptions } from '@vnbobo/verify';
import { FINDING_TEXT, findingsFrom, type Finding } from '../src/verify/findings.ts';
import { build, button, go, shape, slide, type Built } from '../../verify/test/build.ts';

const JARGON =
  /DECISOES|runtime|\bui\b|onExit|onEnter|tapAnywhere|visibleWhen|visited|vars\.set|`|\$\.|\bgoto\b|\[\w+\]|\bsetVar\b/;
const name = (id: string): string => `Slide «${id}»`;

function panel(b: Built, opts: VerifyOptions = {}): Finding[] {
  const r = verifyProject(b.project, b.sections, { scriptVars: { reads: [], writes: [] }, ...opts });
  const integrity = checkProjectIntegrity(b.project, b.sections, { danglingSeverity: 'warning' });
  const ids = new Set(b.sections.flatMap((s) => s.slides.map((x) => x.id)));
  return findingsFrom(
    {
      issues: r.issues,
      integrity,
      chapters: [],
      slides: ids.size,
      missing: 0,
      ms: { build: 0, verify: 0, integrity: 0 },
    },
    (id) => ids.has(id),
    (id) => (ids.has(id) ? name(id) : undefined),
  );
}

function hub(): Built {
  return build([
    {
      id: 'a',
      slides: [
        slide('a.s1', {
          objects: [
            button('a.s1/2', [go('a.s2', { when: 'visited("a.s9")' })]),
            shape('a.s1/3', { y: 300, visibleWhen: 'visited("a.s8")' }),
          ],
        }),
        slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
      ],
      watches: [{ id: 'cw1', when: 'visited("a.s7")', actions: [{ do: 'setVar', name: 'n', op: 'set', value: '1' }] }],
    },
  ]);
}

describe('W17 fechamento — painel Verificar: visited() de slide que não existe (codigo-01)', () => {
  it('cada lugar sai com frase própria ("visitou o slide"), no slide e no objeto da condição; a Regra do Capítulo pelo nome', () => {
    const f = panel(hub()).filter((x) => x.code === 'expr.unknownRef');
    expect(f.map((x) => [x.slide, x.object, x.level, x.message])).toEqual([
      [
        undefined,
        undefined,
        'warning',
        'A condição "visitou o slide a.s7" (numa Regra do Capítulo «a») cita um slide que não existe: ela fica sempre falsa. Escolha outro slide na condição.',
      ],
      [
        'a.s1',
        'a.s1/2',
        'warning',
        'A condição "visitou o slide a.s9" (ao tocar/clicar no objeto) cita um slide que não existe: ela fica sempre falsa. Escolha outro slide na condição.',
      ],
      [
        'a.s1',
        'a.s1/3',
        'warning',
        'A condição "visitou o slide a.s8" (na condição de aparecer do objeto) cita um slide que não existe: ela fica sempre falsa. Escolha outro slide na condição.',
      ],
    ]);
    for (const x of f) expect(x.message.replace(/"visitou o slide [^"]+"/, ''), x.message).not.toMatch(JARGON);
    expect(FINDING_TEXT['expr.unknownRef'].title).toBe('Condição com objeto ou slide que não existe');
  });

  it('slide excluído com redirecionamento: diz para onde os jogos salvos foram (pelo nome do slide)', () => {
    const b = hub();
    b.project.redirects = { slides: { 'a.s9': 'a.s2' } };
    const f = panel(b).filter((x) => x.code === 'expr.unknownRef' && x.object === 'a.s1/2');
    expect(f.map((x) => x.message)).toEqual([
      'A condição "visitou o slide a.s9" (ao tocar/clicar no objeto) cita um slide que não existe: ela fica sempre falsa. Ele foi excluído e os jogos salvos foram para Slide «a.s2»: troque a condição para esse slide.',
    ]);
  });

  it('o objeto que não existe continua com a frase de antes', () => {
    const b = build([
      {
        id: 'a',
        slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s1', { when: 'visible("a.s1/99")' })])] })],
      },
    ]);
    expect(
      panel(b)
        .filter((x) => x.code === 'expr.unknownRef')
        .map((x) => x.message),
    ).toEqual([
      'A condição "a.s1/99 está visível" (ao tocar/clicar no objeto) cita um objeto que não existe em nenhum slide.',
    ]);
  });
});

describe('W17 fechamento — painel Verificar: script que grava variável não declarada (codigo-06)', () => {
  it('um achado por variável, aviso, frase sem jargão; os scripts desconhecidos não acusam', () => {
    const b = build([{ id: 'a', slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s1')])] })] }]);
    const f = panel(b, { scriptVars: { reads: [], writes: ['Recorde', 'n'] } }).filter(
      (x) => x.code === 'script.varUndeclared',
    );
    expect(f.map((x) => [x.level, x.message])).toEqual([
      [
        'warning',
        'Um script muda a variável "Recorde", que não existe em Jogo › Variáveis: o valor vale enquanto se joga, mas some ao carregar um jogo salvo. Crie a variável ou corrija o nome no script.',
      ],
    ]);
    expect(f[0]?.message).not.toMatch(JARGON);
    expect(FINDING_TEXT['script.varUndeclared'].help).not.toMatch(JARGON);
    expect(panel(b, { scriptVars: 'any' }).filter((x) => x.code === 'script.varUndeclared')).toEqual([]);
  });
});

describe('W17 fechamento — painel Verificar: comparação com valor de outro tipo (codigo-05)', () => {
  it('a frase usa o operador do construtor e diz o que fazer; numa Regra do Capítulo, o capítulo pelo nome', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when: 'pontos == "10"' })])] }),
            slide('a.s2', { objects: [button('a.s2/2', [go('a.s1', { when: 'pontos >= "3"' })])] }),
          ],
          watches: [
            { id: 'cw1', when: 'pontos != "1"', actions: [{ do: 'setVar', name: 'n', op: 'set', value: '1' }] },
          ],
        },
      ],
      {
        variables: [
          { name: 'n', type: 'number', initial: 0, scope: 'series' },
          { name: 'pontos', type: 'number', initial: 0, scope: 'series' },
        ],
      },
    );
    const f = panel(b).filter((x) => x.code === 'expr.typeMismatch');
    expect(f.map((x) => [x.slide, x.level, x.message])).toEqual([
      [
        undefined,
        'warning',
        'A condição "pontos é diferente de "1"" (numa Regra do Capítulo «a») compara a variável "pontos" (Número) com um texto: ela sempre vale. Compare com um número (sem aspas).',
      ],
      [
        'a.s1',
        'warning',
        'A condição "pontos é igual a "10"" (ao tocar/clicar no objeto) compara a variável "pontos" (Número) com um texto: ela nunca vale. Compare com um número (sem aspas).',
      ],
      [
        'a.s2',
        'warning',
        'A condição "pontos é pelo menos "3"" (ao tocar/clicar no objeto) compara a variável "pontos" (Número) com um texto: o jogo não consegue comparar e a ação não roda. Compare com um número (sem aspas).',
      ],
    ]);
    for (const x of f) expect(x.message, x.message).not.toMatch(JARGON);
    expect(FINDING_TEXT['expr.typeMismatch'].help).not.toMatch(JARGON);
  });
});
