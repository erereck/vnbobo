// @vitest-environment node
/**
 * V03 — as LINHAS do Modo Roteiro (`src/script/rows.ts`), puro: na fixture `vn` (falas da F5 com o nome que o
 * jogador vê — "???" inclusive —, passos e slides comuns) e, critério (f), numa CÓPIA do JANTAR (`skipIf` sem
 * `local/`): o Modo Roteiro lista as ~800 falas da Fala v0 com os nomes das etiquetas.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile } from '@vnbobo/format';
import { setLineMeta } from '../src/doc/commands/speech.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { countLines, scriptSection } from '../src/script/rows.ts';
import { run, vnDoc } from './doc-link-support.ts';
import { LOCAL_PROJECTS } from './support.ts';

describe('linhas do Modo Roteiro (fixture vn)', () => {
  it('fala da F5 com o nome e a cor do resolvedor, "???", passo de encenação e slide sem fala', () => {
    let doc = vnDoc();
    doc = run(doc, setLineMeta, { slides: ['cena.s3'], name: '???' }).doc;
    const sec = scriptSection(doc, 0, 0)!;
    const by = new Map(sec.rows.map((r) => [r.slide, r] as const));
    expect(by.get('cena.s2')).toMatchObject({ kind: 'line', name: 'Beto', speaker: 'beto', color: '#2F6FDB' });
    expect(by.get('cena.s3')).toMatchObject({ kind: 'line', name: '???' });
    expect(by.get('cena.s4')?.kind).toBe('step');
    expect(by.get('cena.s12')?.kind).toBe('slide');
    // NVL: a página tem uma fala de narração (sem falante)
    expect(by.get('cena.s7')).toMatchObject({ kind: 'line', name: null });
    expect(sec.rows.map((r) => r.number)).toEqual(sec.rows.map((_, i) => i + 1));
    // memo por versão do documento
    expect(scriptSection(doc, 0, 0)).toBe(sec);
  });
});

const JANTAR = join(LOCAL_PROJECTS, 'jantar');
const HAS_JANTAR = existsSync(join(JANTAR, 'project.json'));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function jantarDoc(): EditorDoc {
  tmp = mkdtempSync(join(tmpdir(), 'vnbobo-v03-script-'));
  cpSync(join(JANTAR, 'project.json'), join(tmp, 'project.json'));
  cpSync(join(JANTAR, 'chapters'), join(tmp, 'chapters'), { recursive: true });
  const d = tmp;
  const project = JSON.parse(readFileSync(join(d, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(d, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

describe.skipIf(!HAS_JANTAR)('JANTAR real (cópia): critério (f)', () => {
  it('o Modo Roteiro lista as ~800 falas da Fala v0 com os nomes das etiquetas', { timeout: 120_000 }, () => {
    const doc = jantarDoc();
    const t0 = performance.now();
    let v0 = 0;
    let named = 0;
    let slides = 0;
    const names = new Map<string, number>();
    doc.project.chapters.forEach((c, ci) =>
      c.sections.forEach((_, si) => {
        const sec = scriptSection(doc, ci, si)!;
        const n = countLines(sec);
        v0 += n.v0;
        slides += sec.rows.length;
        for (const r of sec.rows) {
          if (r.kind !== 'v0' || !r.name) continue;
          named++;
          names.set(r.name, (names.get(r.name) ?? 0) + 1);
        }
      }),
    );
    const ms = performance.now() - t0;
    const top = [...names].sort((a, b) => b[1] - a[1]).slice(0, 6);
    console.log(
      `[V03] JANTAR: ${slides} slides, ${v0} falas da Fala v0 no Modo Roteiro, ${named} com o nome da etiqueta (${names.size} nomes; ${top.map(([k, v]) => `${k} ${v}`).join(', ')}) — ${ms.toFixed(0)} ms`,
    );
    expect(v0).toBeGreaterThanOrEqual(790);
    expect(v0).toBeLessThanOrEqual(820);
    expect(named).toBeGreaterThanOrEqual(680);
    expect(names.size).toBeGreaterThan(5);
  });
});
