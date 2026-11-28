/**
 * P03 — propriedade (projetos SINTÉTICOS sorteados com semente): o relatório de um projeto com
 * slides vinculados é o MESMO do jogo copiado slide a slide (sem vínculo), a menos dos IDs e do
 * agrupamento — expandindo `alsoIn`, cada achado aparece nos mesmos slides, com o mesmo código, nem
 * um a mais nem um a menos. O agrupamento cita a DEFINIÇÃO (a base) quando ela tem o achado.
 *
 * E o agrupamento só junta o que tem a MESMA causa (conferido pelo que está GRAVADO, sem a regra do
 * `collapse.ts`): cada slide de `alsoIn` herda o objeto do slide citado (o citado está na cadeia
 * dele) e nenhum slide entre os dois sobrescreve ou tira o objeto (nem um grupo acima dele); a vaga
 * de fala do layout nunca se agrupa. O gerador põe irmãs com a SUA sobrescrita e a mesma mensagem
 * (o botão com 19 pt, a placa com textos longos diferentes): elas ficam separadas.
 */
import { describe, expect, it } from 'vitest';
import { verifyProject, type VerifyIssue } from '../src/index.ts';
import { buildModel, type ProjectModel } from '../src/model.ts';
import { flatten, syntheticVn } from './f5-build.ts';

const SEEDS = Number(process.env['F5_SEEDS'] ?? 8);

function expanded(issues: readonly VerifyIssue[]): string[] {
  return issues.flatMap((i) => [i.slideId, ...(i.alsoIn ?? [])].map((s) => `${i.code}|${s ?? '-'}`)).sort();
}

/** Por que `member` NÃO tem a causa do slide citado (`null` = tem: herda o objeto sem mudança). */
function notSameCause(m: ProjectModel, issue: VerifyIssue, member: string): string | null {
  const obj = issue.objectId as string;
  const rep = issue.slideId as string;
  const layout = m.layoutObjects.get(obj)?.layout;
  if (layout) {
    const slot = layout.slots?.find((s) => s.object === obj);
    return slot?.role === 'dialogue' ? 'vaga de fala agrupada (o texto é a fala de cada slide)' : null;
  }
  const chain = m.resolutions.get(member)?.chain ?? [member];
  const at = chain.indexOf(rep);
  if (at < 0) return `${rep} não está na cadeia de ${member}`;
  const watched = new Set([obj, ...(m.objects.get(obj)?.ancestors ?? []).map((a) => a.id)]);
  for (const s of chain.slice(0, at)) {
    const raw = m.raw.get(s);
    for (const id of watched)
      if (raw?.overrides?.[id] !== undefined || raw?.removed?.includes(id))
        return `${s} (entre ${member} e ${rep}) muda ${id}`;
  }
  return null;
}

/** Achados iguais (código, objeto, mensagem) que ficaram SEPARADOS em slides diferentes (contagem). */
let separatedTwins = 0;

describe('vinculado × copiado: o agrupamento não perde nem inventa achado', () => {
  for (let seed = 1; seed <= SEEDS; seed++)
    it(`semente ${seed}`, () => {
      const linked = syntheticVn(seed, { scenes: 3, adv: 10, nvl: 6, problems: true });
      const flat = flatten(linked);
      // F8.16: `object.underDialogue` só existe com a caixa do LAYOUT (o copiado não tem layout) — fica de fora, como os vn.*
      const a = verifyProject(linked.project, linked.sections).issues.filter(
        (i) => !i.code.startsWith('vn.') && i.code !== 'object.underDialogue',
      );
      const b = verifyProject(flat.project, flat.sections).issues;
      expect(expanded(a)).toEqual(expanded(b));
      // houve agrupamento (os objetos com problema estão nas bases e são herdados)
      const grouped = a.filter((i) => i.alsoIn?.length);
      expect(grouped.length).toBeGreaterThan(0);
      expect(a.length).toBeLessThan(b.length);
      const m = buildModel(linked.project, linked.sections);
      for (const i of grouped) {
        // citado no slide que DEFINE o objeto quando a definição tem o achado
        const definer = m.objects.get(i.objectId ?? '')?.slide;
        if (definer && [i.slideId, ...(i.alsoIn ?? [])].includes(definer)) expect(i.slideId, i.code).toBe(definer);
        // cada slide do grupo tem a MESMA causa (herda o objeto do citado, sem mudança no caminho)
        for (const s of i.alsoIn ?? []) expect(notSameCause(m, i, s), `${i.code} @${i.slideId} + ${s}`).toBeNull();
      }
      const seen = new Map<string, number>();
      for (const i of a) {
        // os casos do gerador: o botão de 19 pt e a placa com texto longo (sobrescritas próprias)
        if (!(i.message.includes(' de 19×') || i.objectId?.endsWith('/84'))) continue;
        const k = `${i.code}|${i.objectId ?? ''}|${i.message}`;
        seen.set(k, (seen.get(k) ?? 0) + 1);
      }
      separatedTwins += [...seen.values()].filter((n) => n > 1).length;
    });

  it('o gerador exercita irmãs com a SUA sobrescrita e a mesma mensagem (ficaram separadas)', () => {
    expect(separatedTwins).toBeGreaterThan(0);
  });
});
