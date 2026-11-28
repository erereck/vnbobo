/**
 * Ganchos da "Versão nova do VNbobo" para os componentes: o modelo da janela (`model.ts`; os testes passam o
 * deles pelo `UpdateModelProvider`) e o "gravar antes de reiniciar" com o Salvar de sempre da interface.
 */
import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { EditorEnv } from '../app/env.tsx';
import { uiSave } from '../app/backstage/actions.ts';
import { whenSaved } from '../io/save.ts';
import { updateModel, type SaveBeforeRestart, type UpdateModel, type UpdateModelState } from './model.ts';

const ModelContext = createContext<UpdateModel | null>(null);

export function UpdateModelProvider({ model, children }: { model: UpdateModel; children: ReactNode }) {
  return <ModelContext.Provider value={model}>{children}</ModelContext.Provider>;
}

export function useUpdateModel(): UpdateModel {
  return useContext(ModelContext) ?? updateModel();
}

/** Lê o estado com um seletor (valor estável: primitivo ou referência que já existe no estado). */
export function useUpdateState<T>(selector: (s: UpdateModelState) => T): T {
  return useStore(useUpdateModel().store, selector);
}

/**
 * Antes de reiniciar: o texto digitado entra no documento e o projeto é GRAVADO pelo Salvar da interface (com as
 * perguntas de sempre). Não gravou (cancelou, conflito, inválido) = a atualização não começa. Exemplo somente
 * leitura não tem o que gravar.
 */
export function saveOpenProject(env: EditorEnv): SaveBeforeRestart {
  return async () => {
    const s = env.store.getState();
    s.flushPending();
    if (!s.doc) return true;
    await whenSaved(env.store);
    if (!env.store.getState().isDirty()) return true;
    const r = await uiSave(env);
    return r.status === 'saved' || r.status === 'nothing' || r.status === 'readOnly';
  };
}
