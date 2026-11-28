/**
 * Validadores de TODOS os tipos do formato. Cada `object<T>` é verificado pelo
 * compilador contra a interface T (ver `schema.ts`): se um tipo mudar, isto não compila
 * até ser atualizado.
 */
import { ARTISTIC_LIMITS, isArtisticEffectId, SLIDE_FILTER_PRESET_IDS } from '../artistic.ts';
import { COLOR_RE } from '../color.ts';
import { FORMAT_ID, MAX_SAVE_SLOTS, ORIGIN_RAW_MAX_CHARS } from '../constants.ts';
import { parseTemplate } from '../expr/template.ts';
import { checkExpr, functionIssues } from '../game-functions.ts';
import { valueFitsVariableType } from '../settings.ts';
import {
  ASSET_ID_RE,
  CHAPTER_ID_RE,
  LAYOUT_ID_RE,
  LOGIC_ID_RE,
  OBJECT_ID_RE,
  SAVE_SLOT_RE,
  SECTION_ID_RE,
  SLIDE_ID_RE,
  TABLE_ID_RE,
  TRACK_ID_RE,
  VARIABLE_NAME_RE,
} from '../ids.ts';
import type { BuildEngineInfo, BuildManifest, BuiltFile, BuiltFilePackRef, MediaPackInfo } from '../types/build.ts';
import type {
  Action,
  ActionBase,
  ObjectRef,
  RandomGotoAction,
  SetImageAction,
  SoundAction,
  StartChapterAction,
} from '../types/actions.ts';
import type { Insets, Rect, RectAlign } from '../types/common.ts';
import type { CustomGeometry, CustomPath, Geometry, PathCommand, PresetGeometry } from '../types/geometry.ts';
import type {
  ActionTemplate,
  ChapterImportStats,
  FidelitySummary,
  FlowSummary,
  FontUsage,
  ImportReport,
  ImportWarning,
  MacroRule,
  MacroRuleProfile,
  MacroUsage,
  Patch,
  PatchFile,
  PatchOp,
  PatchTarget,
  ShapeRule,
  UnresolvedRef,
  WarningCode,
  WeightReport,
} from '../types/import.ts';
import { WARNING_CODES } from '../types/import.ts';
import { forEachObject } from '../walk.ts';
import type {
  ComponentMark,
  ComponentParams,
  ControlObject,
  ControlSpec,
  MeterControl,
  GroupObject,
  HotspotObject,
  ImageObject,
  Interactions,
  MediaObject,
  MediaSpec,
  ObjectBase,
  ObjectOrigin,
  RasterImage,
  SceneObject,
  SensitiveImage,
  ShapeObject,
} from '../types/objects.ts';
import type { ArtisticEffectId } from '../artistic.ts';
import type {
  ArtisticParams,
  ColorOp,
  Effects,
  Fill,
  GradientFill,
  GradientStop,
  Glow,
  ImageFill,
  ImageRef,
  ImageTile,
  InnerShadow,
  Line,
  LineDash,
  LineEnd,
  NoFill,
  OuterShadow,
  PatternFill,
  Reflection,
  Scene3D,
  SolidFill,
} from '../types/paint.ts';
import type {
  AssetDerivation,
  AssetEntry,
  AssetOrigin,
  Chapter,
  ChapterHud,
  Character,
  FontFaceDef,
  FontSettings,
  FontSubstitution,
  GameOption,
  ImportInfo,
  ImportSource,
  InputBinding,
  InputSettings,
  LayoutDef,
  LayoutEffect,
  LayoutEntrance,
  LayoutSlot,
  LayoutTypewriter,
  ModuleDecl,
  PlayerSettings,
  Project,
  ProjectCover,
  SaveFixup,
  SaveFixupOp,
  Section,
  SectionFile,
  TableColumn,
  TableDef,
  TrackDef,
  VariableDef,
} from '../types/project.ts';
import type {
  CallFrame,
  CheckpointData,
  PassageState,
  PlayerPrefs,
  PlayerProfile,
  SaveData,
  WorldOverride,
  WorldState,
} from '../types/save.ts';
import type {
  Advance,
  BgmCue,
  Challenge,
  ChoiceMenu,
  DialogueLine,
  LineFit,
  LineRun,
  ModuleRef,
  ObjectOverride,
  Slide,
  SlideInheritance,
  SlideFilter,
  SlideOrigin,
  SlideTimer,
  SoundRef,
  StartZone,
  Transition,
  Watch,
} from '../types/slide.ts';
import type { Bullet, Paragraph, Run, RunStyle, Spacing, TabStop, TextBody, TextLink } from '../types/text.ts';
import type {
  PlayerTheme,
  ThemeButtonImages,
  ThemeColors,
  ThemeFonts,
  ThemeImages,
  ThemePalette,
} from '../types/theme.ts';
import type {
  AnimBehavior,
  AnimEffectBehavior,
  AnimMotionBehavior,
  AnimRotBehavior,
  AnimScaleBehavior,
  AnimValue,
  Behavior,
  BuildInfo,
  CmdBehavior,
  Effect,
  EffectGroup,
  EffectTarget,
  InteractiveSequence,
  Iterate,
  Keyframe,
  SetBehavior,
  TimeFilter,
  Timeline,
  UnsupportedBehavior,
} from '../types/timeline.ts';
import {
  array,
  boolean,
  custom,
  json,
  jsonObject,
  lazy,
  literal,
  nullValue,
  nullable,
  number,
  object,
  optional,
  record,
  refine,
  string,
  tagged,
  tuple,
  union,
  type Validator,
  type Issue,
} from './schema.ts';

// ---------------------------------------------------------------------------
// Primitivos
// ---------------------------------------------------------------------------

export const colorV = string({ pattern: COLOR_RE, desc: 'cor #RRGGBB[AA]' });
export const slideIdV = string({ pattern: SLIDE_ID_RE, desc: 'ID de slide' });
export const objectIdV = string({ pattern: OBJECT_ID_RE, desc: 'ID de objeto' });
export const chapterIdV = string({ pattern: CHAPTER_ID_RE, desc: 'ID de capítulo' });
export const sectionIdV = string({ pattern: SECTION_ID_RE, desc: 'ID de seção' });
export const assetIdV = string({ pattern: ASSET_ID_RE, desc: 'ID de asset (16 hex)' });
export const trackIdV = string({ pattern: TRACK_ID_RE, desc: 'ID de faixa' });
export const varNameV = string({ pattern: VARIABLE_NAME_RE, desc: 'nome de variável' });
const nonEmpty = string({ min: 1 });
const ptV = number({ desc: 'pt' });
const degV = number({ desc: 'graus' });
const msV = number({ min: 0, desc: 'ms' });
const fractionV = number({ desc: 'fração' });
const unitV = number({ min: 0, max: 1, desc: 'fração 0..1' });
const intV = number({ int: true });
const positiveV = refine(number({ desc: 'número > 0' }), (n) => (n > 0 ? null : `esperado > 0, veio ${n}`));

/**
 * Expressão do JOGO: sintaxe + funções conhecidas com a aridade certa (`GAME_FUNCTIONS` e
 * embutidas). Função desconhecida = erro.
 */
export const exprV: Validator<string> = refine(string({ desc: 'expressão' }), (s) => checkExpr(s, 'game'));

/**
 * F6 — condição de GATILHO (`Watch.when`, `Slide.showWhen`, `Advance.when`, `Section.conditional`):
 * o contexto `game` SEM `slideTime()` nem `rand()` (mudam sem "mudança" — "use um temporizador").
 */
export const triggerExprV: Validator<string> = refine(string({ desc: 'condição de regra' }), (s) =>
  checkExpr(s, 'trigger'),
);

/** Expressão avaliada contra o PERFIL do jogador (`Chapter.unlockWhen`): só `completed`/`flag`. */
export const profileExprV: Validator<string> = refine(string({ desc: 'expressão de perfil' }), (s) =>
  checkExpr(s, 'profile'),
);

/** Texto com interpolação `{expr}` (expressões do jogo). */
export const templateV: Validator<string> = refine(string({ desc: 'texto com {expressões}' }), (s) => {
  try {
    const issues = parseTemplate(s).flatMap((p) => ('expr' in p ? functionIssues(p.expr, 'game') : []));
    return issues.length ? `texto com interpolação: ${issues.join('; ')}` : null;
  } catch (e) {
    return `texto com interpolação inválido: ${(e as Error).message}`;
  }
});

const insetsV = object<Insets>('margens', { l: number(), t: number(), r: number(), b: number() });
const rectV = object<Rect>('retângulo', { x: number(), y: number(), w: number({ min: 0 }), h: number({ min: 0 }) });
const rectAlignV: Validator<RectAlign> = literal('tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br');
const pair = tuple<[number, number]>(number(), number());

/** XML original por elemento (`origin.raw`), com limite de tamanho por entrada. */
const originRawV = record(string({ max: ORIGIN_RAW_MAX_CHARS, desc: 'XML original' }));

// ---------------------------------------------------------------------------
// Pintura
// ---------------------------------------------------------------------------

const artisticEffectIdV = custom<ArtisticEffectId>('efeito artístico', (v, path, issues) => {
  if (!isArtisticEffectId(v))
    issues.push({ path, message: `efeito artístico desconhecido: ${JSON.stringify(v)}`, severity: 'error' });
});

const artisticParamValueV = union(
  'valor de parâmetro',
  number(),
  boolean(),
  string({ pattern: ARTISTIC_LIMITS.paramTextRe, max: 32, desc: 'cor #RRGGBB[AA] ou opção kebab-case' }),
);

const artisticParamsV = refine(
  record(artisticParamValueV, string({ pattern: ARTISTIC_LIMITS.paramKeyRe, desc: 'nome de parâmetro (camelCase)' })),
  (p: ArtisticParams) =>
    Object.keys(p).length > ARTISTIC_LIMITS.maxParams
      ? `no máximo ${ARTISTIC_LIMITS.maxParams} parâmetros por efeito`
      : null,
);

export const colorOpV = tagged<ColorOp, 'op'>('operação de cor', 'op', {
  // F7 (W15): `tolerance` opcional (fração 0..1 por canal; ausente = a do PowerPoint pelo formato de origem)
  clrChange: { op: literal('clrChange'), from: colorV, to: colorV, tolerance: optional(unitV) },
  duotone: { op: literal('duotone'), dark: colorV, light: colorV },
  grayscale: { op: literal('grayscale') },
  biLevel: { op: literal('biLevel'), threshold: unitV },
  lum: { op: literal('lum'), bright: number({ min: -1, max: 1 }), contrast: number({ min: -1, max: 1 }) },
  // Efeitos Artísticos (27/10/2026 — docs/EFEITOS_ARTISTICOS.md): ID conhecido, mistura 0..1, parâmetros curtos, semente
  artistic: {
    op: literal('artistic'),
    effect: artisticEffectIdV,
    amount: optional(unitV),
    params: optional(artisticParamsV),
    seed: optional(number({ min: 0, max: ARTISTIC_LIMITS.seedMax, int: true, desc: 'semente' })),
  },
});

/** Lista de operações de cor: no máximo `ARTISTIC_LIMITS.maxPerImage` efeitos artísticos. */
const colorOpsV = refine(array(colorOpV), (ops) => {
  const n = ops.filter((o) => o.op === 'artistic').length;
  return n > ARTISTIC_LIMITS.maxPerImage
    ? `no máximo ${ARTISTIC_LIMITS.maxPerImage} efeitos artísticos por imagem (veio ${n})`
    : null;
});

export const imageRefV = object<ImageRef>('referência de imagem', {
  asset: assetIdV,
  crop: optional(insetsV),
  alpha: optional(unitV),
  colorOps: optional(colorOpsV),
  svg: optional(assetIdV),
});

const noFillV = object<NoFill>('sem preenchimento', { type: literal('none') });
const solidFillV = object<SolidFill>('preenchimento sólido', { type: literal('solid'), color: colorV });
const gradientStopV = object<GradientStop>('parada de gradiente', { pos: fractionV, color: colorV });
const gradientFillV = object<GradientFill>('gradiente', {
  type: literal('gradient'),
  kind: literal('linear', 'radial', 'rect', 'shape'),
  angle: optional(degV),
  scaled: optional(boolean()),
  focus: optional(insetsV),
  tileRect: optional(insetsV),
  stops: array(gradientStopV, { min: 1 }),
  rotateWithShape: optional(boolean()),
});
const imageTileV = object<ImageTile>('lado a lado', {
  w: positiveV,
  h: positiveV,
  offsetX: ptV,
  offsetY: ptV,
  flip: optional(literal('none', 'x', 'y', 'xy')),
  align: optional(rectAlignV),
});
const imageFillV = refine(
  object<ImageFill>('preenchimento com imagem', {
    type: literal('image'),
    image: imageRefV,
    mode: literal('stretch', 'tile'),
    stretchInsets: optional(insetsV),
    tile: optional(imageTileV),
    rotateWithShape: optional(boolean()),
  }),
  (f) => (f.mode === 'tile' && !f.tile ? 'mode "tile" exige o campo tile (tamanho resolvido em pt)' : null),
);
const patternFillV = object<PatternFill>('padrão', {
  type: literal('pattern'),
  preset: nonEmpty,
  fg: colorV,
  bg: colorV,
});

export const fillV = tagged<Fill, 'type'>('preenchimento', 'type', {
  none: noFillV,
  solid: solidFillV,
  gradient: gradientFillV,
  image: imageFillV,
  pattern: patternFillV,
});

const lineDashV: Validator<LineDash> = union(
  'tracejado',
  literal(
    'solid',
    'dot',
    'dash',
    'lgDash',
    'dashDot',
    'lgDashDot',
    'lgDashDotDot',
    'sysDash',
    'sysDot',
    'sysDashDot',
    'sysDashDotDot',
  ),
  object<{ custom: { dash: number; space: number }[] }>('tracejado personalizado', {
    custom: array(
      object<{ dash: number; space: number }>('traço', { dash: number({ min: 0 }), space: number({ min: 0 }) }),
    ),
  }),
);

const lineEndV = object<LineEnd>('ponta de linha', {
  type: literal('none', 'triangle', 'stealth', 'diamond', 'oval', 'arrow'),
  w: optional(literal('sm', 'med', 'lg')),
  len: optional(literal('sm', 'med', 'lg')),
});

export const lineV = object<Line>('contorno', {
  width: number({ min: 0 }),
  fill: union('cor de contorno', solidFillV, gradientFillV),
  dash: optional(lineDashV),
  cap: optional(literal('flat', 'round', 'square')),
  join: optional(literal('round', 'bevel', 'miter')),
  compound: optional(literal('sng', 'dbl', 'thickThin', 'thinThick', 'tri')),
  align: optional(literal('ctr', 'in')),
  head: optional(lineEndV),
  tail: optional(lineEndV),
});

const outerShadowV = object<OuterShadow>('sombra externa', {
  color: colorV,
  blur: number({ min: 0 }),
  dist: number({ min: 0 }),
  dir: degV,
  sx: optional(number()),
  sy: optional(number()),
  kx: optional(degV),
  ky: optional(degV),
  align: optional(rectAlignV),
  rotateWithShape: optional(boolean()),
});
const innerShadowV = object<InnerShadow>('sombra interna', {
  color: colorV,
  blur: number({ min: 0 }),
  dist: number({ min: 0 }),
  dir: degV,
});
const glowV = object<Glow>('brilho', { color: colorV, radius: number({ min: 0 }) });
const reflectionV = object<Reflection>('reflexo', {
  blur: number({ min: 0 }),
  startAlpha: unitV,
  startPos: unitV,
  endAlpha: unitV,
  endPos: unitV,
  dist: number(),
  dir: degV,
  fadeDir: degV,
  sx: number(),
  sy: number(),
  kx: degV,
  ky: degV,
  align: rectAlignV,
  rotateWithShape: boolean(),
});
const scene3dV = object<Scene3D>('câmera 3D', {
  camera: string({ pattern: /^[A-Za-z0-9]+$/, desc: 'preset de câmera OOXML' }),
  lat: degV,
  lon: degV,
  rev: degV,
  fov: optional(number({ min: 0, max: 180 })),
  zoom: optional(number({ min: 0 })),
});
export const effectsV = object<Effects>('efeitos', {
  outerShadow: optional(outerShadowV),
  innerShadow: optional(innerShadowV),
  glow: optional(glowV),
  softEdge: optional(object<{ radius: number }>('borda suave', { radius: number({ min: 0 }) })),
  reflection: optional(reflectionV),
  scene3d: optional(scene3dV),
});

// ---------------------------------------------------------------------------
// Geometria
// ---------------------------------------------------------------------------

const pathCommandV = custom<PathCommand>('comando de caminho', (v, path, issues) => {
  const arity: Record<string, number> = { M: 2, L: 2, C: 6, Q: 4, A: 4, Z: 0 };
  if (!Array.isArray(v) || typeof v[0] !== 'string' || !(v[0] in arity)) {
    issues.push({ path, message: 'comando de caminho inválido (esperado ["M",x,y] etc.)', severity: 'error' });
    return;
  }
  const n = arity[v[0]] as number;
  if (v.length !== n + 1 || v.slice(1).some((x) => typeof x !== 'number' || !Number.isFinite(x))) {
    issues.push({ path, message: `comando "${v[0]}" espera ${n} números`, severity: 'error' });
  }
});

const customPathV = object<CustomPath>('caminho', {
  w: positiveV,
  h: positiveV,
  fill: optional(literal('norm', 'none', 'lighten', 'lightenLess', 'darken', 'darkenLess')),
  stroke: optional(boolean()),
  commands: array(pathCommandV),
});
const presetGeometryV = object<PresetGeometry>('forma pronta', {
  preset: string({ pattern: /^[A-Za-z0-9]+$/, desc: 'nome de preset OOXML' }),
  adjust: optional(record(number())),
});
const customGeometryV = object<CustomGeometry>('forma livre', {
  custom: object<CustomGeometry['custom']>('forma livre', {
    paths: array(customPathV, { min: 1 }),
    textRect: optional(
      object<{ l: number; t: number; r: number; b: number }>('retângulo de texto', {
        l: number(),
        t: number(),
        r: number(),
        b: number(),
      }),
    ),
  }),
});
export const geometryV = custom<Geometry>('geometria', (v, path, issues) => {
  if (typeof v === 'object' && v !== null && 'preset' in v) presetGeometryV.check(v, path, issues);
  else customGeometryV.check(v, path, issues);
});

// ---------------------------------------------------------------------------
// Ações (recursivas)
// ---------------------------------------------------------------------------

export const actionV: Validator<Action> = lazy('ação', () => actionUnionV);
const actionsV = array(actionV);
const saveSlotV = string({ pattern: SAVE_SLOT_RE, desc: 'slot de save (1..99, quick, auto, auto:<capítulo>)' });
/** Resultados com nome de módulo/desafio (`win`/`lose`/`skip` têm campos próprios). */
const outcomesV = refine(
  record(actionsV, string({ pattern: /^[A-Za-z_][A-Za-z0-9_-]*$/, desc: 'nome de resultado' })),
  (o) =>
    ['win', 'lose', 'skip'].some((k) => Object.hasOwn(o, k))
      ? 'outcomes não usa win/lose/skip (use onWin/onLose/onSkip)'
      : null,
);

const objectRefV: Validator<ObjectRef> = union(
  'alvo de objeto',
  objectIdV,
  object<{ identity: string }>('identidade', { identity: nonEmpty }),
);

const base = {
  when: optional(exprV),
  note: optional(string()),
} satisfies { [K in keyof ActionBase]-?: Validator<ActionBase[K]> };

const actionUnionV = tagged<Action, 'do'>('ação', 'do', {
  goto: { ...base, do: literal('goto'), slide: slideIdV },
  next: { ...base, do: literal('next') },
  prev: { ...base, do: literal('prev') },
  first: { ...base, do: literal('first') },
  last: { ...base, do: literal('last') },
  lastViewed: { ...base, do: literal('lastViewed') },
  endShow: { ...base, do: literal('endShow') },
  call: { ...base, do: literal('call'), slide: slideIdV },
  // depois da F8 (PE34): `else` = a reserva com a pilha vazia
  return: { ...base, do: literal('return'), fallback: optional(literal('next', 'none')), else: optional(actionsV) },
  randomGoto: refine(
    object<RandomGotoAction>('randomGoto', {
      ...base,
      do: literal('randomGoto'),
      slides: array(slideIdV, { min: 1 }),
      weights: optional(array(number({ min: 0 }))),
    }),
    (a) => (a.weights && a.weights.length !== a.slides.length ? 'weights deve ter o mesmo tamanho de slides' : null),
  ),
  url: { ...base, do: literal('url'), href: string({ pattern: /^(https?:|mailto:)/, desc: 'URL http(s)/mailto' }) },
  media: {
    ...base,
    do: literal('media'),
    target: objectIdV,
    op: literal('play', 'pause', 'toggle', 'stop'),
    fromMs: optional(msV),
  },
  sound: refine(
    object<SoundAction>('sound', {
      ...base,
      do: literal('sound'),
      asset: optional(assetIdV),
      volume: optional(unitV),
      stopAll: optional(boolean()),
    }),
    (a) => (!a.asset && !a.stopAll ? 'sound precisa de asset ou stopAll' : null),
  ),
  music: {
    ...base,
    do: literal('music'),
    track: nullable(trackIdV),
    fadeMs: optional(msV),
    volume: optional(unitV),
    restart: optional(boolean()),
  },
  setVar: { ...base, do: literal('setVar'), name: varNameV, op: literal('set', 'add'), value: exprV },
  if: { ...base, do: literal('if'), cond: exprV, then: actionsV, else: optional(actionsV) },
  giveItem: {
    ...base,
    do: literal('giveItem'),
    list: varNameV,
    item: exprV,
    max: optional(number({ min: 1, int: true })),
    onFull: optional(actionsV),
  },
  removeItem: { ...base, do: literal('removeItem'), list: varNameV, item: exprV },
  show: { ...base, do: literal('show'), targets: array(objectRefV, { min: 1 }), fadeMs: optional(msV) },
  hide: { ...base, do: literal('hide'), targets: array(objectRefV, { min: 1 }), fadeMs: optional(msV) },
  setText: { ...base, do: literal('setText'), target: objectRefV, text: templateV },
  setImage: refine(
    object<SetImageAction>('setImage', {
      ...base,
      do: literal('setImage'),
      target: objectRefV,
      asset: optional(assetIdV),
      assetExpr: optional(exprV),
    }),
    (a) =>
      (a.asset === undefined) === (a.assetExpr === undefined)
        ? 'setImage precisa de exatamente um: asset ou assetExpr'
        : null,
  ),
  setPos: { ...base, do: literal('setPos'), target: objectRefV, x: optional(exprV), y: optional(exprV) },
  save: { ...base, do: literal('save'), slot: optional(saveSlotV), label: optional(templateV) },
  load: {
    ...base,
    do: literal('load'),
    slot: optional(union('slot ou "latest"', saveSlotV, literal('latest'))),
  },
  // depois da F8 (PE31): `confirm` = o player pergunta antes
  newGame: { ...base, do: literal('newGame'), chapter: optional(chapterIdV), confirm: optional(boolean()) },
  // F8 (F8.09): `replay` + `at`/`set` (só com `replay`; a integridade confere o slide e as variáveis)
  startChapter: refine(
    object<StartChapterAction>('ação "startChapter"', {
      ...base,
      do: literal('startChapter'),
      chapter: chapterIdV,
      mode: literal('start', 'continue', 'replay'),
      at: optional(slideIdV),
      set: optional(record(json(), varNameV)),
      // depois da F8 (PE30): o alcance da revisita
      until: optional(literal('section', 'chapter')),
    }),
    (a) =>
      a.mode !== 'replay' && (a.at !== undefined || a.set !== undefined)
        ? '"at" e "set" só valem com mode "replay" (a revisita)'
        : a.mode !== 'replay' && a.until !== undefined
          ? '"until" só vale com mode "replay" (a revisita)'
          : null,
  ),
  pause: { ...base, do: literal('pause') },
  resume: { ...base, do: literal('resume') },
  menu: {
    ...base,
    do: literal('menu'),
    // F8 (F8.04): + backlog, quit
    menu: literal('pause', 'title', 'save', 'load', 'chapters', 'settings', 'inventory', 'backlog', 'quit'),
    // depois da F8 (PE31): pergunta antes de sair (só `title`/`chapters` usam)
    confirm: optional(boolean()),
  },
  completeChapter: { ...base, do: literal('completeChapter'), chapter: optional(chapterIdV) },
  setFlag: { ...base, do: literal('setFlag'), name: nonEmpty, value: exprV },
  wait: { ...base, do: literal('wait'), ms: msV },
  prompt: {
    ...base,
    do: literal('prompt'),
    variable: varNameV,
    title: optional(templateV),
    placeholder: optional(string()),
    maxLength: optional(number({ min: 1, int: true })),
    numeric: optional(boolean()),
    password: optional(boolean()),
    then: optional(actionsV),
  },
  message: {
    ...base,
    do: literal('message'),
    text: templateV,
    style: optional(literal('toast', 'modal')),
    ms: optional(msV),
  },
  checkpoint: { ...base, do: literal('checkpoint'), label: optional(string()) },
  retry: { ...base, do: literal('retry') },
  gameOver: { ...base, do: literal('gameOver'), slide: optional(slideIdV), offerRetry: optional(boolean()) },
  runScript: {
    ...base,
    do: literal('runScript'),
    module: nonEmpty,
    fn: string({ pattern: /^[A-Za-z_$][A-Za-z0-9_$]*$/, desc: 'nome de função' }),
    args: optional(array(json())),
  },
  startModule: {
    ...base,
    do: literal('startModule'),
    module: nonEmpty,
    params: optional(jsonObject()),
    onWin: optional(actionsV),
    onLose: optional(actionsV),
    outcomes: optional(outcomesV),
    checkpoint: optional(slideIdV),
  },
  challenge: {
    ...base,
    do: literal('challenge'),
    title: nonEmpty,
    description: optional(string()),
    module: optional(nonEmpty),
    params: optional(jsonObject()),
    onWin: actionsV,
    onLose: actionsV,
    onSkip: optional(actionsV),
    outcomes: optional(outcomesV),
    checkpoint: optional(slideIdV),
  },
  unsupported: {
    ...base,
    do: literal('unsupported'),
    macro: string(),
    reason: string(),
    detail: optional(jsonObject()),
  },
});

// ---------------------------------------------------------------------------
// Texto
// ---------------------------------------------------------------------------

const textLinkV = object<TextLink>('link de texto', { click: optional(actionsV), hover: optional(actionsV) });

const runStyleShape = {
  font: nonEmpty,
  fontEa: optional(string()),
  fontCs: optional(string()),
  fontSym: optional(string()),
  generic: optional(literal('serif', 'sans-serif', 'monospace', 'cursive', 'fantasy')),
  size: number({ min: 0 }),
  bold: optional(boolean()),
  italic: optional(boolean()),
  underline: optional(
    literal(
      'sng',
      'dbl',
      'heavy',
      'dotted',
      'dottedHeavy',
      'dash',
      'dashHeavy',
      'dashLong',
      'dashLongHeavy',
      'dotDash',
      'dotDashHeavy',
      'dotDotDash',
      'dotDotDashHeavy',
      'wavy',
      'wavyHeavy',
      'wavyDbl',
      'words',
    ),
  ),
  strike: optional(literal('sng', 'dbl')),
  caps: optional(literal('all', 'small')),
  baseline: optional(number()),
  spacing: optional(number()),
  kern: optional(number({ min: 0 })),
  color: colorV,
  fill: optional(union('preenchimento de texto', gradientFillV, imageFillV, noFillV)),
  outline: optional(lineV),
  shadow: optional(outerShadowV),
  glow: optional(glowV),
  highlight: optional(colorV),
  lang: optional(string()),
};

export const runStyleV = object<RunStyle>('estilo de texto', runStyleShape);

export const runV = refine(
  object<Run>('trecho', { ...runStyleShape, text: string(), link: optional(textLinkV), field: optional(string()) }),
  (r) => (/[\r\v]/.test(r.text) ? 'texto não pode conter \\r nem \\v (use \\n)' : null),
);

const spacingV: Validator<Spacing> = union(
  'espaçamento',
  object<{ pct: number }>('espaçamento %', { pct: number({ min: 0 }) }),
  object<{ pt: number }>('espaçamento pt', { pt: number({ min: 0 }) }),
);

const bulletV = tagged<Bullet, 'type'>('marcador', 'type', {
  none: { type: literal('none') },
  char: {
    type: literal('char'),
    char: string({ min: 1 }),
    font: optional(string()),
    color: optional(colorV),
    size: optional(number({ min: 0 })),
  },
  autoNum: {
    type: literal('autoNum'),
    scheme: nonEmpty,
    startAt: optional(intV),
    font: optional(string()),
    color: optional(colorV),
    size: optional(number({ min: 0 })),
  },
});

const paragraphV = object<Paragraph>('parágrafo', {
  align: optional(literal('l', 'ctr', 'r', 'just', 'dist')),
  level: optional(number({ min: 0, max: 8, int: true })),
  marginLeft: optional(ptV),
  indent: optional(ptV),
  lineSpacing: optional(spacingV),
  spaceBefore: optional(spacingV),
  spaceAfter: optional(spacingV),
  bullet: optional(bulletV),
  rtl: optional(boolean()),
  tabSize: optional(positiveV),
  tabs: optional(
    array(object<TabStop>('tabulação', { pos: number({ min: 0 }), align: literal('l', 'ctr', 'r', 'dec') })),
  ),
  runs: array(runV),
  endStyle: optional(runStyleV),
});

export const textBodyV = object<TextBody>('corpo de texto', {
  insets: insetsV,
  anchor: literal('t', 'ctr', 'b', 'just', 'dist'),
  anchorCenter: optional(boolean()),
  wrap: boolean(),
  autofit: literal('none', 'shape', 'normal'),
  fontScale: optional(number({ min: 0 })),
  lineSpaceReduction: optional(unitV),
  vert: optional(literal('horz', 'vert', 'vert270', 'wordArtVert', 'eaVert', 'mongolianVert', 'wordArtVertRtl')),
  rot: optional(degV),
  upright: optional(boolean()),
  scene3d: optional(scene3dV),
  columns: optional(
    object<{ count: number; spacing: number }>('colunas', { count: number({ min: 1, int: true }), spacing: ptV }),
  ),
  paragraphs: array(paragraphV),
  role: optional(literal('dialogue', 'speaker', 'data', 'ui')),
  // depois da F8 (PE32): segue o tamanho do texto do jogador
  readingScale: optional(boolean()),
});

// ---------------------------------------------------------------------------
// Objetos
// ---------------------------------------------------------------------------

const interactionsV = object<Interactions>('interações', {
  click: optional(actionsV),
  hover: optional(actionsV),
  hoverTouch: optional(literal('drag', 'tap', 'none')),
  // Depois da F8 (PE38)
  confirm: optional(literal('title', 'chapters', 'newGame')),
});

const rasterReasonV = literal('decorativeFont', 'symbolFont', 'text3d', 'shape3d', 'warp', 'manual');

const objectOriginV = object<ObjectOrigin>('origem do objeto', {
  shapeId: number({ int: true, min: 0 }),
  name: string(),
  element: optional(literal('sp', 'pic', 'grpSp', 'cxnSp', 'graphicFrame', 'control', 'contentPart')),
  macro: optional(string()),
  hoverMacro: optional(string()),
  lost: optional(array(string())),
  raw: optional(originRawV),
  rasterCandidate: optional(rasterReasonV),
});

const rasterV = object<RasterImage>('imagem pronta', {
  asset: assetIdV,
  box: optional(rectV),
  reason: rasterReasonV,
  stale: optional(boolean()),
});

const jsonPrimitiveV = union('valor JSON primitivo', string(), number(), boolean(), nullValue());
/** F6 — `ComponentMark.params`: primitivos ou listas de primitivos (sem aninhar — FORMATO §5.9.6). */
const componentParamsV: Validator<ComponentParams> = record(
  union('parâmetro de componente', jsonPrimitiveV, array(jsonPrimitiveV)),
);

const objectBaseShape = {
  id: objectIdV,
  name: string(),
  kind: literal('shape', 'image', 'group', 'media', 'control', 'hotspot'),
  x: ptV,
  y: ptV,
  w: number({ min: 0 }),
  h: number({ min: 0 }),
  rot: optional(degV),
  flipH: optional(boolean()),
  flipV: optional(boolean()),
  hidden: optional(boolean()),
  identity: optional(nonEmpty),
  aliases: optional(array(objectIdV, { min: 1 })),
  tags: optional(array(nonEmpty)),
  on: optional(interactionsV),
  ui: optional(boolean()),
  visibleWhen: optional(exprV),
  enabledWhen: optional(exprV),
  hit: optional(literal('auto', 'bounds', 'none')),
  alt: optional(string()),
  locked: optional(boolean()),
  origin: optional(objectOriginV),
  // F6 (inerte, sem guarda): marca de componente do editor (params planos: primitivos ou listas deles)
  component: optional(
    object<ComponentMark>('componente', {
      type: nonEmpty,
      version: number({ int: true, min: 1 }),
      params: optional(componentParamsV),
      part: optional(nonEmpty),
    }),
  ),
} satisfies { [K in keyof ObjectBase]-?: Validator<ObjectBase[K]> };

export const sceneObjectV: Validator<SceneObject> = lazy('objeto', () => sceneObjectUnionV);

const mediaSpecV = object<MediaSpec>('mídia', {
  asset: assetIdV,
  type: literal('audio', 'video'),
  trimStartMs: optional(msV),
  trimEndMs: optional(msV),
  fadeInMs: optional(msV),
  fadeOutMs: optional(msV),
  volume: optional(unitV),
  loop: optional(boolean()),
  playAcrossSlides: optional(number({ min: 1, int: true })),
  hideWhenStopped: optional(boolean()),
  fullscreen: optional(boolean()),
});

const controlSpecV = tagged<ControlSpec, 'type'>('controle', 'type', {
  textInput: {
    type: literal('textInput'),
    variable: varNameV,
    placeholder: optional(string()),
    maxLength: optional(number({ min: 1, int: true })),
    password: optional(boolean()),
    numeric: optional(boolean()),
    style: optional(runStyleV),
    onSubmit: optional(actionsV),
  },
  label: { type: literal('label'), text: templateV, style: optional(runStyleV) },
  // F6 (FORMATO §5.9.5): Contador/Barra — guarda da F6 (`F6_OBJECT_FIELDS`)
  meter: object<MeterControl>('barra', {
    type: literal('meter'),
    value: exprV,
    max: exprV,
    min: optional(exprV),
    direction: optional(literal('right', 'left', 'up', 'down')),
    fill: fillV,
    track: optional(fillV),
    radius: optional(number({ min: 0 })),
    segments: optional(number({ int: true, min: 1 })),
    label: optional(templateV),
    style: optional(runStyleV),
  }),
});

const sceneObjectUnionV = tagged<SceneObject, 'kind'>('objeto', 'kind', {
  shape: object<ShapeObject>('forma', {
    ...objectBaseShape,
    kind: literal('shape'),
    geometry: geometryV,
    fill: fillV,
    line: optional(lineV),
    effects: optional(effectsV),
    text: optional(textBodyV),
    raster: optional(rasterV),
  }),
  image: object<ImageObject>('imagem', {
    ...objectBaseShape,
    kind: literal('image'),
    image: imageRefV,
    geometry: optional(geometryV),
    fill: optional(fillV),
    stretchInsets: optional(insetsV),
    line: optional(lineV),
    effects: optional(effectsV),
    imageExpr: optional(exprV),
    // F8 (F8.15): imagem sensível (integridade: `alt` existe e é imagem)
    sensitive: optional(object<SensitiveImage>('imagem sensível', { alt: optional(assetIdV) })),
  }),
  group: object<GroupObject>('grupo', {
    ...objectBaseShape,
    kind: literal('group'),
    children: array(sceneObjectV),
    effects: optional(effectsV),
    raster: optional(rasterV),
  }),
  media: object<MediaObject>('objeto de mídia', {
    ...objectBaseShape,
    kind: literal('media'),
    media: mediaSpecV,
    poster: optional(imageRefV),
    geometry: optional(geometryV),
    fill: optional(fillV),
    stretchInsets: optional(insetsV),
    line: optional(lineV),
    effects: optional(effectsV),
  }),
  control: object<ControlObject>('controle', { ...objectBaseShape, kind: literal('control'), control: controlSpecV }),
  hotspot: object<HotspotObject>('área de toque', { ...objectBaseShape, kind: literal('hotspot') }),
});

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

const effectFillV = literal('hold', 'freeze', 'remove', 'transition');
const repeatV = union('repetição', number({ min: 0 }), literal('indefinite'));
const animValueV: Validator<AnimValue> = union('valor animado', number(), string(), boolean());

const effectTargetV = object<EffectTarget>('alvo de efeito', {
  object: objectIdV,
  paragraphs: optional(pair),
  chars: optional(pair),
  background: optional(boolean()),
});

/** `tmFilter`: ≥ 2 pares em 0..1, tempos estritamente crescentes, de 0 a 1. */
const tmFilterV: Validator<TimeFilter> = refine(array(pair, { min: 2 }), (pairs) => {
  for (const [i, [t, p]] of pairs.entries()) {
    if (t < 0 || t > 1 || p < 0 || p > 1) return `tmFilter: par ${i} fora de 0..1`;
    const prev = pairs[i - 1];
    if (prev && t <= prev[0]) return `tmFilter: tempos precisam ser estritamente crescentes (par ${i})`;
  }
  const first = pairs[0];
  const last = pairs[pairs.length - 1];
  return first?.[0] === 0 && last?.[0] === 1 ? null : 'tmFilter: precisa começar em t=0 e terminar em t=1';
});

const behaviorBase = {
  delay: number({ desc: 'ms' }),
  dur: union('duração', msV, literal('indefinite')),
  repeat: optional(repeatV),
  autoReverse: optional(boolean()),
  accel: optional(unitV),
  decel: optional(unitV),
  tmFilter: optional(tmFilterV),
  fill: optional(effectFillV),
  additive: optional(literal('base', 'sum', 'replace', 'mult', 'none')),
  target: optional(effectTargetV),
};

const keyframeV = object<Keyframe>('quadro-chave', { t: unitV, value: animValueV, fmla: optional(string()) });

export const behaviorV = tagged<Behavior, 'type'>('comportamento', 'type', {
  set: object<SetBehavior>('set', { ...behaviorBase, type: literal('set'), attr: nonEmpty, to: animValueV }),
  anim: object<AnimBehavior>('anim', {
    ...behaviorBase,
    type: literal('anim'),
    attr: nonEmpty,
    calc: optional(literal('lin', 'discrete', 'fmla')),
    valueType: optional(literal('num', 'str', 'clr')),
    from: optional(animValueV),
    to: optional(animValueV),
    by: optional(animValueV),
    keyframes: optional(array(keyframeV)),
  }),
  animEffect: object<AnimEffectBehavior>('animEffect', {
    ...behaviorBase,
    type: literal('animEffect'),
    transition: literal('in', 'out', 'none'),
    filter: string(),
    params: optional(string()),
  }),
  animMotion: object<AnimMotionBehavior>('animMotion', {
    ...behaviorBase,
    type: literal('animMotion'),
    path: string({ pattern: /^[\sMLCZmlcz0-9.,eE+-]*$/, desc: 'caminho SVG (M/L/C/Z)' }),
    origin: literal('parent', 'layout'),
    pathEditMode: optional(literal('relative', 'fixed')),
    rotateAngle: optional(degV),
  }),
  animScale: object<AnimScaleBehavior>('animScale', {
    ...behaviorBase,
    type: literal('animScale'),
    from: optional(pair),
    to: optional(pair),
    by: optional(pair),
    zoomContents: optional(boolean()),
  }),
  animRot: object<AnimRotBehavior>('animRot', {
    ...behaviorBase,
    type: literal('animRot'),
    from: optional(degV),
    to: optional(degV),
    by: optional(degV),
  }),
  cmd: object<CmdBehavior>('cmd', {
    ...behaviorBase,
    type: literal('cmd'),
    cmdType: literal('call', 'evt', 'verb'),
    cmd: string(),
  }),
  unsupported: object<UnsupportedBehavior>('comportamento não suportado', {
    ...behaviorBase,
    type: literal('unsupported'),
    element: string(),
    reason: string(),
  }),
});

const iterateV = object<Iterate>('iteração', {
  type: literal('letter', 'word', 'element'),
  interval: union(
    'intervalo',
    object<{ ms: number }>('intervalo ms', { ms: msV }),
    object<{ fraction: number }>('intervalo fração', { fraction: number({ min: 0 }) }),
  ),
  backwards: optional(boolean()),
});

/** F8: `Effect.intensity`. */
const effectIntensityV = literal('shake', 'flash', 'motion');

export const effectV = object<Effect>('efeito', {
  id: optional(intV),
  target: effectTargetV,
  class: literal('entr', 'exit', 'emph', 'path', 'media', 'verb'),
  presetId: optional(intV),
  presetSubtype: optional(intV),
  start: literal('with', 'after', 'click'),
  delay: msV,
  repeat: optional(repeatV),
  autoReverse: optional(boolean()),
  accel: optional(unitV),
  decel: optional(unitV),
  tmFilter: optional(tmFilterV),
  speed: optional(number({ min: 0 })),
  fill: optional(effectFillV),
  iterate: optional(iterateV),
  behaviors: array(behaviorV),
  // F8 (F8.07): intensidade para as preferências de acessibilidade
  intensity: optional(effectIntensityV),
});

const effectGroupV = object<EffectGroup>('grupo de efeitos', {
  trigger: literal('auto', 'click'),
  effects: array(effectV),
});

export const timelineV = object<Timeline>('linha do tempo', {
  main: array(effectGroupV),
  interactive: optional(
    array(
      object<InteractiveSequence>('sequência interativa', {
        trigger: objectIdV,
        groups: array(effectGroupV),
        restart: optional(literal('always', 'whenNotActive', 'never')),
      }),
    ),
  ),
  build: optional(
    record(
      object<BuildInfo>('construção', {
        animBg: optional(boolean()),
        build: optional(literal('whole', 'p', 'allAtOnce', 'cust')),
      }),
      objectIdV,
    ),
  ),
});

// ---------------------------------------------------------------------------
// Slide
// ---------------------------------------------------------------------------

const soundRefV = object<SoundRef>('som', { asset: assetIdV, volume: optional(unitV), loop: optional(boolean()) });

const transitionV = object<Transition>('transição', {
  type: literal(
    'cut',
    'fade',
    'morph',
    'push',
    'wipe',
    'cover',
    'pull',
    'split',
    'zoom',
    'dissolve',
    'flash',
    'circle',
    'other',
  ),
  ms: msV,
  msSource: optional(literal('explicit', 'speed', 'typeDefault')),
  speed: optional(literal('slow', 'med', 'fast')),
  dir: optional(literal('l', 'r', 'u', 'd', 'lu', 'ru', 'ld', 'rd', 'in', 'out', 'horz', 'vert')),
  throughBlack: optional(boolean()),
  morph: optional(literal('object', 'word', 'char')),
  sound: optional(soundRefV),
  original: optional(string()),
});

const advanceV = object<Advance>('avanço', {
  onClick: boolean(),
  afterMs: optional(msV),
  tapAnywhere: optional(boolean()),
  tapActions: optional(actionsV),
  when: optional(triggerExprV),
});

const bgmCueV = object<BgmCue>('música do slide', {
  track: trackIdV,
  volume: optional(unitV),
  fadeInMs: optional(msV),
  restart: optional(boolean()),
});

const moduleRefV = object<ModuleRef>('módulo', {
  module: nonEmpty,
  params: optional(jsonObject()),
  onWin: optional(actionsV),
  onLose: optional(actionsV),
  outcomes: optional(outcomesV),
  checkpoint: optional(slideIdV),
});

const challengeV = object<Challenge>('desafio', {
  title: nonEmpty,
  description: optional(string()),
  module: optional(nonEmpty),
  params: optional(jsonObject()),
  onWin: actionsV,
  onLose: actionsV,
  onSkip: optional(actionsV),
  outcomes: optional(outcomesV),
  checkpoint: optional(slideIdV),
});

const choiceMenuV = object<ChoiceMenu>('menu de escolha', {
  items: array(objectIdV, { min: 1 }),
  wrap: optional(boolean()),
  initial: optional(number({ int: true, min: 0 })),
  selectedFill: optional(fillV),
  disabledColor: optional(colorV),
  // depois da F8 (PE33): onde as visíveis se empilham
  align: optional(literal('top', 'center', 'bottom')),
});

const startZoneV: Validator<StartZone> = union('zona de início', objectIdV, array(objectIdV, { min: 1 }), rectV);

const slideOriginV = object<SlideOrigin>('origem do slide', {
  file: string({ pattern: /^[^/\\]+$/, desc: 'nome de arquivo (sem caminho)' }),
  index: number({ int: true, min: 1 }),
  sldId: number({ int: true, min: 0 }),
  layout: optional(string()),
  section: optional(string()),
  raw: optional(originRawV),
});

// --- F5: slide vinculado e fala (FORMATO §5.3) --------------------------------------------

export const layoutIdV = string({ pattern: LAYOUT_ID_RE, desc: 'ID de layout (slug)' });

const lineRunV = refine(
  object<LineRun>('trecho de fala', {
    text: string(),
    bold: optional(boolean()),
    italic: optional(boolean()),
    underline: runStyleShape.underline,
    strike: runStyleShape.strike,
    color: optional(colorV),
    highlight: optional(colorV),
  }),
  (r) => (/[\r\v]/.test(r.text) ? 'texto da fala não pode conter \\r nem \\v (use \\n)' : null),
);

export const dialogueLineV = object<DialogueLine>('fala', {
  speaker: optional(nonEmpty),
  name: optional(string()),
  expression: optional(nonEmpty),
  side: optional(literal('left', 'right')),
  runs: array(lineRunV),
  clear: optional(boolean()),
  anchor: optional(objectIdV),
  fit: optional(
    object<LineFit>('ajuste da fala', {
      fontScale: refine(unitV, (f) => (f > 0 ? null : 'fontScale precisa ser > 0')),
      lineSpaceReduction: optional(unitV),
    }),
  ),
  // F8 (F8.03a): retrato da placa (null = sem retrato; integridade: imagem existente)
  portrait: optional(nullable(assetIdV)),
});

/**
 * Sobrescrita: chave desconhecida é ERRO (uma propriedade que não é sobrescrevível seria ignorada
 * em silêncio — `OVERRIDABLE_KEYS`).
 */
export const objectOverrideV = object<ObjectOverride>(
  'sobrescrita',
  {
    x: optional(ptV),
    y: optional(ptV),
    w: optional(number({ min: 0 })),
    h: optional(number({ min: 0 })),
    rot: optional(degV),
    flipH: optional(boolean()),
    flipV: optional(boolean()),
    hidden: optional(boolean()),
    text: optional(nullable(textBodyV)),
    image: optional(imageRefV),
    fill: optional(fillV),
    line: optional(nullable(lineV)),
  },
  { unknownKeys: 'error' },
);

const inheritanceV = object<SlideInheritance>('herança', { from: slideIdV, ownBackground: optional(boolean()) });

// --- F6: regras e temporizadores (FORMATO §5.9.1–§5.9.2) ------------------------------------

const logicIdV = string({ pattern: LOGIC_ID_RE, desc: 'ID de regra/temporizador' });

export const slideTimerV = object<SlideTimer>('temporizador', {
  id: logicIdV,
  afterMs: refine(msV, (n) => (n > 0 ? null : 'temporizador precisa de afterMs > 0')),
  repeat: optional(boolean()),
  when: optional(exprV),
  actions: actionsV,
});

export const watchV = refine(
  object<Watch>('regra', {
    id: logicIdV,
    vars: optional(array(varNameV, { min: 1 })),
    when: optional(triggerExprV),
    actions: actionsV,
  }),
  (w) => (w.vars === undefined && w.when === undefined ? 'regra sem "vars" nem "when": nada a disparar' : null),
);

/** IDs repetidos entre regras e temporizadores de UM dono (slide ou capítulo). */
function duplicateLogicIds(lists: readonly (readonly { id: string }[] | undefined)[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const l of lists) for (const x of l ?? []) (seen.has(x.id) ? dup : seen).add(x.id);
  return [...dup];
}

const slideFilterTintV = object<NonNullable<SlideFilter['tint']>>('tom do filtro', {
  color: colorV,
  amount: unitV,
  blend: optional(literal('multiply', 'screen', 'overlay', 'soft-light', 'color')),
});
const slideFilterVignetteV = object<NonNullable<SlideFilter['vignette']>>('vinheta do filtro', {
  amount: unitV,
  color: optional(colorV),
  size: optional(unitV),
  softness: optional(unitV),
});
const slideFilterGrainV = object<NonNullable<SlideFilter['grain']>>('granulação do filtro', {
  amount: unitV,
  size: optional(unitV),
  animated: optional(boolean()),
});
const slideFilterScanlinesV = object<NonNullable<SlideFilter['scanlines']>>('linhas do filtro', {
  amount: unitV,
  spacing: optional(number({ min: 1, max: 20, desc: 'pt' })),
});
const filterFactorV = number({ min: 0, max: 3, desc: 'fator 0..3' });

/** Filtro do Slide (docs/EFEITOS_ARTISTICOS.md §2): faixas fechadas, preset conhecido. */
export const slideFilterV = object<SlideFilter>('filtro do slide', {
  preset: optional(literal(...SLIDE_FILTER_PRESET_IDS)),
  intensity: optional(unitV),
  scope: optional(literal('stage', 'all')),
  brightness: optional(filterFactorV),
  contrast: optional(filterFactorV),
  saturate: optional(filterFactorV),
  sepia: optional(unitV),
  grayscale: optional(unitV),
  hueRotate: optional(number({ min: -180, max: 180, desc: 'graus' })),
  invert: optional(unitV),
  blur: optional(number({ min: 0, max: 20, desc: 'pt' })),
  tint: optional(nullable(slideFilterTintV)),
  vignette: optional(nullable(slideFilterVignetteV)),
  grain: optional(nullable(slideFilterGrainV)),
  scanlines: optional(nullable(slideFilterScanlinesV)),
});

const slideShapeV = object<Slide>('slide', {
  id: slideIdV,
  origin: optional(slideOriginV),
  name: optional(string()),
  hidden: boolean(),
  kind: optional(literal('dialogue', 'exploration', 'cutscene', 'minigame', 'system')),
  tags: optional(array(nonEmpty)),
  background: fillV,
  objects: array(sceneObjectV),
  timeline: optional(timelineV),
  transition: optional(transitionV),
  advance: advanceV,
  bgm: optional(nullable(bgmCueV)),
  onEnter: optional(actionsV),
  onExit: optional(actionsV),
  input: optional(record(actionsV)),
  module: optional(moduleRefV),
  challenge: optional(challengeV),
  choices: optional(choiceMenuV),
  notes: optional(string()),
  touch: optional(object<{ startZone?: StartZone }>('toque', { startZone: optional(startZoneV) })),
  // F5 (FORMATO §5.3): as regras entre campos estão em `f5SlideIssues`; as que dependem de outros
  // slides (base existe, ciclos, órfãs) são da integridade, sobre o slide RESOLVIDO.
  inherits: optional(inheritanceV),
  line: optional(dialogueLineV),
  overrides: optional(record(objectOverrideV, objectIdV)),
  removed: optional(array(objectIdV)),
  layout: optional(nullable(layoutIdV)),
  // F6 (FORMATO §5.9): GUARDA nos pontos de entrada (`validate/index.ts`, `F6_SLIDE_FIELDS`)
  timers: optional(array(slideTimerV)),
  watches: optional(array(watchV)),
  showWhen: optional(triggerExprV),
  hud: optional(literal('hide', 'show')),
  // F8 (F8.07): o Auto/Pular param; o Auto segura
  autoStop: optional(boolean()),
  autoHoldMs: optional(msV),
  // Efeitos Artísticos (27/10): Filtro do Slide ao vivo
  filter: optional(slideFilterV),
});

/** Regras da F6 que só olham o próprio slide (FORMATO §5.9). */
function f6SlideIssues(s: Slide, path: string, issues: Issue[]): void {
  for (const id of duplicateLogicIds([s.timers, s.watches]))
    issues.push({ path, message: `ID repetido entre as regras/temporizadores do slide: ${id}`, severity: 'error' });
}

/** Regras da F5 que só olham o próprio slide (FORMATO §5.3). */
function f5SlideIssues(s: Slide, path: string, issues: Issue[]): void {
  const add = (p: string, message: string, severity: Issue['severity'] = 'error'): void => {
    issues.push({ path: p, message, severity });
  };
  if (s.inherits) {
    if (s.inherits.from === s.id) add(`${path}.inherits.from`, 'o slide herda de si mesmo');
    if (!s.inherits.ownBackground && s.background.type !== 'none')
      add(
        `${path}.background`,
        'slide vinculado herda o fundo da base: grave { "type": "none" } (ou use inherits.ownBackground: true para um fundo próprio)',
      );
  }
  if ((s.overrides || s.removed) && !s.inherits && (s.layout === undefined || s.layout === null))
    add(`${path}`, 'sobrescritas/remoções exigem herança (inherits) ou layout: sem base, edite o objeto direto');
  if (!s.overrides && !s.removed) return;
  const own = new Set<string>();
  forEachObject(s.objects, (o) => own.add(o.id));
  for (const id of Object.keys(s.overrides ?? {}))
    if (own.has(id))
      add(`${path}.overrides[${JSON.stringify(id)}]`, `sobrescrita de objeto PRÓPRIO do slide: edite o objeto (${id})`);
  const seen = new Set<string>();
  (s.removed ?? []).forEach((id, i) => {
    if (own.has(id)) add(`${path}.removed[${i}]`, `remoção de objeto PRÓPRIO do slide: apague o objeto (${id})`);
    if (seen.has(id)) add(`${path}.removed[${i}]`, `remoção repetida: ${id}`, 'warning');
    seen.add(id);
    if (s.overrides?.[id])
      add(`${path}.overrides[${JSON.stringify(id)}]`, `sobrescrita de objeto removido: ${id}`, 'warning');
  });
}

export const slideV: Validator<Slide> = custom<Slide>('slide', (v, path, issues) => {
  const before = issues.filter((i) => i.severity === 'error').length;
  slideShapeV.check(v, path, issues);
  if (issues.filter((i) => i.severity === 'error').length !== before) return;
  f5SlideIssues(v as Slide, path, issues);
  f6SlideIssues(v as Slide, path, issues);
});

// ---------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------

const variableDefV = refine(
  object<VariableDef>('variável', {
    name: varNameV,
    type: literal('number', 'string', 'boolean', 'list'),
    initial: json(),
    scope: literal('series', 'chapter', 'section'),
    chapter: optional(chapterIdV),
    // F8 (F8.14): seção dona de uma variável `scope: 'section'` (integridade: a seção existe no capítulo)
    section: optional(sectionIdV),
    aliases: optional(array(varNameV)),
    description: optional(string()),
    max: optional(number({ min: 1, int: true })),
    origin: optional(string()),
    // F6 (inerte, sem guarda)
    itemTable: optional(string({ pattern: TABLE_ID_RE, desc: 'ID de tabela' })),
  }),
  (d) => {
    if (!valueFitsVariableType(d.type, d.initial)) return `valor inicial incompatível com o tipo ${d.type}`;
    if (d.scope === 'chapter' && !d.chapter) return 'variável com scope "chapter" precisa de "chapter" (capítulo dono)';
    if (d.scope === 'series' && d.chapter) return 'variável com scope "series" não tem "chapter"';
    // F8 (F8.14): variável local da seção
    if (d.scope === 'section' && (!d.chapter || !d.section))
      return 'variável com scope "section" precisa de "chapter" e "section" (a seção dona)';
    if (d.scope !== 'section' && d.section !== undefined) return `variável com scope "${d.scope}" não tem "section"`;
    if (d.itemTable !== undefined && d.type !== 'list') return 'itemTable só vale em variável do tipo list';
    return null;
  },
);

const relPathV = string({ pattern: /^(?!\/)(?![A-Za-z]:)(?!.*\.\.)[^\\]+$/, desc: 'caminho relativo com "/"' });

const tableColumnV = object<TableColumn>('coluna', {
  name: nonEmpty,
  type: literal('number', 'string', 'boolean', 'list', 'asset', 'slide', 'track'),
  description: optional(string()),
});

const tableDefV = object<TableDef>('tabela', {
  id: string({ pattern: TABLE_ID_RE, desc: 'ID de tabela' }),
  file: relPathV,
  key: optional(string()),
  description: optional(string()),
  origin: optional(string()),
  // F6 (inerte, sem guarda)
  columns: optional(
    refine(array(tableColumnV), (cols) => {
      const names = cols.map((c) => c.name);
      const dup = names.find((n, i) => names.indexOf(n) !== i);
      return dup !== undefined ? `coluna repetida: ${dup}` : null;
    }),
  ),
});

const trackDefV = object<TrackDef>('faixa', {
  id: trackIdV,
  asset: assetIdV,
  title: optional(string()),
  volume: optional(unitV),
  loop: optional(boolean()),
  origin: optional(string()),
});

const characterV = object<Character>('personagem', {
  id: nonEmpty,
  name: string(),
  color: optional(colorV),
  icon: optional(assetIdV),
  sprites: optional(record(assetIdV, nonEmpty)),
  side: optional(literal('left', 'right')),
});

const layoutSlotV = object<LayoutSlot>('vaga do layout', {
  role: literal('dialogue', 'speaker', 'portrait', 'box', 'advance'),
  object: objectIdV,
  tint: optional(literal('fill', 'line', 'text')),
  side: optional(literal('left', 'right')),
  // depois da F8 (PE29): encaixe do retrato (só a vaga `portrait` usa — a integridade avisa nas outras)
  fit: optional(literal('contain', 'cover')),
});

/** Modelo de efeito do layout: um `Effect` sem alvo/tempo (o resolvedor completa). */
export const layoutEffectV = object<LayoutEffect>('efeito do layout', {
  class: literal('entr', 'exit', 'emph', 'path', 'media', 'verb'),
  presetId: optional(intV),
  presetSubtype: optional(intV),
  repeat: optional(repeatV),
  autoReverse: optional(boolean()),
  accel: optional(unitV),
  decel: optional(unitV),
  tmFilter: optional(tmFilterV),
  speed: optional(number({ min: 0 })),
  fill: optional(effectFillV),
  behaviors: array(behaviorV, { min: 1 }),
  intensity: optional(effectIntensityV),
});

const layoutTypewriterV = object<LayoutTypewriter>('máquina de escrever', {
  letterMs: msV,
  effect: optional(literal('appear', 'fade')),
  fadeMs: optional(msV),
  delayMs: optional(msV),
  custom: optional(layoutEffectV),
});

const layoutEntranceV = object<LayoutEntrance>('entrada do layout', {
  object: objectIdV,
  effect: layoutEffectV,
  after: optional(literal('start', 'text')),
  delayMs: optional(msV),
});

const layoutDefV = object<LayoutDef>('layout', {
  id: layoutIdV,
  name: string(),
  behavior: optional(literal('adv', 'nvl', 'chat', 'balloon', 'inline')),
  objects: optional(array(sceneObjectV)),
  slots: optional(array(layoutSlotV)),
  typewriter: optional(layoutTypewriterV),
  entrances: optional(array(layoutEntranceV)),
  area: optional(rectV),
  gap: optional(number({ min: 0 })),
});

const fontSubstitutionV = object<FontSubstitution>('substituição de fonte', {
  family: nonEmpty,
  metricCompatible: boolean(),
  sizeAdjust: optional(number({ min: 0 })),
  weight: optional(number({ min: 100, max: 1000 })),
  decorative: optional(boolean()),
  note: optional(string()),
});

const fontFaceV = object<FontFaceDef>('fonte do projeto', {
  family: nonEmpty,
  asset: assetIdV,
  weight: optional(number({ min: 100, max: 1000 })),
  style: optional(literal('normal', 'italic')),
  license: optional(string()),
});

const fontSettingsV = object<FontSettings>('fontes', {
  substitutions: record(fontSubstitutionV),
  faces: optional(array(fontFaceV)),
});

// --- F8 (F8.05): tema do player (FORMATO §4.4) --------------------------------------------------

const themePaletteShape = {
  bg: colorV,
  surface: colorV,
  surfaceRaised: colorV,
  text: colorV,
  textMuted: colorV,
  accent: colorV,
  focus: colorV,
  danger: colorV,
};
const themePaletteV = object<ThemePalette>('paleta do tema', themePaletteShape);
const themeColorsV = object<ThemeColors>('cores do tema', {
  ...themePaletteShape,
  contrast: optional(themePaletteV),
});
const themeFontsV = object<ThemeFonts>('fontes do tema', {
  title: optional(nonEmpty),
  ui: optional(nonEmpty),
  reading: optional(nonEmpty),
});
const themeButtonImagesV = object<ThemeButtonImages>('imagens do botão', {
  normal: assetIdV,
  hover: optional(assetIdV),
  focus: optional(assetIdV),
  pressed: optional(assetIdV),
  disabled: optional(assetIdV),
});
const themeImagesV = object<ThemeImages>('imagens do tema', {
  panel: optional(assetIdV),
  button: optional(themeButtonImagesV),
  slotFrame: optional(assetIdV),
  icons: optional(record(assetIdV, nonEmpty)),
});
export const playerThemeV = object<PlayerTheme>('tema do player', {
  colors: themeColorsV,
  fonts: optional(themeFontsV),
  radius: optional(number({ min: 0, max: 64, desc: 'raio (px CSS)' })),
  images: optional(themeImagesV),
});

/** F8 (F8.07, F8.15): opções do jogo — IDs únicos, no máximo uma `role: 'sensitive'`. */
const gameOptionsV = refine(
  array(
    object<GameOption>('opção do jogo', {
      id: nonEmpty,
      label: nonEmpty,
      group: optional(nonEmpty),
      default: boolean(),
      role: optional(literal('sensitive')),
    }),
  ),
  (opts) => {
    const seen = new Set<string>();
    for (const o of opts) {
      if (seen.has(o.id)) return `opção do jogo repetida: ${o.id}`;
      seen.add(o.id);
    }
    if (opts.filter((o) => o.role === 'sensitive').length > 1)
      return 'no máximo uma opção do jogo com role "sensitive" (qual delas reduziria o conteúdo?)';
    return null;
  },
);

const playerSettingsV = object<PlayerSettings>('configurações do player', {
  kiosk: boolean(),
  dialogueTapAdvance: boolean(),
  typewriterSpeed: number({ min: 0 }),
  pauseEverywhere: boolean(),
  // F8 (F8.06): até 99 slots (era 9)
  saveSlots: number({ min: 0, max: MAX_SAVE_SLOTS, int: true }),
  autosave: boolean(),
  orientation: literal('landscape', 'any'),
  minTouchPx: number({ min: 0 }),
  reduceFlashes: boolean(),
  storyMode: boolean(),
  preload: optional(
    object<{ slidesAhead: number; maxDecodedMB: number }>('pré-carga', {
      slidesAhead: number({ min: 0, int: true }),
      maxDecodedMB: number({ min: 1 }),
    }),
  ),
  letterboxColor: optional(colorV),
  // F8 (S0 marco 1; FORMATO §4.4): inertes até as tarefas consumidoras
  lastChapterEnd: optional(literal('title', 'start')),
  theme: optional(playerThemeV),
  minBoxOpacity: optional(unitV),
  options: optional(gameOptionsV),
  autoFitSpeech: optional(boolean()),
  idleHintMs: optional(msV),
  // depois da F8 (PE30): o alcance padrão da revisita
  replayUntil: optional(literal('section', 'chapter')),
});

const inputSettingsV = object<InputSettings>('entrada', {
  bindings: record(
    object<InputBinding>('ligação de entrada', {
      keys: array(string()),
      label: optional(string()),
      touchButton: optional(boolean()),
    }),
  ),
});

const moduleDeclV = object<ModuleDecl>('módulo declarado', {
  id: nonEmpty,
  entry: string({ pattern: /^(builtin:[a-z0-9-]+|scripts\/[^\\]+)$/, desc: 'builtin:<nome> ou scripts/<arquivo>' }),
  title: optional(string()),
  config: optional(jsonObject()),
});

const assetOriginV = object<AssetOrigin>('origem de asset', {
  file: string({ pattern: /^[^\\:]+$/, desc: 'nome de arquivo sem caminho absoluto' }),
  part: optional(string()),
});

/** F7 (W15, G13): de onde saiu uma imagem DERIVADA (FORMATO §6.3). */
const assetDerivationV = object<AssetDerivation>('derivação de asset', {
  asset: assetIdV,
  op: literal('removeBackground', 'transparentColor', 'replace'),
  at: optional(nonEmpty),
});

export const assetEntryV = object<AssetEntry>('asset', {
  kind: literal('image', 'audio', 'video', 'font', 'data', 'other'),
  mime: string({ pattern: /^[a-z]+\/[a-z0-9.+-]+$/, desc: 'MIME' }),
  file: relPathV,
  bytes: number({ min: 0, int: true }),
  w: optional(number({ min: 0, int: true })),
  h: optional(number({ min: 0, int: true })),
  dpi: optional(object<{ x: number; y: number }>('resolução', { x: positiveV, y: positiveV })),
  durationMs: optional(msV),
  animated: optional(boolean()),
  hasAlpha: optional(boolean()),
  displayMax: optional(
    object<{ w: number; h: number }>('tamanho exibido', { w: number({ min: 0 }), h: number({ min: 0 }) }),
  ),
  originalName: string(),
  origin: array(assetOriginV),
  derivedFrom: optional(assetDerivationV),
  // depois da F8 (PE29): o ponto de interesse (rosto) em frações 0..1
  focus: optional(object<{ x: number; y: number }>('foco da imagem', { x: unitV, y: unitV })),
});

const importSourceV = object<ImportSource>('origem da importação', {
  chapter: chapterIdV,
  file: string({ pattern: /^[^/\\]+$/, desc: 'nome de arquivo (sem caminho)' }),
  bytes: number({ min: 0, int: true }),
  sha256: optional(string({ pattern: /^[0-9a-f]{64}$/ })),
});

const importInfoV = object<ImportInfo>('informação de importação', {
  profile: nonEmpty,
  importerVersion: nonEmpty,
  sources: array(importSourceV),
});

const sectionV = object<Section>('seção', {
  id: sectionIdV,
  title: string(),
  file: relPathV,
  slides: array(slideIdV),
  hidden: optional(array(slideIdV)),
  // F6: cópia de `Slide.showWhen` (integridade; guarda da F6)
  conditional: optional(record(triggerExprV, slideIdV)),
});

const chapterV = object<Chapter>('capítulo', {
  id: chapterIdV,
  title: string(),
  start: slideIdV,
  sections: array(sectionV),
  kind: optional(literal('story', 'launcher')),
  unlockWhen: optional(profileExprV),
  pauseSlide: optional(slideIdV),
  onEnd: optional(literal('endShow', 'loop')),
  // F6 (FORMATO §5.9.2, §5.9.4): guarda da F6 (`F6_PROJECT_FIELDS`)
  watches: optional(
    refine(array(watchV), (ws) => {
      const dup = duplicateLogicIds([ws]);
      return dup.length ? `ID repetido entre as regras do capítulo: ${dup.join(', ')}` : null;
    }),
  ),
  hud: optional(object<ChapterHud>('HUD do capítulo', { slide: slideIdV })),
  // F8 (F8.09, F8.15)
  lockedTitle: optional(string()),
  contentWarning: optional(nonEmpty),
  // Depois da F8 (PE40)
  saveable: optional(boolean()),
});

const saveFixupOpV = tagged<SaveFixupOp, 'op'>('correção de save', 'op', {
  renameValue: {
    op: literal('renameValue'),
    variable: varNameV,
    from: union('valor', string(), number()),
    to: union('valor', string(), number()),
  },
  setVar: { op: literal('setVar'), variable: varNameV, value: json() },
});

const saveFixupV = object<SaveFixup>('correção de saves antigos', {
  before: number({ int: true, min: 1 }),
  description: optional(string()),
  ops: array(saveFixupOpV, { min: 1 }),
});

const projectCoverV = object<ProjectCover>('capa do jogo', {
  slide: optional(slideIdV),
  image: optional(assetIdV),
});

export const projectV = object<Project>('projeto', {
  format: literal(FORMAT_ID),
  id: string({ pattern: /^[a-z0-9][a-z0-9_-]*$/, desc: 'ID de projeto (slug)' }),
  title: string(),
  description: optional(string()),
  cover: optional(projectCoverV),
  version: optional(string()),
  authors: optional(array(string())),
  locale: optional(string()),
  stage: object<{ w: number; h: number }>('palco', { w: number({ min: 1 }), h: number({ min: 1 }) }),
  start: slideIdV,
  // F8 (F8.04): título desenhado (integridade: existe; capítulo launcher = aviso `title.notLauncher`)
  titleSlide: optional(slideIdV),
  chapters: array(chapterV, { min: 1 }),
  variables: array(variableDefV),
  tables: array(tableDefV),
  tracks: array(trackDefV),
  characters: array(characterV),
  layouts: optional(array(layoutDefV)),
  fonts: fontSettingsV,
  player: playerSettingsV,
  input: optional(inputSettingsV),
  modules: optional(array(moduleDeclV)),
  assets: record(assetEntryV, assetIdV),
  import: optional(importInfoV),
  contentVersion: optional(number({ int: true, min: 0 })),
  redirects: optional(
    object<NonNullable<Project['redirects']>>('redirecionamentos', {
      slides: optional(record(slideIdV, slideIdV)),
      objects: optional(record(objectIdV, objectIdV)),
    }),
  ),
  saveFixups: optional(array(saveFixupV)),
});

export const sectionFileV = object<SectionFile>('arquivo de seção', {
  format: literal(FORMAT_ID),
  chapter: chapterIdV,
  section: sectionIdV,
  slides: array(slideV),
});

// ---------------------------------------------------------------------------
// Save
// ---------------------------------------------------------------------------

const worldOverrideV = object<WorldOverride>('estado de objeto', {
  visible: optional(boolean()),
  text: optional(string()),
  x: optional(ptV),
  y: optional(ptV),
  image: optional(assetIdV),
  chapter: optional(chapterIdV),
});

const worldStateV = object<WorldState>('estado do mundo', {
  objects: record(worldOverrideV, objectIdV),
  identities: record(worldOverrideV),
});

const varsV = record(json(), varNameV);

/** F8 (F8.14): `<capítulo>/<seção>` de uma passagem. */
const PASSAGE_SECTION_RE = new RegExp(`^${CHAPTER_ID_RE.source.slice(1, -1)}/${SECTION_ID_RE.source.slice(1, -1)}$`);

/** F8 (F8.14; FORMATO §10.5): o estado da passagem (`visits` inteiros ≥ 1; `chosen` = item de `choices`). */
export const passageStateV = object<PassageState>('passagem', {
  section: string({ pattern: PASSAGE_SECTION_RE, desc: '<capítulo>/<seção>' }),
  visits: record(number({ int: true, min: 1, desc: 'entradas' }), slideIdV),
  chosen: record(objectIdV, slideIdV),
});

const callFrameV = object<CallFrame>('quadro de chamada', {
  returnTo: slideIdV,
  callee: slideIdV,
  passage: optional(passageStateV),
});

const savedBgmV = object<{ track: string; volume?: number }>('música salva', {
  track: trackIdV,
  volume: optional(unitV),
});

const checkpointV = object<CheckpointData>('checkpoint', {
  slideId: slideIdV,
  label: optional(string()),
  vars: varsV,
  world: worldStateV,
  callStack: array(callFrameV),
  visited: optional(array(slideIdV)),
  bgm: optional(nullable(savedBgmV)),
  passage: optional(passageStateV),
});

export const saveDataV = object<SaveData>('save', {
  formatVersion: number({ int: true, min: 1 }),
  projectId: nonEmpty,
  gameVersion: optional(string()),
  contentVersion: optional(number({ int: true, min: 0 })),
  slotId: saveSlotV,
  timestamp: nonEmpty,
  slideId: slideIdV,
  chapterId: optional(chapterIdV),
  onEnterApplied: optional(boolean()),
  vars: varsV,
  world: worldStateV,
  callStack: array(callFrameV),
  history: array(slideIdV),
  visited: optional(array(slideIdV)),
  returnTo: optional(slideIdV),
  bgm: nullable(savedBgmV),
  playtimeMs: msV,
  rng: optional(string()),
  checkpoint: optional(checkpointV),
  label: optional(string()),
  // F8 (F8.06, F8.14)
  thumb: optional(assetIdV),
  passage: optional(passageStateV),
});

const playerPrefsV = object<PlayerPrefs>('preferências do jogador', {
  typewriterSpeed: optional(number({ min: 0 })),
  volume: optional(
    object<NonNullable<PlayerPrefs['volume']>>('volumes', {
      master: optional(unitV),
      music: optional(unitV),
      sfx: optional(unitV),
    }),
  ),
  reduceFlashes: optional(boolean()),
  storyMode: optional(boolean()),
  textScale: optional(positiveV),
  autoDelayMs: optional(msV),
  autoPerLetterMs: optional(msV),
  skipUnread: optional(boolean()),
  modules: optional(record(jsonObject())),
  // F8 (F8.07, F8.15)
  boxOpacity: optional(unitV),
  highContrast: optional(boolean()),
  fullscreen: optional(boolean()),
  reduceMotion: optional(boolean()),
  reduceShake: optional(boolean()),
  vibrate: optional(boolean()),
  contentWarnings: optional(boolean()),
});

export const playerProfileV = object<PlayerProfile>('perfil do jogador', {
  formatVersion: number({ int: true, min: 1 }),
  projectId: nonEmpty,
  prefs: playerPrefsV,
  flags: record(json()),
  completedChapters: array(chapterIdV),
  seen: array(slideIdV),
  // F8 (F8.15): avisos de conteúdo já vistos (sem repetição)
  warningsSeen: optional(
    refine(array(chapterIdV), (ids) => (new Set(ids).size === ids.length ? null : 'capítulo repetido em warningsSeen')),
  ),
});

// ---------------------------------------------------------------------------
// Importação: perfis, patches, relatório
// ---------------------------------------------------------------------------

/** Regex que precisa compilar. */
const regexV = refine(string({ desc: 'regex' }), (s) => {
  try {
    new RegExp(s);
    return null;
  } catch (e) {
    return `regex inválida: ${(e as Error).message}`;
  }
});

const actionTemplateV: Validator<ActionTemplate> = refine(jsonObject(), (o) =>
  typeof o['do'] === 'string' ? null : 'template de ação precisa do campo "do"',
);

const macroRuleV = object<MacroRule>('regra de macro', {
  id: nonEmpty,
  macro: nonEmpty,
  module: optional(string()),
  trigger: optional(literal('click', 'hover')),
  chapters: optional(array(chapterIdV)),
  projects: optional(array(nonEmpty, { min: 1 })),
  match: optional(
    object<NonNullable<MacroRule['match']>>('captura', {
      source: literal('shapeName', 'parentName', 'shapeText'),
      pattern: regexV,
    }),
  ),
  actions: array(actionTemplateV),
  handler: optional(nonEmpty),
  category: literal('nav', 'system', 'module', 'drop'),
  advance: optional(boolean()),
  note: optional(string()),
});

const shapeRuleV = object<ShapeRule>('regra de shape', {
  id: nonEmpty,
  name: regexV,
  text: optional(regexV),
  chapters: optional(array(chapterIdV)),
  projects: optional(array(nonEmpty, { min: 1 })),
  remove: optional(boolean()),
  slideKind: optional(literal('dialogue', 'exploration', 'cutscene', 'minigame', 'system')),
  slideTags: optional(array(nonEmpty)),
  slideInput: optional(record(array(actionTemplateV))),
  slideOnEnter: optional(array(actionTemplateV)),
  slideAdvance: optional(
    object<NonNullable<ShapeRule['slideAdvance']>>('avanço por regra', {
      tapAnywhere: optional(boolean()),
      tapActions: optional(array(actionTemplateV)),
    }),
  ),
  slideModule: optional(
    object<NonNullable<ShapeRule['slideModule']>>('módulo por regra', {
      module: nonEmpty,
      params: optional(jsonObject()),
    }),
  ),
  slideChallenge: optional(
    object<NonNullable<ShapeRule['slideChallenge']>>('desafio por regra', {
      title: nonEmpty,
      module: optional(nonEmpty),
      params: optional(jsonObject()),
      onWin: array(actionTemplateV),
      onLose: array(actionTemplateV),
      onSkip: optional(array(actionTemplateV)),
    }),
  ),
  objectClick: optional(array(actionTemplateV)),
  objectEnabledWhen: optional(string()),
  objectTags: optional(array(nonEmpty)),
  objectUi: optional(boolean()),
  objectHidden: optional(boolean()),
  objectIdentity: optional(nonEmpty),
  slideChoices: optional(
    object<NonNullable<ShapeRule['slideChoices']>>('escolhas por regra', {
      wrap: optional(boolean()),
      selectedColor: optional(colorV),
      disabledColor: optional(colorV),
    }),
  ),
  toVariable: optional(
    object<NonNullable<ShapeRule['toVariable']>>('para variável', {
      name: varNameV,
      type: literal('number', 'string', 'boolean', 'list'),
    }),
  ),
  note: optional(string()),
});

export const macroRuleProfileV = object<MacroRuleProfile>('perfil de regras', {
  format: literal('novelo-profile/1'),
  id: nonEmpty,
  title: string(),
  description: optional(string()),
  macros: array(macroRuleV),
  shapes: array(shapeRuleV),
  variables: optional(array(variableDefV)),
  params: optional(jsonObject()),
});

const jsonPointerV = string({ pattern: /^(\/[^/]*)*$/, desc: 'JSON Pointer' });

const patchOpV = tagged<PatchOp, 'op'>('operação de patch', 'op', {
  test: { op: literal('test'), path: jsonPointerV, value: json() },
  set: { op: literal('set'), path: jsonPointerV, value: json() },
  remove: { op: literal('remove'), path: jsonPointerV },
  append: { op: literal('append'), path: jsonPointerV, value: json() },
  insert: {
    op: literal('insert'),
    path: string({ pattern: /^(\/[^/]*)*\/\d+$/, desc: 'JSON Pointer terminado em índice' }),
    value: json(),
  },
});

const patchTargetV = tagged<PatchTarget, 'kind'>('alvo do patch', 'kind', {
  project: { kind: literal('project') },
  table: { kind: literal('table'), id: string({ pattern: /^[A-Za-z0-9_-]+$/, desc: 'ID de tabela' }) },
  slide: { kind: literal('slide'), id: slideIdV },
  object: { kind: literal('object'), id: objectIdV },
});

const hash16V = string({ pattern: /^[0-9a-f]{16}$/, desc: 'hash de 16 hex' });

/** Segmentos de um JSON Pointer (com `~1`/`~0` decodificados). */
function pointerSegments(p: string): string[] {
  return p
    .split('/')
    .slice(1)
    .map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** `set`/`remove`/`insert` que passam por índice de lista exigem um `test` anterior que fixe esse índice. */
function patchOpsIssue(ops: readonly PatchOp[]): string | null {
  for (const [i, op] of ops.entries()) {
    if (op.op !== 'set' && op.op !== 'remove' && op.op !== 'insert') continue;
    const segs = pointerSegments(op.path);
    const lastIndex = segs.findLastIndex((s, k) => /^\d+$/.test(s) && (op.op !== 'insert' || k < segs.length - 1));
    if (lastIndex < 0) continue;
    const ok = ops.slice(0, i).some((t) => {
      if (t.op !== 'test') return false;
      const ts = pointerSegments(t.path);
      return ts.length > lastIndex && ts.slice(0, lastIndex + 1).every((s, k) => s === segs[k]);
    });
    if (!ok) return `ops[${i}] (${op.op} ${op.path}) passa por índice de lista sem "test" anterior que o fixe`;
  }
  return null;
}

const patchV = refine(
  object<Patch>('patch', {
    id: nonEmpty,
    description: string(),
    target: patchTargetV,
    sourceHash: optional(hash16V),
    hash: optional(hash16V),
    ops: array(patchOpV, { min: 1 }),
  }),
  (p) => patchOpsIssue(p.ops),
);

export const patchFileV = object<PatchFile>('arquivo de patches', {
  format: literal('novelo-patches/1'),
  patches: array(patchV),
});

const warningCodeV = custom<WarningCode>('código de aviso', (v, path, issues) => {
  if (typeof v !== 'string' || !Object.hasOwn(WARNING_CODES, v)) {
    issues.push({ path, message: `código de aviso desconhecido: ${JSON.stringify(v)}`, severity: 'error' });
  }
});
const severityV = literal('info', 'warn', 'error');

const importWarningV = object<ImportWarning>('aviso', {
  code: warningCodeV,
  severity: severityV,
  message: string(),
  chapter: optional(chapterIdV),
  slideId: optional(slideIdV),
  objectId: optional(objectIdV),
  shapeName: optional(string()),
  data: optional(jsonObject()),
});

const macroUsageV = object<MacroUsage>('uso de macro', {
  macro: string(),
  chapter: chapterIdV,
  trigger: literal('click', 'hover'),
  count: number({ int: true, min: 0 }),
  resolved: number({ int: true, min: 0 }),
  rules: array(string()),
  byRule: optional(record(number({ int: true, min: 0 }))),
  category: literal('nav', 'system', 'module', 'drop', 'unknown'),
  existsInVba: boolean(),
});

const unresolvedV = object<UnresolvedRef>('referência não resolvida', {
  kind: literal('macro', 'slide', 'asset', 'shape', 'expression'),
  chapter: chapterIdV,
  slideId: optional(slideIdV),
  objectId: optional(objectIdV),
  shapeName: optional(string()),
  macro: optional(string()),
  detail: string(),
});

const fontUsageV = object<FontUsage>('uso de fonte', {
  family: string(),
  chars: number({ int: true, min: 0 }),
  runs: number({ int: true, min: 0 }),
  slides: number({ int: true, min: 0 }),
  substitute: optional(string()),
  metricCompatible: optional(boolean()),
  decorative: optional(boolean()),
});

const kindBytesV = object<{ count: number; bytes: number }>('contagem', {
  count: number({ int: true, min: 0 }),
  bytes: number({ int: true, min: 0 }),
});

const weightReportV = object<WeightReport>('peso', {
  sourceBytes: number({ min: 0 }),
  mediaBytes: number({ min: 0 }),
  dedupedBytes: number({ min: 0 }),
  byKind: object<WeightReport['byKind']>('peso por tipo', {
    image: optional(kindBytesV),
    audio: optional(kindBytesV),
    video: optional(kindBytesV),
    font: optional(kindBytesV),
    data: optional(kindBytesV),
    other: optional(kindBytesV),
  }),
  builtBytes: optional(number({ min: 0 })),
});

const chapterStatsV = object<ChapterImportStats>('estatística de capítulo', {
  id: chapterIdV,
  file: string(),
  slides: number({ int: true, min: 0 }),
  hidden: number({ int: true, min: 0 }),
  objects: number({ int: true, min: 0 }),
  effects: number({ int: true, min: 0 }),
  warnings: number({ int: true, min: 0 }),
  slidesWithoutWarnings: number({ int: true, min: 0 }),
});

const fidelitySummaryV = object<FidelitySummary>('resumo de fidelidade', {
  generatedAt: string(),
  mode: literal('static', 'end'),
  meanDiff: unitV,
  slides: array(
    object<FidelitySummary['slides'][number]>('fidelidade do slide', {
      slideId: slideIdV,
      diff: unitV,
      diffPixels: number({ int: true, min: 0 }),
    }),
  ),
});

const flowSummaryV = object<FlowSummary>('resumo de fluxo', {
  generatedAt: string(),
  reachable: number({ int: true, min: 0 }),
  unreachable: array(slideIdV),
  deadEnds: array(slideIdV),
  deadLinks: array(
    object<FlowSummary['deadLinks'][number]>('link morto', {
      from: slideIdV,
      objectId: optional(objectIdV),
      target: string(),
    }),
  ),
});

export const importReportV = object<ImportReport>('relatório de importação', {
  format: literal('novelo-import-report/1'),
  projectId: nonEmpty,
  generatedAt: string(),
  importerVersion: string(),
  profile: string(),
  durationMs: msV,
  sources: array(
    object<ImportReport['sources'][number]>('origem', {
      chapter: chapterIdV,
      file: string(),
      bytes: number({ min: 0 }),
      sha256: optional(string()),
      slides: number({ int: true, min: 0 }),
      hidden: number({ int: true, min: 0 }),
      mediaBytes: number({ min: 0 }),
    }),
  ),
  chapters: array(chapterStatsV),
  warnings: array(importWarningV),
  macros: array(macroUsageV),
  unresolved: array(unresolvedV),
  fonts: array(fontUsageV),
  weight: weightReportV,
  vba: optional(
    array(
      object<NonNullable<ImportReport['vba']>[number]>('módulo VBA', {
        chapter: chapterIdV,
        module: string(),
        lines: number({ int: true, min: 0 }),
        file: relPathV,
      }),
    ),
  ),
  patches: optional(
    array(
      object<NonNullable<ImportReport['patches']>[number]>('estado de patch', {
        id: string(),
        status: literal('applied', 'lost', 'skipped'),
        detail: optional(string()),
      }),
    ),
  ),
  fidelity: optional(fidelitySummaryV),
  flow: optional(flowSummaryV),
});

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

const builtFileV = object<BuiltFile>('arquivo publicado', {
  file: relPathV,
  mime: string({ pattern: /^[a-z]+\/[a-z0-9.+-]+$/, desc: 'MIME' }),
  bytes: number({ min: 0, int: true }),
  w: optional(number({ min: 0, int: true })),
  h: optional(number({ min: 0, int: true })),
  // depois da F8 (PE43): o arquivo mora dentro de um pacote de mídia
  pack: optional(
    object<BuiltFilePackRef>('lugar no pacote de mídia', {
      file: relPathV,
      offset: number({ min: 0, int: true }),
    }),
  ),
});

const mediaPackV = object<MediaPackInfo>('pacote de mídia', {
  bytes: number({ min: 0, int: true }),
  sha256: string({ pattern: /^[0-9a-f]{64}$/, desc: 'sha256 (64 hex minúsculos)' }),
  // depois da F8 (PE49): as seções que usam o pacote
  sections: optional(array(nonEmpty)),
});

export const buildManifestV = object<BuildManifest>('manifesto de build', {
  format: literal('novelo-build/1'),
  projectId: nonEmpty,
  builtAt: nonEmpty,
  engineVersion: nonEmpty,
  images: record(builtFileV),
  media: record(builtFileV, assetIdV),
  fontsCss: relPathV,
  sections: record(array(relPathV, { min: 1 })),
  chunkSlides: number({ int: true, min: 1 }),
  tables: record(relPathV),
  scripts: optional(record(relPathV)),
  totalBytes: number({ min: 0 }),
  // F7 (W15, G4): sha256 dos bytes do `game/project.json` publicado (64 hex minúsculos)
  projectSha256: optional(string({ pattern: /^[0-9a-f]{64}$/, desc: 'sha256 (64 hex minúsculos)' })),
  // F8 (F8.06): variante pequena das imagens que podem ser miniatura de save
  thumbs: optional(record(builtFileV, assetIdV)),
  // F8 (F8.01): com que engine o site foi gerado (sem caminho)
  engine: optional(
    object<BuildEngineInfo>('engine do build', {
      version: nonEmpty,
      commit: optional(string({ pattern: /^[0-9a-f]{40}$/, desc: 'commit (40 hex minúsculos)' })),
      dirty: optional(boolean()),
    }),
  ),
  // depois da F8 (PE43): pacotes de mídia (o pacote do itch.io)
  packs: optional(record(mediaPackV)),
});
