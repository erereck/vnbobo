/**
 * Mudança dos perfis dos jogos para `local/profiles/` (PLANO_F7 L1, critério (a)): prova que importar os jogos com o
 * perfil lido POR CAMINHO (catálogo com `"profile": "profiles/<jogo>.json"`, relativo à pasta do catálogo) dá projetos
 * BYTE A BYTE iguais aos de hoje (perfil embutido).
 *
 * Não toca em `local/projects` nem em `local/games.json`: monta numa pasta temporária um catálogo CÓPIA (com
 * `profiles/` = cópia de `local/profiles`) e duas pastas de projetos (patches copiados), importa cada jogo duas vezes
 * (antes = perfil embutido; depois = perfil por caminho) com o relógio fixo e compara arquivo por arquivo. Também
 * roda o equivalente a `vnbobo import <jogo> --no-write` com o catálogo trocado. Os originais só são LIDOS.
 *
 * ESTADO da mudança (`assessProfiles`), conferido ANTES de importar — a F5 mexeu nos perfis embutidos depois do
 * último commit, então apagar os embutidos sem recopiar perderia trabalho:
 * - `antes`: embutidos presentes e catálogo com o id → exige `local/profiles` = embutidos (senão: `profiles-sync`) e
 *   registra os sha256 dos embutidos em `local/.cache/privacy/perfis-embutidos.json` (é o PASSO 0 do pedido 1);
 * - `depois`: embutidos apagados e catálogo com o caminho → exige `local/profiles` = o último registro (ou, sem
 *   registro, = `git show HEAD:<embutido>`) e o `--no-write` verde (comparar dois imports seria vazio: os dois lados
 *   já leem `local/profiles`);
 * - `misto` (só um dos dois aplicado): FALHA, com o que falta.
 */
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { importGame, vnboboPaths, type VnboboPaths } from '@vnbobo/cli';
import { GAME_PROFILE_IDS, PRIVACY_PATHS } from './config.ts';
import { sha256Hex } from './hashes.ts';
import { catalogAfterMove } from './pedidos.ts';

export interface GameCheck {
  id: string;
  /** O que o catálogo dizia antes e o que diz depois (ex. `subteste` → `profiles/subteste.json`). */
  profileBefore: string;
  profileAfter: string;
  /** De onde o perfil foi lido (`embutido:<id>` × caminho relativo à raiz). */
  fromBefore: string;
  fromAfter: string;
  files: number;
  equal: number;
  different: string[];
  onlyBefore: string[];
  onlyAfter: string[];
  /** `importGame(id, { write: false })` com o catálogo trocado (= `vnbobo import <jogo> --no-write`). */
  noWriteOk: boolean;
  noWriteError?: string;
  ms: number;
}

export type MoveState = 'antes' | 'depois' | 'misto';

export interface ProfilesState {
  state: MoveState;
  /** O catálogo já diz `"profile": "profiles/<jogo>.json"` para todo jogo que usa um perfil dos jogos? */
  catalogSwitched: boolean;
  /** Perfis dos jogos ainda embutidos em `packages/importer/src/profiles/`. */
  builtins: string[];
  /** Perfis em `local/profiles/`. */
  local: string[];
  /** `antes`: `local/profiles` = embutidos (bytes). */
  identical: Record<string, boolean>;
  /** `depois`: `local/profiles` = o embutido conhecido por último (registro do passo 0 ou o HEAD). */
  matchesLast: Record<string, boolean>;
  /** De onde veio o "último embutido" no estado `depois`. */
  lastFrom?: 'registro' | 'HEAD';
  /** O que impede de seguir (vazio = ok). */
  problems: string[];
}

export interface ProfilesCheck {
  state: ProfilesState;
  games: GameCheck[];
  /** Os perfis de `local/profiles` são os mesmos bytes dos embutidos (enquanto os dois existirem). */
  profilesIdentical: Record<string, boolean>;
  ok: boolean;
}

/** Registro dos sha256 dos embutidos (gravado no estado `antes` quando `local/profiles` = embutidos). */
export const BUILTIN_RECORD = 'local/.cache/privacy/perfis-embutidos.json';

const builtinFile = (root: string, id: string): string => resolve(root, PRIVACY_PATHS.builtinProfiles, `${id}.json`);
const localFile = (root: string, id: string): string => resolve(root, PRIVACY_PATHS.profiles, `${id}.json`);

/** sha256 do embutido no último commit (`git show HEAD:…`, só leitura); `undefined` sem Git ou sem o arquivo. */
function headSha(root: string, id: string): string | undefined {
  const rel = `${PRIVACY_PATHS.builtinProfiles}/${id}.json`;
  const r = spawnSync('git', ['show', `HEAD:${rel}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 && r.stdout ? sha256Hex(r.stdout) : undefined;
}

/** Em que pé está a mudança (sem importar nada). */
export function assessProfiles(root: string): ProfilesState {
  const problems: string[] = [];
  const catalogFile = resolve(root, PRIVACY_PATHS.catalog);
  if (!existsSync(catalogFile)) problems.push('sem local/games.json: nada a conferir');
  const catalog = existsSync(catalogFile)
    ? (JSON.parse(readFileSync(catalogFile, 'utf8')) as Record<string, { profile?: unknown } | null>)
    : {};
  let byId = 0;
  for (const [k, g] of Object.entries(catalog)) {
    if (k.startsWith('$') || !g || typeof g.profile !== 'string') continue;
    if (GAME_PROFILE_IDS.includes(g.profile)) byId++;
  }
  const catalogSwitched = byId === 0;
  const builtins = GAME_PROFILE_IDS.filter((id) => existsSync(builtinFile(root, id)));
  const local = GAME_PROFILE_IDS.filter((id) => existsSync(localFile(root, id)));
  const identical: Record<string, boolean> = {};
  const matchesLast: Record<string, boolean> = {};
  let lastFrom: ProfilesState['lastFrom'];
  for (const id of GAME_PROFILE_IDS)
    if (!local.includes(id)) problems.push(`falta ${PRIVACY_PATHS.profiles}/${id}.json`);

  let state: MoveState;
  if (builtins.length === GAME_PROFILE_IDS.length && !catalogSwitched) state = 'antes';
  else if (builtins.length === 0 && catalogSwitched) state = 'depois';
  else state = 'misto';

  if (state === 'antes')
    for (const id of local) {
      identical[id] = sha256Hex(readFileSync(builtinFile(root, id))) === sha256Hex(readFileSync(localFile(root, id)));
      if (!identical[id])
        problems.push(
          `${PRIVACY_PATHS.profiles}/${id}.json difere do embutido (alguém mudou o embutido depois da cópia): rode \`node tools/privacy/src/cli.ts profiles-sync\` e confira de novo`,
        );
    }
  else if (state === 'depois') {
    const record = resolve(root, BUILTIN_RECORD);
    const recorded = existsSync(record)
      ? ((JSON.parse(readFileSync(record, 'utf8')) as { sha256?: Record<string, string> }).sha256 ?? {})
      : undefined;
    lastFrom = recorded ? 'registro' : 'HEAD';
    for (const id of local) {
      const want = recorded ? recorded[id] : headSha(root, id);
      matchesLast[id] = want !== undefined && want === sha256Hex(readFileSync(localFile(root, id)));
      if (!matchesLast[id])
        problems.push(
          `${PRIVACY_PATHS.profiles}/${id}.json difere do último embutido conhecido (${lastFrom === 'registro' ? BUILTIN_RECORD : 'git show HEAD:'}) — recupere a versão certa antes de seguir`,
        );
    }
  } else
    problems.push(
      builtins.length > 0
        ? `metade aplicada: o catálogo já usa caminho, mas ${builtins.join(', ')} segue(m) embutido(s) — aplique o patch do pedido 1 (ou desfaça a troca do catálogo)`
        : `metade aplicada: os embutidos já saíram, mas o catálogo ainda usa o id — troque o "profile" (catalogAfterMove) e confira local/profiles com \`git show HEAD:${PRIVACY_PATHS.builtinProfiles}/<jogo>.json\``,
    );
  return {
    state,
    catalogSwitched,
    builtins,
    local,
    identical,
    matchesLast,
    ...(lastFrom ? { lastFrom } : {}),
    problems,
  };
}

/** Grava o registro dos sha256 dos embutidos (só no estado `antes`, com `local/profiles` = embutidos). */
function writeRecord(root: string, st: ProfilesState): void {
  if (st.state !== 'antes' || st.problems.length) return;
  const sha256: Record<string, string> = {};
  for (const id of GAME_PROFILE_IDS) sha256[id] = sha256Hex(readFileSync(builtinFile(root, id)));
  const file = resolve(root, BUILTIN_RECORD);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), sha256 }, null, 1)}\n`);
}

/**
 * PASSO 0 do pedido 1 (logo antes do `git apply`): recopia os embutidos para `local/profiles` quando diferem (o
 * embutido é a versão mais nova enquanto existir), confere e grava o registro. Só no estado `antes`.
 */
export function syncProfiles(root: string): { copied: string[]; state: ProfilesState } {
  const before = assessProfiles(root);
  if (before.state !== 'antes') return { copied: [], state: before };
  const copied: string[] = [];
  mkdirSync(resolve(root, PRIVACY_PATHS.profiles), { recursive: true });
  for (const id of GAME_PROFILE_IDS) {
    const b = builtinFile(root, id);
    const l = localFile(root, id);
    if (existsSync(l) && sha256Hex(readFileSync(b)) === sha256Hex(readFileSync(l))) continue;
    copyFileSync(b, l);
    copied.push(id);
  }
  const state = assessProfiles(root);
  writeRecord(root, state);
  return { copied, state };
}

const FIXED_NOW = new Date('2026-10-18T00:00:00.000Z');

/** Tira o que muda de uma rodada para outra sem mudar o projeto: durações em ms. */
export function normalizeTiming(path: string, bytes: Buffer): Buffer {
  if (!/(^|\/)import\/(report\.(json|html)|cli\.json)$/.test(path)) return bytes;
  const text = bytes
    .toString('utf8')
    .replace(/"(durationMs|importMs|verifyMs|ms)": \d+(\.\d+)?/g, '"$1": 0')
    .replace(/· [\d.,]+ ms<\/p>/g, '· 0 ms</p>');
  return Buffer.from(text, 'utf8');
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

/** Compara duas pastas de projeto (bytes, com as durações normalizadas). */
export function compareDirs(
  a: string,
  b: string,
): Pick<GameCheck, 'files' | 'equal' | 'different' | 'onlyBefore' | 'onlyAfter'> {
  const fa = listFiles(a);
  const fb = new Set(listFiles(b));
  const r = {
    files: fa.length,
    equal: 0,
    different: [] as string[],
    onlyBefore: [] as string[],
    onlyAfter: [] as string[],
  };
  for (const f of fa) {
    if (!fb.has(f)) {
      r.onlyBefore.push(f);
      continue;
    }
    fb.delete(f);
    const x = sha256Hex(normalizeTiming(f, readFileSync(join(a, f))));
    const y = sha256Hex(normalizeTiming(f, readFileSync(join(b, f))));
    if (x === y) r.equal++;
    else r.different.push(f);
  }
  r.onlyAfter = [...fb];
  return r;
}

export { catalogAfterMove };

export async function checkProfilesMove(
  root: string,
  opts: { games?: string[]; log?: (m: string) => void; keep?: boolean; bytesOnly?: boolean } = {},
): Promise<ProfilesCheck> {
  const log = opts.log ?? ((): void => {});
  const real = vnboboPaths(root);
  const localProfiles = resolve(root, PRIVACY_PATHS.profiles);
  const state = assessProfiles(root);
  const profilesIdentical = state.identical;
  // estado errado ou perfis diferentes: para ANTES de importar (nada a comparar com segurança)
  if (state.problems.length || opts.bytesOnly) {
    writeRecord(root, state);
    return { state, games: [], profilesIdentical, ok: state.problems.length === 0 };
  }
  writeRecord(root, state);

  const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-l1-perfis-'));
  try {
    const catalogDir = join(tmp, 'catalogo');
    mkdirSync(catalogDir);
    const original = JSON.parse(readFileSync(real.catalog, 'utf8')) as Record<string, unknown>;
    const after = catalogAfterMove(original);
    writeFileSync(join(catalogDir, 'games.json'), `${JSON.stringify(after, null, 2)}\n`);
    // `profiles/` relativo ao catálogo = CÓPIA byte a byte de `local/profiles` (como ficará: local/games.json +
    // local/profiles). Cópia e não junção: apagar a pasta temporária nunca pode alcançar o `local/` de verdade.
    cpSync(localProfiles, join(catalogDir, 'profiles'), { recursive: true });
    const pathsFor = (catalog: string, projects: string): VnboboPaths => ({
      ...real,
      catalog,
      projects,
      dist: join(tmp, 'dist'),
      cache: join(tmp, 'cache'),
      fidelity: join(tmp, 'fidelity'),
    });
    const before = pathsFor(real.catalog, join(tmp, 'antes'));
    const later = pathsFor(join(catalogDir, 'games.json'), join(tmp, 'depois'));
    const ids = opts.games ?? Object.keys(original).filter((k) => !k.startsWith('$'));
    const games: GameCheck[] = [];
    for (const id of ids) {
      const t0 = performance.now();
      for (const p of [before, later]) {
        const patches = join(real.projects, id, 'patches');
        if (existsSync(patches)) cpSync(patches, join(p.projects, id, 'patches'), { recursive: true });
      }
      // depois da mudança os dois lados já leem local/profiles: comparar seria vazio — só o --no-write conta
      const compare = state.state === 'antes';
      log(`${id}: importando com o perfil ${compare ? 'embutido' : 'do catálogo'}…`);
      const a = await importGame(id, { paths: before, now: () => FIXED_NOW });
      const b = compare
        ? (log(`${id}: importando com o perfil por caminho…`),
          await importGame(id, { paths: later, now: () => FIXED_NOW }))
        : a;
      const cmp = compareDirs(a.outDir, b.outDir);
      let noWriteOk = true;
      let noWriteError: string | undefined;
      try {
        await importGame(id, { paths: later, write: false, now: () => FIXED_NOW });
      } catch (e) {
        noWriteOk = false;
        noWriteError = (e as Error).message;
      }
      const g = (original[id] ?? {}) as { profile?: string };
      const gAfter = (after[id] ?? {}) as { profile?: string };
      games.push({
        id,
        profileBefore: g.profile ?? '',
        profileAfter: gAfter.profile ?? '',
        fromBefore: a.profileFrom.startsWith('embutido:')
          ? a.profileFrom
          : relative(root, a.profileFrom).split(sep).join('/'),
        fromAfter: b.profileFrom.startsWith('embutido:')
          ? b.profileFrom
          : relative(catalogDir, b.profileFrom).split(sep).join('/'),
        ...cmp,
        noWriteOk,
        ...(noWriteError ? { noWriteError } : {}),
        ms: Math.round(performance.now() - t0),
      });
      // libera o disco do jogo antes do próximo (o SUB grava ~600 MB por lado)
      rmSync(join(before.projects, id), { recursive: true, force: true });
      rmSync(join(later.projects, id), { recursive: true, force: true });
    }
    const ok =
      games.every(
        (g) => g.different.length === 0 && g.onlyBefore.length === 0 && g.onlyAfter.length === 0 && g.noWriteOk,
      ) && state.problems.length === 0;
    return { state, games, profilesIdentical, ok };
  } finally {
    if (!opts.keep) rmSync(tmp, { recursive: true, force: true });
  }
}
