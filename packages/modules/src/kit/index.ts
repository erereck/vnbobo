/**
 * Kit comum dos módulos (dono: arquiteto dos minigames — `docs/PLANO_F2.md`). Só a API pública de
 * módulos (`@vnbobo/runtime/core`); puro (sem DOM/Node). Mudança de INTERFACE aqui = pedido no
 * CONTRACT (todos os módulos usam); acrescentar função é livre para o arquiteto.
 */
export * from './define.ts';
export * from './config.ts';
export * from './rng.ts';
export * from './collide.ts';
export * from './sprites.ts';
export * from './timers.ts';
export * from './input.ts';
export * from './hud.ts';
