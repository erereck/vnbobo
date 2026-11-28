/**
 * BATALHA DE CARTAS (CartaCore, ep1/ep2). Dono: G1 (`docs/PLANO_F2.md` §G1). A simulação mora em
 * `rules.ts` (pura); aqui só a LIGAÇÃO com os objetos do slide `Inimigo` (o `SetarSld`/`PreSetarSld`, o
 * `EscolherCarta`/`PassarVez` e o `RemoverCartas` do VBA).
 *
 * Contrato com o perfil (G8 — `packages/modules/CONTRACT.md`, seção G1): roda no slide da batalha
 * (`Slide.challenge.module` ou `Slide.module`) com `params.enemy` = nome na tabela de inimigos; vitória =
 * `go.win()` depois do toque no overlay `Vitória` (a RECOMPENSA fica nas ações do resultado — pular =
 * vencer; o overlay só MOSTRA o valor real da tabela), derrota = `go.lose()` depois do toque no overlay de
 * morte (`5`/`4`). O módulo nunca navega nem mexe na música (a do slide). Objetos pelo nome
 * (`config.names`): `Carta1..7` (mão), `PassarVez`, `HP`, `IniMagem`, `AddRem`/`AddRemIni`,
 * `SuaCarta`/`CartaDele`, `Vitória`, `5`|`4`; opcionais `Aviso`, `Bloqueio`.
 *
 * Entrada: toque/clique numa carta da mão ou em "Passar Vez" (`tappedFirst`, sobre a caixa do grupo);
 * no PC também ←/→ escolhem (destaque) e Enter/Espaço jogam; nos overlays, tocar ou Enter continua. O toque
 * que FECHA a pausa (⏵) não conta (`createResumeGuard`).
 */
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { createBar } from '../kit/hud.ts';
import { ACTION, tappedFirst } from '../kit/input.ts';
import { requireObjects, setVisibleDeep, slots } from '../kit/sprites.ts';
import type { BuiltinModule } from '../types.ts';
import { createNotice, createTurnAnimation } from './anim.ts';
import { paintCard, readCardTable, readDeck, readEnemy, readTypeImages } from './cards.ts';
import { BATTLE_DEFAULTS } from './config.ts';
import { playTurn, rewardText, startBattle, type BattleState, type TurnResult } from './rules.ts';
import { createResumeGuard } from './touch.ts';

/** Cor do destaque da carta escolhida pelo teclado. */
const SELECT_COLOR = '#FFD54A';

type Phase = 'choose' | 'turn' | 'won' | 'lost';

function numberVar(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** Texto "-18+5" do VBA (`MudarDanoShp`: dano e depois cura; `MudarDanoShpInimigo`: cura e depois dano). */
const deltaText = (damage: number, heal: number, healFirst: boolean): string => {
  const d = damage > 0 ? `-${damage}` : '';
  const h = heal > 0 ? `+${heal}` : '';
  return healFirst ? h + d : d + h;
};

function createBattle(ctx: ModuleContext): GameController {
  const { config: cfg } = configFor(ctx, BATTLE_DEFAULTS);
  const n = cfg.names;

  // --- dados ---------------------------------------------------------------------------------------
  const enemyName = ctx.params['enemy'];
  if (typeof enemyName !== 'string' || !enemyName) throw new Error('battle: falta params.enemy');
  const enemy = readEnemy(ctx.table(cfg.enemyTable), enemyName);
  if (!enemy) throw new Error(`battle: inimigo "${enemyName}" não está na tabela "${cfg.enemyTable}"`);
  const cards = readCardTable(ctx.table(cfg.cardTable));
  const unknownEnemyCards = [...new Set(enemy.deck.filter((c) => !cards.has(c)))];
  if (!enemy.deck.length || unknownEnemyCards.length)
    throw new Error(
      `battle: deck do inimigo "${enemyName}" inválido${unknownEnemyCards.length ? ` (cartas fora da tabela: ${unknownEnemyCards.join(', ')})` : ' (vazio)'}`,
    );
  const types = readTypeImages(ctx.table(cfg.typeTable));
  const deck = readDeck(ctx.vars.get(cfg.deckVar));
  const unknownHand = deck.filter((c) => !cards.has(c));
  if (unknownHand.length) ctx.log(`battle: cartas do deck fora da tabela (ignoradas): ${unknownHand.join(', ')}`);
  let hand = deck.filter((c) => cards.has(c));
  // sem carta jogável (deck vazio ou só cartas fora da tabela — save/perfil de outra versão; a pausa não deixa
  // chegar a 0) a luta só teria "Passar Vez" e nunca seria vencida: não começa → erro registrado + PULAR
  // (a regra de toda falha ao começar — PLANO_F2 §1.6; o jogo nunca trava)
  if (!hand.length)
    throw new Error(
      `battle: o deck do jogador (variável "${cfg.deckVar}") não tem nenhuma carta da tabela "${cfg.cardTable}"${deck.length ? ` (${deck.join(', ')})` : ' (vazio)'}`,
    );
  if (hand.length > cfg.handSize) {
    ctx.log(`battle: deck com ${hand.length} cartas; a mão usa as ${cfg.handSize} primeiras`);
    hand = hand.slice(0, cfg.handSize);
  }
  const maxVar = numberVar(ctx.vars.get(cfg.maxHpVar));
  if (maxVar === null) ctx.log(`battle: variável "${cfg.maxHpVar}" sem vida máxima válida; usando 100`);
  const playerMax = maxVar ?? 100;

  // --- objetos -------------------------------------------------------------------------------------
  const loseName = n.lose.find((name) => ctx.find(name) !== null) ?? n.lose[0] ?? '5';
  const handNames = hand.map((_, i) => `${n.card}${i + 1}`);
  requireObjects(ctx, 'battle', [
    n.pass,
    n.hp,
    n.enemyPortrait,
    n.playerDelta,
    n.enemyDelta,
    n.playerCard,
    n.enemyCard,
    n.win,
    loseName,
    ...handNames,
  ]);
  const slotObjs = slots(ctx, n.card, cfg.handSize);
  const passBtn = ctx.obj(n.pass);
  const playerDelta = ctx.obj(n.playerDelta);
  const enemyDelta = ctx.obj(n.enemyDelta);
  const playerCard = ctx.obj(n.playerCard);
  const enemyCard = ctx.obj(n.enemyCard);
  const portrait = ctx.obj(n.enemyPortrait);
  const winOverlay = ctx.obj(n.win);
  const loseOverlay = ctx.obj(loseName);
  const lock = ctx.find(n.lock);
  const notice = ctx.find(n.notice);

  // --- estado inicial (PreSetarSld + SetarSld + SetarCartas) ----------------------------------------
  let state: BattleState = startBattle(hand, playerMax, enemy);
  const anchor = (['left', 'right', 'top', 'bottom'] as const).find((a) => a === cfg.hpAnchor) ?? 'left';
  const hpBar = createBar(ctx.obj(n.hp), { anchor });
  const handFullText = cfg.messages.handFull || notice?.text || 'Nenhuma carta para devolver à mão';
  const aviso = createNotice(notice, cfg.noticeAnim, (text) => ctx.ui.toast(text));
  playerDelta.visible = false;
  enemyDelta.visible = false;
  aviso.hide();
  for (const g of [playerCard, enemyCard, winOverlay, loseOverlay]) setVisibleDeep(g, false);
  if (lock) setVisibleDeep(lock, false);
  slotObjs.forEach((slot, i) => {
    if (!slot) return;
    const name = state.hand[i];
    const card = name !== undefined ? cards.get(name) : undefined;
    if (card) paintCard(slot, card, types, slot.name);
    setVisibleDeep(slot, !!card);
  });
  setVisibleDeep(passBtn, true);

  const showBars = (): void => {
    hpBar.set(state.playerHp / state.playerMax);
    portrait.brightness = state.enemyHp / state.enemyMax;
  };
  showBars();

  const turnAnim = createTurnAnimation(
    { mine: playerCard, theirs: enemyCard, stageW: ctx.stage.w },
    [playerDelta, enemyDelta],
    cfg.turnAnim,
    (o) => setVisibleDeep(o, false),
  );

  let phase: Phase = 'choose';
  let phaseTime = 0;
  let barsShown = true;
  let last: TurnResult | null = null;
  /** Escolha pelo teclado (índice em `choices()`), `-1` = nenhuma. */
  let selected = -1;
  let highlighted: ObjectApi | null = null;

  /** Alvos da mão agora, na ordem da tela: slots não usados e depois "Passar Vez". */
  const choices = (): { obj: ObjectApi; choice: number | 'pass' }[] => {
    const out: { obj: ObjectApi; choice: number | 'pass' }[] = [];
    state.hand.forEach((_, i) => {
      const slot = slotObjs[i];
      if (slot && !state.used[i]) out.push({ obj: slot, choice: i });
    });
    out.push({ obj: passBtn, choice: 'pass' });
    return out;
  };

  const setHighlight = (obj: ObjectApi | null): void => {
    if (highlighted === obj) return;
    highlighted?.highlight(null);
    highlighted = obj;
    obj?.highlight(SELECT_COLOR);
  };

  /** Números do turno: o texto agora; aparecem na animação (`deltaAtS`). */
  const setDelta = (obj: ObjectApi, text: string): void => {
    obj.text = text;
    obj.visible = false;
  };

  const play = (choice: number | 'pass'): void => {
    turnAnim.stop();
    const turn = playTurn(state, choice, enemy, cards, cfg, ctx.rand);
    state = turn.state;
    last = turn.result;
    const r = turn.result;
    setHighlight(null);
    selected = -1;
    aviso.hide();
    // a mão: carta jogada sai; ao passar, a sorteada volta
    if (r.slot !== null) {
      const slot = slotObjs[r.slot];
      if (slot) setVisibleDeep(slot, false);
    }
    if (r.returned !== null) {
      const slot = slotObjs[r.returned];
      if (slot) setVisibleDeep(slot, true);
    }
    // cartas na mesa (nCartinha): a sua só quando jogou (ao passar, só a do inimigo)
    const mine = r.playerCard !== null ? cards.get(r.playerCard) : undefined;
    if (mine) {
      paintCard(playerCard, mine, types);
      setVisibleDeep(playerCard, true);
    } else setVisibleDeep(playerCard, false);
    const theirs = cards.get(r.enemyCard);
    if (theirs) paintCard(enemyCard, theirs, types);
    setVisibleDeep(enemyCard, true);
    setDelta(playerDelta, deltaText(r.playerDamage, r.playerHeal, false));
    setDelta(enemyDelta, deltaText(r.enemyDamage, r.enemyHeal, true));
    turnAnim.play(!!mine);
    if (r.handFull) aviso.show(handFullText);
    if (lock) setVisibleDeep(lock, true);
    phase = 'turn';
    phaseTime = 0;
    barsShown = false;
  };

  const endTurn = (): void => {
    turnAnim.stop();
    if (lock) setVisibleDeep(lock, false);
    if (!barsShown) {
      showBars();
      barsShown = true;
    }
    phaseTime = 0;
    if (last?.outcome === 'lose') {
      setVisibleDeep(loseOverlay, true);
      phase = 'lost';
    } else if (last?.outcome === 'win') showVictory();
    else phase = 'choose';
  };

  const showVictory = (): void => {
    // o texto da recompensa: a caixa logo abaixo do rótulo "Recompensas"
    const texts = winOverlay.children().filter((c) => c.text.trim() !== '');
    const label = texts.find((c) => c.text.trim().startsWith(cfg.rewardLabel));
    if (label) {
      const below = texts
        .filter((c) => c !== label && c.bounds().y > label.bounds().y)
        .sort((a, b) => a.bounds().y - b.bounds().y)[0];
      if (below) below.text = rewardText(below.text, enemy.reward, cfg.rewardLine);
    }
    setVisibleDeep(winOverlay, true);
    phase = 'won';
  };

  const keyboard = (): void => {
    const list = choices();
    const move = (ctx.input.pressed(ACTION.right) ? 1 : 0) - (ctx.input.pressed(ACTION.left) ? 1 : 0);
    if (move !== 0) {
      selected = selected < 0 ? (move > 0 ? 0 : list.length - 1) : (selected + move + list.length) % list.length;
      setHighlight(list[selected]?.obj ?? null);
    } else if (selected >= list.length) {
      selected = list.length - 1;
      setHighlight(list[selected]?.obj ?? null);
    }
    if (selected >= 0 && ctx.input.pressed(ACTION.confirm)) {
      const c = list[selected];
      if (c) play(c.choice);
    }
  };

  /** O quadro em que a pausa fechou (o toque no ⏵) não vale: nem toque nem tempo (`touch.ts`). */
  const resumeFrame = createResumeGuard(ctx);

  return {
    tick(dt) {
      if (resumeFrame(dt)) return;
      phaseTime += dt;
      turnAnim.tick(dt);
      aviso.tick(dt);
      switch (phase) {
        case 'choose': {
          const list = choices();
          const hit = tappedFirst(
            ctx,
            list.map((c) => c.obj),
          );
          const c = hit ? list.find((x) => x.obj === hit) : undefined;
          if (c) play(c.choice);
          else keyboard();
          break;
        }
        case 'turn':
          if (!barsShown && phaseTime >= cfg.barUpdateAtS) {
            showBars();
            barsShown = true;
          }
          if (phaseTime >= cfg.turnLockS) endTurn();
          break;
        case 'won':
        case 'lost':
          if (phaseTime >= cfg.overlayTapDelayS && (ctx.input.taps().length > 0 || ctx.input.pressed(ACTION.confirm))) {
            if (phase === 'won') ctx.go.win();
            else ctx.go.lose();
          }
          break;
      }
    },
    devWin() {
      // o cheat U: o inimigo a 0 (estado coerente) — o hospedeiro termina com `win` em seguida
      state = { ...state, enemyHp: 0 };
      showBars();
    },
  };
}

/**
 * `ready` desde a W6 (16/10/2026, arquiteto de plantão — pedido 1 da G8): o perfil da G8 tirou os cliques dos
 * overlays que o módulo controla (`moduleControlled.battle`) e levou a navegação do pegador ao `onWin` (a casa
 * assombrada esconde o inimigo); a aceitação `node local/.cache/g1/edge.ts raw` deu Dinheiro 0 → 50 sem emulação e
 * os testes do player que usavam o desafio da fixture como CARTÃO passaram a registrar nenhum módulo.
 */
export const MODULE: BuiltinModule = {
  name: 'battle',
  title: 'Batalha de cartas',
  status: 'ready',
  owner: 'G1',
  options: [
    {
      key: 'variant',
      label: 'Batalha com o balanceamento original',
      kind: 'toggle',
      on: 'original',
      help: 'Passar a vez sem cura e com o dano antigo; sorteio do inimigo como no PowerPoint.',
    },
  ],
  module: defineGame({
    id: 'battle',
    title: 'Batalha de cartas',
    create: createBattle,
  }),
};
