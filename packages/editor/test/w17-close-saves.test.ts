// @vitest-environment node
/**
 * W17 — fechamento (arquiteto de plantão), pedido do grupo player ao dono do Publicar (codigo-03, secundário): o
 * `savesImpact` conta a troca de TIPO de uma variável como mudança que afeta os saves (o runtime agora converte o valor
 * salvo para o tipo novo — o que não converte volta ao inicial —, e a nota do Publicar conta isso ao autor). O tipo
 * vem do `project.json` PUBLICADO (o que o Publicar já lê da pasta do site); não precisou de campo novo no manifesto.
 */
import { describe, expect, it } from 'vitest';
import { contentIdsOf, savesWhyText, savesImpact } from '../src/publish/saves.ts';

const project = (contentVersion: number, vars: [string, string][]) => ({
  contentVersion,
  variables: vars.map(([name, type]) => ({ name, type, initial: type === 'number' ? 0 : '', scope: 'series' })),
});
const sections = [{ slides: [{ id: 'a.s1', objects: [{ id: 'a.s1/1' }] }] }];

describe('W17 codigo-03 — troca de tipo de variável no Publicar', () => {
  it('contentIdsOf lê o tipo de cada variável do project.json', () => {
    const ids = contentIdsOf(
      project(1, [
        ['pontos', 'number'],
        ['nome', 'string'],
      ]),
      sections,
    );
    expect([...(ids.variableTypes ?? [])]).toEqual([
      ['pontos', 'number'],
      ['nome', 'string'],
    ]);
  });

  it('o MESMO nome com outro tipo afeta os saves: sobe a versão e a nota diz quais variáveis mudaram de tipo', () => {
    const pub = contentIdsOf(
      project(2, [
        ['pontos', 'string'],
        ['nome', 'string'],
      ]),
      sections,
    );
    const now = contentIdsOf(
      project(2, [
        ['pontos', 'number'],
        ['nome', 'string'],
      ]),
      sections,
    );
    const r = savesImpact(pub, now);
    expect(r).toMatchObject({
      affectsSaves: true,
      needsBump: true,
      targetVersion: 3,
      retypedVariables: ['pontos'],
      removedVariables: [],
    });
    expect(savesWhyText(r)).toBe(
      'a variável pontos mudou de tipo (o save converte o valor; o que não converte volta ao valor inicial) desde a última publicação (os saves dos jogadores continuam abrindo)',
    );
  });

  it('saiu uma e outra mudou de tipo: as duas na frase; sem mudança: nada (a frase de antes continua igual)', () => {
    const pub = contentIdsOf(
      project(1, [
        ['pontos', 'string'],
        ['cards', 'list'],
      ]),
      sections,
    );
    const both = savesImpact(pub, contentIdsOf(project(1, [['pontos', 'boolean']]), sections));
    expect(savesWhyText(both)).toBe(
      'saíram variável(is) cards; a variável pontos mudou de tipo (o save converte o valor; o que não converte volta ao valor inicial) desde a última publicação (os saves dos jogadores continuam abrindo)',
    );
    const same = savesImpact(
      pub,
      contentIdsOf(
        project(1, [
          ['pontos', 'string'],
          ['cards', 'list'],
        ]),
        sections,
      ),
    );
    expect(same).toMatchObject({ affectsSaves: false, needsBump: false });
    expect(same.retypedVariables).toBeUndefined();
    const onlyGone = savesImpact(pub, contentIdsOf(project(1, [['pontos', 'string']]), sections));
    expect(savesWhyText(onlyGone)).toBe(
      'saíram variável(is) cards desde a última publicação (os saves dos jogadores continuam abrindo)',
    );
  });

  it('publicado sem o tipo (JSON sem `type`) ou variável renomeada: não conta como troca de tipo', () => {
    const noType = contentIdsOf({ contentVersion: 1, variables: [{ name: 'pontos' }] }, sections);
    expect(savesImpact(noType, contentIdsOf(project(1, [['pontos', 'number']]), sections))).toMatchObject({
      affectsSaves: false,
    });
    const renamed = savesImpact(
      contentIdsOf(project(1, [['ouro', 'number']]), sections),
      contentIdsOf(project(1, [['moedas', 'string']]), sections),
    );
    expect(renamed.retypedVariables).toBeUndefined();
    expect(renamed.removedVariables).toEqual(['ouro']);
  });
});
