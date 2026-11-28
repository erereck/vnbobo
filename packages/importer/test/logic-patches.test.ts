/**
 * IMPORTER-LOGIC (T05): patches (FORMATO §11.2) e relatório de importação.
 */
import {
  emptyProject,
  fnv1a64,
  stableHash,
  validateImportReport,
  validatePatchFile,
  type MacroRuleProfile,
  type PatchFile,
  type PatchTarget,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyPatches,
  buildReport,
  macroSummary,
  renderReportHtml,
  runLogicProjectPasses,
  type ProjectDraft,
} from '../src/index.ts';
import { fakeImportContext } from './support/context.ts';

function base(): ProjectDraft {
  const s: Slide = {
    id: 'ep1.s300',
    hidden: false,
    background: { type: 'none' },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'goto', slide: 'ep1.s302' }] },
    objects: [
      {
        id: 'ep1.s300/5',
        name: 'Grupo',
        kind: 'group',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        children: [
          {
            id: 'ep1.s300/6',
            name: 'Seta',
            kind: 'shape',
            x: 0,
            y: 0,
            w: 5,
            h: 5,
            geometry: { preset: 'rect' },
            fill: { type: 'none' },
            on: { click: [{ do: 'goto', slide: 'ep1.s302' }] },
          },
        ],
      },
      { id: 'ep1.s300/7', name: 'Botao', kind: 'hotspot', x: 0, y: 0, w: 5, h: 5 },
    ],
  };
  const other = (n: number): Slide => ({
    id: `ep1.s${n}`,
    hidden: false,
    background: { type: 'none' },
    advance: { onClick: false },
    objects: [{ id: `ep1.s${n}/2`, name: 'Outro', kind: 'hotspot', x: 0, y: 0, w: 5, h: 5 }],
  });
  const project = emptyProject('t', 'T', 'ep1', 'ep1.s300');
  return {
    project,
    sections: [{ format: 'novelo/1', chapter: 'ep1', section: 'main', slides: [s, other(301), other(302)] }],
  };
}

const HASHES: Record<string, string> = {
  'slide:ep1.s300': '0123456789abcdef',
  'object:ep1.s300/6': 'fedcba9876543210',
};
const hashOf = (t: PatchTarget): string | undefined => HASHES[t.kind === 'project' ? 'project' : `${t.kind}:${t.id}`];

describe('applyPatches', () => {
  it('alvo por ID estável (slide e objeto aninhado), test antes de índice, set cria objeto intermediário', () => {
    const d = base();
    const ctx = fakeImportContext();
    const file: PatchFile = {
      format: 'novelo-patches/1',
      patches: [
        {
          id: 'pula-301',
          description: 'link 302→301',
          target: { kind: 'slide', id: 'ep1.s300' },
          sourceHash: '0123456789abcdef',
          ops: [
            { op: 'test', path: '/advance/tapActions/0/do', value: 'goto' },
            { op: 'set', path: '/advance/tapActions/0/slide', value: 'ep1.s301' },
          ],
        },
        {
          id: 'seta',
          description: 'objeto dentro de grupo',
          target: { kind: 'object', id: 'ep1.s300/6' },
          sourceHash: 'fedcba9876543210',
          ops: [
            { op: 'test', path: '/on/click/0/slide', value: 'ep1.s302' },
            { op: 'set', path: '/on/click/0/slide', value: 'ep1.s301' },
            { op: 'insert', path: '/on/click/0', value: { do: 'save' } },
          ],
        },
        {
          id: 'botao',
          description: 'acrescenta ação a quem não tinha',
          target: { kind: 'object', id: 'ep1.s300/7' },
          ops: [{ op: 'set', path: '/on/click', value: [{ do: 'load', slot: 'latest' }] }],
        },
      ],
    };
    expect(validatePatchFile(file).ok).toBe(true);
    const r = applyPatches(d, [file], hashOf, ctx);
    expect(r.map((x) => [x.id, x.status])).toEqual([
      ['pula-301', 'applied'],
      ['seta', 'applied'],
      ['botao', 'applied'],
    ]);
    const s = d.sections[0]?.slides[0] as Slide;
    expect(s.advance.tapActions).toEqual([{ do: 'goto', slide: 'ep1.s301' }]);
    const g = s.objects[0] as Extract<Slide['objects'][number], { kind: 'group' }>;
    expect(g.children[0]?.on?.click).toEqual([{ do: 'save' }, { do: 'goto', slide: 'ep1.s301' }]);
    expect(s.objects[1]?.on?.click).toEqual([{ do: 'load', slot: 'latest' }]);
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['patch.applied', 'patch.applied', 'patch.applied']);
  });

  it('sourceHash diferente → targetLost (não aplica); alvo inexistente → lost; hash só avisa', () => {
    const d = base();
    const ctx = fakeImportContext();
    const before = structuredClone(d);
    const r = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'a',
              description: '',
              target: { kind: 'slide', id: 'ep1.s300' },
              sourceHash: '1111111111111111',
              ops: [{ op: 'set', path: '/kind', value: 'system' }],
            },
            {
              id: 'b',
              description: '',
              target: { kind: 'object', id: 'ep1.s300/99' },
              ops: [{ op: 'set', path: '/hidden', value: true }],
            },
            {
              id: 'c',
              description: '',
              target: { kind: 'object', id: 'ep1.s300/7' },
              hash: '0000000000000000',
              ops: [{ op: 'set', path: '/hidden', value: true }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(r.map((x) => x.status)).toEqual(['lost', 'lost', 'applied']);
    expect(ctx.warnings.list.map((w) => w.code)).toEqual([
      'patch.targetLost',
      'patch.targetLost',
      'patch.convertedChanged',
      'patch.applied',
    ]);
    expect(d.sections[0]?.slides[0]?.kind).toBe(before.sections[0]?.slides[0]?.kind);
  });

  it('test falho → testFailed e NENHUMA operação do patch é aplicada; resultado inválido também não', () => {
    const d = base();
    const ctx = fakeImportContext();
    const r = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'x',
              description: '',
              target: { kind: 'slide', id: 'ep1.s300' },
              ops: [
                { op: 'set', path: '/kind', value: 'system' },
                { op: 'test', path: '/advance/tapActions/0/do', value: 'next' },
              ],
            },
            {
              id: 'y',
              description: '',
              target: { kind: 'slide', id: 'ep1.s300' },
              ops: [{ op: 'set', path: '/kind', value: 'invalido' }],
            },
            {
              id: 'z',
              description: '',
              target: { kind: 'slide', id: 'ep1.s300' },
              ops: [{ op: 'remove', path: '/naoexiste' }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(r.map((x) => x.status)).toEqual(['skipped', 'skipped', 'skipped']);
    expect(d.sections[0]?.slides[0]?.kind).toBeUndefined();
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['patch.testFailed', 'patch.testFailed', 'patch.testFailed']);
  });

  it('projeto e tabela (conteúdo em extra.tables) como alvos', () => {
    const d = base();
    const ctx = fakeImportContext();
    const tables = { cartas: { Rei: { Poder: 1 } } };
    const r = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'p',
              description: '',
              target: { kind: 'project' },
              ops: [{ op: 'set', path: '/version', value: '1.0.1' }],
            },
            {
              id: 't',
              description: '',
              target: { kind: 'table', id: 'cartas' },
              ops: [{ op: 'set', path: '/Rei/Poder', value: 9 }],
            },
            {
              id: 'u',
              description: '',
              target: { kind: 'table', id: 'naoexiste' },
              ops: [{ op: 'remove', path: '/x' }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
      { tables },
    );
    expect(r.map((x) => x.status)).toEqual(['applied', 'applied', 'lost']);
    expect(d.project.version).toBe('1.0.1');
    expect(tables.cartas.Rei.Poder).toBe(9);
  });

  it('tabela sem extra.tables: usa o conteúdo que runLogicProjectPasses gerou para o MESMO rascunho', () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [],
      shapes: [],
      params: { data: { tables: [{ file: 'Itens.lab', id: 'itens' }], variables: [], ignore: [] } },
    };
    const ctx = fakeImportContext({ profile });
    const d = base();
    const text = '{"Espada": {"Desc": "poder 2", "Poder": 3}}';
    const logic = runLogicProjectPasses(d, ctx, {
      files: [],
      data: { list: () => ['Itens.lab'], read: () => new TextEncoder().encode(text) },
    });
    const patch: PatchFile = {
      format: 'novelo-patches/1',
      patches: [
        {
          id: 'desc',
          description: 'descrição com o poder certo',
          target: { kind: 'table', id: 'itens' },
          sourceHash: fnv1a64(text),
          ops: [
            { op: 'test', path: '/Espada/Desc', value: 'poder 2' },
            { op: 'set', path: '/Espada/Desc', value: 'poder 3' },
          ],
        },
      ],
    };
    const r = applyPatches(d, [patch], (t) => (t.kind === 'table' ? logic.tableHashes[t.id] : undefined), ctx);
    expect(r.map((x) => x.status)).toEqual(['applied']);
    expect(logic.tables['itens']).toEqual({ Espada: { Desc: 'poder 3', Poder: 3 } });
    // Outro rascunho (sem passo de lógica) não enxerga essas tabelas.
    expect(applyPatches(base(), [patch], () => fnv1a64(text), fakeImportContext())[0]?.status).toBe('lost');
  });

  it('patch que o validador recusaria (índice sem test antes, sem ops) não é aplicado, mesmo sem validar o arquivo antes', () => {
    const d = base();
    const ctx = fakeImportContext();
    const file = {
      format: 'novelo-patches/1',
      patches: [
        {
          id: 'sem-test',
          description: 'set por índice sem test que o fixe (FORMATO §11.2)',
          target: { kind: 'slide', id: 'ep1.s300' },
          ops: [{ op: 'set', path: '/advance/tapActions/0/slide', value: 'ep1.s301' }],
        },
        { id: 'vazio', description: '', target: { kind: 'slide', id: 'ep1.s300' }, ops: [] },
        {
          id: 'bom',
          description: '',
          target: { kind: 'slide', id: 'ep1.s300' },
          ops: [{ op: 'set', path: '/kind', value: 'system' }],
        },
      ],
    } as PatchFile;
    expect(validatePatchFile(file).ok).toBe(false);
    const r = applyPatches(d, [file], hashOf, ctx);
    expect(r.map((x) => [x.id, x.status])).toEqual([
      ['sem-test', 'skipped'],
      ['vazio', 'skipped'],
      ['bom', 'applied'],
    ]);
    const s = d.sections[0]?.slides[0] as Slide;
    expect(s.advance.tapActions).toEqual([{ do: 'goto', slide: 'ep1.s302' }]);
    expect(s.kind).toBe('system');
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['patch.testFailed', 'patch.testFailed', 'patch.applied']);
    expect(ctx.warnings.list[0]?.message).toMatch(/recusado pelo validador.*test/);
    // Arquivo sem a lista de patches: aviso, nada aplicado, nada lança.
    expect(applyPatches(base(), [{ format: 'novelo-patches/1' } as PatchFile], hashOf, ctx)).toEqual([]);
    expect(ctx.warnings.list.at(-1)?.code).toBe('patch.testFailed');
  });

  it('referência pendurada criada pelo patch (slide/objeto inexistente, item de escolha de outro slide) → testFailed, não derruba a importação', () => {
    const d = base();
    const ctx = fakeImportContext();
    const slide = (id: string, ops: PatchFile['patches'][number]['ops']): PatchFile['patches'][number] => ({
      id,
      description: '',
      target: { kind: 'slide', id: 'ep1.s300' },
      ops,
    });
    const r = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            slide('slide-404', [
              { op: 'test', path: '/advance/tapActions/0/do', value: 'goto' },
              { op: 'set', path: '/advance/tapActions/0/slide', value: 'ep1.s404' },
            ]),
            {
              id: 'objeto-404',
              description: '',
              target: { kind: 'object', id: 'ep1.s300/7' },
              ops: [{ op: 'set', path: '/on', value: { click: [{ do: 'hide', targets: ['ep1.s301/99'] }] } }],
            },
            slide('escolha-de-outro-slide', [
              { op: 'set', path: '/choices', value: { items: ['ep1.s301/2'], wrap: true } },
            ]),
            slide('remove-alvo-de-escolha', [{ op: 'set', path: '/choices', value: { items: ['ep1.s300/7'] } }]),
            {
              id: 'objeto-ok',
              description: 'objeto de OUTRO slide pode ser alvo de hide',
              target: { kind: 'object', id: 'ep1.s300/7' },
              ops: [{ op: 'set', path: '/on', value: { click: [{ do: 'hide', targets: ['ep1.s301/2'] }] } }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(r.map((x) => [x.id, x.status])).toEqual([
      ['slide-404', 'skipped'],
      ['objeto-404', 'skipped'],
      ['escolha-de-outro-slide', 'skipped'],
      ['remove-alvo-de-escolha', 'applied'],
      ['objeto-ok', 'applied'],
    ]);
    expect(r[0]?.detail).toMatch(/ep1\.s404/);
    expect(r[1]?.detail).toMatch(/ep1\.s301\/99/);
    const s = d.sections[0]?.slides[0] as Slide;
    expect(s.advance.tapActions).toEqual([{ do: 'goto', slide: 'ep1.s302' }]);
    expect(s.choices?.items).toEqual(['ep1.s300/7']);
    // O objeto da escolha não pode sumir num patch seguinte (a escolha ficaria pendurada).
    const r2 = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            slide('apaga-objeto', [
              { op: 'test', path: '/objects/1/id', value: 'ep1.s300/7' },
              { op: 'remove', path: '/objects/1' },
            ]),
            // O objeto do 301 é alvo do `hide` aplicado no 300: apagá-lo deixaria o 300 pendurado.
            {
              id: 'apaga-alvo-de-outro-slide',
              description: '',
              target: { kind: 'slide', id: 'ep1.s301' },
              ops: [
                { op: 'test', path: '/objects/0/id', value: 'ep1.s301/2' },
                { op: 'remove', path: '/objects/0' },
              ],
            },
            {
              id: 'apaga-livre',
              description: 'objeto que ninguém referencia pode sair',
              target: { kind: 'slide', id: 'ep1.s302' },
              ops: [
                { op: 'test', path: '/objects/0/id', value: 'ep1.s302/2' },
                { op: 'remove', path: '/objects/0' },
              ],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(r2.map((x) => x.status)).toEqual(['skipped', 'skipped', 'applied']);
    expect(r2[1]?.detail).toMatch(/ep1\.s301\/2 \(usado em ep1\.s300\)/);
    // Projeto: início inexistente é recusado.
    const r3 = applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'inicio',
              description: '',
              target: { kind: 'project' },
              ops: [{ op: 'set', path: '/start', value: 'ep1.s404' }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(r3[0]?.status).toBe('skipped');
    expect(d.project.start).toBe('ep1.s300');
  });

  it('hash igual ao do JSON convertido não avisa', () => {
    const d = base();
    const ctx = fakeImportContext();
    const obj = d.sections[0]?.slides[0]?.objects[1];
    applyPatches(
      d,
      [
        {
          format: 'novelo-patches/1',
          patches: [
            {
              id: 'h',
              description: '',
              target: { kind: 'object', id: 'ep1.s300/7' },
              hash: stableHash(obj as never),
              ops: [{ op: 'set', path: '/alt', value: 'botão' }],
            },
          ],
        },
      ],
      hashOf,
      ctx,
    );
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['patch.applied']);
  });
});

describe('relatório', () => {
  function ctxWithData() {
    const ctx = fakeImportContext({ projectId: 'demo' });
    ctx.warnings.add('action.macroMissing', 'macro X <inexistente> & cia', {
      chapter: 'ep1',
      slideId: 'ep1.s300',
      shapeName: 'Seta',
    });
    ctx.warnings.add('cleanup.removed', 'Timer', { chapter: 'ep1' });
    ctx.macros.note({
      macro: 'PassarDlg',
      chapter: 'ep1',
      trigger: 'click',
      category: 'nav',
      existsInVba: true,
      resolved: true,
      rule: 'dlg-next',
    });
    ctx.macros.note({
      macro: 'EscolherCarta',
      chapter: 'ep1',
      trigger: 'click',
      category: 'module',
      existsInVba: true,
      resolved: false,
      rule: 'battle-card',
    });
    ctx.macros.note({
      macro: 'Slide2.PassarCarta',
      chapter: 'ep1',
      trigger: 'hover',
      category: 'drop',
      existsInVba: false,
      resolved: false,
    });
    ctx.unresolved.push({
      kind: 'macro',
      chapter: 'ep1',
      macro: 'Slide2.PassarCarta',
      detail: 'macro inexistente no VBA',
    });
    ctx.assets.add(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      { file: 'a.pptm', part: 'ppt/media/image1.png' },
      'image1.png',
    );
    ctx.assets.add(
      Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      { file: 'b.pptm', part: 'ppt/media/image9.png' },
      'image9.png',
    );
    return ctx;
  }
  const extra = {
    sources: [{ chapter: 'ep1', file: 'Jogo.pptm', bytes: 1000, slides: 1, hidden: 0, mediaBytes: 9 }],
    chapters: [
      {
        id: 'ep1',
        file: 'Jogo.pptm',
        slides: 1,
        hidden: 0,
        objects: 2,
        effects: 0,
        warnings: 2,
        slidesWithoutWarnings: 0,
      },
    ],
    durationMs: 12.6,
    vba: [{ chapter: 'ep1', module: 'MundoCore', lines: 80, file: 'import/vba/ep1/MundoCore.bas' }],
    patches: [{ id: 'p1', status: 'applied' as const, detail: 'ok' }],
  };

  it('buildReport: válido, data do relógio injetado, peso com dedupe, macros e VBA', () => {
    const report = buildReport(ctxWithData(), extra);
    expect(validateImportReport(report).ok).toBe(true);
    expect(report.generatedAt).toBe('2026-10-12T00:00:00.000Z');
    expect(report.durationMs).toBe(13);
    expect(report.weight).toEqual({
      sourceBytes: 1000,
      mediaBytes: 9,
      dedupedBytes: 9,
      byKind: { image: { count: 1, bytes: 9 } },
    });
    expect(macroSummary(report.macros)).toEqual([
      { chapter: 'ep1', total: 3, resolved: 1, pending: 1, missing: 1, byCategory: { nav: 1, module: 1, drop: 1 } },
    ]);
    expect(report.vba).toHaveLength(1);
  });

  it('renderReportHtml: autocontido, pt-BR, escapa texto e não tem caminhos locais', () => {
    const html = renderReportHtml(buildReport(ctxWithData(), extra));
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('lang="pt-BR"');
    expect(html).toContain('macro X &lt;inexistente&gt; &amp; cia');
    expect(html).not.toContain('<inexistente>');
    for (const s of [
      'Capítulos',
      'Macros',
      'Avisos por código',
      'Referências não resolvidas',
      'Patches',
      'Peso',
      'VBA (referência)',
    ])
      expect(html).toContain(s);
    expect(html).not.toMatch(/[A-Za-z]:\\|\/Users\//);
    expect(html).not.toMatch(/<script|https?:\/\//);
  });

  it('renderReportHtml: com MacroUsage.byRule, a coluna Regras separa os usos de cada regra na mesma macro', () => {
    const report = buildReport(ctxWithData(), extra);
    const dlg = report.macros.find((m) => m.macro === 'PassarDlg');
    expect(dlg).toBeDefined();
    if (!dlg) return;
    dlg.count = 5;
    dlg.resolved = 5;
    dlg.rules = ['dlg-next', 'nome-invalido'];
    dlg.byRule = { 'dlg-next': 3, 'nome-invalido': 2 };
    const html = renderReportHtml(report);
    expect(html).toContain('dlg-next ×3, nome-invalido ×2');
    // Sem byRule (coletor que não preenche): só a lista.
    expect(html).toContain('<td>battle-card</td>');
  });
});
