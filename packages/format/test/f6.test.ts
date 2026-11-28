/**
 * F6 — formato da lógica sem código (L00; FORMATO §5.9): a fixture SINTÉTICA `logic`, a GUARDA da F6 (um
 * caso por campo com efeito, por `slideTime()` e por `hud: 'show'`), o contexto de expressão `trigger`, a
 * validação estrutural e a integridade dos campos novos, `syncSectionCopies`, `resolveSequential` com
 * `skip`, os percursos de projeto e `collectDynamicAssetIds`.
 */
import { describe, expect, it } from 'vitest';
import {
  assertValidProject,
  assertValidSectionFile,
  assertValidSlide,
  buildProjectIndex,
  checkExpr,
  checkProjectIntegrity,
  collectAssetIds,
  collectDynamicAssetIds,
  collectWorldTargets,
  conditionalSkip,
  emptyProject,
  emptySlide,
  ENGINE_ACCEPT,
  F6_FIELD_LABELS,
  F6_FUNCTIONS,
  f6GuardMessage,
  forEachAction,
  forEachChapterAction,
  forEachExprSite,
  forEachObject,
  forEachProjectReference,
  FormatError,
  remapProjectIds,
  resolveSequential,
  rewriteExprSites,
  serializeDocument,
  syncSectionCopies,
  tableRows,
  TRIGGER_FORBIDDEN_MESSAGE,
  validateProject,
  validateSectionFile,
  validateSlide,
  type Action,
  type ControlObject,
  type ExprSite,
  type ImageObject,
  type IdReference,
  type Issue,
  type Project,
  type Section,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type ValidationResult,
} from '../src/index.ts';
import { loadLogic } from './fixture.ts';

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

/**
 * A guarda LIGADA (quem não joga a lógica). Desde o fechamento da F6 (L11, 21/10/2026) o PADRÃO é `accept`, como o
 * da F5: os casos de recusa passam `{ f6: 'refuse' }` explícito e conferem que SEM opção = `ENGINE_ACCEPT`.
 */
const F6_REFUSE = { f6: 'refuse' } as const;

const IMG = 'b0bddbff73a4d537';
const messages = (r: ValidationResult<unknown>): string[] => (r.ok ? [] : r.errors.map((e) => e.message));
const errorsOf = (issues: readonly Issue[]): Issue[] => issues.filter((i) => i.severity === 'error');

function shape(id: string, extra: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x: 0,
    y: 0,
    w: 100,
    h: 66,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    ...extra,
  };
}
function image(id: string, extra: Partial<ImageObject> = {}): ImageObject {
  return { id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 100, image: { asset: IMG }, ...extra };
}
function meter(id: string, value = 'Placar', extra: object = {}): ControlObject {
  return {
    id,
    name: id,
    kind: 'control',
    x: 0,
    y: 0,
    w: 200,
    h: 20,
    control: { type: 'meter', value, max: '10', fill: { type: 'solid', color: '#FF0000' }, ...extra },
  };
}
function label(id: string, text: string): ControlObject {
  return { id, name: id, kind: 'control', x: 0, y: 0, w: 200, h: 20, control: { type: 'label', text } };
}
const slideWith = (extra: Partial<Slide>, id = 'c.s1'): Slide => ({ ...emptySlide(id), ...extra });

/** Mundo pequeno válido: 1 capítulo, 1 seção com N slides, variáveis Placar/Vida/Itens, 1 tabela. */
function world(slides: Slide[], tune: (p: Project) => void = () => {}): { project: Project; sections: SectionFile[] } {
  const p = emptyProject('mundo', 'Mundo', 'c', slides[0]!.id);
  const sec: Section = {
    id: 'main',
    title: 'Principal',
    file: 'chapters/c/main.json',
    slides: slides.map((s) => s.id),
  };
  syncSectionCopies(sec, new Map(slides.map((s) => [s.id, s])));
  p.chapters[0]!.sections.push(sec);
  p.variables.push(
    { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
    { name: 'Vida', type: 'number', initial: 3, scope: 'series' },
    { name: 'Itens', type: 'list', initial: [], scope: 'series' },
  );
  p.tables.push({ id: 'itens', file: 'data/itens.json' });
  p.assets[IMG] = {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${IMG}.png`,
    bytes: 1,
    w: 4,
    h: 4,
    originalName: 'q.png',
    origin: [{ file: 'sintetico' }],
  };
  tune(p);
  return { project: p, sections: [{ format: 'novelo/1', chapter: 'c', section: 'main', slides }] };
}

// ---------------------------------------------------------------------------
// (a) fixture `logic`
// ---------------------------------------------------------------------------

describe('F6 — fixture sintética `logic`', () => {
  it('valida com ENGINE_ACCEPT, sem avisos, e a integridade (com os dados da tabela) não acusa nada', () => {
    const { project, sections, tables } = loadLogic();
    const pv = validateProject(project, ENGINE_ACCEPT);
    expect(messages(pv)).toEqual([]);
    expect(pv.warnings).toEqual([]);
    for (const s of sections) {
      const r = validateSectionFile(s, ENGINE_ACCEPT);
      expect(messages(r)).toEqual([]);
      expect(r.warnings).toEqual([]);
    }
    const issues = checkProjectIntegrity(project as Project, sections as SectionFile[], {
      tables: tables as unknown as Record<string, never>,
    });
    expect(issues).toEqual([]);
  });

  it('é RECUSADA com { f6: "refuse" } com a mensagem da F6 citando os campos (projeto e seções)', () => {
    const { project, sections } = loadLogic();
    const pr = messages(validateProject(project, F6_REFUSE));
    expect(pr).toContain(f6GuardMessage(['Regras do Capítulo (watches)', 'HUD do Capítulo (hud)']));
    expect(pr).toContain(f6GuardMessage(['Mostrar na sequência só quando… (conditional)']));
    expect(pr.every((m) => m.startsWith('este projeto usa a lógica da F6 ('))).toBe(true);
    const main = messages(validateSectionFile(sections[0], F6_REFUSE));
    for (const field of [
      'Só deixar avançar quando… (advance.when)',
      'Regras do Slide (watches)',
      'Temporizadores (timers)',
      'Contador/Barra (meter)',
      'Tempo no slide (slideTime())',
      'Mostrar na sequência só quando… (showWhen)',
      'HUD do Capítulo neste slide (hud)',
      'Trocar imagem conforme… (imageExpr)',
    ])
      expect(
        main.some((m) => m.includes(field)),
        field,
      ).toBe(true);
    expect(messages(validateSectionFile(sections[1], F6_REFUSE))).toEqual([f6GuardMessage(['Contador/Barra (meter)'])]);
    expect(() => assertValidProject(project, F6_REFUSE)).toThrow(FormatError);
    expect(() => assertValidSectionFile(sections[0], F6_REFUSE)).toThrow(/atualize o VNbobo/);
    expect(assertValidProject(project, ENGINE_ACCEPT).id).toBe('logica');
  });

  it('PADRÃO = accept desde o fechamento da F6 (L11): sem opção é o mesmo que ENGINE_ACCEPT', () => {
    const { project, sections } = loadLogic();
    expect(validateProject(project)).toEqual(validateProject(project, ENGINE_ACCEPT));
    for (const s of sections) expect(validateSectionFile(s)).toEqual(validateSectionFile(s, ENGINE_ACCEPT));
    expect(assertValidProject(project).id).toBe('logica');
    expect(() => assertValidSectionFile(sections[0])).not.toThrow();
  });

  it('`ENGINE_ACCEPT` é a constante única (congelada); `{ f5: "accept" }` sozinho aceita a F6 (padrão)', () => {
    expect(ENGINE_ACCEPT).toEqual({ f5: 'accept', f6: 'accept' });
    expect(Object.isFrozen(ENGINE_ACCEPT)).toBe(true);
    const { project, sections } = loadLogic();
    expect(validateProject(project, { f5: 'accept' }).ok).toBe(true);
    expect(validateSectionFile(sections[0], { f5: 'accept' }).ok).toBe(true);
    expect(validateSectionFile(sections[0], { f6: 'refuse' }).ok).toBe(false);
    expect(validateSectionFile(sections[0], { f6: 'accept' }).ok).toBe(true);
  });

  it('validar não acrescenta nem tira campo: a serialização do valor = a do JSON lido', () => {
    const { project, sections } = loadLogic();
    const pv = validateProject(project, ENGINE_ACCEPT);
    expect(pv.ok && serializeDocument(pv.value)).toBe(serializeDocument(project));
    for (const s of sections) {
      const r = validateSectionFile(s, ENGINE_ACCEPT);
      expect(r.ok && serializeDocument(r.value)).toBe(serializeDocument(s));
    }
  });
});

// ---------------------------------------------------------------------------
// (a) guarda — um caso por campo com efeito
// ---------------------------------------------------------------------------

const go: Action = { do: 'goto', slide: 'c.s1' };
const SLIDE_CASES: readonly { field: string; slide: Slide }[] = [
  { field: F6_FIELD_LABELS.timers, slide: slideWith({ timers: [{ id: 't1', afterMs: 1000, actions: [go] }] }) },
  { field: F6_FIELD_LABELS.watches, slide: slideWith({ watches: [{ id: 'w1', when: 'Placar >= 3', actions: [go] }] }) },
  { field: F6_FIELD_LABELS.showWhen, slide: slideWith({ showWhen: 'Placar >= 3' }) },
  { field: F6_FIELD_LABELS.hud, slide: slideWith({ hud: 'hide' }) },
  { field: F6_FIELD_LABELS.hud, slide: slideWith({ hud: 'show' }) },
  { field: F6_FIELD_LABELS['advance.when'], slide: slideWith({ advance: { onClick: true, when: 'Placar > 0' } }) },
  {
    field: F6_FIELD_LABELS.imageExpr,
    slide: slideWith({ objects: [image('c.s1/1', { imageExpr: '"0123456789abcdef"' })] }),
  },
  { field: F6_FIELD_LABELS['control.type: meter'], slide: slideWith({ objects: [meter('c.s1/1')] }) },
  // dentro de grupo também
  {
    field: F6_FIELD_LABELS.imageExpr,
    slide: slideWith({
      objects: [
        {
          id: 'c.s1/9',
          name: 'g',
          kind: 'group',
          x: 0,
          y: 0,
          w: 100,
          h: 100,
          children: [image('c.s1/1', { imageExpr: 'str(Placar)' })],
        },
      ],
    }),
  },
  {
    field: F6_FIELD_LABELS['slideTime()'],
    slide: slideWith({ objects: [label('c.s1/1', '{max(0, 3000 - slideTime())}')] }),
  },
  {
    field: F6_FIELD_LABELS['slideTime()'],
    slide: slideWith({ objects: [shape('c.s1/1', { visibleWhen: 'slideTime() > 100' })] }),
  },
  {
    field: F6_FIELD_LABELS['slideTime()'],
    slide: slideWith({ onEnter: [{ do: 'setVar', name: 'Placar', op: 'set', value: 'slideTime()' }] }),
  },
];

describe('F6 — guarda (FORMATO §5.9.9): recusa com { f6: "refuse" }; padrão e ENGINE_ACCEPT aceitam', () => {
  it.each(SLIDE_CASES.map((c, i) => [`${i}: ${c.field}`, c] as const))('slide com %s', (_, c) => {
    const msg = f6GuardMessage([c.field]);
    const refused = validateSlide(c.slide, F6_REFUSE);
    expect(refused.ok).toBe(false);
    expect(messages(refused).some((m) => m.startsWith('este projeto usa a lógica da F6') && m.includes(c.field))).toBe(
      true,
    );
    // o PRIMEIRO campo citado é o do caso (a mensagem lista todos)
    expect(messages(refused)).toContain(msg);
    expect(validateSlide(c.slide, ENGINE_ACCEPT).ok).toBe(true);
    expect(() => assertValidSlide(c.slide, F6_REFUSE)).toThrow(/lógica da F6/);
    expect(validateSlide(c.slide).ok).toBe(true);
    expect(assertValidSlide(c.slide, ENGINE_ACCEPT).id).toBe('c.s1');
    // a seção também
    const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: [c.slide] };
    expect(validateSectionFile(file, F6_REFUSE).ok).toBe(false);
    expect(validateSectionFile(file).ok).toBe(true);
    expect(validateSectionFile(file, ENGINE_ACCEPT).ok).toBe(true);
  });

  const PROJECT_CASES: readonly { field: string; tune: (p: Project) => void }[] = [
    {
      field: F6_FIELD_LABELS['chapters[].watches'],
      tune: (p) => (p.chapters[0]!.watches = [{ id: 'cw', when: 'Vida <= 0', actions: [] }]),
    },
    { field: F6_FIELD_LABELS['chapters[].hud'], tune: (p) => (p.chapters[0]!.hud = { slide: 'c.s1' }) },
    {
      field: F6_FIELD_LABELS['chapters[].sections[].conditional'],
      tune: (p) => (p.chapters[0]!.sections[0]!.conditional = { 'c.s1': 'Placar > 0' }),
    },
    {
      field: F6_FIELD_LABELS['control.type: meter'],
      tune: (p) => (p.layouts = [{ id: 'l1', name: 'L', objects: [meter('layout:l1/1')] }]),
    },
    {
      field: F6_FIELD_LABELS.imageExpr,
      tune: (p) =>
        (p.layouts = [{ id: 'l1', name: 'L', objects: [image('layout:l1/1', { imageExpr: 'str(Placar)' })] }]),
    },
    {
      field: F6_FIELD_LABELS['slideTime()'],
      tune: (p) =>
        (p.chapters[0]!.watches = [
          {
            id: 'cw',
            vars: ['Vida'],
            actions: [{ do: 'setVar', name: 'Placar', op: 'set', value: 'slideTime()' }],
          },
        ]),
    },
  ];
  it.each(PROJECT_CASES.map((c) => [c.field, c] as const))('projeto com %s', (_, c) => {
    const { project } = world([emptySlide('c.s1')], c.tune);
    const refused = validateProject(project, F6_REFUSE);
    expect(refused.ok).toBe(false);
    expect(messages(refused).some((m) => m.includes(c.field) && m.includes('atualize o VNbobo'))).toBe(true);
    expect(messages(validateProject(project, ENGINE_ACCEPT))).toEqual([]);
    expect(() => assertValidProject(project, F6_REFUSE)).toThrow(/lógica da F6/);
    expect(messages(validateProject(project))).toEqual([]);
  });

  it('a mensagem cita o nome da INTERFACE em pt-BR com a chave do JSON entre parênteses (nunca só a chave)', () => {
    for (const [key, lbl] of Object.entries(F6_FIELD_LABELS)) {
      const k = key.replace(/^chapters\[\]\.(sections\[\]\.)?/, '').replace(/^control\.type: /, '');
      expect(lbl.endsWith(` (${k})`), key).toBe(true);
      expect(lbl.length, key).toBeGreaterThan(k.length + 6);
    }
    const { project, sections } = loadLogic();
    const all = [
      ...messages(validateProject(project, F6_REFUSE)),
      ...sections.flatMap((s) => messages(validateSectionFile(s, F6_REFUSE))),
    ];
    expect(all.length).toBeGreaterThan(0);
    const labels = new Set(Object.values(F6_FIELD_LABELS));
    for (const m of all) {
      const inner = /^este projeto usa a lógica da F6 \((.*)\) — atualize o VNbobo$/.exec(m)?.[1];
      expect(inner, m).toBeDefined();
      for (const part of inner!.split(', ')) expect(labels.has(part), part).toBe(true);
    }
  });

  it('inertes SEM guarda: `component`, `TableDef.columns`, `VariableDef.itemTable`, `SaveAction.label`', () => {
    const s = slideWith({
      objects: [
        shape('c.s1/1', {
          component: { type: 'counter', version: 1, params: { style: 'pill', n: 3, list: [1, 'a', null] } },
          on: { click: [{ do: 'save', slot: 'quick', label: 'Lugar {Placar}' }] },
        }),
      ],
    });
    expect(messages(validateSlide(s))).toEqual([]);
    const { project } = world([s], (p) => {
      p.tables[0]!.columns = [{ name: 'imagem', type: 'asset' }];
      p.variables[2]!.itemTable = 'itens';
    });
    expect(messages(validateProject(project))).toEqual([]);
  });

  it('marca das PARTES do componente (FORMATO §5.9.6): `type`/`version` repetidos da raiz + `part`; só `part` = erro', () => {
    const group = (child: object): Slide =>
      slideWith({
        objects: [
          {
            id: 'c.s1/9',
            name: 'Placar',
            kind: 'group',
            x: 0,
            y: 0,
            w: 100,
            h: 100,
            component: { type: 'counter', version: 1, params: { n: 3 } },
            children: [shape('c.s1/1', child)],
          },
        ],
      });
    expect(messages(validateSlide(group({ component: { type: 'counter', version: 1, part: 'value' } })))).toEqual([]);
    const onlyPart = messages(validateSlide(group({ component: { part: 'value' } })));
    expect(onlyPart.some((m) => m.includes('obrigatório'))).toBe(true);
    // a fixture `logic` segue a norma: toda parte repete `type`/`version`
    const { sections } = loadLogic();
    const parts: unknown[] = [];
    for (const s of (sections as SectionFile[]).flatMap((f) => f.slides))
      forEachObject(s.objects, (o) => {
        if (o.component?.part !== undefined) parts.push(o.component);
      });
    expect(parts.length).toBeGreaterThan(0);
    for (const c of parts) expect(c).toMatchObject({ type: expect.any(String), version: expect.any(Number) });
  });

  it('projetos SEM campo da F6 (fixtures `minimal`/`vn` e um mundo comum): padrão = ENGINE_ACCEPT', () => {
    const { project, sections } = world([emptySlide('c.s1'), emptySlide('c.s2')]);
    expect(validateProject(project)).toEqual(validateProject(project, ENGINE_ACCEPT));
    expect(validateSectionFile(sections[0])).toEqual(validateSectionFile(sections[0], ENGINE_ACCEPT));
    expect(F6_FUNCTIONS).toEqual(['slideTime']);
  });
});

// ---------------------------------------------------------------------------
// (d) contexto `trigger`
// ---------------------------------------------------------------------------

describe('F6 — `checkExpr`: `slideTime()` e o contexto `trigger` (FORMATO §5.9.8)', () => {
  it('`slideTime()` vale no `game`; no `trigger` é recusada com "use um temporizador"; `rand()` idem', () => {
    expect(checkExpr('max(0, 5000 - slideTime())', 'game')).toBeNull();
    expect(checkExpr('slideTime() > 3000', 'trigger')).toContain(TRIGGER_FORBIDDEN_MESSAGE);
    expect(checkExpr('rand(1, 6) > 3', 'game')).toBeNull();
    expect(checkExpr('rand(1, 6) > 3', 'trigger')).toContain('use um temporizador');
    expect(checkExpr('Placar >= 3 and visited("c.s2") and has(Itens, "chave")', 'trigger')).toBeNull();
    expect(checkExpr('slideTime(1)', 'game')).toMatch(/slideTime: esperado 0 argumento/);
    expect(checkExpr('slideTime()', 'profile')).toMatch(/função desconhecida/);
    expect(checkExpr('slideTime()', 'anim')).toMatch(/função desconhecida/);
    // aninhada também
    expect(checkExpr('Placar > 0 and (slideTime() > 1)', 'trigger')).toContain(TRIGGER_FORBIDDEN_MESSAGE);
  });

  const T = 'slideTime() > 1000';
  const ACCEPTED: readonly [string, Slide][] = [
    [
      'barra (value/max/min)',
      slideWith({
        objects: [meter('c.s1/1', 'max(0, 3000 - slideTime())', { min: 'slideTime() * 0', label: '{slideTime()}' })],
      }),
    ],
    ['rótulo {…}', slideWith({ objects: [label('c.s1/1', 'faltam {3000 - slideTime()} ms')] })],
    ['visibleWhen', slideWith({ objects: [shape('c.s1/1', { visibleWhen: T })] })],
    ['enabledWhen', slideWith({ objects: [shape('c.s1/1', { enabledWhen: T })] })],
    ['imageExpr', slideWith({ objects: [image('c.s1/1', { imageExpr: `${T} ? "${IMG}" : ""` })] })],
    ['SlideTimer.when', slideWith({ timers: [{ id: 't', afterMs: 100, repeat: true, when: T, actions: [] }] })],
    ['ação (when)', slideWith({ onEnter: [{ do: 'next', when: T }] })],
  ];
  it.each(ACCEPTED)('aceita em %s', (_, s) => {
    expect(messages(validateSlide(s, ENGINE_ACCEPT))).toEqual([]);
  });

  const REFUSED: readonly [string, Slide][] = [
    ['Watch.when', slideWith({ watches: [{ id: 'w', when: T, actions: [] }] })],
    ['Slide.showWhen', slideWith({ showWhen: T })],
    ['Advance.when', slideWith({ advance: { onClick: true, when: T } })],
    ['Watch.when com rand()', slideWith({ watches: [{ id: 'w', when: 'rand(1, 2) == 1', actions: [] }] })],
  ];
  it.each(REFUSED)('recusa em %s com "use um temporizador"', (_, s) => {
    const ms = messages(validateSlide(s, ENGINE_ACCEPT));
    expect(ms.length).toBeGreaterThan(0);
    expect(ms.every((m) => m.includes(TRIGGER_FORBIDDEN_MESSAGE))).toBe(true);
  });

  it('recusa em `Section.conditional` e nas Regras do Capítulo (projeto)', () => {
    const a = world([emptySlide('c.s1')], (p) => (p.chapters[0]!.sections[0]!.conditional = { 'c.s1': T }));
    expect(messages(validateProject(a.project, ENGINE_ACCEPT)).join()).toContain(TRIGGER_FORBIDDEN_MESSAGE);
    const b = world([emptySlide('c.s1')], (p) => (p.chapters[0]!.watches = [{ id: 'w', when: T, actions: [] }]));
    expect(messages(validateProject(b.project, ENGINE_ACCEPT)).join()).toContain(TRIGGER_FORBIDDEN_MESSAGE);
  });
});

// ---------------------------------------------------------------------------
// Validação estrutural dos campos novos
// ---------------------------------------------------------------------------

describe('F6 — validação estrutural', () => {
  const bad: readonly [string, Slide, RegExp][] = [
    ['temporizador com afterMs 0', slideWith({ timers: [{ id: 't', afterMs: 0, actions: [] }] }), /afterMs > 0/],
    ['regra sem vars nem when', slideWith({ watches: [{ id: 'w', actions: [] }] }), /nada a disparar/],
    ['regra com vars vazia', slideWith({ watches: [{ id: 'w', vars: [], actions: [] }] }), /menos de 1/],
    [
      'ID repetido entre temporizador e regra',
      slideWith({
        timers: [{ id: 'x', afterMs: 10, actions: [] }],
        watches: [{ id: 'x', vars: ['Placar'], actions: [] }],
      }),
      /ID repetido/,
    ],
    [
      'ID de regra inválido',
      slideWith({ watches: [{ id: 'com espaço', vars: ['Placar'], actions: [] }] }),
      /ID de regra/,
    ],
    ['hud inválido', slideWith({ hud: 'never' as 'hide' }), /esperado "hide" \| "show"/],
    ['barra com segments 0', slideWith({ objects: [meter('c.s1/1', 'Placar', { segments: 0 })] }), /mínimo 1/],
    ['barra sem fill', slideWith({ objects: [meter('c.s1/1', 'Placar', { fill: undefined })] }), /obrigatório/],
    [
      'componente versão 0',
      slideWith({ objects: [shape('c.s1/1', { component: { type: 'keypad', version: 0 } })] }),
      /mínimo 1/,
    ],
    [
      'componente com params aninhados (só primitivos ou listas deles)',
      slideWith({
        objects: [shape('c.s1/1', { component: { type: 'keypad', version: 1, params: { a: { b: 1 } } as never } })],
      }),
      /parâmetro de componente/,
    ],
  ];
  it.each(bad)('%s → erro', (_, s, re) => {
    const r = validateSlide(s, ENGINE_ACCEPT);
    expect(r.ok).toBe(false);
    expect(messages(r).join(' | ')).toMatch(re);
  });

  it('projeto: regras do capítulo repetidas, itemTable fora de lista, coluna repetida → erro', () => {
    const a = world([emptySlide('c.s1')], (p) => {
      p.chapters[0]!.watches = [
        { id: 'r', vars: ['Vida'], actions: [] },
        { id: 'r', when: 'Vida <= 0', actions: [] },
      ];
    });
    expect(messages(validateProject(a.project, ENGINE_ACCEPT)).join()).toMatch(
      /ID repetido entre as regras do capítulo: r/,
    );
    const b = world([emptySlide('c.s1')], (p) => (p.variables[0]!.itemTable = 'itens'));
    expect(messages(validateProject(b.project, ENGINE_ACCEPT)).join()).toMatch(
      /itemTable só vale em variável do tipo list/,
    );
    const c = world([emptySlide('c.s1')], (p) => {
      p.tables[0]!.columns = [
        { name: 'a', type: 'string' },
        { name: 'a', type: 'number' },
      ];
    });
    expect(messages(validateProject(c.project, ENGINE_ACCEPT)).join()).toMatch(/coluna repetida: a/);
  });
});

// ---------------------------------------------------------------------------
// Integridade
// ---------------------------------------------------------------------------

describe('F6 — integridade (FORMATO §5.9)', () => {
  it('`Section.conditional` tem de ser EXATAMENTE os `showWhen` da seção', () => {
    const s2 = slideWith({ showWhen: 'Placar > 1' }, 'c.s2');
    const ok = world([emptySlide('c.s1'), s2]);
    expect(ok.project.chapters[0]!.sections[0]!.conditional).toEqual({ 'c.s2': 'Placar > 1' });
    expect(errorsOf(checkProjectIntegrity(ok.project, ok.sections))).toEqual([]);
    for (const tamper of [
      (sec: Section) => delete sec.conditional,
      (sec: Section) => (sec.conditional = { 'c.s2': 'Placar > 2' }),
      (sec: Section) => (sec.conditional = { 'c.s2': 'Placar > 1', 'c.s1': 'true' }),
    ]) {
      const w = world([emptySlide('c.s1'), s2]);
      tamper(w.project.chapters[0]!.sections[0]!);
      expect(errorsOf(checkProjectIntegrity(w.project, w.sections)).map((i) => i.message)).toEqual([
        'cópia de "mostrar na sequência só quando" difere dos slides de chapters/c/main.json',
      ]);
    }
  });

  it('HUD do capítulo: existe, não é a pausa (erro); oculto e `kind: system` (avisos)', () => {
    const hud = slideWith({ hidden: true, kind: 'system' }, 'c.s9');
    const good = world([emptySlide('c.s1'), hud], (p) => (p.chapters[0]!.hud = { slide: 'c.s9' }));
    expect(checkProjectIntegrity(good.project, good.sections)).toEqual([]);
    const missing = world([emptySlide('c.s1')], (p) => (p.chapters[0]!.hud = { slide: 'c.s9' }));
    expect(errorsOf(checkProjectIntegrity(missing.project, missing.sections))[0]?.message).toBe(
      'slide do HUD inexistente: c.s9',
    );
    const pause = world([emptySlide('c.s1'), hud], (p) => {
      p.chapters[0]!.hud = { slide: 'c.s9' };
      p.chapters[0]!.pauseSlide = 'c.s9';
    });
    expect(errorsOf(checkProjectIntegrity(pause.project, pause.sections))[0]?.message).toMatch(
      /não pode ser o slide de pausa/,
    );
    const plain = world([emptySlide('c.s1'), emptySlide('c.s9')], (p) => (p.chapters[0]!.hud = { slide: 'c.s9' }));
    const warns = checkProjectIntegrity(plain.project, plain.sections);
    expect(errorsOf(warns)).toEqual([]);
    expect(warns.map((i) => i.message)).toEqual([
      'slide do HUD c.s9 não está oculto (a sequência entraria nele)',
      'slide do HUD c.s9 deveria ser kind "system"',
    ]);
  });

  it('`Watch.vars` declaradas, ações das Regras do Capítulo conferidas, IDs únicos', () => {
    const s = slideWith({
      watches: [{ id: 'w', vars: ['Fantasma'], actions: [{ do: 'goto', slide: 'c.s404' }] }],
      timers: [{ id: 't', afterMs: 10, actions: [{ do: 'setVar', name: 'Outra', op: 'set', value: '1' }] }],
    });
    const w = world([s], (p) => {
      p.chapters[0]!.watches = [
        { id: 'cw', vars: ['Sumida'], actions: [{ do: 'call', slide: 'c.s405' }] },
        { id: 'cw2', when: 'Vida <= 0', actions: [{ do: 'gameOver', slide: 'c.s406' }] },
      ];
    });
    const ms = errorsOf(checkProjectIntegrity(w.project, w.sections)).map((i) => i.message);
    expect(ms).toEqual(
      expect.arrayContaining([
        'variável não declarada: Fantasma',
        'slide inexistente: c.s404',
        'variável não declarada: Outra',
        'variável não declarada: Sumida',
        'slide inexistente: c.s405',
        'slide inexistente: c.s406',
      ]),
    );
    expect(ms).toHaveLength(6);
    // IDs repetidos também na integridade (documento em memória, sem passar pelo validador)
    const dup = world([
      slideWith({
        timers: [{ id: 'x', afterMs: 1, actions: [] }],
        watches: [{ id: 'x', vars: ['Placar'], actions: [] }],
      }),
    ]);
    expect(errorsOf(checkProjectIntegrity(dup.project, dup.sections)).map((i) => i.message)).toEqual([
      'ID repetido entre as regras/temporizadores: x',
    ]);
    // dangling vira aviso com a opção
    const soft = checkProjectIntegrity(w.project, w.sections, { danglingSeverity: 'warning' });
    expect(
      errorsOf(soft)
        .map((i) => i.message)
        .sort(),
    ).toEqual(
      ['variável não declarada: Fantasma', 'variável não declarada: Outra', 'variável não declarada: Sumida'].sort(),
    );
  });

  it('`itemTable` aponta tabela existente; colunas `slide`/`asset`/`track` conferidas com os dados (aviso)', () => {
    const a = world([emptySlide('c.s1')], (p) => (p.variables[2]!.itemTable = 'sumiu'));
    expect(errorsOf(checkProjectIntegrity(a.project, a.sections)).map((i) => i.message)).toEqual([
      'tabela inexistente: sumiu',
    ]);
    const b = world([emptySlide('c.s1')], (p) => {
      p.tables[0]!.columns = [
        { name: 'imagem', type: 'asset' },
        { name: 'destino', type: 'slide' },
        { name: 'musica', type: 'track' },
        { name: 'preco', type: 'number' },
      ];
    });
    const data = {
      ok: { imagem: IMG, destino: 'c.s1', preco: 3 },
      ruim: { imagem: 'ffffffffffffffff', destino: 'c.s404', musica: 'tema', preco: 'x' },
      vazio: { imagem: null, destino: '' },
    };
    expect(checkProjectIntegrity(b.project, b.sections)).toEqual([]); // sem os dados: não confere
    const issues = checkProjectIntegrity(b.project, b.sections, { tables: { itens: data } });
    expect(issues.every((i) => i.severity === 'warning')).toBe(true);
    expect(issues.map((i) => i.message)).toEqual([
      'asset inexistente: ffffffffffffffff',
      'slide inexistente: c.s404',
      'faixa inexistente: tema',
    ]);
    expect(issues[0]!.path).toBe('$.tables[0] (itens) linha "ruim".imagem');
  });

  it('`tableRows`: objeto por chave e lista com `key`', () => {
    expect(tableRows({}, { a: { x: 1 }, b: 2, c: { x: 3 } }).map((r) => r.key)).toEqual(['a', 'c']);
    expect(tableRows({ key: 'name' }, [{ name: 'p', price: 1 }, 7, { name: 'q' }]).map((r) => r.key)).toEqual([
      'p',
      'q',
    ]);
    expect(tableRows({}, [{ key: 'k1' }, { other: 1 }]).map((r) => r.key)).toEqual(['k1', '1']);
    expect(tableRows({}, 'nada')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// (f) syncSectionCopies — casos normativos (a propriedade está em f6-properties)
// ---------------------------------------------------------------------------

describe('F6 — `syncSectionCopies`', () => {
  it('deriva `hidden` e `conditional`, só escreve o que mudou e mantém a cópia de slide desconhecido', () => {
    const sec: Section = { id: 'a', title: 'A', file: 'x.json', slides: ['c.s1', 'c.s2', 'c.s3'] };
    const slides = {
      'c.s1': { hidden: true },
      'c.s2': { hidden: false, showWhen: 'Placar > 0' },
      'c.s3': { hidden: true, showWhen: 'Vida > 0' },
    };
    expect(syncSectionCopies(sec, slides)).toBe(true);
    expect(sec).toEqual({
      id: 'a',
      title: 'A',
      file: 'x.json',
      slides: ['c.s1', 'c.s2', 'c.s3'],
      hidden: ['c.s1', 'c.s3'],
      conditional: { 'c.s2': 'Placar > 0', 'c.s3': 'Vida > 0' },
    });
    const before = sec.conditional;
    expect(syncSectionCopies(sec, slides)).toBe(false);
    expect(sec.conditional).toBe(before); // nada reescrito
    // seção com slide que a busca não conhece: a cópia dele fica
    expect(syncSectionCopies(sec, (id) => (id === 'c.s1' ? { hidden: false } : undefined))).toBe(true);
    expect(sec.hidden).toEqual(['c.s3']);
    expect(sec.conditional).toEqual({ 'c.s2': 'Placar > 0', 'c.s3': 'Vida > 0' });
    // tudo limpo: os campos SAEM
    expect(syncSectionCopies(sec, new Map(sec.slides.map((id) => [id, { hidden: false }])))).toBe(true);
    expect('hidden' in sec || 'conditional' in sec).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// resolveSequential com skip — os pontos normativos (o modelo ingênuo está em f6-properties)
// ---------------------------------------------------------------------------

describe('F6 — `resolveSequential(…, { skip })` (FORMATO §5.9.3)', () => {
  const ids = ['c.s1', 'c.s2', 'c.s3', 'c.s4', 'c.s5'];
  const w = world(
    ids.map((id) =>
      id === 'c.s3'
        ? slideWith({ hidden: true }, id)
        : id === 'c.s2' || id === 'c.s4'
          ? slideWith({ showWhen: 'Placar >= 3' }, id)
          : emptySlide(id),
    ),
  );
  const index = buildProjectIndex(w.project);

  it('o índice carrega a cópia; `conditionalSkip` pula a condição falsa e NUNCA a que falha ao avaliar', () => {
    expect([...index.conditional.keys()]).toEqual(['c.s2', 'c.s4']);
    const skip = conditionalSkip(index, () => false);
    expect(resolveSequential(index, 'c.s1', 'next', { skip })).toBe('c.s5');
    expect(resolveSequential(index, 'c.s1', 'next', { skip: conditionalSkip(index, () => true) })).toBe('c.s2');
    expect(resolveSequential(index, 'c.s1', 'next')).toBe('c.s2'); // sem skip = o de sempre
  });

  it('`goto` num slide pulado: o `next` dele pula ocultos E pulados; a partir de OCULTO = o vizinho', () => {
    const skip = conditionalSkip(index, () => false);
    expect(resolveSequential(index, 'c.s2', 'next', { skip })).toBe('c.s5');
    expect(resolveSequential(index, 'c.s3', 'next', { skip })).toBe('c.s4'); // oculto: o seguinte, mesmo pulado
    expect(resolveSequential(index, 'c.s3', 'prev', { skip })).toBe('c.s2');
    expect(resolveSequential(index, 'c.s5', 'prev', { skip })).toBe('c.s1');
    expect(resolveSequential(index, 'c.s1', 'last', { skip })).toBe('c.s5');
  });

  it('tudo pulado até o fim = null (→ `onEnd`); `first`/`last` sem nenhum = o primeiro/último', () => {
    const all = (): boolean => true;
    expect(resolveSequential(index, 'c.s1', 'next', { skip: all })).toBeNull();
    expect(resolveSequential(index, 'c.s1', 'first', { skip: all })).toBe('c.s1');
    expect(resolveSequential(index, 'c.s1', 'last', { skip: all })).toBe('c.s5');
    // o oculto vence: o `skip` nem é consultado para ele
    const asked: string[] = [];
    resolveSequential(index, 'c.s1', 'next', { skip: (id) => (asked.push(id), true) });
    expect(asked).not.toContain('c.s3');
  });
});

// ---------------------------------------------------------------------------
// Percursos
// ---------------------------------------------------------------------------

describe('F6 — percursos de slide e de projeto', () => {
  it('`forEachAction` visita temporizadores e regras do slide; `forEachChapterAction`, as do capítulo', () => {
    const s = slideWith({
      timers: [{ id: 't1', afterMs: 10, actions: [{ do: 'if', cond: 'true', then: [{ do: 'goto', slide: 'c.s2' }] }] }],
      watches: [{ id: 'w1', vars: ['Placar'], actions: [{ do: 'next' }] }],
    });
    const sites: string[] = [];
    forEachAction(s, (a, site) => sites.push(`${site.where}:${a.do}`));
    expect(sites).toEqual(['slide.timer:t1:if', 'slide.timer:t1:goto', 'slide.watch:w1:next']);
    const ch = {
      id: 'c',
      title: 'c',
      start: 'c.s1',
      sections: [],
      watches: [{ id: 'r', when: 'Vida <= 0', actions: [{ do: 'gameOver' as const }] }],
    };
    const out: string[] = [];
    forEachChapterAction(ch, (a, site) => out.push(`${site.where}:${a.do}`));
    expect(out).toEqual(['chapter.watch:r:gameOver']);
  });

  it('`forEachProjectReference`: início, capa, início/pausa/HUD do capítulo, Regras do Capítulo, redirecionamentos', () => {
    const { project } = loadLogic();
    const p = structuredClone(project) as Project;
    p.chapters[0]!.pauseSlide = 'jogo.s9';
    p.cover = { slide: 'jogo.s1' };
    p.redirects = { slides: { 'jogo.s99': 'jogo.s2' } };
    const refs: IdReference[] = [];
    forEachProjectReference(p, (r) => refs.push(r));
    expect(refs.map((r) => `${r.where}=${r.id}${r.chapter ? `@${r.chapter}` : ''}`)).toEqual([
      'project.start=jogo.s1',
      'project.cover.slide=jogo.s1',
      'chapter.start=jogo.s1@jogo',
      'chapter.pauseSlide=jogo.s9@jogo',
      'chapter.hud=jogo.s10@jogo',
      'chapter.watch:cw1>gameOver=jogo.s6@jogo',
      'redirects.slides=jogo.s2',
    ]);
    expect(refs.every((r) => !r.definition && r.kind === 'slide')).toBe(true);
    // remapear não muta a entrada e troca todas
    const frozen = JSON.stringify(p);
    const m = remapProjectIds(p, {
      slides: new Map([
        ['jogo.s1', 'jogo.s70'],
        ['jogo.s6', 'jogo.s71'],
        ['jogo.s10', 'jogo.s72'],
      ]),
    });
    expect(JSON.stringify(p)).toBe(frozen);
    expect(m.start).toBe('jogo.s70');
    expect(m.chapters[0]!.hud).toEqual({ slide: 'jogo.s72' });
    expect(m.chapters[0]!.watches![0]!.actions[0]).toEqual({ do: 'gameOver', slide: 'jogo.s71', offerRetry: true });
    // as cópias da seção não são referência (são pertença): ficam
    expect(m.chapters[0]!.sections).toEqual(p.chapters[0]!.sections);
  });

  it('`collectWorldTargets` vê `visible()`/`textOf()` nas expressões novas', () => {
    const s = slideWith({
      showWhen: 'visible("c.s9/1")',
      advance: { onClick: true, when: 'textOf("c.s9/2") == "x"' },
      watches: [{ id: 'w', when: 'visible("chave")', actions: [] }],
      timers: [{ id: 't', afterMs: 5, when: 'visible("c.s9/3")', actions: [] }],
      objects: [meter('c.s1/1', 'visible("c.s9/4") ? 1 : 0'), image('c.s1/2', { imageExpr: 'textOf("c.s9/5")' })],
    });
    const t = collectWorldTargets(s);
    expect([...t.objects].sort()).toEqual(['c.s9/1', 'c.s9/2', 'c.s9/3', 'c.s9/4', 'c.s9/5']);
    expect([...t.identities]).toEqual(['chave']);
  });

  it('`forEachExprSite`: contextos (`trigger` nas regras/sequência) e as cópias marcadas', () => {
    const { project, sections } = loadLogic();
    const ctx: Record<string, string> = {};
    forEachExprSite(project as Project, (_, kind, site) => void (ctx[`${site.where}:${kind}`] = site.context));
    expect(ctx['section.conditional:expr']).toBe('trigger');
    expect(ctx['chapter.watch:cw1.when:expr']).toBe('trigger');
    expect(ctx['variable.name:varName']).toBe('game');
    const copies: ExprSite[] = [];
    forEachExprSite(project as Project, (_, __, site) => void (site.copy && copies.push(site)));
    expect(copies.map((c) => c.slideId)).toEqual(['jogo.s5']);
    const sctx: Record<string, string> = {};
    for (const s of (sections[0] as SectionFile).slides)
      forEachExprSite(s, (_, kind, site) => void (sctx[`${site.where}:${kind}`] = site.context));
    expect(sctx['slide.showWhen:expr']).toBe('trigger');
    expect(sctx['advance.when:expr']).toBe('trigger');
    expect(sctx['slide.watch:w1.when:expr']).toBe('trigger');
    expect(sctx['slide.watch:w2.vars:varName']).toBe('game');
    expect(sctx['slide.timer:t2.when:expr']).toBe('game');
    expect(sctx['control.meter.value:expr']).toBe('game');
    expect(sctx['object.imageExpr:expr']).toBe('game');
  });

  it('`rewriteExprSites`: renomear uma variável em TODO lugar (cópias inclusive) mantém validação e integridade', () => {
    const { project, sections, tables } = loadLogic();
    const p = structuredClone(project) as Project;
    const files = structuredClone(sections) as SectionFile[];
    const re = /\bPlacar\b/g;
    const ren = (src: string, kind: string): string | undefined =>
      kind === 'varName' ? (src === 'Placar' ? 'Pontos' : undefined) : src.replace(re, 'Pontos');
    const n =
      rewriteExprSites(p, ren) + files.flatMap((f) => f.slides).reduce((acc, s) => acc + rewriteExprSites(s, ren), 0);
    expect(n).toBeGreaterThanOrEqual(6);
    const left: string[] = [];
    const look = (src: string): void => void (/\bPlacar\b/.test(src) && left.push(src));
    forEachExprSite(p, look);
    for (const f of files) for (const s of f.slides) forEachExprSite(s, look);
    expect(left).toEqual([]);
    expect(p.variables.map((v) => v.name)).toEqual(['Pontos', 'Vida', 'Itens']);
    expect(p.chapters[0]!.sections[0]!.conditional).toEqual({ 'jogo.s5': 'Pontos >= 3' });
    expect(messages(validateProject(p, ENGINE_ACCEPT))).toEqual([]);
    for (const f of files) expect(messages(validateSectionFile(f, ENGINE_ACCEPT))).toEqual([]);
    expect(checkProjectIntegrity(p, files, { tables: tables as unknown as Record<string, never> })).toEqual([]);
    // devolver o MESMO texto não conta como troca
    expect(rewriteExprSites(p, (s) => s)).toBe(0);
  });

  it('`collectDynamicAssetIds`: `imageExpr` ou `setImage {assetExpr}` = todas as imagens do projeto; senão nada', () => {
    const assets = {
      aaaaaaaaaaaaaaaa: {
        kind: 'image' as const,
        mime: 'image/png',
        file: 'a',
        bytes: 1,
        originalName: 'x',
        origin: [],
      },
      bbbbbbbbbbbbbbbb: {
        kind: 'audio' as const,
        mime: 'audio/mp4',
        file: 'b',
        bytes: 1,
        originalName: 'x',
        origin: [],
      },
      cccccccccccccccc: {
        kind: 'image' as const,
        mime: 'image/png',
        file: 'c',
        bytes: 1,
        originalName: 'x',
        origin: [],
      },
    };
    const chapters: Project['chapters'] = [];
    const plain = slideWith({ objects: [image('c.s1/1')] });
    expect([...collectDynamicAssetIds(plain, { assets, chapters })]).toEqual([]);
    const byExpr = slideWith({ objects: [image('c.s1/1', { imageExpr: 'str(Placar)' })] });
    expect([...collectDynamicAssetIds(byExpr, { assets, chapters })]).toEqual(['aaaaaaaaaaaaaaaa', 'cccccccccccccccc']);
    const byAction = slideWith({
      onEnter: [{ do: 'setImage', target: 'c.s1/1', assetExpr: 'table("t", 1, "img")' }],
      objects: [image('c.s1/1')],
    });
    expect(collectDynamicAssetIds(byAction, { assets, chapters }).size).toBe(2);
    // `collectAssetIds` não muda: só os literais
    expect([...collectAssetIds(byExpr)]).toEqual([IMG]);
  });

  it('`collectDynamicAssetIds`: Regra do Capítulo com `setImage {assetExpr}` = todo slide DO capítulo é dinâmico', () => {
    const { project, sections } = loadLogic();
    const p = project as Project;
    const ch = p.chapters[0]!;
    const slides = (sections as SectionFile[]).flatMap((f) => f.slides);
    const slideIds = ch.sections.flatMap((s) => s.slides);
    const images = Object.entries(p.assets)
      .filter(([, a]) => a.kind === 'image')
      .map(([id]) => id)
      .sort();
    // sem regra que troque imagem: só os slides com `imageExpr`/`assetExpr` próprios são dinâmicos
    const before = slides.filter((s) => collectDynamicAssetIds(s, p).size > 0).map((s) => s.id);
    expect(before.length).toBeLessThan(slideIds.length);
    // a regra troca uma imagem por expressão: TODO slide do capítulo pode mostrar qualquer imagem
    ch.watches = [
      ...(ch.watches ?? []),
      {
        id: 'troca',
        vars: ['Placar'],
        actions: [
          { do: 'if', cond: 'Placar > 0', then: [{ do: 'setImage', target: 'jogo.s3/1', assetExpr: 'str(Placar)' }] },
        ],
      },
    ];
    expect(validateProject(p, ENGINE_ACCEPT).ok).toBe(true);
    for (const s of slides) {
      expect(slideIds).toContain(s.id);
      expect([...collectDynamicAssetIds(s, p)].sort(), s.id).toEqual(images);
    }
    // slide que o capítulo NÃO lista (outro capítulo) continua só com o que é dele
    const other = slideWith({ objects: [image('outro.s1/1')] }, 'outro.s1');
    expect(collectDynamicAssetIds(other, p).size).toBe(0);
    // `setImage {asset}` literal na regra NÃO torna nada dinâmico (o literal já entra pelo build)
    ch.watches = [{ id: 'fixa', vars: ['Placar'], actions: [{ do: 'setImage', target: 'jogo.s3/1', asset: IMG }] }];
    expect(slides.filter((s) => collectDynamicAssetIds(s, p).size > 0).map((s) => s.id)).toEqual(before);
  });
});
