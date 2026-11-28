/**
 * Gera o PEDIDO do L1 em forma de diff unificado (PLANO_F7 L1: "a MUDANÇA nos arquivos existentes vira pedido"):
 * compara a pasta de TRABALHO `local/.cache/l1/novo/<caminho no repositório>` (as versões propostas, escritas pelo
 * L1) com os arquivos atuais do repositório e grava `tools/privacy/pedidos/<nome>.patch`. Só `git diff --no-index`
 * (leitura). Arquivo a APAGAR não entra no diff (o conteúdo — ex. um perfil de jogo — iria junto): fica na lista
 * `<nome>.apagar` (um caminho por linha).
 *
 * O arquiteto aplica com `git apply tools/privacy/pedidos/<nome>.patch` (+ apaga os da lista); a exportação aplica
 * na CÓPIA enquanto isso não acontece (`export.ts`). O pedido do CATÁLOGO (privado, fora do repositório) é a função
 * `catalogAfterMove` — aplicada junto com o patch (sem ela, `vnbobo import subteste` não acha mais o perfil).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { GAME_PROFILE_IDS, PRIVACY_PATHS } from './config.ts';

export const PEDIDOS_WORK_DIR = 'local/.cache/l1/novo';

/**
 * O catálogo (`local/games.json`) DEPOIS da mudança: o perfil de cada jogo do autor passa a ser um CAMINHO relativo
 * à pasta do catálogo (`profiles/<jogo>.json` → `local/profiles/<jogo>.json`; `local/profiles/…` daria
 * `local/local/…`). Só o campo `profile`; o resto fica igual.
 */
export function catalogAfterMove(catalog: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [id, game] of Object.entries(catalog)) {
    if (id.startsWith('$') || !game || typeof game !== 'object') {
      out[id] = game;
      continue;
    }
    const g = game as { profile?: string };
    out[id] = g.profile && GAME_PROFILE_IDS.includes(g.profile) ? { ...g, profile: `profiles/${g.profile}.json` } : g;
  }
  return out;
}

const toPosix = (p: string): string => p.split(sep).join('/');

function walk(dir: string): string[] {
  const out: string[] = [];
  const go = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) go(p);
      else if (e.isFile()) out.push(toPosix(relative(dir, p)));
    }
  };
  if (existsSync(dir)) go(dir);
  return out.sort();
}

/** Diff unificado de um arquivo (cabeçalhos `a/<caminho>` e `b/<caminho>`; arquivo novo = `/dev/null`). */
export function diffFile(root: string, work: string, path: string): string {
  const current = join(root, path);
  const proposed = join(work, path);
  const r = spawnSync(
    'git',
    ['diff', '--no-index', '--no-color', '--no-prefix', '-U3', existsSync(current) ? current : '/dev/null', proposed],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0 && r.status !== 1) throw new Error(`git diff falhou em ${path}: ${r.stderr}`);
  if (!r.stdout) return '';
  const lines = r.stdout.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [`diff --git a/${path} b/${path}`];
  let inHeader = true;
  for (const l of lines) {
    if (inHeader) {
      if (l.startsWith('--- ')) out.push(l.includes('/dev/null') ? '--- /dev/null' : `--- a/${path}`);
      else if (l.startsWith('+++ ')) {
        out.push(`+++ b/${path}`);
        inHeader = false;
      } else if (l.startsWith('new file mode')) out.push(l);
      continue;
    }
    out.push(l);
  }
  return out.join('\n').replace(/\n+$/, '\n');
}

/** Gera `<pedidos>/<nome>.patch` (+ `.apagar`). Devolve os arquivos do pedido. */
export function writePedido(
  root: string,
  name: string,
  toDelete: readonly string[] = [],
): { files: string[]; patch: string } {
  const work = resolve(root, PEDIDOS_WORK_DIR);
  const files = walk(work);
  const parts = files.map((f) => diffFile(root, work, f)).filter(Boolean);
  const dir = resolve(root, PRIVACY_PATHS.pedidos);
  mkdirSync(dir, { recursive: true });
  const patch = join(dir, `${name}.patch`);
  writeFileSync(patch, parts.join(''));
  const del = join(dir, `${name}.apagar`);
  if (toDelete.length) writeFileSync(del, `${toDelete.join('\n')}\n`);
  return { files, patch };
}

/** Caminhos da lista `.apagar` (vazia se não houver). */
export function readDeleteList(file: string): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}
