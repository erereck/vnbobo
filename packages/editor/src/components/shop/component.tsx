/**
 * **Loja** — o formulário (dono: L08 — PLANO_F6 L08 (d); F6_DESENHO §D6). Itens à venda (nome, preço, imagem),
 * dinheiro, lista das compras, máximo e os avisos; o modelo puro está em `model.ts`, os nomes que o minigame procura
 * em `schema.ts`.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { CartRegular } from '@fluentui/react-icons/svg/cart';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import type { AssetId } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { useEditorEnv } from '../../app/env.tsx';
import { ProjectImagePicker } from '../../characters/ProjectImagePicker.tsx';
import { imageSrc } from '../../characters/state.ts';
import { loadTables } from '../../io/doc-files.ts';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { applyStateComponent } from '../../doc/commands/hud.ts';
import { CheckInput, DestinationField, FormRow, TextInput, useFormStyles, VariableField } from '../form/fields.tsx';
import {
  createShop,
  generateShop,
  readShop,
  SHOP_TYPE,
  SHOP_VERSION,
  shopItemsOf,
  shopProblem,
  type ShopItem,
  type ShopValue,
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

/** Número digitado (vírgula ou ponto), ou NaN. */
const numberText = (t: string): number => Number(t.replace(',', '.').trim() || 'NaN');

function ShopItemRow(props: { item: ShopItem; index: number; onChange(item: ShopItem): void; onRemove(): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const src = props.item.image ? imageSrc(env, props.item.image, 36) : null;
  const n = props.index + 1;
  return (
    <div className={styles.item} data-shop-item={n}>
      {src ? <img className={styles.thumb} src={src} alt="" /> : <span className={styles.empty} />}
      <TextInput
        label={`Nome do item ${n}`}
        fieldKey={`shop.item.${n}.name`}
        value={props.item.name}
        width={150}
        onChange={(name) => props.onChange({ ...props.item, name })}
      />
      <TextInput
        label={`Preço do item ${n}`}
        fieldKey={`shop.item.${n}.price`}
        inputMode="numeric"
        value={Number.isFinite(props.item.price) ? String(props.item.price) : ''}
        width={80}
        onChange={(t) => props.onChange({ ...props.item, price: numberText(t) })}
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

function ShopForm({ ctx, value, onChange }: ComponentFormProps<ShopValue>) {
  const env = useEditorEnv();
  const s = useFormStyles();
  const styles = useStyles();
  const set = (patch: Partial<ShopValue>): void => onChange({ ...value, ...patch });
  const a = ctx.doc.data[value.table];
  const b = ctx.doc.data[value.itemTable];
  useEffect(() => {
    if (!value.loading) return;
    const items = shopItemsOf(ctx.doc, value.table, value.itemTable);
    if (items === null) {
      void loadTables(env.store, [value.table, value.itemTable]);
      return;
    }
    const { loading: _l, ...rest } = value;
    void _l;
    onChange({ ...rest, items });
  }, [value, a, b, env.store, ctx.doc, onChange]);
  const items = value.items;
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Cria o slide Loja com os itens à venda. Leve a pessoa até ele por um Link (o Sair volta para onde ela estava).
      </span>
      <div className={s.section} data-field="shop.items">
        <span className={s.sectionTitle}>Itens à venda</span>
        {value.loading ? <span className={s.hint}>Carregando os itens…</span> : null}
        <div className={styles.items}>
          {items.map((it, i) => (
            <ShopItemRow
              key={i}
              item={it}
              index={i}
              onChange={(next) => set({ items: items.map((x, j) => (j === i ? next : x)) })}
              onRemove={() => set({ items: items.filter((_, j) => j !== i) })}
            />
          ))}
        </div>
        <span>
          <Button
            className={styles.touch}
            icon={<AddRegular />}
            onClick={() => set({ items: [...items, { name: '', price: 5, image: null }] })}
          >
            Item
          </Button>
        </span>
      </div>
      <FormRow label="Dinheiro">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Dinheiro"
          fieldKey="shop.money"
          value={value.money}
          types={['number']}
          suggest="Dinheiro"
          onChange={(money) => set({ money })}
        />
        {value.money.create ? (
          <TextInput
            label="Dinheiro no começo"
            fieldKey="shop.startMoney"
            inputMode="numeric"
            width={90}
            value={Number.isFinite(value.startMoney) ? String(value.startMoney) : ''}
            onChange={(t) => set({ startMoney: numberText(t) })}
          />
        ) : null}
      </FormRow>
      <FormRow label="Texto do dinheiro" hint="{n} vira o valor. Ex.: {n} moedas">
        <TextInput
          label="Texto do dinheiro"
          fieldKey="shop.moneyFormat"
          value={value.moneyFormat}
          onChange={(moneyFormat) => set({ moneyFormat })}
        />
      </FormRow>
      <FormRow label="Compras">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Compras"
          fieldKey="shop.list"
          value={value.list}
          types={['list']}
          suggest="Compras"
          onChange={(list) => set({ list })}
        />
        <TextInput
          label="Máximo de itens"
          fieldKey="shop.max"
          inputMode="numeric"
          width={80}
          value={Number.isFinite(value.max) ? String(value.max) : ''}
          onChange={(t) => set({ max: numberText(t) })}
        />
      </FormRow>
      <CheckInput
        label="Cobrar mesmo se já tiver o item"
        fieldKey="shop.chargeDuplicate"
        checked={value.chargeDuplicate}
        onChange={(chargeDuplicate) => set({ chargeDuplicate })}
      />
      <div className={s.section}>
        <span className={s.sectionTitle}>Avisos</span>
        <FormRow label="Sem dinheiro">
          <TextInput
            label="Aviso sem dinheiro"
            fieldKey="shop.msg.noMoney"
            value={value.messages.noMoney}
            onChange={(noMoney) => set({ messages: { ...value.messages, noMoney } })}
          />
        </FormRow>
        <FormRow label="Cheia">
          <TextInput
            label="Aviso lista cheia"
            fieldKey="shop.msg.full"
            value={value.messages.full}
            onChange={(full) => set({ messages: { ...value.messages, full } })}
          />
        </FormRow>
        <FormRow label="Já tem">
          <TextInput
            label="Aviso já tem"
            fieldKey="shop.msg.duplicate"
            value={value.messages.duplicate}
            onChange={(duplicate) => set({ messages: { ...value.messages, duplicate } })}
          />
        </FormRow>
        <FormRow label="Comprou" hint="{card} vira o nome do item.">
          <TextInput
            label="Aviso comprou"
            fieldKey="shop.msg.bought"
            value={value.messages.bought}
            onChange={(bought) => set({ messages: { ...value.messages, bought } })}
          />
        </FormRow>
      </div>
      <FormRow label="Ao sair">
        <DestinationField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Ao sair"
          fieldKey="shop.onExit"
          value={value.onExit}
          relative={['lastViewed', 'next']}
          onChange={(onExit) => set({ onExit })}
        />
      </FormRow>
    </div>
  );
}

export const COMPONENT = defineComponent<ShopValue>({
  type: SHOP_TYPE,
  version: SHOP_VERSION,
  label: 'Loja',
  description: 'Itens à venda com preço: comprar tira o dinheiro e põe o item na lista.',
  keywords: ['loja', 'comprar', 'vender', 'preco', 'dinheiro', 'moedas', 'mercado', 'shop'],
  order: 60,
  icon: CartRegular,
  create: createShop,
  read: readShop,
  problem: shopProblem,
  generate: generateShop,
  form: ShopForm,
  // o comando de ESTADO (a L07 despacha `def.command ?? components.apply`): tabela, temporizador, minigame, HUD
  command: applyStateComponent,
});
