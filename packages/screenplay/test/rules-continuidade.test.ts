/**
 * Regras de continuidade como dados (F8.03b; F8_DESENHO §3.11; `docs/ROTEIRO_REGRAS.md`): o avaliador sobre
 * `CompileResult.frames` com o roteiro SINTÉTICO de `rules-roteiro.ts` — 40 violações plantadas (4 de cada uma das 10
 * regras) achadas 40/40, 0 falso positivo no roteiro limpo (com cena de memória e espelhar fora de `sem_espelhar`),
 * ordem das diretivas do passo indiferente, linha do figurino e a leitura conferida do `regras.json`.
 */
import { describe, expect, it } from 'vitest';
import {
  checkContinuity,
  compileScreenplay,
  evaluateContinuity,
  formatCostumeLine,
  formatDiagnostic,
  type CompileResult,
  type ContinuityViolation,
} from '../src/index.ts';
import { CAST, CATALOG, CONFIG, PLANTED, RULES, SCENES, STAGE, variant } from './rules-roteiro.ts';
import { errorsOf, parseAll } from './support.ts';

/** Centro do efeito sobre a linha dos olhos de quem está na vaga `esquerda` (x = 240 pt, olhos = 150 pt). */
const EYE = '25%,27.8%';

function compileVariant(dirty: boolean, edit: (name: string, text: string) => string = (_n, t) => t): CompileResult {
  const sources = Object.entries(SCENES).map(([name, text]) => ({ name, text: edit(name, variant(text, dirty, EYE)) }));
  const { scenes, diagnostics } = parseAll(sources);
  expect(diagnostics.filter((d) => d.severity === 'error').map(formatDiagnostic)).toEqual([]);
  const r = compileScreenplay({ scenes, config: CONFIG, cast: CAST, catalog: CATALOG, stage: [STAGE] });
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  return r;
}

const check = (r: CompileResult, rules: unknown = RULES): ContinuityViolation[] =>
  checkContinuity(r.frames, rules, CATALOG, CAST, { scenes: r.scenes });

const byRule = (vs: readonly ContinuityViolation[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const v of vs) out[v.rule] = (out[v.rule] ?? 0) + 1;
  return out;
};
const show = (vs: readonly ContinuityViolation[]): string[] =>
  vs.map((v) => `${v.at.file}:${v.at.line} [${v.rule}] ${v.reason}`);

describe('regras de continuidade (F8.03b) — roteiro sintético', () => {
  const clean = compileVariant(false);
  const dirty = compileVariant(true);

  it('roteiro LIMPO: 0 violação (com cena de memória e espelhar fora de sem_espelhar)', () => {
    // a cena de memória mostra a imagem de antes da transição e o texto com o termo — a regra pede modo presente
    expect(clean.frames.some((f) => f.mode === 'memoria' && f.images.some((i) => i.alias === 'ana_luneta'))).toBe(true);
    // ANA entra espelhada (fora de sem_espelhar)
    expect(clean.frames.some((f) => f.images.some((i) => i.alias.startsWith('ana_') && i.flipH))).toBe(true);
    expect(show(check(clean))).toEqual([]);
  });

  it('roteiro SUJO: as 40 violações plantadas achadas (40/40, 4 por regra) e nada além', () => {
    const vs = check(dirty);
    expect(byRule(vs), show(vs).join('\n')).toEqual(PLANTED);
    expect(vs.length).toBe(40);
    // e cada uma na cena em que foi plantada (rules-roteiro.ts)
    const where = (scene: string, rules: string[]): string[] => rules.map((r) => `${r}@${scene}`);
    expect(vs.map((v) => `${v.rule}@${v.scene}`).sort()).toEqual(
      [
        ...where('abertura', ['mesma_pessoa', 'rosto_coberto', 'termo', 'espelho', 'janela', 'inserto', 'inserto']),
        ...where('abertura', ['sequencia', 'estado']),
        ...where('parque', ['estado', 'janela', 'mesma_pessoa', 'rosto_coberto', 'sequencia']),
        ...where('mirante', ['momento', 'momento', 'janela', 'janela', 'inserto', 'proibicao', 'termo', 'sequencia']),
        ...where('mirante', ['estado']),
        ...where('regata', ['momento', 'momento', 'proibicao', 'mesma_pessoa', 'espelho', 'rosto_coberto', 'termo']),
        ...where('regata', ['estado']),
        ...where('recordacao', ['inserto', 'espelho']),
        ...where('final', ['proibicao', 'proibicao', 'mesma_pessoa', 'espelho', 'rosto_coberto', 'termo', 'sequencia']),
      ].sort(),
    );
    // cada violação aponta o arquivo e a linha da cena
    for (const v of vs) expect(v.at.file).toBe(`${v.scene}.vnr`);
  });

  it('inclui o retrato da placa e a mudança de estado no MEIO da cena', () => {
    const vs = check(dirty).filter((v) => v.rule === 'proibicao');
    expect(vs.some((v) => v.reason.includes('retrato da placa'))).toBe(true);
    const mid = vs.find((v) => v.scene === 'mirante');
    // a imagem estava no palco desde o começo da cena; a violação é no 1º quadro DEPOIS do @estado
    const firstMirante = dirty.frames.find((f) => f.scene === 'mirante');
    expect(mid?.at.line).toBeGreaterThan(firstMirante?.at.line ?? 0);
  });

  it('a ordem de duas diretivas do mesmo passo não muda o veredito (nas duas ordens)', () => {
    const swaps: Record<string, [string, string][]> = {
      'abertura.vnr': [
        ['@entra ANA expr=boina/neutra em=esquerda espelhar', `@fx orvalho_fx em=${EYE}`],
        ['@expr ANA luneta', '@objeto imagem luneta_mao em=30%,75% alt=12% de=ANA'],
      ],
      'mirante.vnr': [['@tela fim', '@estado luneta=enferrujada']],
      'regata.vnr': [['@fx lua_fx em=92%,8%', '@objeto imagem luneta_foto em=88%,72% alt=20%']],
    };
    const swapped = compileVariant(true, (name, text) => {
      let t = text;
      for (const [a, b] of swaps[name] ?? []) {
        expect(t.includes(`${a}\n${b}\n`) || t.includes(`${b}\n${a}\n`), `${name}: ${a} / ${b}`).toBe(true);
        t = t.includes(`${a}\n${b}\n`)
          ? t.replace(`${a}\n${b}\n`, `${b}\n${a}\n`)
          : t.replace(`${b}\n${a}\n`, `${a}\n${b}\n`);
      }
      return t;
    });
    const key = (vs: readonly ContinuityViolation[]): string[] =>
      vs.map((v) => `${v.scene}:${v.at.line}:${v.rule}:${(v.images ?? []).join(',')}`).sort();
    expect(key(check(swapped))).toEqual(key(check(dirty)));
  });

  it('linha do figurino: a troca sem marca entre cenas vizinhas aparece no relatório (e a marcada não vira violação)', () => {
    const rep = evaluateContinuity(clean.frames, RULES, CATALOG, CAST, { scenes: clean.scenes });
    expect(rep.costume.characters['ANA']?.map((s) => `${s.scene}:${s.values.join('|')}`)).toEqual([
      'abertura:boina',
      'parque:boina',
      'mirante:boina',
      'regata:jaqueta',
      'final:jaqueta',
    ]);
    expect(rep.costume.changes).toMatchObject([{ character: 'ANA', from: 'mirante', to: 'regata', marked: true }]);
    // sem a marca @meta troca=ANA na regata: a troca vira aviso e o relatório a lista
    const unmarked = compileVariant(false, (name, t) =>
      name === 'regata.vnr' ? t.replace('@meta troca=ANA\n', '') : t,
    );
    const rep2 = evaluateContinuity(unmarked.frames, RULES, CATALOG, CAST, { scenes: unmarked.scenes });
    expect(rep2.violations.map((v) => [v.rule, v.severity, v.scene])).toEqual([['figurino', 'aviso', 'regata']]);
    expect(formatCostumeLine(rep2.costume)).toContain(
      'TROCA SEM MARCA: ANA boina → jaqueta (mirante → regata) regata.vnr:',
    );
    // a marca também pode vir do regras.json
    const rep3 = evaluateContinuity(
      unmarked.frames,
      { ...RULES, figurino: { trocas: { regata: ['ANA'] } } },
      CATALOG,
      CAST,
      { scenes: unmarked.scenes },
    );
    expect(rep3.violations).toEqual([]);
  });
});
