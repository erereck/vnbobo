/**
 * Regras PURAS sobre os arquivos de um site VNbobo (D1, 17/10/2026): o que fica FORA do envio em cada alvo, o que o
 * `build.json` cita (a defesa do F7_DESENHO §10) e a leitura do `game/retained.json` (B1). Sem Node — candidato ao
 * `tsconfig.src.json` (pedido no CONTRACT).
 *
 * Caminhos do site: relativos à raiz, com `/`. O `build.json` (FORMATO §12) cita caminhos relativos a `game/`.
 */
import { BUILD_MANIFEST_FILE, ITCH_FONT_LICENSES_FILE, RETAINED_FILE } from './config.ts';
import type { ExcludedFile, SiteFile, TargetKind } from './types.ts';

/** Pastas que nunca fazem parte do site publicado (git do site, ligação local da Vercel). */
export const NEVER_PUBLISHED_DIRS = ['.git', '.vercel'] as const;

/** Arquivos do kit de publicação na raiz (o build grava; cada alvo decide). */
export const KIT_FILES = [
  '.nojekyll',
  '.github/workflows/deploy.yml',
  'vercel.json',
  '_headers',
  'PUBLICAR.md',
] as const;

/** Licenças das fontes (juntadas num arquivo só no pacote do itch.io — F7_DESENHO §8). */
export const FONT_LICENSE_RE = /^game\/fonts\/LICENSE[^/]*\.txt$/i;

const REASONS = {
  workflowBranch:
    'pasta de automação do GitHub (no modo "a partir de branch" não serve e exigiria a permissão Workflows)',
  workflowKept: 'fica o do repositório, sem mudança (o site publica pelo GitHub Actions)',
  guide: 'guia de publicação para quem publica à mão',
  vercelOnly: 'configuração que só a Vercel lê',
  githubOnly: 'arquivo que só o GitHub Pages usa',
  headersOff: 'cabeçalhos que esta hospedagem não lê',
  retainedList: 'lista dos pedaços da versão anterior (só serve num site que continua no ar)',
  retained: 'pedaço da versão anterior (só serve num site que continua no ar)',
  oldChunk: 'pedaço que o build.json atual não cita (versão anterior)',
  license: `licença de fonte (juntada em ${ITCH_FONT_LICENSES_FILE})`,
} as const;

export interface ExclusionOptions {
  /** GitHub Pages: `branch` (padrão) ou `workflow`. */
  readonly mode?: 'branch' | 'workflow';
  /** Caminhos do site citados pelo `build.json` ATUAL (`citedPaths`) — itch/.zip só levam os pedaços dele. */
  readonly currentCited?: ReadonlySet<string>;
  /** Caminhos do site listados no `game/retained.json` (`retainedPaths`). */
  readonly retained?: ReadonlySet<string>;
}

/** Por que `path` fica FORA do envio para `kind` (`null` = vai). */
export function exclusionReason(kind: TargetKind, path: string, options: ExclusionOptions = {}): string | null {
  const top = path.split('/')[0] ?? '';
  if ((NEVER_PUBLISHED_DIRS as readonly string[]).includes(top)) return 'pasta local';
  const isGithubDir = top === '.github';
  const packaged = kind === 'itch-zip' || kind === 'zip';
  if (packaged) {
    if (path === RETAINED_FILE) return REASONS.retainedList;
    if (options.retained?.has(path)) return REASONS.retained;
    if (options.currentCited && path.startsWith('game/chapters/') && !options.currentCited.has(path))
      return REASONS.oldChunk;
  }
  switch (kind) {
    case 'github-pages':
      if (isGithubDir) return options.mode === 'workflow' ? REASONS.workflowKept : REASONS.workflowBranch;
      if (path === 'PUBLICAR.md') return REASONS.guide;
      if (path === 'vercel.json') return REASONS.vercelOnly;
      return null;
    case 'cloudflare-workers':
      if (isGithubDir) return REASONS.workflowBranch;
      if (path === 'PUBLICAR.md') return REASONS.guide;
      if (path === 'vercel.json') return REASONS.vercelOnly;
      if (path === '.nojekyll' || path === 'CNAME') return REASONS.githubOnly;
      return null;
    case 'vercel':
      if (isGithubDir) return REASONS.workflowBranch;
      if (path === 'PUBLICAR.md') return REASONS.guide;
      if (path === '_headers') return REASONS.headersOff;
      if (path === '.nojekyll' || path === 'CNAME') return REASONS.githubOnly;
      return null;
    case 'itch-zip':
      if (isGithubDir) return REASONS.workflowBranch;
      if (path === 'PUBLICAR.md') return REASONS.guide;
      if (path === 'vercel.json') return REASONS.vercelOnly;
      if (path === '_headers') return REASONS.headersOff;
      if (path === '.nojekyll' || path === 'CNAME') return REASONS.githubOnly;
      if (FONT_LICENSE_RE.test(path)) return REASONS.license;
      return null;
    case 'zip':
      return null;
  }
}

/** Separa os arquivos que vão dos que ficam de fora (`excluded`, com o motivo). */
export function partitionForTarget<T extends SiteFile>(
  kind: TargetKind,
  files: readonly T[],
  options: ExclusionOptions = {},
): { readonly included: T[]; readonly excluded: ExcludedFile[] } {
  const included: T[] = [];
  const excluded: ExcludedFile[] = [];
  for (const f of files) {
    const reason = exclusionReason(kind, f.path, options);
    if (reason === null) included.push(f);
    else excluded.push({ path: f.path, reason });
  }
  return { included, excluded };
}

// ---------------------------------------------------------------------------------------------------------------------
// build.json e retained.json
// ---------------------------------------------------------------------------------------------------------------------

/** O mínimo do `BuildManifest` (FORMATO §12) que a publicação lê. */
export interface CitingManifest {
  readonly format: 'novelo-build/1';
  readonly images?: Readonly<Record<string, { readonly file?: unknown }>>;
  readonly media?: Readonly<Record<string, { readonly file?: unknown }>>;
  readonly fontsCss?: unknown;
  readonly sections?: Readonly<Record<string, readonly unknown[]>>;
  readonly tables?: Readonly<Record<string, unknown>>;
  readonly scripts?: Readonly<Record<string, unknown>>;
}

/** Lê um `build.json` do VNbobo (texto JSON). `null` = não é um manifesto do VNbobo. */
export function parseBuildManifest(text: string): CitingManifest | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) return null;
  return (json as { format?: unknown }).format === 'novelo-build/1' ? (json as CitingManifest) : null;
}

/** Caminho de `game/` seguro (sem `..`, sem barra invertida, sem começar por `/`). */
function gamePath(rel: unknown): string | null {
  if (typeof rel !== 'string' || !rel || rel.startsWith('/') || rel.includes('\\')) return null;
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return null;
  return `game/${rel}`;
}

/** Caminhos do SITE citados pelo `build.json` (imagens, mídia, `fonts.css`, pedaços, tabelas, scripts). */
export function citedPaths(manifest: CitingManifest): Set<string> {
  const out = new Set<string>();
  const add = (rel: unknown): void => {
    const p = gamePath(rel);
    if (p) out.add(p);
  };
  for (const f of Object.values(manifest.images ?? {})) add(f?.file);
  for (const f of Object.values(manifest.media ?? {})) add(f?.file);
  add(manifest.fontsCss);
  for (const list of Object.values(manifest.sections ?? {})) if (Array.isArray(list)) list.forEach(add);
  for (const t of Object.values(manifest.tables ?? {})) add(t);
  for (const s of Object.values(manifest.scripts ?? {})) add(s);
  return out;
}

/**
 * Caminhos do SITE listados no `game/retained.json` (B1). Formato ainda não fixado no FORMATO §12 — aceita
 * `{ "files": [...] }`, `{ "sections": { "<cap>/<seção>": [...] } }` ou uma lista, com caminhos relativos a `game/`
 * (como o `build.json`); `game/…` também vale. Lixo = lista vazia (nunca lança).
 */
export function retainedPaths(text: string | null): Set<string> {
  const out = new Set<string>();
  if (!text) return out;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return out;
  }
  const add = (rel: unknown): void => {
    if (typeof rel !== 'string') return;
    const p = gamePath(rel.startsWith('game/') ? rel.slice(5) : rel);
    if (p) out.add(p);
  };
  const walk = (v: unknown): void => {
    if (Array.isArray(v)) v.forEach((x) => (typeof x === 'string' ? add(x) : walk(x)));
    else if (typeof v === 'object' && v !== null) {
      const o = v as Record<string, unknown>;
      if (Array.isArray(o.files)) walk(o.files);
      if (o.sections && typeof o.sections === 'object') for (const l of Object.values(o.sections)) walk(l);
      if (typeof o.file === 'string') add(o.file);
    }
  };
  walk(json);
  return out;
}

/** O site parece um site VNbobo (tem o `build.json` na raiz de `game/`)? */
export function hasBuildManifest(paths: Iterable<string>): boolean {
  for (const p of paths) if (p === BUILD_MANIFEST_FILE) return true;
  return false;
}

/** Ordem de bytes (UTF-16, igual para os nomes ASCII do site) — a ordem de toda lista do plano. */
export function byPath(a: { readonly path: string }, b: { readonly path: string }): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}
