/**
 * Ambiente do editor para os componentes React: o store (documento/história/seleção/visão) e
 * a fonte do projeto aberto (para URLs de imagens e fontes). Hooks finos sobre o zustand.
 *
 * Também os REGISTROS de comandos e controles da interface (`useUiCommands`): qualquer componente
 * (barra de status, menus, o Backstage do E02, uma janela de tarefa) roda um comando pelo ID
 * (`commands.run('file.options', env)`) sem receber o registro por propriedade.
 */
import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { AssetResolver } from '@vnbobo/render';
import type { UiCommandRegistry } from '../commands-ui/registry.ts';
import type { EditorActions, EditorState, EditorStore } from '../doc/store.ts';
import type { ProjectSource } from '../io/source.ts';
import type { RibbonControlRegistry } from '../ribbon/controls.ts';

export interface EditorEnv {
  store: EditorStore;
  source: ProjectSource | null;
  assets: AssetResolver | null;
}

const EnvContext = createContext<EditorEnv | null>(null);

export function EditorEnvProvider({ env, children }: { env: EditorEnv; children: ReactNode }) {
  return <EnvContext.Provider value={env}>{children}</EnvContext.Provider>;
}

export function useEditorEnv(): EditorEnv {
  const env = useContext(EnvContext);
  if (!env) throw new Error('useEditorEnv fora do EditorEnvProvider');
  return env;
}

/**
 * O ambiente, ou `null` fora do provedor — para campos REUTILIZÁVEIS que também são montados sozinhos (testes) e só
 * LEEM o store num clique (L11: a variável padrão pela história de desfazer).
 */
export function useOptionalEditorEnv(): EditorEnv | null {
  return useContext(EnvContext);
}

/**
 * Lê do store com um seletor. ATENÇÃO (zustand 5): o seletor deve devolver um valor estável
 * (primitivo ou referência que já existe no estado) — objeto novo a cada chamada = laço infinito.
 */
export function useEditor<T>(selector: (s: EditorState & EditorActions) => T): T {
  return useStore(useEditorEnv().store, selector);
}

/** Registros da interface do app (comandos + controles da faixa). */
export interface UiRegistries {
  commands: UiCommandRegistry;
  controls: RibbonControlRegistry;
}

const RegistriesContext = createContext<UiRegistries | null>(null);

export function UiRegistriesProvider({ value, children }: { value: UiRegistries; children: ReactNode }) {
  return <RegistriesContext.Provider value={value}>{children}</RegistriesContext.Provider>;
}

/** Os registros do app (`null` fora do App — ex. um componente testado sozinho). */
export function useUiRegistries(): UiRegistries | null {
  return useContext(RegistriesContext);
}

/** O registro de comandos de interface (lança fora do App). */
export function useUiCommands(): UiCommandRegistry {
  const r = useContext(RegistriesContext);
  if (!r) throw new Error('useUiCommands fora do App');
  return r.commands;
}
