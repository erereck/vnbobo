/**
 * Apoio dos testes do E04 (miniaturas, seções, Localizar): fonte que lê uma pasta do disco (a
 * CÓPIA do SUB numa pasta temporária — outros agentes reimportam `local/projects`).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectSource } from '../src/io/source.ts';
import { LOCAL_PROJECTS } from './support.ts';

/** Fonte que lê uma pasta do disco (só nos testes; no app é o servidor local ou a FS Access). */
export function folderSource(dir: string): ProjectSource {
  return {
    kind: 'directory',
    key: `test:${dir}`,
    label: dir,
    async readJson(path: string) {
      return JSON.parse(readFileSync(join(dir, path), 'utf8')) as unknown;
    },
    imageUrl: (ref: { asset: string }) => `test://${ref.asset}`,
    mediaUrl: (a: string) => `test://${a}`,
    fontCssUrl: () => null,
    writer: null,
    fs: null,
  } as unknown as ProjectSource;
}

export const SUB_REAL = join(LOCAL_PROJECTS, 'subteste');
export const HAS_SUB = existsSync(join(SUB_REAL, 'project.json'));

/**
 * Teto de tempo dos testes com o SUB inteiro: abrir + validar as 2.473 páginas leva ~1 s com a máquina
 * ociosa, mas com outros agentes disputando CPU e memória já mediu 47–58 s (portão de 13/10/2026).
 */
export const SUB_TEST_TIMEOUT_MS = 300_000;

/**
 * Tempo de CPU do processo (ms): menos sensível à máquina disputada que o relógio (mesmo critério do E01).
 * No Windows a resolução é de ~15,6 ms (chamadas curtas medem 0) — serve para tetos de centenas de ms.
 */
export function cpuMs(): number {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
}

/** Relógio e CPU de uma chamada (o portão confere a CPU; o relógio vai para o console). */
export function timed<T>(f: () => T): { value: T; wall: number; cpu: number } {
  const c = cpuMs();
  const t = performance.now();
  const value = f();
  return { value, wall: performance.now() - t, cpu: cpuMs() - c };
}

/** Cópia dos JSON do SUB numa pasta temporária (imagens não: os testes não as leem). */
export function copySub(): { dir: string; cleanup(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-e04-sub-'));
  cpSync(join(SUB_REAL, 'project.json'), join(dir, 'project.json'));
  cpSync(join(SUB_REAL, 'chapters'), join(dir, 'chapters'), { recursive: true });
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
