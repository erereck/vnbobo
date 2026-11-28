/**
 * F6 (W13 onda 2, Pedido 1 da L07): o NOME DO LOCAL de um Ponto de save (`SaveAction.label` → `SaveData.label`) aparece
 * na lista de saves no lugar da seção — o rótulo gravado que não é o padrão do runtime (o título da seção do slide, ou o
 * do capítulo para seção sem título). Os casos da W7 (`w7.test.ts`) continuam valendo. Projeto SINTÉTICO.
 */
import { describe, expect, it } from 'vitest';
import { saveLabel, type LabelProject } from '../src/ui.ts';

describe('nome do local no save (Ponto de save — F6)', () => {
  const series: LabelProject = {
    chapters: [
      { id: 'menu', title: 'Menu', kind: 'launcher', sections: [{ title: 'Parte 1', slides: ['m.1'] }] },
      {
        id: 'ep1',
        title: 'Episódio 1',
        sections: [{ title: 'Prólogo', slides: ['a.1'] }, { slides: ['a.2'] }],
      },
      { id: 'ep2', title: 'Episódio 2', sections: [{ title: 'Cidade', slides: ['b.1'] }] },
    ],
  };
  it('série: o capítulo e o NOME DO LOCAL; o rótulo padrão (a seção ou o capítulo) continua o de sempre', () => {
    expect(saveLabel(series, { slideId: 'a.1', label: 'Parque' })).toBe('Episódio 1 · Parque');
    expect(saveLabel(series, { slideId: 'a.1', label: 'Prólogo' })).toBe('Episódio 1 · Prólogo');
    expect(saveLabel(series, { slideId: 'a.2', label: 'Episódio 1' })).toBe('Episódio 1');
    expect(saveLabel(series, { slideId: 'a.2', label: 'Cassino' })).toBe('Episódio 1 · Cassino');
    expect(saveLabel(series, { slideId: 'b.1', label: 'Cidade' })).toBe('Episódio 2 · Cidade');
  });
  it('jogo de um capítulo e o launcher: o nome do local sozinho', () => {
    const one: LabelProject = {
      chapters: [{ id: 'c', title: 'Capítulo 1', sections: [{ title: 'Principal', slides: ['s'] }] }],
    };
    expect(saveLabel(one, { slideId: 's', label: 'Parque' })).toBe('Parque');
    expect(saveLabel(one, { slideId: 's', label: 'Principal' })).toBe('Principal');
    expect(saveLabel(series, { slideId: 'm.1', label: 'Sala de espera' })).toBe('Sala de espera');
  });
});
