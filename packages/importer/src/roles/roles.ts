/**
 * PAPÉIS DE FALA (F5, tarefa I01 — docs/PLANO_F5.md): marca `TextBody.role` `dialogue` (a caixa de
 * fala) e `speaker` (a etiqueta com o nome de quem fala) nos objetos importados. É o que deixa o
 * histórico, o tamanho do texto e a leitura em retrato do player (P02) valerem nos jogos importados SEM
 * compactar, e o "semelhante"/Falante do editor (E06/E15) acharem a caixa pelo papel.
 *
 * De onde vem a marcação (nesta ordem):
 *
 * 1. **Regras do PERFIL** (`params.textRoles.rules`, DADOS — CONTRACT do importador, seção I01): cada
 *    regra descreve uma peça de um "kit" de fala medido na análise (nome do shape, grupo pai, forma,
 *    caixa no palco ± tolerância, fonte, tamanho, preenchimento, texto, máquina de escrever, tipo do
 *    slide, faixa de slides). As de `dialogue` rodam primeiro; as de `speaker` podem exigir uma caixa
 *    de fala no MESMO slide a ≤ `near` pt (`near`) e texto curto (`maxChars`).
 * 2. **"Semelhante" (reserva, regra 2 do E06 — `editor/src/doc/similar.ts`)**: um objeto com texto
 *    ainda sem papel que tem a MESMA forma no MESMO lugar (x, y e largura no referencial do slide a
 *    ±`SIMILAR_TOLERANCE_PT`, giro a ±`SIMILAR_TOLERANCE_DEG`; a altura não conta em caixa de texto)
 *    que um objeto marcado por regra NO MESMO capítulo ganha o papel dele. As regras 1 (mesmo papel) e
 *    3 (mesmo nome dado) do E06 não valem aqui: nos importados nada tem papel ainda e os nomes são
 *    CÓDIGO (`Next` é a seta e também o texto-botão de um estilo de fala).
 * 3. **"Continuação" (reserva)**: um objeto com texto ainda sem papel com o MESMO texto no MESMO
 *    lugar (x, y ± `SIMILAR_TOLERANCE_PT`; a largura pode mudar) que uma peça marcada do slide ANTERIOR do
 *    capítulo ganha o papel dela — a narração que acumula frases (Salve: a nova entra pela máquina de
 *    escrever; as de cima ficam, às vezes com a caixa redimensionada).
 *
 * Nada some em silêncio e nada é trocado: um objeto que JÁ tem papel (`data` do conversor de texto,
 * ou um patch do editor) fica como está; conflito — a mesma caixa casando com regras dos dois papéis,
 * semelhante a caixas de papéis diferentes, ou uma regra apontando um objeto que já tem OUTRO papel —
 * vira aviso (`ROLE_AMBIGUOUS_CODE`) e o objeto fica com o papel que já tinha (ou sem papel). E a
 * decisão do usuário vale: um objeto que o editor DESMARCOU ("Desmarcar fala" — reconhecido pelos
 * patches em `role-patches.ts`) vem em `exclude` e fica sem papel (só ele: os outros não mudam).
 *
 * Roda como passo de PROJETO no fim da importação (`importProject`, depois dos patches): os patches
 * testam o JSON convertido e não veem o papel; a reimportação dos jogos "em migração" só muda `role`.
 * `planTextRoles` é a mesma conta SEM gravar (o que o passo daria), para a checagem de hash dos patches.
 * PURO sobre o rascunho (sem Node). Dono: I01 (PLANO_F5 §3).
 */
import {
  IDENTITY,
  WARNING_CODES,
  multiply,
  objectMatrix,
  type ChapterId,
  type JsonValue,
  type Matrix2D,
  type MacroRuleProfile,
  type ObjectId,
  type SceneObject,
  type ShapeObject,
  type Slide,
  type SlideId,
  type SlideKind,
  type WarningCode,
} from '@vnbobo/format';
import type { ImportContext, ProjectDraft } from '../context.ts';

/** Os dois papéis de fala (os outros — `data`, `ui` — não são desta marcação). */
export type SpeechRole = 'dialogue' | 'speaker';

/** Folga (pt) padrão da caixa de uma regra e do "semelhante" (= `SIMILAR_TOLERANCE_PT` do E06). */
export const SIMILAR_TOLERANCE_PT = 1;
/** Folga (graus) do giro no "semelhante" (= `SIMILAR_TOLERANCE_DEG` do E06). */
export const SIMILAR_TOLERANCE_DEG = 0.5;
/** Tamanho máximo (caracteres, sem espaços nas pontas) de um NOME na etiqueta, se a regra não disser. */
export const SPEAKER_MAX_CHARS = 32;

/** Código próprio pedido ao arquiteto (CONTRACT do importador, I01, pedido 1). */
export const ROLE_AMBIGUOUS_WANTED = 'text.roleAmbiguous';

/**
 * Código do aviso de caixa ambígua. O código próprio (`ROLE_AMBIGUOUS_WANTED`) foi PEDIDO ao arquiteto
 * (o formato está congelado na onda 1 da F5); enquanto ele não existe em `WARNING_CODES`, o aviso sai
 * como `action.badParameter` (o mesmo das regras malformadas: a ambiguidade é das REGRAS do perfil,
 * que não decidem aquele objeto), com a mensagem "Papel de fala ambíguo: …" e `data.role:
 * 'ambiguous'`. Quando o código entrar no catálogo, este troca sozinho (nenhuma linha muda aqui) — ENTROU
 * na W9 (fim da onda 1 da F5, `info`): hoje o aviso sai como `text.roleAmbiguous`.
 */
export const ROLE_AMBIGUOUS_CODE: WarningCode = (
  Object.hasOwn(WARNING_CODES, ROLE_AMBIGUOUS_WANTED) ? ROLE_AMBIGUOUS_WANTED : 'action.badParameter'
) as WarningCode;

/** Caixa (pt, referencial do SLIDE) — cada campo opcional numa regra. */
export interface RoleBox {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
}

/**
 * Regra de papel (`params.textRoles.rules[]`, dados do perfil). Todos os campos presentes precisam
 * valer (E); ausente = qualquer valor.
 */
export interface TextRoleRule {
  id: string;
  role: SpeechRole;
  /**
   * Só nestes projetos (`ImportOptions.projectId`). Para regras de UM jogo num perfil compartilhado
   * (o `generic`): sem o filtro, qualquer importação com o mesmo capítulo e o mesmo desenho seria marcada.
   */
  projects?: string[];
  chapters?: ChapterId[];
  /** Faixas de POSIÇÃO de slide (1-based, contando ocultos — o número do VBA): `"9-766,771-794,958"`. */
  slides?: string;
  /** Regex do nome do shape. */
  name?: string;
  /** Regex do nome do grupo pai MAIS PRÓXIMO (`^$` = só objetos do nível de cima, que têm pai `""`). */
  parent?: string;
  /** Preset da geometria (`rect`, `roundRect`…) ou `custom` (caminho livre). */
  geometry?: string;
  /** Caixa no referencial do slide, em pt, a ± `tolerance`. */
  box?: RoleBox;
  /** Folga da caixa em pt (padrão `SIMILAR_TOLERANCE_PT`). */
  tolerance?: number;
  /** Regex da família do 1º trecho com texto (como autorada: `Comic Sans MS`). */
  font?: string;
  /** Tamanho do 1º trecho com texto: `[mín, máx]` pt. */
  size?: [number, number];
  /** Negrito do 1º trecho com texto. */
  bold?: boolean;
  /** Preenchimento: `none`, ou regex da cor sólida (`^#000000`). */
  fill?: string;
  /** Regex do texto (parágrafos unidos por `\n`). */
  text?: string;
  /** Texto com pelo menos um caractere visível. */
  nonEmpty?: boolean;
  /** Exige (true) ou proíbe (false) animação por letra/palavra (máquina de escrever) NESTE objeto. */
  typewriter?: boolean;
  /** Tipo do slide (`dialogue` = o importador promoveu a seta de fala a "tocar em qualquer lugar"). */
  slideKind?: SlideKind;
  /** Só `speaker`: exige caixa `dialogue` no MESMO slide a ≤ `near` pt (distância entre as caixas). */
  near?: number;
  /** Só `speaker`: no máximo N caracteres (padrão `SPEAKER_MAX_CHARS`); vazio nunca é nome. */
  maxChars?: number;
  note?: string;
}

export interface TextRoleParams {
  rules: TextRoleRule[];
  /** Reserva do "semelhante" (padrão true). */
  similar: boolean;
  /** Reserva da "continuação" (padrão true). */
  carry: boolean;
}

/** Regra lida + o que ela compilou (regex, faixas). */
interface CompiledRule {
  rule: TextRoleRule;
  name?: RegExp;
  parent?: RegExp;
  font?: RegExp;
  fill?: RegExp;
  text?: RegExp;
  projects?: ReadonlySet<string>;
  chapters?: ReadonlySet<ChapterId>;
  slides?: readonly (readonly [number, number])[];
  tolerance: number;
}

export interface TextRoleStats {
  /** Caixas de fala marcadas AGORA (regras + reservas); as que já tinham o papel contam em `kept`. */
  dialogue: number;
  speaker: number;
  /** Marcadas pela reserva do "semelhante". */
  similar: { dialogue: number; speaker: number };
  /** Marcadas pela reserva da "continuação" (o mesmo texto no mesmo lugar do slide anterior). */
  carried: { dialogue: number; speaker: number };
  /** Marcadas por regra (ID → quantas). */
  byRule: Record<string, number>;
  /** Por capítulo: caixas, etiquetas e slides com caixa de fala. */
  byChapter: Record<ChapterId, { dialogue: number; speaker: number; slides: number }>;
  /** Objetos que já tinham o papel que a regra daria (nada a fazer). */
  kept: number;
  /** Objetos que o passo marcaria, mas o usuário DESMARCOU no editor (`exclude`): ficam sem papel. */
  unmarked: number;
  /** Avisos de caixa ambígua. */
  ambiguous: number;
  /** Problemas do perfil (regra malformada — ignorada). */
  issues: string[];
}

// ---------------------------------------------------------------------------
// Parâmetros do perfil
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, JsonValue> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `"9-766,771-794,958"` → faixas inclusivas (vazio/inválido → `null`). */
export function parseSlideRanges(spec: string): [number, number][] | null {
  const out: [number, number][] = [];
  for (const part of spec.split(',')) {
    const m = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : a;
    if (b < a) return null;
    out.push([a, b]);
  }
  return out.length ? out : null;
}

const RULE_KEYS = new Set([
  'id',
  'role',
  'projects',
  'chapters',
  'slides',
  'name',
  'parent',
  'geometry',
  'box',
  'tolerance',
  'font',
  'size',
  'bold',
  'fill',
  'text',
  'nonEmpty',
  'typewriter',
  'slideKind',
  'near',
  'maxChars',
  'note',
]);

function regex(v: unknown, field: string, issues: string[], where: string): RegExp | undefined | null {
  if (v === undefined) return undefined;
  if (typeof v !== 'string') {
    issues.push(`${where}: "${field}" não é texto`);
    return null;
  }
  try {
    return new RegExp(v, 'u');
  } catch (e) {
    issues.push(`${where}: "${field}" não é uma regex válida (${(e as Error).message})`);
    return null;
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function compileRule(raw: unknown, i: number, issues: string[]): CompiledRule | null {
  const where = `params.textRoles.rules[${i}]`;
  if (!isObj(raw)) {
    issues.push(`${where}: não é um objeto`);
    return null;
  }
  const r = raw as unknown as TextRoleRule;
  const bad = (msg: string): null => {
    issues.push(`${where}${typeof r.id === 'string' ? ` (${r.id})` : ''}: ${msg}`);
    return null;
  };
  for (const k of Object.keys(raw)) if (!RULE_KEYS.has(k)) return bad(`chave desconhecida "${k}"`);
  if (typeof r.id !== 'string' || !r.id) return bad('sem "id"');
  if (r.role !== 'dialogue' && r.role !== 'speaker') return bad('"role" precisa ser dialogue ou speaker');
  const out: CompiledRule = { rule: r, tolerance: SIMILAR_TOLERANCE_PT };
  if (r.projects !== undefined) {
    if (!Array.isArray(r.projects) || !r.projects.length || !r.projects.every((p) => typeof p === 'string' && p))
      return bad('"projects" precisa ser lista de IDs de projeto');
    out.projects = new Set(r.projects);
  }
  if (r.chapters !== undefined) {
    if (!Array.isArray(r.chapters) || !r.chapters.every((c) => typeof c === 'string'))
      return bad('"chapters" precisa ser lista de capítulos');
    out.chapters = new Set(r.chapters);
  }
  if (r.slides !== undefined) {
    const ranges = typeof r.slides === 'string' ? parseSlideRanges(r.slides) : null;
    if (!ranges) return bad('"slides" precisa ser faixas como "9-766,958"');
    out.slides = ranges;
  }
  for (const f of ['name', 'parent', 'font', 'fill', 'text'] as const) {
    const re = regex(r[f], f, issues, where);
    if (re === null) return null;
    if (re) out[f] = re;
  }
  if (r.geometry !== undefined && typeof r.geometry !== 'string') return bad('"geometry" não é texto');
  if (r.box !== undefined) {
    if (!isObj(r.box) || !Object.entries(r.box).every(([k, v]) => ['x', 'y', 'w', 'h'].includes(k) && isNum(v)))
      return bad('"box" precisa ser { x?, y?, w?, h? } em pt');
  }
  if (r.tolerance !== undefined) {
    if (!isNum(r.tolerance) || r.tolerance < 0) return bad('"tolerance" precisa ser número ≥ 0');
    out.tolerance = r.tolerance;
  }
  if (r.size !== undefined && !(Array.isArray(r.size) && r.size.length === 2 && r.size.every(isNum)))
    return bad('"size" precisa ser [mín, máx]');
  for (const f of ['bold', 'nonEmpty', 'typewriter'] as const)
    if (r[f] !== undefined && typeof r[f] !== 'boolean') return bad(`"${f}" precisa ser true/false`);
  if (r.slideKind !== undefined && typeof r.slideKind !== 'string') return bad('"slideKind" não é texto');
  if (r.near !== undefined) {
    if (r.role !== 'speaker') return bad('"near" só vale em regra de speaker');
    if (!isNum(r.near) || r.near < 0) return bad('"near" precisa ser número ≥ 0');
  }
  if (r.maxChars !== undefined && !(isNum(r.maxChars) && r.maxChars > 0)) return bad('"maxChars" precisa ser > 0');
  return out;
}

/**
 * Lê `params.textRoles` do perfil: `{ rules: TextRoleRule[], similar?: boolean, carry?: boolean }`. Regra malformada é
 * IGNORADA e entra em `issues` (o passo avisa; o teste dos perfis embutidos exige 0 problemas). Sem a
 * chave = nenhuma regra (e o "semelhante" não tem de onde partir: nada é marcado).
 */
export function textRoleParams(profile: Pick<MacroRuleProfile, 'params'>): {
  params: TextRoleParams;
  compiled: CompiledRule[];
  issues: string[];
} {
  const issues: string[] = [];
  const raw = profile.params?.['textRoles'];
  const params: TextRoleParams = { rules: [], similar: true, carry: true };
  const compiled: CompiledRule[] = [];
  if (raw === undefined) return { params, compiled, issues };
  if (!isObj(raw)) {
    issues.push('params.textRoles: não é um objeto');
    return { params, compiled, issues };
  }
  for (const k of Object.keys(raw))
    if (!['rules', 'similar', 'carry', 'note'].includes(k)) issues.push(`params.textRoles: chave desconhecida "${k}"`);
  for (const f of ['similar', 'carry'] as const) {
    const v = raw[f];
    if (v === undefined) continue;
    if (typeof v === 'boolean') params[f] = v;
    else issues.push(`params.textRoles.${f}: precisa ser true/false`);
  }
  const rules = raw['rules'] ?? [];
  if (!Array.isArray(rules)) {
    issues.push('params.textRoles.rules: não é uma lista');
    return { params, compiled, issues };
  }
  const ids = new Set<string>();
  rules.forEach((r, i) => {
    const c = compileRule(r, i, issues);
    if (!c) return;
    if (ids.has(c.rule.id)) {
      issues.push(`params.textRoles.rules[${i}]: id "${c.rule.id}" repetido`);
      return;
    }
    ids.add(c.rule.id);
    compiled.push(c);
    params.rules.push(c.rule);
  });
  return { params, compiled, issues };
}

// ---------------------------------------------------------------------------
// Candidatos (formas com texto) e o que as regras olham
// ---------------------------------------------------------------------------

/** Uma forma com texto num slide, com o que as regras e o "semelhante" comparam. */
export interface RoleCandidate {
  chapter: ChapterId;
  slide: Slide;
  /** Posição do slide no arquivo (`origin.index`; `0` sem origem). */
  index: number;
  object: ShapeObject;
  /** Nome do grupo pai mais próximo (`''` = nível de cima). */
  parent: string;
  /** Caixa SEM giro no referencial do slide (canto, tamanho) e giro em [0, 360). */
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  /** Assinatura da geometria (`p:<preset>`, `c:<caminho>`). */
  geometry: string;
  text: string;
  /** Animado por letra ou palavra (`iterate` letter/word — a máquina de escrever) na timeline do slide. */
  typewriter: boolean;
}

/** Assinatura da geometria (a mesma do E06): o preset (sem ajustes) ou o caminho livre inteiro. */
export function geometrySignature(o: ShapeObject): string {
  const g = o.geometry;
  return 'preset' in g ? `p:${g.preset}` : `c:${JSON.stringify(g)}`;
}

/** Caixa sem giro + giro na tela a partir da matriz de mundo (a conta do E06; espelho não conta). */
function worldPose(m: Matrix2D, w: number, h: number): { x: number; y: number; rot: number } {
  const det = m[0] * m[3] - m[1] * m[2];
  const sx = det < 0 ? -1 : 1;
  let rot = (Math.atan2(m[1] * sx, m[0] * sx) * 180) / Math.PI;
  rot = ((rot % 360) + 360) % 360;
  if (rot > 360 - 1e-9) rot = 0;
  const cx = m[0] * (w / 2) + m[2] * (h / 2) + m[4];
  const cy = m[1] * (w / 2) + m[3] * (h / 2) + m[5];
  return { x: cx - w / 2, y: cy - h / 2, rot };
}

function plainTextOf(o: ShapeObject): string {
  return (o.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

function typewriterTargets(slide: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const t = slide.timeline;
  if (!t) return out;
  for (const g of t.main)
    for (const e of g.effects) if (e.iterate && e.iterate.type !== 'element') out.add(e.target.object);
  for (const s of t.interactive ?? [])
    for (const g of s.groups)
      for (const e of g.effects) if (e.iterate && e.iterate.type !== 'element') out.add(e.target.object);
  return out;
}

/** Formas com texto de um slide (ordem de desenho), com a caixa no referencial do slide. */
export function slideCandidates(chapter: ChapterId, slide: Slide): RoleCandidate[] {
  const out: RoleCandidate[] = [];
  const tw = typewriterTargets(slide);
  const walk = (list: readonly SceneObject[], parent: Matrix2D, parentName: string): void => {
    for (const o of list) {
      const m = multiply(parent, objectMatrix(o));
      if (o.kind === 'group') {
        walk(o.children, m, o.name);
        continue;
      }
      if (o.kind !== 'shape' || !o.text) continue;
      const pose = worldPose(m, o.w, o.h);
      out.push({
        chapter,
        slide,
        index: slide.origin?.index ?? 0,
        object: o,
        parent: parentName,
        x: pose.x,
        y: pose.y,
        w: o.w,
        h: o.h,
        rot: pose.rot,
        geometry: geometrySignature(o),
        text: plainTextOf(o),
        typewriter: tw.has(o.id),
      });
    }
  };
  walk(slide.objects, IDENTITY, '');
  return out;
}

function firstRun(o: ShapeObject): { font: string; size: number; bold: boolean } | null {
  const runs = (o.text?.paragraphs ?? []).flatMap((p) => p.runs);
  const r = runs.find((x) => x.text.trim()) ?? runs[0];
  if (r) return { font: r.font, size: r.size, bold: !!r.bold };
  const end = o.text?.paragraphs[0]?.endStyle;
  return end ? { font: end.font, size: end.size, bold: !!end.bold } : null;
}

function fillLabel(o: ShapeObject): string {
  const f = o.fill;
  if (f.type === 'none') return 'none';
  if (f.type === 'solid') return f.color;
  return f.type;
}

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol + 1e-9;

/** Distância (pt) entre duas caixas alinhadas: 0 se se tocam ou se sobrepõem. */
export function boxGap(a: { x: number; y: number; w: number; h: number }, b: typeof a): number {
  const dx = Math.max(0, a.x - (b.x + b.w), b.x - (a.x + a.w));
  const dy = Math.max(0, a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.max(dx, dy);
}

/** A regra casa com o candidato? (sem o `near`, que depende das caixas de fala do slide). */
function ruleMatches(c: CompiledRule, k: RoleCandidate): boolean {
  const r = c.rule;
  if (c.chapters && !c.chapters.has(k.chapter)) return false;
  if (c.slides && !c.slides.some(([a, b]) => k.index >= a && k.index <= b)) return false;
  if (r.slideKind !== undefined && k.slide.kind !== r.slideKind) return false;
  if (c.name && !c.name.test(k.object.name)) return false;
  if (c.parent && !c.parent.test(k.parent)) return false;
  if (r.geometry !== undefined) {
    const g = r.geometry === 'custom' ? !('preset' in k.object.geometry) : k.geometry === `p:${r.geometry}`;
    if (!g) return false;
  }
  if (r.box) {
    const b = r.box;
    if (b.x !== undefined && !near(k.x, b.x, c.tolerance)) return false;
    if (b.y !== undefined && !near(k.y, b.y, c.tolerance)) return false;
    if (b.w !== undefined && !near(k.w, b.w, c.tolerance)) return false;
    if (b.h !== undefined && !near(k.h, b.h, c.tolerance)) return false;
  }
  if (c.font || r.size || r.bold !== undefined) {
    const run = firstRun(k.object);
    if (!run) return false;
    if (c.font && !c.font.test(run.font)) return false;
    if (r.size && (run.size < r.size[0] - 1e-9 || run.size > r.size[1] + 1e-9)) return false;
    if (r.bold !== undefined && run.bold !== r.bold) return false;
  }
  if (c.fill && !c.fill.test(fillLabel(k.object))) return false;
  if (c.text && !c.text.test(k.text)) return false;
  if (r.nonEmpty && !k.text.trim()) return false;
  if (r.typewriter !== undefined && k.typewriter !== r.typewriter) return false;
  if (r.role === 'speaker') {
    const t = k.text.trim();
    if (!t || [...t].length > (r.maxChars ?? SPEAKER_MAX_CHARS)) return false;
  }
  return true;
}

/** Regra 2 do E06 (mesma forma no mesmo lugar), entre duas formas com texto. */
export function sameShapeSamePlace(a: RoleCandidate, b: RoleCandidate, tolerancePt = SIMILAR_TOLERANCE_PT): boolean {
  if (a.geometry !== b.geometry) return false;
  if (!near(a.x, b.x, tolerancePt) || !near(a.y, b.y, tolerancePt) || !near(a.w, b.w, tolerancePt)) return false;
  const d = Math.abs(a.rot - b.rot) % 360;
  return Math.min(d, 360 - d) <= SIMILAR_TOLERANCE_DEG + 1e-9;
}

// ---------------------------------------------------------------------------
// O passo
// ---------------------------------------------------------------------------

function emptyStats(issues: string[]): TextRoleStats {
  return {
    dialogue: 0,
    speaker: 0,
    similar: { dialogue: 0, speaker: 0 },
    carried: { dialogue: 0, speaker: 0 },
    byRule: {},
    byChapter: {},
    kept: 0,
    unmarked: 0,
    ambiguous: 0,
    issues,
  };
}

/** Opções do passo. */
export interface MarkTextRolesOptions {
  /**
   * Objetos que o passo NÃO grava: os que o usuário DESMARCOU no editor ("Desmarcar fala"), reconhecidos
   * pelos patches (`guardRolePatches` em `role-patches.ts`). Só o papel DELES deixa de ser gravado: a conta
   * é a de sempre (eles continuam valendo como referência do `near` e das reservas), então nenhum OUTRO
   * objeto muda por causa da decisão — a reimportação dá o que o editor mostrava.
   */
  exclude?: ReadonlySet<ObjectId>;
}

type WarnFn = (code: WarningCode, message: string, where: Parameters<ImportContext['warnings']['add']>[2]) => void;

/** De onde veio um papel novo (contado só quando é gravado). */
type MarkedBy = { rule: string } | 'similar' | 'carried';

/** O resultado da conta (sem gravar): o papel de cada candidato marcado e, dos novos, de onde veio. */
interface RolePass {
  roleOf: Map<RoleCandidate, SpeechRole>;
  fresh: Map<RoleCandidate, MarkedBy>;
  order: { chapter: ChapterId; slide: SlideId }[];
}

const isSpeechRole = (r: string | undefined): r is SpeechRole => r === 'dialogue' || r === 'speaker';

/**
 * A conta dos papéis (passos 0–4), SEM gravar. `warn` recebe os avisos de ambiguidade (o plano passa um
 * que descarta). Regras com `projects` que não incluem `projectId` ficam de fora.
 */
function computeRoles(
  draft: ProjectDraft,
  compiledAll: readonly CompiledRule[],
  params: TextRoleParams,
  projectId: string | undefined,
  stats: TextRoleStats,
  warnAdd: WarnFn,
): RolePass {
  const compiled = compiledAll.filter((c) => !c.projects || (projectId !== undefined && c.projects.has(projectId)));
  const dialogueRules = compiled.filter((c) => c.rule.role === 'dialogue');
  const speakerRules = compiled.filter((c) => c.rule.role === 'speaker');
  if (!compiled.length) return { roleOf: new Map(), fresh: new Map(), order: [] };

  /** Papel de cada candidato marcado (os que já tinham + os novos), slides na ordem do capítulo. */
  const roleOf = new Map<RoleCandidate, SpeechRole>();
  const fresh = new Map<RoleCandidate, MarkedBy>();
  const bySlide = new Map<SlideId, RoleCandidate[]>();
  const order: { chapter: ChapterId; slide: SlideId }[] = [];
  const all: RoleCandidate[] = [];
  for (const sec of draft.sections)
    for (const slide of sec.slides) {
      const list = slideCandidates(sec.chapter, slide);
      bySlide.set(slide.id, list);
      order.push({ chapter: sec.chapter, slide: slide.id });
      all.push(...list);
    }
  const existing = (k: RoleCandidate): string | undefined => k.object.text?.role;
  const mark = (k: RoleCandidate, role: SpeechRole, by: MarkedBy): void => {
    roleOf.set(k, role);
    fresh.set(k, by);
  };
  const warn = (k: RoleCandidate, message: string, data: Record<string, JsonValue>): void => {
    stats.ambiguous++;
    warnAdd(ROLE_AMBIGUOUS_CODE, `Papel de fala ambíguo: ${message}`, {
      chapter: k.chapter,
      slideId: k.slide.id,
      objectId: k.object.id,
      shapeName: k.object.name,
      data: { role: 'ambiguous', ...data },
    });
  };

  // 0. o que já tem papel de fala (patch do editor, reimportação) é ponto de partida e não muda
  for (const k of all) {
    const had = existing(k);
    if (isSpeechRole(had)) roleOf.set(k, had);
  }
  // 1. regras de caixa de fala
  for (const k of all) {
    const hit = dialogueRules.find((c) => ruleMatches(c, k));
    if (!hit) continue;
    const had = existing(k);
    if (had === 'dialogue') stats.kept++;
    else if (had)
      warn(k, `a regra "${hit.rule.id}" diz caixa de fala, mas o objeto já é "${had}" (fica "${had}")`, {
        rule: hit.rule.id,
        existing: had,
      });
    else mark(k, 'dialogue', { rule: hit.rule.id });
  }
  // 2. regras de etiqueta (com a caixa de fala do mesmo slide, se a regra pedir)
  for (const k of all) {
    const hit = speakerRules.find((c) => {
      if (!ruleMatches(c, k)) return false;
      const max = c.rule.near;
      if (max === undefined) return true;
      return (bySlide.get(k.slide.id) ?? []).some(
        (d) => d !== k && roleOf.get(d) === 'dialogue' && boxGap(d, k) <= max + 1e-9,
      );
    });
    if (!hit) continue;
    const had = existing(k);
    if (had === 'speaker') stats.kept++;
    else if (had)
      warn(k, `a regra "${hit.rule.id}" diz nome, mas o objeto já é "${had}" (fica "${had}")`, {
        rule: hit.rule.id,
        existing: had,
      });
    else if (roleOf.get(k) === 'dialogue')
      // a mesma caixa nas regras dos dois papéis: fica a caixa de fala (as regras dela vêm antes)
      warn(k, `casa com regras de caixa de fala e de nome ("${hit.rule.id}"); fica caixa de fala`, {
        rule: hit.rule.id,
        kept: 'dialogue',
      });
    else mark(k, 'speaker', { rule: hit.rule.id });
  }
  const nameLike = (k: RoleCandidate): boolean => {
    const t = k.text.trim();
    return !!t && [...t].length <= SPEAKER_MAX_CHARS;
  };
  // 3. reserva: "semelhante" a uma peça marcada, no mesmo capítulo
  if (params.similar) {
    // referências únicas por capítulo + geometria (as cópias de uma caixa estão no mesmo lugar)
    const refs = new Map<string, { k: RoleCandidate; role: SpeechRole }[]>();
    for (const [k, role] of roleOf) {
      const key = `${k.chapter}\u0000${k.geometry}`;
      const list = refs.get(key) ?? [];
      if (!list.some((r) => r.role === role && sameShapeSamePlace(r.k, k, 1e-6))) list.push({ k, role });
      refs.set(key, list);
    }
    const hits: [RoleCandidate, SpeechRole][] = [];
    for (const k of all) {
      if (roleOf.has(k) || existing(k)) continue;
      const list = refs.get(`${k.chapter}\u0000${k.geometry}`);
      if (!list) continue;
      const roles = new Set<SpeechRole>();
      for (const r of list) if (sameShapeSamePlace(r.k, k)) roles.add(r.role);
      if (!roles.size) continue;
      if (roles.size > 1) {
        warn(k, 'mesma forma no mesmo lugar de uma caixa de fala E de um nome; fica sem papel', {
          similar: ['dialogue', 'speaker'],
        });
        continue;
      }
      const role = [...roles][0] as SpeechRole;
      // nome vazio ou longo demais não é etiqueta (mesma régua das regras)
      if (role === 'speaker' && !nameLike(k)) continue;
      hits.push([k, role]);
    }
    for (const [k, role] of hits) mark(k, role, 'similar');
  }
  // 4. reserva: continuação (na ordem do capítulo: uma frase que fica por vários slides passa adiante)
  if (params.carry) {
    let prev: { chapter: ChapterId; marked: RoleCandidate[] } | null = null;
    for (const { chapter, slide } of order) {
      const list = bySlide.get(slide) ?? [];
      if (prev && prev.chapter === chapter && prev.marked.length)
        for (const k of list) {
          if (roleOf.has(k) || existing(k) || !k.text.trim()) continue;
          const src = prev.marked.find(
            (p) =>
              p.text.trim() === k.text.trim() &&
              near(p.x, k.x, SIMILAR_TOLERANCE_PT) &&
              near(p.y, k.y, SIMILAR_TOLERANCE_PT),
          );
          const role = src && roleOf.get(src);
          if (!role || (role === 'speaker' && !nameLike(k))) continue;
          mark(k, role, 'carried');
        }
      prev = { chapter, marked: list.filter((k) => roleOf.has(k) && k.text.trim()) };
    }
  }
  return { roleOf, fresh, order };
}

/**
 * Marca os papéis de fala no rascunho (idempotente: quem já tem papel não muda). Devolve as contagens;
 * os conflitos viram aviso `ROLE_AMBIGUOUS_CODE` e as regras malformadas, `action.badParameter`.
 *
 * Ordem: (0) quem JÁ tem `dialogue`/`speaker` vale como marcado (ponto de partida das reservas);
 * (1) regras `dialogue`; (2) regras `speaker` (com o `near` sobre as caixas de (0)+(1)); (3) "semelhante"
 * às marcadas, no mesmo capítulo; (4) "continuação": o MESMO texto no MESMO lugar (x, y — a largura pode
 * mudar) que uma peça marcada do slide ANTERIOR do capítulo (narração que acumula frases, como a do Salve);
 * (5) grava — menos os objetos de `opts.exclude` (desmarcados no editor), que ficam sem papel.
 */
export function markTextRoles(
  draft: ProjectDraft,
  ctx: Pick<ImportContext, 'warnings' | 'options'>,
  opts: MarkTextRolesOptions = {},
): TextRoleStats {
  const { params, compiled, issues } = textRoleParams(ctx.options.profile);
  const stats = emptyStats(issues);
  for (const msg of issues) ctx.warnings.add('action.badParameter', `Perfil, papéis de fala: ${msg}`);
  if (!compiled.length) return stats;
  const { roleOf, fresh, order } = computeRoles(draft, compiled, params, ctx.options.projectId, stats, (c, m, w) =>
    ctx.warnings.add(c, m, w),
  );
  const exclude = opts.exclude ?? new Set<ObjectId>();

  // 5. grava (só os novos; o desmarcado no editor fica sem papel) e conta
  const chapterStats = (ch: ChapterId): { dialogue: number; speaker: number; slides: number } =>
    (stats.byChapter[ch] ??= { dialogue: 0, speaker: 0, slides: 0 });
  const slidesWithDialogue = new Set<SlideId>();
  for (const [k, role] of roleOf) {
    const by = fresh.get(k);
    if (by && k.object.text && k.object.text.role === undefined) {
      if (exclude.has(k.object.id)) {
        stats.unmarked++;
        continue;
      }
      k.object.text.role = role;
      stats[role]++;
      chapterStats(k.chapter)[role]++;
      if (by === 'similar') stats.similar[role]++;
      else if (by === 'carried') stats.carried[role]++;
      else stats.byRule[by.rule] = (stats.byRule[by.rule] ?? 0) + 1;
    }
    if (role === 'dialogue') slidesWithDialogue.add(k.slide.id);
  }
  for (const { chapter, slide } of order) if (slidesWithDialogue.has(slide)) chapterStats(chapter).slides++;
  return stats;
}

/**
 * O que o passo DARIA (papel de cada objeto que ele marcaria agora), sem gravar nada e sem avisos — a
 * mesma conta do `markTextRoles` (sem `exclude`). Usado antes dos patches para reconhecer o hash "com
 * papel" que o editor grava (`role-patches.ts`).
 */
export function planTextRoles(draft: ProjectDraft, ctx: Pick<ImportContext, 'options'>): Map<ObjectId, SpeechRole> {
  const { params, compiled, issues } = textRoleParams(ctx.options.profile);
  const out = new Map<ObjectId, SpeechRole>();
  if (!compiled.length) return out;
  const { roleOf, fresh } = computeRoles(draft, compiled, params, ctx.options.projectId, emptyStats(issues), () => {});
  for (const k of fresh.keys()) {
    const role = roleOf.get(k);
    if (role && k.object.text && k.object.text.role === undefined) out.set(k.object.id, role);
  }
  return out;
}
