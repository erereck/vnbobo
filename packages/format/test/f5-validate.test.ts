/**
 * F5 — contrato dos campos novos (FORMATO §5.3): validador, integridade sobre o slide RESOLVIDO,
 * percursos (`forEachReference`/`remapIds`/`forEachAction`/`collectAssetIds`), serialização,
 * mundo e Morph pela identidade efetiva, migração (projetos atuais sem mudança) e saves.
 * Dados SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  collectAssetIds,
  collectLayoutAssetIds,
  answersToId,
  effectiveIdentity,
  effectiveOverride,
  effectiveOverrideOf,
  forEachAction,
  forEachLayoutReference,
  forEachReference,
  FORMAT_VERSION,
  INHERITANCE_MAX_DEPTH,
  OVERRIDABLE_KEYS,
  PROJECT_MIGRATIONS,
  remapIds,
  remapLayoutIds,
  resolveSlide,
  serializeDocument,
  unlinkSlide,
  validateProject,
  validateSave,
  validateSectionFile as validateSectionFileGuarded,
  validateSlide as validateSlideGuarded,
  type Issue,
  type IdReference,
  type LayoutDef,
  type ObjectOverride,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '../src/index.ts';
import { loadMinimal, loadVn } from './fixture.ts';

const errs = (r: { ok: boolean; errors?: Issue[] }): string => (r.errors ?? []).map((e) => e.message).join('\n');
// estes testes são do CONTRATO da F5: validam com `accept` (a guarda padrão tem o próprio teste)
const validateSlide = (json: unknown) => validateSlideGuarded(json, { f5: 'accept' });
const validateSectionFile = (json: unknown) => validateSectionFileGuarded(json, { f5: 'accept' });

const linked = (extra: Partial<Slide> = {}): Slide => ({
  id: 'cena.s20',
  hidden: false,
  inherits: { from: 'cena.s1' },
  background: { type: 'none' },
  objects: [],
  advance: { onClick: false },
  ...extra,
});

function vnWith(mut: (slides: Slide[], project: Project) => void): { project: Project; section: SectionFile } {
  const { project, section } = loadVn() as { project: Project; section: SectionFile };
  mut(section.slides, project);
  project.chapters[0]!.sections[0]!.slides = section.slides.map((s) => s.id);
  return { project, section };
}
const integrity = (p: { project: Project; section: SectionFile }, opts = {}): Issue[] =>
  checkProjectIntegrity(p.project, [p.section], opts);
const messages = (issues: Issue[], severity: Issue['severity']): string =>
  issues
    .filter((i) => i.severity === severity)
    .map((i) => i.message)
    .join('\n');

describe('validador (só o slide)', () => {
  it('aceita o vinculado completo: fala, sobrescritas, remoções, layout (inclusive null)', () => {
    const r = validateSlide(
      linked({
        line: {
          speaker: 'ana',
          name: '???',
          expression: 'ep2/bravo',
          side: 'right',
          runs: [{ text: 'Oi', bold: true, color: '#FF0000' }],
          clear: true,
          anchor: 'cena.s1/2',
        },
        overrides: {
          'cena.s1/2': { x: 1, flipH: true, text: null, line: null, fill: { type: 'none' } },
          'layout:fala/1': { hidden: true },
        },
        removed: ['cena.s1/3'],
        layout: null,
      }),
    );
    expect(r.ok, errs(r)).toBe(true);
    expect(r.warnings).toEqual([]);
  });

  it('recusa: herdar de si mesmo; fundo gravado e ignorado; chave não sobrescrevível; objeto PRÓPRIO', () => {
    expect(errs(validateSlide(linked({ inherits: { from: 'cena.s20' } })))).toMatch(/herda de si mesmo/);
    expect(errs(validateSlide(linked({ background: { type: 'solid', color: '#000000' } })))).toMatch(/herda o fundo/);
    expect(
      validateSlide(
        linked({ inherits: { from: 'cena.s1', ownBackground: true }, background: { type: 'solid', color: '#000000' } }),
      ).ok,
    ).toBe(true);
    const geom = validateSlide(
      linked({ overrides: { 'cena.s1/2': { geometry: { preset: 'rect' } } as ObjectOverride } }),
    );
    expect(geom.ok).toBe(false);
    expect(errs(geom)).toMatch(/campo desconhecido em sobrescrita/);
    const own = {
      id: 'cena.s20/2',
      name: 'X',
      kind: 'hotspot' as const,
      x: 0,
      y: 0,
      w: 1,
      h: 1,
    };
    expect(errs(validateSlide(linked({ objects: [own], overrides: { 'cena.s20/2': { x: 1 } } })))).toMatch(
      /objeto PRÓPRIO/,
    );
    expect(errs(validateSlide(linked({ objects: [own], removed: ['cena.s20/2'] })))).toMatch(/objeto PRÓPRIO/);
  });

  it('sobrescritas sem base nem layout são recusadas; com layout (sem base) valem para os objetos do layout', () => {
    const noBase = { ...linked({ overrides: { 'layout:fala/1': { x: 1 } } }) };
    delete noBase.inherits;
    expect(errs(validateSlide(noBase))).toMatch(/exigem herança/);
    expect(validateSlide({ ...noBase, layout: 'fala' }).ok).toBe(true);
    expect(errs(validateSlide({ ...noBase, layout: null }))).toMatch(/exigem herança/);
  });

  it('avisos: remoção repetida, sobrescrita de removido; texto da fala sem \\r', () => {
    const r = validateSlide(linked({ removed: ['cena.s1/3', 'cena.s1/3'], overrides: { 'cena.s1/3': { x: 1 } } }));
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.message).join('\n')).toMatch(
      /remoção repetida[\s\S]*sobrescrita de objeto removido/,
    );
    expect(validateSlide(linked({ line: { runs: [{ text: 'a\rb' }] } })).ok).toBe(false);
  });

  it('layout e personagem: vagas novas, máquina de escrever, área; lado do personagem', () => {
    const { project } = loadVn() as { project: Project };
    expect(validateProject(project).ok).toBe(true);
    const bad = structuredClone(project);
    (bad.layouts![0]!.slots![0] as { role: string }).role = 'caixa';
    expect(validateProject(bad).ok).toBe(false);
    const bad2 = structuredClone(project);
    (bad2.characters[0] as { side: string }).side = 'cima';
    expect(validateProject(bad2).ok).toBe(false);
  });
});

describe('integridade sobre o slide resolvido', () => {
  it('base inexistente: erro (aviso com danglingSeverity), ciclo, cadeia longa demais', () => {
    const missing = vnWith((s) => s.push(linked({ inherits: { from: 'cena.s999' } })));
    expect(messages(integrity(missing), 'error')).toMatch(/slide-base inexistente: cena.s999/);
    expect(messages(integrity(missing, { danglingSeverity: 'warning' }), 'warning')).toMatch(/slide-base inexistente/);
    const cycle = vnWith((s) => {
      s.push(
        linked({ id: 'cena.s20', inherits: { from: 'cena.s21' } }),
        linked({ id: 'cena.s21', inherits: { from: 'cena.s20' } }),
      );
    });
    expect(messages(integrity(cycle), 'error')).toMatch(/herança em ciclo/);
    const deep = vnWith((s) => {
      for (let i = 0; i <= INHERITANCE_MAX_DEPTH + 1; i++)
        s.push(linked({ id: `cena.s${100 + i}`, inherits: { from: i === 0 ? 'cena.s1' : `cena.s${99 + i}` } }));
    });
    expect(messages(integrity(deep), 'error')).toMatch(/mais de 64 saltos/);
  });

  it('timeline, escolhas e zona podem citar objetos HERDADOS e do layout; o que não existe continua erro', () => {
    const fx = (object: string) => ({
      main: [
        {
          trigger: 'auto' as const,
          effects: [{ target: { object }, class: 'emph' as const, start: 'with' as const, delay: 0, behaviors: [] }],
        },
      ],
    });
    const ok = vnWith((s) =>
      s.push(
        linked({ timeline: fx('cena.s1/2'), choices: { items: ['cena.s1/4'] }, touch: { startZone: 'layout:fala/1' } }),
      ),
    );
    expect(messages(integrity(ok), 'error')).toBe('');
    const bad = vnWith((s) => s.push(linked({ timeline: fx('cena.s1/77') })));
    expect(messages(integrity(bad), 'error')).toMatch(/alvo de efeito fora do slide: cena.s1\/77/);
    // removido não está mais no palco
    const gone = vnWith((s) => s.push(linked({ removed: ['cena.s1/2'], timeline: fx('cena.s1/2') })));
    expect(messages(integrity(gone), 'error')).toMatch(/alvo de efeito fora do slide: cena.s1\/2/);
  });

  it('avisos: sobrescrita/remoção órfã, chave que não vale para o tipo, falante e âncora inexistentes, fala sem lugar', () => {
    const p = vnWith((s) =>
      s.push(
        linked({
          id: 'cena.s20',
          overrides: { 'cena.s1/88': { x: 1 }, 'cena.s1/2': { text: null } },
          removed: ['cena.s1/89'],
          line: { speaker: 'zeca', runs: [{ text: 'oi' }], anchor: 'cena.s1/90' },
        }),
        linked({ id: 'cena.s21', layout: null, line: { runs: [{ text: 'sem caixa' }] } }),
      ),
    );
    const w = messages(integrity(p), 'warning');
    expect(w).toMatch(/sobrescrita de objeto que não está na base nem no layout: cena.s1\/88/);
    expect(w).toMatch(/remoção de objeto que não está na base nem no layout: cena.s1\/89/);
    expect(w).toMatch(/não vale para image \(ignorada\): text em cena.s1\/2/);
    expect(w).toMatch(/personagem inexistente na fala: zeca/);
    expect(w).toMatch(/a âncora da fala não está no palco \(objetos do layout não valem\): cena.s1\/90/);
    expect(w).toMatch(/a fala não aparece: o slide não tem layout/);
    expect(messages(integrity(p), 'error')).toBe('');
  });

  it('layout inexistente é erro; vagas conferidas UMA vez por layout; personagens', () => {
    const noLayout = vnWith((s) => s.push(linked({ layout: 'nada' })));
    expect(messages(integrity(noLayout), 'error')).toMatch(/layout inexistente: nada/);
    const badSlots = vnWith((_s, p) => {
      const l = p.layouts![0]!;
      l.slots = [
        { role: 'dialogue', object: 'layout:fala/4' }, // imagem
        { role: 'speaker', object: 'layout:fala/99' },
        { role: 'box', object: 'layout:fala/2', tint: 'line' }, // texto sem contorno
      ];
      p.layouts!.push({ ...structuredClone(p.layouts![1]!), name: 'Outra' }); // id repetido
      p.characters.push({ id: 'ana', name: 'Ana 2' });
      p.characters[1]!.icon = 'ffffffffffffffff';
    });
    const all = integrity(badSlots);
    const e = messages(all, 'error');
    expect(e).toMatch(/vaga dialogue precisa de uma forma com texto \(veio image\)/);
    expect(e).toMatch(/objeto inexistente no layout: layout:fala\/99/);
    expect(e).toMatch(/layout duplicado: nvl/);
    expect(e).toMatch(/personagem duplicado: ana/);
    expect(e).toMatch(/asset inexistente ffffffffffffffff/);
    expect(messages(all, 'warning')).toMatch(/tinta no contorno de um objeto sem contorno/);
    // a mesma vaga quebrada não vira um aviso por slide
    expect(all.filter((i) => /vaga dialogue/.test(i.message))).toHaveLength(1);
  });

  it('vaga dentro de grupo é recusada (o resolvedor só usa objetos do topo do layout)', () => {
    const p = vnWith((_s, project) => {
      const l = project.layouts![0]!;
      const text = l.objects![1]!;
      l.objects = [
        l.objects![0]!,
        { id: 'layout:fala/50', name: 'G', kind: 'group', x: 0, y: 0, w: 960, h: 540, children: [text] },
        ...l.objects!.slice(2),
      ];
    });
    expect(messages(integrity(p), 'error')).toMatch(/TOPO do layout/);
  });

  it('assets citados só por sobrescrita entram na conferência (e no `collectAssetIds`)', () => {
    const s = linked({ overrides: { 'cena.s1/2': { image: { asset: 'dddddddddddddddd' } } } });
    expect([...collectAssetIds(s)]).toEqual(['dddddddddddddddd']);
    const p = vnWith((sl) => sl.push(s));
    expect(messages(integrity(p), 'error')).toMatch(/asset inexistente: dddddddddddddddd/);
  });
});

describe('percursos: forEachReference, remapIds, forEachAction, layouts', () => {
  const s = linked({
    overrides: {
      'cena.s1/2': {
        text: {
          insets: { l: 0, t: 0, r: 0, b: 0 },
          anchor: 't',
          wrap: true,
          autofit: 'none',
          paragraphs: [
            {
              runs: [
                {
                  text: 'link',
                  font: 'X',
                  size: 10,
                  color: '#000000',
                  link: { click: [{ do: 'goto', slide: 'cena.s12' }] },
                },
              ],
            },
          ],
        },
      },
    },
    removed: ['cena.s1/3'],
    line: { runs: [{ text: 'a' }], anchor: 'cena.s1/2' },
  });

  it('forEachReference visita herança, chaves de sobrescrita, remoções, âncora e links do texto sobrescrito', () => {
    const refs: IdReference[] = [];
    forEachReference(s, (r) => refs.push(r));
    const where = refs.map((r) => `${r.where}:${r.id}`);
    expect(where).toEqual(
      expect.arrayContaining([
        'inherits.from:cena.s1',
        'overrides:cena.s1/2',
        'removed:cena.s1/3',
        'line.anchor:cena.s1/2',
        'override.run.link.click>goto:cena.s12',
      ]),
    );
    // e não copia (serve a slide congelado)
    expect(() => forEachReference(Object.freeze(s), () => undefined)).not.toThrow();
  });

  it('remapIds troca tudo isso junto (copiar uma sequência)', () => {
    const r = remapIds(s, {
      slides: new Map([
        ['cena.s1', 'nova.s1'],
        ['cena.s12', 'nova.s12'],
        ['cena.s20', 'nova.s20'],
      ]),
      objects: new Map([
        ['cena.s1/2', 'nova.s1/2'],
        ['cena.s1/3', 'nova.s1/3'],
      ]),
    });
    expect(r.id).toBe('nova.s20');
    expect(r.inherits?.from).toBe('nova.s1');
    expect(Object.keys(r.overrides ?? {})).toEqual(['nova.s1/2']);
    expect(r.removed).toEqual(['nova.s1/3']);
    expect(r.line?.anchor).toBe('nova.s1/2');
    expect(r.overrides?.['nova.s1/2']?.text?.paragraphs[0]?.runs[0]?.link?.click).toEqual([
      { do: 'goto', slide: 'nova.s12' },
    ]);
    expect(s.inherits?.from).toBe('cena.s1'); // não muta a entrada
  });

  it('forEachAction vê os links do texto sobrescrito (integridade/verificador)', () => {
    const sites: string[] = [];
    forEachAction(s, (a, site) => sites.push(`${site.where}:${a.do}:${site.objectId ?? ''}`));
    expect(sites).toEqual(['override.run.link.click:goto:cena.s1/2']);
  });

  it('layouts: referências (objetos, ações, vagas), cópia com IDs novos e assets', () => {
    const { project } = loadVn() as { project: Project };
    const l = project.layouts![0] as LayoutDef;
    const refs: string[] = [];
    forEachLayoutReference(l, (r) => refs.push(`${r.where}:${r.id}`));
    expect(refs).toEqual(expect.arrayContaining(['object.id:layout:fala/1', 'layout.slot.dialogue:layout:fala/2']));
    const ids = new Map((l.objects ?? []).map((o, i) => [o.id, `layout:fala2/${i + 1}`] as const));
    const copy = remapLayoutIds(l, { objects: ids });
    expect(copy.objects?.map((o) => o.id)).toEqual([...ids.values()]);
    expect(copy.slots?.every((s2) => s2.object.startsWith('layout:fala2/'))).toBe(true);
    expect(l.objects?.[0]?.id).toBe('layout:fala/1');
    expect([...collectLayoutAssetIds(l)]).toEqual(['b0bddbff73a4d537']);
  });
});

describe('serialização, mundo, Morph, migração e saves', () => {
  it('serializeDocument é determinístico com os campos novos e o resultado valida', () => {
    const { section } = loadVn() as { section: SectionFile };
    const a = serializeDocument(section);
    const b = serializeDocument(JSON.parse(a));
    expect(b).toBe(a);
    expect(validateSectionFile(JSON.parse(a)).ok).toBe(true);
    expect(a.indexOf('"id": "cena.s2"')).toBeLessThan(a.indexOf('"inherits"', a.indexOf('"id": "cena.s2"')));
  });

  it('identidade efetiva = identity → raiz da linhagem → id; o mundo do original (e do original dele) vale para a cópia', () => {
    expect(effectiveIdentity({ id: 'a.s1/2' })).toBe('a.s1/2');
    expect(effectiveIdentity({ id: 'a.s1/2', identity: 'cap:ana' })).toBe('cap:ana');
    expect(effectiveIdentity({ id: 'a.s9/2', aliases: ['a.s5/2', 'a.s1/2'] })).toBe('a.s1/2');
    expect(effectiveIdentity({ id: 'a.s9/2', identity: 'cap:ana', aliases: ['a.s1/2'] })).toBe('cap:ana');
    const world = {
      objects: { 'a.s1/2': { visible: false, chapter: 'a' }, 'a.s5/2': { x: 3 }, 'b.s1/9': { x: 9 } },
      identities: { 'a.s1/2': { text: 'por identidade' }, 'cap:ana': { y: 5 } },
    };
    // a cópia de uma cópia: o mundo gravado por ID nos dois originais chega até ela
    expect(effectiveOverride(world, 'a.s9/XX', undefined, ['a.s5/2', 'a.s1/2'])).toEqual({
      visible: false,
      chapter: 'a',
      x: 3,
    });
    // o mais PRÓXIMO vence; o próprio ID vence todos; a identidade fica por baixo
    expect(
      effectiveOverride(
        {
          objects: { c: { x: 1 }, p: { x: 2, y: 2 }, r: { x: 4, y: 4, text: 'raiz' } },
          identities: { n: { z: 1 } as never },
        },
        'c',
        'n',
        ['p', 'r'],
      ),
    ).toEqual({ z: 1, x: 1, y: 2, text: 'raiz' });
    // sem linhagem: a regra de antes da F5 (por ID > por identidade); um ObjectId não é identidade
    expect(effectiveOverride(world, 'a.s1/2')).toEqual({ visible: false, chapter: 'a' });
    expect(effectiveOverride(world, 'x.s1/1', 'cap:ana')).toEqual({ y: 5 });
    expect(effectiveOverrideOf(world, { id: 'q.s1/1', identity: 'cap:ana', aliases: ['a.s1/2'] })).toEqual({
      y: 5,
      visible: false,
      chapter: 'a',
    });
    expect(answersToId({ id: 'a.s9/XX', aliases: ['a.s1/2'] }, 'a.s1/2')).toBe(true);
    expect(answersToId({ id: 'a.s9/XX' }, 'a.s1/2')).toBe(false);
  });

  it('desvincular grava a LINHAGEM (aliases) e mantém a identity do importador (Morph regra 1 e mundo continuam casando)', () => {
    const { project, section } = loadVn() as { project: Project; section: SectionFile };
    const slides = new Map(section.slides.map((s) => [s.id, s] as const));
    let n = 0;
    const u = unlinkSlide(project, 'cena.s2', (id) => slides.get(id), { newObjectId: () => `cena.s2/9${n++}` });
    const ana = u.slide.objects.find((o) => u.ids.get('cena.s1/2') === o.id);
    expect(ana?.identity).toBe('cena:ana'); // já tinha identidade: fica a dela
    expect(ana?.aliases).toEqual(['cena.s1/2']); // e o mundo por ID do original continua chegando
    const npc = u.slide.objects.find((o) => u.ids.get('cena.s1/4') === o.id);
    expect(npc?.identity).toBeUndefined(); // sem identidade: nada inventado
    expect(npc?.aliases).toEqual(['cena.s1/4']);
    expect(effectiveIdentity(npc as SceneObject)).toBe('cena.s1/4'); // = a do original (Morph)
    // "cópia comum": sem herança, sem layout, sem fala — o texto da caixa ficou com o papel
    for (const k of ['inherits', 'layout', 'line', 'overrides', 'removed']) expect(k in u.slide).toBe(false);
    const box = u.slide.objects.find((o) => u.ids.get('layout:fala/2') === o.id);
    expect(box?.kind === 'shape' && box.text?.role).toBe('dialogue');
    expect(validateSlide(u.slide).ok).toBe(true);
    // só a herança: fica o layout explícito e a fala
    let m = 0;
    const v = unlinkSlide(project, 'cena.s2', (id) => slides.get(id), {
      newObjectId: () => `cena.s2/8${m++}`,
      mode: 'inheritance',
    });
    expect(v.slide.layout).toBe('fala');
    expect(v.slide.line).toEqual(slides.get('cena.s2')?.line);
    const before = resolveSlide(project, 'cena.s2', (id) => slides.get(id));
    const after = resolveSlide(project, 'cena.s2', (id) => (id === 'cena.s2' ? v.slide : slides.get(id)));
    expect(after.slide.objects.map((o) => o.id).slice(3)).toEqual(before.slide.objects.map((o) => o.id).slice(3));
    // NVL com falas acumuladas de cima: só a herança apagaria a página → recusa
    expect(() =>
      unlinkSlide(project, 'cena.s8', (id) => slides.get(id), { newObjectId: () => 'cena.s8/1', mode: 'inheritance' }),
    ).toThrow(/acumulada/);
  });

  it('migração: projetos atuais continuam válidos sem mudança (sem versão nova, sem migração)', () => {
    expect(FORMAT_VERSION).toBe(1);
    expect(PROJECT_MIGRATIONS).toEqual([]);
    const { project, section } = loadMinimal();
    expect(validateProject(project).ok).toBe(true);
    expect(validateSectionFile(section).ok).toBe(true);
    expect(checkProjectIntegrity(project as Project, [section as SectionFile])).toEqual([]);
    expect(OVERRIDABLE_KEYS).toEqual([
      'x',
      'y',
      'w',
      'h',
      'rot',
      'flipH',
      'flipV',
      'hidden',
      'text',
      'image',
      'fill',
      'line',
    ]);
  });

  it('save: slideId de slide vinculado e chave de mundo de objeto herdado são válidos; redirect para o herdeiro', () => {
    const save = {
      formatVersion: 1,
      projectId: 'vn',
      slotId: 'auto:cena',
      timestamp: '2026-10-16T00:00:00.000Z',
      slideId: 'cena.s5',
      chapterId: 'cena',
      vars: {},
      world: { objects: { 'cena.s1/2': { visible: false, chapter: 'cena' } }, identities: {} },
      callStack: [],
      history: ['cena.s4', 'cena.s5'],
      bgm: null,
      playtimeMs: 0,
    };
    expect(validateSave(save).ok).toBe(true);
    // excluir a base cena.s1 promovendo cena.s2: o projeto redireciona os saves que estavam nela
    const p = vnWith((s, project) => {
      const i = s.findIndex((x) => x.id === 'cena.s1');
      s.splice(i, 1);
      project.redirects = { slides: { 'cena.s1': 'cena.s2' } };
      project.start = 'cena.s2';
      project.chapters[0]!.start = 'cena.s2';
    });
    // sem a promoção, os dependentes ficam sem base: erro (nada some em silêncio)
    expect(messages(integrity(p), 'error')).toMatch(/slide-base inexistente: cena.s1/);
  });
});
