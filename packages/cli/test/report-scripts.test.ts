// @vitest-environment node
/**
 * L04-A (F6) — `vnbobo report` conta a lógica da F6 e os scripts (`logicStats`, `logicStatsLine`, `logicHtml`): na
 * fixture `logic` do formato (sintética) cada contagem confere com o que está nos arquivos; a `minimal` não tem nada.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ImportReport } from '@vnbobo/format';
import { loadProjectDir } from '../src/config.ts';
import { hasLogic, logicHtml, logicStats, logicStatsLine, regenerateReport } from '../src/commands/report.ts';
import { NOW, capture, cleanupScriptWorlds, makeScriptWorld } from './script-world.ts';

function minimalReport(projectId: string): ImportReport {
  return {
    format: 'novelo-import-report/1',
    projectId,
    generatedAt: '2026-10-19T10:00:00.000Z',
    importerVersion: '0.0.0',
    profile: 'generic',
    durationMs: 1,
    sources: [],
    chapters: [],
    warnings: [],
    macros: [],
    unresolved: [],
    fonts: [],
    weight: { sourceBytes: 0, mediaBytes: 0, dedupedBytes: 0, byKind: {} },
  };
}

// apagar as raízes temporárias passa de 10 s com a máquina disputada (o `hookTimeout` padrão)
afterAll(() => cleanupScriptWorlds(), 120_000);

describe('contagens da F6 no relatório', () => {
  it('fixture `logic`: scripts, "Executar macro", regras, temporizadores, HUD, componentes, barras, imageExpr', () => {
    const w = makeScriptWorld({ fixture: 'logic' });
    const { project, sections } = loadProjectDir(w.dir);
    const s = logicStats(project, sections);
    expect(s).toEqual({
      scripts: 1,
      runScript: 1,
      slideRules: 2,
      chapterRules: 1,
      timers: 2,
      showWhen: 1,
      advanceWhen: 1,
      huds: 1,
      hudHidden: 2,
      hudShown: 1,
      meters: 2,
      imageExpr: 3,
      components: 1,
      byComponent: { counter: 1 },
    });
    expect(hasLogic(s)).toBe(true);
    const line = logicStatsLine(s);
    expect(line).toBe(
      'Lógica (F6): 1 script(s) (1 "Executar macro"), 3 regra(s) (1 do capítulo), 2 temporizador(es), HUD em 1 ' +
        'capítulo(s) (oculto em 2, à mostra em 1 slide(s)), 1 componente(s) (counter ×1), "mostrar só quando" 1, ' +
        '"só avançar quando" 1, barras 2, "trocar imagem conforme" 3',
    );
    const html = logicHtml(s);
    expect(html).toContain('<h2>Lógica e scripts (F6)</h2>');
    expect(html).toContain('counter ×1');
  });

  it('`vnbobo report` (regenerateReport): a contagem sai no resultado e no report.html', async () => {
    const w = makeScriptWorld({ fixture: 'logic' });
    mkdirSync(join(w.dir, 'import'), { recursive: true });
    writeFileSync(join(w.dir, 'import', 'report.json'), JSON.stringify(minimalReport('logica')));
    const io = capture();
    const r = await regenerateReport(w.id, io, { paths: w.paths, now: NOW });
    expect(r.logic?.scripts).toBe(1);
    expect(r.logic?.chapterRules).toBe(1);
    expect(r.html).toContain('<h2>Lógica e scripts (F6)</h2>');
    expect(readFileSync(join(w.dir, 'import', 'report.html'), 'utf8')).toContain('Lógica e scripts (F6)');
  }, 60_000);

  it('fixture `minimal`: nada da F6 (o módulo builtin não conta como script)', () => {
    const w = makeScriptWorld();
    const { project, sections } = loadProjectDir(w.dir);
    const s = logicStats(project, sections);
    expect(hasLogic(s)).toBe(false);
    expect(logicStatsLine(s)).toBe('Lógica (F6): nenhuma regra, temporizador, HUD, componente ou script');
    expect(logicHtml(s)).toContain('Nenhuma regra');
  });
});
