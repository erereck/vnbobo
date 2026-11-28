/**
 * LOJA de cartas — testes da G1 (dona deste arquivo): a regra PURA da compra (`shop/rules.ts`) e o
 * módulo `shop` sozinho no hospedeiro falso (slide sintético com os nomes do PauseCore; cartas e preços
 * inventados — CLAUDE.md #3). A loja como MODO do deck na pausa está em `deck.test.ts`.
 */
import type { JsonValue } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { MODULE } from '../src/shop/index.ts';
import { buyCard } from '../src/shop/rules.ts';
import { readShop } from '../src/battle/cards.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

const SHOP_CARDS: Record<string, JsonValue> = {
  Maca: { Tipo: 'Cura', Poder: 15, Desc: 'fruta', image: 'img-maca' },
  Taxa: { Tipo: 'Normal', Poder: 14, Desc: 'boleto', image: 'img-taxa' },
  Raio: { Tipo: 'Eletrico', Poder: 22, Desc: 'zap', image: 'img-raio' },
  Faca: { Tipo: 'Normal', Poder: 15, Desc: 'corte', image: 'img-faca' },
  Bug: { Tipo: 'Eletrico', Poder: 5, Desc: 'erro', image: 'img-bug' },
  Pedra: { Tipo: 'Terrestre', Poder: 9, Desc: 'rocha', image: 'img-pedra' },
  Gelo: { Tipo: 'Gelo', Poder: 8, Desc: 'frio', image: 'img-gelo' },
  Vento: { Tipo: 'Normal', Poder: 7, Desc: 'sopro', image: 'img-vento' },
};
const SHOP_TABLE: JsonValue = [
  { name: 'Maca', price: 500 },
  { name: 'Taxa', price: 400 },
  { name: 'Raio', price: 666 },
  { name: 'Faca', price: 350 },
  { name: 'Bug', price: 200 },
];
const SHOP_TYPES: Record<string, JsonValue> = Object.fromEntries(
  ['Cura', 'Normal', 'Eletrico', 'Terrestre'].map((t) => [t, { image: `tipo-${t}` }]),
);

/** `Compra1..5` do PauseCore (imagem, tipo, nome, descrição, preço `Valor`, nome escondido). */
function shopObjects(): FakeObjectSpec[] {
  const item = (i: number): FakeObjectSpec => {
    const x = 163 + (i - 1) * 131;
    return {
      name: `Compra${i}`,
      x,
      y: 171,
      w: 110,
      h: 193,
      hidden: true,
      children: [
        { name: 'Base', x, y: 188, w: 100, h: 176, hidden: true },
        { name: 'Desc', x, y: 310, w: 100, h: 54, hidden: true, text: 'velha' },
        { name: 'Nome', x, y: 288, w: 100, h: 22, hidden: true, text: 'velho' },
        { name: 'Imagem', x, y: 188, w: 100, h: 100, hidden: true },
        { name: 'Tipo', x: x + 4, y: 193, w: 20, h: 20, hidden: true },
        { name: 'Valor', x: x + 56, y: 164, w: 46, h: 46, hidden: true, text: '0' },
        { name: `Compra${i}`, x, y: 187, w: 100, h: 177, hidden: true, text: 'velho' },
      ],
    };
  };
  return [
    { name: 'Opaco', x: 0, y: 0, w: 960, h: 540, hidden: true },
    { name: 'SairLoja', x: 32, y: 29, w: 42, h: 42, hidden: true, text: '⏴' },
    { name: 'OpacoLoja', x: 0, y: 141, w: 960, h: 263, hidden: true },
    ...[1, 2, 3, 4, 5].map(item),
  ];
}

const hud = (): FakeObjectSpec => ({ name: 'Dinheiros', x: 751, y: 34, w: 177, h: 32, text: '0 C' });
const aviso = (): FakeObjectSpec => ({ name: 'Aviso', x: 299, y: 13, w: 362, h: 29, hidden: true, text: 'x' });

function startShop(
  vars: Record<string, JsonValue>,
  extra: { notice?: boolean; config?: Record<string, JsonValue> } = {},
): FakeHost {
  return startFakeModule(MODULE.module, {
    objects: [hud(), ...shopObjects(), ...(extra.notice === false ? [] : [aviso()])],
    tables: { loja: SHOP_TABLE, cartas: SHOP_CARDS, tipos: SHOP_TYPES },
    vars,
    config: extra.config ?? {},
  });
}

const child = (h: FakeHost, group: string, name: string) =>
  h.ctx
    .obj(group)
    .children()
    .find((c) => c.name === name)!;

describe('shop (G1) — regra pura da compra', () => {
  const rules = { max: 3, chargeDuplicate: true };
  const item = { name: 'Raio', price: 100 };

  it('dinheiro suficiente e deck < máximo → desconta e entra no FIM do deck', () => {
    expect(buyCard(150, ['a'], item, rules)).toEqual({
      result: 'bought',
      money: 50,
      deck: ['a', 'Raio'],
      charged: true,
    });
    // o preço exato basta (>=)
    expect(buyCard(100, [], item, rules).result).toBe('bought');
  });

  it('repetida: NÃO entra e cobra mesmo assim (chargeDuplicate, como o original); sem chargeDuplicate não cobra', () => {
    expect(buyCard(150, ['Raio'], item, rules)).toEqual({
      result: 'duplicate',
      money: 50,
      deck: ['Raio'],
      charged: true,
    });
    expect(buyCard(150, ['Raio'], item, { ...rules, chargeDuplicate: false })).toEqual({
      result: 'duplicate',
      money: 150,
      deck: ['Raio'],
      charged: false,
    });
  });

  it('sem dinheiro → aviso e nada muda; deck cheio → aviso e nada muda (ordem do VBA: dinheiro primeiro)', () => {
    expect(buyCard(99, ['a'], item, rules)).toEqual({ result: 'noMoney', money: 99, deck: ['a'], charged: false });
    expect(buyCard(500, ['a', 'b', 'c'], item, rules)).toEqual({
      result: 'deckFull',
      money: 500,
      deck: ['a', 'b', 'c'],
      charged: false,
    });
    // sem dinheiro E deck cheio → "sem dinheiro" (o VBA testa o dinheiro antes)
    expect(buyCard(10, ['a', 'b', 'c'], item, rules).result).toBe('noMoney');
    // repetida com o deck cheio: o VBA só chegava ao DarCarta com deck < 7 → "deck cheio", sem cobrar
    expect(buyCard(500, ['Raio', 'b', 'c'], item, rules).result).toBe('deckFull');
  });

  it('tabela da loja: `[{ name, price }]` e a forma do .lab `[nome, preço]`', () => {
    expect(readShop(SHOP_TABLE).map((i) => `${i.name}:${i.price}`)).toEqual([
      'Maca:500',
      'Taxa:400',
      'Raio:666',
      'Faca:350',
      'Bug:200',
    ]);
    expect(readShop([['A', 5], ['B', '7'], ['x'], 3])).toEqual([
      { name: 'A', price: 5 },
      { name: 'B', price: 7 },
    ]);
  });
});

describe('shop (G1) — módulo sozinho (hospedeiro falso)', () => {
  it('5 itens da tabela nos slots Compra1..5 (imagem, tipo, nome, descrição, preço) e o HUD de dinheiro', () => {
    const h = startShop({ Dinheiro: 1000, cards: ['Pedra'] });
    h.frame();
    for (let i = 1; i <= 5; i++) expect(h.state(`Compra${i}`).visible).toBe(true);
    expect(h.state(child(h, 'Compra1', 'Imagem')).image).toBe('img-maca');
    expect(h.state(child(h, 'Compra1', 'Tipo')).image).toBe('tipo-Cura');
    expect(child(h, 'Compra3', 'Nome').text).toBe('Raio');
    expect(child(h, 'Compra3', 'Desc').text).toBe('zap');
    expect(child(h, 'Compra3', 'Valor').text).toBe('666');
    expect(child(h, 'Compra5', 'Compra5').text).toBe('Bug');
    expect(h.state(child(h, 'Compra2', 'Valor')).visible).toBe(true);
    for (const n of ['Opaco', 'OpacoLoja', 'SairLoja']) expect(h.state(n).visible, n).toBe(true);
    expect(h.state('Dinheiros').text).toBe('1000 C');
  });

  it('comprar: desconta, entra no deck e o HUD atualiza NA HORA; repetida cobra com o aviso; sem dinheiro avisa', () => {
    const h = startShop({ Dinheiro: 1000, cards: ['Pedra'] });
    h.frame();
    h.tapObject('Compra4', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(650);
    expect(h.vars['cards']).toEqual(['Pedra', 'Faca']);
    expect(h.state('Dinheiros').text).toBe('650 C');
    expect(h.state('Aviso').visible).toBe(true);
    expect(h.state('Aviso').text).toContain('Faca');
    // a loja sozinha continua aberta para mais compras
    expect(h.state('Compra1').visible).toBe(true);
    h.tapObject('Compra4', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(300);
    expect(h.vars['cards']).toEqual(['Pedra', 'Faca']);
    expect(h.state('Aviso').text).toMatch(/já tem/);
    h.tapObject('Compra3', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(300);
    expect(h.state('Aviso').text).toMatch(/insuficiente/i);
    expect(h.state('Dinheiros').text).toBe('300 C');
    // o aviso some sozinho
    h.advance(3);
    expect(h.state('Aviso').visible).toBe(false);
  });

  it('deck cheio (máximo) → aviso e nada muda', () => {
    const full = ['Maca', 'Taxa', 'Raio', 'Faca', 'Pedra', 'Gelo', 'Vento'];
    const h = startShop({ Dinheiro: 1000, cards: full });
    h.frame();
    h.tapObject('Compra5', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(1000);
    expect(h.vars['cards']).toEqual(full);
    expect(h.state('Aviso').text).toMatch(/cheio/);
  });

  it('o máximo conta só as cartas JOGÁVEIS (as da tabela, as que a pausa mostra e a batalha usa); as de fora ficam na variável', () => {
    // 6 jogáveis + 1 fora da tabela (save de outra versão): a pausa mostra 6, então ainda cabe uma
    const six = ['Maca', 'Taxa', 'Raio', 'Faca', 'Pedra', 'Gelo'];
    const h = startShop({ Dinheiro: 1000, cards: [...six.slice(0, 3), 'Fantasma', ...six.slice(3)] });
    h.frame();
    h.tapObject('Compra5', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(800);
    expect(h.vars['cards']).toEqual([...six.slice(0, 3), 'Fantasma', ...six.slice(3), 'Bug']);
    // agora são 7 jogáveis: cheio, nada cobrado
    h.advance(3);
    h.tapObject('Compra2', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(800);
    expect((h.vars['cards'] as string[]).length).toBe(8);
    expect(h.state('Aviso').text).toMatch(/cheio/);
  });

  it('sair (SairLoja ou a ação cancel) fecha a loja e termina com go.win()', () => {
    const h = startShop({ Dinheiro: 0, cards: [] });
    h.frame();
    h.tapObject('SairLoja', true);
    h.frame();
    expect(h.outcome).toBe('win');
    expect(h.state('Compra1').visible).toBe(false);
    expect(h.state('Opaco').visible).toBe(false);
    const k = startShop({ Dinheiro: 0, cards: [] });
    k.frame();
    k.tapAction('cancel');
    k.frame();
    expect(k.outcome).toBe('win');
  });

  it('num slide, o toque que FECHA a pausa (⏵, no mesmo lugar do ⏴ SairLoja no SUB) não fecha a loja', () => {
    // o quadro em que a pausa fecha: o runtime chama o tick com dt > 0, o relógio do jogo parado e o toque do ⏵
    // (medido no Edge na batalha). O falso não tem pausa: o relógio do jogo (`ctx.elapsed`) é congelado só nele.
    const h = startShop({ Dinheiro: 1000, cards: [] });
    h.frame();
    const real = h.ctx.elapsed.bind(h.ctx);
    const frozen = real();
    h.ctx.elapsed = () => frozen;
    try {
      h.tapObject('SairLoja', true);
      h.frame();
    } finally {
      h.ctx.elapsed = real;
    }
    h.advance(0.1);
    expect(h.ended).toBe(false);
    expect(h.state('Compra1').visible).toBe(true);
    // o toque seguinte (com o jogo andando) vale
    h.tapObject('Compra1', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(500);
    h.tapObject('SairLoja', true);
    h.frame();
    expect(h.outcome).toBe('win');
  });

  it('sem objeto Aviso: o aviso vai para o toast; textos e chargeDuplicate vêm da configuração', () => {
    const h = startShop(
      { Dinheiro: 1000, cards: ['Bug'] },
      { notice: false, config: { chargeDuplicate: false, messages: { duplicate: 'repetida: {card}' } } },
    );
    h.frame();
    h.tapObject('Compra5', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(1000);
    expect(h.toasts).toEqual(['repetida: Bug']);
  });

  it("W18 fechamento (o mesmo do MAL-01): o NOME da carta com $& / $' / $$ entra LITERAL no aviso", () => {
    for (const name of ['Ca$&ta', "Ca$'ta", 'Ca$`ta', 'Ca$$ta']) {
      const h = startFakeModule(MODULE.module, {
        objects: [hud(), ...shopObjects()],
        tables: {
          loja: [{ name, price: 100 }],
          cartas: { [name]: { Tipo: 'Cura', Poder: 1, Desc: 'x', image: 'img-x' } },
          tipos: SHOP_TYPES,
        },
        vars: { Dinheiro: 1000, cards: [] },
        config: { messages: { bought: 'comprou: {card}!' } },
      });
      h.frame();
      h.tapObject('Compra1', true);
      h.frame();
      expect(h.vars['cards']).toEqual([name]);
      // antes: 'Ca$&ta' virava 'comprou: Ca{card}ta!' e "Ca$'ta", 'comprou: Ca!ta!'
      expect(h.toasts).toEqual([`comprou: ${name}!`]);
    }
  });
});

it('módulo shop registrado (dono G1)', () => {
  expect(MODULE.name).toBe('shop');
  expect(MODULE.owner).toBe('G1');
});
