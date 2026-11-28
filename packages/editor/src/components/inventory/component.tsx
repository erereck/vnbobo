/**
 * **Inventário** — o formulário (dono: L08 — PLANO_F6 L08 (c); F6_DESENHO §D6). Os itens são criados AQUI ("+ Item":
 * nome e imagem — a tabela de itens embutida; a grade Dados fica para quem quer). O modelo puro está em `model.ts`.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { BackpackRegular } from '@fluentui/react-icons/svg/backpack';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import type { AssetId } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { SelectField } from '../../actions/fields.tsx';
import { useEditorEnv } from '../../app/env.tsx';
import { ProjectImagePicker } from '../../characters/ProjectImagePicker.tsx';
import { imageSrc } from '../../characters/state.ts';
import { loadTables } from '../../io/doc-files.ts';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { applyStateComponent } from '../../doc/commands/hud.ts';
import { CheckInput, ColorField, FormRow, TextInput, useFormStyles, VariableField } from '../form/fields.tsx';
import {
  createInventory,
  freeTableId,
  generateInventory,
  INVENTORY_TYPE,
  INVENTORY_VERSION,
  inventoryProblem,
  itemsOfTable,
  readInventory,
  type InventoryItem,
  type InventoryMode,
  type InventoryValue,
} from './model.ts';

const useStyles = makeStyles({
  items: { display: 'flex', flexDirection: 'column', gap: '6px' },
  item: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  thumb: {
    width: '36px',
    height: '36px',
    objectFit: 'contain',
    borderRadius: tokens.borderRadiusSmall,
    backgroundColor: tokens.colorNeutralBackground3,
    flexShrink: 0,
  },
  empty: { width: '36px', height: '36px', flexShrink: 0, border: `1px dashed ${tokens.colorNeutralStroke1}` },
  touch: { '@media (pointer: coarse)': { minHeight: '44px', minWidth: '44px' } },
});

const SLOTS = [4, 6, 8, 10, 12, 16].map((n) => ({ value: String(n), label: `${n} casas` }));
const COLUMNS = [2, 3, 4, 5, 6, 8].map((n) => ({ value: String(n), label: `${n} colunas` }));
const MODES: { value: InventoryMode; label: string }[] = [
  { value: 'grid', label: 'Grade (os itens se juntam na ordem em que foram pegos)' },
  { value: 'fixed', label: 'Lugar fixo (cada item no seu lugar)' },
];

function ItemRow(props: { item: InventoryItem; index: number; onChange(item: InventoryItem): void; onRemove(): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const src = props.item.image ? imageSrc(env, props.item.image, 36) : null;
  const n = props.index + 1;
  return (
    <div className={styles.item} data-inventory-item={n}>
      {src ? <img className={styles.thumb} src={src} alt="" /> : <span className={styles.empty} />}
      <TextInput
        label={`Nome do item ${n}`}
        fieldKey={`inventory.item.${n}.name`}
        value={props.item.name}
        width={170}
        onChange={(name) => props.onChange({ ...props.item, name })}
      />
      <Button className={styles.touch} onClick={() => setPicking(true)} aria-label={`Imagem do item ${n}…`}>
        Imagem…
      </Button>
      <Button
        className={styles.touch}
        appearance="subtle"
        icon={<DeleteRegular />}
        aria-label={`Tirar o item ${n}`}
        onClick={props.onRemove}
      />
      {picking ? (
        <ProjectImagePicker
          importable
          title={`Imagem de ${props.item.name || `item ${n}`}`}
          onPick={(asset: AssetId) => {
            setPicking(false);
            props.onChange({ ...props.item, image: asset });
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </div>
  );
}

function InventoryForm({ ctx, value, onChange }: ComponentFormProps<InventoryValue>) {
  const env = useEditorEnv();
  const s = useFormStyles();
  const styles = useStyles();
  const set = (patch: Partial<InventoryValue>): void => onChange({ ...value, ...patch });
  // a tabela de itens é lida sob demanda: reabrindo antes de ela chegar, os itens aparecem quando chegar
  const loaded = ctx.doc.data[value.table];
  useEffect(() => {
    if (!value.loading) return;
    if (loaded === undefined) {
      void loadTables(env.store, [value.table]);
      return;
    }
    const def = ctx.doc.project.tables.find((t) => t.id === value.table);
    const { loading: _l, ...rest } = value;
    void _l;
    onChange({ ...rest, items: itemsOfTable(def, loaded) });
  }, [value, loaded, env.store, ctx.doc, onChange]);
  const items = value.items;
  const setItem = (i: number, it: InventoryItem): void => set({ items: items.map((x, j) => (j === i ? it : x)) });
  return (
    <div className={s.form}>
      <span className={s.hint}>
        A mochila do jogo: os itens que a pessoa pega aparecem aqui. "Dar item" e "Tirar item" (Configurações de Ação)
        escolhem o item numa lista com a imagem.
      </span>
      <FormRow label="Lista">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Lista"
          fieldKey="inventory.list"
          value={value.list}
          types={['list']}
          suggest="Itens"
          onChange={(list) => {
            const def = list.create ? undefined : ctx.doc.project.variables.find((v) => v.name === list.name);
            const table = def?.itemTable;
            if (!table || table === value.table) {
              // W19 (autor-01): a lista sem "Itens de" passa a usar a tabela DESTE Inventário (no OK) — que não pode
              // ser a tabela de OUTRA lista: os itens digitados vão para uma tabela nova
              const owner = ctx.doc.project.variables.find(
                (v) => v.name !== list.name && v.type === 'list' && v.itemTable === value.table,
              );
              set(!table && owner ? { list, table: freeTableId(ctx.doc) } : { list });
              return;
            }
            // outra lista com OUTRA tabela de itens: os itens passam a ser os DELA (o OK mescla a tabela mostrada —
            // os itens da tabela anterior não vão parar nela, e nenhuma linha dela some sem a pessoa ver)
            const tdef = ctx.doc.project.tables.find((t) => t.id === table);
            const data = ctx.doc.data[table];
            const { loading: _l, ...rest } = value;
            void _l;
            onChange({
              ...rest,
              list,
              table,
              items: itemsOfTable(tdef, data),
              ...(tdef && data === undefined ? { loading: true } : {}),
            });
          }}
        />
      </FormRow>
      <div className={s.section} data-field="inventory.items">
        <span className={s.sectionTitle}>Itens</span>
        {value.loading ? <span className={s.hint}>Carregando os itens…</span> : null}
        <div className={styles.items}>
          {items.map((it, i) => (
            <ItemRow
              key={i}
              item={it}
              index={i}
              onChange={(next) => setItem(i, next)}
              onRemove={() => set({ items: items.filter((_, j) => j !== i) })}
            />
          ))}
        </div>
        <span>
          <Button
            className={styles.touch}
            icon={<AddRegular />}
            onClick={() => set({ items: [...items, { key: '', name: '', image: null }] })}
          >
            Item
          </Button>
        </span>
      </div>
      <FormRow label="Arrumação">
        <SelectField
          label="Arrumação"
          fieldKey="inventory.mode"
          value={value.mode}
          options={MODES}
          onChange={(v) => set({ mode: v as InventoryMode })}
        />
      </FormRow>
      <FormRow label="Tamanho">
        {value.mode === 'grid' ? (
          <SelectField
            label="Casas"
            fieldKey="inventory.slots"
            value={String(value.slots)}
            options={
              SLOTS.some((o) => o.value === String(value.slots))
                ? SLOTS
                : [...SLOTS, { value: String(value.slots), label: `${value.slots} casas` }]
            }
            onChange={(v) => set({ slots: Number(v) })}
          />
        ) : null}
        <SelectField
          label="Colunas"
          fieldKey="inventory.columns"
          value={String(value.columns)}
          options={
            COLUMNS.some((o) => o.value === String(value.columns))
              ? COLUMNS
              : [...COLUMNS, { value: String(value.columns), label: `${value.columns} colunas` }]
          }
          onChange={(v) => set({ columns: Number(v) })}
        />
      </FormRow>
      <FormRow label="Moldura">
        <ColorField
          label="Cor das casas"
          fieldKey="inventory.frame"
          value={value.frame}
          onChange={(frame) => set({ frame })}
        />
      </FormRow>
      <CheckInput
        label="Tocar num item mostra o nome dele"
        fieldKey="inventory.tapShowsName"
        checked={value.tapShowsName}
        onChange={(tapShowsName) => set({ tapShowsName })}
      />
      <CheckInput
        label="Abrir pela mochila no HUD"
        fieldKey="inventory.backpack"
        checked={value.backpack}
        onChange={(backpack) => set({ backpack })}
      />
      <span className={s.hint}>
        {value.backpack
          ? 'Cria o slide Mochila (com Voltar) e o botão Mochila no HUD do capítulo: aparece em todos os slides.'
          : 'A grade fica neste slide.'}
      </span>
    </div>
  );
}

export const COMPONENT = defineComponent<InventoryValue>({
  type: INVENTORY_TYPE,
  version: INVENTORY_VERSION,
  label: 'Inventário',
  description: 'A mochila do jogo: os itens pegos aparecem numa grade, com a imagem de cada um.',
  keywords: ['mochila', 'inventario', 'itens', 'item', 'bolsa', 'objetos', 'coletar'],
  order: 55,
  icon: BackpackRegular,
  create: createInventory,
  read: readInventory,
  problem: inventoryProblem,
  generate: generateInventory,
  form: InventoryForm,
  // o comando de ESTADO (a L07 despacha `def.command ?? components.apply`): tabela, temporizador, minigame, HUD
  command: applyStateComponent,
});
