/**
 * Comandos de ARQUIVOS DO PROJETO além das seções (F6, L01 — PLANO_F6 L01 "Documento"): as TABELAS
 * (`EditorDoc.data`, `data/<arquivo>.json`) e os SCRIPTS (`EditorDoc.files`, `scripts/**`). São os primitivos do
 * esqueleto: a grade de Dados (L05, `doc/commands/data.ts`) e o Editor de Scripts (L10) montam os gestos deles em
 * cima destes (ou escrevem os seus com `requireTable`/`requireScript`, de `../command.ts`).
 *
 * - Cada comando = UMA entrada de desfazer; `changedSince` lista SÓ o arquivo mexido (`data` / `files`).
 * - Tabela: exige a tabela LIDA (`requireTable`); a célula é trocada no LUGAR (patch pequeno: o SUB tem 66 cartas).
 * - Script: o texto vai com fim de linha LF (`scriptText`) e até 1 MB (`MAX_SCRIPT_BYTES`, o mesmo da rota `fs/`);
 *   a digitação fica na história do editor de código — o documento só muda ao salvar/aplicar o script.
 * - Nada de executar o que chega: o editor só guarda texto (quem empacota é o servidor, com confiança — L10/L04).
 */
import { castDraft } from 'immer';
import type { JsonValue, TableId } from '@vnbobo/format';
import { CommandError, defineCommand, requireScript, requireTable, type ContractSamples } from '../command.ts';
import { MAX_SCRIPT_BYTES, sameJson, scriptText } from '../model.ts';

/** Caminho dentro do JSON de uma tabela: chaves de objeto e índices de lista. */
export type TablePath = readonly (string | number)[];

const isContainer = (v: unknown): v is Record<string, JsonValue> | JsonValue[] => typeof v === 'object' && v !== null;

// ---------------------------------------------------------------------------
// Tabelas
// ---------------------------------------------------------------------------

/** Troca o JSON INTEIRO de uma tabela lida (colar uma planilha, importar `.csv`). */
export const setTableData = defineCommand<{ table: TableId; value: JsonValue }>({
  id: 'data.setTable',
  label: 'Editar Dados',
  apply(draft, { table, value }) {
    requireTable(draft, table);
    if (sameJson(draft.data[table], value)) return;
    draft.data[table] = castDraft(value);
  },
});

/**
 * Troca UM valor dentro de uma tabela lida (uma célula da grade): `path` = as chaves/índices até a célula
 * (`["Espada", "dano"]` na forma objeto por chave — `{ Espada: { dano } }`; na forma em lista, `[3, "preco"]`). O caminho precisa
 * EXISTIR até o pai (a célula pode ser nova); valor igual = nada (sem entrada).
 */
export const setTableCell = defineCommand<{ table: TableId; path: TablePath; value: JsonValue }>({
  id: 'data.setCell',
  label: 'Editar célula',
  apply(draft, { table, path, value }) {
    requireTable(draft, table);
    if (!path.length) throw new CommandError('Diga qual célula editar.');
    let parent: unknown = draft.data[table];
    for (const key of path.slice(0, -1)) {
      parent = isContainer(parent) ? (parent as Record<string | number, unknown>)[key] : undefined;
      if (!isContainer(parent)) throw new CommandError(`A célula ${path.join(' › ')} não existe na tabela ${table}.`);
    }
    if (!isContainer(parent)) throw new CommandError(`A tabela ${table} não tem linhas.`);
    const last = path[path.length - 1] as string | number;
    if (Array.isArray(parent) && (typeof last !== 'number' || last < 0 || last > parent.length))
      throw new CommandError(`A célula ${path.join(' › ')} não existe na tabela ${table}.`);
    const target = parent as Record<string | number, unknown>;
    if (sameJson(target[last], value)) return;
    target[last] = castDraft(value);
  },
});

// ---------------------------------------------------------------------------
// Scripts
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();

/**
 * Grava o texto de um script (cria ou substitui): o "Salvar"/"Aplicar" do Editor de Scripts. Criar NÃO exige o
 * script lido; substituir um que existe no disco e ainda não foi lido também não (o texto novo vence — quem chama
 * já mostrou o atual). Texto igual = nada.
 */
export const writeScript = defineCommand<{ path: string; text: string }>({
  id: 'script.write',
  label: 'Salvar Script',
  apply(draft, { path, text }) {
    requireScript(draft, path, false);
    const normalized = scriptText(text);
    if (encoder.encode(normalized).length > MAX_SCRIPT_BYTES)
      throw new CommandError('Script grande demais (máximo 1 MB): divida em arquivos menores dentro de scripts/.');
    if (draft.files[path] === normalized) return;
    draft.files[path] = normalized;
  },
});

/** Exclui um script lido (a gravação apaga o arquivo depois do `project.json`). */
export const deleteScript = defineCommand<{ path: string }>({
  id: 'script.delete',
  label: 'Excluir Script',
  apply(draft, { path }) {
    requireScript(draft, path, true);
    const used = (draft.project.modules ?? []).filter((m) => (m as { entry?: string }).entry === path).map((m) => m.id);
    if (used.length)
      throw new CommandError(
        `O script é usado pelo minigame ${used.join(', ')}: troque o minigame dos slides e exclua-o antes.`,
      );
    delete draft.files[path];
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  // o projeto sintético do contrato não tem tabela (as tabelas têm teste próprio: test/doc-data.test.ts)
  'data.setTable': 'skip',
  'data.setCell': 'skip',
  'script.write': () => [{ path: 'scripts/exemplo.ts', text: 'export default {};\r\n' }],
  // excluir exige o script lido (o projeto sintético não tem): test/doc-data.test.ts
  'script.delete': 'skip',
};
