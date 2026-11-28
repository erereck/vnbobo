/**
 * SELETOR DE ITENS (dono: L06 — PLANO_F6 L06 marco 1; F6_DESENHO §D2.6): "Dar item", "Tirar item" e "tem o item"
 * escolhem o item numa lista suspensa — com MINIATURA quando a lista tem a tabela de itens (`itemTable`, o Inventário
 * da L08) —, ou os itens já usados no projeto para aquela lista + **Novo item…** (um nome, sem aspas). NUNCA aspas
 * digitadas: o valor gravado é a expressão `"chave"` (o formato guarda expressão); a pessoa só vê o nome.
 *
 * A tabela é lida sob demanda (`io/doc-files.ts` `loadTables`) quando o seletor aparece. Uma expressão CALCULADA
 * (importada, ex. `item_atual`) aparece como "Expressão: …" e continua editável pela expressão livre.
 */
import { Button, Dropdown, makeStyles, Option, tokens } from '@fluentui/react-components';
import { useEffect, useMemo, useState } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import { PendingText, useFieldStyles } from '../actions/fields.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { loadTables } from '../io/doc-files.ts';
import { itemChoices, itemExpr, itemKeyOf } from './items.ts';

const useStyles = makeStyles({
  option: { display: 'flex', alignItems: 'center', gap: '6px' },
  thumb: {
    width: '24px',
    height: '24px',
    objectFit: 'contain',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorNeutralBackground3,
    flexShrink: 0,
  },
  dropdown: { minWidth: '140px', maxWidth: '100%' },
});

/** O item MARCADOR de uma ação nova sem itens conhecidos (`"item"` — o padrão do catálogo). */
const PLACEHOLDER = 'item';

/** Valor do item "Novo item…" na lista. */
const NEW_ITEM = '\u0000novo';
/** Valor da expressão calculada (não é um item da lista). */
const EXPR_ITEM = '\u0000expr';

export interface ItemPickerProps {
  doc: EditorDoc;
  /** A variável lista. */
  list: string;
  /** A EXPRESSÃO do item gravada (`"chave"`). */
  value: string;
  label: string;
  fieldKey: string;
  onChange(expr: string, coalesceKey?: string): void;
}

/** URL da miniatura de um asset (a mesma do palco — `EditorEnv.assets`). */
function useThumbUrl(): (asset: string) => string | null {
  const env = useEditorEnv();
  return (asset) => {
    try {
      return env.assets?.imageUrl({ asset }, { w: 24, h: 24 }) ?? null;
    } catch {
      return null;
    }
  };
}

export function ItemPicker(props: ItemPickerProps) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const thumb = useThumbUrl();
  const choices = useMemo(() => itemChoices(props.doc, props.list), [props.doc, props.list]);
  const [adding, setAdding] = useState(false);
  // a tabela de itens é lida quando o seletor aparece (sob demanda — abrir o projeto não lê `data/`)
  useEffect(() => {
    if (!choices.loaded && choices.table) void loadTables(env.store, [choices.table]);
  }, [choices.loaded, choices.table, env]);
  const key = itemKeyOf(props.value);
  const known = key !== null && choices.items.some((i) => i.key === key);
  // a ação/condição nova nasceu com o marcador "item" porque a tabela ainda não tinha chegado: o 1º item real
  const first = choices.items[0]?.key;
  useEffect(() => {
    if (choices.table && choices.loaded && key === PLACEHOLDER && first !== undefined && !known)
      props.onChange(itemExpr(first));
  }, [choices.table, choices.loaded, key, first, known]);
  const options = [...choices.items, ...(key !== null && !known ? [{ key, label: key }] : [])];
  const current = key === null ? EXPR_ITEM : key;
  const currentLabel = key === null ? `Expressão: ${props.value}` : (options.find((o) => o.key === key)?.label ?? key);
  return (
    <span className={fs.row} data-field={props.fieldKey} data-item-picker={props.list}>
      <Dropdown
        size="small"
        className={styles.dropdown}
        aria-label={props.label}
        value={currentLabel}
        selectedOptions={[current]}
        placeholder={choices.loaded ? 'Escolha o item…' : 'Lendo os itens…'}
        onOptionSelect={(_, d) => {
          const v = d.optionValue;
          if (v === undefined || v === current) return;
          if (v === NEW_ITEM) return setAdding(true);
          if (v === EXPR_ITEM) return;
          setAdding(false);
          props.onChange(itemExpr(v));
        }}
      >
        {options.map((o) => {
          const url = 'image' in o && o.image ? thumb(o.image) : null;
          return (
            <Option key={o.key} value={o.key} text={o.label}>
              <span className={styles.option}>
                {url ? <img className={styles.thumb} src={url} alt="" /> : null}
                {o.label}
              </span>
            </Option>
          );
        })}
        {key === null ? (
          <Option value={EXPR_ITEM} text={currentLabel}>
            {currentLabel}
          </Option>
        ) : null}
        {choices.table ? null : (
          <Option value={NEW_ITEM} text="Novo item…">
            Novo item…
          </Option>
        )}
      </Dropdown>
      {adding ? (
        <span className={fs.row}>
          <PendingText
            label={`${props.label}: nome do item novo`}
            fieldKey={`${props.fieldKey}.new`}
            value=""
            width={140}
            placeholder="Nome do item"
            validate={(t) => (t.trim() ? null : 'Escreva o nome do item.')}
            onCommit={(t, k) => {
              setAdding(false);
              props.onChange(itemExpr(t.trim()), k);
            }}
          />
          <Button size="small" appearance="subtle" onClick={() => setAdding(false)}>
            Cancelar
          </Button>
        </span>
      ) : null}
      {choices.table && choices.loaded && !choices.items.length ? (
        <span className={fs.hint}>A tabela de itens está vazia (Jogo › Dados).</span>
      ) : null}
    </span>
  );
}
