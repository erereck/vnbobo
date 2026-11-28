/**
 * Barra de status: o seletor de ALCANCE sempre à vista (V02 — PLANO_F5 regra 7), logo depois dos
 * avisos. Este pedaço também liga, uma vez por store, o aviso "mudou também…" (`reach-watch.ts`) e
 * devolve ao slide visto o alcance LEMBRADO do projeto quando outro projeto abre.
 */
import { useEffect } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { StatusItemDef } from '../app/extensions.tsx';
import type { EditorStore } from '../doc/store.ts';
import { installReachWatch } from './reach-watch.ts';
import { restoreLinkScope } from './scope.ts';
import { ScopeMenu } from './ScopeMenu.tsx';

const watched = new WeakSet<EditorStore>();

/** Liga o aviso de alcance no store (uma vez) — exportado para os testes e para quem monta outro app. */
export function watchReach(store: EditorStore): void {
  if (watched.has(store)) return;
  watched.add(store);
  installReachWatch(store);
}

/** Ganchos da página para os testes no Edge (diagnóstico; nada do documento). */
function exposeTestHooks(store: EditorStore): void {
  const w = globalThis as { __vnboboEditor?: Record<string, unknown> };
  const hook = w.__vnboboEditor;
  if (!hook || hook['store'] !== store || hook['link']) return;
  void import('./test-hooks.ts').then((m) => {
    if (!hook['link']) hook['link'] = m.linkTestHooks(store);
  });
}

function ScopeStatus() {
  const env = useEditorEnv();
  const project = useEditor((s) => s.doc?.project.id ?? null);
  useEffect(() => {
    watchReach(env.store);
    exposeTestHooks(env.store);
  }, [env.store]);
  useEffect(() => {
    if (project) restoreLinkScope(env.store);
  }, [env.store, project]);
  return <ScopeMenu store={env.store} look="status" />;
}

export const STATUS_ITEMS: readonly StatusItemDef[] = [
  { id: 'link.scope', order: 10, side: 'start', component: ScopeStatus },
];
