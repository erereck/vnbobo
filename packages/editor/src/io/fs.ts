/**
 * Sistema de arquivos de uma PASTA DE PROJETO, visto pelo editor (docs/EDITOR.md §8): a mesma
 * interface mínima para o servidor local (HTTP), a pasta do computador (File System Access) e a
 * memória (testes, projeto novo). A gravação em DUAS FASES (`commit.ts`) e a recuperação ao abrir
 * são escritas UMA vez sobre ela — e o teste de falha injetada (`faultyFs`) vale para todas.
 *
 * Caminhos: RELATIVOS à pasta do projeto, com `/` (os mesmos de `Section.file`/`AssetEntry.file`).
 * Cada operação é atômica sozinha (a escrita substitui o arquivo inteiro ou não acontece: o
 * `createWritable` do navegador grava num `.crswap` e troca no `close`; o servidor grava num
 * arquivo temporário e renomeia). O que NÃO é atômico — várias operações seguidas — é problema do
 * `commit.ts`.
 */

export interface ProjectFs {
  /** Bytes do arquivo, ou `null` se ele não existe. */
  read(path: string): Promise<Uint8Array | null>;
  /** Cria ou substitui o arquivo inteiro (cria as pastas que faltam). */
  write(path: string, data: Uint8Array): Promise<void>;
  /** Move `from` para `to`, SUBSTITUINDO `to` se existir. */
  move(from: string, to: string): Promise<void>;
  /** Apaga o arquivo (sem erro se ele não existe). */
  remove(path: string): Promise<void>;
  /**
   * Arquivos sob `dir` (`''` = a pasta inteira), recursivo, caminhos relativos à pasta do projeto.
   * Opcional: Salvar como (cópia da pasta) e a limpeza de `.tmp` soltos.
   */
  list?(dir: string): Promise<string[]>;
  /** SHA-256 (hex) do arquivo sem trazer os bytes (servidor); `null` se não existe. Opcional. */
  hash?(path: string): Promise<string | null>;
  /**
   * Faz o commit em DUAS FASES inteiro do lado de lá (servidor local: um pedido em vez de ~6 idas e
   * voltas), com o MESMO protocolo e o MESMO manifesto de `commit.ts` — a recuperação de uma queda
   * no meio é a de sempre. Opcional: sem ele, `commitFiles` faz as operações uma a uma.
   */
  commit?(
    files: readonly { path: string; data: Uint8Array; sha256: string }[],
    remove: readonly string[],
  ): Promise<{ serverMs?: Record<string, number> } | void>;
  /**
   * Gravação em DOIS pedidos (servidor local) — o mesmo protocolo de `commit.ts`, em duas metades:
   * `prepare` confere do lado de lá o SHA-256 esperado de cada arquivo (concorrência otimista; diverge
   * = `{ conflicts }` e nada é escrito), VALIDA e faz as fases 0–1 (manifesto `writing` + `.tmp`);
   * enquanto isso o editor confere a integridade do projeto; `finish` faz o commit (fases 2–4) e
   * `abort` desfaz (apaga os `.tmp`). Opcional: sem ele, `commit`/as operações uma a uma.
   */
  prepare?(
    files: readonly { path: string; data: Uint8Array; sha256: string }[],
    remove: readonly string[],
    expect: Readonly<Record<string, string | null>> | null,
  ): Promise<{ token: string; serverMs?: Record<string, number> } | { conflicts: string[] }>;
  finish?(token: string): Promise<{ serverMs?: Record<string, number> } | void>;
  abort?(token: string): Promise<void>;
  /**
   * O destino VALIDA o conteúdo antes de aceitar (o servidor local roda `validateProject`/
   * `validateSectionFile`/`validatePatchFile` em cada arquivo): a gravação não repete a validação dos
   * arquivos (a integridade do projeto continua do lado do editor).
   */
  readonly validates?: boolean;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

export function textBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function bytesText(data: Uint8Array): string {
  return decoder.decode(data);
}

export async function readText(fs: ProjectFs, path: string): Promise<string | null> {
  const data = await fs.read(path);
  return data ? bytesText(data) : null;
}

export function writeText(fs: ProjectFs, path: string, text: string): Promise<void> {
  return fs.write(path, textBytes(text));
}

/** Caminho relativo válido (sem `..`, `\`, `:`, raiz, segmento vazio ou byte nulo). */
export function isSafeRelPath(path: string): boolean {
  if (!path || path.startsWith('/') || /[\\:\0]/.test(path)) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

export function assertSafePath(path: string): void {
  if (!isSafeRelPath(path)) throw new Error(`Caminho inválido no projeto: ${JSON.stringify(path)}`);
}

/** Sistema de arquivos em memória (testes, projeto novo antes de ter pasta). */
export interface MemoryFs extends ProjectFs {
  readonly files: Map<string, Uint8Array>;
}

export function createMemoryFs(initial: Record<string, string | Uint8Array> = {}): MemoryFs {
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(initial)) files.set(k, typeof v === 'string' ? textBytes(v) : v);
  return {
    files,
    async read(path) {
      assertSafePath(path);
      const d = files.get(path);
      return d ? d.slice() : null;
    },
    async write(path, data) {
      assertSafePath(path);
      files.set(path, data.slice());
    },
    async move(from, to) {
      assertSafePath(from);
      assertSafePath(to);
      const d = files.get(from);
      if (!d) throw new Error(`Arquivo não encontrado: ${from}`);
      files.set(to, d);
      files.delete(from);
    },
    async remove(path) {
      assertSafePath(path);
      files.delete(path);
    },
    async list(dir) {
      const prefix = dir ? `${dir.replace(/\/$/, '')}/` : '';
      return [...files.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

/** Erro lançado pelo `faultyFs` (falha injetada). */
export class InjectedFault extends Error {
  override name = 'InjectedFault';
}

/**
 * Embrulho que FALHA na k-ésima operação de escrita (`write`/`move`/`remove`; 0 = a primeira) —
 * o teste de atomicidade da gravação (docs/EDITOR.md §8.3: reabrir dá o documento antigo inteiro
 * ou o novo inteiro, nunca a mistura). `count()` diz quantas operações de escrita passaram.
 * Leituras nunca falham. A operação que falha NÃO acontece (como uma queda antes de ela começar).
 */
export function faultyFs(
  inner: ProjectFs,
  failAt: number,
): ProjectFs & { count(): number; failed(): boolean; log: string[] } {
  let n = 0;
  let failed = false;
  const log: string[] = [];
  const gate = (op: string): void => {
    if (n === failAt) {
      failed = true;
      throw new InjectedFault(`falha injetada na operação ${n} (${op})`);
    }
    n++;
    log.push(op);
  };
  return {
    log,
    count: () => n,
    failed: () => failed,
    read: (p) => inner.read(p),
    async write(p, d) {
      gate(`write ${p}`);
      await inner.write(p, d);
    },
    async move(a, b) {
      gate(`move ${a} -> ${b}`);
      await inner.move(a, b);
    },
    async remove(p) {
      gate(`remove ${p}`);
      await inner.remove(p);
    },
    ...(inner.list ? { list: (d: string) => (inner.list as NonNullable<ProjectFs['list']>)(d) } : {}),
    ...(inner.hash ? { hash: (p: string) => (inner.hash as NonNullable<ProjectFs['hash']>)(p) } : {}),
  };
}
