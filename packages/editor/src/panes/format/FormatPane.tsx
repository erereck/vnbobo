/**
 * Painel **Formatar** (Formatar Forma / Imagem / Áudio / Plano de Fundo — docs/EDITOR.md §3.5; dono:
 * E08), como o do PowerPoint: guias com ícone no topo e seções recolhíveis.
 *
 * - **Preenchimento e Linha**: sem/sólido/gradiente/imagem/padrão com transparência; linha (cor,
 *   transparência, largura, traço, pontas, setas). Sem objeto selecionado (ou Design › Formatar Plano
 *   de Fundo): o FUNDO do slide, com "Aplicar a Todos".
 * - **Efeitos**: sombra, brilho, bordas suaves, reflexo (com os números do Office); 3D só leitura.
 * - **Tamanho e Propriedades**: altura/largura/rotação/posição na unidade da interface (cm),
 *   "Bloquear proporção", texto alternativo.
 * - **Imagem**: transparência, brilho/contraste, recolorir, cor transparente (conta-gotas), Definir
 *   como Plano de Fundo, Alterar/Redefinir Imagem.
 * - **Caixa de Texto**: alinhamento vertical, margens, quebra, autoajuste (os comandos do E09 que medem).
 * - **Áudio**: volume, iniciar, tocar entre slides, repetir, ocultar, Reproduzir em Segundo Plano.
 *
 * Campos digitados seguem o protocolo de EDIÇÃO PENDENTE (`PendingInput`); cada escolha = um comando.
 *
 * F5 (ponto de extensão — `ext.ts`): seções de outras tarefas nas guias (`pose.tsx` da V04 — Pose ▾ —
 * e `src/**\/*.format.tsx`), com o mesmo título e estilo, antes ou depois das seções da guia.
 */
import {
  Button,
  Checkbox,
  Dropdown,
  makeStyles,
  Option,
  Radio,
  RadioGroup,
  Slider,
  Tab,
  TabList,
  tokens,
} from '@fluentui/react-components';
import { ImageRegular } from '@fluentui/react-icons/svg/image';
import { MusicNote2Regular } from '@fluentui/react-icons/svg/music-note';
import { PaintBucketRegular } from '@fluentui/react-icons/svg/paint-bucket';
import { ResizeRegular } from '@fluentui/react-icons/svg/resize';
import { SparkleRegular } from '@fluentui/react-icons/svg/sparkle';
import { TextBoxSettingsRegular } from '@fluentui/react-icons/svg/text-box-settings';
import type {
  Color,
  ColorOp,
  Fill,
  GradientFill,
  ImageFill,
  Line,
  LineDashPreset,
  LineEnd,
  MediaObject,
  OuterShadow,
  PatternFill,
  TextBody,
} from '@vnbobo/format';
import { useMemo, useState, type ReactNode } from 'react';
import { useEditor, useEditorEnv, useUiRegistries } from '../../app/env.tsx';
import type { EditorEnv } from '../../app/env.tsx';
import { formatLength, parseLength, unitsOf } from '../../app/preferences.ts';
import { backgroundCandidate, setAltText, setBackground, setFill } from '../../doc/commands/format.ts';
import type { MediaStart } from '../../doc/commands/insert.ts';
import { mediaStartIn, setMediaOptions, setMediaStart } from '../../doc/commands/music.ts';
import { isFullyLoaded } from '../../doc/model.ts';
import { viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import { dispatchWithMedia, IMAGE_ACCEPT, pickFiles, readMediaFile } from '../../insert/files.ts';
import { musicExt, playPreview, stopPreview } from '../../music/state.ts';
import {
  applyColorOps,
  applyEffects,
  applyFill,
  applyLine,
  applyPictureTransparency,
  applyTextBox,
  applyTransform,
} from './apply.ts';
import {
  ARROW_PRESETS,
  common,
  effectsOf,
  fillOf,
  joinColorOps,
  LINE_DASHES,
  lineOf,
  paintTargets,
  RECOLOR_PRESETS,
  recolorIdOf,
  REFLECTION_PRESETS,
  rgbOf,
  selectedObjects,
  SHADOW_PRESETS,
  splitColorOps,
  transparencyOf,
  withTransparency,
} from './model.ts';
import { collectFormatSections, formatSectionsFor, type FormatSectionContext, type FormatSectionDef } from './ext.ts';
import { ColorField, numText, parseNumber, PendingInput, pickScreenColor } from './ui.tsx';
import { formatExt, setFormatExt, type FormatTab } from './view.ts';

/** Seções de outras tarefas (F5: `pose.tsx` da V04 e `src/**\/*.format.tsx`) — ausentes = nada muda. */
export const FORMAT_PANE_SECTIONS: readonly FormatSectionDef[] = collectFormatSections(
  import.meta.glob(['./pose.tsx', '../../**/*.format.tsx'], { eager: true }),
);

const useStyles = makeStyles({
  root: { display: 'flex', flexDirection: 'column', minHeight: '100%' },
  head: { padding: '6px 12px 0', fontSize: tokens.fontSizeBase300, fontWeight: tokens.fontWeightSemibold },
  tabs: { padding: '0 4px', borderBottom: `1px solid ${tokens.colorNeutralStroke2}` },
  body: { padding: '8px 12px 16px', display: 'flex', flexDirection: 'column', gap: '10px' },
  section: { display: 'flex', flexDirection: 'column', gap: '6px' },
  title: {
    fontWeight: tokens.fontWeightSemibold,
    fontSize: tokens.fontSizeBase300,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    paddingBottom: '2px',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    fontSize: tokens.fontSizeBase200,
  },
  label: { flexGrow: 1 },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  stops: { display: 'flex', flexDirection: 'column', gap: '4px' },
  slider: { width: '120px' },
  buttons: { display: 'flex', flexWrap: 'wrap', gap: '6px' },
  dropdown: { minWidth: '150px', width: '150px' },
});

// ---------------------------------------------------------------------------
// Peças
// ---------------------------------------------------------------------------

function Section({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.title}>{title}</div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      {children}
    </div>
  );
}

/** Número em unidades livres (pt, %, °) com edição pendente. */
function NumberField({
  label,
  fieldKey,
  value,
  suffix,
  min,
  max,
  onCommit,
  disabled,
}: {
  label: string;
  fieldKey: string;
  value: number | null;
  suffix: string;
  min?: number;
  max?: number;
  onCommit: (v: number, key: string) => void;
  disabled?: boolean;
}) {
  const env = useEditorEnv();
  return (
    <Row label={label}>
      <PendingInput
        env={env}
        label={label}
        fieldKey={fieldKey}
        shown={value === null ? '' : `${numText(value)} ${suffix}`.trim()}
        parse={(t) => parseNumber(t, min, max)}
        onCommit={onCommit}
        disabled={!!disabled || value === null}
      />
    </Row>
  );
}

/** Medida (cm da interface). */
function LengthField({
  label,
  fieldKey,
  value,
  onCommit,
}: {
  label: string;
  fieldKey: string;
  value: number | null;
  onCommit: (pt: number, key: string) => void;
}) {
  const env = useEditorEnv();
  const unit = useEditor((s) => unitsOf(s.view));
  return (
    <Row label={label}>
      <PendingInput
        env={env}
        label={label}
        fieldKey={fieldKey}
        shown={value === null ? '' : formatLength(value, unit)}
        parse={(t) => parseLength(t, unit)}
        onCommit={onCommit}
        disabled={value === null}
      />
    </Row>
  );
}

/** Controle deslizante de 0..100 % (coalesce enquanto arrasta). */
function PercentSlider({
  label,
  fieldKey,
  value,
  onChange,
  min = 0,
  max = 100,
}: {
  label: string;
  fieldKey: string;
  value: number | null;
  onChange: (v: number, key: string) => void;
  min?: number;
  max?: number;
}) {
  const styles = useStyles();
  return (
    <Row label={`${label}: ${value === null ? '—' : `${Math.round(value)}%`}`}>
      <Slider
        className={styles.slider}
        size="small"
        min={min}
        max={max}
        step={1}
        aria-label={label}
        data-field={fieldKey}
        disabled={value === null}
        value={value ?? min}
        onChange={(_, d) => onChange(d.value, `format:${fieldKey}`)}
      />
    </Row>
  );
}

// ---------------------------------------------------------------------------
// Preenchimento
// ---------------------------------------------------------------------------

type FillKind = Fill['type'];

const FILL_KINDS: readonly [FillKind, string][] = [
  ['none', 'Sem preenchimento'],
  ['solid', 'Preenchimento sólido'],
  ['gradient', 'Preenchimento gradiente'],
  ['image', 'Preenchimento com imagem'],
  ['pattern', 'Preenchimento padrão'],
];

const PATTERNS: readonly [string, string][] = [
  ['pct10', '10%'],
  ['pct25', '25%'],
  ['pct50', '50%'],
  ['pct75', '75%'],
  ['horz', 'Horizontal'],
  ['vert', 'Vertical'],
  ['ltHorz', 'Horizontal Clara'],
  ['ltVert', 'Vertical Clara'],
  ['dnDiag', 'Diagonal para Baixo'],
  ['upDiag', 'Diagonal para Cima'],
  ['cross', 'Grade'],
  ['diagCross', 'Grade Diagonal'],
  ['smGrid', 'Grade Pequena'],
  ['dotGrid', 'Grade Pontilhada'],
];

/** Valor inicial ao trocar o TIPO de preenchimento (a partir da cor atual, como o PowerPoint). */
function startFill(kind: FillKind, base: Fill | 'mixed' | undefined): Fill {
  const color =
    base && base !== 'mixed'
      ? base.type === 'solid'
        ? base.color
        : base.type === 'gradient'
          ? base.stops[0]?.color
          : null
      : null;
  const c = rgbOf(color ?? '#4472C4');
  switch (kind) {
    case 'none':
      return { type: 'none' };
    case 'solid':
      return { type: 'solid', color: c };
    case 'gradient':
      return {
        type: 'gradient',
        kind: 'linear',
        angle: 90,
        stops: [
          { pos: 0, color: '#FFFFFF' },
          { pos: 1, color: c },
        ],
      };
    case 'pattern':
      return { type: 'pattern', preset: 'pct50', fg: c, bg: '#FFFFFF' };
    case 'image':
      return base && base !== 'mixed' && base.type === 'image' ? base : { type: 'none' };
  }
}

function FillSection({ value, background }: { value: Fill | 'mixed' | undefined; background: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const kind = value && value !== 'mixed' ? value.type : null;
  // No modo Plano de Fundo o alvo é SEMPRE o fundo do slide, mesmo com objetos selecionados.
  const set = (fill: Fill, key?: string): void =>
    void applyFill(env, fill, key ? { coalesceKey: key, background } : { background });
  const pickImage = (): void => {
    void pickFiles(IMAGE_ACCEPT).then(async ([file]) => {
      if (!file) return;
      try {
        const m = await readMediaFile(file, 'image');
        const fill: ImageFill = { type: 'image', image: { asset: m.id }, mode: 'stretch' };
        const s = env.store.getState();
        const slide = s.selection.slide;
        if (!slide) return;
        const asset = { id: m.id, entry: m.entry };
        if (!background && s.selection.objects.length) {
          dispatchWithMedia(env, [m], setFill, { slide, ids: [...s.selection.objects], fill, asset });
        } else dispatchWithMedia(env, [m], setBackground, { slides: [slide], fill, asset });
      } catch (e) {
        env.store.getState().notify('error', (e as Error).message);
      }
    });
  };
  return (
    <Section title={background ? 'Preenchimento do Plano de Fundo' : 'Preenchimento'}>
      <RadioGroup
        value={kind ?? ''}
        aria-label="Tipo de preenchimento"
        onChange={(_, d) => {
          const k = d.value as FillKind;
          if (k === 'image') pickImage();
          else set(startFill(k, value));
        }}
      >
        {FILL_KINDS.map(([k, label]) => (
          <Radio key={k} value={k} label={label} data-fill-kind={k} />
        ))}
      </RadioGroup>
      {value && value !== 'mixed' && value.type === 'solid' ? (
        <>
          <Row label="Cor">
            <ColorField
              label="Cor do preenchimento"
              value={value.color}
              onChange={(c) => set({ type: 'solid', color: withTransparency(c, transparencyOf(value.color)) })}
            />
          </Row>
          <PercentSlider
            label="Transparência"
            fieldKey="fill-transparency"
            value={transparencyOf(value.color) * 100}
            onChange={(v, key) => set({ type: 'solid', color: withTransparency(value.color, v / 100) }, key)}
          />
        </>
      ) : null}
      {value && value !== 'mixed' && value.type === 'gradient' ? <GradientEditor value={value} set={set} /> : null}
      {value && value !== 'mixed' && value.type === 'pattern' ? <PatternEditor value={value} set={set} /> : null}
      {value && value !== 'mixed' && value.type === 'image' ? (
        <>
          <div className={styles.buttons}>
            <Button size="small" onClick={pickImage}>
              Inserir imagem…
            </Button>
          </div>
          <PercentSlider
            label="Transparência"
            fieldKey="fill-image-transparency"
            value={Math.round((1 - (value.image.alpha ?? 1)) * 100)}
            onChange={(v, key) => {
              const a = 1 - v / 100;
              const image = { ...value.image };
              if (a >= 1) delete image.alpha;
              else image.alpha = Math.round(a * 100) / 100;
              set({ ...value, image }, key);
            }}
          />
          <Checkbox
            label="Colocar a imagem lado a lado como textura"
            checked={value.mode === 'tile'}
            onChange={(_, d) => {
              if (d.checked === true) {
                const e = env.store.getState().doc?.project.assets[value.image.asset];
                const w = ((e?.w ?? 96) * 72) / (e?.dpi?.x || 96);
                const h = ((e?.h ?? 96) * 72) / (e?.dpi?.y || 96);
                set({ ...value, mode: 'tile', tile: { w, h, offsetX: 0, offsetY: 0 } });
              } else {
                const { tile: _t, ...rest } = value;
                void _t;
                set({ ...rest, mode: 'stretch' });
              }
            }}
          />
        </>
      ) : null}
      {value === 'mixed' ? (
        <span className={styles.hint}>Os objetos selecionados têm preenchimentos diferentes.</span>
      ) : null}
      {background ? <BackgroundActions /> : null}
    </Section>
  );
}

function GradientEditor({ value, set }: { value: GradientFill; set: (f: Fill, key?: string) => void }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const kinds: [GradientFill['kind'], string][] = [
    ['linear', 'Linear'],
    ['radial', 'Radial'],
    ['rect', 'Retangular'],
    ['shape', 'Caminho'],
  ];
  const setStops = (stops: GradientFill['stops'], key?: string): void => set({ ...value, stops }, key);
  return (
    <>
      <Row label="Tipo">
        <Dropdown
          className={styles.dropdown}
          size="small"
          aria-label="Tipo de gradiente"
          value={kinds.find(([k]) => k === value.kind)?.[1] ?? ''}
          selectedOptions={[value.kind]}
          onOptionSelect={(_, d) => d.optionValue && set({ ...value, kind: d.optionValue as GradientFill['kind'] })}
        >
          {kinds.map(([k, l]) => (
            <Option key={k} value={k}>
              {l}
            </Option>
          ))}
        </Dropdown>
      </Row>
      {value.kind === 'linear' ? (
        <NumberField
          label="Ângulo"
          fieldKey="gradient-angle"
          value={value.angle ?? 0}
          suffix="°"
          min={0}
          max={359.9}
          onCommit={(v, key) => set({ ...value, angle: v }, key)}
        />
      ) : null}
      <div className={styles.stops}>
        {value.stops.map((s, i) => (
          <div key={i} className={styles.row}>
            <span className={styles.label}>Parada {i + 1}</span>
            <ColorField
              label={`Cor da parada ${i + 1}`}
              value={s.color}
              onChange={(c) =>
                setStops(
                  value.stops.map((x, k) =>
                    k === i ? { ...x, color: withTransparency(c, transparencyOf(x.color)) } : x,
                  ),
                )
              }
            />
            <PendingInput
              env={env}
              label={`Posição da parada ${i + 1}`}
              fieldKey={`stop-${i}-pos`}
              shown={`${Math.round(s.pos * 100)}%`}
              width={56}
              parse={(t) => parseNumber(t, 0, 100)}
              onCommit={(v, key) =>
                setStops(
                  value.stops
                    .map((x, k) => (k === i ? { ...x, pos: Math.round(v) / 100 } : x))
                    .sort((a, b) => a.pos - b.pos),
                  key,
                )
              }
            />
            <Button
              size="small"
              appearance="subtle"
              aria-label={`Remover parada ${i + 1}`}
              disabled={value.stops.length <= 2}
              onClick={() => setStops(value.stops.filter((_, k) => k !== i))}
            >
              ✕
            </Button>
          </div>
        ))}
        <Button
          size="small"
          onClick={() => {
            const last = value.stops[value.stops.length - 1];
            const prev = value.stops[value.stops.length - 2];
            const pos = prev && last ? (prev.pos + last.pos) / 2 : 0.5;
            setStops([...value.stops, { pos, color: last?.color ?? '#FFFFFF' }].sort((a, b) => a.pos - b.pos));
          }}
        >
          Adicionar parada de gradiente
        </Button>
      </div>
    </>
  );
}

function PatternEditor({ value, set }: { value: PatternFill; set: (f: Fill) => void }) {
  const styles = useStyles();
  return (
    <>
      <Row label="Padrão">
        <Dropdown
          className={styles.dropdown}
          size="small"
          aria-label="Padrão"
          value={PATTERNS.find(([k]) => k === value.preset)?.[1] ?? value.preset}
          selectedOptions={[value.preset]}
          onOptionSelect={(_, d) => d.optionValue && set({ ...value, preset: d.optionValue })}
        >
          {PATTERNS.map(([k, l]) => (
            <Option key={k} value={k}>
              {l}
            </Option>
          ))}
        </Dropdown>
      </Row>
      <Row label="Cor do primeiro plano">
        <ColorField label="Cor do primeiro plano" value={value.fg} onChange={(c) => set({ ...value, fg: c })} />
      </Row>
      <Row label="Cor do plano de fundo">
        <ColorField label="Cor do plano de fundo" value={value.bg} onChange={(c) => set({ ...value, bg: c })} />
      </Row>
    </>
  );
}

/** "Aplicar a Todos" (todos os slides do projeto, uma entrada). */
function BackgroundActions() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const loaded = !!doc && isFullyLoaded(doc);
  return (
    <div className={styles.buttons}>
      <Button
        size="small"
        disabled={!loaded || !slide}
        title={loaded ? undefined : 'Espere o projeto terminar de carregar.'}
        onClick={() => {
          const s = env.store.getState();
          const fill = slide ? s.doc?.slides[slide]?.background : undefined;
          if (!fill) return;
          if (s.dispatch(setBackground, { all: true, fill })) {
            s.notify(
              'info',
              `Plano de fundo aplicado a todos os ${Object.keys(s.doc?.slides ?? {}).length} slides (Ctrl+Z desfaz).`,
            );
          }
        }}
      >
        Aplicar a Todos
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Linha
// ---------------------------------------------------------------------------

const END_TYPES: readonly [LineEnd['type'], string][] = [
  ['none', 'Nenhuma'],
  ['triangle', 'Seta'],
  ['arrow', 'Seta Aberta'],
  ['stealth', 'Seta Furtiva'],
  ['diamond', 'Losango'],
  ['oval', 'Oval'],
];

function LineSection({ value }: { value: Line | null | 'mixed' | undefined }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const line = value && value !== 'mixed' ? value : null;
  const color = line?.fill.type === 'solid' ? line.fill.color : null;
  const dash = line ? (typeof line.dash === 'string' ? line.dash : 'solid') : 'solid';
  const endSelect = (which: 'head' | 'tail', label: string) => (
    <Row label={label}>
      <Dropdown
        className={styles.dropdown}
        size="small"
        aria-label={label}
        disabled={!line}
        value={END_TYPES.find(([k]) => k === (line?.[which]?.type ?? 'none'))?.[1] ?? ''}
        selectedOptions={[line?.[which]?.type ?? 'none']}
        onOptionSelect={(_, d) => {
          const t = d.optionValue as LineEnd['type'];
          if (t === 'none') applyLine(env, {}, [which]);
          else applyLine(env, { [which]: { type: t } });
        }}
      >
        {END_TYPES.map(([k, l]) => (
          <Option key={k} value={k}>
            {l}
          </Option>
        ))}
      </Dropdown>
    </Row>
  );
  return (
    <Section title="Linha">
      <RadioGroup
        value={value === 'mixed' ? '' : line ? 'solid' : 'none'}
        aria-label="Tipo de linha"
        onChange={(_, d) => applyLine(env, d.value === 'none' ? null : {})}
      >
        <Radio value="none" label="Sem linha" data-line-kind="none" />
        <Radio value="solid" label="Linha sólida" data-line-kind="solid" />
      </RadioGroup>
      {line ? (
        <>
          <Row label="Cor">
            <ColorField
              label="Cor da linha"
              value={color}
              onChange={(c) =>
                applyLine(env, {
                  fill: { type: 'solid', color: withTransparency(c, color ? transparencyOf(color) : 0) },
                })
              }
            />
          </Row>
          {color ? (
            <PercentSlider
              label="Transparência"
              fieldKey="line-transparency"
              value={transparencyOf(color) * 100}
              onChange={(v, key) =>
                applyLine(env, { fill: { type: 'solid', color: withTransparency(color, v / 100) } }, undefined, {
                  coalesceKey: key,
                })
              }
            />
          ) : null}
          <NumberField
            label="Largura"
            fieldKey="line-width"
            value={line.width}
            suffix="pt"
            min={0}
            max={1584}
            onCommit={(v, key) => applyLine(env, { width: v }, undefined, { coalesceKey: key })}
          />
          <Row label="Tipo de traço">
            <Dropdown
              className={styles.dropdown}
              size="small"
              aria-label="Tipo de traço"
              value={LINE_DASHES.find(([k]) => k === dash)?.[1] ?? 'Personalizado'}
              selectedOptions={[dash]}
              onOptionSelect={(_, d) => {
                const v = d.optionValue as LineDashPreset;
                if (v === 'solid') applyLine(env, {}, ['dash']);
                else applyLine(env, { dash: v });
              }}
            >
              {LINE_DASHES.map(([k, l]) => (
                <Option key={k} value={k}>
                  {l}
                </Option>
              ))}
            </Dropdown>
          </Row>
          <Row label="Tipo de ponta">
            <Dropdown
              className={styles.dropdown}
              size="small"
              aria-label="Tipo de ponta"
              value={{ flat: 'Plana', round: 'Redonda', square: 'Quadrada' }[line.cap ?? 'flat']}
              selectedOptions={[line.cap ?? 'flat']}
              onOptionSelect={(_, d) => {
                const v = d.optionValue as NonNullable<Line['cap']>;
                if (v === 'flat') applyLine(env, {}, ['cap']);
                else applyLine(env, { cap: v });
              }}
            >
              <Option value="flat">Plana</Option>
              <Option value="round">Redonda</Option>
              <Option value="square">Quadrada</Option>
            </Dropdown>
          </Row>
          {endSelect('head', 'Tipo de seta inicial')}
          {endSelect('tail', 'Tipo de seta final')}
          <div className={styles.buttons}>
            {ARROW_PRESETS.slice(0, 4).map((a) => (
              <Button
                key={a.id}
                size="small"
                onClick={() => {
                  const set = { ...(a.head ? { head: a.head } : {}), ...(a.tail ? { tail: a.tail } : {}) };
                  applyLine(
                    env,
                    set,
                    (['head', 'tail'] as const).filter((k) => !a[k]),
                  );
                }}
              >
                {a.label}
              </Button>
            ))}
          </div>
        </>
      ) : null}
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Efeitos
// ---------------------------------------------------------------------------

function EffectsTab({ targets }: { targets: ReadonlyObject[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const eff = common(targets, effectsOf);
  const cur = eff && eff !== 'mixed' ? eff : {};
  const shadow = cur.outerShadow;
  const setShadow = (patch: Partial<OuterShadow>, key?: string): void => {
    if (!shadow) return;
    applyEffects(env, { outerShadow: { ...shadow, ...patch } }, [], key ? { coalesceKey: key } : undefined);
  };
  const shadowId =
    SHADOW_PRESETS.find((p) => JSON.stringify(p.shadow) === JSON.stringify(shadow))?.id ?? (shadow ? 'custom' : 'none');
  const reflectionId =
    REFLECTION_PRESETS.find((p) => JSON.stringify(p.reflection) === JSON.stringify(cur.reflection))?.id ??
    (cur.reflection ? 'custom' : 'none');
  const raw3d = targets.some(
    (o) => !!o.origin?.raw && Object.keys(o.origin.raw).some((k) => /sp3d|scene3d|bevel/i.test(k)),
  );
  return (
    <>
      <Section title="Sombra">
        <Row label="Predefinições">
          <Dropdown
            className={styles.dropdown}
            size="small"
            aria-label="Sombra"
            value={
              shadowId === 'none'
                ? 'Sem Sombra'
                : (SHADOW_PRESETS.find((p) => p.id === shadowId)?.label ?? 'Personalizada')
            }
            selectedOptions={[shadowId]}
            onOptionSelect={(_, d) => {
              const p = SHADOW_PRESETS.find((x) => x.id === d.optionValue);
              if (d.optionValue === 'none') applyEffects(env, {}, ['outerShadow']);
              else if (p) applyEffects(env, { outerShadow: p.shadow });
            }}
          >
            <Option value="none">Sem Sombra</Option>
            {SHADOW_PRESETS.map((p) => (
              <Option key={p.id} value={p.id}>
                {p.label}
              </Option>
            ))}
          </Dropdown>
        </Row>
        {shadow ? (
          <>
            <Row label="Cor">
              <ColorField
                label="Cor da sombra"
                value={shadow.color}
                onChange={(c) => setShadow({ color: withTransparency(c, transparencyOf(shadow.color)) })}
              />
            </Row>
            <PercentSlider
              label="Transparência"
              fieldKey="shadow-transparency"
              value={transparencyOf(shadow.color) * 100}
              onChange={(v, key) => setShadow({ color: withTransparency(shadow.color, v / 100) }, key)}
            />
            <NumberField
              label="Desfoque"
              fieldKey="shadow-blur"
              value={shadow.blur}
              suffix="pt"
              min={0}
              max={100}
              onCommit={(v, key) => setShadow({ blur: v }, key)}
            />
            <NumberField
              label="Ângulo"
              fieldKey="shadow-dir"
              value={shadow.dir}
              suffix="°"
              min={0}
              max={359.9}
              onCommit={(v, key) => setShadow({ dir: v }, key)}
            />
            <NumberField
              label="Distância"
              fieldKey="shadow-dist"
              value={shadow.dist}
              suffix="pt"
              min={0}
              max={200}
              onCommit={(v, key) => setShadow({ dist: v }, key)}
            />
          </>
        ) : null}
      </Section>
      <Section title="Brilho">
        <NumberField
          label="Tamanho"
          fieldKey="glow-radius"
          value={cur.glow?.radius ?? 0}
          suffix="pt"
          min={0}
          max={150}
          onCommit={(v, key) => {
            if (v <= 0) applyEffects(env, {}, ['glow'], { coalesceKey: key });
            else
              applyEffects(env, { glow: { color: cur.glow?.color ?? '#4472C499', radius: v } }, [], {
                coalesceKey: key,
              });
          }}
        />
        {cur.glow ? (
          <>
            <Row label="Cor">
              <ColorField
                label="Cor do brilho"
                value={cur.glow.color}
                onChange={(c) =>
                  applyEffects(env, {
                    glow: { ...cur.glow!, color: withTransparency(c, transparencyOf(cur.glow!.color)) },
                  })
                }
              />
            </Row>
            <PercentSlider
              label="Transparência"
              fieldKey="glow-transparency"
              value={transparencyOf(cur.glow.color) * 100}
              onChange={(v, key) =>
                applyEffects(env, { glow: { ...cur.glow!, color: withTransparency(cur.glow!.color, v / 100) } }, [], {
                  coalesceKey: key,
                })
              }
            />
          </>
        ) : null}
      </Section>
      <Section title="Bordas Suaves">
        <NumberField
          label="Tamanho"
          fieldKey="soft-radius"
          value={cur.softEdge?.radius ?? 0}
          suffix="pt"
          min={0}
          max={100}
          onCommit={(v, key) => {
            if (v <= 0) applyEffects(env, {}, ['softEdge'], { coalesceKey: key });
            else applyEffects(env, { softEdge: { radius: v } }, [], { coalesceKey: key });
          }}
        />
      </Section>
      <Section title="Reflexo">
        <Row label="Predefinições">
          <Dropdown
            className={styles.dropdown}
            size="small"
            aria-label="Reflexo"
            value={
              reflectionId === 'none'
                ? 'Sem Reflexo'
                : (REFLECTION_PRESETS.find((p) => p.id === reflectionId)?.label ?? 'Personalizado')
            }
            selectedOptions={[reflectionId]}
            onOptionSelect={(_, d) => {
              const p = REFLECTION_PRESETS.find((x) => x.id === d.optionValue);
              if (d.optionValue === 'none') applyEffects(env, {}, ['reflection']);
              else if (p) applyEffects(env, { reflection: p.reflection });
            }}
          >
            <Option value="none">Sem Reflexo</Option>
            {REFLECTION_PRESETS.map((p) => (
              <Option key={p.id} value={p.id}>
                {p.label}
              </Option>
            ))}
          </Dropdown>
        </Row>
        {cur.reflection ? (
          <NumberField
            label="Distância"
            fieldKey="reflection-dist"
            value={cur.reflection.dist}
            suffix="pt"
            min={0}
            max={100}
            onCommit={(v, key) =>
              applyEffects(env, { reflection: { ...cur.reflection!, dist: v } }, [], { coalesceKey: key })
            }
          />
        ) : null}
      </Section>
      <Section title="Formatação 3D">
        <span className={styles.hint}>
          {cur.scene3d
            ? `Câmera 3D importada (${cur.scene3d.camera}; X ${numText(cur.scene3d.lat)}°, Y ${numText(cur.scene3d.lon)}°, Z ${numText(cur.scene3d.rev)}°) — somente leitura.`
            : raw3d
              ? 'Extrusão/bisel do PowerPoint guardados do original — somente leitura (o jogo mostra a forma plana ou a imagem pronta).'
              : 'Sem 3D. O editor não cria efeitos 3D (somente leitura dos importados).'}
        </span>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Tamanho e Propriedades
// ---------------------------------------------------------------------------

function SizeTab({ objects }: { objects: ReadonlyObject[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const [lock, setLock] = useState(() => objects.some((o) => o.kind === 'image'));
  const h = common(objects, (o) => o.h);
  const w = common(objects, (o) => o.w);
  const rot = common(objects, (o) => o.rot ?? 0);
  const x = common(objects, (o) => o.x);
  const y = common(objects, (o) => o.y);
  const only = objects.length === 1 ? objects[0] : null;
  const n = (v: number | 'mixed' | undefined): number | null => (typeof v === 'number' ? v : null);
  return (
    <>
      <Section title="Tamanho">
        <LengthField
          label="Altura"
          fieldKey="height"
          value={n(h)}
          onCommit={(v, key) => applyTransform(env, { h: v }, lock, { coalesceKey: key })}
        />
        <LengthField
          label="Largura"
          fieldKey="width"
          value={n(w)}
          onCommit={(v, key) => applyTransform(env, { w: v }, lock, { coalesceKey: key })}
        />
        <NumberField
          label="Girar"
          fieldKey="rotation"
          value={n(rot)}
          suffix="°"
          min={-3600}
          max={3600}
          onCommit={(v, key) => applyTransform(env, { rot: v }, false, { coalesceKey: key })}
        />
        <Checkbox label="Bloquear proporção" checked={lock} onChange={(_, d) => setLock(d.checked === true)} />
      </Section>
      <Section title="Posição">
        <LengthField
          label="Posição Horizontal"
          fieldKey="x"
          value={n(x)}
          onCommit={(v, key) => applyTransform(env, { x: v }, false, { coalesceKey: key })}
        />
        <LengthField
          label="Posição Vertical"
          fieldKey="y"
          value={n(y)}
          onCommit={(v, key) => applyTransform(env, { y: v }, false, { coalesceKey: key })}
        />
        <span className={styles.hint}>
          Do canto superior esquerdo do slide (dentro de um grupo: do canto do grupo).
        </span>
      </Section>
      <Section title="Texto Alternativo">
        {only ? (
          <PendingInput
            env={env}
            label="Texto alternativo"
            fieldKey="alt"
            shown={only.alt ?? ''}
            multiline
            parse={(t) => t}
            onCommit={(alt, key) => {
              const slide = env.store.getState().selection.slide;
              if (slide) env.store.getState().dispatch(setAltText, { slide, id: only.id, alt }, { coalesceKey: key });
            }}
          />
        ) : (
          <span className={styles.hint}>Selecione um objeto só.</span>
        )}
        <span className={styles.hint}>Descreve o objeto para quem usa leitor de tela.</span>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Imagem
// ---------------------------------------------------------------------------

function PictureTab({ images }: { images: ReadonlyObject[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const commands = useUiRegistries()?.commands;
  const first = images[0];
  const ops = first?.kind === 'image' ? (first.image.colorOps ?? []) : [];
  const parts = splitColorOps(ops);
  const alpha = first?.kind === 'image' ? (first.image.alpha ?? 1) : 1;
  const recolor = recolorIdOf(ops);
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const canBackground =
    !!doc && !!slide && images.length === 1 && !!first && backgroundCandidate(doc, slide, first.id).ok;
  const setLum = (bright: number, contrast: number, key: string): void => {
    applyColorOps(
      env,
      (o) => {
        const p = splitColorOps(o);
        p.lum = bright || contrast ? { op: 'lum', bright, contrast } : null;
        return joinColorOps(p);
      },
      'Correções',
      { coalesceKey: key },
    );
  };
  const setTransparent = (c: Color | null): void => {
    applyColorOps(
      env,
      (o) =>
        joinColorOps({
          ...splitColorOps(o),
          transparent: c ? ({ op: 'clrChange', from: rgbOf(c), to: `${rgbOf(c)}00` } as const) : null,
        }),
      'Definir Cor Transparente',
    );
  };
  return (
    <>
      <Section title="Transparência da Imagem">
        <PercentSlider
          label="Transparência"
          fieldKey="picture-transparency"
          value={Math.round((1 - alpha) * 100)}
          onChange={(v, key) => applyPictureTransparency(env, v / 100, { coalesceKey: key })}
        />
      </Section>
      <Section title="Correções de Imagem">
        <PercentSlider
          label="Brilho"
          fieldKey="picture-bright"
          min={-100}
          max={100}
          value={Math.round((parts.lum?.bright ?? 0) * 100)}
          onChange={(v, key) => setLum(v / 100, parts.lum?.contrast ?? 0, key)}
        />
        <PercentSlider
          label="Contraste"
          fieldKey="picture-contrast"
          min={-100}
          max={100}
          value={Math.round((parts.lum?.contrast ?? 0) * 100)}
          onChange={(v, key) => setLum(parts.lum?.bright ?? 0, v / 100, key)}
        />
        <div className={styles.buttons}>
          <Button size="small" onClick={() => setLum(0, 0, 'format:picture-reset-lum')}>
            Redefinir correções
          </Button>
        </div>
      </Section>
      <Section title="Cor da Imagem">
        <Row label="Recolorir">
          <Dropdown
            className={styles.dropdown}
            size="small"
            aria-label="Recolorir"
            value={RECOLOR_PRESETS.find((p) => p.id === recolor)?.label ?? 'Personalizado'}
            selectedOptions={[recolor]}
            onOptionSelect={(_, d) => {
              const p = RECOLOR_PRESETS.find((x) => x.id === d.optionValue);
              if (p)
                applyColorOps(
                  env,
                  (o) => joinColorOps({ ...splitColorOps(o), color: p.ops as ColorOp[] }),
                  'Recolorir',
                );
            }}
          >
            {RECOLOR_PRESETS.map((p) => (
              <Option key={p.id} value={p.id}>
                {p.label}
              </Option>
            ))}
          </Dropdown>
        </Row>
        <Row label="Cor transparente">
          <ColorField label="Cor transparente" value={parts.transparent?.from ?? null} onChange={setTransparent} />
          <Button
            size="small"
            aria-label="Conta-gotas"
            title="Clique num ponto da imagem na tela (conta-gotas do navegador)"
            onClick={() => void pickScreenColor().then((c) => c && setTransparent(c))}
          >
            Conta-gotas
          </Button>
          <Button size="small" disabled={!parts.transparent} onClick={() => setTransparent(null)}>
            Tirar
          </Button>
        </Row>
        <span className={styles.hint}>
          Numa imagem grande, a cor nova pode levar um instante para aparecer no slide (a imagem é recalculada).
        </span>
      </Section>
      <Section title="Imagem">
        <div className={styles.buttons}>
          <Button size="small" disabled={!canBackground} onClick={() => commands?.run('picture.setAsBackground', env)}>
            Definir como Plano de Fundo
          </Button>
          <Button size="small" disabled={images.length !== 1} onClick={() => commands?.run('picture.change', env)}>
            Alterar Imagem…
          </Button>
          <Button size="small" onClick={() => commands?.run('picture.reset', env)}>
            Redefinir Imagem
          </Button>
        </div>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Caixa de Texto
// ---------------------------------------------------------------------------

const ANCHOR_LABELS: Record<TextBody['anchor'], string> = {
  t: 'Superior',
  ctr: 'Meio',
  b: 'Inferior',
  just: 'Justificado',
  dist: 'Distribuído',
};

function TextBoxTab({ shapes }: { shapes: ReadonlyObject[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const commands = useUiRegistries()?.commands;
  const bodies = shapes.filter((o): boolean => o.kind === 'shape' && !!o.text);
  const text = (o: ReadonlyObject): TextBody | undefined =>
    o.kind === 'shape' ? (o.text as TextBody | undefined) : undefined;
  const anchor = common(bodies, (o) => text(o)?.anchor);
  const wrap = common(bodies, (o) => text(o)?.wrap);
  const autofit = common(bodies, (o) => text(o)?.autofit);
  const inset = (k: 'l' | 't' | 'r' | 'b') => {
    const v = common(bodies, (o) => text(o)?.insets[k]);
    return typeof v === 'number' ? v : null;
  };
  if (!bodies.length) return <span className={styles.hint}>Selecione uma forma com texto.</span>;
  return (
    <>
      <Section title="Caixa de Texto">
        <Row label="Alinhamento vertical">
          <Dropdown
            className={styles.dropdown}
            size="small"
            aria-label="Alinhamento vertical"
            value={anchor && anchor !== 'mixed' ? ANCHOR_LABELS[anchor] : ''}
            selectedOptions={anchor && anchor !== 'mixed' ? [anchor] : []}
            onOptionSelect={(_, d) => applyTextBox(env, { anchor: d.optionValue as TextBody['anchor'] })}
          >
            <Option value="t">Superior</Option>
            <Option value="ctr">Meio</Option>
            <Option value="b">Inferior</Option>
          </Dropdown>
        </Row>
        <RadioGroup
          value={typeof autofit === 'string' ? autofit : ''}
          aria-label="Autoajuste"
          onChange={(_, d) => {
            const id =
              d.value === 'normal'
                ? 'text.autofitShrink'
                : d.value === 'shape'
                  ? 'text.autofitShape'
                  : 'text.autofitNone';
            commands?.run(id, env);
          }}
        >
          <Radio value="none" label="Não Ajustar Automaticamente" />
          <Radio value="normal" label="Reduzir o texto quando houver excesso" />
          <Radio value="shape" label="Redimensionar forma para ajustar o texto" />
        </RadioGroup>
        {(['l', 'r', 't', 'b'] as const).map((k) => (
          <LengthField
            key={k}
            label={{ l: 'Margem esquerda', r: 'Margem direita', t: 'Margem superior', b: 'Margem inferior' }[k]}
            fieldKey={`inset-${k}`}
            value={inset(k)}
            onCommit={(v, key) => applyTextBox(env, { insets: { [k]: v } }, { coalesceKey: key })}
          />
        ))}
        <Checkbox
          label="Quebrar texto automaticamente na forma"
          checked={wrap === 'mixed' ? 'mixed' : wrap === true}
          onChange={(_, d) => applyTextBox(env, { wrap: d.checked === true })}
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// Áudio
// ---------------------------------------------------------------------------

function AudioTab({ media }: { media: MediaObject }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const commands = useUiRegistries()?.commands;
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const playing = useEditor((s) => musicExt(s.view).playing);
  const start = doc && slide ? mediaStartIn(doc, slide, media.id) : 'none';
  const set = (patch: Omit<Parameters<typeof setMediaOptions.apply>[1], 'slide' | 'ids'>, key?: string): void => {
    if (slide)
      env.store
        .getState()
        .dispatch(setMediaOptions, { slide, ids: [media.id], ...patch }, key ? { coalesceKey: key } : undefined);
  };
  const name = doc?.project.assets[media.media.asset]?.originalName ?? media.name;
  return (
    <>
      <Section title="Áudio">
        <span className={styles.hint}>{name}</span>
        <div className={styles.buttons}>
          <Button
            size="small"
            onClick={() =>
              playing ? stopPreview(env.store) : playPreview(env, media.media.asset, media.media.volume ?? 1)
            }
          >
            {playing ? 'Parar' : 'Reproduzir'}
          </Button>
          <Button size="small" appearance="primary" onClick={() => commands?.run('playback.background', env)}>
            Reproduzir em Segundo Plano…
          </Button>
        </div>
        <PercentSlider
          label="Volume"
          fieldKey="audio-volume"
          value={Math.round((media.media.volume ?? 1) * 100)}
          onChange={(v, key) => set({ volume: v / 100 }, key)}
        />
        <Row label="Iniciar">
          <Dropdown
            className={styles.dropdown}
            size="small"
            aria-label="Iniciar"
            value={{ auto: 'Automaticamente', click: 'Ao Ser Clicado', none: 'Não Iniciar' }[start]}
            selectedOptions={[start]}
            onOptionSelect={(_, d) => {
              if (slide && d.optionValue)
                env.store
                  .getState()
                  .dispatch(setMediaStart, { slide, id: media.id, start: d.optionValue as MediaStart });
            }}
          >
            <Option value="auto">Automaticamente</Option>
            <Option value="click">Ao Ser Clicado</Option>
            <Option value="none">Não Iniciar</Option>
          </Dropdown>
        </Row>
        <Checkbox
          label="Tocar entre slides"
          checked={(media.media.playAcrossSlides ?? 1) > 1}
          onChange={(_, d) => set({ playAcrossSlides: d.checked === true ? 999 : 1 })}
        />
        <Checkbox
          label="Repetir até parar"
          checked={!!media.media.loop}
          onChange={(_, d) => set({ loop: d.checked === true })}
        />
        <Checkbox
          // W19 (pedido 4 do grupo player): o ÁUDIO com a caixa nunca aparece no jogo; o vídeo some parado
          label={media.media.type === 'audio' ? 'Ocultar durante a apresentação' : 'Ocultar quando não estiver tocando'}
          checked={!!media.media.hideWhenStopped}
          onChange={(_, d) => set({ hideWhenStopped: d.checked === true })}
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------------------
// O painel
// ---------------------------------------------------------------------------

const TAB_ICONS: Record<FormatTab, typeof PaintBucketRegular> = {
  fill: PaintBucketRegular,
  effects: SparkleRegular,
  size: ResizeRegular,
  picture: ImageRegular,
  textbox: TextBoxSettingsRegular,
  audio: MusicNote2Regular,
};

const TAB_LABELS: Record<FormatTab, string> = {
  fill: 'Preenchimento e Linha',
  effects: 'Efeitos',
  size: 'Tamanho e Propriedades',
  picture: 'Imagem',
  textbox: 'Caixa de Texto',
  audio: 'Áudio',
};

/** As seções contribuídas num lugar da guia (cada uma com o título e o estilo das do painel). */
function Contributed({ defs, ctx }: { defs: readonly FormatSectionDef[]; ctx: FormatSectionContext }) {
  return (
    <>
      {defs.map((d) => (
        <div key={d.id} data-format-section={d.id}>
          <Section title={d.title}>
            <d.component ctx={ctx} />
          </Section>
        </div>
      ))}
    </>
  );
}

export function FormatPane({
  sections = FORMAT_PANE_SECTIONS,
}: {
  /** Seções contribuídas (testes); padrão: as recolhidas. */
  sections?: readonly FormatSectionDef[];
} = {}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const slideId = useEditor((s) => s.selection.slide);
  const ids = useEditor((s) => s.selection.objects);
  const ext = useEditor((s) => formatExt(s.view));
  const objects = useMemo(() => selectedObjects(doc, slideId, ids), [doc, slideId, ids]);
  const slide = doc && slideId ? viewSlide(doc, slideId) : null;
  if (!doc || !slide) return <div className={styles.body}>Selecione um slide.</div>;
  const background = ext.mode === 'background' || objects.length === 0;
  const targets = background ? [] : paintTargets(env);
  const images = objects.filter((o): boolean => o.kind === 'image');
  const audio = objects.length === 1 && objects[0]?.kind === 'media' ? (objects[0] as MediaObject) : null;
  const withText = objects.some((o) => o.kind === 'shape' && !!o.text);
  const tabs: FormatTab[] = background
    ? ['fill']
    : audio
      ? ['audio', 'size']
      : [
          'fill',
          'effects',
          'size',
          ...(images.length ? (['picture'] as const) : []),
          ...(withText ? (['textbox'] as const) : []),
        ];
  const tab = tabs.includes(ext.tab) ? ext.tab : (tabs[0] as FormatTab);
  // F5: seções de outras tarefas nesta guia (Pose ▾…)
  const ctx: FormatSectionContext | null =
    sections.length && slideId
      ? { env, doc, slideId, slide, objects: background ? [] : objects, background, tab }
      : null;
  const extra = ctx ? formatSectionsFor(sections, ctx) : null;
  const title = background
    ? 'Formatar Plano de Fundo'
    : audio
      ? 'Formatar Áudio'
      : images.length === objects.length
        ? 'Formatar Imagem'
        : 'Formatar Forma';
  return (
    <div className={styles.root} data-testid="format-pane" data-format-mode={background ? 'background' : 'object'}>
      <div className={styles.head}>{title}</div>
      {background && ext.mode === 'background' && objects.length ? (
        <div className={styles.body}>
          <Button size="small" onClick={() => setFormatExt(env, { mode: 'object' })}>
            Formatar o objeto selecionado
          </Button>
        </div>
      ) : null}
      {tabs.length > 1 ? (
        <TabList
          className={styles.tabs}
          size="small"
          selectedValue={tab}
          onTabSelect={(_, d) => setFormatExt(env, { tab: d.value as FormatTab })}
          aria-label="Guias do Formatar"
        >
          {tabs.map((t) => {
            const Icon = TAB_ICONS[t];
            return (
              <Tab
                key={t}
                value={t}
                icon={<Icon />}
                aria-label={TAB_LABELS[t]}
                title={TAB_LABELS[t]}
                data-format-tab={t}
              />
            );
          })}
        </TabList>
      ) : null}
      <div className={styles.body} key={`${slideId}|${ids.join(',')}|${tab}`}>
        {extra && ctx && extra.start.length ? <Contributed defs={extra.start} ctx={ctx} /> : null}
        {tab === 'fill' ? (
          background ? (
            <FillSection value={slide.background} background />
          ) : (
            <>
              <FillSection value={common(targets, fillOf)} background={false} />
              <LineSection value={common(targets, lineOf)} />
            </>
          )
        ) : null}
        {tab === 'effects' ? <EffectsTab targets={targets} /> : null}
        {tab === 'size' ? <SizeTab objects={objects} /> : null}
        {tab === 'picture' ? <PictureTab images={images} /> : null}
        {tab === 'textbox' ? <TextBoxTab shapes={objects} /> : null}
        {tab === 'audio' && audio ? <AudioTab media={audio} /> : null}
        {extra && ctx && extra.end.length ? <Contributed defs={extra.end} ctx={ctx} /> : null}
      </div>
    </div>
  );
}
