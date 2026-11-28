/**
 * Toque com tolerância para alvos PEQUENOS do módulo (G1: os botões da pausa têm 32 pt de altura e as setas
 * ⏴ e o "Sim"/"Cancelar" do painel 22–42 pt — 15–28 px a 800×360). A MESMA regra da ampliação do player
 * (`render/src/hit.ts`, `minTouchPx`): alvo menor que o mínimo cresce até ele (centrado), dentro da caixa
 * vence e, fora, o MAIS PRÓXIMO ganha. O módulo só vê o ponto do toque (`taps()`), então passa também os
 * botões do RUNTIME vizinhos (Salvar, Voltar ao menu…) como CONCORRENTES: o toque mais perto deles é deles
 * (o player já os ampliou e rodou a ação) e o módulo não faz nada — sem toque duplo. Pedido ao arquiteto
 * (pedido 5 da G1): o `tapped` usar o alvo que o player já escolheu. Aqui também o detector do quadro em que a
 * pausa fechou (`createResumeGuard`: o toque no ⏵ não vale para o módulo).
 */
import type { Rect } from '@vnbobo/format';
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';

/**
 * Detector do quadro em que a PAUSA FECHOU (devolve `true` nele: o módulo pula o quadro — nem entrada nem tempo).
 *
 * O runtime confere a pausa no COMEÇO do quadro (o relógio do jogo não anda), processa a entrada — o toque no ⏵
 * da pausa fecha a pausa — e, já sem pausa, chama o `tick` do módulo do slide com `dt` > 0 e a MESMA entrada: o
 * toque que fechou a pausa chegava ao módulo em `taps()`. Medido no Edge (3ª rodada da revisão e W5, 14/10): pausa
 * sobre o overlay de vitória/derrota → ⏵ → a luta terminava sozinha, sem o toque do jogador no overlay. É o único
 * quadro em que o `tick` recebe `dt` > 0 com o relógio do JOGO (`ctx.elapsed()`) parado; numa sobreposição (deck na
 * pausa) o relógio é o real e nunca para.
 *
 * LIMITE (medido no Edge, W5): só acha o quadro quando a pausa ABRIU entre quadros (o ❚❚ do player, toque ou mouse —
 * o caminho do celular). Pausa aberta por TECLA (Esc/P) abre DENTRO de um quadro que já andou o relógio do jogo sem
 * chamar o módulo; aí o quadro do ⏵ fica igual a um quadro comum para o módulo (o relógio andou um quadro, o `dt` é
 * de um quadro) e o toque passa. A correção de verdade é no runtime (pedido 6 da G1: não entregar ao módulo do slide
 * a entrada do quadro em que a pausa fechou) — aí este detector deixa de achar quadros e pode sair.
 */
export function createResumeGuard(ctx: ModuleContext): (dt: number) => boolean {
  let last = ctx.elapsed();
  return (dt) => {
    const now = ctx.elapsed();
    const moved = now - last;
    last = now;
    return dt > 0 && moved < dt / 2;
  };
}

/** Caixa aumentada até `minPt` em cada eixo (centrada; nunca encolhe). */
export function grow(r: Rect, minPt: number): Rect {
  const w = Math.max(r.w, minPt);
  const h = Math.max(r.h, minPt);
  return { x: r.x - (w - r.w) / 2, y: r.y - (h - r.h) / 2, w, h };
}

/** Distância do ponto à caixa (0 dentro). */
function distance(r: Rect, p: { x: number; y: number }): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/**
 * Alvo mínimo em pt do PALCO equivalente a `px` px CSS na tela de referência (o celular em paisagem,
 * 800×360: o palco de 960×540 pt fica com 0,667 px/pt → 44 px = 66 pt). Em telas maiores o alvo fica maior
 * que 44 px (o mais próximo continua vencendo, então só cresce a área de quem estava sozinho).
 */
export function minTargetPt(stage: { w: number; h: number }, px: number, screen: { w: number; h: number }): number {
  const scale = Math.min(screen.w / stage.w, screen.h / stage.h);
  return Number.isFinite(scale) && scale > 0 ? px / scale : px;
}

/**
 * O alvo (visível) tocado neste quadro: dentro da caixa vence; fora, vale a caixa aumentada até `minPt` e o
 * MAIS PRÓXIMO ganha; empate (caixas sobrepostas) = o primeiro da lista — passe na ordem de CIMA para baixo.
 * `boxOf` = a caixa de cada alvo na tela (padrão `bounds()`; filhos de um grupo que o módulo moveu precisam
 * do deslocamento). Concorrentes (botões do runtime) entram na lista como qualquer alvo: quem chama ignora
 * quando o vencedor é um deles.
 */
export function tappedNearest(
  ctx: ModuleContext,
  targets: readonly (ObjectApi | null)[],
  minPt: number,
  boxOf: (o: ObjectApi) => Rect = (o) => o.bounds(),
): ObjectApi | null {
  for (const t of ctx.input.taps()) {
    let best: ObjectApi | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const o of targets) {
      if (!o || !o.visible) continue;
      const b = boxOf(o);
      const g = grow(b, minPt);
      if (t.x < g.x || t.x > g.x + g.w || t.y < g.y || t.y > g.y + g.h) continue;
      const d = distance(b, t);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    if (best) return best;
  }
  return null;
}
