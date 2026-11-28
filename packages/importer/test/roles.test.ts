/**
 * I01 (F5) — papéis de fala (`text.role` `dialogue`/`speaker`) pelas regras do perfil (`params.textRoles`)
 * e pelas reservas do "semelhante" e da "continuação" (`src/roles/roles.ts`). Projetos e pacotes
 * SINTÉTICOS (nomes, textos e posições inventados — nada dos jogos); os dados reais ficam em
 * `roles-real.test.ts` (`skipIf`).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  emptyProject,
  forEachObject,
  stableHash,
  validateSectionFile,
  type Effect,
  type ImportWarning,
  type JsonObject,
  type JsonValue,
  type MacroRuleProfile,
  type Patch,
  type PatchFile,
  type PatchOp,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type TextBody,
  type Timeline,
} from '@vnbobo/format';
import { strToU8, zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import type { ImportContext, ProjectDraft } from '../src/context.ts';
import { importProject } from '../src/import.ts';
import { applyPatches } from '../src/patches.ts';
import { NS } from '../src/pkg/xml.ts';
import { loadBuiltinProfile } from '../src/profiles/index.ts';
import { hasProfile, loadProfile } from './fixtures/profiles/index.ts';
import { guardRolePatches } from '../src/roles/role-patches.ts';
import {
  ROLE_AMBIGUOUS_CODE,
  SIMILAR_TOLERANCE_PT,
  boxGap,
  markTextRoles,
  parseSlideRanges,
  planTextRoles,
  slideCandidates,
  textRoleParams,
  type TextRoleRule,
} from '../src/roles/roles.ts';
import { XMLNS } from './support/context.ts';

// ---------------------------------------------------------------------------
// Mundo sintético
// ---------------------------------------------------------------------------

function body(
  text: string,
  o: { font?: string; size?: number; bold?: boolean; role?: TextBody['role'] } = {},
): TextBody {
  return {
    insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    paragraphs: text.split('\n').map((t) => ({
      runs: t
        ? [
            {
              text: t,
              font: o.font ?? 'Fonte Teste',
              size: o.size ?? 20,
              color: '#FFFFFF',
              ...(o.bold ? { bold: true } : {}),
            },
          ]
        : [],
    })),
    ...(o.role ? { role: o.role } : {}),
  };
}

interface ShapeSpec {
  id: string;
  name?: string;
  x: number;
  y: number;
  w: number;
  h?: number;
  rot?: number;
  preset?: string;
  text?: string;
  font?: string;
  size?: number;
  bold?: boolean;
  role?: TextBody['role'];
  fill?: string;
}

function shape(slide: string, s: ShapeSpec): ShapeObject {
  return {
    id: `${slide}/${s.id}`,
    name: s.name ?? `Forma ${s.id}`,
    kind: 'shape',
    x: s.x,
    y: s.y,
    w: s.w,
    h: s.h ?? 40,
    ...(s.rot ? { rot: s.rot } : {}),
    geometry: { preset: s.preset ?? 'rect' },
    fill: s.fill ? { type: 'solid', color: s.fill } : { type: 'none' },
    ...(s.text !== undefined
      ? {
          text: body(s.text, {
            ...(s.font ? { font: s.font } : {}),
            ...(s.size ? { size: s.size } : {}),
            ...(s.bold ? { bold: true } : {}),
            ...(s.role ? { role: s.role } : {}),
          }),
        }
      : {}),
  };
}

function slide(id: string, index: number, objects: SceneObject[], extra: Partial<Slide> = {}): Slide {
  return {
    id,
    origin: { file: 'teste.pptx', index, sldId: 255 + index },
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects,
    advance: { onClick: false, tapAnywhere: true },
    ...extra,
  };
}

function typewriter(target: string): Timeline {
  const e: Effect = {
    target: { object: target },
    class: 'entr',
    start: 'with',
    delay: 0,
    iterate: { type: 'letter', interval: { fraction: 0.1 } },
    behaviors: [{ type: 'set', dur: 1, attr: 'style.visibility', to: 'visible' } as never],
  };
  return { main: [{ trigger: 'auto', effects: [e] }] };
}

function draftOf(chapters: Record<string, Slide[]>): ProjectDraft {
  const first = Object.keys(chapters)[0] as string;
  const project = emptyProject('teste', 'Teste', first, chapters[first]?.[0]?.id ?? `${first}.s1`);
  project.chapters = Object.entries(chapters).map(([c, slides]) => ({
    id: c,
    title: c,
    start: slides[0]?.id ?? '',
    sections: [{ id: 'sec', title: 'Seção', file: `chapters/${c}/sec.json`, slides: slides.map((s) => s.id) }],
  })) as never;
  const sections: SectionFile[] = Object.entries(chapters).map(([c, slides]) => ({
    format: 'novelo/1',
    chapter: c,
    section: 'sec',
    slides,
  }));
  return { project, sections };
}

function ctxWith(
  textRoles: JsonObject | undefined,
  projectId = 'teste',
): {
  ctx: Pick<ImportContext, 'warnings' | 'options'>;
  warnings: ImportWarning[];
} {
  const warnings: ImportWarning[] = [];
  const profile: MacroRuleProfile = {
    format: 'novelo-profile/1',
    id: 'teste',
    title: 'Teste',
    macros: [],
    shapes: [],
    params: textRoles === undefined ? {} : { textRoles },
  };
  return {
    warnings,
    ctx: {
      options: { projectId, profile } as unknown as ImportContext['options'],
      warnings: {
        add: (code, message, where = {}) => warnings.push({ code, severity: 'info', message, ...where }),
        list: warnings,
      },
    },
  };
}

const rolesOf = (d: ProjectDraft): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const sec of d.sections)
    for (const s of sec.slides)
      for (const k of slideCandidates(sec.chapter, s)) if (k.object.text?.role) out[k.object.id] = k.object.text.role;
  return out;
};

const rules = (...r: TextRoleRule[]): JsonObject => ({ rules: r as unknown as JsonObject[] }) as JsonObject;

/** Um kit de fala inventado: caixa de texto embaixo + etiqueta do nome encostada em cima. */
function kitSlide(id: string, index: number, line: string, who: string, extra: SceneObject[] = []): Slide {
  return slide(id, index, [
    shape(id, { id: '2', name: 'Fundo', x: 0, y: 0, w: 960, h: 540, fill: '#223344' }),
    shape(id, { id: '3', name: 'Caixa', x: 100, y: 400, w: 760, h: 110, text: line }),
    shape(id, { id: '4', name: 'Rótulo', x: 110, y: 366, w: 180, h: 32, text: who, bold: true }),
    ...extra,
  ]);
}

const KIT = rules(
  { id: 'fala', role: 'dialogue', name: '^Caixa$' },
  { id: 'nome', role: 'speaker', name: '^Rótulo$', near: 12 },
);

// ---------------------------------------------------------------------------
// Parâmetros
// ---------------------------------------------------------------------------

describe('params.textRoles: leitura das regras', () => {
  it('faixas de slides e regras válidas; regra malformada é ignorada com o motivo', () => {
    expect(parseSlideRanges('9-766,771-794, 958')).toEqual([
      [9, 766],
      [771, 794],
      [958, 958],
    ]);
    for (const bad of ['', '5-3', 'a-b', '1,,2', '3-']) expect(parseSlideRanges(bad)).toBeNull();
    const r = textRoleParams({
      params: {
        textRoles: {
          similar: false,
          rules: [
            { id: 'ok', role: 'dialogue', name: '^Caixa$', box: { x: 10, w: 20 }, size: [18, 24] },
            { id: 'ok', role: 'speaker' },
            { id: 'papel', role: 'narrador' },
            { id: 'regex', role: 'dialogue', name: '([' },
            { id: 'chave', role: 'dialogue', nome: 'x' },
            { id: 'perto', role: 'dialogue', near: 10 },
            { id: 'faixa', role: 'dialogue', slides: '7-2' },
            { id: 'caixa', role: 'dialogue', box: { x: 'dez' } },
            'texto',
          ],
        },
      } as never,
    });
    expect(r.params.similar).toBe(false);
    expect(r.params.carry).toBe(true);
    expect(r.params.rules.map((x) => x.id)).toEqual(['ok']);
    expect(r.issues).toHaveLength(8);
    expect(r.issues.join('\n')).toMatch(
      /repetido[\s\S]*role[\s\S]*regex[\s\S]*desconhecida "nome"[\s\S]*near[\s\S]*slides[\s\S]*box[\s\S]*não é um objeto/,
    );
    expect(textRoleParams({ params: {} }).params.rules).toEqual([]);
    expect(textRoleParams({ params: { textRoles: { regras: [] } } as never }).issues).toEqual([
      'params.textRoles: chave desconhecida "regras"',
    ]);
  });

  it('os perfis dos 3 jogos têm as regras deles, sem nenhum problema (os de local/profiles, se presentes)', () => {
    // os perfis do SUB e do Salve moram em local/profiles (PLANO_F7 L1): sem local/, só o generic é conferido aqui;
    // os sintéticos têm o mesmo teste em test/fixtures/profiles/synthetic.test.ts
    const ids = { subteste: 12, salve: 6, generic: 2 } as const;
    for (const id of (Object.keys(ids) as (keyof typeof ids)[]).filter((p) => hasProfile(p))) {
      const r = textRoleParams(loadProfile(id));
      expect(r.issues, id).toEqual([]);
      expect(r.params.rules, id).toHaveLength(ids[id]);
      expect(r.params.similar && r.params.carry).toBe(true);
      // dados de PERFIL: nada de texto de jogo nas regras (só nomes de shape, formas, posições, fontes)
      for (const rule of r.params.rules) expect(/\p{L}{4,}/u.test(rule.text ?? ''), rule.id).toBe(false);
    }
  });

  it('`projects`: a regra vale só no projeto dado (regra de UM jogo num perfil compartilhado — o JANTAR no genérico)', () => {
    const run = (projects: unknown, projectId?: string): { roles: Record<string, string>; issues: number } => {
      const d = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Olá', 'Ana')] });
      const { ctx } = ctxWith(
        { rules: [{ id: 'fala', role: 'dialogue', name: '^Caixa$', projects }] } as never,
        projectId,
      );
      const stats = markTextRoles(d, ctx);
      return { roles: rolesOf(d), issues: stats.issues.length };
    };
    expect(run(['teste'])).toEqual({ roles: { 'cap1.s1/3': 'dialogue' }, issues: 0 });
    expect(run(['outro', 'teste'])).toEqual({ roles: { 'cap1.s1/3': 'dialogue' }, issues: 0 });
    expect(run(['teste'], 'outro')).toEqual({ roles: {}, issues: 0 });
    for (const bad of [[], 'teste', [''], [3]]) expect(run(bad)).toEqual({ roles: {}, issues: 1 });
    // chamador sem projeto: a regra com filtro não vale
    const d = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Olá', 'Ana')] });
    const c = ctxWith({ rules: [{ id: 'fala', role: 'dialogue', name: '^Caixa$', projects: ['teste'] }] } as never);
    delete (c.ctx.options as { projectId?: string }).projectId;
    markTextRoles(d, c.ctx);
    expect(rolesOf(d)).toEqual({});
    // o perfil genérico é de qualquer jogo: as regras do JANTAR só valem no projeto dele
    for (const r of textRoleParams(loadBuiltinProfile('generic')).params.rules)
      expect(r.projects, r.id).toEqual(['jantar']);
  });

  it('regra malformada no perfil vira aviso action.badParameter (nada some em silêncio) e não marca nada', () => {
    const d = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Olá', 'Ana')] });
    const { ctx, warnings } = ctxWith({ rules: [{ id: 'x', role: 'dialogue', name: '(' }] });
    const stats = markTextRoles(d, ctx);
    expect(stats.issues).toHaveLength(1);
    expect(warnings.map((w) => w.code)).toEqual(['action.badParameter']);
    expect(rolesOf(d)).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Regras
// ---------------------------------------------------------------------------

describe('markTextRoles: regras do perfil', () => {
  it('caixa de fala e nome encostado nela; sem a regra nada muda (e sem aviso)', () => {
    const make = (): ProjectDraft => draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Olá, tudo bem?', 'Ana')] });
    const none = make();
    const before = structuredClone(none);
    const c0 = ctxWith(undefined);
    expect(markTextRoles(none, c0.ctx).dialogue).toBe(0);
    expect(none).toEqual(before);
    expect(c0.warnings).toEqual([]);

    const d = make();
    const { ctx, warnings } = ctxWith(KIT);
    const stats = markTextRoles(d, ctx);
    expect(rolesOf(d)).toEqual({ 'cap1.s1/3': 'dialogue', 'cap1.s1/4': 'speaker' });
    expect(stats).toMatchObject({
      dialogue: 1,
      speaker: 1,
      byRule: { fala: 1, nome: 1 },
      byChapter: { cap1: { dialogue: 1, speaker: 1, slides: 1 } },
      ambiguous: 0,
    });
    expect(warnings).toEqual([]);
    for (const f of d.sections) expect(validateSectionFile(f)).toMatchObject({ ok: true });
  });

  it('`near`: o nome só vale com a caixa de fala no MESMO slide a ≤ near pt; vazio, número e nome longo nunca', () => {
    const far = slide('cap1.s1', 1, [
      shape('cap1.s1', { id: '3', name: 'Caixa', x: 100, y: 400, w: 760, h: 110, text: 'Fala' }),
      shape('cap1.s1', { id: '4', name: 'Rótulo', x: 110, y: 300, w: 180, h: 32, text: 'Ana' }), // 68 pt acima
    ]);
    const empty = kitSlide('cap1.s2', 2, 'Fala', '');
    const number = kitSlide('cap1.s3', 3, 'Fala', '12');
    const long = kitSlide('cap1.s4', 4, 'Fala', 'Um nome comprido demais para ser uma etiqueta');
    const alone = slide('cap1.s5', 5, [
      shape('cap1.s5', { id: '4', name: 'Rótulo', x: 110, y: 366, w: 180, text: 'Ana' }),
    ]);
    const d = draftOf({ cap1: [far, empty, number, long, alone] });
    const { ctx } = ctxWith(
      rules(
        { id: 'fala', role: 'dialogue', name: '^Caixa$' },
        { id: 'nome', role: 'speaker', name: '^Rótulo$', near: 12, text: '\\p{L}', maxChars: 24 },
      ),
    );
    markTextRoles(d, ctx);
    expect(Object.entries(rolesOf(d)).filter(([, r]) => r === 'speaker')).toEqual([]);
    expect(boxGap({ x: 0, y: 0, w: 10, h: 10 }, { x: 15, y: 2, w: 5, h: 5 })).toBe(5);
    expect(boxGap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(0);
  });

  it('cada filtro da regra (forma, caixa ± folga, fonte, tamanho, negrito, preenchimento, texto, máquina de escrever, tipo e faixa de slide, capítulo, grupo pai)', () => {
    const base: ShapeSpec = {
      id: '3',
      name: 'Qualquer',
      x: 100,
      y: 400,
      w: 760,
      text: 'Fala',
      font: 'Fonte A',
      size: 20,
    };
    const s = (n: number, spec: Partial<ShapeSpec>, extra: Partial<Slide> = {}): Slide =>
      slide(`cap1.s${n}`, n, [shape(`cap1.s${n}`, { ...base, ...spec })], extra);
    const slides = [
      s(1, {}, { kind: 'dialogue', timeline: typewriter('cap1.s1/3') }), // casa com tudo
      s(2, { preset: 'roundRect' }, { kind: 'dialogue', timeline: typewriter('cap1.s2/3') }),
      s(3, { x: 100 + SIMILAR_TOLERANCE_PT + 0.5 }, { kind: 'dialogue', timeline: typewriter('cap1.s3/3') }),
      s(4, { font: 'Fonte B' }, { kind: 'dialogue', timeline: typewriter('cap1.s4/3') }),
      s(5, { size: 30 }, { kind: 'dialogue', timeline: typewriter('cap1.s5/3') }),
      s(6, { fill: '#FF0000' }, { kind: 'dialogue', timeline: typewriter('cap1.s6/3') }),
      s(7, { text: 'Título' }, { kind: 'dialogue', timeline: typewriter('cap1.s7/3') }),
      s(8, {}, { kind: 'dialogue' }), // sem máquina de escrever
      s(9, {}, { timeline: typewriter('cap1.s9/3') }), // slide sem kind dialogue
      s(40, {}, { kind: 'dialogue', timeline: typewriter('cap1.s40/3') }), // fora da faixa
    ];
    const d = draftOf({ cap1: slides, cap2: [s(1, {}, { kind: 'dialogue', timeline: typewriter('cap1.s1/3') })] });
    // o slide do cap2 tem o MESMO id sintético do cap1? não: renomeia
    d.sections[1]!.slides[0]!.id = 'cap2.s1';
    const o = d.sections[1]!.slides[0]!.objects[0]!;
    o.id = 'cap2.s1/3';
    d.sections[1]!.slides[0]!.timeline = typewriter('cap2.s1/3');
    const { ctx } = ctxWith({
      similar: false,
      carry: false,
      rules: [
        {
          id: 'tudo',
          role: 'dialogue',
          chapters: ['cap1'],
          slides: '1-30',
          parent: '^$',
          geometry: 'rect',
          box: { x: 100, y: 400, w: 760 },
          font: '^Fonte A$',
          size: [18, 24],
          fill: '^none$',
          text: '^Fala$',
          typewriter: true,
          slideKind: 'dialogue',
        },
      ],
    });
    markTextRoles(d, ctx);
    expect(Object.keys(rolesOf(d))).toEqual(['cap1.s1/3']);
  });

  it('a caixa no referencial do SLIDE: filho de grupo deslocado e girado', () => {
    const child = shape('cap1.s1', { id: '5', name: 'Caixa', x: 10, y: 20, w: 200, h: 50, text: 'Fala' });
    const group: SceneObject = {
      id: 'cap1.s1/4',
      name: 'Grupo',
      kind: 'group',
      x: 300,
      y: 100,
      w: 400,
      h: 200,
      children: [child],
    };
    const d = draftOf({ cap1: [slide('cap1.s1', 1, [group])] });
    const [k] = slideCandidates('cap1', d.sections[0]!.slides[0]!);
    expect(k).toMatchObject({ x: 310, y: 120, w: 200, parent: 'Grupo', rot: 0 });
    const { ctx } = ctxWith(rules({ id: 'f', role: 'dialogue', parent: '^Grupo$', box: { x: 310, y: 120 } }));
    markTextRoles(d, ctx);
    expect(rolesOf(d)).toEqual({ 'cap1.s1/5': 'dialogue' });
    // girado 90° em torno do centro: o canto da caixa SEM giro vem da matriz do mundo
    (group as { rot?: number }).rot = 90;
    const [g] = slideCandidates('cap1', d.sections[0]!.slides[0]!);
    expect(g!.rot).toBeCloseTo(90);
    // centro do filho no grupo: (-90, -55) do centro do grupo (500, 200); girado 90° (horário) → (55, -90)
    expect(g!.x + g!.w / 2).toBeCloseTo(555);
    expect(g!.y + g!.h / 2).toBeCloseTo(110);
  });

  it('quem já tem papel não muda: `data` fica (e a regra que o aponta avisa); `dialogue` já marcado conta como mantido', () => {
    const s1 = slide('cap1.s1', 1, [
      shape('cap1.s1', { id: '3', name: 'Caixa', x: 100, y: 400, w: 760, text: 'x', role: 'data' }),
      shape('cap1.s1', { id: '5', name: 'Caixa', x: 100, y: 200, w: 760, text: 'Fala', role: 'dialogue' }),
    ]);
    const d = draftOf({ cap1: [s1] });
    const { ctx, warnings } = ctxWith(KIT);
    const stats = markTextRoles(d, ctx);
    expect(rolesOf(d)).toEqual({ 'cap1.s1/3': 'data', 'cap1.s1/5': 'dialogue' });
    expect(stats).toMatchObject({ dialogue: 0, kept: 1, ambiguous: 1 });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({
      code: ROLE_AMBIGUOUS_CODE,
      objectId: 'cap1.s1/3',
      slideId: 'cap1.s1',
      data: { role: 'ambiguous', rule: 'fala', existing: 'data' },
    });
    expect(warnings[0]!.message).toMatch(/^Papel de fala ambíguo/);
  });

  it('a mesma caixa nas regras dos DOIS papéis: fica caixa de fala, com aviso', () => {
    const d = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Fala', 'Ana')] });
    const { ctx, warnings } = ctxWith(
      rules(
        { id: 'fala', role: 'dialogue', name: '^(Caixa|Rótulo)$' },
        { id: 'nome', role: 'speaker', name: '^Rótulo$' },
      ),
    );
    markTextRoles(d, ctx);
    expect(rolesOf(d)).toEqual({ 'cap1.s1/3': 'dialogue', 'cap1.s1/4': 'dialogue' });
    expect(warnings.map((w) => [w.objectId, w.data?.['kept']])).toEqual([['cap1.s1/4', 'dialogue']]);
  });
});

// ---------------------------------------------------------------------------
// Reservas
// ---------------------------------------------------------------------------

describe('reserva do "semelhante" (regra 2 do E06) e da "continuação"', () => {
  it('mesma forma no mesmo lugar (±1 pt; a altura não conta) ganha o papel, só no MESMO capítulo; desligável', () => {
    const ref = kitSlide('cap1.s1', 1, 'Fala', 'Ana');
    // outros nomes (o PowerPoint renumera) mas a mesma forma no mesmo lugar
    const other = slide('cap1.s2', 2, [
      shape('cap1.s2', { id: '7', name: 'Retângulo 7', x: 100.6, y: 399.5, w: 760.4, h: 60, text: 'Outra fala' }),
      shape('cap1.s2', { id: '8', name: 'Retângulo 8', x: 110, y: 366, w: 180, h: 32, text: 'Bia' }),
      shape('cap1.s2', { id: '9', name: 'Retângulo 9', x: 103, y: 400, w: 760, text: 'longe 3 pt' }),
      shape('cap1.s2', {
        id: '10',
        name: 'Retângulo 10',
        x: 100,
        y: 400,
        w: 760,
        preset: 'roundRect',
        text: 'outra forma',
      }),
      shape('cap1.s2', { id: '11', name: 'Retângulo 11', x: 100, y: 400, w: 760, rot: 2, text: 'girada' }),
      shape('cap1.s2', {
        id: '12',
        name: 'Retângulo 12',
        x: 110,
        y: 366,
        w: 180,
        text: 'Nome comprido demais para uma etiqueta de verdade',
      }),
    ]);
    const cap2 = slide('cap2.s1', 1, [
      shape('cap2.s1', { id: '7', name: 'Retângulo 7', x: 100, y: 400, w: 760, text: 'Fala' }),
    ]);
    const otherCopy = structuredClone(other); // antes de marcar (a marcação grava nos objetos)
    const d = draftOf({ cap1: [ref, other], cap2: [cap2] });
    const { ctx } = ctxWith(KIT);
    const stats = markTextRoles(d, ctx);
    expect(rolesOf(d)).toEqual({
      'cap1.s1/3': 'dialogue',
      'cap1.s1/4': 'speaker',
      'cap1.s2/7': 'dialogue',
      'cap1.s2/8': 'speaker',
    });
    expect(stats.similar).toEqual({ dialogue: 1, speaker: 1 });

    const off = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Fala', 'Ana'), otherCopy] });
    markTextRoles(off, ctxWith({ ...KIT, similar: false }).ctx);
    expect(Object.keys(rolesOf(off))).toEqual(['cap1.s1/3', 'cap1.s1/4']);
  });

  it('semelhante a uma caixa de fala E a um nome no mesmo lugar: fica sem papel, com aviso', () => {
    const a = slide('cap1.s1', 1, [shape('cap1.s1', { id: '3', name: 'Caixa', x: 100, y: 400, w: 200, text: 'Fala' })]);
    const b = slide('cap1.s2', 2, [
      shape('cap1.s2', { id: '3', name: 'Caixa', x: 300, y: 300, w: 200, text: 'Fala' }),
      shape('cap1.s2', { id: '4', name: 'Rótulo', x: 100, y: 400, w: 200, text: 'Ana' }), // no lugar da caixa do s1
    ]);
    const c = slide('cap1.s3', 3, [
      shape('cap1.s3', { id: '5', name: 'Texto 5', x: 100, y: 400, w: 200, text: 'Quem?' }),
    ]);
    const d = draftOf({ cap1: [a, b, c] });
    const { ctx, warnings } = ctxWith(
      rules({ id: 'fala', role: 'dialogue', name: '^Caixa$' }, { id: 'nome', role: 'speaker', name: '^Rótulo$' }),
    );
    const stats = markTextRoles(d, ctx);
    expect(rolesOf(d)['cap1.s3/5']).toBeUndefined();
    expect(stats.ambiguous).toBe(1);
    expect(warnings[0]).toMatchObject({
      code: ROLE_AMBIGUOUS_CODE,
      objectId: 'cap1.s3/5',
      data: { similar: ['dialogue', 'speaker'] },
    });
  });

  it('continuação: a narração que acumula frases (a nova pela máquina de escrever; as de cima passam adiante, mesmo redimensionadas)', () => {
    const line = (n: number, i: number, text: string, w = 600): ShapeObject =>
      shape(`cap1.s${n}`, { id: String(10 + i), name: `Texto ${10 + i}`, x: 80, y: 60 + 50 * i, w, text });
    const s1 = slide('cap1.s1', 1, [line(1, 0, 'Primeira frase.')], {
      kind: 'dialogue',
      timeline: typewriter('cap1.s1/10'),
    });
    const s2 = slide('cap1.s2', 2, [line(2, 0, 'Primeira frase.', 450), line(2, 1, 'Segunda frase.')], {
      kind: 'dialogue',
      timeline: typewriter('cap1.s2/11'),
    });
    const s3 = slide(
      'cap1.s3',
      3,
      [line(3, 0, 'Primeira frase.', 450), line(3, 1, 'Segunda frase.', 300), line(3, 2, 'Terceira.')],
      {
        kind: 'dialogue',
        timeline: typewriter('cap1.s3/12'),
      },
    );
    // texto diferente no mesmo lugar NÃO passa adiante (e um slide de fora do capítulo também não)
    const s4 = slide('cap1.s4', 4, [line(4, 0, 'Outra coisa.', 450)]);
    const copies = [structuredClone(s1), structuredClone(s2)]; // antes de marcar
    const d = draftOf({ cap1: [s1, s2, s3, s4] });
    const tr = rules({ id: 'narr', role: 'dialogue', slideKind: 'dialogue', name: '^Texto \\d+$', typewriter: true });
    const stats = markTextRoles(d, ctxWith({ ...tr, similar: false }).ctx);
    expect(rolesOf(d)).toEqual({
      'cap1.s1/10': 'dialogue',
      'cap1.s2/10': 'dialogue',
      'cap1.s2/11': 'dialogue',
      'cap1.s3/10': 'dialogue',
      'cap1.s3/11': 'dialogue',
      'cap1.s3/12': 'dialogue',
    });
    expect(stats.carried).toEqual({ dialogue: 3, speaker: 0 });
    expect(stats.byRule).toEqual({ narr: 3 });

    const off = draftOf({ cap1: copies });
    markTextRoles(off, ctxWith({ ...tr, similar: false, carry: false }).ctx);
    expect(Object.keys(rolesOf(off))).toEqual(['cap1.s1/10', 'cap1.s2/11']);
  });

  it('idempotente: a 2ª passada não muda nada (o que já tem papel é ponto de partida)', () => {
    const make = (): ProjectDraft =>
      draftOf({
        cap1: [
          kitSlide('cap1.s1', 1, 'Fala', 'Ana'),
          slide('cap1.s2', 2, [
            shape('cap1.s2', { id: '7', name: 'Retângulo 7', x: 100, y: 400, w: 760, text: 'Outra' }),
          ]),
        ],
      });
    const d = make();
    const first = markTextRoles(d, ctxWith(KIT).ctx);
    const once = structuredClone(d);
    const second = markTextRoles(d, ctxWith(KIT).ctx);
    expect(d).toEqual(once);
    expect(first.dialogue + first.speaker).toBe(3);
    expect(second).toMatchObject({ dialogue: 0, speaker: 0, kept: 2 });
    // o que mudou da 1ª passada foi SÓ `text.role`
    const plain = make();
    const strip = (x: ProjectDraft): ProjectDraft => {
      const c = structuredClone(x);
      for (const f of c.sections)
        for (const s of f.slides) for (const k of slideCandidates(f.chapter, s)) delete k.object.text!.role;
      return c;
    };
    expect(strip(d)).toEqual(plain);
  });
});

// ---------------------------------------------------------------------------
// Desmarcado no editor (exclude) e o plano
// ---------------------------------------------------------------------------

/** Kit no slide 1 (pelas regras) e as mesmas formas no slide 2 com outros nomes (pelo semelhante). */
const twoSlides = (): ProjectDraft =>
  draftOf({
    cap1: [
      kitSlide('cap1.s1', 1, 'Fala', 'Ana'),
      slide('cap1.s2', 2, [
        shape('cap1.s2', { id: '7', name: 'Retângulo 7', x: 100, y: 400, w: 760, h: 60, text: 'Outra fala' }),
        shape('cap1.s2', { id: '8', name: 'Retângulo 8', x: 110, y: 366, w: 180, h: 32, text: 'Bia' }),
      ]),
    ],
  });

describe('desmarcado no editor (exclude) e o plano (planTextRoles)', () => {
  it('exclude: só o objeto desmarcado fica sem papel; ele continua valendo como referência (nome encostado, semelhante), então nenhum outro muda', () => {
    const all = twoSlides();
    markTextRoles(all, ctxWith(KIT).ctx);
    expect(rolesOf(all)).toEqual({
      'cap1.s1/3': 'dialogue',
      'cap1.s1/4': 'speaker',
      'cap1.s2/7': 'dialogue',
      'cap1.s2/8': 'speaker',
    });
    const d = twoSlides();
    // a caixa da regra (referência do nome e do semelhante), o nome achado pelo semelhante e um ID que não existe
    const stats = markTextRoles(d, ctxWith(KIT).ctx, { exclude: new Set(['cap1.s1/3', 'cap1.s2/8', 'cap1.s9/1']) });
    expect(rolesOf(d)).toEqual({ 'cap1.s1/4': 'speaker', 'cap1.s2/7': 'dialogue' });
    expect(stats).toMatchObject({ dialogue: 1, speaker: 1, unmarked: 2, kept: 0, ambiguous: 0 });
    expect(stats.byRule).toEqual({ nome: 1 });
    expect(stats.similar).toEqual({ dialogue: 1, speaker: 0 });
    expect(stats.byChapter).toEqual({ cap1: { dialogue: 1, speaker: 1, slides: 1 } });
    // quem já tem papel não muda, desmarcado ou não (o editor pôs outro papel: fica)
    const withData = twoSlides();
    (withData.sections[0]!.slides[0]!.objects[1] as ShapeObject).text!.role = 'data';
    const s2 = markTextRoles(withData, ctxWith(KIT).ctx, { exclude: new Set(['cap1.s1/3']) });
    expect(rolesOf(withData)['cap1.s1/3']).toBe('data');
    expect(s2.unmarked).toBe(0);
  });

  it('planTextRoles: os papéis que o passo gravaria, sem mudar o rascunho e sem avisos', () => {
    const d = twoSlides();
    const before = structuredClone(d);
    const plan = planTextRoles(d, ctxWith(KIT).ctx);
    expect(d).toEqual(before);
    markTextRoles(d, ctxWith(KIT).ctx);
    expect(Object.fromEntries(plan)).toEqual(rolesOf(d));
    // o que já tem papel não entra (não muda); um conflito não avisa no plano (o passo de verdade avisa)
    expect(planTextRoles(d, ctxWith(KIT).ctx).size).toBe(0);
    const amb = draftOf({ cap1: [kitSlide('cap1.s1', 1, 'Fala', 'Ana')] });
    const quiet = ctxWith(
      rules(
        { id: 'fala', role: 'dialogue', name: '^(Caixa|Rótulo)$' },
        { id: 'nome', role: 'speaker', name: '^Rótulo$' },
      ),
    );
    expect(Object.fromEntries(planTextRoles(amb, quiet.ctx))).toEqual({
      'cap1.s1/3': 'dialogue',
      'cap1.s1/4': 'dialogue',
    });
    expect(quiet.warnings).toEqual([]);
    expect(planTextRoles(amb, ctxWith(undefined).ctx).size).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Patches do editor × papéis (role-patches.ts)
// ---------------------------------------------------------------------------

/** O projeto "no disco" (o que o editor carrega): o convertido + os papéis. */
const onDisk = (converted: ProjectDraft): ProjectDraft => {
  const d = structuredClone(converted);
  markTextRoles(d, ctxWith(KIT).ctx);
  return d;
};
const objectIn = (d: ProjectDraft, id: string): SceneObject => {
  let hit: SceneObject | undefined;
  for (const f of d.sections)
    for (const s of f.slides)
      forEachObject(s.objects, (o) => {
        if (o.id === id) hit ??= o;
      });
  if (!hit) throw new Error(`objeto ${id} não achado`);
  return hit;
};
const hashOf = (v: unknown): string => stableHash(v as JsonValue);
const json = (v: unknown): JsonValue => v as JsonValue;
/** Patch como o editor grava (`editor:object:<id>`, `hash` = o objeto CARREGADO, `set` de chave de topo). */
const editorPatch = (o: SceneObject, ops: PatchOp[]): Patch => ({
  id: `editor:object:${o.id}`,
  description: 'Edição feita no editor do VNbobo (reaplicada a cada reimportação).',
  target: { kind: 'object', id: o.id },
  hash: hashOf(o),
  ops,
});
const withoutRole = (o: SceneObject): TextBody => {
  const t = structuredClone((o as ShapeObject).text!);
  delete t.role;
  return t;
};
const patchFile = (...patches: Patch[]): PatchFile => ({ format: 'novelo-patches/1', patches });

describe('patches do editor × papéis (role-patches.ts)', () => {
  it('o hash do objeto carregado COM papel (caixa ou nome) é reconhecido e a cópia leva o hash do convertido; sem papel, outro hash e alvo inexistente ficam como estão; nada muda nos arquivos recebidos', () => {
    const conv = twoSlides();
    const disk = onDisk(conv);
    const box = objectIn(disk, 'cap1.s1/3');
    const name = objectIn(disk, 'cap1.s2/8');
    const files = [
      patchFile(
        editorPatch(box, [{ op: 'set', path: '/text', value: json((box as ShapeObject).text) }]),
        editorPatch(name, [{ op: 'set', path: '/name', value: 'Etiqueta' }]),
        // sem texto: o hash é o do convertido
        editorPatch(objectIn(disk, 'cap1.s1/2'), [{ op: 'set', path: '/name', value: 'Céu' }]),
        {
          ...editorPatch(box, [{ op: 'set', path: '/name', value: 'X' }]),
          id: 'outro-hash',
          hash: hashOf({ outra: 'conversão' }),
        },
        {
          ...editorPatch(box, [{ op: 'set', path: '/name', value: 'X' }]),
          id: 'sem-alvo',
          target: { kind: 'object', id: 'cap1.s9/1' },
        },
      ),
    ];
    const frozen = structuredClone(files);
    const g = guardRolePatches(conv, files, ctxWith(KIT).ctx);
    expect(files).toEqual(frozen);
    expect(g.recognized).toBe(2);
    const out = g.files[0]!.patches;
    expect(out[0]!.hash).toBe(hashOf(objectIn(conv, 'cap1.s1/3')));
    expect(out[1]!.hash).toBe(hashOf(objectIn(conv, 'cap1.s2/8')));
    expect(out[0]).toEqual({ ...files[0]!.patches[0], hash: out[0]!.hash });
    for (const i of [2, 3, 4]) expect(out[i]).toBe(files[0]!.patches[i]);
    // sem patch reconhecido, o MESMO arquivo
    const plain = [patchFile(files[0]!.patches[3]!)];
    expect(guardRolePatches(conv, plain, ctxWith(KIT).ctx).files[0]).toBe(plain[0]);
  });

  it('grupo e slide: o hash com os papéis que o passo daria aos objetos de dentro', () => {
    const kit = kitSlide('cap1.s1', 1, 'Fala', 'Ana');
    const group: SceneObject = {
      id: 'cap1.s1/9',
      name: 'Kit',
      kind: 'group',
      x: 0,
      y: 0,
      w: 960,
      h: 540,
      children: kit.objects,
    };
    const conv = draftOf({ cap1: [slide('cap1.s1', 1, [group])] });
    const disk = onDisk(conv);
    expect(rolesOf(disk)).toEqual({ 'cap1.s1/3': 'dialogue', 'cap1.s1/4': 'speaker' });
    const files = [
      patchFile(editorPatch(objectIn(disk, 'cap1.s1/9'), [{ op: 'set', path: '/x', value: 5 }]), {
        id: 'editor:slide:cap1.s1',
        description: 'slide',
        target: { kind: 'slide', id: 'cap1.s1' },
        hash: hashOf(disk.sections[0]!.slides[0]),
        ops: [{ op: 'set', path: '/hidden', value: false }],
      }),
    ];
    const g = guardRolePatches(conv, files, ctxWith(KIT).ctx);
    expect(g.recognized).toBe(2);
    expect(g.files[0]!.patches.map((p) => p.hash)).toEqual([
      hashOf(objectIn(conv, 'cap1.s1/9')),
      hashOf(conv.sections[0]!.slides[0]),
    ]);
    // sem regras no perfil não há papel a reconhecer
    expect(guardRolePatches(conv, files, ctxWith(undefined).ctx).recognized).toBe(0);
  });

  it('desmarcados = patch reconhecido "com papel", APLICADO, que escreve /text e deixa o objeto sem papel (só esse objeto)', () => {
    const conv = twoSlides();
    const disk = onDisk(conv);
    const box = objectIn(disk, 'cap1.s1/3');
    const name = objectIn(disk, 'cap1.s1/4');
    const box2 = objectIn(disk, 'cap1.s2/7');
    const old = objectIn(conv, 'cap1.s2/8');
    const files = [
      patchFile(
        // "Desmarcar fala"
        editorPatch(box, [{ op: 'set', path: '/text', value: json(withoutRole(box)) }]),
        // editar o nome (o papel vem junto no /text)
        editorPatch(name, [{ op: 'set', path: '/text', value: json((name as ShapeObject).text) }]),
        // não escreve o texto
        editorPatch(box2, [{ op: 'set', path: '/name', value: 'Caixa B' }]),
        // gravado ANTES dos papéis (hash sem papel): não diz que havia papel — limite conhecido, a regra marca
        editorPatch(old, [{ op: 'set', path: '/text', value: json(withoutRole(old)) }]),
      ),
    ];
    const { ctx, warnings } = ctxWith(KIT);
    const g = guardRolePatches(conv, files, ctx);
    expect(g.recognized).toBe(3);
    const results = applyPatches(conv, g.files, () => undefined, ctx as ImportContext);
    expect(results.map((r) => r.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
    expect(warnings.filter((w) => w.code === 'patch.convertedChanged')).toEqual([]);
    const unmarked = g.unmarked(conv, results);
    expect([...unmarked]).toEqual(['cap1.s1/3']);
    // não aplicado = não conta
    expect(g.unmarked(conv, [{ id: 'editor:object:cap1.s1/3', status: 'skipped' }]).size).toBe(0);
    const stats = markTextRoles(conv, ctx, { exclude: unmarked });
    expect(rolesOf(conv)).toEqual({ 'cap1.s1/4': 'speaker', 'cap1.s2/7': 'dialogue', 'cap1.s2/8': 'speaker' });
    expect(stats.unmarked).toBe(1);
    expect((objectIn(conv, 'cap1.s2/7') as ShapeObject).name).toBe('Caixa B');
  });
});

// ---------------------------------------------------------------------------
// Ponta a ponta: importProject com pacote sintético + patch
// ---------------------------------------------------------------------------

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relsXml = (items: [string, string, string][]): string =>
  `<Relationships xmlns="${NS.pkgRels}">${items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
const THEME = `<a:theme ${XMLNS} name="T"><a:themeElements><a:clrScheme name="S"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="F"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="M"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
const EMU = 12700;
const textSp = (id: number, name: string, x: number, y: number, w: number, h: number, text: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="2000"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;

function buildPptx(slides: string[]): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, s: string): void => {
    files[p] = strToU8(s);
  };
  put(
    '[Content_Types].xml',
    `<Types xmlns="${NS.contentTypes}"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>`,
  );
  put('_rels/.rels', relsXml([['rId1', 'officeDocument', 'ppt/presentation.xml']]));
  put(
    'ppt/presentation.xml',
    `<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_s, i) => `<p:sldId id="${256 + i}" r:id="rId${100 + i}"/>`).join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle></p:presentation>`,
  );
  put(
    'ppt/_rels/presentation.xml.rels',
    relsXml([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'presProps', 'presProps.xml'],
      ['rId3', 'theme', 'theme/theme1.xml'],
      ...slides.map((_s, i): [string, string, string] => [`rId${100 + i}`, 'slide', `slides/slide${i + 1}.xml`]),
    ]),
  );
  put(
    'ppt/presProps.xml',
    `<p:presentationPr ${XMLNS}><p:showPr loop="1"><p:kiosk/><p:sldAll/></p:showPr></p:presentationPr>`,
  );
  put(
    'ppt/slideMasters/slideMaster1.xml',
    `<p:sldMaster ${XMLNS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:otherStyle/></p:txStyles></p:sldMaster>`,
  );
  put(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    relsXml([
      ['rId1', 'theme', '../theme/theme1.xml'],
      ['rId2', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
    ]),
  );
  put('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${XMLNS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`);
  put(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    relsXml([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
  );
  put('ppt/theme/theme1.xml', THEME);
  slides.forEach((shapes, i) => {
    put(
      `ppt/slides/slide${i + 1}.xml`,
      `<p:sld ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld><p:transition advClick="0"/></p:sld>`,
    );
    put(
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      relsXml([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']]),
    );
  });
  return zipSync(files);
}

const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-i01-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('importProject: papéis de fala depois dos patches', () => {
  it('marca pelas regras do perfil; um patch que TESTA o texto convertido continua aplicando; projeto válido', async () => {
    const dir = join(tmp, 'src');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'teste.pptx');
    writeFileSync(
      file,
      buildPptx([
        textSp(2, 'Fala', 100, 400, 760, 100, 'Olá!') + textSp(3, 'Nome', 110, 360, 180, 32, 'Ana'),
        textSp(5, 'Caixa de Texto 5', 100, 400, 760, 60, 'Tudo bem?') +
          textSp(6, 'Caixa de Texto 6', 110, 360, 180, 32, 'Bia'),
      ]),
    );
    const profile = (textRoles?: JsonObject): MacroRuleProfile => ({
      ...loadBuiltinProfile('generic'),
      id: 'teste',
      macros: [],
      shapes: [],
      params: { onEnd: { '*': 'loop' }, ...(textRoles ? { textRoles } : {}) },
    });
    const base = {
      projectId: 'teste',
      title: 'Teste',
      sources: [{ chapter: 'cap1', file }],
      outDir: join(tmp, 'out'),
      write: false,
      now: () => new Date('2026-10-16T12:00:00.000Z'),
    };
    // o corpo de texto CONVERTIDO (sem regras de papel): é o que o patch abaixo testa por inteiro
    const plain = await importProject({ ...base, profile: profile() });
    const converted = (plain.sections[0]!.slides[0]!.objects.find((o) => o.id === 'cap1.s256/2') as ShapeObject).text;
    expect(converted?.role).toBeUndefined();
    const logs: string[] = [];
    const r = await importProject({
      ...base,
      profile: profile(
        rules(
          { id: 'fala', role: 'dialogue', name: '^Fala$' },
          { id: 'nome', role: 'speaker', name: '^Nome$', near: 12 },
        ),
      ),
      log: (m) => logs.push(m),
      patches: [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'troca-texto',
              description: 'testa o corpo convertido INTEIRO (sem papel) e troca o texto',
              target: { kind: 'object', id: 'cap1.s256/2' },
              ops: [
                { op: 'test', path: '/text', value: converted as unknown as JsonObject },
                { op: 'test', path: '/text/paragraphs/0/runs/0/text', value: 'Olá!' },
                { op: 'set', path: '/text/paragraphs/0/runs/0/text', value: 'Oi!' },
              ],
            },
          ],
        },
      ],
    });
    const objs = r.sections.flatMap((f) => f.slides).flatMap((s) => s.objects) as ShapeObject[];
    const role = (id: string): string | undefined => objs.find((o) => o.id === id)?.text?.role;
    expect(role('cap1.s256/2')).toBe('dialogue');
    expect(role('cap1.s256/3')).toBe('speaker');
    // semelhante: as caixas do 2º slide (outros nomes, mesmo lugar)
    expect(role('cap1.s257/5')).toBe('dialogue');
    expect(role('cap1.s257/6')).toBe('speaker');
    expect(r.report.patches).toEqual([expect.objectContaining({ id: 'troca-texto', status: 'applied' })]);
    expect((objs.find((o) => o.id === 'cap1.s256/2') as ShapeObject).text?.paragraphs[0]?.runs[0]?.text).toBe('Oi!');
    expect(
      logs.some((l) => /papéis de fala: 2 caixa\(s\) e 2 nome\(s\) \(2 pelo semelhante, 0 pela continuação\)/.test(l)),
    ).toBe(true);
    expect(r.report.warnings.filter((w) => w.code === ROLE_AMBIGUOUS_CODE)).toEqual([]);
  });

  it('patches do EDITOR (hash do objeto carregado, COM papel): corrigir a fala não avisa patch.convertedChanged; "Desmarcar fala" continua sem papel; conversão mudada de verdade ainda avisa', async () => {
    const dir = join(tmp, 'src-editor');
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'teste.pptx');
    writeFileSync(
      file,
      buildPptx([
        textSp(2, 'Fala', 100, 400, 760, 100, 'Olá!') + textSp(3, 'Nome', 110, 360, 180, 32, 'Ana'),
        textSp(5, 'Caixa de Texto 5', 100, 400, 760, 60, 'Tudo bem?') +
          textSp(6, 'Caixa de Texto 6', 110, 360, 180, 32, 'Bia'),
      ]),
    );
    const profile: MacroRuleProfile = {
      ...loadBuiltinProfile('generic'),
      id: 'teste',
      macros: [],
      shapes: [],
      params: {
        onEnd: { '*': 'loop' },
        textRoles: rules(
          { id: 'fala', role: 'dialogue', name: '^Fala$' },
          { id: 'nome', role: 'speaker', name: '^Nome$', near: 12 },
        ),
      },
    };
    const base = {
      projectId: 'teste',
      title: 'Teste',
      sources: [{ chapter: 'cap1', file }],
      outDir: join(tmp, 'out-editor'),
      write: false,
      profile,
      now: () => new Date('2026-10-16T12:00:00.000Z'),
    };
    const objects = (r: { sections: SectionFile[] }): Map<string, ShapeObject> =>
      new Map(r.sections.flatMap((f) => f.slides.flatMap((s) => s.objects)).map((o) => [o.id, o as ShapeObject]));
    // 1. o projeto "no disco" (o que o editor abre): convertido + papéis
    const disk = objects(await importProject(base));
    const fala = disk.get('cap1.s256/2')!;
    const nome = disk.get('cap1.s256/3')!;
    const fala2 = disk.get('cap1.s257/5')!; // pelo semelhante
    const nome2 = disk.get('cap1.s257/6')!; // pelo semelhante
    expect([fala, nome, fala2, nome2].map((o) => o.text?.role)).toEqual(['dialogue', 'speaker', 'dialogue', 'speaker']);
    // 2. o que o editor grava em patches/editor.json (hash = o objeto CARREGADO; /text inteiro)
    const p0 = fala.text!.paragraphs[0]!;
    const corrected: TextBody = {
      ...fala.text!,
      paragraphs: [{ ...p0, runs: [{ ...p0.runs[0]!, text: 'Oi, tudo?' }] }],
    };
    const patches = [
      patchFile(
        editorPatch(fala, [{ op: 'set', path: '/text', value: json(corrected) }]),
        editorPatch(fala2, [{ op: 'set', path: '/text', value: json(withoutRole(fala2)) }]),
        editorPatch(nome, [{ op: 'set', path: '/text', value: json(withoutRole(nome)) }]),
        {
          ...editorPatch(nome2, [{ op: 'set', path: '/name', value: 'Etiqueta' }]),
          hash: hashOf({ outra: 'conversão' }),
        },
      ),
    ];
    // 3. reimportar
    const logs: string[] = [];
    const r = await importProject({ ...base, patches, log: (m) => logs.push(m) });
    expect(r.report.patches?.map((p) => p.status)).toEqual(['applied', 'applied', 'applied', 'applied']);
    // só o patch cuja base mudou DE VERDADE avisa
    expect(r.report.warnings.filter((w) => w.code === 'patch.convertedChanged').map((w) => w.data?.['patch'])).toEqual([
      `editor:object:${nome2.id}`,
    ]);
    const after = objects(r);
    expect(after.get(fala.id)!.text).toEqual(corrected);
    expect(after.get(fala.id)!.text!.role).toBe('dialogue');
    expect(after.get(fala2.id)!.text!.role).toBeUndefined();
    expect(after.get(nome.id)!.text!.role).toBeUndefined();
    // o outro nome não muda (o desmarcado continua sendo a referência do semelhante)
    expect(after.get(nome2.id)!.text!.role).toBe('speaker');
    expect(after.get(nome2.id)!.name).toBe('Etiqueta');
    expect(logs.some((l) => /2 desmarcada\(s\) no editor \(ficam sem papel\)/.test(l))).toBe(true);
    // reimportar de novo com os mesmos patches dá o mesmo (o editor reabre o que deixou)
    const again = await importProject({ ...base, patches });
    expect(again.sections).toEqual(r.sections);
  });
});
