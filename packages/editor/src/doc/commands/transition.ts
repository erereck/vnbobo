/**
 * Comandos de TRANSIÇÃO e AVANÇO (dono: E10 — docs/EDITOR.md §10 e §11.4, FORMATO §5.1 e §5.8) — PURO.
 *
 * - **Transição para este Slide** (`setTransition`): tipo, Opções de Efeito e Duração nos slides
 *   selecionados, numa entrada. Editar a duração grava `msSource: 'explicit'` (o editor mostra
 *   `transitionDurationMs(t)`, não `t.ms`).
 * - **Aplicar a Todos** (`applyTransitionToAll`): a transição do slide em TODOS os slides do capítulo
 *   (o capítulo é o arquivo do PowerPoint). SÓ a transição: o Avançar Slide não vai junto (decisão do
 *   E10) — aqui ele é regra de JOGO (fala que avança com o toque, QTE por tempo) e copiá-lo para o
 *   capítulo inteiro quebraria o jogo.
 * - **Avançar Slide** (`setAdvance`): "Ao tocar em qualquer lugar" = `advance.tapAnywhere`, "Após" =
 *   `advance.afterMs`, W19 (PPTX-08) "Ao clicar com o mouse" = `advance.onClick` (o `advClick` do PowerPoint — só
 *   vale fora do quiosque; antes nenhum controle o mostrava nem tirava). Ligar o "tocar em qualquer lugar" num slide com objetos que têm clique (e não
 *   são `ui`) — a interface PERGUNTA se continuam recebendo o toque; sim (`markUi`, o padrão) marca
 *   `ui: true` NO MESMO comando (§11.4 regra 2).
 */
import type { Draft } from 'immer';
import type { Ms, ObjectId, Slide, SlideId, Transition, TransitionType } from '@vnbobo/format';
import { newTransition, transitionKind } from '../../transitions/catalog.ts';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { locateSlide, type EditorDoc } from '../model.ts';
import { patchObject, viewSlide, walkObjects } from '../slide-view.ts';
import { deepEqual } from './text.ts';

type DraftDoc = Draft<EditorDoc>;

function targetSlides(
  slides: readonly SlideId[] | undefined,
  sel: { slide: SlideId | null; slides: readonly SlideId[] },
): SlideId[] {
  const list = slides?.length ? slides : sel.slides.length ? sel.slides : sel.slide ? [sel.slide] : [];
  if (!list.length) throw new CommandError('Selecione um slide.');
  return list.filter((id, i) => list.indexOf(id) === i);
}

const draftSlide = (draft: DraftDoc, id: SlideId): Draft<Slide> => draft.slides[id] as Draft<Slide>;

// ---------------------------------------------------------------------------
// Transição para este Slide
// ---------------------------------------------------------------------------

export interface SetTransitionArgs {
  /** Slides (padrão: os selecionados). */
  slides?: readonly SlideId[];
  /**
   * Tipo (`none` = Nenhuma: com som, vira corte COM o som — Nenhuma de novo tira o som). Ausente =
   * mantém o de cada slide (só opções/duração).
   */
  type?: TransitionType | 'none';
  /** Opções de Efeito. */
  dir?: Transition['dir'];
  throughBlack?: boolean;
  morph?: Transition['morph'];
  /** Duração (ms) — grava `msSource: 'explicit'`. */
  ms?: Ms;
}

export const setTransition = defineCommand<SetTransitionArgs>({
  id: 'transition.set',
  label: (a) => (a.type !== undefined ? 'Transição' : a.ms !== undefined ? 'Duração da Transição' : 'Opções de Efeito'),
  apply(draft, args, ctx) {
    const slides = targetSlides(args.slides, ctx.selection);
    if (args.type === 'other') throw new CommandError('Essa transição não se escolhe (é aproximada por Esmaecer).');
    if (args.ms !== undefined && !(args.ms >= 0)) throw new CommandError('Duração inválida.');
    for (const id of slides) requireLoaded(draft, id);
    let touched = 0;
    let keptSound = 0;
    let droppedSound = 0;
    for (const id of slides) {
      const s = draftSlide(draft, id);
      const before = viewSlide(baseDoc(draft), id)?.transition;
      if (args.type === 'none') {
        touched++;
        const cut: Transition | null = before?.sound
          ? { type: 'cut', ms: 0, msSource: 'explicit', sound: before.sound }
          : null;
        if (cut && !deepEqual(before, cut)) {
          // o som da transição fica (como no PowerPoint): troca na hora COM o som — é como o importador
          // grava um `<p:transition>` só com som (corte de 0 ms)
          s.transition = cut as Draft<Transition>;
          keptSound++;
        } else if (s.transition !== undefined) {
          // sem som, ou JÁ era só o som (Nenhuma de novo): sai tudo — a faixa não tem o controle "Som"
          if (cut) droppedSound++;
          delete s.transition;
        }
        continue;
      }
      let t: Transition | undefined =
        args.type !== undefined && before?.type !== args.type
          ? newTransition(args.type)
          : before
            ? { ...before }
            : undefined;
      if (!t) continue; // sem tipo e sem transição: Opções/Duração não se aplicam
      if (args.type !== undefined && before?.sound && !t.sound) t.sound = before.sound;
      const kind = transitionKind(t.type);
      const allowed = (key: 'dir' | 'throughBlack' | 'morph'): boolean => !!kind?.options.some((o) => key in o.set);
      if (args.dir !== undefined && allowed('dir')) t.dir = args.dir;
      if (args.throughBlack !== undefined && allowed('throughBlack')) {
        if (args.throughBlack) t.throughBlack = true;
        else delete t.throughBlack;
      }
      if (args.morph !== undefined && allowed('morph')) t.morph = args.morph;
      if (args.ms !== undefined && !kind?.noDuration) {
        t = { ...t, ms: args.ms, msSource: 'explicit' };
      }
      touched++;
      if (!deepEqual(before, t)) s.transition = t as Draft<Transition>;
    }
    if (!touched) throw new CommandError('Escolha uma transição primeiro.');
    if (keptSound) {
      ctx.warn(
        `${keptSound === 1 ? 'O som da transição continua' : `O som da transição continua em ${keptSound} slides`} ` +
          '(a troca de slide é na hora, com o som). Escolha Nenhuma de novo para tirar o som.',
      );
    }
    if (droppedSound) {
      ctx.warn(
        droppedSound === 1 ? 'Som da transição removido.' : `Som da transição removido em ${droppedSound} slides.`,
      );
    }
  },
});

// ---------------------------------------------------------------------------
// Aplicar a Todos
// ---------------------------------------------------------------------------

export interface ApplyTransitionToAllArgs {
  /** Slide de onde vem a transição (a mesma vai para todos os slides do capítulo dele). */
  slide: SlideId;
}

/** Slides do capítulo de `slide`, na ordem. */
function chapterSlidesOf(doc: EditorDoc, slide: SlideId): SlideId[] {
  const place = locateSlide(doc.project, slide);
  if (!place) return [];
  return doc.project.chapters[place.ci]?.sections.flatMap((s) => s.slides) ?? [];
}

export const applyTransitionToAll = defineCommand<ApplyTransitionToAllArgs>({
  id: 'transition.applyAll',
  label: 'Aplicar a Todos',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    const base = baseDoc(draft);
    const from = viewSlide(base, args.slide)?.transition;
    const all = chapterSlidesOf(base, args.slide);
    for (const id of all) requireLoaded(draft, id);
    for (const id of all) {
      if (id === args.slide) continue;
      const s = draftSlide(draft, id);
      if (!from) {
        if (s.transition !== undefined) delete s.transition;
      } else if (!deepEqual(viewSlide(base, id)?.transition, from)) s.transition = { ...from } as Draft<Transition>;
    }
  },
});

// ---------------------------------------------------------------------------
// Avançar Slide
// ---------------------------------------------------------------------------

/** Objetos do slide que têm clique (ação, link de trecho ou gatilho de animação) e NÃO são `ui`. */
export function clickableWithoutUi(doc: EditorDoc, slide: SlideId): { id: ObjectId; name: string }[] {
  const s = viewSlide(doc, slide);
  if (!s) return [];
  const triggers = new Set((s.timeline?.interactive ?? []).map((q) => q.trigger));
  const out: { id: ObjectId; name: string }[] = [];
  walkObjects(doc, slide, (o) => {
    if (o.ui) return;
    const click =
      !!o.on?.click?.length ||
      triggers.has(o.id) ||
      (o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => !!r.link?.click?.length)));
    if (click) out.push({ id: o.id, name: o.name });
  });
  return out;
}

export interface SetAdvanceArgs {
  slides?: readonly SlideId[];
  /** "Ao tocar em qualquer lugar". */
  tapAnywhere?: boolean;
  /**
   * W19 (PPTX-08): "Ao clicar com o mouse" (`advance.onClick`, o `advClick` do PowerPoint): fora do quiosque
   * (`player.kiosk` desligado — jogos importados de apresentações comuns), tocar no fundo do slide avança.
   */
  onClick?: boolean;
  /** "Após" (ms); `null` = desligado. */
  afterMs?: Ms | null;
  /**
   * Ao LIGAR o "tocar em qualquer lugar": os objetos com clique continuam recebendo o toque (`ui`
   * no mesmo comando). Padrão: sim (docs/EDITOR.md §11.4 regra 2).
   */
  markUi?: boolean;
}

export const setAdvance = defineCommand<SetAdvanceArgs>({
  id: 'transition.advance',
  label: (a) =>
    a.tapAnywhere !== undefined
      ? 'Ao Tocar em Qualquer Lugar'
      : a.onClick !== undefined && a.afterMs === undefined
        ? 'Ao Clicar com o Mouse'
        : 'Avançar Slide Após',
  apply(draft, args, ctx) {
    const slides = targetSlides(args.slides, ctx.selection);
    if (args.afterMs !== undefined && args.afterMs !== null && !(args.afterMs >= 0)) {
      throw new CommandError('Tempo inválido.');
    }
    for (const id of slides) requireLoaded(draft, id);
    const base = baseDoc(draft);
    let marked = 0;
    for (const id of slides) {
      const s = draftSlide(draft, id);
      const before = viewSlide(base, id)?.advance ?? { onClick: false };
      const next = { ...before };
      if (args.tapAnywhere === true) {
        next.tapAnywhere = true;
        if (!before.tapAnywhere && args.markUi !== false) {
          for (const o of clickableWithoutUi(base, id)) {
            if (patchObject(draft, id, o.id, { ui: true })) marked++;
          }
        }
      } else if (args.tapAnywhere === false) delete next.tapAnywhere;
      if (args.onClick !== undefined) next.onClick = args.onClick;
      if (args.afterMs === null) delete next.afterMs;
      else if (args.afterMs !== undefined) next.afterMs = args.afterMs;
      if (!deepEqual(before, next)) s.advance = next as Draft<Slide['advance']>;
    }
    if (marked) {
      ctx.warn(
        marked === 1
          ? 'O objeto com clique continua recebendo o toque mesmo com "Ao tocar em qualquer lugar" (Recebe Toque).'
          : `${marked} objetos com clique continuam recebendo o toque mesmo com "Ao tocar em qualquer lugar" (Recebe Toque).`,
      );
    }
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'transition.set': (f) => [
    { slides: [f.slide, f.otherSlide], type: 'morph' },
    { slides: [f.slide], type: 'push', dir: 'l', ms: 1250 },
    { slides: [f.slide], type: 'fade', throughBlack: true, ms: 300 },
  ],
  // o projeto sintético não tem transição (aplicar "nenhuma" a todos não muda nada); o teste próprio
  // (test/transition-commands.test.ts) cobre validade, integridade e desfazer
  'transition.applyAll': 'skip',
  'transition.advance': () => [
    { slides: ['b.s1'], tapAnywhere: true },
    { slides: ['a.s7'], tapAnywhere: false, afterMs: 2000 },
    { slides: ['a.s2', 'a.s4'], afterMs: 0, markUi: false, tapAnywhere: true },
    { slides: ['a.s7'], onClick: true },
  ],
};
