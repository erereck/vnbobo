/**
 * Painel **Variáveis** em GRADE (Jogo › Variáveis; E11 → F6 L05 — F6_DESENHO §D5.2): uma linha por variável, como
 * uma planilha — **Nome** · **Tipo** · **Valor inicial** · **Vale para** (Jogo todo / um capítulo — o `scope`) ·
 * **Capacidade** e **Itens de** (listas: a tabela dos itens, `itemTable`) · **Descrição** · **Usos** (número
 * clicável: a lista de lugares) · **Valor agora** (só com a prévia aberta: o valor do jogo, editável) · excluir.
 *
 * Nada do v1 se perde: criar (campo Nome + Adicionar, em cima), RENOMEAR (o nome antigo fica para os saves e todos
 * os usos acompanham), editar e EXCLUIR só sem uso (a recusa abre a lista de usos). Novo na grade: teclado de
 * planilha (`data/grid`), filtros ("sem uso", "do capítulo X"), ordenar, e COLAR várias linhas do Excel/Planilhas
 * (Nome, Tipo, Valor inicial, Vale para, Capacidade, Itens de, Descrição) = várias variáveis numa entrada — as que
 * têm nome inválido ficam VERMELHAS embaixo e não são gravadas até o nome servir.
 *
 * Renomear com a grade ordenada POR NOME muda a linha de lugar: a grade segue a variável (o Tab/Enter seguinte anda a
 * partir de onde ela foi parar). Os minigames da engine que leem uma variável pelo nome (a vida da batalha, o dinheiro
 * da loja, o estado do labirinto) aparecem nos Usos.
 */
import {
  Button,
  Dropdown,
  Field,
  Input,
  makeStyles,
  mergeClasses,
  MessageBar,
  MessageBarBody,
  Option,
  tokens,
} from '@fluentui/react-components';
import { scriptsPending } from '../../code/exports.ts';
import { ensureAuthorScripts } from '../../code/live.ts';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import type { ChapterId, JsonValue, TableId, VariableDef, VariableType } from '@vnbobo/format';
import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import { SelectField } from '../../actions/fields.tsx';
import { DataGrid, type DataGridHandle, type GridColumn, type GridCommit } from '../../data/grid/DataGrid.tsx';
import { parseDelimited } from '../../data/delimited.ts';
import { parseNumber } from '../../data/model.ts';
import {
  addVariable,
  defaultInitial,
  deleteVariable,
  initialFits,
  renameVariable,
  updateVariable,
  variableNameProblem,
  variableUseCounts,
  variableUses,
  type AddVariableArgs,
  type VariableUse,
} from '../../doc/commands/variables.ts';
import { isFullyLoaded, placeOf, type EditorDoc } from '../../doc/model.ts';
import { step } from '../../doc/transaction.ts';
import { usePreviewGame } from '../../preview/current-game.ts';
import type { Game } from '@vnbobo/runtime';

const useStyles = makeStyles({
  /** Campo com borda (Dropdown): a borda conta na altura — 46 px deixam o controle de dentro com 44. */
  coarse: { '@media (pointer: coarse)': { minHeight: '46px' } },
  pane: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '8px 10px 12px',
    minWidth: 0,
    height: '100%',
    boxSizing: 'border-box',
  },
  form: {
    display: 'flex',
    alignItems: 'flex-end',
    gap: '6px',
    flexWrap: 'wrap',
    padding: '8px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
  },
  row: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', minWidth: 0 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  uses: { margin: 0, paddingLeft: '18px', fontSize: tokens.fontSizeBase200 },
  usesBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    padding: '6px 8px',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    maxHeight: '180px',
    overflowY: 'auto',
    flexShrink: 0,
  },
  title: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase200 },
  grid: { display: 'flex', flexDirection: 'column', flexGrow: 1, minHeight: '160px' },
  small: { minWidth: '110px', width: '110px' },
});

export const TYPE_OPTIONS = [
  { value: 'number', label: 'Número' },
  { value: 'string', label: 'Texto' },
  { value: 'boolean', label: 'Sim/Não' },
  { value: 'list', label: 'Lista (itens)' },
];

/** Valor como texto da célula (número com vírgula, sim/não, lista com "; "). */
export function valueText(type: VariableType, v: JsonValue | undefined): string {
  if (v === undefined || v === null) return '';
  if (type === 'boolean' || typeof v === 'boolean') return v ? 'sim' : 'não';
  if (Array.isArray(v)) return v.map((x) => String(x)).join('; ');
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Valor inicial como texto do campo. */
export function initialText(v: VariableDef): string {
  return valueText(v.type, v.initial);
}

/** Texto digitado → valor do tipo (`null` = não serve). */
export function parseInitial(type: VariableType, text: string): JsonValue | null {
  const t = text.trim();
  switch (type) {
    case 'number':
      // a mesma leitura da grade de Dados: "1,5", "1.5" e o milhar do Excel em português ("1.500" = 1500)
      return t ? parseNumber(t) : 0;
    case 'string':
      return text;
    case 'boolean':
      if (/^(sim|s|verdadeiro|true|1)$/i.test(t)) return true;
      if (/^(não|nao|n|falso|false|0|)$/i.test(t)) return false;
      return null;
    case 'list':
      return t
        ? t
            .split(/\s*;\s*/)
            .filter((x) => x !== '')
            .map((x) => (/^-?\d+(?:\.\d+)?$/.test(x) ? Number(x) : x))
        : [];
  }
}

/** Tipo pelo texto colado ("Número", "numero", "number", "Lista"…); `null` = não reconhece. */
export function parseType(text: string): VariableType | null {
  const t = text.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (!t) return null;
  if (/^(numero|number|num|n)$/.test(t)) return 'number';
  if (/^(texto|text|string|str)$/.test(t)) return 'string';
  if (/^(sim\/nao|sim-nao|simnao|booleano|boolean|bool|logico)$/.test(t)) return 'boolean';
  if (/^(lista|lista \(itens\)|list|itens)$/.test(t)) return 'list';
  return null;
}

/**
 * As variáveis da partida da prévia, ou `null` antes do 1º slide (o runtime LANÇA ao ler `state` enquanto o jogo não
 * começou — e a prévia publica a partida logo ao criá-la).
 */
export function liveVars(game: Game | null): Readonly<Record<string, JsonValue>> | null {
  if (!game) return null;
  try {
    return game.state.vars;
  } catch {
    return null;
  }
}

/** Os lugares de `variableUses` em português (nunca a chave interna). */
const USE_PLACES: Readonly<Record<string, string>> = {
  'slide.onEnter': 'ao entrar',
  'slide.onExit': 'ao sair',
  'advance.tap': 'ao tocar',
  'advance.when': 'só deixar avançar quando',
  'slide.showWhen': 'mostrar na sequência só quando',
  'object.on': 'ação do objeto',
  'object.visibleWhen': 'visível quando',
  'object.enabledWhen': 'habilitado quando',
  'object.imageExpr': 'trocar imagem conforme',
  'control.label': 'rótulo',
  'control.meter': 'barra / contador',
  'control.textInput': 'campo de texto',
  'run.link': 'link no texto',
  'module.onWin': 'minigame: ao vencer',
  'module.onLose': 'minigame: ao perder',
  'challenge.onWin': 'desafio: ao vencer',
  'challenge.onLose': 'desafio: ao perder',
  'challenge.onSkip': 'desafio: ao pular',
  'chapter.unlockWhen': 'capítulo: libera quando',
  'project.saveFixups': 'correção de saves antigos',
};

function placeText(where: string): string {
  const w = where.startsWith('layout.') ? where.slice('layout.'.length) : where;
  const known = USE_PLACES[w];
  if (known) return known;
  const outcome = /^(module|challenge)\.outcomes\.(.+)$/.exec(w);
  if (outcome) return `${outcome[1] === 'module' ? 'minigame' : 'desafio'}: resultado "${outcome[2]}"`;
  const input = /^slide\.input\.(.+)$/.exec(w);
  if (input) return `tecla/botão "${input[1]}"`;
  if (/^slide\.watch:/.test(w)) return 'regra do slide';
  if (/^slide\.timer:/.test(w)) return 'temporizador';
  if (/^chapter\.watch:/.test(w)) return 'regra do capítulo';
  return 'outro lugar';
}

/** Um uso em texto ("Slide 3: ao entrar", "Capítulo Jogo: regra do capítulo"). */
export function usesText(doc: EditorDoc, u: VariableUse): string {
  // W17 (codigo-06): o script que lê/escreve a variável pelo nome
  if (u.script !== undefined) return `Script ${u.script.replace(/^scripts\//, '')}: vars.get/vars.set`;
  if (u.module !== undefined)
    return `Minigame ${u.moduleTitle ?? u.module}: ${u.label ?? u.configKey ?? 'configuração'}${u.explicit === false ? ' (pelo padrão)' : ''}`;
  if (u.slide) return `Slide ${placeOf(doc.project, u.slide)?.number ?? '?'}: ${placeText(u.where)}`;
  if (u.layout)
    return `Layout ${doc.project.layouts?.find((l) => l.id === u.layout)?.name ?? u.layout}: ${placeText(u.where)}`;
  if (u.chapter)
    return `Capítulo ${doc.project.chapters.find((c) => c.id === u.chapter)?.title ?? u.chapter}: ${placeText(u.where)}`;
  return `Projeto: ${placeText(u.where)}`;
}

// ---------------------------------------------------------------------------
// Linhas coladas com problema (não gravadas)
// ---------------------------------------------------------------------------

interface DraftRow {
  readonly id: number;
  readonly name: string;
  readonly args: Omit<AddVariableArgs, 'name'>;
  readonly problem: string;
}

/** Colunas da grade, na ordem (a mesma do colar). */
const COLS = ['name', 'type', 'initial', 'scope', 'max', 'itemTable', 'description', 'uses', 'now', 'delete'] as const;
type ColId = (typeof COLS)[number];

/**
 * As variáveis que a grade mostra, na ordem dela (filtro + ordenação). `countOf` = os usos de cada uma (o filtro "sem
 * uso" e a ordem "por usos"). Usado no desenho E depois de renomear (onde a variável foi parar — a grade segue a linha).
 */
export function visibleVariables(
  variables: readonly VariableDef[],
  filter: Filter,
  sort: Sort,
  countOf: (name: string) => number,
): VariableDef[] {
  let list = [...variables];
  if (filter === 'unused') list = list.filter((v) => countOf(v.name) === 0);
  else if (filter === 'series') list = list.filter((v) => v.scope === 'series');
  else if (filter.startsWith('chapter:'))
    list = list.filter((v) => v.scope === 'chapter' && `chapter:${v.chapter}` === filter);
  if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  else if (sort === 'uses') list.sort((a, b) => countOf(b.name) - countOf(a.name));
  return list;
}

/** "Vale para" como texto da célula: `series` ou `chapter:<id>`. */
function scopeValue(v: Pick<VariableDef, 'scope' | 'chapter'>): string {
  return v.scope === 'series' ? 'series' : `chapter:${v.chapter ?? ''}`;
}

/** Texto colado de "Vale para" → escopo (título ou ID de capítulo; "Jogo todo"/"série"). */
function parseScope(doc: EditorDoc, text: string): { scope: 'series' | 'chapter'; chapter?: ChapterId } | null {
  const t = text.trim();
  if (!t || /^(jogo todo|serie|série|series|jogo)$/i.test(t) || t === 'series') return { scope: 'series' };
  const low = (x: string): string => x.trim().toLowerCase();
  const bare = t.startsWith('chapter:') ? t.slice(8) : t.replace(/^(este capítulo|capítulo|capitulo)\s*:\s*/i, '');
  const ch = doc.project.chapters.find((c) => [low(c.id), low(c.title)].some((x) => x === low(t) || x === low(bare)));
  return ch ? { scope: 'chapter', chapter: ch.id } : null;
}

export type Filter = 'all' | 'unused' | 'series' | `chapter:${string}`;
export type Sort = 'project' | 'name' | 'uses';

export function VariablesPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  if (!doc) return <div className={styles.pane}>Abra um projeto.</div>;
  return <VariablesGrid doc={doc} env={env} />;
}

function VariablesGrid({ doc, env }: { doc: EditorDoc; env: ReturnType<typeof useEditorEnv> }) {
  const styles = useStyles();
  const game = usePreviewGame();
  const loaded = isFullyLoaded(doc);
  const [filter, setFilter] = useState<Filter>('all');
  const [sort, setSort] = useState<Sort>('project');
  const [shown, setShown] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<readonly DraftRow[]>([]);
  const [tick, setTick] = useState(0);
  const nextDraft = useRef(1);
  const grid = useRef<DataGridHandle | null>(null);
  const st = () => env.store.getState();

  // "Valor agora": o jogo da prévia muda as variáveis sozinho — relê 4× por segundo enquanto ela está aberta
  useEffect(() => {
    if (!game) return;
    const t = setInterval(() => setTick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [game]);

  const counts = useMemo(() => variableUseCounts(doc), [doc]);
  const chapters = doc.project.chapters;
  const tables = doc.project.tables;
  const vars = useMemo(
    () => visibleVariables(doc.project.variables, filter, sort, (n) => counts.get(n) ?? 0),
    [doc, filter, sort, counts],
  );
  /**
   * Onde a variável `name` está na grade DEPOIS do comando que acabou de entrar (renomear/criar com a grade ordenada):
   * `{ row }` se ela mudou de linha (a grade segue a linha), `null` se ficou (ou sumiu do filtro).
   */
  const followVariable = (name: string, from: number, renamedFrom?: string): GridCommit => {
    const now = st().doc;
    if (!now) return null;
    // os usos acompanham o renomear: a contagem do nome novo é a do velho (a ordem "por usos" não muda por isso)
    const countOf = (n: string): number => counts.get(n === name && renamedFrom ? renamedFrom : n) ?? 0;
    const at = visibleVariables(now.project.variables, filter, sort, countOf).findIndex((v) => v.name === name);
    return at >= 0 && at !== from ? { row: at } : null;
  };
  const realRows = vars.length;
  const rowCount = realRows + drafts.length;
  const uses = useMemo(() => (shown ? variableUses(doc, shown) : []), [doc, shown]);

  const columns = useMemo<GridColumn[]>(() => {
    const isList = (r: number): boolean => r < vars.length && vars[r]!.type === 'list';
    const nameOf = (r: number): string => (r < vars.length ? vars[r]!.name : (drafts[r - vars.length]?.name ?? ''));
    const cols: GridColumn[] = [
      {
        id: 'name',
        label: 'Nome',
        width: 130,
        kind: 'text',
        sticky: true,
        cellLabel: (r) => (r < vars.length ? `Nome da variável ${nameOf(r)}` : 'Nome da variável colada'),
        cellAttrs: (r) => ({ 'data-field': `variable.${nameOf(r)}.name` }),
      },
      {
        id: 'type',
        label: 'Tipo',
        width: 104,
        kind: 'select',
        options: () => TYPE_OPTIONS,
        cellLabel: (r) => `Tipo de ${nameOf(r)}`,
      },
      {
        id: 'initial',
        label: 'Valor inicial',
        width: 110,
        kind: 'text',
        cellLabel: (r) => `Valor inicial de ${nameOf(r)}`,
      },
      {
        id: 'scope',
        label: 'Vale para',
        width: 130,
        kind: 'select',
        headerTitle: 'Jogo todo: o valor atravessa os capítulos. Um capítulo: volta ao inicial quando ele recomeça.',
        options: () => [
          { value: 'series', label: 'Jogo todo' },
          ...chapters.map((c) => ({ value: `chapter:${c.id}`, label: c.title })),
        ],
        cellLabel: (r) => `Vale para de ${nameOf(r)}`,
      },
      {
        id: 'max',
        label: 'Capacidade',
        width: 84,
        kind: 'text',
        align: 'end',
        headerTitle: 'Listas: quantos itens cabem (vazio = sem limite).',
        editable: isList,
        cellLabel: (r) => `Capacidade de ${nameOf(r)}`,
      },
      {
        id: 'itemTable',
        label: 'Itens de',
        width: 110,
        kind: 'select',
        headerTitle: 'Listas: a tabela de Dados que diz quais itens existem (o "Dar item" vira uma escolha).',
        editable: isList,
        options: () => [{ value: '', label: '—' }, ...tables.map((t) => ({ value: t.id, label: t.id }))],
        cellLabel: (r) => `Itens de ${nameOf(r)}`,
      },
      {
        id: 'description',
        label: 'Descrição',
        width: 180,
        kind: 'text',
        cellLabel: (r) => `Descrição de ${nameOf(r)}`,
      },
      {
        id: 'uses',
        label: 'Usos',
        width: 56,
        kind: 'button',
        align: 'end',
        headerTitle: 'Quantos lugares usam a variável — clique para ver onde.',
        editable: (r) => r < vars.length,
        cellLabel: (r) => `Usos de ${nameOf(r)}`,
        cellAttrs: (r) => (r < vars.length ? { 'data-variable-uses': nameOf(r) } : {}),
      },
    ];
    if (game)
      cols.push({
        id: 'now',
        label: 'Valor agora',
        width: 100,
        kind: 'text',
        headerTitle: 'O valor no jogo da prévia aberta (mudar aqui muda o jogo, não o projeto).',
        editable: (r) => r < vars.length,
        cellLabel: (r) => `Valor agora de ${nameOf(r)}`,
      });
    cols.push({
      id: 'delete',
      label: '',
      width: 36,
      kind: 'button',
      cellLabel: (r) => (r < vars.length ? `Excluir ${nameOf(r)}` : `Descartar a linha colada ${nameOf(r)}`),
      cellAttrs: (r) => (r < vars.length ? { 'data-variable-delete': nameOf(r) } : { 'data-draft-discard': nameOf(r) }),
    });
    return cols;
  }, [vars, drafts, chapters, tables, game]);

  const colId = (col: number): ColId => columns[col]?.id as ColId;

  const text = (row: number, col: number): string => {
    const id = colId(col);
    if (row >= realRows) {
      const d = drafts[row - realRows];
      if (!d) return '';
      const a = d.args;
      switch (id) {
        case 'name':
          return d.name;
        case 'type':
          return a.type;
        case 'initial':
          return valueText(a.type, a.initial);
        case 'scope':
          return scopeValue({ scope: a.scope ?? 'series', ...(a.chapter ? { chapter: a.chapter } : {}) });
        case 'max':
          return a.max !== undefined ? String(a.max) : '';
        case 'itemTable':
          return a.itemTable ?? '';
        case 'description':
          return a.description ?? '';
        case 'delete':
          return '✕';
        default:
          return '';
      }
    }
    const v = vars[row]!;
    switch (id) {
      case 'name':
        return v.name;
      case 'type':
        return v.type;
      case 'initial':
        return initialText(v);
      case 'scope':
        return scopeValue(v);
      case 'max':
        return v.max !== undefined ? String(v.max) : '';
      case 'itemTable':
        return v.itemTable ?? '';
      case 'description':
        return v.description ?? '';
      case 'uses':
        return String(counts.get(v.name) ?? 0);
      case 'now':
        return game ? valueText(v.type, liveVars(game)?.[v.name]) : '';
      case 'delete':
        return '✕';
    }
  };

  /** Último aviso de um despacho recusado (a grade mostra na célula). */
  const refused = (): string => st().messages.at(-1)?.text ?? 'Não foi possível.';

  const updateDraft = (row: number, patch: (d: DraftRow) => DraftRow): GridCommit => {
    const d = drafts[row - realRows];
    if (!d) return null;
    const next = patch(d);
    const problem = variableNameProblem(doc.project, next.name);
    if (!problem) {
      // o nome serve: a variável entra no projeto (e a linha vermelha some)
      if (!st().dispatch(addVariable, { ...next.args, name: next.name })) {
        setDrafts((all) => all.map((x) => (x.id === d.id ? { ...next, problem: refused() } : x)));
        return refused();
      }
      setDrafts((all) => all.filter((x) => x.id !== d.id));
      // a variável nova entra na lista (no fim, ou no lugar da ordem escolhida): a grade vai com ela
      return followVariable(next.name, row);
    }
    setDrafts((all) => all.map((x) => (x.id === d.id ? { ...next, problem } : x)));
    return problem;
  };

  const commit = (row: number, col: number, t: string): GridCommit => {
    const id = colId(col);
    if (row >= realRows) {
      const d = drafts[row - realRows];
      if (!d) return null;
      switch (id) {
        case 'name':
          return updateDraft(row, (x) => ({ ...x, name: t.trim() }));
        case 'type': {
          const type = t as VariableType;
          return updateDraft(row, (x) => ({ ...x, args: { ...x.args, type, initial: defaultInitial(type) } }));
        }
        case 'initial': {
          const initial = parseInitial(d.args.type, t);
          if (initial === null) return 'Valor não combina com o tipo.';
          return updateDraft(row, (x) => ({ ...x, args: { ...x.args, initial } }));
        }
        case 'description':
          return updateDraft(row, (x) => ({ ...x, args: { ...x.args, description: t } }));
        default:
          return null;
      }
    }
    const v = vars[row]!;
    const ok = (done: boolean): string | null => (done ? null : refused());
    switch (id) {
      case 'name': {
        const name = t.trim();
        if (name === v.name) return null;
        const problem = variableNameProblem(doc.project, name, v.name);
        if (problem) return problem;
        if (!st().dispatch(renameVariable, { from: v.name, to: name })) return refused();
        // ordenada por nome, a variável muda de linha: a grade segue a variável
        return followVariable(name, row, v.name);
      }
      case 'type':
        if (t === v.type) return null;
        return ok(st().dispatch(updateVariable, { name: v.name, type: t as VariableType }));
      case 'initial': {
        const initial = parseInitial(v.type, t);
        if (initial === null) return 'Valor não combina com o tipo.';
        st().dispatch(updateVariable, { name: v.name, initial }, { coalesceKey: `variables:initial:${v.name}` });
        return null;
      }
      case 'scope': {
        if (t === scopeValue(v)) return null;
        return ok(
          t === 'series'
            ? st().dispatch(updateVariable, { name: v.name, scope: 'series' })
            : st().dispatch(updateVariable, { name: v.name, scope: 'chapter', chapter: t.slice(8) }),
        );
      }
      case 'max': {
        const s = t.trim();
        if (!s) return ok(v.max === undefined || st().dispatch(updateVariable, { name: v.name, max: null }));
        const n = Number(s);
        if (!Number.isInteger(n) || n < 1) return 'A capacidade é um número inteiro ≥ 1.';
        if (n === v.max) return null;
        return ok(st().dispatch(updateVariable, { name: v.name, max: n }));
      }
      case 'itemTable':
        if (t === (v.itemTable ?? '')) return null;
        return ok(st().dispatch(updateVariable, { name: v.name, itemTable: t ? (t as TableId) : null }));
      case 'description':
        if (t === (v.description ?? '')) return null;
        st().dispatch(updateVariable, { name: v.name, description: t }, { coalesceKey: `variables:desc:${v.name}` });
        return null;
      case 'now': {
        if (!game) return null;
        const value = parseInitial(v.type, t);
        if (value === null) return 'Valor não combina com o tipo.';
        try {
          game.setVar(v.name, value);
        } catch (e) {
          return (e as Error).message;
        }
        setTick((n) => n + 1);
        return null;
      }
      default:
        return null;
    }
  };

  const activate = (row: number, col: number): void => {
    const id = colId(col);
    if (row >= realRows) {
      if (id === 'delete') {
        const d = drafts[row - realRows];
        if (d) setDrafts((all) => all.filter((x) => x.id !== d.id));
      }
      return;
    }
    const v = vars[row]!;
    if (id === 'uses') setShown((cur) => (cur === v.name ? null : v.name));
    if (id === 'delete') {
      // W17 (codigo-06): os scripts lidos ANTES — um script que lê/escreve a variável é uso (o Excluir recusa)
      const del = (): void => {
        if (!st().dispatch(deleteVariable, { name: v.name })) setShown(v.name);
      };
      if (!scriptsPending(doc)) del();
      else
        void ensureAuthorScripts(env.store)
          .catch(() => undefined)
          .then(del);
    }
  };

  /** Colar uma planilha: por cima das linhas mostradas e, depois da última, variáveis NOVAS — numa entrada. */
  const paste = (at: { row: number; col: number }, cells: string[][]): void => {
    const steps = [];
    const newDrafts: DraftRow[] = [];
    const taken = new Set(doc.project.variables.flatMap((v) => [v.name, ...(v.aliases ?? [])]));
    const project = { variables: [...doc.project.variables] };
    let bad = 0;
    for (const [i, line] of cells.entries()) {
      const row = at.row + i;
      const fields: Partial<Record<ColId, string>> = {};
      line.forEach((cell, j) => {
        const id = colId(at.col + j);
        if (id) fields[id] = cell;
      });
      const existing = row < realRows ? vars[row] : undefined;
      const type = (fields.type !== undefined ? parseType(fields.type) : null) ?? existing?.type ?? 'number';
      const args: Omit<AddVariableArgs, 'name'> = { type };
      if (fields.initial !== undefined) {
        const initial = parseInitial(type, fields.initial);
        if (initial !== null && initialFits(type, initial)) args.initial = initial;
      }
      if (fields.scope !== undefined) {
        const sc = parseScope(doc, fields.scope);
        if (sc) {
          args.scope = sc.scope;
          if (sc.chapter) args.chapter = sc.chapter;
        }
      }
      if (fields.max !== undefined && type === 'list' && /^\d+$/.test(fields.max.trim()) && Number(fields.max) >= 1)
        args.max = Number(fields.max);
      if (fields.itemTable !== undefined && type === 'list' && tables.some((t) => t.id === fields.itemTable?.trim()))
        args.itemTable = fields.itemTable.trim();
      if (fields.description !== undefined && fields.description.trim()) args.description = fields.description.trim();
      if (existing) {
        const upd = { name: existing.name, ...args, ...(fields.type === undefined ? { type: existing.type } : {}) };
        steps.push(step(updateVariable, upd));
        const to = fields.name?.trim();
        if (to && to !== existing.name) {
          const problem = variableNameProblem(project, to, existing.name);
          if (!problem) steps.push(step(renameVariable, { from: existing.name, to }));
          else bad++;
        }
        continue;
      }
      const name = (fields.name ?? '').trim();
      const problem = taken.has(name) ? `Já existe a variável "${name}".` : variableNameProblem(project, name);
      if (problem) {
        newDrafts.push({ id: nextDraft.current++, name, args, problem });
        continue;
      }
      taken.add(name);
      project.variables.push({ name, type, initial: 0, scope: 'series' });
      steps.push(step(addVariable, { ...args, name }));
    }
    if (steps.length) st().dispatchBatch('Colar variáveis', steps);
    if (newDrafts.length) {
      setDrafts((all) => [...all, ...newDrafts]);
      st().notify(
        'warning',
        `${newDrafts.length} ${newDrafts.length === 1 ? 'linha colada tem' : 'linhas coladas têm'} nome que não serve ` +
          '(em vermelho, embaixo): corrija o nome para criar a variável, ou descarte a linha.',
      );
    } else if (bad)
      st().notify('warning', `${bad} ${bad === 1 ? 'nome colado não serve' : 'nomes colados não servem'}.`);
  };

  const clear = (b: { r0: number; r1: number; c0: number; c1: number }): void => {
    // Delete apaga a DESCRIÇÃO (o único campo que pode ficar vazio); nome/tipo/escopo não somem por engano
    const steps = [];
    for (let r = b.r0; r <= Math.min(b.r1, realRows - 1); r++)
      for (let c = b.c0; c <= b.c1; c++) {
        const v = vars[r]!;
        if (colId(c) === 'description' && v.description)
          steps.push(step(updateVariable, { name: v.name, description: '' }));
        if (colId(c) === 'max' && v.max !== undefined) steps.push(step(updateVariable, { name: v.name, max: null }));
        if (colId(c) === 'itemTable' && v.itemTable)
          steps.push(step(updateVariable, { name: v.name, itemTable: null }));
      }
    if (steps.length) st().dispatchBatch('Apagar', steps);
  };

  const problemOf = (row: number, col: number): string | null =>
    row >= realRows && colId(col) === 'name' ? (drafts[row - realRows]?.problem ?? null) : null;

  return (
    <div className={styles.pane} data-testid="variables-pane">
      <span className={styles.hint}>
        Variáveis guardam o que muda no jogo (placar, nome do jogador, itens). Use nas ações ("Somar 1 em Placar"), nas
        condições ("Quando Placar ≥ 3") e no texto com {'{Placar}'}. Dá para colar várias linhas de uma planilha.
      </span>
      {!loaded ? (
        <MessageBar intent="info">
          <MessageBarBody>O projeto ainda está carregando: renomear e excluir esperam o fim.</MessageBarBody>
        </MessageBar>
      ) : null}
      <NewVariable doc={doc} onPasteRows={(cells) => paste({ row: realRows, col: 0 }, cells)} />
      <div className={styles.row}>
        <Dropdown
          size="small"
          className={mergeClasses(styles.small, styles.coarse)}
          aria-label="Mostrar"
          value={filterLabel(filter, doc)}
          selectedOptions={[filter]}
          onOptionSelect={(_, d) => d.optionValue && setFilter(d.optionValue as Filter)}
        >
          <Option value="all">Todas</Option>
          <Option value="unused">Sem uso</Option>
          <Option value="series">Do jogo todo</Option>
          {chapters.map((c) => (
            <Option key={c.id} value={`chapter:${c.id}`} text={`Do capítulo ${c.title}`}>
              {`Do capítulo ${c.title}`}
            </Option>
          ))}
        </Dropdown>
        <Dropdown
          size="small"
          className={mergeClasses(styles.small, styles.coarse)}
          aria-label="Ordenar"
          value={sort === 'name' ? 'Por nome' : sort === 'uses' ? 'Por usos' : 'Ordem do projeto'}
          selectedOptions={[sort]}
          onOptionSelect={(_, d) => d.optionValue && setSort(d.optionValue as Sort)}
        >
          <Option value="project">Ordem do projeto</Option>
          <Option value="name">Por nome</Option>
          <Option value="uses">Por usos</Option>
        </Dropdown>
        <span className={styles.hint}>
          {realRows === doc.project.variables.length
            ? `${realRows} ${realRows === 1 ? 'variável' : 'variáveis'}`
            : `${realRows} de ${doc.project.variables.length}`}
        </span>
      </div>
      <div className={styles.grid}>
        <DataGrid
          label="Variáveis"
          testId="variables-grid"
          handle={grid}
          columns={columns}
          rowCount={rowCount}
          version={[doc, drafts, counts, tick] as const}
          rowKey={(r) => (r < realRows ? `v:${vars[r]!.name}` : `d:${drafts[r - realRows]?.id ?? r}`)}
          text={text}
          problem={problemOf}
          rowTone={(r) => (r >= realRows ? 'error' : undefined)}
          commit={commit}
          onActivate={activate}
          onPaste={paste}
          onClear={clear}
          emptyText={filter === 'all' ? 'Nenhuma variável ainda.' : 'Nenhuma variável neste filtro.'}
        />
      </div>
      {shown ? (
        <div className={styles.usesBox}>
          <span className={styles.title}>Onde "{shown}" é usada</span>
          {uses.length ? (
            <ul className={styles.uses} data-testid={`variable-uses-${shown}`}>
              {uses.slice(0, 50).map((u, i) => (
                <li key={i}>{usesText(doc, u)}</li>
              ))}
              {uses.length > 50 ? <li>… e mais {uses.length - 50}</li> : null}
            </ul>
          ) : (
            <span className={styles.hint} data-testid={`variable-uses-${shown}`}>
              Não é usada em nenhum lugar (pode excluir).
            </span>
          )}
        </div>
      ) : null}
    </div>
  );
}

function filterLabel(f: Filter, doc: EditorDoc): string {
  if (f === 'unused') return 'Sem uso';
  if (f === 'series') return 'Do jogo todo';
  if (f.startsWith('chapter:'))
    return `Do capítulo ${doc.project.chapters.find((c) => `chapter:${c.id}` === f)?.title ?? f.slice(8)}`;
  return 'Todas';
}

function NewVariable({ doc, onPasteRows }: { doc: EditorDoc; onPasteRows(cells: string[][]): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [name, setName] = useState('');
  const [type, setType] = useState<VariableType>('number');
  const [initial, setInitial] = useState('');
  const problem = name ? variableNameProblem(doc.project, name) : null;
  const value = parseInitial(type, initial);
  const submit = (): void => {
    if (!name.trim() || problem || value === null) return;
    const ok = env.store.getState().dispatch(addVariable, {
      name: name.trim(),
      type,
      initial: initial.trim() || type === 'string' ? value : defaultInitial(type),
    });
    if (ok) {
      setName('');
      setInitial('');
    }
  };
  // colar VÁRIAS linhas (ou colunas) no campo Nome = colar na grade, depois da última variável
  const onPaste = (e: ClipboardEvent<HTMLInputElement>): void => {
    const text = e.clipboardData.getData('text/plain');
    if (!/[\t\n\r]/.test(text.replace(/[\r\n]+$/, ''))) return;
    e.preventDefault();
    onPasteRows(parseDelimited(text, '\t'));
  };
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      data-testid="new-variable"
    >
      <Field
        label="Nome"
        validationState={problem ? 'error' : 'none'}
        {...(problem ? { validationMessage: problem } : {})}
        size="small"
      >
        <Input
          size="small"
          value={name}
          placeholder="Placar"
          aria-label="Nome da nova variável"
          onChange={(_, d) => setName(d.value)}
          onPaste={onPaste}
        />
      </Field>
      <Field label="Tipo" size="small">
        <SelectField
          label="Tipo da nova variável"
          fieldKey="new.type"
          value={type}
          options={TYPE_OPTIONS}
          onChange={(t) => setType(t as VariableType)}
        />
      </Field>
      <Field
        label="Valor inicial"
        size="small"
        validationState={value === null ? 'error' : 'none'}
        {...(value === null ? { validationMessage: 'Valor não combina com o tipo.' } : {})}
      >
        <Input
          size="small"
          value={initial}
          style={{ width: 96 }}
          aria-label="Valor inicial da nova variável"
          placeholder={type === 'number' ? '0' : type === 'boolean' ? 'não' : type === 'list' ? 'item1; item2' : ''}
          onChange={(_, d) => setInitial(d.value)}
        />
      </Field>
      <Button
        type="submit"
        size="small"
        appearance="primary"
        icon={<AddRegular />}
        disabled={!name.trim() || !!problem || value === null}
        data-testid="new-variable-add"
      >
        Adicionar
      </Button>
    </form>
  );
}
