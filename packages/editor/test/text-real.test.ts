// @vitest-environment node
/**
 * E09 — teste de PROPRIEDADE sobre TODOS os corpos de texto dos 3 jogos importados (`local/projects`,
 * só na máquina do autor: `skipIf`). Os JSON são COPIADOS para uma pasta temporária antes de ler
 * (outros agentes reimportam `local/projects`). Para cada forma com texto: ida e volta pelo editor =
 * `normalizeRuns(original)`; e os alvos de animação por parágrafo/caractere não mudam com um
 * remapeamento identidade. Conta corpos, `autofit: 'shape'`, parágrafos vazios com `endStyle` e
 * efeitos por faixa (docs/EDITOR.md §7: 3.372 `shape`, 68 por faixa, 13.012 parágrafos vazios).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Project, SceneObject, SectionFile, ShapeObject, TextBody } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { deepEqual, normalizeRuns, remapTextTargets, type TextRemap } from '../src/doc/commands/text.ts';
import { bodyToNode, charToPos, nodeToBody, posToChar } from '../src/text/mapping.ts';
import { LOCAL_PROJECTS } from './support.ts';

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const available = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));

const IDENTITY: TextRemap = {
  paragraph: (i) => ({ index: i, deleted: false }),
  char: (c) => ({ offset: c, deleted: false }),
};

function shapes(objects: readonly SceneObject[], out: ShapeObject[] = []): ShapeObject[] {
  for (const o of objects) {
    if (o.kind === 'shape' && o.text) out.push(o);
    if (o.kind === 'group') shapes(o.children, out);
  }
  return out;
}

describe.skipIf(!available)('jogos importados (cópia): ida e volta de todos os corpos de texto', () => {
  const tmp = available ? mkdtempSync(join(tmpdir(), 'vnbobo-e09-text-')) : '';
  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  for (const game of GAMES) {
    it(`${game}: ida e volta = normalizeRuns; alvos por faixa intactos`, () => {
      const src = join(LOCAL_PROJECTS, game);
      const dir = join(tmp, game);
      cpSync(join(src, 'project.json'), join(dir, 'project.json'));
      cpSync(join(src, 'chapters'), join(dir, 'chapters'), { recursive: true });
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      const stats = { bodies: 0, shapeFit: 0, emptyEnd: 0, ranged: 0, chars: 0, failures: [] as string[] };
      const t0 = performance.now();
      for (const c of project.chapters) {
        for (const s of c.sections) {
          const file = JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile;
          for (const slide of file.slides) {
            for (const o of shapes(slide.objects)) {
              const body = o.text as TextBody;
              stats.bodies++;
              if (body.autofit === 'shape') stats.shapeFit++;
              for (const p of body.paragraphs) if (p.endStyle && p.runs.every((r) => !r.text)) stats.emptyEnd++;
              const doc = bodyToNode(body);
              try {
                doc.check(); // documento VÁLIDO no esquema do editor (o Tiptap carregaria igual)
              } catch (e) {
                stats.failures.push(`${o.id}: ${(e as Error).message}`);
              }
              const back = nodeToBody(doc, body);
              const want = normalizeRuns(body);
              if (!deepEqual(back, want) && stats.failures.length < 5) {
                expect(back, `${slide.id} ${o.id}`).toEqual(want);
                stats.failures.push(o.id);
              }
              // caracteres ↔ posições: ida e volta em todos os inícios de parágrafo e no fim
              let acc = 0;
              for (const p of body.paragraphs) {
                if (posToChar(doc, charToPos(doc, acc)) !== acc) stats.failures.push(`${o.id}@${acc}`);
                acc += p.runs.reduce((n, r) => n + r.text.length, 0) + 1;
                stats.chars += 1;
              }
            }
            // remapeamento identidade não muda nenhum alvo por faixa
            const tl = slide.timeline;
            if (tl) {
              for (const g of [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)]) {
                for (const e of g.effects) {
                  if (!e.target.paragraphs && !e.target.chars) continue;
                  stats.ranged++;
                  const r = remapTextTargets(tl, e.target.object, IDENTITY);
                  expect(r.timeline).toBe(tl);
                  expect(r.adjusted).toBe(0);
                }
              }
            }
          }
        }
      }
      const ms = performance.now() - t0;
      console.log(
        `[E09] ${game}: ${stats.bodies} corpos (autofit shape ${stats.shapeFit}, parágrafos vazios com endStyle ${stats.emptyEnd}, efeitos por faixa ${stats.ranged}) — ida e volta em ${ms.toFixed(0)} ms`,
      );
      expect(stats.failures).toEqual([]);
      expect(stats.bodies).toBeGreaterThan(1000);
      expect(stats.shapeFit).toBeGreaterThan(100);
      expect(stats.emptyEnd).toBeGreaterThan(100);
      if (game === 'subteste') expect(stats.ranged).toBeGreaterThan(0);
    });
  }
});
