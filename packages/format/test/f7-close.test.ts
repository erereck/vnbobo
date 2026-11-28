/**
 * FECHAMENTO DA F7 (W15, 22/10/2026 — arquiteto da F7 de plantão; PLANO_F7 §0 "FECHAMENTO"; a AC1 passou no que é
 * automatizável): a SAÍDA DAS GUARDAS da F7.
 *
 * A F7 não criou guarda de CAMPO no formato: o que ela pôs nele (W15 — T1) é ADITIVO e OPCIONAL e é aceito por padrão
 * desde que entrou — `BuildManifest.projectSha256` (G4), `AssetEntry.derivedFrom` (G13), `clrChange.tolerance` (M1 5),
 * `left()`/`slice()` (L07 3) e os AVISOS do nome dos módulos de script (L04-A 4). Sem `novelo/2` e sem opção nova em
 * `ValidationOptions`: `ENGINE_ACCEPT` continua `{ f5, f6 }`. A guarda do SERVIDOR do editor (nega por padrão — regra
 * 12 do PLANO_F7) é de SEGURANÇA, não de campo: fica (contrato: `editor/test/f7-server-guard.test.ts`).
 *
 * O que este teste prende:
 * 1. a constante continua com as 2 guardas de campo (F5, F6) e nenhum campo/função da F7 entrou nas listas delas;
 * 2. a fixture SINTÉTICA `minimal` com TODO campo da F7 é aceita igual SEM opção, com `ENGINE_ACCEPT` e com as DUAS
 *    guardas ligadas (`{ f5: 'refuse', f6: 'refuse' }` — quem ainda recusa a F5/F6, como o importador nos patches e a
 *    CLI com a opção de recusa, lê um projeto com campos da F7), nos 6 pontos de entrada;
 * 3. o manifesto do build (com `projectSha256`) não tem guarda;
 * 4. as varreduras de guarda — `f6-close.test.ts` (repositório) e `editor/test/f6-guard-sweep.test.ts` — estão com o
 *    `PENDING` VAZIO: todo lugar segue a constante;
 * 5. nenhum código de produção tem guarda de campo da F7 (`f7: 'refuse'`, `refusesF7`, `F7_*_FIELDS`, `F7_ON_DISK`).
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
  F5_SLIDE_FIELDS,
  F6_FUNCTIONS,
  F6_OBJECT_FIELDS,
  F6_PROJECT_FIELDS,
  F6_SLIDE_FIELDS,
  f5FieldIssues,
  f6ProjectFieldIssues,
  f6SectionFieldIssues,
  f6SlideFieldIssues,
  sha256Hex,
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  validateSlide,
  type AssetEntry,
  type BuildManifest,
  type Project,
  type ValidationOptions,
  type ValidationResult,
} from '../src/index.ts';
import { loadMinimal } from './fixture.ts';

/** Os nomes que a F7 pôs no formato (campos e funções). */
const F7_NAMES = ['projectSha256', 'derivedFrom', 'tolerance', 'left', 'slice'] as const;
/** As DUAS guardas de campo ligadas: o mais restrito que um consumidor pode pedir hoje. */
const BOTH_REFUSE: ValidationOptions = { f5: 'refuse', f6: 'refuse' };
const OPTION_SETS: readonly (readonly [string, ValidationOptions | undefined])[] = [
  ['sem opção', undefined],
  ['ENGINE_ACCEPT', ENGINE_ACCEPT],
  ['F5 e F6 recusadas', BOTH_REFUSE],
];

type Json = Record<string, unknown>;
const messages = (r: ValidationResult<unknown>): string[] =>
  r.ok ? r.warnings.map((w) => `aviso ${w.path}: ${w.message}`) : r.errors.map((e) => `${e.path}: ${e.message}`);

/** Todo objeto (de qualquer profundidade) de um JSON, para achar e trocar campos sem depender da forma exata. */
function eachRecord(node: unknown, fn: (r: Json) => void): void {
  if (Array.isArray(node)) for (const x of node) eachRecord(x, fn);
  else if (node !== null && typeof node === 'object') {
    fn(node as Json);
    for (const v of Object.values(node)) eachRecord(v, fn);
  }
}

/** A fixture `minimal` com TODO campo da F7 que mora em projeto/seção/slide. */
function f7World(): { project: Project; section: Json; slides: unknown[] } {
  const { project: p, section: s } = loadMinimal() as { project: Project; section: Json };
  const src = Object.keys(p.assets)[0] as string;
  const derived: AssetEntry = {
    kind: 'image',
    mime: 'image/png',
    file: 'assets/d4d4d4d4d4d4d4d4.png',
    bytes: 10,
    originalName: 'derivada.png',
    origin: [],
    derivedFrom: { asset: src, op: 'removeBackground', at: '2026-10-22T09:00:00Z' },
  };
  p.assets['d4d4d4d4d4d4d4d4'] = derived;
  p.assets['e5e5e5e5e5e5e5e5'] = { ...derived, derivedFrom: { asset: src, op: 'replace' } };
  let image = false;
  let cond = false;
  eachRecord(s, (r) => {
    if (!image && r['kind'] === 'image' && r['image'] && typeof r['image'] === 'object') {
      (r['image'] as Json)['colorOps'] = [{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00', tolerance: 0.1 }];
      image = true;
    }
    if (!cond && typeof r['cond'] === 'string') {
      r['cond'] = `${r['cond']} && left("ab", 1) == "a" && slice("abc", 0, -1) == "ab"`;
      cond = true;
    }
  });
  expect(image && cond, 'a fixture minimal tem uma imagem e uma condição').toBe(true);
  return { project: p, section: s, slides: s['slides'] as unknown[] };
}

describe('fechamento da F7: nenhuma guarda de campo da F7 no formato', () => {
  it('ENGINE_ACCEPT continua com as 2 guardas de campo (F5, F6); nada da F7 nas listas delas', () => {
    expect(Object.keys(ENGINE_ACCEPT).sort()).toEqual(['f5', 'f6']);
    const guarded = new Set<string>([
      ...F5_SLIDE_FIELDS,
      ...F6_SLIDE_FIELDS,
      ...F6_PROJECT_FIELDS,
      ...F6_OBJECT_FIELDS,
      ...F6_FUNCTIONS,
    ]);
    for (const name of F7_NAMES)
      for (const g of guarded) expect(g.split(/[.[\]:\s]+/), `${name} × ${g}`).not.toContain(name);
  });

  it('a fixture tem os campos da F7 (o teste mede alguma coisa) e nenhum deles liga a guarda da F5 ou da F6', () => {
    const { project, section, slides } = f7World();
    const text = JSON.stringify({ project, section });
    for (const name of ['derivedFrom', 'tolerance', 'left(', 'slice(']) expect(text, name).toContain(name);
    expect(f6ProjectFieldIssues(project)).toEqual([]);
    expect(f6SectionFieldIssues(section)).toEqual([]);
    for (const s of slides) {
      expect(f5FieldIssues(s)).toEqual([]);
      expect(f6SlideFieldIssues(s)).toEqual([]);
    }
  });

  it('validate*: sem opção = ENGINE_ACCEPT = F5 e F6 recusadas — aceito, sem aviso', () => {
    const { project, section, slides } = f7World();
    for (const [label, opts] of OPTION_SETS) {
      expect(messages(validateProject(project, opts)), `projeto, ${label}`).toEqual([]);
      expect(messages(validateSectionFile(section, opts)), `seção, ${label}`).toEqual([]);
      for (const s of slides) expect(messages(validateSlide(s, opts)), `slide, ${label}`).toEqual([]);
    }
    expect(validateProject(project)).toEqual(validateProject(project, BOTH_REFUSE));
    expect(validateSectionFile(section)).toEqual(validateSectionFile(section, BOTH_REFUSE));
  });

  it('assertValid*: os 3 conjuntos de opções devolvem o mesmo (não lançam)', () => {
    const { project, section, slides } = f7World();
    const p = assertValidProject(project);
    const sec = assertValidSectionFile(section);
    for (const [, opts] of OPTION_SETS) {
      expect(assertValidProject(project, opts)).toEqual(p);
      expect(assertValidSectionFile(section, opts)).toEqual(sec);
      for (const s of slides) expect(assertValidSlide(s, opts)).toEqual(assertValidSlide(s));
    }
    expect(p.assets['d4d4d4d4d4d4d4d4']?.derivedFrom?.op).toBe('removeBackground');
  });

  it('o manifesto do build com projectSha256 é aceito e não tem opção de guarda', () => {
    const manifest: BuildManifest = {
      format: 'novelo-build/1',
      projectId: 'minimal',
      builtAt: '2026-10-22T09:00:00.000Z',
      engineVersion: '0.0.0',
      images: {},
      media: {},
      fontsCss: 'fonts/fonts.css',
      sections: { 'demo/main': ['chapters/demo/main.0.0123abcd.json'] },
      chunkSlides: 50,
      tables: {},
      totalBytes: 1,
      projectSha256: sha256Hex('{}'),
    };
    const r = validateBuildManifest(manifest);
    expect(r.ok).toBe(true);
    expect(r.ok && r.warnings).toEqual([]);
    // sem opção de guarda: o typecheck do pacote recusa a 2ª opção (a linha abaixo QUEBRA se alguém criar uma)
    // @ts-expect-error -- validateBuildManifest não aceita ValidationOptions
    expect(validateBuildManifest(manifest, ENGINE_ACCEPT)).toEqual(r);
  });
});

// ---------------------------------------------------------------------------------------------
// As varreduras de guarda e o código de produção
// ---------------------------------------------------------------------------------------------

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
/** Prazo das varreduras de texto do repositório (o mesmo do `f6-close.test.ts`). */
const SWEEP_TIMEOUT_MS = 30_000;

/** O código sem os comentários (com as linhas preservadas). */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** As entradas da lista `PENDING` de um teste de varredura (sem os comentários); `null` = a lista não foi achada. */
function pendingEntriesOf(src: string): string[] | null {
  const m = /const PENDING: Readonly<Record<string, string>> = \{([\s\S]*?)\};/.exec(src);
  if (!m) return null;
  return stripComments(m[1] ?? '')
    .split(/,\s*(?=['"\w])/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const pendingEntries = (file: string): string[] | null => pendingEntriesOf(readFileSync(join(ROOT, file), 'utf8'));

const PACKAGE_CODE_DIRS = ['src', 'dev', 'templates', 'launcher'];

function codeFilesUnder(dir: string): string[] {
  try {
    if (!statSync(dir).isDirectory()) return [];
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!['node_modules', 'dist', 'test', 'e2e'].includes(e.name)) out.push(...codeFilesUnder(p));
    } else if (/\.(ts|tsx|mts)$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts'))
      out.push(p);
  }
  return out;
}

/** O código de produção do repositório, o formato INCLUSIVE (é nele que uma guarda de campo nasceria). */
function productionFiles(): string[] {
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, 'packages')))
    for (const d of PACKAGE_CODE_DIRS) out.push(...codeFilesUnder(join(ROOT, 'packages', name, d)));
  for (const name of readdirSync(join(ROOT, 'tools'))) out.push(...codeFilesUnder(join(ROOT, 'tools', name, 'src')));
  return out;
}

/** Uma guarda de campo da F7 no código (opção, predicado, lista de campos ou interruptor de gravação). */
const F7_GUARD =
  /\bf7\s*:\s*['"](?:accept|refuse)['"]|\brefusesF7\b|\bF7_(?:SLIDE|PROJECT|OBJECT|SECTION)_FIELDS\b|\bF7_ON_DISK\b/;

describe('varreduras: todo lugar segue a constante, e nenhuma guarda de campo da F7', () => {
  it('o PENDING das duas varreduras de guarda está VAZIO', () => {
    expect(pendingEntries('packages/format/test/f6-close.test.ts')).toEqual([]);
    expect(pendingEntries('packages/editor/test/f6-guard-sweep.test.ts')).toEqual([]);
  });

  // W18 (portão do grupo pipeline): varredura de TEXTO do repositório, sem semântica de tempo — o padrão de 5 s estourou
  // com a CPU disputada (7,9 s com os outros grupos rodando); o prazo explícito é o do `f6-close` (W16, fechamento)
  it(
    'nenhum código de produção tem guarda de campo da F7',
    () => {
      const files = productionFiles();
      expect(files.length).toBeGreaterThan(100);
      const offenders: string[] = [];
      for (const f of files) {
        const src = stripComments(readFileSync(f, 'utf8'));
        const m = F7_GUARD.exec(src);
        if (m) offenders.push(`${relative(ROOT, f).replaceAll('\\', '/')}:${src.slice(0, m.index).split('\n').length}`);
      }
      expect(offenders).toEqual([]);
    },
    SWEEP_TIMEOUT_MS,
  );

  it('a varredura PEGA o que deve (o teste do teste)', () => {
    for (const bad of [
      "validateProject(p, { f7: 'refuse' })",
      'const refusesF7 = (o) => true;',
      'export const F7_SLIDE_FIELDS = [];',
      'if (F7_ON_DISK) save();',
    ])
      expect(F7_GUARD.test(stripComments(bad)), bad).toBe(true);
    expect(F7_GUARD.test(stripComments("// validateProject(p, { f7: 'refuse' })\nconst ok = 1;"))).toBe(false);
    expect(F7_GUARD.test("validateProject(p, ENGINE_ACCEPT); const F7_NAMES = ['left'];")).toBe(false);
    // a lista PENDING: comentário não conta; uma entrada conta; sem a lista = null
    const list = (body: string): string => `const PENDING: Readonly<Record<string, string>> = {${body}};`;
    expect(pendingEntriesOf(list('\n  // vazio desde a W15\n'))).toEqual([]);
    expect(pendingEntriesOf(list("\n  // um pedido\n  'dev/x.ts': 'pedido ao dono',\n"))).toEqual([
      "'dev/x.ts': 'pedido ao dono',",
    ]);
    expect(pendingEntriesOf('const OUTRA = {};')).toBeNull();
  });
});
