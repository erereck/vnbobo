// @vitest-environment node
/**
 * F6 (PLANO_F6 L01 "Documento"): TABELAS (`EditorDoc.data`, `data/<arquivo>.json`) e SCRIPTS (`EditorDoc.files`,
 * `scripts/**`) no documento do editor — sob demanda, com comandos, história, `changedSince`, gravação em duas
 * fases (tabela pela `serializeDocument`, script como TEXTO LF), concorrência otimista pelo hash, diário/recuperação
 * e a migração (tabela/script/regra num importado = ESTRUTURAL). Critérios (a), (b) e (g) da L01. Dados SINTÉTICOS.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  f6SectionFieldIssues,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type JsonValue,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { defineCommand } from '../src/doc/command.ts';
import { deleteScript, setTableCell, setTableData, writeScript } from '../src/doc/commands/project-files.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { changedSince, createDoc, hydrateData, hydrateFiles, isScriptPath, sectionFiles } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { listScripts, loadScripts, loadTables } from '../src/io/doc-files.ts';
import { createMemoryJournalStore } from '../src/io/journal.ts';
import { migrationDiff } from '../src/io/migration.ts';
import { openProjectInto } from '../src/io/open.ts';
import { recoverJournal } from '../src/io/recovery.ts';
import { saveProject } from '../src/io/save.ts';
import { sessionOf } from '../src/io/session.ts';
import { ioView } from '../src/io/view.ts';
import { diskFs, fsSource, memSource, tick, twoSectionFiles } from './io-support.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const NO_PERSIST = { journal: null, lock: false } as const;

/** A fixture de duas seções + 1 tabela (objeto por chave) + 1 script de minigame (sintéticos). */
function withData(extra: (p: Project) => void = () => undefined): Record<string, string> {
  const files = twoSectionFiles((p) => {
    p.tables = [{ id: 'loja', file: 'data/loja.json', description: 'Itens da loja' }];
    p.modules = [{ id: 'heli', entry: 'scripts/heli.ts' }];
    extra(p);
  });
  files['data/loja.json'] = serializeDocument({ Espada: { preco: 10, dano: 3 }, Escudo: { preco: 8, dano: 0 } });
  files['scripts/heli.ts'] = 'export default { title: "Heli" };\n';
  files['scripts/util/vetor.ts'] = 'export const soma = (a: number, b: number) => a + b;\n';
  return files;
}

async function open(files: Record<string, string>, store: EditorStore = createEditorStore({ newUlid: seqUlid() })) {
  const r = await openProjectInto(store, memSource(files), NO_PERSIST);
  expect(r.errors).toEqual([]);
  return store;
}

/** O que seria gravado valida e tem integridade (PLANO_F6 §1 regra 6). */
function expectValid(store: EditorStore): void {
  const doc = store.getState().doc!;
  expect(validateProject(doc.project, ENGINE_ACCEPT).ok).toBe(true);
  for (const f of sectionFiles(doc)) expect(validateSectionFile(f, ENGINE_ACCEPT).ok).toBe(true);
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

describe('tabelas e scripts no documento (L01 a)', () => {
  it('abrir NÃO lê tabelas nem scripts; `loadTables`/`loadScripts` leem sob demanda, fora da história', async () => {
    const files = withData();
    const store = await open(files);
    const st = () => store.getState();
    expect(st().doc!.data).toEqual({});
    expect(st().doc!.files).toEqual({});
    expect(await listScripts(store)).toEqual(['scripts/heli.ts', 'scripts/util/vetor.ts']);
    const t = await loadTables(store);
    expect(t).toEqual({ loaded: ['loja'], failed: [] });
    const s = await loadScripts(store);
    expect(s.loaded.sort()).toEqual(['scripts/heli.ts', 'scripts/util/vetor.ts']);
    expect(st().doc!.data['loja']).toEqual({ Espada: { preco: 10, dano: 3 }, Escudo: { preco: 8, dano: 0 } });
    expect(st().doc!.files['scripts/heli.ts']).toBe('export default { title: "Heli" };\n');
    // hidratar não suja nem entra na história
    expect(st().isDirty()).toBe(false);
    expect(st().history.past.length).toBe(0);
    // o hash dos bytes lidos fica na sessão (concorrência otimista ao gravar)
    expect(sessionOf(store).hashes.get('data/loja.json')).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionOf(store).hashes.get('scripts/heli.ts')).toMatch(/^[0-9a-f]{64}$/);
    // pedir de novo não relê nem troca (pode haver edição não gravada)
    expect(await loadTables(store, ['loja'])).toEqual({ loaded: ['loja'], failed: [] });
  });

  it('mudar uma CÉLULA = 1 entrada de desfazer e `changedSince` = só data/loja.json; desfazer volta igual', async () => {
    const files = withData();
    const store = await open(files);
    const st = () => store.getState();
    await loadTables(store);
    const before = st().doc!;
    expect(st().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'preco'], value: 12 })).toBe(true);
    expect(st().history.past.length).toBe(1);
    const ch = changedSince(st().savedDoc!, st().doc!);
    expect(ch).toEqual({ project: false, sections: [], removed: [], data: ['loja'] });
    expectValid(store);
    st().undo();
    expect(st().doc).toEqual(before);
    expect(st().isDirty()).toBe(false);
    st().redo();
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    // a tabela (bytes canônicos) e o editor.json da 1ª gravação; NADA de seção nem project.json
    expect(r.written).toEqual(['data/loja.json', 'editor.json']);
    expect(files['data/loja.json']).toBe(
      serializeDocument({ Espada: { preco: 12, dano: 3 }, Escudo: { preco: 8, dano: 0 } }),
    );
    // gravar de novo sem edição = nada
    expect((await saveProject(store)).written ?? []).toEqual([]);
  });

  it('valor igual ou célula inexistente: sem entrada; tabela não lida: o comando recusa com pt-BR', async () => {
    const store = await open(withData());
    const st = () => store.getState();
    expect(st().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'preco'], value: 1 })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/ainda está carregando/);
    await loadTables(store);
    // valor igual: sem efeito (`false`) e sem entrada
    expect(st().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'preco'], value: 10 })).toBe(false);
    expect(st().history.past.length).toBe(0);
    expect(st().dispatch(setTableCell, { table: 'loja', path: ['Arco', 'preco'], value: 5 })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/não existe na tabela loja/);
    // a planilha inteira de uma vez (colar)
    expect(st().dispatch(setTableData, { table: 'loja', value: { Arco: { preco: 5, dano: 2 } } })).toBe(true);
    expect(st().history.past.length).toBe(1);
  });

  it('mudar um SCRIPT = 1 entrada e `changedSince` = só o script; grava TEXTO com fim de linha LF', async () => {
    const files = withData();
    const store = await open(files);
    const st = () => store.getState();
    await loadScripts(store, ['scripts/heli.ts']);
    const text = 'export default {\r\n  title: "Heli 2",\r\n};\r\n';
    expect(st().dispatch(writeScript, { path: 'scripts/heli.ts', text })).toBe(true);
    expect(st().history.past.length).toBe(1);
    expect(changedSince(st().savedDoc!, st().doc!)).toEqual({
      project: false,
      sections: [],
      removed: [],
      files: ['scripts/heli.ts'],
    });
    expectValid(store);
    const r = await saveProject(store);
    expect(r.status).toBe('saved');
    expect(r.written).toEqual(['scripts/heli.ts', 'editor.json']);
    expect(files['scripts/heli.ts']).toBe('export default {\n  title: "Heli 2",\n};\n');
    // um script NOVO (não lido: não existia) e excluir um lido
    expect(st().dispatch(writeScript, { path: 'scripts/novo.ts', text: 'export function ola() {}\n' })).toBe(true);
    await loadScripts(store, ['scripts/util/vetor.ts']);
    expect(st().dispatch(deleteScript, { path: 'scripts/util/vetor.ts' })).toBe(true);
    // excluir o script de um minigame declarado: recusa (o minigame ficaria sem arquivo)
    expect(st().dispatch(deleteScript, { path: 'scripts/heli.ts' })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/minigame heli/);
    const r2 = await saveProject(store);
    expect(r2.status).toBe('saved');
    expect(files['scripts/novo.ts']).toBe('export function ola() {}\n');
    expect(files['scripts/util/vetor.ts']).toBeUndefined();
    expect(await listScripts(store)).toEqual(['scripts/heli.ts', 'scripts/novo.ts']);
  });

  it('caminho fora de scripts/ (ou com ..) e script > 1 MB: recusados', async () => {
    const store = await open(withData());
    const st = () => store.getState();
    for (const path of ['../x.ts', 'scripts/../x.ts', 'data/x.ts', 'scripts/x.css', 'scripts/a\\b.ts'])
      expect(isScriptPath(path)).toBe(false);
    expect(st().dispatch(writeScript, { path: 'scripts/../x.ts', text: '' })).toBe(false);
    expect(st().dispatch(writeScript, { path: 'scripts/grande.ts', text: 'x'.repeat(1024 * 1024 + 1) })).toBe(false);
    expect(st().messages.at(-1)?.text).toMatch(/1 MB/);
  });

  it('tabela mudada no DISCO depois de lida: gravar recusa por conflito (concorrência otimista pelo hash)', async () => {
    const files = withData();
    const store = await open(files);
    const st = () => store.getState();
    await loadTables(store);
    st().dispatch(setTableCell, { table: 'loja', path: ['Escudo', 'dano'], value: 1 });
    files['data/loja.json'] = serializeDocument({ Espada: { preco: 99, dano: 3 } });
    const r = await saveProject(store);
    expect(r.status).toBe('cancelled');
    expect(r.conflict?.files).toEqual(['data/loja.json']);
    expect(files['data/loja.json']).toBe(serializeDocument({ Espada: { preco: 99, dano: 3 } }));
  });

  it('hidratar tabela não declarada ou script fora de scripts/ = DocLoadError; já lido não é trocado', () => {
    const files = withData();
    const doc = createDoc(JSON.parse(files['project.json']!) as Project);
    expect(() => hydrateData(doc, { outra: {} })).toThrow(/não está declarada/);
    expect(() => hydrateFiles(doc, { 'x.ts': '' })).toThrow(/inválido/);
    const a = hydrateData(doc, { loja: { A: 1 } as JsonValue });
    expect(hydrateData(a, { loja: { B: 2 } as JsonValue }).data['loja']).toEqual({ A: 1 });
    expect(hydrateFiles(doc, { 'scripts/a.ts': 'x\r\ny' }).files['scripts/a.ts']).toBe('x\ny');
  });

  it('edição durante a gravação continua suja; tabela lida durante a gravação continua limpa', async () => {
    const files = withData();
    const store = await open(files);
    const st = () => store.getState();
    await loadTables(store);
    st().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'dano'], value: 4 });
    const saving = saveProject(store);
    // durante: edita um script (lido agora) — continua sujo depois de gravar
    await loadScripts(store, ['scripts/heli.ts']);
    st().dispatch(writeScript, { path: 'scripts/heli.ts', text: 'export default {};\n' });
    expect((await saving).status).toBe('saved');
    expect(st().isDirty()).toBe(true);
    expect(changedSince(st().savedDoc!, st().doc!).files).toEqual(['scripts/heli.ts']);
    expect(changedSince(st().savedDoc!, st().doc!).data).toBeUndefined();
  });
});

describe('projeto importado em migração (L01 b)', () => {
  const IMPORTED = (p: Project): void => {
    p.import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ file: 'f.pptx', chapter: 'demo', bytes: 1 }],
    };
  };
  const addTable = defineCommand<{ id: string }>({
    id: 'test.addTable',
    label: 'Nova tabela',
    apply(draft, { id }) {
      draft.project.tables.push({ id, file: `data/${id}.json` });
      draft.data[id] = { A: { x: 1 } };
    },
  });
  const addRule = defineCommand<Record<string, never>>({
    id: 'test.addRule',
    label: 'Nova regra',
    apply(draft) {
      const s = draft.slides['demo.s256']!;
      draft.slides['demo.s256'] = { ...s, watches: [{ id: 'w1', when: 'true', actions: [] }] } as typeof s;
    },
  });

  const addChapterRule = defineCommand<Record<string, never>>({
    id: 'test.addChapterRule',
    label: 'Nova Regra do Capítulo',
    apply(draft) {
      draft.project.chapters[0]!.watches = [{ id: 'cw1', when: 'true', actions: [] }];
    },
  });

  it('criar tabela, script ou Regra do Capítulo num importado = mudança ESTRUTURAL (pede Concluir migração)', async () => {
    for (const [what, run] of [
      ['tabela', (store: EditorStore) => store.getState().dispatch(addTable, { id: 'nova' })],
      ['script', (store: EditorStore) => store.getState().dispatch(writeScript, { path: 'scripts/n.ts', text: '' })],
      ['Regra do Capítulo', (store: EditorStore) => store.getState().dispatch(addChapterRule, {})],
    ] as const) {
      const store = await open(twoSectionFiles(IMPORTED));
      expect(run(store)).toBe(true);
      const st = store.getState();
      const diff = migrationDiff(st.savedDoc!, st.doc!);
      expect(diff.structural.length, what).toBeGreaterThan(0);
      if (what === 'Regra do Capítulo') expect(diff.structural.join(' ')).toContain('Regras do Capítulo');
      if (what === 'script') expect(diff.structural).toContain('scripts');
      if (what === 'tabela') expect(diff.structural).toContain('tabelas (Dados)');
      // a nota de antes continua patch de propriedade
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'n' });
    }
  });

  it('Regras do Slide num slide que JÁ existe = PATCH desde que o importador aceita a F6 (regra 7; W13 onda 1)', async () => {
    const store = await open(twoSectionFiles(IMPORTED));
    expect(store.getState().dispatch(addRule, {})).toBe(true);
    const st = store.getState();
    const diff = migrationDiff(st.savedDoc!, st.doc!);
    expect(diff.structural).toEqual([]);
    expect(diff.ops.map((o) => [o.target, o.path])).toEqual([[{ kind: 'slide', id: 'demo.s256' }, '/watches']]);
  });

  // verificador da L01: `slideTime()` num campo de expressão que JÁ existia virava patch de propriedade
  const editSlide = defineCommand<{ fn: (s: Slide) => Slide }>({
    id: 'test.editSlideF6',
    label: 'Lógica no slide (teste)',
    apply(draft, { fn }) {
      draft.slides['demo.s256'] = fn(JSON.parse(JSON.stringify(draft.slides['demo.s256'])) as Slide);
    },
  });
  /** O importado com um rótulo de variável (controle) no 1º slide — o objeto JÁ existe antes da edição. */
  const withLabel = (): Record<string, string> => {
    const files = twoSectionFiles(IMPORTED);
    const key = 'chapters/demo/main.json';
    const sec = JSON.parse(files[key]!) as SectionFile;
    sec.slides[0]!.objects.push({
      id: 'demo.s256/90',
      name: 'Placar',
      kind: 'control',
      x: 40,
      y: 40,
      w: 120,
      h: 30,
      control: { type: 'label', text: '{pontos} pontos' },
    } as SceneObject);
    files[key] = serializeDocument(sec);
    return files;
  };
  const objectAt = (s: Slide, id: string): SceneObject => s.objects.find((o) => o.id === id)!;

  it('`slideTime()` numa condição de OBJETO = patch (regra 7); numa ação ou num rótulo de controle = ESTRUTURAL', async () => {
    // a condição de objeto (`visibleWhen`/`enabledWhen`) é da lista da regra 7: vira PATCH desde que o importador
    // valida com `ENGINE_ACCEPT` (W13 onda 1) — antes era estrutural (o importador recusaria o arquivo)
    for (const [what, key, expr] of [
      ['visibleWhen', 'visibleWhen', 'slideTime() > 2000'],
      ['enabledWhen', 'enabledWhen', 'slideTime() < 500'],
    ] as const) {
      const store = await open(withLabel());
      store.getState().dispatch(editSlide, {
        fn: (s) => ({ ...s, objects: s.objects.map((o) => (o.id === 'demo.s256/3' ? { ...o, [key]: expr } : o)) }),
      });
      const diff = migrationDiff(store.getState().savedDoc!, store.getState().doc!);
      expect(diff.structural, what).toEqual([]);
      expect(
        diff.ops.map((o) => o.path),
        what,
      ).toEqual([`/${key}`]);
    }
    const cases: [string, (s: Slide) => Slide][] = [
      ['onEnter (if)', (s) => ({ ...s, onEnter: [{ do: 'if', cond: 'slideTime() > 1', then: [{ do: 'next' }] }] })],
      [
        'clique (setVar)',
        (s) => ({
          ...s,
          objects: s.objects.map((o) =>
            o.id === 'demo.s256/3'
              ? { ...o, on: { click: [{ do: 'setVar', name: 'pontos', op: 'set', value: 'slideTime()' }] } }
              : o,
          ),
        }),
      ],
      [
        'rótulo de controle',
        (s) => ({
          ...s,
          objects: s.objects.map((o) =>
            o.id === 'demo.s256/90' && o.kind === 'control'
              ? { ...o, control: { type: 'label' as const, text: '{slideTime()} ms' } }
              : o,
          ),
        }),
      ],
    ];
    for (const [what, fn] of cases) {
      const store = await open(withLabel());
      expect(objectAt(store.getState().doc!.slides['demo.s256']!, 'demo.s256/90'), what).toBeTruthy();
      expect(store.getState().dispatch(editSlide, { fn }), what).toBe(true);
      const st = store.getState();
      const diff = migrationDiff(st.savedDoc!, st.doc!);
      expect(diff.structural, what).toContain('Tempo no slide');
      expect(diff.ops, what).toEqual([]);
      // (é lógica da F6 — o formato a acusaria sem `ENGINE_ACCEPT`; fica estrutural por decisão: regra 7)
      const file = sectionFiles(st.doc!).find((f) => f.slides.some((s) => s.id === 'demo.s256'))!;
      expect(f6SectionFieldIssues(file).length, what).toBeGreaterThan(0);
    }
    // e uma edição COMUM no mesmo objeto continua patch (a detecção olha o VALOR da chave, não o objeto inteiro)
    const store = await open(withLabel());
    store.getState().dispatch(editSlide, {
      fn: (s) => ({ ...s, objects: s.objects.map((o) => (o.id === 'demo.s256/3' ? { ...o, x: o.x + 10 } : o)) }),
    });
    const diff = migrationDiff(store.getState().savedDoc!, store.getState().doc!);
    expect(diff.structural).toEqual([]);
    expect(diff.ops.map((o) => o.path)).toEqual(['/x']);
  });
});

describe('recuperação (L01 g)', () => {
  it('editar uma tabela e um script → fechar à força → reabrir oferece recuperar os DOIS', async () => {
    const files = withData();
    const journal = createMemoryJournalStore();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), {
      journal,
      lock: false,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    const st = () => store.getState();
    await loadTables(store);
    await loadScripts(store, ['scripts/heli.ts']);
    st().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'preco'], value: 50 });
    st().dispatch(writeScript, { path: 'scripts/heli.ts', text: 'export default { title: "editado" };\n' });
    await tick(80);
    const entry = [...journal.entries.values()][0]!;
    expect(entry.data).toEqual({ loja: { Espada: { preco: 50, dano: 3 }, Escudo: { preco: 8, dano: 0 } } });
    expect(entry.files).toEqual({ 'scripts/heli.ts': 'export default { title: "editado" };\n' });
    expect(entry.base['data/loja.json']).toMatch(/^[0-9a-f]{64}$/);
    expect(entry.base['scripts/heli.ts']).toMatch(/^[0-9a-f]{64}$/);
    // "fechar à força": store novo, mesmos arquivos e o mesmo diário
    const again = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(again, memSource(files), { journal, lock: false, autosave: false });
    expect(r.recovery).toBe('offered');
    expect(ioView(again.getState()).recovery).toMatchObject({ tables: 1, scripts: 1, mismatch: [] });
    expect(await recoverJournal(again)).toBe(true);
    const doc = again.getState().doc!;
    expect(doc.data['loja']).toEqual(entry.data!['loja']);
    expect(doc.files['scripts/heli.ts']).toBe('export default { title: "editado" };\n');
    expect(again.getState().isDirty()).toBe(true);
    const saved = await saveProject(again);
    expect(saved.status).toBe('saved');
    expect(files['scripts/heli.ts']).toBe('export default { title: "editado" };\n');
  });

  it('tabela mudada por fora depois do diário: a oferta diz o conflito (mismatch)', async () => {
    const files = withData();
    const journal = createMemoryJournalStore();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), {
      journal,
      lock: false,
      autosave: { idleMs: 20, maxMs: 200, target: null, doc: null },
    });
    await loadTables(store);
    store.getState().dispatch(setTableCell, { table: 'loja', path: ['Espada', 'preco'], value: 51 });
    await tick(80);
    files['data/loja.json'] = serializeDocument({ outro: { preco: 1 } });
    const again = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(again, memSource(files), { journal, lock: false, autosave: false });
    expect(ioView(again.getState()).recovery?.mismatch).toEqual(['data/loja.json']);
  });
});

// --- dados reais (cópia; skipIf) — critério (a): gravar e reabrir o SUB sem edição = 0 arquivos regravados ------

const SUB = join(LOCAL_PROJECTS, 'subteste');
const tmp: string[] = [];
afterAll(() => {
  for (const d of tmp) rmSync(d, { recursive: true, force: true });
});

describe.skipIf(!existsSync(join(SUB, 'project.json')))('SUB real (cópia em pasta temporária)', () => {
  it('abrir, ler as 4 tabelas, gravar sem edição = 0 arquivos; tabela de volta ao valor = 0 arquivos', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l01-sub-'));
    tmp.push(dir);
    // só JSON (project, seções, data/, editor.json/patches): as imagens não importam aqui
    cpSync(SUB, dir, {
      recursive: true,
      filter: (src) => statSync(src).isDirectory() || /\.(json|ts|js)$/.test(src),
    });
    const mtimes = (): Record<string, number> => {
      const out: Record<string, number> = {};
      const walk = (d: string, rel: string): void => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const r = rel ? `${rel}/${e.name}` : e.name;
          if (e.isDirectory()) walk(join(d, e.name), r);
          else out[r] = statSync(join(d, e.name)).mtimeMs;
        }
      };
      walk(dir, '');
      return out;
    };
    const store = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(store, fsSource(await diskFs(dir), 'sub'), NO_PERSIST);
    expect(r.errors).toEqual([]);
    const st = () => store.getState();
    const ids = st().doc!.project.tables.map((t) => t.id);
    expect(ids.length).toBeGreaterThanOrEqual(4);
    const t = await loadTables(store);
    expect(t.failed).toEqual([]);
    expect(t.loaded.sort()).toEqual([...ids].sort());
    const before = mtimes();
    // o 1º Salvar de um importado CRIA os marcadores do editor (`editor.json` "em migração" e o patch vazio —
    // comportamento do E02); nenhum arquivo que JÁ existia é regravado (seções, project.json, data/)
    const s1 = await saveProject(store);
    expect((s1.written ?? []).filter((f) => f in before)).toEqual([]);
    for (const f of s1.written ?? []) expect(['editor.json', 'patches/editor.json']).toContain(f);
    const marked = mtimes();
    for (const [f, t] of Object.entries(before)) expect(marked[f], f).toBe(t);
    // uma célula e de volta: o documento volta ao gravado (referência reaproveitada) — nada a gravar
    const first = ids[0]!;
    const data = st().doc!.data[first]!;
    const key = Array.isArray(data) ? 0 : Object.keys(data as object)[0]!;
    st().dispatch(setTableCell, { table: first, path: [key, '__l01'], value: 1 });
    st().undo();
    expect(changedSince(st().savedDoc!, st().doc!).data).toBeUndefined();
    const s2 = await saveProject(store);
    expect(s2.written ?? []).toEqual([]);
    expect(mtimes()).toEqual(marked);
    // reabrir a cópia e gravar sem edição: 0 arquivos
    const again = createEditorStore({ newUlid: seqUlid() });
    expect((await openProjectInto(again, fsSource(await diskFs(dir), 'sub'), NO_PERSIST)).errors).toEqual([]);
    await loadTables(again);
    expect((await saveProject(again)).written ?? []).toEqual([]);
    expect(mtimes()).toEqual(marked);
  }, 120_000);
});
