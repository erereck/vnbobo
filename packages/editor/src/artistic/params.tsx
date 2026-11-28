/**
 * Controles dos PARÂMETROS de um efeito artístico, montados da ESPECIFICAÇÃO do registro (`ParamSpec`,
 * `@vnbobo/assets/effects`): número = controle deslizante + caixa com a unidade (% do menor lado, %, °, inteiro),
 * booleano = caixa de seleção, cor = seletor, escolha = lista. Mais a "Transparência" (= 1 − `amount`, como o
 * PowerPoint mostra).
 *
 * Gesto: ARRASTAR o controle deslizante = prévia (transação sem história; a assadura reduzida); SOLTAR (ponteiro ou
 * tecla) = UMA entrada de Desfazer. A caixa digitada usa a edição pendente do Formatar (`PendingInput`, coalescida).
 * Toque: linhas de ≥ 44 px com ponteiro grosso.
 */
import { Checkbox, Dropdown, makeStyles, Option, Slider, tokens } from '@fluentui/react-components';
import type { ParamSpec } from '@vnbobo/assets/effects';
import type { ReactNode } from 'react';
import type { EditorEnv } from '../app/env.tsx';
import { ColorField, PendingInput } from '../panes/format/ui.tsx';
import { applyArtisticChange, endGesture, previewGesture } from './apply.ts';
import {
  defOf,
  displayNumber,
  paramValue,
  parseDisplayNumber,
  setParam,
  setTransparency,
  transparencyOf,
  type ArtTarget,
  type ArtisticOp,
} from './model.ts';

const useStyles = makeStyles({
  row: {
    display: 'grid',
    gridTemplateColumns: 'minmax(84px, 1fr) minmax(90px, 2fr) auto',
    alignItems: 'center',
    gap: '6px',
    minHeight: '32px',
    fontSize: tokens.fontSizeBase200,
    '@media (pointer: coarse)': { minHeight: '44px' },
  },
  label: { overflow: 'hidden', textOverflow: 'ellipsis' },
  slider: { minWidth: '0', width: '100%' },
  unit: { fontSize: tokens.fontSizeBase100, color: tokens.colorNeutralForeground3 },
});

const UNIT_HINT: Record<string, string> = {
  side: '% do menor lado da imagem (vale em qualquer resolução)',
  fraction: '%',
  deg: 'graus',
  count: 'quantidade',
};

/**
 * Um controle deslizante com gesto: `preview(v)` enquanto arrasta, `commit()` ao soltar. A caixa ao lado grava pelo
 * `onType` (edição pendente).
 */
export function GestureSlider({
  env,
  label,
  fieldKey,
  min,
  max,
  step,
  value,
  shown,
  parse,
  disabled,
  onPreview,
  onType,
  hint,
}: {
  env: EditorEnv;
  label: string;
  fieldKey: string;
  min: number;
  max: number;
  step: number;
  value: number;
  shown: string;
  parse: (text: string) => number | null;
  disabled?: boolean;
  onPreview: (v: number) => void;
  onType: (v: number, coalesceKey: string) => void;
  hint?: string | undefined;
}) {
  const styles = useStyles();
  const release = (): void => void endGesture(env, true);
  return (
    <div className={styles.row} data-artistic-param={fieldKey} title={hint}>
      <span className={styles.label}>{label}</span>
      <span onPointerUp={release} onPointerCancel={release} onKeyUp={release} onBlur={release}>
        <Slider
          className={styles.slider}
          size="small"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={Math.max(min, Math.min(max, value))}
          disabled={!!disabled}
          onChange={(_, d) => onPreview(d.value)}
        />
      </span>
      <PendingInput
        env={env}
        label={`${label} (valor)`}
        fieldKey={`artistic.${fieldKey}`}
        shown={shown}
        parse={parse}
        disabled={!!disabled}
        width={64}
        onCommit={onType}
      />
    </div>
  );
}

/** Ajustes de FORÇA dos efeitos que deformam (`alpha: 'warp'`), na ordem de preferência para a dica. */
const WARP_STRENGTH_KEYS: readonly string[] = ['angle', 'curvature', 'intensity', 'amplitude', 'shift', 'scaling'];

/** "Transparência" 0–100 % da camada `index` (para todos os alvos). */
export function TransparencyRow({
  env,
  op,
  index,
  disabled,
  targets,
}: {
  env: EditorEnv;
  op: ArtisticOp | undefined;
  index: number;
  disabled?: boolean;
  targets?: readonly ArtTarget[];
}) {
  const only = targets ? { targets } : {};
  const t = transparencyOf(op);
  const def = defOf(op);
  const label = def?.label ?? 'Efeito';
  // como no PowerPoint, a Transparência MISTURA com o original; num efeito que deforma (Redemoinho, Tela CRT…) isso
  // mostra as duas imagens — para deformar menos, o certo é o ajuste de força do próprio efeito
  const strength =
    def?.alpha === 'warp' ? def.params.find((p) => WARP_STRENGTH_KEYS.includes(p.key))?.label : undefined;
  const hint =
    'Mistura com a imagem sem o efeito (0% = efeito pleno; 100% = sem efeito).' +
    (strength ? ` Este efeito deforma a imagem: para deformar menos, diminua “${strength}”.` : '');
  return (
    <GestureSlider
      env={env}
      label="Transparência"
      fieldKey="amount"
      min={0}
      max={100}
      step={1}
      value={Math.round(t * 100)}
      shown={op ? `${Math.round(t * 100)}%` : ''}
      parse={(text) => {
        const m = /^\s*(\d+(?:[.,]\d+)?)\s*%?\s*$/.exec(text);
        return m ? Math.max(0, Math.min(100, Number((m[1] as string).replace(',', '.')))) : null;
      }}
      disabled={!!disabled || !op}
      hint={hint}
      onPreview={(v) =>
        void previewGesture(
          env,
          (list) => setTransparency(list, index, v / 100),
          `Transparência do Efeito: ${label}`,
          targets,
        )
      }
      onType={(v, key) =>
        void applyArtisticChange(
          env,
          (list) => setTransparency(list, index, v / 100),
          `Transparência do Efeito: ${label}`,
          {
            coalesceKey: key,
            ...only,
          },
        )
      }
    />
  );
}

/** Os parâmetros do efeito da camada `index`, gerados da especificação. */
export function ParamRows({
  env,
  op,
  index,
  disabled,
  targets,
}: {
  env: EditorEnv;
  op: ArtisticOp | undefined;
  index: number;
  disabled?: boolean;
  targets?: readonly ArtTarget[];
}) {
  const styles = useStyles();
  const def = defOf(op);
  if (!op || !def) return null;
  const label = `Ajuste do Efeito: ${def.label}`;
  const set = (spec: ParamSpec, v: number | boolean | string, key?: string): void =>
    void applyArtisticChange(env, (list) => setParam(list, index, spec, v), label, {
      ...(key ? { coalesceKey: key } : {}),
      ...(targets ? { targets } : {}),
    });
  const rows: ReactNode[] = def.params.map((spec) => {
    const v = paramValue(op, spec);
    switch (spec.kind) {
      case 'number': {
        const toUi = (x: number): number => (spec.unit === 'side' || spec.unit === 'fraction' ? x * 100 : x);
        const fromUi = (x: number): number => (spec.unit === 'side' || spec.unit === 'fraction' ? x / 100 : x);
        const stepUi = toUi(spec.step ?? (spec.unit === 'count' ? 1 : (spec.max - spec.min) / 100));
        return (
          <GestureSlider
            key={spec.key}
            env={env}
            label={spec.label}
            fieldKey={`param.${spec.key}`}
            min={toUi(spec.min)}
            max={toUi(spec.max)}
            step={stepUi}
            value={toUi(v as number)}
            shown={displayNumber(spec, v as number)}
            parse={(text) => parseDisplayNumber(spec, text)}
            disabled={!!disabled}
            hint={UNIT_HINT[spec.unit]}
            onPreview={(x) =>
              void previewGesture(env, (list) => setParam(list, index, spec, fromUi(x)), label, targets)
            }
            onType={(x, key) => set(spec, x, key)}
          />
        );
      }
      case 'boolean':
        return (
          <div key={spec.key} className={styles.row} data-artistic-param={`param.${spec.key}`}>
            <Checkbox
              label={spec.label}
              checked={v === true}
              disabled={!!disabled}
              onChange={(_, d) => set(spec, d.checked === true)}
            />
          </div>
        );
      case 'color':
        return (
          <div key={spec.key} className={styles.row} data-artistic-param={`param.${spec.key}`}>
            <span className={styles.label}>{spec.label}</span>
            <ColorField label={spec.label} value={v as string} disabled={!!disabled} onChange={(c) => set(spec, c)} />
            <span className={styles.unit}>{v as string}</span>
          </div>
        );
      case 'choice':
        return (
          <div key={spec.key} className={styles.row} data-artistic-param={`param.${spec.key}`}>
            <span className={styles.label}>{spec.label}</span>
            <Dropdown
              size="small"
              aria-label={spec.label}
              disabled={!!disabled}
              value={spec.choices.find((c) => c.value === v)?.label ?? ''}
              selectedOptions={[v as string]}
              onOptionSelect={(_, d) => d.optionValue && set(spec, d.optionValue)}
              style={{ minWidth: '0' }}
            >
              {spec.choices.map((c) => (
                <Option key={c.value} value={c.value}>
                  {c.label}
                </Option>
              ))}
            </Dropdown>
            <span />
          </div>
        );
    }
    return null;
  });
  return <>{rows}</>;
}
