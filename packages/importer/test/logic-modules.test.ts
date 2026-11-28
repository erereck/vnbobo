/**
 * G8 (F2b) — perfis dos MÓDULOS: `params.slides[…].module`, `hoverGoals`, `moduleControlled` e o passo de projeto
 * dos labirintos (`params.mazes` → `applyMazeStructure`). XML e projetos SINTÉTICOS (nada de conteúdo dos jogos —
 * os nomes de convenção `Galera`/`Local`/`!`/`$N`/`%`/`*`/`N.M` são os do contrato do módulo `maze`).
 */
import {
  emptyProject,
  forEachAction,
  validateSlide,
  type Action,
  type MacroRuleProfile,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyMazeStructure,
  applyShapeRules,
  convertHyperlink,
  mazeOutcomeName,
  parsePortal,
  slideShapes,
  type ImportContext,
  type ProjectDraft,
  type SlideContext,
} from '../src/index.ts';
import { hasProfile, loadProfile } from './fixtures/profiles/index.ts';
import { fakeImportContext, fakeShapeContext, fakeSlideContext, slideXml } from './support/context.ts';

const EMU = 12700;
function sp(id: number, name: string, o: { macro?: string } = {}): string {
  const link = o.macro ? `<a:hlinkClick r:id="" action="ppaction://macro?name=${o.macro}"/>` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${link}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${10 * EMU}" cy="${10 * EMU}"/></a:xfrm></p:spPr></p:sp>`;
}
function grp(id: number, name: string, inner: string): string {
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;
}
function obj(
  sctx: SlideContext,
  id: number,
  name: string,
  o: { click?: Action[]; hover?: Action[]; children?: SceneObject[]; rot?: number } = {},
): SceneObject {
  const base = {
    id: sctx.objectId(id),
    name,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    ...(o.rot !== undefined ? { rot: o.rot } : {}),
    origin: { shapeId: id, name },
  };
  const on =
    o.click || o.hover
      ? { on: { ...(o.click ? { click: o.click } : {}), ...(o.hover ? { hover: o.hover } : {}) } }
      : {};
  if (o.children) return { ...base, ...on, kind: 'group', children: o.children };
  return { ...base, ...on, kind: 'shape', geometry: { preset: 'rect' }, fill: { type: 'none' } } as SceneObject;
}
const slideOf = (sctx: SlideContext, objects: SceneObject[]): Slide => ({
  id: sctx.slideId,
  hidden: false,
  background: { type: 'none' },
  objects,
  advance: { onClick: false },
});
const OTHERS = [
  { index: 1, sldId: 256 },
  { index: 2, sldId: 257 },
  { index: 5, sldId: 260 },
  { index: 9, sldId: 270 },
  { index: 11, sldId: 272 },
];
function profileWith(params: Record<string, unknown>, extra: Partial<MacroRuleProfile> = {}): MacroRuleProfile {
  return {
    format: 'novelo-profile/1',
    id: 'p',
    title: 'P',
    macros: [],
    shapes: [],
    params,
    ...extra,
  } as MacroRuleProfile;
}
async function slideCtx(inner: string, ctx: ImportContext, index = 10, procs: string[] = []): Promise<SlideContext> {
  return fakeSlideContext({
    xml: slideXml(inner),
    chapter: 'ep1',
    index,
    sldId: index === 10 ? 271 : 300 + index,
    otherSlides: OTHERS.filter((s) => s.index !== index),
    ctx,
    vbaProcedures: procs,
  });
}

// ---------------------------------------------------------------------------

describe('params.slides: module e descrição do cartão (G8)', () => {
  it('module → Slide.module com templates expandidos; challenge.description → cartão', async () => {
    const ctx = fakeImportContext({
      profile: profileWith({
        slides: {
          ep1: {
            '10': {
              module: {
                module: 'deck',
                params: { voltar: '$slide(#9)' },
                onWin: [{ do: 'goto', slide: '$slide(#2)' }],
                outcomes: { fugiu: [{ do: 'goto', slide: '$slide(#5)' }] },
              },
              challenge: {
                title: 'Título',
                description: 'Texto para o jogador.',
                module: 'heli',
                onWin: [{ do: 'next' }],
                onLose: [{ do: 'retry' }],
              },
            },
          },
        },
      }),
    });
    const sctx = await slideCtx(sp(2, 'A'), ctx);
    const out = applyShapeRules(slideOf(sctx, [obj(sctx, 2, 'A')]), [], sctx);
    expect(out.module).toEqual({
      module: 'deck',
      params: { voltar: 'ep1.s270' },
      onWin: [{ do: 'goto', slide: 'ep1.s257' }],
      outcomes: { fugiu: [{ do: 'goto', slide: 'ep1.s260' }] },
    });
    expect(out.challenge).toEqual({
      title: 'Título',
      description: 'Texto para o jogador.',
      module: 'heli',
      onWin: [{ do: 'next' }],
      onLose: [{ do: 'retry' }],
    });
    expect(validateSlide(out).ok).toBe(true);
    expect(ctx.warnings.list).toEqual([]);
  });

  // perfil REAL do SUB, lido de local/profiles (PLANO_F7 L1; pula sem local/)
  it.skipIf(!hasProfile('subteste'))(
    'o perfil subteste liga o deck aos 3 pauseSlide (sobreposição) e mantém o unsupported dos botões do módulo',
    () => {
      // (o perfil real: posição 4 no ep1; aqui, o mesmo número num slide sintético do ep1)
      const profile = loadProfile('subteste');
      const slides = (profile.params?.['slides'] ?? {}) as Record<string, Record<string, { module?: unknown }>>;
      expect([slides['ep1']?.['4']?.module, slides['ep2']?.['3']?.module, slides['ep3']?.['3']?.module]).toEqual([
        { module: 'deck' },
        { module: 'deck' },
        { module: 'deck' },
      ]);
      const deckButtons = profile.macros.filter((m) => /^(deck|shop)-/.test(m.id));
      expect(deckButtons.length).toBeGreaterThanOrEqual(8);
      for (const m of deckButtons)
        expect(m.actions.every((a) => (a as { do: string }).do === 'unsupported')).toBe(true);
    },
  );
});

describe('params.slides.hoverGoals: alvo de labirinto de hover (G8; pedido 1 da G5)', () => {
  it('clique → hover por arrasto (somado ao hover que existir), em qualquer nível; não vira ui nem seta', async () => {
    const ctx = fakeImportContext({
      profile: profileWith(
        {
          slides: {
            ep1: { '10': { touchStartZone: ['^Entrada$'], hoverGoals: ['^Alvo$', '^Fundo \\d+$', '^Sumiu$'] } },
          },
        },
        {
          macros: [{ id: 'seguir', macro: 'Seguir', actions: [{ do: 'next' }], category: 'nav', advance: true }],
        },
      ),
    });
    const sctx = await slideCtx(
      sp(2, 'Entrada') +
        sp(3, 'Alvo', { macro: 'Seguir' }) +
        grp(4, 'Grupo', sp(5, 'Fundo 7')) +
        sp(6, 'Parede') +
        sp(8, 'Sair', { macro: 'Seguir' }),
      ctx,
      10,
      ['Seguir'],
    );
    const link = (id: number): Action[] => {
      const s = slideShapes(sctx).find((x) => x.info.shapeId === id);
      return convertHyperlink(s?.hlinkClick as never, 'click', s?.info as never, fakeShapeContext(sctx, [])) ?? [];
    };
    const wall: Action[] = [{ do: 'goto', slide: 'ep1.s270' }];
    const out = applyShapeRules(
      slideOf(sctx, [
        obj(sctx, 2, 'Entrada'),
        obj(sctx, 3, 'Alvo', { click: link(3), hover: [{ do: 'setVar', name: 'x', op: 'set', value: '1' }] }),
        obj(sctx, 4, 'Grupo', { children: [obj(sctx, 5, 'Fundo 7', { click: [{ do: 'goto', slide: 'ep1.s272' }] })] }),
        obj(sctx, 6, 'Parede', { hover: wall }),
        obj(sctx, 8, 'Sair', { click: link(8) }),
      ]),
      [],
      sctx,
    );
    const [, alvo, grupo, parede, sair] = out.objects;
    expect(alvo?.on).toEqual({
      hover: [{ do: 'setVar', name: 'x', op: 'set', value: '1' }, { do: 'next' }],
      hoverTouch: 'drag',
    });
    expect(alvo?.ui).toBeUndefined();
    expect(alvo?.tags).toBeUndefined(); // não é seta de fala (o clique de avanço saiu antes da promoção)
    const fundo = grupo?.kind === 'group' ? grupo.children[0] : undefined;
    expect(fundo?.on).toEqual({ hover: [{ do: 'goto', slide: 'ep1.s272' }], hoverTouch: 'drag' });
    expect(parede?.on).toEqual({ hover: wall }); // paredes ficam como estão
    expect(sair?.on?.click).toEqual([{ do: 'next' }]); // o que não é alvo continua clicável
    expect(out.touch).toEqual({ startZone: sctx.objectId(2) });
    expect(validateSlide(out).ok).toBe(true);
    // regex sem objeto → aviso (perfil desatualizado), nunca em silêncio
    const w = ctx.warnings.list.filter((x) => x.code === 'action.badParameter');
    expect(w.map((x) => x.message)).toEqual([expect.stringMatching(/hoverGoals: nenhum objeto com \^Sumiu\$/)]);
  });

  it('idempotente: alvo já sem clique (hover por arrasto) não muda', async () => {
    const ctx = fakeImportContext({ profile: profileWith({ slides: { ep1: { '10': { hoverGoals: ['^Alvo$'] } } } }) });
    const sctx = await slideCtx(sp(3, 'Alvo'), ctx);
    const on = { hover: [{ do: 'next' } as Action], hoverTouch: 'drag' as const };
    const out = applyShapeRules(slideOf(sctx, [{ ...obj(sctx, 3, 'Alvo'), on }]), [], sctx);
    expect(out.objects[0]?.on).toEqual(on);
    expect(ctx.warnings.list).toEqual([]);
  });

  // perfis REAIS (os dos jogos lidos de local/profiles — PLANO_F7 L1; pula sem local/)
  it.skipIf(!hasProfile('subteste') || !hasProfile('salve'))(
    'os perfis reais têm os alvos SÓ nos slides com zona de início (7 labirintos: SUB ep3 e JANTAR)',
    () => {
      const goals: string[] = [];
      for (const id of ['subteste', 'generic', 'salve'] as const) {
        const slides = (loadProfile(id).params?.['slides'] ?? {}) as Record<
          string,
          Record<string, { hoverGoals?: string[]; touchStartZone?: unknown }>
        >;
        for (const [ch, m] of Object.entries(slides))
          for (const [n, p] of Object.entries(m))
            if (p.hoverGoals) {
              expect(p.touchStartZone, `${id} ${ch} ${n}`).toBeDefined();
              goals.push(`${id}:${ch}:${n}`);
            }
      }
      expect(goals).toEqual([
        'subteste:ep3:141',
        'subteste:ep3:142',
        'subteste:ep3:143',
        'subteste:ep3:145',
        'subteste:ep3:146',
        'generic:cap1:215',
        'generic:cap1:525',
      ]);
    },
  );
});

describe('moduleControlled: overlays que o módulo controla (G8; PLANO_F2 §1.7)', () => {
  const battleProfile = (): MacroRuleProfile =>
    profileWith(
      {
        moduleControlled: {
          lutar: { dropClick: ['^Venceu$', '^[54]$'], winFrom: '^Venceu$' },
          voar: { dropClick: ['^5$'] },
        },
      },
      {
        shapes: [
          {
            id: 'luta',
            name: '^Marca$',
            remove: true,
            slideChallenge: {
              title: 'Luta',
              module: 'lutar',
              onWin: [{ do: 'setVar', name: 'Dinheiro', op: 'add', value: '10' }, { do: 'next' }],
              onLose: [{ do: 'gameOver', slide: '$slide(#5)' }],
            },
          },
        ],
      },
    );

  it('o clique do pegador do overlay de VITÓRIA vira a navegação do onWin (recompensa fica); os cliques dos overlays saem', async () => {
    const ctx = fakeImportContext({ profile: battleProfile() });
    const sctx = await slideCtx(sp(2, 'Marca') + grp(3, 'Venceu', sp(4, 'Fundo') + sp(5, 'Pegador')) + sp(6, '5'), ctx);
    const pegador: Action[] = [
      { do: 'hide', targets: [{ identity: 'ep1:Alguem' }] },
      { do: 'goto', slide: 'ep1.s272' },
    ];
    const out = applyShapeRules(
      slideOf(sctx, [
        obj(sctx, 2, 'Marca'),
        obj(sctx, 3, 'Venceu', {
          children: [
            obj(sctx, 4, 'Fundo', { click: [{ do: 'endShow' }] }),
            obj(sctx, 5, 'Pegador', { click: pegador }),
          ],
        }),
        obj(sctx, 6, '5', { click: [{ do: 'gameOver', slide: 'ep1.s260' }] }),
      ]),
      ctx.options.profile.shapes,
      sctx,
    );
    // o de CIMA (o último na ordem de desenho) é o que o toque do original acertava: o pegador, não o fundo
    expect(out.challenge?.onWin).toEqual([{ do: 'setVar', name: 'Dinheiro', op: 'add', value: '10' }, ...pegador]);
    expect(out.challenge?.onLose).toEqual([{ do: 'gameOver', slide: 'ep1.s260' }]);
    const clicks: string[] = [];
    for (const o of out.objects) {
      if (o.on?.click) clicks.push(o.name);
      if (o.kind === 'group') for (const c of o.children) if (c.on?.click) clicks.push(c.name);
    }
    expect(clicks).toEqual([]);
    const dropped = ctx.warnings.list.filter((w) => w.code === 'action.dropped').map((w) => w.shapeName);
    expect(dropped).toEqual(['Fundo', 'Pegador', '5']);
    expect(validateSlide(out).ok).toBe(true);
  });

  it('pegador com `next` (luta comum) mantém o onWin; sem overlay com clique nada muda; outro módulo, outra lista', async () => {
    const ctx = fakeImportContext({ profile: battleProfile() });
    const s1 = await slideCtx(sp(2, 'Marca') + grp(3, 'Venceu', sp(5, 'Pegador')), ctx);
    const o1 = applyShapeRules(
      slideOf(s1, [
        obj(s1, 2, 'Marca'),
        obj(s1, 3, 'Venceu', { children: [obj(s1, 5, 'Pegador', { click: [{ do: 'next' }] })] }),
      ]),
      ctx.options.profile.shapes,
      s1,
    );
    expect(o1.challenge?.onWin).toEqual([{ do: 'setVar', name: 'Dinheiro', op: 'add', value: '10' }, { do: 'next' }]);
    const s2 = await slideCtx(sp(2, 'Marca') + sp(3, 'Venceu'), ctx, 11);
    const o2 = applyShapeRules(
      slideOf(s2, [obj(s2, 2, 'Marca'), obj(s2, 3, 'Venceu')]),
      ctx.options.profile.shapes,
      s2,
    );
    expect(o2.challenge?.onWin).toEqual([{ do: 'setVar', name: 'Dinheiro', op: 'add', value: '10' }, { do: 'next' }]);
    // slide sem o módulo: o "5" continua com o clique dele
    const s3 = await slideCtx(sp(6, '5'), ctx, 9);
    const o3 = applyShapeRules(slideOf(s3, [obj(s3, 6, '5', { click: [{ do: 'next' }] })]), [], s3);
    expect(o3.objects[0]?.on?.click).toEqual([{ do: 'next' }]);
  });

  // perfil REAL do SUB, lido de local/profiles (PLANO_F7 L1; pula sem local/)
  it.skipIf(!hasProfile('subteste'))(
    'o perfil subteste: batalha (Vitória + 5/4, vitória pelo pegador), heli (5) e bird (4; o Pontos da pausa FICA)',
    () => {
      const mc = loadProfile('subteste').params?.['moduleControlled'] as Record<
        string,
        { dropClick: string[]; winFrom?: string }
      >;
      expect(mc['battle']).toMatchObject({ dropClick: ['^Vitória$', '^[54]$'], winFrom: '^Vitória$' });
      expect(mc['heli']?.dropClick).toEqual(['^5$']);
      expect(mc['bird']?.dropClick).toEqual(['^4$']);
      expect(
        Object.values(mc)
          .flatMap((m) => m.dropClick)
          .some((p) => new RegExp(p).test('Pontos')),
      ).toBe(false);
    },
  );
});

// ---------------------------------------------------------------------------
// Labirintos (passo de projeto)
// ---------------------------------------------------------------------------

interface Spec {
  index: number;
  names?: string[];
  rotated?: string;
  afterMs?: number;
  challenge?: Slide['challenge'];
  objects?: SceneObject[];
  bgm?: Slide['bgm'];
}
function mazeDraft(
  chapters: { id: string; slides: Spec[] }[],
  profile: MacroRuleProfile,
): {
  draft: ProjectDraft;
  ctx: ImportContext;
} {
  const ctx = fakeImportContext({ profile });
  const project = emptyProject(
    't',
    'T',
    chapters[0]?.id ?? 'a',
    `${chapters[0]?.id}.s${chapters[0]?.slides[0]?.index}`,
  );
  project.chapters = [];
  const sections: SectionFile[] = chapters.map((c) => {
    const slides = c.slides.map((s): Slide => {
      const id = `${c.id}.s${s.index}`;
      let n = 0;
      const mk = (name: string, rot?: number): SceneObject =>
        ({
          id: `${id}/${++n}`,
          name,
          kind: 'shape',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          ...(rot !== undefined ? { rot } : {}),
          geometry: { preset: 'rect' },
          fill: { type: 'none' },
        }) as SceneObject;
      const objects = [...(s.names ?? []).map((x) => mk(x)), ...(s.rotated ? [mk('!', 37)] : []), ...(s.objects ?? [])];
      return {
        id,
        origin: { file: 'x.pptm', index: s.index, sldId: s.index },
        hidden: false,
        background: { type: 'none' },
        objects,
        advance: s.afterMs !== undefined ? { onClick: false, afterMs: s.afterMs } : { onClick: false },
        ...(s.challenge ? { challenge: s.challenge } : {}),
        ...(s.bgm !== undefined ? { bgm: s.bgm } : {}),
      };
    });
    project.chapters.push({
      id: c.id,
      title: c.id,
      start: slides[0]?.id ?? '',
      sections: [{ id: 'main', title: 'main', file: `chapters/${c.id}/main.json`, slides: slides.map((s) => s.id) }],
    });
    return { format: 'novelo/1', chapter: c.id, section: 'main', slides };
  });
  return { draft: { project, sections }, ctx };
}
const ROOM = ['Galera', 'Local', '!', '$1'];
const exit: Action[] = [{ do: 'goto', slide: 'r.s20' }];
const mazeChallenge = (onWin: Action[]): NonNullable<Slide['challenge']> => ({
  title: 'interno',
  module: 'maze',
  params: { variant: 'network' },
  onWin,
  onLose: [{ do: 'retry' }],
});
const encounterBattle = (enemy: string, intro: string): NonNullable<Slide['challenge']> => ({
  title: 'Luta',
  module: 'battle',
  params: { enemy, encounter: true },
  onWin: [{ do: 'return', fallback: 'next' }],
  onLose: [{ do: 'retry' }],
  checkpoint: intro,
});

describe('params.mazes → applyMazeStructure (G8; contrato da seção G2 do módulo maze)', () => {
  const card = { title: 'Labirinto', description: 'Leve o personagem até a saída.' };

  it('rede: salas = slides de módulo (room, keys, encontros, ignore do ! girado), portais → goto, encontros → call; entrada grava o início', () => {
    const profile = profileWith({
      mazes: [{ chapter: 'r', variant: 'network', rooms: [11, 13], encounterChance: 1, card }],
    });
    const { draft, ctx } = mazeDraft(
      [
        {
          id: 'r',
          slides: [
            { index: 10, names: ['Galera'], afterMs: 0 }, // prévia que avança sozinha para a 1ª sala
            { index: 11, names: [...ROOM, '12.2', '11.3', '%', '*', '$3'], challenge: mazeChallenge(exit) },
            { index: 12, names: [...ROOM, '$2', '11.1', '13.1', '%'], rotated: 'sim', challenge: mazeChallenge(exit) },
            { index: 13, names: [...ROOM, '12.9', '%', 'TP FINAL'], challenge: mazeChallenge(exit) },
            { index: 14, names: ['Fala'] },
            { index: 15, challenge: encounterBattle('Chefe', 'r.s14') },
            { index: 16, names: ['Volta'], objects: [] },
            { index: 20, names: ['Fim'] },
          ],
        },
      ],
      profile,
    );
    // um slide de fora com goto para uma sala também é ENTRADA
    const back = draft.sections[0]?.slides.find((s) => s.id === 'r.s16') as Slide;
    back.objects = [
      obj({ objectId: (n: number) => `r.s16/${n}` } as unknown as SlideContext, 1, 'Ir', {
        click: [{ do: 'goto', slide: 'r.s12' }],
      }),
    ];
    const stats = applyMazeStructure(draft, ctx);
    const at = (i: number): Slide => draft.sections[0]?.slides.find((s) => s.origin?.index === i) as Slide;
    expect(stats).toEqual([
      { chapter: 'r', variant: 'network', rooms: 3, keys: 3, battles: 1, portals: 4, entries: 2, dests: 0 },
    ]);
    expect(at(11).module).toEqual({
      module: 'maze',
      params: { variant: 'network', room: 11, keys: 3, encounters: ['Chefe'], encounterChance: 1 },
      onWin: exit,
      onLose: [{ do: 'retry' }],
      outcomes: {
        [mazeOutcomeName('encounter', 'Chefe')]: [{ do: 'call', slide: 'r.s14' }],
        'portal-12_2': [{ do: 'goto', slide: 'r.s12' }],
      },
    });
    // portal para a PRÓPRIA sala (11.3) é teleporte: sem resultado; ! girado → ignore
    expect(at(12).module?.params?.['ignore']).toEqual([`r.s12/${ROOM.length + 5}`]);
    expect(Object.keys(at(12).module?.outcomes ?? {}).sort()).toEqual([
      'encounter-Chefe',
      'portal-11_1',
      'portal-13_1',
    ]);
    // cartão do modo história: texto de jogador, MESMO onWin, sem outcomes nem params
    expect(at(13).challenge).toEqual({ ...card, module: 'maze', onWin: exit, onLose: [{ do: 'retry' }] });
    // entradas: a prévia (avança para a sala) e o slide com goto para a sala gravam o início e zeram a volta
    const entry = [
      { do: 'setVar', name: 'maze_spawn', op: 'set', value: '1' },
      { do: 'setVar', name: 'maze_return', op: 'set', value: '[]' },
    ];
    expect(at(10).onEnter).toEqual(entry);
    expect(at(16).onEnter).toEqual(entry);
    expect(at(14).onEnter).toBeUndefined();
    // o portal 12.9 aponta para um $9 inexistente: aviso, nunca em silêncio
    expect(ctx.warnings.list.map((w) => w.message)).toEqual([
      expect.stringMatching(/portal "12\.9" do slide 13: a sala 12 não tem \$9/),
    ]);
    for (const s of draft.sections[0]?.slides ?? []) expect(validateSlide(s).ok).toBe(true);
    // idempotente: rodar de novo não duplica a entrada
    applyMazeStructure(draft, ctx);
    expect(at(10).onEnter).toEqual(entry);
  });

  it('sorteadas: setas gravam o destino → porta = cadeia de if (senão o mapa); encontros; música do mapa', () => {
    const profile = profileWith({
      mazes: [{ chapter: 's', variant: 'random', rooms: [30, 31], encounterChance: 0.5, card }],
    });
    const arrow = (dest: string): SceneObject =>
      ({
        id: `s.s${dest}/9`,
        name: 'Seta',
        kind: 'shape',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        on: {
          click: [
            { do: 'setVar', name: 'maze_dest', op: 'set', value: JSON.stringify(`s.s${dest}`) },
            { do: 'setVar', name: 'maze_return', op: 'set', value: '[]' },
            { do: 'randomGoto', slides: ['s.s30', 's.s31'] },
          ],
        },
      }) as SceneObject;
    const { draft, ctx } = mazeDraft(
      [
        {
          id: 's',
          slides: [
            { index: 20, objects: [arrow('21')], bgm: { track: 'mapa' } },
            { index: 21, objects: [arrow('20')] },
            { index: 30, names: [...ROOM, '*', 'Porta'] },
            { index: 31, names: [...ROOM, 'Porta'], bgm: null },
            { index: 40, challenge: encounterBattle('Guarda', 's.s39') },
          ],
        },
      ],
      profile,
    );
    const stats = applyMazeStructure(draft, ctx);
    expect(stats).toEqual([
      { chapter: 's', variant: 'random', rooms: 2, keys: 0, battles: 1, portals: 0, entries: 0, dests: 2 },
    ]);
    const room = draft.sections[0]?.slides.find((s) => s.id === 's.s30') as Slide;
    const door: Action[] = [
      {
        do: 'if',
        cond: 'maze_dest == "s.s21"',
        then: [{ do: 'goto', slide: 's.s21' }],
        else: [
          {
            do: 'if',
            cond: 'maze_dest == "s.s20"',
            then: [{ do: 'goto', slide: 's.s20' }],
            else: [{ do: 'goto', slide: 's.s20' }],
          },
        ],
      },
    ];
    expect(room.module).toEqual({
      module: 'maze',
      params: { variant: 'random', encounters: ['Guarda'], encounterChance: 0.5 },
      onWin: door,
      onLose: [{ do: 'retry' }],
      outcomes: { 'encounter-Guarda': [{ do: 'call', slide: 's.s39' }] },
    });
    expect(room.challenge).toEqual({ ...card, module: 'maze', onWin: door, onLose: [{ do: 'retry' }] });
    expect(room.bgm).toEqual({ track: 'mapa' }); // sem bgm: a música do mapa (a 1ª seta)
    const room31 = draft.sections[0]?.slides.find((s) => s.id === 's.s31') as Slide;
    expect(room31.bgm).toBeNull(); // silêncio explícito fica
    // nenhuma ação `challenge` do labirinto: tudo navega pela porta/resultados
    let challenges = 0;
    for (const s of draft.sections[0]?.slides ?? [])
      forEachAction(s, (a) => {
        if (a.do === 'challenge') challenges++;
      });
    expect(challenges).toBe(0);
    expect(ctx.warnings.list).toEqual([]);
  });

  it('nada some em silêncio: posição sem convenção de sala, nenhuma sala, sem seta, capítulo fora da importação', () => {
    const profile = profileWith({
      mazes: [
        { chapter: 'r', variant: 'network', rooms: [11, 12], encounterChance: 1, card },
        { chapter: 'r', variant: 'random', rooms: [11, 11], encounterChance: 0.5, card },
        { chapter: 'fora', variant: 'random', rooms: [1, 2], encounterChance: 0.5, card },
      ],
    });
    const { draft, ctx } = mazeDraft(
      [
        {
          id: 'r',
          slides: [
            { index: 11, names: [...ROOM, '*'], challenge: mazeChallenge(exit) },
            { index: 12, names: ['Galera'] },
          ],
        },
      ],
      profile,
    );
    const stats = applyMazeStructure(draft, ctx);
    expect(stats.map((s) => s.variant)).toEqual(['network']); // a sorteada sem seta não é aplicada
    expect(ctx.warnings.list.map((w) => `${w.code} ${w.message}`)).toEqual([
      expect.stringMatching(/badParameter mazes\.r: slide 12 não é sala/),
      expect.stringMatching(/badParameter mazes\.r: salas com encontro "\*" sem batalha/),
      expect.stringMatching(/badParameter mazes\.r: salas com encontro "\*" sem batalha/),
      expect.stringMatching(/badParameter mazes\.r: nenhuma seta sorteia as salas/),
    ]);
  });

  it('parsePortal e nomes de resultado (os do módulo: `N.M`, `portal-N_M`, `encounter-<x>`)', () => {
    expect(parsePortal(' 12.3 ')).toEqual({ room: 12, spawn: 3 });
    expect(parsePortal('12.3.1')).toBeNull();
    expect(parsePortal('A12.3')).toBeNull();
    expect(mazeOutcomeName('portal', '12.3')).toBe('portal-12_3');
    expect(mazeOutcomeName('encounter', 'Um nome')).toBe('encounter-Um_nome');
  });
});
