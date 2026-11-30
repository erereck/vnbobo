/**
 * Os SCRIPTS do projeto na prévia F5 do editor (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.5; ponto de extensão
 * `PREVIEW_HOOKS` do esqueleto, L01):
 *
 * - `gameOptions` → o carregador INJETADO (`GameOptions.scripts`, L02 m2): os módulos de script vêm da rota do
 *   servidor local (`code/live.ts`); **projeto sem a confiança do navegador = sem carregador** (o runtime mostra o
 *   cartão Vencer/Perder/Pular e registra; nenhum `import()` do script — critério (g));
 * - `start` → a sessão: (1) a RECARGA — o Salvar de um script (ou a edição de fora) troca o registro e reentra o slide
 *   (`Game.reloadScripts`) em ≤ 1 s; (2) o CONSOLE — os registros do jogo (`ctx.log`, erros com o slide/ação ou o
 *   arquivo:linha) e os disparos do modo dev vão para `preview/console.ts`; (3) o vigia de `scripts/` (VS Code).
 */
import type { GameEvent } from '@vnbobo/runtime';
import {
  createPreviewLoader,
  ensureAuthorScripts,
  ensureScriptsWatch,
  liveStore,
  onPreviewReload,
  takeErrorPosition,
} from '../code/live.ts';
import { isProjectTrusted, projectHasScripts, requestTrustQuestion } from '../code/trust.ts';
import { consoleFromEvent, pushConsole } from './console.ts';
import { hasServer } from '../app/host.ts';
import type { PreviewHookDef, PreviewRunContext } from './ext.ts';

/** O projeto da prévia tem módulos de script? */
function hasScriptModules(ctx: { project: { modules?: readonly { entry: string }[] } }): boolean {
  return (ctx.project.modules ?? []).some((m) => typeof m.entry === 'string' && m.entry.startsWith('scripts/'));
}

export const PREVIEW_HOOKS: readonly PreviewHookDef[] = [
  {
    id: 'code.scripts',
    order: 10,
    gameOptions(ctx) {
      // W20: no editor como site não há o empacotador dos scripts — cartão Vencer/Perder/Pular (como sem confiança)
      if (!hasScriptModules(ctx) || !hasServer()) return {};
      const store = liveStore();
      const trusted = (): boolean => (store ? isProjectTrusted(store) : false);
      if (!trusted()) return {};
      return {
        scripts: createPreviewLoader({
          doc: () => store?.getState().doc ?? ctx.doc,
          trusted,
          ...(store ? { ensure: () => ensureAuthorScripts(store) } : {}),
        }),
      };
    },
    start(ctx: PreviewRunContext) {
      const store = liveStore();
      const scripts = hasScriptModules(ctx);
      if (scripts && !hasServer())
        pushConsole({
          level: 'warn',
          text: 'No navegador os scripts não rodam na prévia nem são publicados: cada minigame de script vira o cartão Vencer/Perder/Pular. Use o VNbobo para Windows para testar os scripts.',
        });
      else if (scripts && store && !isProjectTrusted(store) && projectHasScripts(ctx.doc))
        pushConsole({
          level: 'warn',
          text: 'Os scripts deste projeto estão DESLIGADOS (sem a sua confiança): cada minigame de script vira o cartão Vencer/Perder/Pular. Desenvolvedor › Editor de Scripts › Confiar neste projeto.',
        });
      pushConsole({ level: 'info', text: 'Prévia iniciada.' });
      const off = scripts ? onPreviewReload((ids) => ctx.game.reloadScripts(ids)) : null;
      if (scripts && store && hasServer()) ensureScriptsWatch(store);
      return {
        onEvent(e: GameEvent) {
          // um minigame de script virou CARTÃO por falta da resposta: a pergunta vem quando a prévia fechar
          if (store && e.type === 'log' && e.source && 'script' in e.source && /sem carregador/.test(e.message))
            requestTrustQuestion(store);
          const entry = consoleFromEvent(e);
          if (!entry) return;
          // erro de um minigame de script: o runtime não traz a linha — o embrulho do carregador anotou
          if (entry.level === 'error' && entry.source && 'script' in entry.source && !entry.source.line) {
            const pos = takeErrorPosition(entry.source.script);
            if (pos) {
              pushConsole({ ...entry, source: { script: entry.source.script, line: pos.line, column: pos.column } });
              return;
            }
          }
          pushConsole(entry);
        },
        dispose() {
          off?.();
          pushConsole({ level: 'info', text: 'Prévia encerrada.' });
        },
      };
    },
  },
];
