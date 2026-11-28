/**
 * Tempo do slide. Duas formas, as duas no relógio do JOGO (a pausa congela):
 * - `ctx.after`/`ctx.every`/`ctx.elapsed()` do hospedeiro (eventos);
 * - os relógios PUROS abaixo, avançados pelo `dt` do `tick` — preferidos na SIMULAÇÃO (separada da
 *   renderização, testável sem objetos e sem hospedeiro): `Countdown` (o "Timerzão" do Heli, os 5 s
 *   da cirurgia), `Interval` (nascer uma velha por segundo, um cano a cada 2,25 s — com período
 *   variável) e `Cooldown` (um tiro por vez).
 */
import type { ObjectApi } from '@vnbobo/runtime/core';

/** Contagem regressiva em segundos. */
export class Countdown {
  private total: number;
  private remaining: number;
  constructor(seconds: number) {
    this.total = Math.max(0, seconds);
    this.remaining = this.total;
  }
  update(dt: number): void {
    if (dt > 0) this.remaining = Math.max(0, this.remaining - dt);
  }
  /** Segundos restantes (≥ 0). */
  get left(): number {
    return this.remaining;
  }
  /** Segundos inteiros para mostrar (arredonda para CIMA: "90s" até passar 1 s). */
  get wholeLeft(): number {
    // `+ 0` tira o -0 do fim (`Math.ceil(-1e-9)` = -0; pedido G3.3, W5)
    return Math.ceil(this.remaining - 1e-9) + 0;
  }
  /** Fração restante 1 → 0 (barras de tempo). */
  get fraction(): number {
    return this.total > 0 ? this.remaining / this.total : 0;
  }
  get done(): boolean {
    return this.remaining <= 0;
  }
  reset(seconds: number = this.total): void {
    this.total = Math.max(0, seconds);
    this.remaining = this.total;
  }
}

/** Dispara a cada `period` s; `update` devolve quantas vezes disparou neste passo (0, 1, …). */
export class Interval {
  period: number;
  private acc = 0;
  constructor(period: number, opts: { fireAtStart?: boolean } = {}) {
    this.period = period;
    if (opts.fireAtStart) this.acc = period;
  }
  update(dt: number): number {
    if (!(this.period > 0)) return 0;
    this.acc += Math.max(0, dt);
    let n = 0;
    while (this.acc >= this.period) {
      this.acc -= this.period;
      n++;
    }
    return n;
  }
  reset(): void {
    this.acc = 0;
  }
}

/** Recarga: `ready` depois de `seconds` desde o último `trigger`. */
export class Cooldown {
  readonly seconds: number;
  private wait = 0;
  constructor(seconds: number) {
    this.seconds = seconds;
  }
  update(dt: number): void {
    if (dt > 0) this.wait = Math.max(0, this.wait - dt);
  }
  get ready(): boolean {
    return this.wait <= 0;
  }
  /** Usa (se pronto) e devolve se usou. */
  trigger(): boolean {
    if (!this.ready) return false;
    this.wait = this.seconds;
    return true;
  }
}

/**
 * Texto que mostra uma contagem (`"90s"`): devolve a função de atualizar, que só escreve no objeto
 * quando o texto muda (sem reescrever o DOM a cada quadro).
 */
export function countdownText(
  obj: ObjectApi,
  cd: Countdown,
  format: (seconds: number) => string = (s) => `${s}s`,
): () => void {
  let last: string | null = null;
  const update = (): void => {
    const t = format(cd.wholeLeft);
    if (t !== last) {
      last = t;
      obj.text = t;
    }
  };
  update();
  return update;
}
