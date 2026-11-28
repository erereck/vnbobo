/**
 * `defineGame`: módulo com um CONTROLADOR por execução (estado limpo a cada entrada no slide).
 *
 * Um `GameModule` é um objeto único registrado no runtime; guardar estado em variáveis do módulo
 * vaza de uma execução para a outra (voltar ao slide, `retry`, outro slide com o mesmo módulo).
 * Aqui o estado mora no controlador que `create(ctx)` devolve, guardado por `ctx` (um por execução)
 * e jogado fora no `onExit`. Erros de `create`/`tick` sobem para o hospedeiro, que registra e segue
 * (o jogo nunca trava por um módulo; ver `docs/PLANO_F2.md` §1). Se `create` falhar, o módulo termina
 * como PULADO (`skip`) no quadro seguinte.
 */
import type { GameModule, ModuleContext } from '@vnbobo/runtime/core';

/** O que roda enquanto o módulo está ativo num slide. */
export interface GameController {
  /** Um quadro (`dt` em s, já limitado pelo runtime). */
  tick?(dt: number): void;
  /** Saída (resultado OU slide saiu): limpar o que não é do hospedeiro. O hospedeiro já desfaz clones, timers e controles. */
  exit?(): void;
  /** Modo dev: "vencer minigame" — deixar o estado coerente antes do `win` (ex. HP do inimigo 0). */
  devWin?(): void;
}

export interface GameSpec {
  /** = nome em `builtin:<id>` (o registro troca pelo `ModuleDecl.id` do projeto). */
  id: string;
  title?: string;
  /** Monta a execução (lê params/config, prepara objetos, liga controles) e devolve o controlador. */
  create(ctx: ModuleContext): GameController;
}

export function defineGame(spec: GameSpec): GameModule {
  const runs = new WeakMap<ModuleContext, GameController>();
  const m: GameModule = {
    id: spec.id,
    onEnter(ctx) {
      try {
        runs.set(ctx, spec.create(ctx));
      } catch (e) {
        // Não conseguiu começar (slide sem os objetos, esqueleto…): o jogo nunca trava (DIRECAO #20).
        // No próximo quadro o módulo termina como PULADO (`skip` = `onSkip ?? onWin`, o mesmo do cartão);
        // o erro sobe para o hospedeiro, que o registra nos ERROS do jogo (bot, painel, testes).
        try {
          ctx.after(0, () => ctx.go.end('skip'));
        } catch {
          // contexto sem timers (teste de esqueleto): só o erro
        }
        throw e;
      }
    },
    onTick(ctx, dt) {
      runs.get(ctx)?.tick?.(dt);
    },
    onExit(ctx) {
      const c = runs.get(ctx);
      runs.delete(ctx);
      c?.exit?.();
    },
    devWin(ctx) {
      runs.get(ctx)?.devWin?.();
    },
  };
  if (spec.title !== undefined) m.title = spec.title;
  return m;
}
