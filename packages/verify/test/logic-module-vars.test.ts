/**
 * F6 (L03) — CONTORNO do pedido `BuiltinModule.vars(config)` aos minigames (PLANO_F6 §3): a tabela
 * `BUILTIN_MODULE_VARS` (`src/module-vars.ts`) é conferida CONTRA OS MÓDULOS — os padrões (`*_DEFAULTS` dos
 * `config.ts`) e as chaves que cada módulo passa a `ctx.vars.get/set` no código. Se um módulo mudar de
 * variável (ou ganhar uma), este teste quebra antes de o verificador acusar `logic.varNever*` errado.
 * (Import por caminho relativo SÓ no teste: o verificador depende só do formato.)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BATTLE_DEFAULTS } from '../../modules/src/battle/config.ts';
import { DECK_DEFAULTS } from '../../modules/src/deck/config.ts';
import { MAZE_DEFAULTS } from '../../modules/src/maze/config.ts';
import { SHOP_DEFAULTS } from '../../modules/src/shop/config.ts';
import { BUILTIN_MODULE_VARS, moduleVars } from '../src/module-vars.ts';

const MODULES = fileURLToPath(new URL('../../modules/src/', import.meta.url));

function get(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

/** Chaves de config passadas a `ctx.vars.get(...)`/`ctx.vars.set(...)` no código do módulo (e no que ele importa da loja). */
function scan(name: string): { reads: Set<string>; writes: Set<string> } {
  const files = readdirSync(`${MODULES}${name}`).filter((f) => f.endsWith('.ts'));
  const text = files.map((f) => readFileSync(`${MODULES}${name}/${f}`, 'utf8')).join('\n');
  const reads = new Set<string>();
  const writes = new Set<string>();
  const key = (expr: string): string => expr.replace(/^(cfg|config)\./, '');
  for (const m of text.matchAll(/ctx\.vars\.get\(([^),]+)\)/g)) reads.add(key((m[1] ?? '').trim()));
  for (const m of text.matchAll(/ctx\.vars\.set\(\s*([^,]+),/g)) writes.add(key((m[1] ?? '').trim()));
  // o labirinto escreve por um atalho (`setVar(v.keys, …)`) e lê `name` no auxiliar da loja
  for (const m of text.matchAll(/\bsetVar\(\s*(v\.\w+)\s*,/g)) writes.add(key((m[1] ?? '').trim()));
  return { reads, writes };
}

describe('variáveis dos módulos da engine (contorno de `BuiltinModule.vars`)', () => {
  it('a tabela cobre EXATAMENTE os 8 módulos do registro', () => {
    const names = readdirSync(MODULES, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !['kit', 'testing'].includes(d.name))
      .map((d) => d.name)
      .sort();
    expect(Object.keys(BUILTIN_MODULE_VARS).sort()).toEqual(names);
  });

  it('os nomes PADRÃO são os dos `*_DEFAULTS` dos módulos', () => {
    const defaults: Record<string, unknown> = {
      battle: BATTLE_DEFAULTS,
      deck: DECK_DEFAULTS,
      shop: SHOP_DEFAULTS,
      maze: MAZE_DEFAULTS,
    };
    for (const [name, spec] of Object.entries(BUILTIN_MODULE_VARS))
      for (const [k, v] of Object.entries(spec.defaults)) expect(get(defaults[name], k), `${name}.${k}`).toBe(v);
  });

  it('as chaves lidas/escritas são as que o código dos módulos passa a `ctx.vars`', () => {
    // a loja como modo do deck (`shop/view.ts`, com a config do deck repassada) lê e escreve `list`/`money`
    const shop = scan('shop');
    const expected: Record<string, { reads: string[]; writes: string[] }> = {
      battle: {
        reads: [...scan('battle').reads].map((k) => k.replace('cfg.', '')),
        writes: [...scan('battle').writes],
      },
      deck: {
        reads: [...new Set([...scan('deck').reads, ...shop.reads])],
        writes: [...new Set([...scan('deck').writes, ...shop.writes])],
      },
      shop: { reads: [...shop.reads], writes: [...shop.writes] },
      maze: { reads: [...scan('maze').reads], writes: [...scan('maze').writes] },
      heli: { reads: [...scan('heli').reads], writes: [...scan('heli').writes] },
      bird: { reads: [...scan('bird').reads], writes: [...scan('bird').writes] },
      hovermaze: { reads: [...scan('hovermaze').reads], writes: [...scan('hovermaze').writes] },
      surgery: { reads: [...scan('surgery').reads], writes: [...scan('surgery').writes] },
    };
    // nomes locais no código: `name` = o parâmetro de um auxiliar — na loja (`moneyOf`) é o dinheiro; no
    // labirinto é o `setVar` local (as chamadas dele já foram contadas); `v.spawn` = `vars.spawn`
    const norm =
      (name: string) =>
      (k: string): string[] =>
        k === 'name' ? (name === 'maze' ? [] : ['money']) : [k.startsWith('v.') ? `vars.${k.slice(2)}` : k];
    for (const [name, spec] of Object.entries(BUILTIN_MODULE_VARS)) {
      const e = expected[name] as { reads: string[]; writes: string[] };
      expect(new Set(e.reads.flatMap(norm(name))), `${name} lê`).toEqual(new Set(spec.reads));
      expect(new Set(e.writes.flatMap(norm(name))), `${name} escreve`).toEqual(new Set(spec.writes));
    }
  });

  it('a config do projeto troca o nome (texto vence o padrão; tipo errado mantém o padrão); script = opaco', () => {
    expect(moduleVars({ id: 'b', entry: 'builtin:battle' })).toEqual({ reads: ['cards', 'Vida'], writes: [] });
    expect(moduleVars({ id: 'b', entry: 'builtin:battle', config: { maxHpVar: 'VidaMax', deckVar: 3 } })).toEqual({
      reads: ['cards', 'VidaMax'],
      writes: [],
    });
    expect(moduleVars({ id: 'm', entry: 'builtin:maze', config: { vars: { keys: 'chaves' } } })?.writes).toEqual([
      'maze_spawn',
      'chaves',
      'maze_used',
      'maze_return',
    ]);
    expect(moduleVars({ id: 's', entry: 'scripts/s.ts' })).toBeNull();
    expect(moduleVars({ id: 'x', entry: 'builtin:naoexiste' })).toEqual({ reads: [], writes: [] });
  });
});
