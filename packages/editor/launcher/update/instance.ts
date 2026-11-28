/**
 * UM atualizador por pacote (a rota `dev/update-route.ts` e a entrada `launcher/updatable.ts` falam com o
 * mesmo), achado pela pasta da versão em uso (`RouteContext.repoRoot` no pacote = `versoes/<versão>`). Fora do
 * pacote com versões (repositório, `npm run dev`, pacote antigo) não há atualizador: a rota responde "repo" e a
 * página fica em silêncio. O reinício (fechar o servidor e sair com 75) é registrado pela entrada do pacote.
 */
import { resolve } from 'node:path';
import { userAgentFor } from './config.ts';
import { detectLayout } from './layout.ts';
import { createUpdateTransport } from './transport.ts';
import { createUpdater, type RestartRequest, type Updater } from './updater.ts';

type RestartHandler = (req: RestartRequest) => Promise<void> | void;

const updaters = new Map<string, Updater | null>();
let restartHandler: RestartHandler | null = null;

/** A entrada do pacote registra como reiniciar (sem isto, Atualizar/Voltar recusam antes de mexer). */
export function setRestartHandler(fn: RestartHandler | null): void {
  restartHandler = fn;
}

/** O atualizador do pacote cuja versão em uso está em `versionDir` (`null` = fora do pacote com versões). */
export function updaterFor(versionDir: string, log?: (m: string) => void): Updater | null {
  const key = resolve(versionDir).toLowerCase();
  if (updaters.has(key)) return updaters.get(key) ?? null;
  const found = detectLayout(resolve(versionDir));
  const updater = found
    ? createUpdater({
        layout: found.layout,
        version: found.version,
        transport: createUpdateTransport({ userAgent: userAgentFor(found.version) }),
        restart: (req) => restartHandler?.(req),
        canRestart: () => restartHandler !== null,
        ...(log ? { log } : {}),
      })
    : null;
  updaters.set(key, updater);
  return updater;
}

/** Testes: esquece os atualizadores criados. */
export function resetUpdaters(): void {
  updaters.clear();
  restartHandler = null;
}
