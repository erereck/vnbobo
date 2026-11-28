/**
 * PE24 — a PUBLICAÇÃO de um projeto GERADO pelo roteiro com patch próprio em `patches/` (ROTEIRO.md §11.3): quem
 * reaplica os patches é o `vnbobo roteiro`, em toda geração; a marca (`.vnbobo-roteiro.json`) registra a situação de
 * cada patch obrigatório (`situacaoPatches`) e a conferência de publicação (`checkPublishable`) usa ESSE registro — não
 * o `import/report.json` de um projeto importado.
 *
 * (a) patch que aplicou → verify sem `publish.blocked` e build ok; (b) patch editado depois da geração → bloqueia com
 * "gere de novo: vnbobo roteiro …" (não "reimporte"); (c) patch com alvo inexistente → a geração avisa e a publicação
 * bloqueia com o motivo; (e) projeto sem patches (ou só com `patches/editor.json`) → a marca sem o campo novo e os
 * mesmos bytes a cada geração. (d) — os importados — é dos testes existentes (`commands*.test.ts`, `dir-build`).
 * Roteiro SINTÉTICO (1 capítulo, 1 cena só de narração, sem imagens) numa pasta temporária fora do repositório.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { MARK_FILE } from '../src/screenplay/mark.ts';
import { capture, snapshot, tempRoot } from './roteiro-mundo.ts';

const root = tempRoot('pe24');
const folder = join(root, 'roteiro');
const cache = join(root, 'cache');

type Publish = { blocked: boolean; blockers: { kind: string; message: string; details: string[] }[] };

async function run(args: string[]): Promise<{ code: number; text: string }> {
  const io = capture();
  const code = await main(args, io);
  return { code, text: io.text() };
}
const roteiro = (dir: string): Promise<{ code: number; text: string }> =>
  run(['roteiro', folder, '--dir', dir, '--cache', cache]);

async function publishOf(dir: string): Promise<Publish | undefined> {
  const r = await run(['verify', '--dir', dir, '--json']);
  return (JSON.parse(r.text) as { publish?: Publish }).publish;
}

const patchFile = (dir: string, name: string, patches: unknown[]): void => {
  mkdirSync(join(dir, 'patches'), { recursive: true });
  writeFileSync(join(dir, 'patches', name), `${JSON.stringify({ format: 'novelo-patches/1', patches }, null, 2)}\n`);
};
const titlePatch = (value: string) => ({
  id: 'titulo',
  description: 'troca o título (sintético)',
  target: { kind: 'project' },
  ops: [{ op: 'set', path: '/title', value }],
});
const mark = (dir: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dir, MARK_FILE), 'utf8')) as Record<string, unknown>;

beforeAll(() => {
  mkdirSync(join(folder, 'cap1'), { recursive: true });
  writeFileSync(
    join(folder, 'roteiro.json'),
    JSON.stringify({
      _leia: 'Roteiro SINTÉTICO do teste do PE24 (inventado).',
      projeto: { id: 'teste-pe24', titulo: 'Teste PE24' },
      capitulos: [{ id: 'cap1', titulo: 'Um', cenas: ['cap1/a.vnr'] }],
    }),
  );
  writeFileSync(join(folder, 'elenco.json'), JSON.stringify({ personagens: {} }));
  writeFileSync(join(folder, 'catalogo.json'), JSON.stringify({ formato: 'catalogo/0', imagens: {} }));
  writeFileSync(join(folder, 'cap1', 'a.vnr'), '@cena a\nNARRADOR: Uma linha inventada.\n');
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('PE24 — publicação de projeto gerado com patches', { timeout: 240_000 }, () => {
  it('(e) sem patches (ou só patches/editor.json): marca sem situacaoPatches e os mesmos bytes a cada geração', async () => {
    const dir = join(root, 'sem');
    expect((await roteiro(dir)).code).toBe(0);
    const keys = Object.keys(mark(dir));
    expect(keys).toEqual(['formato', 'gerador', 'roteiro', 'arquivos', 'patches', 'vinculados', 'estrutura']);
    const before = snapshot(dir);
    expect((await roteiro(dir)).code).toBe(0);
    expect(snapshot(dir)).toEqual(before);
    expect((await publishOf(dir))?.blocked ?? false).toBe(false);
    // só o patch do próprio editor: não é obrigatório, não entra na marca e não bloqueia
    patchFile(dir, 'editor.json', [titlePatch('Título do editor')]);
    expect((await roteiro(dir)).code).toBe(0);
    expect(mark(dir)).not.toHaveProperty('situacaoPatches');
    expect((await publishOf(dir))?.blocked ?? false).toBe(false);
  });

  it('(a) o repro: patch próprio aplicado na geração → verify sem publish.blocked e build ok', async () => {
    const dir = join(root, 'p');
    expect((await roteiro(dir)).code).toBe(0);
    patchFile(dir, 'x.json', [titlePatch('Título Novo')]);
    // antes de gerar de novo, o patch ainda não está no projeto: bloqueia pedindo a geração (não a importação)
    const stale = await publishOf(dir);
    expect(stale?.blocked).toBe(true);
    expect(stale?.blockers[0]?.details.join('\n')).toMatch(/gere de novo: vnbobo roteiro/);
    expect(JSON.stringify(stale)).not.toMatch(/reimporte|import\/report\.json/);
    const g = await roteiro(dir);
    expect(g.code, g.text).toBe(0);
    expect(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')).title).toBe('Título Novo');
    const st = mark(dir)['situacaoPatches'] as { id: string; status: string; arquivo: string }[];
    expect(st.map((s) => [s.arquivo, s.id, s.status])).toEqual([['x.json', 'titulo', 'applied']]);
    expect((await publishOf(dir))?.blocked ?? false).toBe(false);
    const out = join(root, 'site-a');
    const b = await run(['build', '--dir', dir, '--out', out]);
    expect(b.code, b.text).toBe(0);
    expect(existsSync(join(out, 'index.html'))).toBe(true);
    cpSync(dir, join(root, 'p-b'), { recursive: true });
  });

  it('(b) patch editado DEPOIS da geração → bloqueia com "gere de novo"; gerar de novo libera', async () => {
    const dir = join(root, 'p-b');
    patchFile(dir, 'x.json', [titlePatch('Título Outro')]);
    const p = await publishOf(dir);
    expect(p?.blocked).toBe(true);
    expect(p?.blockers).toHaveLength(1);
    expect(p?.blockers[0]?.kind).toBe('patches');
    expect(p?.blockers[0]?.message).toMatch(/mudaram depois da última geração do roteiro/);
    expect(p?.blockers[0]?.details[0]).toMatch(/titulo \(patches\/x\.json\): alterado depois da última geração/);
    expect(p?.blockers[0]?.details.at(-1)).toMatch(/^gere de novo: vnbobo roteiro <pasta-do-roteiro> --dir /);
    const b = await run(['build', '--dir', dir, '--out', join(root, 'site-b')]);
    expect(b.code).not.toBe(0);
    expect(b.text).toMatch(/gere de novo: vnbobo roteiro/);
    expect(b.text).not.toMatch(/reimporte/);
    expect(existsSync(join(root, 'site-b', 'index.html'))).toBe(false);
    expect((await roteiro(dir)).code).toBe(0);
    expect((await publishOf(dir))?.blocked ?? false).toBe(false);
  });

  it('(c) patch com alvo inexistente → a geração avisa e a publicação bloqueia com o motivo', async () => {
    const dir = join(root, 'c');
    expect((await roteiro(dir)).code).toBe(0);
    patchFile(dir, 'x.json', [
      titlePatch('Título Novo'),
      {
        id: 'sumido',
        description: 'alvo que não existe (sintético)',
        target: { kind: 'slide', id: `cap1.s${'0'.repeat(26)}` },
        ops: [{ op: 'set', path: '/name', value: 'x' }],
      },
    ]);
    const g = await roteiro(dir);
    expect(g.code, g.text).toBe(0);
    expect(g.text).toMatch(/1 patch\(es\) de patches\/ NÃO aplicado\(s\)/);
    expect(g.text).toMatch(/sumido: PERDIDO — alvo inexistente/);
    const st = mark(dir)['situacaoPatches'] as { id: string; status: string }[];
    expect(st.map((s) => [s.id, s.status])).toEqual([
      ['titulo', 'applied'],
      ['sumido', 'lost'],
    ]);
    const p = await publishOf(dir);
    expect(p?.blocked).toBe(true);
    expect(p?.blockers).toHaveLength(1);
    expect(p?.blockers[0]?.message).toMatch(/^1 de 2 patch\(es\) obrigatório\(s\) NÃO aplicado\(s\) na última geração/);
    expect(p?.blockers[0]?.details[0]).toBe('sumido (patches/x.json): PERDIDO — alvo inexistente');
    expect(p?.blockers[0]?.details.at(-1)).toMatch(/gere de novo: vnbobo roteiro/);
  });

  it('marca anterior ao PE24 (sem situacaoPatches) ou ilegível → bloqueia pedindo a geração', async () => {
    const dir = join(root, 'p');
    const m = mark(dir);
    delete m['situacaoPatches'];
    writeFileSync(join(dir, MARK_FILE), `${JSON.stringify(m, null, 2)}\n`);
    const p = await publishOf(dir);
    expect(p?.blockers[0]?.details[0]).toMatch(/sem registro na marca/);
    writeFileSync(join(dir, MARK_FILE), '{');
    const q = await publishOf(dir);
    expect(q?.blockers[0]?.message).toMatch(/ilegível/);
    expect(q?.blockers[0]?.details).toEqual([expect.stringMatching(/^gere de novo: vnbobo roteiro/)]);
  });
});
