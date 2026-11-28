// @vitest-environment node
/**
 * Gravação ATÔMICA em duas fases (docs/EDITOR.md §8.3): com uma falha injetada em CADA operação
 * k = 0..n (`faultyFs`), recuperar pelo disco (`recoverPendingSave`) deixa a pasta com o conjunto
 * ANTIGO inteiro ou o NOVO inteiro — nunca a mistura —, inclusive o arquivo apagado.
 */
import { describe, expect, it } from 'vitest';
import { commitFiles, recoverPendingSave, SAVE_MANIFEST } from '../src/io/commit.ts';
import { bytesText, createMemoryFs, faultyFs, InjectedFault, textBytes } from '../src/io/fs.ts';
import { sha256Hex } from '../src/io/hash.ts';

const OLD = { 'project.json': 'P1', 'chapters/a/x.json': 'X1', 'chapters/a/y.json': 'Y1', 'chapters/a/z.json': 'Z1' };
const NEW = {
  'project.json': 'P2',
  'chapters/a/x.json': 'X2',
  'chapters/a/y.json': 'Y1',
  'chapters/a/w.json': 'W2',
  'assets/0000000000000001.png': 'IMG',
};
const WRITES = [
  { path: 'assets/0000000000000001.png', data: textBytes('IMG') },
  { path: 'chapters/a/x.json', data: textBytes('X2') },
  { path: 'chapters/a/w.json', data: textBytes('W2') },
  { path: 'project.json', data: textBytes('P2') },
];
const REMOVE = ['chapters/a/z.json'];

function snapshot(fs: ReturnType<typeof createMemoryFs>): Record<string, string> {
  return Object.fromEntries([...fs.files].map(([k, v]) => [k, bytesText(v)]).sort(([a], [b]) => (a! < b! ? -1 : 1)));
}

const sorted = (o: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

describe('commit em duas fases', () => {
  it('sem falha: grava, troca, apaga e não deixa .tmp nem manifesto', async () => {
    const fs = createMemoryFs(OLD);
    const r = await commitFiles(fs, WRITES, REMOVE);
    expect(snapshot(fs)).toEqual(sorted(NEW));
    expect(r.hashes.get('project.json')).toBe(await sha256Hex('P2'));
    // manifesto(writing) + 4 .tmp + manifesto(committed) + 4 trocas + 1 remoção + apagar manifesto
    expect(r.operations).toBe(1 + 4 + 1 + 4 + 1 + 1);
    expect(await recoverPendingSave(fs)).toEqual({ status: 'none', files: [], problems: [] });
  });

  it('falha em CADA operação k: recuperar dá o antigo inteiro ou o novo inteiro', async () => {
    const total = 12;
    const outcomes: string[] = [];
    for (let k = 0; k < total; k++) {
      const disk = createMemoryFs(OLD);
      const faulty = faultyFs(disk, k);
      await expect(commitFiles(faulty, WRITES, REMOVE)).rejects.toBeInstanceOf(InjectedFault);
      expect(faulty.count()).toBe(k);
      // "reabrir": a recuperação roda no disco de verdade (sem falha)
      const rec = await recoverPendingSave(disk);
      const now = snapshot(disk);
      const isOld = JSON.stringify(now) === JSON.stringify(sorted(OLD));
      const isNew = JSON.stringify(now) === JSON.stringify(sorted(NEW));
      expect(isOld || isNew, `k=${k}: ${JSON.stringify(now)}`).toBe(true);
      expect(rec.problems).toEqual([]);
      expect([...disk.files.keys()].some((p) => p.endsWith('.tmp') || p === SAVE_MANIFEST)).toBe(false);
      // até o ponto de commit (manifesto "committed" = operação 5) a gravação não vale
      expect(isOld).toBe(k <= 5);
      outcomes.push(isOld ? 'antigo' : 'novo');
    }
    expect(outcomes.filter((o) => o === 'antigo')).toHaveLength(6);
    expect(outcomes.filter((o) => o === 'novo')).toHaveLength(6);
  });

  it('falha DURANTE a recuperação também é recuperável (idempotente)', async () => {
    for (let k = 0; k < 12; k++) {
      const disk = createMemoryFs(OLD);
      await expect(commitFiles(faultyFs(disk, 8), WRITES, REMOVE)).rejects.toBeInstanceOf(InjectedFault);
      // a 1ª recuperação também cai no meio
      await recoverPendingSave(faultyFs(disk, k)).catch((e: unknown) => expect(e).toBeInstanceOf(InjectedFault));
      await recoverPendingSave(disk);
      expect(snapshot(disk)).toEqual(sorted(NEW));
    }
  });

  it('.tmp adulterado depois do commit não é usado (e avisa)', async () => {
    const disk = createMemoryFs(OLD);
    await expect(commitFiles(faultyFs(disk, 6), WRITES, REMOVE)).rejects.toBeInstanceOf(InjectedFault);
    await disk.write('chapters/a/x.json.tmp', textBytes('LIXO'));
    const rec = await recoverPendingSave(disk);
    expect(rec.status).toBe('completed');
    expect(rec.problems.join(' ')).toMatch(/chapters\/a\/x\.json/);
    expect(bytesText(disk.files.get('chapters/a/x.json')!)).toBe('X1');
  });

  it('manifesto ilegível = gravação descartada', async () => {
    const disk = createMemoryFs({ ...OLD, [SAVE_MANIFEST]: '{ quebrado' });
    const rec = await recoverPendingSave(disk);
    expect(rec.status).toBe('rolledBack');
    expect(disk.files.has(SAVE_MANIFEST)).toBe(false);
    expect(snapshot(disk)).toEqual(sorted(OLD));
  });
});
