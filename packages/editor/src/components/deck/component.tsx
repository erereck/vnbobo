/**
 * **Deck de cartas** — o formulário (dono: L08 — PLANO_F6 L08; F6_DESENHO §D6). As cartas (nome, imagem, descrição),
 * a lista do jogador, o máximo/mínimo e o dinheiro; o modelo puro está em `model.ts`, os nomes que o minigame procura
 * em `../shop/schema.ts`.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { CardUiRegular } from '@fluentui/react-icons/svg/card-ui';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import type { AssetId } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { useEditorEnv } from '../../app/env.tsx';
import { ProjectImagePicker } from '../../characters/ProjectImagePicker.tsx';
import { imageSrc } from '../../characters/state.ts';
import { applyStateComponent } from '../../doc/commands/hud.ts';
import { loadTables } from '../../io/doc-files.ts';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { DestinationField, FormRow, TextInput, useFormStyles, VariableField } from '../form/fields.tsx';
import {
  cardsOf,
  createDeck,
  DECK_TYPE,
  DECK_VERSION,
  deckProblem,
  generateDeck,
  readDeck,
  type DeckCard,
  type DeckValue,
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

const intText = (t: string): number => Number(t.trim() || 'NaN');

function CardRow(props: { card: DeckCard; index: number; onChange(c: DeckCard): void; onRemove(): void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const src = props.card.image ? imageSrc(env, props.card.image, 36) : null;
  const n = props.index + 1;
  return (
    <div className={styles.item} data-deck-card={n}>
      {src ? <img className={styles.thumb} src={src} alt="" /> : <span className={styles.empty} />}
      <TextInput
        label={`Nome da carta ${n}`}
        fieldKey={`deck.card.${n}.name`}
        value={props.card.name}
        width={140}
        onChange={(name) => props.onChange({ ...props.card, name })}
      />
      <TextInput
        label={`Descrição da carta ${n}`}
        fieldKey={`deck.card.${n}.desc`}
        value={props.card.desc}
        width={180}
        onChange={(desc) => props.onChange({ ...props.card, desc })}
      />
      <Button className={styles.touch} onClick={() => setPicking(true)} aria-label={`Imagem da carta ${n}…`}>
        Imagem…
      </Button>
      <Button
        className={styles.touch}
        appearance="subtle"
        icon={<DeleteRegular />}
        aria-label={`Tirar a carta ${n}`}
        onClick={props.onRemove}
      />
      {picking ? (
        <ProjectImagePicker
          title={`Imagem de ${props.card.name || `carta ${n}`}`}
          onPick={(asset: AssetId) => {
            setPicking(false);
            props.onChange({ ...props.card, image: asset });
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </div>
  );
}

function DeckForm({ ctx, value, onChange }: ComponentFormProps<DeckValue>) {
  const env = useEditorEnv();
  const s = useFormStyles();
  const styles = useStyles();
  const set = (patch: Partial<DeckValue>): void => onChange({ ...value, ...patch });
  const loaded = ctx.doc.data[value.cardTable];
  useEffect(() => {
    if (!value.loading) return;
    const cards = cardsOf(ctx.doc, value.cardTable);
    if (cards === null) {
      void loadTables(env.store, [value.cardTable]);
      return;
    }
    const { loading: _l, ...rest } = value;
    void _l;
    onChange({ ...rest, cards });
  }, [value, loaded, env.store, ctx.doc, onChange]);
  const cards = value.cards;
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Cria o slide Deck: as cartas do jogador em miniatura e o "Gerenciar Cartas" (ver grande e tirar uma). Dê cartas
        com "Dar item" na lista das cartas.
      </span>
      <div className={s.section} data-field="deck.cards">
        <span className={s.sectionTitle}>Cartas</span>
        {value.loading ? <span className={s.hint}>Carregando as cartas…</span> : null}
        <div className={styles.items}>
          {cards.map((c, i) => (
            <CardRow
              key={i}
              card={c}
              index={i}
              onChange={(next) => set({ cards: cards.map((x, j) => (j === i ? next : x)) })}
              onRemove={() => set({ cards: cards.filter((_, j) => j !== i) })}
            />
          ))}
        </div>
        <span>
          <Button
            className={styles.touch}
            icon={<AddRegular />}
            onClick={() => set({ cards: [...cards, { name: '', image: null, desc: '' }] })}
          >
            Carta
          </Button>
        </span>
      </div>
      <FormRow label="Cartas do jogador">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Cartas do jogador"
          fieldKey="deck.list"
          value={value.list}
          types={['list']}
          suggest="Cartas"
          onChange={(list) => set({ list })}
        />
        {value.list.create ? (
          <TextInput
            label="Começa com (as primeiras)"
            fieldKey="deck.startCards"
            inputMode="numeric"
            width={80}
            value={Number.isFinite(value.startCards) ? String(value.startCards) : ''}
            onChange={(t) => set({ startCards: intText(t) })}
          />
        ) : null}
      </FormRow>
      <FormRow label="Tamanho do deck">
        <TextInput
          label="Máximo de cartas"
          fieldKey="deck.max"
          inputMode="numeric"
          width={80}
          value={Number.isFinite(value.max) ? String(value.max) : ''}
          onChange={(t) => set({ max: intText(t) })}
        />
        <TextInput
          label="Mínimo de cartas"
          fieldKey="deck.minDeck"
          inputMode="numeric"
          width={80}
          value={Number.isFinite(value.minDeck) ? String(value.minDeck) : ''}
          onChange={(t) => set({ minDeck: intText(t) })}
        />
      </FormRow>
      <FormRow label="Dinheiro">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Dinheiro"
          fieldKey="deck.money"
          value={value.money}
          types={['number']}
          suggest="Dinheiro"
          onChange={(money) => set({ money })}
        />
        <TextInput
          label="Texto do dinheiro"
          fieldKey="deck.moneyFormat"
          value={value.moneyFormat}
          width={140}
          onChange={(moneyFormat) => set({ moneyFormat })}
        />
      </FormRow>
      <FormRow label="Ao fechar">
        <DestinationField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Ao fechar"
          fieldKey="deck.onExit"
          value={value.onExit}
          relative={['lastViewed', 'next']}
          onChange={(onExit) => set({ onExit })}
        />
      </FormRow>
    </div>
  );
}

export const COMPONENT = defineComponent<DeckValue>({
  type: DECK_TYPE,
  version: DECK_VERSION,
  label: 'Deck de cartas',
  description: 'As cartas do jogador: miniaturas, ver grande e tirar uma carta do deck.',
  keywords: ['deck', 'cartas', 'baralho', 'colecao', 'cards'],
  order: 65,
  icon: CardUiRegular,
  create: createDeck,
  read: readDeck,
  problem: deckProblem,
  generate: generateDeck,
  form: DeckForm,
  // o comando de ESTADO (a L07 despacha `def.command ?? components.apply`): tabela, temporizador, minigame, HUD
  command: applyStateComponent,
});
