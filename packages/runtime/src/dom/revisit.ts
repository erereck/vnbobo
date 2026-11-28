/**
 * `startChapter` no jogo e a REVISITA segura (F8_DESENHO §5.5). Extraído de `game-runtime.ts` na F8 (S1); a revisita
 * de verdade é da F8.09 (onda 2b):
 *
 * - `planStartChapter(env, chapter, mode)`: o plano da entrada de `startChapter` (`mode: 'start' | 'continue'`) — as
 *   séries vêm do jogo em andamento > do save mais novo do projeto > do `initial`; `continue` usa o save mais novo do
 *   capítulo; `returnTo` = o slide na tela (quem pediu). Os construtores puros moram em `core/chapter-start.ts`.
 * - `RevisitSession` (uma por `GameRuntime`; `state()` exposto como `Game.replayState()`): a revisita (`startChapter`
 *   `mode: 'replay'`) é uma SESSÃO SEPARADA — nada é gravado (TODA gravação, manual, rápida e automática, de `saves.ts`
 *   e a tela de saves do player consultam `state()`), fora do `latest()` (não grava, logo o Continuar fica intacto),
 *   passagem nova (§2), `at` + `set` aplicados antes do 1º `onEnter`; Carregar (ou Novo jogo, ou sair para o título)
 *   sai da revisita; ao terminar (`endShow`), volta a QUEM ABRIU com a partida exatamente como estava (o estado da
 *   campanha guardado no começo), ou à tela de título quando ela foi aberta de lá.
 * - Depois da F8 (PE30) — o ALCANCE (`StartChapterAction.until`, senão `PlayerSettings.replayUntil`): com `'section'`
 *   a revisita TERMINA (o mesmo fim do `endShow` dela: a partida volta a quem abriu, `replayState` inativo) quando o
 *   jogo entraria num slide FORA da seção do slide em que ela começou; com `'chapter'`, fora do capítulo revisitado
 *   (o encadeamento do fim do capítulo — `goto`/`startChapter` para outro). Contam as entradas comuns (`goto`,
 *   `next`, `lastViewed`, `random`…), o `startChapter` comum e o `endShow` que voltaria a um `returnTo` próprio;
 *   NÃO contam a sobreposição de pausa (não é entrada), o `call`/`return` (a sub-rotina volta; uma tela de consulta
 *   chamada não encerra a revisita) e o `gameOver` (a tela de fim de jogo e o `retry` da revisita seguem as regras
 *   de antes). Sem alcance: a F8.09 como estava (segue até um fim que volta ao título).
 *
 * Os 3 GANCHOS no `GameRuntime` (do arquiteto de plantão — pedido da F8.09 no `runtime/CONTRACT.md`):
 * 1. `planFor`, ANTES do `switch`: `const r = await this.revisit.intercept(req, env); if (r) return r;` (o `env` é o
 *    mesmo do `planStartChapter`);
 * 2. `commitEntry`, na 1ª linha: `this.revisit.entered(e);` (antes do `entryAutosave`);
 * 3. `halt()`: `this.revisit.halted();`.
 *
 * Dono depois do S1: F8.09.
 */
import type {
  ChapterId,
  JsonValue,
  Project,
  ProjectIndex,
  SaveData,
  SlideId,
  StartChapterAction,
  VariableName,
} from '@vnbobo/format';
import { continueChapterState, replayChapterState, startChapterState } from '../core/chapter-start.ts';
import { restoreSave } from '../core/save.ts';
import type { GameState } from '../core/state.ts';

/** A revisita em andamento (`Game.replayState()`). */
export interface ReplayState {
  /** Uma revisita (`startChapter` `mode: 'replay'`) está rodando: nada é gravado. */
  readonly active: boolean;
  /** F8.09: o capítulo revisitado agora (só com `active`). */
  readonly chapter?: ChapterId;
  /** F8.09: quem abriu — o slide na tela quando a revisita começou; `null` = a tela de título (só com `active`). */
  readonly opener?: SlideId | null;
  /** Depois da F8 (PE30): o alcance em vigor (só com `active`; ausente = sem alcance, a F8.09). */
  readonly until?: 'section' | 'chapter';
}

const INACTIVE: ReplayState = Object.freeze({ active: false });

/** Cópia profunda de JSON puro. */
function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** O bilhete de uma revisita: a partida guardada (para devolver no fim) e quem abriu. Opaco para o `GameRuntime`. */
interface ReplayTicket {
  readonly chapter: ChapterId;
  /** O estado da campanha quando a revisita começou (cópia); `null` = nenhuma partida nesta sessão. */
  readonly campaign: GameState | null;
  readonly opener: SlideId | null;
  /** Depois da F8 (PE30): o alcance e a seção do slide em que a revisita começou (`'section'`). */
  readonly until?: 'section' | 'chapter';
  readonly section?: string;
  /** Depois da F8 (PE30): o slide em que a revisita `'section'` começou (o `retry` sem checkpoint recomeça nele). */
  readonly start?: SlideId;
}

/** A marca da entrada que DEVOLVE a partida no fim da revisita. */
const RETURN_MARK = 'return';

/** O que o plano de `startChapter` lê do jogo. */
export interface StartChapterEnv {
  readonly project: Project;
  readonly index: ProjectIndex;
  /** O estado do jogo em andamento quando o pedido chegou (`null` = parado, sem partida nesta sessão). */
  readonly state: GameState | null;
  /** Há um slide na tela AGORA (lido depois das leituras dos saves: só então o `returnTo` é decidido). */
  onScreen(): boolean;
  /** Os saves gravados (`saves.ts`). */
  readonly saves: { latest(opts?: { chapter?: ChapterId }): Promise<SaveData | null> };
}

/** A entrada que o plano de `startChapter` constrói (o `EntryPlan` do `game-runtime.ts`). */
export interface StartChapterEntry {
  state: GameState;
  target: SlideId;
  via: 'startChapter' | 'load';
  skipOnEnter: boolean;
  fresh: true;
  stopCarry: true;
  /** F8.09: a marca da revisita (lida por `RevisitSession.entered`; o `GameRuntime` só a carrega junto). */
  revisit?: ReplayTicket | typeof RETURN_MARK;
}

/** F8 (S0 marco 1): o que a revisita (`mode: 'replay'`) traz no pedido — o slide onde começa e as variáveis. */
export interface ReplayRequest {
  at?: SlideId;
  set?: Record<VariableName, JsonValue>;
  /** Depois da F8 (PE30): o alcance pedido (ausente = `PlayerSettings.replayUntil`, senão nenhum). */
  until?: 'section' | 'chapter';
}

/** O pedido de navegação como a sessão o lê (o `Req` do `GameRuntime`, estruturalmente). */
export interface RevisitRequest {
  readonly kind: string;
  readonly chapter?: ChapterId;
  readonly mode?: StartChapterAction['mode'];
  readonly at?: SlideId;
  readonly set?: Record<VariableName, JsonValue>;
  /** Depois da F8 (PE30): o alcance (`startChapter` `replay`). */
  readonly until?: 'section' | 'chapter';
  /** Depois da F8 (PE30): o destino e o modo de um pedido `slide` (o alcance olha). */
  readonly slide?: SlideId;
  readonly via?: string;
}

/** O plano que a sessão devolve no lugar do de sempre (o `Plan` do `GameRuntime`, estruturalmente). */
export type RevisitPlan = { kind: 'title' } | { kind: 'enter'; build: () => StartChapterEntry };

/** A entrada como a sessão a lê no `commitEntry` (o `EntryPlan`, estruturalmente). */
export interface RevisitEntry {
  readonly via: string;
  readonly fresh: boolean;
  /** Entrada por CARREGAR um save (Carregar, Continuar, `load`, `retry` sem checkpoint) — não o "voltar fala". */
  readonly loaded?: unknown;
  readonly revisit?: unknown;
}

/** A sessão de revisita de UM jogo (um por `GameRuntime`). */
export class RevisitSession {
  private ticket: ReplayTicket | null = null;

  /** O estado da revisita agora. */
  state(): ReplayState {
    const t = this.ticket;
    if (!t) return INACTIVE;
    return t.until
      ? { active: true, chapter: t.chapter, opener: t.opener, until: t.until }
      : { active: true, chapter: t.chapter, opener: t.opener };
  }

  /**
   * Gancho 1 (`planFor`, antes do `switch`): o plano da revisita, ou `null` (o de sempre). Assume:
   * - `startChapter` `replay` — a revisita (de dentro de uma revisita: o mesmo bilhete — volta a quem abriu a 1ª);
   * - na revisita, `startChapter` `start`/`continue` (o fim de um capítulo que encadeia o próximo, um extra aberto por
   *   botão) — continua REVISITA (nada gravado; `returnTo` = quem pediu, como no `start`);
   * - na revisita, `endShow` sem `returnTo` próprio (ou com o de quem abriu) — devolve a partida a quem abriu (ou vai
   *   à tela de título, SEM apagar o automático do capítulo: ele é da campanha);
   * - na revisita, `retry` sem checkpoint — recomeça a revisita do capítulo (nunca carrega a campanha por baixo).
   */
  async intercept(req: RevisitRequest, env: StartChapterEnv): Promise<RevisitPlan | null> {
    const active = this.ticket;
    if (req.kind === 'startChapter' && req.chapter !== undefined) {
      if (req.mode !== 'replay' && !active) return null;
      // PE30: o `startChapter` comum que sai do alcance encerra a revisita
      if (req.mode !== 'replay' && active && leavesScope(active, env, chapterStart(env.project, req.chapter)))
        return this.back(active);
      const replay: ReplayRequest = {};
      if (req.mode === 'replay') {
        if (req.at !== undefined) replay.at = req.at;
        if (req.set !== undefined) replay.set = req.set;
        if (req.until !== undefined) replay.until = req.until;
      }
      return { kind: 'enter', build: await this.planReplay(env, req.chapter, replay) };
    }
    if (!active) return null;
    const cur = env.state;
    if (req.kind === 'endShow') {
      const own = cur?.returnTo;
      if (own !== undefined && own !== active.opener && env.index.location.has(own))
        return leavesScope(active, env, own) ? this.back(active) : null;
      return this.back(active);
    }
    // PE30: a entrada comum fora do alcance (`call`/`return` não contam — a sub-rotina volta)
    if (
      req.kind === 'slide' &&
      req.slide !== undefined &&
      req.via !== 'call' &&
      req.via !== 'return' &&
      leavesScope(active, env, req.slide)
    )
      return this.back(active);
    if (req.kind === 'retry' && cur && !cur.checkpoint) {
      // PE30: o `retry` recomeça a revisita com o MESMO alcance (`planReplay` mantém o do bilhete); com `'section'`,
      // no slide em que ela começou (o começo do capítulo pode ser de outra seção)
      const replay: ReplayRequest =
        active.until === 'section' && active.start !== undefined ? { at: active.start } : {};
      return { kind: 'enter', build: await this.planReplay(env, cur.chapterId, replay) };
    }
    return null;
  }

  /**
   * Gancho 2 (`commitEntry`, 1ª linha — antes do `entryAutosave`): a entrada da revisita a ATIVA; a que devolve a
   * partida, um Carregar, Novo jogo, `startChapter` comum ou outro começo a ENCERRA. Continuam nela: a navegação comum,
   * o `retry` com checkpoint e o "voltar fala" (estado trocado sem ser um carregar).
   */
  entered(e: RevisitEntry): void {
    const mark = e.revisit;
    if (mark === RETURN_MARK) {
      this.ticket = null;
      return;
    }
    if (mark && typeof mark === 'object' && 'campaign' in mark) {
      this.ticket = mark as ReplayTicket;
      return;
    }
    if (!this.ticket || !e.fresh) return;
    if (e.via === 'retry') return;
    if (e.via === 'load' && e.loaded === undefined) return;
    this.ticket = null;
  }

  /**
   * Depois da F8 (PE41): a revisita estará ATIVA depois de `entered(e)`? (sem mudar nada — a mesma regra; o jogo monta
   * a visão da entrada com este `replaying()`, antes do `commitEntry`)
   */
  activeAfter(e: RevisitEntry): boolean {
    const mark = e.revisit;
    if (mark === RETURN_MARK) return false;
    if (mark && typeof mark === 'object' && 'campaign' in mark) return true;
    if (!this.ticket) return false;
    if (!e.fresh || e.via === 'retry') return true;
    return e.via === 'load' && e.loaded === undefined;
  }

  /** Gancho 3 (`halt()`): o jogo parou (saiu para o título, para Capítulos, para o Carregar) — a revisita acabou. */
  halted(): void {
    this.ticket = null;
  }

  /** O plano de entrada de uma revisita (o bilhete é o da revisita em andamento, ou um novo). */
  private async planReplay(
    env: StartChapterEnv,
    chapter: ChapterId,
    replay: ReplayRequest,
  ): Promise<() => StartChapterEntry> {
    const { project, index } = env;
    const active = this.ticket;
    const cur = env.state;
    // séries: a partida (a guardada no bilhete, ou a em andamento) > o save mais novo do projeto > `initial`
    let base: GameState | null = active ? active.campaign : cur;
    if (!base) {
      const latest = await env.saves.latest();
      if (latest) base = restoreSave(latest, project, index).state;
    }
    const onScreen = cur !== null && env.onScreen();
    const opener = active ? active.opener : onScreen && cur ? cur.slideId : null;
    // dentro da revisita, `returnTo` = quem pediu (o `start` de sempre); a revisita nova volta a quem abriu
    const returnTo = active ? (onScreen && cur ? cur.slideId : undefined) : (opener ?? undefined);
    const campaign = active ? active.campaign : cur ? cloneJson(cur) : null;
    const o: Parameters<typeof replayChapterState>[4] = { ...replay };
    if (returnTo !== undefined) o.returnTo = returnTo;
    // `at`/`set` inválidos falham AGORA (no plano: o slide na tela continua, sem rodar o `onExit` dele)
    const first = replayChapterState(base, project, index, chapter, o);
    // PE30: o alcance (o pedido > o padrão do projeto) e a seção do slide em que a revisita começa
    // dentro da revisita (o `retry`, o `startChapter` comum dentro do alcance, outro `replay` sem `until`): o alcance
    // e a seção do começo são os do bilhete em andamento — recomeçar não alarga o alcance
    const keep = active?.until !== undefined && replay.until === undefined;
    const until = keep ? active.until : (replay.until ?? project.player?.replayUntil);
    const section = keep ? active.section : index.location.get(first.slideId)?.section;
    const start = keep ? active.start : first.slideId;
    return () => {
      const s = replayChapterState(base, project, index, chapter, o);
      const ticket: ReplayTicket = {
        chapter,
        campaign,
        opener,
        ...(until !== undefined ? { until } : {}),
        ...(until === 'section' && section !== undefined ? { section } : {}),
        ...(until === 'section' && start !== undefined ? { start } : {}),
      };
      return {
        state: s,
        target: s.slideId,
        via: 'startChapter',
        skipOnEnter: false,
        fresh: true,
        stopCarry: true,
        revisit: ticket,
      };
    };
  }

  /** O fim da revisita: a partida volta a quem abriu (como estava), ou a tela de título. */
  private back(t: ReplayTicket): RevisitPlan {
    const campaign = t.campaign;
    if (t.opener === null || !campaign) {
      this.ticket = null;
      return { kind: 'title' };
    }
    return {
      kind: 'enter',
      build: () => {
        const s = cloneJson(campaign);
        // a partida volta como estava (o `onEnter` do slide de quem abriu já tinha rodado): um "carregar" sem gravar
        return {
          state: s,
          target: s.slideId,
          via: 'load',
          skipOnEnter: true,
          fresh: true,
          stopCarry: true,
          revisit: RETURN_MARK,
        };
      },
    };
  }
}

/** O 1º slide de um capítulo (`Chapter.start`; inexistente = `undefined`). */
function chapterStart(project: Project, chapter: ChapterId): SlideId | undefined {
  return project.chapters.find((c) => c.id === chapter)?.start;
}

/**
 * PE30: entrar em `slide` SAI do alcance da revisita? Sem alcance = nunca. `'chapter'`: o slide é de outro capítulo
 * (ou desconhecido); `'section'`: de outra seção que a do começo.
 */
function leavesScope(t: ReplayTicket, env: Pick<StartChapterEnv, 'index'>, slide: SlideId | undefined): boolean {
  if (!t.until) return false;
  const loc = slide !== undefined ? env.index.location.get(slide) : undefined;
  if (!loc) return true;
  if (loc.chapter !== t.chapter) return true;
  return t.until === 'section' && t.section !== undefined && loc.section !== t.section;
}

/**
 * O plano da entrada de `startChapter` (lê os saves AGORA; o estado novo é construído quando o jogo for entrar — o
 * `build` do plano). `replay` chega aqui só quando a sessão de revisita NÃO está ligada no jogo (o gancho 1 assume a
 * revisita antes): é REGISTRADO e IGNORADO — o plano falha (o `navigate` registra) e o slide na tela continua.
 */
export async function planStartChapter(
  env: StartChapterEnv,
  chapter: ChapterId,
  mode: StartChapterAction['mode'],
  replay: ReplayRequest = {},
): Promise<() => StartChapterEntry> {
  if (mode === 'replay') {
    void replay;
    throw new Error(
      `a revisita (startChapter "replay") não está ligada neste jogo (F8.09: RevisitSession.intercept) — ignorada`,
    );
  }
  const { project, index } = env;
  const cur = env.state;
  // séries: o jogo em andamento > o save mais novo do projeto > `initial`
  let base: GameState | null = cur;
  if (!base) {
    const latest = await env.saves.latest();
    if (latest) base = restoreSave(latest, project, index).state;
  }
  let chapterSave: { state: GameState; runOnEnter: boolean } | null = null;
  if (mode === 'continue') {
    const s = await env.saves.latest({ chapter });
    if (s) chapterSave = restoreSave(s, project, index);
  }
  const returnTo = cur && env.onScreen() ? cur.slideId : undefined;
  return () => {
    const o: { returnTo?: SlideId; seed?: string } = {};
    if (returnTo !== undefined) o.returnTo = returnTo;
    const s = chapterSave
      ? continueChapterState(base, chapterSave.state, project, index, chapter, o)
      : startChapterState(base, project, index, chapter, o);
    return {
      state: s,
      target: s.slideId,
      via: 'startChapter',
      skipOnEnter: chapterSave ? !chapterSave.runOnEnter : false,
      fresh: true,
      stopCarry: true,
    };
  };
}
