/**
 * Controles da aba ANIMAÇÕES (dono: E10 — docs/EDITOR.md §3.2, §10; IDs planejados de
 * `ribbon/controls.ts`):
 *
 * - **Animação** (galeria): os modelos da biblioteca (`presets.ts`) por família — Entrada, Ênfase,
 *   Saída, Trajetórias, Mídia — mais "Nenhuma". TROCA a animação selecionada no Painel de Animação ou a
 *   1ª animação de cada objeto selecionado (sem animação = ganha uma), como o PowerPoint;
 * - **Adicionar Animação**: a mesma galeria, sempre ACRESCENTA;
 * - **Opções de Efeito**: direção (Voar, Revelar), Girar (quanto e para que lado), Linhas e "Inverter
 *   Sentido da Trajetória", e **Animar Texto** (Como Um Objeto / Por Palavra / Por Letra = `iterate`);
 * - **Iniciar** (Ao Clicar / Com o Anterior / Após o Anterior), **Duração** e **Atraso** (RELATIVO, como
 *   o PowerPoint — o `delay` absoluto é refeito por `relayoutGroup`), com o protocolo de edição
 *   pendente nas caixas.
 *
 * Tudo age nas animações ATIVAS (`activeEffects`): as do painel ou as dos objetos selecionados.
 */
import { Button, Dropdown, makeStyles, Option, tokens, Tooltip } from '@fluentui/react-components';
import { AddCircleRegular } from '@fluentui/react-icons/svg/add-circle';
import { OptionsRegular } from '@fluentui/react-icons/svg/options';
import { SparkleRegular } from '@fluentui/react-icons/svg/sparkle';
import { CursorClickRegular } from '@fluentui/react-icons/svg/cursor-click';
import type { Effect, Iterate, ObjectId } from '@vnbobo/format';
import { effectNaturalDuration } from '@vnbobo/runtime/core';
import { useEditor } from '../app/env.tsx';
import type { EditorEnv } from '../app/env.tsx';
import {
  addAnimation,
  removeAnimations,
  setAnimationOptions,
  setAnimationTiming,
  setAnimationTrigger,
  type AnimationOptionsArgs,
} from '../doc/commands/animation.ts';
import type { EditorDoc } from '../doc/model.ts';
import { readObject, timelineSlide, viewSlide } from '../doc/slide-view.ts';
import { DropButton, keepFocus, MenuOption, MenuSeparator, MenuTitle, PendingInput } from '../panes/format/ui.tsx';
import type { RibbonControlDef, RibbonControlProps } from '../ribbon/controls.ts';
import { formatSeconds, parseSeconds } from '../transitions/time.ts';
import {
  effectDuration,
  FAMILY_TITLES,
  GALLERY,
  galleryItemOf,
  LINE_PATHS,
  matchPreset,
  type GalleryItem,
  type PresetFamily,
} from './presets.ts';
import { MAIN_SEQ, relativeDelays, sequenceGroups, spanFor } from './timing.ts';
import { activeEffects } from './view.ts';

export const FAMILY_COLORS: Readonly<Record<PresetFamily | 'custom', string>> = {
  entr: '#2E9E3F',
  emph: '#C19C00',
  exit: '#D13438',
  path: '#5C5C5C',
  media: '#2B579A',
  custom: '#7F7F7F',
};

const useStyles = makeStyles({
  scroll: { maxHeight: '460px', overflowY: 'auto', width: '360px' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '2px', padding: '3px' },
  cell: {
    flexDirection: 'column',
    height: '56px',
    minWidth: '0',
    padding: '2px',
    fontSize: tokens.fontSizeBase200,
    fontWeight: tokens.fontWeightRegular,
    lineHeight: '13px',
    whiteSpace: 'normal',
    textAlign: 'center',
  },
  on: { backgroundColor: tokens.colorBrandBackground2, outline: `1px solid ${tokens.colorBrandStroke1}` },
  star: { fontSize: '20px', lineHeight: '20px' },
  row: { display: 'flex', alignItems: 'center', gap: '4px', fontSize: tokens.fontSizeBase200, height: '24px' },
  label: { width: '52px', textAlign: 'right' },
  combo: { minWidth: '130px', width: '130px', height: '24px', fontSize: tokens.fontSizeBase200 },
});

/** Reavaliar com documento, seleção e o estado do painel. */
function useActive(env: EditorEnv) {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.view.ext);
  return { doc, active: activeEffects(doc, selection, env.store.getState().view) };
}

/** O símbolo da família (estrela colorida como o PowerPoint; trajetória e mídia). */
export function FamilyGlyph({ family, className }: { family: PresetFamily | 'custom'; className?: string }) {
  const glyph = family === 'path' ? '〰' : family === 'media' ? '▶' : '★';
  return (
    <span className={className} style={{ color: FAMILY_COLORS[family] }} aria-hidden="true">
      {glyph}
    </span>
  );
}

const hasText = (doc: EditorDoc, slide: string, id: ObjectId): boolean => {
  const o = readObject(doc, slide, id);
  return !!o && o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.text.trim()));
};

/** A galeria (Animação / Adicionar Animação). */
function Gallery({ env, mode, close }: { env: EditorEnv; mode: 'add' | 'replace'; close: () => void }) {
  const styles = useStyles();
  const st = env.store.getState();
  const a = activeEffects(st.doc, st.selection, st.view);
  const slide = st.selection.slide;
  const objects = st.selection.objects;
  const doc = st.doc;
  const media = !!doc && !!slide && objects.some((id) => readObject(doc, slide, id)?.kind === 'media');
  const current = mode === 'replace' && a.effects[0] ? galleryItemOf(a.effects[0])?.id : undefined;
  const apply = (g: GalleryItem): void => {
    close();
    if (!slide) return;
    st.dispatch(addAnimation, {
      slide,
      objects,
      item: g.id,
      mode,
      ...(mode === 'replace' && a.fromPane ? { refs: a.refs } : {}),
    });
  };
  const none = (): void => {
    close();
    if (!slide) return;
    if (a.fromPane) st.dispatch(removeAnimations, { slide, refs: a.refs });
    else st.dispatch(removeAnimations, { slide, objects });
  };
  const families: PresetFamily[] = ['entr', 'emph', 'exit', 'path', ...(media ? (['media'] as const) : [])];
  return (
    <div className={styles.scroll} data-gallery={mode}>
      {mode === 'replace' ? (
        <div className={styles.grid}>
          <Button {...keepFocus} appearance="subtle" className={styles.cell} onClick={none} data-animation="none">
            <span className={styles.star} aria-hidden="true">
              ☆
            </span>
            Nenhuma
          </Button>
        </div>
      ) : null}
      {families.map((f) => (
        <div key={f}>
          <MenuTitle>{FAMILY_TITLES[f]}</MenuTitle>
          <div className={styles.grid}>
            {GALLERY.filter((g) => g.family === f).map((g) => {
              const label = g.family === 'path' ? g.label.replace('Linhas: ', '') : g.label;
              return (
                <Tooltip
                  key={g.id}
                  content={g.tip ?? `${FAMILY_TITLES[f]}: ${g.label}`}
                  relationship="description"
                  withArrow
                >
                  <Button
                    {...keepFocus}
                    appearance="subtle"
                    className={`${styles.cell} ${current === g.id ? styles.on : ''}`}
                    onClick={() => apply(g)}
                    data-animation={g.id}
                    aria-pressed={current === g.id}
                    disabled={!!g.text && !!doc && !!slide && !objects.some((id) => hasText(doc, slide, id))}
                  >
                    <FamilyGlyph family={f} className={styles.star} />
                    {label}
                  </Button>
                </Tooltip>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function GalleryControl({ env, size, iconOnly }: RibbonControlProps) {
  const { active } = useActive(env);
  const objects = useEditor((s) => s.selection.objects);
  const name = active.effects[0] ? (galleryItemOf(active.effects[0])?.label ?? 'Personalizada') : 'Nenhuma';
  return (
    <DropButton
      id="animation.gallery"
      label="Animação"
      tip={`Animação do objeto selecionado: ${active.effects.length ? name : 'nenhuma'}. Escolher troca a animação (Adicionar Animação acrescenta).`}
      icon={SparkleRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!objects.length && !active.fromPane}
      content={(close) => <Gallery env={env} mode="replace" close={close} />}
    />
  );
}

function AddControl({ env, size, iconOnly }: RibbonControlProps) {
  const objects = useEditor((s) => s.selection.objects);
  return (
    <DropButton
      id="animation.addMenu"
      label="Adicionar Animação"
      tip="Acrescenta mais uma animação aos objetos selecionados (a de antes continua)."
      icon={AddCircleRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!objects.length}
      content={(close) => <Gallery env={env} mode="add" close={close} />}
    />
  );
}

// ---------------------------------------------------------------------------
// Opções de Efeito
// ---------------------------------------------------------------------------

const SPIN: readonly [number, string][] = [
  [90, 'Quarto de Volta'],
  [180, 'Meia Volta'],
  [360, 'Volta Completa'],
  [720, 'Duas Voltas'],
];

const TEXT_MODES: readonly [string, string, Iterate | null][] = [
  ['element', 'Como Um Objeto', null],
  ['word', 'Por Palavra', { type: 'word', interval: { fraction: 0.1 } }],
  ['letter', 'Por Letra', { type: 'letter', interval: { fraction: 0.1 } }],
];

function OptionsControl({ env, size, iconOnly }: RibbonControlProps) {
  const { doc, active } = useActive(env);
  const slide = active.slide;
  const first = active.effects[0];
  const m = first ? matchPreset(first) : null;
  const text = !!doc && !!slide && active.effects.some((e) => hasText(doc, slide, e.target.object));
  const motion = active.effects.some((e) => matchPreset(e)?.preset.family === 'path');
  const enabled = !!first && (!!m?.preset.directions || m?.preset.key === 'emph.spin' || motion || text);
  const run = (args: Omit<AnimationOptionsArgs, 'slide' | 'refs'>): void => {
    if (slide) env.store.getState().dispatch(setAnimationOptions, { slide, refs: active.refs, ...args });
  };
  const textMode = first?.iterate?.type ?? 'element';
  return (
    <DropButton
      id="animation.effectOptions"
      label="Opções de Efeito"
      tip="Direção, quanto gira, trajetória, e animar o texto por letra ou palavra (a máquina de escrever)."
      icon={OptionsRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!enabled}
      content={(close) => (
        <div>
          {m?.preset.directions ? (
            <>
              <MenuTitle>Direção</MenuTitle>
              {m.preset.directions.map((d) => (
                <MenuOption
                  key={d.subtype}
                  checked={first?.presetSubtype === d.subtype}
                  testid={`dir-${d.subtype}`}
                  onClick={() => (close(), run({ subtype: d.subtype }))}
                >
                  {d.label}
                </MenuOption>
              ))}
            </>
          ) : null}
          {m?.preset.key === 'emph.spin' ? (
            <>
              <MenuTitle>Direção</MenuTitle>
              <MenuOption
                checked={(m.params.amount ?? 360) > 0}
                onClick={() => (close(), run({ amount: Math.abs(m.params.amount ?? 360) }))}
              >
                Sentido Horário
              </MenuOption>
              <MenuOption
                checked={(m.params.amount ?? 360) < 0}
                onClick={() => (close(), run({ amount: -Math.abs(m.params.amount ?? 360) }))}
              >
                Sentido Anti-horário
              </MenuOption>
              <MenuTitle>Quantidade</MenuTitle>
              {SPIN.map(([deg, label]) => (
                <MenuOption
                  key={deg}
                  checked={Math.abs(m.params.amount ?? 360) === deg}
                  onClick={() => (close(), run({ amount: Math.sign(m.params.amount ?? 1) * deg }))}
                >
                  {label}
                </MenuOption>
              ))}
            </>
          ) : null}
          {motion ? (
            <>
              <MenuTitle>Trajetória</MenuTitle>
              {m?.preset.family === 'path'
                ? LINE_PATHS.map((l) => (
                    <MenuOption
                      key={l.presetId}
                      checked={first?.presetId === l.presetId}
                      onClick={() => (close(), run({ line: l.presetId }))}
                    >
                      {l.label}
                    </MenuOption>
                  ))
                : null}
              <MenuOption testid="reverse" onClick={() => (close(), run({ reversePath: true }))}>
                Inverter Sentido da Trajetória
              </MenuOption>
            </>
          ) : null}
          {text ? (
            <>
              {m?.preset.directions || motion || m?.preset.key === 'emph.spin' ? <MenuSeparator /> : null}
              <MenuTitle>Animar Texto</MenuTitle>
              {TEXT_MODES.map(([id, label, iterate]) => (
                <MenuOption
                  key={id}
                  checked={textMode === id}
                  testid={`text-${id}`}
                  onClick={() => (close(), run({ iterate }))}
                >
                  {label}
                </MenuOption>
              ))}
            </>
          ) : null}
        </div>
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Intervalo
// ---------------------------------------------------------------------------

export const START_LABELS: readonly [Effect['start'], string][] = [
  ['click', 'Ao Clicar'],
  ['with', 'Com o Anterior'],
  ['after', 'Após o Anterior'],
];

/** Valor comum (ou `null` = vários/nenhum). */
function common<T>(list: readonly T[]): T | null {
  return list.length && list.every((v) => v === list[0]) ? (list[0] as T) : null;
}

/** Duração exibida (ms) de cada efeito ativo. */
export function durationsOf(effects: readonly Effect[]): number[] {
  return effects.map((e) => effectDuration(e, effectNaturalDuration));
}

/** Atraso RELATIVO (ms) de cada efeito ativo. */
export function relDelaysOf(doc: EditorDoc | null, active: ReturnType<typeof activeEffects>): number[] {
  const s = doc && active.slide ? timelineSlide(doc, active.slide) : null;
  if (!s) return [];
  const span = spanFor(s);
  const out: number[] = [];
  for (const r of active.refs) {
    const groups = sequenceGroups(s.timeline, r.seq) ?? [];
    let i = r.index;
    for (const g of groups) {
      if (i < g.effects.length) {
        out.push(relativeDelays(g.effects, span)[i] ?? 0);
        break;
      }
      i -= g.effects.length;
    }
  }
  return out;
}

function StartControl({ env }: RibbonControlProps) {
  const styles = useStyles();
  const { active } = useActive(env);
  const cur = common(active.effects.map((e) => e.start));
  return (
    <span className={styles.row} data-control="animation.start">
      <span className={styles.label}>Iniciar:</span>
      <Dropdown
        className={styles.combo}
        size="small"
        aria-label="Iniciar"
        disabled={!active.refs.length}
        value={START_LABELS.find(([k]) => k === cur)?.[1] ?? ''}
        selectedOptions={cur ? [cur] : []}
        onOptionSelect={(_, d) => {
          const start = d.optionValue as Effect['start'] | undefined;
          if (start && active.slide)
            env.store.getState().dispatch(setAnimationTiming, { slide: active.slide, refs: active.refs, start });
        }}
      >
        {START_LABELS.map(([k, label]) => (
          <Option key={k} value={k}>
            {label}
          </Option>
        ))}
      </Dropdown>
    </span>
  );
}

function TimeBox({ env, kind }: RibbonControlProps & { kind: 'duration' | 'delay' }) {
  const styles = useStyles();
  const { doc, active } = useActive(env);
  const values = kind === 'duration' ? durationsOf(active.effects) : relDelaysOf(doc, active);
  const cur = common(values);
  const fixed = kind === 'duration' && active.effects.every((e) => matchPreset(e)?.preset.fixedDur);
  return (
    <span className={styles.row} data-control={`animation.${kind}`}>
      <span className={styles.label}>{kind === 'duration' ? 'Duração:' : 'Atraso:'}</span>
      <PendingInput
        env={env}
        label={kind === 'duration' ? 'Duração (segundos)' : 'Atraso (segundos)'}
        fieldKey={`animation.${kind}`}
        shown={cur === null ? '' : formatSeconds(cur)}
        parse={(t) => parseSeconds(t)}
        disabled={!active.refs.length || fixed}
        width={64}
        onCommit={(ms, coalesceKey) => {
          if (!active.slide) return;
          env.store
            .getState()
            .dispatch(
              setAnimationTiming,
              { slide: active.slide, refs: active.refs, ...(kind === 'duration' ? { duration: ms } : { delay: ms }) },
              { coalesceKey },
            );
        }}
      />
    </span>
  );
}

// ---------------------------------------------------------------------------
// Gatilho (W18, avancado-08)
// ---------------------------------------------------------------------------

/**
 * Animações › Gatilho ▾ (como o PowerPoint): "Ao Clicar em" + os objetos do slide — tocar no objeto dispara as
 * animações ativas (a sequência interativa dele) — e "Na Sequência de Cliques" (sem gatilho).
 */
function TriggerControl({ env, size, iconOnly }: RibbonControlProps) {
  const { doc, active } = useActive(env);
  const slide = active.slide;
  const tl = doc && slide ? timelineSlide(doc, slide)?.timeline : undefined;
  const triggers = new Set(
    active.refs.map((r) => (r.seq === MAIN_SEQ ? null : (tl?.interactive?.[r.seq]?.trigger ?? null))),
  );
  const current = triggers.size === 1 ? [...triggers][0] : undefined;
  const objects = doc && slide ? (viewSlide(doc, slide)?.objects ?? []) : [];
  const run = (trigger: ObjectId | null): void => {
    if (slide) env.store.getState().dispatch(setAnimationTrigger, { slide, refs: active.refs, trigger });
  };
  const name = current ? (objects.find((o) => o.id === current)?.name ?? current) : null;
  return (
    <DropButton
      id="animation.trigger"
      label="Gatilho"
      tip={
        name
          ? `Gatilho: a animação começa ao tocar em "${name}". Escolha outro objeto ou "Na Sequência de Cliques".`
          : 'Gatilho: escolha o objeto que, ao ser tocado no jogo, dispara a animação selecionada (Ao Clicar em…).'
      }
      icon={CursorClickRegular}
      size={size}
      iconOnly={iconOnly}
      disabled={!active.refs.length}
      content={(close) => (
        <div>
          <MenuTitle>Ao Clicar em</MenuTitle>
          {objects.map((o) => (
            <MenuOption
              key={o.id}
              checked={current === o.id}
              testid={`trigger-${o.id}`}
              onClick={() => (close(), run(o.id))}
            >
              {o.name || o.id}
            </MenuOption>
          ))}
          <MenuSeparator />
          <MenuOption checked={current === null} testid="trigger-none" onClick={() => (close(), run(null))}>
            Na Sequência de Cliques (sem gatilho)
          </MenuOption>
        </div>
      )}
    />
  );
}

const DurationControl = (p: RibbonControlProps) => <TimeBox {...p} kind="duration" />;
const DelayControl = (p: RibbonControlProps) => <TimeBox {...p} kind="delay" />;

export const RIBBON_CONTROLS: readonly RibbonControlDef[] = [
  {
    id: 'animation.gallery',
    label: 'Animação',
    kind: 'gallery',
    tip: 'Galeria das animações (troca a do objeto).',
    icon: SparkleRegular,
    component: GalleryControl,
  },
  {
    id: 'animation.addMenu',
    label: 'Adicionar Animação',
    kind: 'gallery',
    tip: 'Acrescenta mais uma animação.',
    icon: AddCircleRegular,
    component: AddControl,
  },
  {
    id: 'animation.effectOptions',
    label: 'Opções de Efeito',
    kind: 'menu',
    tip: 'Direção, por letra/palavra (typewriter).',
    icon: OptionsRegular,
    component: OptionsControl,
  },
  {
    id: 'animation.trigger',
    label: 'Gatilho',
    kind: 'menu',
    tip: 'Ao Clicar em <objeto>: tocar no objeto dispara a animação.',
    keywords: ['gatilho', 'ao clicar em', 'disparar', 'tocar no objeto', 'sequência interativa'],
    icon: CursorClickRegular,
    component: TriggerControl,
  },
  { id: 'animation.start', label: 'Iniciar', kind: 'combo', width: 190, component: StartControl },
  { id: 'animation.duration', label: 'Duração', kind: 'spin', width: 124, component: DurationControl },
  { id: 'animation.delay', label: 'Atraso', kind: 'spin', width: 124, component: DelayControl },
];
