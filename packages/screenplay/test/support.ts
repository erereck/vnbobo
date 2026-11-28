/**
 * Apoio dos testes do `@vnbobo/screenplay` (F8.03a): o roteiro SINTÉTICO de conformidade (`fixtures/conformidade/`)
 * lido do disco, o catálogo com SHA-256 gerado por código e atalhos para compilar e validar. Nada de jogo.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  checkProjectIntegrity,
  sha256Hex,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import {
  compileScreenplay,
  parseScreenplay,
  type CompileInput,
  type CompileResult,
  type ParsedScene,
  type ScreenplayCast,
  type ScreenplayCatalog,
  type ScreenplayConfig,
  type ScreenplayDiagnostic,
  type StageConfig,
} from '../src/index.ts';

export const CONFORMIDADE = join(import.meta.dirname, 'fixtures', 'conformidade');

const posix = (p: string): string => p.replace(/\\/g, '/');

/** Os `.vnr` de uma pasta (recursivo), com o nome relativo a ela. */
export function readVnr(dir: string): { name: string; text: string }[] {
  const out: { name: string; text: string }[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.vnr')) out.push({ name: posix(relative(dir, p)), text: readFileSync(p, 'utf8') });
    }
  };
  walk(dir);
  return out;
}

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** SHA-256 sintético de um alias (o compilador puro só confere a forma). */
export const fakeSha = (alias: string): string => sha256Hex(`sintetico:${alias}`);

/** Catálogo com SHA-256 preenchido. */
export function withSha(catalog: ScreenplayCatalog): ScreenplayCatalog {
  const imagens: Record<string, unknown> = {};
  for (const [alias, e] of Object.entries(catalog.imagens ?? {})) imagens[alias] = { sha256: fakeSha(alias), ...e };
  return { ...catalog, imagens } as ScreenplayCatalog;
}

/** Analisa os `.vnr`; falha alto em erro de sintaxe. */
export function parseAll(sources: readonly { name: string; text: string }[]): {
  scenes: ParsedScene[];
  diagnostics: ScreenplayDiagnostic[];
} {
  const scenes: ParsedScene[] = [];
  const diagnostics: ScreenplayDiagnostic[] = [];
  for (const s of sources) {
    const r = parseScreenplay(s);
    diagnostics.push(...r.diagnostics);
    if (r.scene) scenes.push(r.scene);
  }
  return { scenes, diagnostics };
}

/** As entradas do roteiro de conformidade (o compilador recebe os dados já lidos). */
export function conformidadeInput(overrides: Partial<CompileInput> = {}): CompileInput {
  const { scenes } = parseAll(readVnr(CONFORMIDADE));
  return {
    scenes,
    config: readJson<ScreenplayConfig>(join(CONFORMIDADE, 'roteiro.json')),
    cast: readJson<ScreenplayCast>(join(CONFORMIDADE, 'elenco.json')),
    catalog: withSha(readJson<ScreenplayCatalog>(join(CONFORMIDADE, 'catalogo.json'))),
    stage: [readJson<StageConfig>(join(CONFORMIDADE, 'palco.json'))],
    ...overrides,
  };
}

/** Validação do formato + integridade (o que o comando confere antes de gravar). */
export function formatProblems(project: Project, sections: readonly SectionFile[]): string[] {
  const out: string[] = [];
  const p = validateProject(JSON.parse(JSON.stringify(project)));
  if (!p.ok) out.push(...p.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const s of sections) {
    const r = validateSectionFile(JSON.parse(JSON.stringify(s)));
    if (!r.ok) out.push(...r.errors.map((e) => `${s.chapter}/${s.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(project, sections))
    if (i.severity === 'error') out.push(`integridade ${i.path}: ${i.message}`);
  return out;
}

/** Os erros de um resultado (diagnósticos `error`). */
export const errorsOf = (r: { diagnostics: readonly ScreenplayDiagnostic[] }): ScreenplayDiagnostic[] =>
  r.diagnostics.filter((d) => d.severity === 'error');

/** Compila o roteiro de conformidade. */
export function compileConformidade(overrides: Partial<CompileInput> = {}): CompileResult {
  return compileScreenplay(conformidadeInput(overrides));
}

/** Um roteiro mínimo em memória: cenas pelo texto, catálogo pelos aliases (retrato 800×1000 com margem). */
export function miniInput(
  scenes: Record<string, string>,
  opts: { aliases?: readonly string[]; extra?: Partial<CompileInput>; config?: ScreenplayConfig } = {},
): CompileInput {
  const parsed = parseAll(Object.entries(scenes).map(([name, text]) => ({ name, text })));
  const bad = parsed.diagnostics.filter((d) => d.severity === 'error');
  if (bad.length) throw new Error(`sintaxe: ${bad.map((d) => d.message).join('; ')}`);
  const imagens: Record<string, unknown> = {};
  for (const a of opts.aliases ?? [])
    imagens[a] =
      a.startsWith('fundo') || a.startsWith('tela') || a.startsWith('ilustracao')
        ? { arquivo: `img/${a}.png`, sha256: fakeSha(a), largura: 1920, altura: 1080, alfa: false }
        : {
            arquivo: `img/${a}.png`,
            sha256: fakeSha(a),
            largura: 800,
            altura: 1000,
            alfa: true,
            arteUtil: [200, 100, 400, 900],
          };
  return {
    scenes: parsed.scenes,
    catalog: { formato: 'catalogo/0', imagens } as ScreenplayCatalog,
    ...(opts.config ? { config: opts.config } : {}),
    ...opts.extra,
  };
}
