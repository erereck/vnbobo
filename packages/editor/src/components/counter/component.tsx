/**
 * **Contador** — o formulário (dono: L07). O modelo puro (gerar/reler) está em `model.ts`.
 */
import { NumberSymbolRegular } from '@fluentui/react-icons/svg/number-symbol';
import { SelectField } from '../../actions/fields.tsx';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { ColorField, FormRow, TextInput, useFormStyles, VariableField } from '../form/fields.tsx';
import {
  counterProblem,
  COUNTER_TYPE,
  COUNTER_VERSION,
  createCounter,
  generateCounter,
  readCounter,
  templateVariable,
  withTemplateVariable,
  type CounterIcon,
  type CounterStyle,
  type CounterValue,
} from './model.ts';

const STYLES = [
  { value: 'pill', label: 'Pílula (fundo arredondado)' },
  { value: 'number', label: 'Só o número' },
  { value: 'icon', label: 'Ícone + número' },
];
const ICONS = [
  { value: 'star', label: 'Estrela' },
  { value: 'heart', label: 'Coração' },
  { value: 'coin', label: 'Moeda' },
];
const SIZES = [20, 24, 28, 36, 48].map((n) => ({ value: String(n), label: `${n} pt` }));

function CounterForm({ ctx, value, onChange }: ComponentFormProps<CounterValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<CounterValue>): void => onChange({ ...value, ...patch });
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Mostra o valor de uma variável e acompanha as mudanças no jogo (placar, fichas, dinheiro). Para aparecer em
        todos os slides do capítulo, ponha-o no HUD do Capítulo.
      </span>
      <FormRow label="Variável">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Variável"
          fieldKey="counter.variable"
          value={value.variable}
          types={['number', 'string']}
          suggest="Placar"
          onChange={(variable) =>
            set({
              variable,
              template: withTemplateVariable(value.template, templateVariable(value.template), variable.name),
            })
          }
        />
      </FormRow>
      <FormRow label="Texto" hint="{Nome} vira o valor da variável. Ex.: {Placar} pts">
        <TextInput
          label="Texto do contador"
          fieldKey="counter.template"
          value={value.template}
          onChange={(template) => set({ template })}
        />
      </FormRow>
      <FormRow label="Estilo">
        <SelectField
          label="Estilo"
          fieldKey="counter.style"
          value={value.style}
          options={STYLES}
          onChange={(v) => set({ style: v as CounterStyle })}
        />
        {value.style === 'icon' ? (
          <SelectField
            label="Ícone"
            fieldKey="counter.icon"
            value={value.icon}
            options={ICONS}
            onChange={(v) => set({ icon: v as CounterIcon })}
          />
        ) : null}
      </FormRow>
      <FormRow label="Cores">
        {value.style !== 'number' ? (
          <ColorField
            label="Cor do fundo"
            caption="Fundo"
            fieldKey="counter.fill"
            value={value.fill}
            onChange={(fill) => set({ fill })}
          />
        ) : null}
        <ColorField
          label="Cor do texto"
          caption="Texto"
          fieldKey="counter.textColor"
          value={value.textColor}
          onChange={(textColor) => set({ textColor })}
        />
        <SelectField
          label="Tamanho do texto"
          fieldKey="counter.size"
          value={String(value.size)}
          options={SIZES}
          onChange={(v) => set({ size: Number(v) })}
        />
      </FormRow>
    </div>
  );
}

export const COMPONENT = defineComponent<CounterValue>({
  type: COUNTER_TYPE,
  version: COUNTER_VERSION,
  label: 'Contador',
  description: 'Placar, fichas ou dinheiro na tela, com o valor de uma variável.',
  keywords: ['placar', 'pontos', 'pontuacao', 'contador', 'fichas', 'dinheiro', 'moedas', 'numero'],
  order: 40,
  icon: NumberSymbolRegular,
  create: createCounter,
  read: readCounter,
  problem: counterProblem,
  generate: generateCounter,
  form: CounterForm,
});
