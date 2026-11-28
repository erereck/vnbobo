/**
 * IMPORTER-LOGIC (T05): TABELA de casos por regra — TODAS as regras de macro e de shape dos
 * perfis dos jogos (`subteste`, `salve` — lidos de `local/profiles` POR CAMINHO, PLANO_F7 L1; sem
 * `local/` esses casos pulam) e do `generic` embutido, cada uma com um caso SINTÉTICO (nome do
 * shape, grupo, texto, link → ações/efeito esperados). Um teste de cobertura falha se uma regra
 * nova entrar no perfil sem caso aqui. Os MECANISMOS continuam testados sem `local/` pelos perfis
 * sintéticos (`test/fixtures/profiles/synthetic.test.ts`).
 *
 * Nada de conteúdo real dos jogos: nomes e textos são inventados; mensagens e códigos que o
 * perfil lê do VBA (`$vba`/`$vbaq`) vêm de um VBA sintético com os literais nas MESMAS posições
 * dos procedimentos originais (a igualdade com o original é medida no `logic-real`).
 */
import {
  forEachObject,
  validateSlide,
  type Action,
  type ChapterId,
  type MacroRuleProfile,
  type SceneObject,
  type ShapeRule,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyShapeRules,
  classifyHyperlink,
  convertHyperlink,
  listProcedures,
  macroNameOf,
  pseudoMacroOf,
  resolveMacro,
  slideShapes,
  type MacroResolution,
  type SlideContext,
  type VbaProject,
} from '../src/index.ts';
import { profileParams, slideParam } from '../src/actions/params.ts';
import { appliesToFile, fileIsProject, type ProjectFile } from '../src/actions/project-marks.ts';
import { loadBuiltinProfile } from '../src/profiles/index.ts';
import { hasProfile, loadProfile } from './fixtures/profiles/index.ts';
import { fakeImportContext, fakeShapeContext, fakeSlideContext, slideXml } from './support/context.ts';

/** Perfis desta tabela: os dos jogos vêm de `local/profiles` (pulam sem `local/`); o `generic` é embutido. */
type ProfileKey = 'subteste' | 'salve' | 'generic';
const PROFILES: readonly ProfileKey[] = ['subteste', 'salve', 'generic'];
const present = PROFILES.filter((p) => hasProfile(p));

// ---------------------------------------------------------------------------
// Slides e VBA sintéticos
// ---------------------------------------------------------------------------

/** Slide atual: nº 10 do arquivo. Todo slide N (1..900) existe, com sldId 1000+N. */
const CURRENT = 10;
const S = (n: number, ch: ChapterId = 'ep1'): string => `${ch}.s${1000 + n}`;
const OTHERS = Array.from({ length: 900 }, (_, i) => ({ index: i + 1, sldId: 1001 + i })).filter(
  (s) => s.index !== CURRENT,
);

/** VBA sintético: literais nas mesmas posições dos procedimentos que o perfil lê com `$vba`. */
const VBA: VbaProject = {
  codepage: 1252,
  modules: [
    {
      name: 'Nucleo',
      type: 'standard',
      code: [
        'Sub DarCarta(ByVal Nome As String, Optional Extra As Boolean)',
        '    If x Then',
        '        Avisar "aviso-repetida" & IIf(Extra, "extra", "") \' comentário "ignorado"',
        '    ElseIf y Then',
        '        Avisar "aviso-cheio"',
        '    End If',
        '    SaveJSON Inv, "arquivo"',
        'End Sub',
        'Sub EntrarDungeon(oShp As Shape)',
        '    T = Split(oShp.Name, ".")',
        '    If z Then GoToSlide 1 Else Avisar "aviso-feita"',
        'End Sub',
        'Sub DigitarNumero(oShp As Shape)',
        '    If Len(Ad.Shapes("Texto").TextEffect.Text) < 13 Then Ad.Shapes("Texto").TextEffect.Text = Ad.Shapes("Texto").TextEffect.Text & oShp.TextEffect.Text',
        '    If Ad.Shapes("Texto").TextEffect.Text = "C0D1G0" Then GoToSlide 548',
        'End Sub',
        'Sub InserirChaveMestra()',
        '    If Slide9.TextBox2.Text = "1234" Then GoToSlide 175',
        'End Sub',
        'Sub Pesquisar()',
        '    If Slide9.TextBox1.Text = "busca" Then',
        '        GoToNext',
        '    Else',
        '        MsgBox "busca ""errada"" {x}"',
        '    End If',
        'End Sub',
        'Sub JasminIa()',
        '    MsgBox "alerta"',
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

/**
 * W19: a marca do JANTAR no `generic` (`params.projectMarks.jantar.vba`) — o hack de save do Slide215. As regras do
 * JANTAR (`projects`) valem no arquivo que tem a marca, com qualquer ID de projeto.
 */
const JANTAR_MARK = ['Slide215.Save', 'Slide215.Continuar', 'Slide215.NovoJogo'];

async function build(
  profileId: ProfileKey,
  chapter: ChapterId,
  shapes: ShapeSpec[],
  rels: { id: string; type: string; target: string }[] = [],
  procs: string[] = [],
  projectId = 'teste',
  // W19: no `generic`, o VBA sintético tem a marca do JANTAR (os casos do JANTAR); `false` = outro jogo
  jantarMark: boolean = profileId === 'generic',
): Promise<Built> {
  const ctx = fakeImportContext({ profile: loadProfile(profileId), projectId });
  const sctx = await fakeSlideContext({
    xml: slideXml(shapes.map(xmlOf).join('')),
    chapter,
    index: CURRENT,
    sldId: 1000 + CURRENT,
    otherSlides: OTHERS,
    ctx,
    rels,
    vbaProcedures: [...listProcedures(VBA), ...procs, ...(jantarMark ? JANTAR_MARK : [])],
  });
  Object.assign(sctx.file, { vba: VBA });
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
              paragraphs: [{ runs: [{ text: s.text, font: 'Arial', size: 18, color: '#000000' }] }],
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

/** Regra que o passo de avanço (`applyShapeRules` §4) enxerga no shape: macro ou pseudo-macro `jump:*`. */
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

// ---------------------------------------------------------------------------
// Regras de macro
// ---------------------------------------------------------------------------

interface MacroCase {
  profile: ProfileKey;
  rule: string;
  chapter?: ChapterId;
  /** O shape do caso tem id 6; `extra` = outros shapes do slide. */
  shape: Omit<ShapeSpec, 'id'>;
  parent?: string;
  extra?: ShapeSpec[];
  rels?: { id: string; type: string; target: string }[];
  /** Ações esperadas (o `sctx` dá os ObjectIds); `[]` = sem ações. */
  expected: (sctx: SlideContext) => Action[];
}

const unsupported =
  (macro: string): ((sctx: SlideContext) => Action[]) =>
  () => [{ do: 'unsupported', macro, reason: expect.any(String) as unknown as string }];

const MACRO_CASES: MacroCase[] = [
  // --- subteste: navegação por nome de shape ---
  {
    profile: 'subteste',
    rule: 'dlg-next',
    shape: { name: 'Seta', macro: 'PassarDlg' },
    parent: 'Next',
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'dlg-prev',
    shape: { name: 'Seta', macro: 'PassarDlg' },
    parent: 'Previous',
    expected: () => [{ do: 'prev' }],
  },
  {
    profile: 'subteste',
    rule: 'dlg-num',
    shape: { name: 'Seta', macro: 'PassarDlg' },
    parent: '123',
    expected: () => [{ do: 'goto', slide: S(123) }],
  },
  {
    profile: 'subteste',
    rule: 'dlg-sem-grupo',
    shape: { name: 'Ponta', macro: 'PassarDlg' },
    extra: [{ id: 7, name: '9', macro: 'PassarSld' }],
    expected: () => [{ do: 'goto', slide: S(9) }],
  },
  {
    profile: 'subteste',
    rule: 'sld-gameover-ep1',
    shape: { name: '5', macro: 'PassarSld' },
    expected: () => [{ do: 'gameOver', slide: S(5) }],
  },
  {
    profile: 'subteste',
    rule: 'sld-gameover-ep23',
    chapter: 'ep2',
    shape: { name: '4', macro: 'PassarSld' },
    expected: () => [{ do: 'gameOver', slide: S(4, 'ep2') }],
  },
  {
    profile: 'subteste',
    rule: 'sld-next',
    shape: { name: 'Next', macro: 'PassarSld' },
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'sld-prev',
    shape: { name: 'Previous', macro: 'PassarSld' },
    expected: () => [{ do: 'prev' }],
  },
  {
    profile: 'subteste',
    rule: 'sld-num',
    shape: { name: '77', macro: 'PassarSld' },
    expected: () => [{ do: 'goto', slide: S(77) }],
  },
  {
    profile: 'subteste',
    rule: 'sld-nome-invalido',
    shape: { name: 'Imagem 4', macro: 'PassarSld' },
    expected: () => [],
  },
  {
    profile: 'subteste',
    rule: 'pc-gameover',
    chapter: 'ep3',
    shape: { name: '4', macro: 'PassarSldPC' },
    expected: () => [{ do: 'gameOver', slide: S(4, 'ep3') }],
  },
  {
    profile: 'subteste',
    rule: 'pc-next',
    chapter: 'ep3',
    shape: { name: 'Next', macro: 'PassarSldPC' },
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'pc-prev',
    chapter: 'ep3',
    shape: { name: 'Previous', macro: 'PassarSldPC' },
    expected: () => [{ do: 'prev' }],
  },
  {
    profile: 'subteste',
    rule: 'pc-num',
    chapter: 'ep3',
    shape: { name: '12', macro: 'PassarSldPC' },
    expected: () => [{ do: 'goto', slide: S(12, 'ep3') }],
  },
  {
    profile: 'subteste',
    rule: 'pc-nome-invalido',
    chapter: 'ep3',
    shape: { name: 'Picture 3', macro: 'PassarSldPC' },
    expected: () => [],
  },
  // --- sistema: pausa, saves, episódios ---
  { profile: 'subteste', rule: 'pause', shape: { name: 'Botao', macro: 'Pause' }, expected: () => [{ do: 'pause' }] },
  {
    profile: 'subteste',
    rule: 'unpause',
    shape: { name: 'Botao', macro: 'Despausar' },
    expected: () => [{ do: 'resume' }],
  },
  {
    profile: 'subteste',
    rule: 'save-end',
    shape: { name: '3', macro: 'Salvar' },
    expected: () => [{ do: 'completeChapter' }, { do: 'save' }],
  },
  { profile: 'subteste', rule: 'save', shape: { name: 'Salvar', macro: 'Salvar' }, expected: () => [{ do: 'save' }] },
  {
    profile: 'subteste',
    rule: 'load',
    shape: { name: 'Botao', macro: 'Carregar' },
    expected: () => [{ do: 'load', slot: 'latest' }],
  },
  {
    profile: 'subteste',
    rule: 'new-game-ep1',
    shape: { name: 'Seta', macro: 'Slide1.NovoJogo' },
    parent: 'Agrupar 1',
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'new-game-ep23',
    chapter: 'ep2',
    shape: { name: '5', macro: 'Slide1.NovoJogo' },
    expected: () => [{ do: 'goto', slide: S(5, 'ep2') }],
  },
  {
    profile: 'subteste',
    rule: 'retry-battle',
    shape: { name: 'Botao', macro: 'RecomeçarBatalha' },
    expected: () => [{ do: 'retry' }],
  },
  {
    profile: 'subteste',
    rule: 'confirm-death',
    shape: { name: 'Botao', macro: 'ConfirmarMorte' },
    expected: () => [{ do: 'gameOver', slide: S(5) }],
  },
  {
    profile: 'subteste',
    rule: 'start-ep',
    chapter: 'menu',
    shape: { name: '2', macro: 'ComeçarEp' },
    expected: () => [{ do: 'startChapter', chapter: 'ep2', mode: 'start' }],
  },
  {
    profile: 'subteste',
    rule: 'continue-ep',
    chapter: 'menu',
    shape: { name: '3', macro: 'ContinuarEp' },
    expected: () => [{ do: 'startChapter', chapter: 'ep3', mode: 'continue' }],
  },
  {
    profile: 'subteste',
    rule: 'switch-ep-1',
    chapter: 'menu',
    shape: { name: 'Botao', macro: 'TrocarEpisodio', text: 'Ep (1)' },
    expected: () => [{ do: 'goto', slide: S(4, 'menu') }],
  },
  {
    profile: 'subteste',
    rule: 'switch-ep-2',
    chapter: 'menu',
    shape: { name: 'Botao', macro: 'TrocarEpisodio', text: 'Ep (2)' },
    expected: () => [{ do: 'goto', slide: S(5, 'menu') }],
  },
  {
    profile: 'subteste',
    rule: 'switch-ep-3',
    chapter: 'menu',
    shape: { name: 'Botao', macro: 'TrocarEpisodio', text: 'Ep (3)' },
    expected: () => [{ do: 'goto', slide: S(2, 'menu') }],
  },
  // --- mundo: cartas, dungeon, identidades ---
  {
    profile: 'subteste',
    rule: 'give-card-go',
    shape: { name: 'Carta X.9', macro: 'DarCartaMaisIr' },
    expected: () => [
      {
        do: 'if',
        cond: 'has(cards, "Carta X")',
        then: [{ do: 'message', text: 'aviso-repetida' }],
        else: [
          {
            do: 'if',
            cond: 'count(cards) >= 7',
            then: [{ do: 'message', text: 'aviso-cheio' }],
            else: [
              { do: 'giveItem', list: 'cards', item: '"Carta X"', max: 7 },
              { do: 'goto', slide: S(9) },
            ],
          },
        ],
      },
    ],
  },
  {
    profile: 'subteste',
    rule: 'enter-dungeon',
    shape: { name: '9.Feita', macro: 'EntrarDungeon' },
    expected: () => [
      { do: 'if', cond: '!Feita', then: [{ do: 'goto', slide: S(9) }], else: [{ do: 'message', text: 'aviso-feita' }] },
    ],
  },
  {
    profile: 'subteste',
    rule: 'complete-dungeon',
    shape: { name: '9.50.Feita', macro: 'CompletarDungeon' },
    expected: () => [
      { do: 'setVar', name: 'Dinheiro', op: 'add', value: '50' },
      { do: 'setVar', name: 'Feita', op: 'set', value: 'true' },
      { do: 'goto', slide: S(9) },
    ],
  },
  {
    profile: 'subteste',
    rule: 'assassinar',
    shape: { name: 'Npc.11.9', macro: 'Assassinar' },
    expected: () => [
      { do: 'hide', targets: [{ identity: 'ep1:Npc' }] },
      { do: 'goto', slide: S(11) },
    ],
  },
  {
    profile: 'subteste',
    rule: 'checar-se-morreu',
    shape: { name: '9.Npc.11', macro: 'ChecarSeMorreu' },
    expected: () => [
      {
        do: 'if',
        cond: '!visible("ep1:Npc")',
        then: [{ do: 'goto', slide: S(9) }],
        else: [{ do: 'goto', slide: S(11) }],
      },
    ],
  },
  // --- teclado do ep1 e PC do ep3 ---
  {
    profile: 'subteste',
    rule: 'keypad-digit',
    shape: { name: 'Tecla', macro: 'DigitarNumero', text: '7' },
    extra: [{ id: 8, name: 'Texto', text: '' }],
    expected: (s) => [
      {
        do: 'if',
        cond: `len(textOf("${objIdOf(s, 8)}")) < 13`,
        then: [{ do: 'setText', target: objIdOf(s, 8), text: `{textOf("${objIdOf(s, 8)}")}7` }],
      },
      { do: 'if', cond: `textOf("${objIdOf(s, 8)}") == "C0D1G0"`, then: [{ do: 'goto', slide: S(548) }] },
    ],
  },
  {
    profile: 'subteste',
    rule: 'keypad-clear',
    shape: { name: 'Limpar', macro: 'LimparLetras' },
    extra: [{ id: 8, name: 'Texto', text: '12' }],
    expected: (s) => [{ do: 'setText', target: objIdOf(s, 8), text: '' }],
  },
  {
    profile: 'subteste',
    rule: 'keypad-toggle',
    shape: { name: 'Alt', macro: 'Alternar' },
    extra: [
      { id: 8, name: 'cod1' },
      { id: 9, name: 'cod2' },
    ],
    expected: (s) => [
      {
        do: 'if',
        cond: `visible("${objIdOf(s, 8)}")`,
        then: [
          { do: 'hide', targets: [objIdOf(s, 8)] },
          { do: 'show', targets: [objIdOf(s, 9)] },
        ],
        else: [
          { do: 'show', targets: [objIdOf(s, 8)] },
          { do: 'hide', targets: [objIdOf(s, 9)] },
        ],
        note: expect.any(String) as unknown as string,
      },
    ],
  },
  {
    profile: 'subteste',
    rule: 'pc-type',
    chapter: 'ep3',
    shape: { name: 'K', macro: 'InserirCrip', text: 'q' },
    extra: [{ id: 8, name: 'Load', text: '' }],
    expected: (s) => [{ do: 'setText', target: objIdOf(s, 8), text: `{textOf("${objIdOf(s, 8)}")}q` }],
  },
  {
    profile: 'subteste',
    rule: 'pc-erase',
    chapter: 'ep3',
    shape: { name: 'Apagar', macro: 'Apagar' },
    extra: [{ id: 8, name: 'Load', text: 'x' }],
    expected: (s) => [{ do: 'setText', target: objIdOf(s, 8), text: '' }],
  },
  {
    profile: 'subteste',
    rule: 'pc-check',
    chapter: 'ep3',
    shape: { name: 'Ok', macro: 'Verificar' },
    extra: [
      { id: 8, name: 'Load', text: '' },
      { id: 9, name: 'Confere', text: 'abc' },
    ],
    expected: (s) => [
      { do: 'if', cond: `textOf("${objIdOf(s, 8)}") == textOf("${objIdOf(s, 9)}")`, then: [{ do: 'next' }] },
    ],
  },
  {
    profile: 'subteste',
    rule: 'pc-master-key',
    chapter: 'ep3',
    shape: { name: 'Ok', macro: 'InserirChaveMestra' },
    expected: () => [{ do: 'if', cond: 'ep3_TextBox2 == "1234"', then: [{ do: 'goto', slide: S(175, 'ep3') }] }],
  },
  {
    profile: 'subteste',
    rule: 'pc-search',
    chapter: 'ep3',
    shape: { name: 'Ok', macro: 'Pesquisar' },
    expected: () => [
      {
        do: 'if',
        cond: 'lower(trim(ep3_TextBox1)) == "busca"',
        then: [{ do: 'next' }],
        // Aspas do VBA ("") viram uma; chaves saem dobradas (texto com interpolação).
        else: [{ do: 'message', text: 'busca "errada" {{x}}', style: 'modal' }],
      },
    ],
  },
  {
    profile: 'subteste',
    rule: 'pc-virus-msg',
    chapter: 'ep3',
    shape: { name: 'Ia', macro: 'JasminIa' },
    expected: () => [{ do: 'message', text: 'alerta', style: 'modal' }],
  },
  {
    profile: 'subteste',
    rule: 'pc-start-menu',
    chapter: 'ep3',
    shape: { name: 'Iniciar', macro: 'AbrirFecharIniciar' },
    expected: () => [
      {
        do: 'if',
        cond: 'visible("ep3:Virus")',
        then: [{ do: 'hide', targets: [{ identity: 'ep3:Virus' }] }],
        else: [{ do: 'show', targets: [{ identity: 'ep3:Virus' }] }],
      },
    ],
  },
  // --- minigames e módulos ---
  {
    profile: 'subteste',
    rule: 'random-lab',
    chapter: 'ep2',
    shape: { name: '505', macro: 'RandomLab' },
    // G8: a seta grava o destino (a porta da sala sorteada vai até ele), zera o ponto de volta da batalha (visita
    // NOVA) e sorteia a sala, tudo na MESMA lista (contrato do módulo maze; as salas são slides de módulo).
    expected: () => [
      { do: 'setVar', name: 'maze_dest', op: 'set', value: JSON.stringify(S(505, 'ep2')) },
      { do: 'setVar', name: 'maze_return', op: 'set', value: '[]' },
      { do: 'randomGoto', slides: [496, 497, 498, 499, 500, 501, 502, 503].map((n) => S(n, 'ep2')) },
    ],
  },
  {
    profile: 'subteste',
    rule: 'return-maze',
    shape: { name: 'Voltar', macro: 'RetornarLabirinto' },
    expected: () => [{ do: 'return', fallback: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'bird',
    chapter: 'ep2',
    shape: { name: 'Sub', macro: 'SetarBird' },
    expected: () => [{ do: 'goto', slide: S(573, 'ep2') }],
  },
  {
    profile: 'subteste',
    rule: 'battle-card',
    shape: { name: 'Carta1', macro: 'EscolherCarta' },
    expected: unsupported('EscolherCarta'),
  },
  {
    profile: 'subteste',
    rule: 'battle-pass',
    shape: { name: 'PassarVez', macro: 'PassarVez' },
    expected: unsupported('PassarVez'),
  },
  {
    profile: 'subteste',
    rule: 'deck-open',
    shape: { name: 'Deck', macro: 'GerenciarCartas' },
    expected: unsupported('GerenciarCartas'),
  },
  {
    profile: 'subteste',
    rule: 'deck-close',
    shape: { name: 'Sair', macro: 'SairDoGerenciamento' },
    expected: unsupported('SairDoGerenciamento'),
  },
  {
    profile: 'subteste',
    rule: 'deck-card',
    shape: { name: 'Carta1', macro: 'ModificarCarta' },
    expected: unsupported('ModificarCarta'),
  },
  {
    profile: 'subteste',
    rule: 'deck-cancel',
    shape: { name: 'Cancelar', macro: 'CancelarPainel' },
    expected: unsupported('CancelarPainel'),
  },
  {
    profile: 'subteste',
    rule: 'deck-delete',
    shape: { name: 'Apagar', macro: 'ApagarCarta' },
    expected: unsupported('ApagarCarta'),
  },
  {
    profile: 'subteste',
    rule: 'shop-open',
    shape: { name: 'Loja', macro: 'AbrirLoja' },
    expected: unsupported('AbrirLoja'),
  },
  {
    profile: 'subteste',
    rule: 'shop-buy',
    shape: { name: 'Compra1', macro: 'ComprarCarta' },
    expected: unsupported('ComprarCarta'),
  },
  {
    profile: 'subteste',
    rule: 'shop-close',
    shape: { name: 'SairLoja', macro: 'FecharLoja' },
    expected: unsupported('FecharLoja'),
  },
  {
    profile: 'subteste',
    rule: 'drop-errors',
    shape: { name: 'Botao', macro: 'NaoInterrompErros' },
    expected: () => [],
  },
  { profile: 'subteste', rule: 'drop-errors-2', shape: { name: 'Botao', macro: 'InterrompErros' }, expected: () => [] },
  // --- links NATIVOS (pseudo-macros jump:*) ---
  {
    profile: 'subteste',
    rule: 'gameover-menu',
    chapter: 'ep3',
    shape: { name: 'Retângulo 4', action: 'ppaction://hlinkshowjump?jump=firstslide', text: 'Ir para o menu' },
    expected: () => [{ do: 'endShow' }],
  },
  {
    profile: 'subteste',
    rule: 'dlg-nativa-next',
    shape: { name: 'Seta: Entalhada para a Direita 11', action: 'ppaction://hlinkshowjump?jump=nextslide' },
    parent: 'Agrupar 10',
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'subteste',
    rule: 'dlg-nativa-salto',
    shape: { name: 'Triângulo isósceles 9', action: 'ppaction://hlinksldjump', rid: 'rId9' },
    parent: 'Agrupar 7',
    rels: [{ id: 'rId9', type: 'slide', target: 'ppt/slides/slide57.xml' }],
    expected: () => [{ do: 'goto', slide: S(57) }],
  },
  // --- generic (JANTAR) ---
  {
    profile: 'generic',
    rule: 'jantar-save',
    chapter: 'cap1',
    shape: { name: 'Lixeira', macro: 'Slide215.Save' },
    expected: () => [{ do: 'save' }],
  },
  {
    profile: 'generic',
    rule: 'jantar-continue',
    chapter: 'cap1',
    shape: { name: 'Continuar', macro: 'Slide215.Continuar' },
    expected: () => [{ do: 'load', slot: 'latest' }],
  },
  {
    profile: 'generic',
    rule: 'jantar-new',
    chapter: 'cap1',
    shape: { name: 'Novo', macro: 'Slide215.NovoJogo' },
    expected: () => [{ do: 'goto', slide: S(3, 'cap1') }],
  },
  {
    profile: 'generic',
    rule: 'seta-fala-next',
    chapter: 'cap1',
    shape: { name: 'Triângulo isósceles 11', action: 'ppaction://hlinkshowjump?jump=nextslide' },
    expected: () => [{ do: 'next' }],
  },
  {
    profile: 'generic',
    rule: 'seta-fala-salto',
    chapter: 'cap1',
    shape: { name: 'Triângulo isósceles 3', action: 'ppaction://hlinksldjump', rid: 'rId3' },
    rels: [{ id: 'rId3', type: 'slide', target: 'ppt/slides/slide214.xml' }],
    expected: () => [{ do: 'goto', slide: S(214, 'cap1') }],
  },
];

describe('tabela de casos: regras de MACRO dos 3 perfis', () => {
  it('cobertura: toda regra de macro de subteste/salve/generic tem caso (e só uma vez; os perfis presentes)', () => {
    const covered = MACRO_CASES.map((c) => `${c.profile}:${c.rule}`);
    expect(new Set(covered).size).toBe(covered.length);
    const all = present.flatMap((p) => loadProfile(p).macros.map((r) => `${p}:${r.id}`));
    expect(covered.filter((c) => present.includes(c.split(':')[0] as ProfileKey)).sort()).toEqual([...all].sort());
  });

  for (const c of MACRO_CASES)
    it.skipIf(!present.includes(c.profile))(`${c.profile}:${c.rule}`, async () => {
      const chapter = c.chapter ?? (c.profile === 'generic' ? 'cap1' : 'ep1');
      const target: ShapeSpec = { id: 6, ...c.shape };
      const shapes: ShapeSpec[] = [
        c.parent ? { id: 5, name: c.parent, children: [target] } : target,
        ...(c.extra ?? []),
      ];
      const procs = c.shape.macro ? [c.shape.macro, c.shape.macro.slice(c.shape.macro.lastIndexOf('.') + 1)] : [];
      const { sctx, slide } = await build(c.profile, chapter, shapes, c.rels, procs);
      const profile: MacroRuleProfile = sctx.file.ctx.options.profile;
      const rule = profile.macros.find((r) => r.id === c.rule);
      // 1. A regra certa casa (é a mesma que o passo de avanço reavalia).
      const r = ruleOf(sctx, 6);
      expect(r?.rule).toBe(c.rule);
      expect(r?.category).toBe(rule?.category);
      expect(!!r?.advance).toBe(!!rule?.advance);
      // 2. Ações do clique (o que o IMPORTER-CORE grava no objeto).
      const x = slideShapes(sctx).find((s) => s.info.shapeId === 6);
      const acts = x?.hlinkClick
        ? (convertHyperlink(x.hlinkClick, 'click', x.info, fakeShapeContext(sctx, x.ancestors)) ?? [])
        : [];
      expect(acts).toEqual(c.expected(sctx));
      // 3. Regra de avanço: o slide vira tocar-em-qualquer-lugar com as mesmas ações.
      const out = applyShapeRules(slide, profile.shapes, sctx);
      expect(validateSlide(out).ok).toBe(true);
      expect(!!out.advance.tapAnywhere).toBe(!!rule?.advance && acts.length > 0);
      if (out.advance.tapAnywhere) {
        expect(out.advance.tapActions).toEqual(acts);
        let tagged = false;
        forEachObject(out.objects, (o) => {
          if (o.id === sctx.objectId(6)) tagged = !!o.ui && !!o.tags?.includes('advance-button');
        });
        expect(tagged).toBe(true);
      }
      // Regras `system` marcam o objeto `ui`.
      if (rule?.category === 'system') {
        let ui = false;
        forEachObject(out.objects, (o) => {
          if (o.id === sctx.objectId(6)) ui = !!o.ui;
        });
        expect(ui).toBe(true);
      }
    });

  it.skipIf(!present.includes('subteste'))(
    'negativos: a seta de fala NATIVA só vale no ep1 e com o nome do modelo; VBA sem o literal → unsupported + aviso',
    async () => {
      const arrow = (name: string): ShapeSpec[] => [
        { id: 5, name: 'Agrupar 1', children: [{ id: 6, name, action: 'ppaction://hlinkshowjump?jump=nextslide' }] },
      ];
      const ep2 = await build('subteste', 'ep2', arrow('Seta: Entalhada para a Direita 3'));
      expect(ruleOf(ep2.sctx, 6)?.rule).toBeUndefined();
      expect(applyShapeRules(ep2.slide, [], ep2.sctx).advance.tapAnywhere).toBeUndefined();
      const other = await build('subteste', 'ep1', arrow('Seta para a direita 3'));
      expect(applyShapeRules(other.slide, [], other.sctx).advance.tapAnywhere).toBeUndefined();

      const { sctx } = await build('subteste', 'ep3', [{ id: 6, name: 'Ia', macro: 'JasminIa' }], [], ['JasminIa']);
      Object.assign(sctx.file, {
        vba: { codepage: 1252, modules: [{ name: 'M', type: 'standard', code: 'Sub JasminIa()\r\nEnd Sub' }] },
      });
      const x = slideShapes(sctx)[0];
      const acts = x?.hlinkClick ? convertHyperlink(x.hlinkClick, 'click', x.info, fakeShapeContext(sctx)) : undefined;
      expect(acts?.[0]).toMatchObject({ do: 'unsupported', macro: 'JasminIa' });
      expect(sctx.file.ctx.warnings.list.map((w) => w.message).join()).toMatch(/\$vba\(JasminIa,1\).*não existe/);
    },
  );
});

// ---------------------------------------------------------------------------
// Regras de shape
// ---------------------------------------------------------------------------

/** Texto que casa com o `text` de uma regra `^Prefixo\d+$` (sem escrever o nome do jogo aqui). */
function sampleFor(rule: ShapeRule | undefined): string {
  const m = /^\^([^\\^$]+)\\d\+\$$/.exec(rule?.text ?? '');
  if (!m) throw new Error(`regra ${rule?.id}: texto ${rule?.text} não é ^Prefixo\\d+$`);
  return `${m[1]}7`;
}

interface ShapeCase {
  profile: ProfileKey;
  rules: string[];
  chapter?: ChapterId;
  shapes: (p: MacroRuleProfile) => ShapeSpec[];
  check: (out: Slide, b: Built) => void;
}

const named = (out: Slide, name: string): SceneObject | undefined => {
  let hit: SceneObject | undefined;
  forEachObject(out.objects, (o) => {
    if (!hit && o.name === name) hit = o;
  });
  return hit;
};
const removedNames = (b: Built): string[] =>
  b.sctx.file.ctx.warnings.list
    .filter((w) => w.code === 'cleanup.removed' && /shape técnico removido/.test(w.message))
    .map((w) => w.shapeName ?? '');

const SHAPE_CASES: ShapeCase[] = [
  {
    profile: 'subteste',
    rules: ['timer', 'save-shape', 'label1'],
    shapes: () => [
      { id: 2, name: 'Timer', text: '1,5' },
      { id: 3, name: 'Save', text: '9' },
      { id: 4, name: 'Label1' },
      { id: 5, name: 'Fundo' },
    ],
    check: (out, b) => {
      expect(out.objects.map((o) => o.name)).toEqual(['Fundo']);
      expect(removedNames(b).sort()).toEqual(['Label1', 'Save', 'Timer']);
    },
  },
  {
    profile: 'subteste',
    rules: ['dial'],
    shapes: () => [{ id: 2, name: 'Dial', text: 'D' }],
    check: (out) => {
      expect(out.kind).toBe('dialogue');
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['aviso', 'vitoria', 'batalha-estado'],
    shapes: () => [
      { id: 2, name: 'Aviso', text: 'x' },
      { id: 3, name: 'Vitória' },
      { id: 4, name: 'AddRem', text: '-1' },
      { id: 5, name: 'AddRemIni', text: '-2' },
      { id: 6, name: 'SuaCarta', children: [{ id: 7, name: 'Imagem' }] },
      { id: 8, name: 'CartaDele', children: [{ id: 9, name: 'Imagem' }] },
      { id: 10, name: 'Bloqueio', children: [{ id: 11, name: 'Faixa' }] },
    ],
    check: (out) => {
      expect(out.objects.map((o) => [o.name, !!o.hidden])).toEqual([
        ['Aviso', true],
        ['Vitória', true],
        ['AddRem', true],
        ['AddRemIni', true],
        ['SuaCarta', true],
        ['CartaDele', true],
        ['Bloqueio', false], // visível de propósito nas introduções (o VBA só o escondia na batalha, onde já vem oculto)
      ]);
    },
  },
  {
    profile: 'subteste',
    rules: [],
    chapter: 'ep3',
    shapes: () => [{ id: 4, name: 'AddRem', text: '-1' }],
    check: (out) => expect(out.objects[0]?.hidden).toBeUndefined(), // batalha-estado só no ep1/ep2
  },
  {
    profile: 'subteste',
    rules: ['battle-music'],
    shapes: () => [{ id: 2, name: 'BattleMusic', text: 'FaixaA' }],
    check: (out) => {
      expect(out.tags).toEqual(['battle-intro']);
      expect(out.bgm).toEqual({ track: 'FaixaA' });
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['battle-setup'],
    shapes: () => [{ id: 2, name: 'Battle' }],
    check: (out) => {
      expect(out.kind).toBe('cutscene');
      expect(out.tags).toEqual(['battle-setup']);
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['enemy-ep1'],
    shapes: () => [{ id: 2, name: 'Inimigo', text: 'Chefe' }],
    check: (out) => {
      expect(out.kind).toBe('minigame');
      expect(out.challenge).toMatchObject({
        module: 'battle',
        params: { enemy: 'Chefe' },
        onLose: [{ do: 'gameOver', slide: S(5) }],
        checkpoint: S(CURRENT - 2),
      });
      expect(out.challenge?.onWin).toEqual([
        { do: 'setVar', name: 'Dinheiro', op: 'add', value: 'table("inimigos", "Chefe", "reward")' },
        { do: 'next' },
      ]);
    },
  },
  {
    profile: 'subteste',
    rules: ['enemy-ep2'],
    chapter: 'ep2',
    shapes: () => [{ id: 2, name: 'Inimigo', text: 'Chefe' }],
    check: (out) => {
      expect(out.challenge).toMatchObject({ module: 'battle', onLose: [{ do: 'gameOver', slide: S(4, 'ep2') }] });
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['enemy-maze-ep1'],
    shapes: (p) => [{ id: 2, name: 'Inimigo', text: sampleFor(p.shapes.find((r) => r.id === 'enemy-maze-ep1')) }],
    check: (out) => {
      // Encontro do labirinto: a regra de encontro vem DEPOIS de enemy-ep1 e define o desafio (a vitória
      // VOLTA ao labirinto); o marcador sai (enemy-ep1/enemy-leftover).
      expect(out.challenge?.params).toMatchObject({ encounter: true });
      expect(out.challenge?.onWin.at(-1)).toEqual({ do: 'return', fallback: 'next' });
    },
  },
  {
    profile: 'subteste',
    rules: ['enemy-maze-ep2'],
    chapter: 'ep2',
    shapes: (p) => [{ id: 2, name: 'Inimigo', text: sampleFor(p.shapes.find((r) => r.id === 'enemy-maze-ep2')) }],
    check: (out) => {
      expect(out.challenge?.params).toMatchObject({ encounter: true });
      expect(out.challenge?.onLose).toEqual([{ do: 'gameOver', slide: S(4, 'ep2') }]);
    },
  },
  {
    profile: 'subteste',
    rules: ['enemy-leftover'],
    chapter: 'ep3',
    shapes: () => [{ id: 2, name: 'Inimigo', text: '' }],
    check: (out) => {
      expect(out.challenge).toBeUndefined();
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['maze-ep1'],
    shapes: () => [{ id: 2, name: 'Lab' }],
    check: (out) => {
      expect(out.tags).toEqual(['maze']);
      expect(out.challenge).toMatchObject({ module: 'maze', onWin: [{ do: 'goto', slide: S(839) }] });
    },
  },
  {
    profile: 'subteste',
    rules: ['maze-ep2-room'],
    chapter: 'ep2',
    shapes: () => [{ id: 2, name: 'Lab2' }],
    check: (out) => {
      expect([out.kind, out.tags]).toEqual(['minigame', ['maze-room']]);
      expect(out.objects).toEqual([]);
    },
  },
  {
    profile: 'subteste',
    rules: ['dinheiros'],
    shapes: () => [{ id: 2, name: 'Dinheiros', text: '0 C' }],
    check: (out, b) =>
      expect(out.onEnter).toEqual([{ do: 'setText', target: b.sctx.objectId(2), text: '{Dinheiro} C' }]),
  },
  {
    profile: 'subteste',
    rules: ['virus'],
    chapter: 'ep3',
    shapes: () => [{ id: 2, name: 'Virus', children: [{ id: 3, name: 'Janela' }] }],
    check: (out) => expect(out.objects[0]?.identity).toBe('ep3:Virus'),
  },
  // --- Salve ---
  {
    profile: 'salve',
    rules: ['caixa', 'teleporte'],
    chapter: 'salve',
    shapes: () => [
      { id: 2, name: 'Caixa', text: 'fala' },
      { id: 3, name: 'TP', text: '9' },
    ],
    check: (out) => {
      expect(out.kind).toBe('dialogue');
      expect(out.advance).toEqual({
        onClick: false,
        tapAnywhere: true,
        tapActions: [{ do: 'goto', slide: S(9, 'salve') }],
      });
      expect(out.objects.map((o) => o.name)).toEqual(['Caixa']);
    },
  },
  {
    profile: 'salve',
    rules: ['ficha-g', 'ficha-gt'],
    chapter: 'salve',
    shapes: () => [
      { id: 2, name: 'Caixa', text: 'fala' },
      { id: 3, name: 'G', text: 'G' },
      { id: 4, name: 'GT', text: '123' },
    ],
    check: (out) => {
      expect(out.input).toEqual({ chart: [{ do: 'call', slide: S(123, 'salve') }] });
      expect(out.objects.map((o) => [o.name, o.tags])).toEqual([
        ['Caixa', undefined],
        ['G', ['hint-chart']],
      ]);
    },
  },
  {
    profile: 'salve',
    rules: [],
    chapter: 'salve',
    // GT sem G (menu de escolha): a tecla G não fazia nada no VBA (Core.TemG) → sem ficha.
    shapes: () => [
      { id: 2, name: 'Escolha', text: 'z' },
      { id: 4, name: 'GT', text: '123' },
    ],
    check: (out) => {
      expect(out.input).toBeUndefined();
      expect(out.objects.map((o) => o.name)).toEqual(['Escolha']);
    },
  },
  {
    profile: 'salve',
    rules: ['voltar-v'],
    chapter: 'salve',
    shapes: () => [{ id: 2, name: 'V', text: '' }],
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
    profile: 'salve',
    rules: ['escolha', 'opcao-simples', 'opcao-requisito'],
    chapter: 'salve',
    shapes: () => [
      { id: 2, name: 'Escolha', text: 'z' },
      { id: 3, name: '#2.11.-1.2', text: 'b', y: 200 },
      { id: 4, name: '#1.9.0', text: 'a', y: 100 },
    ],
    check: (out, b) => {
      expect(out.tags).toEqual(['choice-menu']);
      expect(out.choices?.items).toEqual([b.sctx.objectId(4), b.sctx.objectId(3)]);
      expect(named(out, '#1.9.0')?.on?.click).toEqual([{ do: 'goto', slide: S(9, 'salve') }]);
      expect(named(out, '#2.11.-1.2')?.on?.click).toEqual([
        { do: 'setVar', name: 'Alt', op: 'add', value: '-1' },
        { do: 'goto', slide: S(11, 'salve') },
      ]);
      expect(named(out, '#2.11.-1.2')?.enabledWhen).toBe('-1 == 0 || Alt >= 2');
    },
  },
  {
    profile: 'salve',
    rules: ['cursor', 'obstaculo-marcador'],
    chapter: 'salve',
    shapes: () => [
      { id: 2, name: 'Cursor' },
      { id: 3, name: 'Morte', text: '77' },
      { id: 4, name: '*1' },
    ],
    check: (out) => {
      expect(out.kind).toBe('minigame');
      expect(out.challenge).toMatchObject({ module: 'surgery', onLose: [{ do: 'goto', slide: S(77, 'salve') }] });
      expect(named(out, '*1')?.hidden).toBe(true);
    },
  },
  {
    profile: 'salve',
    rules: ['timer', 'icon', 'label1'],
    chapter: 'salve',
    shapes: () => [
      { id: 2, name: 'Timer' },
      { id: 3, name: 'Icon' },
      { id: 4, name: 'Label1' },
    ],
    check: (out) => expect(out.objects).toEqual([]),
  },
  // --- generic ---
  {
    profile: 'generic',
    rules: ['label1'],
    chapter: 'cap1',
    shapes: () => [{ id: 2, name: 'Label1' }],
    check: (out) => expect(out.objects).toEqual([]),
  },
];

describe('tabela de casos: regras de SHAPE dos 3 perfis', () => {
  it('cobertura: toda regra de shape tem caso (os perfis presentes)', () => {
    const covered = new Set(SHAPE_CASES.flatMap((c) => c.rules.map((r) => `${c.profile}:${r}`)));
    const all = present.flatMap((p) => loadProfile(p).shapes.map((r) => `${p}:${r.id}`));
    expect(all.filter((r) => !covered.has(r))).toEqual([]);
  });

  for (const c of SHAPE_CASES)
    it.skipIf(!present.includes(c.profile))(
      `${c.profile}: ${c.rules.join(', ') || '(negativo)'} (${c.chapter ?? 'ep1'})`,
      async () => {
        const profile = loadProfile(c.profile);
        const b = await build(c.profile, c.chapter ?? 'ep1', c.shapes(profile));
        const out = applyShapeRules(b.slide, profile.shapes, b.sctx);
        expect(validateSlide(out).ok).toBe(true);
        c.check(out, b);
      },
    );
});

describe('W19 (PPTX-09/13): as regras do JANTAR no perfil genérico só valem no JANTAR — reconhecido pela marca do arquivo', () => {
  const seta: ShapeSpec = { id: 6, name: 'Triângulo isósceles 3', action: 'ppaction://hlinkshowjump?jump=nextslide' };
  const shapes = (b: Built): ShapeRule[] => b.sctx.file.ctx.options.profile.shapes;
  /** IDs que o editor dá ao JANTAR pelo nome do arquivo (ex. inventado "Jantar versão final.pptm"; com um "jantar" na pasta). */
  const EDITOR_IDS = ['jantar-versao-final', 'jantar-2'];

  it('outro jogo (sem a marca), com QUALQUER ID — até "jantar": a seta com Próximo slide é um botão comum', async () => {
    for (const id of ['ilha', 'jantar']) {
      const b = await build('generic', 'cap1', [seta], [], [], id, false);
      expect(ruleOf(b.sctx, 6)?.rule, id).toBeUndefined();
      const out = applyShapeRules(b.slide, shapes(b), b.sctx);
      // sem o conserto do PPTX-09: { onClick: false, tapAnywhere: true, tapActions: [next] } — tocar na areia = "desistir"
      expect(out.advance, id).toEqual({ onClick: false });
      expect(out.objects[0]?.on?.click, id).toEqual([{ do: 'next' }]);
      expect(out.objects[0]?.tags, id).toBeUndefined();
    }
  });

  it('o JANTAR com o ID que o EDITOR dá (jantar-versao-final, jantar-2) continua com a seta de toque', async () => {
    // sem a correção final (filtro pelo ID): o slide ficava { onClick: false } e só o triângulo avançava (quiosque)
    for (const id of ['jantar', ...EDITOR_IDS]) {
      const b = await build('generic', 'cap1', [seta], [], [], id);
      expect(ruleOf(b.sctx, 6)?.rule, id).toBe('seta-fala-next');
      const out = applyShapeRules(b.slide, shapes(b), b.sctx);
      expect(out.advance, id).toMatchObject({ tapAnywhere: true, tapActions: [{ do: 'next' }] });
    }
  });

  it('Label1: fica no outro jogo (sem "shape técnico removido"); sai do JANTAR com o ID do editor', async () => {
    const other = await build('generic', 'cap1', [{ id: 2, name: 'Label1' }], [], [], 'jantar', false);
    expect(applyShapeRules(other.slide, shapes(other), other.sctx).objects.map((o) => o.name)).toEqual(['Label1']);
    expect(removedNames(other)).toEqual([]);
    for (const id of EDITOR_IDS) {
      const b = await build('generic', 'cap1', [{ id: 2, name: 'Label1' }], [], [], id);
      expect(applyShapeRules(b.slide, shapes(b), b.sctx).objects, id).toEqual([]);
      expect(removedNames(b), id).toEqual(['Label1']);
    }
  });

  it('Salvar/Continuar/Novo jogo do Slide215: no JANTAR com o ID do editor viram save/load/goto; marca incompleta não é o JANTAR', async () => {
    const cases: [string, string, Action[]][] = [
      ['Lixeira', 'Slide215.Save', [{ do: 'save' }]],
      ['Continuar', 'Slide215.Continuar', [{ do: 'load', slot: 'latest' }]],
      ['Novo', 'Slide215.NovoJogo', [{ do: 'goto', slide: S(3, 'cap1') }]],
    ];
    for (const [name, macro, actions] of cases) {
      const b = await build('generic', 'cap1', [{ id: 6, name, macro }], [], [], 'jantar-versao-final');
      // sem a correção final: unsupported "sem regra no perfil" ("Disponível numa próxima versão") + macroUnresolved
      expect(ruleOf(b.sctx, 6)?.actions, macro).toEqual(actions);
      expect(
        b.sctx.file.ctx.warnings.list.filter((w) => w.code === 'action.macroUnresolved'),
        macro,
      ).toEqual([]);
    }
    // um jogo com SÓ um Slide215.Save (sem Continuar/NovoJogo) não é o JANTAR, nem com o ID "jantar"
    const b = await build(
      'generic',
      'cap1',
      [{ id: 6, name: 'Lixeira', macro: 'Slide215.Save' }],
      [],
      ['Slide215.Save', 'Save'],
      'jantar',
      false,
    );
    expect(ruleOf(b.sctx, 6)?.rule).toBeUndefined();
    expect(b.sctx.file.ctx.warnings.list.some((w) => w.code === 'action.macroUnresolved')).toBe(true);
  });

  it('os ajustes por número de slide (params.slides 215/525) também: pela marca, não pelo ID', () => {
    const profile = loadBuiltinProfile('generic');
    const params = profileParams(profile);
    expect(params.projectMarks).toEqual({ jantar: expect.objectContaining({ vba: JANTAR_MARK }) });
    const file = (projectId: string, procs: string[]): ProjectFile => ({
      ctx: { options: { profile, projectId } },
      vbaProcedures: new Set(procs),
    });
    const at = (f: ProjectFile, n: number) => slideParam(params, 'cap1', n, (p) => appliesToFile(p, f));
    for (const id of ['jantar', ...EDITOR_IDS]) {
      expect(at(file(id, JANTAR_MARK), 215)?.touchStartZone, id).toBeDefined();
      expect(at(file(id, JANTAR_MARK), 525)?.hoverGoals, id).toBeDefined();
    }
    expect(at(file('jantar', ['Slide215.Save']), 215)).toBeUndefined();
    expect(at(file('ilha', []), 215)).toBeUndefined();
    // sem quem diga o jogo, o ajuste com `projects` não vale
    expect(slideParam(params, 'cap1', 215)).toBeUndefined();
  });

  it('perfil SEM marca para o jogo: vale o ID da importação (o filtro de antes); marca malformada é ignorada', () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'proprio',
      title: 'Próprio',
      macros: [],
      shapes: [],
      params: { projectMarks: { vazio: { vba: [] }, torto: { vba: 'Mod.Proc' }, ok: { vba: ['mod.proc'] } } },
    } as unknown as MacroRuleProfile;
    expect(Object.keys(profileParams(profile).projectMarks)).toEqual(['ok']);
    const f = (projectId: string, procs: string[] = []): ProjectFile => ({
      ctx: { options: { profile, projectId } },
      vbaProcedures: new Set(procs),
    });
    expect(appliesToFile(undefined, f('qualquer'))).toBe(true);
    expect(appliesToFile(['meujogo'], f('meujogo'))).toBe(true);
    expect(appliesToFile(['meujogo'], f('outro'))).toBe(false);
    // com marca: o VBA decide (sem diferenciar maiúsculas), não o ID
    expect(fileIsProject(f('ok', []), 'ok')).toBe(false);
    expect(fileIsProject(f('outro', ['Mod.Proc']), 'ok')).toBe(true);
    // a marca vazia/torta não vale como marca: `vazio` e `torto` caem no ID
    expect(fileIsProject(f('vazio'), 'vazio')).toBe(true);
    expect(fileIsProject(f('outro'), 'torto')).toBe(false);
  });
});
