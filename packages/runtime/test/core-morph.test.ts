/**
 * T07 — casamento do Morph (FORMATO §7.4): sameId > identity > !!nome > nome+conteúdo >
 * conteúdo; grupos como unidade; invisíveis ignorados.
 */
import type { ImageObject, SceneObject } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { morphContentKey, planMorph } from '../src/core/index.ts';
import { IMG, IMG2, shape, slideWith, textShape } from './core-support.ts';

const image = (id: string, asset: string, extra: Partial<ImageObject> = {}): ImageObject => ({
  id,
  name: extra.name ?? id,
  kind: 'image',
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  image: { asset },
  ...extra,
});

const all = (): boolean => true;

describe('planMorph', () => {
  it('cada regra, na ordem de prioridade', () => {
    const from = slideWith('a.s1', [
      shape('x.s1/1'), // mesmo ID no slide novo (F5: herdado)
      shape('a.s1/2', { identity: 'npc', name: 'Velho' }),
      shape('a.s1/3', { name: '!!Carta' }),
      textShape('a.s1/4', 'Olá', { name: 'Fala' }),
      image('a.s1/5', IMG, { name: 'Fundo' }),
      image('a.s1/6', IMG2, { name: 'Sobra' }),
    ]);
    const to = slideWith('a.s2', [
      image('a.s2/15', IMG, { name: 'OutroNome' }), // só conteúdo
      textShape('a.s2/14', 'Olá', { name: 'Fala' }), // nome + conteúdo
      shape('a.s2/13', { name: '!!Carta', fill: { type: 'solid', color: '#000000' } }), // !! mesmo com conteúdo diferente
      shape('a.s2/12', { identity: 'npc', name: 'Novo', x: 500 }),
      shape('x.s1/1', { x: 300 }),
      textShape('a.s2/16', 'Nova fala'),
    ]);
    const plan = planMorph(from, to, all);
    expect(plan.pairs).toEqual([
      { from: 'a.s1/5', to: 'a.s2/15', rule: 'content' },
      { from: 'a.s1/4', to: 'a.s2/14', rule: 'nameAndContent' },
      { from: 'a.s1/3', to: 'a.s2/13', rule: 'forcedName' },
      { from: 'a.s1/2', to: 'a.s2/12', rule: 'identity' },
      { from: 'x.s1/1', to: 'x.s1/1', rule: 'sameId' },
    ]);
    expect(plan.fadeOut).toEqual(['a.s1/6']);
    expect(plan.fadeIn).toEqual(['a.s2/16']);
  });

  it('regra forte não é roubada por regra fraca (passadas globais); cada objeto casa uma vez', () => {
    // o 1º objeto novo casaria por conteúdo com o antigo que pertence, por identidade, ao 2º
    const from = slideWith('a.s1', [image('a.s1/1', IMG, { identity: 'heroi' }), image('a.s1/2', IMG)]);
    const to = slideWith('a.s2', [image('a.s2/1', IMG), image('a.s2/2', IMG, { identity: 'heroi' })]);
    expect(planMorph(from, to, all).pairs).toEqual([
      { from: 'a.s1/2', to: 'a.s2/1', rule: 'content' },
      { from: 'a.s1/1', to: 'a.s2/2', rule: 'identity' },
    ]);
    const dup = planMorph(
      slideWith('a.s1', [image('a.s1/1', IMG)]),
      slideWith('a.s2', [image('a.s2/1', IMG), image('a.s2/2', IMG)]),
      all,
    );
    expect(dup.pairs).toHaveLength(1);
    expect(dup.fadeIn).toEqual(['a.s2/2']);
  });

  it('nome + conteúdo e conteúdo exigem o mesmo kind; hotspot não tem conteúdo', () => {
    const from = slideWith('a.s1', [
      textShape('a.s1/1', 'X', { name: 'A' }),
      { id: 'a.s1/2', name: 'H', kind: 'hotspot', x: 0, y: 0, w: 1, h: 1 },
    ]);
    const to = slideWith('a.s2', [
      { id: 'a.s2/1', name: 'A', kind: 'control', x: 0, y: 0, w: 1, h: 1, control: { type: 'label', text: 'X' } },
      { id: 'a.s2/2', name: 'H', kind: 'hotspot', x: 0, y: 0, w: 1, h: 1 },
    ]);
    const plan = planMorph(from, to, all);
    expect(plan.pairs).toEqual([]);
  });

  it('grupos casam como unidade (os filhos não entram no plano); invisíveis são ignorados', () => {
    const group = (id: string, child: string, x: number): SceneObject => ({
      id,
      name: 'Grupo',
      kind: 'group',
      x,
      y: 0,
      w: 50,
      h: 50,
      children: [image(child, IMG)],
    });
    const from = slideWith('a.s1', [group('a.s1/1', 'a.s1/2', 0), shape('a.s1/3', { identity: 'npc' })]);
    const to = slideWith('a.s2', [group('a.s2/1', 'a.s2/2', 100), shape('a.s2/3', { identity: 'npc' })]);
    expect(planMorph(from, to, all).pairs).toEqual([
      { from: 'a.s1/1', to: 'a.s2/1', rule: 'nameAndContent' },
      { from: 'a.s1/3', to: 'a.s2/3', rule: 'identity' },
    ]);
    // o NPC escondido pelo mundo no slide antigo não casa nem faz fade
    const hidden = planMorph(from, to, (id) => id !== 'a.s1/3');
    expect(hidden.pairs.map((p) => p.rule)).toEqual(['nameAndContent']);
    expect(hidden.fadeOut).toEqual([]);
    expect(hidden.fadeIn).toEqual(['a.s2/3']);
    expect(morphContentKey(group('g', 'c', 0))).toBe(`group:[img:${IMG}:null]`);
  });

  it('o conteúdo de um grupo não depende da ORDEM dos filhos (reordenar dentro do grupo não esmaece — pedido 1 do E10)', () => {
    const twoKids = (id: string, kids: readonly SceneObject[]): SceneObject => ({
      id,
      name: id.endsWith('1') ? 'Carro' : 'Outro nome',
      kind: 'group',
      x: 0,
      y: 0,
      w: 50,
      h: 50,
      children: [...kids],
    });
    const a = twoKids('a.s1/1', [image('a.s1/2', IMG), image('a.s1/3', IMG2)]);
    const b = twoKids('a.s2/9', [image('a.s2/3', IMG2), image('a.s2/2', IMG)]); // mesmas peças, ordem trocada
    expect(morphContentKey(a)).toBe(morphContentKey(b));
    expect(planMorph(slideWith('a.s1', [a]), slideWith('a.s2', [b]), all).pairs).toEqual([
      { from: 'a.s1/1', to: 'a.s2/9', rule: 'content' },
    ]);
    // peças diferentes continuam sem casar
    const c = twoKids('a.s2/9', [image('a.s2/3', IMG2), image('a.s2/2', IMG2)]);
    expect(morphContentKey(a)).not.toBe(morphContentKey(c));
  });
});
