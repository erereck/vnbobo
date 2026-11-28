/**
 * Trava da integração (`.roteiro.lock` na pasta do roteiro — F8_DESENHO §3.5; ROTEIRO.md §8.2): só o `--integrar`
 * grava travamentos, e só com a trava. Uma 2ª integração ESPERA até o prazo (30 s) e sai com mensagem; trava de PID
 * morto é retomada com aviso. A trava guarda agente, PID e hora — nunca caminho. Dono: F8.03a.
 */
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CliError } from '../config.ts';

export const LOCK_FILE = '.roteiro.lock';

export interface FolderLockInfo {
  readonly agente: string;
  readonly pid: number;
  readonly hora: string;
}

export interface LockOptions {
  /** Quem integra (mensagens): `VNBOBO_AGENTE`, senão o usuário do sistema. */
  readonly agent: string;
  /** Prazo para esperar uma integração em andamento (padrão 30 s). */
  readonly waitMs?: number;
  readonly pollMs?: number;
  readonly log?: (message: string) => void;
  /** Relógio injetável (testes). */
  readonly now?: () => Date;
}

/** O processo ainda existe? (`kill 0` não mata: só pergunta; EPERM = existe, de outro usuário.) */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function readInfo(path: string): FolderLockInfo | null {
  try {
    const j = JSON.parse(readFileSync(path, 'utf8')) as Partial<FolderLockInfo>;
    return typeof j.pid === 'number'
      ? { agente: String(j.agente ?? '?'), pid: j.pid, hora: String(j.hora ?? '?') }
      : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Pega a trava da pasta do roteiro; devolve a função que a solta. */
export async function acquireFolderLock(folder: string, opts: LockOptions): Promise<() => void> {
  const path = join(folder, LOCK_FILE);
  const mine: FolderLockInfo = {
    agente: opts.agent,
    pid: process.pid,
    hora: (opts.now ?? (() => new Date()))().toISOString(),
  };
  const text = `${JSON.stringify(mine, null, 2)}\n`;
  const deadline = Date.now() + (opts.waitMs ?? 30_000);
  let waited = false;
  for (;;) {
    try {
      writeFileSync(path, text, { flag: 'wx' });
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
    const other = readInfo(path);
    if (other && !pidAlive(other.pid)) {
      opts.log?.(
        `Aviso: trava ${LOCK_FILE} de uma integração que não terminou (agente ${other.agente}, PID ${other.pid}, ${other.hora}): retomada.`,
      );
      try {
        unlinkSync(path);
      } catch {
        /* outro processo retomou antes: tenta de novo */
      }
      continue;
    }
    if (Date.now() >= deadline)
      throw new CliError(`outra integração está em andamento na pasta do roteiro (${LOCK_FILE})`, [
        other ? `agente ${other.agente}, PID ${other.pid}, desde ${other.hora}` : 'trava sem dono legível',
        'espere ela terminar e rode de novo (as gerações SEM --integrar não precisam da trava)',
      ]);
    if (!waited) {
      waited = true;
      opts.log?.(
        `Esperando outra integração terminar (${other ? `agente ${other.agente}, PID ${other.pid}` : LOCK_FILE})…`,
      );
    }
    await sleep(opts.pollMs ?? 200);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const now = readInfo(path);
    if (now && now.pid === mine.pid && now.hora === mine.hora)
      try {
        unlinkSync(path);
      } catch {
        /* já saiu */
      }
  };
}
