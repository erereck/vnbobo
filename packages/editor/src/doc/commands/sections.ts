/**
 * Comandos de SEÇÃO e de CAPÍTULO (faixa de miniaturas › Seção ▾, menu de seção, Arquivo ›
 * Informações; E04 e E02 usam). Invariantes (as mesmas de `slides.ts`): `Section.hidden` = os
 * ocultos da seção, capítulo nunca vazio, `start`/`pauseSlide` no próprio capítulo, IDs de seção
 * únicos no capítulo, arquivo de seção único no projeto (`chapters/<capítulo>/<seção>.json`).
 *
 * Seções novas nascem CARREGADAS (`doc.loaded`): a gravação deriva o arquivo delas
 * (`changedSince` lista a seção nova; o arquivo de uma seção que saiu entra em `removed`). Mexer
 * numa seção exige que ela (e a vizinha que recebe os slides) já tenha sido lida.
 *
 * Renomear muda só o TÍTULO: o ID e o arquivo ficam (mudar o arquivo é "Salvar como"). Mover
 * para outro capítulo leva o arquivo para a pasta do capítulo novo (o velho sai em `removed`).
 */
import type { Draft } from 'immer';
import {
  emptySlide,
  slugify,
  type ChapterId,
  type Project,
  type SectionId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { newSlideId } from '../ids.ts';
import { isFullyLoaded, placeOf, sectionKey, type EditorDoc } from '../model.ts';
import { applyChapterFlow, chapterFlowOf, type ChapterFlowArgs } from './chapter-flow.ts';
import { deleteSlides, sectionAt, syncSectionCopiesAt } from './slides.ts';

type DraftDoc = Draft<EditorDoc>;
type Chapter = Project['chapters'][number];
type Section = Chapter['sections'][number];

/** Título padrão de seção nova (como o PowerPoint em português). */
export const DEFAULT_SECTION_TITLE = 'Seção sem Título';

function chapterIndex(draft: DraftDoc, chapter: ChapterId): number {
  const ci = draft.project.chapters.findIndex((c) => c.id === chapter);
  if (ci < 0) throw new CommandError(`O capítulo ${chapter} não existe.`);
  return ci;
}

function sectionIndex(draft: DraftDoc, ci: number, section: SectionId): number {
  const si = draft.project.chapters[ci]?.sections.findIndex((s) => s.id === section) ?? -1;
  if (si < 0) throw new CommandError(`A seção ${section} não existe.`);
  return si;
}

function requireSectionLoaded(draft: DraftDoc, chapter: ChapterId, section: SectionId): void {
  if (!draft.loaded[sectionKey(chapter, section)]) {
    throw new CommandError('Esta seção ainda está carregando. Tente de novo em instantes.');
  }
}

/** `base`, `base-2`, `base-3`… que não esteja em `taken`. */
function unique(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Todos os arquivos de seção do projeto (do rascunho). */
function sectionFilesOf(draft: DraftDoc): Set<string> {
  return new Set(draft.project.chapters.flatMap((c) => c.sections.map((s) => s.file)));
}

/** ID de seção (slug do título) único no capítulo + arquivo único no projeto. */
function newSectionIdentity(draft: DraftDoc, ci: number, title: string): { id: SectionId; file: string } {
  const chapter = draft.project.chapters[ci] as Chapter;
  const ids = new Set(chapter.sections.map((s) => s.id));
  const files = sectionFilesOf(draft);
  const slug = slugify(title);
  // o arquivo também precisa ser livre (uma seção movida de outro capítulo guarda o nome antigo)
  for (let n = 1; ; n++) {
    const id = n === 1 ? slug : `${slug}-${n}`;
    const file = `chapters/${chapter.id}/${id}.json`;
    if (!ids.has(id) && !files.has(file)) return { id, file };
  }
}

/** Lista de seções trocada por INTEIRO (1 patch), com a seção `sec` no índice `at`. */
function insertSection(draft: DraftDoc, ci: number, at: number, sec: Section): void {
  const chapter = draft.project.chapters[ci] as Chapter;
  const list = chapter.sections;
  const i = Math.max(0, Math.min(at, list.length));
  chapter.sections = [...list.slice(0, i), sec, ...list.slice(i)];
}

// ---------------------------------------------------------------------------
// Adicionar seção
// ---------------------------------------------------------------------------

export interface AddSectionArgs {
  /** Título (padrão "Seção sem Título"). */
  title?: string;
  /**
   * "Adicionar Seção" do PowerPoint: a seção nova começa NESTE slide e leva ele e os seguintes
   * da mesma seção (se ele era o 1º, a seção de onde veio fica vazia — o PowerPoint também
   * deixa).
   */
  before?: SlideId;
  /** Ou uma seção VAZIA neste capítulo, na posição `index` (padrão: no fim). */
  chapter?: ChapterId;
  index?: number;
}

export const addSection = defineCommand<AddSectionArgs>({
  id: 'section.add',
  label: 'Adicionar Seção',
  apply(draft, args) {
    const title = args.title?.trim() || DEFAULT_SECTION_TITLE;
    if (args.before !== undefined) {
      const place = placeOf(baseDoc(draft).project, args.before);
      if (!place) throw new CommandError(`O slide ${args.before} não existe.`);
      requireSectionLoaded(draft, place.chapter, place.section);
      const { ci, si, index } = place;
      const from = sectionAt(draft, ci, si);
      const moving = from.slides.slice(index);
      const { id, file } = newSectionIdentity(draft, ci, title);
      from.slides = from.slides.slice(0, index);
      insertSection(draft, ci, si + 1, { id, title, file, slides: moving });
      draft.loaded[sectionKey(place.chapter, id)] = true;
      syncSectionCopiesAt(draft, ci, si);
      syncSectionCopiesAt(draft, ci, si + 1);
      return;
    }
    if (args.chapter === undefined) throw new CommandError('Escolha onde criar a seção.');
    const ci = chapterIndex(draft, args.chapter);
    const { id, file } = newSectionIdentity(draft, ci, title);
    const count = draft.project.chapters[ci]?.sections.length ?? 0;
    insertSection(draft, ci, args.index ?? count, { id, title, file, slides: [] });
    draft.loaded[sectionKey(args.chapter, id)] = true;
  },
});

// ---------------------------------------------------------------------------
// Renomear seção (só o título)
// ---------------------------------------------------------------------------

export const renameSection = defineCommand<{ chapter: ChapterId; section: SectionId; title: string }>({
  id: 'section.rename',
  label: 'Renomear Seção',
  apply(draft, args) {
    const title = args.title.trim();
    if (!title) throw new CommandError('O nome da seção não pode ficar vazio.');
    const ci = chapterIndex(draft, args.chapter);
    const sec = sectionAt(draft, ci, sectionIndex(draft, ci, args.section));
    if (sec.title !== title) sec.title = title;
  },
});

// ---------------------------------------------------------------------------
// Mover seção (Mover Seção para Cima/Baixo; arrastar; outro capítulo)
// ---------------------------------------------------------------------------

export interface MoveSectionArgs {
  chapter: ChapterId;
  section: SectionId;
  /** Destino: capítulo e posição na lista de seções ANTES de tirar a movida. */
  to: { chapter: ChapterId; index: number };
}

export const moveSection = defineCommand<MoveSectionArgs>({
  id: 'section.move',
  label: 'Mover Seção',
  apply(draft, args) {
    const ci = chapterIndex(draft, args.chapter);
    const si = sectionIndex(draft, ci, args.section);
    const ti = chapterIndex(draft, args.to.chapter);
    const chapter = draft.project.chapters[ci] as Chapter;
    const sec = chapter.sections[si] as Section;
    if (ci === ti) {
      const list = chapter.sections;
      let at = Math.max(0, Math.min(args.to.index, list.length));
      if (si < at) at--;
      if (at === si) return;
      const rest = list.filter((_, i) => i !== si);
      chapter.sections = [...rest.slice(0, at), sec, ...rest.slice(at)];
      return;
    }
    // para OUTRO capítulo: precisa estar carregada (o arquivo muda de pasta) e não pode levar o
    // início/a Pausa nem esvaziar o capítulo de origem
    requireSectionLoaded(draft, chapter.id, sec.id);
    const ids = new Set(sec.slides);
    if (ids.has(chapter.start)) {
      throw new CommandError('A seção tem o slide inicial do capítulo. Defina outro início antes de movê-la.');
    }
    if (chapter.pauseSlide && ids.has(chapter.pauseSlide)) {
      throw new CommandError('A seção tem a tela de Pausa do capítulo. Escolha outra tela de Pausa antes de movê-la.');
    }
    // F6: o HUD do capítulo não sai dele (aparece por cima de todos os slides DESTE capítulo)
    if (chapter.hud && ids.has(chapter.hud.slide)) {
      throw new CommandError('A seção tem o HUD do capítulo: ele não sai do capítulo. Mova os outros slides.');
    }
    if (sec.slides.length && chapter.sections.every((s) => s.id === sec.id || !s.slides.length)) {
      throw new CommandError('Um capítulo precisa ter pelo menos um slide.');
    }
    const target = draft.project.chapters[ti] as Chapter;
    chapter.sections = chapter.sections.filter((_, i) => i !== si);
    delete draft.loaded[sectionKey(chapter.id, sec.id)];
    const { id, file } = newSectionIdentity(draft, ti, sec.id);
    const moved: Section = { ...sec, id, file };
    insertSection(draft, ti, args.to.index, moved);
    draft.loaded[sectionKey(target.id, id)] = true;
  },
});

// ---------------------------------------------------------------------------
// Excluir seção
// ---------------------------------------------------------------------------

export interface DeleteSectionArgs {
  chapter: ChapterId;
  section: SectionId;
  /**
   * `merge` (padrão — "Remover Seção"): os slides vão para a seção ANTERIOR (no fim; sendo a 1ª,
   * para o início da seguinte). `delete` ("Remover Seção e Slides"): os slides são excluídos
   * como no Excluir Slide (redirecionamento de saves e, com o projeto carregado, de links).
   */
  slides?: 'merge' | 'delete';
  /** Slides nunca gravados (só para `delete` — ver `deleteSlides.unsaved`). */
  unsaved?: readonly SlideId[];
}

export const deleteSection = defineCommand<DeleteSectionArgs>({
  id: 'section.delete',
  label: (a) => (a.slides === 'delete' ? 'Remover Seção e Slides' : 'Remover Seção'),
  apply(draft, args, ctx) {
    const ci = chapterIndex(draft, args.chapter);
    const si = sectionIndex(draft, ci, args.section);
    const chapter = draft.project.chapters[ci] as Chapter;
    const sec = chapter.sections[si] as Section;
    if (chapter.sections.length === 1) {
      throw new CommandError('O capítulo precisa ter pelo menos uma seção.');
    }
    // (uma seção ainda não lida que sumisse do projeto faria a leitura atrasada ser recusada)
    requireSectionLoaded(draft, chapter.id, sec.id);
    if (args.slides === 'delete' && sec.slides.length) {
      // a MESMA regra do Excluir Slide (redirecionamentos, início, Pausa, links)
      const all = isFullyLoaded(baseDoc(draft));
      deleteSlides.apply(
        draft,
        { ids: [...sec.slides], ...(all ? { references: 'retarget' as const } : {}), unsaved: args.unsaved ?? [] },
        ctx,
      );
      // ainda carregando: os links não puderam ser redirecionados (como no Delete das miniaturas)
      if (!all) {
        ctx.warn(
          'O projeto ainda está carregando: links de outras seções para os slides excluídos podem ter ficado quebrados (Verificar Jogo mostra; Ctrl+Z desfaz).',
        );
      }
    } else if (sec.slides.length) {
      const ti = si > 0 ? si - 1 : si + 1;
      const target = chapter.sections[ti] as Section;
      requireSectionLoaded(draft, chapter.id, target.id);
      target.slides = ti < si ? [...target.slides, ...sec.slides] : [...sec.slides, ...target.slides];
      syncSectionCopiesAt(draft, ci, ti);
    }
    const now = draft.project.chapters[ci] as Chapter;
    now.sections = now.sections.filter((s) => s.id !== args.section);
    delete draft.loaded[sectionKey(chapter.id, args.section)];
  },
});

// ---------------------------------------------------------------------------
// Capítulo: título, início, Pausa, fim, tipo; novo capítulo
// ---------------------------------------------------------------------------

export interface SetChapterArgs {
  chapter: ChapterId;
  title?: string;
  /** Slide inicial (do próprio capítulo). */
  start?: SlideId;
  /** Tela de Pausa (do próprio capítulo); `null` = a pausa padrão do jogo. */
  pauseSlide?: SlideId | null;
  /** O que `next` faz no último slide: voltar a quem abriu (`endShow`) ou recomeçar (`loop`). */
  onEnd?: 'endShow' | 'loop';
  /** `story` (padrão) ou `launcher` (menu que abre os outros capítulos). */
  kind?: 'story' | 'launcher';
  /** W19 (autor-02): "Ao terminar este capítulo" — voltar à tela de título ou seguir para o próximo (`chapter-flow.ts`). */
  atEnd?: ChapterFlowArgs['atEnd'];
  /** W19 (autor-02): liberar na tela Capítulos só depois de terminar o anterior (`unlockWhen = completed(…)`). */
  locked?: boolean;
}

export const setChapter = defineCommand<SetChapterArgs>({
  id: 'chapter.set',
  label: 'Propriedades do capítulo',
  apply(draft, args, ctx) {
    const ci = chapterIndex(draft, args.chapter);
    const c = draft.project.chapters[ci] as Chapter;
    const base = baseDoc(draft).project;
    const inChapter = (id: SlideId, what: string): void => {
      const p = placeOf(base, id);
      if (!p) throw new CommandError(`O slide ${id} não existe.`);
      if (p.chapter !== c.id) throw new CommandError(`${what} precisa ser um slide deste capítulo.`);
    };
    if (args.title !== undefined) {
      const title = args.title.trim();
      if (!title) throw new CommandError('O título do capítulo não pode ficar vazio.');
      if (c.title !== title) c.title = title;
    }
    if (args.start !== undefined && args.start !== c.start) {
      inChapter(args.start, 'O início');
      c.start = args.start;
    }
    if (args.pauseSlide !== undefined) {
      if (args.pauseSlide === null) {
        if (c.pauseSlide !== undefined) delete c.pauseSlide;
      } else if (args.pauseSlide !== c.pauseSlide) {
        inChapter(args.pauseSlide, 'A tela de Pausa');
        c.pauseSlide = args.pauseSlide;
      }
    }
    // padrões ausentes continuam ausentes (como o importador grava)
    if (args.onEnd !== undefined && (c.onEnd ?? 'endShow') !== args.onEnd) c.onEnd = args.onEnd;
    if (args.kind !== undefined && (c.kind ?? 'story') !== args.kind) c.kind = args.kind;
    if (args.atEnd !== undefined || args.locked !== undefined)
      applyChapterFlow(
        draft,
        c.id,
        {
          ...(args.atEnd !== undefined ? { atEnd: args.atEnd } : {}),
          ...(args.locked !== undefined ? { locked: args.locked } : {}),
        },
        (t) => ctx.warn(t),
      );
  },
});

export interface AddChapterArgs {
  title: string;
  /** Depois deste capítulo (padrão: no fim). */
  after?: ChapterId;
  /**
   * W19 (autor-02): o fim do capítulo ANTERIOR passa a seguir para este (e, se o anterior seguia para outro, este segue
   * para aquele — a corrente não quebra). O fim que não avança pelo toque fica como estava (aviso).
   */
  linkPrevious?: boolean;
  /** W19 (autor-02): este só libera na tela Capítulos depois de terminar o anterior. */
  lockUntilPrevious?: boolean;
}

/**
 * Capítulo novo com uma seção e um slide em branco ("tocar em qualquer lugar", fundo branco):
 * ID = slug do título, único no projeto. Seleciona o slide novo.
 */
export const addChapter = defineCommand<AddChapterArgs>({
  id: 'chapter.add',
  label: 'Novo capítulo',
  apply(draft, args, ctx) {
    const title = args.title.trim();
    if (!title) throw new CommandError('O título do capítulo não pode ficar vazio.');
    const chapters = draft.project.chapters;
    const id = unique(slugify(title), new Set(chapters.map((c) => c.id)));
    const at = args.after === undefined ? chapters.length : chapterIndex(draft, args.after) + 1;
    const slideId = newSlideId(id, () => ctx.newUlid());
    const slide: Slide = {
      ...emptySlide(slideId),
      background: { type: 'solid', color: '#FFFFFF' },
      advance: { onClick: false, tapAnywhere: true },
    };
    const files = sectionFilesOf(draft);
    const section = 'principal';
    let file = `chapters/${id}/${section}.json`;
    for (let n = 2; files.has(file); n++) file = `chapters/${id}/${section}-${n}.json`;
    const chapter: Chapter = {
      id,
      title,
      start: slideId,
      sections: [{ id: section, title: 'Principal', file, slides: [slideId] }],
    };
    // o fluxo de ANTES (o anterior seguia para quem?) — lido antes de o capítulo novo entrar
    const prevId = at > 0 ? (chapters[at - 1] as Chapter).id : null;
    const prevFlow = prevId && (args.linkPrevious || args.lockUntilPrevious) ? chapterFlowOf(draft, prevId) : null;
    draft.project.chapters = [...chapters.slice(0, at), chapter, ...chapters.slice(at)];
    draft.slides[slideId] = slide;
    draft.loaded[sectionKey(id, section)] = true;
    if (prevId && prevFlow && args.linkPrevious) {
      if (!prevFlow.tappable || prevFlow.atEnd === 'other') {
        const prev = draft.project.chapters.find((c) => c.id === prevId) as Chapter;
        ctx.warn(
          `O fim de "${prev.title}" não avança pelo toque (ou tem ações próprias): ponha nele um botão com Hiperlink para o 1º slide de "${title}" (Ctrl+K).`,
        );
      } else {
        // a corrente: o anterior seguia para o capítulo de depois → este segue para ele
        if (prevFlow.atEnd === 'next' && prevFlow.next)
          applyChapterFlow(draft, id, { atEnd: 'next' }, (t) => ctx.warn(t));
        applyChapterFlow(draft, prevId, { atEnd: 'next' }, (t) => ctx.warn(t));
      }
    }
    if (prevId && args.lockUntilPrevious) applyChapterFlow(draft, id, { locked: true }, (t) => ctx.warn(t));
    return { slide: slideId, slides: [slideId], objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'section.add': (f) => [
    { before: f.otherSlide, title: 'Ato II' },
    { chapter: f.chapter, title: 'Vazia', index: 0 },
  ],
  'section.rename': (f) => [{ chapter: f.chapter, section: f.section, title: 'Começo' }],
  'section.move': (f) => [{ chapter: f.chapter, section: 'extra', to: { chapter: f.chapter, index: 0 } }],
  'section.delete': (f) => [
    { chapter: f.chapter, section: 'extra' },
    { chapter: f.chapter, section: 'extra', slides: 'delete' },
  ],
  'chapter.set': (f) => [
    { chapter: f.chapter, title: 'Capítulo 1', onEnd: 'loop', kind: 'launcher', pauseSlide: null },
    { chapter: 'b', locked: true },
  ],
  'chapter.add': (f) => [
    { title: 'Capítulo Novo' },
    { title: 'Capítulo Dois', after: f.chapter, linkPrevious: true, lockUntilPrevious: true },
  ],
};
