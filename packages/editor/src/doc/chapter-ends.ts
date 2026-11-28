/**
 * A LIGAÇÃO DO FIM DO CAPÍTULO ACOMPANHA O ÚLTIMO SLIDE (W19, correção final do autor-02) — PURO.
 *
 * O "Ao terminar este capítulo" (`chapter-flow.ts`) é gravado nas ações do toque do ÚLTIMO slide visível do capítulo
 * (`[completeChapter, goto <início do próximo>]` ou `[completeChapter, next]`). Ele ficava preso no slide que era o
 * último NO MOMENTO: Novo Capítulo "A Travessia" e "O Retorno" e só depois as falas pelo Modo Roteiro (o fluxo do
 * próprio achado) — o slide em branco de A Travessia guardava a ligação, as falas novas copiavam o avanço dele (a Nova
 * Fala copia `advance`) e, no jogo, o 1º toque em A Travessia pulava o capítulo inteiro e já o marcava concluído. O
 * mesmo com Novo Slide, Duplicar, colar, mover, ocultar ou excluir o fim.
 *
 * A regra (depois de TODO comando que muda capítulos/seções — `runCommand`, `command.ts`): para cada capítulo cujo
 * último slide visível MUDOU e cujo fim antigo tinha a ligação (`isEndLink`),
 * - a ligação vai para o fim novo, se ele avança pelo toque ("Ao tocar em qualquer lugar") e não tem ações próprias
 *   (sem ações, só "próximo", a MESMA ligação copiada, ou — cópia nova do comando — a ligação do fim de onde veio);
 * - o fim novo que é um PASSO que avança sozinho (`isPassThrough`: o "Novo passo de movimento") GUARDA a ligação
 *   (inerte nele) e a entrega ao slide que vier depois — falas, passo, falas não perde o "Ao terminar" (V08-salve);
 * - o fim antigo e os slides NOVOS do comando no capítulo que copiaram a ligação voltam ao "próximo" (`[next]`; o
 *   passo que só guardava volta a não ter ações no toque);
 * - o fim novo que não pode receber (menu de botões, ações próprias, ainda carregando): a ligação sai do antigo do
 *   mesmo jeito (senão ele pularia os slides novos) e a barra diz o que fazer.
 *
 * Vale também para a ligação que não foi o editor que gravou, desde que tenha a mesma forma (por exemplo o fim de um
 * jogo importado, "Marcar concluído" + "Encerrar"): continuar a história depois do último slide leva o fim junto, e as
 * falas novas ficam alcançáveis.
 *
 * Tudo no MESMO comando (os patches entram na mesma entrada de desfazer). Fora disso nada muda: slides antigos no meio do
 * capítulo com ações escritas pelo autor (um final alternativo no meio) ficam como estão.
 */
import type { Draft } from 'immer';
import type { Action, ChapterId, Project, Slide, SlideId } from '@vnbobo/format';
import type { EditorDoc } from './model.ts';

type Chapter = Project['chapters'][number];

/** O último slide VISÍVEL do capítulo (pelos `Section.hidden`, que acompanham os slides). */
export function chapterEndSlide(project: Project, chapter: ChapterId): SlideId | null {
  const c = project.chapters.find((x) => x.id === chapter);
  return c ? endOf(c) : null;
}

function endOf(c: Chapter): SlideId | null {
  for (let si = c.sections.length - 1; si >= 0; si--) {
    const s = c.sections[si] as Chapter['sections'][number];
    const hidden = s.hidden?.length ? new Set(s.hidden) : null;
    for (let k = s.slides.length - 1; k >= 0; k--) {
      const id = s.slides[k] as SlideId;
      if (!hidden?.has(id)) return id;
    }
  }
  return null;
}

const plainAction = (a: Action): boolean => a.when === undefined && a.note === undefined;

/** Navegações que a ligação do fim usa (`chapter-flow.ts`) ou que o autor poria à mão no fim. */
const END_NAV: ReadonlySet<Action['do']> = new Set(['next', 'endShow', 'goto', 'startChapter']);

/**
 * As ações do toque são a LIGAÇÃO do fim de `chapter`? Exatamente duas, sem condição: "Marcar capítulo concluído" (deste
 * capítulo) e UMA navegação (seguir para o próximo, voltar).
 */
export function isEndLink(tap: readonly Action[] | undefined, chapter: ChapterId): boolean {
  if (!tap || tap.length !== 2) return false;
  const done = tap.findIndex(
    (a) => a.do === 'completeChapter' && plainAction(a) && (a.chapter === undefined || a.chapter === chapter),
  );
  if (done < 0) return false;
  const go = tap[1 - done] as Action;
  return plainAction(go) && END_NAV.has(go.do);
}

/** O toque só avança (sem ações, ou só "próximo"): o slide pode receber a ligação. */
export function isPlainTap(tap: readonly Action[] | undefined): boolean {
  if (!tap || tap.length === 0) return true;
  const only = tap.length === 1 ? (tap[0] as Action) : null;
  return !!only && only.do === 'next' && plainAction(only);
}

/**
 * Slide de PASSAGEM: avança sozinho (`afterMs`, o "Novo passo de movimento"), sem o toque, sem ações próprias no toque
 * e sem escolhas. No fim do capítulo ele GUARDA a ligação (inerte nele — o runtime só roda `tapActions` em slide
 * `tapAnywhere`) para entregá-la ao slide que vier depois (a fala seguinte ao passo). Sem isso a ligação se perdia no
 * 1º passo do fim (V08-salve: falas, passo, falas — o capítulo deixava de ser marcado como concluído).
 */
export function isPassThrough(slide: Slide): boolean {
  const a = slide.advance;
  return a.tapAnywhere !== true && a.afterMs !== undefined && isPlainTap(a.tapActions) && !slide.choices;
}

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

interface EndMove {
  readonly chapter: Chapter;
  /** O capítulo ANTES do comando (onde o fim antigo estava). */
  readonly was: Chapter;
  readonly from: SlideId;
  readonly to: SlideId;
  readonly tap: readonly Action[];
}

export interface ChapterEndFollow {
  /** A receita do Immer (roda sobre o documento DEPOIS do comando). */
  readonly recipe: (draft: Draft<EditorDoc>) => void;
  /** Avisos para a barra (o fim novo que não pôde receber a ligação). */
  readonly messages: readonly string[];
}

/** Nome curto de um slide para a barra: "slide 7 (Fim)". */
function slideLabel(doc: EditorDoc, chapter: Chapter, id: SlideId): string {
  let n = 0;
  for (const s of chapter.sections) {
    const i = s.slides.indexOf(id);
    if (i >= 0) {
      n += i + 1;
      const name = doc.slides[id]?.name;
      return name ? `slide ${n} ("${name}")` : `slide ${n}`;
    }
    n += s.slides.length;
  }
  return id;
}

/**
 * O que fazer depois de um comando para a ligação do fim acompanhar o último slide de cada capítulo (regras no topo do
 * arquivo), ou `null` (nada a fazer — o caso comum: o comando não mexeu em capítulos/seções, ou nenhum fim com ligação
 * mudou).
 */
export function followChapterEnds(before: EditorDoc, after: EditorDoc): ChapterEndFollow | null {
  if (before.project.chapters === after.project.chapters) return null;
  const old = new Map(before.project.chapters.map((c) => [c.id, c] as const));
  const moves: EndMove[] = [];
  for (const c of after.project.chapters) {
    const was = old.get(c.id);
    if (!was) continue;
    const from = endOf(was);
    const to = endOf(c);
    if (!from || !to || from === to) continue;
    const tap = before.slides[from]?.advance.tapActions;
    if (!tap || !isEndLink(tap, c.id)) continue;
    moves.push({ chapter: c, was, from, to, tap });
  }
  if (!moves.length) return null;
  const targets = new Set(moves.map((m) => m.to));
  const sources = new Set(moves.map((m) => m.from));
  // quem volta ao "próximo": o fim antigo (se o comando não mexeu nas ações dele) e as cópias novas da ligação
  const reset = new Set<SlideId>();
  const give: { to: SlideId; tap: readonly Action[] }[] = [];
  const messages: string[] = [];
  for (const m of moves) {
    const fromNow = after.slides[m.from];
    if (fromNow && !targets.has(m.from) && same(fromNow.advance.tapActions, m.tap)) reset.add(m.from);
    for (const s of m.chapter.sections)
      for (const id of s.slides) {
        if (id === m.to || id in before.slides) continue;
        if (same(after.slides[id]?.advance.tapActions, m.tap)) reset.add(id);
      }
    const dest = after.slides[m.to];
    const tappable = !!dest && dest.advance.tapAnywhere === true;
    const takes =
      !!dest &&
      (tappable
        ? isPlainTap(dest.advance.tapActions) ||
          same(dest.advance.tapActions, m.tap) ||
          sources.has(m.to) ||
          // uma CÓPIA nova do comando (colar/duplicar) que trouxe a ligação do fim de onde veio
          (!(m.to in before.slides) && isEndLink(dest.advance.tapActions, m.chapter.id))
        : // o passo que avança sozinho GUARDA a ligação até vir um slide depois dele
          isPassThrough(dest) || same(dest.advance.tapActions, m.tap));
    if (takes) {
      if (!same(dest.advance.tapActions, m.tap)) give.push({ to: m.to, tap: m.tap });
      if (!tappable)
        messages.push(
          `O último slide de "${m.chapter.title}" agora avança sozinho (${slideLabel(after, m.chapter, m.to)}): o que acontece ao terminar o capítulo fica guardado nele e passa para o próximo slide que você puser depois. Se o capítulo terminar nele, termine com um slide que espera o toque.`,
        );
      continue;
    }
    const was = slideLabel(before, m.was, m.from);
    messages.push(
      dest
        ? `O fim de "${m.chapter.title}" agora é o ${slideLabel(after, m.chapter, m.to)}, que não avança pelo toque (ou tem ações próprias): o que acontece ao terminar o capítulo saiu do ${was} (senão ele pularia os slides de depois). Ponha no último slide um botão com Hiperlink para o 1º slide do próximo capítulo (Ctrl+K) e a ação "Marcar capítulo concluído".`
        : `O fim de "${m.chapter.title}" mudou para um slide que ainda está carregando: o que acontece ao terminar o capítulo saiu do ${was}. Confira em Renomear Capítulo… › "Ao terminar este capítulo".`,
    );
  }
  for (const m of moves) reset.delete(m.to);
  if (!reset.size && !give.length && !messages.length) return null;
  return {
    messages,
    recipe(draft) {
      for (const id of reset) {
        const s = draft.slides[id] as Draft<Slide> | undefined;
        if (!s) continue;
        // o que avança pelo toque volta a só avançar; o passo que só GUARDAVA a ligação volta a não ter ações no toque
        if (s.advance.tapAnywhere === true) s.advance = { ...s.advance, tapActions: [{ do: 'next' }] };
        else delete s.advance.tapActions;
      }
      for (const g of give) {
        const s = draft.slides[g.to] as Draft<Slide>;
        s.advance = { ...s.advance, tapActions: JSON.parse(JSON.stringify(g.tap)) as Draft<Action>[] };
      }
    },
  };
}
