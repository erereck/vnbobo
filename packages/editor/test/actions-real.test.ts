// @vitest-environment node
/**
 * E11 — TODAS as listas de ações dos 3 jogos importados (`local/projects`, só na máquina do autor:
 * `skipIf`; os JSON são COPIADOS para uma pasta temporária — outros agentes reimportam) abrem no
 * editor de lista (frase de cada ação, campos do catálogo, sublistas) e, GRAVADAS SEM MUDANÇA, ficam
 * IDÊNTICAS — os MESMOS bytes do `serializeDocument` (o que o Salvar grava): pelo modelo (`openActionList` → `saveActionList`) e pelos COMANDOS de verdade
 * (`setInteractions`/`setSlideActions` com as listas reabertas = nenhum patch). Nenhuma chave fora do
 * catálogo. Conta listas e ações por jogo (o número aparece no console).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  serializeDocument,
  type Action,
  type Interactions,
  type Project,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { actionUi } from '../src/actions/catalog.ts';
import { phraseContext } from '../src/actions/context.ts';
import { tapAnywhereMenuSlides } from '../src/actions/lint.ts';
import { openActionList, saveActionList, unknownKeys, type ActionRow } from '../src/actions/list-model.ts';
import { runCommand } from '../src/doc/command.ts';
import { setInteractions, setSlideActions } from '../src/doc/commands/actions.ts';
import { createDoc, orderedSlideIds } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide, walkObjects } from '../src/doc/slide-view.ts';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const available = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));

function countRows(rows: readonly ActionRow[]): number {
  let n = 0;
  for (const r of rows) {
    n++;
    for (const l of Object.values(r.lists)) n += countRows(l);
    for (const rec of Object.values(r.outcomes)) for (const l of Object.values(rec)) n += countRows(l);
  }
  return n;
}

describe.skipIf(!available)('jogos importados (cópia): listas de ações abrem e gravam iguais', () => {
  const tmp = available ? mkdtempSync(join(tmpdir(), 'vnbobo-e11-actions-')) : '';
  afterAll(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  });

  for (const game of GAMES) {
    it(`${game}: todas as listas — modelo e comandos sem mudança = idênticas`, () => {
      const src = join(LOCAL_PROJECTS, game);
      const dir = join(tmp, game);
      cpSync(join(src, 'project.json'), join(dir, 'project.json'));
      cpSync(join(src, 'chapters'), join(dir, 'chapters'), { recursive: true });
      const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
      const files = project.chapters.flatMap((c) =>
        c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
      );
      const doc = createDoc(project, files);
      const t0 = performance.now();
      const stats = { lists: 0, actions: 0, kinds: new Map<string, number>(), commands: 0 };
      const unknown = new Set<string>();
      const diffs: string[] = [];
      const commandDiffs: string[] = [];
      const ctx = { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 };
      const check = (where: string, list: readonly Action[] | undefined, phrases: ReturnType<typeof phraseContext>) => {
        if (!list) return list;
        const rows = openActionList(list, phrases);
        stats.lists++;
        stats.actions += countRows(rows);
        for (const k of unknownKeys(rows)) unknown.add(k);
        const visit = (rs: readonly ActionRow[]): void => {
          for (const r of rs) {
            stats.kinds.set(r.split.kind, (stats.kinds.get(r.split.kind) ?? 0) + 1);
            if (!r.phrase || /undefined|\[object/.test(r.phrase)) diffs.push(`${where}: frase "${r.phrase}"`);
            for (const l of Object.values(r.lists)) visit(l);
            for (const rec of Object.values(r.outcomes)) for (const l of Object.values(rec)) visit(l);
          }
        };
        visit(rows);
        const saved = saveActionList(rows);
        if (serializeDocument(saved) !== serializeDocument(list)) diffs.push(where);
        return saved;
      };
      for (const id of orderedSlideIds(project)) {
        const slide = viewSlide(doc, id) as Slide;
        const phrases = phraseContext(doc, id);
        // objetos: clique, hover, links de trecho, campos de texto
        walkObjects(doc, id, (o) => {
          const on = o.on as Interactions | undefined;
          const click = check(`${id} ${o.id} click`, on?.click, phrases);
          const hover = check(`${id} ${o.id} hover`, on?.hover, phrases);
          if (o.kind === 'shape' && o.text) {
            for (const p of (o as unknown as ShapeObject).text!.paragraphs)
              for (const r of p.runs) {
                check(`${id} ${o.id} link.click`, r.link?.click, phrases);
                check(`${id} ${o.id} link.hover`, r.link?.hover, phrases);
              }
          }
          if (o.kind === 'control' && o.control.type === 'textInput')
            check(`${id} ${o.id} submit`, o.control.onSubmit as Action[] | undefined, phrases);
          if (on) {
            // o MESMO comando da interface, com as listas reabertas: nada muda
            const r = runCommand(
              doc,
              setInteractions,
              { slide: id, id: o.id, ...(click ? { click } : {}), ...(hover ? { hover } : {}) },
              ctx,
            );
            stats.commands++;
            if (r.patches.length) commandDiffs.push(`${id} ${o.id}`);
          }
        });
        // o slide: Ao Entrar/Ao Sair, toque, teclas, módulo/desafio
        const onEnter = check(`${id} onEnter`, slide.onEnter, phrases);
        const onExit = check(`${id} onExit`, slide.onExit, phrases);
        const tap = check(`${id} tap`, slide.advance.tapActions, phrases);
        const input: Record<string, Action[]> = {};
        for (const [k, l] of Object.entries(slide.input ?? {})) input[k] = check(`${id} input.${k}`, l, phrases)!;
        for (const [k, l] of Object.entries({
          'module.onWin': slide.module?.onWin,
          'module.onLose': slide.module?.onLose,
          'challenge.onWin': slide.challenge?.onWin,
          'challenge.onLose': slide.challenge?.onLose,
          'challenge.onSkip': slide.challenge?.onSkip,
          ...Object.fromEntries(Object.entries(slide.module?.outcomes ?? {}).map(([n, l]) => [`module.${n}`, l])),
          ...Object.fromEntries(Object.entries(slide.challenge?.outcomes ?? {}).map(([n, l]) => [`challenge.${n}`, l])),
        }))
          check(`${id} ${k}`, l, phrases);
        if (onEnter || onExit || tap || slide.input) {
          const r = runCommand(
            doc,
            setSlideActions,
            {
              slide: id,
              ...(onEnter ? { onEnter } : {}),
              ...(onExit ? { onExit } : {}),
              ...(tap ? { tapActions: tap } : {}),
              ...(slide.input ? { input } : {}),
            },
            ctx,
          );
          stats.commands++;
          if (r.patches.length) commandDiffs.push(`${id} slide`);
        }
      }
      const ms = performance.now() - t0;
      const menus = tapAnywhereMenuSlides(doc);
      console.log(
        `[E11] ${game}: ${stats.lists} listas, ${stats.actions} ações (${stats.kinds.size} tipos: ${[...stats.kinds]
          .sort((a, b) => b[1] - a[1])
          .map(([k, n]) => `${k} ${n}`)
          .join(', ')}); ${stats.commands} comandos sem mudança; ${ms.toFixed(0)} ms; ` +
          `slides de fala que já são "menu" (flow.tapAnywhereMenu local): ${menus.length}`,
      );
      expect([...unknown]).toEqual([]);
      expect(diffs).toEqual([]);
      expect(commandDiffs).toEqual([]);
      expect(stats.lists).toBeGreaterThan(100);
      // todo tipo usado pelos jogos tem interface no catálogo
      for (const k of stats.kinds.keys()) expect(actionUi(k as Action['do'])).toBeDefined();
    }, 300_000);
  }
});
