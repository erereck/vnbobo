/**
 * `useTable(id)` — a TABELA de Dados para quem a mostra (F6, L05 marco 1 — PLANO_F6 §2: o Inventário e a Loja da
 * L08 leem daqui; a janela Dados também). Lê a tabela sob demanda (`io/doc-files.ts` `loadTables`: abrir um projeto
 * não lê `data/`) e devolve a VISTA da grade (`data/model.ts` `tableView`: forma do arquivo, chave, colunas tipadas
 * declaradas ou inferidas, linhas). Mudar a tabela é sempre por comando (`doc/commands/data.ts`): `setCells`,
 * `insertRows`, `deleteRows`, `createTable` (a tabela de itens EMBUTIDA no formulário do Inventário)…
 *
 * Os seletores devolvem o que já está no documento (referências estáveis — zustand 5).
 */
import type { JsonValue, TableDef, TableId } from '@vnbobo/format';
import { useEffect, useMemo, useState } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { EditorStore } from '../doc/store.ts';
import { loadTables, type LoadFilesReport } from '../io/doc-files.ts';
import { refCatalog, tableView, type TableView } from './model.ts';

export interface TableState {
  /** `none` = sem tabela com esse ID; `loading` = lendo `data/…`; `error` = não deu para ler. */
  readonly status: 'none' | 'loading' | 'ready' | 'error';
  readonly def: TableDef | null;
  /** O JSON inteiro do arquivo (como está no documento). */
  readonly data: JsonValue | undefined;
  /** A vista da grade (forma, chave, colunas, linhas) — `null` enquanto não lida. */
  readonly view: TableView | null;
  readonly error: string | null;
}

/** Lê as tabelas `ids` (padrão: todas) se ainda não estão no documento — a mesma leitura da L01. */
export function ensureTables(store: EditorStore, ids?: readonly TableId[]): Promise<LoadFilesReport> {
  return loadTables(store, ids);
}

/** A tabela `id` (lida sob demanda) e a vista da grade. */
export function useTable(id: TableId | null | undefined): TableState {
  const env = useEditorEnv();
  const def = useEditor((s) => (id ? (s.doc?.project.tables.find((t) => t.id === id) ?? null) : null));
  const data = useEditor((s) => (id ? s.doc?.data[id] : undefined));
  const project = useEditor((s) => s.doc?.project ?? null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    if (!id || !def || data !== undefined) return;
    let alive = true;
    void loadTables(env.store, [id]).then((r) => {
      if (alive && r.failed.length) setError(r.failed.map((f) => f.error).join(' '));
    });
    return () => {
      alive = false;
    };
    // `def` e `data` só decidem SE lê (a referência nova de uma edição não dispara outra leitura)
  }, [env, id, !!def, data === undefined]);
  const view = useMemo(
    () => (def && data !== undefined && project ? tableView(def, data, refCatalog(project)) : null),
    [def, data, project],
  );
  return {
    status: !def ? 'none' : data !== undefined ? 'ready' : error ? 'error' : 'loading',
    def,
    data,
    view,
    error,
  };
}
