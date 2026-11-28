/**
 * Efeitos Artísticos › **Filtro do Slide** (docs/EFEITOS_ARTISTICOS.md §3.1; IDs `slideFilter.*` — a tarefa do
 * editor põe os itens no grupo `slideFilter` da aba `artisticEffects`):
 *
 * - **Filtro do Slide ▾** (`slideFilter.gallery`): "Nenhum" + os 14 presets, cada um com a MINIATURA DO SLIDE ATUAL
 *   com aquele filtro (o render de verdade, modo `still`) e, ao passar o mouse, a prévia grande em cima — sem tocar
 *   no documento; o clique grava (uma entrada no Desfazer);
 * - **Intensidade** (`slideFilter.intensity`, 0–100 %); **Ajustes do Filtro…** (`slideFilter.options`, abre o
 *   Formatar Plano de Fundo na seção "Filtro do Slide"); **Incluir a Caixa de Fala** (`slideFilter.includeSpeech`,
 *   `scope: 'all'`); **Aplicar a Todos** (`slideFilter.applyToAll`); **Remover Filtro** (`slideFilter.reset`).
 *
 * Alvos: os slides selecionados na faixa (ou o atual), estendidos pelo alcance "Aplicar a" num slide vinculado.
 */
import { Button, Checkbox, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { ArrowRepeatAllRegular } from '@fluentui/react-icons/svg/arrow-repeat-all';
import { ChatRegular } from '@fluentui/react-icons/svg/chat';
import { ColorRegular } from '@fluentui/react-icons/svg/color';
import { EraserRegular } from '@fluentui/react-icons/svg/eraser';
import { OptionsRegular } from '@fluentui/react-icons/svg/options';
import type { Slide, SlideFilter, SlideFilterPresetId } from '@vnbobo/format';
import { useMemo, useState } from 'react';
import { useEditor, type EditorEnv } from '../app/env.tsx';
import type { IconComponent } from '../commands-ui/registry.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { DropButton, keepFocus, MenuTitle, parseNumber, PendingInput, useFormatStyles } from '../panes/format/ui.tsx';
import { openFormatPane } from '../panes/format/view.ts';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { SlideThumb } from '../thumbnails/SlideThumb.tsx';
import { applyFilterToAll, applySlideFilter, removeSlideFilter } from './actions.ts';
import { common, filterLabel, filterTargets, GALLERY, slideFilterOf, withFilter } from './model.ts';

const CELL_W = 68;
const PREVIEW_W = 352;

const useStyles = makeStyles({
  wrap: { width: `${PREVIEW_W + 8}px` },
  preview: {
    position: 'relative',
    overflow: 'hidden',
    margin: '4px',
    backgroundColor: '#000',
    outline: `1px solid ${tokens.colorNeutralStroke2}`,
  },
  caption: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2, padding: '2px 4px 4px' },
  grid: { display: 'grid', gridTemplateColumns: `repeat(5, ${CELL_W}px)`, gap: '4px', padding: '4px' },
  cell: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'stretch',
    minWidth: '0',
    height: 'auto',
    minHeight: '44px',
    padding: '2px',
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightRegular,
    lineHeight: '12px',
  },
  thumb: { position: 'relative', overflow: 'hidden', backgroundColor: '#000' },
  on: { backgroundColor: tokens.colorBrandBackground2, outline: `1px solid ${tokens.colorBrandStroke1}` },
  row: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200, height: '24px' },
  check: { height: '22px', fontSize: tokens.fontSizeBase200, '& label': { padding: '0 4px' } },
});

/** Slide atual (visto), os alvos e os filtros deles — reativo à seleção, ao documento e ao alcance. */
function useFilterState() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.view.ext['link']);
  const targets = filterTargets(doc, selection);
  const filters = targets.map((id) => slideFilterOf(doc, id));
  const current = selection.slide ? viewSlide(doc, selection.slide) : null;
  return { doc, targets, filters, current };
}

/** Miniatura do slide com um filtro (o render de verdade). */
function FilterThumb({
  env,
  slide,
  filter,
  width,
}: {
  env: EditorEnv;
  slide: Slide;
  filter: SlideFilter | null;
  width: number;
}) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const drawn = useMemo(() => withFilter(slide, filter), [slide, JSON.stringify(filter)]);
  if (!doc || !env.assets) return null;
  const stage = doc.project.stage;
  return (
    <div className={styles.thumb} style={{ width, height: Math.round((width * stage.h) / stage.w) }}>
      <SlideThumb slide={drawn} stage={stage} fonts={doc.project.fonts} width={width} />
    </div>
  );
}

const presetFilter = (id: SlideFilterPresetId | null, cur: SlideFilter | undefined): SlideFilter | null =>
  id === null ? null : { preset: id, ...(cur?.scope ? { scope: cur.scope } : {}) };

function GalleryControl({ env, size, iconOnly }: RibbonControlProps) {
  const styles = useStyles();
  const { targets, filters, current } = useFilterState();
  const shared = common(filters.map((f) => f?.preset ?? (f ? 'custom' : null)));
  const mixed = filters.length > 1 && shared === undefined;
  const cur = filters[0];
  return (
    <DropButton
      id="slideFilter.gallery"
      label="Filtro do Slide"
      tip={`Clima da cena inteira (memória, noite, terror…): ${mixed ? 'vários' : filterLabel(cur)}.`}
      icon={ColorRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!targets.length || !current}
      content={(close) => (
        <GalleryBody
          env={env}
          slide={current as Slide}
          cur={cur}
          active={mixed ? undefined : (cur?.preset ?? (cur ? 'custom' : null))}
          onPick={(id) => {
            close();
            if (id === null) removeSlideFilter(env);
            else applySlideFilter(env, { preset: id, label: 'Filtro do Slide' });
          }}
        />
      )}
    />
  );
}

function GalleryBody({
  env,
  slide,
  cur,
  active,
  onPick,
}: {
  env: EditorEnv;
  slide: Slide;
  cur: SlideFilter | undefined;
  active: string | null | undefined;
  onPick: (id: SlideFilterPresetId | null) => void;
}) {
  const styles = useStyles();
  const [hover, setHover] = useState<SlideFilterPresetId | null | undefined>(undefined);
  const shown = hover === undefined ? (cur ?? null) : presetFilter(hover, cur);
  const label = hover === undefined ? filterLabel(cur) : (GALLERY.find((g) => g.id === hover)?.label ?? '');
  const hint =
    hover === undefined ? 'Passe o mouse num filtro para ver a prévia.' : GALLERY.find((g) => g.id === hover)?.hint;
  return (
    <div className={styles.wrap} data-slide-filter-gallery="">
      <MenuTitle>Filtro do Slide</MenuTitle>
      <div className={styles.preview} data-slide-filter-preview={hover === undefined ? 'current' : (hover ?? 'none')}>
        <FilterThumb env={env} slide={slide} filter={shown} width={PREVIEW_W} />
      </div>
      <div className={styles.caption}>
        <b>{label}</b> — {hint}
      </div>
      <div className={styles.grid} onMouseLeave={() => setHover(undefined)}>
        {GALLERY.map((g) => (
          <Tooltip key={g.id ?? 'none'} content={g.hint} relationship="description" withArrow>
            <Button
              {...keepFocus}
              appearance="subtle"
              className={`${styles.cell} ${active === g.id ? styles.on : ''}`}
              aria-pressed={active === g.id}
              aria-label={g.label}
              data-slide-filter={g.id ?? 'none'}
              onMouseEnter={() => setHover(g.id)}
              onFocus={() => setHover(g.id)}
              onClick={() => onPick(g.id)}
            >
              <FilterThumb env={env} slide={slide} filter={presetFilter(g.id, cur)} width={CELL_W - 4} />
              <span>{g.label}</span>
            </Button>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

function IntensityControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { targets, filters } = useFilterState();
  const on = filters.filter((f): f is SlideFilter => !!f);
  const v = common(on.map((f) => f.intensity ?? 1));
  return (
    <Tooltip content="Força do filtro: 0 % = sem filtro, 100 % = pleno." relationship="description" withArrow>
      <span className={styles.row} data-control="slideFilter.intensity">
        <span>Intensidade:</span>
        <PendingInput
          env={env}
          label="Intensidade do filtro (%)"
          fieldKey="slideFilter.intensity"
          shown={v === undefined ? '' : `${Math.round(v * 100)} %`}
          parse={(t) => {
            const n = parseNumber(t, 0, 100);
            return n === null ? null : n / 100;
          }}
          disabled={!targets.length || !on.length}
          width={64}
          onCommit={(value, coalesceKey) =>
            applySlideFilter(env, { patch: { intensity: value }, label: 'Intensidade do Filtro' }, { coalesceKey })
          }
        />
      </span>
    </Tooltip>
  );
}

function IncludeSpeechControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { targets, filters } = useFilterState();
  const on = filters.filter((f): f is SlideFilter => !!f);
  const all = on.length > 0 && on.every((f) => f.scope === 'all');
  const some = on.some((f) => f.scope === 'all');
  return (
    <Tooltip
      content="Desligado (padrão): a caixa de fala e os botões ficam fora do filtro, sempre legíveis. Ligado: o slide inteiro."
      relationship="description"
      withArrow
    >
      <Checkbox
        className={styles.check}
        data-control="slideFilter.includeSpeech"
        disabled={!targets.length || !on.length}
        checked={all ? true : some ? 'mixed' : false}
        label="Incluir a Caixa de Fala"
        onChange={(_, d) =>
          applySlideFilter(env, {
            patch: { scope: d.checked === true ? 'all' : 'stage' },
            label: 'Incluir a Caixa de Fala no Filtro',
          })
        }
      />
    </Tooltip>
  );
}

/** Botão de comando da faixa (grande/pequeno/só ícone). */
function RibbonButton({
  id,
  label,
  tip,
  icon: Icon,
  size,
  iconOnly,
  disabled,
  onClick,
}: {
  id: string;
  label: string;
  tip: string;
  icon: IconComponent;
  size: 'large' | 'small';
  iconOnly?: boolean | undefined;
  disabled: boolean;
  onClick: () => void;
}) {
  const styles = useFormatStyles();
  const compact = !!iconOnly;
  return (
    <Tooltip content={tip} relationship="description" withArrow>
      <Button
        {...keepFocus}
        appearance="subtle"
        size="small"
        className={compact ? styles.iconOnly : size === 'large' ? styles.large : styles.small}
        disabledFocusable={disabled}
        aria-label={id === 'slideFilter.applyToAll' ? 'Aplicar o Filtro do Slide a Todos' : label}
        data-control={id}
        icon={<Icon {...(size === 'large' && !compact ? { className: styles.largeIcon } : {})} />}
        onClick={() => {
          if (!disabled) onClick();
        }}
      >
        {compact ? null : label}
      </Button>
    </Tooltip>
  );
}

function OptionsControl({ env, size, iconOnly }: RibbonControlProps) {
  const { current } = useFilterState();
  return (
    <RibbonButton
      id="slideFilter.options"
      label="Ajustes do Filtro…"
      tip="Brilho, contraste, saturação, sépia, desfoque, tom, vinheta, granulação e linhas — no painel Formatar Plano de Fundo."
      icon={OptionsRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!current}
      onClick={() => openFormatPane(env, { mode: 'background', tab: 'fill' })}
    />
  );
}

function ApplyToAllControl({ env, size, iconOnly }: RibbonControlProps) {
  const { current } = useFilterState();
  return (
    <RibbonButton
      id="slideFilter.applyToAll"
      label="Aplicar a Todos"
      tip='O filtro deste slide em todos os slides do alcance "Aplicar a" (numa fala vinculada) ou do capítulo.'
      icon={ArrowRepeatAllRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!current}
      onClick={() => void applyFilterToAll(env)}
    />
  );
}

function ResetControl({ env, size, iconOnly }: RibbonControlProps) {
  const { targets, filters } = useFilterState();
  return (
    <RibbonButton
      id="slideFilter.reset"
      label="Remover Filtro"
      tip="Tira o Filtro do Slide dos slides escolhidos."
      icon={EraserRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!targets.length || !filters.some(Boolean)}
      onClick={() => void removeSlideFilter(env)}
    />
  );
}

const KEYWORDS = [
  'filtro',
  'clima',
  'memoria',
  'flashback',
  'noite',
  'terror',
  'sepia',
  'preto e branco',
  'vhs',
  'sonho',
];

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'slideFilter.gallery',
    label: 'Filtro do Slide',
    kind: 'gallery',
    icon: ColorRegular,
    tip: 'Clima da cena inteira: Memória, Flashback, Noite, Terror, VHS…',
    keywords: KEYWORDS,
    component: GalleryControl,
  },
  { id: 'slideFilter.intensity', label: 'Intensidade', kind: 'spin', width: 150, component: IntensityControl },
  {
    id: 'slideFilter.options',
    label: 'Ajustes do Filtro…',
    kind: 'custom',
    icon: OptionsRegular,
    keywords: ['brilho', 'contraste', 'vinheta', 'granulacao', 'desfoque'],
    component: OptionsControl,
  },
  {
    id: 'slideFilter.includeSpeech',
    label: 'Incluir a Caixa de Fala',
    kind: 'check',
    icon: ChatRegular,
    width: 180,
    component: IncludeSpeechControl,
  },
  {
    id: 'slideFilter.applyToAll',
    label: 'Aplicar a Todos',
    kind: 'custom',
    icon: ArrowRepeatAllRegular,
    component: ApplyToAllControl,
  },
  { id: 'slideFilter.reset', label: 'Remover Filtro', kind: 'custom', icon: EraserRegular, component: ResetControl },
];
