/**
 * **Teclado de senha** — o formulário (dono: L07). O modelo puro (gerar/reler) está em `model.ts`.
 *
 * O caminho curto (PLANO_F6 Anexo A.4): Senha "1234" › **Ao acertar: ir para** [slide ▾] › OK — "Ao errar" já vem
 * "Mostrar 'Senha errada' e limpar". O número de dígitos acompanha a senha digitada (3 a 8). "Tecla de apagar" (W15):
 * C limpa tudo (padrão) ou ⌫ apaga o último dígito.
 */
import { DialpadRegular } from '@fluentui/react-icons/svg/dialpad';
import type { Action } from '@vnbobo/format';
import { ActionList } from '../../actions/ActionList.tsx';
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
  clearAction,
  createKeypad,
  DEFAULT_ERROR_TEXT,
  generateKeypad,
  KEYPAD_MAX_DIGITS,
  KEYPAD_MIN_DIGITS,
  KEYPAD_TYPE,
  KEYPAD_VERSION,
  keypadProblem,
  readKeypad,
  type KeypadError,
  type KeypadValue,
} from './model.ts';

const ERRORS = [
  { value: 'message', label: 'Mostrar "Senha errada" e limpar' },
  { value: 'clear', label: 'Só limpar' },
  { value: 'actions', label: 'Mais ações…' },
];
const MODES = [
  { value: 'drawn', label: 'Teclado desenhado no slide' },
  { value: 'phone', label: 'Teclado do celular (campo de digitar)' },
];
const ERASE = [
  { value: 'clear', label: 'C (limpa tudo)' },
  { value: 'backspace', label: '⌫ (apaga o último número)' },
];
const DIGITS = Array.from({ length: KEYPAD_MAX_DIGITS - KEYPAD_MIN_DIGITS + 1 }, (_, i) => {
  const n = i + KEYPAD_MIN_DIGITS;
  return { value: String(n), label: `${n} dígitos` };
});

function KeypadForm({ ctx, value, onChange }: ComponentFormProps<KeypadValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<KeypadValue>): void => onChange({ ...value, ...patch });
  const v = value.variable.name;
  const setErrorKind = (kind: string): void => {
    const cur = value.onError;
    if (kind === cur.kind) return;
    let next: KeypadError;
    if (kind === 'clear') next = { kind: 'clear' };
    else if (kind === 'message') next = { kind: 'message', text: DEFAULT_ERROR_TEXT };
    else {
      // "Mais ações…" começa com o que estava (a mensagem e o limpar), para editar
      const actions: Action[] =
        cur.kind === 'message'
          ? [{ do: 'message', text: cur.text, style: 'toast' }, clearAction(v)]
          : cur.kind === 'clear'
            ? [clearAction(v)]
            : [];
      next = { kind: 'actions', actions };
    }
    set({ onError: next });
  };
  return (
    <div className={s.form}>
      <span className={s.hint}>
        O jogador digita a senha nas teclas; OK confere. O digitado fica numa variável de texto do capítulo.
      </span>
      <FormRow label="Senha" hint="Só números (de 3 a 8).">
        <TextInput
          label="Senha"
          fieldKey="keypad.password"
          value={value.password}
          inputMode="numeric"
          maxLength={KEYPAD_MAX_DIGITS}
          width={160}
          onChange={(t) => {
            const password = t.replace(/\D/g, '');
            const n = password.length;
            set(n >= KEYPAD_MIN_DIGITS && n <= KEYPAD_MAX_DIGITS ? { password, digits: n } : { password });
          }}
        />
      </FormRow>
      <FormRow label="Ao acertar: ir para">
        <DestinationField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Ao acertar: ir para"
          fieldKey="keypad.onSuccess"
          value={value.onSuccess}
          onChange={(onSuccess) => set({ onSuccess })}
        />
      </FormRow>
      <FormRow label="Ao errar">
        <SelectField
          label="Ao errar"
          fieldKey="keypad.onError"
          value={value.onError.kind}
          options={ERRORS}
          onChange={setErrorKind}
        />
        {value.onError.kind === 'message' ? (
          <TextInput
            label="Mensagem ao errar"
            fieldKey="keypad.errorText"
            value={value.onError.text}
            width={200}
            onChange={(text) => set({ onError: { kind: 'message', text } })}
          />
        ) : null}
      </FormRow>
      {value.onError.kind === 'actions' ? (
        <div className={s.section}>
          <ActionList
            doc={ctx.doc}
            slide={ctx.slide}
            list={value.onError.actions}
            onChange={(update) => {
              const cur = value.onError.kind === 'actions' ? value.onError.actions : [];
              set({ onError: { kind: 'actions', actions: update(cur) as Action[] } });
            }}
            label="Ao errar"
            path="component.keypad.onError"
            developer={false}
          />
        </div>
      ) : null}
      <FormRow label="Teclado">
        <SelectField
          label="Teclado"
          fieldKey="keypad.mode"
          value={value.mode}
          options={MODES}
          onChange={(m) => set({ mode: m === 'phone' ? 'phone' : 'drawn' })}
        />
        <SelectField
          label="Número de dígitos"
          fieldKey="keypad.digits"
          value={String(value.digits)}
          options={DIGITS}
          onChange={(d) => set({ digits: Number(d) })}
        />
      </FormRow>
      {value.mode === 'drawn' ? (
        <FormRow label="Tecla de apagar">
          <SelectField
            label="Tecla de apagar"
            fieldKey="keypad.erase"
            value={value.erase}
            options={ERASE}
            onChange={(e) => set({ erase: e === 'backspace' ? 'backspace' : 'clear' })}
          />
        </FormRow>
      ) : null}
      {value.mode === 'phone' ? (
        <FormRow label="Texto do botão">
          <TextInput
            label="Texto do botão"
            fieldKey="keypad.buttonText"
            value={value.buttonText}
            onChange={(buttonText) => set({ buttonText })}
          />
        </FormRow>
      ) : null}
      <CheckInput
        label="Mostrar • em vez dos números"
        fieldKey="keypad.mask"
        checked={value.mask}
        onChange={(mask) => set({ mask })}
      />
      <FormRow label="Guardar o digitado em">
        <VariableField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Guardar o digitado em"
          fieldKey="keypad.variable"
          value={value.variable}
          types={['string']}
          suggest="Teclado_digitado"
          onChange={(variable) => set({ variable })}
        />
      </FormRow>
      <FormRow label="Cores">
        <ColorField
          label="Cor das teclas"
          caption="Teclas"
          fieldKey="keypad.fill"
          value={value.fill}
          onChange={(fill) => set({ fill })}
        />
        <ColorField
          label="Cor do texto"
          caption="Texto"
          fieldKey="keypad.textColor"
          value={value.textColor}
          onChange={(textColor) => set({ textColor })}
        />
      </FormRow>
    </div>
  );
}

export const COMPONENT = defineComponent<KeypadValue>({
  type: KEYPAD_TYPE,
  version: KEYPAD_VERSION,
  label: 'Teclado de senha',
  description: 'Cofre, porta ou PC com código: teclas 0–9 e OK, ir para um slide ao acertar.',
  // "código" sozinho fica com a galeria Componentes (o 1º da Pesquisar comandos — L01 (h)); aqui, o código DE SENHA
  keywords: ['senha', 'codigo de senha', 'teclado', 'cofre', 'porta', 'numeros', 'pin', 'segredo'],
  order: 20,
  icon: DialpadRegular,
  create: createKeypad,
  read: readKeypad,
  problem: keypadProblem,
  generate: generateKeypad,
  form: KeypadForm,
});
