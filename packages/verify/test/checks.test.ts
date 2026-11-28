import type { Action, Paragraph, SceneObject, ShapeObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  checkPrivacy,
  checkTouchTargets,
  isProprietaryFont,
  verifyProject,
  type VerifyCode,
  type VerifyIssue,
} from '../src/index.ts';
import { ASSET, build, button, go, shape, slide } from './build.ts';

function only(issues: readonly VerifyIssue[], code: VerifyCode): VerifyIssue[] {
  return issues.filter((i) => i.code === code);
}
function verify(slides: Slide[], extra: Parameters<typeof build>[1] = {}, opts = {}) {
  const b = build([{ id: 'a', slides }], extra);
  return verifyProject(b.project, b.sections, { now: () => new Date(0), ...opts });
}
function text(runs: { text: string; font: string; size?: number }[], extra: Partial<Paragraph> = {}): Paragraph {
  return { runs: runs.map((r) => ({ size: 20, color: '#000000', ...r })), ...extra };
}
function textBox(id: string, paragraphs: Paragraph[], box: Partial<ShapeObject> = {}): ShapeObject {
  return shape(id, {
    fill: { type: 'none' },
    text: { insets: { l: 0, t: 0, r: 0, b: 0 }, anchor: 't', wrap: true, autofit: 'none', paragraphs },
    ...box,
  });
}

describe('expr.crossSlideBase / expr.unknownRef', () => {
  const other = slide('a.s2', {
    objects: [
      shape('a.s2/5', { hidden: true }),
      textBox('a.s2/6', [text([{ text: 'Olá', font: 'Arial' }])]),
      shape('a.s2/7'),
      shape('a.s2/8', { hidden: true, identity: 'a:npc' }),
    ],
  });
  const check = (s1: Slide): VerifyIssue[] => {
    const r = verify([s1, other]);
    return [...only(r.issues, 'expr.crossSlideBase'), ...only(r.issues, 'expr.unknownRef')];
  };

  it('visible() de objeto de OUTRO slide com base oculta → aviso (when, cond, visibleWhen, template)', () => {
    const issues = check(
      slide('a.s1', {
        objects: [
          button('a.s1/2', [go('a.s2', { when: 'visible("a.s2/5")' })]),
          button('a.s1/3', [{ do: 'if', cond: '!visible("a.s2/5")', then: [] }], { y: 0 }),
          shape('a.s1/4', { visibleWhen: 'visible("a.s2/5") && n > 0' }),
          button('a.s1/5', [{ do: 'message', text: 'Tem {textOf("a.s2/6")}' }], { y: 400 }),
        ],
      }),
    );
    expect(issues.map((i) => `${i.code}|${i.objectId}`).sort()).toEqual([
      'expr.crossSlideBase|a.s1/2',
      'expr.crossSlideBase|a.s1/3',
      'expr.crossSlideBase|a.s1/4',
      'expr.crossSlideBase|a.s1/5',
    ]);
  });

  it('mesmo slide, base visível ou sem texto: nada a avisar', () => {
    const issues = check(
      slide('a.s1', {
        objects: [
          shape('a.s1/9', { hidden: true }),
          button('a.s1/2', [go('a.s2', { when: 'visible("a.s1/9") && visible("a.s2/7") && textOf("a.s2/7") == ""' })]),
        ],
      }),
    );
    expect(issues).toEqual([]);
  });

  it('identidade só em outros slides com base oculta → aviso; presente no slide atual → nada', () => {
    const away = check(slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when: 'visible("a:npc")' })])] }));
    expect(away.map((i) => i.code)).toEqual(['expr.crossSlideBase']);
    const here = check(
      slide('a.s1', {
        objects: [shape('a.s1/3', { identity: 'a:npc' }), button('a.s1/2', [go('a.s2', { when: 'visible("a:npc")' })])],
      }),
    );
    expect(here).toEqual([]);
  });

  it('ID que não é objeto nem identidade → expr.unknownRef', () => {
    const issues = check(slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when: 'visible("a.s7/1")' })])] }));
    expect(issues).toEqual([expect.objectContaining({ code: 'expr.unknownRef', slideId: 'a.s1', objectId: 'a.s1/2' })]);
  });
});

describe('touch.smallTarget', () => {
  const small = (extra: Partial<ShapeObject> = {}): ShapeObject =>
    shape('a.s1/2', { x: 400, y: 260, w: 20, h: 12, ui: true, on: { click: [go('a.s1')] }, ...extra });

  it('alvo de 20×12 pt em área livre: o player amplia → nada', () => {
    expect(checkTouchTargets(slide('a.s1', { objects: [small()] }), 66)).toEqual([]);
  });

  it('alvo de 20×12 pt encostado em objeto pintado POR CIMA → aviso; sem ampliação → aviso', () => {
    const s = slide('a.s1', { objects: [small(), shape('a.s1/3', { x: 380, y: 240, w: 30, h: 30 })] });
    expect(checkTouchTargets(s, 66)).toEqual([
      expect.objectContaining({ code: 'touch.smallTarget', objectId: 'a.s1/2', severity: 'warn' }),
    ]);
    const free = slide('a.s1', { objects: [small()] });
    expect(checkTouchTargets(free, 66, { amplification: false })).toHaveLength(1);
  });

  it('hover nunca conta; objeto oculto, transparente ou sem pintura não bloqueia a ampliação', () => {
    const s = slide('a.s1', {
      objects: [
        shape('a.s1/3', { x: 380, y: 240, w: 60, h: 60, hidden: true }),
        shape('a.s1/4', { x: 380, y: 240, w: 60, h: 60, hit: 'none' }),
        shape('a.s1/5', { x: 380, y: 240, w: 60, h: 60, fill: { type: 'none' } }),
        shape('a.s1/6', { x: 100, y: 100, w: 10, h: 10, on: { hover: [go('a.s1')] } }),
        small(),
      ],
    });
    expect(checkTouchTargets(s, 66)).toEqual([]);
  });

  it('slide tapAnywhere: objeto não-ui não é alvo de clique', () => {
    const s = slide('a.s1', {
      advance: { onClick: false, tapAnywhere: true },
      objects: [small({ ui: false }), shape('a.s1/3', { x: 380, y: 240, w: 30, h: 30 })],
    });
    expect(checkTouchTargets(s, 66)).toEqual([]);
    expect(checkTouchTargets(s, 66, { uiOnly: false })).toHaveLength(1);
  });

  it('mesma regra do grafo: hit "none" num grupo ancestral e ui só ACIMA do dono do clique não são alvo', () => {
    const blocker = shape('a.s1/9', { x: 380, y: 240, w: 30, h: 30 });
    const group = (extra: Partial<Extract<SceneObject, { kind: 'group' }>>, child: ShapeObject): SceneObject => ({
      id: 'a.s1/5',
      name: 'g',
      kind: 'group',
      x: 400,
      y: 260,
      w: 20,
      h: 12,
      children: [child],
      ...extra,
    });
    const leaf = shape('a.s1/6', { x: 0, y: 0, w: 20, h: 12, on: { click: [go('a.s1')] } });
    // grupo transparente: o filho clicável não recebe toque
    expect(checkTouchTargets(slide('a.s1', { objects: [group({ hit: 'none' }, leaf), blocker] }), 66)).toEqual([]);
    expect(checkTouchTargets(slide('a.s1', { objects: [group({}, leaf), blocker] }), 66)).toHaveLength(1);
    // tapAnywhere: `ui` no grupo ACIMA do dono do clique não vale (render: uiInChain folha → alvo)
    const tap = { onClick: false, tapAnywhere: true };
    expect(
      checkTouchTargets(slide('a.s1', { advance: tap, objects: [group({ ui: true }, leaf), blocker] }), 66),
    ).toEqual([]);
    // `ui` no próprio dono (ou entre a folha e ele) vale
    expect(
      checkTouchTargets(slide('a.s1', { advance: tap, objects: [group({}, { ...leaf, ui: true }), blocker] }), 66),
    ).toHaveLength(1);
  });

  it('folhas encostadas com a MESMA ação formam um alvo só (seta "Next" = seta + triângulo)', () => {
    const nextBtn = (click2: Action[]): Slide =>
      slide('a.s1', {
        objects: [
          shape('a.s1/2', { x: 0, y: 0, w: 960, h: 540 }),
          {
            id: 'a.s1/3',
            name: 'Next',
            kind: 'group',
            x: 850,
            y: 20,
            w: 94,
            h: 67,
            children: [
              shape('a.s1/4', { x: 16, y: 0, w: 78, h: 67, ui: true, on: { click: [{ do: 'next' }] } }),
              shape('a.s1/5', { x: 0, y: 12, w: 23, h: 44, ui: true, on: { click: click2 } }),
            ],
          },
        ],
      });
    expect(checkTouchTargets(nextBtn([{ do: 'next' }]), 66)).toEqual([]);
    // ação diferente: o triângulo é outro alvo (23×44) e a seta o bloqueia
    expect(checkTouchTargets(nextBtn([{ do: 'prev' }]), 66)).toEqual([expect.objectContaining({ objectId: 'a.s1/5' })]);
  });

  it('blockers: padrão (player) — fundo POR BAIXO não bloqueia, objeto por cima ou clicável bloqueia; "any" (estrito) — qualquer pintado', () => {
    const bg = shape('a.s1/3', { x: 0, y: 0, w: 960, h: 540 });
    const above = shape('a.s1/4', { x: 380, y: 240, w: 30, h: 30 });
    const other = button('a.s1/5', [{ do: 'next' }], { x: 380, y: 280, w: 30, h: 30 });
    const strict = { blockers: 'any' as const };
    expect(checkTouchTargets(slide('a.s1', { objects: [bg, small()] }), 66)).toEqual([]);
    expect(checkTouchTargets(slide('a.s1', { objects: [bg, small()] }), 66, strict)).toHaveLength(1);
    expect(checkTouchTargets(slide('a.s1', { objects: [bg, small(), above] }), 66)).toHaveLength(1);
    expect(checkTouchTargets(slide('a.s1', { objects: [bg, other, small()] }), 66)).toHaveLength(2);
  });

  it('gatilho de sequência interativa é alvo de clique (como no hit test do render)', () => {
    const trigger = shape('a.s1/2', { x: 400, y: 260, w: 20, h: 12 });
    const s = slide('a.s1', {
      objects: [trigger, shape('a.s1/3', { x: 380, y: 240, w: 30, h: 30 })],
      timeline: { main: [], interactive: [{ trigger: 'a.s1/2', groups: [] }] },
    });
    expect(checkTouchTargets(s, 66)).toEqual([expect.objectContaining({ objectId: 'a.s1/2' })]);
    expect(checkTouchTargets({ ...s, timeline: { main: [] } }, 66)).toEqual([]);
  });

  it('verifyProject: touchBlockers escolhe a regra da ampliação (padrão = a do player; "any" = estrito)', () => {
    const s = slide('a.s1', {
      objects: [shape('a.s1/3', { x: 0, y: 0, w: 960, h: 540 }), small({ on: { click: [{ do: 'endShow' }] } })],
    });
    expect(only(verify([s]).issues, 'touch.smallTarget')).toEqual([]);
    expect(only(verify([s], {}, { touchBlockers: 'aboveOrInteractive' }).issues, 'touch.smallTarget')).toEqual([]);
    expect(only(verify([s], {}, { touchBlockers: 'any' }).issues, 'touch.smallTarget')).toHaveLength(1);
  });

  it('padrão do verifyProject: minTouchPx 44 num palco de 640 px → 66 pt', () => {
    const btn = (w: number): Slide =>
      slide('a.s1', {
        objects: [shape('a.s1/3', { x: 0, y: 0, w: 960, h: 540 }), button('a.s1/2', [go('a.s1')], { w, h: w })],
      });
    const strict = { touchBlockers: 'any' as const };
    expect(only(verify([btn(65)], {}, strict).issues, 'touch.smallTarget')).toHaveLength(1);
    expect(only(verify([btn(66)], {}, strict).issues, 'touch.smallTarget')).toHaveLength(0);
    expect(only(verify([btn(65)], {}, { ...strict, minTouchPt: 40 }).issues, 'touch.smallTarget')).toHaveLength(0);
  });
});

describe('privacidade', () => {
  it('alt "C:\\Users\\fulano\\Imagens\\x.png" e "/home/fulano/…" → privacy.localPath (erro, nome mascarado)', () => {
    const { project, sections } = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [
              shape('a.s1/2', { alt: 'C:\\Users\\fulano\\Imagens\\x.png' }),
              shape('a.s1/3', { alt: 'foto em /home/fulano/fotos/x.png' }),
              shape('a.s1/4', { alt: '/Users/fulano/Desktop/x.png' }),
            ],
          }),
        ],
      },
    ]);
    const issues = checkPrivacy(project, sections);
    expect(issues.map((i) => `${i.code}|${i.severity}|${i.objectId}`)).toEqual([
      'privacy.localPath|error|a.s1/2',
      'privacy.localPath|error|a.s1/3',
      'privacy.localPath|error|a.s1/4',
    ]);
    expect(issues[0]?.path).toBe('chapters/a/main.json#$.slides[0].objects[0].alt');
    expect(issues.map((i) => i.message).join(' ')).not.toContain('fulano');
  });

  it('origin.raw (XML guardado) com caminho local → erro; outros caminhos absolutos → aviso', () => {
    const { project, sections } = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            // (o validador do formato já recusa caminho em `origin.file`; `notes` é texto livre)
            notes: 'versão antiga em D:\\Jogos\\jogo.pptm',
            objects: [
              shape('a.s1/2', {
                origin: {
                  shapeId: 2,
                  name: 'x',
                  raw: { 'a:hlinkClick': '<a:hlinkClick r:id="" action="file:///C:/Users/fulano/x.pptm"/>' },
                },
              }),
            ],
          }),
        ],
      },
    ]);
    const issues = checkPrivacy(project, sections);
    expect(issues.map((i) => `${i.severity}|${i.path}`).sort()).toEqual([
      'error|chapters/a/main.json#$.slides[0].objects[0].origin.raw["a:hlinkClick"]',
      'warn|chapters/a/main.json#$.slides[0].notes',
    ]);
  });

  it('nomes e caminhos relativos não são privados; e-mail em notas → privacy.metadata', () => {
    const { project, sections } = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            notes: 'falar com fulano@exemplo.com.br',
            objects: [shape('a.s1/2', { alt: 'Musicas/Trilha7.mp3 — https://exemplo.com/Users/x' })],
          }),
        ],
      },
    ]);
    const issues = checkPrivacy(project, sections);
    expect(issues).toEqual([expect.objectContaining({ code: 'privacy.metadata', slideId: 'a.s1', severity: 'warn' })]);
    expect(issues[0]?.message).not.toContain('fulano');
  });

  it('WSL (/mnt/c/Users/…) e relativo (..\\..\\Users\\…) → erro; sprite@2x.png não é e-mail; URL com /Users/ não é local', () => {
    const { project, sections } = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            notes: 'veja /mnt/c/Users/fulano/Desktop/x.pptm',
            objects: [
              shape('a.s1/2', { alt: '..\\..\\Users\\fulano\\a.png' }),
              shape('a.s1/3', { alt: 'sprite@2x.png e icone@3x.webp' }),
              shape('a.s1/4', { alt: 'https://exemplo.com/Users/fulano/perfil' }),
              shape('a.s1/5', { alt: 'arte de fulano@2x.png, contato fulano@exemplo.com' }),
            ],
          }),
        ],
      },
    ]);
    const issues = checkPrivacy(project, sections);
    expect(issues.map((i) => `${i.code}|${i.severity}|${i.objectId ?? i.path}`).sort()).toEqual([
      'privacy.localPath|error|a.s1/2',
      'privacy.localPath|error|chapters/a/main.json#$.slides[0].notes',
      'privacy.metadata|warn|a.s1/5',
    ]);
    expect(issues.map((i) => i.message).join(' ')).not.toContain('fulano');
  });

  it('project.json também é varrido (assets, import)', () => {
    const b = build([{ id: 'a', slides: [slide('a.s1')] }]);
    const entry = b.project.assets[ASSET];
    if (entry) entry.origin = [{ file: 'C:\\Users\\fulano\\Data\\x.png' }];
    expect(checkPrivacy(b.project, b.sections)).toEqual([
      expect.objectContaining({
        code: 'privacy.localPath',
        severity: 'error',
        path: `project.json#$.assets.${ASSET}.origin[0].file`,
      }),
    ]);
  });
});

describe('font.unlicensed', () => {
  const fonts = (extra: object) => ({ fonts: { substitutions: {}, ...extra } });

  it('substituta proprietária → erro; substituta livre → nada', () => {
    const r = verify(
      [slide('a.s1')],
      fonts({
        substitutions: {
          'Comic Sans MS': { family: 'Comic Sans MS', metricCompatible: true },
          Calibri: { family: 'Carlito', metricCompatible: true },
        },
      }),
    );
    expect(only(r.issues, 'font.unlicensed')).toEqual([
      expect.objectContaining({
        severity: 'error',
        path: 'project.json#$.fonts.substitutions["Comic Sans MS"].family',
      }),
    ]);
  });

  it('face própria proprietária → erro; sem licença → aviso; asset de fonte sem face (.fntdata) → aviso', () => {
    const fontAsset = (id: string, name: string) => ({
      [id]: {
        kind: 'font' as const,
        mime: 'application/octet-stream',
        file: `assets/${id}.fntdata`,
        bytes: 10,
        originalName: name,
        origin: [{ file: 'x.pptm' }],
      },
    });
    const b = build([{ id: 'a', slides: [slide('a.s1')] }]);
    const r = verify([slide('a.s1')], {
      fonts: {
        substitutions: {},
        faces: [
          { family: 'Calibri', asset: '1111111111111111', license: 'proprietária' },
          { family: 'Minha Fonte', asset: '2222222222222222' },
        ],
      },
      assets: {
        ...b.project.assets,
        ...fontAsset('1111111111111111', 'font1.fntdata'),
        ...fontAsset('2222222222222222', 'font2.fntdata'),
        ...fontAsset('3333333333333333', 'font3.fntdata'),
      },
    });
    expect(only(r.issues, 'font.unlicensed').map((i) => `${i.severity}|${i.path}`)).toEqual([
      'error|project.json#$.fonts.faces[0]',
      'warn|project.json#$.fonts.faces[1].license',
      'warn|project.json#$.assets.3333333333333333',
    ]);
  });

  it('com a lista de fontes livres: substituta sem arquivo conhecido → aviso', () => {
    const r = verify(
      [slide('a.s1')],
      fonts({ substitutions: { Foo: { family: 'Fonte Inventada', metricCompatible: false } } }),
      {
        freeFontFamilies: ['Comic Relief', 'Carlito'],
      },
    );
    expect(only(r.issues, 'font.unlicensed')).toEqual([expect.objectContaining({ severity: 'warn' })]);
  });

  it('isProprietaryFont reconhece variantes', () => {
    expect(
      ['Segoe UI Semibold', 'wingdings 3', 'Arial Rounded MT Bold', 'Calibri Light'].every(isProprietaryFont),
    ).toBe(true);
    expect(['Comic Relief', 'Carlito', 'Fira Sans', 'Rubik'].some(isProprietaryFont)).toBe(false);
  });
});

describe('text.overflowRisk', () => {
  const subs = (metricCompatible: boolean) => ({
    fonts: { substitutions: { 'Trebuchet MS': { family: 'Fira Sans', metricCompatible } } },
  });
  // 30 caracteres × 0,49 em × 20 pt ≈ 294 pt por linha numa caixa de 300 × 24 pt: cabe com
  // a Trebuchet MS (1 linha); com a Fira Sans (0,52 em ≈ 312 pt) quebra em 2 linhas e transborda
  const tight = (box: Partial<ShapeObject> = {}): Slide =>
    slide('a.s1', {
      objects: [textBox('a.s1/2', [text([{ text: 'x'.repeat(30), font: 'Trebuchet MS' }])], { w: 300, h: 24, ...box })],
    });

  it('cabia com a autorada e transborda com a substituta de métrica diferente → aviso', () => {
    expect(only(verify([tight()], subs(false)).issues, 'text.overflowRisk')).toEqual([
      expect.objectContaining({ slideId: 'a.s1', objectId: 'a.s1/2', severity: 'warn' }),
    ]);
  });

  it('substituta de mesma métrica, caixa folgada, autofit shape ou sem quebra que cabe → nada', () => {
    expect(only(verify([tight()], subs(true)).issues, 'text.overflowRisk')).toEqual([]);
    expect(only(verify([tight({ h: 60 })], subs(false)).issues, 'text.overflowRisk')).toEqual([]);
    const auto = tight();
    const o = auto.objects[0];
    if (o?.kind === 'shape' && o.text) o.text.autofit = 'shape';
    expect(only(verify([auto], subs(false)).issues, 'text.overflowRisk')).toEqual([]);
  });

  it('sem quebra (wrap: false): linha que passa da largura com a substituta → aviso', () => {
    // 31 caracteres: 304 pt com a Trebuchet MS (cabe com a folga de 5 %), 322 pt com a Fira Sans
    const s = slide('a.s1', {
      objects: [textBox('a.s1/2', [text([{ text: 'x'.repeat(31), font: 'Trebuchet MS' }])], { w: 300, h: 24 })],
    });
    const o = s.objects[0];
    if (o?.kind === 'shape' && o.text) o.text.wrap = false;
    expect(only(verify([s], subs(false)).issues, 'text.overflowRisk')).toHaveLength(1);
  });
});

describe('asset.missing', () => {
  it('asset referenciado fora do manifesto → erro (slide e faixa)', () => {
    const r = verify(
      [slide('a.s1', { background: { type: 'image', image: { asset: 'ffffffffffffffff' }, mode: 'stretch' } })],
      { tracks: [{ id: 'Tema', asset: 'eeeeeeeeeeeeeeee' }] },
    );
    expect(only(r.issues, 'asset.missing').map((i) => `${i.severity}|${i.slideId ?? '-'}`)).toEqual([
      'error|-',
      'error|a.s1',
    ]);
  });

  it('com a lista de arquivos: arquivo do asset ausente no disco → erro', () => {
    const s = slide('a.s1', { background: { type: 'image', image: { asset: ASSET }, mode: 'stretch' } });
    expect(only(verify([s], {}, { files: new Set<string>() }).issues, 'asset.missing')).toHaveLength(1);
    expect(only(verify([s], {}, { files: new Set([`assets/${ASSET}.png`]) }).issues, 'asset.missing')).toHaveLength(0);
  });
});

describe('correções da 2ª revisão (12/10, tarde)', () => {
  const group = (children: SceneObject[], extra: Partial<SceneObject> = {}): SceneObject =>
    ({ id: 'a.s2/4', name: 'g', kind: 'group', x: 0, y: 0, w: 100, h: 100, children, ...extra }) as SceneObject;

  it('expr.crossSlideBase: base CONDICIONAL (visibleWhen no objeto ou num grupo ancestral) também avisa', () => {
    const s1 = slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when: 'visible("a.s2/5")' })])] });
    const cross = (objects: SceneObject[]): VerifyIssue[] =>
      only(verify([s1, slide('a.s2', { objects })]).issues, 'expr.crossSlideBase');
    expect(cross([group([shape('a.s2/5')])])).toEqual([]);
    expect(cross([group([shape('a.s2/5')], { visibleWhen: 'n > 3' })])).toEqual([
      expect.objectContaining({
        slideId: 'a.s1',
        objectId: 'a.s1/2',
        message: expect.stringContaining('base condicional (visibleWhen)'),
      }),
    ]);
    expect(cross([group([shape('a.s2/5', { visibleWhen: 'n > 3' })])])).toHaveLength(1);
    expect(cross([group([shape('a.s2/5')], { hidden: true })])).toEqual([
      expect.objectContaining({ message: expect.stringContaining('base OCULTA') }),
    ]);
    // por identidade: idem
    const byIdentity = slide('a.s1', { objects: [button('a.s1/2', [go('a.s2', { when: 'visible("a:guarda")' })])] });
    const r = verify([
      byIdentity,
      slide('a.s2', { objects: [shape('a.s2/5', { identity: 'a:guarda', visibleWhen: 'n > 3' })] }),
    ]);
    expect(only(r.issues, 'expr.crossSlideBase')).toEqual([
      expect.objectContaining({ message: expect.stringContaining('base condicional (visibleWhen)') }),
    ]);
  });

  it('touch.smallTarget: campo de texto pequeno avisa SEMPRE — o player não amplia o <input> nativo (com ou sem ui)', () => {
    const field = (extra: Partial<SceneObject> = {}): SceneObject =>
      ({
        id: 'a.s1/2',
        name: 'senha',
        kind: 'control',
        x: 300,
        y: 250,
        w: 306,
        h: 35.4,
        control: { type: 'textInput', variable: 'n' },
        ...extra,
      }) as SceneObject;
    // área livre: um alvo de clique do mesmo tamanho seria ampliado; o campo não
    expect(only(verify([slide('a.s1', { objects: [field()] })]).issues, 'touch.smallTarget')).toEqual([
      expect.objectContaining({ objectId: 'a.s1/2', message: expect.stringContaining('campo de texto') }),
    ]);
    const clickable = shape('a.s1/2', { x: 300, y: 250, w: 306, h: 35.4, on: { click: [go('a.s1')] } });
    expect(checkTouchTargets(slide('a.s1', { objects: [clickable] }), 66)).toEqual([]);
    // slide tapAnywhere sem ui: o <input> recebe o toque direto (não passa pelo teste de toque)
    const tap = { onClick: false, tapAnywhere: true };
    expect(checkTouchTargets(slide('a.s1', { advance: tap, objects: [field()] }), 66)).toHaveLength(1);
    // do tamanho mínimo: nada
    expect(checkTouchTargets(slide('a.s1', { objects: [field({ h: 66 })] }), 66)).toEqual([]);
  });

  it('touch.smallTarget: filho de grupo com raster ATIVO não é alvo (o render acerta o grupo); com raster stale é', () => {
    const raster = { asset: ASSET, reason: 'manual' as const };
    const blocker = shape('a.s1/9', { x: 380, y: 240, w: 30, h: 30 });
    const rasterGroup = (r: object): SceneObject =>
      ({
        id: 'a.s1/5',
        name: 'g',
        kind: 'group',
        x: 400,
        y: 260,
        w: 20,
        h: 12,
        raster: r,
        children: [shape('a.s1/6', { x: 0, y: 0, w: 20, h: 12, on: { click: [go('a.s1')] } })],
      }) as SceneObject;
    expect(checkTouchTargets(slide('a.s1', { objects: [rasterGroup(raster), blocker] }), 66)).toEqual([]);
    expect(
      checkTouchTargets(slide('a.s1', { objects: [rasterGroup({ ...raster, stale: true }), blocker] }), 66),
    ).toEqual([expect.objectContaining({ objectId: 'a.s1/6' })]);
  });

  it('privacidade com custo LINEAR: strings de 100 mil caracteres sem espaço não travam a varredura', () => {
    const long = [
      `${'x'.repeat(100_000)}/`,
      `${'x'.repeat(100_000)}@`,
      `a@${'b.'.repeat(50_000)}`,
      'a/Users'.repeat(15_000),
      `https://exemplo.com${'/Users/x'.repeat(12_000)}`,
      `${'x'.repeat(100_000)}@exemplo.com`,
    ];
    const { project, sections } = build([
      { id: 'a', slides: [slide('a.s1', { objects: long.map((alt, i) => shape(`a.s1/${i + 2}`, { alt })) })] },
    ]);
    const t0 = performance.now();
    const issues = checkPrivacy(project, sections);
    const ms = performance.now() - t0;
    expect(issues.map((i) => `${i.code}|${i.objectId}`)).toEqual(['privacy.metadata|a.s1/7']);
    // antes: 20–67 s POR string (regex do e-mail e lookbehind de URL quadráticos); agora poucos ms
    expect(ms).toBeLessThan(300);
  });
});
