/**
 * Casos das revisões adversariais do formato (12/10/2026): cada `it` fixa uma regra nova do
 * novelo/1 antes do congelamento. Dados SINTÉTICOS (nada de conteúdo dos jogos).
 */
import { describe, expect, it } from 'vitest';
import {
  validatePatchFile,
  validatePlayerProfile,
  validateProject,
  validateSave,
  validateSlide,
  type Issue,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

const errs = (r: { ok: boolean; errors?: Issue[] }): string[] => (r.errors ?? []).map((e) => e.message);

const slide = (extra: object): unknown => ({
  id: 'ep1.s5',
  hidden: false,
  background: { type: 'none' },
  objects: [],
  advance: { onClick: false },
  ...extra,
});

const shape = (extra: object): object => ({
  id: 'ep1.s5/2',
  name: 'S',
  kind: 'shape',
  x: 0,
  y: 0,
  w: 10,
  h: 10,
  geometry: { preset: 'rect' },
  fill: { type: 'none' },
  ...extra,
});

describe('objetos e pintura', () => {
  it('imagem com preenchimento próprio e fillRect; raster e câmera 3D', () => {
    const r = validateSlide(
      slide({
        objects: [
          {
            id: 'ep1.s5/3',
            name: 'Imagem',
            kind: 'image',
            x: 0,
            y: 0,
            w: 10,
            h: 10,
            image: { asset: 'b0bddbff73a4d537' },
            fill: { type: 'solid', color: '#D9D9D9' },
            stretchInsets: { l: 0, t: 0, r: 0.1, b: 0 },
            effects: { scene3d: { camera: 'orthographicFront', lat: 5, lon: 25, rev: 0 } },
            origin: { shapeId: 3, name: 'Imagem', raw: { 'a:sp3d': '<a:sp3d extrusionH="76200"/>' } },
          },
          shape({
            id: 'ep1.s5/4',
            raster: { asset: 'b0bddbff73a4d537', reason: 'decorativeFont', box: { x: -2, y: -2, w: 14, h: 14 } },
            ui: true,
          }),
        ],
      }),
    );
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it('candidato a raster sem imagem (origin.rasterCandidate, fim da onda 1)', () => {
    const cand = (reason: string): unknown =>
      slide({ objects: [shape({ origin: { shapeId: 2, name: 'S', rasterCandidate: reason } })] });
    expect(validateSlide(cand('decorativeFont')).ok).toBe(true);
    expect(validateSlide(cand('text3d')).ok).toBe(true);
    expect(validateSlide(cand('fonteBonita')).ok).toBe(false);
  });

  it('ladrilho exige tamanho resolvido em pt (w/h > 0); tileRect no gradiente', () => {
    const tile = (t: object | undefined): unknown =>
      slide({
        background: { type: 'image', image: { asset: 'b0bddbff73a4d537' }, mode: 'tile', ...(t ? { tile: t } : {}) },
      });
    expect(validateSlide(tile({ w: 36, h: 36, offsetX: 0, offsetY: 0, align: 'tl' })).ok).toBe(true);
    expect(errs(validateSlide(tile(undefined)) as never).join()).toMatch(/mode "tile" exige/);
    expect(validateSlide(tile({ w: 0, h: 36, offsetX: 0, offsetY: 0 })).ok).toBe(false);
    const grad = { type: 'gradient', kind: 'radial', tileRect: { l: -0.5, t: 0, r: 0, b: 0 }, stops: [] };
    expect(validateSlide(slide({ background: { ...grad, stops: [{ pos: 0, color: '#000000' }] } })).ok).toBe(true);
  });

  it('caminho de forma livre com w/h = 0 é recusado', () => {
    const custom = (w: number): unknown =>
      slide({ objects: [shape({ geometry: { custom: { paths: [{ w, h: 10, commands: [['M', 0, 0], ['Z']] }] } } })] });
    expect(validateSlide(custom(10)).ok).toBe(true);
    expect(validateSlide(custom(0)).ok).toBe(false);
  });

  it('IDs de objeto de layout (F5) são aceitos: layout:<id>/<local>', () => {
    const { project } = loadMinimal() as { project: Record<string, unknown> };
    project['layouts'] = [
      {
        id: 'fala-a',
        name: 'Fala',
        objects: [shape({ id: 'layout:fala-a/3' })],
        slots: [{ role: 'dialogue', object: 'layout:fala-a/3' }],
      },
    ];
    expect(validateProject(project).ok).toBe(true);
  });
});

describe('timeline', () => {
  const withBehavior = (b: object): unknown =>
    slide({
      objects: [shape({})],
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              {
                target: { object: 'ep1.s5/2' },
                class: 'entr',
                start: 'with',
                delay: 0,
                behaviors: [{ type: 'anim', attr: 'ppt_y', delay: 0, dur: 1000, ...b }],
              },
            ],
          },
        ],
        interactive: [{ trigger: 'ep1.s5/2', groups: [], restart: 'whenNotActive' }],
      },
    });

  it('tmFilter: pares crescentes de 0 a 1', () => {
    expect(
      validateSlide(
        withBehavior({
          tmFilter: [
            [0, 0],
            [0.5, 0.8],
            [1, 1],
          ],
        }),
      ).ok,
    ).toBe(true);
    expect(
      validateSlide(
        withBehavior({
          tmFilter: [
            [0, 0],
            [0.5, 0.8],
            [0.4, 1],
          ],
        }),
      ).ok,
    ).toBe(false);
    expect(
      validateSlide(
        withBehavior({
          tmFilter: [
            [0.1, 0],
            [1, 1],
          ],
        }),
      ).ok,
    ).toBe(false);
  });

  it('quadro-chave com fórmula de $ (Bounce)', () => {
    const kf = [
      { t: 0, value: 0.5, fmla: '#ppt_y-sin(pi*$)/3' },
      { t: 1, value: 1 },
    ];
    expect(validateSlide(withBehavior({ keyframes: kf })).ok).toBe(true);
  });
});

describe('slide', () => {
  it('campos da F5 liberados na W8 (antes recusados): o slide vinculado valida; o fundo herdado é o marcador', () => {
    const accept = { f5: 'accept' } as const;
    expect(validateSlide(slide({ inherits: { from: 'ep1.s4' }, removed: [] }), accept).ok).toBe(true);
    const r = validateSlide(
      slide({ inherits: { from: 'ep1.s4' }, background: { type: 'solid', color: '#000000' } }),
      accept,
    );
    expect(r.ok).toBe(false);
    expect(errs(r as never).join('\n')).toMatch(/herda o fundo da base/);
    // guarda da F5: padrão `accept` desde o fechamento da F5 (W9); com `refuse` explícito, mensagem clara
    expect(validateSlide(slide({ inherits: { from: 'ep1.s4' }, removed: [] })).ok).toBe(true);
    const guarded = validateSlide(slide({ inherits: { from: 'ep1.s4' }, removed: [] }), { f5: 'refuse' });
    expect(guarded.ok).toBe(false);
    expect(errs(guarded as never).join('\n')).toMatch(/campos da F5 \(inherits, removed\)/);
  });

  it('transição com origem da duração; escolhas; zona de início múltipla; resultados com nome', () => {
    const r = validateSlide(
      slide({
        objects: [shape({}), shape({ id: 'ep1.s5/3' })],
        transition: { type: 'morph', ms: 2000, msSource: 'typeDefault', speed: 'slow' },
        choices: { items: ['ep1.s5/2', 'ep1.s5/3'], wrap: true, disabledColor: '#646464' },
        touch: { startZone: ['ep1.s5/2', 'ep1.s5/3'] },
        module: {
          module: 'heli',
          onWin: [{ do: 'next' }],
          onLose: [{ do: 'retry' }],
          outcomes: { fugiu: [{ do: 'goto', slide: 'ep1.s9' }] },
          checkpoint: 'ep1.s4',
        },
      }),
    );
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const bad = validateSlide(slide({ module: { module: 'heli', outcomes: { win: [] } } }));
    expect(errs(bad as never).join()).toMatch(/onWin/);
  });

  it('ações novas: resume, completeChapter, setFlag, gameOver com offerRetry', () => {
    const r = validateSlide(
      slide({
        onEnter: [
          { do: 'resume' },
          { do: 'completeChapter', chapter: 'ep1' },
          { do: 'setFlag', name: 'viuFinal', value: 'true' },
          { do: 'gameOver', slide: 'ep1.s5', offerRetry: false },
          { do: 'save', slot: 'auto:ep1' },
          { do: 'load', slot: 'latest' },
        ],
      }),
    );
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it('expressões: função desconhecida ou aridade errada são erro; contexto de perfil é restrito', () => {
    expect(validateSlide(slide({ onEnter: [{ do: 'if', cond: 'visible("ep1.s5/2")', then: [] }] })).ok).toBe(true);
    expect(validateSlide(slide({ onEnter: [{ do: 'if', cond: 'voar(1)', then: [] }] })).ok).toBe(false);
    expect(validateSlide(slide({ onEnter: [{ do: 'if', cond: 'visited()', then: [] }] })).ok).toBe(false);
    expect(validateSlide(slide({ onEnter: [{ do: 'message', text: 'Tem {clamp(1)} C' }] })).ok).toBe(false);
    const { project } = loadMinimal() as { project: { chapters: Record<string, unknown>[] } };
    const ch = project.chapters[0] as Record<string, unknown>;
    ch['unlockWhen'] = 'completed("demo") && flag("x") != null';
    expect(validateProject(project).ok).toBe(true);
    ch['unlockWhen'] = 'visited("demo.s256")';
    expect(validateProject(project).ok).toBe(false);
  });
});

describe('projeto', () => {
  it('variável de capítulo exige o capítulo dono; série não tem', () => {
    const { project } = loadMinimal() as { project: { variables: Record<string, unknown>[] } };
    const v = project.variables[2] as Record<string, unknown>;
    delete v['chapter'];
    expect(errs(validateProject(project) as never).join()).toMatch(/precisa de "chapter"/);
    v['chapter'] = 'demo';
    (project.variables[0] as Record<string, unknown>)['chapter'] = 'demo';
    expect(errs(validateProject(project) as never).join()).toMatch(/não tem "chapter"/);
  });

  it('importedAt saiu do project.json (vai para o relatório)', () => {
    const { project } = loadMinimal() as { project: Record<string, unknown> };
    project['import'] = { profile: 'generic', importerVersion: '0.0.0', sources: [] };
    expect(validateProject(project).warnings).toEqual([]);
    project['import'] = { profile: 'generic', importerVersion: '0.0.0', sources: [], importedAt: 'x' };
    expect(validateProject(project).warnings.map((w) => w.path)).toEqual(['$.import.importedAt']);
  });
});

describe('save, perfil e patches', () => {
  const save = {
    formatVersion: 1,
    projectId: 'minimal',
    slotId: 'auto:demo',
    timestamp: '2026-10-12T00:00:00.000Z',
    slideId: 'demo.s257',
    chapterId: 'demo',
    onEnterApplied: false,
    vars: { money: 50 },
    world: {
      objects: { 'demo.s257/9': { visible: false, chapter: 'demo' } },
      identities: { 'demo:A12': { visible: false } },
    },
    callStack: [{ returnTo: 'demo.s256', callee: 'demo.s258' }],
    history: ['demo.s256', 'demo.s257'],
    visited: ['demo.s256', 'demo.s257'],
    returnTo: 'demo.s256',
    bgm: null,
    playtimeMs: 1000,
    checkpoint: { slideId: 'demo.s257', vars: {}, world: { objects: {}, identities: {} }, callStack: [], bgm: null },
  };

  it('save com slot por capítulo e pilha de quadros', () => {
    expect(validateSave(save).ok, JSON.stringify(validateSave(save))).toBe(true);
    expect(validateSave({ ...save, callStack: ['demo.s256'] }).ok).toBe(false);
    expect(validateSave({ ...save, slotId: 'auto:Ep 1' }).ok).toBe(false);
  });

  it('perfil do jogador', () => {
    const r = validatePlayerProfile({
      formatVersion: 1,
      projectId: 'minimal',
      prefs: { storyMode: true, volume: { music: 0.5 }, modules: { battle: { variant: 'original' } } },
      flags: { viuFinal: true },
      completedChapters: ['demo'],
      seen: ['demo.s256'],
    });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it('patch por ID estável; "set" em índice de lista exige "test" antes', () => {
    const file = (ops: object[]): unknown => ({
      format: 'novelo-patches/1',
      patches: [
        {
          id: 'p1',
          description: 'x',
          target: { kind: 'object', id: 'ep1.s821/4' },
          sourceHash: '0123456789abcdef',
          ops,
        },
      ],
    });
    expect(validatePatchFile(file([{ op: 'set', path: '/on/click/0/slide', value: 'ep1.s822' }])).ok).toBe(false);
    expect(
      validatePatchFile(
        file([
          { op: 'test', path: '/on/click/0/do', value: 'goto' },
          { op: 'set', path: '/on/click/0/slide', value: 'ep1.s822' },
        ]),
      ).ok,
    ).toBe(true);
    expect(validatePatchFile(file([{ op: 'insert', path: '/onEnter/0', value: { do: 'next' } }])).ok).toBe(true);
    expect(validatePatchFile(file([{ op: 'set', path: '/advance/afterMs', value: 0 }])).ok).toBe(true);
    const table = {
      format: 'novelo-patches/1',
      patches: [
        {
          id: 't',
          description: '',
          target: { kind: 'table', id: 'cartas' },
          ops: [{ op: 'append', path: '', value: {} }],
        },
      ],
    };
    expect(validatePatchFile(table).ok).toBe(true);
  });
});
