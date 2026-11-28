// @vitest-environment node
/**
 * Tipos dos SCRIPTS gerados pelo editor (L10 — PLANO_F6 L10 (e); F6_DESENHO §D7.3): o `scripts/vnbobo.d.ts`, o
 * `vnbobo-kit.d.ts` e o `tsconfig.json` que o editor grava no projeto. O HELI DE ACEITAÇÃO (sintético, ~150 linhas,
 * fábrica + `vnbobo/kit`) compila com **0 erro** no TS 7 DO REPOSITÓRIO contra os arquivos GERADOS; `ctx.go.next()`
 * dá o `TS2339` (o lint pt-BR do editor vem antes — `code-pure`); os moldes do Novo Script também compilam.
 */
import { describe, expect, it } from 'vitest';
import { generatedTypeFiles, GENERATED_MARK, staleTypeFiles, typesVersion } from '../src/code/dts.ts';
import { macroTemplate, minigameTemplate, emptyTemplate } from '../src/code/templates.ts';
import { compileScripts } from './code-tsc.ts';
import { HELI_SCRIPT } from './code-heli.ts';

describe('tipos gerados (scripts/vnbobo.d.ts, vnbobo-kit.d.ts, tsconfig.json)', () => {
  it('3 arquivos autocontidos, com o cabeçalho "gerado — não edite" e a MESMA versão', () => {
    const g = generatedTypeFiles();
    expect(Object.keys(g).sort()).toEqual(['scripts/tsconfig.json', 'scripts/vnbobo-kit.d.ts', 'scripts/vnbobo.d.ts']);
    const v = typesVersion();
    expect(v).toMatch(/^[0-9a-f]{8}$/);
    for (const [p, t] of Object.entries(g)) {
      expect(t, p).toContain(GENERATED_MARK);
      expect(t, p).toContain(v);
    }
    // autocontido: nada de @vnbobo/… no .d.ts (o VS Code abre só a pasta scripts/)
    expect(g['scripts/vnbobo.d.ts']).not.toMatch(/@vnbobo\//);
    expect(g['scripts/vnbobo-kit.d.ts']).not.toMatch(/@vnbobo\//);
    const ts = JSON.parse(g['scripts/tsconfig.json']!) as { compilerOptions: Record<string, unknown> };
    expect(ts.compilerOptions['strict']).toBe(true);
    expect(ts.compilerOptions['erasableSyntaxOnly']).toBe(true);
    expect(ts.compilerOptions['verbatimModuleSyntax']).toBe(true);
    // W19 (rename): os nomes de antes (`novelo`, `novelo/kit`) apontam para os MESMOS arquivos
    expect(ts.compilerOptions['paths']).toEqual({
      vnbobo: ['./vnbobo.d.ts'],
      'vnbobo/kit': ['./vnbobo-kit.d.ts'],
      novelo: ['./vnbobo.d.ts'],
      'novelo/kit': ['./vnbobo-kit.d.ts'],
    });
    // a documentação pt-BR vai no JSDoc
    expect(g['scripts/vnbobo.d.ts']).toMatch(/objeto "Nome" não existe neste slide/);
    // só o que mudou é regravado
    expect(staleTypeFiles(g)).toEqual([]);
    expect(staleTypeFiles({ ...g, 'scripts/vnbobo.d.ts': 'velho' })).toEqual(['scripts/vnbobo.d.ts']);
    expect(staleTypeFiles({}).length).toBe(3);
  });

  it('(e) o Heli de aceitação: 0 erro no TS 7 contra os tipos GERADOS', () => {
    expect(HELI_SCRIPT.split('\n').length).toBeGreaterThan(120);
    expect(HELI_SCRIPT.split('\n').length).toBeLessThanOrEqual(150);
    const r = compileScripts({ 'scripts/heli.ts': HELI_SCRIPT });
    expect(r.diagnostics, r.out).toEqual([]);
    expect(r.code).toBe(0);
  }, 60_000);

  it('ctx.go.next() = TS2339 (o lint pt-BR explica antes); obj de outro tipo = erro de tipo', () => {
    const bad = HELI_SCRIPT.replace('ctx.go.win();\n      }\n    },', 'ctx.go.next();\n      }\n    },').replace(
      'const VELOCIDADE = 240;',
      "const VELOCIDADE: number = 'rápido';",
    );
    const r = compileScripts({ 'scripts/heli.ts': bad });
    const codes = r.diagnostics.map((d) => d.code);
    expect(codes).toContain('TS2339');
    expect(codes).toContain('TS2322');
    expect(r.diagnostics.find((d) => d.code === 'TS2322')!.line).toBe(
      HELI_SCRIPT.split('\n').findIndex((l) => l.startsWith('const VELOCIDADE =')) + 1,
    );
  }, 60_000);

  it('sem o DOM: `console` existe, `document`/`window` não (script não mexe na página — o ctx é a API)', () => {
    const r = compileScripts({
      'scripts/a.ts': "console.log('oi');\nconsole.warn('x');\nexport default 1;\n",
      'scripts/b.ts': 'export const t = document.title;\nexport const w = window.innerWidth;\n',
    });
    expect(r.diagnostics.filter((d) => d.file === 'scripts/a.ts')).toEqual([]);
    expect(r.diagnostics.filter((d) => d.file === 'scripts/b.ts').map((d) => d.line)).toEqual([1, 2]);
  }, 60_000);

  it('os moldes do Novo Script compilam (Minigame, Função, Vazio — e um importando o outro)', () => {
    const r = compileScripts({
      'scripts/minigame1.ts': minigameTemplate('minigame1'),
      'scripts/funcoes1.ts': macroTemplate('funcoes1'),
      'scripts/util.ts': `${emptyTemplate('util')}export const dobro = (n: number): number => n * 2;\n`,
      'scripts/usa.ts': "import { dobro } from './util.ts';\nexport const quatro = dobro(2);\n",
    });
    expect(r.diagnostics, r.out).toEqual([]);
  }, 60_000);
});
