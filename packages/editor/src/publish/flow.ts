/**
 * PUBLICAR (E13; PLANO_F4: "salva, incrementa `contentVersion` se houve mudança que afeta saves, chama
 * o build da CLI pelo servidor local, progresso em streaming, mostra o resultado, abre a pasta").
 *
 * 0. projeto com SCRIPTS sem a confiança deste navegador (PLANO_F6 regra 3: "projeto sem confiança não é empacotado
 *    pelo editor" — L11): a pergunta "Este projeto tem scripts" aparece e o Publicar espera a resposta; "Não confiar"
 *    (ou a resposta guardada) = nada é gravado, empacotado nem publicado, com o motivo na janela;
 * 1. texto digitado entra no documento (`flushPending`) e o projeto é GRAVADO (o build lê o disco) —
 *    o mesmo Salvar da interface, com as perguntas de conflito/migração (`uiSave`); exemplo somente
 *    leitura publica a versão gravada (com aviso);
 * 2. o servidor compara o site publicado com o projeto gravado (`saves.ts`): saiu slide, objeto ou
 *    variável que um save de jogador cita e a versão do conteúdo ainda é a publicada → a versão sobe
 *    (a publicada + 1); versão MENOR que a do site → volta à do site (nunca regride). A subida fica FORA
 *    da história de desfazer (`version.ts`: o 1º Ctrl+Z depois de publicar desfaz a edição do usuário,
 *    não a versão) e o projeto é gravado de novo;
 * 3. o build (`POST …/build`), com os passos e o log chegando aos poucos;
 * 4. o resultado (pasta, arquivos, peso, avisos, links tirados da versão publicada, a conferência
 *    com as hospedagens de arrastar — `limits.ts`) fica no estado de VISÃO (`view.ext.publish`): fechar
 *    e reabrir a janela mostra o último resultado.
 */
import type { EditorEnv } from '../app/env.tsx';
import { uiSave } from '../app/backstage/actions.ts';
import {
  isProjectTrusted,
  projectHasScripts,
  projectTrustKey,
  requestTrustQuestion,
  subscribeTrust,
  trustAnswer,
} from '../code/trust.ts';
import type { EditorState, EditorStore } from '../doc/store.ts';
import { devLocation } from '../io/dev-source.ts';
import { ioView } from '../io/view.ts';
import type {
  CommitOutcome,
  DeployEvent,
  DeployFailure,
  DeploySettings,
  PlanSummary,
  PlanTimings,
  TargetKind,
} from '../deploy/protocol.ts';
import { createPublishClient, type PublishClient, type PublishTarget } from './client.ts';
import type { PublishEvent, PublishRefusal, PublishResult, PublishStatus, PublishStep, ZipResult } from './protocol.ts';
import { savesWhyText } from './saves.ts';
import { raiseContentVersion } from './version.ts';
import { hasServer } from '../app/host.ts';
import { openWebPublish } from './web/flow.ts';

type DeployStep = Extract<DeployEvent, { type: 'step' }>['step'];

/** `view.ext[PUBLISH_EXT]`. */
export const PUBLISH_EXT = 'publish';

/**
 * Fases da janela. "Só gerar a pasta": idle → saving → checking → building → done/refused/failed. Publicação com 1
 * clique (F7, `src/deploy/flow.ts`): idle → saving → checking → building → planning (conferindo o destino) → **confirm**
 * (o resumo; só o clique em "Publicar agora" segue) → sending → **live** ("No ar ✓") ou failed; `setup` = configurar o
 * destino (conta, repositório…).
 */
export type PublishPhase =
  | 'idle'
  | 'saving'
  | 'checking'
  | 'building'
  | 'done'
  | 'refused'
  | 'failed'
  | 'setup'
  | 'planning'
  | 'confirm'
  | 'sending'
  | 'live';

/** F7: o resumo à espera do "Publicar agora" (o plano inteiro fica no servidor). */
export interface PlannedView {
  readonly planId: string;
  readonly expiresAt: string;
  readonly targetId: string;
  readonly summary: PlanSummary;
  /** Tempo de cada etapa do plano no servidor (medida; a janela não mostra). */
  readonly timings?: PlanTimings;
  /**
   * Quanto o plano levou visto daqui: do clique em Publicar (gravar, saves, site, destino) ao resumo (ms). `start` (W16)
   * = do clique ao começo do preparo (as configurações de publicação chegando do servidor; 0 quando não houve espera).
   */
  readonly clientMs?: {
    readonly start?: number;
    readonly save: number;
    readonly saves: number;
    readonly server: number;
  };
}

/** F7: o envio em andamento. */
export interface SendView {
  readonly step: DeployStep | null;
  readonly message: string;
  readonly sent: number;
  readonly total: number;
  readonly log: readonly string[];
}

export interface PublishView {
  /** A janela Publicar está aberta. */
  readonly open: boolean;
  /** Abertura do projeto (store `epoch`) a que isto pertence. */
  readonly epoch: number;
  readonly phase: PublishPhase;
  /** Passo do build em andamento e os já feitos. */
  readonly step: PublishStep | null;
  readonly done: readonly PublishStep[];
  /** Últimas linhas do log do build. */
  readonly log: readonly string[];
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly result: PublishResult | null;
  readonly refusal: PublishRefusal | null;
  /** O que o Publicar fez antes do build (gravou, versão do conteúdo…) e avisos dele. */
  readonly notes: readonly string[];
  /** Falha fora do build (servidor, gravação). */
  readonly message: string | null;
  readonly status: PublishStatus | null;
  readonly zip: {
    readonly state: 'idle' | 'working' | 'done' | 'failed';
    readonly result?: ZipResult;
    readonly message?: string;
  };
  /**
   * F7: destino escolhido NESTA janela — `folder` ("Só gerar a pasta") ou o id do alvo do `publish.json`; `null` = o
   * lembrado (`default`, ou a pasta).
   */
  readonly destination: string | null;
  /** F7: o `publish.json` validado + as contas deste PC (`null` = ainda não lido / sem servidor). */
  readonly settings: DeploySettings | null;
  /** F7: configurar este tipo de destino (fase `setup`). */
  readonly setup: TargetKind | null;
  readonly plan: PlannedView | null;
  readonly send: SendView | null;
  readonly outcome: CommitOutcome | null;
  /** F7: falha da conferência ou do envio, com o que fazer. */
  readonly failure: DeployFailure | null;
  /**
   * F7: o resumo, o envio ou a falha terminou com a janela FECHADA ("Continuar em segundo plano") e a pessoa ainda não
   * viu — o próximo Publicar abre a janela NESSE resultado (não gera um resumo novo); abrir a janela limpa.
   */
  readonly unseen: boolean;
}

export const IDLE_PUBLISH: PublishView = {
  open: false,
  epoch: -1,
  phase: 'idle',
  step: null,
  done: [],
  log: [],
  startedAt: null,
  endedAt: null,
  result: null,
  refusal: null,
  notes: [],
  message: null,
  status: null,
  zip: { state: 'idle' },
  destination: null,
  settings: null,
  setup: null,
  plan: null,
  send: null,
  outcome: null,
  failure: null,
  unseen: false,
};

/** Linhas do log guardadas (as mais novas). */
const LOG_KEEP = 200;

export function publishView(state: Pick<EditorState, 'view' | 'epoch'>): PublishView {
  const v = state.view.ext[PUBLISH_EXT] as PublishView | undefined;
  return v && v.epoch === state.epoch ? v : IDLE_PUBLISH;
}

export function patchPublish(store: EditorStore, patch: Partial<PublishView>): PublishView {
  const st = store.getState();
  const next: PublishView = { ...publishView(st), ...patch, epoch: st.epoch };
  st.setViewExt(PUBLISH_EXT, next);
  return next;
}

const clients = new WeakMap<EditorStore, PublishClient>();

export function publishClientOf(store: EditorStore): PublishClient {
  let c = clients.get(store);
  if (!c) {
    c = createPublishClient();
    clients.set(store, c);
  }
  return c;
}

/** (Testes) troca o cliente da rota. */
export function setPublishClient(store: EditorStore, client: PublishClient): void {
  clients.set(store, client);
}

/** Onde publicar: só projetos do servidor local (`null` = pasta do computador / memória). */
export function publishTarget(env: Pick<EditorEnv, 'source'>): PublishTarget | null {
  return devLocation(env.source);
}

export const busy = (v: PublishView): boolean =>
  v.phase === 'saving' ||
  v.phase === 'checking' ||
  v.phase === 'building' ||
  v.phase === 'planning' ||
  v.phase === 'sending';

/** Abre a janela Publicar (com o último resultado) e atualiza o estado da pasta do site. */
export async function openPublishWindow(env: Pick<EditorEnv, 'store' | 'source'>): Promise<void> {
  // W20: no editor como site, a janela do Publicar no navegador
  if (!hasServer()) {
    openWebPublish(env.store);
    return;
  }
  patchPublish(env.store, { open: true });
  const t = publishTarget(env);
  if (!t) return;
  try {
    patchPublish(env.store, { status: await publishClientOf(env.store).status(t) });
  } catch {
    // sem a rota (servidor antigo): o Publicar diz ao tentar
  }
}

export function closePublishWindow(store: EditorStore): void {
  patchPublish(store, { open: false });
}

/** O Publicar parou: o projeto tem scripts sem a confiança deste navegador (regra 3 da F6). */
export const PUBLISH_UNTRUSTED =
  'Este projeto tem scripts (pasta scripts/) sem a sua confiança neste navegador: nada foi empacotado nem publicado. Para publicar: Desenvolvedor › Editor de Scripts (a guia aparece em Arquivo › Opções › Personalizar Faixa de Opções), leia o código, escolha "Confiar neste projeto" e clique em Publicar de novo.';

/** Espera a resposta da pergunta de confiança do projeto aberto (ou a troca de projeto). */
function trustAnswered(store: EditorStore, alive: () => boolean): Promise<void> {
  return new Promise((done) => {
    const key = projectTrustKey(store);
    const stops: (() => void)[] = [];
    let finished = false;
    const check = (): void => {
      if (finished || (alive() && key && trustAnswer(key) === null)) return;
      finished = true;
      for (const stop of stops) stop();
      done();
    };
    stops.push(subscribeTrust(check), store.subscribe(check));
    check();
  });
}

/**
 * O começo de um Publicar já MOSTRADO na janela (`beginPublish`): o clique respondeu na hora e o preparo continua
 * este começo (o relógio conta do clique).
 */
export interface PublishStart {
  /** `Date.now()` do clique (o `startedAt` da janela). */
  readonly startedAt: number;
  /** `performance.now()` do clique (medida: quanto levou até o preparo começar). */
  readonly t0: number;
  /** Abertura do projeto do clique (outro projeto aberto no meio = este começo não vale mais). */
  readonly epoch: number;
}

/**
 * A resposta IMEDIATA ao clique em Publicar (W16): a janela já entra no progresso — fase `saving`, botão desabilitado,
 * "Continuar em segundo plano", o relógio a partir do CLIQUE — antes de qualquer espera. Medido no Edge (build de
 * produção, cópia do JANTAR, 1.042 slides): o thread principal NÃO trava no começo do Publicar (nenhuma long task
 * > 200 ms; a maior, 110 ms), mas o 1º passo esperava as configurações de publicação do servidor e esse pedido ficava
 * na FILA do navegador (6 conexões por servidor) atrás das imagens e seções da abertura do projeto — 1,3–1,6 s medidos
 * logo depois de abrir o JANTAR (o servidor responde em ~20 ms), ~4 s na revisão da AC1 com a máquina carregada — com a
 * janela parada em "Gerar o site" (era o "~4 s sem responder" e, antes da W15, o "Publicando… -5 s"). `preparePublish`
 * e os caminhos do `startPublish` CONTINUAM este começo (`start`) em vez de recusar por "ocupado".
 */
export function beginPublish(store: EditorStore, keep: Partial<PublishView> = {}): PublishStart {
  const st = store.getState();
  const cur = publishView(st);
  const start: PublishStart = { startedAt: Date.now(), t0: performance.now(), epoch: st.epoch };
  patchPublish(store, {
    ...IDLE_PUBLISH,
    open: true,
    unseen: false,
    phase: 'saving',
    startedAt: start.startedAt,
    status: cur.status,
    destination: cur.destination,
    settings: cur.settings,
    zip: { state: 'idle' },
    ...keep,
  });
  return start;
}

/** A janela ainda está no começo `start` (a fase `saving` DESTE clique, o mesmo projeto aberto, nada mais começou)? */
export function publishStarting(store: EditorStore, start: PublishStart | undefined): start is PublishStart {
  if (!start) return false;
  const st = store.getState();
  const v = publishView(st);
  return st.epoch === start.epoch && v.phase === 'saving' && v.startedAt === start.startedAt;
}

/** O começo comum do Publicar: gravou e ajustou a versão do conteúdo — ou parou (a janela já diz por quê). */
export type Prepared =
  | {
      readonly ok: true;
      readonly target: PublishTarget;
      readonly notes: string[];
      /** A mesma abertura do projeto ainda (fechar/abrir outro projeto no meio = parar em silêncio). */
      readonly alive: () => boolean;
      readonly fail: (message: string) => PublishView;
      /**
       * Medida, em ms: do clique ao começo do preparo (`start`, 0 sem `beginPublish`), gravar e comparar com o site
       * publicado (saves dos jogadores).
       */
      readonly ms: { readonly start: number; readonly save: number; readonly saves: number };
    }
  | { readonly ok: false; readonly view: PublishView };

/**
 * Passos 1–2 de toda publicação: o texto digitado entra no documento, o projeto é GRAVADO (o build lê o disco) e a
 * versão do conteúdo sobe quando um save de jogador cita o que saiu. `keep` = o que a janela guarda do estado de antes
 * (pasta do site, configurações e destino da publicação com 1 clique). `start` = o começo já mostrado pelo clique
 * (`beginPublish`): o preparo o continua (mesmo relógio; a janela fica como a pessoa deixou — aberta ou em segundo
 * plano).
 */
export async function preparePublish(
  env: Pick<EditorEnv, 'store' | 'source'>,
  keep: Partial<PublishView> = {},
  start?: PublishStart,
): Promise<Prepared> {
  const store = env.store;
  const cur = publishView(store.getState());
  const continuing = publishStarting(store, start);
  if (busy(cur) && !continuing) return { ok: false, view: patchPublish(store, { open: true }) };
  const t0 = performance.now();
  const st = store.getState();
  st.flushPending();
  const epoch = st.epoch;
  const alive = (): boolean => store.getState().epoch === epoch;
  const notes: string[] = [];
  patchPublish(store, {
    ...IDLE_PUBLISH,
    open: continuing ? cur.open : true,
    phase: 'saving',
    startedAt: continuing ? start.startedAt : Date.now(),
    status: cur.status,
    destination: cur.destination,
    settings: cur.settings,
    zip: { state: 'idle' },
    ...keep,
  });
  const fail = (message: string): PublishView =>
    patchPublish(store, { phase: 'failed', message, notes, endedAt: Date.now() });
  const stop = (message: string): Prepared => ({ ok: false, view: fail(message) });

  if (!st.doc) return stop('Nenhum projeto aberto.');
  const target = publishTarget(env);
  if (!target)
    return stop(
      'Este projeto foi aberto de uma pasta do computador. Para publicar, use Arquivo › Salvar como… numa pasta de projetos do VNbobo — o Publicar usa o servidor do VNbobo para gerar o site.',
    );
  const client = publishClientOf(store);
  const readOnly = ioView(st).readOnly !== null;
  const gone = (): Prepared => ({ ok: false, view: publishView(store.getState()) });

  // 0. scripts sem a confiança deste navegador (regra 3 da F6): pergunta e espera; sem confiança, não empacota
  if (projectHasScripts(st.doc) && !isProjectTrusted(store)) {
    const key = projectTrustKey(store);
    if (key && trustAnswer(key) === null) {
      // a pergunta SOZINHA (a janela do Publicar sai da frente e volta com a resposta): duas janelas modais empilhadas
      // deixavam a do Publicar escondida dos leitores de tela (aria-hidden) depois de a pergunta fechar — medido no Edge
      patchPublish(store, {
        open: false,
        notes: ['Este projeto tem scripts: responda se confia nele para continuar.'],
      });
      requestTrustQuestion(store);
      await trustAnswered(store, alive);
      if (!alive()) return gone();
      patchPublish(store, { open: true, notes: [] });
    }
    if (!isProjectTrusted(store)) return stop(PUBLISH_UNTRUSTED);
  }

  // 1. gravar (o build lê o disco)
  if (st.isDirty()) {
    if (readOnly)
      notes.push('Projeto somente leitura: o site sai com a versão GRAVADA (as alterações não salvas ficam de fora).');
    else {
      const r = await uiSave(env);
      if (!alive()) return gone();
      if (r.status !== 'saved' && r.status !== 'nothing')
        return stop(r.message ?? 'O projeto não foi salvo; a publicação parou (nada foi publicado).');
      notes.push('Projeto salvo.');
    }
  }

  // 2. versão do conteúdo (saves dos jogadores)
  const tSaved = performance.now();
  patchPublish(store, { phase: 'checking', notes: [...notes] });
  try {
    const saves = await client.saves(target);
    if (!alive()) return gone();
    const to = saves.targetVersion;
    if (saves.needsBump && to > saves.currentVersion) {
      // W17 (fechamento; codigo-03): a frase vem do `savesWhyText` (a variável que mudou de tipo entra nela)
      const why = savesWhyText(saves);
      if (readOnly) notes.push(`A versão do conteúdo deveria ir para ${to} (${why}), mas o projeto é somente leitura.`);
      else {
        raiseContentVersion(store, to);
        const r = await uiSave(env);
        if (!alive()) return gone();
        if (r.status !== 'saved' && r.status !== 'nothing')
          return stop(r.message ?? 'A nova versão do conteúdo não foi salva; a publicação parou.');
        notes.push(`Versão do conteúdo ${saves.currentVersion} → ${to}: ${why}.`);
      }
    }
  } catch (e) {
    notes.push(
      `Não deu para comparar com o site publicado (${(e as Error).message}); a versão do conteúdo ficou como está.`,
    );
  }
  const ms = {
    start: continuing ? Math.round(t0 - start.t0) : 0,
    save: Math.round(tSaved - t0),
    saves: Math.round(performance.now() - tSaved),
  };
  return { ok: true, target, notes, alive, fail, ms };
}

/**
 * O progresso do build na janela (passos, log, avisos na hora) — do "Só gerar a pasta" e do plano da publicação com 1
 * clique. `finished()` = os passos feitos (com o último).
 */
export function buildProgress(
  store: EditorStore,
  alive: () => boolean,
  notes: string[],
): { onEvent(e: PublishEvent): void; finished(): PublishStep[] } {
  // o progresso muda dentro do callback: num objeto (o TypeScript não acompanha `let` mudado lá dentro)
  const prog: { step: PublishStep | null; done: PublishStep[]; log: string[] } = { step: null, done: [], log: [] };
  return {
    onEvent(e) {
      if (!alive()) return;
      if (e.t === 'step') {
        if (prog.step && !prog.done.includes(prog.step)) prog.done = [...prog.done, prog.step];
        prog.step = e.step;
        patchPublish(store, { step: prog.step, done: prog.done });
      } else if (e.t === 'log') {
        prog.log = [...prog.log, e.text].slice(-LOG_KEEP);
        patchPublish(store, { log: prog.log });
      } else if (e.t === 'note') {
        if (!notes.includes(e.text)) notes.push(e.text);
        patchPublish(store, { notes: [...notes] });
      }
    },
    finished: () => (prog.step && !prog.done.includes(prog.step) ? [...prog.done, prog.step] : prog.done),
  };
}

/**
 * "Só gerar a pasta" (o Publicar de antes): grava, ajusta a versão do conteúdo, gera o site e guarda o resultado.
 * `start` = o começo já mostrado pelo clique (`beginPublish`).
 */
export async function publishProject(
  env: Pick<EditorEnv, 'store' | 'source'>,
  start?: PublishStart,
): Promise<PublishView> {
  const store = env.store;
  const prep = await preparePublish(env, {}, start);
  if (!prep.ok) return prep.view;
  const { target, notes, alive, fail } = prep;
  const client = publishClientOf(store);

  // 3. o build
  patchPublish(store, { phase: 'building', notes: [...notes] });
  const prog = buildProgress(store, alive, notes);
  try {
    const last = await client.build(target, prog.onEvent);
    if (!alive()) return publishView(store.getState());
    if (last.t === 'done') {
      patchPublish(store, {
        phase: 'done',
        result: last.result,
        step: null,
        done: prog.finished(),
        endedAt: Date.now(),
      });
    } else if (last.t === 'refused')
      patchPublish(store, { phase: 'refused', refusal: last.refusal, step: null, endedAt: Date.now() });
  } catch (e) {
    if (!alive()) return publishView(store.getState());
    return fail(e instanceof Error ? e.message : String(e));
  }
  try {
    const status = await client.status(target);
    if (alive()) patchPublish(store, { status });
  } catch {
    // o resultado já está na tela
  }
  return publishView(store.getState());
}

/** "Exportar .zip" (ao lado da pasta do site). */
export async function exportZip(env: Pick<EditorEnv, 'store' | 'source'>): Promise<PublishView> {
  const store = env.store;
  const t = publishTarget(env);
  if (!t) return publishView(store.getState());
  patchPublish(store, { zip: { state: 'working' } });
  try {
    const result = await publishClientOf(store).zip(t);
    return patchPublish(store, { zip: { state: 'done', result } });
  } catch (e) {
    return patchPublish(store, { zip: { state: 'failed', message: (e as Error).message } });
  }
}

/** Abre a pasta do site (ou mostra o .zip) no Explorador. */
export async function openSiteFolder(
  env: Pick<EditorEnv, 'store' | 'source'>,
  what: 'site' | 'zip' | 'itch',
): Promise<void> {
  const t = publishTarget(env);
  if (!t) return;
  try {
    await publishClientOf(env.store).open(t, what);
  } catch (e) {
    env.store.getState().notify('error', `Não foi possível abrir a pasta: ${(e as Error).message}`);
  }
}

/** Serve o site num servidor estático local e abre numa aba (como ele vai ficar na internet). */
export async function testSite(
  env: Pick<EditorEnv, 'store' | 'source'>,
  openTab: (url: string) => void,
): Promise<string | null> {
  const t = publishTarget(env);
  if (!t) return null;
  try {
    const url = await publishClientOf(env.store).serve(t);
    openTab(url);
    return url;
  } catch (e) {
    env.store.getState().notify('error', `Não foi possível abrir o site: ${(e as Error).message}`);
    return null;
  }
}
