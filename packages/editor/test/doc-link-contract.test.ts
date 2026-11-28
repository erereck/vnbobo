// @vitest-environment node
/**
 * Contrato do slide vinculado no editor (V02 — PLANO_F5 regra 2 e §1.3, "Teste de contrato ampliado"):
 * - fora de `src/doc/`, `src/link/` e `src/compact/` ninguém lê `inherits`/`overrides`/`removed` (o
 *   resto do editor vê o RESOLVIDO pelo slide visto);
 * - os comandos de vínculo, numa fixture COM vinculados (a `vn`), mudam só chaves de topo/listas
 *   inteiras/campos de slide, deixam o projeto válido com `{ f5: 'accept' }`, íntegro e com a família
 *   resolvível, e desfazer devolve o documento igual;
 * - ordem das ondas (FORMATO §5.3.7): antes da P01 no portão global a Nova Fala só gravava vinculados em
 *   projeto que já usava a F5; a V03 LIGOU a camada (`LINKED_BY_DEFAULT`) e o "Novela visual" do Novo projeto
 *   saiu com o layout ("Em branco" continua sem campo da F5).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { applyPatches, type Patch } from 'immer';
import { hasF5Fields, type SectionFile } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { DocCommand } from '../src/doc/command.ts';
import { duplicatePlain, LINKED_BY_DEFAULT, newStep, restoreInheritance, unlink } from '../src/doc/commands/link.ts';
import { deleteSlides, duplicateSlides, moveSlides } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { transformObjects, deleteObjects, renameObject } from '../src/doc/commands/objects.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { TEMPLATES, templateFiles } from '../src/io/templates.ts';
import { f5Problems, run, vnDoc } from './doc-link-support.ts';

const SRC = join(import.meta.dirname, '..', 'src');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe('varredura: os campos CRUS da F5 só em src/doc, src/link e src/compact', () => {
  it('ninguém mais lê inherits/overrides/removed de um slide (usa o slide visto)', () => {
    const offenders: string[] = [];
    for (const f of files(SRC)) {
      const rel = relative(SRC, f).replaceAll('\\', '/');
      if (/^(doc|link|compact)\//.test(rel)) continue;
      const text = readFileSync(f, 'utf8');
      // `changes.removed`/`d.removed` (gravação, migração) não são o `Slide.removed`
      if (/\.inherits\b|\.overrides\b|\b(slide|raw|s|cur|view)\??\.removed\b/.test(text)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});

/** O patch respeita o contrato do slide visto (chave de topo de objeto, lista inteira, campo de slide). */
function patchProblem(p: Patch): string | null {
  const path = p.path;
  if (path[0] === 'project' || path[0] === 'loaded') return null;
  if (path[0] !== 'slides') return `raiz inesperada ${String(path[0])}`;
  if (path.length <= 2 || path[2] !== 'objects') return null;
  let j = 2;
  while (path[j] === 'objects' || path[j] === 'children') {
    if (j + 1 === path.length) return null;
    if (typeof path[j + 1] !== 'number') return `índice inesperado em ${path.join('.')}`;
    if (j + 2 === path.length) return `item trocado pelo índice (${p.op} ${path.join('.')})`;
    if (path[j + 2] === 'children') {
      j += 2;
      continue;
    }
    return j + 3 === path.length ? null : `escrita aninhada (${p.op} ${path.join('.')})`;
  }
  return null;
}

interface Case {
  name: string;
  cmd: DocCommand<never>;
  args: unknown;
  selection?: { slide: string; slides: string[]; objects: string[] };
}

const c = <A>(name: string, cmd: DocCommand<A>, args: A, slide?: string): Case => ({
  name,
  cmd: cmd as unknown as DocCommand<never>,
  args,
  ...(slide ? { selection: { slide, slides: [slide], objects: [] } } : {}),
});

describe('comandos de vínculo na fixture `vn` (válido + íntegro + família resolvível + desfazer igual)', () => {
  const cases: Case[] = [
    c('Nova Fala (ADV irmã)', newLine, { after: 'cena.s3', mode: 'linked' }),
    c('Nova Fala (da base)', newLine, { after: 'cena.s1', mode: 'linked' }),
    c('Nova Fala (NVL, meio da página)', newLine, { after: 'cena.s7', mode: 'linked' }),
    c('Nova Fala (chat)', newLine, { after: 'cena.s10', mode: 'linked' }),
    c('Nova Fala (balão)', newLine, { after: 'cena.s6', mode: 'linked' }),
    c('Novo passo', newStep, { after: 'cena.s2' }),
    c('Desvincular', unlink, { slide: 'cena.s4' }),
    c('Desvincular (meio da página NVL; a seguinte começa página nova)', unlink, { slide: 'cena.s8' }),
    c('Desvincular só a herança (fala depois do passo)', unlink, { slide: 'cena.s5', mode: 'inheritance' }),
    c('Desvincular (base com layout)', unlink, { slide: 'cena.s1' }),
    c('Restaurar herança', restoreInheritance, { slide: 'cena.s2', id: 'cena.s1/2' }),
    c('Duplicar como slide comum', duplicatePlain, { slide: 'cena.s5' }),
    c('Duplicar fala', duplicateSlides, { ids: ['cena.s3'] }),
    c('Copiar a família', duplicateSlides, { ids: ['cena.s1', 'cena.s2', 'cena.s3', 'cena.s4', 'cena.s5'] }),
    c('Excluir a base', deleteSlides, { ids: ['cena.s1'] }),
    c('Excluir a base da página NVL', deleteSlides, { ids: ['cena.s7'] }),
    c('Mover a fala ADV', moveSlides, { ids: ['cena.s3'], to: { chapter: 'cena', section: 'main', index: 12 } }),
    c('Mover uma fala da página', moveSlides, {
      ids: ['cena.s8'],
      to: { chapter: 'cena', section: 'main', index: 12 },
    }),
    c('Transformar herdado', transformObjects, { slide: 'cena.s3', items: [{ id: 'cena.s1/2', x: 10 }] }),
    c('Excluir herdado', deleteObjects, { slide: 'cena.s5', ids: ['cena.s1/3'] }),
    c('Renomear herdado (vai a quem define)', renameObject, { slide: 'cena.s2', id: 'cena.s1/2', name: 'Sprite novo' }),
  ];
  for (const k of cases) {
    it(k.name, () => {
      const doc: EditorDoc = vnDoc();
      const r = run(doc, k.cmd, k.args as never, k.selection ?? {});
      expect(r.patches.length).toBeGreaterThan(0);
      expect(r.patches.flatMap((p) => patchProblem(p) ?? [])).toEqual([]);
      expect(f5Problems(r.doc)).toEqual([]);
      expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
    });
  }
});

it('Desvincular só a herança no meio de uma página NVL: recusa explicando (as falas de cima sumiriam)', () => {
  expect(() => run(vnDoc(), unlink, { slide: 'cena.s8', mode: 'inheritance' })).toThrow(
    /Não dá para desvincular: .*acumulada/,
  );
});

describe('ordem das ondas (FORMATO §5.3.7): a camada de VN LIGADA depois da P01 no portão global (V03)', () => {
  it('a Nova Fala por padrão cria vinculados em TODO projeto (`LINKED_BY_DEFAULT`, ligado pela V03)', () => {
    expect(LINKED_BY_DEFAULT).toBe(true);
  });

  it('"Em branco" continua sem campos da F5; "Novela visual" sai com o layout e as falas vinculadas', () => {
    for (const t of TEMPLATES) {
      const all = templateFiles(t.id);
      const f5: string[] = [];
      for (const [path, text] of Object.entries(all)) {
        if (!path.startsWith('chapters/')) continue;
        const sec = JSON.parse(text) as SectionFile;
        f5.push(...sec.slides.filter((s) => hasF5Fields(s)).map((s) => s.id));
      }
      const project = JSON.parse(all['project.json'] as string) as { layouts?: { id: string }[] };
      if (t.id === 'novela-visual') {
        expect(f5).toEqual(['cap1.s2', 'cap1.s3']);
        expect((project.layouts ?? []).map((l) => l.id)).toEqual(['fala']);
      } else {
        expect(f5).toEqual([]);
        expect(project.layouts ?? []).toEqual([]);
      }
    }
  });
});
