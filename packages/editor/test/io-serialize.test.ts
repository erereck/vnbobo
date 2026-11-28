// @vitest-environment node
/**
 * Bytes das SEÇÕES gravadas (`src/io/serialize.ts`): montados slide a slide com cache por referência,
 * IGUAIS aos de `serializeDocument` (FORMATO §4.3) — na fixture, em casos sintéticos (números para
 * arredondar, `-0`, `undefined`, chaves fora de ordem, seção vazia, chave a mais) e em TODAS as seções
 * do SUB importado (`skipIf`, leitura). Também: os bytes (`serializeSectionBytes`), o corpo da gravação em
 * `Blob` igual ao do `encodeCommitBody` e o AQUECIMENTO em fatias ociosas (`save-warm.ts`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { serializeDocument, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import type { IdleDeadlineLike, IdleScheduler } from '../src/doc/refs.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { commitBodyBlob, encodeCommitBody } from '../src/io/commit-batch.ts';
import { openProjectInto } from '../src/io/open.ts';
import { startSaveWarmer } from '../src/io/save-warm.ts';
import { serializeSection, serializeSectionBytes, warmSlideBytes } from '../src/io/serialize.ts';
import { sessionOf } from '../src/io/session.ts';
import { memSource, twoSectionFiles } from './io-support.ts';
import { fixtureProject, LOCAL_PROJECTS, seqUlid } from './support.ts';

describe('serializeSection = serializeDocument', () => {
  it('fixture, casos sintéticos e cache depois de mudar um slide', () => {
    const { sections } = fixtureProject();
    for (const s of sections) expect(serializeSection(s)).toBe(serializeDocument(s));
    const base = sections[0]!;
    const odd = {
      ...base.slides[0]!,
      notes: 'aspas " e \\ barra\nlinha',
      zz: { b: 1.23456789, a: -0, c: [1e-9, undefined, 3], d: undefined },
    } as unknown as Slide;
    const file: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'x', slides: [odd, ...base.slides] };
    expect(serializeSection(file)).toBe(serializeDocument(file));
    // 2ª vez: do cache; trocar UM slide muda só ele
    expect(serializeSection(file)).toBe(serializeDocument(file));
    const changed = { ...file, slides: [{ ...odd, notes: 'outra' } as Slide, ...base.slides] };
    expect(serializeSection(changed)).toBe(serializeDocument(changed));
    const empty: SectionFile = { format: 'novelo/1', chapter: 'demo', section: 'vazia', slides: [] };
    expect(serializeSection(empty)).toBe(serializeDocument(empty));
    const extra = { ...file, outra: 1 } as unknown as SectionFile;
    expect(serializeSection(extra)).toBe(serializeDocument(extra));
  });

  const SUB = join(LOCAL_PROJECTS, 'subteste');
  it.skipIf(!existsSync(join(SUB, 'project.json')))(
    'todas as seções do SUB importado, byte a byte',
    () => {
      const project = JSON.parse(readFileSync(join(SUB, 'project.json'), 'utf8')) as Project;
      let n = 0;
      let fast = 0;
      let full = 0;
      for (const c of project.chapters)
        for (const s of c.sections) {
          const text = readFileSync(join(SUB, ...s.file.split('/')), 'utf8');
          const file = JSON.parse(text) as SectionFile;
          expect(serializeSection(file), s.file).toBe(text);
          // a 2ª gravação da mesma seção com UM slide mudado (o caso do Salvar)
          const slides = [...file.slides];
          slides[0] = { ...slides[0]!, notes: 'mudou' };
          const next = { ...file, slides };
          let t = performance.now();
          const a = serializeSection(next);
          fast += performance.now() - t;
          t = performance.now();
          const b = serializeDocument(next);
          full += performance.now() - t;
          expect(a, s.file).toBe(b);
          n++;
        }
      console.log(
        `[editor E02] ${n} seções do SUB idênticas; regravar com 1 slide mudado: ${fast.toFixed(0)} ms (cache) × ${full.toFixed(0)} ms (inteira)`,
      );
    },
    120_000,
  );
});

describe('bytes da gravação', () => {
  it('serializeSectionBytes = UTF-8 de serializeDocument (acentos, emoji) e o Blob = encodeCommitBody', async () => {
    const { sections } = fixtureProject();
    const enc = new TextEncoder();
    const base = sections[0]!;
    const accents = { ...base.slides[0]!, notes: 'ação — “aspas” 🎮 ç' } as Slide;
    const file: SectionFile = { ...base, slides: [accents, ...base.slides] };
    expect(serializeSectionBytes(file)).toEqual(enc.encode(serializeDocument(file)));
    expect(serializeSectionBytes(file)).toEqual(enc.encode(serializeDocument(file))); // do cache
    const files = [
      { path: 'chapters/demo/main.json', data: serializeSectionBytes(file), sha256: 'a'.repeat(64) },
      { path: 'data/x.json', data: enc.encode('{}\n'), sha256: 'b'.repeat(64) },
    ];
    const expectHashes = { 'project.json': 'c'.repeat(64), 'data/x.json': null };
    const blob = commitBodyBlob(files, ['data/velho.json'], expectHashes);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(
      encodeCommitBody(files, ['data/velho.json'], expectHashes),
    );
  });
});

describe('aquecimento da gravação (save-warm.ts)', () => {
  it('depois de editar, as fatias ociosas põem os bytes da seção SUJA no cache; parar desliga', async () => {
    const queue: ((d: IdleDeadlineLike) => void)[] = [];
    const idle: IdleScheduler = (cb) => {
      queue.push(cb);
      return () => {
        const i = queue.indexOf(cb);
        if (i >= 0) queue.splice(i, 1);
      };
    };
    const drain = (): void => {
      for (let guard = 0; queue.length && guard < 1000; guard++) queue.shift()?.({ timeRemaining: () => 50 });
    };
    const store = createEditorStore({ newUlid: seqUlid() });
    const r = await openProjectInto(store, memSource(twoSectionFiles()), { journal: null, lock: false });
    expect(r.ok).toBe(true);
    const warmer = startSaveWarmer(sessionOf(store), store, idle);
    expect(queue).toHaveLength(0); // nada sujo: nada agendado
    const doc = store.getState().doc!;
    const main = doc.project.chapters[0]!.sections[0]!;
    const fim = doc.project.chapters[0]!.sections[1]!;
    expect(store.getState().dispatch(setSlideNotes, { slide: main.slides[0]!, notes: 'nota nova' })).toBe(true);
    expect(queue).toHaveLength(1);
    drain();
    // os 2 slides da seção suja (o editado é um objeto novo) — a outra seção fica fria
    expect(warmer.warmed()).toBe(2);
    const now = store.getState().doc!;
    for (const id of main.slides) expect(warmSlideBytes(now.slides[id]!)).toBe(false);
    expect(warmSlideBytes(now.slides[fim.slides[0]!]!)).toBe(true);
    // outra edição no mesmo slide: só ele de novo
    store.getState().dispatch(setSlideNotes, { slide: main.slides[0]!, notes: 'outra nota' });
    drain();
    expect(warmer.warmed()).toBe(3);
    warmer.stop();
    store.getState().dispatch(setSlideNotes, { slide: main.slides[1]!, notes: 'depois de parar' });
    expect(queue).toHaveLength(0);
  });
});
