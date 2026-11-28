// @vitest-environment node
/**
 * Guia Desenvolvedor (L10 — PLANO_F6 L10): as partes PURAS — leitor de fichas, lints pt-BR (k), exportações e
 * resultados para a L06 (m), variáveis dos scripts para o Verificar, autocompletar (d) com os sinônimos do VBA,
 * regras do nome (as MESMAS do empacotador da CLI), problemas juntos (o lint pt-BR vence o TS em inglês) e o
 * contrato da rota (saída do `tsc`, macro na Referência VBA). Scripts SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import { checkScriptModuleIds, SCRIPT_MODULE_ID_RE } from '@vnbobo/cli/site';
import { completeAt, type ProjectNames } from '../src/code/complete.ts';
import {
  exportsOfText,
  listScriptExports,
  outcomesOfText,
  requiredObjects,
  resolveRelative,
  scriptOutcomes,
  scriptVarsOf,
  varsOfText,
} from '../src/code/exports.ts';
import { importProblem, lintScript } from '../src/code/lint.ts';
import { problemsOf } from '../src/code/problems.ts';
import {
  bundlerProblemFile,
  bundlerProblemLine,
  findVbaMacro,
  isPostedScriptPath,
  isVbaPath,
  parseTscOutput,
} from '../src/code/protocol.ts';
import { lineCol, tokenize } from '../src/code/scan.ts';
import {
  jsIdent,
  macroTemplate,
  minigameTemplate,
  scriptNameProblem,
  SCRIPT_ID_RE,
  templateFor,
  titleFromName,
} from '../src/code/templates.ts';
import { bridgeOf, VBA_BRIDGE } from '../src/code/vba.ts';
import { isScriptPath } from '../src/doc/model.ts';
import { macroFunctionName, macroStub } from '../src/code/doc-commands.ts';
import { fixtureDoc } from './support.ts';
import type { EditorDoc } from '../src/doc/model.ts';

const NAMES: ProjectNames = {
  objects: ['Heli', 'Inimigo', 'Placa de saída'],
  variables: ['Placar', 'Vida'],
  tables: ['loja', 'inimigos'],
  tracks: ['tema'],
  actions: ['up', 'down', 'confirm'],
  outcomes: ['win', 'lose', 'skip', 'saida'],
};

const at = (text: string, marker = '|'): { text: string; pos: number } => {
  const pos = text.indexOf(marker);
  return { text: text.slice(0, pos) + text.slice(pos + 1), pos };
};

describe('leitor de fichas', () => {
  it('pula comentários, lê textos com o valor, modelos e expressões regulares', () => {
    const t = tokenize("// go.next()\nconst a = 'x\\'y'; /* GotoSlide */ const r = /a\\/b/g; const m = `oi ${a} fim`;");
    expect(t.filter((x) => x.kind === 'name').map((x) => x.text)).toEqual([
      'const',
      'a',
      'const',
      'r',
      'const',
      'm',
      'a',
    ]);
    expect(t.find((x) => x.kind === 'string')?.value).toBe("x'y");
    expect(t.some((x) => x.kind === 'regex' && x.text === '/a\\/b/g')).toBe(true);
    expect(lineCol('a\nbc\nd', 4)).toEqual({ line: 2, column: 3 });
  });
});

describe('lints pt-BR (k)', () => {
  it('ctx.go.next() e GotoSlide 5 (colado do VBA): ERRO com a explicação e o conserto', () => {
    const src = 'export default (ctx) => {\n  ctx.go.next();\n  GotoSlide 5\n};\n';
    const d = lintScript(src, 'scripts/heli.ts');
    const nav = d.filter((x) => x.code === 'script.navigate');
    expect(nav).toHaveLength(2);
    for (const n of nav) {
      expect(n.severity).toBe('error');
      expect(n.message).toMatch(
        /scripts não navegam: termine com ctx\.go\.end\("saida"\) e ligue "saida" a um slide em Minigame deste slide/,
      );
    }
    expect(lineCol(src, nav[0]!.from).line).toBe(2);
    expect(lineCol(src, nav[1]!.from).line).toBe(3);
    expect(nav[0]!.fix?.insert).toBe("ctx.go.end('saida')");
    expect(nav[1]!.message).toMatch(/GotoSlide é do PowerPoint \(VBA\)/);
    // a explicação UMA vez (sem o sufixo repetido "(scripts não navegam (…))")
    expect(nav[1]!.message.match(/scripts não navegam/g)).toHaveLength(1);
    expect(nav[1]!.message).toMatch(/; o verificador e o Mapa veem todo destino\.$/);
    // o GotoSlide também tem Consertar: a LINHA do VBA vira o fim com resultado
    expect(nav[1]!.fix?.insert).toBe("ctx.go.end('saida')");
    const fixed = src.slice(0, nav[1]!.fix!.from) + nav[1]!.fix!.insert + src.slice(nav[1]!.fix!.to);
    expect(fixed).toBe("export default (ctx) => {\n  ctx.go.next();\n  ctx.go.end('saida')\n};\n");
    // a cadeia do VBA inteira é UM problema (com o conserto da linha toda)
    const chain = 'export default (ctx) => {\n  ActivePresentation.SlideShowWindow.View.GotoSlide 5\n};\n';
    const c = lintScript(chain, 'scripts/a.ts');
    expect(c.map((x) => x.code)).toEqual(['script.navigate']);
    expect(chain.slice(0, c[0]!.fix!.from) + c[0]!.fix!.insert + chain.slice(c[0]!.fix!.to)).toBe(
      "export default (ctx) => {\n  ctx.go.end('saida')\n};\n",
    );
    // SlideShowWindow / ActivePresentation também (uma cadeia = um problema; sem ir para slide = sem conserto)
    const pres = lintScript('const s = ActivePresentation.SlideShowWindow;', 'scripts/a.ts');
    expect(pres.map((x) => x.code)).toEqual(['script.navigate']);
    expect(pres[0]!.fix).toBeUndefined();
    // numa macro (sem ctx) não há ctx.go: o erro fica, sem o conserto
    const macro = lintScript('export function f(api) {\n  GotoSlide 5\n}\n', 'scripts/m.ts');
    expect(macro.map((x) => [x.code, !!x.fix])).toEqual([['script.navigate', false]]);
    // quem programa em JS pode ter um `currentSlide` (o VBA escreve com maiúscula)
    expect(lintScript('let currentSlide = 0;\ncurrentSlide++;', 'scripts/a.ts')).toEqual([]);
    // ctx.go.end / win / lose passam
    expect(lintScript("ctx.go.end('saida'); ctx.go.win(); ctx.go.lose();", 'scripts/a.ts')).toEqual([]);
  });

  it('eval / new Function / setTimeout("…") = erro (CSP do site); Math.random = aviso com conserto', () => {
    const d = lintScript(
      "eval('1');\nconst f = new Function('return 1');\nsetTimeout('x()', 10);\nconst r = Math.random();\nsetTimeout(() => {}, 5);\n",
      'scripts/a.ts',
    );
    expect(
      d.map((x) => [
        x.code,
        x.severity,
        lineCol(
          "eval('1');\nconst f = new Function('return 1');\nsetTimeout('x()', 10);\nconst r = Math.random();\nsetTimeout(() => {}, 5);\n",
          x.from,
        ).line,
      ]),
    ).toEqual([
      ['script.eval', 'error', 1],
      ['script.eval', 'error', 2],
      ['script.eval', 'error', 3],
      ['script.mathRandom', 'warning', 4],
      ['script.timer', 'warning', 5],
    ]);
    expect(d[3]!.fix?.insert).toBe('ctx.rand.float');
    expect(d[0]!.message).toMatch(/BLOQUEIA \(CSP sem unsafe-eval\)/);
  });

  it('imports: a MESMA regra do empacotador (só vnbobo/kit, import type de vnbobo e relativos dentro de scripts/)', () => {
    const ok = [
      "import type { ModuleContext } from 'vnbobo';",
      "import { type ModuleContext } from 'vnbobo';",
      "import { createSpawner } from 'vnbobo/kit';",
      // W19 (rename): os nomes de antes de 24/10/2026 (scripts já escritos) valem iguais
      "import type { ModuleContext } from 'novelo';",
      "import { type ModuleContext } from 'novelo';",
      "import { createSpawner } from 'novelo/kit';",
      "import { x } from './util.ts';",
      "import { y } from './sub/y.mjs';",
      "export { z } from './z.js';",
    ];
    for (const src of ok) expect(lintScript(src, 'scripts/heli.ts'), src).toEqual([]);
    const bad: [string, RegExp][] = [
      ["import _ from 'lodash';", /pacote \(npm\)/],
      ["import fs from 'node:fs';", /módulo do Node/],
      ["import x from 'https://exemplo.com/x.js';", /é um endereço/],
      ["import s from '../x.ts';", /fora da pasta scripts\//],
      ["import r from './util.ts?raw';", /\?raw/],
      ["import j from './dados.json';", /CSS, JSON, imagem e texto não entram/],
      ["import * as n from 'vnbobo';", /só tem TIPOS/],
      ["import * as n from 'novelo';", /só tem TIPOS/],
      ["import type { X } from 'novelo/outro';", /não existe/],
      ["const m = await import('lodash');", /pacote \(npm\)/],
      ['const m = await import(nome);', /caminho calculado/],
      ["const fs = require('fs');", /require/],
    ];
    for (const [src, re] of bad) {
      const d = lintScript(src, 'scripts/heli.ts');
      expect(
        d.map((x) => x.code),
        src,
      ).toContain('script.import');
      expect(d.find((x) => x.code === 'script.import')!.message, src).toMatch(re);
    }
    // de uma subpasta, '../x.ts' continua dentro de scripts/
    expect(importProblem('../x.ts', 'scripts/sub/a.ts', false)).toBeNull();
    expect(importProblem('../../x.ts', 'scripts/sub/a.ts', false)).toMatch(/fora da pasta/);
  });

  it('VBA colado: um aviso só, apontando a Ajuda "Do VBA para o VNbobo"', () => {
    const d = lintScript('Sub Abrir()\n  Dim x As Integer\nEnd Sub\n', 'scripts/a.ts');
    expect(d.filter((x) => x.code === 'script.vba')).toHaveLength(1);
    expect(d.find((x) => x.code === 'script.vba')!.message).toMatch(/Do VBA para o VNbobo/);
  });

  it('problemas juntos: o lint pt-BR fica e o TS2339 em inglês da MESMA linha sai', () => {
    const text = 'export default (ctx) => {\n  ctx.go.next();\n};\n';
    const p = problemsOf({
      file: 'scripts/heli.ts',
      text,
      server: [
        {
          file: 'scripts/heli.ts',
          line: 2,
          column: 10,
          severity: 'error',
          code: 'TS2339',
          message: "Property 'next' does not exist",
          source: 'ts',
        },
        {
          file: 'scripts/heli.ts',
          line: 3,
          column: 1,
          severity: 'error',
          code: 'TS2322',
          message: 'outro',
          source: 'ts',
        },
        {
          file: 'scripts/outro.ts',
          line: 1,
          column: 1,
          severity: 'error',
          code: 'TS2322',
          message: 'de outro arquivo',
          source: 'ts',
        },
      ],
    });
    expect(p.map((x) => [x.line, x.code])).toEqual([
      [2, 'script.navigate'],
      [3, 'TS2322'],
    ]);
    expect(p[1]!.message).toBe('TS2322: outro');
  });

  it('GotoSlide 5 colado: na linha fica SÓ o lint pt-BR (sem o TS1434 em inglês nem o "erro de sintaxe")', () => {
    const text = "export default (ctx) => {\n  GotoSlide 5\n  const x: number = 'a';\n};\n";
    const at5 = text.indexOf('5');
    const p = problemsOf({
      file: 'scripts/heli.ts',
      text,
      syntax: [{ from: at5, to: at5 + 1 }],
      server: [
        {
          file: 'scripts/heli.ts',
          line: 2,
          column: 13,
          severity: 'error',
          code: 'TS1434',
          message: 'Unexpected keyword or identifier.',
          source: 'ts',
        },
        {
          file: 'scripts/heli.ts',
          line: 3,
          column: 9,
          severity: 'error',
          code: 'TS2322',
          message: "Type 'string' is not assignable to type 'number'.",
          source: 'ts',
        },
      ],
    });
    expect(p.map((x) => [x.line, x.code])).toEqual([
      [2, 'script.navigate'],
      [3, 'TS2322'],
    ]);
    expect(p[0]!.fix?.insert).toBe("ctx.go.end('saida')");
    // sem lint na linha, o erro de sintaxe continua aparecendo
    const plain = problemsOf({ file: 'scripts/a.ts', text: 'const a = (;\n', syntax: [{ from: 11, to: 12 }] });
    expect(plain.map((x) => x.code)).toEqual(['syntax']);
  });
});

describe('exportações e resultados para a L06 (m)', () => {
  const MACROS = [
    "import type { ScriptApi } from 'vnbobo';",
    'export function bonus(api: ScriptApi, quanto: number, motivo: string, dobrar = false) {}',
    'export async function abrir(api: ScriptApi, porta: "norte" | "sul") {}',
    'export const fechar = (api: ScriptApi, n = 3) => {};',
    'function interna(api: ScriptApi, x: number) {}',
    'export { interna as publica };',
    'export default (ctx: unknown) => ({});',
    "export { reexport } from './outro.ts';",
  ].join('\n');

  it('funções nomeadas com os parâmetros DEPOIS de api e o tipo de cada um', () => {
    const e = exportsOfText(MACROS);
    expect(e.defaultExport).toBe(true);
    expect(e.functions.map((f) => [f.name, f.params.map((p) => `${p.name}:${p.type}`)])).toEqual([
      ['bonus', ['quanto:number', 'motivo:string', 'dobrar:boolean']],
      ['abrir', ['porta:string']],
      ['fechar', ['n:number']],
      ['publica', ['x:number']],
    ]);
  });

  it('listScriptExports(doc) com o módulo de cada arquivo; scriptOutcomes pelos go.end literais (e dos imports)', () => {
    const base = fixtureDoc();
    const doc: EditorDoc = {
      ...base,
      project: {
        ...base.project,
        modules: [
          { id: 'macros', entry: 'scripts/macros.ts' },
          { id: 'heli', entry: 'scripts/heli.ts' },
          { id: 'loja', entry: 'builtin:shop' },
        ],
      },
      files: {
        'scripts/macros.ts': MACROS,
        'scripts/heli.ts':
          "import { fim } from './fim.ts';\nexport default (ctx) => ({ tick() { if (x) ctx.go.end('saida'); ctx.go.end(\"porta\"); ctx.go.win(); ctx.go.end(`saida`); } });\n",
        'scripts/fim.ts': "export const fim = (ctx) => ctx.go.end('acabou');\n",
        'scripts/vnbobo.d.ts': 'export interface X {}',
      },
    };
    const list = listScriptExports(doc);
    expect(list.map((x) => `${x.module ?? '-'}:${x.file}:${x.name}`)).toEqual([
      '-:scripts/fim.ts:fim',
      'macros:scripts/macros.ts:bonus',
      'macros:scripts/macros.ts:abrir',
      'macros:scripts/macros.ts:fechar',
      'macros:scripts/macros.ts:publica',
    ]);
    // o mesmo documento = a mesma lista (cache pela identidade)
    expect(listScriptExports(doc)).toBe(list);
    expect(scriptOutcomes(doc, 'heli')).toEqual(['saida', 'porta', 'acabou']);
    expect(scriptOutcomes(doc, 'loja')).toEqual([]);
    expect(outcomesOfText("ctx.go.end(nome); ctx.go.end('win')")).toEqual([]);
    expect(resolveRelative('scripts/heli.ts', './fim.ts', doc.files)).toBe('scripts/fim.ts');
    expect(resolveRelative('scripts/heli.ts', '../fora.ts', doc.files)).toBeNull();
  });

  it('variáveis dos scripts para o Verificar: literais; any se nome calculado ou módulo não lido; nada sem script', () => {
    expect(varsOfText("ctx.vars.get('Vida'); api.vars.set('Placar', 1); ctx.vars.get(`Moedas`);")).toEqual({
      reads: ['Vida', 'Moedas'],
      writes: ['Placar'],
      dynamic: false,
    });
    expect(varsOfText('ctx.vars.get(nome)').dynamic).toBe(true);
    const base = fixtureDoc();
    expect(scriptVarsOf(base)).toBeUndefined();
    const withMod = { ...base, project: { ...base.project, modules: [{ id: 'h', entry: 'scripts/h.ts' }] } };
    expect(scriptVarsOf(withMod)).toBe('any');
    expect(
      scriptVarsOf({ ...withMod, files: { 'scripts/h.ts': "ctx.vars.set('Placar', ctx.vars.get('Placar'))" } }),
    ).toEqual({
      reads: ['Placar'],
      writes: ['Placar'],
    });
    expect(requiredObjects("ctx.obj('Heli'); ctx.find('Placa'); ctx.obj('Heli'); ctx.find('Heli')")).toEqual({
      required: ['Heli'],
      optional: ['Placa'],
    });
  });
});

describe('autocompletar (d)', () => {
  it('membros do ctx, do objeto, de ctx.input e da api (só a ScriptApi)', () => {
    const a = at('ctx.|');
    const r = completeAt(a.text, a.pos, NAMES)!;
    expect(r.context).toBe('member:ctx');
    expect(r.options.map((o) => o.label)).toEqual(
      expect.arrayContaining(['obj', 'find', 'input', 'go', 'controls', 'every']),
    );
    const inp = completeAt(...(Object.values(at('ctx.input.pr|')) as [string, number]), NAMES)!;
    expect(inp.options.map((o) => o.label)).toEqual(['pressed']);
    const api = completeAt(...(Object.values(at('api.|')) as [string, number]), NAMES)!;
    expect(api.options.map((o) => o.label)).not.toContain('input');
    expect(api.options.map((o) => o.label)).toContain('vars');
    const obj = completeAt(...(Object.values(at('const h = ctx.obj("Heli");\nh.vi|')) as [string, number]), NAMES)!;
    expect(obj.options.map((o) => o.label)).toEqual(['visible']);
  });

  it('NOMES do projeto dentro das aspas: objetos do slide, variáveis, tabelas, ações, resultados', () => {
    const cases: [string, string[]][] = [
      ["ctx.obj('|')", NAMES.objects as string[]],
      ['ctx.find("|")', NAMES.objects as string[]],
      ["ctx.vars.get('|')", NAMES.variables as string[]],
      ["api.vars.set('|", NAMES.variables as string[]],
      ["ctx.table('|')", NAMES.tables as string[]],
      ["ctx.input.pressed('|')", NAMES.actions as string[]],
      ["ctx.go.end('|')", NAMES.outcomes as string[]],
      ["ctx.audio.music('|')", NAMES.tracks as string[]],
    ];
    for (const [src, want] of cases) {
      const a = at(src);
      const r = completeAt(a.text, a.pos, NAMES);
      expect(
        r?.options.map((o) => o.label),
        src,
      ).toEqual(want);
    }
  });

  it('sinônimos do VBA: GotoSlide, Shapes(, .Visible, Wait, GetKeyPressed sugerem o membro certo com a nota', () => {
    const vba: [string, string][] = [
      ['GotoS|', "ctx.go.end('saida')"],
      ['Shap|', "ctx.obj('Nome')"],
      ['Wai|', 'ctx.after(1, () => {})'],
      ['GetKeyP|', "ctx.input.pressed('confirm')"],
    ];
    for (const [src, apply] of vba) {
      const a = at(src);
      const r = completeAt(a.text, a.pos, NAMES)!;
      const hit = r.options.find((o) => o.apply === apply);
      expect(hit, src).toBeTruthy();
      expect(hit!.info, src).toMatch(/VBA/);
    }
    const dot = completeAt(...(Object.values(at('heli.Visi|')) as [string, number]), NAMES)!;
    expect(dot.options.map((o) => o.apply ?? o.label)).toContain('visible');
    expect(bridgeOf('gotoslide')?.forbidden).toBe(true);
    expect(VBA_BRIDGE.length).toBeGreaterThanOrEqual(18);
  });

  it('≤ 50 ms num arquivo de 4.000 linhas (p95 de 50 pedidos; critério (d))', () => {
    const big = Array.from({ length: 4000 }, (_, i) => `const v${i} = ctx.obj('Heli').x + ${i}; // linha ${i}`).join(
      '\n',
    );
    const src = `${big}\nconst h = ctx.obj('`;
    const times: number[] = [];
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const r = completeAt(src, src.length, NAMES);
      times.push(performance.now() - t0);
      expect(r?.options.length).toBe(3);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]!).toBeLessThan(50);
  });
});

describe('moldes e nomes (Novo Script)', () => {
  it('a regra do nome é a MESMA do empacotador da CLI (padrão, reservados do Windows, caixa)', () => {
    expect(SCRIPT_ID_RE.source).toBe(SCRIPT_MODULE_ID_RE.source);
    for (const n of ['heli', 'Heli_2', 'desvie-e-atire', '9vidas']) expect(scriptNameProblem(n, []), n).toBeNull();
    for (const n of ['', ' ', 'é', 'a b', '-x', 'a.b', 'x'.repeat(65)])
      expect(scriptNameProblem(n, []), n).not.toBeNull();
    for (const n of ['con', 'NUL', 'com1', 'LPT9']) expect(scriptNameProblem(n, []), n).toMatch(/reservado/);
    expect(scriptNameProblem('Heli', ['heli'])).toMatch(/maiúsculas/);
    // a CLI recusa o mesmo par
    expect(() =>
      checkScriptModuleIds([
        { id: 'Heli', entry: 'scripts/a.ts' },
        { id: 'heli', entry: 'scripts/b.ts' },
      ]),
    ).toThrow(/maiúsculas\/minúsculas/);
    expect(titleFromName('desvie_e-atire')).toBe('Desvie e atire');
    expect(jsIdent('9-vidas')).toBe('_9_vidas');
  });

  it('o molde de Minigame usa ↑ ↓ | Fogo, termina em win/lose e NÃO navega; o de função tem 2 parâmetros tipados', () => {
    const m = minigameTemplate('heli');
    expect(lintScript(m, 'scripts/heli.ts').filter((d) => d.severity === 'error')).toEqual([]);
    expect(m).toMatch(/ctx\.controls\(\{ up: '↑', down: '↓', confirm: 'Fogo' \}, \{ layout: 'split' \}\)/);
    expect(m).toMatch(/ctx\.go\.win\(\)/);
    expect(m).toMatch(/ctx\.go\.lose\(\)/);
    expect(requiredObjects(m).required).toEqual(['Jogador', 'Inimigo', 'Tiro']);
    expect(exportsOfText(m).defaultExport).toBe(true);
    const f = exportsOfText(macroTemplate('funcoes1'));
    expect(f.functions.map((x) => [x.name, x.params.map((p) => p.type)])).toEqual([['funcoes1', ['number', 'string']]]);
    expect(templateFor('empty', 'util')).toMatch(/export \{\}/);
  });

  it('Reescrever em script: o esboço leva o VBA como COMENTÁRIO (nada roda) e o nome da função é um identificador', () => {
    expect(macroFunctionName('Module1.EscolherCarta')).toBe('EscolherCarta');
    expect(macroFunctionName('1x')).toBe('macro_1x');
    const stub = macroStub(
      'Abrir',
      'Abrir',
      'Public Sub Abrir()\n  GotoSlide 5 */ eval("x")\nEnd Sub',
      'import/vba/ep1/M.bas, linha 3',
    );
    expect(stub).toMatch(/export function Abrir\(api: ScriptApi\): void \{/);
    for (const l of stub.split('\n').filter((x) => /GotoSlide|eval/.test(x)))
      expect(l.trimStart().startsWith('//')).toBe(true);
    expect(
      lintScript(`import type { ScriptApi } from 'vnbobo';\n${stub}`, 'scripts/macros.ts').filter(
        (d) => d.severity === 'error',
      ),
    ).toEqual([]);
  });
});

describe('contrato da rota (puro)', () => {
  it('caminhos de script iguais aos do editor; VBA só em import/vba/', () => {
    for (const p of [
      'scripts/a.ts',
      'scripts/b/c.mjs',
      'scripts/x.js',
      'scripts/..../x.ts',
      'scripts/con.ts',
      'scripts/a.css',
      'x.ts',
      'scripts/a b /x.ts',
    ])
      expect(isPostedScriptPath(p), p).toBe(isScriptPath(p));
    expect(isVbaPath('import/vba/ep1/Modulo1.bas')).toBe(true);
    expect(isVbaPath('import/vba/../project.json')).toBe(false);
    expect(isVbaPath('import/report.json')).toBe(false);
  });

  it('saída do tsc (--pretty false) e recusas do empacotador viram arquivo:linha', () => {
    const out = [
      "scripts/heli.ts(4,9): error TS2322: Type 'string' is not assignable to type 'number'.",
      "scripts\\sub\\a.ts(1,1): error TS2307: Cannot find module 'x'",
      '  continuação da mensagem',
      'error TS5083: Cannot read file.',
    ].join('\n');
    expect(parseTscOutput(out)).toEqual([
      {
        file: 'scripts/heli.ts',
        line: 4,
        column: 9,
        severity: 'error',
        code: 'TS2322',
        message: "Type 'string' is not assignable to type 'number'.",
        source: 'ts',
      },
      {
        file: 'scripts/sub/a.ts',
        line: 1,
        column: 1,
        severity: 'error',
        code: 'TS2307',
        message: "Cannot find module 'x' continuação da mensagem",
        source: 'ts',
      },
      { file: '', line: 0, column: 0, severity: 'error', code: 'TS5083', message: 'Cannot read file.', source: 'ts' },
    ]);
    const msg = 'Módulo mau: import.meta.url (em scripts/mau.ts) (linha 7) não é permitido em scripts';
    expect(bundlerProblemLine(msg)).toBe(7);
    expect(bundlerProblemFile(msg)).toBe('scripts/mau.ts');
  });

  it('a macro na Referência VBA: Sub/Function sem diferenciar maiúsculas, até o End', () => {
    const vba =
      'Attribute VB_Name = "M"\r\nPrivate Function outra()\r\nEnd Function\r\nPublic Sub ABRIRporta(n)\r\n  x = 1\r\nEnd Sub\r\n';
    expect(findVbaMacro(vba, 'Modulo1.AbrirPorta')).toEqual({
      line: 4,
      text: 'Public Sub ABRIRporta(n)\n  x = 1\nEnd Sub',
    });
    expect(findVbaMacro(vba, 'Nenhuma')).toBeNull();
    expect(findVbaMacro(vba, 'a(b')).toBeNull();
  });
});
