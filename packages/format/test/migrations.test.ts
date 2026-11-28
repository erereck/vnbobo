import { describe, expect, it } from 'vitest';
import {
  FormatError,
  formatVersionOf,
  migrateBundle,
  migrateSave,
  migrationChain,
  type BundleMigration,
  type SaveMigration,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

describe('migrações do projeto', () => {
  it('v1 atual: nada a aplicar', () => {
    const { project, section } = loadMinimal();
    const r = migrateBundle(project, [section]);
    expect(r.from).toBe(1);
    expect(r.applied).toEqual([]);
  });

  it('aplica cadeia 1→2→3 em projeto e seções (registro injetado)', () => {
    const registry: BundleMigration[] = [
      {
        from: 2,
        to: 3,
        description: 'renomeia campo',
        project: (d) => ({ ...d, nome: d['titulo'] ?? null, titulo: null }),
      },
      {
        from: 1,
        to: 2,
        description: 'copia título',
        project: (d) => ({ ...d, titulo: d['title'] ?? null }),
        section: (d) => ({ ...d, migrated: true }),
      },
    ];
    const { project, section } = loadMinimal();
    const r = migrateBundle(project, [section], registry, 3);
    expect(r.applied).toHaveLength(2);
    expect(r.project['format']).toBe('novelo/3');
    expect(r.project['nome']).toBe('Projeto mínimo (fixture)');
    expect(r.sections[0]?.['migrated']).toBe(true);
    expect(r.sections[0]?.['format']).toBe('novelo/3');
    // não muta a entrada
    expect((project as { format: string }).format).toBe('novelo/1');
  });

  it('recusa versão mais nova que a suportada e buracos na cadeia', () => {
    expect(() => migrateBundle({ format: 'novelo/9' }, [])).toThrow(FormatError);
    expect(() => migrationChain([{ from: 1, to: 2 }], 1, 3)).toThrow(/versão 2/);
    expect(() => formatVersionOf({ format: 'vn-scene-proto/0.1' })).toThrow(FormatError);
  });
});

describe('migrações de save', () => {
  it('aplica migração e atualiza formatVersion', () => {
    const registry: SaveMigration[] = [
      { from: 1, to: 2, description: 'tempo em s → ms', up: (d) => ({ ...d, playtimeMs: 1000 }) },
    ];
    const r = migrateSave({ formatVersion: 1, playtime: 1 }, registry, 2);
    expect(r.save['formatVersion']).toBe(2);
    expect(r.save['playtimeMs']).toBe(1000);
  });

  it('save sem versão é rejeitado', () => {
    expect(() => migrateSave({})).toThrow(FormatError);
  });
});
