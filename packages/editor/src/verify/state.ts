/**
 * Verificar Jogo na INTERFACE (E13): `runVerify(env)` abre o painel, espera o projeto terminar de
 * carregar, verifica no Worker (`runner.ts`), monta os achados (`findings.ts`) e os links relativos
 * fora das falas (`relative.ts`), guarda tudo no estado de VISÃO (`view.ext.verify` — nunca na
 * história) e publica a contagem na barra de status (`setWarnings`, contrato com o E03: o clique em
 * "N avisos" roda `game.verify`).
 *
 * O resultado diz de QUAL documento é (`doc`) e de qual abertura (`epoch`): o painel mostra "o jogo
 * mudou desde a verificação" e, noutro projeto, não mostra nada velho.
 */
import type { EditorEnv } from '../app/env.tsx';
import { scriptModules } from '../code/exports.ts';
import { loadScripts } from '../io/doc-files.ts';
import { sessionOf } from '../io/session.ts';
import { isFullyLoaded, placeOf, type EditorDoc } from '../doc/model.ts';
import type { EditorState, EditorStore } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { setWarnings } from '../status/warnings.ts';
import { countFindings, findingsFrom, type Finding, type FindingCounts } from './findings.ts';
import { placeText } from './navigate.ts';
import { looseRelativeLinks, type LooseLink } from './relative.ts';
import { createVerifyRunner, type VerifyRunner, type VerifyRunStats } from './runner.ts';

/** `view.ext[VERIFY_EXT]`. */
export const VERIFY_EXT = 'verify';

export interface VerifyView {
  readonly status: 'idle' | 'loading' | 'running' | 'done' | 'failed';
  /** Abertura do projeto (store `epoch`) a que o resultado pertence. */
  readonly epoch: number;
  /** Documento verificado (o painel compara com o atual). */
  readonly doc: EditorDoc | null;
  readonly findings: readonly Finding[];
  readonly loose: readonly LooseLink[];
  readonly counts: FindingCounts;
  /** Progresso do envio ao Worker (0..1) enquanto `running`. */
  readonly progress: number;
  readonly stats: VerifyRunStats | null;
  /** Tempo DENTRO do Worker (ms). */
  readonly engineMs: number | null;
  /** Slides verificados e os que faltaram (seção que não abriu). */
  readonly slides: number;
  readonly missing: number;
  readonly message?: string;
}

export const IDLE_VERIFY: VerifyView = {
  status: 'idle',
  epoch: -1,
  doc: null,
  findings: [],
  loose: [],
  counts: { errors: 0, warnings: 0, infos: 0 },
  progress: 0,
  stats: null,
  engineMs: null,
  slides: 0,
  missing: 0,
};

/** Estado do Verificar para o projeto ABERTO (outra abertura = `IDLE_VERIFY`, referência estável). */
export function verifyView(state: Pick<EditorState, 'view' | 'epoch'>): VerifyView {
  const v = state.view.ext[VERIFY_EXT] as VerifyView | undefined;
  return v && v.epoch === state.epoch ? v : IDLE_VERIFY;
}

function patchVerify(store: EditorStore, patch: Partial<VerifyView>): VerifyView {
  const st = store.getState();
  const next: VerifyView = { ...verifyView(st), ...patch, epoch: st.epoch };
  st.setViewExt(VERIFY_EXT, next);
  return next;
}

const runners = new WeakMap<EditorStore, VerifyRunner>();

/** O verificador (Worker) deste store — um por janela. Testes trocam por `setVerifyRunner`. */
export function verifyRunnerOf(store: EditorStore): VerifyRunner {
  let r = runners.get(store);
  if (!r) {
    r = createVerifyRunner();
    runners.set(store, r);
  }
  return r;
}

export function setVerifyRunner(store: EditorStore, runner: VerifyRunner): void {
  runners.get(store)?.dispose();
  runners.set(store, runner);
}

/** Espera o documento ficar todo carregado (ou trocar de abertura). `null` = desistiu. */
function whenLoaded(store: EditorStore, epoch: number): Promise<EditorDoc | null> {
  return new Promise((done) => {
    const check = (): boolean => {
      const st = store.getState();
      if (st.epoch !== epoch || !st.doc) {
        done(null);
        return true;
      }
      // pronto: tudo carregado — ou a carga acabou com seções que não abriram (verifica o que há; o
      // painel diz quantos slides faltaram)
      if ((isFullyLoaded(st.doc) && !st.loading) || (!st.loading && ioView(st).failed.length > 0)) {
        done(st.doc);
        return true;
      }
      return false;
    };
    if (check()) return;
    const stop = store.subscribe(() => {
      if (check()) stop();
    });
  });
}

export interface RunVerifyOptions {
  /** Abrir o painel Verificar (padrão true). */
  openPane?: boolean;
}

/** Jogo › Verificar Jogo (e o clique em "N avisos" da barra de status). */
export async function runVerify(env: Pick<EditorEnv, 'store'>, opts: RunVerifyOptions = {}): Promise<VerifyView> {
  const store = env.store;
  const st = store.getState();
  st.flushPending(); // texto digitado entra no documento antes de verificar
  if (opts.openPane !== false) st.setView({ taskPane: 'verify' });
  if (!st.doc) return verifyView(st);
  const epoch = st.epoch;
  if (!isFullyLoaded(st.doc) || st.loading) patchVerify(store, { status: 'loading', progress: 0 });
  let doc = await whenLoaded(store, epoch);
  if (!doc) return verifyView(store.getState());
  // fechamento da W17 (codigo-06): os scripts de MÓDULO que o documento ainda não leu entram antes de verificar (só
  // o texto; nada é executado) — sem eles o Verificar não sabe o que os scripts gravam (`scriptVars` = 'any') e não
  // acusa a variável não declarada (`script.varUndeclared`). Sem projeto aberto por uma fonte (testes), fica como está.
  const loaded = doc.files;
  const missing = [...new Set(scriptModules(doc).map((m) => m.entry))].filter((e) => !(e in loaded));
  if (missing.length && sessionOf(store).source) {
    await loadScripts(store, missing).catch(() => undefined);
    const now = store.getState();
    if (now.epoch !== epoch) return verifyView(now);
    doc = now.doc ?? doc;
  }
  patchVerify(store, { status: 'running', progress: 0 });
  try {
    const { result, stats } = await verifyRunnerOf(store).verify(doc, {
      onProgress: (p) => {
        // de 10 em 10 % (cada atualização redesenha o painel)
        const step = p.total ? Math.floor((p.sent / p.total) * 10) / 10 : 1;
        if (store.getState().epoch === epoch && verifyView(store.getState()).progress !== step)
          patchVerify(store, { progress: step });
      },
    });
    if (store.getState().epoch !== epoch) return verifyView(store.getState());
    const hasSlide = (id: string): boolean => placeOf(doc.project, id) !== null;
    // IDs de slide nas mensagens viram os nomes do painel ("Episódio 1 · Slide 12 · Parque")
    const findings = findingsFrom(result, hasSlide, (id) => (hasSlide(id) ? placeText(doc, id) : undefined));
    const loose = looseRelativeLinks(doc);
    const counts = countFindings(findings);
    setWarnings(store, { count: counts.errors + counts.warnings, source: 'verify' });
    return patchVerify(store, {
      status: 'done',
      doc,
      findings,
      loose,
      counts,
      progress: 1,
      stats,
      engineMs: result.ms.build + result.ms.verify + result.ms.integrity,
      slides: result.slides,
      missing: result.missing,
    });
  } catch (e) {
    if (store.getState().epoch !== epoch) return verifyView(store.getState());
    return patchVerify(store, {
      status: 'failed',
      message: e instanceof Error ? e.message : String(e),
    });
  }
}
