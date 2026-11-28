/**
 * O ATUALIZADOR do pacote portátil (F7, U1 — docs/F7_DESENHO.md §12): conferir se há versão nova (ao abrir, no
 * máximo 1× por dia, desligável; ou quando a pessoa pede), mostrar o que mudou, e — SÓ quando a pessoa clica —
 * baixar as partes que mudaram, conferir assinatura e sha256, montar `versoes/<nova>` (as partes iguais por link
 * físico), trocar o `atual.txt` e pedir para o VNbobo abrir de novo. "Voltar à versão anterior" só para ela e só
 * se a assinatura dela ainda confere. Nunca instala sozinho; qualquer falha = nada muda (a montagem é numa pasta
 * temporária, apagada).
 *
 * A pasta de PROJETOS não aparece aqui: ela fica fora do pacote (`Documentos\VNbobo`).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { access, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import type {
  AvailableUpdate,
  UpdateFailure,
  UpdateJob,
  UpdateJobPhase,
  UpdateStatus,
} from '../../src/update/protocol.ts';
import {
  APP_CONFIG_REL,
  INSTALLED_FORMAT,
  MANIFEST_FILE,
  PART_LABEL,
  PART_NAMES,
  PART_PREFIX,
  PARTIAL_PREFIX,
  SIGNATURE_FILE,
  UPDATE_LIMITS,
  UPDATE_TIMING,
  type PartName,
} from './config.ts';
import { codeOf, messageOf, NOTHING_CHANGED, UpdateError } from './errors.ts';
import {
  cleanupOldLayout,
  cleanupVersions,
  clearRestartNote,
  hashFilesCached,
  hashTree,
  linkTree,
  listTreeAsync,
  listVersions,
  readCurrent,
  readInstalled,
  readState,
  removeTree,
  versionDirOf,
  writeCurrent,
  writeFileAtomic,
  writeInstalled,
  writeState,
  type HashCache,
  type PackageLayout,
  type UpdateState,
} from './layout.ts';
import {
  assessManifest,
  validateAppConfig,
  verifyManifest,
  type AppUpdateConfig,
  type InstalledRecord,
  type TrustedKey,
  type UrlPolicy,
  type VerifiedManifest,
} from './manifest.ts';
import type { UpdateTransport } from './transport.ts';
import { extractPart, readPart, sha256Chunked } from './zip.ts';

export interface RestartRequest {
  readonly from: string;
  readonly to: string;
}

export interface UpdaterOptions {
  readonly layout: PackageLayout;
  /** Versão em uso (nome da pasta `versoes/<versão>` de onde o servidor roda). */
  readonly version: string;
  readonly transport: UpdateTransport;
  /** Sai e abre de novo (o lançador fecha o servidor, grava a porta e sai com 75). Ausente = não troca. */
  readonly restart?: (req: RestartRequest) => Promise<void> | void;
  /** Dá para reiniciar AGORA? (padrão: há `restart`). Sem reinício, Atualizar/Voltar recusam antes de mexer. */
  readonly canRestart?: () => boolean;
  /** Conferência de funcionamento da versão montada (padrão: `node --check app/server.mjs` com o Node DELA). */
  readonly smokeCheck?: (versionDir: string) => Promise<boolean>;
  readonly now?: () => number;
  readonly log?: (message: string) => void;
  /**
   * Espera antes de conferir em segundo plano as partes que NÃO mudam (padrão `UPDATE_TIMING.precheckDelayMs`): a
   * abertura do editor vem primeiro.
   */
  readonly precheckDelayMs?: number;
}

export interface Updater {
  status(): UpdateStatus;
  /** Ao abrir: o aviso guardado (sem rede) e, se ligado e já passou 1 dia, a conferência (em segundo plano). */
  start(): void;
  /** Conferência automática (só se ligada e devida). */
  checkIfDue(): Promise<void>;
  /** "Procurar agora" (pedido da pessoa: vale mesmo desligado; a falha aparece). */
  checkNow(): Promise<UpdateStatus>;
  /** "Atualizar agora": começa em segundo plano; recusa com a frase. */
  apply(): { started: true } | { started: false; error: UpdateFailure };
  rollback(): { started: true } | { started: false; error: UpdateFailure };
  setEnabled(enabled: boolean): UpdateStatus;
  /** Espera o trabalho/conferência/faxina em andamento (testes). */
  idle(): Promise<void>;
  /**
   * Quando a versão abriu de verdade: confirma a troca NA HORA (o `pendente.txt` sai) e começa a faxina em segundo
   * plano (versões velhas e o pacote antigo — até ~140 MB para apagar, sem segurar o servidor); a promessa é a
   * faxina (Atualizar/Voltar esperam por ela antes de mexer em `versoes/`).
   */
  confirmStarted(): Promise<void>;
}

/**
 * O `node --check` numa THREAD à parte: abrir um executável novo no Windows segura quem chama enquanto o antivírus
 * confere o arquivo (o `spawn` é síncrono até o processo existir) — medido: 0,7–0,8 s com o Node recém-baixado,
 * com o servidor do editor parado. Na thread, só ela espera.
 */
const NODE_CHECK_THREAD = `
const { parentPort, workerData } = process.getBuiltinModule('node:worker_threads');
const { spawn } = process.getBuiltinModule('node:child_process');
let child = null;
try {
  child = spawn(workerData.exe, ['--check', workerData.server], {
    stdio: 'ignore', windowsHide: true, env: workerData.env, timeout: workerData.timeoutMs,
  });
} catch {
  parentPort.postMessage(false);
}
if (child) {
  child.on('error', () => parentPort.postMessage(false));
  child.on('close', (code) => parentPort.postMessage(code === 0));
}
`;

/** A versão montada roda? `node --check` do servidor com o Node DELA (sintaxe + o executável abre). */
export function nodeCheck(versionDir: string): Promise<boolean> {
  const exe = join(versionDir, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
  const server = join(versionDir, 'app', 'server.mjs');
  if (!existsSync(exe) || !existsSync(server)) return Promise.resolve(false);
  const env: NodeJS.ProcessEnv = {};
  for (const k of ['SystemRoot', 'windir', 'TEMP', 'TMP', 'PATH']) if (process.env[k]) env[k] = process.env[k];
  const timeoutMs = 30_000;
  return new Promise((done) => {
    let settled = false;
    let worker: Worker | null = null;
    const finish = (ok: boolean): void => {
      if (settled) return;
      settled = true;
      done(ok);
      void worker?.terminate();
    };
    try {
      worker = new Worker(NODE_CHECK_THREAD, { eval: true, workerData: { exe, server, env, timeoutMs } });
    } catch {
      // sem threads (não deveria acontecer): aqui mesmo
      try {
        const child = spawn(exe, ['--check', server], { stdio: 'ignore', windowsHide: true, env, timeout: timeoutMs });
        child.on('error', () => finish(false));
        child.on('close', (code) => finish(code === 0));
      } catch {
        finish(false);
      }
      return;
    }
    worker.once('message', (ok: unknown) => finish(ok === true));
    worker.once('error', () => finish(false));
    worker.once('exit', () => finish(false));
  });
}

/** Lê o `app/update.json` da versão (`null` = ausente ou estragado: sem atualização automática). */
export function readAppConfig(versionDir: string, policy: UrlPolicy): AppUpdateConfig | null {
  try {
    return validateAppConfig(JSON.parse(readFileSync(join(versionDir, ...APP_CONFIG_REL.split('/')), 'utf8')), policy);
  } catch {
    return null;
  }
}

const failure = (action: UpdateFailure['action'], err: unknown, now: number): UpdateFailure => ({
  code: codeOf(err),
  message: messageOf(err),
  at: new Date(now).toISOString(),
  action,
});

/** O que vem antes de `novelo-update.json` no endereço (a assinatura fica ao lado). */
function signatureUrlOf(manifestUrl: string): string {
  return manifestUrl.endsWith(MANIFEST_FILE)
    ? `${manifestUrl.slice(0, -MANIFEST_FILE.length)}${SIGNATURE_FILE}`
    : `${manifestUrl}.sig`;
}

const b64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');

export function createUpdater(opts: UpdaterOptions): Updater {
  const { layout, version, transport } = opts;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? (() => undefined);
  const policy = transport.policy;
  const versionDir = versionDirOf(layout, version);
  const config = readAppConfig(versionDir, policy);
  const configured = !!config && config.manifestUrls.length > 0 && config.keys.length > 0;
  const smoke = opts.smokeCheck ?? nodeCheck;

  let state: UpdateState = readState(layout);
  let available: { verified: VerifiedManifest; info: AvailableUpdate } | null = null;
  let checking: Promise<void> | null = null;
  let job: UpdateJob | null = null;
  let jobDone: Promise<void> | null = null;
  /** Faxina da abertura (versões velhas, pacote antigo) em andamento. */
  let cleaning: Promise<void> | null = null;
  /**
   * CONFERÊNCIA ANTECIPADA: com versão nova conferida, o sha256 das partes da versão atual que NÃO mudam é calculado
   * em segundo plano (só leitura, um arquivo por vez) enquanto a pessoa lê o que mudou. O "Atualizar" reaproveita
   * o que já foi lido (o arquivo no disco é o mesmo — número, tamanho e data) e só lê o resto: a montagem fica no
   * link + download. Ler 130 MB recém-descompactados (o antivírus confere cada arquivo na 1ª leitura) levou até
   * 20 s dentro do "Atualizar" numa máquina carregada (medido).
   */
  const known: HashCache = new Map();
  let prechecking: Promise<void> | null = null;
  let precheckTimer: ReturnType<typeof setTimeout> | null = null;
  let precheckStop = false;
  let error: UpdateFailure | null = null;
  let restarting: { to: string } | null = null;

  const saveState = (patch: Partial<UpdateState>): void => {
    state = { ...state, ...patch };
    try {
      writeState(layout, state);
    } catch (e) {
      log(`não foi possível gravar o estado da atualização: ${(e as Error).message}`);
    }
  };

  const keys = (): readonly TrustedKey[] => config?.keys ?? [];
  const revoked = (): ReadonlySet<string> => new Set(state.revoked);
  const installedHere = (): InstalledRecord | null => readInstalled(versionDir);

  /** sha256 das partes INSTALADAS (do manifesto com que a versão atual entrou). */
  function installedParts(): Partial<Record<PartName, string>> {
    const rec = installedHere();
    if (!rec) return {};
    try {
      const m = JSON.parse(Buffer.from(rec.manifest, 'base64').toString('utf8')) as {
        parts?: Record<string, { sha256?: unknown }>;
      };
      const out: Partial<Record<PartName, string>> = {};
      for (const n of PART_NAMES) {
        const s = m.parts?.[n]?.sha256;
        if (typeof s === 'string') out[n] = s;
      }
      return out;
    } catch {
      return {};
    }
  }

  function describe(v: VerifiedManifest): AvailableUpdate {
    const mine = installedParts();
    const verdict = assessManifest(v.manifest, version);
    const parts = PART_NAMES.map((name) => {
      const p = v.manifest.parts[name];
      return { name, label: PART_LABEL[name], bytes: p.bytes, changed: mine[name] !== p.sha256 };
    });
    return {
      version: v.manifest.version,
      date: v.manifest.date ?? null,
      notes: [...v.manifest.notes],
      downloadBytes: parts.filter((p) => p.changed).reduce((s, p) => s + p.bytes, 0),
      parts,
      needsFullPackage: verdict.kind === 'needs-full-package',
    };
  }

  /**
   * A anterior ainda está no disco? O `status` é pedido pela página a cada meio segundo durante uma troca: o disco é
   * consultado (sem segurar o laço) no máximo a cada 5 s — e na hora quando a anterior muda ou a pessoa pede "Voltar".
   */
  let prevSeen: { name: string; ok: boolean; at: number } | null = null;
  let prevProbe = false;
  function previousVersion(fresh = false): string | null {
    const p = state.previous;
    if (!p || p === version) return null;
    const dir = join(versionDirOf(layout, p), 'app');
    const t = performance.now();
    if (fresh || prevSeen?.name !== p) prevSeen = { name: p, ok: existsSync(dir), at: t };
    else if (t - prevSeen.at > 5_000 && !prevProbe) {
      prevProbe = true;
      prevSeen = { ...prevSeen, at: t };
      void access(dir)
        .then(
          () => true,
          () => false,
        )
        .then((ok) => {
          prevProbe = false;
          // (o resultado só vale se a anterior ainda for a mesma)
          if (prevSeen?.name === p) prevSeen = { name: p, ok, at: performance.now() };
        });
    }
    return prevSeen.ok ? p : null;
  }

  function status(): UpdateStatus {
    return {
      mode: 'portable',
      version,
      configured,
      enabled: state.enabled,
      checking: checking !== null,
      lastCheckAt: state.lastCheckAt,
      available: available?.info ?? null,
      job,
      error,
      previous: previousVersion(),
      restarting,
    };
  }

  /** Guarda o manifesto conferido com versão nova (o aviso volta ao abrir de novo, sem rede). */
  function remember(v: VerifiedManifest | null): void {
    try {
      if (!v) {
        rmSync(layout.availableDir, { recursive: true, force: true });
        return;
      }
      mkdirSync(layout.availableDir, { recursive: true });
      writeFileAtomic(join(layout.availableDir, MANIFEST_FILE), v.bytes);
      writeFileAtomic(join(layout.availableDir, SIGNATURE_FILE), `${v.signature}\n`);
    } catch (e) {
      log(`não foi possível guardar o aviso de versão nova: ${(e as Error).message}`);
    }
  }

  /** Aplica um manifesto conferido: revogações (da reserva) e o aviso. */
  function adopt(v: VerifiedManifest): void {
    if (v.manifest.revoke.length) {
      const all = [...new Set([...state.revoked, ...v.manifest.revoke])];
      if (all.length !== state.revoked.length) {
        saveState({ revoked: all });
        log(`chave(s) desativada(s) pelo autor: ${v.manifest.revoke.join(', ')}`);
      }
    }
    const verdict = assessManifest(v.manifest, version);
    if (verdict.kind === 'not-newer') {
      available = null;
      remember(null);
      return;
    }
    available = { verified: v, info: describe(v) };
    remember(v);
    schedulePrecheck(available.info);
  }

  /** Agenda a conferência antecipada das partes que não mudam (uma vez; nunca durante um trabalho). */
  function schedulePrecheck(info: AvailableUpdate): void {
    if (prechecking || precheckTimer || job || restarting) return;
    const parts = info.parts.filter((p) => !p.changed).map((p) => p.name);
    if (parts.length === 0 || !installedHere()) return;
    precheckTimer = setTimeout(() => {
      precheckTimer = null;
      if (job || restarting) return;
      precheckStop = false;
      const run = (async () => {
        await cleaning;
        const t0 = performance.now();
        const rels = (await Promise.all(parts.map((n) => partFiles(versionDir, n)))).flat();
        await hashFilesCached(versionDir, rels, known, { concurrency: 1, stop: () => precheckStop });
        log(
          `conferência antecipada: ${known.size} de ${rels.length} arquivos das partes que não mudam (${parts.join(', ')}) em ${Math.round(performance.now() - t0)} ms`,
        );
      })()
        .catch((e: unknown) => log(`conferência antecipada: ${(e as Error).message}`))
        .finally(() => {
          if (prechecking === run) prechecking = null;
        });
      prechecking = run;
    }, opts.precheckDelayMs ?? UPDATE_TIMING.precheckDelayMs);
    precheckTimer.unref?.();
  }

  /** Para a conferência antecipada (o que já foi lido fica) e espera o arquivo em andamento. */
  async function stopPrecheck(): Promise<void> {
    if (precheckTimer) clearTimeout(precheckTimer);
    precheckTimer = null;
    precheckStop = true;
    await prechecking;
  }

  /** O aviso guardado de uma conferência anterior (conferido de novo: chave revogada desde então = some). */
  function loadRemembered(): void {
    const m = join(layout.availableDir, MANIFEST_FILE);
    const s = join(layout.availableDir, SIGNATURE_FILE);
    if (!configured || !existsSync(m) || !existsSync(s)) return;
    try {
      const v = verifyManifest(new Uint8Array(readFileSync(m)), readFileSync(s, 'utf8'), keys(), revoked(), policy);
      adopt(v);
    } catch {
      available = null;
      remember(null);
    }
  }

  /** Baixa e confere o manifesto pelos endereços, na ordem (o principal fora do ar → a reserva). */
  async function fetchManifest(): Promise<VerifiedManifest> {
    let lastError: unknown = new UpdateError('not-configured', 'Este VNbobo não tem endereço de atualização.');
    let verifyError: unknown = null;
    for (const url of config?.manifestUrls ?? []) {
      try {
        const bytes = await transport.get(url, {
          maxBytes: UPDATE_LIMITS.manifestBytes,
          timeoutMs: UPDATE_TIMING.manifestTimeoutMs,
        });
        const sig = await transport.get(signatureUrlOf(url), {
          maxBytes: UPDATE_LIMITS.signatureBytes,
          timeoutMs: UPDATE_TIMING.manifestTimeoutMs,
        });
        return verifyManifest(bytes, new TextDecoder().decode(sig), keys(), revoked(), policy);
      } catch (e) {
        lastError = e;
        if (e instanceof UpdateError && e.code !== 'network' && e.code !== 'blocked-url' && e.code !== 'too-big')
          verifyError ??= e;
        log(`conferência de atualização: ${messageOf(e)}`);
      }
    }
    throw verifyError ?? lastError;
  }

  async function runCheck(manual: boolean): Promise<void> {
    try {
      const v = await fetchManifest();
      adopt(v);
      saveState({ lastCheckAt: new Date(now()).toISOString() });
      if (manual) error = null;
    } catch (e) {
      // conferência automática: silêncio (o aviso só aparece com versão nova conferida); a pedido: a frase
      if (manual) error = failure('check', e, now());
      if (codeOf(e) !== 'network' && codeOf(e) !== 'not-configured')
        saveState({ lastCheckAt: new Date(now()).toISOString() });
    }
  }

  function check(manual: boolean): Promise<void> {
    if (!checking) {
      checking = runCheck(manual).finally(() => {
        checking = null;
      });
    }
    return checking;
  }

  function isDue(): boolean {
    if (!configured || !state.enabled) return false;
    const last = state.lastCheckAt ? Date.parse(state.lastCheckAt) : NaN;
    return !Number.isFinite(last) || now() - last >= UPDATE_TIMING.checkIntervalMs || last > now();
  }

  // ---- montar a versão nova -------------------------------------------------------------------------

  /** Onde foi o tempo da montagem em andamento (vai para o registro do servidor). */
  let timings: string[] = [];
  const ms = (t: number): string => `${Math.round(t)} ms`;

  const setPhase = (phase: UpdateJobPhase, doneBytes: number, totalBytes: number): void => {
    if (job) job = { ...job, phase, doneBytes, totalBytes };
  };

  /** O arquivo (relativo à pasta da versão) é da parte `name`? (`app/node_modules/` é da `fonts`) */
  const inPart = (name: PartName, rel: string): boolean =>
    rel.startsWith(PART_PREFIX[name]) && !(name === 'app' && rel.startsWith(PART_PREFIX.fonts));

  /** Arquivos da parte `name` dentro de `dir`. */
  const partFiles = async (dir: string, name: PartName): Promise<string[]> =>
    (await listTreeAsync(join(dir, ...PART_PREFIX[name].split('/').filter(Boolean))))
      .map((rel) => `${PART_PREFIX[name]}${rel}`)
      .filter((rel) => inPart(name, rel));

  /**
   * Parte IGUAL à instalada: link físico da versão atual, conferido arquivo a arquivo contra o registro dela
   * (`instalada.json`: mesmos arquivos, mesmo sha256). Não conferiu → apaga o que linkou e devolve `null` (a parte é
   * baixada). Protege de um arquivo CORROMPIDO ou apagado no disco (antivírus, disco, alguém mexendo na pasta);
   * o registro é local e não é assinado — contra quem escreve na pasta do pacote (a própria conta do Windows) não
   * há o que proteger: essa pessoa troca o `VNbobo.cmd` (F7_DESENHO §19).
   */
  async function linkPart(
    name: PartName,
    target: string,
    expected: Readonly<Record<string, string>> | null,
  ): Promise<Record<string, string> | null> {
    const t0 = performance.now();
    const linked = await linkTree(versionDir, target, PART_PREFIX[name], name === 'app' ? [PART_PREFIX.fonts] : []);
    const t1 = performance.now();
    const ours = await partFiles(target, name);
    const theirs = expected ? Object.keys(expected).filter((f) => inPart(name, f)) : null;
    let ok = !!theirs && theirs.length === ours.length && ours.every((f) => typeof expected?.[f] === 'string');
    const files = ok ? await hashFilesCached(target, ours, known) : {};
    if (ok) ok = ours.every((f) => files[f] === expected?.[f]);
    timings.push(
      `${name} igual: ${linked.linked} links + ${linked.copied} cópias em ${ms(t1 - t0)}, conferida em ${ms(performance.now() - t1)}`,
    );
    if (ok) return files;
    await Promise.all(ours.map((f) => rm(join(target, ...f.split('/')), { force: true })));
    return null;
  }

  async function download(name: PartName, v: VerifiedManifest, onBytes: (n: number) => void): Promise<Uint8Array> {
    const part = v.manifest.parts[name];
    let lastError: unknown = null;
    for (const mirror of v.manifest.mirrors) {
      try {
        const bytes = await transport.get(`${mirror}${part.file}`, {
          maxBytes: part.bytes,
          idleMs: UPDATE_TIMING.partIdleMs,
          onProgress: onBytes,
        });
        if (bytes.byteLength !== part.bytes || (await sha256Chunked(bytes)) !== part.sha256)
          throw new UpdateError(
            'bad-part',
            `A parte "${PART_LABEL[name]}" baixada não confere com a versão assinada (sha256). ${NOTHING_CHANGED}`,
          );
        return bytes;
      } catch (e) {
        lastError = e;
        onBytes(0);
        log(`parte ${name} de um espelho: ${messageOf(e)}`);
      }
    }
    throw lastError ?? new UpdateError('network', `Não foi possível baixar a atualização. ${NOTHING_CHANGED}`);
  }

  /**
   * Monta `versoes/<nova>` numa pasta temporária. As partes que mudaram são baixadas AO MESMO TEMPO em que as
   * iguais são linkadas e conferidas (o tempo total é o maior dos dois, não a soma); uma parte igual que não
   * conferir é baixada depois. Tudo assíncrono: o status continua respondendo com a fase de verdade.
   */
  async function buildVersion(v: VerifiedManifest): Promise<string> {
    const target = v.manifest.version;
    const partial = join(layout.versionsDir, `${PARTIAL_PREFIX}${target}-${randomBytes(3).toString('hex')}`);
    mkdirSync(partial, { recursive: true });
    const started = performance.now();
    timings = [];
    const mine = installedParts();
    const myFiles = installedHere()?.files ?? null;
    const files: Record<string, string> = {};
    const changed = PART_NAMES.filter((n) => mine[n] !== v.manifest.parts[n].sha256);
    const same = PART_NAMES.filter((n) => !changed.includes(n));
    let total = changed.reduce((s, n) => s + v.manifest.parts[n].bytes, 0);
    let done = 0;
    let inFlight = 0; // bytes da parte que está sendo baixada agora
    let downloading = false;
    let linking = same.length > 0;
    // a fase que a página mostra: baixando (com os bytes) > conferindo o que não mudou > conferindo a versão nova
    const phase = (): void =>
      setPhase(downloading ? 'baixando' : linking ? 'montando' : 'conferindo', done + inFlight, total);
    phase();
    const linkSame = async (): Promise<PartName[]> => {
      const failed: PartName[] = [];
      try {
        for (const name of same) {
          const linked = await linkPart(name, partial, myFiles);
          if (linked) Object.assign(files, linked);
          else failed.push(name);
        }
        return failed;
      } finally {
        linking = false;
        phase();
      }
    };
    const fetchPart = async (name: PartName): Promise<void> => {
      downloading = true;
      phase();
      const t0 = performance.now();
      let bytes: Uint8Array;
      try {
        bytes = await download(name, v, (n) => {
          inFlight = n;
          phase();
        });
      } finally {
        downloading = false;
        inFlight = 0;
      }
      done += bytes.byteLength;
      phase();
      const t1 = performance.now();
      Object.assign(files, (await extractPart(bytes, readPart(bytes, name), partial)).files);
      timings.push(
        `${name} baixada (${(bytes.byteLength / 1e6).toFixed(2)} MB) em ${ms(t1 - t0)}, extraída em ${ms(performance.now() - t1)}`,
      );
    };
    try {
      // (já com o tratamento: uma falha no link enquanto o download corre não vira "rejeição sem tratamento")
      const linkingDone = linkSame().then(
        (failed) => ({ failed, error: null }),
        (error: unknown) => ({ failed: [] as PartName[], error: { error } }),
      );
      let downloadError: { error: unknown } | null = null;
      try {
        for (const name of changed) await fetchPart(name);
      } catch (e) {
        downloadError = { error: e };
      }
      // espera o link terminar ANTES de qualquer coisa (inclusive de apagar a pasta temporária num erro)
      const linked = await linkingDone;
      if (downloadError) throw downloadError.error;
      if (linked.error) throw linked.error.error;
      // parte igual que não conferiu no disco: baixa
      total += linked.failed.reduce((s, n) => s + v.manifest.parts[n].bytes, 0);
      for (const name of linked.failed) {
        log(`a parte ${name} da versão atual não conferiu no disco: baixando`);
        await fetchPart(name);
      }
      phase();
      const cfg = readAppConfig(partial, policy);
      if (!cfg || cfg.version !== target)
        throw new UpdateError('bad-part', `A versão nova está incompleta (configuração). ${NOTHING_CHANGED}`);
      const ts = performance.now();
      const smoked = await smoke(partial);
      timings.push(`conferência de funcionamento em ${ms(performance.now() - ts)}`);
      if (!smoked) throw new UpdateError('smoke-failed', `A versão nova não abriu na conferência. ${NOTHING_CHANGED}`);
      const rec: InstalledRecord = {
        format: INSTALLED_FORMAT,
        version: target,
        manifest: b64(v.bytes),
        signature: v.signature,
        installedAt: new Date(now()).toISOString(),
        // em ordem (as partes foram montadas ao mesmo tempo)
        files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))),
      };
      writeInstalled(partial, rec);
      const final = versionDirOf(layout, target);
      if (existsSync(final) && !(await removeTree(layout, final)))
        throw new UpdateError('disk', `A pasta da versão ${target} está em uso. ${NOTHING_CHANGED}`);
      renameSync(partial, final);
      log(`versão ${target} montada em ${ms(performance.now() - started)}: ${timings.join('; ')}`);
      return final;
    } catch (e) {
      await removeTree(layout, partial);
      log(`montagem da ${target} desfeita depois de ${ms(performance.now() - started)}: ${timings.join('; ')}`);
      throw e;
    }
  }

  /**
   * Troca a versão em uso (a anterior fica para "Voltar") e pede o reinício. Qualquer passo que falhar (arquivo
   * travado pelo antivírus, somente leitura, disco) DESFAZ os anteriores antes da recusa — o "Nada foi mudado"
   * é verdade: `atual.txt`, `pendente.txt` e o estado (`previous`) voltam ao que eram, e a versão montada sai.
   */
  async function switchTo(kind: 'update' | 'rollback', to: string, previous: string | null): Promise<void> {
    setPhase('trocando', job?.doneBytes ?? 0, job?.totalBytes ?? 0);
    const before = state;
    const next: UpdateState = {
      ...state,
      previous,
      switching: { kind, from: version, to, previousBefore: state.previous },
    };
    const had = available;
    let pendingWritten = false;
    let stateWritten = false;
    let currentWritten = false;
    try {
      // ordem: `pendente.txt` (a de onde viemos — a nova não abriu → o VNbobo.cmd volta) → estado → `atual.txt`
      writeFileAtomic(layout.pendingFile, `${version}\r\n`);
      pendingWritten = true;
      writeState(layout, next);
      state = next;
      stateWritten = true;
      writeCurrent(layout, to);
      currentWritten = true;
      restarting = { to };
      available = null;
      remember(null);
      await opts.restart?.({ from: version, to });
    } catch (e) {
      restarting = null;
      const undo = (what: string, fn: () => void): void => {
        try {
          fn();
        } catch (u) {
          log(`não foi possível desfazer ${what}: ${(u as Error).message}`);
        }
      };
      if (currentWritten) undo('o atual.txt', () => writeCurrent(layout, version));
      if (pendingWritten) undo('o pendente.txt', () => rmSync(layout.pendingFile, { force: true }));
      if (stateWritten) {
        state = before;
        undo('o estado', () => writeState(layout, before));
      }
      if (had) {
        available = had;
        remember(had.verified);
      }
      if (kind === 'update') await removeTree(layout, versionDirOf(layout, to));
      if (e instanceof UpdateError) throw e;
      throw new UpdateError(
        'disk',
        `Não foi possível trocar de versão: o Windows não deixou gravar na pasta do VNbobo (antivírus ou arquivo somente leitura). ${NOTHING_CHANGED}`,
      );
    }
  }

  function guardStart(action: 'update' | 'rollback'): UpdateFailure | null {
    const t = now();
    if (job || restarting) return failure(action, new UpdateError('busy', 'Já tem uma atualização em andamento.'), t);
    if (!opts.restart || !(opts.canRestart?.() ?? true))
      return failure(action, new UpdateError('not-portable', 'Atualizar só funciona no VNbobo portátil.'), t);
    if (readCurrent(layout) !== version)
      return failure(
        action,
        new UpdateError('bad-layout', 'A versão em uso não é a do arquivo atual.txt — feche e abra o VNbobo de novo.'),
        t,
      );
    return null;
  }

  function runJob(kind: 'update' | 'rollback', to: string, work: () => Promise<void>): void {
    job = { kind, to, phase: kind === 'update' ? 'montando' : 'conferindo', doneBytes: 0, totalBytes: 0 };
    error = null;
    // a faxina da abertura (versões velhas) termina antes de mexer em `versoes/`; a conferência antecipada para
    // (o que ela já leu é reaproveitado — o resto o trabalho lê, com mais arquivos ao mesmo tempo)
    const cleaningNow = cleaning;
    jobDone = (async () => {
      await cleaningNow;
      await stopPrecheck();
      await work();
    })()
      .catch((e: unknown) => {
        error = failure(kind, e, now());
        restarting = null;
        log(`${kind === 'update' ? 'atualizar' : 'voltar'}: ${messageOf(e)}`);
      })
      .finally(() => {
        job = null;
        jobDone = null;
      });
  }

  function apply(): ReturnType<Updater['apply']> {
    const refused = guardStart('update');
    if (refused) return { started: false, error: refused };
    const a = available;
    if (!a)
      return {
        started: false,
        error: failure('update', new UpdateError('nothing', 'Não há versão nova conferida para instalar.'), now()),
      };
    if (a.info.needsFullPackage)
      return {
        started: false,
        error: failure(
          'update',
          new UpdateError(
            'needs-full-package',
            `Esta versão do VNbobo é velha demais para atualizar por aqui: baixe o pacote novo (zip). ${NOTHING_CHANGED}`,
          ),
          now(),
        ),
      };
    runJob('update', a.info.version, async () => {
      // conferido de novo agora (revogação nova, assinatura) antes de baixar
      const v = verifyManifest(a.verified.bytes, a.verified.signature, keys(), revoked(), policy);
      const verdict = assessManifest(v.manifest, version);
      if (verdict.kind !== 'newer')
        throw new UpdateError('not-newer', `A versão oferecida não é mais nova que a instalada. ${NOTHING_CHANGED}`);
      await buildVersion(v);
      await switchTo('update', v.manifest.version, version);
    });
    return { started: true };
  }

  /**
   * A versão anterior ainda confere? Assinatura com as chaves de hoje (sem as revogadas) e os arquivos iguais ao
   * registro dela (`instalada.json` — local, não assinado: pega arquivo corrompido ou apagado, não quem escreve na
   * pasta do pacote; ver `linkPart`).
   */
  async function verifyPrevious(prev: string): Promise<void> {
    const dir = versionDirOf(layout, prev);
    const rec = readInstalled(dir);
    if (!rec || rec.version !== prev)
      throw new UpdateError('no-previous', `A versão anterior não tem o registro de instalação. ${NOTHING_CHANGED}`);
    const theirKeys = readAppConfig(dir, policy)?.keys ?? [];
    const union = [...keys(), ...theirKeys.filter((k) => !keys().some((m) => m.id === k.id))];
    let v: VerifiedManifest;
    try {
      v = verifyManifest(new Uint8Array(Buffer.from(rec.manifest, 'base64')), rec.signature, union, revoked(), policy);
    } catch (e) {
      throw new UpdateError(
        'no-previous',
        `A assinatura da versão anterior não confere mais (${messageOf(e).replace(/\s*Nada foi mudado no VNbobo\.$/, '')}). ${NOTHING_CHANGED}`,
      );
    }
    if (v.manifest.version !== prev)
      throw new UpdateError('no-previous', `O registro da versão anterior não bate. ${NOTHING_CHANGED}`);
    const now_ = await hashTree(dir);
    const want = rec.files;
    const a = Object.keys(now_);
    const b = Object.keys(want);
    if (a.length !== b.length || b.some((f) => now_[f] !== want[f]))
      throw new UpdateError(
        'no-previous',
        `Os arquivos da versão anterior foram alterados ou apagados. ${NOTHING_CHANGED}`,
      );
  }

  function rollback(): ReturnType<Updater['rollback']> {
    const refused = guardStart('rollback');
    if (refused) return { started: false, error: refused };
    const prev = previousVersion(true);
    if (!prev)
      return {
        started: false,
        error: failure('rollback', new UpdateError('no-previous', 'Não há versão anterior guardada.'), now()),
      };
    runJob('rollback', prev, async () => {
      setPhase('conferindo', 0, 0);
      await verifyPrevious(prev);
      await switchTo('rollback', prev, null);
    });
    return { started: true };
  }

  async function checkIfDue(): Promise<void> {
    if (isDue()) await check(false);
  }

  return {
    status,
    start() {
      loadRemembered();
      void checkIfDue();
    },
    checkIfDue,
    async checkNow() {
      if (!configured) {
        error = failure(
          'check',
          new UpdateError('not-configured', 'Este VNbobo não tem endereço de atualização.'),
          now(),
        );
        return status();
      }
      await check(true);
      return status();
    },
    apply,
    rollback,
    setEnabled(enabled) {
      saveState({ enabled });
      return status();
    },
    async idle() {
      while (checking || jobDone || cleaning || prechecking) await (checking ?? jobDone ?? cleaning ?? prechecking);
    },
    confirmStarted() {
      // abriu: a troca está confirmada (o VNbobo.cmd não volta mais sozinho)
      rmSync(layout.pendingFile, { force: true });
      clearRestartNote(layout);
      const sw = state.switching;
      if (sw && sw.to !== version && sw.from === version) {
        // a versão nova não abriu e o VNbobo.cmd voltou para esta: o "anterior" de antes volta a valer
        saveState({ previous: sw.previousBefore, switching: null });
        error = failure(
          sw.kind,
          new UpdateError(
            'switch-failed',
            `A versão ${sw.to} não abriu neste computador e o VNbobo voltou sozinho para a ${version}. Seus projetos não foram tocados.`,
          ),
          now(),
        );
        log(`a versão ${sw.to} não abriu; de volta à ${version}`);
      } else if (sw) saveState({ switching: null });
      // a faxina em segundo plano (a lista do que apagar é tirada AGORA: uma montagem que começar depois fica)
      const keep = new Set([version, ...(state.previous ? [state.previous] : [])]);
      const versionsDone = cleanupVersions(layout, keep);
      const run = (async () => {
        const res = await versionsDone;
        if (res.removed.length) log(`versões antigas apagadas: ${res.removed.join(', ')}`);
        const old = await cleanupOldLayout(layout);
        if (old === 'removed') log('pastas do pacote antigo (node, app) apagadas');
        if (state.previous && !listVersions(layout).includes(state.previous)) saveState({ previous: null });
      })()
        .catch((e: unknown) => log(`faxina da atualização: ${(e as Error).message}`))
        .finally(() => {
          if (cleaning === run) cleaning = null;
        });
      cleaning = run;
      return run;
    },
  };
}
