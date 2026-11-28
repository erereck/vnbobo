/**
 * **Escolha** — o formulário (dono: L07). O modelo puro (gerar/reler) está em `model.ts`.
 *
 * Cada opção é um grupo com o rótulo "Opção N" (os roteiros acham o campo pelo rótulo DENTRO do grupo): o texto, o
 * destino ("Ir para" — o seletor de slides com miniaturas do E11, ou "Mais ações…" com a lista da L06), "Disponível
 * se…" e "Mostrar se…" (o `ConditionField` da L06 com **Definir…**: nasce "Placar ≥ 1"), e ↑ ↓ ✕.
 */
import { Button, tokens } from '@fluentui/react-components';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { TextBulletListLtrRegular } from '@fluentui/react-icons/svg/text-bullet-list-ltr';
import { SelectField } from '../../actions/fields.tsx';
import { ConditionField } from '../../logic/ConditionField.tsx';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { CheckInput, ColorField, DestinationField, FormRow, TextInput, useFormStyles } from '../form/fields.tsx';
import {
  CHOICE_MAX_OPTIONS,
  CHOICE_TYPE,
  CHOICE_VERSION,
  choiceProblem,
  createChoice,
  generateChoice,
  newOption,
  readChoice,
  type ChoiceOption,
  type ChoiceValue,
} from './model.ts';

const LAYOUTS = [
  { value: 'list', label: 'Lista (uma embaixo da outra)' },
  { value: 'grid', label: 'Grade (duas colunas)' },
];

function ChoiceForm({ ctx, value, onChange }: ComponentFormProps<ChoiceValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<ChoiceValue>): void => onChange({ ...value, ...patch });
  const setOption = (i: number, patch: { [K in keyof ChoiceOption]?: ChoiceOption[K] | undefined }): void => {
    const options = value.options.map((o, j) => {
      if (j !== i) return o;
      const next = { ...o, ...patch } as ChoiceOption;
      // `undefined` no patch = tirar a condição
      if ('enabledWhen' in patch && patch.enabledWhen === undefined) delete next.enabledWhen;
      if ('visibleWhen' in patch && patch.visibleWhen === undefined) delete next.visibleWhen;
      return next;
    });
    set({ options });
  };
  const move = (i: number, d: -1 | 1): void => {
    const options = [...value.options];
    const [o] = options.splice(i, 1);
    if (o) options.splice(i + d, 0, o);
    set({ options });
  };
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Botões de escolha: tocar leva ao destino; no PC, ↑/↓ e Enter. "Disponível se…" deixa a opção cinza até a
        condição valer.
      </span>
      {value.options.map((o, i) => {
        const n = i + 1;
        return (
          <div key={o.part} className={s.section} role="group" aria-label={`Opção ${n}`} data-choice-option={o.part}>
            <div className={s.row}>
              <span className={s.sectionTitle}>Opção {n}</span>
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 2 }}>
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ArrowUpRegular />}
                  aria-label={`Subir a opção ${n}`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                />
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<ArrowDownRegular />}
                  aria-label={`Descer a opção ${n}`}
                  disabled={i === value.options.length - 1}
                  onClick={() => move(i, 1)}
                />
                <Button
                  size="small"
                  appearance="subtle"
                  icon={<DeleteRegular />}
                  aria-label={`Tirar a opção ${n}`}
                  disabled={value.options.length <= 1}
                  onClick={() => set({ options: value.options.filter((_, j) => j !== i) })}
                />
              </span>
            </div>
            <FormRow label="Texto">
              <TextInput
                label="Texto"
                fieldKey={`choice.${o.part}.text`}
                value={o.text}
                onChange={(text) => setOption(i, { text })}
              />
            </FormRow>
            <FormRow label="Ir para">
              <DestinationField
                doc={ctx.doc}
                slide={ctx.slide}
                label="Ir para"
                fieldKey={`choice.${o.part}.dest`}
                value={o.dest}
                onChange={(dest) => setOption(i, { dest })}
              />
            </FormRow>
            <ConditionField
              doc={ctx.doc}
              slide={ctx.slide}
              label="Disponível se…"
              fieldKey={`choice.${o.part}.enabledWhen`}
              value={o.enabledWhen}
              optional
              defineButton
              onChange={(t) => setOption(i, { enabledWhen: t })}
            />
            <ConditionField
              doc={ctx.doc}
              slide={ctx.slide}
              label="Mostrar se…"
              fieldKey={`choice.${o.part}.visibleWhen`}
              value={o.visibleWhen}
              optional
              defineButton
              onChange={(t) => setOption(i, { visibleWhen: t })}
            />
          </div>
        );
      })}
      <span>
        <Button
          size="medium"
          className={s.touch}
          disabled={value.options.length >= CHOICE_MAX_OPTIONS}
          onClick={() => set({ options: [...value.options, newOption(value.options)] })}
        >
          + Opção
        </Button>
      </span>
      <FormRow label="Disposição">
        <SelectField
          label="Disposição"
          fieldKey="choice.layout"
          value={value.layout}
          options={LAYOUTS}
          onChange={(v) => set({ layout: v === 'grid' ? 'grid' : 'list' })}
        />
      </FormRow>
      <FormRow label="Cores">
        <ColorField
          label="Cor dos botões"
          caption="Botões"
          fieldKey="choice.fill"
          value={value.fill}
          onChange={(fill) => set({ fill })}
        />
        <ColorField
          label="Cor do texto"
          caption="Texto"
          fieldKey="choice.textColor"
          value={value.textColor}
          onChange={(textColor) => set({ textColor })}
        />
        {value.disabledColor ? (
          <ColorField
            label="Cor da opção indisponível"
            caption="Indisponível"
            fieldKey="choice.disabledColor"
            value={value.disabledColor}
            onChange={(disabledColor) => set({ disabledColor })}
          />
        ) : (
          <Button
            size="small"
            appearance="transparent"
            style={{ color: tokens.colorBrandForeground1 }}
            onClick={() => set({ disabledColor: '#808080' })}
          >
            Cor da opção indisponível…
          </Button>
        )}
      </FormRow>
      <CheckInput
        label="↑ na primeira opção vai para a última"
        fieldKey="choice.wrap"
        checked={value.wrap}
        onChange={(wrap) => set({ wrap })}
      />
    </div>
  );
}

export const COMPONENT = defineComponent<ChoiceValue>({
  type: CHOICE_TYPE,
  version: CHOICE_VERSION,
  label: 'Escolha',
  description: 'Botões de escolha da cena, cada um com destino e "disponível se…".',
  // "opções" e "menu" sozinhos são de outros comandos (Arquivo › Opções…, os menus do jogo): aqui, compostos
  keywords: ['escolha', 'escolhas', 'opcoes de escolha', 'menu de escolha', 'decisao', 'botoes de escolha', 'caminhos'],
  order: 10,
  icon: TextBulletListLtrRegular,
  create: createChoice,
  read: readChoice,
  problem: choiceProblem,
  generate: generateChoice,
  form: ChoiceForm,
});
