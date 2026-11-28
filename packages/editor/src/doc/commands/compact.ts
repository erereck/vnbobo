/**
 * Comando da COMPACTAÇÃO OPCIONAL DOS IMPORTADOS (dono: V07 — docs/PLANO_F5.md, V07): grava o PLANO de UMA
 * seção (`compact/apply.ts` `planSection`: a parte da proposta da detecção que passou nas três réguas contra o
 * original, com o `text.role` das caixas que sobram) numa entrada de desfazer — os slides da seção (inteiros:
 * o vinculado cru, a base com a caixa no layout, os que só ganham o papel) e, no projeto, os layouts,
 * personagens e (com `merged`) `redirects` novos que a seção usa.
 *
 * O plano vale para o documento em que foi conferido: outro documento (qualquer edição depois da conferência)
 * = recusa, "procure de novo" — a conferência é a régua, e o comando não aplica o que ela não viu. Só em
 * projeto `owned` (um projeto "em migração" seria regravado pela próxima importação): quem chama confere
 * (`compact/compact.overlay.tsx`); o documento não sabe do `editor.json`.
 */
import type { Draft } from 'immer';
import type { Character, LayoutDef, Project, Slide } from '@vnbobo/format';
import { PLAN_PROJECT_KEYS, type SectionPlan } from '../../compact/apply.ts';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { findSection } from '../model.ts';

export interface CompactSectionArgs {
  readonly plan: SectionPlan;
  /** Rótulo da entrada ("Compactar falas — Parte 2"); padrão: o título da seção. */
  readonly label?: string;
}

/** Mensagem da recusa por documento diferente do conferido. */
export const COMPACT_STALE =
  'O projeto mudou depois da conferência das falas: procure as falas de novo (Compactar falas…).';

const sectionTitle = (project: Project, plan: SectionPlan): string =>
  findSection(project, plan.ref.chapter, plan.ref.section)?.title ?? plan.ref.section;

/** Jogo › Compactar falas…: grava o plano de UMA seção (uma entrada de desfazer). */
export const compactSection = defineCommand<CompactSectionArgs>({
  id: 'compact.section',
  label: ({ plan, label }) => label ?? `Compactar falas — ${sectionTitle(plan.doc.project, plan)}`,
  apply(draft, { plan }, ctx) {
    const base = baseDoc(draft);
    if (base !== plan.doc) throw new CommandError(COMPACT_STALE);
    for (const [id, slide] of Object.entries(plan.slides)) {
      requireLoaded(draft, id);
      draft.slides[id] = slide as Draft<Slide>;
    }
    const next = plan.part.project;
    for (const k of PLAN_PROJECT_KEYS) {
      if (next[k] === base.project[k]) continue;
      if (k === 'layouts') draft.project.layouts = next.layouts as Draft<LayoutDef>[];
      else if (k === 'characters') draft.project.characters = next.characters as Draft<Character>[];
      else if (next.redirects) draft.project.redirects = next.redirects as Draft<NonNullable<Project['redirects']>>;
      else delete draft.project.redirects;
    }
    const out = plan.excluded.length;
    if (out)
      ctx.warn(
        `${out === 1 ? '1 slide ficou' : `${out} slides ficaram`} como estava${out === 1 ? '' : 'm'}: a conferência com o original acusou diferença (o relatório diz qual).`,
      );
  },
});

export const CONTRACT_SAMPLES: ContractSamples = {
  // grava slides vinculados e layouts (campos da F5): a guarda do contrato (sem `{ f5: 'accept' }`) recusaria —
  // coberto por test/compact-apply.test.ts (válido com a F5, íntegro, desfazer igual)
  'compact.section': 'skip',
};
