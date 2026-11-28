/**
 * **Barra** — o formulário (dono: L08 — PLANO_F6 L08; F6_DESENHO §D6). O modelo puro (gerar/reler) está em
 * `model.ts`. Vida, energia, progresso: uma barra (ou corações) que acompanha uma variável — no slide ou no HUD do
 * capítulo.
 */
import { BatteryWarningRegular } from '@fluentui/react-icons/svg/battery-warning';
import { SelectField } from '../../actions/fields.tsx';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { ColorField, FormRow, TextInput, useFormStyles, VariableField } from '../form/fields.tsx';
import { variableOfExpr } from './model.ts';
import {
  createMeter,
  generateMeter,
  METER_TYPE,
  METER_VERSION,
  meterProblem,
  readMeter,
  type MeterDirection,
  type MeterValue,
} from './model.ts';

const DIRECTIONS: { value: MeterDirection; label: string }[] = [
  { value: 'right', label: 'Enche para a direita' },
  { value: 'left', label: 'Enche para a esquerda' },
  { value: 'up', label: 'Enche para cima' },
  { value: 'down', label: 'Enche para baixo' },
];
const LOOKS = [
  { value: '0', label: 'Contínua' },
  ...[3, 4, 5, 6, 8, 10].map((n) => ({ value: String(n), label: `${n} segmentos (corações)` })),
];

function MeterForm({ ctx, value, onChange }: ComponentFormProps<MeterValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<MeterValue>): void => onChange({ ...value, ...patch });
  const isVar = value.variable.create || variableOfExpr(value.variable.name) !== null;
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Uma barra que acompanha uma variável (vida, energia, progresso). Para aparecer em todos os slides do capítulo,
        ponha-a no HUD do Capítulo.
      </span>
      <FormRow label="Valor">
        {isVar ? (
          <VariableField
            doc={ctx.doc}
            slide={ctx.slide}
            label="Valor"
            fieldKey="meter.variable"
            value={value.variable}
            types={['number']}
            suggest="Vida"
            onChange={(variable) => set({ variable })}
          />
        ) : (
          <TextInput
            label="Valor"
            fieldKey="meter.value"
            value={value.variable.name}
            onChange={(name) => set({ variable: { name, create: false } })}
          />
        )}
      </FormRow>
      <FormRow label="Máximo" hint="Um número (100) ou uma variável (VidaMax).">
        <TextInput label="Máximo" fieldKey="meter.max" value={value.max} width={140} onChange={(max) => set({ max })} />
      </FormRow>
      <FormRow label="Mínimo">
        <TextInput label="Mínimo" fieldKey="meter.min" value={value.min} width={140} onChange={(min) => set({ min })} />
      </FormRow>
      <FormRow label="Direção">
        <SelectField
          label="Direção"
          fieldKey="meter.direction"
          value={value.direction}
          options={DIRECTIONS}
          onChange={(v) => set({ direction: v as MeterDirection })}
        />
      </FormRow>
      <FormRow label="Aparência">
        <SelectField
          label="Aparência"
          fieldKey="meter.segments"
          value={LOOKS.some((l) => l.value === String(value.segments)) ? String(value.segments) : '0'}
          options={LOOKS}
          onChange={(v) => set({ segments: Number(v) })}
        />
      </FormRow>
      <FormRow label="Cores">
        <ColorField label="Cor da barra" fieldKey="meter.fill" value={value.fill} onChange={(fill) => set({ fill })} />
        <ColorField
          label="Cor do fundo da barra"
          fieldKey="meter.track"
          value={value.track}
          onChange={(track) => set({ track })}
        />
      </FormRow>
      <FormRow label="Texto por cima" hint="Opcional. {Nome} vira o valor da variável. Ex.: {Vida}/100">
        <TextInput
          label="Texto por cima"
          fieldKey="meter.label"
          value={value.label}
          onChange={(label) => set({ label })}
        />
      </FormRow>
    </div>
  );
}

export const COMPONENT = defineComponent<MeterValue>({
  type: METER_TYPE,
  version: METER_VERSION,
  label: 'Barra',
  description: 'Vida, energia ou progresso: uma barra (ou corações) que acompanha uma variável.',
  keywords: ['vida', 'barra', 'energia', 'progresso', 'hp', 'coracoes', 'saude', 'stamina'],
  order: 45,
  icon: BatteryWarningRegular,
  create: createMeter,
  read: readMeter,
  problem: meterProblem,
  generate: generateMeter,
  form: MeterForm,
});
