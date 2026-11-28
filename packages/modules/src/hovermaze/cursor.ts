/**
 * CURSOR DE TOQUE dos labirintos de hover — o MODELO de referência do pedido 7 da G5 à G7 (DECISOES #8:
 * "labirinto com avatar arrastado"; DIRECAO #24). Puro; dono: G5. O runtime/player NÃO importa este arquivo (o
 * `@vnbobo/runtime` não depende de `@vnbobo/modules`): é a especificação executável do pedido, a base das medidas
 * (`tolerance.ts` × ganho) e o que o roteiro do Edge emula na página até a G7 implementar.
 *
 * Por quê: com a regra `hoverGoals`, o hover avaliado NO DEDO exige erro lateral ≤ 1–1,75 px de tela nos corredores
 * de 7,5–13 px (CONTRACT, seção G5) — só um bot passa. No TOQUE, nos slides com `touch.startZone`, o ponto do
 * hover passa a ser um CURSOR:
 * - nasce no CENTRO da zona de início quando o slide começa e a cada troca de slide (a parede volta ao começo) —
 *   a zona deixa de ser alvo do dedo (a do SUB tem 38×38 pt = 25 px no Android 800×360);
 * - anda de forma RELATIVA: Δcursor = `gain` × Δdedo (pt do palco), preso no palco;
 * - o dedo que desce em QUALQUER lugar não move o cursor; levantar não move; o arrasto seguinte continua DELE (o
 *   trajeto do cursor é contínuo: a varredura do hover — pedido 4 — vale sobre ele, sem "teletransporte");
 * - fica à vista (≥ 44 px), longe do dedo (como num touchpad), e o dedo não cobre o corredor.
 * A exigência sobre o dedo vira σ95 / `gain`. No mouse nada muda (o ponto do hover é o mouse).
 */
import type { Point } from '../kit/collide.ts';

export interface TouchCursorOptions {
  /** Δcursor / Δdedo (0 < gain ≤ 1). */
  gain: number;
  /** Palco (pt): o cursor fica preso nele. */
  stage: { w: number; h: number };
}

/** Trecho que o cursor percorreu num movimento do dedo (o que a varredura do hover testa). */
export interface CursorStep {
  from: Point;
  to: Point;
}

export interface TouchCursor {
  /** Posição (pt do palco) — o ponto em que o hover é avaliado. */
  readonly x: number;
  readonly y: number;
  /** Há um dedo conduzindo o cursor agora? */
  readonly pressed: boolean;
  /** Põe o cursor no ponto (centro da zona de início: início do slide, troca de slide). Solta o dedo. */
  reset(at: Point): void;
  /** O dedo desceu em `finger` (qualquer lugar): o cursor NÃO se move. */
  press(finger: Point): void;
  /** O dedo foi a `finger`: o cursor anda `gain` × Δ (preso no palco). Sem dedo pressionado, nada. */
  drag(finger: Point): CursorStep;
  /** O dedo subiu: o cursor fica onde está. */
  release(): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Cursor relativo com ganho (o modelo do pedido 7). Começa em `at` (o centro da zona de início). */
export function createTouchCursor(at: Point, opts: TouchCursorOptions): TouchCursor {
  if (!(opts.gain > 0 && opts.gain <= 1)) throw new RangeError(`ganho fora de (0, 1]: ${opts.gain}`);
  let x = clamp(at.x, 0, opts.stage.w);
  let y = clamp(at.y, 0, opts.stage.h);
  let finger: Point | null = null;
  return {
    get x() {
      return x;
    },
    get y() {
      return y;
    },
    get pressed() {
      return finger !== null;
    },
    reset(p) {
      x = clamp(p.x, 0, opts.stage.w);
      y = clamp(p.y, 0, opts.stage.h);
      finger = null;
    },
    press(p) {
      finger = { x: p.x, y: p.y };
    },
    drag(p) {
      const from = { x, y };
      if (!finger) return { from, to: from };
      x = clamp(x + opts.gain * (p.x - finger.x), 0, opts.stage.w);
      y = clamp(y + opts.gain * (p.y - finger.y), 0, opts.stage.h);
      finger = { x: p.x, y: p.y };
      return { from, to: { x, y } };
    },
    release() {
      finger = null;
    },
  };
}

/** Onde o dedo pode andar (pt do palco: a tela inteira, faixas incluídas, menos as bordas) e onde ele recomeça. */
export interface FingerArea {
  box: { x: number; y: number; w: number; h: number };
  /** Ponto em que o dedo desce de novo a cada traço (o centro da tela, por exemplo). */
  anchor: Point;
}

/**
 * O INVERSO do cursor: os traços do dedo (cada um = descer, arrastar, levantar) que levam o cursor pelo trajeto
 * `cursorPath` (o 1º ponto = onde o cursor está), com o dedo sempre dentro de `area.box` — quando o próximo passo
 * sairia dela, o dedo levanta e desce de novo em `area.anchor` (como num touchpad). Para o roteiro do Edge e para
 * contar o trabalho do jogador (quantos traços, quanto o dedo anda). Reproduzir os traços em `createTouchCursor`
 * com o mesmo ganho devolve o trajeto (sem o palco cortar).
 */
export function fingerStrokes(cursorPath: readonly Point[], gain: number, area: FingerArea): Point[][] {
  if (!(gain > 0 && gain <= 1)) throw new RangeError(`ganho fora de (0, 1]: ${gain}`);
  const { box, anchor } = area;
  const inBox = (p: Point): boolean => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;
  if (!inBox(anchor)) throw new RangeError('o ponto de recomeço do dedo está fora da área');
  const strokes: Point[][] = [];
  let stroke: Point[] = [{ ...anchor }];
  let f = { ...anchor };
  for (let i = 1; i < cursorPath.length; i++) {
    const a = cursorPath[i - 1] as Point;
    const b = cursorPath[i] as Point;
    const dx = (b.x - a.x) / gain;
    const dy = (b.y - a.y) / gain;
    if (Math.hypot(dx, dy) > Math.min(box.w, box.h) / 2)
      throw new RangeError('passo do trajeto grande demais para a área do dedo (reamostre o trajeto)');
    let next = { x: f.x + dx, y: f.y + dy };
    if (!inBox(next)) {
      // levanta e desce de novo no ponto de recomeço (o cursor fica parado nesse meio-tempo)
      if (stroke.length > 1) strokes.push(stroke);
      f = { ...anchor };
      stroke = [{ ...f }];
      next = { x: f.x + dx, y: f.y + dy };
    }
    f = next;
    stroke.push(f);
  }
  if (stroke.length > 1) strokes.push(stroke);
  return strokes;
}
