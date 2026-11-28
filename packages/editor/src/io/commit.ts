/**
 * Gravação ATÔMICA de vários arquivos — commit em DUAS FASES, recuperável SÓ pelo disco
 * (docs/EDITOR.md §8.3; revisão 2: o diário no IndexedDB pode ter sido limpo, o manifesto não).
 *
 *   0. `.novelo-save.json` com `state: "writing"` (a lista de `.tmp`, os destinos e o SHA-256 de cada um);
 *   1. cada arquivo novo em `<destino>.tmp` (o chamador ordena: assets, seções, `project.json` por último);
 *   2. o manifesto passa a `state: "committed"` — o PONTO DE COMMIT (uma escrita atômica);
 *   3. cada troca (`move` do `.tmp` para o destino) e os arquivos que saíram (`remove`);
 *   4. apaga o manifesto.
 *
 * Ao ABRIR (`recoverPendingSave`, antes de ler qualquer coisa): manifesto `committed` → termina as
 * trocas que faltam (conferindo o SHA-256 de cada `.tmp`) e apaga o que saiu; manifesto `writing`
 * (ou ilegível) → apaga os `.tmp` — a gravação não chegou a valer, o projeto é o anterior inteiro.
 * Uma queda em QUALQUER passo deixa o documento antigo inteiro ou o novo inteiro, nunca a mistura
 * (teste com falha injetada em cada operação: `test/io-commit.test.ts`).
 *
 * O manifesto com `writing` ANTES dos `.tmp` (em vez de procurar `.tmp` soltos pela pasta) faz a
 * limpeza funcionar também onde listar a pasta é caro ou impossível (servidor sem listagem).
 */
import { bytesText, textBytes, type ProjectFs } from './fs.ts';
import { sha256Hex } from './hash.ts';

export const SAVE_MANIFEST = '.novelo-save.json';
export const TMP_SUFFIX = '.tmp';
export const MANIFEST_FORMAT = 'novelo-save/1';

export interface SaveManifest {
  format: typeof MANIFEST_FORMAT;
  state: 'writing' | 'committed';
  /** Quando a gravação começou (ISO). */
  at: string;
  /** Identificador desta gravação (o servidor local confirma/desfaz a gravação preparada por ele). */
  id?: string;
  /** Arquivos gravados: destino + SHA-256 do conteúdo (o `.tmp` é `<path>.tmp`). */
  files: { path: string; sha256: string }[];
  /** Arquivos apagados DEPOIS das trocas (seções que saíram). */
  remove: string[];
}

export interface CommitFile {
  path: string;
  data: Uint8Array;
  /** SHA-256 já calculado (evita refazer). */
  sha256?: string;
}

export interface CommitResult {
  /** SHA-256 de cada arquivo gravado (o novo "hash do disco"). */
  hashes: Map<string, string>;
  /** Operações de escrita feitas no sistema de arquivos. */
  operations: number;
  /** Tempo do lado do destino, quando ele diz (servidor local: `Server-Timing`). */
  serverMs?: Record<string, number>;
}

function manifestBytes(m: SaveManifest): Uint8Array {
  // JSON simples (o manifesto não é documento do projeto; não precisa da serialização canônica)
  return textBytes(`${JSON.stringify(m, null, 2)}\n`);
}

/**
 * Fases 0–1: o manifesto `writing` e os `.tmp` (em paralelo — o ponto de commit é o manifesto).
 * Até `finishCommit`, nada mudou para quem abre o projeto (a recuperação apaga os `.tmp`).
 */
export async function prepareCommit(
  fs: ProjectFs,
  files: readonly (CommitFile & { sha256: string })[],
  remove: readonly string[],
  now: () => Date = () => new Date(),
  id?: string,
): Promise<SaveManifest> {
  const manifest: SaveManifest = {
    format: MANIFEST_FORMAT,
    state: 'writing',
    at: now().toISOString(),
    ...(id ? { id } : {}),
    files: files.map((f) => ({ path: f.path, sha256: f.sha256 })),
    remove: [...remove],
  };
  await fs.write(SAVE_MANIFEST, manifestBytes(manifest));
  await Promise.all(files.map((f) => fs.write(f.path + TMP_SUFFIX, f.data)));
  return manifest;
}

/** Fases 2–4: o manifesto `committed` (PONTO DE COMMIT), as trocas, os apagados e o fim do manifesto. */
export async function finishCommit(fs: ProjectFs, manifest: SaveManifest): Promise<void> {
  await fs.write(SAVE_MANIFEST, manifestBytes({ ...manifest, state: 'committed' }));
  await Promise.all(manifest.files.map((f) => fs.move(f.path + TMP_SUFFIX, f.path)));
  await Promise.all(manifest.remove.map((r) => fs.remove(r)));
  await fs.remove(SAVE_MANIFEST);
}

/** Lê o manifesto pendente do disco (`null` = nenhum ou ilegível). */
export async function readSaveManifest(fs: ProjectFs): Promise<SaveManifest | null> {
  const raw = await fs.read(SAVE_MANIFEST);
  return raw ? parseManifest(raw) : null;
}

/**
 * Grava `files` e apaga `remove` atomicamente (ver o topo). Lança se uma operação falhar — o que
 * já foi feito é desfeito ou concluído pelo `recoverPendingSave` da próxima abertura (ou de uma
 * nova tentativa de gravação, que começa por ele).
 */
export async function commitFiles(
  fs: ProjectFs,
  files: readonly CommitFile[],
  remove: readonly string[] = [],
  now: () => Date = () => new Date(),
): Promise<CommitResult> {
  const hashes = new Map<string, string>();
  for (const f of files) hashes.set(f.path, f.sha256 ?? (await sha256Hex(f.data)));
  if (!files.length && !remove.length) return { hashes, operations: 0 };
  if (fs.commit) {
    // o destino faz as mesmas fases do lado de lá (servidor local: `dev/project-write.ts`)
    const r = await fs.commit(
      files.map((f) => ({ path: f.path, data: f.data, sha256: hashes.get(f.path) as string })),
      remove,
    );
    return { hashes, operations: 1, ...(r?.serverMs ? { serverMs: r.serverMs } : {}) };
  }
  // dentro de cada fase as operações são independentes (o PONTO DE COMMIT é o manifesto): em paralelo
  const manifest = await prepareCommit(
    fs,
    files.map((f) => ({ ...f, sha256: hashes.get(f.path) as string })),
    remove,
    now,
  );
  await finishCommit(fs, manifest);
  return { hashes, operations: 3 + 2 * files.length + remove.length };
}

export interface RecoveryResult {
  /** `none` = nada pendente; `completed` = gravação concluída; `rolledBack` = `.tmp` apagados. */
  status: 'none' | 'completed' | 'rolledBack';
  /**
   * Arquivos que a recuperação TOCOU ou confirmou: na conclusão, todos os do manifesto que estão no
   * lugar (trocados agora ou já antes da queda) e os apagados; no desfazer, os `.tmp` apagados. Quem
   * guarda o hash do disco (a sessão de gravação) relê estes.
   */
  files: string[];
  /** Problemas (um `.tmp` corrompido, um destino diferente do esperado) — avisos para a barra. */
  problems: string[];
}

function parseManifest(data: Uint8Array): SaveManifest | null {
  try {
    const m = JSON.parse(bytesText(data)) as Partial<SaveManifest>;
    if (m.format !== MANIFEST_FORMAT || (m.state !== 'writing' && m.state !== 'committed')) return null;
    if (!Array.isArray(m.files) || !Array.isArray(m.remove)) return null;
    for (const f of m.files) if (typeof f?.path !== 'string' || typeof f.sha256 !== 'string') return null;
    return m as SaveManifest;
  } catch {
    return null;
  }
}

/**
 * Termina ou desfaz uma gravação interrompida (ver o topo). Roda ANTES de ler o projeto e antes
 * de cada gravação. Idempotente: uma queda no meio da recuperação é recuperada na próxima.
 */
export async function recoverPendingSave(fs: ProjectFs): Promise<RecoveryResult> {
  const raw = await fs.read(SAVE_MANIFEST);
  if (!raw) return { status: 'none', files: [], problems: [] };
  const manifest = parseManifest(raw);
  const problems: string[] = [];
  const touched: string[] = [];
  if (!manifest || manifest.state === 'writing') {
    // a gravação não chegou ao ponto de commit: o projeto em disco é o ANTERIOR, inteiro
    for (const f of manifest?.files ?? []) {
      if (await fs.read(f.path + TMP_SUFFIX)) {
        await fs.remove(f.path + TMP_SUFFIX);
        touched.push(f.path);
      }
    }
    if (!manifest) problems.push('Manifesto de gravação ilegível: a gravação interrompida foi descartada.');
    await fs.remove(SAVE_MANIFEST);
    return { status: 'rolledBack', files: touched, problems };
  }
  for (const f of manifest.files) {
    const tmp = await fs.read(f.path + TMP_SUFFIX);
    if (tmp) {
      if ((await sha256Hex(tmp)) === f.sha256) {
        await fs.move(f.path + TMP_SUFFIX, f.path);
        touched.push(f.path);
      } else {
        problems.push(`${f.path}: o arquivo temporário não confere com o manifesto (não foi usado).`);
        await fs.remove(f.path + TMP_SUFFIX);
      }
      continue;
    }
    // já trocado antes da queda? o destino precisa ser o esperado
    const cur = await fs.read(f.path);
    if (!cur || (await sha256Hex(cur)) !== f.sha256) {
      problems.push(`${f.path}: não foi possível concluir a gravação interrompida deste arquivo.`);
    } else touched.push(f.path);
  }
  for (const r of manifest.remove) {
    await fs.remove(r);
    touched.push(r);
  }
  await fs.remove(SAVE_MANIFEST);
  return { status: 'completed', files: touched, problems };
}
