/**
 * Fumaça com os projetos IMPORTADOS (pulado sem `local/`; dono: arquiteto dos minigames): todo slide que
 * pede um módulo (`module` ou `challenge.module`) cita um módulo DECLARADO e existente no registro, e o
 * hospedeiro falso monta TODOS esses slides reais (caixas pela cadeia de grupos). As tarefas G1–G6
 * usam o mesmo caminho (`test/support/real.ts`) para conferir regras contra os slides de verdade.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SectionFile, Slide } from '@vnbobo/format';
import { defineModule } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import { builtinModule, builtinName } from '../src/index.ts';
import { specsFromSlide, startFakeModule } from '../src/testing/index.ts';
import { LOCAL_PROJECTS, hasLocalProject, readLocalProject } from './support/real.ts';

function moduleSlides(projectId: string): { slide: Slide; module: string }[] {
  const p = readLocalProject(projectId);
  const out: { slide: Slide; module: string }[] = [];
  for (const ch of p.chapters)
    for (const s of ch.sections) {
      const sec = JSON.parse(readFileSync(join(LOCAL_PROJECTS, projectId, s.file), 'utf8')) as SectionFile;
      for (const slide of sec.slides) {
        const m = slide.module?.module ?? slide.challenge?.module;
        if (m) out.push({ slide, module: m });
      }
    }
  return out;
}

describe.each(['subteste', 'salve'])('projeto importado %s', (id) => {
  it.skipIf(!hasLocalProject(id))(
    'slides com módulo citam módulos declarados e existentes; o falso monta todos',
    () => {
      const p = readLocalProject(id);
      const decls = new Map((p.modules ?? []).map((d) => [d.id, d]));
      const list = moduleSlides(id);
      expect(list.length).toBeGreaterThan(0);
      const probe = defineModule({ id: 'probe' });
      for (const { slide, module } of list) {
        const decl = decls.get(module);
        expect(decl, `${slide.id}: módulo ${module} não declarado`).toBeDefined();
        expect(builtinModule(builtinName(decl?.entry ?? '') ?? ''), `${slide.id}: ${decl?.entry}`).toBeDefined();
        const specs = specsFromSlide(slide);
        expect(specs.length).toBe(slide.objects.length);
        const host = startFakeModule(probe, { slide });
        host.advance(0.05);
        expect(host.errors).toEqual([]);
      }
    },
    60_000,
  );
});
