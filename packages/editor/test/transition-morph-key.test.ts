// @vitest-environment node
/**
 * E10 — decisão do `morphContentKey` × ORDEM dos filhos (pedido 6 do E07), MEDIDA nos 3 jogos (cópia,
 * `skipIf`). O conteúdo de um grupo para o Transformar (`core/morph.ts` do runtime) é a lista dos
 * conteúdos dos filhos NA ORDEM de desenho: só reordenar dentro de um grupo casado por conteúdo o faz
 * esmaecer. A alternativa é a chave com as partes ORDENADAS (a ordem de desenho não conta).
 *
 * Mede: em TODO caminho que entra num slide com Transformar (o anterior na ordem — e os ocultos antes
 * dele —, o seguinte com "anterior", e todo link/ação que leva a ele), nas duas hipóteses de
 * visibilidade (a de início e "tudo visível"), os pares do `planMorph` do runtime × os pares com a
 * chave ordenada (mesma regra, reimplementada aqui só trocando a chave; conferida igual ao runtime nos
 * mesmos casos). Resultado (15/10/2026): 0 pares mudam → a chave ordenada é segura (pedido ao dono do
 * runtime, CONTRACT do editor › E10 › Pedidos).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ObjectId, Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { morphContentKey, planMorph } from '@vnbobo/runtime/core';
import { afterAll, describe, expect, it } from 'vitest';
import { LOCAL_PROJECTS } from './support.ts';

/** A chave com as partes de um grupo ORDENADAS (a ordem de desenho dos filhos não conta). */
function sortedKey(o: SceneObject): string | null {
  if (o.kind !== 'group') return morphContentKey(o);
  if (o.raster && !o.raster.stale) return `raster:${o.raster.asset}`;
  const parts = o.children.map(sortedKey);
  return parts.some((p) => p !== null) ? `group:[${[...parts].sort().join('|')}]` : null;
}

/** As regras do `planMorph` (runtime, `core/morph.ts`) com a chave de conteúdo trocável. */
function pairs(
  from: Slide,
  to: Slide,
  visible: (id: ObjectId) => boolean,
  key: (o: SceneObject) => string | null,
): string {
  const memo = new Map<SceneObject, string | null>();
  const k = (o: SceneObject): string | null => {
    if (!memo.has(o)) memo.set(o, key(o));
    return memo.get(o) ?? null;
  };
  const same = (a: SceneObject, b: SceneObject): boolean => {
    const ka = k(a);
    return ka !== null && ka === k(b);
  };
  const rules: [string, (a: SceneObject, b: SceneObject) => boolean][] = [
    ['sameId', (a, b) => a.id === b.id],
    ['identity', (a, b) => a.identity !== undefined && a.identity === b.identity],
    ['forcedName', (a, b) => a.name.startsWith('!!') && a.name === b.name],
    ['nameAndContent', (a, b) => a.kind === b.kind && a.name === b.name && same(a, b)],
    ['content', (a, b) => a.kind === b.kind && same(a, b)],
  ];
  const olds = from.objects.filter((o) => visible(o.id));
  const news = to.objects.filter((o) => visible(o.id));
  const usedOld = new Set<SceneObject>();
  const usedNew = new Set<SceneObject>();
  const out: string[] = [];
  for (const [rule, match] of rules) {
    for (const n of news) {
      if (usedNew.has(n)) continue;
      const o = olds.find((c) => !usedOld.has(c) && match(c, n));
      if (!o) continue;
      usedOld.add(o);
      usedNew.add(n);
      out.push(`${o.id}>${n.id}:${rule}`);
    }
  }
  return out.sort().join('|');
}

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const HAS_GAMES = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));
let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

describe.skipIf(!HAS_GAMES)(
  'Transformar: a ordem dos filhos no conteúdo de um grupo (3 jogos, cópia)',
  { timeout: 300_000 },
  () => {
    it('a chave com as partes ordenadas não muda NENHUM par em todos os caminhos para slides com Transformar', () => {
      tmp = mkdtempSync(join(tmpdir(), 'vnbobo-e10-morph-'));
      let paths = 0;
      let checks = 0;
      let runtimeSame = 0;
      let groupPairs = 0;
      let morphSlides = 0;
      const changed: string[] = [];
      for (const game of GAMES) {
        const dir = join(tmp, game);
        cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
        cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
        const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
        const byId = new Map<string, Slide>();
        const order: string[][] = [];
        for (const c of project.chapters) {
          const list: string[] = [];
          for (const s of c.sections)
            for (const sl of (JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile).slides) {
              byId.set(sl.id, sl);
              list.push(sl.id);
            }
          order.push(list);
        }
        const into = new Map<string, Set<string>>();
        const add = (to: string, from: string): void => {
          const set = into.get(to) ?? new Set<string>();
          set.add(from);
          into.set(to, set);
        };
        const isMorph = (id: string | undefined): boolean => !!id && byId.get(id)?.transition?.type === 'morph';
        for (const list of order) {
          list.forEach((id, i) => {
            if (!isMorph(id)) return;
            morphSlides++;
            for (let j = i - 1; j >= 0; j--) {
              add(id, list[j] as string);
              if (!byId.get(list[j] as string)?.hidden) break;
            }
            if (i + 1 < list.length) add(id, list[i + 1] as string);
          });
        }
        // links e ações (ir para, chamar, sorteio…) para um slide com Transformar
        for (const s of byId.values()) {
          const text = JSON.stringify([s.objects, s.onEnter, s.onExit, s.advance, s.input, s.module, s.challenge]);
          for (const m of text.matchAll(/"slide":"([^"]+)"/g)) if (isMorph(m[1])) add(m[1] as string, s.id);
        }
        for (const [to, froms] of into) {
          for (const f of froms) {
            paths++;
            const A = byId.get(f) as Slide;
            const B = byId.get(to) as Slide;
            const hidden = new Set<string>();
            for (const s of [A, B]) for (const o of s.objects) if (o.hidden) hidden.add(o.id);
            for (const visible of [(id: string) => !hidden.has(id), () => true]) {
              checks++;
              const ordered = pairs(A, B, visible, morphContentKey);
              const runtime = planMorph(A, B, visible)
                .pairs.map((p) => `${p.from}>${p.to}:${p.rule}`)
                .sort()
                .join('|');
              if (ordered === runtime) runtimeSame++;
              for (const p of planMorph(A, B, visible).pairs) {
                const o = A.objects.find((x) => x.id === p.from);
                if (o?.kind === 'group' && (p.rule === 'content' || p.rule === 'nameAndContent')) groupPairs++;
              }
              if (pairs(A, B, visible, sortedKey) !== ordered) changed.push(`${f} → ${to}`);
            }
          }
        }
      }
      console.log(
        `[E10] Transformar: ${morphSlides} slides, ${paths} caminhos (de → para), ${checks} conferências; ` +
          `regra reimplementada = runtime em ${runtimeSame}; ${groupPairs} pares de GRUPO por conteúdo; ` +
          `pares que mudam com a chave ordenada: ${changed.length}`,
      );
      expect(morphSlides).toBe(251);
      expect(runtimeSame).toBe(checks);
      expect(changed).toEqual([]);
    });
  },
);
