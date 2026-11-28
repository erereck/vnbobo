/**
 * DECK na pausa: miniaturas do deck + dinheiro, "Gerenciar Cartas" (cartas completas, painel "apagar?") e
 * a LOJA como modo ("Loja de Cartas"). Dono: G1 (`docs/PLANO_F2.md` §G1). Fonte: `PauseCore` (ep2/ep3) e
 * `Slide4.cls` (ep1): `SetarCartasPause`, `GerenciarCartas`, `SairDoGerenciamento`, `ModificarCarta`,
 * `CancelarPainel`, `ApagarCarta`, `AbrirLoja`/`ComprarCarta`/`FecharLoja`.
 *
 * Roda como `Slide.module` do `Chapter.pauseSlide` (SOBREPOSIÇÃO: sem checkpoint, fora do modo história,
 * relógio real — FORMATO §5.6). Escreve as variáveis do deck e do dinheiro (estado próprio da pausa:
 * `vars.set`, valem na hora e vão para o save). Não termina sozinho: a pausa fecha (`resume`) e o
 * hospedeiro descarta — nada fica pela metade (apagar e comprar são atômicos).
 *
 * Entrada: toques nos botões (pelo TEXTO: "Gerenciar Cartas", "Loja de Cartas", "Sim", "Cancelar"), nas
 * cartas completas, em `Sair`/`SairLoja`; a ação `cancel` (Backspace/X) volta um nível. Os botões do
 * runtime (Salvar, Voltar ao menu, ⏵) continuam com as ações deles. Alvos com a regra do player (44 px na
 * tela de referência, o mais próximo vence — `battle/touch.ts`), com os botões do runtime como concorrentes.
 */
import type { Rect } from '@vnbobo/format';
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { contains } from '../kit/collide.ts';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { createCounter } from '../kit/hud.ts';
import { ACTION } from '../kit/input.ts';
import { requireObjects, setVisibleDeep, slots } from '../kit/sprites.ts';
import { createNotice } from '../battle/anim.ts';
import { createResumeGuard, minTargetPt, tappedNearest } from '../battle/touch.ts';
import { paintCard, readCardTable, readDeck, readTypeImages } from '../battle/cards.ts';
import { SHOP_DEFAULTS, type ShopConfig } from '../shop/config.ts';
import { createShopView, formatMoney, moneyOf, type ShopView } from '../shop/view.ts';
import type { BuiltinModule } from '../types.ts';
import { DECK_DEFAULTS } from './config.ts';
import { removeCard } from './rules.ts';

type Mode = 'menu' | 'manage' | 'shop';

/** Primeiro descendente com o texto (sem espaços nas pontas). */
function byTextDeep(root: ObjectApi, text: string): ObjectApi | null {
  for (const c of root.children()) {
    if (c.text.trim() === text) return c;
    const d = byTextDeep(c, text);
    if (d) return d;
  }
  return null;
}

function createDeck(ctx: ModuleContext): GameController {
  const { config: cfg } = configFor(ctx, DECK_DEFAULTS);
  const nm = cfg.names;
  const cards = readCardTable(ctx.table(cfg.cardTable));
  const types = readTypeImages(ctx.table(cfg.typeTable));
  const thumbNames = Array.from({ length: cfg.max }, (_, i) => `${nm.thumb}${i + 1}`);
  requireObjects(ctx, 'deck', thumbNames);
  const thumbs = slots(ctx, nm.thumb, cfg.max);
  const fulls = slots(ctx, nm.thumb, cfg.max, 1, nm.fullSuffix);
  const dim = ctx.find(nm.dim);
  const back = ctx.find(nm.back);
  const panel = ctx.find(nm.panel);
  const yes = panel ? byTextDeep(panel, cfg.buttons.yes) : null;
  const no = panel ? byTextDeep(panel, cfg.buttons.no) : null;
  const all = ctx.all();
  const byText = (text: string): ObjectApi | null => all.find((o) => o.text.trim() === text) ?? null;
  const manageBtn = byText(cfg.buttons.manage);
  const shopBtn = byText(cfg.buttons.shop);
  /** Botões do player no menu (concorrentes na ampliação: o toque mais perto deles é deles). */
  const runtimeBtns = cfg.buttons.runtime.map(byText);
  const minPt = minTargetPt(ctx.stage, cfg.minTouchPx, cfg.refScreen);
  const canManage = !!(manageBtn && back && panel && yes && no && fulls.every((f) => f !== null));
  if (manageBtn && !canManage) ctx.log('deck: "Gerenciar Cartas" sem as cartas completas/painel/Sair no slide');

  const aviso = createNotice(ctx.find(nm.notice), cfg.noticeAnim, (text) => ctx.ui.toast(text));
  aviso.hide();
  const notify = (text: string): void => aviso.show(text);

  const shopCfg: ShopConfig = {
    ...SHOP_DEFAULTS,
    table: cfg.shopTable,
    money: cfg.money,
    list: cfg.list,
    max: cfg.max,
    cardTable: cfg.cardTable,
    typeTable: cfg.typeTable,
    chargeDuplicate: cfg.chargeDuplicate,
    moneyFormat: cfg.moneyFormat,
    noticeAnim: cfg.noticeAnim,
    minTouchPx: cfg.minTouchPx,
    refScreen: cfg.refScreen,
    names: { ...SHOP_DEFAULTS.names, dim: nm.dim, notice: nm.notice, money: nm.money },
    messages: {
      noMoney: cfg.messages.noMoney,
      deckFull: cfg.messages.deckFull,
      duplicate: cfg.messages.duplicate,
      duplicateCharged: cfg.messages.duplicateCharged,
      bought: cfg.messages.bought,
    },
  };
  let shop: ShopView | null = null;
  if (shopBtn && ctx.find(`${shopCfg.names.item}1`) && ctx.find(shopCfg.names.back))
    shop = createShopView(ctx, shopCfg, notify);
  else if (shopBtn) ctx.log('deck: "Loja de Cartas" sem `Compra1..N`/`SairLoja` no slide');
  const moneyObj = ctx.find(nm.money);
  const money = !shop && moneyObj ? createCounter(moneyObj, (n) => formatMoney(cfg.moneyFormat, n)) : null;

  // cartas fora da tabela (save de outra versão…): ficam na variável (nada some em silêncio), mas não
  // aparecem nem contam — a mão da batalha também só usa as da tabela
  const deck = (): string[] => readDeck(ctx.vars.get(cfg.list)).filter((c) => cards.has(c));
  const unknown = [...new Set(readDeck(ctx.vars.get(cfg.list)).filter((c) => !cards.has(c)))];
  if (unknown.length) ctx.log(`deck: cartas do deck fora da tabela (mantidas, não mostradas): ${unknown.join(', ')}`);

  /** Miniaturas (`SetarCartasPause`/`SairDoGerenciamento`). */
  const showThumbs = (visible: boolean): void => {
    const d = deck();
    thumbs.forEach((t, i) => {
      if (!t) return;
      const card = visible && d[i] !== undefined ? cards.get(d[i]) : undefined;
      if (card) paintCard(t, card, types);
      setVisibleDeep(t, !!card);
    });
  };
  /** Cartas completas (`GerenciarCartas`). */
  const showFulls = (visible: boolean): void => {
    const d = deck();
    fulls.forEach((f, i) => {
      if (!f) return;
      const card = visible && d[i] !== undefined ? cards.get(d[i]) : undefined;
      if (card) paintCard(f, card, types, `${nm.thumb}${i + 1}`);
      setVisibleDeep(f, !!card);
    });
  };

  // painel "apagar?" centrado na carta tocada (`Center Painel, oShp`): o grupo anda, os filhos vão junto na
  // tela mas a caixa deles (`bounds`) é a do slide — o toque é conferido com o deslocamento do painel
  const panelBase: Rect | null = panel ? panel.bounds() : null;
  let panelSlot = -1;
  const panelShift = (): { dx: number; dy: number } =>
    panel && panelBase ? { dx: panel.x - panelBase.x, dy: panel.y - panelBase.y } : { dx: 0, dy: 0 };
  const openPanel = (slot: number): void => {
    const card = fulls[slot];
    if (!panel || !panelBase || !card) return;
    const c = card.bounds();
    panel.x = c.x + c.w / 2 - panelBase.w / 2;
    panel.y = c.y + c.h / 2 - panelBase.h / 2;
    setVisibleDeep(panel, true);
    panelSlot = slot;
  };
  const closePanel = (): void => {
    if (panel) setVisibleDeep(panel, false);
    panelSlot = -1;
  };

  let mode: Mode = 'menu';
  const toMenu = (): void => {
    closePanel();
    if (dim) setVisibleDeep(dim, false);
    if (back) setVisibleDeep(back, false);
    showFulls(false);
    showThumbs(true);
    mode = 'menu';
  };
  const toManage = (): void => {
    if (dim) setVisibleDeep(dim, true);
    if (back) setVisibleDeep(back, true);
    closePanel();
    showThumbs(false);
    showFulls(true);
    mode = 'manage';
  };
  const toShop = (): void => {
    if (!shop) return;
    shop.open();
    mode = 'shop';
  };

  // estado inicial (`Pause`: tudo de gerenciar/loja escondido, dinheiro e miniaturas)
  shop?.close();
  closePanel();
  if (dim) setVisibleDeep(dim, false);
  if (back) setVisibleDeep(back, false);
  showFulls(false);
  showThumbs(true);
  if (shop) shop.refreshMoney();
  else money?.set(moneyOf(ctx, cfg.money));

  /** No gerenciar: ⏴ volta ao menu; carta completa abre o painel "apagar?" nela. */
  const pickCardOrBack = (hit: ObjectApi | null): void => {
    if (!hit) return;
    if (hit === back) toMenu();
    else if (fulls.includes(hit)) openPanel(fulls.indexOf(hit));
  };

  const tickManage = (): void => {
    if (ctx.input.pressed(ACTION.cancel)) {
      if (panelSlot >= 0) closePanel();
      else toMenu();
      return;
    }
    const taps = ctx.input.taps();
    if (!taps.length) return;
    if (panelSlot >= 0 && panel && panelBase) {
      const { dx, dy } = panelShift();
      const boxOf = (o: ObjectApi): Rect => {
        const b = o.bounds();
        return o === yes || o === no ? { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h } : b;
      };
      // no corpo do painel só valem "Sim"/"Cancelar" (as cartas de baixo ficam cobertas; a caixa do PRÓPRIO
      // grupo já inclui o deslocamento escrito pelo módulo); fora dele, os dois concorrem com as cartas e o ⏴
      // — uma carta tocada DENTRO da caixa dela vence o "Sim" ampliado (abre o painel nela, nunca apaga)
      const pb = panel.bounds();
      const inPanel = taps.some((t) => contains(pb, t));
      const choice = tappedNearest(ctx, inPanel ? [yes, no] : [yes, no, back, ...fulls], minPt, boxOf);
      if (choice && choice === yes) {
        // a regra (mínimo, slot) vale sobre as cartas MOSTRADAS; a variável perde só a carta tocada (o
        // índice dela na lista completa, que pode ter cartas fora da tabela antes)
        const raw = readDeck(ctx.vars.get(cfg.list));
        const known = raw.flatMap((c, j) => (cards.has(c) ? [j] : []));
        const r = removeCard(
          known.map((j) => raw[j] as string),
          panelSlot,
          cfg.minDeck,
        );
        if (r.removed) {
          ctx.vars.set(
            cfg.list,
            raw.filter((_, j) => j !== known[panelSlot]),
          );
          // W18 (fechamento; o mesmo do MAL-01): o NOME da carta é dado do autor — troca LITERAL (sem `$&`/`$'`)
          notify(cfg.messages.deleted.replaceAll('{card}', () => r.card));
        } else if (r.reason === 'min') notify(cfg.messages.minDeck.replaceAll('{n}', String(cfg.minDeck)));
        closePanel();
        showFulls(true);
        return;
      }
      if (choice && choice === no) {
        closePanel();
        return;
      }
      if (inPanel) return;
      pickCardOrBack(choice);
      return;
    }
    pickCardOrBack(tappedNearest(ctx, [back, ...fulls], minPt));
  };

  // na sobreposição da pausa o relógio é o real (nunca para); se o deck rodar num SLIDE, o toque no ⏵ que fecha
  // a pausa não vale para ele (`battle/touch.ts`)
  const resumeFrame = createResumeGuard(ctx);

  return {
    tick(dt) {
      if (resumeFrame(dt)) return;
      aviso.tick(dt);
      switch (mode) {
        case 'menu': {
          // os botões do player entram como concorrentes: o toque mais perto do Salvar/Voltar é deles
          const hit = tappedNearest(ctx, [manageBtn, shopBtn, ...runtimeBtns], minPt);
          if (hit && hit === manageBtn && canManage) toManage();
          else if (hit && hit === shopBtn) toShop();
          break;
        }
        case 'manage':
          tickManage();
          break;
        case 'shop': {
          const r = shop?.tick() ?? 'closed';
          if (r === 'changed') shop?.close();
          if (r !== 'idle') toMenu();
          break;
        }
      }
    },
  };
}

/**
 * `ready` (critério da G1 medido no Edge — seção G1 do CONTRACT): sem o `module: deck` no `pauseSlide` (passo
 * da G8) nada muda para o jogador — a pausa segue sem módulo, como hoje.
 */
export const MODULE: BuiltinModule = {
  name: 'deck',
  title: 'Gerenciar cartas',
  status: 'ready',
  owner: 'G1',
  module: defineGame({
    id: 'deck',
    title: 'Gerenciar cartas',
    create: createDeck,
  }),
};
