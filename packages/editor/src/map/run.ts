/**
 * Mapa do Jogo na INTERFACE (F6, L09) — a orquestração, no molde do `runVerify` (E13, `verify/state.ts`): espera o
 * projeto terminar de carregar, pede grafo + layout ao Worker do mapa (`runner.ts`) e guarda o resultado no estado
 * de VISÃO (`view.ext.map`, `state.ts`). Fica no bloco PREGUIÇOSO (só a tela do mapa importa isto).
 *
 * Os achados são os do Verificar que já existe: `ensureFindings` roda o Verificar Jogo (sem abrir o painel) quando
 * o resultado dele não é do documento atual — o mapa nunca roda o verificador por conta própria.
 */
import type { ChapterId, SectionId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { isFullyLoaded, type EditorDoc } from '../doc/model.ts';
import type { EditorStore } from '../doc/store.ts';
import { ioView } from '../io/view.ts';
import { runVerify, verifyView } from '../verify/state.ts';
import { createMapRunner, type MapRunner } from './runner.ts';
import { mapView, patchMap, type MapViewState } from './state.ts';

const runners = new WeakMap<EditorStore, { runner: MapRunner; epoch: number }>();
const latest = new WeakMap<EditorStore, number>();
/** O pedido em andamento (o comando `view.map` e a tela pedem o mesmo: o 2º reaproveita o 1º). */
const inflight = new WeakMap<
  EditorStore,
  { doc: EditorDoc; chapter: ChapterId | null; section: SectionId | null; done: Promise<MapViewState> }
>();

/** O runner (Worker) do mapa deste store — um por janela; outra abertura de projeto = esquece o enviado. */
export function mapRunnerOf(store: EditorStore): MapRunner {
  const epoch = store.getState().epoch;
  let r = runners.get(store);
  if (!r) {
    r = { runner: createMapRunner(), epoch };
    runners.set(store, r);
  } else if (r.epoch !== epoch) {
    r.runner.forget();
    r.epoch = epoch;
  }
  return r.runner;
}

/** Troca o runner (testes). */
export function setMapRunner(store: EditorStore, runner: MapRunner): void {
  runners.get(store)?.runner.dispose();
  runners.set(store, { runner, epoch: store.getState().epoch });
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

/**
 * Monta (ou reaproveita) o mapa do documento atual para o capítulo/seção do filtro. Só o pedido MAIS NOVO grava o
 * resultado (trocar o filtro duas vezes seguidas não deixa o primeiro por cima).
 */
export async function runMap(
  env: Pick<EditorEnv, 'store'>,
  layout: { chapter: ChapterId | null; section: SectionId | null } = mapView(env.store.getState()).filter,
): Promise<MapViewState> {
  const store = env.store;
  const st = store.getState();
  if (!st.doc) return mapView(st);
  const busy = inflight.get(store);
  if (busy && busy.doc === st.doc && busy.chapter === layout.chapter && busy.section === layout.section)
    return busy.done;
  const done = runMapNow(env, layout);
  inflight.set(store, { doc: st.doc, chapter: layout.chapter, section: layout.section, done });
  void done.finally(() => {
    if (inflight.get(store)?.done === done) inflight.delete(store);
  });
  return done;
}

async function runMapNow(
  env: Pick<EditorEnv, 'store'>,
  layout: { chapter: ChapterId | null; section: SectionId | null },
): Promise<MapViewState> {
  const store = env.store;
  const st = store.getState();
  if (!st.doc) return mapView(st);
  const ticket = (latest.get(store) ?? 0) + 1;
  latest.set(store, ticket);
  const epoch = st.epoch;
  if (!isFullyLoaded(st.doc) || st.loading) patchMap(store, { status: 'loading' });
  const doc = await whenLoaded(store, epoch);
  if (!doc || latest.get(store) !== ticket) return mapView(store.getState());
  patchMap(store, { status: 'running' });
  try {
    const { result, stats } = await mapRunnerOf(store).run(doc, layout.chapter, layout.section);
    if (store.getState().epoch !== epoch || latest.get(store) !== ticket) return mapView(store.getState());
    return patchMap(store, { status: 'done', doc, result, stats });
  } catch (e) {
    if (store.getState().epoch !== epoch || latest.get(store) !== ticket) return mapView(store.getState());
    return patchMap(store, { status: 'failed', message: e instanceof Error ? e.message : String(e) });
  }
}

/** Os achados do Verificar estão em dia com o documento? Senão, roda o Verificar Jogo (painel fechado). */
export function ensureFindings(env: Pick<EditorEnv, 'store'>): void {
  const st = env.store.getState();
  const v = verifyView(st);
  if (!st.doc || v.status === 'running' || v.status === 'loading') return;
  if (v.status === 'done' && v.doc === st.doc) return;
  void runVerify(env, { openPane: false });
}
