/**
 * I01 (F5) — papéis de fala nos 3 jogos, sobre os projetos GRAVADOS em `local/projects/<id>/` (privados;
 * pulado sem eles). Só LÊ o disco: a marcação roda numa cópia em memória. Confere que (1) o gravado é o
 * que as regras atuais dão (a reimportação foi feita com elas — uma regra mudada sem reimportar falha
 * aqui), (2) a cobertura contra os números da análise (`local/analise/relatorios`: SUB ep1 §1, ep2/ep3
 * §3.2, Salve §5 — as 714 máquinas de escrever —, JANTAR §4 — as 801 caixas), (3) 0 ambíguo e 0 problema
 * de perfil e (4) nada marcado fora de slide de fala (minigame, sistema, cena) nem nome que não pareça
 * nome. Nenhum texto dos jogos entra no relatório do teste (só IDs e contagens).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { ImportWarning, Project, SectionFile } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { ImportContext } from '../src/context.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import { boxGap, markTextRoles, slideCandidates, type RoleCandidate, type TextRoleStats } from '../src/roles/roles.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const PROJECTS = join(ROOT, 'local/projects');
// os perfis do SUB e do Salve vêm de local/profiles (PLANO_F7 L1); o do JANTAR é o generic embutido
const GAMES: Record<string, string> = { subteste: 'subteste', salve: 'salve', jantar: 'generic' };
const has = (id: string): boolean => existsSync(join(PROJECTS, id, 'project.json'));

interface Loaded {
  disk: Map<string, string>;
  stats: TextRoleStats;
  warnings: ImportWarning[];
  marked: RoleCandidate[];
  all: RoleCandidate[];
  sections: SectionFile[];
}

const cache = new Map<string, Loaded>();
/** Lê o projeto gravado, guarda os papéis do DISCO, tira `dialogue`/`speaker` e marca de novo em memória. */
function load(id: string): Loaded {
  const hit = cache.get(id);
  if (hit) return hit;
  const dir = join(PROJECTS, id);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const disk = new Map<string, string>();
  for (const f of sections)
    for (const s of f.slides)
      for (const k of slideCandidates(f.chapter, s)) {
        const r = k.object.text?.role;
        if (r === 'dialogue' || r === 'speaker') {
          disk.set(k.object.id, r);
          delete k.object.text!.role;
        }
      }
  const warnings: ImportWarning[] = [];
  const ctx = {
    // `projectId`: as regras do JANTAR no perfil genérico valem só no projeto dele (`projects`)
    options: {
      projectId: id,
      profile: loadProfile(GAMES[id] as string),
    } as unknown as ImportContext['options'],
    warnings: {
      add: (code: ImportWarning['code'], message: string) => warnings.push({ code, severity: 'warn', message }),
      list: warnings,
    },
  };
  const stats = markTextRoles({ project, sections }, ctx);
  const all = sections.flatMap((f) => f.slides.flatMap((s) => slideCandidates(f.chapter, s)));
  const marked = all.filter((k) => k.object.text?.role === 'dialogue' || k.object.text?.role === 'speaker');
  const out = { disk, stats, warnings, marked, all, sections };
  cache.set(id, out);
  return out;
}

const slidesWith = (l: Loaded, chapter: string, role: 'dialogue' | 'speaker'): number =>
  new Set(l.marked.filter((k) => k.chapter === chapter && k.object.text?.role === role).map((k) => k.slide.id)).size;

describe.each(Object.keys(GAMES))(
  '%s (projeto gravado)',
  (id) => {
    it.skipIf(!has(id))('o gravado = as regras atuais (reimportado com elas); 0 ambíguo, 0 problema de perfil', () => {
      const l = load(id);
      expect(l.stats.issues).toEqual([]);
      expect(l.warnings).toEqual([]);
      expect(l.stats.ambiguous).toBe(0);
      const now = new Map(l.marked.map((k) => [k.object.id, k.object.text!.role as string]));
      expect(now.size).toBe(l.disk.size);
      expect([...now].filter(([o, r]) => l.disk.get(o) !== r)).toEqual([]);
    });

    it.skipIf(!has(id))(
      'nada marcado fora de slide de fala; todo nome é curto, com letra, número ou "?" (há personagem chamado por número) e perto de uma caixa',
      () => {
        const l = load(id);
        const kinds = new Set(l.marked.map((k) => k.slide.kind ?? '-'));
        expect([...kinds].sort()).toEqual(['-', 'dialogue']);
        const bad: string[] = [];
        for (const k of l.marked) {
          if (k.object.text?.role !== 'speaker') continue;
          const t = k.text.trim();
          if (!t || [...t].length > 40 || !/[\p{L}\p{N}?]/u.test(t)) bad.push(`${k.object.id}: texto`);
        }
        expect(bad).toEqual([]);
        // no SUB e no JANTAR TODO nome está a ≤ 96 pt de uma caixa de fala do mesmo slide; no Salve, os do
        // slide de entrada (o retrato e o nome entram antes da fala) não têm caixa — no máximo 30
        const alone = l.marked.filter(
          (k) =>
            k.object.text?.role === 'speaker' &&
            !l.marked.some((d) => d.slide === k.slide && d.object.text?.role === 'dialogue' && boxGap(d, k) <= 96),
        );
        expect(alone.length).toBeLessThanOrEqual(id === 'salve' ? 30 : 0);
      },
    );
  },
  300_000,
);

describe('cobertura contra a análise (≥ 95 % das caixas de fala de cada jogo)', { timeout: 300_000 }, () => {
  it.skipIf(!has('subteste'))(
    'SUB: slides de fala por episódio (ep1 663 = A 476 + B 48 + C 73 + D 23 + E 32 + narração 11; ep2 643 + 148 do Salve embutido; ep3 154)',
    () => {
      const l = load('subteste');
      const census = { ep1: 663, ep2: 643 + 148, ep3: 154 };
      for (const [ch, n] of Object.entries(census))
        expect(slidesWith(l, ch, 'dialogue'), ch).toBeGreaterThanOrEqual(Math.ceil(0.95 * n));
      // os estilos do ep1, um a um (as regras do perfil); B tem 2 caixas por slide (texto com contorno DF + OF)
      const byRule = l.stats.byRule;
      expect(byRule['sub-a-fala']).toBe(476 + 642 + 154);
      expect(byRule['sub-c-balao']).toBe(73);
      expect(byRule['sub-d-inline']).toBe(23);
      expect(byRule['sub-e-rpg']).toBe(32);
      expect(byRule['sub-narracao']).toBe(11);
      expect(slidesWith(l, 'ep1', 'speaker')).toBe(476 + 43 + 32);
      expect(l.stats.byChapter['ep1']?.slides).toBe(663);
    },
  );

  it.skipIf(!has('salve'))(
    'Salve: as falas com máquina de escrever (714 na análise; ficam de fora só os 3 cartões de ato) e as 4 caixas',
    () => {
      const l = load('salve');
      const tw = l.all.filter((k) => k.typewriter && k.text.trim());
      const marked = tw.filter((k) => k.object.text?.role === 'dialogue');
      expect(tw.length).toBe(714);
      expect(marked.length).toBeGreaterThanOrEqual(Math.ceil(0.95 * 714));
      expect(tw.length - marked.length).toBe(3);
      for (const r of [
        'salve-caixa',
        'salve-julgamento',
        'salve-celular',
        'salve-narracao',
        'salve-caixa-nome',
        'salve-julgamento-nome',
      ])
        expect(l.stats.byRule[r], r).toBeGreaterThan(0);
      // narração que acumula: as frases que ficam vêm pelo semelhante/continuação
      expect(l.stats.similar.dialogue + l.stats.carried.dialogue).toBeGreaterThan(0);
    },
  );

  it.skipIf(!has('jantar'))('JANTAR: todas as pílulas de fala (801 na análise) e os nomes', () => {
    const l = load('jantar');
    const pills = l.all.filter((k) => k.geometry === 'p:roundRect' && Math.abs(k.w - 518.2) <= 1);
    expect(pills.length).toBeGreaterThanOrEqual(Math.ceil(0.95 * 801));
    expect(pills.every((k) => k.object.text?.role === 'dialogue')).toBe(true);
    expect(l.stats.dialogue).toBe(pills.length);
    expect(l.stats.speaker).toBeGreaterThan(600);
  });
});
