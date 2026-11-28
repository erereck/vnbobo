// @vitest-environment node
/**
 * Contrato do SLIDE VISTO (docs/EDITOR.md §4.6, PLANO_F4 §1.10): a API de objetos é feita de
 * OPERAÇÕES (ler congelado, trocar chaves de topo, listas trocadas por inteiro) para a F5 poder
 * mandar a escrita para `overrides` sem reescrever os comandos das tarefas. O E01 amplia este
 * arquivo (teste de propriedade, varredura de todo `src/`).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  emptySlide,
  type GroupObject,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { applyPatches, produce, type Draft, type Patch } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  CommandError,
  runCommand,
  type CommandContext,
  type ContractFixture,
  type ContractSamples,
  type DocCommand,
} from '../src/doc/command.ts';
import { duplicateObjects, reorderObjects, transformObjects } from '../src/doc/commands/objects.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import {
  childrenOf,
  dependentsOf,
  inheritanceOf,
  insertObjects,
  overridable,
  patchObject,
  placeOfObject,
  readObject,
  removeObjectsIn,
  reorderObjectsIn,
} from '../src/doc/slide-view.ts';
import { CONTRACT_FIXTURE, docProblems, syntheticDoc as richDoc } from './doc-fixture.ts';
import { fixtureDoc, seqUlid } from './support.ts';

const SRC = join(import.meta.dirname, '..', 'src');
const ctx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
const run = <A>(doc: EditorDoc, cmd: DocCommand<A>, args: A) => runCommand(doc, cmd, args, ctx());

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

const shape = (id: string, x = 0): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x,
  y: 0,
  w: 10,
  h: 10,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FF0000' },
});

/** Projeto sintético: `n` slides, o 1º com `objs` formas + um grupo com 3 filhos. */
function syntheticDoc(n: number, objs: number): EditorDoc {
  const ids = Array.from({ length: n }, (_, i) => `c.s${i + 1}`);
  const slides: Slide[] = ids.map((id, i) => ({
    ...emptySlide(id),
    background: { type: 'solid', color: '#FFFFFF' },
    objects:
      i === 0
        ? [
            ...Array.from({ length: objs }, (_, k) => shape(`${id}/${k + 1}`, k)),
            {
              id: `${id}/g`,
              name: 'Grupo',
              kind: 'group',
              x: 0,
              y: 0,
              w: 100,
              h: 100,
              children: [shape(`${id}/g1`), shape(`${id}/g2`), shape(`${id}/g3`)],
            } satisfies GroupObject,
          ]
        : [shape(`${id}/1`)],
  }));
  const project: Project = {
    format: 'novelo/1',
    id: 'sintetico',
    title: 'Sintético',
    version: '1.0.0',
    slideSize: { w: 960, h: 540 },
    start: 'c.s1',
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: ids }],
      },
    ],
    assets: {},
    fonts: { substitutions: {} },
  } as unknown as Project;
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  return createDoc(project, [file]);
}

describe('slide visto: leitura congelada e escrita por operações', () => {
  it('readObject devolve objeto CONGELADO: escrita aninhada lança erro (fora e dentro de comando)', () => {
    const doc = fixtureDoc();
    const o = readObject(doc, 'demo.s257', 'demo.s257/5') as unknown as ShapeObject;
    expect(o).not.toBeNull();
    expect(() => {
      o.fill = { type: 'none' };
    }).toThrow(TypeError);
    produce(doc, (draft) => {
      const inside = readObject(draft, 'demo.s257', 'demo.s257/5') as unknown as ShapeObject;
      expect(() => {
        (inside.text as { paragraphs: unknown[] }).paragraphs.push({});
      }).toThrow(TypeError);
      // depois de um patch, a leitura no MESMO comando vê o valor novo (e continua congelada)
      patchObject(draft, 'demo.s257', 'demo.s257/5', { x: 77 });
      const after = readObject(draft, 'demo.s257', 'demo.s257/5')!;
      expect(after.x).toBe(77);
      expect(Object.isFrozen(after)).toBe(true);
    });
  });

  it('patchObject troca só chaves de TOPO; undefined remove; id/kind/children e tipo errado são recusados', () => {
    const doc = fixtureDoc();
    const r = produce(doc, (draft) => {
      expect(patchObject(draft, 'demo.s257', 'demo.s257/5', { name: 'Caixa', hidden: true })).toBe(true);
      expect(patchObject(draft, 'demo.s257', 'demo.s257/5', { name: 'Caixa' })).toBe(false);
      expect(patchObject(draft, 'demo.s257', 'demo.s257/5', { hidden: undefined })).toBe(true);
      expect(() =>
        patchObject(draft, 'demo.s257', 'demo.s257/5', { children: [] } as unknown as { name: string }),
      ).toThrow(CommandError);
      expect(() => patchObject(draft, 'demo.s257', 'demo.s257/5', { image: undefined }, 'image')).toThrow(CommandError);
      expect(() => patchObject(draft, 'demo.s257', 'demo.s257/nada', { name: 'x' })).toThrow(CommandError);
    });
    const o = readObject(r, 'demo.s257', 'demo.s257/5')!;
    expect(o.name).toBe('Caixa');
    expect('hidden' in o).toBe(false);
  });

  it('overridable = as chaves do ObjectOverride (F5); F4 sem herança nem dependentes', () => {
    // V02 (F5): a lista é a ÚNICA do formato (`OVERRIDABLE_KEYS`, 12 chaves — ganhou `fill` e `line`)
    for (const k of ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'hidden', 'text', 'image', 'fill', 'line'])
      expect(overridable(k)).toBe(true);
    for (const k of ['on', 'name', 'effects', 'geometry']) expect(overridable(k)).toBe(false);
    const doc = richDoc();
    expect(inheritanceOf(doc, CONTRACT_FIXTURE.slide, CONTRACT_FIXTURE.shape)).toBeNull();
    expect(dependentsOf(doc, CONTRACT_FIXTURE.slide)).toEqual([]);
  });

  it('listas trocadas por INTEIRO: reordenar, duplicar e excluir num slide de 50 objetos = 1 patch', () => {
    const doc = syntheticDoc(3, 50);
    const front = run(doc, reorderObjects, { slide: 'c.s1', ids: ['c.s1/1'], op: 'front' });
    expect(front.patches).toHaveLength(1);
    expect(childrenOf(front.doc, 'c.s1', null).at(-1)!.id).toBe('c.s1/1');
    const dup = run(doc, duplicateObjects, { slide: 'c.s1', ids: ['c.s1/1'] });
    expect(dup.patches).toHaveLength(1);
    expect(childrenOf(dup.doc, 'c.s1', null)[1]!.name).toBe('c.s1/1'); // cópia logo acima do original
    // filho de grupo: só a lista do grupo muda
    const child = run(doc, duplicateObjects, { slide: 'c.s1', ids: ['c.s1/g2'] });
    expect(child.patches).toHaveLength(1);
    expect(childrenOf(child.doc, 'c.s1', 'c.s1/g').map((o) => o.name)).toEqual([
      'c.s1/g1',
      'c.s1/g2',
      'c.s1/g2',
      'c.s1/g3',
    ]);
    const removed = produce(doc, (d: Draft<EditorDoc>) => {
      // o filho de um grupo que também sai vai junto (sem tocar na lista do grupo)
      expect(removeObjectsIn(d, 'c.s1', new Set(['c.s1/g', 'c.s1/g1', 'c.s1/3', 'nada']))).toEqual([
        'c.s1/g',
        'c.s1/g1',
        'c.s1/g2',
        'c.s1/g3',
        'c.s1/3',
      ]);
    });
    expect(childrenOf(removed, 'c.s1', null)).toHaveLength(49);
  });

  it('insertObjects / reorderObjectsIn / placeOfObject', () => {
    const doc = syntheticDoc(2, 3);
    const r = produce(doc, (d) => {
      insertObjects(d, 'c.s1', { parent: 'c.s1/g', index: 0 }, [shape('c.s1/novo')]);
      // objeto criado NESTE comando: achado, lido congelado e editável por patch
      expect(placeOfObject(d, 'c.s1', 'c.s1/novo')).toEqual({ parent: 'c.s1/g', index: 0, ancestors: ['c.s1/g'] });
      patchObject(d, 'c.s1', 'c.s1/novo', { x: 5 });
      expect(() => reorderObjectsIn(d, 'c.s1', null, ['c.s1/1'])).toThrow(CommandError);
      expect(reorderObjectsIn(d, 'c.s1', null, ['c.s1/g', 'c.s1/3', 'c.s1/2', 'c.s1/1'])).toBe(true);
    });
    expect(childrenOf(r, 'c.s1', null).map((o) => o.id)).toEqual(['c.s1/g', 'c.s1/3', 'c.s1/2', 'c.s1/1']);
    expect(readObject(r, 'c.s1', 'c.s1/novo')!.x).toBe(5);
    expect(placeOfObject(r, 'c.s1', 'c.s1/g2')).toEqual({ parent: 'c.s1/g', index: 2, ancestors: ['c.s1/g'] });
  });

  it('desempenho: transformar 50 objetos num projeto de 1.500 slides não atravessa os outros slides', () => {
    const doc = syntheticDoc(1500, 50);
    const items = Array.from({ length: 50 }, (_, k) => ({ id: `c.s1/${k + 1}`, x: 100 + k }));
    run(doc, transformObjects, { slide: 'c.s1', items }); // aquece o JIT e o índice do slide
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      run(doc, transformObjects, { slide: 'c.s1', items: items.map((it) => ({ ...it, x: it.x + i + 1 })) });
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    console.log(`[editor] transformar 50 objetos (1.500 slides): mediana ${times[2]!.toFixed(1)} ms`);
    expect(times[2]).toBeLessThan(150); // meta do E01: ≤ 50 ms em máquina ociosa
  });
});

describe('varredura do fonte (regra do slide visto) — TODO src/', () => {
  const all = files(SRC);
  const rel = (p: string): string => relative(SRC, p).replaceAll('\\', '/');

  it('comandos não mutam listas de objetos nem objetos lidos (só pelas operações do slide-view)', () => {
    const offenders: string[] = [];
    for (const f of all.filter((p) => rel(p).startsWith('doc/commands/'))) {
      const text = readFileSync(f, 'utf8');
      if (/\.splice\(/.test(text)) offenders.push(`${rel(f)}: splice`);
      if (/\.(objects|children)\s*=[^=]/.test(text)) offenders.push(`${rel(f)}: atribui .objects/.children`);
      if (/editableObject|objectSlotIn|(?<!\.)\.list\b/.test(text)) {
        offenders.push(`${rel(f)}: API antiga do slide-view`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('fora de src/doc ninguém escreve em .objects/.children nem usa a API antiga', () => {
    const offenders: string[] = [];
    for (const f of all.filter((p) => !rel(p).startsWith('doc/'))) {
      const text = readFileSync(f, 'utf8');
      if (/\.(objects|children)\s*(=[^=]|\.push\(|\.splice\()/.test(text)) offenders.push(rel(f));
      if (/editableObject|objectSlotIn/.test(text)) offenders.push(`${rel(f)}: API antiga`);
    }
    expect(offenders).toEqual([]);
  });

  it('em TODO src/ ninguém lê os objetos de um slide CRU (`doc.slides[id].objects`) para desenhar, selecionar ou editar: use viewSlide/readObject/childrenOf/walkObjects', () => {
    const offenders: string[] = [];
    // slide-view.ts é a porta; io/ grava o dado ARMAZENADO (diferença gravado × atual, patches de
    // migração do E02) — ali o slide cru é o certo, não o visto
    for (const f of all.filter((p) => rel(p) !== 'doc/slide-view.ts' && !rel(p).startsWith('io/'))) {
      const text = readFileSync(f, 'utf8');
      // direto: `….slides[id].objects` / `….slides[id]?.children`
      if (/\.slides\[[^\]]+\]\)?\s*\??\.(objects|children)\b/.test(text))
        offenders.push(`${rel(f)}: slides[…].objects`);
      // por variável: `const s = draft.slides[id] …; s.objects`
      for (const m of text.matchAll(/(?:const|let)\s+(\w+)\s*=\s*\(?\s*[\w.?]*\.slides\[[^\]]+\][^;\n]*/g)) {
        const name = m[1] as string;
        if (new RegExp(`\\b${name}\\??\\.(objects|children)\\b`).test(text))
          offenders.push(`${rel(f)}: ${name}.objects (slide cru)`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Teste GERADO: cada comando de src/doc/commands/*.ts com as amostras do arquivo
// ---------------------------------------------------------------------------

type AnyCommand = DocCommand<unknown>;
const modules = import.meta.glob<Record<string, unknown>>('../src/doc/commands/*.ts', { eager: true });

function commandsOf(mod: Record<string, unknown>): AnyCommand[] {
  return Object.values(mod).filter(
    (v): v is AnyCommand =>
      typeof v === 'object' &&
      v !== null &&
      typeof (v as { id?: unknown }).id === 'string' &&
      typeof (v as { apply?: unknown }).apply === 'function',
  );
}

/**
 * Por que um patch fere o contrato (ou `null`): só valem chaves de TOPO de um objeto
 * (`…objects[i](.children[j])*.<chave>`), listas INTEIRAS (`….objects`/`….children`), campos do
 * slide (timeline, escolhas…), o slide inteiro, o projeto e `loaded`. Escrita aninhada num objeto
 * (`….objects[i].fill.color`) ou troca de um item da lista pelo índice (`….objects[i]`) não.
 */
function patchProblem(p: Patch): string | null {
  const path = p.path;
  // F6 (L01): tabelas (`data`) e scripts (`files`) do documento são arquivos à parte, sem objetos de cena
  if (path[0] === 'project' || path[0] === 'loaded' || path[0] === 'data' || path[0] === 'files') return null;
  if (path[0] !== 'slides') return `raiz inesperada ${String(path[0])}`;
  if (path.length <= 2 || path[2] !== 'objects') return null;
  let j = 2;
  while (path[j] === 'objects' || path[j] === 'children') {
    if (j + 1 === path.length) return null; // lista inteira
    if (typeof path[j + 1] !== 'number') return `índice inesperado em ${path.join('.')}`;
    if (j + 2 === path.length) return `item trocado pelo índice (${p.op} ${path.join('.')}) — troque a lista inteira`;
    if (path[j + 2] === 'children') {
      j += 2;
      continue;
    }
    return j + 3 === path.length
      ? null
      : `escrita aninhada (${p.op} ${path.join('.')}) — troque a chave de topo inteira`;
  }
  return null;
}

/** Argumentos genéricos para comandos sem amostra (o 1º que aplicar sem recusa é conferido). */
function genericArgs(f: ContractFixture): unknown[] {
  return [
    { slide: f.slide, ids: [f.shape] },
    { slide: f.slide, id: f.shape },
    { slide: f.slide, ids: [f.nestedChild] },
    { slide: f.slide, id: f.nestedChild },
    { slide: f.slide, ids: [f.image] },
    { slide: f.slide, id: f.image },
    {},
  ];
}

interface ContractRun {
  file: string;
  command: string;
  args: unknown;
  patches: number;
  problems: string[];
}

/**
 * Roda um comando no projeto sintético. `full`: também validade e integridade (amostras do dono
 * do comando); com argumentos GENÉRICOS (sem amostra) só o formato dos patches vale — argumento
 * sem sentido pode gerar valor inválido sem que o comando esteja errado.
 */
function runContract(file: string, cmd: AnyCommand, args: unknown, full = true): ContractRun {
  const doc = richDoc();
  const ctx: CommandContext = {
    selection: { slide: CONTRACT_FIXTURE.slide, slides: [CONTRACT_FIXTURE.slide], objects: [CONTRACT_FIXTURE.shape] },
    newUlid: seqUlid(),
    now: 0,
  };
  const r = runCommand(doc, cmd, args, ctx);
  const problems = r.patches.flatMap((p) => patchProblem(p) ?? []);
  if (full) problems.push(...docProblems(r.doc));
  const undone = applyPatches(r.doc, r.inverse);
  try {
    expect(undone).toEqual(doc);
  } catch {
    problems.push('desfazer não devolve o documento igual');
  }
  return { file, command: cmd.id, args, patches: r.patches.length, problems };
}

/**
 * Comandos SEM amostra que os argumentos genéricos não conseguem rodar, ACEITOS por enquanto — cada
 * um com o pedido à tarefa dona (CONTRACT.md do editor, E01 › Pedidos). Comando novo nessa situação
 * REPROVA (exporte `CONTRACT_SAMPLES` no arquivo do comando); um que passou a ser verificado só
 * aparece no log (tire daqui). Vazia desde 14/10: `canvas.ts` (E05) e `text.ts` (E09) exportam
 * `CONTRACT_SAMPLES` — todo comando de `src/doc/commands/` roda com amostra própria.
 */
const PENDING_SAMPLES: Readonly<Record<string, string>> = {};

describe('teste GERADO do contrato: cada comando de cada tarefa num objeto de GRUPO girado e espelhado', () => {
  const runs: ContractRun[] = [];
  const missing: string[] = [];
  const unchecked: string[] = [];
  for (const [path, mod] of Object.entries(modules)) {
    const file = path.split('/').pop() as string;
    const samples = mod['CONTRACT_SAMPLES'] as ContractSamples | undefined;
    for (const cmd of commandsOf(mod)) {
      const sample = samples?.[cmd.id];
      if (sample === 'skip') continue;
      if (typeof sample === 'function') {
        for (const args of sample(CONTRACT_FIXTURE)) {
          try {
            runs.push(runContract(file, cmd, args));
          } catch (e) {
            runs.push({ file, command: cmd.id, args, patches: 0, problems: [`recusado: ${(e as Error).message}`] });
          }
        }
        continue;
      }
      // sem amostra: o arquivo que já exporta CONTRACT_SAMPLES precisa cobrir todos os comandos
      if (samples) missing.push(`${file}: ${cmd.id}`);
      let checked = false;
      for (const args of genericArgs(CONTRACT_FIXTURE)) {
        let run: ContractRun;
        try {
          run = runContract(file, cmd, args, false);
        } catch {
          continue;
        }
        if (!run.patches) continue;
        runs.push(run);
        checked = true;
        break;
      }
      if (!checked && !samples) unchecked.push(`${file}: ${cmd.id}`);
    }
  }

  it('todo comando com amostra aplica, muda só chaves de topo/listas inteiras, fica válido e desfaz igual', () => {
    const bad = runs.filter((r) => r.problems.length || !r.patches);
    console.log(
      `[editor] contrato: ${runs.length} execuções de ${new Set(runs.map((r) => r.command)).size} comandos` +
        (unchecked.length
          ? `; SEM AMOSTRA e não verificados (exporte CONTRACT_SAMPLES; só reprova fora de PENDING_SAMPLES): ${unchecked.join(', ')}`
          : ''),
    );
    expect(
      bad.map((r) => `${r.file} ${r.command} ${JSON.stringify(r.args)}: ${r.problems.join('; ') || 'nenhum patch'}`),
    ).toEqual([]);
  });

  it('arquivo que exporta CONTRACT_SAMPLES cobre todos os seus comandos', () => {
    expect(missing).toEqual([]);
  });

  it('comando SEM amostra que não roda com argumentos genéricos só passa se estiver na lista de PENDENTES (com o pedido)', () => {
    const stale = Object.keys(PENDING_SAMPLES).filter((k) => !unchecked.includes(k));
    if (stale.length) console.log(`[editor] contrato: já verificados, tire de PENDING_SAMPLES: ${stale.join(', ')}`);
    expect(unchecked.filter((k) => !(k in PENDING_SAMPLES))).toEqual([]);
  });

  it('os comandos do núcleo (E01) estão todos cobertos', () => {
    const core = ['objects.ts', 'slides.ts', 'sections.ts', 'assets.ts', 'project.ts'];
    const ids = new Set(runs.filter((r) => core.includes(r.file)).map((r) => r.command));
    const expected = Object.entries(modules)
      .filter(([p]) => core.includes(p.split('/').pop() as string))
      .flatMap(([, m]) => commandsOf(m).map((c) => c.id));
    expect(expected.filter((id) => !ids.has(id))).toEqual([]);
    expect(expected.length).toBeGreaterThanOrEqual(30);
  });

  it('o verificador de patch pega escrita aninhada e troca pelo índice', () => {
    expect(patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects', 0, 'fill'], value: 1 })).toBeNull();
    expect(
      patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects', 0, 'children', 2, 'x'], value: 1 }),
    ).toBeNull();
    expect(patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects'], value: [] })).toBeNull();
    expect(patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects', 0, 'children'], value: [] })).toBeNull();
    expect(patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'timeline', 'main', 0], value: 1 })).toBeNull();
    expect(patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects', 0, 'fill', 'color'], value: 1 })).toMatch(
      /aninhada/,
    );
    expect(patchProblem({ op: 'add', path: ['slides', 'a.s1', 'objects', 3], value: {} })).toMatch(/índice/);
    expect(
      patchProblem({ op: 'replace', path: ['slides', 'a.s1', 'objects', 1, 'children', 0, 'on', 'click'], value: [] }),
    ).toMatch(/aninhada/);
  });
});
