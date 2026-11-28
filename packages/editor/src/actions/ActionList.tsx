/**
 * EDITOR DE LISTA de ações (dono: E11 → L06 — docs/EDITOR.md §11.2; PLANO_F6 L06): cada linha = uma ação do formato
 * com a FRASE legível ("Ir para: Cozinha (slide 12)", "Somar 1 em Placar", "Quando Placar ≥ 3: …"); clicar abre o
 * formulário dos campos (catálogo `ACTION_CATALOG`), com "Quando…" opcional (o `ConditionField` da L06); reordenar
 * arrastando (ou ↑/↓), excluir, "Adicionar ação…" por categoria.
 *
 * F6 (L06): **Se/Senão em blocos** — a ação `if` (o JSON de sempre) aparece como bloco "Se [condição] … Senão …",
 * com "+ Senão", "+ Senão, se…" (um `if` sozinho dentro do `else`, desenhado PLANO na mesma cadeia), recolher, e
 * ARRASTAR ações para dentro/fora do bloco (um contexto de arrastar só, na lista-raiz; os endereços das sublistas
 * vêm de `list-model.ts`). "Dar item"/"Tirar item" escolhem o item pelo SELETOR DE ITENS (sem aspas); "Executar
 * macro:" lista as funções do script (quando a guia Desenvolvedor sabe lê-las) e pede os argumentos por TIPO (JSON só
 * em "avançado"); uma linha "Ignorada pelo jogo: <macro>" ganha "Reescrever em script…" (guia Desenvolvedor).
 *
 * Toda mudança é uma FUNÇÃO sobre a lista atual (`ListUpdate`): quem é dono da lista lê o valor ATUAL do documento na
 * hora de despachar (um campo que grava no `blur` antes do clique em outro campo não é atropelado por uma cópia velha)
 * — UM comando por mudança, um desfazer.
 */
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import {
  Button,
  Dropdown,
  makeStyles,
  mergeClasses,
  Option,
  OptionGroup,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { ChevronDownRegular } from '@fluentui/react-icons/svg/chevron-down';
import { ChevronRightRegular } from '@fluentui/react-icons/svg/chevron-right';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { DismissRegular } from '@fluentui/react-icons/svg/dismiss';
import { ReOrderDotsVerticalRegular } from '@fluentui/react-icons/svg/re-order-dots-vertical';
import type { Action, IfAction, JsonValue, ObjectRef, RunScriptAction, SlideId } from '@vnbobo/format';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useEditorEnv, useOptionalEditorEnv, useUiRegistries } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { ConditionField, defaultCondition } from '../logic/ConditionField.tsx';
import { ItemPicker } from '../logic/ItemPicker.tsx';
import { argType, macrosOf, type MacroParam } from '../logic/macros.ts';
import { conditionPhrase, logicPhraseContext } from '../logic/phrases.ts';
import {
  actionPhrase,
  actionProblems,
  actionUi,
  catalogByCategory,
  CATEGORY_LABELS,
  fieldTextProblem,
  withField,
  type FieldDef,
  type FieldOption,
  type PhraseContext,
} from './catalog.ts';
import { exprProblem, templateVariablesProblem } from './condition.ts';
import { catalogContext } from './context.ts';
import {
  CheckField,
  FieldRow,
  MultiSelectField,
  NumberField,
  PendingText,
  refValue,
  SelectField,
  SlideField,
  SlidesField,
  useFieldStyles,
  useObjectOptions,
  valueRef,
  withCurrent,
} from './fields.tsx';
import { addrKey, insertAt, moveAction, moveTo, removeAt, replaceAt, withListAt, type ListAddr } from './list-model.ts';
import { setRewriteRequest } from './rewrite.ts';

// o construtor de condição mora na L06 (`logic/ConditionField.tsx`); o nome antigo continua valendo
export { ConditionField };

/** Mudança da lista, aplicada ao valor ATUAL do documento por quem é dono dela. */
export type ListUpdate = (list: Action[]) => Action[];

export interface ActionListProps {
  doc: EditorDoc;
  slide: SlideId;
  list: readonly Action[];
  onChange(update: ListUpdate, coalesceKey?: string): void;
  /** Rótulo da lista ("Ao clicar/tocar"). */
  label: string;
  /** Caminho estável (coalescência e `data-*` dos testes): `click`, `onEnter`, `click.0.then`… */
  path: string;
  /** Guia Desenvolvedor ligada (scripts no menu). */
  developer: boolean;
  depth?: number;
  /** Texto quando a lista está vazia. */
  empty?: string;
  /**
   * F6: endereço desta lista a partir da lista-raiz (o arrastar entre sublistas). Só as sublistas passam; a raiz é
   * `[]` (padrão).
   */
  addr?: ListAddr;
}

const useStyles = makeStyles({
  list: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 },
  nested: { paddingLeft: '10px', borderLeft: `2px solid ${tokens.colorNeutralStroke2}`, marginLeft: '4px' },
  row: {
    display: 'flex',
    flexDirection: 'column',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    minWidth: 0,
  },
  rowOpen: { boxShadow: `0 0 0 1px ${tokens.colorBrandStroke1}` },
  rowOver: { boxShadow: `0 -2px 0 0 ${tokens.colorBrandStroke1}` },
  block: { backgroundColor: tokens.colorNeutralBackground2 },
  head: { display: 'flex', alignItems: 'center', gap: '2px', minHeight: '32px', paddingRight: '2px' },
  phrase: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    textAlign: 'left',
    fontWeight: tokens.fontWeightRegular,
    minWidth: 0,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
    padding: '2px 4px',
  },
  blockPhrase: { fontWeight: tokens.fontWeightSemibold },
  handle: { cursor: 'grab', touchAction: 'none', color: tokens.colorNeutralForeground3, minWidth: '24px' },
  tool: { minWidth: '24px', width: '24px', height: '24px', padding: 0 },
  body: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '6px 8px 8px' },
  clauses: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '0 8px 8px 30px' },
  clause: {
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
  },
  clauseHead: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' },
  problems: { color: tokens.colorPaletteRedForeground1, fontSize: tokens.fontSizeBase200, padding: '0 8px 4px' },
  empty: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200, padding: '2px 0' },
  dropOver: { outline: `2px dashed ${tokens.colorBrandStroke1}`, outlineOffset: '2px' },
  add: { minWidth: '180px' },
  outcome: { display: 'flex', flexDirection: 'column', gap: '4px' },
});

type Rec = Record<string, unknown>;

// ---------------------------------------------------------------------------
// A árvore (lista-raiz + sublistas): um contexto de arrastar só
// ---------------------------------------------------------------------------

interface Tree {
  /** Muda a lista-RAIZ (o dono da raiz despacha). */
  update(fn: ListUpdate, coalesceKey?: string): void;
}

const TreeContext = createContext<Tree | null>(null);

/** Id de arrastar de uma linha (`a:<endereço>#<i>`) e da zona do fim de uma lista (`a:<endereço>#end`). */
const rowId = (addr: ListAddr, i: number): string => `a:${JSON.stringify(addr)}#${i}`;
const endId = (addr: ListAddr): string => `a:${JSON.stringify(addr)}#end`;

/** O endereço e a posição de um id de arrastar (`null` = não é nosso). */
export function parseDragId(id: string): { addr: ListAddr; index: number | 'end' } | null {
  const m = /^a:(.*)#(\d+|end)$/.exec(id);
  if (!m) return null;
  try {
    const addr = JSON.parse(m[1] as string) as ListAddr;
    return { addr, index: m[2] === 'end' ? 'end' : Number(m[2]) };
  } catch {
    return null;
  }
}

/**
 * O fim do arrastar na lista-raiz: a lista nova, ou `null` (soltou no mesmo lugar, dentro dela mesma, fora). PURO
 * (testado sem o navegador).
 */
export function dropResult(
  root: readonly Action[],
  activeId: string,
  overId: string | null,
  /** Soltou na metade de BAIXO da linha de outra lista: entra DEPOIS dela (na mesma lista vale o `moveTo`). */
  after = false,
): Action[] | null {
  const from = parseDragId(activeId);
  const to = overId ? parseDragId(overId) : null;
  if (!from || !to || from.index === 'end') return null;
  const other = addrKey(from.addr) !== addrKey(to.addr);
  const dest = to.index === 'end' ? Number.MAX_SAFE_INTEGER : to.index + (after && other ? 1 : 0);
  return moveAction(root, { addr: from.addr, index: from.index }, { addr: to.addr, index: dest });
}

/** Colisão: a área mais FUNDA sob o ponteiro (soltar dentro do bloco); senão o centro mais perto. */
const collision: CollisionDetection = (args) => {
  const within = pointerWithin(args);
  if (within.length) {
    // a área mais FUNDA vence (soltar DENTRO do bloco); na mesma lista, a LINHA vence a lista (o fim)
    const rank = (id: string | number): number => {
      const p = parseDragId(String(id));
      return p ? p.addr.length * 2 + (p.index === 'end' ? 0 : 1) : 0;
    };
    return [...within].sort((a, b) => rank(b.id) - rank(a.id));
  }
  return closestCenter(args);
};

// ---------------------------------------------------------------------------
// Um campo do formulário
// ---------------------------------------------------------------------------

/** Problema de um modelo de texto: sintaxe + variáveis declaradas nas partes `{…}`. */
export function templateProblem(text: string, doc: EditorDoc): string | null {
  return fieldTextProblem('template', text) ?? templateVariablesProblem(text, doc.project.variables);
}

interface FieldCtx {
  doc: EditorDoc;
  slide: SlideId;
  developer: boolean;
  path: string;
  action: Action;
  /** Endereço da lista da ação e a posição dela (sublistas: o arrastar entre listas). */
  addr: ListAddr;
  index: number;
  /** Grava um valor do campo (`undefined` = tira a chave). */
  set(value: unknown, coalesceKey?: string): void;
  /** Atualiza o campo a partir do valor ATUAL (sublistas, resultados). */
  nested(update: (current: unknown) => unknown, coalesceKey?: string): void;
  /** Muda a ação inteira a partir da ATUAL (campos que andam juntos: slides e pesos do sorteio). */
  patch(update: (a: Action) => Action): void;
}

function json(value: unknown): string {
  return value === undefined ? '' : JSON.stringify(value);
}

function ObjectRefField({ f, c }: { f: FieldDef; c: FieldCtx }) {
  const value = (c.action as unknown as Rec)[f.key] as ObjectRef | ObjectRef[] | undefined;
  const filter = f.kind === 'media' ? (k: string) => k === 'media' : undefined;
  const base = useObjectOptions(c.doc, c.slide, filter);
  const refs = value === undefined ? [] : Array.isArray(value) ? value : [value];
  const options = withCurrent(c.doc, c.slide, base, refs);
  if (f.kind === 'objects') {
    return (
      <MultiSelectField
        label={f.label}
        fieldKey={`${c.path}.${f.key}`}
        values={refs.map(refValue)}
        options={options}
        onChange={(vs) => (vs.length ? c.set(vs.map(valueRef)) : undefined)}
      />
    );
  }
  return (
    <SelectField
      label={f.label}
      fieldKey={`${c.path}.${f.key}`}
      value={refs[0] ? refValue(refs[0]) : null}
      options={options}
      onChange={(v) => c.set(f.kind === 'media' ? v : valueRef(v))}
    />
  );
}

function slotOptions(doc: EditorDoc, load: boolean): FieldOption[] {
  const n = Math.max(1, Math.min(9, doc.project.player?.saveSlots ?? 3));
  return [
    { value: '', label: load ? 'Escolher na hora' : 'Escolher na hora' },
    ...(load ? [{ value: 'latest', label: 'O mais recente (Continuar)' }] : []),
    ...Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `Espaço ${i + 1}` })),
    { value: 'quick', label: 'Salvamento rápido' },
    { value: 'auto', label: 'Salvamento automático' },
  ];
}

/** "Executar macro:" — a função: as exportações do script (guia Desenvolvedor) ou o nome digitado. */
function MacroFnField({ f, c }: { f: FieldDef; c: FieldCtx }) {
  const a = c.action as RunScriptAction;
  const macros = macrosOf(c.doc, a.module);
  const key = `${c.path}.${f.key}`;
  if (!macros.length)
    return (
      <PendingText
        label={f.label}
        fieldKey={key}
        value={a.fn}
        validate={(t) => (/^[A-Za-z_$][\w$]*$/.test(t.trim()) ? null : 'O nome da função: letras, números e "_".')}
        onCommit={(t, k) => c.set(t.trim(), k)}
      />
    );
  const options = macros.map((m) => ({
    value: m.name,
    label: `${m.file.replace(/^scripts\//, '')} › ${m.name}(${m.params.map((p) => p.name).join(', ')})`,
  }));
  if (!options.some((o) => o.value === a.fn)) options.push({ value: a.fn, label: `${a.fn} (não achada no script)` });
  return (
    <SelectField
      label={f.label}
      fieldKey={key}
      value={a.fn}
      options={options}
      onChange={(fn) =>
        c.patch((cur) => {
          const m = macros.find((x) => x.name === fn);
          const next = { ...(cur as RunScriptAction), fn };
          // os argumentos acompanham os parâmetros da função escolhida (padrões por tipo)
          if (m) {
            const args = m.params.map((p, i) => coerceArg((cur as RunScriptAction).args?.[i], p.type));
            if (args.length) next.args = args;
            else delete next.args;
          }
          return next;
        })
      }
    />
  );
}

/** Valor de um argumento no tipo pedido (padrão do tipo quando não dá). */
function coerceArg(v: JsonValue | undefined, type: MacroParam['type']): JsonValue {
  switch (type) {
    case 'number':
      return typeof v === 'number' ? v : Number(v) || 0;
    case 'boolean':
      return typeof v === 'boolean' ? v : v === 'true';
    case 'string':
      return typeof v === 'string' ? v : v === undefined ? '' : String(v);
    default:
      return v ?? null;
  }
}

const ARG_TYPES: readonly FieldOption[] = [
  { value: 'string', label: 'Texto' },
  { value: 'number', label: 'Número' },
  { value: 'boolean', label: 'Sim/Não' },
  { value: 'json', label: 'Outro (JSON)' },
];

/** "Executar macro:" — os argumentos POSICIONAIS, por tipo (os parâmetros da função, quando conhecidos). */
function ArgsField({ f, c }: { f: FieldDef; c: FieldCtx }) {
  const fs = useFieldStyles();
  const a = c.action as RunScriptAction;
  const args = a.args ?? [];
  const params = macrosOf(c.doc, a.module).find((m) => m.name === a.fn)?.params ?? null;
  const [advanced, setAdvanced] = useState(false);
  const key = `${c.path}.${f.key}`;
  const setArgs = (next: JsonValue[], k?: string): void => c.set(next.length ? next : undefined, k);
  const rows = params ?? args.map((v, i) => ({ name: `Argumento ${i + 1}`, type: argType(v) }));
  if (advanced)
    return (
      <span className={fs.col}>
        <PendingText
          label={`${f.label} (JSON)`}
          fieldKey={`${key}.json`}
          multiline
          value={json(a.args)}
          placeholder='[1, "dois"]'
          validate={(t) => {
            if (!t.trim()) return null;
            try {
              return Array.isArray(JSON.parse(t)) ? null : 'Escreva uma lista JSON: [ … ].';
            } catch (e) {
              return `JSON inválido: ${(e as Error).message}`;
            }
          }}
          onCommit={(t, k) => setArgs(t.trim() ? (JSON.parse(t) as JsonValue[]) : [], k)}
        />
        <Button size="small" appearance="subtle" onClick={() => setAdvanced(false)}>
          Voltar ao formulário
        </Button>
      </span>
    );
  return (
    <span className={fs.col} data-field={key}>
      {rows.map((p, i) => {
        const v = args[i];
        const type = params ? p.type : argType(v);
        const set = (value: JsonValue, k?: string): void => {
          const next = [...args];
          while (next.length < i) next.push(null);
          next[i] = value;
          setArgs(next, k);
        };
        return (
          <span key={i} className={fs.row}>
            <span className={fs.label}>{p.name}</span>
            {!params ? (
              <SelectField
                label={`${p.name}: tipo`}
                fieldKey={`${key}.${i}.type`}
                value={type}
                options={ARG_TYPES}
                onChange={(t) => set(coerceArg(v, t as MacroParam['type']))}
              />
            ) : null}
            {type === 'boolean' ? (
              <CheckField label={p.name} fieldKey={`${key}.${i}`} checked={v === true} onChange={(b) => set(b)} />
            ) : type === 'number' ? (
              <PendingText
                label={p.name}
                fieldKey={`${key}.${i}`}
                width={90}
                value={typeof v === 'number' ? String(v) : ''}
                validate={(t) =>
                  Number.isFinite(Number(t.replace(',', '.'))) && t.trim() ? null : 'Digite um número.'
                }
                onCommit={(t, k) => set(Number(t.replace(',', '.')), k)}
              />
            ) : type === 'string' ? (
              <PendingText
                label={p.name}
                fieldKey={`${key}.${i}`}
                width={140}
                value={typeof v === 'string' ? v : ''}
                onCommit={(t, k) => set(t, k)}
              />
            ) : (
              <PendingText
                label={p.name}
                fieldKey={`${key}.${i}`}
                value={json(v)}
                validate={(t) => {
                  try {
                    JSON.parse(t);
                    return null;
                  } catch (e) {
                    return `JSON inválido: ${(e as Error).message}`;
                  }
                }}
                onCommit={(t, k) => set(JSON.parse(t) as JsonValue, k)}
              />
            )}
            {!params ? (
              <Button
                size="small"
                appearance="subtle"
                icon={<DismissRegular />}
                aria-label={`Tirar ${p.name}`}
                onClick={() => setArgs(args.filter((_, k) => k !== i))}
              />
            ) : null}
          </span>
        );
      })}
      <span className={fs.row}>
        {!params ? (
          <Button size="small" icon={<AddRegular />} onClick={() => setArgs([...args, ''])}>
            Argumento
          </Button>
        ) : null}
        <Button size="small" appearance="subtle" onClick={() => setAdvanced(true)}>
          Avançado (JSON)
        </Button>
      </span>
    </span>
  );
}

/** O controle de um campo do catálogo. */
function FieldControl({ f, c }: { f: FieldDef; c: FieldCtx }) {
  const a = c.action as unknown as Rec;
  const v = a[f.key];
  const key = `${c.path}.${f.key}`;
  const doc = c.doc;
  const vars = doc.project.variables;
  const optional = (base: FieldOption[], none = '(padrão)'): FieldOption[] =>
    f.optional ? [{ value: '', label: none }, ...base] : base;
  const fromSelect = (s: string): unknown => (s === '' && f.optional ? undefined : s);
  switch (f.kind) {
    case 'slide':
      return (
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', maxWidth: '100%' }}>
          <SlideField
            doc={doc}
            label={f.label}
            fieldKey={key}
            value={(v as SlideId | undefined) ?? null}
            onChange={(s) => c.set(s)}
          />
          {f.optional && v !== undefined ? (
            <Button
              size="small"
              appearance="subtle"
              icon={<DismissRegular />}
              aria-label={`Tirar ${f.label}`}
              onClick={() => c.set(undefined)}
            />
          ) : null}
        </span>
      );
    case 'slides':
      return (
        <SlidesField
          doc={doc}
          label={f.label}
          fieldKey={key}
          value={(v as SlideId[] | undefined) ?? []}
          onChange={(s) =>
            // os pesos acompanham os slides (o mesmo tamanho — o validador exige)
            c.patch((cur) => {
              const next = withField(cur, 'slides', s);
              const w = (cur as unknown as Rec)['weights'] as number[] | undefined;
              return w
                ? withField(
                    next,
                    'weights',
                    s.map((_, i) => w[i] ?? 1),
                  )
                : next;
            })
          }
        />
      );
    case 'weights':
      return (
        <PendingText
          label={f.label}
          fieldKey={key}
          value={((v as number[] | undefined) ?? []).join('; ')}
          placeholder="1; 1"
          validate={(t) => {
            if (!t.trim()) return null;
            const n = t.split(/[;\s]+/).filter(Boolean);
            const slides = (a['slides'] as unknown[] | undefined)?.length ?? 0;
            if (n.some((x) => !/^\d+(?:[.,]\d+)?$/.test(x))) return 'Pesos são números separados por ";".';
            return n.length === slides ? null : `Um peso para cada slide (${slides}).`;
          }}
          onCommit={(t, k) =>
            c.set(
              t.trim()
                ? t
                    .split(/[;\s]+/)
                    .filter(Boolean)
                    .map((x) => Number(x.replace(',', '.')))
                : undefined,
              k,
            )
          }
        />
      );
    case 'object':
    case 'objects':
    case 'media':
      return <ObjectRefField f={f} c={c} />;
    case 'variable':
    case 'listVariable':
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? null}
          options={vars
            .filter((x) => f.kind === 'variable' || x.type === 'list')
            .map((x) => ({ value: x.name, label: x.name }))}
          onChange={(s) => c.set(s)}
        />
      );
    case 'item':
      return (
        <ItemPicker
          doc={doc}
          list={(a['list'] as string | undefined) ?? ''}
          value={(v as string | undefined) ?? '""'}
          label={f.label}
          fieldKey={key}
          onChange={(expr, k) => c.set(expr, k)}
        />
      );
    case 'macroFn':
      return <MacroFnField f={f} c={c} />;
    case 'args':
      return <ArgsField f={f} c={c} />;
    case 'expr':
      if (f.key === 'cond')
        return (
          <ConditionField
            doc={doc}
            slide={c.slide}
            label={f.label}
            fieldKey={key}
            value={v as string}
            optional={false}
            testable
            onChange={(t, k) => c.set(t, k)}
          />
        );
      return (
        <PendingText
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? ''}
          {...(f.hint ? { placeholder: f.hint } : {})}
          validate={(t) => (f.optional && !t.trim() ? null : exprProblem(t, vars))}
          onCommit={(t, k) => c.set(f.optional && !t.trim() ? undefined : t, k)}
        />
      );
    case 'template':
      return (
        <PendingText
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? ''}
          placeholder="Texto com {variável}"
          validate={(t) => (f.optional && !t ? null : templateProblem(t, doc))}
          onCommit={(t, k) => c.set(f.optional && !t ? undefined : t, k)}
        />
      );
    case 'text':
    case 'url':
      return (
        <PendingText
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? ''}
          validate={(t) =>
            f.kind === 'url' ? fieldTextProblem('url', t) : !f.optional && !t.trim() ? 'Não pode ficar vazio.' : null
          }
          onCommit={(t, k) => c.set(f.optional && !t.trim() ? undefined : t, k)}
        />
      );
    case 'int':
    case 'number':
    case 'ms':
    case 'fraction':
      return (
        <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
          <NumberField
            label={f.label}
            fieldKey={key}
            kind={f.kind}
            value={v as number | undefined}
            onChange={(n) => c.set(n)}
          />
          {f.optional && v !== undefined ? (
            <Button
              size="small"
              appearance="subtle"
              icon={<DismissRegular />}
              aria-label={`Tirar ${f.label}`}
              onClick={() => c.set(undefined)}
            />
          ) : null}
        </span>
      );
    case 'boolean':
      return (
        <CheckField
          label={f.label}
          fieldKey={key}
          checked={v === true}
          onChange={(b) => c.set(b ? true : f.optional ? undefined : false)}
        />
      );
    case 'enum':
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? (f.optional ? '' : null)}
          options={optional([...(f.options ?? [])])}
          onChange={(s) => c.set(fromSelect(s))}
        />
      );
    case 'track':
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={v === null ? '' : ((v as string | undefined) ?? '')}
          options={[
            { value: '', label: 'Silêncio' },
            ...doc.project.tracks.map((t) => ({ value: t.id, label: t.title ?? t.id })),
          ]}
          onChange={(s) => c.set(s === '' ? null : s)}
        />
      );
    case 'asset': {
      const assets = Object.entries(doc.project.assets)
        .filter(([, e]) => e.kind === f.assetKind)
        .map(([id, e]) => ({ value: id, label: e.originalName }));
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? (f.optional ? '' : null)}
          options={optional(assets, '(nenhum)')}
          onChange={(s) => c.set(fromSelect(s))}
          placeholder={assets.length ? 'Escolha…' : 'Nenhum arquivo no projeto'}
        />
      );
    }
    case 'chapter':
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? (f.optional ? '' : null)}
          options={optional(
            doc.project.chapters.map((ch) => ({ value: ch.id, label: ch.title })),
            '(o capítulo atual)',
          )}
          onChange={(s) => c.set(fromSelect(s))}
        />
      );
    case 'module': {
      const mods = (doc.project.modules ?? []).map((m) => ({ value: m.id, label: m.title ?? m.id }));
      if (!mods.length)
        return (
          <PendingText
            label={f.label}
            fieldKey={key}
            value={(v as string | undefined) ?? ''}
            onCommit={(t, k) => c.set(f.optional && !t.trim() ? undefined : t, k)}
          />
        );
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? (f.optional ? '' : null)}
          options={optional(mods, '(nenhum)')}
          onChange={(s) => c.set(fromSelect(s))}
        />
      );
    }
    case 'slot':
    case 'loadSlot':
      return (
        <SelectField
          label={f.label}
          fieldKey={key}
          value={(v as string | undefined) ?? ''}
          options={slotOptions(doc, f.kind === 'loadSlot')}
          onChange={(s) => c.set(s === '' ? undefined : s)}
        />
      );
    case 'json':
    case 'jsonArray':
      return (
        <PendingText
          label={f.label}
          fieldKey={key}
          multiline
          value={json(v)}
          placeholder={f.kind === 'json' ? '{ "chave": 1 }' : '[1, "dois"]'}
          validate={(t) => {
            if (!t.trim()) return f.optional ? null : 'Não pode ficar vazio.';
            try {
              const parsed = JSON.parse(t) as unknown;
              const isArray = Array.isArray(parsed);
              if (f.kind === 'jsonArray' ? !isArray : isArray || typeof parsed !== 'object' || parsed === null)
                return f.kind === 'jsonArray' ? 'Escreva uma lista JSON: [ … ].' : 'Escreva um objeto JSON: { … }.';
              return null;
            } catch (e) {
              return `JSON inválido: ${(e as Error).message}`;
            }
          }}
          onCommit={(t, k) => c.set(t.trim() ? (JSON.parse(t) as unknown) : undefined, k)}
        />
      );
    case 'actions':
      return (
        <ActionList
          doc={doc}
          slide={c.slide}
          list={(v as Action[] | undefined) ?? []}
          label={f.label}
          path={key}
          developer={c.developer}
          depth={1}
          addr={[...c.addr, { index: c.index, key: f.key }]}
          onChange={(u, k) =>
            c.nested((cur) => {
              const next = u([...((cur as Action[] | undefined) ?? [])]);
              return f.optional && !next.length ? undefined : next;
            }, k)
          }
        />
      );
    case 'outcomes':
      return <OutcomesField f={f} c={c} />;
  }
}

function OutcomesField({ f, c }: { f: FieldDef; c: FieldCtx }) {
  const styles = useStyles();
  const fs = useFieldStyles();
  const rec = ((c.action as unknown as Rec)[f.key] as Record<string, Action[]> | undefined) ?? {};
  const key = `${c.path}.${f.key}`;
  const update = (fn: (r: Record<string, Action[]>) => Record<string, Action[]>, k?: string): void =>
    c.nested((cur) => {
      const next = fn({ ...((cur as Record<string, Action[]> | undefined) ?? {}) });
      return Object.keys(next).length ? next : undefined;
    }, k);
  return (
    <div className={styles.outcome} data-field={key}>
      {Object.entries(rec).map(([name, list]) => (
        <div key={name} className={styles.outcome}>
          <div className={fs.row}>
            <strong>{name}</strong>
            <Button
              size="small"
              appearance="subtle"
              icon={<DismissRegular />}
              aria-label={`Tirar o resultado ${name}`}
              onClick={() =>
                update((r) => {
                  delete r[name];
                  return r;
                })
              }
            />
          </div>
          <ActionList
            doc={c.doc}
            slide={c.slide}
            list={list}
            label={`Resultado ${name}`}
            path={`${key}.${name}`}
            developer={c.developer}
            depth={1}
            addr={[...c.addr, { index: c.index, key: f.key, name }]}
            onChange={(u, k) => update((r) => ({ ...r, [name]: u([...(r[name] ?? [])]) }), k)}
          />
        </div>
      ))}
      <PendingText
        label={`${f.label}: novo resultado`}
        fieldKey={`${key}.new`}
        value=""
        placeholder="Nome do resultado (Enter)"
        validate={(t) =>
          !t.trim()
            ? null
            : /^[A-Za-z_][A-Za-z0-9_-]*$/.test(t.trim()) && !['win', 'lose', 'skip'].includes(t.trim())
              ? null
              : 'Use letras sem acento, números, "_" ou "-" (nem win/lose/skip).'
        }
        onCommit={(t) => {
          const name = t.trim();
          if (name && !rec[name]) update((r) => ({ ...r, [name]: [] }));
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Uma linha e o formulário
// ---------------------------------------------------------------------------

function ActionForm(props: {
  doc: EditorDoc;
  slide: SlideId;
  action: Action;
  path: string;
  developer: boolean;
  addr: ListAddr;
  index: number;
  /** Campos que o formulário NÃO desenha (o bloco "Se" desenha o então/senão por fora). */
  skip?: readonly string[];
  onAction(update: (a: Action) => Action, coalesceKey?: string): void;
}) {
  const styles = useStyles();
  const ui = actionUi(props.action.do);
  const ctx = (f: FieldDef): FieldCtx => ({
    doc: props.doc,
    slide: props.slide,
    developer: props.developer,
    path: props.path,
    action: props.action,
    addr: props.addr,
    index: props.index,
    set: (value, k) => props.onAction((a) => withField(a, f.key, value), k),
    nested: (fn, k) => props.onAction((a) => withField(a, f.key, fn((a as unknown as Rec)[f.key])), k),
    patch: (fn) => props.onAction(fn),
  });
  return (
    <div className={styles.body} data-action-form={props.path}>
      {ui.fields
        .filter((f) => !props.skip?.includes(f.key))
        .map((f) =>
          f.kind === 'actions' || f.kind === 'outcomes' ? (
            <div key={f.key} className={styles.list}>
              <span style={{ fontWeight: 600 }}>{f.label}</span>
              <FieldControl f={f} c={ctx(f)} />
            </div>
          ) : f.kind === 'expr' && f.key === 'cond' ? (
            <FieldControl key={f.key} f={f} c={ctx(f)} />
          ) : (
            <FieldRow
              key={f.key}
              label={f.optional ? `${f.label} (opcional)` : f.label}
              {...(f.hint ? { hint: f.hint } : {})}
            >
              <FieldControl f={f} c={ctx(f)} />
            </FieldRow>
          ),
        )}
      <ConditionField
        doc={props.doc}
        slide={props.slide}
        label="Quando"
        fieldKey={`${props.path}.when`}
        value={props.action.when}
        optional
        onChange={(t, k) => props.onAction((a) => withField(a, 'when', t), k)}
      />
    </div>
  );
}

/** Uma ação na posição `index` da lista do endereço `addr`, trocada por `fn` (a partir da raiz ATUAL). */
function updateActionAt(tree: Tree, addr: ListAddr, index: number, fn: (a: Action) => Action, k?: string): void {
  tree.update((root) => withListAt(root, addr, (l) => (l[index] ? replaceAt(l, index, fn(l[index] as Action)) : l)), k);
}

/** O `else` é um "Senão, se…" desenhado plano (um `if` sozinho, sem "Quando…" nem nota)? */
function elseIf(a: IfAction): IfAction | null {
  const e = a.else;
  const first = e?.length === 1 ? e[0] : undefined;
  return first?.do === 'if' && first.when === undefined && first.note === undefined ? first : null;
}

/** As cláusulas de um bloco "Se" (então, senão-se…, senão), dentro da linha. */
function IfClauses(props: {
  doc: EditorDoc;
  slide: SlideId;
  action: IfAction;
  addr: ListAddr;
  index: number;
  path: string;
  developer: boolean;
  phrases: PhraseContext;
}) {
  const styles = useStyles();
  const fs = useFieldStyles();
  const env = useOptionalEditorEnv();
  const tree = useContext(TreeContext) as Tree;
  const [showElse, setShowElse] = useState(false);
  const [editCond, setEditCond] = useState(false);
  const a = props.action;
  const here: ListAddr = props.addr;
  const thenAddr: ListAddr = [...here, { index: props.index, key: 'then' }];
  const elseAddr: ListAddr = [...here, { index: props.index, key: 'else' }];
  const subList = (addr: ListAddr) => (u: ListUpdate, k?: string) =>
    tree.update((root) => withListAt(root, addr, u), k);
  const chained = elseIf(a);
  return (
    <>
      <span className={styles.clause}>Então</span>
      <ActionList
        doc={props.doc}
        slide={props.slide}
        list={a.then}
        label={`${props.path}: então`}
        path={`${props.path}.then`}
        developer={props.developer}
        depth={1}
        addr={thenAddr}
        empty="Nenhuma ação (arraste uma ação para cá ou use Adicionar ação…)."
        onChange={subList(thenAddr)}
      />
      {chained ? (
        <>
          <span className={styles.clauseHead}>
            <span className={styles.clause}>Senão, se</span>
            <Button
              size="small"
              appearance="subtle"
              aria-expanded={editCond}
              onClick={() => setEditCond((v) => !v)}
              data-elseif-phrase={`${props.path}.else.0`}
            >
              {conditionPhrase(chained.cond, props.doc)}
            </Button>
            <Tooltip content='Tirar este "Senão, se" (o senão dele fica)' relationship="label">
              <Button
                size="small"
                appearance="subtle"
                className={styles.tool}
                icon={<DismissRegular />}
                onClick={() =>
                  updateActionAt(tree, here, props.index, (x) => {
                    const inner = elseIf(x as IfAction);
                    return withField(x, 'else', inner?.else?.length ? inner.else : undefined);
                  })
                }
              />
            </Tooltip>
          </span>
          {editCond ? (
            <ConditionField
              doc={props.doc}
              slide={props.slide}
              label="Senão, se"
              fieldKey={`${props.path}.else.0.cond`}
              value={chained.cond}
              optional={false}
              testable
              onChange={(t, k) =>
                t !== undefined && updateActionAt(tree, elseAddr, 0, (x) => withField(x, 'cond', t), k)
              }
            />
          ) : null}
          <IfClauses
            doc={props.doc}
            slide={props.slide}
            action={chained}
            addr={elseAddr}
            index={0}
            path={`${props.path}.else.0`}
            developer={props.developer}
            phrases={props.phrases}
          />
        </>
      ) : a.else !== undefined || showElse ? (
        <>
          <span className={styles.clause}>Senão</span>
          <ActionList
            doc={props.doc}
            slide={props.slide}
            list={a.else ?? []}
            label={`${props.path}: senão`}
            path={`${props.path}.else`}
            developer={props.developer}
            depth={1}
            addr={elseAddr}
            onChange={subList(elseAddr)}
          />
        </>
      ) : (
        <span className={fs.row}>
          <Button size="small" appearance="subtle" icon={<AddRegular />} onClick={() => setShowElse(true)}>
            Senão
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<AddRegular />}
            onClick={() =>
              updateActionAt(tree, here, props.index, (x) =>
                withField(x, 'else', [
                  {
                    do: 'if',
                    cond:
                      defaultCondition(props.doc, props.slide, 'compare', undefined, env?.store.getState().history) ??
                      'true',
                    then: [],
                  } satisfies IfAction,
                ]),
              )
            }
          >
            Senão, se…
          </Button>
        </span>
      )}
    </>
  );
}

/**
 * "Reescrever em script…" numa linha "Ignorada pelo jogo" (guia Desenvolvedor): registra o pedido (a troca da linha
 * pela macro) e roda o comando da L10 (`dev.rewriteMacro` — `actions/rewrite.ts`). Só dentro do App (o registro).
 */
function RewriteButton(props: {
  action: Extract<Action, { do: 'unsupported' }>;
  slide: SlideId;
  replace(next: RunScriptAction): void;
}) {
  const env = useEditorEnv();
  const registries = useUiRegistries();
  const cmd = registries?.commands.get('dev.rewriteMacro');
  if (!cmd) return null;
  return (
    <Button
      size="small"
      appearance="subtle"
      disabled={!registries?.commands.isEnabled(cmd, env)}
      title={cmd.tip}
      onClick={() => {
        setRewriteRequest({ action: props.action, slide: props.slide, replace: props.replace });
        registries?.commands.run('dev.rewriteMacro', env);
      }}
    >
      {cmd.label}
    </Button>
  );
}

function SortableRow(props: {
  id: string;
  index: number;
  count: number;
  doc: EditorDoc;
  slide: SlideId;
  action: Action;
  phrases: PhraseContext;
  path: string;
  addr: ListAddr;
  developer: boolean;
  open: boolean;
  toggle(): void;
  onChange: ActionListProps['onChange'];
  /** Mover/excluir mudam os índices: os formulários abertos fecham. */
  onStructure(): void;
}) {
  const styles = useStyles();
  const registries = useUiRegistries();
  const { attributes, listeners, setNodeRef, transform, transition, isOver, active } = useSortable({ id: props.id });
  const [collapsed, setCollapsed] = useState(false);
  const style = transform ? { transform: `translate3d(0, ${transform.y}px, 0)`, transition } : { transition };
  const i = props.index;
  const problems = actionProblems(props.action);
  const ui = actionUi(props.action.do);
  const block = props.action.do === 'if' ? (props.action as IfAction) : null;
  const phrase = block
    ? collapsed
      ? actionPhrase(props.action, props.phrases)
      : `${props.action.when !== undefined ? `Quando ${conditionPhrase(props.action.when, props.doc)}: ` : ''}Se ${conditionPhrase(block.cond, props.doc)}`
    : actionPhrase(props.action, props.phrases);
  const rewrite =
    props.action.do === 'unsupported' && props.developer ? registries?.commands.get('dev.rewriteMacro') : undefined;
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={mergeClasses(
        styles.row,
        !!block && styles.block,
        props.open && styles.rowOpen,
        isOver && active?.id !== props.id && styles.rowOver,
      )}
      data-action-row={props.path}
      data-action-kind={props.action.do}
      data-action-block={block ? 'if' : undefined}
    >
      <div className={styles.head}>
        <span className={styles.handle} {...attributes} {...listeners} aria-label="Arrastar para reordenar">
          <ReOrderDotsVerticalRegular />
        </span>
        {block ? (
          <Tooltip content={collapsed ? 'Abrir o bloco' : 'Recolher o bloco'} relationship="label">
            <Button
              appearance="subtle"
              size="small"
              className={styles.tool}
              icon={collapsed ? <ChevronRightRegular /> : <ChevronDownRegular />}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((c) => !c)}
              data-action-collapse={props.path}
            />
          </Tooltip>
        ) : null}
        <Button
          appearance="subtle"
          size="small"
          className={mergeClasses(styles.phrase, !!block && styles.blockPhrase)}
          icon={block ? null : props.open ? <ChevronDownRegular /> : <ChevronRightRegular />}
          aria-expanded={props.open}
          title={ui.tip}
          onClick={props.toggle}
          data-action-phrase={props.path}
        >
          {phrase}
        </Button>
        {rewrite ? (
          <RewriteButton
            action={props.action as Extract<Action, { do: 'unsupported' }>}
            slide={props.slide}
            replace={(next) => props.onChange((l) => (l[i]?.do === 'unsupported' ? replaceAt(l, i, next) : l))}
          />
        ) : null}
        <Tooltip content="Mover para cima" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            className={styles.tool}
            icon={<ArrowUpRegular />}
            disabled={i === 0}
            onClick={() => {
              props.onChange((l) => moveTo(l, i, i - 1));
              props.onStructure();
            }}
          />
        </Tooltip>
        <Tooltip content="Mover para baixo" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            className={styles.tool}
            icon={<ArrowDownRegular />}
            disabled={i === props.count - 1}
            onClick={() => {
              props.onChange((l) => moveTo(l, i, i + 1));
              props.onStructure();
            }}
          />
        </Tooltip>
        <Tooltip content="Excluir ação" relationship="label">
          <Button
            appearance="subtle"
            size="small"
            className={styles.tool}
            icon={<DeleteRegular />}
            onClick={() => {
              props.onChange((l) => removeAt(l, i));
              props.onStructure();
            }}
          />
        </Tooltip>
      </div>
      {problems.length ? (
        <div className={styles.problems} role="alert">
          {problems.join(' ')}
        </div>
      ) : null}
      {props.open ? (
        <ActionForm
          doc={props.doc}
          slide={props.slide}
          action={props.action}
          path={props.path}
          developer={props.developer}
          addr={props.addr}
          index={i}
          {...(block ? { skip: ['then', 'else'] } : {})}
          onAction={(update, k) =>
            props.onChange((l) => (l[i] && l[i]!.do === props.action.do ? replaceAt(l, i, update(l[i]!)) : l), k)
          }
        />
      ) : null}
      {block && !collapsed ? (
        <div className={styles.clauses} data-if-clauses={props.path}>
          <IfClauses
            doc={props.doc}
            slide={props.slide}
            action={block}
            addr={props.addr}
            index={i}
            path={props.path}
            developer={props.developer}
            phrases={props.phrases}
          />
        </div>
      ) : null}
    </div>
  );
}

/** "Adicionar ação…": as ações do catálogo por categoria (as indisponíveis com o motivo). */
function AddAction(props: {
  doc: EditorDoc;
  slide: SlideId;
  developer: boolean;
  path: string;
  onAdd(a: Action): void;
}) {
  const styles = useStyles();
  const env = useOptionalEditorEnv();
  const groups = catalogByCategory(props.developer);
  const ctx = useMemo(() => catalogContext(props.doc, props.slide), [props.doc, props.slide]);
  return (
    <Dropdown
      size="small"
      className={styles.add}
      aria-label="Adicionar ação"
      data-add-action={props.path}
      placeholder="Adicionar ação…"
      value=""
      selectedOptions={[]}
      expandIcon={<AddRegular />}
      onOptionSelect={(_, d) => {
        const kind = d.optionValue as Action['do'] | undefined;
        if (!kind) return;
        const ui = actionUi(kind);
        if (ui.unavailable(ctx)) return;
        // a variável padrão pela HISTÓRIA (L11): a que a pessoa acabou de criar/escolher, não a 1ª da lista
        props.onAdd(ui.create(catalogContext(props.doc, props.slide, env?.store.getState().history)) as Action);
      }}
    >
      {groups.map((g) => (
        <OptionGroup key={g.category} label={CATEGORY_LABELS[g.category]}>
          {g.items.map((u) => {
            const why = u.unavailable(ctx);
            return (
              <Option key={u.kind} value={u.kind} text={u.label} disabled={!!why} title={why ?? u.tip}>
                {u.label}
              </Option>
            );
          })}
        </OptionGroup>
      ))}
    </Dropdown>
  );
}

/** A raiz: o contexto de arrastar ÚNICO da árvore (soltar numa sublista move entre listas). */
function TreeRoot(props: { onChange: ActionListProps['onChange']; list: readonly Action[]; children: ReactNode }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const tree = useMemo<Tree>(() => ({ update: (fn, k) => props.onChange(fn, k) }), [props.onChange]);
  const onDragEnd = (e: DragEndEvent): void => {
    const active = String(e.active.id);
    const over = e.over ? String(e.over.id) : null;
    if (!over || over === active) return;
    // a metade de baixo da linha de destino = depois dela
    const r = e.active.rect.current.translated;
    const o = e.over?.rect;
    const after = !!r && !!o && r.top + r.height / 2 > o.top + o.height / 2;
    props.onChange((root) => dropResult(root, active, over, after) ?? root);
  };
  return (
    <TreeContext.Provider value={tree}>
      <DndContext sensors={sensors} collisionDetection={collision} onDragEnd={onDragEnd}>
        {props.children}
      </DndContext>
    </TreeContext.Provider>
  );
}

/** A lista de ações (linhas + adicionar). */
export function ActionList(props: ActionListProps) {
  const tree = useContext(TreeContext);
  const body = <ListBody {...props} addr={tree ? (props.addr ?? []) : []} />;
  return tree ? (
    body
  ) : (
    <TreeRoot onChange={props.onChange} list={props.list}>
      {body}
    </TreeRoot>
  );
}

function ListBody(props: ActionListProps & { addr: ListAddr }) {
  const styles = useStyles();
  const fs = useFieldStyles();
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const phrases = useMemo(() => logicPhraseContext(props.doc, props.slide), [props.doc, props.slide]);
  const ids = props.list.map((_, i) => rowId(props.addr, i));
  // a LISTA inteira recebe o soltar (fora das linhas = no fim; numa lista vazia — o "Então" de um "Se…" novo)
  const drop = useDroppable({ id: endId(props.addr) });
  const overEnd = drop.isOver && drop.active !== null;
  return (
    <div
      ref={drop.setNodeRef}
      className={mergeClasses(styles.list, (props.depth ?? 0) > 0 && styles.nested, overEnd && styles.dropOver)}
      data-testid={`action-list-${props.path}`}
      data-action-drop={addrKey(props.addr)}
      aria-label={props.label}
    >
      {props.list.length === 0 ? <span className={styles.empty}>{props.empty ?? 'Nenhuma ação.'}</span> : null}
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        {props.list.map((a, i) => (
          <SortableRow
            key={ids[i]}
            id={ids[i] as string}
            index={i}
            count={props.list.length}
            doc={props.doc}
            slide={props.slide}
            action={a}
            phrases={phrases}
            path={`${props.path}.${i}`}
            addr={props.addr}
            developer={props.developer}
            open={open.has(i)}
            toggle={() =>
              setOpen((s) => {
                const n = new Set(s);
                if (n.has(i)) n.delete(i);
                else n.add(i);
                return n;
              })
            }
            onChange={props.onChange}
            onStructure={() => setOpen(new Set())}
          />
        ))}
      </SortableContext>
      <div className={fs.row}>
        <AddAction
          doc={props.doc}
          slide={props.slide}
          developer={props.developer}
          path={props.path}
          onAdd={(a) => {
            const at = props.list.length;
            props.onChange((l) => insertAt(l, l.length, a));
            // o bloco "Se" já mostra as cláusulas: o formulário (a condição) abre junto
            setOpen((s) => new Set([...s, at]));
          }}
        />
      </div>
    </div>
  );
}
