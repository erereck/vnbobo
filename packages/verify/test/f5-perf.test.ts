/**
 * P03 — critério de desempenho: Verificar o projeto SINTÉTICO de 1.000 falas vinculadas (gerador
 * com semente: 10 cenas × 70 falas ADV + 1 página NVL de 30) custa ≤ 1,1× o tempo do MESMO jogo sem
 * vínculo (cada palco copiado slide a slide, como se faria sem a F5). Mediana de rodadas
 * intercaladas depois do aquecimento (a comparação é sempre na mesma rodada). O relatório do
 * vinculado também é o do copiado, a menos dos IDs.
 *
 * A medida de RELÓGIO depende da carga da máquina (com outras trilhas rodando, 1,135× já foi visto
 * numa rodada): o critério de 1,1× roda só com `F5_PERF=1` (como o `F5_SEEDS` da propriedade). No
 * portão padrão fica uma medida curta, informativa, com um limite LARGO (2×) — pega um custo fora de
 * escala (resolução repetida, laço quadrático), não ruído.
 */
import { describe, expect, it } from 'vitest';
import { verifyProject } from '../src/index.ts';
import { buildModel } from '../src/model.ts';
import { flatten, syntheticVn } from './f5-build.ts';

const STRICT = process.env['F5_PERF'] === '1';
const ROUNDS = STRICT ? 11 : 3;
const LIMIT = STRICT ? 1.1 : 2;
const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

describe('1.000 falas vinculadas × o mesmo jogo sem vínculo', () => {
  const linked = syntheticVn(20261016);
  const flat = flatten(linked);
  const lines = linked.sections.flatMap((f) => f.slides).filter((s) => s.line).length;

  it('o gerador faz 1.000 falas vinculadas (10 bases, páginas NVL de 30) e o copiado tem os mesmos slides', () => {
    expect(lines).toBe(1000);
    const m = buildModel(linked.project, linked.sections);
    expect(m.resolutions.size).toBe(1000);
    expect(Math.max(...[...m.resolutions.values()].map((r) => r.chain.length - 1))).toBe(30);
    expect(flat.sections[0]?.slides.length).toBe(linked.sections[0]?.slides.length);
    expect(flat.sections[0]?.slides.some((s) => s.inherits || s.line || s.layout !== undefined)).toBe(false);
  });

  it('os achados do vinculado são os do copiado (mesmos códigos e contagens)', { timeout: 60_000 }, () => {
    const a = { ...verifyProject(linked.project, linked.sections).counts };
    const b = { ...verifyProject(flat.project, flat.sections).counts };
    // F8.16: `object.underDialogue` só existe com a caixa do LAYOUT (o copiado não tem layout); `asset.distorted` (as
    // imagens 4×4 do gerador em caixas retangulares) é achado de OBJETO: no vinculado sai agrupado (`alsoIn`), no
    // copiado um por slide — a igualdade achado a achado é a do f5-property (expandida)
    delete a['object.underDialogue'];
    delete a['asset.distorted'];
    delete b['asset.distorted'];
    expect(a).toEqual(b);
  });

  it(
    `Verificar o vinculado ≤ ${LIMIT}× o copiado (mediana de ${ROUNDS} rodadas intercaladas${STRICT ? '' : '; F5_PERF=1 = critério de 1,1×'})`,
    { timeout: 180_000 },
    () => {
      const time = (f: () => void): number => {
        const t0 = performance.now();
        f();
        return performance.now() - t0;
      };
      const runLinked = (): void => void verifyProject(linked.project, linked.sections);
      const runFlat = (): void => void verifyProject(flat.project, flat.sections);
      runLinked();
      runFlat();
      const L: number[] = [];
      const F: number[] = [];
      for (let k = 0; k < ROUNDS; k++) {
        // alterna quem vai primeiro (o GC de uma rodada não pesa sempre no mesmo lado)
        if (k % 2 === 0) {
          L.push(time(runLinked));
          F.push(time(runFlat));
        } else {
          F.push(time(runFlat));
          L.push(time(runLinked));
        }
      }
      const resolve = time(() => buildModel(linked.project, linked.sections));
      const ratio = median(L) / median(F);
      console.info(
        `[verify F5${STRICT ? ' estrito' : ''}] 1.000 falas: vinculado ${L.map(Math.round).join('/')} ms (mediana ${Math.round(median(L))}), ` +
          `copiado ${F.map(Math.round).join('/')} ms (mediana ${Math.round(median(F))}); razão ${ratio.toFixed(3)} (limite ${LIMIT}); ` +
          `modelo com a resolução ${Math.round(resolve)} ms; JSON ${JSON.stringify(linked.sections).length} × ${JSON.stringify(flat.sections).length} bytes`,
      );
      expect(ratio).toBeLessThanOrEqual(LIMIT);
    },
  );
});
