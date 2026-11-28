// @vitest-environment node
/**
 * W17 (erick-03) — Nova Fala depois de um slide com ESCOLHA: a fala seguinte é uma fala comum (irmã da base, sem os
 * botões da pergunta) e espera o toque ("tocar em qualquer lugar"). Antes: herdava do slide da escolha (os botões
 * apareciam de novo e funcionavam) e copiava o avanço de menu, sem `tapAnywhere` — o toque não avançava.
 * Fixture SINTÉTICA `vn` do formato.
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import type { ComponentContext } from '../src/components/form/def.ts';
import { componentDef } from '../src/components/registry.ts';
import { applyComponent, type ApplyComponentArgs } from '../src/doc/commands/components.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { resolvedOf } from '../src/doc/slide-view.ts';
import { f5Problems, run, vnDoc } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

const ulid = seqUlid();

/** Insere a Escolha (2 opções do formulário) no slide, como o Inserir › Componentes › Escolha. */
function withChoice(doc: EditorDoc, slide: SlideId): { doc: EditorDoc; root: ObjectId } {
  const d = componentDef('choice');
  if (!d) throw new Error('Escolha não registrada');
  const ctx: ComponentContext = { doc, slide, stage: stageOf(doc), selected: [], root: null };
  const value = d.create(ctx);
  const args = componentApplyArgs(d, ctx, null, value, value) as ApplyComponentArgs;
  const r = run(doc, applyComponent, args, {}, ulid);
  return { doc: r.doc, root: r.selection?.objects[0] as ObjectId };
}

const ids = (doc: EditorDoc, slide: SlideId): string[] => {
  const out: string[] = [];
  const walk = (list: readonly { id: string; kind: string; children?: readonly unknown[] }[]): void => {
    for (const o of list) {
      out.push(o.id);
      if (o.kind === 'group') walk(o.children as never);
    }
  };
  walk((resolvedOf(doc, slide)?.slide.objects ?? []) as never);
  return out;
};

describe('W17 erick-03 — Nova Fala depois de uma Escolha', () => {
  it('fala irmã com a Escolha: a nova é irmã da MESMA base, sem os botões e com "tocar em qualquer lugar"', () => {
    const { doc, root } = withChoice(vnDoc(), 'cena.s3');
    const menuSlide = doc.slides['cena.s3']!;
    expect(menuSlide.choices?.items.length).toBe(2);
    expect(menuSlide.advance.tapAnywhere).toBeUndefined(); // o slide da pergunta virou menu (quiosque)
    const r = run(doc, newLine, { after: 'cena.s3', mode: 'linked' }, {}, ulid);
    const id = r.selection?.slide as SlideId;
    const raw = r.doc.slides[id]!;
    expect(raw.inherits?.from).toBe('cena.s1');
    expect(raw.choices).toBeUndefined();
    expect(raw.advance).toEqual({ onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(ids(r.doc, id)).not.toContain(root);
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('Escolha na BASE (com objetos próprios): a nova herda dela, mas a pergunta sai (`removed`) e o toque avança', () => {
    const { doc, root } = withChoice(vnDoc(), 'cena.s1');
    const r = run(doc, newLine, { after: 'cena.s1', mode: 'linked' }, {}, ulid);
    const id = r.selection?.slide as SlideId;
    const raw = r.doc.slides[id]!;
    expect(raw.inherits?.from).toBe('cena.s1');
    expect(raw.removed).toEqual([root]);
    expect(raw.advance.tapAnywhere).toBe(true);
    expect(ids(r.doc, id)).not.toContain(root);
    // os outros objetos da base continuam
    expect(ids(r.doc, id)).toContain('cena.s1/2');
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('fala sem escolha: nada muda (irmã da base, mesmo avanço)', () => {
    const doc = vnDoc();
    const r = run(doc, newLine, { after: 'cena.s3', mode: 'linked' }, {}, ulid);
    const raw = r.doc.slides[r.selection?.slide as SlideId]!;
    expect(raw.inherits?.from).toBe('cena.s1');
    expect(raw.removed).toBeUndefined();
    expect(raw.advance).toEqual(doc.slides['cena.s3']!.advance);
  });
});
