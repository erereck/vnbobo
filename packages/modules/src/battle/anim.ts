/**
 * Animações dos slides de batalha e da pausa reproduzidas pelo módulo (G1). A timeline desses slides tem
 * a animação do TURNO e do AVISO, mas ela só roda na entrada do slide (com os objetos ainda ocultos); o
 * VBA só ligava/desligava a visibilidade. Aqui o módulo toca a MESMA animação (mesmos objetos, tempos e
 * direções — DECISOES #19) a cada turno/aviso, no relógio do jogo (`tick(dt)`).
 *
 * Escrever pose/opacidade pelo módulo também tira o estado de SAÍDA que a timeline deixou aplicado
 * (sem isso, `visible = true` não mostrava o objeto — medido no Edge; pedido 4 da G1).
 */
import type { ObjectApi } from '@vnbobo/runtime/core';

/** `decel = 1` do PowerPoint: a velocidade cai linearmente até 0. */
export const easeOut = (p: number): number => 1 - (1 - p) * (1 - p);
/** `accel = 1` do PowerPoint: a velocidade sobe linearmente a partir de 0. */
export const easeIn = (p: number): number => p * p;

const frac = (t: number, start: number, dur: number): number =>
  dur <= 0 ? (t >= start ? 1 : 0) : Math.max(0, Math.min(1, (t - start) / dur));

export interface NoticeTiming {
  /** Entrada (cai do topo, desacelerando). */
  inS: number;
  /** Tempo parado até a saída começar (desde o início da entrada). */
  holdS: number;
  /** Saída (sobe para fora do topo). */
  outS: number;
}

export interface Notice {
  /** Mostra (com `text`, se dado) e recomeça a animação. */
  show(text?: string): void;
  hide(): void;
  /** Um quadro (`dt` em s). */
  tick(dt: number): void;
  readonly visible: boolean;
}

/**
 * O `Aviso` do SUB (`Avisar` do VBA): na timeline do slide, "Fly In" do topo em 0,25 s e "Fly Out" para o
 * topo em 1,5 s. Sem objeto, `fallback` (o toast do player).
 */
export function createNotice(obj: ObjectApi | null, timing: NoticeTiming, fallback: (text: string) => void): Notice {
  const baseY = obj?.y ?? 0;
  let t = -1;
  const reset = (): void => {
    if (!obj) return;
    obj.y = baseY;
    obj.opacity = 1;
  };
  const notice: Notice = {
    show(text) {
      if (!obj) {
        if (text !== undefined) fallback(text);
        return;
      }
      if (text !== undefined) obj.text = text;
      obj.visible = true;
      t = 0;
      notice.tick(0);
    },
    hide() {
      t = -1;
      if (!obj) return;
      obj.visible = false;
      reset();
    },
    tick(dt) {
      if (!obj || t < 0) return;
      t += dt;
      const top = -obj.h;
      if (t < timing.holdS) obj.y = top + (baseY - top) * easeOut(frac(t, 0, timing.inS));
      else if (t < timing.holdS + timing.outS) obj.y = baseY + (top - baseY) * frac(t, timing.holdS, timing.outS);
      else notice.hide();
    },
    get visible() {
      return t >= 0;
    },
  };
  return notice;
}

export interface TurnTiming {
  flyS: number;
  fadeS: number;
  deltaAtS: number;
  deltaInS: number;
  deltaOutAtS: number;
  deltaOutS: number;
}

/**
 * A animação do turno (timeline do slide de batalha): as cartas da mesa entram voando (a sua da esquerda,
 * a dele da direita, desacelerando) e esmaecem acelerando; os números entram girando e esmaecendo
 * (desacelerando) e depois saem girando (acelerando). `play` recomeça; `tick` anda; `finishTable` encerra a
 * mesa (fim do bloqueio). O zoom do original não existe na API (só pose, giro e opacidade).
 */
export function createTurnAnimation(
  table: { mine: ObjectApi; theirs: ObjectApi; stageW: number },
  deltas: readonly ObjectApi[],
  timing: TurnTiming,
  hideDeep: (o: ObjectApi) => void,
): { play(mine: boolean): void; tick(dt: number): void; stop(): void } {
  const rest = { mine: table.mine.x, theirs: table.theirs.x };
  let t = -1;
  let withMine = false;
  let tableOn = false;
  const tableParts = (): [ObjectApi, number, number][] => {
    const out: [ObjectApi, number, number][] = [[table.theirs, table.stageW, rest.theirs]];
    if (withMine) out.unshift([table.mine, -table.mine.w, rest.mine]);
    return out;
  };
  const endTable = (): void => {
    if (!tableOn) return;
    tableOn = false;
    for (const [o, , to] of tableParts()) {
      hideDeep(o);
      o.opacity = 1;
      o.x = to;
    }
  };
  const apply = (): void => {
    if (tableOn) {
      if (t >= timing.flyS + timing.fadeS) endTable();
      else
        for (const [o, from, to] of tableParts()) {
          o.x = from + (to - from) * easeOut(frac(t, 0, timing.flyS));
          o.opacity = 1 - easeIn(frac(t, timing.flyS, timing.fadeS));
        }
    }
    for (const d of deltas) {
      if (t < timing.deltaAtS) {
        d.visible = false;
        continue;
      }
      if (t >= timing.deltaOutAtS + timing.deltaOutS) {
        d.visible = false;
        d.opacity = 1;
        d.rot = 0;
        continue;
      }
      d.visible = d.text !== '';
      if (t < timing.deltaOutAtS) {
        const p = easeOut(frac(t, timing.deltaAtS, timing.deltaInS));
        d.opacity = p;
        d.rot = 360 * (1 - p);
      } else {
        const p = easeIn(frac(t, timing.deltaOutAtS, timing.deltaOutS));
        d.opacity = 1 - p;
        d.rot = 360 * p;
      }
    }
    if (t >= timing.deltaOutAtS + timing.deltaOutS && !tableOn) t = -1;
  };
  return {
    play(mine) {
      endTable();
      withMine = mine;
      tableOn = true;
      t = 0;
      apply();
    },
    tick(dt) {
      if (t < 0) return;
      t += dt;
      apply();
    },
    stop() {
      endTable();
    },
  };
}
