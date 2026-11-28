/**
 * `@vnbobo/deploy/limits` (PURO): os números conferidos em 17/10/2026 (PLANO_F7 §0) e a pureza das entradas que o
 * navegador importa (o `tsconfig.src.json` recusa os TIPOS do Node; aqui, os imports).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  checkHosts,
  DRAG_HOSTS_CHECKED_AT,
  formatBytes,
  GB,
  HOSTS,
  LIMITS_CHECKED_AT,
  LIMIT_WARN_FRACTION,
  MB,
  MIB,
  RATE_LIMITS,
  recommendedHost,
  TARGET_LIMITS,
} from '../src/limits.ts';
import { TARGET_KINDS } from '../src/types.ts';

const PKG = join(import.meta.dirname, '..');

describe('limites das hospedagens', () => {
  it('um registro por tipo de alvo, todos datados e com fonte (menos o .zip local)', () => {
    expect(Object.keys(TARGET_LIMITS).sort()).toEqual([...TARGET_KINDS].sort());
    for (const k of TARGET_KINDS) {
      expect(TARGET_LIMITS[k].kind).toBe(k);
      expect(TARGET_LIMITS[k].checkedAt).toBe(LIMITS_CHECKED_AT);
      if (k !== 'zip') expect(TARGET_LIMITS[k].sources.length, k).toBeGreaterThan(0);
    }
  });

  it('os números do PLANO_F7 §0 e do F7_DESENHO §4–§8', () => {
    expect(TARGET_LIMITS['github-pages']).toMatchObject({
      maxFileBytes: 100 * MB,
      maxTotalBytes: GB,
      maxPushBytes: 2 * GB,
    });
    expect(TARGET_LIMITS['cloudflare-workers']).toMatchObject({ maxFiles: 20_000, maxFileBytes: 25 * MIB });
    expect(TARGET_LIMITS.vercel).toMatchObject({ maxFiles: 15_000, maxTotalBytes: 100 * MB });
    expect(TARGET_LIMITS['itch-zip']).toMatchObject({
      maxFiles: 1000,
      maxTotalBytes: 500 * MB,
      maxFileBytes: 200 * MB,
      maxPathLength: 240,
      caseInsensitiveNames: true,
      requiresRootIndex: true,
    });
    expect(RATE_LIMITS.github).toMatchObject({ contentCreatingPerMinute: 80, contentCreatingPerHour: 500 });
    expect(LIMIT_WARN_FRACTION).toBe(0.9);
  });

  it('o SUB de hoje (134 MiB, 962 arquivos) não cabe na Vercel Hobby e cabe no itch depois do pacote (938)', () => {
    const sub = 133.9 * MIB;
    expect(sub).toBeGreaterThan(TARGET_LIMITS.vercel.maxTotalBytes ?? Infinity);
    expect(938).toBeLessThanOrEqual(TARGET_LIMITS['itch-zip'].maxFiles ?? 0);
  });
});

describe('"Colocar na internet" arrastando a pasta (E13 — num lugar só desde a W15, G8)', () => {
  it('as 4 hospedagens de arrastar, cada uma com a data da conferência e o passo a passo', () => {
    expect(HOSTS.map((h) => h.id)).toEqual(['cloudflare', 'netlify', 'vercel', 'github']);
    expect(DRAG_HOSTS_CHECKED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const h of HOSTS) {
      expect(h.checkedAt, h.id).toBe(DRAG_HOSTS_CHECKED_AT);
      expect(h.steps.length, h.id).toBeGreaterThan(0);
      expect(h.url, h.id).toMatch(/^https:\/\//);
    }
    expect(HOSTS.find((h) => h.id === 'cloudflare')).toMatchObject({ maxFiles: 1000, maxFileBytes: 25 * MIB });
  });

  it('o site de 1.001 arquivos não cabe no upload direto da Cloudflare; o pequeno vai para a 1ª recomendada', () => {
    const big = Array.from({ length: 1001 }, (_, i) => ({ path: `f${i}.json`, size: 10 }));
    const cf = checkHosts(big).find((c) => c.host.id === 'cloudflare');
    expect(cf?.status).toBe('over');
    expect(recommendedHost(checkHosts([{ path: 'index.html', size: 100 }]))?.host.id).toBe('cloudflare');
    expect(formatBytes(1_234_567)).toBe('1,2 MB');
  });
});

describe('pureza das entradas do navegador', () => {
  const pure = JSON.parse(readFileSync(join(PKG, 'tsconfig.src.json'), 'utf8')) as { include: string[] };

  it('o tsconfig de pureza cobre ./limits e o que ela importa', () => {
    expect(pure.include).toEqual(expect.arrayContaining(['src/limits.ts', 'src/types.ts']));
  });

  it('W16: ./browser (o que a página do editor importa) é pura e cobre tudo o que ela reexporta', () => {
    const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as { exports: Record<string, string> };
    expect(pkg.exports['./browser']).toBe('./src/browser.ts');
    expect(pure.include).toContain('src/browser.ts');
    const code = readFileSync(join(PKG, 'src', 'browser.ts'), 'utf8');
    for (const m of code.matchAll(/from\s*['"]\.\/([^'"]+)['"]/g)) expect(pure.include).toContain(`src/${m[1]}`);
  });

  it('as entradas puras não importam o Node nem pacotes Node', () => {
    const problems: string[] = [];
    for (const f of pure.include) {
      const code = readFileSync(join(PKG, f), 'utf8');
      for (const m of code.matchAll(/from\s*['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? '';
        if (!spec.startsWith('./') && spec !== '@vnbobo/format') problems.push(`${f}: ${spec}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
