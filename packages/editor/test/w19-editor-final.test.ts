// @vitest-environment node
/**
 * W19 — CORREÇÃO FINAL do grupo editor (o que o verificador achou no conserto):
 *
 * - autor-02 (major): a ligação do fim do capítulo ([Marcar concluído, ir ao 1º slide do próximo]) ficava no slide que
 *   era o último NO MOMENTO. No fluxo do próprio achado — Novo Capítulo "A Travessia", Novo Capítulo "O Retorno" e só
 *   depois as falas pelo Modo Roteiro e um Novo Slide — o 1º toque em A Travessia pulava o capítulo inteiro. Agora ela
 *   ACOMPANHA o último slide visível (Novo Slide, Nova Fala, Modo Roteiro, Duplicar, mover, ocultar, excluir; desfazer
 *   volta junto);
 * - autor-02: "Voltar à tela de título" só é verdade no capítulo do começo do jogo — nos outros o fim vai ao 1º slide do
 *   jogo (a regra do runtime, `endShowDestination`);
 * - autor-02 (trava): a tela Capítulos da PRÉVIA mostra o capítulo travado como o jogo ("(bloqueado)");
 * - autor-08: o nome do item do Inventário com 2 linhas reservadas (a 2ª linha caía em cima da fileira de baixo).
 *
 * Projetos SINTÉTICOS (o modelo "Novela visual" do editor e a fixture `logic` do formato). A contraprova roda ESTE
 * arquivo no código do conserto anterior: os exports novos entram por NAMESPACE (`undefined` antes — o caso falha na
 * asserção, não na carga do arquivo).
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  resolveSequential,
  type Action,
  type ChapterId,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { novelaVisualVn } from '../templates/projects.ts';
import type { ComponentContext } from '../src/components/form/def.ts';
import * as inventory from '../src/components/inventory/model.ts';
import { componentDef } from '../src/components/registry.ts';
import { runCommand, type CommandContext } from '../src/doc/command.ts';
import * as chapterFlow from '../src/doc/commands/chapter-flow.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { setSlideLayout } from '../src/doc/commands/layouts.ts';
import { addChapter, setChapter } from '../src/doc/commands/sections.ts';
import { newStep } from '../src/doc/commands/link.ts';
import { addLineHere, newLine, setLineText } from '../src/doc/commands/speech.ts';
import { deleteSlides, duplicateSlides, moveSlides, newSlide, setSlidesHidden } from '../src/doc/commands/slides.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { runBatch } from '../src/doc/transaction.ts';
import * as session from '../src/preview/session.ts';
import { parseScript } from '../src/script/parse.ts';
import { pasteSteps } from '../src/script/paste.ts';
import { planPaste } from '../src/script/plan.ts';
import { logicDoc, savedProblems } from './logic-support.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid(1_950_000_000_000);
const cmdCtx = (slide: SlideId | null = null): CommandContext => ({
  selection: slide ? { slide, slides: [slide], objects: [] } : EMPTY_SELECTION,
  newUlid: ulid,
  now: 0,
});
const novela = (): EditorDoc => {
  const { project, sections } = novelaVisualVn();
  return createDoc(project, sections);
};
const raw = (doc: EditorDoc, id: SlideId): Slide => doc.slides[id] as Slide;
const tapOf = (doc: EditorDoc, id: SlideId): readonly Action[] | undefined => raw(doc, id).advance.tapActions;
const chapterNamed = (doc: EditorDoc, title: string) => doc.project.chapters.find((c) => c.title === title)!;
const slidesOf = (doc: EditorDoc, chapter: ChapterId): SlideId[] =>
  doc.project.chapters.find((c) => c.id === chapter)!.sections.flatMap((s) => s.slides);
const completing = (doc: EditorDoc, chapter: ChapterId): SlideId[] =>
  slidesOf(doc, chapter).filter((id) => (tapOf(doc, id) ?? []).some((a) => a.do === 'completeChapter'));
const link = (to: SlideId): Action[] => [{ do: 'completeChapter' }, { do: 'goto', slide: to }];

/**
 * Joga PELO TOQUE a partir de `from` (o que o jogador faz num slide "Ao tocar em qualquer lugar"): as ações do toque
 * (ausentes = próximo), `next` na ordem do capítulo (pulando os ocultos), `goto`; para no fim do capítulo sem ligação, num
 * slide que não avança pelo toque ou depois de `max` passos.
 */
function playByTap(doc: EditorDoc, from: SlideId, max = 60): { path: SlideId[]; completed: SlideId[] } {
  const index = buildProjectIndex(doc.project);
  const path: SlideId[] = [from];
  const completed: SlideId[] = [];
  let cur = from;
  for (let n = 0; n < max; n++) {
    const s = raw(doc, cur);
    if (!s.advance.tapAnywhere) {
      // o passo de movimento avança sozinho ("após as animações") — o runtime NÃO roda `tapActions` nele
      if (s.advance.afterMs === undefined || s.choices) break;
      const to = resolveSequential(index, cur, 'next');
      if (!to) break;
      path.push(to);
      cur = to;
      continue;
    }
    let to: SlideId | null = null;
    for (const a of s.advance.tapActions ?? [{ do: 'next' } as Action]) {
      if (a.do === 'completeChapter') completed.push(cur);
      else if (a.do === 'next') {
        to = resolveSequential(index, cur, 'next');
        break;
      } else if (a.do === 'goto') {
        to = a.slide;
        break;
      } else break;
    }
    if (!to) break;
    path.push(to);
    cur = to;
  }
  return { path, completed };
}

/** "Slides que o jogador nunca alcança" do Verificar (`flow.unreachable`). */
const unreachable = (doc: EditorDoc): string[] =>
  verifyProject(doc.project, sectionFiles(doc))
    .issues.filter((i) => i.code === 'flow.unreachable')
    .map((i) => i.slideId ?? '?');

/** Modo Roteiro: cola `text` depois de `after` (o lote do colar, como a janela faz). */
function pasteScript(doc: EditorDoc, after: SlideId, text: string): EditorDoc {
  const parse = parseScript({ text, names: doc.project.characters.map((c) => c.name) });
  const plan = planPaste(parse, doc.project.characters);
  return runBatch(doc, pasteSteps(doc, plan, { after }), {
    selection: { slide: after, slides: [after], objects: [] },
    newUlid: ulid,
    now: 0,
  }).tx.doc;
}

/** Os dois capítulos novos do achado: A Travessia (seguir + trava) e O Retorno (seguir), com as opções padrão. */
function twoChapters(): { doc: EditorDoc; trav: ChapterId; ret: ChapterId; travStart: SlideId; retStart: SlideId } {
  let doc = novela();
  doc = runCommand(
    doc,
    addChapter,
    { title: 'A Travessia', linkPrevious: true, lockUntilPrevious: true },
    cmdCtx('cap1.s5'),
  ).doc;
  const trav = chapterNamed(doc, 'A Travessia');
  doc = runCommand(doc, addChapter, { title: 'O Retorno', after: trav.id, linkPrevious: true }, cmdCtx(trav.start)).doc;
  const ret = chapterNamed(doc, 'O Retorno');
  return { doc, trav: trav.id, ret: ret.id, travStart: trav.start, retStart: ret.start };
}

// ---------------------------------------------------------------------------------------------
// autor-02 (major) — a ligação do fim acompanha o último slide
// ---------------------------------------------------------------------------------------------

describe('W19 autor-02 (correção final) — a ligação do fim do capítulo acompanha o último slide', () => {
  it('o roteiro do achado: 2 Novo Capítulo, depois 5 falas em A pelo Modo Roteiro e um Novo Slide — todas antes de B', () => {
    let { doc, trav, travStart, retStart } = twoChapters();
    // o ponto de partida do achado: o slide em branco de A Travessia é o fim e tem a ligação
    expect(tapOf(doc, travStart)).toEqual(link(retStart));
    // como o autor fez: Layout ▾ Caixa padrão, "Escrever fala neste slide" e a 1ª fala; depois o Modo Roteiro
    doc = runCommand(doc, setSlideLayout, { slides: [travStart], layout: 'fala' }, cmdCtx(travStart)).doc;
    doc = runCommand(doc, addLineHere, { slide: travStart }, cmdCtx(travStart)).doc;
    doc = runCommand(doc, setLineText, { slide: travStart, runs: [{ text: 'Começo do capítulo.' }] }, cmdCtx()).doc;
    expect(tapOf(doc, travStart)).toEqual(link(retStart));
    doc = pasteScript(doc, travStart, 'Ana: um\nBeto: dois\nAna: três\nBeto: quatro\nAna: cinco');
    const lines = slidesOf(doc, trav).slice(1);
    expect(lines).toHaveLength(5);
    const lastLine = lines[4] as SlideId;
    const r = runCommand(doc, newSlide, { after: lastLine }, cmdCtx(lastLine));
    doc = r.doc;
    const extra = (r.selection as { slide: SlideId }).slide;
    expect(slidesOf(doc, trav)).toEqual([travStart, ...lines, extra]);
    // só o ÚLTIMO slide de A marca o capítulo e segue para B; os outros só avançam
    expect(completing(doc, trav)).toEqual([extra]);
    expect(tapOf(doc, extra)).toEqual(link(retStart));
    for (const id of [travStart, ...lines]) expect(tapOf(doc, id)).toEqual([{ do: 'next' }]);
    // jogando do Fim do capítulo 1: todas as falas de A, depois B; A só é concluído no fim
    const play = playByTap(doc, 'cap1.s5');
    expect(play.path).toEqual(['cap1.s5', travStart, ...lines, extra, retStart]);
    expect(play.completed).toEqual(['cap1.s5', extra]);
    // o Verificar não acusa slide inalcançável; o projeto continua válido
    expect(unreachable(doc)).toEqual([]);
    expect(savedProblems(doc)).toEqual([]);
    // a janela Renomear Capítulo mostra a ligação no fim de verdade
    const flow = chapterFlow.chapterFlowOf(doc, trav);
    expect(flow).toMatchObject({ end: extra, atEnd: 'next', completes: true });
  });

  it('falas, passo de movimento, falas no fim: o passo GUARDA a ligação e a entrega à fala seguinte (V08-salve)', () => {
    let { doc, trav, travStart, retStart } = twoChapters();
    doc = runCommand(doc, setSlideLayout, { slides: [travStart], layout: 'fala' }, cmdCtx(travStart)).doc;
    doc = runCommand(doc, addLineHere, { slide: travStart }, cmdCtx(travStart)).doc;
    doc = runCommand(doc, setLineText, { slide: travStart, runs: [{ text: 'Começo.' }] }, cmdCtx()).doc;
    // o passo vira o fim: avança sozinho, então só GUARDA a ligação (inerte nele) — e a barra diz
    const s1 = runCommand(doc, newStep, { after: travStart }, cmdCtx(travStart));
    doc = s1.doc;
    const step1 = (s1.selection as { slide: SlideId }).slide;
    expect(raw(doc, step1).advance.tapAnywhere).not.toBe(true);
    expect(tapOf(doc, step1)).toEqual(link(retStart));
    expect(tapOf(doc, travStart)).toEqual([{ do: 'next' }]);
    expect(s1.messages.join(' ')).toMatch(/avança sozinho.*fica guardado nele/);
    // a fala depois do passo recebe a ligação; o passo volta a não ter ações no toque
    const l2 = runCommand(doc, newLine, { after: step1 }, cmdCtx(step1));
    doc = l2.doc;
    const line2 = (l2.selection as { slide: SlideId }).slide;
    expect(tapOf(doc, line2)).toEqual(link(retStart));
    expect(raw(doc, step1).advance.tapActions).toBeUndefined();
    // de novo: passo + fala
    const s2 = runCommand(doc, newStep, { after: line2 }, cmdCtx(line2));
    doc = s2.doc;
    const step2 = (s2.selection as { slide: SlideId }).slide;
    const l3 = runCommand(doc, newLine, { after: step2 }, cmdCtx(step2));
    doc = l3.doc;
    const line3 = (l3.selection as { slide: SlideId }).slide;
    expect(slidesOf(doc, trav)).toEqual([travStart, step1, line2, step2, line3]);
    expect(completing(doc, trav)).toEqual([line3]);
    for (const id of [step1, step2]) expect(raw(doc, id).advance.tapActions).toBeUndefined();
    // jogando: os passos passam sozinhos, as falas pelo toque; A só é concluído no último slide, depois O Retorno
    const play = playByTap(doc, 'cap1.s5');
    expect(play.path).toEqual(['cap1.s5', travStart, step1, line2, step2, line3, retStart]);
    expect(play.completed).toEqual(['cap1.s5', line3]);
    const issues = verifyProject(doc.project, sectionFiles(doc)).issues;
    expect(issues.filter((i) => i.code === 'flow.unreachable' || i.code === 'flow.inertNav')).toEqual([]);
    expect(savedProblems(doc)).toEqual([]);
  });

  it('Novo Slide, desfazer/refazer, ocultar/mostrar, excluir e Duplicar o fim (pelo store): sempre no último visível', () => {
    const store = createEditorStore({ newUlid: seqUlid(1_960_000_000_000), idle: null });
    store.getState().open(twoChapters().doc, 'teste');
    const st = () => store.getState();
    const doc = () => st().doc as EditorDoc;
    const travId = chapterNamed(doc(), 'A Travessia').id;
    const travStart = chapterNamed(doc(), 'A Travessia').start;
    const retStart = chapterNamed(doc(), 'O Retorno').start;
    // Novo Slide depois do fim
    st().select({ slide: travStart, slides: [travStart], objects: [] });
    expect(st().dispatch(newSlide, { after: travStart })).toBe(true);
    const x = st().selection.slide as SlideId;
    expect(completing(doc(), travId)).toEqual([x]);
    expect(tapOf(doc(), travStart)).toEqual([{ do: 'next' }]);
    // desfazer volta a ligação ao slide em branco (uma entrada só); refazer leva de novo
    expect(st().undo()).toBe(true);
    expect(tapOf(doc(), travStart)).toEqual(link(retStart));
    expect(doc().slides[x]).toBeUndefined();
    expect(st().redo()).toBe(true);
    expect(completing(doc(), travId)).toEqual([x]);
    // ocultar o fim: a ligação volta ao último VISÍVEL; mostrar: vai de novo
    expect(st().dispatch(setSlidesHidden, { ids: [x], hidden: true })).toBe(true);
    expect(completing(doc(), travId)).toEqual([travStart]);
    expect(tapOf(doc(), x)).toEqual([{ do: 'next' }]);
    expect(st().dispatch(setSlidesHidden, { ids: [x], hidden: false })).toBe(true);
    expect(completing(doc(), travId)).toEqual([x]);
    // excluir o fim: a ligação não se perde
    expect(st().dispatch(deleteSlides, { ids: [x], unsaved: [x] })).toBe(true);
    expect(tapOf(doc(), travStart)).toEqual(link(retStart));
    // Duplicar o fim: a cópia é o fim novo; o original volta a só avançar
    expect(st().dispatch(duplicateSlides, { ids: [travStart] })).toBe(true);
    const copy = slidesOf(doc(), travId)[1] as SlideId;
    expect(completing(doc(), travId)).toEqual([copy]);
    expect(tapOf(doc(), copy)).toEqual(link(retStart));
    expect(savedProblems(doc())).toEqual([]);
  });

  it('mover o fim para o meio: o último de agora recebe; o fim novo que não avança pelo toque — a barra diz', () => {
    // novela + A Travessia ligado: o Fim (cap1.s5) leva a A Travessia
    let doc = runCommand(novela(), addChapter, { title: 'A Travessia', linkPrevious: true }, cmdCtx('cap1.s5')).doc;
    const travStart = chapterNamed(doc, 'A Travessia').start;
    // o Fim vai para antes da Escolha: o último passa a ser a ESCOLHA (botões, não avança pelo toque)
    const moved = runCommand(
      doc,
      moveSlides,
      { ids: ['cap1.s5'], to: { chapter: 'cap1', section: 'cenas', index: 2 } },
      cmdCtx('cap1.s5'),
    );
    // a ligação sai do Fim (ele pularia a Escolha) e a barra diz o que fazer no último slide
    expect(tapOf(moved.doc, 'cap1.s5')).toEqual([{ do: 'next' }]);
    expect(tapOf(moved.doc, 'cap1.s4')).toBeUndefined();
    expect(moved.messages.join(' ')).toMatch(
      /O fim de "Capítulo 1" agora é o slide 5 \("Escolha"\).*saiu do slide 5 \("Fim"\).*Hiperlink/,
    );
    // mover um slide de toque para depois do Fim: ele vira o fim e RECEBE a ligação (sem aviso)
    const r = runCommand(
      doc,
      moveSlides,
      { ids: ['cap1.s3'], to: { chapter: 'cap1', section: 'cenas', index: 4 } },
      cmdCtx('cap1.s3'),
    );
    expect(r.messages).toEqual([]);
    expect(tapOf(r.doc, 'cap1.s3')).toEqual(link(travStart));
    expect(tapOf(r.doc, 'cap1.s5')).toEqual([{ do: 'next' }]);
    // colar o Fim do capítulo 1 (com a ligação PARA A Travessia) no fim de A Travessia: a cópia é o fim novo de A e
    // recebe a ligação DE A (para O Retorno) — não a que veio, que levaria A de volta ao começo dela mesma
    const two = twoChapters();
    const pasted = runCommand(
      two.doc,
      duplicateSlides,
      { ids: ['cap1.s5'], to: { chapter: two.trav, section: 'principal', index: 1 } },
      cmdCtx('cap1.s5'),
    );
    const copy = slidesOf(pasted.doc, two.trav)[1] as SlideId;
    expect(tapOf(pasted.doc, copy)).toEqual(link(two.retStart));
    expect(completing(pasted.doc, two.trav)).toEqual([copy]);
    expect(tapOf(pasted.doc, 'cap1.s5')).toEqual(link(two.travStart));
  });

  it('sem ligação nada muda; inserir no meio não mexe no fim; um final alternativo do autor no meio fica', () => {
    // capítulo sem ligação: Novo Slide depois do Fim não escreve ações
    let doc = novela();
    const r = runCommand(doc, newSlide, { after: 'cap1.s5' }, cmdCtx('cap1.s5'));
    expect(tapOf(r.doc, 'cap1.s5')).toEqual([{ do: 'next' }]);
    expect(r.patches.length).toBeGreaterThan(0);
    // inserir no MEIO não muda o fim: a ligação fica no Fim
    doc = runCommand(doc, addChapter, { title: 'A Travessia', linkPrevious: true }, cmdCtx('cap1.s5')).doc;
    const travStart = chapterNamed(doc, 'A Travessia').start;
    const mid = runCommand(doc, newSlide, { after: 'cap1.s2' }, cmdCtx('cap1.s2'));
    expect(tapOf(mid.doc, 'cap1.s5')).toEqual(link(travStart));
    expect(completing(mid.doc, 'cap1')).toEqual(['cap1.s5']);
    // um "final alternativo" que o autor escreveu no MEIO (cap1.s3) fica como está quando o fim muda
    const files = sectionFiles(doc).map((sf) => ({
      ...sf,
      slides: sf.slides.map((x) =>
        x.id === 'cap1.s3' ? { ...x, advance: { ...x.advance, tapActions: link(travStart) } } : x,
      ),
    }));
    const alt = runCommand(createDoc(doc.project, files), newSlide, { after: 'cap1.s5' }, cmdCtx('cap1.s5'));
    const x = (alt.selection as { slide: SlideId }).slide;
    expect(tapOf(alt.doc, 'cap1.s3')).toEqual(link(travStart));
    expect(completing(alt.doc, 'cap1')).toEqual(['cap1.s3', x]);
  });
});

// ---------------------------------------------------------------------------------------------
// autor-02 — "Voltar à tela de título" só onde é verdade
// ---------------------------------------------------------------------------------------------

describe('W19 autor-02 (correção final) — a saída do capítulo diz para onde o jogo vai', () => {
  it('capítulo do começo do jogo: tela de título; os outros: o 1º slide do jogo (runtime endShowDestination)', () => {
    const two = twoChapters();
    const { trav, ret } = two;
    // F8.04: "só o capítulo do começo volta ao título" é a regra `lastChapterEnd: 'start'` (a da F0); sem o campo, um
    // jogo do editor vai ao título em qualquer capítulo (decisão W19 — os 8 casos: f8-title-exit)
    const f0 = { ...two.doc.project, player: { ...two.doc.project.player, lastChapterEnd: 'start' as const } };
    const doc = createDoc(f0, sectionFiles(two.doc));
    expect(chapterFlow.chapterExitOf(two.doc, ret)).toEqual({ kind: 'title' });
    expect(typeof chapterFlow.chapterExitOf).toBe('function');
    expect(chapterFlow.chapterExitOf(doc, 'cap1')).toEqual({ kind: 'title' });
    expect(chapterFlow.chapterExitOf(doc, ret)).toEqual({ kind: 'start', slide: doc.project.start });
    expect(chapterFlow.chapterExitLabel(doc, chapterFlow.chapterExitOf(doc, 'cap1'))).toBe('Voltar à tela de título');
    expect(chapterFlow.chapterExitLabel(doc, chapterFlow.chapterExitOf(doc, trav))).toBe(
      'Voltar ao começo do jogo (slide 1 de "Capítulo 1")',
    );
    // "recomeçar" (onEnd: loop) também é dito
    const loop = runCommand(doc, setChapter, { chapter: ret, onEnd: 'loop' }, cmdCtx()).doc;
    expect(chapterFlow.chapterExitLabel(loop, chapterFlow.chapterExitOf(loop, ret))).toBe('Recomeçar este capítulo');
  });
});

// ---------------------------------------------------------------------------------------------
// autor-02 (trava) — a tela Capítulos da prévia
// ---------------------------------------------------------------------------------------------

describe('W19 autor-02 (correção final) — a tela Capítulos da PRÉVIA trava como o jogo', () => {
  it('A Travessia travada até concluir o Capítulo 1 no perfil da prévia; condição quebrada = liberado', () => {
    const { doc } = twoChapters();
    expect(typeof session.previewChapterRows).toBe('function');
    const profile = emptyPlayerProfile(doc.project.id);
    const rows = () =>
      session
        .previewChapterRows(doc.project, profile)
        .map((r) => `${r.chapter.title}:${r.unlocked ? 'livre' : 'trava'}`);
    expect(rows()).toEqual(['Capítulo 1:livre', 'A Travessia:trava', 'O Retorno:livre']);
    profile.completedChapters.push('cap1');
    expect(rows()).toEqual(['Capítulo 1:livre', 'A Travessia:livre', 'O Retorno:livre']);
    const broken = {
      chapters: doc.project.chapters.map((c) => (c.title === 'O Retorno' ? { ...c, unlockWhen: 'completed(' } : c)),
    };
    expect(session.previewChapterRows(broken, emptyPlayerProfile('x')).map((r) => r.unlocked)).toEqual([
      true,
      false,
      true,
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// autor-08 — o nome do item cabe (2 linhas reservadas)
// ---------------------------------------------------------------------------------------------

describe('W19 autor-08 (correção final) — o nome do item do Inventário cabe embaixo da casa', () => {
  const generate = (names: string[]) => {
    const doc = logicDoc({ tables: true });
    const d = componentDef('inventory')!;
    const ctx: ComponentContext = { doc, slide: 'jogo.s2', stage: stageOf(doc), selected: [], root: null };
    const value = d.create(ctx) as inventory.InventoryValue;
    value.items = names.map((name) => ({ key: '', name, image: null }));
    const out = d.generate(ctx, value, null) as {
      root: {
        children?: readonly {
          kind: string;
          y: number;
          h: number;
          control?: { type: string; style: { size: number } };
        }[];
      };
      warnings?: readonly string[];
    };
    return { out, ctx };
  };

  it('a etiqueta tem 2 linhas de 19 pt e a fileira de baixo começa depois dela; ≥ 12 px no celular', () => {
    const { out, ctx } = generate(['Chave dourada', 'Lanterna velha', 'Mapa']);
    const kids = out.root.children ?? [];
    const labels = kids.filter((o) => o.control?.type === 'label');
    const frames = kids.filter((o) => o.kind === 'shape');
    expect(labels.length).toBe(8);
    const size = labels[0]!.control!.style.size;
    expect(size * Math.min(800 / ctx.stage.w, 360 / ctx.stage.h)).toBeGreaterThanOrEqual(12);
    // 2 linhas na entrelinha normal da Carlito (≈ 1,22) cabem na etiqueta
    for (const l of labels) expect(l.h).toBeGreaterThanOrEqual(2 * 1.22 * size);
    // a etiqueta da 1ª fileira acaba antes da casa da 2ª fileira começar
    const rowTwo = Math.min(...frames.filter((f) => f.y > 0).map((f) => f.y));
    for (const l of labels.filter((x) => x.y < rowTwo)) expect(l.y + l.h).toBeLessThanOrEqual(rowTwo);
    // nomes de 2 palavras (até 15 letras) cabem: sem aviso de tamanho
    expect((out.warnings ?? []).filter((w) => /não cabe|passa da altura/.test(w))).toEqual([]);
  });

  it('a estimativa: "Bilhete de trem" (15 letras) cabe; uma palavra mais larga que a casa não — e a barra diz', () => {
    expect(typeof inventory.itemNameFits).toBe('function');
    for (const n of ['Chave dourada', 'Lanterna velha', 'Moeda de ouro', 'Bilhete de trem', 'Carta da avó'])
      expect(inventory.itemNameFits(n)).toBe(true);
    expect(inventory.itemNameFits('Paralelepípedo')).toBe(false);
    expect(inventory.itemNameFits('Um nome bem comprido de três linhas')).toBe(false);
    const { out } = generate(['Mapa', 'Paralelepípedo']);
    expect((out.warnings ?? []).join(' ')).toMatch(/"Paralelepípedo" não cabe embaixo da casa/);
  });
});
