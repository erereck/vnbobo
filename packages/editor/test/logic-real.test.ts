// @vitest-environment node
/**
 * L06 — os 3 jogos importados (`local/projects`, só na máquina do autor: `skipIf`; os JSON COPIADOS para uma pasta
 * temporária — outros agentes reimportam), critérios (c), (g) e (h) do PLANO_F6 L06:
 *
 * - TODAS as listas de ações abrem no MODO SIMPLES quando couber (as caixas "Mudar variável"/"Dar item" + a opção) e
 *   TODO `if` em BLOCOS (os endereços das sublistas, em qualquer profundidade — a contagem bate com o censo do
 *   formato, `forEachAction`) — e, gravadas sem mudança, ficam IDÊNTICAS: o modo simples remonta a MESMA lista, cada
 *   sublista relida e regravada pelo endereço é a mesma, e os comandos da L06 com os valores de hoje (Avançar após…
 *   para, Mostrar na sequência, Só deixar avançar, Regras do Slide, Minigame deste slide) = 0 patch;
 * - o "Avançar após N s para: Próximo slide (<título do seguinte>)" de todo slide com `afterMs` (os QTE do JANTAR);
 * - os selos da lógica de todos os slides (quantos e quanto custa).
 *
 * Os números aparecem no console (registrados no CONTRACT).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  forEachAction,
  forEachActionIn,
  forEachChapterAction,
  forEachLayoutAction,
  forEachObject,
  serializeDocument,
  type Action,
  type Interactions,
  type Project,
  type Run,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import { actionUi } from '../src/actions/catalog.ts';
import { addrKey, listAt, withListAt, type ListAddr } from '../src/actions/list-model.ts';
import { runCommand } from '../src/doc/command.ts';
import { setAdvanceTarget, setSlideConditions, setSlideModule, setSlideRules } from '../src/doc/commands/logic.ts';
import { createDoc, orderedSlideIds } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { rawSlide, walkObjects } from '../src/doc/slide-view.ts';
import { advanceTargetOf, advanceTargetPhrase, slideLogicBadge } from '../src/logic/model.ts';
import { simpleList, simpleModelOf } from '../src/panes/actions/ActionsPane.tsx';
import { LOCAL_PROJECTS, seqUlid } from './support.ts';

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const available = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));

/**
 * Os endereços de TODAS as sublistas de uma lista, em profundidade — pelos campos do CATÁLOGO que a lista de ações
 * desenha como sublista (`actions`: Então/Senão, "Se estiver cheia", Depois, Se vencer/perder/pular; `outcomes`:
 * os resultados com nome).
 */
function subLists(list: readonly Action[], addr: ListAddr = []): ListAddr[] {
  const out: ListAddr[] = [];
  list.forEach((a, index) => {
    for (const f of actionUi(a.do).fields) {
      const v = (a as unknown as Record<string, unknown>)[f.key];
      if (f.kind === 'actions' && Array.isArray(v)) {
        const at: ListAddr = [...addr, { index, key: f.key }];
        out.push(at, ...subLists(v as Action[], at));
      } else if (f.kind === 'outcomes' && v && typeof v === 'object') {
        for (const [name, l] of Object.entries(v as Record<string, Action[]>)) {
          const at: ListAddr = [...addr, { index, key: f.key, name }];
          out.push(at, ...subLists(l, at));
        }
      }
    }
  });
  return out;
}

/** As listas de ações de nível mais alto de um slide CRU (os mesmos lugares do `forEachAction` do formato). */
function slideLists(slide: Slide): [string, readonly Action[] | undefined][] {
  const out: [string, readonly Action[] | undefined][] = [];
  forEachObject(slide.objects, (o) => {
    out.push([`${o.id} click`, o.on?.click], [`${o.id} hover`, o.on?.hover]);
    const runs: Run[] = o.kind === 'shape' && o.text ? o.text.paragraphs.flatMap((p) => p.runs) : [];
    for (const r of runs) out.push([`${o.id} link`, r.link?.click], [`${o.id} link hover`, r.link?.hover]);
    if (o.kind === 'control' && o.control.type === 'textInput') out.push([`${o.id} submit`, o.control.onSubmit]);
  });
  out.push(['tap', slide.advance.tapActions], ['onEnter', slide.onEnter], ['onExit', slide.onExit]);
  for (const [name, l] of Object.entries(slide.input ?? {})) out.push([`input.${name}`, l]);
  if (slide.module) {
    out.push(['module.onWin', slide.module.onWin], ['module.onLose', slide.module.onLose]);
    for (const [name, l] of Object.entries(slide.module.outcomes ?? {})) out.push([`module.${name}`, l]);
  }
  if (slide.challenge) {
    out.push(['challenge.onWin', slide.challenge.onWin], ['challenge.onLose', slide.challenge.onLose]);
    out.push(['challenge.onSkip', slide.challenge.onSkip]);
    for (const [name, l] of Object.entries(slide.challenge.outcomes ?? {})) out.push([`challenge.${name}`, l]);
  }
  for (const [id, ov] of Object.entries(slide.overrides ?? {}))
    for (const r of ov.text?.paragraphs.flatMap((p) => p.runs) ?? [])
      out.push([`${id} override link`, r.link?.click], [`${id} override link hover`, r.link?.hover]);
  for (const t of slide.timers ?? []) out.push([`timer ${t.id}`, t.actions]);
  for (const w of slide.watches ?? []) out.push([`watch ${w.id}`, w.actions]);
  return out;
}

describe.skipIf(!available)(
  'jogos importados (cópia): modo simples, blocos Se/Senão e comandos sem mudança = idênticos',
  () => {
    const tmp = available ? mkdtempSync(join(tmpdir(), 'vnbobo-l06-real-')) : '';
    afterAll(() => {
      if (tmp) rmSync(tmp, { recursive: true, force: true });
    });

    for (const game of GAMES) {
      it(`${game}: todas as listas e todos os slides`, () => {
        const src = join(LOCAL_PROJECTS, game);
        const dir = join(tmp, game);
        cpSync(join(src, 'project.json'), join(dir, 'project.json'));
        cpSync(join(src, 'chapters'), join(dir, 'chapters'), { recursive: true });
        const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
        const files = project.chapters.flatMap((c) =>
          c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
        );
        const doc = createDoc(project, files);
        const ctx = { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 };
        const s = {
          lists: 0,
          allLists: 0,
          actions: 0,
          simple: 0,
          moreList: 0,
          boxes: 0,
          ifs: 0,
          elseIf: 0,
          afterMs: 0,
          afterMs2s: 0,
          timers: 0,
          commands: 0,
          badges: 0,
          badgeMs: 0,
        };
        const diffs: string[] = [];
        const objectList = (where: string, list: readonly Action[] | undefined): void => {
          if (!list?.length) return;
          s.lists++;
          const m = simpleModelOf(list);
          if (m) {
            s.simple++;
            if (m.setVar || m.giveItem) s.boxes++;
            if (serializeDocument(simpleList(m)) !== serializeDocument(list)) diffs.push(`${where}: modo simples`);
          } else s.moreList++;
        };
        // cada `if` (em QUALQUER profundidade e sublista) vira bloco; reler e regravar cada sublista pelo endereço
        // (o que o bloco e o arrastar fazem) devolve a MESMA lista
        const ifsIn = (l: readonly Action[] | undefined): number => (l ?? []).filter((a) => a.do === 'if').length;
        const blocks = (where: string, list: readonly Action[] | undefined): void => {
          if (!list?.length) return;
          s.ifs += ifsIn(list);
          s.allLists++;
          forEachActionIn(list, { where }, () => void s.actions++);
          for (const addr of subLists(list)) {
            const sub = listAt(list, addr);
            s.ifs += ifsIn(sub);
            for (const a of sub ?? [])
              if (a.do === 'if' && a.else?.length === 1 && a.else[0]?.do === 'if' && a.else[0].when === undefined)
                s.elseIf++;
            const again = withListAt(list, addr, (l) => [...l]);
            if (serializeDocument(again) !== serializeDocument(list)) diffs.push(`${where}: sublista ${addrKey(addr)}`);
          }
          for (const a of list)
            if (a.do === 'if' && a.else?.length === 1 && a.else[0]?.do === 'if' && a.else[0].when === undefined)
              s.elseIf++;
        };
        // o censo do FORMATO (o mesmo percurso do verificador e da integridade)
        let census = 0;
        const countIf = (a: Action): void => void (a.do === 'if' && census++);
        for (const c of project.chapters) {
          forEachChapterAction(c, countIf);
          for (const w of c.watches ?? []) blocks(`${c.id} chapter.watch ${w.id}`, w.actions);
        }
        for (const l of project.layouts ?? []) {
          forEachLayoutAction(l, countIf);
          const holder = { id: 'layout.s0', hidden: false, background: { type: 'none' }, objects: l.objects ?? [] };
          for (const [k, list] of slideLists({ ...holder, advance: { onClick: false } } as Slide))
            blocks(`layout ${l.id} ${k}`, list);
        }
        for (const id of orderedSlideIds(project)) {
          const raw = rawSlide(doc, id) as Slide;
          forEachAction(raw, countIf);
          walkObjects(doc, id, (o) => {
            const on = o.on as Interactions | undefined;
            objectList(`${id} ${o.id} click`, on?.click);
            objectList(`${id} ${o.id} hover`, on?.hover);
          });
          for (const [k, l] of slideLists(raw)) blocks(`${id} ${k}`, l);
          // "Avançar após N s para:" — o controle mostra "Próximo slide (<título do seguinte>)"
          const target = advanceTargetOf(raw);
          if (target.kind === 'next') {
            s.afterMs++;
            if (target.ms === 2000) s.afterMs2s++;
            const phrase = advanceTargetPhrase(doc, id, target) ?? '';
            if (!/^Avançar após [\d,]+ (s|ms) para: Próximo slide \(.+\)$/.test(phrase))
              diffs.push(`${id}: frase "${phrase}"`);
          }
          if (raw.timers?.length) s.timers++;
          // os comandos da L06 com os valores de HOJE: nada muda
          const same = [
            runCommand(
              doc,
              setAdvanceTarget,
              { slide: id, target: target.kind === 'actions' ? { ...target, actions: [...target.actions] } : target },
              ctx,
            ),
            runCommand(
              doc,
              setSlideConditions,
              { slides: [id], showWhen: raw.showWhen ?? null, advanceWhen: raw.advance.when ?? null },
              ctx,
            ),
            runCommand(
              doc,
              setSlideRules,
              { slide: id, watches: raw.watches ?? null, timers: raw.timers ?? null },
              ctx,
            ),
            runCommand(doc, setSlideModule, { slide: id, module: raw.module ?? null }, ctx),
          ];
          s.commands += same.length;
          for (const r of same) if (r.patches.length) diffs.push(`${id}: ${JSON.stringify(r.patches[0]?.path)}`);
          // selos
          const t0 = performance.now();
          if (slideLogicBadge(doc, id)) s.badges++;
          s.badgeMs += performance.now() - t0;
        }
        console.log(
          `[L06] ${game}: ${s.lists} listas de objeto (${s.simple} no modo simples — ${s.boxes} com caixa; ${s.moreList} em "Mais ações (lista)"); ` +
            `${s.allLists} listas em todos os lugares (${s.actions} ações); ` +
            `${s.ifs} Se/Senão em blocos (${s.elseIf} "Senão, se"; censo do formato: ${census}); ` +
            `${s.afterMs} slides com "Avançar após… Próximo slide" ` +
            `(${s.afterMs2s} de 2 s); ${s.timers} com temporizador; ${s.commands} comandos sem mudança; ` +
            `${s.badges} slides com selo da lógica (${s.badgeMs.toFixed(0)} ms para todos)`,
        );
        expect(diffs.slice(0, 10)).toEqual([]);
        // TODO `if` do projeto (o censo do formato) passou pelo leitor dos blocos
        expect(s.ifs).toBe(census);
        // prazo próprio: o SUB (2.473 slides × 4 comandos + todas as listas) leva ~40 s sozinho e passa dos 60 s com
        // o portão inteiro e os outros agentes na máquina (medido: 60 s estourado numa rodada de 19/10)
      }, 300_000);
    }
  },
);
