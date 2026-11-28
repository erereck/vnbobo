/**
 * PONTO DE EXTENSÃO da PRÉVIA (F6, L01 — `PREVIEW_HOOKS`): o que outras tarefas acrescentam à prévia F5 do editor
 * (`preview/session.ts`) sem editar a sessão — no molde dos pontos da W9 (arquivo da TAREFA recolhido por
 * `import.meta.glob`, contrato tipado aqui, exemplo testado em `test/f6-extension-points.test.tsx`).
 *
 * Arquivo da tarefa: `src/<área>/<nome>.preview.ts` exportando `PREVIEW_HOOKS: PreviewHookDef[]`. Usos planejados:
 * - L10 (scripts): `modules` (os minigames de script do projeto) e `gameOptions` (o carregador de scripts que a
 *   L02 acrescenta ao `GameOptions`, nome livre);
 * - L06 (regras): `start` → `devSection` com as linhas "disparou: Após 5 s → Falhou" / "esperando Placar ≥ 3 —
 *   agora 2" no painel F2 (Depuração), alimentadas pelo `GameEvent 'trigger'` (`onEvent`);
 * - L05/L10 (Valor agora, Console): `start` → `onEvent`.
 *
 * Regras: definições pela ordem do caminho → `order` → `id` (`collectContributions`; ID repetido = erro). Este
 * arquivo só tem TIPOS e a função pura `collectPreviewHooks` — o arquivo da tarefa NÃO importa a sessão. Um gancho
 * que lança é registrado no log da prévia e IGNORADO (a prévia continua). Sem arquivo da tarefa, nada muda.
 */
import type { Project } from '@vnbobo/format';
import type { Game, GameEvent, GameModule, GameOptions } from '@vnbobo/runtime';
import { collectContributions, type ContributionDef } from '../app/collect.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { ReadJson } from './doc-source.ts';

/** O que um gancho sabe ANTES de o jogo existir (para dar módulos e opções). */
export interface PreviewSetupContext {
  /** Instantâneo do documento (o que a prévia joga). */
  readonly doc: EditorDoc;
  readonly project: Project;
  /** Leitura da fonte do projeto (seções não carregadas, tabelas, scripts) — `null` sem fonte. */
  readonly read: ReadJson | null;
}

/** O que um gancho sabe com a prévia aberta. */
export interface PreviewRunContext extends PreviewSetupContext {
  readonly game: Game;
  /** Pede para o painel F2 redesenhar as linhas (as de todas as extensões) no próximo quadro. */
  refreshDev(): void;
  /** Registra uma linha no log da prévia (aparece em "Problemas" ao fechar; nível `warn`/`error`). */
  log(level: 'warn' | 'error', message: string): void;
}

/** Uma linha do painel F2 (Depuração), só leitura. */
export interface PreviewDevRow {
  readonly id: string;
  readonly label: string;
  readonly value?: string;
  /** Tom (cor do texto): `warning` = esperando/erro. Padrão neutro. */
  readonly tone?: 'neutral' | 'success' | 'warning';
}

/** Uma seção própria da extensão no painel F2. */
export interface PreviewDevSection {
  /** Título ("Regras"). */
  readonly title: string;
  /** As linhas de agora (chamado a cada atualização do painel: evento do jogo, troca de slide, `refreshDev`). */
  rows(): readonly PreviewDevRow[];
}

/** O que a extensão faz numa prévia aberta (estado PRÓPRIO por prévia; `dispose` no fim). */
export interface PreviewHookSession {
  /** Cada `GameEvent` do jogo (depois do tratamento da própria prévia). */
  onEvent?(e: GameEvent): void;
  /** Seção do painel F2 (a prévia desenha título + linhas). */
  readonly devSection?: PreviewDevSection;
  dispose?(): void;
}

export interface PreviewHookDef extends ContributionDef {
  /** Módulos de jogo EXTRAS (somados aos da engine): os minigames de script do projeto (L10). */
  modules?(ctx: PreviewSetupContext): readonly GameModule[];
  /**
   * Opções EXTRAS de `createGame` (o carregador de scripts injetado — L02/L10). Não troca as da prévia (projeto,
   * fonte, palco, saves, áudio, módulos, `devMode`, `ui`): essas vencem.
   */
  gameOptions?(ctx: PreviewSetupContext): Partial<GameOptions>;
  /** Uma prévia abriu (o jogo existe, ainda não começou). */
  start?(ctx: PreviewRunContext): PreviewHookSession | void;
}

/** Módulo `src/<área>/<nome>.preview.ts`. */
export interface PreviewHooksModule {
  readonly PREVIEW_HOOKS: readonly PreviewHookDef[];
}

/** As definições recolhidas (puro; o app passa o `import.meta.glob`). */
export function collectPreviewHooks(modules: Readonly<Record<string, unknown>>): PreviewHookDef[] {
  return collectContributions<PreviewHookDef>(modules, 'PREVIEW_HOOKS', 'Prévia');
}
