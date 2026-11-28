/**
 * BATALHA DE CARTAS — testes da G1 (dona deste arquivo). Regras PURAS (`rules.ts`, com semente) e a
 * LIGAÇÃO no hospedeiro falso sobre um slide SINTÉTICO com os nomes do VBA (cartas, inimigos e textos
 * inventados — CLAUDE.md #3). Os slides reais ficam em `battle-real.test.ts` (`skipIf`).
 */
import type { JsonValue } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { BATTLE_DEFAULTS, type BattleConfig } from '../src/battle/config.ts';
import { MODULE } from '../src/battle/index.ts';
import { readCardTable, readEnemy, type EnemyDef } from '../src/battle/cards.ts';
import {
  botChoice,
  chooseEnemyCard,
  expectedDamage,
  playTurn,
  rewardText,
  startBattle,
  typedPowers,
  typeMultiplier,
  type BattleState,
} from '../src/battle/rules.ts';
import { readConfig, seededRand } from '../src/index.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

// --- dados sintéticos --------------------------------------------------------------------------------

const CARDS: Record<string, JsonValue> = {
  'Carta Agua': { Tipo: 'Agua', Poder: 10, Desc: 'onda', image: 'img-agua' },
  'Carta Fogo': { Tipo: 'Fogo', Poder: 9, Desc: 'chama', image: 'img-fogo' },
  'Carta Grama': { Tipo: 'Grama', Poder: 7, Desc: 'folha', image: 'img-grama' },
  'Carta Cura': { Tipo: 'Cura', Poder: 12, Desc: 'remédio', image: 'img-cura' },
  'Carta Normal': { Tipo: 'Normal', Poder: 6, Desc: 'soco', image: 'img-normal' },
  'Carta Forte': { Tipo: 'Normal', Poder: 60, Desc: 'marreta', image: 'img-forte' },
};
const ENEMIES: Record<string, JsonValue> = {
  Rival: { hp: 30, reward: 40, deck: ['Carta Fogo', 'Carta Fogo', 'Carta Normal'] },
  Curandeiro: { hp: 20, reward: 0, deck: ['Carta Cura'] },
  Brutamontes: { hp: 500, reward: 10, deck: ['Carta Forte'] },
  Trio: { hp: 50, reward: 5, deck: ['Carta Agua', 'Carta Fogo', 'Carta Grama'] },
};
const TYPES: Record<string, JsonValue> = Object.fromEntries(
  ['Agua', 'Fogo', 'Grama', 'Cura', 'Normal'].map((t) => [t, { image: `tipo-${t}` }]),
);
const TABLES = { cartas: CARDS, inimigos: ENEMIES, tipos: TYPES };
const cards = readCardTable(CARDS);
const enemy = (name: string): EnemyDef => readEnemy(ENEMIES, name) as EnemyDef;

const card = (i: number, x: number): FakeObjectSpec => ({
  name: `Carta${i}`,
  x,
  y: 357,
  w: 91,
  h: 160,
  hidden: true,
  children: [
    { name: 'Base', x, y: 357, w: 91, h: 160, hidden: true },
    { name: 'Imagem', x, y: 358, w: 91, h: 90, hidden: true },
    { name: 'Tipo', x: x + 3, y: 363, w: 18, h: 18, hidden: true },
    { name: 'Nome', x, y: 449, w: 91, h: 20, hidden: true, text: 'velho' },
    { name: 'Desc', x, y: 469, w: 91, h: 49, hidden: true, text: 'velha' },
    { name: `Carta${i}`, x, y: 357, w: 91, h: 160, hidden: true, text: 'velho' },
  ],
});
const mini = (name: string, x: number): FakeObjectSpec => ({
  name,
  x,
  y: 167,
  w: 100,
  h: 100,
  hidden: true,
  children: [
    { name: 'Imagem', x, y: 167, w: 100, h: 100 },
    { name: 'Tipo', x: x + 4, y: 172, w: 20, h: 20 },
  ],
});

/** Slide de batalha sintético com os nomes do CartaCore (caixas parecidas com as do SUB). */
function battleObjects(opts: { lose?: string; noNotice?: boolean; rewardText?: string } = {}): FakeObjectSpec[] {
  const objs: FakeObjectSpec[] = [
    { name: 'Fundo', x: 0, y: 186, w: 960, h: 354 },
    ...Array.from({ length: 7 }, (_, i) => card(i + 1, 29 + i * 116)),
    {
      name: 'PassarVez',
      x: 840,
      y: 357,
      w: 91,
      h: 160,
      children: [
        { name: 'Nome', x: 840, y: 448, w: 91, h: 20, text: 'Passar' },
        { name: 'Clique', x: 840, y: 357, w: 91, h: 160 },
      ],
    },
    { name: 'IniMagem', x: 849, y: 28, w: 76, h: 76 },
    { name: 'HP', x: 117, y: 48, w: 118, h: 12 },
    { name: 'AddRemIni', x: 805, y: 28, w: 37, h: 41, hidden: true, text: '-2' },
    { name: 'AddRem', x: 238, y: 28, w: 49, h: 41, hidden: true, text: '-18' },
    mini('SuaCarta', 371),
    mini('CartaDele', 487),
    {
      name: 'Bloqueio',
      x: 0,
      y: 281,
      w: 960,
      h: 259,
      hidden: true,
      children: [{ name: 'BloqueioA', x: 0, y: 325, w: 960, h: 215, hidden: true }],
    },
    { name: opts.lose ?? '5', x: 0, y: 0, w: 960, h: 540, hidden: true, text: 'perdeu' },
    {
      name: 'Vitória',
      x: 0,
      y: 0,
      w: 960,
      h: 540,
      hidden: true,
      children: [
        { name: 'Fundo escuro', x: 0, y: 0, w: 960, h: 540 },
        { name: 'Caixa 1', x: 346, y: 261, w: 268, h: 31, text: 'Recompensas:' },
        { name: 'Caixa 2', x: 219, y: 496, w: 522, h: 29, text: 'Toque para continuar' },
        { name: 'Caixa 3', x: 346, y: 301, w: 268, h: 29, text: opts.rewardText ?? '999 Credits' },
      ],
    },
  ];
  if (!opts.noNotice) objs.push({ name: 'Aviso', x: 291, y: 13, w: 376, h: 29, hidden: true, text: 'aviso do slide' });
  return objs;
}

function start(
  opts: {
    enemy?: string;
    deck?: string[];
    max?: number;
    seed?: string | number;
    config?: Record<string, JsonValue>;
    objects?: FakeObjectSpec[];
    strict?: boolean;
  } = {},
): FakeHost {
  return startFakeModule(MODULE.module, {
    objects: opts.objects ?? battleObjects(),
    params: { enemy: opts.enemy ?? 'Rival' },
    config: opts.config ?? {},
    tables: TABLES,
    vars: { cards: opts.deck ?? ['Carta Agua', 'Carta Grama', 'Carta Cura'], Vida: opts.max ?? 50, Dinheiro: 7 },
    seed: opts.seed ?? 1,
    strict: opts.strict ?? true,
  });
}

const rules = BATTLE_DEFAULTS;
const original = readConfig({ variant: 'original' }, BATTLE_DEFAULTS).config;
const state = (o: Partial<BattleState> = {}): BattleState => ({
  playerHp: 50,
  playerMax: 50,
  enemyHp: 30,
  enemyMax: 30,
  hand: ['Carta Agua', 'Carta Grama', 'Carta Cura'],
  used: [false, false, false],
  usedOrder: [],
  turn: 0,
  ...o,
});
/** "Inimigo" que sempre joga a carta dada (deck de 1). */
const always = (cardName: string, hp = 30): EnemyDef => ({ name: 'X', hp, reward: 0, deck: [cardName] });

// --- regras puras --------------------------------------------------------------------------------------

describe('battle (G1) — regras puras', () => {
  // as 11 vantagens do `CalcularTipagem` (VBA, `CartaCore`): [forte, fraco]
  const VBA_ADVANTAGES = [
    ['Agua', 'Fogo'],
    ['Agua', 'Terrestre'],
    ['Grama', 'Agua'],
    ['Eletrico', 'Agua'],
    ['Fogo', 'Grama'],
    ['Fogo', 'Gelo'],
    ['Terrestre', 'Fogo'],
    ['Grama', 'Terrestre'],
    ['Gelo', 'Grama'],
    ['Gelo', 'Terrestre'],
    ['Terrestre', 'Eletrico'],
  ];

  it('tabela de tipos: as 11 vantagens do CalcularTipagem (×2 forte / ×0,5 fraco com Int); Normal/Especial/Cura neutros', () => {
    expect(rules.typeChart).toHaveLength(11);
    expect(new Set(rules.typeChart.map((p) => p.join('>')))).toEqual(new Set(VBA_ADVANTAGES.map((p) => p.join('>'))));
    for (const [strong, weak] of VBA_ADVANTAGES) {
      expect(typeMultiplier(strong as string, weak as string, rules), `${strong}>${weak}`).toBe(2);
      expect(typeMultiplier(weak as string, strong as string, rules), `${weak}<${strong}`).toBe(0.5);
      // Int do VBA: 9 × 0,5 = 4 (não 4,5); 9 × 2 = 18
      const [a, b] = typedPowers(
        { name: 'a', type: strong as string, power: 9, desc: '', image: null },
        { name: 'b', type: weak as string, power: 9, desc: '', image: null },
        rules,
      );
      expect([a, b]).toEqual([18, 4]);
    }
    const all = ['Agua', 'Fogo', 'Grama', 'Eletrico', 'Terrestre', 'Gelo', 'Normal', 'Especial', 'Cura'];
    for (const t of ['Normal', 'Especial', 'Cura'])
      for (const u of all) {
        expect(typeMultiplier(t, u, rules)).toBe(1);
        expect(typeMultiplier(u, t, rules)).toBe(1);
      }
    // pares sem vantagem na tabela (ex.: o mesmo tipo, Fogo × Eletrico) = ×1
    expect(typeMultiplier('Fogo', 'Fogo', rules)).toBe(1);
    expect(typeMultiplier('Fogo', 'Eletrico', rules)).toBe(1);
    // 30 pares ordenados com vantagem/desvantagem entre os 6 tipos elementais = 22 (11 × 2); o resto neutro
    let nonNeutral = 0;
    for (const a of all) for (const b of all) if (typeMultiplier(a, b, rules) !== 1) nonNeutral++;
    expect(nonNeutral).toBe(22);
  });

  it('turno SIMULTÂNEO com a tabela de tipos aplicada aos dois lados', () => {
    // Agua (10) contra Fogo (9): Agua forte → 20 no inimigo; Fogo fraco → Int(4,5) = 4 no jogador
    const { state: s, result: r } = playTurn(state(), 0, always('Carta Fogo'), cards, rules, seededRand(1));
    expect(r).toMatchObject({ kind: 'play', slot: 0, playerCard: 'Carta Agua', enemyCard: 'Carta Fogo' });
    expect([r.enemyDamage, r.playerDamage, r.playerHeal, r.enemyHeal]).toEqual([20, 4, 0, 0]);
    expect([s.enemyHp, s.playerHp]).toEqual([10, 46]);
    expect(s.used).toEqual([true, false, false]);
    expect(s.turn).toBe(1);
    expect(r.outcome).toBe('continue');
  });

  it('Cura cura QUEM USOU (os dois lados) e nunca passa do máximo', () => {
    // jogador cura 12 (fica no máximo 50) enquanto toma 9 do Fogo: 50 + 12 - 9 = 53 → 50
    let t = playTurn(state(), 2, always('Carta Fogo'), cards, rules, seededRand(1));
    expect([t.result.playerHeal, t.result.playerDamage, t.state.playerHp]).toEqual([12, 9, 50]);
    expect(t.state.enemyHp).toBe(30);
    // inimigo cura: 20 de vida, toma 10 (Agua × Cura neutro) e cura 12 → 22 → limite 20
    t = playTurn(state({ enemyHp: 18, enemyMax: 20 }), 0, always('Carta Cura', 20), cards, rules, seededRand(1));
    expect([t.result.enemyDamage, t.result.enemyHeal, t.state.enemyHp]).toEqual([10, 12, 20]);
    expect(t.result.playerDamage).toBe(0);
  });

  it('limites: vida nunca abaixo de 0; os dois a 0 no mesmo turno → o jogador fica com 1 (VBA)', () => {
    // Agua × Fogo: jogador a 4 toma Int(9 × 0,5) = 4; inimigo a 10 toma 20 → os dois a 0 → jogador 1 e VENCE
    const t = playTurn(state({ playerHp: 4, enemyHp: 10 }), 0, always('Carta Fogo'), cards, rules, seededRand(1));
    expect([t.state.playerHp, t.state.enemyHp]).toEqual([1, 0]);
    expect(t.result.outcome).toBe('win');
    // só o jogador a 0 → perde
    const l = playTurn(state({ playerHp: 3, enemyHp: 30 }), 1, always('Carta Fogo'), cards, rules, seededRand(1));
    expect(l.state.playerHp).toBe(0);
    expect(l.result.outcome).toBe('lose');
    // bothZeroLeavesPlayerAt vem da configuração
    const z = playTurn(
      state({ playerHp: 4, enemyHp: 10 }),
      0,
      always('Carta Fogo'),
      cards,
      { ...rules, bothZeroLeavesPlayerAt: 3 },
      seededRand(1),
    );
    expect(z.state.playerHp).toBe(3);
  });

  it('passar a vez (corrigido): devolve UMA carta usada sorteada, dano ×1,25 (Int) e +5 de cura', () => {
    const s = state({ used: [true, true, false], playerHp: 40 });
    const t = playTurn(s, 'pass', always('Carta Fogo'), cards, rules, seededRand(3));
    expect(t.result.kind).toBe('pass');
    expect([0, 1]).toContain(t.result.returned);
    expect(t.state.used.filter(Boolean)).toHaveLength(1);
    expect(t.result.handFull).toBe(false);
    // Fogo 9 × 1,25 = 11,25 → 11; +5: 40 - 11 + 5 = 34
    expect([t.result.playerDamage, t.result.playerHeal, t.state.playerHp]).toEqual([11, 5, 34]);
    expect(t.result.playerCard).toBeNull();
    // sem carta usada: aviso (deck cheio) e nada volta
    const f = playTurn(state(), 'pass', always('Carta Fogo'), cards, rules, seededRand(3));
    expect(f.result.handFull).toBe(true);
    expect(f.result.returned).toBeNull();
    // inimigo que cura ao passar: cura e fica no máximo (o VBA esquecia o limite só aqui)
    const c = playTurn(state({ enemyHp: 25 }), 'pass', always('Carta Cura'), cards, rules, seededRand(3));
    expect([c.result.enemyHeal, c.state.enemyHp, c.result.playerDamage]).toEqual([12, 30, 0]);
    // devolução uniforme entre as usadas: 3 usadas, 30 000 sorteios, cada uma 33,3 % ± 1 p.p.
    const counts = [0, 0, 0];
    const r = seededRand('devolve');
    for (let i = 0; i < 30_000; i++) {
      const out = playTurn(state({ used: [true, true, true] }), 'pass', always('Carta Normal'), cards, rules, r);
      const k = out.result.returned as number;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    for (const n of counts) expect(Math.abs(n / 30_000 - 1 / 3)).toBeLessThan(0.01);
  });

  it('variante original: passar a vez 2,25× SEM cura (o dano aplicado duas vezes do VBA), sorteios do RandomInt', () => {
    expect(original.passTurn).toEqual({ damageMultiplier: 2.25, heal: 0 });
    expect(original.enemyCardChoice).toBe('vbaRound');
    expect(original.returnCardChoice).toBe('vbaRound');
    // Fogo 9: o VBA tirava 9 e depois Int(9 × 1,25) = 11 → 20 = Int(9 × 2,25)
    const t = playTurn(state({ playerHp: 40 }), 'pass', always('Carta Fogo'), cards, original, seededRand(3));
    expect([t.result.playerDamage, t.result.playerHeal, t.state.playerHp]).toEqual([20, 0, 20]);
    // para qualquer poder n: n + Int(1,25 n) = Int(2,25 n)
    for (let n = 1; n <= 60; n++) {
      const def = { name: 'p', type: 'Normal', power: n, desc: '', image: null };
      const tbl = new Map([['p', def]]);
      const o = playTurn(state({ playerHp: 200, playerMax: 200 }), 'pass', always('p'), tbl, original, seededRand(1));
      expect(o.result.playerDamage, `poder ${n}`).toBe(n + Math.floor(n * 1.25));
    }
    // limites e "os dois a 0" continuam corrigidos na variante (é só balanceamento)
    expect(original.bothZeroLeavesPlayerAt).toBe(1);
    expect(original.typeChart).toEqual(rules.typeChart);
  });

  it('devolução ao passar: sorteio sobre as usadas na ORDEM DE USO (CartasUsadas do VBA) — no original os extremos dessa lista pesam metade', () => {
    // joga os slots na ordem 2, 0, 1 (inimigo fraco: a luta continua)
    let s = startBattle(['Carta Agua', 'Carta Grama', 'Carta Normal'], 500, always('Carta Normal', 500));
    for (const slot of [2, 0, 1])
      s = playTurn(s, slot, always('Carta Normal', 500), cards, original, seededRand(1)).state;
    expect(s.usedOrder).toEqual([2, 0, 1]);
    // original (vbaRandomInt 0..2 = 25/50/25 %): o do MEIO da ordem de uso (slot 0) tem 50 %, não o slot 1
    const counts = [0, 0, 0];
    const r = seededRand('ordem');
    for (let i = 0; i < 30_000; i++) {
      const k = playTurn(s, 'pass', always('Carta Normal', 500), cards, original, r).result.returned as number;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    const p = counts.map((c) => c / 30_000);
    expect(Math.abs((p[2] as number) - 0.25)).toBeLessThan(0.01);
    expect(Math.abs((p[0] as number) - 0.5)).toBeLessThan(0.01);
    expect(Math.abs((p[1] as number) - 0.25)).toBeLessThan(0.01);
    // a devolvida sai da lista (`Remove` desloca) e, jogada de novo, entra no FIM (`Add`)
    const back = playTurn(s, 'pass', always('Carta Normal', 500), cards, original, seededRand(2));
    const slot = back.result.returned as number;
    expect(back.state.usedOrder).toEqual([2, 0, 1].filter((x) => x !== slot));
    const again = playTurn(back.state, slot, always('Carta Normal', 500), cards, original, seededRand(2));
    expect(again.state.usedOrder).toEqual([...[2, 0, 1].filter((x) => x !== slot), slot]);
    // estado sem a ordem (montado à mão): as usadas entram na ordem dos slots
    expect(
      playTurn(state({ used: [true, true, false] }), 'pass', always('Carta Fogo'), cards, rules, seededRand(3)).state
        .usedOrder,
    ).toHaveLength(1);
  });

  it('escolha do inimigo: UNIFORME no deck dele com reposição (30 000 sorteios, ±1 p.p.; repetidos pesam mais)', () => {
    const r = seededRand('uniforme');
    const deck3 = ['a', 'b', 'c'];
    const counts = [0, 0, 0];
    for (let i = 0; i < 30_000; i++) {
      const k = chooseEnemyCard(deck3, rules, r);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    for (const c of counts) expect(Math.abs(c / 30_000 - 1 / 3)).toBeLessThan(0.01);
    // deck com repetida (há inimigos do SUB com 4× a mesma carta): pesa 4/5
    const deck5 = ['x', 'x', 'x', 'x', 'y'];
    let xs = 0;
    for (let i = 0; i < 30_000; i++) if (deck5[chooseEnemyCard(deck5, rules, r)] === 'x') xs++;
    expect(Math.abs(xs / 30_000 - 0.8)).toBeLessThan(0.01);
  });

  it('variante original: escolha do inimigo com vbaRandomInt — deck de 3 → 25/50/25 % (30 000 sorteios, ±1 p.p.)', () => {
    const r = seededRand('vba');
    const counts = [0, 0, 0];
    for (let i = 0; i < 30_000; i++) {
      const k = chooseEnemyCard(['a', 'b', 'c'], original, r);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    const p = counts.map((c) => c / 30_000);
    expect(Math.abs((p[0] as number) - 0.25)).toBeLessThan(0.01);
    expect(Math.abs((p[1] as number) - 0.5)).toBeLessThan(0.01);
    expect(Math.abs((p[2] as number) - 0.25)).toBeLessThan(0.01);
    // deck de 1 e de 2 também funcionam (RandomInt(2, 2) = 2; (2, 3) = 50/50)
    expect(chooseEnemyCard(['a'], original, r)).toBe(0);
    let first = 0;
    for (let i = 0; i < 10_000; i++) if (chooseEnemyCard(['a', 'b'], original, r) === 0) first++;
    expect(Math.abs(first / 10_000 - 0.5)).toBeLessThan(0.02);
  });

  it('mesma semente = mesma luta (sequência de turnos idêntica); semente diferente muda', () => {
    const fight = (seed: number): string[] => {
      const r = seededRand(seed);
      const e = enemy('Trio');
      let s = startBattle(['Carta Agua', 'Carta Fogo', 'Carta Grama', 'Carta Normal'], 60, e);
      const log: string[] = [];
      for (let i = 0; i < 40; i++) {
        const choice = botChoice(s, e, cards, rules);
        const t = playTurn(s, choice, e, cards, rules, r);
        s = t.state;
        log.push(`${t.result.kind}:${t.result.playerCard}/${t.result.enemyCard}:${s.playerHp}/${s.enemyHp}`);
        if (t.result.outcome !== 'continue') break;
      }
      return log;
    };
    expect(fight(7)).toEqual(fight(7));
    const differs = [1, 2, 3, 4, 5].some((s) => fight(s).join() !== fight(7).join());
    expect(differs).toBe(true);
  });

  it('bot: maior dano esperado (média no deck do inimigo, com tipos); cura vale 0; sem mão = passar', () => {
    const e = enemy('Rival'); // Fogo, Fogo, Normal
    // Agua: (20 + 20 + 10)/3; Grama: (3 + 3 + 7)/3; Normal: 6
    expect(expectedDamage(cards.get('Carta Agua')!, e, cards, rules)).toBeCloseTo(50 / 3);
    expect(expectedDamage(cards.get('Carta Grama')!, e, cards, rules)).toBeCloseTo(13 / 3);
    expect(expectedDamage(cards.get('Carta Cura')!, e, cards, rules)).toBe(0);
    expect(botChoice(state(), e, cards, rules)).toBe(0);
    expect(botChoice(state({ used: [true, false, false] }), e, cards, rules)).toBe(1);
    expect(botChoice(state({ used: [true, true, false] }), e, cards, rules)).toBe(2);
    expect(botChoice(state({ used: [true, true, true] }), e, cards, rules)).toBe('pass');
  });

  it('texto da recompensa: o número de dinheiro vira o REAL da tabela; sem número e com recompensa, ganha a linha', () => {
    expect(rewardText('50 Credits', 100, '+{reward} C')).toBe('100 Credits');
    expect(rewardText('Algo engraçado\n+ 69 dinheiros', 75, '+{reward} C')).toBe('Algo engraçado\n+ 75 dinheiros');
    expect(rewardText('30 credits', 20, '+{reward} C')).toBe('20 credits');
    expect(rewardText('Feito heroico', 100, '+{reward} C')).toBe('Feito heroico\n+100 C');
    expect(rewardText('Só a glória', 0, '+{reward} C')).toBe('Só a glória');
    expect(rewardText('', 7, '+{reward} C')).toBe('+7 C');
    // "+1 alguma coisa" não é dinheiro
    expect(rewardText('20 Credits\n+1 troféu', 50, '+{reward} C')).toBe('50 Credits\n+1 troféu');
  });
});

// --- ligação no hospedeiro falso ------------------------------------------------------------------

const visibleSlots = (h: FakeHost): string[] =>
  Array.from({ length: 7 }, (_, i) => `Carta${i + 1}`).filter((n) => h.state(n).visible);
const child = (h: FakeHost, group: string, name: string) =>
  h.ctx
    .obj(group)
    .children()
    .find((c) => c.name === name)!;

/** Toca na carta (centro do grupo) e espera o turno inteiro. */
function playSlot(h: FakeHost, slot: number): void {
  h.tapObject(`Carta${slot}`, true);
  h.advance(BATTLE_DEFAULTS.turnLockS + 0.05);
}

describe('battle (G1) — ligação (hospedeiro falso)', () => {
  it('mão = deck do jogador (variável da série) nos slots Carta1..7 com imagem, tipo, nome e descrição; o resto escondido', () => {
    const h = start();
    h.frame();
    expect(visibleSlots(h)).toEqual(['Carta1', 'Carta2', 'Carta3']);
    expect(h.state(child(h, 'Carta1', 'Imagem')).image).toBe('img-agua');
    expect(h.state(child(h, 'Carta1', 'Tipo')).image).toBe('tipo-Agua');
    expect(child(h, 'Carta2', 'Nome').text).toBe('Carta Grama');
    expect(child(h, 'Carta3', 'Desc').text).toBe('remédio');
    expect(child(h, 'Carta1', 'Carta1').text).toBe('Carta Agua');
    // os filhos importados (ocultos) aparecem junto
    expect(h.state(child(h, 'Carta1', 'Imagem')).visible).toBe(true);
    expect(h.state('Carta4').visible).toBe(false);
    // PreSetarSld: números, mesa, overlays e bloqueio escondidos; barras cheias
    for (const n of ['AddRem', 'AddRemIni', 'SuaCarta', 'CartaDele', 'Vitória', '5', 'Bloqueio', 'Aviso'])
      expect(h.state(n).visible, n).toBe(false);
    expect(h.state('HP').clip).toBeNull();
    expect(h.state('IniMagem').brightness).toBe(1);
    expect(h.music).toEqual([]);
  });

  it('jogar uma carta: some da mão; a animação do slide a cada turno (mesa voando e esmaecendo, números girando em 0,75 s); barras em 0,85 s; toques bloqueados até 1,8 s', () => {
    const h = start({ enemy: 'Rival', seed: 5 });
    h.frame();
    h.tapObject('Carta1', true);
    h.frame();
    expect(h.state('Carta1').visible).toBe(false);
    expect(h.state(child(h, 'Carta1', 'Imagem')).visible).toBe(false);
    expect(h.state('SuaCarta').visible).toBe(true);
    expect(h.state(child(h, 'SuaCarta', 'Imagem')).image).toBe('img-agua');
    expect(h.state('CartaDele').visible).toBe(true);
    // entram voando: a sua da esquerda, a dele da direita (fora do palco no começo)
    expect(h.state('SuaCarta').x).toBeLessThan(371);
    expect(h.state('CartaDele').x).toBeGreaterThan(487);
    const enemyImg = h.state(child(h, 'CartaDele', 'Imagem')).image;
    expect(['img-fogo', 'img-normal']).toContain(enemyImg);
    // Agua × Fogo: -20 no inimigo, -4 no jogador; Agua × Normal: -10 e -6
    const fire = enemyImg === 'img-fogo';
    expect(h.state('AddRemIni').text).toBe(fire ? '-20' : '-10');
    expect(h.state('AddRem').text).toBe(fire ? '-4' : '-6');
    // os números aparecem em 0,75 s (girando)
    expect(h.state('AddRem').visible).toBe(false);
    expect(h.state('Bloqueio').visible).toBe(true);
    // barras ainda não mudaram
    expect(h.state('HP').clip).toBeNull();
    expect(h.state('IniMagem').brightness).toBe(1);
    // toque durante o bloqueio NÃO joga
    h.tapObject('Carta2', true);
    h.advance(0.5);
    expect(h.state('Carta2').visible).toBe(true);
    // 0,75 s: a mesa chegou (pose de repouso) e os números começam a girar
    h.advance(0.27);
    expect(h.state('SuaCarta').x).toBeCloseTo(371);
    expect(h.state('CartaDele').x).toBeCloseTo(487);
    expect(h.state('AddRem').visible).toBe(true);
    expect(h.state('AddRem').rot).toBeGreaterThan(0);
    // 0,85 s: barras
    h.advance(0.08);
    expect(h.state('IniMagem').brightness).toBeCloseTo(fire ? 10 / 30 : 20 / 30);
    // o HP do SUB é espelhado: o lado parado no referencial do objeto é a DIREITA (= esquerda na tela)
    expect(h.state('HP').clip?.left).toBeCloseTo(fire ? 4 / 50 : 6 / 50);
    // 1,5 s: a mesa esmaeceu e saiu; os números ficam
    h.advance(0.7);
    expect(h.state('SuaCarta').visible).toBe(false);
    expect(h.state('CartaDele').visible).toBe(false);
    expect(h.state('AddRem').visible).toBe(true);
    expect(h.state('AddRem').rot).toBe(0);
    expect(h.state('AddRem').opacity).toBe(1);
    // 1,8 s: libera
    expect(h.state('Bloqueio').visible).toBe(true);
    h.advance(0.3);
    expect(h.state('Bloqueio').visible).toBe(false);
    h.tapObject('Carta2', true);
    h.frame();
    expect(h.state('Carta2').visible).toBe(false);
  });

  it('passar a vez: a carta sorteada volta à mão; sem usada, o aviso do slide aparece (texto do próprio Aviso)', () => {
    const h = start({ enemy: 'Curandeiro', seed: 2 });
    h.frame();
    h.tapObject('PassarVez', true);
    h.frame();
    expect(h.state('Aviso').visible).toBe(true);
    expect(h.state('Aviso').text).toBe('aviso do slide');
    expect(h.state('SuaCarta').visible).toBe(false);
    expect(h.state('CartaDele').visible).toBe(true);
    expect(h.state('AddRem').text).toBe('+5');
    expect(h.state('AddRemIni').text).toBe('+12');
    h.advance(2);
    playSlot(h, 1);
    expect(visibleSlots(h)).toEqual(['Carta2', 'Carta3']);
    h.tapObject('PassarVez', true);
    h.advance(2);
    expect(visibleSlots(h)).toEqual(['Carta1', 'Carta2', 'Carta3']);
    // sem objeto Aviso: o aviso vai para o toast do player
    const t = start({ objects: battleObjects({ noNotice: true }) });
    t.frame();
    t.tapObject('PassarVez', true);
    t.frame();
    expect(t.toasts).toHaveLength(1);
  });

  it('vitória: overlay com a recompensa REAL da tabela → toque → go.win() SEM aplicar recompensa', () => {
    const h = start({ enemy: 'Rival', deck: ['Carta Agua', 'Carta Agua', 'Carta Agua'], seed: 4 });
    h.frame();
    for (let i = 1; i <= 3 && h.state('Vitória').visible === false; i++) playSlot(h, i);
    expect(h.state('Vitória').visible).toBe(true);
    expect(h.state(child(h, 'Vitória', 'Caixa 3')).text).toBe('40 Credits');
    expect(h.state(child(h, 'Vitória', 'Caixa 1')).text).toBe('Recompensas:');
    expect(h.state('IniMagem').brightness).toBe(0);
    // toque cedo demais (antes de overlayTapDelayS) não conta
    h.tap(480, 270, true);
    h.frame();
    expect(h.ended).toBe(false);
    h.advance(0.5);
    h.tap(480, 270, true);
    h.frame();
    expect(h.outcome).toBe('win');
    // a recompensa é das ações do resultado (pular = vencer): o módulo não mexe no dinheiro
    expect(h.vars['Dinheiro']).toBe(7);
    expect(h.errors).toEqual([]);
  });

  it('recompensa sem número no texto: ganha a linha; recompensa 0 mantém o texto', () => {
    const h = start({
      enemy: 'Rival',
      deck: ['Carta Agua', 'Carta Agua', 'Carta Agua'],
      objects: battleObjects({ rewardText: 'Uma piada' }),
    });
    h.frame();
    for (let i = 1; i <= 3 && !h.state('Vitória').visible; i++) playSlot(h, i);
    expect(h.state(child(h, 'Vitória', 'Caixa 3')).text).toBe('Uma piada\n+40 C');
  });

  it('derrota: overlay de morte (5 no ep1, 4 no ep2/3) → toque (ou Enter) → go.lose()', () => {
    for (const lose of ['5', '4']) {
      const h = start({ enemy: 'Brutamontes', objects: battleObjects({ lose }) });
      h.frame();
      playSlot(h, 1);
      expect(h.state(lose).visible).toBe(true);
      expect(h.state('Vitória').visible).toBe(false);
      h.advance(0.5);
      if (lose === '5') h.tap(10, 10, true);
      else h.tapAction('confirm');
      h.frame();
      expect(h.outcome).toBe('lose');
    }
  });

  it('teclado (PC): ←/→ destacam a carta (e o Passar Vez), Enter joga', () => {
    const h = start();
    h.frame();
    h.tapAction('right');
    h.frame();
    expect(h.state('Carta1').highlight).not.toBeNull();
    h.tapAction('right');
    h.frame();
    expect(h.state('Carta1').highlight).toBeNull();
    expect(h.state('Carta2').highlight).not.toBeNull();
    h.tapAction('left');
    h.frame();
    h.tapAction('left');
    h.frame();
    // ←← a partir da 2ª: a 1ª e depois dá a volta para o "Passar Vez"
    expect(h.state('PassarVez').highlight).not.toBeNull();
    h.tapAction('confirm');
    h.frame();
    expect(h.state('Bloqueio').visible).toBe(true);
    expect(h.state('SuaCarta').visible).toBe(false);
    expect(h.state('PassarVez').highlight).toBeNull();
  });

  it('devWin: inimigo a 0 (retrato preto) e o hospedeiro termina com win; nova execução recomeça com a vida cheia', () => {
    const h = start({ enemy: 'Brutamontes' });
    h.frame();
    h.devWin();
    expect(h.outcome).toBe('win');
    // retry = o slide de novo: estado limpo (controlador por execução)
    const again = start({ enemy: 'Brutamontes' });
    again.frame();
    expect(again.state('IniMagem').brightness).toBe(1);
    expect(again.state('HP').clip).toBeNull();
    expect(visibleSlots(again)).toEqual(['Carta1', 'Carta2', 'Carta3']);
  });

  it('variante original pela configuração do jogador (prefs.modules → ctx.config.variant)', () => {
    const h = start({ enemy: 'Rival', config: { variant: 'original' }, deck: ['Carta Agua'], seed: 9 });
    h.frame();
    playSlot(h, 1);
    h.tapObject('PassarVez', true);
    h.frame();
    // Fogo 9 → 20 ou Normal 6 → 13, sem +5
    expect(['-20', '-13']).toContain(h.state('AddRem').text);
  });

  it('não consegue começar (sem inimigo, inimigo fora da tabela, slide sem os objetos) → erro registrado e PULAR', () => {
    const cases: { params: Record<string, JsonValue>; objects: FakeObjectSpec[]; msg: RegExp }[] = [
      { params: {}, objects: battleObjects(), msg: /params\.enemy/ },
      { params: { enemy: 'Fantasma' }, objects: battleObjects(), msg: /Fantasma/ },
      { params: { enemy: 'Rival' }, objects: battleObjects().filter((o) => o.name !== 'HP'), msg: /"HP"/ },
    ];
    for (const c of cases) {
      const h = startFakeModule(MODULE.module, {
        objects: c.objects,
        params: c.params,
        tables: TABLES,
        vars: { cards: ['Carta Agua'], Vida: 50 },
        strict: false,
      });
      h.frame();
      expect(h.errors.join('\n')).toMatch(c.msg);
      expect(h.outcome).toBe('skip');
    }
  });

  it('cartas do deck fora da tabela são ignoradas (log); vida máxima inválida → 100 (log)', () => {
    const h = startFakeModule(MODULE.module, {
      objects: battleObjects(),
      params: { enemy: 'Rival' },
      tables: TABLES,
      vars: { cards: ['Carta Agua', 'Inexistente', 'Carta Fogo'], Vida: 'x' },
    });
    h.frame();
    expect(visibleSlots(h)).toEqual(['Carta1', 'Carta2']);
    expect(child(h, 'Carta2', 'Nome').text).toBe('Carta Fogo');
    expect(h.logs.join('\n')).toMatch(/Inexistente/);
    expect(h.logs.join('\n')).toMatch(/100/);
  });

  it('o bloqueio do turno conta só o tempo dos QUADROS (dt do relógio do jogo), em pedaços; toque durante o bloqueio não joga', () => {
    // O que este teste prova: o turno não usa outro relógio — o 1,8 s é a soma dos dt entregues, em qualquer
    // divisão. A PAUSA de verdade (o runtime para de chamar onTick e congela o relógio do jogo) não existe no
    // falso: é medida no Edge (❚❚ no meio do turno: 3 s parado, o bloqueio termina 1,33 s / 1,53 s depois do ⏵
    // — seção G1 do CONTRACT); o `purity.test.ts` impede relógio de parede no módulo.
    const h = start({ seed: 5 });
    h.frame();
    h.tapObject('Carta1', true);
    h.frame();
    expect(h.state('Bloqueio').visible).toBe(true);
    h.advance(1.0);
    expect(h.state('Bloqueio').visible).toBe(true);
    h.tapObject('Carta2', true);
    h.advance(0.75);
    expect(h.state('Bloqueio').visible).toBe(true);
    expect(h.state('Carta2').visible).toBe(true);
    h.advance(0.1);
    expect(h.state('Bloqueio').visible).toBe(false);
    // o toque que chegou no bloqueio não ficou guardado para depois
    expect(h.state('Carta2').visible).toBe(true);
  });

  it('o toque que FECHA a pausa (⏵) não vale: o quadro com o relógio do jogo parado não lê toque nem conta tempo', () => {
    // O runtime confere a pausa no começo do quadro (o relógio do jogo NÃO anda), processa a entrada (o toque no
    // ⏵ fecha a pausa) e já chama o tick do módulo com dt > 0 e a MESMA entrada — medido no Edge: a vitória
    // terminava sozinha no ⏵. O falso não tem pausa: aqui o quadro é reproduzido congelando o relógio do jogo
    // (`ctx.elapsed`) só nele; dt > 0 e o toque são os do runtime.
    const resumeFrame = (h: FakeHost, input: () => void, dt = 1 / 60): void => {
      const real = h.ctx.elapsed.bind(h.ctx);
      const frozen = real();
      h.ctx.elapsed = () => frozen;
      try {
        input();
        h.frame(dt);
      } finally {
        h.ctx.elapsed = real;
      }
    };
    // vitória: o ⏵ (canto de cima, fora da mão) não termina a luta; o toque seguinte, sim
    const h = start({ enemy: 'Rival', deck: ['Carta Agua', 'Carta Agua', 'Carta Agua'], seed: 4 });
    h.frame();
    for (let i = 1; i <= 3 && !h.state('Vitória').visible; i++) playSlot(h, i);
    expect(h.state('Vitória').visible).toBe(true);
    h.advance(0.5);
    resumeFrame(h, () => h.tap(53, 50, true));
    expect(h.ended).toBe(false);
    h.advance(0.2);
    expect(h.ended).toBe(false);
    expect(h.state('Vitória').visible).toBe(true);
    h.tap(480, 270, true);
    h.frame();
    expect(h.outcome).toBe('win');
    // derrota: idem
    const d = start({ enemy: 'Brutamontes' });
    d.frame();
    playSlot(d, 1);
    expect(d.state('5').visible).toBe(true);
    d.advance(0.5);
    resumeFrame(d, () => d.tap(53, 50, true));
    d.advance(0.2);
    expect(d.ended).toBe(false);
    d.tap(10, 10, true);
    d.frame();
    expect(d.outcome).toBe('lose');
    // escolha: uma pausa com o ⏵ em cima da mão não joga a carta; o quadro não conta no bloqueio do turno
    const c = start({ seed: 5 });
    c.frame();
    resumeFrame(c, () => c.tapObject('Carta1', true));
    expect(c.state('Carta1').visible).toBe(true);
    expect(c.state('Bloqueio').visible).toBe(false);
    c.tapObject('Carta1', true);
    c.frame();
    expect(c.state('Bloqueio').visible).toBe(true);
    c.advance(BATTLE_DEFAULTS.turnLockS - 0.05);
    // o quadro do ⏵ (0,1 s de dt, o máximo do runtime) com o relógio do jogo parado não conta: o bloqueio segue
    resumeFrame(c, () => undefined, 0.1);
    expect(c.state('Bloqueio').visible).toBe(true);
    c.advance(0.1);
    expect(c.state('Bloqueio').visible).toBe(false);
    expect([h.errors, d.errors, c.errors].flat()).toEqual([]);
  });

  it('deck sem nenhuma carta JOGÁVEL (vazio ou só fora da tabela) → não começa: erro registrado e PULAR (nunca uma luta sem mão)', () => {
    for (const deck of [[], ['Fantasma', 'Outra']]) {
      const h = startFakeModule(MODULE.module, {
        objects: battleObjects(),
        params: { enemy: 'Rival' },
        tables: TABLES,
        vars: { cards: deck, Vida: 50 },
        strict: false,
      });
      h.frame();
      expect(h.errors.join('\n'), JSON.stringify(deck)).toMatch(/nenhuma carta da tabela/);
      expect(h.outcome, JSON.stringify(deck)).toBe('skip');
    }
  });
});

describe('battle (G1) — animações da timeline do slide, reproduzidas pelo módulo', () => {
  it('números: entram girando em 0,75 s e SAEM girando a partir de 2,0 s (somem em 2,75 s), como a timeline do slide', () => {
    const h = start({ seed: 5 });
    h.frame();
    h.tapObject('Carta1', true);
    h.frame();
    h.advance(1.0);
    expect(h.state('AddRem').visible).toBe(true);
    expect(h.state('AddRem').rot).toBeGreaterThan(0);
    h.advance(0.6);
    expect(h.state('AddRem').rot).toBe(0);
    expect(h.state('AddRem').opacity).toBe(1);
    // o bloqueio sai em 1,8 s; os números saem depois (a animação segue no turno seguinte)
    h.advance(0.6);
    expect(h.state('Bloqueio').visible).toBe(false);
    expect(h.state('AddRem').visible).toBe(true);
    expect(h.state('AddRem').opacity).toBeLessThan(1);
    expect(h.state('AddRem').rot).toBeGreaterThan(0);
    h.advance(0.7);
    expect(h.state('AddRem').visible).toBe(false);
    expect(h.state('AddRemIni').visible).toBe(false);
  });

  it('um turno novo antes do fim recomeça a animação (números escondidos até 0,75 s de novo)', () => {
    const h = start({ seed: 5 });
    h.frame();
    playSlot(h, 1);
    expect(h.state('AddRem').visible).toBe(true);
    h.tapObject('Carta2', true);
    h.frame();
    expect(h.state('AddRem').visible).toBe(false);
    expect(h.state('SuaCarta').visible).toBe(true);
  });

  it('Aviso: cai do topo em 0,25 s, fica, sobe a partir de 1,5 s e some em 1,75 s', () => {
    const h = start({ enemy: 'Curandeiro', seed: 2 });
    h.frame();
    const baseY = 13;
    h.tapObject('PassarVez', true);
    h.frame();
    expect(h.state('Aviso').visible).toBe(true);
    expect(h.state('Aviso').y).toBeLessThan(baseY);
    h.advance(0.3);
    expect(h.state('Aviso').y).toBeCloseTo(baseY);
    h.advance(1.3);
    expect(h.state('Aviso').visible).toBe(true);
    expect(h.state('Aviso').y).toBeLessThan(baseY);
    h.advance(0.2);
    expect(h.state('Aviso').visible).toBe(false);
    expect(h.state('Aviso').y).toBeCloseTo(baseY);
  });
});

it('módulo battle registrado com a opção do balanceamento original', () => {
  expect(MODULE.name).toBe('battle');
  expect(MODULE.owner).toBe('G1');
  expect(MODULE.options?.[0]).toMatchObject({ key: 'variant', on: 'original' });
  const cfg: BattleConfig = readConfig({ variant: 'original', passTurn: { heal: 3 } }, BATTLE_DEFAULTS).config;
  // a variante vence a configuração (original = 0 de cura)
  expect(cfg.passTurn.heal).toBe(0);
});
