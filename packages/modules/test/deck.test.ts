/**
 * DECK na pausa — testes da G1 (dona deste arquivo): a regra PURA de apagar (`deck/rules.ts`) e o módulo
 * `deck` (miniaturas, "Gerenciar Cartas", painel "apagar?", loja como modo) no hospedeiro falso sobre um
 * slide de pausa SINTÉTICO com os nomes do PauseCore/`Slide4.cls` (cartas inventadas — CLAUDE.md #3).
 */
import type { JsonValue } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { MODULE } from '../src/deck/index.ts';
import { removeCard } from '../src/deck/rules.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

const CARDS: Record<string, JsonValue> = Object.fromEntries(
  ['Pedra', 'Folha', 'Gota', 'Brasa', 'Vento', 'Gelo', 'Raio', 'Faca', 'Bug'].map((n, i) => [
    n,
    { Tipo: i % 2 ? 'Normal' : 'Cura', Poder: 5 + i, Desc: `desc ${n}`, image: `img-${n}` },
  ]),
);
const TYPES = { Normal: { image: 'tipo-Normal' }, Cura: { image: 'tipo-Cura' } };
const SHOP: JsonValue = [
  { name: 'Raio', price: 300 },
  { name: 'Faca', price: 200 },
  { name: 'Bug', price: 100 },
  { name: 'Pedra', price: 50 },
  { name: 'Vento', price: 999 },
];

const btn = (name: string, y: number, text: string): FakeObjectSpec => ({ name, x: 362, y, w: 236, h: 32, text });
const thumb = (i: number): FakeObjectSpec => {
  const x = 56 + (i - 1) * 125;
  return {
    name: `Carta${i}`,
    x,
    y: 401,
    w: 100,
    h: 100,
    hidden: true,
    children: [
      { name: 'Base', x, y: 401, w: 100, h: 100, hidden: i > 2 },
      { name: 'Imagem', x, y: 401, w: 100, h: 100, hidden: i > 2 },
      { name: 'Tipo', x: x + 4, y: 406, w: 20, h: 20, hidden: i > 2 },
    ],
  };
};
const full = (i: number): FakeObjectSpec => {
  const x = 56 + (i - 1) * 125;
  return {
    name: `Carta${i}b`,
    x,
    y: 324,
    w: 100,
    h: 177,
    hidden: true,
    children: [
      { name: 'Base', x, y: 325, w: 100, h: 176, hidden: true },
      { name: 'Desc', x, y: 447, w: 100, h: 54, hidden: true, text: 'velha' },
      { name: 'Nome', x, y: 425, w: 100, h: 22, hidden: true, text: 'velho' },
      { name: 'Imagem', x, y: 325, w: 100, h: 100, hidden: true },
      { name: 'Tipo', x: x + 4, y: 330, w: 20, h: 20, hidden: true },
      { name: `Carta${i}`, x, y: 324, w: 100, h: 177, hidden: true, text: 'velho' },
    ],
  };
};
const shopItem = (i: number): FakeObjectSpec => {
  const x = 163 + (i - 1) * 131;
  return {
    name: `Compra${i}`,
    x,
    y: 171,
    w: 110,
    h: 193,
    hidden: true,
    children: [
      { name: 'Nome', x, y: 288, w: 100, h: 22, hidden: true },
      { name: 'Imagem', x, y: 188, w: 100, h: 100, hidden: true },
      { name: 'Tipo', x: x + 4, y: 193, w: 20, h: 20, hidden: true },
      { name: 'Valor', x: x + 56, y: 164, w: 46, h: 46, hidden: true, text: '0' },
    ],
  };
};

/** Slide de pausa sintético na ordem de desenho do SUB (os do fim ficam por cima). */
function pauseObjects(): FakeObjectSpec[] {
  return [
    { name: 'Fundo', x: 0, y: 0, w: 960, h: 540, hidden: true },
    { name: 'Retângulo 2', x: 0, y: 0, w: 960, h: 540 },
    btn('Retângulo 5', 132, 'Salvar'),
    btn('Retângulo 6', 173, 'Gerenciar Cartas'),
    btn('Retângulo 7', 256, 'Voltar ao menu'),
    btn('Retângulo 117', 215, 'Loja de Cartas'),
    { name: 'Retomar', x: 32, y: 29, w: 42, h: 42, text: '⏵' },
    { name: 'Dinheiros', x: 751, y: 34, w: 177, h: 32, text: '100 C' },
    ...[1, 2, 3, 4, 5, 6, 7].map(thumb),
    { name: 'Opaco', x: 0, y: 0, w: 960, h: 540, hidden: true },
    ...[1, 2, 3, 4, 5, 6, 7].map(full),
    { name: 'Sair', x: 32, y: 29, w: 42, h: 42, hidden: true, text: '⏴' },
    {
      name: 'Painel',
      x: 297,
      y: 317,
      w: 116,
      h: 191,
      hidden: true,
      children: [
        { name: 'FundCarta', x: 297, y: 317, w: 116, h: 191, hidden: true },
        { name: 'CaixaDeTexto 105', x: 305, y: 373, w: 100, h: 58, hidden: true, text: 'Apagar?' },
        { name: 'Tipo', x: 318, y: 434, w: 74, h: 23, hidden: true, text: 'Sim' },
        { name: 'Tipo', x: 318, y: 464, w: 74, h: 23, hidden: true, text: 'Cancelar' },
      ],
    },
    { name: 'SairLoja', x: 32, y: 29, w: 42, h: 42, hidden: true, text: '⏴' },
    { name: 'OpacoLoja', x: 0, y: 141, w: 960, h: 263, hidden: true },
    ...[1, 2, 3, 4, 5].map(shopItem),
    { name: 'Aviso', x: 299, y: 13, w: 362, h: 29, hidden: true, text: 'x' },
  ];
}

function startDeck(vars: Record<string, JsonValue>, config: Record<string, JsonValue> = {}): FakeHost {
  const h = startFakeModule(MODULE.module, {
    objects: pauseObjects(),
    tables: { cartas: CARDS, tipos: TYPES, loja: SHOP },
    vars,
    config,
  });
  h.frame();
  return h;
}

const kid = (h: FakeHost, group: string, name: string) =>
  h.ctx
    .obj(group)
    .children()
    .find((c) => c.name === name)!;
const shown = (h: FakeHost, suffix = ''): string[] =>
  [1, 2, 3, 4, 5, 6, 7].map((i) => `Carta${i}${suffix}`).filter((n) => h.state(n).visible);
/** Botão do painel pelo texto. */
const panelButton = (h: FakeHost, text: string) =>
  h.ctx
    .obj('Painel')
    .children()
    .find((c) => c.text === text)!;
/** Toca no CENTRO VISUAL do botão do painel (a caixa do slide + o deslocamento do painel). */
function tapPanel(h: FakeHost, text: string): void {
  const p = h.ctx.obj('Painel');
  const base = { x: 297, y: 317 };
  const b = panelButton(h, text).bounds();
  h.tap(b.x + b.w / 2 + (p.x - base.x), b.y + b.h / 2 + (p.y - base.y), true);
  h.frame();
}

describe('deck (G1) — regra pura de apagar', () => {
  it('remove pelo slot; não deixa o deck ficar abaixo de minDeck; slot inválido não muda nada', () => {
    expect(removeCard(['a', 'b', 'c'], 1, 1)).toEqual({ removed: true, card: 'b', deck: ['a', 'c'] });
    expect(removeCard(['a'], 0, 1)).toEqual({ removed: false, reason: 'min', deck: ['a'] });
    expect(removeCard(['a'], 0, 0)).toEqual({ removed: true, card: 'a', deck: [] });
    expect(removeCard(['a', 'b'], 5, 1)).toEqual({ removed: false, reason: 'slot', deck: ['a', 'b'] });
  });
});

describe('deck (G1) — módulo na pausa (hospedeiro falso)', () => {
  it('abrir a pausa: miniaturas do deck NA ORDEM (imagem, tipo) e o dinheiro; gerenciar/loja escondidos', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra', 'Folha'], Dinheiro: 450 });
    expect(shown(h)).toEqual(['Carta1', 'Carta2', 'Carta3']);
    expect(h.state(kid(h, 'Carta1', 'Imagem')).image).toBe('img-Gota');
    expect(h.state(kid(h, 'Carta2', 'Imagem')).image).toBe('img-Pedra');
    expect(h.state(kid(h, 'Carta3', 'Tipo')).image).toBe('tipo-Normal');
    // os filhos ocultos da 3ª miniatura aparecem junto
    expect(h.state(kid(h, 'Carta3', 'Imagem')).visible).toBe(true);
    expect(h.state('Dinheiros').text).toBe('450 C');
    expect(shown(h, 'b')).toEqual([]);
    for (const n of ['Opaco', 'Sair', 'Painel', 'SairLoja', 'OpacoLoja', 'Compra1', 'Aviso'])
      expect(h.state(n).visible, n).toBe(false);
  });

  it('Gerenciar Cartas: cartas completas (nome, descrição) no lugar das miniaturas; Sair volta', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    expect(shown(h)).toEqual([]);
    expect(shown(h, 'b')).toEqual(['Carta1b', 'Carta2b']);
    expect(kid(h, 'Carta2b', 'Nome').text).toBe('Pedra');
    expect(kid(h, 'Carta2b', 'Desc').text).toBe('desc Pedra');
    expect(kid(h, 'Carta2b', 'Carta2').text).toBe('Pedra');
    expect(h.state('Opaco').visible).toBe(true);
    expect(h.state('Sair').visible).toBe(true);
    h.tapObject('Sair', true);
    h.frame();
    expect(shown(h)).toEqual(['Carta1', 'Carta2']);
    expect(shown(h, 'b')).toEqual([]);
    expect(h.state('Opaco').visible).toBe(false);
  });

  it('tocar numa carta abre o painel "apagar?" CENTRADO nela; Sim remove do deck (variável da série); Cancelar fecha', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra', 'Folha'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta3b', true);
    h.frame();
    expect(h.state('Painel').visible).toBe(true);
    const p = h.state('Painel');
    const c = h.state('Carta3b');
    expect(p.x + p.w / 2).toBeCloseTo(c.x + c.w / 2);
    expect(p.y + p.h / 2).toBeCloseTo(c.y + c.h / 2);
    tapPanel(h, 'Cancelar');
    expect(h.state('Painel').visible).toBe(false);
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra', 'Folha']);
    // de novo, agora na 2ª, e Sim
    h.tapObject('Carta2b', true);
    h.frame();
    tapPanel(h, 'Sim');
    expect(h.vars['cards']).toEqual(['Gota', 'Folha']);
    expect(h.state('Painel').visible).toBe(false);
    expect(shown(h, 'b')).toEqual(['Carta1b', 'Carta2b']);
    expect(kid(h, 'Carta2b', 'Nome').text).toBe('Folha');
    expect(h.state('Aviso').text).toContain('Pedra');
    // voltar ao menu mostra as miniaturas do deck NOVO
    h.tapAction('cancel');
    h.frame();
    expect(shown(h)).toEqual(['Carta1', 'Carta2']);
    expect(h.state(kid(h, 'Carta2', 'Imagem')).image).toBe('img-Folha');
  });

  it('o toque no painel usa o lugar VISÍVEL (com o deslocamento): tocar na posição original dos botões não apaga', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra', 'Folha', 'Brasa', 'Vento', 'Gelo', 'Raio'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta7b', true);
    h.frame();
    // a posição do "Sim" no slide (painel parado) cai em cima da carta 3: abre o painel nela, sem apagar
    const sim = panelButton(h, 'Sim').bounds();
    h.tap(sim.x + sim.w / 2, sim.y + sim.h / 2, true);
    h.frame();
    expect((h.vars['cards'] as string[]).length).toBe(7);
    expect(h.state('Painel').visible).toBe(true);
    tapPanel(h, 'Sim');
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra', 'Brasa', 'Vento', 'Gelo', 'Raio']);
  });

  it('botões do menu (32 pt = 21 px a 800×360): o toque perto deles vale (44 px = 66 pt, o mais próximo vence); perto do Salvar/Voltar é do player', () => {
    // coluna do SUB: Salvar 132–164, Gerenciar 173–205, Loja 215–247, Voltar ao menu 256–288 (x 362–598)
    const at = (y: number, x = 480): FakeHost => {
      const h = startDeck({ cards: ['Gota', 'Pedra'], Dinheiro: 10 });
      h.tap(x, y, true);
      h.frame();
      return h;
    };
    const mode = (h: FakeHost): string =>
      h.state('Carta1b').visible ? 'manage' : h.state('Compra1').visible ? 'shop' : 'menu';
    // 2 pt abaixo do "Gerenciar" (8 do "Loja"): gerenciar — antes era zona morta (só a caixa exata)
    expect(mode(at(207))).toBe('manage');
    // 4 pt acima do "Gerenciar" e 5 abaixo do "Salvar"… o mais próximo: gerenciar
    expect(mode(at(169))).toBe('manage');
    // 3 pt abaixo do "Salvar" (6 do "Gerenciar"): é do player (ele amplia o Salvar e roda o salvar) — o módulo
    // não faz nada, senão o mesmo toque abriria os dois
    expect(mode(at(167))).toBe('menu');
    // entre "Loja" (4 pt) e "Voltar ao menu" (5 pt): loja; 3 pt do "Voltar": do player
    expect(mode(at(251))).toBe('shop');
    expect(mode(at(253))).toBe('menu');
    // a ampliação é só no eixo pequeno (236 pt de largura já passam de 66): fora da coluna, nada
    expect(mode(at(189, 610))).toBe('menu');
    // dentro da caixa, sempre
    expect(mode(at(189))).toBe('manage');
    expect(mode(at(231))).toBe('shop');
  });

  it('alvos pequenos do módulo (⏴, Sim/Cancelar) aceitam o toque perto deles: 44 px na tela de referência (66 pt), o mais próximo vence', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra', 'Folha'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta3b', true);
    h.frame();
    const p = h.ctx.obj('Painel');
    const shift = { dx: p.x - 297, dy: p.y - 317 };
    const no = panelButton(h, 'Cancelar').bounds();
    // 6 pt abaixo do "Cancelar" (fora da caixa de 23 pt): cancela
    h.tap(no.x + no.w / 2 + shift.dx, no.y + no.h + 6 + shift.dy, true);
    h.frame();
    expect(h.state('Painel').visible).toBe(false);
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra', 'Folha']);
    // no vão entre os dois, mais perto do "Sim": apaga
    h.tapObject('Carta3b', true);
    h.frame();
    const sim = panelButton(h, 'Sim').bounds();
    h.tap(sim.x + sim.w / 2 + shift.dx, sim.y + sim.h + 2 + shift.dy, true);
    h.frame();
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra']);
    // "Cancelar" (23 pt) tocado 20 pt abaixo da caixa (ainda no corpo do painel): cancela
    h.tapObject('Carta2b', true);
    h.frame();
    const s2 = { dx: h.ctx.obj('Painel').x - 297, dy: h.ctx.obj('Painel').y - 317 };
    h.tap(no.x + no.w / 2 + s2.dx, no.y + no.h + 20 + s2.dy, true);
    h.frame();
    expect(h.state('Painel').visible).toBe(false);
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra']);
    // ⏴ (42 pt → 66 pt: 12 pt a mais de cada lado) tocado 14 pt fora da caixa: nada; 10 pt fora: volta ao menu
    // (antes, com 44 pt, só 1 pt fora valia — medido no Edge: zona morta a ±17 px)
    const back = h.ctx.obj('Sair').bounds();
    h.tap(back.x + back.w + 14, back.y + back.h / 2, true);
    h.frame();
    expect(h.state('Opaco').visible).toBe(true);
    h.tap(back.x + back.w + 10, back.y + back.h / 2, true);
    h.frame();
    expect(h.state('Opaco').visible).toBe(false);
    expect(shown(h)).toEqual(['Carta1', 'Carta2']);
  });

  it('com o painel aberto, tocar em OUTRA carta (fora do painel, na borda dela) abre o painel nela, sem apagar nada', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra', 'Folha'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta2b', true);
    h.frame();
    const p0 = h.state('Painel').x;
    // a borda da carta 3 mais perto do painel (o painel da carta 2 cobre 8 pt de cada lado da carta)
    const c3 = h.ctx.obj('Carta3b').bounds();
    h.tap(c3.x + 1, c3.y + c3.h / 2, true);
    h.frame();
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra', 'Folha']);
    expect(h.state('Painel').visible).toBe(true);
    expect(h.state('Painel').x).toBeGreaterThan(p0);
  });

  it('NÃO apaga a última carta (o original deixava e a batalha seguinte ficava sem mão): aviso e nada muda', () => {
    const h = startDeck({ cards: ['Gota'], Dinheiro: 0 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta1b', true);
    h.frame();
    tapPanel(h, 'Sim');
    expect(h.vars['cards']).toEqual(['Gota']);
    expect(h.state('Aviso').visible).toBe(true);
    expect(h.state('Aviso').text).toMatch(/pelo menos 1/);
    // com minDeck 0 na configuração, deixa (o comportamento do original)
    const z = startDeck({ cards: ['Gota'], Dinheiro: 0 }, { minDeck: 0 });
    z.tapObject('Retângulo 6', true);
    z.frame();
    z.tapObject('Carta1b', true);
    z.frame();
    tapPanel(z, 'Sim');
    expect(z.vars['cards']).toEqual([]);
  });

  it('carta do deck FORA da tabela (save antigo): não aparece, fica na variável; apagar tira a carta TOCADA', () => {
    const h = startDeck({ cards: ['Fantasma', 'Gota', 'Pedra'], Dinheiro: 0 });
    expect(h.logs.join('\n')).toContain('Fantasma');
    h.tapObject('Retângulo 6', true);
    h.frame();
    expect(shown(h, 'b')).toEqual(['Carta1b', 'Carta2b']);
    expect(kid(h, 'Carta2b', 'Nome').text).toBe('Pedra');
    h.tapObject('Carta2b', true);
    h.frame();
    tapPanel(h, 'Sim');
    expect(h.vars['cards']).toEqual(['Fantasma', 'Gota']);
    expect(h.state('Aviso').text).toContain('Pedra');
    // o mínimo conta as cartas JOGÁVEIS (a mão da batalha só usa as da tabela): a última não sai
    h.tapObject('Carta1b', true);
    h.frame();
    tapPanel(h, 'Sim');
    expect(h.vars['cards']).toEqual(['Fantasma', 'Gota']);
    expect(h.state('Aviso').text).toMatch(/pelo menos 1/);
  });

  it('Loja de Cartas (modo do deck): compra → dinheiro e deck atualizados na hora, volta ao menu com a miniatura nova', () => {
    const h = startDeck({ cards: ['Gota'], Dinheiro: 450 });
    h.tapObject('Retângulo 117', true);
    h.frame();
    for (let i = 1; i <= 5; i++) expect(h.state(`Compra${i}`).visible).toBe(true);
    expect(kid(h, 'Compra2', 'Valor').text).toBe('200');
    expect(h.state('Opaco').visible).toBe(true);
    h.tapObject('Compra2', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(250);
    expect(h.vars['cards']).toEqual(['Gota', 'Faca']);
    expect(h.state('Dinheiros').text).toBe('250 C');
    // como o original (`ComprarCarta` → `FecharLoja`): depois da compra, a pausa com o deck novo
    expect(h.state('Compra1').visible).toBe(false);
    expect(h.state('Opaco').visible).toBe(false);
    expect(shown(h)).toEqual(['Carta1', 'Carta2']);
    expect(h.state(kid(h, 'Carta2', 'Imagem')).image).toBe('img-Faca');
    // sem dinheiro: aviso e a loja continua aberta (para escolher outra)
    h.tapObject('Retângulo 117', true);
    h.frame();
    h.tapObject('Compra5', true);
    h.frame();
    expect(h.state('Compra1').visible).toBe(true);
    expect(h.state('Aviso').text).toMatch(/insuficiente/i);
    expect(h.vars['Dinheiro']).toBe(250);
    // repetida: cobra (chargeDuplicate) e fecha
    h.tapObject('Compra2', true);
    h.frame();
    expect(h.vars['Dinheiro']).toBe(50);
    expect(h.vars['cards']).toEqual(['Gota', 'Faca']);
    expect(h.state('Compra1').visible).toBe(false);
    // SairLoja volta ao menu sem comprar
    h.tapObject('Retângulo 117', true);
    h.frame();
    h.tapObject('SairLoja', true);
    h.frame();
    expect(h.state('Compra1').visible).toBe(false);
    expect(h.ended).toBe(false);
  });

  it('no menu, os botões do runtime (Salvar, Voltar ao menu, ⏵) não fazem nada no módulo; no gerenciar, o menu fica coberto', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra'], Dinheiro: 10 });
    h.tapObject('Retângulo 5', true);
    h.tapObject('Retomar', true);
    h.frame();
    expect(shown(h)).toEqual(['Carta1', 'Carta2']);
    h.tapObject('Retângulo 6', true);
    h.frame();
    // "Loja de Cartas" por baixo do Opaco: no gerenciar, o módulo não abre a loja
    h.tapObject('Retângulo 117', true);
    h.frame();
    expect(h.state('Compra1').visible).toBe(false);
  });

  it('fechar a pausa no meio (o hospedeiro descarta o módulo) não deixa nada pela metade', () => {
    const h = startDeck({ cards: ['Gota', 'Pedra'], Dinheiro: 10 });
    h.tapObject('Retângulo 6', true);
    h.frame();
    h.tapObject('Carta1b', true);
    h.frame();
    h.dispose();
    expect(h.vars['cards']).toEqual(['Gota', 'Pedra']);
    expect(h.outcome).toBeNull();
    // a próxima pausa começa limpa (controlador por execução)
    const again = startDeck({ cards: ['Gota', 'Pedra'], Dinheiro: 10 });
    expect(again.state('Painel').visible).toBe(false);
    expect(shown(again)).toEqual(['Carta1', 'Carta2']);
  });

  it('deck salvo/carregado é a variável da série: o que estiver nela na abertura é o que aparece', () => {
    // a variável é o estado (o save guarda; DECISOES #9): abrir com outra lista mostra a outra
    const a = startDeck({ cards: ['Raio', 'Bug', 'Gota'], Dinheiro: 0 });
    expect(shown(a)).toEqual(['Carta1', 'Carta2', 'Carta3']);
    expect(a.state(kid(a, 'Carta1', 'Imagem')).image).toBe('img-Raio');
    // cartas fora da tabela não quebram (ficam de fora)
    const b = startDeck({ cards: ['Raio', 'Nao existe'], Dinheiro: 0 });
    expect(shown(b)).toEqual(['Carta1']);
  });

  it('slide sem as miniaturas → não começa (erro registrado; na pausa, o hospedeiro só registra)', () => {
    const h = startFakeModule(MODULE.module, {
      objects: [btn('x', 0, 'Gerenciar Cartas')],
      tables: { cartas: CARDS },
      vars: { cards: [] },
      strict: false,
    });
    h.frame();
    expect(h.errors.join('\n')).toMatch(/Carta1/);
  });

  it("W18 fechamento (o mesmo do MAL-01): apagar a carta com $& / $' no NOME diz o nome LITERAL", () => {
    for (const name of ['Pe$&dra', "Pe$'dra"]) {
      const h = startFakeModule(MODULE.module, {
        objects: pauseObjects(),
        tables: { cartas: { ...CARDS, [name]: CARDS['Pedra'] as JsonValue }, tipos: TYPES, loja: SHOP },
        vars: { cards: ['Gota', name, 'Folha'], Dinheiro: 0 },
        config: { messages: { deleted: 'saiu: {card}!' } },
      });
      h.frame();
      h.tapObject('Retângulo 6', true);
      h.frame();
      h.tapObject('Carta2b', true);
      h.frame();
      tapPanel(h, 'Sim');
      expect(h.vars['cards']).toEqual(['Gota', 'Folha']);
      // antes: 'Pe$&dra' virava 'saiu: Pe{card}dra!' e "Pe$'dra", 'saiu: Pe!dra!'
      expect(h.state('Aviso').text).toBe(`saiu: ${name}!`);
    }
  });
});

it('módulo deck registrado (dono G1)', () => {
  expect(MODULE.name).toBe('deck');
  expect(MODULE.owner).toBe('G1');
});
