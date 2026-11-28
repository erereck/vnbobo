/**
 * Perfis SINTÉTICOS (PLANO_F7 L1): TODA regra de macro e de shape dos perfis `serie` e `aventura` tem um caso aqui
 * (cobertura conferida), como a tabela do `logic-rules` faz para os perfis dos jogos — assim os MECANISMOS que os
 * perfis dos jogos usam (setas de fala por grupo, número de slide no nome, tratadores, `$vba`/`$vbaq`, `$id`,
 * `$shapeText`, `$chapter`, `$target`, `randomGoto`, desafio com recompensa e checkpoint, `moduleControlled`, escolhas
 * em ordem visual, `slideInput`, `toVariable`, parâmetros do passo de projeto, `textRoles`) continuam testados no
 * repositório público, sem `local/`. Também o carregamento POR CAMINHO (`loadProfile`) e, com `local/`, os perfis
 * dos jogos lidos de `local/profiles` (iguais aos embutidos enquanto os dois existirem).
 *
 * Nada de conteúdo dos jogos: nomes, textos e números inventados; o VBA é sintético, com os literais nas posições que
 * as regras leem.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  emptyProject,
  forEachObject,
  validateProfile,
  validateSlide,
  type Action,
  type ChapterId,
  type MacroRuleProfile,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyProfileParams,
  applyShapeRules,
  classifyHyperlink,
  convertHyperlink,
  listProcedures,
  macroNameOf,
  pseudoMacroOf,
  resolveMacro,
  slideShapes,
  type MacroResolution,
  type ProjectDraft,
  type SlideContext,
  type VbaProject,
} from '../../../src/index.ts';
import { textRoleParams } from '../../../src/roles/roles.ts';
import { BUILTIN_PROFILES } from '../../../src/profiles/index.ts';
import { fakeImportContext, fakeShapeContext, fakeSlideContext, slideXml } from '../../support/context.ts';
import {
  GAME_PROFILE_IDS,
  LOCAL_PROFILES_DIR,
  SYNTHETIC_PROFILES,
  hasProfile,
  loadProfile,
  loadProfileFile,
  loadSyntheticProfile,
  profileFile,
  type SyntheticProfileId,
} from './index.ts';

// ---------------------------------------------------------------------------
// Slides e VBA sintéticos (o mesmo arranjo do logic-rules)
// ---------------------------------------------------------------------------

/** Slide atual: nº 10 do arquivo. Todo slide N (1..900) existe, com sldId 1000+N. */
const CURRENT = 10;
const S = (n: number, ch: ChapterId = 'ep1'): string => `${ch}.s${1000 + n}`;
const othersOf = (index: number): { index: number; sldId: number }[] =>
  Array.from({ length: 900 }, (_, i) => ({ index: i + 1, sldId: 1001 + i })).filter((s) => s.index !== index);

/** VBA sintético: os literais nas posições que as regras leem com `$vba`/`$vbaq`. */
const VBA: VbaProject = {
  codepage: 1252,
  modules: [
    {
      name: 'Motor',
      type: 'standard',
      code: [
        'Sub PegarPeca(ByVal Nome As String)',
        '    Avisar "voce-ja-tem" \' comentário "ignorado"',
        'End Sub',
        'Sub Digitar(oShp As Shape)',
        '    If Visor = "4321" Then GoToSlide 7',
        'End Sub',
        'Sub ConferirCampo()',
        '    If Campo.Text = "chave" Then',
        '        GoToNext',
        '    Else',
        '        MsgBox "tente ""de novo"" {y}"',
        '    End If',
        'End Sub',
      ].join('\r\n'),
    },
  ],
};

interface ShapeSpec {
  id: number;
  name: string;
  macro?: string;
  action?: string;
  rid?: string;
  text?: string;
  hidden?: boolean;
  y?: number;
  children?: ShapeSpec[];
}

const EMU = 12700;
function xmlOf(s: ShapeSpec): string {
  const hidden = s.hidden ? ' hidden="1"' : '';
  if (s.children)
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${s.id}" name="${s.name}"${hidden}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${s.children.map(xmlOf).join('')}</p:grpSp>`;
  const link = s.macro
    ? `<a:hlinkClick r:id="" action="ppaction://macro?name=${s.macro}"/>`
    : s.action
      ? `<a:hlinkClick r:id="${s.rid ?? ''}" action="${s.action}"/>`
      : '';
  const tx = s.text !== undefined ? `<p:txBody><a:bodyPr/><a:p><a:r><a:t>${s.text}</a:t></a:r></a:p></p:txBody>` : '';
  return `<p:sp><p:nvSpPr><p:cNvPr id="${s.id}" name="${s.name}"${hidden}>${link}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="${(s.y ?? 0) * EMU}"/><a:ext cx="${10 * EMU}" cy="${10 * EMU}"/></a:xfrm></p:spPr>${tx}</p:sp>`;
}

interface Built {
  sctx: SlideContext;
  slide: Slide;
}

const SHAPES_OF = (shapes: readonly ShapeSpec[]): string[] =>
  shapes.flatMap((s) => (s.children ? SHAPES_OF(s.children) : s.macro ? [s.macro] : []));

async function build(
  profile: MacroRuleProfile,
  chapter: ChapterId,
  shapes: ShapeSpec[],
  rels: { id: string; type: string; target: string }[] = [],
  vba: VbaProject = VBA,
  index: number = CURRENT,
): Promise<Built> {
  const ctx = fakeImportContext({ profile });
  const procs = SHAPES_OF(shapes).flatMap((m) => [m, m.slice(m.lastIndexOf('.') + 1)]);
  const sctx = await fakeSlideContext({
    xml: slideXml(shapes.map(xmlOf).join('')),
    chapter,
    index,
    sldId: 1000 + index,
    otherSlides: othersOf(index),
    ctx,
    rels,
    vbaProcedures: [...listProcedures(vba), ...procs],
  });
  Object.assign(sctx.file, { vba });
  // Objetos "convertidos" mínimos, com as ações de clique que o IMPORTER-CORE gravaria.
  const clicks = new Map<number, Action[] | undefined>();
  for (const x of slideShapes(sctx))
    if (x.hlinkClick)
      clicks.set(x.info.shapeId, convertHyperlink(x.hlinkClick, 'click', x.info, fakeShapeContext(sctx, x.ancestors)));
  const toObj = (s: ShapeSpec): SceneObject => {
    const base = {
      id: sctx.objectId(s.id),
      name: s.name,
      x: 0,
      y: s.y ?? 0,
      w: 10,
      h: 10,
      origin: { shapeId: s.id, name: s.name },
      ...(s.hidden ? { hidden: true } : {}),
    };
    if (s.children) return { ...base, kind: 'group', children: s.children.map(toObj) };
    const click = clicks.get(s.id);
    return {
      ...base,
      kind: 'shape',
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      ...(click ? { on: { click } } : {}),
      ...(s.text !== undefined
        ? {
            text: {
              insets: { l: 0, t: 0, r: 0, b: 0 },
              anchor: 't',
              wrap: true,
              autofit: 'none',
              paragraphs: [{ runs: [{ text: s.text, font: 'Arimo', size: 18, color: '#000000' }] }],
            },
          }
        : {}),
    } as SceneObject;
  };
  const slide: Slide = {
    id: sctx.slideId,
    hidden: false,
    background: { type: 'none' },
    objects: shapes.map(toObj),
    advance: { onClick: false },
  };
  return { sctx, slide };
}

/** Regra que o passo de avanço enxerga no shape: macro ou pseudo-macro `jump:*`. */
function ruleOf(sctx: SlideContext, shapeId: number): MacroResolution | null {
  const x = slideShapes(sctx).find((s) => s.info.shapeId === shapeId);
  if (!x?.hlinkClick) return null;
  const macro = macroNameOf(x.hlinkClick);
  let name = macro;
  let target: string | undefined;
  if (macro === null) {
    const k = classifyHyperlink(x.hlinkClick, { slide: sctx, ancestors: x.ancestors });
    name = pseudoMacroOf(k);
    target = k.target;
  }
  if (name === null) return null;
  return resolveMacro(name, 'click', x.info, x.ancestors, sctx, {
    record: false,
    ...(target !== undefined ? { target } : {}),
  });
}

const objIdOf = (sctx: SlideContext, id: number): string => sctx.objectId(id);
const anyString = (): string => expect.any(String) as unknown as string;
const named = (out: Slide, name: string): SceneObject | undefined => {
  let hit: SceneObject | undefined;
  forEachObject(out.objects, (o) => {
    if (!hit && o.name === name) hit = o;
  });
  return hit;
};

// ---------------------------------------------------------------------------
// Validade e privacidade dos sintéticos
// ---------------------------------------------------------------------------

describe('perfis sintéticos: válidos, sem avisos, só o generic embutido junto', () => {
  it.each(Object.keys(SYNTHETIC_PROFILES) as SyntheticProfileId[])('%s é válido e sem avisos', (id) => {
    const r = validateProfile(SYNTHETIC_PROFILES[id]);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.warnings).toEqual([]);
    const p = loadSyntheticProfile(id);
    expect(p.id).toBe(id);
    const ids = [...p.macros.map((m) => `m:${m.id}`), ...p.shapes.map((s) => `s:${s.id}`)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(textRoleParams(p).issues).toEqual([]);
  });

  it('o nome dos sintéticos não colide com um perfil embutido nem com os perfis dos jogos', () => {
    for (const id of Object.keys(SYNTHETIC_PROFILES)) {
      expect(Object.hasOwn(BUILTIN_PROFILES, id), id).toBe(false);
      expect((GAME_PROFILE_IDS as readonly string[]).includes(id), id).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Carregamento por caminho (a regra do resolveImportProfile da CLI)
// ---------------------------------------------------------------------------

describe('loadProfile: embutido, caminho relativo à pasta do catálogo, absoluto e id de jogo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-l1-perfis-'));
  mkdirSync(join(dir, 'profiles'));
  const synth = { ...loadSyntheticProfile('aventura'), id: 'meu-jogo', title: 'Meu jogo' };
  writeFileSync(join(dir, 'profiles', 'meu-jogo.json'), JSON.stringify(synth));
  writeFileSync(join(dir, 'ruim.json'), JSON.stringify({ format: 'novelo-profile/1', id: 'x' }));
  writeFileSync(join(dir, 'quebrado.json'), '{ não é json');

  it('embutido pelo id; arquivo pelo caminho do catálogo, pelo absoluto e pelo id de um jogo (profiles/<id>.json)', () => {
    expect(profileFile('generic', dir)).toBeNull();
    expect(loadProfile('generic', dir).id).toBe('generic');
    expect(loadProfile('profiles/meu-jogo.json', dir)).toEqual(synth);
    expect(loadProfile(join(dir, 'profiles', 'meu-jogo.json'), '/outro/lugar')).toEqual(synth);
    expect(profileFile('meu-jogo', dir)).toBe(join(dir, 'profiles', 'meu-jogo.json'));
    expect(loadProfile('meu-jogo', dir).id).toBe('meu-jogo');
    expect(hasProfile('meu-jogo', dir)).toBe(true);
    expect(hasProfile('profiles/meu-jogo.json', dir)).toBe(true);
  });

  it('ausente → hasProfile false e loadProfile lança dizendo onde ficam; inválido/quebrado → lança', () => {
    expect(hasProfile('nao-existe', dir)).toBe(false);
    expect(() => loadProfile('nao-existe', dir)).toThrow(/local\/profiles/);
    expect(() => loadProfile('ruim.json', dir)).toThrow();
    expect(() => loadProfileFile(join(dir, 'quebrado.json'))).toThrow(/JSON inválido/);
  });
});

describe.skipIf(!GAME_PROFILE_IDS.every((id) => hasProfile(id)))(
  'perfis dos jogos por caminho (local/profiles)',
  () => {
    it.each([...GAME_PROFILE_IDS])('%s: lido de local/profiles por caminho, válido e sem avisos', (id) => {
      const file = join(LOCAL_PROFILES_DIR, `${id}.json`);
      const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
      const r = validateProfile(raw);
      expect(r.ok).toBe(true);
      expect(r.warnings).toEqual([]);
      expect(loadProfile(`profiles/${id}.json`).id).toBe(id);
      expect(loadProfile(id)).toEqual(loadProfileFile(file));
    });

    it('enquanto o embutido ainda existir, os bytes de local/profiles são os mesmos (a mudança não muda nada)', () => {
      for (const id of GAME_PROFILE_IDS) {
        if (!Object.hasOwn(BUILTIN_PROFILES, id)) continue;
        const builtin = (BUILTIN_PROFILES as Record<string, unknown>)[id];
        expect(JSON.parse(readFileSync(join(LOCAL_PROFILES_DIR, `${id}.json`), 'utf8')), id).toEqual(builtin);
      }
    });
  },
);

// ---------------------------------------------------------------------------
// Regras de macro (serie): um caso por regra
// ---------------------------------------------------------------------------

interface MacroCase {
  rule: string;
  chapter?: ChapterId;
  /** O shape do caso tem id 6; `extra` = outros shapes do slide. */
  shape: Omit<ShapeSpec, 'id'>;
  parent?: string;
  extra?: ShapeSpec[];
  rels?: { id: string; type: string; target: string }[];
  expected: (sctx: SlideContext) => Action[];
}

const MACRO_CASES: MacroCase[] = [
  // setas de fala (grupo pai = destino) e a peça fora do grupo
  { rule: 'dlg-next', shape: { name: 'Seta', macro: 'PassarDlg' }, parent: 'Next', expected: () => [{ do: 'next' }] },
  {
    rule: 'dlg-prev',
    shape: { name: 'Seta', macro: 'PassarDlg' },
    parent: 'Previous',
    expected: () => [{ do: 'prev' }],
  },
  {
    rule: 'dlg-num',
    shape: { name: 'Seta', macro: 'PassarDlg' },
    parent: '42',
    expected: () => [{ do: 'goto', slide: S(42) }],
  },
  {
    rule: 'dlg-sem-grupo',
    shape: { name: 'Ponta', macro: 'PassarDlg' },
    extra: [{ id: 7, name: '12', macro: 'PassarSld' }],
    expected: () => [{ do: 'goto', slide: S(12) }],
  },
  // navegação pelo nome do shape (número de slide no nome)
  {
    rule: 'sld-gameover-ep1',
    shape: { name: '3', macro: 'PassarSld' },
    expected: () => [{ do: 'gameOver', slide: S(3) }],
  },
  { rule: 'sld-next', shape: { name: 'Next', macro: 'PassarSld' }, expected: () => [{ do: 'next' }] },
  { rule: 'sld-prev', shape: { name: 'Previous', macro: 'PassarSld' }, expected: () => [{ do: 'prev' }] },
  { rule: 'sld-num', shape: { name: '33', macro: 'PassarSld' }, expected: () => [{ do: 'goto', slide: S(33) }] },
  { rule: 'sld-nome-invalido', shape: { name: 'Figura 2', macro: 'PassarSld' }, expected: () => [] },
  // sistema
  { rule: 'pause', shape: { name: 'Botao', macro: 'Pause' }, expected: () => [{ do: 'pause' }] },
  { rule: 'unpause', shape: { name: 'Botao', macro: 'Despausar' }, expected: () => [{ do: 'resume' }] },
  {
    rule: 'save-end',
    shape: { name: 'Fim', macro: 'Salvar' },
    expected: () => [{ do: 'completeChapter' }, { do: 'save' }],
  },
  { rule: 'save', shape: { name: 'Gravar', macro: 'Salvar' }, expected: () => [{ do: 'save' }] },
  { rule: 'load', shape: { name: 'Botao', macro: 'Carregar' }, expected: () => [{ do: 'load', slot: 'latest' }] },
  {
    rule: 'start-cap',
    chapter: 'menu',
    shape: { name: '2', macro: 'ComecarCapitulo' },
    expected: () => [{ do: 'startChapter', chapter: 'ep2', mode: 'start' }],
  },
  {
    rule: 'menu-por-texto',
    chapter: 'menu',
    shape: { name: 'Botao', macro: 'TrocarMenu', text: 'Ir (B)' },
    expected: () => [{ do: 'goto', slide: S(3, 'menu') }],
  },
  // tratadores (identidades)
  {
    rule: 'assassinar',
    shape: { name: 'Guarda.11.9', macro: 'Assassinar' },
    expected: () => [
      { do: 'hide', targets: [{ identity: 'ep1:Guarda' }] },
      { do: 'goto', slide: S(11) },
    ],
  },
  {
    rule: 'checar-se-morreu',
    shape: { name: '9.Guarda.11', macro: 'ChecarSeMorreu' },
    expected: () => [
      {
        do: 'if',
        cond: '!visible("ep1:Guarda")',
        then: [{ do: 'goto', slide: S(9) }],
        else: [{ do: 'goto', slide: S(11) }],
      },
    ],
  },
  // capturas no nome + $vba
  {
    rule: 'nome-e-destino',
    shape: { name: 'Espada.9', macro: 'PegarPeca' },
    expected: () => [
      {
        do: 'if',
        cond: 'has(cards, "Espada")',
        then: [{ do: 'message', text: 'voce-ja-tem' }],
        else: [
          { do: 'giveItem', list: 'cards', item: '"Espada"', max: 5 },
          { do: 'goto', slide: S(9) },
        ],
      },
    ],
  },
  // $id, $shapeText e $vbaq
  {
    rule: 'visor-digitar',
    shape: { name: 'Tecla', macro: 'Digitar', text: '7' },
    extra: [{ id: 8, name: 'Visor', text: '' }],
    expected: (s) => [
      { do: 'setText', target: objIdOf(s, 8), text: `{textOf("${objIdOf(s, 8)}")}7` },
      { do: 'if', cond: `textOf("${objIdOf(s, 8)}") == "4321"`, then: [{ do: 'goto', slide: S(7) }] },
    ],
  },
  {
    rule: 'visor-limpar',
    shape: { name: 'Limpar', macro: 'LimparVisor' },
    extra: [{ id: 8, name: 'Visor', text: '12' }],
    expected: (s) => [{ do: 'setText', target: objIdOf(s, 8), text: '' }],
  },
  {
    rule: 'campo-conferir',
    chapter: 'ep2',
    shape: { name: 'Ok', macro: 'ConferirCampo' },
    expected: () => [
      {
        do: 'if',
        cond: 'lower(trim(ep2_Campo)) == "chave"',
        then: [{ do: 'next' }],
        // aspas do VBA ("") viram uma; chaves saem dobradas (texto com interpolação)
        else: [{ do: 'message', text: 'tente "de novo" {{y}}', style: 'modal' }],
      },
    ],
  },
  // $chapter
  {
    rule: 'portal-alternar',
    chapter: 'ep3',
    shape: { name: 'Botao', macro: 'AlternarPortal' },
    expected: () => [
      {
        do: 'if',
        cond: 'visible("ep3:Portal")',
        then: [{ do: 'hide', targets: [{ identity: 'ep3:Portal' }] }],
        else: [{ do: 'show', targets: [{ identity: 'ep3:Portal' }] }],
      },
    ],
  },
  // módulos
  {
    rule: 'sala-sorteada',
    chapter: 'ep2',
    shape: { name: '44', macro: 'SortearSala' },
    expected: () => [
      { do: 'setVar', name: 'maze_dest', op: 'set', value: JSON.stringify(S(44, 'ep2')) },
      { do: 'setVar', name: 'maze_return', op: 'set', value: '[]' },
      { do: 'randomGoto', slides: [6, 7, 8].map((n) => S(n, 'ep2')) },
    ],
  },
  {
    rule: 'voltar-corredor',
    shape: { name: 'Voltar', macro: 'VoltarCorredor' },
    expected: () => [{ do: 'return', fallback: 'next' }],
  },
  {
    rule: 'duelo-peca',
    shape: { name: 'Peca1', macro: 'EscolherCarta' },
    expected: () => [{ do: 'unsupported', macro: 'EscolherCarta', reason: anyString() }],
  },
  { rule: 'ignorar-erros', shape: { name: 'Botao', macro: 'IgnorarErros' }, expected: () => [] },
  // links NATIVOS (pseudo-macros jump:*)
  {
    rule: 'gameover-menu',
    chapter: 'ep3',
    shape: { name: 'Retângulo 4', action: 'ppaction://hlinkshowjump?jump=firstslide', text: 'Ir para o menu' },
    expected: () => [{ do: 'endShow' }],
  },
  {
    rule: 'seta-nativa-next',
    shape: { name: 'Seta 11', action: 'ppaction://hlinkshowjump?jump=nextslide' },
    parent: 'Grupo 10',
    expected: () => [{ do: 'next' }],
  },
  {
    rule: 'seta-nativa-salto',
    shape: { name: 'Seta 9', action: 'ppaction://hlinksldjump', rid: 'rId9' },
    parent: 'Grupo 7',
    rels: [{ id: 'rId9', type: 'slide', target: 'ppt/slides/slide57.xml' }],
    expected: () => [{ do: 'goto', slide: S(57) }],
  },
];

describe('serie: regras de MACRO (um caso por regra)', () => {
  const serie = loadSyntheticProfile('serie');

  it('cobertura: toda regra de macro do serie tem caso (e só uma vez)', () => {
    const covered = MACRO_CASES.map((c) => c.rule);
    expect(new Set(covered).size).toBe(covered.length);
    expect([...covered].sort()).toEqual(serie.macros.map((r) => r.id).sort());
  });

  for (const c of MACRO_CASES)
    it(`serie:${c.rule}`, async () => {
      const target: ShapeSpec = { id: 6, ...c.shape };
      const shapes: ShapeSpec[] = [
        c.parent ? { id: 5, name: c.parent, children: [target] } : target,
        ...(c.extra ?? []),
      ];
      const { sctx, slide } = await build(loadSyntheticProfile('serie'), c.chapter ?? 'ep1', shapes, c.rels);
      const profile: MacroRuleProfile = sctx.file.ctx.options.profile;
      const rule = profile.macros.find((r) => r.id === c.rule);
      // 1. a regra certa casa (é a mesma que o passo de avanço reavalia)
      const r = ruleOf(sctx, 6);
      expect(r?.rule).toBe(c.rule);
      expect(r?.category).toBe(rule?.category);
      expect(!!r?.advance).toBe(!!rule?.advance);
      // 2. ações do clique
      const x = slideShapes(sctx).find((s) => s.info.shapeId === 6);
      const acts = x?.hlinkClick
        ? (convertHyperlink(x.hlinkClick, 'click', x.info, fakeShapeContext(sctx, x.ancestors)) ?? [])
        : [];
      expect(acts).toEqual(c.expected(sctx));
      // 3. avanço: o slide vira tocar-em-qualquer-lugar com as mesmas ações
      const out = applyShapeRules(slide, profile.shapes, sctx);
      expect(validateSlide(out).ok).toBe(true);
      expect(!!out.advance.tapAnywhere).toBe(!!rule?.advance && acts.length > 0);
      if (out.advance.tapAnywhere) {
        expect(out.advance.tapActions).toEqual(acts);
        expect(named(out, c.shape.name)?.tags).toContain('advance-button');
      }
      if (rule?.category === 'system') expect(named(out, c.shape.name)?.ui).toBe(true);
    });

  it('negativos: a seta nativa só vale no ep1 e com o nome do modelo; VBA sem o literal → unsupported + aviso', async () => {
    const arrow = (name: string): ShapeSpec[] => [
      { id: 5, name: 'Grupo 1', children: [{ id: 6, name, action: 'ppaction://hlinkshowjump?jump=nextslide' }] },
    ];
    const ep2 = await build(serie, 'ep2', arrow('Seta 3'));
    expect(ruleOf(ep2.sctx, 6)?.rule).toBeUndefined();
    expect(applyShapeRules(ep2.slide, [], ep2.sctx).advance.tapAnywhere).toBeUndefined();
    const other = await build(serie, 'ep1', arrow('Flecha 3'));
    expect(applyShapeRules(other.slide, [], other.sctx).advance.tapAnywhere).toBeUndefined();

    const vazio: VbaProject = {
      codepage: 1252,
      modules: [{ name: 'M', type: 'standard', code: 'Sub ConferirCampo()\r\nEnd Sub' }],
    };
    const { sctx } = await build(serie, 'ep2', [{ id: 6, name: 'Ok', macro: 'ConferirCampo' }], [], vazio);
    const x = slideShapes(sctx)[0];
    const acts = x?.hlinkClick ? convertHyperlink(x.hlinkClick, 'click', x.info, fakeShapeContext(sctx)) : undefined;
    expect(acts?.[0]).toMatchObject({ do: 'unsupported', macro: 'ConferirCampo' });
    expect(sctx.file.ctx.warnings.list.map((w) => w.message).join()).toMatch(/\$vbaq?\(ConferirCampo,1\).*não existe/);
  });

  it('a trava de avanço (params.advanceLock): com o Dial com texto, a seta PassarSld não vira ui; Dial e Timer saem', async () => {
    const b = await build(serie, 'ep1', [
      { id: 5, name: 'Next', children: [{ id: 6, name: 'Seta', macro: 'PassarDlg' }] },
      { id: 9, name: '9', macro: 'PassarSld' },
      { id: 11, name: 'Dial', text: 'D' },
      { id: 12, name: 'Timer', text: '1,5' },
    ]);
    const out = applyShapeRules(b.slide, serie.shapes, b.sctx);
    expect(out.kind).toBe('dialogue');
    expect(out.advance).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(out.objects.map((o) => o.name)).toEqual(['Next', '9']);
    expect(out.objects[1]?.ui).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Regras de shape (serie e aventura): um caso por regra
// ---------------------------------------------------------------------------

interface ShapeCase {
  profile: SyntheticProfileId;
  rules: string[];
  chapter?: ChapterId;
  shapes: ShapeSpec[];
  check: (out: Slide, b: Built) => void;
}

const removedNames = (b: Built): string[] =>
  b.sctx.file.ctx.warnings.list
    .filter((w) => w.code === 'cleanup.removed' && /shape técnico removido/.test(w.message))
    .map((w) => w.shapeName ?? '');

const SHAPE_CASES: ShapeCase[] = [
  {
    profile: 'serie',
    rules: ['timer'],
    shapes: [
      { id: 2, name: 'Timer', text: '1,5' },
      { id: 5, name: 'Fundo' },
    ],
    check: (out, b) => {
      expect(out.objects.map((o) => o.name)).toEqual(['Fundo']);
      expect(removedNames(b)).toEqual(['Timer']);
    },
  },
  {
    profile: 'serie',
    rules: ['dial'],
    shapes: [{ id: 2, name: 'Dial', text: 'D' }],
    check: (out) => {
      expect(out.kind).toBe('dialogue');
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['vitoria', 'estado-duelo'],
    shapes: [
      { id: 3, name: 'Vitória' },
      { id: 4, name: 'Dano', text: '-1' },
      { id: 6, name: 'PecaJogada', children: [{ id: 7, name: 'Imagem' }] },
      { id: 10, name: 'Outro', children: [{ id: 11, name: 'Faixa' }] },
    ],
    check: (out) =>
      expect(out.objects.map((o) => [o.name, !!o.hidden])).toEqual([
        ['Vitória', true],
        ['Dano', true],
        ['PecaJogada', true],
        ['Outro', false],
      ]),
  },
  {
    profile: 'serie',
    rules: [],
    chapter: 'ep3',
    shapes: [{ id: 4, name: 'Dano', text: '-1' }],
    check: (out) => expect(out.objects[0]?.hidden).toBeUndefined(), // estado-duelo só no ep1/ep2
  },
  {
    profile: 'serie',
    rules: ['battle-music'],
    shapes: [{ id: 2, name: 'BattleMusic', text: 'FaixaX' }],
    check: (out) => {
      expect(out.tags).toEqual(['battle-intro']);
      expect(out.bgm).toEqual({ track: 'FaixaX' });
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['duelo-preparo'],
    shapes: [{ id: 2, name: 'Preparo' }],
    check: (out) => {
      expect(out.kind).toBe('cutscene');
      expect(out.tags).toEqual(['battle-setup']);
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['inimigo'],
    shapes: [{ id: 2, name: 'Inimigo', text: 'Lobo' }],
    check: (out) => {
      expect(out.kind).toBe('minigame');
      expect(out.tags).toEqual(['battle']);
      expect(out.challenge).toEqual({
        title: 'Duelo: Lobo',
        module: 'battle',
        params: { enemy: 'Lobo' },
        onWin: [
          { do: 'setVar', name: 'Moedas', op: 'add', value: 'table("monstros", "Lobo", "reward")' },
          { do: 'next' },
        ],
        onLose: [{ do: 'gameOver', slide: S(3) }],
        checkpoint: S(CURRENT - 2), // params.challengeCheckpoints: $slide(-2)
      });
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['inimigo-corredor'],
    shapes: [{ id: 2, name: 'Inimigo', text: 'Corredor3' }],
    check: (out) => {
      // encontro: a regra do corredor vem DEPOIS e define o desafio (a vitória VOLTA); o marcador sai pela 1ª
      expect(out.challenge?.params).toMatchObject({ enemy: 'Corredor3', encounter: true });
      expect(out.challenge?.onWin).toEqual([{ do: 'return', fallback: 'next' }]);
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['inimigo-sobra'],
    chapter: 'ep3',
    shapes: [{ id: 2, name: 'Inimigo', text: '' }],
    check: (out) => {
      expect(out.challenge).toBeUndefined();
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['sala'],
    chapter: 'ep2',
    shapes: [{ id: 2, name: 'Sala' }],
    check: (out) => {
      expect([out.kind, out.tags]).toEqual(['minigame', ['maze-room']]);
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'serie',
    rules: ['placar'],
    shapes: [{ id: 2, name: 'Placar', text: '0 moedas' }],
    check: (out, b) =>
      expect(out.onEnter).toEqual([{ do: 'setText', target: b.sctx.objectId(2), text: '{Moedas} moedas' }]),
  },
  {
    profile: 'serie',
    rules: ['portal'],
    chapter: 'ep3',
    shapes: [{ id: 2, name: 'Portal', children: [{ id: 3, name: 'Janela' }] }],
    check: (out) => expect(out.objects[0]?.identity).toBe('ep3:Portal'),
  },
  // --- aventura (convenções por nome de shape, sem hyperlinks) ---
  {
    profile: 'aventura',
    rules: ['caixa', 'teleporte'],
    chapter: 'aventura',
    shapes: [
      { id: 2, name: 'Caixa', text: 'fala' },
      { id: 3, name: 'TP', text: '9' },
    ],
    check: (out) => {
      expect(out.kind).toBe('dialogue');
      expect(out.advance).toEqual({
        onClick: false,
        tapAnywhere: true,
        tapActions: [{ do: 'goto', slide: S(9, 'aventura') }],
      });
      expect(out.objects.map((o) => o.name)).toEqual(['Caixa']);
    },
  },
  {
    profile: 'aventura',
    rules: ['mapa', 'mapa-destino'],
    chapter: 'aventura',
    shapes: [
      { id: 2, name: 'Caixa', text: 'fala' },
      { id: 3, name: 'M', text: 'M' },
      { id: 4, name: 'MT', text: '123' },
    ],
    check: (out) => {
      expect(out.input).toEqual({ chart: [{ do: 'call', slide: S(123, 'aventura') }] });
      expect(out.objects.map((o) => [o.name, o.tags])).toEqual([
        ['Caixa', undefined],
        ['M', ['hint-chart']],
      ]);
    },
  },
  {
    profile: 'aventura',
    rules: [],
    chapter: 'aventura',
    // MT sem M: o mapa não abre (sem slideInput)
    shapes: [
      { id: 2, name: 'Escolha', text: 'z' },
      { id: 4, name: 'MT', text: '123' },
    ],
    check: (out) => {
      expect(out.input).toBeUndefined();
      expect(out.objects.map((o) => o.name)).toEqual(['Escolha']);
    },
  },
  {
    profile: 'aventura',
    rules: ['voltar-v'],
    chapter: 'aventura',
    shapes: [{ id: 2, name: 'V', text: '' }],
    check: (out) => {
      expect(out.advance).toEqual({
        onClick: false,
        tapAnywhere: true,
        tapActions: [{ do: 'return', fallback: 'next' }],
      });
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'aventura',
    rules: ['escolha', 'opcao-simples', 'opcao-requisito'],
    chapter: 'aventura',
    shapes: [
      { id: 2, name: 'Escolha', text: 'z' },
      { id: 3, name: '#2.11.-1.2', text: 'b', y: 200 },
      { id: 4, name: '#1.9.0', text: 'a', y: 100 },
    ],
    check: (out, b) => {
      expect(out.tags).toEqual(['choice-menu']);
      // ORDEM VISUAL (de cima para baixo), não a do arquivo
      expect(out.choices).toEqual({
        items: [b.sctx.objectId(4), b.sctx.objectId(3)],
        wrap: true,
        selectedFill: { type: 'solid', color: '#1E90FF' },
        disabledColor: '#777777',
      });
      expect(named(out, '#1.9.0')?.on?.click).toEqual([{ do: 'goto', slide: S(9, 'aventura') }]);
      expect(named(out, '#2.11.-1.2')?.on?.click).toEqual([
        { do: 'setVar', name: 'Rota', op: 'add', value: '-1' },
        { do: 'goto', slide: S(11, 'aventura') },
      ]);
      expect(named(out, '#2.11.-1.2')?.enabledWhen).toBe('-1 == 0 || Rota >= 2');
      expect([named(out, '#1.9.0')?.ui, named(out, '#1.9.0')?.tags]).toEqual([true, ['choice']]);
    },
  },
  {
    profile: 'aventura',
    rules: ['cursor', 'obstaculo-marcador'],
    chapter: 'aventura',
    shapes: [
      { id: 2, name: 'Cursor' },
      { id: 3, name: 'Erro', text: '77' },
      { id: 4, name: '*1' },
    ],
    check: (out) => {
      expect(out.kind).toBe('minigame');
      expect(out.tags).toEqual(['surgery']);
      expect(out.challenge).toMatchObject({
        module: 'surgery',
        params: { timeLimitMs: 4000 },
        onWin: [{ do: 'next' }],
        onLose: [{ do: 'goto', slide: S(77, 'aventura') }],
      });
      expect(named(out, '*1')?.hidden).toBe(true);
    },
  },
  {
    profile: 'aventura',
    rules: ['pontos'],
    chapter: 'aventura',
    shapes: [{ id: 2, name: 'Pontos', text: '30' }],
    check: (out, b) => {
      expect(out.objects).toEqual([]);
      const draft: ProjectDraft = { project: emptyProject('t', 'T', 'aventura', S(CURRENT, 'aventura')), sections: [] };
      for (const d of b.sctx.file.ctx.deferred) d.pass(draft, b.sctx.file.ctx);
      expect(draft.project.variables.map((v) => [v.name, v.type, v.initial])).toEqual([['pontos', 'number', 30]]);
      expect(b.sctx.file.ctx.warnings.list.map((w) => w.code)).toContain('text.dataHidden');
    },
  },
  {
    profile: 'aventura',
    rules: ['timer'],
    chapter: 'aventura',
    shapes: [{ id: 2, name: 'Timer' }],
    check: (out) => expect(out.objects).toEqual([]),
  },
];

describe('serie e aventura: regras de SHAPE (um caso por regra)', () => {
  it('cobertura: toda regra de shape dos sintéticos tem caso', () => {
    const covered = new Set(SHAPE_CASES.flatMap((c) => c.rules.map((r) => `${c.profile}:${r}`)));
    const all = (Object.keys(SYNTHETIC_PROFILES) as SyntheticProfileId[]).flatMap((p) =>
      loadSyntheticProfile(p).shapes.map((r) => `${p}:${r.id}`),
    );
    expect(all.filter((r) => !covered.has(r))).toEqual([]);
  });

  for (const c of SHAPE_CASES)
    it(`${c.profile}: ${c.rules.join(', ') || '(negativo)'} (${c.chapter ?? 'ep1'})`, async () => {
      const profile = loadSyntheticProfile(c.profile);
      const b = await build(profile, c.chapter ?? 'ep1', c.shapes);
      const out = applyShapeRules(b.slide, profile.shapes, b.sctx);
      expect(validateSlide(out).ok).toBe(true);
      c.check(out, b);
    });
});

// ---------------------------------------------------------------------------
// Parâmetros: moduleControlled, params.slides e o passo de projeto
// ---------------------------------------------------------------------------

describe('serie e aventura: parâmetros do perfil', () => {
  it('moduleControlled da batalha: o clique do "3" sai; o do overlay Vitória vira a navegação do onWin', async () => {
    const serie = loadSyntheticProfile('serie');
    const b = await build(serie, 'ep1', [
      { id: 2, name: 'Inimigo', text: 'Lobo' },
      { id: 3, name: 'Vitória', children: [{ id: 4, name: '15', macro: 'PassarSld' }] },
      { id: 5, name: '3', macro: 'PassarSld' },
    ]);
    const out = applyShapeRules(b.slide, serie.shapes, b.sctx);
    expect(out.challenge?.onWin).toEqual([
      { do: 'setVar', name: 'Moedas', op: 'add', value: 'table("monstros", "Lobo", "reward")' },
      { do: 'goto', slide: S(15) },
    ]);
    expect(named(out, '3')?.on).toBeUndefined();
    expect(named(out, 'Vitória')?.hidden).toBe(true);
    expect(b.sctx.file.ctx.warnings.list.some((w) => w.code === 'action.dropped' && w.shapeName === '3')).toBe(true);
  });

  it('params.slides: a pausa do ep1 (sistema, fundo oculto, módulo deck) e a tela do aventura (avanço próprio)', async () => {
    const serie = loadSyntheticProfile('serie');
    const p = await build(serie, 'ep1', [{ id: 2, name: 'Fundo' }], [], VBA, 2);
    const pause = applyShapeRules(p.slide, serie.shapes, p.sctx);
    expect(pause.kind).toBe('system');
    expect(pause.module).toEqual({ module: 'deck' });
    expect(pause.objects[0]?.hidden).toBe(true);

    const aventura = loadSyntheticProfile('aventura');
    const t = await build(aventura, 'aventura', [{ id: 2, name: 'Titulo', text: 'x' }], [], VBA, 2);
    const title = applyShapeRules(t.slide, aventura.shapes, t.sctx);
    expect(title.kind).toBe('system');
    expect(title.advance).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'goto', slide: S(3, 'aventura') }] });
  });

  function draftWith(chapters: { id: string; indexes: number[] }[]): ProjectDraft {
    const project = emptyProject('t', 'T', chapters[0]?.id ?? 'a', `${chapters[0]?.id}.s${chapters[0]?.indexes[0]}`);
    project.chapters = [];
    const sections = chapters.map((c) => {
      const slides: Slide[] = c.indexes.map((i) => ({
        id: `${c.id}.s${i}`,
        origin: { file: 'x.pptx', index: i, sldId: i },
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

  it('serie no passo de projeto: pausa e game over por capítulo, launcher, variáveis, módulos e teclas', () => {
    const ctx = fakeImportContext({ profile: loadSyntheticProfile('serie') });
    const draft = draftWith([
      { id: 'menu', indexes: [1, 2] },
      { id: 'ep1', indexes: [1, 2, 3, 4] },
      { id: 'ep2', indexes: [1, 5, 6] },
    ]);
    applyProfileParams(draft, ctx);
    const [menu, ep1, ep2] = draft.project.chapters;
    expect(menu?.kind).toBe('launcher');
    expect([ep1?.pauseSlide, ep2?.pauseSlide]).toEqual(['ep1.s2', 'ep2.s5']);
    expect(draft.sections[1]?.slides.find((s) => s.id === 'ep1.s3')?.kind).toBe('system');
    expect(draft.sections[2]?.slides.find((s) => s.id === 'ep2.s6')?.kind).toBe('system');
    expect(draft.project.variables.map((v) => v.name)).toEqual([
      'Moedas',
      'Vida',
      'cards',
      'ep2_Campo',
      'maze_return',
      'maze_dest',
    ]);
    expect(draft.project.modules?.map((m) => m.id)).toEqual(['battle', 'maze', 'heli', 'deck']);
    expect(draft.project.modules?.find((m) => m.id === 'maze')?.config).toEqual({ encounterChance: 0.25 });
    expect(draft.project.input?.bindings['turbo']).toEqual({ keys: ['KeyT'], label: 'Turbo' });
    expect(ctx.warnings.list).toEqual([]);
  });

  it('aventura no passo de projeto: a tecla do mapa (com botão no toque), a cirurgia e a variável das rotas', () => {
    const ctx = fakeImportContext({ profile: loadSyntheticProfile('aventura') });
    const draft = draftWith([{ id: 'aventura', indexes: [1, 2, 3] }]);
    applyProfileParams(draft, ctx);
    expect(draft.project.input?.bindings['chart']).toEqual({ keys: ['KeyM'], label: 'Mapa', touchButton: true });
    expect(draft.project.modules?.find((m) => m.id === 'surgery')?.config).toEqual({
      timeLimitMs: 4000,
      confirmWithoutSelection: 'ignore',
    });
    expect(draft.project.variables.map((v) => v.name)).toEqual(['Rota']);
    expect(ctx.warnings.list).toEqual([]);
  });

  it('textRoles dos sintéticos: regras compiladas, sem problema, sem texto de jogo nas regras', () => {
    const counts: Record<SyntheticProfileId, number> = { serie: 3, aventura: 2 };
    for (const id of Object.keys(SYNTHETIC_PROFILES) as SyntheticProfileId[]) {
      const r = textRoleParams(loadSyntheticProfile(id));
      expect(r.issues, id).toEqual([]);
      expect(r.params.rules, id).toHaveLength(counts[id]);
      expect(r.params.similar && r.params.carry).toBe(true);
      for (const rule of r.params.rules) expect(/\p{L}{4,}/u.test(rule.text ?? ''), rule.id).toBe(false);
    }
  });
});
