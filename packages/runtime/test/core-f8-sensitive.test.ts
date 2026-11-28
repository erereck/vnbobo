/**
 * F8.15 — `core/sensitive.ts` (F8_DESENHO §5.6): a troca PURA do conteúdo sensível no slide resolvido. Dados
 * SINTÉTICOS (imagens com IDs inventados, opção `opcao_suave`).
 */
import {
  emptyPlayerProfile,
  type ImageObject,
  type PlayerProfile,
  type ResolvedSlide,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  describeSensitiveSwap,
  sensitiveContextOf,
  sensitiveReduced,
  sensitiveSlide,
  type SensitiveSwap,
} from '../src/core/sensitive.ts';

const OPTION = {
  id: 'opcao_suave',
  label: 'Reduzir conteúdo sensível',
  default: false,
  role: 'sensitive' as const,
};
const asset = (n: number): string => n.toString(16).padStart(16, 'a');

function img(
  id: string,
  n: number,
  sensitive?: ImageObject['sensitive'],
  extra: Partial<ImageObject> = {},
): ImageObject {
  return {
    id,
    name: `Figura ${id}`,
    kind: 'image',
    x: 10 * n,
    y: 20,
    w: 100 + n,
    h: 80,
    rot: 5,
    image: { asset: asset(n), crop: { l: 0.1, t: 0, r: 0, b: 0 }, alpha: 0.9, colorOps: [{ op: 'grayscale' }] },
    ...(sensitive ? { sensitive } : {}),
    ...extra,
  } as ImageObject;
}

function resolved(objects: SceneObject[]): ResolvedSlide {
  const slide: Slide = {
    id: 'cap1.s1',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects,
  } as Slide;
  return {
    slide,
    chain: [slide.id],
    layout: null,
    behavior: null,
    line: null,
    lines: [],
    inherited: new Map(),
    layoutObjects: new Set(),
    issues: [],
  };
}

function profileWith(flags: PlayerProfile['flags'] = {}): PlayerProfile {
  return { ...emptyPlayerProfile('sintetico'), flags };
}

/** 5 sensíveis (3 com `alt`, 2 sem — uma dentro de grupo) + 1 imagem comum + 1 texto. */
function chapterSlide(): ResolvedSlide {
  const text = {
    id: 'cap1.s1/t',
    name: 'Fala',
    kind: 'shape',
    x: 0,
    y: 300,
    w: 960,
    h: 100,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
  } as SceneObject;
  return resolved([
    img('cap1.s1/1', 1, { alt: asset(101) }),
    img('cap1.s1/2', 2, { alt: asset(102) }, { imageExpr: '"' + asset(2) + '"' }),
    img('cap1.s1/3', 3, {}),
    img('cap1.s1/4', 4),
    {
      id: 'cap1.s1/g',
      name: 'Grupo',
      kind: 'group',
      x: 0,
      y: 0,
      w: 500,
      h: 300,
      children: [img('cap1.s1/g1', 5, { alt: asset(105) }), img('cap1.s1/g2', 6, {})],
    } as SceneObject,
    text,
  ]);
}

describe('sensitiveReduced — a opção é FLAG de perfil', () => {
  it('sem opção no projeto = desligada; flag ausente = o padrão da opção; a flag vale quando existe', () => {
    expect(sensitiveReduced(undefined, profileWith({ opcao_suave: true }))).toBe(false);
    expect(sensitiveReduced(OPTION, profileWith())).toBe(false);
    expect(sensitiveReduced({ ...OPTION, default: true }, profileWith())).toBe(true);
    expect(sensitiveReduced(OPTION, profileWith({ opcao_suave: true }))).toBe(true);
    expect(sensitiveReduced({ ...OPTION, default: true }, profileWith({ opcao_suave: false }))).toBe(false);
    expect(sensitiveReduced(OPTION, profileWith({ opcao_suave: 1 }))).toBe(true);
    expect(sensitiveReduced(OPTION, profileWith({ opcao_suave: 0 }))).toBe(false);
    expect(sensitiveReduced(OPTION, profileWith({ opcao_suave: null }))).toBe(false);
  });

  it('sensitiveContextOf acha a opção de role "sensitive" entre as do projeto', () => {
    expect(sensitiveContextOf({}).option).toBeUndefined();
    const other = { id: 'menos_tremor', label: 'Menos tremor', default: false };
    expect(sensitiveContextOf({ options: [other, OPTION] }).option?.id).toBe('opcao_suave');
  });
});

describe('sensitiveSlide', () => {
  it('desligada, sem contexto ou sem a opção: o MESMO objeto (nada muda, nada registrado)', () => {
    const r = chapterSlide();
    const prof = profileWith({ opcao_suave: true });
    const swaps: SensitiveSwap[] = [];
    expect(sensitiveSlide(r, prof.prefs, prof)).toBe(r);
    expect(
      sensitiveSlide(
        r,
        prof.prefs,
        prof,
        sensitiveContextOf({}, (s) => swaps.push(s)),
      ),
    ).toBe(r);
    const off = profileWith();
    expect(
      sensitiveSlide(
        r,
        off.prefs,
        off,
        sensitiveContextOf({ options: [OPTION] }, (s) => swaps.push(s)),
      ),
    ).toBe(r);
    expect(swaps).toHaveLength(0);
  });

  it('ligada: as 5 sensíveis trocam (alt na MESMA caixa) ou somem; o resto fica; nada é mutado; 5 registros', () => {
    const r = chapterSlide();
    const before = JSON.stringify(r.slide);
    const prof = profileWith({ opcao_suave: true });
    const swaps: SensitiveSwap[] = [];
    const out = sensitiveSlide(
      r,
      prof.prefs,
      prof,
      sensitiveContextOf({ options: [OPTION] }, (s) => swaps.push(s)),
    );
    expect(out).not.toBe(r);
    expect(JSON.stringify(r.slide)).toBe(before); // o recebido (cache da fonte) não mudou
    expect(swaps.map((s) => s.object).sort()).toEqual(
      ['cap1.s1/1', 'cap1.s1/2', 'cap1.s1/3', 'cap1.s1/g1', 'cap1.s1/g2'].sort(),
    );
    expect(swaps.filter((s) => s.alt === undefined)).toHaveLength(2);

    const flat = new Map<string, SceneObject>();
    const walk = (os: readonly SceneObject[]): void => {
      for (const o of os) {
        flat.set(o.id, o);
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(out.slide.objects);
    const orig = new Map<string, SceneObject>();
    const walk0 = (os: readonly SceneObject[]): void => {
      for (const o of os) {
        orig.set(o.id, o);
        if (o.kind === 'group') walk0(o.children);
      }
    };
    walk0(r.slide.objects);
    // nenhuma imagem sensível visível com o asset sensível
    for (const id of ['cap1.s1/1', 'cap1.s1/2', 'cap1.s1/g1']) {
      const o = flat.get(id) as ImageObject;
      const o0 = orig.get(id) as ImageObject;
      expect(o.image.asset).toBe(o0.sensitive!.alt);
      expect([o.x, o.y, o.w, o.h, o.rot]).toEqual([o0.x, o0.y, o0.w, o0.h, o0.rot]);
      expect(o.image.alpha).toBe(o0.image.alpha);
      expect(o.image.crop).toBeUndefined();
      expect(o.image.colorOps).toBeUndefined();
      expect(o.imageExpr).toBeUndefined();
      expect(o.visibleWhen).toBeUndefined();
    }
    for (const id of ['cap1.s1/3', 'cap1.s1/g2']) {
      const o = flat.get(id) as ImageObject;
      expect(o.visibleWhen).toBe('false');
      expect(o.imageExpr).toBeUndefined();
    }
    // a imagem comum e o texto: os MESMOS objetos
    expect(flat.get('cap1.s1/4')).toBe(orig.get('cap1.s1/4'));
    expect(flat.get('cap1.s1/t')).toBe(orig.get('cap1.s1/t'));
    // o resto do resolvido (fala, cadeia, herdados) é o mesmo
    expect(out.line).toBe(r.line);
    expect(out.chain).toBe(r.chain);
    expect(out.inherited).toBe(r.inherited);
  });

  it('mesma entrada = mesma saída (identidade estável) e o registro a cada chamada', () => {
    const r = chapterSlide();
    const prof = profileWith({ opcao_suave: true });
    let n = 0;
    const ctx = sensitiveContextOf({ options: [OPTION] }, () => n++);
    const a = sensitiveSlide(r, prof.prefs, prof, ctx);
    const b = sensitiveSlide(r, prof.prefs, prof, ctx);
    expect(a).toBe(b);
    expect(n).toBe(10);
  });

  it('slide sem imagem marcada: o MESMO objeto mesmo ligada', () => {
    const r = resolved([img('cap1.s2/1', 1)]);
    const prof = profileWith({ opcao_suave: true });
    expect(sensitiveSlide(r, prof.prefs, prof, sensitiveContextOf({ options: [OPTION] }))).toBe(r);
  });

  it('mensagem do registro em pt-BR', () => {
    expect(describeSensitiveSwap({ slide: 'cap1.s1', object: 'cap1.s1/1', alt: asset(9) })).toContain('alternativa');
    expect(describeSensitiveSwap({ slide: 'cap1.s1', object: 'cap1.s1/3' })).toContain('oculto');
  });
});
