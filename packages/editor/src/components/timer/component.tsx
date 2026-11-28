/**
 * **Temporizador / QTE** — o formulário (dono: L08 — PLANO_F6 L08 (b); F6_DESENHO §D6). O modelo puro está em
 * `model.ts`: o "Avançar após N s para…" do slide (o mesmo de Transições), a barra de tempo e o clique dos alvos.
 */
import { TimerRegular } from '@fluentui/react-icons/svg/timer';
import { readObject } from '../../doc/slide-view.ts';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { applyStateComponent } from '../../doc/commands/hud.ts';
import { CheckInput, ColorField, DestinationField, FormRow, TextInput, useFormStyles } from '../form/fields.tsx';
import {
  createTimer,
  generateTimer,
  readTimer,
  TIMER_TYPE,
  TIMER_VERSION,
  timerProblem,
  type TimerValue,
} from './model.ts';

function TimerForm({ ctx, value, onChange, editing }: ComponentFormProps<TimerValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<TimerValue>): void => onChange({ ...value, ...patch });
  const names = value.targets.map((id) => readObject(ctx.doc, ctx.slide, id)?.name ?? id);
  return (
    <div className={s.form}>
      <span className={s.hint}>
        Conta o tempo do jogo desde que o slide aparece (a pausa congela). É o mesmo "Avançar após" de Transições: ele
        aparece lá também.
      </span>
      <FormRow label="Duração (s)">
        <TextInput
          label="Duração (s)"
          fieldKey="timer.seconds"
          inputMode="numeric"
          width={100}
          value={Number.isFinite(value.seconds) ? String(value.seconds).replace('.', ',') : ''}
          onChange={(t) => set({ seconds: Number(t.replace(',', '.').trim() || 'NaN') })}
        />
      </FormRow>
      <FormRow label="Ao esgotar">
        <DestinationField
          doc={ctx.doc}
          slide={ctx.slide}
          label="Ao esgotar"
          fieldKey="timer.onTimeout"
          value={value.onTimeout}
          onChange={(onTimeout) => set({ onTimeout })}
        />
      </FormRow>
      {!editing && value.targets.length ? (
        <div className={s.section} data-field="timer.targets">
          <span className={s.sectionTitle}>
            Alvo{value.targets.length > 1 ? 's' : ''}: {names.join(', ')}
          </span>
          <FormRow label="Ao tocar a tempo">
            <DestinationField
              doc={ctx.doc}
              slide={ctx.slide}
              label="Ao tocar a tempo"
              fieldKey="timer.onTarget"
              value={value.onTarget}
              onChange={(onTarget) => set({ onTarget })}
            />
          </FormRow>
        </div>
      ) : (
        <span className={s.hint}>
          {editing
            ? 'O clique dos alvos muda pelo Link (Ctrl+K) de cada um.'
            : 'Dica: selecione o(s) alvo(s) no slide ANTES de inserir — tocar neles a tempo leva ao sucesso.'}
        </span>
      )}
      <FormRow label="Barra de tempo">
        <CheckInput
          label="Mostrar a barra de tempo descendo"
          fieldKey="timer.bar"
          checked={value.bar}
          onChange={(bar) => set({ bar })}
        />
      </FormRow>
      {value.bar ? (
        <FormRow label="Cores">
          <ColorField
            label="Cor da barra"
            fieldKey="timer.fill"
            value={value.fill}
            onChange={(fill) => set({ fill })}
          />
          <ColorField
            label="Cor do fundo da barra"
            fieldKey="timer.track"
            value={value.track}
            onChange={(track) => set({ track })}
          />
        </FormRow>
      ) : null}
    </div>
  );
}

export const COMPONENT = defineComponent<TimerValue>({
  type: TIMER_TYPE,
  version: TIMER_VERSION,
  label: 'Temporizador',
  description: 'Tempo para agir (QTE): ao esgotar vai para um slide; tocar no alvo a tempo leva ao sucesso.',
  keywords: ['tempo', 'cronometro', 'contagem', 'qte', 'temporizador', 'relogio', 'timer', 'contagem regressiva'],
  order: 50,
  icon: TimerRegular,
  create: createTimer,
  read: readTimer,
  problem: timerProblem,
  generate: generateTimer,
  form: TimerForm,
  // o comando de ESTADO (a L07 despacha `def.command ?? components.apply`): tabela, temporizador, minigame, HUD
  command: applyStateComponent,
});
