// @vitest-environment node
/**
 * TESTE DE PROPRIEDADE dos comandos de VÍNCULO (V02 — PLANO_F5 critério (j), o do E01 ampliado): 1.000
 * comandos sorteados (semente fixa) sobre um projeto sintético com cenas ADV, NVL e chat e uma 2ª
 * conversa da mesma base — Nova Fala, Novo passo, mudar objetos herdados/próprios/do layout com os 4
 * alcances, chave não sobrescrevível, excluir objeto herdado, Restaurar herança, Desvincular (os dois
 * modos), Duplicar fala/como slide comum/a família, excluir slide (base inclusive), mover (dentro e fora
 * de páginas), desfazer e refazer. Em CADA passo: formato com `{ f5: 'accept' }` + integridade sem erro
 * + a família inteira resolvível. No fim: desfazer tudo = o documento original (`toEqual`). E a frase do
 * ALCANCE (`reachOf`) pelo caminho rápido (a cadeia crua) = a do resolvido de verdade (`{ full: true }`)
 * em cada comando aplicado.
 */
import type { Patch } from 'immer';
import { CommandError, type DocCommand } from '../src/doc/command.ts';
import { describe, expect, it } from 'vitest';
import type { SceneObject, SlideId } from '@vnbobo/format';
import { defineCommand } from '../src/doc/command.ts';
import { duplicatePlain, newStep, restoreInheritance, unlink } from '../src/doc/commands/link.ts';
import { deleteObjects } from '../src/doc/commands/objects.ts';
import { deleteSlides, duplicateSlides, moveSlides } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import {
  dependentsOf,
  EDIT_SCOPES,
  inheritanceOf,
  patchObject,
  setEditScope,
  DEFAULT_EDIT_SCOPE,
  viewSlide,
  type EditScope,
} from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { reachOf } from '../src/link/reach.ts';
import { f5Problems, rng, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const patch = defineCommand<{ slide: SlideId; id: string; p: Record<string, unknown>; scope: EditScope }>({
  id: 'test.patch',
  label: 'Mudar objeto',
  apply(draft, a) {
    patchObject(draft, a.slide, a.id, a.p, undefined, { scope: a.scope });
  },
});

type Step = { cmd: DocCommand<never>; args: unknown; scope?: EditScope } | 'undo' | 'redo';

function flat(list: readonly SceneObject[]): SceneObject[] {
  return list.flatMap((o) => (o.kind === 'group' ? [o, ...flat(o.children)] : [o]));
}

function generator(seed: number) {
  const r = rng(seed);
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(r() * list.length)];
  const c = <A>(cmd: DocCommand<A>, args: A, scope?: EditScope): Step => ({
    cmd: cmd as unknown as DocCommand<never>,
    args,
    ...(scope ? { scope } : {}),
  });
  return (doc: EditorDoc): Step => {
    const slides = orderedSlideIds(doc.project).filter((id) => doc.slides[id]);
    const slide = pick(slides) as SlideId;
    const view = viewSlide(doc, slide);
    const objects = flat(view?.objects ?? []);
    const obj = pick(objects);
    const scope = pick(EDIT_SCOPES) as EditScope;
    const roll = r();
    if (roll < 0.04) return 'undo';
    if (roll < 0.06) return 'redo';
    if (roll < 0.2) return c(newLine, { after: slide, mode: 'linked' });
    if (roll < 0.25) return c(newStep, { after: slide });
    if (roll < 0.5 && obj) {
      const k = r();
      const p: Record<string, unknown> =
        k < 0.4
          ? { x: Math.round(r() * 800), y: Math.round(r() * 400) }
          : k < 0.55
            ? { hidden: r() < 0.5 }
            : k < 0.7
              ? { rot: Math.round(r() * 90) }
              : k < 0.8 && obj.kind !== 'group'
                ? { fill: { type: 'solid', color: r() < 0.5 ? '#FF0000' : '#00FF00' } }
                : k < 0.9 && obj.kind === 'shape'
                  ? { geometry: { preset: r() < 0.5 ? 'ellipse' : 'rect' } }
                  : { name: `Nome ${Math.floor(r() * 9)}` };
      return c(patch, { slide, id: obj.id, p, scope }, scope);
    }
    if (roll < 0.56 && obj) return c(deleteObjects, { slide, ids: [obj.id] }, scope);
    if (roll < 0.62 && obj) {
      const inh = inheritanceOf(doc, slide, obj.id);
      if (inh?.overridden) return c(restoreInheritance, { slide, id: obj.id });
    }
    if (roll < 0.68) return c(unlink, { slide, ...(r() < 0.4 ? { mode: 'inheritance' as const } : {}) });
    if (roll < 0.72) return c(duplicatePlain, { slide });
    if (roll < 0.78) {
      const fam = r() < 0.5 ? [slide] : [slide, ...dependentsOf(doc, slide).slice(0, 3)];
      return c(duplicateSlides, { ids: fam });
    }
    if (roll < 0.86 && slides.length > 6) return c(deleteSlides, { ids: [slide] });
    const index = Math.floor(r() * (slides.length + 1));
    return c(moveSlides, { ids: [slide], to: { chapter: 'c', section: 'main', index } });
  };
}

describe('propriedade: 1.000 comandos de vínculo sorteados', () => {
  it('cada passo válido + íntegro + família resolvível; desfazer tudo = original', { timeout: 600_000 }, () => {
    const original = syntheticLines({
      scenes: [{ lines: 8 }, { lines: 6, kind: 'nvl' }, { lines: 4, kind: 'chat' }, { lines: 5 }],
      objects: 5,
      secondTalk: 3,
    });
    const store = createEditorStore({ newUlid: seqUlid(), historyLimit: 5000 });
    store.getState().open(original);
    const next = generator(20261016);
    const counts = { applied: 0, refused: 0, noop: 0, undo: 0, redo: 0, reach: 0 };
    const kinds = new Map<string, number>();
    const t0 = performance.now();
    try {
      for (let i = 0; i < 1000; i++) {
        const doc = store.getState().doc as EditorDoc;
        const st = next(doc);
        if (st === 'undo') {
          if (store.getState().undo()) counts.undo++;
        } else if (st === 'redo') {
          if (store.getState().redo()) counts.redo++;
        } else {
          setEditScope(st.scope ?? DEFAULT_EDIT_SCOPE);
          const before = store.getState().messages.at(-1)?.id;
          const pastBefore = store.getState().history.past.length;
          const ok = store.getState().dispatch(st.cmd, st.args as never);
          const top = store.getState().history.past.at(-1);
          if (ok && top && store.getState().history.past.length > pastBefore) {
            // o caminho rápido da frase do alcance = o resolvido de verdade
            const after = store.getState().doc as EditorDoc;
            const cur = (st.args as { slide?: SlideId }).slide ?? null;
            const fast = reachOf(doc, after, top.patches as Patch[], cur);
            const full = reachOf(doc, after, top.patches as Patch[], cur, { full: true });
            expect(fast, `passo ${i} (${st.cmd.id} ${JSON.stringify(st.args)}): alcance rápido ≠ resolvido`).toEqual(
              full,
            );
            if (full) counts.reach++;
          }
          const refused = !ok && store.getState().messages.at(-1)?.id !== before;
          if (ok) {
            counts.applied++;
            kinds.set(st.cmd.id, (kinds.get(st.cmd.id) ?? 0) + 1);
          } else if (refused) counts.refused++;
          else counts.noop++;
        }
        const problems = f5Problems(store.getState().doc as EditorDoc, { orphans: true });
        if (problems.length) {
          throw new Error(
            `passo ${i} (${typeof st === 'string' ? st : `${st.cmd.id} ${JSON.stringify(st.args)}`}): ${problems.slice(0, 3).join(' | ')}`,
          );
        }
      }
    } finally {
      setEditScope(DEFAULT_EDIT_SCOPE);
    }
    const ms = performance.now() - t0;
    console.log(
      `[V02] propriedade: ${counts.applied} aplicados, ${counts.refused} recusados (com mensagem), ${counts.noop} sem efeito, ${counts.undo} desfazer, ${counts.redo} refazer, ${counts.reach} frases de alcance (rápido = resolvido) em ${(ms / 1000).toFixed(1)} s — ${[...kinds].map(([k, n]) => `${k}:${n}`).join(' ')}`,
    );
    expect(counts.applied).toBeGreaterThan(400);
    expect(counts.reach).toBeGreaterThan(50);
    while (store.getState().undo()) {
      /* até o começo */
    }
    expect(store.getState().doc).toEqual(original);
  });
});

void CommandError;
