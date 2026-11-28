/**
 * Controles do FORMATAR na faixa (dono: E08; IDs planejados de `ribbon/controls.ts`):
 *
 * - Página Inicial › Desenho e Formato da Forma › Estilos de Forma: **Preenchimento da Forma ▾**,
 *   **Contorno da Forma ▾** (cores, Sem, Mais Cores, conta-gotas; Espessura, Traços, Setas) e
 *   **Efeitos de Forma ▾** (Sombra, Reflexo, Brilho, Bordas Suaves);
 * - Formato da Forma/Imagem › Tamanho: **Altura/Largura** em cm (a unidade de Arquivo › Opções);
 * - Formato da Imagem › Ajustar: **Correções ▾** (brilho/contraste), **Cor ▾** (Recolorir, Definir
 *   Cor Transparente) e **Transparência ▾** — gravam `colorOps`/`alpha` (o build assa as cores).
 *
 * Cada escolha = UM comando (`apply.ts`); "Opções…" abre o painel Formatar na guia certa.
 */
import { Button, makeStyles, tokens, Tooltip } from '@fluentui/react-components';
import { BorderOutsideRegular } from '@fluentui/react-icons/svg/border-outside';
import { BrightnessHighRegular } from '@fluentui/react-icons/svg/brightness-high';
import { ColorRegular } from '@fluentui/react-icons/svg/color';
import { DropRegular } from '@fluentui/react-icons/svg/drop';
import { EyedropperRegular } from '@fluentui/react-icons/svg/eyedropper';
import { ImageShadowRegular } from '@fluentui/react-icons/svg/image-shadow';
import { PaintBucketRegular } from '@fluentui/react-icons/svg/paint-bucket';
import type { Color, ColorOp, Fill } from '@vnbobo/format';
import { useState } from 'react';
import { useEditor } from '../../app/env.tsx';
import type { EditorEnv } from '../../app/env.tsx';
import { formatLength, parseLength, unitsOf } from '../../app/preferences.ts';
import type { RibbonControlDef, RibbonControlProps } from '../../ribbon/controls.ts';
import { pickFiles, IMAGE_ACCEPT, readMediaFile, dispatchWithMedia } from '../../insert/files.ts';
import { setBackground, setFill } from '../../doc/commands/format.ts';
import {
  applyColorOps,
  applyEffects,
  applyFill,
  applyLine,
  applyPictureTransparency,
  applyTransform,
} from './apply.ts';
import {
  ARROW_PRESETS,
  common,
  CORRECTION_STEPS,
  effectsOf,
  fillOf,
  GLOW_SIZES,
  GLOW_TRANSPARENCY,
  joinColorOps,
  LINE_DASHES,
  LINE_WEIGHTS,
  lineOf,
  paintTargets,
  PICTURE_TRANSPARENCY,
  RECOLOR_PRESETS,
  recolorIdOf,
  REFLECTION_PRESETS,
  selectionOf,
  SHADOW_PRESETS,
  shade,
  SOFT_EDGES,
  splitColorOps,
  THEME_COLORS,
  withTransparency,
} from './model.ts';
import {
  ColorPalette,
  DropButton,
  keepFocus,
  MenuOption,
  MenuSeparator,
  MenuTitle,
  PendingInput,
  pickScreenColor,
} from './ui.tsx';
import { openFormatPane } from './view.ts';

const useStyles = makeStyles({
  split: { display: 'inline-flex', alignItems: 'stretch' },
  main: { minWidth: '26px', width: '26px', height: '24px', padding: '0', flexDirection: 'column', gap: '0' },
  mainSmall: {
    height: '22px',
    minWidth: 'auto',
    padding: '0 4px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
  },
  bar: { width: '16px', height: '3px', marginTop: '-3px' },
  cols: { display: 'flex', gap: '8px' },
  grid5: { display: 'grid', gridTemplateColumns: 'repeat(5, 54px)', gap: '4px', padding: '4px' },
  tile: {
    height: '42px',
    minWidth: '54px',
    padding: '0',
    fontSize: tokens.fontSizeBase100,
    fontWeight: tokens.fontWeightRegular,
    whiteSpace: 'normal',
    lineHeight: '11px',
  },
  size: { display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '2px' },
  sizeRow: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200 },
  sizeInput: { width: '78px', minWidth: '78px', '& input': { padding: '0 4px', fontSize: tokens.fontSizeBase200 } },
});

/** Reavaliar com documento e seleção (sem assinar a visão inteira). */
function useSelectionTick(): void {
  useEditor((s) => s.doc);
  useEditor((s) => s.selection);
}

/** Última cor de cada botão dividido (a parte principal aplica ela, como no Office). */
const lastColor = { fill: '#4472C4' as Color, line: '#2F528F' as Color };

/** Botão dividido de COR: a parte principal aplica a última cor; ▾ abre o painel. */
function ColorSplit({
  env,
  id,
  label,
  tip,
  icon: Icon,
  size,
  iconOnly,
  kind,
  enabled,
  content,
}: RibbonControlProps & {
  id: string;
  label: string;
  tip: string;
  icon: typeof PaintBucketRegular;
  kind: 'fill' | 'line';
  enabled: boolean;
  content: (close: () => void, apply: (c: Color) => void) => React.ReactNode;
}) {
  const styles = useStyles();
  const [color, setColor] = useState<Color>(lastColor[kind]);
  const apply = (c: Color): void => {
    lastColor[kind] = c;
    setColor(c);
    if (kind === 'fill') applyFill(env, { type: 'solid', color: c });
    else applyLine(env, { fill: { type: 'solid', color: c } });
  };
  return (
    <span className={styles.split} data-control={id}>
      <Tooltip content={`${label}: ${color}. ${tip}`} relationship="description" withArrow>
        <Button
          {...keepFocus}
          appearance="subtle"
          size="small"
          className={iconOnly || size === 'large' ? styles.main : styles.mainSmall}
          disabledFocusable={!enabled}
          aria-label={label}
          data-split-main={id}
          onClick={() => apply(color)}
          icon={
            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center' }}>
              <Icon />
              <span className={styles.bar} style={{ backgroundColor: color }} />
            </span>
          }
        >
          {iconOnly || size === 'large' ? null : label}
        </Button>
      </Tooltip>
      <DropButton
        id={`${id}.menu`}
        label={`${label} — mais opções`}
        tip={tip}
        icon={() => null}
        size="small"
        iconOnly
        disabled={!enabled}
        content={(close) => content(close, apply)}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Preenchimento
// ---------------------------------------------------------------------------

/** Há onde aplicar: formas/imagens na seleção, ou nenhum objeto (fundo do slide). */
function canPaint(env: EditorEnv): boolean {
  const { doc, slide, objects } = selectionOf(env);
  if (!doc || !slide) return false;
  return objects.length === 0 || paintTargets(env).length > 0;
}

function FillControl(props: RibbonControlProps) {
  const { env } = props;
  useSelectionTick();
  const enabled = canPaint(env);
  return (
    <ColorSplit
      {...props}
      id="shape.fill"
      label="Preenchimento da Forma"
      tip="Cor, gradiente ou imagem de preenchimento (sem nada selecionado: o fundo do slide)."
      icon={PaintBucketRegular}
      kind="fill"
      enabled={enabled}
      content={(close, apply) => {
        const cur = common(paintTargets(env), fillOf);
        const solid = cur && cur !== 'mixed' && cur.type === 'solid' ? cur.color : null;
        return (
          <div>
            <ColorPalette
              current={solid}
              noneLabel="Sem Preenchimento"
              moreLabel="Mais Cores de Preenchimento…"
              onPick={(c) => {
                close();
                if (c) apply(c);
                else applyFill(env, { type: 'none' });
              }}
            />
            <MenuSeparator />
            <MenuOption
              testid="picture"
              onClick={() => {
                close();
                void pickFiles(IMAGE_ACCEPT).then(async ([file]) => {
                  if (!file) return;
                  try {
                    const m = await readMediaFile(file, 'image');
                    const fill: Fill = { type: 'image', image: { asset: m.id }, mode: 'stretch' };
                    const s = env.store.getState();
                    const slide = s.selection.slide;
                    if (!slide) return;
                    const asset = { id: m.id, entry: m.entry };
                    // o asset entra no MESMO comando do preenchimento (sem seleção: o fundo do slide)
                    if (s.selection.objects.length) {
                      dispatchWithMedia(env, [m], setFill, { slide, ids: [...s.selection.objects], fill, asset });
                    } else {
                      dispatchWithMedia(env, [m], setBackground, { slides: [slide], fill, asset });
                    }
                  } catch (e) {
                    env.store.getState().notify('error', (e as Error).message);
                  }
                });
              }}
            >
              Imagem…
            </MenuOption>
            <MenuTitle>Gradiente</MenuTitle>
            <MenuOption
              testid="gradient-light"
              onClick={() => {
                close();
                const base = solid ?? lastColor.fill;
                applyFill(env, {
                  type: 'gradient',
                  kind: 'linear',
                  angle: 90,
                  stops: [
                    { pos: 0, color: shade(base, 0.6) },
                    { pos: 1, color: base.slice(0, 7) },
                  ],
                });
              }}
            >
              Variação Clara (de cima para baixo)
            </MenuOption>
            <MenuOption
              testid="gradient-dark"
              onClick={() => {
                close();
                const base = solid ?? lastColor.fill;
                applyFill(env, {
                  type: 'gradient',
                  kind: 'linear',
                  angle: 90,
                  stops: [
                    { pos: 0, color: base.slice(0, 7) },
                    { pos: 1, color: shade(base, -0.5) },
                  ],
                });
              }}
            >
              Variação Escura (de cima para baixo)
            </MenuOption>
            <MenuOption
              onClick={() => {
                close();
                openFormatPane(env, { tab: 'fill' });
              }}
            >
              Mais Gradientes…
            </MenuOption>
          </div>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Contorno
// ---------------------------------------------------------------------------

function OutlineControl(props: RibbonControlProps) {
  const { env } = props;
  useSelectionTick();
  const enabled = paintTargets(env).length > 0;
  return (
    <ColorSplit
      {...props}
      id="shape.outline"
      label="Contorno da Forma"
      tip="Cor, espessura, traço e setas do contorno."
      icon={BorderOutsideRegular}
      kind="line"
      enabled={enabled}
      content={(close, apply) => {
        const targets = paintTargets(env);
        const line = common(targets, lineOf);
        const cur = line && line !== 'mixed' ? line : null;
        const width = cur?.width;
        const dash = cur ? (typeof cur.dash === 'string' ? cur.dash : cur.dash ? 'custom' : 'solid') : null;
        return (
          <div>
            <ColorPalette
              current={cur?.fill.type === 'solid' ? cur.fill.color : null}
              noneLabel="Sem Contorno"
              moreLabel="Mais Cores de Contorno…"
              onPick={(c) => {
                close();
                if (c) apply(c);
                else applyLine(env, null);
              }}
            />
            <MenuTitle>Espessura</MenuTitle>
            {LINE_WEIGHTS.map((w) => (
              <MenuOption
                key={w}
                checked={width === w}
                testid={`weight-${w}`}
                onClick={() => {
                  close();
                  applyLine(env, { width: w });
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    width: '64px',
                    borderTop: `${Math.max(1, w * 1.33)}px solid currentColor`,
                  }}
                />{' '}
                {String(w).replace('.', ',')} pt
              </MenuOption>
            ))}
            <MenuTitle>Traços</MenuTitle>
            {LINE_DASHES.map(([d, name]) => (
              <MenuOption
                key={d}
                checked={dash === d}
                testid={`dash-${d}`}
                onClick={() => {
                  close();
                  if (d === 'solid') applyLine(env, {}, ['dash']);
                  else applyLine(env, { dash: d });
                }}
              >
                {name}
              </MenuOption>
            ))}
            <MenuTitle>Setas</MenuTitle>
            {ARROW_PRESETS.map((a) => (
              <MenuOption
                key={a.id}
                testid={`arrow-${a.id}`}
                onClick={() => {
                  close();
                  const set = { ...(a.head ? { head: a.head } : {}), ...(a.tail ? { tail: a.tail } : {}) };
                  const unset = (['head', 'tail'] as const).filter((k) => !a[k]);
                  applyLine(env, set, [...unset]);
                }}
              >
                {a.label}
              </MenuOption>
            ))}
            <MenuSeparator />
            <MenuOption
              onClick={() => {
                close();
                openFormatPane(env, { tab: 'fill' });
              }}
            >
              Mais Linhas…
            </MenuOption>
          </div>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Efeitos
// ---------------------------------------------------------------------------

function EffectsControl({ env, size, iconOnly }: RibbonControlProps) {
  useSelectionTick();
  const enabled = paintTargets(env).length > 0;
  return (
    <DropButton
      id="shape.effects"
      label="Efeitos de Forma"
      tip="Sombra, reflexo, brilho e bordas suaves (o 3D dos importados é só de leitura)."
      icon={ImageShadowRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!enabled}
      content={(close) => {
        const eff = common(paintTargets(env), effectsOf);
        const cur = eff && eff !== 'mixed' ? eff : {};
        const pick = (fn: () => void) => () => {
          close();
          fn();
        };
        return (
          <div style={{ maxHeight: '460px', overflowY: 'auto' }}>
            <MenuTitle>Sombra</MenuTitle>
            <MenuOption
              checked={!cur.outerShadow}
              testid="shadow-none"
              onClick={pick(() => applyEffects(env, {}, ['outerShadow']))}
            >
              Sem Sombra
            </MenuOption>
            {SHADOW_PRESETS.map((s) => (
              <MenuOption
                key={s.id}
                checked={JSON.stringify(cur.outerShadow) === JSON.stringify(s.shadow)}
                testid={`shadow-${s.id}`}
                onClick={pick(() => applyEffects(env, { outerShadow: s.shadow }))}
              >
                Externa: {s.label}
              </MenuOption>
            ))}
            <MenuTitle>Reflexo</MenuTitle>
            <MenuOption
              checked={!cur.reflection}
              testid="reflection-none"
              onClick={pick(() => applyEffects(env, {}, ['reflection']))}
            >
              Sem Reflexo
            </MenuOption>
            {REFLECTION_PRESETS.map((r) => (
              <MenuOption
                key={r.id}
                checked={JSON.stringify(cur.reflection) === JSON.stringify(r.reflection)}
                testid={`reflection-${r.id}`}
                onClick={pick(() => applyEffects(env, { reflection: r.reflection }))}
              >
                {r.label}
              </MenuOption>
            ))}
            <MenuTitle>Brilho</MenuTitle>
            <MenuOption checked={!cur.glow} testid="glow-none" onClick={pick(() => applyEffects(env, {}, ['glow']))}>
              Sem Brilho
            </MenuOption>
            {GLOW_SIZES.map((r) => (
              <MenuOption
                key={r}
                checked={cur.glow?.radius === r}
                testid={`glow-${r}`}
                onClick={pick(() =>
                  applyEffects(env, {
                    glow: { color: withTransparency(THEME_COLORS[4]![0], GLOW_TRANSPARENCY), radius: r },
                  }),
                )}
              >
                Brilho: {r} pt; Cor de Ênfase 1
              </MenuOption>
            ))}
            <MenuTitle>Bordas Suaves</MenuTitle>
            <MenuOption
              checked={!cur.softEdge}
              testid="soft-none"
              onClick={pick(() => applyEffects(env, {}, ['softEdge']))}
            >
              Sem Bordas Suaves
            </MenuOption>
            {SOFT_EDGES.map((r) => (
              <MenuOption
                key={r}
                checked={cur.softEdge?.radius === r}
                testid={`soft-${r}`}
                onClick={pick(() => applyEffects(env, { softEdge: { radius: r } }))}
              >
                {String(r).replace('.', ',')} pt
              </MenuOption>
            ))}
            <MenuSeparator />
            <MenuOption onClick={pick(() => openFormatPane(env, { tab: 'effects' }))}>Opções de Efeitos…</MenuOption>
          </div>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------------------
// Tamanho (cm)
// ---------------------------------------------------------------------------

/** Caixa de MEDIDA (cm/pol/pt da interface) com o protocolo de edição pendente. */
export function LengthBox({
  env,
  label,
  value,
  onCommit,
  testid,
}: {
  env: EditorEnv;
  label: string;
  value: number | null;
  onCommit: (pt: number, coalesceKey: string) => void;
  testid: string;
}) {
  const styles = useStyles();
  const unit = useEditor((s) => unitsOf(s.view));
  return (
    <label className={styles.sizeRow}>
      <span style={{ width: '44px' }}>{label}</span>
      <PendingInput
        env={env}
        label={label}
        fieldKey={testid}
        shown={value === null ? '' : formatLength(value, unit)}
        parse={(t) => {
          const pt = parseLength(t, unit);
          return pt === null || pt < 0 ? null : pt;
        }}
        onCommit={onCommit}
        disabled={value === null}
        width={78}
      />
    </label>
  );
}

function SizeControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  useSelectionTick();
  const { objects } = selectionOf(env);
  const h = common(objects, (o) => o.h);
  const w = common(objects, (o) => o.w);
  return (
    <span className={styles.size} data-control="object.size">
      <LengthBox
        env={env}
        label="Altura"
        testid="height"
        value={typeof h === 'number' ? h : null}
        onCommit={(pt, key) =>
          applyTransform(
            env,
            { h: pt },
            objects.some((o) => o.kind === 'image'),
            { coalesceKey: key },
          )
        }
      />
      <LengthBox
        env={env}
        label="Largura"
        testid="width"
        value={typeof w === 'number' ? w : null}
        onCommit={(pt, key) =>
          applyTransform(
            env,
            { w: pt },
            objects.some((o) => o.kind === 'image'),
            { coalesceKey: key },
          )
        }
      />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Imagem: Correções, Cor, Transparência
// ---------------------------------------------------------------------------

const imagesSelected = (env: EditorEnv): boolean => selectionOf(env).objects.some((o) => o.kind === 'image');

/** Operações da 1ª imagem selecionada (para marcar a predefinição em uso). */
function firstOps(env: EditorEnv): readonly ColorOp[] {
  const img = selectionOf(env).objects.find((o): boolean => o.kind === 'image');
  return (img?.kind === 'image' && img.image.colorOps) || [];
}

const pct = (n: number): string => `${n > 0 ? '+' : ''}${Math.round(n * 100)}%`;

function CorrectionsControl({ env, size, iconOnly }: RibbonControlProps) {
  const styles = useStyles();
  useSelectionTick();
  return (
    <DropButton
      id="picture.corrections"
      label="Correções"
      tip="Brilho e contraste da imagem (assados no build)."
      icon={BrightnessHighRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!imagesSelected(env)}
      content={(close) => {
        const lum = splitColorOps(firstOps(env)).lum;
        return (
          <div>
            <MenuTitle>Brilho/Contraste</MenuTitle>
            <div className={styles.grid5}>
              {CORRECTION_STEPS.flatMap((contrast) =>
                CORRECTION_STEPS.map((bright) => {
                  const on = (lum?.bright ?? 0) === bright && (lum?.contrast ?? 0) === contrast;
                  return (
                    <Button
                      key={`${bright}|${contrast}`}
                      {...keepFocus}
                      className={styles.tile}
                      appearance={on ? 'primary' : 'secondary'}
                      data-correction={`${bright}|${contrast}`}
                      title={`Brilho: ${pct(bright)} Contraste: ${pct(contrast)}`}
                      onClick={() => {
                        close();
                        applyColorOps(
                          env,
                          (ops) => {
                            const p = splitColorOps(ops);
                            p.lum = bright || contrast ? { op: 'lum', bright, contrast } : null;
                            return joinColorOps(p);
                          },
                          'Correções',
                        );
                      }}
                    >
                      B {pct(bright)}
                      <br />C {pct(contrast)}
                    </Button>
                  );
                }),
              )}
            </div>
            <MenuOption
              onClick={() => {
                close();
                openFormatPane(env, { tab: 'picture' });
              }}
            >
              Opções de Correções de Imagem…
            </MenuOption>
          </div>
        );
      }}
    />
  );
}

function ColorControl({ env, size, iconOnly }: RibbonControlProps) {
  useSelectionTick();
  return (
    <DropButton
      id="picture.color"
      label="Cor"
      tip="Recolorir e Definir Cor Transparente (assados no build)."
      icon={ColorRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!imagesSelected(env)}
      content={(close) => {
        const current = recolorIdOf(firstOps(env));
        return (
          <div style={{ maxHeight: '460px', overflowY: 'auto' }}>
            <MenuTitle>Recolorir</MenuTitle>
            {RECOLOR_PRESETS.map((p) => (
              <MenuOption
                key={p.id}
                checked={current === p.id}
                testid={`recolor-${p.id}`}
                onClick={() => {
                  close();
                  applyColorOps(env, (ops) => joinColorOps({ ...splitColorOps(ops), color: p.ops }), 'Recolorir');
                }}
              >
                {p.label}
              </MenuOption>
            ))}
            <MenuSeparator />
            <MenuOption
              testid="transparent-color"
              onClick={() => {
                close();
                void pickScreenColor().then((c) => {
                  if (!c) {
                    env.store
                      .getState()
                      .notify('info', 'Definir Cor Transparente: escolha a cor no painel Formatar › Imagem.');
                    openFormatPane(env, { tab: 'picture' });
                    return;
                  }
                  applyColorOps(
                    env,
                    (ops) =>
                      joinColorOps({ ...splitColorOps(ops), transparent: { op: 'clrChange', from: c, to: `${c}00` } }),
                    'Definir Cor Transparente',
                  );
                });
              }}
            >
              <EyedropperRegular /> Definir Cor Transparente
            </MenuOption>
            <MenuOption
              onClick={() => {
                close();
                openFormatPane(env, { tab: 'picture' });
              }}
            >
              Opções de Cor da Imagem…
            </MenuOption>
          </div>
        );
      }}
    />
  );
}

function TransparencyControl({ env, size, iconOnly }: RibbonControlProps) {
  useSelectionTick();
  return (
    <DropButton
      id="picture.transparency"
      label="Transparência"
      tip="Transparência da imagem inteira."
      icon={DropRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!imagesSelected(env)}
      content={(close) => {
        const img = selectionOf(env).objects.find((o): boolean => o.kind === 'image');
        const t = img?.kind === 'image' ? Math.round((1 - (img.image.alpha ?? 1)) * 100) / 100 : null;
        return (
          <div>
            {PICTURE_TRANSPARENCY.map((v) => (
              <MenuOption
                key={v}
                checked={t === v}
                testid={`transparency-${Math.round(v * 100)}`}
                onClick={() => {
                  close();
                  applyPictureTransparency(env, v);
                }}
              >
                Transparência: {Math.round(v * 100)}%
              </MenuOption>
            ))}
            <MenuSeparator />
            <MenuOption
              onClick={() => {
                close();
                openFormatPane(env, { tab: 'picture' });
              }}
            >
              Opções de Transparência da Imagem…
            </MenuOption>
          </div>
        );
      }}
    />
  );
}

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'shape.fill',
    label: 'Preenchimento da Forma',
    kind: 'split',
    icon: PaintBucketRegular,
    component: FillControl,
  },
  {
    id: 'shape.outline',
    label: 'Contorno da Forma',
    kind: 'split',
    icon: BorderOutsideRegular,
    component: OutlineControl,
  },
  { id: 'shape.effects', label: 'Efeitos de Forma', kind: 'menu', icon: ImageShadowRegular, component: EffectsControl },
  { id: 'object.size', label: 'Tamanho', kind: 'spin', tip: 'Altura e largura em cm.', component: SizeControl },
  {
    id: 'picture.corrections',
    label: 'Correções',
    kind: 'menu',
    icon: BrightnessHighRegular,
    component: CorrectionsControl,
  },
  { id: 'picture.color', label: 'Cor', kind: 'menu', icon: ColorRegular, component: ColorControl },
  {
    id: 'picture.transparency',
    label: 'Transparência',
    kind: 'menu',
    icon: DropRegular,
    component: TransparencyControl,
  },
];
