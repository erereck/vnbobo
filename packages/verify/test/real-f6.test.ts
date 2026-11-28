/**
 * F6 (L03) com os 3 jogos IMPORTADOS (só na máquina do Erick: `local/` é privado; pulado sem os projetos).
 * Nada daqui vai para o repositório — o teste só confere invariantes e imprime números:
 * - critério (a): nenhuma regra `logic.*` de AVISO/ERRO; `logic.varNever*` não acusa variável que só módulos
 *   da engine leem/escrevem (no SUB: `Vida`, `maze_*`); `flow.tapAnywhereMenu` só em slide sem `flow.inertNav`
 *   (os botões sem "Recebe Toque" de uma fala não fazem dela um menu);
 * - critério (e): `buildMapGraph` com cada slide em 1 bloco, determinístico; SUB ≤ 320 blocos e ≤ 900 arestas;
 *   tempo (Node, mediana de 5) ≤ 300 ms no SUB e ≤ 100 ms no Salve/JANTAR com `F6_PERF=1`; no portão, o limite
 *   é LARGO — 4× — e sobre a CPU da thread do teste (`process.threadCpuUsage`), não o relógio: com a máquina
 *   carregada o relógio passou de 1.200 ms com 141 ms de CPU (medida de máquina, não de código).
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  assertValidProject,
  assertValidSectionFile,
  ENGINE_ACCEPT,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { verifyProject } from '../src/index.ts';
import { buildMapGraph } from '../src/map.ts';

const projects = fileURLToPath(new URL('../../../local/projects/', import.meta.url));
const STRICT = process.env['F6_PERF'] === '1';
const ROUNDS = 5;
const median = (xs: readonly number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;

function load(id: string): { project: Project; sections: SectionFile[] } {
  const dir = `${projects}${id}/`;
  const project = assertValidProject(JSON.parse(readFileSync(`${dir}project.json`, 'utf8')), ENGINE_ACCEPT);
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => assertValidSectionFile(JSON.parse(readFileSync(`${dir}${s.file}`, 'utf8')), ENGINE_ACCEPT)),
  );
  return { project, sections };
}

const MODULE_VARS: Record<string, string[]> = {
  subteste: ['Vida', 'maze_keys', 'maze_used', 'maze_spawn', 'maze_return', 'cards', 'Dinheiro'],
};

for (const id of ['subteste', 'salve', 'jantar']) {
  const present = existsSync(`${projects}${id}/project.json`);
  describe.skipIf(!present)(`F6 (L03) no projeto importado: ${id}`, () => {
    it(
      'nenhuma regra logic.* de aviso/erro; varNever* nunca nas variáveis dos módulos; menu ≠ fala com botão inerte',
      { timeout: 120_000 },
      () => {
        const p = load(id);
        const r = verifyProject(p.project, p.sections);
        const logic = r.issues.filter((i) => i.code.startsWith('logic.'));
        expect(logic.filter((i) => i.severity !== 'info')).toEqual([]);
        for (const v of MODULE_VARS[id] ?? [])
          expect(
            logic.filter((i) => i.code.startsWith('logic.varNever') && i.message.includes(`"${v}"`)),
            v,
          ).toEqual([]);
        const inert = new Set(r.issues.filter((i) => i.code === 'flow.inertNav').map((i) => i.slideId));
        const menus = r.issues.filter((i) => i.code === 'flow.tapAnywhereMenu');
        expect(menus.filter((i) => inert.has(i.slideId))).toEqual([]);
        const news = Object.fromEntries(
          Object.entries(r.counts ?? {}).filter(
            ([c]) =>
              c.startsWith('logic.') ||
              c.startsWith('script.') ||
              ['flow.tapAnywhereMenu', 'anim.clickGroupInDialogue', 'text.smallOnPhone'].includes(c),
          ),
        );
        console.info(
          `[verify ${id} L03] novos: ${JSON.stringify(news)}; menus: ${menus.map((i) => i.slideId).join(', ')}`,
        );
      },
    );

    it('mapa: cada slide em 1 bloco, determinístico, dentro dos limites', { timeout: 120_000 }, () => {
      const p = load(id);
      const slides = p.sections.reduce((n, s) => n + s.slides.length, 0);
      const wall: number[] = [];
      const cpu: number[] = [];
      let m = buildMapGraph(p.project, p.sections);
      for (let i = 0; i < ROUNDS; i++) {
        const c0 = process.threadCpuUsage();
        const t0 = performance.now();
        m = buildMapGraph(p.project, p.sections);
        wall.push(performance.now() - t0);
        const c = process.threadCpuUsage(c0);
        cpu.push((c.user + c.system) / 1000);
      }
      expect(JSON.stringify(buildMapGraph(p.project, p.sections))).toBe(JSON.stringify(m));
      const all = m.nodes.flatMap((n) => n.slides);
      expect(all.length).toBe(slides);
      expect(new Set(all).size).toBe(slides);
      if (id === 'subteste') {
        expect(m.nodes.length).toBeLessThanOrEqual(320);
        expect(m.edges.length).toBeLessThanOrEqual(900);
      }
      const limit = id === 'subteste' ? 300 : 100;
      const ms = median(wall);
      const cpuMs = median(cpu);
      // critério (e) com F6_PERF=1: relógio no Node; no portão, CPU da thread do teste com folga 4× (a máquina
      // carregada estrangula o processo e o relógio passou de 1.200 ms com 141 ms de CPU — medida de máquina)
      if (STRICT) expect(ms).toBeLessThan(limit);
      else expect(cpuMs).toBeLessThan(4 * limit);
      console.info(
        `[map ${id}] ${m.nodes.length} blocos, ${m.edges.length} arestas (+${m.sideEdges.length} laterais), mediana de ${ROUNDS}: ${Math.round(ms)} ms de relógio, ${Math.round(cpuMs)} ms de CPU`,
      );
    });
  });
}
