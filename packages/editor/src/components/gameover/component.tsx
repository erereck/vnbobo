/**
 * **Game over / Tentar de novo** — o formulário (dono: L07). O modelo puro está em `model.ts`.
 *
 * Selecione antes o objeto que faz perder (o botão errado, a porta proibida): ele passa a levar para a tela de
 * derrota. Sem seleção, a tela é criada e você liga depois pelo Link (Ctrl+K) ou por "Avançar após N s para…".
 */
import { EmojiSadRegular } from '@fluentui/react-icons/svg/emoji-sad';
import type { SlideId } from '@vnbobo/format';
import { slidePhrase } from '../../actions/context.ts';
import { SelectField } from '../../actions/fields.tsx';
import { readObject } from '../../doc/slide-view.ts';
import { defineComponent, type ComponentFormProps } from '../form/def.ts';
import { CheckInput, ColorField, FormRow, TextInput, useFormStyles } from '../form/fields.tsx';
import {
  createGameOver,
  gameOverProblem,
  gameOverScreens,
  gameOverTarget,
  GAMEOVER_TYPE,
  GAMEOVER_VERSION,
  generateGameOver,
  readGameOver,
  triggerOf,
  type GameOverRetry,
  type GameOverScreen,
  type GameOverValue,
} from './model.ts';

function GameOverForm({ ctx, value, onChange, editing }: ComponentFormProps<GameOverValue>) {
  const s = useFormStyles();
  const set = (patch: Partial<GameOverValue>): void => onChange({ ...value, ...patch });
  const screens = gameOverScreens(ctx.doc).filter((id) => id !== ctx.slide);
  const trigger = triggerOf(ctx);
  const triggerName = trigger ? readObject(ctx.doc, ctx.slide, trigger)?.name : null;
  // reabrindo: a tela desenhada continua desenhada; a nativa/uma que já existe trocam entre si (a raiz é o objeto)
  const screenOptions: { value: GameOverScreen; label: string }[] = [
    ...(!editing || value.screen === 'slide'
      ? [{ value: 'slide' as const, label: 'Nova tela de derrota (desenhada)' }]
      : []),
    ...(screens.length && (!editing || value.screen !== 'slide')
      ? [{ value: 'existing' as const, label: 'Uma tela de derrota que já existe' }]
      : []),
    ...(!editing || value.screen !== 'slide' ? [{ value: 'native' as const, label: 'Tela pronta do jogo' }] : []),
  ];
  const retryOptions: { value: GameOverRetry; label: string }[] = [
    { value: 'scene', label: 'O início da cena' },
    { value: 'checkpoint', label: 'O último checkpoint' },
    ...(value.screen === 'slide' ? [{ value: 'save' as const, label: 'O último save' }] : []),
  ];
  return (
    <div className={s.form}>
      <span className={s.hint}>
        {editing
          ? 'A tela de derrota e o "Tentar de novo".'
          : triggerName
            ? `Tocar em "${triggerName}" faz perder.`
            : 'Nenhum objeto selecionado: a tela é criada e você liga depois (Link, Ctrl+K, ou "Avançar após N s para…").'}
      </span>
      <FormRow label="Tela">
        <SelectField
          label="Tela"
          fieldKey="gameover.screen"
          value={value.screen}
          options={screenOptions}
          onChange={(v) => {
            const screen = v as GameOverScreen;
            set({
              screen,
              ...(screen === 'native' && value.retryTo === 'save' ? { retryTo: 'scene' as const } : {}),
              ...(screen === 'existing' && !value.existing ? { existing: screens[0] ?? null } : {}),
            });
          }}
        />
      </FormRow>
      {value.screen === 'existing' ? (
        <FormRow label="Qual tela">
          <SelectField
            label="Qual tela"
            fieldKey="gameover.existing"
            value={value.existing}
            options={screens.map((id) => ({ value: id, label: slidePhrase(ctx.doc, id) }))}
            onChange={(id) => set({ existing: id as SlideId })}
          />
        </FormRow>
      ) : null}
      <FormRow label="Tentar de novo volta para">
        <SelectField
          label="Tentar de novo volta para"
          fieldKey="gameover.retryTo"
          value={value.retryTo}
          options={retryOptions}
          onChange={(v) => set({ retryTo: v as GameOverRetry })}
        />
      </FormRow>
      {value.screen === 'slide' ? (
        <>
          <FormRow label="Título">
            <TextInput
              label="Título"
              fieldKey="gameover.title"
              value={value.title}
              onChange={(title) => set({ title })}
            />
          </FormRow>
          <FormRow label="Botão">
            <TextInput
              label="Texto do botão Tentar de novo"
              fieldKey="gameover.retryText"
              value={value.retryText}
              onChange={(retryText) => set({ retryText })}
            />
          </FormRow>
          <CheckInput
            label="Botão Menu (volta ao título)"
            fieldKey="gameover.menuButton"
            checked={value.menuButton}
            onChange={(menuButton) => set({ menuButton })}
          />
          {value.menuButton ? (
            <FormRow label="Botão Menu">
              <TextInput
                label="Texto do botão Menu"
                fieldKey="gameover.menuText"
                value={value.menuText}
                onChange={(menuText) => set({ menuText })}
              />
            </FormRow>
          ) : null}
          <FormRow label="Cores">
            <ColorField
              label="Cor dos botões"
              caption="Botões"
              fieldKey="gameover.fill"
              value={value.fill}
              onChange={(fill) => set({ fill })}
            />
            <ColorField
              label="Cor do texto dos botões"
              caption="Texto dos botões"
              fieldKey="gameover.textColor"
              value={value.textColor}
              onChange={(textColor) => set({ textColor })}
            />
            <ColorField
              label="Cor do título"
              caption="Título"
              fieldKey="gameover.titleColor"
              value={value.titleColor}
              onChange={(titleColor) => set({ titleColor })}
            />
            {!editing ? (
              <ColorField
                label="Cor do fundo"
                caption="Fundo"
                fieldKey="gameover.background"
                value={value.background}
                onChange={(background) => set({ background })}
              />
            ) : null}
          </FormRow>
        </>
      ) : null}
    </div>
  );
}

export const COMPONENT = defineComponent<GameOverValue>({
  type: GAMEOVER_TYPE,
  version: GAMEOVER_VERSION,
  label: 'Game over / Tentar de novo',
  description: 'Uma tela de derrota para o jogo todo, com "Tentar de novo" (sem copiar slides).',
  keywords: ['game over', 'perder', 'derrota', 'tentar de novo', 'fim de jogo', 'morreu', 'gameover', 'retry'],
  order: 60,
  icon: EmojiSadRegular,
  targetOf: gameOverTarget,
  create: createGameOver,
  read: readGameOver,
  problem: gameOverProblem,
  generate: generateGameOver,
  form: GameOverForm,
});
