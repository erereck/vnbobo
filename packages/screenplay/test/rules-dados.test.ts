/**
 * Regras de continuidade (F8.03b): a leitura conferida do `regras.json` (nada ignorado em silêncio), severidades,
 * verificações desligáveis, curinhas e termos sem acento, determinismo e a escala (o roteiro sintético grande em ≤ 2 s).
 */
import { describe, expect, it } from 'vitest';
import {
  checkContinuity,
  compileScreenplay,
  normalizeRules,
  type CompileResult,
  type ContinuityViolation,
  type ScreenplayCatalog,
} from '../src/index.ts';
import { generateScreenplay } from './gen.ts';
import { CAST, CATALOG, CONFIG, ORDER, RULES, SCENES, STAGE, variant } from './rules-roteiro.ts';
import { parseAll } from './support.ts';

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

function compileDirty(dirty = true): CompileResult {
  const sources = Object.entries(SCENES).map(([name, text]) => ({ name, text: variant(text, dirty, '25%,27.8%') }));
  return compileScreenplay({
    scenes: parseAll(sources).scenes,
    config: CONFIG,
    cast: CAST,
    catalog: CATALOG,
    stage: [STAGE],
  });
}

describe('regras.json — leitura conferida', () => {
  it('chave, expressão, severidade, cena e forma erradas viram regras.dados (nunca exceção, nunca silêncio)', () => {
    const r = compileDirty(false);
    const vs = checkContinuity(
      r.frames,
      {
        janela: [],
        proibicoes: [{ quando: 'luneta ==', imagens: ['ana_*'] }, { imagens: ['x'] }],
        janelas: [{ imagens: ['caio_*'], desde: 'cena_que_nao_existe' }, { imagens: [] }],
        termos: [{ termo: 'x', quando: 'chuva == 1', severidade: 'grave' }],
        sequencias: [{ imagens: ['so_uma'] }],
        verificacoes: { mesma_pessoa: 'talvez', outra: 'aviso' },
      },
      CATALOG,
      CAST,
      { rulesFile: 'dados/regras.json' },
    );
    const data = vs.filter((v) => v.rule === 'regras.dados');
    expect(data.every((v) => v.at.file === 'dados/regras.json')).toBe(true);
    const paths = data.map((v) => v.path).sort();
    expect(paths).toEqual(
      [
        'janela',
        'janelas[0].desde',
        'janelas[1].imagens',
        'proibicoes[0].quando',
        'proibicoes[1].quando',
        'sequencias[0].imagens',
        'termos[0].quando',
        'termos[0].severidade',
        'verificacoes.mesma_pessoa',
        'verificacoes.outra',
      ].sort(),
    );
    // cena desconhecida e identificador desconhecido = aviso; o resto = erro
    expect(data.find((v) => v.path === 'janelas[0].desde')?.severity).toBe('aviso');
    expect(data.find((v) => v.path === 'termos[0].quando')?.severity).toBe('aviso');
    expect(data.find((v) => v.path === 'janela')?.severity).toBe('erro');
    expect(checkContinuity(r.frames, 'não é objeto', CATALOG, CAST, { scenes: r.scenes }).map((v) => v.rule)).toEqual([
      'regras.dados',
    ]);
  });

  it('chave desconhecida DENTRO de cada forma e lista/objeto vazio viram regras.dados (com sugestão)', () => {
    const { problems } = normalizeRules({
      janelas: [{ imagens: ['x'], desde: 'c1', até: 'c3' }],
      proibicoes: [{ quando: 'a == 1', imagens: ['x'], severidad: 'aviso' }],
      termos: [{ termo: 'x', quandoo: 'a == 1', desde: 'c1' }],
      insertos: [{ proibido_sobre: 'segura', extra: 1 }],
      sequencias: [{ imagens: ['a', 'b'], ordem: 1 }],
      estado: { p: { inicial: 'x', extra: 1, transicoes: [{ em: 'c1', para: 'y', zzz: 1 }] } },
      momento: { cenas: { c1: 'dia' }, etiquetaa: 'luz' },
      figurino: { troca: {} },
    });
    const byPath = new Map(problems.map((p) => [p.path, p]));
    expect([...byPath.keys()].sort()).toEqual(
      [
        'janelas[0].até',
        'proibicoes[0].severidad',
        'termos[0].quandoo',
        'insertos[0].extra',
        'sequencias[0].ordem',
        'estado.p.extra',
        'estado.p.transicoes[0].zzz',
        'momento.etiquetaa',
        'figurino.troca',
      ].sort(),
    );
    expect(problems.every((p) => p.severity === 'erro')).toBe(true);
    expect(byPath.get('janelas[0].até')?.message).toContain('quis dizer "ate"');
    expect(byPath.get('proibicoes[0].severidad')?.message).toContain('quis dizer "severidade"');
    expect(byPath.get('termos[0].quandoo')?.message).toContain('quis dizer "quando"');
    // vazios de 1º nível
    const empties = normalizeRules({
      janelas: [],
      proibicoes: [],
      insertos: [],
      sem_espelhar: [],
      termos: [],
      sequencias: [],
      estado: {},
      momento: { cenas: {} },
    }).problems.map((p) => p.path);
    expect(empties.sort()).toEqual(
      ['janelas', 'proibicoes', 'insertos', 'sem_espelhar', 'termos', 'sequencias', 'estado', 'momento.cenas'].sort(),
    );
  });

  it('sequência com escopo parcial (sceneOrder): o anterior pode estar fora do escopo, sem falso positivo', () => {
    const r = compileDirty(false);
    const rules = { sequencias: [{ imagens: ['gaivota_1', 'gaivota_2', 'gaivota_3'] }] };
    const third = r.frames.find((f) => f.images.some((im) => im.alias === 'gaivota_3'))?.scene as string;
    expect(third).toBeTruthy();
    const only = r.frames.filter((f) => f.scene === third);
    const seq = (vs: ContinuityViolation[]): number => vs.filter((v) => v.rule === 'sequencia').length;
    // o roteiro todo limpo: 0; só a cena do 3º quadro sem a ordem: 1 (não há como saber); com a ordem: 0
    expect(seq(checkContinuity(r.frames, rules, CATALOG, CAST, { scenes: r.scenes }))).toBe(0);
    expect(seq(checkContinuity(only, rules, CATALOG, CAST))).toBe(1);
    expect(seq(checkContinuity(only, rules, CATALOG, CAST, { sceneOrder: ORDER }))).toBe(0);
  });

  it('regras vazias: só as verificações sem dado (aqui, nenhuma violação no limpo)', () => {
    const r = compileDirty(false);
    expect(checkContinuity(r.frames, {}, CATALOG, CAST, { scenes: r.scenes })).toEqual([]);
    expect(normalizeRules({}).problems).toEqual([]);
  });

  it('severidade por entrada e verificações desligadas', () => {
    const r = compileDirty(true);
    const base = checkContinuity(r.frames, RULES, CATALOG, CAST, { scenes: r.scenes });
    const relaxed = checkContinuity(
      r.frames,
      {
        ...RULES,
        janelas: RULES.janelas.map((j) => ({ ...j, severidade: 'aviso' })),
        verificacoes: { mesma_pessoa: 'desligada', rosto_coberto: 'erro' },
      },
      CATALOG,
      CAST,
      { scenes: r.scenes },
    );
    const count = (vs: ContinuityViolation[], rule: string, sev?: string): number =>
      vs.filter((v) => v.rule === rule && (!sev || v.severity === sev)).length;
    expect(count(base, 'janela', 'erro')).toBe(4);
    expect(count(relaxed, 'janela', 'aviso')).toBe(4);
    expect(count(relaxed, 'mesma_pessoa')).toBe(0);
    expect(count(relaxed, 'rosto_coberto', 'erro')).toBe(4);
    expect(count(base, 'rosto_coberto', 'aviso')).toBe(4);
  });

  it('curinhas de alias e termos sem caixa, sem acento e com fronteira de palavra', () => {
    const r = compileDirty(false);
    const term = (termo: string): number =>
      checkContinuity(r.frames, { termos: [{ termo, desde: 'final' }] }, CATALOG, CAST, { scenes: r.scenes }).length;
    expect(term('LUNETA INTEIRA')).toBeGreaterThan(0); // caixa
    expect(term('lúneta')).toBeGreaterThan(0); // acento
    expect(term('lune')).toBe(0); // pedaço de palavra
    const win = (imagens: string[]): number =>
      checkContinuity(r.frames, { janelas: [{ imagens, ate: 'abertura' }] }, CATALOG, CAST, { scenes: r.scenes })
        .length;
    // parque: no palco e no retrato da placa; mirante: no palco (depois do @expr)
    expect(win(['ana_?oina_neutra'])).toBe(3);
    expect(win(['gaivota_*'])).toBe(2); // parque e mirante
    expect(win(['gaivota'])).toBe(0); // sem curinha = exato
  });

  it('determinístico: a mesma entrada dá as mesmas violações, na mesma ordem', () => {
    const r = compileDirty(true);
    const a = checkContinuity(r.frames, RULES, CATALOG, CAST, { scenes: r.scenes });
    const b = checkContinuity(compileDirty(true).frames, RULES, CATALOG, CAST, { scenes: r.scenes });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});

describe('escala: regras sobre o roteiro sintético de ~10 mil falas', { timeout: 180_000 }, () => {
  it('avaliar todas as regras em ≤ 2 s (mediana de 3)', () => {
    const g = generateScreenplay();
    // etiquetas e calibração sintéticas no catálogo gerado (figurino por arco, luz nos fundos, olhos nos sprites)
    const imagens: Record<string, Record<string, unknown>> = {};
    for (const [a, e] of Object.entries(g.catalog.imagens ?? {})) {
      const n = Number(/(\d+)$/.exec(a)?.[1] ?? 0);
      imagens[a] = {
        ...(e as Record<string, unknown>),
        ...(a.startsWith('p')
          ? { olhos: 300, etiquetas: { figurino: n % 2 ? 'boina' : 'jaqueta', segura: 'luneta' } }
          : {}),
        ...(a.startsWith('fundo_') ? { etiquetas: { luz: n % 2 ? 'dia' : 'noite' } } : {}),
      };
    }
    const catalog = { ...g.catalog, imagens } as ScreenplayCatalog;
    const r = compileScreenplay({ scenes: parseAll(g.sources).scenes, config: g.config, cast: g.cast, catalog });
    const scenes = r.scenes.map((s) => s.id);
    const rules = {
      janelas: [
        { imagens: ['pa_*'], desde: scenes[20] },
        { imagens: ['cg_0??'], ate: scenes[100], quando: "modo == 'presente'" },
      ],
      estado: { tempo: { inicial: 'cedo', transicoes: [{ em: scenes[50], para: 'tarde' }] } },
      proibicoes: [{ quando: "tempo == 'tarde' && modo == 'presente'", imagens: ['pb_base_e0*', 'cg_1*'] }],
      insertos: [{ proibido_sobre: 'segura' }],
      sem_espelhar: ['pc_*'],
      termos: [
        { termo: 'chuva', quando: "tempo == 'tarde'" },
        { termo: 'ponte de pedra', desde: scenes[10], ate: scenes[60] },
        // 20 termos ao todo: o texto é dobrado uma vez por quadro, o custo não cresce termos × quadros
        ...Array.from({ length: 18 }, (_, i) => ({
          termo: `palavra${i} ç${i}`,
          desde: scenes[i],
          ate: scenes[i + 40],
        })),
      ],
      momento: { etiqueta: 'luz', cenas: Object.fromEntries(scenes.map((s, i) => [s, i % 2 ? 'dia' : 'noite'])) },
      sequencias: [{ imagens: ['cg_001', 'cg_002', 'cg_003', 'cg_004'] }],
    };
    const times: number[] = [];
    let vs: ContinuityViolation[] = [];
    for (let k = 0; k < 3; k++) {
      const t0 = performance.now();
      vs = checkContinuity(r.frames, rules, catalog, g.cast, { scenes: r.scenes });
      times.push(performance.now() - t0);
    }
    console.log(
      `[regras-escala] ${r.frames.length} quadros, ${vs.length} violações: ${times.map((t) => t.toFixed(0)).join('/')} ms (mediana ${median(times).toFixed(0)})`,
    );
    expect(vs.filter((v) => v.rule === 'regras.dados')).toEqual([]);
    expect(vs.length).toBeGreaterThan(0);
    expect(median(times)).toBeLessThanOrEqual(2_000);
  });
});
