/**
 * **Ponto de save** — o formulário (dono: L07). O modelo puro está em `model.ts`.
 *
 * Com um objeto selecionado (a "lixeira" do JANTAR), ele vira o ponto de save NO LUGAR (a imagem e a posição ficam);
 * sem seleção, um botão "Salvar" novo.
 */
import { SaveRegular } from '@fluentui/react-icons/svg/save';
import { SelectField } from '../../actions/fields.tsx';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { CheckInput, ColorField, FormRow, TextInput, useFormStyles } from '../form/fields.tsx';
import {
  createSavePoint,
  generateSavePoint,
  readSavePoint,
  savePointDropsNavigation,
  savePointProblem,
  savePointTarget,
  SAVEPOINT_TYPE,
  SAVEPOINT_VERSION,
  type SavePointValue,
} from './model.ts';

const MODES = [
  { value: 'menu', label: 'Abrir a tela de salvar (o jogador escolhe onde)' },
  { value: 'quick', label: 'Salvar direto e avisar' },
];

function SavePointForm({ ctx, value, onChange }: ComponentFormProps<SavePointValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<SavePointValue>): void => onChange({ ...value, ...patch });
  const dropsNavigation = savePointDropsNavigation(ctx);
  return (
    <div className={s.form}>
      <span className={s.hint}>
        {value.button
          ? 'Um botão que salva o jogo. Dica: selecione antes um objeto do slide (uma lixeira, uma estrela) para ele virar o ponto de save.'
          : 'Tocar no objeto selecionado salva o jogo (a imagem e o lugar dele não mudam; o que mais ele fazia ao ser tocado continua).'}
      </span>
      {dropsNavigation ? (
        <span className={s.error} role="note" data-testid="savepoint-drops-navigation">
          Hoje, tocar nele leva a outro slide: essa ida sai (ele passa a salvar o jogo).
        </span>
      ) : null}
      <FormRow label="Ao tocar">
        <SelectField
          label="Ao tocar"
          fieldKey="savepoint.mode"
          value={value.mode}
          options={MODES}
          onChange={(m) => set({ mode: m === 'quick' ? 'quick' : 'menu' })}
        />
      </FormRow>
      <FormRow label="Nome do local" hint="Aparece na lista de jogos salvos (ex.: Parque, Cassino).">
        <TextInput
          label="Nome do local"
          fieldKey="savepoint.label"
          value={value.label}
          onChange={(label) => set({ label })}
        />
      </FormRow>
      <FormRow label="Resumo" hint="Opcional: uma mensagem antes de salvar (o que aconteceu até aqui).">
        <TextInput
          label="Resumo"
          fieldKey="savepoint.summary"
          value={value.summary}
          onChange={(summary) => set({ summary })}
        />
      </FormRow>
      <CheckInput
        label='Marcar checkpoint ("Tentar de novo" volta para cá)'
        fieldKey="savepoint.checkpoint"
        checked={value.checkpoint}
        onChange={(checkpoint) => set({ checkpoint })}
      />
      {value.button ? (
        <>
          <FormRow label="Texto do botão">
            <TextInput
              label="Texto do botão"
              fieldKey="savepoint.text"
              value={value.text}
              onChange={(text) => set({ text })}
            />
          </FormRow>
          <FormRow label="Cores">
            <ColorField
              label="Cor do botão"
              caption="Botão"
              fieldKey="savepoint.fill"
              value={value.fill}
              onChange={(fill) => set({ fill })}
            />
            <ColorField
              label="Cor do texto"
              caption="Texto"
              fieldKey="savepoint.textColor"
              value={value.textColor}
              onChange={(textColor) => set({ textColor })}
            />
          </FormRow>
        </>
      ) : null}
    </div>
  );
}

export const COMPONENT = defineComponent<SavePointValue>({
  type: SAVEPOINT_TYPE,
  version: SAVEPOINT_VERSION,
  label: 'Ponto de save',
  description: 'Tocar no objeto (a lixeira, a estrela) salva o jogo com o nome do local.',
  keywords: ['salvar o jogo', 'salvar', 'save', 'lixeira', 'gravar', 'ponto de save', 'checkpoint'],
  order: 50,
  icon: SaveRegular,
  targetOf: savePointTarget,
  create: createSavePoint,
  read: readSavePoint,
  problem: savePointProblem,
  generate: generateSavePoint,
  form: SavePointForm,
});
