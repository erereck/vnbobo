/**
 * **Campo de Texto** — o formulário (dono: L07). O modelo puro está em `model.ts`; o duplo clique e a "Cor do Texto…"
 * do Rótulo de Variável/Campo de Texto (pendências do E14) estão em `edit-label.overlay.tsx`.
 */
import { TextFieldRegular } from '@fluentui/react-icons/svg/text-field';
import { SelectField } from '../../actions/fields.tsx';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import {
  CheckInput,
  ColorField,
  DestinationField,
  FormRow,
  TextInput,
  useFormStyles,
  VariableField,
} from '../form/fields.tsx';
import {
  createTextField,
  generateTextField,
  readTextField,
  textFieldProblem,
  textFieldTarget,
  TEXTFIELD_TYPE,
  TEXTFIELD_VERSION,
  type TextFieldValue,
} from './model.ts';

const SIZES = [14, 16, 18, 20, 24, 28, 32].map((n) => ({ value: String(n), label: `${n} pt` }));
const TYPES = [
  { value: 'string', label: 'Texto' },
  { value: 'number', label: 'Número' },
];

function TextFieldForm({ ctx, value, onChange }: ComponentFormProps<TextFieldValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<TextFieldValue>): void => onChange({ ...value, ...patch });
  return (
    <div className={s.form}>
      <span className={s.hint}>O jogador digita (nome, senha, resposta) e o valor vai para a variável.</span>
      <FormRow label="Guardar em">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Guardar em"
          fieldKey="textfield.variable"
          value={value.variable}
          types={['string', 'number']}
          suggest="Nome"
          onChange={(variable) => set({ variable })}
        />
        {value.variable.create ? (
          <SelectField
            label="Tipo da nova variável"
            fieldKey="textfield.newType"
            value={value.newType}
            options={TYPES}
            onChange={(t) => set({ newType: t as 'string' | 'number', numeric: t === 'number' || value.numeric })}
          />
        ) : null}
      </FormRow>
      <FormRow label="Dica no campo">
        <TextInput
          label="Dica no campo"
          fieldKey="textfield.placeholder"
          value={value.placeholder}
          onChange={(placeholder) => set({ placeholder })}
        />
      </FormRow>
      <FormRow label="Máximo de letras" hint="0 = sem limite">
        <TextInput
          label="Máximo de letras"
          fieldKey="textfield.maxLength"
          value={String(value.maxLength)}
          width={90}
          inputMode="numeric"
          onChange={(t) => set({ maxLength: /^\d{1,4}$/.test(t.trim()) ? Number(t.trim()) : value.maxLength })}
        />
      </FormRow>
      <div className={s.row}>
        <CheckInput
          label="Só números"
          fieldKey="textfield.numeric"
          checked={value.numeric}
          onChange={(numeric) => set({ numeric })}
        />
        <CheckInput
          label="Esconder o que digita (senha)"
          fieldKey="textfield.password"
          checked={value.password}
          onChange={(password) => set({ password })}
        />
      </div>
      <FormRow label="Ao confirmar" hint="Enter no PC, Concluir/OK no teclado do celular.">
        <DestinationField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Ao confirmar"
          fieldKey="textfield.onSubmit"
          value={value.onSubmit}
          placeholder="Nada (só guarda o valor)"
          onChange={(onSubmit) => set({ onSubmit })}
        />
      </FormRow>
      <FormRow label="Texto">
        <ColorField
          label="Cor do texto"
          fieldKey="textfield.color"
          value={value.textColor}
          onChange={(textColor) => set({ textColor })}
        />
        <SelectField
          label="Tamanho do texto"
          fieldKey="textfield.size"
          value={String(value.size)}
          options={SIZES}
          onChange={(v) => set({ size: Number(v) })}
        />
      </FormRow>
      <div className={s.row}>
        <CheckInput label="Negrito" fieldKey="textfield.bold" checked={value.bold} onChange={(bold) => set({ bold })} />
        <CheckInput
          label="Itálico"
          fieldKey="textfield.italic"
          checked={value.italic}
          onChange={(italic) => set({ italic })}
        />
        <CheckInput
          label="Sublinhado"
          fieldKey="textfield.underline"
          checked={value.underline}
          onChange={(underline) => set({ underline })}
        />
      </div>
    </div>
  );
}

export const COMPONENT = defineComponent<TextFieldValue>({
  type: TEXTFIELD_TYPE,
  version: TEXTFIELD_VERSION,
  label: 'Campo de Texto',
  description: 'O jogador digita (nome, senha, resposta) e o valor vai para uma variável.',
  keywords: ['campo de texto', 'digitar', 'nome do jogador', 'resposta', 'entrada', 'texto'],
  order: 30,
  icon: TextFieldRegular,
  targetOf: textFieldTarget,
  create: createTextField,
  read: readTextField,
  problem: textFieldProblem,
  generate: generateTextField,
  form: TextFieldForm,
});
