/**
 * FECHAMENTO DA F6 (W13, 21/10/2026 — arquiteto da F6 de plantão; PLANO_F6 regra 4 e §1.1, FORMATO §5.9.9): a GUARDA
 * da F6 sai (o padrão dos validadores passa a `accept`, como o da F5 na W9) e a CONSTANTE fica.
 *
 * - Os 6 pontos de entrada com guarda (`validateProject`, `validateSectionFile`, `validateSlide` e os `assertValid*`)
 *   ACEITAM por padrão a fixture SINTÉTICA `logic` — sem opção = `ENGINE_ACCEPT` —, e `{ f6: 'refuse' }` EXPLÍCITO
 *   (quem não joga a lógica) continua RECUSANDO com a mesma frase em cada um.
 * - As guardas da F5 e da F6 são independentes (`{ f5: 'refuse' }` não liga a da F6, e vice-versa).
 * - VARREDURA do repositório: toda chamada de validador com guarda no código de PRODUÇÃO (`packages/<pacote>/{src,dev,
 *   templates,launcher}` e `tools/<ferramenta>/src`) passa a constante — `ENGINE_ACCEPT` ou uma guarda DERIVADA dela
 *   e declarada como tal (`IMPORT_GUARD` do importador, `guard` da CLI) —, nunca um literal que aceite; os 13 lugares
 *   da PLANO_F6 §1.1 continuam com ela. Quando a próxima fase mudar o padrão, a troca é UMA linha (`ENGINE_ACCEPT`) e
 *   nenhum lugar fica para trás. Os lugares conhecidos SEM a constante ficam em `PENDING`, cada um com o pedido ao
 *   dono (quando o dono trocar, a linha sai daqui — o teste não falha por ela ter sido corrigida).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  assertValidProject,
  assertValidSectionFile,
  assertValidSlide,
  ENGINE_ACCEPT,
  f5FieldIssues,
  f6ProjectFieldIssues,
  f6SectionFieldIssues,
  f6SlideFieldIssues,
  FormatError,
  validateProject,
  validateSectionFile,
  validateSlide,
  type ValidationResult,
} from '../src/index.ts';
import { loadLogic, loadVn } from './fixture.ts';

const F6_REFUSE = { f6: 'refuse' } as const;
const F5_REFUSE = { f5: 'refuse' } as const;
const GUARD_START = 'este projeto usa a lógica da F6 (';
const GUARD_END = '— atualize o VNbobo';

const messages = (r: ValidationResult<unknown>): string[] => (r.ok ? [] : r.errors.map((e) => e.message));
const sectionSlides = (s: unknown): unknown[] => (s as { slides: unknown[] }).slides;

/** A fixture `logic` com o que cada ponto de entrada recebe: projeto, seções e os slides que TÊM campo da F6. */
function logicWorld(): { project: unknown; sections: unknown[]; f6Slides: unknown[] } {
  const { project, sections } = loadLogic();
  const f6Slides = sections.flatMap(sectionSlides).filter((s) => f6SlideFieldIssues(s).length > 0);
  return { project, sections, f6Slides };
}

describe('fechamento da F6: o padrão é ENGINE_ACCEPT nos 6 pontos de entrada', () => {
  it('a fixture `logic` tem lógica da F6 no projeto, nas seções e em slides (o teste mede alguma coisa)', () => {
    const { project, sections, f6Slides } = logicWorld();
    expect(f6ProjectFieldIssues(project).length).toBeGreaterThan(0);
    expect(sections.filter((s) => f6SectionFieldIssues(s).length > 0).length).toBeGreaterThan(0);
    expect(f6Slides.length).toBeGreaterThanOrEqual(3);
  });

  it('validate* SEM opção = com ENGINE_ACCEPT, e aceita', () => {
    const { project, sections, f6Slides } = logicWorld();
    const pv = validateProject(project);
    expect(messages(pv)).toEqual([]);
    expect(pv).toEqual(validateProject(project, ENGINE_ACCEPT));
    for (const s of sections) {
      const r = validateSectionFile(s);
      expect(messages(r)).toEqual([]);
      expect(r).toEqual(validateSectionFile(s, ENGINE_ACCEPT));
    }
    for (const s of f6Slides) {
      const r = validateSlide(s);
      expect(messages(r)).toEqual([]);
      expect(r).toEqual(validateSlide(s, ENGINE_ACCEPT));
    }
  });

  it('assertValid* SEM opção devolvem o mesmo que com ENGINE_ACCEPT (não lançam)', () => {
    const { project, sections, f6Slides } = logicWorld();
    expect(assertValidProject(project)).toEqual(assertValidProject(project, ENGINE_ACCEPT));
    for (const s of sections) expect(assertValidSectionFile(s)).toEqual(assertValidSectionFile(s, ENGINE_ACCEPT));
    for (const s of f6Slides) expect(assertValidSlide(s)).toEqual(assertValidSlide(s, ENGINE_ACCEPT));
  });

  it('`{ f6: "refuse" }` EXPLÍCITO recusa nos 6, com a frase da guarda (nada mudou para quem não joga a lógica)', () => {
    const { project, sections, f6Slides } = logicWorld();
    const refused = (r: ValidationResult<unknown>): void => {
      expect(r.ok).toBe(false);
      const guard = messages(r).filter((m) => m.startsWith(GUARD_START));
      expect(guard.length).toBeGreaterThan(0);
      for (const m of guard) expect(m.endsWith(GUARD_END)).toBe(true);
    };
    refused(validateProject(project, F6_REFUSE));
    for (const s of sections.filter((x) => f6SectionFieldIssues(x).length > 0))
      refused(validateSectionFile(s, F6_REFUSE));
    for (const s of f6Slides) refused(validateSlide(s, F6_REFUSE));
    const throwsGuard = (fn: () => unknown): void => {
      let err: unknown;
      try {
        fn();
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(FormatError);
      expect(String((err as Error).message) + JSON.stringify((err as FormatError).issues ?? [])).toContain(GUARD_START);
    };
    throwsGuard(() => assertValidProject(project, F6_REFUSE));
    throwsGuard(() =>
      assertValidSectionFile(
        sections.find((x) => f6SectionFieldIssues(x).length > 0),
        F6_REFUSE,
      ),
    );
    throwsGuard(() => assertValidSlide(f6Slides[0], F6_REFUSE));
  });

  it('as guardas da F5 e da F6 são INDEPENDENTES', () => {
    // a fixture `logic` não tem campo da F5: `{ f5: 'refuse' }` sozinho continua aceitando a lógica da F6
    const { project, sections, f6Slides } = logicWorld();
    for (const s of sections) expect(sectionSlides(s).flatMap((x) => f5FieldIssues(x))).toEqual([]);
    expect(messages(validateProject(project, F5_REFUSE))).toEqual([]);
    for (const s of sections) expect(messages(validateSectionFile(s, F5_REFUSE))).toEqual([]);
    for (const s of f6Slides) expect(messages(validateSlide(s, F5_REFUSE))).toEqual([]);
    // a fixture `vn` (F5, sem F6): `{ f6: 'refuse' }` sozinho aceita; `{ f5: 'refuse' }` recusa
    const vn = loadVn();
    expect(f6SectionFieldIssues(vn.section)).toEqual([]);
    expect(messages(validateSectionFile(vn.section, F6_REFUSE))).toEqual([]);
    expect(validateSectionFile(vn.section, F5_REFUSE).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// Varredura do repositório
// ---------------------------------------------------------------------------------------------

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const GUARDED_VALIDATORS =
  /\b(validateProject|validateSectionFile|validateSlide|assertValidProject|assertValidSectionFile|assertValidSlide)\s*\(/g;
/** Pastas de código de PRODUÇÃO de cada pacote/ferramenta (testes, roteiros e2e e `dist/` ficam fora). */
const PACKAGE_CODE_DIRS = ['src', 'dev', 'templates', 'launcher'];
const TOOL_CODE_DIRS = ['src'];

/**
 * Guardas DERIVADAS de `ENGINE_ACCEPT`, por arquivo: o nome usado nas chamadas e a declaração que prova a derivação
 * (a chamada usa o nome; a declaração usa a constante).
 */
const DERIVED: Readonly<Record<string, { name: string; declared: RegExp }>> = {
  'packages/importer/src/patches.ts': {
    name: 'IMPORT_GUARD',
    declared: /export const IMPORT_GUARD\b[^=]*=\s*Object\.freeze\(\{\s*\.\.\.ENGINE_ACCEPT,\s*f5:\s*'refuse'\s*\}\)/,
  },
  'packages/importer/src/pipeline.ts': {
    name: 'IMPORT_GUARD',
    declared: /import \{[^}]*\bIMPORT_GUARD\b[^}]*\} from '\.\/patches\.ts'/,
  },
  'packages/cli/src/config.ts': {
    name: 'guard',
    declared: /const guard = opts\.f5 === 'refuse' \? \(\{ f5: 'refuse', f6: 'refuse' \} as const\) : ENGINE_ACCEPT;/,
  },
};

/**
 * Lugares conhecidos SEM a constante — arquivos de tarefas da F7 em andamento (W12), que o plantão da F6 não edita.
 * Com o padrão em `accept` desde o fechamento, a chamada sem opção deles já aceita a F6: nada quebra até a troca.
 * W15: os dois passaram a `ENGINE_ACCEPT` e saíram da lista — `runtime/src/dom/version-recovery.ts` (T1) e
 * `editor/dev/import-route.ts` (T2). Lista VAZIA: todo lugar segue a constante.
 */
const PENDING: Readonly<Record<string, string>> = {};

/** Os 13 lugares da PLANO_F6 §1.1 (arquivos de hoje: o `import.ts` do importador virou `pipeline.ts` na I1). */
const PLAN_PLACES = [
  'packages/runtime/src/dom/source.ts',
  'packages/player/src/app.ts',
  'packages/cli/src/config.ts',
  'packages/cli/src/server-preview.ts',
  'packages/editor/src/io/open.ts',
  'packages/editor/src/io/save.ts',
  'packages/editor/src/preview/doc-source.ts',
  'packages/editor/dev/project-write.ts',
  'packages/editor/dev/preview-route.ts',
  'packages/editor/src/compact/apply.ts',
  'packages/editor/templates/generate.ts',
  'packages/importer/src/pipeline.ts',
  'packages/importer/src/patches.ts',
];

function codeFilesUnder(dir: string): string[] {
  let entries;
  try {
    if (!statSync(dir).isDirectory()) return [];
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== 'dist' && e.name !== 'test' && e.name !== 'e2e')
        out.push(...codeFilesUnder(p));
    } else if (/\.(ts|tsx|mts)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts'))
      out.push(p);
  }
  return out;
}

/** O código de produção do repositório, MENOS o próprio formato (onde os validadores são definidos). */
function productionFiles(): string[] {
  const out: string[] = [];
  for (const [group, dirs] of [
    ['packages', PACKAGE_CODE_DIRS],
    ['tools', TOOL_CODE_DIRS],
  ] as const) {
    const base = join(ROOT, group);
    for (const name of readdirSync(base)) {
      if (group === 'packages' && name === 'format') continue;
      for (const d of dirs) out.push(...codeFilesUnder(join(base, name, d)));
    }
  }
  return out;
}

/** O código sem os comentários (os literais citados em comentário não contam), com as linhas preservadas. */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** Os argumentos de cada CHAMADA a um validador com guarda (aninhamento de parênteses respeitado). */
function validatorCalls(src: string): { name: string; args: string; line: number }[] {
  const out: { name: string; args: string; line: number }[] = [];
  for (const m of src.matchAll(GUARDED_VALIDATORS)) {
    const at = m.index ?? 0;
    // definição/importação/reexportação/método (`export const validateProject = (`, `x.validateSlide(`) não contam
    if (/(function|const|let|var|\.)\s*$/.test(src.slice(Math.max(0, at - 40), at))) continue;
    let depth = 1;
    let i = at + m[0].length;
    for (; i < src.length && depth > 0; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') depth--;
    }
    out.push({
      name: m[1] as string,
      args: src.slice(at + m[0].length, i - 1),
      line: src.slice(0, at).split('\n').length,
    });
  }
  return out;
}

/**
 * Posições dos `f6: 'accept'` que são VALOR (um objeto literal), não TIPO: o tipo de uma guarda derivada
 * (`Readonly<{ f5: 'refuse'; f6: 'accept' }>`) descreve a constante, não aceita nada sozinho.
 */
function acceptLiterals(src: string): number[] {
  const out: number[] = [];
  for (const m of src.matchAll(/\bf6\s*:\s*['"]accept['"]/g)) {
    const at = m.index ?? 0;
    const open = src.lastIndexOf('{', at);
    const before = src.slice(0, open).trimEnd().slice(-1);
    if (before === '<' || before === '|' || before === '&') continue;
    out.push(at);
  }
  return out;
}

/** O 2º argumento de uma chamada (o das opções), sem espaços nas pontas; vazio = chamada sem opção. */
function optionsArg(args: string): string {
  let depth = 0;
  for (let i = 0; i < args.length; i++) {
    const c = args[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    else if (c === ')' || c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 0) return args.slice(i + 1).trim();
  }
  return '';
}

// W16 (fechamento; pedido da tarefa A): varredura de TEXTO de ~900 arquivos (~10 MB), sem semântica de tempo — 0,7 s
// com a máquina livre, 9,7–31,9 s com a CPU disputada (o padrão de 5 s estourava no portão da exportação)
const SWEEP_TIMEOUT_MS = 30_000;

describe('varredura do repositório: a guarda pela constante ÚNICA (fechamento da F6)', () => {
  const files = productionFiles();
  const rel = (f: string): string => relative(ROOT, f).replaceAll('\\', '/');

  it(
    'toda chamada de validador com guarda passa ENGINE_ACCEPT (ou uma guarda DERIVADA dela), fora os pedidos conhecidos',
    () => {
      expect(files.length).toBeGreaterThan(100);
      const offenders: string[] = [];
      const withConstant = new Set<string>();
      for (const f of files) {
        const path = rel(f);
        const src = stripComments(readFileSync(f, 'utf8'));
        const derived = DERIVED[path];
        if (derived) expect(derived.declared.test(src), `${path}: a declaração de ${derived.name}`).toBe(true);
        for (const c of validatorCalls(src)) {
          const opt = optionsArg(c.args);
          const ok = /^ENGINE_ACCEPT$/.test(opt) || (derived !== undefined && opt === derived.name);
          if (ok) withConstant.add(path);
          else if (!PENDING[path]) offenders.push(`${path}:${c.line} ${c.name}(…, ${opt || '(sem opção)'})`);
        }
      }
      expect(offenders).toEqual([]);
      for (const p of PLAN_PLACES) expect(withConstant.has(p), p).toBe(true);
    },
    SWEEP_TIMEOUT_MS,
  );

  it(
    'nenhum LITERAL que ACEITA a lógica (`f6: "accept"`) no código de produção fora do formato',
    () => {
      const offenders: string[] = [];
      for (const f of files) {
        const path = rel(f);
        if (PENDING[path]) continue;
        const src = stripComments(readFileSync(f, 'utf8'));
        for (const at of acceptLiterals(src)) offenders.push(`${path}:${src.slice(0, at).split('\n').length}`);
      }
      expect(offenders).toEqual([]);
    },
    SWEEP_TIMEOUT_MS,
  );

  it('a varredura PEGA o que deve (o teste do teste)', () => {
    const calls = validatorCalls(
      stripComments(
        "validateSectionFile(raw, { f5: 'accept' });\nvalidateProject(json);\nassertValidSlide(s, ENGINE_ACCEPT);\n" +
          '// validateProject(x, { f6: "accept" })\nexport const validateSlide = (j) => 1;\nobj.validateProject(p);',
      ),
    );
    expect(calls.map((c) => [c.name, optionsArg(c.args)])).toEqual([
      ['validateSectionFile', "{ f5: 'accept' }"],
      ['validateProject', ''],
      ['assertValidSlide', 'ENGINE_ACCEPT'],
    ]);
    expect(optionsArg('JSON.parse(readFileSync(join(dir, "p.json"), "utf8")), ENGINE_ACCEPT')).toBe('ENGINE_ACCEPT');
    // valor × tipo
    expect(acceptLiterals("validateSlide(s, { f5: 'accept', f6: 'accept' });").length).toBe(1);
    expect(acceptLiterals("const g = { f6: 'accept' } as const;").length).toBe(1);
    expect(acceptLiterals("const G: Readonly<{ f5: 'refuse'; f6: 'accept' }> = x;")).toEqual([]);
  });
});
