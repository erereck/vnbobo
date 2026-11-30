/**
 * W20 — o núcleo PURO do build (`src/site-core.ts`, `@vnbobo/cli/site-core`): uma implementação só — o
 * `commands/build.ts` e o `config.ts` reexportam as MESMAS funções/constantes; o arquivo não importa nada do Node; o
 * hash puro (`@vnbobo/format`) dos pedaços dá os mesmos nomes que o do Node. A fidelidade do site inteiro montado no
 * navegador (mesmos `game/project.json`, pedaços e `data/`) é conferida no editor (`test/w20-web-publish.test.ts`).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Project, SectionFile } from '@vnbobo/format';
import * as build from '../src/commands/build.ts';
import * as config from '../src/config.ts';
import * as core from '../src/site-core.ts';
import { FIXTURE, readJson } from './f7-world.ts';

describe('W20 — @vnbobo/cli/site-core', () => {
  it('build.ts e config.ts reexportam as MESMAS funções e constantes (uma implementação só)', () => {
    for (const name of [
      'chunkSections',
      'chunkHash',
      'publishedProject',
      'publishReplacer',
      'headTags',
      'injectHead',
      'rewriteWebManifest',
      'updateSwRevisions',
      'deployKitFiles',
      'publishGuide',
      'gameDescription',
      'shortName',
      'safeRel',
      'hashedChunkFileName',
      'ENGINE_VERSION',
    ] as const)
      expect((build as Record<string, unknown>)[name], name).toBe((core as Record<string, unknown>)[name]);
    for (const name of ['CLI_CONFIG', 'PUBLISH_CONFIG', 'CliError', 'UsageError'] as const)
      expect((config as Record<string, unknown>)[name], name).toBe((core as Record<string, unknown>)[name]);
  });

  it('o arquivo não importa nada do Node (o Publicar do editor roda no navegador)', () => {
    const text = readFileSync(join(import.meta.dirname, '..', 'src', 'site-core.ts'), 'utf8');
    const specifiers = [...text.matchAll(/^\s*(?:import|export)\b[^;]*?from '([^']+)'/gm)].map((m) => m[1] ?? '');
    expect(specifiers.length).toBeGreaterThan(2);
    for (const s of specifiers) expect(s, s).not.toMatch(/^node:|^\.\/config\.ts$|commands\//);
    expect(text).not.toMatch(/\brequire\(/);
  });

  it('pedaços: o sha256 puro dá os mesmos nomes e bytes que o do Node', () => {
    const project = readJson<Project>(join(FIXTURE, 'project.json'));
    const sections = project.chapters.flatMap((c) =>
      c.sections.map((s) => readJson<SectionFile>(join(FIXTURE, s.file))),
    );
    const node = (d: string | Uint8Array): string => createHash('sha256').update(d).digest('hex');
    const pure = core.chunkSections(project, sections);
    const viaNode = core.chunkSections(project, sections, core.CLI_CONFIG.chunkSlides, node);
    expect(pure.sections).toEqual(viaNode.sections);
    expect(pure.chunks.map((c) => c.text)).toEqual(viaNode.chunks.map((c) => c.text));
  });
});
