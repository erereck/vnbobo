/**
 * Registro `builtin:<nome>` (dono: arquiteto dos minigames): lista estável, IDs = nomes, status
 * liberados por `include`, troca do ID pelo do projeto, opções do jogador, `?modules=` e coerência com
 * os perfis do importador (todo `builtin:` que um perfil declara existe aqui: os sintéticos dos testes e, com
 * `local/`, os perfis dos jogos — que moram em `local/profiles`, PLANO_F7 L1).
 */
import { NotImplementedError, type ModuleDecl } from '@vnbobo/format';
import type { ModuleContext } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import {
  GAME_PROFILE_IDS,
  SYNTHETIC_PROFILES,
  hasProfile,
  loadProfile,
  loadSyntheticProfile,
  type SyntheticProfileId,
} from '../../importer/test/fixtures/profiles/index.ts';
import {
  BUILTIN_MODULES,
  builtinModule,
  builtinName,
  byStatus,
  modulesForProject,
  parseModuleInclude,
  projectModules,
} from '../src/index.ts';

const decl = (id: string, entry: string): ModuleDecl => ({ id, entry });

describe('registro', () => {
  it('lista estável, nomes únicos, GameModule.id = nome, status e dono preenchidos', () => {
    const names = BUILTIN_MODULES.map((m) => m.name);
    expect(names).toEqual(['battle', 'deck', 'shop', 'maze', 'heli', 'bird', 'hovermaze', 'surgery']);
    expect(new Set(names).size).toBe(names.length);
    for (const m of BUILTIN_MODULES) {
      expect(m.module.id, m.name).toBe(m.name);
      expect(['stub', 'beta', 'ready']).toContain(m.status);
      expect(m.owner, m.name).toMatch(/^G[1-6]$/);
      expect(m.title.length, m.name).toBeGreaterThan(0);
      for (const o of m.options ?? []) {
        expect(o.kind).toBe('toggle');
        expect(o.key.length).toBeGreaterThan(0);
      }
    }
    expect(builtinModule('heli')?.owner).toBe('G3');
    expect(builtinModule('nada')).toBeUndefined();
  });

  it('esqueletos (status stub) lançam NotImplementedError ao começar', () => {
    for (const m of BUILTIN_MODULES.filter((x) => x.status === 'stub'))
      expect(() => m.module.onEnter?.({} as ModuleContext), m.name).toThrow(NotImplementedError);
  });

  it('builtinName só aceita builtin:<nome>', () => {
    expect(builtinName('builtin:battle')).toBe('battle');
    expect(builtinName('scripts/heli.ts')).toBeNull();
    expect(builtinName('builtin:')).toBeNull();
    expect(builtinName('builtin:a b')).toBeNull();
  });

  it('modulesForProject: só os liberados, com o ID do PROJETO; entradas desconhecidas vão para o log', () => {
    const project = {
      modules: [
        decl('batalha2', 'builtin:battle'),
        decl('heli', 'builtin:heli'),
        decl('x', 'builtin:naoexiste'),
        decl('s', 'scripts/s.ts'),
      ],
    };
    const logs: string[] = [];
    // nenhum módulo está pronto ainda (esqueletos): o padrão `ready` não registra nada
    const readyNames = BUILTIN_MODULES.filter((m) => m.status === 'ready').map((m) => m.name);
    const ready = modulesForProject(project, { log: (m) => logs.push(m) });
    expect(ready.map((m) => m.id)).toEqual(
      [
        ['batalha2', 'battle'],
        ['heli', 'heli'],
      ]
        .filter(([, n]) => readyNames.includes(n as string))
        .map(([id]) => id),
    );
    expect(logs.length).toBe(2);
    const all = modulesForProject(project, { include: 'all' });
    expect(all.map((m) => m.id)).toEqual(['batalha2', 'heli']);
    // a cópia troca só o ID: os ganchos são os do módulo builtin
    expect(all[0]?.onEnter).toBe(builtinModule('battle')?.module.onEnter);
    expect(builtinModule('battle')?.module.id).toBe('battle');
    // lista: os da lista (por nome builtin OU pelo ID do projeto) + os prontos
    expect(modulesForProject(project, { include: ['batalha2'] }).map((m) => m.id)).toContain('batalha2');
    expect(modulesForProject(project, { include: ['heli'] }).map((m) => m.id)).toContain('heli');
  });

  it('projectModules: título, status, opções e se vai registrar', () => {
    const info = projectModules(
      { modules: [{ id: 'maze', entry: 'builtin:maze', title: 'Labirinto X' }, decl('q', 'builtin:zzz')] },
      'all',
    );
    expect(info[0]).toMatchObject({ id: 'maze', name: 'maze', title: 'Labirinto X', registered: true });
    // opções do maze: a G2 é dona da lista (pedido 2 da G2: `mouseFollow` pode entrar) — aqui só o que já existe
    expect(info[0]?.options.map((o) => o.key)).toContain('encounters');
    expect(info[1]).toMatchObject({ id: 'q', status: 'missing', registered: false });
    expect(projectModules({})).toEqual([]);
  });

  it('parseModuleInclude (`?modules=`)', () => {
    expect(parseModuleInclude(null)).toBeUndefined();
    expect(parseModuleInclude('  ')).toBeUndefined();
    expect(parseModuleInclude('all')).toBe('all');
    expect(parseModuleInclude('beta')).toBe('beta');
    expect(parseModuleInclude('heli, bird,,')).toEqual(['heli', 'bird']);
  });

  it('byStatus ordena os prontos primeiro', () => {
    const l = [{ status: 'stub' as const }, { status: 'ready' as const }, { status: 'beta' as const }];
    expect(l.sort(byStatus).map((x) => x.status)).toEqual(['ready', 'beta', 'stub']);
  });

  it('todo `builtin:` declarado nos perfis do importador existe no registro (sintéticos; os dos jogos, se presentes)', () => {
    const profiles = [
      ...(Object.keys(SYNTHETIC_PROFILES) as SyntheticProfileId[]).map((id) => loadSyntheticProfile(id)),
      ...GAME_PROFILE_IDS.filter((id) => hasProfile(id)).map((id) => loadProfile(id)),
    ];
    const entries = profiles.flatMap((p) => ((p.params?.['modules'] ?? []) as { entry: string }[]).map((m) => m.entry));
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) expect(builtinModule(builtinName(e) ?? ''), e).toBeDefined();
  });
});
