/**
 * IMPORTER-LOGIC (T05): ações, regras de perfil (macros e shapes), tratadores, parâmetros.
 * XML SINTÉTICO via `test/support/context.ts` (nada de conteúdo real dos jogos).
 */
import {
  emptyProject,
  validateSlide,
  type Action,
  type MacroRuleProfile,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyMacroRules,
  applyProfileParams,
  applyShapeRules,
  convertHyperlink,
  expandTemplate,
  loadBuiltinProfile,
  slideShapes,
  type ImportContext,
  type ProjectDraft,
  type ShapeInfo,
  type SlideContext,
} from '../src/index.ts';
import { hasProfile, loadProfile, loadSyntheticProfile } from './fixtures/profiles/index.ts';
import { fakeImportContext, fakeShapeContext, fakeSlideContext, slideXml } from './support/context.ts';

// ---------------------------------------------------------------------------
// XML e objetos sintéticos
// ---------------------------------------------------------------------------

interface ShapeOpts {
  macro?: string;
  hover?: string;
  action?: string;
  rid?: string;
  text?: string;
  x?: number;
  y?: number;
}

const EMU = 12700;
function sp(id: number, name: string, o: ShapeOpts = {}): string {
  const link = o.macro
    ? `<a:hlinkClick r:id="" action="ppaction://macro?name=${o.macro}"/>`
    : o.action
      ? `<a:hlinkClick r:id="${o.rid ?? ''}" action="${o.action}"/>`
      : o.rid
        ? `<a:hlinkClick r:id="${o.rid}"/>`
        : '';
  const hover = o.hover ? `<a:hlinkHover r:id="" action="ppaction://macro?name=${o.hover}"/>` : '';
  const tx = o.text !== undefined ? `<p:txBody><a:bodyPr/><a:p><a:r><a:t>${o.text}</a:t></a:r></a:p></p:txBody>` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${link}${hover}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${(o.x ?? 0) * EMU}" y="${(o.y ?? 0) * EMU}"/><a:ext cx="${10 * EMU}" cy="${10 * EMU}"/></a:xfrm></p:spPr>${tx}</p:sp>`;
}
function grp(id: number, name: string, inner: string): string {
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:grpSp>`;
}

/** Objeto convertido mínimo (o que o IMPORTER-CORE produziria) para os testes de regras. */
function obj(
  sctx: SlideContext,
  id: number,
  name: string,
  o: { text?: string; x?: number; y?: number; click?: Action[]; children?: SceneObject[] } = {},
): SceneObject {
  const base = { id: sctx.objectId(id), name, x: o.x ?? 0, y: o.y ?? 0, w: 10, h: 10, origin: { shapeId: id, name } };
  if (o.children) return { ...base, kind: 'group', children: o.children };
  return {
    ...base,
    kind: 'shape',
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    ...(o.click ? { on: { click: o.click } } : {}),
    ...(o.text !== undefined
      ? {
          text: {
            insets: { l: 0, t: 0, r: 0, b: 0 },
            anchor: 't',
            wrap: true,
            autofit: 'none',
            paragraphs: [{ runs: [{ text: o.text }] }],
          },
        }
      : {}),
  } as SceneObject;
}

function slideOf(sctx: SlideContext, objects: SceneObject[]): Slide {
  return { id: sctx.slideId, hidden: false, background: { type: 'none' }, objects, advance: { onClick: false } };
}

function info(sctx: SlideContext, id: number): ShapeInfo {
  const s = slideShapes(sctx).find((x) => x.info.shapeId === id);
  if (!s) throw new Error(`shape ${id} inexistente`);
  return s.info;
}

/** Converte os hyperlinks de clique de todos os shapes do XML (como o IMPORTER-CORE faria). */
function clickActions(sctx: SlideContext): Map<number, Action[] | undefined> {
  const out = new Map<number, Action[] | undefined>();
  for (const s of slideShapes(sctx))
    if (s.hlinkClick)
      out.set(s.info.shapeId, convertHyperlink(s.hlinkClick, 'click', s.info, fakeShapeContext(sctx, s.ancestors)));
  return out;
}

const SLIDES = [
  { index: 1, sldId: 256, hidden: true },
  { index: 2, sldId: 257 },
  { index: 3, sldId: 258 },
  { index: 4, sldId: 259, hidden: true },
  { index: 5, sldId: 260, hidden: true },
  { index: 123, sldId: 999, hidden: true },
  { index: 9, sldId: 270 },
  { index: 11, sldId: 272 },
];

async function sub(
  inner: string,
  o: {
    chapter?: string;
    index?: number;
    sldId?: number;
    procs?: string[];
    ctx?: ImportContext;
    extra?: string;
    rels?: { id: string; type: string; target: string; external?: boolean }[];
  } = {},
): Promise<SlideContext> {
  const index = o.index ?? 10;
  return fakeSlideContext({
    xml: slideXml(inner, o.extra ?? ''),
    chapter: o.chapter ?? 'ep1',
    index,
    sldId: o.sldId ?? 271,
    otherSlides: SLIDES.filter((s) => s.index !== index),
    // perfil SINTÉTICO com os mesmos mecanismos do perfil do SUB (PLANO_F7 L1: o do jogo mora em local/profiles)
    ctx: o.ctx ?? fakeImportContext({ profile: loadSyntheticProfile('serie') }),
    ...(o.procs ? { vbaProcedures: o.procs } : {}),
    ...(o.rels ? { rels: o.rels } : {}),
  });
}

const PROCS = [
  'PassarDlg',
  'PassarSld',
  'Pause',
  'Despausar',
  'Assassinar',
  'ChecarSeMorreu',
  'Salvar',
  'EscolherCarta',
];

// ---------------------------------------------------------------------------

describe('regras de macro (perfil sintético serie)', () => {
  it('PassarDlg com grupo "123" → goto do sldId do slide 123 (contando ocultos), avanço', async () => {
    const sctx = await sub(grp(5, '123', sp(6, 'Seta', { macro: 'PassarDlg' })), { procs: PROCS });
    const r = applyMacroRules('PassarDlg', 'click', info(sctx, 6), fakeShapeContext(sctx, [info(sctx, 5)]));
    expect(r).toMatchObject({ rule: 'dlg-num', resolved: true, category: 'nav', advance: true, existsInVba: true });
    expect(r.actions).toEqual([{ do: 'goto', slide: 'ep1.s999' }]);
    expect(sctx.file.ctx.macros.list()).toMatchObject([
      {
        macro: 'PassarDlg',
        chapter: 'ep1',
        trigger: 'click',
        count: 1,
        resolved: 1,
        rules: ['dlg-num'],
        category: 'nav',
        existsInVba: true,
      },
    ]);
  });

  it('macro inexistente no VBA (Slide2.PassarCarta, hover) → sem ação + action.macroMissing + UnresolvedRef', async () => {
    const sctx = await sub(sp(7, 'Fundo', { hover: 'Slide2.PassarCarta' }), { procs: PROCS });
    const s = slideShapes(sctx)[0];
    const a = convertHyperlink(s?.hlinkHover as never, 'hover', info(sctx, 7), fakeShapeContext(sctx));
    expect(a).toBeUndefined();
    const ctx = sctx.file.ctx;
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['action.macroMissing']);
    expect(ctx.unresolved[0]).toMatchObject({ kind: 'macro', macro: 'Slide2.PassarCarta', slideId: 'ep1.s271' });
    expect(ctx.macros.list()[0]).toMatchObject({ category: 'drop', existsInVba: false, resolved: 0 });
  });

  it('macro sem regra → unsupported + action.macroUnresolved; VBA desconhecido não acusa link morto', async () => {
    const sctx = await sub(sp(7, 'X', { macro: 'MacroNova' }));
    expect(clickActions(sctx).get(7)).toEqual([
      { do: 'unsupported', macro: 'MacroNova', reason: 'sem regra no perfil' },
    ]);
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toEqual(['action.macroUnresolved']);
    expect(sctx.file.ctx.macros.list()[0]).toMatchObject({ category: 'unknown', existsInVba: true });
  });

  it('regra por capítulo e por módulo (Slide215.Save só no perfil genérico)', async () => {
    // W19 (PPTX-09/13): as regras do JANTAR no perfil genérico valem só no JANTAR — o arquivo com a marca dele
    // (`params.projectMarks.jantar`: o VBA com Slide215.Save/Continuar/NovoJogo), com qualquer ID de projeto
    const ctx = fakeImportContext({ profile: loadBuiltinProfile('generic'), projectId: 'jantar-versao-final' });
    const sctx = await sub(sp(3, 'Salvar', { macro: 'Slide215.Save' }) + sp(4, 'Y', { macro: 'Outro.Save' }), {
      ctx,
      chapter: 'cap1',
      procs: ['Slide215.Save', 'Slide215.Continuar', 'Slide215.NovoJogo', 'Outro.Save'],
    });
    const acts = clickActions(sctx);
    expect(acts.get(3)).toEqual([{ do: 'save' }]);
    expect(acts.get(4)?.[0]).toMatchObject({ do: 'unsupported' });
  });

  it('PassarSld "3" no ep1 → game over (o game over do perfil sintético é o slide 3); "Imagem 4" → sem ação + action.badParameter (DECISOES #10)', async () => {
    const sctx = await sub(sp(2, '3', { macro: 'PassarSld' }) + sp(3, 'Imagem 4', { macro: 'PassarSld' }), {
      procs: PROCS,
    });
    const acts = clickActions(sctx);
    expect(acts.get(2)).toEqual([{ do: 'gameOver', slide: 'ep1.s258' }]);
    expect(acts.get(3)).toBeUndefined();
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toEqual(['action.badParameter']);
    // MacroUsage agrega por macro: 2 usos de PassarSld, ambos resolvidos, por duas regras.
    expect(sctx.file.ctx.macros.list()).toMatchObject([
      { macro: 'PassarSld', count: 2, resolved: 2, rules: ['sld-gameover-ep1', 'sld-nome-invalido'] },
    ]);
  });

  it('módulo não portado (EscolherCarta) → unsupported, categoria module, pendente', async () => {
    const sctx = await sub(sp(2, 'Carta1', { macro: 'EscolherCarta', text: 'Rei' }), { procs: PROCS });
    expect(clickActions(sctx).get(2)?.[0]).toMatchObject({ do: 'unsupported', macro: 'EscolherCarta' });
    expect(sctx.file.ctx.macros.list()[0]).toMatchObject({ category: 'module', resolved: 0 });
  });

  it('PassarDlg fora de grupo usa o destino da peça PassarSld irmã (ep1 771–858)', async () => {
    const sctx = await sub(
      sp(2, 'Next', { macro: 'PassarSld' }) + sp(3, 'Triângulo isósceles 45', { macro: 'PassarDlg' }),
      { procs: PROCS },
    );
    expect(clickActions(sctx).get(3)).toEqual([{ do: 'next' }]);
    const sctx2 = await sub(sp(2, '9', { macro: 'PassarSld' }) + sp(3, 'Tri', { macro: 'PassarDlg' }), {
      procs: PROCS,
    });
    expect(clickActions(sctx2).get(3)).toEqual([{ do: 'goto', slide: 'ep1.s270' }]);
  });

  it('assassinar: identity <capítulo>:<nome> nos slides listados via defer + hide {identity} + goto', async () => {
    const sctx = await sub(sp(2, 'A12.11.9', { macro: 'Assassinar' }), { procs: PROCS });
    expect(clickActions(sctx).get(2)).toEqual([
      { do: 'hide', targets: [{ identity: 'ep1:A12' }] },
      { do: 'goto', slide: 'ep1.s272' },
    ]);
    const ctx = sctx.file.ctx;
    expect(ctx.deferred.map((d) => d.label)).toEqual(['assassinar: identity ep1:A12']);
    // Rascunho com o slide 9 (sldId 270) contendo o shape "A12".
    const target: Slide = {
      id: 'ep1.s270',
      hidden: false,
      background: { type: 'none' },
      advance: { onClick: false },
      objects: [],
    };
    target.objects.push({ id: 'ep1.s270/4', name: 'A12', kind: 'hotspot', x: 0, y: 0, w: 1, h: 1 });
    const draft: ProjectDraft = {
      project: emptyProject('t', 'T', 'ep1', 'ep1.s270'),
      sections: [{ format: 'novelo/1', chapter: 'ep1', section: 'main', slides: [target] }],
    };
    for (const d of ctx.deferred) d.pass(draft, ctx);
    expect(target.objects[0]?.identity).toBe('ep1:A12');
  });

  it('checarSeMorreu → if !visible(identidade) then goto morto else goto vivo', async () => {
    const sctx = await sub(sp(2, '9.A12.11', { macro: 'ChecarSeMorreu' }), { procs: PROCS });
    expect(clickActions(sctx).get(2)).toEqual([
      {
        do: 'if',
        cond: '!visible("ep1:A12")',
        then: [{ do: 'goto', slide: 'ep1.s270' }],
        else: [{ do: 'goto', slide: 'ep1.s272' }],
      },
    ]);
  });

  it('assassinar com slide inexistente → unsupported + action.deadLink + UnresolvedRef', async () => {
    const sctx = await sub(sp(2, 'A12.11.4444', { macro: 'Assassinar' }), { procs: PROCS });
    expect(clickActions(sctx).get(2)?.[0]).toMatchObject({ do: 'unsupported' });
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toEqual(['action.deadLink']);
    expect(sctx.file.ctx.unresolved[0]?.kind).toBe('slide');
  });
});

describe('templates (FORMATO §11.1 + extensões)', () => {
  const env = async (index = 10) => {
    const sctx = await sub(sp(1, 'TP', { text: '9' }) + sp(2, 'Botao', { text: 'A' }), { index });
    const shape = info(sctx, 2);
    return {
      captures: ['x.123', 'x', '123'],
      shape,
      slide: sctx,
      textOf: (n: string) => slideShapes(sctx).find((s) => s.info.name === n)?.info.text,
      objectIdOf: (n: string) => slideShapes(sctx).find((s) => s.info.name === n)?.info.objectId,
      slideIdByIndex: (n: number) => sctx.file.slideIdByIndex(n),
    };
  };

  it('$slide(N) por captura (contando ocultos), #literal, relativo e text:Nome', async () => {
    const e = await env();
    expect(expandTemplate({ do: 'goto', slide: '$slide(2)' }, e)).toEqual({ do: 'goto', slide: 'ep1.s999' });
    expect(expandTemplate({ do: 'goto', slide: '$slide(#4)' }, e)).toEqual({ do: 'goto', slide: 'ep1.s259' });
    expect(expandTemplate({ do: 'goto', slide: '$slide(+1)' }, e)).toEqual({ do: 'goto', slide: 'ep1.s272' });
    expect(expandTemplate({ do: 'goto', slide: '$slide(-1)' }, e)).toEqual({ do: 'goto', slide: 'ep1.s270' });
    expect(expandTemplate({ do: 'goto', slide: '$slide(text:TP)' }, e)).toEqual({ do: 'goto', slide: 'ep1.s270' });
  });

  it('$num, $text, $id, $shapeName, $shapeText, $chapter; valor substituído não é reprocessado', async () => {
    const e = await env();
    expect(expandTemplate({ do: 'wait', ms: '$num(2)' }, e)).toEqual({ do: 'wait', ms: 123 });
    expect(expandTemplate({ do: 'setText', target: '$id(TP)', text: '$text(TP)$shapeText $shapeName' }, e)).toEqual({
      do: 'setText',
      target: 'ep1.s271/1',
      text: '9A Botao',
    });
    const e2 = { ...e, captures: ['$1', '$2'] };
    expect(expandTemplate({ do: 'message', text: '$1-$chapter' }, e2)).toEqual({ do: 'message', text: '$2-ep1' });
  });

  it('template inválido → erro (slide inexistente = deadLink; captura ausente; ação inválida)', async () => {
    const e = await env();
    expect(expandTemplate({ do: 'goto', slide: '$slide(#77)' }, e)).toMatchObject({ code: 'action.deadLink' });
    expect(expandTemplate({ do: 'goto', slide: '$slide(9)' }, e)).toMatchObject({ code: 'action.badParameter' });
    expect(expandTemplate({ do: 'goto', slide: '$text(Inexistente)' }, e)).toHaveProperty('error');
    expect(expandTemplate({ do: 'setVar', name: 'x', op: 'set', value: 'funcaoInexistente(1)' }, e)).toHaveProperty(
      'error',
    );
  });
});

describe('hyperlinks nativos', () => {
  it('saltos, sldjump, URL, externo e mídia (gatilho de sequência interativa → descartado)', async () => {
    const timing = `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="6"/></p:tgtEl></p:cond></p:stCondLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
    const sctx = await sub(
      sp(2, 'A', { action: 'ppaction://hlinkshowjump?jump=nextslide' }) +
        sp(3, 'B', { action: 'ppaction://hlinkshowjump?jump=lastslideviewed' }) +
        sp(4, 'C', { action: 'ppaction://hlinksldjump', rid: 'rId5' }) +
        sp(5, 'D', { rid: 'rId6' }) +
        sp(6, 'Midia', { action: 'ppaction://media' }) +
        sp(7, 'Midia2', { action: 'ppaction://media' }) +
        sp(8, 'E', { action: 'ppaction://program', rid: 'rId7' }) +
        sp(9, 'F', { action: 'ppaction://hlinksldjump', rid: 'rId8' }),
      {
        extra: timing,
        rels: [
          { id: 'rId5', type: 'slide', target: 'ppt/slides/slide9.xml' },
          { id: 'rId6', type: 'hyperlink', target: 'https://exemplo.org/x', external: true },
          { id: 'rId7', type: 'hyperlink', target: 'file:///C:/x.exe', external: true },
          { id: 'rId8', type: 'slide', target: 'ppt/slides/slide404.xml' },
        ],
      },
    );
    const acts = clickActions(sctx);
    expect(acts.get(2)).toEqual([{ do: 'next' }]);
    expect(acts.get(3)).toEqual([{ do: 'lastViewed' }]);
    expect(acts.get(4)).toEqual([{ do: 'goto', slide: 'ep1.s270' }]);
    expect(acts.get(5)).toEqual([{ do: 'url', href: 'https://exemplo.org/x' }]);
    expect(acts.get(6)).toBeUndefined();
    expect(acts.get(7)).toEqual([{ do: 'media', target: 'ep1.s271/7', op: 'toggle' }]);
    expect(acts.get(8)?.[0]).toMatchObject({ do: 'unsupported' });
    expect(acts.get(9)?.[0]).toMatchObject({ do: 'unsupported' });
    expect(sctx.file.ctx.warnings.list.map((w) => w.code).sort()).toEqual(
      ['action.deadLink', 'action.external', 'anim.triggerMediaDropped'].sort(),
    );
  });

  it('pseudo-macro jump:firstslide do perfil: "Voltar ao menu inicial" do game over → endShow (ep2/ep3)', async () => {
    const xml = sp(5, 'Retângulo 4', {
      action: 'ppaction://hlinkshowjump?jump=firstslide',
      text: 'Voltar ao menu inicial',
    });
    expect(clickActions(await sub(xml, { chapter: 'ep2' })).get(5)).toEqual([{ do: 'endShow' }]);
    expect(clickActions(await sub(xml, { chapter: 'ep1' })).get(5)).toEqual([{ do: 'first' }]);
  });
});

describe('applyShapeRules', () => {
  it('seta PassarDlg (advance) → slide tapAnywhere com tapActions; seta ui + advance-button; Pause (system) ui', async () => {
    const sctx = await sub(
      grp(5, 'Next', sp(6, 'Seta', { macro: 'PassarDlg' }) + sp(7, 'Ponta', { macro: 'PassarDlg' })) +
        sp(8, 'Pausar', { macro: 'Pause' }) +
        sp(9, 'Outro', { macro: 'PassarSld' }) +
        sp(10, 'Mesmo', { macro: 'PassarSld' }),
      { procs: PROCS },
    );
    const a = clickActions(sctx);
    const slide = slideOf(sctx, [
      obj(sctx, 5, 'Next', {
        children: [obj(sctx, 6, 'Seta', { click: a.get(6) ?? [] }), obj(sctx, 7, 'Ponta', { click: a.get(7) ?? [] })],
      }),
      obj(sctx, 8, 'Pausar', { click: a.get(8) ?? [] }),
      obj(sctx, 9, 'Outro', { click: [{ do: 'goto', slide: 'ep1.s258' }] }),
      obj(sctx, 10, 'Mesmo', { click: [{ do: 'next' }] }),
    ]);
    const out = applyShapeRules(slide, sctx.file.ctx.options.profile.shapes, sctx);
    expect(out.advance).toEqual({ onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(out.kind).toBe('dialogue'); // informativo; um tipo dado por regra/parâmetro não é trocado
    const g = out.objects[0] as Extract<SceneObject, { kind: 'group' }>;
    expect(g.children.map((c) => [c.ui, c.tags])).toEqual([
      [true, ['advance-button']],
      [true, ['advance-button']],
    ]);
    expect(out.objects[1]?.ui).toBe(true); // pausa
    expect(out.objects[2]?.ui).toBe(true); // clique diferente do tapActions continua clicável
    expect(out.objects[3]?.ui).toBeUndefined(); // mesmo destino: tocar em qualquer lugar já faz
    expect(validateSlide(out).ok).toBe(true);
    expect(slide.advance.tapAnywhere).toBeUndefined(); // não muta a entrada
  });

  it('trava Dial com texto: PassarSld não vira ui (desligado no original); Dial e Timer removidos', async () => {
    const sctx = await sub(
      grp(5, 'Next', sp(6, 'Seta', { macro: 'PassarDlg' })) +
        sp(9, '9', { macro: 'PassarSld' }) +
        sp(11, 'Dial', { text: 'D' }) +
        sp(12, 'Timer', { text: '1,5' }),
      { procs: PROCS },
    );
    const a = clickActions(sctx);
    const slide = slideOf(sctx, [
      obj(sctx, 5, 'Next', { children: [obj(sctx, 6, 'Seta', { click: a.get(6) ?? [] })] }),
      obj(sctx, 9, '9', { click: a.get(9) ?? [] }),
      obj(sctx, 11, 'Dial', { text: 'D' }),
      obj(sctx, 12, 'Timer', { text: '1,5' }),
    ]);
    slide.timeline = {
      main: [
        {
          trigger: 'auto',
          effects: [{ target: { object: sctx.objectId(11) }, class: 'entr', start: 'with', delay: 0, behaviors: [] }],
        },
      ],
    };
    const out = applyShapeRules(slide, sctx.file.ctx.options.profile.shapes, sctx);
    expect(out.kind).toBe('dialogue');
    expect(out.objects.map((o) => o.name)).toEqual(['Next', '9']);
    expect(out.objects[1]?.ui).toBeUndefined();
    expect(out.timeline).toBeUndefined(); // efeito do Dial removido junto
    expect(sctx.file.ctx.warnings.list.filter((w) => w.code === 'cleanup.removed')).toHaveLength(2);
  });

  it('setas de fala com destinos diferentes → sem promoção + aviso', async () => {
    const sctx = await sub(
      grp(5, 'Next', sp(6, 'S', { macro: 'PassarDlg' })) + grp(7, '9', sp(8, 'T', { macro: 'PassarDlg' })),
      { procs: PROCS },
    );
    const a = clickActions(sctx);
    const slide = slideOf(sctx, [
      obj(sctx, 5, 'Next', { children: [obj(sctx, 6, 'S', { click: a.get(6) ?? [] })] }),
      obj(sctx, 7, '9', { children: [obj(sctx, 8, 'T', { click: a.get(8) ?? [] })] }),
    ]);
    const out = applyShapeRules(slide, [], sctx);
    expect(out.advance.tapAnywhere).toBeUndefined();
    expect(sctx.file.ctx.warnings.list.at(-1)?.message).toMatch(/destinos diferentes/);
  });

  it('marcador de batalha: desafio com recompensa da tabela, derrota → game over, checkpoint na introdução; BattleMusic → bgm', async () => {
    const sctx = await sub(
      sp(2, 'Inimigo', { text: 'InimigoTeste' }) + sp(3, 'Vitória') + sp(4, 'BattleMusic', { text: 'FaixaTeste' }),
      { index: 11, sldId: 272 },
    );
    const slide = slideOf(sctx, [
      obj(sctx, 2, 'Inimigo', { text: 'InimigoTeste' }),
      obj(sctx, 3, 'Vitória'),
      obj(sctx, 4, 'BattleMusic', { text: 'FaixaTeste' }),
    ]);
    const out = applyShapeRules(slide, sctx.file.ctx.options.profile.shapes, sctx);
    expect(out.kind).toBe('minigame');
    expect(out.tags).toEqual(['battle-intro', 'battle']);
    expect(out.bgm).toEqual({ track: 'FaixaTeste' });
    expect(out.challenge).toEqual({
      title: 'Duelo: InimigoTeste',
      module: 'battle',
      params: { enemy: 'InimigoTeste' },
      onWin: [
        { do: 'setVar', name: 'Moedas', op: 'add', value: 'table("monstros", "InimigoTeste", "reward")' },
        { do: 'next' },
      ],
      onLose: [{ do: 'gameOver', slide: 'ep1.s258' }],
      checkpoint: 'ep1.s270',
    });
    expect(out.objects.map((o) => [o.name, o.hidden])).toEqual([['Vitória', true]]);
  });

  it('aventura: escolhas em ORDEM VISUAL, enabledWhen com Rota, Caixa → fala, TP sobrescreve tapActions', async () => {
    // perfil SINTÉTICO com as convenções por nome de shape do Salve (PLANO_F7 L1)
    const ctx = fakeImportContext({ profile: loadSyntheticProfile('aventura') });
    const sctx = await sub(
      sp(2, 'Escolha', { text: 'Z' }) +
        sp(3, '#3.9.1.3', { text: 'de baixo', y: 300 }) +
        sp(4, '#2.11.0', { text: 'do meio', y: 200 }) +
        sp(5, '#1.9.0', { text: 'de cima', y: 100 }),
      { ctx, chapter: 'aventura' },
    );
    const slide = slideOf(sctx, [
      obj(sctx, 2, 'Escolha', { text: 'Z' }),
      obj(sctx, 3, '#3.9.1.3', { text: 'de baixo', y: 300 }),
      obj(sctx, 4, '#2.11.0', { text: 'do meio', y: 200 }),
      obj(sctx, 5, '#1.9.0', { text: 'de cima', y: 100 }),
    ]);
    const out = applyShapeRules(slide, ctx.options.profile.shapes, sctx);
    expect(out.choices).toEqual({
      items: [sctx.objectId(5), sctx.objectId(4), sctx.objectId(3)],
      wrap: true,
      selectedFill: { type: 'solid', color: '#1E90FF' },
      disabledColor: '#777777',
    });
    const baixo = out.objects[1];
    expect(baixo?.enabledWhen).toBe('1 == 0 || Rota >= 3');
    expect(baixo?.on?.click).toEqual([
      { do: 'setVar', name: 'Rota', op: 'add', value: '1' },
      { do: 'goto', slide: 'aventura.s270' },
    ]);
    expect(out.objects[2]?.on?.click).toEqual([{ do: 'goto', slide: 'aventura.s272' }]);
    expect(out.objects.slice(1).every((o) => o.ui && o.tags?.includes('choice'))).toBe(true);

    const sctx2 = await sub(sp(2, 'Caixa', { text: 'Z' }) + sp(3, 'TP', { text: '9' }), { ctx, chapter: 'aventura' });
    const out2 = applyShapeRules(
      slideOf(sctx2, [obj(sctx2, 2, 'Caixa', { text: 'Z' }), obj(sctx2, 3, 'TP', { text: '9' })]),
      ctx.options.profile.shapes,
      sctx2,
    );
    expect(out2.kind).toBe('dialogue');
    expect(out2.advance).toEqual({
      onClick: false,
      tapAnywhere: true,
      tapActions: [{ do: 'goto', slide: 'aventura.s270' }],
    });
    expect(out2.objects.map((o) => o.name)).toEqual(['Caixa']);
  });

  it('params.slides (Select Case CurrentSlide): onEnter, hide, remove, windowsOnly, click e menu nomeado', async () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [],
      shapes: [{ id: 'ident', name: '^Gato$', objectIdentity: '$chapter:$shapeName' }],
      params: {
        slides: {
          ep1: {
            '10': {
              kind: 'system',
              onEnter: [{ do: 'goto', slide: '$slide(#9)' }],
              hide: ['^Fundo$'],
              remove: ['^\\$clone$'],
              windowsOnly: ['^Janela$'],
              click: { Novo: [{ do: 'goto', slide: '$slide(#2)' }] },
              choices: { items: ['Novo', 'Fundo'], initial: 1, selectedColor: '#112233' },
            },
          },
        },
      },
    };
    const ctx = fakeImportContext({ profile });
    const sctx = await sub(sp(2, 'Fundo') + sp(3, '$clone') + sp(4, 'Janela') + sp(5, 'Novo') + sp(6, 'Gato'), { ctx });
    const out = applyShapeRules(
      slideOf(sctx, [
        obj(sctx, 2, 'Fundo'),
        obj(sctx, 3, '$clone'),
        obj(sctx, 4, 'Janela'),
        obj(sctx, 5, 'Novo'),
        obj(sctx, 6, 'Gato'),
      ]),
      profile.shapes,
      sctx,
    );
    expect(out.kind).toBe('system');
    expect(out.onEnter).toEqual([{ do: 'goto', slide: 'ep1.s270' }]);
    expect(out.objects.map((o) => [o.name, o.hidden ?? false])).toEqual([
      ['Fundo', true],
      ['Janela', true],
      ['Novo', false],
      ['Gato', false],
    ]);
    expect(out.objects[2]?.on?.click).toEqual([{ do: 'goto', slide: 'ep1.s257' }]);
    expect(out.objects[3]?.identity).toBe('ep1:Gato');
    expect(out.choices).toEqual({
      items: [sctx.objectId(5), sctx.objectId(2)],
      wrap: true,
      initial: 1,
      selectedFill: { type: 'solid', color: '#112233' },
    });
    expect(ctx.warnings.list.map((w) => w.code)).toContain('action.windowsOnly');
  });

  it('params.slides: dropClick tira o clique acidental (sem virar ui/seta); touchStartZone → Slide.touch.startZone', async () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [
        { id: 'restart', macro: 'Reiniciar', actions: [{ do: 'goto', slide: '$slide(#9)' }], category: 'module' },
        { id: 'next', macro: 'Seguir', actions: [{ do: 'next' }], category: 'nav', advance: true },
      ],
      shapes: [],
      params: {
        slides: {
          ep1: {
            '10': { dropClick: ['^Barco$'], touchStartZone: ['^Entrada$'], note: 'decisão do autor' },
            '11': { touchStartZone: ['^A$', '^B$'] },
            '9': { touchStartZone: ['^Nada$'] },
          },
        },
      },
    };
    const procs = ['Reiniciar', 'Seguir'];
    const ctx = fakeImportContext({ profile });
    const sctx = await sub(
      sp(2, 'Barco', { macro: 'Reiniciar' }) + sp(3, 'Entrada') + grp(4, 'Next', sp(5, 'Seta', { macro: 'Seguir' })),
      { ctx, procs },
    );
    const links = clickActions(sctx);
    const out = applyShapeRules(
      slideOf(sctx, [
        obj(sctx, 2, 'Barco', { click: links.get(2) as Action[] }),
        obj(sctx, 3, 'Entrada'),
        obj(sctx, 4, 'Next', { children: [obj(sctx, 5, 'Seta', { click: links.get(5) as Action[] })] }),
      ]),
      profile.shapes,
      sctx,
    );
    // O slide virou tocar-em-qualquer-lugar pela seta; o barco ficou sem clique e NÃO é ui.
    expect(out.advance).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(out.objects[0]?.on).toBeUndefined();
    expect(out.objects[0]?.ui).toBeUndefined();
    expect(out.touch).toEqual({ startZone: sctx.objectId(3) });
    expect(validateSlide(out).ok).toBe(true);
    // Descarte por decisão do perfil tem código próprio (não é limpeza de shape técnico).
    const w = ctx.warnings.list.find((x) => x.code === 'action.dropped');
    expect(w).toMatchObject({ severity: 'info', shapeName: 'Barco', objectId: sctx.objectId(2) });
    expect(w?.message).toContain('clique de "Barco" removido (decisão do autor)');
    expect(ctx.warnings.list.filter((x) => x.code === 'cleanup.removed')).toEqual([]);

    // Vários objetos → lista; nenhum objeto → aviso.
    const s11 = await sub(sp(2, 'A') + sp(3, 'B'), { ctx, procs, index: 11, sldId: 272 });
    const o11 = applyShapeRules(slideOf(s11, [obj(s11, 2, 'A'), obj(s11, 3, 'B')]), [], s11);
    expect(o11.touch).toEqual({ startZone: [s11.objectId(2), s11.objectId(3)] });
    const s9 = await sub(sp(2, 'A'), { ctx, procs, index: 9, sldId: 270 });
    expect(applyShapeRules(slideOf(s9, [obj(s9, 2, 'A')]), [], s9).touch).toBeUndefined();
    expect(ctx.warnings.list.some((x) => x.code === 'action.badParameter' && /touchStartZone/.test(x.message))).toBe(
      true,
    );
  });

  it('params.slides: touchStartZone como retângulo em pt (nenhum shape marca a entrada); retângulo inválido → aviso', async () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [],
      shapes: [],
      params: {
        slides: {
          ep1: {
            '10': { touchStartZone: { x: 700, y: 70, w: 80, h: 75 } },
            '11': { touchStartZone: { x: 1, y: 2, w: 0, h: 5 } },
          },
        },
      },
    };
    const ctx = fakeImportContext({ profile });
    const s10 = await sub(sp(2, 'Parede'), { ctx });
    const o10 = applyShapeRules(slideOf(s10, [obj(s10, 2, 'Parede')]), [], s10);
    expect(o10.touch).toEqual({ startZone: { x: 700, y: 70, w: 80, h: 75 } });
    expect(validateSlide(o10).ok).toBe(true);
    const s11 = await sub(sp(2, 'Parede'), { ctx, index: 11, sldId: 272 });
    expect(applyShapeRules(slideOf(s11, [obj(s11, 2, 'Parede')]), [], s11).touch).toBeUndefined();
    expect(ctx.warnings.list.map((w) => [w.code, /retângulo inválido/.test(w.message)])).toEqual([
      ['action.badParameter', true],
    ]);
  });

  it('removeObjects: poda a timeline com pruneTimeline (grupo click vazio FICA: é um passo do auto-avanço) e conta o que saiu', async () => {
    const sctx = await sub(sp(2, 'Timer') + sp(3, 'Fala') + grp(4, 'Timer', sp(5, 'Filho')));
    const fx = (id: number) => ({
      target: { object: sctx.objectId(id) },
      class: 'entr' as const,
      start: 'with' as const,
      delay: 0,
      behaviors: [],
    });
    const slide = slideOf(sctx, [
      obj(sctx, 2, 'Timer'),
      obj(sctx, 3, 'Fala'),
      obj(sctx, 4, 'Timer', { children: [obj(sctx, 5, 'Filho')] }),
    ]);
    slide.timeline = {
      main: [
        { trigger: 'auto', effects: [fx(3), fx(2)] },
        { trigger: 'click', effects: [fx(2)] }, // só o Timer: o grupo fica VAZIO, mas fica
        { trigger: 'click', effects: [fx(5)] }, // filho do grupo removido
      ],
      build: { [sctx.objectId(2)]: { animBg: true } },
    };
    const out = applyShapeRules(slide, sctx.file.ctx.options.profile.shapes, sctx);
    expect(out.objects.map((o) => o.name)).toEqual(['Fala']);
    expect(out.timeline).toEqual({
      main: [
        { trigger: 'auto', effects: [fx(3)] },
        { trigger: 'click', effects: [] },
        { trigger: 'click', effects: [] },
      ],
    });
    const ws = sctx.file.ctx.warnings.list.filter((w) => w.code === 'cleanup.removed');
    expect(ws.map((w) => [w.objectId, w.data])).toEqual([
      [sctx.objectId(2), { timeline: { effects: 2, behaviors: 0, sequences: 0, build: 1 } }],
      [sctx.objectId(4), { timeline: { effects: 1, behaviors: 0, sequences: 0, build: 0 } }],
    ]);
    expect(validateSlide(out).ok).toBe(true);
    // Só um grupo AUTO que esvazia (sem click, interativa nem build) → a timeline some.
    const s2 = await sub(sp(2, 'Timer'));
    const o2 = applyShapeRules(
      {
        ...slideOf(s2, [obj(s2, 2, 'Timer')]),
        timeline: { main: [{ trigger: 'auto', effects: [{ ...fx(2), target: { object: s2.objectId(2) } }] }] },
      },
      s2.file.ctx.options.profile.shapes,
      s2,
    );
    expect(o2.timeline).toBeUndefined();
  });

  it('campo de texto ActiveX → variável <capítulo>_<nome>', async () => {
    const sctx = await sub(sp(2, 'TextBox2'), { chapter: 'ep3' });
    const slide = slideOf(sctx, [
      {
        id: sctx.objectId(2),
        name: 'TextBox2',
        kind: 'control',
        x: 0,
        y: 0,
        w: 1,
        h: 1,
        control: { type: 'textInput', variable: 'qualquer' },
      },
    ]);
    const out = applyShapeRules(slide, [], sctx);
    expect(out.objects[0]).toMatchObject({ control: { type: 'textInput', variable: 'ep3_TextBox2' } });
  });

  it('toVariable: shape vira variável declarada por defer + text.dataHidden', async () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [],
      shapes: [{ id: 'v', name: '^Pontos$', toVariable: { name: 'pontos', type: 'number' } }],
    };
    const ctx = fakeImportContext({ profile });
    const sctx = await sub(sp(2, 'Pontos', { text: '30' }), { ctx });
    const out = applyShapeRules(slideOf(sctx, [obj(sctx, 2, 'Pontos', { text: '30' })]), profile.shapes, sctx);
    expect(out.objects).toEqual([]);
    const draft: ProjectDraft = { project: emptyProject('t', 'T', 'ep1', 'ep1.s271'), sections: [] };
    for (const d of ctx.deferred) d.pass(draft, ctx);
    expect(draft.project.variables).toEqual([
      { name: 'pontos', type: 'number', initial: 30, scope: 'chapter', chapter: 'ep1', origin: 'Pontos (ep1.s271)' },
    ]);
    expect(ctx.warnings.list.map((w) => w.code)).toContain('text.dataHidden');
  });
});

describe('parâmetros do perfil (passo de projeto)', () => {
  function draftWith(chapters: { id: string; indexes: number[] }[]): ProjectDraft {
    const project = emptyProject('t', 'T', chapters[0]?.id ?? 'a', `${chapters[0]?.id}.s${chapters[0]?.indexes[0]}`);
    project.chapters = [];
    const sections = chapters.map((c) => {
      const slides: Slide[] = c.indexes.map((i) => ({
        id: `${c.id}.s${i}`,
        origin: { file: 'x.pptm', index: i, sldId: i },
        hidden: false,
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false },
      }));
      project.chapters.push({
        id: c.id,
        title: c.id,
        start: slides[0]?.id ?? '',
        sections: [{ id: 'main', title: 'main', file: `chapters/${c.id}/main.json`, slides: slides.map((s) => s.id) }],
      });
      return { format: 'novelo/1' as const, chapter: c.id, section: 'main', slides };
    });
    return { project, sections };
  }

  // O perfil REAL do SUB (lido de local/profiles; pula sem local/). O mesmo mecanismo com o perfil sintético:
  // test/fixtures/profiles/synthetic.test.ts ("serie no passo de projeto").
  it.skipIf(!hasProfile('subteste'))(
    'pauseSlideByChapter → Chapter.pauseSlide; gameOver → kind system; chapterKind; onEnd "*"; variáveis e módulos do perfil',
    () => {
      const ctx = fakeImportContext({ profile: loadProfile('subteste') });
      const draft = draftWith([
        { id: 'menu', indexes: [1, 2] },
        { id: 'ep1', indexes: [1, 4, 5, 6] },
      ]);
      applyProfileParams(draft, ctx);
      const [menu, ep1] = draft.project.chapters;
      expect(menu?.kind).toBe('launcher');
      expect(ep1?.pauseSlide).toBe('ep1.s4');
      expect(draft.sections[1]?.slides.find((s) => s.id === 'ep1.s5')?.kind).toBe('system');
      // G8: o estado do labirinto que atravessa slides/batalhas/saves é declarado (restoreSave descarta o resto).
      expect(draft.project.variables.map((v) => v.name)).toEqual([
        'Dinheiro',
        'Vida',
        'CasaAbandonada',
        'cards',
        'maze_spawn',
        'maze_keys',
        'maze_used',
        'maze_return',
        'maze_dest',
      ]);
      const decl = Object.fromEntries(draft.project.variables.map((v) => [v.name, v]));
      expect(decl['maze_spawn']).toMatchObject({ type: 'number', scope: 'series', initial: 1 });
      expect(decl['maze_keys']).toMatchObject({ type: 'list', scope: 'chapter', chapter: 'ep1', initial: [] });
      expect(decl['maze_used']).toMatchObject({ type: 'list', scope: 'chapter', chapter: 'ep1', initial: [] });
      expect(decl['maze_return']).toMatchObject({ type: 'list', scope: 'series', initial: [] });
      expect(decl['maze_dest']).toMatchObject({ type: 'string', scope: 'series', initial: '' });
      expect(draft.project.modules?.map((m) => m.id)).toEqual(['battle', 'maze', 'heli', 'bird', 'deck', 'shop']);
      // G8: a lista de inimigos saiu do config do labirinto (a chave `encounters` do módulo é a OPÇÃO do jogador)
      expect(draft.project.modules?.find((m) => m.id === 'maze')?.config).toEqual({ encounterChance: 0.5 });
      // G8: acelerador do Bird no PC (Shift; no toque não há — PLANO_F2 §4, pergunta 2)
      expect(draft.project.input?.bindings['boost']).toEqual({ keys: ['ShiftLeft', 'ShiftRight'], label: 'Acelerar' });
      expect(ctx.warnings.list).toEqual([]); // ep2/ep3 não estão no rascunho: nada a avisar
    },
  );

  it('onEnd "*" do perfil genérico vale para todos os capítulos', () => {
    const g = fakeImportContext({ profile: loadBuiltinProfile('generic') });
    const d = draftWith([{ id: 'cap1', indexes: [1] }]);
    applyProfileParams(d, g);
    expect(d.project.chapters[0]?.onEnd).toBe('loop');
  });

  it.skipIf(!hasProfile('salve'))('Project.input e a cirurgia do Salve (perfil real, de local/profiles)', () => {
    const s = fakeImportContext({ profile: loadProfile('salve') });
    const d2 = draftWith([{ id: 'salve', indexes: [1] }]);
    applyProfileParams(d2, s);
    expect(d2.project.input?.bindings['chart']).toEqual({ keys: ['KeyG'], label: 'Ficha', touchButton: true });
    // G8 (PLANO_F2 §0): a variante `original` é SÓ balanceamento — o índice −1 da cirurgia é bug (DECISOES #10)
    const surgery = d2.project.modules?.find((m) => m.id === 'surgery')?.config;
    expect(surgery?.['confirmWithoutSelection']).toBe('ignore');
    expect(surgery?.['original']).toBeUndefined();
  });
});
