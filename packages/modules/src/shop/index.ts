/**
 * LOJA de cartas. Dono: G1 (`docs/PLANO_F2.md` §G1).
 *
 * Decisão (registrada no CONTRACT, seção G1): na PAUSA do SUB a loja é um MODO do módulo `deck` — a
 * sobreposição roda UM módulo (`Slide.module` do `pauseSlide`) e um `startModule shop` pelo botão
 * descartaria o deck. Este módulo `shop` é a loja SOZINHA, para um slide de loja (ou `startModule shop`
 * num jogo novo): abre direto, compra com as mesmas regras (`rules.ts`) e termina com `go.win()` quando o
 * jogador sai (`SairLoja` ou a ação `cancel`). As compras já valem na hora (variáveis da série), então
 * "pular" a loja (modo história) só não compra nada.
 */
import type { ModuleContext } from '@vnbobo/runtime/core';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { createNotice } from '../battle/anim.ts';
import { createResumeGuard } from '../battle/touch.ts';
import type { BuiltinModule } from '../types.ts';
import { SHOP_DEFAULTS } from './config.ts';
import { createShopView } from './view.ts';

function createShop(ctx: ModuleContext): GameController {
  const { config: cfg } = configFor(ctx, SHOP_DEFAULTS);
  const aviso = createNotice(ctx.find(cfg.names.notice), cfg.noticeAnim, (text) => ctx.ui.toast(text));
  aviso.hide();
  const view = createShopView(ctx, cfg, (text) => aviso.show(text));
  view.open();
  /** Num slide (não na pausa), o toque no ⏵ que fecha a pausa não vale para a loja (`battle/touch.ts`). */
  const resumeFrame = createResumeGuard(ctx);
  return {
    tick(dt) {
      if (resumeFrame(dt)) return;
      aviso.tick(dt);
      if (view.tick() === 'closed') ctx.go.win();
    },
  };
}

/** `ready`: mesmas regras e ligação do modo loja do deck (medidos no Edge) + a saída medida sozinha. */
export const MODULE: BuiltinModule = {
  name: 'shop',
  title: 'Loja de cartas',
  status: 'ready',
  owner: 'G1',
  module: defineGame({
    id: 'shop',
    title: 'Loja de cartas',
    create: createShop,
  }),
};
