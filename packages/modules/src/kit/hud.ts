/**
 * HUD sobre objetos do slide: barra (vida, tempo) por RECORTE, contador de texto e aviso temporário
 * (o "-18" do dano, o `Aviso` do VBA). Só escrevem no objeto quando o valor muda.
 */
import type { ModuleContext, ObjectApi, TimerHandle } from '@vnbobo/runtime/core';

export interface Bar {
  /** Fração cheia 0..1 (fora disso é limitada). */
  set(fraction: number): void;
  readonly value: number;
}

/**
 * Barra que esvazia por recorte, sem mudar o tamanho do desenho (o HP do CartaCore deslocava a imagem
 * dentro do recorte; aqui o efeito é o mesmo). `anchor` = lado que fica parado (padrão `left`: esvazia
 * da direita para a esquerda).
 */
export function createBar(obj: ObjectApi, opts: { anchor?: 'left' | 'right' | 'top' | 'bottom' } = {}): Bar {
  const anchor = opts.anchor ?? 'left';
  let value = Number.NaN;
  const bar: Bar = {
    set(fraction) {
      const f = Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : 0;
      if (f === value) return;
      value = f;
      const cut = 1 - f;
      if (cut <= 0) obj.setClip(null);
      else if (anchor === 'left') obj.setClip({ right: cut });
      else if (anchor === 'right') obj.setClip({ left: cut });
      else if (anchor === 'top') obj.setClip({ bottom: cut });
      else obj.setClip({ top: cut });
    },
    get value() {
      return value;
    },
  };
  bar.set(1);
  return bar;
}

export interface Counter {
  set(n: number): void;
  readonly value: number;
}

/** Número num texto (`"12"`, `"100 C"`, `"90s"`), escrito só quando muda. */
export function createCounter(obj: ObjectApi, format: (n: number) => string = (n) => String(n)): Counter {
  let value = Number.NaN;
  return {
    set(n) {
      if (n === value) return;
      value = n;
      obj.text = format(n);
    },
    get value() {
      return value;
    },
  };
}

export interface Flash {
  /** Mostra (com `text`, se dado) por `seconds` (padrão o do `createFlash`); um novo `show` reinicia. */
  show(text?: string, seconds?: number): void;
  hide(): void;
}

/** Texto/objeto que aparece e some sozinho (relógio do JOGO). */
export function createFlash(ctx: ModuleContext, obj: ObjectApi, defaultSeconds = 1.5): Flash {
  let timer: TimerHandle | null = null;
  const hide = (): void => {
    timer?.cancel();
    timer = null;
    obj.visible = false;
  };
  return {
    show(text, seconds = defaultSeconds) {
      timer?.cancel();
      if (text !== undefined) obj.text = text;
      obj.visible = true;
      timer = ctx.after(seconds, hide);
    },
    hide,
  };
}
