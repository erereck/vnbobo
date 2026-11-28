import { describe, expect, it } from 'vitest';
import {
  assertValidProject,
  assertValidSectionFile,
  checkProjectIntegrity,
  FormatError,
  validateProfile,
  validateProject,
  validateSave,
  validateSectionFile,
  validateSlide,
  type Issue,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

const paths = (issues: readonly Issue[]): string[] => issues.map((i) => i.path);

describe('validador estrutural', () => {
  it('aceita a fixture minimal sem erros nem avisos', () => {
    const { project, section } = loadMinimal();
    const p = validateProject(project);
    const s = validateSectionFile(section);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect(s.ok, JSON.stringify(s)).toBe(true);
    if (p.ok) expect(p.warnings).toEqual([]);
    if (s.ok) expect(s.warnings).toEqual([]);
  });

  it('acusa campo obrigatório ausente com caminho', () => {
    const { section } = loadMinimal() as { section: { slides: Record<string, unknown>[] } };
    delete section.slides[0]?.['advance'];
    const r = validateSectionFile(section);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(paths(r.errors)).toContain('$.slides[0].advance');
  });

  it('acusa cor inválida e ação desconhecida', () => {
    const r = validateSlide({
      id: 'ep1.s5',
      hidden: false,
      background: { type: 'solid', color: 'red' },
      objects: [],
      advance: { onClick: false, tapActions: [{ do: 'teleport' }] },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(paths(r.errors)).toContain('$.background.color');
      expect(paths(r.errors)).toContain('$.advance.tapActions[0].do');
    }
  });

  it('campo desconhecido vira aviso, não erro', () => {
    const r = validateSlide({
      id: 'ep1.s5',
      hidden: false,
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false },
      foo: 1,
    });
    expect(r.ok).toBe(true);
    expect(r.warnings.map((w) => w.path)).toEqual(['$.foo']);
  });

  it('valida expressões e templates na estrutura', () => {
    const bad = validateSlide({
      id: 'ep1.s5',
      hidden: false,
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false },
      onEnter: [
        { do: 'setVar', name: 'money', op: 'add', value: '10 +' },
        { do: 'message', text: 'abre { sem fechar' },
      ],
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toHaveLength(2);
  });

  it('setImage exige exatamente um de asset/assetExpr', () => {
    const slide = (a: object): unknown => ({
      id: 'ep1.s5',
      hidden: false,
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false },
      onEnter: [{ do: 'setImage', target: 'ep1.s5/2', ...a }],
    });
    expect(validateSlide(slide({})).ok).toBe(false);
    expect(validateSlide(slide({ asset: 'b0bddbff73a4d537' })).ok).toBe(true);
    expect(validateSlide(slide({ asset: 'b0bddbff73a4d537', assetExpr: '"x"' })).ok).toBe(false);
  });

  it('variável com valor inicial incompatível', () => {
    const { project } = loadMinimal() as { project: { variables: { initial: unknown }[] } };
    (project.variables[0] as { initial: unknown }).initial = 'cinquenta';
    expect(validateProject(project).ok).toBe(false);
  });

  it('assertValid* lança FormatError com issues', () => {
    expect(() => assertValidProject({})).toThrow(FormatError);
  });

  it('valida save mínimo', () => {
    const r = validateSave({
      formatVersion: 1,
      projectId: 'minimal',
      slotId: 'auto',
      timestamp: '2026-10-12T00:00:00.000Z',
      slideId: 'demo.s257',
      vars: { money: 50, cards: ['CartaA'] },
      world: { objects: { 'demo.s257/9': { visible: true } }, identities: {} },
      callStack: [],
      history: ['demo.s256'],
      bgm: null,
      playtimeMs: 1000,
    });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });

  it('valida perfil de regras com regex', () => {
    const ok = validateProfile({
      format: 'novelo-profile/1',
      id: 'subteste',
      title: 'SUB TESTE()',
      macros: [
        {
          id: 'passar-dlg-num',
          macro: 'PassarDlg',
          match: { source: 'parentName', pattern: '^(\\d+)$' },
          actions: [{ do: 'goto', slide: '$slide(1)' }],
          category: 'nav',
        },
      ],
      shapes: [{ id: 'timer', name: '^Timer$', remove: true }],
    });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const bad = validateProfile({
      format: 'novelo-profile/1',
      id: 'x',
      title: 'x',
      macros: [],
      shapes: [{ id: 'r', name: '([' }],
    });
    expect(bad.ok).toBe(false);
  });
});

describe('integridade entre arquivos', () => {
  it('fixture minimal está íntegra', () => {
    const { project, section } = loadMinimal();
    const issues = checkProjectIntegrity(assertValidProject(project), [assertValidSectionFile(section)]);
    expect(issues).toEqual([]);
  });

  it('acusa goto para slide inexistente e variável não declarada', () => {
    const { project, section } = loadMinimal();
    const p = assertValidProject(project);
    const s = assertValidSectionFile(section);
    const first = s.slides[0];
    if (!first) throw new Error('fixture vazia');
    first.onEnter = [
      { do: 'goto', slide: 'demo.s999' },
      { do: 'setVar', name: 'naoExiste', op: 'set', value: '1' },
    ];
    const msgs = checkProjectIntegrity(p, [s]).map((i) => i.message);
    expect(msgs.some((m) => m.includes('demo.s999'))).toBe(true);
    expect(msgs.some((m) => m.includes('naoExiste'))).toBe(true);
  });

  it('IDs são opacos: objeto colado em outro slide mantém o ID; só duplicata é erro', () => {
    const { project, section } = loadMinimal();
    const p = assertValidProject(project);
    const s = assertValidSectionFile(section);
    const [s0, s1] = s.slides;
    if (!s0 || !s1) throw new Error('fixture vazia');
    const moved = s0.objects.splice(0, 1)[0];
    if (!moved) throw new Error('fixture vazia');
    s1.objects.push(moved); // demo.s256/2 agora mora em demo.s257
    expect(checkProjectIntegrity(p, [s])).toEqual([]);
    s1.objects.push({ ...moved });
    expect(checkProjectIntegrity(p, [s]).map((i) => i.message)).toContain('objeto duplicado: demo.s256/2');
  });

  it('pausa, variável de capítulo, redirecionamentos e correções de save', () => {
    const { project, section } = loadMinimal();
    const p = assertValidProject(project);
    const s = assertValidSectionFile(section);
    const ch = p.chapters[0];
    if (!ch) throw new Error('fixture vazia');
    ch.pauseSlide = 'demo.s900';
    p.redirects = { slides: { 'demo.s1': 'demo.s999' } };
    p.saveFixups = [{ before: 1, ops: [{ op: 'renameValue', variable: 'cartas', from: 'A', to: 'B' }] }];
    const msgs = checkProjectIntegrity(p, [s]).map((i) => i.message);
    expect(msgs).toContain('slide de pausa inexistente: demo.s900');
    expect(msgs).toContain('slide inexistente: demo.s999');
    expect(msgs).toContain('variável não declarada: cartas');
  });

  it('descrição e capa do jogo (Project.description/cover): validadas e referências conferidas', () => {
    const { project, section } = loadMinimal();
    const p = assertValidProject(project);
    const s = assertValidSectionFile(section);
    const firstAsset = Object.entries(p.assets).find(([, a]) => a.kind === 'image')?.[0];
    const otherAsset = Object.entries(p.assets).find(([, a]) => a.kind !== 'image')?.[0];
    p.description = 'Um jogo de teste.';
    p.cover = { slide: s.slides[1]?.id ?? 'x', ...(firstAsset ? { image: firstAsset } : {}) };
    const ok = validateProject(p);
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    expect(checkProjectIntegrity(p, [s])).toEqual([]);
    p.cover = { slide: 'demo.s999', image: 'ffffffffffffffff' };
    const msgs = checkProjectIntegrity(p, [s]).map((i) => i.message);
    expect(msgs).toContain('slide inexistente: demo.s999');
    expect(msgs).toContain('capa: asset inexistente ffffffffffffffff');
    if (otherAsset) {
      p.cover = { image: otherAsset };
      expect(
        checkProjectIntegrity(p, [s])
          .map((i) => i.message)
          .join('|'),
      ).toContain('não é imagem');
    }
    // tipo errado é recusado pelo validador estrutural
    const bad = validateProject({ ...p, cover: { slide: 3 } });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.some((i) => i.path.startsWith('$.cover'))).toBe(true);
  });

  it('acusa ordem divergente entre project.json e arquivo de seção', () => {
    const { project, section } = loadMinimal();
    const p = assertValidProject(project);
    const s = assertValidSectionFile(section);
    s.slides.reverse();
    expect(checkProjectIntegrity(p, [s]).some((i) => i.message.includes('ordem'))).toBe(true);
  });
});
