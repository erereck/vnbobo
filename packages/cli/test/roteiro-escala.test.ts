/**
 * `vnbobo roteiro` em escala (F8.03a, critério de tempo do comando): o roteiro SINTÉTICO grande do `@vnbobo/screenplay`
 * (`screenplay/test/gen.ts`: ~15 capítulos, 150 cenas, 10 mil falas, ~1.500 imagens) com as imagens GERADAS por código
 * (gradiente + ruído, retratos com margem transparente), catalogadas de verdade (`--catalogar`). O comando completo com
 * o cache quente (SHA-256 das origens e do projeto por tamanho + data) fica em ≤ 15 s; a validação + integridade e o
 * Verificar saem à parte na linha do tempo; regenerar sem mudança = mesmos bytes e nada regravado. As medidas oficiais
 * (mediana de 3, máquina e carga) vão para o `CONTRACT.md`. Nada de jogo.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { generateScreenplay } from '../../screenplay/test/gen.ts';
import { capture, hashes, makePng, snapshot, tempRoot } from './roteiro-mundo.ts';

async function roteiro(args: string[]): Promise<{ code: number; text: string; ms: number }> {
  const io = capture();
  const t0 = performance.now();
  const code = await main(['roteiro', ...args], io);
  return { code, text: io.text(), ms: performance.now() - t0 };
}

/** A linha do tempo do resumo (`ler 1 ms, compilar 2 ms, …`) → número por etapa. */
function timings(text: string): Record<string, number> {
  const m = /\(((?:[a-z]+ [\d.]+ ms(?:, )?)+)\)\.?\s*$/m.exec(
    text.split('\n').find((l) => l.startsWith('Gerado:')) ?? '',
  );
  const out: Record<string, number> = {};
  for (const part of m?.[1]?.split(', ') ?? []) {
    const [k, v] = part.split(' ');
    if (k && v) out[k] = Number(v.replace(/\./g, ''));
  }
  return out;
}

describe('vnbobo roteiro — escala (roteiro sintético de ~10 mil falas e ~1.500 imagens)', { timeout: 900_000 }, () => {
  let root: string;
  let folder: string;
  let project: string;
  let cache: string;
  const g = generateScreenplay();
  beforeAll(async () => {
    root = tempRoot('escala');
    folder = join(root, 'roteiro');
    project = join(root, 'projeto');
    cache = join(root, 'cache');
    for (const s of g.sources) {
      mkdirSync(dirname(join(folder, s.name)), { recursive: true });
      writeFileSync(join(folder, s.name), s.text);
    }
    writeFileSync(join(folder, 'roteiro.json'), JSON.stringify(g.config, null, 2));
    writeFileSync(join(folder, 'elenco.json'), JSON.stringify(g.cast, null, 2));
    // as imagens: 1/20 do tamanho do catálogo sintético, com a margem transparente onde ele diz a arte útil
    let seed = 1;
    for (const [alias, e] of Object.entries(g.catalog.imagens ?? {})) {
      const w = Math.max(8, Math.round((e.largura ?? 64) / 20));
      const h = Math.max(8, Math.round((e.altura ?? 64) / 20));
      const art = Array.isArray(e.arteUtil) ? e.arteUtil.map((v) => Math.round(v / 20)) : undefined;
      await makePng(join(folder, 'img', `${alias}.png`), w, h, seed++, art);
    }
  }, 600_000);
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('--catalogar (frio) + geração (fria) + 3 regenerações com o cache quente ≤ 15 s; mesmos bytes; nada regravado', async () => {
    const cat = await roteiro([folder, '--catalogar', join(folder, 'img'), '--cache', cache]);
    expect(cat.code, cat.text).toBe(0);
    expect(cat.text).toContain(`${g.images.toLocaleString('pt-BR')} novo(s)`);
    const cold = await roteiro([folder, '--dir', project, '--cache', cache]);
    expect(cold.code, cold.text).toBe(0);
    expect(cold.text).toContain('Verificar: 0 erro(s)');
    const h0 = hashes(snapshot(project));
    const warm: { ms: number; t: Record<string, number> }[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await roteiro([folder, '--dir', project, '--cache', cache]);
      expect(r.code, r.text).toBe(0);
      expect(r.text).toMatch(/; 0 arquivo\(s\) gravado\(s\)/);
      expect(r.text).toMatch(/0 copiada\(s\), 0 vinculada\(s\), [\d.]+ sem mudança/);
      warm.push({ ms: r.ms, t: timings(r.text) });
    }
    expect(hashes(snapshot(project))).toEqual(h0);
    for (const w of warm)
      for (const k of ['ler', 'compilar', 'validar', 'verificar', 'gravar', 'total'])
        expect(w.t[k], k).toBeGreaterThanOrEqual(0);
    const ms = warm.map((w) => w.ms).sort((a, b) => a - b);
    // o critério é a MEDIANA de 3 (correção final da F8.03a: antes, a melhor das 3). A etapa "gravar" de uma
    // regeneração sem mudança não relê nada (SHA-256 por tamanho + data, 1 stat por arquivo): ~0,4–2,8 s, era 4–13 s
    expect(ms[1]).toBeLessThanOrEqual(15_000);
    const gravar = warm.map((w) => w.t['gravar'] as number).sort((a, b) => a - b);
    expect(gravar[1], 'gravar (mediana)').toBeLessThanOrEqual(6_000);
    console.log(
      `[roteiro-escala] ${g.boxes} caixas, ${g.images} imagens, ${Object.keys(h0).length} arquivos: catalogar ${cat.ms.toFixed(0)} ms; ` +
        `1ª geração ${cold.ms.toFixed(0)} ms; quente ${warm.map((w) => w.ms.toFixed(0)).join('/')} ms; etapas ${JSON.stringify(warm.map((w) => w.t))}`,
    );
  });
});
