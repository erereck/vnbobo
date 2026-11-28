/**
 * W9, fim da onda 2 (pedido 3 da V07a, encaminhado à V07 e aplicado pelo arquiteto): um alvo de toque com um objeto
 * OCULTO na cadeia (ele ou um grupo acima) que o MUNDO nunca mostra não é alvo — o `hidden` base só sai pelo mundo
 * (FORMATO §6). O que o mundo alcança: ações por ID, pela linhagem (`aliases`) ou pela identidade e
 * `visible()`/`textOf()` (`collectWorldTargets`), em qualquer slide e nos layouts. Num slide com MÓDULO (minigame) ou
 * desafio, o módulo mexe nos objetos (`ObjectApi.visible`): todo oculto conta (os botões da loja do baralho do SUB).
 */
import type { Action, GroupObject, SceneObject, ShapeObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { verifyProject, type VerifyIssue } from '../src/index.ts';
import { build, button, go, shape, slide } from './build.ts';

const small = (extra: Partial<ShapeObject> = {}): ShapeObject =>
  shape('a.s1/2', { x: 400, y: 260, w: 20, h: 12, ui: true, on: { click: [go('a.s1')] }, ...extra });
/** Pintado POR CIMA do alvo: impede a ampliação (o alvo pequeno vira achado quando aparece). */
const blocker = (): ShapeObject => shape('a.s1/3', { x: 380, y: 240, w: 30, h: 30 });

function smallTargets(slides: Slide[]): VerifyIssue[] {
  const b = build([{ id: 'a', slides }]);
  return verifyProject(b.project, b.sections, { now: () => new Date(0) }).issues.filter(
    (i) => i.code === 'touch.smallTarget',
  );
}
const show = (targets: (string | { identity: string })[]): Action => ({ do: 'show', targets }) as Action;
/** Outro slide com um botão que faz `actions` (o mundo é do projeto inteiro). */
const elsewhere = (actions: Action[]): Slide => slide('a.s2', { objects: [button('a.s2/2', actions)] });

describe('touch.smallTarget × oculto que o mundo não alcança', () => {
  it('visível: o alvo pequeno bloqueado é achado (a regra de sempre)', () => {
    expect(smallTargets([slide('a.s1', { objects: [small(), blocker()] })])).toHaveLength(1);
  });

  it('OCULTO e nada no projeto o mostra: não é alvo (nunca aparece)', () => {
    expect(
      smallTargets([slide('a.s1', { objects: [small({ hidden: true }), blocker()] }), elsewhere([go('a.s1')])]),
    ).toEqual([]);
  });

  it('oculto que o mundo mostra — pelo ID, pela identidade ou pela linhagem — continua alvo', () => {
    const byId = [slide('a.s1', { objects: [small({ hidden: true }), blocker()] }), elsewhere([show(['a.s1/2'])])];
    expect(smallTargets(byId)).toHaveLength(1);
    const byIdentity = [
      slide('a.s1', { objects: [small({ hidden: true, identity: 'a:botao' }), blocker()] }),
      elsewhere([show([{ identity: 'a:botao' }])]),
    ];
    expect(smallTargets(byIdentity)).toHaveLength(1);
    // a cópia desvinculada (aliases) segue o mundo gravado no ID do original
    const byAlias = [
      slide('a.s1', { objects: [small({ hidden: true, aliases: ['a.s9/2'] }), blocker()] }),
      elsewhere([show(['a.s9/2'])]),
    ];
    expect(smallTargets(byAlias)).toHaveLength(1);
  });

  it('GRUPO oculto acima do alvo: sem mundo, não é alvo; o mundo mostrando o grupo, é', () => {
    // grupo do tamanho do palco (os filhos ficam nas coordenadas do palco)
    const inGroup = (): GroupObject => ({
      id: 'a.s1/4',
      name: 'g',
      kind: 'group',
      x: 0,
      y: 0,
      w: 960,
      h: 540,
      hidden: true,
      children: [small({ id: 'a.s1/5' }) as SceneObject],
    });
    const cover = shape('a.s1/6', { x: 380, y: 240, w: 30, h: 30 });
    expect(smallTargets([slide('a.s1', { objects: [inGroup(), cover] })])).toEqual([]);
    expect(smallTargets([slide('a.s1', { objects: [inGroup(), cover] }), elsewhere([show(['a.s1/4'])])])).toHaveLength(
      1,
    );
  });

  it('slide com MÓDULO: o módulo pode mostrar qualquer objeto — o oculto continua alvo', () => {
    const s = slide('a.s1', { objects: [small({ hidden: true }), blocker()], module: { module: 'deck' } });
    expect(smallTargets([s])).toHaveLength(1);
  });
});
