// @vitest-environment node
/**
 * `launcher/freshness.ts` (arquiteto de plantão, W7 — pedidos do GUIDE ao E02): o lançador do repositório monta o
 * editor de novo quando o build é mais velho que o código, e o pacote portátil leva o guia para o Bloco de Notas.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  EDITOR_SOURCE_PACKAGES,
  editorSources,
  guideForNotepad,
  isBuildStale,
  newestMtime,
} from '../launcher/freshness.ts';

const EDITOR = join(import.meta.dirname, '..');

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vnbobo-freshness-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Grava um arquivo com o `mtime` dado (segundos desde 1970). */
function file(rel: string, mtimeS: number): string {
  const p = join(dir, rel);
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, rel);
  utimesSync(p, mtimeS, mtimeS);
  return p;
}

describe('newestMtime / isBuildStale', () => {
  it('acha o arquivo mais novo em pastas aninhadas, sem node_modules nem dist, e ignora o que não existe', () => {
    file('src/a.ts', 1_000);
    file('src/deep/b.ts', 2_000);
    file('src/node_modules/x/c.ts', 9_000);
    file('src/dist/d.js', 9_000);
    expect(newestMtime([join(dir, 'src'), join(dir, 'nao-existe')])).toBe(2_000_000);
    expect(newestMtime([join(dir, 'nao-existe')])).toBe(0);
  });

  it('build sem index.html ou mais velho que uma fonte = velho; mais novo que todas = em dia', () => {
    file('src/a.ts', 2_000);
    const sources = [join(dir, 'src')];
    expect(isBuildStale(join(dir, 'dist', 'index.html'), sources)).toBe(true);
    const index = file('dist/index.html', 1_500);
    expect(isBuildStale(index, sources)).toBe(true);
    utimesSync(index, 3_000, 3_000);
    expect(isBuildStale(index, sources)).toBe(false);
    file('src/novo.ts', 4_000); // o código mudou depois do build
    expect(isBuildStale(index, sources)).toBe(true);
  });

  it('as fontes do editor incluem o próprio pacote e o src dos pacotes que ele usa', () => {
    const s = editorSources('/repo').map((p) => p.replaceAll('\\', '/'));
    expect(s).toContain('/repo/packages/editor/src');
    expect(s).toContain('/repo/packages/editor/index.html');
    expect(s).toContain('/repo/packages/render/src');
    expect(s).toContain('/repo/packages/runtime/src');
    expect(s).toContain('/repo/packages/format/src');
    expect(s.some((p) => p.includes('/player/'))).toBe(false);
  });

  it('F7 (W15, G8): todo pacote que o editor usa — dependência `@vnbobo/*` ou import `../../../<pacote>/src` — está na lista', () => {
    const pkg = JSON.parse(readFileSync(join(EDITOR, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    const used = new Set(
      Object.keys(pkg.dependencies ?? {})
        .filter((d) => d.startsWith('@vnbobo/'))
        .map((d) => d.slice('@vnbobo/'.length)),
    );
    const visit = (d: string): void => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) visit(p);
        else if (/\.(ts|tsx)$/.test(e.name))
          for (const m of readFileSync(p, 'utf8').matchAll(/from '(?:\.\.\/){3}([a-z-]+)\/src\//g)) used.add(m[1]!);
      }
    };
    visit(join(EDITOR, 'src'));
    expect(used.has('deploy') && used.has('importer')).toBe(true);
    expect([...used].filter((p) => !EDITOR_SOURCE_PACKAGES.includes(p)).sort()).toEqual([]);
    const s = editorSources('/repo').map((p) => p.replaceAll('\\', '/'));
    expect(s).toContain('/repo/packages/deploy/src');
    expect(s).toContain('/repo/packages/importer/src');
  });
});

describe('guideForNotepad', () => {
  it('CRLF em todas as quebras e a marca UTF-8 uma vez só', () => {
    const out = guideForNotepad('﻿# Título\nlinha 1\r\nlinha 2\n');
    expect(out.startsWith('﻿# Título\r\n')).toBe(true);
    expect(out.indexOf('﻿', 1)).toBe(-1);
    expect(out).toBe('﻿# Título\r\nlinha 1\r\nlinha 2\r\n');
    expect(/[^\r]\n/.test(out)).toBe(false);
  });
});
