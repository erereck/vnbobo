// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fitScale } from '../src/canvas/fit.ts';
import { objectBounds, objectCorners, pickObject } from '../src/canvas/pick.ts';
import { fixtureDoc } from './support.ts';

describe('clique no palco (pickObject)', () => {
  const s257 = fixtureDoc().slides['demo.s257']!;

  it('o 1º clique pega o GRUPO; o 2º, com o grupo selecionado, o filho', () => {
    // centro do grupo "Next" (880,470 40×30); o filho está girado 90° e espelhado
    expect(pickObject(s257.objects, 900, 485)).toBe('demo.s257/7');
    expect(pickObject(s257.objects, 900, 485, { enter: 'demo.s257/7' })).toBe('demo.s257/8');
    // com o filho selecionado, clicar nele de novo continua nele
    expect(pickObject(s257.objects, 900, 485, { enter: 'demo.s257/8' })).toBe('demo.s257/8');
  });

  it('o de cima vence; oculto não é clicável (a não ser com includeHidden); fora = null', () => {
    expect(pickObject(s257.objects, 100, 450)).toBe('demo.s257/5');
    expect(pickObject(s257.objects, 50, 40)).toBeNull(); // "Forma livre" está oculta
    expect(pickObject(s257.objects, 50, 40, { includeHidden: true })).toBe('demo.s257/9');
    expect(pickObject(s257.objects, 500, 100)).toBeNull();
  });

  it('caixa do filho girado: os cantos giram com ele (convenção FORMATO §2.2)', () => {
    const b = objectBounds(s257.objects, 'demo.s257/8')!;
    // 30×40 girado 90° → 40×30, coincide com a caixa do grupo
    expect(b.x).toBeCloseTo(880, 6);
    expect(b.y).toBeCloseTo(470, 6);
    expect(b.w).toBeCloseTo(40, 6);
    expect(b.h).toBeCloseTo(30, 6);
    expect(objectCorners(s257.objects, 'demo.s257/8')).toHaveLength(4);
    expect(objectCorners(s257.objects, 'nada/1')).toBeNull();
  });

  it('Ajustar à janela: o slide inteiro cabe com a margem', () => {
    expect(fitScale(1048, 588, { w: 960, h: 540 }, 24)).toBeCloseTo(1, 6);
    expect(fitScale(0, 0, { w: 960, h: 540 })).toBe(0.5);
  });
});
