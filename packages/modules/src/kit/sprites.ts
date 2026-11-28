/**
 * Sprites = objetos do slide achados pelo NOME (a convenção do VBA: `Heli`, `Tiro`, `Vó1..5`, `Cano`,
 * `Carta1..7`, `!`, `$1`…) e cópias deles (`clone`). Tudo sobre a API pública (`ObjectApi`), então
 * roda igual no jogo e no contexto falso dos testes (`@vnbobo/modules/testing`).
 */
import type { Rect } from '@vnbobo/format';
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { clamp } from './collide.ts';

/** Erro de slide que não tem o que o módulo precisa (mensagem para o log/relatório do bot). */
export class MissingObjectsError extends Error {
  readonly missing: readonly string[];
  constructor(module: string, missing: readonly string[]) {
    super(`${module}: o slide não tem ${missing.map((m) => `"${m}"`).join(', ')}`);
    this.name = 'MissingObjectsError';
    this.missing = missing;
  }
}

/** Objetos obrigatórios por nome; lança `MissingObjectsError` listando TODOS os que faltam. */
export function requireObjects<K extends string>(
  ctx: ModuleContext,
  module: string,
  names: readonly K[],
): Record<K, ObjectApi> {
  const out = {} as Record<K, ObjectApi>;
  const missing: string[] = [];
  for (const n of names) {
    const o = ctx.find(n);
    if (o) out[n] = o;
    else missing.push(n);
  }
  if (missing.length) throw new MissingObjectsError(module, missing);
  return out;
}

/** Slots numerados (`Carta1`…`Carta7`): `null` onde o slide não tiver o objeto. */
export function slots(ctx: ModuleContext, prefix: string, count: number, first = 1, suffix = ''): (ObjectApi | null)[] {
  return Array.from({ length: count }, (_, i) => ctx.find(`${prefix}${first + i}${suffix}`));
}

/**
 * Mostra/esconde o objeto E todos os descendentes: os grupos importados guardam cada filho com o
 * próprio "oculto" (ex. as cartas da mão), e mostrar só o grupo não mostra nada.
 */
export function setVisibleDeep(o: ObjectApi, visible: boolean): void {
  o.visible = visible;
  for (const c of o.children()) setVisibleDeep(c, visible);
}

/** Primeiro descendente com o nome (busca em profundidade), ou null. */
export function findDeep(o: ObjectApi, name: string): ObjectApi | null {
  for (const c of o.children()) {
    if (c.name === name) return c;
    const d = findDeep(c, name);
    if (d) return d;
  }
  return null;
}

/** Move por velocidade em pt/s. */
export function moveBy(o: ObjectApi, vx: number, vy: number, dt: number): void {
  if (vx) o.x += vx * dt;
  if (vy) o.y += vy * dt;
}

/** Mantém a caixa do objeto dentro de `area` (ex. o palco). */
export function keepInside(o: ObjectApi, area: Rect): void {
  const b = o.bounds();
  const x = clamp(b.x, area.x, area.x + Math.max(0, area.w - b.w));
  const y = clamp(b.y, area.y, area.y + Math.max(0, area.h - b.h));
  if (x !== b.x) o.x = x;
  if (y !== b.y) o.y = y;
}

/** Cópias de um molde com etiqueta própria (as velhas do Heli, os canos do Bird). */
export interface Spawner {
  /** Nova cópia (visível), no lugar do molde ou em `x`/`y`. */
  spawn(at?: { x?: number; y?: number }): ObjectApi;
  /** Cópias vivas, na ordem em que nasceram. */
  readonly items: readonly ObjectApi[];
  /** Destrói as que satisfazem `pred`; devolve quantas. */
  removeWhere(pred: (o: ObjectApi) => boolean): number;
  /** Destrói uma (se for deste gerador). */
  remove(o: ObjectApi): void;
  /** Destrói todas. */
  clear(): void;
}

export function createSpawner(ctx: ModuleContext, template: ObjectApi | string, tag: string): Spawner {
  const tmpl = typeof template === 'string' ? ctx.obj(template) : template;
  let items: ObjectApi[] = [];
  return {
    spawn(at = {}) {
      const opts: { tag: string; x?: number; y?: number } = { tag };
      if (at.x !== undefined) opts.x = at.x;
      if (at.y !== undefined) opts.y = at.y;
      const c = tmpl.clone(opts);
      c.visible = true;
      items.push(c);
      return c;
    },
    get items() {
      return items;
    },
    removeWhere(pred) {
      const keep: ObjectApi[] = [];
      let n = 0;
      for (const o of items) {
        if (pred(o)) {
          o.destroy();
          n++;
        } else keep.push(o);
      }
      items = keep;
      return n;
    },
    remove(o) {
      const i = items.indexOf(o);
      if (i < 0) return;
      o.destroy();
      items.splice(i, 1);
    },
    clear() {
      for (const o of items) o.destroy();
      items = [];
    },
  };
}
