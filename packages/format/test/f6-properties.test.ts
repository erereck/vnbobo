/**
 * F6 — PROPRIEDADES da lógica (L00 (c) e (f); FORMATO §5.9), com mundos SINTÉTICOS sorteados (semente fixa,
 * reproduzível) que incluem temporizadores, Regras do Slide e do CAPÍTULO, HUD e pausa do capítulo,
 * `showWhen` (cópias `Section.conditional`), `Advance.when`, módulos e ações aninhadas:
 *
 * 1. validação (`ENGINE_ACCEPT`) + integridade SEM erro;
 * 2. TODO ID de slide/objeto do JSON (campos novos inclusive) é visitado por `forEachReference` (slides) ou
 *    `forEachProjectReference` (`project.json`, menos a pertença às seções);
 * 3. `remapIds`/`remapProjectIds` ida e volta = identidade (e a ida não deixa ID antigo);
 * 4. excluir QUALQUER slide citado, com redirecionamento (links → outro slide; HUD/pausa → limpos; seção →
 *    `syncSectionCopies`; `redirects`), = validação + integridade sem erro;
 * 5. `resolveSequential(…, { skip })` = modelo ingênuo em 1.000 sequências sorteadas (ocultos, `onEnd`,
 *    tudo pulado, partida de um slide pulado) — e o `conditionalSkip` do índice;
 * 6. `syncSectionCopies`: `hidden` e `conditional` = os dos slides, para seções sorteadas.
 *
 * Portão: `F6_WORLDS` mundos (padrão 2.000). Rodada longa: `F6_WORLDS=20000 npx vitest run --project format
 * test/f6-properties.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  buildProjectIndex,
  checkProjectIntegrity,
  conditionalSkip,
  emptyProject,
  ENGINE_ACCEPT,
  forEachProjectReference,
  forEachReference,
  remapIds,
  remapProjectIds,
  resolveSequential,
  syncSectionCopies,
  validateProject,
  validateSectionFile,
  type Action,
  type Chapter,
  type Project,
  type Section,
  type SectionFile,
  type SequentialNav,
  type SceneObject,
  type Slide,
  type SlideId,
  type ValidationResult,
} from '../src/index.ts';

// ---------------------------------------------------------------------------
// Sorteio
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const int = (r: R, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
const chance = (r: R, p: number): boolean => r() < p;

const WORLDS = Number(process.env['F6_WORLDS'] ?? 2000);
const SEEDS = Array.from({ length: WORLDS }, (_, i) => 6000 + i * 7919);
/**
 * Limites de tempo que CRESCEM com a rodada (a rodada longa `F6_WORLDS=20000` tem de caber): 7,6–13 s sozinho
 * e ~52 s com a máquina carregada para os 2.000 mundos do portão (≈ 30 ms/mundo com carga; 6.000 mundos levaram
 * 190 s) → 100 ms por mundo, nunca menos que 120 s. Os outros testes (1.000 sequências/seções) têm folga fixa
 * para a carga.
 */
const WORLDS_TIMEOUT_MS = Math.max(120_000, WORLDS * 100);
const LOADED_TIMEOUT_MS = 60_000;

// ---------------------------------------------------------------------------
// Mundo
// ---------------------------------------------------------------------------

interface World {
  project: Project;
  files: SectionFile[];
}

function genWorld(seed: number): World {
  const r = mulberry32(seed);
  const p = emptyProject('mundo', 'Mundo', 'c0', 'c0.s1');
  p.variables.push(
    { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
    { name: 'Vida', type: 'number', initial: 3, scope: 'series' },
    { name: 'Itens', type: 'list', initial: [], scope: 'series', ...(chance(r, 0.5) ? { itemTable: 'itens' } : {}) },
  );
  p.tables.push({ id: 'itens', file: 'data/itens.json', columns: [{ name: 'imagem', type: 'asset' }] });
  p.modules = [{ id: 'm', entry: 'builtin:m' }];
  p.chapters = [];
  const files: SectionFile[] = [];
  const slides: Slide[] = [];
  let n = 1;
  const nCh = int(r, 1, 3);
  // 1ª passada: a ESTRUTURA (IDs), para as ações poderem citar qualquer slide
  const plan: { ch: string; sections: { id: string; ids: string[] }[]; hud?: string; pause?: string }[] = [];
  for (let ci = 0; ci < nCh; ci++) {
    const ch = `c${ci}`;
    const sections = Array.from({ length: int(r, 1, 3) }, (_, si) => ({
      id: `sec${si}`,
      ids: Array.from({ length: int(r, 1, 5) }, () => `${ch}.s${n++}`),
    }));
    const entry: (typeof plan)[number] = { ch, sections };
    if (chance(r, 0.5)) {
      entry.hud = `${ch}.s${n++}`;
      sections.push({ id: 'hud', ids: [entry.hud] });
    }
    if (chance(r, 0.3)) {
      entry.pause = `${ch}.s${n++}`;
      pick(r, sections).ids.push(entry.pause);
    }
    plan.push(entry);
  }
  const allIds = plan.flatMap((c) => c.sections.flatMap((s) => s.ids));
  const TRIGGER = (): string =>
    pick(r, [
      'Placar >= 2',
      'Vida > 0',
      `visited("${pick(r, allIds)}")`,
      'has(Itens, "a")',
      `not visited("${pick(r, allIds)}")`,
    ]);
  const GAME = (): string => pick(r, ['slideTime() > 500', 'Placar > 1', 'rand(1, 6) > 3', 'true']);

  const actions = (local: readonly string[], depth = 0): Action[] => {
    const out: Action[] = [];
    for (let i = int(r, 1, 3); i > 0; i--) {
      const k = int(r, 0, depth >= 2 ? 7 : 10);
      const slide = pick(r, allIds);
      switch (k) {
        case 0:
          out.push({ do: 'goto', slide });
          break;
        case 1:
          out.push({ do: 'call', slide });
          break;
        case 2:
          out.push(chance(r, 0.5) ? { do: 'gameOver', slide, offerRetry: true } : { do: 'gameOver' });
          break;
        case 3:
          out.push({ do: 'randomGoto', slides: [slide, pick(r, allIds)] });
          break;
        case 4:
          if (local.length) out.push({ do: pick(r, ['show', 'hide'] as const), targets: [pick(r, local)] });
          else out.push({ do: 'next' });
          break;
        case 5:
          out.push({ do: 'setVar', name: pick(r, ['Placar', 'Vida']), op: 'add', value: '1' });
          break;
        case 6:
          out.push({ do: 'giveItem', list: 'Itens', item: '"a"' });
          break;
        case 7:
          out.push({ do: pick(r, ['next', 'prev', 'return'] as const) });
          break;
        case 8:
          out.push({
            do: 'if',
            cond: GAME(),
            then: actions(local, depth + 1),
            ...(chance(r, 0.5) ? { else: actions(local, depth + 1) } : {}),
          });
          break;
        case 9:
          out.push({ do: 'startModule', module: 'm', checkpoint: slide, onWin: actions(local, depth + 1) });
          break;
        default:
          if (local.length) out.push({ do: 'setText', target: pick(r, local), text: 'Placar: {Placar}' });
          else out.push({ do: 'next', when: GAME() });
      }
    }
    return out;
  };

  for (const c of plan) {
    const chapter: Chapter = { id: c.ch, title: c.ch, start: '', sections: [] };
    for (const sec of c.sections) {
      const secSlides: Slide[] = [];
      for (const id of sec.ids) {
        const special = id === c.hud || id === c.pause;
        const objIds = Array.from({ length: int(r, 0, 3) }, (_, k) => `${id}/${k + 1}`);
        const objects: SceneObject[] = objIds.map((oid) => ({
          id: oid,
          name: `obj${oid.length}`,
          kind: 'shape',
          x: 10,
          y: 10,
          w: 100,
          h: 66,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#336699' },
          ...(chance(r, 0.6) ? { on: { click: actions(objIds) } } : {}),
          ...(chance(r, 0.2) ? { visibleWhen: GAME() } : {}),
        }));
        const s: Slide = {
          id,
          hidden: special || chance(r, 0.15),
          ...(special ? { kind: 'system' as const } : {}),
          background: { type: 'solid', color: '#000000' },
          objects,
          advance: {
            onClick: chance(r, 0.5),
            ...(chance(r, 0.2) ? { when: TRIGGER() } : {}),
            ...(chance(r, 0.2) ? { tapAnywhere: true, tapActions: actions(objIds) } : {}),
          },
        };
        if (!special) {
          if (chance(r, 0.3)) s.showWhen = TRIGGER();
          if (chance(r, 0.15)) s.hud = pick(r, ['hide', 'show'] as const);
          if (chance(r, 0.1))
            s.module = { module: 'm', onWin: actions(objIds), onLose: actions(objIds), checkpoint: pick(r, allIds) };
          if (chance(r, 0.3)) s.onEnter = actions(objIds);
          const timers = Array.from({ length: int(r, 0, 2) }, (_, k) => ({
            id: `t${k}`,
            afterMs: int(r, 1, 5000),
            ...(chance(r, 0.4) ? { repeat: true } : {}),
            ...(chance(r, 0.4) ? { when: GAME() } : {}),
            actions: actions(objIds),
          }));
          if (timers.length) s.timers = timers;
          const watches = Array.from({ length: int(r, 0, 2) }, (_, k) => {
            const vars = chance(r, 0.5);
            return {
              id: `w${k}`,
              ...(vars ? { vars: [pick(r, ['Placar', 'Vida', 'Itens'])] } : {}),
              ...(!vars || chance(r, 0.3) ? { when: TRIGGER() } : {}),
              actions: actions(objIds),
            };
          });
          if (watches.length) s.watches = watches;
        } else if (id === c.hud) {
          // botões do HUD (abrir a pausa/um slide)
          s.objects = s.objects.map((o) => ({ ...o, on: { click: [{ do: 'call', slide: pick(r, allIds) }] } }));
        }
        secSlides.push(s);
        slides.push(s);
      }
      const section: Section = { id: sec.id, title: sec.id, file: `chapters/${c.ch}/${sec.id}.json`, slides: sec.ids };
      syncSectionCopies(section, new Map(secSlides.map((s) => [s.id, s])));
      chapter.sections.push(section);
      files.push({ format: 'novelo/1', chapter: c.ch, section: sec.id, slides: secSlides });
    }
    chapter.start =
      c.sections.flatMap((s) => s.ids).find((id) => id !== c.hud && id !== c.pause) ?? c.sections[0]!.ids[0]!;
    if (c.hud) chapter.hud = { slide: c.hud };
    if (c.pause) chapter.pauseSlide = c.pause;
    if (chance(r, 0.4))
      chapter.watches = Array.from({ length: int(r, 1, 2) }, (_, k) => ({
        id: `r${k}`,
        ...(chance(r, 0.5) ? { vars: ['Vida'] } : { when: 'Vida <= 0' }),
        actions: actions([]),
      }));
    if (chance(r, 0.2)) chapter.onEnd = pick(r, ['endShow', 'loop'] as const);
    p.chapters.push(chapter);
  }
  p.start = p.chapters[0]!.start;
  if (chance(r, 0.3)) p.cover = { slide: pick(r, allIds) };
  return { project: p, files };
}

// ---------------------------------------------------------------------------
// Conferências
// ---------------------------------------------------------------------------

function errorsOfWorld(w: World): string[] {
  const out: string[] = [];
  const add = (r: ValidationResult<unknown>): void => {
    if (!r.ok) out.push(...r.errors.map((e) => `${e.path}: ${e.message}`));
  };
  add(validateProject(w.project, ENGINE_ACCEPT));
  for (const f of w.files) add(validateSectionFile(f, ENGINE_ACCEPT));
  for (const i of checkProjectIntegrity(w.project, w.files))
    if (i.severity === 'error') out.push(`${i.path}: ${i.message}`);
  return out;
}

/** Folhas de texto iguais a um ID conhecido (fora `skip`), com o caminho. */
function idLeaves(
  v: unknown,
  known: ReadonlySet<string>,
  skip: (path: string) => boolean,
  path = '$',
  out: string[] = [],
): string[] {
  if (typeof v === 'string') {
    if (known.has(v) && !skip(path)) out.push(v);
  } else if (Array.isArray(v)) v.forEach((x, i) => idLeaves(x, known, skip, `${path}[${i}]`, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) idLeaves(x, known, skip, `${path}.${k}`, out);
  return out;
}

const MEMBERSHIP = /\.sections\[\d+\]\.(slides|hidden)\[\d+\]$/;
const sorted = (xs: readonly string[]): string[] => [...xs].sort();

function slidesOf(w: World): Slide[] {
  return w.files.flatMap((f) => f.slides);
}

/** Exclui `victim` com redirecionamento para `target` (a operação do editor, em forma pura). */
function deleteWithRedirect(w: World, victim: SlideId, target: SlideId): World {
  const map = { slides: new Map([[victim, target]]) };
  const project = structuredClone(w.project);
  for (const ch of project.chapters) {
    if (ch.hud?.slide === victim) delete ch.hud;
    if (ch.pauseSlide === victim) delete ch.pauseSlide;
  }
  const next = remapProjectIds(project, map);
  next.redirects = { ...next.redirects, slides: { ...next.redirects?.slides, [victim]: target } };
  const files = w.files.map((f) => ({
    ...f,
    slides: f.slides.filter((s) => s.id !== victim).map((s) => remapIds(s, map)),
  }));
  const byId = new Map(files.flatMap((f) => f.slides).map((s) => [s.id, s]));
  for (const ch of next.chapters)
    for (const sec of ch.sections) {
      sec.slides = sec.slides.filter((id) => id !== victim);
      syncSectionCopies(sec, byId);
    }
  return { project: next, files };
}

describe(`F6 — propriedades com mundo sorteado (${WORLDS} mundos)`, () => {
  it(
    'validação + integridade sem erro; todo ID visitado; remapear ida e volta; excluir citado com redirecionamento',
    () => {
      let deletions = 0;
      let withRules = 0;
      let withHud = 0;
      let newFieldRefs = 0;
      // falhas acumuladas (um `expect` por referência custaria ~10× o tempo do portão)
      const fails: string[] = [];
      const check = (ok: boolean, msg: () => string): void => {
        if (!ok && fails.length < 20) fails.push(msg());
      };
      const same = (a: readonly string[], b: readonly string[]): boolean => {
        const x = sorted(a);
        const y = sorted(b);
        return x.length === y.length && x.every((v, i) => v === y[i]);
      };
      for (const seed of SEEDS) {
        const w = genWorld(seed);
        const ctx = `semente ${seed}`;
        const errs = errorsOfWorld(w);
        check(!errs.length, () => `${ctx}: ${errs.join(' | ')}`);
        const slides = slidesOf(w);
        const slideIds = new Set(slides.map((s) => s.id));
        const objIds = new Set(slides.flatMap((s) => s.objects.map((o) => o.id)));
        const known = new Set([...slideIds, ...objIds]);
        if (w.project.chapters.some((c) => c.watches)) withRules++;
        if (w.project.chapters.some((c) => c.hud)) withHud++;

        // (2) todo ID do JSON é visitado (definições inclusive) — campos novos e antigos
        for (const s of slides) {
          const seen: string[] = [];
          forEachReference(s, (ref) => {
            seen.push(ref.id);
            if (/^slide\.(timer|watch):/.test(ref.where)) newFieldRefs++;
          });
          const leaves = idLeaves(s, known, () => false);
          check(same(seen, leaves), () => `${ctx} ${s.id}: visitados ${sorted(seen)} × JSON ${sorted(leaves)}`);
        }
        const projSeen: string[] = [];
        forEachProjectReference(w.project, (ref) => {
          projSeen.push(ref.id);
          if (ref.where === 'chapter.hud' || ref.where.startsWith('chapter.watch:')) newFieldRefs++;
        });
        const projLeaves = idLeaves(w.project, known, (path) => MEMBERSHIP.test(path));
        check(same(projSeen, projLeaves), () => `${ctx} projeto: ${sorted(projSeen)} × ${sorted(projLeaves)}`);

        // (3) ida e volta = identidade; a ida não deixa ID antigo
        const fwd = new Map([...slideIds].map((id, i) => [id, `z${id.split('.')[0]}.s${90000 + i}`] as const));
        const ofw = new Map(
          [...objIds].map((id) => [id, `${fwd.get(id.split('/')[0]!)!}/${id.split('/')[1]!}`] as const),
        );
        const inv = {
          slides: new Map([...fwd].map(([a, b]) => [b, a])),
          objects: new Map([...ofw].map(([a, b]) => [b, a])),
        };
        for (const s of slides) {
          const there = remapIds(s, { slides: fwd, objects: ofw });
          forEachReference(there, (ref) =>
            check(!known.has(ref.id), () => `${ctx} ${s.id} ${ref.where}: sobrou ${ref.id}`),
          );
          check(
            JSON.stringify(remapIds(there, inv)) === JSON.stringify(s),
            () => `${ctx} ${s.id}: ida e volta mudou o slide`,
          );
        }
        const pThere = remapProjectIds(w.project, { slides: fwd });
        forEachProjectReference(pThere, (ref) =>
          check(!slideIds.has(ref.id), () => `${ctx} ${ref.where}: sobrou ${ref.id}`),
        );
        check(
          JSON.stringify(remapProjectIds(pThere, inv)) === JSON.stringify(w.project),
          () => `${ctx}: ida e volta mudou o projeto`,
        );

        // (4) excluir qualquer slide CITADO (até 3 por mundo), com redirecionamento → sem erro
        const r = mulberry32(seed ^ 0x5eed);
        const cited = new Set<string>();
        for (const s of slides)
          forEachReference(s, (ref) => void (!ref.definition && ref.kind === 'slide' && cited.add(ref.id)));
        forEachProjectReference(w.project, (ref) => void (ref.kind === 'slide' && cited.add(ref.id)));
        let cur = w;
        for (let k = 0; k < 3 && cited.size; k++) {
          const victim = pick(r, [...cited]);
          cited.delete(victim);
          const rest = slidesOf(cur)
            .map((s) => s.id)
            .filter((id) => id !== victim);
          if (!rest.length || !slideIds.has(victim)) continue;
          const target = pick(r, rest);
          cur = deleteWithRedirect(cur, victim, target);
          deletions++;
          const e2 = errorsOfWorld(cur);
          check(!e2.length, () => `${ctx} excluir ${victim} → ${target}: ${e2.join(' | ')}`);
          // nada mais cita o excluído (fora `redirects`, que são as chaves mortas)
          for (const s of slidesOf(cur))
            forEachReference(s, (ref) => check(ref.id !== victim, () => `${ctx}: ${ref.where} ainda cita ${victim}`));
          forEachProjectReference(cur.project, (ref) =>
            check(ref.id !== victim, () => `${ctx}: ${ref.where} ainda cita ${victim}`),
          );
        }
      }
      expect(fails).toEqual([]);
      // o sorteio exercitou o que importa
      expect(withRules).toBeGreaterThan(WORLDS * 0.2);
      expect(withHud).toBeGreaterThan(WORLDS * 0.3);
      expect(newFieldRefs).toBeGreaterThan(WORLDS);
      expect(deletions).toBeGreaterThan(WORLDS * 2);
    },
    WORLDS_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// (5) navegação sequencial com `skip` × modelo ingênuo
// ---------------------------------------------------------------------------

/** Modelo ingênuo, escrito à parte da regra normativa (FORMATO §5.9.3) — por filtragem, não por laço. */
function naive(
  list: readonly string[],
  hidden: ReadonlySet<string>,
  skipped: ReadonlySet<string>,
  from: string,
  nav: SequentialNav,
): string | null {
  const at = list.indexOf(from);
  const shown = list.filter((id) => !hidden.has(id) && !skipped.has(id));
  if (nav === 'first') return shown[0] ?? list[0] ?? null;
  if (nav === 'last') return shown.at(-1) ?? list.at(-1) ?? null;
  if (hidden.has(from)) return list[nav === 'next' ? at + 1 : at - 1] ?? null; // a partir de oculto: o vizinho
  const after = shown.filter((id) => (nav === 'next' ? list.indexOf(id) > at : list.indexOf(id) < at));
  return (nav === 'next' ? after[0] : after.at(-1)) ?? null; // null = onEnd
}

describe('F6 — `resolveSequential` com `skip` = modelo ingênuo (1.000 sequências)', () => {
  it(
    'ocultos, pulados, tudo pulado, partida de pulado, onEnd e o `conditionalSkip` da cópia da seção',
    () => {
      const r = mulberry32(424242);
      let allSkipped = 0;
      let fromSkipped = 0;
      let toEnd = 0;
      for (let q = 0; q < 1000; q++) {
        const len = int(r, 1, 9);
        const list = Array.from({ length: len }, (_, i) => `c.s${i + 1}`);
        const everything = chance(r, 0.1);
        const hidden = new Set(list.filter(() => chance(r, 0.25)));
        const skipped = new Set(list.filter((id) => !hidden.has(id) && (everything || chance(r, 0.3))));
        if (everything) allSkipped++;
        // projeto com a cópia `Section.conditional` (`F` = falsa agora, `T` = verdadeira)
        const p = emptyProject('seq', 'Seq', 'c', list[0]!);
        const cut = int(r, 0, len);
        const sec = (id: string, ids: string[]): Section => {
          const s: Section = { id, title: id, file: `chapters/c/${id}.json`, slides: ids };
          syncSectionCopies(
            s,
            new Map(
              ids.map((x) => [
                x,
                {
                  hidden: hidden.has(x),
                  ...(skipped.has(x) || chance(r, 0.3) ? { showWhen: skipped.has(x) ? 'F' : 'T' } : {}),
                },
              ]),
            ),
          );
          return s;
        };
        p.chapters[0]!.sections = [sec('a', list.slice(0, cut)), sec('b', list.slice(cut))];
        const index = buildProjectIndex(p);
        const skip = conditionalSkip(index, (c) => c === 'T');
        for (const from of list)
          for (const nav of ['next', 'prev', 'first', 'last'] as const) {
            const want = naive(list, hidden, skipped, from, nav);
            expect(
              resolveSequential(index, from, nav, { skip }),
              `${q} ${list.join(',')} h=${[...hidden]} s=${[...skipped]} ${from} ${nav}`,
            ).toBe(want);
            expect(resolveSequential(index, from, nav, { skip: (id) => skipped.has(id) })).toBe(want);
            if (skipped.has(from)) fromSkipped++;
            if (want === null && nav === 'next') toEnd++;
          }
      }
      expect(allSkipped).toBeGreaterThan(50);
      expect(fromSkipped).toBeGreaterThan(500);
      expect(toEnd).toBeGreaterThan(500);
    },
    LOADED_TIMEOUT_MS,
  );
});

// ---------------------------------------------------------------------------
// (6) syncSectionCopies em seções sorteadas
// ---------------------------------------------------------------------------

describe('F6 — `syncSectionCopies` em seções sorteadas', () => {
  it(
    '`hidden` e `conditional` = os dos slides; 2ª chamada não muda nada; slide desconhecido mantém a cópia',
    () => {
      const r = mulberry32(777);
      for (let q = 0; q < 1000; q++) {
        const ids = Array.from({ length: int(r, 0, 10) }, (_, i) => `c.s${i + 1}`);
        const slides = new Map(
          ids.map((id) => [
            id,
            { hidden: chance(r, 0.3), ...(chance(r, 0.4) ? { showWhen: `Placar > ${int(r, 0, 9)}` } : {}) },
          ]),
        );
        // cópias velhas (lixo) que a sincronização tem de consertar
        const sec: Section = { id: 's', title: 's', file: 'f.json', slides: ids };
        if (chance(r, 0.5)) sec.hidden = ids.filter(() => chance(r, 0.5));
        if (chance(r, 0.5))
          sec.conditional = Object.fromEntries(ids.filter(() => chance(r, 0.5)).map((id) => [id, 'velha']));
        const old = structuredClone(sec);
        syncSectionCopies(sec, slides);
        const wantHidden = ids.filter((id) => slides.get(id)!.hidden);
        const wantCond = Object.fromEntries(
          ids.flatMap((id) => (slides.get(id)!.showWhen !== undefined ? [[id, slides.get(id)!.showWhen!]] : [])),
        );
        expect(sec.hidden ?? []).toEqual(wantHidden);
        expect(sec.conditional ?? {}).toEqual(wantCond);
        // vazio = o campo SAI quando a sincronização escreve; uma cópia vazia que já existia fica (nada mudou)
        const hadHidden = Array.isArray(old.hidden) && old.hidden.length === 0 && wantHidden.length === 0;
        const hadCond =
          old.conditional !== undefined && Object.keys(old.conditional).length === 0 && !Object.keys(wantCond).length;
        expect('hidden' in sec).toBe(wantHidden.length > 0 || hadHidden);
        expect('conditional' in sec).toBe(Object.keys(wantCond).length > 0 || hadCond);
        expect(syncSectionCopies(sec, slides)).toBe(false);
        // metade dos slides "não carregada": a cópia deles fica como está
        const known = new Set(ids.filter(() => chance(r, 0.5)));
        const before = structuredClone(sec);
        for (const id of known) slides.set(id, { hidden: !slides.get(id)!.hidden });
        syncSectionCopies(sec, (id) => (known.has(id) ? slides.get(id) : undefined));
        for (const id of ids.filter((x) => !known.has(x))) {
          expect((sec.hidden ?? []).includes(id)).toBe((before.hidden ?? []).includes(id));
          expect(sec.conditional?.[id]).toBe(before.conditional?.[id]);
        }
        for (const id of known) {
          expect((sec.hidden ?? []).includes(id)).toBe(slides.get(id)!.hidden);
          expect(sec.conditional?.[id]).toBeUndefined();
        }
      }
    },
    LOADED_TIMEOUT_MS,
  );
});
