/**
 * W15 (AC1, achado de privacidade): o item 9 do checklist (distribuídos) não reaproveita um relatório mais VELHO que
 * algum alvo do disco, e diz o sha256 e a data de cada um. Raiz SINTÉTICA numa pasta temporária.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { distributedStamps, stampLabel, staleStamps } from '../src/distributed.ts';

const root = mkdtempSync(join(tmpdir(), 'vnbobo-dist-w15-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const put = (rel: string, text: string, when: Date): void => {
  const p = join(root, ...rel.split('/'));
  mkdirSync(join(p, '..'), { recursive: true });
  writeFileSync(p, text);
  utimesSync(p, when, when);
};

describe('carimbos dos distribuídos (W15)', () => {
  it('data e sha256 de cada alvo; o relatório mais velho que um alvo é recusado', () => {
    const t1 = new Date('2026-10-22T04:34:00Z');
    const t2 = new Date('2026-10-22T05:15:00Z');
    put('packages/editor/dist/index.html', '<html>editor</html>', t1);
    put('packages/editor/dist/assets/a.js', 'x', t1);
    put('packages/editor/dist/assets/a.js.map', 'mapa', t2); // o .map não conta
    put('local/dist/vnbobo-editor/VNbobo-portatil.zip', 'zip', t2);
    const stamps = distributedStamps(root);
    expect(stamps.map((s) => s.path)).toEqual(['packages/editor/dist', 'local/dist/vnbobo-editor/VNbobo-portatil.zip']);
    expect(stamps[0]?.mtimeMs).toBe(t1.getTime());
    expect(stamps[1]?.sha256).toBe(createHash('sha256').update('zip').digest('hex'));
    // relatório entre os dois: o zip é mais novo → velho
    expect(staleStamps(stamps, new Date('2026-10-22T04:50:00Z').getTime()).map((s) => s.path)).toEqual([
      'local/dist/vnbobo-editor/VNbobo-portatil.zip',
    ]);
    expect(staleStamps(stamps, new Date('2026-10-22T06:00:00Z').getTime())).toEqual([]);
    expect(stampLabel(stamps[1]!)).toMatch(
      /^local\/dist\/vnbobo-editor\/VNbobo-portatil\.zip \(sha256 [0-9a-f]{12}…, 2026-10-22 \d\d:\d\d\)$/,
    );
    // o conteúdo muda o sha256 da pasta (sem depender do .map)
    const before = stamps[0]?.sha256;
    put('packages/editor/dist/assets/a.js', 'y', t1);
    expect(distributedStamps(root)[0]?.sha256).not.toBe(before);
  });
});
