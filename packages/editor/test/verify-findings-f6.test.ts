// @vitest-environment node
/**
 * F6 (L03, correção final) — as frases do painel Verificar Jogo para os achados da lógica, inclusive os que
 * nascem nos lugares NOVOS da F6 (temporizador, regra do slide, Regra do Capítulo, HUD): o verificador de
 * verdade (`verifyProject`) → `findingsFrom`, nunca mensagens escritas à mão. Cada um dos 17 códigos da L03 sai
 * com frase própria (nem a frase geral do código, nem o texto cru), sem jargão; e os achados que antes viravam a
 * frase geral (variável ou objeto que não existe num temporizador, numa regra ou numa Regra do Capítulo) citam o
 * nome e o lugar — a Regra do Capítulo, que não tem slide para o painel abrir, pelo nome do capítulo.
 */
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity } from '@vnbobo/format';
import { verifyProject, type VerifyIssue } from '@vnbobo/verify';
import { FINDING_TEXT, findingsFrom, type Finding, type FindingCode } from '../src/verify/findings.ts';
import { build, button, go, shape, slide, type Built } from '../../verify/test/build.ts';
import { LOGIC_VARS, hudSlide, logicKitchenSink } from '../../verify/test/f6-build.ts';

/** Os 17 códigos da L03 (F6_DESENHO §D4.2 + as 3 regras adiadas da F4). */
const L03_CODES: readonly FindingCode[] = [
  'flow.tapAnywhereMenu',
  'anim.clickGroupInDialogue',
  'text.smallOnPhone',
  'logic.varUndeclared',
  'logic.varNeverWritten',
  'logic.varNeverRead',
  'logic.conditionConstant',
  'logic.watchSelfTrigger',
  'logic.hudCoversUi',
  'logic.hudIgnoredField',
  'logic.hudOnEnterWrites',
  'logic.itemUnknown',
  'logic.linkIntoConditional',
  'logic.imageExprAssets',
  'logic.meterRange',
  'logic.tableType',
  'script.opaque',
];

/** Palavras de desenvolvedor (as do painel E13 + os lugares e as ações da F6 como o verificador os escreve). */
const JARGON =
  /DECISOES|runtime|\bui\b|onExit|onEnter|tapAnywhere|visibleWhen|input\.confirm|`|\$\.|\bgoto\b|\bcall\b|slide\.timer|slide\.watch|chapter\.watch|\[\w+\]|\bsetFlag\b|\bcompleteChapter\b|\bgiveItem\b|\bsetVar\b|\[\]/;

const NONE = { reads: [], writes: [] };
const name = (id: string): string => `Slide «${id}»`;

/** O painel como o editor monta: achados do verificador + integridade com link pendurado como aviso. */
function panel(b: Built, tables: Record<string, unknown> = {}): { raw: VerifyIssue[]; findings: Finding[] } {
  const r = verifyProject(b.project, b.sections, { scriptVars: NONE, tables: tables as never });
  const integrity = checkProjectIntegrity(b.project, b.sections, { danglingSeverity: 'warning' });
  const ids = new Set(b.sections.flatMap((s) => s.slides.map((x) => x.id)));
  const findings = findingsFrom(
    {
      issues: r.issues,
      integrity,
      chapters: [],
      slides: ids.size,
      missing: 0,
      ms: { build: 0, verify: 0, integrity: 0 },
    },
    (id) => ids.has(id),
    name,
  );
  return { raw: r.issues, findings };
}

const generic = (code: FindingCode): string => `${FINDING_TEXT[code].title}.`;

describe('painel Verificar Jogo — os achados da L03 em pt-BR', () => {
  it('cada um dos 17 códigos sai com frase própria, sem jargão (o kitchen sink da F6 pelo verificador de verdade)', () => {
    const k = logicKitchenSink();
    const { raw, findings } = panel(k.built, k.tables);
    for (const code of L03_CODES) {
      const mine = findings.filter((f) => f.code === code);
      expect(mine.length, code).toBeGreaterThan(0);
      for (const f of mine) {
        expect(f.message, code).not.toBe(generic(code));
        expect(f.message, `${code}: ${f.message}`).not.toMatch(JARGON);
        expect(raw.map((i) => i.message)).not.toContain(f.message);
      }
    }
  });

  it('variável que não existe num temporizador, numa regra do slide e numa Regra do Capítulo: o nome e o lugar (o capítulo pelo nome)', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', {
              objects: [button('a.s1/2', [go('a.s2')])],
              timers: [{ id: 't1', afterMs: 500, when: 'Fantasma1 > 0', actions: [go('a.s2')] }],
              watches: [
                { id: 'w1', vars: ['n'], actions: [{ do: 'if', cond: 'Fantasma2 > 0', then: [go('a.s2')] }] },
                { id: 'w2', when: 'visible("a.s1/99")', actions: [go('a.s2')] },
              ],
            }),
            slide('a.s2', {
              objects: [button('a.s2/2', [go('a.s1'), { do: 'setVar', name: 'n', op: 'add', value: '1' }])],
            }),
          ],
          watches: [
            { id: 'cw1', when: 'Fantasma3 > 0', actions: [go('a.s2')] },
            { id: 'cw2', when: '1 > 2', actions: [go('a.s2')] },
          ],
        },
      ],
      { variables: LOGIC_VARS },
    );
    b.project.chapters[0]!.title = 'Parte 1';
    const { findings } = panel(b);
    const text = (code: FindingCode): [string | undefined, string][] =>
      findings.filter((f) => f.code === code).map((f) => [f.slide, f.message]);
    expect(text('logic.varUndeclared')).toEqual([
      [
        undefined,
        'Usa a variável "Fantasma3", que não existe (numa Regra do Capítulo «Parte 1»): crie em Jogo › Variáveis ou corrija o nome.',
      ],
      [
        'a.s1',
        'Usa a variável "Fantasma1", que não existe (num temporizador do slide): crie em Jogo › Variáveis ou corrija o nome.',
      ],
      [
        'a.s1',
        'Usa a variável "Fantasma2", que não existe (numa regra do slide): crie em Jogo › Variáveis ou corrija o nome.',
      ],
    ]);
    expect(text('logic.conditionConstant')).toEqual([
      [
        undefined,
        'A condição "1 > 2" (numa Regra do Capítulo «Parte 1») é sempre falsa: só tem valores fixos — a regra nunca dispara.',
      ],
    ]);
    // código antigo (frase do E13) vindo de um lugar novo: o objeto citado aparece (antes: a frase geral)
    expect(text('expr.unknownRef')).toEqual([
      ['a.s1', 'A condição "a.s1/99 está visível" cita um objeto que não existe em nenhum slide.'],
    ]);
    for (const f of findings) expect(f.message, `${f.code}: ${f.message}`).not.toMatch(JARGON);
  });

  it('valor inicial de lista e de texto em palavras; conquista e capítulo concluído no "Ao Entrar" do HUD', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', {
              objects: [
                button('a.s1/2', [go('a.s2', { when: 'has(Itens, "chave")' })]),
                shape('a.s1/3', { x: 700, y: 0, w: 60, h: 60, visibleWhen: 'Nome != ""' }),
              ],
            }),
            slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
            hudSlide('a.s9', [], {
              onEnter: [{ do: 'setFlag', name: 'viu', value: 'true' }, { do: 'completeChapter' }],
            }),
          ],
          hud: 'a.s9',
        },
      ],
      { variables: [...LOGIC_VARS, { name: 'Nome', type: 'string', initial: '', scope: 'series' }] },
    );
    const { findings } = panel(b);
    const msgs = (code: FindingCode): string[] => findings.filter((f) => f.code === code).map((f) => f.message);
    expect(msgs('logic.varNeverWritten')).toEqual(
      expect.arrayContaining([
        'A variável "Itens" é usada, mas nada muda o valor dela: a lista fica sempre vazia.',
        'A variável "Nome" é usada, mas nada muda o valor dela: o texto fica sempre vazio.',
      ]),
    );
    expect(msgs('logic.hudOnEnterWrites')).toEqual([
      '"Ao Entrar no Slide" do HUD muda o jogo (marcar conquista, marcar capítulo concluído) e roda toda vez que o HUD aparece, inclusive ao carregar um jogo salvo: tire essas ações e use o valor inicial da variável (Jogo › Variáveis).',
    ]);
  });

  it('"Ir para" de Regra do Capítulo para um slide apagado aparece UMA vez (o do verificador; W13 onda 1, Pedido 9a da L03)', () => {
    const b = build(
      [
        {
          id: 'a',
          slides: [
            slide('a.s1', { objects: [button('a.s1/2', [go('a.s2')])] }),
            slide('a.s2', { objects: [button('a.s2/2', [go('a.s1')])] }),
          ],
          watches: [{ id: 'cw1', when: 'n > 2', actions: [go('a.s96')] }],
        },
      ],
      { variables: LOGIC_VARS },
    );
    const integrity = checkProjectIntegrity(b.project, b.sections, { danglingSeverity: 'warning' });
    // a integridade também acusa (o caminho é o da Regra do Capítulo) — o painel não repete
    expect(
      integrity.some((i) => i.message === 'slide inexistente: a.s96' && i.path.includes('chapter.watch:cw1')),
    ).toBe(true);
    const { findings } = panel(b);
    const dead = findings.filter((f) => f.message.includes('a.s96') || f.code === 'flow.deadLink');
    expect(dead.map((f) => f.code)).toEqual(['flow.deadLink']);
    expect(findings.filter((f) => f.code === 'project.notice')).toEqual([]);
  });
});
