/**
 * W15 (F7, fechamento — T1): o que o FORMATO ganhou e a CLI grava/ignora. Projetos SINTÉTICOS (`f7-world.ts`).
 * - G4: o `build.json` leva `projectSha256` = sha256 dos BYTES do `game/project.json` gravado (o player confere o par);
 * - G13: o `project.json` publicado sai sem `AssetEntry.derivedFrom` (o build ignora o campo);
 * - L04-A 4: o nome dos módulos de script — `checkScriptModuleIds` com as frases do formato (`scriptModuleIdIssues`).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { scriptModuleIdIssues, sha256Hex, validateBuildManifest, type Project } from '@vnbobo/format';
import { buildSite, publishedProject, type BuildResult } from '../src/commands/build.ts';
import { checkScriptModuleIds } from '../src/scripts.ts';
import { NOW, cleanupRoots, makeWorld, readJson, type World } from './f7-world.ts';

afterAll(cleanupRoots);

const build = (w: World): Promise<BuildResult> =>
  buildSite('minimal', { paths: w.paths, playerDist: w.player, now: NOW, cacheDir: w.cacheDir });

describe('W15 — projectSha256 (G4) e derivedFrom fora do site (G13)', { timeout: 120_000 }, () => {
  it('build.json.projectSha256 = sha256 dos bytes do game/project.json; o manifesto valida; muda junto com o projeto', async () => {
    const w = makeWorld();
    const a = await build(w);
    const game = join(a.outDir, 'game');
    const bytes = readFileSync(join(game, 'project.json'));
    const manifest = readJson<{ projectSha256?: string }>(join(game, 'build.json'));
    expect(manifest.projectSha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(manifest.projectSha256).toBe(sha256Hex(new Uint8Array(bytes)));
    expect(a.manifest.projectSha256).toBe(manifest.projectSha256);
    const v = validateBuildManifest(manifest);
    expect(v.ok).toBe(true);
    expect(v.ok && v.warnings).toEqual([]);
    // o campo vem DEPOIS dos de antes (os outros saem na mesma ordem — comparação "a menos do campo novo")
    expect(Object.keys(manifest).at(-1)).toBe('projectSha256');
    // projeto mudou (só o título): outro hash
    const file = join(w.dir, 'project.json');
    const p = readJson<Project>(file);
    writeFileSync(file, JSON.stringify({ ...p, title: `${p.title} (2)` }, null, 2));
    const b = await build(w);
    expect(b.manifest.projectSha256).not.toBe(a.manifest.projectSha256);
    expect(b.manifest.projectSha256).toBe(sha256Hex(new Uint8Array(readFileSync(join(game, 'project.json')))));
  });

  it('o project.json publicado sai SEM derivedFrom (e sem origin) — o projeto continua com ele', async () => {
    const w = makeWorld();
    const file = join(w.dir, 'project.json');
    const p = readJson<Project>(file);
    const src = Object.keys(p.assets)[0] as string;
    const entry = p.assets[src]!;
    // uma "derivada" (sintética: os mesmos bytes, outro ID — o build só olha o manifesto)
    const id = 'd4d4d4d4d4d4d4d4';
    const derived = {
      ...entry,
      file: `assets/${id}.png`,
      derivedFrom: { asset: src, op: 'removeBackground' as const },
    };
    writeFileSync(join(w.dir, derived.file), readFileSync(join(w.dir, entry.file)));
    writeFileSync(file, JSON.stringify({ ...p, assets: { ...p.assets, [id]: derived } }, null, 2));
    const r = await build(w);
    const published = readJson<Project>(join(r.outDir, 'game', 'project.json'));
    expect(published.assets[id]).toBeDefined();
    expect(published.assets[id]?.derivedFrom).toBeUndefined();
    expect(JSON.stringify(published)).not.toContain('derivedFrom');
    expect(readJson<Project>(file).assets[id]?.derivedFrom).toEqual({ asset: src, op: 'removeBackground' });
    // a função pura também (o projeto de entrada não muda)
    const again = readJson<Project>(file);
    expect(publishedProject(again).assets[id]?.derivedFrom).toBeUndefined();
    expect(again.assets[id]?.derivedFrom).toBeDefined();
  });
});

describe('W15 — o nome dos módulos de script: a regra do formato, as frases de sempre', () => {
  it('checkScriptModuleIds = os repetidos de scriptModuleIdIssues (o padrão do nome fica no empacotar)', () => {
    const mods = [
      { id: 'Heli', entry: 'scripts/heli.ts' },
      { id: 'heli', entry: 'scripts/main.ts' },
    ];
    const msg = scriptModuleIdIssues(mods).find((i) => i.kind === 'duplicate')?.message;
    expect(msg).toMatch(/"Heli" e "heli": os IDs só diferem em maiúsculas\/minúsculas/);
    expect(() => checkScriptModuleIds(mods)).toThrow(msg as string);
    // nome que não serve de arquivo: não é o `checkScriptModuleIds` que recusa (é o `checkEntry` ao empacotar)
    expect(() => checkScriptModuleIds([{ id: 'NUL', entry: 'scripts/a.ts' }])).not.toThrow();
  });
});
