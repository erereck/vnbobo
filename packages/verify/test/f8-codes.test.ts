/**
 * F8.16 — os avisos novos do Verificar: cada código com um caso POSITIVO e um NEGATIVO sintéticos (PLANO_F8, F8.16).
 * `flow.inescapableLoop` é o lado do Verificar do PE10 (o laço do menu preso só ao último ramo de um `@se/@senao`).
 */
import { describe, expect, it } from 'vitest';
import { VERIFY_CODES, verifyProject, type VerifyCode, type VerifyIssue } from '../src/index.ts';
import type { Built } from './build.ts';
import {
  branchFullscreen,
  chapters,
  counterLoop,
  distorted,
  echo,
  f8Positives,
  inheritsFrom,
  intensity,
  passage,
  pe10Loop,
  plainLoop,
  sensitive,
  underDialogue,
} from './f8-build.ts';

const NEW: readonly VerifyCode[] = [
  'flow.inescapableLoop',
  'asset.distorted',
  'object.underDialogue',
  'vn.inheritsUnreached',
  'expr.passageOutside',
  'expr.exclusiveVisited',
  'content.intensity',
  'asset.branchOnly',
  'content.sensitive',
  'chapter.endsAtTitle',
];

const of = (b: Built, code: VerifyCode): VerifyIssue[] =>
  verifyProject(b.project, b.sections).issues.filter((i) => i.code === code);

describe('F8.16 — catálogo', () => {
  it('os 10 códigos novos estão no catálogo com a severidade do plano', () => {
    expect(Object.fromEntries(NEW.map((c) => [c, VERIFY_CODES[c].severity]))).toEqual({
      'flow.inescapableLoop': 'warn',
      'asset.distorted': 'warn',
      'object.underDialogue': 'warn',
      'vn.inheritsUnreached': 'warn',
      'expr.passageOutside': 'warn',
      'expr.exclusiveVisited': 'info',
      'content.intensity': 'info',
      'asset.branchOnly': 'info',
      'content.sensitive': 'info',
      'chapter.endsAtTitle': 'info',
    });
  });

  it('cada projeto positivo produz o SEU código, sem erro novo', () => {
    const positives = f8Positives();
    NEW.forEach((code, k) => {
      const b = positives[k] as Built;
      const r = verifyProject(b.project, b.sections);
      expect(
        r.issues.some((i) => i.code === code),
        code,
      ).toBe(true);
      expect(
        r.issues.filter((i) => i.severity === 'error').map((i) => i.code),
        code,
      ).toEqual([]);
    });
  });
});

describe('flow.inescapableLoop (PE10)', () => {
  it('positivo: o exemplo do PE10 compilado como antes — a caixa do 1º ramo segue para o destino e volta', () => {
    const r = of(pe10Loop(), 'flow.inescapableLoop');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'warn', slideId: 'l.s2' });
    expect(r[0]?.message).toContain('l.s2, l.s4');
  });
  it('positivo: dois slides que só levam um ao outro', () => {
    expect(of(plainLoop(), 'flow.inescapableLoop').map((i) => i.slideId)).toEqual(['p.s1']);
  });
  it('negativo: o ramo leva ao menu (a correção) e o laço com saída por contador', () => {
    expect(of(pe10Loop(true), 'flow.inescapableLoop')).toEqual([]);
    expect(of(counterLoop(), 'flow.inescapableLoop')).toEqual([]);
  });
});

describe('asset.distorted', () => {
  it('positivo: arquivo quadrado numa caixa 2:1 (100 % fora); info em projeto importado', () => {
    const r = of(distorted(200, 100), 'asset.distorted');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'warn', slideId: 'd.s1', objectId: 'd.s1/2' });
    expect(r[0]?.message).toContain('100 %');
    const imported = distorted(200, 100);
    imported.project.import = { profile: 'generic', importerVersion: '0', sources: [] };
    expect(of(imported, 'asset.distorted').map((i) => i.severity)).toEqual(['info']);
  });
  it('negativo: na proporção e dentro dos 2 % (1 %)', () => {
    expect(of(distorted(100, 100), 'asset.distorted')).toEqual([]);
    expect(of(distorted(101, 100), 'asset.distorted')).toEqual([]);
  });
});

describe('object.underDialogue', () => {
  it('positivo: objeto inteiro sob a caixa de fala do layout', () => {
    const r = of(underDialogue(400, 100), 'object.underDialogue');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ slideId: 'v.s1', objectId: 'v.s1/2' });
    expect(r[0]?.message).toContain('1,0 e 1,5');
  });
  it('negativo: acima da caixa e só um terço dentro dela', () => {
    expect(of(underDialogue(100, 100), 'object.underDialogue')).toEqual([]);
    expect(of(underDialogue(300, 120), 'object.underDialogue')).toEqual([]);
  });
});

describe('vn.inheritsUnreached', () => {
  it('positivo: o ramo B herda do ramo A, que não leva a ele', () => {
    const r = of(inheritsFrom('v.s2'), 'vn.inheritsUnreached');
    expect(r.map((i) => i.slideId)).toEqual(['v.s3']);
    expect(r[0]?.message).toContain('v.s2');
  });
  it('negativo: o ramo B herda do menu (o pai leva a ele)', () => {
    expect(of(inheritsFrom('v.s1'), 'vn.inheritsUnreached')).toEqual([]);
  });
});

describe('expr.passageOutside', () => {
  it('positivo: here/times/chosen de slide de outra seção e variável de seção lida fora', () => {
    for (const e of ['here("b.s1")', 'times("b.s1") > 1', 'chosen("b.s1") == "x"', 'tentativas > 1']) {
      const r = of(passage(e), 'expr.passageOutside');
      expect(
        r.map((i) => i.slideId),
        e,
      ).toEqual(['a.s1']);
      expect(r[0]?.message, e).toContain('b/main');
    }
  });
  it('negativo: na mesma seção (inclusive a variável de seção lida na sua seção) e visited() de fora', () => {
    for (const e of ['here("a.s2")', 'times("a.s2") > 1', 'visited("b.s1")'])
      expect(of(passage(e), 'expr.passageOutside'), e).toEqual([]);
  });
});

describe('expr.exclusiveVisited', () => {
  it('positivo: dois ecos, um por destino do menu, sem o caso "os dois"', () => {
    const r = of(echo(['visited("m.s2")', 'here("m.s3")']), 'expr.exclusiveVisited');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'info', slideId: 'm.s4' });
    expect(r[0]?.message).toContain('chosen("m.s1")');
  });
  it('negativo: com a condição dos dois juntos, ou testando um destino só', () => {
    expect(
      of(echo(['visited("m.s2")', 'visited("m.s3")', 'visited("m.s2") && visited("m.s3")']), 'expr.exclusiveVisited'),
    ).toEqual([]);
    expect(of(echo(['visited("m.s2")']), 'expr.exclusiveVisited')).toEqual([]);
  });
});

describe('content.intensity', () => {
  it('positivo: 1 tremor e 1 flash na seção, o flash com tela cheia aberta', () => {
    const r = of(intensity(true), 'content.intensity');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'info', slideId: 'i.s1' });
    expect(r[0]?.message).toMatch(/1 tremor e 1 flash .* por minuto\).*tela cheia aberta em 1 slide \(i\.s2\)/);
  });
  it('negativo: efeitos sem marca de intensidade', () => {
    expect(of(intensity(false), 'content.intensity')).toEqual([]);
  });
});

describe('asset.branchOnly', () => {
  it('positivo: a tela cheia só no ramo do 1º item, com a escolha que a libera', () => {
    const r = of(branchFullscreen(false), 'asset.branchOnly');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'info', slideId: 'b.s2', objectId: 'b.s2/2' });
    expect(r[0]?.message).toContain('b.s1/1');
  });
  it('negativo: a tela cheia na junção (todo caminho passa por ela)', () => {
    expect(of(branchFullscreen(true), 'asset.branchOnly')).toEqual([]);
  });
});

describe('content.sensitive', () => {
  it('positivo: as duas imagens marcadas (com e sem alt) e o aviso sem a opção role: sensitive', () => {
    const r = of(sensitive(false), 'content.sensitive');
    expect(r.map((i) => [i.severity, i.objectId ?? '-'])).toEqual([
      ['warn', '-'],
      ['info', 's.s1/2'],
      ['info', 's.s1/3'],
    ]);
    expect(r[1]?.message).toContain('com alternativa');
    expect(r[2]?.message).toContain('sem alternativa');
  });
  it('negativo: com a opção declarada não há aviso (só a lista)', () => {
    expect(of(sensitive(true), 'content.sensitive').map((i) => i.severity)).toEqual(['info', 'info']);
    expect(of(distorted(100, 100), 'content.sensitive')).toEqual([]);
  });
});

describe('chapter.endsAtTitle', () => {
  it('positivo: o fim do 1º capítulo volta ao título e há um 2º capítulo de história', () => {
    const r = of(chapters(false), 'chapter.endsAtTitle');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ severity: 'info', slideId: 'c1.s2' });
    expect(r[0]?.message).toContain('c2');
  });
  it('negativo: o fim segue para o próximo capítulo; e "start" num capítulo que não é o do começo', () => {
    expect(of(chapters(true), 'chapter.endsAtTitle')).toEqual([]);
    const b = chapters(false);
    b.project.player.lastChapterEnd = 'start';
    b.project.start = 'c2.s1';
    expect(of(b, 'chapter.endsAtTitle')).toEqual([]);
  });
});
