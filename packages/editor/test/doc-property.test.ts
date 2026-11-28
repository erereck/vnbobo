// @vitest-environment node
/**
 * TESTE DE PROPRIEDADE do núcleo (PLANO_F4 E01): sequência aleatória (semente fixa) de 1.000
 * comandos — slides, objetos, grupos, seções, capítulos, projeto, assets, transações, lotes,
 * "Fixar destino antigo", com desfazer/refazer/gravar no meio — sobre a fixture `minimal`, o
 * projeto sintético e o SUB real (cópia; `skipIf`). Em cada passo: documento válido + integridade
 * (no SUB: os slides que mudaram a cada passo, o project.json a cada 10 e tudo a cada 100 —
 * `VNBOBO_E01_STRICT=1` confere tudo em todo passo) e "limpo ⇒ igual ao gravado". No fim:
 * desfazer até `canUndo()` falso = documento original (limite ≥ 1.000) ou o do PISO (limite
 * padrão 500); refazer tudo = o final.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssetEntry, Project, SectionFile } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import type { DocCommand } from '../src/doc/command.ts';
import { addAssets, removeUnusedAssets, setObjectImage, type ExternalAssetTexts } from '../src/doc/commands/assets.ts';
import {
  deleteObjects,
  duplicateObjects,
  fitGroups,
  renameObject,
  reorderObjects,
  reparentObjects,
  setObjectsHidden,
  setObjectsLocked,
  transformObjects,
  type ReorderOp,
} from '../src/doc/commands/objects.ts';
import {
  addCharacter,
  bumpContentVersion,
  deleteCharacter,
  moveCharacter,
  setFontSubstitution,
  setPlayerSettings,
  setProjectInfo,
  updateCharacter,
} from '../src/doc/commands/project.ts';
import {
  addChapter,
  addSection,
  deleteSection,
  moveSection,
  renameSection,
  setChapter,
} from '../src/doc/commands/sections.ts';
import {
  deleteSlides,
  duplicateSlides,
  moveSlides,
  newSlide,
  setSlideNotes,
  setSlidesHidden,
} from '../src/doc/commands/slides.ts';
import { topId } from '../src/doc/history.ts';
import { changedSince, createDoc, orderedSlideIds, placeOf, type EditorDoc } from '../src/doc/model.ts';
import { walkObjects } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore, type SaveSnapshot } from '../src/doc/store.ts';
import { step, type BatchStep } from '../src/doc/transaction.ts';
import {
  docProblems,
  docShapeProblems,
  projectRefProblems,
  syntheticDoc,
  syntheticProject,
  validateChanged,
} from './doc-fixture.ts';
import { fakeClock, fixtureDoc, LOCAL_PROJECTS, seqUlid } from './support.ts';

/** RNG com semente (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Act =
  | { cmd: DocCommand<never>; args: unknown }
  | { batch: BatchStep[] }
  | { tx: { cmd: DocCommand<never>; args: unknown }[]; commit: boolean }
  | 'undo'
  | 'redo'
  /** Começa uma gravação: `saveSnapshot()` (o E02 grava em segundo plano; os passos seguem). */
  | 'snapshot'
  /** Termina a gravação: `markSaved(instantâneo)` — ou, sem gravação em curso, `markSaved()`. */
  | 'save'
  | 'fix';

interface GenOptions {
  noUndo?: boolean;
  /** Texto das tabelas/scripts do projeto (Limpar mídia não usada no SUB, que tem `data/*.json`). */
  external?: ExternalAssetTexts;
  /**
   * Abertura PREGUIÇOSA: estas seções chegam (`hydrate`) no passo `at`, com uma gravação em curso
   * (instantâneo tirado no passo anterior, `markSaved` no seguinte). Até lá, cada passo confere só
   * o que mudou (a integridade completa precisa de todas as seções).
   */
  lazy?: { files: readonly SectionFile[]; at: number };
}

/** Gerador de passos a partir do documento ATUAL (só argumentos plausíveis — o comando decide). */
function generator(seed: number, opts: GenOptions = {}) {
  const r = rng(seed);
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(r() * list.length)];
  const c = <A>(cmd: DocCommand<A>, args: A) => ({ cmd: cmd as unknown as DocCommand<never>, args: args as unknown });
  let n = 0;
  return (doc: EditorDoc): Act => {
    n++;
    const slides = orderedSlideIds(doc.project).filter((id) => doc.slides[id]);
    const slide = pick(slides) as string;
    const objects: string[] = [];
    const groups: string[] = [];
    walkObjects(doc, slide, (o) => {
      objects.push(o.id);
      if (o.kind === 'group') groups.push(o.id);
    });
    const obj = pick(objects);
    const place = placeOf(doc.project, slide)!;
    const chapter = doc.project.chapters[place.ci]!;
    const anyChapter = pick(doc.project.chapters)!;
    const anySection = pick(anyChapter.sections)!;
    const x = r();
    if (x < 0.05) return opts.noUndo ? 'save' : 'undo';
    if (x < 0.07) return opts.noUndo ? 'save' : 'redo';
    if (x < 0.08) return 'snapshot';
    if (x < 0.09) return 'save';
    if (x < 0.1) return 'fix';
    const k = Math.floor(r() * 40);
    switch (k) {
      case 0:
      case 1:
        return c(newSlide, { after: slide });
      case 2:
        return c(duplicateSlides, { ids: [slide, ...(r() < 0.3 ? [pick(slides) as string] : [])] });
      case 3:
        return c(deleteSlides, { ids: [slide], references: r() < 0.5 ? 'retarget' : 'keep' });
      case 4:
        return c(deleteSlides, { ids: [slide], retargetTo: pick(slides) as string });
      case 5:
      case 6:
        return c(moveSlides, {
          ids: [slide],
          to: {
            chapter: anyChapter.id,
            section: anySection.id,
            index: Math.floor(r() * (anySection.slides.length + 1)),
          },
        });
      case 7:
        return c(setSlidesHidden, { ids: [slide], hidden: r() < 0.5 });
      case 8:
        return c(setSlideNotes, { slide, notes: r() < 0.2 ? '' : `nota ${n}` });
      case 9:
      case 10:
      case 11:
        if (!obj) return c(setSlideNotes, { slide, notes: `n${n}` });
        return c(transformObjects, {
          slide,
          items: [
            {
              id: obj,
              x: Math.round(r() * 900),
              y: Math.round(r() * 500),
              ...(r() < 0.3 ? { w: 1 + Math.round(r() * 300) } : {}),
              ...(r() < 0.3 ? { rot: Math.round(r() * 720 - 360) } : {}),
              ...(r() < 0.2 ? { flipH: r() < 0.5 } : {}),
            },
          ],
        });
      case 12:
        return obj ? c(deleteObjects, { slide, ids: [obj] }) : 'undo';
      case 13:
        return obj
          ? c(reorderObjects, { slide, ids: [obj], op: pick(['front', 'back', 'forward', 'backward'] as ReorderOp[])! })
          : 'redo';
      case 14:
        return obj ? c(renameObject, { slide, id: obj, name: `obj ${n}` }) : 'redo';
      case 15:
        return obj ? c(setObjectsHidden, { slide, ids: [obj], hidden: r() < 0.5 }) : 'undo';
      case 16:
        return obj ? c(setObjectsLocked, { slide, ids: [obj], locked: r() < 0.5 }) : 'undo';
      case 17:
        return obj ? c(duplicateObjects, { slide, ids: [obj], offset: r() < 0.5 ? 12 : 300 }) : 'undo';
      case 18:
      case 19: {
        if (!obj) return 'redo';
        const target = r() < 0.4 ? null : (pick(groups) ?? null);
        return c(reparentObjects, { slide, ids: [obj], parent: target, index: Math.floor(r() * 4) });
      }
      case 20:
        return groups.length ? c(fitGroups, { slide, ids: [pick(groups)!] }) : 'undo';
      case 21:
        return r() < 0.5
          ? c(addSection, { before: slide, title: `Seção ${n}` })
          : c(addSection, { chapter: anyChapter.id, title: `Vazia ${n}`, index: Math.floor(r() * 3) });
      case 22:
        return c(renameSection, { chapter: anyChapter.id, section: anySection.id, title: `Título ${n}` });
      case 23:
        return c(moveSection, {
          chapter: anyChapter.id,
          section: anySection.id,
          to: { chapter: (pick(doc.project.chapters) ?? anyChapter).id, index: Math.floor(r() * 4) },
        });
      case 24:
        return c(deleteSection, {
          chapter: anyChapter.id,
          section: anySection.id,
          slides: r() < 0.3 ? 'delete' : 'merge',
        });
      case 25: {
        const own = chapter.sections.flatMap((s) => s.slides);
        return c(setChapter, {
          chapter: chapter.id,
          ...(r() < 0.5 ? { title: `Cap ${n}` } : {}),
          ...(r() < 0.3 ? { start: pick(own)! } : {}),
          ...(r() < 0.3 ? { pauseSlide: r() < 0.5 ? null : pick(own)! } : {}),
          ...(r() < 0.3 ? { onEnd: r() < 0.5 ? ('loop' as const) : ('endShow' as const) } : {}),
          ...(r() < 0.2 ? { kind: r() < 0.5 ? ('launcher' as const) : ('story' as const) } : {}),
        });
      }
      case 26:
        if (r() < 0.15) return c(addChapter, { title: `Capítulo ${n}` });
        // capa num slide (excluir esse slide depois não pode deixar a capa pendurada)
        return r() < 0.3
          ? c(setProjectInfo, { cover: { slide } })
          : c(setProjectInfo, { title: `Jogo ${n}`, version: `${n}` });
      case 27:
        return c(setPlayerSettings, {
          typewriterSpeed: 0.5 + Math.round(r() * 20) / 10,
          saveSlots: Math.floor(r() * 10),
        });
      case 28: {
        const chars = doc.project.characters;
        const y = r();
        if (y < 0.4 || !chars.length) return c(addCharacter, { name: `Pessoa ${n}`, color: '#123456' });
        const who = pick(chars)!.id;
        if (y < 0.6) return c(updateCharacter, { id: who, name: `Nome ${n}`, color: r() < 0.5 ? null : '#ABCDEF' });
        if (y < 0.8) return c(moveCharacter, { id: who, index: Math.floor(r() * chars.length) });
        return c(deleteCharacter, { id: who });
      }
      case 29:
        return c(setFontSubstitution, {
          family: `Fonte ${Math.floor(r() * 3)}`,
          substitution: r() < 0.3 ? null : { family: 'Comic Relief', metricCompatible: r() < 0.5 },
        });
      case 30:
        return c(bumpContentVersion, {});
      case 31: {
        const id = Math.floor(r() * 0xffffffff)
          .toString(16)
          .padStart(8, '0')
          .repeat(2);
        const entry: AssetEntry = {
          kind: 'image',
          mime: 'image/png',
          file: `assets/${id}.png`,
          bytes: 1,
          w: 1,
          h: 1,
          originalName: `${id}.png`,
          origin: [{ file: `${id}.png` }],
        };
        if (r() < 0.5) return c(addAssets, { entries: { [id]: entry } });
        const images = objects.filter(
          (o) => doc.slides[slide] && JSON.stringify(doc.slides[slide]).includes(`"id":"${o}","name"`),
        );
        return images.length && obj
          ? c(setObjectImage, { slide, id: obj, asset: id, entry })
          : c(addAssets, { entries: { [id]: entry } });
      }
      case 32:
        return c(removeUnusedAssets, opts.external ? { external: opts.external } : {});
      case 33:
      case 34: {
        // transação: prévias de arrastar + Cancelar ou OK
        const previews = Array.from({ length: 1 + Math.floor(r() * 5) }, () =>
          obj
            ? c(transformObjects, { slide, items: [{ id: obj, x: Math.round(r() * 900), y: Math.round(r() * 500) }] })
            : c(setSlideNotes, { slide, notes: `t${n}` }),
        );
        return { tx: previews, commit: r() < 0.6 };
      }
      case 35:
      case 36: {
        const steps: BatchStep[] = [
          step(setSlideNotes, { slide, notes: `lote ${n}` }),
          step(newSlide, { after: slide }),
        ];
        if (obj && r() < 0.5)
          steps.push(step(transformObjects, { slide, items: [{ id: obj, y: Math.round(r() * 500) }] }));
        return { batch: steps };
      }
      default:
        return c(setSlideNotes, { slide, notes: `x${n}` });
    }
  };
}

interface Outcome {
  /** Tempo (ms) gerando passos, aplicando e conferindo. */
  ms: { gen: number; act: number; check: number };
  applied: number;
  refused: number;
  undos: number;
  /** Gravações pelo instantâneo com passos no meio (`saveSnapshot` … `markSaved(instantâneo)`). */
  snapshotSaves: number;
  maxStepMs: number;
  final: EditorDoc;
  docsByTop: Map<number, EditorDoc>;
}

/**
 * Roda `steps` passos; `check(before, after, i)` devolve problemas de validade. Confere em todo
 * passo a FORMA do documento e do gravado (`docShapeProblems`: nada de slide órfão) e "limpo ⇒
 * igual ao gravado". Gravar segue o caminho do E02 (`saveSnapshot` → passos no meio →
 * `markSaved(instantâneo)`), alternando com `markSaved()`.
 */
function runSequence(
  store: EditorStore,
  seed: number,
  steps: number,
  check: (b: EditorDoc, a: EditorDoc, i: number) => string[],
  opts: GenOptions = {},
): Outcome {
  const gen = generator(seed, opts);
  const st = () => store.getState();
  const out: Outcome = {
    ms: { gen: 0, act: 0, check: 0 },
    applied: 0,
    refused: 0,
    undos: 0,
    snapshotSaves: 0,
    maxStepMs: 0,
    final: st().doc!,
    docsByTop: new Map(),
  };
  /** Gravação em curso (instantâneo tirado, `markSaved` ainda não chamado). */
  let saving: SaveSnapshot | null = null;
  const lazy = opts.lazy;
  out.docsByTop.set(topId(st().history), st().doc!);
  for (let i = 0; i < steps; i++) {
    const before = st().doc!;
    const tg = performance.now();
    const act = lazy && i === lazy.at - 1 ? 'snapshot' : lazy && i === lazy.at + 1 ? 'save' : gen(before);
    const t0 = performance.now();
    out.ms.gen += t0 - tg;
    let ok = false;
    if (lazy && i === lazy.at) {
      // as seções que faltavam chegam no meio da gravação (fora da história)
      ok = st().hydrate(lazy.files);
      expect(ok).toBe(true);
    } else if (act === 'undo') ok = st().undo();
    else if (act === 'redo') ok = st().redo();
    else if (act === 'snapshot') {
      saving ??= st().saveSnapshot();
      ok = true;
    } else if (act === 'save') {
      if (saving) {
        st().markSaved(saving);
        out.snapshotSaves++;
      } else if (i % 2) st().markSaved(st().saveSnapshot()!);
      else st().markSaved();
      saving = null;
      ok = true;
    } else if (act === 'fix') {
      const m = [...st().messages].reverse().find((x) => x.action);
      ok = m ? st().runMessageAction(m.id) : false;
    } else if ('batch' in act) ok = st().dispatchBatch(`Lote ${i}`, act.batch);
    else if ('tx' in act) {
      const tx = st().begin(`Gesto ${i}`);
      for (const p of act.tx) tx.preview(p.cmd, p.args as never);
      if (act.commit) ok = tx.commit();
      else tx.cancel();
      expect(st().inTransaction()).toBe(false);
      if (!act.commit) expect(st().doc).toBe(before); // cancelar = documento intacto
    } else ok = st().dispatch(act.cmd, act.args as never);
    const t1 = performance.now();
    out.maxStepMs = Math.max(out.maxStepMs, t1 - t0);
    out.ms.act += t1 - t0;
    if (act === 'undo' && ok) out.undos++;
    if (ok) out.applied++;
    else out.refused++;
    const after = st().doc!;
    const tc = performance.now();
    const loading = lazy !== undefined && i < lazy.at;
    const problems = [
      ...docShapeProblems(after),
      ...docShapeProblems(st().savedDoc!, 'gravado'),
      ...(loading ? validateChanged(before, after) : check(before, after, i)),
    ];
    out.ms.check += performance.now() - tc;
    if (problems.length)
      throw new Error(
        `passo ${i} (${typeof act === 'string' ? act : 'cmd' in act ? act.cmd.id : 'batch' in act ? 'lote' : 'transação'}): ${problems.slice(0, 5).join(' | ')}`,
      );
    // limpo ⇒ igual ao gravado (o contrário pode não valer: duas edições que se anulam)
    if (!st().isDirty()) {
      const ch = changedSince(st().savedDoc!, after);
      if (ch.project || ch.sections.length || ch.removed.length)
        throw new Error(`passo ${i}: limpo mas diferente do gravado`);
    }
    out.docsByTop.set(topId(st().history), after);
  }
  // o FINAL é o topo da história inteira (a sequência pode ter terminado com desfazer)
  while (st().canRedo()) {
    st().redo();
    out.docsByTop.set(topId(st().history), st().doc!);
  }
  out.final = st().doc!;
  return out;
}

function undoAllRedoAll(store: EditorStore, original: EditorDoc, out: Outcome): void {
  const st = () => store.getState();
  let n = 0;
  while (st().canUndo()) {
    st().undo();
    n++;
  }
  expect(n).toBeGreaterThan(0);
  const floor = st().history.floorId;
  // limite ≥ passos: volta ao ORIGINAL; senão, ao documento do PISO
  expect(st().doc).toEqual(floor === 0 ? original : out.docsByTop.get(floor));
  while (st().canRedo()) st().redo();
  expect(st().doc).toEqual(out.final);
}

const fullCheck = (_b: EditorDoc, a: EditorDoc): string[] => docProblems(a);

function storeWith(doc: EditorDoc, historyLimit?: number): EditorStore {
  const clock = fakeClock();
  const s = createEditorStore({
    now: () => {
      clock.advance(1500); // fora da janela de coalescência: cada passo é uma entrada
      return clock.now();
    },
    newUlid: seqUlid(),
    idle: null,
    ...(historyLimit ? { historyLimit } : {}),
  });
  s.getState().open(doc, 'teste');
  return s;
}

// ~3–10 s cada com a máquina livre; o portão roda os 45 arquivos do editor juntos e, com outros
// agentes disputando a CPU, passou dos 30 s padrão (14/10, 15h: 49 s) — o limite não é a medida
describe('propriedade: 1.000 comandos aleatórios', { timeout: 300_000 }, () => {
  it.each([
    ['fixture minimal', fixtureDoc, 7],
    ['projeto sintético', syntheticDoc, 11],
  ] as const)('%s: cada passo válido; desfazer tudo = original (limite 2.000); refazer = final', (_n, make, seed) => {
    const original = make();
    const store = storeWith(original, 2000);
    const out = runSequence(store, seed, 1000, fullCheck);
    console.log(
      `[editor] propriedade (${_n}): ${out.applied} aplicados, ${out.refused} recusados/sem efeito, ${out.undos} desfazer, ${out.snapshotSaves} gravações por instantâneo com passos no meio; passo mais lento ${out.maxStepMs.toFixed(1)} ms`,
    );
    expect(out.applied).toBeGreaterThan(500);
    expect(out.snapshotSaves).toBeGreaterThan(0);
    undoAllRedoAll(store, original, out);
  });

  it('projeto sintético aberto AOS POUCOS: seções chegam no meio de uma gravação (instantâneo); nada órfão; desfazer tudo = original', () => {
    const { project, sections } = syntheticProject();
    const original = createDoc(structuredClone(project), structuredClone(sections));
    // só o capítulo A no começo; o B chega no passo 120, com uma gravação em curso
    const store = storeWith(createDoc(project, sections.slice(0, 3)), 2000);
    const out = runSequence(store, 17, 1000, fullCheck, { lazy: { files: sections.slice(3), at: 120 } });
    console.log(
      `[editor] propriedade (sintético aos poucos): ${out.applied} aplicados, ${out.refused} recusados/sem efeito, ${out.undos} desfazer, ${out.snapshotSaves} gravações por instantâneo`,
    );
    expect(out.applied).toBeGreaterThan(500);
    undoAllRedoAll(store, original, out);
  });

  it('projeto sintético com capa, redirecionamentos de objeto e TABELA de dados: nada do project.json pendurado; a imagem da tabela fica', () => {
    const CARD = 'e5e5e5e5e5e5e5e5';
    const { project, sections } = syntheticProject();
    project.cover = { slide: 'a.s6' };
    project.redirects = { objects: { 'a.s1/98': 'a.s1/11', 'a.s5/97': 'a.s5/2' } };
    project.tables = [{ id: 'cartas', file: 'data/cartas.json' }];
    project.assets[CARD] = { ...project.assets['d4d4d4d4d4d4d4d4']!, file: `assets/${CARD}.png` };
    const original = createDoc(project, sections);
    expect(docProblems(original)).toEqual([]);
    const external = { files: { 'data/cartas.json': JSON.stringify({ Fogo: { image: CARD } }) } };
    const store = storeWith(original, 2000);
    let covers = 0;
    let coverDeleted = 0;
    let redirectsGone = 0;
    const out = runSequence(
      store,
      13,
      1000,
      (b, a) => {
        const cover = b.project.cover?.slide;
        if (cover && !a.slides[cover] && b.slides[cover]) {
          covers++;
          if (!a.project.cover?.slide) coverDeleted++;
        }
        if (b.project.redirects?.objects && !a.project.redirects?.objects) redirectsGone++;
        return [...docProblems(a), ...(a.project.assets[CARD] ? [] : ['a imagem citada só pela tabela saiu'])];
      },
      { external },
    );
    console.log(
      `[editor] propriedade (sintético com capa/redirecionamentos/tabela): ${out.applied} aplicados, ${out.refused} recusados/sem efeito, ${out.snapshotSaves} gravações por instantâneo; slide da capa saiu ${covers}× (capa automática ${coverDeleted}×); redirecionamentos de objeto esvaziados ${redirectsGone}×`,
    );
    expect(out.applied).toBeGreaterThan(500);
    expect(coverDeleted).toBe(covers); // desfazer/excluir: a capa nunca fica no slide que saiu
    undoAllRedoAll(store, original, out);
  });

  it('projeto sintético com o limite PADRÃO (500): desfazer tudo = o documento do PISO, não o original', () => {
    const original = syntheticDoc();
    const store = storeWith(original);
    const out = runSequence(store, 23, 1000, fullCheck, { noUndo: true });
    expect(store.getState().history.floorId).toBeGreaterThan(0);
    undoAllRedoAll(store, original, out);
    expect(store.getState().isDirty()).toBe(true); // nunca gravado e com mudanças: sujo
  });
});

// ---------------------------------------------------------------------------
// SUB real (cópia dos JSON numa pasta temporária — outros agentes reimportam local/projects)
// ---------------------------------------------------------------------------

const SUB_REAL = join(LOCAL_PROJECTS, 'subteste');
const HAS_SUB = existsSync(join(SUB_REAL, 'project.json'));
/** `VNBOBO_E01_STRICT=1`: validade + integridade COMPLETAS em todo passo também no SUB. */
const STRICT = process.env['VNBOBO_E01_STRICT'] === '1';
let subDir: string | null = null;
afterAll(() => {
  if (subDir) rmSync(subDir, { recursive: true, force: true });
});

function subDoc(): EditorDoc {
  if (!subDir) {
    subDir = mkdtempSync(join(tmpdir(), 'vnbobo-e01-sub-'));
    cpSync(join(SUB_REAL, 'project.json'), join(subDir, 'project.json'));
    cpSync(join(SUB_REAL, 'chapters'), join(subDir, 'chapters'), { recursive: true });
    if (existsSync(join(SUB_REAL, 'data'))) cpSync(join(SUB_REAL, 'data'), join(subDir, 'data'), { recursive: true });
  }
  const dir = subDir;
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

describe.skipIf(!HAS_SUB)('propriedade no SUB TESTE() real (cópia)', () => {
  it(
    '1.000 comandos: cada passo válido (o que mudou; tudo a cada 100), desfazer tudo = original, refazer = final',
    () => {
      const original = subDoc();
      const strict = STRICT;
      expect(docProblems(original)).toEqual([]);
      // as tabelas (cartas, tipos…): "Limpar mídia não usada" recebe o texto delas, e as imagens
      // citadas SÓ nelas (as cartas da batalha) nunca podem sair
      const external = {
        files: Object.fromEntries(
          original.project.tables.map((t) => [t.file, readFileSync(join(subDir!, t.file), 'utf8')] as const),
        ),
      };
      const tableAssets = Object.keys(original.project.assets).filter((id) =>
        Object.values(external.files).some((text) => text.includes(id)),
      );
      expect(tableAssets.length).toBeGreaterThan(0);
      const store = storeWith(original, 2000);
      const t0 = performance.now();
      const out = runSequence(
        store,
        5,
        1000,
        (b, a, i) => [
          ...(strict || i % 100 === 99 ? docProblems(a) : validateChanged(b, a, { project: i % 10 === 9 })),
          ...projectRefProblems(a),
          ...tableAssets.filter((id) => !a.project.assets[id]).map((id) => `imagem de tabela ${id} saiu`),
        ],
        { external },
      );
      const ms = performance.now() - t0;
      console.log(
        `[editor] propriedade (SUB, ${strict ? 'integridade em TODO passo' : 'slides mudados a cada passo, project.json a cada 10, tudo a cada 100'}): ${out.applied} aplicados, ${out.refused} recusados/sem efeito, ${out.undos} desfazer, ${out.snapshotSaves} gravações por instantâneo; ${(ms / 1000).toFixed(1)} s; passo mais lento ${out.maxStepMs.toFixed(0)} ms (gerar ${(out.ms.gen / 1000).toFixed(1)} s, aplicar ${(out.ms.act / 1000).toFixed(1)} s, conferir ${(out.ms.check / 1000).toFixed(1)} s)`,
      );
      expect(docProblems(out.final)).toEqual([]);
      undoAllRedoAll(store, original, out);
    },
    // modo estrito: integridade completa em cada um dos 1.000 passos (~0,5 s cada)
    STRICT ? 3_600_000 : 600_000,
  );
});
