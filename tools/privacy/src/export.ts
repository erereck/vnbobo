/**
 * EXPORTAÇÃO PÚBLICA da engine (PLANO_F7 L1; F7_DESENHO §16): uma PASTA com a árvore permitida, pronta para o autor
 * criar um repositório NOVO com 1 commit (o histórico atual tem os perfis dos jogos — nunca é publicado). O agente não
 * faz `git` nenhum (só `git ls-files`, leitura).
 *
 *   node tools/privacy/src/export.ts [--out <pasta>] [--sem-pedidos] [--gate] [--com-local] [--sem-reuso]
 *
 * 1. Árvore candidata (versionados + novos não ignorados, menos os apagados) − exclusões (`EXPORT_EXCLUDE`: `local/`,
 *    perfis dos jogos, `nul`…) → copiada para `local/.cache/publicar-engine/<AAAA-MM-DD>/vnbobo/`.
 * 2. PEDIDOS do L1 (`tools/privacy/pedidos/*.patch`) aplicados na CÓPIA (o repositório não muda) — `--sem-pedidos`
 *    exporta a árvore crua; a pasta `pedidos/` não vai para a exportação.
 * 3. `THIRD_PARTY.md` gerado na raiz da cópia.
 * 4. `node_modules` NOVO, como o de um `npm ci` (nada é instalado nem baixado): os pacotes de TERCEIROS viram pastas
 *    REAIS cujos arquivos são LINKS FÍSICOS dos do `node_modules` do repositório (nenhum byte copiado; outro volume →
 *    cópia), e `@vnbobo/*` é junção para os pacotes EXPORTADOS (como o npm faz com os workspaces; as junções do
 *    repositório apontam para os pacotes originais e dariam verde falso). W16: até a W15 os terceiros eram JUNÇÕES —
 *    o `realpath` deles saía da cópia, e o que confere "de onde veio o arquivo" quebrava só na cópia (o empacotador
 *    de scripts da CLI recusava o `fflate` do `runtime/core`: "o kit importou fflate, que não é da engine"; o servidor
 *    do Vite trata o que está fora da raiz como fora da lista de serviço). Sanidade: `import.meta.resolve` de cada
 *    `@vnbobo/*` e o `realpath` de cada terceiro caem DENTRO da cópia. Montar os ~82 mil links leva ~2–3 min: o
 *    espelho de uma exportação anterior com o MESMO carimbo (`nodeModulesStamp`, o lockfile do npm) é MOVIDO para a
 *    nova (`takeMirror`; `--sem-reuso` monta do zero) — só existe um espelho por vez.
 * 5. Varredura da cópia (classes A/B + checklist) e, com `--gate`, o portão GLOBAL dentro dela (`npm run typecheck`,
 *    `npm test`, `npm run lint`), sem `local/` — os testes com dados reais pulam (contados). `--com-local` monta
 *    `local` como junção SOMENTE para conferir "com local/" (o critério (b) do L1) — nunca para publicar; com `--gate`,
 *    o `npm test` INTEIRO roda de novo com ele (item 8 do checklist: as duas rodadas). Até 10 arquivos que falham
 *    rodam de novo, uma vez, cada um sozinho (`runGate`); no fim, o que mudou no repositório DURANTE a exportação
 *    (`treeDrift`: outras tarefas editando) vira nota no veredito.
 *
 * Saída: `<pasta>/../export.json` (resumo, com o veredito "pronta"/"não pronta" e os passos do autor),
 * `<pasta>/../relatorio.md` (o mesmo, para ler) e os relatórios da varredura em `local/.cache/privacy/`.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  codeLabel,
  evaluateChecklist,
  type Checklist,
  type GateRun,
  type StarvedRun,
  type VitestCounts,
} from './checklist.ts';
import { EXPORT_EXCLUDE, PRIVACY_PATHS } from './config.ts';
import { cleanupDistributed, distributedStamps, distributedTargets, stampLabel, staleStamps } from './distributed.ts';
import { applyPatchToDir } from './patch.ts';
import { catalogAfterMove, readDeleteList } from './pedidos.ts';
import { writeReport } from './report.ts';
import { scanTarget, type ScanResult } from './scan.ts';
import { dirTarget, treeTarget } from './sources.ts';
import { writeThirdParty } from './third-party.ts';

export interface ExportOptions {
  root: string;
  /** Pasta da cópia (padrão `local/.cache/publicar-engine/<data>/vnbobo`). */
  out?: string;
  /** Aplica os pedidos do L1 na cópia (padrão: sim). */
  pedidos?: boolean;
  /** Reaproveita o espelho dos terceiros de uma exportação anterior com o mesmo carimbo (padrão: sim; `--sem-reuso`). */
  reuse?: boolean;
  log?: (m: string) => void;
}

export interface ExportResult {
  out: string;
  files: number;
  bytes: number;
  excluded: string[];
  /** Listados mas apagados por outro agente antes da cópia (a árvore de trabalho está viva). */
  vanished: string[];
  pedidos: { file: string; changed: { path: string; action: string }[]; failed: { path: string; error: string }[] }[];
  workspaces: { name: string; dir: string }[];
  /** Junções da cópia: os `@vnbobo/*` (+ links que já eram links no `node_modules` do repositório). */
  junctions: number;
  /** O `node_modules` da cópia: terceiros em pastas reais com links físicos (W16). */
  nodeModules: NodeModulesMount;
  /** `import.meta.resolve` de cada `@vnbobo/*` a partir da cópia → dentro dela? */
  resolveCheck: { name: string; inside: boolean; url: string }[];
  /** Terceiros cujo `realpath` cai FORA da cópia (deveria ser nenhum). */
  outsideThirdParty: string[];
  /** Tempos (ms): limpeza da exportação anterior, cópia da árvore (com pedidos e `THIRD_PARTY.md`), `node_modules`. */
  phases: { clean: number; copy: number; nodeModules: number };
  /** Quando a cópia da árvore começou (o "retrato" que o portão confere). */
  copyStartedAt: string;
  /**
   * Data e tamanho de cada arquivo copiado, lidos ANTES da cópia (`treeDrift` acha o que mudou no repositório durante
   * a exportação). Fica fora do `export.json`.
   */
  snapshot: Map<string, SourceStamp>;
  ms: number;
}

/** Retrato de um arquivo do repositório no momento da cópia. */
export interface SourceStamp {
  mtimeMs: number;
  size: number;
}

/** O que mudou no repositório depois da cópia (a árvore de trabalho é VIVA: outras tarefas editando ao mesmo tempo). */
export interface TreeDrift {
  changed: string[];
  added: string[];
  removed: string[];
}

/** O que a exportação NÃO leva: `EXPORT_EXCLUDE` e a pasta dos pedidos do L1. */
export const exportExclude = (): string[] => [...EXPORT_EXCLUDE, `${PRIVACY_PATHS.pedidos}/**`];

/**
 * W16: arquivos da árvore candidata que mudaram (data ou tamanho), apareceram ou sumiram no repositório DEPOIS do
 * retrato da cópia. Medido em 22/10 (19h24): a cópia pegou um arquivo de outra tarefa no meio da edição (formatado por
 * ela 1 min depois) e o `lint` da cópia ficou vermelho — no repositório, verde. Diz ao autor que o resultado vale para o
 * retrato, não para o repositório de agora.
 */
export function treeDrift(
  root: string,
  snapshot: ReadonlyMap<string, SourceStamp>,
  exclude: readonly string[] = exportExclude(),
): TreeDrift {
  const drift: TreeDrift = { changed: [], added: [], removed: [] };
  const seen = new Set<string>();
  for (const f of treeTarget(root, exclude).files) {
    seen.add(f.path);
    const was = snapshot.get(f.path);
    if (!was) {
      drift.added.push(f.path);
      continue;
    }
    try {
      const st = statSync(join(root, f.path));
      if (st.mtimeMs !== was.mtimeMs || st.size !== was.size) drift.changed.push(f.path);
    } catch {
      drift.removed.push(f.path); // listado e apagado logo em seguida
    }
  }
  for (const p of snapshot.keys()) if (!seen.has(p)) drift.removed.push(p);
  return drift;
}

/** Quantos arquivos mudaram e alguns deles, numa frase. */
export function driftLabel(d: TreeDrift, max = 5): string {
  const all = [...d.changed, ...d.added, ...d.removed];
  const parts = [
    d.changed.length ? `${d.changed.length} mudaram` : '',
    d.added.length ? `${d.added.length} novos` : '',
    d.removed.length ? `${d.removed.length} apagados` : '',
  ].filter(Boolean);
  return `${parts.join(', ')} — ${all.slice(0, max).join(', ')}${all.length > max ? ', …' : ''}`;
}

const toPosix = (p: string): string => p.split(sep).join('/');

/**
 * Remove uma pasta SEM seguir junções (uma junção é desfeita, nunca esvaziada). Os LINKS FÍSICOS do `node_modules` da
 * cópia saem como arquivos comuns: o arquivo do repositório continua (só perde um nome). O tipo vem da própria
 * listagem (`Dirent`: no Windows, ponto de nova análise = link) — sem um `lstat` por arquivo (82 mil no
 * `node_modules`).
 */
export function removeTree(dir: string): void {
  if (!existsSync(dir)) return;
  if (lstatSync(dir).isSymbolicLink()) {
    unlinkSync(dir);
    return;
  }
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isSymbolicLink()) {
        unlinkSync(p);
        continue;
      }
      if (e.isDirectory()) walk(p);
    }
  };
  walk(dir);
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
}

/**
 * Marcador gravado por TODA exportação (dentro do `node_modules` da cópia: nunca é copiado para o repositório público,
 * que ignora `node_modules/`). Só uma pasta com ele pode ser esvaziada por uma exportação nova. W19 (rename): o nome e o
 * formato continuam os de antes — as cópias já exportadas têm este marcador.
 */
export const EXPORT_MARKER = 'node_modules/.novelo-export.json';
const MARKER_FORMAT = 'novelo-export/1';

/**
 * A pasta PÚBLICA (o repositório da engine) que os passos sugerem: `Documentos\vnbobo-publico`; W19 (rename): sem ela
 * e com a de antes (`Documentos\novelo-publico`, onde o `.git` público já está), a de antes.
 */
export function defaultPublicDir(home: string = homedir(), exists: (p: string) => boolean = existsSync): string {
  const now = join(home, 'Documents', 'vnbobo-publico');
  const before = join(home, 'Documents', 'novelo-publico');
  return !exists(now) && exists(before) ? before : now;
}

/** Caminho canônico para comparar: o ancestral que existe passa pelo `realpath` (junções), e sem caixa no Windows. */
function canonical(p: string): string {
  let head = resolve(p);
  const tail: string[] = [];
  while (!existsSync(head)) {
    const up = dirname(head);
    if (up === head) break;
    tail.unshift(head.slice(up.length).replace(/^[\\/]+/, ''));
    head = up;
  }
  const real = existsSync(head) ? realpathSync.native(head) : head;
  const full = tail.length ? join(real, ...tail) : real;
  return process.platform === 'win32' ? full.toLowerCase() : full;
}

/** `child` está DENTRO de `parent` (ou é ela, com `orSame`)? Os dois canônicos. */
function isInside(child: string, parent: string, orSame = false): boolean {
  if (child === parent) return orSame;
  return child.startsWith(parent.endsWith(sep) ? parent : `${parent}${sep}`);
}

/** Pastas dos jogos originais (somente leitura) segundo o catálogo: a pasta de cada fonte e a `Data/`. */
function originalsDirs(root: string): string[] {
  const file = resolve(root, PRIVACY_PATHS.catalog);
  if (!existsSync(file)) return [];
  try {
    const catalog = JSON.parse(readFileSync(file, 'utf8')) as Record<
      string,
      { dataDir?: unknown; sources?: { file?: unknown }[] } | null
    >;
    const out: string[] = [];
    for (const [id, g] of Object.entries(catalog)) {
      if (id.startsWith('$') || !g || typeof g !== 'object') continue;
      if (typeof g.dataDir === 'string') out.push(g.dataDir);
      for (const s of g.sources ?? []) if (typeof s?.file === 'string') out.push(dirname(s.file));
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Recusa (com o motivo) uma pasta de saída perigosa — NADA é apagado antes desta conferência:
 * - o repositório, uma pasta ACIMA dele ou uma pasta dele fora de `local/.cache/` (a cópia apagaria código, `.git`
 *   ou o `local/` privado);
 * - a pasta de um jogo original ou a `Data/` (somente leitura);
 * - um arquivo; uma pasta com `.git` (o repositório público: exporte para uma pasta nova e copie);
 * - uma pasta NÃO vazia sem o marcador de uma exportação anterior (`EXPORT_MARKER`).
 */
export function checkExportOut(root: string, out: string): void {
  const r = canonical(root);
  const o = canonical(out);
  const where = `--out ${out}`;
  if (o === r || isInside(r, o))
    throw new Error(`${where}: é o repositório ou uma pasta acima dele — a exportação apagaria o repositório`);
  if (isInside(o, r) && !isInside(o, canonical(join(root, 'local', '.cache'))))
    throw new Error(
      `${where}: dentro do repositório, a exportação só vai para local/.cache/ (padrão: ${PRIVACY_PATHS.exports}/<data>/vnbobo)`,
    );
  for (const d of originalsDirs(root))
    if (isInside(o, canonical(d), true) || isInside(canonical(d), o))
      throw new Error(`${where}: é (ou contém) a pasta de um jogo original — somente leitura`);
  if (!existsSync(out)) return;
  if (!lstatSync(out).isDirectory()) throw new Error(`${where}: é um arquivo, não uma pasta`);
  const entries = readdirSync(out);
  if (entries.length === 0) return;
  if (entries.includes('.git'))
    throw new Error(
      `${where}: a pasta tem .git (é um repositório) — exporte para uma pasta NOVA e copie os arquivos para lá (docs/PUBLICAR_ENGINE.md §7)`,
    );
  const marker = join(out, EXPORT_MARKER);
  let ok = false;
  try {
    ok = (JSON.parse(readFileSync(marker, 'utf8')) as { format?: unknown }).format === MARKER_FORMAT;
  } catch {
    ok = false;
  }
  if (!ok)
    throw new Error(
      `${where}: a pasta não está vazia e não é de uma exportação anterior (sem ${EXPORT_MARKER}) — nada foi apagado`,
    );
}

/** Confere a saída (`checkExportOut`), esvazia a exportação anterior (sem seguir junções) e grava o marcador. */
export function prepareExportOut(root: string, out: string): void {
  checkExportOut(root, out);
  removeTree(out);
  writeMarker(out, { format: MARKER_FORMAT, tool: '@vnbobo/privacy', at: new Date().toISOString() });
}

/**
 * O espelho dos terceiros no marcador: gravado só DEPOIS de montado inteiro (`complete`). As contagens são SÓ do
 * `node_modules/` da raiz (`scope: 'raiz'`) — o que o reuso move; os `node_modules` aninhados dos pacotes são montados
 * de novo a cada exportação e somados à parte. Registro sem `scope` (os primeiros da W16) somava os aninhados e, a cada
 * reuso, de novo (660 → 661 → …): não é reaproveitado (monta do zero e grava um registro novo).
 */
export interface MirrorRecord {
  stamp: string;
  complete: true;
  scope: 'raiz';
  packages: number;
  linked: number;
  copied: number;
  at: string;
}

interface Marker {
  format: string;
  tool?: string;
  at?: string;
  /** O espelho dos terceiros desta cópia — ou para onde ele foi movido (reuso). */
  nodeModules?: MirrorRecord | { movedTo: string; at: string };
}

function writeMarker(out: string, m: Marker): void {
  mkdirSync(join(out, dirname(EXPORT_MARKER)), { recursive: true });
  writeFileSync(join(out, EXPORT_MARKER), `${JSON.stringify(m, null, 1)}\n`);
}

function readMarkerFile(file: string): Marker | null {
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as Marker;
    return m.format === MARKER_FORMAT ? m : null;
  } catch {
    return null;
  }
}

/** Grava no marcador da cópia o espelho montado (o que permite reaproveitá-lo na próxima exportação). */
export function recordMirror(out: string, stamp: string, nm: NodeModulesMount): void {
  const m = readMarkerFile(join(out, EXPORT_MARKER)) ?? { format: MARKER_FORMAT, tool: '@vnbobo/privacy' };
  const mirror: MirrorRecord = { stamp, complete: true, scope: 'raiz', ...nm.rootMirror, at: new Date().toISOString() };
  writeMarker(out, { ...m, nodeModules: mirror });
}

/**
 * Carimbo do `node_modules` do repositório: o sha256 do lockfile escondido do npm (`node_modules/.package-lock.json`,
 * reescrito a cada `npm install`/`npm ci`) — sem ele, o do `package-lock.json`. `null` = sem `node_modules`.
 */
export function nodeModulesStamp(root: string): string | null {
  if (!existsSync(join(root, 'node_modules'))) return null;
  for (const f of ['node_modules/.package-lock.json', 'package-lock.json']) {
    const p = join(root, f);
    if (existsSync(p)) return `${f}#${createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16)}`;
  }
  return null;
}

/** Prefixo da pasta temporária do espelho em trânsito (ao lado da saída). */
const MIRROR_TMP = '.node_modules-reuso-';

/**
 * REUSO do espelho dos terceiros (W16): montar os ~82 mil links físicos leva ~2–3 min e apagá-los outro tanto. Um
 * espelho COMPLETO com o MESMO carimbo (`nodeModulesStamp`) — na própria saída (exportar de novo no mesmo dia), noutra
 * exportação de `PRIVACY_PATHS.exports` (a de outro dia) ou uma pasta em trânsito que sobrou de uma exportação
 * interrompida — é MOVIDO (renomear: instantâneo, mesmo volume) para uma pasta temporária ao lado da saída. A cópia de
 * onde ele saiu fica com o marcador (sem espelho: reconhecível, nunca reaproveitada de novo). Assim só existe UM
 * espelho por vez, sempre na exportação mais nova. Chame DEPOIS de `checkExportOut` aprovar a saída.
 */
export function takeMirror(
  root: string,
  out: string,
  stamp: string,
): { dir: string; from: string; record: MirrorRecord } | null {
  const target = canonical(out);
  const parent = dirname(out);
  type Cand = { nm: string; owner: string | null; marker: Marker; same: boolean };
  const cands: Cand[] = [];
  const add = (nm: string, owner: string | null, markerFile: string): void => {
    const marker = readMarkerFile(markerFile);
    if (marker) cands.push({ nm, owner, marker, same: owner !== null && canonical(owner) === target });
  };
  const exportsDir = resolve(root, PRIVACY_PATHS.exports);
  const owners = [out];
  if (existsSync(exportsDir))
    for (const d of readdirSync(exportsDir))
      // W19 (rename): as exportações de antes de 24/10/2026 ficaram em `<data>/novelo` — o node_modules delas ainda serve
      for (const name of ['vnbobo', 'novelo']) {
        const c = join(exportsDir, d, name);
        if (canonical(c) !== target) owners.push(c);
      }
  for (const o of owners) add(join(o, 'node_modules'), o, join(o, EXPORT_MARKER));
  // em trânsito (exportação interrompida entre mover e devolver): ao lado da saída e ao lado das exportações
  for (const dir of new Set([parent, ...owners.map((o) => dirname(o))]))
    if (existsSync(dir))
      for (const e of readdirSync(dir))
        if (e.startsWith(MIRROR_TMP)) add(join(dir, e), null, join(dir, e, basename(EXPORT_MARKER)));
  const usable = cands
    .flatMap((c) => {
      const nm = c.marker.nodeModules;
      return nm !== undefined && 'stamp' in nm && nm.stamp === stamp && nm.complete === true && nm.scope === 'raiz'
        ? [{ ...c, record: nm }]
        : [];
    })
    .sort((a, b) => Number(b.same) - Number(a.same) || String(b.marker.at).localeCompare(String(a.marker.at)));
  for (const c of usable) {
    const tmp = join(parent, `${MIRROR_TMP}${process.pid}-${Date.now()}`);
    try {
      mkdirSync(parent, { recursive: true });
      renameSync(c.nm, tmp);
    } catch {
      continue; // outro volume, pasta em uso: tenta o próximo (ou monta do zero)
    }
    if (c.owner)
      writeMarker(c.owner, {
        ...c.marker,
        nodeModules: { movedTo: toPosix(relative(root, out)), at: new Date().toISOString() },
      });
    return { dir: tmp, from: c.owner ?? c.nm, record: c.record };
  }
  return null;
}

/** Junção de pasta (Windows) / link simbólico (outros). */
function link(target: string, at: string): void {
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');
}

/** Pacotes do workspace exportado (`packages/*`, `tools/*` com `package.json`). */
function workspaces(dir: string): { name: string; dir: string }[] {
  const out: { name: string; dir: string }[] = [];
  for (const group of ['packages', 'tools']) {
    const g = join(dir, group);
    if (!existsSync(g)) continue;
    for (const p of readdirSync(g)) {
      const pj = join(g, p, 'package.json');
      if (!existsSync(pj)) continue;
      const name = (JSON.parse(readFileSync(pj, 'utf8')) as { name?: string }).name;
      if (name) out.push({ name, dir: join(g, p) });
    }
  }
  return out;
}

/** O `node_modules` montado na cópia (`mountNodeModules`). */
export interface NodeModulesMount {
  /** Junções `@vnbobo/*` → os pacotes da CÓPIA (como o npm faz com os workspaces). */
  junctions: number;
  /** Pacotes de terceiros espelhados como pastas REAIS (os aninhados dos pacotes incluídos). */
  packages: number;
  /** Arquivos dos terceiros por LINK FÍSICO (nenhum byte copiado). */
  linked: number;
  /** Arquivos copiados porque o link físico não deu (outro volume, limite de links do arquivo). */
  copied: number;
  /** Links que já eram links no `node_modules` do repositório (fora os `@vnbobo/*`): viram junção para o destino real. */
  keptLinks: string[];
  /** O espelho dos terceiros veio de outra exportação (mesmo carimbo) em vez de ser montado: de onde. */
  reusedFrom?: string;
  /** Só o `node_modules/` da raiz (o que o marcador registra e o reuso move); o total acima soma os aninhados. */
  rootMirror: { packages: number; linked: number; copied: number };
  ms: number;
}

/** Erros do `link` em que a CÓPIA do arquivo resolve (outro volume, sistema de arquivos sem link físico, limite). */
const LINK_FALLBACK = new Set(['EXDEV', 'EPERM', 'EMLINK', 'ENOTSUP', 'ENOSYS']);
/** Entradas do `node_modules` que não entram na cópia: os `@vnbobo/*` (junções próprias) e os caches. */
const NODE_MODULES_SKIP = new Set(['@vnbobo', '.vite', '.vite-temp', '.cache', '.package-lock.json']);

/**
 * `node_modules` NOVO na cópia, como o de um `npm ci`: os TERCEIROS viram pastas reais com os arquivos por LINK FÍSICO
 * dos do repositório (o `realpath` de todo arquivo fica DENTRO da cópia — com junção ele caía no repositório e a
 * confinação do empacotador de scripts da CLI recusava o `fflate` do `runtime/core`; W16); `@vnbobo/*` → junção para
 * os pacotes EXPORTADOS. Também os `node_modules` aninhados dos pacotes (ex. `packages/editor/node_modules/@vitejs`),
 * menos os caches do Vite. Nada é instalado nem baixado. O que um teste ESCREVE num arquivo existente do
 * `node_modules` da cópia chega ao do repositório (mesmo arquivo) — como antes pela junção; arquivo NOVO fica na cópia.
 */
export function mountNodeModules(
  root: string,
  out: string,
  ws: readonly { name: string; dir: string }[],
  opts: { reuse?: { dir: string; from: string; record?: MirrorRecord } } = {},
): NodeModulesMount {
  const t0 = performance.now();
  const st: NodeModulesMount = {
    junctions: 0,
    packages: 0,
    linked: 0,
    copied: 0,
    keptLinks: [],
    rootMirror: { packages: 0, linked: 0, copied: 0 },
    ms: 0,
  };
  const keepLink = (src: string, dst: string): void => {
    link(realpathSync(src), dst);
    st.keptLinks.push(toPosix(relative(root, src)));
  };
  const file = (src: string, dst: string): void => {
    try {
      linkSync(src, dst);
      st.linked++;
    } catch (e) {
      if (!LINK_FALLBACK.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      copyFileSync(src, dst);
      st.copied++;
    }
  };
  const tree = (src: string, dst: string): void => {
    mkdirSync(dst, { recursive: true });
    for (const e of readdirSync(src, { withFileTypes: true })) {
      const s = join(src, e.name);
      const d = join(dst, e.name);
      if (e.isSymbolicLink()) keepLink(s, d);
      else if (e.isDirectory()) tree(s, d);
      else if (e.isFile()) file(s, d);
    }
  };
  const pkg = (src: string, dst: string, isLink: boolean): void => {
    if (isLink) keepLink(src, dst);
    else {
      tree(src, dst);
      // `.bin` (os atalhos de comando) e outras pastas com ponto não são pacotes
      if (!basename(src).startsWith('.')) st.packages++;
    }
  };
  const mirror = (srcNm: string, dstNm: string): void => {
    if (!existsSync(srcNm)) return;
    mkdirSync(dstNm, { recursive: true });
    for (const e of readdirSync(srcNm, { withFileTypes: true })) {
      if (NODE_MODULES_SKIP.has(e.name)) continue;
      const src = join(srcNm, e.name);
      const dst = join(dstNm, e.name);
      if (e.name.startsWith('@') && e.isDirectory()) {
        mkdirSync(dst, { recursive: true });
        for (const s of readdirSync(src, { withFileTypes: true }))
          if (s.isDirectory() || s.isSymbolicLink()) pkg(join(src, s.name), join(dst, s.name), s.isSymbolicLink());
      } else if (e.isDirectory() || e.isSymbolicLink()) pkg(src, dst, e.isSymbolicLink());
      else if (e.isFile()) file(src, dst);
    }
  };
  if (opts.reuse) {
    // o espelho de uma exportação anterior (mesmo carimbo — `takeMirror`): as entradas voltam por RENOMEAR; as junções
    // `@vnbobo/*` antigas, os caches que os testes criaram e o marcador antigo saem
    const nm = join(out, 'node_modules');
    mkdirSync(nm, { recursive: true });
    for (const e of readdirSync(opts.reuse.dir, { withFileTypes: true })) {
      const s = join(opts.reuse.dir, e.name);
      if (e.name === basename(EXPORT_MARKER) || NODE_MODULES_SKIP.has(e.name)) {
        if (e.isDirectory() || e.isSymbolicLink()) removeTree(s);
        else rmSync(s, { force: true });
        continue;
      }
      renameSync(s, join(nm, e.name));
    }
    rmdirSync(opts.reuse.dir);
    st.reusedFrom = toPosix(relative(root, opts.reuse.from));
    if (opts.reuse.record) {
      st.packages = opts.reuse.record.packages;
      st.linked = opts.reuse.record.linked;
      st.copied = opts.reuse.record.copied;
    }
  } else mirror(join(root, 'node_modules'), join(out, 'node_modules'));
  st.rootMirror = { packages: st.packages, linked: st.linked, copied: st.copied };
  for (const w of ws) {
    link(w.dir, join(out, 'node_modules', ...w.name.split('/')));
    st.junctions++;
    const rel = relative(out, w.dir);
    mirror(join(root, rel, 'node_modules'), join(w.dir, 'node_modules'));
  }
  st.ms = Math.round(performance.now() - t0);
  return st;
}

/**
 * Terceiros do `node_modules` da cópia cujo `realpath` cai FORA dela (deveria ser nenhum: junção para o repositório
 * faria a CLI recusar o que o kit importa). Confere o 1º nível e os pacotes de cada escopo, menos `@vnbobo`.
 */
export function thirdPartyOutside(out: string): string[] {
  const nm = join(out, 'node_modules');
  if (!existsSync(nm)) return [];
  const base = canonical(out);
  const bad: string[] = [];
  const check = (p: string): void => {
    if (!isInside(canonical(p), base)) bad.push(toPosix(relative(nm, p)));
  };
  for (const e of readdirSync(nm, { withFileTypes: true })) {
    if (NODE_MODULES_SKIP.has(e.name)) continue;
    const p = join(nm, e.name);
    if (e.name.startsWith('@') && e.isDirectory()) for (const s of readdirSync(p)) check(join(p, s));
    else if (e.isDirectory() || e.isSymbolicLink()) check(p);
  }
  return bad;
}

/**
 * `import.meta.resolve('<pacote>')` a partir de um arquivo na raiz da cópia. Pacote sem entrada `.` (o editor é um
 * app, não uma biblioteca) não resolve pelo nome: vale o `realpath` da junção `node_modules/<pacote>`.
 */
export function resolveCheck(out: string, names: readonly string[]): ExportResult['resolveCheck'] {
  const probe = join(out, '.l1-resolve-check.mjs');
  writeFileSync(
    probe,
    `const names = ${JSON.stringify(names)};\nconsole.log(JSON.stringify(names.map((n) => { try { return [n, import.meta.resolve(n)]; } catch (e) { return [n, 'ERRO ' + e.message]; } })));\n`,
  );
  try {
    const raw = execFileSync(process.execPath, [probe], { cwd: out, encoding: 'utf8' });
    const outUrl = pathToFileURL(out).href.toLowerCase();
    const outReal = realpathSync(out).toLowerCase();
    return (JSON.parse(raw) as [string, string][]).map(([name, url]) => {
      if (!url.startsWith('ERRO ')) return { name, url, inside: url.toLowerCase().startsWith(outUrl) };
      const link = join(out, 'node_modules', ...name.split('/'));
      const real = existsSync(link) ? realpathSync(link) : '';
      return {
        name,
        url: `sem entrada "." — junção → ${real || '(ausente)'}`,
        inside: real.toLowerCase().startsWith(outReal),
      };
    });
  } finally {
    rmSync(probe, { force: true });
  }
}

/** Monta a cópia exportada (passos 1–4). */
export function exportTree(opts: ExportOptions): ExportResult {
  const t0 = performance.now();
  const root = opts.root;
  const log = opts.log ?? ((): void => {});
  const out = opts.out ?? resolve(root, PRIVACY_PATHS.exports, new Date().toISOString().slice(0, 10), 'vnbobo');
  // a guarda vale para o padrão E para --out: nada é movido nem apagado sem o marcador de uma exportação anterior
  checkExportOut(root, out);
  const stamp = nodeModulesStamp(root);
  const reuse = opts.reuse !== false && stamp ? takeMirror(root, out, stamp) : null;
  if (reuse)
    log(`node_modules: o espelho de ${toPosix(relative(root, reuse.from))} (mesmo carimbo) será reaproveitado`);
  const hadPrevious = existsSync(out) && readdirSync(out).length > 0;
  prepareExportOut(root, out);
  const cleanMs = Math.round(performance.now() - t0);
  if (hadPrevious) log(`exportação anterior na mesma pasta apagada em ${Math.round(cleanMs / 1000)} s`);
  const applyPedidos = opts.pedidos !== false;
  const exclude = exportExclude();
  const tree = treeTarget(root, exclude);
  let bytes = 0;
  let files = 0;
  const vanished: string[] = [];
  const snapshot = new Map<string, SourceStamp>();
  const copyStartedAt = new Date().toISOString();
  for (const f of tree.files) {
    const src = join(root, f.path);
    const dst = join(out, f.path);
    mkdirSync(dirname(dst), { recursive: true });
    try {
      // o retrato ANTES de copiar: uma edição durante ou depois da cópia muda a data e aparece em `treeDrift`
      const st = statSync(src);
      cpSync(src, dst);
      snapshot.set(f.path, { mtimeMs: st.mtimeMs, size: st.size });
    } catch (e) {
      // outro agente apagou/renomeou o arquivo entre a lista e a cópia (árvore de trabalho viva): fica registrado
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      vanished.push(f.path);
      continue;
    }
    bytes += f.size;
    files++;
  }
  log(
    `copiados ${files} arquivos (${Math.round(bytes / 1024)} KiB); excluídos ${tree.excluded.length}${vanished.length ? `; sumiram durante a cópia ${vanished.length}` : ''}`,
  );
  const pedidos: ExportResult['pedidos'] = [];
  const pedidosDir = resolve(root, PRIVACY_PATHS.pedidos);
  if (applyPedidos && existsSync(pedidosDir)) {
    for (const f of readdirSync(pedidosDir)
      .filter((x) => x.endsWith('.patch'))
      .sort()) {
      const r = applyPatchToDir(out, readFileSync(join(pedidosDir, f), 'utf8'), f, { perFile: true });
      // a lista `.apagar` (arquivos que saem — ex. os perfis dos jogos, já fora pela exclusão)
      for (const p of readDeleteList(join(pedidosDir, f.replace(/\.patch$/, '.apagar')))) {
        const file = join(out, p);
        if (existsSync(file)) rmSync(file);
        r.files.push({ path: p, action: 'apagado' });
      }
      pedidos.push({ file: f, changed: r.files, failed: r.failed });
      log(
        `pedido ${f}: ${r.files.length} arquivo(s)${r.failed.length ? `; NÃO APLICOU em ${r.failed.map((x) => x.path).join(', ')}` : ''}`,
      );
    }
  }
  writeThirdParty(root, join(out, 'THIRD_PARTY.md'));
  const copyMs = Math.round(performance.now() - t0) - cleanMs;
  const ws = workspaces(out);
  if (!reuse) log('node_modules da cópia: terceiros por links físicos (nada instalado nem baixado)…');
  const nm = mountNodeModules(root, out, ws, reuse ? { reuse } : {});
  if (stamp) recordMirror(out, stamp, nm);
  log(
    `node_modules: ${nm.packages} pacotes de terceiros (${nm.linked} arquivos por link físico${nm.copied ? `, ${nm.copied} copiados` : ''}${nm.reusedFrom ? `; espelho REAPROVEITADO de ${nm.reusedFrom}` : ''}), ${nm.junctions} junções @vnbobo/* em ${Math.round(nm.ms / 1000)} s`,
  );
  const check = resolveCheck(
    out,
    ws.map((w) => w.name),
  );
  return {
    out,
    files,
    bytes,
    excluded: tree.excluded,
    vanished,
    pedidos,
    workspaces: ws.map((w) => ({ name: w.name, dir: toPosix(relative(out, w.dir)) })),
    junctions: nm.junctions + nm.keptLinks.length,
    nodeModules: nm,
    resolveCheck: check,
    outsideThirdParty: thirdPartyOutside(out),
    phases: { clean: cleanMs, copy: copyMs, nodeModules: nm.ms },
    copyStartedAt,
    snapshot,
    ms: Math.round(performance.now() - t0),
  };
}

/** Uma rodada de um comando do portão: código de saída, tempo e a saída inteira (também gravada no log). */
interface RawRun {
  code: number;
  ms: number;
  output: string;
}

const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * NTSTATUS 0xC0000142 (`STATUS_DLL_INIT_FAILED`) como código de saída: o Windows CRIOU o processo mas não conseguiu
 * inicializá-lo — a máquina sem memória/heap de desktop para mais um processo. Medido na W16 (22/10, 10h54, quatro
 * tarefas em paralelo na máquina): os workers do Vitest na cópia morreram "during starting state" (426 erros não
 * tratados; só 22 de ~430 arquivos rodaram — os 3 da CLI que "falharam" morreram ao lançar o `node`/`vite` deles) e o
 * `npm run lint` seguinte morreu em 35 ms com esse código. Não é falha de teste nem da cópia.
 */
export const WIN_DLL_INIT_FAILED = 0xc0000142;

/**
 * A rodada morreu porque a MÁQUINA não iniciou processos (não é falha de teste): `WIN_DLL_INIT_FAILED` no código de
 * saída do comando ou de um worker/filho que ele lançou (com ou sem sinal), ou um `spawn` sem recursos (EAGAIN/ENOMEM).
 */
export function isStarved(code: number, output: string): boolean {
  if (code === 0) return false;
  if (code === WIN_DLL_INIT_FAILED || code === WIN_DLL_INIT_FAILED - 2 ** 32) return true;
  const clean = output.replace(ANSI, '');
  return /\b(?:3221225794|-1073741502)\b/.test(clean) || /\bspawn\b[^\n]*\b(?:EAGAIN|ENOMEM)\b/.test(clean);
}

/**
 * Erros NÃO tratados de uma rodada do Vitest (`Errors  N errors` no resumo: worker que morreu, exceção fora de teste).
 * Numa rodada verde é 0; com eles, as contagens não dizem quantos arquivos rodaram de fato.
 */
export function parseVitestErrors(output: string): number {
  const clean = output.replace(ANSI, '');
  return Number([...clean.matchAll(/^\s*Errors\s+(\d+) errors?\b/gm)].at(-1)?.[1] ?? 0);
}

/** Quantas vezes um passo que morreu por falta de recursos da máquina (`isStarved`) roda de novo INTEIRO. */
export const GATE_STARVED_RETRIES = 2;
/** Espera antes de cada uma (a máquina disputada se recompõe; medido: o `lint` morreu ~1 min depois do `test`). */
export const GATE_STARVED_WAIT_MS = 60_000;

/** Ajustes do portão (os testes encurtam a espera). */
export interface GateOptions {
  starvedRetries?: number;
  starvedWaitMs?: number;
}

/**
 * Roda (`run`) e, enquanto a rodada morrer por falta de recursos da máquina (`isStarved`), espera e roda de novo
 * INTEIRA, até `starvedRetries` vezes. O log de cada rodada perdida fica ao lado (`…-sem-recursos-N.log`).
 */
async function untilStarted<T extends RawRun>(
  what: string,
  logFile: string,
  run: () => Promise<T>,
  log: (m: string) => void,
  opts: GateOptions,
): Promise<{ run: T; starved: StarvedRun[] }> {
  const retries = opts.starvedRetries ?? GATE_STARVED_RETRIES;
  const wait = opts.starvedWaitMs ?? GATE_STARVED_WAIT_MS;
  const starved: StarvedRun[] = [];
  let r = await run();
  while (isStarved(r.code, r.output) && starved.length < retries) {
    const kept = logFile.replace(/\.log$/, `-sem-recursos-${starved.length + 1}.log`);
    if (existsSync(logFile)) renameSync(logFile, kept);
    starved.push({ code: r.code, ms: r.ms, log: basename(kept) });
    log(
      `${what}: rodada perdida, a máquina não iniciou processos (saída ${codeLabel(r.code)}) — não é falha de teste; esperando ${Math.round(wait / 1000)} s e rodando de novo INTEIRO (${starved.length}/${retries})`,
    );
    await new Promise((done) => setTimeout(done, wait));
    r = await run();
  }
  return { run: r, starved };
}

/** Roda um comando npm na cópia, guardando a saída num arquivo. */
function runNpm(cwd: string, script: string, logFile: string): Promise<RawRun> {
  return new Promise((done) => {
    const t0 = performance.now();
    // `script` é um dos nomes fixos do portão (typecheck/test/lint): a linha inteira vai para o shell, sem argumentos
    const child = spawn(`npm run ${script}`, { cwd, shell: true, env: { ...process.env, FORCE_COLOR: '0' } });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('close', (code) => {
      writeFileSync(logFile, output);
      done({ code: code ?? 1, ms: Math.round(performance.now() - t0), output });
    });
  });
}

/** Contagens do Vitest ("Tests  N passed | M skipped (T)"). */
export function parseVitestCounts(output: string): GateRun['tests'] {
  const clean = output.replace(ANSI, '');
  const line = [...clean.matchAll(/^\s*Tests\s+(.+)$/gm)].at(-1)?.[1] ?? '';
  const files = [...clean.matchAll(/^\s*Test Files\s+(.+)$/gm)].at(-1)?.[1] ?? '';
  const num = (s: string, k: string): number => Number(new RegExp(`(\\d+) ${k}`).exec(s)?.[1] ?? 0);
  return {
    passed: num(line, 'passed'),
    failed: num(line, 'failed'),
    skipped: num(line, 'skipped'),
    todo: num(line, 'todo'),
    filesPassed: num(files, 'passed'),
    filesFailed: num(files, 'failed'),
    filesSkipped: num(files, 'skipped'),
  };
}

/**
 * Arquivos de teste que FALHARAM numa saída do Vitest com projetos (` FAIL  <projeto>  test/x.test.ts > …` e a suíte
 * que nem carregou, ` FAIL  <projeto>  test/x.test.ts [ packages/…/x.test.ts ]`), sem repetir.
 */
export function parseVitestFailures(output: string): { project: string; file: string }[] {
  const clean = output.replace(ANSI, '');
  const seen = new Set<string>();
  const out: { project: string; file: string }[] = [];
  for (const m of clean.matchAll(/^\s*FAIL\s+(\S+)\s+(\S+?\.(?:test|spec)\.[cm]?[jt]sx?)(?=\s|$)/gm)) {
    const key = `${m[1]}\u0000${m[2]}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ project: m[1]!, file: m[2]! });
  }
  return out;
}

/** Pasta (relativa à raiz) de um projeto do Vitest pelo nome: `cli` → `packages/cli`; `fidelity-e2e` → `tools/fidelity`. */
function projectDir(out: string, project: string): string | null {
  const base = project.replace(/-e2e$/, '');
  for (const group of ['packages', 'tools'])
    if (existsSync(join(out, group, base, 'package.json'))) return `${group}/${base}`;
  return null;
}

/**
 * Até quantos ARQUIVOS de teste a repetição aceita: o portão roda ~430 arquivos com o Edge e a máquina disputada, e um
 * teste de TEMPO às vezes estoura (medido: a transição de 100 ms amostrada como corte, o Desfazer do Painel de
 * Seleção, a posição do áudio — todos verdes sozinhos na mesma cópia). Mais que isso não é carga: fica vermelho.
 */
export const GATE_RETRY_MAX_FILES = 10;

/**
 * Portão GLOBAL na cópia (padrão: typecheck, testes, formatação).
 * - Um passo que morre porque a MÁQUINA não iniciou processos (`isStarved`: 0xC0000142 — W16, quatro tarefas em
 *   paralelo) roda de novo INTEIRO depois de uma espera, até `GATE_STARVED_RETRIES` vezes (`starved` no passo).
 * - Quando o `npm test` falha em até `GATE_RETRY_MAX_FILES` arquivos — e a rodada foi COMPLETA: sem erros não tratados
 *   do Vitest (worker que morreu deixa arquivos sem rodar e a contagem mente) —, SÓ esses rodam de novo, sozinhos e uma
 *   vez (`retry`): o passo vale pela repetição e o checklist LISTA os arquivos que precisaram dela. Uma falha de
 *   verdade (como a do `fflate` da W16) falha de novo.
 */
export async function runGate(
  out: string,
  logDir: string,
  log: (m: string) => void = () => {},
  scripts: readonly ('typecheck' | 'test' | 'lint')[] = ['typecheck', 'test', 'lint'],
  opts: GateOptions = {},
): Promise<GateRun> {
  mkdirSync(logDir, { recursive: true });
  // os logs de uma exportação ANTERIOR na mesma pasta (ex. a repetição que desta vez não acontece) não ficam para enganar
  for (const f of readdirSync(logDir)) if (/^gate-.*\.log$/.test(f)) rmSync(join(logDir, f), { force: true });
  const steps: GateRun['steps'] = [];
  let tests: GateRun['tests'];
  let retry: GateRun['retry'];
  for (const script of scripts) {
    log(`portão na cópia: npm run ${script}…`);
    const logFile = join(logDir, `gate-${script}.log`);
    const { run: r, starved } = await untilStarted(
      `npm run ${script}`,
      logFile,
      () => runNpm(out, script, logFile),
      log,
      opts,
    );
    const step: GateRun['steps'][number] = { script, code: r.code, ms: r.ms };
    if (starved.length) step.starved = starved;
    if (script === 'test') {
      tests = parseVitestCounts(r.output);
      const errors = parseVitestErrors(r.output);
      if (errors > 0 && tests) tests = { ...tests, errors };
      const failures = parseVitestFailures(r.output);
      const files = failures.flatMap((f) => {
        const dir = projectDir(out, f.project);
        return dir ? [`${dir}/${f.file}`] : [];
      });
      const complete = errors === 0 && !isStarved(r.code, r.output);
      if (r.code !== 0 && !complete)
        log(
          `npm test: rodada INCOMPLETA (${errors} erro(s) não tratado(s) do Vitest${isStarved(r.code, r.output) ? '; a máquina não iniciou processos' : ''}) — sem repetição por arquivo: vermelho`,
        );
      if (
        r.code !== 0 &&
        complete &&
        files.length > 0 &&
        files.length === failures.length &&
        files.length <= GATE_RETRY_MAX_FILES
      ) {
        log(
          `npm test: ${files.length} arquivo(s) falharam — repetindo SÓ eles, uma vez, um de cada vez: ${files.join(', ')}`,
        );
        const againLog = join(logDir, `gate-${script}-repeticao.log`);
        const items = failures.map((f, i) => ({ project: f.project, path: files[i]! }));
        const { run: again, starved: againStarved } = await untilStarted(
          'repetição',
          againLog,
          () => retryOneByOne(out, items, againLog),
          log,
          opts,
        );
        const againTests = again.tests;
        const againErrors = again.errors;
        retry = {
          files,
          code: again.code,
          ms: again.ms,
          ...(againTests ? { tests: againErrors ? { ...againTests, errors: againErrors } : againTests } : {}),
          ...(againStarved.length ? { starved: againStarved } : {}),
        };
        log(`repetição: código ${again.code}, ${JSON.stringify(againTests)} em ${Math.round(again.ms / 1000)} s`);
        if (
          again.code === 0 &&
          againErrors === 0 &&
          againTests &&
          againTests.failed === 0 &&
          againTests.filesFailed === 0
        )
          step.code = 0;
      }
      if (r.code !== 0) step.firstCode = r.code;
    }
    steps.push(step);
  }
  return { steps, ...(tests ? { tests } : {}), ...(retry ? { retry } : {}), ok: steps.every((s) => s.code === 0) };
}

/** Projetos do Vitest na cópia (o `vitest` do `node_modules` montado); `files` filtra arquivos (caminho da raiz). */
export async function runVitest(
  out: string,
  projects: readonly string[],
  logFile: string,
  files: readonly string[] = [],
): Promise<{ code: number; ms: number; tests: GateRun['tests'] }> {
  const r = await spawnVitest(out, projects, logFile, files);
  return { code: r.code, ms: r.ms, tests: parseVitestCounts(r.output) };
}

/**
 * A repetição: cada arquivo que falhou roda SOZINHO — um `vitest` por arquivo, um depois do outro (W16, run3 de 22/10:
 * repetidos JUNTOS, o `f6-close` — uma varredura de texto que leva < 1 s — estourou os 5 s de novo disputando a CPU com o
 * `integration-real`, que importa um jogo inteiro). O log junta as saídas; as contagens são a soma; o código é o da
 * 1ª que falhou.
 */
async function retryOneByOne(
  out: string,
  items: readonly { project: string; path: string }[],
  logFile: string,
): Promise<RawRun & { tests: VitestCounts; errors: number }> {
  const t0 = performance.now();
  const tests: VitestCounts = {
    passed: 0,
    failed: 0,
    skipped: 0,
    todo: 0,
    filesPassed: 0,
    filesFailed: 0,
    filesSkipped: 0,
  };
  let code = 0;
  let errors = 0;
  let output = '';
  for (const it of items) {
    const r = await spawnVitest(out, [it.project], null, [it.path]);
    output += `\n===== ${it.path} (${it.project}): código ${r.code} em ${Math.round(r.ms / 1000)} s =====\n${r.output}`;
    if (r.code !== 0 && code === 0) code = r.code;
    const t = parseVitestCounts(r.output);
    if (t) for (const k of Object.keys(tests) as (keyof VitestCounts)[]) tests[k] = (tests[k] ?? 0) + (t[k] ?? 0);
    errors += parseVitestErrors(r.output);
    // a cada arquivo (a repetição dos e2e com dados reais leva minutos: dá para acompanhar)
    mkdirSync(dirname(logFile), { recursive: true });
    writeFileSync(logFile, output);
  }
  return { code, ms: Math.round(performance.now() - t0), output, tests, errors };
}

/** O `vitest run` da cópia, com a saída inteira (gravada em `logFile`, se houver). */
function spawnVitest(
  out: string,
  projects: readonly string[],
  logFile: string | null,
  files: readonly string[],
): Promise<RawRun> {
  return new Promise((done) => {
    const t0 = performance.now();
    const args = [
      join(out, 'node_modules', 'vitest', 'vitest.mjs'),
      'run',
      ...projects.flatMap((p) => ['--project', p]),
      ...files,
    ];
    const child = spawn(process.execPath, args, { cwd: out, env: { ...process.env, FORCE_COLOR: '0' } });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('close', (code) => {
      if (logFile) {
        mkdirSync(dirname(logFile), { recursive: true });
        writeFileSync(logFile, output);
      }
      done({ code: code ?? 1, ms: Math.round(performance.now() - t0), output });
    });
  });
}

/**
 * `local/` SIMULADO na cópia, como ficará DEPOIS dos pedidos do L1 (critério (b): "com local/"): pastas = junções para
 * as do `local/` de verdade (só leitura pelos testes, como no repositório), arquivos soltos copiados, `games.json` com
 * `"profile": "profiles/<jogo>.json"` (o pedido do catálogo, `catalogAfterMove`) e `.cache` NOVO (vazio — a cópia
 * mora dentro de `local/.cache`; uma junção para ela faria laço). Nunca escreve no `local/` de verdade.
 */
export function mountLocalOverlay(root: string, out: string): { dir: string; junctions: number; files: number } {
  const src = join(root, 'local');
  const dst = join(out, 'local');
  removeTree(dst);
  mkdirSync(join(dst, '.cache'), { recursive: true });
  let junctions = 0;
  let files = 0;
  for (const e of readdirSync(src, { withFileTypes: true })) {
    if (e.name === '.cache' || e.name === 'games.json') continue;
    if (e.isDirectory()) {
      link(join(src, e.name), join(dst, e.name));
      junctions++;
    } else if (e.isFile()) {
      cpSync(join(src, e.name), join(dst, e.name));
      files++;
    }
  }
  const catalog = JSON.parse(readFileSync(join(src, 'games.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(dst, 'games.json'), `${JSON.stringify(catalogAfterMove(catalog), null, 2)}\n`);
  files++;
  return { dir: dst, junctions, files };
}

export async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      out: { type: 'string' },
      'sem-pedidos': { type: 'boolean' },
      gate: { type: 'boolean' },
      projetos: { type: 'string' },
      'com-local': { type: 'boolean' },
      'sem-varredura': { type: 'boolean' },
      'sem-reuso': { type: 'boolean' },
      root: { type: 'string' },
    },
  });
  const root = values.root ? resolve(values.root) : resolve(import.meta.dirname, '..', '..', '..');
  const log = (m: string): void => console.error(m);
  const t0 = performance.now();
  const startedAt = new Date().toISOString();
  const res = exportTree({
    root,
    ...(values.out ? { out: resolve(values.out) } : {}),
    pedidos: values['sem-pedidos'] !== true,
    reuse: values['sem-reuso'] !== true,
    log,
  });
  const base = dirname(res.out);
  const timing: ExportTiming = {
    clean: res.phases.clean,
    copy: res.phases.copy,
    nodeModules: res.phases.nodeModules,
    total: 0,
  };
  log(`cópia: ${toPosix(relative(root, res.out))} (${res.files} arquivos, ${res.junctions} junções, ${res.ms} ms)`);
  for (const c of res.resolveCheck) if (!c.inside) log(`ATENÇÃO: ${c.name} resolve FORA da cópia: ${c.url}`);
  if (res.outsideThirdParty.length)
    log(`ATENÇÃO: terceiros com realpath FORA da cópia: ${res.outsideThirdParty.join(', ')}`);
  const lap = (): (() => number) => {
    const s = performance.now();
    return () => Math.round(performance.now() - s);
  };

  // varredura da cópia (com a lista de permissões do repositório)
  let scan: ScanResult | undefined;
  const reports = resolve(root, PRIVACY_PATHS.reports);
  const day = new Date().toISOString().slice(0, 10);
  const scanLap = lap();
  if (values['sem-varredura'] !== true) {
    const { prepare } = await import('./cli.ts');
    const { dict, sources, matcher, allowlist } = await prepare(root);
    const target = dirTarget(res.out, 'arvore exportada', ['node_modules', '.git']);
    scan = scanTarget(target, { matcher, allowlist }).result;
    writeReport(reports, `exportacao-${day}`, [scan], {
      at: new Date().toISOString(),
      what: 'árvore exportada (com os pedidos do L1 aplicados)',
      dictionary: { stats: dict.stats, sources },
      allowlist: PRIVACY_PATHS.allowlist,
      blockClassB: false,
    });
    timing.scan = scanLap();
  }

  const projects = values.projetos ? values.projetos.split(',').filter(Boolean) : undefined;
  const runs: { what: string; projects: string[]; code: number; ms: number; tests: GateRun['tests'] }[] = [];
  if (projects) {
    const r = await runVitest(res.out, projects, join(base, 'vitest-sem-local.log'));
    runs.push({ what: 'sem local/', projects, ...r });
    log(
      `vitest ${projects.join(',')} sem local/: código ${r.code}, ${JSON.stringify(r.tests)} em ${Math.round(r.ms / 1000)} s`,
    );
  }
  let gate: GateRun | undefined;
  if (values.gate) {
    const gateLap = lap();
    gate = await runGate(res.out, join(base, 'gate-sem-local'), log);
    timing.gate = gateLap();
    log(
      `portão GLOBAL na cópia (sem local/): ${gate.ok ? 'VERDE' : 'VERMELHO'} ${JSON.stringify(gate.steps)} ${JSON.stringify(gate.tests ?? {})}`,
    );
  }
  // os testes gravam caches em `local/.cache/…` da raiz em que rodam (medido: `local/.cache/player`); a pasta nunca é
  // exportada (`.gitignore`) — sai da cópia antes do `local/` simulado e do checklist (item 5: nada de cache na raiz)
  if (existsSync(join(res.out, 'local'))) {
    removeTree(join(res.out, 'local'));
    log('local/ criado pelos testes na cópia (caches) — apagado');
  }
  let gateWithLocal: GateRun | undefined;
  const comLocal = values['com-local'] === true;
  const hasLocal = existsSync(join(root, 'local'));
  if (comLocal && !hasLocal) log('--com-local: o repositório não tem local/ — só a rodada sem local/');
  if (comLocal && hasLocal) {
    const ov = mountLocalOverlay(root, res.out);
    log(
      `local/ simulado na cópia: ${ov.junctions} junções, ${ov.files} arquivos, games.json com os perfis por caminho`,
    );
    try {
      // sem --gate: os projetos pedidos (padrão: o importador — critério (b) do L1); com --gate: o `npm test` INTEIRO
      if (projects || !values.gate) {
        const withLocal = projects ?? ['importer'];
        const r = await runVitest(res.out, withLocal, join(base, 'vitest-com-local.log'));
        runs.push({ what: 'com local/ (pedidos aplicados)', projects: withLocal, ...r });
        log(
          `vitest ${withLocal.join(',')} com local/: código ${r.code}, ${JSON.stringify(r.tests)} em ${Math.round(r.ms / 1000)} s`,
        );
      }
      if (values.gate) {
        const localLap = lap();
        gateWithLocal = await runGate(res.out, join(base, 'gate-com-local'), log, ['test']);
        timing.gateWithLocal = localLap();
        log(
          `npm test na cópia COM local/: ${gateWithLocal.ok ? 'VERDE' : 'VERMELHO'} ${JSON.stringify(gateWithLocal.steps)} ${JSON.stringify(gateWithLocal.tests ?? {})}`,
        );
      }
    } finally {
      removeTree(join(res.out, 'local'));
    }
  }
  const distLap = lap();
  // 9. distribuídos: o relatório do dia só vale se NENHUM alvo do disco (builds do editor/player, o zip portátil) mudou
  // depois dele (W15, achado da AC1: o item 9 deu "ok" com o relatório das 01h34 para um zip refeito às 02h15) — senão
  // a varredura é REFEITA aqui; o item leva o sha256 e a data de cada alvo
  const distFile = join(reports, `distribuidos-${day}.json`);
  const stamps = distributedStamps(root);
  let dist: ScanResult[] | undefined;
  let distNote = '';
  const reportMs = existsSync(distFile) ? statSync(distFile).mtimeMs : 0;
  const stale = reportMs ? staleStamps(stamps, reportMs) : stamps;
  if (reportMs && stale.length === 0) {
    dist = (JSON.parse(readFileSync(distFile, 'utf8')) as { results: ScanResult[] }).results;
    distNote = `relatório de ${new Date(reportMs).toISOString()} (mais novo que todos os alvos)`;
  } else if (values['sem-varredura'] !== true) {
    log(
      reportMs
        ? `relatório de distribuídos VELHO (mudaram depois dele: ${stale.map((s) => s.path).join(', ')}) — varrendo de novo…`
        : 'sem relatório de distribuídos de hoje — varrendo…',
    );
    const { prepare } = await import('./cli.ts');
    const { dict, sources, matcher, allowlist } = await prepare(root);
    const items = await distributedTargets(root, log);
    try {
      dist = items.flatMap((d) => (d.target ? [scanTarget(d.target, { matcher, allowlist }).result] : []));
    } finally {
      cleanupDistributed(items);
    }
    writeReport(reports, `distribuidos-${day}`, dist, {
      at: new Date().toISOString(),
      what: 'dist (refeito pela exportação)',
      dictionary: { stats: dict.stats, sources },
      allowlist: PRIVACY_PATHS.allowlist,
      blockClassB: false,
    });
    distNote = 'varredura refeita agora';
  }
  if (dist) distNote = `${distNote}; alvos no disco: ${stamps.map(stampLabel).join(', ') || 'nenhum'}`;
  timing.distributed = distLap();
  const checklist: Checklist | undefined = scan
    ? evaluateChecklist({
        root,
        out: res.out,
        scan,
        ...(gate ? { gate } : {}),
        ...(gateWithLocal ? { gateWithLocal } : {}),
        ...(dist ? { distributed: dist, distributedNote: distNote } : {}),
      })
    : undefined;
  // o repositório mudou enquanto o portão rodava? (outras tarefas editando: o resultado vale para o retrato da cópia)
  const { snapshot, ...resOut } = res;
  const drift = treeDrift(root, snapshot);
  const driftCount = drift.changed.length + drift.added.length + drift.removed.length;
  if (driftCount)
    log(
      `ATENÇÃO: o repositório mudou DURANTE a exportação (${driftLabel(drift)}) — a cópia e o portão são o retrato de ${res.copyStartedAt}`,
    );
  timing.total = Math.round(performance.now() - t0);
  const verdict = exportVerdict({
    res,
    ...(scan ? { scan } : {}),
    ...(checklist ? { checklist } : {}),
    runs,
    withLocal: comLocal ? (hasLocal ? 'rodou' : 'sem-local-no-repositorio') : 'nao-pedido',
    publicDir: defaultPublicDir(),
    drift,
  });
  const summary = {
    startedAt,
    verdict,
    timing,
    ...resOut,
    drift,
    ...(scan
      ? {
          scan: {
            blockingA: scan.blockingA,
            blockingFiles: scan.blockingFiles,
            classB: scan.classB,
            totals: scan.totals,
          },
        }
      : {}),
    runs,
    gate,
    gateWithLocal,
    checklist,
  };
  writeFileSync(join(base, 'export.json'), `${JSON.stringify(summary, null, 1)}\n`);
  writeFileSync(
    join(base, 'relatorio.md'),
    renderExportReport({ startedAt, out: res.out, verdict, timing, ...(checklist ? { checklist } : {}) }),
  );
  if (scan)
    log(
      `classe A bloqueando na cópia: ${scan.blockingA} (em ${scan.blockingFiles} arquivo(s)); classe B ${scan.classB}`,
    );
  for (const item of checklist?.items ?? []) log(`  ${item.n}. [${item.status}] ${item.title} — ${item.result}`);
  log(`tempo total: ${formatMs(timing.total)} (${timingLine(timing)})`);
  log(`\nENGINE PÚBLICA: ${verdict.status.toUpperCase()}`);
  for (const r of verdict.reasons) log(`  - ${r}`);
  if (verdict.ready) {
    log('O que você faz (o agente não faz git nem push):');
    verdict.steps.forEach((s, i) => log(`  ${i + 1}. ${s}`));
  }
  log(
    `resumo: ${toPosix(relative(root, join(base, 'export.json')))}; para ler: ${toPosix(relative(root, join(base, 'relatorio.md')))}`,
  );
  const runsOk = runs.every((r) => r.code === 0);
  const pedidosOk = res.pedidos.every((p) => p.failed.length === 0);
  const gatesOk = (!gate || gate.ok) && (!gateWithLocal || gateWithLocal.ok);
  return (scan?.blockingA ?? 0) === 0 && gatesOk && runsOk && pedidosOk && res.outsideThirdParty.length === 0 ? 0 : 1;
}

/** Tempos (ms) de uma exportação, por fase. */
export interface ExportTiming {
  clean: number;
  copy: number;
  nodeModules: number;
  scan?: number;
  gate?: number;
  gateWithLocal?: number;
  distributed?: number;
  total: number;
}

export const formatMs = (ms: number): string =>
  ms >= 60_000 ? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s` : `${Math.round(ms / 1000)} s`;

const TIMING_LABELS: [keyof ExportTiming, string][] = [
  ['clean', 'limpeza da anterior'],
  ['copy', 'cópia da árvore'],
  ['nodeModules', 'node_modules (links físicos)'],
  ['scan', 'varredura da cópia'],
  ['gate', 'portão sem local/'],
  ['gateWithLocal', 'npm test com local/'],
  ['distributed', 'distribuídos'],
];

function timingLine(t: ExportTiming): string {
  return TIMING_LABELS.flatMap(([k, label]) => (t[k] !== undefined ? [`${label} ${formatMs(t[k])}`] : [])).join('; ');
}

/** Veredito da exportação: "pronta" (o autor pode publicar) ou "não pronta" (com o porquê), e os passos do autor. */
export interface ExportVerdict {
  ready: boolean;
  status: 'pronta' | 'não pronta';
  /** Por que NÃO está pronta (vazio quando pronta) — ou notas (ex. "com local/ não pedido"). */
  reasons: string[];
  /** O que o autor faz (repositório novo, 1 commit, o push dele). */
  steps: string[];
}

export interface VerdictInput {
  res: Pick<ExportResult, 'out' | 'pedidos' | 'resolveCheck' | 'outsideThirdParty' | 'vanished'>;
  scan?: Pick<ScanResult, 'blockingA' | 'blockingFiles'>;
  checklist?: Checklist;
  runs: readonly { what: string; code: number }[];
  /** `--com-local`: rodou, pedido mas sem `local/` no repositório, ou não pedido. */
  withLocal: 'rodou' | 'sem-local-no-repositorio' | 'nao-pedido';
  /** Pasta sugerida para o repositório público (fora do repositório privado). */
  publicDir: string;
  /** O que mudou no repositório depois do retrato da cópia (`treeDrift`): nota, não bloqueia. */
  drift?: TreeDrift;
}

/**
 * "Pronta" = varredura feita com classe A 0, pedidos aplicados sem falha, `@vnbobo/*` e terceiros resolvendo DENTRO
 * da cópia, nenhum arquivo sumido durante a cópia, rodadas do Vitest verdes e o checklist inteiro ok (o item 5 é
 * "manual": o 1º commit é do autor). Sem `--gate`, o item 8 fica "não medido" → não pronta.
 */
export function exportVerdict(input: VerdictInput): ExportVerdict {
  const { res, scan, checklist } = input;
  const reasons: string[] = [];
  if (!scan) reasons.push('a varredura da cópia não rodou (--sem-varredura)');
  else if (scan.blockingA > 0) reasons.push(`classe A na cópia: ${scan.blockingA} em ${scan.blockingFiles} arquivo(s)`);
  for (const p of res.pedidos)
    if (p.failed.length) reasons.push(`pedido ${p.file} não aplicou em ${p.failed.map((f) => f.path).join(', ')}`);
  for (const c of res.resolveCheck) if (!c.inside) reasons.push(`${c.name} resolve FORA da cópia`);
  if (res.outsideThirdParty.length)
    reasons.push(`terceiros com realpath FORA da cópia: ${res.outsideThirdParty.join(', ')}`);
  if (res.vanished.length)
    reasons.push(`${res.vanished.length} arquivo(s) sumiram durante a cópia (outra tarefa mexendo) — exporte de novo`);
  for (const r of input.runs) if (r.code !== 0) reasons.push(`Vitest ${r.what}: código ${r.code}`);
  for (const i of checklist?.items ?? [])
    if (i.status !== 'ok' && i.status !== 'manual')
      reasons.push(
        `item ${i.n} [${i.status}]: ${i.n === 8 && i.status === 'nao-medido' ? 'portão não rodado (use npm run publicar-engine)' : i.title}`,
      );
  const ready = reasons.length === 0 && checklist !== undefined;
  const notes =
    input.withLocal === 'nao-pedido'
      ? [
          'nota: a rodada COM local/ não foi pedida (npm run publicar-engine -- --com-local roda o npm test de novo com ele)',
        ]
      : input.withLocal === 'sem-local-no-repositorio'
        ? ['nota: --com-local pedido, mas o repositório não tem local/ — só a rodada sem local/']
        : [];
  const d = input.drift;
  if (d && d.changed.length + d.added.length + d.removed.length > 0)
    notes.push(
      `nota: o repositório mudou DURANTE a exportação (${driftLabel(d)}) — o resultado vale para a CÓPIA (o retrato do começo)${ready ? '; para levar as mudanças, exporte de novo' : '; uma falha nesses arquivos pode ser só a edição em andamento de outra tarefa: confira no repositório e exporte de novo'}`,
    );
  const q = (p: string): string => `"${p}"`;
  const steps = ready
    ? [
        `Copie a cópia SEM o node_modules para uma pasta NOVA, fora deste repositório (PowerShell): robocopy ${q(res.out)} ${q(input.publicDir)} /E /XD node_modules — a cópia não tem local/ nem .git; o node_modules só serviu para o portão.`,
        `Na pasta nova: git init -b main; git add -A; git -c user.email=<id>+<usuario>@users.noreply.github.com commit -m "VNbobo: engine (MIT)" — 1 commit só, com o e-mail noreply do GitHub (COMO_USAR §3.2).`,
        'No GitHub: crie um repositório NOVO e VAZIO (público, sem README nem licença); depois git remote add origin https://github.com/<usuario>/<repositorio>.git e git push -u origin main — o push é seu.',
        // W16 (fechamento; achado do verificador da tarefa A): `/E` só acrescenta e sobrescreve — na versão seguinte, o que
        // saiu da engine continuaria na pasta pública; `/MIR` espelha (apaga o que sobrou) e o `/XD .git` preserva o histórico
        `Confira no GitHub: 1 commit, LICENSE (MIT) e THIRD_PARTY.md na raiz, nenhuma pasta local/. Próxima versão: exporte de novo e ESPELHE a cópia nova na pasta pública: robocopy <cópia nova> ${q(input.publicDir)} /MIR /XD node_modules .git (apaga o que saiu da engine e preserva o .git), depois um commit novo — nunca um push deste repositório (docs/PUBLICAR_ENGINE.md §7).`,
      ]
    : ['Resolva o que está listado e rode de novo: npm run publicar-engine'];
  return { ready, status: ready ? 'pronta' : 'não pronta', reasons: ready ? notes : [...reasons, ...notes], steps };
}

/** O resumo para LER (`relatorio.md`, ao lado do `export.json`; privado: mora em `local/.cache`). */
export function renderExportReport(input: {
  startedAt: string;
  out: string;
  verdict: ExportVerdict;
  timing: ExportTiming;
  checklist?: Checklist;
}): string {
  const { verdict, timing, checklist } = input;
  const cell = (s: string): string => s.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const lines = [
    `# Engine pública: ${verdict.status.toUpperCase()}`,
    '',
    `Exportação de ${input.startedAt} — cópia em \`${input.out}\`. Tempo total: **${formatMs(timing.total)}** (${timingLine(timing)}).`,
    '',
  ];
  if (verdict.reasons.length)
    lines.push(
      verdict.ready ? '## Notas' : '## Por que não está pronta',
      '',
      ...verdict.reasons.map((r) => `- ${r}`),
      '',
    );
  if (checklist) {
    lines.push(
      '## Checklist (PLANO_F7 L1)',
      '',
      '| # | Item | Situação | Resultado |',
      '| - | ---- | -------- | --------- |',
    );
    for (const i of checklist.items) lines.push(`| ${i.n} | ${cell(i.title)} | ${i.status} | ${cell(i.result)} |`);
    lines.push('');
  }
  lines.push(verdict.ready ? '## O que você faz (o agente não faz git nem push)' : '## Próximo passo', '');
  verdict.steps.forEach((s, i) => lines.push(`${i + 1}. ${s}`));
  return `${lines.join('\n')}\n`;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
