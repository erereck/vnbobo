/**
 * F8 — S0 marco 1 (`docs/PLANO_F8.md`, F8.S0; `docs/F8_DESENHO.md` §1; FORMATO §4.4, §5, §7.5, §8, §9, §10.5, §12): os
 * campos ADITIVOS da F8, de uma vez. Este teste PRENDE a tabela do F8_DESENHO §1 (critério (g)): cada linha é um campo
 * (ou valor de enum, ou função) com o ponto de entrada que o valida e um caso positivo; os negativos de cada regra
 * (critério (c)); a compatibilidade (critérios (b) e (d): o de antes valida igual, sem guarda nova); os percursos
 * (critério (e): `forEachProjectReference`/`remapProjectIds`, `forEachReference`/`remapIds`, `collectAssetIds`); o
 * retrato explícito no resolvedor; as regras compartilhadas (`lastChapterEndOf`, contraste do tema…).
 *
 * Tudo SINTÉTICO: a fixture `fixtures/f8` (ANA, CAIO, `cap1`/`abertura`/`parque` — os exemplos do F8_DESENHO).
 */
import { describe, expect, it } from 'vitest';
import {
  checkExpr,
  checkProjectIntegrity,
  contextFromRecord,
  evalExpr,
  F6_FUNCTIONS,
  forEachExprSite,
  GAME_FUNCTIONS,
  remapIds,
  rewriteExprSites,
  TRIGGER_FORBIDDEN_FUNCTIONS,
  collectAssetIds,
  contrastRatio,
  DEFAULT_MIN_BOX_OPACITY,
  ENGINE_ACCEPT,
  forEachProjectReference,
  forEachReference,
  INTEGRITY_CODES,
  lastChapterEndOf,
  MAX_SAVE_SLOTS,
  minBoxOpacityOf,
  passageSectionKey,
  playerSettingsAssetIds,
  remapProjectIds,
  resolveSlide,
  SAVE_FORMAT_VERSION,
  PROFILE_FORMAT_VERSION,
  sensitiveOptionOf,
  themeContrastIssues,
  themeUnknownFonts,
  validateBuildManifest,
  validatePlayerProfile,
  validateProject,
  validateSave,
  validateSectionFile,
  validateSlide,
  valueFitsVariableType,
  type BuildManifest,
  type Issue,
  type PlayerProfile,
  type PlayerTheme,
  type Project,
  type SaveData,
  type SectionFile,
  type Slide,
  type ValidationOptions,
  type ValidationResult,
} from '../src/index.ts';
import { loadF8, loadLogic, loadMinimal, loadVn } from './fixture.ts';

type Json = Record<string, unknown>;
const PNG = 'b0bddbff73a4d537';

const errorsOf = (r: ValidationResult<unknown>): string[] =>
  r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.message}`);
const warningsOf = (r: ValidationResult<unknown>): string[] => r.warnings.map((w) => `${w.path}: ${w.message}`);

function f8(): { project: Project; sections: SectionFile[]; save: SaveData; profile: PlayerProfile } {
  const x = loadF8();
  return {
    project: x.project as Project,
    sections: x.sections as SectionFile[],
    save: x.save as SaveData,
    profile: x.profile as PlayerProfile,
  };
}

function minimal(): { project: Project; section: SectionFile } {
  const x = loadMinimal();
  return { project: x.project as Project, section: x.section as SectionFile };
}

const slideOf = (sections: SectionFile[], id: string): Slide => {
  for (const s of sections) for (const sl of s.slides) if (sl.id === id) return sl;
  throw new Error(`slide ${id} não está na fixture`);
};

/** Save mínimo de ANTES da F8 (a forma da F0). */
function oldSave(): SaveData {
  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId: 'minimal',
    slotId: '3',
    timestamp: '2026-10-12T10:00:00.000Z',
    slideId: 'demo.s257',
    vars: { money: 50 },
    world: { objects: {}, identities: {} },
    callStack: [{ returnTo: 'demo.s256', callee: 'demo.s257' }],
    history: ['demo.s256', 'demo.s257'],
    bgm: null,
    playtimeMs: 1000,
  };
}

/** Perfil mínimo de ANTES da F8. */
function oldProfile(): PlayerProfile {
  return {
    formatVersion: PROFILE_FORMAT_VERSION,
    projectId: 'minimal',
    prefs: { typewriterSpeed: 1, reduceFlashes: true, textScale: 1.25, skipUnread: false },
    flags: { visto: true },
    completedChapters: ['demo'],
    seen: ['demo.s256'],
  };
}

// ---------------------------------------------------------------------------------------------------------------
// A tabela do F8_DESENHO §1 — uma linha por campo/valor/função, com um caso positivo no ponto de entrada certo
// ---------------------------------------------------------------------------------------------------------------

interface Row {
  /** O campo como a tabela do F8_DESENHO o escreve. */
  field: string;
  /** A tarefa consumidora (coluna "Tarefa"). */
  task: string;
  /** Um caso positivo: devolve o resultado da validação no ponto de entrada do campo. */
  accept: () => ValidationResult<unknown>;
}

function withProject(mut: (p: Project) => void): ValidationResult<unknown> {
  const { project } = minimal();
  mut(project);
  return validateProject(project);
}
function withSlide(mut: (s: Slide) => void): ValidationResult<unknown> {
  const { section } = minimal();
  // o slide da fixture com linha do tempo (o efeito de entrada por letra)
  const s = section.slides.find((x) => x.timeline) as Slide;
  mut(s);
  return validateSlide(s);
}
function withSave(mut: (s: SaveData) => void): ValidationResult<unknown> {
  const s = oldSave();
  mut(s);
  return validateSave(s);
}
function withProfile(mut: (p: PlayerProfile) => void): ValidationResult<unknown> {
  const p = oldProfile();
  mut(p);
  return validatePlayerProfile(p);
}
function manifest(extra: Partial<BuildManifest> = {}): BuildManifest {
  return {
    format: 'novelo-build/1',
    projectId: 'minimal',
    builtAt: '2026-10-25T00:00:00.000Z',
    engineVersion: '0.0.0',
    images: {},
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections: {},
    chunkSlides: 50,
    tables: {},
    totalBytes: 0,
    ...extra,
  };
}

const passage = { section: 'demo/main', visits: { 'demo.s257': 2 }, chosen: { 'demo.s257': 'demo.s257/3' } };
const theme = (): PlayerTheme => structuredClone(f8().project.player.theme as PlayerTheme);

/** A tabela (ordem do F8_DESENHO §1). */
const ROWS: Row[] = [
  { field: 'Project.titleSlide', task: 'F8.04', accept: () => withProject((p) => (p.titleSlide = p.start)) },
  {
    field: 'PlayerSettings.lastChapterEnd',
    task: 'F8.04',
    accept: () => withProject((p) => (p.player.lastChapterEnd = 'start')),
  },
  {
    field: "MenuAction.menu + 'quit' | 'backlog'",
    task: 'F8.04',
    accept: () =>
      withSlide(
        (s) =>
          (s.onEnter = [
            { do: 'menu', menu: 'backlog' },
            { do: 'menu', menu: 'quit' },
          ]),
      ),
  },
  {
    field: 'função hasSave() (game, profile)',
    task: 'F8.04',
    accept: () =>
      withProject((p) => ((p.chapters[0] as Project['chapters'][0]).unlockWhen = 'hasSave() || completed("demo")')),
  },
  { field: 'PlayerSettings.theme', task: 'F8.05', accept: () => withProject((p) => (p.player.theme = theme())) },
  {
    field: 'SAVE_SLOT_RE 1..99; player.saveSlots ≤ 99',
    task: 'F8.06',
    accept: () => withProject((p) => (p.player.saveSlots = MAX_SAVE_SLOTS)),
  },
  { field: 'SaveData.thumb', task: 'F8.06', accept: () => withSave((s) => (s.thumb = PNG)) },
  {
    field: 'BuildManifest.thumbs',
    task: 'F8.06',
    accept: () =>
      validateBuildManifest(
        manifest({
          thumbs: { [PNG]: { file: `media/${PNG}-thumb.webp`, mime: 'image/webp', bytes: 900, w: 320, h: 180 } },
        }),
      ),
  },
  {
    field: 'PlayerPrefs.boxOpacity/highContrast/fullscreen/reduceMotion/reduceShake/vibrate',
    task: 'F8.07',
    accept: () =>
      withProfile(
        (p) =>
          (p.prefs = {
            ...p.prefs,
            boxOpacity: 0.75,
            highContrast: true,
            fullscreen: true,
            reduceMotion: true,
            reduceShake: true,
            vibrate: true,
          }),
      ),
  },
  {
    field: 'PlayerSettings.minBoxOpacity/options/autoFitSpeech/idleHintMs',
    task: 'F8.07',
    accept: () =>
      withProject((p) => {
        p.player.minBoxOpacity = 0.7;
        p.player.options = [{ id: 'reduzir_intensidade', label: 'Reduzir intensidade', default: false }];
        p.player.autoFitSpeech = true;
        p.player.idleHintMs = 3000;
      }),
  },
  {
    field: 'Effect.intensity',
    task: 'F8.07',
    accept: () =>
      withSlide((s) => {
        const e = s.timeline?.main[0]?.effects[0];
        if (!e) throw new Error('a fixture minimal tem um slide com efeito');
        e.intensity = 'shake';
      }),
  },
  {
    field: 'Slide.autoStop/autoHoldMs',
    task: 'F8.07',
    accept: () =>
      withSlide((s) => {
        s.autoStop = true;
        s.autoHoldMs = 1200;
      }),
  },
  {
    field: "StartChapterAction.mode + 'replay'; at; set",
    task: 'F8.09',
    accept: () =>
      withSlide(
        (s) =>
          (s.onEnter = [{ do: 'startChapter', chapter: 'demo', mode: 'replay', at: 'demo.s257', set: { money: 10 } }]),
      ),
  },
  {
    field: 'Chapter.lockedTitle',
    task: 'F8.09',
    accept: () => withProject((p) => ((p.chapters[0] as Project['chapters'][0]).lockedTitle = 'Capítulo 1')),
  },
  {
    field: "VariableDef.scope + 'section'; VariableDef.section",
    task: 'F8.14',
    accept: () =>
      withProject((p) =>
        p.variables.push({
          name: 'tentativas',
          type: 'number',
          initial: 0,
          scope: 'section',
          chapter: 'demo',
          section: 'main',
        }),
      ),
  },
  {
    field: 'funções here(slide), times(slide), chosen(slide) (game, trigger)',
    task: 'F8.14',
    accept: () =>
      withSlide((s) => {
        s.showWhen = 'here("demo.s256") || times("demo.s256") > 1';
        s.onEnter = [{ do: 'if', cond: 'chosen("demo.s256") == "demo.s256/2"', then: [] }];
      }),
  },
  {
    field: 'SaveData.passage; CallFrame.passage',
    task: 'F8.14',
    accept: () =>
      withSave((s) => {
        s.passage = passage;
        (s.callStack[0] as SaveData['callStack'][0]).passage = passage;
      }),
  },
  {
    field: 'função embutida join(lista, separador)',
    task: 'S0',
    accept: () => withSlide((s) => (s.onEnter = [{ do: 'message', text: 'Conchas: {join(["a", "b"], ", ")}' }])),
  },
  {
    field: 'DialogueLine.portrait',
    task: 'F8.03a',
    accept: () =>
      validateSlide({
        ...slideOf(f8().sections, 'cap1.s2'),
        line: { speaker: 'caio', portrait: PNG, runs: [{ text: 'x' }] },
      }),
  },
  {
    field: 'ImageObject.sensitive; Chapter.contentWarning',
    task: 'F8.15',
    accept: () => validateSlide(slideOf(f8().sections, 'cap1.s3')),
  },
  {
    field: 'PlayerPrefs.contentWarnings',
    task: 'F8.15',
    accept: () => withProfile((p) => (p.prefs = { ...p.prefs, contentWarnings: false })),
  },
  { field: 'PlayerProfile.warningsSeen', task: 'F8.15', accept: () => withProfile((p) => (p.warningsSeen = ['demo'])) },
  {
    field: 'BuildManifest.engine',
    task: 'F8.01',
    accept: () =>
      validateBuildManifest(manifest({ engine: { version: '0.0.0', commit: 'a'.repeat(40), dirty: true } })),
  },
];

describe('F8 — a tabela do F8_DESENHO §1 (S0 marco 1)', () => {
  it('prende a lista (ordem da tabela; mudou a tabela = muda aqui e no FORMATO)', () => {
    expect(ROWS.map((r) => `${r.field} (${r.task})`)).toEqual([
      'Project.titleSlide (F8.04)',
      'PlayerSettings.lastChapterEnd (F8.04)',
      "MenuAction.menu + 'quit' | 'backlog' (F8.04)",
      'função hasSave() (game, profile) (F8.04)',
      'PlayerSettings.theme (F8.05)',
      'SAVE_SLOT_RE 1..99; player.saveSlots ≤ 99 (F8.06)',
      'SaveData.thumb (F8.06)',
      'BuildManifest.thumbs (F8.06)',
      'PlayerPrefs.boxOpacity/highContrast/fullscreen/reduceMotion/reduceShake/vibrate (F8.07)',
      'PlayerSettings.minBoxOpacity/options/autoFitSpeech/idleHintMs (F8.07)',
      'Effect.intensity (F8.07)',
      'Slide.autoStop/autoHoldMs (F8.07)',
      "StartChapterAction.mode + 'replay'; at; set (F8.09)",
      'Chapter.lockedTitle (F8.09)',
      "VariableDef.scope + 'section'; VariableDef.section (F8.14)",
      'funções here(slide), times(slide), chosen(slide) (game, trigger) (F8.14)',
      'SaveData.passage; CallFrame.passage (F8.14)',
      'função embutida join(lista, separador) (S0)',
      'DialogueLine.portrait (F8.03a)',
      'ImageObject.sensitive; Chapter.contentWarning (F8.15)',
      'PlayerPrefs.contentWarnings (F8.15)',
      'PlayerProfile.warningsSeen (F8.15)',
      'BuildManifest.engine (F8.01)',
    ]);
  });

  it.each(ROWS.map((r) => [r.field, r] as const))('%s: aceito, sem erro nem aviso', (_name, row) => {
    const r = row.accept();
    expect(errorsOf(r)).toEqual([]);
    expect(warningsOf(r)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A fixture f8
// ---------------------------------------------------------------------------------------------------------------

describe('F8 — fixture f8 (critério (c): valida com 0 erro)', () => {
  it('projeto, seções, save e perfil: 0 erro e 0 aviso; integridade: 0 problema', () => {
    const { project, sections, save, profile } = f8();
    const p = validateProject(project, ENGINE_ACCEPT);
    expect(errorsOf(p)).toEqual([]);
    expect(warningsOf(p)).toEqual([]);
    for (const s of sections) {
      const r = validateSectionFile(s, ENGINE_ACCEPT);
      expect(errorsOf(r), `${s.chapter}/${s.section}`).toEqual([]);
      expect(warningsOf(r), `${s.chapter}/${s.section}`).toEqual([]);
    }
    expect(checkProjectIntegrity(project, sections, { fontFamilies: ['Nunito', 'Gelasio'] })).toEqual([]);
    const sv = validateSave(save);
    expect(errorsOf(sv)).toEqual([]);
    expect(warningsOf(sv)).toEqual([]);
    const pf = validatePlayerProfile(profile);
    expect(errorsOf(pf)).toEqual([]);
    expect(warningsOf(pf)).toEqual([]);
  });

  it('critério (d): um save com `passage` e `thumb` valida (no slot 24, na pilha e no checkpoint)', () => {
    const { save } = f8();
    expect(save.slotId).toBe('24');
    expect(save.thumb).toBe(PNG);
    expect(save.passage?.section).toBe(passageSectionKey('cap1', 'parque'));
    expect(save.callStack[0]?.passage).toEqual(save.passage);
    expect(save.checkpoint?.passage).toEqual(save.passage);
    expect(validateSave(save).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Compatibilidade: o de antes continua válido e igual; nenhuma guarda nova
// ---------------------------------------------------------------------------------------------------------------

describe('F8 — compatibilidade (critérios (b) e (d))', () => {
  it('as fixtures de antes (minimal, vn, logic) validam com 0 erro e 0 aviso e a integridade igual (vazia)', () => {
    const m = minimal();
    const v = loadVn() as { project: Project; section: SectionFile };
    const l = loadLogic() as { project: Project; sections: SectionFile[] };
    for (const [name, project, sections] of [
      ['minimal', m.project, [m.section]],
      ['vn', v.project, [v.section]],
      ['logic', l.project, l.sections],
    ] as const) {
      const r = validateProject(project);
      expect(errorsOf(r), name).toEqual([]);
      expect(warningsOf(r), name).toEqual([]);
      for (const s of sections) expect(validateSectionFile(s).ok, name).toBe(true);
      expect(checkProjectIntegrity(project, [...sections]), name).toEqual([]);
    }
  });

  it('saves e perfis de antes da F8 carregam (slots 1..9, quick, auto) — sem passagem, sem miniatura', () => {
    for (const slot of ['1', '9', 'quick', 'auto', 'auto:demo']) {
      const r = withSave((s) => (s.slotId = slot));
      expect(errorsOf(r), slot).toEqual([]);
    }
    expect(errorsOf(validatePlayerProfile(oldProfile()))).toEqual([]);
    expect(oldSave().passage).toBeUndefined();
  });

  it('nenhuma guarda nova: os campos da F8 são aceitos com e sem as guardas da F5/F6 ligadas', () => {
    const both: ValidationOptions = { f5: 'refuse', f6: 'refuse' };
    const { project } = minimal();
    project.titleSlide = project.start;
    project.player = { ...project.player, ...f8().project.player };
    (project.chapters[0] as Project['chapters'][0]).lockedTitle = 'Capítulo 1';
    for (const opts of [undefined, ENGINE_ACCEPT, both]) expect(errorsOf(validateProject(project, opts))).toEqual([]);
    // um slide com os campos da F8 que não são da F5 (`autoStop`, `intensity`, `sensitive`)
    const s = structuredClone(slideOf(f8().sections, 'cap1.s3'));
    s.autoStop = true;
    for (const opts of [undefined, ENGINE_ACCEPT, both]) expect(errorsOf(validateSlide(s, opts))).toEqual([]);
    expect(Object.keys(ENGINE_ACCEPT).sort()).toEqual(['f5', 'f6']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Negativos (critério (c)): uma recusa por regra, com a mensagem
// ---------------------------------------------------------------------------------------------------------------

describe('F8 — negativos (um por regra)', () => {
  it('faixas: saveSlots > 99, minBoxOpacity/boxOpacity fora de 0..1, raio > 64, autoHoldMs/idleHintMs < 0', () => {
    expect(errorsOf(withProject((p) => (p.player.saveSlots = 100))).join()).toMatch(/100 > máximo 99/);
    expect(errorsOf(withProject((p) => (p.player.minBoxOpacity = 1.2))).join()).toMatch(/minBoxOpacity.*> máximo 1/);
    expect(errorsOf(withProject((p) => (p.player.idleHintMs = -1))).join()).toMatch(/idleHintMs.*< mínimo 0/);
    expect(
      errorsOf(
        withProject((p) => {
          const t = theme();
          t.radius = 65;
          p.player.theme = t;
        }),
      ).join(),
    ).toMatch(/radius.*> máximo 64/);
    expect(errorsOf(withProfile((p) => (p.prefs = { boxOpacity: -0.1 }))).join()).toMatch(/boxOpacity.*< mínimo 0/);
    expect(errorsOf(withSlide((s) => (s.autoHoldMs = -5))).join()).toMatch(/autoHoldMs.*< mínimo 0/);
    expect(errorsOf(withSlide((s) => ((s as unknown as Json).autoStop = 'sim'))).join()).toMatch(/autoStop.*booleano/);
  });

  it('enums novos: lastChapterEnd e intensity só com os valores da tabela', () => {
    expect(errorsOf(withProject((p) => ((p.player as unknown as Json).lastChapterEnd = 'menu'))).join()).toMatch(
      /lastChapterEnd: esperado "title" \| "start"/,
    );
    expect(
      errorsOf(
        withSlide((s) => {
          const e = s.timeline?.main[0]?.effects[0] as unknown as Json;
          e.intensity = 'loud';
        }),
      ).join(),
    ).toMatch(/intensity: esperado "shake" \| "flash" \| "motion"/);
  });

  it('slots: "0", "01" e "100" recusados; "10".."99" aceitos', () => {
    expect(errorsOf(withSave((s) => (s.slotId = '10')))).toEqual([]);
    expect(errorsOf(withSave((s) => (s.slotId = '99')))).toEqual([]);
    for (const bad of ['0', '01', '100'])
      expect(errorsOf(withSave((s) => (s.slotId = bad))).join(), bad).toMatch(/slot de save/);
  });

  it('titleSlide: slide inexistente = erro; fora de capítulo launcher = aviso title.notLauncher (com código)', () => {
    const { project, sections } = f8();
    project.titleSlide = 'menu.s99';
    expect(checkProjectIntegrity(project, sections)).toEqual([
      { path: '$.titleSlide', message: 'slide do título desenhado inexistente: menu.s99', severity: 'error' },
    ]);
    project.titleSlide = 'cap1.s1';
    const issues = checkProjectIntegrity(project, sections);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ path: '$.titleSlide', severity: 'warning', code: 'title.notLauncher' });
    expect(issues[0]?.message).toMatch(/cap1, que não é "launcher"/);
  });

  it('variável de seção: sem section, section em outro escopo, seção inexistente no capítulo', () => {
    const add = (v: Json) => withProject((p) => p.variables.push(v as unknown as Project['variables'][0]));
    expect(errorsOf(add({ name: 't', type: 'number', initial: 0, scope: 'section', chapter: 'demo' })).join()).toMatch(
      /scope "section" precisa de "chapter" e "section"/,
    );
    expect(errorsOf(add({ name: 't', type: 'number', initial: 0, scope: 'section', section: 'main' })).join()).toMatch(
      /scope "section" precisa de "chapter" e "section"/,
    );
    expect(
      errorsOf(
        add({ name: 't', type: 'number', initial: 0, scope: 'chapter', chapter: 'demo', section: 'main' }),
      ).join(),
    ).toMatch(/scope "chapter" não tem "section"/);
    const { project, sections } = f8();
    (project.variables[3] as Project['variables'][0]).section = 'praia';
    expect(checkProjectIntegrity(project, sections)).toEqual([
      { path: '$.variables[3].section', message: 'seção inexistente no capítulo cap1: praia', severity: 'error' },
    ]);
  });

  it('opções do jogo: id repetido e duas "sensitive" recusados', () => {
    const opt = (id: string, sensitive = false) => ({
      id,
      label: id,
      default: false,
      ...(sensitive ? { role: 'sensitive' as const } : {}),
    });
    expect(errorsOf(withProject((p) => (p.player.options = [opt('a'), opt('a')]))).join()).toMatch(
      /opção do jogo repetida: a/,
    );
    expect(errorsOf(withProject((p) => (p.player.options = [opt('a', true), opt('b', true)]))).join()).toMatch(
      /no máximo uma opção do jogo com role "sensitive"/,
    );
  });

  it('save e perfil: passagem malformada, visitas < 1, warningsSeen repetido', () => {
    expect(errorsOf(withSave((s) => (s.passage = { ...passage, section: 'demo' }))).join()).toMatch(
      /<capítulo>\/<seção> inválido/,
    );
    expect(errorsOf(withSave((s) => (s.passage = { ...passage, visits: { 'demo.s257': 0 } }))).join()).toMatch(
      /entradas 0 < mínimo 1/,
    );
    expect(errorsOf(withSave((s) => (s.passage = { ...passage, chosen: { 'demo.s257': 'x' } }))).join()).toMatch(
      /ID de objeto inválido/,
    );
    expect(errorsOf(withProfile((p) => (p.warningsSeen = ['demo', 'demo']))).join()).toMatch(
      /capítulo repetido em warningsSeen/,
    );
    expect(errorsOf(withSave((s) => (s.thumb = 'nao-e-asset'))).join()).toMatch(/ID de asset/);
  });

  it('build: commit que não tem 40 hex e miniatura com caminho absoluto recusados', () => {
    expect(errorsOf(validateBuildManifest(manifest({ engine: { version: '1', commit: 'abc' } }))).join()).toMatch(
      /commit \(40 hex minúsculos\) inválido/,
    );
    expect(
      errorsOf(
        validateBuildManifest(manifest({ thumbs: { [PNG]: { file: 'C:/x.webp', mime: 'image/webp', bytes: 1 } } })),
      ).join(),
    ).toMatch(/caminho relativo/);
  });

  it('retrato da fala e alternativa sensível: imagem que não existe ou que não é imagem', () => {
    const { project, sections } = f8();
    project.assets['00000000000000aa'] = {
      kind: 'audio',
      mime: 'audio/mpeg',
      file: 'assets/00000000000000aa.mp3',
      bytes: 10,
      originalName: 'som.mp3',
      origin: [],
    };
    const s2 = slideOf(sections, 'cap1.s2');
    (s2.line as NonNullable<Slide['line']>).portrait = '00000000000000aa';
    const img = slideOf(sections, 'cap1.s3').objects[0] as Extract<Slide['objects'][0], { kind: 'image' }>;
    img.sensitive = { alt: '00000000000000bb' };
    expect(checkProjectIntegrity(project, sections).map((i) => `${i.severity} ${i.path}: ${i.message}`)).toEqual([
      'error slide cap1.s2.line.portrait: retrato da fala: o asset 00000000000000aa não é imagem (audio)',
      'error slide cap1.s3: asset inexistente: 00000000000000bb',
    ]);
  });

  it('tema: imagem inexistente/que não é imagem = erro; pouco contraste = aviso theme.lowContrast; família fora = aviso theme.font', () => {
    const { project, sections } = f8();
    const t = project.player.theme as PlayerTheme;
    t.images = { ...t.images, slotFrame: '00000000000000cc' };
    t.colors = { ...t.colors, textMuted: '#2A3A4A' };
    t.fonts = { ...t.fonts, ui: 'Comic Sans MS' };
    const issues = checkProjectIntegrity(project, sections, { fontFamilies: ['Nunito', 'Gelasio'] });
    expect(issues.filter((i) => i.severity === 'error').map((i) => i.message)).toEqual([
      'tema: asset inexistente 00000000000000cc',
    ]);
    const warn = issues.filter((i) => i.severity === 'warning');
    expect(warn.map((i) => i.code)).toEqual([
      'theme.lowContrast',
      'theme.lowContrast',
      'theme.lowContrast',
      'theme.font',
    ]);
    expect(warn[0]?.message).toMatch(/^tema: textMuted sobre bg com contraste [\d.]+:1 \(abaixo de 4,5:1\)$/);
    expect(warn[3]).toMatchObject({ path: '$.player.theme.fonts.ui' });
    // sem a lista de famílias, a família não é conferida (o formato não depende das fontes)
    expect(checkProjectIntegrity(project, sections).filter((i) => i.code === 'theme.font')).toEqual([]);
    // os códigos com título e ajuda
    expect(Object.keys(INTEGRITY_CODES).sort()).toEqual(['theme.font', 'theme.lowContrast', 'title.notLauncher']);
  });
});

describe('F8 — negativos da janela (menus, revisita, funções, join)', () => {
  it('menu e startChapter: valor fora do enum; at/set sem replay', () => {
    expect(errorsOf(withSlide((s) => (s.onEnter = [{ do: 'menu', menu: 'xyz' } as never]))).join()).toMatch(
      /menu: esperado .*"backlog" \| "quit", veio "xyz"/,
    );
    expect(
      errorsOf(withSlide((s) => (s.onEnter = [{ do: 'startChapter', chapter: 'demo', mode: 'xyz' } as never]))).join(),
    ).toMatch(/mode: esperado "start" \| "continue" \| "replay"/);
    expect(
      errorsOf(
        withSlide((s) => (s.onEnter = [{ do: 'startChapter', chapter: 'demo', mode: 'start', at: 'demo.s257' }])),
      ).join(),
    ).toMatch(/"at" e "set" só valem com mode "replay"/);
    expect(
      errorsOf(
        withSlide((s) => (s.onEnter = [{ do: 'startChapter', chapter: 'demo', mode: 'continue', set: {} }])),
      ).join(),
    ).toMatch(/"at" e "set" só valem com mode "replay"/);
  });

  it('integridade da revisita: at inexistente, at de outro capítulo, set com variável não declarada e com tipo errado', () => {
    const { project, sections } = f8();
    const button = slideOf(sections, 'menu.s1').objects.find((o) => o.id === 'menu.s1/6');
    const action = button?.on?.click?.[0] as Extract<Slide['onEnter'] & object, unknown[]>[number] & Json;
    expect(action).toMatchObject({ do: 'startChapter', mode: 'replay' });
    const run = (mut: () => void): string[] => {
      const keep = structuredClone(action);
      mut();
      const out = checkProjectIntegrity(project, sections).map((i) => `${i.severity}: ${i.message}`);
      Object.assign(action, keep);
      for (const k of Object.keys(action)) if (!(k in keep)) delete action[k];
      return out;
    };
    expect(run(() => (action.at = 'cap1.s99'))).toEqual(['error: slide inexistente: cap1.s99']);
    expect(run(() => (action.at = 'cap2.s1'))).toEqual([
      'error: startChapter "at": o slide cap2.s1 não é do capítulo cap1',
    ]);
    expect(run(() => (action.set = { nao_declarada: 1 }))).toEqual([
      'error: startChapter "set": variável não declarada: nao_declarada',
    ]);
    expect(run(() => (action.set = { simpatia: 'xyz' }))).toEqual([
      'error: startChapter "set": o valor de "simpatia" não combina com o tipo number',
    ]);
    expect(checkProjectIntegrity(project, sections)).toEqual([]);
  });

  it('funções: aridade errada e contexto errado recusados com a mensagem', () => {
    expect(checkExpr('join(conchas)', 'game')).toBe('join: esperado 2 argumento(s), veio 1');
    expect(checkExpr('here()', 'game')).toBe('here: esperado 1 argumento(s), veio 0');
    expect(checkExpr('times("a.s1", 2)', 'game')).toBe('times: esperado 1 argumento(s), veio 2');
    expect(checkExpr('hasSave(1)', 'game')).toBe('hasSave: esperado 0 argumento(s), veio 1');
    expect(checkExpr('hasSave()', 'profile')).toBeNull();
    expect(checkExpr('here("a.s1")', 'profile')).toMatch(/função desconhecida neste contexto \(profile\): here/);
    expect(checkExpr('chosen("a.s1") == null', 'trigger')).toBeNull();
    expect(checkExpr('join(["a"], "-")', 'anim')).toBeNull();
    // a passagem e o índice de saves não são da F6 nem proibidos nas regras
    expect(F6_FUNCTIONS).toEqual(['slideTime']);
    expect(TRIGGER_FORBIDDEN_FUNCTIONS).toEqual(['slideTime', 'rand']);
    expect(GAME_FUNCTIONS.filter((f) => f.contexts.includes('profile')).map((f) => f.name)).toEqual([
      'completed',
      'flag',
      'hasSave',
    ]);
  });

  it('join: itens como texto com o separador; lista vazia = ""; tipos errados = erro de avaliação', () => {
    const ctx = contextFromRecord({ conchas: ['lisa', 'espiral'], vazia: [] });
    expect(evalExpr('join(conchas, ", ")', ctx)).toBe('lisa, espiral');
    expect(evalExpr('join(["a", 1, true, 0.5], "-")', ctx)).toBe('a-1-true-0.5');
    expect(evalExpr('join(vazia, ", ")', ctx)).toBe('');
    expect(() => evalExpr('join("abc", ", ")', ctx)).toThrow(/join: esperado lista, veio texto/);
    expect(() => evalExpr('join(conchas, 1)', ctx)).toThrow(/join: esperado texto, veio número/);
  });

  it('forEachReference/remapIds visitam startChapter.at', () => {
    const s = structuredClone(slideOf(f8().sections, 'menu.s1'));
    const refs: string[] = [];
    forEachReference(s, (r) => {
      if (!r.definition && r.kind === 'slide') refs.push(`${r.where}=${r.id}`);
    });
    expect(refs).toEqual(['object.click>startChapter=cap1.s5']);
    const moved = remapIds(s, { slides: new Map([['cap1.s5', 'cap1.s7']]) });
    const at = (sl: Slide) =>
      (sl.objects.find((o) => o.id === 'menu.s1/6')?.on?.click?.[0] as { at?: string } | undefined)?.at;
    expect(at(moved)).toBe('cap1.s7');
    expect(at(s)).toBe('cap1.s5');
  });

  it('forEachExprSite/rewriteExprSites: as chaves de startChapter.set são nomes de variável (escrita); renomear troca a chave', () => {
    const s = structuredClone(slideOf(f8().sections, 'menu.s1'));
    const names: string[] = [];
    forEachExprSite(s, (src, kind, site) => {
      if (kind === 'varName') names.push(`${site.where}=${src} (${site.access})`);
    });
    expect(names).toEqual(['object.click>startChapter.set=simpatia (write)']);
    expect(
      rewriteExprSites(s, (src, kind) => (kind === 'varName' && src === 'simpatia' ? 'simpatia_nova' : undefined)),
    ).toBe(1);
    const set = (s.objects.find((o) => o.id === 'menu.s1/6')?.on?.click?.[0] as { set?: Record<string, unknown> }).set;
    expect(set).toEqual({ simpatia_nova: 2 });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Percursos (critério (e)) e o resolvedor
// ---------------------------------------------------------------------------------------------------------------

describe('F8 — percursos e resolvedor', () => {
  it('forEachProjectReference visita titleSlide; remapProjectIds troca', () => {
    const { project } = f8();
    const refs: string[] = [];
    forEachProjectReference(project, (r) => refs.push(`${r.where}=${r.id}`));
    expect(refs).toContain('project.titleSlide=menu.s1');
    const moved = remapProjectIds(project, { slides: new Map([['menu.s1', 'menu.s9']]) });
    expect(moved.titleSlide).toBe('menu.s9');
    expect(project.titleSlide).toBe('menu.s1');
  });

  it('collectAssetIds conta o retrato explícito e a alternativa sensível; as configurações contam as imagens do tema', () => {
    const extra = '00000000000000dd';
    const s2 = structuredClone(slideOf(f8().sections, 'cap1.s2'));
    (s2.line as NonNullable<Slide['line']>).portrait = extra;
    expect([...collectAssetIds(s2)]).toEqual([extra]);
    (s2.line as NonNullable<Slide['line']>).portrait = null;
    expect([...collectAssetIds(s2)]).toEqual([]);
    const s3 = structuredClone(slideOf(f8().sections, 'cap1.s3'));
    (s3.objects[0] as Extract<Slide['objects'][0], { kind: 'image' }>).sensitive = { alt: extra };
    expect(collectAssetIds(s3).has(extra)).toBe(true);
    const t = theme();
    t.images = {
      panel: 'aaaaaaaaaaaaaaaa',
      button: { normal: 'bbbbbbbbbbbbbbbb' },
      icons: { save: 'cccccccccccccccc' },
    };
    expect(playerSettingsAssetIds({ theme: t })).toEqual(['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc']);
    expect(playerSettingsAssetIds({})).toEqual([]);
  });

  it('o retrato da placa: null esconde a vaga mesmo com falante; um asset vence a expressão', () => {
    const { project, sections } = f8();
    const lookup = (id: string) => {
      for (const s of sections) for (const sl of s.slides) if (sl.id === id) return sl;
      return undefined;
    };
    const s1 = resolveSlide(project, 'cap1.s1', lookup);
    expect(s1.line?.speaker).toBe('ana');
    expect(s1.line?.portrait).toBeUndefined();
    const left = s1.slide.objects.find((o) => o.id === 'layout:fala/4');
    expect(left?.hidden).toBe(true);
    const s2 = resolveSlide(project, 'cap1.s2', lookup);
    expect(s2.line?.portrait).toBe(PNG);
    const right = s2.slide.objects.find((o) => o.id === 'layout:fala/5');
    expect(right?.hidden).toBeUndefined();
    // sem o campo: o retrato pela expressão, como antes
    const s = resolveSlide(project, 'cap2.s1', lookup);
    expect(s.line?.portrait).toBe(PNG);
    // `autoStop`/`autoHoldMs` passam ao slide resolvido (são do PRÓPRIO slide)
    expect(s1.slide.autoStop).toBe(true);
    expect(s2.slide.autoHoldMs).toBe(1500);
    expect(s2.slide.autoStop).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Regras compartilhadas
// ---------------------------------------------------------------------------------------------------------------

describe('F8 — regras compartilhadas (settings.ts, color.ts)', () => {
  it('lastChapterEndOf: o campo vence; ausente = start com import, title sem', () => {
    const imported = { import: { profile: 'generic', importerVersion: '1', sources: [] } };
    const p = (lastChapterEnd?: 'title' | 'start', withImport = false) =>
      ({
        player: lastChapterEnd ? { lastChapterEnd } : {},
        ...(withImport ? imported : {}),
      }) as unknown as Pick<Project, 'player' | 'import'>;
    expect(lastChapterEndOf(p())).toBe('title');
    expect(lastChapterEndOf(p(undefined, true))).toBe('start');
    expect(lastChapterEndOf(p('title', true))).toBe('title');
    expect(lastChapterEndOf(p('start'))).toBe('start');
  });

  it('opacidade mínima, opção sensível, tipo de valor, chave da passagem', () => {
    expect(minBoxOpacityOf({})).toBe(DEFAULT_MIN_BOX_OPACITY);
    expect(minBoxOpacityOf({ minBoxOpacity: 0.4 })).toBe(0.4);
    expect(sensitiveOptionOf(f8().project.player)?.id).toBe('conteudo_suave');
    expect(sensitiveOptionOf({})).toBeUndefined();
    expect(valueFitsVariableType('number', 2)).toBe(true);
    expect(valueFitsVariableType('number', '2')).toBe(false);
    expect(valueFitsVariableType('list', ['a', 1])).toBe(true);
    expect(valueFitsVariableType('list', [true])).toBe(false);
    expect(passageSectionKey('cap1', 'parque')).toBe('cap1/parque');
  });

  it('contraste WCAG: preto × branco = 21; igual = 1; alfa pintado sobre o fundo', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
    // texto branco 50 % sobre preto ≈ cinza médio
    expect(contrastRatio('#FFFFFF80', '#000000')).toBeCloseTo(contrastRatio('#808080', '#000000'), 1);
    // o tema da fixture: todos os pares ≥ 4,5:1
    expect(themeContrastIssues(theme())).toEqual([]);
    expect(themeUnknownFonts(theme(), ['nunito', 'gelasio'])).toEqual([]);
    expect(themeUnknownFonts(theme(), ['Nunito'])).toEqual([{ slot: 'reading', family: 'Gelasio' }]);
    expect(themeUnknownFonts(theme(), [], [{ family: 'Nunito' }, { family: 'Gelasio' }])).toEqual([]);
  });

  it('Issue.code só nos problemas novos (os de antes continuam sem)', () => {
    const { project, sections } = f8();
    project.start = 'cap1.s99';
    const issues: Issue[] = checkProjectIntegrity(project, sections);
    expect(issues.length).toBeGreaterThan(0);
    for (const i of issues) expect(i.code).toBeUndefined();
  });
});
