/**
 * Aplicador de diff unificado (o formato do `git diff`/`diff -u`), para os PEDIDOS do L1 (`tools/privacy/pedidos/*.patch`):
 * enquanto o arquiteto não aplica as mudanças nos arquivos dos outros, a exportação as aplica na CÓPIA — assim o
 * portão roda "com os pedidos aplicados" (PLANO_F7 L1 (c)/(d)) sem tocar no repositório.
 *
 * Sem "fuzz": o contexto de cada trecho tem de bater exatamente (procurado a partir da linha indicada, com
 * deslocamento); arquivo novo (`--- /dev/null`) e apagado (`+++ /dev/null`) são aceitos. Falhou = erro com o arquivo e o
 * trecho (nunca aplica pela metade: tudo é conferido antes de gravar).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface Hunk {
  oldStart: number;
  lines: string[];
}

export interface FilePatch {
  /** Caminho relativo (sem `a/`/`b/`); `null` = arquivo novo (old) ou apagado (new). */
  oldPath: string | null;
  newPath: string | null;
  hunks: Hunk[];
}

const stripPrefix = (p: string): string | null => {
  const path = p.split('\t')[0]?.trim() ?? '';
  if (path === '/dev/null') return null;
  return path.replace(/^[ab]\//, '');
};

/** Lê um diff unificado (um ou mais arquivos). */
export function parsePatch(text: string): FilePatch[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  // a quebra de linha final do arquivo NÃO é uma linha de contexto vazia
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const out: FilePatch[] = [];
  let cur: FilePatch | undefined;
  let hunk: Hunk | undefined;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i] as string;
    if (l.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      cur = { oldPath: stripPrefix(l.slice(4)), newPath: stripPrefix((lines[i + 1] as string).slice(4)), hunks: [] };
      out.push(cur);
      hunk = undefined;
      i++;
      continue;
    }
    const h = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(l);
    if (h && cur) {
      hunk = { oldStart: Number(h[1]), lines: [] };
      cur.hunks.push(hunk);
      continue;
    }
    if (hunk && (l.startsWith(' ') || l.startsWith('+') || l.startsWith('-'))) hunk.lines.push(l);
    else if (hunk && l === '\\ No newline at end of file') hunk.lines.push(l);
    else if (hunk && l === '') hunk.lines.push(' '); // linha vazia de contexto que um editor encurtou
  }
  return out;
}

/** Aplica os trechos num texto (lança se o contexto não bater). */
export function applyHunks(original: string, hunks: readonly Hunk[], label: string): string {
  const src = original === '' ? [] : original.replace(/\r\n/g, '\n').split('\n');
  const endsWithNewline = original === '' || original.endsWith('\n');
  if (original.endsWith('\n')) src.pop();
  const out: string[] = [];
  let pos = 0;
  for (const [k, h] of hunks.entries()) {
    const before = h.lines.filter((l) => l[0] === ' ' || l[0] === '-').map((l) => l.slice(1));
    const after = h.lines.filter((l) => l[0] === ' ' || l[0] === '+').map((l) => l.slice(1));
    const want = Math.max(0, h.oldStart - 1);
    const matchesAt = (at: number): boolean => before.every((l, j) => src[at + j] === l);
    let at = -1;
    for (let d = 0; d <= src.length; d++) {
      if (want + d <= src.length && want + d >= pos && matchesAt(want + d)) {
        at = want + d;
        break;
      }
      if (d > 0 && want - d >= pos && matchesAt(want - d)) {
        at = want - d;
        break;
      }
      if (want + d > src.length && want - d < pos) break;
    }
    if (at < 0) throw new Error(`${label}: o trecho ${k + 1} (linha ${h.oldStart}) não bate com o arquivo atual`);
    out.push(...src.slice(pos, at), ...after);
    pos = at + before.length;
  }
  out.push(...src.slice(pos));
  // "\ No newline at end of file" depois de uma linha que fica no arquivo novo (' ' ou '+') = sem quebra no fim
  const last = hunks.at(-1)?.lines ?? [];
  const i = last.lastIndexOf('\\ No newline at end of file');
  const newHasNoNewline = i > 0 && (last[i - 1]?.[0] === '+' || last[i - 1]?.[0] === ' ');
  if (out.length === 0) return '';
  return out.join('\n') + (endsWithNewline && !newHasNoNewline ? '\n' : '');
}

export interface ApplyResult {
  files: { path: string; action: 'alterado' | 'criado' | 'apagado' }[];
  /** Com `perFile`: arquivos cujo trecho não bateu (outro agente mexeu nele) — esses ficam como estavam. */
  failed: { path: string; error: string }[];
}

/**
 * Aplica um diff numa pasta. Padrão: confere TUDO antes de gravar qualquer arquivo (um trecho ruim = nada muda).
 * `perFile`: cada arquivo vale por si — o que não bate fica como estava e vai para `failed` (a exportação usa isto
 * numa árvore de trabalho VIVA, com outros agentes editando; o relatório lista o que faltou).
 */
export function applyPatchToDir(
  dir: string,
  patchText: string,
  label = 'patch',
  opts: { perFile?: boolean } = {},
): ApplyResult {
  const plan: { path: string; content: string | null; action: ApplyResult['files'][number]['action'] }[] = [];
  const failed: ApplyResult['failed'] = [];
  for (const fp of parsePatch(patchText)) {
    try {
      if (fp.newPath === null && fp.oldPath) {
        if (!existsSync(join(dir, fp.oldPath))) throw new Error(`${label}: ${fp.oldPath} não existe para apagar`);
        plan.push({ path: fp.oldPath, content: null, action: 'apagado' });
        continue;
      }
      const path = fp.newPath as string;
      if (fp.oldPath === null) {
        if (existsSync(join(dir, path))) throw new Error(`${label}: ${path} já existe (arquivo novo no pedido)`);
        plan.push({ path, content: applyHunks('', fp.hunks, `${label}: ${path}`), action: 'criado' });
        continue;
      }
      const file = join(dir, fp.oldPath);
      if (!existsSync(file)) throw new Error(`${label}: ${fp.oldPath} não existe`);
      plan.push({
        path,
        content: applyHunks(readFileSync(file, 'utf8'), fp.hunks, `${label}: ${fp.oldPath}`),
        action: 'alterado',
      });
    } catch (e) {
      if (!opts.perFile) throw e;
      failed.push({ path: fp.newPath ?? fp.oldPath ?? '?', error: (e as Error).message });
    }
  }
  for (const p of plan) {
    const file = join(dir, p.path);
    if (p.content === null) rmSync(file);
    else {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, p.content);
    }
  }
  return { files: plan.map((p) => ({ path: p.path, action: p.action })), failed };
}
