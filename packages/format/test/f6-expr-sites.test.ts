/**
 * F6 — `forEachExprSite` × o ESQUEMA (L00 (e); FORMATO §5.9.10). A lista de "onde há expressão" do percurso
 * tem de ser EXATAMENTE a que o validador tipa como expressão, modelo ou nome de variável:
 *
 * - lado do ESQUEMA (sem lista escrita à mão): cada folha de texto do JSON é trocada, uma por vez, por um
 *   marcador inválido (`{((}` e depois `1-x`) e o validador diz o que ela é — "expressão inválida" (expressão),
 *   "texto com interpolação" (modelo) ou "nome de variável inválido" (nome), no MESMO caminho;
 * - lado do PERCURSO: `rewriteExprSites` troca cada lugar visitado por uma marca única e o caminho da marca é
 *   procurado no JSON.
 *
 * Os dois mapas (caminho → tipo) têm de ser iguais na fixture `logic`, nas fixtures `minimal`/`vn` e num
 * slide/projeto "de tudo" que usa TODO campo com expressão do formato.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyProject,
  emptySlide,
  ENGINE_ACCEPT,
  rewriteExprSites,
  validateProject,
  validateSectionFile,
  type ExprSiteKind,
  type Project,
  type SectionFile,
  type Slide,
  type ValidationResult,
} from '../src/index.ts';
import { loadLogic, loadMinimal, loadVn } from './fixture.ts';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
type Sites = Map<string, ExprSiteKind>;

/**
 * A varredura do esquema é O(folhas²) (uma validação inteira por folha trocada): ~0,6 s sozinha na fixture
 * `logic`, 6 s com a máquina carregada (estourou o limite padrão de 5 s no portão) — limite próprio, com folga.
 */
const SWEEP_TIMEOUT_MS = 60_000;

/** `["k"]` (caminho de registro do validador) → `.k`: um formato só de caminho. */
function norm(path: string): string {
  return path.replace(/\["((?:[^"\\]|\\.)*)"\]/g, (_, k: string) => `.${JSON.parse(`"${k}"`) as string}`);
}

/** Todas as folhas de texto (caminho, dono, chave). */
function leaves(v: Json, path = '$', out: [string, Json[] | Record<string, Json>, string | number][] = []) {
  if (Array.isArray(v))
    v.forEach((x, i) => (typeof x === 'string' ? out.push([`${path}[${i}]`, v, i]) : leaves(x, `${path}[${i}]`, out)));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v))
      typeof x === 'string' ? out.push([`${path}.${k}`, v, k]) : leaves(x, `${path}.${k}`, out);
  return out;
}

/** O que o ESQUEMA diz de cada folha (pela mensagem do validador no caminho dela). */
function schemaSites(doc: Json, validate: (j: unknown) => ValidationResult<unknown>): Sites {
  const out: Sites = new Map();
  const n = leaves(doc).length;
  for (let i = 0; i < n; i++) {
    for (const [marker, classify] of [
      [
        '{((}',
        (m: string): ExprSiteKind | null =>
          m.startsWith('expressão inválida') ? 'expr' : m.startsWith('texto com interpolação') ? 'template' : null,
      ],
      ['1-x', (m: string): ExprSiteKind | null => (m.startsWith('nome de variável inválido') ? 'varName' : null)],
    ] as const) {
      const copy = structuredClone(doc);
      const [path, holder, key] = leaves(copy)[i]!;
      (holder as Record<string | number, Json>)[key] = marker;
      const r = validate(copy);
      if (r.ok) continue;
      const hit = r.errors.find((e) => norm(e.path) === path && classify(e.message) !== null);
      if (hit) {
        out.set(path, classify(hit.message)!);
        break;
      }
    }
  }
  return out;
}

/** O que o PERCURSO visita (marca única por lugar, achada no JSON). */
function walkSites(doc: Json, slidesAt: ((d: Json) => [string, Slide][]) | null): Sites {
  const copy = structuredClone(doc);
  const kinds: ExprSiteKind[] = [];
  const mark = (_: string, kind: ExprSiteKind): string => `\u0000site:${kinds.push(kind) - 1}`;
  if (slidesAt) for (const [, s] of slidesAt(copy)) rewriteExprSites(s, mark);
  else rewriteExprSites(copy as unknown as Project, mark);
  const out: Sites = new Map();
  for (const [path, holder, key] of leaves(copy)) {
    const v = (holder as Record<string | number, Json>)[key] as string;
    if (v.startsWith('\u0000site:')) out.set(path, kinds[Number(v.slice(6))]!);
  }
  expect(out.size, 'cada lugar visitado é uma folha distinta').toBe(kinds.length);
  return out;
}

const sectionSlides = (d: Json): [string, Slide][] =>
  ((d as unknown as SectionFile).slides ?? []).map((s, i) => [`$.slides[${i}]`, s]);

function compareProject(project: unknown): Sites {
  const schema = schemaSites(project as Json, (j) => validateProject(j, ENGINE_ACCEPT));
  const walk = walkSites(project as Json, null);
  expect(Object.fromEntries(walk)).toEqual(Object.fromEntries(schema));
  return schema;
}
function compareSection(section: unknown): Sites {
  const schema = schemaSites(section as Json, (j) => validateSectionFile(j, ENGINE_ACCEPT));
  const walk = walkSites(section as Json, sectionSlides);
  expect(Object.fromEntries(walk)).toEqual(Object.fromEntries(schema));
  return schema;
}

// ---------------------------------------------------------------------------
// "De tudo": todo campo com expressão/modelo/nome do formato num slide e num projeto
// ---------------------------------------------------------------------------

const shape = (id: string, extra: object = {}): object => ({
  id,
  name: id,
  kind: 'shape',
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  geometry: { preset: 'rect' },
  fill: { type: 'none' },
  ...extra,
});
const W = { when: 'Placar > 0' };
const everyAction = (k: string): object[] => [
  { do: 'setVar', name: 'Placar', op: 'add', value: '1', ...W },
  {
    do: 'if',
    cond: 'Vida > 0',
    then: [{ do: 'giveItem', list: 'Itens', item: '"a"', onFull: [{ do: 'message', text: 'cheia {len(Itens)}' }] }],
    else: [{ do: 'removeItem', list: 'Itens', item: '"b"' }],
  },
  { do: 'setText', target: `c.s1/${k}`, text: 'valor {Placar}' },
  { do: 'setImage', target: `c.s1/${k}`, assetExpr: 'str(Placar)' },
  { do: 'setPos', target: `c.s1/${k}`, x: 'Placar * 2', y: 'Vida' },
  { do: 'setFlag', name: 'f', value: 'Placar > 1' },
  { do: 'prompt', variable: 'Nome', title: 'Seu nome, {Nome}?', then: [{ do: 'next', ...W }] },
  { do: 'save', slot: 'quick', label: 'Local {Placar}' },
  {
    do: 'startModule',
    module: 'm',
    onWin: [{ do: 'setVar', name: 'Vida', op: 'set', value: '3' }],
    outcomes: { fugiu: [{ do: 'message', text: 'fugiu {Vida}' }] },
  },
];
function everythingSlide(): Slide {
  return {
    ...emptySlide('c.s1'),
    showWhen: 'Placar >= 1',
    hud: 'show',
    advance: { onClick: true, when: 'Vida > 0', tapActions: everyAction('1') as never },
    onEnter: everyAction('1') as never,
    onExit: [{ do: 'next', when: 'true' }],
    input: { up: [{ do: 'setVar', name: 'Placar', op: 'add', value: '-1' }] },
    module: {
      module: 'm',
      onLose: [{ do: 'message', text: 'perdeu {Placar}' }],
      outcomes: { x: [{ do: 'next', ...W }] },
    },
    challenge: {
      title: 'Desafio',
      onWin: [{ do: 'setVar', name: 'Placar', op: 'add', value: '5' }],
      onLose: [],
      onSkip: [{ do: 'next', when: 'Vida < 2' }],
    },
    timers: [{ id: 't1', afterMs: 100, repeat: true, when: 'slideTime() > 50', actions: everyAction('2') as never }],
    watches: [
      {
        id: 'w1',
        vars: ['Placar', 'Vida'],
        when: 'Placar > 2',
        actions: [{ do: 'setVar', name: 'Vida', op: 'add', value: '-1' }],
      },
      { id: 'w2', when: 'has(Itens, "a")', actions: [] },
    ],
    objects: [
      shape('c.s1/1', {
        visibleWhen: 'Placar > 0',
        enabledWhen: 'Vida > 0',
        on: { click: everyAction('1'), hover: [{ do: 'next', ...W }] },
        text: {
          insets: { l: 0, t: 0, r: 0, b: 0 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [
            {
              runs: [
                {
                  text: 'link {não é modelo}',
                  font: 'X',
                  size: 12,
                  color: '#000000',
                  link: {
                    click: [{ do: 'setVar', name: 'Placar', op: 'set', value: '0' }],
                    hover: [{ do: 'next', ...W }],
                  },
                },
              ],
            },
          ],
        },
      }),
      {
        id: 'c.s1/2',
        name: 'g',
        kind: 'group',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        children: [
          {
            id: 'c.s1/3',
            name: 'i',
            kind: 'image',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            image: { asset: 'aaaaaaaaaaaaaaaa' },
            imageExpr: 'str(Vida)',
            visibleWhen: 'true',
          },
          {
            id: 'c.s1/4',
            name: 'r',
            kind: 'control',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            control: { type: 'label', text: '{Placar} pts' },
          },
          {
            id: 'c.s1/5',
            name: 'b',
            kind: 'control',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            control: {
              type: 'meter',
              value: 'Vida',
              max: '3',
              min: '0',
              label: '{Vida}/3',
              fill: { type: 'solid', color: '#FF0000' },
            },
          },
          {
            id: 'c.s1/6',
            name: 'c',
            kind: 'control',
            x: 0,
            y: 0,
            w: 1,
            h: 1,
            control: {
              type: 'textInput',
              variable: 'Nome',
              onSubmit: [{ do: 'setVar', name: 'Placar', op: 'add', value: 'len(Nome)' }],
            },
          },
        ],
      },
    ] as never,
  };
}
function everythingProject(): Project {
  const p = emptyProject('tudo', 'Tudo', 'c', 'c.s1');
  p.chapters[0]!.unlockWhen = 'completed("c") or flag("x") == true';
  p.chapters[0]!.watches = [
    { id: 'r1', when: 'Vida <= 0', actions: everyAction('1') as never },
    { id: 'r2', vars: ['Placar'], actions: [] },
  ];
  p.chapters[0]!.sections.push({
    id: 'main',
    title: 'M',
    file: 'chapters/c/main.json',
    slides: ['c.s1', 'c.s2'],
    conditional: { 'c.s1': 'Placar >= 1', 'c.s2': 'visited("c.s1")' },
  });
  p.variables.push(
    { name: 'Placar', type: 'number', initial: 0, scope: 'series', aliases: ['Pontos', 'Score'] },
    { name: 'Vida', type: 'number', initial: 3, scope: 'series' },
    { name: 'Itens', type: 'list', initial: [], scope: 'series' },
    { name: 'Nome', type: 'string', initial: '', scope: 'series' },
  );
  p.layouts = [
    {
      id: 'l1',
      name: 'L',
      objects: [
        shape('layout:l1/1', {
          visibleWhen: 'Placar > 0',
          on: { click: [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }] },
        }),
        {
          id: 'layout:l1/2',
          name: 'r',
          kind: 'control',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          control: { type: 'label', text: '{Vida}' },
        },
      ] as never,
    },
  ];
  p.saveFixups = [
    {
      before: 1,
      ops: [
        { op: 'renameValue', variable: 'Itens', from: 'a', to: 'b' },
        { op: 'setVar', variable: 'Vida', value: 3 },
      ],
    },
  ];
  p.contentVersion = 1;
  return p;
}

describe('F6 — `forEachExprSite` cobre TODO campo que o esquema tipa como expressão/modelo/nome', () => {
  it(
    'fixture `logic`: projeto e as 2 seções (inclusive Watch.vars, barra, showWhen, regras do capítulo)',
    () => {
      const { project, sections } = loadLogic();
      const p = compareProject(project);
      expect(
        [...p.entries()]
          .filter(([k]) => k.includes('.watches') || k.includes('.conditional'))
          .map(([k, v]) => `${k}=${v}`),
      ).toEqual(['$.chapters[0].sections[0].conditional.jogo.s5=expr', '$.chapters[0].watches[0].when=expr']);
      const main = compareSection(sections[0]);
      const hud = compareSection(sections[1]);
      const kinds = [...main.values(), ...hud.values()];
      expect(kinds.filter((k) => k === 'expr').length).toBeGreaterThanOrEqual(15);
      expect(kinds).toContain('template');
      expect(kinds).toContain('varName');
      expect([...main.keys()]).toContain('$.slides[2].watches[1].vars[0]');
      expect([...hud.keys()]).toEqual(
        expect.arrayContaining([
          '$.slides[0].objects[1].control.value',
          '$.slides[0].objects[1].control.max',
          '$.slides[0].objects[1].control.min',
          '$.slides[0].objects[1].control.label',
        ]),
      );
    },
    SWEEP_TIMEOUT_MS,
  );

  it(
    'fixtures `minimal` e `vn` (o que já existia antes da F6)',
    () => {
      for (const { project, section } of [loadMinimal(), loadVn()]) {
        compareProject(project);
        compareSection(section);
      }
    },
    SWEEP_TIMEOUT_MS,
  );

  it(
    '"de tudo": todas as ações com expressão, controles, links de trecho, módulo/desafio, regras e temporizadores',
    () => {
      const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: [everythingSlide()] };
      expect(validateSectionFile(file, ENGINE_ACCEPT).ok).toBe(true);
      const s = compareSection(file);
      expect(s.size).toBeGreaterThanOrEqual(80);
      const p = everythingProject();
      const pv = validateProject(p, ENGINE_ACCEPT);
      expect(pv.ok ? [] : pv.errors).toEqual([]);
      const ps = compareProject(p);
      expect([...ps.entries()].map(([k, v]) => `${k}=${v}`)).toEqual(
        expect.arrayContaining([
          '$.variables[0].name=varName',
          '$.variables[0].aliases[1]=varName',
          '$.chapters[0].unlockWhen=expr',
          '$.chapters[0].watches[1].vars[0]=varName',
          '$.layouts[0].objects[0].visibleWhen=expr',
          '$.layouts[0].objects[1].control.text=template',
          '$.saveFixups[0].ops[1].variable=varName',
          '$.chapters[0].sections[0].conditional.c.s2=expr',
        ]),
      );
    },
    SWEEP_TIMEOUT_MS,
  );
});
