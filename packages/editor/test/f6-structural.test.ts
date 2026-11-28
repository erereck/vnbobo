// @vitest-environment node
/**
 * Comandos ESTRUTURAIS com a lógica da F6 (PLANO_F6 L01 (f)) — teste GERADO (semente fixa): todo comando que
 * mexe na lista de slides de uma seção (Ctrl+D, mover entre seções, recortar/colar, excluir, ocultar, aplicar layout,
 * Nova Fala, dividir/remover seção) sobre um slide com "Mostrar na sequência só quando…" (`showWhen`) mantém as cópias da seção
 * (`Section.hidden` E `Section.conditional` — `syncSectionCopies` do formato) e a integridade; desfazer devolve o
 * documento igual. Excluir o slide alvo de uma Regra do Capítulo (com redirecionamento) e excluir o slide do HUD =
 * integridade sem erro, 1 entrada de desfazer cada; Ctrl+D/mover no slide do HUD = recusados com a dica. PELA INTERFACE
 * (verificador da L01): Ctrl+X/Recortar no HUD = recusado com a dica; Excluir e Redirecionar… e Remover Seção e Slides
 * com o HUD = a MESMA pergunta do Delete ("Excluir o HUD do capítulo?"), e confirmar faz a exclusão pedida.
 * Dados SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import {
  checkProjectIntegrity,
  emptySlide,
  ENGINE_ACCEPT,
  forEachProjectReference,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { EditorEnv } from '../src/app/env.tsx';
import { cutSelection } from '../src/clipboard/actions.ts';
import { clipOf } from '../src/clipboard/state.ts';
import { cutRelinks, pasteSlides } from '../src/doc/commands/arrange.ts';
import { setSlideLayout } from '../src/doc/commands/layouts.ts';
import { addSection, deleteSection } from '../src/doc/commands/sections.ts';
import { deleteSlides, duplicateSlides, moveSlides, setSlidesHidden } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { HUD_SLIDE_LOCKED } from '../src/doc/f6.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { deleteSlidesFromUi, deleteSlidesOrAsk, hudDeleteView } from '../src/thumbnails/delete.ts';
import { sectionActions } from '../src/thumbnails/sections.ts';
import { layoutModel } from '../templates/layouts.ts';
import { publishSnapshotOf } from './f6-structural-support.ts';
import { fixtureProject, seqUlid } from './support.ts';

/** RNG com semente (LCG) — o mesmo mundo em toda rodada. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

const SECTIONS = ['a', 'b', 'c'] as const;

/**
 * Projeto sintético: 1 capítulo, 3 seções × 4 slides; `showWhen` e `hidden` sorteados; cada slide com um link
 * (`goto`) para o seguinte; Regra do Capítulo "Quando Vida ≤ 0 → Ir para o último"; o HUD no 1º slide da seção c.
 */
function world(seed: number): { doc: EditorDoc; conditional: SlideId[]; hud: SlideId; ruleTarget: SlideId } {
  const r = rng(seed);
  const { project: base } = fixtureProject();
  const ids = SECTIONS.flatMap((s, si) => Array.from({ length: 4 }, (_, k) => `demo.s${300 + si * 10 + k}`));
  const slides: Slide[] = ids.map((id, i) => {
    const s = emptySlide(id);
    const next = ids[i + 1];
    if (next) s.onEnter = [{ do: 'goto', slide: next, when: 'false' }];
    if (r() < 0.4) s.showWhen = `Vida > ${i}`;
    if (r() < 0.2) s.hidden = true;
    return s;
  });
  const hud = ids[8] as SlideId;
  const hudSlide = slides[8] as Slide;
  hudSlide.hidden = true;
  hudSlide.kind = 'system';
  delete hudSlide.showWhen;
  const ruleTarget = ids[11] as SlideId;
  const project: Project = {
    ...base,
    start: ids[0] as SlideId,
    variables: [{ name: 'Vida', type: 'number', initial: 3, scope: 'series' }],
    // um layout de jogo para o "aplicar layout" (o modelo da galeria, sintético)
    layouts: [layoutModel('pilula')!.build('pilula')],
    chapters: [
      {
        ...base.chapters[0]!,
        start: ids[0] as SlideId,
        sections: SECTIONS.map((s, si) => {
          const list = slides.slice(si * 4, si * 4 + 4);
          const conditional = Object.fromEntries(list.filter((x) => x.showWhen).map((x) => [x.id, x.showWhen!]));
          return {
            id: s,
            title: s.toUpperCase(),
            file: `chapters/demo/${s}.json`,
            slides: list.map((x) => x.id),
            ...(list.some((x) => x.hidden) ? { hidden: list.filter((x) => x.hidden).map((x) => x.id) } : {}),
            ...(Object.keys(conditional).length ? { conditional } : {}),
          };
        }),
        watches: [{ id: 'cw1', when: 'Vida <= 0', actions: [{ do: 'goto', slide: ruleTarget }] }],
        hud: { slide: hud },
      },
    ],
  };
  delete (project.chapters[0] as { pauseSlide?: string }).pauseSlide;
  const files: SectionFile[] = SECTIONS.map((s, si) => ({
    format: 'novelo/1',
    chapter: 'demo',
    section: s,
    slides: slides.slice(si * 4, si * 4 + 4),
  }));
  const doc = createDoc(project, files);
  return { doc, conditional: slides.filter((s) => s.showWhen).map((s) => s.id), hud, ruleTarget };
}

/**
 * Validação + integridade sobre o que seria gravado (PLANO_F6 §1 regra 6), com a guarda da F6 aceitando. `links`:
 * `warning` = o critério do Salvar do editor (link quebrado AVISA — o Excluir que não acha substituto deixa o link
 * quebrado com aviso, desde o E01); padrão estrito.
 */
function problems(doc: EditorDoc, links: 'error' | 'warning' = 'error'): string[] {
  const out: string[] = [];
  const pv = validateProject(doc.project, ENGINE_ACCEPT);
  if (!pv.ok) out.push(...pv.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(f, ENGINE_ACCEPT);
    if (!r.ok) out.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(doc.project, sectionFiles(doc), { danglingSeverity: links }))
    if (i.severity === 'error') out.push(`${i.path}: ${i.message}`);
  return out;
}

function storeOf(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, 'f6');
  return store;
}

type Step = (store: EditorStore, id: SlideId) => boolean;

const STEPS: Record<string, Step> = {
  'Ctrl+D (Duplicar Slide)': (s, id) => s.getState().dispatch(duplicateSlides, { ids: [id] }),
  'mover para outra seção': (s, id) => {
    const sec = s.getState().doc!.project.chapters[0]!.sections.find((x) => !x.slides.includes(id))!;
    return s.getState().dispatch(moveSlides, { ids: [id], to: { chapter: 'demo', section: sec.id, index: 1 } });
  },
  excluir: (s, id) => s.getState().dispatch(deleteSlides, { ids: [id], references: 'retarget' }),
  ocultar: (s, id) => s.getState().dispatch(setSlidesHidden, { ids: [id], hidden: true }),
  'mostrar (reexibir)': (s, id) => s.getState().dispatch(setSlidesHidden, { ids: [id], hidden: false }),
  'aplicar layout': (s, id) => s.getState().dispatch(setSlideLayout, { slides: [id], layout: 'pilula' }),
  'Nova Fala (cópia)': (s, id) => s.getState().dispatch(newLine, { after: id, mode: 'copy' }),
  'Adicionar Seção (dividir antes do slide)': (s, id) => s.getState().dispatch(addSection, { before: id }),
  'Remover Seção (juntar à anterior)': (s, id) => {
    const sec = s.getState().doc!.project.chapters[0]!.sections.find((x) => x.slides.includes(id))!;
    return s.getState().dispatch(deleteSection, { chapter: 'demo', section: sec.id });
  },
  'recortar + colar (mover)': (s, id) => {
    const before = s.getState().doc!;
    const slide = before.slides[id] as Slide;
    if (!s.getState().dispatch(deleteSlides, { ids: [id], references: 'retarget' })) return false;
    const relinks = cutRelinks(before, s.getState().doc!, [id]);
    const after = s.getState().doc!.project.chapters[0]!.sections[0]!.slides[0]!;
    return s.getState().dispatch(pasteSlides, { after, slides: [slide], keepIds: true, relinks });
  },
};

describe('comandos estruturais × "Mostrar na sequência só quando…" (L01 f, gerado)', () => {
  const SEEDS = [1, 2, 3, 5, 8, 13, 21, 34];
  for (const seed of SEEDS)
    it(`semente ${seed}: todo comando, todo slide com showWhen — cópias em dia, integridade, desfazer = igual`, () => {
      const { doc, conditional, hud } = world(seed);
      expect(problems(doc)).toEqual([]);
      let ran = 0;
      for (const id of conditional)
        for (const [name, step] of Object.entries(STEPS)) {
          const store = storeOf(doc);
          if (!step(store, id)) continue; // recusado com motivo (ex.: o capítulo ficaria vazio)
          ran++;
          const now = store.getState().doc!;
          expect(problems(now, 'warning'), `${name} em ${id}`).toEqual([]);
          // a cópia `conditional` de CADA seção = os showWhen dos slides dela
          for (const sec of now.project.chapters[0]!.sections) {
            const want = Object.fromEntries(
              sec.slides.filter((x) => now.slides[x]?.showWhen).map((x) => [x, now.slides[x]!.showWhen]),
            );
            expect(sec.conditional ?? {}, `${name} em ${id}: ${sec.id}`).toEqual(want);
          }
          // o HUD continua de pé (nenhum desses comandos o tira)
          expect(now.project.chapters[0]!.hud?.slide, name).toBe(hud);
          while (store.getState().history.past.length) store.getState().undo();
          expect(store.getState().doc, `${name} em ${id}: desfazer`).toEqual(doc);
        }
      expect(ran).toBeGreaterThan(conditional.length * 4);
    });
});

describe('referências de PROJETO nos comandos estruturais (L01 f)', () => {
  it('excluir o slide ALVO de uma Regra do Capítulo com redirecionamento: a regra vai ao substituto; 1 entrada', () => {
    const { doc, ruleTarget } = world(1);
    const store = storeOf(doc);
    expect(store.getState().dispatch(deleteSlides, { ids: [ruleTarget], references: 'retarget' })).toBe(true);
    expect(store.getState().history.past.length).toBe(1);
    const now = store.getState().doc!;
    expect(problems(now)).toEqual([]);
    const to = now.project.redirects?.slides?.[ruleTarget];
    expect(to).toBeTruthy();
    expect(now.project.chapters[0]!.watches![0]!.actions).toEqual([{ do: 'goto', slide: to }]);
    // nenhuma referência de projeto ao excluído
    const left: string[] = [];
    forEachProjectReference(now.project, (r) => {
      if (r.id === ruleTarget && !r.where.startsWith('redirects')) left.push(r.where);
    });
    expect(left).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('excluir SEM redirecionar: a regra fica quebrada e a barra avisa (o Verificar mostra)', () => {
    const { doc, ruleTarget } = world(1);
    const store = storeOf(doc);
    expect(store.getState().dispatch(deleteSlides, { ids: [ruleTarget] })).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toMatch(/regra do capítulo levava ao slide excluído/);
  });

  it('o "N links agora levam" do Excluir conta as Regras do Capítulo (o MESMO cálculo do comando)', async () => {
    const { deleteLinkPlan } = await import('../src/doc/commands/slides.ts');
    const { doc, ruleTarget } = world(1);
    const plan = deleteLinkPlan(doc, { ids: [ruleTarget] })!;
    // o slide anterior tem um link para ele (onEnter) + a regra do capítulo
    expect(plan.total).toBe(2);
  });

  it('excluir o slide do HUD: limpa `Chapter.hud` na MESMA entrada, com aviso; integridade sem erro', () => {
    const { doc, hud } = world(2);
    const store = storeOf(doc);
    expect(store.getState().dispatch(deleteSlides, { ids: [hud], references: 'retarget' })).toBe(true);
    expect(store.getState().history.past.length).toBe(1);
    const now = store.getState().doc!;
    expect(now.project.chapters[0]!.hud).toBeUndefined();
    expect(problems(now)).toEqual([]);
    expect(store.getState().messages.at(-1)?.text).toMatch(/era o HUD do capítulo/);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('Ctrl+D e mover no slide do HUD: recusados com a dica (o documento não muda)', () => {
    const { doc, hud } = world(3);
    const store = storeOf(doc);
    expect(store.getState().dispatch(duplicateSlides, { ids: [hud] })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toBe(HUD_SLIDE_LOCKED);
    expect(store.getState().dispatch(moveSlides, { ids: [hud], to: { chapter: 'demo', section: 'a', index: 0 } })).toBe(
      false,
    );
    expect(store.getState().doc).toBe(doc);
  });

  it('aplicar layout no slide do HUD: o HUD continua de pé', () => {
    const { doc, hud } = world(8);
    const store = storeOf(doc);
    expect(store.getState().dispatch(setSlideLayout, { slides: [hud], layout: 'pilula' })).toBe(true);
    expect(store.getState().doc!.project.chapters[0]!.hud?.slide).toBe(hud);
    expect(problems(store.getState().doc!)).toEqual([]);
  });

  it('Publicar: a cópia publicada tira a ação de uma Regra do Capítulo que leva ao nada e o HUD inexistente', () => {
    const { doc } = world(5);
    const snap = publishSnapshotOf(doc, (p) => {
      p.chapters[0]!.watches = [{ id: 'cw', when: 'true', actions: [{ do: 'goto', slide: 'demo.nada' }] }];
      p.chapters[0]!.hud = { slide: 'demo.nada2' };
    });
    expect(snap.items.map((i) => `${i.what}:${i.target}`).sort()).toEqual(['chapter.hud:demo.nada2', 'goto:demo.nada']);
    const out = snap.project as Project;
    expect(out.chapters[0]!.watches![0]!.actions).toEqual([]);
    expect(out.chapters[0]!.hud).toBeUndefined();
    expect(snap.described.some((d) => /Regras do Capítulo demo/.test(d))).toBe(true);
  });
});

describe('proteção do HUD PELA INTERFACE (verificador da L01: Ctrl+X, Excluir e Redirecionar…, Remover Seção e Slides)', () => {
  const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
  const hudSection = (doc: EditorDoc, hud: SlideId): string =>
    doc.project.chapters[0]!.sections.find((s) => s.slides.includes(hud))!.id;

  it('Ctrl+X/Recortar (o cutSelection do evento nativo "cut" e do botão) no HUD: recusado com a dica, nada muda', () => {
    const { doc, hud } = world(2);
    const store = storeOf(doc);
    store.getState().select({ slide: hud, slides: [hud], objects: [] });
    store.getState().setView({ focus: 'slides' });
    expect(cutSelection(envOf(store))).toBeNull();
    expect(store.getState().doc).toBe(doc);
    expect(store.getState().messages.at(-1)?.text).toBe(HUD_SLIDE_LOCKED);
    expect(clipOf(store)).toBeNull();
    // com outro slide junto também
    const other = doc.project.chapters[0]!.sections[0]!.slides[0]!;
    store.getState().select({ slide: other, slides: [other, hud], objects: [] });
    expect(cutSelection(envOf(store))).toBeNull();
    expect(store.getState().doc).toBe(doc);
    // um slide comum continua recortando (uma entrada)
    store.getState().select({ slide: other, slides: [other], objects: [] });
    expect(cutSelection(envOf(store))).not.toBeNull();
    expect(store.getState().doc!.slides[other]).toBeUndefined();
    expect(store.getState().history.past.length).toBe(1);
  });

  it('Excluir e Redirecionar… no HUD: a MESMA pergunta (com o destino); confirmar exclui, redireciona e limpa o HUD numa entrada', () => {
    const { doc, hud } = world(3);
    const store = storeOf(doc);
    const env = envOf(store);
    const to = doc.project.chapters[0]!.sections[0]!.slides[1]!;
    expect(deleteSlidesFromUi(env, [hud], to)).toBe(false);
    expect(store.getState().doc).toBe(doc);
    expect(hudDeleteView(store.getState().view)).toEqual({ ids: [hud], retargetTo: to });
    // o "Excluir o HUD" da janela
    expect(deleteSlidesFromUi(env, [hud], to, { hudConfirmed: true })).toBe(true);
    const now = store.getState().doc!;
    expect(now.slides[hud]).toBeUndefined();
    expect(now.project.chapters[0]!.hud).toBeUndefined();
    expect(now.project.redirects?.slides?.[hud]).toBe(to);
    expect(store.getState().history.past.length).toBe(1);
    expect(problems(now)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
  });

  it('Delete/Excluir Slide (deleteSlidesOrAsk) continua perguntando; um slide comum exclui direto', () => {
    const { doc, hud } = world(5);
    const store = storeOf(doc);
    const env = envOf(store);
    expect(deleteSlidesOrAsk(env, [hud])).toBe(false);
    expect(hudDeleteView(store.getState().view)).toEqual({ ids: [hud] });
    expect(store.getState().doc).toBe(doc);
    const other = doc.project.chapters[0]!.sections[0]!.slides[0]!;
    expect(deleteSlidesFromUi(env, [other])).toBe(true);
  });

  it('Remover Seção e Slides com o HUD na seção: pergunta; confirmar remove a seção e limpa o HUD numa entrada', () => {
    const { doc, hud } = world(13);
    const store = storeOf(doc);
    const env = envOf(store);
    const section = hudSection(doc, hud);
    const ref = { chapter: 'demo', section };
    expect(sectionActions.remove(env, ref, true)).toBe(false);
    expect(store.getState().doc).toBe(doc);
    const ask = hudDeleteView(store.getState().view)!;
    expect(ask.section).toEqual(ref);
    expect(ask.ids).toContain(hud);
    expect(sectionActions.remove(env, ref, true, { hudConfirmed: true })).toBe(true);
    const now = store.getState().doc!;
    expect(now.project.chapters[0]!.sections.some((s) => s.id === section)).toBe(false);
    expect(now.project.chapters[0]!.hud).toBeUndefined();
    expect(store.getState().history.past.length).toBe(1);
    expect(problems(now, 'warning')).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(doc);
    // Remover Seção (os slides ficam) não pergunta: o HUD continua de pé
    const store2 = storeOf(doc);
    expect(sectionActions.remove(envOf(store2), ref, false)).toBe(true);
    expect(hudDeleteView(store2.getState().view)).toBeNull();
    expect(store2.getState().doc!.project.chapters[0]!.hud?.slide).toBe(hud);
  });
});
