/**
 * "O projeto aberto foi GERADO do roteiro?" num lugar só (arquiteto do editor, F8 depois do fechamento — pedidos 2 e 3
 * da F8.03c): a barra de status, o texto de "em migração" do Arquivo › Informações, a página "Atualizar do roteiro"
 * (que só aparece em projeto gerado) e o comando `file.screenplayUpdate` perguntam aqui. Uma consulta por projeto
 * aberto (`epoch`): o resultado fica guardado por editor até o próximo projeto.
 */
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { EditorStore } from '../doc/store.ts';
import { fetchScreenplayStatus, openProjectLocation } from './client.ts';
import type { ScreenplayStatus } from './protocol.ts';

interface Entry {
  readonly epoch: number;
  readonly promise: Promise<ScreenplayStatus | null>;
  value: ScreenplayStatus | null | undefined;
}

const cache = new WeakMap<EditorStore, Entry>();

/**
 * O estado do roteiro do projeto aberto (`null` = sem projeto, fora do servidor local, raiz dos exemplos ou servidor
 * sem a rota). Consulta o servidor uma vez por projeto aberto.
 */
export function loadScreenplayStatus(store: EditorStore, fetcher?: typeof fetch): Promise<ScreenplayStatus | null> {
  const s = store.getState();
  const epoch = s.epoch;
  const hit = cache.get(store);
  if (hit && hit.epoch === epoch) return hit.promise;
  const loc = s.doc ? openProjectLocation(store) : null;
  // só projetos do servidor local, raiz `local` (os exemplos nunca são gerados pelo roteiro)
  const promise = !loc || loc.root !== 'local' ? Promise.resolve(null) : fetchScreenplayStatus(loc, fetcher);
  const entry: Entry = { epoch, promise, value: undefined };
  cache.set(store, entry);
  void promise.then((v) => {
    entry.value = v;
  });
  return promise;
}

/** O que já se sabe SEM esperar (`undefined` = ainda não consultado para o projeto aberto). */
export function knownScreenplayStatus(store: EditorStore): ScreenplayStatus | null | undefined {
  const hit = cache.get(store);
  return hit && hit.epoch === store.getState().epoch ? hit.value : undefined;
}

/** Projeto gerado do roteiro (marca do gerador), já sabido? */
export function isKnownGenerated(store: EditorStore): boolean {
  return !!knownScreenplayStatus(store)?.generated;
}

/** Gancho: o estado do roteiro do projeto aberto (`undefined` enquanto consulta). */
export function useScreenplayStatus(): ScreenplayStatus | null | undefined {
  const env = useEditorEnv();
  const epoch = useEditor((s) => s.epoch);
  const hasDoc = useEditor((s) => s.doc !== null);
  const [status, setStatus] = useState<ScreenplayStatus | null | undefined>(() => knownScreenplayStatus(env.store));
  useEffect(() => {
    let live = true;
    setStatus(knownScreenplayStatus(env.store));
    void loadScreenplayStatus(env.store).then((s) => {
      if (live) setStatus(s);
    });
    return () => {
      live = false;
    };
  }, [env.store, epoch, hasDoc]);
  return status;
}
