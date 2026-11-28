/**
 * W16 (D 1): o `project.json` PUBLICADO sai sem a `origin` das FAIXAS, TABELAS e VARIÁVEIS (de que arquivo/rótulo do
 * original cada uma saiu — opcional no formato; o player não lê). O projeto em `local/projects` continua com ela; o
 * resto do catálogo sai igual. Projeto SINTÉTICO (`f7-world.ts`): nada dos jogos.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { validateProject, type Project, type TableDef, type TrackDef, type VariableDef } from '@vnbobo/format';
import { CLI_CONFIG } from '../src/config.ts';
import { buildSite, publishedProject } from '../src/commands/build.ts';
import { FIXTURE, NOW, cleanupRoots, makeWorld, readJson } from './f7-world.ts';

afterAll(cleanupRoots);

/** WAV PCM mono de 8 kHz com `n` amostras de silêncio (a faixa sintética). */
function wavBytes(n = 400): Buffer {
  const data = n * 2;
  const b = Buffer.alloc(44 + data);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + data, 4);
  b.write('WAVEfmt ', 8, 'ascii');
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24);
  b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(data, 40);
  return b;
}

const TRACK_ASSET = 'a1a1a1a1a1a1a1a1';
// origens com a FORMA das do importador (`Data/Musicas/<faixa>`, `Data/<arquivo>.lab`, `<rótulo>.Caption`), nomes inventados
const ORIGINS = {
  track: 'Data/Musicas/tema-sintetico.wav',
  table: 'Data/CartasSinteticas.lab',
  variable: 'Data/Stats.lab#Moedas',
  label: 'LabelSintetico.Caption',
} as const;

/** O projeto da fixture com 1 faixa, 1 tabela e as variáveis com `origin` (e um asset de áudio). */
function withCatalogOrigins(p: Project): Project {
  p.assets[TRACK_ASSET] = {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${TRACK_ASSET}.wav`,
    bytes: wavBytes().length,
    originalName: 'tema-sintetico.wav',
    origin: [{ file: 'fixture.pptx' }],
  };
  p.tracks = [{ id: 'tema', asset: TRACK_ASSET, title: 'Tema', volume: 0.5, loop: true, origin: ORIGINS.track }];
  p.tables = [{ id: 'cartas', file: 'data/cartas.json', key: 'key', description: 'cartas', origin: ORIGINS.table }];
  p.variables = p.variables.map((v, i) => ({ ...v, origin: i === 0 ? ORIGINS.variable : ORIGINS.label }));
  return p;
}

const strip = <T extends { origin?: string }>(xs: T[]): Omit<T, 'origin'>[] =>
  xs.map((x) => {
    const { origin: _origin, ...rest } = x;
    return rest;
  });

describe('W16 — origem do catálogo (faixas, tabelas, variáveis) fora do project.json publicado', () => {
  it('a configuração padrão NÃO publica a origem do catálogo', () => {
    expect(CLI_CONFIG.publish.catalogOrigin).toBe(false);
  });

  it('publishedProject: sem `origin` nas faixas/tabelas/variáveis; o resto igual; valida; a entrada não muda', () => {
    const p = withCatalogOrigins(readJson<Project>(join(FIXTURE, 'project.json')));
    const before = structuredClone(p);
    const pub = publishedProject(p);
    for (const xs of [pub.tracks, pub.tables, pub.variables] as { origin?: string }[][]) {
      expect(xs.length).toBeGreaterThan(0);
      for (const x of xs) expect('origin' in x).toBe(false);
    }
    // o resto de cada item sai IGUAL (mesma ordem de chaves também: o JSON publicado só perde o campo)
    expect(pub.tracks).toEqual(strip<TrackDef>(before.tracks));
    expect(pub.tables).toEqual(strip<TableDef>(before.tables));
    expect(pub.variables).toEqual(strip<VariableDef>(before.variables));
    expect(JSON.stringify(pub.tracks)).toBe(JSON.stringify(strip<TrackDef>(before.tracks)));
    expect(validateProject(pub).ok).toBe(true);
    expect(p).toEqual(before); // o projeto de entrada continua com a origem
  });

  it('o site montado: game/project.json sem as origens do catálogo; o projeto da pasta continua com elas', async () => {
    const w = makeWorld();
    const file = join(w.dir, 'project.json');
    writeFileSync(join(w.dir, 'assets', `${TRACK_ASSET}.wav`), wavBytes());
    mkdirSync(join(w.dir, 'data'), { recursive: true });
    writeFileSync(join(w.dir, 'data', 'cartas.json'), JSON.stringify([{ key: 'c1', nome: 'Carta 1' }]));
    writeFileSync(file, JSON.stringify(withCatalogOrigins(readJson<Project>(file)), null, 2));
    const r = await buildSite('minimal', { paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });
    const text = readFileSync(join(r.outDir, 'game', 'project.json'), 'utf8');
    for (const o of Object.values(ORIGINS)) expect(text).not.toContain(o);
    const published = JSON.parse(text) as Project;
    expect(published.tracks).toEqual([{ id: 'tema', asset: TRACK_ASSET, title: 'Tema', volume: 0.5, loop: true }]);
    expect(published.tables.map((t) => Object.keys(t))).toEqual([['id', 'file', 'key', 'description']]);
    expect(published.variables.every((v) => !('origin' in v))).toBe(true);
    expect(validateProject(published).ok).toBe(true);
    const source = readJson<Project>(file);
    expect(source.tracks[0]?.origin).toBe(ORIGINS.track);
    expect(source.tables[0]?.origin).toBe(ORIGINS.table);
    expect(source.variables.map((v) => v.origin)).toContain(ORIGINS.variable);
  }, 120_000);
});
