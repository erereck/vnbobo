/**
 * Ligação da LOJA com os objetos da pausa (`AbrirLoja`/`ComprarCarta`/`FecharLoja` do PauseCore). Dono:
 * G1. Usada pelo módulo `shop` (sozinho) e pelo modo loja do módulo `deck` (na sobreposição da pausa, que
 * roda um módulo só). A regra da compra é pura (`rules.ts`); aqui só objetos, variáveis e avisos.
 */
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { createCounter, type Counter } from '../kit/hud.ts';
import { ACTION } from '../kit/input.ts';
import { findDeep, setVisibleDeep } from '../kit/sprites.ts';
import { paintCard, readCardTable, readDeck, readShop, readTypeImages, type ShopItem } from '../battle/cards.ts';
import { minTargetPt, tappedNearest } from '../battle/touch.ts';
import type { ShopConfig } from './config.ts';
import { buyCard, type BuyResult } from './rules.ts';

export interface ShopView {
  readonly isOpen: boolean;
  /** `AbrirLoja`: preenche `Compra1..N` com a tabela e mostra a loja. */
  open(): void;
  /** `FecharLoja`. */
  close(): void;
  /**
   * Um quadro com a loja aberta (toques/teclas): `closed` = o jogador saiu; `changed` = o dinheiro ou o
   * deck mudou (a compra); `idle` = nada (ou só um aviso).
   */
  tick(): 'idle' | 'closed' | 'changed';
  /** Reescreve o HUD de dinheiro (`Dinheiros`) com o valor da variável. */
  refreshMoney(): void;
}

/** Variável numérica (dinheiro): não-número = 0. */
export const moneyOf = (ctx: ModuleContext, name: string): number => {
  const v = ctx.vars.get(name);
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

/** `{n}` → valor. */
export const formatMoney = (format: string, n: number): string => format.replaceAll('{n}', String(n));

export function createShopView(ctx: ModuleContext, cfg: ShopConfig, notify: (text: string) => void): ShopView {
  const nm = cfg.names;
  const items = readShop(ctx.table(cfg.table));
  const cards = readCardTable(ctx.table(cfg.cardTable));
  const types = readTypeImages(ctx.table(cfg.typeTable));
  // slots `Compra1..N` que existem no slide (o VBA tinha 5 fixos)
  const slotObjs: ObjectApi[] = [];
  for (let i = 1; ; i++) {
    const o = ctx.find(`${nm.item}${i}`);
    if (!o) break;
    slotObjs.push(o);
  }
  if (items.length > slotObjs.length)
    ctx.log(`shop: ${items.length} itens na tabela e ${slotObjs.length} slots no slide; os do fim ficam de fora`);
  const back = ctx.obj(nm.back);
  const dim = ctx.find(nm.dim);
  const shade = ctx.find(nm.shade);
  const moneyObj = ctx.find(nm.money);
  const money: Counter | null = moneyObj ? createCounter(moneyObj, (n) => formatMoney(cfg.moneyFormat, n)) : null;
  /** Item de cada slot (null = slot sem item ou carta fora da tabela). */
  const slotItem: (ShopItem | null)[] = slotObjs.map((_, i) => {
    const it = items[i];
    if (!it) return null;
    if (!cards.has(it.name)) {
      ctx.log(`shop: carta "${it.name}" da loja fora da tabela de cartas`);
      return null;
    }
    return it;
  });
  let isOpen = false;
  const minPt = minTargetPt(ctx.stage, cfg.minTouchPx, cfg.refScreen);

  const message = (r: BuyResult, card: string): string => {
    const m = cfg.messages;
    const t =
      r === 'bought'
        ? m.bought
        : r === 'duplicate'
          ? cfg.chargeDuplicate
            ? m.duplicateCharged
            : m.duplicate
          : r === 'noMoney'
            ? m.noMoney
            : m.deckFull;
    // W18 (fechamento; o mesmo do MAL-01): o NOME da carta é dado do autor — troca LITERAL (sem `$&`/`$'`)
    return t.replaceAll('{card}', () => card);
  };

  const view: ShopView = {
    get isOpen() {
      return isOpen;
    },
    open() {
      slotObjs.forEach((slot, i) => {
        const it = slotItem[i];
        const card = it ? cards.get(it.name) : undefined;
        if (it && card) {
          paintCard(slot, card, types, slot.name);
          const price = findDeep(slot, nm.price);
          if (price) price.text = String(it.price);
        }
        setVisibleDeep(slot, !!card);
      });
      for (const o of [dim, shade, back]) if (o) setVisibleDeep(o, true);
      view.refreshMoney();
      isOpen = true;
    },
    close() {
      for (const o of [...slotObjs, shade, back]) if (o) setVisibleDeep(o, false);
      if (dim) setVisibleDeep(dim, false);
      isOpen = false;
    },
    tick() {
      if (!isOpen) return 'idle';
      if (ctx.input.pressed(ACTION.cancel)) {
        view.close();
        return 'closed';
      }
      const hit = tappedNearest(ctx, [back, ...slotObjs], minPt);
      if (!hit) return 'idle';
      if (hit === back) {
        view.close();
        return 'closed';
      }
      const it = slotItem[slotObjs.indexOf(hit)];
      if (!it) return 'idle';
      const before = moneyOf(ctx, cfg.money);
      // o máximo (e a repetida) contam só as cartas JOGÁVEIS — as da tabela, as mesmas que a pausa mostra e a
      // batalha põe na mão; as de fora (save de outra versão) ficam na variável, na mesma posição
      const raw = readDeck(ctx.vars.get(cfg.list));
      const out = buyCard(
        before,
        raw.filter((c) => cards.has(c)),
        it,
        cfg,
      );
      if (out.charged) ctx.vars.set(cfg.money, out.money);
      if (out.result === 'bought') ctx.vars.set(cfg.list, [...raw, it.name]);
      notify(message(out.result, it.name));
      if (!out.charged) return 'idle';
      view.refreshMoney();
      return 'changed';
    },
    refreshMoney() {
      money?.set(moneyOf(ctx, cfg.money));
    },
  };
  return view;
}
