// @vitest-environment node
/**
 * GUARDA DA F6 no editor (PLANO_F6 §1 regra 4, §1.1 e L01 (e)):
 *
 * - VARREDURA: toda chamada de validador do formato em `editor/src`, `editor/dev` e `editor/templates` passa a
 *   constante `ENGINE_ACCEPT` (nunca um literal `{ f5: 'accept' }`) — quando a guarda mudar de padrão, nenhum lugar
 *   fica para trás;
 * - `F6_ON_DISK`: LIGADA desde o fim da onda 1 da F6 (W13) — gravar um documento com campo da F6 GRAVA (e reabrir
 *   devolve igual); enquanto esteve desligada, a gravação era RECUSADA com a mensagem pt-BR (`f6RefusedMessage`, que
 *   continua no código e testada aqui — voltar a desligar é um lugar);
 * - os MODELOS do Novo projeto: "Em branco" sem campo da F6; o "Novela visual" só com o HUD de exemplo (Contador
 *   + Barra — `Chapter.hud`, `control meter` e as marcas `component`) QUANDO ligado (`NOVELA_VISUAL_HUD`): a guarda do
 *   formato virou `accept` no fechamento da F6, mas o exemplo continua DESLIGADO por decisão da L11 (fica por cima de
 *   toda fala; pergunta ao Erick) — o teste vale nos dois estados;
 * - a varredura do REPOSITÓRIO inteiro (fora do editor também) mora no formato: `format/test/f6-close.test.ts`;
 * - a detecção do editor (`f6FieldsOf*`) é um SUPERCONJUNTO da guarda do formato (nunca grava calado algo que o
 *   formato recusaria).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  f6ProjectFieldIssues,
  f6SectionFieldIssues,
  f6SlideFieldIssues,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { defineCommand } from '../src/doc/command.ts';
import { writeScript } from '../src/doc/commands/project-files.ts';
import { setSlideNotes, syncSectionCopiesAt } from '../src/doc/commands/slides.ts';
import { f6FieldNames, f6FieldsOfProject, f6FieldsOfSlide } from '../src/doc/f6.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { NOVELA_VISUAL_HUD } from '../src/hud/example.ts';
import { openProjectInto } from '../src/io/open.ts';
import { F6_ON_DISK, f6RefusedMessage, saveProject } from '../src/io/save.ts';
import { memSource, twoSectionFiles } from './io-support.ts';
import { seqUlid } from './support.ts';

const EDITOR = join(import.meta.dirname, '..');
const VALIDATORS =
  /\b(validateProject|validateSectionFile|validateSlide|assertValidProject|assertValidSectionFile|assertValidSlide)\s*\(/g;
/**
 * Lugares conhecidos que ainda não usam a constante — cada um com o PEDIDO ao dono (o arquivo não é da L01). Quando o
 * dono trocar, a linha sai daqui (o teste não falha por ela ter sido corrigida).
 */
const PENDING: Readonly<Record<string, string>> = {
  // vazio desde a W15 (F7): `dev/import-route.ts` passou a `ENGINE_ACCEPT` (pedido L01 1 / L11 2, feito pelo arquiteto
  // do editor da F7)
};

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') out.push(...filesUnder(p));
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

/** O código sem os comentários (os literais citados em comentário não contam). */
function code(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** Os argumentos de cada chamada a validador (texto entre os parênteses, aninhamento respeitado). */
function validatorCalls(src: string): { name: string; args: string; line: number }[] {
  const out: { name: string; args: string; line: number }[] = [];
  for (const m of src.matchAll(VALIDATORS)) {
    const start = (m.index ?? 0) + m[0].length;
    // definição/importação/reexportação (`export const validateProject = (`…) não é chamada
    const before = src.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
    if (/(function|const|let|var|\.)\s*$/.test(before)) continue;
    let depth = 1;
    let i = start;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') depth--;
    }
    out.push({ name: m[1] as string, args: src.slice(start, i - 1), line: src.slice(0, m.index).split('\n').length });
  }
  return out;
}

describe('varredura: a guarda pela constante ÚNICA (L01 e)', () => {
  const files = ['src', 'dev', 'templates'].flatMap((d) => filesUnder(join(EDITOR, d)));

  it('acha os 7 lugares da §1.1 (e nenhum validador sem `ENGINE_ACCEPT` fora dos pedidos conhecidos)', () => {
    const offenders: string[] = [];
    const places = new Set<string>();
    for (const f of files) {
      const rel = relative(EDITOR, f).replaceAll('\\', '/');
      const calls = validatorCalls(code(readFileSync(f, 'utf8')));
      for (const c of calls) {
        if (/\bENGINE_ACCEPT\b/.test(c.args)) places.add(rel);
        else if (!PENDING[rel]) offenders.push(`${rel}:${c.line} ${c.name}(${c.args.trim().slice(0, 60)})`);
      }
    }
    expect(offenders).toEqual([]);
    // os 7 lugares do editor da PLANO_F6 §1.1
    for (const p of [
      'src/io/open.ts',
      'src/io/save.ts',
      'src/preview/doc-source.ts',
      'dev/project-write.ts',
      'dev/preview-route.ts',
      'src/compact/apply.ts',
      'templates/generate.ts',
    ])
      expect(places.has(p), p).toBe(true);
  });

  it('nenhum LITERAL de guarda (`{ f5: … }`/`{ f6: … }`) no código do editor (só a constante)', () => {
    const offenders: string[] = [];
    for (const f of files) {
      const rel = relative(EDITOR, f).replaceAll('\\', '/');
      if (PENDING[rel]) continue;
      const src = code(readFileSync(f, 'utf8'));
      for (const m of src.matchAll(/\{\s*f[56]\s*:\s*'(accept|refuse)'/g))
        offenders.push(`${rel}:${src.slice(0, m.index).split('\n').length}`);
    }
    expect(offenders).toEqual([]);
  });

  it('a varredura PEGA uma chamada sem a constante (o teste do teste)', () => {
    const calls = validatorCalls(code("const r = validateSectionFile(raw, { f5: 'accept' });\nvalidateProject(json);"));
    expect(calls.map((c) => /ENGINE_ACCEPT/.test(c.args))).toEqual([false, false]);
    expect(validatorCalls(code('// validateProject(x)\nexport const validateSlide = (j) => 1;'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// F6_ON_DISK = false
// ---------------------------------------------------------------------------------------------

type SlideEdit = (s: Slide) => Slide;
const editSlide = defineCommand<{ fn: SlideEdit }>({
  id: 'test.f6Slide',
  label: 'Lógica da F6 (teste)',
  apply(draft, { fn }) {
    draft.slides['demo.s256'] = fn(JSON.parse(JSON.stringify(draft.slides['demo.s256'])) as Slide);
    // a cópia da seção (`Section.conditional`) em dia, como todo comando que muda `showWhen`
    syncSectionCopiesAt(draft, 0, 0);
  },
});
const editProject = defineCommand<{ fn: (p: Project) => void }>({
  id: 'test.f6Project',
  label: 'Lógica da F6 no projeto (teste)',
  apply(draft, { fn }) {
    const p = JSON.parse(JSON.stringify(draft.project)) as Project;
    fn(p);
    draft.project = p;
  },
});

const SLIDE_CASES: [string, SlideEdit][] = [
  ['timers', (s) => ({ ...s, timers: [{ id: 't1', afterMs: 5000, actions: [{ do: 'next' }] }] })],
  ['watches', (s) => ({ ...s, watches: [{ id: 'w1', when: 'true', actions: [] }] })],
  ['showWhen', (s) => ({ ...s, showWhen: 'true' })],
  ['hud', (s) => ({ ...s, hud: 'hide' })],
  ['advance.when', (s) => ({ ...s, advance: { ...s.advance, when: 'true' } })],
  [
    'component',
    (s) => ({
      ...s,
      objects: s.objects.map((o, i) => (i === 0 ? { ...o, component: { type: 'meter', version: 1 } } : o)),
    }),
  ],
  [
    'slideTime()',
    (s) => ({
      ...s,
      objects: s.objects.map((o, i) => (i === 0 ? { ...o, visibleWhen: 'slideTime() > 100' } : o)),
    }),
  ],
];

describe('F6_ON_DISK LIGADA (W13 onda 1): a lógica nova VAI para o disco — L01 (e) depois do fechamento da onda 1', () => {
  it('a chave está LIGADA (o arquiteto da F6 ligou com L02 m1a+m1b, L03 e L04-A no portão global)', () => {
    expect(F6_ON_DISK).toBe(true);
  });

  for (const [field, fn] of SLIDE_CASES)
    it(`slide com ${field}: Salvar GRAVA o campo e reabrir o devolve igual`, async () => {
      const files = twoSectionFiles();
      const store = createEditorStore({ newUlid: seqUlid() });
      await openProjectInto(store, memSource(files), { journal: null, lock: false });
      store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'outra mudança' });
      expect(store.getState().dispatch(editSlide, { fn })).toBe(true);
      const slide = store.getState().doc!.slides['demo.s256']!;
      const r = await saveProject(store);
      expect(r.status, r.message).toBe('saved');
      expect(store.getState().isDirty()).toBe(false);
      // o disco tem o campo (a seção gravada valida com ENGINE_ACCEPT; o detector o acha) e reabrir devolve o MESMO slide
      const sec = JSON.parse(files['chapters/demo/main.json']!) as SectionFile;
      const written = sec.slides.find((x) => x.id === 'demo.s256')!;
      expect(f6FieldsOfSlide(written), field).toContain(field);
      const again = createEditorStore({ newUlid: seqUlid() });
      await openProjectInto(again, memSource(files), { journal: null, lock: false });
      expect(again.getState().doc!.slides['demo.s256']).toEqual(slide);
    });

  it('projeto com Regras do Capítulo / HUD / itens da mochila: GRAVA; um SCRIPT (texto) também', async () => {
    for (const [what, fn] of [
      ['chapter.watches', (p: Project) => (p.chapters[0]!.watches = [{ id: 'cw', when: 'true', actions: [] }])],
      ['chapter.hud', (p: Project) => (p.chapters[0]!.hud = { slide: 'demo.s258' })],
      [
        'variable.itemTable',
        (p: Project) => {
          p.tables.push({ id: 'itens', file: 'data/itens.json' });
          p.variables.push({
            name: 'mochila',
            type: 'list',
            initial: [],
            scope: 'series',
            itemTable: 'itens',
          } as never);
        },
      ],
    ] as const) {
      const files = twoSectionFiles();
      const store = createEditorStore({ newUlid: seqUlid() });
      await openProjectInto(store, memSource(files), { journal: null, lock: false });
      expect(store.getState().dispatch(editProject, { fn })).toBe(true);
      const r = await saveProject(store);
      expect(r.status, `${what}: ${r.message ?? ''}`).toBe('saved');
      expect(f6FieldsOfProject(JSON.parse(files['project.json']!) as Project), what).toContain(what);
    }
    // um script é TEXTO num arquivo à parte (`EditorDoc.files`): grava (o player só o carrega com a L04-B)
    const files = twoSectionFiles();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), { journal: null, lock: false });
    store.getState().dispatch(writeScript, { path: 'scripts/a.ts', text: 'export {};\n' });
    expect((await saveProject(store)).status).toBe('saved');
    expect(files['scripts/a.ts']).toBe('export {};\n');
  });

  // a recusa e as frases continuam no código (voltar a `F6_ON_DISK = false` é um lugar) — as frases seguem testadas
  it('a mensagem é pt-BR sem jargão de tarefa (nada de "L02"/"F6_ON_DISK"/caminho de documento)', () => {
    const m = f6RefusedMessage(['timers']);
    expect(m).not.toMatch(/\bL0\d|F6_ON_DISK|PLANO|docs\//);
    expect(m).toMatch(/Desfaça \(Ctrl\+Z\)/);
  });

  it('só colunas dos Dados / itens da mochila: a frase não promete a prévia (Pedido 4 da L05, W13 onda 1)', () => {
    for (const fields of [['table.columns'], ['variable.itemTable'], ['table.columns', 'variable.itemTable']]) {
      const m = f6RefusedMessage(fields);
      expect(m).toContain(f6FieldNames(fields)[0]);
      expect(m).not.toContain('prévia');
      expect(m).toMatch(/Desfaça \(Ctrl\+Z\)/);
    }
    // com um campo que JOGA junto, a frase de sempre
    expect(f6RefusedMessage(['table.columns', 'timers'])).toContain('já funciona na prévia');
  });

  it('a mensagem mostra os NOMES da interface — nunca a chave do JSON nem "F6" (verificador da L01)', () => {
    const all = [
      'timers',
      'watches',
      'showWhen',
      'hud',
      'advance.when',
      'imageExpr',
      'component',
      'control meter',
      'save.label',
      'slideTime()',
      'chapter.watches',
      'chapter.hud',
      'section.conditional',
      'table.columns',
      'variable.itemTable',
      'campo.desconhecido',
    ];
    const internal =
      /\bF6\b|chapter\.|section\.|variable\.|table\.|control meter|save\.label|slideTime|showWhen|advance\.when|imageExpr|itemTable|\btimers\b|\bwatches\b|desconhecido/;
    for (const m of [f6RefusedMessage(all), f6RefusedMessage(all, ['chapter.hud'])]) expect(m).not.toMatch(internal);
    expect(f6FieldNames(['chapter.hud', 'timers', 'slideTime()'])).toEqual([
      'HUD do Capítulo',
      'Temporizadores',
      'Tempo no slide',
    ]);
    // o mesmo nome uma vez só (showWhen e a cópia da seção)
    expect(f6FieldNames(['showWhen', 'section.conditional'])).toEqual(['Mostrar na sequência só quando…']);
  });

  it('campo da F6 que JÁ estava no disco (projeto feito por fora): grava como qualquer outro (a frase própria fica para a chave desligada)', async () => {
    const files = twoSectionFiles((p) => {
      p.chapters[0]!.hud = { slide: 'demo.s258' };
    });
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), { journal: null, lock: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'mudança comum' });
    store.getState().dispatch(editSlide, { fn: (s) => ({ ...s, timers: [{ id: 't', afterMs: 1, actions: [] }] }) });
    const r = await saveProject(store);
    expect(r.status, r.message).toBe('saved');
    expect((JSON.parse(files['project.json']!) as Project).chapters[0]!.hud).toEqual({ slide: 'demo.s258' });
    // a frase da chave desligada (testada como função pura): o que veio do disco e o que é de agora
    const m = f6RefusedMessage(['chapter.hud', 'timers'], ['chapter.hud']);
    expect(m).toContain('Este projeto já usa recursos (HUD do Capítulo)');
    expect(m).toContain('também usam: Temporizadores');
    expect(m).not.toMatch(/Desfaça/);
  });

  it('um TEXTO que cita "slideTime()" (anotação, nome) não é lógica: grava (verificador da L01)', async () => {
    const files = twoSectionFiles();
    const store = createEditorStore({ newUlid: seqUlid() });
    await openProjectInto(store, memSource(files), { journal: null, lock: false });
    store.getState().dispatch(setSlideNotes, { slide: 'demo.s256', notes: 'lembrar: slideTime() mede o tempo' });
    store.getState().dispatch(editSlide, { fn: (s) => ({ ...s, name: 'slideTime() > 3' }) });
    expect(f6FieldsOfSlide(store.getState().doc!.slides['demo.s256']!)).toEqual([]);
    expect((await saveProject(store)).status).toBe('saved');
    // e numa EXPRESSÃO, sim
    const s = store.getState().doc!.slides['demo.s256']!;
    expect(f6FieldsOfSlide({ ...s, onEnter: [{ do: 'if', cond: 'slideTime() > 3', then: [] }] })).toEqual([
      'slideTime()',
    ]);
  });
});

describe('detecção do editor ⊇ guarda do formato', () => {
  it('cada campo com efeito que o formato recusa, o editor também acusa (e os inertes a mais)', () => {
    const files = twoSectionFiles();
    const main = JSON.parse(files['chapters/demo/main.json']!) as SectionFile;
    const s0 = main.slides[0]!;
    for (const [field, fn] of SLIDE_CASES) {
      const s = fn(JSON.parse(JSON.stringify(s0)) as Slide);
      const mine = f6FieldsOfSlide(s);
      expect(mine.length, field).toBeGreaterThan(0);
      if (f6SlideFieldIssues(s).length) expect(mine.length, field).toBeGreaterThan(0);
    }
    // e o slide sem F6: nada nos dois
    expect(f6FieldsOfSlide(s0)).toEqual([]);
    expect(f6SlideFieldIssues(s0)).toEqual([]);
  });
});

describe('modelos do Novo projeto: só o HUD de exemplo do "Novela visual" tem campo da F6 (L11)', () => {
  // o que o HUD de exemplo PODE levar (`withExampleHud`): o HUD do capítulo, a Barra (`meter`) e as marcas inertes
  const HUD_EXAMPLE = new Set(['HUD do Capítulo', 'Contador/Barra', 'Componentes']);
  it('"Em branco" sem campo da F6; "Novela visual" só com o HUD de exemplo (quando ligado)', () => {
    const dir = join(EDITOR, 'templates');
    const templates = readdirSync(dir).filter((d) => statSync(join(dir, d)).isDirectory());
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const t of templates) {
      const withHud = t === 'novela-visual' && NOVELA_VISUAL_HUD;
      const project = JSON.parse(readFileSync(join(dir, t, 'project.json'), 'utf8')) as Project;
      const found = new Set<string>(f6FieldNames(f6FieldsOfProject(project)));
      for (const c of project.chapters)
        for (const s of c.sections) {
          const sec = JSON.parse(readFileSync(join(dir, t, s.file), 'utf8')) as SectionFile;
          for (const slide of sec.slides) for (const n of f6FieldNames(f6FieldsOfSlide(slide))) found.add(n);
          if (!withHud) expect(f6SectionFieldIssues(sec), `${t}/${s.file}`).toEqual([]);
        }
      if (!withHud) {
        expect([...found], t).toEqual([]);
        expect(f6ProjectFieldIssues(project), t).toEqual([]);
      } else {
        expect(project.chapters[0]?.hud, t).toBeTruthy();
        expect(
          [...found].filter((n) => !HUD_EXAMPLE.has(n)),
          t,
        ).toEqual([]);
      }
    }
  });
});
