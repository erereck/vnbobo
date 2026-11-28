/**
 * ALVOS da varredura (F7_DESENHO §16): a árvore candidata do repositório (versionados + não ignorados, menos os
 * apagados e as exclusões da exportação), uma pasta (bundle, site, árvore exportada) ou um `.zip` (pacote portátil,
 * parte da atualização). Só leitura. `git` só em modo leitura (`ls-files`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gunzipSync, unzipSync } from 'fflate';
import { matchesGlob } from './allowlist.ts';
import { PRIVACY_CONFIG } from './config.ts';

export interface SourceFile {
  /** Caminho relativo à raiz do alvo, com `/`. */
  path: string;
  size: number;
  read(): Uint8Array;
  /** Pacote de terceiros (`node_modules/**`, `node.exe`): só as regras "duras". */
  thirdParty: boolean;
}

export interface Target {
  name: string;
  kind: 'arvore' | 'pasta' | 'zip' | 'memoria';
  /** Pasta ou arquivo de origem (para mensagens). */
  origin: string;
  files: SourceFile[];
}

const toPosix = (p: string): string => p.split(sep).join('/');

/**
 * Terceiros: pacotes do npm, o `node.exe`, o `package-lock.json` (metadados dos pacotes, com e-mail dos autores) e as
 * licenças das fontes livres copiadas para o site (`fonts/LICENSE-*.txt`, `LICENSES.txt`: o OFL traz o e-mail de quem
 * desenhou a fonte). W15 (AC1): também os AVISOS DE LICENÇA gerados (`LICENSES.txt` na raiz do site/player,
 * `THIRD_PARTY.txt` do pacote portátil — copyright e e-mail dos autores dos pacotes), o `node/LICENSE` do portátil e os
 * textos oficiais versionados em `packages/editor/launcher/licenses/` (o do Node.js lista centenas de autores).
 */
export const isThirdParty = (path: string): boolean =>
  /(^|\/)node_modules\//.test(path) ||
  /(^|\/)node\.exe$/i.test(path) ||
  /(^|\/)package-lock\.json$/.test(path) ||
  /(^|\/)fonts\/LICENSES?(-[^/]*)?\.txt$/i.test(path) ||
  /(^|\/)(LICENSES|THIRD_PARTY)\.txt$/.test(path) ||
  /(^|\/)node\/LICENSE$/.test(path) ||
  /(^|\/)launcher\/licenses\/[^/]+\.txt$/.test(path);

/**
 * Arquivos da árvore de trabalho que a exportação levaria: `git ls-files -c -o --exclude-standard` (versionados +
 * novos não ignorados) menos os apagados. Sem Git: percorre a pasta pulando `.git`, `node_modules`, `dist`, `local`,
 * `.cache`.
 */
export function repoFiles(
  root: string,
  opts: { trackedOnly?: boolean } = {},
): { files: string[]; deleted: string[]; via: 'git' | 'pasta' } {
  try {
    const run = (args: string[]): string[] =>
      execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .split('\0')
        .filter(Boolean);
    const deleted = run(['ls-files', '-z', '-d']);
    const gone = new Set(deleted);
    const list = opts.trackedOnly
      ? run(['ls-files', '-z', '-c'])
      : run(['ls-files', '-z', '-c', '-o', '--exclude-standard']);
    const files = [...new Set(list)].filter((f) => !gone.has(f));
    return { files: files.sort(), deleted, via: 'git' };
  } catch {
    const skip = new Set(['.git', 'node_modules', 'dist', 'local', '.cache', 'coverage']);
    const out: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (skip.has(e.name)) continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) out.push(toPosix(relative(root, p)));
      }
    };
    walk(root);
    return { files: out.sort(), deleted: [], via: 'pasta' };
  }
}

function fileSource(abs: string, path: string): SourceFile {
  return { path, size: statSync(abs).size, read: () => readFileSync(abs), thirdParty: isThirdParty(path) };
}

/** A árvore candidata do repositório, menos `exclude` (globs). `nul` (nome reservado do Windows) nunca é lido. */
export function treeTarget(
  root: string,
  exclude: readonly string[] = [],
  opts: { trackedOnly?: boolean; name?: string } = {},
): Target & { excluded: string[] } {
  const { files } = repoFiles(root, opts);
  const excluded: string[] = [];
  const kept: SourceFile[] = [];
  for (const f of files) {
    if (matchesGlob(f, exclude) || f === 'nul') {
      excluded.push(f);
      continue;
    }
    const abs = join(root, f);
    if (!existsSync(abs)) continue;
    kept.push(fileSource(abs, f));
  }
  return { name: opts.name ?? 'arvore', kind: 'arvore', origin: root, files: kept, excluded };
}

/**
 * Todos os arquivos de uma pasta (bundle, site, árvore exportada). `skipDirs` = nomes de pasta pulados; `skipFile`
 * = arquivos que não são distribuídos (ex. os `.map`, que o build do site e o pacote portátil tiram). Junções não
 * são seguidas.
 */
export function dirTarget(
  dir: string,
  name: string,
  skipDirs: readonly string[] = [],
  skipFile?: (path: string) => boolean,
): Target {
  const out: SourceFile[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (skipDirs.includes(e.name)) continue;
      const p = join(d, e.name);
      const rel = toPosix(relative(dir, p));
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && !skipFile?.(rel)) out.push(fileSource(p, rel));
    }
  };
  walk(dir);
  out.sort((a, b) => a.path.localeCompare(b.path));
  return { name, kind: 'pasta', origin: dir, files: out };
}

/** As entradas de um `.zip` (na memória: o portátil tem ~136 MB descompactado). */
export function zipTarget(zipFile: string, name: string): Target {
  const entries = unzipSync(readFileSync(zipFile));
  const files: SourceFile[] = [];
  for (const [path, bytes] of Object.entries(entries)) {
    if (path.endsWith('/')) continue;
    files.push({ path, size: bytes.length, read: () => bytes, thirdParty: isThirdParty(path) });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { name, kind: 'zip', origin: zipFile, files };
}

/** Alvo em memória (testes, partes da atualização montadas na hora). */
export function memoryTarget(name: string, files: Record<string, Uint8Array | string>): Target {
  const enc = new TextEncoder();
  return {
    name,
    kind: 'memoria',
    origin: name,
    files: Object.entries(files).map(([path, v]) => {
      const bytes = typeof v === 'string' ? enc.encode(v) : v;
      return { path, size: bytes.length, read: () => bytes, thirdParty: isThirdParty(path) };
    }),
  };
}

/** Separador do caminho de um arquivo DENTRO de um compactado (`pasta/x.zip!/dentro/y.txt`). */
export const ARCHIVE_SEP = '!/';

/** `.zip` (e os formatos do Office, que são zip) ou `.gz`, pelos bytes (pega o renomeado). */
export function archiveKind(bytes: Uint8Array): 'zip' | 'gz' | undefined {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'zip';
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gz';
  return undefined;
}

/**
 * As entradas de um compactado que está DENTRO de um alvo (zip numa pasta, `.gz`, `.docx`/`.xlsx`), como arquivos
 * `<caminho>!/<entrada>`. Só até `maxArchiveBytes` descompactados no total (o resto fica de fora e é contado);
 * compactado corrompido ou cifrado = `undefined` (o arquivo segue conferido só pelos bytes).
 */
export function expandArchive(
  parent: SourceFile,
  bytes: Uint8Array,
): { files: SourceFile[]; skipped: number } | undefined {
  const kind = archiveKind(bytes);
  if (!kind) return undefined;
  const child = (name: string, data: Uint8Array): SourceFile => {
    const path = `${parent.path}${ARCHIVE_SEP}${name}`;
    return { path, size: data.length, read: () => data, thirdParty: parent.thirdParty || isThirdParty(name) };
  };
  try {
    if (kind === 'gz') {
      const data = gunzipSync(bytes);
      if (data.length > PRIVACY_CONFIG.maxArchiveBytes) return { files: [], skipped: 1 };
      const base = parent.path.slice(parent.path.lastIndexOf('/') + 1).replace(/.(gz|tgz)$/i, '') || 'conteudo';
      return { files: [child(base, data)], skipped: 0 };
    }
    let total = 0;
    let skipped = 0;
    const entries = unzipSync(bytes, {
      filter: (e) => {
        if (e.name.endsWith('/')) return false;
        if (total + e.originalSize > PRIVACY_CONFIG.maxArchiveBytes) {
          skipped++;
          return false;
        }
        total += e.originalSize;
        return true;
      },
    });
    const files = Object.entries(entries).map(([name, data]) => child(name, data));
    files.sort((a, b) => a.path.localeCompare(b.path));
    return { files, skipped };
  } catch {
    return undefined;
  }
}
