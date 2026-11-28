/**
 * R1 (F7) — o gancho do `app.ts` em 3 linhas (PLANO_F7 §2.1: ≤ 5 por gancho). `attachVersionToApp` monta o
 * `attachVersionRecovery` com as partes do app (a fonte versionada, o jogo, o resolvedor que troca de versão, a camada
 * de interface, a pasta `game/`) e põe o `dispose` na lista de limpeza do app; o log do app (F2) e o "guardar o projeto
 * e o manifesto novos" entram por `listen` (a linha seguinte do gancho — o 1º evento só chega depois de uma leitura da
 * rede, nunca antes dela).
 */
import { attachVersionRecovery, type AttachVersionOptions, type VersionRecovery } from './recovery.ts';

/** O log do app (`app.note`). */
export type VersionLog = NonNullable<AttachVersionOptions['log']>;
/** O app guarda o projeto e o manifesto da versão nova (os dele: "Baixar capítulo", rótulos dos saves…). */
export type VersionAdopt = NonNullable<AttachVersionOptions['adopt']>;

export interface AppVersionRecovery extends VersionRecovery {
  /** Liga o log e o "guardar" do app (chamar de novo troca os dois). */
  listen(log: VersionLog, adopt: VersionAdopt): void;
}

export function attachVersionToApp(
  source: AttachVersionOptions['source'],
  game: AttachVersionOptions['game'],
  resolver: AttachVersionOptions['resolver'],
  ui: AttachVersionOptions['ui'],
  gameBase: string,
  cleanups: (() => void)[],
): AppVersionRecovery {
  let log: VersionLog | null = null;
  let adopt: VersionAdopt | null = null;
  const rec = attachVersionRecovery({
    source,
    game,
    resolver,
    ui,
    gameBase,
    log: (level, message) => log?.(level, message),
    adopt: (project, manifest) => adopt?.(project, manifest),
  });
  cleanups.push(() => rec.dispose());
  return {
    ...rec,
    listen(l, a) {
      log = l;
      adopt = a;
    },
  };
}
