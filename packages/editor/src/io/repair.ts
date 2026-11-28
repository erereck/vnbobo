/**
 * HIDRATAÇÃO TOLERANTE (docs/EDITOR.md §8.2): um arquivo de seção que não bate com o
 * `project.json` (gravação interrompida antes da revisão 2, edição externa, cópia pela metade) abre
 * assim mesmo, em vez de deixar a seção eternamente "carregando":
 *
 * - o `project.json` manda na ORDEM: os slides que estão nos dois ficam na seção, nessa ordem;
 * - slides que só existem no ARQUIVO entram numa seção nova "Recuperados" do mesmo capítulo;
 * - IDs do `project.json` sem slide no arquivo saem da lista (com aviso; o início/pausa do
 *   capítulo que apontava para eles passa para o 1º slide que sobrou).
 *
 * É um COMANDO (uma entrada na história — "Reconciliar seção"): o projeto fica sujo, a barra avisa
 * e Salvar grava as duas coisas coerentes. Ctrl+Z volta a seção a "não carregada".
 */
import { castDraft } from 'immer';
import { slugify, type Section, type SectionFile, type Slide, type SlideId } from '@vnbobo/format';
import { CommandError, defineCommand } from '../doc/command.ts';
import { sectionKey } from '../doc/model.ts';

export interface SectionRepairPlan {
  /** Slides que ficam (na ordem do `project.json`). */
  keep: Slide[];
  /** Slides só do arquivo (vão para "Recuperados"). */
  extra: Slide[];
  /** IDs do `project.json` sem slide no arquivo. */
  missing: SlideId[];
}

/** `null` = o arquivo bate (hidratação normal); senão o plano de reconciliação. */
export function reconcileSection(sec: Pick<Section, 'slides'>, file: SectionFile): SectionRepairPlan | null {
  const ids = file.slides.map((s) => s.id);
  if (ids.length === sec.slides.length && ids.every((id, i) => id === sec.slides[i])) return null;
  const byId = new Map(file.slides.map((s) => [s.id, s]));
  const listed = new Set(sec.slides);
  return {
    keep: sec.slides.flatMap((id) => (byId.has(id) ? [byId.get(id) as Slide] : [])),
    extra: file.slides.filter((s) => !listed.has(s.id)),
    missing: sec.slides.filter((id) => !byId.has(id)),
  };
}

export const repairSection = defineCommand<{ chapter: string; section: string; plan: SectionRepairPlan }>({
  id: 'file.repairSection',
  label: 'Reconciliar seção',
  apply(draft, { chapter, section, plan }, ctx) {
    const ch = draft.project.chapters.find((c) => c.id === chapter);
    const sec = ch?.sections.find((s) => s.id === section);
    if (!ch || !sec) throw new CommandError(`A seção ${chapter}/${section} não existe mais.`);
    // IDs já usados em OUTRAS seções (um "extra" repetido não pode entrar: IDs são únicos)
    const elsewhere = new Set<SlideId>();
    for (const c of draft.project.chapters)
      for (const s of c.sections)
        if (!(c.id === chapter && s.id === section)) for (const id of s.slides) elsewhere.add(id);
    const extra = plan.extra.filter((s) => !elsewhere.has(s.id));
    const dropped = plan.extra.length - extra.length;
    const keepIds = plan.keep.map((s) => s.id);
    if (!keepIds.length && !extra.length && ch.sections.every((s) => s === sec || !s.slides.length))
      throw new CommandError(`A seção ${chapter}/${section} ficaria sem slides e o capítulo vazio.`);

    sec.slides = keepIds;
    const hidden = plan.keep.filter((s) => s.hidden).map((s) => s.id);
    if (hidden.length) sec.hidden = hidden;
    else delete sec.hidden;
    for (const s of plan.keep) draft.slides[s.id] = castDraft(s);
    draft.loaded[sectionKey(chapter, section)] = true;

    if (extra.length) {
      const taken = new Set(ch.sections.map((s) => s.id));
      let id = 'recuperados';
      for (let n = 2; taken.has(id); n++) id = `recuperados-${n}`;
      const files = new Set(draft.project.chapters.flatMap((c) => c.sections.map((s) => s.file)));
      let file = `chapters/${chapter}/${id}.json`;
      for (let n = 2; files.has(file); n++) file = `chapters/${chapter}/${id}-${n}.json`;
      const rhidden = extra.filter((s) => s.hidden).map((s) => s.id);
      const idx = ch.sections.indexOf(sec);
      const recovered = {
        id: slugify(id) || id,
        title: 'Recuperados',
        file,
        slides: extra.map((s) => s.id),
        ...(rhidden.length ? { hidden: rhidden } : {}),
      };
      ch.sections = [...ch.sections.slice(0, idx + 1), castDraft(recovered), ...ch.sections.slice(idx + 1)];
      for (const s of extra) draft.slides[s.id] = castDraft(s);
      draft.loaded[sectionKey(chapter, recovered.id)] = true;
      ctx.warn(
        `${extra.length} slide(s) do arquivo da seção "${sec.title}" não estavam no projeto: foram para a seção "Recuperados".`,
      );
    }
    if (dropped) ctx.warn(`${dropped} slide(s) repetido(s) do arquivo da seção "${sec.title}" foram ignorados.`);

    if (plan.missing.length) {
      const gone = new Set(plan.missing);
      const first = ch.sections.flatMap((s) => s.slides).find((x) => !gone.has(x));
      if (first) {
        if (gone.has(ch.start)) ch.start = first;
        if (ch.pauseSlide && gone.has(ch.pauseSlide)) delete ch.pauseSlide;
        if (gone.has(draft.project.start)) draft.project.start = first;
      }
      ctx.warn(
        `${plan.missing.length} slide(s) listado(s) na seção "${sec.title}" não estavam no arquivo e saíram da lista.`,
      );
    }
  },
});
