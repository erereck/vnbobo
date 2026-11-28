// @vitest-environment node
/**
 * A API documentada dos scripts (`src/code/api.generated.ts` → `scripts/vnbobo.d.ts`) AMARRADA à real (L10 — PLANO_F6
 * L10; F6_DESENHO §D7.3): o `.d.ts` GERADO e os tipos REAIS do `@vnbobo/runtime/core` e do kit (`@vnbobo/modules/kit`)
 * são atribuíveis NOS DOIS SENTIDOS (compilado pelo TS 7 do repositório). Mudar a API do runtime sem atualizar a
 * documentação quebra aqui (e o `satisfies Docs<…>` de `api.generated.ts` quebra o typecheck do editor antes).
 */
import { describe, expect, it } from 'vitest';
import { API_GROUPS, CONTEXT_DOCS, OBJECT_DOCS, SCRIPT_API_KEYS } from '../src/code/api.generated.ts';
import { generatedTypeFiles } from '../src/code/dts.ts';
import { compileScripts, generatedTsconfigWith, REAL_PATHS } from './code-tsc.ts';

const SAME = `type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;\n`;

const CHECK = `${SAME}import type * as G from 'vnbobo';
import type * as R from '@vnbobo/runtime/core';
export const ctx: Same<G.ModuleContext, R.ModuleContext> = true;
export const obj: Same<G.ObjectApi, R.ObjectApi> = true;
export const input: Same<G.InputApi, R.InputApi> = true;
export const api: Same<G.ScriptApi, R.ScriptApi> = true;
export const mod: Same<G.GameModule, R.GameModule> = true;
export const ctl: Same<G.ScriptController, R.ScriptController> = true;
export const tim: Same<G.TimerHandle, R.TimerHandle> = true;
export const clip: Same<G.ClipInset, R.ClipInset> = true;
export const tap: Same<G.TapSample, R.TapSample> = true;
export const opts: Same<G.ControlsOptions, R.ControlsOptions> = true;
export const fn: Same<G.ScriptFunction, R.ScriptFunction> = true;
`;

const KIT_NAMES = [
  'overlaps',
  'contains',
  'indexContaining',
  'inset',
  'hitbox',
  'center',
  'centeredAt',
  'offstage',
  'clamp',
  'readConfig',
  'configFor',
  'defineGame',
  'uniformInt',
  'roundHalfEven',
  'vbaRandomInt',
  'chance',
  'pick',
  'pickWeighted',
  'shuffle',
  'seededRand',
  'requireObjects',
  'slots',
  'setVisibleDeep',
  'findDeep',
  'moveBy',
  'keepInside',
  'createSpawner',
  'showControls',
  'axis',
  'tappedFirst',
  'createDrag',
  'createBar',
  'createCounter',
  'createFlash',
];

const KIT_CHECK = `${SAME}import type * as GK from 'vnbobo/kit';
import type * as RK from '@vnbobo/modules/kit';
${KIT_NAMES.map((n) => `export const k_${n}: Same<typeof GK.${n}, typeof RK.${n}> = true;`).join('\n')}
// classes com membros PRIVADOS no kit real: duas declarações nunca são "iguais" para o TS — a instância REAL serve
// onde o script espera a do .d.ts (os mesmos membros públicos), e a função do .d.ts aceita o que a real aceita
type To<A, B> = [A] extends [B] ? true : false;
export const c1: To<RK.Countdown, GK.Countdown> & Same<keyof GK.Countdown, keyof RK.Countdown> = true;
export const c2: To<RK.Interval, GK.Interval> & Same<keyof GK.Interval, keyof RK.Interval> = true;
export const c3: To<RK.Cooldown, GK.Cooldown> & Same<keyof GK.Cooldown, keyof RK.Cooldown> = true;
export const c7: To<typeof GK.countdownText, typeof RK.countdownText> = true;
export const c8: Same<ConstructorParameters<typeof GK.Countdown>, ConstructorParameters<typeof RK.Countdown>> = true;
export const c9: Same<ConstructorParameters<typeof GK.Interval>, ConstructorParameters<typeof RK.Interval>> = true;
export const c4: Same<GK.Spawner, RK.Spawner> = true;
export const c5: Same<typeof GK.ACTION, typeof RK.ACTION> = true;
export const c6: Same<typeof GK.CONTROL_PRESETS, typeof RK.CONTROL_PRESETS> = true;
`;

describe('a API documentada = a REAL (nos dois sentidos)', () => {
  it('os grupos da Ajuda cobrem o ctx, o objeto e a ScriptApi', () => {
    expect(Object.keys(CONTEXT_DOCS).length).toBeGreaterThanOrEqual(20);
    expect(Object.keys(OBJECT_DOCS)).toContain('clone');
    expect(SCRIPT_API_KEYS).not.toContain('input');
    expect(API_GROUPS.map((g) => g.id)).toEqual([
      'ctx',
      'object',
      'input',
      'rand',
      'vars',
      'ui',
      'audio',
      'go',
      'controller',
    ]);
    for (const g of API_GROUPS)
      for (const [k, d] of Object.entries(g.members)) expect(d.doc.length, `${g.id}.${k}`).toBeGreaterThan(8);
  });

  it('vnbobo.d.ts GERADO × @vnbobo/runtime/core: ModuleContext, ObjectApi, InputApi, ScriptApi, GameModule…', () => {
    const r = compileScripts({ 'scripts/check.ts': CHECK }, generatedTsconfigWith(REAL_PATHS, ['./check.ts']));
    expect(
      r.diagnostics.filter((d) => d.file === 'scripts/check.ts'),
      r.out,
    ).toEqual([]);
  }, 90_000);

  it('todo VALOR exportado pelo kit real está declarado no vnbobo-kit.d.ts gerado', async () => {
    const kit = (await import('@vnbobo/modules/kit')) as Record<string, unknown>;
    const dts = generatedTypeFiles()['scripts/vnbobo-kit.d.ts']!;
    const missing = Object.keys(kit).filter(
      (k) => !new RegExp(`export declare (?:function|class|const) ${k}\\b`).test(dts),
    );
    expect(missing).toEqual([]);
    for (const n of KIT_NAMES) expect(Object.keys(kit), n).toContain(n);
  });

  it('vnbobo-kit.d.ts GERADO × @vnbobo/modules/kit: as funções e as classes do kit', () => {
    const r = compileScripts(
      { 'scripts/kit-check.ts': KIT_CHECK },
      generatedTsconfigWith(REAL_PATHS, ['./kit-check.ts']),
    );
    expect(
      r.diagnostics.filter((d) => d.file === 'scripts/kit-check.ts'),
      r.out,
    ).toEqual([]);
  }, 90_000);
});
