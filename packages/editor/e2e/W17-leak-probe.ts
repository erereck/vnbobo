/**
 * W17 (ROB-05) — sonda do vazamento abrir/fechar no Edge (build de produção, fixture SINTÉTICA `vn`): conta os nós do
 * DOM com o projeto fechado a cada ciclo e, no fim, as classes dos nós DESTACADOS do heap (quem ficou preso).
 * `--clear` tira o `src` de todas as <img> antes de cada Fechar (a contraprova do achado). Diagnóstico — não é portão.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchEdge, outDirFor, REPO_ROOT, startEditor, waitOpened } from './support.ts';

const CLEAR = process.argv.includes('--clear');
const N = 5;
const root = mkdtempSync(join(tmpdir(), 'vnbobo-w17-leak-'));
mkdirSync(join(root, 'local'));
mkdirSync(join(root, 'fixture'));
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn'), join(root, 'local', 'vn'), { recursive: true });
const server = await startEditor({
  build: true,
  server: { roots: { local: join(root, 'local'), fixture: join(root, 'fixture') } },
});
const browser = await launchEdge();
const out: Record<string, unknown> = { clear: CLEAR };
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const nodes = async (): Promise<number> => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const m = (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
    return m.metrics.find((x) => x.name === 'Nodes')?.value ?? -1;
  };
  await page.goto(server.base);
  await page.getByTestId('backstage-open').waitFor();
  const series: number[] = [];
  for (let i = 0; i < N; i++) {
    await page.getByTestId('backstage-open').click();
    await page.evaluate(
      () => ((window as unknown as { __vnboboEditor: { opened: unknown } }).__vnboboEditor.opened = null),
    );
    await page.getByTestId('project-local-vn').getByRole('button', { name: 'Abrir' }).first().click();
    await waitOpened(page);
    await page.waitForTimeout(800);
    for (let k = 0; k < 3; k++) await page.keyboard.press('PageDown');
    await page.waitForTimeout(500);
    if (CLEAR) await page.evaluate(() => document.querySelectorAll('img').forEach((im) => im.removeAttribute('src')));
    await page.getByTestId('file-tab').click();
    await page.getByTestId('backstage-close').click();
    await page.waitForTimeout(800);
    series.push(await nodes());
  }
  out['series'] = series;
  // nós destacados por classe/tag (o snapshot do heap)
  const chunks: string[] = [];
  cdp.on('HeapProfiler.addHeapSnapshotChunk', (e: { chunk: string }) => chunks.push(e.chunk));
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  const snap = JSON.parse(chunks.join('')) as {
    snapshot: { meta: { node_fields: string[] } };
    nodes: number[];
    strings: string[];
  };
  const f = snap.snapshot.meta.node_fields;
  const F = f.length;
  const nameAt = f.indexOf('name');
  const detAt = f.indexOf('detachedness');
  const count: Record<string, number> = {};
  for (let i = 0; i < snap.nodes.length; i += F) {
    if (snap.nodes[i + detAt] !== 2) continue;
    const name = snap.strings[snap.nodes[i + nameAt] as number] ?? '?';
    count[name] = (count[name] ?? 0) + 1;
  }
  out['detached'] = Object.entries(count)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15);
} finally {
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
writeFileSync(join(outDirFor('W17'), `leak-probe${CLEAR ? '-clear' : ''}.json`), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out));
