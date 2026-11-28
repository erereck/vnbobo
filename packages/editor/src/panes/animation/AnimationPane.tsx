/**
 * PAINEL DE ANIMAÇÃO (Animações › Painel de Animação; dono: E10 — docs/EDITOR.md §3.5, §10): as
 * animações do slide na ordem, por passo (0 = automático do começo, 1, 2… = cada "Ao Clicar"), com o
 * símbolo da família, o objeto, o efeito ("Zoom (por letra)", "Personalizada") e a barra de tempo.
 *
 * - clicar seleciona (Ctrl = alternar, Shift = intervalo, setas) e seleciona o objeto no palco;
 * - **Reproduzir a partir de** / **Reproduzir Tudo** tocam no palco com o amostrador do runtime;
 * - arrastar uma linha (ou Mover Antes/Depois) reordena — os "Após o Anterior" acompanham;
 * - Delete remove; duplo clique toca a partir dela;
 * - **Intervalo**: Iniciar, Duração, Atraso (RELATIVO), Repetir, Retroceder ao concluir, Suavizar
 *   início/fim e **Animar texto** (como um objeto / por palavra / por letra + % entre as partes).
 *
 * Toque (tela de toque como ponteiro principal, `pointer: coarse`): linhas, botões e campos do
 * Intervalo com 44 px; o painel rola inteiro; cada linha ganha uma ALÇA (`touch-action: none`) — o dedo
 * na alça reordena, no resto da linha rola a lista e o toque seleciona (o arrasto só começa depois de
 * 6 px); Mover Antes/Depois continuam como alternativa.
 *
 * F5 (ponto de extensão — `ext.ts`): `typewriter-row.tsx` (V02) acrescenta SEÇÕES FIXAS (a máquina de
 * escrever e as entradas do layout: desenhadas como as outras linhas, com cadeado, nunca selecionáveis,
 * arrastáveis nem apagáveis) e escolhe de qual slide a lista vem (`timelineSlide`; padrão: o visto).
 */
import {
  Button,
  Checkbox,
  Dropdown,
  makeStyles,
  mergeClasses,
  Option,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { ArrowDownRegular } from '@fluentui/react-icons/svg/arrow-down';
import { ArrowUpRegular } from '@fluentui/react-icons/svg/arrow-up';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import { LockClosedRegular } from '@fluentui/react-icons/svg/lock-closed';
import { PlayRegular } from '@fluentui/react-icons/svg/play';
import { ReOrderDotsVerticalRegular } from '@fluentui/react-icons/svg/re-order-dots-vertical';
import { StopRegular } from '@fluentui/react-icons/svg/stop';
import type { Effect, Iterate } from '@vnbobo/format';
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useEditor, useEditorEnv, useUiRegistries, type EditorEnv } from '../../app/env.tsx';
import { durationsOf, FamilyGlyph, relDelaysOf, START_LABELS } from '../../animation/animation.ribbon.tsx';
import { matchPreset } from '../../animation/presets.ts';
import { sameRef, type EffectRef } from '../../animation/timing.ts';
import { activeEffects, animationExt, requestPlay, selectEffects, stopPlay } from '../../animation/view.ts';
import { canMove, move } from '../../commands-ui/animation.commands.ts';
import {
  removeAnimations,
  reorderAnimations,
  setAnimationOptions,
  setAnimationTiming,
  type AnimationTimingArgs,
} from '../../doc/commands/animation.ts';
import { viewSlide } from '../../doc/slide-view.ts';
import { PendingInput, parseNumber } from '../format/ui.tsx';
import { formatSeconds, parseSeconds } from '../../transitions/time.ts';
import {
  collectAnimationExtensions,
  fixedSections,
  listedTimelineSlide,
  type AnimationFixedSection,
  type AnimationPaneExtension,
} from './ext.ts';
import { animationSections, type AnimationRow } from './model.ts';

/** Extensões do painel (F5: `typewriter-row.tsx`, da V02 — ausente = nada muda). */
export const ANIMATION_PANE_EXTENSIONS: readonly AnimationPaneExtension[] = collectAnimationExtensions(
  import.meta.glob('./typewriter-row.tsx', { eager: true }),
);

const coarse = (): boolean => {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
};

const useStyles = makeStyles({
  pane: { display: 'flex', flexDirection: 'column', height: '100%', fontSize: tokens.fontSizeBase200 },
  /** Toque: o painel rola INTEIRO (lista + Intervalo) — numa tela baixa a lista com rolagem própria mostrava ~1 linha. */
  paneTouch: { overflowY: 'auto' },
  toolbar: { display: 'flex', gap: '4px', padding: '6px 8px', alignItems: 'center', flexWrap: 'wrap' },
  list: {
    flexGrow: 1,
    overflowY: 'auto',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    outline: 'none',
    minHeight: '120px',
  },
  listTouch: { flexGrow: 0, flexShrink: 0, overflowY: 'visible', minHeight: '44px' },
  section: {
    padding: '4px 8px',
    fontWeight: tokens.fontWeightSemibold,
    color: tokens.colorNeutralForeground2,
    backgroundColor: tokens.colorNeutralBackground2,
  },
  row: {
    display: 'grid',
    gridTemplateColumns: '20px 18px minmax(0, 1fr) 64px',
    alignItems: 'center',
    gap: '4px',
    minHeight: '28px',
    padding: '0 8px',
    cursor: 'default',
    userSelect: 'none',
    touchAction: 'pan-y',
    ':hover': { backgroundColor: tokens.colorNeutralBackground1Hover },
  },
  /** Toque: 44 px e a ALÇA de arrasto na frente (o resto da linha rola a lista; a alça reordena). */
  rowTouch: { minHeight: '44px', gridTemplateColumns: '44px 20px 18px minmax(0, 1fr) 64px', paddingLeft: '0' },
  handle: {
    alignSelf: 'stretch',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '44px',
    color: tokens.colorNeutralForeground3,
    touchAction: 'none',
    cursor: 'grab',
  },
  selected: {
    backgroundColor: tokens.colorBrandBackground2,
    ':hover': { backgroundColor: tokens.colorBrandBackground2Hover },
  },
  dropBefore: { boxShadow: `inset 0 2px 0 ${tokens.colorBrandStroke1}` },
  dropAfter: { boxShadow: `inset 0 -2px 0 ${tokens.colorBrandStroke1}` },
  step: { color: tokens.colorNeutralForeground3, textAlign: 'right' },
  text: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  sub: { color: tokens.colorNeutralForeground3 },
  track: { position: 'relative', height: '8px', backgroundColor: tokens.colorNeutralBackground3, borderRadius: '2px' },
  bar: { position: 'absolute', top: '0', height: '8px', borderRadius: '2px' },
  empty: { padding: '12px', color: tokens.colorNeutralForeground3 },
  details: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '8px', overflowY: 'auto' },
  /** Toque: campos e listas do Intervalo com 44 px (o `PendingInput`/`Dropdown` pequenos têm 22–24 px). */
  detailsTouch: {
    flexShrink: 0,
    overflowY: 'visible',
    '& .fui-Input': { minHeight: '44px' },
    '& .fui-Dropdown': { minHeight: '44px' },
    '& .fui-Dropdown__button': { minHeight: '42px' },
  },
  touchButton: { minHeight: '44px' },
  field: { display: 'flex', alignItems: 'center', gap: '6px' },
  fieldLabel: { width: '92px', flexShrink: 0 },
  combo: { minWidth: '150px', width: '150px' },
  hint: { color: tokens.colorNeutralForeground3, padding: '0 8px 6px' },
  /** Linha FIXA (do layout): não seleciona nem arrasta. */
  fixedRow: {
    cursor: 'default',
    color: tokens.colorNeutralForeground2,
    ':hover': { backgroundColor: 'transparent' },
  },
  fixedLock: { display: 'inline-flex', justifyContent: 'flex-end', color: tokens.colorNeutralForeground3 },
  fixedTitle: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' },
});

const REPEATS: readonly [string, string, number | 'indefinite' | null][] = [
  ['none', '(nenhuma)', null],
  ['2', '2', 2],
  ['3', '3', 3],
  ['4', '4', 4],
  ['5', '5', 5],
  ['10', '10', 10],
  ['end', 'Até o Fim do Slide', 'indefinite'],
];

const TEXT_MODES: readonly [string, string][] = [
  ['element', 'Como Um Objeto'],
  ['word', 'Por Palavra'],
  ['letter', 'Por Letra'],
];

function common<T>(list: readonly T[]): T | null {
  return list.length && list.every((v) => v === list[0]) ? (list[0] as T) : null;
}

/** Arrastar uma linha: de onde, para onde (índice na lista SEM as movidas) e o indicador. */
interface Drag {
  pointer: number;
  y0: number;
  seq: number;
  refs: EffectRef[];
  active: boolean;
  /** Linha sobre a qual está e se vai antes/depois dela. */
  over: string | null;
  after: boolean;
}

export function AnimationPane({
  extensions = ANIMATION_PANE_EXTENSIONS,
}: {
  /** Extensões (testes); padrão: as recolhidas (`typewriter-row.tsx`). */
  extensions?: readonly AnimationPaneExtension[];
} = {}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const ext = useEditor((s) => animationExt(s.view));
  const view = env.store.getState().view;
  const slideId = selection.slide;
  const viewed = viewSlide(doc, slideId);
  // F5: a lista pode vir de outro slide (o CRU — `timelineSlide` da V02); as seções fixas, do layout
  const slide = listedTimelineSlide(extensions, doc, slideId, viewed);
  const sections = useMemo(() => animationSections(slide), [slide]);
  const fixed = useMemo(
    () => (doc && slideId && slide && viewed ? fixedSections(extensions, { doc, slideId, slide, viewed }) : []),
    [extensions, doc, slideId, slide, viewed],
  );
  const active = activeEffects(doc, selection, view);
  const selectedKeys = useMemo(() => new Set(active.refs.map((r) => `${r.seq}:${r.index}`)), [active]);
  const anchor = useRef<EffectRef | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const rowsEl = useRef<HTMLDivElement>(null);
  const touch = coarse();

  if (!slideId || !slide) return <div className={styles.empty}>Selecione um slide.</div>;
  const rows = sections.flatMap((s) => s.rows);
  const rowAt = (key: string): AnimationRow | undefined => rows.find((r) => r.key === key);

  const select = (row: AnimationRow, e: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): void => {
    let refs: EffectRef[];
    if ((e.ctrlKey || e.metaKey) && active.fromPane) {
      refs = selectedKeys.has(row.key) ? active.refs.filter((r) => !sameRef(r, row.ref)) : [...active.refs, row.ref];
    } else if (e.shiftKey && anchor.current && anchor.current.seq === row.ref.seq) {
      const a = Math.min(anchor.current.index, row.ref.index);
      const b = Math.max(anchor.current.index, row.ref.index);
      refs = rows.filter((r) => r.ref.seq === row.ref.seq && r.ref.index >= a && r.ref.index <= b).map((r) => r.ref);
    } else {
      refs = [row.ref];
      anchor.current = row.ref;
    }
    selectEffects(env, slideId, refs);
  };

  const groupOf = (ref: EffectRef): number => {
    const tl = slide.timeline;
    if (!tl || ref.seq !== -1) return 0;
    let i = ref.index;
    for (let g = 0; g < tl.main.length; g++) {
      const n = tl.main[g]?.effects.length ?? 0;
      if (i < n) return g;
      i -= n;
    }
    return 0;
  };
  const playing = ext.playing || ext.play !== null;
  const playFrom = (ref: EffectRef | undefined): void => {
    if (playing) return stopPlay(env);
    requestPlay(env, slideId, ref ? groupOf(ref) : 0);
  };
  const remove = (): void => {
    if (active.refs.length) env.store.getState().dispatch(removeAnimations, { slide: slideId, refs: active.refs });
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Delete') {
      e.preventDefault();
      remove();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const cur = active.refs[active.refs.length - 1];
      const at = cur ? rows.findIndex((r) => sameRef(r.ref, cur)) : -1;
      const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) select(next, { shiftKey: e.shiftKey });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      playFrom(active.refs[0]);
    }
  };

  // --- arrastar para reordenar -------------------------------------------------------------------
  const onRowDown = (row: AnimationRow, e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    // dedo/caneta: só pela ALÇA (`touch-action: none`); no resto da linha o arrasto vertical é a rolagem
    // da lista (o navegador manda `pointercancel`) e o toque seleciona
    if (e.pointerType !== 'mouse' && !(e.target as Element | null)?.closest?.('[data-drag-handle]')) return;
    const refs =
      selectedKeys.has(row.key) && active.refs.every((r) => r.seq === row.ref.seq) ? [...active.refs] : [row.ref];
    setDrag({ pointer: e.pointerId, y0: e.clientY, seq: row.ref.seq, refs, active: false, over: null, after: false });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (!drag.active && Math.abs(e.clientY - drag.y0) < 6) return;
    if (!drag.active) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    let over: string | null = null;
    let after = false;
    for (const el of rowsEl.current?.querySelectorAll<HTMLElement>('[data-anim-row]') ?? []) {
      const key = el.dataset['animRow'] as string;
      if (rowAt(key)?.ref.seq !== drag.seq) continue;
      const r = el.getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY < r.bottom) {
        over = key;
        after = e.clientY > r.top + r.height / 2;
      }
    }
    setDrag({ ...drag, active: true, over, after });
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    setDrag(null);
    if (!d.active || !d.over) return;
    const target = rowAt(d.over);
    if (!target) return;
    const moving = new Set(d.refs.map((r) => r.index));
    if (moving.has(target.ref.index)) return;
    const before = rows.filter(
      (r) => r.ref.seq === d.seq && !moving.has(r.ref.index) && r.ref.index < target.ref.index,
    ).length;
    const to = before + (d.after ? 1 : 0);
    if (env.store.getState().dispatch(reorderAnimations, { slide: slideId, refs: d.refs, to })) {
      const refs = d.refs.map((_, i) => ({ seq: d.seq, index: to + i }));
      selectEffects(env, slideId, refs);
    }
  };

  const tapNote = slide.advance.tapAnywhere
    ? 'Slide de fala: o toque completa a fala; "Ao Clicar" não dispara aqui (só pelo "Após" do Avançar Slide).'
    : null;
  const fixedBefore = fixed.filter((f) => (f.placement ?? 'start') === 'start');
  const fixedAfter = fixed.filter((f) => f.placement === 'end');
  // escala das barras fixas: a da sequência principal (ou a das próprias linhas, se forem mais longas)
  const fixedTotal = Math.max(1, sections[0]?.total ?? 1, ...fixed.flatMap((f) => f.rows.map((r) => r.end)));
  const renderFixed = (list: readonly AnimationFixedSection[]) =>
    list.map((sec, si) => (
      <FixedSection key={`${si}:${sec.title}`} env={env} section={sec} total={fixedTotal} touch={touch} />
    ));

  return (
    <div className={mergeClasses(styles.pane, touch && styles.paneTouch)} data-testid="animation-pane">
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="primary"
          className={touch ? styles.touchButton : undefined}
          icon={playing ? <StopRegular /> : <PlayRegular />}
          onClick={() => playFrom(active.fromPane ? active.refs[0] : undefined)}
          disabled={!rows.length && !fixed.length && !playing}
          data-action="play"
        >
          {playing ? 'Parar' : active.fromPane && active.refs.length ? 'Reproduzir a partir de' : 'Reproduzir Tudo'}
        </Button>
        <Tooltip content="Mover Antes" relationship="label" withArrow>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowUpRegular />}
            disabled={!canMove(env, -1)}
            onClick={() => move(env, -1)}
            data-action="up"
            style={touch ? { minWidth: 44, minHeight: 44 } : undefined}
          />
        </Tooltip>
        <Tooltip content="Mover Depois" relationship="label" withArrow>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowDownRegular />}
            disabled={!canMove(env, 1)}
            onClick={() => move(env, 1)}
            data-action="down"
            style={touch ? { minWidth: 44, minHeight: 44 } : undefined}
          />
        </Tooltip>
        <Tooltip content="Remover (Delete)" relationship="label" withArrow>
          <Button
            size="small"
            appearance="subtle"
            icon={<DeleteRegular />}
            disabled={!active.refs.length}
            onClick={remove}
            data-action="remove"
            style={touch ? { minWidth: 44, minHeight: 44 } : undefined}
          />
        </Tooltip>
      </div>
      {tapNote ? <div className={styles.hint}>{tapNote}</div> : null}
      <div
        ref={rowsEl}
        className={mergeClasses(styles.list, touch && styles.listTouch)}
        tabIndex={0}
        role="listbox"
        aria-multiselectable="true"
        aria-label="Animações do slide"
        onKeyDown={onKey}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => setDrag(null)}
      >
        {renderFixed(fixedBefore)}
        {!rows.length ? (
          <div className={styles.empty}>
            {fixed.length
              ? 'Este slide não tem animações próprias. Selecione um objeto e escolha uma na galeria Animação (ou Adicionar Animação).'
              : 'Este slide não tem animações. Selecione um objeto e escolha uma na galeria Animação (ou Adicionar Animação).'}
          </div>
        ) : null}
        {sections.map((sec) => (
          <div key={sec.seq} data-seq={sec.seq}>
            {sec.title ? <div className={styles.section}>{sec.title}</div> : null}
            {sec.rows.map((row) => {
              const on = selectedKeys.has(row.key);
              const dropping = drag?.active && drag.over === row.key;
              return (
                <div
                  key={row.key}
                  data-anim-row={row.key}
                  role="option"
                  aria-selected={on}
                  className={mergeClasses(
                    styles.row,
                    touch && styles.rowTouch,
                    on && styles.selected,
                    dropping && (drag?.after ? styles.dropAfter : styles.dropBefore),
                  )}
                  title={`${row.objectName}: ${row.label} — ${START_LABELS.find(([k]) => k === row.effect.start)?.[1] ?? ''}, início ${formatSeconds(row.start)} s, fim ${formatSeconds(row.end)} s`}
                  onClick={(e) => select(row, e)}
                  onDoubleClick={() => playFrom(row.ref)}
                  onPointerDown={(e) => onRowDown(row, e)}
                >
                  {touch ? (
                    <span className={styles.handle} data-drag-handle="" title="Arraste para reordenar">
                      <ReOrderDotsVerticalRegular aria-hidden="true" />
                    </span>
                  ) : null}
                  <span className={styles.step}>{row.step ?? ''}</span>
                  <FamilyGlyph family={row.family} />
                  <span className={styles.text}>
                    {row.objectName}
                    <span className={styles.sub}> · {row.label}</span>
                  </span>
                  <span className={styles.track} aria-hidden="true">
                    <span
                      className={styles.bar}
                      style={{
                        left: `${row.left * 100}%`,
                        width: `${row.width * 100}%`,
                        backgroundColor:
                          row.family === 'exit' ? '#D13438' : row.family === 'emph' ? '#C19C00' : '#2E9E3F',
                      }}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        {renderFixed(fixedAfter)}
      </div>
      {active.refs.length ? <TimingDetails env={env} /> : null}
    </div>
  );
}

/**
 * Uma seção FIXA (F5 — a máquina de escrever e as entradas do layout): o mesmo desenho das linhas, com
 * cadeado no lugar do passo; `aria-disabled` e sem `data-anim-row` (seleção, teclado e arrastar não a
 * veem). O botão da seção roda um comando de interface pelo ID (planejado = desabilitado).
 */
function FixedSection({
  env,
  section,
  total,
  touch,
}: {
  env: EditorEnv;
  section: AnimationFixedSection;
  total: number;
  touch: boolean;
}) {
  const styles = useStyles();
  const commands = useUiRegistries()?.commands ?? null;
  const cmd = section.command ? (commands?.get(section.command.id) ?? null) : null;
  return (
    <div data-anim-fixed-section={section.title}>
      <div className={mergeClasses(styles.section, styles.fixedTitle)}>
        <span>{section.title}</span>
        {section.command ? (
          <Button
            size="small"
            appearance="subtle"
            className={touch ? styles.touchButton : undefined}
            disabled={!cmd || !commands || !commands.isEnabled(cmd, env)}
            onClick={() => section.command && commands?.run(section.command.id, env)}
            data-action="fixed-command"
          >
            {section.command.label}
          </Button>
        ) : null}
      </div>
      {section.rows.map((row) => (
        <div
          key={row.key}
          role="option"
          aria-selected={false}
          aria-disabled="true"
          data-anim-fixed={row.key}
          className={mergeClasses(styles.row, touch && styles.rowTouch, styles.fixedRow)}
          title={row.tip ?? `${row.objectName}: ${row.label}`}
        >
          {/* toque: a coluna da alça fica vazia (a linha fixa não se arrasta) */}
          {touch ? <span aria-hidden="true" /> : null}
          <span className={mergeClasses(styles.step, styles.fixedLock)}>
            <LockClosedRegular aria-label="Fixa" />
          </span>
          <FamilyGlyph family={row.family} />
          <span className={styles.text}>
            {row.objectName}
            <span className={styles.sub}> · {row.label}</span>
          </span>
          <span className={styles.track} aria-hidden="true">
            <span
              className={styles.bar}
              style={{
                left: `${(Math.max(0, row.start) / total) * 100}%`,
                width: `${Math.max(0.01, (row.end - row.start) / total) * 100}%`,
                backgroundColor: row.family === 'exit' ? '#D13438' : row.family === 'emph' ? '#C19C00' : '#2E9E3F',
                opacity: 0.6,
              }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Intervalo e Opções das animações ativas (selecionadas no painel ou dos objetos selecionados). */
function TimingDetails({ env }: { env: EditorEnv }) {
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.view.ext);
  const active = activeEffects(doc, selection, env.store.getState().view);
  const slide = active.slide;
  if (!slide || !active.refs.length) return null;
  const effects = active.effects;
  const dispatchTiming = (args: Omit<AnimationTimingArgs, 'slide' | 'refs'>, coalesceKey?: string): void => {
    env.store
      .getState()
      .dispatch(setAnimationTiming, { slide, refs: active.refs, ...args }, coalesceKey ? { coalesceKey } : undefined);
  };
  const start = common(effects.map((e) => e.start));
  const dur = common(durationsOf(effects));
  const rel = common(relDelaysOf(doc, active));
  const repeat = common(effects.map((e) => e.repeat ?? null));
  const repeatKey = REPEATS.find(([, , v]) => v === repeat)?.[0] ?? (repeat === null ? 'none' : '');
  const autoReverse = common(effects.map((e) => !!e.autoReverse));
  const textMode = common(effects.map((e) => e.iterate?.type ?? 'element'));
  const fraction = common(
    effects.map((e) => (e.iterate && 'fraction' in e.iterate.interval ? e.iterate.interval.fraction : null)),
  );
  const accel = common(effects.map((e) => e.accel ?? 0));
  const decel = common(effects.map((e) => e.decel ?? 0));
  const fixed = effects.every((e) => matchPreset(e)?.preset.fixedDur);
  const custom = effects.some((e) => !matchPreset(e));
  const setText = (mode: string, frac = fraction ?? 0.1): void => {
    const iterate: Iterate | null =
      mode === 'element' ? null : { type: mode as 'letter' | 'word', interval: { fraction: frac } };
    env.store.getState().dispatch(setAnimationOptions, { slide, refs: active.refs, iterate });
  };
  return (
    <div className={mergeClasses(styles.details, coarse() && styles.detailsTouch)} data-testid="animation-timing">
      <strong>{effects.length === 1 ? 'Intervalo' : `Intervalo (${effects.length} animações)`}</strong>
      {custom ? (
        <span className={styles.sub}>Personalizada: só o tempo e a ordem se editam (nada se perde).</span>
      ) : null}
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Iniciar:</span>
        <Dropdown
          className={styles.combo}
          size="small"
          aria-label="Iniciar"
          value={START_LABELS.find(([k]) => k === start)?.[1] ?? ''}
          selectedOptions={start ? [start] : []}
          onOptionSelect={(_, d) => d.optionValue && dispatchTiming({ start: d.optionValue as Effect['start'] })}
        >
          {START_LABELS.map(([k, label]) => (
            <Option key={k} value={k}>
              {label}
            </Option>
          ))}
        </Dropdown>
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Duração (s):</span>
        <PendingInput
          env={env}
          label="Duração (segundos)"
          fieldKey="animation.pane.duration"
          shown={dur === null ? '' : formatSeconds(dur)}
          parse={(t) => parseSeconds(t)}
          disabled={fixed}
          width={70}
          onCommit={(ms, key) => dispatchTiming({ duration: ms }, key)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Atraso (s):</span>
        <PendingInput
          env={env}
          label="Atraso (segundos)"
          fieldKey="animation.pane.delay"
          shown={rel === null ? '' : formatSeconds(rel)}
          parse={(t) => parseSeconds(t)}
          width={70}
          onCommit={(ms, key) => dispatchTiming({ delay: ms }, key)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Repetir:</span>
        <Dropdown
          className={styles.combo}
          size="small"
          aria-label="Repetir"
          value={REPEATS.find(([k]) => k === repeatKey)?.[1] ?? (repeat !== null ? String(repeat) : '')}
          selectedOptions={repeatKey ? [repeatKey] : []}
          onOptionSelect={(_, d) => {
            const v = REPEATS.find(([k]) => k === d.optionValue);
            if (v) dispatchTiming({ repeat: v[2] });
          }}
        >
          {REPEATS.map(([k, label]) => (
            <Option key={k} value={k}>
              {label}
            </Option>
          ))}
        </Dropdown>
      </label>
      <Checkbox
        checked={autoReverse === null ? 'mixed' : autoReverse}
        label="Retroceder ao concluir (ida e volta)"
        onChange={(_, d) => dispatchTiming({ autoReverse: d.checked === true })}
      />
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Suavizar início:</span>
        <PendingInput
          env={env}
          label="Suavizar início (%)"
          fieldKey="animation.pane.accel"
          shown={accel === null ? '' : `${Math.round(accel * 100)} %`}
          parse={(t) => {
            const v = parseNumber(t, 0, 100);
            return v === null ? null : v / 100;
          }}
          width={70}
          onCommit={(v, key) => dispatchTiming({ accel: v }, key)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Suavizar fim:</span>
        <PendingInput
          env={env}
          label="Suavizar fim (%)"
          fieldKey="animation.pane.decel"
          shown={decel === null ? '' : `${Math.round(decel * 100)} %`}
          parse={(t) => {
            const v = parseNumber(t, 0, 100);
            return v === null ? null : v / 100;
          }}
          width={70}
          onCommit={(v, key) => dispatchTiming({ decel: v }, key)}
        />
      </label>
      <label className={styles.field}>
        <span className={styles.fieldLabel}>Animar texto:</span>
        <Dropdown
          className={styles.combo}
          size="small"
          aria-label="Animar texto"
          value={TEXT_MODES.find(([k]) => k === textMode)?.[1] ?? ''}
          selectedOptions={textMode ? [textMode] : []}
          onOptionSelect={(_, d) => d.optionValue && setText(d.optionValue)}
        >
          {TEXT_MODES.map(([k, label]) => (
            <Option key={k} value={k}>
              {label}
            </Option>
          ))}
        </Dropdown>
      </label>
      {textMode && textMode !== 'element' ? (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>Atraso entre partes:</span>
          <PendingInput
            env={env}
            label="Atraso entre letras/palavras (%)"
            fieldKey="animation.pane.fraction"
            shown={fraction === null ? '' : `${Math.round(fraction * 100)} %`}
            parse={(t) => {
              const v = parseNumber(t, 0, 1000);
              return v === null ? null : v / 100;
            }}
            width={70}
            onCommit={(v) => setText(textMode, v)}
          />
        </label>
      ) : null}
    </div>
  );
}
