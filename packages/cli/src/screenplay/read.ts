/**
 * `vnbobo roteiro` — leitura da PASTA DO ROTEIRO (F8_DESENHO §3.1; ROTEIRO.md §1, §9, §10): `roteiro.json`,
 * `elenco.json`, `catalogo.json`, `palco*.json`, `regras.json`, os `.vnr` e os travamentos `<cena>.ids.json`. Só
 * leitura; nada aqui grava. Os nomes nos diagnósticos são RELATIVOS à pasta do roteiro (nunca o caminho do PC).
 * Dono: F8.03a.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import {
  parseScreenplay,
  readLock,
  type ParsedScene,
  type SceneIdLock,
  type ScreenplayCast,
  type ScreenplayCatalog,
  type ScreenplayConfig,
  type ScreenplayDiagnostic,
  type ScreenplaySource,
  type StageConfig,
} from '@vnbobo/screenplay';

/** A pasta do roteiro lida. */
export interface ScreenplayFolder {
  /** Pasta do roteiro (absoluta; só para o disco — nunca vai para mensagem, projeto ou relatório). */
  readonly root: string;
  /**
   * Raiz do que pode ser lido (absoluta): `roteiro.json > arquivos.raiz` (PE01) ou, sem ela, a própria pasta do
   * roteiro. As imagens do catálogo ficam dentro dela.
   */
  readonly readRoot: string;
  /** Os `.vnr` dos capítulos `gerar: false` (nomes relativos): fora da geração — erro neles vira aviso (PE05). */
  readonly notGenerated: ReadonlySet<string>;
  /** Nome da pasta (o padrão do projeto sem `roteiro.json`). */
  readonly name: string;
  readonly config?: ScreenplayConfig;
  readonly cast?: ScreenplayCast;
  readonly catalog?: ScreenplayCatalog;
  /** Nome do arquivo do catálogo (relativo), para o `--catalogar` e as mensagens. */
  readonly catalogFile: string;
  readonly stage: StageConfig[];
  /** `regras.json` (F8.03b), se houver. */
  readonly rules?: unknown;
  /** Nome do arquivo das regras (relativo), para as mensagens do avaliador. */
  readonly rulesFile: string;
  readonly sources: ScreenplaySource[];
  /** As cenas analisadas (as com erro de sintaxe ficam de fora — os erros estão em `parseDiagnostics`). */
  readonly scenes: ParsedScene[];
  /** Diagnósticos de análise por arquivo `.vnr` (nome relativo → lista). */
  readonly parseDiagnostics: ReadonlyMap<string, readonly ScreenplayDiagnostic[]>;
  /** Problemas dos arquivos de dados (JSON ilegível…). */
  readonly dataDiagnostics: ScreenplayDiagnostic[];
  /** Travamentos lidos, por ID de cena. */
  readonly locks: Record<string, SceneIdLock>;
  /** Onde fica o travamento de cada cena (`<pasta do .vnr>/<cena>.ids.json`), por ID de cena. */
  readonly lockPaths: Map<string, string>;
}

const posix = (p: string): string => p.replace(/\\/g, '/');
const at = (file: string): { file: string; line: number; column: number } => ({ file, line: 1, column: 1 });

/** Texto de um arquivo (BOM fora). */
export function readText(path: string): string {
  const t = readFileSync(path, 'utf8');
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

function readJsonFile(root: string, rel: string, diags: ScreenplayDiagnostic[], required = false): unknown {
  const p = resolve(root, rel);
  if (!existsSync(p)) {
    if (required) diags.push({ severity: 'error', code: 'dados.arquivo', message: `${rel} não existe`, at: at(rel) });
    return undefined;
  }
  try {
    return JSON.parse(readText(p));
  } catch (e) {
    diags.push({
      severity: 'error',
      code: 'dados.json',
      message: `${rel}: JSON ilegível (${(e as Error).message})`,
      at: at(rel),
    });
    return undefined;
  }
}

/** O caminho relativo fica DENTRO da pasta do roteiro? (dados e imagens nunca saem dela por `..`). */
export function insideFolder(root: string, rel: string): boolean {
  const r = relative(root, resolve(root, rel));
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
}

/**
 * Um arquivo (relativo à pasta do roteiro) pode ser LIDO? Dentro da pasta do roteiro, ou dentro da raiz declarada
 * (`arquivos.raiz`, PE01). Caminho absoluto nunca (o roteiro não leva caminho do PC).
 */
export function readable(folder: string, readRoot: string, rel: string): boolean {
  if (isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) return false;
  if (insideFolder(folder, rel)) return true;
  const r = relative(readRoot, resolve(folder, rel));
  return r !== '' && !r.startsWith('..') && !isAbsolute(r);
}

/** Os `.vnr` da pasta (recursivo; pastas que começam com `_` ou `.` ficam de fora), em ordem de nome. */
export function listVnr(root: string): string[] {
  const out: string[] = [];
  const walk = (abs: string, rel: string): void => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name.startsWith('_') || e.name.startsWith('.') || e.name === 'node_modules') continue;
        walk(join(abs, e.name), r);
      } else if (e.name.toLowerCase().endsWith('.vnr')) out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

/** Os `palco*.json` da raiz da pasta (sem `roteiro.json > arquivos.palco`). */
function listStageFiles(root: string): string[] {
  return readdirSync(root)
    .filter((f) => /^palco.*\.json$/i.test(f) && statSync(join(root, f)).isFile())
    .sort();
}

export interface ReadOptions {
  /** Arquivos `.vnr` a mais (a cena proposta), relativos à pasta ou absolutos. */
  readonly extraVnr?: readonly string[];
}

/** Lê a pasta do roteiro inteira. */
export function readScreenplayFolder(root: string, opts: ReadOptions = {}): ScreenplayFolder {
  const dataDiagnostics: ScreenplayDiagnostic[] = [];
  const name =
    root
      .replace(/[\\/]+$/, '')
      .split(/[\\/]/)
      .pop() ?? 'roteiro';
  const config = readJsonFile(root, 'roteiro.json', dataDiagnostics) as ScreenplayConfig | undefined;
  const files = config?.arquivos ?? {};
  const relOf = (v: unknown, fallback: string): string =>
    typeof v === 'string' && v.trim() ? posix(v.trim()) : fallback;
  // PE01: a raiz do que pode ser lido (declarada) — relativa, nunca absoluta
  let readRoot = root;
  const raiz = typeof files.raiz === 'string' && files.raiz.trim() ? posix(files.raiz.trim()) : undefined;
  if (raiz !== undefined) {
    if (isAbsolute(raiz) || /^[A-Za-z]:/.test(raiz))
      dataDiagnostics.push({
        severity: 'error',
        code: 'dados.arquivo',
        message: 'arquivos.raiz: use um caminho RELATIVO à pasta do roteiro (o roteiro não leva caminho do PC)',
        at: at('roteiro.json'),
      });
    else readRoot = resolve(root, raiz);
  }
  /** Os arquivos DECLARADOS em `arquivos.*` aceitam `..` (dentro da raiz, se declarada). */
  const guard = (rel: string): boolean => {
    const ok =
      raiz !== undefined
        ? readable(root, readRoot, rel)
        : insideFolder(root, rel) || (!isAbsolute(rel) && !/^[A-Za-z]:/.test(rel));
    if (ok) return true;
    dataDiagnostics.push({
      severity: 'error',
      code: 'dados.arquivo',
      message:
        raiz !== undefined
          ? `${rel}: fora da raiz declarada (arquivos.raiz)`
          : `${rel}: caminho absoluto (use um relativo)`,
      at: at('roteiro.json'),
    });
    return false;
  };
  const castFile = relOf(files.elenco, 'elenco.json');
  const catalogFile = relOf(files.catalogo, 'catalogo.json');
  const rulesFile = relOf(files.regras, 'regras.json');
  const cast = guard(castFile)
    ? (readJsonFile(root, castFile, dataDiagnostics, files.elenco !== undefined) as ScreenplayCast | undefined)
    : undefined;
  const catalog = guard(catalogFile)
    ? (readJsonFile(root, catalogFile, dataDiagnostics, files.catalogo !== undefined) as ScreenplayCatalog | undefined)
    : undefined;
  const rules = guard(rulesFile)
    ? readJsonFile(root, rulesFile, dataDiagnostics, files.regras !== undefined)
    : undefined;
  const stageFiles =
    files.palco === undefined
      ? listStageFiles(root)
      : (Array.isArray(files.palco) ? files.palco : [files.palco]).map((p) => relOf(p, ''));
  const stage: StageConfig[] = [];
  for (const f of stageFiles)
    if (f && guard(f)) {
      const j = readJsonFile(root, f, dataDiagnostics, files.palco !== undefined);
      if (j && typeof j === 'object') stage.push(j as StageConfig);
    }

  // os .vnr: os do roteiro.json (na ordem dele) ou a pasta inteira
  const listed = config?.capitulos?.length
    ? config.capitulos.flatMap((c) => (Array.isArray(c?.cenas) ? c.cenas.map((p) => posix(String(p))) : []))
    : listVnr(root);
  const notGenerated = new Set<string>();
  for (const c of config?.capitulos ?? [])
    if (c?.gerar === false && Array.isArray(c.cenas)) for (const p of c.cenas) notGenerated.add(posix(String(p)));
  const sources: ScreenplaySource[] = [];
  const seen = new Set<string>();
  for (const rel of [...listed, ...(opts.extraVnr ?? [])]) {
    const abs = resolve(root, rel);
    const nameRel = isAbsolute(rel) || !insideFolder(root, rel) ? posix(rel.split(/[\\/]/).pop() ?? rel) : posix(rel);
    if (seen.has(nameRel)) continue;
    seen.add(nameRel);
    if (!existsSync(abs)) {
      if (!opts.extraVnr?.includes(rel))
        dataDiagnostics.push({
          severity: notGenerated.has(nameRel) ? 'warning' : 'error',
          code: 'dados.cena',
          message: `${nameRel} não existe (citado no roteiro.json)${notGenerated.has(nameRel) ? ' — capítulo gerar: false, fora da geração' : ''}`,
          at: at('roteiro.json'),
        });
      continue;
    }
    sources.push({ name: nameRel, text: readText(abs) });
  }
  const scenes: ParsedScene[] = [];
  const parseDiagnostics = new Map<string, readonly ScreenplayDiagnostic[]>();
  const locks: Record<string, SceneIdLock> = {};
  const lockPaths = new Map<string, string>();
  const absOf = new Map<string, string>();
  for (const rel of [...listed, ...(opts.extraVnr ?? [])]) {
    const nameRel = isAbsolute(rel) || !insideFolder(root, rel) ? posix(rel.split(/[\\/]/).pop() ?? rel) : posix(rel);
    absOf.set(nameRel, resolve(root, rel));
  }
  for (const src of sources) {
    const r = parseScreenplay(src);
    parseDiagnostics.set(src.name, r.diagnostics);
    if (!r.scene) continue;
    scenes.push(r.scene);
    const lockPath = join(dirname(absOf.get(src.name) ?? resolve(root, src.name)), `${r.scene.id}.ids.json`);
    lockPaths.set(r.scene.id, lockPath);
    if (existsSync(lockPath)) {
      const rel = posix(relative(root, lockPath));
      let json: unknown;
      try {
        json = JSON.parse(readText(lockPath));
      } catch (e) {
        dataDiagnostics.push({
          severity: 'error',
          code: 'dados.travamento',
          message: `${rel}: JSON ilegível (${(e as Error).message})`,
          at: at(rel),
        });
        continue;
      }
      const lock = readLock(json, r.scene.id);
      if (typeof lock === 'string')
        dataDiagnostics.push({ severity: 'error', code: 'dados.travamento', message: `${rel}: ${lock}`, at: at(rel) });
      else locks[r.scene.id] = lock;
    }
  }
  return {
    root,
    readRoot,
    notGenerated,
    name,
    ...(config && typeof config === 'object' ? { config } : {}),
    ...(cast && typeof cast === 'object' ? { cast } : {}),
    ...(catalog && typeof catalog === 'object' ? { catalog } : {}),
    catalogFile,
    stage,
    ...(rules !== undefined ? { rules } : {}),
    rulesFile,
    sources,
    scenes,
    parseDiagnostics,
    dataDiagnostics,
    locks,
    lockPaths,
  };
}
