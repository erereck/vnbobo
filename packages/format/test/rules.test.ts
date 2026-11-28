import { describe, expect, it } from 'vitest';
import {
  BUILTIN_ARITY,
  BUILTIN_FUNCTIONS,
  GAME_FUNCTIONS,
  KNOWN_ANIM_ATTRS,
  NUMERIC_ANIM_ATTRS,
  RENDERED_ANIM_FILTERS,
  SAVE_SLOT_RE,
  WARNING_CODES,
  assertValidSectionFile,
  autosaveSlot,
  checkExpr,
  childActionLists,
  countIterationUnits,
  effectiveOverride,
  forEachReference,
  isAutosaveEligible,
  isSuspendingAction,
  iterationUnits,
  layoutObjectId,
  migratePlayerProfile,
  emptyPlayerProfile,
  evalExpr,
  parseObjectId,
  remapIds,
  sectionChunkIndex,
  serializeDocument,
  transitionDurationMs,
  validateImportReport,
  validatePlayerProfile,
  type Paragraph,
  type Run,
  type Slide,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

const run = (text: string): Run => ({ text, font: 'Arial', size: 20, color: '#FFFFFF' });

describe('duração de transição (msSource)', () => {
  it('explícita usa ms; spd e padrão do tipo vêm das tabelas (calibráveis sem reimportar)', () => {
    expect(transitionDurationMs({ type: 'fade', ms: 123 })).toBe(123);
    expect(transitionDurationMs({ type: 'fade', ms: 999, msSource: 'speed', speed: 'slow' })).toBe(1000);
    expect(transitionDurationMs({ type: 'fade', ms: 999, msSource: 'speed' })).toBe(500);
    const calibrated = { speed: { fast: 1, med: 2, slow: 3 }, type: { morph: 1500 } };
    expect(transitionDurationMs({ type: 'morph', ms: 2000, msSource: 'typeDefault' }, calibrated)).toBe(1500);
    expect(transitionDurationMs({ type: 'zoom', ms: 640, msSource: 'typeDefault', speed: 'med' }, calibrated)).toBe(2);
  });

  it('sem p14:dur vale o spd em QUALQUER tipo (Pedido 9 do T04): Morph não tem mais 2 s', () => {
    // Projeto importado antes da decisão (ms = 2.000 gravado) toca pelo spd sem reimportar.
    expect(transitionDurationMs({ type: 'morph', ms: 2000, msSource: 'typeDefault', speed: 'slow' })).toBe(1000);
    expect(transitionDurationMs({ type: 'morph', ms: 2000, msSource: 'typeDefault', speed: 'med' })).toBe(750);
    expect(transitionDurationMs({ type: 'morph', ms: 2000, msSource: 'typeDefault' })).toBe(500);
    expect(transitionDurationMs({ type: 'flash', ms: 500, msSource: 'typeDefault' })).toBe(500);
    // O Morph de 2 s EXPLÍCITO (23 nos jogos) continua 2 s.
    expect(transitionDurationMs({ type: 'morph', ms: 2000, msSource: 'explicit', speed: 'slow' })).toBe(2000);
    // Gancho de calibração: voltar ao padrão antigo sem reimportar.
    const old = { speed: { fast: 500, med: 750, slow: 1000 }, type: { morph: 2000 } };
    expect(transitionDurationMs({ type: 'morph', ms: 1000, msSource: 'typeDefault', speed: 'slow' }, old)).toBe(2000);
  });
});

describe('partes de texto para iterate', () => {
  // 28 letras + 5 espaços (mesma contagem do caso real de 925 ms), atravessando trechos.
  const paragraphs: Paragraph[] = [{ runs: [run('Abcdefghi j '), run('klmn opq rstuvw xyzab')] }];

  it('letras = grafemas não-espaço; palavras = sequências de não-espaços', () => {
    expect(countIterationUnits(paragraphs, 'letter')).toBe(28);
    expect(countIterationUnits(paragraphs, 'word')).toBe(6);
    expect(countIterationUnits(paragraphs, 'element')).toBe(1);
    // 10 % de comportamentos de 250 ms = 25 ms; a última letra termina em 27 × 25 + 250
    expect((28 - 1) * 0.1 * 250 + 250).toBe(925);
  });

  it('\\n e \\t não contam; atravessa parágrafos; grafema composto é uma letra', () => {
    const p: Paragraph[] = [{ runs: [run('a\tb\nc')] }, { runs: [run('é f')] }];
    expect(iterationUnits(p, 'letter').map((u) => [u.paragraph, u.start, u.end])).toEqual([
      [0, 0, 1],
      [0, 2, 3],
      [0, 4, 5],
      [1, 0, 2],
      [1, 3, 4],
    ]);
    expect(countIterationUnits(p, 'word')).toBe(5);
  });

  it('LETRA = grafema (decisão da onda 1): emoji com seletor de variação é UMA letra', () => {
    // U+2764 U+FE0F = 1 grafema, 2 code points (o PowerPoint contaria 2; desvio aceito, FORMATO §7.3)
    const p: Paragraph[] = [{ runs: [run('a❤️b \u{1F501}')] }];
    expect(iterationUnits(p, 'letter').map((u) => [u.start, u.end])).toEqual([
      [0, 1],
      [1, 3],
      [3, 4],
      [5, 7],
    ]);
    expect(countIterationUnits(p, 'word')).toBe(2);
  });
});

describe('estado do mundo (effectiveOverride)', () => {
  it('ObjectId > identidade > nenhum, campo a campo', () => {
    const world = {
      objects: { 'a.s1/2': { text: 'x' }, 'a.s1/4': { visible: true } },
      identities: { npc: { visible: false, text: 'y' } },
    };
    expect(effectiveOverride(world, 'a.s1/2', 'npc')).toEqual({ visible: false, text: 'x' });
    expect(effectiveOverride(world, 'a.s1/3', 'npc')).toEqual({ visible: false, text: 'y' });
    expect(effectiveOverride(world, 'a.s1/4')).toEqual({ visible: true });
    expect(effectiveOverride(world, 'a.s1/3')).toBeUndefined();
    expect(effectiveOverride(world, 'a.s1/3', 'outro')).toBeUndefined();
  });
});

describe('fonte única da semântica de animação (importador × runtime)', () => {
  it('atributos numéricos = conhecidos menos style.visibility', () => {
    const known: readonly string[] = KNOWN_ANIM_ATTRS;
    const numeric: readonly string[] = NUMERIC_ANIM_ATTRS;
    expect(numeric.every((a) => known.includes(a))).toBe(true);
    expect(known.filter((a) => !numeric.includes(a))).toEqual(['style.visibility']);
  });

  it('filtros desenhados incluem fade e os recortes do runtime', () => {
    expect([...RENDERED_ANIM_FILTERS].sort()).toEqual(['barn', 'box', 'circle', 'diamond', 'fade', 'wipe']);
  });
});

describe('catálogo de avisos e relatório (aditivos do fim da onda 1)', () => {
  it('códigos novos com severidade', () => {
    expect(WARNING_CODES['project.integrity'].severity).toBe('warn');
    expect(WARNING_CODES['anim.targetMissing'].severity).toBe('warn');
    expect(WARNING_CODES['anim.approx'].severity).toBe('info');
    expect(WARNING_CODES['action.dropped'].severity).toBe('info');
    expect(WARNING_CODES['data.imageApprox'].severity).toBe('info');
    // 2ª passada do arquiteto (Pedido 6 do T05, Pedido 6 do T02).
    expect(WARNING_CODES['data.file'].severity).toBe('warn');
    expect(WARNING_CODES['data.ignored'].severity).toBe('info');
    expect(WARNING_CODES['fill.backgroundApprox'].severity).toBe('info');
  });

  it('MacroUsage.byRule é opcional e validado', () => {
    const report = (byRule?: Record<string, number>) => ({
      format: 'novelo-import-report/1',
      projectId: 'teste',
      generatedAt: '2026-10-12T00:00:00.000Z',
      importerVersion: '0',
      profile: 'generic',
      durationMs: 1,
      sources: [],
      chapters: [],
      warnings: [{ code: 'project.integrity', severity: 'warn', message: 'referência pendente' }],
      macros: [
        {
          macro: 'Slide1.Passar',
          chapter: 'a',
          trigger: 'click',
          count: 3,
          resolved: 3,
          rules: ['r1', 'r2'],
          ...(byRule ? { byRule } : {}),
          category: 'nav',
          existsInVba: true,
        },
      ],
      unresolved: [],
      fonts: [],
      weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
    });
    expect(validateImportReport(report()).ok).toBe(true);
    expect(validateImportReport(report({ r1: 2, r2: 1 })).ok).toBe(true);
    expect(validateImportReport(report({ r1: -1 })).ok).toBe(false);
  });
});

describe('autosave e slots', () => {
  it('não grava em system/minigame/launcher nem em entradas de gameOver/retry/load', () => {
    expect(isAutosaveEligible({ slideKind: 'dialogue', via: 'next' })).toBe(true);
    expect(isAutosaveEligible({ via: 'goto' })).toBe(true);
    expect(isAutosaveEligible({ slideKind: 'system', via: 'next' })).toBe(false);
    expect(isAutosaveEligible({ slideKind: 'minigame', via: 'next' })).toBe(false);
    expect(isAutosaveEligible({ chapterKind: 'launcher', via: 'next' })).toBe(false);
    expect(isAutosaveEligible({ via: 'gameOver' })).toBe(false);
    expect(isAutosaveEligible({ via: 'load' })).toBe(false);
  });

  it('slots: auto por capítulo', () => {
    expect(autosaveSlot('ep2')).toBe('auto:ep2');
    // F8 (S0 marco 1; F8.06): os manuais vão até 99 (eram até 9) — sem zero à esquerda
    for (const s of ['1', '9', '10', '24', '99', 'quick', 'auto', 'auto:ep2']) expect(SAVE_SLOT_RE.test(s)).toBe(true);
    for (const s of ['0', '01', '100', 'auto:', 'auto:Ep2', 'latest']) expect(SAVE_SLOT_RE.test(s)).toBe(false);
  });
});

describe('serialização canônica', () => {
  it('ordem de chaves estável, números arredondados, LF e quebra final', () => {
    const a = serializeDocument({
      w: 1,
      id: 'x',
      zeta: [0.1 + 0.2, -0],
      alpha: { b: 1, a: 2 },
      kind: 'shape',
      u: undefined,
    });
    const b = serializeDocument({ alpha: { a: 2, b: 1 }, kind: 'shape', zeta: [0.3, 0], id: 'x', w: 1 });
    expect(a).toBe(b);
    expect(a.endsWith('}\n')).toBe(true);
    expect(a).not.toContain('\r');
    expect(Object.keys(JSON.parse(a))).toEqual(['id', 'kind', 'w', 'alpha', 'zeta']);
    expect(a).toContain('0.3');
  });
});

describe('referências a IDs', () => {
  const section = assertValidSectionFile(loadMinimal().section);
  const s257 = section.slides[1] as Slide;

  it('forEachReference lista definições e referências (timeline, build, ações)', () => {
    const refs: string[] = [];
    forEachReference(s257, (r) => refs.push(`${r.definition ? 'def' : 'ref'}:${r.kind}:${r.id}:${r.where}`));
    expect(refs).toContain('def:slide:demo.s257:slide.id');
    expect(refs).toContain('def:object:demo.s257/8:object.id');
    expect(refs).toContain('ref:object:demo.s257/5:timeline.target');
    expect(refs).toContain('ref:object:demo.s257/5:timeline.build');
  });

  it('forEachReference é SÓ LEITURA e sem cópia: funciona num slide congelado e não o muda (Pedido 14 do editor)', () => {
    const deepFreeze = <T>(v: T): T => {
      if (v && typeof v === 'object') {
        for (const x of Object.values(v)) deepFreeze(x);
        Object.freeze(v);
      }
      return v;
    };
    const frozen = deepFreeze(JSON.parse(JSON.stringify(s257)) as Slide);
    const before = JSON.stringify(frozen);
    const fromFrozen: string[] = [];
    const fromPlain: string[] = [];
    forEachReference(frozen, (r) => fromFrozen.push(`${r.kind}:${r.id}:${r.where}:${r.definition}`));
    forEachReference(s257, (r) => fromPlain.push(`${r.kind}:${r.id}:${r.where}:${r.definition}`));
    expect(fromFrozen).toEqual(fromPlain);
    expect(fromFrozen.length).toBeGreaterThan(5);
    expect(JSON.stringify(frozen)).toBe(before);
    // remapIds sem nada no mapa: cópia igual
    expect(remapIds(frozen, {})).toEqual(s257);
  });

  it('remapIds (Ctrl+D): IDs novos e referências internas acompanham; entrada intacta', () => {
    const slides = new Map([['demo.s257', 'demo.s01ARZ3NDEKTSV4RRFFQ69G5FAV']]);
    const objects = new Map([
      ['demo.s257/5', 'demo.s257/01ARZ3NDEKTSV4RRFFQ69G5FBV'],
      ['demo.s257/8', 'demo.s257/01ARZ3NDEKTSV4RRFFQ69G5FCV'],
    ]);
    const copy = remapIds(s257, { slides, objects });
    expect(copy.id).toBe('demo.s01ARZ3NDEKTSV4RRFFQ69G5FAV');
    expect(copy.timeline?.main[0]?.effects[0]?.target.object).toBe('demo.s257/01ARZ3NDEKTSV4RRFFQ69G5FBV');
    expect(Object.keys(copy.timeline?.build ?? {})).toEqual(['demo.s257/01ARZ3NDEKTSV4RRFFQ69G5FBV']);
    expect(s257.id).toBe('demo.s257');
    expect(s257.timeline?.main[0]?.effects[0]?.target.object).toBe('demo.s257/5');
  });

  it('objetos de layout: layout:<id>/<local>', () => {
    expect(layoutObjectId('fala-a', 3)).toBe('layout:fala-a/3');
    expect(parseObjectId('layout:fala-a/3')).toEqual({ layout: 'fala-a', local: '3', shapeId: 3 });
  });
});

describe('ações e funções', () => {
  it('pontos de suspensão (message só modal) e resultados com nome no percurso', () => {
    expect(isSuspendingAction({ do: 'wait', ms: 10 })).toBe(true);
    expect(isSuspendingAction({ do: 'message', text: 'x' })).toBe(false);
    expect(isSuspendingAction({ do: 'message', text: 'x', style: 'modal' })).toBe(true);
    expect(isSuspendingAction({ do: 'goto', slide: 'a.s1' })).toBe(false);
    const lists = childActionLists({
      do: 'challenge',
      title: 't',
      onWin: [],
      onLose: [],
      outcomes: { fugiu: [{ do: 'next' }] },
    });
    expect(lists).toHaveLength(3);
  });

  it('catálogo: toda embutida tem aridade; funções de jogo por contexto', () => {
    expect(Object.keys(BUILTIN_FUNCTIONS).sort()).toEqual(Object.keys(BUILTIN_ARITY).sort());
    expect(GAME_FUNCTIONS.map((f) => f.name)).toEqual(
      expect.arrayContaining(['visited', 'table', 'visible', 'textOf', 'completed', 'flag']),
    );
    expect(checkExpr('rand(1, 6) > 3 && has(cards, "A")', 'game')).toBeNull();
    expect(checkExpr('table("cartas", "A")', 'game')).toMatch(/esperado 3/);
    expect(checkExpr('completed("ep1")', 'profile')).toBeNull();
    expect(checkExpr('chapter() == "ep1"', 'profile')).toMatch(/desconhecida/);
    expect(checkExpr('#ppt_y-sin(pi*$)/3', 'anim')).toBeNull();
    expect(checkExpr('visited("a.s1")', 'anim')).toMatch(/desconhecida/);
  });
});

describe('perfil do jogador', () => {
  it('perfil vazio é válido e migra (v1 = nada a aplicar)', () => {
    const p = emptyPlayerProfile('minimal');
    expect(validatePlayerProfile(p).ok).toBe(true);
    expect(migratePlayerProfile(p).applied).toEqual([]);
  });
});

describe('pedaços de seção publicados', () => {
  it('posição em Section.slides / chunkSlides', () => {
    const section = { slides: ['a.s1', 'a.s2', 'a.s3', 'a.s4', 'a.s5'] };
    expect(sectionChunkIndex(section, 'a.s1', 2)).toBe(0);
    expect(sectionChunkIndex(section, 'a.s4', 2)).toBe(1);
    expect(sectionChunkIndex(section, 'a.s5', 2)).toBe(2);
    expect(sectionChunkIndex(section, 'a.s9', 2)).toBe(-1);
  });
});

describe('fórmulas do PowerPoint aceitas pelo lexer', () => {
  it('número com ponto inicial (".3") e expoente', () => {
    const ctx = { get: (n: string) => (n === 'ppt_w' ? 0.5 : n === 'ppt_y' ? 0.2 : undefined) };
    expect(evalExpr('ppt_w+.3', ctx)).toBeCloseTo(0.8);
    expect(evalExpr('#ppt_y+.1', ctx)).toBeCloseTo(0.3);
    expect(evalExpr('1.66667E-6*3', ctx)).toBeCloseTo(5.00001e-6);
    expect(checkExpr('#ppt_w*sin(2.5*pi*$)', 'anim')).toBeNull();
  });
});
