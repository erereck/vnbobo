/**
 * W15 (AC1, achado de privacidade): todo site publicado leva o `LICENSES.txt` do PLAYER na raiz — o MIT do VNbobo e a
 * licença de cada pacote de terceiros que entrou no bundle (fflate, workbox-window) e no service worker gerado à parte
 * (os módulos do Workbox: `WORKBOX_SW_PACKAGES`, conferidos aqui pelas marcas `workbox:<módulo>:` do `workbox-*.js`).
 * O player DE VERDADE (o mesmo do `vnbobo build`: `resolvePlayerDist`); projeto SINTÉTICO (`f7-world.ts`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WORKBOX_SW_PACKAGES } from '../../player/vite.config.ts';
import { vnboboPaths } from '../src/paths.ts';
import { buildSite, resolvePlayerDist, type BuildResult } from '../src/commands/build.ts';
import { NOW, cleanupRoots, makeWorld } from './f7-world.ts';

let playerDir = '';
let built: BuildResult;

beforeAll(async () => {
  playerDir = (await resolvePlayerDist(vnboboPaths(), () => {})).dir;
  const w = makeWorld();
  built = await buildSite('minimal', { paths: w.paths, playerDist: playerDir, now: NOW, cacheDir: w.cacheDir });
}, 400_000);
afterAll(cleanupRoots);

/** Módulos do Workbox marcados (`workbox:<módulo>:`) nos arquivos do Workbox de uma pasta (raiz e assets/). */
function workboxMarks(dir: string): string[] {
  const files = [
    ...readdirSync(dir).filter((f) => /^workbox-.*\.js$/.test(f)),
    ...readdirSync(join(dir, 'assets'))
      .filter((f) => /^workbox-.*\.js$/.test(f))
      .map((f) => `assets/${f}`),
  ];
  const marks = new Set<string>();
  for (const f of files)
    for (const m of readFileSync(join(dir, ...f.split('/')), 'utf8').matchAll(/workbox:([a-z-]+):/g))
      marks.add(`workbox-${m[1]}`);
  return [...marks].sort();
}

describe('W15 — avisos de licença no site', { timeout: 120_000 }, () => {
  it('o player traz LICENSES.txt: MIT do VNbobo, fflate e TODO módulo do Workbox que o bundle e o sw.js levam', () => {
    const text = readFileSync(join(playerDir, 'LICENSES.txt'), 'utf8');
    expect(text).toMatch(/Copyright \(c\) \d{4} Erick \(EriLab\)/);
    expect(text).toMatch(/^- fflate \d/m);
    const marks = workboxMarks(playerDir);
    expect(marks).toContain('workbox-window');
    for (const m of marks) expect(text, m).toMatch(new RegExp(`^- ${m} \\d`, 'm'));
    // a lista fixa do vite.config cobre o sw.js gerado à parte (o window vem do grafo do bundle)
    expect(marks.filter((m) => m !== 'workbox-window')).toEqual([...WORKBOX_SW_PACKAGES].sort());
    // texto puro, sem caminho de máquina
    expect(text).not.toMatch(/[A-Z]:\\|\/Users\/|node_modules/);
  });

  it('o site montado leva o LICENSES.txt na raiz (igual ao do player), além das licenças das fontes', () => {
    const site = readFileSync(join(built.outDir, 'LICENSES.txt'), 'utf8');
    expect(site).toBe(readFileSync(join(playerDir, 'LICENSES.txt'), 'utf8'));
  });
});

describe('W15 — PUBLICAR.md começa por quem não programa', () => {
  it('a 1ª seção é pelo editor (sem terminal), cita o LICENSES.txt e não tem referência interna', async () => {
    const { publishGuide } = await import('../src/commands/build.ts');
    const guide = publishGuide({ title: 'Jogo' } as Parameters<typeof publishGuide>[0], 'minimal', undefined);
    const first = guide.split('\n## ')[1] ?? '';
    expect(first).toMatch(/^Sem programar/);
    expect(first).toMatch(/Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel/);
    expect(first).toMatch(/LICENSES\.txt/);
    expect(first.split('O resto deste arquivo')[0]).not.toMatch(/npm|--site-url|git push|PowerShell|py -m/);
    expect(guide).not.toMatch(/DECISOES/);
    // o de programador continua (depois)
    expect(guide.indexOf('VNBOBO_SITE_URL')).toBeGreaterThan(guide.indexOf('Sem programar'));
  });
});
