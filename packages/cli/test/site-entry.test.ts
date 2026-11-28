/**
 * `@vnbobo/cli/site` (arquiteto de plantão, W6 — pedidos 1 e 2 do E13): a entrada só do gerador de sites não pode
 * puxar o que não empaca no pacote portátil do editor — os comandos `import`/`preview`/`fidelity`, o servidor de
 * prévia (Vite), `@vnbobo/fidelity`/`playwright-core` nem o `vite` ESTÁTICO (o build só o carrega sob demanda).
 * Varre os `import`/`export … from` estáticos a partir de `src/site.ts` dentro do pacote.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as site from '../src/site.ts';

const SRC = resolve(import.meta.dirname, '..', 'src');
const FORBIDDEN_FILES = ['commands/import.ts', 'commands/preview.ts', 'commands/fidelity.ts', 'server-preview.ts'];
const FORBIDDEN_PACKAGES = ['vite', '@vnbobo/fidelity', 'playwright-core', '@vnbobo/player'];

/** Especificadores dos imports/exports ESTÁTICOS de valor (sem `import type`/`export type`). */
function staticSpecifiers(code: string): string[] {
  const out: string[] = [];
  const re = /^\s*(?:import|export)\s+(?!type\s)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;
  for (let m = re.exec(code); m; m = re.exec(code)) out.push(m[1]!);
  return out;
}

function graph(entry: string): { files: Set<string>; packages: Set<string> } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string): void => {
    if (files.has(file)) return;
    files.add(file);
    for (const spec of staticSpecifiers(readFileSync(file, 'utf8'))) {
      if (spec.startsWith('.')) {
        if (spec.endsWith('.json')) continue;
        visit(resolve(dirname(file), spec));
      } else packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!);
    }
  };
  visit(entry);
  return { files, packages };
}

describe('@vnbobo/cli/site', () => {
  it('exporta o gerador de sites, o servidor estático, os caminhos e os erros', () => {
    expect(typeof site.buildSite).toBe('function');
    expect(typeof site.serveStatic).toBe('function');
    expect(typeof site.vnboboPaths).toBe('function');
    expect(typeof site.checkPublishable).toBe('function');
    expect(typeof site.resolvePlayerDist).toBe('function');
    expect(new site.PublishRefusedError([])).toBeInstanceOf(site.CliError);
    // W19 (fechamento, pedido 8 do pipeline): o "Jogar no Celular" do editor tira o que não é publicado por aqui
    expect(typeof site.withoutUnpublishedAssets).toBe('function');
    expect(typeof site.unpublishedAssetIds).toBe('function');
    expect(typeof site.describeUnpublished).toBe('function');
  });

  it('o grafo estático não tem import/preview/fidelity, Vite nem playwright', () => {
    const g = graph(join(SRC, 'site.ts'));
    const rel = [...g.files].map((f) => relative(SRC, f).replaceAll('\\', '/'));
    expect(rel).toContain('commands/build.ts');
    expect(rel.filter((f) => FORBIDDEN_FILES.includes(f))).toEqual([]);
    expect([...g.packages].filter((p) => FORBIDDEN_PACKAGES.includes(p))).toEqual([]);
  });
});
