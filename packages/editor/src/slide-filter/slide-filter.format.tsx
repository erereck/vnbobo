/**
 * Formatar Plano de Fundo › **Filtro do Slide** (docs/EFEITOS_ARTISTICOS.md §3.1; ponto de extensão
 * `FORMAT_SECTIONS`): preset, Intensidade, Incluir a Caixa de Fala, os 8 ajustes do CSS (brilho … desfoque) e as
 * camadas (tom, vinheta, granulação, linhas), "Aplicar a Todos" e "Remover Filtro". Os valores mostrados são os do
 * slide, senão os do preset (`shownValue`); arrastar = uma entrada no Desfazer por gesto (coalescência).
 */
import { Button, Checkbox, Dropdown, makeStyles, Option, Slider, tokens } from '@fluentui/react-components';
import type { SlideFilter, SlideFilterBlend, SlideFilterPresetId } from '@vnbobo/format';
import { useEditor } from '../app/env.tsx';
import type { FormatSectionDef, FormatSectionProps } from '../panes/format/ext.ts';
import { ColorField } from '../panes/format/ui.tsx';
import { applyFilterToAll, applySlideFilter, removeSlideFilter } from './actions.ts';
import {
  common,
  FILTER_NUMBER_FIELDS,
  filterTargets,
  GALLERY,
  shownValue,
  slideFilterOf,
  type FilterNumberField,
} from './model.ts';

const useStyles = makeStyles({
  col: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '0', maxWidth: '100%', overflow: 'hidden' },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minHeight: '28px',
    fontSize: tokens.fontSizeBase200,
    minWidth: '0',
  },
  stack: { display: 'flex', flexDirection: 'column', minWidth: '0', fontSize: tokens.fontSizeBase200 },
  label: { flex: '0 0 auto', whiteSpace: 'nowrap' },
  slider: { width: '100%', minWidth: '0' },
  drop: { minWidth: '0', flex: '1 1 auto', width: '100%' },
  sub: { fontSize: tokens.fontSizeBase200, fontWeight: tokens.fontWeightSemibold, marginTop: '6px' },
  buttons: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '6px' },
  note: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

const BLENDS: readonly [SlideFilterBlend, string][] = [
  ['multiply', 'Multiplicar'],
  ['screen', 'Clarear'],
  ['overlay', 'Sobrepor'],
  ['soft-light', 'Luz Suave'],
  ['color', 'Cor'],
];

const shownText = (fd: FilterNumberField, v: number): string =>
  fd.unit === '%' ? `${Math.round(v * 100)}%` : fd.unit === '°' ? `${Math.round(v)}°` : `${Math.round(v * 10) / 10} pt`;

function SliderRow({
  label,
  text,
  value,
  min,
  max,
  step,
  field,
  onChange,
  disabled,
}: {
  label: string;
  text: string;
  value: number;
  min: number;
  max: number;
  step: number;
  field: string;
  onChange: (v: number, key: string) => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  return (
    <div className={styles.stack}>
      <span className={styles.label}>
        {label}: {text}
      </span>
      <Slider
        className={styles.slider}
        size="small"
        min={min}
        max={max}
        step={step}
        aria-label={label}
        data-field={field}
        disabled={!!disabled}
        value={value}
        onChange={(_, d) => onChange(d.value, `format:${field}`)}
      />
    </div>
  );
}

function FilterSection({ ctx }: FormatSectionProps) {
  const styles = useStyles();
  const env = ctx.env;
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.view.ext['link']);
  const targets = filterTargets(ctx.doc, selection);
  const filters = targets.map((id) => slideFilterOf(ctx.doc, id));
  const f = slideFilterOf(ctx.doc, ctx.slideId);
  const presetShared = common(filters.map((x) => x?.preset ?? (x ? 'custom' : 'none')));
  const on = !!f;
  const patch = (p: Partial<SlideFilter>, key?: string, label = 'Ajustes do Filtro'): void =>
    void applySlideFilter(env, { patch: p, label }, key ? { coalesceKey: key } : {});
  const tint = shownValue(f, 'tint');
  const vignette = shownValue(f, 'vignette');
  const grain = shownValue(f, 'grain');
  const scan = shownValue(f, 'scanlines');
  return (
    <div className={styles.col} data-slide-filter-section="">
      <div className={styles.row}>
        <span className={styles.label}>Filtro:</span>
        <Dropdown
          size="small"
          className={styles.drop}
          aria-label="Filtro do Slide"
          data-field="slideFilter.preset"
          value={
            presetShared === undefined
              ? 'Vários'
              : presetShared === 'none'
                ? 'Nenhum'
                : presetShared === 'custom'
                  ? 'Personalizado'
                  : (GALLERY.find((g) => g.id === presetShared)?.label ?? '')
          }
          selectedOptions={presetShared ? [String(presetShared)] : []}
          onOptionSelect={(_, d) => {
            const id = d.optionValue;
            if (id === 'none') removeSlideFilter(env);
            else if (id && id !== 'custom') applySlideFilter(env, { preset: id as SlideFilterPresetId });
          }}
        >
          {GALLERY.map((g) => (
            <Option key={g.id ?? 'none'} value={g.id ?? 'none'} text={g.label}>
              {g.label}
            </Option>
          ))}
        </Dropdown>
      </div>
      {!on ? <span className={styles.note}>Escolha um filtro (ou mexa num ajuste) para dar clima à cena.</span> : null}
      <SliderRow
        label="Intensidade"
        text={`${Math.round((f?.intensity ?? 1) * 100)}%`}
        value={Math.round((f?.intensity ?? 1) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.intensity"
        disabled={!on}
        onChange={(v, key) => patch({ intensity: v / 100 }, key, 'Intensidade do Filtro')}
      />
      <Checkbox
        label="Incluir a Caixa de Fala"
        disabled={!on}
        checked={f?.scope === 'all'}
        data-field="slideFilter.includeSpeech"
        onChange={(_, d) =>
          patch({ scope: d.checked === true ? 'all' : 'stage' }, undefined, 'Incluir a Caixa de Fala no Filtro')
        }
      />
      <div className={styles.sub}>Cor e luz</div>
      {FILTER_NUMBER_FIELDS.map((fd) => {
        const v = shownValue(f, fd.key) as number;
        return (
          <SliderRow
            key={fd.key}
            label={fd.label}
            text={shownText(fd, v)}
            value={fd.unit === '%' ? Math.round(v * 100) : v}
            min={fd.unit === '%' ? fd.min * 100 : fd.min}
            max={fd.unit === '%' ? fd.max * 100 : fd.max}
            step={fd.unit === '%' ? 1 : fd.step}
            field={`slideFilter.${fd.key}`}
            onChange={(x, key) => patch({ [fd.key]: fd.unit === '%' ? x / 100 : x }, key)}
          />
        );
      })}
      <div className={styles.sub}>Camadas</div>
      <div className={styles.row}>
        <span className={styles.label}>Tom:</span>
        <ColorField
          label="Cor do tom"
          value={tint?.color ?? null}
          onChange={(c) =>
            patch({ tint: { color: c, amount: tint?.amount || 0.3, ...(tint?.blend ? { blend: tint.blend } : {}) } })
          }
        />
        <Dropdown
          size="small"
          className={styles.drop}
          aria-label="Mistura do tom"
          disabled={!tint}
          value={BLENDS.find(([b]) => b === (tint?.blend ?? 'multiply'))?.[1] ?? ''}
          selectedOptions={[tint?.blend ?? 'multiply']}
          onOptionSelect={(_, d) => tint && patch({ tint: { ...tint, blend: d.optionValue as SlideFilterBlend } })}
        >
          {BLENDS.map(([b, l]) => (
            <Option key={b} value={b} text={l}>
              {l}
            </Option>
          ))}
        </Dropdown>
      </div>
      <SliderRow
        label="Força do tom"
        text={`${Math.round((tint?.amount ?? 0) * 100)}%`}
        value={Math.round((tint?.amount ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.tint"
        onChange={(v, key) =>
          patch(
            {
              tint:
                v <= 0
                  ? null
                  : { color: tint?.color ?? '#1C2E66', amount: v / 100, ...(tint?.blend ? { blend: tint.blend } : {}) },
            },
            key,
          )
        }
      />
      <div className={styles.row}>
        <span className={styles.label}>Vinheta:</span>
        <ColorField
          label="Cor da vinheta"
          value={vignette?.color ?? '#000000'}
          onChange={(c) => patch({ vignette: { ...(vignette ?? { amount: 0.5 }), color: c } })}
        />
      </div>
      <SliderRow
        label="Força da vinheta"
        text={`${Math.round((vignette?.amount ?? 0) * 100)}%`}
        value={Math.round((vignette?.amount ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.vignette"
        onChange={(v, key) => patch({ vignette: v <= 0 ? null : { ...(vignette ?? {}), amount: v / 100 } }, key)}
      />
      <SliderRow
        label="Tamanho livre"
        text={`${Math.round((vignette?.size ?? 0.5) * 100)}%`}
        value={Math.round((vignette?.size ?? 0.5) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.vignetteSize"
        disabled={!vignette}
        onChange={(v, key) => vignette && patch({ vignette: { ...vignette, size: v / 100 } }, key)}
      />
      <SliderRow
        label="Granulação"
        text={`${Math.round((grain?.amount ?? 0) * 100)}%`}
        value={Math.round((grain?.amount ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.grain"
        onChange={(v, key) => patch({ grain: v <= 0 ? null : { ...(grain ?? {}), amount: v / 100 } }, key)}
      />
      <Checkbox
        label="Granulação animada (para com 'reduzir movimento' e em celular fraco)"
        disabled={!grain}
        checked={!!grain?.animated}
        data-field="slideFilter.grainAnimated"
        onChange={(_, d) => grain && patch({ grain: { ...grain, animated: d.checked === true } })}
      />
      <SliderRow
        label="Linhas (VHS)"
        text={`${Math.round((scan?.amount ?? 0) * 100)}%`}
        value={Math.round((scan?.amount ?? 0) * 100)}
        min={0}
        max={100}
        step={1}
        field="slideFilter.scanlines"
        onChange={(v, key) => patch({ scanlines: v <= 0 ? null : { ...(scan ?? {}), amount: v / 100 } }, key)}
      />
      <div className={styles.buttons}>
        <Button size="small" data-field="slideFilter.applyToAll" onClick={() => void applyFilterToAll(env)}>
          Aplicar Filtro a Todos
        </Button>
        <Button
          size="small"
          disabled={!filters.some(Boolean)}
          data-field="slideFilter.reset"
          onClick={() => void removeSlideFilter(env)}
        >
          Remover Filtro
        </Button>
      </div>
      <span className={styles.note}>
        O filtro é deste slide (não passa para as falas vinculadas): para a cena inteira use "Aplicar a" ou "Aplicar a
        Todos".
      </span>
    </div>
  );
}

export const FORMAT_SECTIONS: readonly FormatSectionDef[] = [
  {
    id: 'slideFilter',
    order: 40,
    title: 'Filtro do Slide',
    tabs: ['fill'],
    placement: 'end',
    when: (ctx) =>
      ctx.background &&
      !ctx.slideId.startsWith('layout:') &&
      !ctx.doc.project.chapters.some((c) => c.hud?.slide === ctx.slideId),
    component: FilterSection,
  },
];
