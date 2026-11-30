/**
 * PUBLICAR COM 1 CLIQUE na janela do Publicar (F7; `docs/F7_DESENHO.md` §1–§3): o destino lembrado no `publish.json`
 * (GitHub Pages, Cloudflare, Vercel, pacote para o itch.io, .zip — ou "Só gerar a pasta", o Publicar de antes), o
 * PLANO (gera o site e lê o destino real) → a CONFIRMAÇÃO com o resumo → "Publicar agora" → o envio → "No ar ✓".
 *
 * Regra de ouro (regra 4 do PLANO_F7): só `confirmPublish` — chamado pelo clique no botão "Publicar agora" da janela de
 * confirmação — manda o `commit`. Nada mais chama: nem o Salvar, nem o salvamento automático, nem reabrir a janela, nem
 * um atalho; fechar a janela na confirmação DESCARTA o resumo.
 *
 * `publish.json` é dado NÃO confiável (viaja com a pasta): um destino cuja conta não está NESTE computador volta a
 * "configurar" (fase `setup`) e não gera nada.
 */
import type { EditorEnv } from '../app/env.tsx';
import { isServerDown, SERVER_DOWN_TEXT } from '../io/errors.ts';
import type { EditorStore } from '../doc/store.ts';
import {
  beginPublish,
  buildProgress,
  busy,
  patchPublish,
  preparePublish,
  publishProject,
  publishStarting,
  publishTarget,
  publishView,
  type PublishStart,
  type PublishView,
} from '../publish/flow.ts';
import { createDeployClient, DeployFailureError, type DeployClient, type DeployLocation } from './client.ts';
import {
  FOLDER_DESTINATION,
  type CommitOutcome,
  type CommitStreamEvent,
  type ConnectRequest,
  type CredentialMeta,
  type DeployFailure,
  type DeploySettings,
  type TargetKind,
} from './protocol.ts';
import {
  buildTarget,
  rememberedDestination,
  targetReady,
  withDefault,
  withHideFromSearch,
  withTarget,
  type TargetForm,
} from './targets.ts';
import { hasServer } from '../app/host.ts';
import { openWebPublish } from '../publish/web/flow.ts';

type Env = Pick<EditorEnv, 'store' | 'source'>;
type SendStep = Extract<CommitStreamEvent, { type: 'step' }>['step'];

/** Linhas do log do envio guardadas. */
const SEND_LOG_KEEP = 50;

/**
 * A espera das configurações de publicação no começo do Publicar (W16):
 *
 * - `slowMs`: depois disto a janela diz POR QUE ainda não andou — o pedido fica na fila do navegador atrás das imagens
 *   da abertura do projeto (medido: 1,3–10 s logo depois de abrir o JANTAR, até ~40 s com a máquina muito carregada,
 *   conforme o cache das imagens; o servidor responde em ~20 ms);
 * - `giveUpMs`: depois disto o Publicar DESISTE (falha com o que fazer; nada gravado, gerado nem enviado) — W16,
 *   fechamento (achado do verificador da tarefa B): com o clique já em progresso (fase `saving`, botão desabilitado),
 *   um pedido que nunca responde deixava a janela parada para sempre, sem "tentar de novo". Bem acima da fila medida.
 */
export const PUBLISH_WAIT = { slowMs: 1500, giveUpMs: 120_000 };

/** A falha da desistência (`PUBLISH_WAIT.giveUpMs`). */
export const SETTINGS_TIMEOUT_FAILURE = {
  code: 'settings.timeout',
  message: 'O servidor do VNbobo não respondeu às configurações de publicação: nada foi gravado, gerado nem enviado.',
  whatToDo:
    'Confira se o VNbobo ainda está aberto (a janela do lançador) e clique em Publicar de novo. Se acabou de abrir um projeto grande, espere as imagens dele carregarem.',
} as const;

const TIMED_OUT: unique symbol = Symbol('tempo esgotado');

/** A nota da espera longa (some quando o preparo começa). */
export const PUBLISH_WAITING_NOTE =
  'Esperando o servidor do VNbobo responder: logo depois de abrir um projeto grande, o editor ainda está carregando as imagens dele. A publicação continua sozinha assim que ele responder.';

const clients = new WeakMap<EditorStore, DeployClient>();

export function deployClientOf(store: EditorStore): DeployClient {
  let c = clients.get(store);
  if (!c) {
    c = createDeployClient();
    clients.set(store, c);
  }
  return c;
}

/** (Testes) troca o cliente da rota. */
export function setDeployClient(store: EditorStore, client: DeployClient): void {
  clients.set(store, client);
}

const failureFrom = (e: unknown): DeployFailure =>
  e instanceof DeployFailureError
    ? e.failure
    : isServerDown(e)
      ? // W17 (AMIGO-03): o servidor do VNbobo fechado não é "tente de novo" — é abrir o VNbobo.cmd
        {
          code: 'client',
          message: SERVER_DOWN_TEXT,
          whatToDo: 'Abra o VNbobo.cmd (a janela preta) e publique de novo.',
        }
      : { code: 'client', message: e instanceof Error ? e.message : String(e), whatToDo: 'Tente de novo.' };

/** O resumo à espera do "Publicar agora" já venceu (o servidor recusaria)? */
const planExpired = (v: PublishView): boolean => !v.plan || Date.parse(v.plan.expiresAt) <= Date.now();

/**
 * O resumo, o envio ou a falha terminou com a janela FECHADA ("Continuar em segundo plano", ou fechada durante o
 * progresso): marca para o próximo Publicar abrir NESSE resultado e avisa na barra (com o link, quando há).
 */
function finishedOutOfSight(store: EditorStore, level: 'info' | 'error', text: string): void {
  const v = publishView(store.getState());
  if (v.open) return;
  patchPublish(store, { unseen: true });
  store.getState().notify(level, text);
}

/** A frase da barra para um envio que terminou com a janela fechada. */
export function sentNotice(o: CommitOutcome): string {
  if (o.output) return `Pacote pronto ✓: ${o.output.file}. Clique em Publicar para ver o passo a passo.`;
  const where = o.siteUrl ? `: ${o.siteUrl}` : '';
  return o.live
    ? `O jogo foi publicado — No ar ✓${where}. Clique em Publicar para copiar o link ou ver o QR.`
    : `O jogo foi enviado${where} — a hospedagem ainda está montando o site (o link atualiza sozinho em alguns minutos).`;
}

/** A frase da barra para uma falha com a janela fechada. */
const failureNotice = (f: DeployFailure, before: boolean): string =>
  `${before ? 'A publicação parou antes do envio' : 'A publicação parou'}: ${f.message}${f.whatToDo ? ` O que fazer: ${f.whatToDo}` : ''}`;

/** Lê o `publish.json` e as contas deste PC (`null` = sem servidor do VNbobo ou sem a rota). */
export async function loadDeploySettings(env: Env): Promise<DeploySettings | null> {
  const at = publishTarget(env);
  if (!at) return null;
  try {
    const settings = await deployClientOf(env.store).settings(at);
    patchPublish(env.store, { settings });
    return settings;
  } catch {
    return null;
  }
}

/** O destino desta janela: o escolhido nela, senão o lembrado. */
export function currentDestination(v: Pick<PublishView, 'destination' | 'settings'>): string {
  return v.destination ?? rememberedDestination(v.settings);
}

/**
 * Jogo › Publicar (1 clique): abre a janela e segue para o destino lembrado — "Só gerar a pasta" gera o site como
 * antes; um destino pronto neste PC gera o site e mostra o RESUMO para confirmar; um destino sem a conta daqui pede
 * para configurar. NUNCA envia.
 *
 * W16: o clique responde NA HORA (`beginPublish`: o progresso e o relógio a partir do clique) e só DEPOIS espera as
 * configurações do servidor — esse pedido pode ficar na fila do navegador atrás da abertura do projeto (1,3–1,6 s
 * medidos no JANTAR logo depois de abrir; ~4 s na revisão da AC1), e antes a janela ficava parada em "Gerar o site".
 * A ordem do resto não muda (configurar = nada gravado nem gerado; o envio só pelo "Publicar agora").
 */
export async function startPublish(env: Env): Promise<PublishView> {
  const store = env.store;
  // W20: no editor como site, Jogo › Publicar abre a janela do Publicar no navegador (o .zip)
  if (!hasServer()) {
    openWebPublish(store);
    return publishView(store.getState());
  }
  const cur = publishView(store.getState());
  if (busy(cur)) return patchPublish(store, { open: true });
  // terminou com a janela fechada ("Continuar em segundo plano") e ninguém viu: mostra ESSE resultado (o "No ar ✓",
  // a falha ou o resumo ainda válido) em vez de gerar um resumo novo
  if (cur.unseen && !(cur.phase === 'confirm' && planExpired(cur)))
    return patchPublish(store, { open: true, unseen: false });
  const start = beginPublish(store);
  if (!publishTarget(env)) return publishProject(env, start);
  // espera longa: a janela diz o motivo (o preparo apaga a nota ao começar)
  const slow = setTimeout(() => {
    if (publishStarting(store, start)) patchPublish(store, { notes: [PUBLISH_WAITING_NOTE] });
  }, PUBLISH_WAIT.slowMs);
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  const settings = await Promise.race([
    loadDeploySettings(env),
    new Promise<typeof TIMED_OUT>((done) => (giveUp = setTimeout(() => done(TIMED_OUT), PUBLISH_WAIT.giveUpMs))),
  ]);
  clearTimeout(slow);
  clearTimeout(giveUp);
  // outro projeto aberto enquanto as configurações chegavam: este Publicar acabou (nada foi gravado nem gerado)
  if (store.getState().epoch !== start.epoch) return publishView(store.getState());
  // o servidor não respondeu no prazo: este começo acaba com o que fazer (o pedido, se chegar depois, só atualiza as
  // configurações da janela); um começo já trocado por outro não é mexido
  if (settings === TIMED_OUT) {
    if (!publishStarting(store, start)) return publishView(store.getState());
    failWith(store, SETTINGS_TIMEOUT_FAILURE, { notes: [] });
    // janela fechada na espera ("Continuar em segundo plano"): avisa na barra e o próximo Publicar abre na falha
    finishedOutOfSight(store, 'error', failureNotice(SETTINGS_TIMEOUT_FAILURE, true));
    return publishView(store.getState());
  }
  const v = publishView(store.getState());
  const dest = currentDestination({ destination: v.destination, settings });
  if (dest === FOLDER_DESTINATION || !settings?.file) return publishProject(env, start);
  const target = settings.file.targets.find((t) => t.id === dest);
  if (!target) return publishProject(env, start);
  if (!targetReady(target, settings))
    return patchPublish(store, {
      phase: 'setup',
      setup: target.kind,
      destination: dest,
      plan: null,
      startedAt: null,
      endedAt: null,
      notes: [],
      failure: {
        code: 'account.missing',
        message: 'A conta deste destino não está conectada neste computador: nada foi gerado nem enviado.',
        whatToDo: 'Conecte a conta abaixo (as configurações podem ter vindo de outro computador) e publique de novo.',
      },
    });
  return planDestination(env, dest, start);
}

/**
 * Gera o site do destino e pede o PLANO: no fim a janela fica na CONFIRMAÇÃO (fase `confirm`) com o resumo — o envio
 * só acontece pelo "Publicar agora". `start` = o começo já mostrado pelo clique (`beginPublish`).
 */
export async function planDestination(env: Env, targetId: string, start?: PublishStart): Promise<PublishView> {
  const store = env.store;
  const cur = publishView(store.getState());
  const prep = await preparePublish(env, { destination: targetId, settings: cur.settings }, start);
  if (!prep.ok) return prep.view;
  const { target: at, notes, alive, fail } = prep;
  patchPublish(store, { phase: 'building', notes: [...notes] });
  const prog = buildProgress(store, alive, notes);
  const tServer = performance.now();
  /** Fim do plano com a janela fechada: avisa na barra (o próximo Publicar abre nele). */
  const outOfSight = (view: PublishView): PublishView => {
    if (view.phase === 'confirm')
      finishedOutOfSight(
        store,
        'info',
        'O resumo da publicação está pronto (nada foi enviado): clique em Publicar para conferir e confirmar.',
      );
    else if (view.phase === 'refused')
      finishedOutOfSight(
        store,
        'error',
        'A publicação parou antes do envio: o site não pôde ser gerado. Clique em Publicar para ver os motivos.',
      );
    else if (view.phase === 'failed' || view.phase === 'setup')
      finishedOutOfSight(
        store,
        'error',
        failureNotice(view.failure ?? { code: 'client', message: view.message ?? '', whatToDo: '' }, true),
      );
    return publishView(store.getState());
  };
  try {
    const last = await deployClientOf(store).plan(at, targetId, (e) => {
      if (!alive()) return;
      if (e.t === 'plan') patchPublish(store, { phase: 'planning', step: null, done: prog.finished() });
      else if (e.t === 'step' || e.t === 'log' || e.t === 'note') prog.onEvent(e);
    });
    if (!alive()) return publishView(store.getState());
    if (last.t === 'planned')
      return outOfSight(
        patchPublish(store, {
          phase: 'confirm',
          plan: {
            planId: last.planId,
            expiresAt: last.expiresAt,
            targetId: last.targetId,
            summary: last.summary,
            ...(last.timings ? { timings: last.timings } : {}),
            clientMs: { ...prep.ms, server: Math.round(performance.now() - tServer) },
          },
          result: last.result,
          step: null,
          done: prog.finished(),
          endedAt: Date.now(),
        }),
      );
    if (last.t === 'refused')
      return outOfSight(
        patchPublish(store, { phase: 'refused', refusal: last.refusal, step: null, endedAt: Date.now() }),
      );
    if (last.t === 'failed') return outOfSight(failWith(store, last));
    return outOfSight(fail('A conferência terminou sem resumo.'));
  } catch (e) {
    if (!alive()) return publishView(store.getState());
    const f = failureFrom(e);
    // a conta sumiu do cofre deste PC entre abrir a janela e publicar: volta a configurar
    if (f.code === 'account.missing') {
      void loadDeploySettings(env);
      const kind = cur.settings?.file?.targets.find((t) => t.id === targetId)?.kind ?? null;
      return outOfSight(patchPublish(store, { phase: 'setup', setup: kind, failure: f, endedAt: Date.now() }));
    }
    return outOfSight(failWith(store, f));
  }
}

function failWith(store: EditorStore, f: DeployFailure, extra: Partial<PublishView> = {}): PublishView {
  return patchPublish(store, {
    phase: 'failed',
    failure: { code: f.code, message: f.message, whatToDo: f.whatToDo },
    message: f.message,
    step: null,
    endedAt: Date.now(),
    ...extra,
  });
}

/**
 * "Publicar agora" — o ÚNICO caminho do envio (o clique no botão da janela de confirmação). `confirmName` = o nome
 * digitado quando o destino tem conteúdo que não é de um jogo do VNbobo.
 */
export async function confirmPublish(env: Env, confirmName: string | null): Promise<PublishView> {
  const store = env.store;
  const v = publishView(store.getState());
  const at = publishTarget(env);
  if (v.phase !== 'confirm' || !v.plan || !at) return v;
  const plan = v.plan;
  const epoch = store.getState().epoch;
  const alive = (): boolean => store.getState().epoch === epoch;
  patchPublish(store, {
    phase: 'sending',
    send: { step: null, message: 'Começando o envio…', sent: 0, total: 0, log: [] },
    startedAt: Date.now(),
    endedAt: null,
    failure: null,
  });
  // o progresso muda dentro do callback: num objeto (o TypeScript não acompanha `let` mudado lá dentro)
  const send: { step: SendStep | null; message: string; sent: number; total: number } = {
    step: null,
    message: '',
    sent: 0,
    total: 0,
  };
  let log: string[] = [];
  try {
    const outcome = await deployClientOf(store).commit(at, plan.planId, confirmName, (e) => {
      if (!alive()) return;
      if (e.type === 'step') {
        send.step = e.step;
        send.message = e.message;
      } else if (e.type === 'progress') {
        send.sent = e.sent;
        send.total = e.total;
      } else if (e.type === 'log') log = [...log, e.message].slice(-SEND_LOG_KEEP);
      else return;
      patchPublish(store, { send: { ...send, log } });
    });
    if (!alive()) return publishView(store.getState());
    if (!outcome.ok) {
      const f = outcome.failure ?? failureFrom(new Error('O envio falhou.'));
      failWith(store, f);
      finishedOutOfSight(store, 'error', failureNotice(f, false));
      return publishView(store.getState());
    }
    patchPublish(store, { phase: 'live', outcome, plan: null, endedAt: Date.now() });
    // "Continuar em segundo plano": o aviso na barra (com o link); o próximo Publicar abre no "No ar ✓"
    finishedOutOfSight(store, 'info', sentNotice(outcome));
    void loadDeploySettings(env);
    return publishView(store.getState());
  } catch (e) {
    if (!alive()) return publishView(store.getState());
    const f = failureFrom(e);
    failWith(store, f);
    finishedOutOfSight(store, 'error', failureNotice(f, false));
    return publishView(store.getState());
  } finally {
    // o resumo é de uso único: depois do clique ele não vale mais (o servidor também recusa)
    if (alive() && publishView(store.getState()).phase !== 'confirm') patchPublish(store, { plan: null });
  }
}

/** Cancelar na confirmação (ou fechar a janela nela): o resumo é descartado — nada foi enviado. */
export function cancelPlan(store: EditorStore): PublishView {
  const v = publishView(store.getState());
  if (v.phase !== 'confirm') return v;
  return patchPublish(store, {
    phase: 'idle',
    plan: null,
    notes: ['Publicação cancelada: nada foi enviado.'],
    endedAt: Date.now(),
  });
}

/** Grava o `publish.json` pelo servidor (exemplo somente leitura: só nesta janela). */
async function saveFile(env: Env, file: NonNullable<DeploySettings['file']>): Promise<DeploySettings | DeployFailure> {
  const at = publishTarget(env) as DeployLocation | null;
  if (!at) return { code: 'no.server', message: 'Sem o servidor do VNbobo.', whatToDo: 'Use Arquivo › Salvar como….' };
  try {
    const settings = await deployClientOf(env.store).saveSettings(at, file);
    patchPublish(env.store, { settings });
    return settings;
  } catch (e) {
    return failureFrom(e);
  }
}

/**
 * Escolhe o destino da janela ("Publicar em…"): "Só gerar a pasta" ou um destino já configurado vira o lembrado (no
 * `publish.json`); um tipo sem configuração (ou sem a conta deste PC) abre a configuração. Não publica.
 */
export async function chooseDestination(
  env: Env,
  choice: TargetKind | typeof FOLDER_DESTINATION,
): Promise<PublishView> {
  const store = env.store;
  const v = publishView(store.getState());
  if (busy(v)) return v;
  const settings = v.settings ?? (await loadDeploySettings(env));
  if (choice === FOLDER_DESTINATION) {
    if (settings?.file?.default && !settings.readOnly)
      await saveFile(env, withDefault(settings.file, FOLDER_DESTINATION));
    return patchPublish(store, {
      destination: FOLDER_DESTINATION,
      phase: 'idle',
      setup: null,
      plan: null,
      failure: null,
    });
  }
  const existing = settings?.file?.targets.find((t) => t.kind === choice);
  if (existing && settings && targetReady(existing, settings)) {
    if (settings.file && settings.file.default !== existing.id && !settings.readOnly)
      await saveFile(env, withDefault(settings.file, existing.id));
    return patchPublish(store, { destination: existing.id, phase: 'idle', setup: null, plan: null, failure: null });
  }
  return patchPublish(store, { open: true, phase: 'setup', setup: choice, plan: null, failure: null });
}

/** Abre a configuração de um destino (mudar repositório, domínio…). */
export function openSetup(store: EditorStore, kind: TargetKind): PublishView {
  if (busy(publishView(store.getState()))) return publishView(store.getState());
  return patchPublish(store, { phase: 'setup', setup: kind, plan: null, failure: null });
}

/** Sai da configuração sem mudar nada. */
export function closeSetup(store: EditorStore): PublishView {
  return patchPublish(store, { phase: 'idle', setup: null, failure: null });
}

/**
 * Grava o destino configurado no `publish.json` (como o lembrado) e volta à janela; `thenPublish` = já segue para o
 * resumo (o 1º "Publicar" depois de configurar).
 */
export async function saveDestination(env: Env, form: TargetForm, thenPublish: boolean): Promise<PublishView | string> {
  const store = env.store;
  const built = buildTarget(form);
  if ('error' in built) return built.error;
  const v = publishView(store.getState());
  const settings = v.settings ?? (await loadDeploySettings(env));
  if (!settings) return 'O servidor do VNbobo não respondeu: as configurações não foram gravadas.';
  if (settings.readOnly)
    return 'Este projeto é um exemplo somente leitura: use Arquivo › Salvar como… para publicar uma cópia sua.';
  const r = await saveFile(env, withTarget(settings.invalid ? null : settings.file, built.target, true));
  if (!('accounts' in r)) return `${r.message} ${r.whatToDo}`.trim();
  patchPublish(store, { destination: built.target.id, phase: 'idle', setup: null, failure: null });
  if (thenPublish && targetReady(built.target, r)) return planDestination(env, built.target.id);
  return publishView(store.getState());
}

/** "Esconder dos buscadores" (padrão ligado), lembrado no `publish.json`. */
export async function setHideFromSearch(env: Env, hide: boolean): Promise<string | null> {
  const v = publishView(env.store.getState());
  const settings = v.settings ?? (await loadDeploySettings(env));
  if (!settings || settings.readOnly) return 'Não dá para guardar esta opção neste projeto.';
  const r = await saveFile(env, withHideFromSearch(settings.invalid ? null : settings.file, hide));
  return 'accounts' in r ? null : r.message;
}

/** Conecta uma conta (o token vai UMA vez ao servidor, que confere na hospedagem e guarda no cofre deste PC). */
export async function connectAccount(env: Env, req: ConnectRequest): Promise<CredentialMeta | DeployFailure> {
  try {
    const meta = await deployClientOf(env.store).connect(req);
    void loadDeploySettings(env);
    return meta;
  } catch (e) {
    return failureFrom(e);
  }
}

/** Esquece uma conta (apaga do cofre deste PC). */
export async function forgetAccount(env: Env, account: string): Promise<DeployFailure | null> {
  try {
    await deployClientOf(env.store).forget(account);
    void loadDeploySettings(env);
    return null;
  } catch (e) {
    return failureFrom(e);
  }
}

/** As contas deste PC (para a janela Contas de publicação). */
export async function listAccounts(env: Env): Promise<CredentialMeta[] | DeployFailure> {
  try {
    return await deployClientOf(env.store).accounts();
  } catch (e) {
    return failureFrom(e);
  }
}
