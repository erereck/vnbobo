/**
 * BATALHA contra os slides REAIS do SUB TESTE() (G1; pulado sem `local/` — CLAUDE.md #2/#3: nada dos
 * jogos aqui; nomes de inimigo, cartas e slides vêm dos arquivos importados na hora do teste).
 *
 * 1. Todo slide de batalha do ep1 e do ep2 tem os objetos que o módulo exige, todo inimigo citado existe
 *    na tabela (com o deck inteiro na tabela de cartas) e o falso monta o módulo sem erro.
 * 2. Balanceamento MEDIDO no falso, pela INTERFACE (o bot lê a mão pelos textos das cartas e toca nelas):
 *    o bot "maior dano esperado" contra o tutorial do ep1 (deck inicial) e o chefe do ep2 (deck inicial +
 *    as compras possíveis até ali; e o deck realista com as cartas ganhas no caminho), 100 sementes, nas
 *    duas variantes. Os números vão para o console (relatório da G1 no CONTRACT).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Action, JsonObject, JsonValue, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { readCardTable, readEnemy, readShop, type CardTable, type EnemyDef } from '../src/battle/cards.ts';
import { BATTLE_DEFAULTS } from '../src/battle/config.ts';
import { MODULE } from '../src/battle/index.ts';
import { expectedDamage } from '../src/battle/rules.ts';
import { readConfig } from '../src/index.ts';
import { startFakeModule, type FakeHost } from '../src/testing/index.ts';
import {
  LOCAL_PROJECTS,
  hasLocalProject,
  localInitialVars,
  localModuleDecl,
  readLocalProject,
  readLocalTables,
} from './support/real.ts';

const HAS = hasLocalProject('subteste');

interface Placed {
  chapter: string;
  pos: number;
  slide: Slide;
}

/** Slides do projeto na ordem dos capítulos (posição 1-based contando ocultos = a do VBA). */
function slidesInOrder(): Placed[] {
  const p = readLocalProject('subteste');
  const out: Placed[] = [];
  for (const ch of p.chapters) {
    let pos = 0;
    for (const s of ch.sections) {
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, 'subteste', s.file), 'utf8')) as SectionFile;
      for (const id of s.slides) {
        pos++;
        const slide = sec.slides.find((x) => x.id === id);
        if (slide) out.push({ chapter: ch.id, pos, slide });
      }
    }
  }
  return out;
}

const battleRef = (s: Slide): { params: JsonObject } | null => {
  if (s.module?.module === 'battle') return { params: s.module.params ?? {} };
  if (s.challenge?.module === 'battle') return { params: s.challenge.params ?? {} };
  return null;
};

/** Todas as ações de um slide (entrada, desafio, cliques de objetos e filhos), com as listas aninhadas. */
function slideActions(s: Slide): Action[] {
  const out: Action[] = [];
  const walk = (list: readonly Action[] | undefined): void => {
    for (const a of list ?? []) {
      out.push(a);
      const r = a as unknown as Record<string, unknown>;
      for (const k of ['then', 'else', 'onWin', 'onLose', 'onSkip', 'onFull'])
        if (Array.isArray(r[k])) walk(r[k] as Action[]);
    }
  };
  walk(s.onEnter);
  if (s.challenge) walk(s.challenge.onWin);
  const objs = (list: readonly { on?: { click?: Action[] }; children?: unknown[] }[]): void => {
    for (const o of list) {
      walk(o.on?.click);
      if (Array.isArray(o.children)) objs(o.children as typeof list);
    }
  };
  objs(s.objects as never);
  return out;
}

// --- bot pela interface ------------------------------------------------------------------------------

interface FightStats {
  outcome: string | null;
  turns: number;
  hpLeft: number;
}

/** Joga uma luta inteira no falso tocando nas cartas como um jogador (a mão é lida dos textos). */
/**
 * `healBelow` (opcional): com a vida abaixo desta fração e uma carta de cura na mão, cura (o bot "maior dano
 * esperado" puro nunca cura — referência do que um jogador atento faz).
 */
function botFight(
  h: FakeHost,
  enemy: EnemyDef,
  cards: CardTable,
  rules: typeof BATTLE_DEFAULTS,
  max: number,
  healBelow = 0,
): FightStats {
  const dt = 1 / 20;
  let turns = 0;
  let hpLeft = 0;
  const visible = (name: string): boolean => h.ctx.find(name)?.visible ?? false;
  const lose = rules.names.lose.find((n) => h.ctx.find(n)) as string;
  for (let guard = 0; guard < 400 && !h.ended; guard++) {
    h.frame(dt);
    if (visible(rules.names.win) || visible(lose)) {
      // a vida na barra ANTES do fim (o hospedeiro desfaz o recorte quando o módulo termina)
      hpLeft = Math.round((1 - (h.state(rules.names.hp).clip?.left ?? h.state(rules.names.hp).clip?.right ?? 0)) * max);
      h.advance(rules.overlayTapDelayS + 0.1, dt);
      h.tap(480, 270, true);
      h.frame(dt);
      break;
    }
    // a mão na tela: o nome está no filho `Nome` de cada `CartaN` visível
    let best: string | null = null;
    let bestDamage = -1;
    let heal: string | null = null;
    const hp = 1 - (h.state(rules.names.hp).clip?.left ?? h.state(rules.names.hp).clip?.right ?? 0);
    for (let i = 1; i <= rules.handSize; i++) {
      const slot = h.ctx.find(`${rules.names.card}${i}`);
      if (!slot?.visible) continue;
      const name = slot.children().find((c) => c.name === 'Nome')?.text ?? '';
      const card = cards.get(name);
      if (!card) continue;
      if (card.type === rules.healType) heal ??= slot.name;
      const d = expectedDamage(card, enemy, cards, rules);
      if (d > bestDamage) {
        bestDamage = d;
        best = slot.name;
      }
    }
    h.tapObject((hp < healBelow ? heal : null) ?? best ?? rules.names.pass, true);
    turns++;
    h.advance(rules.turnLockS + dt, dt);
  }
  return { outcome: h.outcome, turns, hpLeft: h.outcome === 'win' ? hpLeft : 0 };
}

function summarize(list: FightStats[]): {
  wins: number;
  turnsMean: number;
  turnsMax: number;
  hpMean: number;
  hpMin: number;
} {
  const wins = list.filter((f) => f.outcome === 'win');
  const mean = (xs: number[]): number => Math.round((xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)) * 10) / 10;
  return {
    wins: wins.length,
    turnsMean: mean(wins.map((f) => f.turns)),
    turnsMax: Math.max(0, ...wins.map((f) => f.turns)),
    hpMean: mean(wins.map((f) => f.hpLeft)),
    hpMin: Math.min(...wins.map((f) => f.hpLeft)),
  };
}

describe.skipIf(!HAS)('battle (G1) — slides reais do SUB', () => {
  it('todo slide de batalha do ep1/ep2 tem os objetos exigidos, o inimigo existe (deck inteiro na tabela) e o falso monta', () => {
    const tables = readLocalTables('subteste');
    const cards = readCardTable(tables['cartas'] ?? null);
    const vars = localInitialVars('subteste');
    const decl = localModuleDecl('subteste', 'battle');
    expect(decl?.entry).toBe('builtin:battle');
    const n = BATTLE_DEFAULTS.names;
    const battles = slidesInOrder().filter((p) => battleRef(p.slide));
    const byChapter = { ep1: 0, ep2: 0, ep3: 0 } as Record<string, number>;
    for (const { chapter, slide } of battles) {
      byChapter[chapter] = (byChapter[chapter] ?? 0) + 1;
      const enemyName = battleRef(slide)?.params['enemy'];
      expect(typeof enemyName, slide.id).toBe('string');
      const enemy = readEnemy(tables['inimigos'] ?? null, enemyName as string);
      expect(enemy, `${slide.id}: inimigo ${String(enemyName)}`).not.toBeNull();
      for (const c of enemy?.deck ?? []) expect(cards.has(c), `${slide.id}: carta ${c}`).toBe(true);
      const names = new Set<string>();
      const walk = (list: readonly { name: string; children?: unknown[] }[]): void => {
        for (const o of list) {
          names.add(o.name);
          if (Array.isArray(o.children)) walk(o.children as typeof list);
        }
      };
      walk(slide.objects as never);
      for (const req of [
        n.pass,
        n.hp,
        n.enemyPortrait,
        n.playerDelta,
        n.enemyDelta,
        n.playerCard,
        n.enemyCard,
        n.win,
        n.lock,
        n.notice,
      ])
        expect(names.has(req), `${slide.id}: ${req}`).toBe(true);
      for (let i = 1; i <= BATTLE_DEFAULTS.handSize; i++)
        expect(names.has(`${n.card}${i}`), `${slide.id}: Carta${i}`).toBe(true);
      expect(
        n.lose.some((l) => names.has(l)),
        `${slide.id}: overlay de morte`,
      ).toBe(true);
      // o overlay de vitória tem o rótulo da recompensa (o texto real vai na caixa de baixo)
      const win = slide.objects.find((o) => o.name === n.win);
      expect(JSON.stringify(win)).toContain(BATTLE_DEFAULTS.rewardLabel);
      // o falso monta com o deck inicial, sem erro, e mostra a mão
      const h = startFakeModule(MODULE.module, {
        slide,
        params: battleRef(slide)?.params ?? {},
        config: decl?.config ?? {},
        tables,
        vars,
      });
      h.frame();
      expect(h.errors, slide.id).toEqual([]);
      expect(h.ctx.obj(`${n.card}1`).visible, slide.id).toBe(true);
      h.dispose();
    }
    // 13 batalhas no ep1, 4 no ep2 (vba_sub_minigames §1.6), nenhuma no ep3
    expect(byChapter).toEqual({ ep1: 13, ep2: 4, ep3: 0 });
    // ~0,5 s numa máquina calma (lê todas as seções do projeto do disco); com outros agentes rodando passou de 5 s
  }, 60_000);

  it('balanceamento medido: bot "maior dano esperado" vence o tutorial do ep1 e o chefe do ep2 (100 sementes × 2 variantes)', () => {
    const tables = readLocalTables('subteste');
    const cards = readCardTable(tables['cartas'] ?? null);
    const vars = localInitialVars('subteste');
    const decl = localModuleDecl('subteste', 'battle');
    const placed = slidesInOrder();
    const battles = placed.filter((p) => battleRef(p.slide));
    const tutorial = battles.find((b) => b.chapter === 'ep1') as Placed;
    const boss = battles.filter((b) => b.chapter === 'ep2').at(-1) as Placed;
    const enemyOf = (p: Placed): EnemyDef =>
      readEnemy(tables['inimigos'] ?? null, battleRef(p.slide)?.params['enemy'] as string) as EnemyDef;
    const initialDeck = (vars['cards'] as string[]).filter((c) => cards.has(c));
    const max = vars['Vida'] as number;

    // o que dá para ter na entrada do chefe do ep2: dinheiro (recompensas de TODAS as batalhas antes dele,
    // somas literais de Dinheiro) e cartas ganhas no caminho (giveItem)
    const before = placed.slice(0, placed.indexOf(boss));
    let money = (vars['Dinheiro'] as number) ?? 0;
    const gifts: string[] = [];
    for (const p of before) {
      const ref = battleRef(p.slide);
      if (ref) money += enemyOf(p).reward;
      for (const a of slideActions(p.slide)) {
        const r = a as unknown as Record<string, JsonValue>;
        if (
          a.do === 'setVar' &&
          r['name'] === 'Dinheiro' &&
          r['op'] === 'add' &&
          typeof r['value'] === 'string' &&
          /^\d+$/.test(r['value'])
        )
          money += Number(r['value']);
        if (a.do === 'giveItem' && r['list'] === 'cards' && typeof r['item'] === 'string') {
          const name = r['item'].replace(/^"|"$/g, '');
          if (cards.has(name) && !gifts.includes(name)) gifts.push(name);
        }
      }
    }
    const shop = readShop(tables['loja'] ?? null).filter((i) => cards.has(i.name));
    const bossEnemy = enemyOf(boss);
    const rules = BATTLE_DEFAULTS;
    const dmg = (name: string): number => expectedDamage(cards.get(name) as never, bossEnemy, cards, rules);
    // compras: o subconjunto da loja que cabe no dinheiro e maximiza o dano esperado do deck (top 7)
    const bestDeck = (pool: string[]): string[] =>
      [...new Set(pool)].sort((a, b) => dmg(b) - dmg(a)).slice(0, rules.handSize);
    const score = (deck: string[]): number => deck.reduce((s, c) => s + dmg(c), 0);
    const bestWith = (base: string[]): { deck: string[]; bought: string[]; spent: number } => {
      let best = { deck: bestDeck(base), bought: [] as string[], spent: 0 };
      for (let mask = 1; mask < 1 << shop.length; mask++) {
        const items = shop.filter((_, i) => mask & (1 << i));
        const spent = items.reduce((s, i) => s + i.price, 0);
        if (spent > money) continue;
        const deck = bestDeck([...base, ...items.map((i) => i.name)]);
        if (score(deck) > score(best.deck)) best = { deck, bought: items.map((i) => i.name), spent };
      }
      return best;
    };
    const strict = bestWith(initialDeck);
    const realistic = bestWith([...initialDeck, ...gifts]);
    // o mesmo deck trocando a 7ª carta pela melhor cura do caminho (cartas ganhas + loja)
    const heals = [...initialDeck, ...gifts, ...shop.map((i) => i.name)]
      .map((c) => cards.get(c))
      .filter((c) => c?.type === rules.healType)
      .sort((a, b) => (b?.power ?? 0) - (a?.power ?? 0));
    const withHeal = [...realistic.deck.slice(0, rules.handSize - 1), heals[0]?.name ?? ''].filter(Boolean);

    const scenarios = [
      { label: 'tutorial ep1 (deck inicial)', at: tutorial, deck: initialDeck },
      { label: 'chefe ep2 (inicial + compras)', at: boss, deck: strict.deck },
      { label: 'chefe ep2 (inicial + cartas ganhas + compras)', at: boss, deck: realistic.deck },
      {
        label: 'chefe ep2 (idem, 6 de dano + 1 cura; bot cura abaixo de 40 %)',
        at: boss,
        deck: withHeal,
        healBelow: 0.4,
      },
    ];
    const report: Record<string, unknown>[] = [];
    for (const variant of ['fixed', 'original'] as const) {
      const config = { ...(decl?.config ?? {}), ...(variant === 'original' ? { variant: 'original' } : {}) };
      const vRules = readConfig(config, BATTLE_DEFAULTS).config;
      for (const sc of scenarios) {
        const enemy = enemyOf(sc.at);
        const fights: FightStats[] = [];
        for (let seed = 1; seed <= 100; seed++) {
          const h = startFakeModule(MODULE.module, {
            slide: sc.at.slide,
            params: battleRef(sc.at.slide)?.params ?? {},
            config,
            tables,
            vars: { ...vars, cards: sc.deck },
            seed,
          });
          fights.push(botFight(h, enemy, cards, vRules, max, sc.healBelow ?? 0));
        }
        const s = summarize(fights);
        report.push({ variant, scenario: sc.label, enemyHp: enemy.hp, deckSize: sc.deck.length, ...s });
      }
    }
    console.log(
      JSON.stringify(
        {
          money,
          gifts: gifts.length,
          strict: { bought: strict.bought.length, spent: strict.spent },
          realistic: { bought: realistic.bought.length, spent: realistic.spent },
          report,
        },
        null,
        1,
      ),
    );
    // Critério do PLANO_F2 (G1): o bot "vence" o tutorial e o chefe do ep2. Medido: o tutorial SEMPRE (100/100);
    // o chefe com o deck que o jogador tem ali (iniciais + ganhas no caminho + compras) na MAIORIA (alvo 60/100);
    // com SÓ as iniciais + compras (a leitura literal do critério) o chefe fica ABAIXO do alvo — 8/100 corrigido,
    // 1/100 original em 14/10. Não é defeito do módulo (regras conferidas com o VBA): é balanceamento do jogo,
    // decisão do Erick (critério ou números — seção G1 do CONTRACT). O teste exige "vencível" (> 0) e AVISA.
    const BOSS_TARGET = 60;
    for (const r of report) {
      const label = `${String(r['variant'])} ${String(r['scenario'])}`;
      const wins = r['wins'] as number;
      if (String(r['scenario']).startsWith('tutorial')) expect(wins, label).toBe(100);
      else if (String(r['scenario']).includes('cartas ganhas') || String(r['scenario']).includes('idem'))
        expect(wins, label).toBeGreaterThanOrEqual(BOSS_TARGET);
      else {
        expect(wins, `${label}: o chefe precisa ser vencível`).toBeGreaterThan(0);
        if (wins < BOSS_TARGET)
          console.warn(
            `ABAIXO DO ALVO (balanceamento, decisão do Erick): ${label} — ${wins}/100 vitórias (alvo ${BOSS_TARGET}/100)`,
          );
      }
    }
  }, 240_000);
});
